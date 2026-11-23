(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.QingchangShortcutModel=api;})(typeof globalThis!=='undefined'?globalThis:this,()=>{
 const ACTIONS=[
  {key:'recordToggle',label:'开始 / 结束录屏',group:'recording'},
  {key:'quickStart',label:'开始总资产',group:'quick'},
  {key:'quickCashStart',label:'开始哈夫币',group:'quick'},
  {key:'quickEnd',label:'结束总资产',group:'quick'},
  {key:'quickCashEnd',label:'结束哈夫币',group:'quick'},
  {key:'session',label:'开播 / 下播计时',group:'stream'},
  {key:'marker',label:'精彩标记',group:'stream'},
  {key:'monitorToggle',label:'显示 / 隐藏监测条',group:'other'}
 ];
 const ACTION_KEYS=ACTIONS.map(item=>item.key);
 const ACTION_MAP=Object.fromEntries(ACTIONS.map(item=>[item.key,item]));
 const MODIFIERS=['Control','Alt','Shift','Win'];
 const MOUSE_KEYS=['MouseLeft','MouseRight','MouseMiddle','Mouse4','Mouse5'];
 const NAMED_KEYS={
  ESC:'Escape',ESCAPE:'Escape',SPACE:'Space',TAB:'Tab',ENTER:'Enter',RETURN:'Enter',
  BACKSPACE:'Backspace',DELETE:'Delete',DEL:'Delete',INSERT:'Insert',INS:'Insert',
  HOME:'Home',END:'End',PAGEUP:'PageUp',PAGEDOWN:'PageDown',
  UP:'Up',ARROWUP:'Up',DOWN:'Down',ARROWDOWN:'Down',LEFT:'Left',ARROWLEFT:'Left',RIGHT:'Right',ARROWRIGHT:'Right',
  MOUSELEFT:'MouseLeft',LBUTTON:'MouseLeft',LEFTMOUSE:'MouseLeft',
  MOUSERIGHT:'MouseRight',RBUTTON:'MouseRight',RIGHTMOUSE:'MouseRight',
  MOUSEMIDDLE:'MouseMiddle',MBUTTON:'MouseMiddle',MIDDLEMOUSE:'MouseMiddle',
  MOUSE4:'Mouse4',XBUTTON1:'Mouse4',MOUSEX1:'Mouse4',
  MOUSE5:'Mouse5',XBUTTON2:'Mouse5',MOUSEX2:'Mouse5',
  '`':'Backquote','-':'Minus','=':'Equal','[':'BracketLeft',']':'BracketRight','\\':'Backslash',
  ';':'Semicolon',"'":'Quote',',':'Comma','.':'Period','/':'Slash'
 };
 const PUNCTUATION=new Set(['Backquote','Minus','Equal','BracketLeft','BracketRight','Backslash','Semicolon','Quote','Comma','Period','Slash']);
 function raw(value){return String(value??'').trim();}
 function canonicalToken(value){
  const token=raw(value).replace(/^Ctrl$/i,'Control').replace(/^Cmd$/i,'Win').replace(/^Windows$/i,'Win').toUpperCase();
  if(!token)return '';
  if(MODIFIERS.some(item=>item.toUpperCase()===token))return MODIFIERS.find(item=>item.toUpperCase()===token);
  if(/^F(?:[1-9]|1[0-9]|2[0-4])$/.test(token))return token;
  if(/^[A-Z]$/.test(token))return token;
  if(/^[0-9]$/.test(token))return token;
  if(/^NUMPAD[0-9]$/.test(token))return `Numpad${token.slice(-1)}`;
  if(NAMED_KEYS[token])return NAMED_KEYS[token];
  return '';
 }
 function normalizeKey(value){
  const text=raw(value).replace(/CommandOrControl/gi,'Control').replace(/\bCtrl\b/gi,'Control');
  if(!text)return '';
  const parts=text.split('+').map(item=>item.trim()).filter(Boolean);
  if(!parts.length)return '';
  const tokens=parts.map(canonicalToken);
  if(tokens.some(item=>!item))return '';
  const modifiers=MODIFIERS.filter(modifier=>tokens.some(item=>item===modifier));
  const keys=tokens.filter(item=>!MODIFIERS.includes(item));
  if(keys.length!==1)return '';
  return [...modifiers,keys[0]].join('+');
 }
 function keyId(value){return normalizeKey(value).toLowerCase();}
 function formatKey(value){
  const key=normalizeKey(value);
  if(!key)return '未设置';
  const labels={
   Control:'Ctrl',MouseLeft:'鼠标左键',MouseRight:'鼠标右键',MouseMiddle:'鼠标中键',
   Mouse4:'鼠标侧键 1',Mouse5:'鼠标侧键 2',Space:'空格',Backquote:'`',Minus:'-',Equal:'=',
   BracketLeft:'[',BracketRight:']',Backslash:'\\',Semicolon:';',Quote:"'",Comma:',',Period:'.',Slash:'/'
  };
  return key.split('+').map(item=>labels[item]||item).join(' + ');
 }
 function isMouse(value){const key=normalizeKey(value);return MOUSE_KEYS.some(item=>key.split('+').at(-1)===item);}
 function isSingleKey(value){const key=normalizeKey(value);return !!key&&!key.includes('+');}
 function isDangerous(value){
  const key=normalizeKey(value);
  if(!key)return false;
  const main=key.split('+').at(-1);
  if(['MouseLeft','MouseRight','MouseMiddle'].includes(main))return true;
  return !key.includes('+')&&!/^F(?:[1-9]|1[0-9]|2[0-4])$/.test(main)&&!['Mouse4','Mouse5'].includes(main);
 }
 function suggestedGameOnly(value){return isMouse(value)||isDangerous(value);}
 function actionMeta(action){return ACTION_MAP[action]||{key:action,label:action,group:'other'};}
 function normalizeShortcuts(value={}){const source=value&&typeof value==='object'?value:{};return Object.fromEntries(ACTION_KEYS.map(action=>[action,normalizeKey(source[action])]));}
 function normalizeScopes(value={}){const source=value&&typeof value==='object'?value:{};return Object.fromEntries(ACTION_KEYS.map(action=>[action,source[action]==='game'?'game':'global']));}
 function conflictFor(action,key,shortcuts={}){
  const wanted=keyId(key);
  if(!wanted)return null;
  const other=ACTION_KEYS.find(item=>item!==action&&keyId(shortcuts?.[item])===wanted);
  return other?{action:other,...actionMeta(other),key:normalizeKey(shortcuts?.[other])}:null;
 }
 function conflicts(shortcuts={}){
  const groups=new Map();
  for(const action of ACTION_KEYS){
   const id=keyId(shortcuts?.[action]);
   if(!id)continue;
   if(!groups.has(id))groups.set(id,[]);
   groups.get(id).push(action);
  }
  return [...groups.values()].filter(actions=>actions.length>1).flat();
 }
 function defaultBindings(){return {
  shortcuts:Object.fromEntries(ACTION_KEYS.map(action=>[action,''])),
  scopes:Object.fromEntries(ACTION_KEYS.map(action=>[action,'global']))
 };}
 function migrateLegacySettings(settings={}){
  const target=settings&&typeof settings==='object'?settings:{};
  const source=target.shortcuts&&typeof target.shortcuts==='object'?target.shortcuts:{};
  let changed=false;
  if(target.shortcutBindingsMigrated!==true){
   const legacyMonitor=normalizeKey(target.monitor?.shortcut);
   if(!normalizeKey(source.monitorToggle)&&legacyMonitor){
    source.monitorToggle=legacyMonitor;
    changed=true;
   }
   target.shortcutBindingsMigrated=true;
   changed=true;
  }
  target.shortcuts=normalizeShortcuts(source);
  target.shortcutScopes=normalizeScopes(target.shortcutScopes);
  return {changed,settings:target};
 }
 return {
  ACTIONS,ACTION_KEYS,ACTION_MAP,MODIFIERS,MOUSE_KEYS,
  normalizeKey,keyId,formatKey,isMouse,isSingleKey,isDangerous,suggestedGameOnly,
  actionMeta,normalizeShortcuts,normalizeScopes,conflictFor,conflicts,defaultBindings,migrateLegacySettings
 };
});
