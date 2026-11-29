window.QingchangPreflightPage=(()=>{
 const V=window.QingchangPreflightView,M=window.QingchangPreflightModel,esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),num=(v,d=1)=>Number.isFinite(v)?v.toFixed(d):'—';
 function create({api,toast,repaint,onSoundResult=()=>{},onNetworkResult=()=>{},onStorageError=()=>{},getUpload=()=>({}),getSoundCheck=()=>null,getNetworkCheck=()=>null,getMicId=()=>'',onDeviceChange=()=>{},getOrigin=()=> 'tools',measureUpload=async()=>{},confirmNetwork=null,confirmMicrophone=null,clock=Date.now,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
    let devices=[],deviceId=getMicId(),audio={phase:'idle',error:'',result:null,bytes:null,url:null,rate:0,count:0,chunks:[],level:-100,analysis:null,analysisError:'',listenState:'pending',fullRecordingPlayed:false,fullPlaybackRanges:[],fullPlaybackCursor:null,fullPlaybackTailCursor:null,fullPlaybackActive:false,fullPlaybackSeeking:false,fullRecordingCoverage:0,fullRecordingDuration:0,clips:[]},stream=null,context=null,source=null,node=null,gain=null,token=0,watchdog=null,audioForeground=false;
  const playbackStepLimit=.75,playbackGapLimit=.1,playbackEndLimit=.12;
  const saved=getNetworkCheck();
  let net={running:false,stopping:false,target:['alibaba','cloudflare'].includes(saved?.target)?saved.target:'alibaba',seconds:[30,60].includes(saved?.seconds)?saved.seconds:30,samples:Array.isArray(saved?.samples)?saved.samples.slice(0,60):[],error:'',completed:saved?.completed===true,at:saved?.at||0,phase:'idle',progress:''},networkJob=null;
  const active=()=>['connecting','quiet','speak'].includes(audio.phase);
   function paint(){const stage=document.querySelector('[data-sound-stage-title]');if(stage&&(active()||audio.phase==='analyzing'))stage.textContent=audio.phase==='connecting'?'正在连接麦克风':audio.phase==='quiet'?'先保持安静，采集 3 秒环境声音':audio.phase==='speak'?'现在正常说话，继续 7 秒':'正在本机分析声音';const meter=document.querySelector('[data-sound-meter]');if(meter){meter.value=Math.max(0,Math.min(100,(audio.level+70)/70*100));document.querySelector('[data-sound-level]').textContent=`${num(audio.level)} dBFS`;document.querySelector('[data-sound-progress]').textContent=audio.phase==='connecting'?'正在连接麦克风…':audio.phase==='quiet'?`请保持安静 · ${num(audio.count/audio.rate,0)} / 3 秒`:audio.phase==='speak'?`请正常说话 · ${Math.min(7,Math.floor(audio.count/audio.rate)-3)} / 7 秒`:audio.phase==='analyzing'?'正在分析安静段和说话段…':'等待开始';}const network=document.querySelector('[data-network-status]');if(network){network.innerHTML=networkResult();}}
  async function refresh(){try{devices=(await navigator.mediaDevices.enumerateDevices()).filter(x=>x.kind==='audioinput');if(deviceId&&!devices.some(x=>x.deviceId===deviceId))audio.error='上次选择的麦克风不可用，请重新选择设备。';else if(audio.error.startsWith('上次选择')||audio.error.startsWith('无法读取麦克风'))audio.error='';}catch(e){audio.error=`无法读取麦克风列表：${e.message}`;}repaint();}
  function setAudioForeground(active){const next=active===true;if(audioForeground===next)return;audioForeground=next;api.setForegroundAudio?.(next).catch(()=>{});}
  function cleanup(){clearTimeout(watchdog);watchdog=null;stream?.getTracks().forEach(t=>t.stop());stream=null;for(const n of [node,source,gain])try{n?.disconnect();}catch{}node=null;source=null;gain=null;context?.close().catch(()=>{});context=null;setAudioForeground(false);}
   function clearClips(){for(const clip of audio.clips)if(clip.url)URL.revokeObjectURL(clip.url);audio.clips=[];}
   function playbackDuration(target){const declared=Number(target?.duration),fallback=Number(audio.result?.seconds);if(Number.isFinite(declared)&&declared>0)return declared;return Number.isFinite(fallback)&&fallback>0?fallback:0;}
   function playbackTime(target,value=target?.currentTime){const duration=audio.fullRecordingDuration||playbackDuration(target),time=Number(value);if(!Number.isFinite(time))return 0;return Math.max(0,Math.min(duration||time,time));}
   function appendPlaybackRange(from,to){const start=Math.max(0,Math.min(from,to)),end=Math.max(0,Math.max(from,to));if(!Number.isFinite(start)||!Number.isFinite(end)||end-start<.01)return;audio.fullPlaybackRanges.push([start,end]);}
   function mergedPlaybackRanges(){const ranges=audio.fullPlaybackRanges.map(range=>range.slice()).sort((a,b)=>a[0]-b[0]),merged=[];for(const range of ranges){const last=merged[merged.length-1];if(last&&range[0]<=last[1]+.02)last[1]=Math.max(last[1],range[1]);else merged.push(range);}return merged;}
   function updatePlaybackProofDom(){const hasRecording=Boolean(audio.url),hintText=V.soundConfirmationHint?V.soundConfirmationHint(audio):'',status=document.querySelector('[data-sound-playback-status]');if(status){status.textContent=hintText;status.dataset.soundRecordingPlayed=String(audio.fullRecordingPlayed);status.dataset.soundRecordingCoverage=Number((audio.fullRecordingCoverage||0).toFixed(3));status.classList.toggle('is-ready',hintText==='整段录音已听完，可以确认。');}const detail=document.querySelector('[data-sound-playback-detail]');if(detail&&V.soundPlaybackDetail){detail.textContent=V.soundPlaybackDetail(audio);detail.dataset.soundRecordingPlayed=String(audio.fullRecordingPlayed);detail.dataset.soundRecordingCoverage=Number((audio.fullRecordingCoverage||0).toFixed(3));}const hint=document.querySelector('.diagnostic-confirm-hint');if(hint)hint.textContent=hintText;const button=document.querySelector('[data-act="preflight-audio-clean"]');if(button&&audio.result){const complete=audio.result.completed&&audio.result.seconds>=9.5,blocked=audio.phase==='analyzing'||!complete||audio.result.issues.length>0||audio.analysis?.recommendDelay||audio.listenState==='noise'||!audio.fullRecordingPlayed||!hasRecording;button.disabled=Boolean(blocked);button.textContent='试听正常';}}
   function updatePlaybackCoverage({announce=false,rerender=false}={}){const duration=audio.fullRecordingDuration=audio.fullRecordingDuration||playbackDuration(null)||0,ranges=mergedPlaybackRanges();let covered=0;for(const range of ranges)covered+=Math.max(0,Math.min(duration,range[1])-Math.max(0,range[0]));audio.fullRecordingCoverage=Math.min(duration,covered);let complete=duration>0,cursor=0;if(complete)for(const range of ranges){if(range[0]-cursor>playbackGapLimit){complete=false;break;}cursor=Math.max(cursor,range[1]);}if(complete&&duration-cursor>playbackEndLimit)complete=false;const wasPlayed=audio.fullRecordingPlayed;audio.fullRecordingPlayed=complete&&audio.listenState!=='noise';updatePlaybackProofDom();if(announce&&audio.fullRecordingPlayed&&!wasPlayed)toast('已覆盖完整原始录音，可以确认试听结果');if(rerender)repaint();}
    function resetFullPlaybackProof(){audio.fullRecordingPlayed=false;audio.fullPlaybackRanges=[];audio.fullPlaybackCursor=null;audio.fullPlaybackTailCursor=null;audio.fullPlaybackActive=false;audio.fullPlaybackSeeking=false;audio.fullRecordingCoverage=0;audio.fullRecordingDuration=Number(audio.result?.seconds)||0;}
    function discard(){document.querySelector('.preflight-playback audio')?.pause();if(audio.url)URL.revokeObjectURL(audio.url);clearClips();audio.url=null;audio.bytes=null;audio.result=null;audio.analysis=null;audio.analysisError='';audio.listenState='pending';resetFullPlaybackProof();audio.chunks=[];audio.count=0;}
    function publishSound(){if(!audio.result)return;const analysis=audio.analysis||null;onSoundResult({at:audio.at,deviceId:audio.deviceId||'',groupId:audio.groupId||devices.find(x=>x.deviceId===audio.deviceId)?.groupId||'',usingDefault:audio.usingDefault,issues:audio.result.issues,seconds:audio.result.seconds,completed:audio.result.completed,result:audio.result,checkVersion:2,analysis,analysisError:audio.analysisError||'',listenState:audio.listenState||'pending',heardNoise:audio.listenState==='noise',recordingPlayed:audio.fullRecordingPlayed===true,recordingCoverage:Number((audio.fullRecordingCoverage||0).toFixed(3)),recordingDuration:Number((audio.fullRecordingDuration||audio.result.seconds||0).toFixed(3)),retestLocked:audio.listenState==='noise',requiresRetest:audio.listenState==='noise'||analysis?.requiresRetest===true});}
   function flatten(chunks){const output=new Float32Array(chunks.reduce((total,chunk)=>total+chunk.length,0));let offset=0;for(const chunk of chunks){output.set(chunk,offset);offset+=chunk.length;}return output;}
   function prepareClipUrls(all,rate,clips){clearClips();if(!rate||!all.length)return;for(const item of Array.isArray(clips)?clips:[]){const start=Math.max(0,Math.min(all.length,Math.round(Number(item.start)*rate))),end=Math.max(start,Math.min(all.length,Math.round(Number(item.end)*rate)));if(end-start<rate*.2)continue;try{const bytes=M.wav([all.subarray(start,end)],rate);audio.clips.push({id:String(item.id||''),label:String(item.label||'原始片段'),start:Number(item.start),end:Number(item.end),url:URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}))});}catch{}}}
    function finish(completed=true){if(!active())return;token++;cleanup();const chunks=audio.chunks.slice(),rate=audio.rate,mine=++token;const result=M.audioSummary(chunks,rate,completed);audio.bytes=M.wav(chunks,rate);audio.url=URL.createObjectURL(new Blob([audio.bytes],{type:'audio/wav'}));audio.result=result;audio.at=clock();audio.analysis=null;audio.analysisError='';audio.listenState='pending';resetFullPlaybackProof();clearClips();audio.chunks=[];audio.level=-100;audio.phase=completed?'analyzing':'done';if(completed&&typeof api.diagnoseSound==='function'){
    publishSound();repaint();const all=flatten(chunks),split=Math.min(all.length,Math.round(rate*3));let timer;
    Promise.race([api.diagnoseSound({sampleRate:rate,quiet:all.slice(0,split),speech:all.slice(split)}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('本机分析超时，请回听确认')),8000);})]).then(analysis=>{if(mine!==token)return;audio.analysis=analysis;audio.analysisError='';if(audio.listenState!=='noise')audio.listenState='pending';prepareClipUrls(all,rate,analysis?.clips);audio.phase='done';publishSound();repaint();}).catch(error=>{if(mine!==token)return;audio.analysisError=error?.message||'本机声音分析未完成';audio.analysis=null;audio.phase='done';publishSound();repaint();}).finally(()=>clearTimeout(timer));
   }else{if(completed)audio.analysisError='本机声音分析不可用，请回听确认';audio.phase='done';publishSound();repaint();}}
  async function startSound(){if(active())return;onSoundResult({at:clock(),deviceId:'',completed:false,issues:['本次试音尚未完成，请按步骤重新检测。'],seconds:0});discard();setAudioForeground(true);audio.phase='connecting';audio.error='';audio.level=-100;const mine=++token;repaint();let pending;
   try{
    let timedOut=false;const request=navigator.mediaDevices.getUserMedia({audio:{...(deviceId?{deviceId:{exact:deviceId}}:{}),channelCount:1,echoCancellation:false,noiseSuppression:false,autoGainControl:false},video:false});
    pending=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{timedOut=true;reject(Object.assign(Error('连接麦克风超时，请检查设备是否被占用'),{name:'TimeoutError'}));},12000);request.then(s=>{if(timedOut||mine!==token){s.getTracks().forEach(t=>t.stop());if(!timedOut){clearTimeout(timer);resolve(null);}return;}clearTimeout(timer);resolve(s);},e=>{clearTimeout(timer);reject(e);});});
    if(!pending||mine!==token){pending?.getTracks().forEach(t=>t.stop());return;}stream=pending;const settings=stream.getAudioTracks()[0].getSettings();audio.deviceId=settings.deviceId||'';audio.groupId=settings.groupId||'';audio.usingDefault=!deviceId;context=new AudioContext();audio.rate=context.sampleRate;await context.audioWorklet.addModule(new URL('audio-meter-worklet.js',location.href));if(mine!==token)return;
    source=context.createMediaStreamSource(stream);node=new AudioWorkletNode(context,'qingchang-test-input');gain=context.createGain();gain.gain.value=0;source.connect(node);node.connect(gain);gain.connect(context.destination);
    node.port.onmessage=event=>{if(mine!==token||!active())return;const remaining=audio.rate*10-audio.count,chunk=new Float32Array(event.data).slice(0,remaining);audio.chunks.push(chunk);audio.count+=chunk.length;let square=0;for(const x of chunk)square+=x*x;audio.level=M.db(Math.sqrt(square/Math.max(1,chunk.length)));audio.phase=audio.count<audio.rate*3?'quiet':'speak';paint();if(audio.count>=audio.rate*10)finish(true);};
    stream.getAudioTracks()[0].onended=()=>{if(mine===token){audio.error='麦克风已断开；本次结果可能不完整。';if(audio.count)finish(false);else stopSound();}};
    await context.resume();if(mine!==token)return;audio.phase='quiet';watchdog=setTimeout(()=>{if(mine!==token)return;if(audio.count)finish(false);else{audio.error='没有收到可处理的声音数据，请检查设备后重试。';stopSound();}},16000);repaint();refresh();
   }catch(e){pending?.getTracks().forEach(t=>t.stop());if(mine!==token)return;cleanup();audio.phase='idle';audio.error=e.name==='NotAllowedError'?'麦克风权限被拒绝，请在 Windows 隐私设置中允许桌面应用访问麦克风。':e.name==='NotReadableError'?'麦克风无法打开，请检查占用程序、接口和设备状态。':e.name==='NotFoundError'?'没有找到可用的麦克风，请连接设备后刷新。':e.message;repaint();}
  }
  function stopSound(){token++;cleanup();audio.phase='idle';audio.level=-100;audio.chunks=[];audio.count=0;repaint();}
  function publishNetwork(){onNetworkResult({at:net.at||clock(),target:net.target,seconds:net.seconds,samples:net.samples.map(x=>({...x})),completed:net.completed});}
  function networkResult(){return V.networkResult({net,upload:getUpload(),now:clock(),origin:getOrigin()});}
  async function runNetwork(uploadFirst){
   if(networkJob)return;
   const job={cancelled:false,controller:new AbortController(),target:net.target,seconds:net.seconds};networkJob=job;
   net={...net,running:true,stopping:false,samples:[],error:'',completed:false,at:clock(),phase:uploadFirst?'upload':'probe',progress:uploadFirst?'正在检测上传速度，测试期间会短暂占用上行带宽。':''};publishNetwork();repaint();
   try{
    if(confirmNetwork&&!await confirmNetwork({target:job.target,seconds:job.seconds,uploadFirst})){job.cancelled=true;return;}
    if(job.cancelled)return;
    if(uploadFirst){const ok=await measureUpload({signal:job.controller.signal,onProgress:text=>{if(networkJob===job&&!job.cancelled){net.progress=text;paint();}},confirmed:true});if(job.cancelled)return;if(ok!==true){net.error='上传测速未完成，请检查连接后重试';return;}}
    if(job.cancelled)return;
    net.phase='probe';net.progress='正在向所选公共目标发送小型 Ping 请求。';const started=clock();repaint();
    for(let i=0;i<job.seconds;i++){
     if(job.cancelled)break;
     const sample=await api.networkProbe(job.target);if(job.cancelled)break;
     net.samples.push(sample);paint();
     if(i<job.seconds-1)await wait(Math.max(0,started+(i+1)*1000-clock()));
    }
    net.completed=!job.cancelled&&net.samples.length===job.seconds;
   }catch(error){if(!job.cancelled)net.error=error.message||'网络检测失败';}
   finally{if(networkJob===job){net.running=false;net.stopping=false;net.phase='idle';net.at=clock();net.progress='';networkJob=null;publishNetwork();repaint();}}
  }
  function stopNetwork(){if(!networkJob)return;networkJob.cancelled=true;networkJob.controller.abort();net.completed=false;net.stopping=true;net.at=clock();publishNetwork();repaint();}
  function leave(){token++;cleanup();audio.phase='idle';audio.level=-100;discard();stopNetwork();}
  async function action(act){
   if(act==='preflight-network-complete')return runNetwork(true);
   if(act==='preflight-devices')return refresh();
   if(act==='preflight-audio-start'){if(confirmMicrophone&&!await confirmMicrophone())return;return startSound();}
   if(act==='preflight-audio-stop')return stopSound();
   if(act==='preflight-network-start')return runNetwork(false);
   if(act==='preflight-network-stop')return stopNetwork();
    if(act==='preflight-audio-save'&&audio.bytes){try{const result=await api.saveSoundTest(audio.bytes);if(!result.canceled)toast('试音已保存到“试音录音”');}catch(error){const message=String(error?.message||error||'');if(/这个位置存不了文件|保存目录没有写入权限|保存目录不能写入|保存目录不存在|磁盘空间不够/.test(message))onStorageError(error);else toast(message,true);}return;}
    if(act==='preflight-audio-play-full'){const target=document.querySelector('[data-sound-source="full"]');if(!target){toast('原始录音已清除，请重新试音',true);return;}if(target.ended)target.currentTime=0;target.play().catch(error=>toast(error.message||'无法播放这段录音',true));return;}
    if(act==='preflight-audio-play-clip'){const clip=audio.clips.find(item=>audio.analysis?.findings?.some(finding=>finding.significant&&String(finding.clipId||'')===String(item.id)))||audio.clips[0];const target=clip?document.querySelector(`[data-sound-clip="${String(clip.id).replace(/"/g,'\\"')}"]`):null;if(!target){toast('这次没有可回听的定位片段',true);return;}if(target.ended)target.currentTime=0;target.play().catch(error=>toast(error.message||'无法播放这段录音',true));return;}
    if(act==='preflight-audio-heard'&&audio.result){audio.listenState='noise';publishSound();repaint();toast('已记录听到杂音，本次试音已锁定；请调整后重新完成试音');return;}
    if(act==='preflight-audio-clean'&&audio.result){if(audio.listenState==='noise'){toast('本次已记录听到杂音，不能改回正常；请重新完成 10 秒试音并播放完整录音',true);return;}if(audio.phase==='analyzing'){toast('请等待本机分析完成后再试听确认',true);return;}if(audio.analysis?.recommendDelay){toast('本次分析建议调整后再开播，请处理后重新试音',true);return;}if(audio.result.issues.length){toast('本次仍有电平问题，请按提示调整后重新试音',true);return;}if(!audio.fullRecordingPlayed){toast('请先从头到尾播放本次 10 秒原始录音；只播放定位片段不算',true);return;}audio.listenState='clean';publishSound();repaint();toast('已试听确认，本次结果计入开播准备');return;}
   if(act==='preflight-network-export'){try{const result=await api.exportNetworkTest({target:net.target,seconds:net.seconds,completed:net.completed,samples:net.samples.map(x=>({...x}))});if(!result.canceled)toast('网络诊断报告已导出');}catch(error){toast(error.message,true);}}
  }
  document.addEventListener('change',event=>{
   const key=event.target.dataset.preflight;
   if(key==='mic'&&!active()){deviceId=event.target.value;discard();audio.phase='idle';audio.error='';onDeviceChange(deviceId);onSoundResult({at:clock(),deviceId,seconds:0,issues:['麦克风已更换，请重新试音。'],completed:false});repaint();}
   if(!networkJob&&((key==='target'&&['alibaba','cloudflare'].includes(event.target.value))||(key==='seconds'&&[30,60].includes(Number(event.target.value))))){
    if(key==='target')net.target=event.target.value;else net.seconds=Number(event.target.value);
    net.samples=[];net.error='';net.completed=false;net.at=clock();publishNetwork();repaint();
   }
  });
  document.addEventListener('play',event=>{
   const target=event.target;
   if(target?.dataset?.soundSource==='full'||target?.dataset?.soundClip!==undefined)setAudioForeground(true);
   if(!audio.result||target?.dataset?.soundSource!=='full')return;
   audio.fullRecordingDuration=playbackDuration(target);
   audio.fullPlaybackCursor=playbackTime(target);
   audio.fullPlaybackTailCursor=null;
   audio.fullPlaybackActive=true;
   audio.fullPlaybackSeeking=false;
  },true);
  document.addEventListener('timeupdate',event=>{
   const target=event.target;
   if(!audio.result||target?.dataset?.soundSource!=='full')return;
   audio.fullRecordingDuration=playbackDuration(target)||audio.fullRecordingDuration;
   const current=playbackTime(target),cursor=audio.fullPlaybackCursor;
   if(audio.fullPlaybackActive&&cursor!==null&&!target?.seeking){
    const delta=current-cursor;
    if(delta>=0&&delta<=playbackStepLimit)appendPlaybackRange(cursor,current);
    else if(delta<0||delta>playbackStepLimit)audio.fullPlaybackActive=!target?.paused;
   }
   audio.fullPlaybackActive=audio.fullPlaybackActive&&!target?.paused&&!target?.ended;
   audio.fullPlaybackCursor=audio.fullPlaybackActive?current:null;
   audio.fullPlaybackTailCursor=target?.ended?null:audio.fullPlaybackTailCursor;
   updatePlaybackCoverage();
  },true);
  document.addEventListener('seeking',event=>{
   const target=event.target;
   if(!audio.result||target?.dataset?.soundSource!=='full')return;
   audio.fullPlaybackActive=false;
   audio.fullPlaybackCursor=null;
   audio.fullPlaybackTailCursor=null;
   audio.fullPlaybackSeeking=true;
   updatePlaybackProofDom();
  },true);
  document.addEventListener('seeked',event=>{
   const target=event.target;
   if(!audio.result||target?.dataset?.soundSource!=='full')return;
   audio.fullRecordingDuration=playbackDuration(target)||audio.fullRecordingDuration;
   audio.fullPlaybackCursor=playbackTime(target);
   audio.fullPlaybackTailCursor=null;
   audio.fullPlaybackActive=!target?.paused&&!target?.ended;
   audio.fullPlaybackSeeking=false;
   updatePlaybackProofDom();
  },true);
  document.addEventListener('pause',event=>{
   const target=event.target;
   if(target?.dataset?.soundSource==='full'||target?.dataset?.soundClip!==undefined)setAudioForeground(false);
   if(!audio.result||target?.dataset?.soundSource!=='full')return;
   const current=playbackTime(target),wasActive=audio.fullPlaybackActive;
   if(audio.fullPlaybackActive&&audio.fullPlaybackCursor!==null){const delta=current-audio.fullPlaybackCursor;if(delta>=0&&delta<=playbackStepLimit)appendPlaybackRange(audio.fullPlaybackCursor,current);}
   audio.fullPlaybackActive=false;
   audio.fullPlaybackCursor=null;
   audio.fullPlaybackTailCursor=wasActive?current:null;
   updatePlaybackCoverage({announce:true});
   publishSound();
  },true);
  document.addEventListener('ended',event=>{
   const target=event.target;
   if(target?.dataset?.soundSource==='full'||target?.dataset?.soundClip!==undefined)setAudioForeground(false);
   if(!audio.result||target?.dataset?.soundSource!=='full'||target?.ended!==true)return;
   const end=audio.fullRecordingDuration||playbackDuration(target),cursor=audio.fullPlaybackCursor??audio.fullPlaybackTailCursor;
   if(cursor!==null){const delta=end-cursor;if(delta>=0&&delta<=playbackStepLimit)appendPlaybackRange(cursor,end);}
   audio.fullPlaybackActive=false;
   audio.fullPlaybackCursor=null;
   audio.fullPlaybackTailCursor=null;
   updatePlaybackCoverage({announce:true,rerender:true});
   publishSound();
  },true);
  function render(tab){const data={audio,net,devices,deviceId,upload:getUpload(),soundCheck:getSoundCheck(),now:clock(),origin:getOrigin()};return tab==='sound'?V.sound(data):V.network(data);}
   return {render,action,leave,refresh,status:()=>({network:{...net,samples:net.samples.map(x=>({...x}))},audio:{phase:audio.phase,deviceId:audio.deviceId,result:audio.result,analysis:audio.analysis,listenState:audio.listenState,fullRecordingPlayed:audio.fullRecordingPlayed,fullRecordingCoverage:audio.fullRecordingCoverage,fullRecordingDuration:audio.fullRecordingDuration,fullPlaybackRanges:audio.fullPlaybackRanges.map(range=>range.slice())}})};
 }
 return {create};
})();
