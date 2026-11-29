(function(root,factory){
 const value=factory();
 if(typeof module==='object'&&module.exports)module.exports=value;
 else root.QingchangStreamReviewPage=value;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 let current=null,rootNode=null,state=null,payload=null,pageController=null,programmaticSeek=false,pendingPlayback=false,chatWindow=null;
 let chartWidth=0,chartObservedWidth=0,chartResizeObserver=null,chartResizeFrame=0,chartRenderCount=0;
 const ns='http://www.w3.org/2000/svg';
 const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
 const clock=ms=>{
  const value=Math.max(0,Math.floor((Number(ms)||0)/1000));
  return [Math.floor(value/3600),Math.floor(value%3600/60),value%60].map(item=>String(item).padStart(2,'0')).join(':');
 };
 const number=value=>Number(value||0).toLocaleString('zh-CN');
 const pct=value=>`${Math.round((Number(value)||0)*1000)/10}%`;
 const parse=value=>{
  if(typeof value==='number'&&Number.isFinite(value))return value;
  const at=Date.parse(value||'');
  return Number.isFinite(at)?at:null;
 };
 function model(){return globalThis.QingchangStreamReview;}
 function svg(tag,attrs={}){
  const node=document.createElementNS(ns,tag);
  for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value));
  return node;
 }
 function clamp(value,min,max){return Math.min(max,Math.max(min,value));}
 function prepareData(raw,appState){
  const session=raw?.session||{};
  const start=parse(session.startedAt)??parse(raw?.capture?.viewers?.[0]?.t)??Date.now();
  const rows=(raw?.capture?.viewers||[]).map(row=>({t:parse(row.t),total:Number(row.total)})).filter(row=>row.t!==null&&Number.isFinite(row.total));
   const chat=(raw?.capture?.chat||[]).map(row=>({t:parse(row.t),nickname:String(row.nickname||'观众'),content:String(row.content||'')})).filter(row=>row.t!==null&&row.content).sort((a,b)=>a.t-b.t);
   const clips=(raw?.clips||[]).map(clip=>({...clip,t:parse(clip.at),title:String(clip.title||'精彩操作')})).filter(clip=>clip.t!==null).sort((a,b)=>a.t-b.t);
  const recordings=(raw?.recordings||[]).map(record=>{
   const window=model().recordingWindow(record,session);
   return window?{...record,startMs:window.startMs,endMs:window.endMs,durationMs:window.durationMs}:null;
  }).filter(Boolean).sort((a,b)=>a.startMs-b.startMs);
  const sessionEnd=parse(session.endedAt);
  const latest=Math.max(start,Date.parse(session.endedAt||'')||0,rows.at(-1)?.t||0,chat.at(-1)?.t||0,...recordings.map(record=>record.endMs));
  const end=Math.max(start+1000,sessionEnd||Math.max(latest,session.active?Date.now():latest));
  const series=model().viewerSeries(rows.filter(row=>row.t>=start&&row.t<=end));
  const chatPerMinute=model().chatPerMinute(chat,{startMs:start,endMs:end});
  const surges=model().findSurges(series).map((surge,index)=>({...surge,id:`surge-${index+1}`,words:model().surgeChatWords(chat,surge,{limit:3})}));
   const rawSeries=rows.filter(row=>row.t>=start&&row.t<=end).map(row=>({t:row.t,viewers:row.total}));
   const summary=model().summary({series:rawSeries,chat,clips,session:{...session,startedAt:start,endedAt:end}});
  const initialRecording=recordings.find(record=>record.endMs>start&&record.startMs<end);
  return {
   session,start,end,series,chat,chatPerMinute,surges,clips,recordings,summary,
   currentMs:initialRecording?Math.max(start,initialRecording.startMs):start,
    activeSurge:null,activeTab:'surges',query:'',follow:false,status:session.active?'active':'ended',
    activeChatT:null,activeClipT:null,gapNextStartMs:null,jumpCount:0
  };
 }
 function recordingFor(ms){
  return current?.recordings.find(record=>ms>=record.startMs&&ms<record.endMs)||null;
 }
 function recordingVisible(record){return record.endMs>current.start&&record.startMs<current.end;}
 function videoRecordings(){return current?.recordings.filter(recordingVisible)||[];}
 function firstClip(){return current?.clips.slice().sort((a,b)=>a.t-b.t)[0]||null;}
 function nearestIndex(rows,ms){
  let low=0,high=rows.length;
  while(low<high){const middle=Math.floor((low+high)/2);if(rows[middle].t<ms)low=middle+1;else high=middle;}
  return low;
 }
 function nearestRow(rows,ms,maxDistance=Infinity){
  if(!rows.length)return null;
  const at=nearestIndex(rows,ms);
  const options=[rows[Math.max(0,at-1)],rows[Math.min(rows.length-1,at)]].filter(Boolean);
  return options.sort((a,b)=>Math.abs(a.t-ms)-Math.abs(b.t-ms))[0]||null;
 }
 function nearestRecording(ms,{preferNext=false}={}){
  const visible=videoRecordings();
  if(!visible.length)return null;
  if(preferNext){
   const next=visible.find(record=>record.startMs>ms);
   if(next)return next;
  }
  return visible.slice().sort((a,b)=>Math.abs(a.startMs-ms)-Math.abs(b.startMs-ms))[0]||null;
 }
 function relative(ms){return clock(Math.max(0,ms-current.start));}
 function dateText(){return new Date(current.start).toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});}
 function renderLoading(){
  return `<section class="stream-review-page"><header class="review-page-head"><button class="btn sm" type="button" data-act="stream-review-back">返回直播复盘</button><div><h1>直播复盘</h1><p>正在整理录像、弹幕和精彩标记…</p></div></header><div class="card review-loading"><i></i><b>正在读取本场记录</b><span>数据只从这只电脑读取。</span></div></section>`;
 }
 function renderError(message){
  return `<section class="stream-review-page"><header class="review-page-head"><button class="btn sm" type="button" data-act="stream-review-back">返回直播复盘</button><div><h1>直播复盘</h1><p>这场复盘暂时打不开。</p></div></header><div class="card review-loading is-error"><b>没有读到这场记录</b><span>${esc(message)}</span><button class="btn sm" type="button" data-act="stream-review-back">返回直播复盘</button></div></section>`;
 }
 function renderSummary(){
  const hasViewers=current.series.length>0,hasChat=current.chat.length>0,hasClips=current.clips.length>0,hasSurges=current.surges.length>0;
  return `<section class="review-summary" aria-label="场次概要">
   <button type="button" class="review-metric review-metric-link" data-review-peak ${hasViewers?'':'disabled'}><span>峰值人气</span><strong>${hasViewers?number(current.summary.peakViewers):'—'}</strong><small>${hasViewers?`出现在直播 ${relative(current.summary.peakAt)}`:'没有人数记录'}</small></button>
   <article class="review-metric${hasChat||hasSurges?' accent':''}"><span>互动热区</span><strong>${hasChat?number(current.chat.length):'—'}</strong><small>${hasChat?`条弹幕 · ${number(current.surges.length)} 个涨人时刻`:'没有互动记录'}</small></article>
   <article class="review-metric"><span>高光片段数</span><strong>${number(current.clips.length)}</strong><small>${hasClips?'点下方列表可跳到对应时刻':'直播时按快捷键标记'}</small></article>
   </section>
   <details class="review-summary-details">
    <summary>查看统计口径</summary>
    <div><span>本场平均人数</span><b>${hasViewers?number(current.summary.averageViewers):'—'}</b><small>按本场有效人数记录计算</small></div>
    <div><span>涨人时刻</span><b>${number(current.surges.length)}</b><small>按明显上涨区间归纳，不等于算法推荐原因</small></div>
    <p>弹幕只统计直播期间公开收到的内容；缺数据时保留“—”，不会补成 0。人数上涨可能来自平台推流，不单独等同于高光操作。</p>
   </details>`;
 }
 function recordingSwitcher(){
  const visible=current.recordings.filter(recordingVisible);
   if(!visible.length)return '';
  return `<div class="recording-switcher">${visible.map((record,index)=>`<button type="button" data-review-recording="${esc(record.id)}" class="${recordingFor(current.currentMs)?.id===record.id?'active':''}">第 ${index+1} 段 · ${relative(record.startMs)}–${relative(record.endMs)}</button>`).join('')}</div>`;
 }
 function renderSurges(){
  if(!current.series.length)return '<div class="review-side-empty"><b>这场没有记录直播间人数</b><p>在设置里填直播间地址，并打开“开播时记录弹幕和人数”。</p></div>';
  if(!current.surges.length)return '<div class="review-side-empty"><b>这场人数比较平稳</b><p>没有找到明显上涨。</p></div>';
  return current.surges.map((surge,index)=>{
    const hasVideo=Boolean(recordingFor(surge.jumpMs)?.videoUrl);
   return `<article class="surge-card${current.activeSurge===surge.id?' active':''}" data-review-surge="${esc(surge.id)}">
    <div class="surge-title"><span>${index+1}</span><strong>+${number(Math.round(surge.rise))} 人</strong><small class="surge-stats">${number(Math.round(surge.from))} → ${number(Math.round(surge.to))} · +${Math.round(surge.ratio*100)}%</small>${hasVideo?'':'<small class="review-no-video-tag">无录像</small>'}</div>
    <p>直播 ${relative(surge.startMs)} – ${relative(surge.peakMs)}</p>
    ${surge.words.length?`<div class="surge-words">${surge.words.map(word=>`<span>${esc(word.text)} ×${word.count}</span>`).join('')}</div>`:''}
    <button class="btn sm" type="button" data-review-surge-jump="${esc(surge.id)}">看涨人前 30 秒</button>
   </article>`;
  }).join('');
 }
 function renderClips(){
  if(!current.clips.length)return '<div class="review-side-empty"><b>这场没有精彩标记</b><p>直播时按下的标记会出现在这里。</p></div>';
  return current.clips.map((clip,index)=>`<button type="button" class="review-clip-row${current.activeClipT===clip.t?' active':''}" data-review-clip="${clip.t}"><time>${relative(clip.t)}</time><span>${esc(clip.title||`精彩 ${index+1}`)}</span><small>${recordingFor(clip.t)?.videoUrl?'有录像':'无录像'}</small></button>`).join('');
 }
 function filteredChat(){
  const query=current.query.trim().toLocaleLowerCase();
  return current.chat.filter(row=>!query||row.content.toLocaleLowerCase().includes(query)||row.nickname.toLocaleLowerCase().includes(query));
 }
 function ensureChatWindow(rows,{force=false}={}){
  if(!rows.length){chatWindow=null;return {start:0,end:0};}
  if(!force&&chatWindow&&chatWindow.query===current.query&&chatWindow.end<=rows.length&&chatWindow.start<chatWindow.end)return chatWindow;
  const pageSize=320,index=nearestIndex(rows,current.currentMs);
  let start=Math.max(0,index-120),end=Math.min(rows.length,start+pageSize);
  if(end-start<pageSize)start=Math.max(0,end-pageSize);
  chatWindow={query:current.query,start,end};
  return chatWindow;
 }
 function renderChat(){
  if(!current.chat.length)return '<div class="review-side-empty"><b>这场没有记录弹幕</b><p>在设置里填直播间地址后，下次开播会记录弹幕和人数。</p></div>';
  const rows=filteredChat();
  if(!rows.length)return '<div class="review-side-empty"><b>没有找到这条弹幕</b><p>换个词再试试。</p></div>';
  const window=ensureChatWindow(rows),page=rows.slice(window.start,window.end);
  return `<div class="review-chat-window">
   <div class="review-chat-page-bar">${window.start>0?'<button type="button" class="review-chat-page" data-review-chat-page="older">更早的 320 条</button>':'<span></span>'}<span>第 ${number(window.start+1)}–${number(window.end)} 条</span>${window.end<rows.length?'<button type="button" class="review-chat-page" data-review-chat-page="newer">更晚的 320 条</button>':'<span></span>'}</div>
   ${page.map(row=>`<button type="button" class="review-chat-row${current.activeChatT===row.t?' active':''}" data-review-chat="${row.t}"><time>${relative(row.t)}</time><span><b>${esc(row.nickname||'观众')}</b>${esc(row.content)}</span></button>`).join('')}
   <p class="review-chat-range">当前显示第 ${number(window.start+1)}–${number(window.end)} 条，共 ${number(rows.length)} 条弹幕。</p>
  </div>`;
 }
 function render(){
  if(state==='loading')return renderLoading();
  if(state==='error')return renderError(payload||'读取失败');
  if(!current)return renderLoading();
  const hasVideo=videoRecordings().length>0,first=firstClip();
  return `<section class="stream-review-page" data-stream-review-root>
   <header class="review-page-head">
    <button class="btn sm" type="button" data-act="stream-review-back">返回直播复盘</button>
    <div><span>直播复盘</span><h1>${esc(current.session.title||'本场直播')}</h1><p>${esc(dateText())} · ${clock(current.end-current.start)} · ${current.clips.length} 个精彩标记</p></div>
    ${first?`<button class="btn sm" type="button" data-review-first-clip="${first.t}">跳到第一个精彩标记</button>`:''}
   </header>
   ${renderSummary()}
   <div class="review-layout${hasVideo?'':' review-layout-no-video'}">
    ${hasVideo?`<section class="card review-player-card" data-review-player-card>
     <div class="card-head review-card-head"><div><h2>本场录像</h2><p>共 ${videoRecordings().length} 段录像</p></div><span class="review-live-time" data-review-clock>直播 ${relative(current.currentMs)}</span></div>
     <div data-review-recording-switcher>${recordingSwitcher()}</div>
     <div class="review-video-stage" data-review-video-stage>
      <video data-review-video controls preload="metadata" playsinline></video>
      <div class="review-video-placeholder" data-review-placeholder hidden><b>这段时间没有录像</b><p></p><button class="btn sm" type="button" data-review-nearest hidden></button></div>
     </div>
     <div class="review-player-caption"><span data-review-position></span><span>按直播时间对齐弹幕、人数和标记</span></div>
    </section>`:`<section class="card review-player-card review-player-card-empty" data-review-player-card>
     <div class="review-no-recording"><b>这场没有录像</b><button class="btn sm" type="button" data-act="stream-review-auto-recording">去打开自动录屏</button></div>
    </section>`}
    <aside class="card review-side-card">
     <div class="review-tabs" role="tablist" aria-label="复盘详情">
      <button type="button" class="${current.activeTab==='surges'?'active':''}" data-review-tab="surges" role="tab">涨人时刻</button>
      <button type="button" class="${current.activeTab==='clips'?'active':''}" data-review-tab="clips" role="tab">精彩标记</button>
      <button type="button" class="${current.activeTab==='chat'?'active':''}" data-review-tab="chat" role="tab">弹幕</button>
     </div>
     <div class="review-tab-panel${current.activeTab==='surges'?' active':''}" data-review-panel="surges">${renderSurges()}<p class="review-footnote">人数上涨不一定是操作精彩，也可能是抖音推了流量。</p></div>
     <div class="review-tab-panel${current.activeTab==='clips'?' active':''}" data-review-panel="clips">${renderClips()}</div>
     <div class="review-tab-panel${current.activeTab==='chat'?' active':''}" data-review-panel="chat">
      <div class="review-chat-toolbar"><input type="search" data-review-search value="${esc(current.query)}" placeholder="搜弹幕内容"><label><input type="checkbox" data-review-follow ${current.follow?'checked':''}>跟随播放</label></div>
      <div class="review-chat-list">${renderChat()}</div>
     </div>
    </aside>
    <section class="card review-timeline-card">
     <div class="card-head"><div><h2>直播走势</h2><p>人数、弹幕、精彩标记和录像位置都在同一条时间线上。</p></div><div class="review-chart-legend"><span><i class="viewers"></i>在线人数</span><span><i class="chat"></i>每分钟弹幕</span><span><i class="clip"></i>精彩标记</span><span><i class="surge"></i>涨人</span><span><i class="video"></i>录像</span></div></div>
     <div class="review-timeline-shell"><svg data-review-chart viewBox="0 0 1200 350" role="img" aria-label="本场直播人数、弹幕、精彩标记与录像时间线"></svg><div class="review-chart-tooltip" data-review-tooltip hidden></div></div>
     <p class="review-timeline-hint">在图上点一下就能跳到对应时间；点涨人色块会同时选中右侧卡片。</p>
    </section>
   </div>
  </section>`;
 }
 function updateText(selector,text){const node=rootNode?.querySelector(selector);if(node)node.textContent=text;}
 function updateTab(tab){
  current.activeTab=tab;
  rootNode.querySelectorAll('[data-review-tab]').forEach(node=>node.classList.toggle('active',node.dataset.reviewTab===tab));
  rootNode.querySelectorAll('[data-review-panel]').forEach(node=>node.classList.toggle('active',node.dataset.reviewPanel===tab));
 }
 function syncSelectionFromTime(){
  const clip=nearestRow(current.clips,current.currentMs,5000),chat=nearestRow(current.chat,current.currentMs,1200);
  current.activeClipT=clip?.t??null;
  current.activeChatT=chat?.t??null;
 }
 function updateActiveStates(){
  rootNode?.querySelectorAll('[data-review-surge]').forEach(node=>node.classList.toggle('active',node.dataset.reviewSurge===current.activeSurge));
  rootNode?.querySelectorAll('[data-review-clip]').forEach(node=>node.classList.toggle('active',Number(node.dataset.reviewClip)===current.activeClipT));
  rootNode?.querySelectorAll('[data-review-chat]').forEach(node=>node.classList.toggle('active',Number(node.dataset.reviewChat)===current.activeChatT));
  const activeRecording=recordingFor(current.currentMs)?.id||'';
  rootNode?.querySelectorAll('[data-review-recording]').forEach(node=>node.classList.toggle('active',node.dataset.reviewRecording===activeRecording));
 }
 function renderChatList({force=false,preserveScroll=true}={}){
  const list=rootNode?.querySelector('.review-chat-list');if(!list)return;
  const scrollTop=list.scrollTop;
  if(force)chatWindow=null;
  list.innerHTML=renderChat();
  if(preserveScroll)list.scrollTop=scrollTop;
  updateActiveStates();
 }
 function followChatToCurrent(){
  const rows=filteredChat(),index=nearestIndex(rows,current.currentMs);
  if(rows.length&&(!chatWindow||index<chatWindow.start||index>=chatWindow.end)){
   chatWindow=null;
   renderChatList({force:true,preserveScroll:false});
  }
  scrollChat();
 }
 function playVideo(video){
  if(!video)return;
  const attempt=video.play();
  if(attempt?.catch)attempt.catch(()=>{});
 }
 function syncPlayer({play=false}={}){
  const video=rootNode.querySelector('[data-review-video]'),placeholder=rootNode.querySelector('[data-review-placeholder]');
  if(!video||!placeholder)return;
  const record=recordingFor(current.currentMs);
  if(record&&record.videoUrl){
   if(video.dataset.recordId!==record.id){
    video.dataset.recordId=record.id;video.src=record.videoUrl;pendingPlayback=play;video.load();
   }
   video.hidden=false;placeholder.hidden=true;
   const alignment=model().playbackAt(current.currentMs,record,current.session);
   const offset=(alignment.offsetMs??0)/1000;
   if(video.readyState>=1&&Math.abs(video.currentTime-offset)>.35){
    programmaticSeek=true;try{video.currentTime=offset;}catch{programmaticSeek=false;}
   }else if(video.readyState<1)video.dataset.pendingSeek=String(offset);
   if(play)pendingPlayback=true;
   if(video.readyState>=1&&pendingPlayback){pendingPlayback=false;playVideo(video);}
   updateText('[data-review-position]',`这段录像从直播 ${relative(record.startMs)} 开始`);
  }else{
   pendingPlayback=false;
   video.hidden=true;video.removeAttribute('src');delete video.dataset.recordId;video.load();
   placeholder.hidden=false;
   const visible=videoRecordings(),nearest=nearestRecording(current.currentMs,{preferNext:current.gapNextStartMs!==null});
   placeholder.querySelector('b').textContent=visible.length?'这段时间没有录像':'这场没有录像';
   placeholder.querySelector('p').textContent=current.gapNextStartMs!==null&&nearest
    ?`这一段播完了，下一段从直播 ${relative(nearest.startMs)} 开始。`
    :visible.length?'录像没有覆盖到这里，仍然可以看时间线、弹幕和精彩标记。':'开播时打开“开播时自动录屏”，下一场会自动录。';
   const nearestButton=placeholder.querySelector('[data-review-nearest]');
   if(nearest){nearestButton.hidden=false;nearestButton.textContent=`${current.gapNextStartMs!==null?'跳到下一段录像':'跳到最近录像'} · ${relative(nearest.startMs)}`;nearestButton.dataset.startMs=String(nearest.startMs);}
   else nearestButton.hidden=true;
   updateText('[data-review-position]',`当前在直播 ${relative(current.currentMs)}，这里没有录像`);
  }
  updateText('[data-review-clock]',`直播 ${relative(current.currentMs)}`);
  updatePlayhead();
  if(current.follow)followChatToCurrent();
 }
 function ensurePlayerVisible(){
  const player=rootNode?.querySelector('[data-review-player-card]');if(!player)return;
  const rect=player.getBoundingClientRect();
  if(rect.bottom<0||rect.top>window.innerHeight)player.scrollIntoView({block:'nearest',behavior:'smooth'});
 }
 function jumpTo(ms,{surgeId=null,playback='preserve',tab=null,activeClipT=null,activeChatT=null,selectFromPlayhead=true}={}){
  const video=rootNode?.querySelector('[data-review-video]'),wasPlaying=Boolean(video&&!video.paused&&!video.ended);
  current.currentMs=clamp(Number(ms)||current.start,current.start,current.end-1);
  current.gapNextStartMs=null;
  current.activeSurge=surgeId;
  current.jumpCount+=1;
  if(tab)updateTab(tab);
  if(selectFromPlayhead)syncSelectionFromTime();
  if(activeClipT!==null)current.activeClipT=activeClipT;
  if(activeChatT!==null)current.activeChatT=activeChatT;
  if(current.follow)followChatToCurrent();
  renderChart();updateActiveStates();
  syncPlayer({play:playback==='play'||(playback==='preserve'&&wasPlaying)});
  ensurePlayerVisible();
 }
 function chartGeom(){
  const width=chartWidth||1200,height=350,left=58,right=48,top=52,bottom=60;
  return {width,height,left,right,top,bottom,plotBottom:height-bottom,plotHeight:height-top-bottom};
 }
 function chartX(ms){
  const chart=chartGeom(),duration=Math.max(1,current.end-current.start);
  return chart.left+(clamp(ms,current.start,current.end)-current.start)/duration*(chart.width-chart.left-chart.right);
 }
 function chartTime(x){
  const chart=chartGeom(),ratio=clamp((x-chart.left)/(chart.width-chart.left-chart.right),0,1);
  return current.start+(current.end-current.start)*ratio;
 }
 function chartYViewer(value,min,max){
  const chart=chartGeom(),span=Math.max(1,max-min);
  return chart.top+(1-(value-min)/span)*(chart.plotHeight-18);
 }
 function chartYChat(value,max){
  const chart=chartGeom();
  return chart.plotBottom-(value/Math.max(1,max))*(chart.plotHeight-76);
}
 function lineSegments(rows){
  const segments=[];let currentSegment=[];
  for(const row of rows){
   if(currentSegment.length&&row.t-currentSegment.at(-1).t>15000){segments.push(currentSegment);currentSegment=[];}
   currentSegment.push(row);
  }
  if(currentSegment.length)segments.push(currentSegment);
  return segments;
 }
 function renderChart(){
  const svgNode=rootNode?.querySelector('[data-review-chart]');if(!svgNode)return;
  const measuredWidth=Math.round(svgNode.getBoundingClientRect().width||0);
  if(measuredWidth>0)chartWidth=measuredWidth;
  const chart=chartGeom(),svgRoot=svgNode;
  chartRenderCount+=1;
  svgRoot.setAttribute('viewBox',`0 0 ${chart.width} ${chart.height}`);
  svgRoot.innerHTML='';
  const viewerMax=current.series.length?Math.max(...current.series.map(row=>row.viewers)):2000;
  const viewerMin=current.series.length?Math.min(...current.series.map(row=>row.viewers)):0;
  const yMin=Math.max(0,Math.floor((viewerMin-40)/100)*100),yMax=Math.max(yMin+100,Math.ceil((viewerMax+30)/100)*100);
  const chatMax=current.chatPerMinute.length?Math.max(4,...current.chatPerMinute.map(row=>row.count)):4;
  const defs=svg('defs');defs.innerHTML='<linearGradient id="reviewViewerFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#245ce8" stop-opacity=".14"/><stop offset="100%" stop-color="#245ce8" stop-opacity="0"/></linearGradient>';svgRoot.append(defs);
  svgRoot.append(svg('rect',{x:chart.left,y:chart.top,width:chart.width-chart.left-chart.right,height:chart.plotHeight-18,rx:4,fill:'#fbfcfe',stroke:'#edf0f5'}));
  for(let tick=0;tick<=4;tick+=1){
   const value=Math.round(yMax-(yMax-yMin)*tick/4),y=chartYViewer(value,yMin,yMax);
   svgRoot.append(svg('line',{x1:chart.left,y1:y,x2:chart.width-chart.right,y2:y,stroke:'#edf1f6','stroke-width':1}));
   const label=svg('text',{x:chart.left-10,y:y+4,'text-anchor':'end',fill:'#8b9aac','font-size':10});label.textContent=number(value);svgRoot.append(label);
  }
  const viewerLabel=svg('text',{x:chart.left,y:23,fill:'#7b8da4','font-size':10});viewerLabel.textContent='在线人数';svgRoot.append(viewerLabel);
  const chatLabel=svg('text',{x:chart.width-chart.right,y:23,'text-anchor':'end',fill:'#8b9aac','font-size':10});chatLabel.textContent='每分钟弹幕';svgRoot.append(chatLabel);
  const barWidth=Math.max(5,(chart.width-chart.left-chart.right)/Math.max(1,current.chatPerMinute.length)-3);
  current.chatPerMinute.forEach(row=>{
   if(!row.count)return;
   const x=chartX(row.t),y=chartYChat(row.count,chatMax);
   svgRoot.append(svg('rect',{x:x+1.5,y,width:barWidth,height:Math.max(0,chart.plotBottom-y),rx:2,fill:'#c9dcfb','fill-opacity':.72}));
  });
  const segments=lineSegments(current.series);
  if(segments[0]?.length>1){
   const first=segments[0],area=[`${chartX(first[0].t)},${chart.plotBottom}`,...first.map(row=>`${chartX(row.t)},${chartYViewer(row.viewers,yMin,yMax)}`),`${chartX(first.at(-1).t)},${chart.plotBottom}`];
   svgRoot.append(svg('polygon',{points:area.join(' '),fill:'url(#reviewViewerFill)',stroke:'none'}));
  }
  segments.forEach(segment=>{
   if(segment.length<2)return;
   svgRoot.append(svg('polyline',{points:segment.map(row=>`${chartX(row.t)},${chartYViewer(row.viewers,yMin,yMax)}`).join(' '),fill:'none',stroke:'#245ce8','stroke-width':2.2,'stroke-linecap':'round','stroke-linejoin':'round'}));
  });
  current.surges.forEach((surge,index)=>{
   const x=chartX(surge.startMs),right=chartX(surge.peakMs);
    const rect=svg('rect',{x,y:chart.top+2,width:Math.max(7,right-x),height:chart.plotHeight-20,rx:4,fill:current.activeSurge===surge.id?'#aec9f5':'#d5e3fb','fill-opacity':current.activeSurge===surge.id?.96:.72,stroke:current.activeSurge===surge.id?'#6f9be8':'#b9cff2'});
   rect.style.cursor='pointer';rect.dataset.surge=surge.id;svgRoot.append(rect);
    const label=svg('text',{x:x+7,y:chart.top+19,fill:current.activeSurge===surge.id?'#1748b8':'#5579b5','font-size':11,'font-weight':600});label.textContent=String(index+1);svgRoot.append(label);
  });
  current.clips.forEach(clip=>{
   const x=chartX(clip.t);
   svgRoot.append(svg('path',{d:`M ${x-5} ${chart.top-7} L ${x+5} ${chart.top-7} L ${x} ${chart.top+2} Z`,fill:'#f0a43d'}));
  });
  current.recordings.filter(recordingVisible).forEach(record=>{
   const x=chartX(record.startMs),right=chartX(record.endMs);
   svgRoot.append(svg('rect',{x,y:chart.plotBottom+7,width:Math.max(3,right-x),height:7,rx:3.5,fill:'#6c9bf0'}));
  });
  const timeTicks=chart.width<760?4:6;
  for(let tick=0;tick<=timeTicks;tick+=1){
   const ms=current.start+(current.end-current.start)*tick/timeTicks,x=chartX(ms);
   const label=svg('text',{x,y:chart.height-18,'text-anchor':tick===0?'start':tick===timeTicks?'end':'middle',fill:'#8798ab','font-size':10});label.textContent=relative(ms);svgRoot.append(label);
  }
  const playhead=svg('line',{x1:chartX(current.currentMs),y1:chart.top-9,x2:chartX(current.currentMs),y2:chart.plotBottom+18,stroke:'#245ce8','stroke-width':1.5,'stroke-dasharray':'4 4','pointer-events':'none'});playhead.id='reviewPlayhead';svgRoot.append(playhead);
  const dot=svg('circle',{cx:chartX(current.currentMs),cy:chart.top-2,r:3.5,fill:'#245ce8',stroke:'#fff','stroke-width':2,'pointer-events':'none'});dot.id='reviewPlayheadDot';svgRoot.append(dot);
 }
 function updatePlayhead(){
  const line=rootNode?.querySelector('#reviewPlayhead'),dot=rootNode?.querySelector('#reviewPlayheadDot');
  if(!line||!dot)return;
  const x=chartX(current.currentMs);line.setAttribute('x1',x);line.setAttribute('x2',x);dot.setAttribute('cx',x);
 }
 function scrollChat(){
  const rows=[...(rootNode?.querySelectorAll('[data-review-chat]')||[])];if(!rows.length)return;
  let best=rows[0],distance=Infinity;
  rows.forEach(row=>{const delta=Math.abs(Number(row.dataset.reviewChat)-current.currentMs);if(delta<distance){distance=delta;best=row;}});
  best.scrollIntoView({block:'nearest',behavior:'smooth'});
 }
 function tooltipAt(event){
  const svgNode=rootNode.querySelector('[data-review-chart]'),tip=rootNode.querySelector('[data-review-tooltip]');
  if(!svgNode||!tip)return;
  const rect=svgNode.getBoundingClientRect(),chart=chartGeom();
  const x=(event.clientX-rect.left)/rect.width*chart.width;
  if(x<chart.left||x>chart.width-chart.right){tip.hidden=true;return;}
  const ms=chartTime(x),viewer=current.series.slice().sort((a,b)=>Math.abs(a.t-ms)-Math.abs(b.t-ms))[0];
  const bucket=current.chatPerMinute.find(row=>ms>=row.t&&ms<row.t+60000);
  tip.innerHTML=`<b>直播 ${relative(ms)}</b><div><span>在线人数</span><strong>${viewer?number(Math.round(viewer.viewers)):'没有记录'}</strong></div><div><span>这一分钟弹幕</span><strong>${bucket?`${bucket.count} 条`:'没有记录'}</strong></div><div class="review-tip-video">${recordingFor(ms)?'有录像':'无录像'}</div>`;
  tip.style.left=`${clamp(event.clientX-rect.left,92,rect.width-92)}px`;
  tip.style.top=`${Math.max(70,event.clientY-rect.top-8)}px`;
  tip.hidden=false;
 }
 function pageChat(direction){
  const rows=filteredChat();if(!rows.length)return;
  ensureChatWindow(rows);
  if(direction==='older'&&chatWindow.start>0){
   const end=chatWindow.start;chatWindow={query:current.query,start:Math.max(0,end-320),end};
  }else if(direction==='newer'&&chatWindow.end<rows.length){
   const start=chatWindow.end;chatWindow={query:current.query,start,end:Math.min(rows.length,start+320)};
  }else return;
  const list=rootNode.querySelector('.review-chat-list');
  list.innerHTML=renderChat();
  list.scrollTop=direction==='older'?list.scrollHeight:0;
  updateActiveStates();
 }
 function updateFromVideo(video){
  if(programmaticSeek)return;
  const record=videoRecordings().find(item=>item.id===video.dataset.recordId);
  if(!record||!Number.isFinite(video.currentTime))return;
  current.currentMs=clamp(record.startMs+video.currentTime*1000,record.startMs,record.endMs-1);
  syncSelectionFromTime();
  updatePlayhead();
  updateText('[data-review-clock]',`直播 ${relative(current.currentMs)}`);
  updateActiveStates();
  if(current.follow)followChatToCurrent();
 }
 function handleEnded(video){
  const visible=videoRecordings(),index=visible.findIndex(item=>item.id===video.dataset.recordId);
  if(index<0)return;
  const record=visible[index],next=visible[index+1];
  if(next&&next.startMs-record.endMs<=1000){
   jumpTo(next.startMs,{playback:'play'});
   return;
  }
  current.currentMs=record.endMs;
  current.gapNextStartMs=next?.startMs??null;
  syncSelectionFromTime();
  renderChart();updateActiveStates();syncPlayer({play:false});ensurePlayerVisible();
 }
 function onPageClick(event){
  const target=event.target.closest('[data-review-tab],[data-review-chat-page],[data-review-first-clip],[data-review-peak],[data-review-nearest],[data-review-chat],[data-review-clip],[data-review-recording],[data-review-surge-jump],[data-review-surge],[data-review-chart]');
  if(!target||!rootNode.contains(target))return;
  if(target.dataset.reviewTab){updateTab(target.dataset.reviewTab);return;}
  if(target.dataset.reviewChatPage){pageChat(target.dataset.reviewChatPage);return;}
  if(target.hasAttribute('data-review-first-clip')){
   const clip=firstClip();if(clip)jumpTo(clip.t,{playback:'play',tab:'clips',activeClipT:clip.t});
   return;
  }
  if(target.hasAttribute('data-review-peak')){
   if(Number.isFinite(current.summary.peakAt))jumpTo(current.summary.peakAt,{playback:'preserve'});
   return;
  }
  if(target.hasAttribute('data-review-nearest')){jumpTo(Number(target.dataset.startMs),{playback:'play'});return;}
  if(target.dataset.reviewChat){jumpTo(Number(target.dataset.reviewChat),{playback:'preserve',activeChatT:Number(target.dataset.reviewChat)});return;}
  if(target.dataset.reviewClip){const at=Number(target.dataset.reviewClip);jumpTo(at,{playback:'play',activeClipT:at});return;}
  if(target.dataset.reviewRecording){
   const record=current.recordings.find(item=>item.id===target.dataset.reviewRecording);
   if(record)jumpTo(Math.max(current.start,record.startMs),{playback:'play'});
   return;
  }
  const surgeButton=target.closest('[data-review-surge-jump]')||(target.dataset.reviewSurgeJump?target:null);
  if(surgeButton){
   const surge=current.surges.find(item=>item.id===surgeButton.dataset.reviewSurgeJump);
   if(surge)jumpTo(surge.jumpMs,{surgeId:surge.id,playback:'play'});
   return;
  }
  const surgeCard=target.matches('[data-review-surge]')?target:target.closest('[data-review-surge]');
  if(surgeCard){
   const surge=current.surges.find(item=>item.id===surgeCard.dataset.reviewSurge);
   if(surge)jumpTo(surge.jumpMs,{surgeId:surge.id,playback:'play'});
   return;
  }
  const chart=target.matches('[data-review-chart]')?target:target.closest('[data-review-chart]');
  if(chart){
   const rect=chart.getBoundingClientRect(),chartBox=chartGeom(),x=(event.clientX-rect.left)/rect.width*chartBox.width;
   if(x<chartBox.left||x>chartBox.width-chartBox.right)return;
   const surge=current.surges.find(item=>x>=chartX(item.startMs)&&x<=Math.max(chartX(item.startMs)+7,chartX(item.peakMs)));
   if(surge)jumpTo(surge.jumpMs,{surgeId:surge.id,playback:'preserve'});
   else jumpTo(chartTime(x),{playback:'preserve'});
  }
 }
 function onPageInput(event){
  if(!event.target.matches('[data-review-search]'))return;
  current.query=event.target.value;chatWindow=null;
  renderChatList({force:true,preserveScroll:false});
 }
 function onPageChange(event){
  if(!event.target.matches('[data-review-follow]'))return;
  current.follow=event.target.checked;
  if(current.follow){chatWindow=null;renderChatList({force:true,preserveScroll:false});followChatToCurrent();}
 }
 function bindPage(){
  pageController?.abort();pageController=new AbortController();
  const signal=pageController.signal;
  rootNode.addEventListener('click',onPageClick,{signal});
  rootNode.addEventListener('input',onPageInput,{signal});
  rootNode.addEventListener('change',onPageChange,{signal});
  const video=rootNode.querySelector('[data-review-video]');
  if(video){
   video.addEventListener('loadedmetadata',()=>{
    const pending=Number(video.dataset.pendingSeek);
    if(Number.isFinite(pending)){programmaticSeek=true;try{video.currentTime=pending;}catch{programmaticSeek=false;}delete video.dataset.pendingSeek;}
    if(pendingPlayback){pendingPlayback=false;playVideo(video);}
   },{signal});
   video.addEventListener('timeupdate',()=>updateFromVideo(video),{signal});
   video.addEventListener('seeked',()=>{
    if(programmaticSeek){programmaticSeek=false;return;}
    updateFromVideo(video);
   },{signal});
   video.addEventListener('ended',()=>handleEnded(video),{signal});
  }
  const chart=rootNode.querySelector('[data-review-chart]');
  if(chart){
   chart.addEventListener('mousemove',tooltipAt,{signal});
   chart.addEventListener('mouseleave',()=>{const tip=rootNode.querySelector('[data-review-tooltip]');if(tip)tip.hidden=true;},{signal});
  }
  stopChartResizeObserver();
  syncSelectionFromTime();updateTab(current.activeTab);renderChart();updateActiveStates();syncPlayer();
  const shell=rootNode.querySelector('.review-timeline-shell');
  if(shell&&typeof ResizeObserver==='function'){
   chartObservedWidth=chartWidth;
   chartResizeObserver=new ResizeObserver(()=>{
    if(signal.aborted)return;
    if(chartResizeFrame)cancelAnimationFrame(chartResizeFrame);
    chartResizeFrame=requestAnimationFrame(()=>{
     chartResizeFrame=0;
     const chartNode=rootNode?.querySelector('[data-review-chart]');
     const nextWidth=Math.round(chartNode?.getBoundingClientRect().width||0);
     if(signal.aborted||!nextWidth||nextWidth===chartObservedWidth)return;
     chartObservedWidth=nextWidth;
     renderChart();
    });
   });
   chartResizeObserver.observe(shell);
   signal.addEventListener('abort',stopChartResizeObserver,{once:true});
  }
 }
 function stopChartResizeObserver(){
  if(chartResizeFrame)cancelAnimationFrame(chartResizeFrame);
  chartResizeFrame=0;
  chartResizeObserver?.disconnect();
  chartResizeObserver=null;
  chartObservedWidth=0;
 }
 function show(appState,options={}){
  pageController?.abort();pageController=null;
  state=options.state||'ready';payload=options.error||null;
  current=options.data?prepareData(options.data,appState):null;
  chatWindow=null;programmaticSeek=false;pendingPlayback=false;
  return render();
 }
 function mount(appRoot){
  rootNode=appRoot?.querySelector?.('[data-stream-review-root]')||appRoot?.querySelector?.('.stream-review-page');
  if(!rootNode||!current||state!=='ready')return;
  bindPage();
 }
 function debugState(){
  const video=rootNode?.querySelector('[data-review-video]');
  return {
   currentMs:current?.currentMs??null,jumpCount:current?.jumpCount??0,query:current?.query??'',
   follow:current?.follow??false,activeTab:current?.activeTab??'',activeSurge:current?.activeSurge??null,
   activeChatT:current?.activeChatT??null,activeClipT:current?.activeClipT??null,
   chatWindow:chatWindow?{...chatWindow}:null,
   chatRows:rootNode?.querySelectorAll('[data-review-chat]').length??0,
   chart:{...chartGeom(),startMs:current?.start??null,endMs:current?.end??null,renderCount:chartRenderCount},
   video:{paused:video?.paused??null,currentTime:video?.currentTime??null,readyState:video?.readyState??null}
  };
 }
 function clear(){pageController?.abort();stopChartResizeObserver();pageController=null;current=null;state=null;payload=null;rootNode=null;chatWindow=null;chartWidth=0;}
 return {show,mount,clear,prepareData,renderSurges,debugState};
});
