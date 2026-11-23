const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const M=require('./preflight-model'),V=require('./preflight-view');
const analysis=overrides=>({engine:{name:'@audio/denoise-detect',version:'0.7.1',local:true},quiet:{method:'none',rmsDb:-90,scores:{snr:null,humLevel:null,click:0},lowBandShare:.01},speech:{method:'none',rmsDb:-23,scores:{snr:null,humLevel:null,click:0},lowBandShare:.02},findings:[],clips:[],recommendDelay:false,uncertain:false,significant:false,requiresRetest:false,summaryTitle:'未发现明确的持续杂音线索，仍请试听确认',summaryDetail:'请回听原始录音确认。',...overrides});
function rig(options={}){
 const changes={},results=[],soundResults=[],tracks=[],revoked=[],nodes=[];let now=10000000;
 const document={querySelector:()=>null,addEventListener:(type,fn)=>changes[type]=fn};
 const devices=[{kind:'audioinput',deviceId:'default',groupId:'group'},{kind:'audioinput',deviceId:'mic',groupId:'group',label:'Test mic'}];
 const media={enumerateDevices:async()=>devices,getUserMedia:options.getUserMedia||(async()=>{const track={getSettings:()=>({deviceId:'mic',groupId:'group'}),stop(){this.stopped=true;}};tracks.push(track);return {getTracks:()=>[track],getAudioTracks:()=>[track]};})};
 class FakeContext{constructor(){this.sampleRate=8000;this.audioWorklet={addModule:async()=>{}};}createMediaStreamSource(){return {connect(){},disconnect(){}};}createGain(){return {gain:{value:0},connect(){},disconnect(){}};}resume(){return Promise.resolve();}close(){return Promise.resolve();}}
 class FakeNode{constructor(){this.port={};nodes.push(this);}connect(){}disconnect(){}}
 class FakeURL extends URL{static createObjectURL(){return 'blob:test';}static revokeObjectURL(url){revoked.push(url);}}
 const context={window:{QingchangPreflightModel:M,QingchangPreflightView:V},document,navigator:{mediaDevices:media},AbortController,setTimeout,clearTimeout,URL:FakeURL,Blob,AudioContext:FakeContext,AudioWorkletNode:FakeNode,location:{href:'file:///test/index.html'},Float32Array};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'preflight-page.js'),'utf8'),context);
  const controller=context.window.QingchangPreflightPage.create({api:{networkProbe:options.networkProbe||(async()=>({ok:true,rttMs:2})),diagnoseSound:options.diagnoseSound||(async()=>analysis())},toast(){},repaint(){},onNetworkResult:x=>results.push(x),onSoundResult:x=>soundResults.push(x),getUpload:()=>({mbps:40,at:now}),clock:()=>now,wait:async ms=>{now+=ms;},measureUpload:options.measureUpload||(async()=>true)});
  return {controller,results,soundResults,changes,tracks,revoked,nodes};
}
function playFullRecording(r,duration=10){
 const target={dataset:{soundSource:'full'},duration,currentTime:0,paused:false,ended:false,seeking:false};
 r.changes.play({target});
 for(let time=.25;time<duration;time+=.25){target.currentTime=Math.min(duration,time);r.changes.timeupdate({target});}
 endPlayback(r,target,duration);
}
function playbackTarget(duration=10,currentTime=0){return {dataset:{soundSource:'full'},duration,currentTime,paused:false,ended:false,seeking:false};}
function advancePlayback(r,target,to,step=.1){for(let time=target.currentTime+step;time<to;time+=step){target.currentTime=Number(time.toFixed(3));r.changes.timeupdate({target});}target.currentTime=to;r.changes.timeupdate({target});}
function seekPlayback(r,target,to){target.seeking=true;r.changes.seeking({target});target.currentTime=to;target.seeking=false;r.changes.seeked({target});}
function endPlayback(r,target,duration=10){target.currentTime=duration;target.paused=true;target.ended=true;r.changes.timeupdate({target});r.changes.pause({target});r.changes.ended({target});}
async function completeTake(r){await r.controller.action('preflight-audio-start');const node=r.nodes.at(-1),quiet=new Float32Array(24000).fill(.0001),voice=new Float32Array(56000).fill(.08);node.port.onmessage({data:quiet});node.port.onmessage({data:voice});await new Promise(setImmediate);}
test('completed probes publish immutable snapshots and changing the target invalidates readiness',async()=>{
 const r=rig();await r.controller.action('preflight-network-complete');assert.equal(r.results.at(-1).completed,true);assert.equal(r.results.at(-1).samples.length,30);assert.equal(r.results[0].samples.length,0);
 r.changes.change({target:{dataset:{preflight:'target'},value:'cloudflare'}});assert.equal(r.results.at(-1).completed,false);assert.equal(r.results.at(-1).samples.length,0);assert.equal(r.results.at(-1).target,'cloudflare');
});
test('leaving during upload cancels the request and never starts probes afterwards',async()=>{
 let finish,signal,calls=0;const r=rig({measureUpload:async options=>{signal=options.signal;return new Promise(resolve=>finish=resolve);},networkProbe:async()=>{calls++;return {ok:true,rttMs:1};}});
 const task=r.controller.action('preflight-network-complete');r.controller.leave();assert.equal(signal.aborted,true);finish(true);await task;assert.equal(calls,0);assert.equal(r.results.at(-1).completed,false);assert.equal(r.controller.status().network.running,false);
});
test('stopping an in-flight probe drops its late reply and coalesces duplicate starts',async()=>{
 let finish,calls=0;const r=rig({networkProbe:async()=>{calls++;return new Promise(resolve=>finish=resolve);}});const task=r.controller.action('preflight-network-start');await r.controller.action('preflight-network-start');assert.equal(calls,1);r.controller.action('preflight-network-stop');finish({ok:true,rttMs:1});await task;assert.equal(r.results.at(-1).samples.length,0);assert.equal(r.results.at(-1).completed,false);
});
test('upload failure cannot reuse the previous completed result',async()=>{
 let ok=true;const r=rig({measureUpload:async()=>ok});await r.controller.action('preflight-network-complete');ok=false;await r.controller.action('preflight-network-complete');assert.equal(r.results.at(-1).completed,false);assert.equal(r.results.at(-1).samples.length,0);assert.ok(r.controller.status().network.error);
});
test('late microphone permission after leaving stops its tracks and never records',async()=>{
 let finish,stopped=false;const r=rig({getUserMedia:()=>new Promise(resolve=>finish=resolve)});const task=r.controller.action('preflight-audio-start');r.controller.leave();finish({getTracks:()=>[{stop(){stopped=true;}}]});await task;assert.equal(stopped,true);assert.equal(r.nodes.length,0);assert.equal(r.soundResults.at(-1).completed,false);
});
test('a full sound capture retains measured metadata but leaving clears playback data',async()=>{
 const r=rig();await r.controller.action('preflight-audio-start');assert.equal(r.nodes.length,1);
 const quiet=new Float32Array(24000).fill(.0001),voice=new Float32Array(56000);for(let i=0;i<voice.length;i++)voice[i]=.1*Math.sin(i*.2);
 r.nodes[0].port.onmessage({data:quiet});r.nodes[0].port.onmessage({data:voice});const result=r.soundResults.at(-1);assert.equal(result.completed,true);assert.equal(result.seconds,10);assert.equal(result.deviceId,'mic');assert.equal(result.usingDefault,true);assert.equal(result.groupId,'group');assert.equal(result.issues.length,0);assert.ok(result.result.voiceDb>-25);assert.equal(r.tracks[0].stopped,true);
 r.controller.leave();assert.equal(r.controller.status().audio.result,null);assert.equal(r.revoked.at(-1),'blob:test');
});

test('expired sound results and a changed default input cannot render as currently passed',()=>{
 const result={seconds:10,completed:true,issues:[],noiseDb:-80,voiceDb:-23,peakDb:-20,clipPercent:0},report=analysis();
 const base={audio:{phase:'idle',error:'',result:null},devices:[{deviceId:'mic',groupId:'one'},{deviceId:'default',groupId:'two'}],deviceId:'',now:10000000,soundCheck:{at:10000000,deviceId:'mic',groupId:'one',usingDefault:true,seconds:10,completed:true,issues:[],result,checkVersion:2,listenState:'clean',analysis:report}};
 assert.ok(!V.sound(base).includes('diagnostic-sound-conclusion ready'));
 const expired={...base,audio:{...base.audio,result,at:1}};assert.match(V.sound(expired),/试音结果已过期/);assert.ok(!V.sound(expired).includes('diagnostic-sound-conclusion ready'));
 const current={...base,devices:[{deviceId:'mic',groupId:'one'},{deviceId:'default',groupId:'one'}]};assert.ok(V.sound(current).includes('diagnostic-sound-conclusion ready'));
});
test('a fresh sound check stays unconfirmed until the original recording is explicitly accepted',async()=>{
 const r=rig();await r.controller.action('preflight-audio-start');const quiet=new Float32Array(24000).fill(.0001),voice=new Float32Array(56000);for(let i=0;i<voice.length;i++)voice[i]=.1*Math.sin(i*.2);r.nodes[0].port.onmessage({data:quiet});r.nodes[0].port.onmessage({data:voice});await new Promise(setImmediate);
 assert.equal(r.soundResults.at(-1).checkVersion,2);assert.equal(r.soundResults.at(-1).listenState,'pending');assert.equal(r.soundResults.at(-1).requiresRetest,false);assert.match(r.controller.render('sound'),/本机声音分析/);assert.doesNotMatch(r.controller.render('sound'),/diagnostic-sound-conclusion ready/);
 await r.controller.action('preflight-audio-clean');assert.equal(r.soundResults.at(-1).listenState,'pending');playFullRecording(r);await r.controller.action('preflight-audio-clean');assert.equal(r.soundResults.at(-1).listenState,'clean');assert.match(r.controller.render('sound'),/diagnostic-sound-conclusion ready/);
 await r.controller.action('preflight-audio-heard');assert.equal(r.soundResults.at(-1).listenState,'noise');assert.equal(r.soundResults.at(-1).heardNoise,true);assert.equal(r.soundResults.at(-1).requiresRetest,true);assert.match(r.controller.render('sound'),/本次有杂音，需要复测/);assert.match(r.controller.render('sound'),/本次有杂音。调整一下，再试一次。/);
});
test('significant local analysis cannot be accepted without another take and keeps original clip playback',async()=>{
 let received;const report=analysis({recommendDelay:true,requiresRetest:true,significant:true,findings:[{code:'hum',severity:'retest',significant:true,title:'持续嗡声或电流样底噪',detail:'请回听',clipId:'clip-1'}],clips:[{id:'clip-1',label:'说话段 · 原始片段',start:3,end:5}],summaryTitle:'建议调整后再开播',summaryDetail:'请调整后复测。'});
 const r=rig({diagnoseSound:async input=>{received=input;return report;}});await r.controller.action('preflight-audio-start');const quiet=new Float32Array(24000).fill(.0001),voice=new Float32Array(56000).fill(.08);r.nodes[0].port.onmessage({data:quiet});r.nodes[0].port.onmessage({data:voice});await new Promise(setImmediate);
 assert.equal(received.quiet.length,24000);assert.equal(received.speech.length,56000);const html=r.controller.render('sound');assert.match(html,/建议调整后再开播/);assert.match(html,/原始录音片段，未降噪/);assert.match(html,/data-act="preflight-audio-clean" disabled/);await r.controller.action('preflight-audio-clean');assert.equal(r.soundResults.at(-1).listenState,'pending');r.controller.leave();assert.ok(r.revoked.length>=2);
});
test('only actual coverage of the full recording unlocks clean confirmation; a clip or a zero-progress event does not',async()=>{
 const r=rig();await r.controller.action('preflight-audio-start');const quiet=new Float32Array(24000).fill(.0001),voice=new Float32Array(56000).fill(.08);r.nodes[0].port.onmessage({data:quiet});r.nodes[0].port.onmessage({data:voice});await new Promise(setImmediate);
 assert.equal(r.soundResults.at(-1).listenState,'pending');assert.equal(r.soundResults.at(-1).recordingPlayed,false);assert.match(r.controller.render('sound'),/听完整段录音后就能确认/);assert.match(r.controller.render('sound'),/尚未播放本次原始录音/);await r.controller.action('preflight-audio-clean');assert.equal(r.soundResults.at(-1).listenState,'pending');
 const clip={dataset:{soundSource:'clip'},duration:2,currentTime:0,paused:false,ended:false,seeking:false};r.changes.play({target:clip});clip.currentTime=1;r.changes.timeupdate({target:clip});clip.currentTime=2;clip.ended=true;r.changes.ended({target:clip});assert.equal(r.soundResults.at(-1).listenState,'pending');r.changes.ended({target:{dataset:{soundSource:'full'},currentTime:0,ended:false}});assert.equal(r.soundResults.at(-1).listenState,'pending');
  playFullRecording(r);assert.equal(r.soundResults.at(-1).recordingPlayed,true);await r.controller.action('preflight-audio-clean');assert.equal(r.soundResults.at(-1).listenState,'clean');assert.match(r.controller.render('sound'),/diagnostic-sound-conclusion ready/);
});
test('an ended event without a played interval never proves that the full recording was heard',async()=>{
 const r=rig();await completeTake(r);
 endPlayback(r,playbackTarget());
 assert.equal(r.soundResults.at(-1).recordingPlayed,false);assert.equal(r.soundResults.at(-1).recordingCoverage,0);assert.match(r.controller.render('sound'),/data-act="preflight-audio-clean" disabled/);
});
test('seeking to the final 0.2 seconds and finishing does not unlock clean confirmation',async()=>{
 const r=rig();await completeTake(r);const target=playbackTarget(10,9.8);r.changes.play({target});advancePlayback(r,target,9.9,.05);endPlayback(r,target);
 assert.equal(r.soundResults.at(-1).recordingPlayed,false);assert.ok(r.soundResults.at(-1).recordingCoverage<.25);assert.match(r.controller.render('sound'),/已覆盖 0\.2 \/ 10\.0 秒/);assert.match(r.controller.render('sound'),/data-act="preflight-audio-clean" disabled/);
});
test('a skipped 0.2 second middle interval is still treated as missing',async()=>{
 const r=rig();await completeTake(r);const target=playbackTarget();r.changes.play({target});advancePlayback(r,target,4);seekPlayback(r,target,4.2);advancePlayback(r,target,10);endPlayback(r,target);
 assert.equal(r.soundResults.at(-1).recordingPlayed,false);assert.ok(r.soundResults.at(-1).recordingCoverage>9.7);assert.match(r.controller.render('sound'),/拖动跳过的区间需要补听/);assert.match(r.controller.render('sound'),/data-act="preflight-audio-clean" disabled/);
});
test('a skipped middle interval stays missing until the user goes back and hears it',async()=>{
 const r=rig();await completeTake(r);const target=playbackTarget();r.changes.play({target});advancePlayback(r,target,4);seekPlayback(r,target,6);advancePlayback(r,target,10);endPlayback(r,target);
 assert.equal(r.soundResults.at(-1).recordingPlayed,false);assert.ok(r.soundResults.at(-1).recordingCoverage>=7.9&&r.soundResults.at(-1).recordingCoverage<=8.2);assert.match(r.controller.render('sound'),/拖动跳过的区间需要补听/);assert.match(r.controller.render('sound'),/data-act="preflight-audio-clean" disabled/);
 seekPlayback(r,target,4);target.ended=false;target.paused=false;r.changes.play({target});advancePlayback(r,target,6);endPlayback(r,target);
 assert.equal(r.soundResults.at(-1).recordingPlayed,true);assert.ok(r.soundResults.at(-1).recordingCoverage>=9.9);await r.controller.action('preflight-audio-clean');assert.equal(r.soundResults.at(-1).listenState,'clean');
});
test('pausing and resuming from the same position can cover the full recording',async()=>{
 const r=rig();await completeTake(r);const target=playbackTarget();r.changes.play({target});advancePlayback(r,target,4);target.currentTime=4;target.paused=true;r.changes.pause({target});
 assert.equal(r.soundResults.at(-1).recordingPlayed,false);assert.ok(r.soundResults.at(-1).recordingCoverage>=3.9);target.paused=false;r.changes.play({target});advancePlayback(r,target,10);endPlayback(r,target);
 assert.equal(r.soundResults.at(-1).recordingPlayed,true);assert.ok(r.soundResults.at(-1).recordingCoverage>=9.9);await r.controller.action('preflight-audio-clean');assert.equal(r.soundResults.at(-1).listenState,'clean');
});
test('heard noise locks this take; a new take and full playback are required before clean confirmation',async()=>{
 const r=rig();await r.controller.action('preflight-audio-start');const quiet=new Float32Array(24000).fill(.0001),voice=new Float32Array(56000).fill(.08);r.nodes[0].port.onmessage({data:quiet});r.nodes[0].port.onmessage({data:voice});await new Promise(setImmediate);
 await r.controller.action('preflight-audio-heard');assert.equal(r.soundResults.at(-1).listenState,'noise');assert.equal(r.soundResults.at(-1).retestLocked,true);assert.equal(r.soundResults.at(-1).requiresRetest,true);assert.match(r.controller.render('sound'),/本次有杂音，需要复测/);assert.match(r.controller.render('sound'),/本次已记录杂音并锁定/);await r.controller.action('preflight-audio-clean');assert.equal(r.soundResults.at(-1).listenState,'noise');
 await r.controller.action('preflight-audio-start');const node=r.nodes.at(-1),quiet2=new Float32Array(24000).fill(.0001),voice2=new Float32Array(56000).fill(.08);node.port.onmessage({data:quiet2});node.port.onmessage({data:voice2});await new Promise(setImmediate);assert.equal(r.soundResults.at(-1).listenState,'pending');assert.equal(r.soundResults.at(-1).retestLocked,false);assert.equal(r.soundResults.at(-1).recordingPlayed,false);await r.controller.action('preflight-audio-clean');assert.equal(r.soundResults.at(-1).listenState,'pending');
  playFullRecording(r);await r.controller.action('preflight-audio-clean');assert.equal(r.soundResults.at(-1).listenState,'clean');assert.match(r.controller.render('sound'),/diagnostic-sound-conclusion ready/);
});
test('recommended adjustment is the primary title even when the level check also warns',()=>{
 const result={seconds:10,completed:true,issues:['安静阶段底噪偏高，建议降低环境噪声。'],noiseDb:-30,voiceDb:-23,peakDb:-20,clipPercent:0};const report=analysis({recommendDelay:true,requiresRetest:true,significant:true,summaryDetail:'检测到持续嗡声或电流样底噪。'});const html=V.sound({audio:{phase:'done',result,analysis:report,analysisError:'',listenState:'pending',fullRecordingPlayed:true},devices:[],deviceId:'',now:10000000});
 assert.match(html,/<span data-sound-stage-title>建议调整后再开播<\/span>/);assert.match(html,/电平检查/);assert.match(html,/安静阶段底噪偏高/);assert.match(html,/data-act="preflight-audio-clean" disabled/);
});

test('normal sound result puts one conclusion and the next actions before collapsed technical details',()=>{
 const result={seconds:10,completed:true,issues:[],noiseDb:-80,voiceDb:-23,peakDb:-20,clipPercent:0},html=V.sound({audio:{phase:'done',result,analysis:analysis(),analysisError:'',listenState:'pending',fullRecordingPlayed:false,url:'blob:test'},devices:[],deviceId:'',now:10000000}),main=html.split('<details class="diagnostic-tech-details">')[0];
 assert.match(main,/<span data-sound-stage-title>没发现明显问题<\/span>/);assert.match(main,/没听出明显杂音。请听完这段录音，再确认。/);
 assert.match(main,/data-act="preflight-audio-play-full"/);assert.match(main,/data-act="preflight-audio-heard"/);assert.match(main,/data-act="preflight-audio-clean" disabled>试听正常/);assert.match(main,/data-act="preflight-audio-start">重新试音/);assert.match(main,/听完整段录音后就能确认/);
 assert.equal((main.match(/听完整段录音后就能确认/g)||[]).length,1);
 assert.doesNotMatch(main,/dBFS|omlsa|deesser|未发现明确缺陷 · none|分类只提供线索|不要因为分类/);assert.match(html,/<details class="diagnostic-tech-details"><summary>检测详情<\/summary>/);
});

test('sound findings use plain listening language and keep specific causes distinct',()=>{
 const result={seconds:10,completed:true,issues:[],noiseDb:-70,voiceDb:-25,peakDb:-20,clipPercent:0};
 const cases=[
  [{code:'wind',significant:true,title:'疑似风噪',detail:'低频能量偏高',clipId:'clip-1'},'录音里有风声。把麦克风移离风扇或空调，再试一次。'],
  [{code:'hum',significant:true,title:'持续嗡声',detail:'检测到嗡声',clipId:'clip-1'},'录音里有持续的嗡嗡声。先回听确认，再检查耳麦插头或换个接口试试。'],
  [{code:'clicks',significant:true,title:'反复噼啪',detail:'检测到脉冲',clipId:'clip-1'},'录音里有几处噼啪声。点「听这段」确认一下。']
 ];
 for(const [finding,copy] of cases){const report=analysis({recommendDelay:true,requiresRetest:true,significant:true,findings:[finding]});const html=V.sound({audio:{phase:'done',result,analysis:report,analysisError:'',listenState:'pending',fullRecordingPlayed:false,url:'blob:test',clips:[{id:'clip-1',label:'说话段 · 原始片段',start:3,end:5,url:'blob:clip'}]},devices:[],deviceId:'',now:10000000});assert.match(html,new RegExp(copy.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));assert.match(html,/class="btn primary" data-act="preflight-audio-start">重新试音/);assert.match(html,/data-act="preflight-audio-play-clip"/);}
  const uncertain=analysis({uncertain:true,recommendDelay:false,findings:[{code:'bed',significant:false,title:'背景声可能盖住人声',detail:'请回听'}]}),html=V.sound({audio:{phase:'done',result:{...result,issues:[]},analysis:uncertain,analysisError:'',listenState:'pending',fullRecordingPlayed:false,url:'blob:test'},devices:[],deviceId:'',now:10000000});assert.match(html,/<span data-sound-stage-title>背景声有点响<\/span>/);assert.match(html,/背景声有点明显，听一下这段。/);
});

test('low voice plus background combines the level and listening guidance',()=>{
 const result={seconds:10,completed:true,issues:['说话阶段平均电平偏低，请靠近麦克风或适当增加输入增益。'],noiseDb:-48,voiceDb:-49,peakDb:-45,clipPercent:0},report=analysis({uncertain:true,recommendDelay:true,requiresRetest:true,significant:true,findings:[{code:'bed',significant:true,title:'背景声可能盖住人声',detail:'请回听',clipId:'clip-1'}]}),html=V.sound({audio:{phase:'done',result,analysis:report,analysisError:'',listenState:'pending',fullRecordingPlayed:false,url:'blob:test'},devices:[],deviceId:'',now:10000000});
 assert.match(html,/<span data-sound-stage-title>建议调整后再开播<\/span>/);assert.match(html,/说话声音偏小，录音里可能还有背景声。靠近麦克风一点，再试一次。/);assert.match(html,/class="btn primary" data-act="preflight-audio-start">重新试音/);assert.match(html,/可以先听录音，调整后再试一次/);assert.doesNotMatch(html,/听完整段录音后就能确认/);
});

test('confirmation hint distinguishes a retest lock, a required adjustment and a listening-only gate',()=>{
 const result={seconds:10,completed:true,issues:[],noiseDb:-80,voiceDb:-23,peakDb:-20,clipPercent:0},base={phase:'done',result,analysis:analysis(),analysisError:'',listenState:'pending',fullRecordingPlayed:false,url:'blob:test'};
 assert.match(V.sound({audio:base,devices:[],deviceId:'',now:10000000}),/听完整段录音后就能确认/);
 const mustAdjust=V.sound({audio:{...base,result:{...result,issues:['说话阶段平均电平偏低，请靠近麦克风或适当增加输入增益。']}},devices:[],deviceId:'',now:10000000});
 assert.match(mustAdjust,/可以先听录音，调整后再试一次/);assert.doesNotMatch(mustAdjust,/听完整段录音后就能确认/);
 const heardNoise=V.sound({audio:{...base,listenState:'noise'},devices:[],deviceId:'',now:10000000});
 assert.match(heardNoise,/调整后重新试音/);assert.doesNotMatch(heardNoise,/听完整段录音后就能确认|可以先听录音，调整后再试一次/);
});

test('specific sound findings say whether they occurred without speech or during speech when the segments distinguish it',()=>{
 const result={seconds:10,completed:true,issues:[],noiseDb:-45,voiceDb:-23,peakDb:-20,clipPercent:0},base=analysis();
 const windBoth=analysis({quiet:{...base.quiet,rmsDb:-30,lowBandShare:.4,scores:{...base.quiet.scores,snr:5}},speech:{...base.speech,lowBandShare:.4,scores:{...base.speech.scores,snr:5}},recommendDelay:true,findings:[{code:'wind',significant:true,title:'疑似风噪',detail:'低频能量偏高',clipId:'clip-1'}]});
 assert.match(V.sound({audio:{phase:'done',result,analysis:windBoth,analysisError:'',listenState:'pending',fullRecordingPlayed:false,clips:[{id:'clip-1',label:'说话段 · 原始片段',start:3,end:5,url:'blob:clip'}]},devices:[],deviceId:'',now:10000000}),/没说话时和说话时都有风声/);
 const humSpeech=analysis({speech:{...base.speech,scores:{...base.speech.scores,humLevel:-40}},recommendDelay:true,findings:[{code:'hum',significant:true,title:'持续嗡声',detail:'检测到嗡声',clipId:'clip-1'}]});
 assert.match(V.sound({audio:{phase:'done',result,analysis:humSpeech,analysisError:'',listenState:'pending',fullRecordingPlayed:false},devices:[],deviceId:'',now:10000000}),/说话时有持续的嗡嗡声/);
 const clicksQuiet=analysis({quiet:{...base.quiet,rmsDb:-30,scores:{...base.quiet.scores,click:3}},recommendDelay:true,findings:[{code:'clicks',significant:true,title:'反复噼啪',detail:'检测到脉冲',clipId:'clip-1'}]});
 assert.match(V.sound({audio:{phase:'done',result,analysis:clicksQuiet,analysisError:'',listenState:'pending',fullRecordingPlayed:false,clips:[{id:'clip-1',label:'安静段 · 原始片段',start:1,end:3,url:'blob:clip'}]},devices:[],deviceId:'',now:10000000}),/没说话时有几处噼啪声/);
});

test('an active retake never shows the previous cached result or listening actions',()=>{
 const result={seconds:10,completed:true,issues:[],noiseDb:-80,voiceDb:-23,peakDb:-20,clipPercent:0},report=analysis();
 const html=V.sound({audio:{phase:'quiet',error:'',result:null,level:-38},devices:[],deviceId:'',now:10000000,soundCheck:{at:10000000,deviceId:'',usingDefault:false,seconds:10,completed:true,issues:[],result,checkVersion:2,listenState:'clean',analysis:report}});
 assert.match(html,/<span data-sound-stage-title>先保持安静，采集 3 秒环境声音<\/span>/);assert.match(html,/data-sound-meter/);assert.doesNotMatch(html,/diagnostic-listening/);assert.doesNotMatch(html,/data-act="preflight-audio-clean"/);assert.doesNotMatch(html,/试听确认通过/);
});
