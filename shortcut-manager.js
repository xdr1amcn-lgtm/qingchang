const S=require('./shortcut-model');

function emptyStatuses(message='未设置'){
 return Object.fromEntries(S.ACTION_KEYS.map(action=>[action,{key:'',ok:false,unbound:true,message}]));
}

function createShortcutManager(options={}){
 const input=options.input;
 const send=typeof options.send==='function'?options.send:()=>{};
 const onHealth=typeof options.onHealth==='function'?options.onHealth:()=>{};
 const saveBindings=typeof options.saveBindings==='function'?options.saveBindings:async()=>{};
 let shortcuts=S.normalizeShortcuts({});
 let scopes=S.normalizeScopes({});
 let statuses=emptyStatuses();
 let ready=false;
 let lastError='';
 let captureTask=null;
 let captureResolve=null;
 let captureTimer=null;
 let health={state:'unknown',message:'',at:0};

 function boundStatus(){
  return Object.fromEntries(S.ACTION_KEYS.map(action=>[action,{
   key:shortcuts[action],ok:!!shortcuts[action],unbound:!shortcuts[action],
   scope:scopes[action],message:shortcuts[action]?'已启用':'未设置'
  }]));
 }
 function conflictsInSettings(){
  const grouped=new Map();
  for(const action of S.ACTION_KEYS){
   const id=S.keyId(shortcuts[action]);
   if(!id)continue;
   if(!grouped.has(id))grouped.set(id,[]);
   grouped.get(id).push(action);
  }
  return [...grouped.values()].filter(actions=>actions.length>1);
 }
 async function apply(settings={},scopeSettings={},force=false){
  const nextShortcuts=S.normalizeShortcuts(settings);
  const nextScopes=S.normalizeScopes(scopeSettings);
  const unchanged=!force&&S.ACTION_KEYS.every(action=>
   nextShortcuts[action]===shortcuts[action]&&nextScopes[action]===scopes[action]
  );
  if(unchanged&&ready)return statuses;
  shortcuts=nextShortcuts;
  scopes=nextScopes;
  const conflictGroups=conflictsInSettings();
  const conflictMap=new Map();
  for(const actions of conflictGroups){
   for(const action of actions){
    const others=actions.filter(other=>other!==action).map(other=>S.actionMeta(other).label);
    conflictMap.set(action,`与「${others.join(' / ')}」使用了相同按键`);
   }
  }
  statuses=boundStatus();
  for(const action of S.ACTION_KEYS){
   if(!shortcuts[action])continue;
   if(conflictMap.has(action)){
    statuses[action]={...statuses[action],ok:false,conflict:true,message:`按键冲突：${conflictMap.get(action)}`};
   }
  }
  try{
   await input.start();
   const bindings=S.ACTION_KEYS.filter(action=>shortcuts[action]&&statuses[action]?.ok).map(action=>({
    action,key:shortcuts[action],scope:scopes[action]
   }));
   await input.configure(bindings);
   ready=true;
   lastError='';
  }catch(error){
   ready=false;
   lastError=error.message||'Windows 没有接上按键监听，请点“重新启用快捷键”再试。';
   for(const action of S.ACTION_KEYS){
    if(!shortcuts[action])continue;
    statuses[action]={...statuses[action],ok:false,message:`快捷键没有启用：${lastError}`};
   }
  }
  return statuses;
 }
 function resolveCapture(result){
  if(captureTimer){clearTimeout(captureTimer);captureTimer=null;}
  const resolve=captureResolve;
  captureResolve=null;
  captureTask=null;
  if(resolve)resolve(result);
 }
 async function capture(action){
  const meta=S.ACTION_MAP[action];
  if(!meta)throw new Error('快捷键动作无效');
  if(captureTask)await cancelCapture();
  captureTask=action;
  const pending=new Promise(resolve=>{
   captureResolve=resolve;
   captureTimer=setTimeout(async()=>{
    try{await input.cancelCapture();}catch{}
    resolveCapture({ok:false,canceled:true,error:'等待按键超时，请重新设置'});
   },120000);
  });
  try{
   await input.start();
   await input.capture();
  }
  catch(error){
    resolveCapture({ok:false,error:error.message||'Windows 没有接上按键监听，请点“重新启用快捷键”再试。'});
  }
  return pending;
 }
 async function cancelCapture(){
  try{await input.cancelCapture();}catch{}
  if(captureResolve)resolveCapture({ok:false,canceled:true});
 }
 async function bind(action,key,scope='global',{replaceConflict=false}={}){
  const meta=S.ACTION_MAP[action];
  if(!meta)throw new Error('快捷键动作无效');
  const normalized=key?S.normalizeKey(key):'';
  if(key&&!normalized)throw new Error('无法识别这个按键，请重新按下键盘或鼠标键');
  const compatibility=S.shortcutCompatibility(normalized);
  if(compatibility.level==='blocked'){
   return {
    ok:false,code:'blocked',compatibility,
    message:compatibility.reason
   };
  }
  const nextShortcuts={...shortcuts,[action]:normalized};
  const nextScopes={...scopes,[action]:scope==='game'?'game':'global'};
  const conflict=S.conflictFor(action,normalized,nextShortcuts);
  if(conflict&&!replaceConflict){
   return {
    ok:false,code:'conflict',conflict,
    message:`${S.formatKey(normalized)} 已绑定到「${conflict.label}」`
   };
  }
  if(conflict&&replaceConflict){
   nextShortcuts[conflict.action]='';
   nextScopes[conflict.action]='global';
  }
  try{await input.cancelCapture();}catch{}
  await saveBindings({shortcuts:nextShortcuts,scopes:nextScopes});
  const nextStatus=await apply(nextShortcuts,nextScopes,true);
  return {ok:true,shortcuts:{...nextShortcuts},scopes:{...nextScopes},status:nextStatus};
 }
 async function unbind(action){
  return bind(action,'','global',{replaceConflict:true});
 }
 function handleEvent(event={}){
  if(event.type==='trigger'&&event.action){
   send({action:event.action,source:'windows-input',key:event.key,at:event.at});
   return;
  }
  if(event.type==='capture'&&captureTask){
   const normalized=S.normalizeKey(event.key);
   const compatibility=S.shortcutCompatibility(normalized);
   resolveCapture({
    ok:!!normalized,action:captureTask,key:normalized,label:S.formatKey(normalized),
    dangerous:S.isDangerous(normalized),suggestedGameOnly:S.suggestedGameOnly(normalized),
    compatibility,
    error:normalized?'':'无法识别这个按键'
   });
   return;
  }
  if(event.type==='cancel'&&captureTask){
   resolveCapture({ok:false,canceled:true});
   return;
  }
  if(event.type==='error'){
   ready=false;
   lastError=event.message||'快捷键接收中断了，请重新启用。';
   for(const action of S.ACTION_KEYS){
    if(!shortcuts[action])continue;
    statuses[action]={...statuses[action],ok:false,message:lastError};
   }
  }
  if(event.type==='health'){
   const state=String(event.state||'');
   health={state,message:String(event.message||''),at:Number(event.at)||Date.now()};
   if(state==='hook-reinstalled'||state==='stuck-keys-cleared'||state==='input-state-reset'){
    ready=true;
    lastError='';
    statuses=boundStatus();
    statuses=Object.fromEntries(Object.entries(statuses).map(([action,item])=>[
     action,
     item.ok?{...item,message:state==='stuck-keys-cleared'?'已自动恢复按键状态':state==='hook-reinstalled'?'已自动恢复快捷键监听':'已重新连接快捷键监听'}:item
    ]));
   }
   onHealth({...health});
  }
 }
 if(input)input.events.on('event',handleEvent);
 return {
  apply,capture,cancelCapture,bind,unbind,
  status:()=>({...statuses}),
  shortcuts:()=>({...shortcuts}),
  scopes:()=>({...scopes}),
  error:()=>lastError,
  isReady:()=>ready,
  health:()=>({...health}),
  shutdown:()=>{try{input?.stop();}catch{}}
 };
}

module.exports={createShortcutManager,DEFAULTS:Object.fromEntries(S.ACTION_KEYS.map(action=>[action,''])),ACTIONS:S.ACTION_KEYS,canonicalKey:S.keyId};
