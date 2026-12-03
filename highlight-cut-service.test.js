const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {EventEmitter}=require('node:events');
const {PassThrough}=require('node:stream');
const S=require('./highlight-cut-service');
const M=require('./highlight-cut-model');
globalThis.QingchangHighlightCutModel=M;
const P=require('./highlight-cut-page');

function segment(extra={}){
 return M.normalizeSegment({
  id:'clip-1',sourcePath:'D:\\素材\\a.mp4',sourceFileName:'a.mp4',sourceDurationSec:30,
  width:1920,height:1080,fps:60,inSec:3,outSec:8,kind:'kill',selected:true,hasAudio:true,...extra
 });
}

const FFMPEG_PATH=path.join(__dirname,'vendor','recording','ffmpeg','ffmpeg.exe');

function runFfmpeg(args,{maxBuffer=32*1024*1024,timeout=120000}={}){
 const result=spawnSync(FFMPEG_PATH,args,{encoding:'buffer',maxBuffer,timeout,windowsHide:true});
 if(result.error)throw result.error;
 if(result.status!==0)throw new Error(Buffer.from(result.stderr||'').toString('utf8')||`ffmpeg exited ${result.status}`);
 return result.stdout||Buffer.alloc(0);
}

function createAvSyncFixture(directory){
 const source=path.join(directory,'source.mp4');
 const video=`color=c=black:s=640x360:r=30:d=8,drawbox=x=0:y=0:w=iw:h=ih:color=white:t=fill:enable=between(t\\,3\\,3.033)+between(t\\,6\\,6.033)`;
 const audio=`aevalsrc=if(between(t\\,2.5\\,2.65)+between(t\\,5.5\\,5.65)\\,0.9*sin(2*PI*1000*t)\\,0):s=48000:d=8`;
 runFfmpeg([
  '-hide_banner','-loglevel','error','-y',
  '-f','lavfi','-i',video,
  '-f','lavfi','-i',audio,
  '-filter_complex','[1:a]adelay=500,apad=whole_dur=8[a]',
  '-map','0:v:0','-map','[a]',
  '-c:v','libopenh264','-b:v','2M','-g','30','-pix_fmt','yuv420p',
  '-c:a','aac','-b:a','192k','-ar','48000','-ac','2',
  '-movflags','+faststart','-t','8',source
 ]);
 return source;
}

function groupTimes(times,gapMs=100){
 const groups=[];
 for(const value of times){
  const group=groups.at(-1);
  if(!group||value-group.at(-1)>gapMs)groups.push([value]);
  else group.push(value);
 }
 return groups.map(group=>group[0]);
}

function decodeAvEvents(file){
 const video=runFfmpeg([
  '-hide_banner','-loglevel','error','-i',file,'-map','0:v:0',
  '-vf','format=gray','-f','rawvideo','-pix_fmt','gray','pipe:1'
 ],{maxBuffer:64*1024*1024});
 const frameBytes=640*360;
 const brightFrames=[];
 for(let offset=0,index=0;offset+frameBytes<=video.length;offset+=frameBytes,index+=1){
  let total=0;
  for(let cursor=offset;cursor<offset+frameBytes;cursor+=257)total+=video[cursor];
  if(total/(frameBytes/257)>96)brightFrames.push(index/30*1000);
 }
 const pcm=runFfmpeg([
  '-hide_banner','-loglevel','error','-i',file,'-map','0:a:0',
  '-ac','1','-ar','48000','-f','s16le','pipe:1'
 ],{maxBuffer:64*1024*1024});
 const audible=[];
 const window=48;
 for(let offset=0;offset+window*2<=pcm.length;offset+=window*2){
  let power=0;
  for(let cursor=offset;cursor<offset+window*2;cursor+=2){const sample=pcm.readInt16LE(cursor)/32768;power+=sample*sample;}
  const rms=Math.sqrt(power/window);
  if(rms>=0.045)audible.push(offset/2/48000*1000);
 }
 return {flashMs:groupTimes(brightFrames),beepMs:groupTimes(audible)};
}

test('real FFmpeg slice, merged and 1.1x exports keep delayed audio within 40ms of the video',{timeout:180000},()=>{
 assert.equal(fs.existsSync(FFMPEG_PATH),true,'bundled ffmpeg must exist');
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'qingchang-av-sync-'));
 try{
  const source=createAvSyncFixture(directory);
  const first=segment({sourcePath:source,sourceFileName:'source.mp4',sourceDurationSec:8,width:640,height:360,fps:30,inSec:2.8,outSec:4,hasAudio:true,eventSec:3});
  const second=segment({id:'clip-2',eventId:'event-2',sourcePath:source,sourceFileName:'source.mp4',sourceDurationSec:8,width:640,height:360,fps:30,inSec:5.8,outSec:7,hasAudio:true,eventSec:6});
  const cases=[
   {name:'slice',args:S.buildSliceArguments({segment:first,output:path.join(directory,'slice.mp4'),width:640,height:360,fps:30,encoder:S.ENCODER_FALLBACK}),events:1},
   {name:'merge',args:S.buildMergeArguments({segments:[first,second],output:path.join(directory,'merge.mp4'),rate:1,width:640,height:360,fps:30,encoder:S.ENCODER_FALLBACK}),events:2},
   {name:'merge-1.1x',args:S.buildMergeArguments({segments:[first,second],output:path.join(directory,'merge-1.1x.mp4'),rate:1.1,width:640,height:360,fps:30,encoder:S.ENCODER_FALLBACK}),events:2}
  ];
  for(const item of cases){
   runFfmpeg(item.args);
   const events=decodeAvEvents(item.args.at(-1));
   assert.equal(events.flashMs.length,item.events,`${item.name} flash event count`);
   assert.equal(events.beepMs.length,item.events,`${item.name} beep event count`);
   const errors=events.flashMs.map((time,index)=>Math.abs(time-events.beepMs[index]));
   const maximum=Math.max(...errors);
   console.log(`${item.name} AV sync max error: ${maximum.toFixed(1)}ms`);
   assert.ok(maximum<40,`${item.name} audio/video drift was ${maximum.toFixed(1)}ms`);
  }
 }finally{
  fs.rmSync(directory,{recursive:true,force:true});
 }
});

test('highlight OCR arguments use the calibrated thresholds and no angle correction',()=>{
 const args=S.highlightOcrArguments('banner.png',2);
 const value=key=>args[args.indexOf(key)+1];
 assert.equal(value('--maxSideLen'),'1280');
 assert.equal(value('--numThread'),'2');
 assert.equal(value('--padding'),'24');
 assert.equal(value('--boxScoreThresh'),'0.45');
 assert.equal(value('--boxThresh'),'0.3');
 assert.equal(value('--unClipRatio'),'1.6');
 assert.equal(value('--doAngle'),'0');
 assert.equal(value('--mostAngle'),'0');
});

test('banner mosaics use the calibrated bottom crop at two frames per second',()=>{
 const args=S.mosaicArguments('in.mp4','banner-%06d.png');
 const filter=args[args.indexOf('-vf')+1];
 assert.match(filter,/^fps=2,crop=iw\*0\.30:ih\*0\.12:iw\*0\.35:ih\*0\.68,scale=540:120/);
 assert.match(filter,/flags=fast_bilinear/);
 assert.match(filter,/tile=1x10$/);
 const hard=S.mosaicArguments('long.mp4','banner-%06d.png',{layout:S.bannerLayout(90),hardware:true});
 assert.deepEqual(hard.slice(hard.indexOf('-hwaccel'),hard.indexOf('-i')),['-hwaccel','d3d11va','-hwaccel_output_format','d3d11']);
 assert.match(hard[hard.indexOf('-vf')+1],/^fps=1:round=up,hwdownload,format=nv12\|p010le,crop=.*:flags=fast_bilinear,tile=2x10$/);
});

test('OCR workers and their threads stay inside three quarters of available logical cores',()=>{
 assert.deepEqual(S.ocrWorkerBudget(16),{concurrency:6,threadsPerWorker:2});
 for(const cores of [1,2,3,4,6,8,12,16,24,64]){
  const {concurrency,threadsPerWorker}=S.ocrWorkerBudget(cores);
  assert.ok(concurrency*threadsPerWorker<=Math.max(1,Math.floor(cores*.75)));
  assert.ok(concurrency>=1&&concurrency<=6&&threadsPerWorker>=1&&threadsPerWorker<=3);
 }
});

test('highlight thumbnails capture a complete 320 by 180 frame instead of the banner strip',()=>{
 const args=S.thumbnailArguments('in.mp4',12.34,'thumb.jpg');
 const filter=args[args.indexOf('-vf')+1];
 assert.ok(args.indexOf('-ss')<args.indexOf('-i'));
 assert.match(filter,/scale=320:180:force_original_aspect_ratio=increase/);
 assert.match(filter,/crop=320:180/);
 assert.equal(args[args.indexOf('-c:v')+1],'mjpeg');
 assert.equal(args.at(-1),'thumb.jpg');
});

test('merge arguments preserve the first source resolution and avoid unsupported x264 options',()=>{
 const args=S.buildMergeArguments({segments:[segment(),segment({id:'clip-2',inSec:12,outSec:16})],output:'out.mp4',rate:1.1,width:2560,height:1440,fps:59.94});
 const text=args.join(' ');
 assert.match(text,/scale=2560:1440:force_original_aspect_ratio=increase/);
 assert.match(text,/setpts=\(PTS-3\.000\/TB\)\/1\.1/);
 assert.match(text,/asetpts=PTS-3\.000\/TB,aresample=48000:async=1:first_pts=0/);
 assert.match(text,/atempo=1\.1/);
 assert.match(text,/apad=whole_dur=4\.545,atrim=0:4\.545/);
 assert.match(text,/fade=t=out/);
 assert.match(text,/afade=t=out/);
 assert.match(text,/-c:v h264_mf -hw_encoding 1 -b:v 12M -maxrate 16M -pix_fmt nv12/);
 assert.match(text,/,format=nv12\[vout\]/);
 assert.match(text,/-c:a aac -b:a 192k -ar 48000 -ac 2/);
 assert.doesNotMatch(text,/libx264|-crf|-preset/);
});

test('slice arguments use exact original bounds and fallback encoder settings',()=>{
 const args=S.buildSliceArguments({segment:segment(),output:'one.mp4',width:1920,height:1080,fps:60,encoder:S.ENCODER_FALLBACK});
 const text=args.join(' ');
 assert.match(text,/trim=start=3\.000:end=8\.000/);
 assert.match(text,/setpts=PTS-3\.000\/TB/);
 assert.match(text,/asetpts=PTS-3\.000\/TB,aresample=48000:async=1:first_pts=0/);
 assert.match(text,/-c:v libopenh264 -b:v 10M -pix_fmt yuv420p/);
 assert.doesNotMatch(text,/libx264|-crf|-preset/);
});

test('hardware encoder failure tries software h264_mf, then libopenh264 without stale output',async()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'qingchang-highlight-encoder-'));
 const output=path.join(directory,'out.mp4');
 const attempts=[];
 try{
  const result=await S.encodeWithFallback({
   output,
   onAttempt:encoder=>attempts.push(encoder),
   remove:()=>{if(fs.existsSync(output))fs.rmSync(output,{force:true});},
   run:async encoder=>{
    assert.equal(fs.existsSync(output),false);
    if(encoder!==S.ENCODER_FALLBACK){
     fs.writeFileSync(output,'partial');
     throw new Error('hardware unavailable');
    }
    fs.writeFileSync(output,Buffer.alloc(2048,1));
   }
  });
  assert.deepEqual(attempts,[S.ENCODER_PRIMARY,S.ENCODER_COMPAT,S.ENCODER_FALLBACK]);
  assert.equal(result.encoder,S.ENCODER_FALLBACK);
  assert.equal(result.hardwareEncoding,false);
  assert.match(result.hardwareError,/hardware unavailable/);
 }finally{fs.rmSync(directory,{recursive:true,force:true});}
});

test('successful h264_mf software fallback does not report hardware encoding',async t=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'qingchang-highlight-compat-'));
 t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 const output=path.join(directory,'out.mp4');
 const result=await S.encodeWithFallback({
  output,remove:()=>fs.rmSync(output,{force:true}),
  run:async encoder=>{
   if(encoder===S.ENCODER_PRIMARY)throw Error('no compatible hardware');
   const args=S.buildSliceArguments({segment:segment(),output,width:1920,height:1080,fps:30,encoder});
   assert.match(args.join(' '),/format=yuv420p\[vout\].*-c:v h264_mf -hw_encoding 0 .* -pix_fmt yuv420p/);
   fs.writeFileSync(output,Buffer.alloc(2048));
  }
 });
 assert.equal(result.encoder,'h264_mf');
 assert.equal(result.hardwareEncoding,false);
});

test('PCM analysis uses 20ms RMS windows and finds the earliest transient before the banner',()=>{
 const samples=16000;
 const buffer=Buffer.alloc(samples*2*4);
 for(let at=samples*2;at<samples*4;at+=2)buffer.writeInt16LE(16000,at);
 const rms=S.pcmRmsWindows(buffer);
 assert.equal(rms.length,200);
 const fire=S.detectFireSec(rms,3.1,{durationSec:4});
 assert.ok(fire>=0.9&&fire<=1.1);
});

test('waveform downsampling returns normalized peaks at about eight points per second',()=>{
 const values=Array.from({length:600},(_,index)=>index===420?0.9:0.01+(index%5)*0.002);
 const waveform=S.downsampleWaveform(values,{durationSec:30});
 assert.equal(waveform.length,240);
 assert.equal(Math.max(...waveform),1);
 assert.equal(waveform.every(value=>value>=0&&value<=1),true);
 const capped=S.downsampleWaveform(values,{durationSec:300});
 assert.equal(capped.length,S.WAVEFORM_MAX_POINTS);
});

test('two-hour waveform downsampling does not spread 360000 RMS points into Math.max',()=>{
 const values=Array.from({length:360000},(_,index)=>index%97===0?0.9:0.01+(index%7)*0.001);
 assert.doesNotThrow(()=>S.downsampleWaveform(values,{durationSec:7200}));
 const waveform=S.downsampleWaveform(values,{durationSec:7200});
 assert.equal(waveform.length,S.WAVEFORM_MAX_POINTS);
 assert.equal(waveform.every(value=>value>=0&&value<=1),true);
});

test('large PCM merges, event frame bounds and waveform drawing avoid argument-stack expansion',()=>{
 const pcm=S.pcmRmsWindows(Buffer.alloc(360000*2),{sampleRate:1,windowMs:1});
 const merged=[];
 assert.doesNotThrow(()=>S.appendValues(merged,pcm));
 assert.equal(pcm.length,360000);
 assert.equal(merged.length,360000);

 const frame={timeSec:7200,text:'你击败了甲',classification:M.classifyBanner('你击败了甲')};
 const frames=Array(150000).fill(frame);
 const event=M.eventFromFrames(frames);
 assert.equal(event.startSec,7200);
 assert.equal(event.endSec,7200);
 assert.equal(event.frameCount,150000);

 const rounded=[];
 const context={
  fillStyle:'',scale(){},clearRect(){},beginPath(){},fill(){},
  roundRect(x,y,width,height,radius){rounded.push({x,y,width,height,radius});}
 };
 const canvas={clientWidth:4,clientHeight:40,width:0,height:0,getContext(){return context;}};
 assert.doesNotThrow(()=>P.drawWaveform(canvas,Array(360000).fill(0.5),[]));
 assert.equal(rounded.length,1);
});

function createServiceFixture({ directory, source, segment: inputSegment, enhanceEngine, rifeEngineService, files: extraFiles=[] }){
 const file={
  id:'source-1',path:source,url:`file:///${source.replace(/\\/g,'/')}`,fileName:path.basename(source),
  durationSec:8,width:640,height:360,fps:30,hasAudio:true,videoDurationSec:8,audioDurationSec:8,bytes:fs.statSync(source).size
 };
 const row=M.normalizeSegment({
  id:'clip-1',sourcePath:source,sourceFileName:path.basename(source),sourceDurationSec:8,
  width:640,height:360,fps:30,inSec:1,outSec:3,kind:'kill',selected:true,hasAudio:true,...inputSegment
 });
 return S.createHighlightCutService({
  app:null,
  dialog:{showOpenDialog:async()=>({canceled:true,filePaths:[]})},
  shell:{openPath:async()=>''},
  getMainWindow:()=>null,
  userDataDir:path.join(directory,'user-data'),
  ffmpegPath:FFMPEG_PATH,
  ocrDirectory:path.join(__dirname,'vendor','ocr'),
  tempRoot:path.join(directory,'work'),
  logger:{info(){},warn(){},error(){}},
  spawnProcess:require('node:child_process').spawn,
  enhanceEngine,
  rifeEngineService,
  sfxDirectory:path.join(__dirname,'media','sfx'),
  initialState:{files:[file,...extraFiles],segments:[row],outputDirectory:path.join(directory,'out')}
 });
}

test('default enhance settings keep the original export path and never start the RIFE engine',{timeout:120000},async()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'qingchang-highlight-default-export-'));
 const source=createAvSyncFixture(directory);
 let enhancedCalls=0;
 try{
  fs.mkdirSync(path.join(directory,'out'),{recursive:true});
  const service=createServiceFixture({
   directory,source,enhanceEngine:{exportMerged:async()=>{enhancedCalls+=1;},listBuiltinSfx:()=>[]}
  });
  const result=await service.exportHighlights({
   mode:'merged',rate:1,
   enhance:{frameMode:'original',ending:{enabled:false},bgm:{path:''}},
   segments:[M.normalizeSegment({
    id:'clip-1',sourcePath:source,sourceFileName:path.basename(source),sourceDurationSec:8,
    width:640,height:360,fps:30,inSec:1,outSec:3,kind:'kill',selected:true,hasAudio:true
   })]
  });
  assert.equal(enhancedCalls,0);
  assert.equal(result.lastExport.encoder===S.ENCODER_PRIMARY||result.lastExport.encoder===S.ENCODER_FALLBACK,true);
  assert.equal(fs.existsSync(result.lastExport.outputs[0]),true);
 }finally{
  fs.rmSync(directory,{recursive:true,force:true});
 }
});

test('non-default enhance settings pass the normalized full configuration to the enhancement export',async()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'qingchang-highlight-enhanced-branch-'));
 const source=path.join(directory,'source.mp4');
 fs.writeFileSync(source,Buffer.alloc(2048,1));
 fs.mkdirSync(path.join(directory,'out'),{recursive:true});
 const calls=[];
 try{
  const engine={
   exportMerged:async options=>{
    calls.push(options);
    fs.writeFileSync(options.output,Buffer.alloc(4096,2));
    return {
     encoder:'h264_mf',
     media:{hasVideo:true,bytes:4096,width:640,height:360,fps:60,durationMs:5020,videoDurationMs:5020,audioDurationMs:5020},
     totalDurationSec:5.02,targetFps:60,slowStartSec:2,slowFrameCount:181,frameCount:301,rifeVersion:'20250112'
    };
   },
   listBuiltinSfx:()=>[{id:'bass-drop'}]
  };
  const service=createServiceFixture({directory,source,enhanceEngine:engine});
  const segment=M.normalizeSegment({
   id:'clip-1',sourcePath:source,sourceFileName:'source.mp4',sourceDurationSec:8,
   width:640,height:360,fps:30,inSec:1,outSec:3,kind:'kill',selected:true,hasAudio:true
  });
  const result=await service.exportHighlights({
   mode:'merged',rate:1,segments:[segment],
   enhance:{
    frameMode:'platform60',
    ending:{enabled:true,anchorSec:2.65,style:'clean-dark',sfxId:'bass-drop'},
    bgm:{path:'D:\\music\\run.wav',startSec:3,bgmVolume:.4,gameVolume:.9,gunDucking:true,bassBoost:true}
   }
  });
  assert.equal(calls.length,1);
  assert.equal(calls[0].enhance.frameMode,'platform60');
  assert.equal(calls[0].enhance.ending.anchorSec,2.65);
  assert.equal(calls[0].enhance.bgm.bgmVolume,.4);
  assert.equal(calls[0].enhance.bgm.gameVolume,.9);
  assert.equal(result.lastExport.enhancement.rifeVersion,'20250112');
  assert.equal(result.lastExport.targetFps,60);
  assert.equal(result.lastExport.hardwareFallback,false);
  assert.equal(service.listBuiltinSfx()[0].id,'bass-drop');
 }finally{
  fs.rmSync(directory,{recursive:true,force:true});
 }
});

test('enhanced slice export remains isolated per selected clip and cancels an in-flight RIFE install on shutdown',async()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'qingchang-highlight-enhanced-slices-'));
 const sourceA=path.join(directory,'a.mp4');
 const sourceB=path.join(directory,'b.mp4');
 fs.writeFileSync(sourceA,Buffer.alloc(2048,1));
 fs.writeFileSync(sourceB,Buffer.alloc(2048,1));
 fs.mkdirSync(path.join(directory,'out'),{recursive:true});
 const calls=[];
 let canceled=0;
 try{
  const engine={
   exportMerged:async options=>{
    calls.push(options);
    fs.writeFileSync(options.output,Buffer.alloc(4096,2));
    return {
     encoder:'libopenh264',
     media:{hasVideo:true,bytes:4096,width:640,height:360,fps:60,durationMs:2000,videoDurationMs:2000,audioDurationMs:2000},
     totalDurationSec:2,targetFps:60,slowStartSec:1.5,slowFrameCount:0,frameCount:120,rifeVersion:'20250112'
    };
   },
   listBuiltinSfx:()=>[]
  };
  const service=createServiceFixture({
   directory,source:sourceA,enhanceEngine:engine,
   rifeEngineService:{cancelInstall:async()=>{canceled+=1;},verifyInstalled:async()=>({installed:true}),resolvePaths:()=>({})},
   files:[{
    id:'source-2',path:sourceB,url:`file:///${sourceB.replace(/\\/g,'/')}`,fileName:'b.mp4',
    durationSec:8,width:640,height:360,fps:30,hasAudio:true,videoDurationSec:8,audioDurationSec:8,bytes:fs.statSync(sourceB).size
   }]
  });
  const base={
   sourceDurationSec:8,width:640,height:360,fps:30,inSec:1,outSec:3,kind:'kill',selected:true,hasAudio:true
  };
  const results=await service.exportHighlights({
   mode:'slices',segments:[
    M.normalizeSegment({...base,id:'a',sourcePath:sourceA,sourceFileName:'a.mp4'}),
    M.normalizeSegment({...base,id:'b',sourcePath:sourceB,sourceFileName:'b.mp4'})
   ],
   enhance:{frameMode:'platform60',ending:{enabled:true,style:'clean-dark',sfxId:'bass-drop'}}
  });
  assert.equal(calls.length,2);
  assert.equal(calls[0].enhance.ending.enabled,false);
  assert.equal(calls[1].enhance.ending.enabled,true);
  assert.equal(results.lastExport.segmentCount,2);
  assert.equal(results.lastExport.hardwareFallback,true);
  await service.shutdown();
  assert.equal(canceled,1);
 }finally{
  fs.rmSync(directory,{recursive:true,force:true});
 }
});

test('scan extracts each source banner mosaic exactly once before OCR',async()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'qingchang-highlight-scan-'));
 const first=path.join(directory,'first.mp4');
 const second=path.join(directory,'second.mp4');
 fs.writeFileSync(first,'video');
 fs.writeFileSync(second,'video');
 const commands={audio:0,mosaic:0};
 let childPid=61000;
 const fakeSpawn=(_executable,args)=>{
  const child=new EventEmitter();
  child.pid=childPid++;
  child.stdout=new PassThrough();
  child.stderr=new PassThrough();
  const isAudio=args.at(-1)==='pipe:1';
  if(isAudio)commands.audio++;
  else commands.mosaic++;
  setImmediate(()=>{
   if(isAudio)child.stdout.end(Buffer.alloc(640));
   else{
    const output=String(args.at(-1)).replace('%06d','000001');
    fs.writeFileSync(output,'fake-png');
    child.stdout.end();
   }
   child.stderr.end();
   child.emit('close',0);
  });
  return child;
 };
 try{
  const service=S.createHighlightCutService({
   userDataDir:path.join(directory,'user-data'),
   tempRoot:path.join(directory,'temp'),
   ffmpegPath:path.join(directory,'ffmpeg.exe'),
   ocrDirectory:path.join(directory,'ocr'),
   spawnProcess:fakeSpawn,
   probeMedia:file=>({
    hasVideo:true,durationMs:30000,width:1920,height:1080,fps:30,
    hasAudio:false,videoDurationMs:30000,audioDurationMs:0,bytes:fs.statSync(file).size
   }),
   createRecognizer:()=>({
    async recognize(){return {lines:[]};},
    cleanup(){}
   })
  });
  const result=await service.scan([first,second]);
  assert.equal(result.phase,'ready');
  assert.equal(commands.audio,2);
  assert.equal(commands.mosaic,2);
  assert.equal(result.files.length,2);
 }finally{
  fs.rmSync(directory,{recursive:true,force:true});
 }
});

test('failed or empty D3D11 scans discard leftover mosaics before CPU retry',async t=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'qingchang-highlight-decode-'));
 t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 const sources=['partial.mp4','empty.mp4','hardware.mp4'].map(file=>path.join(directory,file));
 for(const file of sources)fs.writeFileSync(file,'fixture');
 const attempts=[],seen=[],progress=[];
 const service=S.createHighlightCutService({
  userDataDir:directory,ffmpegPath:'ffmpeg',ocrDirectory:directory,platform:'win32',
  probeMedia:()=>({hasVideo:true,hasAudio:false,durationMs:120000,width:1920,height:1080,fps:30}),
  onUpdate:status=>progress.push(status.progress.message),
  createRecognizer:({padding,argumentFactory})=>{
   assert.equal(padding,24);
   assert.equal(argumentFactory('test.png')[argumentFactory('test.png').indexOf('--padding')+1],'24');
   return {async recognize(buffer,size){assert.deepEqual(size,{width:S.bannerLayout(120).tileWidth*2,height:S.bannerLayout(120).tileHeight*10});seen.push(buffer.toString());return {lines:[]};},cleanup(){}};
  },
  spawnProcess:(_exe,args)=>{
   const child=new EventEmitter();
   child.stdout=new PassThrough();
   child.stderr=new PassThrough();
   setImmediate(()=>{
    const out=args.at(-1),hw=args.includes('d3d11va'),name=path.basename(args[args.indexOf('-i')+1]);
    let code=0;
    if(out.includes('%06d')){
     attempts.push([name,hw]);
     const file=out.replace('%06d','000001');
     if(hw&&name==='partial.mp4'){fs.writeFileSync(file,'stale');code=1;}
     else if(!hw){assert.equal(fs.existsSync(file),false);fs.writeFileSync(file,'cpu');}
     else if(name==='hardware.mp4'){
      child.stderr.write('Reinit context to 1920x1088, pix_fmt: d3d11\n');
      fs.writeFileSync(file,'gpu');
     }
    }
    child.stdout.end();child.stderr.end();child.emit('close',code);
   });
   return child;
  }
 });
 const status=await service.scan(sources);
 assert.deepEqual(attempts,[['partial.mp4',true],['partial.mp4',false],['empty.mp4',true],['empty.mp4',false],['hardware.mp4',true]]);
 assert.deepEqual(status.files.map(f=>f.usedHwDecode),[false,false,true]);
 assert.deepEqual(seen.sort(),['cpu','cpu','gpu']);
 assert.ok(progress.includes('正在提取底部横幅 1/3'));
 assert.ok(progress.includes('正在用显卡加速扫描画面 3/3'));
});

test('silent scan and recovery use banner times, and clip 201 survives editing and export',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'qingchang-clip-queue-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const source=path.join(root,'整局.mp4');
 fs.writeFileSync(source,'fixture');
 const starts=[];
 const service=S.createHighlightCutService({
  userDataDir:root,tempRoot:root,ffmpegPath:'ffmpeg',ocrDirectory:root,
  probeMedia:()=>({hasVideo:true,hasAudio:false,durationMs:4200000,width:1920,height:1080,fps:30}),
  dialog:{showOpenDialog:async()=>({filePaths:[root]})},
  createRecognizer:()=>({
   async recognize(bytes){
    return {lines:[{text:bytes.toString()==='1'?'击败玩家甲':'协助击败玩家乙',x:0,y:S.bannerLayout(4200).tileHeight*2+5,height:20}]};
   },cleanup(){}
  }),
  spawnProcess:(_exe,args)=>{
   const child=new EventEmitter();
   child.stdout=new PassThrough();
   child.stderr=new PassThrough();
   setImmediate(()=>{
    const out=args.at(-1);
    if(out.includes('%06d')){
     fs.writeFileSync(out.replace('%06d','000001'),'1');
     fs.writeFileSync(out.replace('%06d','000002'),'2');
    }else if(out!=='pipe:1'){
     fs.writeFileSync(out,Buffer.alloc(1024));
     if(out.endsWith('.mp4')){
      const filter=args[args.indexOf('-filter_complex')+1];
      starts.push(Number(filter.match(/\[0:v:0\]trim=start=([\d.]+)/)[1]));
     }
    }
    child.stdout.end();child.stderr.end();child.emit('close',0);
   });
   return child;
  }
 });
 const scanned=await service.scan([source]);
 assert.equal(scanned.segments.length,1);
 assert.equal(scanned.segments[0].inSec,1.5);
 assert.equal(scanned.segments[0].fireDetected,false);
 const {segment:restored}=await service.restoreExcluded(scanned.excluded[0].id);
 assert.equal(restored.inSec,21.5);
 assert.equal(restored.fireDetected,false);
 const clips=Array.from({length:201},(_,index)=>({
  ...restored,id:`clip-${index+1}`,inSec:index,outSec:index+1,selected:index===200
 }));
 const edited=service.updateSegments(clips);
 assert.deepEqual(edited.segments.map(clip=>clip.id),clips.map(clip=>clip.id));
 await service.chooseOutputDirectory();
 await assert.rejects(service.exportHighlights({segments:clips.map(clip=>({...clip,selected:true}))}),/最多合并 200 段/);
 const exported=await service.exportHighlights({mode:'slices'});
 assert.deepEqual(starts,[200]);
 assert.equal(exported.lastExport.segmentCount,1);
 assert.equal(exported.segments.length,201);
});

test('OCR boxes map from ten-row mosaics back to half-second source times',()=>{
 const source={path:'D:\\a.mp4',fileName:'a.mp4',durationSec:20};
 const rows=[{index:2,result:{lines:[
  {text:'你',y:125,height:18,x:1},
  {text:'击倒宁欣欣',y:145,height:18,x:1},
  {text:'远距离30米',y:165,height:18,x:1},
  {text:'你击败了甲',y:610,height:18,x:1}
 ]}}];
 const samples=S.samplesFromRecognitions(rows,source);
 assert.equal(samples.length,2);
 assert.equal(samples[0].timeSec,10.5);
 assert.match(samples[0].text,/你击倒宁欣欣远距离30米/);
 assert.equal(samples[1].timeSec,12.5);
});

test('two-column OCR grid uses column and row in FFmpeg reading order and skips padded tail slots',()=>{
 const layout=S.bannerLayout(90);
 const source={path:'D:\\long.mp4',fileName:'long.mp4',durationSec:91.8};
 const line=(text,col,row)=>({text,x:col*layout.tileWidth+4,y:row*layout.tileHeight+4,width:28,height:14});
 const rows=[{index:1,result:{lines:[line('row 1 right',1,1),line('row 0 left',0,0),line('row 0 right',1,0),line('outside',2,0)]}},
  {index:4,result:{lines:[line('last frame',1,5),line('blank tail',0,6)]}}];
 const samples=S.samplesFromRecognitions(rows,source,layout).sort((a,b)=>a.timeSec-b.timeSec);
 assert.deepEqual(samples.map(s=>s.timeSec),[20,21,23,91]);
});

test('IPC handlers are present and each verifies the trusted sender',()=>{
 const main=fs.readFileSync(path.join(__dirname,'main.js'),'utf8');
 for(const channel of [
  'qingchang:highlight-cut-status',
  'qingchang:highlight-cut-choose-files',
  'qingchang:highlight-cut-scan',
  'qingchang:highlight-cut-scan-recording',
  'qingchang:highlight-cut-cancel',
  'qingchang:highlight-cut-restore',
  'qingchang:highlight-cut-sync',
  'qingchang:highlight-cut-choose-output',
  'qingchang:highlight-cut-export',
  'qingchang:highlight-cut-open-output',
  'qingchang:highlight-rife-status',
  'qingchang:highlight-rife-install',
  'qingchang:highlight-rife-cancel',
  'qingchang:highlight-sfx-list',
  'qingchang:highlight-choose-audio'
 ]){
  const escaped=channel.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  assert.match(main,new RegExp(`ipcMain\\.handle\\('${escaped}'[\\s\\S]{0,220}?senderOk\\(event\\)`),channel);
 }
 const preload=fs.readFileSync(path.join(__dirname,'preload.js'),'utf8');
 for(const method of ['highlightRifeStatus','installHighlightRife','cancelHighlightRife','listHighlightSfx','chooseHighlightAudio','onHighlightRifeUpdate']){
  assert.match(preload,new RegExp(method),method);
 }
});
