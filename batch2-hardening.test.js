const { nativeResource } = require('./test-support/native-resources');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { fork, spawnSync } = require('node:child_process');
const { once, EventEmitter } = require('node:events');
const { setImmediate: tick, setTimeout: delay } = require('node:timers/promises');
const A = require('./account-import');
const D = require('./data-store');
const { createJsonlQueue, createDouyinLiveCapture } = require('./douyin-live-capture');
const { inspectRecording } = require('./recording-mp4');
const { createRecordingService } = require('./recording-service');
const P = require('./highlight-cut-page');

function temporary(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-batch2-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  return dir;
}

test('#06 real second process holds the lock, then stale signature and dead owner are handled safely', {timeout:15000}, async t => {
  const dir = temporary(t);
  const file = path.join(dir,'book.enc');
  const worker = path.join(dir,'writer.cjs');
  fs.writeFileSync(file,'old');
  fs.writeFileSync(worker, [
    'const D=require(process.argv[2]);',
    'D.withLedgerLock(process.argv[3], file => new Promise(resolve => {',
    ' process.send("locked");',
    ' process.once("message", () => { D.replaceLedgerFile(file,"child"); resolve(); process.disconnect(); });',
    '}));'
  ].join('\n'));
  async function startWorker() {
    const child = fork(worker,[require.resolve('./data-store'),file],{stdio:['ignore','ignore','inherit','ipc']});
    t.diagnostic(`batch-2 writer PID ${child.pid}`);
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null) {
        const done = once(child,'exit');
        child.kill();
        await done;
      }
    });
    const [message] = await once(child,'message');
    assert.equal(message,'locked');
    return child;
  }
  const expected = D.fileSignature(file);
  const save = text => D.withLedgerLock(path.join(dir,'.','book.enc'), target => {
    D.assertFileUnchanged(target,expected);
    D.replaceLedgerFile(target,text);
  });
  const writer = await startWorker();
  assert.throws(()=>save('overlap'),/另一个轻场窗口正在保存/);
  assert.equal(fs.readFileSync(file,'utf8'),'old');
  let exit = once(writer,'exit');
  writer.send('commit');
  assert.deepEqual(await exit,[0,null]);
  assert.throws(()=>save('stale'),/已被其他版本或程序修改/);
  assert.equal(fs.readFileSync(file,'utf8'),'child');
  const crashed = await startWorker();
  exit = once(crashed,'exit');
  crashed.kill();
  await exit;
  D.withLedgerLock(file,target=>D.replaceLedgerFile(target,'recovered'));
  assert.equal(fs.readFileSync(file,'utf8'),'recovered');
  assert.deepEqual(fs.readdirSync(dir).sort(),['book.enc','writer.cjs']);
});

test('#11 a short write followed by ENOSPC retains the batch and does not duplicate rows on retry', t => {
  const file=path.join(temporary(t),'chat.jsonl');
  let calls=0, stored=0;
  const io={...fs,writeSync(fd,bytes,offset,length){
    calls++;
    if(calls===1)return fs.writeSync(fd,bytes,offset,5);
    if(calls===2)throw Object.assign(new Error('disk full'),{code:'ENOSPC'});
    return fs.writeSync(fd,bytes,offset,length);
  }};
  const queue=createJsonlQueue(file,{maxRows:2,io});
  queue.enqueue({t:1,content:'第一条'});
  queue.enqueue({t:2,content:'第二条'});
  const count=rows=>{stored+=rows.length;};
  assert.throws(()=>queue.flush(count),{code:'ENOSPC'});
  assert.equal(queue.length,2);
  assert.equal(stored,0);
  assert.equal(queue.enqueue({t:3,content:'满队列'}),false);
  assert.equal(queue.dropped,1);
  queue.flush(count);
  assert.equal(queue.length,0);
  assert.equal(stored,2);
  assert.deepEqual(fs.readFileSync(file,'utf8').trim().split('\n').map(row=>JSON.parse(row).t),[1,2]);
});

test('#17 a playable MP4 with an oversized moov and a late track remains discoverable', t => {
  const dir=temporary(t), file=path.join(dir,'长索引.mp4');
  const ffmpeg=nativeResource('recording','ffmpeg','ffmpeg.exe');
  const made=spawnSync(ffmpeg,['-v','error','-f','lavfi','-i','color=c=blue:s=320x180:r=30:d=1',
    '-c:v','libopenh264','-pix_fmt','yuv420p','-y',file],{encoding:'utf8',windowsHide:true,timeout:10000});
  assert.equal(made.status,0,made.error?.message||made.stderr);
  const original=inspectRecording(file);
  const bytes=fs.readFileSync(file);
  let start=0;
  while(bytes.toString('ascii',start+4,start+8)!=='moov')start+=bytes.readUInt32BE(start);
  const oldSize=bytes.readUInt32BE(start);
  const padding=Buffer.alloc(9*1024*1024);
  padding.writeUInt32BE(padding.length);
  padding.write('free',4);
  bytes.writeUInt32BE(oldSize+padding.length,start);
  fs.writeFileSync(file,Buffer.concat([bytes.subarray(0,start+8),padding,bytes.subarray(start+8)]));
  const enlarged=inspectRecording(file);
  assert.deepEqual({...enlarged,bytes:original.bytes},original);
  assert.equal(enlarged.hasVideo,true);
  assert.equal(enlarged.fps,30);
  assert.equal(enlarged.durationMs,1000);
  const decoded=spawnSync(ffmpeg,['-v','error','-i',file,'-f','null','-'],{encoding:'utf8',windowsHide:true,timeout:10000});
  assert.equal(decoded.status,0,decoded.error?.message||decoded.stderr);
});

test('#18 quit waits for window probing and cancels before capture starts', async t => {
  const dir=temporary(t);
  let releaseProbe;
  let probes=0;
  const service=createRecordingService({
    app:{getPath:()=>dir},
    getSettings:()=>({folder:dir,gameSound:false}),
    getRecordings:()=>[],
    windowProvider:()=>{
      probes++;
      return new Promise(resolve=>{releaseProbe=resolve;});
    }
  });
  const starting=service.start();
  assert.equal(service.isActive(),true);
  assert.equal(service.status().phase,'starting');
  await tick();
  assert.equal(probes,1);
  let closed=false;
  const closing=service.shutdown().then(value=>{closed=true;return value;});
  await tick();
  assert.equal(closed,false);
  releaseProbe([{handle:300,title:'三角洲行动',processName:'DeltaForceClient-Win64-Shipping.exe',rect:{width:1920,height:1080}}]);
  assert.equal((await starting).code,'start-canceled');
  assert.equal(await closing,true);
  assert.equal(service.isActive(),false);
  assert.deepEqual(fs.readdirSync(dir),[]);
});

test('#19 canceled seeks cannot start playback through old seeked events or timeouts', async () => {
  const video=new EventEmitter();
  let calls=0;
  Object.assign(video,{
    currentTime:0,readyState:2,seeking:true,
    addEventListener:video.on.bind(video),removeEventListener:video.off.bind(video),
    pause(){},play(){calls++;}
  });
  const paused=P.seekAndPlayVideo(video,6,{timeoutMs:10});
  assert.equal(P.isPreviewPending(video),true);
  P.pausePreview(video);
  video.currentTime=5.9;
  video.seeking=false;
  video.emit('seeked');
  assert.equal(await paused,null);
  assert.equal(calls,0);
  video.seeking=true;
  const prior=P.seekAndPlayVideo(video,12,{timeoutMs:10});
  const latest=P.seekAndPlayVideo(video,18,{timeoutMs:10});
  video.currentTime=12;
  video.seeking=false;
  video.emit('seeked');
  assert.equal(calls,0);
  video.currentTime=18;
  video.emit('seeked');
  assert.equal(await prior,null);
  assert.equal(await latest,true);
  await delay(20);
  assert.equal(calls,1);
  assert.equal(video.listenerCount('seeked'),0);
});

test('#20 CSV reports the physical opening line and still accepts quoted multiline rows', () => {
  const valid='游戏账号,账号备注\r\n甲,"第一行\r\n第二行含""引号"""\r\n乙,短备注';
  const rows=A.parseCsvRows(valid);
  assert.equal(rows.length,3);
  assert.equal(rows[1][1],'第一行\r\n第二行含"引号"');
  const invalid=valid+'\r\n丙,"起始备注\r\n丁,正常行';
  assert.throws(()=>A.prepareImport(invalid,[],[]),/第 5 行的引号没有闭合/);
});

test('#21 canceled quit gates leave the capture running and will-quit closes it once', async () => {
  const source=fs.readFileSync(require.resolve('./main'),'utf8');
  const segment=source.slice(source.indexOf('let optimizationQuitReady='),source.indexOf("app.on('window-all-closed'"));
  const handlers={};
  let busy=true, closes=0, commits=0, flushes=0, canSave=false;
  const context={
    app:{on:(name,handler)=>{handlers[name]=handler;}},
    douyinLiveCapture:{shutdownSync(){commits++;},flushPending(){flushes++;if(!canSave)throw new Error('disk full');}},
    frameRepair:{isBusy:()=>busy},
    mainWindow:{isDestroyed:()=>false,isVisible:()=>true,show(){},close(){closes++;},webContents:{send(){}}},
    closeApproved:false,explicitQuit:false,pendingCloseRemember:false,closeDialog:null,closeRequested:false,pendingCloseAction:'',
    toolkit:null,screenMonitor:null,performanceCapture:null,recordingService:null,highlightCutService:null,gameSessionService:null,
    updaterStartupTimer:null,appUpdater:null,telemetryService:null,rapidOcr:null,tray:null,nvidiaVibrance:null,copyTimer:null,copiedSecret:'',
    showBusinessDialog(){},
    clearTimeout,shortcutManager:{shutdown(){}}
  };
  vm.runInNewContext(segment,context);
  let prevented=0;
  const event={preventDefault(){prevented++;}};
  handlers['before-quit'](event);
  busy=false;
  handlers['before-quit'](event);
  assert.equal(prevented,2);
  assert.equal(closes,1);
  assert.equal(flushes,0);
  assert.equal(commits,0);
  context.closeApproved=true;
  handlers['before-quit'](event);
  assert.equal(prevented,3);
  assert.equal(flushes,1);
  assert.equal(commits,0);
  assert.equal(context.closeApproved,false);
  canSave=true;
  context.closeApproved=true;
  handlers['before-quit'](event);
  assert.equal(prevented,3);
  assert.equal(flushes,2);
  handlers['will-quit']();
  assert.equal(commits,1);
});

test('#22 review opens a real JSONL over 32 MiB and reads summary and arbitrary chat pages', async t => {
  const root=temporary(t);
  const dir=path.join(root,'stream-reviews','long-show');
  fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,'chat.jsonl');
  const bulk=JSON.stringify({t:1,nickname:'观众',content:'弹'.repeat(470)})+'\n';
  const count=24000;
  fs.writeFileSync(file,bulk.repeat(count)+'broken\r\n'+JSON.stringify({t:2,nickname:'观众',content:'最后一句'})+'\r\n');
  fs.writeFileSync(path.join(dir,'meta.json'),'{"status":"ended"}');
  fs.writeFileSync(path.join(dir,'viewers.jsonl'),'{"t":1,"total":42}\n');
  assert.ok(fs.statSync(file).size>32*1024*1024);
  const service=createDouyinLiveCapture({getDataDir:()=>root});
  const full=await service.loadReview('long-show');
  assert.equal(full.exists,true);
  assert.equal(full.meta.status,'ended');
  assert.equal(full.chatTotal,count+1);
  assert.equal(full.chat.length,count+1);
  assert.equal(full.viewers[0].total,42);
  const paged=await service.loadReview('long-show',{chatOffset:count,chatLimit:1});
  assert.equal(paged.chatTotal,count+1);
  assert.deepEqual(paged.chat.map(row=>row.content),['最后一句']);
  const summary=await service.loadReview('long-show',{chatLimit:0});
  assert.equal(summary.chatTotal,count+1);
  assert.deepEqual(summary.chat,[]);
});
