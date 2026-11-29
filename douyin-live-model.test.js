const test=require('node:test');
const assert=require('node:assert/strict');
const M=require('./douyin-live-model');

test('normalizeRoom extracts a room id from a share URL with query parameters',()=>{
 assert.deepEqual(M.normalizeRoom('https://live.douyin.com/18257066846?enter_from_merge=web&anchor_id=1'),{
  ok:true,
  roomId:'18257066846',
  roomUrl:'https://live.douyin.com/18257066846?enter_from_merge=web&anchor_id=1',
  canonicalUrl:'https://live.douyin.com/18257066846',
  error:''
 });
});

test('normalizeRoom rejects non-live or malformed links with the user-facing message',()=>{
 for(const value of ['https://www.douyin.com/18257066846','https://live.douyin.com/not-a-room','not a url','']){
  const result=M.normalizeRoom(value);
  assert.equal(result.ok,false);
  assert.match(result.error,/直播间号|粘贴/);
 }
});

test('normalizeSettings keeps an enabled preference only as a boolean',()=>{
 assert.deepEqual(M.normalizeSettings({roomUrl:'https://live.douyin.com/18257066846?x=1',captureEnabled:1}),{
  roomUrl:'https://live.douyin.com/18257066846?x=1',
  roomId:'18257066846',
  captureEnabled:false
 });
 assert.equal(M.normalizeSettings({roomUrl:'https://live.douyin.com/18257066846',captureEnabled:true}).captureEnabled,true);
});

test('message deduper rejects repeated ids and survives a bounded reset',()=>{
 const deduper=M.createMessageDeduper({limit:100});
 assert.equal(deduper.add('WebcastChatMessage:one'),true);
 assert.equal(deduper.add('WebcastChatMessage:one'),false);
 for(let index=0;index<101;index+=1)deduper.add(`chat-${index}`);
 assert.equal(deduper.size,1);
 assert.equal(deduper.add('WebcastChatMessage:one'),true);
});

test('statusLabel distinguishes recording, reconnect and disabled states',()=>{
 assert.equal(M.statusLabel({state:'recording'},{}),'弹幕记录：正在记录');
 assert.equal(M.statusLabel({state:'reconnecting'},{}),'弹幕记录：连接断了，正在重连');
 assert.equal(M.statusLabel({}, {captureEnabled:false,roomId:'18257066846'}),'弹幕记录：未开启');
});
