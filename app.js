const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const appRoot = $('#app');
const shellLayer = $('#shell-layer');
const modalLayer = $('#modal-layer');
const viewerLayer = $('#viewer-layer');
const toastRegion = $('#toast-region');
const api = window.qingchang;
const rendererErrorTimestamps=[];
const rendererErrorSignatures=new Map();
function rendererErrorText(value,limit=2000){
 return String(value??'')
  .replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=\r\n]+/gi,'data:image/[REDACTED]')
  .replace(/(password|passwd|pwd|token|secret|authorization|cookie|api[_-]?key|stream[_-]?key)\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,'$1=[REDACTED]')
  .replace(/[A-Za-z0-9+/]{512,}={0,2}/g,'[BASE64 REDACTED]')
  .slice(0,limit);
}
function reportRendererError(kind,message,source='',line=0,column=0,stack=''){
 try{
  const now=Date.now();
  while(rendererErrorTimestamps.length&&now-rendererErrorTimestamps[0]>=60000)rendererErrorTimestamps.shift();
  if(rendererErrorTimestamps.length>=20)return false;
  const payload={
   kind:rendererErrorText(kind,40),
   message:rendererErrorText(message,2000)||'未知页面错误',
   source:rendererErrorText(source,1000),
   line:Number(line)||0,
   column:Number(column)||0,
   stack:rendererErrorText(stack,4000)
  };
  const signature=[payload.kind,payload.message,payload.source,payload.line].join('|');
  if(now-(rendererErrorSignatures.get(signature)||0)<5000)return false;
  rendererErrorSignatures.set(signature,now);
  for(const [key,at] of rendererErrorSignatures){if(now-at>=60000)rendererErrorSignatures.delete(key);}
  rendererErrorTimestamps.push(now);
  Promise.resolve(api?.logRendererError?.(payload)).catch(()=>{});
  return true;
 }catch(_){return false;}
}
window.onerror=(message,source,line,column,error)=>{
 reportRendererError('window-error',message,source,line,column,error?.stack||'');
 return false;
};
window.addEventListener('unhandledrejection',event=>{
 const reason=event?.reason;
 reportRendererError(
  'unhandled-rejection',
  reason instanceof Error?reason.message:String(reason??'未处理的 Promise 拒绝'),
  '',
  0,
  0,
  reason instanceof Error?reason.stack:''
 );
});
api.onBusinessDialog?.(async request=>{
 let value=request?.cancelValue??null;
 try{
  value=await window.QingchangDialogs.show({
   title:request?.title,
   message:request?.message,
   detail:request?.detail,
   buttons:request?.buttons,
   cancelValue:request?.cancelValue,
   size:request?.size||'sm',
   role:'alert'
  });
 }finally{
  api.respondBusinessDialog?.(request.id,value);
 }
});

const SOURCES = ['会员', '福袋', '老板', '其他'];
const FILTERS = [
  { id: 'natural', title: '原色清晰', desc: '接近游戏原色，轻度锐化', cls: '' },
  { id: 'cool', title: '冷蓝滤镜', desc: '偏冷色调，保留细节', cls: 'cool' },
  { id: 'contrast', title: '压暗·高对比', desc: '压低曝光，拉开明暗', cls: 'contrast' }
];
const NAV = {
  打手:[['日常工作',[['escort-home','陪玩工作台'],['orders','订单记录'],['stats','收益统计'],['rental','租号管理'],['recording','对局录屏'],['loadouts','我的改枪']]]],
  主播:[['日常工作',[['streamer-home','主播工作台'],['accounts','账号管理'],['recording','对局录屏'],['highlights','直播复盘'],['loadouts','我的改枪']]]]
};

function id() { return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`; }
function esc(v = '') { return String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function dayKey(date = new Date()) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }
function weekKey(date = new Date()) { const d = new Date(date); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return dayKey(d); }
function money(n) { return `¥${(Number(n) || 0).toFixed(2)}`; }
function stamp(value) { if (!value) return '—'; const d = new Date(value); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
function duration(ms) { const s = Math.max(0, Math.floor(ms / 1000)); return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; }
function coins(value) { return window.qingchangDomain.parseCoins(value); }
function safeNow() { return new Date().toISOString(); }
let toastState=null;
const copyFeedbackTimers=new WeakMap();
const formErrorTimers=new WeakMap();
function restoreCopyFeedback(button){
 if(!button)return;
 clearTimeout(copyFeedbackTimers.get(button));
 copyFeedbackTimers.delete(button);
 if(!button.isConnected)return;
 button.textContent=button.dataset.copyOriginalLabel||'复制';
 button.classList.remove('is-copied');
 button.removeAttribute('aria-label');
 delete button.dataset.copyOriginalLabel;
}
function flashCopyFeedback(button){
 if(!button)return;
 clearTimeout(copyFeedbackTimers.get(button));
 if(!button.dataset.copyOriginalLabel)button.dataset.copyOriginalLabel=button.textContent.trim()||'复制';
 button.textContent='✓ 已复制';
 button.classList.add('is-copied');
 button.setAttribute('aria-label','已复制');
 QingchangMotion.copySuccess?.(button);
 copyFeedbackTimers.set(button,setTimeout(()=>restoreCopyFeedback(button),1200));
}
function setAnimatedText(node,value){
 if(!node)return;
 const next=String(value??'');
 const changed=node.dataset.motionValueReady==='true'&&node.textContent!==next;
 node.textContent=next;
 if(node.dataset.motionValueReady!=='true')node.dataset.motionValueReady='true';
 else if(changed)QingchangMotion.valuePulse?.(node);
}
function confirmAfterModal(selector,options={}){
 const run=()=>{
  const resolved=typeof selector==='function'?selector():selector;
  const nodes=(Array.isArray(resolved)?resolved:[resolved]).filter(node=>node?.isConnected!==false);
  for(const node of new Set(nodes))QingchangMotion.confirm?.(node,options);
 };
 queueMicrotask(run);
 setTimeout(run,170);
}
function clearFormFieldError(target){
 if(!target?.closest)return;
 const scope=target.closest('.field,.quick-field,.rental-settlement-direct,.rental-settlement-item,label')||target;
 scope.classList.remove('has-error');
 target.classList.remove('has-error');
 target.removeAttribute('aria-invalid');
 scope.querySelectorAll?.('[data-motion-field-error]').forEach(node=>node.remove());
}
function formErrorControl(kind,message){
 const modal=document.querySelector('#modal-layer .modal');
 if(!modal)return null;
 const pick=selectors=>{
  for(const selector of selectors){
   const node=modal.querySelector(selector);
   if(node&&!node.disabled&&node.offsetParent!==null)return node;
  }
  return null;
 };
 if(kind==='quick-entry'){
  if(/收入/.test(message))return pick(['#quick-income']);
  if(/比例|兑换/.test(message))return pick(['[data-quick-mode-panel]:not([hidden]) [data-quick-input*="ratio" i]','[data-quick-mode-panel]:not([hidden]) input[type="number"]']);
  if(/租号费|哈夫币|资产|费用|余额/.test(message))return pick([
   '[data-quick-mode-panel]:not([hidden]) [data-quick-input]:invalid',
   '[data-quick-mode-panel]:not([hidden]) [data-quick-input]',
   '#quick-actual-fee'
  ]);
  return pick(['#quick-income','[data-quick-mode-panel]:not([hidden]) [data-quick-input]']);
 }
 if(kind==='new-order'){
  if(/实付|租号费/.test(message))return pick(['#m-order-actual-fee']);
  if(/总资产/.test(message))return pick(['#m-order-start-total']);
  if(/余额/.test(message))return pick(['#m-order-start-balance']);
  if(/比例|兑换/.test(message))return pick(['#m-order-ratio']);
  if(/收入/.test(message))return pick(['#m-order-income']);
  if(/订单/.test(message))return pick(['#m-order-name']);
  return pick(['.modal [data-create-basis]:not([hidden]) input','.modal input:not([type="hidden"]):not([disabled])']);
 }
 if(kind==='rental-settlement'){
  if(/实付|金额/.test(message))return pick(['#rental-settlement-actual']);
  if(/比例|兑换/.test(message))return pick(['#rental-settlement-ratio']);
  if(/总资产/.test(message))return pick(['#rental-settlement-start-total','#rental-settlement-end-total']);
  if(/哈夫币|余额/.test(message))return pick(['#rental-settlement-start-cash','#rental-settlement-end-cash','#rental-settlement-billable']);
  if(/六套|六头|六甲|子弹|装备/.test(message))return pick(['[data-rental-settlement-head] input:invalid','[data-rental-settlement-head] input']);
  return pick(['[data-rental-settlement-panel]:not([hidden]) input']);
 }
 if(kind==='new-account'||kind==='edit-account'){
  if(/游戏账号|账号/.test(message))return pick(['#m-account']);
  if(/号主/.test(message))return pick(['#m-owner']);
  if(/密码/.test(message))return pick(['#m-password']);
  return pick(['#m-account','#m-owner']);
 }
 if(kind==='rental-edit'){
  if(/登录账号|账号/.test(message))return pick(['#m-rental-login']);
  if(/比例|兑换/.test(message))return pick(['#m-rental-ratio']);
  if(/新一轮/.test(message))return pick(['#m-rental-new-round']);
  return pick(['#m-rental-login','#m-rental-ratio']);
 }
 if(kind==='loadout-code')return pick(['#m-loadout-code']);
 return pick(['.modal input[aria-invalid="true"]','.modal input:invalid','.modal textarea:invalid']);
}
function showModalSaveError(error){
 const message=error?.message||'操作未完成';
 const control=formErrorControl(accountModal?.kind||'',message);
 if(!control)return false;
 const scope=control.closest('.field,.quick-field,.rental-settlement-direct,.rental-settlement-item,label')||control.parentElement||control;
 clearFormFieldError(control);
 scope.classList.add('has-error');
 control.setAttribute('aria-invalid','true');
 let notice=scope.querySelector('[data-motion-field-error]');
 if(!notice){
  notice=document.createElement('small');
  notice.dataset.motionFieldError='true';
  notice.className='field-error';
  notice.setAttribute('role','alert');
  (control.closest('label')===scope?control:scope).append(notice);
 }
 notice.textContent=message;
 clearTimeout(formErrorTimers.get(control));
 formErrorTimers.set(control,setTimeout(()=>{
  if(formErrorTimers.get(control))formErrorTimers.delete(control);
 },3000));
 QingchangMotion.shakeError?.(control);
 return true;
}
function clearToastTimer(current){
 if(!current||!current.timer)return;
 clearTimeout(current.timer);
 current.remaining=Math.max(0,current.remaining-(performance.now()-current.startedAt));
 current.timer=null;
}
function startToastTimer(current,remaining=current.remaining){
 clearToastTimer(current);
 current.remaining=Math.max(0,remaining);
 current.startedAt=performance.now();
 current.timer=setTimeout(()=>dismissToast(current),current.remaining);
}
function removeToastNode(current){
 if(!current)return;
 clearToastTimer(current);
 QingchangMotion.cancelExit(current.node);
 current.node.remove();
 if(toastState===current)toastState=null;
}
function dismissToast(current=toastState){
 if(!current)return Promise.resolve();
 if(current.exitPromise)return current.exitPromise;
 clearToastTimer(current);
 current.closing=true;
 current.exitPromise=QingchangMotion.animateExit(current.node,()=>{
 current.node.remove();
 if(toastState===current)toastState=null;
 },{duration:150,translateY:6});
 return current.exitPromise;
}
function toast(text, error = false, ready=false, duration=3400, action=null) {
 if(!error&&!ready&&saveController?.status().dirty){flushSave().then(()=>toast(text,false,true,duration,action)).catch(()=>{});return;}
 if(toastState)removeToastNode(toastState);
 text=String(text).replace(/Error invoking remote method '[^']+': (?:Error: )?/g,'');
 const n=document.createElement('div');n.className=`toast${error?' error':''}`;
 const copy=document.createElement('span');copy.textContent=text;n.appendChild(copy);
 const current={node:n,timer:null,remaining:0,startedAt:0,closing:false,exitPromise:null};
 if(action?.onClick){
  const button=document.createElement('button');button.type='button';button.className='toast-action';button.textContent=action.label||'查看';
   button.addEventListener('click',()=>{
    if(button.disabled)return;
    button.disabled=true;
    dismissToast(current).finally(()=>Promise.resolve().then(action.onClick).catch(error=>toast(error?.message||'操作未完成，请重试',true)));
   });
  n.appendChild(button);
 }
 n.addEventListener('pointerenter',()=>clearToastTimer(current));
 n.addEventListener('pointerleave',()=>{if(!current.closing&&toastState===current)startToastTimer(current);});
 n.addEventListener('focusin',()=>clearToastTimer(current));
 n.addEventListener('focusout',event=>{if(!current.closing&&toastState===current&&!n.contains(event.relatedTarget))startToastTimer(current);});
 toastRegion.appendChild(n);
 toastState=current;
 requestAnimationFrame(()=>QingchangMotion.enterSurface(n,{surface:n,duration:200,fromY:10,fromScale:1}));
 startToastTimer(current,action?.onClick?Math.max(5000,duration):duration);
 return current;
}
function migrateDemoLabels(target) {
 let changed = false;
 for (const order of target.orders || []) {
  if (order.sample && ['演示单 · 山谷陪玩', '演示单 · 山谷护航', '体验单-98包688w'].includes(order.name)) { order.name = '体验单-98保688w'; changed = true; }
 }
 return changed;
}
function emptyData() {
  return {
    version: 1, role: '', page: '', workspaceWeek: weekKey(), workspaceAccountIds: [], accounts: [], rentalLeases: [], rentalSettlements: [], accountingExpenses: [], quickEntries: [], loadouts: { weapons: [], codes: [] },
    orders: [],
    clips: [], recordings: [], settings: { goal: 1000, privacy: { anonymousTelemetry: true }, updates: { channel: 'stable', betaAccessCode: '' }, quick: { defaultCoinPerYuan: 0, defaultBillingMode: '', defaultBillingOption: 'unset', defaultFillMethod: 'manual', defaultSuitBillingMode: 'suit', defaultRentalSettlementMode: 'per-order', defaultCommissionRate: 0, defaultSplitCount: 1, shortcutSound: true }, shortcuts: { recordToggle:'', quickStart:'', quickCashStart:'', quickEnd:'', quickCashEnd:'', session:'', marker:'', monitorToggle:'' }, shortcutScopes: { recordToggle:'global', quickStart:'global', quickCashStart:'global', quickEnd:'global', quickCashEnd:'global', session:'global', marker:'global', monitorToggle:'global' }, recording: { quality: '1080p30', folder: '', gameSound: true, microphone: false, micDeviceId: '', audioAcknowledged: false, autoWithStream: false }, streamReview: { roomUrl: '', roomId: '', captureEnabled: false }, title: { text: '绝秘航天最锋利的剑', font: 0, size: 88, spacing: 10, outline: 0, colors: ['#f5e900','#f5e900','#f5e900','#f5e900','#ff4a24','#ff4a24','#ff4a24','#16d7ed','#16d7ed'] }, setup: { mode: 'douyin', filter: 'natural', profile: 'balanced', obsUrl: 'ws://127.0.0.1:4455', obsPassword: '' } },
    stream: { active: false, startedAt: null, endedAt: null }, selectedOrderId: '', demo: false
  };
}
function hasSettingValue(value){return String(value??'').trim()!=='';}
function nonNegativeNumber(value){
 if(!hasSettingValue(value))return null;
 const number=Number(value);
 return Number.isFinite(number)&&number>=0?number:null;
}
function firstSettingValue(...values){return values.find(hasSettingValue)??null;}
function firstPositiveSetting(...values){
 for(const value of values){
  if(!hasSettingValue(value))continue;
  const number=Number(value);
  if(Number.isFinite(number)&&number>0)return number;
 }
 return null;
}
function rentalPricePreset(lease,prefix,quick=state.settings.quick||{}){
 const price=firstSettingValue(lease?.[`default${prefix[0].toUpperCase()}${prefix.slice(1)}Price`],quick[`default${prefix[0].toUpperCase()}${prefix.slice(1)}Price`]);
 const leaseUnit=lease?.[`default${prefix[0].toUpperCase()}${prefix.slice(1)}PriceUnit`];
 const settingUnit=quick[`default${prefix[0].toUpperCase()}${prefix.slice(1)}PriceUnit`];
 const unit=['cny','game'].includes(leaseUnit)?leaseUnit:['cny','game'].includes(settingUnit)?settingUnit:price!=null?'cny':'';
 return {price,unit};
}
function rentalRatioPreset(lease,quick=state.settings.quick||{}){
 return firstPositiveSetting(lease?.defaultCoinPerYuan,quick.defaultCoinPerYuan);
}
let state = null;
let page = 'welcome';
let accountSearch = '';
let accountView='all',accountSort='queue',accountSelectedId='',accountDetailTab='info',accountReturnPage='streamer-home';
let rentalSearch='',rentalFilter='all',rentalSelectedId='',rentalBalanceCalibrationId='';
let pendingRentalImport=null;
let orderSearch = '';
let orderKindFilter = 'all';
let quickGuideOpen = 'auto';
let dismissedWorkdayPromptId = '';
const statsUi = { mode:'workday', startDate:'', endDate:'', returnPage:'escort-home' };
let recordingSettingsOpen = false;
let recordingMoreQualityOpen = null;
let recordingSubpage = 'recordings';
let activeOrder = '';
let settlementFocus=null,orderRecordId="",orderEditingRecord=false,orderScreenshotPending=0;
const orderShotJobs=new Map();
let accountModal = null;
let quickImageViewer = null;
let pendingImport = null;
let lastTimer = Date.now();
let saveTimer;
let closePreferenceMode='ask';
let agreementStatus={};
let voiceprintConsent={granted:false};
let privacyNotices={screenshot:{at:''},microphone:{at:''}};
let obsSocket = null;
let obsReady = false;
let optimizationInfo = null;
let optimizationError = '';
let optimizationLoading = false;
let optimizationDiagnosis = null;
let optimizationSampling = false;
let optimizationApplying = false;
let optimizationTab = 'overview';
let optimizationEntry='optimize';
let pcCheckupReport = null;
let pcCheckupBusy = false;
let pcCheckupError = '';
let pcCheckupRevealPending = false;
let pcCheckupTransitionId = '';
let rollbackCenterData = null;
let rollbackCenterBusy = false;
let rollbackCenterError = '';
let gameSessionStatus = {
  enabled: false,
  state: 'disabled',
  config: {
    enabled: false,
    powerPlan: true,
    backgroundThrottle: true,
    preventSleep: true,
    nvidiaVibrance: true,
    vibrancePercent: 75
  },
  held: [],
  heldTypes: [],
  notices: [],
  errors: [],
  backgroundConfigured: false
};
let nvidiaVibranceStatus = {
  supported: null,
  active: false,
  activeReason: '',
  currentPercent: 50,
  previewEndsAt: 0,
  previewRemainingMs: 0,
  displays: []
};
let nvidiaVibranceDraft = 75;
let gameSessionActionBusy = false;
let nvidiaVibranceActionBusy = false;
let nvidiaDlssStatus = {
  supported: null,
  found: false,
  executable: '',
  sourceLabel: '',
  checkedAt: 0,
  detecting: false,
  phase: '',
  phaseMessage: '',
  result: null,
  error: ''
};
let nvidiaDlssBusy = false;
let nvidiaDlssDetectionPromise = null;
const toolsViews={主播:{category:'all',search:'',scroll:0},打手:{category:'all',search:'',scroll:0}};
const loadoutsUi={search:'',selectedWeaponId:'',focusCodeId:'',expandedCategory:''};
function currentToolsView(){return toolsViews[state.role]||toolsViews.主播;}
function currentToolKey(){return QingchangToolsPage.currentKey({page,optimizationTab,optimizationEntry,setupToolTab,recordingSubpage});}
let maintenanceStatus = null;
let maintenanceProcesses = [];
let maintenanceCache = null;
let maintenanceBusy = false;
let maintenanceError = '';
let maintenanceView = 'background';
let monitorStatus=null,monitorProcesses=[],monitorPid=0,monitorLoaded=false,monitorBusy=false,monitorError='';
let performancePage=null,preflightPage=null,setupToolTab='plan',previousPreflightView='off';
let workflowPreparation=null,workflowPhase='',workflowPreparationExpanded=false,frameRepairPage=null,streamFilterPage=null,diagnosticOrigin='tools',recoveredSession=false;
let workflowPaintQueued=false,diagnosticPaintQueued=false;
let toolOrigin=null,recordingPrimaryNav=false;const toolControlDrafts=new Map();let mountedToolKey="";
let recordingStatus=null,recordingViewerId='',recordingViewerError='',recordingBusy=false;
let highlightCutStatus=null,highlightCutPageCleanup=()=>{};
const highlightCutUi={
 currentId:'',exportMode:'merged',exportRate:1,includeSrt:false,timelineView:'source',timelineZoom:1,playheadSec:0,playMode:'clip',excludedOpen:false,playing:false,
 rightTab:'clips',rifeStatus:null,rifeLoading:false,rifeError:'',sfxList:[],sfxLoading:false,audioPreviewKey:'',
 enhance:{
  frameMode:'original',
  ending:{enabled:false,anchorSec:null,style:'clean-dark',sfxId:'bass-drop',customSfxPath:'',customSfxName:'',customSfxPreviewUrl:''},
  bgm:{path:'',startSec:0,bgmVolume:.35,gameVolume:.85,gunDucking:true,bassBoost:false,fileName:'',durationSec:0,previewUrl:''}
 }
};
let highlightAudioPreviewController=null;
let displayCompatStatus={disableHardwareAcceleration:false,restartRequired:false};
let douyinCaptureStatus={state:'off',active:false,messageCounts:{chat:0,viewers:0}};
let streamReviewData=null,streamReviewSessionId='',streamReviewLoading=false,streamReviewError='';
let shortcutBinder=null;
let shortcutPointerGuardUntil=0;
let shortcutHealth={state:'unknown',message:'',at:0};
let gameShortcutWarningShown=false;
let storageStatus=null;
let appBackgroundMode=false;
let updaterStatus={phase:'idle',channel:'stable',feedsConfigured:false,currentVersion:'0.16.1'};
let diagnosticExportBusy=false;
let updateNoticeVersion='';
let updateStatusPhase='';
let dismissedUpdateVersion='';
const autoOpenedUpdatePrompts=new Set();
const titleFontUi={statuses:{},ready:new Set()};
function requestWorkflowPaint(){if(workflowPaintQueued)return;workflowPaintQueued=true;queueMicrotask(()=>{workflowPaintQueued=false;if(page==='streamer-home')render();});}
function requestDiagnosticPaint(){if(diagnosticPaintQueued)return;diagnosticPaintQueued=true;queueMicrotask(()=>{diagnosticPaintQueued=false;if(page==='setup'&&['sound','network'].includes(setupToolTab))render();});}
let obsReqId = 0;
const obsPending = new Map();

let ledgerLoadError='';
function persist() { if(!ledgerLoadError)saveController?.mark();if(page==='titles'||page==='setup'&&setupToolTab==='filters')queueMicrotask(()=>{if(!currentToolKey())return;document.querySelector('.tool-handoff')?.remove();mountOutputHandoff();}); }
function trackTelemetry(event){if(!api?.trackTelemetry)return;try{api.trackTelemetry(event).catch(()=>{});}catch(_){} }

function todayOrders() { return state.orders.filter((x) => dayKey(new Date(x.createdAt || Date.now())) === dayKey() || (['进行中','已暂停','待结算'].includes(x.status)) || (x.completedAt && dayKey(new Date(x.completedAt)) === dayKey())); }
function segmentCost(segment,order) {
  return window.qingchangDomain.segmentCost(segment,order);
}
function orderCost(order) { return (order.billingMode==='none'?0:window.qingchangDomain.orderRentalCost(order).cost) + (Number(order.expenses) || 0); }
function orderNet(order) { return window.qingchangDomain.netIncome(order); }
function accountingToday(){return QingchangAccountingLedger.summaryForDate(state,dayKey());}
function completedNet() { return state.orders.filter((x) => !x.sample && QingchangOrderFlow.settled(x) && dayKey(new Date(x.completedAt || x.createdAt || Date.now())) === dayKey()).reduce((sum, o) => sum + orderNet(o), 0); }
function quickNet() { return window.QingchangQuickLedger ? window.QingchangQuickLedger.summary(state, dayKey()).todayNet : 0; }
function totalTodayNet() { return accountingToday().net; }
function displaySource(account) { return account.source === '其他' ? (account.customSource || '其他') : account.source; }
function normalizeSource(value) { const s=String(value||'').trim();if(!s)return '会员';if(s.includes('会员'))return '会员';if(s.includes('福袋'))return '福袋';if(s.includes('老板'))return '老板';return '其他'; }
function statusPill(value) { const cls = value === '已完成' ? 'green' : value === '待结算' ? 'orange' : value === '进行中' ? 'blue' : ''; return `<span class="pill ${cls}">${esc(value)}</span>`; }
function activeOrderObj() { if(orderCorrection?.id===activeOrder)return orderCorrection.draft; return state.orders.find((o) => o.id === activeOrder) || state.orders.find((o) => o.status !== '已完成') || state.orders[0] || null; }

function updateAttentionChipMarkup(scope='workspace'){
  const attention=window.QingchangUpdateUi?.isUpdateAttention?.(updaterStatus)===true;
  const label=window.QingchangUpdateUi?.topbarChipLabel?.(updaterStatus)||'';
  return `<button class="app-update-chip" type="button" data-act="open-update-modal" data-update-chip="${esc(scope)}" aria-label="${esc(label||'软件更新')}" title="${esc(label||'软件更新')}" ${attention?'':'hidden'}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v11M8 10l4 4 4-4M5 19h14"/></svg><span data-update-chip-label>${esc(label||'软件更新')}</span></button>`;
}

function pageShell() {
  if (page === 'welcome') return `<div class="welcome-shell"><div class="welcome-frame"><header class="welcome-header"><div><strong>轻场</strong><small>直播 · 陪玩工作台</small></div>${updateAttentionChipMarkup('welcome')}</header>${ledgerRecoveryBanner()}${renderWelcome()}<footer class="welcome-footer"><strong>繁琐退场，精彩上场。</strong><span>◈ 安全显示始终开启</span></footer></div></div>`;
  const role = state.role || '主播';
  const activeNavPage=page==='stream-review'?'highlights':page==='recording'&&recordingSubpage==='highlight'?'':page;
  const icons = { 'escort-home':'<path d="M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z"/>', 'streamer-home':'<path d="M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z"/>', settlement:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 10h10M7 14h6"/>', orders:'<path d="M4 4h16v16H4zM8 9h8M8 13h8M8 17h5"/>', stats:'<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>', accounts:'<circle cx="9" cy="8" r="3"/><path d="M2 20v-2a7 7 0 0 1 14 0v2M18 8a3 3 0 0 1 0 6M20 20v-2a5 5 0 0 0-3-4.6"/>', avatar:'<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="12" cy="12" r="3"/>', highlights:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>', titles:'<path d="M4 5h16M12 5v14M8 19h8"/>', setup:'<path d="m12 2 2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z"/>', settings:'<path d="M12 2 4 5v6c0 5 3.2 8.5 8 11 4.8-2.5 8-6 8-11V5z"/><path d="m9 12 2 2 4-4"/>' };
  icons.optimize = '<path d="M4 18a8 8 0 0 1 16 0M12 13l4-4M7 18h10"/>';
  icons.rental = '<path d="M7 3h10v18l-5-3-5 3zM10 8h4M10 12h4"/>';
  icons.recording = '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M7 3v4M17 3v4"/>';
  icons.loadouts = '<path d="M3 9h11l2-3h5v5h-3l-1 3H9l-2 5H3l2-5H3z"/><path d="M15 11h4M11 9v8"/>';
  const toolKey=currentToolKey();
  const groups = NAV[role].map(([label, links]) => `<nav class="nav-section"><div class="nav-label">${label}</div>${links.map(([key, title]) => `<button class="nav-link${activeNavPage===key?' is-active':''}" data-nav="${key}" ${activeNavPage===key?'aria-current="page"':''}><svg viewBox="0 0 24 24" aria-hidden="true">${icons[key] || icons.setup}</svg><span>${title}</span>${key === 'accounts' ? `<span class="nav-badge new">${state.accounts.length}</span>` : key==='rental' ? `<span class="nav-badge new">${(state.rentalLeases||[]).length}</span>` : ''}</button>`).join('')}</nav>`).join('')+QingchangToolsPage.sidebar(role,{key:toolKey,page:activeNavPage});
  const scrollableGroups=`<div class="sidebar-nav-scroll">${groups}</div>`;
  return `<div class="shell qingchang-shell" data-shell-role="${esc(role)}"><aside class="d-sidebar"><div class="brand q-brand"><div class="brand-text"><div class="brand-name">轻场</div><div class="brand-tag">${appInfo?.trial === false ? '正式版' : '试用版'}</div></div></div><div class="role-switch"><button data-role="主播" class="${role === '主播' ? 'active' : ''}">主播</button><button data-role="打手" class="${role === '打手' ? 'active' : ''}">陪玩</button></div>${scrollableGroups}<div class="workbench-side-bottom"><button class="nav-link${page==='settings'?' is-active':''}" data-nav="settings"><svg viewBox="0 0 24 24" aria-hidden="true">${icons.settings}</svg><span>设置</span><i class="nav-update-dot" aria-label="发现软件更新" title="发现软件更新"></i></button><button class="nav-link" data-act="switch-home"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 3l4 4-4 4M20 7H8M8 21l-4-4 4-4M4 17h12"/></svg><span>切换工作方式</span></button></div></aside><div class="main"><header class="d-topbar"><div class="crumbs">${toolKey?'<button class="crumb-tools" data-nav="tools">工具总览</button>':'<span>工作台</span>'}<svg class="sep" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m9 18 6-6-6-6"/></svg><span class="current">${esc(toolKey?QingchangToolsPage.route(toolKey).title:pageTitle(page))}</span></div><div class="topbar-actions">${runtimeStatusChips()}<div class="save-status-slot" data-save-status-slot></div>${updateAttentionChipMarkup() }<button class="top-btn" data-nav="settings" data-settings-tab="data">加密备份</button></div></header><main class="content q-content" data-page="${page}">${renderPage()}</main></div></div>`;
}
function pageTitle(k) { if(k==='recording'&&recordingSubpage==='highlight')return '高光剪辑'; return ({ 'escort-home': '陪玩工作台', 'streamer-home': '主播工作台', settlement: '订单使用与结算', orders: '订单与每日目标', stats:'收益统计', accounts: '主播上号名单', rental:'租号管理', recording:'对局录屏', loadouts:'我的改枪', avatar: '直播形象助手', highlights: '直播复盘', 'stream-review':'直播复盘', titles: '标题制作', setup: '开播设置与滤镜', optimize: '游戏与电脑优化', tools:'工具总览',repair:'修复卡顿与掉帧',settings: '设置' })[k] || '工作台'; }
function runtimeStatusChips(){
  const chips=[];
  if(state?.stream?.active){
    const elapsed=Math.max(0,Date.now()-new Date(state.stream.startedAt||Date.now()).getTime());
    chips.push(`<button type="button" class="runtime-chip is-live" data-nav="streamer-home" title="打开主播工作台"><i aria-hidden="true"></i><span>正在开播</span><b data-runtime-clock="stream">${duration(elapsed)}</b></button>`);
  }
  const phase=recordingStatus?.phase||'idle';
  if(['starting','recording','saving'].includes(phase)){
    const elapsed=recordingStatus?.startedAt?Math.max(0,Date.now()-recordingStatus.startedAt):0;
    chips.push(`<button type="button" class="runtime-chip is-recording" data-nav="recording" title="打开对局录屏"><i aria-hidden="true"></i><span>正在录屏</span><b data-runtime-clock="recording">${QingchangRecordingModel.formatDuration(elapsed)}</b></button>`);
  }
  return chips.length?`<div class="runtime-chips" aria-label="正在进行的任务">${chips.join('')}</div>`:'';
}
function heading(_eyebrow, title, subtitle, actions = '') { return `<div class="heading"><div><h1>${esc(title)}</h1>${subtitle?`<p>${esc(subtitle)}</p>`:''}</div>${actions ? `<div class="actions">${actions}</div>` : ''}</div>`; }

function renderWelcome() {
  const net = totalTodayNet(); const goal = Number(state.settings.goal) || 0;
  return `<section class="role-page"><div class="role-intro"><div class="eyebrow">一个工作台，两种工作方式</div><h1>今天，<br><em>从哪里开始？</em></h1><p>把三角洲直播、陪玩过程中零散重复的操作，集中到一个本地工作台。</p><div class="role-points"><span>✓　租号记录与订单净收入</span><span>✓　上号名单、直播形象与精彩时刻</span><span>✓　账号资料加密保存在本机</span></div></div><div class="role-cards"><button class="role-card primary-card" data-role-enter="主播"><div class="role-mark" aria-hidden="true">${QingchangIcons.icon('broadcast')}</div><h2>我是主播</h2><p>安排账号上号，准备直播画面、标题和精彩时刻。</p><div class="role-stat"><span>本周工作台账号</span><strong>${state.workspaceAccountIds.length} 个</strong><span>账号历史会一直保留</span></div><div class="role-go">进入主播工作台　→</div></button><button class="role-card" data-role-enter="打手"><div class="role-mark" aria-hidden="true">${QingchangIcons.icon('list')}</div><h2>我是陪玩</h2><p>记录租用账号消耗、订单收入与每日目标。</p><div class="role-stat"><span>今日目标</span><strong>${money(goal)}</strong><span>今天已完成 ${money(net)}</span></div><div class="role-go">进入陪玩工作台　→</div></button></div></section>`;
}

function renderDashboard(role){
  const accounting=accountingToday();
  return role==='打手'
    ?QingchangWorkflowPage.escort(state,{
      money,
      cost:orderCost,
      net:()=>accounting.net,
      accounting,
      today:todayOrders,
      capture:{busy:quickCaptureBusy,kind:quickCaptureKind},
      quickRetake,
      guideOpen:quickGuideOpen===true,
      guideClosed:quickGuideOpen===false,
      workdayPromptDismissed:Boolean(
        dismissedWorkdayPromptId &&
        QingchangWorkdayStats?.activeWorkday?.(state)?.id === dismissedWorkdayPromptId
      )
    })
    :QingchangWorkflowPage.streamer(state,{phase:workflowPhase,recovered:recoveredSession,preparationOpen:workflowPreparationExpanded,preparation:workflowPreparation?.status()||{items:[]}});
}

function renderOrders() {
  const all=QingchangAccountingLedger.unifiedRecords(state);
  const today=QingchangAccountingLedger.summaryForDate(state,dayKey(),all);
  const week=QingchangAccountingLedger.summaryForPeriod(state,'week',dayKey(),all);
  const month=QingchangAccountingLedger.summaryForPeriod(state,'month',dayKey(),all);
  const query=orderSearch.trim().toLocaleLowerCase();
  const records=all.filter(record=>{
    const leaseNames=(record.leaseIds||[]).map(id=>QingchangRentalModel.displayName(rentalLeaseById(id))).join(' ');
    const kindMatches=orderKindFilter==='all'||record.kind===orderKindFilter;
    return kindMatches&&(!query||`${record.title} ${record.kind} ${record.status} ${leaseNames}`.toLocaleLowerCase().includes(query));
  });
  const settledToday=today.rentalCost;
  const kindMeta=record=>{
    if(record.kind==='order')return ['接单跟踪','blue'];
    if(record.kind==='quick')return ['快速记账',''];
    if(record.kind==='rental-settlement')return ['还号整期费','orange'];
    return [record.expenseKind==='rental'?'独立号钱':'独立支出','orange'];
  };
  const recordStatus=record=>{
    if(record.confirmed)return '<span class="pill green">已确认</span>';
    if(record.kind==='order')return `<span class="pill ${record.status==='待结算'?'orange':'blue'}">${esc(record.status||'未确认')}</span>`;
    return `<span class="pill orange">${record.kind==='quick'&&record.status==='draft'?'草稿':'待确认'}</span>`;
  };
  const periodCard=(label,value,range)=>`<article class="accounting-period-card"><div><span>${label}</span><small>${esc(range||'')}</small></div><b class="${Number(value.net)<0?'is-negative':''}">${money(value.net)}</b><div class="accounting-period-amounts"><span>收入 <strong>${money(value.income)}</strong></span><span>号钱 <strong>${money(value.rentalCost)}</strong></span><span>其他支出 <strong>${money(value.otherExpense)}</strong></span><span>净收入 <strong>${money(value.net)}</strong></span></div></article>`;
  const actionFor=record=>{
    if(record.kind==='order'){
      const leaseCount=new Set((state.orders.find(order=>order.id===record.refId)?.segments||[]).map(segment=>segment.rentalLeaseId).filter(Boolean)).size;
      return `<button class="btn sm" data-act="quick-order-settle" data-id="${esc(record.refId)}">${record.quickEntryId?'继续记账':'快速记账'}</button><button class="btn sm" data-act="edit-order" data-id="${esc(record.refId)}">打开订单 / 去结算</button>${leaseCount>1?`<button class="btn sm" data-act="order-allocate-income" data-id="${esc(record.refId)}">分配收入</button>`:''}<button class="btn sm danger" data-act="order-delete" data-id="${esc(record.refId)}">删除</button>`;
    }
    if(record.kind==='quick')return `<button class="btn sm" data-act="quick-edit" data-id="${esc(record.refId)}">${record.confirmed?'查看 / 更正':'继续填写'}</button><button class="btn sm danger" data-act="quick-delete" data-id="${esc(record.refId)}">删除</button>`;
    if(record.kind==='rental-settlement')return `<button class="btn sm" data-act="rental-settlement-edit" data-id="${esc(record.refId)}">查看 / 更正</button><button class="btn sm danger" data-act="rental-settlement-delete" data-id="${esc(record.refId)}">删除</button>`;
    return `<button class="btn sm" data-act="accounting-expense-edit" data-id="${esc(record.refId)}">查看 / 更正</button><button class="btn sm danger" data-act="accounting-expense-delete" data-id="${esc(record.refId)}">删除</button>`;
  };
  const recordRows=records.map(record=>{
    const [kind,color]=kindMeta(record);
    const leaseNames=(record.leaseIds||[]).map(id=>rentalLeaseById(id)).filter(Boolean).map(QingchangRentalModel.displayName);
    const ownIncome=record.takeHome!=null?record.takeHome:record.income;
    return `<tr data-accounting-record="${esc(record.kind)}:${esc(record.refId)}"><td><b>${esc(record.title)}</b><div class="accounting-record-meta"><span class="pill ${color}">${kind}</span>${record.accountingDate?`<span>${esc(record.accountingDate)}</span>`:`<span>未入账</span>`}${leaseNames.length?`<span>${esc(leaseNames.join('、'))}</span>`:''}${Number(record.splitCount)===2?'<span class="pill blue accounting-split-pill">2人平分</span>':''}${Number(record.commissionAmount)>0?`<span class="accounting-commission">俱乐部抽成 ${money(record.commissionAmount)}</span>`:''}</div></td><td>${recordStatus(record)}</td><td title="${Number(record.splitCount)===2?`整单收入 ${money(record.income)}，本人到手 ${money(ownIncome)}`:''}">${record.income?money(ownIncome):'—'}${Number(record.splitCount)===2&&record.income?`<small>整单 ${money(record.income)}</small>`:''}</td><td>${record.rentalCost?money(record.rentalCost):record.pendingWhole?'待整期结':'—'}</td><td>${record.otherExpense?money(record.otherExpense):'—'}</td><td><b class="${Number(record.net)<0?'is-negative':''}">${record.confirmed&&record.net!=null?money(record.net):'—'}</b></td><td><div class="table-action">${actionFor(record)}</div></td></tr>`;
  });
  pendingAccountingRows=recordRows.slice(ACCOUNTING_ROW_CHUNK);
  const rows=records.length?recordRows.slice(0,ACCOUNTING_ROW_CHUNK).join('')+(pendingAccountingRows.length?accountingRowsLoadingHtml():''):'<tr><td colspan="7"><div class="empty"><b>还没有账目记录</b><p>快速记账、接单跟踪、整期还号费和独立支出都会按日期进入这一本账。</p><button class="btn primary" data-act="quick-new">记一笔</button></div></td></tr>';
  const kindFilterOptions=[
    ['all','全部账目'],['order','接单跟踪'],['quick','快速记账'],['rental-settlement','还号整期费'],['rental','独立号钱'],['other','独立支出']
  ].map(([value,label])=>`<option value="${value}" ${orderKindFilter===value?'selected':''}>${label}</option>`).join('');
  return `<div class="heading accounting-heading"><div><div class="accounting-title-line"><h1>统一账单与每日目标</h1><details class="quick-source-help accounting-title-help"><summary aria-label="账单统计口径">?</summary><div><b>怎么计入净收入</b><p>只统计已经完成的记录；草稿和演示单不计入，还号统一结的号钱在退号结账当天计入。</p></div></details></div></div><div class="actions"><button class="btn" data-act="accounting-new-expense">记一笔独立支出</button><button class="btn primary" data-act="new-order">＋ 新建订单</button></div></div>
    <div class="grid four accounting-metrics">
      <div class="metric blue"><div class="metric-label">今日净收入</div><div class="metric-value">${money(today.net)}</div><div class="metric-note">收入 ${money(today.income)} · 号钱 ${money(today.rentalCost)}</div></div>
      <div class="metric orange"><div class="metric-label">今日目标</div><div class="metric-value">${money(state.settings.goal)}</div><div class="metric-note">${Number(state.settings.goal)>0?(today.net>=Number(state.settings.goal)?'已达标或超额':`还差 ${money(Number(state.settings.goal)-today.net)}`):'到工作台或设置里填写'}</div></div>
      <div class="metric"><div class="metric-label">今日已结号钱</div><div class="metric-value">${money(settledToday)}</div><div class="metric-note">${today.pendingWhole?`另有 ${today.pendingWhole} 个租期待结`:'没有待结租期'}</div></div>
      <div class="metric"><div class="metric-label">今日其他支出</div><div class="metric-value">${money(today.otherExpense)}</div><div class="metric-note">独立支出与订单内其他支出</div></div>
    </div>
    <section class="accounting-period-strip">
      ${periodCard('今天',today,dayKey())}
      ${periodCard('本周',week,`${week.start} 至 ${week.end}`)}
      ${periodCard('本月',month,`${month.start} 至 ${month.end}`)}
    </section>
    <section class="card accounting-ledger-card"><div class="toolbar accounting-toolbar"><div class="toolbar-left"><input class="search" placeholder="搜索账目、订单或租号" value="${esc(orderSearch)}" data-search="orders"><select class="select accounting-kind-filter" data-order-kind-filter aria-label="筛选账目类型">${kindFilterOptions}</select></div><div class="toolbar-right"><span class="pill">共 ${records.length} 笔</span></div></div><div class="table-wrap"><table class="table accounting-ledger-table"><thead><tr><th>日期 / 账目</th><th>状态</th><th>本人收入</th><th>号钱</th><th>其他支出</th><th>净收入</th><th>操作</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

const ACCOUNTING_ROW_CHUNK=24;
let pendingAccountingRows=[];
let accountingRowsTask=null;
let accountingRowsRun=0;
function accountingRowsLoadingHtml(){
  return '<tr class="accounting-ledger-loading" data-accounting-rows-loading><td colspan="7">正在整理其余账目…</td></tr>';
}
function cancelAccountingRowsHydration(){
  accountingRowsRun++;
  if(accountingRowsTask==null)return;
  if(typeof cancelIdleCallback==='function')cancelIdleCallback(accountingRowsTask);
  else clearTimeout(accountingRowsTask);
  accountingRowsTask=null;
}
function scheduleAccountingRowsHydration(main){
  cancelAccountingRowsHydration();
  if(page!=='orders'||!main||!pendingAccountingRows.length)return;
  const run=accountingRowsRun;
  const append=deadline=>{
    accountingRowsTask=null;
    if(run!==accountingRowsRun||!main.isConnected||main.dataset.page!=='orders')return;
    const body=main.querySelector('.accounting-ledger-table tbody');
    if(!body)return;
    const available=Math.max(1,deadline?.timeRemaining?.()??8);
    const size=available<6?8:24;
    const chunk=pendingAccountingRows.splice(0,size);
    body.querySelector('[data-accounting-rows-loading]')?.remove();
    body.insertAdjacentHTML('beforeend',chunk.join(''));
    if(pendingAccountingRows.length){
      body.insertAdjacentHTML('beforeend',accountingRowsLoadingHtml());
      if(typeof requestIdleCallback==='function')accountingRowsTask=requestIdleCallback(append,{timeout:80});
      else accountingRowsTask=setTimeout(append,16);
    }
  };
  if(typeof requestIdleCallback==='function')accountingRowsTask=requestIdleCallback(append,{timeout:80});
  else accountingRowsTask=setTimeout(append,16);
}

function renderSettlement() {
 const order=activeOrderObj();
 return QingchangOrderPage.render(state,order,{money,stamp,uploadField,ocrSuggestionMarkup,requested:settlementFocus?.orderId===order?.id?settlementFocus.step:undefined,recordId:orderRecordId,editing:orderEditingRecord,correction:orderCorrection?.id===order?.id});
}
function refreshOrderFigures(){
 const order=page==='settlement'?activeOrderObj():QingchangWorkflowModel.currentOrder(state);if(!order)return;
 document.querySelectorAll('[data-order-summary]').forEach(node=>node.innerHTML=QingchangOrderPage.summary(order,money,orderCorrection?.id===order.id));
 document.querySelectorAll('[data-order-verdict]').forEach(node=>node.innerHTML=QingchangOrderPage.verdict(order,orderCorrection?.id===order.id));
 document.querySelectorAll('[data-order-cost-table]').forEach(node=>node.innerHTML=QingchangOrderPage.costTable(order,money,state));
 document.querySelectorAll('[data-rental-usage-summary]').forEach(node=>{const html=QingchangRentalPage.usageSummaryForOrder(order,state);if(html)node.outerHTML=html;else node.remove();});
}
function updateOrderInput(target){
 if(!(target.dataset.orderField||target.dataset.ratioWan||target.dataset.seg))return false;
 const order=editableOrder(target.dataset.order||target.dataset.id);if(!orderWritable(order))return true;
 if(target.dataset.orderField)order[target.dataset.orderField]=target.value;
 else{const segment=order.segments.find(x=>x.id===target.dataset.segment);if(!segment)return true;
  if(target.dataset.ratioWan){try{segment.coinPerYuan=target.value===''?'':qingchangDomain.ratioFromWan(target.value);target.removeAttribute('aria-invalid');}catch(_){segment.coinPerYuan='';target.setAttribute('aria-invalid','true');}}
  else{segment[target.dataset.seg]=target.value;if(['startBalance','endBalance'].includes(target.dataset.seg))delete segment[target.dataset.seg+'Suggestion'];}
 }
 const changedField=target.dataset.orderField||target.dataset.ratioWan||target.dataset.seg;
 const segmentForPreview=target.dataset.segment?order.segments.find(x=>x.id===target.dataset.segment):null;
 const fieldNode=target.closest('.field');
 const ratioPreview=fieldNode?.querySelector('[data-ratio-preview]');
 if(ratioPreview&&segmentForPreview)ratioPreview.textContent=window.qingchangDomain.ratioStandardText(segmentForPreview.coinPerYuan);
 const balancePreview=fieldNode?.querySelector('[data-balance-preview]');
 if(balancePreview&&segmentForPreview&&target.dataset.seg){const amountState=QingchangOrderPage.amountInputState(segmentForPreview[target.dataset.seg]);balancePreview.textContent=amountState.text;balancePreview.classList.toggle('is-error',amountState.tone==='is-error');balancePreview.classList.toggle('is-hint',amountState.tone==='is-hint');balancePreview.classList.toggle('is-legacy',amountState.tone==='is-legacy');}
  const orderFlow=target.closest('[data-order-flow]');
  const commissionHelp=orderFlow?.querySelector('[data-order-commission-help]');
  if(commissionHelp&&['income','commissionRate'].includes(changedField)){
   const rate=qingchangDomain.normalizeCommissionRate(order.commissionRate);
    commissionHelp.textContent=rate==null?'俱乐部抽成应为 0 到 100，最多保留 1 位小数':QingchangOrderPage.takeHomePreview(order,money);
   commissionHelp.classList.toggle('is-error',rate==null);
 }
  const splitHelp=orderFlow?.querySelector('[data-order-split-help]');
  if(splitHelp&&['income','commissionRate'].includes(changedField)){
    splitHelp.textContent=QingchangOrderPage.takeHomePreview(order,money);
    splitHelp.classList.toggle('is-error',qingchangDomain.normalizeCommissionRate(order.commissionRate)==null);
  }
 if(!QingchangSettlement.issues(order).some(e=>e.field===changedField&&(!e.segmentId||e.segmentId===target.dataset.segment)))target.removeAttribute('aria-invalid');
 if(changedField==='commissionRate'&&qingchangDomain.normalizeCommissionRate(order.commissionRate)==null)target.setAttribute('aria-invalid','true');
 if(!orderCorrection)state.demo=false;persistOrder(order);refreshOrderFigures();return true;
}
function updateOrderSplitCount(target){
 const order=editableOrder(target.dataset.order||target.dataset.id);
 if(!order||!orderWritable(order))return;
 order.splitCount=qingchangDomain.normalizeSplitCount(target.value);
 const group=target.closest('.order-take-home-segment');
 for(const option of group?.querySelectorAll('.qc-segment-option')||[])option.classList.toggle('is-selected',option.contains(target));
 const help=target.closest('.field')?.querySelector('[data-order-split-help]');
 if(help)help.textContent=QingchangOrderPage.takeHomePreview(order,money);
 if(!orderCorrection)state.demo=false;
 persistOrder(order);
 refreshOrderFigures();
}
async function showOrderStage(orderId,step,{recordId='',editing=false,field=''}={}){
 const order=editableOrder(orderId);if(!order)return;await flushSave();
 activeOrder=orderId;state.selectedOrderId=orderId;persist();settlementFocus={orderId,step:Number(step)||QingchangOrderFlow.phase(order)};orderRecordId=recordId;orderEditingRecord=editing;page='settlement';renderWithMotion('.order-flow',{axis:'x',direction:1,distance:10});window.scrollTo(0,0);
 if(field){const node=recordId?document.getElementById('record-'+recordId+'-'+field):document.getElementById('order-'+field);if(node){for(let p=node.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;node.setAttribute('aria-invalid','true');node.scrollIntoView({block:'center'});node.focus({preventScroll:true});}}
}
async function saveOrderShot(target){
 const file=target.files[0],orderId=target.dataset.order,segmentId=target.dataset.segment,field=target.dataset.shot,correctionRef=orderCorrection;
 if(!file||!orderWritable(editableOrder(orderId)))return;
 const key=orderId+':'+segmentId+':'+field,job={};orderShotJobs.set(key,job);orderScreenshotPending++;
 toast('正在读取截图和余额…');
 try{
  const data=await readImage(file);let suggestion='';try{suggestion=await suggestHaufcoinBalance(data);}catch(_){}
  if(orderShotJobs.get(key)!==job||orderCorrection!==correctionRef)return;
  const order=editableOrder(orderId),segment=order?.segments.find(x=>x.id===segmentId);
  if(!segment||!orderWritable(order))return toast('账号或订单状态已变化，截图未写入，请重新检查',true);
  segment[field]=data;const balanceField=field==='beforeShot'?'startBalance':'endBalance';
  if(suggestion)segment[balanceField+'Suggestion']=suggestion;else delete segment[balanceField+'Suggestion'];
  if(!orderCorrection)state.demo=false;persistOrder(order);render();toast(suggestion?'截图已保存，自动读出 '+suggestion+'。请对照原图确认。':'截图已保存，但余额没读准；请对照原图填写。',!suggestion);
 }catch(error){toast(error.message,true);}finally{orderScreenshotPending--;if(orderShotJobs.get(key)===job)orderShotJobs.delete(key);}
}
async function orderAction(act,target){
 if(act==='order-allocate-income'){openOrderIncomeAllocation(target.dataset.id||'');return;}
 const order=editableOrder(target.dataset.id||activeOrder);
 if(act==='order-view-shot'){openOrderShotViewer(target);return;}
 if(act==='order-delete'){
  if(orderCorrection)return toast('请先保存或放弃结算更正',true);
  const current=state.orders.find(item=>item.id===target.dataset.id);
  if(!current)return;
  const accepted=await window.QingchangDialogs.confirm({
   title:`删除订单「${current.name||'未命名订单'}」？`,
   message:`会删除这笔订单、${(current.segments||[]).length} 个账号记录、订单里的截图引用和它计入的统计。`,
   points:[
    '不会删除租号资料、其他订单、直播场次、精彩时刻、录像或磁盘上的实体截图文件。',
    '删除后 10 秒内可以撤销；撤销会完整恢复订单、关联和统计。'
   ],
   confirmLabel:'删除订单',
   cancelLabel:'取消',
   danger:true,
   size:'md'
  });
  if(!accepted)return;
  const result=QingchangOrderDelete.deleteOrder(state,current.id);
  await commitState(result.state);
  if(activeOrder===current.id){activeOrder='';settlementFocus=null;orderRecordId='';orderEditingRecord=false;if(page==='settlement')page='orders';}
  render();
  let undoAvailable=true;
  toast(`已删除订单 ${current.name||'未命名订单'}`,false,true,10000,{
   label:'撤销',
   onClick:async()=>{
    if(!undoAvailable)return;
    undoAvailable=false;
    try{
     const restored=QingchangOrderDelete.restoreOrder(state,result.snapshot);
     await commitState(restored);
     activeOrder=current.id;settlementFocus=null;orderRecordId='';orderEditingRecord=false;
     render();
     confirmAfterModal(()=>[
      document.querySelector(`[data-accounting-record="order:${CSS.escape(current.id)}"]`),
      document.querySelector('.workflow-current-account')
     ]);
     toast('已撤销删除，订单和统计已恢复');
    }catch(error){toast(`没有撤销成功：${quickErrorMessage(error)}`,true);}
   }
  });
  return;
 }
 if(orderCorrection&&act==='order-return-home')return toast('请先保存或放弃结算更正',true);
 if(act==='order-pause'||act==='order-resume'){if(!order)return;const at=safeNow();const updated=QingchangRentalModel.markUse(QingchangOrderFlow[act==='order-pause'?'pause':'resume'](order,at),at);await commitState({...state,orders:state.orders.map(x=>x.id===order.id?updated:x)});render();toast(act==='order-pause'?'订单已暂停，记录保留':'已继续这笔订单');return;}
 if(act==='order-cancel'){if(!order||QingchangOrderFlow.terminal(order))return;accountModal={kind:'order-cancel',orderId:order.id};modal('取消订单并处理已有费用','<p>订单：'+esc(order.name)+'</p><div class="field"><label for="cancel-order-reason">取消原因</label><textarea id="cancel-order-reason" placeholder="例如：客户取消 / 临时中断"></textarea></div><div class="field"><label for="cancel-order-mode">已有收入和费用如何处理</label><select id="cancel-order-mode"><option value="settle" '+(order.status!=='未开始'?'selected':'')+'>核对已有收入和费用，再取消</option><option value="waive" '+(order.status==='未开始'?'selected':'')+'>直接取消，不计入收益</option></select><small>如果已经发生租号消耗或其他费用，建议核对后结算；收入为零也可以记录实际损失。</small></div>','保存取消处理');return;}
 if(act==='order-stage'){await showOrderStage(target.dataset.id,Number(target.dataset.step));return;}
 if(act==='order-return-home'){await flushSave();page='escort-home';renderWithMotion('.quick-home',{axis:'x',direction:-1,distance:10});return;}
 if(act==='order-edit-record'){if(!order)return;const stage=order.status==='待结算'||order.status==='已完成'?3:order.status==='未开始'?1:2;await showOrderStage(order.id,stage,{recordId:target.dataset.segment,editing:stage===3});return;}
 if(act==='order-close-record'){if(order)await showOrderStage(order.id,3);return;}
 if(act==='order-issue'){if(!orderWritable(order))return toast('请先点击更正这笔结算',true);if(target.dataset.field==='segments'){const copy=structuredClone(order),segment=QingchangOrderFlow.segment({},id());copy.segments.push(segment);copy.activeSegmentId=segment.id;if(orderCorrection?.id===order.id)orderCorrection.draft=copy;else await commitState({...state,orders:state.orders.map(x=>x.id===copy.id?copy:x)});await showOrderStage(copy.id,3,{recordId:segment.id,editing:true,field:'accountName'});return;}await showOrderStage(order.id,3,{recordId:target.dataset.segment,editing:!!target.dataset.segment,field:target.dataset.field});return;}
 if(act==='order-create-draft'){if(accountModal?.kind!=='new-order')return;const modalRef=accountModal;modalRef.createDraft=true;try{await saveModal();}finally{modalRef.createDraft=false;}return;}
}
function fileSlot(id,label,hint=''){return `<div class="field"><label for="${id}">${label}</label><div class="upload-slot"><span class="upload-file-name">未添加截图</span><label class="btn sm">选择原始截图<input id="${id}" class="upload-file-input" type="file" accept="image/png,image/jpeg,image/webp"></label></div>${hint?`<small>${hint}</small>`:''}</div>`;}
function syncUploadSlots(){document.querySelectorAll('.upload-slot').forEach(slot=>{const input=slot.querySelector('input.upload-file-input');if(!input)return;const file=input.files?.[0];const name=slot.querySelector('.upload-file-name');if(name)name.textContent=file?file.name:'未添加截图';const button=slot.querySelector('label.btn');if(button?.firstChild?.nodeType===Node.TEXT_NODE)button.firstChild.textContent=file?'更换截图':'选择原始截图';});}
function ocrSuggestionMarkup(seg, field, orderId) {
  const suggestion = seg[`${field}Suggestion`];
  if (!suggestion) return '';
  return `<div class="notice" style="margin-top:7px;display:flex;align-items:center;justify-content:space-between;gap:8px"><span>截图里读到 <strong>${esc(suggestion)}</strong>，请先对照原图确认</span><button class="btn sm primary" data-act="accept-ocr-balance" data-id="${orderId}" data-segment="${seg.id}" data-field="${field}">确认并填入</button></div>`;
}
function uploadField(data, field, orderId, segmentId) { return `<div class="upload-slot">${data ? `<img src="${data}" alt="本机截图">` : '<span>未添加截图</span>'}<label class="btn sm">${data ? '更换截图' : '选择原始截图'}<input type="file" accept="image/png,image/jpeg,image/webp" hidden data-shot="${field}" data-order="${orderId}" data-segment="${segmentId}"></label></div>`; }

function renderAccounts() {
 return QingchangAccountsPage.render(state,{view:accountView,search:accountSearch,sort:accountSort,selectedId:accountSelectedId,tab:accountDetailTab,returnPage:accountReturnPage,stamp});
}
function renderRentals(){
 return QingchangRentalPage.render(state,{search:rentalSearch,filter:rentalFilter,selectedId:rentalSelectedId,calibrationOpenId:rentalBalanceCalibrationId});
}
function renderRecording(){
 if(recordingSubpage==='highlight'){
  const status=highlightCutStatus||{};
  return QingchangHighlightCutPage.render(state,{
   phase:status.phase||'idle',
   progress:status.progress||{percent:0,message:'选择一段或多段 MP4 开始扫描'},
   files:status.files||[],
   segments:status.segments||[],
   excluded:status.excluded||[],
   error:status.error||'',
   warnings:status.warnings||[],
   outputDirectory:status.outputDirectory||'',
   lastExport:status.lastExport||null,
   currentSegmentId:highlightCutUi.currentId,
   exportMode:highlightCutUi.exportMode,
   exportRate:highlightCutUi.exportRate,
   includeSrt:highlightCutUi.includeSrt,
   timelineView:highlightCutUi.timelineView,
   timelineZoom:highlightCutUi.timelineZoom,
   playheadSec:highlightCutUi.playheadSec,
   playMode:highlightCutUi.playMode,
   excludedOpen:highlightCutUi.excludedOpen,
   playing:highlightCutUi.playing,
   rightTab:highlightCutUi.rightTab,
   enhance:highlightCutUi.enhance,
   rifeStatus:highlightCutUi.rifeStatus,
   sfxList:highlightCutUi.sfxList,
   audioPreviewKey:highlightCutUi.audioPreviewKey,
   exportBusy:status.phase==='exporting'
  });
 }
 return QingchangRecordingPage.render(state,{
  status:recordingStatus||{
   phase:'idle',settings:QingchangRecordingModel.normalizeSettings(state.settings.recording),
   recordings:state.recordings||[],folder:state.settings.recording?.folder||'',
   recordingWindow:{found:false,message:'正在读取游戏窗口…'},needsAudioConfirm:false
  },
  viewerId:recordingViewerId,viewerError:recordingViewerError,shortcutBinder,shortcutState,shortcutScopes:state.settings.shortcutScopes,
  settingsOpen:recordingSettingsOpen,moreQualityOpen:recordingMoreQualityOpen
 });
}
let highlightSyncTail=Promise.resolve();
function highlightStatusValue(value){return value&&typeof value==='object'?(value.status&&typeof value.status==='object'?value.status:value):null;}
function highlightStatusKey(status){
 status=status&&typeof status==='object'?status:{};
 return [
  status.phase||'idle',
  ...(status.files||[]).map(file=>file.path),
  ...(status.segments||[]).map(segment=>segment.id),
  ...(status.excluded||[]).map(item=>item.id)
 ].join('|');
}
function selectHighlightSegment(id=''){
 if(id)highlightCutUi.currentId=id;
 const rows=highlightCutStatus?.segments||[];
 if(!rows.some(item=>item.id===highlightCutUi.currentId))highlightCutUi.currentId=rows[0]?.id||'';
 return highlightCutUi.currentId;
}
function currentHighlightSegment(){const rows=highlightCutStatus?.segments||[];return rows.find(item=>item.id===highlightCutUi.currentId)||rows[0]||null;}
function lastSelectedHighlightSegment(){return QingchangHighlightCutModel.selectedSegments(highlightCutStatus?.segments||[]).at(-1)||null;}
function normalizedHighlightEnhance(){
 const raw=highlightCutUi.enhance&&typeof highlightCutUi.enhance==='object'?highlightCutUi.enhance:{};
 const enhance=QingchangHighlightCutModel.normalizeEnhance(raw);
 return {
  ...enhance,
  ending:{
   ...enhance.ending,
   customSfxName:String(raw.ending?.customSfxName||''),
   customSfxPreviewUrl:String(raw.ending?.customSfxPreviewUrl||'')
  },
  bgm:{
   ...enhance.bgm,
   fileName:String(raw.bgm?.fileName||''),
   durationSec:Math.max(0,Number(raw.bgm?.durationSec)||0),
   previewUrl:String(raw.bgm?.previewUrl||'')
  }
 };
}
function highlightEnhanceNeedsRife(enhance=normalizedHighlightEnhance()){return enhance.frameMode!=='original'||enhance.ending?.enabled===true;}
function highlightEndingAnchor(row,value,{fallback=null}={}){
 if(!row)return 0;
 const inSec=Number(row.inSec)||0;
 const outSec=Math.max(inSec,Number(row.outSec)||inSec);
 const upper=Math.max(inSec,outSec-4/Math.max(1,Number(row.fps)||30));
 const initial=value==null?fallback:Number(value);
 const safe=Number.isFinite(initial)?initial:fallback;
 return Math.max(inSec,Math.min(upper,Number.isFinite(safe)?safe:outSec-.35));
}
function ensureHighlightEndingAnchor(){
 const last=lastSelectedHighlightSegment();
 const ending=highlightCutUi.enhance.ending;
 if(!last)return 0;
 const fallback=Math.max(Number(last.inSec)||0,(Number(last.outSec)||0)-.35);
 ending.anchorSec=highlightEndingAnchor(last,ending.anchorSec,{fallback});
 return ending.anchorSec;
}
function highlightAudioController(){
 if(!highlightAudioPreviewController){
  highlightAudioPreviewController=QingchangHighlightCutPage.createAudioPreviewController({
   onChange:key=>{
    highlightCutUi.audioPreviewKey=key;
    const root=document.querySelector('.highlight-cut-page');
    if(root&&highlightCutStatus)QingchangHighlightCutPage.patchEnhance(root,highlightCutStatus.segments||[],highlightUiView());
   }
  });
 }
 return highlightAudioPreviewController;
}
function stopHighlightAudioPreview(){highlightCutUi.audioPreviewKey='';highlightAudioPreviewController?.stop();}
function playHighlightAudio(url,{key='',startSec=0,maxSeconds=6}={}){
 if(!url)return false;
 return highlightAudioController().play(url,{key,startSec,maxSeconds});
}
async function refreshHighlightEnhanceResources({force=false}={}){
 const tasks=[];
 const loadRife=force||highlightCutUi.rifeStatus==null;
 const loadSfx=force||!highlightCutUi.sfxList.length;
 if(loadRife&&api.highlightRifeStatus){
  highlightCutUi.rifeLoading=true;
  tasks.push(api.highlightRifeStatus().then(value=>{
   const previousInstalled=highlightCutUi.rifeStatus?.installed;
   highlightCutUi.rifeStatus=value&&typeof value==='object'?value:{installed:false,recommendedMode:'original',progress:0};
   highlightCutUi.rifeError='';
   return previousInstalled!==highlightCutUi.rifeStatus.installed;
  }).catch(error=>{
   highlightCutUi.rifeError=quickErrorMessage(error);
   highlightCutUi.rifeStatus={...(highlightCutUi.rifeStatus||{}),installed:false,recommendedMode:highlightCutUi.rifeStatus?.recommendedMode||'original',error:highlightCutUi.rifeError};
   return true;
  }).finally(()=>{highlightCutUi.rifeLoading=false;}));
 }
 if(loadSfx&&api.listHighlightSfx){
  highlightCutUi.sfxLoading=true;
  tasks.push(api.listHighlightSfx().then(value=>{
   const before=highlightCutUi.sfxList.length;
   highlightCutUi.sfxList=Array.isArray(value)?value:[];
   return before!==highlightCutUi.sfxList.length;
  }).catch(()=>false).finally(()=>{highlightCutUi.sfxLoading=false;}));
 }
 if(!tasks.length)return false;
 const changed=await Promise.all(tasks);
 if(page==='recording'&&recordingSubpage==='highlight'&&highlightCutUi.rightTab==='enhance'&&changed.some(Boolean))render();
 else patchHighlightCutDom();
 return true;
}
async function installHighlightRifeComponent(){
 if(!api.installHighlightRife)return toast('当前版本没有补帧组件下载入口',true);
 if(highlightCutUi.rifeStatus?.installing)return;
 highlightCutUi.rifeStatus={...(highlightCutUi.rifeStatus||{}),installed:false,installing:true,progress:1,message:'正在连接补帧组件下载源…',error:''};
 if(page==='recording'&&recordingSubpage==='highlight')render();
 try{
  await api.installHighlightRife();
  highlightCutUi.rifeStatus=await api.highlightRifeStatus?.()||{...(highlightCutUi.rifeStatus||{}),installed:true,installing:false,progress:100};
  if(page==='recording'&&recordingSubpage==='highlight')render();
  toast('流畅补帧组件已准备好');
 }catch(error){
  if(error?.code==='CANCELED'||/取消/.test(String(error?.message||''))){
   toast('已取消补帧组件下载');
  }else{
   toast(`补帧组件没有下载完成：${quickErrorMessage(error)}`,true);
  }
  highlightCutUi.rifeStatus=await api.highlightRifeStatus?.().catch(()=>highlightCutUi.rifeStatus)||highlightCutUi.rifeStatus;
  if(page==='recording'&&recordingSubpage==='highlight')render();
 }
}
async function cancelHighlightRifeComponent(){
 try{
  const result=await api.cancelHighlightRife?.();
  if(result?.status)highlightCutUi.rifeStatus=result.status;
  else highlightCutUi.rifeStatus=await api.highlightRifeStatus?.().catch(()=>highlightCutUi.rifeStatus)||highlightCutUi.rifeStatus;
  if(page==='recording'&&recordingSubpage==='highlight')render();
 }catch(error){toast(quickErrorMessage(error),true);}
}
function applyHighlightRifeProgress(value={}){
 const progress=Math.max(0,Math.min(100,Number(value.progress)||0));
 highlightCutUi.rifeStatus={
  ...(highlightCutUi.rifeStatus||{}),
  installed:progress>=100?highlightCutUi.rifeStatus?.installed===true:false,
  installing:progress<100,
  progress,
  message:String(value.message||''),
  error:''
 };
 const root=document.querySelector('.highlight-cut-page');
 if(root&&page==='recording'&&recordingSubpage==='highlight'&&highlightCutStatus)QingchangHighlightCutPage.patchEnhance(root,highlightCutStatus.segments||[],highlightUiView());
 if(progress>=100)setTimeout(()=>refreshHighlightEnhanceResources({force:true}).catch(()=>{}),0);
}
function highlightUiView(){
 return {
  timelineView:highlightCutUi.timelineView,
  timelineZoom:highlightCutUi.timelineZoom,
  playheadSec:highlightCutUi.playheadSec,
  playMode:highlightCutUi.playMode,
  playing:highlightCutUi.playing,
  exportMode:highlightCutUi.exportMode,
  exportRate:highlightCutUi.exportRate,
  includeSrt:highlightCutUi.includeSrt,
  excludedOpen:highlightCutUi.excludedOpen,
  rightTab:highlightCutUi.rightTab,
  enhance:highlightCutUi.enhance,
  rifeStatus:highlightCutUi.rifeStatus,
  sfxList:highlightCutUi.sfxList,
  audioPreviewKey:highlightCutUi.audioPreviewKey
 };
}
function seekHighlightPreview(time,{play=false}={}){
 const video=document.querySelector('[data-highlight-preview]');
 if(!video)return;
 const current=currentHighlightSegment();
 const duration=Math.max(0,Number(current?.sourceDurationSec)||video.duration||0);
 highlightCutUi.playheadSec=Math.max(0,Math.min(duration,Number(time)||0));
  if(play){
    highlightCutUi.playMode=highlightCutUi.playMode||'clip';
    QingchangHighlightCutPage.seekAndPlayVideo(video,highlightCutUi.playheadSec).then(ok=>{if(ok===false)toast('画面还没准备好，请稍后重试',true);}).catch(()=>{});
  }else{
    try{QingchangHighlightCutPage.pausePreview(video);video.currentTime=highlightCutUi.playheadSec;}catch{}
  }
 QingchangHighlightCutPage.patchPlayback(document.querySelector('.highlight-cut-page'),current,highlightUiView());
}
function syncHighlightPlaybackUi(currentTime){
 highlightCutUi.playheadSec=Math.max(0,Number(currentTime)||0);
 QingchangHighlightCutPage.patchPlayback(document.querySelector('.highlight-cut-page'),currentHighlightSegment(),highlightUiView());
}
function patchHighlightCutDom(status=highlightCutStatus){
 const root=document.querySelector('.highlight-cut-page');
 if(!root||!status)return false;
 let patched=false;
 if(['scanning','exporting','canceling'].includes(status.phase)||status.progress?.stage==='canceling'){
  patched=QingchangHighlightCutPage.patchProgress(root,status.progress)||patched;
 }
 if(status.phase==='ready'||(status.phase==='error'&&(status.segments||[]).length)){
  selectHighlightSegment();
  patched=QingchangHighlightCutPage.patchEditor(root,status.segments||[],highlightCutUi.currentId,status.files||[],highlightUiView())||patched;
 }
 patched=QingchangHighlightCutPage.patchExcluded(root,(status.excluded||[]).length,highlightCutUi.excludedOpen)||patched;
 if(status.outputDirectory)patched=QingchangHighlightCutPage.patchOutput(root,status.outputDirectory)||patched;
 return patched;
}
function applyHighlightCutStatus(value,{forceRender=false}={}){
 const next=highlightStatusValue(value);
 if(!next)return highlightCutStatus;
 const previous=highlightCutStatus;
 highlightCutStatus=next;
 selectHighlightSegment();
 if(page!=='recording'||recordingSubpage!=='highlight')return highlightCutStatus;
 const root=document.querySelector('.highlight-cut-page');
 if(forceRender||!root){render();return highlightCutStatus;}
 if(['scanning','exporting','canceling'].includes(next.phase)){
  if(root.dataset.highlightPhase===next.phase)patchHighlightCutDom(next);
  else render();
  return highlightCutStatus;
 }
 if(['scanning','exporting','canceling'].includes(previous?.phase)){
  render();
  return highlightCutStatus;
 }
 if(next.phase==='ready'){
  if(highlightStatusKey(previous)!==highlightStatusKey(next))render();
  else patchHighlightCutDom(next);
  return highlightCutStatus;
 }
 if(next.phase==='error'){
  if(previous?.phase!=='error'||highlightStatusKey(previous)!==highlightStatusKey(next))render();
  return highlightCutStatus;
 }
 patchHighlightCutDom(next);
 return highlightCutStatus;
}
function queueHighlightSegmentSync(){
 const segments=structuredClone(highlightCutStatus?.segments||[]);
 highlightSyncTail=highlightSyncTail.then(()=>api.syncHighlightCut(segments)).then(value=>{
  applyHighlightCutStatus(value);
  return value;
 }).catch(error=>{
  toast(`分镜时间没有保存：${quickErrorMessage(error)}`,true);
  return null;
 });
 return highlightSyncTail;
}
async function highlightFilesFromDrop(files=[]){
 const paths=[];
 for(const file of files){
  if(!String(file?.name||'').toLowerCase().endsWith('.mp4'))continue;
  try{
   const filePath=await api.highlightFilePath?.(file);
   if(filePath)paths.push(filePath);
  }catch(_){}
 }
 if(!paths.length)return toast('请拖入一个或多个本地 MP4 文件',true);
 return startHighlightScan(paths);
}
async function startHighlightScan(files=[]){
 if(!Array.isArray(files)||!files.length)return;
 if(['scanning','exporting','canceling'].includes(highlightCutStatus?.phase))return toast('已有高光任务正在处理',true);
 page='recording';recordingSubpage='highlight';recordingViewerId='';
 highlightCutUi.currentId='';
 stopHighlightAudioPreview();
 Object.assign(highlightCutUi,{timelineView:'source',timelineZoom:1,playheadSec:0,playMode:'clip',excludedOpen:false,playing:false,rightTab:'clips',enhance:{
  frameMode:'original',
  ending:{enabled:false,anchorSec:null,style:'clean-dark',sfxId:'bass-drop',customSfxPath:'',customSfxName:'',customSfxPreviewUrl:''},
  bgm:{path:'',startSec:0,bgmVolume:.35,gameVolume:.85,gunDucking:true,bassBoost:false,fileName:'',durationSec:0,previewUrl:''}
 }});
 highlightCutStatus={
  ...(highlightCutStatus||{}),phase:'scanning',segments:[],excluded:[],files:[],error:'',warnings:[],
  progress:{stage:'metadata',percent:1,message:'正在读取视频信息',fileIndex:0,totalFiles:files.length}
 };
 renderWithMotion('.q-content',{axis:'x',direction:1,distance:10});
 try{applyHighlightCutStatus(await api.scanHighlightFiles(files));}
 catch(error){toast(quickErrorMessage(error),true);try{applyHighlightCutStatus(await api.highlightCutStatus(),{forceRender:true});}catch(_){render();}}
}
async function startHighlightRecording(id){
 if(['scanning','exporting','canceling'].includes(highlightCutStatus?.phase))return toast('已有高光任务正在处理',true);
 page='recording';recordingSubpage='highlight';recordingViewerId='';
 highlightCutUi.currentId='';
 stopHighlightAudioPreview();
 Object.assign(highlightCutUi,{timelineView:'source',timelineZoom:1,playheadSec:0,playMode:'clip',excludedOpen:false,playing:false,rightTab:'clips',enhance:{
  frameMode:'original',
  ending:{enabled:false,anchorSec:null,style:'clean-dark',sfxId:'bass-drop',customSfxPath:'',customSfxName:'',customSfxPreviewUrl:''},
  bgm:{path:'',startSec:0,bgmVolume:.35,gameVolume:.85,gunDucking:true,bassBoost:false,fileName:'',durationSec:0,previewUrl:''}
 }});
 highlightCutStatus={
  ...(highlightCutStatus||{}),phase:'scanning',segments:[],excluded:[],files:[],error:'',warnings:[],
  progress:{stage:'metadata',percent:1,message:'正在读取录像信息',fileIndex:0,totalFiles:1}
 };
 renderWithMotion('.q-content',{axis:'x',direction:1,distance:10});
 try{applyHighlightCutStatus(await api.scanHighlightRecording(id));}
 catch(error){toast(quickErrorMessage(error),true);try{applyHighlightCutStatus(await api.highlightCutStatus(),{forceRender:true});}catch(_){render();}}
}
function highlightRow(id=highlightCutUi.currentId){return (highlightCutStatus?.segments||[]).find(item=>item.id===id)||null;}
function replaceHighlightSegments(segments,{currentId=highlightCutUi.currentId,structural=false,playhead=null,message=''}={}){
 highlightCutStatus={...(highlightCutStatus||{}),segments};
 if(currentId)highlightCutUi.currentId=currentId;
 selectHighlightSegment();
 const current=currentHighlightSegment();
 if(Number.isFinite(playhead))highlightCutUi.playheadSec=Math.max(0,Math.min(Number(current?.sourceDurationSec)||0,playhead));
 else if(current)highlightCutUi.playheadSec=Math.max(0,Math.min(Number(current.sourceDurationSec)||0,Number(highlightCutUi.playheadSec)||current.inSec));
 if(structural)render();else patchHighlightCutDom();
 queueHighlightSegmentSync();
 if(message)toast(message);
 return current;
}
function updateHighlightSegmentLocal(id,patch,{seekTo=null,commit=false,quiet=true}={}){
 const status=highlightCutStatus||{segments:[],files:[]};
 const result=QingchangHighlightCutModel.updateSegment(status.segments||[],id,patch);
 if(!result.ok){if(!quiet)toast(result.error,true);return false;}
 highlightCutStatus={...status,segments:result.segments};
 if(id===highlightCutUi.currentId&&Number.isFinite(seekTo))highlightCutUi.playheadSec=seekTo;
 patchHighlightCutDom();
 if(Number.isFinite(seekTo))seekHighlightPreview(seekTo);
 if(commit)queueHighlightSegmentSync();
 return true;
}
function applyHighlightTimelineTrim(id,field,time){
 const row=highlightRow(id);
 if(!row)return;
 const value=Number(time)||0;
 const next=field==='outSec'
  ?Math.max(row.inSec+.5,Math.min(row.sourceDurationSec,value))
  :Math.max(0,Math.min(row.outSec-.5,value));
 updateHighlightSegmentLocal(id,{[field]:next},{seekTo:field==='outSec'?Math.min(next,row.sourceDurationSec):next});
}
function applyHighlightTimelineMove(id,delta,edit){
 const row=highlightRow(id);
 if(!row||!edit)return;
 if(!edit.base){edit.base={inSec:row.inSec,outSec:row.outSec};}
 const minimal=-edit.base.inSec,maximal=row.sourceDurationSec-edit.base.outSec;
 const shift=Math.max(minimal,Math.min(maximal,Number(delta)||0));
 updateHighlightSegmentLocal(id,{inSec:edit.base.inSec+shift,outSec:edit.base.outSec+shift},{seekTo:edit.base.inSec+shift});
}
function highlightVideo(){
 return document.querySelector('[data-highlight-preview]');
}
function toggleHighlightPlayback(){
 const video=highlightVideo(),row=currentHighlightSegment();
 if(!video||!row)return;
 if(!video.paused||QingchangHighlightCutPage.isPreviewPending(video)){QingchangHighlightCutPage.pausePreview(video);return;}
  const needsSeek=video.currentTime<Number(row.inSec)||video.currentTime>=Number(row.outSec)-.025;
  const target=needsSeek?Number(row.inSec)||0:Number(video.currentTime)||0;
  highlightCutUi.playheadSec=target;
  QingchangHighlightCutPage.seekAndPlayVideo(video,target).then(ok=>{if(ok===false)toast('画面还没准备好，请点监视器重新播放',true);}).catch(()=>toast('预览没有开始播放，请点监视器重新播放',true));
}
function stepHighlightPlayback(seconds){
 const video=highlightVideo(),row=currentHighlightSegment();
 if(!video||!row)return;
 const target=Math.max(0,Math.min(Number(row.sourceDurationSec)||0,Number(video.currentTime||0)+(Number(seconds)||0)));
 seekHighlightPreview(target);
}
function setHighlightInAtPlayhead(){
 const row=currentHighlightSegment(),video=highlightVideo();
 if(!row||!video)return;
 const value=Math.min(Number(row.outSec)-.5,Number(video.currentTime)||0);
 updateHighlightSegmentLocal(row.id,{inSec:value},{seekTo:value,commit:true});
}
function setHighlightOutAtPlayhead(){
 const row=currentHighlightSegment(),video=highlightVideo();
 if(!row||!video)return;
 const value=Math.max(Number(row.inSec)+.5,Number(video.currentTime)||0);
 updateHighlightSegmentLocal(row.id,{outSec:value},{seekTo:value,commit:true});
}
function splitCurrentHighlightSegment(){
 const row=currentHighlightSegment(),video=highlightVideo();
 if(!row||!video)return;
 const at=Number(video.currentTime)||highlightCutUi.playheadSec;
 const stamp=Date.now();
 const result=QingchangHighlightCutModel.splitClipAt(highlightCutStatus?.segments||[],row.id,at,{leftId:`${row.id}-a-${stamp}`,rightId:`${row.id}-b-${stamp}`});
 if(!result.ok)return toast(result.error,true);
 highlightCutUi.playheadSec=at;
 replaceHighlightSegments(result.segments,{currentId:result.second.id,structural:true,playhead:at,message:'已在播放头处分割片段'});
}
function removeCurrentHighlightSegment(){
 const row=currentHighlightSegment();
 if(!row)return;
 const rows=QingchangHighlightCutModel.removeSegment(highlightCutStatus?.segments||[],row.id);
 if(rows.length===(highlightCutStatus?.segments||[]).length)return;
 highlightCutUi.currentId=rows[Math.max(0,Math.min(rows.length-1,highlightCutUi.currentId===row.id?0:0))]?.id||'';
 replaceHighlightSegments(rows,{structural:true});
}
function addManualHighlightSegment(){
 const row=currentHighlightSegment();
 if(!row)return;
 const selected=(highlightCutStatus?.segments||[]).findIndex(item=>item.id===row.id);
 const duration=Number(row.sourceDurationSec)||0;
 const segmentDuration=Math.min(5,Math.max(.5,duration));
 const inSec=Math.max(0,Math.min(duration-segmentDuration,Number(highlightCutUi.playheadSec)||0));
 const added=QingchangHighlightCutModel.addManualClip(highlightCutStatus?.segments||[],{
  id:`manual-${Date.now()}`,sourcePath:row.sourcePath,sourceFileName:row.sourceFileName,sourceDurationSec:row.sourceDurationSec,
  width:row.width,height:row.height,fps:row.fps,kind:'kill',inSec,outSec:inSec+segmentDuration,eventSec:null,
  ocrText:'手动新增片段',thumbnailPath:'',thumbnailUrl:'',bannerPath:'',bannerUrl:'',hasAudio:row.hasAudio,
  insertAt:Math.max(0,selected+1)
 });
 if(!added.ok)return toast(added.error,true);
 replaceHighlightSegments(added.segments,{currentId:added.segment.id,structural:true,playhead:inSec,message:'已新增一段，可拖动入出点继续精剪'});
}
function copyHighlightSegment(id){
 const rows=highlightCutStatus?.segments||[];
 const index=rows.findIndex(item=>item.id===id),row=rows[index];
 if(!row)return;
 const added=QingchangHighlightCutModel.addManualClip(rows,{...row,id:`copy-${Date.now()}`,eventId:'',insertAt:index+1});
 if(!added.ok)return toast(added.error,true);
 replaceHighlightSegments(added.segments,{currentId:added.segment.id,structural:true,playhead:added.segment.inSec,message:'已复制片段'});
}
function reorderHighlightClip(fromId,toIndex){
 const rows=highlightCutStatus?.segments||[];
 const fromIndex=rows.findIndex(item=>item.id===fromId);
 if(fromIndex<0)return;
 const result=QingchangHighlightCutModel.reorderClips(rows,fromId,toIndex);
 if(!result.ok)return toast(result.error,true);
 highlightCutStatus={...highlightCutStatus,segments:result.segments};
 patchHighlightCutDom();
 queueHighlightSegmentSync();
}
function moveHighlightClip(id,direction){
 const rows=highlightCutStatus?.segments||[];
 const index=rows.findIndex(item=>item.id===id);
 if(index<0)return;
 const target=index+(direction==='up'?-1:1);
 if(target<0||target>=rows.length)return;
 reorderHighlightClip(id,target>index?target+1:target);
}
function nextHighlightSegment(){
 const rows=highlightCutStatus?.segments||[];
 const index=rows.findIndex(item=>item.id===highlightCutUi.currentId);
 return rows.find((item,currentIndex)=>currentIndex>index&&item.selected!==false)||null;
}
function handleHighlightPreviewEnd(){
 const video=highlightVideo();
 if(highlightCutUi.playMode==='sequence'){
  const next=nextHighlightSegment();
  if(next){
   highlightCutUi.currentId=next.id;highlightCutUi.playheadSec=next.inSec;
   patchHighlightCutDom();
    requestAnimationFrame(()=>{const player=highlightVideo();if(!player)return;QingchangHighlightCutPage.seekAndPlayVideo(player,next.inSec).catch(()=>{});});
   return;
  }
 }
 if(video)highlightCutUi.playheadSec=Number(video.currentTime)||0;
 highlightCutUi.playing=false;
 QingchangHighlightCutPage.patchPlayback(document.querySelector('.highlight-cut-page'),currentHighlightSegment(),highlightUiView());
}
function mountHighlightCutPage(){
 highlightCutPageCleanup?.();
 highlightCutPageCleanup=()=>{};
 if(page!=='recording'||recordingSubpage!=='highlight')return;
 const root=document.querySelector('.highlight-cut-page');
 highlightCutPageCleanup=QingchangHighlightCutPage.mount(root,{
  onDropFiles:highlightFilesFromDrop,
  onSeek:time=>seekHighlightPreview(time),
  onTrim:(id,field,time)=>applyHighlightTimelineTrim(id,field,time),
  onMoveClip:(id,delta,edit)=>applyHighlightTimelineMove(id,delta,edit),
  onEditCommit:()=>queueHighlightSegmentSync(),
  onSlowAnchor:(time,{id=''}={})=>{
   const last=lastSelectedHighlightSegment();
   if(!last||last.id!==id)return;
   const enhance=normalizedHighlightEnhance();
   enhance.ending.anchorSec=highlightEndingAnchor(last,time);
   highlightCutUi.enhance=enhance;
   seekHighlightPreview(enhance.ending.anchorSec);
   QingchangHighlightCutPage.patchEnhance(root,highlightCutStatus?.segments||[],highlightUiView());
  },
  onPreviewTime:time=>{highlightCutUi.playing=!(highlightVideo()?.paused??true);syncHighlightPlaybackUi(time);},
  onPreviewEnd:handleHighlightPreviewEnd,
  onTogglePlay:toggleHighlightPlayback,
  onStep:stepHighlightPlayback,
  onSetIn:setHighlightInAtPlayhead,
  onSetOut:setHighlightOutAtPlayhead,
  onSplit:splitCurrentHighlightSegment,
  onRemove:removeCurrentHighlightSegment,
  onReorder:reorderHighlightClip,
  onTimelineZoom:zoom=>{highlightCutUi.timelineZoom=Math.max(1,Math.min(8,Number(zoom)||1));QingchangHighlightCutPage.patchTimelineZoom(root,highlightCutUi.timelineZoom);}
 });
 if(highlightCutUi.rightTab==='enhance')refreshHighlightEnhanceResources().catch(()=>{});
}
async function highlightCutAction(act,target){
 const status=highlightCutStatus||{phase:'idle',segments:[],excluded:[]};
 if(act==='highlight-right-tab'){
  const next=target.dataset.tab==='enhance'?'enhance':'clips';
  if(next!==highlightCutUi.rightTab)stopHighlightAudioPreview();
  highlightCutUi.rightTab=next;
  render();
  if(next==='enhance')refreshHighlightEnhanceResources().catch(()=>{});
  return;
 }
 if(act==='highlight-frame-mode'){
  const mode=String(target.dataset.mode||'');
  if(!Object.prototype.hasOwnProperty.call(QingchangHighlightCutModel.ENHANCE_FRAME_MODES,mode))return;
  const enhance=normalizedHighlightEnhance();
  enhance.frameMode=mode;
  highlightCutUi.enhance=enhance;
  render();
  return;
 }
 if(act==='highlight-rife-install'){await installHighlightRifeComponent();return;}
 if(act==='highlight-rife-cancel'){await cancelHighlightRifeComponent();return;}
 if(act==='highlight-use-current-anchor'){
  const last=lastSelectedHighlightSegment();
  if(!last)return toast('请先勾选至少一段高光',true);
  const video=highlightVideo();
  const current=currentHighlightSegment();
  const enhance=normalizedHighlightEnhance();
  const requested=current?.id===last.id?Number(video?.currentTime):highlightCutUi.playheadSec;
  enhance.ending.anchorSec=highlightEndingAnchor(last,requested,{fallback:highlightEndingAnchor(last,null)});
  highlightCutUi.enhance=enhance;
  highlightCutUi.currentId=last.id;
  highlightCutUi.playheadSec=enhance.ending.anchorSec;
  render();
  seekHighlightPreview(enhance.ending.anchorSec);
  toast('已把当前画面设为慢放起点');
  return;
 }
 if(act==='highlight-ending-style'){
  const style=target.dataset.style==='black-glow'?'black-glow':'clean-dark';
  const enhance=normalizedHighlightEnhance();
  enhance.ending.style=style;
  highlightCutUi.enhance=enhance;
  QingchangHighlightCutPage.patchEnhance(document.querySelector('.highlight-cut-page'),status.segments||[],highlightUiView());
  return;
 }
 if(act==='highlight-ending-sfx'){
  const id=String(target.dataset.id||'');
  if(!QingchangHighlightCutModel.ENDING_SFX_IDS.includes(id))return;
  stopHighlightAudioPreview();
  const enhance=normalizedHighlightEnhance();
  enhance.ending.sfxId=id;
  if(id!=='custom'){
   enhance.ending.customSfxPath='';
   enhance.ending.customSfxName='';
   enhance.ending.customSfxPreviewUrl='';
  }
  highlightCutUi.enhance=enhance;
  render();
  return;
 }
 if(act==='highlight-choose-sfx'){
  try{
   const result=await api.chooseHighlightAudio?.('sfx');
   if(!result||result.canceled||!result.path)return;
   stopHighlightAudioPreview();
   const enhance=normalizedHighlightEnhance();
   Object.assign(enhance.ending,{
    sfxId:'custom',
    customSfxPath:String(result.path||''),
    customSfxName:String(result.fileName||'自定义音效'),
    customSfxPreviewUrl:String(result.previewUrl||'')
   });
   highlightCutUi.enhance=enhance;
   render();
   toast('已添加自定义音效');
  }catch(error){toast(`自定义音效没有添加成功：${quickErrorMessage(error)}`,true);}
  return;
 }
 if(act==='highlight-custom-sfx-clear'){
  stopHighlightAudioPreview();
  const enhance=normalizedHighlightEnhance();
  Object.assign(enhance.ending,{sfxId:'bass-drop',customSfxPath:'',customSfxName:'',customSfxPreviewUrl:''});
  highlightCutUi.enhance=enhance;
  render();
  return;
 }
 if(act==='highlight-sfx-preview'||act==='highlight-custom-sfx-preview'){
  playHighlightAudio(target.dataset.previewUrl,{key:target.dataset.audioPreview||'',maxSeconds:8});
  return;
 }
 if(act==='highlight-choose-bgm'){
  try{
   const result=await api.chooseHighlightAudio?.('bgm');
   if(!result||result.canceled||!result.path)return;
   stopHighlightAudioPreview();
   const enhance=normalizedHighlightEnhance();
   Object.assign(enhance.bgm,{
    path:String(result.path||''),
    startSec:0,
    fileName:String(result.fileName||'背景音乐'),
    durationSec:Math.max(0,Number(result.durationSec)||0),
    previewUrl:String(result.previewUrl||'')
   });
   highlightCutUi.enhance=enhance;
   render();
   toast('背景音乐已添加');
  }catch(error){toast(`背景音乐没有添加成功：${quickErrorMessage(error)}`,true);}
  return;
 }
 if(act==='highlight-bgm-clear'){
  stopHighlightAudioPreview();
  const enhance=normalizedHighlightEnhance();
  enhance.bgm={path:'',startSec:0,bgmVolume:.35,gameVolume:.85,gunDucking:true,bassBoost:false,fileName:'',durationSec:0,previewUrl:''};
  highlightCutUi.enhance=enhance;
  render();
  return;
 }
 if(act==='highlight-bgm-preview'){
  const enhance=normalizedHighlightEnhance();
  playHighlightAudio(target.dataset.previewUrl||enhance.bgm.previewUrl,{key:'bgm',startSec:enhance.bgm.startSec,maxSeconds:6});
  return;
 }
 if(act==='highlight-select'){
  const id=target.dataset.highlightCard||target.closest?.('[data-highlight-card]')?.dataset.highlightCard||'';
  if(!id){return;}
  selectHighlightSegment(id);
  const selected=currentHighlightSegment();
  if(selected)highlightCutUi.playheadSec=selected.inSec;
  patchHighlightCutDom();
  if(selected)seekHighlightPreview(selected.inSec);
  return;
 }
 if(act==='highlight-play'){
  const id=target.dataset.id||highlightCutUi.currentId;
  selectHighlightSegment(id);
  const selected=currentHighlightSegment();
  if(selected)highlightCutUi.playheadSec=selected.inSec;
  patchHighlightCutDom();
   const video=document.querySelector('[data-highlight-preview]');
   if(video&&selected){
    const played=await QingchangHighlightCutPage.seekAndPlayVideo(video,selected.inSec);
    if(!played)toast('预览没有开始播放，请点播放器上的播放按钮',true);
   }
  return;
 }
 if(act==='highlight-nudge'){
  const id=target.dataset.id||'';
  const field=target.dataset.field==='outSec'?'outSec':'inSec';
  const delta=Number(target.dataset.delta)||0;
  const row=(status.segments||[]).find(item=>item.id===id);
  if(!row)return toast('这个高光片段已经不存在',true);
  const result=QingchangHighlightCutModel.updateSegment(status.segments,id,{[field]:row[field]+delta});
  if(!result.ok)return toast(result.error,true);
  highlightCutStatus={...status,segments:result.segments};
  selectHighlightSegment(id);
  patchHighlightCutDom();
  queueHighlightSegmentSync();
  return;
 }
 if(act==='highlight-toggle-play'){toggleHighlightPlayback();return;}
 if(act==='highlight-step'){stepHighlightPlayback(Number(target.dataset.seconds)||0);return;}
 if(act==='highlight-set-in'){setHighlightInAtPlayhead();return;}
 if(act==='highlight-set-out'){setHighlightOutAtPlayhead();return;}
 if(act==='highlight-split'){splitCurrentHighlightSegment();return;}
 if(act==='highlight-add-manual'){addManualHighlightSegment();return;}
 if(act==='highlight-copy'){copyHighlightSegment(target.dataset.id||highlightCutUi.currentId);return;}
 if(act==='highlight-move'){moveHighlightClip(target.dataset.id||'',target.dataset.direction||'down');return;}
 if(act==='highlight-rate'){
  highlightCutUi.exportRate=Number(target.dataset.rate)===1.1?1.1:1;
  render();
  return;
 }
 if(act==='highlight-preview-mode'){
  highlightCutUi.playMode=target.dataset.mode==='sequence'?'sequence':'clip';
  patchHighlightCutDom();
  return;
 }
 if(act==='highlight-timeline-view'){
  highlightCutUi.timelineView=target.dataset.view==='output'?'output':'source';
  render();
  return;
 }
 if(act==='highlight-timeline-open'){
  const id=target.dataset.id||target.closest?.('[data-output-clip]')?.dataset.id||'';
  if(id){highlightCutUi.currentId=id;highlightCutUi.timelineView='source';const row=highlightRow(id);highlightCutUi.playheadSec=row?.inSec||0;render();if(row)seekHighlightPreview(row.inSec);}
  return;
 }
 if(act==='highlight-seek-event'){
  const row=highlightRow(target.dataset.id||'');
  if(row){highlightCutUi.currentId=row.id;highlightCutUi.playheadSec=Number(row.eventSec)||row.inSec;patchHighlightCutDom();seekHighlightPreview(highlightCutUi.playheadSec);}
  return;
 }
 if(act==='highlight-excluded-toggle'){
  highlightCutUi.excludedOpen=!highlightCutUi.excludedOpen;
  QingchangHighlightCutPage.patchExcluded(document.querySelector('.highlight-cut-page'),(status.excluded||[]).length,highlightCutUi.excludedOpen);
  return;
 }
 if(act==='highlight-excluded-close'){
  highlightCutUi.excludedOpen=false;
  QingchangHighlightCutPage.patchExcluded(document.querySelector('.highlight-cut-page'),(status.excluded||[]).length,false);
  return;
 }
 if(act==='highlight-remove'){
  const id=target.dataset.id||highlightCutUi.currentId;
  const rows=QingchangHighlightCutModel.removeSegment(status.segments,id);
  if(rows.length===status.segments.length)return;
  highlightCutUi.currentId=rows[0]?.id||'';
  replaceHighlightSegments(rows,{structural:true});
  return;
 }
 if(act==='highlight-choose-files'){
  const files=await api.chooseHighlightFiles();
  if(files?.length)await startHighlightScan(files);
  return;
 }
 if(act==='highlight-cancel'){
  try{applyHighlightCutStatus(await api.cancelHighlightCut());}
  catch(error){toast(quickErrorMessage(error),true);}
  return;
 }
 if(act==='highlight-restore'){
  try{
   const result=await api.restoreHighlightCut(target.dataset.id||'');
   const current=result?.segment;
   if(current?.id){highlightCutUi.currentId=current.id;highlightCutUi.playheadSec=current.inSec;}
   applyHighlightCutStatus(result,{forceRender:true});
   toast('已恢复到分镜，可以继续微调');
  }catch(error){toast(quickErrorMessage(error),true);}
  return;
 }
 if(act==='highlight-choose-output'){
  try{
   const result=await api.chooseHighlightOutput();
   if(result?.canceled)return;
   applyHighlightCutStatus(result,{forceRender:true});
  }catch(error){toast(`输出目录不可用：${quickErrorMessage(error)}`,true);}
  return;
 }
 if(act==='highlight-export'){
  if(['scanning','exporting','canceling'].includes(status.phase))return toast('当前任务还没有结束',true);
  const selected=(status.segments||[]).filter(item=>item.selected!==false);
  if(!selected.length)return toast('请至少勾选一段高光',true);
  if(!status.outputDirectory)return toast('请先选择输出目录',true);
  const enhance=normalizedHighlightEnhance();
  if(highlightEnhanceNeedsRife(enhance)&&highlightCutUi.rifeStatus?.installed!==true){
   highlightCutUi.rightTab='enhance';
   render();
   requestAnimationFrame(()=>{
    const button=document.querySelector('[data-highlight-rife-download-button]');
    button?.focus();
    button?.scrollIntoView?.({block:'nearest',behavior:QingchangMotion.reduced()?'auto':'smooth'});
   });
   return toast('请先完成补帧组件下载，或切回「原片快出」',true);
  }
  highlightCutStatus={...status,phase:'exporting',error:'',progress:{stage:'export',percent:72,message:'正在准备导出',fileIndex:0,totalFiles:selected.length}};
  render();
  try{
   applyHighlightCutStatus(await api.exportHighlightCut({
    enhance,
    mode:highlightCutUi.exportMode==='slices'?'slices':'merged',
    rate:highlightCutUi.exportRate,
    includeSrt:highlightCutUi.exportMode==='srt',
    segments:selected
   }));
   toast('高光导出完成');
  }catch(error){toast(`高光没有导出完成：${quickErrorMessage(error)}`,true);try{applyHighlightCutStatus(await api.highlightCutStatus(),{forceRender:true});}catch(_){render();}}
  return;
 }
 if(act==='highlight-open-output'){
  try{await api.openHighlightOutput();}
  catch(error){toast(quickErrorMessage(error),true);}
 }
}
function patchActiveRecordingStatus(status){
 const root=$('.recording-page');
 if(!root||root.dataset.recordingPhase!==status.phase)return false;
 if(status.phase==='recording'){
  const clock=$('[data-recording-clock]',root);
  if(!clock)return false;
  clock.textContent=QingchangRecordingModel.formatDuration(status.elapsedMs||0);
  return true;
 }
 if(status.phase==='saving'){
  const progress=$('.recording-save-progress progress',root);
  const label=progress?.parentElement?.querySelector('span');
  if(!progress||!label)return false;
  const percent=Math.max(0,Math.min(100,Math.round(Number(status.saveProgress?.percent)||0)));
  progress.value=percent;
  label.textContent=`${percent}%`;
  const detail=$('.recording-console-state p',root);
  if(detail)detail.textContent=String(status.message||'完成后会出现在最近录像中。');
  return true;
 }
 return false;
}
function applyRecordingStatus(value){
 const status=value?.status||value;
 if(!status||typeof status!=='object')return recordingStatus;
 const previousStatus=recordingStatus;
 const previousPhase=previousStatus?.phase||'idle';
 if(status.phase)recordingStatus=status;
 if(status.settings){state.settings.recording=QingchangRecordingModel.normalizeSettings(status.settings);}
 if(Array.isArray(status.recordings)){
  state.recordings=status.recordings.map(({url,missing,...record})=>QingchangRecordingModel.normalizeRecording(record)).filter(Boolean);
 }
 if(page==='recording'&&recordingSubpage==='recordings'&&!appBackgroundMode){
  const patched=QingchangRecordingModel.shouldPatchRecordingStatus(previousStatus,recordingStatus)&&patchActiveRecordingStatus(recordingStatus);
  if(!patched)render();
 }
 else if(page==='settings'&&QingchangSettingsPage.getTab()==='privacy'&&previousPhase!==recordingStatus.phase)render();
 return recordingStatus;
}
function douyinCaptureForSession(session){
 const status=douyinCaptureStatus&&String(douyinCaptureStatus.sessionId||'')===String(session?.id||'')?douyinCaptureStatus:null;
 return status||{state:'off',active:false,messageCounts:{chat:0,viewers:0}};
}
function douyinCaptureText(session){
 return window.QingchangDouyinLiveModel.statusLabel(douyinCaptureForSession(session),state?.settings?.streamReview||{});
}
function applyDouyinCaptureStatus(value){
 if(!value||typeof value!=='object')return;
 douyinCaptureStatus=value;
 const node=document.querySelector('[data-douyin-capture-status]');
 if(node&&page==='settings'){
  node.textContent=douyinCaptureText(state.stream);
  node.classList.toggle('is-warn',value.state==='reconnecting');
 }
 if(page==='highlights'||page==='streamer-home')render();
}
async function startDouyinCaptureForSession(session){
 const settings=window.QingchangDouyinLiveModel.normalizeSettings(state?.settings?.streamReview||{});
 if(!session||settings.captureEnabled!==true||!settings.roomId){douyinCaptureStatus={state:'off',active:false,sessionId:session?.id||'',messageCounts:{chat:0,viewers:0}};return false;}
 try{douyinCaptureStatus=await api.douyinCaptureStart({sessionId:session.id});return true;}
 catch(error){douyinCaptureStatus={state:'off',active:false,sessionId:session.id,lastError:String(error.message||''),messageCounts:{chat:0,viewers:0}};return false;}
}
async function stopDouyinCaptureForSession(){
 if(!douyinCaptureStatus?.active)return null;
 try{return await Promise.race([api.douyinCaptureStop(),new Promise(resolve=>setTimeout(()=>resolve(null),5000))]);}
 catch(error){douyinCaptureStatus={...douyinCaptureStatus,active:false,state:'off',lastError:String(error.message||'')};return null;}
}
function recordingResultError(result){
 if(result?.ok!==false)return '';
 return String(result.error||result.status?.message||result.status?.warning?.message||'录制操作未完成').replace(/^Error invoking remote method '[^']+': (?:Error: )?/,'');
}
async function recordingAction(act,target){
 if(act==='recording-subpage'){
  const next=target.dataset.subpage==='highlight'?'highlight':'recordings';
  if(recordingSubpage===next&&page==='recording')return;
  recordingSubpage=next;
  recordingViewerId='';
  renderWithMotion('.q-content',{axis:'x',direction:next==='highlight'?1:-1,distance:10});
  return;
 }
 if(act==='recording-highlight'){
  const records=[...(recordingStatus?.recordings||state.recordings||[]),...(recordingStatus?.lastSaved?[recordingStatus.lastSaved]:[])];
  const record=records.find(item=>item.id===target.dataset.id);
  if(!record)return toast('录像记录不存在',true);
  if(record.missing)return toast('录像文件已被移动或删除',true);
  return startHighlightRecording(record.id);
 }
 if(recordingBusy&&!['recording-close-viewer'].includes(act))return toast('录制操作正在处理中，请稍候',true);
 if(act==='recording-toggle-settings'){
  if(!QingchangRecordingModel.canStart(recordingStatus?.phase))return toast('录制或保存过程中会自动收起设置，结束后再调整',true);
  recordingSettingsOpen=target.getAttribute('aria-expanded')!=='true';
  render();
  return;
 }
 if(act==='recording-toggle-more-quality'){
  if(!QingchangRecordingModel.canStart(recordingStatus?.phase))return toast('录制或保存过程中不能修改画质',true);
  recordingMoreQualityOpen=!document.querySelector('[data-recording-more-quality]')?.classList.contains('is-open');
  render();
  return;
 }
 if(act==='recording-remap'){
  if(!QingchangRecordingModel.canStart(recordingStatus?.phase))return toast('录制或保存过程中不能修改快捷键',true);
  return startShortcutBinding('recordToggle');
 }
 if(act==='recording-close-viewer'){closeRecordingViewer();return;}
 if(act==='recording-play'){
  const id=target.dataset.id||'';
  const record=(recordingStatus?.recordings||state.recordings||[]).find(item=>item.id===id);
  if(!record)return toast('录像记录不存在',true);
  if(record.missing)return toast('录像文件已被移动或删除',true);
  recordingViewerId=id;recordingViewerError='';render();
  setTimeout(()=>document.querySelector('.recording-viewer')?.focus({preventScroll:true}),20);
  return;
 }
 if(act==='recording-open-folder'){
  try{await api.openRecordingFolder();render();}catch(error){toast(error.message,true);}
  return;
 }
 if(act==='recording-remove'){
  const id=target.dataset.id||'';
  const record=(recordingStatus?.recordings||state.recordings||[]).find(item=>item.id===id);
  if(!record)return toast('录像记录不存在',true);
  if(['starting','recording','saving'].includes(recordingStatus?.phase))return toast('正在录制或保存，结束后才能删除录像',true);
  const missing=record.missing===true;
  const confirmed=await privacyDialog({
   title:missing?'从列表移除录像？':'把录像移到回收站？',
   lead:missing?'文件已不在保存目录，只会从轻场的最近录像列表移除记录。':'视频会移到 Windows 回收站，仍可从回收站恢复。',
   points:[`文件名：${record.fileName||'录像'}`,`录制时间：${QingchangRecordingPage.dateTime(record.createdAt)}`],
   confirmLabel:missing?'从列表移除':'移到回收站',
   cancelLabel:'取消',
   danger:!missing
  });
  if(!confirmed)return;
  recordingBusy=true;render();
  try{
   const result=await api.removeRecording(id);
   applyRecordingStatus(result?.status||result);
   toast(missing?'录像记录已从列表移除':'录像已移到 Windows 回收站');
  }catch(error){
   toast(`录像未删除：${quickErrorMessage(error)}`,true);
  }finally{recordingBusy=false;if(page==='recording')render();}
  return;
 }
 if(['recording-start','recording-confirm-audio-start','recording-confirm-disk-start'].includes(act)){
  recordingSettingsOpen=false;
  recordingMoreQualityOpen=null;
 }
 recordingBusy=true;
 try{
  if(act==='recording-refresh-window'){
   await api.refreshRecordingWindow();
   applyRecordingStatus(await api.recordingStatus());
   toast('已重新检测游戏窗口');
  }else if(act==='recording-choose-folder'){
   const result=await api.chooseRecordingFolder();
   if(!result?.canceled){
    applyRecordingStatus(result.status);
    await refreshStorageStatus();
    toast(result.message||'以后保存的文件会放到新位置，旧文件还在原处');
   }
  }else if(act==='recording-start'){
   const result=await api.startRecording();
   applyRecordingStatus(result);
   const error=recordingResultError(result);
   if(error&&!['audio-confirm-required','disk-low'].includes(result?.code))toast(error,true);
  }else if(act==='recording-stop'){
   const result=await api.stopRecording();
   applyRecordingStatus(result);
   const error=recordingResultError(result);
   if(error)toast(error,true);
  }else if(act==='recording-confirm-audio-start'){
   applyRecordingStatus(await api.acknowledgeRecordingAudio());
   const result=await api.startRecording();
   applyRecordingStatus(result);
   const error=recordingResultError(result);
   if(error&&result?.code!=='disk-low')toast(error,true);
  }else if(act==='recording-cancel-audio'){
   if(recordingStatus)recordingStatus={...recordingStatus,needsAudioConfirm:false};
   render();
  }else if(act==='recording-confirm-disk-start'){
   const result=await api.startRecording({confirmLowDisk:true});
   applyRecordingStatus(result);
   const error=recordingResultError(result);
   if(error)toast(error,true);
  }else if(act==='recording-cancel-disk'){
   applyRecordingStatus(await api.cancelRecordingDiskConfirm());
  }else if(act==='recording-recover'){
   const result=await api.recoverRecording(target.dataset.id||'');
   applyRecordingStatus(result?.status||result);
   if(result?.ok)toast('这段录像的声音已恢复');
   else toast('声音还没有恢复，请稍后再点一次「恢复声音」',true);
  }
 }catch(error){toast(error.message,true);}
 finally{recordingBusy=false;if(page==='recording')render();}
}
function closeRecordingViewer(){recordingViewerId='';recordingViewerError='';render();}
function rentalLeaseById(leaseId){return (state.rentalLeases||[]).find(x=>x.id===leaseId)||null;}
function rentalPlatformText(lease){return QingchangRentalModel.areaLabel(lease)||'未填登录大区';}
async function rentalGuard(lease,{ignoreOrderId='',askExpired=true}={}){
 if(!lease)return {ok:false,message:'租号资料不存在，请重新选择账号'};
 const status=QingchangRentalModel.status(state,lease);
 if(status.key==='missing')return {ok:false,message:'租号资料已删除，请重新选择账号'};
 if(['returned','archived'].includes(status.key))return {ok:false,message:`该账号${status.label}，不能直接用于订单`};
 if(status.key==='in-use'&&status.order?.id!==ignoreOrderId)return {ok:false,message:`该账号正在订单「${status.order.name||'未命名订单'}」中使用`,order:status.order};
 const conflict=QingchangRentalModel.conflictFor(state,lease,{ignoreOrderId});
 if(conflict)return {ok:false,message:`该账号正在订单「${conflict.order.name||'未命名订单'}」中使用`,order:conflict.order};
 if(QingchangRentalModel.isExpired(lease)){
  if(askExpired&&!await window.QingchangDialogs.confirm({
   title:'这个租号已经到期',
   message:`「${QingchangRentalModel.displayName(lease)}」的到期时间是 ${lease.expiresAt}。你仍可以把它用于订单，轻场不会自动续租。`,
   confirmLabel:'仍然使用',
   cancelLabel:'取消',
   danger:true
  }))return {ok:false,message:'已取消：账号已到期'};
 }
 return {ok:true};
}
function rentalStatusOptions(selected){
 const value=String(selected||'');
 const legacy=value&&!QingchangRentalModel.PLATFORMS.includes(value)?`<option value="${esc(value)}" selected>${esc(value)}（历史值）</option>`:'';
 return `${legacy}${QingchangRentalModel.PLATFORMS.map(platform=>`<option ${value===platform?'selected':''}>${esc(platform)}</option>`).join('')}`;
}
function openRentalEditor(lease=null){
 const editing=!!lease;
 accountModal={kind:'rental-edit',id:lease?.id||null};
 const quick=state.settings.quick||{};
 const field=(key,label,value='',type='text',extra='')=>`<div class="field"><label for="m-rental-${key}">${label}</label><input id="m-rental-${key}" type="${type}" ${type==='number'?'min="0" step="any"':''} value="${esc(value??'')}" ${extra}></div>`;
  const suitMode=lease?.suitBillingMode||quick.defaultSuitBillingMode||'suit';
  const preservedRegion=QingchangRentalModel.logicalRegion(lease?.platform||'',lease?.region||'');
  const priceField=(prefix,label)=>{const preset=rentalPricePreset(lease,prefix,quick);const visible=prefix==='ammo'||(suitMode==='split'?['helmet','armor'].includes(prefix):prefix==='suit');return `<div class="qc-collapse rental-default-price-row${visible?' is-open':''}" data-rental-default-price="${prefix}" aria-hidden="${!visible}"><div><div class="field"><label for="m-rental-${prefix}-price">${label}</label><div class="settings-price-control rental-price-control"><input id="m-rental-${prefix}-price" type="number" min="0" step="any" value="${esc(preset.price??'')}" placeholder="留空表示未设置"><select id="m-rental-${prefix}-price-unit" aria-label="${label}单位"><option value="" ${!preset.unit?'selected':''}>选单位</option><option value="cny" ${preset.unit==='cny'?'selected':''}>元</option><option value="game" ${preset.unit==='game'?'selected':''}>哈夫币</option></select></div></div></div></div>`;};
 const ratio=QingchangRentalModel.ratioCoinsToWan(rentalRatioPreset(lease,quick));
 const settlementMode=lease?.settlementMode||quick.defaultRentalSettlementMode||'per-order';
 const balanceField=(key,label,value)=>`<div class="field"><label for="m-rental-${key}">${label}</label><input id="m-rental-${key}" data-coin-format inputmode="decimal" value="${esc(value??'')}" placeholder="例如 1亿 或 100,000,000" autocomplete="off"><small class="coin-input-help" data-coin-help>${esc(coinInputHelpText(value??''))}</small></div>`;
 const body=`<div class="form-grid rental-form-grid">
  <div class="field"><label for="m-rental-remark">备注</label><input id="m-rental-remark" value="${esc(lease?.remark||'')}" autocomplete="off"></div>
  <div class="field"><label for="m-rental-login">登录账号（必填）</label><input id="m-rental-login" value="${esc(lease?.loginAccount||'')}" autocomplete="off"></div>
   <div class="field"><label for="m-rental-password">密码</label><input id="m-rental-password" type="password" value="" placeholder="${editing?'留空表示不修改':'可稍后补'}" autocomplete="new-password"></div>
  <div class="field"><label for="m-rental-platform">登录大区</label><select id="m-rental-platform">${rentalStatusOptions(lease?.platform||'')}</select></div>
   <input id="m-rental-region" type="hidden" value="${esc(preservedRegion)}">
  <div class="field"><label for="m-rental-source">租号来源</label><input id="m-rental-source" value="${esc(lease?.source||'')}" placeholder="例如：某租号平台 / 号主" autocomplete="off"></div>
  <div class="field"><label for="m-rental-rented">租用时间</label><input id="m-rental-rented" type="date" value="${esc(lease?.rentedAt||'')}"></div>
  <div class="field"><label for="m-rental-expires">到期时间</label><input id="m-rental-expires" type="date" value="${esc(lease?.expiresAt||'')}"></div>
  <div class="field full"><label for="m-rental-note">补充说明</label><textarea id="m-rental-note">${esc(lease?.note||'')}</textarea></div>
</div>
 <p class="workflow-note rental-form-note">密码可稍后补；到期时间不会自动退号，也不会改账。</p><section class="rental-opening-balance"><div><b>起租余额</b><small>可选。填一次后，快速记账会自动沿用最新剩余。</small></div><div class="form-grid">${balanceField('initial-haufcoin','起租初始哈夫币',qingchangDomain.formatCoinInput(lease?.initialHaufcoin))}${balanceField('initial-total-asset','初始总资产',qingchangDomain.formatCoinInput(lease?.initialTotalAsset))}</div></section><details class="order-create-options" open><summary>默认计费</summary><div class="form-grid"><div class="field"><label for="m-rental-suit-mode">头甲默认算法</label><select id="m-rental-suit-mode"><option value="suit" ${suitMode!=='split'?'selected':''}>按六套计费</option><option value="split" ${suitMode==='split'?'selected':''}>六头、六甲分开计费</option></select></div>${field('ratio','1 元兑换多少万哈夫币',ratio,'number')}${priceField('suit','六套单价')}${priceField('helmet','六头单价')}${priceField('armor','六甲单价')}${priceField('ammo','AWM 子弹单价')}<div class="field"><label for="m-rental-settlement-mode">本次租用结算方式</label><select id="m-rental-settlement-mode"><option value="per-order" ${settlementMode!=='whole'?'selected':''}>按单结</option><option value="whole" ${settlementMode==='whole'?'selected':''}>还号统一结</option></select></div></div><p class="workflow-note">这里只是以后记账的默认参考价，不会改动之前的旧账。</p></details><label class="rental-save-check"><input type="checkbox" id="m-rental-new-round"> 如果登录大区和登录账号已存在，登记为新一轮租用</label>`;
 modal(editing?'编辑租号资料':'添加租号账号',body,'保存');
  queueMicrotask(syncRentalDefaultPriceRows);
}
function openRentalImportPaste(){
 accountModal={kind:'rental-import-paste'};
 const body=`<div class="field full"><label for="m-rental-import-text">粘贴账号文本</label><textarea id="m-rental-import-text" rows="9" placeholder="一行一个账号，字段用 Tab 分隔；也可以粘贴带“账号：”“密码：”标签的内容"></textarea><small>只在确认预览后写入本机加密数据库；不读取微信，也不把原文写入日志或临时文件。</small></div><div class="rental-import-source"><label class="btn sm">选择 CSV / TXT 文件<input id="m-rental-import-file" type="file" accept=".csv,.txt,text/csv,text/plain" hidden></label><span class="rental-import-file">导入前会先显示可编辑预览</span></div><pre class="rental-sample">登录账号	密码	平台	区服	来源	备注	到期时间	比例(万/元)
demo-a	pass-a	QQ区	华东	租号平台	主力号	2026-11-10	40
demo-b	pass-b	微信区		号主阿哲		2026-11-20	45

账号：demo-c
密码：pass-c
平台：QQ区
区服：华东</pre><p class="rental-import-note">自由文本没有认准时会停在预览，不会猜密码。密码默认隐藏，可在预览中逐行查看。</p>`;
 modal('批量导入租号',body,'解析并预览');
}
function rentalImportPreviewHtml(){
 const rows=pendingRentalImport?.rows||[];
 const missingLogin=rows.filter(x=>x.missingLogin).length,missingPassword=rows.filter(x=>x.missingPassword).length,duplicates=rows.filter(x=>x.duplicate||x.inBatchDuplicate!=null).length;
 const issues=pendingRentalImport?.issues||[];
 return `<div class="rental-import-summary"><span class="pill blue">识别 ${rows.length} 行</span><span class="pill ${missingLogin?'red':'green'}">缺少登录账号 ${missingLogin}</span><span class="pill ${missingPassword?'orange':'green'}">缺少密码 ${missingPassword}</span><span class="pill ${duplicates?'orange':'green'}">重复 ${duplicates}</span><span class="metric-note">${esc(pendingRentalImport?.fileName||'')}</span></div>${issues.length?`<div class="rental-import-issues"><b>有 ${issues.length} 处需要核对</b><ul>${issues.slice(0,8).map(issue=>`<li>第 ${issue.line||'—'} 行：${esc(issue.message)}</li>`).join('')}</ul>${issues.length>8?'<small>其余问题请在预览中直接修改。</small>':''}</div>`:''}<div class="rental-import-preview">${rows.map((row,index)=>{
  const current=row.duplicate?QingchangRentalModel.currentRental(state,row):null;
  return `<article class="rental-import-row ${row.missingLogin?'has-error':''}" data-import-row="${index}"><div class="rental-import-row-head"><b>第 ${index+1} 行</b><span class="metric-note">源第 ${row.sourceLine||'—'} 行</span>${row.missingLogin?'<span class="pill red">缺少登录账号</span>':''}${row.missingPassword?'<span class="pill orange">还差密码</span>':''}${row.duplicate?`<span class="pill orange">重复：${esc(QingchangRentalModel.displayName(row.duplicate))}</span>`:row.inBatchDuplicate!=null?`<span class="pill orange">与本批第 ${row.inBatchDuplicate+1} 行重复</span>`:''}<span class="rental-row-spacer"></span><label><input type="checkbox" data-import-include="${index}" ${row.skip?'':'checked'}> 导入</label>${row.duplicate?`<select data-import-resolution="${index}" aria-label="重复账号处理方式"><option value="skip" ${row.resolution==='skip'||!row.resolution?'selected':''}>跳过（默认）</option><option value="update" ${row.resolution==='update'?'selected':''} ${current?'':'disabled title="没有可更新的当前租用资料"'}>更新当前租用资料</option><option value="new" ${row.resolution==='new'?'selected':''}>登记为新一轮租用</option></select>`:''}</div><div class="rental-import-fields">${[
   ['remark','备注名','text'],['login','登录账号','text']
   ].map(([key,label,type])=>`<div class="field"><label>${label}</label><input type="${type}" data-import-field="${key}" data-import-index="${index}" value="${esc(key==='login'?row.loginAccount:row.remark)}" autocomplete="off"></div>`).join('')}<div class="field"><label>密码</label><div class="rental-import-password"><input id="import-password-${index}" type="password" data-import-field="password" data-import-index="${index}" value="${esc(row.password||'')}" autocomplete="off"><button class="btn sm" data-act="rental-import-reveal" data-target="import-password-${index}" aria-label="显示或隐藏第 ${index+1} 行密码">显示</button></div></div><div class="field"><label>平台</label><select data-import-field="platform" data-import-index="${index}">${rentalStatusOptions(row.platform||'')}</select></div>${[
   ['region','区服','text'],['source','租号来源','text'],['expires','到期时间','date'],['ratio','比例（万/元）','number'],['suitPrice','六套单价','number'],['ammoPrice','子弹单价','number']
  ].map(([key,label,type])=>`<div class="field"><label>${label}</label><input type="${type}" ${type==='number'?'min="0" step="any"':''} data-import-field="${key}" data-import-index="${index}" value="${esc(key==='expires'?QingchangRentalModel.normalizeDate(row.expiresAt):key==='ratio'?row.ratio:key==='suitPrice'?row.suitPrice:key==='ammoPrice'?row.ammoPrice:key==='source'?row.source:row.region)}" autocomplete="off"></div>`).join('')}</div>${row.duplicate?'<p class="rental-import-note">更新只改备注、来源、租期和默认单价，不覆盖旧密码、旧使用记录或旧订单金额。</p>':''}</article>`;
 }).join('')}</div><p class="rental-import-note">密码默认隐藏；确认导入后才会保存。缺少登录账号的行必须补齐或取消勾选。</p>`;
}
async function readRentalImportFile(file){
 const buffer=await file.arrayBuffer();
 const utf8=new TextDecoder('utf-8').decode(buffer);
 if(!utf8.includes('\uFFFD'))return utf8;
 try{return new TextDecoder('gbk').decode(buffer);}catch(_){return utf8;}
}
function startRentalImportPreview(text,fileName){
 const parsed=QingchangRentalModel.parseImport(text);
 if(!parsed.rows.length){toast(parsed.issues[0]?.message||'没有识别到可用账号',true);return;}
 const analyzed=QingchangRentalModel.analyzeImport(state,parsed.rows);
 pendingRentalImport={fileName,issues:parsed.issues||[],rows:analyzed.map(row=>({...row,resolution:row.duplicate?'skip':'',skip:false}))};
 accountModal={kind:'rental-import',wide:true};
 modal('批量导入预览',rentalImportPreviewHtml(),'确认导入');
}
function readRentalImportRows(){
 const rows=(pendingRentalImport?.rows||[]).map((row,index)=>{
  const value=key=>document.querySelector(`[data-import-field="${key}"][data-import-index="${index}"]`)?.value??row[key]??'';
  const include=document.querySelector(`[data-import-include="${index}"]`)?.checked!==false;
  const resolution=document.querySelector(`[data-import-resolution="${index}"]`)?.value||'skip';
  return {...row,remark:value('remark'),loginAccount:value('login'),password:value('password'),platform:value('platform'),region:value('region'),source:value('source'),expiresAt:value('expires'),ratio:value('ratio'),suitPrice:value('suitPrice'),ammoPrice:value('ammoPrice'),skip:!include,resolution,missingLogin:!String(value('login')||'').trim(),missingPassword:!String(value('password')||'')};
 });
 const bad=rows.find(row=>!row.skip&&row.missingLogin);
 if(bad)throw Error(`第 ${rows.indexOf(bad)+1} 行缺少登录账号；请补齐或取消勾选`);
 return rows;
}
async function openRentalForOrder(lease){
 if(!lease)return;
 const guard=await rentalGuard(lease,{askExpired:false});
 if(!guard.ok)return toast(guard.message,true);
 const orders=(state.orders||[]).filter(order=>['未开始','进行中','已暂停'].includes(order.status));
 const defaultSplitCount=qingchangDomain.normalizeSplitCount(state.settings.quick?.defaultSplitCount);
 accountModal={kind:'rental-order',id:lease.id,splitCount:defaultSplitCount};
 const itemField=(key,label,value='')=>`<div class="field"><label for="m-rental-${key}">${label}</label><input id="m-rental-${key}" type="number" min="0" step="any" value="${esc(value??'')}"></div>`;
 const unitField=prefix=>`<div class="field" data-rental-price-unit><label for="m-rental-${prefix}-unit">单价单位</label><select id="m-rental-${prefix}-unit"><option value="">请选择</option><option value="game">哈夫币（按比例折算）</option><option value="cny">人民币（直接计算）</option></select></div>`;
 const prices=Object.fromEntries(['suit','helmet','armor','ammo'].map(prefix=>[prefix,rentalPricePreset(lease,prefix)]));
   const defaultCommission=qingchangDomain.normalizeCommissionRate(state.settings.quick?.defaultCommissionRate)??0;
   const body=`<div class="notice">账号：<strong>${esc(QingchangRentalModel.displayName(lease))}</strong> · ${esc(rentalPlatformText(lease))} · 登录账号 ${esc(QingchangRentalModel.maskAccount(lease.loginAccount))}<br>本次仍要核对开始余额或开始总资产；比例、单价和单位会按“租号专属值 → 设置页默认值”带入。比例只填万位：450000 币/元应填 45。</div><div class="form-grid" style="margin-top:14px"><div class="field"><label for="m-rental-order-mode">使用方式</label><select id="m-rental-order-mode"><option value="new">新建订单</option><option value="existing" ${orders.length?'':'disabled'}>加入现有订单</option></select></div><div class="field" data-rental-new-only><label for="m-rental-order-name">订单名称</label><input id="m-rental-order-name" placeholder="例如：体验单-98保688w" autocomplete="off"></div><div class="field" data-rental-new-only><label for="m-rental-order-commission">俱乐部抽成（%）</label><input id="m-rental-order-commission" type="number" min="0" max="100" step="0.1" value="${esc(defaultCommission)}"><small data-rental-commission-help>0 表示私单；收入和抽成可在接单跟踪里继续填。</small></div><div class="field"><label for="m-rental-order-basis">本单计费依据</label><select id="m-rental-order-basis"><option value="">请选择计费依据</option><option value="asset">总资产差额估算（不拆分物品）</option><option value="cash-items">纯币差额＋另收费项目</option></select><small>加入旧订单时沿用该订单的计费依据；旧版订单保持原值。</small></div></div><div class="form-grid" style="margin-top:13px"><div class="field" data-rental-start="asset"><label for="m-rental-order-start-total">开始总资产</label><input id="m-rental-order-start-total" data-coin-format placeholder="例如 1亿 或 8000万" autocomplete="off"><small class="coin-input-help" data-coin-help>可以直接粘贴游戏里看到的数字</small></div><div class="field" data-rental-start="cash-items legacy"><label for="m-rental-order-start">开始现金余额</label><input id="m-rental-order-start" data-coin-format placeholder="例如 1亿 或 8000万" autocomplete="off"><small class="coin-input-help" data-coin-help>可以直接粘贴游戏里看到的数字</small></div><div class="field"><label for="m-rental-order-ratio">租号比例 · 1 元兑换（万哈夫币）</label><input id="m-rental-order-ratio" type="number" min="0" step="any" value="${esc(QingchangRentalModel.ratioCoinsToWan(rentalRatioPreset(lease)))}"></div><div class="field"><label for="m-rental-suit-mode">头甲怎么算</label><select id="m-rental-suit-mode"><option value="suit">按六套计费</option><option value="split">六头、六甲分开计费</option></select></div></div><details class="order-create-options" data-rental-items="cash-items legacy"><summary>另收费项目（按需填写）</summary>${[['suit','六套'],['helmet','六头'],['armor','六甲'],['ammo','AWM 子弹']].map(([prefix,label])=>`<div class="order-create-optional" data-rental-head-item="${prefix}"><label><input type="checkbox" id="m-rental-${prefix}-used"> 本单${label}需要另收</label><div data-rental-item="${prefix}" hidden><div class="form-grid">${itemField(prefix+'-start','开始数量')}${itemField(prefix+'-end','结束数量')}${itemField(prefix+'-price','单价',prices[prefix].price)}${unitField(prefix)}</div></div></div>`).join('')}<p class="workflow-note">按套只算六套；分开算只算六头和六甲。另收费项目只按双方约定计算，不从纯币余额重复扣；旧账原有关系仍保留。</p><p class="workflow-note" data-rental-legacy-note hidden>旧版计费按人民币单价计算；旧记录仍保持原套价算法。</p></details><div data-rental-order-existing hidden style="margin-top:13px"><div class="field"><label for="m-rental-order-existing">加入哪一笔订单</label><select id="m-rental-order-existing"><option value="">请选择订单</option>${orders.map(order=>{const current=QingchangWorkflowProgress.currentSegment(order);return `<option value="${esc(order.id)}">${esc(order.name||'未命名订单')} · ${esc(order.status)}${current?` · 当前账号 ${esc(current.accountName||'未填写备注')}`:''}</option>`;}).join('')}</select></div><p class="rental-import-note" data-rental-existing-note>已有当前账号的订单会先进入换号流程，不会静默替换。</p></div><p class="workflow-note">保存后会立即开始使用这个账号；未使用的其他租号不会产生消耗记录。</p>`;
  modal('用这个租号开始订单',body,'保存并使用');
  $('#m-rental-order-commission')?.closest('.field')?.insertAdjacentHTML('afterend',`<div class="field" data-rental-new-only><label>收入归属</label><div class="qc-segment order-rental-split" role="radiogroup" aria-label="收入归属"><label class="qc-segment-option${defaultSplitCount===1?' is-selected':''}"><input type="radio" name="rental-order-split" value="1" ${defaultSplitCount===1?'checked':''}><span>1人独享</span></label><label class="qc-segment-option${defaultSplitCount===2?' is-selected':''}"><input type="radio" name="rental-order-split" value="2" ${defaultSplitCount===2?'checked':''}><span>2人平分</span></label></div><small>只影响本人收入，不改变订单总收入。</small></div>`);
  $('#m-rental-suit-mode').value=lease.suitBillingMode==='split'?'split':'suit';
  for(const prefix of ['suit','helmet','armor','ammo']){const node=$('#m-rental-'+prefix+'-unit');if(node)node.value=prices[prefix].unit;}
 syncRentalOrderControls();
}
function syncRentalOrderControls(){
 if(accountModal?.kind!=='rental-order')return;
 const mode=$('#m-rental-order-mode')?.value||'new',existing=mode==='existing';
 const target=existing?state.orders.find(x=>x.id===$('#m-rental-order-existing')?.value):null;
 let basis=existing?(target?(!Object.hasOwn(target,'billingBasis')?'legacy':target.billingBasis):''):($('#m-rental-order-basis')?.value||'');
 if(existing){const select=$('#m-rental-order-basis');if(select){select.value=['asset','cash-items'].includes(basis)?basis:'';select.disabled=true;}}
  for(const newOnly of document.querySelectorAll('[data-rental-new-only]')||[])newOnly.hidden=existing;
 const existingBlock=document.querySelector('[data-rental-order-existing]');if(existingBlock)existingBlock.hidden=!existing;
 document.querySelectorAll('[data-rental-start]').forEach(n=>{n.hidden=!(n.dataset.rentalStart||'').split(/\s+/).includes(basis);});
 document.querySelectorAll('[data-rental-items]').forEach(n=>{n.hidden=!(n.dataset.rentalItems||'').split(/\s+/).includes(basis);});
 document.querySelectorAll('[data-rental-price-unit]').forEach(n=>{n.hidden=basis!=='cash-items';});
 document.querySelectorAll('[data-rental-item-cash]').forEach(n=>{n.hidden=basis!=='cash-items';});
 document.querySelectorAll('[data-rental-legacy-note]').forEach(n=>{n.hidden=basis!=='legacy';});
 const suitMode=$('#m-rental-suit-mode')?.value==='split'?'split':'suit';
 document.querySelectorAll('[data-rental-head-item]').forEach(n=>{
  const prefix=n.dataset.rentalHeadItem;
  n.hidden=prefix==='ammo'?false:suitMode==='split'?prefix==='suit':prefix!=='suit';
 });
}
function openRentalPreview(leaseId,orderId=''){
 const lease=rentalLeaseById(leaseId);if(!lease)return toast('租号资料已不存在',true);
 accountModal={kind:'rental-preview',id:lease.id,scrollY:window.scrollY};
 modal('租号资料 · 账目查看',QingchangRentalPage.leasePreview(state,lease,{fromOrderId:orderId}),'关闭');
}

function rentalSettlementChargeRow(charge={}){
 return `<div class="rental-settlement-charge-row" data-rental-settlement-charge-row>
  <input data-rental-settlement-charge="label" value="${esc(charge.label||'')}" placeholder="另收费项目，例如装备损耗">
  <input data-rental-settlement-charge="amount" type="number" min="0" step="0.01" value="${esc(charge.amount??'')}" placeholder="费用（元）">
  <input data-rental-settlement-charge="note" value="${esc(charge.note||'')}" placeholder="备注（可选）">
  <button type="button" class="btn sm danger" data-act="rental-settlement-remove-charge">删除</button>
 </div>`;
}

function rentalSettlementShotPanel(kind,label,hint,draft){
 const image=String(draft.snapshots?.[kind]||'');
 const result=draft.ocrResults?.[kind]||'';
 const shortcut=quickShotActionLabel(kind);
 return `<section class="rental-settlement-shot ${image?'has-image':''}">
  <div><b>${label}</b><small>${hint}</small></div>
  ${image?`<img src="${esc(image)}" alt="${esc(label)}原图">`:'<div class="rental-settlement-shot-empty">还没添加截图</div>'}
  <div class="rental-settlement-shot-actions"><button type="button" class="btn sm primary" data-act="rental-settlement-capture" data-kind="${kind}">${image?'重新截取':'直接截图'}${shortcut?` · ${esc(shortcut)}`:''}</button><label class="btn sm">${image?'换本地图片':'选择本地图片'}<input type="file" accept="image/png,image/jpeg,image/webp" data-rental-settlement-shot="${kind}" hidden></label>${result?`<small>${esc(result)}</small>`:''}</div>
 </section>`;
}

function rentalSettlementPerOrderEstimate(leaseId){
  let total=0,known=false;
  for(const order of state.orders||[]){
    for(const segment of order.segments||[]){
      if(segment.rentalLeaseId!==leaseId)continue;
      const amount=Number(qingchangDomain.segmentCost(segment,order).total);
      if(Number.isFinite(amount)){total+=amount;known=true;}
    }
  }
  const orderIds=new Set((state.orders||[]).map(order=>order.id));
  for(const entry of state.quickEntries||[]){
    if(entry.orderId&&orderIds.has(entry.orderId))continue;
    const ids=[entry.rentalLeaseId,...(entry.segments||[]).map(segment=>segment.rentalLeaseId)].filter(Boolean);
    if(!ids.includes(leaseId))continue;
    const amount=Number(QingchangQuickLedger.entryEstimate(entry));
    if(Number.isFinite(amount)){total+=amount;known=true;}
  }
  return known?total:null;
}

function rentalSettlementLiveState(draft={}){
  const estimate=QingchangAccountingLedger.settlementEstimate(draft);
  const perOrder=rentalSettlementPerOrderEstimate(draft.leaseId);
  const actual=nonNegativeNumber(draft.actualAmount);
  const resolved=actual??estimate.amount;
  const diff=actual!=null&&perOrder!=null?actual-perOrder:null;
  let hint=estimate.complete?'保存后更新这个租期唯一的整期结算。':estimate.issues[0]||'还差结算数据';
  if(actual!=null&&estimate.method!=='actual'&&estimate.complete)hint=`估算 ${money(estimate.amount)} 会一并保留，便于核对。`;
  return {estimate,perOrder,actual,resolved,diff,hint};
}

function rentalSettlementFootMarkup(draft={}){
  const live=rentalSettlementLiveState(draft);
  return `<div class="rental-settlement-foot${live.resolved==null?'':' is-ready'}" data-rental-settlement-live>
    <div class="rental-settlement-live-amounts">
      <span>按单估算 <b data-rental-settlement-base>${live.perOrder==null?'待核对':money(live.perOrder)}</b></span>
      <i aria-hidden="true">→</i>
      <span>本期实结 <strong data-rental-settlement-resolved>${live.resolved==null?'待填':money(live.resolved)}</strong></span>
      ${live.diff==null?'':`<em data-rental-settlement-diff>差额 ${money(live.diff)}</em>`}
    </div>
    <small data-rental-settlement-live-hint>${esc(live.hint)}</small>
    <div class="rental-settlement-foot-actions"><button class="btn" data-act="close-modal">取消</button><button class="btn primary" data-act="modal-submit">${esc(accountModal?.actionLabel||'确认结算')}</button></div>
  </div>`;
}

function updateRentalSettlementPreview(draft){
  const live=rentalSettlementLiveState(draft);
  const root=document.querySelector('[data-rental-settlement-live]');
  if(root){
    const base=root.querySelector('[data-rental-settlement-base]');
    const resolved=root.querySelector('[data-rental-settlement-resolved]');
    let diff=root.querySelector('[data-rental-settlement-diff]');
    const hint=root.querySelector('[data-rental-settlement-live-hint]');
    if(base)base.textContent=live.perOrder==null?'待核对':money(live.perOrder);
    if(resolved)setAnimatedText(resolved,live.resolved==null?'待填':money(live.resolved));
    if(live.diff==null)diff?.remove();
    else{
      if(!diff){
        diff=document.createElement('em');
        diff.dataset.rentalSettlementDiff='';
        root.querySelector('.rental-settlement-live-amounts')?.append(diff);
      }
      diff.textContent=`差额 ${money(live.diff)}`;
    }
    if(hint)hint.textContent=live.hint;
    root.classList.toggle('is-ready',live.resolved!=null);
  }
}

function rentalSettlementForm(draft,lease,options={}){
 const method=draft.method||'actual';
 const ratioWan=QingchangRentalModel.ratioCoinsToWan(draft.ratioCoinPerYuan);
  const billingKey=method==='cash'?'coin':method==='asset'?'asset':method==='actual'?'actual':'none';
 const priceUnit=(prefix,label)=>`<select id="rental-settlement-${prefix}-unit" aria-label="${label}单价单位"><option value="cny" ${draft[prefix+'PriceUnit']!=='game'?'selected':''}>元</option><option value="game" ${draft[prefix+'PriceUnit']==='game'?'selected':''}>哈夫币</option></select>`;
 const item=(prefix,label,unit)=>`<div class="rental-settlement-item" data-rental-settlement-head="${prefix}">
  <label><span>${label}消耗</span><input id="rental-settlement-${prefix}-qty" type="number" min="0" step="1" value="${esc(draft[prefix+'Qty']??0)}" placeholder="没有填 0"><small>${unit}</small></label>
  <label><span>单价</span><input id="rental-settlement-${prefix}-price" type="number" min="0" step="0.01" value="${esc(draft[prefix+'Price']??'')}" placeholder="留空则需填实付"></label>
  <label><span>单位</span>${priceUnit(prefix,label)}</label>
 </div>`;
 const chargeRows=(draft.otherCharges||[]).map(rentalSettlementChargeRow).join('')||rentalSettlementChargeRow();
 const summary=QingchangAccountingLedger.leaseSummary(state,lease.id);
  const extrasOpen=QingchangAccountingLedger.rentalSettlementExtrasOpen(draft,options.extrasOpen);
 return `<div class="rental-settlement-editor" data-rental-settlement="${esc(lease.id)}">
  <div class="rental-settlement-context">
   <div><b>${esc(QingchangRentalModel.displayName(lease))}</b><small>${summary.orderCount} 单 · 确认收入 ${money(summary.income)} · 已有按单号钱 ${money(summary.formalCost)}</small></div>
   <span class="pill ${draft.id?'green':'orange'}">${draft.id?(draft.status==='confirmed'?'已有结算，保存会更正原记录':draft.status==='draft'?'待核对草稿':'新结算'):'新结算'}</span>
  </div>
  <div class="notice">一个租期只有一条整期结算。重复点保存、重开软件或更正金额都会更新同一条记录，不会重复扣号钱。</div>
  <section class="rental-settlement-direct">
   <label for="rental-settlement-actual"><b>知道实际花了多少钱？直接填</b><span>填写后会按商行实付入账；明确零元也请填 0。</span></label>
   <div class="rental-settlement-inline"><span>¥</span><input id="rental-settlement-actual" type="number" min="0" step="0.01" value="${esc(draft.actualAmount??'')}" placeholder="例如 120"></div>
  </section>
  <section class="rental-settlement-block">
   <h3>怎么算这次号钱</h3>
   ${QingchangQuickPage.billingChoiceCards({
     name:'rental-settlement-method',
     label:'整期号钱计费方式',
     className:'rental-settlement-method-choice',
     selected:billingKey,
     values:{coin:'cash',asset:'asset',actual:'actual',none:'none'},
     copy:{coin:['纯币','按哈夫币差额和约定的另收费计算']}
   })}
   <label class="rental-settlement-return"><input id="rental-settlement-mark-returned" type="checkbox" ${draft.markReturned!==false?'checked':''}> 确认结算时同时登记已归还</label>
  </section>
  <div class="form-grid rental-settlement-fields">
   <div class="field"><label for="rental-settlement-ratio">1 元兑换多少万哈夫币</label><input id="rental-settlement-ratio" type="number" min="0" step="any" value="${esc(ratioWan)}" placeholder="例如 50"></div>
  </div>
  <section class="rental-settlement-method-panel" data-rental-settlement-panel="asset" ${method==='asset'?'':'hidden'}>
   <h3>总资产差额</h3><p>只用于总资产模式。不要在这里再重复加头甲或子弹。</p>
    <div class="form-grid"><div class="field"><label for="rental-settlement-start-total">开始总资产</label><input id="rental-settlement-start-total" data-coin-format inputmode="decimal" value="${esc(draft.startTotalText||draft.startTotal||'')}" placeholder="例如 1亿 或 8000万"><small class="coin-input-help" data-coin-help>${esc(coinInputHelpText(draft.startTotalText||draft.startTotal||''))}</small></div><div class="field"><label for="rental-settlement-end-total">结束总资产</label><input id="rental-settlement-end-total" data-coin-format inputmode="decimal" value="${esc(draft.endTotalText||draft.endTotal||'')}" placeholder="例如 1亿 或 8000万"><small class="coin-input-help" data-coin-help>${esc(coinInputHelpText(draft.endTotalText||draft.endTotal||''))}</small></div></div>
  </section>
  <section class="rental-settlement-method-panel" data-rental-settlement-panel="cash" ${method==='cash'?'':'hidden'}>
   <h3>纯币与约定另收费</h3><p>先按哈夫币净消耗折算；没有另收费时，六套、六头、六甲和子弹都填 0。</p>
     <div class="form-grid"><div class="field"><label for="rental-settlement-start-cash">开始哈夫币</label><input id="rental-settlement-start-cash" data-coin-format inputmode="decimal" value="${esc(draft.startCashText||draft.startCashBalance||'')}" placeholder="例如 1亿 或 8000万"><small class="coin-input-help" data-coin-help>${esc(coinInputHelpText(draft.startCashText||draft.startCashBalance||''))}</small></div><div class="field"><label for="rental-settlement-end-cash">结束哈夫币</label><input id="rental-settlement-end-cash" data-coin-format inputmode="decimal" value="${esc(draft.endCashText||draft.endCashBalance||'')}" placeholder="例如 1亿 或 8000万"><small class="coin-input-help" data-coin-help>${esc(coinInputHelpText(draft.endCashText||draft.endCashBalance||''))}</small></div><div class="field"><label for="rental-settlement-billable">或直接填应计费哈夫币</label><input id="rental-settlement-billable" data-coin-format inputmode="decimal" value="${esc(draft.billableCoins??'')}" placeholder="可选，例如 6000万"><small class="coin-input-help" data-coin-help>${esc(coinInputHelpText(draft.billableCoins??''))}</small></div></div>
    <section class="rental-settlement-extra" data-rental-settlement-extras>
      <button type="button" class="rental-settlement-extra-toggle${extrasOpen?' is-open':''}" data-act="rental-settlement-toggle-extras" aria-expanded="${extrasOpen}"><span>商行另收的装备和费用</span><small>${extrasOpen?'收起':'展开'}</small></button>
      <div class="qc-collapse${extrasOpen?' is-open':''}" data-rental-settlement-extras-collapse aria-hidden="${!extrasOpen}"><div>
        <p>只填双方明确约定、且没有包含在实付或纯币差额里的项目。</p>
        <div class="form-grid"><div class="field"><label for="rental-settlement-suit-mode">头甲怎么算</label><select id="rental-settlement-suit-mode"><option value="suit" ${draft.suitBillingMode!=='split'?'selected':''}>按六套算</option><option value="split" ${draft.suitBillingMode==='split'?'selected':''}>六头、六甲分开算</option></select><small>切换后只计当前算法，不会同时得到 11 元。</small></div></div><div class="rental-settlement-items">${item('suit','六套','套')}${item('helmet','六头','顶')}${item('armor','六甲','件')}${item('ammo','AW 子弹','发')}</div><div class="rental-settlement-charges">${chargeRows}</div><button type="button" class="btn sm" data-act="rental-settlement-add-charge">＋ 再加一项</button>
      </div></div>
    </section>
  </section>
  <section class="rental-settlement-block">
   <h3>备注</h3><textarea id="rental-settlement-note" maxlength="500" placeholder="例如：商行一口价 120 元，已核对">${esc(draft.note||'')}</textarea>
  </section>
  <section class="rental-settlement-block">
   <div class="rental-settlement-block-head"><div><h3>截图留证</h3><p>截图只在本机处理；识字失败或没读准时，照常手填下面数字。</p></div></div>
   <div class="rental-settlement-shots">
    ${rentalSettlementShotPanel('startAsset','开始总资产','从总资产页截取',draft)}
    ${rentalSettlementShotPanel('startCash','开始哈夫币','对应租期开始时的哈夫币余额',draft)}
    ${rentalSettlementShotPanel('endAsset','结束总资产','还号前最后一次总资产',draft)}
    ${rentalSettlementShotPanel('endCash','结束哈夫币','还号前最后一次哈夫币余额',draft)}
   </div>
  </section>
  <div class="rental-settlement-draft"><button type="button" class="btn" data-act="rental-settlement-save-draft">先存待核对草稿</button><small>草稿不计号钱，也不会把租号登记成已归还。</small></div>
 </div>`;
}

function syncRentalSettlementControls(){
 if(accountModal?.kind!=='rental-settlement')return;
 const method=document.querySelector('input[name="rental-settlement-method"]:checked')?.value||'actual';
 document.querySelectorAll('[data-rental-settlement-panel]').forEach(node=>{node.hidden=node.dataset.rentalSettlementPanel!==method;});
 const suitMode=$('#rental-settlement-suit-mode')?.value==='split'?'split':'suit';
 document.querySelectorAll('[data-rental-settlement-head]').forEach(node=>{
  const prefix=node.dataset.rentalSettlementHead;
  node.hidden=prefix==='ammo'?false:suitMode==='split'?prefix==='suit':prefix!=='suit';
 });
}

function readRentalSettlementForm(source={}){
 const value=id=>$('#'+id)?.value??'';
 const number=id=>quickNumber(value(id));
 const parseCoins=id=>{
  const parsed=qingchangDomain.parseAmount(value(id));
  if(!parsed.ok)throw Error(parsed.error);
  return parsed.value;
 };
 const actual=number('rental-settlement-actual');
 const selected=document.querySelector('input[name="rental-settlement-method"]:checked')?.value||source.method||'actual';
 const method=['none','asset','cash','actual'].includes(selected)?selected:'actual';
 let ratioCoinPerYuan=source.ratioCoinPerYuan??null;
 const ratioWan=value('rental-settlement-ratio');
 if(String(ratioWan).trim()!==''){
  try{ratioCoinPerYuan=qingchangDomain.ratioFromWan(ratioWan);}catch(error){throw Error(error.message||'兑换比例不正确');}
 }
 const existingSnapshots=source.snapshots||{};
 const snapshots={...existingSnapshots};
 for(const kind of ['startAsset','startCash','endAsset','endCash'])delete snapshots[kind+'Text'];
 return {
  ...source,
  method,
  estimateMethod:method,
  actualAmount:actual,
  ratioCoinPerYuan,
  startTotal:parseCoins('rental-settlement-start-total'),
  endTotal:parseCoins('rental-settlement-end-total'),
  startTotalText:value('rental-settlement-start-total'),
  endTotalText:value('rental-settlement-end-total'),
  startCashBalance:parseCoins('rental-settlement-start-cash'),
  endCashBalance:parseCoins('rental-settlement-end-cash'),
  startCashText:value('rental-settlement-start-cash'),
  endCashText:value('rental-settlement-end-cash'),
  billableCoins:parseCoins('rental-settlement-billable'),
  suitBillingMode:value('rental-settlement-suit-mode')==='split'?'split':'suit',
  suitQty:number('rental-settlement-suit-qty')??0,
  suitPrice:number('rental-settlement-suit-price'),
  suitPriceUnit:value('rental-settlement-suit-unit'),
  helmetQty:number('rental-settlement-helmet-qty')??0,
  helmetPrice:number('rental-settlement-helmet-price'),
  helmetPriceUnit:value('rental-settlement-helmet-unit'),
  armorQty:number('rental-settlement-armor-qty')??0,
  armorPrice:number('rental-settlement-armor-price'),
  armorPriceUnit:value('rental-settlement-armor-unit'),
  ammoQty:number('rental-settlement-ammo-qty')??0,
  ammoPrice:number('rental-settlement-ammo-price'),
  ammoPriceUnit:value('rental-settlement-ammo-unit'),
  note:value('rental-settlement-note'),
  markReturned:$('#rental-settlement-mark-returned')?.checked!==false,
  otherCharges:[...document.querySelectorAll('[data-rental-settlement-charge-row]')].map(row=>({
   label:row.querySelector('[data-rental-settlement-charge="label"]')?.value||'',
   amount:quickNumber(row.querySelector('[data-rental-settlement-charge="amount"]')?.value),
   note:row.querySelector('[data-rental-settlement-charge="note"]')?.value||''
  })).filter(charge=>String(charge.label).trim()||charge.amount!=null),
  snapshots
 };
}

function refreshRentalSettlementModal(){
 if(accountModal?.kind!=='rental-settlement')return;
 const lease=rentalLeaseById(accountModal.leaseId);
 if(!lease){toast('租号资料已不存在',true);closeAccountModal({skipDirty:true});return;}
 const scroll=document.querySelector('.modal-body')?.scrollTop||0;
  const extrasNode=document.querySelector('[data-rental-settlement-extras-collapse]');
  const extrasOpen=extrasNode?extrasNode.classList.contains('is-open'):accountModal.settlementExtrasOpen;
  accountModal.settlementExtrasOpen=extrasOpen;
 accountModal.version=(accountModal.version||0)+1;
 accountModal.body=rentalSettlementForm(accountModal.settlementDraft,lease,{extrasOpen:accountModal.settlementExtrasOpen});
 modal(accountModal.settlementDraft.id?'更正整期结算':'还号统一结',accountModal.body,accountModal.settlementDraft.id?'保存更正':'确认入账');
 queueMicrotask(()=>{const body=document.querySelector('.modal-body');if(body)body.scrollTop=scroll;syncRentalSettlementControls();});
}

function openRentalSettlementEditor(leaseId,settlementId='',options={}){
 const lease=rentalLeaseById(leaseId);
 if(!lease)return toast('租号资料已不存在',true);
 const existing=settlementId
  ?state.rentalSettlements.find(item=>item.id===settlementId)
  :QingchangAccountingLedger.existingSettlement(state,lease);
 if(settlementId&&!existing)return toast('这条整期结算已经不存在',true);
 const usage=QingchangRentalModel.usageRecords(state,lease);
 const first=usage[0]?.segment||{};
 const last=usage.at(-1)?.segment||{};
 const settlement=existing||{};
 const quick=state.settings.quick||{};
 const priceDraft=prefix=>{
  const upper=prefix[0].toUpperCase()+prefix.slice(1);
  return {
   price:firstSettingValue(settlement[prefix+'Price'],lease['default'+upper+'Price'],quick['default'+upper+'Price']),
   unit:firstSettingValue(settlement[prefix+'PriceUnit'],lease['default'+upper+'PriceUnit'],quick['default'+upper+'PriceUnit'])||'cny'
  };
 };
 const estimateMethod=existing?.estimateMethod||existing?.method||(rentalRatioPreset(lease,quick)?'cash':'actual');
 const suppliedActual=nonNegativeNumber(options.actualAmount);
 const existingActual=firstSettingValue(existing?.actualAmount,existing?.method==='actual'?existing?.amount:null);
 const suit=priceDraft('suit'),helmet=priceDraft('helmet'),armor=priceDraft('armor'),ammo=priceDraft('ammo');
 const draft={
  ...settlement,
  id:existing?.id||'',
  status:existing?.status||'',
  leaseId:lease.id,
  cycleId:existing?.cycleId||lease.cycleId||'',
  method:estimateMethod,
  estimateMethod,
  actualAmount:suppliedActual!=null?suppliedActual:existingActual,
  accountingDate:existing?.accountingDate||options.accountingDate||'',
  ratioCoinPerYuan:firstPositiveSetting(existing?.ratioCoinPerYuan,lease.defaultCoinPerYuan,quick.defaultCoinPerYuan),
  startTotal:firstSettingValue(existing?.startTotal,first.startTotal),
  endTotal:firstSettingValue(existing?.endTotal,last.endTotal),
  startCashBalance:firstSettingValue(existing?.startCashBalance,first.startCashBalance,first.startBalance),
  endCashBalance:firstSettingValue(existing?.endCashBalance,last.endCashBalance,last.endBalance),
  itemCashRule:existing?.itemCashRule||'asset-only',
  suitBillingMode:existing?.suitBillingMode||lease.suitBillingMode||state.settings.quick?.defaultSuitBillingMode||'suit',
  suitQty:existing?.suitQty??0,
  suitPrice:suit.price,
  suitPriceUnit:suit.unit,
  helmetQty:existing?.helmetQty??0,
  helmetPrice:helmet.price,
  helmetPriceUnit:helmet.unit,
  armorQty:existing?.armorQty??0,
  armorPrice:armor.price,
  armorPriceUnit:armor.unit,
  ammoQty:existing?.ammoQty??0,
  ammoPrice:ammo.price,
  ammoPriceUnit:ammo.unit,
  otherCharges:structuredClone(existing?.otherCharges||[]),
  note:existing?.note||options.note||'',
  snapshots:{...existing?.snapshots},
  snapshotFiles:{...existing?.snapshotFiles},
  ocrResults:{},
  markReturned:!lease.returnedAt||existing?.status!=='confirmed'
 };
 accountModal={kind:'rental-settlement',id:lease.id,leaseId:lease.id,settlementDraft:draft,wide:true,version:0};
 modal(existing?'更正整期结算':'还号统一结',rentalSettlementForm(draft,lease),existing?'保存更正':'确认入账');
 queueMicrotask(syncRentalSettlementControls);
}

async function captureRentalSettlementShot(kind,options={}){
 if(accountModal?.kind!=='rental-settlement')return;
 if(!['startAsset','startCash','endAsset','endCash'].includes(kind))return;
 if(quickCaptureBusy||commitBusy||modalSaving)return toast('正在处理上一条记录，请稍候',true);
 const leaseId=accountModal.leaseId;
 const requestId=options.requestId||newQuickRequestId();
 quickCaptureBusy=true;
 quickCaptureKind=kind;
 try{
  const before=readRentalSettlementForm(accountModal.settlementDraft);
  accountModal.settlementDraft=before;
  if(!await ensureScreenshotNotice())throw Error('截图说明尚未确认，截图没有保存');
  quickTrace(requestId,'capture-start',{kind,source:options.source||'modal',target:{kind:'rental-settlement',leaseId}});
  const capture=kind.endsWith('Cash')?await api.captureQuickCash(requestId):await api.captureQuickAsset(requestId);
  if(!capture?.dataUrl)throw Error('没有得到游戏截图，请确认游戏窗口已打开');
  let ocr={...capture.ocr};
  if(kind.endsWith('Cash'))ocr=await verifyHaufcoinIcon(capture.dataUrl,ocr);
  const stored=await quickStoredCapture({...capture,dataUrl:capture.dataUrl},kind);
  if(accountModal?.kind!=='rental-settlement'||accountModal.leaseId!==leaseId)return;
  const current=readRentalSettlementForm(accountModal.settlementDraft);
  current.snapshots={...(current.snapshots||{}),[kind]:stored.storageDataUrl||stored.dataUrl||capture.dataUrl};
  current.snapshotFiles={...(current.snapshotFiles||{}),[kind]:stored.files?.image||null};
  current.ocrResults={...(current.ocrResults||{}),[kind]:ocr.ok?`自动读出 ${ocr.valueText||ocr.value}，已核对原图后保存`:(ocr.reason||'没读准，请手填')};
  const field=kind==='startAsset'?'startTotal':kind==='endAsset'?'endTotal':kind==='startCash'?'startCashBalance':'endCashBalance';
  if(current[field]==null&&ocr.ok&&ocr.value!=null){
   current[field]=Number(ocr.value);
   const textField=kind==='startAsset'?'startTotalText':kind==='endAsset'?'endTotalText':kind==='startCash'?'startCashText':'endCashText';
   current[textField]=String(ocr.valueText||ocr.value);
  }
  accountModal.settlementDraft=current;
  refreshRentalSettlementModal();
  quickTrace(requestId,'capture-result',{kind,source:options.source||'modal',hasImage:true,ocrOk:ocr.ok===true});
  toast(ocr.ok?'截图已保存；空着的金额已预填，请对照原图确认。':'截图已保存；这张没读准，金额请手填。',!ocr.ok);
 }catch(error){
  quickTrace(requestId,'error',{kind,source:options.source||'modal',message:quickErrorMessage(error)});
  toast(`截图没有保存：${quickErrorMessage(error)}`,true);
 }finally{
  quickCaptureBusy=false;
  quickCaptureKind='';
 }
}

async function saveRentalSettlementShot(target){
 if(accountModal?.kind!=='rental-settlement')return;
 const kind=target.dataset.rentalSettlementShot||'';
 const file=target.files?.[0];
 if(!file||!['startAsset','startCash','endAsset','endCash'].includes(kind))return;
 const leaseId=accountModal.leaseId;
 try{
  const draft=readRentalSettlementForm(accountModal.settlementDraft);
  accountModal.settlementDraft=draft;
  const dataUrl=await readImage(file);
  let ocr={ok:false,reason:'这张截图没有自动读数，请手填'};
  try{
   const base64=dataUrl.split(',')[1];
   ocr=kind.endsWith('Cash')?await api.ocrCash(base64):await api.ocrTotalAsset(base64);
   if(kind.endsWith('Cash'))ocr=await verifyHaufcoinIcon(dataUrl,ocr);
  }catch(error){ocr={ok:false,reason:error.message||'截图没读准，请手填'};}
  const stored=await quickStoredCapture({dataUrl,width:0,height:0},kind);
  if(accountModal?.kind!=='rental-settlement'||accountModal.leaseId!==leaseId)return;
  const current=readRentalSettlementForm(accountModal.settlementDraft);
  current.snapshots={...(current.snapshots||{}),[kind]:stored.storageDataUrl||stored.dataUrl||dataUrl};
  current.snapshotFiles={...(current.snapshotFiles||{}),[kind]:stored.files?.image||null};
  current.ocrResults={...(current.ocrResults||{}),[kind]:ocr.ok?`自动读出 ${ocr.valueText||ocr.value}，已核对原图后保存`:(ocr.reason||'没读准，请手填')};
  const field=kind==='startAsset'?'startTotal':kind==='endAsset'?'endTotal':kind==='startCash'?'startCashBalance':'endCashBalance';
  if(current[field]==null&&ocr.ok&&ocr.value!=null){
   current[field]=Number(ocr.value);
   const textField=kind==='startAsset'?'startTotalText':kind==='endAsset'?'endTotalText':kind==='startCash'?'startCashText':'endCashText';
   current[textField]=String(ocr.valueText||ocr.value);
  }
  accountModal.settlementDraft=current;
  refreshRentalSettlementModal();
  toast(ocr.ok?'截图已保存；空着的金额已预填，请对照原图确认。':'截图已保存；这张没读准，金额请手填。',!ocr.ok);
 }catch(error){
  toast(`截图没有保存：${quickErrorMessage(error)}`,true);
 }finally{target.value='';}
}

async function saveRentalSettlement(draft,confirmed=true){
 const lease=rentalLeaseById(accountModal?.leaseId);
 if(!lease)throw Error('租号资料已不存在');
 for(const shot of ['startAsset','startCash','endAsset','endCash'])draft=rentalSettlementSnapshotInput(draft,shot);
 const input={...draft,leaseId:lease.id,confirmed,markReturned:confirmed&&draft.markReturned!==false};
 const result=QingchangAccountingLedger.upsertRentalSettlement(state,input,{now:safeNow()});
 const nextState=confirmed&&input.markReturned
  ? QingchangRentalModel.clearDefaultQuickLease(result.state,lease.id)
  : result.state;
 await commitState(nextState);
 if(confirmed)trackTelemetry('rental_settle');
 rentalSelectedId=lease.id;
 rentalBalanceCalibrationId='';
 await closeAccountModal({skipDirty:true});
 render();
 const settlementId=result.settlement.id;
 confirmAfterModal(()=>[
  document.querySelector(`[data-rental-settlement-record="${CSS.escape(settlementId)}"]`),
  document.querySelector(`[data-accounting-record="rental-settlement:${CSS.escape(settlementId)}"]`)
 ]);
 toast(confirmed?(result.created?'整期号钱已入账，租号已登记归还':'整期号钱已更正，仍然只有一条结算'):'整期结算草稿已保存，确认后才计入号钱');
}

function rentalSettlementSnapshotInput(draft,kind){
 const map={startAsset:'startAssetShot',startCash:'startCashShot',endAsset:'endAssetShot',endCash:'endCashShot'};
 const fileMap={startAsset:'startAssetFile',startCash:'startCashFile',endAsset:'endAssetFile',endCash:'endCashFile'};
 draft[map[kind]]=draft.snapshots?.[kind]||'';
 if(draft.snapshotFiles?.[kind])draft[fileMap[kind]]=draft.snapshotFiles[kind];
 return draft;
}

async function registerRentalReturnOnly(leaseId){
 const lease=rentalLeaseById(leaseId);if(!lease)return;
 if(!await window.QingchangDialogs.confirm({
  title:'确认按单结并登记归还？',
  message:'这个租期按单结，已经确认的订单号钱不会在还号时再扣一次。',
  confirmLabel:'登记已归还',
  cancelLabel:'暂不登记'
 }))return;
 const next=QingchangRentalModel.clearDefaultQuickLease(structuredClone(state),lease.id),item=next.rentalLeases.find(x=>x.id===lease.id);
 item.returnedAt=safeNow();item.updatedAt=safeNow();next.demo=false;
 await commitState(next);rentalBalanceCalibrationId='';render();toast('已登记归还；不会重复扣号钱');
}

function openOrderIncomeAllocation(orderId){
 const order=state.orders.find(item=>item.id===orderId);
 if(!order)return toast('订单已不存在',true);
 const leases=[...new Set((order.segments||[]).map(segment=>segment.rentalLeaseId).filter(Boolean))];
 if(leases.length<2)return toast('这笔订单只使用了一个租号，不需要分配收入',true);
 const rows=leases.map(id=>{
  const lease=rentalLeaseById(id);
  return `<label class="rental-allocation-row"><span><b>${esc(QingchangRentalModel.displayName(lease))}</b><small>${esc(QingchangRentalModel.maskAccount(lease?.loginAccount))}</small></span><input type="number" min="0" step="0.01" data-allocation-lease="${esc(id)}" value="${esc(order.incomeAllocations?.[id]??'')}" placeholder="0"></label>`;
 }).join('');
 accountModal={kind:'order-income-allocation',orderId,id:orderId};
 modal('分配跨号订单收入',`<div class="notice">整单只计一次。未填的号按 0 归属；各号合计不能超过整单收入 ${money(Number(order.income)||0)}。</div><div class="rental-allocation-list">${rows}</div><div class="rental-allocation-total">已分配 <b data-allocation-total>¥0.00</b> / 整单 <strong>${money(Number(order.income)||0)}</strong></div>`,'保存分配');
 updateAllocationTotal();
}

function updateAllocationTotal(){
 const total=[...document.querySelectorAll('[data-allocation-lease]')].reduce((sum,node)=>sum+(Number(node.value)||0),0);
 const node=document.querySelector('[data-allocation-total]');
 if(node)node.textContent=money(total);
}

function openAccountingExpenseEditor(expenseId=''){
 const expense=expenseId?state.accountingExpenses.find(item=>item.id===expenseId):null;
 if(expenseId&&!expense)return toast('这条独立支出已经不存在',true);
 const draft=expense||{id:'',kind:'other',amount:null,accountingDate:dayKey(),note:'',leaseId:'',rentalMode:'independent'};
 accountModal={kind:'accounting-expense',id:expenseId||'new',draft:structuredClone(draft)};
 const leases=(state.rentalLeases||[]).map(lease=>`<option value="${esc(lease.id)}" ${draft.leaseId===lease.id?'selected':''}>${esc(QingchangRentalModel.displayName(lease))}</option>`).join('');
 modal(expense?'查看 / 更正独立支出':'记一笔独立支出',`<div class="form-grid">
  <div class="field"><label for="accounting-expense-kind">支出类型</label><select id="accounting-expense-kind"><option value="other" ${draft.kind!=='rental'?'selected':''}>其他支出</option><option value="rental" ${draft.kind==='rental'?'selected':''}>已经付出的号钱</option></select><small>“号钱”进入号钱列；“其他支出”单独列。</small></div>
  <div class="field"><label for="accounting-expense-date">入账日期</label><input id="accounting-expense-date" type="date" value="${esc(draft.accountingDate||dayKey())}"></div>
  <div class="field"><label for="accounting-expense-amount">金额（元）</label><input id="accounting-expense-amount" type="number" min="0" step="0.01" value="${esc(draft.amount??'')}" placeholder="例如 50"></div>
  <div class="field"><label for="accounting-expense-lease">关联租号（可选）</label><select id="accounting-expense-lease"><option value="">不关联</option>${leases}</select></div>
  <div class="field full accounting-rental-mode" data-accounting-rental-mode-wrap hidden><span class="field-label">这笔已付号钱怎么记</span><label class="accounting-rental-mode-option${draft.rentalMode==='settlement'?' is-selected':''}"><input type="radio" name="accounting-rental-mode" value="settlement" ${draft.rentalMode==='settlement'?'checked':''}><span><b>登记还号统一结</b><small>打开这个租期的同一条整期结算，把金额填入实付；重复登记只更正原记录。</small></span></label><label class="accounting-rental-mode-option${draft.rentalMode!=='settlement'?' is-selected':''}"><input type="radio" name="accounting-rental-mode" value="independent" ${draft.rentalMode!=='settlement'?'checked':''}><span><b>独立附加费用</b><small>这是整期租金以外的补付、装备损耗等额外号钱，会单独进入租号详情。</small></span></label></div>
  <div class="field full"><label for="accounting-expense-note">备注</label><textarea id="accounting-expense-note" maxlength="500" placeholder="例如：额外装备损耗、补付租金">${esc(draft.note||'')}</textarea></div>
 </div><div class="notice">选“登记还号统一结”会直接更新这轮租号的总账单，不会重复扣钱；只有明确选择“独立附加费用”才会新增第二条租号支出。</div>`,expense?'保存更正':'继续');
 accountModal.draft=structuredClone(draft);
 syncAccountingExpenseControls();
}
function syncAccountingExpenseControls(){
 if(accountModal?.kind!=='accounting-expense')return;
 const kind=$('#accounting-expense-kind')?.value==='rental'?'rental':'other';
 const lease=rentalLeaseById($('#accounting-expense-lease')?.value||'');
 const whole=kind==='rental'&&QingchangAccountingLedger.settlementMode(lease)==='whole';
 const wrap=document.querySelector('[data-accounting-rental-mode-wrap]');
 if(wrap)wrap.hidden=!whole;
 document.querySelectorAll('input[name="accounting-rental-mode"]').forEach(node=>{node.disabled=!whole;});
}
let accountModalClosing=false;
function renderModalLayer({focus=false}={}){
 const existing=modalLayer.querySelector('.modal-back');
 if(!accountModal){
  if(existing){
   const hidden=existing.classList.contains('is-leaving');
   if(hidden)QingchangMotion.cancelExit(existing);
   QingchangMotion.animateExit(existing,()=>existing.remove()).finally(syncOverlayState);
  }else if(modalLayer.childNodes.length){
   modalLayer.replaceChildren();
  }
  syncOverlayState();
  return;
 }
 const key=String(accountModal.kind||'modal');
 const version=String(accountModal.version||0);
 if(existing&&existing.dataset.modalContext===`${key}:${accountModal.id||''}`&&existing.dataset.modalVersion===version){
  QingchangMotion.cancelExit(existing);
  syncOverlayState();
  return;
 }
 if(existing){QingchangMotion.cancelExit(existing);modalLayer.replaceChildren();}
 modalLayer.innerHTML=accountModalHtml();
 syncOrderCreateControls();
 const back=$('.modal-back',modalLayer);
 if(back)QingchangMotion.enterSurface(back);
 syncOverlayState();
 if(focus)queueMicrotask(()=>{
  const panel=$('.modal',modalLayer);
  if(!panel)return;
  const preferred=panel.querySelector('[autofocus],input:not([type="hidden"]):not([disabled]),textarea:not([disabled]),select:not([disabled])');
  (preferred||panel).focus({preventScroll:true});
 });
}
async function dismissModalLayer(){
 const existing=modalLayer.querySelector('.modal-back');
 if(existing)await QingchangMotion.animateExit(existing,()=>existing.remove());
 if(!modalLayer.querySelector('.modal-back'))modalLayer.replaceChildren();
 syncOverlayState();
}
async function closeAccountModal(options={}){
 if(!accountModal||accountModalClosing)return false;
  if(accountModal.kind==='app-update'){
    const phase=String(updaterStatus.phase||accountModal.phase||'');
    if(phase==='installing')return false;
    if(!options.skipUpdateDismiss&&['available','ready'].includes(phase)&&updaterStatus.mandatory!==true){
      dismissedUpdateVersion=String(updaterStatus.availableVersion||'');
    }
  }
 if(accountModal.kind==='quick-entry'&&accountModal.quickDirty&&!options.skipDirty){
  accountModalClosing=true;
  const discard=await window.QingchangDialogs.confirm({
   title:'放弃这次修改？',
   message:'快速记账里还有未保存的修改。关闭后会丢掉这次改动。',
   confirmLabel:'放弃修改',
   cancelLabel:'继续编辑',
   danger:true
  });
  accountModalClosing=false;
  if(!discard||!accountModal)return false;
 }
 const scroll=accountModal.kind==='rental-preview'?accountModal.scrollY:null;
 const returnFocus=accountModal.returnFocus;
 const returnFocusNode=accountModal.returnFocusNode;
 accountModalClosing=true;
 accountModal=null;
 try{await dismissModalLayer();}finally{accountModalClosing=false;}
 if(Number.isFinite(scroll))window.scrollTo(0,scroll);
 if(returnFocusNode&&returnFocusNode.isConnected){
  queueMicrotask(()=>returnFocusNode.focus({preventScroll:true}));
  return true;
 }
 if(returnFocus){
  const attr=value=>String(value||'').replace(/"/g,'\\"');
  let node=null;
  if(returnFocus.act)node=document.querySelector(`[data-act="${attr(returnFocus.act)}"]${returnFocus.id?`[data-id="${attr(returnFocus.id)}"]`:''}`);
  if(!node&&returnFocus.nav)node=document.querySelector(`[data-nav="${attr(returnFocus.nav)}"]`);
  if(!node&&returnFocus.nodeId)node=document.getElementById(returnFocus.nodeId);
  if(!node)node=document.querySelector('[data-act="quick-new"]');
  if(node&&node!==document.body)queueMicrotask(()=>node.focus({preventScroll:true}));
 }
 return true;
}
function openRentalLinkSegment(orderId,segmentId){
 const order=state.orders.find(x=>x.id===orderId),segment=order?.segments.find(x=>x.id===segmentId);
 if(!order||!segment)return toast('订单记录已变化，请重新打开',true);
 const leases=state.rentalLeases||[];
 accountModal={kind:'rental-link-segment',orderId,segmentId};
 const body=`<div class="notice">只关联租号资料，不复制密码，也不改变这段记录的余额、比例或金额。</div><div class="field" style="margin-top:13px"><label for="m-rental-link-lease">选择租号资料</label><select id="m-rental-link-lease"><option value="">请选择</option>${leases.map(lease=>`<option value="${esc(lease.id)}">${esc(QingchangRentalModel.displayName(lease))} · ${esc(rentalPlatformText(lease))} · ${esc(QingchangRentalModel.maskAccount(lease.loginAccount))}</option>`).join('')}</select></div><p class="workflow-note">旧记录不会被按备注名自动关联；只有这次明确选择才会写入关联。</p>`;
 modal('关联租号资料',body,'保存关联');
}
function filterSwapLeases(query){
 const select=$('#swap-rental-lease');if(!select)return;
 const needle=String(query||'').trim().toLocaleLowerCase();
 for(const option of [...select.options]){
  if(!option.value){option.hidden=false;continue;}
  option.hidden=!!needle&&!String(option.textContent||'').toLocaleLowerCase().includes(needle);
 }
 const selected=select.selectedOptions?.[0];
 if(selected&&selected.hidden){select.value='';select.dispatchEvent(new Event('change',{bubbles:true}));}
}
async function copyRentalLogin(lease,button=null){
 if(!lease)return toast('请先选择一个租号账号',true);
 if(!String(lease.loginAccount||'').trim())return toast('这个租号还没有登录账号',true);
 const text=`账号：${lease.loginAccount}${lease.password?`\n密码：${lease.password}`:'\n密码：未记录'}`;
 await api.copySecret(text);
  flashCopyFeedback(button);
 toast(lease.password?'登录信息已复制；30 秒后轻场会清除剪贴板':'账号已复制；密码未记录，请到租号管理补齐',!lease.password);
}
async function rentalOpenOrder(orderId){
 const order=state.orders.find(x=>x.id===orderId);if(!order)return toast('订单已不存在',true);
 await flushSave();accountModal=null;activeOrder=order.id;state.selectedOrderId=order.id;
 if(['未开始','进行中','已暂停'].includes(order.status)){settlementFocus=null;page='escort-home';renderWithMotion();}
 else{settlementFocus={orderId:order.id,step:3};orderRecordId='';orderEditingRecord=false;page='settlement';renderWithMotion();window.scrollTo(0,0);}
}
async function rentalAction(act,target){
 if(act==='rental-filter'){rentalFilter=target.dataset.rentalFilter||'all';rentalSelectedId='';rentalBalanceCalibrationId='';renderWithMotion('.rental-workspace');return true;}
 if(act==='rental-reset-filter'){rentalFilter='all';rentalSearch='';rentalSelectedId='';rentalBalanceCalibrationId='';render();return true;}
 if(act==='rental-show'){rentalSelectedId=target.dataset.id||'';rentalBalanceCalibrationId='';renderWithMotion('.rental-workspace',{axis:'x',direction:1,distance:10});const body=document.querySelector('.rental-inspector .account-inspector-body');if(body)body.scrollTop=0;document.querySelector('[data-rental-detail-title]')?.focus({preventScroll:true});return true;}
 if(act==='rental-close-detail'){rentalSelectedId='';rentalBalanceCalibrationId='';renderWithMotion('.rental-workspace',{axis:'x',direction:-1,distance:10});return true;}
 if(act==='rental-set-default'){
  const lease=rentalLeaseById(target.dataset.id);if(!lease)return true;
  const current=state.settings?.quick?.defaultLeaseId||'';
  const next=current===lease.id?QingchangRentalModel.clearDefaultQuickLease(state,lease.id):QingchangRentalModel.setDefaultQuickLease(state,lease.id);
  next.demo=false;await commitState(next);render();
  toast(current===lease.id?'已取消默认号；仍会使用最近一次记账的可用租号':`已设为默认号：${QingchangRentalModel.displayName(lease)}`);
  return true;
 }
 if(act==='rental-balance-calibrate'){
  const leaseId=target.dataset.id||'';
  const opening=rentalBalanceCalibrationId!==leaseId;
  rentalBalanceCalibrationId=opening?leaseId:'';
  const collapse=document.querySelector('[data-rental-balance-calibrate-collapse]');
  const action=document.querySelector(`[data-act="rental-balance-calibrate"][data-id="${CSS.escape(leaseId)}"]`);
  collapse?.classList.toggle('is-open',opening);
  collapse?.setAttribute('aria-hidden',String(!opening));
  if(action){action.textContent=opening?'收起校准':'校准余额';action.setAttribute('aria-expanded',String(opening));}
  if(opening)requestAnimationFrame(()=>document.querySelector('[data-rental-calibration-cash]')?.focus({preventScroll:true}));
  return true;
 }
 if(act==='rental-balance-calibration-save'){
  const lease=rentalLeaseById(target.dataset.id);if(!lease)return true;
  const read=input=>{
   const parsed=qingchangDomain.parseAmount(input?.value??'');
   if(!parsed.ok)throw Error(parsed.error);
   return parsed.value;
  };
  try{
   const haufcoin=read(document.querySelector('[data-rental-calibration-cash]'));
   const totalAsset=read(document.querySelector('[data-rental-calibration-total]'));
   if(haufcoin==null&&totalAsset==null)throw Error('请至少填写当前哈夫币或当前总资产');
   const calibration=QingchangRentalModel.normalizeCalibration({haufcoin,totalAsset,at:safeNow(),note:'手动核对'},{now:safeNow()});
   const next=structuredClone(state),item=next.rentalLeases.find(row=>row.id===lease.id);
   if(!item)throw Error('租号资料已不存在');
   item.balanceCalibration=calibration;item.updatedAt=safeNow();next.demo=false;
   await commitState(next);rentalBalanceCalibrationId='';render();
   const summary=document.querySelector('[data-rental-balance-summary]');
   QingchangMotion.confirm?.(summary);
   toast('余额已校准；撤销后会恢复为按已确认账单自动推算');
  }catch(error){toast(quickErrorMessage(error),true);}
  return true;
 }
 if(act==='rental-balance-calibration-clear'){
  const lease=rentalLeaseById(target.dataset.id);if(!lease)return true;
  const next=structuredClone(state),item=next.rentalLeases.find(row=>row.id===lease.id);
  if(item){item.balanceCalibration=null;item.updatedAt=safeNow();}
  next.demo=false;await commitState(next);rentalBalanceCalibrationId='';render();
  const summary=document.querySelector('[data-rental-balance-summary]');
  QingchangMotion.confirm?.(summary);
  toast('已撤销校准，恢复为按最近一笔已确认账单推算');
  return true;
 }
 if(act==='rental-new'){openRentalEditor();return true;}
 if(act==='rental-edit'){const lease=rentalLeaseById(target.dataset.id);if(lease)openRentalEditor(lease);return true;}
 if(act==='rental-import'){openRentalImportPaste();return true;}
 if(act==='rental-reveal'){const input=document.getElementById(target.dataset.target);if(!input)return true;input.type=input.type==='password'?'text':'password';target.textContent=input.type==='text'?'隐藏':'显示';return true;}
 if(act==='rental-import-reveal'){const input=document.getElementById(target.dataset.target);if(!input)return true;input.type=input.type==='password'?'text':'password';target.textContent=input.type==='text'?'隐藏':'显示';return true;}
  if(act==='rental-copy'){const lease=rentalLeaseById(target.dataset.id);if(!lease)return true;const value=target.dataset.kind==='password'?lease.password:lease.loginAccount;if(!value)return toast('这项资料还没有填写',true);await api.copySecret(value);flashCopyFeedback(target);toast('已复制；30 秒后轻场会清除剪贴板');return true;}
  if(act==='rental-copy-order'){const lease=rentalLeaseById(accountModal?.rentalLeaseId||$('#m-order-rental')?.value);await copyRentalLogin(lease,target);return true;}
  if(act==='rental-use'){const lease=rentalLeaseById(target.dataset.id);if(lease)await openRentalForOrder(lease);return true;}
 if(act==='rental-preview'){openRentalPreview(target.dataset.id,target.dataset.order||'');return true;}
 if(act==='rental-link-segment'){openRentalLinkSegment(target.dataset.order,target.dataset.segment);return true;}
 if(act==='rental-open-order'){await rentalOpenOrder(target.dataset.order);return true;}
 if(act==='rental-return'){
  const lease=rentalLeaseById(target.dataset.id);if(!lease)return true;const status=QingchangRentalModel.status(state,lease);
  if(status.key==='in-use')return toast('这个账号正在订单中使用，请先换号或结束订单，再登记归还',true);
   if(QingchangAccountingLedger.settlementMode(lease)==='whole')openRentalSettlementEditor(lease.id);
   else await registerRentalReturnOnly(lease.id);
   return true;
 }
  if(act==='rental-settlement-edit'){
   if(target.dataset.lease)return openRentalSettlementEditor(target.dataset.lease,target.dataset.settlement||'');
   if(target.dataset.settlement||state.rentalSettlements.some(item=>item.id===target.dataset.id)){
    const settlement=state.rentalSettlements.find(item=>item.id===(target.dataset.settlement||target.dataset.id));
    if(settlement)openRentalSettlementEditor(settlement.leaseId,settlement.id);
    return true;
   }
   const lease=rentalLeaseById(target.dataset.id);
   if(lease)openRentalSettlementEditor(lease.id,target.dataset.settlement||'');
   return true;
  }
  if(act==='rental-settlement-delete'){
   const settlement=state.rentalSettlements.find(item=>item.id===target.dataset.id);
   if(!settlement)return toast('这条整期结算已经不存在',true);
   if(!await window.QingchangDialogs.confirm({
    title:'删除这条整期结算？',
    message:'删除后，这笔号钱会从总账和单号收益里移除。租号资料、订单和截图仍然保留。',
    confirmLabel:'删除结算',
    cancelLabel:'取消',
    danger:true
   }))return true;
   const result=QingchangAccountingLedger.deleteRentalSettlement(state,settlement.id);
   await commitState(result.state);
   render();
   let undoAvailable=true;
   toast('整期结算已删除，相关汇总已重新计算',false,true,10000,{label:'撤销',onClick:async()=>{
    if(!undoAvailable)return;
    undoAvailable=false;
    await commitState(QingchangAccountingLedger.restoreRentalSettlement(state,result.snapshot));
     render();
     confirmAfterModal(()=>[
      document.querySelector(`[data-rental-settlement-record="${CSS.escape(settlement.id)}"]`),
      document.querySelector(`[data-accounting-record="rental-settlement:${CSS.escape(settlement.id)}"]`)
     ]);
     toast('已恢复整期结算和对应号钱');
   }});
   return true;
  }
  if(act==='rental-settlement-add-charge'){
   if(accountModal?.kind!=='rental-settlement')return true;
   const current=readRentalSettlementForm(accountModal.settlementDraft);
   current.otherCharges=[...(current.otherCharges||[]),{label:'',amount:null,note:''}];
   accountModal.settlementDraft=current;
   refreshRentalSettlementModal();
   return true;
  }
  if(act==='rental-settlement-toggle-extras'){
    if(accountModal?.kind!=='rental-settlement')return true;
    accountModal.settlementDraft=readRentalSettlementForm(accountModal.settlementDraft);
    accountModal.settlementExtrasOpen=!document.querySelector('[data-rental-settlement-extras-collapse]')?.classList.contains('is-open');
    refreshRentalSettlementModal();
    return true;
  }
  if(act==='rental-settlement-remove-charge'){
   if(accountModal?.kind!=='rental-settlement')return true;
   const current=readRentalSettlementForm(accountModal.settlementDraft);
   const rows=[...document.querySelectorAll('[data-rental-settlement-charge-row]')];
   const index=rows.indexOf(target.closest('[data-rental-settlement-charge-row]'));
   if(index>=0)current.otherCharges.splice(index,1);
   accountModal.settlementDraft=current;
   refreshRentalSettlementModal();
   return true;
  }
  if(act==='rental-settlement-save-draft'){
   if(accountModal?.kind!=='rental-settlement')return true;
   const draft=readRentalSettlementForm(accountModal.settlementDraft);
   accountModal.settlementDraft=draft;
   modalSaving=true;
   try{await saveRentalSettlement(draft,false);}
   catch(error){toast(`草稿未保存：${quickErrorMessage(error)}`,true);}
   finally{modalSaving=false;}
   return true;
  }
  if(act==='rental-settlement-capture'){
   await captureRentalSettlementShot(target.dataset.kind||'');
   return true;
  }
 if(act==='rental-unreturn'){
  const lease=rentalLeaseById(target.dataset.id);if(!lease)return true;const next=structuredClone(state),item=next.rentalLeases.find(x=>x.id===lease.id);item.returnedAt='';item.archivedAt='';item.updatedAt=safeNow();next.demo=false;await commitState(next);render();toast('已恢复为可查看和使用的租号资料');return true;
 }
 if(act==='rental-clear-password'){
   const lease=rentalLeaseById(target.dataset.id);if(!lease)return true;
   if(!await window.QingchangDialogs.confirm({
    title:'清除已保存的密码？',
    message:'历史订单和结算金额不会改变。清除后，下次登录前需要重新补密码。',
    confirmLabel:'清除密码',
    cancelLabel:'保留密码',
    danger:true
   }))return true;
  const next=structuredClone(state),item=next.rentalLeases.find(x=>x.id===lease.id);item.password='';item.passwordClearedAt=safeNow();item.updatedAt=safeNow();next.demo=false;await commitState(next);render();toast('密码已清除，历史账目仍可阅读');return true;
 }
 if(act==='rental-archive'){
  const lease=rentalLeaseById(target.dataset.id);if(!lease)return true;const status=QingchangRentalModel.status(state,lease);
  if(status.key==='in-use')return toast('这个账号正在订单中使用，不能停用',true);
  const referenced=(state.orders||[]).some(order=>(order.segments||[]).some(segment=>segment.rentalLeaseId===lease.id));
  if(referenced){
    if(!await window.QingchangDialogs.confirm({
     title:'停用这个租号？',
     message:'停用后不再出现在新的选号列表里，已有订单、上号记录和金额继续保留。',
     confirmLabel:'停用账号',
     cancelLabel:'取消'
    }))return true;
   const next=QingchangRentalModel.clearDefaultQuickLease(structuredClone(state),lease.id),item=next.rentalLeases.find(x=>x.id===lease.id);item.archivedAt=safeNow();item.updatedAt=safeNow();next.demo=false;await commitState(next);rentalBalanceCalibrationId='';render();toast('租号资料已停用；历史订单和金额保留');return true;
  }
   if(!await window.QingchangDialogs.confirm({
    title:'删除这条误录资料？',
    message:'这个账号没有被订单引用，也没有使用记录。删除后不能撤销。',
    confirmLabel:'删除租号资料',
    cancelLabel:'取消',
    danger:true
   }))return true;
  const next=QingchangRentalModel.clearDefaultQuickLease(structuredClone(state),lease.id);next.rentalLeases=next.rentalLeases.filter(x=>x.id!==lease.id);next.demo=false;await commitState(next);if(rentalSelectedId===lease.id)rentalSelectedId='';rentalBalanceCalibrationId='';render();toast('误录的租号资料已删除');return true;
 }
 return false;
}

function renderAvatar() {
  return `${heading('', '直播形象助手', '通过独立直播画面窗口保护水友 ID；按快捷键切换安全场景，不自动识别敏感界面。')}
    <div class="grid two"><section class="card"><div class="card-head"><div><h2>安全直播场景</h2><p>观众看到主播与水友虚拟形象，不显示玩家 ID、房间号或账号信息。</p></div><span class="pill green">本机运行</span></div><div class="q-safe-preview"><img src="./media/safe-scene.png" alt="主播和水友的安全直播场景"><span class="q-safe-label">安全直播画面 · 仅输出虚拟形象</span><span class="q-safe-mask">水友 ID　••••••　已遮挡</span></div><div class="avatar-action-row"><button class="btn primary" data-act="avatar-open">打开形象助手</button><button class="btn" data-act="avatar-output">打开安全直播画面</button><button class="btn" data-act="avatar-output-close">关闭安全直播画面</button><span class="metric-note avatar-action-note">输出窗口聚焦时也可按 Esc 退出</span></div><div class="notice avatar-notice">抖音直播伴侣：在场景切换中设置直播伴侣自己的快捷键，再在直播伴侣里捕获“安全直播画面”窗口。轻场不读取游戏界面，不自动判断玩家 ID。</div></section><section class="card"><div class="card-head"><div><h2>声音识别与隐私</h2><p>在本机识别主播与水友的声音，驱动角色开口。</p></div></div><div class="sub-card"><h3>主播声音</h3><p class="avatar-copy">可在形象助手中录入主播声纹。主播讲话时切换主播形象；电脑音频识别到其他人声时切换水友或搭档形象。</p></div><div class="sub-card avatar-sub-card"><h3>快捷键切换</h3><p class="avatar-copy">切入安全场景、退出回到正常游戏画面由你手动操作。请将快捷键也设置在直播伴侣或 OBS 场景切换中。</p></div><div class="notice green avatar-notice">语音模型与声纹配置在本机运行，本软件不上传录音。</div><div class="field avatar-help-field"><label>打开现有形象助手</label><div class="metric-note">进入统一的形象助手控制界面，设置声音来源、录入声纹并预览角色动作。</div></div></section></div>`;
}

function renderHighlights() {
  const H=window.QingchangHighlights;H.migrate(state);const session=H.selected(state),clips=session?H.clipsFor(state,session.id):[],total=H.duration(session),running=state.stream.active;
  const sessions=[...(state.streamSessions||[])].sort((a,b)=>Date.parse(b.startedAt||0)-Date.parse(a.startedAt||0));
  const review=window.QingchangDouyinLiveModel.normalizeSettings(state.settings.streamReview);
  const captureEnabled=review.captureEnabled===true;
  const headingHtml=heading('', '直播复盘','计时、弹幕、人气和高光标记按场次保存在本机。',`<button class="btn ${running?'':'primary'}" data-act="stream-toggle">${running?'结束本场计时':'开始新场次'}</button><button class="btn" data-act="clip-marker" ${running?'':'disabled'}>标记当前直播</button><button class="btn" data-nav="settings" data-settings-tab="shortcuts">设置快捷键</button>`);
  const captureCard=`<section class="card highlight-capture-card"><div class="card-head"><div><h2>弹幕与人气</h2><p>只读取直播间公开显示的内容，不登录、不发弹幕；下播后按时间对照回放和高光。</p></div><span class="pill ${captureEnabled?'green':'blue'}">${captureEnabled?'已开启采集':'只做计时复盘'}</span></div><div class="highlight-capture-form"><label class="settings-switch"><input type="checkbox" data-highlight-capture-enabled ${captureEnabled?'checked':''}><span class="settings-switch-track" aria-hidden="true"></span><span class="settings-switch-text">${captureEnabled?'采集已开启':'采集已关闭'}</span></label><label><span>直播间链接</span><input type="url" data-highlight-room-url value="${esc(review.roomUrl||'')}" placeholder="https://live.douyin.com/..." autocomplete="off"><small data-highlight-room-help>${esc(review.roomId?`直播间号 ${review.roomId}`:'填写 live.douyin.com 开头的直播间链接')}</small></label><span class="highlight-capture-status">${esc(douyinCaptureText(session||state.stream))}</span></div></section>`;
  if(!session)return `${headingHtml}${captureCard}<section class="card empty"><b>还没有直播场次</b><p>点击“开始新场次”，之后按快捷键标记精彩操作。</p><button class="btn primary" data-act="stream-toggle">开始新场次</button></section>`;
  const axisTotal=Math.max(1,total??Math.max(0,...clips.map(c=>H.range(c,session).end)));
  const axis=clips.map(c=>{const r=H.range(c,session);return `<button class="highlight-axis-marker" data-act="focus-clip" data-id="${esc(c.id)}" style="left:${Math.min(100,r.mark/axisTotal*100)}%" title="${esc(c.title)} · 直播时间 ${duration(r.mark)} · 按键时间 ${new Date(c.at).toLocaleString('zh-CN',{hour12:false})}" aria-label="${esc(c.title)} ${duration(r.mark)}"><span class="highlight-hover-tip">直播时间 ${duration(r.mark)}<br>按键时间 ${new Date(c.at).toLocaleString('zh-CN',{hour12:false})}</span></button>`;}).join('');
  return `${headingHtml}${captureCard}<section class="card highlight-session-card"><div class="highlight-session-toolbar"><label>直播场次<select class="select" data-highlight-session>${sessions.map(x=>`<option value="${esc(x.id)}" ${x.id===session.id?'selected':''}>${esc(x.title)}${x.active?' · 计时中':''}</option>`).join('')}</select></label><button class="btn" data-act="rename-session">重命名</button><button class="btn" data-act="stream-review" data-id="${esc(session.id)}">${session.endedAt||!session.active?'复盘':'查看复盘'}</button><div class="highlight-export"><select class="select" id="highlight-export-format" aria-label="导出格式"><option value="txt">时间清单 TXT</option><option value="csv">表格 CSV</option><option value="json">完整 JSON</option></select><button class="btn primary" data-act="export-highlights" ${clips.length?'':'disabled'}>导出本场标记</button></div></div><div class="highlight-session-meta"><span class="pill ${session.active?'green':'blue'}">${session.active?'计时中':session.endedAt?'已结束':'历史记录'}</span><span>开播 ${session.startedAt?stamp(session.startedAt):'未知'}</span><span>下播 ${session.endedAt?stamp(session.endedAt):session.active?'尚未下播':'结束时间未知'}</span><strong ${session.active?'data-live-clock':''}>${total===null?'时长未知':duration(total)}</strong><span>${clips.length} 个标记</span><span class="douyin-capture-state">${esc(douyinCaptureText(session))}</span></div>${session.legacy&&!session.endedAt?'<p class="optimize-help">旧标记已保留。历史场次没有下播记录，导出区间按标记前后各 5 分钟计算。</p>':''}</section><section class="card highlight-timeline-card"><div class="card-head"><div><h2>本场时间轴</h2><p>保留按键的确切时间；已结束的场次会将区间截到实际下播时间。</p></div></div><div class="highlight-axis"><div class="highlight-axis-labels"><span>00:00:00</span><span>${total===null?'历史时间范围':duration(total)}</span></div><div class="highlight-axis-line">${axis}</div></div>${clips.length?clips.map(c=>{const r=H.range(c,session);return `<article class="clip-item" id="clip-${esc(c.id)}"><div class="clip-time">${duration(r.mark)}</div><div class="clip-desc"><b>${esc(c.title||'精彩操作')}</b><span>按键时间 ${new Date(c.at).toLocaleString('zh-CN',{hour12:false})} · ${esc(c.map||'地图未填写')}</span><span>区间 ${duration(r.start)} — ${duration(r.end)}</span>${c.note?`<p>${esc(c.note)}</p>`:''}</div><button class="btn sm" data-act="copy-clip-time" data-id="${esc(c.id)}">复制时间节点</button><button class="btn sm" data-act="edit-clip" data-id="${esc(c.id)}">编辑</button><button class="btn sm quiet" data-act="delete-clip" data-id="${esc(c.id)}">删除</button></article>`;}).join(''):'<div class="empty"><b>本场还没有标记</b><p>开播后按精彩时刻快捷键即可记录。</p></div>'}</section>`;
}

function renderLoadouts(){
  QingchangLoadoutsModel.migrate(state);
  return QingchangLoadoutsPage.render(state,loadoutsUi);
}
function openLoadoutCodeEditor(weaponId,codeId=''){
  const weapon=QingchangLoadoutsModel.weaponById(state,weaponId);
  const record=codeId?QingchangLoadoutsModel.codeById(state,codeId):null;
  if(!weapon)return toast('这个武器已经不在列表里了，请重新选择',true);
  if(codeId&&!record)return toast('这条改枪码已经不在列表里了',true);
  accountModal={kind:'loadout-code',id:record?.id||'',weaponId:weapon.id};
  const body=`<div class="loadout-form-weapon"><span>保存到</span><b>${esc(weapon.name)}</b></div>
    <div class="loadout-form-grid">
      <div class="field full"><label for="m-loadout-code">改枪码</label><textarea class="loadout-code-input" id="m-loadout-code" rows="5" placeholder="把游戏里的改枪码完整粘贴到这里" autocomplete="off">${esc(record?.code||'')}</textarea><p class="loadout-form-note">保存和复制的都是完整内容，不会截断。</p></div>
      <div class="field full"><label for="m-loadout-note">备注（选填）</label><input id="m-loadout-note" maxlength="80" value="${esc(record?.note||'')}" placeholder="例如 35万的M7 / 红点M7 / 3.5倍镜M7" autocomplete="off"><p class="loadout-form-note">不填也可以。列表会显示武器名。</p></div>
    </div>`;
  modal(record?'编辑改枪码':'添加改枪码',body,record?'保存修改':'保存改枪码');
}
function openLoadoutWeaponEditor(){
  accountModal={kind:'loadout-weapon'};
  const body=`<div class="loadout-form-grid">
    <div class="field"><label for="m-loadout-weapon-name">枪名</label><input id="m-loadout-weapon-name" maxlength="60" placeholder="例如 M7战斗步枪 · 我的改法" autocomplete="off"></div>
    <div class="field"><label for="m-loadout-weapon-category">分类</label><select id="m-loadout-weapon-category">${QingchangLoadoutsModel.CATEGORIES.map(category=>`<option value="${esc(category)}" ${category==='其他'?'selected':''}>${esc(category)}</option>`).join('')}</select><p class="loadout-form-note">以后可以在左侧搜索结果里直接找到它。</p></div>
  </div>`;
  modal('添加其他武器',body,'添加武器');
}
function openLoadoutCodeView(codeId){
  const code=QingchangLoadoutsModel.codeById(state,codeId);
  const weapon=code?QingchangLoadoutsModel.weaponById(state,code.weaponId):null;
  if(!code||!weapon)return toast('这条改枪码已经不在列表里了',true);
  accountModal={kind:'loadout-view',id:code.id};
  const label=QingchangLoadoutsModel.codeLabel(code,weapon);
  const body=`<div class="loadout-full-meta"><span>${esc(weapon.category)}</span><b>${esc(weapon.name)}</b><span>${esc(label)}</span></div>
    <div class="loadout-full-code"><code>${esc(code.code)}</code></div>
    <div class="loadout-full-actions"><button class="btn primary" data-act="loadout-copy" data-id="${esc(code.id)}">复制完整改枪码</button></div>`;
  modal('完整改枪码',body,'关闭');
}
function focusLoadoutCode(codeId){
  if(!codeId)return;
  queueMicrotask(()=>{
    const node=document.getElementById(`loadout-code-${codeId}`);
    if(!node)return;
    node.scrollIntoView({block:'center',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    node.classList.add('is-focused');
    node.focus({preventScroll:true});
    QingchangMotion.confirm?.(node,{background:'#edf7f2',shadow:'0 0 0 3px #2f9b762e'});
    setTimeout(()=>node.classList.remove('is-focused'),1800);
  });
}
function syncRentalDefaultPriceRows(){
 if(accountModal?.kind!=='rental-edit')return;
 const mode=$('#m-rental-suit-mode')?.value==='split'?'split':'suit';
 document.querySelectorAll('[data-rental-default-price]').forEach(node=>{
  const prefix=node.dataset.rentalDefaultPrice;
  const visible=prefix==='ammo'||(mode==='split'?['helmet','armor'].includes(prefix):prefix==='suit');
  node.classList.toggle('is-open',visible);
  node.setAttribute('aria-hidden',String(!visible));
 });
}
async function copyLoadoutCode(codeId){
  const code=QingchangLoadoutsModel.codeById(state,codeId);
  if(!code)return toast('这条改枪码已经不在列表里了',true);
  try{
    const result=await api.copyText(code.code);
    if(!result?.ok)throw new Error('复制不可用');
    const buttons=$$(`[data-act="loadout-copy"][data-id="${CSS.escape(code.id)}"]`);
    for(const button of buttons)flashCopyFeedback(button);
    toast('已复制，回游戏粘贴');
  }catch(_){
    toast('没有复制成功，请再点一次',true);
  }
}
async function toggleLoadoutFavorite(codeId){
  const next=structuredClone(state);
  const result=QingchangLoadoutsModel.toggleFavorite(next,codeId);
  if(!result.ok)return toast(result.error,true);
  try{
    await commitState(next);
    loadoutsUi.selectedWeaponId=result.record.weaponId;
    render();
    toast(result.favorite?'已设为常用，页面顶部可以直接复制':'已取消常用，记录仍在原来的武器里');
  }catch(error){
    toast(`常用状态没有保存：${error.message}`,true);
  }
}
async function deleteLoadoutCode(codeId){
  const code=QingchangLoadoutsModel.codeById(state,codeId);
  const weapon=code?QingchangLoadoutsModel.weaponById(state,code.weaponId):null;
  if(!code||!weapon)return toast('这条改枪码已经不在列表里了',true);
  const label=QingchangLoadoutsModel.codeLabel(code,weapon);
  const originalIndex=Math.max(0,(state.loadouts?.codes||[]).findIndex(item=>item?.id===codeId));
  const original=structuredClone(code);
  const next=structuredClone(state);
  const result=QingchangLoadoutsModel.removeCode(next,codeId);
  if(!result.ok)return toast('这条改枪码已经不在列表里了',true);
  try{
    await commitState(next);
    loadoutsUi.selectedWeaponId=weapon.id;
    render();
    toast(`已移除「${label}」`,false,false,5000,{
      label:'撤销',
      onClick:async()=>{
        const undo=structuredClone(state);
        const restored=QingchangLoadoutsModel.restoreCode(undo,original,originalIndex);
        if(!restored.ok)return toast(restored.error,true);
        await commitState(undo);
        loadoutsUi.selectedWeaponId=original.weaponId;
        render();
        focusLoadoutCode(original.id);
        toast('改枪码已恢复');
      }
    });
  }catch(error){
    toast(`没有删除成功：${error.message}`,true);
  }
}

function renderTitles() {
  ensureTitleSettings(state.settings.title);
  return renderTitleEditor(state.settings.title,titleFontUi.statuses);
}
function titleFontEntry(index){return window.QingchangTitleFonts.fontAt(Number(index));}
function isTitleFontReady(index){const font=titleFontEntry(index);return !!font&&(font.builtIn||titleFontUi.ready.has(font.id));}
function titleFontRenderValue(title){
  const resolved=typeof structuredClone==='function'?structuredClone(title):JSON.parse(JSON.stringify(title));
  if(!isTitleFontReady(resolved.font))resolved.font=0;
  resolved.charStyles=(resolved.charStyles||[]).map(style=>style&&style.font!==undefined&&!isTitleFontReady(style.font)?{...style,font:0}:style);
  return resolved;
}
function updateTitleFontProgress(value){
  const font=window.QingchangTitleFonts.fontById(value?.id);if(!font)return;
  const total=Math.max(0,Number(value?.totalBytes)||Number(font.sizeBytes));
  const received=Math.max(0,Number(value?.receivedBytes)||0);
  const percent=value?.completed?100:total?Math.min(99,received/total*100):0;
  titleFontUi.statuses[font.id]={...(titleFontUi.statuses[font.id]||{}),downloading:!value?.completed,downloaded:value?.completed===true||titleFontUi.statuses[font.id]?.downloaded===true,percent,error:''};
  const card=document.querySelector(`[data-title-font-card="${CSS.escape(font.id)}"]`);
  if(card){
    const label=card.querySelector('.title-font-status');if(label)label.textContent=value?.completed?'已下载':`下载 ${Math.round(percent)}%`;
    let progress=card.querySelector('.title-font-progress');
    if(!progress){progress=document.createElement('span');progress.className='title-font-progress';progress.innerHTML='<i></i>';card.appendChild(progress);}
    const fill=progress.querySelector('i');if(fill)fill.style.transform=`scaleX(${percent/100})`;
  }
}
async function registerTitleFont(index){
  const font=titleFontEntry(index);if(!font)throw new Error('字体编号无效');
  if(font.builtIn){titleFontUi.ready.add(font.id);return font;}
  if(titleFontUi.ready.has(font.id))return font;
  const raw=await api.readTitleFont(font.id);
  const bytes=raw instanceof Uint8Array?raw:new Uint8Array(raw);
  const face=new FontFace(font.family,bytes.slice().buffer,{style:'normal',weight:'100 900'});
  await face.load();
  document.fonts.add(face);
  titleFontUi.ready.add(font.id);
  return font;
}
async function initializeTitleFonts(){
  const list=await api.titleFontsList();
  for(const font of window.QingchangTitleFonts.all){
    const status=list.find(item=>item?.id===font.id)||{};
    titleFontUi.statuses[font.id]={...status,downloaded:font.builtIn||status.downloaded===true,downloading:false,percent:font.builtIn?100:0,error:''};
    if(font.builtIn)titleFontUi.ready.add(font.id);
  }
  await Promise.all(window.QingchangTitleFonts.all.filter(font=>!font.builtIn&&titleFontUi.statuses[font.id].downloaded).map(font=>registerTitleFont(font.index).catch(error=>{
    titleFontUi.ready.delete(font.id);
    titleFontUi.statuses[font.id]={...titleFontUi.statuses[font.id],downloaded:false,error:'本机缓存损坏，请重新下载'};
  })));
}
async function ensureTitleFont(index){
  const font=titleFontEntry(index);if(!font)throw new Error('字体编号无效');if(font.builtIn)return registerTitleFont(index);
  if(titleFontUi.ready.has(font.id))return font;
  if(!titleFontUi.statuses[font.id]?.downloaded){
    titleFontUi.statuses[font.id]={...(titleFontUi.statuses[font.id]||{}),downloading:true,percent:0,error:''};
    if(page==='titles')render();
    try{
      const result=await api.downloadTitleFont(font.id);
      titleFontUi.statuses[font.id]={...titleFontUi.statuses[font.id],downloaded:true,downloading:false,percent:100,error:'',source:result?.source||''};
    }catch(error){
      titleFontUi.statuses[font.id]={...titleFontUi.statuses[font.id],downloading:false,error:error.message||'下载失败'};
      throw error;
    }
  }
  return registerTitleFont(index);
}
async function selectTitleFont(index){
  const font=titleFontEntry(index);if(!font)return toast('这个字体已经不存在',true);
  try{
    await ensureTitleFont(index);
    const title=ensureTitleSettings(state.settings.title);title.font=font.index;persist();
    if(page==='titles'){render();await drawTitle();}
    toast(font.builtIn?`已切换为${font.name}`:`${font.name}已下载并应用`);
  }catch(error){
    if(page==='titles')render();
    toast(`字体没有下载成功：${error.message}`,true);
  }
}
function applyTitleColorPreset(presetId){
 const preset=(typeof TITLE_PRESETS!=='undefined'?TITLE_PRESETS:[]).find(item=>item.id===presetId);
 if(!preset)return toast('这个配色预设已经不存在了',true);
 const title=ensureTitleSettings(state.settings.title);
 title.colors=presetColors(preset,Array.from(title.text||'').length);
 title.fillColor=preset.colors?.[0]||title.fillColor;
 if(preset.outlineColor)title.outlineColor=preset.outlineColor;
 if(Number.isFinite(preset.outline))title.outline=preset.outline;
 if(typeof preset.shadowEnabled==='boolean')title.shadowEnabled=preset.shadowEnabled;
 if(preset.shadowColor)title.shadowColor=preset.shadowColor;
 persist();
 drawTitle();
 toast(`已套用「${preset.name}」配色`);
}
function resetTitleStyle(){
 const title=ensureTitleSettings(state.settings.title);
 Object.assign(title,{font:0,size:88,spacing:10,weight:900,italic:false,underline:false,align:'center',lineHeight:120,x:50,y:50,rotation:0,opacity:100,fillColor:'#2869e8',outline:0,outlineColor:'#172033',shadowEnabled:false,shadowColor:'#172033',shadowBlur:12,shadowX:4,shadowY:6,colors:[],charStyles:[]});
 persist();
 render();
 toast('标题样式已复位，文字内容保留');
}
function renderSetup() {
  const s = state.settings.setup;
  const tabs=`<div class="optimization-tabs" role="tablist" aria-label="开播检查工具">${[['plan','开播方案'],['filters','直播画面滤镜'],['sound','声音诊断'],['network','网络诊断']].map(([key,label])=>`<button class="optimization-tab ${setupToolTab===key?'is-active':''}" role="tab" aria-selected="${setupToolTab===key}" data-act="preflight-tab" data-tool="${key}">${label}</button>`).join('')}</div>`;
  if(setupToolTab==='filters')return `${heading('STREAM FILTER','直播画面滤镜','预览并导出调色文件，由直播伴侣应用到游戏素材。')}${streamFilterPage.render()}`;
  if(setupToolTab!=='plan')return preflightPage.render(setupToolTab);
  const restoreAction = s.obsBackup ? `<button class="btn" data-act="restore-obs">恢复备份的 OBS 画质</button>` : '';
  return `${heading('STREAM SETUP & FILTERS', '开播方案', '读取本机配置与网络建议，按所用直播软件核对推流设置。', restoreAction)}
    <div class="grid two">
      <section class="card">
        <div class="card-head"><div><h2>开播前检查</h2><p>硬件信息本机读取；测速需手动点击并向 Cloudflare 发送测试数据。</p></div><button class="btn" data-act="speed-test">测速上行</button></div>
        <div class="grid half" id="system-info">
          <div class="metric"><div class="metric-label">处理器线程</div><div class="metric-value" style="font-size:19px" data-hw="cpu">读取中</div></div>
          <div class="metric"><div class="metric-label">内存</div><div class="metric-value" style="font-size:19px" data-hw="memory">读取中</div></div>
        </div>
        <div class="notice${QingchangPreflightModel.uploadAssessment(s.lastUploadMbps,s.lastUploadAt).level==='green' ? ' green' : s.lastUploadMbps ? ' warn' : ''}" style="margin-top:12px" data-speed-status>${s.lastUploadMbps ? `<strong>${esc(QingchangPreflightModel.uploadAssessment(s.lastUploadMbps,s.lastUploadAt).title)}</strong><br>${esc(QingchangPreflightModel.uploadAssessment(s.lastUploadMbps,s.lastUploadAt).detail)} 最近一次下载约 ${Number(s.lastDownloadMbps || 0).toFixed(1)} Mbps。` : '点击“测速上行”后运行一次测试；测速期间不发送账号、截图或其他产品数据。测速服务会看到这次请求的公网 IP。'}</div>
        <div class="field" style="margin-top:15px"><label>推流方式</label><select data-setup="mode"><option value="douyin" ${s.mode==='douyin'?'selected':''}>抖音直播伴侣</option><option value="obs" ${s.mode==='obs'?'selected':''}>OBS Studio</option></select></div>
        <div class="field" style="margin-top:12px"><label>电脑与网络档位</label><select data-setup="profile"><option value="stable" ${s.profile==='stable'?'selected':''}>稳定优先 · 720p / 30 FPS</option><option value="balanced" ${s.profile==='balanced'?'selected':''}>流畅均衡 · 1080p / 60 FPS（建议实测）</option><option value="quality" ${s.profile==='quality'?'selected':''}>画质优先 · 1080p / 60 FPS（需较强硬件）</option></select></div>
        <div id="obs-config" class="${s.mode==='obs'?'':'hidden'}">
          <div class="grid half" style="margin-top:12px"><div class="field"><label>OBS WebSocket 地址</label><input data-setup="obsUrl" value="${esc(s.obsUrl || 'ws://127.0.0.1:4455')}"></div><div class="field"><label>OBS WebSocket 密码</label><input type="password" data-setup="obsPassword" value="${esc(s.obsPassword || '')}" placeholder="本机加密保存"></div></div>
          <div style="display:flex;gap:8px;margin-top:10px"><button class="btn" data-act="obs-connect">连接 OBS</button><span class="pill" data-obs-status>${obsReady?'已连接':'尚未连接'}</span></div>
        </div>
        <div id="douyin-plan" class="${s.mode==='douyin'?'':'hidden'} notice" style="margin-top:12px"><strong>抖音直播伴侣方案</strong><br>轻场提供分辨率、帧率、码率参考与操作步骤；场景切换和安全画面快捷键在直播伴侣内设置。</div>
        <div style="margin-top:13px"><button class="btn primary" data-act="apply-setup">${s.mode==='obs'?'备份当前画质并应用轻场方案':'查看直播伴侣设置清单'}</button></div>
      </section>
${s.mode==='douyin'?`<section class="card"><div class="card-head"><div><h2>直播画面滤镜</h2><p>先选预设或手动调色，再导出 LUT，由直播伴侣应用到游戏素材。</p></div></div><button class="btn primary" data-act="preflight-tab" data-tool="filters">打开滤镜编辑器</button><p class="workflow-note">支持原图对比、亮度、对比度、白平衡、阴影高光和分色调整。</p></section>`:`      <section class="card">
        <div class="card-head"><div><h2>游戏画面滤镜</h2><p>设置会作用于游戏采集源，不会覆盖标题或虚拟形象。</p></div></div>
        <div class="grid half q-filter-grid">${FILTERS.map(f=>`<div class="filter-card ${s.filter===f.id?'selected':''}" data-filter="${f.id}"><b style="font-size:12px">${f.title}</b><div class="filter-swatch ${f.cls}"></div><span style="font-size:10px;color:#95a2b0">${f.desc}</span></div>`).join('')}</div>
        <div class="field" style="margin-top:14px"><label>将滤镜应用到 OBS 游戏采集源</label><div class="grid half"><select id="obs-scene"><option>先连接 OBS 读取场景</option></select><select id="obs-source"><option>选择游戏采集源</option></select></div><button class="btn" style="margin-top:9px" data-act="apply-filter">应用所选滤镜</button><small>OBS 连接后读取当前来源；若来源类型或滤镜接口不支持，轻场会显示错误，不会静默修改。</small></div>
      </section>`}
    </div>
    <section class="card" style="margin-top:15px"><div class="card-head"><div><h2>当前设置方案</h2><p>方案是建议起点，开播前先确认平台支持、网络速度和实际画面。</p></div><span class="pill blue">${s.mode==='obs'?'OBS Studio':'抖音直播伴侣'}</span></div>${renderSetupPlan()}</section>`;
}
function renderSetupPlan() { const p=state.settings.setup.profile;const up=Number(state.settings.setup.lastUploadMbps)||0;const cap=p==='stable'?3500:p==='quality'?8000:6000;const rate=up?`建议不高于 ${Math.min(cap,Math.floor(up*600))} Kbps`:'测速后显示建议';const conf=p==='stable'?['1280 × 720','30 FPS','H.264 软/硬件编码',rate]:p==='quality'?['1920 × 1080','60 FPS','优先硬件编码',rate]:['1920 × 1080','60 FPS','优先可用硬件编码',rate];return `<div class="grid four">${conf.map((x,i)=>`<div class="sub-card"><span class="metric-note">${['输出分辨率','帧率','编码建议','网络建议'][i]}</span><h3 style="margin:7px 0 0">${x}</h3></div>`).join('')}</div>`; }

function currentRollbackSnapshot(){
  try{
    return QingchangRollbackCenter.aggregateRollback({
      state,
      psoStatus:rollbackCenterData?.psoStatus || maintenanceStatus,
      repairStatus:rollbackCenterData?.repairStatus,
      gameSessionStatus:rollbackCenterData?.gameSessionStatus || gameSessionStatus
    });
  }catch(error){
    return {items:[],pendingCount:0,directCount:0,guidanceCount:0,empty:true,emptyTitle:'备份记录暂时无法整理，请稍后重新读取。',error:error.message};
  }
}
function vibranceRemainingSeconds(){
  if(!nvidiaVibranceStatus.previewEndsAt)return 0;
  return Math.max(0,Math.ceil((Number(nvidiaVibranceStatus.previewEndsAt)-Date.now())/1000));
}
function vibranceStatusLabel(){
  const percent=Number(nvidiaVibranceDraft)||50;
  if(nvidiaVibranceStatus.activeReason==='preview'&&nvidiaVibranceStatus.previewEndsAt){
    return `试看中 · ${percent}%（${vibranceRemainingSeconds()} 秒后自动恢复）`;
  }
  if(nvidiaVibranceStatus.activeReason==='game'||gameSessionStatus.heldTypes?.includes('nvidiaVibrance')){
    return `游戏护航中 · ${percent}%`;
  }
  if(nvidiaVibranceStatus.active)return `当前已增强 · ${nvidiaVibranceStatus.currentPercent||percent}%`;
  return `原色 50%`;
}
function renderGameSessionCard(){
  if(gameSessionStatus.recoveryReadFailed){
    return `<section class="card game-session-card" data-game-session><div class="card-head"><div><h2>开游自动护航</h2><p>${esc(gameSessionStatus.lastError)}</p></div><button class="btn sm" data-act="game-session-stop" ${gameSessionActionBusy?'disabled':''}>重新读取并还原</button></div></section>`;
  }
  const config=gameSessionStatus.config||{};
  const enabled=gameSessionStatus.enabled===true;
  const active=gameSessionStatus.state==='active';
  const heldCount=Array.isArray(gameSessionStatus.held)?gameSessionStatus.held.length:0;
  const statusText=!enabled?'未开启':active?`护航中 · 已接管 ${heldCount} 项`:'待命中 · 等待进入三角洲';
  const statusTone=active?'green':enabled?'blue':'';
  const vibranceAvailable=nvidiaVibranceStatus.supported===true;
  const vibranceHeld=gameSessionStatus.heldTypes?.includes('nvidiaVibrance');
  const itemRow=(type,title,detail,checked,disabled=false,extra='')=>`<div class="game-session-option${disabled?' is-unavailable':''}" data-game-session-option="${type}">
    <div class="game-session-option-copy"><b>${esc(title)}</b><small>${esc(detail)}</small>${extra}</div>
    <label class="settings-switch"><input type="checkbox" data-game-session-item="${type}" ${checked?'checked':''} ${!enabled||disabled||gameSessionActionBusy?'disabled':''}><span class="settings-switch-track" aria-hidden="true"></span><span class="settings-switch-text">${checked?'开启':'关闭'}</span></label>
  </div>`;
  const backgroundExtra=gameSessionStatus.backgroundConfigured?'':'<button class="text-action" data-act="game-session-choose-background">去选后台程序</button>';
  return `<section class="card game-session-card" data-game-session>
    <header class="game-session-head">
      <div class="game-session-heading"><span class="game-session-pulse ${active?'is-active':enabled?'is-waiting':''}" aria-hidden="true"></span><div><h2>开游自动护航</h2><p>平时不动你的电脑，检测到《三角洲行动》启动后自动接管，退出游戏自动恢复原状。</p></div></div>
      <div class="game-session-master"><span class="pill ${statusTone}" data-game-session-status>${statusText}</span><label class="settings-switch"><input type="checkbox" data-game-session-master ${enabled?'checked':''} ${gameSessionActionBusy?'disabled':''}><span class="settings-switch-track" aria-hidden="true"></span><span class="settings-switch-text">${enabled?'已开启':'总开关'}</span></label></div>
    </header>
    ${active?`<div class="game-session-now"><div><b>本次已生效</b><span>${heldCount?gameSessionStatus.held.map(item=>`<i class="${item.type==='nvidiaVibrance'?'warm':''}">${esc(item.type==='nvidiaVibrance'?`${item.label} ${nvidiaVibranceDraft}%`:item.label)}</i>`).join(''):'正在检查可用的自动项目'}</span></div><button class="btn sm" data-act="game-session-stop" ${gameSessionActionBusy?'disabled':''}>提前结束本次护航并还原</button></div>`:''}
    ${gameSessionStatus.notices?.length?`<div class="game-session-feedback is-notice">${gameSessionStatus.notices.map(esc).join('<br>')}</div>`:''}
    ${gameSessionStatus.errors?.length?`<div class="game-session-feedback is-error">${gameSessionStatus.errors.map(esc).join('<br>')}</div>`:''}
    <div class="qc-collapse game-session-options${enabled?' is-open':''}" aria-hidden="${!enabled}"><div>
      <div class="game-session-options-head"><span>自动接管项目</span><small>某一项不可用或失败，不会影响其他项目</small></div>
      ${itemRow('powerPlan','高性能电源','进入游戏切到高性能；笔记本使用电池时自动跳过。',config.powerPlan!==false)}
      ${itemRow('backgroundThrottle','后台资源让位','只让已选的后台程序暂时让出资源；你原本手动开启的不会被误关。',config.backgroundThrottle!==false,false,backgroundExtra)}
      ${itemRow('preventSleep','对局防息屏','护航期间保持屏幕常亮，退出游戏后立即结束。',config.preventSleep!==false)}
      ${vibranceAvailable?itemRow('nvidiaVibrance',`画面色彩增强 · ${Number(config.vibrancePercent)||75}%`,'进入游戏自动增强色彩，退出游戏恢复桌面原色。',config.nvidiaVibrance!==false,vibranceHeld):''}
    </div></div>
  </section>`;
}
function renderNvidiaVibranceCard(){
  if(nvidiaVibranceStatus.recoveryReadFailed){
    return `<section class="card nvidia-vibrance-card" data-nvidia-vibrance><div class="card-head"><div><h2>画面色彩增强</h2><p>${esc(nvidiaVibranceStatus.lastError)}</p></div><button class="btn sm" data-act="nvidia-vibrance-preview" ${nvidiaVibranceActionBusy?'disabled':''}>重新读取并还原</button></div></section>`;
  }
  if(nvidiaVibranceStatus.supported===false){
    return `<section class="card nvidia-vibrance-card is-unavailable" data-nvidia-vibrance><div class="nvidia-vibrance-empty"><span aria-hidden="true">○</span><div><h2>画面色彩增强（数字震动）</h2><p>${esc(nvidiaVibranceStatus.reason||'当前电脑未检测到支持色彩增强的 NVIDIA 显示输出')}</p></div></div></section>`;
  }
  if(nvidiaVibranceStatus.supported==null){
    return `<section class="card nvidia-vibrance-card is-loading" data-nvidia-vibrance><div class="nvidia-vibrance-empty"><span class="nvidia-vibrance-spinner" aria-hidden="true"></span><div><h2>画面色彩增强（数字震动）</h2><p>正在检查本机 NVIDIA 显示输出…</p></div></div></section>`;
  }
  const percent=Math.max(50,Math.min(100,Number(nvidiaVibranceDraft)||50));
  const previewActive=nvidiaVibranceStatus.activeReason==='preview'&&vibranceRemainingSeconds()>0;
  const gameHeld=gameSessionStatus.heldTypes?.includes('nvidiaVibrance')||nvidiaVibranceStatus.activeReason==='game';
  const locked=nvidiaVibranceActionBusy||gameHeld;
  return `<section class="card nvidia-vibrance-card" data-nvidia-vibrance>
    <div class="card-head nvidia-vibrance-head"><div><h2>画面色彩增强（数字震动）</h2><p>桌面保持舒适原色，进入三角洲时再由开游自动护航增强。数字越大，颜色越浓。</p></div><span class="pill ${nvidiaVibranceStatus.activeReason==='game'||gameHeld?'green':previewActive?'blue':''}" data-vibrance-status-label>${esc(vibranceStatusLabel())}</span></div>
    <div class="nvidia-vibrance-body">
      <div class="nvidia-vibrance-presets" aria-label="高频色彩档位">
        ${[[50,'原色'],[65,'通透'],[75,'浓郁']].map(([value,label])=>`<button class="nvidia-vibrance-preset${percent===value?' is-selected':''}" data-act="nvidia-vibrance-preset" data-value="${value}" ${locked?'disabled':''}><span>${label}</span><b>${value}%</b></button>`).join('')}
      </div>
      <div class="nvidia-vibrance-slider-row">
        <div class="nvidia-vibrance-slider-copy"><span>精确强度</span><b data-vibrance-value>${percent}%</b></div>
        <input type="range" min="50" max="100" step="1" value="${percent}" data-nvidia-vibrance-range aria-label="色彩增强强度" style="--vibrance-progress:${(percent-50)*2}%" ${locked?'disabled':''}>
        <div class="nvidia-vibrance-scale"><span>原色</span><span>浓郁</span></div>
      </div>
    </div>
    <div class="nvidia-vibrance-actions">
      <button class="btn ${previewActive?'':'primary'}" data-act="nvidia-vibrance-preview" ${locked&&!previewActive?'disabled':''}>${previewActive?`立即恢复原色 · ${vibranceRemainingSeconds()} 秒`:'试看 5 秒效果'}</button>
      <span>${gameHeld?'退出游戏或结束本次护航后，桌面会自动恢复原色。':'试看结束会自动恢复；所选强度会用于下次开游自动护航。'}</span>
    </div>
    <p class="nvidia-vibrance-hint">建议配合“开游自动护航”使用：平时桌面保持舒适原色，进入《三角洲行动》自动增强色彩，退出游戏自动恢复。</p>
  </section>`;
}
function nvidiaBackupPath(value){
  if(typeof value==='string')return value;
  return String(value?.file||value?.path||'').trim();
}
function nvidiaPresetLabel(value){
  return value==='performance'?'性能优先':'清晰流畅';
}
function nvidiaModelLabel(value){
  return {off:'关闭模型覆盖',C:'C 模型',J:'J 模型',K:'K 模型',L:'L 模型',M:'M 模型'}[value]||'K 模型';
}
function nvidiaResultSummary(result,config){
  const preset=result?.preset||config.nvidiaPreset||'clarity';
  const model=result?.model||config.nvidiaModel||'K';
  const dlaa=result?.dlaa??config.nvidiaDlaa===true;
  return `NVIDIA 驱动（${nvidiaPresetLabel(preset)}） + ${nvidiaModelLabel(model)}${dlaa?' + DLAA':''}`;
}
function nvidiaResultTone(result){
  if(result?.status==='verified')return {tone:'green',label:'已写入并核验 ✓'};
  if(result?.status==='restored')return {tone:'green',label:'已恢复原配置 ✓'};
  if(result?.status==='imported-unverified')return {tone:'orange',label:'已提交导入 · 待复核'};
  if(result?.status==='failed')return {tone:'red',label:'应用未完成'};
  return {tone:'',label:'尚未应用'};
}
function renderNvidiaDlssCard(){
  if(nvidiaDlssStatus.supported===false){
    return `<section class="card nvidia-dlss-card is-unavailable" data-nvidia-dlss><div class="nvidia-dlss-empty"><span aria-hidden="true">○</span><div><h2>NVIDIA 驱动与 DLSS</h2><p>${esc(nvidiaDlssStatus.reason||'这台电脑没有检测到可用的 NVIDIA 驱动，当前不需要显示相关设置。')}</p></div></div></section>`;
  }
  if(nvidiaDlssStatus.supported==null){
    return `<section class="card nvidia-dlss-card is-loading" data-nvidia-dlss><div class="nvidia-dlss-empty"><span class="nvidia-dlss-spinner" aria-hidden="true"></span><div><h2>NVIDIA 驱动与 DLSS</h2><p>正在只读检查 NVIDIA 驱动和《三角洲行动》安装位置…</p></div></div></section>`;
  }
  const config=state.settings.optimization||{};
  const preset=config.nvidiaPreset||(state.role==='主播'?'clarity':'performance');
  const model=config.nvidiaModel||'K';
  const dlaa=config.nvidiaDlaa===true;
  const game=nvidiaDlssStatus.executable||config.nvidiaGame||optimizationInfo?.gamePath||'';
  const backup=nvidiaBackupPath(config.nvidiaBackup);
  const result=nvidiaDlssStatus.result||config.nvidiaLastApply||null;
  const resultTone=nvidiaResultTone(result);
  const resultSummary=nvidiaResultSummary(result,config);
  const resultComplete=result?.verified===true;
  const phase=nvidiaDlssStatus.phaseMessage||'';
  const phasePercent=Number(nvidiaDlssStatus.percent)||0;
  const presetChoices=[
    ['clarity','清晰流畅 · 主播','远景更清楚，文字更稳'],
    ['performance','性能优先 · 陪玩','减少拖影，给帧数留余量']
  ];
  const models=[
    ['K','推荐','均衡清晰'],
    ['J','初代锐度','喜欢经典锐度'],
    ['L','新一代','抗拖影更干净'],
    ['M','偏性能','兼顾清晰与高帧'],
    ['C','经典','旧驱动习惯'],
    ['off','关闭','完全交给游戏']
  ];
  return `<section class="card nvidia-dlss-card" data-nvidia-dlss>
    <header class="nvidia-dlss-head">
      <div><h2>NVIDIA 驱动与 DLSS</h2><p>轻场自动找到游戏并写入所选画面方案；每次应用前先备份，完成后再自动回读核验。</p></div>
      <span class="pill ${resultTone.tone}" data-nvidia-result-label>${esc(resultTone.label)}</span>
    </header>
    <div class="nvidia-game-status ${game?'is-found':'is-missing'}" data-nvidia-game-status>
      <span class="nvidia-game-dot" aria-hidden="true"></span>
      <div><b>${game?(nvidiaDlssStatus.sourceLabel==='手动选择'?'已选择《三角洲行动》':'已自动找到《三角洲行动》'):'还没有找到《三角洲行动》'}</b><small title="${esc(game)}">${game?esc(game):'先启动游戏，或点右侧按钮手动选择游戏程序。'}</small></div>
      <button class="text-action" data-act="select-nvidia-game">${game?'更换':'手动选择'}</button>
      ${!game&&!nvidiaDlssStatus.detecting?'<button class="text-action" data-act="detect-nvidia-game">重新查找</button>':''}
    </div>
    <div class="nvidia-dlss-section">
      <div class="nvidia-dlss-section-head"><b>驱动方案</b><small>按主要用途选择，之后仍可在同一位置更换</small></div>
      <div class="nvidia-preset-choices" role="radiogroup" aria-label="NVIDIA 驱动方案">
        ${presetChoices.map(([value,title,detail])=>`<button class="nvidia-preset-choice${preset===value?' is-selected':''}" data-act="nvidia-preset-choice" data-value="${value}" role="radio" aria-checked="${preset===value}"><span>${title}</span><small>${detail}</small></button>`).join('')}
      </div>
    </div>
    <div class="nvidia-dlss-section">
      <div class="nvidia-dlss-section-head"><b>DLSS 超分辨率模型</b><small>K 模型适合大多数电脑；不确定时保持推荐</small></div>
      <div class="nvidia-model-grid" role="radiogroup" aria-label="DLSS 超分辨率模型">
        ${models.map(([value,tag,detail])=>`<button class="nvidia-model-choice${model===value?' is-selected':''}" data-act="nvidia-model-choice" data-value="${value}" role="radio" aria-checked="${model===value}"><span><b>${value==='off'?'关闭':value+' 模型'}</b>${tag==='推荐'?'<i>推荐</i>':''}</span><small>${detail}</small></button>`).join('')}
      </div>
      <button class="nvidia-dlaa-row${dlaa?' is-on':''}" data-act="nvidia-dlaa-toggle" aria-pressed="${dlaa}">
        <span><b>强制 DLAA 原生抗锯齿</b><small>不降分辨率，画面最锐利；帧数富余时推荐</small></span>
        <span class="nvidia-dlaa-switch" aria-hidden="true"><i></i></span>
      </button>
    </div>
    <div class="nvidia-dlss-progress qc-collapse${phase?' is-open':''}" data-nvidia-phase-wrap aria-hidden="${!phase}"><div>
      <div class="nvidia-dlss-progress-copy"><span>${esc(phase||'准备就绪')}</span><b data-nvidia-progress-label>${phasePercent?phasePercent+'%':''}</b></div>
      <div class="nvidia-dlss-progress-track"><i data-nvidia-progress style="transform:scaleX(${Math.max(0,Math.min(100,phasePercent))/100})"></i></div>
    </div></div>
    <div class="nvidia-dlss-actions">
      <button class="btn primary nvidia-dlss-apply" data-act="apply-nvidia-preset" ${!game||nvidiaDlssBusy?'disabled':''}>${nvidiaDlssBusy?'正在处理…':'备份并应用到驱动'}</button>
      ${backup?`<button class="btn quiet" data-act="restore-nvidia-preset" ${nvidiaDlssBusy?'disabled':''}>恢复原驱动配置</button>`:''}
      <button class="text-action" data-act="open-nvidia-app">打开 NVIDIA App</button>
      ${result&&!resultComplete?`<button class="text-action" data-act="recheck-nvidia-preset" ${nvidiaDlssBusy?'disabled':''}>重新回读核验</button>`:''}
    </div>
    ${result?`<div class="nvidia-verification qc-collapse is-open is-${esc(resultTone.tone||'blue')}" data-nvidia-verification aria-hidden="false"><div>
      <span class="nvidia-verification-icon" aria-hidden="true">${resultComplete?'✓':result.status==='failed'?'!':'…'}</span>
      <div><b>${esc(resultTone.label)}</b><p>${esc(result.message||resultSummary)}</p><small>${esc(resultSummary)}${result.at?` · ${new Date(result.at).toLocaleTimeString('zh-CN',{hour12:false})}`:''}</small></div>
      ${backup?`<button class="text-action" data-act="open-nvidia-backup">定位备份</button>`:''}
    </div></div>`:''}
  </section>`;
}
function renderPcCheckupCard(){
  const labels={ok:'正常',warn:'建议处理',unknown:'未读到'};
  const report=pcCheckupReport;
  const issues=report?(report.items||[]).filter(item=>item.status!=='ok'):[];
  const healthy=report?(report.items||[]).filter(item=>item.status==='ok'):[];
  const summary=report?`${report.okCount} 项正常，${report.warnCount} 项建议处理${report.unknownCount?`，${report.unknownCount} 项未读到`:''}`:'7 项只读检查，约 3 秒完成';
  const checkedTime=report?new Date(report.checkedAt).toLocaleTimeString('zh-CN',{hour12:false}):'';
  let itemIndex=0;
  const itemAttrs=()=>`style="--checkup-index:${itemIndex++}"`;
  return `<section class="card pc-checkup-card" id="pc-checkup" data-pc-checkup>
    <header class="pc-checkup-card-head">
      <div><h2>游戏前电脑体检</h2><p>${report?'只读检查完成；未读写游戏文件。':'7 项只读检查，约 3 秒完成。不会修改注册表或系统设置。'}</p>${report?`<b class="pc-checkup-verdict" data-pc-checkup-summary>${esc(summary)}</b>`:''}</div>
      <div class="pc-checkup-card-actions">${report?`<span>上次体检 ${checkedTime}</span><button class="btn sm" data-act="pc-checkup-run" ${pcCheckupBusy?'disabled':''}>重新体检</button>`:'<span class="pill blue">只读检测</span>'}</div>
    </header>
    ${pcCheckupError?`<div class="notice warn">${esc(pcCheckupError)}</div>`:''}
    ${pcCheckupBusy?`<div class="pc-checkup-loading" aria-live="polite"><div class="pc-checkup-loading-copy"><span></span><div><b>正在读取这台电脑…</b><small>刷新率、游戏模式、录屏、空间、供电、内存和显卡会并行检查。</small></div></div><div class="pc-checkup-skeleton" aria-hidden="true">${Array.from({length:6},()=>'<i></i>').join('')}</div></div>`:''}
    ${!report&&!pcCheckupBusy?`<div class="pc-checkup-intro"><div><b>先花 3 秒看看影响游戏和直播的关键项</b><p>只读取本机现状；结果会告诉你哪些可以直接在轻场处理。</p></div><button class="btn primary" data-act="pc-checkup-run">开始 3 秒体检</button></div>`:''}
    ${report&&!pcCheckupBusy?`<div class="pc-checkup-results" aria-live="polite">
      ${issues.length?`<section class="pc-checkup-issue-group" aria-label="建议处理"><div class="pc-checkup-group-title"><h3>建议处理</h3><span>${issues.length} 项</span></div><div class="pc-checkup-issues${issues.length===1?' is-single':''}">${issues.map(item=>`<article class="pc-checkup-item is-${item.status}" data-checkup-item="${esc(item.id)}" ${itemAttrs()}>
        <div class="pc-checkup-item-head"><span class="pc-checkup-dot" aria-hidden="true"></span><b>${esc(item.title)}</b><span>${labels[item.status]||'未读到'}</span></div>
        <strong>${esc(item.currentValue)}</strong><p>${esc(item.summary)}</p>
        ${item.actionLabel?`<div class="pc-checkup-item-actions"><button class="btn sm primary" data-act="pc-checkup-action" data-target="${esc(item.actionTarget||'')}" data-checkup-id="${esc(item.id)}">${esc(item.actionLabel)}</button></div>`:''}
      </article>`).join('')}</div></section>`:''}
      ${healthy.length?`<section class="pc-checkup-ok-group" aria-label="运行正常"><div class="pc-checkup-group-title"><h3>运行正常</h3><span>${healthy.length} 项</span></div><div class="pc-checkup-ok-list">${healthy.map(item=>`<article class="pc-checkup-ok-row" data-checkup-item="${esc(item.id)}" ${itemAttrs()}>
        <span class="pc-checkup-dot" aria-hidden="true"></span><div class="pc-checkup-ok-main"><div><b>${esc(item.title)}</b><span>正常</span></div><strong>${esc(item.currentValue)}</strong></div><p>${esc(item.summary)}</p>
      </article>`).join('')}</div></section>`:''}
    </div>`:''}
  </section>`;
}
function renderRollbackCenter(){
  const snapshot=currentRollbackSnapshot(),bulk=QingchangRollbackCenter.bulkSystemPowerItems(snapshot);
  const sourceError=[rollbackCenterData?.psoStatus?.error,rollbackCenterData?.repairStatus?.error,rollbackCenterData?.gameSessionStatus?.lastError].filter(Boolean).join('；');
  return `<div class="optimization-panel rollback-center" role="tabpanel" data-rollback-center>
    <section class="card rollback-promise"><div><span class="rollback-shield" aria-hidden="true">✓</span><div><h2>所有改动，都留好回头路</h2><p>轻场所有改动都会先保存原值，可随时在这里查看并恢复。</p></div></div></section>
    ${rollbackCenterError||sourceError?`<div class="notice warn">${esc(rollbackCenterError||sourceError)}</div>`:''}
    <div class="rollback-summary"><div><strong>${snapshot.pendingCount}</strong><span>项可恢复记录</span></div><div><strong>${snapshot.directCount}</strong><span>项可在轻场直接恢复</span></div><div><strong>${snapshot.guidanceCount}</strong><span>项需打开文件查看指引</span></div><button class="btn rollback-bulk-restore" data-act="rollback-restore-system" ${!bulk.length||optimizationApplying?'disabled':''}>一键恢复所有系统与电源设置</button></div>
    ${snapshot.items.length?`<div class="rollback-list">${snapshot.items.map(item=>`<div class="rollback-item-shell" data-rollback-shell="${esc(item.id)}"><article class="rollback-item" data-rollback-item="${esc(item.id)}">
      <div class="rollback-category">${esc(item.category)}</div>
      <div class="rollback-copy"><h3>${esc(item.title)}</h3><p>${esc(item.detail)}</p><small>${esc(QingchangRollbackCenter.formatUpdatedAt(item.updatedAt))}</small></div>
      <button class="btn sm ${item.canRestoreDirectly?'':'quiet'}" data-act="rollback-restore" data-id="${esc(item.id)}">${item.canRestoreDirectly?'恢复此项':'打开备份文件'}</button>
    </article></div>`).join('')}</div>`:`<div class="rollback-empty" role="status"><span aria-hidden="true">✓</span><div><h3>${esc(snapshot.emptyTitle)}</h3><p>之后在优化、显卡、缓存或掉帧修复中产生的备份，会自动汇总到这里。</p></div></div>`}
    <p class="rollback-boundary">“一键恢复”只处理轻场的系统设置与电源计划。游戏着色器缓存、显卡配置、显卡名称和掉帧修复需要逐项恢复，并遵守“先退出游戏 / Steam”的提示。</p>
  </div>`;
}
function flashOptimizationTarget(selector){
  requestAnimationFrame(()=>{
    const node=$(selector);
    if(!node)return;
    node.classList.add('rollback-target-highlight');
    node.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'center'});
    setTimeout(()=>node.classList.remove('rollback-target-highlight'),1200);
  });
}
function waitForUi(ms){return new Promise(resolve=>setTimeout(resolve,ms));}
function animatePcCheckupResults(){
  if(!pcCheckupRevealPending||page!=='optimize')return;
  pcCheckupRevealPending=false;
  requestAnimationFrame(()=>{
    document.querySelectorAll('[data-pc-checkup] [data-checkup-item]').forEach((node,index)=>{
      QingchangMotion.settle(node,{duration:200,delay:Math.min(index*8,48)});
    });
  });
}
function animatePcCheckupFix(itemId){
  if(page!=='optimize')return;
  requestAnimationFrame(()=>{
    const item=document.querySelector(`[data-checkup-item="${itemId}"]`);
    if(item&&!QingchangMotion.reduced()&&item.animate){
      item.animate([
        {backgroundColor:'#fffdf9',borderColor:'#f1e4cf'},
        {backgroundColor:'#fbfefc',borderColor:'#deeee7'}
      ],{duration:200,easing:QingchangMotion.EASE_APPLE});
    }
    QingchangMotion.springPop(item?.querySelector('.pc-checkup-dot'));
    QingchangMotion.valuePulse(document.querySelector('[data-pc-checkup-summary]'));
    QingchangMotion.valuePulse(document.querySelector('[data-rollback-count]'));
  });
}
async function handlePcCheckupTarget(target,itemId='',button=null){
  try{
    const fixMap={
      'checkup:apply-game-mode':['gameMode','Windows 游戏模式已开启'],
      'checkup:apply-capture':['capture','Windows 后台录屏已关闭'],
      'checkup:apply-power':['power','已切换到高性能电源计划']
    };
    if(fixMap[target]){
      if(pcCheckupBusy)return;
      button?.classList.add('q-action-pending');
      button?.setAttribute('aria-busy','true');
      const [kind,message]=fixMap[target];
      const applied=kind==='power'
        ? await applyPerformancePower(false,{deferRender:true,quiet:true})
        : await applyOptimizationTweak(kind,{deferRender:true,quiet:true});
      if(!applied)return;
      await runPcCheckup({silentRefresh:true,transitionId:itemId,successMessage:message});
      return;
    }
    if(target==='windows-display'){await api.openWindowsDisplaySettings();return;}
    if(['maintenance:background','maintenance:storage'].includes(target)){
      page='optimize';optimizationEntry='optimize';optimizationTab='maintenance';maintenanceView=target==='maintenance:storage'?'cache':'background';render();
      refreshMaintenance();flashOptimizationTarget(maintenanceView==='cache'?'.cache-workspace':'.background-workspace');
      return;
    }
    if(target==='optimization:nvidia'){page='optimize';optimizationEntry='optimize';optimizationTab='nvidia';render();loadOptimizationInfo();return;}
  }catch(error){toast(error.message,true);}
}
async function runPcCheckup({silentRefresh=false,transitionId='',successMessage=''}={}){
  if(pcCheckupBusy)return;
  pcCheckupBusy=true;pcCheckupError='';
  if(!silentRefresh&&page==='optimize')render();
  let completed=false;
  try{pcCheckupReport=await api.pcCheckup();completed=true;}
  catch(error){pcCheckupError=error.message||'电脑体检未完成，请稍后重试';toast(pcCheckupError,true);}
  finally{
    pcCheckupBusy=false;
    if(page==='optimize'){
      pcCheckupRevealPending=!silentRefresh&&completed;
      pcCheckupTransitionId=silentRefresh&&completed?transitionId:'';
      render();
      requestAnimationFrame(()=>{
        animatePcCheckupResults();
        if(pcCheckupTransitionId){const id=pcCheckupTransitionId;pcCheckupTransitionId='';animatePcCheckupFix(id);}
      });
    }
  }
  if(completed&&silentRefresh&&successMessage)toast(successMessage);
  return completed;
}
function applyGameSessionStatus(value){
  if(!value||typeof value!=='object')return;
  const previousSignature=JSON.stringify({
    enabled:gameSessionStatus.enabled,
    state:gameSessionStatus.state,
    held:gameSessionStatus.heldTypes,
    notices:gameSessionStatus.notices,
    errors:gameSessionStatus.errors,
    config:gameSessionStatus.config,
    backgroundConfigured:gameSessionStatus.backgroundConfigured
  });
  gameSessionStatus={...gameSessionStatus,...value};
  if(Number(value.config?.vibrancePercent)>=50){
    nvidiaVibranceDraft=Number(value.config.vibrancePercent);
  }
  const nextSignature=JSON.stringify({
    enabled:gameSessionStatus.enabled,
    state:gameSessionStatus.state,
    held:gameSessionStatus.heldTypes,
    notices:gameSessionStatus.notices,
    errors:gameSessionStatus.errors,
    config:gameSessionStatus.config,
    backgroundConfigured:gameSessionStatus.backgroundConfigured
  });
  if(previousSignature!==nextSignature&&page==='optimize'&&['overview','nvidia','rollback'].includes(optimizationTab)&&!appBackgroundMode)render();
}
function applyNvidiaVibranceStatus(value){
  if(!value||typeof value!=='object')return;
  nvidiaVibranceStatus={...nvidiaVibranceStatus,...value};
  if(!value.activeReason&&!value.active)nvidiaVibranceDraft=Number(gameSessionStatus.config?.vibrancePercent)||nvidiaVibranceDraft;
  if(page==='optimize'&&optimizationTab==='nvidia'&&!appBackgroundMode)render();
}
function paintNvidiaVibranceDraft(value){
  const percent=Math.max(50,Math.min(100,Math.round(Number(value)||50)));
  nvidiaVibranceDraft=percent;
  const range=$('[data-nvidia-vibrance-range]');
  if(range){
    range.value=String(percent);
    range.style.setProperty('--vibrance-progress',`${(percent-50)*2}%`);
  }
  const label=$('[data-vibrance-value]');
  if(label)label.textContent=`${percent}%`;
  document.querySelectorAll('[data-act="nvidia-vibrance-preset"]').forEach(button=>button.classList.toggle('is-selected',Number(button.dataset.value)===percent));
}
async function configureGameSession(change,button=null,success=''){
  if(gameSessionActionBusy)return false;
  gameSessionActionBusy=true;
  button?.classList.add('q-action-pending');
  button?.setAttribute('aria-busy','true');
  try{
    gameSessionStatus=await api.configureGameSession(change);
    if(success)toast(success);
    QingchangMotion.valuePulse(document.querySelector('[data-game-session-status]'));
    return true;
  }catch(error){toast(error.message||'游戏护航设置未保存',true);return false;}
  finally{gameSessionActionBusy=false;button?.classList.remove('q-action-pending');button?.removeAttribute('aria-busy');if(page==='optimize')render();}
}
async function chooseNvidiaVibrance(percent,button=null){
  if(nvidiaVibranceActionBusy)return;
  const value=Math.max(50,Math.min(100,Math.round(Number(percent)||50)));
  paintNvidiaVibranceDraft(value);
  if(gameSessionStatus.heldTypes?.includes('nvidiaVibrance')||nvidiaVibranceStatus.activeReason==='game'){
    await configureGameSession({vibrancePercent:value},button,'已保存为下次开游使用的色彩强度');
    return;
  }
  nvidiaVibranceActionBusy=true;
  button?.classList.add('q-action-pending');
  try{
    gameSessionStatus=await api.configureGameSession({vibrancePercent:value});
    nvidiaVibranceStatus=await api.previewNvidiaVibrance(value,5000);
    QingchangMotion.valuePulse(document.querySelector('[data-vibrance-value]'));
  }catch(error){toast(error.message||'暂时无法试看色彩效果',true);}
  finally{nvidiaVibranceActionBusy=false;button?.classList.remove('q-action-pending');if(page==='optimize'&&optimizationTab==='nvidia')render();}
}
async function toggleNvidiaVibrancePreview(button=null){
  if(nvidiaVibranceActionBusy)return;
  nvidiaVibranceActionBusy=true;
  button?.classList.add('q-action-pending');
  try{
    if(nvidiaVibranceStatus.recoveryReadFailed||nvidiaVibranceStatus.activeReason==='preview'){
      nvidiaVibranceStatus=await api.restoreNvidiaVibrance();
      toast('已恢复桌面原色');
    }else{
      nvidiaVibranceStatus=await api.previewNvidiaVibrance(nvidiaVibranceDraft,5000);
    }
  }catch(error){toast(error.message||'色彩效果暂时无法切换',true);}
  finally{nvidiaVibranceActionBusy=false;button?.classList.remove('q-action-pending');if(page==='optimize'&&optimizationTab==='nvidia')render();}
}
function paintNvidiaDlssChoices(){
  const config=state.settings.optimization||{};
  document.querySelectorAll('[data-act="nvidia-preset-choice"]').forEach(button=>{
    const selected=button.dataset.value===(config.nvidiaPreset||(state.role==='主播'?'clarity':'performance'));
    button.classList.toggle('is-selected',selected);
    button.setAttribute('aria-checked',String(selected));
  });
  document.querySelectorAll('[data-act="nvidia-model-choice"]').forEach(button=>{
    const selected=button.dataset.value===(config.nvidiaModel||'K');
    button.classList.toggle('is-selected',selected);
    button.setAttribute('aria-checked',String(selected));
  });
  const dlaa=document.querySelector('[data-act="nvidia-dlaa-toggle"]');
  if(dlaa){
    dlaa.classList.toggle('is-on',config.nvidiaDlaa===true);
    dlaa.setAttribute('aria-pressed',String(config.nvidiaDlaa===true));
  }
}
function chooseNvidiaPreset(value){
  if(!['performance','clarity'].includes(value)||nvidiaDlssBusy)return;
  const config=state.settings.optimization||= {};
  config.nvidiaPreset=value;
  delete config.nvidiaPending;
  persist();
  paintNvidiaDlssChoices();
}
function chooseNvidiaModel(value){
  if(!['off','C','J','K','L','M'].includes(value)||nvidiaDlssBusy)return;
  const config=state.settings.optimization||= {};
  config.nvidiaModel=value;
  delete config.nvidiaPending;
  persist();
  paintNvidiaDlssChoices();
}
function toggleNvidiaDlaa(){
  if(nvidiaDlssBusy)return;
  const config=state.settings.optimization||= {};
  config.nvidiaDlaa=config.nvidiaDlaa!==true;
  delete config.nvidiaPending;
  persist();
  paintNvidiaDlssChoices();
  QingchangMotion.valuePulse(document.querySelector('[data-act="nvidia-dlaa-toggle"]'));
}
async function ensureNvidiaDlssDetection(force=false){
  if(nvidiaDlssDetectionPromise)return nvidiaDlssDetectionPromise;
  if(!force&&nvidiaDlssStatus.checkedAt)return nvidiaDlssStatus;
  const config=state.settings.optimization||{};
  nvidiaDlssStatus={...nvidiaDlssStatus,detecting:true,error:''};
  nvidiaDlssDetectionPromise=api.nvidiaPresetStatus(config.nvidiaGame||'').then(value=>{
    nvidiaDlssStatus={...nvidiaDlssStatus,...value,detecting:false,error:''};
    if(value?.found&&value.executable){
      config.nvidiaGame=value.executable;
      persist();
    }
    return nvidiaDlssStatus;
  }).catch(error=>{
    nvidiaDlssStatus={
      ...nvidiaDlssStatus,
      supported:false,
      detecting:false,
      error:error.message||'NVIDIA 驱动状态暂时无法读取',
      reason:`暂时无法检查 NVIDIA 驱动：${error.message||'请稍后重试'}`
    };
    return nvidiaDlssStatus;
  }).finally(()=>{
    nvidiaDlssDetectionPromise=null;
    if(page==='optimize'&&optimizationTab==='nvidia')render();
  });
  return nvidiaDlssDetectionPromise;
}
function paintNvidiaDlssProgress(value){
  if(!value||typeof value!=='object')return;
  nvidiaDlssStatus={
    ...nvidiaDlssStatus,
    phase:String(value.stage||''),
    phaseMessage:String(value.message||''),
    percent:Math.max(0,Math.min(100,Number(value.percent)||0))
  };
  const wrap=document.querySelector('[data-nvidia-phase-wrap]');
  if(wrap){wrap.classList.add('is-open');wrap.setAttribute('aria-hidden','false');}
  const message=wrap?.querySelector('.nvidia-dlss-progress-copy > span');
  if(message)message.textContent=nvidiaDlssStatus.phaseMessage;
  const percent=wrap?.querySelector('[data-nvidia-progress-label]');
  if(percent)percent.textContent=nvidiaDlssStatus.percent?`${Math.round(nvidiaDlssStatus.percent)}%`:'';
  const bar=wrap?.querySelector('[data-nvidia-progress]');
  if(bar)bar.style.transform=`scaleX(${nvidiaDlssStatus.percent/100})`;
}
async function applyNvidiaPreset(button=null){
  if(nvidiaDlssBusy)return;
  const config=state.settings.optimization||= {};
  const options={
    preset:config.nvidiaPreset||(state.role==='主播'?'clarity':'performance'),
    model:config.nvidiaModel||'K',
    dlaa:config.nvidiaDlaa===true,
    executable:nvidiaDlssStatus.executable||config.nvidiaGame||optimizationInfo?.gamePath||''
  };
  if(!options.executable)return toast('请先选择《三角洲行动》的游戏程序',true);
  const accepted=await confirmSystemChange('备份并应用 NVIDIA 画面方案',[
    '轻场会先备份当前显卡设置，再应用所选驱动方案和 DLSS 选项。',
    '写入完成后会自动回读；只有结果一致才会显示“已写入并核验”。',
    '不会修改游戏文件；之后可随时恢复这次操作前的驱动配置。'
  ],'备份并应用');
  if(!accepted)return;
  nvidiaDlssBusy=true;
  nvidiaDlssStatus={...nvidiaDlssStatus,phase:'backup',phaseMessage:'正在备份原配置',percent:8,result:null};
  button?.classList.add('q-action-pending');
  button?.setAttribute('aria-busy','true');
  paintNvidiaDlssProgress(nvidiaDlssStatus);
  try{
    const result=await api.applyNvidiaPreset(options);
    config.nvidiaPreset=options.preset;
    config.nvidiaModel=options.model;
    config.nvidiaDlaa=options.dlaa;
    config.nvidiaGame=options.executable;
    config.nvidiaLastApply={...result,preset:options.preset,model:options.model,dlaa:options.dlaa};
    if(result?.backup){
      config.nvidiaBackup={
        file:result.backup,
        at:result.at||Date.now(),
        summary:nvidiaResultSummary(result,config)
      };
      config.nvidiaBackupAt=result.at||Date.now();
    }
    delete config.nvidiaPending;
    nvidiaDlssStatus={...nvidiaDlssStatus,result:config.nvidiaLastApply,phase:'',phaseMessage:'',percent:0};
    await saveNow();
    toast(result?.message||'NVIDIA 驱动设置已处理',result?.status==='failed');
  }catch(error){
    const result={status:'failed',message:error.message||'NVIDIA 驱动设置未完成',at:Date.now(),preset:options.preset,model:options.model,dlaa:options.dlaa};
    config.nvidiaLastApply=result;
    nvidiaDlssStatus={...nvidiaDlssStatus,result,phase:'',phaseMessage:'',percent:0};
    await saveNow().catch(()=>{});
    toast(result.message,true);
  }finally{
    nvidiaDlssBusy=false;
    button?.classList.remove('q-action-pending');
    button?.removeAttribute('aria-busy');
    if(page==='optimize'&&optimizationTab==='nvidia'){
      render();
      requestAnimationFrame(()=>{
        QingchangMotion.springPop(document.querySelector('[data-nvidia-result-label]'));
        QingchangMotion.valuePulse(document.querySelector('[data-rollback-count]'));
      });
    }
  }
}
async function recheckNvidiaPreset(button=null){
  if(nvidiaDlssBusy)return;
  const config=state.settings.optimization||{};
  const options={
    preset:config.nvidiaPreset||'clarity',
    model:config.nvidiaModel||'K',
    dlaa:config.nvidiaDlaa===true,
    executable:nvidiaDlssStatus.executable||config.nvidiaGame||''
  };
  nvidiaDlssBusy=true;
  button?.classList.add('q-action-pending');
  try{
    const verified=await api.recheckNvidiaPreset(options);
    const result={
      ...verified,
      preset:options.preset,
      model:options.model,
      dlaa:options.dlaa,
      message:verified.verified?'回读确认驱动参数与所选方案一致':'回读结果仍与所选方案不一致，可重新应用或恢复备份'
    };
    config.nvidiaLastApply=result;
    nvidiaDlssStatus={...nvidiaDlssStatus,result,phase:'',phaseMessage:'',percent:0};
    await saveNow();
    toast(result.message,!verified.verified);
  }catch(error){toast(error.message||'驱动配置暂时无法回读',true);}
  finally{
    nvidiaDlssBusy=false;
    button?.classList.remove('q-action-pending');
    if(page==='optimize'&&optimizationTab==='nvidia')render();
  }
}
async function restoreNvidiaPreset(button=null){
  if(nvidiaDlssBusy)return;
  const config=state.settings.optimization||{};
  const backup=nvidiaBackupPath(config.nvidiaBackup);
  if(!backup)return toast('没有可恢复的 NVIDIA 驱动备份',true);
  const accepted=await confirmSystemChange('恢复上次 NVIDIA 驱动配置',[
    '将把轻场应用前保存的原配置写回，并自动回读确认。',
    '恢复期间请不要让其他驱动工具同时修改 NVIDIA 设置。',
    '如果回读未一致，备份会继续保留，方便再次尝试。'
  ],'恢复原配置');
  if(!accepted)return;
  nvidiaDlssBusy=true;
  button?.classList.add('q-action-pending');
  paintNvidiaDlssProgress({stage:'restore',message:'正在恢复原驱动配置',percent:30});
  try{
    const result=await api.restoreNvidiaPreset(backup);
    const history={
      ...result,
      preset:config.nvidiaPreset||'clarity',
      model:config.nvidiaModel||'K',
      dlaa:config.nvidiaDlaa===true
    };
    config.nvidiaLastApply=history;
    if(result.verified===true){
      delete config.nvidiaBackup;
      delete config.nvidiaBackupAt;
      toast('原 NVIDIA 驱动配置已恢复并核验');
    }else{
      toast(result.message||'恢复请求已提交，但尚未完成回读核验',true);
    }
    nvidiaDlssStatus={...nvidiaDlssStatus,result:history,phase:'',phaseMessage:'',percent:0};
    await saveNow();
  }catch(error){toast(error.message||'原 NVIDIA 驱动配置未恢复',true);}
  finally{
    nvidiaDlssBusy=false;
    button?.classList.remove('q-action-pending');
    if(page==='optimize'&&optimizationTab==='nvidia')render();
  }
}
async function selectNvidiaGameProgram(){
  try{
    const file=await api.selectNvidiaGame();
    if(!file)return;
    const config=state.settings.optimization||= {};
    config.nvidiaGame=file;
    delete config.nvidiaPending;
    nvidiaDlssStatus={
      ...nvidiaDlssStatus,
      supported:true,
      found:true,
      executable:file,
      sourceLabel:'手动选择',
      checkedAt:Date.now(),
      error:'',
      reason:''
    };
    await saveNow();
    if(page==='optimize'&&optimizationTab==='nvidia')render();
  }catch(error){toast(error.message||'游戏程序暂时无法选择',true);}
}
async function stopGameSession(button=null){
  if(gameSessionActionBusy)return;
  gameSessionActionBusy=true;button?.classList.add('q-action-pending');
  try{
    gameSessionStatus=await api.stopGameSession();
    toast('本次护航已结束，自动接管的项目正在恢复');
  }catch(error){toast(error.message||'本次护航暂时无法结束',true);}
  finally{gameSessionActionBusy=false;button?.classList.remove('q-action-pending');if(page==='optimize')render();}
}
async function loadRollbackCenter(){
  if(rollbackCenterBusy)return;
  rollbackCenterBusy=true;rollbackCenterError='';if(page==='optimize'&&optimizationTab==='rollback')render();
  try{rollbackCenterData=await api.rollbackCenterStatus();}
  catch(error){rollbackCenterError=error.message||'备份记录暂时无法读取';}
  finally{rollbackCenterBusy=false;if(page==='optimize'&&optimizationTab==='rollback')render();}
}
async function animateRollbackItemRestore(id,button){
  const shell=[...document.querySelectorAll('[data-rollback-shell]')].find(node=>node.dataset.rollbackShell===id);
  if(!shell)return;
  const restoreButton=button||shell.querySelector('[data-act="rollback-restore"]');
  if(restoreButton){
    restoreButton.classList.remove('q-action-pending');
    restoreButton.removeAttribute('aria-busy');
    restoreButton.classList.add('is-restored');
    restoreButton.textContent='已恢复 ✓';
    restoreButton.disabled=true;
  }
  await waitForUi(QingchangMotion.reduced()?0:140);
  shell.classList.add('is-removing');
  await waitForUi(QingchangMotion.reduced()?0:200);
}
async function restoreRollbackItem(id,button=null){
  const snapshot=currentRollbackSnapshot(),item=snapshot.items.find(row=>row.id===id);
  if(!item)return toast('这条恢复记录已经不存在',true);
  let restored=false;
  try{
    if(['nvidia-profile','nvidia-nip'].includes(item.restoreKind)){
      const accepted=await confirmSystemChange('恢复 NVIDIA 原驱动配置',[
        '将把这次画面方案应用前的驱动配置写回本机，并自动回读确认。',
        '恢复期间请不要让其他驱动工具同时修改 NVIDIA 设置。',
        '如果回读未一致，备份会继续保留，不会假装恢复成功。'
      ],'恢复原配置');
      if(!accepted)return;
      const result=await api.restoreNvidiaPreset(item.restoreRef.file);
      if(result.verified!==true)throw new Error(result.message||'驱动配置尚未完成回读核验');
      const config=state.settings.optimization ||= {};
      delete config.nvidiaBackup;
      delete config.nvidiaBackupAt;
      config.nvidiaLastApply={...result,status:'restored',verified:true,message:'原 NVIDIA 驱动配置已恢复并核验'};
      nvidiaDlssStatus={...nvidiaDlssStatus,result:config.nvidiaLastApply};
      await saveNow();toast('原 NVIDIA 驱动配置已恢复并核验');
      restored=true;
    }
    if(item.restoreKind==='optimization-tweak'){
      const accepted=await confirmSystemChange(`恢复${item.title}`,['将把这项设置恢复到轻场应用前保存的原值。','如果其他程序在此期间修改过同一项，轻场会拒绝覆盖。'],'恢复原设置');
      if(!accepted)return;
      await api.restoreOptimization(item.restoreRef.id,item.restoreRef.before);
      const config=state.settings.optimization ||= {};
      delete config.tweakBackup?.[item.restoreRef.id];
      delete config.tweakBackupAt?.[item.restoreRef.id];
      const group=Object.entries(OPT_GROUPS).find(([,actions])=>actions.some(([key])=>key===item.restoreRef.id))?.[0];
      if(['mouse','keyboard'].includes(group))await api.syncOptimizationInput(group,true);
      optimizationInfo=null;await saveNow();toast('已恢复这项系统设置');
      restored=true;
    }else if(item.restoreKind==='power-plan'){
      restored=await restorePerformancePower({deferRender:true,quiet:true});
    }else if(item.restoreKind==='gpu-spoof'){
      restored=await restoreGpuNameOverride({deferRender:true,quiet:true});
    }else if(item.restoreKind==='pso-cache'){
      restored=await maintenanceAction('restore-cache',item.restoreRef.id,{deferRender:true,quiet:true});
    }else if(item.restoreKind==='frame-repair'){
      const accepted=await window.QingchangDialogs.confirm({title:'恢复这次修复前的文件？',message:'会恢复这次修复保存的缓存和配置。新生成的缓存会另外保留，运行库不会降级。',confirmLabel:'恢复备份',cancelLabel:'取消',danger:true});
      if(!accepted)return;
      await api.repairRestore(item.restoreRef.runId);toast('本次修复备份已恢复');restored=true;
    }else if(item.restoreKind==='game-session-item'){
      gameSessionStatus=await api.restoreGameSessionItem(item.restoreRef.type);
      toast('这项游戏护航设置已恢复');
      restored=true;
    }
    if(!restored)return;
    await animateRollbackItemRestore(id,button);
    rollbackCenterData=await api.rollbackCenterStatus();
    rollbackCenterError='';
  }catch(error){rollbackCenterError=error.message;toast(error.message,true);}
  finally{if(page==='optimize'&&optimizationTab==='rollback')render();}
}

function renderOptimizationLegacy() {
  const streamer = state.role === '主播';
  const liveMonitor=state.settings.optimization?.liveMonitor||'douyin';
  const liveMonitorControl=streamer?`<label class="live-monitor-select">直播软件<select class="select" data-live-monitor ${optimizationSampling?'disabled':''}><option value="douyin" ${liveMonitor==='douyin'?'selected':''}>抖音直播伴侣</option><option value="obs" ${liveMonitor==='obs'?'selected':''}>OBS Studio</option></select></label>`:'';
  const info = optimizationInfo;
  const nvidia = state.settings.optimization || {};
  const backup = state.settings.optimization?.previousPowerGuid;
  const powerLabel = !info ? '正在读取' : info.highPerformance ? '高性能' : info.powerGuid === '381b4222-f694-41f0-9685-ff5bb260df2e' ? '平衡' : '自定义 / 其他方案';
  const gameItems = streamer ? [
    ['fps', '游戏帧率', '把帧率上限设在电脑能稳定维持的区间，给推流编码留出余量。开播时检查游戏与直播伴侣或 OBS 是否同时掉帧。'],
    ['clarity', '画面清晰度', '先在游戏内选择目标分辨率，再比较原生画质与游戏自带的超分模式；以直播回看中的文字和暗部细节为准。'],
    ['stream', '开播前试播', '进入实际对局做一次短时试播，再按上行网速调整推流码率。直播输出滤镜仍在“开播设置与滤镜”中配置。']
  ] : [
    ['fps', '刷新率与帧率', '在 Windows 和游戏里确认显示器刷新率一致。帧率上限以稳定帧时间为准，避免只追求瞬时峰值。'],
    ['input', '输入与画面', '在游戏设置中比较低延迟选项、动态模糊开关和超分画质；每次只改一项，进入同一场景观察变化。'],
    ['check', '对局前检查', '关闭不需要的录屏和后台重负载程序；若温度或帧率异常，先确认散热与驱动状态。']
  ];
  const memoryTip = info && info.memoryGb < 16 ? `检测到 ${info.memoryGb} GB 内存；游戏和推流同时运行时，建议先关闭不必要的后台程序。` : '检测结果只用来生成本机建议，不上传硬件资料。';
  const tweakBackup = state.settings.optimization?.tweakBackup || {};
  const hasOptimizationBackup = Boolean(backup || Object.keys(tweakBackup).length);
  const tweakRow = (key, title, detail, active, ids, admin = false) => {
    const saved = ids.some(id => tweakBackup[id]);
    const unavailable = !info || (admin && !info.elevated);
    return `<div class="optimize-item"><div class="optimize-item-head"><b>${title}</b><span class="pill ${active ? 'green' : ''}">${!info ? '读取中' : active ? '已生效' : '未启用'}</span></div><p>${detail}</p><div class="optimize-actions">${!active ? `<button class="btn sm primary" data-act="apply-opt-tweak" data-id="${key}" ${unavailable ? 'disabled' : ''}>应用并校验</button>` : ''}${saved ? `<button class="btn sm" data-act="restore-opt-tweak" data-id="${key}" ${unavailable ? 'disabled' : ''}>恢复原设置</button>` : active ? '<span class="pill green">已由系统设置</span>' : ''}${admin && !info?.elevated ? '<span class="metric-note">需以管理员身份打开轻场</span>' : ''}</div></div>`;
  };
  const activeTweak = id => { const value = ({ mouseSpeed:'0', mouseThreshold1:'0', mouseThreshold2:'0', keyboardDelay:'0', keyboardSpeed:'31', startupDelay:0, windowAnimation:'0', lastAccess:0x80000003, shortNames:1, nvmeMemory:1, nvmeLog:0, nvmeIdle:0 })[id]; return info?.tweaks?.[id]?.value === value && info?.tweaks?.[id]?.type === (typeof value === 'string' ? 'REG_SZ' : 'REG_DWORD'); };
  const diag = optimizationDiagnosis;
  const preflightHtml = `<div class="optimization-preflight"><div class="preflight-row"><b>游戏</b><span>${streamer ? '启动三角洲并进入实际对局，让游戏持续运行。' : '进入常玩的对局场景，保持平时使用的画质设置。'}</span></div><div class="preflight-row"><b>${streamer ? '直播' : '采样'}</b><span>${streamer ? (liveMonitor==='douyin'?'打开直播伴侣；推流统计需要当前实际推流产生的新记录。':'打开 OBS 并保持预览；读取跳帧前先连接 OBS。') : '检查时保持游戏在前台，避免切换窗口影响负载。'}</span></div><div class="preflight-row"><b>检查结果</b><span>${streamer ? (liveMonitor==='douyin'?'读取本机推流帧率、编码输入帧率和码率；缺失指标单独标注。':'显示硬件负载，并读取 OBS 渲染与输出跳帧。') : '显示 CPU、内存和显卡负载，并尝试读取温度；游戏 FPS 以游戏内计数器为准。'}</span></div></div>`;
  const rollbackCount=currentRollbackSnapshot().pendingCount;
  const optimizationTabs=[['overview','检测与方案'],['comparison','优化对比'],['nvidia','显卡与 DLSS'],['maintenance','后台与维护'],['advanced','更多系统设置'],['rollback',`备份与还原${rollbackCount?` <span class="optimization-tab-count" data-rollback-count>${rollbackCount}</span>`:''}`]];
  return `${heading('GAME & PC', '游戏与电脑优化', streamer ? '主播版：先检查游戏与推流能否稳定并行。' : '陪玩版：先检查实际对局的帧率与响应。', '<button class="btn" data-act="refresh-optimization">重新检测</button>')}
    <div class="optimization-tabs" role="tablist" aria-label="优化设置分类">
      ${optimizationTabs.map(([key,label])=>`<button type="button" role="tab" class="optimization-tab ${optimizationTab===key?'is-active':''}" aria-selected="${optimizationTab===key}" data-act="optimization-tab" data-tab="${key}">${label}</button>`).join('')}
    </div>
    <div class="optimization-panel" role="tabpanel" ${optimizationTab==='overview'?'':'hidden'}>
    <section class="card optimize-overview" style="margin-top:16px"><div class="card-head"><div><h2>这台电脑</h2><p>读取 Windows 硬件与当前电源计划；不会修改游戏文件。</p></div><span class="pill blue">本机检测</span></div>
      ${optimizationError ? `<div class="notice warn">${esc(optimizationError)}</div>` : ''}
      <div class="grid four"><div class="metric"><div class="metric-label">处理器</div><div class="optimize-value">${esc(info?.cpu || '读取中…')}</div><div class="metric-note">${info ? `${info.cpuCores} 线程` : ''}</div></div><div class="metric"><div class="metric-label">显卡</div><div class="optimize-value">${esc(info?.gpus?.join(' / ') || (info ? '未识别' : '读取中…'))}</div></div><div class="metric"><div class="metric-label">内存</div><div class="optimize-value">${info ? `${info.memoryGb} GB` : '读取中…'}</div></div><div class="metric"><div class="metric-label">当前电源计划</div><div class="optimize-value">${powerLabel}</div></div></div>
      <p class="optimize-help">${esc(memoryTip)}</p></section>
    ${renderPcCheckupCard()}
    ${renderGameSessionCard()}
    <section class="card" style="margin-top:16px"><div class="card-head"><div><h2>${streamer ? '主播稳播方案' : '陪玩高帧方案'}</h2><p>${streamer ? '先做游戏与推流并行检查；方案仅启用游戏模式并关闭 Windows 重复录屏，不改动显卡全局配置。' : '先做实际对局检查；方案启用游戏模式、关闭 Windows 后台录屏，并切换 Windows 高性能电源计划。'}</p></div><span class="pill blue">逐项备份 · 可恢复</span></div><div class="optimize-actions"><button class="btn primary" data-act="apply-role-optimization" ${!info || optimizationSampling || optimizationApplying ? 'disabled' : ''}>${optimizationApplying ? '正在应用…' : `应用${streamer ? '主播稳播' : '陪玩高帧'}方案`}</button>${hasOptimizationBackup ? `<button class="btn" data-act="restore-all-optimization" ${optimizationApplying ? 'disabled' : ''}>恢复轻场修改的系统设置</button>` : ''}</div><p class="optimize-help">鼠标、键盘和存储驱动等选项会改变个人操作习惯或系统行为，请在下方按需单独应用。</p></section>
    <section class="card stability-card"><div class="card-head"><div><h2>${streamer ? '游戏与推流稳定性' : '高帧率运行检查'}</h2><p>${streamer ? '先启动游戏与所选直播软件，再运行负载检查；读取该软件对应的本机统计。' : '进入实际对局后运行 12 秒检查，观察 CPU、显卡、显存和温度。实际游戏 FPS 仍以游戏内计数器为准。'}</p>${liveMonitorControl}</div></div>${diag ? '' : preflightHtml}<button class="btn primary" data-act="sample-optimization" ${optimizationSampling ? 'disabled' : ''}>${optimizationSampling ? '正在采样…' : '开始 12 秒检查'}</button>${diag ? `<div class="grid four stability-results"><div class="metric"><div class="metric-label">CPU 峰值</div><strong>${diag.cpuMax ?? '—'}%</strong></div><div class="metric"><div class="metric-label">内存峰值</div><strong>${diag.memoryMax}%</strong></div><div class="metric"><div class="metric-label">显卡负载峰值</div><strong>${diag.gpuMax == null ? '未取得' : `${diag.gpuMax}%`}</strong></div><div class="metric"><div class="metric-label">显卡温度峰值</div><strong>${diag.tempMax == null ? '未取得' : `${diag.tempMax}°C`}</strong></div></div>${diag.mate?renderMateDiagnosis(diag.mate):''}${diag.obs ? `<div class="notice" style="margin-top:12px">OBS：渲染跳帧 ${diag.obs.renderSkipped} 帧，编码跳帧 ${diag.obs.outputSkipped} 帧；末次帧率 ${diag.obs.fps} FPS。${diag.obs.renderSkipped || diag.obs.outputSkipped ? '建议降低游戏帧率上限或推流负载后重测。' : '本次采样未发现 OBS 跳帧。'}</div>` : streamer && liveMonitor==='obs' ? '<p class="optimize-help">未取得 OBS 数据，请先在开播设置中连接 OBS。</p>' : ''}<p class="optimize-help">${diag.memoryMax >= 90 ? '内存接近满载，建议先关闭不必要的后台程序。' : diag.gpuMax >= 95 && streamer ? '显卡负载接近满载，建议为推流编码留余量。' : '建议在相同对局场景下应用一项设置、重测一次。'}</p>` : ''}</section>
    <div class="optimization-settings-flow"><div class="optimization-settings-main">    <section class="card"><div class="card-head"><div><h2>${streamer ? '游戏与直播设置' : '游戏画面与响应'}</h2><p>按下面的顺序在游戏内检查，每改一项就对比一次实际画面和帧率。</p></div></div><div class="optimize-list">${gameItems.map(([key, title, detail]) => { const checked = Boolean(state.settings.optimization?.checks?.[state.role]?.[key]); return `<div class="optimize-item"><div class="optimize-item-head"><b>${title}</b><button class="btn sm ${checked ? 'primary' : ''}" data-act="toggle-opt-check" data-id="${key}" aria-pressed="${checked}">${checked ? '已检查' : '标记已检查'}</button></div><p>${detail}</p></div>`; }).join('')}</div>${streamer ? '<button class="btn" data-nav="setup">去开播设置与滤镜</button>' : ''}</section>
</div><div class="optimization-settings-side">    <section class="card"><div class="card-head"><div><h2>可恢复的系统优化</h2><p>修改前会自动留备份，随时可一键还原，不会动游戏文件。</p></div></div><div class="optimize-list">${tweakRow('gameMode', 'Windows 游戏模式', '让 Windows 优先处理游戏负载；主播与陪玩都建议先启用。', info?.tweaks?.gameMode?.value === 1, ['gameMode'])}${tweakRow('capture', '关闭 Windows 后台游戏捕获', '减少重复录屏占用；使用 OBS 或直播伴侣录制时可考虑启用。此项会同时关闭 Windows 游戏录制入口。', info?.tweaks?.backgroundCapture?.value === 0 && info?.tweaks?.appCapture?.value === 0, ['backgroundCapture','appCapture'])}</div></section>      <section class="card"><div class="card-head"><div><h2>Windows 电源计划</h2><p>切换前会记住原方案；可以从这里恢复。</p></div></div><div class="optimize-power"><div><span>当前方案</span><strong>${powerLabel}</strong></div><div><span>轻场可应用</span><strong>Windows 高性能</strong></div></div><div class="notice">高性能计划可能提高耗电与发热。请在插电状态下观察实际帧率和温度；如果没有改善，可恢复原方案。</div><div class="optimize-actions">${info && !info.highPerformance ? '<button class="btn primary" data-act="apply-performance-power">启用高性能计划</button>' : ''}${backup && info?.highPerformance ? '<button class="btn" data-act="restore-performance-power">恢复原电源计划</button>' : ''}${info?.highPerformance && !backup ? '<span class="pill green">已经使用高性能计划</span>' : ''}</div></section></div></div>
    </div>
    <div class="optimization-panel" role="tabpanel" ${optimizationTab==='advanced'?'':'hidden'}>
    <div class="grid two optimize-columns" style="margin-top:16px"><section class="card"><div class="card-head"><div><h2>鼠标与键盘</h2><p>输入行为会影响操作习惯，分别选择是否应用。</p></div></div><div class="optimize-list">${tweakRow('mouse', '关闭 Windows 指针加速', '让鼠标按你实际移动的距离响应，不额外加速；不会改变鼠标 DPI。', ['mouseSpeed','mouseThreshold1','mouseThreshold2'].every(activeTweak), ['mouseSpeed','mouseThreshold1','mouseThreshold2'])}${tweakRow('keyboard', '缩短键盘重复延迟', '按住按键时更快开始连续触发；不会改变键盘的按键手感。', ['keyboardDelay','keyboardSpeed'].every(activeTweak), ['keyboardDelay','keyboardSpeed'])}</div></section>
    <section class="card"><div class="card-head"><div><h2>系统细项</h2><p>每项独立应用、独立恢复；请按实际用途选择。</p></div></div>${info && !info.elevated ? '<button class="btn sm" data-act="elevate-qingchang">请求管理员权限以修改系统项</button>' : ''}<div class="optimize-list">${tweakRow('startup', '关闭开机启动延迟', '影响登录后程序启动顺序，不是对局帧率设置。', activeTweak('startupDelay'), ['startupDelay'])}${tweakRow('animation', '关闭窗口最小化动画', '影响 Windows 桌面动画，重新登录后可能才完全生效。', activeTweak('windowAnimation'), ['windowAnimation'])}${tweakRow('lastAccess', '关闭 NTFS 最后访问更新', '文件系统设置；需管理员权限，通常需重启后生效。', activeTweak('lastAccess'), ['lastAccess'], true)}${tweakRow('shortNames', '关闭 8.3 短文件名创建', '文件系统设置；需管理员权限，可能影响依赖短文件名的旧程序。', activeTweak('shortNames'), ['shortNames'], true)}${tweakRow('nvme', 'NVMe 参数', '修改三项存储驱动参数；仅在使用 Windows NVMe 驱动时考虑。需管理员权限及重启。', ['nvmeMemory','nvmeLog','nvmeIdle'].every(activeTweak), ['nvmeMemory','nvmeLog','nvmeIdle'], true)}</div></section></div>
    ${streamer ? '' : `<section class="card" style="margin-top:16px"><div class="card-head"><div><h2>实际帧率对比</h2><p>在同一张地图、同一画质和同一场景里，分别读取游戏内平均 FPS，再记录优化前后数值。</p></div></div><div class="grid two"><label>优化前 FPS<input type="number" min="1" max="1000" step="1" data-fps="before" value="${esc(state.settings.optimization?.fpsBefore || '')}"></label><label>优化后 FPS<input type="number" min="1" max="1000" step="1" data-fps="after" value="${esc(state.settings.optimization?.fpsAfter || '')}"></label></div><div class="optimize-actions" style="margin-top:14px"><button class="btn primary" data-act="save-fps-comparison">保存对比</button>${Number(state.settings.optimization?.fpsBefore) > 0 && Number(state.settings.optimization?.fpsAfter) > 0 ? `<span class="pill blue">${Number(state.settings.optimization.fpsAfter) - Number(state.settings.optimization.fpsBefore) >= 0 ? '+' : ''}${Number(state.settings.optimization.fpsAfter) - Number(state.settings.optimization.fpsBefore)} FPS</span>` : ''}</div></section>`}
    </div>
    <div class="optimization-panel" role="tabpanel" ${optimizationTab==='nvidia'?'':'hidden'}>
    <div class="nvidia-workspace">
    ${renderNvidiaVibranceCard()}
    ${renderNvidiaDlssCard()}
    <details class="card nvidia-secondary" id="gpu-name-config" ${nvidia.gpuSpoofBackup?'open':''}><summary><span><b>显卡名称改写</b><small>独立的设备名称设置 · 需要管理员权限</small></span><span class="pill">${nvidia.gpuSpoofApplied?'已写入':'展开设置'}</span></summary><div class="nvidia-secondary-body"><p>将 Windows 中 NVIDIA 显卡的显示名称改为 GTX 1050 Ti；原始名称先加密保存，重启后检查。</p>
      <div class="notice">这项操作只改设备和驱动的名称字段，不改变真实显卡型号、显存或性能，也无法保证游戏会按此名称识别显卡。请勿把它当作提帧方案。</div>
      <div class="optimize-actions" style="margin-top:14px">${nvidia.gpuSpoofBackup ? '<button class="btn" data-act="restore-gpu-spoof">恢复原始显卡名称</button>' : '<button class="btn" data-act="apply-gpu-spoof" '+(!info?.elevated?'disabled':'')+'>改写为 GTX 1050 Ti</button>'}${!info?.elevated ? '<button class="btn sm" data-act="elevate-qingchang">以管理员身份重新打开</button>' : ''}${nvidia.gpuSpoofApplied ? '<span class="pill blue">已写入 · 重启后检查</span>' : ''}</div></div></details>
    </div>
    </div>${optimizationTab==='comparison' ? performancePage?.render()||'' : ''}${optimizationTab==='maintenance' ? renderMaintenance() : ''}${optimizationTab==='rollback' ? renderRollbackCenter() : ''}`;
}

function renderOptimization(){if(optimizationEntry==='monitor'&&optimizationTab==='overview')return QingchangToolPages.monitor(renderMonitorControls(),state.role,{...monitorStatus,busy:monitorBusy});const key=optimizationTab==='overview'?'optimize':optimizationTab;return QingchangToolPages.optimization(renderOptimizationLegacy(),key,{state,info:optimizationInfo});}
function renderMaintenance() {
  const s=maintenanceStatus, config=s?.config||{enabled:false,threshold:85,names:[]};
  const resource=s?.resource||{active:false,count:0,records:[]};
  const disabled=maintenanceBusy?'disabled':'';
  const groups=new Map();
  for(const x of maintenanceProcesses){const key=x.name.toLowerCase();const row=groups.get(key)||{name:x.name,count:0,memoryMb:0};row.count++;row.memoryMb+=x.memoryMb;groups.set(key,row);}
  for(const name of config.names)if(!groups.has(name))groups.set(name,{name,count:0,memoryMb:0});
  const rows=[...groups.values()].sort((a,b)=>Number(config.names.includes(b.name.toLowerCase()))-Number(config.names.includes(a.name.toLowerCase()))||b.memoryMb-a.memoryMb);
  const runningNames=new Set(resource.records.map(x=>x.name.toLowerCase()));
  const history=s?.history||[];
  const error=maintenanceError?`<div class="notice warn" role="alert">${esc(maintenanceError)}</div>`:'';
  const navigation=`<div class="maintenance-nav" aria-label="维护工具"><div>${[['background','后台程序'],['cache','游戏缓存'],['history','操作记录']].map(([key,label])=>`<button class="maintenance-nav-item ${maintenanceView===key?'selected':''}" data-act="maintenance-view" data-view="${key}">${label}</button>`).join('')}</div><span>设置与恢复记录均保存在本机</span></div>`;
  let content='';
  if(maintenanceView==='background')content=`<section class="card background-workspace"><div class="background-heading"><div><h2>把资源留给${state.role==='主播'?'游戏和推流':'游戏'}</h2><p>勾选后台程序，再选择资源让位或内存清理。</p></div><button class="btn sm" data-act="refresh-maintenance" ${disabled}>${maintenanceBusy?'读取中…':'刷新程序'}</button></div><div class="background-body"><section class="background-programs"><div class="background-list-head"><b>可选择的后台程序</b><span>已选 ${config.names.length} 项</span></div><div class="background-table-heading"><span>程序 / 进程数</span><span>内存</span><span>状态</span></div><div class="background-program-list">${rows.length?rows.map(x=>`<label class="background-program"><input type="checkbox" data-memory-name="${esc(x.name.toLowerCase())}" ${config.names.includes(x.name.toLowerCase())?'checked':''} ${disabled||resource.count?'disabled':''}><span class="program-name"><b>${esc(x.name)}</b><small>${x.count?x.count+' 个后台进程':'当前未运行'}</small></span><span class="program-memory">${Math.round(x.memoryMb)} MB</span><span class="program-state ${runningNames.has(x.name.toLowerCase())?'active':''}">${runningNames.has(x.name.toLowerCase())?(resource.active?'已让位':'待恢复'):'—'}</span></label>`).join(''):'<div class="empty">暂未发现可选择的后台程序<br>打开其他程序后，可点击刷新。</div>'}</div><p class="background-footnote">自动排除游戏、推流、音频、系统及当前前台程序。</p></section><aside class="background-controls"><div class="resource-control"><div class="control-caption"><span>后台资源让位</span><span class="pill ${resource.active?'green':''}">${resource.active?'运行中':resource.count?'待恢复':'未启动'}</span></div><h3>${resource.count?resource.count+' 个进程'+(resource.active?'正在让位':'等待恢复'):'减少后台程序争用'}</h3><p>降低调度优先级，支持时开启 Windows 效率模式。每 5 秒检查一次，程序切到前台后恢复原设置。</p><button class="btn ${resource.count?'':'primary'}" data-act="${resource.count?'stop-background':'start-background'}" ${maintenanceBusy||(!resource.count&&!config.names.length)?'disabled':''}>${resource.count?'停止并恢复原设置':'启用所选后台程序'}</button><small>作用于本次已运行的进程；新开的进程需重新启用。</small>${resource.lastResult?.rows?.some(x=>!x.ok)?`<div class="notice warn">${resource.lastResult.rows.filter(x=>!x.ok).slice(0,2).map(x=>esc(x.name+'：'+x.error)).join('<br>')}</div>`:''}</div><div class="memory-control"><div class="control-caption"><span>内存清理</span><b>${Number.isFinite(s?.memoryPercent)?s.memoryPercent+'%':'—'} <small>当前占用</small></b></div><div class="memory-meter"><i style="width:${Math.max(0,Math.min(100,s?.memoryPercent||0))}%"></i></div><div class="memory-policy"><label><input type="checkbox" data-memory-enabled ${config.enabled?'checked':''} ${disabled}>自动清理</label><select class="select" aria-label="自动清理阈值" data-memory-threshold ${disabled}>${[70,75,80,85,90,95].map(x=>`<option value="${x}" ${config.threshold===x?'selected':''}>占用达到 ${x}%</option>`).join('')}</select></div><p>持续超过阈值 30 秒后清理，每次至少间隔 10 分钟。</p><button class="btn" data-act="clean-memory" ${maintenanceBusy||!config.names.length?'disabled':''}>立即清理所选程序</button>${s?.lastResult?`<small class="memory-last-result">上次工作集减少 <b>${s.lastResult.releasedMb} MB</b> · ${stamp(s.lastResult.at)}</small>`:''}</div></aside></div></section>`;
  if(maintenanceView==='cache')content=`<section class="card cache-workspace"><div class="card-head"><div><h2>三角洲着色器缓存</h2><p>检查缓存大小，备份后重建；保留恢复入口。</p></div><span class="pill blue">游戏缓存</span></div><div class="cache-tool-layout"><div><div class="nvidia-game-path"><span>游戏程序</span><strong>${esc(state.settings.optimization?.nvidiaGame||optimizationInfo?.gamePath||'尚未选择')}</strong></div><div class="optimize-actions"><button class="btn" data-act="select-maintenance-game" ${disabled}>选择游戏程序</button><button class="btn" data-act="inspect-cache" ${disabled}>检查缓存</button></div>${maintenanceCache?`<div class="cache-summary"><b>${maintenanceCache.exists?(maintenanceCache.bytes/1024/1024).toFixed(1)+' MB':'未发现缓存'}</b><span>${maintenanceCache.files} 个文件${maintenanceCache.complete?'':' · 统计未完成'}</span><small>${esc(maintenanceCache.path)}</small></div>`:`<div class="cache-before-check"><b>检查 → 备份 → 游戏重新生成</b><p>选择游戏程序后，点击“检查缓存”查看大小。</p></div>`}<button class="btn primary" data-act="backup-cache" ${maintenanceBusy||!maintenanceCache?.exists?'disabled':''}>备份并重建缓存</button><p class="optimize-help">需先退出游戏。首次启动会重新编译着色器，加载可能变慢。</p></div><aside class="cache-restore-list"><h3>可恢复的备份</h3>${(s?.backups||[]).length?(s.backups).map(x=>`<div class="cache-backup-row"><div><b>${stamp(x.at)}</b><span>${(x.bytes/1024/1024).toFixed(1)} MB · ${esc(x.backup)}</span></div><button class="btn sm" data-act="restore-cache" data-id="${esc(x.id)}" ${disabled}>恢复</button></div>`).join(''):'<p>还没有缓存备份。重建前会自动保存原缓存。</p>'}</aside></div></section>`;
  if(maintenanceView==='history')content=`<section class="card"><div class="card-head"><div><h2>优化与维护记录</h2><p>本机加密保存最近 80 次操作。</p></div><span class="pill">${history.length} 条记录</span></div>${history.length?`<div class="maintenance-history">${history.map(x=>`<div><span class="pill ${x.ok?'green':'orange'}">${x.ok?'完成':'请检查'}</span><section><b>${esc(x.label)}</b><p>${esc(x.detail)}</p></section><time>${stamp(x.at)}</time></div>`).join('')}</div>`:'<div class="empty">尚无操作记录。完成优化或恢复后会显示在这里。</div>'}</section>`;
  return navigation+error+content;
}

function ledgerRecoveryBanner() {
  if (!ledgerLoadError || (page==='settings' && QingchangSettingsPage.getTab()==='data')) return '';
  return `<div class="notice warn" data-ledger-recovery-banner role="status"><p>${esc(ledgerLoadError)}</p><button class="btn sm" data-nav="settings" data-settings-tab="data">打开数据与备份</button></div>`;
}
async function archiveUnreadableLedger() {
  if (!ledgerLoadError || commitBusy) return;
  const accepted = await QingchangDialogs.confirm({
    title: '封存旧账本并重新开始？',
    message: '轻场会把旧账本另存为独立的封存文件，原内容会完整保留。随后会创建一份空白账本，你可以正常记账和保存。',
    confirmLabel: '封存并开始新账本',
    cancelLabel: '取消'
  });
  if (!accepted || !ledgerLoadError || commitBusy) return;
  commitBusy = true;
  try {
    const result = await api.archiveUnreadableLedger();
    state = result.data;
    ledgerLoadError = '';
    appInfo = await api.appInfo?.().catch(() => appInfo) || appInfo;
    await refreshStorageStatus();
    render();
    toast('旧账本已封存，新的空白账本可以正常使用。');
  } catch (error) {
    toast(quickErrorMessage(error), true);
  } finally {
    commitBusy = false;
  }
}
function renderSettings() {
  return QingchangSettingsPage.render(state, {
    appInfo,
    ledgerLoadError,
    displayCompatStatus,
    screenshotStorage: QingchangQuickLedger.screenshotStorageStats(state),
    storage: storageStatus,
    closePreferenceMode,
    agreementStatus,
    voiceprintConsent,
    shortcutState,
    shortcutScopes: state.settings.shortcutScopes,
    shortcutBinder,
    shortcutHealth,
    douyinCaptureStatus,
    updaterStatus,
    recordingStatus,
    diagnosticExportBusy
  });
}
function openUpdaterSettings(){
  page='settings';
  QingchangSettingsPage.setTab('privacy',state.role);
  renderWithMotion('.settings-page');
  requestAnimationFrame(()=>{
    document.getElementById('settings-update-title')?.scrollIntoView({block:'start',behavior:QingchangMotion.reduced()?'auto':'smooth'});
  });
}
function updateModalTitle(status=updaterStatus){
  const version=String(status.availableVersion||'').trim();
  if(status.phase==='available')return `发现新版本${version?` v${version}`:''}`;
  if(status.phase==='downloading')return `正在下载更新${version?` v${version}`:''}`;
  if(status.phase==='ready')return `更新包已就绪${version?` v${version}`:''}`;
  if(status.phase==='installing')return '正在启动更新安装';
  if(status.phase==='cancelled')return '更新下载已取消';
  if(status.phase==='error')return '更新未完成';
  return '软件更新';
}
function updateReleaseMarkup(status){
  const version=String(status.availableVersion||'').trim();
  const notes=Array.isArray(status.notes)?status.notes.filter(Boolean):[];
  return `<div class="app-update-release">
    <div class="app-update-release-meta"><strong>${version?`v${esc(version)}`:'当前更新'}</strong>${status.mandatory?'<span class="app-update-mandatory">重要更新</span>':''}<span>发布于 ${esc(status.releasedAt||'未知日期')}</span></div>
    ${notes.length?`<h3>更新要点</h3><ul>${notes.map(note=>`<li>${esc(note)}</li>`).join('')}</ul>`:''}
  </div>`;
}
function updateProgressMarkup(status){
  const percent=Math.max(0,Math.min(100,Number(status.percent)||0));
  const bytes=window.QingchangUpdateUi?.formatBytes?.(status.downloadedBytes)||'0 B';
  const total=window.QingchangUpdateUi?.formatBytes?.(status.totalBytes)||'0 B';
  const rate=window.QingchangUpdateUi?.formatRate?.(status.bytesPerSecond)||'—';
  return `<div class="app-update-progress" aria-label="更新下载进度">
    <div class="app-update-progress-track"><i data-update-modal-progress-fill style="transform:scaleX(${percent/100})"></i></div>
    <div class="app-update-progress-meta"><b data-update-modal-percent>${percent.toFixed(0)}%</b><span data-update-modal-bytes>${esc(bytes)} / ${esc(total)}</span><span data-update-modal-rate>${esc(rate)}</span></div>
  </div>`;
}
function updateModalBody(status=updaterStatus){
  const phase=String(status.phase||'');
  const message=String(status.message||'').trim();
  const block=String(status.installBlockReason||'').trim();
  if(phase==='downloading')return `<div class="app-update-content">${updateReleaseMarkup(status)}${updateProgressMarkup(status)}<p class="app-update-note" data-update-modal-message role="status">${esc(message||'正在下载更新')}</p><p class="app-update-note">可以收起弹窗，更新会继续下载。</p></div>`;
  if(phase==='ready')return `<div class="app-update-content">${updateReleaseMarkup(status)}${updateProgressMarkup({...status,percent:100})}<div class="app-update-install-note"><b>重启前请留一点时间</b><p>${esc(window.QingchangUpdateUi?.INSTALL_WAIT_HINT||'')}</p></div>${block||(message&&message!=='更新包已校验，可以重启更新')?`<p class="app-update-blocked" role="status">${esc(block||message)}</p>`:''}</div>`;
  if(phase==='installing')return `<div class="app-update-content app-update-installing">
    <div class="app-update-installing-mark" aria-hidden="true"><i></i></div>
    <h3>轻场即将关闭并完成替换</h3>
    <p>${esc(window.QingchangUpdateUi?.INSTALLING_HINT||'')}</p>
  </div>`;
  if(phase==='error'||phase==='cancelled'){
    const retained=phase==='error'&&Number(status.downloadedBytes)>0;
    return `<div class="app-update-content">${updateReleaseMarkup(status)}${retained?updateProgressMarkup(status):''}<div class="app-update-error-note"><b>${phase==='cancelled'?'下载已取消':'这次更新没有完成'}</b><p>${esc(message||(retained?'已保留已下载进度，点继续下载会接着下。':'请检查网络后重试，轻场可以继续使用。'))}</p></div></div>`;
  }
  return `<div class="app-update-content">${updateReleaseMarkup(status)}<p class="app-update-note">安装包下载后会自动检查文件是否完整安全；更新会保留原有账号、订单和设置。</p></div>`;
}
function updateModalFoot(status=updaterStatus){
  const phase=String(status.phase||'');
  if(phase==='installing')return '<div class="modal-foot app-update-foot"><button class="btn primary" type="button" disabled>正在安装更新…</button></div>';
  if(phase==='downloading')return '<div class="modal-foot app-update-foot"><button class="btn" type="button" data-act="update-background-download">后台下载</button><button class="btn" type="button" data-act="update-cancel">取消下载</button></div>';
  if(phase==='ready')return `<div class="modal-foot app-update-foot">${status.mandatory?'':'<button class="btn" type="button" data-act="update-later">稍后再说</button>'}<button class="btn primary" type="button" data-act="update-install" ${status.installBlockReason?'disabled':''}>重启并更新</button></div>`;
  if(phase==='error'||phase==='cancelled')return `<div class="modal-foot app-update-foot"><button class="btn" type="button" data-act="close-modal">关闭</button><button class="btn primary" type="button" data-act="update-download">${phase==='error'&&Number(status.downloadedBytes)>0?'继续下载':'重试下载'}</button></div>`;
  return `<div class="modal-foot app-update-foot">${status.mandatory?'':'<button class="btn" type="button" data-act="update-later">稍后再说</button>'}<button class="btn primary" type="button" data-act="update-download">立即下载更新</button></div>`;
}
function isUpdateInstalling(){return accountModal?.kind==='app-update'&&String(updaterStatus.phase||'')==='installing';}
function openUpdateModal(trigger=null){
  if(accountModal&&accountModal.kind!=='app-update')return;
  const returnFocusNode=accountModal?.kind==='app-update'?(accountModal.returnFocusNode||null):(trigger instanceof Element?trigger:document.activeElement instanceof Element?document.activeElement:null);
  accountModal={
    kind:'app-update',
    title:updateModalTitle(),
    body:updateModalBody(),
    phase:String(updaterStatus.phase||''),
    returnFocusNode,
    version:(Number(accountModal?.version)||0)+1
  };
  renderModalLayer({focus:true});
}
function syncUpdateModal({focus=false}={}){
  if(accountModal?.kind!=='app-update')return false;
  const signature=[updaterStatus.phase,updaterStatus.availableVersion,updaterStatus.mandatory,updaterStatus.installBlockReason,updaterStatus.message].join('|');
  if(accountModal.signature===signature){
    paintUpdaterStatus(updaterStatus);
    return false;
  }
  accountModal.title=updateModalTitle();
  accountModal.body=updateModalBody();
  accountModal.phase=String(updaterStatus.phase||'');
  accountModal.signature=signature;
  accountModal.version=(Number(accountModal.version)||0)+1;
  renderModalLayer({focus});
  return true;
}
function updaterUiContext(){
  const recordingActive=['starting','recording','saving'].includes(String(recordingStatus?.phase||''));
  const liveActive=state?.stream?.active===true;
  const highlightBusy=['scanning','exporting','canceling'].includes(String(highlightCutStatus?.phase||''));
  const hasOpenModal=!!accountModal||!!modalLayer.querySelector('.modal-back')||!!document.querySelector('.qc-dialog-back');
  return {page,recordingActive,liveActive,highlightBusy,hasOpenModal,dismissedVersion:dismissedUpdateVersion};
}
function maybeAutoOpenUpdatePrompt(){
  if(!state||accountModal)return false;
  const version=String(updaterStatus.availableVersion||'').trim();
  const key=`${version}:${updaterStatus.phase}`;
  if(autoOpenedUpdatePrompts.has(key))return false;
  if(!window.QingchangUpdateUi?.shouldAutoOpenUpdateModal?.(updaterStatus,updaterUiContext()))return false;
  autoOpenedUpdatePrompts.add(key);
  openUpdateModal();
  return true;
}
function paintUpdateChips(status=updaterStatus){
  const attention=window.QingchangUpdateUi?.isUpdateAttention?.(status)===true;
  const label=window.QingchangUpdateUi?.topbarChipLabel?.(status)||'';
  document.querySelectorAll('[data-update-chip]').forEach(node=>{
    node.hidden=!attention;
    const text=node.querySelector('[data-update-chip-label]');
    if(text)text.textContent=label||'软件更新';
    node.setAttribute('aria-label',label||'软件更新');
    node.title=label||'软件更新';
  });
}
function paintUpdaterStatus(status=updaterStatus){
  const percent=Math.max(0,Math.min(100,Number(status.percent)||0));
  const fill=document.querySelector('[data-updater-progress-fill]');
  if(fill)fill.style.transform=`scaleX(${percent/100})`;
  const phase=document.querySelector('[data-updater-phase]');
  if(phase)phase.textContent=window.QingchangUpdateUi?.phaseLabel?.(status)||'等待检查';
  const message=document.querySelector('[data-updater-message]');
  if(message)message.textContent=String(status.message||'');
  const percentNode=document.querySelector('[data-updater-percent]');
  if(percentNode)percentNode.textContent=`${percent.toFixed(0)}%`;
  const bytesNode=document.querySelector('[data-updater-bytes]');
  if(bytesNode)bytesNode.textContent=`${window.QingchangUpdateUi?.formatBytes(status.downloadedBytes)||'0 B'} / ${window.QingchangUpdateUi?.formatBytes(status.totalBytes)||'0 B'}`;
  const rateNode=document.querySelector('[data-updater-rate]');
  if(rateNode)rateNode.textContent=window.QingchangUpdateUi?.formatRate(status.bytesPerSecond)||'—';
  const blocked=document.querySelector('[data-updater-blocked]');
  if(blocked)blocked.textContent=String(status.installBlockReason||'');
  const modalFill=document.querySelector('[data-update-modal-progress-fill]');
  if(modalFill)modalFill.style.transform=`scaleX(${percent/100})`;
  const modalPercent=document.querySelector('[data-update-modal-percent]');
  if(modalPercent)modalPercent.textContent=`${percent.toFixed(0)}%`;
  const modalBytes=document.querySelector('[data-update-modal-bytes]');
  if(modalBytes)modalBytes.textContent=`${window.QingchangUpdateUi?.formatBytes(status.downloadedBytes)||'0 B'} / ${window.QingchangUpdateUi?.formatBytes(status.totalBytes)||'0 B'}`;
  const modalRate=document.querySelector('[data-update-modal-rate]');
  if(modalRate)modalRate.textContent=window.QingchangUpdateUi?.formatRate(status.bytesPerSecond)||'—';
  const modalMessage=document.querySelector('[data-update-modal-message]');
  if(modalMessage)modalMessage.textContent=String(status.message||'');
  paintUpdateChips(status);
}
function applyUpdaterStatus(value){
  if(!value||typeof value!=='object')return updaterStatus;
  const previousPhase=updaterStatus?.phase||'';
  const previousVersion=updaterStatus?.availableVersion||'';
  const previousBlockReason=updaterStatus?.installBlockReason||'';
  const previousSafetyBusy=updaterStatus?.safetyBusy===true;
  updaterStatus={...updaterStatus,...value};
  const phaseChanged=
    previousPhase!==updaterStatus.phase||
    previousVersion!==updaterStatus.availableVersion||
    previousBlockReason!==(updaterStatus.installBlockReason||'')||
    previousSafetyBusy!==(updaterStatus.safetyBusy===true);
  updateWorkspaceNavigation();
  syncUpdateModal({focus:phaseChanged});
  if(page==='settings'&&QingchangSettingsPage.getTab()==='privacy'&&phaseChanged)render();
  else paintUpdaterStatus();
  const version=String(updaterStatus.availableVersion||'');
  const attention=window.QingchangUpdateUi?.isUpdateAttention?.(updaterStatus)===true;
  const autoOpened=maybeAutoOpenUpdatePrompt();
  if(attention&&version&&!autoOpened&&!accountModal){
    const noticeKey=`${version}:${updaterStatus.phase}`;
    if(updateNoticeVersion!==noticeKey){
      updateNoticeVersion=noticeKey;
      toast(updateModalTitle(),false,true,5000,{label:'查看更新',onClick:()=>openUpdateModal()});
    }
  }
  return updaterStatus;
}
async function openStreamReview(sessionId) {
 const id=String(sessionId||'');
 if(!id)return;
 streamReviewSessionId=id;
 streamReviewData=null;
 streamReviewLoading=true;
 streamReviewError='';
 state.highlightSelectedSessionId=id;
 page='stream-review';
 renderWithMotion('.stream-review-page');
 try{
  const data=await api.loadStreamReview(id);
  if(streamReviewSessionId!==id)return;
  streamReviewData=data;
 }catch(error){
  if(streamReviewSessionId!==id)return;
  streamReviewError=quickErrorMessage(error);
 }finally{
  if(streamReviewSessionId===id){
   streamReviewLoading=false;
   if(page==='stream-review')renderWithMotion('.stream-review-page');
  }
 }
}
function renderStreamReview() {
 return QingchangStreamReviewPage.show(state, {
  state: streamReviewLoading ? 'loading' : streamReviewError ? 'error' : 'ready',
  error: streamReviewError,
  data: streamReviewData
 });
}
function renderPageContent() {
  if (state.role === '打手' && page === 'accounts') { page = 'escort-home'; accountSelectedId = ''; }
  if (page === 'welcome') return renderWelcome();
  if (page === 'escort-home') return renderDashboard('打手');
  if (page === 'streamer-home') return renderDashboard('主播');
  if (page === 'orders') return renderOrders();
  if (page === 'stats') return QingchangStatsPage.render(state,statsUi,new Date());
  if (page === 'settlement') return renderSettlement();
  if (page === 'accounts') return renderAccounts();
  if (page === 'rental') return renderRentals();
  if (page === 'recording') return renderRecording();
  if (page === 'loadouts') return renderLoadouts();
  if (page === 'avatar') return renderAvatar();
  if (page === 'highlights') return renderHighlights();
  if (page === 'stream-review') return renderStreamReview();
  if (page === 'titles') return renderTitles();
  if (page === 'setup') return renderSetup();
  if (page === 'optimize') return renderOptimization();
  if (page === 'repair') return frameRepairPage.render();
  if (page === 'tools') return QingchangToolsPage.render(state.role,currentToolsView());
  if (page === 'settings') return renderSettings();
  return renderWelcome();
}
function renderPage(){const content=ledgerRecoveryBanner()+renderPageContent(),key=currentToolKey()||(page==='highlights'?'highlights':''),hideTaskbar=page==='recording'&&recordingPrimaryNav&&(recordingSubpage==='recordings'||(recordingSubpage==='highlight'&&!(highlightCutStatus?.segments||[]).length));return key?QingchangToolPages.frame(content,key,QingchangToolTask.resolve(toolOrigin,state),{hideTaskbar}):content;}
function rememberToolControls(){if(mountedToolKey!=='monitor')return;const controls=[...document.querySelectorAll('[data-monitor-field],[data-alert-option],[data-alert-value],#monitor-display,#monitor-top,#monitor-opacity,[data-monitor-game],[data-monitor-source],[data-monitor-gpu]')];if(controls.length)toolControlDrafts.set('monitor',controls.map(n=>({id:n.id,attrs:{...n.dataset},value:n.value,checked:n.checked})));}
function restoreToolControls(){if(currentToolKey()!=='monitor')return;for(const saved of toolControlDrafts.get('monitor')||[]){const node=saved.id?document.getElementById(saved.id):[...document.querySelectorAll('input,select')].find(n=>Object.entries(saved.attrs).every(([k,v])=>n.dataset[k]===v));if(node){if(node.type==='checkbox')node.checked=saved.checked;else node.value=saved.value;}}}
function workspaceCrumbsHtml(){
 const toolKey=currentToolKey();
 return `${toolKey?'<button class="crumb-tools" data-nav="tools">工具总览</button>':'<span>工作台</span>'}<svg class="sep" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m9 18 6-6-6-6"/></svg><span class="current">${esc(toolKey?QingchangToolsPage.route(toolKey).title:pageTitle(page))}</span>`;
}
function updateWorkspaceNavigation(){
 const sidebar=$('.d-sidebar',shellLayer);
 if(!sidebar)return;
 const role=state?.role||'主播',activeNavPage=page==='stream-review'?'highlights':page==='recording'&&recordingSubpage==='highlight'?'':page,toolKey=currentToolKey();
 const shortcutTools=role==='打手'?['optimize','monitor','repair','highlight-cut']:['optimize','monitor','sound','network','highlight-cut'];
 const overviewActive=page==='tools'||!!toolKey&&!shortcutTools.includes(toolKey)&&!['recording','highlights'].includes(toolKey);
 for(const node of $$('.nav-link',sidebar)){
  let active=false;
  if(node.dataset.nav==='tools')active=overviewActive;
  else if(node.dataset.nav)active=node.dataset.nav==='settings'?page==='settings':node.dataset.nav===activeNavPage;
  if(node.dataset.act==='workflow-tool')active=node.dataset.tool===toolKey;
  node.classList.toggle('is-active',active);
  if(active)node.setAttribute('aria-current','page');
  else node.removeAttribute('aria-current');
 }
 const accountsBadge=$('[data-nav="accounts"] .nav-badge',sidebar);
 if(accountsBadge)accountsBadge.textContent=String(state.accounts.length);
 const rentalBadge=$('[data-nav="rental"] .nav-badge',sidebar);
 if(rentalBadge)rentalBadge.textContent=String((state.rentalLeases||[]).length);
 const updateDot=$('[data-nav="settings"] .nav-update-dot',sidebar);
 if(updateDot){
  const attention=window.QingchangUpdateUi?.isUpdateAttention?.(updaterStatus)===true;
  updateDot.hidden=!attention;
  updateDot.title=attention?`发现新版本 v${updaterStatus.availableVersion||''}`:'';
 }
 for(const node of $$('.role-switch [data-role]',sidebar)){
  const active=node.dataset.role===role;
  node.classList.toggle('active',active);
  node.setAttribute('aria-pressed',String(active));
 }
 const crumbs=$('.crumbs',shellLayer);
 if(crumbs)crumbs.innerHTML=workspaceCrumbsHtml();
}
function renderShell(){
 const mode=page==='welcome'?'welcome':`workspace:${state?.role||'主播'}:${appInfo?.trial===false?'formal':'trial'}`;
 if(page==='welcome'){
  shellLayer.dataset.shellMode=mode;
  shellLayer.innerHTML=pageShell();
  mountSaveStatus();
  return true;
 }
 const reused=shellLayer.dataset.shellMode===mode&&!!$('.qingchang-shell',shellLayer);
 if(!reused){
  shellLayer.dataset.shellMode=mode;
  shellLayer.innerHTML=pageShell();
 }else{
  const main=$('.q-content',shellLayer);
  if(!main)throw Error('工作台内容层已丢失，请重新打开轻场');
  main.dataset.page=page;
  main.innerHTML=renderPage();
 }
 updateWorkspaceNavigation();
 mountSaveStatus();
 return !reused;
}
function syncOverlayState(){
 const modalVisible=!!accountModal||!!modalLayer.querySelector('.modal-back');
 const viewerVisible=!!quickImageViewer||!!viewerLayer.querySelector('.quick-image-viewer-back');
 document.body.classList.toggle('modal-open',modalVisible||viewerVisible||!!recordingViewerId);
}
function render() {
 if(state&&QingchangAccountActivity.rollover(state))persist();
 rememberToolControls();
 const context=QingchangWorkbenchContext.capture(appRoot);
 const sidebarScroll=$('.sidebar-nav-scroll')?.scrollTop||0,oldTools=$('[data-tools-role]');
 if(oldTools&&page!=='tools')toolsViews[oldTools.dataset.toolsRole].scroll=scrollY;
 const view=page==='setup'?setupToolTab:'off';if(view!==previousPreflightView){previousPreflightView=view;preflightPage?.leave();}
 stopHighlightAudioPreview();
 highlightCutPageCleanup?.();highlightCutPageCleanup=()=>{};
 renderShell();
 if(ledgerLoadError&&savePhase==='saved')$('#save-status')?.remove();
 scheduleAccountingRowsHydration($('.q-content',shellLayer));
 renderModalLayer({focus:false});
 renderQuickImageViewer({focus:false});
 const sidebarScrollArea=$('.sidebar-nav-scroll');if(sidebarScrollArea)sidebarScrollArea.scrollTop=sidebarScroll;
 renderReleaseUX();
 if(page==='streamer-home')paintWorkflowLiveStatus(monitorStatus||{});
 if(page==='stream-review'&&streamReviewData&&!streamReviewLoading&&!streamReviewError)QingchangStreamReviewPage.mount(appRoot);
 if(page==='recording'&&recordingSubpage==='highlight')mountHighlightCutPage();
 if(page==='titles')drawTitle();
 if(page==='setup'){fillSystemInfo();if(setupToolTab==='filters')streamFilterPage?.mount();}
 if(page==='optimize'&&['optimize','nvidia','advanced'].includes(currentToolKey())&&!optimizationInfo&&!optimizationError)loadOptimizationInfo();
 if(page==='optimize'&&optimizationTab==='nvidia'&&!nvidiaDlssStatus.checkedAt&&!nvidiaDlssStatus.detecting)ensureNvidiaDlssDetection();
 if(currentToolKey()==='monitor'&&!monitorLoaded){monitorLoaded=true;refreshMonitorControls();}
 QingchangWorkbenchContext.restore(appRoot,context);
 syncOrderCreateControls();syncUploadSlots();restoreToolControls();mountedToolKey=currentToolKey()||'';
 paintMonitorReadings(monitorStatus);
 if(currentToolKey()){document.querySelectorAll('.diagnostic-heading [data-act="workflow-return-diagnostic"]').forEach(n=>n.remove());mountOutputHandoff();}
 syncOverlayState();
  paintUpdateChips();
  maybeAutoOpenUpdatePrompt();

 if(page==='tools'&&context.page!=='tools')window.scrollTo(0,currentToolsView().scroll||0);
}

function renderWithMotion(selector = '.q-content', options = {}) {
  const previous=QingchangMotion.snapshot();
  render();
  QingchangMotion.enter(previous,selector,options);
}

function privacyDialog({ title, lead = '', points = [], confirmLabel = '确认', cancelLabel = '取消', danger = false }) {
  return window.QingchangDialogs.confirm({
    title,
    message: lead,
    points,
    confirmLabel,
    cancelLabel,
    danger
  });
}

function applyStorageResult(result){
  if(result?.status)storageStatus=result.status;
  if(result?.data){
    state=result.data;
    state.recordings=QingchangRecordingModel.normalizeRecordingList(state.recordings);
    state.settings||={};
    state.settings.recording=QingchangRecordingModel.normalizeSettings(state.settings.recording);
    state.settings.shortcuts=QingchangShortcutModel.normalizeShortcuts(state.settings.shortcuts);
    state.settings.shortcutScopes=QingchangShortcutModel.normalizeScopes(state.settings.shortcutScopes);
    QingchangQuickLedger.migrate(state);
    QingchangLoadoutsModel.migrate(state);
  }
}

function applyStorageAvailability(value){
  const availability=Array.isArray(value?.attachmentAvailability)?value.attachmentAvailability:[];
  if(!availability.length||!state)return false;
  const byPath=new Map(availability.map(item=>[String(item.path||'').toLowerCase(),item.missing===true]));
  let changed=false;
  const apply=(attachment)=>{
    if(!attachment||typeof attachment.path!=='string')return;
    const missing=byPath.get(attachment.path.toLowerCase());
    if(typeof missing==='boolean'&&attachment.missing!==missing){attachment.missing=missing;changed=true;}
  };
  for(const entry of state.quickEntries||[]){
    for(const segment of entry.segments||[]){
      for(const def of Object.values(QingchangQuickLedger.SHOT_DEFS)){
        apply(segment?.[def.file]);
        apply(segment?.[def.thumbFile]);
        apply(segment?.[def.detailFile]);
      }
    }
  }
  for(const item of state.soundTests||[])apply(item);
  return changed;
}

async function refreshStorageStatus(){
  if (ledgerLoadError) return storageStatus;
  try{storageStatus=await api.storageStatus();applyStorageAvailability(storageStatus);}
  catch(error){if(page==='settings')toast(`文件存储状态读取失败：${error.message}`,true);}
  return storageStatus;
}

let storageFocusBusy=false,lastStorageFocusAt=0;
async function refreshStorageOnFocus(force=false){
  if(!state||storageFocusBusy||document.visibilityState==='hidden'||(!force&&Date.now()-lastStorageFocusAt<1500))return;
  storageFocusBusy=true;
  lastStorageFocusAt=Date.now();
  try{
    const before=JSON.stringify((storageStatus?.attachmentAvailability||[]).map(item=>[item.path,item.missing]));
    const value=await refreshStorageStatus();
    const after=JSON.stringify((value?.attachmentAvailability||[]).map(item=>[item.path,item.missing]));
    if(before!==after&&['escort-home','recording','settings'].includes(page))render();
  }catch(_){}finally{storageFocusBusy=false;}
}
window.addEventListener('focus',()=>{refreshStorageOnFocus();});
function refreshForegroundUi(){
  if(!state||appBackgroundMode)return;
  paintMonitorReadings(monitorStatus);
  if(page==='streamer-home')paintWorkflowLiveStatus(monitorStatus||{});
  updateMonitorAlertSummary();
  const now=Date.now();
  if(state.stream?.active){
    const text=duration(now-new Date(state.stream.startedAt).getTime());
    for(const clock of $$('[data-live-clock],[data-runtime-clock="stream"]'))clock.textContent=text;
  }
  if(['starting','recording','saving'].includes(recordingStatus?.phase||'')){
    const text=recordingStatus.startedAt?QingchangRecordingModel.formatDuration(now-recordingStatus.startedAt):'00:00:00';
    for(const clock of $$('[data-recording-clock],[data-runtime-clock="recording"]'))clock.textContent=text;
  }
  refreshStorageOnFocus(true);
}
function applyAppVisibilityMode(value){
  appBackgroundMode=value?.mode==='background';
  if(!appBackgroundMode)requestAnimationFrame(refreshForegroundUi);
}
window.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible'&&!appBackgroundMode)requestAnimationFrame(refreshForegroundUi);
});
setInterval(()=>{
  if(Date.now()-lastStorageFocusAt<15000)return;
  if(state&&['escort-home','recording','settings'].includes(page)&&document.visibilityState==='visible')refreshStorageOnFocus(true);
},5000);

function storageAutoLimitLabel(){
  return quickFileSize(storageStatus?.autoCleanup?.limitBytes||5*1024**3);
}

function storageAutoTargetLabel(){
  return quickFileSize(storageStatus?.autoCleanup?.targetBytes||4*1024**3);
}

function isStorageLocationError(message){
  return /这个位置存不了文件|保存目录没有写入权限|保存目录不能写入|保存目录不存在|磁盘空间不够/.test(String(message||''));
}

function quickStorageErrorFeedback(error,kind){
  const message=quickErrorMessage(error);
  if(!isStorageLocationError(message))return {status:'error',kind,message};
  return {
    status:'error',
    kind,
    message:'截图没有保存。这个位置存不了文件，请选择文件夹。',
    action:'storage-choose-root',
    actionLabel:'选择文件夹'
  };
}

async function recoverStorageLocation(error){
  const message=quickErrorMessage(error);
  if(!isStorageLocationError(message)){
    toast(message,true);
    return;
  }
  const choose=await privacyDialog({
    title:'这个位置存不了文件',
    lead:'这个位置存不了文件，请选一个文件夹。',
    points:[message&&message!=='这个位置存不了文件，请选一个文件夹。'?message:''].filter(Boolean),
    confirmLabel:'选择文件夹',
    cancelLabel:'取消'
  });
  if(choose)await chooseStorageRootFlow();
}

function storageChoiceDialog({title,lead,options}){
  return window.QingchangDialogs.show({
    title,
    message:lead,
    size:'sm',
    cancelValue:null,
    buttons:[
      ...options.map(option=>({
        label:option.label,
        value:option.value,
        variant:option.primary?'primary':'secondary',
        autofocus:option.primary===true
      })),
      {label:'取消',value:null,variant:'quiet'}
    ]
  });
}

function storageOutcome(lines,title='清理完成'){
  const text=[lines[0]||'操作已完成。',...lines.slice(1)].filter(Boolean).join(' · ');
  toast(`${title}：${text}`,false,true,7000);
}

async function chooseStorageRootFlow(){
  let chosen;
  try{chosen=await api.chooseStorageRoot();}
  catch(error){toast(error.message,true);return;}
  if(chosen?.canceled)return;
  const accepted=await privacyDialog({
    title:'更换文件保存位置？',
    lead:'以后保存的文件会放到新位置，旧文件还在原处。',
    points:[
      `新位置：${chosen.root}`,
      '旧录像、试音和截图仍可在轻场里查看，也可以打开它们原来的位置。',
      '账本不会跟着移动，账号、订单和金额仍保存在原数据目录。'
    ],
    confirmLabel:'以后存到这里',
    cancelLabel:'暂不更换'
  });
  if(!accepted)return;
  try{
    const result=await api.changeStorageRoot(chosen.root);
    applyStorageResult(result);
    QingchangQuickPage.setCaptureFeedback(null);
    render();
    toast(result.message||'以后保存的文件会放到新位置，旧文件还在原处');
  }catch(error){
    const retry=await privacyDialog({
      title:'这个位置存不了文件',
      lead:'这个位置存不了文件，请选一个文件夹。',
      points:[String(error.message||'').replace(/^Error invoking remote method '[^']+': (?:Error: )?/,'')],
      confirmLabel:'选择文件夹',
      cancelLabel:'取消'
    });
    if(retry)await chooseStorageRootFlow();
  }
}

async function cleanRecordingStorageFlow(){
  const mode=await storageChoiceDialog({
    title:'清理哪些录像？',
    lead:'先选清理范围，下一步会显示具体段数和大小。正在录制或保存的录像不会被清理。',
    options:[
      {label:'30 天前的录像',value:'30d'},
      {label:'全部录像',value:'all',primary:true}
    ]
  });
  if(!mode)return;
  let preview;
  try{preview=await api.previewRecordingCleanup(mode);}
  catch(error){toast(error.message,true);return;}
  if(!preview.count){toast(mode==='30d'?'没有 30 天前的录像':'没有可清理的录像');return;}
  const accepted=await privacyDialog({
    title:'移到回收站？',
    lead:preview.missingCount
      ?`选中 ${preview.count} 段录像，其中 ${preview.existingCount} 段能找到，共 ${quickFileSize(preview.bytes)}。`
      :`将清理 ${preview.count} 段录像，共 ${quickFileSize(preview.bytes)}。`,
    points:[
      `范围：${mode==='30d'?'30 天前':'全部录像'}`,
      preview.missingCount?`${preview.missingCount} 段文件当前找不到，会跳过并保留记录。`:'清空回收站后才会腾出磁盘空间。',
      '正在录制或保存的录像不会删除。'
    ],
    confirmLabel:'移到回收站',
    cancelLabel:'取消',
    danger:true
  });
  if(!accepted)return;
  try{
    const result=await api.clearRecordingStorage(mode);
    applyStorageResult(result);
    render();
    const skipped=result.skipped?`跳过 ${result.skipped} 段。`:'';
    await storageOutcome([
      `已清理 ${result.removed} 段录像，释放 ${quickFileSize(result.bytes)}。`,
      skipped,
      '清空回收站后才会腾出磁盘空间。',
      ...(result.reasons||[])
    ].filter(Boolean),'录像清理完成');
  }catch(error){toast(error.message,true);}
}

async function cleanSoundStorageFlow(){
  const current=await refreshStorageStatus();
  const sounds=current?.sounds||{count:0,bytes:0};
  if(!sounds.count){toast('没有可清理的试音');return;}
  const accepted=await privacyDialog({
    title:'清理试音录音？',
    lead:`将清理 ${sounds.count} 段试音，共 ${quickFileSize(sounds.bytes)}。`,
    points:[
      '只清理轻场登记在“试音录音”文件夹里的 WAV。',
      '你自己另存到其他地方的 WAV 不受影响。',
      '清理后轻场不能再回听这些试音。'
    ],
    confirmLabel:'清理试音',
    cancelLabel:'取消',
    danger:true
  });
  if(!accepted)return;
  try{
    const result=await api.clearSoundStorage();
    applyStorageResult(result);
    render();
    await storageOutcome([
      `已清理 ${result.removed} 段试音，释放 ${quickFileSize(result.bytes)}。`,
      result.skipped?`跳过 ${result.skipped} 段；占用中的文件记录已保留。`:'',
      ...(result.reasons||[])
    ].filter(Boolean),'试音清理完成');
  }catch(error){toast(error.message,true);}
}

async function cleanScreenshotStorageFlow(){
  let preview;
  try{preview=await api.previewScreenshotStorage();}
  catch(error){toast(error.message,true);return;}
  if(!preview.count){toast('没有可清理的已确认截图');return;}
  const accepted=await privacyDialog({
    title:'清理已确认截图？',
    lead:preview.missingCount
      ?`选中 ${preview.count} 张截图，其中 ${preview.count-preview.missingCount} 张能找到，预计腾出 ${quickFileSize(preview.bytes)}。`
      :`将清理 ${preview.count} 张截图，预计腾出 ${quickFileSize(preview.bytes)}。`,
    points:[
      '金额和记账日期会保留，已清理的截图无法查看。',
      preview.missingCount?`${preview.missingCount} 张截图的文件当前找不到，会保留记录。`:'',
      preview.pendingCount?`${preview.pendingCount} 张待核对或草稿截图会继续保留。`:'草稿和待核对截图不会清理。',
      '只处理轻场登记在“记账截图”里的文件。'
    ].filter(Boolean),
    confirmLabel:'清理截图',
    cancelLabel:'取消',
    danger:true
  });
  if(!accepted)return;
  try{
    const result=await api.clearScreenshotStorage();
    applyStorageResult(result);
    render();
    await storageOutcome([
      `已清理 ${result.removedImages} 张截图，释放 ${quickFileSize(result.releasedBytes)}。`,
      result.skipped?`跳过 ${result.skipped} 张；占用中的截图和记录已保留。`:'金额和记账日期保持不变。',
      ...(result.reasons||[])
    ].filter(Boolean),'截图清理完成');
  }catch(error){toast(error.message,true);}
}

async function updateStorageAutoCleanup(target){
  const enabled=target.checked===true;
  if(enabled){
    if(storageStatus?.autoCleanup?.enabled!==true){
      const accepted=await privacyDialog({
        title:'开启自动清理？',
        lead:`截图和试音超过 ${storageAutoLimitLabel()} 时，自动清理较早的文件。`,
        points:[
          '只清理已确认的记账截图和轻场管理的试音录音。',
          `从最旧的文件开始，降到约 ${storageAutoTargetLabel()} 后停止。`,
          '待核对截图、草稿和对局录像不会自动删除。',
          '已确认截图的金额、记账日期和识别值会保留。'
        ],
        confirmLabel:'开启自动清理',
        cancelLabel:'不开启'
      });
      if(!accepted){target.checked=false;return;}
    }
  }
  try{
    const result=await api.setStorageAutoCleanup(enabled);
    applyStorageResult(result);
    render();
    if(enabled&&result.cleanup&&!result.cleanup.skipped){
      const last=result.cleanup;
      toast(last.blockedBy?.length?`自动清理完成；${last.blockedBy[0].label}`:`自动清理完成，释放 ${quickFileSize(last.freedBytes||0)}`);
    }else toast(enabled?'已开启自动清理':'已关闭自动清理');
  }catch(error){
    target.checked=!enabled;
    toast(error.message,true);
  }
}

function consentTimeText(value) {
  if (!value) return '未记录';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('zh-CN', { hour12: false });
}

function showDocumentDialog(documentInfo) {
  const meta = document.createElement('p');
  meta.className = 'qc-legal-meta';
  meta.textContent = `文本版本：${documentInfo.version} · 生效日期：${documentInfo.effectiveDate}`;
  const pre = document.createElement('pre');
  pre.className = 'qc-legal-text';
  pre.textContent = documentInfo.text;
  const content = document.createElement('div');
  content.append(meta, pre);
  return window.QingchangDialogs.show({
    title: documentInfo.title,
    content,
    size: 'xl',
    className: 'qc-dialog-legal',
    buttons: [{label:'关闭',value:true,variant:'primary',autofocus:true}]
  });
}

function confirmSystemChange(title, points, confirmLabel = '继续') {
  return privacyDialog({
    title,
    lead: '这项操作会修改本机或第三方软件设置。基础协议同意不能替代本次具体操作确认，请先保存当前工作并确认已了解恢复方式。',
    points,
    confirmLabel
  });
}

function confirmNetworkTestDisclosure() {
  return privacyDialog({
    title: '网络测速会连接 Cloudflare',
    lead: '测速只在本次操作期间进行，不会把账号密码、账目或业务截图作为测速内容。',
    points: [
      '接收方：Cloudflare 测速服务 speed.cloudflare.com。',
      '传输内容：测试请求、测试数据流量，以及网络通信所需的公网 IP、请求时间和协议或请求头信息。',
      '用途：测量上传和下载速度，结果保存在本机设置中。',
      '测速会消耗网络流量和带宽；外部接收方的保存期限和处理地区由其实际服务规则决定，轻场不能承诺全部位于中国大陆境内。'
    ],
    confirmLabel: '开始测速'
  });
}

async function ensureScreenshotNotice() {
  if (window.QingchangShortcutModel.screenshotNoticeAcknowledged(privacyNotices)) return true;
  const accepted = await privacyDialog({
    title: '截图读取与本地保存说明',
    lead: '快速记账会读取三角洲游戏窗口的画面，在本机读出总资产，并把截图保存到本次记录。',
    points: [
      '读取目标：三角洲游戏窗口；不读取整屏或其他应用窗口。',
      '处理方式：截图和自动读出的数字随本次快速记账保存到当前数据目录的本地账本，不作为云端识别的输入发送给开发者。',
      '截图可能包含昵称、UID、聊天内容等额外信息；对外分享前请遮挡无关内容。',
      '没读准时可以手动填写，不强制上传原图。拒绝本次截图不会影响已有账目和其他基础功能。'
    ],
    confirmLabel: '开始截图'
  });
  if (!accepted) return false;
  try {
    privacyNotices = await api.acknowledgeNotice('screenshot');
    return true;
  } catch (error) {
    toast(error.message, true);
    return false;
  }
}

async function confirmMicrophoneNotice() {
  if (privacyNotices.microphone?.at) return true;
  const accepted = await privacyDialog({
    title: '麦克风与采集卡声音读取说明',
    lead: '声音测试和试音会读取你选择的麦克风或采集卡声音，仅用于本机音量、噪声和麦克风声音活动判断。',
    points: [
      '用途：检查输入设备是否工作、音量是否过小或过大；声音测试不是声纹录入，也不用于身份认证。',
      '处理：试音音频默认只在内存中处理，离开页面即释放；只有你主动点击“保存试音 WAV”时才写入所选路径。',
      '麦克风权限由 Windows 和浏览器媒体权限控制；取消本次说明不会开始录音，也不影响基础记账。',
      '声纹特征需要另行单独同意；本说明不授权声纹提取、保存或自动识别。'
    ],
    confirmLabel: '开始声音测试'
  });
  if (!accepted) return false;
  try {
    privacyNotices = await api.acknowledgeNotice('microphone');
    return true;
  } catch (error) {
    toast(error.message, true);
    return false;
  }
}

async function grantVoiceprintConsent() {
  const accepted = await privacyDialog({
    title: '声纹处理单独同意',
    lead: '声纹特征可能属于生物识别类敏感个人信息；泄露或被滥用可能损害个人权益。该功能不是基础记账所必需。',
    points: [
      '目的：在本机提取主播声音特征，用于自动区分主播与其他声音，并控制直播形象；不用于身份认证。',
      '数据：所选采集卡或麦克风的音频片段、声音特征向量和声音来源标识。',
      '保存：声音特征保存在当前数据目录的 live-speaker-campplus-profile.json，不属于加密业务账本；音频默认不保存，主动导出试音时才会生成文件。',
      '风险与期限：请防止其他 Windows 账户或程序读取该文件；特征保留至你撤回同意、删除声纹或替换校准资料。',
      '撤回：可随时在“设置 → 隐私与关于”中撤回同意并删除当前数据目录的声纹文件；撤回不影响基础记账。'
    ],
    confirmLabel: '同意并启用声纹处理'
  });
  if (!accepted) return;
  try {
    voiceprintConsent = await api.setFeatureConsent({ feature: 'voiceprint', granted: true, confirmed: true });
    render();
    toast('已单独同意声纹处理；需要时再在直播形象助手中录入主播声音');
  } catch (error) { toast(error.message, true); }
}

async function revokeVoiceprintConsent() {
  const accepted = await privacyDialog({
    title: '撤回声纹处理同意',
    lead: '撤回后将立即停止声纹识别，并删除当前数据目录中的声纹特征文件。',
    points: [
      '基础记账、订单和账号资料不受影响。',
      '已经导出、复制或在其他数据目录保存的声纹文件需要你另行删除。',
      '撤回不影响撤回前依法完成的处理。'
    ],
    confirmLabel: '撤回并删除声纹',
    danger: true
  });
  if (!accepted) return;
  try {
    voiceprintConsent = await api.setFeatureConsent({ feature: 'voiceprint', granted: false, confirmed: true });
    render();
    toast('已撤回声纹处理同意，当前数据目录的声纹文件已删除');
  } catch (error) { toast(error.message, true); }
}

function modal(title, body, actionLabel = '保存') {
  const returnFocusNode=accountModal?.returnFocusNode||(document.activeElement instanceof Element?document.activeElement:null);
  accountModal = { ...accountModal, title, body, actionLabel, returnFocusNode, version:(Number(accountModal?.version)||0)+1 };
  renderModalLayer({focus:true});
}
function accountModalHtml() {
  const preview=accountModal.kind==='rental-preview';
  const closeOnly=preview||accountModal.kind==='loadout-view'||accountModal.kind==='setup-guide'||accountModal.closeOnly===true;
  const quick=accountModal.kind==='quick-entry';
  const quickLinearGuide=accountModal.kind==='quick-linear-start'&&accountModal.guideOnly===true;
  const quickLinearOwnExpand=accountModal.kind==='quick-linear-start'&&accountModal.guideOnly!==true&&accountModal.quickOwnAccount===true;
  const settlement=accountModal.kind==='rental-settlement';
    const appUpdate=accountModal.kind==='app-update';
  const linear=String(accountModal.kind||'').startsWith('quick-linear-');
  const updateInstalling=appUpdate&&String(updaterStatus.phase||accountModal.phase||'')==='installing';
  const existingQuick=quick&&accountModal.draft&&state.quickEntries.some(item=>item.id===accountModal.draft.id);
  const quickFooter=quick?QingchangQuickPage.footerState(state,accountModal.draft):null;
  const quickInitialNet=quickFooter?.net!=null?quickMoney(quickFooter.net):'还没算好';
  const quickInitialHint=quickFooter?.hint||'';
  const quickPrimaryAction=quick?QingchangQuickLedger.primaryActionForEntry(accountModal.draft,state):'confirm';
  const quickPrimaryLabel=quickPrimaryAction==='save-draft'?'先存着，去打单':accountModal.actionLabel;
  const foot=quickLinearGuide
    ? ''
    : appUpdate
    ? updateModalFoot()
    : quick
    ? `<div class="quick-entry-foot">${existingQuick?`<div class="quick-foot-left"><button type="button" class="btn quiet quick-foot-delete" data-act="quick-delete" data-id="${esc(accountModal.draft.id)}">删除整笔记录</button></div>`:'<div class="quick-foot-left"></div>'}<div class="quick-foot-net"><span>净收入</span><b id="quick-net-preview">${esc(quickInitialNet)}</b><small id="quick-foot-hint">${esc(quickInitialHint)}</small></div><div class="quick-foot-actions"><button class="btn" data-act="close-modal">取消</button><button class="btn primary" data-act="modal-submit" data-quick-primary-action="${quickPrimaryAction}">${esc(quickPrimaryLabel)}</button></div></div>`
    : settlement
    ? rentalSettlementFootMarkup(accountModal.settlementDraft)
    : `<div class="modal-foot">${closeOnly?`<button class="btn primary" data-act="close-modal">${accountModal.kind==='setup-guide'?'知道了':'关闭'}</button>`:`<button class="btn" data-act="close-modal">取消</button>${accountModal.kind==='new-order'?'<button class="btn" data-act="order-create-draft">保存草稿</button>':''}<button class="btn primary" data-act="modal-submit">${esc(accountModal.actionLabel)}</button>`}</div>`;
  return `<div class="modal-back" data-act="modal-back"><section class="modal${accountModal.wide?' wide':''}${quick?' quick-entry-dialog':''}${linear?' quick-linear-modal':''}${quickLinearGuide?' quick-linear-guide-dialog':''}${quickLinearOwnExpand?' quick-linear-own-expand':''}${settlement?' rental-settlement-dialog':''}${appUpdate?' app-update-dialog':''}" role="dialog" aria-modal="true" aria-labelledby="qingchang-modal-title" tabindex="-1" data-modal-context="${esc((accountModal.kind||'modal')+':'+(accountModal.id||''))}" data-modal-version="${esc(accountModal.version||0)}" data-update-modal-phase="${esc(accountModal.phase||'')}"><div class="modal-head"><h2 id="qingchang-modal-title">${esc(accountModal.title)}</h2>${updateInstalling?'':'<button class="modal-close" type="button" data-act="close-modal" aria-label="关闭" title="关闭">×</button>'}</div><div class="modal-body${quick?' quick-entry-body':''}">${accountModal.body}</div>${foot}</section></div>`;
}
function quickImageViewerHtml(){
  if(!quickImageViewer)return '';
  const view=quickImageViewer.view==='detail'&&quickImageViewer.detail?'detail':'full';
  const src=view==='detail'?quickImageViewer.detail:quickImageViewer.image;
  const title=quickImageViewer.title||'截图';
  const zoom=Math.max(1,Math.min(3,Number(quickImageViewer.zoom)||1));
  const panX=Number(quickImageViewer.panX)||0,panY=Number(quickImageViewer.panY)||0;
  return `<div class="quick-image-viewer-back" id="quick-image-viewer-root" data-act="quick-view-close">
    <section class="quick-image-viewer" data-act="quick-view-noop" role="dialog" aria-modal="true" aria-labelledby="quick-image-viewer-title" tabindex="-1">
      <header class="quick-image-viewer-head"><div><small>轻场截图查看器</small><h2 id="quick-image-viewer-title">${esc(title)}</h2></div><div class="quick-image-viewer-head-actions"><button type="button" class="btn sm" data-act="quick-view-zoom-out" ${zoom<=1?'disabled':''}>缩小</button><span data-quick-view-zoom-label>${Math.round(zoom*100)}%</span><button type="button" class="btn sm" data-act="quick-view-zoom-in" ${zoom>=3?'disabled':''}>放大</button><button type="button" class="btn sm" data-act="quick-view-reset" ${zoom===1&&panX===0&&panY===0?'disabled':''}>复位</button><button type="button" class="btn sm primary" data-act="quick-view-close">关闭</button></div></header>
      ${quickImageViewer.detail?`<div class="quick-image-viewer-tabs" role="tablist" aria-label="截图范围"><button type="button" role="tab" aria-selected="${view==='full'}" class="${view==='full'?'is-active':''}" data-act="quick-view-mode" data-view="full">整张截图</button><button type="button" role="tab" aria-selected="${view==='detail'}" class="${view==='detail'?'is-active':''}" data-act="quick-view-mode" data-view="detail">${quickImageViewer.kind==='startCash'||quickImageViewer.kind==='endCash'?'右上角清晰局部':'清晰局部'}</button></div>`:''}
      <div class="quick-image-viewer-stage${zoom>1?' is-zoomed':''}" data-view="${view}">
        ${quickImageViewer.error?`<div class="quick-image-viewer-error" role="alert"><b>这张截图暂时打不开</b><p>${esc(quickImageViewer.error)}</p><small>如果是在设置里清理过截图，自动读出的数字、费用和净收入仍然保留。</small></div>`:`<img class="quick-image-viewer-image" src="${esc(src)}" alt="${esc(title)}" draggable="false" style="--zoom:${zoom};--pan-x:${panX}px;--pan-y:${panY}px">`}
      </div>
      <footer class="quick-image-viewer-foot"><span>拖动可查看放大后的区域；滚轮缩放；按 Esc 关闭。</span><button type="button" class="btn sm" data-act="quick-view-close">返回记录</button></footer>
    </section>
  </div>`;
}
function paintQuickImageViewer(){
 if(!quickImageViewer)return;
 const root=$('#quick-image-viewer-root',viewerLayer);
 if(!root)return;
 const zoom=Math.max(1,Math.min(3,Number(quickImageViewer.zoom)||1));
 const panX=Math.max(-2400,Math.min(2400,Number(quickImageViewer.panX)||0));
 const panY=Math.max(-2400,Math.min(2400,Number(quickImageViewer.panY)||0));
 const stage=$('.quick-image-viewer-stage',root),image=$('.quick-image-viewer-image',root);
 stage?.classList.toggle('is-zoomed',zoom>1);
 const view=quickImageViewer.view==='detail'&&quickImageViewer.detail?'detail':'full';
 if(stage)stage.dataset.view=view;
 if(image){
  const src=view==='detail'?quickImageViewer.detail:quickImageViewer.image;
  if(image.getAttribute('src')!==src)image.setAttribute('src',src);
  image.style.setProperty('--zoom',String(zoom));
  image.style.setProperty('--pan-x',`${panX}px`);
  image.style.setProperty('--pan-y',`${panY}px`);
 }
 const label=$('[data-quick-view-zoom-label]',root);
 if(label)label.textContent=`${Math.round(zoom*100)}%`;
 const out=$('[data-act="quick-view-zoom-out"]',root),inButton=$('[data-act="quick-view-zoom-in"]',root),reset=$('[data-act="quick-view-reset"]',root);
 if(out)out.disabled=zoom<=1;
 if(inButton)inButton.disabled=zoom>=3;
 if(reset)reset.disabled=zoom===1&&panX===0&&panY===0;
 for(const tab of $$('[data-act="quick-view-mode"]',root)){
  const active=tab.dataset.view===view;
  tab.classList.toggle('is-active',active);
  tab.setAttribute('aria-selected',String(active));
 }
}
async function dismissQuickImageViewerLayer(){
 const root=$('#quick-image-viewer-root',viewerLayer);
 if(root)await QingchangMotion.animateExit(root,()=>root.remove());
 if(!viewerLayer.querySelector('#quick-image-viewer-root'))viewerLayer.replaceChildren();
 syncOverlayState();
}
function renderQuickImageViewer({focus=false,force=false}={}){
 const existing=$('#quick-image-viewer-root',viewerLayer);
 if(!quickImageViewer){
  if(existing)dismissQuickImageViewerLayer();
  else if(viewerLayer.childNodes.length)viewerLayer.replaceChildren();
  syncOverlayState();
  return;
 }
 if(existing&&!force){
  QingchangMotion.cancelExit(existing);
  paintQuickImageViewer();
  syncOverlayState();
  return;
 }
 if(existing){
  QingchangMotion.cancelExit(existing);
  viewerLayer.replaceChildren();
 }
 viewerLayer.innerHTML=quickImageViewerHtml();
 const root=$('#quick-image-viewer-root',viewerLayer);
 if(root)QingchangMotion.enterSurface(root);
 syncOverlayState();
 if(focus)queueMicrotask(()=>$('.quick-image-viewer',viewerLayer)?.focus({preventScroll:true,focusVisible:false}));
}
function openQuickShotViewer(target){
  const entryId=target?.dataset?.entry||'',segmentId=target?.dataset?.segment||'',kind=target?.dataset?.kind||'';
  const entry=(accountModal?.kind==='quick-entry'&&accountModal.draft?.id===entryId)?accountModal.draft:state.quickEntries.find(item=>item.id===entryId);
  const segment=entry?.segments?.find(item=>item.id===segmentId);
  const shot=segment?QingchangQuickLedger.shotOf(segment,kind):null;
  const title=QingchangQuickLedger.SHOT_DEFS[kind]?.label||QUICK_SHOT_LABELS[kind]||'截图';
  if(!shot?.image){
    toast(shot?.unavailable?`“${title}”截图所在位置当前不可用；金额和账目仍保留。`:`“${title}”截图已清理或读取不到；自动读出的数字、费用和净收入仍保留。`,true);
    return;
  }
  quickImageViewer={entryId,segmentId,kind,title,image:shot.image,detail:shot.detail||'',view:'full',zoom:1,panX:0,panY:0,error:''};
  renderQuickImageViewer({focus:true});
}
function openOrderShotViewer(target){
  const orderId=target?.dataset?.order||'',segmentId=target?.dataset?.segment||'',checkpointId=target?.dataset?.checkpoint||'',index=Number(target?.dataset?.index);
  const order=(orderCorrection?.id===orderId?orderCorrection.draft:state.orders.find(item=>item.id===orderId));
  const segment=order?.segments?.find(item=>item.id===segmentId);
  const checkpoints=segment?.checkpoints||[];
  const checkpoint=checkpoints.find(item=>checkpointId&&item.id===checkpointId)||(Number.isInteger(index)?checkpoints[index]:null);
  const title=String(checkpoint?.kind||`截图节点 ${Number.isInteger(index)?index+1:''}`).trim()||'截图节点';
  if(!checkpoint?.image){toast(`“${title}”截图已清理或读取不到；订单的自动读数和金额仍保留。`,true);return;}
  quickImageViewer={title,image:checkpoint.image,detail:'',view:'full',zoom:1,panX:0,panY:0,error:''};
  renderQuickImageViewer({focus:true});
}
function closeQuickImageViewer(){
  if(!quickImageViewer)return;
  quickImageViewer=null;
  renderQuickImageViewer();
}
function setQuickImageViewer(next){
  if(!quickImageViewer)return;
  const previousZoom=Math.max(1,Math.min(3,Number(quickImageViewer.zoom)||1));
  quickImageViewer={...quickImageViewer,...next};
  const zoom=Math.max(1,Math.min(3,Number(quickImageViewer.zoom)||1));
  if(zoom<=1){quickImageViewer.zoom=1;quickImageViewer.panX=0;quickImageViewer.panY=0;}
  else if(zoom!==previousZoom){
   const ratio=zoom/previousZoom;
   quickImageViewer.panX=(Number(quickImageViewer.panX)||0)*ratio;
   quickImageViewer.panY=(Number(quickImageViewer.panY)||0)*ratio;
  }
  paintQuickImageViewer();
}
function openAccountModal(account = null) {
  const a = account || { owner: '', account: '', password: '', source: '会员', customSource: '', region: '微信区', note: '' };
  accountModal = { kind: account ? 'edit-account' : 'new-account', id: account?.id || null };
  const body = `<div class="form-grid"><div class="field"><label>号主</label><input id="m-owner" value="${esc(a.owner)}" placeholder="号主称呼"></div><div class="field"><label>账号分类</label><select id="m-source">${SOURCES.map(x=>`<option ${a.source===x?'selected':''}>${x}</option>`).join('')}</select></div><div class="field ${a.source==='其他'?'':'hidden'}" id="m-custom-wrap"><label>自定义分类名</label><input id="m-custom" value="${esc(a.customSource)}" placeholder="填写分类"></div><div class="field"><label>游戏账号</label><input id="m-account" value="${esc(a.account)}" autocomplete="off"></div><div class="field"><label>账号密码</label><input id="m-password" type="password" value="${esc(a.password)}" autocomplete="new-password"></div><div class="field"><label>分区</label><select id="m-region"><option ${a.region==='微信区'?'selected':''}>微信区</option><option ${a.region==='QQ区'?'selected':''}>QQ区</option></select></div><div class="field full"><label>备注</label><textarea id="m-note">${esc(a.note)}</textarea></div></div><div class="notice" style="margin-top:13px">账号和密码只保存在本机加密数据库中。账号列表和直播输出默认不显示明文。</div>`;
  modal(account ? '编辑账号资料' : '添加账号', body, account ? '保存修改' : '添加账号');
}
function openNewOrder() {
 const defaultCommission=qingchangDomain.normalizeCommissionRate(state.settings.quick?.defaultCommissionRate)??0;
 const defaultSplitCount=qingchangDomain.normalizeSplitCount(state.settings.quick?.defaultSplitCount);
 accountModal={kind:'new-order',rentalLeaseId:'',orderBillingChoice:'coin',orderSplitCount:defaultSplitCount};
 const fields=(key,label,type='text')=>'<div class="field"><label for="m-order-'+key+'">'+label+'</label><input id="m-order-'+key+'" type="'+type+'" '+(type==='number'?'min="0" step="any"':'')+' autocomplete="off"></div>';
 const coinField=(key,label)=>`<div class="field"><label for="m-order-${key}">${label}</label><input id="m-order-${key}" data-coin-format inputmode="decimal" autocomplete="off" placeholder="例如 1亿 或 8000万"><small class="coin-input-help" data-coin-help>可以直接粘贴游戏里看到的数字</small></div>`;
 const unitField=prefix=>`<div class="field"><label for="m-order-${prefix}-unit">单价单位</label><select id="m-order-${prefix}-unit"><option value="">请选择</option><option value="game">哈夫币（按比例折算）</option><option value="cny">人民币（直接计算）</option></select></div>`;
 const leases=QingchangRentalModel.availableLeases(state);
 const rentalOptions=leases.map(lease=>`<option value="${esc(lease.id)}">${esc(QingchangRentalModel.displayName(lease))} · ${esc(rentalPlatformText(lease))} · ${esc(QingchangRentalModel.maskAccount(lease.loginAccount))}${QingchangRentalModel.isExpired(lease)?' · 已到期':''}</option>`).join('');
    const body=`<div class="form-grid"><div class="order-create-name">${fields('name','订单名称')}</div>${QingchangQuickPage.billingChoiceCards({
     name:'order-create-billing',
     label:'新建订单计费方式',
     className:'order-create-billing',
     selected:'coin',
     values:{coin:'cash-items',asset:'asset',actual:'actual',none:'none'}
    })}<div class="field full" data-create-rental><label for="m-order-rental">从租号管理选择（可选）</label><div class="rental-pick-row"><select id="m-order-rental"><option value="">不使用租号资料，手动填写</option>${rentalOptions}</select><button class="btn" data-act="rental-copy-order" disabled>复制登录信息</button></div><small>选择后带入备注、区服和默认单价；已归还、归档或正在其他订单使用的账号不会出现在这里。</small></div><div class="field full"><label for="m-order-account-name">本单账号 / 备注（可选）</label><input id="m-order-account-name" value="" placeholder="例如 A号 / 朋友号；也可从上方租号资料带入" autocomplete="off"></div><div data-create-basis="asset">${coinField('start-total','开始总资产')}</div><div data-create-basis="cash-items">${coinField('start-balance','开始现金余额')}</div><div data-create-basis="asset cash-items">${fields('ratio','租号比例 · 1 元兑换（万哈夫币）','number')}</div><div class="field" data-create-choice="actual"><label for="m-order-actual-fee">本单实付号钱（元）</label><input id="m-order-actual-fee" type="number" min="0" step="0.01" placeholder="例如 80；明确不用付也请填 0"><small>填实付后不再要求开始余额和兑换比例。</small></div><div class="field"><label for="m-order-commission">俱乐部抽成（%）</label><input id="m-order-commission" type="number" min="0" max="100" step="0.1" value="${esc(defaultCommission)}"><small id="m-order-commission-help" data-commission-help>0 表示私单；填写收入后显示抽成与到手。</small></div></div><div class="notice" data-create-basis-hint>纯币会按开始、结束哈夫币差额计算；总资产按总资产差额计算；实付只需填写本单实际号钱。</div><details class="order-create-options" data-create-rental data-create-basis="cash-items"><summary>商行另收的装备和费用（按需填写）</summary><div class="field"><label for="m-order-suit-mode">头甲怎么算</label><select id="m-order-suit-mode"><option value="suit">按六套计费</option><option value="split">六头、六甲分开计费</option></select><small>切换后只计算当前算法，不会把按套和按件同时相加。</small></div>${[['suit','六套'],['helmet','六头'],['armor','六甲'],['ammo','AWM 子弹']].map(([prefix,label])=>`<div class="order-create-optional" data-create-head-item="${prefix}"><label><input type="checkbox" id="m-order-${prefix}-used"> 本单${label}需要另收</label><div data-create-item="${prefix}" hidden><div class="form-grid">${fields(prefix+'-start','开始数量','number')}${fields(prefix+'-price','单价','number')}${unitField(prefix)}</div></div></div>`).join('')}<p class="workflow-note">这些项目只按双方约定的数量、单价和单位另算，不表示再从纯币余额里扣一次。旧账原有计费关系仍保留查看。</p></details><details class="order-create-options"><summary>开始截图与约定收入（可选）</summary><div class="form-grid">${fileSlot('m-order-file','开始截图','此处截图仅留档；余额请核对后填写。')}${fields('income','约定订单收入（元，结算时仍可修改）','number')}</div></details><p class="workflow-note">余额可填 317,814,999、317.8M 或 0；裸数字按币计。比例只填万位：450000 币/元应填 45。收入和其他支出在结算时填写；不完整的信息可先保存草稿。</p>`;
 const incomeSplitControl=`<div class="field"><label>收入归属</label><div class="qc-segment order-create-split" role="radiogroup" aria-label="收入归属"><label class="qc-segment-option${defaultSplitCount===1?' is-selected':''}"><input type="radio" name="order-create-split" value="1" ${defaultSplitCount===1?'checked':''}><span>1人独享</span></label><label class="qc-segment-option${defaultSplitCount===2?' is-selected':''}"><input type="radio" name="order-create-split" value="2" ${defaultSplitCount===2?'checked':''}><span>2人平分</span></label></div><small>只影响本人收入，不改变订单总收入。</small></div>`;
 const bodyWithIncomeSplit=body.replace('</div></div><div class="notice" data-create-basis-hint>',`${incomeSplitControl}</div></div><div class="notice" data-create-basis-hint>`);
 modal('新建订单并填写开始信息',bodyWithIncomeSplit,'保存并开始');
 syncOrderCreateControls();
  updateOrderCreateCommissionPreview();
}
function quickEntryModalOptions(){
  const ui=accountModal?.quickUi||{};
  return {...(ui.advanced?{advanced:{...ui.advanced}}:{}),...(Object.hasOwn(ui,'wholeCostOpen')?{wholeCostOpen:ui.wholeCostOpen}:{}),...(accountModal?.autoCreatedSegmentIds?.length?{autoCreatedSegmentIds:[...accountModal.autoCreatedSegmentIds]}:{}),...(accountModal?.carryoverStart?{carryoverStart:true}:{})};
}
function quickEnsureNumericSegment(entry){
  let next=structuredClone(entry);
  if(['asset','balance-items','balance-manual'].includes(next.rentalMode)&&!(next.segments||[]).length){
    next=QingchangQuickLedger.ensureManualSegment(next,state.settings,{mode:next.rentalMode,now:safeNow()});
  }
  return next;
}
function quickApplyLeaseDefaults(source,lease,{includeStart=true,includeRatio=true}={}){
  let next=structuredClone(source);
  if(!lease)return {entry:next,carryoverStart:false};
  next.rentalLeaseId=lease.id;
  next=quickEnsureNumericSegment(next);
  const segment=next.segments?.[0];
  if(!segment)return {entry:next,carryoverStart:false};
  segment.rentalLeaseId=lease.id;
  segment.accountLabel=segment.accountLabel||QingchangRentalModel.displayName(lease);
  if(includeRatio){
    const ratio=rentalRatioPreset(lease);
    if(ratio>0)segment.ratioCoinPerYuan=ratio;
  }
  let carryoverStart=false;
  if(includeStart&&['asset','balance-manual','balance-items'].includes(next.rentalMode)){
    const balance=QingchangAccountingLedger.leaseBalanceSummary(state,lease);
    const field=next.rentalMode==='asset'?'startTotal':'startCashBalance';
    const value=next.rentalMode==='asset'?balance?.currentTotalAsset:balance?.currentHaufcoin;
    if(value!=null){
      segment[field]=value;
      segment[field==='startTotal'?'startTotalManual':'startCashManual']=value;
      segment[field==='startTotal'?'startTotalSource':'startCashSource']='manual';
      carryoverStart=true;
    }
  }
  return {entry:next,carryoverStart};
}
function openQuickEntry(entry,isNew=false,{focusEnd=false,carryoverStart=false}={}){
  const trigger=document.activeElement;
  if(quickRetake&&quickRetake.entryId!==entry.id)quickRetake=null;
  let draft=quickEnsureNumericSegment(entry);
  const originalSegmentIds=new Set((draft.segments||[]).map(segment=>segment.id));
  const autoCreatedSegmentIds=(draft.segments||[]).filter(segment=>!originalSegmentIds.has(segment.id)).map(segment=>segment.id);
  accountModal={kind:'quick-entry',id:entry.id,version:0,draft,isNew,canDraft:entry.status!=='confirmed',saveAsDraft:false,quickDirty:false,quickOverride:['asset','cash-items','balance-items','balance-manual'].includes(entry.rentalMode)&&entry.actualRentalFee!=null,quickUi:{advanced:{}},autoCreatedSegmentIds,carryoverStart,manualStartTouched:!isNew&&QingchangQuickLedger.entryBalanceValue(draft,'start')!=null,returnFocus:trigger?{act:trigger.dataset?.act||'',id:trigger.dataset?.id||'',nav:trigger.dataset?.nav||'',nodeId:trigger.id||''}:null};
  modal(entry.status==='confirmed'?'修改已确认记录':'快速记账',(quickRetake?QingchangQuickPage.retakeBanner(quickRetake):'')+QingchangQuickPage.entryModal(state,draft,quickEntryModalOptions()),entry.status==='confirmed'?'保存修改':'确认记账');
  queueMicrotask(()=>{updateQuickPreview();const endSelector=draft.rentalMode==='asset'?'[data-quick-seg-end]':'[data-quick-seg-end-cash]';const field=focusEnd?$(endSelector):$('#quick-income');const dialog=document.querySelector('.modal');(field||dialog)?.focus({preventScroll:true});});
}
function openQuickNew(){
  const open=QingchangQuickLedger.openSegment(state);
  const draft=open?.entry||QingchangQuickLedger.summary(state,dayKey()).recent.find(entry=>entry.status!=='confirmed');
  if(draft){openQuickEntry(draft,false);return;}
  let entry=QingchangQuickLedger.emptyEntry(safeNow(),id);
  const quick=state.settings.quick||{};
  let billingOption=quick.defaultBillingOption;
  if(!billingOption||billingOption==='unset')billingOption='coin';
  let fillMethod=quick.defaultFillMethod||'manual';
  if(!quick.defaultBillingMode&&!quick.defaultBillingOption)fillMethod='manual';
  entry.billingOption=billingOption;
  entry.fillMethod=fillMethod;
  entry.rentalMode=QingchangQuickLedger.modeForBilling(billingOption,fillMethod)
    ||(QingchangQuickLedger.VALID_MODES.includes(quick.defaultBillingMode)?quick.defaultBillingMode:'balance-manual');
  entry.commissionRate=qingchangDomain.normalizeCommissionRate(quick.defaultCommissionRate)??0;
  entry.splitCount=qingchangDomain.normalizeSplitCount(quick.defaultSplitCount);
  entry=quickEnsureNumericSegment(entry);
  const lease=QingchangRentalModel.defaultQuickLease(state);
  const applied=quickApplyLeaseDefaults(entry,lease);
  openQuickEntry(applied.entry,true,{carryoverStart:applied.carryoverStart});
}
function openQuickForOrder(orderId){
  const order=state.orders.find(item=>item.id===orderId);
  if(!order)return toast('订单已不存在',true);
  const linked=order.quickEntryId
    ?state.quickEntries.find(entry=>entry.id===order.quickEntryId)
    :state.quickEntries.find(entry=>entry.orderId===order.id);
  if(linked){openQuickEntry(linked,false);return;}
  const amounts=QingchangOrderFlow.amounts(order);
  const entry=QingchangQuickLedger.emptyEntry(safeNow(),id);
  const orderLeases=[...new Set((order.segments||[]).map(segment=>segment.rentalLeaseId).filter(Boolean))];
  const orderBooking=QingchangAccountingLedger.orderRentalBooking(state,order);
  const wholeLease=orderBooking.parts.every(part=>part.settledMode==='whole');
  const rentalMode=order.billingMode==='none'||wholeLease?'none':'manual';
  const actualRentalFee=order.billingMode==='none'||wholeLease
    ?null
    :order.actualRentalFee!==''&&order.actualRentalFee!=null
      ?qingchangDomain.round2(Number(order.actualRentalFee))
      :amounts.costReady?qingchangDomain.round2(orderBooking.parts.reduce((sum,part)=>sum+part.amount,0)):null;
  Object.assign(entry,{
    orderId:order.id,
    rentalBooking:order.rentalBooking,
    income:order.income===''||order.income==null?null:Number(order.income),
    commissionRate:qingchangDomain.normalizeCommissionRate(order.commissionRate)??0,
    splitCount:qingchangDomain.normalizeSplitCount(order.splitCount),
    rentalMode,
    billingOption:wholeLease?'none':order.billingMode==='none'?'none':'actual',
    fillMethod:'manual',
    rentalLeaseId:orderLeases.length===1?orderLeases[0]:'',
    actualRentalFee,
    otherExpenses:Number(order.expenses)||0,
    note:String(order.note||''),
    segments:(order.segments||[]).map((segment,index)=>({
      id:segment.id||id(),
      rentalLeaseId:segment.rentalLeaseId||'',
      accountLabel:segment.accountName||`账号 ${index+1}`,
      startedAt:segment.useStartedAt||order.startedAt||order.createdAt||safeNow(),
      endedAt:segment.useEndedAt||order.completedAt||order.endedAt||''
    }))
  });
  openQuickEntry(entry,true);
}
function quickNumber(value){
  if(value===''||value==null)return null;
  const number=Number(value);
  return Number.isFinite(number)?number:null;
}
function coinInputHelpText(value){
  const parsed=qingchangDomain.parseAmount(value);
  if(parsed.normalized&&!parsed.ok)return parsed.error;
  const conversion=qingchangDomain.coinConversionHint(value);
  if(parsed.ok&&conversion)return `${qingchangDomain.formatCoinInput(parsed.value)||parsed.value} 币 · ${conversion}`;
  return qingchangDomain.amountHelpText(value)||'可以直接粘贴游戏里看到的数字';
}
function takeHomePreviewText(income, rate, splitCount, format=quickMoney){
  const normalizedRate=qingchangDomain.normalizeCommissionRate(rate);
  const split=qingchangDomain.normalizeSplitCount(splitCount);
  if(normalizedRate==null)return '俱乐部抽成应为 0 到 100，最多保留 1 位小数';
  if(income==null)return split===2?'填写收入后显示抽成后金额与平分结果':'填写收入后显示抽成与到手';
  const amount=qingchangDomain.commissionBreakdown(income,normalizedRate,0,0,split);
  if(split===2)return normalizedRate>0
    ?`抽后 ${format(amount.afterCommission)} ÷ 2人 = 本人到手 ${format(amount.takeHome)}`
    :`无抽成 · 本人到手 ${format(amount.takeHome)}`;
  if(normalizedRate<=0)return `无抽成 · 本人到手 ${format(amount.takeHome)}`;
  return `抽成 ${format(amount.commissionAmount)} · 抽成后到手 ${format(amount.takeHome)}`;
}
function updateOrderCreateCommissionPreview(){
  const help=$('#m-order-commission-help');
  if(!help)return;
  const rate=qingchangDomain.normalizeCommissionRate($('#m-order-commission')?.value);
  if(rate==null){help.textContent='俱乐部抽成应为 0 到 100，最多保留 1 位小数';help.classList.add('is-error');return;}
  const income=quickNumber($('#m-order-income')?.value);
  const split=document.querySelector('input[name="order-create-split"]:checked')?.value;
  help.textContent=takeHomePreviewText(income,rate,split,quickMoney);
  help.classList.remove('is-error');
}
function paintCoinInputHelp(input){
  if(!input?.matches?.('[data-coin-format]'))return;
  const parsed=qingchangDomain.parseAmount(input.value);
  input.setAttribute('aria-invalid',parsed.ok?'false':'true');
  const help=input.closest('.field,label')?.querySelector('[data-coin-help]');
  if(help){
    help.textContent=coinInputHelpText(input.value);
    help.classList.toggle('is-error',parsed.normalized&&!parsed.ok);
    help.classList.toggle('is-ok',parsed.normalized&&parsed.ok);
  }
}
function quickRatioWan(value){
  if(value===''||value==null)return null;
  try{return qingchangDomain.ratioFromWan(value);}catch(_){return null;}
}
function quickManualValue(value,previousValue,previousManual,ocrValue){
  if(value==null)return null;
  if(ocrValue!=null&&Number(value)===Number(ocrValue))return null;
  if(previousManual!=null)return value;
  if(previousValue==null)return value;
  return Number(value)!==Number(previousValue)?value:null;
}
function quickSegmentsFromForm(entry,modeOverride=''){
  const mode=modeOverride||document.querySelector('input[name="quick-rental-mode"]:checked')?.value||entry.rentalMode;
  const selectedLeaseId=$('[data-quick-lease]')?.value||entry.rentalLeaseId||'';
  const balanceMode=mode==='balance-items'||mode==='balance-manual';
  const manualMode=mode==='balance-manual';
  const fillMethod=document.querySelector('input[name="quick-fill-method"]:checked')?.value||(manualMode?'manual':'screenshot');
  const manualNumeric=manualMode||(mode==='asset'&&fillMethod==='manual');
  const cardRoot=manualNumeric
    ?document.querySelector(`[data-quick-mode-panel="${mode}"]`)
    :document.querySelector('[data-quick-segment-wrap]');
  const cards=cardRoot?[...cardRoot.querySelectorAll('[data-quick-segment]')]:[];
  if(!cards.length)return (entry.segments||[]).map(segment=>({...segment}));
  const activePanel=document.querySelector(`[data-quick-mode-panel="${mode}"]`);
  const ruleNode=balanceMode?activePanel?.querySelector('[data-quick-item-rule]'):null;
  const seen=new Set();
  return cards.filter(card=>{const id=card.dataset.quickSegment;if(seen.has(id))return false;seen.add(id);return true;}).map(card=>{
    const id=card.dataset.quickSegment;
    const previous=(entry.segments||[]).find(segment=>segment.id===id)||{};
    const balanceCard=balanceMode?(cardRoot?.querySelector(`[data-quick-balance-segment="${id}"]`)||document.querySelector(`[data-quick-mode-panel="${mode}"] [data-quick-balance-segment="${id}"]`)):null;
    const read=selector=>{
      const node=balanceCard?.querySelector(selector)||card.querySelector(selector);
      return node?node.value:undefined;
    };
    const amount=selector=>{
      const node=balanceCard?.querySelector(selector)||card.querySelector(selector);
      const raw=String(node?.value??'').trim();
      const parsed=qingchangDomain.parseAmount(raw);
      return {present:Boolean(node),raw,value:parsed.ok?parsed.value:null};
    };
    const start=amount('[data-quick-seg-start]');
    const end=amount('[data-quick-seg-end]');
    const startCash=amount('[data-quick-seg-start-cash]');
    const endCash=amount('[data-quick-seg-end-cash]');
    const startTotal=start.present?start.value:previous.startTotal;
    const endTotal=end.present?end.value:previous.endTotal;
    const startCashBalance=startCash.present?startCash.value:previous.startCashBalance;
    const endCashBalance=endCash.present?endCash.value:previous.endCashBalance;
    const ratioValue=read('[data-quick-seg-ratio]');
    const suitMode=read('[data-quick-suit-mode]');
    const selectedSuitMode=suitMode==='split'?'split':suitMode==='suit'?'suit':previous.suitBillingMode||'suit';
    const item=prefix=>{
      if(!balanceCard)return {};
      const treatment=balanceCard.querySelector(`[data-quick-item-treatment="${prefix}"]`);
      const manualFee=balanceCard.querySelector(`[data-quick-item-manual-fee="${prefix}"]`);
      return {
        [prefix+'Qty']:quickNumber(read(`[data-quick-item-qty="${prefix}"]`)),
        [prefix+'Price']:quickNumber(read(`[data-quick-item-price="${prefix}"]`)),
        [prefix+'PriceUnit']:read(`[data-quick-item-unit="${prefix}"]`)||'',
        ...(treatment?{[prefix+'CashTreatment']:treatment.value||''}:{[prefix+'CashTreatment']:previous[prefix+'CashTreatment']||''}),
        ...(manualFee?{[prefix+'ManualFee']:quickNumber(manualFee.value)}:{[prefix+'ManualFee']:previous[prefix+'ManualFee']})
      };
    };
    const markedEnd=(mode==='asset'?endTotal:endCashBalance)!=null;
    return {...previous,
      id,
      rentalLeaseId:selectedLeaseId||previous.rentalLeaseId||'',
      accountLabel:card.querySelector('[data-quick-seg-label]')?card.querySelector('[data-quick-seg-label]').value:(previous.accountLabel||''),
      endedAt:manualNumeric?(markedEnd?previous.endedAt||safeNow():''):previous.endedAt,
      startTotal,
      endTotal,
      startCashBalance,
      endCashBalance,
      startTotalText:start.present?start.raw:previous.startTotalText||'',
      endTotalText:end.present?end.raw:previous.endTotalText||'',
      startCashText:startCash.present?startCash.raw:previous.startCashText||'',
      endCashText:endCash.present?endCash.raw:previous.endCashText||'',
      startTotalManual:manualMode?startTotal:quickManualValue(startTotal,previous.startTotal,previous.startTotalManual,previous.startOcr?.ok?previous.startOcr.value:null),
      endTotalManual:manualMode?endTotal:quickManualValue(endTotal,previous.endTotal,previous.endTotalManual,previous.endOcr?.ok?previous.endOcr.value:null),
      startCashManual:manualMode?startCashBalance:quickManualValue(startCashBalance,previous.startCashBalance,previous.startCashManual,previous.startCashOcr?.ok?previous.startCashOcr.value:null),
      endCashManual:manualMode?endCashBalance:quickManualValue(endCashBalance,previous.endCashBalance,previous.endCashManual,previous.endCashOcr?.ok?previous.endCashOcr.value:null),
      startTotalSource:manualMode?(startTotal!=null?'manual':''):(startTotal!=null?previous.startTotalSource||'manual':''),
      endTotalSource:manualMode?(endTotal!=null?'manual':''):(endTotal!=null?previous.endTotalSource||'manual':''),
      startCashSource:manualMode?(startCashBalance!=null?'manual':''):(startCashBalance!=null?previous.startCashSource||'manual':''),
      endCashSource:manualMode?(endCashBalance!=null?'manual':''):(endCashBalance!=null?previous.endCashSource||'manual':''),
      ratioCoinPerYuan:quickRatioWan(ratioValue),
      ...(ruleNode?{itemCashRule:ruleNode.value==='asset-only'?'asset-only':''}:{}),
      ...(balanceCard&&read('[data-quick-billable]')!==undefined?{cashBillableCoins:quickNumber(read('[data-quick-billable]'))}:{}),
      suitBillingMode:selectedSuitMode,
      ...(selectedSuitMode==='split'?{}:{suitQty:previous.suitQty,suitPrice:previous.suitPrice,suitPriceUnit:previous.suitPriceUnit,suitCashTreatment:previous.suitCashTreatment,suitManualFee:previous.suitManualFee}),
      ...(selectedSuitMode==='split'?{}:{helmetQty:previous.helmetQty,helmetPrice:previous.helmetPrice,helmetPriceUnit:previous.helmetPriceUnit}),
      ...(selectedSuitMode==='split'?{}:{armorQty:previous.armorQty,armorPrice:previous.armorPrice,armorPriceUnit:previous.armorPriceUnit}),
      ...(selectedSuitMode==='split'?{}:item('suit')),
      ...(selectedSuitMode==='split'?item('helmet'):{}),
      ...(selectedSuitMode==='split'?item('armor'):{}),
      ...item('ammo')
    };
  });
}
function quickEntryFromForm(entry,modeOverride=''){
  const mode=modeOverride||document.querySelector('input[name="quick-rental-mode"]:checked')?.value||entry.rentalMode;
  const rentalLeaseId=$('[data-quick-lease]')?.value||entry.rentalLeaseId||'';
  const balanceChoice=mode==='balance-items'||mode==='balance-manual';
  const feeInput=balanceChoice
    ?document.querySelector(`[data-quick-mode-panel="${mode}"] #quick-balance-actual-fee`)||$('#quick-balance-actual-fee')
    :$('#quick-actual-fee');
  const commissionInput=$('#quick-commission-rate');
  return {...entry,
    income:quickNumber($('#quick-income')?.value),
    commissionRate:commissionInput?.validity?.badInput?null:qingchangDomain.normalizeCommissionRate(commissionInput?.value),
    splitCount:qingchangDomain.normalizeSplitCount(document.querySelector('input[name="quick-split-count"]:checked')?.value??entry.splitCount),
    rentalMode:mode,
    billingOption:QingchangQuickLedger.billingOptionForMode(mode),
    fillMethod:QingchangQuickLedger.fillMethodForMode(mode),
    rentalLeaseId,
    actualRentalFee:quickNumber(feeInput?.value),
    otherExpenses:quickNumber($('#quick-other-expenses')?.value)??0,
    note:$('#quick-note')?.value||'',
    segments:quickSegmentsFromForm(entry,mode)
  };
}
function quickMoney(value){
  const number=Number(value);
  if(!Number.isFinite(number))return '¥0.00';
  return `${number<0?'-':''}¥${Math.abs(number).toFixed(2)}`;
}
function quickFileSize(bytes){
  const value=Math.max(0,Number(bytes)||0);
  if(value<1024)return `${value} B`;
  if(value<1024*1024)return `${(value/1024).toFixed(value<10*1024?1:0)} KB`;
  return `${(value/1024/1024).toFixed(value<10*1024*1024?1:0)} MB`;
}
function quickSourceLabel(value,ocr){
  if(value==null)return ['muted','还没填'];
  if(ocr?.ok&&Number(value)===Number(ocr.value))return ['ok','自动读出'];
  if(ocr?.ok)return ['manual','已手动修改'];
  return ['manual','手动填写'];
}
function paintQuickAmountHelp(input){
  if(!input)return null;
  const parsed=qingchangDomain.parseAmount(input.value);
  const help=input.closest('.quick-shot-editor,label')?.querySelector('[data-quick-amount-help]');
  if(help){
    help.textContent=QingchangQuickPage.amountHelpMarkup(input.value);
    help.classList.toggle('is-ok',Boolean(parsed.normalized&&parsed.ok));
    help.classList.toggle('is-error',Boolean(parsed.normalized&&!parsed.ok));
  }
  input.setAttribute('aria-invalid',parsed.ok?'false':'true');
  return parsed;
}
function updateQuickPreview(){
  if(accountModal?.kind!=='quick-entry'||!accountModal.draft)return;
  const mode=document.querySelector('input[name="quick-rental-mode"]:checked')?.value||accountModal.draft.rentalMode;
  const draft=quickEntryFromForm(accountModal.draft);
  const manualBalance=mode==='balance-manual';
  const balance=mode==='balance-items';
  const balancePanels=balance||manualBalance;
  const activePanel=document.querySelector(`[data-quick-mode-panel="${mode}"]`);
  const cash=mode==='cash-items';
  const feeInput=balancePanels?activePanel?.querySelector('#quick-balance-actual-fee')||$('#quick-balance-actual-fee'):$('#quick-actual-fee');
  const hasFee=!!feeInput&&String(feeInput.value).trim()!=='';
  if((mode==='asset'||mode==='cash-items')&&hasFee)accountModal.quickOverride=true;
  const override=balancePanels?draft.actualRentalFee!=null:accountModal.quickOverride===true;
  document.querySelectorAll('[data-quick-mode-panel]').forEach(panel=>{panel.hidden=panel.dataset.quickModePanel!==mode;});
  const segmentWrap=document.querySelector('[data-quick-segment-wrap]');
  if(segmentWrap)segmentWrap.hidden=mode==='none';
  const cashBreakdown=QingchangQuickLedger.entryCashBreakdown(draft);
  const waitingBalance=draft.segments.some(segment=>QingchangQuickPage.endCashUnread(segment));
  const cashFeeNeeded=cash&&QingchangQuickPage.cashNeedsManualFee(cashBreakdown);
  const cashDataReady=cashBreakdown.dataComplete;
  const cashTotalsReady=cashBreakdown.parts.length>0&&cashBreakdown.parts.every(part=>part.totalDelta!=null);
  const cashCashReady=cashBreakdown.parts.length>0&&cashBreakdown.parts.every(part=>part.cashDelta!=null);
  const cashItemReady=cashBreakdown.parts.length>0&&cashBreakdown.parts.every(part=>part.itemDelta!=null);
  const cashFeeReady=cashBreakdown.complete&&draft.segments.every(segment=>QingchangQuickLedger.segmentProblems(segment,draft.rentalMode).length===0);
  const balanceBreakdown=QingchangQuickLedger.entryBalanceBreakdown(draft);
  const feeRow=document.querySelector('[data-quick-fee-row]');
  if(feeRow){feeRow.hidden=!(mode==='manual'||((mode==='asset'||mode==='cash-items')&&accountModal.quickOverride===true)||cashFeeNeeded);feeRow.classList.toggle('is-required',cashFeeNeeded&&accountModal.quickOverride!==true);}
  const feeHelpNode=balancePanels?activePanel?.querySelector('#quick-balance-fee-help, #quick-manual-fee-help'):$('#quick-fee-help');
  if(feeHelpNode)feeHelpNode.textContent=balancePanels?QingchangQuickPage.feeHelpText(mode,override):QingchangQuickPage.feeHelpText(mode,accountModal.quickOverride===true,cashFeeNeeded&&accountModal.quickOverride!==true?cashBreakdown.estimateBlockedReason:'');
  const cashWarning=$('#quick-cash-warning');
  if(cashWarning)cashWarning.hidden=!(cashFeeNeeded&&accountModal.quickOverride!==true)||!cashBreakdown.estimateBlockedReason;
  const overrideBtn=document.querySelector('[data-act="quick-toggle-override"]');
  const estimateLabel='截图估算';
  if(overrideBtn){overrideBtn.textContent=accountModal.quickOverride===true?`恢复按${estimateLabel}`:'按实际支付修改';const note=overrideBtn.nextElementSibling;if(note&&note.tagName==='SMALL')note.textContent=accountModal.quickOverride===true?'当前使用实际支付金额':`当前使用${estimateLabel}`;}
  document.querySelectorAll('[data-quick-cash-editor],[data-quick-cash-breakdown],[data-quick-cash-only]').forEach(node=>{node.hidden=!(cash||balance);});
  document.querySelectorAll('[data-quick-balance-changes]').forEach(node=>{node.hidden=!balance;});
  const segmentDetails=document.querySelector('.quick-segment-details');
  if(segmentDetails&&cash)segmentDetails.open=true;
  for(const card of document.querySelectorAll('[data-quick-segment]')){
    const segment=draft.segments.find(item=>item.id===card.dataset.quickSegment);
    if(!segment)continue;
    const breakdown=card.querySelector('[data-quick-cash-breakdown]');
    if(breakdown&&cash)breakdown.innerHTML=QingchangQuickPage.cashBreakdownMarkup(segment);
    const balanceChanges=card.querySelector('[data-quick-balance-changes]');
    if(balanceChanges&&balance)balanceChanges.innerHTML=QingchangQuickPage.balanceChangesMarkup(segment);
    const problems=QingchangQuickPage.displaySegmentIssues(segment,draft);
    const segmentIssues=card.querySelector('[data-quick-segment-issues]');
    if(segmentIssues){segmentIssues.hidden=!problems.length;segmentIssues.innerHTML=problems.map(issue=>`<li>${esc(QingchangQuickPage.friendlyIssue(issue))}</li>`).join('');}
    for(const input of card.querySelectorAll('[data-quick-input]')){
      const shot=QingchangQuickLedger.shotOf(segment,input.dataset.quickInput);
      const parsed=paintQuickAmountHelp(input);
      const [tone,label]=quickSourceLabel(parsed?.value??null,shot?.ocr);
      const badge=input.closest('.quick-shot-editor')?.querySelector('.quick-badges .quick-badge');
      if(badge){badge.className=`quick-badge ${tone}`;badge.textContent=label;}
      const hint=input.closest('.quick-shot-editor')?.querySelector('.quick-shot-hint');
      if(hint)hint.hidden=!QingchangQuickPage.endCashUnread(segment);
    }
    for(const button of card.querySelectorAll('[data-act="quick-confirm-cash"]')){
      const state=QingchangQuickPage.cashConfirmState(segment,button.dataset.kind);
      if(!state)continue;
      button.textContent=state.action;
      button.disabled=state.value==null||!state.needs;
      button.classList.toggle('is-confirmed',state.value!=null&&!state.needs);
      const badge=card.querySelector(`[data-quick-cash-state="${button.dataset.kind}"]`);
      if(badge){badge.textContent=state.label;badge.className=`quick-badge ${state.value==null?'muted':state.needs?'warn':'ok'}`;}
    }
  }
  if(balancePanels){
    const list=activePanel?.querySelector(balance?'[data-quick-balance-list]':'[data-quick-manual-list]');
    if(list)list.hidden=manualBalance?false:override;
    const overrideLine=activePanel?.querySelector('[data-quick-balance-override]');
    if(overrideLine){overrideLine.hidden=!override;const value=overrideLine.querySelector('b');if(value)value.textContent=override?quickMoney(draft.actualRentalFee):'';}
    const summary=activePanel?.querySelector(balance?'[data-quick-balance-summary]':'[data-quick-manual-auto]');
    if(summary)summary.hidden=manualBalance?false:override;
    const totalNode=activePanel?.querySelector('#quick-balance-total, #quick-manual-total');
    if(totalNode){
      const firstManualIssue=(draft.segments||[]).flatMap(segment=>QingchangQuickLedger.segmentProblems(segment,'balance-manual')).map(issue=>QingchangQuickPage.friendlyIssue(issue))[0]||'';
      totalNode.textContent=balanceBreakdown.complete?quickMoney(balanceBreakdown.totalFee):waitingBalance?QingchangQuickPage.CALC_AFTER_BALANCE:firstManualIssue||'还没算好';
    }
    const assetWarning=$('#quick-balance-asset-warning');
    if(assetWarning)assetWarning.hidden=override||!balanceBreakdown.itemIncreaseMessage;
    for(const card of document.querySelectorAll('[data-quick-balance-segment]')){
      const segment=draft.segments.find(item=>item.id===card.dataset.quickBalanceSegment);
      if(!segment)continue;
      const breakdown=QingchangQuickLedger.balanceBreakdown(segment);
      const values={cash:breakdown.cashFee,suit:breakdown.suitFee,ammo:breakdown.ammoFee};
      for(const [key,value] of Object.entries(values)){
        const node=card.querySelector(`[data-quick-item-money="${key}"]`);
        if(node)node.textContent=value==null?(key==='cash'&&QingchangQuickPage.endCashUnread(segment)?QingchangQuickPage.CALC_AFTER_BALANCE:'还没算好'):quickMoney(value);
      }
      for(const prefix of ['suit','ammo']){
        const treatment=card.querySelector(`[data-quick-item-treatment="${prefix}"]`)?.value||'';
        const manual=card.querySelector(`[data-quick-item-manual="${prefix}"]`);
        if(manual)manual.hidden=treatment!=='manual';
        const note=card.querySelector(`[data-quick-item-row="${prefix}"] .quick-balance-note, [data-quick-item-row="${prefix}"] .quick-balance-need`);
        if(!note)continue;
        const part=breakdown[prefix];
        if(part.issues.length){note.className='quick-balance-need';note.textContent=part.issues[0];}
        else if(part.assetOnly){note.className='quick-balance-note';note.textContent=`只计入总资产消耗，不从哈夫币现金扣；按 ${part.qty ?? 0} ${part.unit} × ${part.priceCny==null?'单价':QingchangQuickPage.unitMoney(part.priceCny)} 自动计费。`;}
        else if(part.included){note.className='quick-balance-note';note.textContent='已从哈夫币余额扣过，不再另算。';}
        else if(part.manual){note.className='quick-balance-note';note.textContent='按这里填写的实际另收费用计算。';}
        else {note.className='quick-balance-note';note.textContent=`按 ${part.qty ?? 0} ${part.unit} × ${part.priceCny==null?'单价':QingchangQuickPage.unitMoney(part.priceCny)} 计算。`;}
      }
      const cashNote=card.querySelector('[data-quick-item-row="cash"] .quick-balance-note, [data-quick-item-row="cash"] .quick-balance-need');
      if(cashNote){
        const delta=breakdown.cashDelta;
        const manual=segment.cashBillableCoins;
        if(delta==null){cashNote.className='quick-balance-need';cashNote.textContent=QingchangQuickPage.endCashUnread(segment)?QingchangQuickPage.CALC_AFTER_BALANCE:'先补开始和结束哈夫币截图；也可以直接填写实际租号费。';}
        else if(!(breakdown.ratio>0)){cashNote.className='quick-balance-need';cashNote.textContent='请填写每元兑换比例（万/元），才能计算哈夫币费用。';}
        else if(delta<0&&manual==null){cashNote.className='quick-balance-note';cashNote.textContent='哈夫币比开始时多，自动按 0 计；如实际有现金消耗，可填写应计费哈夫币。';}
        else if(manual!=null){cashNote.className='quick-balance-note';cashNote.textContent=delta<0?`已按手动填写的 ${QingchangQuickPage.formatCoins(manual)} 计费；截图余额比开始时多，原值保留用于核对。`:`已按手动填写的 ${QingchangQuickPage.formatCoins(manual)} 计费；截图余额净减少 ${QingchangQuickPage.formatCoins(delta)} 保留用于核对。`;}
        else {cashNote.className='quick-balance-note';cashNote.textContent=`截图余额净减少 ${QingchangQuickPage.formatCoins(delta)}；默认按这个数计费，可手动修正。`;}
      }
      if(manualBalance){
        for(const input of card.querySelectorAll('[data-quick-amount-input]'))paintQuickAmountHelp(input);
        for(const prefix of ['suit','ammo']){
          const part=breakdown[prefix];
          const details=card.querySelector(`[data-quick-pricing-details="${prefix}"]`);
          if(details&&part.issues.some(issue=>! /消耗/.test(issue)))details.open=true;
        }
        const segmentIssues=QingchangQuickLedger.segmentProblems(segment,'balance-manual');
        const issueList=card.querySelector('[data-quick-manual-segment-issues]');
        if(issueList){issueList.hidden=!segmentIssues.length;issueList.innerHTML=segmentIssues.map(issue=>`<li>${esc(QingchangQuickPage.friendlyIssue(issue))}</li>`).join('');}
        const warnings=QingchangQuickLedger.balanceManualWarnings(segment);
        const warningBox=card.querySelector('[data-quick-manual-warnings]');
        if(warningBox){warningBox.hidden=!warnings.length;warningBox.innerHTML=warnings.map(warning=>`<p>${esc(warning)}</p>`).join('');}
      }
    }
    if(manualBalance){
      const calc=activePanel?.querySelector('[data-quick-calculation]');
      if(calc)calc.textContent=QingchangQuickPage.manualCalculationText(balanceBreakdown);
      const topWarnings=activePanel?.querySelector('[data-quick-manual-auto] [data-quick-manual-warnings]');
      if(topWarnings){topWarnings.hidden=!(balanceBreakdown.warnings||[]).length;topWarnings.innerHTML=(balanceBreakdown.warnings||[]).map(warning=>`<p>${esc(warning)}</p>`).join('');}
      const feeBox=activePanel?.querySelector('[data-quick-balance-fee-row]');
      if(feeBox&&override)feeBox.open=true;
    }
  }
  const assetManualPanel=mode==='asset'?activePanel?.querySelector('.quick-asset-manual-panel'):null;
  if(assetManualPanel){
    for(const input of assetManualPanel.querySelectorAll('[data-quick-amount-input]'))paintQuickAmountHelp(input);
    const assetCalc=QingchangQuickPage.assetManualCalculation(draft);
    const totalNode=assetManualPanel.querySelector('#quick-manual-total');
    if(totalNode)totalNode.textContent=assetCalc.statusText;
    const calc=assetManualPanel.querySelector('[data-quick-calculation]');
    if(calc)calc.textContent=assetCalc.text;
  }
  const footer=QingchangQuickPage.footerState(state,draft);
  const net=footer.net;
  const commissionNode=$('#quick-commission-preview');
  const takeHomeNode=$('#quick-take-home-preview');
  const previewText=QingchangQuickPage.quickCommissionText(draft.income,draft.commissionRate,draft.splitCount);
  if(commissionNode){
    commissionNode.textContent=previewText;
    commissionNode.classList.toggle('is-error',draft.commissionRate==null);
  }
  if(takeHomeNode){
    takeHomeNode.classList.toggle('is-open',Boolean(previewText));
    takeHomeNode.setAttribute('aria-hidden',String(!previewText));
  }
  const estimate=QingchangQuickLedger.entryEstimate(draft);
  const issues=QingchangQuickPage.assetIssues(draft);
  const commissionInvalid=draft.commissionRate==null;
  const primaryAction=QingchangQuickLedger.primaryActionForEntry(draft,state);
  const saveDraft=primaryAction==='save-draft'&&accountModal.draft.status!=='confirmed';
  const netNode=$('#quick-net-preview'),estimateNode=$('#quick-estimate-preview'),feeNode=$('#quick-fee-status'),hintNode=$('#quick-foot-hint');
  if(netNode){setAnimatedText(netNode,commissionInvalid?'请核对抽成':net==null?(waitingBalance?QingchangQuickPage.CALC_AFTER_BALANCE:'还没算好'):quickMoney(net));netNode.classList.toggle('is-negative',!commissionInvalid&&net!=null&&net<0);}
  if(estimateNode)estimateNode.textContent=estimate==null?(waitingBalance?QingchangQuickPage.CALC_AFTER_BALANCE:'还没算好'):quickMoney(estimate);
  if(feeNode)feeNode.textContent=QingchangQuickPage.feeStatus(draft);
  const issueMarkup=draft.actualRentalFee!=null?'<span class="quick-issue is-clear">已按实际租号费确认，分项估算和截图明细仅留档。</span>':issues.length?issues.map(issue=>`<span class="quick-issue">${esc(QingchangQuickPage.friendlyIssue(issue))}</span>`).join(''):waitingBalance&&(cash||balance)?`<span class="quick-issue">${QingchangQuickPage.CALC_AFTER_BALANCE}</span>`:'<span class="quick-issue is-clear">数据完整，可以确认。</span>';
  for(const node of [$('#quick-asset-issues'),$('#quick-cash-issues')])if(node)node.innerHTML=issueMarkup;
  const submit=document.querySelector('.quick-entry-foot [data-act="modal-submit"]');
  if(submit){
    submit.textContent=saveDraft?'先存着，去打单':accountModal.draft.status==='confirmed'?'保存修改':'确认入账';
    submit.dataset.quickPrimaryAction=saveDraft?'save-draft':'confirm';
    submit.disabled=footer.disabled;
    submit.title=saveDraft?'先保存开始余额，打完再回来填结束余额':footer.disabled?footer.hint:'';
  }
  const cashTotal=$('#quick-cash-total'),cashCash=$('#quick-cash-cash'),cashItem=$('#quick-cash-item'),cashFee=$('#quick-cash-fee');
  const cashLabels=QingchangQuickPage.cashDeltaLabels(cashBreakdown);
  const cashLabelNodes={total:$('#quick-cash-total-label'),cash:$('#quick-cash-cash-label'),item:$('#quick-cash-item-label')};
  if(cashLabelNodes.total)cashLabelNodes.total.textContent=cashLabels.total;
  if(cashLabelNodes.cash)cashLabelNodes.cash.textContent=cashLabels.cash;
  if(cashLabelNodes.item)cashLabelNodes.item.textContent=cashLabels.item;
  if(cashTotal)cashTotal.textContent=cashTotalsReady?QingchangQuickPage.formatCoins(Math.abs(cashBreakdown.totalCoins)):'还没填';
  if(cashCash)cashCash.textContent=cashCashReady?QingchangQuickPage.formatCoins(Math.abs(cashBreakdown.cashCoins)):waitingBalance?QingchangQuickPage.CALC_AFTER_BALANCE:'还没填';
  if(cashItem)cashItem.textContent=cashItemReady?QingchangQuickPage.formatCoins(Math.abs(cashBreakdown.itemCoins)):waitingBalance?QingchangQuickPage.CALC_AFTER_BALANCE:'还没填';
  if(cashFee)cashFee.textContent=draft.actualRentalFee!=null?'按实际支付':cashFeeReady?quickMoney(cashBreakdown.totalFee):waitingBalance?QingchangQuickPage.CALC_AFTER_BALANCE:cashDataReady?'需要补费用':'还没填';
  if(hintNode)hintNode.textContent=footer.hint;
}
function quickErrorMessage(error){
  return String(error?.message||error||'操作未完成').replace(/Error invoking remote method '[^']+': (?:Error: )?/,'');
}
function quickShortcutLabel(value){
  return window.QingchangShortcutModel.formatKey(value);
}
function shortcutBadgeMarkup(value,options){
  return window.QingchangShortcutModel.badgeMarkup(value,options);
}
function shortcutActionLabel(action){
  return window.QingchangShortcutModel.actionMeta(action).label;
}
function shortcutPageRender(){
  if(page==='settings'||page==='recording')render();
}
async function cancelShortcutBinding({renderNow=true}={}){
  const active=!!shortcutBinder;
  shortcutBinder=null;
  if(active){
    try{await api.cancelShortcutCapture?.();}catch{}
  }
  if(renderNow)shortcutPageRender();
}
async function startShortcutBinding(action){
  const meta=window.QingchangShortcutModel.actionMeta(action);
  if(!window.QingchangShortcutModel.ACTION_MAP[action])return toast('这项快捷键不存在，请重新打开设置',true);
  if(shortcutBinder?.phase==='capturing')await cancelShortcutBinding({renderNow:false});
  if(['quickStart','quickCashStart','quickEnd','quickCashEnd'].includes(action)&&!await ensureScreenshotNotice()){
   toast('截图说明尚未确认，快捷键没有开始设置',true);
   return;
  }
  const currentScope=state.settings.shortcutScopes?.[action]==='game'?'game':'global';
  shortcutBinder={action,label:meta.label,phase:'capturing',key:'',display:'',dangerous:false,gameOnly:currentScope==='game',conflict:null,compatibility:null,error:''};
  shortcutPointerGuardUntil=0;
  shortcutPageRender();
  let result;
  try{result=await api.captureShortcut(action);}
  catch(error){result={ok:false,error:quickErrorMessage(error)};}
  if(!shortcutBinder||shortcutBinder.action!==action||shortcutBinder.phase!=='capturing')return;
  if(!result?.ok){
    if(result?.canceled){
      try{await api.cancelShortcutCapture?.();}catch{}
      shortcutBinder=null;shortcutPageRender();return;
    }
    shortcutBinder={...shortcutBinder,phase:'ready',error:result?.error||'没有识别到这次按键，请再按一下'};
    shortcutPageRender();return;
  }
  shortcutBinder={
    ...shortcutBinder,
    phase:'ready',
    key:result.key,
    display:result.label,
    dangerous:result.dangerous===true,
    compatibility:result.compatibility||window.QingchangShortcutModel.shortcutCompatibility(result.key),
    gameOnly:currentScope==='game'||result.suggestedGameOnly===true,
    conflict:null,
    error:''
  };
  if(window.QingchangShortcutModel.isMouse(result.key))shortcutPointerGuardUntil=Date.now()+900;
  shortcutPageRender();
}
function applyShortcutBindingResult(result){
  if(!result?.ok)return false;
  state.settings.shortcuts={...result.shortcuts};
  state.settings.shortcutScopes={...result.scopes};
  shortcutState=result.status||shortcutState;
 QingchangSettingsPage.invalidate?.('shortcuts');
  return true;
}
async function saveShortcutBinding(replaceConflict=false){
  if(!shortcutBinder||!shortcutBinder.key)return;
  const current={...shortcutBinder};
  if(current.compatibility?.level==='blocked'){
    toast(current.compatibility.reason||'这个键会关闭或切走游戏，请换一个',true);
    return;
  }
  shortcutBinder={...current,phase:'saving',error:''};
  shortcutPageRender();
  try{
    const result=await api.bindShortcut({
      action:current.action,key:current.key,
      scope:current.gameOnly?'game':'global',
      replaceConflict
    });
    if(!result?.ok){
      shortcutBinder={...current,phase:'ready',conflict:result?.conflict||current.conflict,error:result?.code==='conflict'?'':result?.message||'快捷键没有保存'};
      shortcutPageRender();
      if(result?.code==='conflict'&&result.conflict)toast(`${quickShortcutLabel(current.key)} 已用于「${result.conflict.label}」，请确认换绑`,true);
      else toast(result?.message||'快捷键没有保存',true);
      return;
    }
    applyShortcutBindingResult(result);
    shortcutBinder=null;
    await api.recordingStatus?.().then(value=>applyRecordingStatus(value)).catch(()=>{});
    shortcutPageRender();
    toast(`「${shortcutActionLabel(current.action)}」已绑定 ${quickShortcutLabel(current.key)}`);
  }catch(error){
    shortcutBinder={...current,phase:'ready',error:quickErrorMessage(error)};
    shortcutPageRender();
    toast(`快捷键没有保存：${quickErrorMessage(error)}`,true);
  }
}
async function unbindShortcutAction(action=null){
  const target=action||shortcutBinder?.action;
  if(!target)return;
  try{
    const result=await api.unbindShortcut(target);
    if(!result?.ok)throw Error(result?.message||'没有解绑');
    applyShortcutBindingResult(result);
    if(shortcutBinder?.action===target)shortcutBinder=null;
    await api.recordingStatus?.().then(value=>applyRecordingStatus(value)).catch(()=>{});
    shortcutPageRender();
    toast(`「${shortcutActionLabel(target)}」已解绑`);
  }catch(error){toast(`快捷键未解绑：${quickErrorMessage(error)}`,true);}
}
async function changeShortcutScope(action,gameOnly){
  const key=state.settings.shortcuts?.[action]||'';
  if(!key)return;
  try{
    const result=await api.bindShortcut({action,key,scope:gameOnly?'game':'global',replaceConflict:false});
    if(!result?.ok)throw Error(result?.message||'作用范围未保存');
    applyShortcutBindingResult(result);
    shortcutPageRender();
    toast(gameOnly?`「${shortcutActionLabel(action)}」只在游戏前台生效`:`「${shortcutActionLabel(action)}」可在任意窗口触发`);
  }catch(error){toast(`作用范围未保存：${quickErrorMessage(error)}`,true);shortcutPageRender();}
}
function quickNotify(title,message,{tone='ok',kind='',beep=true,manualEntryId='',manualSegmentId='',manualKind=''}={}){
  QingchangQuickPage.setCaptureFeedback({status:tone,kind,message,manualEntryId,manualSegmentId,manualKind});
  try{if(page==='escort-home'&&!accountModal)render();}catch(_){}
  if(api.quickFeedback){
    api.quickFeedback({title:`轻场 · ${title}`,body:message,beep:beep&&state.settings.quick?.shortcutSound!==false}).catch(()=>{});
  }
}
function requireScreenshotShortcutNotice(title,kind,requestId){
  if(window.QingchangShortcutModel.screenshotNoticeAcknowledged(privacyNotices))return true;
  quickTrace(requestId,'guard-blocked',{kind,source:'hotkey',reason:'screenshot-notice'});
  quickNotify(title,'请先回轻场确认一次截图说明',{tone:'warn',kind,beep:true});
  return false;
}
let quickCaptureBusy=false;
let quickCaptureKind='';
let quickRetake=null;
function newQuickRequestId(){return `q-${Date.now()}-${(crypto.randomUUID?.()||Math.random().toString(16).slice(2)).slice(0,8)}`;}
function quickTrace(requestId,stage,data={}){
  if(!requestId||!api.quickTrace)return;
  api.quickTrace({requestId,stage,at:new Date().toISOString(),source:data.source||'renderer',page,role:state?.role||'',...data}).catch(()=>{});
}
const QUICK_SHOT_ACTIONS={startAsset:'quickStart',startCash:'quickCashStart',endAsset:'quickEnd',endCash:'quickCashEnd'};
const QUICK_SHOT_LABELS={startAsset:'开始总资产',startCash:'开始哈夫币',endAsset:'结束总资产',endCash:'结束哈夫币'};
function quickShotActionLabel(kind){return quickShortcutLabel(state.settings.shortcuts?.[QUICK_SHOT_ACTIONS[kind]])||'';}
function quickRetakeExists(retake){return !!(retake&&state.quickEntries.some(entry=>entry.id===retake.entryId&&entry.segments.some(segment=>segment.id===retake.segmentId)));}
function cancelQuickRetake(quiet=false){
  if(!quickRetake)return;
  quickRetake=null;
  if(accountModal?.kind==='quick-entry')refreshQuickEntryModal();
  else render();
  if(!quiet)toast('已取消重拍');
}
async function openQuickRetake(target){
  const entryId=target.dataset.entry||'',segmentId=target.dataset.segment||'',kind=target.dataset.kind||'';
  const entry=state.quickEntries.find(item=>item.id===entryId);
  const segment=entry?.segments.find(item=>item.id===segmentId);
  if(!entry||!segment||!QUICK_SHOT_ACTIONS[kind])return toast('截图目标已变化，请重新打开记录',true);
  const fromModal=accountModal?.kind==='quick-entry'&&accountModal.draft?.id===entry.id;
  if(entry.status==='confirmed'&&!fromModal)return toast('已确认记录不能直接重拍；请先打开这笔记录进入修改。',true);
  if(fromModal&&entry.status==='confirmed'&&!(await window.QingchangDialogs.confirm({
   title:'进入更正并重拍？',
   message:'这笔记录已经确认。重拍图片会改变自动算出的金额，点“保存修改”后才会生效。',
   confirmLabel:'进入更正',
   cancelLabel:'取消'
  })))return;
  const action=QUICK_SHOT_ACTIONS[kind];
  quickRetake={entryId,segmentId,kind,action,label:QUICK_SHOT_LABELS[kind],shortcut:state.settings.shortcuts?.[action]||'',fromModal};
  QingchangQuickPage.setCaptureFeedback(null);
  if(fromModal)refreshQuickEntryModal();
  else render();
  toast(`已进入重拍：${QUICK_SHOT_LABELS[kind]}，请按 ${quickShotActionLabel(kind)}，或点“取消重拍”`);
}
function syncQuickModalShotInputs(){
  if(accountModal?.kind!=='quick-entry'||!accountModal.draft)return;
  for(const card of document.querySelectorAll('[data-quick-segment]')){
    const segment=accountModal.draft.segments.find(item=>item.id===card.dataset.quickSegment);
    if(!segment)continue;
    for(const input of card.querySelectorAll('[data-quick-input]')){
      const shot=QingchangQuickLedger.shotOf(segment,input.dataset.quickInput);
      input.value=shot?.value==null?'':String(shot.value);
    }
  }
}
function refreshQuickEntryModal(){
  if(accountModal?.kind!=='quick-entry'||!accountModal.draft)return;
  accountModal.version=(accountModal.version||0)+1;
  accountModal.body=(quickRetake?QingchangQuickPage.retakeBanner(quickRetake):'')+QingchangQuickPage.entryModal(state,accountModal.draft,quickEntryModalOptions());
  render();
  syncQuickModalShotInputs();
  updateQuickPreview();
}
function quickShotSummary(kind,capture){
  const ocr=capture?.ocr||{};
  const label=QUICK_SHOT_LABELS[kind];
  if(!ocr.ok)return `${label}图片已保存；${ocr.reason||'这张图没读准'}。请看截图，把正确的数字填进去。`;
  let message=`${label}图片已保存：${ocr.valueText||ocr.value}`;
  if(ocr.precision)message+=`；${ocr.precision}`;
  if(ocr.excluded?.valueText)message+=`；右侧 ${ocr.excluded.valueText} 已按三角券排除`;
  if(kind==='startCash'||kind==='endCash')message+=ocr.icon==='silver'?'；银色硬币图标已核对':'；图标颜色未确认，请核对原图';
  return `${message}。请确认后再记账`;
}
async function performQuickRetake(requestId=newQuickRequestId()){
  const retake=quickRetake;
  if(!retake)return;
  quickTrace(requestId,'page-received',{action:retake.action,kind:retake.kind,source:'hotkey',busy:quickCaptureBusy,modal:accountModal?.kind||'',retake:retake.kind,registered:shortcutState?.[retake.action]?.ok===true});
  if(quickCaptureBusy||commitBusy||modalSaving){
    quickTrace(requestId,'guard-blocked',{kind:retake.kind,source:'hotkey',reason:'busy'});
    quickNotify(`重拍${retake.label}`,`正在处理上一条截图，已保留重拍状态，请稍后再按 ${quickShotActionLabel(retake.kind)}`,{tone:'warn',kind:retake.kind,beep:false});
    return;
  }
  if(!quickRetakeExists(retake)){cancelQuickRetake(true);return toast('重拍目标已变化，已取消重拍',true);}
  if(!requireScreenshotShortcutNotice(`重拍${retake.label}`,retake.kind,requestId))return;
  quickCaptureBusy=true;
  quickCaptureKind=retake.kind;
  quickTrace(requestId,'capture-start',{kind:retake.kind,source:'hotkey',target:{entryId:retake.entryId,segmentId:retake.segmentId}});
  QingchangQuickPage.setCaptureFeedback({status:'busy',kind:retake.kind,message:`正在后台重拍${retake.label}并读取…`});
  render();
  try{
    if(!await ensureScreenshotNotice())throw Error('截图说明尚未确认，未保存新图');
    const capture=retake.kind==='startCash'||retake.kind==='endCash'
      ? await api.captureQuickCash(requestId)
      : await api.captureQuickAsset(requestId);
    quickTrace(requestId,'capture-result',{kind:retake.kind,source:'hotkey',hasImage:!!capture?.dataUrl,width:capture?.width||0,height:capture?.height||0,ocrOk:capture?.ocr?.ok===true,ocrRegion:capture?.ocr?.region||''});
    if(!capture?.dataUrl)throw Error('没有得到游戏截图，请确认游戏窗口已打开');
    if(retake.kind==='startCash'||retake.kind==='endCash')capture.ocr=await verifyHaufcoinIcon(capture.dataUrl,capture.ocr);
    const storedCapture=await quickStoredCapture(capture,retake.kind);
    const now=safeNow();
    const fromModal=retake.fromModal&&accountModal?.kind==='quick-entry'&&accountModal.draft?.id===retake.entryId;
    if(fromModal){
      const updated=QingchangQuickLedger.replaceShotOnEntry(accountModal.draft,retake.segmentId,retake.kind,{...storedCapture,source:'hotkey',at:now},{now,allowConfirmed:true,replace:true});
      accountModal.draft=updated;
      accountModal.quickDirty=true;
      quickRetake=null;
      refreshQuickEntryModal();
      quickTrace(requestId,'draft-updated',{kind:retake.kind,source:'hotkey',entryId:retake.entryId,segmentId:retake.segmentId});
      const manual=!capture.ocr?.ok?{manualEntryId:retake.entryId,manualSegmentId:retake.segmentId,manualKind:retake.kind}:{};
      quickNotify(`重拍${retake.label}`,`${quickShotSummary(retake.kind,capture)} 已放入当前编辑，点“${accountModal.draft.status==='confirmed'?'保存修改':'确认记账'}”后生效。`,{tone:'warn',kind:retake.kind,beep:true,...manual});
      toast('新图已保存到当前编辑；保存这笔记录后生效');
    }else{
      const result=QingchangQuickLedger.attachShot(state,{entryId:retake.entryId,segmentId:retake.segmentId,kind:retake.kind,capture:{...storedCapture,source:'hotkey',at:now},source:'hotkey'},{replace:true,now});
      await commitState(result.state);
      if(result.entry.status==='confirmed')trackTelemetry('quick_ledger_save');
      quickRetake=null;
      render();
      quickTrace(requestId,'ledger-saved',{kind:retake.kind,source:'hotkey',entryId:result.entry.id,segmentId:result.segment.id});
      const manual=!capture.ocr?.ok?{manualEntryId:result.entry.id,manualSegmentId:result.segment.id,manualKind:retake.kind}:{};
      quickNotify(`重拍${retake.label}`,quickShotSummary(retake.kind,capture),{tone:'warn',kind:retake.kind,beep:true,...manual});
    }
  }catch(error){
    quickCaptureKind='';
    const message=quickErrorMessage(error);
    const feedback=quickStorageErrorFeedback(error,retake.kind);
    const notifyMessage=feedback.action?'这个位置存不了文件。打开轻场后点“选择文件夹”。':message;
    QingchangQuickPage.setCaptureFeedback(feedback);
    quickTrace(requestId,'error',{kind:retake.kind,source:'hotkey',message});
    if(accountModal?.kind==='quick-entry'){
      updateQuickPreview();
      toast(`重拍失败：${feedback.message} 旧图已保留，可重试或取消重拍。`,true);
    }
    quickNotify(`重拍${retake.label}`,`${retake.label}重拍未保存：${notifyMessage}。旧图已保留，可重试或取消重拍。`,{tone:'error',kind:retake.kind,beep:true});
  }finally{quickCaptureBusy=false;quickCaptureKind='';}
}
async function quickDeleteShot(target){
  const entryId=target.dataset.entry||'',segmentId=target.dataset.segment||'',kind=target.dataset.kind||'';
  const label=QUICK_SHOT_LABELS[kind]||'图片';
  if(!QUICK_SHOT_ACTIONS[kind])return toast('未知截图类型',true);
  if(accountModal?.kind==='quick-entry'&&accountModal.draft?.id===entryId){
    const confirmed=accountModal.draft.status==='confirmed';
    if(!await window.QingchangDialogs.confirm({
     title:`删除“${label}”这张图片？`,
     message:confirmed
      ?'这笔记录已经确认。删除图片会改变金额，点“保存修改”后才会生效。'
      :'其他图片会保留。删除后，这笔会重新显示还缺哪项，点“保存修改”后金额才会更新。',
     points:confirmed?['其他图片会保留。','这笔会进入更正；未点“保存修改”前，原账目不变。']:[],
     confirmLabel:confirmed?'进入更正并删除':'删除图片',
     cancelLabel:'保留图片',
     danger:true
    }))return;
    try{
      const updated=QingchangQuickLedger.deleteShotFromEntry(accountModal.draft,segmentId,kind,{now:safeNow(),allowConfirmed:true});
      accountModal.draft=updated;accountModal.quickDirty=true;
      if(quickRetake?.entryId===entryId&&quickRetake?.segmentId===segmentId&&quickRetake?.kind===kind)quickRetake=null;
      refreshQuickEntryModal();
      toast('已删除这张图片；点保存修改后更新金额');
    }catch(error){toast(error.message,true);}
    return;
  }
  const entry=state.quickEntries.find(item=>item.id===entryId);
  if(!entry)return toast('记录已变化，请重新打开',true);
  if(entry.status==='confirmed')return toast('已确认记录不能直接删图；请先打开这笔记录进入修改。',true);
  if(!await window.QingchangDialogs.confirm({
   title:`删除“${label}”这张图片？`,
   message:'其他图片会保留。删除后，这笔会重新显示还缺哪项；相关费用需要重新补全。',
   confirmLabel:'删除图片',
   cancelLabel:'保留图片',
   danger:true
  }))return;
  try{
    const result=QingchangQuickLedger.deleteShot(state,{entryId,segmentId,kind},{now:safeNow()});
    await commitState(result.state);
    if(quickRetake?.entryId===entryId&&quickRetake?.segmentId===segmentId&&quickRetake?.kind===kind)quickRetake=null;
    render();toast('已删除这张图片；相关费用需要重新补全');
  }catch(error){toast(error.message,true);}
}
async function quickDeleteSegment(target){
  const entryId=target.dataset.entry||'',segmentId=target.dataset.segment||'';
  const inModal=accountModal?.kind==='quick-entry'&&accountModal.draft?.id===entryId;
  const entry=inModal?accountModal.draft:state.quickEntries.find(item=>item.id===entryId);
  if(!entry)return toast('记录已变化，请重新打开',true);
  const segment=(entry.segments||[]).find(item=>item.id===segmentId);
  if(!segment)return toast('这个账号段已变化，请重新打开记录',true);
  if(entry.status==='confirmed'&&!inModal)return toast('已确认记录不能直接删除账号段；请先打开这笔记录进入修改。',true);
  const name=segment.accountLabel||'未命名账号';
  const remaining=(entry.segments||[]).length-1;
  const effect=entry.status==='confirmed'
    ? '这笔已确认。删除后会进入更正，保存修改后金额才变化。'
    : '这笔尚未确认。删除后会按剩余账号段重新计算费用。';
  if(!await window.QingchangDialogs.confirm({
   title:`删除“${name}”这个账号段？`,
   message:effect,
   points:[
    `只删除本次用号，其他 ${remaining} 个账号段保留。`,
    '其他图片和整笔记录不会删除。'
   ],
   confirmLabel:'删除账号段',
   cancelLabel:'取消',
   danger:true
  }))return;
  try{
    if(inModal){
      const updated=QingchangQuickLedger.deleteSegmentFromEntry(accountModal.draft,segmentId,{now:safeNow(),allowConfirmed:true});
      accountModal.draft=updated;
      accountModal.quickDirty=true;
      if(quickRetake?.entryId===entryId&&quickRetake?.segmentId===segmentId)quickRetake=null;
      refreshQuickEntryModal();
      toast(`已删除“${name}”账号段；点保存后按剩余账号段重算`);
    }else{
      const result=QingchangQuickLedger.deleteSegment(state,{entryId,segmentId},{now:safeNow()});
      await commitState(result.state);
      if(quickRetake?.entryId===entryId&&quickRetake?.segmentId===segmentId)quickRetake=null;
      render();
      toast(`已删除“${name}”账号段；已按剩余账号段重算`);
    }
  }catch(error){toast(quickErrorMessage(error),true);}
}
async function quickCapture(kind,options={}){
  const shortcut=options.shortcut===true;
  const requestId=options.requestId||newQuickRequestId();
  const source=options.source||(shortcut?'hotkey':'manual');
  const title=kind==='start'?'开始总资产':'结束总资产';
  quickTrace(requestId,'page-received',{action:kind==='start'?'quickStart':'quickEnd',kind,source,busy:quickCaptureBusy,modal:accountModal?.kind||'',retake:quickRetake?.kind||'',registered:shortcutState?.[kind==='start'?'quickStart':'quickEnd']?.ok===true});
  if(quickCaptureBusy||commitBusy||modalSaving){
    quickTrace(requestId,'guard-blocked',{kind,source,reason:'busy'});
    if(shortcut)quickNotify(title,'正在处理上一条截图，已忽略本次操作',{tone:'warn',kind,beep:false});
    return;
  }
  if(quickRetake&&!shortcut){
    quickTrace(requestId,'guard-blocked',{kind,source,reason:'retake-active',retake:quickRetake.kind});
    toast(`正在重拍${quickRetake.label}，请在游戏内按 ${quickShotActionLabel(quickRetake.kind)}，或先取消重拍`,true);return;
  }
  if(accountModal){
    quickTrace(requestId,'guard-blocked',{kind,source,reason:'modal-open',modal:accountModal.kind||''});
    if(shortcut)quickNotify(title,'轻场正在编辑记录，已忽略本次截图',{tone:'warn',kind,beep:true});
    else toast('请先关闭当前窗口，再按截图快捷键',true);
    return;
  }
  if(shortcut&&!requireScreenshotShortcutNotice(title,kind,requestId))return;
  quickCaptureBusy=true;
  try {
    if(!await ensureScreenshotNotice()){
      quickCaptureBusy=false;
      quickTrace(requestId,'guard-blocked',{kind,source,reason:'screenshot-notice'});
      if(shortcut)quickNotify(title,'截图说明尚未确认，未保存截图',{tone:'warn',kind,beep:true});
      return;
    }
  } catch (error) {
    quickCaptureBusy=false;
    quickTrace(requestId,'error',{kind,source,error:quickErrorMessage(error)});
    if(shortcut)quickNotify(title,`${title}未保存：${quickErrorMessage(error)}`,{tone:'error',kind,beep:true});
    else toast(error.message,true);
    return;
  }
  quickCaptureKind=kind==='start'?'startAsset':'endAsset';
  quickTrace(requestId,'capture-start',{kind,source,target:null});
  QingchangQuickPage.setCaptureFeedback({status:'busy',kind,message:kind==='start'?'正在后台保存开始截图并读取总资产…':'正在后台保存结束截图并读取总资产…'});
  render();
  try{
    const capture=await api.captureQuickAsset(requestId);
    quickTrace(requestId,'capture-result',{kind,source,hasImage:!!capture?.dataUrl,width:capture?.width||0,height:capture?.height||0,ocrOk:capture?.ocr?.ok===true,ocrRegion:capture?.ocr?.region||''});
    if(!capture?.dataUrl)throw Error('没有得到游戏截图，请确认游戏窗口已打开');
    const storedCapture=await quickStoredCapture(capture,kind==='start'?'startAsset':'endAsset');
    const result=kind==='start'?QingchangQuickLedger.startSegment(state,storedCapture,{now:safeNow(),source}):QingchangQuickLedger.finishSegment(state,storedCapture,{now:safeNow(),source});
    await commitState(result.state);
    if(result.entry.status==='confirmed')trackTelemetry('quick_ledger_save');
    quickTrace(requestId,'ledger-saved',{kind,source,entryId:result.entry.id,segmentId:result.segment.id});
    const value=capture.ocr?.ok?QingchangQuickPage.formatAsset(capture.ocr.value):'';
    let message='';
    let warn=false;
    if(kind==='start'){message=value?`开始截图已保存，读出的总资产是 ${value}，请对一眼原图`:'开始截图已保存，但总资产没读准。请看截图，把正确的数字填进去。';warn=!capture.ocr?.ok;if(result.entry.rentalMode==='cash-items')message+=' 还差开始哈夫币截图。';}
    else if(result.segment.reviewReason){message=`结束截图已保存：${result.segment.reviewReason}`;warn=true;}
    else message='结束截图已保存，请核对金额';
    quickCaptureKind='';
    quickTrace(requestId,'notify',{kind,source,tone:warn?'warn':'ok',message});
    const manual=!capture.ocr?.ok?{manualEntryId:result.entry.id,manualSegmentId:result.segment.id,manualKind:kind==='start'?'startAsset':'endAsset'}:{};
    if(shortcut)quickNotify(title,message,{tone:warn?'warn':'ok',kind,beep:true,...manual});
    else{
      QingchangQuickPage.setCaptureFeedback({status:warn?'warn':'ok',kind,message,...manual});
      render();
      toast(message,warn);
    }
  }catch(error){
    const message=quickErrorMessage(error);
    const feedback=quickStorageErrorFeedback(error,kind);
    const notifyMessage=feedback.action?'这个位置存不了文件。打开轻场后点“选择文件夹”。':message;
    quickCaptureKind='';
    quickTrace(requestId,'error',{kind,source,message});
    if(shortcut)quickNotify(title,`${title}未保存：${notifyMessage}`,{tone:'error',kind,beep:true});
    else{
      QingchangQuickPage.setCaptureFeedback(feedback);
      render();
      toast(feedback.message,true);
    }
  }
  finally{quickCaptureBusy=false;quickCaptureKind='';}
}
let quickImportBusy=false;
function imageSize(dataUrl){
  return new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve({width:image.naturalWidth,height:image.naturalHeight});image.onerror=()=>reject(Error('无法读取截图尺寸'));image.src=dataUrl;});
}
async function quickStoredCapture(capture,kind){
  if(!capture?.dataUrl)return capture;
  if(capture.storageDataUrl&&capture.thumbDataUrl)return capture;
  if(!api.prepareQuickShot)return capture;
  const stored=await api.prepareQuickShot({dataUrl:capture.dataUrl,kind});
  return {...capture,...stored};
}
async function quickCaptureCash(kind,target,options={}){
  const shortcut=options.shortcut===true;
  const requestId=options.requestId||newQuickRequestId();
  const source=options.source||(shortcut?'hotkey':'manual');
  const label=kind==='start'?'开始哈夫币':'结束哈夫币';
  quickTrace(requestId,'page-received',{action:kind==='start'?'quickCashStart':'quickCashEnd',kind:kind==='start'?'startCash':'endCash',source,busy:quickCaptureBusy,modal:accountModal?.kind||'',retake:quickRetake?.kind||'',registered:shortcutState?.[kind==='start'?'quickCashStart':'quickCashEnd']?.ok===true});
  if(quickCaptureBusy||quickImportBusy||commitBusy||modalSaving){
    quickTrace(requestId,'guard-blocked',{kind:`cash-${kind}`,source,reason:'busy'});
    if(shortcut)quickNotify(label,'正在处理上一条截图，已忽略本次操作',{tone:'warn',kind:`cash-${kind}`,beep:false});
    return;
  }
  if(quickRetake&&!shortcut){
    quickTrace(requestId,'guard-blocked',{kind:`cash-${kind}`,source,reason:'retake-active',retake:quickRetake.kind});
    toast(`正在重拍${quickRetake.label}，请在游戏内按 ${quickShotActionLabel(quickRetake.kind)}，或先取消重拍`,true);return;
  }
  if(accountModal){
    quickTrace(requestId,'guard-blocked',{kind:`cash-${kind}`,source,reason:'modal-open',modal:accountModal.kind||''});
    if(shortcut)quickNotify(label,'轻场正在编辑记录，已忽略本次截图',{tone:'warn',kind:`cash-${kind}`,beep:true});
    else toast('请先关闭当前窗口，再补哈夫币截图',true);
    return;
  }
  if(shortcut&&!requireScreenshotShortcutNotice(label,`cash-${kind}`,requestId))return;
  let resolvedTarget=target;
  if(shortcut){
    try{
      const resolved=QingchangQuickLedger.resolveCashTarget(state,kind==='start'?'startCash':'endCash');
      resolvedTarget={dataset:{entry:resolved.entry.id,segment:resolved.segment.id}};
    }catch(error){
      quickTrace(requestId,'guard-blocked',{kind:`cash-${kind}`,source,reason:quickErrorMessage(error)});
      quickNotify(label,`${label}未保存：${quickErrorMessage(error)}`,{tone:'error',kind:`cash-${kind}`,beep:true});
      return;
    }
  }
  quickCaptureBusy=true;
  try{
    if(!await ensureScreenshotNotice()){
      quickCaptureBusy=false;
      quickTrace(requestId,'guard-blocked',{kind:`cash-${kind}`,source,reason:'screenshot-notice'});
      if(shortcut)quickNotify(label,'截图说明尚未确认，未保存截图',{tone:'warn',kind:`cash-${kind}`,beep:true});
      return;
    }
  }catch(error){
    quickCaptureBusy=false;
    quickTrace(requestId,'error',{kind:`cash-${kind}`,source,message:quickErrorMessage(error)});
    if(shortcut)quickNotify(label,`${label}未保存：${quickErrorMessage(error)}`,{tone:'error',kind:`cash-${kind}`,beep:true});
    else toast(error.message,true);
    return;
  }
  quickCaptureKind=kind==='start'?'startCash':'endCash';
  quickTrace(requestId,'capture-start',{kind:`cash-${kind}`,source,target:resolvedTarget?.dataset?{entryId:resolvedTarget.dataset.entry||'',segmentId:resolvedTarget.dataset.segment||''}:null});
  QingchangQuickPage.setCaptureFeedback({status:'busy',kind:`cash-${kind}`,message:`正在后台保存${label}截图并读取…`});
  render();
  try{
    const capture=await api.captureQuickCash(requestId);
    quickTrace(requestId,'capture-result',{kind:`cash-${kind}`,source,hasImage:!!capture?.dataUrl,width:capture?.width||0,height:capture?.height||0,ocrOk:capture?.ocr?.ok===true,ocrRegion:capture?.ocr?.region||'',ocrReason:capture?.ocr?.reason||''});
    if(!capture?.dataUrl)throw Error('没有得到游戏截图，请确认游戏窗口已打开');
    capture.ocr=await verifyHaufcoinIcon(capture.dataUrl,capture.ocr);
    const storedCapture=await quickStoredCapture(capture,kind==='start'?'startCash':'endCash');
    const result=QingchangQuickLedger.attachShot(state,{
      entryId:resolvedTarget?.dataset?.entry||'',
      segmentId:resolvedTarget?.dataset?.segment||'',
      kind:kind==='start'?'startCash':'endCash',
      source,
      capture:storedCapture
    },{now:safeNow()});
    await commitState(result.state);
    if(result.entry.status==='confirmed')trackTelemetry('quick_ledger_save');
    quickTrace(requestId,'ledger-saved',{kind:`cash-${kind}`,source,entryId:result.entry.id,segmentId:result.segment.id});
    const ocr=capture.ocr||{ok:false};
    const warn=!ocr.ok||ocr.icon!=='silver';
    let message='';
    if(ocr.ok){
      message=`${label}截图已保存：${ocr.valueText||ocr.value} = ${QingchangQuickPage.formatCoins(ocr.value)}`;
      if(ocr.precision)message+=`；${ocr.precision}`;
      if(ocr.excluded?.valueText)message+=`；右侧 ${ocr.excluded.valueText} 已按三角券排除`;
      if(ocr.icon==='silver')message+='；银色硬币图标已核对';
      else message+='；图标颜色未确认，请核对原图';
      message+='。请确认后再记账';
    }else{
      message=`${label}截图已保存；${ocr.reason||'这张图里的余额没读准'}。请看截图，把正确的数字填进去。`;
    }
    quickCaptureKind='';
    quickTrace(requestId,'notify',{kind:`cash-${kind}`,source,tone:warn?'warn':'ok',message,ocrOk:ocr.ok===true,ocrValue:ocr.value??null,ocrRegion:ocr.region||''});
    const manual=!ocr.ok?{manualEntryId:result.entry.id,manualSegmentId:result.segment.id,manualKind:kind==='start'?'startCash':'endCash'}:{};
    if(shortcut)quickNotify(label,message,{tone:warn?'warn':'ok',kind:`cash-${kind}`,beep:true,...manual});
    else{
      QingchangQuickPage.setCaptureFeedback({status:warn?'warn':'ok',kind:`cash-${kind}`,message,...manual});
      render();toast(message,warn);
    }
  }catch(error){
    const message=quickErrorMessage(error);
    const feedback=quickStorageErrorFeedback(error,`cash-${kind}`);
    const notifyMessage=feedback.action?'这个位置存不了文件。打开轻场后点“选择文件夹”。':message;
    quickCaptureKind='';
    quickTrace(requestId,'error',{kind:`cash-${kind}`,source,message});
    if(shortcut)quickNotify(label,`${label}未保存：${notifyMessage}`,{tone:'error',kind:`cash-${kind}`,beep:true});
    else{
      QingchangQuickPage.setCaptureFeedback(feedback);
      render();toast(feedback.message,true);
    }
  }finally{quickCaptureBusy=false;quickCaptureKind='';}
}
async function quickImportShot(target){
  if(quickImportBusy||quickCaptureBusy)return;
  const kind=target?.dataset?.kind||'';
  if(!QingchangQuickLedger.SHOT_KINDS.includes(kind))return;
  const file=await new Promise(resolve=>{
    const input=document.createElement('input');
    input.type='file';input.accept='image/png,image/jpeg,image/webp';
    input.style.position='fixed';input.style.left='-9999px';
    document.body.appendChild(input);
    let settled=false;
    const finish=value=>{if(settled)return;settled=true;input.remove();resolve(value);};
    input.onchange=()=>finish(input.files?.[0]||null);
    input.oncancel=()=>finish(null);
    input.click();
  });
  if(!file)return;
  quickImportBusy=true;
  QingchangQuickPage.setCaptureFeedback({status:'busy',kind:'import',message:`正在导入并读取${QingchangQuickLedger.SHOT_DEFS[kind].label}…`});
  render();
  try{
    const dataUrl=await readImage(file);
    const base64=dataUrl.split(',')[1];
    const ocr=(kind==='startCash'||kind==='endCash')?await verifyHaufcoinIcon(dataUrl,await api.ocrCash(base64)):await api.ocrTotalAsset(base64);
    const size=await imageSize(dataUrl);
    const storedCapture=await quickStoredCapture({dataUrl,ocr,width:size.width,height:size.height,source:'import',at:safeNow()},kind);
    const result=QingchangQuickLedger.attachShot(state,{
      entryId:target.dataset.entry||'',
      segmentId:target.dataset.segment||'',
      kind,
      source:'import',
      capture:storedCapture
    },{now:safeNow(),replace:true});
    await commitState(result.state);
    const ok=ocr?.ok===true;
    let message='';
    if(ok){
      message=`${QingchangQuickLedger.SHOT_DEFS[kind].label}已导入并保存：${ocr.valueText||ocr.value}`;
      if(kind==='startCash'||kind==='endCash')message+=` = ${QingchangQuickPage.formatCoins(ocr.value)}`;
      if(ocr.precision)message+=`；${ocr.precision}`;
      if(ocr.excluded?.valueText)message+=`；右侧 ${ocr.excluded.valueText} 已按三角券排除`;
    }else message=`${QingchangQuickLedger.SHOT_DEFS[kind].label}已导入；${ocr?.reason||'这张图没读准'}。请看截图，把正确的数字填进去。`;
    QingchangQuickPage.setCaptureFeedback({
      status:ok?'ok':'warn',
      kind:'import',
      message,
      ...(!ok?{manualEntryId:result.entry.id,manualSegmentId:result.segment.id,manualKind:kind}:{})
    });
    render();toast(message,!ok);
  }catch(error){
    const feedback=quickStorageErrorFeedback(error,'import');
    QingchangQuickPage.setCaptureFeedback(feedback);
    render();toast(feedback.message,true);
  }finally{quickImportBusy=false;}
}
function quickUseOcr(target){
  const kind=target?.dataset?.kind||'',segmentId=target?.dataset?.segment||'',entryId=target?.dataset?.entry||'';
  const card=[...document.querySelectorAll('[data-quick-segment]')].find(node=>node.dataset.quickSegment===segmentId);
  const input=card?.querySelector(`[data-quick-input="${kind}"]`);
  const entry=(accountModal?.kind==='quick-entry'&&accountModal.draft?.id===entryId)?accountModal.draft:state.quickEntries.find(item=>item.id===entryId);
  const segment=entry?.segments?.find(item=>item.id===segmentId);
  const shot=segment?QingchangQuickLedger.shotOf(segment,kind):null;
  if(!input||!shot?.ocr?.ok)return;
  input.value=String(shot.ocr.value);
  input.dispatchEvent(new Event('input',{bubbles:true}));
  if(accountModal?.kind==='quick-entry'){accountModal.quickDirty=true;updateQuickPreview();}
  toast('已填入自动读出的数字，请核对后保存');
}
function quickUseManual(target){
  const entryId=target?.dataset?.entry||'',segmentId=target?.dataset?.segment||'';
  const open=accountModal?.kind==='quick-entry'&&accountModal.draft?.id===entryId;
  const source=open?quickEntryFromForm(accountModal.draft):state.quickEntries.find(entry=>entry.id===entryId);
  if(!source)return toast('这笔记录已变化，请重新打开后再填',true);
  let next=QingchangQuickLedger.ensureBalanceManualSegment(source,state.settings,{now:safeNow()});
  next.rentalMode='balance-manual';
  next.segments=(next.segments||[]).map(segment=>{
    const shotValue=kind=>QingchangQuickLedger.shotOf(segment,kind)?.value??null;
    return {
      ...segment,
      startTotal:segment.startTotal??shotValue('startAsset'),
      endTotal:segment.endTotal??shotValue('endAsset'),
      startCashBalance:segment.startCashBalance??shotValue('startCash'),
      endCashBalance:segment.endCashBalance??shotValue('endCash')
    };
  });
  if(open){
    accountModal.draft=next;
    accountModal.quickDirty=true;
    refreshQuickEntryModal();
  }else openQuickEntry(next,false);
  const segment=next.segments.find(item=>item.id===segmentId)||next.segments[0];
  queueMicrotask(()=>{
    const card=segment?document.querySelector(`[data-quick-balance-segment="${CSS.escape(segment.id)}"]`):null;
    const firstEmpty=card?.querySelector('.quick-manual-amount-field.is-unread input')||card?.querySelector('[data-quick-amount-input]');
    firstEmpty?.focus({preventScroll:true});
    card?.scrollIntoView({block:'nearest'});
  });
  toast('已切换到手动填写；自动读出的数字已带入，空着的请补上');
}
async function quickConfirmCash(target){
  const kind=target?.dataset?.kind||'',segmentId=target?.dataset?.segment||'',entryId=target?.dataset?.entry||'';
  const def=QingchangQuickLedger.SHOT_DEFS[kind];
  if(!def?.verified)return;
  if(accountModal?.kind==='quick-entry'&&accountModal.draft?.id===entryId){
    const draft=quickEntryFromForm(accountModal.draft);
    const segment=draft.segments.find(item=>item.id===segmentId);
    const value=segment?.[def.value];
    if(value==null)return toast('请先录入这个哈夫币数值，再确认原图',true);
    segment[def.verified]=true;
    segment[def.verifiedValue]=value;
    segment[def.verifiedAt]=safeNow();
    accountModal.draft=draft;
    accountModal.quickDirty=true;
    updateQuickPreview();
    toast('已确认原图与数值；保存后生效');
    return;
  }
  try{
    const result=QingchangQuickLedger.confirmShot(state,{entryId,segmentId,kind},{now:safeNow()});
    await commitState(result.state);
    render();
    toast('已确认原图与数值');
  }catch(error){toast(quickErrorMessage(error),true);}
}
async function saveQuickEntryModal(){
  if(accountModal?.kind!=='quick-entry'||!accountModal.draft)throw Error('快速记账窗口已变化，请重新打开');
  const savedId=accountModal.draft.id;
  const draft=quickEntryFromForm(accountModal.draft);
  const wasConfirmed=accountModal.draft.status==='confirmed';
  const saveAsDraft=accountModal.saveAsDraft===true||(!wasConfirmed&&QingchangQuickLedger.primaryActionForEntry(draft,state)==='save-draft');
  const confirm=!saveAsDraft;
  const result=QingchangQuickLedger.saveEntry(state,accountModal.draft.id,draft,{confirm,now:safeNow()});
  let linkedState=QingchangAccountingLedger.saveLinkedQuickOrder(result.state,result.entry);
  if(draft.rentalLeaseId)linkedState=QingchangRentalModel.markQuickLeaseUsed(linkedState,draft.rentalLeaseId);
  await commitState(linkedState);
  if(confirm)trackTelemetry('quick_ledger_save');
  if(quickRetake?.entryId===result.entry.id)quickRetake=null;
  await closeAccountModal({skipDirty:true});
  render();
  confirmAfterModal(()=>[
   document.querySelector(`[data-quick-row="${CSS.escape(savedId)}"]`),
   document.querySelector(`[data-accounting-record="quick:${CSS.escape(savedId)}"]`)
  ]);
  if(!confirm){
    QingchangMotion.confirm?.(`[data-quick-progress-card="${CSS.escape(savedId)}"]`);
    toast('已先存着，打完点“打完收工”即可，关软件也不会丢');
  }
  else toast(`${wasConfirmed?'修改已保存':'这笔账已确认'}${result.entry.accountingDate?` · 记账日期 ${result.entry.accountingDate}`:''}`);
}

function openQuickLinearStart(trigger){
  const guideOnly=QingchangQuickPage.activeLinearLeases(state).length===0;
  accountModal={
    kind:'quick-linear-start',
    guideOnly,
    quickOwnAccount:false,
    returnFocusNode:trigger instanceof Element?trigger:null
  };
  modal('开始接单',QingchangQuickPage.startLinearModal(state,{ownAccount:!guideOnly}),'开始接单');
}

function openQuickLinearSwap(entryId,trigger){
  const entry=state.quickEntries.find(item=>item.id===entryId&&item.status!=='confirmed');
  if(!entry)throw Error('这条进行中记录已经变化，请刷新后重试');
  accountModal={
    kind:'quick-linear-swap',
    id:entry.id,
    returnFocusNode:trigger instanceof Element?trigger:null
  };
  modal('中途换号',QingchangQuickPage.swapLinearModal(state,entry),'继续打这单');
}

function openQuickLinearFinish(entryId,trigger){
  const entry=state.quickEntries.find(item=>item.id===entryId&&item.status!=='confirmed');
  if(!entry)throw Error('这条进行中记录已经变化，请刷新后重试');
  accountModal={
    kind:'quick-linear-finish',
    id:entry.id,
    returnFocusNode:trigger instanceof Element?trigger:null
  };
  modal('打完收工',QingchangQuickPage.finishLinearModal(state,entry),'确认入账');
  refreshLinearFinishPreview();
}

function createOwnLinearStart(input){
  const now=safeNow();
  const workday=QingchangWorkdayStats.ensureActiveWorkday(state,new Date(now));
  const next=structuredClone(workday.state);
  const quick=next.settings?.quick||{};
  const entry=QingchangQuickLedger.emptyEntry(now,id);
  Object.assign(entry,{
    status:'draft',
    workdayId:workday.workday.id,
    accountingDate:workday.workday.businessDate,
    income:input.income==null?null:input.income,
    commissionRate:qingchangDomain.normalizeCommissionRate(quick.defaultCommissionRate)??0,
    splitCount:qingchangDomain.normalizeSplitCount(quick.defaultSplitCount),
    rentalMode:'none',
    billingOption:'none',
    fillMethod:'manual',
    rentalLeaseId:'',
    otherExpenses:0,
    segments:[],
    linearFlow:true
  });
  next.quickEntries=Array.isArray(next.quickEntries)?next.quickEntries:[];
  next.quickEntries.unshift(entry);
  next.demo=false;
  return {state:next,entry};
}

function linearBalanceValue(selector){
  const raw=String($(selector)?.value||'').trim();
  if(!raw)return null;
  return QingchangQuickPage.parseAsset(raw);
}

async function saveLinearStartModal(){
  if(accountModal?.kind!=='quick-linear-start')throw Error('开打登记窗口已变化，请重新打开');
  const leaseId=document.querySelector('input[name="quick-linear-lease"]:checked')?.value||'';
  const income=quickNumber($('#quick-linear-start-income')?.value);
  let result;
  if(leaseId){
    const startBalance=linearBalanceValue('#quick-linear-start-balance');
    if(startBalance==null)throw Error('请填写开局余额；不知道时可以按快捷键截图回填');
    result=QingchangQuickLedger.createLinearStartDraft(state,{
      leaseId,
      startBalance,
      income,
      now:safeNow(),
      idFactory:id
    });
  }else{
    result=createOwnLinearStart({income});
  }
  await commitState(result.state);
  await closeAccountModal({skipDirty:true});
  renderWithMotion('.quick-home');
  toast(leaseId?'已开始这单，打完后回来点“打完收工”':'已用自有号开始这单，打完后回来点“打完收工”');
}

async function saveLinearSwapModal(){
  if(accountModal?.kind!=='quick-linear-swap')throw Error('换号窗口已变化，请重新打开');
  const nextLeaseId=document.querySelector('input[name="quick-linear-next-lease"]:checked')?.value||'';
  if(!nextLeaseId)throw Error('请选择换上的租号');
  const oldEndBalance=linearBalanceValue('#quick-linear-old-end');
  if(oldEndBalance==null)throw Error('请填写旧号当前余额；已经打空请填 0');
  const nextStartBalance=linearBalanceValue('#quick-linear-next-start');
  if(nextStartBalance==null)throw Error('请填写新号开局余额');
  const result=QingchangQuickLedger.switchLeaseInDraft(state,accountModal.id,{
    oldEndBalance,
    nextLeaseId,
    nextStartBalance,
    now:safeNow(),
    idFactory:id
  });
  await commitState(result.state);
  await closeAccountModal({skipDirty:true});
  renderWithMotion('.quick-home');
  toast('已换上新的租号，这一单继续累计');
}

function linearFinishDraft(entry){
  const draft=structuredClone(entry);
  const segments=draft.segments||[];
  const current=[...segments].reverse().find(segment=>!segment.endedAt)||segments.at(-1)||null;
  const mode=current?.billingMode||draft.rentalMode;
  const income=quickNumber($('#quick-linear-finish-income')?.value);
  const commissionRate=quickNumber($('#quick-linear-finish-commission')?.value);
  const splitCount=document.querySelector('input[name="quick-linear-split"]:checked')?.value==='2'?2:1;
  const actualInput=$('#quick-linear-actual-fee');
  const actualFee=actualInput?quickNumber(actualInput.value):draft.actualRentalFee;
  const endInput=$('#quick-linear-finish-end');
  const endBalance=endInput?linearBalanceValue('#quick-linear-finish-end'):null;
  draft.income=income;
  draft.commissionRate=commissionRate;
  draft.splitCount=splitCount;
  draft.actualRentalFee=actualFee;
  if(current&&mode!=='none'&&mode!=='manual'&&endBalance!=null){
    const now=safeNow();
    current.linearEndBalance=endBalance;
    current.endedAt=now;
    current.useEndedAt=now;
    if(mode==='asset'){
      current.endTotal=endBalance;
      current.endTotalManual=endBalance;
      current.endTotalAt=now;
      current.endTotalSource='manual';
    }else{
      current.endCashBalance=endBalance;
      current.endCashManual=endBalance;
      current.endCashAt=now;
      current.endCashSource='manual';
    }
  }
  return {draft,current,mode,endBalance};
}

function refreshLinearFinishPreview(){
  if(accountModal?.kind!=='quick-linear-finish')return;
  const entry=state.quickEntries.find(item=>item.id===accountModal.id);
  if(!entry)return;
  const {draft,current,mode,endBalance}=linearFinishDraft(entry);
  const netNode=$('#quick-linear-net-preview');
  const copyNode=$('#quick-linear-calc-copy');
  const lowNode=$('#quick-linear-low-balance');
  const commissionInput=$('#quick-linear-finish-commission');
  const commissionInvalid=commissionInput&&String(commissionInput.value).trim()!==''&&draft.commissionRate==null;
  const fee=QingchangQuickLedger.entryRentalFee(draft);
  const net=!commissionInvalid?QingchangQuickLedger.entryNet(draft):null;
  if(netNode){
    const waiting=mode!=='none'&&mode!=='manual'&&endBalance==null;
    setAnimatedText(netNode,commissionInvalid?'请核对抽成':draft.income==null?'待填本单收入':fee==null?(waiting?'待填结束余额':'请核对租号费'):net==null?'待填结束余额':quickMoney(net));
    netNode.classList.toggle('is-negative',net!=null&&net<0);
  }
  if(copyNode){
    if(commissionInvalid){
      copyNode.textContent='抽成请输入 0 到 100 之间的百分比';
    }else if(draft.income!=null&&draft.commissionRate!=null&&fee!=null){
      const breakdown=qingchangDomain.commissionBreakdown(draft.income,draft.commissionRate,fee,draft.otherExpenses||0,draft.splitCount);
      const ownerCopy=draft.splitCount===2
        ?`抽成 ${quickMoney(breakdown.commissionAmount)} · 抽后 ${quickMoney(breakdown.afterCommission)} ÷ 2人 = 本人到手 ${quickMoney(breakdown.takeHome)}`
        :`抽成 ${quickMoney(breakdown.commissionAmount)} · 本人到手 ${quickMoney(breakdown.takeHome)}`;
      copyNode.textContent=breakdown.commissionAmount>0||draft.splitCount===2?ownerCopy:'没有抽成，按本单收入减去号费计算';
    }else{
      copyNode.textContent='按当前计费方式、抽成与收入归属自动计算';
    }
  }
  if(lowNode){
    const low=mode!=='asset'&&mode!=='manual'&&mode!=='none'&&endBalance!=null&&endBalance<=10000000;
    lowNode.hidden=!low;
    lowNode.textContent=endBalance===0?'当前租号已打空，下把前记得换号':'当前租号余额偏低，下把前记得换号';
  }
  void current;
}

async function saveLinearFinishModal(){
  if(accountModal?.kind!=='quick-linear-finish')throw Error('收工窗口已变化，请重新打开');
  const entry=state.quickEntries.find(item=>item.id===accountModal.id);
  if(!entry)throw Error('这条进行中记录已经变化，请刷新后重试');
  const income=quickNumber($('#quick-linear-finish-income')?.value);
  if(income==null)throw Error('请填写本单收入；没有收入请填 0');
  const commissionRaw=String($('#quick-linear-finish-commission')?.value||'').trim();
  const commissionRate=quickNumber(commissionRaw);
  if(commissionRate==null)throw Error('俱乐部抽成应填写 0 到 100 之间的数字');
  const splitCount=document.querySelector('input[name="quick-linear-split"]:checked')?.value==='2'?2:1;
  const {draft,current,mode,endBalance}=linearFinishDraft(entry);
  const actualInput=$('#quick-linear-actual-fee');
  const actualFee=actualInput?quickNumber(actualInput.value):draft.actualRentalFee;
  if(actualInput&&(String(actualInput.value).trim()===''||actualFee==null))throw Error('请填写本单实际租号费；没有号费请填 0');
  if(current&&mode!=='none'&&mode!=='manual'&&String($('#quick-linear-finish-end')?.value||'').trim()==='')throw Error('请填写结束余额；已经打空请填 0');
  if(current&&mode!=='none'&&mode!=='manual'&&endBalance==null)throw Error('结束余额格式不正确，请重新填写');
  const input={
    income,
    commissionRate,
    splitCount,
    actualRentalFee:actualFee,
    rentalMode:draft.rentalMode,
    billingOption:draft.billingOption,
    fillMethod:draft.fillMethod,
    rentalLeaseId:draft.rentalLeaseId,
    workdayId:draft.workdayId,
    accountingDate:draft.accountingDate,
    otherExpenses:draft.otherExpenses,
    note:draft.note,
    segments:draft.segments
  };
  const result=QingchangQuickLedger.saveEntry(state,entry.id,input,{confirm:true,now:safeNow(),idFactory:id});
  let next=QingchangAccountingLedger.saveLinkedQuickOrder(result.state,result.entry);
  const leaseIds=[...new Set((result.entry.segments||[]).map(segment=>segment.rentalLeaseId).filter(Boolean))];
  for(const leaseId of leaseIds)next=QingchangRentalModel.markQuickLeaseUsed(next,leaseId);
  await commitState(next);
  trackTelemetry('quick_ledger_save');
  await closeAccountModal({skipDirty:true});
  renderWithMotion('.quick-home');
  toast(`本单已入账 · 净赚 ${quickMoney(result.entry.net)}`,false,false,5000,{
    label:'查看统计',
    onClick:()=>{
      statsUi.mode='workday';
      statsUi.returnPage='escort-home';
      page='stats';
      renderWithMotion('.stats-page');
    }
  });
}

async function captureIntoLinearField(target){
  const fieldId=target?.dataset?.field||'';
  const kind=target?.dataset?.kind==='asset'?'asset':'cash';
  const field=$(fieldId.startsWith('#')?fieldId:`#${fieldId}`);
  if(!field)return;
  if(quickCaptureBusy||quickImportBusy||commitBusy||modalSaving)return toast('正在处理上一张截图，请稍后再试',true);
  quickCaptureBusy=true;
  quickCaptureKind=kind==='asset'?'endAsset':'endCash';
  target.classList.add('is-pending');
  const requestId=newQuickRequestId();
  try{
    if(!await ensureScreenshotNotice())return;
    const capture=kind==='asset'?await api.captureQuickAsset(requestId):await api.captureQuickCash(requestId);
    if(kind==='cash')capture.ocr=await verifyHaufcoinIcon(capture.dataUrl,capture.ocr);
    if(!capture?.dataUrl)throw Error('没有得到游戏截图，请确认游戏窗口已打开');
    if(!capture.ocr?.ok||capture.ocr.value==null)throw Error('这张截图没读准，请手动填写余额');
    field.value=String(capture.ocr.value);
    field.dispatchEvent(new Event('input',{bubbles:true}));
    field.focus({preventScroll:true});
    toast(kind==='asset'?'总资产已从截图带入，请对一眼后保存':'哈夫币余额已从截图带入，请对一眼后保存');
  }catch(error){
    toast(quickErrorMessage(error),true);
  }finally{
    target.classList.remove('is-pending');
    quickCaptureBusy=false;
    quickCaptureKind='';
  }
}

function syncLinearLeaseChoice(target){
  const name=target?.name;
  if(!name)return;
  document.querySelectorAll(`input[name="${CSS.escape(name)}"]`).forEach(node=>node.closest('.quick-linear-choice')?.classList.toggle('is-selected',node.checked));
  const mode=target.dataset.linearMode||'none';
  const balance=target.dataset.linearBalance||'';
  if(name==='quick-linear-lease'){
    const section=document.querySelector('[data-linear-start-balance-section]');
    const input=$('#quick-linear-start-balance');
    const help=document.querySelector('[data-quick-linear-balance-help]');
    const shot=document.querySelector('[data-act="quick-linear-capture-start"]');
    const enabled=Boolean(target.value);
    if(section)section.hidden=!enabled;
    if(enabled&&input)input.value=balance;
    if(shot){
      shot.dataset.kind=mode==='asset'?'asset':'cash';
      const fieldId=name==='quick-linear-lease'?'quick-linear-start-balance':'quick-linear-next-start';
      shot.dataset.field=fieldId;
    }
    if(help)help.textContent=enabled?`已带入该号最新剩余，可直接开打。计费方式：${QingchangQuickPage.modeLabel(mode)}`:'自有号不需要填写余额';
  }
  if(name==='quick-linear-next-lease'){
    const input=$('#quick-linear-next-start');
    if(input)input.value=balance;
    const shot=document.querySelector('[data-act="quick-linear-capture-end"]');
    if(shot){
      shot.dataset.kind=mode==='asset'?'asset':'cash';
      shot.dataset.field='quick-linear-next-start';
    }
  }
}

async function statsAction(act,target){
  if(act==='stats-open'){
    statsUi.returnPage=page==='stats'?statsUi.returnPage||'escort-home':page;
    page='stats';
    renderWithMotion('.stats-page',{axis:'x',direction:1,distance:10});
    return true;
  }
  if(act==='stats-back'){
    page=['escort-home','orders'].includes(statsUi.returnPage)?statsUi.returnPage:'escort-home';
    renderWithMotion('.q-content',{axis:'x',direction:-1,distance:10});
    return true;
  }
  if(act==='stats-mode'){
    const mode=['workday','7d','30d','custom'].includes(target.dataset.mode)?target.dataset.mode:'workday';
    statsUi.mode=mode;
    if(mode==='custom'&&(!statsUi.startDate||!statsUi.endDate)){
      const normalized=QingchangStatsPage.normalizeUi(statsUi,new Date());
      statsUi.startDate=normalized.startDate;
      statsUi.endDate=normalized.endDate;
    }
    renderWithMotion('.stats-page',{axis:'x',direction:1,distance:8});
    return true;
  }
  if(act==='stats-open-lease'){
    rentalSelectedId=target.dataset.id||'';
    page='rental';
    renderWithMotion('.rental-page',{axis:'x',direction:1,distance:10});
    return true;
  }
  return false;
}

async function quickAction(act,target){
  if(act==='quick-start-linear'){openQuickLinearStart(target);return true;}
  if(act==='quick-use-own-start'){
    if(accountModal?.kind!=='quick-linear-start')return true;
    accountModal.guideOnly=false;
    accountModal.quickOwnAccount=true;
    modal('开始接单',QingchangQuickPage.startLinearModal(state,{ownAccount:true}),'开始接单');
    return true;
  }
  if(act==='quick-add-rental-start'||act==='quick-open-rental-manager'){
    await closeAccountModal({skipDirty:true});
    page='rental';
    rentalSelectedId='';
    render();
    if(act==='quick-add-rental-start')queueMicrotask(()=>openRentalEditor());
    return true;
  }
  if(act==='quick-swap-linear'){openQuickLinearSwap(target.dataset.id||'',target);return true;}
  if(act==='quick-finish-linear'){openQuickLinearFinish(target.dataset.id||'',target);return true;}
  if(act==='quick-workday-continue'){
    const active=QingchangWorkdayStats.activeWorkday(state);
    dismissedWorkdayPromptId=active?.id||'';
    renderWithMotion('.quick-workday-prompt');
    return true;
  }
  if(act==='quick-workday-new'||act==='quick-workday-end'){
    const busy=(state.quickEntries||[]).some(entry=>entry?.status!=='confirmed'&&(
      entry.linearFlow===true||(entry.segments||[]).some(segment=>!segment.endedAt)
    ));
    if(busy){toast('还有一单正在打，请先点“打完收工”或“放弃”再结束接单日',true);return true;}
    if(act==='quick-workday-new'){
      const result=QingchangWorkdayStats.startNewWorkday(state,new Date());
      dismissedWorkdayPromptId='';
      await commitState(result.state);
      renderWithMotion('.quick-home');
      toast(`已开启新接单日；上一段 ${result.previousSummary.orderCount} 单，净赚 ${quickMoney(result.previousSummary.net)}`);
    }else{
      const result=QingchangWorkdayStats.closeActiveWorkday(state,new Date());
      await commitState(result.state);
      renderWithMotion('.quick-home');
      toast(`本接单日已结束：${result.summary.orderCount} 单 · 净赚 ${quickMoney(result.summary.net)}`);
    }
    return true;
  }
  if(act==='quick-linear-fill-empty'){
    const input=$('#quick-linear-old-end');
    if(input){input.value='0';input.dispatchEvent(new Event('input',{bubbles:true}));input.focus({preventScroll:true});}
    return true;
  }
  if(act==='quick-linear-commission'){
    const input=$('#quick-linear-finish-commission');
    if(input){
      input.value=String(Number(target.dataset.rate)||0);
      document.querySelectorAll('[data-act="quick-linear-commission"]').forEach(node=>node.classList.toggle('is-selected',node===target));
      input.dispatchEvent(new Event('input',{bubbles:true}));
    }
    return true;
  }
  if(act==='quick-linear-capture-start'||act==='quick-linear-capture-end'){await captureIntoLinearField(target);return true;}
  if(act==='quick-view-shot'){openQuickShotViewer(target);return true;}
  if(act==='quick-view-close'){closeQuickImageViewer();return true;}
  if(act==='quick-view-noop')return true;
  if(act==='quick-view-mode'){setQuickImageViewer({view:target.dataset.view==='detail'?'detail':'full'});return true;}
  if(act==='quick-view-zoom-in'){setQuickImageViewer({zoom:Math.min(3,(Number(quickImageViewer?.zoom)||1)+.25)});return true;}
  if(act==='quick-view-zoom-out'){setQuickImageViewer({zoom:Math.max(1,(Number(quickImageViewer?.zoom)||1)-.25)});return true;}
  if(act==='quick-view-reset'){setQuickImageViewer({zoom:1});return true;}
  if(act==='quick-toggle-guide'){
    quickGuideOpen=target.getAttribute('aria-expanded')!=='true';
    render();
    return true;
  }
  if(act==='quick-toggle-detail'){
    if(accountModal?.kind!=='quick-entry'||!accountModal.draft)return true;
    const key=target.dataset.quickDetail||'';
    if(!['income','commission','expenses','note','details','more','whole-cost','ratio','extras'].includes(key))return true;
    accountModal.draft=quickEntryFromForm(accountModal.draft);
    accountModal.quickUi||={advanced:{}};
    const scope=target.closest?.('[data-quick-segment]')||document.querySelector('.quick-entry-modal');
    const collapse=scope?.querySelector(`[data-quick-detail-collapse="${key}"]`)||document.querySelector(`[data-quick-detail-collapse="${key}"]`);
    const opened=!collapse?.classList.contains('is-open');
    if(key==='whole-cost'){
      accountModal.quickUi.wholeCostOpen=opened;
    }else{
      accountModal.quickUi.advanced||={};
      accountModal.quickUi.advanced[key]=opened;
    }
    collapse?.classList.toggle('is-open',opened);
    collapse?.setAttribute('aria-hidden',String(!opened));
    target.classList.toggle('is-open',opened);
    target.setAttribute('aria-expanded',String(opened));
    accountModal.quickDirty=true;
    updateQuickPreview();
    return true;
  }
  if(act==='quick-new'){openQuickNew();return true;}
  if(act==='quick-order-settle'){openQuickForOrder(target.dataset.id||'');return true;}
  if(act==='quick-filter'){QingchangQuickPage.setRecentFilter(target.dataset.quickFilter||'all');renderWithMotion('.quick-recent');document.querySelector('[data-quick-recent]')?.scrollIntoView({block:'start'});return true;}
  if(act==='quick-toggle-override'){
    if(accountModal?.kind!=='quick-entry')return true;
    accountModal.quickOverride=accountModal.quickOverride!==true;
    const fee=$('#quick-actual-fee');
    if(!accountModal.quickOverride&&fee)fee.value='';
    accountModal.quickDirty=true;
    updateQuickPreview();
    if(accountModal.quickOverride)fee?.focus({preventScroll:true});
    return true;
  }
  if(act==='quick-clear-override'){
    if(accountModal?.kind!=='quick-entry')return true;
    accountModal.draft=QingchangQuickLedger.clearFeeOverride(accountModal.draft);
    accountModal.quickOverride=false;
    document.querySelectorAll('#quick-actual-fee,#quick-balance-actual-fee').forEach(node=>{node.value='';});
    accountModal.quickDirty=true;
    refreshQuickEntryModal();
    toast('已改回按余额自动计算');
    return true;
  }
  if(act==='quick-review'){
    const open=QingchangQuickLedger.openSegment(state);
    const draft=open?.entry||QingchangQuickLedger.summary(state,dayKey()).recent.find(entry=>entry.status!=='confirmed');
    if(!draft)return toast('没有还没记完的快速记账',true);
    openQuickEntry(draft,false);return true;
  }
  if(act==='quick-edit'){const entry=state.quickEntries.find(item=>item.id===target.dataset.id);if(entry)openQuickEntry(entry,false);return true;}
  if(act==='quick-resume-draft'){
    const entry=state.quickEntries.find(item=>item.id===target.dataset.id&&item.status!=='confirmed');
    if(!entry)return toast('这条进行中记录已变化，请刷新后重试',true);
    openQuickEntry(entry,false,{focusEnd:true});
    return true;
  }
  if(act==='quick-abandon-draft'){
    const entry=state.quickEntries.find(item=>item.id===target.dataset.id&&item.status!=='confirmed');
    if(!entry)return true;
    if(!await window.QingchangDialogs.confirm({
      title:'放弃这条进行中记录？',
      message:'开始余额和所用租号会被移除，确认前不会改动其它账目。',
      confirmLabel:'放弃这条记录',
      cancelLabel:'继续保留',
      danger:true
    }))return true;
    await commitState(QingchangQuickLedger.deleteEntry(state,entry.id));
    document.querySelector(`[data-quick-progress-card="${CSS.escape(entry.id)}"]`)?.classList.add('is-leaving');
    await new Promise(resolve=>setTimeout(resolve,180));
    renderWithMotion('.quick-progress-stack');
    toast('已放弃这条进行中记录');
    return true;
  }
  if(act==='quick-retake'){await openQuickRetake(target);return true;}
  if(act==='quick-delete-shot'){await quickDeleteShot(target);return true;}
  if(act==='quick-delete-segment'){await quickDeleteSegment(target);return true;}
  if(act==='quick-cancel-retake'){cancelQuickRetake();return true;}
  if(act==='quick-capture-start'){await quickCapture('start');return true;}
  if(act==='quick-capture-end'){await quickCapture('end');return true;}
  if(act==='quick-capture-cash-start'){await quickCaptureCash('start',target);return true;}
  if(act==='quick-capture-cash-end'){await quickCaptureCash('end',target);return true;}
  if(act==='quick-import-shot'){await quickImportShot(target);return true;}
  if(act==='quick-use-ocr'){quickUseOcr(target);return true;}
  if(act==='quick-use-manual'){quickUseManual(target);return true;}
  if(act==='quick-confirm-cash'){await quickConfirmCash(target);return true;}
  if(act==='quick-delete'){
    const entry=state.quickEntries.find(item=>item.id===target.dataset.id);
    if(!entry)return true;
    const current=accountModal?.kind==='quick-entry'&&accountModal.draft?.id===entry.id?accountModal.draft:entry;
    const segments=current.segments||[];
    const list=segments.map((segment,index)=>`${index+1}. ${segment.accountLabel||'未命名账号段'}${segment.endedAt?'（已结束）':'（进行中）'}`).join('\n')||'没有账号段（仅手工金额）';
    const effect=current.status==='confirmed'?'这笔已确认，删除后会从已确认收入中移除。':'这笔尚未确认，删除后不会计入收入。';
    if(!await window.QingchangDialogs.confirm({
     title:'删除整笔快速记账？',
     message:effect,
     points:[
      `将删除 ${segments.length} 个账号段：`,
      ...segments.map((segment,index)=>`${index+1}. ${segment.accountLabel||'未命名账号段'}${segment.endedAt?'（已结束）':'（进行中）'}`),
      '不会删除租号资料。删除后不能撤销。'
     ],
     confirmLabel:'删除整笔记录',
     cancelLabel:'取消',
     danger:true,
     size:'md'
    }))return true;
    await commitState(QingchangQuickLedger.deleteEntry(state,entry.id));
    if(quickRetake?.entryId===entry.id)quickRetake=null;
    closeAccountModal({skipDirty:true});toast('快速记账已删除；所属日期的收入统计已重新计算');return true;
  }
  if(act==='quick-save-draft'){
    if(accountModal?.kind!=='quick-entry')return true;
    accountModal.saveAsDraft=true;
    await saveModal();
    return true;
  }
  return false;
}
function syncOrderCreateControls(){
 if(accountModal?.kind!=='new-order')return;
 const choice=accountModal.orderBillingChoice||document.querySelector('.order-create-billing .qc-billing-choice.is-selected')?.dataset.billingChoice||'coin';
 const modeNone=choice==='none',actual=choice==='actual';
 const basis=choice==='coin'?'cash-items':choice==='asset'?'asset':'';
 document.querySelectorAll('[data-create-basis]').forEach(n=>{const match=(n.dataset.createBasis||'').split(/\s+/).includes(basis);n.hidden=modeNone||actual||!match;});
 document.querySelectorAll('[data-create-rental]:not([data-create-basis])').forEach(n=>{n.hidden=modeNone;});
 document.querySelectorAll('[data-create-choice="actual"]').forEach(n=>{n.hidden=!actual;});
 const hint=document.querySelector('[data-create-basis-hint]');
 if(hint){
   hint.hidden=modeNone;
   hint.textContent=actual?'填写本单实际付给商行的号钱；开始余额和兑换比例可以留空。':choice==='asset'?'按开始、结束总资产的差额和兑换比例计算；不会再次叠加头甲或子弹。':choice==='coin'?'按纯币差额计算，再补双方明确约定的另收费项目。':'这笔账号不计租号费，开始余额和比例都可以留空。';
 }
  const suitMode=$('#m-order-suit-mode')?.value==='split'?'split':'suit';
  for(const prefix of ['suit','helmet','armor','ammo']){
   const wrapper=document.querySelector(`[data-create-head-item="${prefix}"]`);
   const visible=prefix==='ammo'||(suitMode==='split'?['helmet','armor'].includes(prefix):prefix==='suit');
   if(wrapper)wrapper.hidden=!visible;
   const node=document.querySelector('[data-create-item="'+prefix+'"]');
   if(node)node.hidden=!visible||!$('#m-order-'+prefix+'-used')?.checked;
  }
}
function openCheckpoint(orderId, segmentId) {
  accountModal = { kind: 'checkpoint', orderId, segmentId };
  modal('添加账号截图节点', `<div class="field"><label>节点类型</label><select id="m-checkpoint-kind"><option>登录上号前</option><option>订单打完</option><option>哈夫币用完</option><option>今日收工</option><option>中途换号前</option></select></div><div style="margin-top:12px">${fileSlot('m-checkpoint-file','截图（可选）','选择游戏内原始截图。截图会在本机加密数据库中保存。')}</div>`, '保存节点');
}
function workflowNetworkAssessment(){
 const setup=state.settings.setup;
 return QingchangPreflightModel.networkAssessment(state.settings.workflowNetworkCheck,setup.lastUploadMbps,setup.lastUploadAt);
}

function syncSwapHeadItems(mode){
  const split=mode==='split';
  document.querySelectorAll('[data-swap-head-item]').forEach(node=>{
    const prefix=node.dataset.swapHeadItem;
    node.hidden=prefix==='ammo'?false:split?prefix==='suit':prefix!=='suit';
  });
}
function openSwapAccount(orderId,options={}){
 const order=state.orders.find(x=>x.id===orderId),segment=QingchangWorkflowProgress.currentSegment(order);if(!segment||order.status!=='进行中')return toast('请先添加账号并开始订单',true);
 const basis=Object.hasOwn(order,'billingBasis')?(order.billingBasis==='asset'||order.billingBasis==='cash-items'?order.billingBasis:'legacy'):'legacy';
 if(Object.hasOwn(order,'billingBasis')&&!['asset','cash-items'].includes(order.billingBasis))return toast('请先在订单开始页选择计费依据，再换号',true);
 const currentIdentity=QingchangRentalModel.segmentIdentity(state,segment);
 const leases=QingchangRentalModel.availableLeases(state,{forOrderId:orderId}).filter(lease=>lease.id!==segment.rentalLeaseId&&QingchangRentalModel.identity(lease)!==currentIdentity);
 const selectedLease=options.lease&&options.lease.id!==segment.rentalLeaseId?options.lease:(null);
 const currentLease=rentalLeaseById(segment.rentalLeaseId||'');
 accountModal={kind:'swap-account',orderId,segmentId:segment.id,nextLeaseId:selectedLease?.id||''};
 const field=(key,label,value,type='text',extra='')=>`<div class="field"><label for="swap-${key}">${label}</label><input id="swap-${key}" type="${type}" ${type==='number'?'min="0" step="any"':''} value="${esc(value??'')}" ${extra} autocomplete="off"></div>`;
 const coinField=(key,label,value)=>`<div class="field"><label for="swap-${key}">${label}</label><input id="swap-${key}" data-coin-format inputmode="decimal" value="${esc(value??'')}" autocomplete="off" placeholder="例如 1亿 或 8000万"><small class="coin-input-help" data-coin-help>${esc(coinInputHelpText(value??''))}</small></div>`;
 const nextStart=options.startBalance||'',nextStartTotal=options.startTotal||'';
 const currentRatio=QingchangRentalModel.ratioCoinsToWan(firstPositiveSetting(segment.coinPerYuan,currentLease?.defaultCoinPerYuan,state.settings.quick?.defaultCoinPerYuan));
 const nextRatio=QingchangRentalModel.ratioCoinsToWan(firstPositiveSetting(options.ratioWan,selectedLease?.defaultCoinPerYuan,state.settings.quick?.defaultCoinPerYuan));
 const nextName=selectedLease?QingchangRentalModel.displayName(selectedLease):'';
 const nextLogin=selectedLease?selectedLease.loginAccount:'';
 const nextPasswordLocked=selectedLease?'disabled placeholder="使用租号资料中的密码"':'';
  const startFields=basis==='asset'?`${coinField('startTotal','开始总资产',segment.startTotal)}${coinField('endTotal','退出总资产（没有剩余填 0）',segment.endTotal)}`:`${coinField('startBalance','开始余额',segment.startBalance)}${coinField('endBalance','退出余额（没有剩余填 0）',segment.endBalance)}`;
  const nextStartField=basis==='asset'?coinField('nextStartTotal','下一个账号开始总资产',nextStartTotal):coinField('nextStart','下一个账号开始余额',nextStart);
 const itemUnit=(prefix,label)=>basis==='cash-items'?`<div class="field"><label for="swap-${prefix}PriceUnit">${label}单价单位</label><select id="swap-${prefix}PriceUnit"><option value="">请选择</option><option value="game" ${segment[prefix+'PriceUnit']==='game'?'selected':''}>哈夫币（按比例折算）</option><option value="cny" ${segment[prefix+'PriceUnit']==='cny'?'selected':''}>人民币（直接计算）</option></select></div>`:'';
  const currentSuitMode=options.suitBillingMode||segment.suitBillingMode||'suit';
  const items=basis==='legacy'||basis==='cash-items'?`<details ${segment.suitStart!==''&&segment.suitStart!=null||segment.helmetStart!==''&&segment.helmetStart!=null||segment.armorStart!==''&&segment.armorStart!=null||segment.ammoStart!==''&&segment.ammoStart!=null?'open':''}><summary>${basis==='cash-items'?'纯币与另收费项目':'六套与 AWM 子弹消耗'}</summary>${basis==='cash-items'?`<div class="field full"><label for="swap-suit-mode">头甲怎么算</label><select id="swap-suit-mode" data-swap-suit-mode><option value="suit" ${currentSuitMode!=='split'?'selected':''}>按六套计费</option><option value="split" ${currentSuitMode==='split'?'selected':''}>六头、六甲分开计费</option></select><small>结束当前号和开始下一个号都按这个选择；另一种算法不会同时计费。</small></div>`:''}<div class="form-grid">${[['suit','六套'],['helmet','六头'],['armor','六甲'],['ammo','AWM 子弹']].map(([prefix,label])=>`<div class="field full" data-swap-head-item="${prefix}"><label><input type="checkbox" id="swap-${prefix}-unused" ${segment[prefix+'Unused']?'checked':''}>${label}未使用 / 不计费</label>`+['Start','End','Price'].map((suffix,i)=>field(prefix+suffix,`${label}${['开始数量','结束数量',basis==='legacy'?'单价（元）':'单价'][i]}`,segment[prefix+suffix],'number')).join('')+itemUnit(prefix,label)+'</div>').join('')}</div><p class="workflow-note">按套和按六头＋六甲只计算当前选择。使用过的项目需补齐数量与单价；数量增加按零消耗计算。未使用的项目请勾选“不计费”。${basis==='cash-items'?' 另收费项目只按双方约定单独计算，不从纯币余额重复扣；旧账原有关系仍保留。':''}</p></details>`:'';
 modal('换号并留证',`<p class="workflow-note">保存后会结束「${esc(segment.accountName||'当前账号')}」的${basis==='asset'?'总资产':'余额'}记录，并在同一订单中添加下一个账号。计费依据：${basis==='asset'?'总资产差额估算':basis==='cash-items'?'纯币差额＋另收费项目':'旧版计费（保持原值）'}。比例按“本次手改 → 租号专属值 → 设置页默认值”回退。</p>${basis==='asset'?'<div class="notice warn">总资产增加不能按 0 费用结算；保存后请在核对页填写实际租号费，确实没有费用请填 0。</div>':''}<div class="workflow-swap-section"><h3>结束当前账号</h3><div class="form-grid">${startFields}${field('coinPerYuan','租号比例 · 1 元兑换（万哈夫币）',currentRatio,'number')}${fileSlot('swap-file','退出截图（可选）','截图仅保存在本机，附在当前账号下。')}</div>${items}</div><div class="workflow-swap-section"><h3>开始下一个账号</h3><div class="form-grid">${field('nextName','账号 / 备注名（订单显示）',nextName)}${nextStartField}${field('nextRatio','租号比例 · 1 元兑换（万哈夫币）',nextRatio,'number')}</div><div class="field full" style="margin-top:11px"><label for="swap-rental-search">从租号管理选择（可搜索）</label><input class="search rental-swap-search" id="swap-rental-search" placeholder="搜索备注、平台、区服或来源" data-rental-swap-search autocomplete="off"><select id="swap-rental-lease" data-swap-lease><option value="">不使用租号资料，临时录入下一个账号</option>${leases.map(lease=>`<option value="${esc(lease.id)}" ${selectedLease?.id===lease.id?'selected':''}>${esc(QingchangRentalModel.displayName(lease))} · ${esc(rentalPlatformText(lease))} · ${esc(QingchangRentalModel.maskAccount(lease.loginAccount))}${QingchangRentalModel.isExpired(lease)?' · 已到期':''}</option>`).join('')}</select><small data-swap-lease-note>${selectedLease?'已选择租号资料，开始余额/总资产仍需核对；密码不会复制到订单。':'选中后会带入备注和默认比例；临时录入的账号可以勾选保存到租号管理。'}</small></div><div class="form-grid" data-swap-temp-fields style="margin-top:11px">${field('nextLogin','登录账号（临时录入 / 保存到租号管理）',nextLogin,'text',selectedLease?'disabled':'')}${field('nextPassword','密码（可暂缺）','','password',nextPasswordLocked)}</div><label class="rental-save-check" data-swap-save-wrap ${selectedLease?'hidden':''}><input type="checkbox" id="swap-save-rental"> 把这个临时账号保存到租号管理</label><p class="workflow-note">不在租号管理里的账号照常可以临时使用；需要时再保存为租号资料。同一个号切走再切回来，会生成新的使用记录。</p></div>`,'保存并切换账号');
 syncSwapHeadItems(currentSuitMode);
}
function openBackup(kind) {
  accountModal = { kind };
  modal(kind === 'backup' ? '创建加密备份' : '恢复加密备份', `<div class="field"><label>备份密码（至少 8 位）</label><input id="m-backup-password" type="password" autocomplete="new-password" placeholder="这个密码不会保存，请自己记住"></div><div class="notice warn" style="margin-top:12px">备份里有账号密码和截图。密码不会保存在本机；忘记后，轻场也打不开这份备份。</div>`, kind === 'backup' ? '选择位置并加密' : '选择备份文件并恢复');
}
function showAccount(account) {
 if(page!=='accounts')accountReturnPage=page==='escort-home'?'escort-home':'streamer-home';
 accountSelectedId=account.id;accountDetailTab='info';page='accounts';renderWithMotion();
 document.querySelector('[data-account-detail-title]')?.focus({preventScroll:true});
}

async function saveModalBody() {
 const kind=accountModal?.kind;
 if(kind==='quick-entry')return saveQuickEntryModal();
 if(kind==='quick-linear-start')return saveLinearStartModal();
 if(kind==='quick-linear-swap')return saveLinearSwapModal();
 if(kind==='quick-linear-finish')return saveLinearFinishModal();
 if(kind==='loadout-code'){
  const editingId=accountModal.id||'';
  const next=structuredClone(state);
  const input={code:$('#m-loadout-code')?.value||'',note:$('#m-loadout-note')?.value||''};
  const result=editingId
    ?QingchangLoadoutsModel.updateCode(next,editingId,input)
    :QingchangLoadoutsModel.addCode(next,{...input,weaponId:accountModal.weaponId});
  if(!result.ok){
    if(result.duplicate){
      const duplicate=result.duplicate;
      accountModal=null;
      loadoutsUi.search='';
      loadoutsUi.selectedWeaponId=duplicate.weaponId;
      loadoutsUi.focusCodeId=duplicate.id;
      loadoutsUi.expandedCategory=result.weapon?.category||'';
      page='loadouts';
      render();
      focusLoadoutCode(duplicate.id);
      toast('这条改枪码已经存过了',true);
      return;
    }
    throw Error(result.error||'改枪码没有保存');
  }
  await commitState(next);
  accountModal=null;
  loadoutsUi.search='';
  loadoutsUi.selectedWeaponId=result.record.weaponId;
  loadoutsUi.focusCodeId=result.record.id;
  loadoutsUi.expandedCategory=result.weapon?.category||'';
  page='loadouts';
  render();
  focusLoadoutCode(result.record.id);
  toast(editingId?'改枪码已更新':'改枪码已保存');
  return;
 }
 if(kind==='loadout-weapon'){
  const next=structuredClone(state);
  const result=QingchangLoadoutsModel.addWeapon(next,{name:$('#m-loadout-weapon-name')?.value||'',category:$('#m-loadout-weapon-category')?.value||'其他'});
  if(!result.ok)throw Error(result.error||'武器没有添加');
  await commitState(next);
  accountModal=null;
  loadoutsUi.search='';
  loadoutsUi.selectedWeaponId=result.weapon.id;
  loadoutsUi.expandedCategory=result.weapon.category;
  page='loadouts';
  render();
  toast('武器已添加，可以存改枪码了');
  return;
 }
 if(kind==='rental-edit')return saveRentalEditModal();
 if(kind==='rental-import')return saveRentalImportModal();
 if(kind==='rental-order')return saveRentalOrderModal();
 if(kind==='rental-link-segment')return saveRentalLinkModal();
 if(kind==='rental-settlement'){
  if(!accountModal?.settlementDraft)throw Error('整期结算窗口已变化，请重新打开');
  let draft=readRentalSettlementForm(accountModal.settlementDraft);
  for(const shot of ['startAsset','startCash','endAsset','endCash'])draft=rentalSettlementSnapshotInput(draft,shot);
  accountModal.settlementDraft=draft;
  return saveRentalSettlement(draft,true);
 }
 if(kind==='order-income-allocation'){
  const order=state.orders.find(item=>item.id===accountModal?.orderId);
  if(!order)throw Error('订单已不存在');
  const allocations=Object.fromEntries([...document.querySelectorAll('[data-allocation-lease]')].map(node=>[node.dataset.allocationLease,node.value]));
  const next=QingchangAccountingLedger.setOrderIncomeAllocations(state,order.id,allocations);
  await commitState(next);
  await closeAccountModal({skipDirty:true});
  toast('跨号收入分配已保存；各号收益和总账均已更新');
  return;
 }
 if(kind==='accounting-expense'){
  const amount=quickNumber($('#accounting-expense-amount')?.value);
  const expenseKind=$('#accounting-expense-kind')?.value==='rental'?'rental':'other';
  const accountingDate=$('#accounting-expense-date')?.value||dayKey();
  const leaseId=$('#accounting-expense-lease')?.value||'';
  const note=String($('#accounting-expense-note')?.value||'').trim();
  const rentalMode=document.querySelector('input[name="accounting-rental-mode"]:checked')?.value==='settlement'?'settlement':'independent';
  if(amount==null||amount<0)throw Error('请填写不小于 0 的支出金额');
  if(!accountingDate)throw Error('请选择入账日期');
  if(leaseId&&!rentalLeaseById(leaseId))throw Error('关联的租号资料已不存在');
  const next=structuredClone(state),now=safeNow(),existing=next.accountingExpenses.find(item=>item.id===accountModal.id);
  const lease=leaseId?rentalLeaseById(leaseId):null;
  if(!existing&&expenseKind==='rental'&&lease&&QingchangAccountingLedger.settlementMode(lease)==='whole'&&rentalMode==='settlement'){
   accountModal=null;
   render();
   openRentalSettlementEditor(lease.id,'',{actualAmount:amount,note,accountingDate});
   toast('已带入实付金额；保存会复用这个租期原有的整期结算');
   return;
  }
  const record={
   ...(existing||{}),
   id:existing?.id||id(),
   kind:expenseKind,
   amount,
   accountingDate,
   leaseId,
   note:note||(expenseKind==='rental'?'独立号钱支出':'独立支出'),
   status:'confirmed',
   createdAt:existing?.createdAt||now,
   updatedAt:now,
   confirmedAt:existing?.confirmedAt||now
  };
  if(existing)next.accountingExpenses=next.accountingExpenses.map(item=>item.id===existing.id?record:item);
  else next.accountingExpenses.unshift(record);
  next.demo=false;
  await commitState(next);
  await closeAccountModal({skipDirty:true});
  render();
  confirmAfterModal(()=>[
   document.querySelector(`[data-accounting-expense="${CSS.escape(record.id)}"]`),
   document.querySelector(`[data-accounting-record="${CSS.escape(expenseKind+':'+record.id)}"]`)
  ]);
  toast(existing?'独立支出已更正，相关汇总已更新':'独立支出已入账，相关汇总已更新');
  return;
 }
 if(kind==='rental-preview'){accountModal=null;render();return;}
 if(kind==='rental-import-paste'){
  const text=$('#m-rental-import-text')?.value||'';
  if(!String(text).trim())throw Error('请先粘贴账号文本，或选择一个 CSV / TXT 文件');
  startRentalImportPreview(text,'粘贴文本');return;
 }
 if(kind==='order-cancel'){const order=state.orders.find(x=>x.id===accountModal.orderId);if(!order)throw Error('订单已不存在');const at=safeNow();const updated=QingchangRentalModel.markUse(QingchangOrderFlow.cancel(order,{reason:$('#cancel-order-reason').value,settle:$('#cancel-order-mode').value==='settle',at}),at);await commitState({...state,orders:state.orders.map(x=>x.id===order.id?updated:x)});accountModal=null;activeOrder=order.id;state.selectedOrderId=order.id;settlementFocus={orderId:order.id,step:3};orderEditingRecord=false;page=updated.status==='待结算'?'settlement':'escort-home';render();toast(updated.status==='待结算'?'已保留取消原因，请核对已有费用':'订单已取消，记录保留且不计收益');return;}
 if(kind==='swap-account')return saveSwapAccount();
 if(kind==='import-review'){
  if(!pendingImport)return;
  const requeueArchivedDuplicates=document.querySelector('[data-import-requeue-archived]')?.checked!==false;
  const result=QingchangAccountImport.applyImport(state,pendingImport,{
   requeueArchivedDuplicates,
   now:safeNow,
   createId:id,
   normalizeSource
  });
  await commitState(result.state);pendingImport=null;accountModal=null;render();
  const requeueText=result.requeued?`，已恢复 ${result.requeued} 个历史账号到工作台`:'';
  toast(`导入已保存：新增 ${result.added} 个账号，更新 ${result.updated} 个账号${requeueText}`);
  return;
 }
 if(kind==='new-account'||kind==='edit-account'){
  const account={owner:$('#m-owner').value.trim(),source:$('#m-source').value,customSource:$('#m-custom')?.value.trim()||'',account:$('#m-account').value.trim(),password:$('#m-password').value,region:$('#m-region').value,note:$('#m-note').value.trim()};
  if(!account.account)throw Error('请填写游戏账号');const next=structuredClone(state);
   const savedId=kind==='new-account'?id():accountModal.id;
   if(kind==='new-account'){Object.assign(account,{id:savedId,createdAt:safeNow(),loginEvents:[],playEvents:[],sample:false});next.accounts.unshift(account);next.workspaceAccountIds.unshift(savedId);}else Object.assign(next.accounts.find(a=>a.id===savedId),account);
   next.demo=false;await commitState(next);accountModal=null;render();
   confirmAfterModal(()=>document.querySelector(`[data-account-row="${CSS.escape(savedId)}"]`));
   toast(kind==='new-account'?'账号已添加':'账号资料已保存');return;
 }
 if(kind==='new-order'){
    const choice=accountModal.orderBillingChoice||document.querySelector('.order-create-billing .qc-billing-choice.is-selected')?.dataset.billingChoice||'coin';
    const basis=choice==='coin'?'cash-items':choice==='asset'?'asset':'';
    const billingMode=choice==='none'?'none':'rental';
    const actualRentalFee=quickNumber($('#m-order-actual-fee')?.value);
    if(choice==='actual'&&!accountModal.createDraft&&(actualRentalFee==null||actualRentalFee<0))throw Error('请填写本单实际租号费；明确不用付也请填 0');
    const suitBillingMode=$('#m-order-suit-mode')?.value==='split'?'split':'suit';
    const commissionRate=qingchangDomain.normalizeCommissionRate($('#m-order-commission')?.value);
    if(commissionRate==null)throw Error('俱乐部抽成应为 0 到 100，最多保留 1 位小数');
    const splitCount=qingchangDomain.normalizeSplitCount(document.querySelector('input[name="order-create-split"]:checked')?.value??accountModal.orderSplitCount);
    const input={name:$('#m-order-name').value,accountName:$('#m-order-account-name').value,billingMode,billingBasis:basis,suitBillingMode,itemCashRule:basis==='cash-items'?'asset-only':'',startBalance:$('#m-order-start-balance')?.value??'',startTotal:$('#m-order-start-total')?.value??'',income:$('#m-order-income').value,commissionRate,splitCount,...(choice==='actual'&&actualRentalFee!=null?{actualRentalFee}:{})};
  const selectedLease=accountModal.rentalLeaseId?rentalLeaseById(accountModal.rentalLeaseId):null;
  const ratioInput=$('#m-order-ratio')?.value??'',ratio=String(ratioInput).trim()?ratioInput:QingchangRentalModel.ratioCoinsToWan(rentalRatioPreset(selectedLease));
   input.coinPerYuan=!['coin','asset'].includes(choice)||ratio===''?'':qingchangDomain.ratioFromWan(ratio);
   for(const p of ['suit','helmet','armor','ammo']){
    const headActive=suitBillingMode==='split'?['helmet','armor'].includes(p):p==='suit';
    const enabled=choice==='coin'&&(p==='ammo'||headActive)&&$('#m-order-'+p+'-used')?.checked===true;
    const preset=rentalPricePreset(selectedLease,p);
    const priceValue=$('#m-order-'+p+'-price')?.value??'',unitValue=$('#m-order-'+p+'-unit')?.value||'';
    input[p+'Unused']=!enabled;
    input[p+'Start']=enabled?$('#m-order-'+p+'-start').value:'';
    input[p+'Price']=enabled?(String(priceValue).trim()?priceValue:preset.price):'';
    input[p+'PriceUnit']=enabled?(unitValue||preset.unit):'';
    input[p+'CashTreatment']=enabled&&basis==='cash-items'?'separate':'';
   }
  const rentalLease=selectedLease&&input.billingMode!=='none'?selectedLease:null;
  if(accountModal.rentalLeaseId&&input.billingMode!=='none'&&!rentalLease)throw Error('选中的租号资料已不存在，请重新选择');
  if(rentalLease){const guard=await rentalGuard(rentalLease,{askExpired:true});if(!guard.ok){if(String(guard.message).startsWith('已取消'))return;throw Error(guard.message);}}
  const at=safeNow();
  const order=QingchangOrderFlow.create(input,{orderId:id(),segmentId:id(),at,start:!accountModal.createDraft});order.segments[0].accountId='';
  const file=$('#m-order-file').files[0];if(file)order.segments[0].beforeShot=await readImage(file);
  if(rentalLease){
    order.segments[0]=QingchangRentalModel.attachLease(order.segments[0],rentalLease,{accountName:input.accountName,startBalance:input.startBalance,startTotal:input.startTotal,coinPerYuan:input.coinPerYuan,itemCashRule:input.itemCashRule,suitBillingMode:input.suitBillingMode,suitStart:input.suitStart,suitEnd:input.suitEnd,suitPrice:input.suitPrice,suitPriceUnit:input.suitPriceUnit,suitUnused:input.suitUnused,suitCashTreatment:input.suitCashTreatment,helmetStart:input.helmetStart,helmetEnd:input.helmetEnd,helmetPrice:input.helmetPrice,helmetPriceUnit:input.helmetPriceUnit,helmetUnused:input.helmetUnused,helmetCashTreatment:input.helmetCashTreatment,armorStart:input.armorStart,armorEnd:input.armorEnd,armorPrice:input.armorPrice,armorPriceUnit:input.armorPriceUnit,armorUnused:input.armorUnused,armorCashTreatment:input.armorCashTreatment,ammoStart:input.ammoStart,ammoEnd:input.ammoEnd,ammoPrice:input.ammoPrice,ammoPriceUnit:input.ammoPriceUnit,ammoUnused:input.ammoUnused,ammoCashTreatment:input.ammoCashTreatment,useStartedAt:order.status==='进行中'?at:''});
  }
   await commitState({...state,demo:false,selectedOrderId:order.id,orders:[order,...state.orders]});activeOrder=order.id;settlementFocus={orderId:order.id,step:1};orderRecordId=order.segments[0].id;orderEditingRecord=false;page='escort-home';accountModal=null;render();
   confirmAfterModal(()=>[
    document.querySelector(`[data-accounting-record="order:${CSS.escape(order.id)}"]`),
    document.querySelector('.workflow-current-account')
   ]);
   toast(order.status==='进行中'?'订单已保存并开始':'草稿已保存，补齐开始信息后即可开始');return;
 }
 if(kind==='checkpoint'){
  const current=accountModal,kindLabel=$('#m-checkpoint-kind').value,file=$('#m-checkpoint-file').files[0],image=file?await readImage(file):'',next=structuredClone(state);
  const order=next.orders.find(o=>o.id===current.orderId),segment=order?.segments.find(x=>x.id===current.segmentId);if(!segment||order.status==='已完成')throw Error('当前订单已变化，请重新打开截图节点');
  segment.checkpoints||=[];segment.checkpoints.push({id:id(),kind:kindLabel,at:safeNow(),image});next.demo=false;await commitState(next);accountModal=null;render();toast('截图节点已保存到本机');return;
 }
 if(kind==='backup'||kind==='restore'){
  const pass=$('#m-backup-password').value;if(kind!=='restore'||!ledgerLoadError)await flushSave();const result=await (kind==='backup'?api.backup(pass):api.restore(pass));if(result.canceled)return;if(kind==='restore'){if(!result.ok)throw Error(result.error);state=result.data;ledgerLoadError='';window.QingchangHighlights.migrate(state);QingchangRentalModel.migrate(state);QingchangQuickLedger.migrate(state);QingchangAccountingLedger.migrate(state);QingchangLoadoutsModel.migrate(state);QingchangWorkflowProgress.migrate(state);await saveNow();shortcutState=await api.shortcutStatus?.()||shortcutState;page=state.role?`${state.role==='打手'?'escort':'streamer'}-home`:'welcome';}
  accountModal=null;render();toast(kind==='backup'?'加密备份已保存':`加密备份已恢复${result.backup?`；恢复前的账本已另存为 ${result.backup}`:''}`);return;
 }
 if(kind==='account-detail'){const a=state.accounts.find(x=>x.id===accountModal.id);accountModal=null;openAccountModal(a);return;}
 if(kind==='setup-guide'){accountModal=null;render();return;}
 if(kind==='rename-session'){
  const name=$('#m-session-name').value.trim();if(!name)throw Error('请填写场次名称');const next=structuredClone(state),session=next.streamSessions.find(x=>x.id===accountModal.id);if(!session)throw Error('场次不存在');session.title=name.slice(0,100);if(next.stream.id===session.id)next.stream.title=session.title;await commitState(next);accountModal=null;render();return;
 }
 if(kind==='clip-edit'){
  const next=structuredClone(state),clip=next.clips.find(x=>x.id===accountModal.id);if(!clip)throw Error('标记不存在');clip.title=$('#m-clip-title').value.trim()||'精彩操作';clip.map=$('#m-clip-map').value.trim();clip.note=$('#m-clip-note').value.trim();await commitState(next);accountModal=null;render();
 }
}

async function saveSwapAccount(){
 const currentModal=accountModal;if(!currentModal||currentModal.busy)return;const order=state.orders.find(x=>x.id===currentModal.orderId),segment=order?.segments.find(x=>x.id===currentModal.segmentId);
 if(!segment||order.status!=='进行中'||QingchangWorkflowProgress.currentSegment(order)!==segment)return toast('当前账号已变化，请关闭后重新换号',true);
 const basis=Object.hasOwn(order,'billingBasis')?(order.billingBasis==='asset'||order.billingBasis==='cash-items'?order.billingBasis:'legacy'):'legacy';
 const suitBillingMode=$('#swap-suit-mode')?.value==='split'?'split':'suit';
 const input={nextName:$('#swap-nextName')?.value??'',nextLogin:$('#swap-nextLogin')?.value??'',nextPassword:$('#swap-nextPassword')?.value??'',nextRatio:$('#swap-nextRatio')?.value??'',coinPerYuan:$('#swap-coinPerYuan')?.value??'',suitBillingMode};
 if(basis==='asset'){input.startTotal=$('#swap-startTotal')?.value??'';input.endTotal=$('#swap-endTotal')?.value??'';input.nextStartTotal=$('#swap-nextStartTotal')?.value??'';}
 else{
  input.startBalance=$('#swap-startBalance')?.value??'';input.endBalance=$('#swap-endBalance')?.value??'';input.nextStart=$('#swap-nextStart')?.value??'';
  for(const prefix of ['suit','helmet','armor','ammo']){
   const headActive=suitBillingMode==='split'?['helmet','armor'].includes(prefix):prefix==='suit';
   input[prefix+'Unused']=prefix!=='ammo'&&!headActive?true:$('#swap-'+prefix+'-unused')?.checked===true;
   for(const suffix of ['Start','End','Price'])input[prefix+suffix]=input[prefix+'Unused']?'':($('#swap-'+prefix+suffix)?.value??'');
   input[prefix+'PriceUnit']=basis==='cash-items'&&!input[prefix+'Unused']?($('#swap-'+prefix+'PriceUnit')?.value||''):'';
   input[prefix+'CashTreatment']=basis==='cash-items'&&!input[prefix+'Unused']?'separate':'';
  }
 }
 input.nextLeaseId=$('#swap-rental-lease')?.value||currentModal.nextLeaseId||'';
 input.saveRental=$('#swap-save-rental')?.checked===true;
 const nextLease=rentalLeaseById(input.nextLeaseId),currentLease=rentalLeaseById(segment.rentalLeaseId||'');
 const currentRatioWan=String(input.coinPerYuan||'').trim()?input.coinPerYuan:QingchangRentalModel.ratioCoinsToWan(firstPositiveSetting(segment.coinPerYuan,currentLease?.defaultCoinPerYuan,state.settings.quick?.defaultCoinPerYuan));
 const nextRatioWan=String(input.nextRatio||'').trim()?input.nextRatio:QingchangRentalModel.ratioCoinsToWan(firstPositiveSetting(nextLease?.defaultCoinPerYuan,state.settings.quick?.defaultCoinPerYuan));
 let result;try{input.coinPerYuan=window.qingchangDomain.ratioFromWan(currentRatioWan);input.nextRatio=window.qingchangDomain.ratioFromWan(nextRatioWan);result=QingchangWorkflowModel.swapAccount(segment,input,basis);}catch(error){return toast(error.message,true);}
 let lease=null,newLease=null;
 const currentIdentity=QingchangRentalModel.segmentIdentity(state,segment);
 if(input.nextLeaseId){
  lease=rentalLeaseById(input.nextLeaseId);
  const guard=await rentalGuard(lease,{ignoreOrderId:order.id,askExpired:true});if(!guard.ok){if(!String(guard.message).startsWith('已取消'))toast(guard.message,true);return;}
  if(QingchangRentalModel.identity(lease)===currentIdentity)return toast('这个账号已经是当前账号；需要重新记录余额时请先完整换号',true);
 }else if(input.saveRental){
  if(!String(input.nextLogin||'').trim())return toast('勾选“保存到租号管理”后需要填写登录账号',true);
  newLease=QingchangRentalModel.leaseFromRow({remark:input.nextName,loginAccount:input.nextLogin,password:input.nextPassword,platform:'',region:'',source:'换号时临时录入'},{now:safeNow(),idFactory:id});
   if(QingchangRentalModel.findDuplicate(state,newLease))return toast('已存在相同登录大区和登录账号的租号资料，请直接从租号管理选择，或修改登录账号',true);
 }
 const file=$('#swap-file').files[0];currentModal.busy=true;const submit=$('[data-act="modal-submit"]');submit.disabled=true;submit.textContent='正在保存…';
 try{
  const image=file?await readImage(file):'';
  if(accountModal!==currentModal)return;
  if(order.status!=='进行中'||QingchangWorkflowProgress.currentSegment(order)!==segment)throw Error('订单状态已变化，请重新换号');
  const at=safeNow(),previous={...result.previous,closedAt:at,useEndedAt:at,checkpoints:[...(segment.checkpoints||[]),{id:id(),kind:'中途换号前',at,image}]};
  const assetIncrease=basis==='asset'&&window.qingchangDomain.coinsDisplayValue(input.endTotal)>window.qingchangDomain.coinsDisplayValue(input.startTotal)&&window.qingchangDomain.actualRentalFee(order)==null;
  let next={...result.next,id:id(),useStartedAt:at,useEndedAt:''};if(image)previous.afterShot=image;
  const nextValues={accountName:input.nextName,coinPerYuan:input.nextRatio,useStartedAt:at,...(basis==='asset'?{startTotal:input.nextStartTotal}:{startBalance:input.nextStart})};
  let rentalLeases=state.rentalLeases||[];
  if(lease)next=QingchangRentalModel.attachLease(next,lease,nextValues);
  if(newLease){newLease.id=id();rentalLeases=[newLease,...rentalLeases];next=QingchangRentalModel.attachLease(next,newLease,nextValues);}
  const nextState={...state,demo:false,selectedOrderId:order.id,rentalLeases,orders:state.orders.map(x=>x.id===order.id?{...x,activeSegmentId:next.id,segments:x.segments.map(s=>s.id===segment.id?previous:s).concat(next)}:x)};
  await commitState(nextState);activeOrder=order.id;if(accountModal===currentModal)accountModal=null;page='escort-home';renderWithMotion();QingchangMotion.confirm('.workflow-current-account');toast(assetIncrease?'已保存换号；本段总资产增加，请填写实际租号费后再结算':(image?'已保存退出余额和截图，切换到下一个账号':'已保存退出余额并切换账号；本次未附截图'),assetIncrease);
 }catch(error){toast(`换号未保存：${error.message}`,true);}
 finally{currentModal.busy=false;if(submit.isConnected){submit.disabled=false;submit.textContent='保存并切换账号';}}
}
async function saveRentalEditModal(){
 const editing=accountModal?.kind==='rental-edit'&&accountModal.id?rentalLeaseById(accountModal.id):null;
 const value=key=>$('#m-rental-'+key)?.value??'';
 const quick=state.settings.quick||{};
 const preset=prefix=>rentalPricePreset(editing,prefix,quick);
 const optionalCoin=(key,label)=>{
  const text=String(value(key)||'').trim();
  if(!text)return {touched:false,value:null};
  const parsed=qingchangDomain.parseAmount(text);
  if(!parsed.ok)throw Error(`${label}${parsed.error.replace(/^[^。]*[。：:]?/,'')}`);
  if(parsed.value==null)throw Error(`请填写有效的${label}`);
  return {touched:true,value:parsed.value};
 };
 const initialHaufcoin=optionalCoin('initial-haufcoin','起租初始哈夫币');
 const initialTotalAsset=optionalCoin('initial-total-asset','初始总资产');
   const platform=value('platform');
   const row={
    remark:value('remark'),loginAccount:value('login'),password:value('password'),platform,region:QingchangRentalModel.logicalRegion(platform,value('region')),source:value('source'),rentedAt:value('rented'),expiresAt:value('expires'),ratio:value('ratio'),
    suitPrice:value('suit-price')||preset('suit').price,suitPriceUnit:value('suit-price')?value('suit-price-unit'):preset('suit').unit,
    helmetPrice:value('helmet-price')||preset('helmet').price,helmetPriceUnit:value('helmet-price')?value('helmet-price-unit'):preset('helmet').unit,
    armorPrice:value('armor-price')||preset('armor').price,armorPriceUnit:value('armor-price')?value('armor-price-unit'):preset('armor').unit,
    ammoPrice:value('ammo-price')||preset('ammo').price,ammoPriceUnit:value('ammo-price')?value('ammo-price-unit'):preset('ammo').unit,
    suitBillingMode:value('suit-mode')==='split'?'split':'suit',
    settlementMode:value('settlement-mode')==='whole'?'whole':'per-order',
    initialHaufcoin:initialHaufcoin.value,
    initialTotalAsset:initialTotalAsset.value,
    note:value('note')
  };
 if(!String(row.ratio).trim()){
  const fallbackRatio=rentalRatioPreset(editing,quick);
  row.ratio=QingchangRentalModel.ratioCoinsToWan(fallbackRatio);
 }
 if(!String(row.loginAccount||'').trim())throw Error('请填写登录账号');
 const candidate=QingchangRentalModel.leaseFromRow(row,{now:safeNow(),idFactory:()=>editing?.id||id()});
 const duplicate=QingchangRentalModel.findDuplicate(state,candidate,{excludeId:editing?.id||''});
 const newRound=$('#m-rental-new-round')?.checked===true;
  if(duplicate&&!newRound)throw Error(`已存在相同登录大区和登录账号的租号资料「${QingchangRentalModel.displayName(duplicate)}」；如确为新一轮租用，请勾选“登记为新一轮租用”`);
 const now=safeNow(),next=structuredClone(state);
 if(editing&&!newRound){
  const item=next.rentalLeases.find(x=>x.id===editing.id);if(!item)throw Error('租号资料已不存在');
  const oldPassword=item.password;
   Object.assign(item,{remark:candidate.remark,loginAccount:candidate.loginAccount,platform:candidate.platform,region:candidate.region,source:candidate.source,rentedAt:candidate.rentedAt,expiresAt:candidate.expiresAt,note:candidate.note,defaultCoinPerYuan:candidate.defaultCoinPerYuan,defaultSuitPrice:candidate.defaultSuitPrice,defaultSuitPriceUnit:candidate.defaultSuitPriceUnit,defaultHelmetPrice:candidate.defaultHelmetPrice,defaultHelmetPriceUnit:candidate.defaultHelmetPriceUnit,defaultArmorPrice:candidate.defaultArmorPrice,defaultArmorPriceUnit:candidate.defaultArmorPriceUnit,defaultAmmoPrice:candidate.defaultAmmoPrice,defaultAmmoPriceUnit:candidate.defaultAmmoPriceUnit,suitBillingMode:candidate.suitBillingMode,settlementMode:candidate.settlementMode,password:row.password?row.password:oldPassword,updatedAt:now},initialHaufcoin.touched?{initialHaufcoin:initialHaufcoin.value}:{},initialTotalAsset.touched?{initialTotalAsset:initialTotalAsset.value}:{});
  rentalSelectedId=item.id;
 }else{
  const newId=id();
  const created={...candidate,id:newId,cycleId:`cycle-${newId}`,createdAt:now,updatedAt:now};
  next.rentalLeases.unshift(created);rentalSelectedId=created.id;
 }
  next.demo=false;await commitState(next);accountModal=null;render();
  confirmAfterModal(()=>document.querySelector(`[data-rental-row="${CSS.escape(rentalSelectedId)}"]`));
  toast(newRound?'已登记为新一轮租用':'租号资料已保存');
}
async function saveRentalImportModal(){
 const rows=readRentalImportRows();
 const result=QingchangRentalModel.applyImport(state,rows,{now:safeNow(),idFactory:id});
 if(!result.ok)throw Error(result.errors[0]||'导入未保存');
 result.state.demo=false;
 await commitState(result.state);pendingRentalImport=null;accountModal=null;render();
 toast(`导入完成：新增 ${result.added} 个，更新 ${result.updated} 个，跳过 ${result.skipped} 行`);
}
async function saveRentalOrderModal(){
 const lease=rentalLeaseById(accountModal?.id);if(!lease)throw Error('租号资料已不存在');
 const mode=$('#m-rental-order-mode')?.value||'new';
 const guard=await rentalGuard(lease,{askExpired:true});if(!guard.ok){if(String(guard.message).startsWith('已取消'))return;throw Error(guard.message);}
 const now=safeNow(),ratioInput=$('#m-rental-order-ratio')?.value??'',ratioWan=String(ratioInput).trim()?ratioInput:QingchangRentalModel.ratioCoinsToWan(rentalRatioPreset(lease));
 let coinPerYuan;try{coinPerYuan=qingchangDomain.ratioFromWan(ratioWan);}catch(error){throw Error(error.message);}
 let order=null;
 if(mode==='existing'){
  order=state.orders.find(x=>x.id===$('#m-rental-order-existing')?.value);
  if(!order)throw Error('请选择要加入的订单');
  if(!['未开始','进行中','已暂停'].includes(order.status))throw Error('这笔订单已经结束使用，请在结算核对中补充记录');
  if(order.status==='已暂停')throw Error('这笔订单已暂停，请先在订单中继续，再换号');
  if(Object.hasOwn(order,'billingBasis')&&!['asset','cash-items'].includes(order.billingBasis))throw Error('目标订单尚未选择计费依据，请先在订单开始页选择');
 }
 const basis=order?(Object.hasOwn(order,'billingBasis')?(order.billingBasis==='asset'||order.billingBasis==='cash-items'?order.billingBasis:'legacy'):'legacy'):($('#m-rental-order-basis')?.value||'');
 if(!['asset','cash-items'].includes(basis)&&basis!=='legacy')throw Error('请选择本单计费依据');
 const startBalance=$('#m-rental-order-start')?.value??'',startTotal=$('#m-rental-order-start-total')?.value??'';
 if(basis==='asset'&&!String(startTotal).trim())throw Error('请填写本次开始总资产');
 if(basis!=='asset'&&!String(startBalance).trim())throw Error('请填写本次开始余额');
  const suitBillingMode=$('#m-rental-suit-mode')?.value==='split'?'split':'suit';
  const finance={startBalance:basis==='asset'?'':startBalance,startTotal:basis==='asset'?startTotal:'',coinPerYuan,itemCashRule:basis==='cash-items'?'asset-only':'',suitBillingMode};
  for(const prefix of ['suit','helmet','armor','ammo']){
   const headActive=suitBillingMode==='split'?['helmet','armor'].includes(prefix):prefix==='suit';
   const used=basis!=='asset'&&(prefix==='ammo'||headActive)&&$(`#m-rental-${prefix}-used`)?.checked===true;
  finance[prefix+'Unused']=!used;
  const suffixValue=suffix=>used?($(`#m-rental-${prefix}-${suffix}`)?.value??''):'';
  const preset=rentalPricePreset(lease,prefix);
  finance[prefix+'Start']=suffixValue('start');finance[prefix+'End']=suffixValue('end');finance[prefix+'Price']=used?(String(suffixValue('price')).trim()?suffixValue('price'):preset.price):'';
  finance[prefix+'PriceUnit']=basis==='cash-items'&&used?(($(`#m-rental-${prefix}-unit`)?.value||'')||preset.unit):'';
  finance[prefix+'CashTreatment']=basis==='cash-items'&&used?'separate':'';
 }
 if(order){
  const current=QingchangWorkflowProgress.currentSegment(order);
  if(current?.rentalLeaseId===lease.id)throw Error('这个账号已经是该订单的当前账号');
  const conflict=QingchangRentalModel.conflictFor(state,lease,{ignoreOrderId:order.id});if(conflict)throw Error(`这个账号正在订单「${conflict.order.name||'未命名订单'}」中使用`);
  if(order.status==='进行中'&&current){
    accountModal=null;openSwapAccount(order.id,{lease,...finance,ratioWan});
   toast('已带入这个号；请先核对当前账号退出余额/总资产，再保存换号');
   return;
  }
  const next=structuredClone(state),target=next.orders.find(x=>x.id===order.id),segment=QingchangRentalModel.attachLease(QingchangOrderFlow.segment({},id()),lease,{...finance,useStartedAt:now});
  target.segments.push(segment);target.activeSegmentId=segment.id;
  if(target.status==='未开始'){
   let advanced=QingchangOrderFlow.advance(target,now);advanced=QingchangRentalModel.markUse(advanced,now);
   next.orders=next.orders.map(x=>x.id===advanced.id?advanced:x);
  }
  next.demo=false;next.selectedOrderId=order.id;
  await commitState(next);activeOrder=order.id;settlementFocus={orderId:order.id,step:2};orderRecordId=segment.id;orderEditingRecord=false;page='escort-home';accountModal=null;renderWithMotion();toast('已加入订单并开始使用这个号');
  return;
 }
  const commissionRate=qingchangDomain.normalizeCommissionRate($('#m-rental-order-commission')?.value);
  if(commissionRate==null)throw Error('俱乐部抽成应为 0 到 100，最多保留 1 位小数');
  const splitCount=qingchangDomain.normalizeSplitCount(document.querySelector('input[name="rental-order-split"]:checked')?.value??accountModal?.splitCount);
  const input={name:$('#m-rental-order-name')?.value||'',accountName:QingchangRentalModel.displayName(lease),billingMode:'rental',billingBasis:basis,startBalance:finance.startBalance,startTotal:finance.startTotal,coinPerYuan,commissionRate,splitCount,income:'',...finance};
 let created=QingchangOrderFlow.create(input,{orderId:id(),segmentId:id(),at:now,start:true});
 created.segments[0]=QingchangRentalModel.attachLease(created.segments[0],lease,{...finance,useStartedAt:now});
 created=QingchangRentalModel.markUse(created,now);
 await commitState({...state,demo:false,selectedOrderId:created.id,orders:[created,...state.orders]});
 activeOrder=created.id;settlementFocus={orderId:created.id,step:2};orderRecordId=created.segments[0].id;orderEditingRecord=false;page='escort-home';accountModal=null;renderWithMotion();toast('订单已保存并开始使用这个号');
}
async function saveRentalLinkModal(){
 const orderId=accountModal?.orderId,segmentId=accountModal?.segmentId,lease=rentalLeaseById($('#m-rental-link-lease')?.value);
 if(!lease)throw Error('请选择一个租号资料');
 if(orderId){const conflict=QingchangRentalModel.conflictFor(state,lease,{ignoreOrderId:orderId});if(conflict)throw Error(`这个租号正在订单「${conflict.order.name||'未命名订单'}」中使用，不能关联到这笔订单`);}
 const next=structuredClone(state),order=next.orders.find(x=>x.id===orderId),segment=order?.segments.find(x=>x.id===segmentId);
 if(!segment)throw Error('订单记录已变化，请重新打开');
 Object.assign(segment,QingchangRentalModel.linkLease(segment,lease,{at:safeNow()}));
 next.demo=false;await commitState(next);accountModal=null;render();toast('已关联租号资料；余额和金额保持原样');
}
let modalSaving=false;
async function saveModal(){
 if(commitBusy||modalSaving)return;modalSaving=true;appRoot.inert=true;
 let failure=null;
 try{await saveModalBody();}catch(error){failure=error;}
 finally{modalSaving=false;appRoot.inert=false;}
 if(failure){
  const message=failure?.message||'操作未完成';
  showModalSaveError(failure);
  toast(message==='这份备份内容不完整，当前账本已保留'?message:'未保存：'+message,true);
 }
}
function readImage(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return reject(new Error('请使用 PNG、JPG 或 WebP 游戏截图'));
    if (file.size > 8 * 1024 * 1024) return reject(new Error('单张截图不能超过 8 MB'));
    const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error('无法读取截图'));reader.readAsDataURL(file);
  });
}

function cropHaufcoinBalance(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const width = image.naturalWidth, height = image.naturalHeight;
      if (width < 400 || height < 225) return reject(new Error('截图尺寸太小，无法定位哈夫币余额'));
      const cropWidth = Math.round(width * 0.05625), cropHeight = Math.round(height * 0.0463);
      const canvas = document.createElement('canvas');
      canvas.width = cropWidth * 3; canvas.height = cropHeight * 3;
      const context = canvas.getContext('2d');
      context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high';
      context.drawImage(image, Math.round(width * 0.78125), Math.round(height * 0.02778), cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/png').split(',')[1]);
    };
    image.onerror = () => reject(new Error('无法读取截图中的余额区域'));
    image.src = dataUrl;
  });
}
async function suggestHaufcoinBalance(dataUrl) {
  const rawText = await api.ocrBalance(await cropHaufcoinBalance(dataUrl));
  return window.qingchangDomain.parseOcrCoins(rawText);
}
function verifyHaufcoinIcon(dataUrl, ocr) {
  return new Promise(resolve => {
    if (!ocr || ocr.ok !== true || !ocr.box) { resolve(ocr || { ok: false, reason: '这张截图没读出结果' }); return; }
    const image = new Image();
    image.onload = () => {
      try {
        const height = Math.max(8, Number(ocr.box.height) || 24);
        const x0 = Math.max(0, Math.round(ocr.box.x - height * 2.2));
        const x1 = Math.min(image.naturalWidth, Math.round(ocr.box.x - height * 0.15));
        const y0 = Math.max(0, Math.round(ocr.box.y - height * 0.35));
        const y1 = Math.min(image.naturalHeight, Math.round(ocr.box.y + height * 1.35));
        if (x1 <= x0 || y1 <= y0) { resolve({ ...ocr, ok: false, value: null, candidateValue: ocr.value, candidateText: ocr.valueText || '', icon: 'unknown', reason: '无法定位货币图标区域，请核对原图' }); return; }
        const canvas = document.createElement('canvas');
        canvas.width = 64; canvas.height = 32;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        context.drawImage(image, x0, y0, x1 - x0, y1 - y0, 0, 0, canvas.width, canvas.height);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let silver = 0, gold = 0;
        for (let index = 0; index < pixels.length; index += 4) {
          const r = pixels[index], g = pixels[index + 1], b = pixels[index + 2], alpha = pixels[index + 3];
          if (alpha < 80) continue;
          const max = Math.max(r, g, b), min = Math.min(r, g, b);
          if (max < 70) continue;
          const saturation = (max - min) / max;
          if (saturation < 0.2 && max > 110) silver += 1;
          if (r > 135 && g > 85 && b < 125 && r - b > 40 && saturation > 0.22) gold += 1;
        }
        if (gold >= 18 && gold > silver * 0.6) {
          resolve({ ...ocr, ok: false, icon: 'gold', value: null, candidateValue: ocr.value, candidateText: ocr.valueText || '', reason: '图片里是金色三角券，不是哈夫币。请对照截图填写左侧哈夫币余额。' });
          return;
        }
        if (silver >= 18 && silver > gold * 1.5) { resolve({ ...ocr, icon: 'silver' }); return; }
        resolve({ ...ocr, ok: false, icon: 'unknown', value: null, candidateValue: ocr.value, candidateText: ocr.valueText || '', reason: ocr.reason || '未检测到银色哈夫币图标，可能不是哈夫币页面；请切换页面或核对原图' });
      } catch (_) { resolve({ ...ocr, ok: false, icon: 'unknown', value: null, candidateValue: ocr.value, candidateText: ocr.valueText || '', reason: '无法读取截图中的货币图标，请核对原图' }); }
    };
    image.onerror = () => resolve({ ...ocr, ok: false, icon: 'unknown', value: null, candidateValue: ocr.value, candidateText: ocr.valueText || '', reason: '无法读取截图中的货币图标，请核对原图' });
    image.src = dataUrl;
  });
}
window.__qingchangVerifyHaufcoinIcon = verifyHaufcoinIcon;
async function startWorkflowSession({windowVisible=true,source='manual',requestId=''}={}){
 if(state.stream.active||commitBusy||modalSaving)return;
 const current=workflowPreparation.status();
 const currentGate=QingchangWorkflowModel.startSessionGate({...current,windowVisible});
 if(currentGate.deferToVisibleWindow){
  quickTrace(requestId,'workflow-start-deferred',{source,windowVisible,preparedAt:current.preparedAt||null,pending:currentGate.summary.pending,message:'请打开轻场确认开始计时',streamActive:state.stream.active});
  quickNotify('开始直播计时','请打开轻场确认开始计时',{tone:'warn',kind:'session',beep:true});
  return;
 }
 await workflowPreparation.refreshReadiness();
 const checks=workflowPreparation.status();if(checks.busy||checks.cleanupBusy){toast('准备或收尾仍在进行，请稍候再开始本场计时',true);return;}const summary=QingchangWorkflowModel.preparationSummary(checks.items);
 const gate=QingchangWorkflowModel.startSessionGate({...checks,windowVisible});
 if(gate.deferToVisibleWindow){
  quickTrace(requestId,'workflow-start-deferred',{source,windowVisible,preparedAt:checks.preparedAt||null,pending:gate.summary.pending,message:'请打开轻场确认开始计时',streamActive:state.stream.active});
  quickNotify('开始直播计时','请打开轻场确认开始计时',{tone:'warn',kind:'session',beep:true});
  return;
 }
 if(gate.needsConfirmation&&!await window.QingchangDialogs.confirm({
  title:'现在开始计时？',
  message:'请先在直播软件确认已经开播。当前准备还有未完成项；继续只会开始本场计时，不会把这些准备项标记为通过。',
  confirmLabel:'开始计时',
  cancelLabel:'暂不开始'
 }))return;
 return toggleStream();
}
function autoRecordingFailure(result){
 if(result?.code==='audio-confirm-required')return '开始前还没确认会录到全部系统播放声音。请打开轻场，到“对局录屏”确认后再开始';
 return recordingResultError(result).replace(/[。；]+$/,'')||'录屏没有开始';
}
function workflowSessionCaptureSummary({record=false,capture=false}={}){
  if(record&&capture)return '本场将：录制回放 + 采集弹幕与人气，下播后一起复盘';
  if(capture)return '本场将：不录回放，仅采集弹幕与人气（最省硬盘）';
  if(record)return '本场将：仅录制直播回放，不采集弹幕数据';
  return '本场仅计时，不录回放也不采数据';
}
function refreshWorkflowSessionCapture(){
  const root=document.querySelector('.workflow-session-capture');
  if(!root)return;
  const record=root.querySelector('[data-workflow-record-setting="autoWithStream"]')?.checked===true;
  const capture=root.querySelector('[data-workflow-record-setting="captureEnabled"]')?.checked===true;
  for(const input of root.querySelectorAll('[data-workflow-record-setting]')){
    const text=input.closest('.settings-switch')?.querySelector('.settings-switch-text');
    if(text)text.textContent=input.checked?'开启':'关闭';
  }
  const room=root.querySelector('[data-workflow-stream-room]');
  if(room)room.closest('.workflow-stream-room').hidden=!capture;
  const summary=root.querySelector('[data-workflow-session-capture-summary]');
  if(summary)summary.textContent=workflowSessionCaptureSummary({record,capture});
}
async function saveWorkflowStreamRoom(raw){
  const input=document.querySelector('[data-workflow-stream-room]');
  const room=window.QingchangDouyinLiveModel.normalizeRoom(raw);
  if(input){
    input.setAttribute('aria-invalid',room.ok?'false':'true');
    const help=input.closest('.workflow-stream-room')?.querySelector('[data-workflow-room-help]');
    if(help)help.textContent=room.ok?`直播间号 ${room.roomId}`:room.error;
  }
  if(!room.ok)return {ok:false,error:room.error};
  const nextSettings=window.QingchangDouyinLiveModel.normalizeSettings({
    ...(state.settings.streamReview||{}),
    roomUrl:String(raw||'').trim(),
    roomId:room.roomId,
    captureEnabled:true
  });
  const next={...state,settings:{...state.settings,streamReview:nextSettings}};
  await commitState(next);
  if(state.stream.active)await startDouyinCaptureForSession(state.stream);
  return {ok:true};
}
async function saveHighlightStreamRoom(raw){
  const input=document.querySelector('[data-highlight-room-url]');
  const room=window.QingchangDouyinLiveModel.normalizeRoom(raw);
  if(input){
    input.setAttribute('aria-invalid',room.ok?'false':'true');
    const help=input.closest('label')?.querySelector('[data-highlight-room-help]');
    if(help)help.textContent=room.ok?`直播间号 ${room.roomId}`:room.error;
  }
  if(!room.ok)return {ok:false,error:room.error};
  const current=window.QingchangDouyinLiveModel.normalizeSettings(state.settings.streamReview);
  const nextSettings=window.QingchangDouyinLiveModel.normalizeSettings({
    ...current,
    roomUrl:String(raw||'').trim(),
    roomId:room.roomId
  });
  await commitState({...state,settings:{...state.settings,streamReview:nextSettings}});
  if(state.stream.active&&nextSettings.captureEnabled)await startDouyinCaptureForSession(state.stream);
  return {ok:true};
}
async function startAutoRecordingForSession(sessionId){
 const phase=recordingStatus?.phase||'idle';
 if(!QingchangRecordingModel.canStart(phase)){
  if(!['recording','starting','saving'].includes(phase))toast('本场计时已开始，但录屏没开：当前无法开始录像。需要时请手动开始录屏。',true);
  return false;
 }
 try{
  const result=await api.startRecording();
  applyRecordingStatus(result);
  if(result?.ok!==true){
   toast(`本场计时已开始，但录屏没开：${autoRecordingFailure(result)}。进游戏后可以按录屏快捷键手动开始。`,true,false,6000);
   return false;
  }
  const next=structuredClone(state),session=next.streamSessions?.find(item=>item.id===sessionId);
  if(session){
   session.recordingAutoStarted=true;
   try{await commitState(next);}
   catch(error){toast(`录屏已经开始，但“本场自动录制”没记下来。下播时请手动结束录像：${error.message}`,true,false,6000);return true;}
  }
  toast('本场计时已开始，录屏也开始了');
  return true;
 }catch(error){
  toast(`本场计时已开始，但录屏没开：${quickErrorMessage(error)}。需要时请手动开始录屏。`,true,false,6000);
  return false;
 }
}
async function toggleStream() {
 if(commitBusy||modalSaving)return;
 const H=window.QingchangHighlights,next=structuredClone(state),stopping=!!state.stream.active;
 const stoppedSessionId=stopping?String(state.stream.id||''):'';
 const reviewAction=stoppedSessionId?{label:'打开复盘',onClick:()=>openStreamReview(stoppedSessionId)}:null;
 let autoStop=false,reviewGenerated=false;
 try{
  if(stopping){
   const session=next.streamSessions?.find(item=>item.id===next.stream.id);
   autoStop=QingchangStreamReview.autoStopNeeded(session);
   QingchangWorkflowProgress.capture(QingchangWorkflowModel.currentSession(next),monitorStatus?.alerts);H.stop(next);
  }else{
   const session=H.start(next,id());
   session.recordingAutoStarted=false;
  }
  next.demo=false;
  await commitState(next);
  if(stopping){
   await stopDouyinCaptureForSession();
   reviewGenerated=true;
  }
  workflowPhase=stopping?'wrap':'live';recoveredSession=false;
  if(stopping)workflowPreparation?.cleanup().catch(error=>toast(error.message,true));
  render();
  if(stopping){
   const reviewText=reviewGenerated?'，这场的复盘已生成':'';
   toast(autoStop?`正在结束计时并保存本场录像${reviewText}…`:`本场计时已结束${reviewText}`,false,false,autoStop?3400:8000,autoStop?null:reviewAction);
   if(autoStop&&['starting','recording','saving'].includes(recordingStatus?.phase||'')){
    const result=await api.stopRecording();
    applyRecordingStatus(result);
    const error=recordingResultError(result);
    toast(error?`计时已结束，但录像没保存成功：${error}${reviewText}`:`本场计时和录像都已保存${reviewText}`,!!error,false,8000,reviewAction);
   }else if(autoStop){
    toast(`本场计时已结束。录像已经不在录制中，不需要再保存${reviewText}。`,false,false,8000,reviewAction);
   }
  }else{
   const settings=QingchangRecordingModel.normalizeSettings(next.settings.recording);
   if(settings.autoWithStream&&QingchangStreamReview.autoStartAllowed(settings,recordingStatus?.phase||'idle'))await startAutoRecordingForSession(next.stream.id);
   else toast('新场次已保存，开始计时');
   startDouyinCaptureForSession(next.stream).catch(()=>{});
  }
 }catch(error){toast('场次未保存：'+error.message,true);}
}
async function markHighlight() {
 if(commitBusy||modalSaving)return;try{const next=structuredClone(state);window.QingchangHighlights.mark(next,id());next.demo=false;await commitState(next);render();toast('精彩标记已保存');}catch(error){toast(error.message,true);}
}
async function exportHighlights(){
 const session=window.QingchangHighlights.selected(state);if(!session)return;
 const format=$('#highlight-export-format').value;
 try{await flushSave();const result=await api.exportHighlights(session.id,format);if(!result.canceled)toast(`已导出本场 ${result.count} 个标记`);}catch(error){toast(`导出失败：${error.message}`,true);}
}
async function advanceOrder(orderId) {
 if(commitBusy||modalSaving)return;const order=state.orders.find(o=>o.id===orderId);if(!order||QingchangOrderFlow.terminal(order))return;
 if(orderScreenshotPending)return toast('截图正在读取，请完成后再结束或结算',true);
 if(order.status==='未开始'){
  const segment=QingchangWorkflowProgress.currentSegment(order);
  if(segment?.rentalLeaseId){const lease=rentalLeaseById(segment.rentalLeaseId);const guard=await rentalGuard(lease,{askExpired:true});if(!guard.ok){if(!String(guard.message).startsWith('已取消'))toast(guard.message,true);return;}}
  const issue=QingchangWorkflowProgress.startIssue(order);if(issue){await showOrderStage(order.id,1,{recordId:segment?.id,field:issue.includes('备注')?'accountName':issue.includes('余额')?'startBalance':'coinPerYuan'});toast(issue,true);return;}
 }
 if(order.status==='待结算'&&!validateSettlement(order))return;
 try{const at=safeNow();const updated=QingchangRentalModel.markUse(QingchangOrderFlow.advance(order,at),at);if(QingchangOrderFlow.settled(updated))updated.rentalBooking=QingchangAccountingLedger.orderRentalBooking(state,updated);await commitState({...state,demo:false,selectedOrderId:order.id,orders:state.orders.map(o=>o.id===orderId?updated:o)});if(updated.status==='已完成')trackTelemetry('order_settle');settlementErrors=[];activeOrder=order.id;orderEditingRecord=false;orderRecordId='';settlementFocus={orderId:order.id,step:updated.status==='进行中'?2:3};page=updated.status==='进行中'?'escort-home':'settlement';renderWithMotion();window.scrollTo(0,0);toast(updated.status==='进行中'?'订单已保存并开始':updated.status==='待结算'?'已结束使用，请核对收入与费用':'结算已保存，已计入净收入');}catch(error){toast('订单未完成保存：'+error.message,true);}
}
function importCSV(text, fileName) {
  try{
   const prepared=QingchangAccountImport.prepareImport(text,state.accounts,state.workspaceAccountIds);
   const duplicates=prepared.duplicateMatches;
   const archived=duplicates.filter(match=>!match.inWorkspace);
   const labels=prepared.fieldLabels;
   const detected=Object.entries(prepared.col).filter(([,index])=>index>=0).map(([field])=>`${labels[field]}=${prepared.matchedHeaders[field]}`).join(' · ');
   const duplicateRows=duplicates.length?`<div class="sub-card" style="margin-top:12px"><h3>检测到 ${duplicates.length} 个已存在账号</h3><div style="max-height:240px;overflow:auto">${duplicates.map(match=>{const old=state.accounts.find(account=>account.id===match.accountId);const activity=QingchangAccountActivity.status(old);return `<div style="padding:9px 0;border-bottom:1px solid var(--line);font-size:12px"><b>${esc(old?.owner||match.item.owner||'未填写号主')}</b> · ${esc(old?.account||match.item.account)}<span style="float:right;color:#8b98a9">${match.inWorkspace?'已在本周工作台':'历史账号'}</span><div style="margin-top:5px;color:#63748b">本周已上号 ${activity.logins} 次 · 本周已打过 ${activity.plays} 次 · 历史：上号 ${match.loginEventCount} 次 / 打过 ${match.playEventCount} 次</div></div>`;}).join('')}</div></div>`:'<div class="notice green" style="margin-top:12px">没有发现与已有档案重复的账号。</div>';
   const requeueMarkup=archived.length?`<label style="display:flex;align-items:flex-start;gap:9px;margin-top:12px;line-height:1.7"><input id="import-requeue-archived" data-import-requeue-archived type="checkbox" checked><span>将这 ${archived.length} 个已存在的历史账号重新加入本周工作台名单（保留全部上号/打过记录）</span></label>`:'';
   pendingImport={...prepared,fileName};accountModal={kind:'import-review',wide:true};
   modal('导入名单前检查',`<div class="notice"><strong>${esc(fileName)}</strong><br>将新增 ${prepared.freshItems.length} 个账号并加入本周工作台；已有 ${duplicates.length} 个账号会按本次问卷补充资料。</div><div class="sub-card" style="margin-top:12px"><h3>自动识别列</h3><p style="margin:6px 0 0;line-height:1.8">识别列：${esc(detected||'未识别到可用列')}</p></div>${duplicateRows}${requeueMarkup}<div class="notice" style="margin-top:12px">重复账号的档案 ID、上号历史、打过历史和本周安排会保留。新表中为空的号主、密码、备注、来源或分区不会覆盖旧值；账号比对会忽略大小写、空白、全角空格、零宽字符和 Excel 前导单引号。</div>`,'确认导入');
  }catch(error){toast(error.message,true);}
}
async function deleteAccount(accountId) {
 const a=state.accounts.find(x=>x.id===accountId);if(!a)return;
 if(!await window.QingchangDialogs.confirm({
  title:'删除这个账号档案？',
  message:`将删除「${a.owner||a.account}」的账号档案、上号和打过历史，以及它在本地资料中的记录。`,
  confirmLabel:'删除账号',
  cancelLabel:'取消',
  danger:true
 }))return;
 state.accounts=state.accounts.filter(x=>x.id!==accountId);state.workspaceAccountIds=state.workspaceAccountIds.filter(x=>x!==accountId);persist();render();toast('账号档案已删除');
}
async function accountEvent(accountId, type) {
 const next=structuredClone(state),a=next.accounts.find(x=>x.id===accountId);if(!a)return;
 const key=type==='login'?'loginEvents':'playEvents',record={id:id(),at:safeNow(),week:weekKey()};a[key]||=[];a[key].push(record);next.demo=false;
 try{
  await commitState(next);
  render();
  toast(type==='login'?'已记录本周上号':'已记录本周打过',false,false,5000,{
   label:'撤销',
   onClick:async()=>{
    const undo=structuredClone(state),account=undo.accounts.find(item=>item.id===accountId);
    if(!account)return;
     if(!QingchangAccountActivity.removeEvent(account,type==='login'?'login':'play',record.id))return;
    undo.demo=false;
    await commitState(undo);
    render();
     confirmAfterModal(()=>document.querySelector(`[data-account-row="${CSS.escape(accountId)}"]`));
    toast(type==='login'?'已撤销这次上号记录':'已撤销这次打过记录');
   }
  });
 }catch(error){toast('记录未保存：'+error.message,true);}
}

let roleEntering=false;
async function onClick(event) {
  if(commitBusy||modalSaving)return;
  const target=event.target.closest('[data-act],[data-nav],[data-role],[data-role-enter],[data-filter],[data-recording-viewer-backdrop]');if(!target)return;
  if(target.hasAttribute('data-recording-viewer-backdrop')){if(event.target===target)closeRecordingViewer();return;}
  if(orderScreenshotPending&&target.dataset.act)return toast('截图正在读取，完成后即可继续此操作',true);
  if(orderCorrection&&(target.dataset.nav||target.dataset.role||target.dataset.roleEnter||target.dataset.act==='workflow-tool')){toast('请先保存或放弃结算更正',true);return;}
  if(shortcutBinder&&(target.dataset.nav||target.dataset.role||target.dataset.roleEnter))await cancelShortcutBinding({renderNow:false});
  if(target.dataset.nav==='highlights')return openWorkflowTool('highlights');
  if(target.dataset.nav==='tools'){rememberToolControls();toolOrigin=null;delete state.settings.toolTask;persist();}
  if(target.dataset.nav){
    const nav=target.dataset.nav;
    recordingPrimaryNav=nav==='recording';
    const settingsTab=target.dataset.settingsTab;
    if(nav==='recording'){
      const wasHighlight=recordingSubpage==='highlight';
      recordingSubpage='recordings';
      if(page===nav&&wasHighlight)return renderWithMotion('.q-content',{axis:'x',direction:-1,distance:10});
    }
    if(page===nav){if(settingsTab){QingchangSettingsPage.setTab(settingsTab,state.role);await refreshStorageStatus();renderWithMotion('.settings-page');}return;}
    if(nav==='accounts'){accountReturnPage=state.role==='打手'?'escort-home':'streamer-home';accountSelectedId='';}
    if(nav==='rental')rentalSelectedId='';
    if(nav!=='escort-home')quickRetake=null;
    page=nav;
    if(page==='settings'){QingchangSettingsPage.setTab(settingsTab||QingchangSettingsPage.getTab(),state.role);await refreshStorageStatus();}
    else if(page==='escort-home'||page==='recording')await refreshStorageStatus();
    if(page==='streamer-home')await workflowPreparation.refreshReadiness();
    renderWithMotion();
    return;
  }
  if(target.dataset.role){quickRetake=null;state.role=target.dataset.role;workflowPhase='';optimizationDiagnosis=null;page=`${state.role==='打手'?'escort':'streamer'}-home`;QingchangSettingsPage.ensureRole(state.role);persist();if(page==='escort-home')await refreshStorageStatus();renderWithMotion();return;}
  if(target.dataset.roleEnter){
    if(roleEntering)return;roleEntering=true;
    try{
      if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches&&target.animate){
        await Promise.race([target.animate([{transform:'translateY(-3px) scale(1)',backgroundColor:'#ffffff'},{transform:'translateY(0) scale(.985)',backgroundColor:'#f2f6ff'}],{duration:120,easing:'ease-out',fill:'forwards'}).finished.catch(()=>{}),new Promise(resolve=>setTimeout(resolve,160))]);
      }
      quickRetake=null;state.role=target.dataset.roleEnter;workflowPhase='';optimizationDiagnosis=null;page=`${state.role==='打手'?'escort':'streamer'}-home`;QingchangSettingsPage.ensureRole(state.role);persist();if(page==='escort-home')await refreshStorageStatus();renderWithMotion();
    }finally{roleEntering=false;}
    return;
  }
  if(target.dataset.act==='tools-category'){currentToolsView().category=target.dataset.category;renderWithMotion('.tools-directory');return;}
  if(target.dataset.act==='tools-reset'){Object.assign(currentToolsView(),{category:'all',search:''});render();$('#tools-search')?.focus();return;}
  if(target.dataset.filter){state.settings.setup.filter=target.dataset.filter;persist();render();return;}
  const act=target.dataset.act;
  if(act==='open-update-modal'){openUpdateModal(target);return;}
  if(act==='update-later'){
    dismissedUpdateVersion=String(updaterStatus.availableVersion||'');
    await closeAccountModal({skipUpdateDismiss:true});
    return;
  }
  if(act==='update-background-download'){await closeAccountModal({skipUpdateDismiss:true});return;}
  if(act==='stream-review'){await openStreamReview(target.dataset.id);return;}
  if(act==='stream-review-back'){streamReviewData=null;streamReviewError='';streamReviewSessionId='';page='highlights';renderWithMotion('.highlight-session-card');return;}
  if(act==='stream-review-auto-recording'){
   page='recording';
   await refreshStorageStatus();
   renderWithMotion('.recording-page');
   const toggle=document.querySelector('[data-recording-setting="autoWithStream"]');
   toggle?.closest('.recording-setting-row')?.scrollIntoView({block:'center',behavior:'smooth'});
   toggle?.focus({preventScroll:true});
   return;
  }
  if(act?.startsWith('stats-')){return statsAction(act,target);}
  if(act==='shortcut-capture'){await startShortcutBinding(target.dataset.action||'');return;}
  if(act==='shortcut-capture-cancel'){await cancelShortcutBinding();return;}
  if(act==='shortcut-bind-save'){await saveShortcutBinding(!!shortcutBinder?.conflict);return;}
  if(act==='shortcut-unbind'){await unbindShortcutAction(shortcutBinder?.action||target.dataset.action);return;}
  if(act==='settings-tab'&&shortcutBinder)await cancelShortcutBinding({renderNow:false});
  if(act?.startsWith('highlight-')){try{return await highlightCutAction(act,target);}catch(error){toast(quickErrorMessage(error),true);return;}}
  if(act?.startsWith('recording-')){try{return await recordingAction(act,target);}catch(error){toast(error.message,true);return;}}
  if(act?.startsWith('quick-')){try{return await quickAction(act,target);}catch(error){toast(error.message,true);return;}}
  if(act==='account-view'){accountView=target.dataset.view;accountSelectedId='';renderWithMotion('.account-workspace');return;}
  if(act==='account-detail-tab'){accountDetailTab=target.dataset.tab;renderWithMotion('.account-workspace');return;}
  if(act==='account-close-detail'){const oldId=accountSelectedId;accountSelectedId='';render();[...document.querySelectorAll('.account-owner')].find(n=>n.dataset.id===oldId)?.focus({preventScroll:true});return;}
  if(act==='account-reset-filter'){accountView='all';accountSearch='';accountSelectedId='';render();return;}
  if(act==='account-return'){page=accountReturnPage;renderWithMotion();return;}
  if(act==='account-edit'){const account=state.accounts.find(a=>a.id===target.dataset.id);if(account)openAccountModal(account);return;}
  if(act==='unschedule-account'||act==='schedule-account'){
   const next=structuredClone(state);if(!next.accounts.some(a=>a.id===target.dataset.id))return;
   next.workspaceAccountIds=act==='unschedule-account'?next.workspaceAccountIds.filter(x=>x!==target.dataset.id):[target.dataset.id,...next.workspaceAccountIds.filter(x=>x!==target.dataset.id)];
   try{await commitState(next);render();toast(act==='unschedule-account'?'已移出名单，账号资料与历史保留':'已加入本周工作台名单');}catch(error){toast('名单未保存：'+error.message,true);}return;
  }

  if(commitBusy)return;
  if(act==='accounting-new-expense'){openAccountingExpenseEditor();return;}
  if(act==='accounting-expense-edit'){openAccountingExpenseEditor(target.dataset.id||'');return;}
  if(act==='accounting-expense-delete'){
   const index=state.accountingExpenses.findIndex(item=>item.id===target.dataset.id);
   if(index<0)return toast('这条独立支出已经不存在',true);
   const record=structuredClone(state.accountingExpenses[index]);
   if(!await window.QingchangDialogs.confirm({
    title:'删除这条独立支出？',
    message:`删除「${record.note||'独立支出'}」后，日、周、月汇总会立即重新计算。`,
    confirmLabel:'删除支出',
    cancelLabel:'取消',
    danger:true
   }))return;
   const next=structuredClone(state);
   next.accountingExpenses.splice(index,1);next.demo=false;
   await commitState(next);render();
   let undoAvailable=true;
   toast('独立支出已删除，相关汇总已更新',false,true,10000,{label:'撤销',onClick:async()=>{
    if(!undoAvailable)return;
    undoAvailable=false;
    const restored=structuredClone(state);
    restored.accountingExpenses.splice(Math.min(index,restored.accountingExpenses.length),0,record);
    restored.demo=false;
     await commitState(restored);render();
     confirmAfterModal(()=>[
      document.querySelector(`[data-accounting-expense="${CSS.escape(record.id)}"]`),
      document.querySelector(`[data-accounting-record="${CSS.escape(record.kind+':'+record.id)}"]`)
     ]);
     toast('已恢复独立支出');
   }});
   return;
  }
  try{if(await releaseAction(act))return;}catch(error){toast(error.message,true);return;}
  try{if(await rentalAction(act,target))return;}catch(error){toast(error.message,true);return;}
  if(orderCorrection&&['switch-home','new-order','edit-order'].includes(act)&&!['edit-order'].includes(act)){toast('请先保存或放弃结算更正',true);return;}
  if(act==='tool-return')return returnFromTool();
  if(act==='handoff-confirm')return confirmOutputHandoff(target.dataset.kind);
  if(act?.startsWith('repair-'))return frameRepairPage.action(act,target);
  if(act?.startsWith('order-')){try{return await orderAction(act,target);}catch(error){toast('操作未完成：'+error.message,true);return;}}
  if(act?.startsWith('workflow-'))return workflowAction(act,target);
  if(act==='preflight-tab')return openWorkflowTool(({plan:'setup',filters:'filters',sound:'sound',network:'network'})[target.dataset.tool]);
  if(act?.startsWith('stream-filter-'))return streamFilterPage.action(act,target);
  if(act?.startsWith('preflight-'))return preflightPage.action(act);
  if(act?.startsWith('performance-'))return performancePage.action(act,target);
  if(act==='export-highlights')return exportHighlights();
  if(act==='rename-session'){const session=window.QingchangHighlights.selected(state);if(!session)return;accountModal={kind:'rename-session',id:session.id};return modal('重命名直播场次',`<div class="field"><label>场次名称</label><input id="m-session-name" maxlength="100" value="${esc(session.title)}"></div>`);}
  if(act==='delete-clip'){
   if(await window.QingchangDialogs.confirm({
    title:'删除这个精彩时刻标记？',
    message:'只会删除这一个时间节点，不会影响直播场次和其他标记。',
    confirmLabel:'删除标记',
    cancelLabel:'取消',
    danger:true
   })){state.clips=state.clips.filter(x=>x.id!==target.dataset.id);persist();render();toast('精彩时刻标记已删除');}
   return;
  }
  if(act==='focus-clip'){document.getElementById('clip-'+target.dataset.id)?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'center'});return;}

  if(act==='mute-monitor-alerts'){try{monitorStatus=await api.muteMonitorAlerts(!(monitorStatus?.alerts?.mutedUntil>Date.now()));updateMonitorAlertSummary();}catch(error){toast(error.message,true);}return;}
  if(act==='install-monitor-sensors'){
    const accepted=await confirmSystemChange('安装 CPU 传感器驱动', [
      '将打开轻场随附并校验过的 PawnIO 官方安装程序。',
      '驱动安装可能要求管理员权限并修改系统组件；请先保存其他程序中的工作。',
      '安装完成后需重新读取传感器；未使用管理员权限时可能需要重新打开轻场。'
    ], '打开安装程序');
    if(!accepted)return;
    try{await api.installMonitorSensors();toast('已打开官方 PawnIO 安装程序，完成后点击“重新读取传感器”；未使用管理员权限时需重开轻场');}catch(error){toast(error.message,true);}return;
  }
  if(['refresh-monitor','start-monitor','stop-monitor','save-monitor','probe-monitor','retry-frame-monitor'].includes(act))return monitorAction(act);
  if(act==='maintenance-view'){if(maintenanceView===target.dataset.view)return;maintenanceView=target.dataset.view;renderWithMotion('.background-workspace, .cache-workspace, .maintenance-nav + .card');return;}
  if(act==='optimization-tab'){
    if(target.dataset.tab==='rollback'){
      page='optimize';optimizationEntry='optimize';optimizationTab='rollback';renderWithMotion('.tool-workspace',{axis:'x',direction:1,distance:10});loadRollbackCenter();return;
    }
    return openWorkflowTool(target.dataset.tab==='overview'?'optimize':target.dataset.tab);
  }
  if(act==='pc-checkup-run')return runPcCheckup();
  if(act==='pc-checkup-action')return handlePcCheckupTarget(target.dataset.target||'',target.dataset.checkupId||'',target);
  if(act==='game-session-stop')return stopGameSession(target);
  if(act==='game-session-choose-background'){page='optimize';optimizationEntry='optimize';optimizationTab='maintenance';maintenanceView='background';render();refreshMaintenance();return;}
  if(act==='nvidia-vibrance-preset')return chooseNvidiaVibrance(Number(target.dataset.value),target);
  if(act==='nvidia-vibrance-preview')return toggleNvidiaVibrancePreview(target);
  if(act==='nvidia-preset-choice')return chooseNvidiaPreset(target.dataset.value||'');
  if(act==='nvidia-model-choice')return chooseNvidiaModel(target.dataset.value||'');
  if(act==='nvidia-dlaa-toggle')return toggleNvidiaDlaa();
  if(act==='detect-nvidia-game')return ensureNvidiaDlssDetection(true);
  if(act==='apply-nvidia-preset')return applyNvidiaPreset(target);
  if(act==='restore-nvidia-preset')return restoreNvidiaPreset(target);
  if(act==='recheck-nvidia-preset')return recheckNvidiaPreset(target);
  if(act==='rollback-refresh')return loadRollbackCenter();
  if(act==='rollback-restore')return restoreRollbackItem(target.dataset.id||'',target);
  if(act==='rollback-restore-system')return restoreAllOptimization();
  if(act==='refresh-maintenance')return refreshMaintenance();
  if(['start-background','stop-background','clean-memory','select-maintenance-game','inspect-cache','backup-cache','restore-cache'].includes(act))return maintenanceAction(act,target.dataset.id);
  if(act==='modal-back'){if(event.target===target&&!accountModal?.busy)await closeAccountModal();return;}
  if(act==='close-modal'){if(accountModal?.busy)return;await closeAccountModal();return;}
  if(act==='modal-submit'){if(accountModal?.kind==='quick-entry')accountModal.saveAsDraft=false;return saveModal();}
  if(act==='new-account')return openAccountModal();
  if(act==='new-order')return openNewOrder();
  if(act==='clear-week'){
   if(await window.QingchangDialogs.confirm({
    title:'清空本周工作台名单？',
    message:'只清空当前工作台列表。账号密码、上号和打过历史都会保留。',
    confirmLabel:'清空本周名单',
    cancelLabel:'取消',
    danger:true
   })){
    try{await commitState({...state,workspaceAccountIds:[],workspaceWeek:weekKey()});render();toast('本周工作台已清空，账号档案与历史仍保留');}
    catch(error){toast('名单未清空：'+error.message,true);}
   }
   return;
  }
  if(act==='import-csv'){
   const input=document.createElement('input');input.type='file';input.accept='.csv,text/csv';
   input.onchange=async()=>{
    const file=input.files[0];if(!file)return;
    try{importCSV(QingchangAccountImport.decodeCsvBytes(await file.arrayBuffer()),file.name);}
    catch(error){toast(`CSV 文件读取失败：${error.message}`,true);}
   };
   input.click();return;
  }
  if(act==='mark-login')return accountEvent(target.dataset.id,'login');
  if(act==='mark-played')return accountEvent(target.dataset.id,'played');
  if(act==='show-account'){const a=state.accounts.find(x=>x.id===target.dataset.id);if(a)showAccount(a);return;}
  if(act==='reveal'){const input=$(`#${target.dataset.target}`);input.type=input.type==='password'?'text':'password';target.textContent=input.type==='text'?'隐藏':'显示';if(target.hasAttribute('aria-label'))target.setAttribute('aria-label',target.textContent+(input.id==='detail-password'?'账号密码':'游戏账号'));return;}
  if(act==='copy-field'){const a=state.accounts.find(x=>x.id===target.dataset.id);if(a){await api.copySecret(target.dataset.kind==='password'?a.password:a.account);flashCopyFeedback(target);toast('已复制；30 秒后轻场会清除剪贴板');}return;}
  if(act==='settlement-focus')return showOrderStage(activeOrderObj()?.id,Number(target.dataset.step)||2);
  if(act==='edit-order'){if(orderCorrection)return toast('请先保存或放弃结算更正',true);settlementErrors=[];return showOrderStage(target.dataset.id);}
  if(act==='advance-order')return advanceOrder(target.dataset.id);
  if(act==='add-segment'){const o=editableOrder(target.dataset.id);if(orderWritable(o)){const wasEmpty=!o.segments.length;o.segments.push(QingchangOrderFlow.segment({},id()));orderRecordId=o.segments.at(-1).id;orderEditingRecord=true;if(wasEmpty)o.activeSegmentId=o.segments[0].id;activeOrder=o.id;persistOrder(o);render();}return;}
  if(act==='remove-segment'){const o=editableOrder(target.dataset.order);if(orderWritable(o)){if(o.activeSegmentId===target.dataset.segment&&o.segments.length>1&&o.status==='进行中')return toast('请先在陪玩工作台选择另一个当前账号，再移除此账号',true);o.segments=o.segments.filter(s=>s.id!==target.dataset.segment);if(o.activeSegmentId===target.dataset.segment)o.activeSegmentId='';persistOrder(o);render();}return;}
  if(act==='accept-ocr-balance'){const o=editableOrder(target.dataset.id);if(!orderWritable(o))return;const s=o?.segments.find(x=>x.id===target.dataset.segment);const field=target.dataset.field;if(s&&['startBalance','endBalance'].includes(field)){const suggestion=s[`${field}Suggestion`];if(suggestion){s[field]=suggestion;delete s[`${field}Suggestion`];state.demo=false;persistOrder(o);render();toast(`已确认并填入 ${suggestion}`);}}return;}
  if(act==='add-checkpoint'){if(!orderWritable(editableOrder(target.dataset.order))||orderCorrection)return toast('历史结算的截图节点保持原记录；请在更正中更新前后截图',true);return openCheckpoint(target.dataset.order,target.dataset.segment);}
  if(act==='stream-toggle')return state.stream.active?toggleStream():startWorkflowSession();
  if(act==='clip-marker')return markHighlight();
  if(act==='edit-clip'){const c=state.clips.find(x=>x.id===target.dataset.id);if(c){accountModal={kind:'clip-edit',id:c.id};modal('编辑精彩时刻说明',`<div class="form-grid"><div class="field"><label>片段名称</label><input id="m-clip-title" value="${esc(c.title)}"></div><div class="field"><label>地图 / 模式</label><input id="m-clip-map" value="${esc(c.map)}"></div><div class="field full"><label>备注</label><textarea id="m-clip-note">${esc(c.note)}</textarea></div></div><div class="notice" style="margin-top:12px">按键时刻 ${stamp(c.at)} · 时间轴窗口为前后各 5 分钟。</div>`,'保存说明');}return;}
  if(act==='export-title')return exportTitle();
  if(act==='title-font-select')return selectTitleFont(Number(target.dataset.fontIndex));
  if(act==='apply-title-color')return applyTitleColor();
  if(act==='title-selection-clear'){titleSelection.start=-1;titleSelection.end=-1;renderTitleDetail();return;}
  if(act==='title-selection-reset')return resetSelectedTitleStyle();
  if(act.startsWith('title-selection-'))return toggleSelectedTitleEffect(act.slice('title-selection-'.length));
  if(act==='reset-title-colors'){state.settings.title.colors=[];persist();render();toast('已清除分段颜色');return;}
  if(act==='title-color-preset'){applyTitleColorPreset(target.dataset.id);return;}
  if(act==='title-color-reset'){resetTitleStyle();return;}
  if(act==='title-preset'){applyTitleColorPreset('gold-red');return;}
  if(act==='import-trial-ledger'){
    const trialImport=appInfo?.trialLedgerImport||{};
    if(trialImport.available!==true)return toast('当前没有可导入的 0.15 试用版账本',true);
    const accepted=await window.QingchangDialogs.confirm({
      title:'导入 0.15 试用版账本？',
      message:'导入试用版账本会替换当前正式账本里的账号、订单和记账记录。',
      points:[
        '导入前会先自动备份当前正式账本，备份文件保留在正式数据目录。',
        '0.15 试用目录里的账本原件只读保留，不会被移动、修改或删除。',
        '如果试用版账本无法读取或内容不完整，当前正式账本不会被覆盖。'
      ],
      confirmLabel:'先备份再导入',
      cancelLabel:'取消',
      danger:true,
      size:'md'
    });
    if(!accepted)return;
    try{
      await flushSave();
      const result=await api.importTrialLedger?.();
      if(!result||result.ok!==true){
        const message={
          'source-missing':'当前没有检测到 0.15 试用版账本，正式账本未改动。',
          'source-read-failed':'0.15 试用版账本无法读取，正式账本未改动。',
          'source-invalid':'0.15 试用版账本内容不完整，正式账本未改动。',
          'write-failed':'写入正式账本失败，轻场已尝试恢复导入前的正式账本。'
        }[result?.reason]||result?.error||'试用版账本导入失败，正式账本未改动。';
        throw Error(message);
      }
      state=result.data;
      state.recordings=QingchangRecordingModel.normalizeRecordingList(state.recordings);
      state.settings||={};
      state.settings.recording=QingchangRecordingModel.normalizeSettings(state.settings.recording);
      state.settings.streamReview=window.QingchangDouyinLiveModel.normalizeSettings(state.settings.streamReview);
      state.settings.shortcuts=QingchangShortcutModel.normalizeShortcuts(state.settings.shortcuts);
      state.settings.shortcutScopes=QingchangShortcutModel.normalizeScopes(state.settings.shortcutScopes);
      window.QingchangHighlights.migrate(state);
      QingchangRentalModel.migrate(state);
      QingchangQuickLedger.migrate(state);
      QingchangAccountingLedger.migrate(state);
      QingchangLoadoutsModel.migrate(state);
      QingchangWorkflowProgress.migrate(state);
      migrateDemoLabels(state);
      await saveNow();
      appInfo=await api.appInfo?.()||appInfo;
      await refreshStorageStatus();
      shortcutState=await api.shortcutStatus?.()||shortcutState;
      activeOrder=state.selectedOrderId||state.orders.find(order=>order.status!=='已完成')?.id||state.orders[0]?.id||'';
      accountModal=null;
      page='settings';
      QingchangSettingsPage.setTab('data',state.role);
      renderWithMotion('.settings-page');
      toast(`已导入 0.15 试用版账本${result.backupPath?`；导入前的正式账本已备份到 ${result.backupPath}`:'；导入前的正式账本没有旧数据文件需要备份'}`);
    }catch(error){toast(quickErrorMessage(error),true);}
    return;
  }
  if(act==='archive-unreadable-ledger')return archiveUnreadableLedger();
  if(act==='backup')return openBackup('backup');
  if(act==='restore')return openBackup('restore');
  if(act==='view-agreement'){try{showDocumentDialog(await api.agreementDocument(target.dataset.kind));}catch(error){toast(error.message,true);}return;}
  if(act==='save-privacy-settings'){
    const anonymousTelemetry=$('#anonymous-telemetry')?.checked!==false;
    try{
      await commitState({...state,settings:{...state.settings,privacy:{...(state.settings.privacy||{}),anonymousTelemetry}}});
      QingchangSettingsPage.markSaved('privacy',anonymousTelemetry?'匿名使用统计已开启':'匿名使用统计已关闭');
      if(page==='settings'&&QingchangSettingsPage.getTab()==='privacy')render();
      toast(anonymousTelemetry?'匿名使用统计已开启':'匿名使用统计已关闭，之后不会发起统计请求');
    }catch(error){QingchangSettingsPage.markError('privacy',error.message);toast(error.message,true);}
    return;
  }
  if(act==='update-channel'){
    const channel=target.dataset.channel==='beta'?'beta':'stable';
    const current=state.settings.updates||{};
    if(current.channel===channel)return;
    try{
      await commitState({...state,settings:{...state.settings,updates:{...current,channel}}});
      if(page==='settings'&&QingchangSettingsPage.getTab()==='privacy')render();
      toast(channel==='beta'?'已选择抢先内测版，请输入当期内测码':'已切回正式稳定版');
    }catch(error){toast(error.message,true);}
    return;
  }
  if(act==='update-save-check'){
    const code=String($('#beta-access-code')?.value||'').trim();
    try{
      await commitState({...state,settings:{...state.settings,updates:{...(state.settings.updates||{}),channel:'beta',betaAccessCode:code}}});
      const next=await api.checkForUpdates?.();
      if(next)applyUpdaterStatus(next);
      if(next?.phase==='up-to-date')toast('当前已经是最新内测版本');
    }catch(error){toast(quickErrorMessage(error),true);}
    return;
  }
  if(act==='update-check'){
    try{
      const next=await api.checkForUpdates?.();
      if(next)applyUpdaterStatus(next);
      if(next?.phase==='unconfigured')toast(next.message||'当前尚未接入更新源');
      else if(next?.phase==='up-to-date')toast('当前已经是最新版本');
    }catch(error){toast(quickErrorMessage(error),true);}
    return;
  }
  if(act==='update-download'){
    try{
      await flushSave();
      const next=await api.downloadUpdate?.();
      if(next&&typeof next==='object'&&next.phase)applyUpdaterStatus(next);
    }catch(error){
      toast(quickErrorMessage(error),true);
    }
    return;
  }
  if(act==='update-cancel'){
    try{
      const next=await api.cancelUpdate?.();
      if(next&&typeof next==='object'&&next.phase)applyUpdaterStatus(next);
      toast('已取消更新下载');
    }
    catch(error){toast(quickErrorMessage(error),true);}
    return;
  }
  if(act==='update-install'){
    const beforeInstall={...updaterStatus};
    try{
      updaterStatus={...updaterStatus,phase:'installing',message:''};
      syncUpdateModal({focus:true});
      paintUpdaterStatus();
      await api.installUpdate?.();
    }catch(error){
      try{
        const next=await api.updaterStatus?.();
        if(next&&typeof next==='object'&&next.phase)applyUpdaterStatus(next);
        else applyUpdaterStatus({...beforeInstall,phase:'error',message:quickErrorMessage(error)});
      }catch(_){applyUpdaterStatus({...beforeInstall,phase:'error',message:quickErrorMessage(error)});}
      toast(quickErrorMessage(error),true);
    }
    return;
  }
  if(act==='export-diagnostic-logs'){
    if(diagnosticExportBusy)return;
    diagnosticExportBusy=true;
    if(page==='settings'&&QingchangSettingsPage.getTab()==='privacy')render();
    try{
      const result=await api.exportDiagnosticLogs?.();
      if(result?.canceled)toast('已取消导出排障日志');
      else if(result?.ok)toast(`排障日志已导出 · ${Number(result.fileCount)||0} 个文件 · ${quickFileSize(Number(result.bytes)||0)}`);
      else throw Error('排障日志没有导出');
    }catch(error){toast(quickErrorMessage(error),true);}
    finally{
      diagnosticExportBusy=false;
      if(page==='settings'&&QingchangSettingsPage.getTab()==='privacy')render();
    }
    return;
  }
  if(act==='open-logs-folder'){
    try{
      await api.openLogsFolder?.();
      toast('已打开轻场日志文件夹');
    }catch(error){toast(quickErrorMessage(error),true);}
    return;
  }
  if(act==='grant-voiceprint')return grantVoiceprintConsent();
  if(act==='revoke-voiceprint')return revokeVoiceprintConsent();
  
  if(act==='settings-tab'){QingchangSettingsPage.setTab(target.dataset.tab,state.role);if(target.dataset.tab==='data')await refreshStorageStatus();renderWithMotion('.settings-page');return;}
  if(act==='retry-shortcuts'){
    try{
      shortcutState=await api.shortcutStatus();
      render();
      const failed=Object.entries(shortcutState).filter(([,item])=>!item.ok&&!item.unbound);
      const bound=Object.values(shortcutState).filter(item=>item.ok).length;
      toast(failed.length?`这些快捷键还不能用：${failed.map(([,item])=>item.message||'请重新设置').join('；')}`:`快捷键已重新启用，共 ${bound} 项可用`,!!failed.length);
    }catch(error){toast(quickErrorMessage(error),true);}
    return;
  }
  if(act==='save-quick-settings'){
    const raw=$('#quick-default-ratio')?.value.trim()??'',billingOption=$('#quick-default-mode')?.value||'unset';
    const fillMethod=$('#quick-default-fill')?.value==='manual'?'manual':'screenshot';
    const soundNode=$('#quick-shortcut-sound');
    const shortcutSound=soundNode?soundNode.checked:state.settings.quick?.shortcutSound!==false;
    const commissionRaw=String($('#quick-default-commission')?.value??'').trim();
    const defaultCommissionRate=commissionRaw===''?0:qingchangDomain.normalizeCommissionRate(commissionRaw);
    const defaultSplitCount=qingchangDomain.normalizeSplitCount(document.querySelector('input[name="quick-default-split"]:checked')?.value);
    if(defaultCommissionRate==null){const message='默认俱乐部抽成应为 0 到 100，最多保留 1 位小数';QingchangSettingsPage.markError('accounting',message);return toast(message,true);}
    let ratio=0;if(raw){try{ratio=qingchangDomain.ratioFromWan(raw);}catch(error){QingchangSettingsPage.markError('accounting',error.message);return toast(error.message,true);}}
    if(!['unset','none','asset','coin','actual'].includes(billingOption)){const message='快速记账计费方式无效';QingchangSettingsPage.markError('accounting',message);return toast(message,true);}
    const goalText=String($('#quick-default-goal')?.value??'').trim();
    const goal=goalText===''?0:Number(goalText);
    if(!Number.isFinite(goal)||goal<0){const message='每日净赚目标应为 0 或正数';QingchangSettingsPage.markError('accounting',message);return toast(message,true);}
    const itemSetting=(priceId,unitId,label)=>{
      const priceRaw=String($(priceId)?.value??'').trim();
      const unit=String($(unitId)?.value??'');
      if(unit&&!['cny','game'].includes(unit))throw Error(`${label}单价单位无效，请选择元或哈夫币`);
      if(!priceRaw)return {price:null,unit};
      const price=Number(priceRaw);
      if(!Number.isFinite(price)||price<0)throw Error(`${label}单价无效，请填写不小于 0 的数字`);
      if(!unit)throw Error(`请选择${label}单价的单位：元或哈夫币`);
      return {price,unit};
    };
    let suit,helmet,armor,ammo;
    try{
      suit=itemSetting('#quick-default-suit-price','#quick-default-suit-unit','六套');
      helmet=itemSetting('#quick-default-helmet-price','#quick-default-helmet-unit','六头');
      armor=itemSetting('#quick-default-armor-price','#quick-default-armor-unit','六甲');
      ammo=itemSetting('#quick-default-ammo-price','#quick-default-ammo-unit','AW子弹');
    }catch(error){QingchangSettingsPage.markError('accounting',error.message);return toast(error.message,true);}
    const suitBillingMode=$('#quick-default-suit-mode')?.value==='split'?'split':'suit';
    const defaultRentalSettlementMode=$('#quick-default-rental-settlement')?.value==='whole'?'whole':'per-order';
    const defaultBillingMode=QingchangQuickLedger.modeForBilling(billingOption,fillMethod);
    try{await commitState({...state,settings:{...state.settings,goal,quick:{...(state.settings.quick||{}),defaultCoinPerYuan:ratio,defaultBillingOption:billingOption,defaultFillMethod:fillMethod,defaultBillingMode,defaultCommissionRate,defaultSplitCount,defaultSuitPrice:suit.price,defaultSuitPriceUnit:suit.unit,defaultHelmetPrice:helmet.price,defaultHelmetPriceUnit:helmet.unit,defaultArmorPrice:armor.price,defaultArmorPriceUnit:armor.unit,defaultAmmoPrice:ammo.price,defaultAmmoPriceUnit:ammo.unit,defaultSuitBillingMode:suitBillingMode,defaultRentalSettlementMode,shortcutSound}}});QingchangSettingsPage.markSaved('accounting');render();toast('记账默认设置已保存，只影响后续新记录');}catch(error){QingchangSettingsPage.markError('accounting',error.message);toast(error.message,true);}return;
  }
  if(act==='save-general-settings'){
    const mode=$('#close-behavior')?.value||'ask';
    const soundNode=$('#quick-shortcut-sound');
    const shortcutSound=soundNode?soundNode.checked:state.settings.quick?.shortcutSound!==false;
    const roomInput=$('#douyin-room-url')?.value??'';
    const room=window.QingchangDouyinLiveModel.normalizeRoom(roomInput);
    const captureEnabled=$('#douyin-capture-enabled')?.checked===true;
    const nextStreamReview={roomUrl:room.ok?roomInput.trim():roomInput.trim(),roomId:room.ok?room.roomId:'',captureEnabled};
    if(captureEnabled&&!room.ok){QingchangSettingsPage.markError('general',room.error);return toast(room.error,true);}
    try{
      const result=await api.setClosePreference(mode);
      closePreferenceMode=result.mode==='tray'?'tray':'ask';appInfo.closeBehavior=closePreferenceMode;
      if(typeof result.trayAvailable==='boolean')appInfo.trayAvailable=result.trayAvailable;
      const before=window.QingchangDouyinLiveModel.normalizeSettings(state.settings.streamReview);
      const changed=shortcutSound!==(state.settings.quick?.shortcutSound!==false)||before.roomUrl!==nextStreamReview.roomUrl||before.captureEnabled!==captureEnabled;
      if(changed)await commitState({...state,settings:{...state.settings,quick:{...(state.settings.quick||{}),shortcutSound},streamReview:nextStreamReview}});
      if(state.stream.active){
       if(nextStreamReview.captureEnabled&&nextStreamReview.roomId)await startDouyinCaptureForSession(state.stream);
       else if(douyinCaptureStatus?.active)await stopDouyinCaptureForSession();
      }else if(douyinCaptureStatus?.active)await stopDouyinCaptureForSession();
      QingchangSettingsPage.markSaved('general');render();toast('设置已保存');
    }catch(error){QingchangSettingsPage.markError('general',error.message);toast(error.message,true);}
    return;
  }
  if(act==='copy-data-path'){
    const value=appInfo.dataPath||'';
    try{const result=await api.copyText?.(value);if(result?.ok){flashCopyFeedback(target);toast('数据路径已复制');return;}throw Error('复制不可用');}
    catch(_){const node=$('#settings-data-path');node?.focus();node?.select();toast('无法自动复制，已选中路径，请按 Ctrl+C',true);}
    return;
  }
  if(act==='storage-open-folder'){
    try{await api.openStorageFolder(target.dataset.kind||'recordings');}
    catch(error){toast(error.message,true);}
    return;
  }
  if(act==='storage-open-location'){
    try{await api.openStorageFolder(target.dataset.kind||'',target.dataset.path||'');}
    catch(error){toast(error.message,true);}
    return;
  }
  if(act==='storage-choose-root'){await chooseStorageRootFlow();return;}
  if(act==='storage-clean-recordings'){await cleanRecordingStorageFlow();return;}
  if(act==='storage-clean-sounds'){await cleanSoundStorageFlow();return;}
  if(act==='storage-clean-screenshots'||act==='clear-confirmed-screenshots'){await cleanScreenshotStorageFlow();return;}
  if(act==='open-data-dir'){
    try{await api.openDataDir();toast('已打开轻场实际数据目录');}
    catch(error){toast(quickErrorMessage(error),true);}
    return;
  }
  if(act==='copy-clip-time'){const clip=state.clips.find(x=>x.id===target.dataset.id);if(clip){try{await navigator.clipboard.writeText(QingchangHighlights.format(clip.offsetMs)+' '+(clip.title||'精彩操作'));flashCopyFeedback(target);toast('时间节点已复制');}catch{toast('无法复制，请保持轻场在前台后重试，或导出时间清单',true);}}return;}
  if(act==='loadout-toggle-category'){
    const category=target.dataset.category||'';
    loadoutsUi.expandedCategory=loadoutsUi.expandedCategory===category?'':category;
    render();
    [...document.querySelectorAll('[data-act="loadout-toggle-category"]')]
      .find(node=>node.dataset.category===category)
      ?.focus({preventScroll:true});
    return;
  }
  if(act==='loadout-select-weapon'){
    const weapon=QingchangLoadoutsModel.weaponById(state,target.dataset.id);
    if(!weapon)return toast('这个武器已经不在列表里了',true);
    loadoutsUi.selectedWeaponId=weapon.id;
    loadoutsUi.focusCodeId='';
    render();
    return;
  }
  if(act==='loadout-clear-search'){
    loadoutsUi.search='';
    render();
    $('[data-search="loadouts"]')?.focus();
    return;
  }
  if(act==='loadout-add-code')return openLoadoutCodeEditor(target.dataset.weaponId||loadoutsUi.selectedWeaponId);
  if(act==='loadout-add-weapon')return openLoadoutWeaponEditor();
  if(act==='loadout-open-code')return openLoadoutCodeView(target.dataset.id);
  if(act==='loadout-copy')return copyLoadoutCode(target.dataset.id);
  if(act==='loadout-edit-code'){const code=QingchangLoadoutsModel.codeById(state,target.dataset.id);if(code)openLoadoutCodeEditor(code.weaponId,code.id);return;}
  if(act==='loadout-favorite')return toggleLoadoutFavorite(target.dataset.id);
  if(act==='loadout-delete-code')return deleteLoadoutCode(target.dataset.id);
  if(act==='obs-connect')return connectOBS();
  if(act==='apply-setup')return applySetup();
  if(act==='restore-obs')return restoreOBS();
  if(act==='apply-filter')return applyFilter();
  if(act==='speed-test')return speedTest();
  if(act==='refresh-optimization'){optimizationInfo=null;optimizationError='';optimizationDiagnosis=null;nvidiaDlssStatus={...nvidiaDlssStatus,checkedAt:0,supported:null,detecting:false,error:''};render();return;}
  if(act==='toggle-opt-check'){const config=state.settings.optimization ||= {};const checks=config.checks ||= {};const roleChecks=checks[state.role] ||= {};roleChecks[target.dataset.id]=!roleChecks[target.dataset.id];persist();render();return;}
  if(act==='apply-performance-power')return applyPerformancePower();
  if(act==='restore-performance-power')return restorePerformancePower();
  if(act==='apply-opt-tweak')return applyOptimizationTweak(target.dataset.id);
  if(act==='restore-opt-tweak')return restoreOptimizationTweak(target.dataset.id);
  if(act==='sample-optimization')return sampleOptimization();
  if(act==='apply-role-optimization')return applyRoleOptimization();
  if(act==='restore-all-optimization')return restoreAllOptimization();
  if(act==='elevate-qingchang'){
    const accepted=await confirmSystemChange('以管理员身份重新打开轻场', [
      '轻场将以管理员权限重新启动，当前窗口会关闭。',
      '管理员模式用于读取传感器、修改系统项或安排修复重启；不会自动启用未开启的可选功能。',
      '请先保存当前编辑内容。'
    ], '重新打开');
    if(!accepted)return;
    try{await saveNow();await api.relaunchAdmin();}catch(error){toast(`无法进入管理员模式：${error.message}`,true);}
    return;
  }
  if(act==='open-nvidia-app')return api.openNvidiaApp().catch(error=>toast(error.message,true));
  if(act==='select-nvidia-game')return selectNvidiaGameProgram();
  if(act==='open-nvidia-backup')return api.openNvidiaBackup(nvidiaBackupPath(state.settings.optimization?.nvidiaBackup)).catch(error=>toast(error.message,true));
  if(act==='apply-gpu-spoof')return applyGpuNameOverride();
  if(act==='restore-gpu-spoof')return restoreGpuNameOverride();
  if(act==='save-fps-comparison'){
    const before = Number($('[data-fps="before"]')?.value);
    const after = Number($('[data-fps="after"]')?.value);
    if (!Number.isInteger(before) || !Number.isInteger(after) || before < 1 || after < 1 || before > 1000 || after > 1000) return toast('请填写 1—1000 范围内的实际 FPS', true);
    const config = state.settings.optimization ||= {};
    config.fpsBefore = before; config.fpsAfter = after;
    persist(); render(); toast('帧率对比已保存'); return;
  }
  if(act==='avatar-open')return api.openAvatarControl?.();
  if(act==='avatar-output'){const result=await api.openAvatarOutput();state.settings.outputHandoffs||={};state.settings.outputHandoffs.avatar=QingchangOutputHandoff.exported(null,appInfo.runtimeId,Date.now());persist();render();return result;}
  if(act==='avatar-output-close')return api.closeAvatarOutput?.();
  if(act==='switch-home'){quickRetake=null;page='welcome';state.role='';persist();render();return;}
}

appRoot.addEventListener('click',event=>QingchangMotion.action(event,onClick).catch(error=>toast(error.message||'操作未完成，请重试',true)));
window.addEventListener('beforeunload',stopHighlightAudioPreview);
appRoot.addEventListener('change',async(event)=>{
  const target=event.target;
  clearFormFieldError(target);
  if(target.dataset.statsDate){
    const key=target.dataset.statsDate;
    if(['startDate','endDate'].includes(key)&&/^\d{4}-\d{2}-\d{2}$/.test(String(target.value||''))){
      statsUi[key]=target.value;
      renderWithMotion('.stats-page');
    }
    return;
  }
  if(target.matches('[name="quick-linear-lease"],[name="quick-linear-next-lease"]')){
    syncLinearLeaseChoice(target);
    if(accountModal?.kind==='quick-linear-finish')refreshLinearFinishPreview();
    return;
  }
  if(target.matches('[name="quick-linear-split"]')){
    const group=target.closest('.qc-segment');
    group?.querySelectorAll('.qc-segment-option').forEach(option=>{
      const input=option.querySelector('input');
      option.classList.toggle('is-selected',input?.checked===true);
    });
    refreshLinearFinishPreview();
    return;
  }
  if(target.matches('[data-display-compat]')){
    const enabled=target.checked===true;
    if(!api.displayCompatSet){
      target.checked=!enabled;
      toast('当前版本没有显示兼容设置',true);
      return;
    }
    try{
      displayCompatStatus=await api.displayCompatSet(enabled);
      QingchangSettingsPage.markSaved('general');
      render();
      toast('设置已保存，重新打开轻场后生效');
    }catch(error){
      target.checked=!enabled;
      toast(quickErrorMessage(error),true);
    }
    return;
  }
  if(target.matches('[data-game-session-master]')){
    const enabled=target.checked===true;
    await configureGameSession({enabled},target,enabled?'开游自动护航已开启；进入三角洲后会自动接管':'开游自动护航已关闭，正在恢复原状');
    return;
  }
  if(target.matches('[data-game-session-item]')){
    const type=target.dataset.gameSessionItem;
    if(!['powerPlan','backgroundThrottle','preventSleep','nvidiaVibrance'].includes(type))return;
    await configureGameSession({[type]:target.checked===true},target,'自动接管项目已更新');
    return;
  }
  if(target.matches('[data-nvidia-vibrance-range]')){
    await chooseNvidiaVibrance(Number(target.value),target);
    return;
  }
  if(target.matches('[data-highlight-selected]')){
    if(!highlightCutStatus)return;
    const id=target.dataset.highlightSelected||'';
    highlightCutStatus={...highlightCutStatus,segments:QingchangHighlightCutModel.toggleSegment(highlightCutStatus.segments||[],id,target.checked)};
    selectHighlightSegment();
    patchHighlightCutDom();
    queueHighlightSegmentSync();
    return;
  }
  if(target.matches('[data-highlight-mode]')){
    highlightCutUi.exportMode=target.value==='slices'?'slices':target.value==='srt'?'srt':'merged';
    highlightCutUi.includeSrt=highlightCutUi.exportMode==='srt';
    return;
  }
  if(target.matches('[data-highlight-rate]')){
    highlightCutUi.exportRate=Number(target.value)===1.1?1.1:1;
    return;
  }
  if(target.matches('[data-highlight-srt]')){
    highlightCutUi.includeSrt=target.checked===true;
    return;
  }
  if(target.matches('[data-highlight-ending-enabled]')){
    const enhance=normalizedHighlightEnhance();
    enhance.ending.enabled=target.checked===true;
    if(enhance.ending.enabled){
      const last=lastSelectedHighlightSegment();
      if(last){
        enhance.ending.anchorSec=highlightEndingAnchor(last,enhance.ending.anchorSec,{fallback:highlightEndingAnchor(last,null)});
        highlightCutUi.currentId=last.id;
        highlightCutUi.playheadSec=enhance.ending.anchorSec;
      }
    }
    highlightCutUi.enhance=enhance;
    render();
    if(enhance.ending.enabled&&lastSelectedHighlightSegment()){
      seekHighlightPreview(enhance.ending.anchorSec);
    }
    return;
  }
  if(target.matches('[data-highlight-gun-ducking]')){
    const enhance=normalizedHighlightEnhance();
    enhance.bgm.gunDucking=target.checked===true;
    highlightCutUi.enhance=enhance;
    QingchangHighlightCutPage.patchEnhance(document.querySelector('.highlight-cut-page'),highlightCutStatus?.segments||[],highlightUiView());
    return;
  }
  if(target.matches('[data-highlight-bass-boost]')){
    const enhance=normalizedHighlightEnhance();
    enhance.bgm.bassBoost=target.checked===true;
    highlightCutUi.enhance=enhance;
    QingchangHighlightCutPage.patchEnhance(document.querySelector('.highlight-cut-page'),highlightCutStatus?.segments||[],highlightUiView());
    return;
  }
  if(target.dataset.workflowRecordSetting){
    const key=target.dataset.workflowRecordSetting;
    const value=target.checked===true;
    try{
      if(key==='autoWithStream'){
        if(value){
          const settings=QingchangRecordingModel.normalizeSettings(recordingStatus?.settings||state.settings.recording);
          if(settings.gameSound&&settings.audioAcknowledged!==true){
            const accepted=await privacyDialog({
              title:'开启同步录制前，先确认会录到什么声音',
              lead:'系统声音会把游戏、浏览器、语音和系统提示音一起录进去。本场记录方式会沿用当前声音设置。',
              confirmLabel:'知道了，开启同步录制',
              cancelLabel:'先不开启'
            });
            if(!accepted){target.checked=false;refreshWorkflowSessionCapture();return;}
            applyRecordingStatus(await api.acknowledgeRecordingAudio());
          }
        }
        applyRecordingStatus(await api.updateRecordingSettings({autoWithStream:value}));
      }else if(key==='captureEnabled'){
        const current=window.QingchangDouyinLiveModel.normalizeSettings(state.settings.streamReview);
        await commitState({...state,settings:{...state.settings,streamReview:{...current,captureEnabled:value}}});
        if(state.stream.active){
          if(value&&current.roomId)await startDouyinCaptureForSession(state.stream);
          else if(!value)await stopDouyinCaptureForSession();
        }
      }
      refreshWorkflowSessionCapture();
    }catch(error){target.checked=!value;refreshWorkflowSessionCapture();toast(error.message,true);}
    return;
  }
  if(target.matches('[data-workflow-stream-room]')){
    try{
      const result=await saveWorkflowStreamRoom(target.value);
      if(!result.ok)return toast(result.error,true);
      refreshWorkflowSessionCapture();
    }catch(error){toast(error.message,true);}
    return;
  }
  if(target.matches('[data-highlight-capture-enabled]')){
    const current=window.QingchangDouyinLiveModel.normalizeSettings(state.settings.streamReview);
    const enabled=target.checked===true;
    try{
      await commitState({...state,settings:{...state.settings,streamReview:{...current,captureEnabled:enabled}}});
      if(state.stream.active){
        if(enabled&&current.roomId)await startDouyinCaptureForSession(state.stream);
        else if(!enabled)await stopDouyinCaptureForSession();
      }
      renderWithMotion('.q-content');
    }catch(error){target.checked=!enabled;toast(error.message,true);}
    return;
  }
  if(target.matches('[data-highlight-room-url]')){
    try{
      const result=await saveHighlightStreamRoom(target.value);
      if(!result.ok)return toast(result.error,true);
      renderWithMotion('.q-content');
    }catch(error){toast(error.message,true);}
    return;
  }
  if(target.hasAttribute('data-storage-auto-cleanup')){await updateStorageAutoCleanup(target);return;}
  if(target.dataset.shortcutScope){await changeShortcutScope(target.dataset.shortcutScope,target.checked);return;}
  if(target.hasAttribute('data-shortcut-binder-scope')&&shortcutBinder){
   shortcutBinder={...shortcutBinder,gameOnly:target.checked};
   shortcutPageRender();
   return;
  }
  if(target.dataset.recordingSetting){
   const key=target.dataset.recordingSetting;
   const value=target.type==='checkbox'?target.checked:target.value;
   if(!['quality','captureScope','gameSound','microphone','micDeviceId','autoWithStream'].includes(key))return;
   try{
    if(key==='quality'){
     const group=target.closest('.recording-quality-grid');
     for(const card of group?.querySelectorAll('.recording-quality-card')||[])card.classList.toggle('is-selected',card.contains(target));
     recordingMoreQualityOpen=['1080p30','1080p60','1440p60'].includes(value)?false:true;
    }
    if(key==='autoWithStream'&&value===true){
     const settings=QingchangRecordingModel.normalizeSettings(recordingStatus?.settings||state.settings.recording);
     if(settings.gameSound&&settings.audioAcknowledged!==true){
      const accepted=await privacyDialog({
       title:'开启自动录屏前，先确认会录到什么声音',
       lead:'开启“系统声音”后，浏览器、语音和系统提示音也会进入录像。自动录屏会沿用当前声音设置。',
       confirmLabel:'知道了，开启自动录屏',
       cancelLabel:'先不开启'
      });
      if(!accepted){target.checked=false;return;}
      applyRecordingStatus(await api.acknowledgeRecordingAudio());
     }
    }
    applyRecordingStatus(await api.updateRecordingSettings({[key]:value}));
   }catch(error){
    toast(error.message,true);
    try{applyRecordingStatus(await api.recordingStatus());}catch(_){}
   }
   return;
  }
  if(target.matches('.qc-billing-choice input[type="radio"]')){
    const selectedCard=target.closest('.qc-billing-choice');
    const group=selectedCard?.closest('.qc-billing-choice-grid');
    for(const card of group?.querySelectorAll('.qc-billing-choice')||[])card.classList.toggle('is-selected',card===selectedCard);
    if(accountModal?.kind==='new-order'){
      accountModal.orderBillingChoice=selectedCard?.dataset.billingChoice||'coin';
      syncOrderCreateControls();
      return;
    }
  }
  if(target.matches('[data-order-split-count]')){updateOrderSplitCount(target);return;}
  if(target.name==='rental-order-split'){
    const group=target.closest('.order-rental-split');
    for(const option of group?.querySelectorAll('.qc-segment-option')||[])option.classList.toggle('is-selected',option.contains(target));
    if(accountModal?.kind==='rental-order')accountModal.splitCount=qingchangDomain.normalizeSplitCount(target.value);
    return;
  }
  if(target.name==='order-create-split'){
    const group=target.closest('.order-create-split');
    for(const option of group?.querySelectorAll('.qc-segment-option')||[])option.classList.toggle('is-selected',option.contains(target));
    if(accountModal?.kind==='new-order')accountModal.orderSplitCount=target.value;
    updateOrderCreateCommissionPreview();
    return;
  }
  if(target.name==='quick-default-split'){
    const group=target.closest('.settings-split-segment');
    for(const option of group?.querySelectorAll('.qc-segment-option')||[])option.classList.toggle('is-selected',option.contains(target));
    return;
  }
  if(target.dataset.rentalSettlementShot){
   await saveRentalSettlementShot(target);
   return;
  }
  if(accountModal?.kind==='accounting-expense'&&['accounting-expense-kind','accounting-expense-lease'].includes(target.id)){
   syncAccountingExpenseControls();
   return;
  }
  if(accountModal?.kind==='rental-settlement'&&(target.name==='rental-settlement-method'||target.id==='rental-settlement-suit-mode')){
   try{
    accountModal.settlementDraft=readRentalSettlementForm(accountModal.settlementDraft);
    refreshRentalSettlementModal();
   }catch(error){toast(error.message,true);}
   return;
  }
  if(target.matches('[data-quick-item-rule]')){
    if(accountModal?.kind==='quick-entry'&&['legacy','asset-only'].includes(target.value)){
      const current=quickEntryFromForm(accountModal.draft);
      accountModal.draft=QingchangQuickLedger.setItemCashRule(current,target.value);
      accountModal.quickDirty=true;
      refreshQuickEntryModal();
    }
    return;
  }
  if(target.matches('[data-quick-lease]')){
    if(accountModal?.kind==='quick-entry'&&accountModal.draft){
      const selectedLeaseId=target.value||'';
      let current=quickEntryFromForm(accountModal.draft);
      current.rentalLeaseId=selectedLeaseId;
      current.segments=(current.segments||[]).map(segment=>({
        ...segment,
        rentalLeaseId:selectedLeaseId||'',
        ...(selectedLeaseId?(()=>{
          const lease=rentalLeaseById(selectedLeaseId);
          return lease?{rentalPlatform:lease.platform||'',rentalRegion:lease.region||'',rentalLoginAccount:lease.loginAccount||'',rentalRemark:lease.remark||'',accountLabel:segment.accountLabel||QingchangRentalModel.displayName(lease)}:{};
        })():{})
      }));
      const selectedLease=selectedLeaseId?rentalLeaseById(selectedLeaseId):null;
      if(selectedLease&&accountModal.manualStartTouched!==true){
        const applied=quickApplyLeaseDefaults(current,selectedLease,{includeStart:true,includeRatio:true});
        current=applied.entry;
        accountModal.carryoverStart=applied.carryoverStart;
      }else if(!selectedLease){
        accountModal.carryoverStart=false;
      }
      accountModal.draft=current;
      accountModal.quickUi||={advanced:{}};
      if(selectedLease?.settlementMode==='whole'&&!QingchangQuickPage.hasConsumptionData(current))accountModal.quickUi.wholeCostOpen=false;
      else delete accountModal.quickUi.wholeCostOpen;
      accountModal.quickDirty=true;
      refreshQuickEntryModal();
    }
    return;
  }
  if(target.name==='quick-fill-method'){
    const segment=target.closest('.quick-fill-segment');
    for(const option of segment?.querySelectorAll('.qc-segment-option')||[])option.classList.toggle('is-selected',option.contains(target));
    if(accountModal?.kind==='quick-entry'&&accountModal.draft){
      let current=quickEntryFromForm(accountModal.draft);
      const fillMethod=target.value==='manual'?'manual':'screenshot';
      if(current.rentalMode==='asset'){
        current.fillMethod=fillMethod;
        current.billingOption='asset';
      }else{
        const nextMode=QingchangQuickLedger.modeForBilling('coin',fillMethod);
        current.billingOption='coin';
        current.fillMethod=fillMethod;
        current.rentalMode=nextMode;
      }
      accountModal.draft=quickEnsureNumericSegment(current);
      accountModal.quickDirty=true;
      refreshQuickEntryModal();
    }
    return;
  }
  if(target.name==='quick-split-count'){
    const group=target.closest('.quick-split-segment');
    for(const option of group?.querySelectorAll('.qc-segment-option')||[])option.classList.toggle('is-selected',option.contains(target));
    if(accountModal?.kind==='quick-entry'&&accountModal.draft){
      accountModal.draft=quickEntryFromForm(accountModal.draft);
      accountModal.quickDirty=true;
      updateQuickPreview();
    }
    return;
  }
  if(target.name==='quick-rental-mode'){
    if(accountModal?.kind==='quick-entry'){
      accountModal.quickDirty=true;
      let current=quickEntryFromForm(accountModal.draft,accountModal.draft.rentalMode);
      current.rentalMode=target.value;
      current.billingOption=QingchangQuickLedger.billingOptionForMode(target.value);
      current.fillMethod=QingchangQuickLedger.fillMethodForMode(target.value);
      current=QingchangQuickLedger.clearFeeOverride(current);
      accountModal.quickOverride=false;
      document.querySelectorAll('#quick-actual-fee,#quick-balance-actual-fee').forEach(node=>{node.value='';});
      if(['asset','balance-items','balance-manual'].includes(target.value)){
        current=quickEnsureNumericSegment(current);
      }
      accountModal.draft=current;
      refreshQuickEntryModal();
      return;
    }
    updateQuickPreview();return;
  }
  if(target.matches('[data-quick-suit-mode]')){
    if(accountModal?.kind==='quick-entry'&&accountModal.draft){
      const mode=target.value==='split'?'split':'suit';
      const current=quickEntryFromForm(accountModal.draft);
      current.segments=(current.segments||[]).map(segment=>({...segment,suitBillingMode:mode}));
      accountModal.draft=current;
      accountModal.quickDirty=true;
      refreshQuickEntryModal();
    }
    return;
  }
  if(target.closest?.('[data-quick-balance-segment]')){
    if(accountModal?.kind==='quick-entry')accountModal.quickDirty=true;
    updateQuickPreview();return;
  }
  if(target.matches('input.upload-file-input')){syncUploadSlots();return;}
  if(target.id==='m-rental-import-file'){
   const file=target.files?.[0];if(!file)return;
   try{const text=await readRentalImportFile(file);startRentalImportPreview(text,file.name);}catch(error){toast('文件读取失败：'+error.message,true);}
   return;
  }
  if(target.id==='m-order-rental'){
   const lease=rentalLeaseById(target.value);accountModal.rentalLeaseId=lease?.id||'';
   const copyButton=document.querySelector('[data-act="rental-copy-order"]');if(copyButton)copyButton.disabled=!lease;
   if(lease){
    $('#m-order-account-name').value=QingchangRentalModel.displayName(lease);
     $('#m-order-start-balance').value='';
     $('#m-order-start-total').value='';
    const ratio=QingchangRentalModel.ratioCoinsToWan(rentalRatioPreset(lease));if(ratio!==''&&!String($('#m-order-ratio')?.value||'').trim())$('#m-order-ratio').value=ratio;
    for(const prefix of ['suit','helmet','armor','ammo']){
     const preset=rentalPricePreset(lease,prefix);
     const price=$('#m-order-'+prefix+'-price'),unit=$('#m-order-'+prefix+'-unit');
     if(price&&!String(price.value||'').trim()&&preset.price!=null)price.value=preset.price;
     if(unit&&!String(unit.value||'').trim()&&preset.unit)unit.value=preset.unit;
    }
    const suitMode=$('#m-order-suit-mode');if(suitMode)suitMode.value=lease.suitBillingMode==='split'?'split':'suit';
    syncOrderCreateControls();
   }else{
    const ratio=QingchangRentalModel.ratioCoinsToWan(rentalRatioPreset(null));if(ratio!==''&&!String($('#m-order-ratio')?.value||'').trim())$('#m-order-ratio').value=ratio;
    for(const prefix of ['suit','helmet','armor','ammo']){const preset=rentalPricePreset(null,prefix),price=$('#m-order-'+prefix+'-price'),unit=$('#m-order-'+prefix+'-unit');if(price&&!String(price.value||'').trim()&&preset.price!=null)price.value=preset.price;if(unit&&!String(unit.value||'').trim()&&preset.unit)unit.value=preset.unit;}
   }
   return;
  }
  if(target.id==='m-rental-order-mode'){syncRentalOrderControls();return;}
  if(target.id==='m-rental-order-basis'){syncRentalOrderControls();return;}
  if(target.id==='m-rental-suit-mode'){
   if(accountModal?.kind==='rental-edit')syncRentalDefaultPriceRows();
   else syncRentalOrderControls();
   return;
  }
  if(target.id==='swap-suit-mode'){syncSwapHeadItems(target.value);return;}
  if(target.id==='m-rental-order-existing'){
   syncRentalOrderControls();
   const order=state.orders.find(x=>x.id===target.value),current=QingchangWorkflowProgress.currentSegment(order),note=document.querySelector('[data-rental-existing-note]');
   if(note)note.textContent=order?(current?`保存后会先结束「${current.accountName||'当前账号'}」的余额记录，再进入换号并核对这个号的开始余额/总资产。`:'这笔订单还没有当前账号；保存后会把选中的号加入并开始使用。'):'请选择一笔现有订单。';
   return;
  }
  if(target.id==='swap-rental-lease'){
   const lease=rentalLeaseById(target.value);accountModal.nextLeaseId=lease?.id||'';
   const name=$('#swap-nextName'),ratio=$('#swap-nextRatio'),start=$('#swap-nextStart'),login=$('#swap-nextLogin'),password=$('#swap-nextPassword'),saveWrap=document.querySelector('[data-swap-save-wrap]'),note=document.querySelector('[data-swap-lease-note]');
   if(lease){
    if(name)name.value=QingchangRentalModel.displayName(lease);
    if(ratio)ratio.value=QingchangRentalModel.ratioCoinsToWan(rentalRatioPreset(lease));
    if(start)start.value='';
    if(login){login.value=lease.loginAccount||'';login.disabled=true;}
    if(password){password.value='';password.disabled=true;password.placeholder='使用租号资料中的密码';}
    if(saveWrap)saveWrap.hidden=true;
    if(note)note.textContent='已选择租号资料；开始余额仍需核对，密码不会复制到订单。';
   }else{
    if(login){login.value='';login.disabled=false;}
    if(password){password.value='';password.disabled=false;password.placeholder='可暂缺';}
    if(saveWrap)saveWrap.hidden=false;
    if(note)note.textContent='未选择租号资料：可以临时录入；勾选保存后会把登录账号和密码存入租号管理。';
   }
   return;
  }
   if(/^m-rental-(suit|helmet|armor|ammo)-used$/.test(target.id)){const prefix=target.id.split('-')[2];const node=document.querySelector(`[data-rental-item="${prefix}"]`);if(node)node.hidden=!target.checked;return;}
  if(target.dataset.accountSort!==undefined){accountSort=target.value;render();return;}
  if(target.hasAttribute('data-workflow-mode')){if(state.settings.setup.mode!==target.value){state.settings.setup.mode=target.value;state.settings.workflow={...QingchangWorkflowModel.preferences(state.settings.workflow),program:'',saved:false};persist();render();}return;}
  if(target.dataset.workflowPref){state.settings.workflow={...QingchangWorkflowModel.preferences(state.settings.workflow),[target.dataset.workflowPref]:target.checked};persist();return;}
  if(target.hasAttribute('data-highlight-session')){state.highlightSelectedSessionId=target.value;persist();render();return;}
  if(target.hasAttribute('data-memory-threshold'))return updateMemoryConfig({threshold:Number(target.value)});
  if(target.hasAttribute('data-memory-enabled'))return updateMemoryConfig({enabled:target.checked});
  if(target.hasAttribute('data-monitor-gpu')){const previous=monitorStatus?.config?.gpuId||'auto';target.disabled=true;try{monitorStatus=await api.configureMonitor({gpuId:target.value});state.settings.monitor=monitorStatus.config;persist();paintMonitorReadings(monitorStatus);}catch(error){target.value=previous;toast(error.message,true);}finally{target.disabled=false;}return;}
  if(target.hasAttribute('data-monitor-game')){monitorPid=Number(target.value)||0;return;}
  if(target.hasAttribute('data-live-monitor')){if(optimizationSampling)return;const cfg=state.settings.optimization ||= {};cfg.liveMonitor=target.value;optimizationDiagnosis=null;persist();render();return;}
  if(target.dataset.memoryName){const names=new Set(maintenanceStatus?.config.names||[]);target.checked?names.add(target.dataset.memoryName):names.delete(target.dataset.memoryName);return updateMemoryConfig({names:[...names]});}
  if(target.matches('#m-source')){$('#m-custom-wrap')?.classList.toggle('hidden',target.value!=='其他');return;}
  if(target.dataset.currentSegment!==undefined){const order=state.orders.find(x=>x.id===target.dataset.order);if(!order||!order.segments.some(x=>x.id===target.value))return;if(order.status!=='进行中'){target.value=order.activeSegmentId||'';toast('订单暂停或已结束时不能切换当前账号',true);return;}if(orderScreenshotPending){target.value=order.activeSegmentId||'';toast('截图正在读取，完成后再切换当前账号',true);return;}if(target.value!==order.activeSegmentId){target.value=order.activeSegmentId||'';toast('换号请使用“换号并留证”，避免覆盖旧账号余额和使用记录',true);return;}return;}
  if(target.dataset.orderSelect!==undefined){if(orderCorrection){toast('请先保存或放弃结算更正',true);render();return;}try{await flushSave();activeOrder=target.value;state.selectedOrderId=activeOrder;settlementFocus=null;orderRecordId='';orderEditingRecord=false;persist();render();window.scrollTo(0,0);}catch(error){toast('切换前保存失败：'+error.message,true);}return;}
  if(target.dataset.orderRecord!==undefined){orderRecordId=target.value;render();return;}
  if(target.dataset.orderBilling!==undefined){const order=editableOrder(target.dataset.id);if(order?.status==='未开始'){order.billingMode=target.value==='none'?'none':'rental';persistOrder(order);render();}return;}
  if(target.dataset.orderBasis!==undefined){const order=editableOrder(target.dataset.id);if(order?.status==='未开始'){order.billingBasis=target.value;persistOrder(order);render();}return;}
  if(target.dataset.suitBillingMode!==undefined){const order=editableOrder(target.dataset.order),segment=order?.segments.find(x=>x.id===target.dataset.segment);if(order&&segment&&orderWritable(order)){segment.suitBillingMode=target.value==='split'?'split':'suit';if(!orderCorrection)state.demo=false;persistOrder(order);render();refreshOrderFigures();}return;}
  if(target.dataset.priceUnit){const order=editableOrder(target.dataset.order),segment=order?.segments.find(x=>x.id===target.dataset.segment);if(order&&segment&&orderWritable(order)){segment[target.dataset.priceUnit+'PriceUnit']=target.value;if(!orderCorrection)state.demo=false;persistOrder(order);refreshOrderFigures();}return;}
  if(target.dataset.itemCashTreatment!==undefined){const order=editableOrder(target.dataset.order),segment=order?.segments.find(x=>x.id===target.dataset.segment);if(order&&segment&&orderWritable(order)){const prefix=target.dataset.itemCashTreatment;segment[prefix+'CashTreatment']=target.value;if(!orderCorrection)state.demo=false;persistOrder(order);refreshOrderFigures();}return;}
  if(target.id==='m-order-mode'){syncOrderCreateControls();return;}
  if(target.id==='m-order-basis'){
   if(target.value&&!String($('#m-order-ratio')?.value||'').trim()){const lease=rentalLeaseById(accountModal?.rentalLeaseId||''),ratio=QingchangRentalModel.ratioCoinsToWan(rentalRatioPreset(lease));if(ratio!=='')$('#m-order-ratio').value=ratio;}
   if(target.value==='cash-items'){
    const lease=rentalLeaseById(accountModal?.rentalLeaseId||'');
    for(const prefix of ['suit','helmet','armor','ammo']){const preset=rentalPricePreset(lease,prefix),price=$('#m-order-'+prefix+'-price'),unit=$('#m-order-'+prefix+'-unit');if(price&&!String(price.value||'').trim()&&preset.price!=null)price.value=preset.price;if(unit&&!String(unit.value||'').trim()&&preset.unit)unit.value=preset.unit;}
   }
   syncOrderCreateControls();return;
  }
  if(target.id==='m-order-suit-mode'){syncOrderCreateControls();return;}

  if(/^m-order-(suit|helmet|armor|ammo)-used$/.test(target.id)){const prefix=target.id.split('-')[2];document.querySelector('[data-create-item="'+prefix+'"]').hidden=!target.checked;return;}
  if(target.dataset.setting==='goal'){state.settings.goal=Number(target.value)||0;persist();render();return;}
  if(target.dataset.itemUnused){const o=editableOrder(target.dataset.order),seg=o?.segments.find(x=>x.id===target.dataset.segment);if(seg&&orderWritable(o)){seg[target.dataset.itemUnused+'Unused']=target.checked;persistOrder(o);render();}return;}
  if(target.dataset.orderField){updateOrderInput(target);return;}
  if(target.dataset.ratioWan){updateOrderInput(target);return;}
  if(target.dataset.seg){updateOrderInput(target);return;}
  if(target.dataset.shot)return saveOrderShot(target);
  if(target.dataset.setup){const key=target.dataset.setup;if(key==='mode'){try{await flushSave();const value=await api.configureMonitor({liveSource:target.value});monitorStatus=value;state.settings.monitor=value.config;state.settings.setup.mode=value.config.liveSource;toolControlDrafts.delete('monitor');mountedToolKey='';}catch(error){toast('监测来源未切换：'+error.message,true);render();return;}}else state.settings.setup[key]=target.value;if(['mode','profile'].includes(key))render();persist();return;}
  if(target.dataset.nvidiaField){const config=state.settings.optimization ||= {};config[`nvidia${target.dataset.nvidiaField[0].toUpperCase()}${target.dataset.nvidiaField.slice(1)}`]=target.value;delete config.nvidiaPending;persist();render();return;}
  if(target.id==='obs-scene'){loadObsSources().catch(e=>toast(e.message,true));return;}
  if(target.dataset.shortcut){return;}
  if(target.dataset.titleSelection==='font'){
    const index=Number(target.value);
    ensureTitleFont(index).then(()=>{
      applySelectedTitleField('font',index);
      if(page==='titles')render();
    }).catch(error=>toast(`字体没有下载成功：${error.message}`,true));
    return;
  }
  if(target.dataset.titleField){updateTitleSetting(target);return;}
});
appRoot.addEventListener('compositionend',event=>{if(event.target.dataset.search==='tools'){currentToolsView().search=event.target.value;render();return;}if(event.target.dataset.search==='loadouts'){loadoutsUi.search=event.target.value;const pos=event.target.selectionStart;render();const node=$('[data-search="loadouts"]');node?.focus();node?.setSelectionRange(pos,pos);}});
appRoot.addEventListener('focusout',event=>{
  const target=event.target;
  if(!target.matches?.('[data-coin-format]'))return;
  target.value=qingchangDomain.formatCoinInput(target.value);
  paintCoinInputHelp(target);
  if(target.dataset.seg||target.dataset.orderField||target.dataset.ratioWan)updateOrderInput(target);
  if(accountModal?.kind==='quick-entry')updateQuickPreview();
  if(accountModal?.kind==='rental-settlement'){
    try{accountModal.settlementDraft=readRentalSettlementForm(accountModal.settlementDraft);updateRentalSettlementPreview(accountModal.settlementDraft);}catch(_){}
  }
});
appRoot.addEventListener('input',(event)=>{
  const t=event.target;
  clearFormFieldError(t);
  paintCoinInputHelp(t);
  if(accountModal?.kind==='quick-linear-finish'&&(
    ['quick-linear-finish-income','quick-linear-finish-commission','quick-linear-finish-end','quick-linear-actual-fee'].includes(t.id)||
    t.matches?.('[name="quick-linear-split"]')
  )){
    refreshLinearFinishPreview();
    return;
  }
  if(t.matches('[data-highlight-bgm-start]')){
    const enhance=normalizedHighlightEnhance();
    enhance.bgm.startSec=Math.max(0,Math.min(enhance.bgm.durationSec,Number(t.value)||0));
    highlightCutUi.enhance=enhance;
    QingchangHighlightCutPage.patchEnhance(document.querySelector('.highlight-cut-page'),highlightCutStatus?.segments||[],highlightUiView());
    return;
  }
  if(t.matches('[data-highlight-game-volume]')){
    const enhance=normalizedHighlightEnhance();
    enhance.bgm.gameVolume=Math.max(0,Math.min(1,(Number(t.value)||0)/100));
    highlightCutUi.enhance=enhance;
    QingchangHighlightCutPage.patchEnhance(document.querySelector('.highlight-cut-page'),highlightCutStatus?.segments||[],highlightUiView());
    return;
  }
  if(t.matches('[data-highlight-bgm-volume]')){
    const enhance=normalizedHighlightEnhance();
    enhance.bgm.bgmVolume=Math.max(0,Math.min(1,(Number(t.value)||0)/100));
    highlightCutUi.enhance=enhance;
    QingchangHighlightCutPage.patchEnhance(document.querySelector('.highlight-cut-page'),highlightCutStatus?.segments||[],highlightUiView());
    return;
  }
  if(t.matches('[data-nvidia-vibrance-range]')){paintNvidiaVibranceDraft(t.value);return;}
  if(t.id==='m-order-income'||t.id==='m-order-commission'||t.name==='order-create-split')updateOrderCreateCommissionPreview();
  if(t.dataset.allocationLease){updateAllocationTotal();return;}
  if(accountModal?.kind==='rental-settlement'&&t.closest?.('.rental-settlement-editor')){
   try{
    const draft=readRentalSettlementForm(accountModal.settlementDraft);
    accountModal.settlementDraft=draft;
    updateRentalSettlementPreview(draft);
   }catch(_){}
   return;
  }
  if(t.dataset.quickField||t.closest?.('[data-quick-segment]')||t.closest?.('[data-quick-balance-segment]')){
    if(accountModal?.kind==='quick-entry'){
      accountModal.quickDirty=true;
      if(t.matches?.('[data-quick-amount-input="startCash"],[data-quick-amount-input="endCash"],[data-quick-amount-input="startAsset"],[data-quick-amount-input="endAsset"],[data-quick-seg-start],[data-quick-seg-end],[data-quick-seg-start-cash],[data-quick-seg-end-cash]')){
        accountModal.draft=QingchangQuickLedger.clearFeeOverride(accountModal.draft);
        accountModal.quickOverride=false;
        document.querySelectorAll('#quick-actual-fee,#quick-balance-actual-fee').forEach(node=>{node.value='';});
      }
      if(t.matches('[data-quick-seg-start],[data-quick-seg-start-cash]'))accountModal.manualStartTouched=true;
      if(t.id==='quick-actual-fee'&&accountModal.quickOverride===true&&!String(t.value).trim())accountModal.quickOverride=false;
    }
    updateQuickPreview();
    return;
  }
  if(t.id==='quick-note'){if(accountModal?.kind==='quick-entry')accountModal.quickDirty=true;return;}
  if(updateOrderInput(t))return;
  if(t.dataset.search==='tools'){currentToolsView().search=t.value;if(!event.isComposing)render();return;}
  if(t.id==='correction-reason'&&orderCorrection){orderCorrection.reason=t.value;return;}
  if(t.id==='title-color'){applyTitleColor(false);return;}
  if(t.dataset.titleSelection==='color'){applySelectedTitleField('color',t.value);return;}
  if(t.dataset.titleField){updateTitleSetting(t);return;}
  if(t.dataset.search==='orders'){orderSearch=t.value;const pos=t.selectionStart;render();const n=$('[data-search="orders"]');n?.focus();n?.setSelectionRange(pos,pos);return;}
  if(t.dataset.search==='accounts'){accountSearch=t.value;accountSelectedId='';const pos=t.selectionStart;render();const n=$('[data-search="accounts"]');n?.focus();n?.setSelectionRange(pos,pos);return;}
  if(t.dataset.search==='rental'){rentalSearch=t.value;rentalSelectedId='';const pos=t.selectionStart;render();const n=$('[data-search="rental"]');n?.focus();n?.setSelectionRange(pos,pos);return;}
  if(t.dataset.search==='loadouts'){loadoutsUi.search=t.value;if(event.isComposing)return;const pos=t.selectionStart;render();const n=$('[data-search="loadouts"]');n?.focus();n?.setSelectionRange(pos,pos);return;}
  if(t.dataset.rentalSwapSearch!==undefined){filterSwapLeases(t.value);return;}
  if(t.id==='title-text'){updateTitleText(t.value);return;}
});

appRoot.addEventListener('pointerdown',(event)=>{
  if(event.target.id!=='title-detail-canvas')return;
  const index=titleGlyphAtPointer(event,true);
  if(index<0){titleSelection.start=-1;titleSelection.end=-1;renderTitleDetail();return;}
  titleSelection.anchor=index;titleSelection.start=index;titleSelection.end=index;titleSelection.dragging=true;
  event.target.setPointerCapture(event.pointerId);event.preventDefault();renderTitleDetail();
});
appRoot.addEventListener('pointermove',(event)=>{
  if(!titleSelection.dragging||event.target.id!=='title-detail-canvas')return;
  const index=titleGlyphAtPointer(event,false);
  if(index<0)return;
  titleSelection.start=Math.min(titleSelection.anchor,index);
  titleSelection.end=Math.max(titleSelection.anchor,index);
  renderTitleDetail();
});
appRoot.addEventListener('pointerup',()=>{titleSelection.dragging=false;});
appRoot.addEventListener('pointercancel',()=>{titleSelection.dragging=false;});

let quickViewerDrag=null;
viewerLayer.addEventListener('pointerdown',event=>{
 if(!quickImageViewer||event.button!==0||(Number(quickImageViewer.zoom)||1)<=1)return;
 const stage=event.target.closest?.('.quick-image-viewer-stage');
 if(!stage)return;
 event.preventDefault();
 quickViewerDrag={pointerId:event.pointerId,stage,startX:event.clientX,startY:event.clientY,panX:Number(quickImageViewer.panX)||0,panY:Number(quickImageViewer.panY)||0};
 stage.classList.add('is-dragging');
 stage.setPointerCapture?.(event.pointerId);
});
viewerLayer.addEventListener('pointermove',event=>{
 if(!quickViewerDrag||event.pointerId!==quickViewerDrag.pointerId||!quickImageViewer)return;
 event.preventDefault();
 quickImageViewer.panX=quickViewerDrag.panX+event.clientX-quickViewerDrag.startX;
 quickImageViewer.panY=quickViewerDrag.panY+event.clientY-quickViewerDrag.startY;
 paintQuickImageViewer();
});
function finishQuickViewerDrag(event){
 if(!quickViewerDrag||event&&event.pointerId!==quickViewerDrag.pointerId)return;
 quickViewerDrag.stage.classList.remove('is-dragging');
 try{quickViewerDrag.stage.releasePointerCapture?.(quickViewerDrag.pointerId);}catch(_){}
 quickViewerDrag=null;
}
viewerLayer.addEventListener('pointerup',finishQuickViewerDrag);
viewerLayer.addEventListener('pointercancel',finishQuickViewerDrag);
viewerLayer.addEventListener('wheel',event=>{
 if(!quickImageViewer||!event.target.closest?.('.quick-image-viewer-stage'))return;
 event.preventDefault();
 const stage=event.target.closest('.quick-image-viewer-stage');
 const rect=stage.getBoundingClientRect();
 const oldZoom=Math.max(1,Math.min(3,Number(quickImageViewer.zoom)||1));
 const factor=Math.exp(-event.deltaY*.0014);
 const zoom=Math.max(1,Math.min(3,oldZoom*factor));
 if(zoom===oldZoom)return;
 const ratio=zoom/oldZoom,cx=rect.left+rect.width/2,cy=rect.top+rect.height/2;
 const pointX=event.clientX-cx,pointY=event.clientY-cy;
 quickImageViewer.zoom=zoom;
 quickImageViewer.panX=pointX-(pointX-(Number(quickImageViewer.panX)||0))*ratio;
 quickImageViewer.panY=pointY-(pointY-(Number(quickImageViewer.panY)||0))*ratio;
 if(zoom===1){quickImageViewer.panX=0;quickImageViewer.panY=0;}
 paintQuickImageViewer();
},{passive:false});

function updateTitleText(nextText) {
  const title=ensureTitleSettings(state.settings.title);
  const before=Array.from(title.text||'');
  const after=Array.from(nextText);
  let prefix=0;
  while(prefix<before.length&&prefix<after.length&&before[prefix]===after[prefix])prefix++;
  let suffix=0;
  while(suffix<before.length-prefix&&suffix<after.length-prefix&&before[before.length-1-suffix]===after[after.length-1-suffix])suffix++;
  const removed=before.length-prefix-suffix;
  const added=after.length-prefix-suffix;
  title.colors.splice(prefix,removed,...Array(added).fill(undefined));
  title.charStyles.splice(prefix,removed,...Array(added).fill(undefined));
  title.text=nextText;
  titleSelection.start=-1;titleSelection.end=-1;
  persist();drawTitle();
}

function updateTitleSetting(input) {
  const key=input.dataset.titleField;
  const title=ensureTitleSettings(state.settings.title);
  const value=input.type==='checkbox'?input.checked:input.type==='number'||key==='font'?Number(input.value):input.value;
  if(typeof value==='number'&&!Number.isFinite(value))return;
  title[key]=value;if(key==='fillColor')title.colors=[];
  persist();drawTitle();
}

document.addEventListener('pointerdown',event=>{
 if(shortcutBinder?.phase==='capturing'){
  event.preventDefault();event.stopImmediatePropagation();
 }
},true);
document.addEventListener('click',event=>{
 if(shortcutBinder?.phase==='capturing'||Date.now()<shortcutPointerGuardUntil){
  event.preventDefault();event.stopImmediatePropagation();
 }
},true);
document.addEventListener('keydown',(event)=>{
 if(shortcutBinder){
  if(shortcutBinder.phase==='capturing'){
   event.preventDefault();event.stopPropagation();
   if(event.key==='Escape')cancelShortcutBinding();
   return;
  }
  if(event.key==='Escape'){
   event.preventDefault();cancelShortcutBinding();return;
  }
 }
 if(recordingViewerId&&event.key==='Escape'){
  event.preventDefault();closeRecordingViewer();return;
 }
 if(quickImageViewer){
  if(event.key==='Escape'){event.preventDefault();closeQuickImageViewer();return;}
  if(event.key==='+'||event.key==='='){event.preventDefault();setQuickImageViewer({zoom:Math.min(3,(Number(quickImageViewer.zoom)||1)+.25)});return;}
  if(event.key==='-'){event.preventDefault();setQuickImageViewer({zoom:Math.max(1,(Number(quickImageViewer.zoom)||1)-.25)});return;}
  if(event.key==='0'){event.preventDefault();setQuickImageViewer({zoom:1});return;}
 }
 if(!accountModal)return;
 if(event.key==='Escape'){event.preventDefault();closeAccountModal();return;}
 if(event.key==='Enter'&&['quick-linear-start','quick-linear-swap','quick-linear-finish'].includes(accountModal.kind)&&event.target?.tagName!=='TEXTAREA'){
   event.preventDefault();
   saveModal();
   return;
 }
 if(event.key!=='Tab')return;
 const modal=document.querySelector('.modal');
 if(!modal)return;
 const focusable=[...modal.querySelectorAll('button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),a[href],summary,[tabindex]:not([tabindex="-1"])')].filter(node=>node.offsetParent!==null||node===document.activeElement);
 if(!focusable.length){event.preventDefault();modal.focus();return;}
 const first=focusable[0],last=focusable[focusable.length-1];
 if(event.shiftKey&&(document.activeElement===first||!modal.contains(document.activeElement))){event.preventDefault();last.focus();}
 else if(!event.shiftKey&&(document.activeElement===last||!modal.contains(document.activeElement))){event.preventDefault();first.focus();}
});
document.addEventListener('error',event=>{
 if(event.target?.matches?.('.recording-viewer-video')&&recordingViewerId){
  recordingViewerError='录像无法播放，文件可能已损坏、仍在保存，或当前系统缺少对应的视频解码器。';
  render();
  return;
 }
 if(!event.target?.matches?.('.quick-image-viewer-image')||!quickImageViewer)return;
 quickImageViewer={...quickImageViewer,error:'图片数据无法读取，可能已被清理、损坏，或不是有效的图片格式。'};
 renderQuickImageViewer({force:true});
},true);

let titleDrawVersion = 0;
const titleSelection = { start:-1, end:-1, anchor:-1, dragging:false };
let titleDetailGeometry = null;
async function drawTitle() {
  const canvas = $('#title-canvas');
  if (!canvas) return;
  const title = ensureTitleSettings(state.settings.title);
  const renderTitle = titleFontRenderValue(title);
  const revision = ++titleDrawVersion;
  const fontSpecs = new Set([`${Number(renderTitle.font)||0}:${Number(renderTitle.weight)||900}`]);
  renderTitle.charStyles.forEach((style,index)=>{if(style?.font!==undefined||style?.weight!==undefined){const effective=titleCharacterStyle(renderTitle,index);fontSpecs.add(`${effective.font}:${effective.weight}`);}});
  try { await Promise.all([...fontSpecs].map(spec=>{const [font,weight]=spec.split(':').map(Number);return document.fonts.load(`${weight} ${Number(renderTitle.size) || 88}px ${TITLE_FONTS[font][1]}`, renderTitle.text || '标题');})); }
  catch (_) { /* A missing local font falls back to the next installed font. */ }
  if (revision !== titleDrawVersion || page !== 'titles' || !canvas.isConnected) return;
  const glyphs = drawTitleCanvas(canvas, renderTitle);
  const detail = $('#title-detail-canvas');
  if (detail) {
    const cropWidth = 1000;
    const cropHeight = detail.height / 1.4;
    const cx = canvas.width * Number(renderTitle.x) / 100;
    const cy = canvas.height * Number(renderTitle.y) / 100;
    const sx = Math.max(0, Math.min(canvas.width - cropWidth, cx - cropWidth / 2));
    const sy = Math.max(0, Math.min(canvas.height - cropHeight, cy - cropHeight / 2));
    titleDetailGeometry = { sx, sy, cropWidth, cropHeight, glyphs };
    renderTitleDetail();
  }
  const fontLabel = $('#title-current-font');
  if (fontLabel) fontLabel.textContent = TITLE_FONTS[Number(title.font) || 0]?.[0] || TITLE_FONTS[0][0];
}
function titleSelectionRange() {
  if(titleSelection.start<0||titleSelection.end<0)return null;
  const length=Array.from(state.settings.title.text||'').length;
  if(titleSelection.start>=length)return null;
  return [titleSelection.start,Math.min(titleSelection.end,length-1)];
}
function renderTitleDetail() {
  const detail=$('#title-detail-canvas');const source=$('#title-canvas');const geometry=titleDetailGeometry;
  if(!detail||!source||!geometry)return;
  const ctx=detail.getContext('2d');const scale=detail.width/geometry.cropWidth;
  ctx.clearRect(0,0,detail.width,detail.height);
  ctx.drawImage(source,geometry.sx,geometry.sy,geometry.cropWidth,geometry.cropHeight,0,0,detail.width,detail.height);
  const range=titleSelectionRange();
  if(range){
    for(const glyph of geometry.glyphs){
      if(glyph.index<range[0]||glyph.index>range[1])continue;
      const b=glyph.bounds;const x=(b.left-geometry.sx)*scale;const y=(b.top-geometry.sy)*scale;const w=(b.right-b.left)*scale;const h=(b.bottom-b.top)*scale;
      ctx.fillStyle='rgba(40,105,232,.13)';ctx.strokeStyle='rgba(40,105,232,.82)';ctx.lineWidth=2;
      ctx.fillRect(x,y,w,h);ctx.strokeRect(x,y,w,h);
    }
  }
  syncTitleSelectionToolbar();
}
function titleGlyphAtPointer(event,requireClose) {
  const detail=$('#title-detail-canvas');const geometry=titleDetailGeometry;
  if(!detail||!geometry||!geometry.glyphs.length)return -1;
  const rect=detail.getBoundingClientRect();
  const px=(event.clientX-rect.left)*detail.width/rect.width;
  const py=(event.clientY-rect.top)*detail.height/rect.height;
  return titleGlyphAtDetailPoint(geometry,detail.width,px,py,requireClose);
}
function syncTitleSelectionToolbar() {
  const toolbar=$('#title-selection-toolbar');if(!toolbar)return;
  const range=titleSelectionRange();toolbar.hidden=!range;if(!range)return;
  const title=ensureTitleSettings(state.settings.title);
  const style=titleCharacterStyle(title,range[0]);
  const selected=Array.from(title.text).slice(range[0],range[1]+1).join('');
  $('#title-selection-label').textContent=`已选中 ${range[1]-range[0]+1} 字：${selected.length>18?`${selected.slice(0,18)}…`:selected}`;
  $('[data-title-selection="font"]').value=String(style.font);
  $('[data-title-selection="color"]').value=style.color;
  for(const [name,active] of Object.entries({weight:style.weight>=700,italic:style.italic,underline:style.underline,outline:Number(style.outline)>0,shadow:style.shadowEnabled})){
    const button=$(`[data-act="title-selection-${name}"]`);button?.classList.toggle('is-active',active);button?.setAttribute('aria-pressed',String(active));
  }
}
function applySelectedTitleField(key,value) {
  const range=titleSelectionRange();if(!range)return;
  const title=ensureTitleSettings(state.settings.title);
  for(let i=range[0];i<=range[1];i++){
    if(key==='color')title.colors[i]=value;
    else title.charStyles[i]={...(title.charStyles[i]||{}),[key]:value};
  }
  persist();drawTitle();
}
function toggleSelectedTitleEffect(name) {
  const range=titleSelectionRange();if(!range)return;
  const style=titleCharacterStyle(state.settings.title,range[0]);
  const changes={weight:style.weight>=700?400:900,italic:!style.italic,underline:!style.underline,outline:Number(style.outline)>0?0:4,shadowEnabled:!style.shadowEnabled};
  const key=name==='shadow'?'shadowEnabled':name;
  if(!(key in changes))return;
  applySelectedTitleField(key,changes[key]);
}
function resetSelectedTitleStyle() {
  const range=titleSelectionRange();if(!range)return;
  const title=ensureTitleSettings(state.settings.title);
  for(let i=range[0];i<=range[1];i++){delete title.charStyles[i];delete title.colors[i];}
  persist();drawTitle();
}
function applyTitleColor(notify=true) {
  const input=$('#title-text'),color=$('#title-color').value,title=ensureTitleSettings(state.settings.title);let range=titleSelectionRange();
  if(!range&&input.selectionEnd>input.selectionStart)range=[Array.from(input.value.slice(0,input.selectionStart)).length,Array.from(input.value.slice(0,input.selectionEnd)).length-1];
  if(!range){if(notify)toast('先在标题输入框或文字细节中选中要改色的文字',true);return;}
  for(let i=range[0];i<=range[1];i++)title.colors[i]=color;persist();drawTitle();if(notify)toast(`已为 ${range[1]-range[0]+1} 个字应用颜色`);
}

async function exportTitle(){const canvas=$('#title-canvas');if(!canvas)return;await drawTitle();const signature=QingchangOutputHandoff.revision(state.settings.title);try{const result=await api.saveTitle(canvas.toDataURL('image/png'));if(result.canceled)return;state.settings.outputHandoffs||={};state.settings.outputHandoffs.titles=QingchangOutputHandoff.exported(null,signature,Date.now(),result.file);persist();render();toast('标题 PNG 已保存，请在直播软件添加图片素材');}catch(error){toast('标题未导出：'+error.message,true);}}

function fillSystemInfo() {
  api.systemInfo().then(info=>{$('[data-hw="cpu"]')?.replaceChildren(document.createTextNode(`${info.cpuCores} 核`));$('[data-hw="memory"]')?.replaceChildren(document.createTextNode(`${info.memoryGb} GB`));}).catch(()=>{});
  if(state.settings.setup.mode==='obs'&&obsReady)refreshObsScenes().catch(error=>toast('OBS 场景未读取：'+error.message,true));
}
async function applyGpuNameOverride() {
  if (optimizationApplying) return;
  const accepted=await confirmSystemChange('改写显卡显示名称', [
    '将把显卡显示名称改写为 GTX 1050 Ti，并先保存当前注册表值。',
    '重启电脑后才会完整生效；可能影响依赖真实显卡型号的软件或驱动检测。',
    '可在同一位置恢复原始显卡名称。'
  ], '改写并备份');
  if(!accepted)return;
  optimizationApplying = true; render();
  try {
    const backup = await api.gpuSpoofSnapshot();
    const config = state.settings.optimization ||= {};
    config.gpuSpoofBackup = backup;
    config.gpuSpoofBackupAt = Date.now();
    await saveNow();
    await api.applyGpuSpoof(backup);
    config.gpuSpoofApplied = true;
    await saveNow();
    toast('显卡显示名称已写入；重启电脑后检查');
  } catch (error) { toast(`显卡名称未能完整改写：${error.message}`, true); }
  finally { optimizationApplying = false; optimizationInfo = null; if (page === 'optimize') render(); }
}
async function restoreGpuNameOverride({deferRender=false,quiet=false}={}) {
  if (optimizationApplying) return false;
  const config = state.settings.optimization || {};
  if (!config.gpuSpoofBackup){if(!quiet)toast('没有可恢复的显卡名称备份', true);return false;}
  const accepted=await confirmSystemChange('恢复原始显卡名称', [
    '将把之前保存的显卡注册表值写回本机。',
    '需要重启电脑后检查实际显示名称。'
  ], '恢复并重启后检查');
  if(!accepted)return false;
  optimizationApplying = true;if(!deferRender)render();
  try {
    await api.restoreGpuSpoof(config.gpuSpoofBackup);
    delete config.gpuSpoofBackup;
    delete config.gpuSpoofBackupAt;
    delete config.gpuSpoofApplied;
    await saveNow();
    if(!quiet)toast('已恢复原始显卡名称；重启电脑后检查');
    return true;
  } catch (error) { if(!quiet)toast(`恢复显卡名称失败：${error.message}`, true); return false; }
  finally { optimizationApplying = false; optimizationInfo = null; if (!deferRender&&page === 'optimize') render(); }
}
async function loadOptimizationInfo() {
  if (optimizationLoading) return;
  optimizationLoading = true;
  try { optimizationInfo = await api.optimizationInfo(); optimizationError = ''; }
  catch (error) { optimizationError = error.message || '本机检测失败，请稍后重新检测'; }
  finally { optimizationLoading = false; if (page === 'optimize') render(); }
}
async function refreshMaintenance() {
  if(maintenanceBusy)return;
  maintenanceBusy=true;maintenanceError='';render();
  try {
    const results=await Promise.allSettled([api.optimizationToolsStatus(),api.optimizationProcesses()]);
    if(results[0].status==='fulfilled')maintenanceStatus=results[0].value;else maintenanceError=results[0].reason.message;
    if(results[1].status==='fulfilled')maintenanceProcesses=results[1].value;else maintenanceError+=(maintenanceError?'；':'')+`后台程序读取失败：${results[1].reason.message}`;
  } finally {maintenanceBusy=false;if(page==='optimize')render();}
}
async function updateMemoryConfig(change) {
  if(maintenanceBusy)return;
  maintenanceBusy=true;render();
  try {maintenanceStatus=await api.configureOptimizationTools({...maintenanceStatus?.config,...change});maintenanceError='';}
  catch(error){maintenanceError=error.message;toast(error.message,true);}
  finally{maintenanceBusy=false;render();}
}
async function maintenanceAction(action,id,{deferRender=false,quiet=false}={}) {
  if(maintenanceBusy)return false;
  const disclosures={
    'start-background':['启用后台资源让位',['将降低所选已运行后台进程的调度优先级，支持时开启 Windows 效率模式。','程序切到前台后会恢复原设置；新开的进程需要重新启用。','不会结束进程或删除数据。']],
    'clean-memory':['清理后台程序工作集',['将请求 Windows 释放所选后台进程的工作集内存。','可能使程序短暂变慢或重新从磁盘读取数据；不会删除文件。','系统关键进程和当前前台程序不会被选中。']],
    'backup-cache':['备份并重建着色器缓存',['将先备份三角洲着色器缓存，再删除原缓存以便游戏重新生成。','需要先退出游戏；首次进入可能加载变慢。','可在同一页面恢复备份。']],
    'restore-cache':['恢复着色器缓存备份',['将用之前保存的缓存备份覆盖当前缓存。','请先退出游戏；覆盖后建议重新进入游戏核对。']]
  };
  if(disclosures[action]){
    const [title,points,label]=disclosures[action];
    if(!await confirmSystemChange(title,points,label||'继续'))return false;
  }
  maintenanceBusy=true;maintenanceError='';if(!deferRender)render();
  let completed=false;
  try {
    if(action==='start-background'){maintenanceStatus=await api.startBackgroundResources();if(!quiet)toast('后台资源让位已启用');completed=true;}
    if(action==='stop-background'){maintenanceStatus=await api.stopBackgroundResources();if(!quiet)toast(maintenanceStatus.resource.count?'仍有进程等待恢复，请查看提示':'后台程序已恢复',maintenanceStatus.resource.count>0);completed=true;}
    if(action==='select-maintenance-game'){const file=await api.selectNvidiaGame();if(!file)return;const cfg=state.settings.optimization ||= {};cfg.nvidiaGame=file;delete cfg.nvidiaPending;await saveNow();maintenanceCache=null;}
    const executable=state.settings.optimization?.nvidiaGame||optimizationInfo?.gamePath||'';
    if(action==='clean-memory'){const result=await api.cleanOptimizationMemory();if(!quiet)toast(`工作集减少 ${result.releasedMb} MB；${result.rows.length} 个进程参与`,result.rows.some(x=>!x.ok)||!result.rows.length);completed=true;}
    if(['select-maintenance-game','inspect-cache'].includes(action)){maintenanceCache=await api.inspectOptimizationCache(executable);completed=true;}
    if(action==='backup-cache'){await api.backupOptimizationCache(executable);maintenanceCache=await api.inspectOptimizationCache(executable);if(!quiet)toast('着色器缓存已备份，下次进入游戏会重新生成');completed=true;}
    if(action==='restore-cache'){await api.restoreOptimizationCache(id);maintenanceCache=await api.inspectOptimizationCache(executable);if(!quiet)toast('原着色器缓存已恢复');completed=true;}
  } catch(error){maintenanceError=error.message;if(!quiet)toast(error.message,true);}
  finally {try{maintenanceStatus=await api.optimizationToolsStatus();}catch(error){maintenanceError=error.message;}maintenanceBusy=false;if(!deferRender&&page==='optimize')render();}
  return completed;
}
async function applyPerformancePower(confirmed = false,{deferRender=false,quiet=false}={}) {
  if (!confirmed) {
    const accepted=await confirmSystemChange('启用 Windows 高性能电源计划', [
      '将切换当前 Windows 电源计划，并记录原方案以便恢复。',
      '高性能计划可能提高耗电和发热；建议插电并观察实际帧率与温度。',
      '如果没有改善，可在同一页面恢复原电源计划。'
    ], '启用高性能计划');
    if(!accepted)return false;
  }
  const previous = state.settings.optimization?.previousPowerGuid;
  try {
    const before = await api.optimizationInfo();
    if (before.highPerformance) { optimizationInfo = before; if(!deferRender)render(); if(!quiet)toast('当前已经是 Windows 高性能电源计划'); return true; }
    state.settings.optimization = { ...(state.settings.optimization || {}), previousPowerGuid: previous || before.powerGuid, previousPowerGuidAt: previous ? state.settings.optimization?.previousPowerGuidAt : Date.now() };
    await saveNow();
    await api.applyPerformancePower();
    optimizationInfo = await api.optimizationInfo();
    if(!deferRender)render(); if(!quiet)toast('已启用高性能计划；原电源计划已记下，可随时恢复'); return true;
  } catch (error) { optimizationInfo = null; optimizationError = ''; if(!deferRender)render(); if(!quiet)toast(`未能启用高性能计划：${error.message}`, true); return false; }
}
async function restorePerformancePower({deferRender=false,quiet=false}={}) {
  const previous = state.settings.optimization?.previousPowerGuid;
  if (!previous){if(!quiet)toast('没有可恢复的原电源计划', true);return false;}
  const accepted=await confirmSystemChange('恢复原 Windows 电源计划', [
    '将把当前电源计划切换回轻场应用前记录的方案。',
    '如果其他软件在此期间切换过电源计划，请先确认当前状态再恢复。'
  ], '恢复原电源计划');
  if(!accepted)return false;
  try {
    await api.restorePowerPlan(previous);
    delete state.settings.optimization.previousPowerGuid;
    delete state.settings.optimization.previousPowerGuidAt;
    await saveNow();
    optimizationInfo = await api.optimizationInfo();
    if(!deferRender)render(); if(!quiet)toast('已恢复原电源计划'); return true;
  } catch (error) { optimizationInfo = null; optimizationError = ''; if(!deferRender)render(); if(!quiet)toast(`未能恢复原电源计划：${error.message}`, true); return false; }
}
const OPT_GROUPS = {
  gameMode: [['gameMode', 1]], capture: [['backgroundCapture', 0], ['appCapture', 0]],
  mouse: [['mouseSpeed', '0'], ['mouseThreshold1', '0'], ['mouseThreshold2', '0']],
  keyboard: [['keyboardDelay', '0'], ['keyboardSpeed', '31']],
  startup: [['startupDelay', 0]], animation: [['windowAnimation', '0']],
  lastAccess: [['lastAccess', 0x80000003]], shortNames: [['shortNames', 1]],
  nvme: [['nvmeMemory', 1], ['nvmeLog', 0], ['nvmeIdle', 0]]
};
const OPT_GROUP_LABELS = {
  gameMode: '启用 Windows 游戏模式',
  capture: '关闭 Windows 后台游戏捕获',
  mouse: '关闭 Windows 指针精确度',
  keyboard: '调整键盘重复延迟',
  startup: '关闭开机启动延迟',
  animation: '关闭窗口最小化动画',
  lastAccess: '关闭 NTFS 最后访问更新',
  shortNames: '关闭 8.3 短文件名创建',
  nvme: '修改 NVMe 存储驱动参数'
};
async function applyOptimizationTweak(group, { confirmed = false, deferRender = false, quiet = false } = {}) {
  const actions = OPT_GROUPS[group];
  if (!actions) return;
  if (!confirmed) {
    const accepted=await confirmSystemChange(OPT_GROUP_LABELS[group] || '修改 Windows 系统设置', [
      '轻场会先保留电脑当前的设置，再帮你调整；以后随时能从备份与还原里恢复。',
      '这项修改会影响本机 Windows 行为；部分项目需要管理员权限或重启后生效。',
      '可在同一位置按保存的原值恢复。'
    ], '应用并校验');
    if(!accepted)return false;
  }
  try {
    const config = state.settings.optimization ||= {};
    const backup = config.tweakBackup ||= {};
    const backupAt = config.tweakBackupAt ||= {};
    const before = await api.optimizationInfo();
    for (const [id, value] of actions) {
      const current = before.tweaks[id];
      if (current.exists && current.value === value) continue;
      if (!backup[id]) { backup[id] = current; backupAt[id] = Date.now(); await saveNow(); }
      await api.setOptimization(id, value);
    }
    optimizationInfo = await api.optimizationInfo();
    const live=['mouse','keyboard'].includes(group)?await api.syncOptimizationInput(group):null;
    if(!deferRender)render();
    if(!quiet)toast(live?live.detail:'设置已经生效；原来的状态已保存，随时可以恢复',live?.liveApplied===false);
    return true;
  } catch (error) { optimizationInfo = null; if(!deferRender)render(); if(!quiet)toast(`应用失败：${error.message}`, true); return false; }
}
async function applyRoleOptimization() {
  if (optimizationApplying) return;
  const role = state.role;
  const accepted=await confirmSystemChange(`${role==='主播'?'主播稳播':'陪玩高帧'}方案`, [
    '将启用 Windows 游戏模式、关闭 Windows 后台游戏捕获；陪玩方案还会切换高性能电源计划。',
    '每项都会先保存原值并可单独恢复；不会改动游戏文件或显卡全局配置。',
    '部分项目可能需要管理员权限，电源计划可能提高耗电和发热。'
  ], '应用方案');
  if(!accepted)return;
  optimizationApplying = true;
  render();
  try {
    for (const group of ['gameMode', 'capture']) {
      if (!await applyOptimizationTweak(group, { confirmed: true })) return;
    }
    if (role === '打手' && !await applyPerformancePower(true)) return;
    toast(`${role === '主播' ? '主播稳播' : '陪玩高帧'}方案已应用，可在各项设置处恢复`);
  } finally { optimizationApplying = false; if (page === 'optimize') render(); }
}
async function restoreAllOptimization() {
  if (optimizationApplying) return;
  const accepted=await confirmSystemChange('恢复轻场修改的系统设置', [
    '将按加密保存的原值恢复注册表项和 Windows 电源计划。',
    '不会自动恢复游戏着色器缓存、帧修复备份、NVIDIA 配置或显卡名称；这些需要逐项确认。',
    '部分项目需要重启或重新登录后完全生效。',
    '如果其他软件在此期间修改过同一项，请先确认当前值再恢复。'
  ], '恢复原设置');
  if(!accepted)return;
  optimizationApplying = true; render();
  try {
    const config = state.settings.optimization || {};
    const entries = Object.entries(config.tweakBackup || {}).reverse();
    const inputGroups=new Set(entries.map(([id])=>id.startsWith('mouse')?'mouse':id.startsWith('keyboard')?'keyboard':'').filter(Boolean));
    for (const [id, before] of entries) {
      await api.restoreOptimization(id, before);
      delete config.tweakBackup[id];
      delete config.tweakBackupAt?.[id];
      await saveNow();
    }
    if (config.previousPowerGuid) {
      await api.restorePowerPlan(config.previousPowerGuid);
      delete config.previousPowerGuid;
      delete config.previousPowerGuidAt;
      await saveNow();
    }
    for(const group of inputGroups){const result=await api.syncOptimizationInput(group,true);if(!result.liveApplied)toast(result.detail,true);}
    optimizationInfo = await api.optimizationInfo();
    toast('轻场修改的设置已恢复');
  } catch (error) { toast(`恢复尚未完成：${error.message}`, true); }
  finally { optimizationApplying = false; optimizationInfo = null; if (page === 'optimize') render(); }
}
async function restoreOptimizationTweak(group) {
  const actions = OPT_GROUPS[group];
  if (!actions) return;
  const accepted=await confirmSystemChange(`恢复${OPT_GROUP_LABELS[group]||'系统设置'}的原值`, [
    '将把这项设置恢复到轻场应用前保存的原值。',
    '部分项目需要重启或重新登录后完全生效。'
  ], '恢复原设置');
  if(!accepted)return;
  const backup = state.settings.optimization?.tweakBackup || {};
  try {
    for (const [id] of actions.slice().reverse()) {
      if (!backup[id]) continue;
      await api.restoreOptimization(id, backup[id]);
      delete backup[id];
      delete state.settings.optimization?.tweakBackupAt?.[id];
      await saveNow();
    }
    const live=['mouse','keyboard'].includes(group)?await api.syncOptimizationInput(group,true):null;
    optimizationInfo = await api.optimizationInfo(); render(); toast(live?`原设置已恢复；${live.detail}`:'已恢复这项设置的原值',live?.liveApplied===false);
  } catch (error) { optimizationInfo = null; render(); toast(`恢复失败：${error.message}`, true); }
}
function captureToolOrigin(){return QingchangToolTask.capture({page,role:state.role,phase:workflowPhase,orderId:page==='settlement'?activeOrder:state.selectedOrderId,step:settlementFocus?.step,recordId:orderRecordId,accountId:accountSelectedId,accountView,accountSearch,accountSort,scroll:scrollY});}
function openWorkflowTool(key,{fromPrimaryNav=false}={}){
 recordingPrimaryNav=!!fromPrimaryNav&&['recording','highlight-cut'].includes(key);
 rememberToolControls();if(!currentToolKey()&&page!=='highlights'||!toolOrigin||toolOrigin.role!==state.role)toolOrigin=captureToolOrigin();
 if(key==='tools'){page='tools';toolOrigin=null;delete state.settings.toolTask;persist();renderWithMotion('.q-content',{axis:'x',direction:1,distance:10});return;}
 const target=QingchangToolsPage.route(key);if(!target)return;state.settings.toolTask=toolOrigin;persist();
 if(['network','sound'].includes(key))diagnosticOrigin=toolOrigin.page==='streamer-home'?toolOrigin.phase:'tools';
 page=target.page;if(page==='recording')recordingSubpage=target.subpage==='highlight'?'highlight':'recordings';if(page==='setup')setupToolTab=target.tab;if(page==='optimize'){optimizationTab=target.tab;optimizationEntry=key;}
 renderWithMotion('.tool-workspace',{axis:'x',direction:1,distance:10});window.scrollTo(0,0);
 if(key==='repair')frameRepairPage.refresh();if(key==='sound')preflightPage.refresh();if(key==='comparison')performancePage.refresh();if(key==='maintenance')refreshMaintenance();
}
async function returnFromTool(){
 rememberToolControls();preflightPage?.leave();await flushSave();const task=QingchangToolTask.resolve(toolOrigin,state);state.role=task.role;page=task.page;workflowPhase=task.phase;
 if(task.orderId&&state.orders.some(o=>o.id===task.orderId)){activeOrder=task.orderId;state.selectedOrderId=task.orderId;settlementFocus={orderId:task.orderId,step:task.step};orderRecordId=task.recordId;}
 accountSelectedId=task.accountId;accountView=task.accountView;accountSearch=task.accountSearch;accountSort=task.accountSort;
 if(page==='streamer-home')await workflowPreparation.refreshReadiness();
 const returnSelector=page==='escort-home'?'.quick-home':page==='streamer-home'?'.workflow-page':'.q-content';
 renderWithMotion(returnSelector,{axis:'x',direction:-1,distance:10});window.scrollTo(0,task.scroll);persist();if(task.missing)toast('原订单已不存在，已返回陪玩工作台',true);
}
function outputInfo(kind){const H=QingchangOutputHandoff,checks=state.settings.outputHandoffs||{};
 if(kind==='filters'){const value=state.settings.setup.streamFilter,signature=H.revision({params:QingchangStreamFilter.signature(QingchangStreamFilter.normalize(value?.params)),file:value?.lastExport?.file||''});const valid=!!value?.lastExport?.file&&value.lastExport.signature===QingchangStreamFilter.signature(QingchangStreamFilter.normalize(value.params));return {signature,check:checks.filters,valid};}
 if(kind==='titles'){const signature=H.revision(state.settings.title);return {signature,check:checks.titles,valid:!!checks.titles?.file&&checks.titles.signature===signature};}
 return {signature:appInfo.runtimeId,check:checks.avatar,valid:checks.avatar?.signature===appInfo.runtimeId,runtime:appInfo.runtimeId};
}
function mountOutputHandoff(){const key=currentToolKey();if(!['titles','filters','avatar'].includes(key))return;const info=outputInfo(key),status=QingchangOutputHandoff.status(info.check,info.signature,info.runtime),confirmed=status==='confirmed';
 const names={filters:'滤镜',titles:'标题图片',avatar:'安全输出画面'},steps={filters:['导出直播伴侣预设包，保留 ZIP 文件。','在直播伴侣的游戏素材中选择“滤镜 → 预设效果 → 导入预设”，选择刚才导出的文件。','选中轻场预设并开启滤镜，核对预览与观众画面后确认。'],titles:['导出透明背景 PNG，记住保存位置。','在直播伴侣或 OBS 中添加图片素材，选择导出的 PNG。','调整位置与大小，核对观众输出后确认。'],avatar:['打开独立安全输出画面。','在直播软件中添加窗口采集，选择轻场安全输出窗口。','切换一次安全场景，核对未暴露账号资料或玩家 ID 后确认。']};
 const node=document.createElement('section');node.className='tool-handoff'+(confirmed?' is-confirmed':'');node.innerHTML='<h2>'+names[key]+'接入确认</h2><p>'+(confirmed?'已由你确认接入，实际直播画面仍以直播软件为准。':status==='changed'?'内容已变化，请重新输出并接入。':status==='recheck'?'应用已重开，请重新核对输出窗口来源。':info.valid?'已输出，等待你在直播软件接入并核对。':'先完成输出，再到直播软件中接入。')+'</p><ol>'+steps[key].map(x=>'<li>'+x+'</li>').join('')+'</ol><button class="btn '+(confirmed?'':'primary')+'" data-act="handoff-confirm" data-kind="'+key+'" '+(!info.valid?'disabled':'')+'>'+(confirmed?'再次确认当前画面':'我已在直播软件核对')+'</button>';
 document.querySelector('[data-tool-workspace]')?.append(node);
}
async function confirmOutputHandoff(kind){const info=outputInfo(kind);if(!info.valid)return toast('请先输出当前内容，再核对接入',true);const next=structuredClone(state);next.settings.outputHandoffs||={};const check=info.check?.signature===info.signature?info.check:QingchangOutputHandoff.exported(null,info.signature,null,state.settings.setup.streamFilter?.lastExport?.file||'');next.settings.outputHandoffs[kind]=QingchangOutputHandoff.confirm(check,info.signature,Date.now(),info.runtime);await commitState(next);render();toast('已记录你对当前画面的确认');}

async function workflowAction(act,target){
 if(act==='workflow-alert-open'){const session=QingchangWorkflowModel.currentSession(state);if(QingchangWorkflowProgress.recordAction(session,target.dataset.eventKey,target.dataset.tool))persist();return openWorkflowTool(target.dataset.tool);}
 if(act==='workflow-order-step')return showOrderStage(target.dataset.id,Number(target.dataset.step)||2);
 if(act==='workflow-tool')return openWorkflowTool(target.dataset.tool,{fromPrimaryNav:!!target.closest?.('.d-sidebar')});
 if(act==='workflow-swap-account')return openSwapAccount(target.dataset.id);
 if(act==='workflow-return-prepare'||act==='workflow-return-diagnostic')return returnFromTool();
 if(act==='workflow-confirm-program'){workflowPreparation.confirm('program');return;}
 if(act==='workflow-confirm-picture'){workflowPreparation.confirm('picture');return;}
 if(act==='workflow-skip-check'){workflowPreparation.skip(target.dataset.key);return;}
 if(act==='workflow-continue-session'){recoveredSession=false;render();return;}
 if(act==='workflow-toggle-preparation'){workflowPreparationExpanded=!workflowPreparationExpanded;renderWithMotion('.workflow-focus');return;}
 if(act==='workflow-phase'){if(workflowPhase===target.dataset.phase)return;workflowPhase=target.dataset.phase;workflowPreparationExpanded=false;if(workflowPhase==='prepare')await workflowPreparation.refreshReadiness();renderWithMotion('.workflow-focus');return;}
 if(act==='workflow-retry-cleanup')return workflowPreparation.cleanup();
 if(act==='workflow-next-stream'){workflowPhase='prepare';workflowPreparation.reset();render();return;}
 if(act==='workflow-choose-program'){try{const file=await api.pickWorkflowProgram();if(file){state.settings.workflow={...QingchangWorkflowModel.preferences(state.settings.workflow),program:file};persist();if(workflowPreparation.status().preparedAt)await workflowPreparation.prepareProgram();render();}}catch(error){toast(error.message,true);}return;}
 if(act==='workflow-save-preferences'){state.settings.workflow={...QingchangWorkflowModel.preferences(state.settings.workflow),saved:true};persist();render();return;}
 if(act==='workflow-prepare'){state.settings.workflow={...QingchangWorkflowModel.preferences(state.settings.workflow),saved:true};persist();return workflowPreparation.prepare();}
 if(act==='workflow-start-timer')return startWorkflowSession();
 if(act==='workflow-finish-stream'){if(!state.stream.active)return;return toggleStream();}
 if(act==='workflow-export-clips'){const session=QingchangWorkflowModel.currentSession(state);if(!session)return;try{await flushSave();const result=await api.exportHighlights(session.id,'csv');if(!result.canceled)toast('本场标记已导出');}catch(error){toast(error.message,true);}return;}
}
function workflowAlertMarkup(x,active){const guide=QingchangMonitorAlerts.guidance(x.id,active),session=QingchangWorkflowModel.currentSession(state),event=[...(session?.anomalyEvents||[])].reverse().find(e=>e.kind===x.id&&!e.recoveredAt);return `<div class="workflow-alert-detail"><strong>${esc(x.title)}</strong><p>${esc(x.detail)}</p><p>${esc(guide.reason)}</p><p>${esc(guide.next)}</p><button class="btn sm" data-act="workflow-alert-open" data-tool="${guide.tool}" data-event-key="${esc(event?.key||'')}">${guide.label}</button>${event?.viewedAt?'<small>已查看处理入口；仍按新数据判断是否恢复。</small>':''}</div>`;}
function captureWorkflowEvents(value){if(!state||commitBusy)return;const session=QingchangWorkflowModel.currentSession(state);if(QingchangWorkflowProgress.capture(session,value?.alerts))persist();}
function paintWorkflowLiveStatus(value){const node=$('[data-workflow-live-status]');if(!node)return;const status=QingchangWorkflowProgress.summary(value,Date.now(),state.settings.setup.mode);const html=`<div class="workflow-status-heading"><strong>${esc(status.title)}</strong><p>${esc(status.detail)}</p>${status.tool?`<button class="btn sm" data-act="workflow-tool" data-tool="${status.tool}">${status.label}</button>`:''}</div>${status.warnings.map(x=>workflowAlertMarkup(x,status.warnings)).join('')}`;if(node.innerHTML!==html){const focused=node.contains(document.activeElement)?document.activeElement:null,act=focused?.dataset.act,key=focused?.dataset.eventKey,tool=focused?.dataset.tool;node.innerHTML=html;if(focused)[...node.querySelectorAll('button')].find(x=>x.dataset.act===act&&x.dataset.eventKey===key&&x.dataset.tool===tool)?.focus({preventScroll:true});}node.classList.toggle('has-warning',status.level==='warning');node.dataset.level=status.level;}

function paintMonitorReadings(value){const gpuSelect=document.querySelector('[data-monitor-gpu]');if(gpuSelect){const signature=JSON.stringify((value?.hardware?.gpus||[]).map(g=>[g.id,g.name,g.vendor]));if(gpuSelect.dataset.devices!==signature){gpuSelect.innerHTML=QingchangToolPages.gpuOptions(value,gpuSelect.value||value?.config?.gpuId||'auto');gpuSelect.dataset.devices=signature;}}const device=document.querySelector('[data-hardware-device]');if(device)device.textContent=QingchangToolPages.hardwareDevice(value);const warnings=document.querySelector('[data-hardware-warning-summary]');if(warnings)warnings.innerHTML=QingchangToolPages.hardwareWarnings(value);const hardware=document.querySelector('[data-tool-monitor-summary]');if(hardware)hardware.innerHTML=QingchangToolPages.monitorSummary(value,state.role);const live=document.querySelector('[data-monitor-stream-readings]');if(live)live.innerHTML=QingchangToolPages.streamSummary(value);}
function monitorStatusText(value){if(!value?.enabled)return '持续监测未开启，可读取一次电脑数据';const h=value.hardware,fresh=Number.isFinite(h?.at)&&Date.now()-h.at>=0&&Date.now()-h.at<=6500;return `${value.visible?'顶部悬浮条显示中':'顶部悬浮条已隐藏'} · ${fresh?'已读取电脑数据':'等待电脑读数'}${value.game?.state==='ready'&&Number.isFinite(value.game.fps)?' · 游戏 '+value.game.fps.toFixed(0)+' FPS':''}`;}
function monitorSensorText(value){const sensor=value?.hardware?.cpuSensors;return sensor?.state==='ready'?Number.isFinite(value?.hardware?.cpuTempC)&&Number.isFinite(value?.hardware?.cpuClockMhz)?'CPU 温度与实时频率已连接':Number.isFinite(value?.hardware?.cpuTempC)?'CPU 温度已连接；此型号未上报实时频率':'CPU 实时频率已连接；此型号未上报温度':sensor?.state==='driver-missing'?'CPU 传感器需要 PawnIO 驱动，点击安装后按向导完成。':sensor?.state==='permission'?'CPU 传感器需要管理员权限，请重新打开轻场。':sensor?.state==='unsupported'?'当前 CPU 没有返回兼容的传感器读数。':sensor?.state==='error'?'CPU 传感器采集失败，请检查驱动与权限。':'开始电脑监测或点击“读取一次”，将检测 CPU 传感器状态。';}
function monitorAlertsSummary(value){
 const a=value?.alerts,active=a?.active||[];
 const stateText=!value?.enabled?'开始监测后生效':!a?.enabled?'异常提醒已关闭':a.warming?'预热中 · 前 20 秒不提醒':active.length?`${active.length} 项持续异常`:a.liveArmed||a.gameArmed||Number.isFinite(value?.hardware?.at)&&Date.now()-value.hardware.at<=6500?'监测中 · 暂无持续异常':'等待新的电脑 / 游戏 / 推流数据';
 const soundText=a?.mutedUntil>Date.now()?'提示音已静音 10 分钟':a?.config?.sound?'提示音已开启':'提示音已关闭';
 return `<div class="alert-overview ${active.length?'has-warning':''}"><span class="alert-status-dot"></span><div><b>${esc(stateText)}</b><small>${esc(soundText)}</small></div><button class="btn sm" data-act="mute-monitor-alerts" ${!value?.enabled?'disabled':''}>${a?.mutedUntil>Date.now()?'取消静音':'静音 10 分钟'}</button></div>${active.map(x=>workflowAlertMarkup(x,active)).join('')}<details class="monitor-alert-history"><summary>本次提醒记录（${a?.history?.length||0}）</summary>${a?.history?.length?a.history.map(x=>`<p><time>${new Date(x.at).toLocaleTimeString('zh-CN',{hour12:false})}</time><span>${esc(x.title)}</span></p>`).join(''):'<p>尚无提醒记录，重新开始监测时清空。</p>'}</details>`;
}
function renderMonitorAlerts(cfg){const a=QingchangMonitorAlerts.normalize(cfg.alerts);return `<section class="monitor-alert-settings"><div class="monitor-alert-heading"><h3>异常提醒</h3><span>电脑硬件 · 游戏与推流</span></div><div data-monitor-alert-status aria-live="polite">${monitorAlertsSummary(monitorStatus)}</div><details class="monitor-options"><summary>提醒项目与阈值</summary><div class="monitor-alert-switches">${[['enabled','开启异常提醒'],['live','推流码率、帧率、OBS 跳帧及数据中断'],['hardware','硬件温度与持续高占用'],['game','游戏低帧率与数据中断'],['sound','播放系统提示音']].map(([key,label])=>`<label class="monitor-field-option"><input type="checkbox" data-alert-option="${key}" ${a[key]?'checked':''}>${label}</label>`).join('')}</div><div class="monitor-options-grid">${[['minBitrateKbps','码率下限（Kbps）',100,100000],['minStreamFps','推流帧率下限',1,120],['minGameFps','游戏帧率下限',1,500],['holdSeconds','游戏 / 推流持续秒数',4,60],['maxCpuTempC','CPU 温度提醒线（°C）',50,115],['maxGpuTempC','GPU 核心温度提醒线（°C）',50,110],['maxCpuPercent','CPU 占用提醒线（%）',50,100],['maxGpuPercent','GPU 占用提醒线（%）',50,100],['maxMemoryPercent','内存占用提醒线（%）',50,100],['maxVramPercent','显存占用提醒线（%）',50,100],['temperatureHoldSeconds','温度持续秒数',4,60],['hardwareHoldSeconds','高占用持续秒数',10,120]].map(([key,label,min,max])=>`<label>${label}<input class="input" type="number" data-alert-value="${key}" min="${min}" max="${max}" value="${a[key]}"></label>`).join('')}</div><p class="optimize-help">硬件默认提醒线：CPU 90°C、GPU 核心 85°C，持续 10 秒；CPU / 内存 90%、GPU / 显存 95%，持续 30 秒。它们是可调整的提醒线，不是所有型号统一的温度安全上限。核显的共享内存不计作独立显存容量。</p><p class="optimize-help">温度下降到提醒线以下 3°C、占用下降 5 个百分点，并稳定 5 秒后解除；缺失或过期数据停止判断，不能当作已经恢复正常。</p><p class="optimize-help">下限由你调整，并非自动判断最佳码率。修改后点击“保存监测条设置”。低值需持续达到设定秒数，且至少有 3 组新数据；恢复稳定 5 秒后解除。首次 20 秒不提醒，同一异常未恢复前不重复响铃，提示音至少间隔 60 秒。</p></details><p class="optimize-help">先取得本次新数据才判断中断；连续约 16 秒无新数据时提示，不把缺失值当成零。OBS 区分渲染跳帧、编码跳帧与网络丢帧，显示最近采样区间的增量；未推流不判断低码率。切屏、加载或主动下播也可能产生提醒，离开前可停止监测或关闭对应项目。</p></section>`;}
function updateMonitorAlertSummary(){const node=$('[data-monitor-alert-status]');if(!node)return;const html=monitorAlertsSummary(monitorStatus);if(node.dataset.lastMarkup!==html){const expanded=node.querySelector('details')?.open;node.innerHTML=html;node.dataset.lastMarkup=html;if(expanded)node.querySelector('details').open=true;}}
function readMonitorOptions(){return {gpuId:document.querySelector('[data-monitor-gpu]')?.value||monitorStatus?.config?.gpuId||'auto',liveSource:document.querySelector('[data-monitor-source]')?.value||'douyin',fields:[...document.querySelectorAll('[data-monitor-field]:checked')].map(x=>x.dataset.monitorField),displayId:$('#monitor-display').value,top:Number($('#monitor-top').value),opacity:Number($('#monitor-opacity').value),shortcut:monitorStatus?.config?.shortcut||state.settings.monitor?.shortcut||'Ctrl+Shift+F10',alerts:Object.fromEntries([...document.querySelectorAll('[data-alert-option]')].map(x=>[x.dataset.alertOption,x.checked]).concat([...document.querySelectorAll('[data-alert-value]')].map(x=>[x.dataset.alertValue,Number(x.value)]))) };}
function renderMonitorControls(){const cfg=monitorStatus?.config||state.settings.monitor||{displayId:'primary',opacity:1,top:0,shortcut:'Ctrl+Shift+F10'};const source=cfg.liveSource||state.settings.setup.mode||'douyin';const disabled=monitorBusy?'disabled':'';const toggleBadge=shortcutBadgeMarkup(state.settings.shortcuts?.monitorToggle);return `<section class="card realtime-monitor-card"><div class="card-head"><div><h2>游戏与直播实时监测</h2><p>按需勾选游戏、硬件和直播指标；顶部居中显示，鼠标点击穿透。</p></div><span class="pill ${monitorStatus?.enabled?'green':'blue'}">${monitorStatus?.enabled?'运行中':'顶部悬浮条'}</span></div><div class="monitor-sensor-setup"><span data-monitor-sensor-status>${esc(monitorSensorText(monitorStatus))}</span><div><button class="btn sm" data-act="retry-frame-monitor" ${monitorBusy||!monitorStatus?.enabled?'disabled':''}>重新检测游戏帧</button><button class="btn sm" data-act="probe-monitor" ${disabled}>检测 / 重新读取传感器</button><button class="btn sm" data-act="install-monitor-sensors">安装 CPU 传感器驱动</button><button class="btn sm" data-act="elevate-qingchang">以管理员身份重新打开</button></div></div><details class="monitor-optional"><summary>直播软件统计（可选）</summary><div data-monitor-stream-readings>${QingchangToolPages.streamSummary(monitorStatus)}</div><div class="monitor-source-row"><label>推流监测来源<select class="select" data-monitor-source ${disabled}><option value="douyin" ${source==='douyin'?'selected':''}>抖音直播伴侣</option><option value="obs" ${source==='obs'?'selected':''}>OBS Studio</option></select></label><button class="btn sm" data-act="workflow-tool" data-tool="setup">OBS 连接设置</button><span>OBS 地址和密码在开播方案中保存；选择来源后保存或开始监测。</span></div></details><details class="monitor-options"><summary>游戏进程与帧率采集</summary><div class="monitor-controls-row"><label>游戏进程<select class="select" data-monitor-game ${disabled}><option value="0">自动识别三角洲 / 暂只监测推流</option>${monitorProcesses.map(x=>`<option value="${x.pid}" ${monitorPid===x.pid?'selected':''}>${esc(x.name)} · ${x.pid}</option>`).join('')}</select></label><button class="btn" data-act="refresh-monitor" ${disabled}>刷新进程</button></div></details><p class="monitor-current-status" data-monitor-status>${esc(monitorStatusText(monitorStatus))}</p>${monitorError?`<div class="notice warn">${esc(monitorError)}</div>`:''}${monitorStatus?.game?.state==='permission'?'<button class="btn sm" data-act="elevate-qingchang">以管理员身份重新打开，启用游戏 FPS</button>':''}<details class="monitor-options"><summary>更多 CPU 与游戏帧读数</summary><div class="monitor-diagnostics">${QingchangMonitorDiagnostics.readings(monitorStatus).map(x=>`<div class="monitor-diagnostic" data-diagnostic="${x.key}">${QingchangMonitorHelp.label(x.key,x.label)}<strong>${esc(x.value)}</strong><small>${esc(x.reason)}</small></div>`).join('')}</div></details><details class="monitor-options"><summary>硬件、游戏与推流异常提醒</summary>${renderMonitorAlerts(cfg)}</details><details class="monitor-options"><summary>悬浮条显示指标</summary><div class="monitor-field-settings"><h3>显示指标</h3><div class="monitor-field-grid">${['hardware','game','live'].map(group=>`<div><span class="monitor-group-label">${{game:'游戏',hardware:'电脑硬件',live:'推流与 OBS'}[group]}</span>${QingchangMonitorFields.fields.filter(x=>x.group===group).map(x=>`<label class="monitor-field-option"><input type="checkbox" data-monitor-field="${x.key}" ${QingchangMonitorFields.normalize(cfg.fields).includes(x.key)?'checked':''} ${disabled}>${x.key==='streamFps'&&source==='obs'?'OBS 渲染 FPS':x.label}</label>`).join('')}</div>`).join('')}</div><p class="optimize-help">勾选后点击下方保存，运行中的悬浮条会立即更新。1% Low 为最近 30 秒最慢 1% 帧的平均帧时间换算，至少积累 100 帧后显示。支持检测 NVIDIA、AMD、英特尔显卡；实际温度、频率与占用取决于该型号和驱动。硬件不支持或数据过期时显示 —。</p><p class="optimize-help">原生帧读取模拟节奏或上报帧类型；生成帧只按明确上报的补帧类型统计，无法识别时显示“未上报”，不代表已关闭补帧。CPU 温度和实时频率使用本机传感器，频率为各核心平均值。</p></div></details><details class="monitor-options"><summary>位置、透明度与快捷键</summary><div class="monitor-options-grid"><label>显示器<select class="select" id="monitor-display"><option value="primary">主显示器</option>${(monitorStatus?.displays||[]).map(x=>`<option value="${esc(x.id)}" ${String(cfg.displayId)===x.id?'selected':''}>${esc(x.label)}</option>`).join('')}</select></label><label>顶部间距<input class="input" id="monitor-top" type="number" min="0" max="100" value="${cfg.top??0}"></label><label>不透明度<input class="input" id="monitor-opacity" type="number" min="0.4" max="1" step="0.05" value="${cfg.opacity??1}"></label><div class="monitor-shortcut-binding"><span>显示 / 隐藏快捷键</span>${toggleBadge}<button class="btn sm" data-nav="settings" data-settings-tab="shortcuts">在设置中管理</button></div></div></details><details class="monitor-options monitor-glossary"><summary>看懂这些监测名词</summary><div class="monitor-glossary-list">${Object.entries(QingchangMonitorHelp.terms).map(([key,entry])=>`<div><b>${QingchangMonitorHelp.label(key,entry.title)}</b><p>${esc(entry.text[0])}</p></div>`).join('')}</div></details><button class="btn sm monitor-save" data-act="save-monitor" ${disabled}>保存监测条设置</button><p class="optimize-help">${toggleBadge} 显示 / 隐藏。最小化轻场仍运行，关闭轻场停止采集。建议游戏使用无边框全屏；游戏 FPS 按实际提交画面的间隔计算，可能与补帧后的显示帧率不同。</p></section>`;}
async function refreshMonitorControls(){const result=await Promise.allSettled([api.monitorStatus(),api.monitorProcesses()]);if(result[0].status==='fulfilled')monitorStatus=result[0].value;if(result[1].status==='fulfilled')monitorProcesses=result[1].value;monitorError=result[0].status==='rejected'?result[0].reason.message:result[1].status==='rejected'?'游戏进程列表暂不可用，仍可监测电脑。':'';if(page==='optimize')render();}
async function monitorAction(action){if(monitorBusy)return;const options=['save-monitor','start-monitor'].includes(action)?readMonitorOptions():null;monitorBusy=true;render();try{if(action==='refresh-monitor')await refreshMonitorControls();if(options){toolControlDrafts.delete('monitor');mountedToolKey='';monitorStatus=await api.configureMonitor(options);state.settings.monitor=monitorStatus.config;state.settings.setup.mode=monitorStatus.config.liveSource;persist();}if(action==='start-monitor')monitorStatus=await api.startMonitor(monitorPid);if(action==='retry-frame-monitor')monitorStatus=await api.startMonitor(monitorStatus?.selected?.pid||monitorPid);if(action==='stop-monitor')monitorStatus=await api.stopMonitor();if(action==='probe-monitor')monitorStatus=await api.probeMonitor();monitorError='';}catch(error){monitorError=error.message;toast(error.message,true);}finally{monitorBusy=false;render();}}
function renderMateDiagnosis(result) {
  if(!result.available)return `<section class="live-monitor-result"><h3>抖音直播伴侣</h3><div class="notice">${esc(result.message)} 本次没有用历史记录补齐，也没有将缺失值计为零。</div></section>`;
  const value=(n,unit='')=>Number.isFinite(n)?`${Number(n.toFixed(1))}${unit}`:'未提供';
  return `<section class="live-monitor-result"><div class="live-monitor-result-head"><h3>抖音直播伴侣 · 本次推流统计</h3><span class="pill ${result.partial||result.lastAtExpired?'orange':'blue'}">${result.samples} 组新数据</span></div><div class="grid four"><div class="metric"><div class="metric-label">平均输出帧率</div><strong>${value(result.outputFpsAvg,' FPS')}</strong><small>最低 ${value(result.outputFpsMin,' FPS')}</small></div><div class="metric"><div class="metric-label">最低编码输入帧率</div><strong>${value(result.encodingFpsMin,' FPS')}</strong><small>编码端接收的帧率</small></div><div class="metric"><div class="metric-label">平均实际码率</div><strong>${value(result.bitrateAvg,' kbps')}</strong><small>本机推流统计</small></div><div class="metric"><div class="metric-label">推流掉帧速率峰值</div><strong>${value(result.dropRateMax,' 帧/秒')}</strong><small>编码掉帧速率 ${value(result.encodeDropRateMax,' 帧/秒')}</small></div></div><p class="optimize-help">本地日志约每 2 秒更新；掉帧速率由 SDK 日志给出，缺失时显示“未提供”，不等同于网络丢包率。${result.partial?' 本次新数据较少，请在持续推流时重新检查。':''}${result.lastAtExpired?' 最近一组数据已经过期，请检查推流是否继续。':''}</p></section>`;
}
async function sampleOptimization() {
  if (optimizationSampling) return;
  const samplingRole=state.role;
  optimizationSampling = true;
  optimizationDiagnosis = null;
  render();
  try {
    const useMate=state.role==='主播'&&(state.settings.optimization?.liveMonitor||'douyin')==='douyin';
    const obsStart = state.role === '主播' && !useMate && obsReady ? await obsRequest('GetStats').catch(() => null) : null;
    const samples = [],mateSamples=[],startedAt=Date.now();
    for (let i = 0; i < 7; i++) {
      if(i)await new Promise(resolve=>setTimeout(resolve,Math.max(0,startedAt+i*2000-Date.now())));
      const [hardware,mate]=await Promise.all([api.optimizationSample(),useMate?api.douyinTelemetry().catch(error=>({available:false,message:`日志读取失败：${error.message}`})):null]);
      samples.push(hardware);if(mate)mateSamples.push(mate);
    }
    const obsEnd = obsStart && obsReady ? await obsRequest('GetStats').catch(() => null) : null;
    const max = values => values.length ? Math.max(...values) : null;
    const nums = key => samples.map(x => x[key]).filter(x => Number.isFinite(x));
    const gpuNums = key => samples.map(x => x.gpu?.[key]).filter(x => Number.isFinite(x));
    if(state.role!==samplingRole)return;
    optimizationDiagnosis = {
      cpuMax: max(nums('cpuPercent')), memoryMax: max(nums('memoryUsedPercent')),
      gpuMax: max(gpuNums('utilization')), tempMax: max(gpuNums('temperatureC')),
      obs: obsStart && obsEnd ? {
        renderSkipped: Math.max(0, obsEnd.renderSkippedFrames - obsStart.renderSkippedFrames),
        outputSkipped: Math.max(0, obsEnd.outputSkippedFrames - obsStart.outputSkippedFrames),
        fps: Number(obsEnd.activeFps || 0).toFixed(1)
      } : null,
      mate:useMate?await api.summarizeDouyinTelemetry(mateSamples,startedAt):null
    };
    if(useMate){const cfg=state.settings.optimization ||= {};cfg.lastMateCheck={at:Date.now(),...optimizationDiagnosis.mate};persist();}
    toast('运行检查已完成');
  } catch (error) { toast(`运行检查失败：${error.message}`, true); }
  finally { optimizationSampling = false; if (page === 'optimize') render(); }
}
function obsSend(op,d) { if(!obsSocket||obsSocket.readyState!==WebSocket.OPEN)throw new Error('OBS 尚未连接');obsSocket.send(JSON.stringify({op,d})); }
function obsRequest(requestType,requestData={}) {
  return new Promise((resolve,reject)=>{if(!obsReady)return reject(new Error('OBS 尚未完成连接'));const requestId=`qingchang-${++obsReqId}`;const timer=setTimeout(()=>{obsPending.delete(requestId);reject(new Error(`OBS 请求超时：${requestType}`));},6000);obsPending.set(requestId,{resolve,reject,timer,requestType});obsSend(6,{requestType,requestId,requestData});});
}
function hashB64(value) { return crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)).then(hash=>btoa(String.fromCharCode(...new Uint8Array(hash)))); }
async function connectOBS() {
  const status=$('[data-obs-status]');const cfg=state.settings.setup;cfg.obsUrl=$('[data-setup="obsUrl"]')?.value||cfg.obsUrl;cfg.obsPassword=$('[data-setup="obsPassword"]')?.value??cfg.obsPassword??'';persist();
  if(obsSocket)try{obsSocket.close();}catch{}obsReady=false;if(status){status.textContent='连接中…';status.className='pill orange';}
  try {
    await new Promise((resolve,reject)=>{
      const ws=new WebSocket(cfg.obsUrl,'obswebsocket.json');obsSocket=ws;const timeout=setTimeout(()=>{try{ws.close();}catch{}reject(new Error('连接 OBS 超时，请确认 OBS WebSocket 已启用，默认端口为 4455。'));},5000);
      ws.onmessage=async(ev)=>{let msg;try{msg=JSON.parse(ev.data);}catch{return;}
        if(msg.op===0){try{const d=msg.d;let auth;if(d.authentication){const secret=await hashB64(cfg.obsPassword+d.authentication.salt);auth=await hashB64(secret+d.authentication.challenge);}obsSend(1,{rpcVersion:d.rpcVersion, ...(auth?{authentication:auth}:{}),eventSubscriptions:0});}catch(e){clearTimeout(timeout);reject(e);} }
        if(msg.op===2){obsReady=true;clearTimeout(timeout);resolve();}
        if(msg.op===7){const pending=obsPending.get(msg.d.requestId);if(pending){clearTimeout(pending.timer);obsPending.delete(msg.d.requestId);msg.d.requestStatus?.result?pending.resolve(msg.d.responseData||{}):pending.reject(new Error(msg.d.requestStatus?.comment||`OBS 请求失败：${pending.requestType}`));}}
      };
      ws.onerror=()=>{clearTimeout(timeout);reject(new Error('无法连接 OBS。请在 OBS「工具 → WebSocket 服务器设置」中开启连接。'));};
      ws.onclose=()=>{obsReady=false;if(status){status.textContent='已断开';status.className='pill';}};
    });
    const version=await obsRequest('GetVersion');const video=await obsRequest('GetVideoSettings');const sceneData=await obsRequest('GetSceneList');
    const statusText=$('[data-obs-status]');if(statusText){statusText.textContent=`已连接 · OBS ${version.obsVersion||''}`;statusText.className='pill green';}
    const sceneSelect=$('#obs-scene');if(sceneSelect)sceneSelect.innerHTML=(sceneData.scenes||[]).map(s=>`<option>${esc(s.sceneName)}</option>`).join('')||'<option>未发现场景</option>';
    await loadObsSources();state.settings.setup.obsDetectedVideo=video;persist();toast('OBS 已连接并读取当前画质与场景');
  } catch(error) { obsReady=false;if(status){status.textContent='连接失败';status.className='pill red';}toast(error.message||'OBS 连接失败',true); }
}
async function refreshObsScenes(){
 if(!obsReady)return;const select=$('#obs-scene');if(!select)return;const selected=select.value,scenes=await obsRequest('GetSceneList');if(!$('#obs-scene'))return;
 select.innerHTML=(scenes.scenes||[]).map(scene=>`<option ${scene.sceneName===selected?'selected':''}>${esc(scene.sceneName)}</option>`).join('')||'<option>未发现场景</option>';await loadObsSources();
}
async function loadObsSources() {
  if(!obsReady)return;const sceneName=$('#obs-scene')?.value;const scenes=await obsRequest('GetSceneList');const scene=(scenes.scenes||[]).find(s=>s.sceneName===sceneName)||scenes.scenes?.[0];if(!scene)return;
  const items=await obsRequest('GetSceneItemList',{sceneName:scene.sceneName});const select=$('#obs-source');if(select)select.innerHTML=(items.sceneItems||[]).map(x=>`<option value="${esc(x.sourceName)}">${esc(x.sourceName)}</option>`).join('')||'<option>此场景没有来源</option>';
}
async function applySetup() {
  if(state.settings.setup.mode==='douyin') { accountModal={kind:'setup-guide'};modal('抖音直播伴侣开播清单',`<div class="notice"><strong>画质参考：${esc(state.settings.setup.profile)}</strong><br>${renderSetupPlan()}<br>1. 在直播伴侣「直播设置」里选择对应分辨率、帧率和编码。<br>2. 上行码率根据刚刚测速和平台建议填写。<br>3. 添加安全场景，设置伴侣自己的场景快捷键。<br>4. 捕获轻场的安全直播画面窗口。<br>5. 开播前进行 60 秒试播检查。</div>`, '知道了');return; }
  if(!obsReady)return toast('请先连接 OBS',true);
  const accepted=await confirmSystemChange('应用轻场 OBS 画质配置', [
    '轻场会先备份当前 OBS 画质设置和配置名称，再创建并切换到“轻场开播方案”。',
    '会修改 OBS 的基础分辨率、输出分辨率和帧率；不会修改游戏文件。',
    '可在同一页面恢复之前备份的 OBS 画质。'
  ], '应用 OBS 配置');
  if(!accepted)return;
  try {
    const [backup, profileList]=await Promise.all([obsRequest('GetVideoSettings'),obsRequest('GetProfileList')]);state.settings.setup.obsBackup={at:safeNow(),video:backup,profileName:profileList.currentProfileName||''};persist();
    try { await obsRequest('CreateProfile',{profileName:'轻场开播方案'}); } catch {}
    try { await obsRequest('SetCurrentProfile',{profileName:'轻场开播方案'}); } catch {}
    const p=state.settings.setup.profile;const resolution=p==='stable'?{baseWidth:1280,baseHeight:720,outputWidth:1280,outputHeight:720,fpsNumerator:30,fpsDenominator:1}:{baseWidth:1920,baseHeight:1080,outputWidth:1920,outputHeight:1080,fpsNumerator:60,fpsDenominator:1};
    await obsRequest('SetVideoSettings',resolution);toast('当前 OBS 画质和配置名称已备份，轻场配置已应用。请回 OBS 核对输出与编码器。');render();
  } catch(error) { toast(`OBS 配置未完成：${error.message}`,true); }
}
async function restoreOBS() {
  const backup=state.settings.setup.obsBackup;if(!backup)return toast('没有 OBS 画质备份',true);if(!obsReady)return toast('请先连接 OBS',true);
  const accepted=await confirmSystemChange('恢复之前的 OBS 画质', [
    '将把 OBS 当前配置和画质设置恢复到轻场应用前保存的值。',
    '这会覆盖你之后在 OBS 中做的画质修改；请先确认没有其他未保存工作。'
  ], '恢复 OBS 画质');
  if(!accepted)return;
  try { if(backup.profileName)await obsRequest('SetCurrentProfile',{profileName:backup.profileName});await obsRequest('SetVideoSettings',backup.video);toast('已恢复之前备份的 OBS 画质'); }
  catch(error) { toast(`恢复 OBS 画质失败：${error.message}`,true); }
}
async function applyFilter() {
  const filter=FILTERS.find(x=>x.id===state.settings.setup.filter);if(state.settings.setup.mode==='douyin')return toast('抖音直播伴侣请在游戏画面滤镜或来源设置中按方案手动配置');
  if(!obsReady)return toast('请先连接 OBS 并读取游戏采集源',true);
  const source=$('#obs-source')?.value;if(!source||source.startsWith('此场景'))return toast('先选择 OBS 场景里的游戏采集源',true);
  const accepted=await confirmSystemChange('在 OBS 中应用直播滤镜', [
    `将只修改所选采集源“${source}”的滤镜，不会修改整屏或其他来源。`,
    '如果同名滤镜已存在，将更新其参数。',
    '可在 OBS 中手动关闭或删除该滤镜。'
  ], '应用滤镜');
  if(!accepted)return;
  try {
    const defaults=await obsRequest('GetSourceFilterDefaultSettings',{filterKind:'color_filter_v2'});const settings={...(defaults.defaultSettings||{})};
    if(filter.id==='cool'){if('hue_shift'in settings)settings.hue_shift=14;if('saturation'in settings)settings.saturation=-0.08;if('brightness'in settings)settings.brightness=-0.02;}
    if(filter.id==='contrast'){if('brightness'in settings)settings.brightness=-0.06;if('contrast'in settings)settings.contrast=0.22;if('gamma'in settings)settings.gamma=0.06;}
    const filterName=`轻场-${filter.title}`;try{await obsRequest('CreateSourceFilter',{sourceName:source,filterName,filterKind:'color_filter_v2',filterSettings:settings});}catch{await obsRequest('SetSourceFilterSettings',{sourceName:source,filterName,filterSettings:settings,overlay:true});}
    toast(`已在「${source}」上设置 ${filter.title}；只影响该游戏采集源`);
  } catch(error) { toast(`滤镜没有应用：${error.message}`,true); }
}
function confirmPreflightNetwork({target,uploadFirst,seconds=30}={}) {
 const targetLabel=target==='cloudflare'?'Cloudflare 目标 1.1.1.1':'阿里公共 DNS 目标 223.5.5.5';
 const points=[
  `连通性目标：${targetLabel}。ICMP 探测只测量时延和丢包，不修改 DNS，也不提交浏览记录。`,
  `本次计划发送约 ${Number(seconds)||30} 次 ICMP 探测包；无回应不代表直播链路一定丢包。`,
  '不会把账号密码、账目或业务截图作为探测内容。'
 ];
 if(uploadFirst)points.unshift('若同时进行上行测速，会连接 Cloudflare 测速服务 speed.cloudflare.com，并发送约 12 MB 测试数据；外部接收方的保存期限和处理地区由其实际服务规则决定，轻场不能承诺全部位于中国大陆境内。');
 return privacyDialog({
  title:uploadFirst?'网络测速与连通性探测':'发送 ICMP 连通性探测',
  lead:'以下操作会连接第三方网络目标；基础协议同意不能替代本次具体确认。',
  points,
  confirmLabel:'开始检查'
 });
}

let speedTestRunning=false,speedTestDisclosurePending=false;
async function speedTest({signal,onProgress=()=>{},quiet=false,confirmed=false}={}) {
 if(speedTestRunning||speedTestDisclosurePending||signal?.aborted)return false;
 if(!confirmed){
  speedTestDisclosurePending=true;
  let accepted=false;
  try{accepted=await confirmNetworkTestDisclosure();}finally{speedTestDisclosurePending=false;}
  if(!accepted||signal?.aborted)return false;
 }
 speedTestRunning=true;const status=$('[data-speed-status]');const buttons=$$('[data-act="speed-test"]');buttons.forEach(b=>b.disabled=true);
 const progress=text=>{onProgress(text);const current=$('[data-speed-status]');if(current){current.className='notice';current.textContent=text;}};
 state.settings.setup.lastUploadAt=0;persist();workflowPreparation.updateNetwork();
 const requestSignal=()=>AbortSignal.any([AbortSignal.timeout(20000),...(signal?[signal]:[])]);
 try{
  progress('正在连接测速端点，随后检测 3 轮上传，约发送 12 MB 测试数据…');
  const started=performance.now(),response=await fetch(`https://speed.cloudflare.com/__down?bytes=2500000&ts=${Date.now()}`,{cache:'no-store',signal:requestSignal()});if(!response.ok)throw Error('测速端点暂不可用');
  const data=await response.arrayBuffer(),down=data.byteLength*8/((performance.now()-started)/1000)/1e6;
  const payload=new Uint8Array(4000000);for(let offset=0;offset<payload.length;offset+=65536)crypto.getRandomValues(payload.subarray(offset,Math.min(offset+65536,payload.length)));
  let uploadMs=0;
  for(let round=0;round<3;round++){
   if(signal?.aborted)throw new DOMException('已停止测速','AbortError');
   progress(`正在检测上传速度 · 第 ${round+1} / 3 轮`);
   const start=performance.now(),upload=await fetch('https://speed.cloudflare.com/__up',{method:'POST',body:payload,cache:'no-store',signal:requestSignal()});if(!upload.ok)throw Error('上传测试端点暂不可用');await upload.arrayBuffer();uploadMs+=performance.now()-start;
  }
  if(signal?.aborted)throw new DOMException('已停止测速','AbortError');
  const up=payload.byteLength*3*8/(uploadMs/1000)/1e6;if(!Number.isFinite(up)||up<=0)throw Error('未获得有效上传数据');
  Object.assign(state.settings.setup,{lastUploadAt:Date.now(),lastUploadMbps:Number(up.toFixed(2)),lastDownloadMbps:Number(down.toFixed(2))});persist();workflowPreparation.updateNetwork();
  if(!quiet){render();toast(`上行 ${up.toFixed(1)} Mbps · ${QingchangPreflightModel.uploadAssessment(up,state.settings.setup.lastUploadAt).title}`);}return true;
 }catch(error){
  state.settings.setup.lastUploadAt=0;persist();workflowPreparation.updateNetwork();
  if(!signal?.aborted){progress('测速未完成：'+error.message+'。请检查连接后重试。');if(!quiet)toast('上传测速未完成，请重试',true);}return false;
 }finally{speedTestRunning=false;buttons.forEach(b=>{if(b.isConnected)b.disabled=false;});}
}
async function boot() {
  let loaded;try{loaded=await api.load();}catch(error){toast(error.message||'无法读取本地数据库',true);}
   ledgerLoadError=loaded?.error||'';
   state=loaded?.data||emptyData();state.recordings=QingchangRecordingModel.normalizeRecordingList(state.recordings);state.settings||={};state.settings.privacy={anonymousTelemetry:state.settings.privacy?.anonymousTelemetry!==false};state.settings.updates={channel:state.settings.updates?.channel==='beta'?'beta':'stable',betaAccessCode:String(state.settings.updates?.betaAccessCode||'').trim().slice(0,256)};state.settings.recording=QingchangRecordingModel.normalizeSettings(state.settings.recording);state.settings.streamReview=window.QingchangDouyinLiveModel.normalizeSettings(state.settings.streamReview);state.settings.shortcuts=QingchangShortcutModel.normalizeShortcuts(state.settings.shortcuts);state.settings.shortcutScopes=QingchangShortcutModel.normalizeScopes(state.settings.shortcutScopes);initializeSaving();initializeUpdaterSaveBarrier();if(loaded&&!loaded.error&&!loaded.data){state.demo=false;try{await saveNow();}catch(e){toast(e.message||'本机加密保存不可用',true);}}appInfo=await api.appInfo?.()||{};displayCompatStatus=await api.displayCompatGet?.().catch(error=>{console.error('显示兼容状态读取失败',error);return displayCompatStatus;})||displayCompatStatus;updaterStatus=await api.updaterStatus?.().catch(error=>{console.error('更新状态读取失败',error);return updaterStatus;})||updaterStatus;storageStatus=await api.storageStatus?.().catch(error=>{console.error('文件存储状态读取失败',error);return null;})||null;applyStorageAvailability(storageStatus);agreementStatus=await api.agreementStatus?.()||{};voiceprintConsent=await api.featureConsentStatus?.('voiceprint')||{granted:false};privacyNotices=await api.noticeStatus?.()||{screenshot:{at:''},microphone:{at:''}};closePreferenceMode=appInfo.closeBehavior==='tray'?'tray':'ask';api.onClosePreferenceChanged?.(value=>{closePreferenceMode=value.mode==='tray'?'tray':'ask';appInfo.closeBehavior=closePreferenceMode;if(typeof value.trayAvailable==='boolean')appInfo.trayAvailable=value.trayAvailable;if(page==='settings')render();});shortcutState=await api.shortcutStatus?.()||{};douyinCaptureStatus=await api.douyinCaptureStatus?.().catch(()=>douyinCaptureStatus)||douyinCaptureStatus;window.QingchangHighlights.migrate(state);const rentalMigrated=QingchangRentalModel.migrate(state);const quickMigrated=QingchangQuickLedger.migrate(state);const accountingMigrated=QingchangAccountingLedger.migrate(state);const loadoutsMigrated=QingchangLoadoutsModel.migrate(state);const activityMigrated=QingchangWorkflowProgress.migrate(state);const demoMigrated=migrateDemoLabels(state);if(!loaded?.error&&(QingchangAccountActivity.rollover(state)||rentalMigrated||quickMigrated||accountingMigrated||loadoutsMigrated||activityMigrated||demoMigrated))persist();
  const shortcutMigrated=QingchangShortcutModel.migrateLegacySettings(state.settings).changed;
  if(shortcutMigrated&&!loaded?.error)persist();
  if(!loaded?.error&&appInfo.runtimeId&&state.settings.workflowOwnerId!==appInfo.runtimeId){Object.assign(state.settings,{workflowOwnerId:appInfo.runtimeId,workflowOwnedMonitor:false,workflowOwnedPicture:false});persist();}
  api.onVisibilityMode?.(applyAppVisibilityMode);
  api.onTitleFontProgress?.(updateTitleFontProgress);
  try{await initializeTitleFonts();}catch(error){titleFontUi.statuses['smiley-sans']={builtIn:true,downloaded:true};console.error('字体状态读取失败',error);}
  workflowPreparation=QingchangWorkflowModel.createPreparation({api,getState:()=>state,save:persist,onChange:requestWorkflowPaint,assessNetwork:workflowNetworkAssessment,enumerate:async()=>(await navigator.mediaDevices.enumerateDevices()).filter(x=>x.kind==='audioinput')});
  preflightPage=QingchangPreflightPage.create({api,toast,getUpload:()=>({mbps:state.settings.setup.lastUploadMbps,at:state.settings.setup.lastUploadAt}),getNetworkCheck:()=>state.settings.workflowNetworkCheck,getSoundCheck:()=>state.settings.workflowSoundCheck,getMicId:()=>state.settings.workflowMicId||'',onDeviceChange:value=>{state.settings.workflowMicId=value;persist();},onStorageError:error=>recoverStorageLocation(error),getOrigin:()=>diagnosticOrigin,measureUpload:options=>speedTest({...options,quiet:true}),confirmNetwork:options=>confirmPreflightNetwork(options),confirmMicrophone:()=>confirmMicrophoneNotice(),repaint:requestDiagnosticPaint,onNetworkResult:check=>{state.settings.workflowNetworkCheck=check;persist();workflowPreparation.updateNetwork();},onSoundResult:check=>{state.settings.workflowSoundCheck=check;persist();workflowPreparation.updateSound(check);}});
  streamFilterPage=QingchangStreamFilterPage.create({api,getState:()=>state,save:persist,repaint:()=>{if(page==='setup'&&setupToolTab==='filters')render();},toast});
  performancePage=QingchangPerformancePage.create({api,toast,repaint:()=>{if(page==='optimize'&&optimizationTab==='comparison')render();},getContext:()=>({role:state.role==='主播'?'主播':'陪玩',liveSource:state.role==='主播'?((state.settings.monitor?.liveSource||state.settings.setup.mode)==='obs'?'obs':'douyin'):'none'})});
  frameRepairPage=QingchangFrameRepairPage.create({api,toast,repaint:()=>{if(page==='repair')render();},getContext:()=>({role:state.role==='主播'?'主播':'陪玩',liveSource:state.role==='主播'?((state.settings.monitor?.liveSource||state.settings.setup.mode)==='obs'?'obs':'douyin'):'none'})});
   toolOrigin=state.settings.toolTask||null;page=loaded?.error?'settings':state.stream.active?'streamer-home':'welcome';recoveredSession=!!state.stream.active;workflowPhase=state.stream.active?'live':'prepare';activeOrder=state.selectedOrderId||state.orders.find(o=>o.status!=='已完成')?.id||state.orders[0]?.id||'';lastTimer=Date.now();render();api.onUpdaterStatus?.(applyUpdaterStatus);applyUpdaterStatus(updaterStatus);
  api.onRecordingUpdate?.(value=>applyRecordingStatus(value));
  api.onHighlightCutUpdate?.(value=>applyHighlightCutStatus(value));
  api.onHighlightRifeUpdate?.(applyHighlightRifeProgress);
  api.highlightCutStatus?.().then(value=>applyHighlightCutStatus(value)).catch(()=>{});
  api.onShortcutHealth?.(value=>{
    shortcutHealth=value&&typeof value==='object'?value:{state:'unknown',message:'',at:0};
    if(page==='settings')render();
    if(shortcutHealth.state==='game-no-input'&&!gameShortcutWarningShown){
      gameShortcutWarningShown=true;
      if(api.quickFeedback)api.quickFeedback({title:'轻场 · 游戏快捷键检查',body:'游戏里的快捷键没生效，请用管理员身份打开轻场。',beep:false}).catch(()=>{});
    }
    if(['hook-reinstalled','stuck-keys-cleared','input-state-reset'].includes(shortcutHealth.state)){
      if(api.shortcutStatus)api.shortcutStatus().then(next=>{
        shortcutState=next||shortcutState;
        if(page==='settings')render();
      }).catch(()=>{});
    }
  });
  api.onDouyinCaptureStatus?.(value=>applyDouyinCaptureStatus(value));
  if(state.stream.active)startDouyinCaptureForSession(state.stream).catch(()=>{});
  api.onStorageAutoCleanup?.(value=>{applyStorageResult(value);if(page==='settings')render();if(value?.result?.removed)toast(`已自动清理 ${value.result.removed} 项较早文件，释放 ${quickFileSize(value.result.freedBytes||0)}`);});
  api.recordingStatus?.().then(async value=>{
   applyRecordingStatus(value);
   if(page==='recording')render();
   if(!value?.recordingWindow?.found){try{await api.refreshRecordingWindow();applyRecordingStatus(await api.recordingStatus());}catch(_){}}
  }).catch(error=>{recordingStatus={phase:'idle',settings:state.settings.recording,recordings:state.recordings,recordingWindow:{found:false,message:`无法读取录制状态：${error.message}`},needsAudioConfirm:false};if(page==='recording')render();});
  if(page==='streamer-home'&&!state.stream.active)workflowPreparation.refreshReadiness().catch(()=>{});
  api.onHotkey((payload)=>{
    const key=payload?.action||payload?.key||payload;
    const requestId=payload?.requestId||newQuickRequestId();
    const source=payload?.requestId?'hotkey':'manual';
    const screenshotKeys=['quickStart','quickCashStart','quickEnd','quickCashEnd'];
    const rentalShotKinds={quickStart:'startAsset',quickCashStart:'startCash',quickEnd:'endAsset',quickCashEnd:'endCash'};
    if(accountModal?.kind==='rental-settlement'&&rentalShotKinds[key]){
      captureRentalSettlementShot(rentalShotKinds[key],{requestId,source});
      return;
    }
    if(quickRetake&&screenshotKeys.includes(key)){
      if(key===quickRetake.action)performQuickRetake(requestId);
      else{
        quickTrace(requestId,'guard-blocked',{action:key,source,reason:'retake-active',retake:quickRetake.kind});
        quickNotify(`重拍${quickRetake.label}`,`当前正在重拍${quickRetake.label}，请按 ${quickShotActionLabel(quickRetake.kind)}，或先在轻场取消重拍`,{tone:'warn',kind:quickRetake.kind,beep:true});
      }
      return;
    }
    if(key==='session'){if(state.stream.active)toggleStream();else startWorkflowSession({windowVisible:payload?.windowVisible!==false,source,requestId});}
    if(key==='marker')markHighlight();
    if(key==='quickStart')quickCapture('start',{shortcut:true,requestId,source});
    if(key==='quickCashStart')quickCaptureCash('start',null,{shortcut:true,requestId,source});
    if(key==='quickEnd')quickCapture('end',{shortcut:true,requestId,source});
    if(key==='quickCashEnd')quickCaptureCash('end',null,{shortcut:true,requestId,source});
  });
  api.onOptimizationToolsStatus?.(value=>{maintenanceStatus=value;if(page==='optimize'&&optimizationTab==='maintenance'&&!maintenanceBusy)render();});
  api.onGameSessionUpdate?.(value=>applyGameSessionStatus(value));
  api.onNvidiaVibranceUpdate?.(value=>applyNvidiaVibranceStatus(value));
  api.onNvidiaDlssProgress?.(value=>paintNvidiaDlssProgress(value));
  api.gameSessionStatus?.().then(value=>applyGameSessionStatus(value)).catch(error=>{gameSessionStatus={...gameSessionStatus,lastError:error.message};if(page==='optimize')render();});
  api.nvidiaVibranceStatus?.().then(value=>applyNvidiaVibranceStatus(value)).catch(error=>{nvidiaVibranceStatus={...nvidiaVibranceStatus,supported:false,reason:`画面色彩增强暂时不可用：${error.message}`};if(page==='optimize'&&optimizationTab==='nvidia')render();});
  api.monitorStatus().then(value=>{monitorStatus=value;paintWorkflowLiveStatus(value);}).catch(()=>{});
  api.onMonitorUpdate?.(value=>{
    captureWorkflowEvents(value);monitorStatus=value;
    if(appBackgroundMode||document.visibilityState!=='visible')return;
    paintMonitorReadings(value);paintWorkflowLiveStatus(value);updateMonitorAlertSummary();
    for(const metric of QingchangMonitorDiagnostics.readings(value)){const node=$('[data-diagnostic="'+metric.key+'"]');if(node){node.querySelector('strong').textContent=metric.value;node.querySelector('small').textContent=metric.reason;}}
    const sensorLabel=$('[data-monitor-sensor-status]');if(sensorLabel)sensorLabel.textContent=monitorSensorText(value);
    const label=$('[data-monitor-status]');if(label)label.textContent=monitorStatusText(value);
    const card=$('.realtime-monitor-card');if(card&&value.game?.state==='permission'&&!card.querySelector('[data-act="elevate-qingchang"]')){const button=document.createElement('button');button.className='btn sm';button.dataset.act='elevate-qingchang';button.textContent='以管理员身份重新打开，启用游戏 FPS';card.querySelector('.monitor-options')?.before(button);}
  });
  let lastMonitorPaint=0;setInterval(()=>{
    if(!window.QingchangBackgroundRuntime.shouldRunUiPolling({backgroundMode:appBackgroundMode,visibilityState:document.visibilityState}))return;
    if(state&&currentToolKey()==='monitor'&&Date.now()-lastMonitorPaint>2000){lastMonitorPaint=Date.now();paintMonitorReadings(monitorStatus);}
    if(nvidiaVibranceStatus.activeReason==='preview'&&nvidiaVibranceStatus.previewEndsAt){
      const seconds=vibranceRemainingSeconds();
      const label=$('[data-vibrance-status-label]');
      if(label)label.textContent=vibranceStatusLabel();
      const previewButton=$('[data-act="nvidia-vibrance-preview"]');
      if(previewButton&&previewButton.dataset)previewButton.textContent=seconds>0?`立即恢复原色 · ${seconds} 秒`:'立即恢复原色';
    }
    if(state?.stream?.active&&Date.now()-lastTimer>900){lastTimer=Date.now();const text=duration(Date.now()-new Date(state.stream.startedAt).getTime());for(const clock of $$('[data-live-clock],[data-runtime-clock="stream"]'))clock.textContent=text;}
    if(['starting','recording','saving'].includes(recordingStatus?.phase||'')){const text=recordingStatus.startedAt?QingchangRecordingModel.formatDuration(Date.now()-recordingStatus.startedAt):'00:00:00';for(const clock of $$('[data-recording-clock],[data-runtime-clock="recording"]'))clock.textContent=text;}
  },500);
}
boot().then(async()=>{if(await api.repairResumeRequested()){toolOrigin=state.settings.toolTask||null;page='repair';render();frameRepairPage.refresh();}});
