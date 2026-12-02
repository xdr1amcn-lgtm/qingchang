(function(root){
 const M=root.QingchangHighlightCutModel;
 const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
 const clamp=(value,min,max)=>Math.min(max,Math.max(min,Number(value)||0));
 const finite=(value,fallback=0)=>Number.isFinite(Number(value))?Number(value):fallback;
 const sourceName=value=>String(value||'录像').replace(/\.mp4$/i,'');
 function duration(value){
  const total=Math.max(0,Math.round(Number(value)||0));
  const hours=Math.floor(total/3600),minutes=Math.floor(total%3600/60),seconds=total%60;
  return hours?`${hours}:${String(minutes).padStart(2,'0')}:${String(seconds).padStart(2,'0')}`:`${String(minutes).padStart(2,'0')}:${String(seconds).padStart(2,'0')}`;
 }
 function timecode(value){
  const seconds=Math.max(0,finite(value));
  const hours=Math.floor(seconds/3600),minutes=Math.floor(seconds%3600/60),whole=Math.floor(seconds%60);
  const hundredths=Math.floor((seconds-Math.floor(seconds))*100);
  return `${String(hours).padStart(2,'0')}:${String(minutes).padStart(2,'0')}:${String(whole).padStart(2,'0')}.${String(hundredths).padStart(2,'0')}`;
 }
 function clipTimecode(value){
  const totalTenths=Math.max(0,Math.round(finite(value)*10));
  const hours=Math.floor(totalTenths/36000),minutes=Math.floor(totalTenths%36000/600),whole=Math.floor(totalTenths%600/10),fraction=totalTenths%10;
  const body=`${String(whole).padStart(2,'0')}${fraction?`.${fraction}`:''}`;
  return hours?`${hours}:${String(minutes).padStart(2,'0')}:${body}`:`${String(minutes).padStart(2,'0')}:${body}`;
 }
 function previewTimecode(value){
  const totalTenths=Math.max(0,Math.round(finite(value)*10));
  const hours=Math.floor(totalTenths/36000),minutes=Math.floor(totalTenths%36000/600),seconds=Math.floor(totalTenths%600/10),tenths=totalTenths%10;
  return `${hours?`${hours}:`:''}${String(minutes).padStart(2,'0')}:${String(seconds).padStart(2,'0')}.${tenths}`;
 }
 function secondsText(value){return `${Math.max(0,Number(value)||0).toFixed(1)} 秒`;}
 function typeClass(kind){return ({squad_wipe:'is-wipe',kill:'is-kill',knock:'is-knock'}[kind]||'is-kill');}
 function progressMarkup(progress={}){
  const percent=clamp(progress.percent,0,100);
  return `<div class="highlight-progress-copy"><div><b data-highlight-progress-copy>${esc(progress.message||'准备扫描')}</b><span data-highlight-progress-percent>${Math.round(percent)}%</span></div><progress data-highlight-progress-value max="100" value="${percent}" aria-label="高光扫描进度"></progress></div>`;
 }
 function excludedMarkup(excluded,{open=false}={}){
  if(!excluded.length)return '';
  return `<aside class="highlight-excluded-drawer" data-highlight-excluded-drawer aria-label="已自动排除" ${open?'':'hidden'}><header><div><b>已自动排除</b><span>${excluded.length} 处助攻、小兵或误报</span></div><button type="button" data-act="highlight-excluded-close" aria-label="关闭排除列表">×</button></header><div class="highlight-excluded-list">${excluded.map(item=>`<article><div><span class="highlight-excluded-reason">${esc(M.exclusionLabel(item.excludedReason))}</span><b>${esc(sourceName(item.sourceFileName))} · ${duration(item.startSec)}</b><p title="${esc(item.text||'')}">${esc(item.text||'未识别到文字')}</p></div><button class="btn sm" data-act="highlight-restore" data-id="${esc(item.id)}">恢复到分镜</button></article>`).join('')}</div></aside>`;
 }
 function fileCapsule(files){
  if(!files.length)return '<span class="highlight-file-capsule is-empty">等待素材</span>';
  const first=sourceName(files[0].fileName||files[0].path);
  return `<button type="button" class="highlight-file-capsule" data-act="highlight-choose-files" title="${esc(files.map(file=>file.fileName||file.path).join('、'))}"><span>${esc(first)}</span>${files.length>1?`<b>+${files.length-1}</b>`:''}</button>`;
 }
 function cardMarkup(segment,active,index,count){
  const title=`${sourceName(segment.sourceFileName)} · ${segment.label}`;
  const image=segment.thumbnailUrl||'';
  return `<article class="highlight-card${active?' is-active':''}${segment.selected===false?' is-unselected':''}" data-highlight-card="${esc(segment.id)}" data-act="highlight-select" role="button" tabindex="0" draggable="true" aria-label="查看 ${esc(title)} 片段">
   <div class="highlight-card-visual">
    ${image?`<img src="${esc(image)}" alt="${esc(title)}缩略图" draggable="false">`:`<div class="highlight-thumbnail-placeholder">画面缩略图未生成</div>`}
    <label class="highlight-card-check" title="加入成片"><input type="checkbox" data-highlight-selected="${esc(segment.id)}" ${segment.selected===false?'':'checked'} aria-label="加入成片"><span></span></label>
    <span class="highlight-type ${typeClass(segment.kind)}">${esc(segment.label)}</span>
    <span class="highlight-duration">${duration(segment.outSec-segment.inSec)}</span>
    <span class="highlight-drag-handle" title="拖动排序">⋮⋮</span>
   </div>
   <div class="highlight-card-copy">
    <div><b>${esc(title)}</b><details class="highlight-ocr-detail"><summary aria-label="查看横幅原文">i</summary><p>${esc(segment.ocrText||'横幅原文未识别')}</p></details></div>
    <span data-highlight-card-time="${esc(segment.id)}">${clipTimecode(segment.inSec)}–${clipTimecode(segment.outSec)}</span>
   </div>
   <div class="highlight-card-actions">
    <button type="button" data-act="highlight-move" data-id="${esc(segment.id)}" data-direction="up" title="上移" aria-label="上移" ${index===0?'disabled':''}>↑</button>
    <button type="button" data-act="highlight-move" data-id="${esc(segment.id)}" data-direction="down" title="下移" aria-label="下移" ${index>=count-1?'disabled':''}>↓</button>
    <button type="button" class="is-danger" data-act="highlight-remove" data-id="${esc(segment.id)}" title="移除片段" aria-label="移除片段">×</button>
   </div>
  </article>`;
 }
 function normalizedEnhance(view={}){
  const raw=view.enhance&&typeof view.enhance==='object'?view.enhance:{};
  const enhance=M.normalizeEnhance(raw);
  return {
   ...enhance,
   ending:{
    ...enhance.ending,
    customSfxName:String(raw.ending?.customSfxName||''),
    customSfxPreviewUrl:String(raw.ending?.customSfxPreviewUrl||'')
   },
   bgm:{
    ...enhance.bgm,
    fileName:String(raw.bgm?.fileName||''),
    durationSec:Math.max(0,finite(raw.bgm?.durationSec)),
    previewUrl:String(raw.bgm?.previewUrl||'')
   }
  };
 }
 function needsEnhanceRife(enhance){
  return !!enhance&&(enhance.frameMode!=='original'||enhance.ending?.enabled===true);
 }
 function selectedLast(segments){
  return M.selectedSegments(Array.isArray(segments)?segments:[]).at(-1)||null;
 }
 function defaultEndingAnchor(segment){
  if(!segment)return 0;
  return clamp(finite(segment.outSec)-.35,finite(segment.inSec),finite(segment.outSec));
 }
 function endingAnchorFor(enhance,segments){
  const last=selectedLast(segments);
  if(!last)return 0;
  return enhance.ending.anchorSec==null
   ?defaultEndingAnchor(last)
   :clamp(enhance.ending.anchorSec,last.inSec,Math.max(last.inSec,last.outSec-4/Math.max(1,finite(last.fps,30))));
 }
 function speakerButton({act,id='',previewKey='',url='',label='试听',playing=false,extra=''}){
  const key=previewKey||(id?`sfx:${id}`:'');
  return `<button type="button" class="highlight-speaker${playing?' is-playing':''}" data-act="${act}" ${id?`data-id="${esc(id)}"`:''} data-audio-preview="${esc(key)}" ${url?`data-preview-url="${esc(url)}"`:'disabled'} title="${esc(playing?'停止试听':label)}" aria-label="${esc(playing?'停止试听':label)}" ${extra}><span aria-hidden="true">${playing?'❚❚':'♪'}</span></button>`;
 }
 function enhancePanelMarkup(segments,view={}){
  const enhance=normalizedEnhance(view);
  const mode=M.ENHANCE_FRAME_MODES[enhance.frameMode]||M.ENHANCE_FRAME_MODES.original;
  const status=view.rifeStatus&&typeof view.rifeStatus==='object'?view.rifeStatus:{};
  const installed=status.installed===true;
  const installing=status.installing===true;
  const recommended=String(status.recommendedMode||'');
  const rifeProgress=clamp(status.progress,0,100);
  const showDownload=needsEnhanceRife(enhance)&&!installed;
  const activeKey=String(view.audioPreviewKey||'');
  const sfxCatalog=Array.isArray(view.sfxList)?view.sfxList:[];
  const customSelected=enhance.ending.sfxId==='custom';
  const last=selectedLast(segments);
  const anchor=endingAnchorFor(enhance,segments);
  const bgmSelected=Boolean(enhance.bgm.path);
  const sfxOptions=[
   {id:'bass-drop',name:'重低音冲击'},
   {id:'time-stop',name:'时间停止'},
   {id:'heartbeat',name:'心跳低鸣'},
   {id:'none',name:'无音效'}
  ];
  return `<div class="highlight-enhance-panel">
   <section class="highlight-enhance-section" aria-labelledby="highlight-quality-title">
    <div class="highlight-enhance-heading"><div><b id="highlight-quality-title">画质与流畅度</b><span>所有导出方式通用</span></div>${mode.targetFps?`<small>${mode.targetFps} fps</small>`:''}</div>
    <div class="highlight-quality-options" role="radiogroup" aria-label="画质与流畅度">
     ${Object.values(M.ENHANCE_FRAME_MODES).map(item=>`<button type="button" role="radio" aria-checked="${enhance.frameMode===item.id}" class="highlight-quality-option${enhance.frameMode===item.id?' is-active':''}" data-act="highlight-frame-mode" data-mode="${esc(item.id)}"><span><b>${esc(item.name)}</b></span>${recommended===item.id?'<i class="highlight-quality-recommended">推荐</i>':''}</button>`).join('')}
    </div>
    <p class="highlight-quality-description" data-highlight-quality-description>${esc(mode.description)}</p>
    ${showDownload?`<article class="highlight-rife-card${installing?' is-installing':''}" data-highlight-rife-download>
      <div class="highlight-rife-copy"><b>${installing?'正在准备流畅补帧':status.error?'补帧组件没有准备好':'首次使用流畅补帧'}</b><span data-highlight-rife-message>${esc(installing?(status.message||'正在下载补帧组件…'):status.error||'需下载约 15 MB 免费组件（仅需一次）')}</span>${installing?`<div class="highlight-rife-progress"><progress data-highlight-rife-progress max="100" value="${rifeProgress}"></progress><small data-highlight-rife-percent>${Math.round(rifeProgress)}%</small></div>`:''}</div>
      <div class="highlight-rife-actions">${installing?`<button type="button" class="btn sm" data-act="highlight-rife-cancel">取消</button>`:`<button type="button" class="btn sm primary" data-act="highlight-rife-install" data-highlight-rife-download-button>${status.error?'重试下载':'一键下载'}</button>`}</div>
     </article>`:''}
   </section>
   <section class="highlight-enhance-section" aria-labelledby="highlight-ending-title">
    <div class="highlight-enhance-toggle-row"><div><b id="highlight-ending-title">结尾切刀慢放</b><span>最后一个击杀后，用丝滑慢放收住镜头</span></div><label class="highlight-switch"><input type="checkbox" data-highlight-ending-enabled ${enhance.ending.enabled?'checked':''}><span class="highlight-switch-track" aria-hidden="true"></span><span class="highlight-switch-text">${enhance.ending.enabled?'开启':'关闭'}</span></label></div>
    <div class="highlight-collapse${enhance.ending.enabled?' is-open':''}" data-highlight-ending-body ${enhance.ending.enabled?'':'hidden'}>
     <div class="highlight-enhance-row"><div class="highlight-enhance-field-copy"><b>慢放起点</b><span data-highlight-slow-anchor-time>${timecode(anchor)}</span></div><button type="button" class="highlight-inline-action" data-act="highlight-use-current-anchor">用当前画面作起点</button></div>
     <div class="highlight-enhance-field"><b>结尾风格</b><div class="highlight-choice-switch" role="radiogroup" aria-label="结尾风格"><button type="button" class="${enhance.ending.style==='clean-dark'?'is-active':''}" data-act="highlight-ending-style" data-style="clean-dark">纯净暗收</button><button type="button" class="${enhance.ending.style==='black-glow'?'is-active':''}" data-act="highlight-ending-style" data-style="black-glow">微黑柔光</button></div></div>
     <div class="highlight-enhance-field"><b>切入音效</b><div class="highlight-sfx-grid" role="radiogroup" aria-label="切入音效">${sfxOptions.map(item=>{
      const sfx=sfxCatalog.find(entry=>entry.id===item.id)||null;
      return `<div class="highlight-sfx-option${enhance.ending.sfxId===item.id?' is-active':''}"><button type="button" role="radio" aria-checked="${enhance.ending.sfxId===item.id}" data-act="highlight-ending-sfx" data-id="${item.id}">${item.name}</button>${item.id==='none'?'':speakerButton({act:'highlight-sfx-preview',id:item.id,url:sfx?.previewUrl||'',label:`试听${item.name}`,playing:activeKey===`sfx:${item.id}`})}</div>`;
     }).join('')}</div>
      ${customSelected?`<div class="highlight-custom-audio"><span title="${esc(enhance.ending.customSfxName||'自定义音效')}">${esc(enhance.ending.customSfxName||'自定义音效')}</span>${speakerButton({act:'highlight-custom-sfx-preview',previewKey:'custom-sfx',url:enhance.ending.customSfxPreviewUrl,label:'试听自定义音效',playing:activeKey==='custom-sfx'})}<button type="button" data-act="highlight-custom-sfx-clear" aria-label="清除自定义音效">×</button></div>`:''}
      <button type="button" class="highlight-add-audio" data-act="highlight-choose-sfx">＋ 导入本地音效</button>
     </div>
    </div>
   </section>
   <section class="highlight-enhance-section" aria-labelledby="highlight-bgm-title">
    <div class="highlight-enhance-heading"><div><b id="highlight-bgm-title">背景音乐</b><span>按需添加，不添加也能导出</span></div></div>
    ${bgmSelected?`<div class="highlight-bgm-card">
      <div class="highlight-bgm-file"><span title="${esc(enhance.bgm.fileName||enhance.bgm.path)}">${esc(enhance.bgm.fileName||'已选背景音乐')}</span><div>${speakerButton({act:'highlight-bgm-preview',previewKey:'bgm',url:enhance.bgm.previewUrl,label:'试听背景音乐',playing:activeKey==='bgm'})}<button type="button" data-act="highlight-bgm-clear" aria-label="清除背景音乐">×</button></div></div>
      <label class="highlight-enhance-slider"><span><b>开始位置（挑副歌段）</b><time data-highlight-bgm-start-time>${timecode(enhance.bgm.startSec)}</time></span><input type="range" min="0" max="${Math.max(.1,finite(enhance.bgm.durationSec,.1))}" step="0.1" value="${clamp(enhance.bgm.startSec,0,Math.max(0,enhance.bgm.durationSec))}" data-highlight-bgm-start aria-label="背景音乐开始位置"></label>
      <label class="highlight-enhance-slider"><span><b>游戏原声</b><output data-highlight-game-volume>${Math.round(enhance.bgm.gameVolume*100)}%</output></span><input type="range" min="0" max="100" step="1" value="${Math.round(enhance.bgm.gameVolume*100)}" data-highlight-game-volume aria-label="游戏原声音量"></label>
      <label class="highlight-enhance-slider"><span><b>背景音乐</b><output data-highlight-bgm-volume>${Math.round(enhance.bgm.bgmVolume*100)}%</output></span><input type="range" min="0" max="100" step="1" value="${Math.round(enhance.bgm.bgmVolume*100)}" data-highlight-bgm-volume aria-label="背景音乐音量"></label>
      <label class="highlight-check-row"><input type="checkbox" data-highlight-gun-ducking ${enhance.bgm.gunDucking?'checked':''}><span><b>枪声穿透</b><small>开枪时自动轻压背景音乐</small></span></label>
      <label class="highlight-check-row"><input type="checkbox" data-highlight-bass-boost ${enhance.bgm.bassBoost?'checked':''}><span><b>大口径低音增强</b><small>让重枪声更有冲击力</small></span></label>
     </div>`:`<button type="button" class="highlight-add-audio is-bgm" data-act="highlight-choose-bgm">＋ 添加背景音乐（MP3 / WAV）</button>`}
   </section>
  </div>`;
 }
  function mediaBinMarkup(segments,currentId,files=[],view={}){
   const selected=M.selectedSegments(segments);
   const total=M.totalSelectedDuration(segments,{rate:1});
   const excluded=Array.isArray(view.excluded)?view.excluded:[];
   const exportMode=view.exportMode==='slices'?'slices':view.exportMode==='srt'?'srt':'merged';
   const rightTab=view.rightTab==='enhance'?'enhance':'clips';
   const enhance=normalizedEnhance(view);
   const mode=M.ENHANCE_FRAME_MODES[enhance.frameMode]||M.ENHANCE_FRAME_MODES.original;
   const exportLabel=view.exportBusy?'正在导出…':`${exportMode==='slices'?'导出切片':'导出成片'} · ${mode.name}`;
   return `<aside class="highlight-media-bin" data-highlight-right-tab="${rightTab}" aria-label="片段素材箱">
    <header>
     <div class="highlight-bin-tabs" role="tablist" aria-label="右侧工作区"><button type="button" role="tab" aria-selected="${rightTab==='clips'}" class="${rightTab==='clips'?'is-active':''}" data-act="highlight-right-tab" data-tab="clips">片段</button><button type="button" role="tab" aria-selected="${rightTab==='enhance'}" class="${rightTab==='enhance'?'is-active':''}" data-act="highlight-right-tab" data-tab="enhance">成片优化</button></div>
     ${rightTab==='clips'?`<div class="highlight-bin-summary-row"><div class="highlight-toolbar-summary"><b>${selected.length} 段高光</b><span>·</span><time>${duration(total)}</time></div><button type="button" class="highlight-excluded-trigger" data-act="highlight-excluded-toggle" ${excluded.length?'':'disabled'} aria-expanded="${view.excludedOpen?'true':'false'}">已排除 (${excluded.length})</button></div>
     <div class="highlight-bin-import-row"><button type="button" class="highlight-import-small" data-act="highlight-choose-files">＋ 导入素材</button>${fileCapsule(files)}</div>`:''}
    </header>
    ${rightTab==='clips'?`<div class="highlight-card-list">${segments.map((segment,index)=>cardMarkup(segment,segment.id===currentId,index,segments.length)).join('')}</div>`:enhancePanelMarkup(segments,view)}
    <footer class="highlight-export-dock">
     <div class="highlight-export-options"><div class="highlight-rate-switch" role="group" aria-label="导出倍速"><button type="button" class="${Number(view.exportRate)===1.1?'':'is-active'}" data-act="highlight-rate" data-rate="1">1.0x</button><button type="button" class="${Number(view.exportRate)===1.1?'is-active':''}" data-act="highlight-rate" data-rate="1.1">1.1x</button></div><select data-highlight-mode aria-label="导出方式"><option value="merged" ${exportMode==='merged'?'selected':''}>合并成片</option><option value="slices" ${exportMode==='slices'?'selected':''}>独立切片包</option><option value="srt" ${exportMode==='srt'?'selected':''}>成片 + SRT</option></select><button type="button" class="highlight-output-folder${view.outputDirectory?' has-value':''}" data-act="highlight-choose-output" title="${esc(view.outputDirectory||'选择输出目录')}" aria-label="${esc(view.outputDirectory?'更换输出目录':'选择输出目录')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 7.5h6l2-2h9v13h-17z"/></svg></button></div>
     <button type="button" class="highlight-export-primary" data-act="highlight-export" ${view.exportBusy?'disabled':''}>${exportLabel}</button>
    </footer>
   </aside>`;
  }
  const previewRequests=new WeakMap();
  function invalidatePreview(video){
   const request=previewRequests.get(video);
   previewRequests.delete(video);
   request?.finish?.(false);
  }
  function pausePreview(video){
   if(!video)return;
   invalidatePreview(video);
   video.pause?.();
  }
  function isPreviewPending(video){
   return previewRequests.has(video);
  }
  function createAudioPreviewController({AudioCtor=globalThis.Audio,onChange=()=>{}}={}){
   let audio=null,timer=null,currentKey='';
   const notify=()=>{try{onChange(currentKey);}catch{}};
   const stop=()=>{
    clearTimeout(timer);timer=null;
    if(audio)try{audio.pause();}catch{}
    if(!currentKey)return false;
    currentKey='';notify();return true;
   };
   const play=(url,{startSec=0,maxSeconds=6,key=''}={})=>{
    if(!AudioCtor||!url)return false;
    if(currentKey===key&&audio&&audio.paused!==true){stop();return false;}
    stop();
    try{
     if(!audio)audio=new AudioCtor();
     audio.pause?.();
     audio.currentTime=Math.max(0,finite(startSec));
     audio.src=String(url);
     audio.volume=1;
     currentKey=String(key||'audio');
     notify();
     const started=audio.play?.();
     Promise.resolve(started).catch(()=>stop());
     timer=setTimeout(stop,Math.max(250,finite(maxSeconds,6)*1000));
     timer.unref?.();
     return true;
    }catch{
     stop();return false;
    }
   };
   return {
    play,
    stop,
    get currentKey(){return currentKey;},
    get instance(){return audio;}
   };
  }
  function waitForVideoReady(video,{timeoutMs=350,seekTo=null,request=null}={}){
   if(!video)return Promise.resolve(false);
   return new Promise(resolve=>{
    let settled=false;
    let timer;
    const finish=ready=>{
     if(settled)return;
     settled=true;
     clearTimeout(timer);
     video.removeEventListener?.('seeked',onReady);
     video.removeEventListener?.('loadeddata',onReady);
     video.removeEventListener?.('canplay',onReady);
     resolve(Boolean(ready));
    };
    const hasTarget=seekTo!=null&&Number.isFinite(Number(seekTo));
    const ready=()=>Number(video.readyState)>=2&&!video.seeking&&
     (!hasTarget||Math.abs(Number(video.currentTime)-Number(seekTo))<.05);
    const onReady=()=>{if(ready())finish(true);};
    if(request)request.finish=finish;
    video.addEventListener?.('seeked',onReady);
    video.addEventListener?.('loadeddata',onReady);
    video.addEventListener?.('canplay',onReady);
    timer=setTimeout(()=>finish(ready()),Math.max(0,finite(timeoutMs,350)));
    if(hasTarget){
     try{video.currentTime=Number(seekTo);}catch{finish(false);}
    }else if(ready()){
     queueMicrotask(()=>finish(true));
    }
   });
  }
  async function seekAndPlayVideo(video,time,{timeoutMs=350}={}){
   if(!video)return false;
   pausePreview(video);
   const request={finish:null};
   previewRequests.set(video,request);
   const current=()=>previewRequests.get(video)===request;
   const target=Math.max(0,finite(time,Number(video.currentTime)||0));
   try{
    const ready=(!video.seeking&&Math.abs(Number(video.currentTime)-target)<.001&&Number(video.readyState)>=2)
     ||await waitForVideoReady(video,{timeoutMs,seekTo:target,request});
    if(!current())return null;
    if(!ready)return false;
    await video.play?.();
    return current()?true:null;
   }catch{return current()?false:null;}
   finally{if(current())previewRequests.delete(video);}
  }
 function eventMarkers(segments,durationSec){
  const total=Math.max(.001,finite(durationSec));
  return segments.filter(segment=>Number.isFinite(segment.eventSec)).map(segment=>`<button type="button" class="highlight-event-pin ${typeClass(segment.kind)}" data-act="highlight-seek-event" data-id="${esc(segment.id)}" style="left:${clamp(segment.eventSec/total*100,0,100)}%" title="${esc(segment.label)} · ${timecode(segment.eventSec)}" aria-label="${esc(segment.label)} ${timecode(segment.eventSec)}"><span></span></button>`).join('');
 }
 function rulerMarkup(durationSec){
  const total=Math.max(0,finite(durationSec));
  const step=total>=300?30:total>=120?15:total>=45?5:2;
  const ticks=[];
  for(let time=0;time<=total;time+=step){
   ticks.push(`<span class="highlight-ruler-tick" style="left:${time/total*100}%"><i></i><b>${duration(time)}</b></span>`);
  }
  return `<div class="highlight-ruler" data-highlight-ruler data-duration="${total}" role="slider" tabindex="0" aria-label="原片播放头" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="0">${ticks.join('')}</div>`;
 }
 function sourceTimelineMarkup(segments,current,source,view){
  if(!current||!source)return '<div class="highlight-timeline-empty">当前片段缺少源视频，无法显示时间轴。</div>';
  const durationSec=Math.max(.5,finite(source.durationSec,current.sourceDurationSec));
  const sourceSegments=segments.filter(segment=>segment.sourcePath===current.sourcePath);
  const enhance=normalizedEnhance(view);
  const lastSelected=selectedLast(segments);
  const anchor=endingAnchorFor(enhance,segments);
  return `<div class="highlight-timeline-canvas" data-highlight-timeline-canvas style="--timeline-zoom:${clamp(view.timelineZoom||1,1,8)}">
   ${rulerMarkup(durationSec)}
   <div class="highlight-video-lane" data-highlight-video-lane>
    <span class="highlight-lane-label">原片</span>
    <div class="highlight-video-substrate"></div>
    ${sourceSegments.map(segment=>{
     const pin=enhance.ending.enabled&&lastSelected?.id===segment.id
      ?`<button type="button" class="highlight-slow-anchor" data-highlight-slow-anchor data-id="${esc(segment.id)}" style="--slow-anchor-ratio:${clamp((anchor-segment.inSec)/Math.max(.001,segment.outSec-segment.inSec),0,1)}" title="拖动对准抽刀那一帧" aria-label="慢放起点 ${timecode(anchor)}"><span></span><b>慢放</b></button>`
      :'';
     return `<div class="highlight-timeline-clip ${typeClass(segment.kind)}${segment.id===current.id?' is-active':''}${segment.selected===false?' is-unselected':''}" data-timeline-clip="${esc(segment.id)}" data-highlight-card="${esc(segment.id)}" data-act="highlight-select" data-start="${segment.inSec}" data-end="${segment.outSec}" style="left:${segment.inSec/durationSec*100}%;width:${(segment.outSec-segment.inSec)/durationSec*100}%"><button type="button" class="highlight-trim-handle is-in" data-trim="inSec" data-id="${esc(segment.id)}" aria-label="${esc(segment.label)}入点"></button><div class="highlight-timeline-clip-body" data-move-clip="${esc(segment.id)}"><b>${esc(segment.label)}</b><span>${clipTimecode(segment.inSec)}–${clipTimecode(segment.outSec)}</span></div><button type="button" class="highlight-trim-handle is-out" data-trim="outSec" data-id="${esc(segment.id)}" aria-label="${esc(segment.label)}出点"></button>${pin}</div>`;
    }).join('')}
   </div>
   <div class="highlight-event-lane"><span class="highlight-lane-label">事件</span><div>${eventMarkers(sourceSegments,durationSec)}</div></div>
   <div class="highlight-waveform-lane"><span class="highlight-lane-label">声音</span><canvas data-highlight-waveform data-waveform='${esc(JSON.stringify(source.waveform||[]))}' data-waveform-ranges='${esc(JSON.stringify(sourceSegments.filter(segment=>segment.selected!==false).map(segment=>[segment.inSec/durationSec,segment.outSec/durationSec])))}' aria-label="原片枪声波形"></canvas></div>
   <button type="button" class="highlight-playhead" data-highlight-playhead data-duration="${durationSec}" style="--playhead-ratio:${clamp(finite(view.playheadSec,current.inSec)/durationSec,0,1)}" aria-label="拖动播放头"><i></i></button>
  </div>`;
 }
 function outputTimelineMarkup(segments,current,view){
  const selected=segments.filter(segment=>segment.selected!==false);
  const rate=Number(view.exportRate)===1.1?1.1:1;
  if(!selected.length)return '<div class="highlight-timeline-empty">勾选片段后，成片总轨会显示最终顺序。</div>';
  let offset=0;
  const blocks=selected.map((segment,index)=>{
   const length=(segment.outSec-segment.inSec)/rate;
   const left=offset;
   offset+=length;
   return {segment,index,left,length};
  });
  const total=Math.max(.001,offset);
  const currentIndex=Math.max(0,selected.findIndex(segment=>segment.id===current?.id));
  const currentBlock=blocks.find(block=>block.segment.id===current?.id)||blocks[currentIndex];
  const local=current?.id===currentBlock?.segment.id
   ?clamp(((view.playheadSec||current.inSec)-current.inSec)/rate,0,currentBlock.length)
   :0;
  return `<div class="highlight-timeline-canvas is-output-track" data-highlight-timeline-canvas style="--timeline-zoom:${clamp(view.timelineZoom||1,1,8)}">
   ${rulerMarkup(total)}
   <div class="highlight-output-lane" data-highlight-output-lane><span class="highlight-lane-label">成片</span>${blocks.map(block=>`<div class="highlight-output-clip ${typeClass(block.segment.kind)}${block.segment.id===current?.id?' is-active':''}" data-act="highlight-timeline-open" data-output-clip="${esc(block.segment.id)}" data-id="${esc(block.segment.id)}" draggable="true" style="left:${block.left/total*100}%;width:${block.length/total*100}%"><b>${String(block.index+1).padStart(2,'0')}</b><span>${esc(block.segment.label)} · ${duration(block.length)}</span></div>`).join('')}</div>
   <div class="highlight-output-total"><span>${selected.length} 段 · ${duration(total)} · ${rate.toFixed(1)}x</span><small>拖拽片段可调整最终导出顺序</small></div>
   <button type="button" class="highlight-playhead is-output" data-highlight-total-playhead data-duration="${total}" style="--playhead-ratio:${currentBlock?clamp((currentBlock.left+local)/total,0,1):0}" aria-label="成片播放头"><i></i></button>
  </div>`;
 }
 function timelineMarkup(segments,current,files,view={}){
  const source=files.find(file=>file.path===current?.sourcePath);
  const isOutput=view.timelineView==='output';
  const total=M.totalSelectedDuration(segments,{rate:view.exportRate});
  return `<section class="highlight-timeline" aria-label="高光时间轴"><header class="highlight-timeline-toolbar"><div class="highlight-track-switch" role="tablist" aria-label="时间轴视图"><button type="button" class="${isOutput?'':'is-active'}" data-act="highlight-timeline-view" data-view="source">原片精剪轨</button><button type="button" class="${isOutput?'is-active':''}" data-act="highlight-timeline-view" data-view="output">成片总轨 <small>${duration(total)}</small></button></div><div class="highlight-timeline-actions"><button type="button" data-act="highlight-split" title="在播放头处分割（B）">✂ 分割</button><button type="button" data-act="highlight-add-manual">＋ 新增片段</button><label>缩放 <input type="range" min="1" max="8" step="1" value="${clamp(view.timelineZoom||1,1,8)}" data-highlight-zoom aria-label="时间轴缩放"></label></div></header><div class="highlight-timeline-viewport" data-highlight-timeline-viewport>${isOutput?outputTimelineMarkup(segments,current,view):sourceTimelineMarkup(segments,current,source,view)}</div></section>`;
 }
 function transportMarkup(current,view={}){
  const playMode=view.playMode==='sequence'?'sequence':'clip';
  return `<div class="highlight-transport"><div class="highlight-transport-main"><button type="button" class="highlight-transport-play" data-act="highlight-toggle-play" aria-label="播放"><span data-highlight-play-icon>▶</span></button><time data-highlight-timecode>${previewTimecode(current.inSec)} / ${previewTimecode(current.sourceDurationSec)}</time></div><div class="highlight-transport-edit"><button type="button" data-act="highlight-set-in" title="设为入点（I）"><span aria-hidden="true">⊢</span> 设入点 <kbd>I</kbd></button><button type="button" data-act="highlight-split" title="在播放头处分割（B）"><span aria-hidden="true">✂</span> 分割 <kbd>B</kbd></button><button type="button" data-act="highlight-set-out" title="设为出点（O）"><span aria-hidden="true">⊣</span> 设出点 <kbd>O</kbd></button></div><div class="highlight-transport-right"><div class="highlight-play-mode" role="group" aria-label="播放模式"><button type="button" class="${playMode==='clip'?'is-active':''}" data-act="highlight-preview-mode" data-mode="clip">单段</button><button type="button" class="${playMode==='sequence'?'is-active':''}" data-act="highlight-preview-mode" data-mode="sequence">成片</button></div><button type="button" class="highlight-fullscreen" data-highlight-fullscreen title="全屏审片" aria-label="全屏审片"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5"/></svg></button></div></div>`;
 }
 function flowMarkup(){
  return `<ol class="highlight-flow-steps" aria-label="高光剪辑流程"><li><span>1</span><b>拖入本地 MP4 或从对局录屏一键带入</b></li><li><span>2</span><b>本机离线识别灭队/击败/击倒，自动跳过助攻与小兵</b></li><li><span>3</span><b>在时间轴拖动微调，导出成片或切片包直接进剪映</b></li></ol>`;
 }
 function editorMarkup(segments,currentId,files=[],view={}){
  const current=segments.find(item=>item.id===currentId)||segments[0];
  if(!current)return '<section class="highlight-empty"><b>没有发现可保留的高光</b><p>可以打开“已排除”逐条核对，确定误删后再恢复。</p></section>';
  const excluded=Array.isArray(view.excluded)?view.excluded:[];
  const last=view.lastExport;
  return `<div class="highlight-nle-body">
   <section class="highlight-monitor-pane" aria-label="片段预览监视器">
    <header><div><b data-highlight-preview-title>${esc(sourceName(current.sourceFileName))} · ${esc(current.label)}</b><span data-highlight-preview-meta>${esc(current.width||0)}×${esc(current.height||0)} · ${Number(current.fps||0).toFixed(Number(current.fps)%1?2:0)} fps</span></div></header>
     <div class="highlight-monitor-canvas" data-highlight-monitor><div class="highlight-monitor-stage"><video data-highlight-preview data-id="${esc(current.id)}" data-source="${esc(files.find(file=>file.path===current.sourcePath)?.url||current.sourcePath)}" src="${esc(files.find(file=>file.path===current.sourcePath)?.url||current.sourcePath)}" data-in="${current.inSec}" data-out="${current.outSec}" preload="auto" playsinline></video></div></div>
    ${view.exportBusy?`<div class="highlight-export-float">${progressMarkup(view.progress)}</div>`:''}
     ${last?`<div class="highlight-export-result" data-highlight-export-result><span>${last.mode==='merged'?'成片已导出':`${last.segmentCount} 个切片已导出`}</span><button type="button" data-act="highlight-open-output">打开所在文件夹</button></div>`:''}
    ${transportMarkup(current,view)}
   </section>
   ${mediaBinMarkup(segments,current.id,files,{...view,excluded})}
  </div>
  ${timelineMarkup(segments,current,files,view)}
  ${excludedMarkup(excluded,{open:view.excludedOpen})}`;
 }
 function render(state={},view={}){
  const phase=view.phase||'idle';
  const segments=Array.isArray(view.segments)?view.segments:[];
  const files=Array.isArray(view.files)?view.files:[];
  const excluded=Array.isArray(view.excluded)?view.excluded:[];
  const scanning=phase==='scanning'||phase==='canceling';
  const exporting=phase==='exporting';
  const hasEditor=segments.length>0&&!scanning;
  const importState=scanning?`<section class="highlight-import is-scanning"><div class="highlight-scan-lock"><span></span><b>正在看懂这局</b><p>${esc(view.progress?.message||'提取音轨和底部横幅')}</p></div>${progressMarkup(view.progress)}<button class="btn" data-act="highlight-cancel">取消扫描</button></section>`:`<section class="highlight-import${view.dragging?' is-dragging':''}" data-highlight-dropzone><div class="highlight-import-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 15v5h16v-5"/></svg></div><div><b>把 MP4 拖到这里</b><p>支持轻场录像、显卡即时回放、OBS 和其他本地 MP4；一次可选多个文件。</p><small>${files.length?`已加载 ${files.length} 个文件 · ${esc(files.map(file=>file.fileName).join('、'))}`:'只在本机离线识别，不读取游戏进程。'}</small></div><button class="btn primary" data-act="highlight-choose-files">${segments.length?'重新选择录像':'选择本地 MP4'}</button><input type="file" accept="video/mp4,.mp4" multiple hidden data-highlight-file-input></section>`;
  return `<div class="highlight-cut-page" data-highlight-phase="${esc(phase)}" data-highlight-timeline-view="${esc(view.timelineView||'source')}">${view.error?`<div class="highlight-error" role="alert"><b>这次没有处理完</b><span>${esc(view.error)}</span></div>`:''}${Array.isArray(view.warnings)&&view.warnings.length?`<div class="highlight-warning" role="status">${view.warnings.map(item=>esc(item)).join('；')}</div>`:''}
   ${hasEditor?editorMarkup(segments,view.currentSegmentId,files,{...view,excluded}):`${importState}${!scanning?flowMarkup():''}${exporting?`<section class="highlight-export-progress"><div><b>正在导出高光</b><span>${Math.round(Number(view.progress?.percent)||0)}%</span></div>${progressMarkup(view.progress)}<button class="btn" data-act="highlight-cancel">取消导出</button></section>`:''}${excluded.length&&!segments.length?`<button type="button" class="highlight-excluded-empty-button" data-act="highlight-excluded-toggle">查看已自动排除（${excluded.length}）</button>${excludedMarkup(excluded,{open:view.excludedOpen})}`:''}<p class="highlight-footnote">识别画面底部击杀横幅；助攻、AI 兵种与结算页会自动排除。</p>`}
  </div>`;
 }
 function patchProgress(root,progress={}){
  if(!root)return false;
  const values=root.querySelectorAll?.('[data-highlight-progress-value]')||[];
  for(const progressNode of values){
   const percent=clamp(progress.percent,0,100);
   progressNode.value=percent;
   const copy=progressNode.parentElement?.querySelector?.('[data-highlight-progress-copy]');
   if(copy)copy.textContent=progress.message||'';
   const percentNode=progressNode.parentElement?.querySelector?.('[data-highlight-progress-percent]');
   if(percentNode)percentNode.textContent=`${Math.round(percent)}%`;
  }
  return values.length>0;
 }
 function sourceFor(files,path){return (Array.isArray(files)?files:[]).find(file=>file.path===path);}
 function patchTimelineOrder(root,segments){
  const lane=root.querySelector?.('[data-highlight-output-lane]');
  if(!lane)return false;
  const selected=(Array.isArray(segments)?segments:[]).filter(segment=>segment.selected!==false);
  for(const segment of selected){
   const node=[...(lane.querySelectorAll?.('[data-output-clip]')||[])].find(item=>item.dataset.id===segment.id);
   if(node)lane.appendChild(node);
  }
  return true;
 }
 function patchTimeline(root,segments,currentId,files,view={}){
  if(!root)return false;
  const current=(Array.isArray(segments)?segments:[]).find(item=>item.id===currentId)||segments[0];
  if(!current)return false;
  let changed=false;
  for(const segment of segments){
   const node=root.querySelector?.(`[data-timeline-clip="${segment.id}"]`);
   if(!node)continue;
   const durationSec=Math.max(.5,finite(sourceFor(files,segment.sourcePath)?.durationSec,segment.sourceDurationSec));
   node.dataset.start=String(segment.inSec);
   node.dataset.end=String(segment.outSec);
   node.style.left=`${segment.inSec/durationSec*100}%`;
   node.style.width=`${(segment.outSec-segment.inSec)/durationSec*100}%`;
   node.classList.toggle('is-active',segment.id===current.id);
   node.classList.toggle('is-unselected',segment.selected===false);
   const time=node.querySelector?.('.highlight-timeline-clip-body span');
   if(time)time.textContent=`${clipTimecode(segment.inSec)}–${clipTimecode(segment.outSec)}`;
   changed=true;
  }
  const source=sourceFor(files,current.sourcePath);
  const waveformCanvas=root.querySelector?.('[data-highlight-waveform]');
  if(source&&waveformCanvas){
   const durationSec=Math.max(.5,finite(source.durationSec,current.sourceDurationSec));
   const ranges=segments.filter(segment=>segment.sourcePath===current.sourcePath&&segment.selected!==false).map(segment=>[segment.inSec/durationSec,segment.outSec/durationSec]);
   waveformCanvas.dataset.waveformRanges=JSON.stringify(ranges);
   drawWaveform(waveformCanvas,source.waveform||[],ranges);
  }
  patchTimelineOrder(root,segments);
  const currentOut=root.querySelector?.('.highlight-output-clip.is-active');
  currentOut?.classList?.remove?.('is-active');
  const nextOut=[...(root.querySelectorAll?.('[data-output-clip]')||[])].find(node=>node.dataset.id===current.id);
  nextOut?.classList?.add?.('is-active');
  patchPlayback(root,current,{...view,playheadSec:view.playheadSec??current.inSec});
  patchEnhance(root,segments,view);
  return changed;
 }
 function patchEditor(root,segments,currentId='',files=[],view={}){
  if(!root)return false;
  const rows=(Array.isArray(segments)?segments:[]).map(M.normalizeSegment).filter(Boolean);
  const current=rows.find(item=>item.id===currentId)||rows[0];
  if(!current)return false;
  for(const segment of rows){
   const card=root.querySelector?.(`[data-highlight-card="${segment.id}"]`);
   if(!card)continue;
   card.classList.toggle('is-active',segment.id===current.id);
   card.classList.toggle('is-unselected',segment.selected===false);
   const checkbox=card.querySelector?.(`[data-highlight-selected="${segment.id}"]`);
   if(checkbox)checkbox.checked=segment.selected!==false;
   const clock=card.querySelector?.(`[data-highlight-card-time="${segment.id}"]`);
   if(clock)clock.textContent=`${clipTimecode(segment.inSec)}–${clipTimecode(segment.outSec)}`;
  }
  const selected=M.selectedSegments(rows);
  const summary=root.querySelector?.('.highlight-toolbar-summary b');
  if(summary)summary.textContent=`${selected.length} 段高光`;
  const summaryTime=root.querySelector?.('.highlight-toolbar-summary time');
  if(summaryTime)summaryTime.textContent=duration(M.totalSelectedDuration(rows,{rate:1}));
  const title=root.querySelector?.('[data-highlight-preview-title]');
  if(title)title.textContent=`${sourceName(current.sourceFileName)} · ${current.label}`;
  const meta=root.querySelector?.('[data-highlight-preview-meta]');
  if(meta)meta.textContent=`${current.width||0}×${current.height||0} · ${Number(current.fps||0).toFixed(Number(current.fps)%1?2:0)} fps`;
  const video=root.querySelector?.('[data-highlight-preview]');
  if(video){
   const changed=video.dataset.id!==current.id;
   const nextSource=sourceFor(files,current.sourcePath)?.url||current.sourcePath;
   const sourceChanged=Boolean(nextSource&&video.dataset.source!==nextSource);
   if(changed||sourceChanged)pausePreview(video);
   if(sourceChanged){
    video.dataset.source=nextSource;
    video.src=nextSource;
   }
   video.dataset.id=current.id;
   video.dataset.in=String(current.inSec);
   video.dataset.out=String(current.outSec);
   if(changed){
    try{video.currentTime=current.inSec;}catch{}
   }else if(Number(video.currentTime)>current.outSec&&Number(video.currentTime)<current.sourceDurationSec){
    pausePreview(video);
    video.currentTime=current.outSec;
   }
  }
  patchTimeline(root,rows,current.id,files,view);
  return true;
 }
 function patchOutput(root,outputDirectory=''){
  const pathNode=root?.querySelector?.('[data-highlight-output-path]');
  if(!pathNode)return false;
  pathNode.textContent=outputDirectory||'尚未选择';
  pathNode.title=outputDirectory||'尚未选择';
  return true;
 }
 function patchEnhance(root,segments=[],view={}){
  if(!root)return false;
  const enhance=normalizedEnhance(view);
  const status=view.rifeStatus&&typeof view.rifeStatus==='object'?view.rifeStatus:{};
  const last=selectedLast(segments);
  const anchor=endingAnchorFor(enhance,segments);
  for(const button of root.querySelectorAll?.('[data-act="highlight-frame-mode"]')||[]){
   const active=button.dataset.mode===enhance.frameMode;
   button.classList.toggle('is-active',active);
   button.setAttribute?.('aria-checked',String(active));
  }
  const qualityDescription=root.querySelector?.('[data-highlight-quality-description]');
  const qualityMode=M.ENHANCE_FRAME_MODES[enhance.frameMode]||M.ENHANCE_FRAME_MODES.original;
  if(qualityDescription)qualityDescription.textContent=qualityMode.description;
  for(const button of root.querySelectorAll?.('[data-act="highlight-ending-style"]')||[]){
   const active=button.dataset.style===enhance.ending.style;
   button.classList.toggle('is-active',active);
   button.setAttribute?.('aria-checked',String(active));
  }
  for(const button of root.querySelectorAll?.('[data-act="highlight-ending-sfx"]')||[]){
   const active=button.dataset.id===enhance.ending.sfxId;
   button.closest?.('.highlight-sfx-option')?.classList?.toggle?.('is-active',active);
   button.setAttribute?.('aria-checked',String(active));
  }
  const endingToggle=root.querySelector?.('[data-highlight-ending-enabled]');
  if(endingToggle)endingToggle.checked=enhance.ending.enabled;
  const endingLabel=endingToggle?.closest?.('.highlight-switch')?.querySelector?.('.highlight-switch-text');
  if(endingLabel)endingLabel.textContent=enhance.ending.enabled?'开启':'关闭';
  const endingBody=root.querySelector?.('[data-highlight-ending-body]');
  if(endingBody)endingBody.hidden=!enhance.ending.enabled;
  const anchorTime=root.querySelector?.('[data-highlight-slow-anchor-time]');
  if(anchorTime)anchorTime.textContent=timecode(anchor);
  const pin=root.querySelector?.('[data-highlight-slow-anchor]');
  if(pin&&last){
   pin.dataset.id=last.id;
   pin.style.setProperty?.('--slow-anchor-ratio',String(clamp((anchor-last.inSec)/Math.max(.001,last.outSec-last.inSec),0,1)));
   pin.setAttribute?.('aria-label',`慢放起点 ${timecode(anchor)}`);
  }
  const progressNode=root.querySelector?.('[data-highlight-rife-progress]');
  if(progressNode)progressNode.value=clamp(status.progress,0,100);
  const percentNode=root.querySelector?.('[data-highlight-rife-percent]');
  if(percentNode)percentNode.textContent=`${Math.round(clamp(status.progress,0,100))}%`;
  const messageNode=root.querySelector?.('[data-highlight-rife-message]');
  if(messageNode&&status.message)messageNode.textContent=status.message;
  const bgmStart=root.querySelector?.('[data-highlight-bgm-start]');
  if(bgmStart)bgmStart.value=String(clamp(enhance.bgm.startSec,0,enhance.bgm.durationSec||0));
  const bgmStartTime=root.querySelector?.('[data-highlight-bgm-start-time]');
  if(bgmStartTime)bgmStartTime.textContent=timecode(enhance.bgm.startSec);
  const gameVolume=root.querySelector?.('[data-highlight-game-volume]');
  if(gameVolume)gameVolume.value=String(Math.round(enhance.bgm.gameVolume*100));
  const gameOutput=root.querySelector?.('output[data-highlight-game-volume]');
  if(gameOutput)gameOutput.textContent=`${Math.round(enhance.bgm.gameVolume*100)}%`;
  const bgmVolume=root.querySelector?.('[data-highlight-bgm-volume]');
  if(bgmVolume)bgmVolume.value=String(Math.round(enhance.bgm.bgmVolume*100));
  const bgmOutput=root.querySelector?.('output[data-highlight-bgm-volume]');
  if(bgmOutput)bgmOutput.textContent=`${Math.round(enhance.bgm.bgmVolume*100)}%`;
  const gunDucking=root.querySelector?.('[data-highlight-gun-ducking]');
  if(gunDucking)gunDucking.checked=enhance.bgm.gunDucking;
  const bassBoost=root.querySelector?.('[data-highlight-bass-boost]');
  if(bassBoost)bassBoost.checked=enhance.bgm.bassBoost;
  const activeKey=String(view.audioPreviewKey||'');
  for(const button of root.querySelectorAll?.('[data-audio-preview]')||[]){
   const previewKey=button.dataset.audioPreview||'';
   const speaking=previewKey&&previewKey===activeKey;
   button.classList.toggle('is-playing',speaking);
   button.title=speaking?'停止试听':button.title.replace(/^停止试听$/,'试听');
   const icon=button.querySelector?.('span');
   if(icon)icon.textContent=speaking?'❚❚':'♪';
  }
  const exportButton=root.querySelector?.('[data-act="highlight-export"]');
  const mode=M.ENHANCE_FRAME_MODES[enhance.frameMode]||M.ENHANCE_FRAME_MODES.original;
  if(exportButton&&!view.exportBusy)exportButton.textContent=`${view.exportMode==='slices'?'导出切片':'导出成片'} · ${mode.name}`;
  return true;
 }
 function patchPlayback(root,current,view={}){
  if(!root||!current)return false;
  const playhead=clamp(view.playheadSec,0,current.sourceDurationSec);
  const time=root.querySelector?.('[data-highlight-timecode]');
  if(time)time.textContent=`${previewTimecode(playhead)} / ${previewTimecode(current.sourceDurationSec)}`;
  const sourcePlayhead=root.querySelector?.('[data-highlight-playhead]');
  if(sourcePlayhead){
   const sourceDuration=finite(sourcePlayhead.dataset.duration,current.sourceDurationSec);
   sourcePlayhead.style.setProperty?.('--playhead-ratio',String(clamp(playhead/Math.max(.001,sourceDuration),0,1)));
   sourcePlayhead.setAttribute?.('aria-valuenow',String(playhead));
  }
  const sourceRuler=root.querySelector?.('[data-highlight-ruler]');
  sourceRuler?.setAttribute?.('aria-valuenow',String(playhead));
  const playIcon=root.querySelector?.('[data-highlight-play-icon]');
  if(playIcon)playIcon.textContent=view.playing?'❚❚':'▶';
  for(const button of root.querySelectorAll?.('[data-act="highlight-preview-mode"]')||[]){
   button.classList.toggle('is-active',button.dataset.mode===(view.playMode||'clip'));
  }
  return true;
 }
 function patchExcluded(root,count=0,open=false){
  const trigger=root?.querySelector?.('[data-act="highlight-excluded-toggle"]');
  if(trigger){trigger.textContent=`已排除 (${count})`;trigger.disabled=count<1;trigger.setAttribute?.('aria-expanded',String(open));}
  const drawer=root?.querySelector?.('[data-highlight-excluded-drawer]');
  if(drawer)drawer.hidden=!open;
  return !!trigger||!!drawer;
 }
 function patchTimelineZoom(root,zoom=1){
  const canvas=root?.querySelector?.('[data-highlight-timeline-canvas]');
  if(!canvas)return false;
  canvas.style.setProperty?.('--timeline-zoom',String(clamp(zoom,1,8)));
  return true;
 }
 function drawWaveform(canvas,waveform=[],ranges=[]){
  if(!canvas||!canvas.getContext)return false;
  const width=Math.max(1,Math.round(canvas.clientWidth||canvas.width||600));
  const height=Math.max(1,Math.round(canvas.clientHeight||canvas.height||64));
  const ratio=Math.max(1,finite(root.devicePixelRatio,1));
  canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio);
  const context=canvas.getContext('2d');
  if(!context)return false;
  context.scale(ratio,ratio);
  context.clearRect(0,0,width,height);
  const values=Array.isArray(waveform)?waveform:[];
  const selectedRanges=(Array.isArray(ranges)?ranges:[]).map(range=>[clamp(range?.[0],0,1),clamp(range?.[1],0,1)]).filter(range=>range[1]>range[0]);
  const bars=Math.max(1,Math.min(values.length,Math.floor(width/4)));
  const middle=height/2;
  const slotWidth=width/bars;
  const barWidth=Math.max(2,Math.min(5,slotWidth-1));
  for(let index=0;index<bars;index++){
   const from=Math.floor(index*values.length/bars),to=Math.max(from+1,Math.floor((index+1)*values.length/bars));
   let peak=0;
   for(let valueIndex=from;valueIndex<to;valueIndex++)peak=Math.max(peak,clamp(values[valueIndex],0,1));
   const barHeight=Math.max(2,peak*(height-10));
   const x=index*slotWidth+(slotWidth-barWidth)/2;
   const y=middle-barHeight/2;
   const ratio=(index+.5)/bars;
   context.fillStyle=selectedRanges.some(([start,end])=>ratio>=start&&ratio<=end)?'#2C67E8':'#CBD5E1';
   if(typeof context.roundRect==='function'){
    context.beginPath();context.roundRect(x,y,barWidth,barHeight,barWidth/2);context.fill();
   }else{
    context.fillRect(x,y,barWidth,barHeight);
   }
  }
  return true;
 }
 function mount(root,{onDropFiles,onSeek,onSeekEvent,onTrim,onMoveClip,onEditCommit,onSlowAnchor,onPreviewTime,onPreviewEnd,onTogglePlay,onStep,onSetIn,onSetOut,onSplit,onRemove,onReorder,onTimelineZoom}={}){
  if(!root)return ()=>{};
  const cleanups=[];
  const doc=root.ownerDocument||globalThis.document;
  const add=(target,type,handler,options)=>{if(!target?.addEventListener)return;target.addEventListener(type,handler,options);cleanups.push(()=>target.removeEventListener?.(type,handler,options));};
  const dropzone=root.querySelector('[data-highlight-dropzone]');
  const prevent=event=>{event.preventDefault();event.stopPropagation();};
  add(dropzone,'dragenter',event=>{prevent(event);dropzone?.classList.add('is-dragging');});
  add(dropzone,'dragover',event=>{prevent(event);dropzone?.classList.add('is-dragging');});
  add(dropzone,'dragleave',event=>{prevent(event);if(!dropzone?.contains?.(event.relatedTarget))dropzone?.classList.remove('is-dragging');});
  add(dropzone,'drop',async event=>{prevent(event);dropzone?.classList.remove('is-dragging');await onDropFiles?.([...(event.dataTransfer?.files||[])]);});
  const video=root.querySelector('[data-highlight-preview]');
  cleanups.push(()=>pausePreview(video));
  const seekStart=()=>{if(isPreviewPending(video))return;const start=finite(video?.dataset.in);try{video.currentTime=start;}catch{}onSeek?.(start);};
  add(video,'loadedmetadata',seekStart);
  add(root.querySelector('[data-highlight-fullscreen]'),'click',event=>{
   prevent(event);
   const request=video?.requestFullscreen||video?.webkitRequestFullscreen;
   try{Promise.resolve(request?.call(video)).catch(()=>{});}catch{}
  });
  add(video,'play',()=>{root.classList.add('is-playing');onPreviewTime?.(finite(video.currentTime));});
  add(video,'pause',()=>{root.classList.remove('is-playing');onPreviewTime?.(finite(video.currentTime));});
  add(video,'timeupdate',()=>{
   const current=finite(video.currentTime);
   onPreviewTime?.(current);
   const out=finite(video.dataset.out,current);
   if(!video.paused&&current>=out-.015&&video.dataset.ending!=='1'){
    video.dataset.ending='1';pausePreview(video);onPreviewEnd?.(out);
    setTimeout(()=>{if(video)delete video.dataset.ending;},80);
   }
  });
  add(root.querySelector('[data-highlight-monitor]'),'click',event=>{if(event.target===video||event.target.classList?.contains('highlight-monitor-canvas')||event.target.classList?.contains('highlight-monitor-stage'))onTogglePlay?.();});
  const waveformCanvas=root.querySelector('[data-highlight-waveform]');
  if(waveformCanvas){
   try{drawWaveform(waveformCanvas,JSON.parse(waveformCanvas.dataset.waveform||'[]'),JSON.parse(waveformCanvas.dataset.waveformRanges||'[]'));}
   catch{drawWaveform(waveformCanvas,[],[]);}
  }
  const timelineRect=target=>root.querySelector('[data-highlight-ruler]')?.getBoundingClientRect?.()||root.querySelector('[data-highlight-timeline-canvas]')?.getBoundingClientRect?.()||target?.getBoundingClientRect?.();
  const timeFromPointer=(event,duration,rect=timelineRect(event.currentTarget))=>{
   const width=Math.max(1,finite(rect?.width,1));
   return clamp((finite(event.clientX)-finite(rect?.left))/width,0,1)*duration;
  };
  const ruler=root.querySelector('[data-highlight-ruler]');
  let rulerDragging=false;
  const rulerMove=event=>{if(!rulerDragging)return;prevent(event);onSeek?.(timeFromPointer(event,finite(ruler.dataset.duration),ruler.getBoundingClientRect()));};
  add(ruler,'pointerdown',event=>{if(event.target.closest?.('[data-timeline-clip]'))return;rulerDragging=true;try{ruler.setPointerCapture?.(event.pointerId);}catch{}rulerMove(event);});
  add(root,'pointermove',rulerMove);
  add(root,'pointerup',event=>{if(!rulerDragging)return;rulerDragging=false;try{ruler.releasePointerCapture?.(event.pointerId);}catch{}});
  let edit=null;
  const finishEdit=()=>{if(!edit)return;const had=edit;edit=null;if(had.dragged&&had.type!=='anchor')onEditCommit?.(had);};
  add(root,'pointerdown',event=>{
   const slowAnchor=event.target.closest?.('[data-highlight-slow-anchor]');
   if(slowAnchor){
    prevent(event);
    const clip=slowAnchor.closest?.('[data-timeline-clip]');
    const rect=clip?.getBoundingClientRect?.();
    if(!clip||!rect)return;
    edit={type:'anchor',id:clip.dataset.timelineClip||'',start:finite(clip.dataset.start),end:finite(clip.dataset.end),rect,dragged:false};
    try{slowAnchor.setPointerCapture?.(event.pointerId);}catch{}
    const ratio=clamp((finite(event.clientX)-finite(rect.left))/Math.max(1,finite(rect.width,1)),0,1);
    const time=edit.start+(edit.end-edit.start)*ratio;
    onSlowAnchor?.(time,{dragging:true,id:edit.id});
    return;
   }
   const handle=event.target.closest?.('[data-trim]');
   if(handle){prevent(event);const id=handle.dataset.id,field=handle.dataset.trim==='outSec'?'outSec':'inSec';const duration=finite(handle.closest('[data-timeline-clip]')?.parentElement?.querySelector?.('[data-highlight-ruler]')?.dataset.duration);const rect=timelineRect(event.currentTarget);edit={type:'trim',id,field,dragged:false};try{handle.setPointerCapture?.(event.pointerId);}catch{}onTrim?.(id,field,timeFromPointer(event,duration,rect),edit);return;}
   const body=event.target.closest?.('[data-move-clip]');
   if(body){prevent(event);const id=body.dataset.moveClip;const rect=timelineRect(event.currentTarget);edit={type:'move',id,startTime:timeFromPointer(event,finite(root.querySelector('[data-highlight-ruler]')?.dataset.duration),rect),dragged:false};try{body.setPointerCapture?.(event.pointerId);}catch{}}
  });
  add(root,'pointermove',event=>{
   if(!edit)return;prevent(event);
   if(edit.type==='anchor'){
    const ratio=clamp((finite(event.clientX)-finite(edit.rect?.left))/Math.max(1,finite(edit.rect?.width,1)),0,1);
    const time=edit.start+(edit.end-edit.start)*ratio;
    if(Math.abs(time-edit.start)>=.001)edit.dragged=true;
    onSlowAnchor?.(time,{dragging:true,id:edit.id});
    return;
   }
   const duration=finite(root.querySelector('[data-highlight-ruler]')?.dataset.duration);const pointer=timeFromPointer(event,duration,timelineRect(event.currentTarget));
   if(edit.type==='trim'){edit.dragged=true;onTrim?.(edit.id,edit.field,pointer,edit);}
   else{const delta=pointer-edit.startTime;if(Math.abs(delta)>=.01){edit.dragged=true;onMoveClip?.(edit.id,delta,edit);}}
  });
  add(root,'pointerup',finishEdit);
  add(root,'pointercancel',finishEdit);
  let draggedId='';
  add(root,'dragstart',event=>{const node=event.target.closest?.('[data-output-clip]');if(node){draggedId=node.dataset.id;event.dataTransfer?.setData?.('text/plain',draggedId);event.dataTransfer.effectAllowed='move';node.classList.add('is-dragging');}});
  add(root,'dragend',event=>{event.target.closest?.('[data-output-clip]')?.classList.remove('is-dragging');draggedId='';});
  add(root,'dragover',event=>{if(!draggedId)return;const lane=event.target.closest?.('[data-highlight-output-lane]');if(!lane)return;prevent(event);event.dataTransfer.dropEffect='move';});
  add(root,'drop',event=>{
   if(!draggedId)return;const lane=event.target.closest?.('[data-highlight-output-lane]');if(!lane)return;prevent(event);
   const blocks=[...lane.querySelectorAll('[data-output-clip]')];
   let toIndex=blocks.length;
   const target=event.target.closest?.('[data-output-clip]');
   if(target){const index=blocks.indexOf(target);const rect=target.getBoundingClientRect();toIndex=index+(event.clientX-rect.left>rect.width/2?1:0);}
   onReorder?.(draggedId,toIndex);draggedId='';
  });
  add(root,'change',event=>{if(event.target.matches?.('[data-highlight-zoom]'))onTimelineZoom?.(Number(event.target.value));});
  add(root,'wheel',event=>{
   if(!event.target.closest?.('[data-highlight-timeline-viewport]')||Math.abs(event.deltaY)<2)return;
   prevent(event);
   const input=root.querySelector('[data-highlight-zoom]');
   const next=clamp(finite(input?.value,1)+(event.deltaY<0?1:-1),1,8);
   if(input)input.value=String(next);
   onTimelineZoom?.(next);
  },{passive:false});
  const keydown=event=>{
   if(event.defaultPrevented||event.ctrlKey||event.metaKey||event.altKey||root.isConnected===false)return;
   const target=event.target;
   if(target?.matches?.('input,textarea,select,[contenteditable="true"]')||target?.closest?.('input,textarea,select,[contenteditable="true"]'))return;
   if(doc?.querySelector?.('.modal-back'))return;
   const key=event.key;
   if(key===' '){event.preventDefault();onTogglePlay?.();return;}
   if(key==='ArrowLeft'||key==='ArrowRight'){event.preventDefault();onStep?.((key==='ArrowLeft'?-1:1)*(event.shiftKey?.5:.1));return;}
   if(key==='i'||key==='I'){event.preventDefault();onSetIn?.();return;}
   if(key==='o'||key==='O'){event.preventDefault();onSetOut?.();return;}
   if(key==='b'||key==='B'){event.preventDefault();onSplit?.();return;}
   if(key==='Delete'||key==='Backspace'){event.preventDefault();onRemove?.();}
  };
  doc?.addEventListener?.('keydown',keydown);
  if(doc)cleanups.push(()=>doc.removeEventListener?.('keydown',keydown));
  const resize=()=>drawWaveform(waveformCanvas,waveformCanvas?(()=>{try{return JSON.parse(waveformCanvas.dataset.waveform||'[]');}catch{return [];}})():[],waveformCanvas?(()=>{try{return JSON.parse(waveformCanvas.dataset.waveformRanges||'[]');}catch{return [];}})():[]);
  if(doc?.defaultView)doc.defaultView.addEventListener?.('resize',resize);
  cleanups.push(()=>doc?.defaultView?.removeEventListener?.('resize',resize));
  return ()=>{cleanups.splice(0).forEach(cleanup=>{try{cleanup();}catch{}});};
 }
  const api={render,flowMarkup,progressMarkup,cardMarkup,editorMarkup,excludedMarkup,enhancePanelMarkup,needsEnhanceRife,patchProgress,patchEditor,patchOutput,patchPlayback,patchTimeline,patchTimelineOrder,patchExcluded,patchTimelineZoom,patchEnhance,createAudioPreviewController,drawWaveform,mount,duration,timecode,clipTimecode,typeClass,waitForVideoReady,seekAndPlayVideo,pausePreview,isPreviewPending};
 root.QingchangHighlightCutPage=api;
 if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
