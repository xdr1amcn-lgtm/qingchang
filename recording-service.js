const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {spawn,execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {pathToFileURL}=require('node:url');
const M=require('./recording-model');
const F=require('./recording-ffmpeg');
const S=require('./stream-review-model');
const {inspectRecording,hasFirstFrame}=require('./recording-mp4');
const {redactLogContent}=require('./diagnostic-log-export');

const execFileAsync=promisify(execFile);
const WCAP_REFERENCE_COMMIT='aa25ccb806d7a6e1c0bfdcca863aabcd8e9badfa';
const WCAP_REFERENCE_URL='https://github.com/mmozeiko/wcap';
const WCAP_BINARY_SHA256='BEA30B2411D8E53059B526034E7446B15D3D899481310018FB2E8296ABC07017';
const FFMPEG_VERSION='5.1.6-21-gc0067757ab';
const FFMPEG_SHA256='77B8D8F14C55F1624C333F4BEF75C0E7ED9D509514872AB30ECFD355F2262804';
const AUDIO_HELPER_BUILT_SHA256='0ED05B1EDF46BBE9C044A3025000D38177CC2845C4A5D5B01261CEEE6FFF0C1B';
const CAPTURE_HELPER_SHA256='4435A00CFF8FC87BF515FCDDFAA5DFEB1BC41C166D920C9C58E5A228ED0E916A';
const WCAP_WINDOW_CLASS='qingchang_cap_win';
const AUDIO_PENDING_MESSAGE='这段录像的声音没保存上，点「恢复声音」找回来。';
const WCAP_ERROR_LOG_LIMIT=4000;
const RECORDING_FAILURE_ARCHIVE_LIMIT=512*1024;

function delay(ms){return new Promise(resolve=>setTimeout(resolve,ms));}
function number(value){const n=Number(value);return Number.isFinite(n)?n:0;}
function startLine(line){return String(line||'').replace(/\r/g,'').split('\n').filter(Boolean).at(-1)||'';}
function cleanIntermediate(file){
 try{fs.rmSync(file,{force:true,recursive:true});}catch{}
}
function validAac(file){try{return !!file&&fs.existsSync(file)&&fs.statSync(file).size>=7;}catch{return false;}}
function appendRecordingLog(workDir,label,error,details=''){
  if(!workDir)return;
  try{
   fs.mkdirSync(workDir,{recursive:true});
   const text=[`[${new Date().toISOString()}] ${label}`,String(error?.stack||error?.message||error||''),String(details||'')].filter(Boolean).join('\n');
   fs.appendFileSync(path.join(workDir,'recording.log'),`${text}\n\n`,'utf8');
  }catch{}
}
function redactedWcapErrorLog(value,limit=WCAP_ERROR_LOG_LIMIT){
 return redactLogContent(String(value||'').slice(-Math.max(limit*2,limit))).slice(-Math.max(1,Number(limit)||WCAP_ERROR_LOG_LIMIT));
}
function shouldEmitWcapDiagnostic(phase,now,lastAt,throttleMs=1000){
 return phase!=='recording'||Number(now)-Number(lastAt)>=Number(throttleMs);
}
function readTail(file,maxBytes){
 try{
  const stat=fs.statSync(file);
  const length=Math.min(stat.size,Math.max(1,Number(maxBytes)||RECORDING_FAILURE_ARCHIVE_LIMIT));
  const handle=fs.openSync(file,'r');
  try{
   const buffer=Buffer.alloc(length);
   const offset=Math.max(0,stat.size-length);
   const read=fs.readSync(handle,buffer,0,length,offset);
   return buffer.subarray(0,read).toString('utf8');
  }finally{fs.closeSync(handle);}
 }catch{return '';}
}
function persistRecordingFailureLog(workDir,userDataDir,details={}){
 if(!workDir||!userDataDir)return '';
 const source=path.join(workDir,'recording.log');
 if(!fs.existsSync(source))return '';
 try{
  const logs=path.join(userDataDir,'logs');
  const target=path.join(logs,'recording-last-failure.log');
  fs.mkdirSync(logs,{recursive:true});
  fs.rmSync(`${target}.2`,{force:true});
  if(fs.existsSync(`${target}.1`))fs.renameSync(`${target}.1`,`${target}.2`);
  if(fs.existsSync(target))fs.renameSync(target,`${target}.1`);
  const header=[
   `[${new Date().toISOString()}] 录制启动失败`,
   JSON.stringify({...details,sourceLog:'recording.log'})
  ].join('\n');
  const body=redactLogContent(readTail(source,RECORDING_FAILURE_ARCHIVE_LIMIT));
  fs.writeFileSync(target,`${header}\n${body}\n`,'utf8');
  return target;
 }catch(error){
  try{console.error(`录制失败日志归档失败：${error.message}`);}catch{}
  return '';
 }
}
function keepRecordingWork(){return process.env.QINGCHANG_KEEP_RECORDING_WORK==='1';}
function retainIntermediate(file,label,{force=false}={}){
 if(!file)return;
 if(force||keepRecordingWork()){console.log(`保留录制中间文件（${label}）：${file}`);return;}
 cleanIntermediate(file);
}
function planChapters({clips=[],startMs=0,durationMs=0}={}){
 const start=Number(startMs),duration=Math.max(0,Number(durationMs)||0);
 if(!Number.isFinite(start)||duration<=0)return {clips:[],droppedMarks:0,chapters:[]};
 const end=start+duration,source=Array.isArray(clips)?clips:[];
 const kept=source.filter(clip=>{const at=Date.parse(clip?.at);return Number.isFinite(at)&&at>=start&&at<end;});
 return {
  clips:kept,droppedMarks:Math.max(0,source.length-kept.length),
  chapters:S.chaptersForRecording(kept,{videoStartedAt:new Date(start).toISOString(),durationMs:duration})
 };
}
function spokenDuration(ms){
 const total=Math.max(0,Math.floor((Number(ms)||0)/1000));
 const hours=Math.floor(total/3600),minutes=Math.floor(total%3600/60),seconds=total%60;
 if(hours)return `${hours} 小时${minutes?` ${minutes} 分`:''}`;
 if(total<60)return `${seconds} 秒`;
 if(seconds===0)return `${minutes} 分钟`;
 return `${minutes} 分 ${seconds} 秒`;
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
 if(testTitle&&titleKey(title).startsWith(titleKey(testTitle)))return true;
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
  if(testTitle&&titleKey(info.title).startsWith(titleKey(testTitle)))score+=1200;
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
function wcapIni({folder,width,height,fps,bitrate,preferIntegrated=false,captureScope='window'}){
 const lines=[
  '[wcap]',
  `OutputFolder=${path.resolve(folder)}`,
  'OpenFolder=0',
  'FragmentedOutput=1',
  'EnableLimitLength=0',
  'EnableLimitSize=0',
  'MouseCursor=0',
  `OnlyClientArea=${captureScope==='monitor'?0:1}`,
  'ShowRecordingBorder=0',
  'KeepRoundedWindowCorners=0',
  'IncludeSecondaryWindows=0',
  'HardwareEncoder=1',
  `HardwarePreferIntegrated=${preferIntegrated?1:0}`,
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
  userDataDir='',
  getMainWindow=()=>null,getSettings=()=>null,getRecordings=()=>[],
  persistRecordings=()=>{},onUpdate=()=>{},getSavedShortcut=()=>M.DEFAULT_SHORTCUT,
  onDiagnostic=()=>{},
  getStorageFolders=null,chooseStorageRoot=null,changeStorageRoot=null,
  getActiveSessionId=()=>'',getChapters=()=>[],
  windowProvider=null,nativeRunner=null,recycleFile=null,muxRunner=null,probeAudioDuration=null,muxStallMs=90000,autoRecover=true
 }=options;
 let phase='idle',startedAt=0,lastSaved=null,message='',warning=null,needsAudioConfirm=false;
 let currentWindow=null,detectedAt=0,currentConfig=null,startDetails=null,metrics=null;
 let wcapProcess=null,audioProcess=null,startPromise=null,stopPromise=null;
 let cancelStart=false;
 let wcapVideoPath='',finalPath='',systemAudioPath='',microphonePath='',ffmpegLog='',audioLog='';
 let diskTimer=null,healthTimer=null;
 let lastVideoSize=0,lastEncodedFrames=-1,stalledChecks=0,stopRequested=false;
 let wcapStats=null,wcapErrorLog='',lastWcapStatsAt=0,wcapLastExitCode=null;
 let lastWcapDiagnosticAt=0;
 let startDetailsKnown=false;
 let lastError='';
  let saveProgress=null,diskConfirm=null,recovery=null,recoveryPromise=null;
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
    lastSaved,message,warning,needsAudioConfirm,saveProgress,diskConfirm,recovery,
   actual:startDetails?{...startDetails}:null,metrics,
   captureScope:currentConfig?.captureScope||data.captureScope,
   audioIsolation:false,
   audioDisclosure:data.gameSound?'会录到全部系统播放声音，包括浏览器、语音和系统提示音；麦克风单独控制。':'不录系统播放声音，只按设置决定是否录麦克风。',
   backend:{id:'wcap-wasapi-ffmpeg',label:`Windows Graphics Capture${(currentConfig?.captureScope||data.captureScope)==='monitor'?'（整个显示器）':'（游戏窗口）'} · WASAPI 系统声音 · FFmpeg ${FFMPEG_VERSION} 合并`,audioIsolation:false},
   reference:reference()
  };
 }
 function broadcast(){try{onUpdate(status());}catch(error){console.error('录制状态发送失败：',error.message);}}
 function emitDiagnostic(type,message,details={}){
  try{onDiagnostic({type:String(type||'recording'),message:String(message||'').slice(0,4000),...details});}catch(_){}
 }
 function setPhase(next,{text='',warningValue=undefined}={}){
  const previous=phase;
  phase=next;
  if(text!==undefined)message=text;
  if(warningValue!==undefined)warning=warningValue;
  if(previous!==phase)emitDiagnostic(phase==='error'?'recording-error':`recording-${phase}`,message||phase,{previous,phase,warning:warning?.message||''});
  broadcast();
 }
 function clearTimers(){
  if(diskTimer){clearInterval(diskTimer);diskTimer=null;}
  if(healthTimer){clearInterval(healthTimer);healthTimer=null;}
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
 async function runNative(action,{handle=0,processId=0,filePath='',mode='window',timeout=6000}={}){
  if(windowProvider&&action==='windows')return windowProvider();
  if(nativeRunner)return nativeRunner(action,{handle,processId,filePath,mode,timeout});
  const powershell=path.join(process.env.WINDIR||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const args=['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',nativeHelper(),'-Action',action];
  if(handle)args.push('-Handle',String(handle));
  if(processId)args.push('-ProcessId',String(processId));
  if(filePath)args.push('-Path',filePath);
  if(mode==='monitor')args.push('-Mode','monitor');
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
  const isTest=!!testTitle&&titleKey(chosen.title).startsWith(titleKey(testTitle));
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
 async function detectMonitor(){
  let monitor=null;
  try{monitor=await runNative('monitor-at-cursor',{timeout:5000});}
  catch(error){throw new Error(`没有读到鼠标所在显示器：${friendlyRecordingError(error.message)}`);}
  const width=Math.round(number(monitor?.width)),height=Math.round(number(monitor?.height));
  detectedAt=Date.now();
  if(monitor?.found!==true||width<320||height<200){
   currentWindow={found:false,detectedAt,message:'没有读到鼠标所在显示器。请把鼠标放到游戏屏幕内，再重新检测。'};
   return currentWindow;
  }
  currentWindow={
   found:true,handle:0,sourceId:'monitor:cursor',title:'显示器兼容捕获',windowTitle:'鼠标所在显示器',
   processName:'',pid:0,width,height,captureRect:{x:number(monitor.x),y:number(monitor.y),width,height},
   sizeReliable:true,minimized:false,fullscreen:false,detectedAt,captureScope:'monitor',
   primary:monitor.primary===true,cursor:{x:number(monitor.cursorX),y:number(monitor.cursorY)}
  };
  return currentWindow;
 }
 async function refreshWindow(){
  const result=dataSettings().captureScope==='monitor'?await detectMonitor():await detectWindow();
  broadcast();return result;
 }
 function validateFolder(target){
  const directory=path.resolve(target||folder());
   try{writableDirectory(directory);}catch(error){throw new Error(`保存目录不能写入：${error.code==='EPERM'||error.code==='EACCES'?'没有写入权限':error.message}。请点“更换目录”，换一个能写入的文件夹。`);}
  return {directory,free:freeBytes(directory)};
 }
 function checkDisk(directory,preset){
  const actual=freeBytes(directory);
  const free=testFreeBytes!==null?testFreeBytes:actual;
  const required=Math.ceil((number(preset?.bitrate)+192000*2)/8*3*3600*1.08);
  const hours=free==null?null:Math.max(0,free/((number(preset?.bitrate)+192000*2)/8*3600*1.08));
  return {free,required,hours,low:free!=null&&free<required};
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
  if(!data.gameSound&&!data.microphone)return {process:null,system:'',microphone:'',errors:[],startedAt:0,startedTimes:{}};
  const system=data.gameSound?`${base}.system.aac`:'';
  const microphone=data.microphone?`${base}.microphone.aac`:'';
  const args=['--ffmpeg',ffmpegExecutable()];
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
   const startedLine=await waitChildLine(child,{prefix:'STARTED',timeout:5000});
   const startedPayload=jsonLine(startedLine);
   const systemStartedAt=number(startedPayload?.sources?.['系统声音']);
   const microphoneStartedAt=number(startedPayload?.sources?.['麦克风']);
   const startedTimes={system:systemStartedAt||0,microphone:microphoneStartedAt||0};
   const latencies={
    system:(number(startedPayload?.latency?.['系统声音'])||0)/10000,
    microphone:(number(startedPayload?.latency?.['麦克风'])||0)/10000
   };
   const positiveStarts=[systemStartedAt,microphoneStartedAt].filter(value=>value>0);
   const startedAt=positiveStarts.length?Math.min(...positiveStarts):Date.now();
    let eventBuffer='';
    child.stdout.on('data',chunk=>{
     eventBuffer+=chunk.toString('utf8');
     const lines=eventBuffer.replace(/\r/g,'\n').split('\n');
     eventBuffer=lines.pop()||'';
     for(const line of lines){
      if(!line.startsWith('EVENT '))continue;
      const event=jsonLine(line.slice(6));
      if(event?.code!=='audio-device-changed')continue;
      const message='耳机换了，游戏声音没录上，请重新开始录制。';
      warning={code:'audio-device',message};
      if(phase==='recording')broadcast();
     }
    });
   return {process:child,system,microphone,errors,startedAt,startedTimes,latencies};
  }catch(error){
    appendRecordingLog(path.dirname(base),'音频采集启动失败',error,audioLog);
   try{child.kill();}catch{}
   child.stdin.destroy();
   if(system)cleanIntermediate(system);
   if(microphone)cleanIntermediate(microphone);
    throw new Error('音频采集没有启动成功。请重新打开轻场后再试。');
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
    system:`${base}.system.aac`,
    microphone:`${base}.microphone.aac`
  };
 }
 function prepareWcap(paths,size,{hardwarePreferIntegrated=false,captureScope='window'}={}){
  fs.mkdirSync(paths.runtime,{recursive:true});
  fs.mkdirSync(paths.wcap,{recursive:true});
  const executablePath=path.join(paths.runtime,'wcap-capture.exe');
  fs.copyFileSync(wcapExecutable(),executablePath);
  fs.writeFileSync(path.join(paths.runtime,'wcap-capture.ini'),wcapIni({folder:paths.wcap,width:size.width,height:size.height,fps:size.fps,bitrate:size.bitrate,preferIntegrated:hardwarePreferIntegrated,captureScope}),'utf16le');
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
 async function waitForWcapData(file,{timeout=5000}={}){
  const started=Date.now();
  while(Date.now()-started<timeout){
   if(!fs.existsSync(file))throw new Error('没有生成录像文件。请重新检测游戏窗口后重试。');
   try{if(hasFirstFrame(file))return true;}catch{}
   await delay(180);
  }
  throw new Error('录像文件里还没有画面，这次没有开始成功。请重新检测游戏窗口后重试。');
 }
 function observeWcapOutput(child,{hardwarePreferIntegrated=false}={}){
  let outputBuffer='';wcapErrorLog='';wcapStats=null;lastWcapStatsAt=0;lastWcapDiagnosticAt=0;
  const consume=chunk=>{
   outputBuffer=(outputBuffer+chunk.toString('utf8')).slice(-32000);
   const lines=outputBuffer.replace(/\r/g,'\n').split('\n');
   outputBuffer=lines.pop()||'';
   for(const line of lines){
    if(line.startsWith('CAPTURE_STARTED ')){
     const started=jsonLine(line.slice(16));
     const firstFrameAt=number(started?.at);
     if(firstFrameAt&&currentConfig&&!currentConfig.firstFrameAt){
      currentConfig.firstFrameAt=firstFrameAt;
      currentConfig.videoStartedAt=firstFrameAt;
      metrics={...(metrics||{}),firstFrameAt,wcapProcessId:child.pid};
     }
     continue;
    }
    if(!line.startsWith('STATS '))continue;
    const stats=jsonLine(line.slice(6));
    if(!stats||child!==wcapProcess)continue;
    const baseFps=number(currentConfig?.target?.fps)||number(stats.baseFps)||0;
    const activeFps=number(stats.fps)||baseFps;
    const encoded=number(stats.encoded),received=number(stats.received),repeated=number(stats.repeated),dropped=number(stats.dropped);
    wcapStats={...stats,encoded,received,repeated,dropped,fps:activeFps,hardwarePreferIntegrated};
    lastWcapStatsAt=Date.now();
    if(currentConfig){
     currentConfig.activeFps=activeFps;
     if(activeFps&&baseFps&&activeFps<baseFps)currentConfig.adaptiveStruggled=true;
     if(stats.struggling===true)currentConfig.adaptiveStruggled=true;
    }
    let fileBytes=metrics?.fileBytes||0;
    try{fileBytes=wcapVideoPath&&fs.existsSync(wcapVideoPath)?fs.statSync(wcapVideoPath).size:fileBytes;}catch{}
    metrics={...(metrics||{}),wcapProcessId:child.pid,fileBytes,sourceFps:baseFps,fps:activeFps,received,encoded,repeated,dropped,adaptive:activeFps<baseFps,hardwarePreferIntegrated};
    appendRecordingLog(currentConfig?.work||'', '录屏统计', JSON.stringify(wcapStats));
    if(phase==='recording')broadcast();
   }
  };
  child.stdout?.on('data',consume);
  child.stderr?.on('data',chunk=>{
   const text=chunk.toString('utf8');
   wcapErrorLog=(wcapErrorLog+text).slice(-16000);
   const now=Date.now();
   if(text.trim()&&shouldEmitWcapDiagnostic(phase,now,lastWcapDiagnosticAt,1000)){
    lastWcapDiagnosticAt=now;
    emitDiagnostic('wcap-stderr',String(text).trim().slice(-4000),{phase,capturedBytes:text.length});
   }
   if(text.trim())console.error(`wcap stderr: ${text.trim()}`);
  });
 }
 async function abortWcap(){
  if(!wcapProcess)return;
  const child=wcapProcess,processId=currentConfig?.wcapProcessId||child.pid;
  if(child.exitCode===null){
   try{await runNative('wcap-quit',{processId,timeout:4000});}catch{}
  }
  const ended=await Promise.race([new Promise(resolve=>child.once('exit',()=>resolve(true))),delay(2500).then(()=>false)]);
  if(!ended&&child.exitCode===null){try{child.kill();}catch{}}
  if(wcapProcess===child)wcapProcess=null;
 }
 function checkStartCanceled(){
  if(!cancelStart)return;
  const error=new Error('已取消开始录屏');
  error.code='RECORDING_START_CANCELED';
  throw error;
 }
 async function startWcapAttempt(paths,size,windowInfo,hardwarePreferIntegrated,captureScope='window'){
  const runtimeExecutable=prepareWcap(paths,size,{hardwarePreferIntegrated,captureScope});
  const before=new Set(listWcapFiles(paths.wcap));
  const child=spawn(runtimeExecutable,[],{cwd:paths.runtime,windowsHide:true,stdio:['ignore','pipe','pipe']});
  wcapProcess=child;
  wcapLastExitCode=null;
  currentConfig.wcapProcessId=child.pid;
  currentConfig.hardwarePreferIntegrated=hardwarePreferIntegrated;
  currentConfig.captureScope=captureScope;
   delete currentConfig.firstFrameAt;
   delete currentConfig.captureStoppedAt;
  wcapVideoPath='';
  metrics={fileBytes:0,sourceFps:size.fps,fps:size.fps,received:0,encoded:0,repeated:0,dropped:0,hardwarePreferIntegrated};
  lastVideoSize=0;lastEncodedFrames=-1;stalledChecks=0;
  observeWcapOutput(child,{hardwarePreferIntegrated});
  child.once('exit',exitCode=>{
   wcapLastExitCode=Number.isInteger(exitCode)?exitCode:-1;
   if(wcapProcess!==child||stopRequested||phase==='saving')return;
   if(phase==='recording'){
    warning={code:'interrupted',message:'录屏中断了，正在保存已经录下来的部分。'};
    stop({reason:'interrupted',savingText:'录屏中断了，正在保存已经录下来的部分…'}).catch(error=>console.error('保存中断录像失败：',error.message));
   }
  });
  await waitForWcapWindow(child.pid);
  checkStartCanceled();
  currentConfig.videoStartedAt=Date.now();
  const startedResult=await runNative('wcap-start',{processId:child.pid,handle:windowInfo.handle,mode:captureScope==='monitor'?'monitor':'window',timeout:5000});
  if(!startedResult?.found)throw new Error('录屏组件没有响应，这次没有开始录制。请重新检测后重试。');
  if(captureScope==='window'&&!startedResult.focused&&!(testTitle&&titleKey(windowInfo.windowTitle).startsWith(titleKey(testTitle))))throw new Error('没把游戏窗口切到前台。轻场不会改录桌面；请点回游戏画面，再重新检测后重试。');
  if(!startedResult.sent)throw new Error('没有把录制指令送到游戏窗口。请点回游戏后重试。');

  const deadline=Date.now()+5000;
  while(Date.now()<deadline){
   checkStartCanceled();
   if(child.exitCode!==null){
    const error=new Error('录屏组件启动后马上退出了，这次没有开始录制。');
    error.gpuFallback=true;
    throw error;
   }
   const created=listWcapFiles(paths.wcap).find(file=>!before.has(file));
   if(created){
    try{
     if(hasFirstFrame(created)){
      wcapVideoPath=created;
      if(!currentConfig.firstFrameAt)currentConfig.firstFrameAt=Date.now();
      if(!currentConfig.videoStartedAt)currentConfig.videoStartedAt=currentConfig.firstFrameAt;
      metrics={...(metrics||{}),firstFrameAt:currentConfig.firstFrameAt};
      return created;
     }
    }catch{}
   }
   await delay(160);
  }
  const error=new Error('录屏组件5秒内没有写出画面。');
  error.gpuFallback=true;
  throw error;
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
   try{
    await runNative('wcap-stop',{processId:currentConfig.wcapProcessId,timeout:4000});
    currentConfig.captureStoppedAt=Date.now();
    metrics={...(metrics||{}),captureStoppedAt:currentConfig.captureStoppedAt};
   }catch{}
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
 function defaultProbeAudioDuration(file){
  return new Promise(resolve=>{
   const child=spawn(ffmpegExecutable(),[
    '-hide_banner','-loglevel','error','-progress','pipe:1','-nostats',
    '-i',file,'-map','0:a:0','-f','null','-'
   ],{cwd:path.dirname(ffmpegExecutable()),windowsHide:true,stdio:['ignore','pipe','pipe']});
   let stdout='',stderr='';
   const timer=setTimeout(()=>{try{child.kill();}catch{}},15000);
   child.stdout.on('data',chunk=>{stdout=(stdout+chunk.toString('utf8')).slice(-16000);});
   child.stderr.on('data',chunk=>{stderr=(stderr+chunk.toString('utf8')).slice(-12000);});
   child.once('error',()=>{clearTimeout(timer);resolve(0);});
   child.once('close',()=>{
    clearTimeout(timer);
    const decoded=F.parseMuxProgress(stdout).outTimeMs/1000;
    resolve(decoded>0?decoded:F.durationFromFfmpegOutput(stderr));
   });
  });
 }
 function defaultMuxRunner(output,inputs,onProgress){
  return new Promise((resolve,reject)=>{
   const args=F.muxArguments({...inputs,output,progress:true});
   const child=spawn(ffmpegExecutable(),args,{cwd:path.dirname(ffmpegExecutable()),windowsHide:true,stdio:['ignore','pipe','pipe']});
   let stderr='',stdout='',lastProgressAt=Date.now(),lastOutTime=0,settled=false;
   const totalSeconds=Math.max(0,Number(inputs.videoDurationSeconds)||0);
   const stallTimer=setInterval(()=>{
    if(Date.now()-lastProgressAt<muxStallMs||settled)return;
    try{child.kill();}catch{}
    finish(new Error(`音频处理超过 ${Math.round(muxStallMs/1000)} 秒没有进度`));
   },Math.min(5000,Math.max(250,muxStallMs/3)));
   function finish(error,result){
    if(settled)return;
    settled=true;clearInterval(stallTimer);
    if(error){error.details=stderr;reject(error);}else resolve(result||{ok:true});
   }
   child.stdout.on('data',chunk=>{
    stdout=(stdout+chunk.toString('utf8')).slice(-16000);
    const progress=F.parseMuxProgress(stdout);
    if(progress.outTimeMs>lastOutTime){lastOutTime=progress.outTimeMs;lastProgressAt=Date.now();}
    const percent=totalSeconds>0?Math.max(0,Math.min(100,lastOutTime/(totalSeconds*1000)*100)):0;
    try{onProgress?.({percent,outTimeMs:lastOutTime,totalMs:totalSeconds*1000});}catch{}
   });
   child.stderr.on('data',chunk=>{stderr=(stderr+chunk.toString('utf8')).slice(-16000);});
   child.once('error',error=>finish(error));
   child.once('close',code=>code===0?finish(null,{ok:true}):finish(new Error(startLine(stderr)||`音频处理没有完成（退出码 ${code}）`)));
  });
 }
 function replaceFile(temp,final){
  const backup=`${final}.previous-${crypto.randomUUID()}`;
  let moved=false;
  try{
   if(fs.existsSync(final)){fs.renameSync(final,backup);moved=true;}
   fs.renameSync(temp,final);
   if(moved)cleanIntermediate(backup);
  }catch(error){
   if(moved&&!fs.existsSync(final)){try{fs.renameSync(backup,final);}catch{}}
   throw error;
  }
 }
 async function muxAudio(output,{chaptersFile='',inputs={},retries=0,workDir=''}={}){
  const sourceVideo=inputs.video||wcapVideoPath;
  const sourceSystem=inputs.systemAudio??systemAudioPath;
  const sourceMicrophone=inputs.microphone??microphonePath;
  const sourceInfo=inspectRecording(sourceVideo);
  const videoDurationSeconds=Math.max(0,Number(sourceInfo.videoDurationMs)||Number(sourceInfo.durationMs)||0)/1000;
  const audioSources=[
    {kind:'system',file:sourceSystem},
    {kind:'microphone',file:sourceMicrophone}
  ].filter(source=>validAac(source.file));
  const probe=probeAudioDuration||defaultProbeAudioDuration;
  const audioDurations=[];
  for(const source of audioSources){try{audioDurations.push(await probe(source.file));}catch{audioDurations.push(0);}}
  const videoSyncStart=Number(currentConfig?.firstFrameAt)||Number(currentConfig?.videoStartedAt)||0;
  const fallbackOffsets=Array.isArray(inputs.audioOffsetSeconds)
   ?inputs.audioOffsetSeconds
   :[Number(inputs.audioOffsetSeconds)||0];
  const audioOffsets=audioSources.map((source,index)=>{
   const sourceStartedAt=Number(currentConfig?.audioStartTimes?.[source.kind]);
   return videoSyncStart&&sourceStartedAt
    ?(videoSyncStart-sourceStartedAt)/1000
    :Number(fallbackOffsets[index])||0;
  });
  const calibration=audioSources.map((source,index)=>({
   file:path.basename(source.file),
   source:source.kind,
   videoDurationSeconds,
   audioDurationSeconds:audioDurations[index],
   timelineDurationSeconds:F.audioTimelineDuration(audioDurations[index],audioOffsets[index]),
   offsetSeconds:audioOffsets[index],
   streamLatencySeconds:Number(currentConfig?.audioLatencies?.[source.kind])||0,
   deltaMs:Math.round(Math.abs(F.audioTimelineDuration(audioDurations[index],audioOffsets[index])-videoDurationSeconds)*1000),
   adjustment:Math.abs(F.audioTimelineDuration(audioDurations[index],audioOffsets[index])-videoDurationSeconds)>0.1?'pad-or-trim':'copy'
  }));
  appendRecordingLog(workDir,'录像音画时长检查','时长检测',JSON.stringify(calibration));
  const request={video:sourceVideo,systemAudio:validAac(sourceSystem)?sourceSystem:'',microphone:validAac(sourceMicrophone)?sourceMicrophone:'',audioOffsetSeconds:audioOffsets,audioDurations,videoDurationSeconds,chaptersFile};
  const rm=muxRunner||defaultMuxRunner;
  let lastError=null;
  for(let attempt=0;attempt<=retries;attempt+=1){
   const temp=`${output}.saving-${crypto.randomUUID()}.mp4`;
   try{
    saveProgress={percent:0,label:'正在保存录像'};broadcast();
    const result=await rm(temp,request,value=>{
     const percent=Math.max(0,Math.min(99,Math.round(Number(value?.percent)||0)));
     if(saveProgress?.percent!==percent){saveProgress={percent,label:'正在保存录像',outTimeMs:value?.outTimeMs||0,totalMs:value?.totalMs||0};broadcast();}
    });
    if(result?.ok===false)throw new Error(result.error||'音频处理失败');
    replaceFile(temp,output);
    saveProgress={percent:100,label:'正在保存录像'};broadcast();
    return {ok:true,audioDurations};
   }catch(error){
    lastError=error;cleanIntermediate(temp);appendRecordingLog(workDir,'录像合成失败',error,error?.details);
    console.error(`录像合成第 ${attempt+1} 次失败：`,error?.message||error);
   }
  }
  saveProgress=null;broadcast();
  return {ok:false,error:lastError?.message||'声音没有合进录像'};
 }
 function normalizeRecord(file,{warningText='',hasGameAudio=false,hasMicrophone=false,audioPending=false,intermediates={}}={}){
  let info=null,parseError='';
  try{info=inspectRecording(file);}catch(error){parseError=error.message;}
  return M.normalizeRecording({
   id:crypto.randomUUID(),fileName:path.basename(file),path:file,createdAt:new Date().toISOString(),
   durationMs:info?.durationMs||(startedAt?Date.now()-startedAt:0),
   width:info?.width||startDetails?.width||currentConfig?.target?.width||0,
   height:info?.height||startDetails?.height||currentConfig?.target?.height||0,
   fps:info?.fps||startDetails?.fps||currentConfig?.target?.fps||0,
   videoStartedAt:currentConfig?.videoStartedAt?new Date(currentConfig.videoStartedAt).toISOString():'',
   sessionId:String(currentConfig?.sessionId||''),
   presetId:currentConfig?.presetId,captureScope:currentConfig?.captureScope,
   fileSize:fs.statSync(file).size,
    hasAudio:info?.hasAudio===true,hasGameAudio,hasMicrophone,audioPending,intermediates,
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
 async function applyAdaptiveQuality(){
  if(!currentConfig?.adaptiveStruggled||currentConfig.adaptationApplied)return '';
  currentConfig.adaptationApplied=true;
  const original=M.preset(currentConfig.presetId).id;
  if(original==='720p30')return '这台电脑录制比较吃力，建议把游戏帧数限制到 60 帧再录。';
  const next=M.nextQuality(original);
  try{
   await options.saveSettings?.(M.normalizeSettings({...dataSettings(),quality:next,autoAdjustedFrom:original}));
   return `这台电脑录制比较吃力，下次会自动使用${M.preset(next).label}。`;
  }catch(error){
   appendRecordingLog(currentConfig.work,'自动画质设置保存失败',error);
   return '';
  }
 }
 async function finalizeCapture({interrupted=false,warningText='',stopAt=0}={}){
  clearTimers();
  await Promise.all([stopAudio(),stopWcap()]);
  if(!wcapVideoPath||!fs.existsSync(wcapVideoPath)||fs.statSync(wcapVideoPath).size<1024)throw new Error('这次没有录到画面，录像没有生成。请确认游戏还在运行，再重新检测后重试。');
  let sourceInfo=null;
  try{sourceInfo=inspectRecording(wcapVideoPath);}catch{}
  if(sourceInfo&&sourceInfo.hasVideo===false)throw new Error('录像文件里没有画面，这次没有保存成功。请重新检测游戏窗口后重试。');
  const hasSystem=validAac(systemAudioPath);
  const hasMic=validAac(microphonePath);
  const videoStart=Number(currentConfig?.videoStartedAt)||0;
  const videoDuration=Math.max(0,Number(sourceInfo?.videoDurationMs)||Number(sourceInfo?.durationMs)||(videoStart&&startedAt?Date.now()-startedAt:0));
  const wallMs=videoStart&&stopAt?Math.max(0,Number(stopAt)-videoStart):0;
  const mismatch=M.durationMismatch({wallMs,videoMs:videoDuration});
  const adaptiveWarning=await applyAdaptiveQuality();
  const workDir=currentConfig?.work||'';
  let durationWarning='';
  if(mismatch.mismatch&&workDir){
   const check={wallMs:Math.round(wallMs),videoMs:Math.round(videoDuration),audioMs:Math.round(Number(sourceInfo?.audioDurationMs)||0),containerMs:Math.round(Number(sourceInfo?.containerDurationMs)||0),videoFrames:Number(sourceInfo?.videoFrames)||0,fps:Number(currentConfig?.target?.fps)||0,quality:String(currentConfig?.presetId||'')};
   try{fs.mkdirSync(workDir,{recursive:true});fs.writeFileSync(path.join(workDir,'duration-check.json'),JSON.stringify(check,null,2),'utf8');}catch(error){console.warn(`时长检查文件写入失败：${error.message}`);}
   durationWarning=`这段录像的画面只有 ${spokenDuration(videoDuration)}，但实际录了 ${spokenDuration(wallMs)}，回看时会不完整。`;
  }
  let chaptersFile='',chapterWarning='',droppedMarks=0;
  if(videoStart&&videoDuration){
   try{
    const allClips=getChapters({startMs:videoStart,endMs:videoStart+Math.max(videoDuration,wallMs||videoDuration)});
    const plan=planChapters({clips:allClips,startMs:videoStart,durationMs:videoDuration});
    droppedMarks=plan.droppedMarks;
    const chapters=plan.chapters;
    if(chapters.length){
     chaptersFile=path.join(workDir||path.dirname(finalPath),`chapters-${crypto.randomUUID()}.ffmetadata`);
     fs.mkdirSync(path.dirname(chaptersFile),{recursive:true});
     fs.writeFileSync(chaptersFile,S.ffmetadata(chapters),'utf8');
    }
    if(droppedMarks>0)chapterWarning=`有 ${droppedMarks} 个精彩标记在录像画面结束之后，视频章节里没有写入，但精彩时刻列表仍保留。`;
   }catch(error){
    chaptersFile='';
    chapterWarning='精彩标记没写进视频，标记仍在精彩时刻里。';
    appendRecordingLog(workDir,'章节生成失败',error);
   }
  }
  const intermediates=M.normalizeIntermediates({rawVideo:wcapVideoPath,systemAudio:hasSystem?systemAudioPath:'',microphone:hasMic?microphonePath:'',chaptersFile,workDir});
  let file=finalPath;
  let audioPending=false;
  let audioWarning='';
  if(hasSystem||hasMic||chaptersFile){
   const result=await muxAudio(finalPath,{chaptersFile,retries:1,workDir});
   if(!result.ok){
    audioPending=hasSystem||hasMic;
    if(audioPending)audioWarning=AUDIO_PENDING_MESSAGE;
    if(chaptersFile)chapterWarning='精彩标记没写进视频，标记仍在精彩时刻里。';
    const fallback=`${finalPath}.video-${crypto.randomUUID()}.mp4`;
    fs.copyFileSync(wcapVideoPath,fallback);
    replaceFile(fallback,finalPath);
   }
  }else{
   const fallback=`${finalPath}.video-${crypto.randomUUID()}.mp4`;
   fs.copyFileSync(wcapVideoPath,fallback);
   replaceFile(fallback,finalPath);
  }
  const warningParts=[interrupted?warningText||'录屏中断了，已经保存录下来的部分。':'',durationWarning,adaptiveWarning,audioWarning,chapterWarning].filter(Boolean);
  const record=normalizeRecord(file,{warningText:warningParts.join('；'),hasGameAudio:hasSystem&&!audioPending,hasMicrophone:hasMic&&!audioPending,audioPending,intermediates});
  let saved=saveRecord(record);
  if(audioPending&&autoRecover){
   const recovered=await recoverRecord(record,{automatic:true}).catch(error=>{appendRecordingLog(workDir,'自动恢复声音失败',error);return null;});
   if(recovered)saved=recovered;
  }
  const stillPending=!!saved.audioPending;
  if(!stillPending){
   if(hasSystem)cleanIntermediate(systemAudioPath);
   if(hasMic)cleanIntermediate(microphonePath);
   if(chaptersFile)cleanIntermediate(chaptersFile);
   if(!mismatch.mismatch)cleanIntermediate(workDir);
  }else{
   console.error(`录像声音待恢复：${finalPath}`);
  }
  if(keepRecordingWork())console.log(JSON.stringify({keepRecordingWork:true,rawVideo:wcapVideoPath,systemAudio:systemAudioPath,microphone:microphonePath,chapters:chaptersFile,output:file}));
  wcapVideoPath='';finalPath='';systemAudioPath='';microphonePath='';currentConfig=null;startDetails=null;startedAt=0;
  startDetailsKnown=false;
  return saved;
 }
 function updateRecord(nextRecord){
  const current=M.normalizeRecordingList(getRecordings?.());
  let found=false;
  const next=current.map(item=>{
   if(item.id!==nextRecord.id)return item;
   found=true;
   return nextRecord;
  });
  if(!found)next.unshift(nextRecord);
  persistRecordings(M.normalizeRecordingList(next));
  lastSaved={...nextRecord,url:pathToFileURL(nextRecord.path).href,missing:!fs.existsSync(nextRecord.path)};
  return nextRecord;
 }
 async function recoverRecord(record,{automatic=false}={}){
  if(recoveryPromise)return recoveryPromise;
  const stored=M.normalizeRecording(record);
  if(!stored?.audioPending)return stored;
  const files=M.normalizeIntermediates(stored.intermediates);
  if(!files.rawVideo||!fs.existsSync(files.rawVideo)||(!validAac(files.systemAudio)&&!validAac(files.microphone))){
   appendRecordingLog(files.workDir||path.dirname(stored.path),'恢复声音所需文件已丢失',new Error('原始画面或声音文件不存在'));
   return null;
  }
  recoveryPromise=(async()=>{
   recovery={id:stored.id,percent:0,label:automatic?'正在自动恢复声音':'正在恢复声音'};broadcast();
   try{
    const result=await muxAudio(stored.path,{chaptersFile:files.chaptersFile,inputs:{video:files.rawVideo,systemAudio:files.systemAudio,microphone:files.microphone},retries:0,workDir:files.workDir});
    if(!result.ok)throw new Error(result.error||'声音恢复失败');
    let info=null;try{info=inspectRecording(stored.path);}catch{}
    const warnings=String(stored.warning||'').split('；').filter(text=>text&&text!==AUDIO_PENDING_MESSAGE);
    const recovered=M.normalizeRecording({
     ...stored,...info,
     id:stored.id,path:stored.path,fileName:stored.fileName,
     fileSize:fs.statSync(stored.path).size,hasAudio:true,
     hasGameAudio:validAac(files.systemAudio),hasMicrophone:validAac(files.microphone),
     audioPending:false,intermediates:{},recoveredAt:new Date().toISOString(),
     warning:warnings.join('；')
    });
    updateRecord(recovered);
    if(validAac(files.systemAudio))cleanIntermediate(files.systemAudio);
    if(validAac(files.microphone))cleanIntermediate(files.microphone);
    if(files.chaptersFile)cleanIntermediate(files.chaptersFile);
    if(files.workDir)cleanIntermediate(files.workDir);
    recovery=null;saveProgress=null;
    if(phase==='saved'||phase==='error')setPhase('saved',{text:'录像已保存',warningValue:null});
    else broadcast();
    return recovered;
   }catch(error){
    appendRecordingLog(files.workDir||path.dirname(stored.path),'恢复声音失败',error,error?.details);
    console.error(`录像声音恢复失败：${stored.path}`,error?.stack||error);
    recovery=null;saveProgress=null;broadcast();
    return null;
   }finally{
    recoveryPromise=null;
   }
  })();
  return recoveryPromise;
 }
 async function recoverPending(){
  if(isActive()||recoveryPromise)return {ok:false,count:0};
  const pending=M.normalizeRecordingList(getRecordings?.()).filter(item=>item.audioPending);
  let recovered=0;
  for(const record of pending){
   const result=await recoverRecord(record,{automatic:true});
   if(result)recovered+=1;
  }
  return {ok:true,count:recovered};
 }
 async function recover(id){
  if(isActive())throw new Error('正在录制或保存，结束后才能恢复声音');
  const record=M.normalizeRecordingList(getRecordings?.()).find(item=>item.id===id);
  if(!record)throw new Error('录像记录不存在');
  const result=await recoverRecord(record);
  broadcast();
  return {ok:!!result,status:status(),record:result};
 }
 async function failStart(error){
  clearTimers();
  await Promise.allSettled([stopAudio(),stopWcap()]);
  wcapProcess=null;
  if(error?.code==='RECORDING_START_CANCELED'){
   retainIntermediate(currentConfig?.work||'','已取消的录制目录');
   wcapVideoPath='';finalPath='';systemAudioPath='';microphonePath='';currentConfig=null;startDetails=null;
   startDetailsKnown=false;
   setPhase('idle',{text:'已取消开始录屏',warningValue:null});
   return {ok:false,code:'start-canceled',status:status()};
  }
  const failureDetails={
   exitCode:wcapLastExitCode??-1,
   hardwarePreferIntegrated:currentConfig?.hardwarePreferIntegrated===true,
   captureScope:currentConfig?.captureScope||dataSettings().captureScope,
   error:redactedWcapErrorLog(error?.stack||error?.message||error)
  };
  persistRecordingFailureLog(currentConfig?.work||'',userDataDir||app?.getPath?.('userData')||'',failureDetails);
  retainIntermediate(currentConfig?.work||'','失败录制目录');
  wcapVideoPath='';finalPath='';systemAudioPath='';microphonePath='';currentConfig=null;startDetails=null;
  startDetailsKnown=false;
  lastError=error?.message||String(error);
  setPhase('error',{text:lastError,warningValue:null});
  return {ok:false,error:lastError,status:status()};
 }
 async function start(input={}){
  if(startPromise)return startPromise;
  if(recoveryPromise)return {ok:false,error:'正在恢复上一段录像的声音，请稍候',status:status()};
  if(['starting','recording','saving'].includes(phase))return {ok:false,error:'当前正在录制或保存，请稍候',status:status()};
  cancelStart=false;
  startPromise=Promise.resolve().then(async()=>{
   lastError='';lastSaved=null;warning=null;metrics=null;needsAudioConfirm=false;saveProgress=null;
   const data=dataSettings(),preset=M.preset(data.quality);
   const captureScope=data.captureScope==='monitor'?'monitor':'window';
   if(data.gameSound&&data.audioAcknowledged!==true){
    needsAudioConfirm=true;setPhase('idle',{text:'开始前先确认：开启“系统声音”后，浏览器、语音和系统提示音也会录进去。',warningValue:null});
    return {ok:false,code:'audio-confirm-required',error:'开始前要先确认会录到全部系统播放声音。',status:status()};
   }
   let windowInfo;
   try{
    checkStartCanceled();
    windowInfo=captureScope==='monitor'?await detectMonitor():await detectWindow();
    checkStartCanceled();
   }catch(error){
    if(cancelStart){
     try{checkStartCanceled();}catch(canceled){return failStart(canceled);}
    }
    return failStart(error);
   }
    if(!windowInfo?.found)return failStart(new Error(windowInfo?.message||(captureScope==='monitor'?'没有读到鼠标所在显示器。请把鼠标放到游戏屏幕内，再重新检测。':'没有找到三角洲游戏窗口。请先进游戏，再回轻场点“重新检测”。')));
    if(captureScope==='window'&&!String(windowInfo.windowTitle||'').trim())return failStart(new Error('游戏窗口现在不能录。请改成窗口或无边框模式，再点“重新检测”。'));
    if(captureScope==='window'&&windowInfo.minimized)return failStart(new Error('三角洲窗口已经最小化。请先恢复游戏窗口，再开始录制。'));
    if(captureScope==='window'&&!windowInfo.sizeReliable)return failStart(new Error('没有读到游戏窗口大小。请恢复游戏窗口，再点“重新检测”。'));
   let targetFolder,diskCheck;
   try{targetFolder=validateFolder(data.folder);diskCheck=checkDisk(targetFolder.directory,preset);}catch(error){return failStart(error);}
   if(diskCheck.low&&input.confirmLowDisk!==true){
    diskConfirm={free:diskCheck.free,hours:diskCheck.hours};
    const hours=Math.max(0,Number(diskCheck.hours)||0);
    const shown=hours<1?(Math.max(1,Math.floor(hours*60))+' 分钟'):hours.toFixed(1)+' 小时';
    message=`硬盘剩余空间只够录大约 ${shown}`;
    setPhase('idle',{text:message,warningValue:{code:'disk',message}});
    return {ok:false,code:'disk-low',error:message,status:status()};
   }
   diskConfirm=null;
   const size=M.targetSize(windowInfo.width,windowInfo.height,data.quality);
   const paths=workPaths(targetFolder.directory);
   currentConfig={
    requestId:crypto.randomUUID(),target:size,presetId:preset.id,gameSound:data.gameSound,microphone:data.microphone,
    audioAcknowledged:data.audioAcknowledged,captureScope,work:paths.work,sessionId:String(getActiveSessionId?.()||'')
   };
   finalPath=paths.final;wcapVideoPath='';
   try{
    let preflightWarning=null;
    if(captureScope==='window'){
     try{
      const frame=await runSnapshot(windowInfo);
       if(frame.black)throw new Error('游戏画面是黑的，轻场没法录。请把游戏改成窗口或无边框模式，再开始录制。');
     }catch(error){
      if(/画面持续发黑/.test(error.message))throw error;
       preflightWarning={code:'preflight',message:`开始前没读到游戏画面，录制还会继续。如果录像发黑，请点“重新检测”后再试：${error.message}`};
     }
    }
    checkStartCanceled();
    const audioStarted=await startAudio(data,paths.base);
    audioProcess=audioStarted.process;systemAudioPath=audioStarted.system;microphonePath=audioStarted.microphone;
    currentConfig.audioStartedAt=audioStarted.startedAt;
    currentConfig.audioStartTimes=audioStarted.startedTimes;
    currentConfig.audioLatencies=audioStarted.latencies;
    checkStartCanceled();
    let lastWcapError=null;
    for(const hardwarePreferIntegrated of [false,true]){
     try{
      checkStartCanceled();
      await startWcapAttempt(paths,size,windowInfo,hardwarePreferIntegrated,captureScope);
      lastWcapError=null;
      break;
     }catch(error){
      if(error?.code==='RECORDING_START_CANCELED')throw error;
      lastWcapError=error;
      console.error(`wcap 录屏尝试失败（${hardwarePreferIntegrated?'集显':'独显'}）：${error.message}`);
      currentConfig.adaptiveStruggled=false;
      await abortWcap();
      const failureDetails={
       exitCode:wcapLastExitCode??-1,
       hardwarePreferIntegrated,
       captureScope:currentConfig.captureScope,
       wcapErrorLog:redactedWcapErrorLog(wcapErrorLog)
      };
      appendRecordingLog(paths.work,'显卡编码尝试失败',error,JSON.stringify(failureDetails));
      emitDiagnostic('wcap-attempt-failed',error.message,failureDetails);
      if(!error.gpuFallback)throw error;
     }
    }
    if(lastWcapError)throw new Error('两块显卡的录制方式都试过了，还是没有录到画面。请更新显卡驱动，或把游戏改成窗口模式后再试。');
    checkStartCanceled();
    startedAt=currentConfig.videoStartedAt||Date.now();
    startDetails={width:size.width,height:size.height,fps:size.fps,sourceWidth:windowInfo.width,sourceHeight:windowInfo.height,captureScope,systemAudio:!!systemAudioPath,microphone:!!microphonePath};
    startDetailsKnown=true;
    metrics={...(metrics||{}),fileBytes:fs.statSync(wcapVideoPath).size,sourceFps:size.fps};
    lastVideoSize=0;stalledChecks=0;
    lastEncodedFrames=-1;
    const warnings=[preflightWarning?.message,...(audioStarted.errors||[])];
    setPhase('recording',{text:audioStarted.errors.length?audioStarted.errors.join('；'):'正在录制',warningValue:preflightWarning||(audioStarted.errors.length?{code:'audio',message:audioStarted.errors.join('；')}:null)});
    if(preflightWarning)console.warn(warnings.join('；'));
    startMonitors();
    return {ok:true,status:status()};
   }catch(error){
    return failStart(error);
   }
  }).finally(()=>{startPromise=null;cancelStart=false;});
  const captureScope=dataSettings().captureScope;
  setPhase('starting',{text:captureScope==='monitor'?'正在检查鼠标所在显示器…':'正在检查游戏窗口…',warningValue:null});
  return startPromise;
 }
 function startMonitors(){
  clearTimers();
  diskTimer=setInterval(()=>{
   if(phase!=='recording')return;
   const actual=freeBytes(path.dirname(finalPath));
   const free=testFreeBytes!==null?testFreeBytes:actual;
    if(free!=null&&free<500*1024*1024){warning={code:'disk',message:'硬盘快满了，轻场正在停止录制并保存已有画面。'};stop({reason:'disk-full',savingText:'硬盘快满了，正在停止录制并保存已有画面…'}).catch(()=>{});return;}
    if(free!=null&&free<2*1024*1024*1024)warning={code:'disk',message:'硬盘快满了'};
   broadcast();
   },30000);
  healthTimer=setInterval(()=>{
   if(phase!=='recording'||!wcapVideoPath||!fs.existsSync(wcapVideoPath))return;
   let size=0;
   try{size=fs.statSync(wcapVideoPath).size;}catch{return;}
   const encoded=number(metrics?.encoded);
   const noGrowth=size<=lastVideoSize;
   const noEncoded=lastEncodedFrames>=0&&encoded<=lastEncodedFrames;
   stalledChecks=noGrowth&&noEncoded?stalledChecks+1:0;
   lastVideoSize=size;lastEncodedFrames=encoded;
   metrics={...(metrics||{}),fileBytes:size};
   if(stalledChecks>=2)warning={code:'frozen',message:'录像已经连续十秒没有写出新画面，可能卡住了。请回游戏确认；轻场会继续尝试保存。'};
   else if(warning?.code==='frozen')warning=null;
   broadcast();
  },5000);
 }
 async function stop({forQuit=false,reason='manual',savingText=''}={}){
  const requestedAt=Date.now();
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
    return await finalizeCapture({interrupted:reason!=='manual',warningText:warning?.message||'录制中断，已保留可播放部分。',stopAt:requestedAt});
   }catch(error){
    await Promise.allSettled([stopAudio(),stopWcap()]);
    retainIntermediate(currentConfig?.work||'','保存失败录制目录');
    currentConfig=null;startDetails=null;startedAt=0;wcapVideoPath='';finalPath='';systemAudioPath='';microphonePath='';
    startDetailsKnown=false;
    saveProgress=null;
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
  const nextPatch={...patch};
  if(Object.prototype.hasOwnProperty.call(patch,'quality')&&!Object.prototype.hasOwnProperty.call(patch,'autoAdjustedFrom'))nextPatch.autoAdjustedFrom='';
  const previous=dataSettings(),next=M.normalizeSettings({...previous,...nextPatch});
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
  if(startPromise&&phase==='starting'){
   cancelStart=true;
   await startPromise;
   if(phase==='idle')return true;
  }
  if(['starting','recording','saving'].includes(phase))return stop({forQuit:true});
  return true;
 }
 function isActive(){return ['starting','recording','saving'].includes(phase)||!!recoveryPromise;}
 function protectedPaths(){
  const paths=[wcapVideoPath,finalPath,systemAudioPath,microphonePath];
  if(recovery?.id){
   const record=M.normalizeRecordingList(getRecordings?.()).find(item=>item.id===recovery.id);
   if(record){const files=M.normalizeIntermediates(record.intermediates);paths.push(files.rawVideo,files.systemAudio,files.microphone,files.chaptersFile);}
  }
  return paths.filter(Boolean);
 }

 if(ipcMain){
  const senderOk=event=>event.sender===getMainWindow()?.webContents;
  ipcMain.handle('qingchang:recording-status',event=>{if(!senderOk(event))throw new Error('无效的录制状态请求');return status();});
  ipcMain.handle('qingchang:recording-refresh-window',event=>{if(!senderOk(event))throw new Error('无效的窗口刷新请求');return refreshWindow();});
  ipcMain.handle('qingchang:recording-settings',async(event,patch)=>{if(!senderOk(event))throw new Error('无效的录制设置请求');return updateSettings(patch);});
  ipcMain.handle('qingchang:recording-choose-folder',event=>{if(!senderOk(event))throw new Error('无效的保存目录请求');return chooseFolder();});
  ipcMain.handle('qingchang:recording-start',(event,input={})=>{if(!senderOk(event))throw new Error('无效的开始录制请求');return start(input||{});});
  ipcMain.handle('qingchang:recording-stop',event=>{if(!senderOk(event))throw new Error('无效的停止录制请求');return stop().then(saved=>({ok:!!saved,status:status()}));});
  ipcMain.handle('qingchang:recording-toggle',event=>{if(!senderOk(event))throw new Error('无效的录制切换请求');return toggle();});
  ipcMain.handle('qingchang:recording-audio-ack',event=>{if(!senderOk(event))throw new Error('无效的声音确认请求');return acknowledgeAudio();});
  ipcMain.handle('qingchang:recording-open-folder',event=>{if(!senderOk(event))throw new Error('无效的保存目录请求');return openFolder();});
  ipcMain.handle('qingchang:recording-open-file',(event,id)=>{if(!senderOk(event))throw new Error('无效的播放录像请求');return openFile(id);});
  ipcMain.handle('qingchang:recording-remove',(event,id)=>{if(!senderOk(event))throw new Error('无效的删除录像请求');return remove(id);});
  ipcMain.handle('qingchang:recording-recover',(event,id)=>{if(!senderOk(event))throw new Error('无效的恢复声音请求');return recover(id);});
  ipcMain.handle('qingchang:recording-cancel-disk',event=>{if(!senderOk(event))throw new Error('无效的磁盘提示请求');diskConfirm=null;message='';warning=null;broadcast();return status();});
 }
 const service={
  status,start,stop,toggle,refreshWindow,updateSettings,chooseFolder,acknowledgeAudio,openFolder,openFile,remove,recover,recoverPending,shutdown,isActive,broadcast,protectedPaths,
  reference:reference(),detectWindow,detectMonitor,
  cancelDiskConfirm(){diskConfirm=null;message='';warning=null;broadcast();return status();},
  _test:{parseSourceHandle,isDeltaGameWindow,selectDeltaNativeWindow,selectDeltaSource,wcapIni,listWcapFiles,workPaths,planChapters,spokenDuration,validAac,checkDisk,muxAudio,redactedWcapErrorLog,shouldEmitWcapDiagnostic,persistRecordingFailureLog,WCAP_REFERENCE_COMMIT,WCAP_BINARY_SHA256,FFMPEG_SHA256}
 };
 if(autoRecover&&M.normalizeRecordingList(getRecordings?.()).some(item=>item.audioPending)){
  setImmediate(()=>recoverPending().catch(error=>console.error('启动时恢复录像声音失败：',error?.stack||error)));
 }
 return service;
}

module.exports={createRecordingService,selectDeltaSource,selectDeltaNativeWindow,isDeltaGameWindow,WCAP_REFERENCE_COMMIT,WCAP_REFERENCE_URL,WCAP_BINARY_SHA256,FFMPEG_VERSION,FFMPEG_SHA256};
