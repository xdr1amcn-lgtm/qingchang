const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const K=require('./shortcut-manager');

function fakeInput(){
 const events=new EventEmitter();
 const calls=[];
 return {
  events,calls,configured:[],
  async start(){calls.push('start');},
  async configure(value){calls.push('configure');this.configured=value;},
  async capture(){calls.push('capture');},
  async cancelCapture(){calls.push('cancel-capture');},
  stop(){calls.push('stop');}
 };
}

test('new users keep all actions unbound instead of receiving hidden defaults',async()=>{
 const input=fakeInput();
 const manager=K.createShortcutManager({input});
 const status=await manager.apply({}, {});
 assert.equal(status.recordToggle.key,'');
 assert.equal(status.recordToggle.unbound,true);
 assert.equal(status.recordToggle.ok,false);
 assert.equal(input.configured.length,0);
});

test('existing configured bindings are preserved and scoped bindings reach Windows input',async()=>{
 const input=fakeInput();
 const manager=K.createShortcutManager({input});
 const status=await manager.apply({session:'F8',recordToggle:'Control+Alt+R'},{recordToggle:'game'});
 assert.equal(status.session.ok,true);
 assert.equal(status.recordToggle.scope,'game');
 assert.deepEqual(input.configured.map(item=>item.action).sort(),['recordToggle','session']);
});

test('conflicts identify the other action and do not replace it without confirmation',async()=>{
 const input=fakeInput();
 let saved=null;
 const manager=K.createShortcutManager({input,saveBindings:async value=>{saved=value;}});
 await manager.apply({session:'F8'},{});
 const result=await manager.bind('recordToggle','F8','global');
 assert.equal(result.ok,false);
 assert.equal(result.code,'conflict');
 assert.equal(result.conflict.action,'session');
 assert.match(result.message,/开播 \/ 下播计时/);
 assert.equal(saved,null);
});

test('an explicitly confirmed replacement unbinds the old action and survives persistence',async()=>{
 const input=fakeInput();
 let saved=null;
 const manager=K.createShortcutManager({input,saveBindings:async value=>{saved=value;}});
 await manager.apply({session:'F8'},{});
 const result=await manager.bind('recordToggle','F8','game',{replaceConflict:true});
 assert.equal(result.ok,true);
 assert.equal(result.shortcuts.recordToggle,'F8');
 assert.equal(result.shortcuts.session,'');
 assert.equal(result.scopes.recordToggle,'game');
 assert.equal(saved.shortcuts.session,'');
});

test('capture resolves single keys, combinations and mouse buttons, and cancellation is explicit',async()=>{
 const input=fakeInput();
 const manager=K.createShortcutManager({input});
 const pending=manager.capture('quickStart');
 await new Promise(resolve=>setImmediate(resolve));
 assert.ok(input.calls.includes('capture'));
 input.events.emit('event',{type:'capture',key:'Mouse4'});
 const result=await pending;
 assert.equal(result.key,'Mouse4');
 assert.equal(result.suggestedGameOnly,true);

 const second=manager.capture('marker');
 input.events.emit('event',{type:'cancel'});
 assert.deepEqual(await second,{ok:false,canceled:true});
});

test('trigger events use the same action payload used by the renderer',async()=>{
 const input=fakeInput();
 const sent=[];
 const manager=K.createShortcutManager({input,send:value=>sent.push(value)});
 await manager.apply({recordToggle:'Mouse5'},{});
 input.events.emit('event',{type:'trigger',action:'recordToggle',key:'Mouse5',at:123});
 assert.equal(sent[0].action,'recordToggle');
 assert.equal(sent[0].key,'Mouse5');
});

test('focus-changing shortcuts are rejected before persistence',async()=>{
 const input=fakeInput();
 let saved=false;
 const manager=K.createShortcutManager({input,saveBindings:async()=>{saved=true;}});
 await manager.apply({}, {});
 const result=await manager.bind('recordToggle','Alt+Tab','global');
 assert.equal(result.ok,false);
 assert.equal(result.code,'blocked');
 assert.equal(result.compatibility.level,'blocked');
 assert.equal(saved,false);
});

test('capture results include the game conflict warning for the renderer',async()=>{
 const input=fakeInput();
 const manager=K.createShortcutManager({input});
 const pending=manager.capture('quickStart');
 input.events.emit('event',{type:'capture',key:'F5'});
 const result=await pending;
 assert.equal(result.ok,true);
 assert.equal(result.compatibility.level,'warn');
 assert.match(result.compatibility.reason,/商城|拒绝/);
});

test('stuck-key and hook recovery health events restore bound status and reach the host',async()=>{
 const input=fakeInput();
 const health=[];
 const manager=K.createShortcutManager({input,onHealth:value=>health.push(value)});
 await manager.apply({session:'F8'},{});
 input.events.emit('event',{type:'health',state:'stuck-keys-cleared',message:'超过 5 秒没有松开',at:100});
 assert.match(manager.status().session.message,/已自动恢复按键状态/);
 input.events.emit('event',{type:'health',state:'hook-reinstalled',message:'已重装',at:200});
 assert.equal(manager.isReady(),true);
 assert.match(manager.status().session.message,/已自动恢复快捷键监听/);
 assert.deepEqual(health.map(item=>item.state),['stuck-keys-cleared','hook-reinstalled']);
});
