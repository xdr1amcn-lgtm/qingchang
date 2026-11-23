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
