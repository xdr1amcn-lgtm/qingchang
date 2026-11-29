(function(root,factory){
 const value=factory();
 if(typeof module==='object'&&module.exports)module.exports=value;
 else root.QingchangDouyinLiveModel=value;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 const DEFAULT_SETTINGS={roomUrl:'',roomId:'',captureEnabled:false};
 function text(value){return String(value??'').trim();}
 function normalizeRoom(input){
  const raw=text(input);
  if(!raw)return {ok:false,roomId:'',roomUrl:'',canonicalUrl:'',error:'请粘贴抖音直播间链接'};
  let url;
  try{url=new URL(raw);}catch{return {ok:false,roomId:'',roomUrl:raw,canonicalUrl:'',error:'没认出直播间号，请粘贴 live.douyin.com 开头的链接'};}
  if(url.protocol!=='https:'&&url.protocol!=='http:')return {ok:false,roomId:'',roomUrl:raw,canonicalUrl:'',error:'没认出直播间号，请粘贴 live.douyin.com 开头的链接'};
  if(url.hostname.toLowerCase()!=='live.douyin.com')return {ok:false,roomId:'',roomUrl:raw,canonicalUrl:'',error:'没认出直播间号，请粘贴 live.douyin.com 开头的链接'};
  const match=/^\/(\d{3,32})\/?$/.exec(url.pathname);
  if(!match)return {ok:false,roomId:'',roomUrl:raw,canonicalUrl:'',error:'没认出直播间号，请粘贴 live.douyin.com 开头的链接'};
  const roomId=match[1];
  return {ok:true,roomId,roomUrl:raw,canonicalUrl:`https://live.douyin.com/${roomId}`,error:''};
 }
 function normalizeSettings(input={}){
  const room=normalizeRoom(input?.roomUrl);
  return {
   roomUrl:room.ok?text(input.roomUrl):text(input?.roomUrl),
   roomId:room.ok?room.roomId:text(input?.roomId),
   captureEnabled:input?.captureEnabled===true
  };
 }
 function createMessageDeduper({limit=50000}={}){
  const seen=new Set();
  const max=Math.max(100,Math.min(200000,Math.round(Number(limit)||50000)));
  return {
   has(key){return seen.has(String(key));},
   add(key){const value=String(key);if(!value||seen.has(value))return false;seen.add(value);if(seen.size>max)seen.clear();return true;},
   clear(){seen.clear();},
   get size(){return seen.size;}
  };
 }
 function statusLabel(status={},settings={}){
  if(status?.state==='recording')return '弹幕记录：正在记录';
  if(status?.state==='connecting')return '弹幕记录：正在连接';
  if(status?.state==='reconnecting')return '弹幕记录：连接断了，正在重连';
  if(settings?.captureEnabled===true&&settings?.roomId)return '弹幕记录：未开始';
  return '弹幕记录：未开启';
 }
 function sessionFolderName(sessionId){
  const value=text(sessionId).replace(/[^A-Za-z0-9._-]/g,'_').replace(/^\.+/,'').slice(0,120);
  return value||'unknown-session';
 }
 return {DEFAULT_SETTINGS,normalizeRoom,normalizeSettings,createMessageDeduper,statusLabel,sessionFolderName};
});
