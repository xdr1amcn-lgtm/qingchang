const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {spawn,execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {pathToFileURL}=require('node:url');
const M=require('./recording-model');
const F=require('./recording-ffmpeg');
const {inspectRecording}=require('./recording-mp4');

const execFileAsync=promisify(execFile);
const WCAP_REFERENCE_COMMIT='aa25ccb806d7a6e1c0bfdcca863aabcd8e9badfa';
const WCAP_REFERENCE_URL='https://github.com/mmozeiko/wcap';
const WCAP_BINARY_SHA256='956157B6E9F39A55697AA095E53F199E38278FA95750CD6AC9C1D185928616DF';
const FFMPEG_VERSION='5.1.6-21-gc0067757ab';
const FFMPEG_SHA256='77B8D8F14C55F1624C333F4BEF75C0E7ED9D509514872AB30ECFD355F2262804';
const AUDIO_HELPER_BUILT_SHA256='4EB6229C8607069AE59CED205FA57311381E9F3274190D8ABD47664B3968AF90';
const CAPTURE_HELPER_SHA256='4435A00CFF8FC87BF515FCDDFAA5DFEB1BC41C166D920C9C58E5A228ED0E916A';
const WCAP_WINDOW_CLASS='qingchang_cap_win';

function delay(ms){return new Promise(resolve=>setTimeout(resolve,ms));}
function number(value){const n=Number(value);return Number.isFinite(n)?n:0;}
function startLine(line){return String(line||'').replace(/\r/g,'').split('\n').filter(Boolean).at(-1)||'';}
function cleanIntermediate(file){
 try{fs.rmSync(file,{force:true,recursive:true});}catch{}
}
function freeBytes(directory){
 try{const stat=fs.statfsSync(directory);return number(stat.bavail)*number(stat.bsize);}catch{return null;}
}
function writableDirectory(directory){
 fs.mkdirSync(directory,{recursive:true});
 const probe=path.join(directory,`.qingchang-write-${process.pid}-${Date.now()}.tmp`);
 fs.writeFileSync(probe,'ok','utf8');
 fs.rmSync(probe,{force:true});
 return true;
}
function uniquePath(directory,fileName){
 const base=path.basename(fileName,'.mp4');
 let candidate=path.join(directory,`${base}.mp4`),index=2;
 while(fs.existsSync(candidate)){candidate=path.join(directory,`${base}_${index}.mp4`);index+=1;}
 return candidate;
}
function parseSourceHandle(sourceId){const match=/^window:(\d+)(?::\d+)?$/i.exec(String(sourceId||''));return match?Number(match[1]):0;}
function area(rect){return Math.max(0,number(rect?.width))*Math.max(0,number(rect?.height));}
function titleKey(value){return String(value||'').replace(/[\u200b-\u200d\ufeff]/g,'').replace(/\s+/g,' ').trim().toLowerCase();}
function isDeltaGameWindow(row,testTitle=''){
 const processName=String(row?.processName||''),title=String(row?.title||'');
 if(testTitle&&titleKey(title)===titleKey(testTitle))return true;
 if(/^(?:csrss|winlogon|dwm|electron|applicationframehost)\.exe$/i.test(processName))return false;
 if(/应用程序错误|application\s*error|crash|error\s*report|未响应|not\s*responding/i.test(title))return false;
 if(/launcher|assistant|icreate|crash|report|webbrowser/i.test(processName))return false;
 if(/^deltaforceclient[^\\/]*shipping/i.test(processName))return true;
 return /三角洲|delta\s*force/i.test(title)&&!/启动器|登录器|助手|卸载/i.test(title);
}
function selectDeltaNativeWindow(rows,{testTitle=''}={}){
 const candidates=[];
 for(const info of rows||[]){
  if(!info||!isDeltaGameWindow(info,testTitle))continue;
  const size=area(info.rect);
  let score=0;
  if(testTitle&&titleKey(info.title)===titleKey(testTitle))score+=1200;
  if(/^deltaforceclient[^\\/]*shipping/i.test(String(info.processName||'')))score+=500;
  if(/三角洲|delta\s*force/i.test(String(info.title||'')))score+=120;
  if(size>=1280*720)score+=30;
  if(info.minimized)score-=150;
  candidates.push({info,score,size});
 }
 candidates.sort((a,b)=>b.score-a.score||b.size-a.size);
 return candidates[0]?.info||null;
}
function selectDeltaSource(sources,native){
 const nativeRows=[];
 for(const source of sources||[]){
  const handle=parseSourceHandle(source.id);
  const info=(native||[]).find(row=>number(row.handle)===handle&&titleKey(row.title)===titleKey(source.name));
  if(info)nativeRows.push(info);
 }
 const chosen=selectDeltaNativeWindow(nativeRows);
 if(!chosen)return null;
 const source=(sources||[]).find(item=>parseSourceHandle(item.id)===number(chosen.handle));
 return source?{source,info:chosen,score:1,size:area(chosen.rect)}:null;
}
function jsonLine(text){
 const line=String(text||'').trim();
 const index=line.indexOf('{');
 if(index<0)return null;
 try{return JSON.parse(line.slice(index));}catch{return null;}
}
function wcapIni({folder,width,height,fps,bitrate}){
 const lines=[
  '[wcap]',
  `OutputFolder=${path.resolve(folder)}`,
  'OpenFolder=0',
  'FragmentedOutput=1',
  'EnableLimitLength=0',
  'EnableLimitSize=0',
  'MouseCursor=0',
  'OnlyClientArea=1',
  'ShowRecordingBorder=0',
  'KeepRoundedWindowCorners=0',
  'IncludeSecondaryWindows=0',
  'HardwareEncoder=1',
  'HardwarePreferIntegrated=0',
  'GammaCorrectResize=1',
  'ImprovedColorConversion=0',
  'VideoCodec=H264',
  'VideoProfile=High',
  `VideoMaxWidth=${Math.max(2,Math.round(number(width)))}`,
  `VideoMaxHeight=${Math.max(2,Math.round(number(height)))}`,
  `VideoMaxFramerate=${Math.max(1,Math.round(number(fps)))}`,
  `VideoBitrate=${Math.max(1000,Math.round(number(bitrate)/1000))}`,
  'CaptureAudio=0',
  'ApplicationLocalAudio=0',
  'AudioCodec=AAC',
  'AudioChannels=2',
  'AudioSamplerate=48000',
  'AudioBitrate=192',
  'ShortcutMonitor=0',
  'ShortcutWindow=0',
  'ShortcutRect=0',
  ''
 ];
 return '\ufeff'+lines.join('\r\n');
}
function listWcapFiles(folder){
 try{return fs.readdirSync(folder).filter(name=>/\.mp4$/i.test(name)).map(name=>path.join(folder,name));}catch{return [];}
}
function friendlyRecordingError(text){
 const tail=startLine(text);
 if(/无法切换|切到前台|focused|foreground/i.test(tail))return '没把游戏窗口切到前台。轻场不会改录桌面；请点回游戏画面，再重新检测后重试。';
 if(/没有开始写入|没有生成|start timeout|启动超时/i.test(tail))return '录屏组件没有开始写文件。请点回游戏窗口，再重新检测后重试。';
 if(/Cannot record selected window|Cannot start|window is excluded|capture/i.test(tail))return 'Windows 不允许录制这个游戏窗口。请把游戏改成窗口或无边框模式，再试一次。';
 if(/permission|access is denied|拒绝访问|error 5/i.test(tail))return 'Windows 不让轻场读取游戏画面。请右键以管理员身份运行轻场，再试一次。';
 return '录屏组件没有启动。请重新检测游戏窗口后再试。';
}
function recycleFailureReason(error){
 const text=[error?.stderr,error?.stdout,error?.message].map(value=>String(value||'').trim()).filter(Boolean).join('\n');
 if(/正由另一进程使用|另一个进程|另一进程|being used by another process|process cannot access|sharing violation|locked/i.test(text))return '文件正在被其他程序占用，关闭占用它的程序后再试';
 if(/拒绝访问|权限不足|没有权限|access is denied|permission/i.test(text))return 'Windows 拒绝访问这个文件，请检查文件和回收站权限';
 if(/找不到|不存在|cannot find|not found/i.test(text))return '录像文件已不存在，请刷新列表后重试';
 return '文件可能正被其他程序占用，或 Windows 回收站暂时不可用';
}
function friendlySaveError(error){
 const text=String(error?.message||error||'').trim();
 const code=String(error?.code||'');
 if(/请[^。]{0,40}(?:重试|再试)/.test(text))return text;
 if(code==='ENOSPC'||/no space|disk full|磁盘空间|空间不足/i.test(text))return '磁盘空间不够，录像没有保存成功。请清理磁盘或更换保存目录后重试。';
 if(['EACCES','EPERM'].includes(code)||/access is denied|permission|拒绝访问|没有权限/i.test(text))return '保存目录没有写入权限，录像没有保存成功。请点“更换目录”，换一个能保存文件的位置。';
 if(code==='ENOENT'||/ENOENT|cannot find|找不到/i.test(text))return '保存目录不存在，录像没有保存成功。请点“更换目录”重新选择。';
 return `录像没有保存成功：${text||'没有拿到可用的录像文件'}。请检查保存目录和磁盘空间后重试。`;
}

function createRecordingService(options={}){
 const {
  app,BrowserWindow,desktopCapturer,dialog,shell,ipcMain,
  getMainWindow=()=>null,getSettings=()=>null,getRecordings=()=>[],
  persistRecordings=()=>{},onUpdate=()=>{},getSavedShortcut=()=>M.DEFAULT_SHORTCUT,
  getStorageFolders=null,chooseStorageRoot=null,changeStorageRoot=null,
  windowProvider=null,recycleFile=null
 }=options;
 let phase='idle',startedAt=0,lastSaved=null,message='',warning=null,needsAudioConfirm=false;
 let currentWindow=null,detectedAt=0,currentConfig=null,startDetails=null,metrics=null;
 let wcapProcess=null,audioProcess=null,startPromise=null,stopPromise=null;
 let wcapVideoPath='',finalPath='',systemAudioPath='',microphonePath='',ffmpegLog='',audioLog='';
 let diskTimer=null,snapshotTimer=null,snapshotPending=false;
 let lastVideoSize=0,stalledChecks=0,lastSnapshotHash=0,sameFrameChecks=0,stopRequested=false;
 let startDetailsKnown=false;
 let lastError='';
 const testTitle=String(process.env.QINGCHANG_RECORDING_TEST_WINDOW_TITLE||options.testWindowTitle||'').trim();
 const testFreeBytes=process.env.QINGCHANG_RECORDING_TEST_FREE_BYTES?number(process.env.QINGCHANG_RECORDING_TEST_FREE_BYTES):null;

 function dataSettings(){return M.normalizeSettings(getSettings?.());}
 function defaultFolder(){return path.join(app?.getPath?.('videos')||path.join(process.cwd(),'videos'),'轻场对局');}
 function folder(){
  const storageFolder=getStorageFolders?.()?.recordings;
  if(storageFolder)return path.resolve(storageFolder);
  const value=dataSettings().folder;
  return value?path.resolve(value):defaultFolder();
 }
 function recordingList(){
  return M.normalizeRecordingList(getRecordings?.()).map(item=>({
   ...item,url:item.path?pathToFileURL(item.path).href:'',missing:item.path?!fs.existsSync(item.path):true
  }));
 }
 function reference(){
  return {
   capture:{project:'wcap',commit:WCAP_REFERENCE_COMMIT,url:WCAP_REFERENCE_URL,role:'Windows Graphics Capture and MP4 encoding'},
   runtime:{
    project:'FFmpeg',version:FFMPEG_VERSION,sha256:FFMPEG_SHA256,
    audioSha256:AUDIO_HELPER_BUILT_SHA256,captureHelperSha256:CAPTURE_HELPER_SHA256,
    wcapSha256:WCAP_BINARY_SHA256
   }
  };
 }
 function status(){
  const data=dataSettings();
  return {
   phase,startedAt,elapsedMs:startedAt&&['recording','saving'].includes(phase)?Date.now()-startedAt:0,
   recordingWindow:currentWindow,detectedAt,settings:data,folder:folder(),recordings:recordingList(),
   shortcut:getSavedShortcut?.()||M.DEFAULT_SHORTCUT,savedShortcut:getSavedShortcut?.()||M.DEFAULT_SHORTCUT,
   lastSaved,message,warning,needsAudioConfirm,
   actual:startDetails?{...startDetails}:null,metrics,
   audioIsolation:false,
   audioDisclosure:data.gameSound?'会录到全部系统播放声音，包括浏览器、语音和系统提示音；麦克风单独控制。':'不录系统播放声音，只按设置决定是否录麦克风。',
   backend:{id:'wcap-wasapi-ffmpeg',label:`Windows Graphics Capture · WASAPI 系统声音 · FFmpeg ${FFMPEG_VERSION} 合并`,audioIsolation:false},
   reference:reference()
  };
 }
 function broadcast(){try{onUpdate(status());}catch(error){console.error('录制状态发送失败：',error.message);}}
 function setPhase(next,{text='',warningValue=undefined}={}){
  phase=next;
  if(text!==undefined)message=text;
  if(warningValue!==undefined)warning=warningValue;
  broadcast();
 }
 function clearTimers(){
  if(diskTimer){clearInterval(diskTimer);diskTimer=null;}
  if(snapshotTimer){clearInterval(snapshotTimer);snapshotTimer=null;}
  snapshotPending=false;
 }
 function executable(name){
  if(app?.isPackaged)return path.join(process.resourcesPath,'recording',name);
  return path.join(__dirname,'vendor','recording',name);
 }
 function ffmpegExecutable(){return path.join(executable('ffmpeg'),'ffmpeg.exe');}
 function wcapExecutable(){return executable('wcap-capture.exe');}
 function captureExecutable(){return app?.isPackaged?path.join(process.resourcesPath,'recording','recording-capture.exe'):path.join(__dirname,'vendor','recording','capture','recording-capture.exe');}
 function audioExecutable(){return app?.isPackaged?path.join(process.resourcesPath,'recording','recording-audio.exe'):path.join(__dirname,'vendor','recording','audio','recording-audio.exe');}
 function nativeHelper(){return app?.isPackaged?path.join(process.resourcesPath,'recording-native.ps1'):path.join(__dirname,'recording-native.ps1');}
 async function runNative(action,{handle=0,processId=0,filePath='',timeout=6000}={}){
  if(windowProvider&&action==='windows')return windowProvider();
  const powershell=path.join(process.env.WINDIR||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const args=['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',nativeHelper(),'-Action',action];
  if(handle)args.push('-Handle',String(handle));
  if(processId)args.push('-ProcessId',String(processId));
  if(filePath)args.push('-Path',filePath);
  const {stdout}=await execFileAsync(powershell,args,{windowsHide:true,encoding:'utf8',timeout,maxBuffer:2*1024*1024});
  const text=String(stdout||'').trim();
  if(!text)return null;
  return JSON.parse(text);
 }
 async function nativeWindows(){
  try{const value=await runNative('windows');return Array.isArray(value)?value:value?[value]:[];}
  catch(error){lastError=`读取窗口列表失败：${friendlyRecordingError(error.message)}`;return [];}
 }
 async function detectWindow(){
  const native=await nativeWindows();
  const chosen=selectDeltaNativeWindow(native,{testTitle});
  detectedAt=Date.now();
  if(!chosen){
   const launcher=native.find(info=>/三角洲|delta\s*force/i.test(String(info?.title||''))&&/launcher|启动器|登录器/i.test(`${info?.title||''} ${info?.processName||''}`));
    const message=testTitle?'没有找到本次录屏验收窗口，请先打开测试窗口。':launcher?'只找到三角洲启动器。请先进游戏；画面出现后回到轻场，点“重新检测”。':'没有找到三角洲游戏窗口。请先进游戏，再回轻场点“重新检测”。';
   currentWindow={found:false,detectedAt,message};
   return currentWindow;
  }
  if(!String(chosen.title||'').trim()){
    currentWindow={found:false,detectedAt,processName:String(chosen.processName||''),pid:number(chosen.pid),message:'找到了三角洲进程，但没有可录制的游戏窗口。请把游戏改成窗口或无边框模式，再回轻场点“重新检测”。'};
   return currentWindow;
  }
  const clientRect=chosen.clientRect;
  const sourceRect=number(clientRect?.width)>=2&&number(clientRect?.height)>=2?clientRect:chosen.rect;
  const width=Math.round(number(sourceRect?.width))||0,height=Math.round(number(sourceRect?.height))||0;
  const isTest=!!testTitle&&titleKey(chosen.title)===titleKey(testTitle);
  currentWindow={
   found:true,handle:number(chosen.handle),sourceId:`window:${number(chosen.handle)}:0`,
   title:isTest?String(chosen.title||testTitle):'三角洲行动',windowTitle:String(chosen.title||''),
   processName:String(chosen.processName||''),pid:number(chosen.pid),width,height,
   captureRect:{x:number(sourceRect?.x),y:number(sourceRect?.y),width,height},
   sizeReliable:width>=320&&height>=200,minimized:chosen.minimized===true,
   fullscreen:chosen.fullscreen===true,detectedAt,testWindow:isTest
  };
  return currentWindow;
 }
 async function refreshWindow(){const result=await detectWindow();broadcast();return result;}
 function validateFolder(target){
  const directory=path.resolve(target||folder());
   try{writableDirectory(directory);}catch(error){throw new Error(`保存目录不能写入：${error.code==='EPERM'||error.code==='EACCES'?'没有写入权限':error.message}。请点“更换目录”，换一个能写入的文件夹。`);}
  return {directory,free:freeBytes(directory)};
 }
 function checkDisk(directory,preset){
  const actual=freeBytes(directory);
  const free=testFreeBytes!==null?testFreeBytes:actual;
  const required=Math.max(256*1024*1024,preset.bitrate/8*60);
   if(free!=null&&free<required)throw new Error(`保存目录空间不够：还需要 ${M.formatBytes(required)}，当前只剩 ${M.formatBytes(free)}。请清理磁盘或更换保存目录。`);
  return {free,required};
 }
 async function runSnapshot(windowInfo){
  const output=path.join(currentConfig?.work||folder(),`qingchang-frame-${process.pid}-${Date.now()}.bmp`);
  fs.mkdirSync(path.dirname(output),{recursive:true});
  try{
   const {stdout,stderr}=await execFileAsync(captureExecutable(),['--handle',String(windowInfo.handle),'--snapshot',output],{cwd:path.dirname(captureExecutable()),windowsHide:true,timeout:7000,maxBuffer:1024*1024});
   let payload=null;
   try{payload=JSON.parse(String(stdout||'').trim());}catch{}
   if(!payload||payload.width<2||payload.height<2)throw new Error(startLine(stderr)||'没有读取到游戏画面');
   return {...payload,black:number(payload.mean)<4&&number(payload.brightRatio)<0.01};
  }catch(error){
   throw new Error(friendlyRecordingError(error.stderr||error.stdout||error.message));
  }finally{cleanIntermediate(output);}
 }
 function audioReady(payload,data){
  const found=new Set((payload?.sources||[]).map(item=>item.name));
  const errors=(payload?.errors||[]).filter(Boolean);
  if(data.gameSound&&!found.has('系统声音'))throw new Error(`没有录到系统声音：${errors.find(item=>item.includes('系统声音'))||'没有可用的播放设备'}。请检查 Windows 默认播放设备，或关闭“系统声音”后重试。`);
  if(data.microphone&&!found.has('麦克风'))throw new Error(`没有录到麦克风：${errors.find(item=>item.includes('麦克风'))||'没有找到麦克风'}。请检查麦克风连接和系统权限，或关闭“麦克风”后重试。`);
  return errors;
 }
 function waitChildLine(child,{prefix='',timeout=7000,stream='stdout'}={}){
  return new Promise((resolve,reject)=>{
   let buffer='';
    const timer=setTimeout(()=>finish(new Error('录屏组件启动太慢，这次没有开始录制。请重新检测游戏窗口后重试。')),timeout);
   const onData=chunk=>{
    buffer+=chunk.toString('utf8');
    const lines=buffer.replace(/\r/g,'\n').split('\n');
    buffer=lines.pop()||'';
    for(const line of lines){
     if(line.startsWith(prefix)){finish(null,line);return;}
    }
   };
    const onExit=code=>finish(new Error('录屏组件启动失败，这次没有开始录制。请重新检测游戏窗口后重试。'));
   const onError=error=>finish(error);
   function finish(error,line=''){
    clearTimeout(timer);
    child[stream]?.off('data',onData);
    child.off('exit',onExit);
    child.off('error',onError);
    if(error)reject(error);else resolve(line);
   }
   child[stream]?.on('data',onData);
   child.once('exit',onExit);
   child.once('error',onError);
  });
 }
 async function startAudio(data,base){
  if(!data.gameSound&&!data.microphone)return {process:null,system:'',microphone:'',errors:[],startedAt:0};
  const system=data.gameSound?`${base}.system.wav`:'';
  const microphone=data.microphone?`${base}.microphone.wav`:'';
  const args=[];
  if(system)args.push('--system',system);
  if(microphone)args.push('--mic',microphone);
  const child=spawn(audioExecutable(),args,{cwd:path.dirname(audioExecutable()),windowsHide:true,stdio:['pipe','pipe','pipe']});
  audioLog='';
  child.stderr.on('data',chunk=>{audioLog=(audioLog+chunk.toString('utf8')).slice(-12000);});
  try{
   const line=await waitChildLine(child,{prefix:'READY ',timeout:7000});
   const payload=jsonLine(line);
   if(!payload)throw new Error('录音组件没有正常启动。请重新打开轻场后再试。');
   const errors=audioReady(payload,data);
   child.stdin.write('start\n');
   await waitChildLine(child,{prefix:'STARTED',timeout:3000});
   return {process:child,system,microphone,errors,startedAt:Date.now()};
  }catch(error){
   try{child.kill();}catch{}
   child.stdin.destroy();
   if(system)cleanIntermediate(system);
   if(microphone)cleanIntermediate(microphone);
   throw new Error(`${error.message}${audioLog?'；'+startLine(audioLog):''}`);
  }
 }
 function stopAudio(){
  if(!audioProcess)return Promise.resolve(true);
  const child=audioProcess;
  audioProcess=null;
  return new Promise(resolve=>{
   let settled=false;
   const done=()=>{if(settled)return;settled=true;clearTimeout(timer);resolve(true);};
   const timer=setTimeout(()=>{try{child.kill();}catch{}done();},5000);
   child.once('exit',done);
   try{child.stdin.write('stop\n');child.stdin.end();}catch{done();}
  });
 }
 function workPaths(directory){
  const final=uniquePath(directory,M.fileName(new Date(),'三角洲行动'));
  const base=final.slice(0,-4);
  const work=path.join(directory,'.轻场临时',`qingchang-recording-${crypto.randomUUID()}`);
  return {
   final,base,work,
   wcap:path.join(work,'wcap'),
   runtime:path.join(work,'runtime'),
   system:`${base}.system.wav`,
   microphone:`${base}.microphone.wav`
  };
 }
 function prepareWcap(paths,size){
  fs.mkdirSync(paths.runtime,{recursive:true});
  fs.mkdirSync(paths.wcap,{recursive:true});
  const executablePath=path.join(paths.runtime,'wcap-capture.exe');
  fs.copyFileSync(wcapExecutable(),executablePath);
  fs.writeFileSync(path.join(paths.runtime,'wcap-capture.ini'),wcapIni({folder:paths.wcap,width:size.width,height:size.height,fps:size.fps,bitrate:size.bitrate}),'utf16le');
  return executablePath;
 }
 async function waitForWcapWindow(processId,timeout=6000){
  const started=Date.now();
  while(Date.now()-started<timeout){
   if(!wcapProcess||wcapProcess.exitCode!==null)throw new Error('录屏组件启动后马上退出了，这次没有开始录制。请重新检测游戏窗口后重试。');
   try{
    const state=await runNative('wcap-state',{processId,timeout:2500});
    if(state?.found)return state;
   }catch{}
   await delay(150);
  }
  throw new Error('录屏组件启动太慢，这次没有开始录制。请重新检测游戏窗口后重试。');
 }
 async function waitForWcapFile(directory,before,timeout=12000){
  const started=Date.now();
  while(Date.now()-started<timeout){
   if(!wcapProcess||wcapProcess.exitCode!==null)throw new Error('录屏组件中途退出，这次没有生成录像。请重新检测游戏窗口后重试。');
   const created=listWcapFiles(directory).find(file=>!before.has(file));
   if(created&&fs.existsSync(created)&&fs.statSync(created).size>0)return created;
   await delay(180);
  }
  throw new Error('录屏组件没有开始写文件，这次没有生成录像。请重新检测游戏窗口后重试。');
 }
 async function waitForWcapData(file,{timeout=5000,minBytes=32768}={}){
  const started=Date.now();
  while(Date.now()-started<timeout){
   if(!fs.existsSync(file))throw new Error('没有生成录像文件。请重新检测游戏窗口后重试。');
   if(fs.statSync(file).size>=minBytes)return true;
   await delay(180);
  }
  throw new Error('录像文件里还没有画面，这次没有开始成功。请重新检测游戏窗口后重试。');
 }
 async function waitForStableFile(file,{timeout=25000,stableMs=1000}={}){
  const started=Date.now();
  let size=-1,since=Date.now();
  while(Date.now()-started<timeout){
   if(!fs.existsSync(file))throw new Error('没有生成录像文件。请重新检测游戏窗口后重试。');
   const next=fs.statSync(file).size;
   if(next>0&&next===size){
    if(Date.now()-since>=stableMs)return true;
   }else{
    size=next;since=Date.now();
   }
   await delay(220);
  }
  throw new Error('录像文件一直没有写完。请检查保存目录和磁盘空间后重试。');
 }
 async function stopWcap(){
  if(!wcapProcess)return;
  const child=wcapProcess;
  if(child.exitCode===null&&currentConfig?.wcapProcessId){
   try{await runNative('wcap-stop',{processId:currentConfig.wcapProcessId,timeout:4000});}catch{}
  }
  if(wcapVideoPath){
   try{await waitForStableFile(wcapVideoPath);}catch{}
  }
  if(child.exitCode===null){
   try{await runNative('wcap-quit',{processId:currentConfig?.wcapProcessId||child.pid,timeout:4000});}catch{}
  }
  const ended=await Promise.race([new Promise(resolve=>child.once('exit',()=>resolve(true))),delay(3500).then(()=>false)]);
  if(!ended&&child.exitCode===null){
   try{child.kill();}catch{}
  }
  wcapProcess=null;
 }
 async function muxAudio(output){
  const inputs={video:wcapVideoPath,systemAudio:systemAudioPath,microphone:microphonePath,output};
  const offset=currentConfig?.audioStartedAt&&currentConfig?.videoStartedAt?(currentConfig.audioStartedAt-currentConfig.videoStartedAt)/1000:0;
  try{
   await execFileAsync(ffmpegExecutable(),F.muxArguments({...inputs,audioOffsetSeconds:offset}),{cwd:path.dirname(ffmpegExecutable()),windowsHide:true,timeout:120000,maxBuffer:2*1024*1024});
   return {ok:true};
  }catch(error){
   const detail=startLine(error.stderr||error.stdout||error.message);
    return {ok:false,error:detail||'没有把声音合进录像'};
  }
 }
 function normalizeRecord(file,{warningText='',hasGameAudio=false,hasMicrophone=false}={}){
  let info=null,parseError='';
  try{info=inspectRecording(file);}catch(error){parseError=error.message;}
  return M.normalizeRecording({
   id:crypto.randomUUID(),fileName:path.basename(file),path:file,createdAt:new Date().toISOString(),
   durationMs:info?.durationMs||(startedAt?Date.now()-startedAt:0),
   width:info?.width||startDetails?.width||currentConfig?.target?.width||0,
   height:info?.height||startDetails?.height||currentConfig?.target?.height||0,
   fps:info?.fps||startDetails?.fps||currentConfig?.target?.fps||0,
   presetId:currentConfig?.presetId,fileSize:fs.statSync(file).size,
   hasAudio:info?.hasAudio===true,hasGameAudio,hasMicrophone,
   warning:[warningText,parseError?'文件已经保存，但读取录像信息时出错，时长或分辨率可能显示不完整。':''].filter(Boolean).join('；')
  });
 }
 function saveRecord(record){
  const next=[record,...M.normalizeRecordingList(getRecordings?.())].filter((item,index,list)=>list.findIndex(x=>x.id===item.id)===index).slice(0,100);
  let persistError='';
  try{persistRecordings(next);}catch(error){persistError='录像文件已经保存，但最近录像列表没保存下来。重启轻场后如果列表里没有，请点“打开保存目录”查找文件。';console.error(`最近录像列表保存失败：${error.message}`);}
  lastSaved={...record,url:pathToFileURL(record.path).href,missing:false};
  const warningText=[record.warning,persistError].filter(Boolean).join('；');
  setPhase(persistError?'error':'saved',{text:warningText||'录像已保存',warningValue:warningText?{code:persistError?'record':'partial',message:warningText}:null});
  return lastSaved;
 }
 async function finalizeCapture({interrupted=false,warningText=''}={}){
  clearTimers();
  await Promise.all([stopAudio(),stopWcap()]);
  if(!wcapVideoPath||!fs.existsSync(wcapVideoPath)||fs.statSync(wcapVideoPath).size<1024)throw new Error('这次没有录到画面，录像没有生成。请确认游戏还在运行，再重新检测后重试。');
  let sourceInfo=null;
  try{sourceInfo=inspectRecording(wcapVideoPath);}catch{}
  if(sourceInfo&&sourceInfo.hasVideo===false)throw new Error('录像文件里没有画面，这次没有保存成功。请重新检测游戏窗口后重试。');
  const hasSystem=!!systemAudioPath&&fs.existsSync(systemAudioPath)&&fs.statSync(systemAudioPath).size>44;
  const hasMic=!!microphonePath&&fs.existsSync(microphonePath)&&fs.statSync(microphonePath).size>44;
  let file=wcapVideoPath;
  let audioWarning='';
  if(hasSystem||hasMic){
   const result=await muxAudio(finalPath);
   if(result.ok){
    file=finalPath;
   }else{
    audioWarning=`录像已经保存，但声音没有合进去，所以这段没有声音。请检查系统声音设置后再录。${result.error?`（${result.error}）`:''}`;
    fs.copyFileSync(wcapVideoPath,finalPath);
    file=finalPath;
   }
  }else{
   fs.copyFileSync(wcapVideoPath,finalPath);
   file=finalPath;
  }
  const warningParts=[interrupted?warningText||'录屏中断了，已经保存录下来的部分。':'',audioWarning].filter(Boolean);
  const record=normalizeRecord(file,{warningText:warningParts.join('；'),hasGameAudio:hasSystem,hasMicrophone:hasMic});
  const saved=saveRecord(record);
  cleanIntermediate(currentConfig?.work||'');
  wcapVideoPath='';finalPath='';systemAudioPath='';microphonePath='';currentConfig=null;startDetails=null;startedAt=0;
  startDetailsKnown=false;
  return saved;
 }
 async function failStart(error){
  clearTimers();
  await Promise.allSettled([stopAudio(),stopWcap()]);
  wcapProcess=null;
  cleanIntermediate(currentConfig?.work||'');
  wcapVideoPath='';finalPath='';systemAudioPath='';microphonePath='';currentConfig=null;startDetails=null;
  startDetailsKnown=false;
  lastError=error?.message||String(error);
  setPhase('error',{text:lastError,warningValue:null});
  return {ok:false,error:lastError,status:status()};
 }
 async function start(input={}){
  if(startPromise)return startPromise;
  if(['starting','recording','saving'].includes(phase))return {ok:false,error:'当前正在录制或保存，请稍候',status:status()};
  startPromise=(async()=>{
   lastError='';lastSaved=null;warning=null;metrics=null;needsAudioConfirm=false;
   const data=dataSettings(),preset=M.preset(data.quality);
   if(data.gameSound&&data.audioAcknowledged!==true){
    needsAudioConfirm=true;setPhase('idle',{text:'开始前先确认：开启“系统声音”后，浏览器、语音和系统提示音也会录进去。',warningValue:null});
    return {ok:false,code:'audio-confirm-required',error:'开始前要先确认会录到全部系统播放声音。',status:status()};
   }
   let windowInfo;
   try{windowInfo=await detectWindow();}catch(error){return failStart(error);}
    if(!windowInfo?.found)return failStart(new Error(windowInfo?.message||'没有找到三角洲游戏窗口。请先进游戏，再回轻场点“重新检测”。'));
    if(!String(windowInfo.windowTitle||'').trim())return failStart(new Error('游戏窗口现在不能录。请改成窗口或无边框模式，再点“重新检测”。'));
    if(windowInfo.minimized)return failStart(new Error('三角洲窗口已经最小化。请先恢复游戏窗口，再开始录制。'));
    if(!windowInfo.sizeReliable)return failStart(new Error('没有读到游戏窗口大小。请恢复游戏窗口，再点“重新检测”。'));
   let targetFolder;
   try{targetFolder=validateFolder(data.folder);checkDisk(targetFolder.directory,preset);}catch(error){return failStart(error);}
   const size=M.targetSize(windowInfo.width,windowInfo.height,data.quality);
   const paths=workPaths(targetFolder.directory);
   currentConfig={
    requestId:crypto.randomUUID(),target:size,presetId:preset.id,gameSound:data.gameSound,microphone:data.microphone,
    audioAcknowledged:data.audioAcknowledged,work:paths.work
   };
   finalPath=paths.final;wcapVideoPath='';
   setPhase('starting',{text:'正在检查游戏窗口…',warningValue:null});
   try{
    let preflightWarning=null;
    try{
     const frame=await runSnapshot(windowInfo);
      if(frame.black)throw new Error('游戏画面是黑的，轻场没法录。请把游戏改成窗口或无边框模式，再开始录制。');
     lastSnapshotHash=frame.hash;sameFrameChecks=0;
    }catch(error){
     if(/画面持续发黑/.test(error.message))throw error;
      preflightWarning={code:'preflight',message:`开始前没读到游戏画面，录制还会继续。如果录像发黑，请点“重新检测”后再试：${error.message}`};
    }
    const audioStarted=await startAudio(data,paths.base);
    audioProcess=audioStarted.process;systemAudioPath=audioStarted.system;microphonePath=audioStarted.microphone;
    currentConfig.audioStartedAt=audioStarted.startedAt;
    const runtimeExecutable=prepareWcap(paths,size);
    const before=new Set(listWcapFiles(paths.wcap));
    wcapProcess=spawn(runtimeExecutable,[],{cwd:paths.runtime,windowsHide:true,stdio:'ignore'});
    currentConfig.wcapProcessId=wcapProcess.pid;
    wcapProcess.once('exit',()=>{
     if(stopRequested||phase==='saving')return;
     if(['starting','recording'].includes(phase)){
       warning={code:'interrupted',message:'录屏中断了，正在保存已经录下来的部分。'};
       stop({reason:'interrupted',savingText:'录屏中断了，正在保存已经录下来的部分…'}).catch(error=>console.error('保存中断录像失败：',error.message));
     }
    });
    await waitForWcapWindow(wcapProcess.pid);
    currentConfig.videoStartedAt=Date.now();
    const startedResult=await runNative('wcap-start',{processId:wcapProcess.pid,handle:windowInfo.handle,timeout:5000});
    if(!startedResult?.found)throw new Error('录屏组件没有响应，这次没有开始录制。请重新检测后重试。');
    if(!startedResult.focused){
     throw new Error('没把游戏窗口切到前台。轻场不会改录桌面；请点回游戏画面，再重新检测后重试。');
    }
    if(!startedResult.sent)throw new Error('没有把录制指令送到游戏窗口。请点回游戏后重试。');
    wcapVideoPath=await waitForWcapFile(paths.wcap,before,12000);
    await waitForWcapData(wcapVideoPath);
    startedAt=Date.now();
    startDetails={width:size.width,height:size.height,fps:size.fps,sourceWidth:windowInfo.width,sourceHeight:windowInfo.height,systemAudio:!!systemAudioPath,microphone:!!microphonePath};
    startDetailsKnown=true;
    metrics={fileBytes:fs.statSync(wcapVideoPath).size,sourceFps:size.fps,dropped:0};
    lastVideoSize=0;stalledChecks=0;
    const warnings=[preflightWarning?.message,...(audioStarted.errors||[])];
    setPhase('recording',{text:audioStarted.errors.length?audioStarted.errors.join('；'):'正在录制',warningValue:preflightWarning||(audioStarted.errors.length?{code:'audio',message:audioStarted.errors.join('；')}:null)});
    if(preflightWarning)console.warn(warnings.join('；'));
    startMonitors();
    return {ok:true,status:status()};
   }catch(error){
    return failStart(error);
   }
  })().finally(()=>{startPromise=null;});
  return startPromise;
 }
 function startMonitors(){
  clearTimers();
  diskTimer=setInterval(()=>{
   if(phase!=='recording')return;
   const actual=freeBytes(path.dirname(finalPath));
   const free=testFreeBytes!==null?testFreeBytes:actual;
   if(free!=null&&free<128*1024*1024){warning={code:'disk',message:'磁盘可用空间不足，已自动结束并保存已有录像。'};stop({reason:'disk-full',savingText:'磁盘空间不足，正在结束并保存已有录像…'}).catch(()=>{});return;}
   if(wcapVideoPath&&fs.existsSync(wcapVideoPath)){
    const size=fs.statSync(wcapVideoPath).size;
    metrics={...(metrics||{}),fileBytes:size};
    if(size===lastVideoSize){stalledChecks+=1;if(stalledChecks>=4)warning={code:'frozen',message:'录像文件长时间没有增长，画面可能停住。请回游戏确认。'};}else{lastVideoSize=size;stalledChecks=0;}
   }
   broadcast();
  },2500);
  snapshotTimer=setInterval(async()=>{
   if(phase!=='recording'||snapshotPending||!currentWindow?.handle)return;
   snapshotPending=true;
   try{
    const frame=await runSnapshot(currentWindow);
    const black=number(frame.mean)<4&&number(frame.brightRatio)<0.01;
    if(black){
     warning={code:'black',message:'画面持续发黑。请确认游戏仍显示在窗口中；独占全屏可能无法被轻场捕获。'};
     sameFrameChecks=0;
    }else if(Number(frame.hash)!==lastSnapshotHash){
     lastSnapshotHash=Number(frame.hash);sameFrameChecks=0;
    }else{
     sameFrameChecks+=1;
     if(sameFrameChecks>=3)warning={code:'frozen',message:'画面连续约半分钟没有变化，可能已经停住或卡死。请回游戏确认；录像仍会继续保存。'};
    }
   }catch{}
   finally{snapshotPending=false;}
  },8000);
 }
 async function stop({forQuit=false,reason='manual',savingText=''}={}){
  if(stopPromise)return stopPromise;
  if(phase==='starting'&&startPromise){await startPromise;if(phase!=='recording')return null;}
  if(!['starting','recording','saving'].includes(phase)){
   if(phase==='saved')return lastSaved;
   if(phase==='error')return null;
   return true;
  }
  stopPromise=(async()=>{
   stopRequested=true;clearTimers();
   setPhase('saving',{text:savingText||(forQuit?'退出前正在结束并保存录像…':'正在保存录像…'),warningValue:warning});
   try{
    return await finalizeCapture({interrupted:reason!=='manual',warningText:warning?.message||'录制中断，已保留可播放部分。'});
   }catch(error){
    await Promise.allSettled([stopAudio(),stopWcap()]);
    cleanIntermediate(currentConfig?.work||'');
    currentConfig=null;startDetails=null;startedAt=0;wcapVideoPath='';finalPath='';systemAudioPath='';microphonePath='';
    startDetailsKnown=false;
    setPhase('error',{text:`录像保存失败：${friendlySaveError(error)}`,warningValue:null});
    return null;
   }finally{stopRequested=false;}
  })().finally(()=>{stopPromise=null;});
  return stopPromise;
 }
 async function toggle(){
  if(['recording','saving','starting'].includes(phase))return stop();
  return start();
 }
 async function updateSettings(patch={}){
  if(['starting','recording','saving'].includes(phase))throw new Error('录制或保存过程中不能修改录制设置');
  const previous=dataSettings(),next=M.normalizeSettings({...previous,...patch});
  if(!M.PRESETS.some(item=>item.id===next.quality))throw new Error('画质选项无效');
  if((next.gameSound!==previous.gameSound||next.microphone!==previous.microphone)&&next.gameSound)next.audioAcknowledged=false;
  await options.saveSettings?.(next);
  needsAudioConfirm=next.gameSound===true&&next.audioAcknowledged!==true;
  broadcast();return status();
 }
 async function chooseFolder(){
  if(chooseStorageRoot){
   const selected=await chooseStorageRoot();
   if(selected?.canceled||!selected?.root)return {canceled:true,status:status()};
   if(!changeStorageRoot)throw new Error('保存位置设置尚未准备好，请重试');
   const applied=await changeStorageRoot(selected.root);
   broadcast();
   return {canceled:false,folder:applied.root,previousRoot:applied.previousRoot,message:applied.message,status:status()};
  }
  const result=await dialog.showOpenDialog(getMainWindow(),{title:'选择对局录像保存位置',defaultPath:folder(),properties:['openDirectory','createDirectory']});
  if(result.canceled||!result.filePaths[0])return {canceled:true,status:status()};
  const directory=path.resolve(result.filePaths[0]);
  validateFolder(directory);
  const next=M.normalizeSettings({...dataSettings(),folder:directory});
  await options.saveSettings?.(next);broadcast();return {canceled:false,folder:directory,status:status()};
 }
 async function acknowledgeAudio(){const next=M.normalizeSettings({...dataSettings(),audioAcknowledged:true});await options.saveSettings?.(next);needsAudioConfirm=false;broadcast();return status();}
 async function openFolder(){const directory=validateFolder(folder()).directory;const error=await shell.openPath(directory);if(error)throw new Error(`打不开保存目录：${error}。请点“更换目录”，重新选一个文件夹。`);return {ok:true,path:directory};}
 async function openFile(id){const record=recordingList().find(item=>item.id===id);if(!record)throw new Error('没有找到这段录像，请刷新最近录像后重试');if(record.missing)throw new Error('这段录像的文件已经被移动或删除，不能再播放');const error=await shell.openPath(record.path);if(error)throw new Error(`打不开这段录像：${error}。文件可能已损坏，或系统缺少对应的播放组件。`);return {ok:true,path:record.path};}
 async function remove(id){
  if(isActive())throw new Error('正在录制或保存。结束后才能删除这段录像');
  const records=M.normalizeRecordingList(getRecordings?.());
  const record=records.find(item=>item.id===id);
  if(!record)throw new Error('录像记录不存在');
  const remaining=records.filter(item=>item.id!==id);
  const existed=fs.existsSync(record.path);
  if(existed){
   try{
    if(recycleFile)await recycleFile(record.path);
    else await runNative('recycle',{filePath:record.path,timeout:12000});
   }catch(error){
    throw new Error(`没有移到回收站：${recycleFailureReason(error)}`);
   }
  }
  try{
   persistRecordings(remaining);
  }catch(error){
   broadcast();
   throw new Error(existed?`文件已移到回收站，但录像列表未保存：${error.message}`:`录像文件已不存在，但列表未保存：${error.message}`);
  }
  broadcast();
  return {ok:true,id,mode:existed?'recycle':'missing',status:status()};
 }
 async function shutdown(){
  clearTimers();
  if(['starting','recording','saving'].includes(phase))return stop({forQuit:true});
  return true;
 }
 function isActive(){return ['starting','recording','saving'].includes(phase);}
 function protectedPaths(){return [wcapVideoPath,finalPath,systemAudioPath,microphonePath].filter(Boolean);}

 if(ipcMain){
  const senderOk=event=>event.sender===getMainWindow()?.webContents;
  ipcMain.handle('qingchang:recording-status',event=>{if(!senderOk(event))throw new Error('无效的录制状态请求');return status();});
  ipcMain.handle('qingchang:recording-refresh-window',event=>{if(!senderOk(event))throw new Error('无效的窗口刷新请求');return refreshWindow();});
  ipcMain.handle('qingchang:recording-settings',async(event,patch)=>{if(!senderOk(event))throw new Error('无效的录制设置请求');return updateSettings(patch);});
  ipcMain.handle('qingchang:recording-choose-folder',event=>{if(!senderOk(event))throw new Error('无效的保存目录请求');return chooseFolder();});
  ipcMain.handle('qingchang:recording-start',event=>{if(!senderOk(event))throw new Error('无效的开始录制请求');return start();});
  ipcMain.handle('qingchang:recording-stop',event=>{if(!senderOk(event))throw new Error('无效的停止录制请求');return stop().then(saved=>({ok:!!saved,status:status()}));});
  ipcMain.handle('qingchang:recording-toggle',event=>{if(!senderOk(event))throw new Error('无效的录制切换请求');return toggle();});
  ipcMain.handle('qingchang:recording-audio-ack',event=>{if(!senderOk(event))throw new Error('无效的声音确认请求');return acknowledgeAudio();});
  ipcMain.handle('qingchang:recording-open-folder',event=>{if(!senderOk(event))throw new Error('无效的保存目录请求');return openFolder();});
  ipcMain.handle('qingchang:recording-open-file',(event,id)=>{if(!senderOk(event))throw new Error('无效的播放录像请求');return openFile(id);});
  ipcMain.handle('qingchang:recording-remove',(event,id)=>{if(!senderOk(event))throw new Error('无效的删除录像请求');return remove(id);});
 }
 return {
  status,start,stop,toggle,refreshWindow,updateSettings,chooseFolder,acknowledgeAudio,openFolder,openFile,remove,shutdown,isActive,broadcast,protectedPaths,
  reference:reference(),detectWindow,
  _test:{parseSourceHandle,isDeltaGameWindow,selectDeltaNativeWindow,selectDeltaSource,wcapIni,listWcapFiles,workPaths,WCAP_REFERENCE_COMMIT,WCAP_BINARY_SHA256,FFMPEG_SHA256}
 };
}

module.exports={createRecordingService,selectDeltaSource,selectDeltaNativeWindow,isDeltaGameWindow,WCAP_REFERENCE_COMMIT,WCAP_REFERENCE_URL,WCAP_BINARY_SHA256,FFMPEG_VERSION,FFMPEG_SHA256};
