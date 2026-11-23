const { app, BrowserWindow, clipboard, dialog, ipcMain, shell, safeStorage, desktopCapturer, nativeImage, Tray, Menu, Notification, protocol } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const workflowRuntimeId = crypto.randomUUID();
const { spawn } = require('node:child_process');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const liveAssistant = require('./live-integration');
const optimization = require('./optimization');
const optimizationTools = require('./optimization-tools');
const {createRepair}=require('./frame-repair');
const {nativeRunner,downloadRuntime}=require('./frame-repair-runtime');
const douyinTelemetry = require('./douyin-telemetry');
const {createScreenMonitor}=require('./screen-monitor');
const highlights=require('./highlights-model');
const performanceModel=require('./performance-report');
const preflightModel=require('./preflight-model');
const soundDiagnosis=require('./sound-diagnosis');
const streamFilterModel=require('./stream-filter-model');
const streamFilterExports=new Set();
const networkProbe=require('./network-probe');
const probeNetwork=networkProbe.createProbe();
const {createPerformanceCapture}=require('./performance-capture');
const {createHardwareSampler}=require('./hardware-monitor');
const {screen}=require('electron');
const nvidiaIntegration = require('./nvidia-integration');
const {
  encryptBackup,
  decryptBackup,
  encryptBackupPackage,
  decryptBackupPackage,
  writeEncryptedBackupPackage,
  readEncryptedBackupPackageFile,
  recoverInterruptedBackupReplacements
} = require('./backup-crypto');
const quickLedger = require('./quick-ledger');
const { createFileStorageService, ensureStorageShape, markAttachmentAvailability } = require('./file-storage-service');
const { resolveDataDir, legacyDataDir, isQuickTrialVersion } = require('./data-dir');
const { signatureOf, fileSignature, assertFileUnchanged } = require('./data-store');
const { loadPreference: loadClosePreference, savePreference: saveClosePreferenceFile } = require('./close-preference');
const agreementContent = require('./agreement-content');
const consentStore = require('./consent-store');
const { createQuickTrace } = require('./quick-event-trace');
const { createRecordingService } = require('./recording-service');
const shortcutModel = require('./shortcut-model');
const { createWindowsInput } = require('./windows-input');
const {
  INCOMPLETE_BACKUP_MESSAGE,
  isIncompleteBackupError,
  prepareRestoredData,
  cleanupRestoreArtifacts
} = require('./backup-restore');

app.setName('轻场');
app.setAppUserModelId('com.qingchang.desktop');
app.commandLine.appendSwitch('enable-usermedia-screen-capturing');
app.disableHardwareAcceleration();
protocol.registerSchemesAsPrivileged([{
  scheme: 'qingchang-shot',
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }
}]);

// 0.15 快速记账试用版默认使用独立账本；0.14 继续使用旧目录，避免整份快照互相覆盖。
const configuredDataDir = process.env.QINGCHANG_DATA_DIR || process.env.QINGCHANG_TRIAL_DATA_DIR;
const dataDir = resolveDataDir({
  isPackaged: app.isPackaged,
  version: app.getVersion(),
  envDir: configuredDataDir,
  appData: app.getPath('appData')
});
fs.mkdirSync(dataDir, { recursive: true });
app.setPath('userData', dataDir);
const quickTrace = createQuickTrace(() => app.getPath('userData'));
const DB_NAME = 'qingchang-local.enc';
const CLOSE_PREFERENCE_NAME = 'close-preference.json';
const CONSENT_NAME = consentStore.CONSENT_NAME;
function consentPath() { return path.join(app.getPath('userData'), CONSENT_NAME); }
function voiceprintProfilePath() { return path.join(app.getPath('userData'), 'live-speaker-campplus-profile.json'); }
function agreementMeta() {
  return {
    version: agreementContent.VERSION,
    effectiveDate: agreementContent.EFFECTIVE_DATE,
    provider: agreementContent.PROVIDER.name,
    wechat: agreementContent.PROVIDER.wechat
  };
}
function agreementStatus() { return consentStore.status(consentPath(), agreementMeta()); }
function featureConsent(name) { return consentStore.feature(consentPath(), name); }
function deleteVoiceprintProfile() {
  for (const file of [voiceprintProfilePath(), `${voiceprintProfilePath()}.tmp`]) {
    try { fs.rmSync(file, { force: true }); } catch (error) { console.error('声纹文件删除失败：', error.message); }
  }
}
function closePreferencePath() { return path.join(app.getPath('userData'), CLOSE_PREFERENCE_NAME); }
function saveClosePreference(mode) {
  const value = saveClosePreferenceFile(closePreferencePath(), mode);
  closeBehavior = value;
  return value;
}
function effectiveCloseBehavior() {
  return closeBehavior === 'tray' && tray ? 'tray' : 'ask';
}
let mainWindow;
let agreementWindow = null;
let workspaceStarted = false;
let agreementAccepted = false;
let tray = null;
let closeBehavior = 'ask';
let closeDialog = null;
let closeDialogResolved = false;
let explicitQuit = false;
let pendingCloseAction = '';
let pendingCloseRemember = false;
closeBehavior = loadClosePreference(closePreferencePath());
let appData = null;
let loadError = '';
let copiedSecret = '';
let copyTimer;
let localKey = null;
let attachmentKey = null;
let loadedSignature = null;
let toolkit = null;
let toolkitError = '';
let screenMonitor=null;
let performanceCapture=null;
let frameRepair=null;
let recordingService=null;
let fileStorageService=null;
const obsTelemetry=require('./obs-telemetry').createClient();
const reportObsTelemetry=require('./obs-telemetry').createClient({onChange:value=>performanceCapture?.recordLive(value)});
let repairRestartScheduled=false;
const requireRepair=()=>{if(!frameRepair)throw Error('掉帧修复未初始化，请重新打开轻场');return frameRepair;};
function requireToolkit() { if(!toolkit)throw new Error(toolkitError || '维护工具尚未初始化');return toolkit; }
function recordOptimization(label, result) { try { toolkit?.record(label, result.liveApplied !== false, result.detail || '设置已应用并回读校验'); } catch(error) { console.error('优化记录保存失败', error.message); } }

function databasePath() { return path.join(app.getPath('userData'), DB_NAME); }
function backupRecoveryDirectory() { return path.join(app.getPath('userData'), 'backup-recovery'); }
function attachmentKeyPath() { return path.join(app.getPath('userData'), 'attachment-key.enc'); }
function getAttachmentKey() {
  if (attachmentKey) return attachmentKey;
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows 本机加密不可用，截图没有保存');
  const file = attachmentKeyPath();
  if (fs.existsSync(file)) {
    attachmentKey = Buffer.from(safeStorage.decryptString(fs.readFileSync(file)), 'base64');
    if (attachmentKey.length !== 32) throw new Error('截图加密密钥损坏，请联系轻场处理');
    return attachmentKey;
  }
  const next = crypto.randomBytes(32);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  fs.writeFileSync(temporary, safeStorage.encryptString(next.toString('base64')));
  fs.renameSync(temporary, file);
  attachmentKey = next;
  return attachmentKey;
}
function runOcrHelper(helperName, imageBase64, { maxLength = 12000000, timeoutMs = 20000 } = {}) {
  if (typeof imageBase64 !== 'string' || imageBase64.length > maxLength || !/^[A-Za-z0-9+/=]+$/.test(imageBase64)) {
    return Promise.reject(new Error('截图识别数据无效'));
  }
  const executable = path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const helper = app.isPackaged ? path.join(process.resourcesPath, path.basename(helperName)) : path.join(__dirname, path.basename(helperName));
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helper], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timeout = setTimeout(() => { child.kill(); reject(new Error('本机识别超时，请手动录入总资产')); }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => { stdout += chunk; if (stdout.length > 60000) child.kill(); });
    child.stderr.on('data', chunk => { stderr += chunk; if (stderr.length > 4000) child.kill(); });
    child.on('error', error => { clearTimeout(timeout); reject(new Error(`无法启动 Windows 本机识别：${error.message}`)); });
    child.on('close', code => {
      clearTimeout(timeout);
      if (code === 0) resolve(stdout.trim());
      else reject(new Error(stderr.trim() || 'Windows 未能识别这张截图，请手动录入'));
    });
    child.stdin.end(imageBase64, 'utf8');
  });
}
function saveLocal(data, { force = false } = {}) {
  if (!app.isReady()) throw new Error('应用尚未启动完成');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows 本机加密不可用，轻场已阻止保存敏感数据');
  const body = Buffer.from(JSON.stringify(data), 'utf8');
  const file = databasePath();
  if (!force) assertFileUnchanged(file, loadedSignature);
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  const temporary = `${file}.tmp`;
  if (!localKey) localKey = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', localKey, iv);
  const ciphertext = Buffer.concat([cipher.update(body), cipher.final()]);
  const wrappedKey = safeStorage.encryptString(localKey.toString('base64'));
  const sealed = JSON.stringify({ format: 'qingchang-local-v1', key: wrappedKey.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: ciphertext.toString('base64') });
  const sealedBytes = Buffer.from(sealed, 'utf8');
  fs.writeFileSync(temporary, sealedBytes);
  fs.renameSync(temporary, file);
  loadedSignature = signatureOf(sealedBytes);
  appData = data;
  loadError = '';
  return { ok: true };
}

function loadLocal() {
  const file = databasePath();
  if (!fs.existsSync(file)) {
    loadedSignature = null;
    return null;
  }
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows 本机加密不可用，无法读取本地数据');
  try {
    const raw = fs.readFileSync(file);
    const sealed = JSON.parse(raw.toString('utf8'));
    if (sealed.format !== 'qingchang-local-v1') throw new Error('本地数据库版本不受支持');
    localKey = Buffer.from(safeStorage.decryptString(Buffer.from(sealed.key, 'base64')), 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', localKey, Buffer.from(sealed.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(sealed.tag, 'base64'));
    const clear = Buffer.concat([decipher.update(Buffer.from(sealed.data, 'base64')), decipher.final()]);
    const data = JSON.parse(clear.toString('utf8'));
    loadedSignature = signatureOf(raw);
    return data;
  }
  catch (error) {
    loadedSignature = null;
    throw new Error(`无法解密本地数据：${error.message}`);
  }
}

function agreementInfoPayload() {
  const status = agreementStatus();
  return {
    ...status,
    providerType: agreementContent.PROVIDER.type,
    providerName: agreementContent.PROVIDER.name,
    feedbackWechat: agreementContent.PROVIDER.wechat,
    agreement: status.documents,
    documents: {
      user: agreementContent.documentFor('user'),
      privacy: agreementContent.documentFor('privacy')
    }
  };
}

function closeAgreementWindowForWorkspace() {
  if (!agreementWindow || agreementWindow.isDestroyed()) return;
  const window = agreementWindow;
  agreementWindow = null;
  window.removeAllListeners('closed');
  window.destroy();
}

function showAgreementWindow() {
  if (agreementWindow && !agreementWindow.isDestroyed()) {
    agreementWindow.show();
    agreementWindow.focus();
    return;
  }
  const status = agreementStatus();
  agreementWindow = new BrowserWindow({
    width: 1180,
    height: 840,
    minWidth: 960,
    minHeight: 680,
    backgroundColor: '#eef3fa',
    title: status.mode === 'update' ? '协议已更新 · 轻场' : '欢迎使用轻场 · 阅读并同意协议',
    icon: path.join(__dirname, 'assets', 'qingchang.ico'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'agreement-preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  agreementWindow.setMenuBarVisibility(false);
  agreementWindow.loadFile(path.join(__dirname, 'agreement.html'));
  agreementWindow.once('ready-to-show', () => {
    if (agreementWindow && !agreementWindow.isDestroyed()) {
      agreementWindow.show();
      agreementWindow.focus();
    }
  });
  agreementWindow.on('closed', () => {
    agreementWindow = null;
    if (!workspaceStarted && !agreementAccepted) app.exit(0);
  });
}

function startWorkspace() {
  if (workspaceStarted) return;
  workspaceStarted = true;
  if (agreementWindow && !agreementWindow.isDestroyed()) agreementWindow.hide();
  optimizationTools.configureHelper(app.isPackaged ? path.join(process.resourcesPath,'optimization-native.ps1') : path.join(__dirname,'optimization-native.ps1'));
  try {
    const file=path.join(app.getPath('userData'),'optimization-tools.enc');
    toolkit=optimizationTools.createController({
      read:()=>fs.existsSync(file)?JSON.parse(safeStorage.decryptString(fs.readFileSync(file))):null,
      write:data=>{if(!safeStorage.isEncryptionAvailable())throw new Error('Windows 本机加密不可用，维护设置未保存');fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file+'.tmp',safeStorage.encryptString(JSON.stringify(data)));fs.renameSync(file+'.tmp',file);},
      onChange:status=>{if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('optimization:tools-status',status);}
    });
  } catch(error) {toolkitError=`维护设置无法读取：${error.message}`;console.error(toolkitError);}
  try{
    const repairFile=path.join(app.getPath('userData'),'frame-repair.enc'),native=nativeRunner(app.isPackaged?path.join(process.resourcesPath,'frame-repair-native.ps1'):path.join(__dirname,'frame-repair-native.ps1'));
    frameRepair=createRepair({read:()=>fs.existsSync(repairFile)?JSON.parse(safeStorage.decryptString(fs.readFileSync(repairFile))):null,
      write:data=>{if(!safeStorage.isEncryptionAvailable())throw Error('Windows 本机加密不可用，已停止修复');fs.mkdirSync(path.dirname(repairFile),{recursive:true});fs.writeFileSync(repairFile+'.tmp',safeStorage.encryptString(JSON.stringify(data)));fs.renameSync(repairFile+'.tmp',repairFile);},
      detectGame:async()=>{const game=await optimization.deltaGamePath();if(game)return game;const system=await native('inspect');return require('./frame-repair-files').findSteamGame(system.steamRoots||[]);},inspectSystem:()=>native('inspect'),
      download:arch=>downloadRuntime(arch,path.join(app.getPath('userData'),'repair-runtime'),file=>native('signature',{file})),
      install:(file,mode)=>native('install',{file,mode}),openExternal:url=>shell.openExternal(url),openPath:file=>shell.openPath(file),
      onChange:value=>{if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('repair:update',value);}
    });
  }catch(error){console.error('掉帧修复状态无法读取：',error.message);}
  liveAssistant.initialize({
    onReturn:()=>{mainWindow?.show();mainWindow?.focus();},
    isVoiceprintAllowed:()=>featureConsent('voiceprint').granted
  });
  try { appData = loadLocal(); }
  catch (error) { appData = null; loadError = error.message || '读取本地数据库失败'; console.error(error); }
  if(appData&&!loadError){
    appData.settings||={};
    if(shortcutModel.migrateLegacySettings(appData.settings).changed)saveLocal(appData);
  }
  if(appData){
    ensureStorageShape(appData);
    markAttachmentAvailability(appData);
  }
  fileStorageService=createFileStorageService({
    app,shell,dialog,
    getMainWindow:()=>mainWindow,
    getData:()=>appData,
    saveData:next=>{
      if(loadError||!appData)throw new Error('本地数据不可写，文件设置未保存');
      saveLocal(next);
    },
    getRecordings:()=>appData?.recordings||[],
    isRecordingActive:()=>recordingService?.isActive()===true,
    getProtectedRecordingPaths:()=>recordingService?.protectedPaths?.()||[],
    getAttachmentKey:()=>getAttachmentKey(),
    recyclePath:file=>promisify(execFile)(
      path.join(process.env.WINDIR||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe'),
      ['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',app.isPackaged?path.join(process.resourcesPath,'recording-native.ps1'):path.join(__dirname,'recording-native.ps1'),'-Action','recycle','-Path',file],
      {windowsHide:true,timeout:12000,encoding:'utf8',maxBuffer:1024*1024}
    )
  });
  if (appData && !loadError) {
    try {
      const recovered = fileStorageService.recoverInterruptedCleanup();
      if (recovered.journals || recovered.restored || recovered.finished || recovered.errors.length) {
        console.log('文件清理恢复：', recovered);
      }
    } catch (error) {
      console.error('文件清理恢复失败：', error.message);
    }
  }
  try {
    const recovered = recoverInterruptedBackupReplacements(backupRecoveryDirectory());
    if (recovered.journals || recovered.restored || recovered.completed || recovered.errors.length) {
      console.log('备份替换恢复：', recovered);
    }
  } catch (error) {
    console.error('备份替换恢复失败：', error.message);
  }
  recordingService=createRecordingService({
    app,BrowserWindow,desktopCapturer,dialog,shell,ipcMain,
    getMainWindow:()=>mainWindow,
    getSettings:()=>appData?.settings?.recording,
    saveSettings:next=>{
      if(loadError||!appData)throw new Error('本地数据不可写，录制设置未保存');
      const updated=structuredClone(appData);updated.settings||={};updated.settings.recording=next;saveLocal(updated);
    },
    getRecordings:()=>appData?.recordings||[],
    persistRecordings:list=>{
      if(loadError||!appData)throw new Error('本地数据不可写，录像记录未保存');
      const updated=structuredClone(appData);updated.recordings=list;saveLocal(updated);
    },
    onUpdate:value=>{if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('recording:update',value);},
    getSavedShortcut:()=>appData?.settings?.shortcuts?.recordToggle||'',
    getStorageFolders:()=>fileStorageService.folders(),
    chooseStorageRoot:()=>fileStorageService.chooseRoot(),
    changeStorageRoot:root=>fileStorageService.changeRoot(root)
  });
  performanceCapture=createPerformanceCapture({
    executable:app.isPackaged?path.join(process.resourcesPath,'presentmon','PresentMon.exe'):path.join(__dirname,'vendor','presentmon','PresentMon.exe'),
    listProcesses:()=>optimizationTools.runNative('game-processes'),
    sampleHardware:createHardwareSampler(optimization.createPerformanceSampler(),app.isPackaged?path.join(process.resourcesPath,'hardware-monitor','QingchangSensors.exe'):path.join(__dirname,'vendor','hardware-monitor','QingchangSensors.exe')),
    liveSource:{start:source=>{if(source==='obs')reportObsTelemetry.start({...appData?.settings?.setup});else reportObsTelemetry.stop();},stop:()=>reportObsTelemetry.stop(),read:(source,now)=>source==='obs'?reportObsTelemetry.read():{...douyinTelemetry.readSnapshot(app.getPath('appData'),now),source:'douyin'}},getReports:()=>appData?.performanceReports||[],
    saveReports:list=>{if(loadError||!appData)throw new Error('本地数据不可写，请先进入工作台或恢复备份');saveLocal({...appData,performanceReports:list});},
    onChange:value=>{if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('performance:update',value);}
  });
  screenMonitor=createScreenMonitor({BrowserWindow,screen,globalShortcut:null,onAlert:()=>shell.beep(),
    executable:app.isPackaged?path.join(process.resourcesPath,'presentmon','PresentMon.exe'):path.join(__dirname,'vendor','presentmon','PresentMon.exe'),
    sampleHardware:createHardwareSampler(optimization.createPerformanceSampler(),app.isPackaged?path.join(process.resourcesPath,'hardware-monitor','QingchangSensors.exe'):path.join(__dirname,'vendor','hardware-monitor','QingchangSensors.exe')),appDataDirectory:app.getPath('appData'),listProcesses:()=>optimizationTools.runNative('game-processes'),loadConfig:()=>({...appData?.settings?.monitor,liveSource:appData?.settings?.monitor?.liveSource||appData?.settings?.setup?.mode||'douyin'}),
    liveSource:{start:config=>{if(config.liveSource==='obs')obsTelemetry.start(appData?.settings?.setup);else obsTelemetry.stop();},stop:()=>obsTelemetry.stop(),read:config=>{if(config.liveSource==='obs'){obsTelemetry.start(appData?.settings?.setup);return obsTelemetry.read();}return {...douyinTelemetry.readSnapshot(app.getPath('appData'),Date.now()),source:'douyin'};}},
    saveConfig:config=>{if(!appData)throw new Error('请先进入工作台后再保存监测设置');const next=structuredClone(appData);next.settings.monitor=config;next.settings.setup||={};next.settings.setup.mode=config.liveSource;saveLocal(next);},
    onChange:value=>{if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('monitor:update',value);}
  });
  createTray();
  createWindow();
  setTimeout(async()=>{
    try{
      const result=await fileStorageService?.maybeAutoCleanup?.();
      if(result?.removed&&mainWindow&&!mainWindow.isDestroyed()){
        mainWindow.webContents.send('storage:auto-cleanup',{data:appData,status:result.status,result});
      }
    }catch(error){console.error('启动时自动清理失败：',error.message);}
  },8000);
  closeAgreementWindowForWorkspace();
  if(toolkit?.status().resource.count)toolkit.restoreResources().catch(error=>console.error('后台设置恢复未完成:',error.message));
  applyHotkeys(appData?.settings?.shortcuts||{},appData?.settings?.shortcutScopes||{}).catch(error=>console.error('快捷键启动失败：',error.message));
}

function showMainWindow() {
  if (!app.isReady()) return;
  if (!mainWindow || mainWindow.isDestroyed()) { createWindow(); return; }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  tray?.setToolTip('轻场');
}

function hideMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.hide();
  tray?.setToolTip('轻场 · 后台运行中');
}

const pendingBusinessDialogs=new Map();
let businessDialogSequence=0;
function showBusinessDialog({title='轻场',message='',detail='',buttons=[{label:'知道了',value:'ok',variant:'primary',autofocus:true}],cancelValue='ok',size='sm'}={}){
  const nativeOptions={
    type:'warning',
    message,
    detail,
    buttons:buttons.map(item=>item.label),
    defaultId:Math.max(0,buttons.findIndex(item=>item.autofocus===true)),
    cancelId:Math.max(0,buttons.findIndex(item=>item.value===cancelValue))
  };
  if(!mainWindow||mainWindow.isDestroyed()||mainWindow.webContents.isDestroyed()||mainWindow.webContents.isCrashed()||mainWindow.webContents.isLoading()){
    return dialog.showMessageBox(mainWindow||undefined,nativeOptions);
  }
  if(!mainWindow.isVisible())mainWindow.show();
  const id=`business-dialog-${++businessDialogSequence}`;
  return new Promise(resolve=>{
    pendingBusinessDialogs.set(id,resolve);
    mainWindow.webContents.send('app:business-dialog',{id,title,message,detail,buttons,cancelValue,size});
  });
}

function createTray() {
  if (tray) return true;
  if (process.env.QINGCHANG_DISABLE_TRAY === '1') return false;
  try {
    tray = new Tray(path.join(__dirname, 'assets', 'qingchang.ico'));
    tray.setToolTip('轻场');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '打开轻场', click: () => showMainWindow() },
      { type: 'separator' },
      { label: '退出轻场', click: () => requestExplicitQuit() }
    ]));
    tray.on('click', () => showMainWindow());
    tray.on('double-click', () => showMainWindow());
    return true;
  } catch (error) {
    console.error('系统托盘不可用：', error.message);
    tray = null;
    return false;
  }
}

function requestExplicitQuit() {
  explicitQuit = true;
  pendingCloseRemember = false;
  if (!mainWindow || mainWindow.isDestroyed()) { app.quit(); return; }
  if (!mainWindow.isVisible()) mainWindow.show();
  if (closeDialog && !closeDialog.isDestroyed()) {
    closeDialogResolved = true;
    closeDialog.close();
  }
  if (closeRequested || pendingCloseAction) { beginClose('quit'); return; }
  mainWindow.close();
}

function showCloseDialog() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (closeDialog && !closeDialog.isDestroyed()) { closeDialog.show(); closeDialog.focus(); return; }
  closeDialogResolved = false;
  pendingCloseRemember = false;
  try {
    closeDialog = new BrowserWindow({
      width: 352, height: 190, useContentSize: true,
      parent: mainWindow, modal: true, show: false, resizable: false,
      minimizable: false, maximizable: false, fullscreenable: false,
      title: '关闭轻场', backgroundColor: '#ffffff',
      webPreferences: { preload: path.join(__dirname, 'close-dialog-preload.js'), contextIsolation: true, nodeIntegration: false }
    });
    closeDialog.setMenuBarVisibility(false);
    closeDialog.loadFile(path.join(__dirname, 'close-dialog.html'), { query: { tray: tray ? '1' : '0' } });
    closeDialog.once('ready-to-show', async () => {
      try {
        const height = await closeDialog.webContents.executeJavaScript(`(async()=>{
          await document.fonts.ready;
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          const main=document.querySelector('main');
          return Math.ceil(main.getBoundingClientRect().height);
        })()`);
        if (closeDialog && !closeDialog.isDestroyed() && Number.isFinite(height)) {
          closeDialog.setContentSize(352, Math.max(160, height));
        }
      } catch (error) {
        console.error('关闭确认窗口尺寸调整失败：', error.message);
      }
      if (closeDialog && !closeDialog.isDestroyed()) { closeDialog.show(); closeDialog.focus(); }
    });
    closeDialog.on('closed', () => {
      closeDialog = null;
      if (!closeDialogResolved) {
        closeDialogResolved = true;
        closeRequested = false;
        pendingCloseAction = '';
        pendingCloseRemember = false;
        explicitQuit = false;
        if (mainWindow && !mainWindow.isDestroyed()) {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
        }
      }
    });
  } catch (error) {
    closeRequested = false;
    pendingCloseAction = '';
    pendingCloseRemember = false;
    explicitQuit = false;
    console.error('关闭确认窗口无法打开：', error.message);
    void showBusinessDialog({
      title:'关闭确认窗口没有打开',
      message:'轻场会继续运行，当前编辑和正在录制的录像都不会被关闭。',
      buttons:[{label:'返回轻场',value:'ok',variant:'primary',autofocus:true}]
    });
  }
}

function beginClose(action) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (closeDialog && !closeDialog.isDestroyed()) {
    closeDialogResolved = true;
    closeDialog.close();
  }
  pendingCloseAction = action === 'tray' ? 'tray' : 'quit';
  closeRequested = true;
  if (!mainWindow.webContents.isDestroyed()) mainWindow.webContents.send('app:prepare-close', pendingCloseAction);
  setTimeout(() => {
    if (closeRequested && mainWindow && !mainWindow.isDestroyed()) {
      closeRequested = false;
      pendingCloseAction = '';
      pendingCloseRemember = false;
      explicitQuit = false;
      dialog.showMessageBox(mainWindow, {
        type: 'warning',
        message: '页面暂未响应，请等待后再关闭。若仍无法恢复，可在任务管理器结束轻场；尚未保存的修改会丢失。',
        buttons: ['返回轻场']
      });
    }
  }, 10000);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1500, height: 960, minWidth: 960, minHeight: 640,
    backgroundColor: '#ffffff', title: '轻场 · 繁琐退场，精彩上场。',
    icon: path.join(__dirname, 'assets', 'qingchang.ico'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  mainWindow.on('close', event => {
    if (frameRepair?.isBusy()) {
      event.preventDefault();
      mainWindow.webContents.send('repair:update', frameRepair.status());
      mainWindow.webContents.send('app:close-blocked', '正在检查或处理游戏，请等待完成后再关闭。');
      return;
    }
    if (closeApproved) return;
    event.preventDefault();
    if (closeRequested) return;
    closeRequested = true;
    pendingCloseRemember = false;
    if (explicitQuit) { beginClose('quit'); return; }
    if (effectiveCloseBehavior() === 'tray') { beginClose('tray'); return; }
    showCloseDialog();
  });
  mainWindow.on('closed', () => { mainWindow = null;if(screenMonitor&&process.platform==='win32')app.quit(); });
}

const shortcutInput=createWindowsInput({
  scriptPath:app.isPackaged?path.join(process.resourcesPath,'shortcut-native.ps1'):path.join(__dirname,'shortcut-native.ps1')
});
const shortcutManager=require('./shortcut-manager').createShortcutManager({
  input:shortcutInput,
  saveBindings:async({shortcuts,scopes})=>{
    if(loadError||!appData)throw new Error('本地数据不可写，快捷键未保存');
    const updated=structuredClone(appData);
    updated.settings||={};
    updated.settings.shortcuts=shortcutModel.normalizeShortcuts(shortcuts);
    updated.settings.shortcutScopes=shortcutModel.normalizeScopes(scopes);
    saveLocal(updated);
  },
  send:payload=>{
    const action=payload?.action;
    if(!action)return;
    const requestId=`q-${Date.now()}-${crypto.randomUUID().slice(0,8)}`;
    const at=new Date().toISOString();
    const windowVisible=!!mainWindow?.isVisible();
    quickTrace.append({
      event:'main-received',requestId,action,at,
      windowVisible,
      windowFocused:!!mainWindow?.isFocused(),
      shortcuts:shortcutManager.status()
    });
    if(action==='recordToggle'&&recordingService){
      recordingService.toggle().catch(error=>console.error('快捷键切换录制失败：',error.message));
      return;
    }
    if(action==='monitorToggle'){
      screenMonitor?.toggleVisibility();
      return;
    }
    mainWindow?.webContents.send('app:hotkey',{action,requestId,at,key:payload.key,windowVisible});
    quickTrace.probeForeground(requestId);
  }
});
function applyHotkeys(settings={},scopes={},force=false){return shortcutManager.apply(settings,scopes,force);}
ipcMain.handle('qingchang:shortcuts',()=>applyHotkeys(appData?.settings?.shortcuts||{},appData?.settings?.shortcutScopes||{},true));
ipcMain.handle('qingchang:shortcut-capture',(event,action)=>{
  if(event.sender!==mainWindow?.webContents)throw new Error('无效的按键录入请求');
  return shortcutManager.capture(String(action||''));
});
ipcMain.handle('qingchang:shortcut-capture-cancel',(event)=>{
  if(event.sender!==mainWindow?.webContents)throw new Error('无效的按键录入请求');
  return shortcutManager.cancelCapture();
});
ipcMain.handle('qingchang:shortcut-bind',(event,input={})=>{
  if(event.sender!==mainWindow?.webContents)throw new Error('无效的快捷键保存请求');
  return shortcutManager.bind(String(input.action||''),String(input.key||''),input.scope,input.replaceConflict===true);
});
ipcMain.handle('qingchang:shortcut-unbind',(event,action)=>{
  if(event.sender!==mainWindow?.webContents)throw new Error('无效的快捷键解绑请求');
  return shortcutManager.unbind(String(action||''));
});
ipcMain.handle('qingchang:quick-feedback',(event,input={})=>{
  if(event.sender!==mainWindow?.webContents)throw new Error('无效的快捷键反馈请求');
  const title=String(input.title||'轻场快速记账').slice(0,60);
  const body=String(input.body||'').slice(0,200);
  if(input.beep===true)shell.beep();
  let notification=false;
  try{if(body&&Notification.isSupported()){new Notification({title,body,silent:true}).show();notification=true;}}catch(_){notification=false;}
  return {ok:true,notification,beep:input.beep===true};
});
ipcMain.handle('qingchang:quick-trace',(event,record={})=>{
  if(event.sender!==mainWindow?.webContents)throw new Error('无效的快速记账事件记录请求');
  const requestId=String(record?.requestId||'').slice(0,120);
  const stage=String(record?.stage||'').slice(0,80);
  if(!requestId||!stage)return {ok:false};
  quickTrace.append({event:'renderer-stage',stage,requestId,payload:record});
  return {ok:true};
});
ipcMain.handle('qingchang:app-info',()=>({version:app.isPackaged?app.getVersion():'0.15.2-dev',runtimeId:workflowRuntimeId,dataPath:app.getPath('userData'),legacyDataPath:legacyDataDir(app.getPath('appData')),dataIsolated:app.isPackaged&&isQuickTrialVersion(app.getVersion()),trial:isQuickTrialVersion(app.isPackaged?app.getVersion():'0.15.2-dev'),closeBehavior:effectiveCloseBehavior(),trayAvailable:!!tray,quickTracePath:quickTrace.tracePath(),platform:process.platform,windows:require('node:os').release()}));
ipcMain.handle('qingchang:storage-status',event=>{
  if(event.sender!==mainWindow?.webContents)throw new Error('无效的文件存储请求');
  return fileStorageService.status();
});
ipcMain.handle('qingchang:storage-choose-root',event=>{
  if(event.sender!==mainWindow?.webContents)throw new Error('无效的保存位置请求');
  return fileStorageService.chooseRoot();
});
ipcMain.handle('qingchang:storage-change-root',(event,root)=>{
  if(event.sender!==mainWindow?.webContents)throw new Error('无效的保存位置请求');
  const result=fileStorageService.changeRoot(root);
  recordingService?.broadcast();
  return {...result,data:appData};
});
ipcMain.handle('qingchang:storage-open-folder',(event,input={})=>{
  if(event.sender!==mainWindow?.webContents)throw new Error('无效的文件夹请求');
  return fileStorageService.openFolder(String(input.kind||''),String(input.path||''));
});
ipcMain.handle('qingchang:storage-preview-recordings',(event,mode)=>{
  if(event.sender!==mainWindow?.webContents)throw new Error('无效的录像清理请求');
  if(!['30d','all'].includes(mode))throw new Error('请选择清理范围');
  return fileStorageService.previewRecordingCleanup(mode);
});
ipcMain.handle('qingchang:storage-clear-recordings',async(event,mode)=>{
  if(event.sender!==mainWindow?.webContents)throw new Error('无效的录像清理请求');
  if(!['30d','all'].includes(mode))throw new Error('请选择清理范围');
  const result=await fileStorageService.clearRecordings(mode);
  recordingService?.broadcast();
  return {...result,data:appData};
});
ipcMain.handle('qingchang:storage-clear-sounds',async event=>{
  if(event.sender!==mainWindow?.webContents)throw new Error('无效的试音清理请求');
  return {...await fileStorageService.clearSounds(),data:appData};
});
ipcMain.handle('qingchang:storage-preview-screenshots',event=>{
  if(event.sender!==mainWindow?.webContents)throw new Error('无效的截图清理请求');
  return fileStorageService.previewScreenshotCleanup();
});
ipcMain.handle('qingchang:storage-clear-screenshots',async event=>{
  if(event.sender!==mainWindow?.webContents)throw new Error('无效的截图清理请求');
  return {...await fileStorageService.clearConfirmedScreenshots(),data:appData};
});
ipcMain.handle('qingchang:storage-auto-cleanup',async(event,enabled)=>{
  if(event.sender!==mainWindow?.webContents)throw new Error('无效的自动清理设置请求');
  const result=fileStorageService.setAutoCleanup(enabled===true);
  let cleanup=null;
  if(enabled===true)cleanup=await fileStorageService.maybeAutoCleanup();
  return {...result,cleanup,data:appData};
});
ipcMain.handle('qingchang:open-data-dir',async event=>{
  if(event.sender!==mainWindow?.webContents)throw new Error('无效的数据目录请求');
  const dir=app.getPath('userData');
  const error=await shell.openPath(dir);
  if(error)throw new Error(`无法打开数据目录：${error}`);
  return {ok:true,path:dir};
});
let closeApproved=false,closeRequested=false;
ipcMain.on('qingchang:request-close',event=>{if(event.sender===mainWindow?.webContents)mainWindow.close();});
ipcMain.on('qingchang:business-dialog-response',(event,id,value)=>{
  if(event.sender!==mainWindow?.webContents)return;
  const resolve=pendingBusinessDialogs.get(id);
  if(!resolve)return;
  pendingBusinessDialogs.delete(id);
  resolve(value);
});
ipcMain.handle('qingchang:set-close-preference',(event,mode)=>{
  if(event.sender!==mainWindow?.webContents)throw new Error('无效的关闭设置请求');
  if(!['ask','tray'].includes(mode))throw new Error('关闭设置无效');
  if(mode==='tray'&&!tray)throw new Error('当前系统托盘不可用，不能设置为后台运行');
  saveClosePreference(mode);
  const value={mode:effectiveCloseBehavior(),trayAvailable:!!tray};
  mainWindow?.webContents.send('app:close-preference-changed',value);
  return value;
});
ipcMain.on('qingchang:close-dialog-choice',(event,action,remember)=>{
  if(!closeDialog||event.sender!==closeDialog.webContents)return;
  closeDialogResolved=true;
  closeDialog.close();
  if(action==='tray'){
    if(!tray){
      closeRequested=false;
      pendingCloseAction='';
      pendingCloseRemember=false;
      explicitQuit=false;
      void showBusinessDialog({
        title:'无法切到后台',
        message:'系统托盘不可用，轻场不能放到后台。请返回轻场继续使用，或从关闭窗口退出软件。',
        buttons:[{label:'返回轻场',value:'ok',variant:'primary',autofocus:true}]
      });
      return;
    }
    pendingCloseRemember=remember===true;
    beginClose('tray');
    return;
  }
  if(action==='quit'){
    pendingCloseRemember=false;
    explicitQuit=true;
    beginClose('quit');
    return;
  }
  closeRequested=false;
  pendingCloseAction='';
  pendingCloseRemember=false;
  explicitQuit=false;
});
ipcMain.on('qingchang:close-ready',async(event,ok)=>{
  if(event.sender!==mainWindow?.webContents)return;
  closeRequested=false;
  if(ok!==true){pendingCloseAction='';pendingCloseRemember=false;explicitQuit=false;return;}
  const action=pendingCloseAction;
  const remember=pendingCloseRemember;
  pendingCloseAction='';
  pendingCloseRemember=false;
  if(!action){explicitQuit=false;return;}
  if(action==='tray'){
    hideMainWindow();
    if(remember){
      try{
        saveClosePreference('tray');
        mainWindow?.webContents.send('app:close-preference-changed',{mode:'tray',trayAvailable:true});
      }catch(error){console.error('关闭偏好保存失败：',error.message);}
    }
    return;
  }
  if(recordingService?.isActive()){
    try{
      const saved=await recordingService.shutdown();
      if(!saved){
        pendingCloseRemember=false;
        explicitQuit=false;
        void showBusinessDialog({
          title:'录像还没保存，已取消退出',
          message:'轻场还开着。请检查保存目录、磁盘空间和录像状态，处理好后再退出。',
          buttons:[{label:'返回轻场',value:'ok',variant:'primary',autofocus:true}]
        });
        return;
      }
    }catch(error){
      pendingCloseRemember=false;
      explicitQuit=false;
      void showBusinessDialog({
        title:'录像保存失败，已取消退出',
        message:'轻场还开着，正在录制的文件没有被关闭。',
        detail:String(error.message||'请检查保存目录和磁盘空间。'),
        buttons:[{label:'返回轻场',value:'ok',variant:'primary',autofocus:true}]
      });
      return;
    }
  }
  closeApproved=true;
  mainWindow.close();
});
ipcMain.handle('qingchang:agreement-info', event => {
  if (!agreementWindow || event.sender !== agreementWindow.webContents) throw new Error('无效的协议请求');
  return agreementInfoPayload();
});
ipcMain.handle('qingchang:agreement-accept', (event, documents) => {
  if (!agreementWindow || event.sender !== agreementWindow.webContents) throw new Error('无效的协议确认请求');
  if (documents?.user !== true || documents?.privacy !== true) throw new Error('请分别勾选《用户协议》和《隐私政策》后再同意');
  try {
    consentStore.accept(consentPath(), agreementMeta(), new Date().toISOString());
    agreementAccepted = true;
    setTimeout(() => startWorkspace(), 80);
    return { ok: true };
  } catch (error) {
    console.error('协议确认后启动失败：', error.message);
    return { ok: false, error: error.message || '协议确认后启动失败' };
  }
});
ipcMain.on('qingchang:agreement-reject', event => {
  if (!agreementWindow || event.sender !== agreementWindow.webContents) return;
  app.exit(0);
});
ipcMain.handle('qingchang:agreement-status', event => {
  if (event.sender !== mainWindow?.webContents) throw new Error('无效的协议状态请求');
  const status = agreementStatus();
  return {
    ...status,
    providerType: agreementContent.PROVIDER.type,
    providerName: agreementContent.PROVIDER.name,
    feedbackWechat: agreementContent.PROVIDER.wechat
  };
});
ipcMain.handle('qingchang:agreement-document', (event, kind) => {
  if (event.sender !== mainWindow?.webContents) throw new Error('无效的协议查看请求');
  return agreementContent.documentFor(kind);
});
ipcMain.handle('qingchang:feature-consent-status', (event, name = 'voiceprint') => {
  if (event.sender !== mainWindow?.webContents) throw new Error('无效的可选功能状态请求');
  return { feature: name, ...featureConsent(name) };
});
ipcMain.handle('qingchang:feature-consent-set', (event, input) => {
  if (event.sender !== mainWindow?.webContents) throw new Error('无效的可选功能同意请求');
  if (input?.feature !== 'voiceprint' || typeof input.granted !== 'boolean') throw new Error('可选功能同意参数无效');
  if (input.confirmed !== true) throw new Error('需要单独明确同意后才能启用声纹处理');
  consentStore.setFeature(consentPath(), 'voiceprint', input.granted, agreementMeta(), new Date().toISOString());
  if (!input.granted) {
    deleteVoiceprintProfile();
    liveAssistant.stopSpeakerWorker?.();
  }
  liveAssistant.notifyVoiceConsentChanged?.(input.granted);
  return { feature: 'voiceprint', ...featureConsent('voiceprint') };
});
ipcMain.handle('qingchang:notice-status', event => {
  if (event.sender !== mainWindow?.webContents) throw new Error('无效的使用说明请求');
  return {
    screenshot: { at: consentStore.notice(consentPath(), 'screenshot') },
    microphone: { at: consentStore.notice(consentPath(), 'microphone') }
  };
});
ipcMain.handle('qingchang:ack-notice', (event, name) => {
  if (event.sender !== mainWindow?.webContents) throw new Error('无效的使用说明确认请求');
  consentStore.acknowledgeNotice(consentPath(), name, new Date().toISOString());
  return {
    screenshot: { at: consentStore.notice(consentPath(), 'screenshot') },
    microphone: { at: consentStore.notice(consentPath(), 'microphone') }
  };
});
ipcMain.handle('qingchang:load', () => {
  if(appData)markAttachmentAvailability(appData);
  return { data: appData, encrypted: safeStorage.isEncryptionAvailable(), error: loadError };
});
ipcMain.handle('qingchang:title-save',async(event,dataUrl)=>{
 if(event.sender!==mainWindow?.webContents||typeof dataUrl!=='string'||dataUrl.length>32*1024*1024||!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(dataUrl))throw Error('标题图片无效');
 const bytes=Buffer.from(dataUrl.split(',')[1],'base64');if(!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw Error('标题图片格式无效');
 const result=await dialog.showSaveDialog(mainWindow,{title:'保存透明标题 PNG',defaultPath:'轻场-直播标题.png',filters:[{name:'PNG 图片',extensions:['png']}]});if(result.canceled)return {canceled:true};fs.writeFileSync(result.filePath,bytes);return {canceled:false,file:result.filePath};
});
ipcMain.handle('qingchang:ocr-balance', async (_event, imageBase64) => {
  if (typeof imageBase64 !== 'string' || imageBase64.length > 3 * 1024 * 1024 || !/^[A-Za-z0-9+/=]+$/.test(imageBase64)) {
    throw new Error('截图识别数据无效');
  }
  const executable = path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const helper = app.isPackaged ? path.join(process.resourcesPath, 'ocr-balance.ps1') : path.join(__dirname, 'ocr-balance.ps1');
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helper], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timeout = setTimeout(() => { child.kill(); reject(new Error('本机识别超时，请手动录入余额')); }, 15000);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => { stdout += chunk; if (stdout.length > 12000) child.kill(); });
    child.stderr.on('data', chunk => { stderr += chunk; if (stderr.length > 4000) child.kill(); });
    child.on('error', error => { clearTimeout(timeout); reject(new Error(`无法启动 Windows 本机识别：${error.message}`)); });
    child.on('close', code => {
      clearTimeout(timeout);
      if (code === 0) resolve(stdout.trim());
      else reject(new Error(stderr.trim() || 'Windows 未能识别这张截图，请手动录入余额'));
    });
    child.stdin.end(imageBase64, 'utf8');
  });
});
ipcMain.handle('qingchang:ocr-total', async (_event, imageBase64) => {
  const raw = await runOcrHelper('ocr-total.ps1', imageBase64);
  return quickLedger.parseTotalAsset(raw);
});
ipcMain.handle('qingchang:ocr-cash', async (_event, imageBase64) => {
  const raw = await runOcrHelper('ocr-total.ps1', imageBase64);
  return quickLedger.parseHaufcoinBalance(raw);
});
async function captureGameWindow() {
  const display = screen.getPrimaryDisplay();
  const width = Math.max(1920, Math.min(2560, Math.round(display.size.width * display.scaleFactor)));
  const height = Math.max(1080, Math.min(1600, Math.round(display.size.height * display.scaleFactor)));
  const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width, height }, fetchWindowIcons: false });
  const games = sources.filter(source => /DeltaForce|三角洲|DELTA FORCE/i.test(source.name) && !/^轻场/.test(source.name));
  if (games.length !== 1) {
    throw new Error(games.length ? '找到多个三角洲窗口，请只保留一个游戏窗口后重试' : '未找到三角洲游戏窗口，请确认游戏已打开并使用窗口 / 无边框模式');
  }
  let image = games[0].thumbnail;
  if (image.isEmpty()) throw new Error('当前游戏窗口没有返回画面，请回到游戏后重试');
  if (image.getSize().width > 2560) image = image.resize({ width: 2560, quality: 'best' });
  let dataUrl = image.toDataURL();
  if (dataUrl.length > 12 * 1024 * 1024) {
    image = image.resize({ width: 1920, quality: 'best' });
    dataUrl = image.toDataURL();
  }
  if (dataUrl.length > 12 * 1024 * 1024) throw new Error('游戏截图过大，无法保存；请降低游戏分辨率后重试');
  const size = image.getSize();
  return { dataUrl, source: games[0].name, width: size.width, height: size.height, capturedAt: new Date().toISOString() };
}
function parseOcrJson(raw) {
  try { return JSON.parse(raw); } catch (_) { return null; }
}
function offsetOcr(ocr, offsetX, offsetY, width, height) {
  if (!ocr || typeof ocr !== 'object') return ocr;
  const copy = JSON.parse(JSON.stringify(ocr));
  const shift = node => {
    if (!node || typeof node !== 'object') return;
    if (Number.isFinite(Number(node.x))) node.x = Number(node.x) + offsetX;
    if (Number.isFinite(Number(node.y))) node.y = Number(node.y) + offsetY;
  };
  for (const line of Array.isArray(copy.lines) ? copy.lines : []) {
    shift(line);
    for (const word of Array.isArray(line.words) ? line.words : []) shift(word);
  }
  copy.width = width;
  copy.height = height;
  copy.regionOffset = { x: offsetX, y: offsetY, width, height };
  return copy;
}
function cashOcrBrief(ocr) {
  return ocr ? {
    ok: ocr.ok === true,
    value: ocr.value ?? null,
    valueText: ocr.valueText || '',
    reason: ocr.reason || '',
    region: ocr.region || '',
    candidates: Array.isArray(ocr.candidates) ? ocr.candidates.map(item => item.value ?? item.valueText ?? item) : []
  } : null;
}
function resizedJpegDataUrl(image, maxWidth, quality) {
  const size = image.getSize();
  const width = Math.max(1, Math.min(size.width, maxWidth));
  const resized = width < size.width
    ? image.resize({ width, quality: 'good' })
    : image;
  return `data:image/jpeg;base64,${resized.toJPEG(quality).toString('base64')}`;
}
function quickShotStorageEnvelope(dataUrl, kind = '') {
  if (typeof dataUrl !== 'string' || !/^data:image\//.test(dataUrl)) throw new Error('截图无效，无法压缩保存');
  const image = nativeImage.createFromDataURL(dataUrl);
  if (image.isEmpty()) throw new Error('截图内容为空，无法压缩保存');
  const size = image.getSize();
  const storageDataUrl = resizedJpegDataUrl(image, 1600, 78);
  const thumbDataUrl = resizedJpegDataUrl(image, 360, 68);
  let detailDataUrl = '';
  let detailSize = null;
  if (kind === 'startCash' || kind === 'endCash' || kind === 'cash') {
    const cropX = Math.max(0, Math.floor(size.width * 0.45));
    const cropY = 0;
    const cropWidth = Math.max(1, size.width - cropX);
    const cropHeight = Math.max(1, Math.ceil(size.height * 0.22));
    const detail = image.crop({ x: cropX, y: cropY, width: cropWidth, height: cropHeight });
    detailDataUrl = resizedJpegDataUrl(detail, 1200, 86);
    detailSize = detail.getSize();
  }
  const envelope = {
    storageDataUrl,
    thumbDataUrl,
    detailDataUrl,
    width: size.width,
    height: size.height,
    storedWidth: Math.min(size.width, 1600),
    storedHeight: Math.round(size.height * Math.min(size.width, 1600) / size.width),
    detailWidth: detailSize?.width || 0,
    detailHeight: detailSize?.height || 0
  };
  if(!fileStorageService)throw new Error('文件存储尚未准备好，请重新打开轻场');
  return fileStorageService.saveScreenshotEnvelope(envelope,kind);
}
function localCashUncertain(local) {
  return Array.isArray(local?.candidates) && local.candidates.length > 1 || /多个|两个|无法确认|缺少|识别成数字/.test(String(local?.reason || ''));
}
async function captureQuickWithParser(parse, { requestId = '', kind = '' } = {}) {
  let capture;
  try {
    capture = await captureGameWindow();
  } catch (error) {
    quickTrace.append({ event: 'capture-error', requestId, kind, error: error.message });
    throw error;
  }
  quickTrace.append({ event: 'capture-saved', requestId, kind, width: capture.width, height: capture.height, source: capture.source });
  let ocr;
  try {
    const raw = await runOcrHelper('ocr-total.ps1', capture.dataUrl.split(',')[1]);
    ocr = parse(raw);
  } catch (error) {
    ocr = { ok: false, reason: '本机没读出这张图。请看截图，把正确的余额填进去。' };
  }
  quickTrace.append({ event: 'ocr-complete', requestId, kind, ocr: cashOcrBrief(ocr) });
  return { ...capture, ocr };
}
async function captureCashWithLocalRegion({ requestId = '', kind = 'cash' } = {}) {
  let capture;
  try {
    capture = await captureGameWindow();
  } catch (error) {
    quickTrace.append({ event: 'capture-error', requestId, kind, error: error.message });
    throw error;
  }
  quickTrace.append({ event: 'capture-saved', requestId, kind, width: capture.width, height: capture.height, source: capture.source });
  const result = ocr => ({ ...capture, ocr });
  const image = nativeImage.createFromDataURL(capture.dataUrl);
  const size = image.getSize();
  const cropX = Math.max(0, Math.floor(size.width * 0.45));
  const cropY = 0;
  const cropWidth = Math.max(1, size.width - cropX);
  const cropHeight = Math.max(1, Math.ceil(size.height * 0.22));
  let local = { ok: false, reason: '右上角局部 OCR 未执行' };
  try {
    const localImage = image.crop({ x: cropX, y: cropY, width: cropWidth, height: cropHeight });
    const rawLocal = await runOcrHelper('ocr-total.ps1', localImage.toPNG().toString('base64'), { maxLength: 8 * 1024 * 1024 });
    const parsedLocal = parseOcrJson(rawLocal);
    local = parsedLocal
      ? quickLedger.parseHaufcoinBalance(offsetOcr(parsedLocal, cropX, cropY, size.width, size.height))
      : { ok: false, reason: '右上角局部 OCR 返回无效 JSON' };
    local.region = 'top-right';
    local.regionBox = { x: cropX, y: cropY, width: cropWidth, height: cropHeight };
  } catch (error) {
    local = { ok: false, reason: `右上角局部 OCR 失败：${error.message}`, region: 'top-right' };
  }
  quickTrace.append({ event: 'ocr-local', requestId, kind, ocr: cashOcrBrief(local), regionBox: local.regionBox || null });

  if (local.ok && Number(local.value) !== 0) {
    return result(local);
  }

  let full = { ok: false, reason: '全图 OCR 未执行' };
  try {
    const rawFull = await runOcrHelper('ocr-total.ps1', capture.dataUrl.split(',')[1]);
    full = quickLedger.parseHaufcoinBalance(rawFull);
    full.region = 'full';
  } catch (error) {
    full = { ok: false, reason: `全图 OCR 失败：${error.message}`, region: 'full' };
  }
  quickTrace.append({ event: 'ocr-full', requestId, kind, ocr: cashOcrBrief(full) });

  if (local.ok && Number(local.value) === 0) {
    if (full.ok && Number(full.value) !== 0) {
      return result({ ok: false, reason: `右上角读到 0，全图读到 ${full.valueText || full.value}，两个读数对不上。请对照原图填写；真的是 0 就填 0。`, local: cashOcrBrief(local), full: cashOcrBrief(full), region: 'conflict' });
    }
    return result({ ...local, verifiedBy: full.ok ? 'local+full' : 'local' });
  }

  if (full.ok) {
    if (localCashUncertain(local)) {
      return result({
        ok: false,
        reason: `这张图右上角的余额没读准：${local.reason||'找到不止一个候选值'}。全图读到 ${full.valueText||full.value}。请看截图，把正确的数字填进去；真的是 0 就填 0。`,
        local: cashOcrBrief(local),
        full: cashOcrBrief(full),
        region: 'conflict'
      });
    }
    return result({ ...full, fallback: true, localReason: local.reason || '' });
  }

  return result({
    ok: false,
    reason: '这张图没读出哈夫币余额。请看截图，把正确的数字填进去；真的是 0 就填 0。',
    local: cashOcrBrief(local),
    full: cashOcrBrief(full),
    region: 'failed'
  });
}
ipcMain.handle('qingchang:quick-capture', async (event, requestId) => {
  if (event.sender !== mainWindow?.webContents) throw new Error('无效的截图请求');
  return captureQuickWithParser(raw => quickLedger.parseTotalAsset(raw), { requestId, kind: 'total' });
});
ipcMain.handle('qingchang:quick-capture-cash', async (event, requestId) => {
  if (event.sender !== mainWindow?.webContents) throw new Error('无效的截图请求');
  return captureCashWithLocalRegion({ requestId, kind: 'cash' });
});
ipcMain.handle('qingchang:quick-shot-prepare', async (event, input = {}) => {
  if (event.sender !== mainWindow?.webContents) throw new Error('无效的截图处理请求');
  const dataUrl = String(input.dataUrl || '');
  const kind = String(input.kind || '').slice(0, 30);
  return quickShotStorageEnvelope(dataUrl, kind);
});
ipcMain.handle('qingchang:save', async (_event, data) => {
  if (loadError) throw new Error(`本地数据库读取失败，已暂停自动写入以免覆盖旧数据。可在“设置 → 数据与备份”中恢复加密备份。${loadError}`);
  if (!data || data.version !== 1 || !Array.isArray(data.accounts) || !Array.isArray(data.orders) || (data.rentalLeases != null && !Array.isArray(data.rentalLeases))) throw new Error('数据格式不正确');
  data.performanceReports=appData?.performanceReports||[];
  data.recordings=Array.isArray(appData?.recordings)?appData.recordings:(Array.isArray(data.recordings)?data.recordings:[]);
  data.soundTests=Array.isArray(appData?.soundTests)?appData.soundTests:[];
  if(appData?.settings?.storage){
    data.settings||={};
    data.settings.storage=appData.settings.storage;
  }
  saveLocal(data);
  await applyHotkeys(data.settings?.shortcuts||{},data.settings?.shortcutScopes||{});
  let autoCleanup=null;
  try{autoCleanup=await fileStorageService?.maybeAutoCleanup?.();}
  catch(error){console.error('自动清理失败：',error.message);}
  return {
    ok:true,
    shortcuts:shortcutManager.status(),
    data:autoCleanup?.removed?appData:null,
    autoCleanup:autoCleanup?.removed?autoCleanup:null
  };
});
ipcMain.handle('qingchang:workflow-program-pick',async()=>{
 const result=await dialog.showOpenDialog(mainWindow,{title:'选择直播伴侣或 OBS 的启动程序',properties:['openFile'],filters:[{name:'Windows 程序',extensions:['exe']}]});return result.canceled?'':result.filePaths[0]||'';
});
ipcMain.handle('qingchang:workflow-program-launch',async(_event,file)=>{
 if(typeof file!=='string'||!path.isAbsolute(file)||path.extname(file).toLowerCase()!=='.exe'||!fs.existsSync(file)||!fs.statSync(file).isFile())throw new Error('找不到保存的直播程序，请重新选择');
 const error=await shell.openPath(file);if(error)throw new Error('直播程序未能打开：'+error);return {requested:true};
});
ipcMain.handle('qingchang:network-probe',(_event,target)=>probeNetwork(target));
ipcMain.handle('qingchang:stream-filter-capture',async event=>{
 if(event.sender!==mainWindow?.webContents)throw Error('无效的画面读取请求');
 const sources=await desktopCapturer.getSources({types:['window'],thumbnailSize:{width:1280,height:720},fetchWindowIcons:false});
 const games=sources.filter(x=>/DeltaForce|三角洲/i.test(x.name)&&!/^轻场/.test(x.name));
 if(games.length!==1)throw Error(games.length?'找到多个三角洲窗口，请保留一个游戏窗口后重试，或手动选择截图':'未找到三角洲游戏窗口，请打开游戏并使用窗口或无边框模式，或手动选择截图');
 const image=games[0].thumbnail;if(image.isEmpty())throw Error('当前游戏窗口未返回可用画面，请回到游戏后重试或选择原始截图');
 return {dataUrl:image.toDataURL(),name:'当前游戏画面（截图）'};
});
ipcMain.handle('qingchang:stream-filter-export',async(event,input)=>{
 if(event.sender!==mainWindow?.webContents)throw Error('无效的滤镜导出请求');
 const params=streamFilterModel.normalize(input),content=require('./mate-filter-package').create(params).buffer;
 const result=await dialog.showSaveDialog(mainWindow,{title:'导出直播伴侣预设包',defaultPath:`轻场-直播滤镜-${new Date().toISOString().slice(0,10)}.zip`,filters:[{name:'直播伴侣滤镜预设包',extensions:['zip']}]});
 if(result.canceled||!result.filePath)return {canceled:true};
 if(path.extname(result.filePath).toLowerCase()!=='.zip')throw Error('请保存为 .zip 预设包');
 fs.writeFileSync(result.filePath,content);streamFilterExports.add(path.resolve(result.filePath));
 return {canceled:false,file:result.filePath,signature:streamFilterModel.signature(params),at:Date.now(),size:33};
});
ipcMain.handle('qingchang:stream-filter-file',(event,file,action)=>{
 if(event.sender!==mainWindow?.webContents||typeof file!=='string')throw Error('无效的滤镜文件请求');
 const resolved=path.resolve(file),saved=appData?.settings?.setup?.streamFilter?.lastExport?.file;
 if(!['.cube','.zip'].includes(path.extname(resolved).toLowerCase())||(!streamFilterExports.has(resolved)&&(!saved||resolved!==path.resolve(saved)))||!fs.existsSync(resolved))throw Error('滤镜文件不存在，请重新导出');
 if(action==='copy')clipboard.writeText(resolved);else if(action==='reveal')shell.showItemInFolder(resolved);else throw Error('不支持的文件操作');return {ok:true};
});
ipcMain.handle('qingchang:sound-test-save',async(event,bytes)=>{
 if(event.sender!==mainWindow?.webContents)throw new Error('无效的试音保存请求');
 if(!(bytes instanceof Uint8Array)||bytes.byteLength<44||bytes.byteLength>6000000)throw new Error('试音文件无效');const buffer=Buffer.from(bytes);
 if(buffer.toString('ascii',0,4)!=='RIFF'||buffer.toString('ascii',8,12)!=='WAVE'||buffer.readUInt16LE(22)!==1||buffer.readUInt16LE(34)!==16||buffer.readUInt32LE(40)!==buffer.length-44)throw new Error('试音格式不正确');
 const result=fileStorageService.registerSound(buffer);
 let autoCleanup=null;
 try{autoCleanup=await fileStorageService.maybeAutoCleanup();}catch(error){console.error('试音保存后的自动清理失败：',error.message);}
 return {...result,file:path.basename(result.file),autoCleanup:autoCleanup?.removed?autoCleanup:null};
});
ipcMain.handle('qingchang:sound-diagnose',async(event,input)=>{
 if(event.sender!==mainWindow?.webContents)throw new Error('无效的声音分析请求');
 return soundDiagnosis.diagnose(input);
});
ipcMain.handle('qingchang:network-test-export',async(_event,input)=>{
 if(!input||!Object.hasOwn(networkProbe.targets,input.target)||![30,60].includes(input.seconds)||!Array.isArray(input.samples)||!input.samples.length||input.samples.length>60)throw new Error('网络诊断数据无效');
 const samples=input.samples.map(x=>({at:Number.isFinite(x?.at)?x.at:null,ok:x?.ok===true&&Number.isFinite(x.rttMs)&&x.rttMs>=0&&x.rttMs<=10000,rttMs:Number.isFinite(x?.rttMs)?x.rttMs:null,lessThan:x?.lessThan===true}));const summary=preflightModel.networkSummary(samples),target=networkProbe.targets[input.target];
 const number=value=>Number.isFinite(value)?value.toFixed(1):'—';const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>轻场网络波动诊断</title><style>body{font:15px/1.8 'Microsoft YaHei',sans-serif;max-width:900px;margin:32px auto;padding:24px;color:#293d59}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:8px 12px;border-bottom:1px solid #e5ebf3}</style><h1>网络波动诊断</h1><p>目标：${target.label} · ${target.ip}；${input.completed&&samples.length===input.seconds?'已完成':'未完整完成'}。</p><p>已发送 ${summary.sent} 次，收到 ${summary.received} 次，ICMP 无回应 ${number(summary.lossPercent)}%；平均往返延迟 ${number(summary.avg)} ms，最高 ${number(summary.max)} ms，波动 ${number(summary.jitter)} ms。</p><p>无回应比例不是直播链路丢包率，目标也可能限制 Ping。波动为相邻成功探测的延迟差绝对值均值；小于 1 ms 的回应按 0.5 ms 近似统计。</p><table><tr><th>次数</th><th>本地时间</th><th>往返延迟</th></tr>${samples.map((x,i)=>`<tr><td>${i+1}</td><td>${x.at?new Date(x.at).toLocaleString('zh-CN',{hour12:false}):'—'}</td><td>${x.ok?x.lessThan?'小于 1 ms':number(x.rttMs)+' ms':'无回应'}</td></tr>`).join('')}</table></html>`;
 const result=await dialog.showSaveDialog(mainWindow,{title:'导出网络诊断报告',defaultPath:'轻场-网络波动诊断.html',filters:[{name:'网页报告',extensions:['html']}]});if(result.canceled||!result.filePath)return {canceled:true};fs.writeFileSync(result.filePath,html,'utf8');return {ok:true};
});
ipcMain.handle('qingchang:performance-status',()=>performanceCapture.status());
ipcMain.handle('qingchang:performance-start',(_event,input)=>performanceCapture.start(input));
ipcMain.handle('qingchang:performance-finish',()=>performanceCapture.finish(true));
ipcMain.handle('qingchang:performance-cancel',()=>performanceCapture.cancel());
ipcMain.handle('qingchang:performance-remove',(_event,id)=>performanceCapture.remove(String(id)));
ipcMain.handle('qingchang:performance-retry',()=>performanceCapture.retrySave());
ipcMain.handle('qingchang:performance-export',async(_event,beforeId,afterId,format)=>{
 if(!['html','json'].includes(format))throw new Error('导出格式无效');
 const before=performanceCapture.report(beforeId),after=performanceCapture.report(afterId);
 if(!before||!after||before.stage!=='before'||after.stage!=='after'||after.baselineId!==before.id)throw new Error('请选择对应的优化前、优化后采样');
 const content=format==='html'?performanceModel.exportHTML(before,after):JSON.stringify({format:'qingchang-performance-v1',before,after,comparison:performanceModel.compare(before,after)},null,2);
 const result=await dialog.showSaveDialog(mainWindow,{title:'导出优化前后对比报告',defaultPath:`轻场-优化对比-${new Date().toLocaleDateString('sv-SE')}.${format}`,filters:[{name:format==='html'?'网页报告（可打印）':'完整数据 JSON',extensions:[format]}]});
 if(result.canceled||!result.filePath)return {canceled:true};fs.writeFileSync(result.filePath,content,'utf8');return {ok:true,filePath:result.filePath};
});
ipcMain.handle('qingchang:highlights-export',async(_event,sessionId,format)=>{
 if(!appData)throw new Error('暂无场次数据');if(!['csv','txt','json'].includes(format))throw new Error('导出格式无效');
 const content=highlights.exportSession(appData,String(sessionId),format);
 const session=appData.streamSessions.find(x=>x.id===sessionId),name=String(session.title||'直播场次').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,80);
 const result=await dialog.showSaveDialog(mainWindow,{title:'导出精彩时刻',defaultPath:`${name}-精彩时刻.${format}`,filters:[{name:format==='csv'?'表格 CSV':format==='txt'?'文本清单':'完整 JSON',extensions:[format]}]});
 if(result.canceled||!result.filePath)return {canceled:true};fs.writeFileSync(result.filePath,content,'utf8');return {ok:true,count:highlights.clipsFor(appData,sessionId).length,filePath:result.filePath};
});
ipcMain.handle('qingchang:backup', async (event, password) => {
  if (event.sender !== mainWindow?.webContents) throw new Error('无效的备份请求');
  if (!appData) throw new Error('暂无可备份的数据');
  const result = await dialog.showSaveDialog(mainWindow, { title: '保存轻场加密备份', defaultPath: `轻场-加密备份-${new Date().toISOString().slice(0, 10)}.qcbak`, filters: [{ name: '轻场加密备份', extensions: ['qcbak'] }] });
  if (result.canceled || !result.filePath) return { canceled: true };
  const attachments = fileStorageService.backupAttachments(appData);
  const written = await writeEncryptedBackupPackage(result.filePath, appData, attachments, password, {
    recoveryDir: backupRecoveryDirectory()
  });
  return { ok: true, filePath: result.filePath, attachments: attachments.length, bytes: written.bytes };
});
ipcMain.handle('qingchang:restore', async (event, password) => {
  if (event.sender !== mainWindow?.webContents) throw new Error('无效的恢复请求');
  if(performanceCapture?.status(false).running)throw new Error('请先完成或取消性能采样，再恢复备份');
  const result = await dialog.showOpenDialog(mainWindow, { title: '选择轻场加密备份', properties: ['openFile'], filters: [{ name: '轻场加密备份', extensions: ['qcbak'] }] });
  if (result.canceled || !result.filePaths[0]) return { canceled: true };
  let restoredFiles = [];
  let databaseBackup = '';
  let saved = false;
  const restoreWriters = [];
  try {
    const packageValue = await readEncryptedBackupPackageFile(result.filePaths[0], password, {
      attachmentWriter: meta => {
        const writer = fileStorageService.createRestoreAttachmentWriter(meta);
        restoreWriters.push(writer);
        restoredFiles = [...new Set([...restoredFiles, writer.path])];
        return writer;
      }
    });
    let restored = prepareRestoredData(packageValue.data);
    let skippedAttachments = [];
    let prepared;
    if (packageValue.format === 'qingchang-backup-v3') {
      prepared = fileStorageService.applyRestoredAttachments(restored, packageValue.attachments);
    } else if (packageValue.format === 'qingchang-backup-v2') {
      prepared = fileStorageService.restoreAttachments(restored, packageValue.attachments);
    }
    if (prepared) {
      restored = prepared.data;
      restoredFiles = prepared.restoredFiles || restoredFiles;
      skippedAttachments = prepared.skipped || [];
    } else {
      restoreWriters.forEach(writer => writer.abort());
      restoredFiles = [];
    }
    ensureStorageShape(restored);
    markAttachmentAvailability(restored);
    const file = databasePath();
    if (fs.existsSync(file)) {
      databaseBackup = `${file}.bak-${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}`;
      fs.copyFileSync(file, databaseBackup);
    }
    try {
      saveLocal(restored, { force: true });
      saved = true;
    } catch (error) {
      if (databaseBackup && fs.existsSync(databaseBackup)) fs.copyFileSync(databaseBackup, file);
      loadedSignature = fileSignature(file);
      cleanupRestoreArtifacts({ writers: restoreWriters, files: restoredFiles });
      restoredFiles = [];
      throw error;
    }
    await applyHotkeys(restored.settings?.shortcuts||{},restored.settings?.shortcutScopes||{});
    return { ok: true, data: restored, backup: databaseBackup, attachments: restoredFiles.length, skippedAttachments };
  } catch (error) {
    if (!saved) {
      const file = databasePath();
      if (databaseBackup && fs.existsSync(databaseBackup)) {
        try {
          fs.copyFileSync(databaseBackup, file);
          loadedSignature = fileSignature(file);
        } catch {}
      }
      cleanupRestoreArtifacts({ writers: restoreWriters, files: restoredFiles });
      restoredFiles = [];
    }
    return {
      ok: false,
      error: isIncompleteBackupError(error) ? INCOMPLETE_BACKUP_MESSAGE : (error.message || '无法读取备份'),
      preserved: isIncompleteBackupError(error) || !saved
    };
  }
});
ipcMain.handle('qingchang:copy-secret', (_event, value) => {
  if (typeof value !== 'string' || !value) return { ok: false };
  clipboard.writeText(value);
  copiedSecret = value;
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => { if (clipboard.readText() === copiedSecret) clipboard.clear(); copiedSecret = ''; }, 30000);
  return { ok: true };
});
ipcMain.handle('qingchang:copy-text', (event, value) => {
  if (event.sender !== mainWindow?.webContents) throw new Error('无效的复制请求');
  if (typeof value !== 'string' || !value) return { ok: false };
  clipboard.writeText(value);
  return { ok: true };
});
ipcMain.handle('qingchang:system-info', () => {
  const os = require('node:os');
  return { cpuCores: os.cpus().length, memoryGb: Math.round(os.totalmem() / 1024 ** 3), platform: `${os.type()} ${os.release()}` };
});
ipcMain.handle('qingchang:optimization-info', () => optimization.getOptimizationInfo());
ipcMain.handle('qingchang:optimization-apply-power', () => optimization.applyPerformancePower());
ipcMain.handle('qingchang:optimization-restore-power', (_event, guid) => optimization.restorePowerPlan(guid));
ipcMain.handle('qingchang:optimization-sample', () => optimization.performanceSample());
ipcMain.handle('qingchang:monitor-status',()=>screenMonitor?.status()||{});
ipcMain.handle('qingchang:monitor-processes',()=>optimizationTools.runNative('game-processes'));
ipcMain.handle('qingchang:monitor-start',(_event,pid)=>screenMonitor.start(Number(pid)||0));
ipcMain.handle('qingchang:monitor-stop',()=>screenMonitor.stop());
ipcMain.handle('qingchang:monitor-mute',(_event,muted)=>{if(typeof muted!=='boolean')throw Error('静音设置无效');return screenMonitor.muteAlerts(muted);});
ipcMain.handle('qingchang:monitor-probe',()=>screenMonitor.probeHardware());
ipcMain.handle('qingchang:monitor-config',(_event,config)=>screenMonitor.configure(config));
ipcMain.handle('qingchang:monitor-install-sensors',async()=>{
 const folder=app.isPackaged?path.join(process.resourcesPath,'hardware-monitor'):path.join(__dirname,'vendor','hardware-monitor');
 const installer=path.join(folder,'PawnIO_setup.exe');
 // Only launch the bundled, pinned official installer, through its normal setup interface.
 const manifest=JSON.parse(fs.readFileSync(path.join(folder,'SOURCE.json'),'utf8'));
 const actual=crypto.createHash('sha256').update(fs.readFileSync(installer)).digest('hex');
 if(actual!==manifest.sha256['PawnIO_setup.exe'])throw new Error('传感器驱动安装包校验失败，请重新下载轻场');
 const error=await shell.openPath(installer);if(error)throw new Error(error);
 return {opened:true};
});

ipcMain.handle('qingchang:douyin-telemetry', () => douyinTelemetry.readSnapshot(app.getPath('appData')));
ipcMain.handle('qingchang:douyin-summary', (_event,samples,startedAt) => {
  if(!Array.isArray(samples)||samples.length>16||!Number.isFinite(startedAt))throw new Error('直播检测参数无效');
  return douyinTelemetry.summarize(samples,startedAt);
});
ipcMain.handle('qingchang:optimization-set', async (_event, id, value) => { const result=await optimization.setTweak(id,value); if(!/^(mouse|keyboard)/.test(id))recordOptimization('应用系统设置',result);return result; });
ipcMain.handle('qingchang:optimization-restore', async (_event, id, before) => {const result=await optimization.restoreTweak(id,before);if(!/^(mouse|keyboard)/.test(id))recordOptimization('恢复系统设置',result);return result;});
ipcMain.handle('qingchang:tools-status', () => requireToolkit().status());
ipcMain.handle('qingchang:optimization-sync-input', async (_event, group, restoring) => {const result=await optimization.syncInputGroup(group);recordOptimization(`${restoring===true?'恢复':'即时应用'}${group==='mouse'?'鼠标':'键盘'}设置`,result);return result;});
ipcMain.handle('qingchang:tools-configure', (_event, config) => requireToolkit().configure(config));
ipcMain.handle('qingchang:tools-processes', () => requireToolkit().processes());
ipcMain.handle('qingchang:tools-clean', () => requireToolkit().clean(true));
ipcMain.handle('qingchang:tools-resource-start', () => requireToolkit().startResources());
ipcMain.handle('qingchang:tools-resource-stop', () => requireToolkit().restoreResources());
ipcMain.handle('qingchang:tools-cache-inspect', (_event, executable) => requireToolkit().cacheInspect(executable));
ipcMain.handle('qingchang:tools-cache-backup', (_event, executable) => requireToolkit().cacheBackup(executable));
ipcMain.handle('qingchang:tools-cache-restore', (_event, id) => requireToolkit().cacheRestore(id));
ipcMain.handle('qingchang:gpu-spoof-snapshot', () => optimization.gpuSpoofSnapshot());
ipcMain.handle('qingchang:gpu-spoof-apply', (_event, backup) => optimization.applyGpuSpoof(backup));
ipcMain.handle('qingchang:gpu-spoof-restore', (_event, backup) => optimization.restoreGpuSpoof(backup));
ipcMain.handle('qingchang:relaunch-admin', async () => {
  if (!app.isPackaged || process.platform !== 'win32') throw new Error('管理员模式仅在打包后的 Windows 应用中可用');
  const executable = process.execPath.replace(/'/g, "''");
  await promisify(execFile)('powershell.exe', ['-NoLogo', '-NoProfile', '-Command', `Start-Process -FilePath '${executable}' -Verb RunAs`], { windowsHide: true, timeout: 45000 });
  setTimeout(() => app.quit(), 100);
  return { ok: true };
});
ipcMain.handle('qingchang:open-nvidia-app', async () => {
  const candidate = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'NVIDIA Corporation', 'NVIDIA App', 'CEF', 'NVIDIA App.exe');
  if (!fs.existsSync(candidate)) throw new Error('这台电脑未找到 NVIDIA App');
  const error = await shell.openPath(candidate);
  if (error) throw new Error(error);
  return { ok: true };
});
ipcMain.handle('qingchang:nvidia-select-game', async () => {
  const result = await dialog.showOpenDialog(mainWindow, { title: '选择三角洲游戏程序', properties: ['openFile'], filters: [{ name: 'Windows 程序', extensions: ['exe'] }] });
  return result.canceled ? '' : (result.filePaths[0] || '');
});
ipcMain.handle('qingchang:nvidia-prepare', async (_event, options) => {
  if (!options || !['performance', 'clarity'].includes(options.preset) || !['off', 'C', 'K'].includes(options.model) || typeof options.executable !== 'string') throw new Error('NVIDIA 方案参数无效');
  return nvidiaIntegration.prepareNvidiaPreset(app.getPath('userData'), options);
});
ipcMain.handle('qingchang:nvidia-open-preset', (_event, file) => nvidiaIntegration.openPresetInInspector(app.getPath('userData'), file));
ipcMain.handle('qingchang:nvidia-open-backup', async (_event, file) => {
  const dir = path.join(app.getPath('userData'), 'nvidia-profile-inspector');
  if (typeof file !== 'string' || path.dirname(file) !== dir || !fs.existsSync(file)) throw new Error('找不到原配置备份');
  shell.showItemInFolder(file);
  return { ok: true };
});
ipcMain.handle('qingchang:repair-resume-requested',()=>process.argv.includes('--repair-resume'));
ipcMain.handle('qingchang:repair-status',()=>requireRepair().status());
ipcMain.handle('qingchang:repair-scan',(_event,exe)=>requireRepair().scan(exe));
ipcMain.handle('qingchang:repair-run',(_event,options)=>requireRepair().run(options));
ipcMain.handle('qingchang:repair-restore',(_event,id)=>requireRepair().restore(id));
ipcMain.handle('qingchang:repair-validate',()=>requireRepair().validate());
ipcMain.handle('qingchang:repair-shader-confirm',()=>requireRepair().markShader());
ipcMain.handle('qingchang:repair-continue',()=>requireRepair().continueAfterReboot());
ipcMain.handle('qingchang:repair-restart',async()=>{
  const repair=requireRepair();if(repair.isBusy())throw Error('修复尚未完成');if(repair.latest()?.phase!=='await-reboot')throw Error('当前没有需要重启的修复');if(!app.isPackaged)throw Error('请使用打包版安排重启');
  const answer=await showBusinessDialog({
    title:'现在安排重启？',
    message:'保存好其他程序中的内容后再继续。轻场会在 60 秒后重启，并在下次登录时打开修复进度。',
    detail:'倒计时期间可以取消。',
    buttons:[
      {label:'暂不重启',value:0,variant:'secondary'},
      {label:'60 秒后重启',value:1,variant:'primary'}
    ],
    cancelValue:0
  });if(answer!==1)return {canceled:true};
  const reg=path.join(process.env.SystemRoot||'C:\\Windows','System32','reg.exe'),shutdown=path.join(process.env.SystemRoot||'C:\\Windows','System32','shutdown.exe'),runOnce='HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce';
  await promisify(execFile)(reg,['add',runOnce,'/v','QingchangRepairResume','/t','REG_SZ','/d','"'+process.execPath+'" --repair-resume','/f'],{windowsHide:true});
  try{await promisify(execFile)(shutdown,['/r','/t','60','/c','轻场：完成运行库修复后重启'],{windowsHide:true});repairRestartScheduled=true;return {scheduled:true};}catch(e){await promisify(execFile)(reg,['delete',runOnce,'/v','QingchangRepairResume','/f'],{windowsHide:true}).catch(()=>{});throw e;}
});
ipcMain.handle('qingchang:repair-restart-cancel',async()=>{if(!repairRestartScheduled)throw Error('本次没有安排重启');const root=process.env.SystemRoot||'C:\\Windows';await promisify(execFile)(path.join(root,'System32','shutdown.exe'),['/a'],{windowsHide:true});await promisify(execFile)(path.join(root,'System32','reg.exe'),['delete','HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce','/v','QingchangRepairResume','/f'],{windowsHide:true});repairRestartScheduled=false;return {canceled:true};});
ipcMain.handle('qingchang:repair-open-folder',()=>{const repair=requireRepair(),plan=repair.status().plan;if(!plan)throw Error('请先检查游戏');return shell.openPath(plan.project);});

ipcMain.handle('qingchang:open-url', (_event, url) => {
  if (typeof url === 'string' && /^https:\/\//i.test(url)) return shell.openExternal(url);
  return false;
});
ipcMain.handle('qingchang:avatar-control', () => liveAssistant.openControl());
ipcMain.handle('qingchang:avatar-output', () => liveAssistant.openOutput());
ipcMain.handle('qingchang:avatar-output-close', () => liveAssistant.closeOutput());

function registerEncryptedScreenshotProtocol() {
  protocol.handle('qingchang-shot', request => {
    try {
      if (request.method !== 'GET' || !fileStorageService) {
        return new Response('', { status: 404 });
      }
      const url = new URL(request.url);
      if (url.hostname !== 'attachment') return new Response('', { status: 404 });
      const encoded = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
      const file = Buffer.from(encoded, 'base64url').toString('utf8');
      const result = fileStorageService.readEncryptedScreenshot(file);
      return new Response(result.data, {
        status: 200,
        headers: {
          'Content-Type': result.mime,
          'Content-Length': String(result.data.length),
          'Cache-Control': 'no-store'
        }
      });
    } catch {
      return new Response('', { status: 404 });
    }
  });
}

app.whenReady().then(() => {
  registerEncryptedScreenshotProtocol();
  if (agreementStatus().required) showAgreementWindow();
  else startWorkspace();
});
app.on('activate', () => {
  if (!workspaceStarted) {
    if (agreementWindow && !agreementWindow.isDestroyed()) { agreementWindow.show(); agreementWindow.focus(); }
    else showAgreementWindow();
    return;
  }
  if (BrowserWindow.getAllWindows().length === 0) createWindow(); else showMainWindow();
});
let optimizationQuitReady=false;
let optimizationQuitPending=false;
app.on('before-quit', event => {
  if(frameRepair?.isBusy()){event.preventDefault();mainWindow?.show();mainWindow?.webContents.send('app:close-blocked','正在检查或处理游戏，请等待完成后再关闭。');return;}
  if(mainWindow&&!mainWindow.isDestroyed()&&!closeApproved){
    event.preventDefault();
    explicitQuit=true;
    pendingCloseRemember=false;
    if(!mainWindow.isVisible())mainWindow.show();
    if(closeDialog&&!closeDialog.isDestroyed()){closeDialogResolved=true;closeDialog.close();}
    if(closeRequested||pendingCloseAction){beginClose('quit');return;}
    mainWindow.close();
    return;
  }
  if(optimizationQuitReady||(!toolkit&&!screenMonitor&&!performanceCapture&&!recordingService))return;
  event.preventDefault();
  if(optimizationQuitPending)return;
  optimizationQuitPending=true;
  shortcutManager.shutdown();
  Promise.all([toolkit?.shutdown(),screenMonitor?.shutdown(),performanceCapture?.shutdown(),recordingService?.shutdown()]).then(results=>{
    const recordingResult=results[3];
    if(recordingResult===null){
      optimizationQuitPending=false;
      explicitQuit=false;
      void showBusinessDialog({
        title:'录像还没保存，已取消退出',
        message:'轻场还开着。请检查保存目录、磁盘空间和录像状态，处理好后再退出。',
        buttons:[{label:'返回轻场',value:'ok',variant:'primary',autofocus:true}]
      });
      return;
    }
    optimizationQuitReady=true;
    app.quit();
  }).catch(error=>{
    optimizationQuitPending=false;
    explicitQuit=false;
    console.error('退出时恢复未完成，下次启动重试:',error.message);
    void showBusinessDialog({
      title:'退出前还有事情没处理完',
      message:'轻场已停止退出，当前数据还在。',
      detail:String(error.message||'请处理后重试。'),
      buttons:[{label:'返回轻场',value:'ok',variant:'primary',autofocus:true}]
    });
  });
});
app.on('will-quit', () => { if(tray){tray.destroy();tray=null;} toolkit?.stop();shortcutManager.shutdown(); clearTimeout(copyTimer); if (copiedSecret && clipboard.readText() === copiedSecret) clipboard.clear(); });
app.on('window-all-closed', () => {
  if (process.platform === 'darwin') return;
  if (workspaceStarted && mainWindow && !mainWindow.isDestroyed()) return;
  app.quit();
});
