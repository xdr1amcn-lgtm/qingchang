(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./preflight-model'):root.QingchangPreflightModel,typeof module==='object'&&module.exports?require('./ui-icons'):root.QingchangIcons);if(typeof module==='object'&&module.exports)module.exports=api;else root.QingchangPreflightView=api;})(typeof globalThis!=='undefined'?globalThis:this,(M,Icons)=>{
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),num=(v,d=1)=>Number.isFinite(v)?v.toFixed(d):'—';
 const arrow='<span aria-hidden="true">›</span>';
 function metric(label,value,unit,note,flag=''){const available=Number.isFinite(value);return `<div class="diagnostic-metric"><div class="diagnostic-metric-label"><span>${label}</span>${flag?`<small>${flag}</small>`:''}</div><div class="diagnostic-metric-value"><b>${available?num(value,label==='探测无回应'?1:1):'—'}</b>${available?`<span>${unit}</span>`:''}</div><p>${note}</p></div>`;}
 function advice(title,detail,action=''){return `<div class="diagnostic-advice-row"><span class="diagnostic-advice-symbol" aria-hidden="true">${Icons.icon('chevron')}</span><div><b>${title}</b><p>${detail}</p></div>${action}</div>`;}
 function summary(level,label,title,detail,extra='',symbol='info'){return `<section class="diagnosis-summary ${level}"><span class="diagnostic-symbol" aria-hidden="true">${Icons.icon(level==='ready'?'check':level==='warn'?'warning':symbol)}</span><div class="summary-copy"><div class="diagnostic-summary-label">${label}</div><h2>${title}</h2><p>${detail}</p></div>${extra}</section>`;}
 function returnButton(origin){return `<button class="btn sm diagnostic-return" data-act="workflow-return-diagnostic">${origin==='prepare'?'回到开播准备':origin==='live'?'回到直播中':'回到工具总览'} ${arrow}</button>`;}
 function networkResult({net,upload,now=Date.now(),origin='tools'}){
  const s=M.networkSummary(net.samples),assessment=M.networkAssessment(net,upload.mbps,upload.at,now),speed=M.uploadAssessment(upload.mbps,upload.at,now);
  const uploadKnown=speed.level!=='pending',fresh=net.at&&now>=net.at&&now-net.at<=15*60000;
  let title=assessment.title,detail=assessment.detail,level=assessment.level==='green'?'ready':assessment.level==='warn'?'warn':'pending',label=net.completed?'本次检测建议':'尚未完成检测';
  if(net.running){level='pending';label=net.stopping?'正在停止':net.phase==='upload'?'正在检测上传速度':'正在检测连接波动';title=net.stopping?'等待当前请求结束':net.phase==='upload'?'正在测量上传速度':`连接波动检测 · ${s.sent} / ${net.seconds} 次`;detail=net.progress||'请保持当前网络连接，检测完成后会显示结论。';}
  else if(net.error){level='warn';label='检测未完成';title='本次检测未完成，请重试';detail=net.error+'。未完成的结果不计为通过。';}
  else if(net.at&&!fresh){level='pending';label='上次检测已过期';title='请重新检测网络';detail='上次连接检测已超过 15 分钟。下方保留历史读数，本次准备不会将它计为通过。';}
  else if(!net.samples.length&&!uploadKnown){label='尚未检测';title='先确认网络，再准备开播';detail='一次检查上传速度和连接波动；连接探测约需 30～60 秒，上传测速另需少量时间，结束后直接给出结论和建议。';}
  else if(net.samples.length&&!net.completed&&!net.running){label='本次检测未完成';detail+=' 本次探测已停止或尚未完成，请复测。';}
  const before=!net.running&&!net.samples.length&&!uploadKnown&&!net.error;
  const hints=before?advice('暂停与直播无关的大文件上传','保留平时开播会运行的软件，暂停网盘同步和临时上传任务。')+advice('使用准备开播时的连接方式','准备使用网线直播，就接好网线再测；检测期间避免切换网络。')+advice('如果已经开播，留意测速占用','上传测速会短暂占用上行带宽，建议在正式开播前进行。'):
   net.running?advice('正在检测，请保持当前网络连接','可停止检测或离开页面；停止后的部分样本不会显示为整体通过。'):
   (speed.code==='below-minimum'||speed.code==='upload-margin'?advice('先减少同时上传的任务','暂停网盘同步、文件上传，也检查同一网络下其他设备是否占用上行带宽。')+advice('优先使用有线连接','如果已经使用网线，可继续检查路由器和网络套餐的上传能力。'):'')+
   (s.failed||s.jitter>20?advice('更换探测目标后复测','公共目标也可能限制 Ping。无回应不是直播链路丢包率，请结合实际推流观察。'):'')+
   advice('开播后再观察实际推流','公共探测点平稳，不等于直播平台线路一定正常；开播后继续留意码率与推流帧率。',returnButton(origin));
  return `${summary(level,label,esc(title),esc(detail),'',net.running?'activity':net.at&&!fresh?'clock':'network')}<section class="diagnostic-metrics" aria-label="网络关键指标">${metric('上传速度',uploadKnown?upload.mbps:null,'Mbps','30 Mbps 最低，50 Mbps 更合适',speed.code==='upload-margin'?'余量偏少':'')}${metric('连接波动',s.jitter,'ms','相邻成功探测延迟的变化')}${metric('平均延迟',s.avg,'ms','到所选探测目标的往返时间')}${metric('探测无回应',s.lossPercent,'%','探测未收到回应的比例')}</section><section class="diagnostic-next"><div class="diagnostic-section-head"><h2>${before?'检测前准备':net.running?'检测进度':'建议怎么做'}</h2><span>${net.samples.length?`收到 ${s.received} / ${s.sent} 次回应`:before?'保持平时开播使用的网络环境':'按实际情况调整，之后重新检测'}</span></div>${hints}</section>`;
 }
 function network(data){
  const {net,upload,origin='tools'}=data,busy=net.running;
  return `<div class="diagnostic-page" data-diagnostic-page="network"><header class="diagnostic-heading"><div><h1>网络诊断</h1><p>看看上传够不够快，开播时连接稳不稳。</p></div><div class="diagnostic-heading-actions">${returnButton(origin)}<button class="btn primary" data-act="${busy?'preflight-network-stop':'preflight-network-complete'}" ${net.stopping?'disabled':''}>${busy?net.stopping?'正在停止…':'停止检测':net.samples.length?'重新检测':'开始检测'}</button></div></header><div data-network-status>${networkResult(data)}</div><section class="diagnostic-settings"><div class="diagnostic-section-head"><h2>检测设置</h2><span>本次检测使用以下目标和时长</span></div><div class="diagnostic-settings-row"><label>探测目标<select class="select" data-preflight="target" ${busy?'disabled':''}><option value="alibaba" ${net.target==='alibaba'?'selected':''}>阿里公共 DNS · 223.5.5.5</option><option value="cloudflare" ${net.target==='cloudflare'?'selected':''}>Cloudflare · 1.1.1.1</option></select><small>${net.target==='alibaba'?'阿里提供的国内公共 DNS 地址':'Cloudflare 提供的公共 DNS 地址'}，只用来测连接，不会改电脑 DNS。</small></label><label>连接波动检测<select class="select" data-preflight="seconds" ${busy?'disabled':''}><option value="30" ${net.seconds===30?'selected':''}>30 次 · 约 30 秒</option><option value="60" ${net.seconds===60?'selected':''}>60 次 · 约 60 秒</option></select><small>上传测速另需少量时间。</small></label></div><div class="diagnostic-secondary-actions"><button class="btn sm" data-act="preflight-network-start" ${busy?'disabled':''}>只复测连接波动</button><button class="btn sm" data-act="preflight-network-export" ${busy||!net.samples.length?'disabled':''}>导出诊断报告</button></div></section><details class="preflight-explainer diagnostic-explainer diagnostic-network-privacy"><summary>查看测速说明</summary><p>上传测速会连接 Cloudflare，并发送约 12 MB 测试数据。对方可能看到这台电脑的公网 IP，处理地区与保存方式由 Cloudflare 的实际规则决定。</p><p>连接探测只向所选公共目标发送小型 Ping 请求；不会发送账号、截图、录音或账目。探测目标不会修改电脑 DNS。</p></details><details class="preflight-explainer diagnostic-explainer"><summary>查看检测标准</summary><p>上传速度沿用轻场的产品建议：30 Mbps 最低门槛，50 Mbps 及以上更合适，并非平台统一标准。这里测的是上传速度，不是宽带套餐的下载速度。</p><p>连接波动大于 20 ms 或出现无回应时建议复测。无回应比例不是直播链路丢包率；公共目标正常，也不代表实际推流线路正常。</p>${net.samples.length?`<div class="preflight-ping-chart" aria-label="逐次探测记录，橙色表示无回应">${net.samples.map((x,i)=>`<span class="${x.ok?'':'failed'}" style="height:${x.ok?Math.min(100,Math.max(8,x.rttMs/Math.max(1,M.networkSummary(net.samples).max)*100)):100}%" title="第 ${i+1} 次：${x.ok?num(x.rttMs)+' ms':esc(x.reason||'无回应')}"></span>`).join('')}</div>`:''}</details><p class="diagnostic-footnote">${net.completed?'检测结果在 15 分钟内用于准备汇总；网络环境变化后请重新检测。':'未检测和未完成的结果会保留为待确认，不会显示通过。'}</p></div>`;
 }
  const soundMethod=value=>({none:'未发现明确缺陷 · none',dehum:'持续嗡声或稳定音调 · dehum',declick:'反复脉冲或噼啪声 · declick',dewind:'风噪 · dewind',deesser:'高频嘶声 · deesser',omlsa:'持续背景声 · omlsa',wiener:'持续背景声 · wiener',dereverb:'混响 · dereverb'})[value]||'未分类';
  const soundMethodText=value=>({none:'未发现明确缺陷',dehum:'持续嗡声或稳定音调',declick:'反复脉冲或噼啪声',dewind:'风噪',deesser:'高频嘶声',omlsa:'持续背景声',wiener:'持续背景声',dereverb:'混响'})[value]||'没判断出类型';
  const soundDb=value=>Number.isFinite(value)?`${value.toFixed(1)} dB`:'—';
  const soundDbfs=value=>Number.isFinite(value)?`${value.toFixed(1)} dBFS`:'—';
  function soundFindingTiming(analysis,code){
   const quiet=analysis?.quiet,speech=analysis?.speech,quietActive=Number(quiet?.rmsDb)>-55;
   const atLeast=(value,min)=>typeof value==='number'&&Number.isFinite(value)&&value>=min,above=(value,min)=>typeof value==='number'&&Number.isFinite(value)&&value>min;
   const quietSignal=code==='hum'?quietActive&&(atLeast(quiet?.scores?.humLevel,-50)||atLeast(quiet?.scores?.toneLevel,-50)):code==='clicks'?above(quiet?.scores?.click,1):code==='wind'?quietActive&&(above(quiet?.scores?.wind,.1)||(atLeast(quiet?.lowBandShare,.35)&&Number.isFinite(quiet?.scores?.snr)&&Number(quiet?.scores?.snr)<25)):false;
   const speechSignal=code==='hum'?atLeast(speech?.scores?.humLevel,-50)||atLeast(speech?.scores?.toneLevel,-50):code==='clicks'?above(speech?.scores?.click,1):code==='wind'?above(speech?.scores?.wind,.1)||(atLeast(speech?.lowBandShare,.35)&&Number.isFinite(speech?.scores?.snr)&&Number(speech?.scores?.snr)<25):false;
   if(quietSignal&&speechSignal)return '没说话时和说话时都';
   if(quietSignal)return '没说话时';
   if(speechSignal)return '说话时';
   return '';
  }
  function soundConfirmationHint(audio,{cached=false}={}){
   if(!audio?.url)return cached?'原始录音已清除，先重新试音。':audio?.result?'暂无原始录音，请重新试音。':'';
   if(audio.listenState==='noise')return '调整后重新试音';
   const complete=audio.result?.completed&&Number(audio.result?.seconds)>=9.5,issues=audio.result?.issues||[];
   const canUnlockAfterListening=Boolean(audio.result&&complete&&!issues.length&&!audio.analysis?.recommendDelay);
   if(!canUnlockAfterListening)return '可以先听录音，调整后再试一次';
   return audio.fullRecordingPlayed?'整段录音已听完，可以确认。':'听完整段录音后就能确认';
  }
  function soundPlaybackStatus(audio){
   const played=audio?.fullRecordingPlayed===true,coverage=Number(audio?.fullRecordingCoverage)||0,duration=Number(audio?.fullRecordingDuration)||Number(audio?.result?.seconds)||10;
   if(played&&audio?.listenState!=='noise')return '整段录音已听完，可以确认。';
   return '听完整段录音后就能确认';
  }
  function soundPlaybackDetail(audio){
   const played=audio?.fullRecordingPlayed===true,coverage=Number(audio?.fullRecordingCoverage)||0,duration=Number(audio?.fullRecordingDuration)||Number(audio?.result?.seconds)||10;
   if(audio?.listenState==='noise')return '本次已记录杂音并锁定，必须重新完成试音。';
   if(played)return `已覆盖完整原始录音（${num(duration,1)} 秒）。`;
   if(coverage>.01)return `已覆盖 ${num(Math.min(coverage,duration),1)} / ${num(duration,1)} 秒；拖动跳过的区间需要补听。`;
   return '尚未播放本次原始录音；只播放定位片段不算。';
  }
  const itemFindings=(findings,rows)=>rows||`<div class="diagnostic-analysis-clear">${Icons.icon('check')}<div><b>${findings.some(item=>item.significant)?'请按建议处理后再试音':'没有明确的持续杂音证据'}</b><p>本机分析没发现明显的持续杂音，但仍要播放原始录音确认。</p></div></div>`;
  function sound(data){
   const {audio,devices,deviceId,origin='tools',soundCheck,now=Date.now()}=data,active=['connecting','quiet','speak'].includes(audio.phase),analyzing=audio.phase==='analyzing';
   const cached=!active&&!analyzing&&soundCheck&&now>=soundCheck.at&&now-soundCheck.at<=15*60000&&(!deviceId||soundCheck.deviceId===deviceId)&&(!soundCheck.usingDefault||soundCheck.groupId&&devices.some(d=>d.deviceId==='default'&&d.groupId===soundCheck.groupId))?soundCheck:null;
   const result=audio.result||cached?.result,issues=result?.issues||cached?.issues||[],complete=result?result.completed&&result.seconds>=9.5:!!cached&&cached.seconds>=9.5;
   const analysis=audio.result?audio.analysis:cached?.analysis||null,analysisError=audio.result?audio.analysisError:cached?.analysisError||'',listenState=audio.result?audio.listenState:cached?.listenState||'';
   const expired=!!audio.result&&Number.isFinite(audio.at)&&(now<audio.at||now-audio.at>15*60000),fullRecordingPlayed=audio.result?audio.fullRecordingPlayed===true:false,retestLocked=listenState==='noise',needsRetest=retestLocked||analysis?.recommendDelay===true||(!audio.result&&cached?.requiresRetest===true),confirmed=listenState==='clean'&&!needsRetest;
   const title=active?audio.phase==='connecting'?'正在连接麦克风':audio.phase==='quiet'?'先保持安静，采集 3 秒环境声音':'现在正常说话，继续 7 秒':analyzing?'正在本机分析声音':audio.error?'麦克风需要检查':expired?'试音结果已过期，请重新试音':result||cached?!complete?'本次试音未完成，请重新检测':retestLocked?'已记录听到杂音，请复测':analysis?.recommendDelay?'建议调整后再开播':issues.length?'声音需要调整，建议处理后复测':analysis?.uncertain?'背景声较明显，请回听确认':confirmed?'试听确认通过':'请试听原始录音后确认':'先听清自己的声音，再准备开播';
   const detail=active?'不会把麦克风声音回放到扬声器，试音结束后可主动试听。':analyzing?'安静段与说话段已分别交给本机分析；不会上传录音，请稍候。':audio.error||(expired?'上次试音已超过有效时间，下方保留历史读数；请重新试音后再用于本次准备。':!result&&!cached?'先安静 3 秒，再正常说话 7 秒。分析只提供线索，完成后必须播放原始录音确认。':retestLocked?'你已确认听到杂音，本次试音已锁定。请调整麦克风位置、增益、线材或环境噪声，重新完成 10 秒试音并播放完整录音后再确认。':analysis?.recommendDelay?`${analysis.summaryDetail||'本机分析建议调整后再开播。'}${issues.length?` 电平检查同时提示：${issues.join(' ')}`:''}`:issues.length?issues.join(' '):analysis?.uncertain?analysis.summaryDetail:confirmed?'你已试听原始录音并确认正常；输入环境变化后仍需重新试音。':analysisError?`${analysisError}。请直接播放原始录音确认；本机分析没做完，不能自动算通过。`:'本机分析没发现明确的持续杂音，但“没发现”不等于没有杂音；请播放原始录音确认。');
   const level=active||analyzing||expired?'pending':audio.error||issues.length||needsRetest?'warn':confirmed?'ready':'pending';
   const clips=new Map((audio.clips||[]).map(x=>[String(x.id),x])),findings=Array.isArray(analysis?.findings)?analysis.findings:[],analysisStatus=analysis?`${analysis.engine?.name||'本机分析'} ${analysis.engine?.version||''}`:analysisError?'本机分析未完成':'等待试音完成';
   const findingRows=findings.map(item=>{const clip=clips.get(String(item.clipId||''));return `<div class="diagnostic-finding is-${esc(item.severity||'info')}"><span class="diagnostic-finding-mark" aria-hidden="true">${Icons.icon(item.significant?'warning':'info')}</span><div><b>${esc(item.title)}</b><p>${esc(item.detail)}</p>${clip?`<div class="diagnostic-clip"><div><span>${esc(clip.label)} · ${Number(clip.start).toFixed(1)}–${Number(clip.end).toFixed(1)} 秒</span><small>原始录音片段，未降噪</small></div><audio controls preload="metadata" src="${esc(clip.url)}"></audio></div>`:item.clipId?`<p class="diagnostic-clip-unavailable">本次只有摘要，原始片段需重新试音后回听。</p>`:''}</div></div>`;}).join('');
   const analysisPanel=result?`<section class="diagnostic-analysis"><div class="diagnostic-section-head"><h2>本机分析</h2><span>${esc(analysisStatus)}</span></div><p class="diagnostic-analysis-note">分析结果只提供线索，不是开播结论；选中降噪方案或“未发现缺陷”都不能代替原始录音试听。</p>${analyzing?'<div class="diagnostic-analysis-pending">正在分别分析安静 3 秒和说话 7 秒…</div>':analysis?`<div class="diagnostic-analysis-segments"><div><span>安静 3 秒</span><b>${esc(soundMethodText(analysis.quiet?.method))}</b></div><div><span>说话 7 秒</span><b>${esc(soundMethodText(analysis.speech?.method))}</b></div></div>${itemFindings(findings,findingRows)}<details class="diagnostic-analysis-details"><summary>查看分段评分与限制</summary><div><span>安静段分类</span><b>${esc(soundMethod(analysis.quiet?.method))}</b></div><div><span>安静段电平</span><b>${soundDb(analysis.quiet?.rmsDb)}</b></div><div><span>安静段持续背景线索</span><b>${soundDb(analysis.quiet?.scores?.snr)}</b></div><div><span>说话段分类</span><b>${esc(soundMethod(analysis.speech?.method))}</b></div><div><span>说话段电平</span><b>${soundDb(analysis.speech?.rmsDb)}</b></div><div><span>说话段持续背景线索</span><b>${soundDb(analysis.speech?.scores?.snr)}</b></div><div><span>安静段嗡声线索</span><b>${soundDb(analysis.quiet?.scores?.humLevel)}</b></div><div><span>说话段嗡声线索</span><b>${soundDb(analysis.speech?.scores?.humLevel)}</b></div><div><span>安静段脉冲</span><b>${Number(analysis.quiet?.scores?.click||0).toFixed(1)} 次/秒</b></div><div><span>说话段脉冲</span><b>${Number(analysis.speech?.scores?.click||0).toFixed(1)} 次/秒</b></div><div><span>安静段低频占比</span><b>${Number.isFinite(analysis.quiet?.lowBandShare)?Math.round(analysis.quiet.lowBandShare*100)+'%':'—'}</b></div><div><span>说话段低频占比</span><b>${Number.isFinite(analysis.speech?.lowBandShare)?Math.round(analysis.speech.lowBandShare*100)+'%':'—'}</b></div><p>${esc(analysis.summaryDetail)}</p></details>`:`<div class="diagnostic-analysis-error">${esc(analysisError||'本机分析没有返回结果')}。请回听原始录音；没做完的结果不能自动算通过。</div>`}</section>`:'';
    const playbackStatus=soundPlaybackStatus({...audio,fullRecordingPlayed,listenState});
    return `<div class="diagnostic-page" data-diagnostic-page="sound"><header class="diagnostic-heading"><div><h1>声音诊断</h1><p>先安静 3 秒，再正常说话 7 秒；完成后分别分析，再回听原始录音。</p></div><div class="diagnostic-heading-actions">${returnButton(origin)}<button class="btn primary" data-act="${active?'preflight-audio-stop':'preflight-audio-start'}" ${analyzing?'disabled':''}>${active?'取消试音':analyzing?'正在分析…':result||cached?'重新试音':'开始 10 秒试音'}</button></div></header>${summary(level,active?'正在试音':expired?'上次试音已过期':result?'本次试音结果':cached?'上次试音摘要':'尚未试音',`<span data-sound-stage-title>${esc(title)}</span>`,esc(detail),'',expired?'clock':'mic')}<section class="diagnostic-sound-input"><label>麦克风<select class="select" data-preflight="mic" ${active||analyzing?'disabled':''}><option value="">系统默认麦克风</option>${devices.filter(x=>x.deviceId!=='default').map((x,i)=>`<option value="${esc(x.deviceId)}" ${deviceId===x.deviceId?'selected':''}>${esc(x.label||'麦克风 '+(i+1))}</option>`).join('')}</select></label><button class="btn sm" data-act="preflight-devices" ${active||analyzing?'disabled':''}>刷新设备</button></section><div class="diagnostic-level"><div><b data-sound-progress>${active?'按提示完成试音':analyzing?'正在分析安静段和说话段':result||cached?'试音已结束，请回听原始录音':'等待开始试音'}</b><span data-sound-level>${active?num(audio.level)+' dBFS':'—'}</span></div><meter data-sound-meter min="0" max="100" value="0" aria-label="实时麦克风输入电平"></meter></div>${result?`<section class="diagnostic-metrics">${metric('安静阶段电平',result.noiseDb,'dBFS','高于 −40 dBFS 时提示底噪偏高')}${metric('说话阶段电平',result.voiceDb,'dBFS','低于 −42 dBFS 时提示音量偏小')}${metric('峰值电平',result.peakDb,'dBFS','可先以 −12～−6 dBFS 为调节目标')}${metric('接近满刻度样本',result.clipPercent,'%','达到 0.1% 时提示削波风险')}</section>`:''}${analysisPanel}<section class="diagnostic-next"><div class="diagnostic-section-head"><h2>${result||cached?'原始录音与下一步':'试音步骤'}</h2><span>回听始终使用原始录音</span></div>${result||cached?retestLocked?advice('已记录杂音，本次需要重新试音','本次结果已锁定为待复测。请完成新的 10 秒试音、播放原始录音并补听全部区间，再重新确认。'):analysis?.recommendDelay?advice('建议调整后再开播',`先处理分析线索或实际听到的杂音，再重新完成 10 秒试音；不要因为“没发现缺陷”直接通过。${issues.length?` 电平检查同时提示：${issues.join(' ')}`:''}`):issues.length?issues.map(x=>advice('按提示调整后复测',esc(x))).join(''):analysisError?advice('本机分析没做完，请直接试听','如果原始录音里有电流声、风噪或旁人说话，请点“听到杂音”并复测。'):confirmed?advice('已试听确认，再到直播软件核对混音','本机检查不能替代直播软件里的实际监听；游戏声、回声和声画同步仍需另行核对。',returnButton(origin)):advice('播放原始录音后确认','重点听安静段和说话段是否有电流声、持续嗡声、风噪、旁人说话或反复噼啪声。',''):advice('前 3 秒保持安静','不要说话，保留平时开播环境的风扇、空调等背景声音。')+advice('后 7 秒正常说话','使用平时直播的音量和距离连续说话，不需要刻意提高音量。')}${audio.url?`<div class="preflight-playback diagnostic-original-playback"><div><b>本次原始录音</b><span>10 秒完整录音，未降噪；回听与片段播放都来自这里。</span></div><audio controls preload="metadata" data-sound-source="full" src="${esc(audio.url)}"></audio><button class="btn sm" data-act="preflight-audio-save">保存试音 WAV</button><p class="diagnostic-playback-status ${fullRecordingPlayed?'is-ready':''}" data-sound-playback-status data-sound-recording-played="${fullRecordingPlayed}" data-sound-recording-coverage="${Number(audio.fullRecordingCoverage||0).toFixed(3)}">${esc(playbackStatus)}</p></div>`:cached?'<p class="diagnostic-footnote">录音已清除，仅保留诊断摘要。要回听或确认本次结果，请重新试音。</p>':''}${audio.result?`<div class="diagnostic-listen-actions"><button class="btn" data-act="preflight-audio-heard" ${retestLocked?'disabled':''}>${retestLocked?'已记录杂音':'听到杂音'}</button><button class="btn primary" data-act="preflight-audio-clean" ${analyzing||!complete||issues.length||analysis?.recommendDelay||retestLocked||!fullRecordingPlayed?'disabled':''}>${retestLocked?'需重新试音':!fullRecordingPlayed?'播放完整录音后确认':confirmed?'已确认正常':'试听正常'}</button><button class="btn quiet" data-act="preflight-audio-start">重新试音</button></div>`:''}</section><details class="preflight-explainer diagnostic-explainer"><summary>查看判断依据、判断限制和隐私说明</summary><p>轻场先在安静段和说话段检查电平，再用本机 @audio/denoise-detect 寻找持续嗡声、重复脉冲、风噪和较近的背景声线索。它只给判断线索，不处理或上传原始录音。</p><p>本机分析可能漏掉被环境声遮住的缺陷，也可能把正常齿音或旁人说话归到其他背景声。一次敲击低于重复脉冲门槛时不会报成“反复噼啪声”；“未发现缺陷”也不等于可以开播。拿不准来源时会提示回听确认。</p><p>只有完成 10 秒试音、实际播放覆盖本次完整原始录音并明确确认正常后，才可能进入开播准备的已确认状态。如果建议调整，或你听到杂音，需要处理并重新试音。</p></details><p class="diagnostic-footnote">声音分析在本机完成，不联网。录音与原始片段只在当前页面内存中保留，离开页面即清除；仅点击保存才写入 WAV 文件。</p></div>`;
  }
  function soundResult(data){
   const {audio,devices,deviceId,origin='tools',soundCheck,now=Date.now()}=data,active=['connecting','quiet','speak'].includes(audio.phase),analyzing=audio.phase==='analyzing';
   const cached=!active&&!analyzing&&soundCheck&&now>=soundCheck.at&&now-soundCheck.at<=15*60000&&(!deviceId||soundCheck.deviceId===deviceId)&&(!soundCheck.usingDefault||soundCheck.groupId&&devices.some(d=>d.deviceId==='default'&&d.groupId===soundCheck.groupId))?soundCheck:null;
   const result=audio.result||cached?.result,issues=result?.issues||cached?.issues||[],complete=result?result.completed&&result.seconds>=9.5:!!cached&&cached.seconds>=9.5,issueText=issues.join(' ');
   const analysis=audio.result?audio.analysis:cached?.analysis||null,analysisError=audio.result?audio.analysisError:cached?.analysisError||'',listenState=audio.result?audio.listenState:cached?.listenState||'';
   const expired=!!audio.result&&Number.isFinite(audio.at)&&(now<audio.at||now-audio.at>15*60000),fullRecordingPlayed=audio.result?audio.fullRecordingPlayed===true:false,retestLocked=listenState==='noise',needsRetest=retestLocked||analysis?.recommendDelay===true||(!audio.result&&cached?.requiresRetest===true),confirmed=listenState==='clean'&&!needsRetest;
   const findings=Array.isArray(analysis?.findings)?analysis.findings:[],clipMap=new Map((audio.clips||[]).map(x=>[String(x.id),x]));
   const specific=['wind','hum','clicks'].map(code=>findings.find(item=>item.code===code&&item.significant)).find(Boolean);
   const backgroundFinding=findings.find(item=>['bed','speech-only','quiet-bed','hiss'].includes(item.code));
   const backgroundEvidence=analysis?.uncertain===true||Boolean(backgroundFinding),lowVoice=(Number.isFinite(result?.voiceDb)&&result.voiceDb<-42)||/说话阶段平均电平偏低|音量偏小/.test(issueText),highNoise=/安静阶段电平较高|说话与安静阶段差异较小|底噪偏高/.test(issueText);
   const primaryClip=(audio.clips||[]).find(clip=>findings.some(item=>item.significant&&String(item.clipId||'')===String(clip.id)))||(audio.clips||[])[0]||null;
   let level='pending',headline='先听清自己的声音，再准备开播',detail='安静 3 秒，再正常说话 7 秒。';
   if(active){
    headline=audio.phase==='connecting'?'正在连接麦克风':audio.phase==='quiet'?'先保持安静，采集 3 秒环境声音':'现在正常说话，继续 7 秒';
    detail=audio.phase==='connecting'?'连接成功后按页面提示开始试音。':audio.phase==='quiet'?'保留平时开播时的环境和麦克风距离。':'用平时直播的音量和距离连续说话。';
   }else if(analyzing){
    headline='正在听这段录音';detail='本机分析完成后，会告诉你听到了什么、该怎么调整。';
   }else if(audio.error){
    level='warn';headline='麦克风需要检查';detail=audio.error;
   }else if(expired){
    level='warn';headline='试音结果已过期，请重新试音';detail='重新完成一次 10 秒试音，再试听整段录音。';
   }else if(result||cached){
    if(!complete){
     level='warn';headline='本次试音未完成，请重新检测';detail='按步骤重新完成 10 秒试音，再试听整段录音。';
    }else if(retestLocked){
     level='warn';headline='本次有杂音，需要复测';detail='本次有杂音。调整一下，再试一次。';
    }else if(specific?.code==='wind'){
     const timing=soundFindingTiming(analysis,'wind');level='warn';headline='建议调整后再开播';detail=`${timing||'录音里'}有风声。把麦克风移离风扇或空调，再试一次。`;
    }else if(specific?.code==='hum'){
     const timing=soundFindingTiming(analysis,'hum');level='warn';headline='建议调整后再开播';detail=`${timing?timing+'有':'录音里有'}持续的嗡嗡声。先回听确认，再检查耳麦插头或换个接口试试。`;
    }else if(specific?.code==='clicks'){
     const timing=soundFindingTiming(analysis,'clicks');level='warn';headline='建议调整后再开播';detail=primaryClip?`${timing||'录音里'}有几处噼啪声。点「听这段」确认一下。`:`${timing||'录音里'}有几处噼啪声。回听确认一下。`;
    }else if(lowVoice&&(backgroundEvidence||highNoise)){
     level='warn';headline='建议调整后再开播';detail='说话声音偏小，录音里可能还有背景声。靠近麦克风一点，再试一次。';
    }else if(/削波|爆音|满刻度/.test(issueText)){
     level='warn';headline='建议调整后再开播';detail='录音有爆音风险。把输入音量调低一点，再试一次。';
    }else if(lowVoice){
     level='warn';headline='声音有点小';detail='说话声音偏小。靠近麦克风一点，再试一次。';
    }else if(analysis?.recommendDelay){
     level='warn';headline='建议调整后再开播';detail='背景声有点明显，听一下这段。';
    }else if(highNoise){
     level='warn';headline='背景声有点响';detail='安静时的背景声偏响。降低环境声或让麦克风远离风扇、空调，再试一次。';
    }else if(analysis?.uncertain||backgroundEvidence){
     level='warn';headline='背景声有点响';detail='背景声有点明显，听一下这段。';
    }else if(issues.length){
     level='warn';headline='建议调整后再开播';detail='按检测详情里的提示调整，再试一次。';
    }else if(analysisError){
     level='warn';headline='这次分析没完成';detail='先听完这段录音，再决定是否点「听到杂音」。';
    }else if(confirmed){
     level='ready';headline='试听确认通过';detail='这段录音已确认正常，可以继续准备开播。';
    }else{
     headline='没发现明显问题';detail='没听出明显杂音。请听完这段录音，再确认。';
    }
   }
   const duration=Number(result?.seconds)||10,playbackHint=soundConfirmationHint({...audio,fullRecordingPlayed,listenState},{cached:Boolean(cached&&!audio.result)});
   const cleanBlocked=Boolean(analyzing||!complete||issues.length||analysis?.recommendDelay||retestLocked||!fullRecordingPlayed||!audio.result||!audio.url),prominentRetest=Boolean(retestLocked||analysis?.recommendDelay||issues.length||specific),cleanReady=!cleanBlocked;
   const retestButton=`<button class="btn ${prominentRetest?'primary':'quiet'}" data-act="preflight-audio-start">重新试音</button>`;
   const playButtons=`<button class="btn ${!prominentRetest&&!cleanReady?'primary':''}" data-act="preflight-audio-play-full" ${audio.url?'':'disabled'}>试听录音</button>${primaryClip?`<button class="btn" data-act="preflight-audio-play-clip" data-clip-id="${esc(primaryClip.id)}">听这段</button>`:''}`;
   const verdictButtons=`<button class="btn" data-act="preflight-audio-heard" ${retestLocked||!audio.result?'disabled':''}>${retestLocked?'已记录杂音':'听到杂音'}</button><button class="btn ${cleanReady?'primary':''}" data-act="preflight-audio-clean" ${cleanBlocked?'disabled':''}>试听正常</button><span class="diagnostic-confirm-hint ${fullRecordingPlayed&&!retestLocked?'is-ready':''}" data-sound-playback-status data-sound-recording-played="${fullRecordingPlayed}" data-sound-recording-coverage="${Number(audio.fullRecordingCoverage||0).toFixed(3)}">${esc(playbackHint)}</span>`;
   const actionButtons=prominentRetest?`${retestButton}${playButtons}${verdictButtons}`:`${playButtons}${verdictButtons}${retestButton}`;
   const findingRows=findings.map(item=>{
    const clip=clipMap.get(String(item.clipId||''));
    return `<div class="diagnostic-finding is-${esc(item.severity||'info')}"><span class="diagnostic-finding-mark" aria-hidden="true">${Icons.icon(item.significant?'warning':'info')}</span><div><b>${esc(item.title)}</b><p>${esc(item.detail)}</p>${clip?`<div class="diagnostic-clip"><div><span>${esc(clip.label)} · ${Number(clip.start).toFixed(1)}–${Number(clip.end).toFixed(1)} 秒</span><small>原始录音片段，未降噪</small></div><audio controls preload="metadata" data-sound-clip="${esc(clip.id)}" src="${esc(clip.url)}"></audio></div>`:item.clipId?'<p class="diagnostic-clip-unavailable">这次没有可回听的定位片段。</p>':''}</div></div>`;
   }).join('');
   const readingRows=result?[
    ['安静段电平',soundDbfs(result.noiseDb)],
    ['说话段电平',soundDbfs(result.voiceDb)],
    ['峰值电平',soundDbfs(result.peakDb)],
    ['接近满刻度样本',`${Number(result.clipPercent||0).toFixed(1)}%`],
    ['完整录音覆盖',audio.url?soundPlaybackDetail({...audio,fullRecordingPlayed,listenState}):cached?'原始录音已清除':'—']
   ]: [['完整录音覆盖',cached?'录音已从当前页面清除':'—']];
   const segmentRows=analysis?[
    ['安静段分类',soundMethod(analysis.quiet?.method)],
    ['安静段持续背景线索',soundDb(analysis.quiet?.scores?.snr)],
    ['安静段嗡声线索',soundDb(analysis.quiet?.scores?.humLevel)],
    ['说话段分类',soundMethod(analysis.speech?.method)],
    ['说话段持续背景线索',soundDb(analysis.speech?.scores?.snr)],
    ['说话段嗡声线索',soundDb(analysis.speech?.scores?.humLevel)],
    ['安静段脉冲',`${Number(analysis.quiet?.scores?.click||0).toFixed(1)} 次/秒`],
    ['说话段脉冲',`${Number(analysis.speech?.scores?.click||0).toFixed(1)} 次/秒`],
    ['安静段低频占比',Number.isFinite(analysis.quiet?.lowBandShare)?`${Math.round(analysis.quiet.lowBandShare*100)}%`:'—'],
    ['说话段低频占比',Number.isFinite(analysis.speech?.lowBandShare)?`${Math.round(analysis.speech.lowBandShare*100)}%`:'—']
   ]:[];
   const techDetails=(result||cached)?`<details class="diagnostic-tech-details"><summary>检测详情</summary><div class="diagnostic-tech-body"><section><h3>本次读数</h3><div class="diagnostic-tech-grid">${readingRows.map(([label,value])=>`<div><span>${esc(label)}</span><b>${esc(value)}</b></div>`).join('')}</div></section>${analysis?`<section><h3>本机声音分析</h3><p class="diagnostic-tech-engine">${esc(analysis.engine?.name||'本机分类')} ${esc(analysis.engine?.version||'')}</p><div class="diagnostic-tech-grid">${segmentRows.map(([label,value])=>`<div><span>${esc(label)}</span><b>${esc(value)}</b></div>`).join('')}</div></section>`:analysisError?`<section><h3>本机声音分析</h3><p>${esc(analysisError)}</p></section>`:''}${issues.length?`<section><h3>电平检查</h3><ul>${issues.map(item=>`<li>${esc(item)}</li>`).join('')}</ul></section>`:''}${findings.length?`<section><h3>分类线索</h3>${findingRows}</section>`:''}<section><h3>麦克风与录音</h3>${audio.url?`<div class="diagnostic-tech-audio"><button class="btn sm" data-act="preflight-audio-save">保存试音 WAV</button></div><p class="diagnostic-playback-status" data-sound-playback-detail data-sound-recording-played="${fullRecordingPlayed}" data-sound-recording-coverage="${Number(audio.fullRecordingCoverage||0).toFixed(3)}">${esc(soundPlaybackDetail({...audio,fullRecordingPlayed,listenState}))}</p>`:'<p>原始录音已从当前页面清除；重新试音后才能回听。</p>'}<div class="diagnostic-tech-device"><label>麦克风<select class="select" data-preflight="mic" ${active||analyzing?'disabled':''}><option value="">系统默认麦克风</option>${devices.filter(x=>x.deviceId!=='default').map((x,i)=>`<option value="${esc(x.deviceId)}" ${deviceId===x.deviceId?'selected':''}>${esc(x.label||'麦克风 '+(i+1))}</option>`).join('')}</select></label><button class="btn sm" data-act="preflight-devices" ${active||analyzing?'disabled':''}>刷新设备</button></div></section><p class="diagnostic-tech-note">声音分析在本机完成，不上传录音。</p></div></details>`:'';
    const setup=`<section class="diagnostic-sound-setup"><div class="diagnostic-sound-device"><label>麦克风<select class="select" data-preflight="mic" ${active||analyzing?'disabled':''}><option value="">系统默认麦克风</option>${devices.filter(x=>x.deviceId!=='default').map((x,i)=>`<option value="${esc(x.deviceId)}" ${deviceId===x.deviceId?'selected':''}>${esc(x.label||'麦克风 '+(i+1))}</option>`).join('')}</select></label><button class="btn sm" data-act="preflight-devices" ${active||analyzing?'disabled':''}>刷新设备</button></div><div class="diagnostic-sound-steps"><div class="${audio.phase==='quiet'?'is-active':''}"><span>1</span><div><b>先安静 3 秒</b><p>保持平时开播时的环境声。</p></div></div><div class="${audio.phase==='speak'?'is-active':''}"><span>2</span><div><b>再正常说 7 秒</b><p>按平时直播的音量和距离说话。</p></div></div></div>${active?`<div class="diagnostic-level"><div><b data-sound-progress>${audio.phase==='quiet'?'请保持安静':'请正常说话'}</b><span data-sound-level>${num(audio.level)} dBFS</span></div><meter data-sound-meter min="0" max="100" value="0" aria-label="实时麦克风输入电平"></meter></div>`:''}</section>`;
   const listening=(result||cached)?`<section class="diagnostic-listening"><div class="diagnostic-playback-heading"><div><h2>${audio.url?'听这次录音':'本次试音摘要'}</h2><p>${audio.url?`${num(duration,1)} 秒原始声音，未降噪。`:'原始录音已清除，要重新确认请再试一次。'}</p></div>${primaryClip?`<span>可听片段：${esc(primaryClip.label)} · ${Number(primaryClip.start).toFixed(1)}–${Number(primaryClip.end).toFixed(1)} 秒</span>`:''}</div>${audio.url?`<audio class="diagnostic-audio-player" controls preload="metadata" data-sound-source="full" src="${esc(audio.url)}" aria-label="本次完整原始录音"></audio>`:''}<div class="diagnostic-listen-actions ${prominentRetest?'is-retest-first':''}">${actionButtons}</div></section>`:'';
   const headerAction=active?`<button class="btn" data-act="preflight-audio-stop">取消试音</button>`:result||cached?'':`<button class="btn primary" data-act="preflight-audio-start">开始 10 秒试音</button>`;
    return `<div class="diagnostic-page" data-diagnostic-page="sound"><header class="diagnostic-heading"><div><h1>声音诊断</h1><p>安静 3 秒，再用平时音量说 7 秒。</p></div><div class="diagnostic-heading-actions">${returnButton(origin)}${headerAction}</div></header><section class="diagnostic-sound-conclusion ${level}" data-sound-conclusion><span class="diagnostic-symbol" aria-hidden="true">${Icons.icon(level==='ready'?'check':level==='warn'?'warning':'mic')}</span><div><h2><span data-sound-stage-title>${esc(headline)}</span></h2><p>${esc(detail)}</p></div></section>${listening}${result||cached?'':setup}${techDetails}</div>`;
  }
 return {network,networkResult,sound:soundResult,soundPlaybackStatus,soundPlaybackDetail,soundConfirmationHint};
});
