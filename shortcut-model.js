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
  CAPS:'CapsLock',CAPSLOCK:'CapsLock','CAPS LOCK':'CapsLock',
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
  if(keys.length===0&&tokens.length===1&&MODIFIERS.includes(tokens[0]))return tokens[0];
  if(keys.length!==1)return '';
  return [...modifiers,keys[0]].join('+');
 }
 function keyId(value){return normalizeKey(value).toLowerCase();}
 function formatKeyParts(value){
  const key=normalizeKey(value);
  if(!key)return [];
  const labels={
   Control:'Ctrl',MouseLeft:'鼠标左键',MouseRight:'鼠标右键',MouseMiddle:'鼠标中键',
   Mouse4:'鼠标侧键 1',Mouse5:'鼠标侧键 2',Space:'空格',CapsLock:'Caps Lock',Backquote:'`',Minus:'-',Equal:'=',
   BracketLeft:'[',BracketRight:']',Backslash:'\\',Semicolon:';',Quote:"'",Comma:',',Period:'.',Slash:'/'
  };
  return key.split('+').map(item=>labels[item]||item);
 }
 function formatKey(value){
  const parts=formatKeyParts(value);
  return parts.length?parts.join(' + '):'未设置';
 }
  function badgeMarkup(value,{link=true}={}){
    const parts=formatKeyParts(value);
    if(!parts.length){
      return link
        ? '<button type="button" class="qc-hotkey-badge is-missing" data-nav="settings" data-settings-tab="shortcuts">设快捷键</button>'
        : '<span class="qc-hotkey-badge is-missing"><span>设快捷键</span></span>';
    }
    const escape=part=>String(part).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
    return `<span class="qc-hotkey-badge">${parts.map((part,index)=>`${index?'<i aria-hidden="true">+</i>':''}<kbd class="qc-kbd">${escape(part)}</kbd>`).join('')}</span>`;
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
 function screenshotNoticeAcknowledged(notices={}){
  return Boolean(String(notices?.screenshot?.at||'').trim());
 }
 // 三角洲默认键和显卡/平台冲突来源：
 // https://gl.ali213.net/html/2025-6/1664433.html
 // https://gl.ali213.net/html/2026-1/1742349.html
 const BLOCKED_GAME_KEYS={
  'Alt+F4':'会直接关闭游戏',
  'Alt+Tab':'会切到其他窗口',
  'Alt+Escape':'会让游戏失去焦点',
  'Alt+Enter':'会切换游戏全屏模式'
 };
 const GAME_KEY_DESCRIPTIONS={
  F1:'F1 在游戏里是干员技能',
  F2:'F2 会打开表情轮盘',
  F3:'F3 会打开健康界面',
  F4:'F4 会确认游戏弹窗',
  F5:'F5 会打开商城或拒绝游戏弹窗',
  Tab:'Tab 在游戏里会打开背包相关界面',
  Escape:'Esc 会关闭当前游戏界面',
  Enter:'Enter 会确认聊天或游戏弹窗',
  Space:'空格会影响游戏中的跳跃或确认',
  CapsLock:'Caps Lock 会改变聊天输入状态',
  Shift:'单按 Shift 容易和游戏操作同时触发',
  Control:'单按 Ctrl 容易和游戏操作同时触发'
 };
 const SINGLE_GAME_KEYS=new Set([
  ...'123456',
  ...'WASDQERFGCVBMHXZTY'.split(''),
  'Tab','Escape','Enter','Space','CapsLock','Shift','Control','Alt'
 ]);
 const ALT_GAME_KEYS={
  'Alt+D':'Alt+D 会快速丢弃物资',
  'Alt+K':'Alt+K 会切换夜视仪',
  'Alt+X':'Alt+X 会检视特殊装备',
  'Alt+P':'Alt+P 会改变发言模式',
  'Alt+V':'Alt+V 会检视战术道具',
  'Alt+G':'Alt+G 会检视战术道具'
 };
 const OTHER_GAME_KEYS={
  'Control+M':'Ctrl+M 会屏蔽队友',
  'Control+F':'Ctrl+F 会抢物资',
  'Shift+W':'Shift+W 会伪装成人机步'
 };
 const GRAPHICS_GAME_KEYS={
  'Alt+F1':'Alt+F1 会触发 N 卡截图',
  'Alt+F9':'Alt+F9 会触发 N 卡录像',
  'Alt+F10':'Alt+F10 会保存 N 卡回放',
  'Alt+Z':'Alt+Z 会打开 N 卡面板',
  F12:'F12 会触发 Steam 截图'
 };
 function shortcutCompatibility(value){
  const key=normalizeKey(value);
  if(!key)return {key:'',level:'none',reason:''};
  if(BLOCKED_GAME_KEYS[key]){
   return {
    key,level:'blocked',
    reason:`${BLOCKED_GAME_KEYS[key]}，不能设为快捷键。`
   };
  }
  if(key.split('+').includes('Win')){
   return {
    key,level:'blocked',
    reason:'带 Win 键会打开 Windows 系统界面，可能让游戏失去焦点，不能设为快捷键。'
   };
  }
  const details=[];
  const main=key.split('+').at(-1);
  if(GAME_KEY_DESCRIPTIONS[key])details.push(GAME_KEY_DESCRIPTIONS[key]);
  if(ALT_GAME_KEYS[key])details.push(ALT_GAME_KEYS[key]);
  if(OTHER_GAME_KEYS[key])details.push(OTHER_GAME_KEYS[key]);
  if(GRAPHICS_GAME_KEYS[key])details.push(GRAPHICS_GAME_KEYS[key]);
  if(key.includes('Alt+')&&!BLOCKED_GAME_KEYS[key]&&!ALT_GAME_KEYS[key]){
   details.push('Alt 组合容易误触快速换装');
  }
  if(SINGLE_GAME_KEYS.has(key)&&!details.length){
   if(/^[1-6]$/.test(key))details.push(`${key} 在游戏里可能切换物品或使用快捷道具`);
   else if(/^[A-Z]$/.test(key))details.push(`${key} 在游戏里是常用操作键`);
   else details.push(`${formatKey(key)} 会和游戏常用操作同时触发`);
  }
  if(!details.length)return {key,level:'safe',reason:''};
  return {
   key,level:'warn',
   reason:`${[...new Set(details)].join('；')}。按了会同时触发，建议换成 F6 到 F11。`
  };
 }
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
  normalizeKey,keyId,formatKey,formatKeyParts,badgeMarkup,isMouse,isSingleKey,isDangerous,suggestedGameOnly,
  actionMeta,screenshotNoticeAcknowledged,shortcutCompatibility,normalizeShortcuts,normalizeScopes,conflictFor,conflicts,defaultBindings,migrateLegacySettings
 };
});
