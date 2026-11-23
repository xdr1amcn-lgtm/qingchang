const test=require('node:test'),assert=require('node:assert/strict'),W=require('./workflow-model');
function rig({enabled=false,created=true,programError=false}={}){const calls=[],state={settings:{setup:{mode:'douyin'},workflow:{saved:true,program:'C:\\test.exe',monitor:true,safePicture:true}}};const api={launchWorkflowProgram:async()=>{calls.push('program');if(programError)throw Error('missing');},monitorStatus:async()=>({enabled}),startMonitor:async()=>{calls.push('monitor');return {enabled:true};},openAvatarOutput:async()=>{calls.push('picture');return {created};},stopMonitor:async()=>calls.push('stop-monitor'),closeAvatarOutput:async()=>calls.push('close-picture'),douyinTelemetry:async()=>({available:false})};return {calls,state,api,create:()=>W.createPreparation({api,getState:()=>state,enumerate:async()=>[{deviceId:'mic'}]})};}
const soundCheck=(at=Date.now(),overrides={})=>({at,deviceId:'mic',seconds:10,completed:true,issues:[],checkVersion:2,listenState:'clean',analysis:{recommendDelay:false,uncertain:false,findings:[]},...overrides});
test('preparation executes saved jobs and distinguishes actions from real readiness',async()=>{const r=rig(),c=r.create();await c.prepare();assert.deepEqual(r.calls,['program','monitor','picture']);assert.equal(c.status().items.filter(x=>x.state==='action').length,2);assert.ok(!c.status().items.some(x=>x.key==='live'));assert.equal(c.status().items.find(x=>x.key==='program').state,'confirm');c.confirm('program');assert.equal(c.status().items.find(x=>x.key==='program').state,'done');assert.ok(r.state.settings.workflowOwnedMonitor);assert.ok(r.state.settings.workflowOwnedPicture);await c.cleanup();assert.deepEqual(r.calls.slice(-2),['stop-monitor','close-picture']);assert.equal(r.state.settings.workflowOwnedMonitor,false);});
test('preexisting tools remain open after wrap-up',async()=>{const r=rig({enabled:true,created:false}),c=r.create();await c.prepare();await c.cleanup();assert.ok(!r.calls.includes('stop-monitor'));assert.ok(!r.calls.includes('close-picture'));});
test('a failed program launch does not prevent the remaining preparation checks',async()=>{const r=rig({programError:true}),c=r.create();await c.prepare();assert.equal(c.status().items[0].state,'error');assert.ok(r.calls.includes('monitor'));assert.ok(c.status().preparedAt);});
test('duplicate preparation is coalesced and cleanup waits for an in-flight start',async()=>{const r=rig();let resolve;r.api.startMonitor=()=>new Promise(done=>resolve=done);const c=r.create(),first=c.prepare(),second=c.prepare();await new Promise(setImmediate);const stopping=c.cleanup();assert.ok(!r.calls.includes('stop-monitor'));resolve({enabled:true});await Promise.all([first,second,stopping]);assert.equal(r.calls.filter(x=>x==='program').length,1);assert.equal(r.calls.filter(x=>x==='stop-monitor').length,1);assert.equal(c.status().cleanupBusy,false);});
test('only a recent confirmed check for the same microphone can count as previously checked',async()=>{const r=rig();r.state.settings.workflowSoundCheck={at:Date.now(),deviceId:'other',issues:[]};const c=r.create();await c.prepare();assert.equal(c.status().items.find(x=>x.key==='microphone').state,'action');c.updateSound(soundCheck());assert.equal(c.status().items.find(x=>x.key==='microphone').state,'done');});
test('queue and order selection preserve independent account histories and completed orders',()=>{const state={accounts:[{id:'a',loginEvents:[{at:'old'}]}],workspaceAccountIds:['a','missing'],orders:[{id:'done',status:'已完成'},{id:'running',status:'进行中'},{id:'pending',status:'待结算'}],selectedOrderId:'done'};assert.equal(W.currentOrder(state).id,'running');assert.equal(W.queue(state)[0].loginEvents[0].at,'old');state.selectedOrderId='pending';assert.equal(W.currentOrder(state).id,'pending');assert.equal(state.orders.length,3);});

test('old sound results do not imply current readiness and network results can update without relaunching tools',async()=>{const r=rig();let now=100000000,verdict={level:'pending',title:'未检测',detail:'请检测'};r.state.settings.workflowSoundCheck=soundCheck(now-86400000);const c=W.createPreparation({api:r.api,getState:()=>r.state,clock:()=>now,enumerate:async()=>[{deviceId:'mic'}],assessNetwork:()=>verdict});await c.prepare();assert.equal(c.status().items.find(x=>x.key==='microphone').state,'action');verdict={level:'green',title:'达到建议',detail:'上传与波动已检测'};c.updateNetwork();assert.equal(c.status().items.find(x=>x.key==='network').state,'done');r.state.settings.workflowSoundCheck=soundCheck(now);await c.refreshReadiness();assert.equal(c.status().items.find(x=>x.key==='microphone').state,'done');now+=16*60000;await c.refreshReadiness();assert.equal(c.status().items.find(x=>x.key==='microphone').state,'action');assert.equal(r.calls.filter(x=>x==='program').length,1);});

test('switching accounts validates all inputs before creating a replacement and preserves evidence',()=>{const segment={id:'old',beforeShot:'original',checkpoints:[{id:'proof'}]},input={startBalance:'116M',endBalance:'108M',coinPerYuan:'400000',nextName:'第二个账号',nextStart:'80M',nextRatio:'500000'};assert.throws(()=>W.swapAccount(segment,{...input,nextStart:'abc'}));assert.equal(segment.endBalance,undefined);const result=W.swapAccount(segment,input);assert.equal(result.previous.beforeShot,'original');assert.equal(result.previous.endBalance,'108M');assert.equal(result.next.coinPerYuan,'500000');assert.deepEqual(result.next.checkpoints,[]);assert.throws(()=>W.swapAccount(segment,{...input,suitStart:'2',suitEnd:''}));assert.throws(()=>W.swapAccount(segment,{...input,nextRatio:'0'}));assert.equal(W.swapAccount(segment,{...input,endBalance:'0'}).previous.endBalance,'0');});

test('an upload margin warning can proceed without calling an unstarted stream a preparation failure',async()=>{
 const r=rig(),now=Date.now();r.state.settings.workflowSoundCheck=soundCheck(now);
 r.api.douyinTelemetry=()=>{throw Error('Push telemetry must not be required before going live');};
 const c=W.createPreparation({api:r.api,getState:()=>r.state,enumerate:async()=>[{deviceId:'mic'}],assessNetwork:()=>({level:'warn',code:'upload-margin',title:'达到最低门槛',detail:'38 Mbps'})});
 await c.prepare();c.confirm('program');c.confirm('picture');
 const summary=W.preparationSummary(c.status().items);assert.equal(summary.level,'warning');assert.equal(summary.canProceed,true);assert.equal(summary.pending,0);assert.equal(summary.warnings,1);assert.ok(!c.status().items.some(x=>x.key==='live'));
});

test('below-minimum, skipped and missing checks never turn into a passed check',async()=>{
 const r=rig();let below=true;const c=W.createPreparation({api:r.api,getState:()=>r.state,assessNetwork:()=>below?{level:'warn',code:'below-minimum',title:'未达到最低门槛',detail:'20 Mbps'}:{level:'pending',title:'未检测',detail:'请检测'}});await c.prepare();
 assert.equal(W.preparationSummary(c.status().items).level,'blocked');c.skip('network');assert.equal(c.status().items.find(x=>x.key==='network').state,'blocked');assert.notEqual(W.preparationSummary(c.status().items).level,'ready');
 below=false;c.updateNetwork();c.skip('network');assert.equal(c.status().items.find(x=>x.key==='network').state,'skipped');c.updateSound({issues:[]});assert.notEqual(c.status().items.find(x=>x.key==='microphone').state,'done');
});

test('changing the preferred or default microphone invalidates a previous good sound check',async()=>{
 const r=rig(),now=Date.now();r.state.settings.workflowSoundCheck=soundCheck(now,{groupId:'one',usingDefault:true});let group='one';
 const c=W.createPreparation({api:r.api,getState:()=>r.state,enumerate:async()=>[{deviceId:'mic',groupId:'one'},{deviceId:'default',groupId:group}]});await c.prepare();assert.equal(c.status().items.find(x=>x.key==='microphone').state,'done');
 group='two';await c.refreshReadiness();assert.equal(c.status().items.find(x=>x.key==='microphone').state,'action');group='one';r.state.settings.workflowMicId='different';await c.refreshReadiness();assert.equal(c.status().items.find(x=>x.key==='microphone').state,'action');
});

test('legacy, pending, heard-noise and significant sound checks stay out of confirmed readiness',async()=>{
 const r=rig(),now=Date.now(),c=W.createPreparation({api:r.api,getState:()=>r.state,clock:()=>now,enumerate:async()=>[{deviceId:'mic'}]});await c.prepare();
 for(const [value,state,text] of [
  [{at:now,deviceId:'mic',seconds:10,completed:true,issues:[]},'action',/没有试听确认/],
  [soundCheck(now,{listenState:'pending'}),'action',/等本机分析或试听确认/],
  [soundCheck(now,{listenState:'noise',heardNoise:true,requiresRetest:true}),'retest',/重新试音/],
  [soundCheck(now,{analysis:{recommendDelay:true,uncertain:true,findings:[{significant:true}]}}),'retest',/建议调整/],
 ]){c.updateSound(value);const row=c.status().items.find(x=>x.key==='microphone');assert.equal(row.state,state);assert.match(row.detail,text);}
});

test('an unverified monitor start cannot claim readiness or ownership',async()=>{
 const r=rig();r.api.startMonitor=async()=>({enabled:false});const c=r.create();await c.prepare();assert.equal(c.status().items.find(x=>x.key==='monitor').state,'error');assert.equal(r.state.settings.workflowOwnedMonitor,undefined);
});

test('background timer start defers confirmation until Lightfield is visible',()=>{
 const pending=[{key:'network',state:'action'},{key:'microphone',state:'done'}];
 const ready=[{key:'network',state:'done'},{key:'microphone',state:'warning'}];
 const hidden=W.startSessionGate({items:pending,preparedAt:123,windowVisible:false});
 assert.deepEqual(hidden.summary,W.preparationSummary(pending));
 assert.equal(hidden.needsConfirmation,true);
 assert.equal(hidden.deferToVisibleWindow,true);
 const visible=W.startSessionGate({items:pending,preparedAt:123,windowVisible:true});
 assert.equal(visible.needsConfirmation,true);
 assert.equal(visible.deferToVisibleWindow,false);
 assert.equal(W.startSessionGate({items:ready,preparedAt:123,windowVisible:false}).deferToVisibleWindow,false);
 assert.equal(W.startSessionGate({items:[],preparedAt:null,windowVisible:false}).deferToVisibleWindow,true);
});
