'use strict';

const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {spawn}=require('node:child_process');
const {pathToFileURL}=require('node:url');
const M=require('./highlight-cut-model');
const {createHighlightEnhanceEngine}=require('./highlight-enhance-engine');
const {RAPID_FILES,createRapidOcr}=require('./ocr-engine');
const {inspectRecording}=require('./recording-mp4');

const AUDIO_SAMPLE_RATE=16000;
const RMS_WINDOW_MS=20;
const SHORT_BANNER_LAYOUT=Object.freeze({sampleFps:2,cols:1,rows:10,tileWidth:540,tileHeight:120});
const LONG_BANNER_LAYOUT=Object.freeze({sampleFps:1,cols:2,rows:10,tileWidth:480,tileHeight:110});
const HIGHLIGHT_OCR_PADDING=24;
const BANNER_CROP='iw*0.30:ih*0.12:iw*0.35:ih*0.68';
const THUMBNAIL_WIDTH=320;
const THUMBNAIL_HEIGHT=180;
const WAVEFORM_MAX_POINTS=600;
const WAVEFORM_POINTS_PER_SECOND=8;
const ENCODER_PRIMARY='h264_mf';
const ENCODER_COMPAT='h264_mf-software';
const ENCODER_FALLBACK='libopenh264';
const MAX_FILES=20;
const MAX_MERGED_SEGMENTS=200;

function finite(value,fallback=0){const number=Number(value);return Number.isFinite(number)?number:fallback;}
function clamp(value,min,max){return Math.max(min,Math.min(max,finite(value,min)));}
function round(value,digits=3){const scale=10**digits;return Math.round(finite(value)*scale)/scale;}
function even(value){const number=Math.max(2,Math.round(finite(value)));return number-(number%2);}
function basename(file){return path.basename(String(file||''));}
function stamp(date=new Date()){
 const pad=value=>String(value).padStart(2,'0');
 return `${date.getFullYear()}${pad(date.getMonth()+1)}${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}
function uniqueFile(directory,name){
 const extension=path.extname(name),base=path.basename(name,extension);
 let candidate=path.join(directory,name),index=2;
 while(fs.existsSync(candidate))candidate=path.join(directory,`${base}_${index++}${extension}`);
 return candidate;
}
function insidePath(directory,file){
 const relative=path.relative(path.resolve(directory),path.resolve(file));
 return relative&&!relative.startsWith('..')&&!path.isAbsolute(relative);
}
function bannerLayout(durationSec){
 return durationSec>=90?LONG_BANNER_LAYOUT:SHORT_BANNER_LAYOUT;
}
function ocrWorkerBudget(logicalCores=os.cpus().length){
 const cores=Math.max(1,Math.floor(finite(logicalCores,1)));
 const budget=Math.max(1,Math.floor(cores*.75));
 const concurrency=Math.min(budget,clamp(Math.floor(cores/2),2,6));
 return {concurrency,threadsPerWorker:Math.min(3,Math.floor(budget/concurrency))};
}
function highlightOcrArguments(imageName,threadsPerWorker=ocrWorkerBudget().threadsPerWorker){
 return [
  '--models','models',
  '--det',RAPID_FILES.det,
  '--cls',RAPID_FILES.cls,
  '--rec',RAPID_FILES.rec,
  '--keys',RAPID_FILES.keys,
  '--image',imageName,
  '--numThread',String(threadsPerWorker),
  '--padding',String(HIGHLIGHT_OCR_PADDING),
  '--maxSideLen','1280',
  '--boxScoreThresh','0.45',
  '--boxThresh','0.3',
  '--unClipRatio','1.6',
  '--doAngle','0',
  '--mostAngle','0',
  '--GPU','-1'
 ];
}
function audioArguments(input){
 return ['-hide_banner','-loglevel','info','-nostats','-i',input,'-vn','-ac','1','-ar',String(AUDIO_SAMPLE_RATE),'-af','aresample=async=1:first_pts=0','-acodec','pcm_s16le','-f','s16le','pipe:1'];
}
function mosaicArguments(input,outputPattern,{layout=SHORT_BANNER_LAYOUT,hardware=false}={}){
 const {sampleFps,cols,rows,tileWidth,tileHeight}=layout;
 const sampling=sampleFps===1?'fps=1:round=up':`fps=${sampleFps}`;
 return [
  '-hide_banner','-loglevel',hardware?'verbose':'error','-nostats','-progress','pipe:2','-y',
  ...(hardware?['-hwaccel','d3d11va','-hwaccel_output_format','d3d11']:[]),'-i',input,'-an',
  '-vf',`${sampling},${hardware?'hwdownload,format=nv12|p010le,':''}crop=${BANNER_CROP},scale=${tileWidth}:${tileHeight}:flags=fast_bilinear,tile=${cols}x${rows}`,
  '-vsync','vfr','-start_number','1',outputPattern
 ];
}
function bannerCropArguments(input,timeSec,output){
 return [
  '-hide_banner','-loglevel','error','-y',
  '-ss',Math.max(0,finite(timeSec)).toFixed(3),'-i',input,
  '-frames:v','1','-vf',`crop=${BANNER_CROP}`,'-an','-c:v','png',output
 ];
}
function thumbnailArguments(input,timeSec,output){
 return [
  '-hide_banner','-loglevel','error','-y',
  '-ss',Math.max(0,finite(timeSec)).toFixed(3),'-i',input,
  '-frames:v','1',
  '-vf',`scale=${THUMBNAIL_WIDTH}:${THUMBNAIL_HEIGHT}:force_original_aspect_ratio=increase,crop=${THUMBNAIL_WIDTH}:${THUMBNAIL_HEIGHT},format=yuvj420p`,
  '-an','-c:v','mjpeg','-q:v','3',output
 ];
}
function encoderOptions(encoder,{maxRate=true}={}){
 if(encoder===ENCODER_PRIMARY||encoder===ENCODER_COMPAT){
  const hardware=encoder===ENCODER_PRIMARY;
  return ['-c:v','h264_mf','-hw_encoding',hardware?'1':'0','-b:v','12M',...(maxRate?['-maxrate','16M']:[]),'-pix_fmt',encoderPixelFormat(encoder)];
 }
 if(encoder===ENCODER_FALLBACK)return ['-c:v','libopenh264','-b:v','10M','-pix_fmt','yuv420p'];
 throw new Error(`不支持的视频编码器：${encoder}`);
}
function encoderPixelFormat(encoder){return encoder===ENCODER_PRIMARY?'nv12':'yuv420p';}
function audioOptions(){return ['-c:a','aac','-b:a','192k','-ar','48000','-ac','2'];}
function buildMergeArguments({segments,output,rate=1,width,height,fps,encoder=ENCODER_PRIMARY}){
 const rows=Array.isArray(segments)?segments:[];
 if(!rows.length)throw new Error('至少选择一个高光片段');
 const outputRate=rate===1.1?1.1:1;
 const outputWidth=even(width),outputHeight=even(height),outputFps=Math.max(1,round(finite(fps,30),3));
 const totalDuration=rows.reduce((sum,item)=>sum+(item.outSec-item.inSec)/outputRate,0);
 const fadeStart=Math.max(0,totalDuration-0.45);
 const args=['-hide_banner','-loglevel','info','-nostats','-y'];
 rows.forEach(row=>args.push('-i',row.sourcePath));
 const filters=[];
 rows.forEach((row,index)=>{
   const clipDuration=round((row.outSec-row.inSec)/outputRate,3);
   const videoBase=`trim=start=${row.inSec.toFixed(3)}:end=${row.outSec.toFixed(3)},setpts=(PTS-${row.inSec.toFixed(3)}/TB)/${outputRate},scale=${outputWidth}:${outputHeight}:force_original_aspect_ratio=increase:flags=lanczos,crop=${outputWidth}:${outputHeight},fps=${outputFps}`;
   filters.push(`[${index}:v:0]${videoBase},trim=duration=${clipDuration.toFixed(3)},setpts=PTS-STARTPTS[v${index}]`);
  if(row.hasAudio!==false){
    filters.push(`[${index}:a:0]atrim=start=${row.inSec.toFixed(3)}:end=${row.outSec.toFixed(3)},asetpts=PTS-${row.inSec.toFixed(3)}/TB,aresample=48000:async=1:first_pts=0,atempo=${outputRate},apad=whole_dur=${clipDuration.toFixed(3)},atrim=0:${clipDuration.toFixed(3)},asetpts=PTS-STARTPTS[a${index}]`);
  }else{
    filters.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${clipDuration.toFixed(3)},asetpts=PTS-STARTPTS[a${index}]`);
  }
 });
 filters.push(`${rows.map((_row,index)=>`[v${index}][a${index}]`).join('')}concat=n=${rows.length}:v=1:a=1[vc][ac]`);
 filters.push(`[vc]fade=t=out:st=${fadeStart.toFixed(3)}:d=0.45,format=${encoderPixelFormat(encoder)}[vout]`);
 filters.push(`[ac]afade=t=out:st=${fadeStart.toFixed(3)}:d=0.45[aout]`);
 args.push('-filter_complex',filters.join(';'),'-map','[vout]','-map','[aout]',...encoderOptions(encoder));
 args.push('-r',String(outputFps),'-t',totalDuration.toFixed(3),...audioOptions(),'-movflags','+faststart',output);
 return args;
}
function buildSliceArguments({segment,output,width,height,fps,encoder=ENCODER_PRIMARY}){
 const duration=segment.outSec-segment.inSec;
 const outputWidth=even(width),outputHeight=even(height),outputFps=Math.max(1,round(finite(fps,30),3));
 const fadeStart=Math.max(0,duration-0.45);
 const args=['-hide_banner','-loglevel','info','-nostats','-y','-i',segment.sourcePath];
  const video=`[0:v:0]trim=start=${segment.inSec.toFixed(3)}:end=${segment.outSec.toFixed(3)},setpts=PTS-${segment.inSec.toFixed(3)}/TB,scale=${outputWidth}:${outputHeight}:force_original_aspect_ratio=increase:flags=lanczos,crop=${outputWidth}:${outputHeight},fps=${outputFps},fade=t=out:st=${fadeStart.toFixed(3)}:d=0.45,format=${encoderPixelFormat(encoder)}[vout]`;
 const audio=segment.hasAudio===false
  ? `anullsrc=r=48000:cl=stereo,atrim=duration=${duration.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=out:st=${fadeStart.toFixed(3)}:d=0.45[aout]`
    : `[0:a:0]atrim=start=${segment.inSec.toFixed(3)}:end=${segment.outSec.toFixed(3)},asetpts=PTS-${segment.inSec.toFixed(3)}/TB,aresample=48000:async=1:first_pts=0,afade=t=out:st=${fadeStart.toFixed(3)}:d=0.45[aout]`;
 args.push('-filter_complex',`${video};${audio}`,'-map','[vout]','-map','[aout]',...encoderOptions(encoder));
 args.push('-r',String(outputFps),'-t',duration.toFixed(3),...audioOptions(),'-movflags','+faststart',output);
 return args;
}
function parseMediaTime(text=''){
 const matches=[...String(text).matchAll(/time=(\d+):(\d+):([\d.]+)/g)];
 const match=matches.at(-1);
 return match?Number(match[1])*3600+Number(match[2])*60+Number(match[3]):0;
}
function pcmRmsWindows(buffer,{sampleRate=AUDIO_SAMPLE_RATE,windowMs=RMS_WINDOW_MS}={}){
 const samplesPerWindow=Math.max(1,Math.round(sampleRate*windowMs/1000));
 const bytesPerWindow=samplesPerWindow*2;
 const count=Math.floor(buffer.length/bytesPerWindow);
 const values=new Array(count);
 for(let windowIndex=0;windowIndex<count;windowIndex++){
  let sum=0;
  const start=windowIndex*bytesPerWindow;
  for(let at=start;at<start+bytesPerWindow;at+=2){
   const sample=buffer.readInt16LE(at)/32768;
   sum+=sample*sample;
  }
  values[windowIndex]=Math.sqrt(sum/samplesPerWindow);
 }
 return values;
}
function appendValues(target,values){
 for(let index=0;index<values.length;index++)target.push(values[index]);
 return target;
}
function percentile(values,p){
 const rows=(Array.isArray(values)?values:[]).filter(Number.isFinite).sort((a,b)=>a-b);
 if(!rows.length)return 0;
 const index=clamp(Math.round((rows.length-1)*p),0,rows.length-1);
 return rows[index];
}
function detectFireSec(rms,bannerSec,{durationSec=0}={}){
 const values=Array.isArray(rms)?rms:[];
 if(!values.length)return null;
 const windowSec=RMS_WINDOW_MS/1000;
 const from=Math.max(0,Math.floor((finite(bannerSec)-3.5)/windowSec));
 const to=Math.min(values.length-1,Math.ceil((finite(bannerSec)-0.15)/windowSec));
 if(to<from)return null;
 const before=values.slice(Math.max(0,from-Math.round(0.5/windowSec)),from);
 const noise=Math.max(0.0015,percentile(before,0.25)||percentile(values.slice(0,from),0.2));
 const region=values.slice(from,to+1);
 const threshold=Math.max(0.008,noise*2.15,percentile(region,0.65)*0.48);
 for(let index=from;index<=to;index++){
  const current=values[index];
  const previous=values.slice(Math.max(0,index-3),index);
  const previousMean=previous.length?previous.reduce((sum,value)=>sum+value,0)/previous.length:noise;
  if(current>=threshold&&(current-previousMean>=0.0035||current>=noise*2.8)){
   return round(clamp(index*windowSec,0,durationSec||Infinity));
  }
 }
 return null;
}
function downsampleWaveform(rms,{
 durationSec=0,
 pointsPerSecond=WAVEFORM_POINTS_PER_SECOND,
 maxPoints=WAVEFORM_MAX_POINTS
}={}){
 const values=(Array.isArray(rms)?rms:[]).filter(Number.isFinite);
 const duration=Math.max(0,finite(durationSec));
 if(!values.length||!duration)return [];
 const target=Math.max(1,Math.min(
  Math.max(1,Math.trunc(maxPoints)),
  Math.round(duration*clamp(pointsPerSecond,1,30))
 ));
 const floor=percentile(values,0.15);
 let peak=0;
 for(let index=0;index<values.length;index++)peak=Math.max(peak,values[index]);
 const span=Math.max(1e-6,peak-floor);
 const output=[];
 for(let point=0;point<target;point++){
  const from=Math.floor(point*values.length/target);
  const to=Math.max(from+1,Math.ceil((point+1)*values.length/target));
  let bucketPeak=0;
  for(let index=from;index<to;index++)bucketPeak=Math.max(bucketPeak,values[index]||0);
  output.push(round(clamp((bucketPeak-floor)/span,0,1),3));
 }
 return output;
}
async function mapLimit(rows,limit,worker){
 const list=Array.isArray(rows)?rows:[];
 let cursor=0;
 const runners=Array.from({length:Math.min(limit,list.length)},async()=>{
  while(cursor<list.length){
   const index=cursor++;
   await worker(list[index],index);
  }
 });
 const results=await Promise.allSettled(runners);
 const failure=results.find(result=>result.status==='rejected');
 if(failure)throw failure.reason;
}
function samplesFromRecognitions(rows,source,layout=bannerLayout(source.durationSec)){
 const {sampleFps,cols,rows:tileRows,tileWidth,tileHeight}=layout;
 const framesPerMosaic=cols*tileRows;
 const samples=[];
 for(const row of Array.isArray(rows)?rows:[]){
  if(!row?.result||row.error)continue;
  const bySlot=new Map();
  for(const line of row.result.lines||[]){
   const col=Math.floor((finite(line.x)+finite(line.width)/2)/tileWidth);
   const tileRow=Math.floor((finite(line.y)+finite(line.height)/2)/tileHeight);
   if(col<0||col>=cols||tileRow<0||tileRow>=tileRows)continue;
   const slot=tileRow*cols+col;
   if(!bySlot.has(slot))bySlot.set(slot,[]);
   bySlot.get(slot).push(line);
  }
  for(const [slot,lines] of bySlot){
   lines.sort((a,b)=>a.y-b.y||a.x-b.x);
   const text=[...new Set(lines.map(line=>M.normalizeText(line.text)).filter(Boolean))].join('');
   if(!text)continue;
   const frameIndex=finite(row.index)*framesPerMosaic+slot;
   const timeSec=round(frameIndex/sampleFps);
   if(timeSec>=source.durationSec)continue;
   samples.push({
    timeSec,
    text,
    sourcePath:source.path,
    sourceFileName:source.fileName,
    sourceDurationSec:source.durationSec
   });
  }
 }
 return samples;
}
async function encodeWithFallback({run,remove,output,onAttempt=()=>{}}){
 let hardwareError=null;
 let lastError=null;
 for(const encoder of [ENCODER_PRIMARY,ENCODER_COMPAT,ENCODER_FALLBACK]){
  onAttempt(encoder,hardwareError);
  try{
   await run(encoder);
   if(!fs.existsSync(output)||fs.statSync(output).size<1024)throw new Error('编码器没有生成可播放文件');
   return {
    encoder:encoder===ENCODER_COMPAT?ENCODER_PRIMARY:encoder,
    hardwareEncoding:encoder===ENCODER_PRIMARY,
    hardwareError:hardwareError?.message||''
   };
  }catch(error){
   if(error?.code==='CANCELED')throw error;
   if(encoder===ENCODER_PRIMARY)hardwareError=error;
   lastError=error;
   remove();
  }
 }
 throw new Error('显卡和兼容导出方式都未能完成，请重试或换一段素材。',{cause:lastError});
}

function createHighlightCutService({
 app=null,
 dialog,
 shell,
 getMainWindow,
 userDataDir,
 ffmpegPath,
 ocrDirectory,
 tempRoot,
 onUpdate,
 logger,
 probeMedia=inspectRecording,
 createRecognizer=createRapidOcr,
 spawnProcess=spawn,
 platform=process.platform,
 rifeEngineService=null,
  enhanceEngine:initialEnhanceEngine=null,
 sfxDirectory=path.join(__dirname,'media','sfx'),
  initialState=null,
 now=()=>new Date()
}={}){
 if(!userDataDir)throw new Error('缺少高光剪辑数据目录');
 if(!ffmpegPath)throw new Error('缺少内置 FFmpeg');
 if(!ocrDirectory)throw new Error('缺少内置 OCR');
 const outputRoot=path.resolve(userDataDir,'highlight-cut');
 const evidenceRoot=path.join(outputRoot,'evidence');
 const temporaryRoot=path.resolve(tempRoot||path.join(outputRoot,'tmp'));
 fs.mkdirSync(outputRoot,{recursive:true});
 let state={
  phase:'idle',
  progress:{stage:'idle',percent:0,message:'选择一段或多段 MP4 开始扫描',fileIndex:0,totalFiles:0},
  files:[],
  segments:[],
  excluded:[],
  outputDirectory:'',
  activeTaskId:'',
  lastExport:null,
  error:'',
  warnings:[]
 };
 let activeTask=null;
 let scanPromise=null;
 let exportPromise=null;
 let cancelPromise=null;
 let currentEvidenceDirectory='';
  let enhanceEngine=initialEnhanceEngine;
  if(initialState&&typeof initialState==='object')state={...state,...initialState};

 function snapshot(){return structuredClone(state);}
 function emit(){try{onUpdate?.(snapshot());}catch(error){logger?.warn?.('highlight-cut','emit-failed',{message:error?.message||String(error)});}}
 function patch(next){state={...state,...next};emit();return snapshot();}
 function progress(stage,percent,message,extra={}){
  state.progress={stage,percent:clamp(percent,0,100),message:String(message||''),fileIndex:finite(extra.fileIndex),totalFiles:finite(extra.totalFiles)};
  if(extra.files)state.files=extra.files;
  emit();
 }
 function assertTask(){if(activeTask?.canceled)throw Object.assign(new Error('高光任务已取消'),{code:'CANCELED'});}
 function createTask(kind){
  return {
   id:crypto.randomUUID(),kind,canceled:false,children:new Map(),workDirectory:path.join(temporaryRoot,`${kind}-${crypto.randomUUID()}`),startedAt:Date.now()
  };
 }
 function runTaskProcess(task,{
  executable,args,cwd='',timeoutMs=10*60*1000,collectStdout=true,binary=false,onStdout=null,onStderr=null,maxStderr=16000,maxStdout=16*1024*1024,
  stdinMode='ignore',onStarted=null
 }={}){
  assertTask();
  return new Promise((resolve,reject)=>{
   const child=spawnProcess(executable,args,{cwd:cwd||undefined,windowsHide:true,stdio:[stdinMode==='pipe'?'pipe':'ignore','pipe','pipe']});
   const record={child,pid:Number(child.pid)||0,startedAt:Date.now(),executable};
   if(record.pid)task.children.set(record.pid,record);
   const stdout=[];
   let stdoutBytes=0,stderr='',settled=false;
   let timer=null;
   const cleanupPid=()=>{if(record.pid)task.children.delete(record.pid);};
   const finish=(error,value)=>{
    if(settled)return;
    settled=true;if(timer)clearTimeout(timer);cleanupPid();
    if(error)reject(error);else resolve(value);
   };
   if(onStarted){
    try{onStarted(child);}
    catch(error){try{child.kill();}catch{}finish(error);return;}
   }
   timer=setTimeout(()=>{
    try{child.kill();}catch{}
    finish(Object.assign(new Error('高光处理超时'),{code:'TIMEOUT'}));
   },Math.max(1000,timeoutMs));
   if(!binary)child.stdout?.setEncoding('utf8');
   child.stdout?.on('data',chunk=>{
    try{onStdout?.(chunk);}catch(error){try{child.kill();}catch{}finish(error);return;}
    if(collectStdout){
     stdoutBytes+=Buffer.byteLength(chunk);
     if(stdoutBytes>maxStdout){try{child.kill();}catch{}finish(new Error('处理程序输出过大'));return;}
     stdout.push(chunk);
    }
   });
   child.stderr?.setEncoding('utf8');
   child.stderr?.on('data',chunk=>{
    stderr=(stderr+String(chunk)).slice(-maxStderr);
    try{onStderr?.(String(chunk),stderr);}catch(error){try{child.kill();}catch{}finish(error);}
   });
   child.on('error',error=>finish(error));
   child.on('close',code=>{
    if(task.canceled||activeTask!==task)return finish(Object.assign(new Error('高光任务已取消'),{code:'CANCELED'}));
    if(code===0)finish(null,collectStdout?(binary?Buffer.concat(stdout):stdout.join('')):'');
    else finish(Object.assign(new Error(stderr.trim()||`处理程序退出码 ${code}`),{exitCode:code}));
   });
  });
 }
 function requireEnhanceEngine(){
  if(!enhanceEngine){
   enhanceEngine=createHighlightEnhanceEngine({
    ffmpegPath,
    rifeService:rifeEngineService,
    sfxDirectory,
    runProcess:runTaskProcess,
    logger
   });
  }
  return enhanceEngine;
 }
 function killTask(task){
  if(!task)return;
  task.canceled=true;
  for(const record of [...task.children.values()]){
   try{record.child.kill('SIGTERM');}catch{}
   const timer=setTimeout(()=>{try{record.child.kill('SIGKILL');}catch{}},500);
   timer.unref?.();
  }
 }
 function chooseFiles(){
  return dialog.showOpenDialog(getMainWindow?.(),{
   title:'选择要提取高光的录像',
   properties:['openFile','multiSelections'],
   filters:[{name:'MP4 视频',extensions:['mp4']}]
  }).then(result=>result.canceled?[]:result.filePaths);
 }
 function chooseOutputDirectory(){
  return dialog.showOpenDialog(getMainWindow?.(),{
   title:'选择高光导出目录',
   properties:['openDirectory','createDirectory']
  }).then(result=>{
   if(result.canceled||!result.filePaths[0])return {canceled:true,status:snapshot()};
   const selected=path.resolve(result.filePaths[0]);
   fs.mkdirSync(selected,{recursive:true});
   const probe=path.join(selected,`.qingchang-highlight-${process.pid}-${Date.now()}.tmp`);
   fs.writeFileSync(probe,'ok');
   fs.rmSync(probe,{force:true});
   state.outputDirectory=selected;
   emit();
   return {canceled:false,outputDirectory:selected,status:snapshot()};
  });
 }
 function validateInput(file){
  if(typeof file!=='string'||!path.isAbsolute(file)||path.extname(file).toLowerCase()!=='.mp4')throw new Error('只支持本地 MP4 文件');
  const resolved=path.resolve(file);
  let stat;
  try{stat=fs.statSync(resolved);}catch{throw new Error(`找不到录像：${basename(file)}`);}
  if(!stat.isFile()||stat.size<=0)throw new Error(`录像文件无效：${basename(file)}`);
  return resolved;
 }
 function mediaSource(file,index){
  let info;
  try{info=probeMedia(file);}catch(error){throw new Error(`读不了录像信息：${basename(file)}（${error.message}）`);}
  if(!info.hasVideo||info.durationMs<=0||!info.width||!info.height)throw new Error(`这段文件没有可用的视频轨：${basename(file)}`);
  return {
   id:`source-${index+1}`,
   path:file,
   url:pathToFileURL(file).href,
   fileName:basename(file),
   durationSec:round(info.durationMs/1000),
   width:Math.round(info.width),
   height:Math.round(info.height),
   fps:round(info.fps,3),
   hasAudio:info.hasAudio===true,
   videoDurationSec:round(info.videoDurationMs/1000),
   audioDurationSec:round(info.audioDurationMs/1000),
   bytes:info.bytes,
   waveform:[],
   waveformHz:0
  };
 }
 async function extractAudio(task,source,fileIndex,totalFiles){
  let remainder=Buffer.alloc(0);
  const values=[];
  const bytesPerWindow=AUDIO_SAMPLE_RATE*RMS_WINDOW_MS/1000*2;
  try{
   await runTaskProcess(task,{
    executable:ffmpegPath,args:audioArguments(source.path),collectStdout:false,binary:true,
    timeoutMs:Math.max(120000,source.durationSec*2000),
    onStdout:chunk=>{
     const buffer=remainder.length?Buffer.concat([remainder,chunk]):chunk;
     const complete=Math.floor(buffer.length/bytesPerWindow)*bytesPerWindow;
     if(complete){
      appendValues(values,pcmRmsWindows(buffer.subarray(0,complete)));
     }
     remainder=buffer.subarray(complete);
    },
    onStderr:(_chunk,full)=>{
     const time=parseMediaTime(full);
     const ratio=source.durationSec?time/source.durationSec:0;
     progress('audio',8+ratio*14,`正在分析枪声节奏 ${fileIndex+1}/${totalFiles}`,{fileIndex,totalFiles});
    }
   });
  }catch(error){
   if(error.code==='CANCELED')throw error;
   logger?.warn?.('highlight-cut','audio-analysis-open-failed',{message:error.message,file:source.fileName});
  }
  return values;
 }
 async function extractMosaic(task,source,workDirectory,fileIndex,totalFiles){
  const output=path.join(workDirectory,'banner-%06d.png');
  const layout=bannerLayout(source.durationSec);
  const readRows=()=>fs.readdirSync(workDirectory)
   .map(file=>({file,match:/^banner-(\d+)\.png$/i.exec(file)}))
   .filter(row=>row.match)
   .map(row=>({index:Number(row.match[1])-1,path:path.join(workDirectory,row.file)}))
   .sort((a,b)=>a.index-b.index);
  const attempt=async hardware=>{
   let usedHwDecode=false;
   let label=hardware?'正在准备扫描画面':'正在提取底部横幅';
   const update=ratio=>progress('banner',8+clamp(ratio,0,1)*24,`${label} ${fileIndex+1}/${totalFiles}`,{fileIndex,totalFiles});
   let lastPercent=0;
   update(0);
   await runTaskProcess(task,{
    executable:ffmpegPath,args:mosaicArguments(source.path,output,{layout,hardware}),collectStdout:false,
    timeoutMs:Math.max(180000,source.durationSec*3500),
    onStderr:(_chunk,full)=>{
     const ratio=parseMediaTime(full)/source.durationSec;
     if(hardware&&!usedHwDecode&&/pix_fmt:\s*d3d11\b/.test(full)){
      usedHwDecode=true;
      label='正在用显卡加速扫描画面';
      update(ratio);
     }
     if(ratio-lastPercent>=.02){lastPercent=ratio;update(ratio);}
    }
   });
   assertTask();
   const rows=readRows();
   if(!rows.length)throw new Error('没有提取到可识别的录像画面');
   return {source,layout,rows,usedHwDecode};
  };
  if(platform==='win32'){
   try{return await attempt(true);}
   catch(error){
    if(error.code==='CANCELED')throw error;
    assertTask();
    for(const row of readRows())fs.rmSync(row.path,{force:true});
    logger?.info?.('highlight-cut','banner-hardware-fallback',{file:source.fileName,exitCode:error.exitCode??null});
   }
  }
  try{return await attempt(false);}
  catch(error){
   if(error.code==='CANCELED')throw error;
   logger?.warn?.('highlight-cut','banner-extraction-failed',{file:source.fileName,exitCode:error.exitCode??null});
   throw new Error(`暂时无法扫描「${source.fileName}」，请确认录像可以播放后重试。`,{cause:error});
  }
 }
 async function scanBanners(task,sources,preExtractedMosaics){
  const mosaics=Array.isArray(preExtractedMosaics)?preExtractedMosaics:[];
  if(!Array.isArray(preExtractedMosaics)){
   for(let index=0;index<sources.length;index++){
    assertTask();
    mosaics.push(await extractMosaic(task,sources[index],task.sourceDirectories[index],index,sources.length));
   }
  }
  const {concurrency,threadsPerWorker}=ocrWorkerBudget();
  const recognizer=createRecognizer({
   sourceDirectory:ocrDirectory,
   tempRoot:task.workDirectory,
   timeoutMs:45000,
   argumentFactory:imageName=>highlightOcrArguments(imageName,threadsPerWorker),
   padding:HIGHLIGHT_OCR_PADDING,
   spawnProcess:(executable,args,{cwd,timeoutMs})=>runTaskProcess(task,{executable,args,cwd,timeoutMs,collectStdout:true,binary:false,maxStdout:160000})
  });
  const allRows=[];
  const failures=[];
  for(const group of mosaics){
   for(const row of group.rows)allRows.push({row,layout:group.layout});
  }
  let done=0;
  try{
   await mapLimit(allRows,concurrency,async ({row,layout})=>{
    assertTask();
    try{
     const result=await recognizer.recognize(fs.readFileSync(row.path),{width:layout.tileWidth*layout.cols,height:layout.tileHeight*layout.rows});
     row.result=result;
    }catch(error){
     if(error.code==='CANCELED')throw error;
     row.error=error;
     failures.push({file:basename(row.path),message:error.message});
    }finally{
     done++;
     progress('ocr',38+done/Math.max(1,allRows.length)*27,`正在识别击杀横幅 ${done}/${allRows.length}`,{fileIndex:0,totalFiles:sources.length});
    }
   });
  }finally{
   recognizer.cleanup();
  }
  return {mosaics,failures};
 }
 async function saveBannerEvidence(task,event,source,index){
  const file=path.join(currentEvidenceDirectory,`${String(index+1).padStart(3,'0')}-${M.safeFilePart(source.fileName,30)}-${M.safeFilePart(event.kind,12)}.png`);
  try{
   await runTaskProcess(task,{executable:ffmpegPath,args:bannerCropArguments(source.path,event.startSec,file),collectStdout:false,timeoutMs:30000});
   if(!fs.existsSync(file)||fs.statSync(file).size<=0)return {path:'',url:''};
   return {path:file,url:pathToFileURL(file).href};
  }catch(error){
   if(error.code==='CANCELED')throw error;
   logger?.warn?.('highlight-cut','banner-crop-failed',{message:error.message,file:source.fileName});
   return {path:'',url:''};
  }
 }
 async function saveThumbnailEvidence(task,event,source,index){
  const file=path.join(currentEvidenceDirectory,`${String(index+1).padStart(3,'0')}-${M.safeFilePart(source.fileName,30)}-thumb.jpg`);
  try{
   await runTaskProcess(task,{
    executable:ffmpegPath,
    args:thumbnailArguments(source.path,event.startSec,file),
    collectStdout:false,
    timeoutMs:30000
   });
   if(!fs.existsSync(file)||fs.statSync(file).size<=0)return {path:'',url:''};
   return {path:file,url:pathToFileURL(file).href};
  }catch(error){
   if(error.code==='CANCELED')throw error;
   logger?.warn?.('highlight-cut','thumbnail-capture-failed',{message:error.message,file:source.fileName});
   return {path:'',url:''};
  }
 }
 function validateSegments(input){
  const sources=new Map(state.files.map(source=>[path.resolve(source.path),source]));
  const rows=Array.isArray(input)?input:[];
  return rows.map(row=>{
   const source=sources.get(path.resolve(String(row?.sourcePath||'')));
   if(!source)throw new Error('导出片段引用了不在本次扫描中的视频');
   const merged={...row,sourceFileName:source.fileName,sourceDurationSec:source.durationSec,width:source.width,height:source.height,fps:source.fps,hasAudio:source.hasAudio};
   const checked=M.validateSegment(merged);
   if(!checked.ok)throw new Error(checked.error);
   return {...checked.segment,hasAudio:source.hasAudio};
  });
 }
 async function scan(input){
  if(scanPromise||exportPromise)throw new Error('已有高光任务正在处理');
  const list=[...new Set((Array.isArray(input)?input:[input]).map(validateInput))];
  if(!list.length)throw new Error('请至少选择一个 MP4 文件');
  if(list.length>MAX_FILES)throw new Error(`一次最多选择 ${MAX_FILES} 个 MP4 文件`);
  const task=createTask('scan');
  activeTask=task;
  scanPromise=(async()=>{
   try{
    fs.mkdirSync(task.workDirectory,{recursive:true});
    currentEvidenceDirectory=path.join(evidenceRoot,task.id);
    fs.mkdirSync(currentEvidenceDirectory,{recursive:true});
    state={...state,phase:'scanning',segments:[],excluded:[],files:[],warnings:[],error:'',activeTaskId:task.id,lastExport:null,progress:{stage:'metadata',percent:1,message:'正在读取视频信息',fileIndex:0,totalFiles:list.length}};
    emit();
    const sources=list.map(mediaSource);
    state.files=sources;
    task.sourceDirectories=sources.map((source,index)=>{
     const directory=path.join(task.workDirectory,`source-${index+1}`);
     fs.mkdirSync(directory,{recursive:true});
     return directory;
    });
    const rmsBySource=new Map();
    const mosaics=[];
    for(let index=0;index<sources.length;index++){
     assertTask();
     progress('extract',5+index/sources.length*30,`正在并行分析 ${sources[index].fileName}`,{fileIndex:index,totalFiles:sources.length,files:sources});
      const [rms,mosaic]=await Promise.all([
      extractAudio(task,sources[index],index,sources.length),
      extractMosaic(task,sources[index],task.sourceDirectories[index],index,sources.length)
     ]);
     mosaics.push(mosaic);
     sources[index].usedHwDecode=mosaic.usedHwDecode;
     sources[index].waveform=downsampleWaveform(rms,{durationSec:sources[index].durationSec});
     sources[index].waveformHz=round(sources[index].waveform.length/Math.max(1,sources[index].durationSec),3);
     rmsBySource.set(sources[index].path,rms);
    }
    progress('ocr',38,'正在批量识别底部击杀横幅',{fileIndex:0,totalFiles:sources.length,files:sources});
    const banner=await scanBanners(task,sources,mosaics);
    progress('events',68,'正在筛除助攻、AI 小兵和结算画面',{fileIndex:sources.length,totalFiles:sources.length,files:sources});
    const events=[];
    for(const mosaic of banner.mosaics){
     const samples=samplesFromRecognitions(mosaic.rows,mosaic.source,mosaic.layout);
     const found=M.eventsFromSamples(samples,{durationSec:mosaic.source.durationSec,sampleFps:mosaic.layout.sampleFps});
     found.forEach((event,index)=>events.push({...event,id:`${mosaic.source.id}-event-${index+1}`,sourceIndex:sources.indexOf(mosaic.source)}));
    }
    const constructed=[];
    const excluded=[];
    for(let index=0;index<events.length;index++){
     assertTask();
     const event=events[index],source=sources[event.sourceIndex];
     if(index%Math.max(1,Math.ceil(events.length/8))===0)progress('events',70+index/Math.max(1,events.length)*12,`正在校准 ${Math.min(index+1,events.length)}/${events.length} 个事件`,{fileIndex:sources.indexOf(source),totalFiles:sources.length,files:sources});
     const fireSec=event.included?detectFireSec(rmsBySource.get(source.path)||[],event.startSec,{durationSec:source.durationSec}):null;
     if(event.included){
      const [bannerFile,thumbnailFile]=await Promise.all([
       saveBannerEvidence(task,event,source,constructed.length),
       saveThumbnailEvidence(task,event,source,constructed.length)
      ]);
      const segment=M.makeSegment(event,{
       id:`${source.id}-clip-${constructed.length+1}`,fireSec,durationSec:source.durationSec,
       sampleFps:bannerLayout(source.durationSec).sampleFps,
       sourcePath:source.path,sourceFileName:source.fileName,width:source.width,height:source.height,fps:source.fps,
       bannerPath:bannerFile.path,bannerUrl:bannerFile.url,
       thumbnailPath:thumbnailFile.path,thumbnailUrl:thumbnailFile.url
      });
      if(segment)constructed.push({...segment,hasAudio:source.hasAudio});
     }else{
      excluded.push({...event,id:`${source.id}-excluded-${excluded.length+1}`,fireSec,width:source.width,height:source.height,fps:source.fps,sourceIndex:sources.indexOf(source)});
     }
    }
    const segments=M.mergeSegments(constructed).map((segment,index)=>({
     ...segment,
     hasAudio:sources.find(source=>path.resolve(source.path)===path.resolve(segment.sourcePath))?.hasAudio===true,
     selected:index>=0
    }));
    state={...state,phase:'ready',segments,excluded,files:sources,warnings:banner.failures.map(item=>`横幅拼图 ${item.file} 识别失败，已跳过`),activeTaskId:'',progress:{stage:'ready',percent:100,message:`识别出 ${segments.length} 段高光，${excluded.length} 处已自动排除`,fileIndex:sources.length,totalFiles:sources.length}};
    emit();
    logger?.info?.('highlight-cut','scan-complete',{files:sources.map(source=>source.fileName),segments:segments.length,excluded:excluded.length,ocrFailures:banner.failures.length});
    return snapshot();
   }catch(error){
    if(error.code==='CANCELED'){
     state={...state,phase:'canceled',error:'',activeTaskId:'',progress:{...state.progress,stage:'canceled',message:'已取消本次高光扫描'}};
     logger?.info?.('highlight-cut','scan-canceled',{files:list.map(basename)});
    }else{
     state={...state,phase:'error',error:error.message,activeTaskId:'',progress:{...state.progress,stage:'error',message:error.message}};
     logger?.error?.('highlight-cut','scan-failed',{message:error.message,files:list.map(basename)});
    }
    emit();
    if(error.code==='CANCELED')return snapshot();
    throw error;
   }finally{
    try{fs.rmSync(task.workDirectory,{recursive:true,force:true});}catch{}
    if(activeTask===task)activeTask=null;
   }
  })().finally(()=>{scanPromise=null;});
  return scanPromise;
 }
 async function cancel(){
  if(!activeTask&&!scanPromise&&!exportPromise)return {canceled:false,status:snapshot()};
  if(cancelPromise)return cancelPromise;
  const task=activeTask;
  killTask(task);
  state={...state,progress:{...state.progress,stage:'canceling',message:'正在取消并清理本次任务进程'}};
  emit();
  cancelPromise=(async()=>{
   const running=scanPromise||exportPromise;
   if(running)await Promise.race([running.catch(()=>{}),new Promise(resolve=>setTimeout(resolve,2500))]);
   if(task){
    const pids=[...task.children.keys()];
    if(pids.length)logger?.warn?.('highlight-cut','cancel-left-children',{count:pids.length,pids});
   }
   return {canceled:true,status:snapshot()};
  })().finally(()=>{cancelPromise=null;});
  return cancelPromise;
 }
 async function restoreExcluded(id){
  if(!['ready','canceled','error'].includes(state.phase))throw new Error('当前没有可恢复的排除事件');
  const index=state.excluded.findIndex(item=>item.id===String(id));
  if(index<0)throw new Error('排除事件不存在或已恢复');
  const event={...state.excluded[index]};
  const source=state.files.find(item=>path.resolve(item.path)===path.resolve(event.sourcePath));
  if(!source)throw new Error('原视频已从本次任务移除');
  const task=createTask('restore');
  activeTask=task;
  try{
   fs.mkdirSync(task.workDirectory,{recursive:true});
   const [bannerFile,thumbnailFile]=await Promise.all([
    saveBannerEvidence(task,event,source,state.segments.length),
    saveThumbnailEvidence(task,event,source,state.segments.length)
   ]);
   const restoredKind=event.kind==='squad_wipe'?'squad_wipe':event.kind==='knock'?'knock':'kill';
   const segment=M.makeSegment({...event,kind:restoredKind},{
    id:`restored-${Date.now()}`,fireSec:event.fireSec,durationSec:source.durationSec,
    sampleFps:bannerLayout(source.durationSec).sampleFps,
    sourcePath:source.path,sourceFileName:source.fileName,width:source.width,height:source.height,fps:source.fps,
    bannerPath:bannerFile.path,bannerUrl:bannerFile.url,
    thumbnailPath:thumbnailFile.path,thumbnailUrl:thumbnailFile.url
   });
   if(!segment)throw new Error('这段视频太短，无法生成 0.5 秒片段');
   const added=M.addManualClip(state.segments,{...segment,hasAudio:source.hasAudio,insertAt:state.segments.length});
   if(!added.ok)throw new Error(added.error);
   state.segments=added.segments;
   state.excluded=state.excluded.filter(item=>item.id!==event.id);
   state.phase='ready';
   emit();
   const restored=state.segments.find(item=>item.eventId===segment.eventId&&path.resolve(item.sourcePath)===path.resolve(segment.sourcePath));
   return {segment:restored||segment,status:snapshot()};
  }finally{
   try{fs.rmSync(task.workDirectory,{recursive:true,force:true});}catch{}
   if(activeTask===task)activeTask=null;
  }
 }
 function updateSegments(input){
  const rows=validateSegments(input);
  state.segments=rows;
  emit();
  return snapshot();
 }
 function appendSrt(outputDirectory,segments,{rate=1,originalTime=false,suffix=''}={}){
  const file=uniqueFile(outputDirectory,`轻场高光时间轴${suffix||''}.srt`);
  fs.writeFileSync(file,M.generateSrt(segments,{rate,originalTime}),'utf8');
  return file;
 }
 function openOutput(){
  const directory=state.lastExport?.outputDirectory;
  if(!directory||!fs.existsSync(directory))throw new Error('还没有可打开的高光导出目录');
  return shell.openPath(directory).then(error=>{if(error)throw new Error(`打不开导出目录：${error}`);return {ok:true,path:directory};});
  }
 async function exportHighlights(options={}){
  if(scanPromise||exportPromise)throw new Error('已有高光任务正在处理');
  const mode=options.mode==='slices'?'slices':'merged';
  const rate=options.rate===1.1?1.1:1;
  const includeSrt=options.includeSrt===true;
  const enhance=M.normalizeEnhance(options.enhance);
  const useEnhance=!M.isDefaultEnhance(enhance);
  if(!state.outputDirectory||!fs.existsSync(state.outputDirectory))throw new Error('请先选择输出目录');
  const all=validateSegments(options.segments||state.segments);
  const selected=all.filter(segment=>segment.selected!==false);
  if(!selected.length)throw new Error('请至少勾选一段高光');
  if(mode==='merged'&&selected.length>MAX_MERGED_SEGMENTS)throw new Error(`一次最多合并 ${MAX_MERGED_SEGMENTS} 段，请分批勾选，或导出独立切片包`);
  const task=createTask('export');
  activeTask=task;
  state={...state,phase:'exporting',activeTaskId:task.id,error:''};
  exportPromise=(async()=>{
   try{
    fs.mkdirSync(task.workDirectory,{recursive:true});
    const outputDirectory=path.resolve(state.outputDirectory);
    fs.mkdirSync(outputDirectory,{recursive:true});
    const encoderResults=[];
    let outputs=[];
    if(mode==='merged'){
     const first=selected[0],output=uniqueFile(outputDirectory,`轻场高光剪辑_${stamp(now())}_${rate.toFixed(1)}x.mp4`);
     if(useEnhance){
      const engine=requireEnhanceEngine();
      const enhanced=await engine.exportMerged({
       task,segments:selected,output,width:first.width,height:first.height,rate,enhance,
       runTaskProcess,progress,assertTask,probeMedia
      });
      encoderResults.push({encoder:enhanced.encoder,hardwareError:''});
      outputs=[output];
      if(includeSrt)outputs.push(appendSrt(outputDirectory,selected,{rate}));
      state.lastExport={
       mode,speed:rate,outputDirectory,outputs,encoder:enhanced.encoder,hardwareFallback:enhanced.encoder!=='h264_mf',
       width:enhanced.media.width,height:enhanced.media.height,fps:round(enhanced.media.fps,3),
       durationSec:round(enhanced.totalDurationSec,3),targetFps:enhanced.targetFps,
       videoDurationSec:round(enhanced.media.videoDurationMs/1000),audioDurationSec:round(enhanced.media.audioDurationMs/1000),
       slowStartSec:round(enhanced.slowStartSec,3),slowFrameCount:enhanced.slowFrameCount,frameCount:enhanced.frameCount,
       enhancement:{...enhance,rifeVersion:enhanced.rifeVersion,encoder:enhanced.encoder},
       segmentCount:selected.length,createdAt:now().toISOString()
      };
     }else{
     const totalDuration=M.totalSelectedDuration(selected,{rate});
     let lastPercent=72;
     const attempt=await encodeWithFallback({
      output,
      onAttempt:encoder=>progress('export',72,encoder===ENCODER_PRIMARY?'正在尝试用显卡导出成片':'正在用兼容方式导出成片',{fileIndex:0,totalFiles:1,files:state.files}),
      run:async encoder=>runTaskProcess(task,{
       executable:ffmpegPath,
       args:buildMergeArguments({segments:selected,output,rate,width:first.width,height:first.height,fps:first.fps,encoder}),
       collectStdout:false,
       timeoutMs:Math.max(300000,totalDuration*12000),
       onStderr:(_chunk,full)=>{
        const time=parseMediaTime(full);
        const percent=72+clamp(totalDuration?time/totalDuration:0,0,1)*27;
        if(percent-lastPercent>=.5){lastPercent=percent;progress('export',percent,`正在导出合并成片 ${round(percent,1)}%`,{fileIndex:0,totalFiles:1,files:state.files});}
       }
      }),
      remove:()=>{if(fs.existsSync(output))fs.rmSync(output,{force:true});}
     });
     encoderResults.push(attempt);
     let media;
     try{media=probeMedia(output);}catch(error){throw new Error(`导出文件无法验证：${error.message}`);}
     if(!media.hasVideo||media.bytes<1024)throw new Error('合并成片没有生成有效视频');
     outputs=[output];
     if(includeSrt)outputs.push(appendSrt(outputDirectory,selected,{rate}));
     state.lastExport={
      mode,speed:rate,outputDirectory,outputs,encoder:attempt.encoder,hardwareEncoding:attempt.hardwareEncoding,hardwareFallback:!attempt.hardwareEncoding,
      width:media.width,height:media.height,fps:round(media.fps,3),durationSec:round(media.durationMs/1000),
      videoDurationSec:round(media.videoDurationMs/1000),audioDurationSec:round(media.audioDurationMs/1000),
      segmentCount:selected.length,createdAt:now().toISOString()
     };
     }
    }else{
     const directory=path.join(outputDirectory,`轻场高光切片_${stamp(now())}`);
     fs.mkdirSync(directory,{recursive:true});
     for(let index=0;index<selected.length;index++){
      assertTask();
      const segment=selected[index];
      const output=uniqueFile(directory,M.sliceFileName(segment,index));
      if(useEnhance){
       const enhanceForSlice=index===selected.length-1
        ?enhance
        :{...enhance,ending:{...enhance.ending,enabled:false}};
       const enhanced=await requireEnhanceEngine().exportMerged({
        task,segments:[segment],output,width:segment.width,height:segment.height,rate:1,enhance:enhanceForSlice,
        runTaskProcess,progress,assertTask,probeMedia
       });
       encoderResults.push({encoder:enhanced.encoder,segment:index+1,hardwareError:''});
       outputs.push(output);
       continue;
      }
      const attempt=await encodeWithFallback({
       output,
       onAttempt:encoder=>progress('export',72+index/selected.length*20,`${encoder===ENCODER_PRIMARY?'正在尝试用显卡导出':'正在用兼容方式导出'}第 ${index+1}/${selected.length} 段`,{fileIndex:index,totalFiles:selected.length,files:state.files}),
       run:async encoder=>runTaskProcess(task,{
        executable:ffmpegPath,
        args:buildSliceArguments({segment,output,width:segment.width,height:segment.height,fps:segment.fps,encoder}),
        collectStdout:false,
        timeoutMs:Math.max(180000,(segment.outSec-segment.inSec)*12000),
        onStderr:(_chunk,full)=>{
         const time=parseMediaTime(full);
         const fraction=clamp(time/Math.max(0.1,segment.outSec-segment.inSec),0,1);
         const percent=72+(index+fraction)/selected.length*20;
         progress('export',percent,`正在导出第 ${index+1}/${selected.length} 段`,{fileIndex:index,totalFiles:selected.length,files:state.files});
        }
       }),
       remove:()=>{if(fs.existsSync(output))fs.rmSync(output,{force:true});}
      });
      encoderResults.push({...attempt,segment:index+1});
      outputs.push(output);
     }
     if(includeSrt)outputs.push(appendSrt(directory,selected,{originalTime:true}));
     const verified=outputs.filter(file=>/\.mp4$/i.test(file)).map(file=>{
      try{return {file,media:probeMedia(file)};}catch{return {file,media:null};}
     });
     state.lastExport={
      mode,speed:1,outputDirectory:directory,outputs,
      encoder:[...new Set(encoderResults.map(item=>item.encoder))].join(','),
      ...(!useEnhance?{hardwareEncoding:encoderResults.every(item=>item.hardwareEncoding)}:{}),
      hardwareFallback:encoderResults.some(item=>useEnhance?item.encoder!=='h264_mf':!item.hardwareEncoding),
      slices:verified.map((item,index)=>({
       index:index+1,file:item.file,
       width:item.media?.width||0,height:item.media?.height||0,fps:round(item.media?.fps||0,3),
       durationSec:round((item.media?.durationMs||0)/1000),
       videoDurationSec:round((item.media?.videoDurationMs||0)/1000),
       audioDurationSec:round((item.media?.audioDurationMs||0)/1000)
      })),
      segmentCount:selected.length,createdAt:now().toISOString()
     };
    }
    const completion=state.lastExport.hardwareEncoding===true?'显卡导出完成':'导出完成';
    state={...state,phase:'ready',activeTaskId:'',progress:{stage:'exported',percent:100,message:`${completion}：${state.lastExport.mode==='merged'?'合并成片':`${selected.length} 个独立切片`}`,fileIndex:selected.length,totalFiles:selected.length}};
    emit();
    logger?.info?.('highlight-cut','export-complete',{mode,segments:selected.length,encoders:[...new Set(encoderResults.map(item=>item.encoder))],files:selected.map(item=>basename(item.sourcePath))});
    return snapshot();
   }catch(error){
    if(error.code==='CANCELED'){
     state={...state,phase:'ready',activeTaskId:'',progress:{...state.progress,stage:'canceled',message:'已取消本次导出'}};
     logger?.info?.('highlight-cut','export-canceled',{mode,segments:selected.length});
    }else{
     state={...state,phase:'error',activeTaskId:'',error:error.message,progress:{...state.progress,stage:'error',message:error.message}};
     logger?.error?.('highlight-cut','export-failed',{message:error.message,mode,segments:selected.length});
    }
    emit();
    if(error.code==='CANCELED')return snapshot();
    throw error;
   }finally{
    try{fs.rmSync(task.workDirectory,{recursive:true,force:true});}catch{}
    if(activeTask===task)activeTask=null;
   }
  })().finally(()=>{exportPromise=null;});
  return exportPromise;
 }
 function status(){return snapshot();}
 async function shutdown(){
  const results=await Promise.allSettled([
   cancel(),
   rifeEngineService?.cancelInstall?.()
  ]);
  return {task:results[0],rifeInstall:results[1]};
 }
 return {
  status,chooseFiles,chooseOutputDirectory,scan,cancel,restoreExcluded,updateSegments,exportHighlights,openOutput,shutdown,
  listBuiltinSfx:()=>requireEnhanceEngine().listBuiltinSfx(),
  isActive:()=>!!activeTask||!!scanPromise||!!exportPromise,
  _test:{
   highlightOcrArguments,audioArguments,mosaicArguments,bannerCropArguments,encoderOptions,buildMergeArguments,buildSliceArguments,
    thumbnailArguments,pcmRmsWindows,appendValues,detectFireSec,downsampleWaveform,samplesFromRecognitions,encodeWithFallback,validateInput
  }
 };
}

module.exports={
 createHighlightCutService,
 highlightOcrArguments,
 audioArguments,
 mosaicArguments,
 bannerCropArguments,
 thumbnailArguments,
 buildMergeArguments,
 buildSliceArguments,
 encoderOptions,
 pcmRmsWindows,
 appendValues,
 detectFireSec,
 downsampleWaveform,
 samplesFromRecognitions,
 encodeWithFallback,
 bannerLayout,
 ocrWorkerBudget,
 ENCODER_PRIMARY,
 ENCODER_COMPAT,
 ENCODER_FALLBACK,
 BANNER_CROP,
 THUMBNAIL_WIDTH,
 THUMBNAIL_HEIGHT,
 WAVEFORM_MAX_POINTS,
 WAVEFORM_POINTS_PER_SECOND
};
