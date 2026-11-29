window.QingchangPerformancePage=(()=>{
 const M=window.QingchangPerformanceReport;
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function autoPrefillDraft(draft={},context={}){
  const next={...draft},processes=Array.isArray(context.processes)?context.processes:[];
  if(!(Number(next.pid)>0)){
   const game=processes.find(item=>/^DeltaForce/i.test(String(item?.name||'')))||processes.find(item=>/三角洲|DeltaForce/i.test(String(item?.name||item?.path||'')));
   if(game&&Number.isInteger(Number(game.pid))&&Number(game.pid)>0)next.pid=Number(game.pid);
  }
  const monitor=context.monitor||{},viewport=context.viewport||{},displays=Array.isArray(monitor.displays)?monitor.displays:[];
  if(!String(next.resolution||'').trim()){
   const preferred=displays.find(item=>String(item.id)===String(monitor.config?.displayId))||displays[0];
   if(preferred?.label&&/×|x/i.test(String(preferred.label)))next.resolution=String(preferred.label).trim();
   else if(Number(viewport.width)>0&&Number(viewport.height)>0){
    const scale=Number(viewport.devicePixelRatio)>0?Number(viewport.devicePixelRatio):1;
    next.resolution=`${Math.round(Number(viewport.width)*scale)} × ${Math.round(Number(viewport.height)*scale)}`;
   }
  }
  if(!String(next.graphics||'').trim()){
   const gpu=monitor.hardware?.gpu?.name||monitor.gpu?.name||context.optimization?.gpus?.[0];
   if(gpu)next.graphics=String(gpu).trim();
  }
  if(!String(next.scene||'').trim())next.scene='当前游戏画面';
  return next;
 }
 function conclusion(comparison){
  if(!comparison)return {tone:'neutral',title:'还没有两次完成采样',detail:'先采集优化前，改一项设置，再回到同一画面采集优化后。'};
  if(comparison.warnings?.length)return {tone:'warn',title:'两次测试条件不一致，先别下结论',detail:comparison.warnings[0]};
  const row=key=>(comparison.rows||[]).find(item=>item.key===key);
  const fps=row('fps'),low=row('low1'),drop=row('dropRateMax');
  if(!Number.isFinite(fps?.before)||!Number.isFinite(fps?.after))return {tone:'neutral',title:'样本还不够，暂时看不出效果',detail:'请在有游戏画面和有效帧率的场景下重新采样。'};
  const delta=Number(fps.delta)||0,abs=Math.abs(delta);
  if(abs<1)return {tone:'neutral',title:'平均帧率变化不大',detail:'这次调整没有带来明显的平均帧率变化，可以再观察 1% Low 和实际卡顿感。'};
  const lowText=Number.isFinite(low?.delta)?`，1% Low ${low.delta>0?'提高':'下降'} ${Math.abs(low.delta).toFixed(1)} FPS`:'';
  const dropText=drop&&Number.isFinite(drop.before)&&Number.isFinite(drop.after)&&drop.after<drop.before?'，推流掉帧峰值下降':'';
  return delta>0
   ?{tone:'better',title:`平均帧率提高 ${abs.toFixed(1)} FPS`,detail:`这次调整在该场景下表现更好${lowText}${dropText}。仍要结合实际画面和多次对局复核。`}
   :{tone:'warn',title:`平均帧率下降 ${abs.toFixed(1)} FPS`,detail:`这次调整在该场景下没有变快${lowText}。建议恢复后再测一次，确认不是对局负载波动。`};
 }
 function create({api,toast,repaint,getContext}){
  let value={running:false,reports:[]},processes=[],busy=false,loaded=false,beforeId='',afterId='',error='';
  const draft={pid:0,seconds:60,label:'',scene:'',resolution:'',graphics:'',changes:''};
  function select(){const reports=value.reports||[];if(!reports.some(x=>x.id===beforeId&&x.stage==='before'))beforeId=reports.find(x=>x.stage==='before')?.id||'';if(!reports.some(x=>x.id===afterId&&x.baselineId===beforeId))afterId=reports.find(x=>x.stage==='after'&&x.baselineId===beforeId)?.id||'';return {before:reports.find(x=>x.id===beforeId),after:reports.find(x=>x.id===afterId)};}
  function update(next){const old=value;value={...value,...next};select();if(next.reports||old.running!==value.running||old.preparing!==value.preparing||old.lastError!==value.lastError)repaint();else paintProgress();}
  api.onPerformanceUpdate(update);
  document.addEventListener('input',event=>{const key=event.target.dataset.performanceDraft;if(key)draft[key]=event.target.value;});
  document.addEventListener('change',event=>{const choice=event.target.dataset.performanceChoice;if(!choice)return;if(choice==='before'){beforeId=event.target.value;afterId='';const b=select().before;if(b){for(const key of ['scene','resolution','graphics'])draft[key]=b.context?.[key]||'';draft.seconds=b.requestedSeconds;}}else afterId=event.target.value;repaint();});
  function paintProgress(){const node=document.querySelector('[data-performance-progress]');if(!node)return;const c=value.capture;node.querySelector('strong').textContent=value.preparing?'正在启动采集…':c?`${c.label} · ${Math.min(c.seconds,Math.floor(c.elapsedMs/1000))} / ${c.seconds} 秒`:'尚未开始采样';node.querySelector('progress').value=c?Math.min(100,c.elapsedMs/(c.seconds*10)):0;node.querySelector('small').textContent=c?`${c.game} · 已收到 ${c.frames} 个帧记录；最小化轻场仍继续采样。`:'先保持相同游戏场景，采集优化前数据。';}
  async function refresh(){if(busy)return;busy=true;repaint();try{const [s,p,optimization,monitor]=await Promise.all([api.performanceStatus(),Promise.resolve(api.monitorProcesses?.()).catch(()=>[]),Promise.resolve(api.optimizationInfo?.()).catch(()=>null),Promise.resolve(api.monitorStatus?.()).catch(()=>null)]);value=s;processes=Array.isArray(p)?p:[];Object.assign(draft,autoPrefillDraft(draft,{processes,optimization,monitor,viewport:globalThis.screen||{}}));select();loaded=true;error='';}catch(e){error=e.message;}finally{busy=false;repaint();}}
  async function action(act,target){if(busy)return;busy=true;error='';repaint();try{
   if(act==='performance-refresh'){busy=false;return refresh();}
   if(act==='performance-before'||act==='performance-after'){
    const context=getContext();const config={stage:act==='performance-before'?'before':'after',pid:Number(draft.pid),seconds:Number(draft.seconds),baselineId:act==='performance-after'?beforeId:'',label:draft.label,context:{...context,scene:draft.scene,resolution:draft.resolution,graphics:draft.graphics,changes:draft.changes}};
    update(await api.startPerformanceCapture(config));
   }
   if(act==='performance-finish')update(await api.finishPerformanceCapture());
   if(act==='performance-cancel')update(await api.cancelPerformanceCapture());
   if(act==='performance-retry')update(await api.retryPerformanceSave());
   if(act==='performance-delete'){const accepted=await window.QingchangDialogs.confirm({title:'删除这份本地采样？',message:'只会删除这一个优化前后对比采样，不会改动游戏或直播设置。',confirmLabel:'删除采样',cancelLabel:'取消',danger:true});if(accepted)update(await api.removePerformanceReport(target.dataset.id));}
   if(act==='performance-html'||act==='performance-json'){const result=await api.exportPerformanceReport(beforeId,afterId,act==='performance-html'?'html':'json');if(!result.canceled)toast('优化对比报告已导出到本机');}
  }catch(e){error=e.message;toast(error,true);}finally{busy=false;repaint();}}
  function render(){const {before,after}=select(),disabled=busy||value.running?'disabled':'',reports=value.reports||[],comparison=before&&after?M.compare(before,after):null,verdict=conclusion(comparison);
   const option=x=>`<option value="${esc(x.id)}" ${x.id===(x.stage==='before'?beforeId:afterId)?'selected':''}>${esc(x.label)} · ${new Date(x.startedAt).toLocaleString('zh-CN',{hour12:false})}</option>`;
   const reportCard=(r,label)=>`<section class="performance-snapshot ${label==='优化后'?'is-after':''}"><span>${label}</span>${r?`<h3>${esc(r.label)}</h3><p>${esc(r.game?.name)} · ${(r.durationMs/1000).toFixed(1)} 秒</p><p>${esc(r.context?.scene||'场景未填写')} / ${esc(r.context?.resolution||'分辨率未填写')}</p><p>直播来源：${esc(M.sourceLabel(r.context?.liveSource))}</p><small>帧记录 ${r.coverage?.frames||0} · 帧覆盖 ${r.coverage?.frameSeconds||0} 秒 · 推流 ${r.coverage?.liveSamples||0} 组</small>${r.coverage?.obs?`<p>OBS 有效区间：渲染 ${M.number(r.coverage.obs.render?.seconds)} 秒／编码 ${M.number(r.coverage.obs.encoding?.seconds)} 秒／网络 ${M.number(r.coverage.obs.network?.seconds)} 秒</p>`:""}<p>修改记录：${esc(r.context?.changes||'未填写')}</p>`:`<h3>等待${label}采样</h3><p>${label==='优化前'?'保持实际对局场景，记录当前表现。':'调整设置后，回到相同场景再次采样。'}</p>`}</section>`;
   return `<div class="performance-workspace"><section class="card performance-capture"><div class="card-head"><div><h2>优化前后对比</h2><p>先记录，再调整，最后复测。不会自动应用任何优化。</p></div><button class="btn sm" data-act="performance-refresh" ${disabled}>刷新进程与历史</button></div>${error||value.lastError?`<div class="notice warn">${esc(error||value.lastError)}</div>`:''}${value.unsaved?'<div class="notice warn">采样结果尚未保存，请重试。<button class="btn sm" data-act="performance-retry">重试保存</button></div>':''}<p class="optimize-help">采样直播来源：<b>${esc(M.sourceLabel(value.capture?.liveSource??getContext().liveSource))}</b>。${value.running?'本次来源已固定，设置变更用于下次采样。':''}<button class="btn quiet sm" data-act="workflow-tool" data-tool="setup">连接与来源设置</button></p><div class="performance-environment"><span>已自动读取</span><b>${esc(draft.resolution||'分辨率待读取')}</b><b>${esc(draft.graphics||'显卡待读取')}</b><b>${esc(processes.find(x=>Number(x.pid)===Number(draft.pid))?.name||'游戏进程待启动')}</b></div><div class="performance-form"><label>游戏进程<select class="select" data-performance-draft="pid" ${disabled}><option value="0">自动识别三角洲</option>${processes.map(x=>`<option value="${x.pid}" ${Number(draft.pid)===Number(x.pid)?'selected':''}>${esc(x.name)} · ${x.pid}</option>`).join('')}</select></label><label>采样时长<select class="select" data-performance-draft="seconds" ${disabled}>${[30,60,120].map(n=>`<option value="${n}" ${Number(draft.seconds)===n?'selected':''}>${n} 秒${n===60?'（建议）':''}</option>`).join('')}</select></label><label>采样名称<input class="input" data-performance-draft="label" maxlength="80" value="${esc(draft.label)}" placeholder="留空则自动命名" ${disabled}></label><label>游戏场景<input class="input" data-performance-draft="scene" maxlength="120" value="${esc(draft.scene)}" placeholder="例如：训练场同一路线" ${disabled}></label><label>分辨率<input class="input" data-performance-draft="resolution" maxlength="80" value="${esc(draft.resolution)}" placeholder="自动读取后可修改" ${disabled}></label><label>显卡 / 画质<input class="input" data-performance-draft="graphics" maxlength="160" value="${esc(draft.graphics)}" placeholder="自动读取显卡，可补充画质" ${disabled}></label><label class="performance-form-wide">本次修改记录<input class="input" data-performance-draft="changes" maxlength="500" value="${esc(draft.changes)}" placeholder="手动记录修改项；优化前可填原始状态" ${disabled}></label></div><div class="performance-capture-actions"><button class="btn primary" data-act="performance-before" ${disabled}>采集优化前</button><button class="btn" data-act="performance-after" ${disabled||!before?'disabled':''}>采集优化后</button><span>优化后采样将关联下方选中的基准。</span></div><div class="performance-progress" data-performance-progress><strong>${value.preparing?'正在启动采集…':value.capture?`${esc(value.capture.label)} · ${Math.min(value.capture.seconds,Math.floor(value.capture.elapsedMs/1000))} / ${value.capture.seconds} 秒`:'尚未开始采样'}</strong><progress max="100" value="${value.capture?Math.min(100,value.capture.elapsedMs/(value.capture.seconds*10)):0}"></progress><small>${value.capture?`${esc(value.capture.game)} · 已收到 ${value.capture.frames} 个帧记录`:'打开游戏后直接点“采集优化前”，默认采 60 秒。'}</small>${value.running?'<div><button class="btn sm" data-act="performance-finish">提前结束并保存</button><button class="btn sm" data-act="performance-cancel">取消，不保存</button></div>':''}</div></section>
   <section class="card performance-results"><div class="card-head"><div><h2>对比报告</h2><p>本机保留最近 20 份采样；随加密备份保存。</p></div><div class="performance-exports"><button class="btn sm" data-act="performance-html" ${!comparison||busy?'disabled':''}>导出网页报告</button><button class="btn sm" data-act="performance-json" ${!comparison||busy?'disabled':''}>导出 JSON</button></div></div><div class="performance-selectors"><label>优化前基准<select class="select" data-performance-choice="before" ${disabled}>${reports.some(x=>x.stage==='before')?reports.filter(x=>x.stage==='before').map(option).join(''):'<option>尚无优化前采样</option>'}</select></label><label>对应优化后采样<select class="select" data-performance-choice="after" ${disabled}>${reports.some(x=>x.stage==='after'&&x.baselineId===beforeId)?reports.filter(x=>x.stage==='after'&&x.baselineId===beforeId).map(option).join(''):'<option>尚无对应的优化后采样</option>'}</select></label></div><div class="performance-snapshots">${reportCard(before,'优化前')}${reportCard(after,'优化后')}</div>
   ${comparison?`<div class="performance-conclusion is-${verdict.tone}"><b>${esc(verdict.title)}</b><span>${esc(verdict.detail)}</span></div><div class="performance-table-wrap"><table class="performance-table"><thead><tr><th>指标</th><th>优化前</th><th>优化后</th><th>变化</th></tr></thead><tbody>${comparison.rows.map(x=>`<tr><td>${x.label}<small>${x.unit}</small></td><td>${M.number(x.before,x.digits)}</td><td>${M.number(x.after,x.digits)}</td><td class="trend-${x.trend}">${x.delta===null?'不可比较':`${x.delta>0?'+':''}${M.number(x.delta,x.digits)}${x.percent===null?'':` <small>${x.percent>0?'+':''}${M.number(x.percent)}%</small>`}`}</td></tr>`).join('')}</tbody></table></div><details class="qc-collapse performance-method"><summary>查看统计口径与限制</summary>${comparison.warnings.length?`<div class="notice warn performance-caveats">${comparison.warnings.map(esc).join('<br>')}</div>`:''}<p class="optimize-help">以下仅描述两次采样差异；负载、温度和码率不按高低直接判断优劣。OBS 渲染帧率不是观众端帧率；跳帧数量是有效采样区间增量之和，比例按总帧数加权。编码输出计数可能包含其他输出，断线／重置空段不补零。</p></details>`:`<div class="performance-conclusion is-neutral"><b>${esc(verdict.title)}</b><span>${esc(verdict.detail)}</span></div><p class="performance-empty">完成两次采样后，显示指标差异和曲线。当前缺少的数据不会填成零。</p><details class="qc-collapse performance-method"><summary>查看统计口径与限制</summary><p class="optimize-help">以下仅描述两次采样差异；负载、温度和码率不按高低直接判断优劣。OBS 渲染帧率不是观众端帧率；跳帧数量是有效采样区间增量之和，比例按总帧数加权。编码输出计数可能包含其他输出，断线／重置空段不补零。</p></details>`}
   ${before?`<div class="performance-charts"><div class="performance-chart"><h3>游戏 FPS</h3><span>蓝色：优化前　绿色：优化后</span>${M.chart(before,after,'fps')}</div><div class="performance-chart"><h3>帧时间（ms）</h3><span>空段表示无样本</span>${M.chart(before,after,'frameMs')}</div></div>`:''}<details class="performance-history"><summary>管理采样历史（${reports.length}）</summary>${reports.map(x=>`<div><span>${esc(x.label)} · ${x.stage==='before'?'优化前':'优化后'} · ${new Date(x.startedAt).toLocaleString('zh-CN',{hour12:false})}</span><button class="btn sm" data-act="performance-delete" data-id="${esc(x.id)}" ${disabled}>删除</button></div>`).join('')}</details>${!loaded?'<p class="optimize-help">点击“刷新进程与历史”读取本机采样。</p>':''}</section></div>`;
  }
  return {render,refresh,action};
 }
 return {create,autoPrefillDraft,conclusion};
})();
