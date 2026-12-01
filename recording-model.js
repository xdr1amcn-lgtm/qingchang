(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.QingchangRecordingModel=api;})(typeof globalThis!=='undefined'?globalThis:this,()=>{
 const PRESETS=[
  {id:'720p30',label:'720p · 30 帧',short:'720p30',width:1280,height:720,fps:30,bitrate:6000000},
  {id:'720p60',label:'720p · 60 帧',short:'720p60',width:1280,height:720,fps:60,bitrate:9000000},
  {id:'1080p30',label:'1080p · 30 帧',short:'1080p30',width:1920,height:1080,fps:30,bitrate:12000000},
  {id:'1080p60',label:'1080p · 60 帧',short:'1080p60',width:1920,height:1080,fps:60,bitrate:18000000},
  {id:'1440p30',label:'1440p（2K）· 30 帧',short:'1440p30',width:2560,height:1440,fps:30,bitrate:20000000},
  {id:'1440p60',label:'1440p（2K）· 60 帧',short:'1440p60',width:2560,height:1440,fps:60,bitrate:28000000}
 ];
 const NEXT_QUALITY={
  '1440p60':'1440p30',
  '1440p30':'1080p60',
  '1080p60':'1080p30',
  '1080p30':'720p30',
  '720p60':'720p30',
  '720p30':'720p30'
 };
 const DEFAULT_QUALITY='1080p30';
 const DEFAULT_SHORTCUT='';
const CAPTURE_SCOPES=['window','monitor'];
const DEFAULT_SETTINGS={quality:DEFAULT_QUALITY,folder:'',captureScope:'window',gameSound:true,microphone:false,micDeviceId:'',audioAcknowledged:false,autoWithStream:false,autoAdjustedFrom:''};
function normalizeSettings(value={}){const source=value&&typeof value==='object'?value:{};return {...DEFAULT_SETTINGS,quality:PRESETS.some(x=>x.id===source.quality)?source.quality:DEFAULT_QUALITY,folder:typeof source.folder==='string'?source.folder:'',captureScope:CAPTURE_SCOPES.includes(source.captureScope)?source.captureScope:'window',gameSound:source.gameSound!==false,microphone:source.microphone===true,micDeviceId:typeof source.micDeviceId==='string'?source.micDeviceId:'',audioAcknowledged:source.audioAcknowledged===true,autoWithStream:source.autoWithStream===true,autoAdjustedFrom:PRESETS.some(x=>x.id===source.autoAdjustedFrom)?source.autoAdjustedFrom:''};}
 function preset(id){return PRESETS.find(x=>x.id===id)||PRESETS.find(x=>x.id===DEFAULT_QUALITY);}
 function nextQuality(id){return NEXT_QUALITY[preset(id).id]||preset(id).id;}
 function even(value){const n=Math.max(2,Math.floor(Number(value)||0));return n-(n%2);}
 function targetSize(sourceWidth,sourceHeight,quality=DEFAULT_QUALITY){
  const sourceW=even(sourceWidth),sourceH=even(sourceHeight),p=preset(quality);
  const scale=Math.min(1,p.width/sourceW,p.height/sourceH);
  return {width:even(sourceW*scale),height:even(sourceH*scale),fps:p.fps,bitrate:p.bitrate,presetId:p.id};
 }
 function formatDuration(ms){const total=Math.max(0,Math.round((Number(ms)||0)/1000));const h=Math.floor(total/3600),m=Math.floor(total%3600/60),s=total%60;return h?`${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`:`${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;}
 function formatBytes(bytes){const n=Math.max(0,Number(bytes)||0);if(n<1024)return `${n} B`;if(n<1024**2)return `${(n/1024).toFixed(1)} KB`;if(n<1024**3)return `${(n/1024**2).toFixed(1)} MB`;return `${(n/1024**3).toFixed(2)} GB`;}
 function pad(n){return String(n).padStart(2,'0');}
 function fileTimestamp(date=new Date()){return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}_${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;}
 function safeBaseName(value='三角洲行动'){return String(value||'三角洲行动').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/[. ]+$/g,'').slice(0,60)||'三角洲行动';}
 function fileName(date=new Date(),base='三角洲行动',{suffix=''}={}){return `${safeBaseName(base)}_${fileTimestamp(date)}${suffix?`_${safeBaseName(suffix)}`:''}.mp4`;}
 function qualityLabel(meta={}){const p=preset(meta.presetId);if(meta.width&&meta.height){const fps=Number(meta.fps)>0?`${Number(meta.fps).toFixed(1).replace(/\.0$/,'')} 帧`:`${p.fps} 帧目标`;return `${meta.width}×${meta.height} · ${fps}`;}return p.label;}
 function normalizeIntermediates(value){const source=value&&typeof value==='object'?value:{};return {rawVideo:String(source.rawVideo||''),systemAudio:String(source.systemAudio||''),microphone:String(source.microphone||''),chaptersFile:String(source.chaptersFile||''),workDir:String(source.workDir||'')};}
function normalizeRecording(value={}){if(!value||typeof value!=='object'||!value.path)return null;return {id:String(value.id||''),fileName:String(value.fileName||''),path:String(value.path),url:String(value.url||''),createdAt:value.createdAt||'',videoStartedAt:String(value.videoStartedAt||''),sessionId:String(value.sessionId||''),durationMs:Math.max(0,Number(value.durationMs)||0),width:Math.max(0,Number(value.width)||0),height:Math.max(0,Number(value.height)||0),fps:Math.max(0,Number(value.fps)||0),presetId:preset(value.presetId).id,captureScope:CAPTURE_SCOPES.includes(value.captureScope)?value.captureScope:'window',fileSize:Math.max(0,Number(value.fileSize)||0),hasAudio:value.hasAudio===true,hasGameAudio:value.hasGameAudio===true,hasMicrophone:value.hasMicrophone===true,audioPending:value.audioPending===true,intermediates:normalizeIntermediates(value.intermediates),recoveredAt:String(value.recoveredAt||''),warning:String(value.warning||''),missing:value.missing===true};}
 function normalizeRecordingList(value){return Array.isArray(value)?value.map(normalizeRecording).filter(Boolean).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))):[];}
 function statusLabel(status={}){return ({idle:'准备录制',starting:'正在连接窗口',recording:'正在录制',saving:'正在保存',saved:'录像已保存',error:'录制失败'}[status.phase]||'准备录制');}
 function shouldPatchRecordingStatus(previous,next){
  if(!previous||!next||previous.phase!==next.phase||!['recording','saving'].includes(next.phase))return false;
  const stable=value=>{
   const copy={...value};
   delete copy.elapsedMs;
   delete copy.saveProgress;
   delete copy.message;
   delete copy.metrics;
   delete copy.detectedAt;
   return JSON.stringify(copy);
  };
  return stable(previous)===stable(next);
 }
 function mimeType(hasAudio){return hasAudio?'video/mp4;codecs=avc1.42E01E,mp4a.40.2':'video/mp4;codecs=avc1.42E01E';}
 function canStart(phase){return !['starting','recording','saving'].includes(phase);}
 function durationMismatch({wallMs,videoMs}={}){
  const wall=Number(wallMs),video=Number(videoMs);
  if(!Number.isFinite(wall)||!Number.isFinite(video)||wall<=0||video<=0)return {mismatch:false,diffMs:0,limitMs:0};
  const diffMs=Math.abs(video-wall),limitMs=wall*0.02;
  return {mismatch:diffMs>limitMs,diffMs,limitMs};
 }
return {PRESETS,DEFAULT_QUALITY,DEFAULT_SHORTCUT,CAPTURE_SCOPES,DEFAULT_SETTINGS,normalizeSettings,preset,nextQuality,targetSize,formatDuration,formatBytes,fileTimestamp,safeBaseName,fileName,qualityLabel,normalizeRecording,normalizeRecordingList,normalizeIntermediates,statusLabel,shouldPatchRecordingStatus,mimeType,canStart,durationMismatch};
});
