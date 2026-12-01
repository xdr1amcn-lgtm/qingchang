const fs=require('node:fs');
const path=require('node:path');
const zlib=require('node:zlib');
const crypto=require('node:crypto');
const readline=require('node:readline');
const M=require('./douyin-live-model');

const USER_AGENT='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const PARTITION='persist:qingchang-douyin';
const RELAY_PAGE_URL='https://live.douyin.com/robots.txt';
const MAX_SEEN_MESSAGES=50000;
const RELOAD_INTERVAL_MS=30*60*1000;
const FRAME_STALE_MS=45000;
const PRIMARY_RETIRE_DELAY_MS=Math.max(1000,Number(process.env.QINGCHANG_RELAY_RETIRE_MS)||1500);
const PROFILES={
 baseline:{blockedTypes:[],offscreen:false,width:1440,height:960,frameRate:0},
 blocked:{blockedTypes:['image','media','font'],offscreen:false,width:1440,height:960,frameRate:0},
 offscreen:{blockedTypes:['image','media','font'],offscreen:true,width:480,height:320,frameRate:1,trimMedia:true},
 offscreen_guard:{blockedTypes:['image','media','font'],offscreen:true,width:480,height:320,frameRate:1,trimMedia:true,denyMedia:true},
 offscreen_guard_frames:{blockedTypes:['image','media','font'],offscreen:true,width:480,height:320,frameRate:1,trimMedia:true,denyMedia:true,blockFrames:true},
 lean_no_style:{blockedTypes:['image','media','font','stylesheet'],offscreen:false,width:480,height:320,frameRate:0,trimMedia:true},
 lean:{blockedTypes:['image','media','font','stylesheet'],offscreen:true,width:480,height:320,frameRate:1},
 lean_ads:{blockedTypes:['image','media','font','stylesheet'],offscreen:true,width:480,height:320,frameRate:1,blockAds:true,trimMedia:true,denyMedia:true},
 lean_guard_frames:{blockedTypes:['image','media','font','stylesheet'],offscreen:true,width:480,height:320,frameRate:1,trimMedia:true,denyMedia:true,blockFrames:true},
 relay:{blockedTypes:['image','media','font'],offscreen:false,width:320,height:240,frameRate:0,trimMedia:true,denyMedia:true,relay:true},
 relay_guard:{blockedTypes:['image','media','font'],offscreen:false,width:320,height:240,frameRate:0,trimMedia:true,denyMedia:true,blockFrames:true,relay:true}
};

function delay(ms){return new Promise(resolve=>setTimeout(resolve,ms));}
function withTimeout(promise,ms,label){
 return Promise.race([promise,new Promise((_,reject)=>setTimeout(()=>reject(new Error(`${label}超时`)),ms))]);
}
function iso(value=Date.now()){return new Date(value).toISOString();}
function safeNumber(value){return typeof value==='bigint'?(value<=BigInt(Number.MAX_SAFE_INTEGER)?Number(value):value.toString()):value;}
function readVarint(buffer,offset){
 let value=0n,shift=0n;
 for(let index=0;index<10;index+=1){
  if(offset>=buffer.length)throw new Error('varint 超出缓冲区');
  const byte=buffer[offset++];
  value|=BigInt(byte&0x7f)<<shift;
  if((byte&0x80)===0)return {value,offset};
  shift+=7n;
 }
 throw new Error('varint 过长');
}
function parseFields(buffer){
 const fields=[];let offset=0;
 while(offset<buffer.length){
  const key=readVarint(buffer,offset);offset=key.offset;
  const wire=Number(key.value&7n),field=Number(key.value>>3n);
  if(!field)throw new Error('字段编号为 0');
  if(wire===0){
   const value=readVarint(buffer,offset);offset=value.offset;
   fields.push({field,wire,value:value.value});
  }else if(wire===1){
   if(offset+8>buffer.length)throw new Error('fixed64 超出缓冲区');
   fields.push({field,wire,value:buffer.readBigUInt64LE(offset)});offset+=8;
  }else if(wire===2){
   const length=readVarint(buffer,offset);offset=length.offset;
   const size=Number(length.value);
   if(!Number.isSafeInteger(size)||offset+size>buffer.length)throw new Error('length-delimited 超出缓冲区');
   fields.push({field,wire,value:buffer.subarray(offset,offset+size)});offset+=size;
  }else if(wire===5){
   if(offset+4>buffer.length)throw new Error('fixed32 超出缓冲区');
   fields.push({field,wire,value:buffer.readUInt32LE(offset)});offset+=4;
  }else throw new Error(`不支持的 wire type ${wire}`);
 }
 return fields;
}
function first(fields,field){return fields.find(item=>item.field===field)?.value;}
function firstBytes(fields,field){const value=first(fields,field);return Buffer.isBuffer(value)?value:null;}
function firstString(fields,field){const value=firstBytes(fields,field);return value?value.toString('utf8'):'';}
function firstSafeNumber(fields,field){return safeNumber(first(fields,field));}
function mapFields(fields,field){
 const result={};
 for(const item of fields.filter(x=>x.field===field)){
  if(!Buffer.isBuffer(item.value))continue;
  try{
   const entry=parseFields(item.value),key=firstString(entry,1),value=firstString(entry,2);
   if(key)result[key]=value;
  }catch{}
 }
 return result;
}

function createJsonlQueue(file,{maxRows,io=fs}){
 const rows=[];
 let batch=null;
 let dropped=0;
 return {
  enqueue(row){
   if(rows.length>=maxRows){dropped++;return false;}
   rows.push(row);
   return true;
  },
  get length(){return rows.length;},
  get dropped(){return dropped;},
  flush(onWritten=()=>{}){
   while(rows.length){
    if(!batch){
     const snapshot=rows.slice();
     batch={rows:snapshot,bytes:Buffer.from(snapshot.map(row=>JSON.stringify(row)).join('\n')+'\n'),offset:0};
    }
    const fd=io.openSync(file,'a');
    try{
     while(batch.offset<batch.bytes.length){
      const written=io.writeSync(fd,batch.bytes,batch.offset,batch.bytes.length-batch.offset);
      if(written<=0)throw new Error('磁盘暂时没有写入数据');
      batch.offset+=written;
     }
     io.fsyncSync(fd);
    }finally{io.closeSync(fd);}
    const completed=batch.rows;
    rows.splice(0,completed.length);
    batch=null;
    onWritten(completed);
   }
  }
 };
}

async function readJsonlPage(file,{offset=0,limit=Infinity}={}){
 let total=0;
 const rows=[];
 try {
  // Open first so only a missing file is treated as an empty history.
  const handle=await fs.promises.open(file,'r');
  const input=handle.createReadStream({autoClose:false});
  const lines=readline.createInterface({input,crlfDelay:Infinity});
  try{
   for await(const line of lines){
    if(!line)continue;
    let row;
    try{row=JSON.parse(line);}catch{continue;}
    if(!row||typeof row!=='object'||Array.isArray(row))continue;
    if(total>=offset&&rows.length<limit)rows.push(row);
    total++;
   }
  }finally{
   lines.close();
   input.destroy();
   await handle.close();
  }
 }catch(error){
  if(error.code!=='ENOENT')throw error;
 }
 return {total,rows};
}

function createDouyinLiveCapture({app,BrowserWindow,session,getDataDir,getSettings,onUpdate=()=>{},profile=process.env.QINGCHANG_DOUYIN_CAPTURE_PROFILE||'relay'}){
 let active=null;
 let lastStatus={state:'off',active:false,sessionId:'',roomId:'',recordingDir:'',messageCounts:{chat:0,viewers:0},reconnectCount:0,disconnectMs:0,updatedAt:iso()};

 function status(){
  if(!active)return {...lastStatus,active:false,state:'off'};
  return {
   active:true,
   state:active.state,
   sessionId:active.sessionId,
   roomId:active.room?.roomId||'',
   recordingDir:active.dir,
   startedAt:active.meta.startedAt,
   messageCounts:{...active.meta.messageCounts},
   reconnectCount:active.meta.reconnectCount,
   disconnectMs:active.meta.disconnections.reduce((sum,item)=>sum+(Number(item.durationMs)||0),0),
   lastError:active.writeWarning||active.meta.lastError||'',
   updatedAt:iso()
  };
 }
 function publish(extra={}){
  lastStatus={...status(),...extra,updatedAt:iso()};
  try{onUpdate(lastStatus);}catch{}
  return lastStatus;
 }
 function writeMeta(run=active){
  if(!run)return;
  const file=path.join(run.dir,'meta.json'),temporary=`${file}.tmp`;
  fs.writeFileSync(temporary,JSON.stringify(run.meta,null,2),'utf8');
  fs.renameSync(temporary,file);
 }
 function flush(run=active){
  if(!run)return;
  let failure=null;
  for(const [key,queue] of [['chat',run.pendingChat],['viewers',run.pendingViewers]]){
   try{
    queue.flush(completed=>{
     const last=completed.at(-1);
     run.meta.messageCounts[key]+=completed.length;
     if(key==='chat')run.meta.lastChatAt=iso(last.t);
     else{
      run.meta.latestViewer=last.total;
      run.meta.latestViewerAt=iso(last.t);
     }
    });
   }catch(error){failure??=error;}
  }
  const dropped=run.pendingChat.dropped+run.pendingViewers.dropped;
  run.meta.skippedAfterWriteFailure=dropped;
  run.writeWarning=failure?'磁盘暂时写不了，正在重试保存。':dropped?'磁盘写入异常期间，部分新消息未能记录。':'';
  if(failure)run.nextWriteRetry=Date.now()+2000;
  try{writeMeta(run);}catch(error){
   failure??=error;
   run.nextWriteRetry=Date.now()+2000;
   if(!run.writeWarning)run.writeWarning='暂时没能保存本场复盘，请检查磁盘空间。';
  }
  if(failure)throw failure;
 }
 function enqueueSample(run,key,row){
  const chat=key==='chat';
  const queue=chat?run.pendingChat:run.pendingViewers;
  if(!queue.enqueue(row)){
   run.writeWarning='待保存消息已满，部分新消息未能记录。请检查磁盘空间。';
   if(Date.now()>=run.nextWarningAt){run.nextWarningAt=Date.now()+5000;publish();}
  }
  if(queue.length>=(chat?500:200)&&Date.now()>=run.nextWriteRetry){
   try{flush(run);}catch{publish();}
  }
 }
 function queueChat(run,row){enqueueSample(run,'chat',row);}
 function queueViewer(run,row){enqueueSample(run,'viewers',row);}
 function beginDisconnect(run,reason){
  if(run.disconnectStartedAt)return;
  run.disconnectStartedAt=Date.now();
  run.meta.lastError=String(reason||'连接中断').slice(0,300);
  run.meta.status='reconnecting';
 }
 function endDisconnect(run){
  if(!run.disconnectStartedAt)return;
  const endedAt=Date.now();
  run.meta.disconnections.push({
   startAt:iso(run.disconnectStartedAt),
   endAt:iso(endedAt),
   durationMs:Math.max(0,endedAt-run.disconnectStartedAt),
   reason:String(run.meta.lastError||'连接中断').slice(0,300)
  });
  run.disconnectStartedAt=0;
  run.meta.lastError='';
 }
 function messageKey(method,payload,fields){
  const id=firstString(fields,3);
  return `${method}:${id||crypto.createHash('sha1').update(payload).digest('hex')}`;
 }
 function decodeMessage(run,messageBytes,now){
  const fields=parseFields(messageBytes);
  const method=firstString(fields,1),payload=firstBytes(fields,2);
  if(!method||!payload)return;
  const key=messageKey(method,payload,fields);
  if(!run.deduper.add(key))return;
  if(method==='WebcastRoomUserSeqMessage'){
   const total=firstSafeNumber(parseFields(payload),3);
   if(Number.isInteger(total)&&total>0)queueViewer(run,{t:now,total});
   return;
  }
  if(method==='WebcastRoomStatsMessage'){
   const item=parseFields(payload);
   const numeric=firstSafeNumber(item,5);
   const short=Number(String(firstString(item,2)).replace(/[^\d]/g,''));
   const total=Number.isFinite(numeric)?numeric:short;
   if(Number.isInteger(total)&&total>0)queueViewer(run,{t:now,total});
   return;
  }
  if(method!=='WebcastChatMessage')return;
  const item=parseFields(payload),userBytes=firstBytes(item,2);
  const user=userBytes?parseFields(userBytes):[];
  const nickname=firstString(user,3).trim().slice(0,80);
  const content=firstString(item,3).trim().slice(0,500);
  if(content)queueChat(run,{t:now,nickname,content});
 }
 function decodePushFrame(run,frame,now){
  const fields=parseFields(frame);
  const headers=mapFields(fields,5);
  const encoding=String(headers.compress_type||headers['content-encoding']||firstString(fields,6)).toLowerCase();
  let payload=firstBytes(fields,8);
  if(!payload)return;
  if(encoding.includes('gzip')||(payload[0]===0x1f&&payload[1]===0x8b))payload=zlib.gunzipSync(payload);
  else if(encoding.includes('zlib')||encoding.includes('deflate')||payload[0]===0x78)payload=zlib.inflateSync(payload);
  const response=parseFields(payload);
  for(const item of response.filter(x=>x.field===1))if(Buffer.isBuffer(item.value))decodeMessage(run,item.value,now);
 }
 function handleFrame(run,params,source='primary'){
  if(!params?.response||params.response.opcode!==2)return;
  run.meta.counters.frames+=1;
  if(source==='relay')run.meta.counters.relayFrames=(run.meta.counters.relayFrames||0)+1;
  run.lastFrameAt=Date.now();
  if(run.state!=='recording'){
   endDisconnect(run);
   run.state='recording';
   run.meta.status='recording';
   publish();
  }
  if(source==='relay'&&!run.relayActive){
   run.relayActive=true;
   run.relayStarting=false;
   run.meta.counters.relayConnected=(run.meta.counters.relayConnected||0)+1;
   run.meta.counters.relayConnectedAt=iso();
   publish();
   if(!run.primaryRetireTimer){
    run.primaryRetireTimer=setTimeout(()=>retirePrimaryPage(run),PRIMARY_RETIRE_DELAY_MS);
   }
  }
  try{
   const frame=Buffer.from(params.response.payloadData||'','base64');
   decodePushFrame(run,frame,Date.now());
  }catch(error){
   run.meta.decodeErrors=(run.meta.decodeErrors||0)+1;
   if(run.meta.decodeErrors<=5)console.warn(`抖音弹幕解码失败：${error.message}`);
  }
 }
 function rememberWebSocket(run,params,source){
  if(!params?.requestId||!params?.url)return;
  run.wsCandidates.set(params.requestId,{url:String(params.url),source,seenAt:Date.now()});
  if(run.wsCandidates.size<=32)return;
  const oldest=[...run.wsCandidates.entries()].sort((a,b)=>a[1].seenAt-b[1].seenAt)[0];
  if(oldest)run.wsCandidates.delete(oldest[0]);
 }
 function destroyRelay(run){
  run.relayStarting=false;
  run.relayActive=false;
  run.relayFrames=0;
  run.relayWebSocketUrl='';
  run.primaryRetired=false;
  if(run.primaryRetireTimer)clearTimeout(run.primaryRetireTimer);
  run.primaryRetireTimer=null;
  try{if(run.relayWindow&&!run.relayWindow.isDestroyed())run.relayWindow.destroy();}catch{}
  run.relayWindow=null;
 }
 function retirePrimaryPage(run){
  run.primaryRetireTimer=null;
  if(run.closed||active!==run||!run.relayActive||run.primaryRetired)return;
  run.primaryRetired=true;
  run.meta.counters.primaryRetiredAt=iso();
  if(!run.window||run.window.isDestroyed())return;
  try{run.window.webContents.stop();}catch{}
  try{run.window.destroy();run.window=null;}catch(error){
   run.meta.lastError=`收起直播间页面失败：${error.message}`;
  }
  publish();
 }
function createPrimaryWindow(run,layout){
 const shared=session.fromPartition(PARTITION);
 const win=new BrowserWindow({
  show:false,width:layout.width,height:layout.height,skipTaskbar:true,paintWhenInitiallyHidden:true,
  webPreferences:{
   offscreen:layout.offscreen,contextIsolation:true,sandbox:true,backgroundThrottling:false,
   session:shared
  }
 });
 run.window=win;
 run.processId=win.webContents.getOSProcessId();
 win.webContents.setAudioMuted(true);
 if(layout.frameRate)try{win.webContents.setFrameRate(layout.frameRate);}catch{}
 win.webContents.debugger.on('message',(_event,method,params)=>{
  if(active!==run)return;
  if(method==='Network.webSocketFrameReceived'){
   if(!run.relayActive)startRelay(run,params.requestId);
   handleFrame(run,params,'primary');
  }
  else if(method==='Network.webSocketFrameSent'){
   const sample=String(params?.response?.payloadData||'').slice(0,240);
   if(sample&&run.meta.counters.sentFrames<32){
    run.meta.counters.sentFrames+=1;
    (run.meta.counters.sentSamples||[]).push({
     at:iso(),opcode:params?.response?.opcode??null,
     bytes:Buffer.from(sample,'base64').length,
     hex:Buffer.from(sample,'base64').toString('hex').slice(0,320)
    });
   }
  }
  else if(method==='Network.webSocketCreated'){
   run.meta.counters.socketsCreated+=1;
   rememberWebSocket(run,params,'primary');
  }
  else if(method==='Network.webSocketClosed'){
   run.meta.counters.socketsClosed+=1;
   if(run.state==='recording'&&Date.now()-run.lastFrameAt>10000)scheduleReconnect(run,'WebSocket 已断开');
  }
 });
 win.webContents.on('did-fail-load',(_event,code,description,url,isMainFrame)=>{
  if(!isMainFrame||active!==run)return;
  if(code===-3||run.primaryRetired)return;
  run.meta.counters.loadFailures+=1;
  scheduleReconnect(run,`页面加载失败：${code} ${description}`);
 });
 win.webContents.on('render-process-gone',(_event,details)=>{
  if(active===run&&!run.primaryRetired)scheduleReconnect(run,`页面进程退出：${details.reason}`);
 });
 win.webContents.on('did-finish-load',()=>{
  if(active!==run||run.window!==win)return;
  run.processId=win.webContents.getOSProcessId();
  run.loadedAt=Date.now();
  run.lastFrameAt=Date.now();
  run.meta.counters.pageLoads+=1;
  run.meta.counters.pageTitle=win.getTitle().slice(0,200);
  run.meta.counters.pageUrl=win.webContents.getURL().slice(0,500);
  if(layout.trimMedia){
   win.webContents.executeJavaScript(`(()=>{
    const clean=root=>{
     if(!root?.querySelectorAll)return;
     root.querySelectorAll('video,audio,img,picture,canvas').forEach(node=>{
      try{if(typeof node.pause==='function')node.pause();}catch{}
      try{node.removeAttribute('src');}catch{}
      try{node.style.display='none';}catch{}
      try{node.remove();}catch{}
     });
    };
    clean(document);
    if(!window.__qingchangMediaTrim){
     window.__qingchangMediaTrim=setInterval(()=>clean(document),2000);
    }
   })()`,true).catch(()=>{});
  }
  publish();
 });
 return win;
}
 async function startRelay(run,requestId){
  if(run.closed||active!==run||run.relayActive||run.relayStarting||run.primaryRetired)return;
  const candidate=run.wsCandidates.get(requestId);
  if(!candidate||!/^wss?:\/\//i.test(candidate.url))return;
  run.relayStarting=true;
  run.relayWebSocketUrl=candidate.url;
  run.meta.counters.relayStarts=(run.meta.counters.relayStarts||0)+1;
  publish();
  try{
   const shared=session.fromPartition(PARTITION);
   const relayWindow=new BrowserWindow({
    show:false,width:32,height:32,minWidth:1,minHeight:1,skipTaskbar:true,paintWhenInitiallyHidden:false,
    webPreferences:{offscreen:false,contextIsolation:true,sandbox:true,backgroundThrottling:false,session:shared}
   });
   run.relayWindow=relayWindow;
   const contents=relayWindow.webContents;
   contents.setAudioMuted(true);
   contents.debugger.on('message',(_event,method,params)=>{
    if(active!==run||run.closed)return;
    if(method==='Network.webSocketFrameReceived')handleFrame(run,params,'relay');
    else if(method==='Network.webSocketCreated')rememberWebSocket(run,params,'relay');
    else if(method==='Network.webSocketClosed'&&run.relayActive){
     run.meta.lastRelayClose={at:iso(),code:params?.code??null,reason:params?.reason??''};
     scheduleReconnect(run,'弹幕转发连接已断开');
    }
    else if(method==='Network.webSocketFrameError'){
     run.meta.lastRelayError=String(params?.errorMessage||'弹幕转发帧错误').slice(0,300);
    }
   });
   contents.on('render-process-gone',(_event,details)=>{
    if(active===run&&!run.closed)scheduleReconnect(run,`弹幕转发页退出：${details.reason}`);
   });
   contents.on('did-fail-load',(_event,code,description,_url,isMainFrame)=>{
    if(active===run&&isMainFrame)scheduleReconnect(run,`弹幕转发页加载失败：${code} ${description}`);
   });
   await withTimeout(contents.loadURL(RELAY_PAGE_URL,{userAgent:USER_AGENT}),30000,'打开弹幕转发页');
   if(!contents.debugger.isAttached())contents.debugger.attach('1.3');
   await withTimeout(contents.debugger.sendCommand('Network.enable'),12000,'启用弹幕转发监听');
   contents.on('console-message',(_event,level,message)=>{
    if(level>=3)run.meta.lastRelayError=String(message||'').slice(0,300);
   });
   const script=`(()=>{
    try{if(window.__qingchangRelaySocket)window.__qingchangRelaySocket.close();}catch{}
    try{if(window.__qingchangRelayHeartbeat)clearInterval(window.__qingchangRelayHeartbeat);}catch{}
    const socket=new WebSocket(${JSON.stringify(candidate.url)});
    socket.binaryType='arraybuffer';
    window.__qingchangRelaySocket=socket;
    const heartbeat=()=>{if(socket.readyState===1)socket.send(new Uint8Array([0x3a,0x02,0x68,0x62]));};
    socket.addEventListener('open',heartbeat);
    socket.addEventListener('close',()=>clearInterval(window.__qingchangRelayHeartbeat));
    window.__qingchangRelayHeartbeat=setInterval(heartbeat,10000);
    return true;
   })()`;
   await withTimeout(contents.executeJavaScript(script,true),12000,'连接弹幕转发');
   run.meta.counters.relayOpenedAt=iso();
   publish();
  }catch(error){
   run.meta.lastError=`弹幕转发失败：${error.message}`;
   run.meta.counters.relayErrors=(run.meta.counters.relayErrors||0)+1;
   destroyRelay(run);
   publish();
   scheduleReconnect(run,run.meta.lastError);
  }
 }
 function cleanSession(){
  try{
   const shared=session.fromPartition(PARTITION);
   shared.clearCache().catch(()=>{});
   shared.clearStorageData({storages:['cookies','localstorage','indexdb','serviceworkers','cachestorage','shadercache']}).catch(()=>{});
  }catch{}
 }
 function scheduleReconnect(run,reason){
  if(run.closed||active!==run)return;
  beginDisconnect(run,reason);
  run.state='reconnecting';
  run.meta.status='reconnecting';
  destroyRelay(run);
  run.wsCandidates.clear();
  writeMeta(run);
  publish();
  if(run.reconnectTimer)return;
  const wait=run.backoff[Math.min(run.backoffIndex,run.backoff.length-1)];
  run.backoffIndex=Math.min(run.backoff.length-1,run.backoffIndex+1);
  run.reconnectTimer=setTimeout(async()=>{
   run.reconnectTimer=null;
   if(run.closed||active!==run)return;
   run.meta.reconnectCount+=1;
   writeMeta(run);
   try{
    const layout=PROFILES[profile]||PROFILES.relay;
    const recreated=!run.window||run.window.isDestroyed();
    if(recreated)createPrimaryWindow(run,layout);
    if(recreated||!run.window.webContents.debugger.isAttached())await withTimeout(run.window.loadURL('about:blank'),15000,'初始化重连页面');
    if(!run.window.webContents.debugger.isAttached())run.window.webContents.debugger.attach('1.3');
    await withTimeout(run.window.webContents.debugger.sendCommand('Network.enable'),12000,'重新启用网络监听');
    await withTimeout(run.window.loadURL(run.room.canonicalUrl,{userAgent:USER_AGENT}),45000,'重新打开直播间');
   }
   catch(error){
    run.meta.lastError=`重连失败：${error.message}`;
    try{writeMeta(run);}catch{}
    scheduleReconnect(run,run.meta.lastError);
   }
  },wait);
 }
 async function start({sessionId,startedAt}={}){
  const settings=M.normalizeSettings(getSettings?.()||{});
  if(!settings.captureEnabled)throw new Error('还没有开启弹幕和人数记录');
  const room=M.normalizeRoom(settings.roomUrl);
  if(!room.ok)throw new Error(room.error);
  const safeId=M.sessionFolderName(sessionId||`session-${Date.now()}`);
  if(active){
   if(active.sessionId===safeId&&active.room.roomId===room.roomId)return status();
   await stop({reason:'切换场次'});
  }
  const dir=path.join(getDataDir(),'stream-reviews',safeId);
  fs.mkdirSync(dir,{recursive:true});
  for(const name of ['chat.jsonl','viewers.jsonl'])if(!fs.existsSync(path.join(dir,name)))fs.writeFileSync(path.join(dir,name),'','utf8');
  const run={
   sessionId:safeId,dir,room,state:'connecting',closed:false,window:null,relayWindow:null,relayStarting:false,relayActive:false,relayFrames:0,relayWebSocketUrl:'',wsCandidates:new Map(),
   pendingChat:createJsonlQueue(path.join(dir,'chat.jsonl'),{maxRows:10000}),
   pendingViewers:createJsonlQueue(path.join(dir,'viewers.jsonl'),{maxRows:2000}),
   nextWriteRetry:0,nextWarningAt:0,writeWarning:'',deduper:M.createMessageDeduper({limit:MAX_SEEN_MESSAGES}),
   backoff:[5000,10000,20000,30000,60000],backoffIndex:0,reconnectTimer:null,primaryRetireTimer:null,flushTimer:null,healthTimer:null,reloadTimer:null,
   lastFrameAt:Date.now(),loadedAt:0,disconnectStartedAt:0,primaryRetired:false,
   meta:{
    version:1,sessionId:safeId,roomId:room.roomId,roomUrl:room.canonicalUrl,
    startedAt:startedAt||iso(),endedAt:null,status:'connecting',disconnections:[],reconnectCount:0,
    messageCounts:{chat:0,viewers:0},decodeErrors:0,lastChatAt:null,latestViewer:null,latestViewerAt:null,lastError:'',
    counters:{frames:0,relayFrames:0,relayStarts:0,relayConnected:0,socketsCreated:0,socketsClosed:0,sentFrames:0,sentSamples:[],loadFailures:0,pageLoads:0,pageTitle:'',pageUrl:''},
    privacy:'只保存录制时间、昵称、弹幕内容和人数；不保存用户 ID、截图或原始帧。'
   }
  };
  active=run;
  fs.writeFileSync(path.join(dir,'meta.json'),JSON.stringify(run.meta,null,2),'utf8');
  publish();
  try{
   const shared=session.fromPartition(PARTITION);
   const layout=PROFILES[profile]||PROFILES.relay;
   shared.setUserAgent(USER_AGENT);
   if(layout.denyMedia){
    shared.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
    shared.setPermissionCheckHandler(()=>false);
   }
   shared.webRequest.onBeforeRequest({urls:['*://*/*']},(details,callback)=>{
    const blocked=new Set(layout.blockedTypes||[]);
    if(blocked.has(details.resourceType))return callback({cancel:true});
    if(layout.blockFrames&&details.resourceType==='subFrame')return callback({cancel:true});
    if(layout.blockAds&&/(gift|effect|promotion|\/ad\/|advert)/i.test(details.url))return callback({cancel:true});
    callback({});
   });
   run.window=createPrimaryWindow(run,layout);
   await withTimeout(run.window.loadURL('about:blank'),15000,'初始化直播间窗口');
   if(!run.window.webContents.debugger.isAttached())run.window.webContents.debugger.attach('1.3');
   await withTimeout(run.window.webContents.debugger.sendCommand('Network.enable'),12000,'启用网络监听');
   try{await withTimeout(run.window.loadURL(room.canonicalUrl,{userAgent:USER_AGENT}),60000,'打开直播间');}
   catch(error){scheduleReconnect(run,error.message);}
   run.flushTimer=setInterval(()=>{const prior=run.writeWarning;try{flush(run);}catch{}if(prior!==run.writeWarning)publish();},2000);
   run.healthTimer=setInterval(()=>{
    if(run.closed||active!==run)return;
    if(Date.now()-run.lastFrameAt>FRAME_STALE_MS)scheduleReconnect(run,'长时间没有收到直播间数据');
   },15000);
   run.reloadTimer=setInterval(()=>{
    if(run.closed||active!==run||run.reconnectTimer)return;
    if(run.relayActive)return;
    run.meta.reconnectCount+=1;
    beginDisconnect(run,'定时刷新页面，避免长时间运行占用上涨');
    run.window.loadURL(room.canonicalUrl,{userAgent:USER_AGENT}).catch(error=>scheduleReconnect(run,error.message));
   },RELOAD_INTERVAL_MS);
   run.state=run.lastFrameAt?run.state:'connecting';
   run.meta.status=run.state;
   publish();
   return status();
  }catch(error){
   beginDisconnect(run,error.message);
   run.meta.lastError=error.message;
   publish();
   throw error;
  }
 }
 async function stop({reason='下播'}={}){
  const run=active;
  if(!run)return {...lastStatus,active:false,state:'off'};
  // Keep the capture and retry timer alive when stopping cannot save the backlog.
  try{flush(run);}catch{publish();throw new Error('暂时没能保存本场复盘，请检查磁盘空间后重试。');}
  run.closed=true;
  active=null;
  clearInterval(run.flushTimer);clearInterval(run.healthTimer);clearInterval(run.reloadTimer);
  clearTimeout(run.reconnectTimer);
  if(run.primaryRetireTimer)clearTimeout(run.primaryRetireTimer);
  endDisconnect(run);
  run.meta.endedAt=iso();
  run.meta.status='ended';
  try{writeMeta(run);}catch{run.writeWarning='本场复盘已保存，结束时间暂时未能写入。';}
  try{if(run.window&&!run.window.isDestroyed())run.window.destroy();}catch{}
  destroyRelay(run);
  try{session.fromPartition(PARTITION).webRequest.onBeforeRequest(null);}catch{}
  cleanSession();
  lastStatus={
   active:false,state:'off',sessionId:run.sessionId,roomId:run.room.roomId,recordingDir:run.dir,
   startedAt:run.meta.startedAt,endedAt:run.meta.endedAt,messageCounts:{...run.meta.messageCounts},
   reconnectCount:run.meta.reconnectCount,disconnectMs:run.meta.disconnections.reduce((sum,item)=>sum+(Number(item.durationMs)||0),0),
   lastError:run.writeWarning||run.meta.lastError||'',updatedAt:iso(),reason
  };
  try{onUpdate(lastStatus);}catch{}
  await Promise.race([delay(50),delay(500)]);
  return lastStatus;
 }
 function shutdownSync(){
  const run=active;
  if(!run)return;
  run.closed=true;active=null;
  clearInterval(run.flushTimer);clearInterval(run.healthTimer);clearInterval(run.reloadTimer);
  clearTimeout(run.reconnectTimer);
  if(run.primaryRetireTimer)clearTimeout(run.primaryRetireTimer);
  try{flush(run);}catch{}
  endDisconnect(run);
  run.meta.endedAt=iso();
  run.meta.status='app-quit';
  try{writeMeta(run);}catch{}
  try{if(run.window&&!run.window.isDestroyed())run.window.destroy();}catch{}
  destroyRelay(run);
 }
 async function loadReview(sessionId,{chatOffset=0,chatLimit=Infinity}={}){
  const safeId=M.sessionFolderName(sessionId);
  const dir=path.join(getDataDir(),'stream-reviews',safeId);
  let meta={};
  try{meta=JSON.parse(await fs.promises.readFile(path.join(dir,'meta.json'),'utf8'));}catch{}
  const exists=fs.existsSync(dir);
  const [chat,viewers]=await Promise.all([
   readJsonlPage(path.join(dir,'chat.jsonl'),{offset:chatOffset,limit:chatLimit}),
   readJsonlPage(path.join(dir,'viewers.jsonl'))
  ]);
  return {exists,meta,chat:chat.rows,viewers:viewers.rows,chatTotal:chat.total};
 }
 function flushPending(){
  try{flush();}catch{
   publish();
   throw new Error('暂时没能保存本场复盘，请检查磁盘空间后重试。');
  }
 }
 function diagnostics(){
  const rows=app.getAppMetrics();
  const pid=active?.processId||0;
  return {
   processId:pid,
   relayProcessId:active?.relayWindow&&!active.relayWindow.isDestroyed()?active.relayWindow.webContents.getOSProcessId():0,
   processes:rows.map(row=>({pid:row.pid,type:row.type,memoryKB:Number(row.memory?.workingSetSize||0),privateKB:Number(row.memory?.privateBytes||0),cpuPercent:Number(row.cpu?.percentCPUUsage||0)})),
   renderer:rows.find(row=>row.pid===pid)||null
  };
 }
 return {start,stop,status,loadReview,diagnostics,shutdownSync,flushPending};
}

module.exports={createDouyinLiveCapture,createJsonlQueue,parseFields,decodePushFrame:null};
