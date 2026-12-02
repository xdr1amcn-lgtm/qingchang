const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const M=require('./highlight-cut-model');

globalThis.QingchangHighlightCutModel=M;
const P=require('./highlight-cut-page');

function segment(extra={}){
 return M.normalizeSegment({
  id:'clip-1',eventId:'event-1',sourcePath:'D:\\素材\\a.mp4',sourceFileName:'a.mp4',sourceDurationSec:30,
  width:1920,height:1080,fps:60,inSec:3,outSec:8,kind:'kill',selected:true,eventSec:4.5,
  thumbnailPath:'D:\\evidence\\1.jpg',thumbnailUrl:'file:///D:/evidence/1.jpg',
  bannerPath:'D:\\evidence\\1.png',bannerUrl:'file:///D:/evidence/1.png',ocrText:'你击败了宁欣欣',hasAudio:true,...extra
 });
}

function classList(initial=[]){
 const values=new Set(initial);
 return {
  toggle(name,on){if(on===undefined){if(values.has(name))values.delete(name);else values.add(name);}else if(on)values.add(name);else values.delete(name);},
  add(name){values.add(name);},
  remove(name){values.delete(name);},
  contains(name){return values.has(name);}
 };
}

test('ready state renders a three-zone NLE with full-frame thumbnails, real waveform and timeline handles',()=>{
 const first=segment();
 const second=segment({id:'clip-2',eventId:'event-2',inSec:18,outSec:23,kind:'squad_wipe',label:'灭队',eventSec:19,ocrText:'你灭队了'});
 const html=P.render({},{
  phase:'ready',
  progress:{percent:100,message:'识别出 2 段高光'},
  files:[{path:first.sourcePath,url:'file:///D:/a.mp4',fileName:'a.mp4',durationSec:30,waveform:[0,.2,.8,.1]}],
  segments:[first,second],
  excluded:[{id:'x1',sourceFileName:'a.mp4',startSec:12,kind:'assist',excludedReason:'assist',text:'你办助击败了甲'}],
  currentSegmentId:'clip-1',
  outputDirectory:'D:\\输出',exportMode:'srt',exportRate:1.1,includeSrt:true,
  timelineView:'source',timelineZoom:2,playheadSec:4.5,playMode:'clip'
 });
 assert.doesNotMatch(html,/class="recording-segment-switch/);
 assert.doesNotMatch(html,/data-subpage=/);
 assert.doesNotMatch(html,/class="highlight-nle-toolbar"/);
 assert.ok(html.indexOf('class="highlight-monitor-pane"')<html.indexOf('class="highlight-media-bin"'));
 assert.match(html,/class="highlight-media-bin"/);
 assert.match(html,/class="highlight-monitor-pane"/);
 assert.match(html,/class="highlight-monitor-stage"><video data-highlight-preview/);
  assert.match(html,/class="highlight-monitor-stage"><video data-highlight-preview[^>]*preload="auto"/);
 assert.match(html,/data-highlight-preview-meta>1920×1080 · 60 fps/);
 assert.match(html,/class="highlight-timeline"/);
 assert.match(html,/src="file:\/\/\/D:\/evidence\/1\.jpg" alt="a · 击败缩略图"/);
 assert.doesNotMatch(html,/触发时底部横幅截图/);
 assert.doesNotMatch(html,/class="highlight-card-media"[^>]*><img src="file:\/\/\/D:\/evidence\/1\.png"/);
 assert.match(html,/class="highlight-ocr-detail"/);
 assert.doesNotMatch(html,/class="highlight-monitor-badge"/);
 assert.match(html,/data-highlight-fullscreen title="全屏审片"/);
 assert.doesNotMatch(html,/data-act="highlight-step"/);
 assert.doesNotMatch(html,/data-act="highlight-copy"/);
 assert.equal((html.match(/＋ 新增片段/g)||[]).length,1);
 assert.match(html,/00:03\.0 \/ 00:30\.0/);
 assert.match(html,/设入点 <kbd>I<\/kbd>.*分割 <kbd>B<\/kbd>.*设出点 <kbd>O<\/kbd>/);
 assert.match(html,/data-waveform-ranges=/);
 assert.match(html,/data-trim="inSec" data-id="clip-1"/);
 assert.match(html,/data-trim="outSec" data-id="clip-1"/);
 assert.match(html,/data-highlight-playhead/);
 assert.match(html,/data-highlight-waveform/);
 assert.match(html,/data-act="highlight-timeline-view" data-view="output"/);
 assert.match(html,/已排除 \(1\)/);
 assert.match(html,/class="highlight-toolbar-summary"><b>2 段高光<\/b><span>·<\/span><time>00:10<\/time>/);
 assert.match(html,/data-act="highlight-choose-files">＋ 导入素材/);
 assert.match(html,/value="srt" selected>成片 \+ SRT/);
 assert.match(html,/class="highlight-export-dock"/);
 assert.match(html,/data-act="highlight-export"/);
});

test('empty state removes the redundant switcher and explains the three-step handoff without crowding the editor',()=>{
 const html=P.render({},{
  phase:'idle',progress:{percent:0,message:''},files:[],segments:[],excluded:[]
 });
 assert.doesNotMatch(html,/class="recording-segment-switch"/);
 assert.match(html,/class="highlight-flow-steps" aria-label="高光剪辑流程"/);
 assert.match(html,/拖入本地 MP4 或从对局录屏一键带入/);
 assert.match(html,/本机离线识别灭队\/击败\/击倒，自动跳过助攻与小兵/);
 assert.match(html,/在时间轴拖动微调，导出成片或切片包直接进剪映/);
 assert.doesNotMatch(html,/class="highlight-nle-toolbar"/);
});

test('output track uses selected clip order, global duration and draggable blocks',()=>{
 const first=segment();
 const second=segment({id:'clip-2',sourceFileName:'b.mp4',sourcePath:'D:\\素材\\b.mp4',inSec:2,outSec:5,kind:'squad_wipe'});
 const html=P.render({},{
  phase:'ready',files:[
   {path:first.sourcePath,url:'file:///D:/a.mp4',durationSec:30,waveform:[1,0]},
   {path:second.sourcePath,url:'file:///D:/b.mp4',durationSec:20,waveform:[0,1]}
  ],segments:[first,second],currentSegmentId:'clip-1',timelineView:'output',exportRate:1,playheadSec:3
 });
 assert.match(html,/class="highlight-output-clip is-kill is-active"[^>]*data-act="highlight-timeline-open" data-output-clip="clip-1"/);
 assert.match(html,/data-output-clip="clip-2"[^>]*draggable="true"/);
 assert.match(html,/2 段 · 00:08 · 1\.0x/);
 assert.match(html,/拖拽片段可调整最终导出顺序/);
});

test('excluded drawer is closed by default and can be rendered open without consuming editor space',()=>{
 const first=segment();
 const excluded=[{id:'x1',sourceFileName:'a.mp4',startSec:12,kind:'assist',excludedReason:'assist',text:'你办助击败了甲'}];
 const closed=P.render({}, {phase:'ready',files:[{path:first.sourcePath,url:'file:///D:/a.mp4',durationSec:30}],segments:[first],currentSegmentId:first.id,excluded});
 const open=P.render({}, {phase:'ready',files:[{path:first.sourcePath,url:'file:///D:/a.mp4',durationSec:30}],segments:[first],currentSegmentId:first.id,excluded,excludedOpen:true});
 assert.match(closed,/data-highlight-excluded-drawer aria-label="已自动排除" hidden/);
 assert.match(open,/data-highlight-excluded-drawer aria-label="已自动排除" >/);
 assert.match(open,/data-act="highlight-restore" data-id="x1"/);
});

test('progress updates mutate only existing progress nodes',()=>{
 const copy={textContent:'准备扫描'};
 const percent={textContent:'0%'};
 const parent={querySelector(selector){return selector==='[data-highlight-progress-copy]'?copy:selector==='[data-highlight-progress-percent]'?percent:null;}};
 const progress={value:0,parentElement:parent};
 const root={querySelectorAll(selector){return selector==='[data-highlight-progress-value]'?[progress]:[];}};
 assert.equal(P.patchProgress(root,{percent:47.6,message:'正在识别击杀横幅 12/30'}),true);
 assert.equal(progress.value,47.6);
 assert.equal(copy.textContent,'正在识别击杀横幅 12/30');
 assert.equal(percent.textContent,'48%');
});

test('micro adjustments patch card and timeline times without replacing the video element',()=>{
 const first=segment();
 const second=segment({id:'clip-2',eventId:'event-2',inSec:18,outSec:23,kind:'squad_wipe'});
 const cards=new Map([first,second].map(row=>{
  const card={
   classList:classList(row.id==='clip-1'?['is-active']:[]),selectors:new Map(),
   querySelector(selector){return this.selectors.get(selector)||null;}
  };
  card.selectors.set(`[data-highlight-selected="${row.id}"]`,{checked:row.selected!==false});
  card.selectors.set(`[data-highlight-card-time="${row.id}"]`,{textContent:''});
  return [row.id,card];
 }));
  const total={textContent:''},title={textContent:''},meta={textContent:''},clock={textContent:''},icon={textContent:'▶'};
 const video={dataset:{id:'clip-1',source:'file:///D:/a.mp4',in:'',out:''},src:'file:///D:/a.mp4',currentTime:2};
 const root={
  querySelector(selector){
   const cardMatch=selector.match(/^\[data-highlight-card="(.+)"\]$/);
   if(cardMatch)return cards.get(cardMatch[1])||null;
   if(selector==='.highlight-toolbar-summary b')return total;
   if(selector==='.highlight-toolbar-summary time')return clock;
   if(selector==='[data-highlight-preview-title]')return title;
    if(selector==='[data-highlight-preview-meta]')return meta;
   if(selector==='[data-highlight-preview]')return video;
   if(selector==='[data-highlight-play-icon]')return icon;
   return null;
  },
  querySelectorAll(){return [];}
 };
 const adjusted=M.updateSegment([first,second],'clip-1',{inSec:3.5,outSec:8.5});
 assert.equal(P.patchEditor(root,adjusted.segments,'clip-2',[{path:first.sourcePath,url:'file:///D:/a.mp4',durationSec:30}],{playheadSec:18,playing:false}),true);
 assert.equal(video,root.querySelector('[data-highlight-preview]'));
 assert.equal(video.dataset.id,'clip-2');
 assert.equal(video.dataset.in,'18');
 assert.equal(video.dataset.out,'23');
 assert.equal(cards.get('clip-1').selectors.get('[data-highlight-card-time="clip-1"]').textContent,'00:03.5–00:08.5');
 assert.equal(cards.get('clip-2').classList.contains('is-active'),true);
 assert.equal(cards.get('clip-1').classList.contains('is-active'),false);
 assert.equal(total.textContent,'2 段高光');
  assert.equal(meta.textContent,'1920×1080 · 60 fps');
});

test('preview seeks to the in point and pauses automatically at the out point',()=>{
 function element(extra={}){
  const listeners=new Map();
  return {
   dataset:{in:'3',out:'8'},currentTime:0,paused:false,
   addEventListener(name,fn){listeners.set(name,fn);},
   removeEventListener(name){listeners.delete(name);},
   emit(name){listeners.get(name)?.();},
   pause(){this.paused=true;},
   ...extra
  };
 }
 const video=element();
 const ended=[];
 const cleanup=P.mount({querySelector(selector){return selector==='[data-highlight-preview]'?video:null;}},{onPreviewEnd:value=>ended.push(value)});
 video.emit('loadedmetadata');
 assert.equal(video.currentTime,3);
 video.currentTime=8.1;video.emit('timeupdate');
 assert.equal(video.paused,true);
 assert.deepEqual(ended,[8]);
 cleanup();
});

test('fullscreen control requests native video fullscreen without rebuilding the player',()=>{
 const listeners=new Map();
 let fullscreenRequests=0;
 const video={requestFullscreen(){fullscreenRequests+=1;return Promise.resolve();}};
 const button={addEventListener(name,fn){listeners.set(`button:${name}`,fn);},removeEventListener(){}};
 const preview={addEventListener(name,fn){listeners.set(`video:${name}`,fn);},removeEventListener(){}};
 const root={
  querySelector(selector){
   if(selector==='[data-highlight-fullscreen]')return button;
   if(selector==='[data-highlight-preview]')return Object.assign(video,preview);
   return null;
  },
  classList:{add(){},remove(){}},
  querySelectorAll(){return [];},
  get ownerDocument(){return null;}
 };
 const cleanup=P.mount(root,{});
 listeners.get('button:click')?.({preventDefault(){},stopPropagation(){}});
 assert.equal(fullscreenRequests,1);
 cleanup();
});

test('seek-and-play waits for seeked and decoded media before starting playback',async()=>{
 const listeners=new Map();
 let plays=0;
 const video={
  dataset:{seekGeneration:'0'},currentTime:1,readyState:1,
  addEventListener(name,fn){listeners.set(name,fn);},
  removeEventListener(name){listeners.delete(name);},
  pause(){},
  async play(){plays+=1;}
 };
 const pending=P.seekAndPlayVideo(video,2.5,{timeoutMs:50});
 assert.equal(video.currentTime,2.5);
 assert.equal(plays,0);
 video.readyState=2;
 listeners.get('seeked')?.();
 assert.equal(await pending,true);
 assert.equal(plays,1);
});

test('export completion wording never exposes internal encoder code names',()=>{
 const source=fs.readFileSync(path.join(__dirname,'highlight-cut-page.js'),'utf8');
 assert.doesNotMatch(source,/h264_mf|libopenh264/);
 assert.match(source,/成片已导出/);
});

test('right bin exposes the clip and enhance views, all three quality modes and on-demand download',()=>{
 const row=segment();
 const base={
  phase:'ready',
  files:[{path:row.sourcePath,url:'file:///D:/a.mp4',fileName:'a.mp4',durationSec:30,waveform:[0,.8,.2]}],
  segments:[row],currentSegmentId:row.id,timelineView:'source',playheadSec:4,
  rightTab:'enhance',
  rifeStatus:{installed:false,recommendedMode:'platform60',progress:0},
  enhance:{frameMode:'platform60',ending:{enabled:false,anchorSec:null,style:'clean-dark',sfxId:'bass-drop'},bgm:{path:''}}
 };
 const html=P.render({},base);
 assert.match(html,/role="tab"[^>]*data-act="highlight-right-tab" data-tab="clips">片段/);
 assert.match(html,/data-act="highlight-right-tab" data-tab="enhance">成片优化/);
 for(const text of ['原片快出','平台顶配','高帧直出'])assert.match(html,new RegExp(text));
 assert.match(html,/补到 60 帧，吃满抖音 \/ B 站高清高帧规格，清晰又丝滑/);
 assert.match(html,/data-mode="platform60"[\s\S]{0,220}<i class="highlight-quality-recommended">推荐<\/i>/);
 assert.match(html,/class="highlight-quality-options" role="radiogroup"/);
 assert.equal((html.match(/class="highlight-quality-option(?:\s|")/g)||[]).length,3);
 assert.equal((html.match(/class="highlight-quality-description"/g)||[]).length,1);
 const original=P.render({},{...base,enhance:{...base.enhance,frameMode:'original'}});
 assert.match(original,/素材原来啥样就啥样，几秒导出/);
 const high120=P.render({},{...base,enhance:{...base.enhance,frameMode:'high120'}});
 assert.match(high120,/补到 120 帧直接输出，本地高刷屏看或进剪映二剪最爽/);
 assert.match(html,/首次使用流畅补帧/);
 assert.match(html,/一键下载/);
 assert.match(html,/data-highlight-ending-body hidden/);
 assert.match(html,/重低音冲击/);
 assert.match(html,/时间停止/);
 assert.match(html,/心跳低鸣/);
 assert.match(html,/无音效/);
 assert.match(html,/＋ 导入本地音效/);
 assert.match(html,/＋ 添加背景音乐（MP3 \/ WAV）/);
 const installed=P.render({},{
  ...base,
  rifeStatus:{installed:true,recommendedMode:'platform60',progress:100},
  enhance:{...base.enhance,ending:{enabled:true,anchorSec:7.65,style:'black-glow',sfxId:'custom',customSfxPath:'D:\\sfx\\hit.wav',customSfxName:'hit.wav',customSfxPreviewUrl:'file:///D:/sfx/hit.wav'}},
  sfxList:[{id:'bass-drop',name:'重低音冲击',previewUrl:'file:///sfx/bass.wav'}]
 });
 assert.doesNotMatch(installed,/首次使用流畅补帧/);
 assert.match(installed,/data-highlight-ending-body >/);
 assert.match(installed,/class="is-active" data-act="highlight-ending-style" data-style="black-glow"/);
 assert.match(installed,/hit\.wav/);
});

test('selected background music expands controls while the slow anchor marker only appears for the last selected clip',()=>{
 const first=segment();
 const second=segment({id:'clip-2',eventId:'event-2',inSec:18,outSec:23,kind:'squad_wipe',label:'灭队',eventSec:19});
 const base={
  phase:'ready',
  files:[{path:first.sourcePath,url:'file:///D:/a.mp4',fileName:'a.mp4',durationSec:30,waveform:[0,.8,.2]}],
  segments:[first,second],currentSegmentId:second.id,timelineView:'source',playheadSec:21.7,rightTab:'enhance',
  rifeStatus:{installed:true,recommendedMode:'platform60'},
  enhance:{
   frameMode:'platform60',
   ending:{enabled:true,anchorSec:21.7,style:'clean-dark',sfxId:'bass-drop'},
   bgm:{path:'D:\\music\\bgm.mp3',fileName:'bgm.mp3',durationSec:120,previewUrl:'file:///D:/music/bgm.mp3',startSec:22.5,bgmVolume:.35,gameVolume:.85,gunDucking:true,bassBoost:false}
  }
 };
 const html=P.render({},base);
 assert.match(html,/bgm\.mp3/);
 assert.match(html,/开始位置（挑副歌段）/);
 assert.match(html,/data-highlight-bgm-start/);
 assert.match(html,/data-highlight-game-volume/);
 assert.match(html,/data-highlight-bgm-volume/);
 assert.match(html,/枪声穿透/);
 assert.match(html,/大口径低音增强/);
 assert.match(html,/data-act="highlight-bgm-clear"/);
 assert.equal((html.match(/data-highlight-slow-anchor(?=\s)/g)||[]).length,1);
 assert.match(html,/data-highlight-slow-anchor data-id="clip-2"/);
 const css=fs.readFileSync(path.join(__dirname,'highlight-cut-page.css'),'utf8');
 assert.match(css,/\.highlight-quality-options\{display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
 assert.match(css,/\.highlight-slow-anchor\{[^}]*top:-18px/);
 const off=P.render({},{
  ...base,
  enhance:{...base.enhance,ending:{...base.enhance.ending,enabled:false}}
 });
 assert.doesNotMatch(off,/data-highlight-slow-anchor(?=\s)/);
 const output=P.render({},{
  ...base,timelineView:'output'
 });
 assert.doesNotMatch(output,/data-highlight-slow-anchor(?=\s)/);
});

test('enhance UI copy is jargon-free and removes translucent backdrop effects',()=>{
 const row=segment();
 const html=P.render({},{
  phase:'ready',
  files:[{path:row.sourcePath,url:'file:///D:/a.mp4',durationSec:30}],
  segments:[row],currentSegmentId:row.id,rightTab:'enhance',timelineView:'source',
  rifeStatus:{installed:false,recommendedMode:'high120'},sfxList:[],
  enhance:{frameMode:'high120',ending:{enabled:true,anchorSec:7.6,style:'black-glow',sfxId:'bass-drop'},bgm:{path:'D:\\music.mp3',fileName:'music.mp3',durationSec:90}}
 });
 const visible=html.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ');
 assert.doesNotMatch(visible,/RIFE|Vulkan|nv12|SHA-256|h264_mf|rgbashift|atempo|sidechain|srgb|GPU 硬件加速/i);
 const css=fs.readFileSync(path.join(__dirname,'highlight-cut-page.css'),'utf8');
 assert.doesNotMatch(css,/backdrop-filter/);
});

test('NLE action wiring keeps trim, split and reorder local and only queues after edit commit',()=>{
 const app=fs.readFileSync(path.join(__dirname,'app.js'),'utf8');
 assert.match(app,/onTrim:\(id,field,time\)=>applyHighlightTimelineTrim/);
 assert.match(app,/onMoveClip:\(id,delta,edit\)=>applyHighlightTimelineMove/);
 assert.match(app,/onReorder:reorderHighlightClip/);
 assert.match(app,/QingchangHighlightCutModel\.splitClipAt/);
 assert.match(app,/QingchangHighlightCutModel\.reorderClips/);
  assert.match(app,/onSlowAnchor:\(time,\{id=''\}=\{\}\)=>/);
  assert.match(app,/if\(act==='highlight-right-tab'\)/);
  assert.match(app,/if\(act==='highlight-frame-mode'\)/);
  assert.match(app,/if\(act==='highlight-rife-install'\)/);
  assert.match(app,/if\(act==='highlight-choose-sfx'\)/);
  assert.match(app,/if\(act==='highlight-choose-bgm'\)/);
  assert.match(app,/data-highlight-ending-enabled/);
  assert.match(app,/data-highlight-bgm-start/);
  assert.match(app,/api\.onHighlightRifeUpdate\?\.\(applyHighlightRifeProgress\)/);
  const exportStart=app.indexOf("if(act==='highlight-export')");
  const exportEnd=app.indexOf("if(act==='highlight-open-output')",exportStart);
  const exportBlock=app.slice(exportStart,exportEnd);
  assert.match(exportBlock,/const enhance=normalizedHighlightEnhance\(\)/);
  assert.match(exportBlock,/enhance,\s*mode:highlightCutUi\.exportMode/);
  assert.match(exportBlock,/请先完成补帧组件下载，或切回「原片快出」/);
 const nudgeStart=app.indexOf("if(act==='highlight-nudge')");
 const nudgeEnd=app.indexOf("if(act==='highlight-toggle-play')",nudgeStart);
 const nudge=app.slice(nudgeStart,nudgeEnd);
 assert.match(nudge,/patchHighlightCutDom\(\)/);
 assert.doesNotMatch(nudge,/render\(\)/);
});

test('all highlight IPC handlers verify senders and preload exposes every invoke',()=>{
 const main=fs.readFileSync(path.join(__dirname,'main.js'),'utf8');
 const preload=fs.readFileSync(path.join(__dirname,'preload.js'),'utf8');
 for(const channel of [
  'qingchang:highlight-cut-status','qingchang:highlight-cut-choose-files','qingchang:highlight-cut-scan',
  'qingchang:highlight-cut-scan-recording','qingchang:highlight-cut-cancel','qingchang:highlight-cut-restore',
  'qingchang:highlight-cut-sync','qingchang:highlight-cut-choose-output','qingchang:highlight-cut-export',
  'qingchang:highlight-cut-open-output'
 ]){
  const escaped=channel.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  assert.match(main,new RegExp(`ipcMain\\.handle\\('${escaped}'[\\s\\S]{0,220}?senderOk\\(event\\)`));
  assert.match(preload,new RegExp(escaped));
 }
});

test('editing CSS locks the workspace to one viewport with independent scroll regions',()=>{
 const css=fs.readFileSync(path.join(__dirname,'highlight-cut-page.css'),'utf8');
 assert.match(css,/\.q-content:has\(\.highlight-nle-body\)\{[^}]*height:calc\(100vh - 60px\)[^}]*max-width:none/);
 assert.match(css,/\.highlight-cut-page:has\(\.highlight-nle-body\)\{[^}]*max-width:none[^}]*grid-template-rows:minmax\(0,1fr\) 186px;gap:8px/);
 assert.match(css,/\.highlight-nle-body\{[^}]*grid-template-columns:minmax\(0,1fr\) clamp\(320px,28%,368px\);gap:10px/);
 assert.match(css,/\.highlight-media-bin\{[^}]*grid-template-rows:auto minmax\(0,1fr\) auto/);
 assert.match(css,/\.highlight-export-dock\{[^}]*border-top:1px solid #edf1f5[^}]*background:#fafbfd/);
 assert.match(css,/\.highlight-export-primary\{[^}]*width:100%;height:34px/);
 assert.match(css,/overflow-y:auto/);
 assert.match(css,/object-fit:contain/);
 assert.match(css,/\.highlight-monitor-pane\{[^}]*grid-template-rows:32px minmax\(0,1fr\) 42px/);
 assert.match(css,/\.highlight-monitor-stage\{[^}]*position:absolute;inset:0;display:flex[^}]*padding:8px 12px/);
 assert.match(css,/\.highlight-monitor-stage video\{[^}]*max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain/);
 assert.match(css,/\.highlight-monitor-stage video:fullscreen\{[^}]*width:100%;height:100%;max-width:none;max-height:none/);
 assert.match(css,/highlight-trim-handle/);
 assert.match(css,/highlight-excluded-drawer/);
 assert.match(css,/\.highlight-monitor-pane\{[^}]*background:#fff/);
 assert.match(css,/\.highlight-monitor-canvas\{[^}]*background:#eef2f7/);
 assert.doesNotMatch(css,/\.highlight-monitor-canvas\{[^}]*background:#0b0e14/);
 assert.match(css,/\.highlight-transport\{[^}]*height:42px[^}]*background:#fafbfd/);
 assert.match(css,/\.highlight-fullscreen\{[^}]*width:30px/);
 assert.match(css,/\.highlight-timeline\{[^}]*grid-template-rows:34px minmax\(0,1fr\)/);
 assert.match(css,/\.highlight-timeline-canvas\{[^}]*min-height:148px[^}]*background:#f6f8fb/);
 assert.match(css,/\.highlight-video-lane\{height:42px/);
 assert.match(css,/\.highlight-event-lane\{height:16px/);
 assert.match(css,/\.highlight-waveform-lane\{height:56px/);
 assert.match(css,/\.highlight-excluded-drawer\{[^}]*right:10px;top:44px/);
 assert.match(css,/background:rgba\(36,92,232,\.12\)/);
 assert.match(css,/\.highlight-trim-handle\{[^}]*width:8px/);
 assert.match(css,/@media\(max-width:980px\)\{[\s\S]*\.highlight-nle-body\{grid-template-columns:minmax\(0,1fr\)/);
 assert.doesNotMatch(css,/font-size:(?:8|9|10)px|font:(?:7|8|9|10)px/);
});

test('waveform drawing uses centered rounded bars and selected-region colors',()=>{
 const fills=[],rounded=[];
 const context={
  fillStyle:'',scale(){},clearRect(){},beginPath(){},
  roundRect(x,y,width,height,radius){rounded.push({x,y,width,height,radius});},
  fill(){fills.push(this.fillStyle);}
 };
 const canvas={clientWidth:20,clientHeight:40,width:0,height:0,getContext(){return context;}};
 assert.equal(P.drawWaveform(canvas,[1,1],[[0,.5]]),true);
 assert.deepEqual(fills,['#2C67E8','#CBD5E1']);
 assert.equal(rounded.length,2);
 assert.ok(rounded.every(bar=>Math.abs(bar.y+bar.height/2-20)<.001));
 assert.ok(rounded.every(bar=>bar.radius===bar.width/2));
});

test('tools search reaches the high-light page for both roles',()=>{
 const source=fs.readFileSync(path.join(__dirname,'tools-page.js'),'utf8');
 assert.match(source,/key:'highlight-cut',title:'高光剪辑'/);
 assert.match(source,/keywords:'高光 粗剪 剪辑 集锦 击杀/);
 assert.match(source,/page==='recording'&&recordingSubpage==='highlight'.*highlight-cut/);
 const context={window:{}};
 const vm=require('node:vm');
 vm.runInNewContext(source,context,{filename:'tools-page.js'});
 for(const role of ['主播','打手']){
  const html=context.window.QingchangToolsPage.render(role,{search:'高光',category:'all'});
  assert.match(html,/高光剪辑/);
  assert.match(html,/data-tool="highlight-cut"/);
  const sidebar=context.window.QingchangToolsPage.sidebar(role,{key:'highlight-cut',page:'recording'});
  assert.match(sidebar,/data-tool="highlight-cut"/);
  assert.ok(sidebar.indexOf('data-tool="highlight-cut"')<sidebar.indexOf('data-nav="tools"'));
  assert.match(sidebar,/data-tool="highlight-cut"[^>]*aria-current="page"/);
 }
 const app=fs.readFileSync(path.join(__dirname,'app.js'),'utf8');
 const main=fs.readFileSync(path.join(__dirname,'main.js'),'utf8');
 const toolPages=fs.readFileSync(path.join(__dirname,'tool-pages.js'),'utf8');
 assert.match(app,/class="sidebar-nav-scroll"/);
 assert.equal((app.match(/page==='recording'&&recordingSubpage==='highlight'\?'':page/g)||[]).length,2);
 assert.match(app,/recordingPrimaryNav=nav==='recording'/);
 assert.match(app,/hideTaskbar=page==='recording'&&recordingPrimaryNav/);
 assert.match(toolPages,/hideTaskbar\?'':`<div class="tool-taskbar">/);
 assert.match(app,/const records=\[\.\.\.\(recordingStatus\?\.recordings/);
 assert.match(main,/recordingService\?\.status\?\.\(\)\.lastSaved/);
 const css=fs.readFileSync(path.join(__dirname,'workbench.css'),'utf8');
 assert.match(css,/\.qingchang-shell \.sidebar-nav-scroll\{flex:1;min-height:0;overflow-x:hidden;overflow-y:auto/);
 assert.match(css,/\.qingchang-shell \.nav-section\{margin-bottom:14px\}/);
 assert.match(css,/\.qingchang-shell \.nav-link\{height:35px;margin-bottom:1px\}/);
 assert.match(css,/scrollbar-color:#d8dee8 transparent/);
 assert.match(css,/::-webkit-scrollbar-track[^\{]*\{background:transparent\}/);
 assert.match(css,/::-webkit-scrollbar-button\{display:none/);
 assert.doesNotMatch(fs.readFileSync(path.join(__dirname,'recording-page.js'),'utf8'),/QingchangHighlightCutPage\?\.switcher/);
 const highlightPage=fs.readFileSync(path.join(__dirname,'highlight-cut-page.js'),'utf8');
 const highlightCss=fs.readFileSync(path.join(__dirname,'highlight-cut-page.css'),'utf8');
 assert.doesNotMatch(highlightPage,/recording-segment-switch|function switcher|switcher\('highlight'\)/);
 assert.doesNotMatch(highlightCss,/recording-segment-switch/);
});
