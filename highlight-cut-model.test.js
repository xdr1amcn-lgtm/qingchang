const test=require('node:test');
const assert=require('node:assert/strict');
const M=require('./highlight-cut-model');

test('banner rules prioritize squad wipe and retain fallback actions',()=>{
  assert.deepEqual(
    ['你灭队了','你击败了甲','你击倒乙'].map(text=>M.classifyBanner(text).kind),
    ['squad_wipe','kill','knock']
  );
  assert.equal(M.classifyBanner('你灭队了 助攻').excludedReason,'');
});

test('one-second sampling tolerates one unreadable frame in an otherwise continuous event',()=>{
  const samples=[
    {timeSec:22,sourcePath:'long.mp4',text:'击倒玩家甲'},
    {timeSec:24,sourcePath:'long.mp4',text:'击败玩家乙 灭队'},
    {timeSec:27,sourcePath:'long.mp4',text:'击败玩家丙'}
  ];
  const compact=M.eventsFromSamples(samples,{sampleFps:1});
  assert.deepEqual(compact.map(e=>[e.kind,e.startSec]),[['squad_wipe',22],['kill',27]]);
  assert.equal(M.eventsFromSamples(samples,{sampleFps:2}).length,3);
});

test('one-second sampling keeps half a second of tail video without rewriting the event time',()=>{
  const event={kind:'squad_wipe',startSec:19,endSec:19};
  const options={durationSec:90,sourcePath:'long.mp4',fireSec:15.7};
  const dense=M.makeSegment(event,options);
  const sparse=M.makeSegment(event,{...options,sampleFps:1});
  const next=M.makeSegment({kind:'knock',startSec:27,endSec:29},{...options,fireSec:26.3});
  assert.equal(sparse.eventSec,dense.eventSec);
  assert.equal(sparse.outSec,21);
  assert.equal(M.mergeSegments([dense,next]).length,2);
  assert.equal(M.mergeSegments([sparse,next]).length,1);
});

test('assist variants cross-frame vote excludes the whole continuous banner',()=>{
  const samples=[
    {timeSec:2,sourcePath:'a.mp4',sourceFileName:'a.mp4',sourceDurationSec:30,text:'你办助击败了甲'},
    {timeSec:2.5,sourcePath:'a.mp4',sourceFileName:'a.mp4',sourceDurationSec:30,text:'你击败了甲'}
  ];
  const events=M.eventsFromSamples(samples,{durationSec:30});
  assert.equal(events.length,1);
  assert.equal(events[0].included,false);
  assert.equal(events[0].excludedReason,'assist');
  assert.equal(events[0].frameCount,2);
});

test('a later squad-wipe banner starts a new event after an assist banner',()=>{
  const samples=[
   {timeSec:5.5,sourcePath:'a.mp4',sourceFileName:'a.mp4',sourceDurationSec:18,text:'协助击败敌人'},
   {timeSec:6.5,sourcePath:'a.mp4',sourceFileName:'a.mp4',sourceDurationSec:18,text:'你办助击败了甲'},
   {timeSec:7.5,sourcePath:'a.mp4',sourceFileName:'a.mp4',sourceDurationSec:18,text:'你击败乙灭队'}
  ];
  const events=M.eventsFromSamples(samples,{durationSec:18});
  assert.equal(events.length,2);
  assert.equal(events[0].excludedReason,'assist');
  assert.equal(events[1].included,true);
  assert.equal(events[1].kind,'squad_wipe');
});

test('far player kills remain while AI troops and nameless distance banners are removed',()=>{
  assert.equal(M.classifyBanner('你击倒宁欣欣 远距离30米').included,true);
  assert.equal(M.classifyBanner('你击败Player_123 远距离30米').included,true);
  assert.equal(M.classifyBanner('你击败远距离45米').excludedReason,'ai');
  assert.equal(M.classifyBanner('你击败阿萨拉士兵 远距离30米').excludedReason,'ai');
  assert.equal(M.classifyBanner('你击倒盾兵').excludedReason,'ai');
});

test('settlement pages and unrelated banners are excluded',()=>{
  assert.equal(M.classifyBanner('击败干员 3 战损比 2.1').excludedReason,'settlement');
  assert.equal(M.classifyBanner('行动总结 带出价值 120万').excludedReason,'settlement');
  assert.equal(M.classifyBanner('普通聊天内容').kind,'none');
});

test('events create pre-roll and post-roll windows, then merge a kill chain',()=>{
  const events=[
    {id:'e1',sourcePath:'a.mp4',sourceFileName:'a.mp4',sourceDurationSec:60,width:1920,height:1080,fps:60,kind:'knock',endSec:10,text:'击倒甲'},
    {id:'e2',sourcePath:'a.mp4',sourceFileName:'a.mp4',sourceDurationSec:60,width:1920,height:1080,fps:60,kind:'kill',endSec:13,text:'击败甲'}
  ];
  const first=M.makeSegment(events[0],{fireSec:8.2,durationSec:60,width:1920,height:1080,fps:60});
  const second=M.makeSegment(events[1],{fireSec:11,durationSec:60,width:1920,height:1080,fps:60});
  assert.equal(first.inSec,6.4);
  assert.equal(first.outSec,11.5);
  const merged=M.mergeSegments([first,second]);
  assert.equal(merged.length,1);
  assert.equal(merged[0].kind,'kill');
  assert.equal(merged[0].mergeCount,2);
  assert.equal(merged[0].outSec,14.5);
});

test('segment edits enforce bounds and minimum duration',()=>{
  const base=M.makeSegment({id:'e',kind:'kill',startSec:8,endSec:8.5,text:'击败甲',sourcePath:'a.mp4',sourceFileName:'a.mp4'},{fireSec:7,durationSec:20});
  assert.equal(base.inSec,5.2);
  assert.equal(M.updateSegment([base],base.id,{inSec:-1}).ok,false);
  assert.equal(M.updateSegment([base],base.id,{outSec:base.inSec+0.2}).ok,false);
  assert.equal(M.updateSegment([base],base.id,{outSec:99}).ok,false);
  assert.equal(M.validateSegment({...base,inSec:6,outSec:5}).ok,false);
  assert.equal(M.validateSegment({...base,inSec:9,outSec:9.2}).ok,false);
  const adjusted=M.updateSegment([base],base.id,{inSec:7.25,outSec:9.25});
  assert.equal(adjusted.ok,true);
  assert.equal(M.toggleSegment(adjusted.segments,base.id,false)[0].selected,false);
  assert.equal(M.removeSegment(adjusted.segments,base.id).length,0);
});

test('silent 70-minute footage falls back to the banner; zero is a real fire time',()=>{
  const banner={id:'late',kind:'kill',startSec:3600,endSec:3601};
  for(const fireSec of [null,undefined,'',NaN]){
    const clip=M.makeSegment(banner,{durationSec:4200,fireSec});
    assert.equal(clip.fireDetected,false);
    assert.equal(clip.inSec,3597.5);
    assert.equal(clip.outSec,3602.5);
  }
  const first=M.makeSegment({...banner,startSec:1,endSec:2},{durationSec:4200,fireSec:0});
  assert.equal(first.fireDetected,true);
  assert.equal(first.fireSec,0);
});

test('SRT output has UTF-8 BOM and follows merged or original times',()=>{
  const segment=M.normalizeSegment({id:'1',sourcePath:'a.mp4',sourceFileName:'a.mp4',sourceDurationSec:20,inSec:2,outSec:5.2,kind:'kill',label:'击败',selected:true,ocrText:'击败甲'});
  const merged=M.generateSrt([segment],{rate:1.1});
  assert.equal(merged.charCodeAt(0),0xfeff);
  assert.match(merged,/00:00:00,000 --> 00:00:02,909/);
  assert.match(M.generateSrt([segment],{originalTime:true}),/00:00:02,000 --> 00:00:05,200/);
  assert.equal(M.srtTimestamp(59.9996),'00:01:00,000');
});

test('slice names use a short source clock and merge preserves audio metadata',()=>{
  const segment=M.normalizeSegment({id:'1',sourcePath:'a.mp4',sourceFileName:'总裁1v3.mp4',sourceDurationSec:130,inSec:19,outSec:23,kind:'squad_wipe',hasAudio:false});
  assert.equal(M.sliceFileName(segment,0),'01_总裁1v3_灭队_00分19秒.mp4');
  const merged=M.mergeSegments([segment,{...segment,id:'2',inSec:23.5,outSec:28,kind:'kill'}]);
  assert.equal(merged.length,1);
  assert.equal(merged[0].hasAudio,false);
});

test('manual clips validate bounds, preserve insertion order and expose event time',()=>{
  const first=M.normalizeSegment({id:'1',sourcePath:'a.mp4',sourceFileName:'a.mp4',sourceDurationSec:20,inSec:1,outSec:3,kind:'kill'});
  const added=M.addManualClip([first],{
    id:'manual-1',sourcePath:'b.mp4',sourceFileName:'b.mp4',sourceDurationSec:12,
    width:1920,height:1080,fps:60,inSec:4,outSec:7,kind:'knock',insertAt:1,selected:true
  });
  assert.equal(added.ok,true);
  assert.deepEqual(added.segments.map(item=>item.id),['1','manual-1']);
  assert.equal(added.segment.outSec-added.segment.inSec,3);
  assert.equal(M.addManualClip([first],{sourcePath:'a.mp4',sourceFileName:'a.mp4',sourceDurationSec:20,inSec:3,outSec:2}).ok,false);
});

test('splitClipAt creates two valid in-place clips and leaves both sides at least half a second',()=>{
  const base=M.normalizeSegment({id:'clip',sourcePath:'a.mp4',sourceFileName:'a.mp4',sourceDurationSec:20,inSec:3,outSec:9,kind:'kill',eventSec:6});
  const split=M.splitClipAt([base],'clip',6,{leftId:'left',rightId:'right'});
  assert.equal(split.ok,true);
  assert.deepEqual(split.segments.map(item=>item.id),['left','right']);
  assert.equal(split.segments[0].outSec,6);
  assert.equal(split.segments[1].inSec,6);
  assert.equal(split.segments[0].outSec-split.segments[0].inSec>=0.5,true);
  assert.equal(split.segments[1].outSec-split.segments[1].inSec>=0.5,true);
  assert.equal(M.splitClipAt([base],'clip',8.8).ok,false);
  assert.equal(split.segments[0].eventSec,null);
  assert.equal(split.segments[1].eventSec,6);
});

test('reorderClips changes only clip order so export ordering follows the cut track',()=>{
  const rows=['a','b','c','d'].map((id,index)=>M.normalizeSegment({
   id,sourcePath:`${id}.mp4`,sourceFileName:`${id}.mp4`,sourceDurationSec:20,inSec:index*3,outSec:index*3+2,kind:'kill'
  }));
  const moved=M.reorderClips(rows,'d',1);
  assert.equal(moved.ok,true);
  assert.deepEqual(moved.segments.map(item=>item.id),['a','d','b','c']);
  assert.equal(M.reorderClips(rows,'missing',0).ok,false);
});

test('enhance settings normalize the three frame modes, ending and BGM defaults',()=>{
  assert.deepEqual(M.ENHANCE_FRAME_MODES.platform60,{
    id:'platform60',name:'平台顶配',
    description:'补到 60 帧，吃满抖音 / B 站高清高帧规格，清晰又丝滑',
    targetFps:60
  });
  const normalized=M.normalizeEnhance({
    frameMode:'high120',
    ending:{enabled:true,style:'black-glow',sfxId:'time-stop',anchorSec:12.3456},
    bgm:{path:'D:\\music\\run.wav',startSec:2,bgmVolume:.4,gameVolume:.9}
  });
  assert.equal(normalized.frameMode,'high120');
  assert.equal(normalized.ending.style,'black-glow');
  assert.equal(normalized.ending.sfxId,'time-stop');
  assert.equal(normalized.ending.anchorSec,12.346);
  assert.equal(normalized.bgm.path,'D:\\music\\run.wav');
  assert.equal(normalized.bgm.gunDucking,true);
  assert.equal(normalized.bgm.bassBoost,false);
  assert.equal(M.isDefaultEnhance(undefined),true);
  assert.equal(M.isDefaultEnhance({frameMode:'original'}),true);
  assert.equal(M.isDefaultEnhance({frameMode:'platform60'}),false);
});

test('enhance settings use safe defaults and reject unknown styles and sound IDs',()=>{
  const normalized=M.normalizeEnhance({
    frameMode:'unknown',
    ending:{enabled:true,style:'unknown',sfxId:'unknown'},
    bgm:{}
  });
  assert.equal(normalized.frameMode,'original');
  assert.equal(normalized.ending.style,'clean-dark');
  assert.equal(normalized.ending.sfxId,'bass-drop');
  assert.equal(normalized.bgm.bgmVolume,.35);
  assert.equal(normalized.bgm.gameVolume,.85);
  assert.equal(normalized.ending.anchorSec,null);
});
