const { app, BrowserWindow, clipboard, dialog, ipcMain, shell, safeStorage, desktopCapturer, nativeImage, Tray, Menu, Notification, protocol, session, powerSaveBlocker } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const workflowRuntimeId = crypto.randomUUID();
const { spawn } = require('node:child_process');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execFileAsync = promisify(execFile);
const liveAssistant = require('./live-integration');
const optimization = require('./optimization');
const optimizationTools = require('./optimization-tools');
const pcCheckup = require('./pc-checkup');
const { createNvidiaVibranceController } = require('./nvidia-vibrance');
const { createGameSessionService } = require('./game-session-service');
const {createRepair}=require('./frame-repair');
const {nativeRunner,downloadRuntime}=require('./frame-repair-runtime');
const douyinTelemetry = require('./douyin-telemetry');
const {createScreenMonitor}=require('./screen-monitor');
const highlights=require('./highlights-model');
const performanceModel=require('./performance-report');
const preflightModel=require('./preflight-model');
const soundDiagnosis=require('./sound-diagnosis');
const streamFilterModel=require('./stream-filter-model');
const douyinLiveModel=require('./douyin-live-model');
const {createDouyinLiveCapture}=require('./douyin-live-capture');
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
const {
  TRIAL_DIR_NAME,
  DATABASE_NAME: DATA_DIR_DATABASE_NAME,
  resolveDataDir,
  legacyDataDir,
  isQuickTrialVersion,
  migrateTrialDataIfNeeded,
  availableBackupPath
} = require('./data-dir');
const { trialLedgerImportStatus, importTrialLedger } = require('./trial-ledger-import');
const { signatureOf, fileSignature, assertFileUnchanged, withLedgerLock, replaceLedgerFile } = require('./data-store');
const { loadPreference: loadClosePreference, savePreference: saveClosePreferenceFile } = require('./close-preference');
const agreementContent = require('./agreement-content');
const consentStore = require('./consent-store');
const { createQuickTrace } = require('./quick-event-trace');
const { createRecordingService } = require('./recording-service');
const { createHighlightCutService } = require('./highlight-cut-service');
const { createRifeEngineService } = require('./rife-engine-service');
const { probeAudioDuration } = require('./highlight-enhance-engine');
const shortcutModel = require('./shortcut-model');
const { createWindowsInput } = require('./windows-input');
const { createQuickFeedbackService } = require('./quick-feedback-service');
const { createRapidOcr, expandBox, amountMatches } = require('./ocr-engine');
const backgroundRuntime = require('./background-runtime');
const { createTitleFontService } = require('./title-font-service');
const { resolveFeedUrls, resolveBetaUpdateUrl, localhostAllowed } = require('./update-config');
const { createAppUpdater } = require('./app-updater');
const { createTelemetryService, ALLOWED_EVENTS } = require('./telemetry-service');
const { createAppLogger } = require('./app-logger');
const { createDiagnosticLogExportService, isTrustedSender } = require('./diagnostic-log-export');
const {
  INCOMPLETE_BACKUP_MESSAGE,
  isIncompleteBackupError,
  prepareRestoredData,
  cleanupRestoreArtifacts
} = require('./backup-restore');

app.setName('轻场');
app.setAppUserModelId('com.qingchang.desktop');
app.commandLine.appendSwitch('enable-usermedia-screen-capturing');
app.commandLine.appendSwitch('force-color-profile', 'srgb');
if (process.platform === 'win32' && app.isPackaged) {
  // 轻场正式打包版需以 requireAdministrator 运行以捕获管理员游戏快捷键；
  // Windows 下 Chromium 沙箱用降权 Token 拉起 requireAdministrator 子进程会触发 error_code=18 (ERROR_ELEVATION_REQUIRED)。
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('disable-gpu-sandbox');
}
protocol.registerSchemesAsPrivileged([{
  scheme: 'qingchang-shot',
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }
}]);

const ledgerReaderFlag = '--qingchang-read-ledger';
const ledgerReaderFlagIndex = process.argv.indexOf(ledgerReaderFlag);
const ledgerReaderMode = ledgerReaderFlagIndex >= 0;
if (ledgerReaderMode) {
  const ledgerPath = process.argv[ledgerReaderFlagIndex + 1];
  if (!ledgerPath) {
    process.stderr.write('缺少试用版账本路径\n');
    app.exit(2);
  } else {
    app.setPath('userData', path.dirname(path.resolve(ledgerPath)));
    app.whenReady().then(() => {
      try {
        if (!fs.existsSync(ledgerPath)) throw new Error('试用版账本文件不存在');
        if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows 本机加密不可用');
        const raw = fs.readFileSync(ledgerPath);
        const sealed = JSON.parse(raw.toString('utf8'));
        if (sealed.format !== 'qingchang-local-v1') throw new Error('试用版账本格式不受支持');
        const key = Buffer.from(safeStorage.decryptString(Buffer.from(sealed.key, 'base64')), 'base64');
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(sealed.iv, 'base64'));
        decipher.setAuthTag(Buffer.from(sealed.tag, 'base64'));
        const clear = Buffer.concat([
          decipher.update(Buffer.from(sealed.data, 'base64')),
          decipher.final()
        ]);
        const data = JSON.parse(clear.toString('utf8'));
        const output = `\n__QINGCHANG_TRIAL_LEDGER__${JSON.stringify({ ok: true, data })}\n`;
        process.stdout.write(output, () => app.exit(0));
      } catch (error) {
        const output = `\n__QINGCHANG_TRIAL_LEDGER__${JSON.stringify({
          ok: false,
          error: error?.message || '无法读取试用版账本'
        })}\n`;
        process.stdout.write(output, () => app.exit(2));
      }
    });
  }
} else {
const developmentAppDataDir = !app.isPackaged
  ? String(process.env.QINGCHANG_APP_DATA_DIR || '').trim()
  : '';
const appDataRoot = developmentAppDataDir
  ? path.resolve(developmentAppDataDir)
  : app.getPath('appData');

// 0.15 快速记账试用版默认使用独立账本；0.14 继续使用旧目录，避免整份快照互相覆盖。
const configuredDataDir = process.env.QINGCHANG_DATA_DIR || process.env.QINGCHANG_TRIAL_DATA_DIR;
const dataDir = resolveDataDir({
  isPackaged: app.isPackaged,
  version: app.getVersion(),
  envDir: configuredDataDir,
  appData: appDataRoot
});
fs.mkdirSync(dataDir, { recursive: true });
app.setPath('userData', dataDir);
let displayCompatHardwareDisabled = false;
let displayCompatRuntimeHardwareDisabled = false;
const displayCompatPath = path.join(dataDir, 'display-compat.json');
try {
  const saved = JSON.parse(fs.readFileSync(displayCompatPath, 'utf8'));
  displayCompatHardwareDisabled = saved?.disableHardwareAcceleration === true;
} catch (_) {
  displayCompatHardwareDisabled = false;
}
displayCompatRuntimeHardwareDisabled = displayCompatHardwareDisabled;
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.exit(0);
} else {
app.on('second-instance', () => {
  appLogger.info('electron', 'second-instance');
  if (!workspaceStarted) {
    if (agreementWindow && !agreementWindow.isDestroyed()) {
      if (agreementWindow.isMinimized()) agreementWindow.restore();
      agreementWindow.show();
      agreementWindow.focus();
    }
    return;
  }
  showMainWindow();
});
const gpuFallbackMarkerPath = path.join(dataDir, 'gpu-hardware-fallback.json');
let gpuFallbackMarkerFound = false;
try {
  gpuFallbackMarkerFound = fs.existsSync(gpuFallbackMarkerPath);
} catch (_) {}
if (process.env.QINGCHANG_DISABLE_GPU === '1' || gpuFallbackMarkerFound || displayCompatHardwareDisabled) {
  // 只有用户显式排障或上一轮 GPU 主进程异常退出时，才回退到软件渲染。
  app.disableHardwareAcceleration();
}
if (app.isPackaged) {
  try {
    const migration = withLedgerLock(path.join(dataDir, DATA_DIR_DATABASE_NAME), () => migrateTrialDataIfNeeded({
      targetDir: dataDir,
      trialDir: path.join(appDataRoot, TRIAL_DIR_NAME)
    }));
    if (migration.migrated) console.log('已将快速记账试用数据安全迁入正式目录：', migration.markerPath);
  } catch (error) {
    console.error('快速记账试用数据自动迁移失败，已保留原目录：', error.message);
  }
}
const quickTrace = createQuickTrace(() => app.getPath('userData'));
const quickFeedbackService = createQuickFeedbackService({
  logPath: path.join(app.getPath('userData'), 'logs', 'quick-feedback.log'),
  beep: () => shell.beep(),
  minBeepIntervalMs: 1500
});
const appLogger = createAppLogger({
  directory: path.join(app.getPath('userData'), 'logs'),
  maxBytes: 2 * 1024 * 1024,
  maxBackups: 3
});
if (gpuFallbackMarkerFound) {
  appLogger.warn('electron', 'hardware-acceleration-fallback', {
    reason: 'previous-gpu-process-failure',
    marker: gpuFallbackMarkerPath
  });
}
let rendererErrorWindowStartedAt = 0;
let rendererErrorCount = 0;
let administratorDetected = null;
let administratorDetectionPromise = null;
let lastUpdaterLogPhase = '';
let updaterFeedSourceCount = 0;
const diagnosticLogExportService = createDiagnosticLogExportService({
  userDataDir: app.getPath('userData'),
  dialog,
  shell,
  getMainWindow: () => mainWindow,
  getEnvSummary: () => diagnosticEnvironmentSummary(),
  getRecordingDirectories: () => recordingDirectoriesForDiagnostics(),
  getDesktopPath: () => app.getPath('desktop')
});

process.on('uncaughtException', error => {
  appLogger.error('process', 'uncaughtException', error);
  try { console.error('未捕获的主进程异常：', error); } catch (_) {}
});
process.on('unhandledRejection', reason => {
  appLogger.error('process', 'unhandledRejection', reason instanceof Error ? reason : { reason: String(reason) });
  try { console.error('未处理的主进程 Promise 拒绝：', reason); } catch (_) {}
});
app.on('render-process-gone', (_event, webContents, details) => {
  appLogger.error('electron', 'render-process-gone', {
    reason: details?.reason || '',
    exitCode: details?.exitCode,
    webContentsId: webContents?.id || 0
  });
});
app.on('child-process-gone', (_event, details) => {
  appLogger.error('electron', 'child-process-gone', {
    type: details?.type || '',
    reason: details?.reason || '',
    exitCode: details?.exitCode,
    serviceName: details?.serviceName || ''
  });
  const type = String(details?.type || '').toLowerCase();
  const reason = String(details?.reason || '').toLowerCase();
  if (type === 'gpu' && ['abnormal-exit', 'crashed', 'oom', 'launch-failed', 'integrity-failure'].includes(reason)) {
    try {
      fs.mkdirSync(path.dirname(gpuFallbackMarkerPath), { recursive: true });
      fs.writeFileSync(gpuFallbackMarkerPath, JSON.stringify({
        at: new Date().toISOString(),
        reason: details?.reason || 'unknown',
        exitCode: details?.exitCode ?? null
      }, null, 2), 'utf8');
    } catch (error) {
      appLogger.warn('electron', 'hardware-acceleration-fallback-marker-failed', {
        message: error?.message || String(error)
      });
    }
  }
});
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
let highlightCutService=null;
let rifeEngineService=null;
let fileStorageService=null;
let douyinLiveCapture=null;
let titleFontService=null;
let appUpdater=null;
let telemetryService=null;
let nvidiaVibrance=null;
let nvidiaIntegrationController=null;
let gameSessionService=null;
let updaterStartupTimer=null;
let updaterFlushPending=null;
let recordingTelemetryPhase='';
let trialLedgerImportInFlight=false;
let mainWindowBackground=false;
let foregroundAudioActive=false;
const obsTelemetry=require('./obs-telemetry').createClient();
const reportObsTelemetry=require('./obs-telemetry').createClient({onChange:value=>performanceCapture?.recordLive(value)});
douyinLiveCapture=createDouyinLiveCapture({
 app,BrowserWindow,session,
 getDataDir:()=>app.getPath('userData'),
 getSettings:()=>appData?.settings?.streamReview,
 onUpdate:value=>{if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('douyin:capture-status',value);}
});
let repairRestartScheduled=false;
const requireRepair=()=>{if(!frameRepair)throw Error('掉帧修复未初始化，请重新打开轻场');return frameRepair;};
function requireToolkit() { if(!toolkit)throw new Error(toolkitError || '维护工具尚未初始化');return toolkit; }
function readEncryptedLedger(file) {
  let bytes;
  try {
    bytes = fs.readFileSync(file);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows 本机加密不可用');
  const data = JSON.parse(safeStorage.decryptString(bytes));
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('还原记录不完整');
  return data;
}
function writeEncryptedLedger(file, data) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows 本机加密不可用');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, safeStorage.encryptString(JSON.stringify(data)));
  fs.renameSync(`${file}.tmp`, file);
}
function recordOptimization(label, result) { try { toolkit?.record(label, result.liveApplied !== false, result.detail || '设置已应用并回读校验'); } catch(error) { console.error('优化记录保存失败', error.message); } }
function getTitleFontService() {
  if (!titleFontService) titleFontService=createTitleFontService({root:path.join(app.getPath('userData'),'fonts')});
  return titleFontService;
}
function bundledFfmpegPath(){
  return app.isPackaged?path.join(process.resourcesPath,'recording','ffmpeg','ffmpeg.exe'):path.join(__dirname,'vendor','recording','ffmpeg','ffmpeg.exe');
}
function bundledSfxDirectory(){
  return app.isPackaged?path.join(process.resourcesPath,'sfx'):path.join(__dirname,'media','sfx');
}
function requireRifeEngineService(){
  if(!rifeEngineService)throw new Error('补帧工具服务还没有准备好，请重新打开轻场');
  return rifeEngineService;
}

function databasePath() { return path.join(app.getPath('userData'), DB_NAME); }
function trialDataDirectory() { return path.join(appDataRoot, TRIAL_DIR_NAME); }
function trialLedgerImportInfo() {
  return trialLedgerImportStatus({
    targetDir: app.getPath('userData'),
    trialDir: trialDataDirectory()
  });
}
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
let rapidOcr = null;
function getRapidOcr() {
  if (!rapidOcr) {
    rapidOcr = createRapidOcr({
      sourceDirectory: app.isPackaged ? path.join(process.resourcesPath, 'ocr') : path.join(__dirname, 'vendor', 'ocr')
    });
  }
  return rapidOcr;
}

function preprocessOcrCrop(image, box) {
  const sourceSize = image.getSize();
  const cropBox = expandBox(box, sourceSize.width, sourceSize.height);
  if (!cropBox) return null;
  const cropped = image.crop(cropBox);
  const scaled = cropped.resize({
    width: Math.max(1, cropBox.width * 3),
    height: Math.max(1, cropBox.height * 3),
    quality: 'best'
  });
  const size = scaled.getSize();
  const bitmap = Buffer.from(scaled.toBitmap());
  for (let index = 0; index + 3 < bitmap.length; index += 4) {
    const blue = bitmap[index];
    const green = bitmap[index + 1];
    const red = bitmap[index + 2];
    const luminance = red * 0.299 + green * 0.587 + blue * 0.114;
    const value = luminance >= 142 ? 255 : 0;
    bitmap[index] = value;
    bitmap[index + 1] = value;
    bitmap[index + 2] = value;
    bitmap[index + 3] = 255;
  }
  return {
    box: cropBox,
    image: nativeImage.createFromBitmap(bitmap, { width: size.width, height: size.height, scaleFactor: 1 })
  };
}

function parseAmountOcr(kind, ocr) {
  return kind === 'cash'
    ? quickLedger.parseHaufcoinBalance(ocr)
    : quickLedger.parseTotalAsset(ocr);
}

function parseAmountCrop(kind, ocr) {
  if (kind === 'cash') return quickLedger.parseHaufcoinCrop(ocr);
  const label = {
    text: '总资产',
    x: 0,
    y: 0,
    width: Math.max(40, Math.min(120, Number(ocr.width) * 0.35)),
    height: Math.max(16, Math.min(32, Number(ocr.height) * 0.25)),
    words: []
  };
  label.words.push({ text: label.text, x: label.x, y: label.y, width: label.width, height: label.height });
  return quickLedger.parseTotalAsset({ ...ocr, lines: [label, ...(ocr.lines || [])] });
}

function chineseOcrLines(ocr) {
  return (Array.isArray(ocr?.lines) ? ocr.lines : [])
    .filter(line => /[\u3400-\u9fff]/.test(String(line?.text || '')));
}

async function recognizeScreenshotAmount(kind, imageBase64) {
  const bytes = Buffer.from(imageBase64, 'base64');
  const image = nativeImage.createFromBuffer(bytes);
  if (image.isEmpty()) return { ok: false, reason: '这张图没读准。请看截图，把正确的数字填进去。' };
  const size = image.getSize();
  let rapid = null;
  let rapidResult = null;
  let rapidVerification = null;
  let rapidVerificationResult = null;

  try {
    rapid = await getRapidOcr().recognize(bytes, size);
    rapidResult = parseAmountOcr(kind, rapid);
    if (rapidResult.ok && rapidResult.box) {
      const crop = preprocessOcrCrop(image, rapidResult.box);
      if (crop) {
        const cropInput = await getRapidOcr().recognize(crop.image.toPNG(), crop.image.getSize());
        rapidVerificationResult = parseAmountCrop(kind, cropInput);
        if (amountMatches(rapidResult, rapidVerificationResult)) {
          return {
            ...rapidResult,
            source: 'rapidocr',
            region: 'full+crop',
            verifiedBy: 'rapidocr',
            verificationText: rapidVerificationResult.valueText || '',
            cropBox: crop.box
          };
        }
      }
    }
  } catch (_) {
    rapid = null;
    rapidResult = null;
  }

  try {
    const windowsRaw = await runOcrHelper('ocr-total.ps1', imageBase64);
    const windows = parseOcrJson(windowsRaw);
    if (!windows) throw new Error('Windows OCR JSON 无效');
    if (kind === 'cash') {
      const result = parseAmountOcr(kind, windows);
      if (result.ok) return { ...result, source: 'windows-ocr', region: 'full', fallback: true };
    } else {
      const labels = chineseOcrLines(rapid);
      const merged = parseAmountOcr(kind, {
        width: Number(windows.width) || size.width,
        height: Number(windows.height) || size.height,
        lines: [...labels, ...(Array.isArray(windows.lines) ? windows.lines : [])]
      });
      if (merged.ok) return { ...merged, source: 'windows-ocr', region: 'full-label-merge', fallback: true };
    }
  } catch (_) {}

  const label = kind === 'cash' ? '哈夫币余额' : '总资产';
  return {
    ok: false,
    reason: `这张图里的${label}没读准。请看截图，把正确的数字填进去。`,
    source: 'fallback-failed',
    region: 'failed',
    rapid: cashOcrBrief(rapidResult),
    rapidVerification: cashOcrBrief(rapidVerificationResult)
  };
}

function saveLocal(data, { force = false, backup = false, lockedFile = ''} = {}) {
  if (!app.isReady()) throw new Error('应用尚未启动完成');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows 本机加密不可用，轻场已阻止保存敏感数据');
  const body = Buffer.from(JSON.stringify(data), 'utf8');
  if (!localKey) localKey = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', localKey, iv);
  const ciphertext = Buffer.concat([cipher.update(body), cipher.final()]);
  const wrappedKey = safeStorage.encryptString(localKey.toString('base64'));
  const sealed = JSON.stringify({ format: 'qingchang-local-v1', key: wrappedKey.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: ciphertext.toString('base64') });
  const sealedBytes = Buffer.from(sealed, 'utf8');
  const write = file => {
    if (!force) assertFileUnchanged(file, loadedSignature);
    let backupPath = '';
    if (backup && fileSignature(file)) {
      backupPath = file + '.bak-' + Date.now() + '-' + crypto.randomUUID();
      fs.copyFileSync(file, backupPath, fs.constants.COPYFILE_EXCL);
    }
    replaceLedgerFile(file, sealedBytes);
    loadedSignature = signatureOf(sealedBytes);
    appData = data;
    loadError = '';
    return backupPath ? { ok: true, backupPath } : { ok: true };
  };
  return lockedFile ? write(lockedFile) : withLedgerLock(databasePath(), write);
}

function detectAdministrator() {
  if (administratorDetected !== null) return Promise.resolve(administratorDetected);
  if (administratorDetectionPromise) return administratorDetectionPromise;
  if (process.platform !== 'win32') {
    administratorDetected = false;
    return Promise.resolve(false);
  }
  administratorDetectionPromise = execFileAsync('powershell.exe', [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
    '([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)'
  ], { windowsHide: true, timeout: 6000, maxBuffer: 16 * 1024 })
    .then(({ stdout }) => {
      administratorDetected = String(stdout || '').trim().toLowerCase() === 'true';
      return administratorDetected;
    })
    .catch(() => {
      administratorDetected = false;
      return false;
    })
    .finally(() => {
      administratorDetectionPromise = null;
    });
  return administratorDetectionPromise;
}

function recordingDirectoriesForDiagnostics() {
  const values = [];
  try {
    const current = fileStorageService?.folders?.()?.recordings;
    if (current) values.push(current);
  } catch (_) {}
  const configured = appData?.settings?.recording?.folder;
  if (configured) values.push(configured);
  return [...new Set(values.filter(Boolean).map(value => path.resolve(String(value))))];
}

async function diagnosticEnvironmentSummary() {
  const updater = (() => {
    try { return appUpdater?.getStatus?.() || {}; } catch (_) { return {}; }
  })();
  const monitorAlerts = appData?.settings?.monitor?.alerts || {};
  return {
    generatedAt: new Date().toISOString(),
    softwareVersion: app.getVersion(),
    platform: process.platform,
    osVersion: typeof os.version === 'function' ? os.version() : os.release(),
    windowsRelease: os.release(),
    architecture: process.arch,
    administrator: await detectAdministrator(),
    packaged: app.isPackaged,
    shortcuts: {
      bindings: { ...(appData?.settings?.shortcuts || {}) },
      scopes: { ...(appData?.settings?.shortcutScopes || {}) }
    },
    recording: {
      quality: String(appData?.settings?.recording?.quality || ''),
      gameSound: appData?.settings?.recording?.gameSound === true,
      microphone: appData?.settings?.recording?.microphone === true
    },
    monitor: {
      enabled: monitorAlerts.enabled === true,
      sound: monitorAlerts.sound !== false
    },
    shortcutFeedbackSound: appData?.settings?.quick?.shortcutSound !== false,
    updates: {
      configured: updater.feedsConfigured === true,
      sourceCount: updaterFeedSourceCount,
      phase: String(updater.phase || '')
    }
  };
}

function logStartupSummary() {
  return diagnosticEnvironmentSummary()
    .then(summary => appLogger.info('app', 'application-start', summary))
    .catch(error => appLogger.error('app', 'startup-summary-failed', error));
}

function sendUpdaterStatus(value) {
  const phase = String(value?.phase || '');
  if (phase !== lastUpdaterLogPhase) {
    lastUpdaterLogPhase = phase;
    const details = {
      phase,
      currentVersion: String(value?.currentVersion || ''),
      availableVersion: String(value?.availableVersion || ''),
      message: String(value?.message || ''),
      feedsConfigured: value?.feedsConfigured === true
    };
    if (phase === 'error') appLogger.error('updater', 'update-status', details);
    else if (phase === 'idle' && /无法连接/.test(details.message)) appLogger.warn('updater', 'update-status', details);
    else appLogger.info('updater', 'update-status', details);
  }
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send('updater:status', value);
  }
}

function trackTelemetry(event) {
  if (!telemetryService) return;
  Promise.resolve(telemetryService.track(String(event || '')))
    .catch(error => appLogger.warn('telemetry', 'telemetry-request-failed', { message: error?.message || String(error) }));
}

function updaterDevelopmentBlockReason() {
  if (app.isPackaged) return '';
  try {
    const file = path.join(app.getPath('userData'), '.updater-test-block-reason');
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : '';
  } catch {
    return '';
  }
}

function requestUpdaterFlush(timeoutMs = 12000) {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed()) {
    return Promise.reject(new Error('主窗口不可用，无法保存后更新'));
  }
  if (updaterFlushPending) return Promise.reject(new Error('上一次更新保存请求仍在处理中'));
  const requestId = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const finish = (error, value) => {
      if (!updaterFlushPending || updaterFlushPending.requestId !== requestId) return;
      clearTimeout(updaterFlushPending.timer);
      updaterFlushPending = null;
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => finish(new Error('等待数据保存超时，已取消重启更新')), Math.max(1000, Number(timeoutMs) || 12000));
    updaterFlushPending = { requestId, finish, timer };
    mainWindow.webContents.send('updater:prepare-install', { requestId, timeoutMs });
  });
}

function decryptLocalDataFile(file) {
  let raw;
  try {
    raw = fs.readFileSync(file);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    appLogger.error('ledger', 'read-failed', { message: error.message });
    throw new Error('暂时打不开本地账本，已暂停自动写入以保护旧数据。');
  }
  if (!safeStorage.isEncryptionAvailable()) throw new Error('本机暂时无法读取加密账本，已暂停自动写入以保护旧数据。');
  try {
    const sealed = JSON.parse(raw.toString('utf8'));
    if (sealed.format !== 'qingchang-local-v1') throw new Error('本地数据库版本不受支持');
    const key = Buffer.from(safeStorage.decryptString(Buffer.from(sealed.key, 'base64')), 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(sealed.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(sealed.tag, 'base64'));
    const clear = Buffer.concat([decipher.update(Buffer.from(sealed.data, 'base64')), decipher.final()]);
    const data = JSON.parse(clear.toString('utf8'));
    return { data, key, raw };
  }
  catch (error) {
    appLogger.error('ledger', 'decrypt-failed', { message: error.message });
    throw new Error('本机加密钥匙与这份账本不匹配，已暂停自动写入以保护旧数据。');
  }
}

function loadLocal() {
  const result = decryptLocalDataFile(databasePath());
  if (!result) {
    loadedSignature = null;
    return null;
  }
  localKey = result.key;
  loadedSignature = signatureOf(result.raw);
  return result.data;
}

function readTrialLedgerInProfile(file) {
  return new Promise((resolve, reject) => {
    const args = app.isPackaged
      ? [ledgerReaderFlag, file]
      : [__filename, ledgerReaderFlag, file];
    const child = spawn(process.execPath, args, {
      env: { ...process.env, ELECTRON_DISABLE_SANDBOX: '1' },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const marker = '__QINGCHANG_TRIAL_LEDGER__';
    const maximumBytes = 256 * 1024 * 1024;
    let stdout = '';
    let stderr = '';
    let size = 0;
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(new Error('读取 0.15 试用版账本超时'));
    }, 20000);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      stdout += chunk;
      size += Buffer.byteLength(chunk);
      if (size > maximumBytes) {
        child.kill();
        finish(new Error('0.15 试用版账本过大，无法安全导入'));
      }
    });
    child.stderr.on('data', chunk => {
      if (stderr.length < 8192) stderr += chunk;
    });
    child.once('error', error => finish(error));
    child.once('close', code => {
      if (settled) return;
      const line = stdout.split(/\r?\n/).find(item => item.startsWith(marker));
      if (!line) {
        finish(new Error(`读取 0.15 试用版账本失败${stderr.trim() ? `：${stderr.trim()}` : ''}`));
        return;
      }
      let payload;
      try {
        payload = JSON.parse(line.slice(marker.length));
      } catch {
        finish(new Error('读取 0.15 试用版账本返回内容无效'));
        return;
      }
      if (payload.ok !== true) {
        finish(new Error(payload.error || '无法读取 0.15 试用版账本'));
        return;
      }
      if (code !== 0 && !payload.data) {
        finish(new Error('读取 0.15 试用版账本异常退出'));
        return;
      }
      finish(null, payload.data);
    });
  });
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
    appData.settings.streamReview=douyinLiveModel.normalizeSettings(appData.settings.streamReview);
    if(shortcutModel.migrateLegacySettings(appData.settings).changed)saveLocal(appData);
  }
  if(appData){
    ensureStorageShape(appData);
    markAttachmentAvailability(appData);
  }
  const vibranceLedger = path.join(app.getPath('userData'), 'nvidia-vibrance.enc');
  nvidiaVibrance = createNvidiaVibranceController({
    scriptPath: app.isPackaged
      ? path.join(process.resourcesPath, 'nvidia-vibrance-native.ps1')
      : path.join(__dirname, 'nvidia-vibrance-native.ps1'),
    read: () => readEncryptedLedger(vibranceLedger),
    write: data => writeEncryptedLedger(vibranceLedger, data),
    logger: appLogger,
    onChange: status => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('nvidia-vibrance:update', status);
      }
    }
  });
  nvidiaIntegrationController = nvidiaIntegration.createNvidiaIntegrationController({
    userDataPath: app.getPath('userData'),
    logger: appLogger,
    smokeMode: process.env.QINGCHANG_NVIDIA_SMOKE_MODE === '1',
    progress: value => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('nvidia-dlss:progress', value);
      }
    }
  });
  const gameSessionLedger = path.join(app.getPath('userData'), 'game-session.enc');
  gameSessionService = createGameSessionService({
    read: () => readEncryptedLedger(gameSessionLedger),
    write: data => writeEncryptedLedger(gameSessionLedger, data),
    logger: appLogger,
    detectGame: () => optimizationTools.runNative('game-running'),
    power: {
      snapshot: () => optimization.activePowerGuid(),
      supply: () => optimization.powerSupplyStatus(),
      apply: () => optimization.applyPerformancePower(),
      restore: guid => optimization.restorePowerPlan(guid)
    },
    background: {
      status: () => requireToolkit().status(),
      start: () => requireToolkit().startResources(),
      restore: () => requireToolkit().restoreResources()
    },
    preventSleep: {
      start: () => powerSaveBlocker.start('prevent-display-sleep'),
      stop: id => powerSaveBlocker.stop(id)
    },
    vibrance: nvidiaVibrance,
    onChange: status => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('game-session:update', status);
      }
    }
  });
  telemetryService=createTelemetryService({
    userDataDir:app.getPath('userData'),
    version:app.isPackaged?app.getVersion():'0.18.0-dev',
    enabled:()=>appData?.settings?.privacy?.anonymousTelemetry!==false,
    channel:()=>appData?.settings?.updates?.channel==='beta'?'beta':'stable',
    role:()=>appData?.role||'unknown',
    onError:error=>appLogger.warn('telemetry','telemetry-init-failed',{message:String(error?.message||error).slice(0,500)})
  });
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
    userDataDir:app.getPath('userData'),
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
    onUpdate:value=>{
      const phase=String(value?.phase||'');
      if(phase==='recording'&&recordingTelemetryPhase!=='recording')trackTelemetry('recording_start');
      if(phase==='saved'&&recordingTelemetryPhase!=='saved')trackTelemetry('recording_finish');
      recordingTelemetryPhase=phase;
      if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('recording:update',value);
    },
    onDiagnostic:event=>{
      const details={
       type:event?.type||'',message:event?.message||'',previous:event?.previous||'',phase:event?.phase||'',
       warning:event?.warning||'',capturedBytes:event?.capturedBytes,exitCode:event?.exitCode,
       hardwarePreferIntegrated:event?.hardwarePreferIntegrated,captureScope:event?.captureScope,
       wcapErrorLog:event?.wcapErrorLog
      };
      for(const key of Object.keys(details))if(details[key]===undefined)delete details[key];
      const logMessage=`${event?.type||'recording-diagnostic'}${event?.wcapErrorLog?` | ${event.wcapErrorLog}`:''}`;
      if(['recording-error','wcap-stderr','wcap-attempt-failed'].includes(event?.type))appLogger.error('recording',logMessage,details);
      else appLogger.info('recording',logMessage,details);
    },
    getSavedShortcut:()=>appData?.settings?.shortcuts?.recordToggle||'',
    getActiveSessionId:()=>appData?.stream?.active===true?String(appData.stream.id||''):'',
    getChapters:({startMs,endMs}={})=>{
      const from=Number(startMs),to=Number(endMs);
      if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from)return [];
      return (appData?.clips||[]).filter(clip=>{
        const at=Date.parse(clip?.at);
        return Number.isFinite(at)&&at>=from&&at<to;
      }).map(clip=>({id:String(clip.id||''),at:clip.at,title:String(clip.title||'精彩操作')}));
    },
    getStorageFolders:()=>fileStorageService.folders(),
    chooseStorageRoot:()=>fileStorageService.chooseRoot(),
    changeStorageRoot:root=>fileStorageService.changeRoot(root)
  });
  rifeEngineService=createRifeEngineService({
    userDataDir:app.getPath('userData'),
    logger:appLogger
  });
  highlightCutService=createHighlightCutService({
    app,
    dialog,
    shell,
    getMainWindow:()=>mainWindow,
    userDataDir:app.getPath('userData'),
    ffmpegPath:bundledFfmpegPath(),
    ocrDirectory:app.isPackaged?path.join(process.resourcesPath,'ocr'):path.join(__dirname,'vendor','ocr'),
    tempRoot:path.join(app.getPath('userData'),'highlight-cut','tmp'),
    logger:appLogger,
    rifeEngineService,
    sfxDirectory:bundledSfxDirectory(),
    onUpdate:value=>{if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('highlight-cut:update',value);}
  });
  performanceCapture=createPerformanceCapture({
    executable:app.isPackaged?path.join(process.resourcesPath,'presentmon','PresentMon.exe'):path.join(__dirname,'vendor','presentmon','PresentMon.exe'),
    listProcesses:()=>optimizationTools.runNative('game-processes'),
    sampleHardware:createHardwareSampler(optimization.createPerformanceSampler(),app.isPackaged?path.join(process.resourcesPath,'hardware-monitor','QingchangSensors.exe'):path.join(__dirname,'vendor','hardware-monitor','QingchangSensors.exe')),
    liveSource:{start:source=>{if(source==='obs')reportObsTelemetry.start({...appData?.settings?.setup});else reportObsTelemetry.stop();},stop:()=>reportObsTelemetry.stop(),read:(source,now)=>source==='obs'?reportObsTelemetry.read():{...douyinTelemetry.readSnapshot(appDataRoot,now),source:'douyin'}},getReports:()=>appData?.performanceReports||[],
    saveReports:list=>{if(loadError||!appData)throw new Error('本地数据不可写，请先进入工作台或恢复备份');saveLocal({...appData,performanceReports:list});},
    onChange:value=>{if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('performance:update',value);}
  });
  screenMonitor=createScreenMonitor({BrowserWindow,screen,globalShortcut:null,onAlert:alert=>{
    appLogger.warn('monitor','alert-triggered',{kind:alert?.kind||'',title:alert?.title||'',detail:alert?.detail||'',beep:true});
    shell.beep();
  },
    executable:app.isPackaged?path.join(process.resourcesPath,'presentmon','PresentMon.exe'):path.join(__dirname,'vendor','presentmon','PresentMon.exe'),
    sampleHardware:createHardwareSampler(optimization.createPerformanceSampler(),app.isPackaged?path.join(process.resourcesPath,'hardware-monitor','QingchangSensors.exe'):path.join(__dirname,'vendor','hardware-monitor','QingchangSensors.exe')),appDataDirectory:appDataRoot,listProcesses:()=>optimizationTools.runNative('game-processes'),loadConfig:()=>({...appData?.settings?.monitor,liveSource:appData?.settings?.monitor?.liveSource||appData?.settings?.setup?.mode||'douyin'}),
    liveSource:{start:config=>{if(config.liveSource==='obs')obsTelemetry.start(appData?.settings?.setup);else obsTelemetry.stop();},stop:()=>obsTelemetry.stop(),read:config=>{if(config.liveSource==='obs'){obsTelemetry.start(appData?.settings?.setup);return obsTelemetry.read();}return {...douyinTelemetry.readSnapshot(appDataRoot,Date.now()),source:'douyin'};}},
    saveConfig:config=>{if(!appData)throw new Error('请先进入工作台后再保存监测设置');const next=structuredClone(appData);next.settings.monitor=config;next.settings.setup||={};next.settings.setup.mode=config.liveSource;saveLocal(next);},
    onChange:value=>{if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('monitor:update',value);}
  });
  let updaterFeedUrls=[];
  let updaterBetaUrl='';
  try {
    updaterFeedUrls=resolveFeedUrls();
    updaterBetaUrl=resolveBetaUpdateUrl();
    updaterFeedSourceCount=updaterFeedUrls.length+(updaterBetaUrl?1:0);
  } catch (error) {
    updaterFeedSourceCount=0;
    appLogger.error('updater','feed-config-invalid',error);
    console.error('更新源配置无效，本次按未配置处理：', error.message);
  }
  appUpdater=createAppUpdater({
    currentVersion:app.getVersion(),
    userDataDir:app.getPath('userData'),
    feedUrls:updaterFeedUrls,
    betaUrl:updaterBetaUrl,
    allowLocalhost:localhostAllowed(),
    getChannel:()=>appData?.settings?.updates?.channel==='beta'?'beta':'stable',
    getBetaAccessCode:()=>appData?.settings?.updates?.betaAccessCode||'',
    getAnonId:()=>telemetryService?.getAnonymousId?.()||'',
    installExecutablePath:app.getPath('exe'),
    onStatus:sendUpdaterStatus,
    getInstallBlockReason:()=>{
      if(recordingService?.isActive()===true)return '当前正在录屏，请先停止并保存录像后再重启更新';
      if(frameRepair?.isBusy?.()===true)return '当前正在处理帧修复任务，请等待完成后再重启更新';
      const developmentBlock=updaterDevelopmentBlockReason();
      if(developmentBlock)return developmentBlock;
      return '';
    },
    prepareInstall:async()=>{await requestUpdaterFlush();douyinLiveCapture?.flushPending();},
    onLaunched:()=>{
      explicitQuit=true;
      pendingCloseRemember=false;
      closeApproved=true;
      setTimeout(()=>app.quit(),1000);
    }
  });
  createTray();
  createWindow();
  updaterStartupTimer=appUpdater.scheduleSilentCheck(3000);
  trackTelemetry('app_start');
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
  Promise.resolve(nvidiaVibrance?.recover?.())
    .then(()=>gameSessionService?.recover?.())
    .then(()=>gameSessionService?.start?.())
    .catch(error=>appLogger.error('game-session','startup-recovery-failed',error));
  applyHotkeys(appData?.settings?.shortcuts||{},appData?.settings?.shortcutScopes||{}).catch(error=>console.error('快捷键启动失败：',error.message));
}

function applyMainWindowBackgroundMode(background) {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed()) return;
  mainWindowBackground=background===true;
  mainWindow.webContents.setBackgroundThrottling(mainWindowBackground);
  mainWindow.webContents.send('app:visibility-mode',{
    mode:mainWindowBackground?'background':'foreground',
    hidden:mainWindowBackground,
    foregroundAudio:foregroundAudioActive
  });
  const monitorVisible=screenMonitor?.status?.().visible===true;
  const captureRunning=performanceCapture?.status?.(false)?.running===true;
  const idle=backgroundRuntime.shouldSuspendIdle({
    hidden:mainWindowBackground,
    foregroundAudio:foregroundAudioActive,
    monitorVisible,
    captureRunning,
    repairBusy:frameRepair?.isBusy?.()===true
  });
  if(idle){
    Promise.resolve(screenMonitor?.suspendIdleResources?.()).catch(error=>console.error('后台监测资源暂停失败:',error.message));
    liveAssistant.suspendIdleResources?.();
  }else{
    Promise.resolve(screenMonitor?.resumeIdleResources?.()).catch(error=>console.error('监测资源恢复失败:',error.message));
  }
}

function showMainWindow() {
  if (!app.isReady()) return;
  if (!mainWindow || mainWindow.isDestroyed()) { createWindow(); return; }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  applyMainWindowBackgroundMode(false);
  tray?.setToolTip('轻场');
}

function hideMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.hide();
  applyMainWindowBackgroundMode(true);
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
    const recordingActive = recordingService?.isActive() === true;
    closeDialog = new BrowserWindow({
      width: 420, height: 360, useContentSize: true, frame: false,
      parent: mainWindow, modal: true, show: false, resizable: false,
      minimizable: false, maximizable: false, fullscreenable: false,
      title: '关闭轻场', backgroundColor: '#ffffff',
      webPreferences: { preload: path.join(__dirname, 'close-dialog-preload.js'), contextIsolation: true, nodeIntegration: false }
    });
    closeDialog.setMenuBarVisibility(false);
    closeDialog.loadFile(path.join(__dirname, 'close-dialog.html'), {
      query: { tray: tray ? '1' : '0', recording: recordingActive ? '1' : '0' }
    });
    closeDialog.once('ready-to-show', async () => {
      try {
        const height = await closeDialog.webContents.executeJavaScript(`(async()=>{
          await document.fonts.ready;
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          const main=document.querySelector('main');
          return Math.ceil(main.getBoundingClientRect().height);
        })()`);
        if (closeDialog && !closeDialog.isDestroyed() && Number.isFinite(height)) {
          closeDialog.setContentSize(420, Math.max(300, height));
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
  mainWindow.webContents.on('did-finish-load',()=>applyMainWindowBackgroundMode(!mainWindow?.isVisible()||mainWindow?.isMinimized()));
  mainWindow.on('hide',()=>applyMainWindowBackgroundMode(true));
  mainWindow.on('show',()=>applyMainWindowBackgroundMode(false));
  mainWindow.on('minimize',()=>applyMainWindowBackgroundMode(true));
  mainWindow.on('restore',()=>applyMainWindowBackgroundMode(false));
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
  mainWindow.on('closed', () => {
    mainWindow = null;if(!closeApproved&&screenMonitor&&process.platform==='win32')app.quit();
  });
}

const shortcutInput=createWindowsInput({
  scriptPath:app.isPackaged?path.join(process.resourcesPath,'shortcut-native.ps1'):path.join(__dirname,'shortcut-native.ps1'),
  logPath:path.join(app.getPath('userData'),'logs','shortcut-native.log')
});
const shortcutManager=require('./shortcut-manager').createShortcutManager({
  input:shortcutInput,
  onHealth:payload=>{
    const level=payload?.state==='game-no-input'?'warn':'info';
    appLogger[level]('shortcut',String(payload?.state||'health-event'),{
      state:payload?.state||'',
      message:payload?.message||'',
      at:payload?.at||0
    });
    quickTrace.append({event:'shortcut-health',...payload});
    if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('shortcut:health',payload);
  },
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
function applyHotkeys(settings={},scopes={},force=false){
  return shortcutManager.apply(settings,scopes,force)
    .then(result=>{
      appLogger.info('shortcut','hotkeys-applied',{force:force===true,result});
      return result;
    })
    .catch(error=>{
      appLogger.error('shortcut','hotkeys-apply-failed',error);
      throw error;
    });
}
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
const mainPageUrl = pathToFileURL(path.join(__dirname, 'index.html')).href;
function senderOk(event){return isTrustedSender(event, mainWindow, mainPageUrl);}
function writeDisplayCompatFile(value) {
  fs.mkdirSync(path.dirname(displayCompatPath), { recursive: true });
  const temporary = `${displayCompatPath}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(temporary, JSON.stringify({ disableHardwareAcceleration: value === true }, null, 2), 'utf8');
    fs.renameSync(temporary, displayCompatPath);
  } finally {
    try { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); } catch (_) {}
  }
}
ipcMain.handle('qingchang:display-compat-get',event=>{
  if(!senderOk(event))throw new Error('无效的显示兼容状态请求');
  return {
    disableHardwareAcceleration:displayCompatHardwareDisabled,
    restartRequired:displayCompatHardwareDisabled!==displayCompatRuntimeHardwareDisabled
  };
});
ipcMain.handle('qingchang:display-compat-set',(event,value)=>{
  if(!senderOk(event))throw new Error('无效的显示兼容设置请求');
  const enabled=value===true;
  writeDisplayCompatFile(enabled);
  displayCompatHardwareDisabled=enabled;
  return {
    disableHardwareAcceleration:enabled,
    restartRequired:enabled!==displayCompatRuntimeHardwareDisabled
  };
});
ipcMain.handle('qingchang:telemetry-track',(event,name)=>{
 if(!senderOk(event))throw new Error('无效的匿名统计请求');
 const value=String(name||'').trim();
 if(!ALLOWED_EVENTS.includes(value))return {ok:false,suppressed:true};
 trackTelemetry(value);
 return {ok:true};
});
function requireHighlightCutService(){if(!highlightCutService)throw new Error('高光剪辑还没有准备好，请重新打开轻场');return highlightCutService;}
ipcMain.handle('qingchang:highlight-rife-status',async event=>{
 if(!senderOk(event))throw new Error('无效的补帧工具状态请求');
 return requireRifeEngineService().getStatus();
});
ipcMain.handle('qingchang:highlight-rife-install',async event=>{
 if(!senderOk(event))throw new Error('无效的补帧工具安装请求');
 return requireRifeEngineService().install({
  onProgress:value=>{
   if(mainWindow&&!mainWindow.isDestroyed()&&!mainWindow.webContents.isDestroyed())mainWindow.webContents.send('highlight-rife:update',value);
  }
 });
});
ipcMain.handle('qingchang:highlight-rife-cancel',async event=>{
 if(!senderOk(event))throw new Error('无效的补帧工具取消请求');
 return requireRifeEngineService().cancelInstall();
});
ipcMain.handle('qingchang:highlight-sfx-list',event=>{
 if(!senderOk(event))throw new Error('无效的内置音效列表请求');
 return requireHighlightCutService().listBuiltinSfx();
});
ipcMain.handle('qingchang:highlight-choose-audio',async(event,kind)=>{
 if(!senderOk(event))throw new Error('无效的音频选择请求');
 const purpose=kind==='bgm'?'bgm':'sfx';
 const result=await dialog.showOpenDialog(mainWindow,{
  title:purpose==='bgm'?'选择背景音乐':'选择自定义音效',
  properties:['openFile'],
  filters:[{name:'音频文件',extensions:['mp3','wav','m4a','flac','ogg']}]
 });
 if(result.canceled||!result.filePaths[0])return {canceled:true,path:'',fileName:'',durationSec:0};
  const probed=await probeAudioDuration(result.filePaths[0],{ffmpegPath:bundledFfmpegPath()});
  return {canceled:false,path:probed.path,fileName:probed.fileName,durationSec:probed.durationSec,previewUrl:pathToFileURL(probed.path).href};
});
ipcMain.handle('qingchang:highlight-cut-status',event=>{
 if(!senderOk(event))throw new Error('无效的高光状态请求');
 return requireHighlightCutService().status();
});
ipcMain.handle('qingchang:highlight-cut-choose-files',event=>{
 if(!senderOk(event))throw new Error('无效的高光文件选择请求');
 return requireHighlightCutService().chooseFiles();
});
ipcMain.handle('qingchang:highlight-cut-scan',async(event,files)=>{
 if(!senderOk(event))throw new Error('无效的高光扫描请求');
 if(!Array.isArray(files)||files.length<1||files.length>20)throw new Error('一次请选择 1 到 20 个 MP4 文件');
 const value=await requireHighlightCutService().scan(files);
 if(value?.phase==='ready')trackTelemetry('highlight_scan');
 return value;
});
ipcMain.handle('qingchang:highlight-cut-scan-recording',async(event,id)=>{
 if(!senderOk(event))throw new Error('无效的录像高光请求');
 const record=(appData?.recordings||[]).find(item=>item.id===String(id))||
  (recordingService?.status?.().lastSaved?.id===String(id)?recordingService.status().lastSaved:null);
 if(!record?.path)throw new Error('录像记录不存在');
 const value=await requireHighlightCutService().scan([record.path]);
 if(value?.phase==='ready')trackTelemetry('highlight_scan');
 return value;
});
ipcMain.handle('qingchang:highlight-cut-cancel',event=>{
 if(!senderOk(event))throw new Error('无效的高光取消请求');
 return requireHighlightCutService().cancel();
});
ipcMain.handle('qingchang:highlight-cut-restore',(event,id)=>{
 if(!senderOk(event))throw new Error('无效的高光恢复请求');
 return requireHighlightCutService().restoreExcluded(String(id||''));
});
ipcMain.handle('qingchang:highlight-cut-sync',(event,segments)=>{
 if(!senderOk(event))throw new Error('无效的高光同步请求');
 return requireHighlightCutService().updateSegments(segments);
});
ipcMain.handle('qingchang:highlight-cut-choose-output',event=>{
 if(!senderOk(event))throw new Error('无效的高光目录请求');
 return requireHighlightCutService().chooseOutputDirectory();
});
ipcMain.handle('qingchang:highlight-cut-export',async(event,options={})=>{
 if(!senderOk(event))throw new Error('无效的高光导出请求');
 const value=await requireHighlightCutService().exportHighlights(options&&typeof options==='object'?options:{});
 if(value?.lastExport?.createdAt)trackTelemetry('highlight_export');
 return value;
});
ipcMain.handle('qingchang:highlight-cut-open-output',event=>{
 if(!senderOk(event))throw new Error('无效的高光目录打开请求');
 return requireHighlightCutService().openOutput();
});
ipcMain.handle('qingchang:log-error',(event,input={})=>{
  if(!senderOk(event))throw new Error('无效的日志上报请求');
  const timestamp=Date.now();
  if(!rendererErrorWindowStartedAt||timestamp-rendererErrorWindowStartedAt>=60000){
    rendererErrorWindowStartedAt=timestamp;
    rendererErrorCount=0;
  }
  rendererErrorCount+=1;
  if(rendererErrorCount>20)return {ok:true,suppressed:true};
  const value=input&&typeof input==='object'?input:{};
  appLogger.error('renderer',String(value.kind||'window-error').slice(0,40),{
    message:String(value.message||'未知页面错误').slice(0,2000),
    stack:String(value.stack||'').slice(0,4000),
    source:String(value.source||'').slice(0,1000),
    line:Number(value.line)||0,
    column:Number(value.column)||0
  });
  return {ok:true,suppressed:false};
});
ipcMain.handle('qingchang:quick-feedback',(event,input={})=>{
  if(!senderOk(event))throw new Error('无效的快捷键反馈请求');
  const title=String(input.title||'轻场快速记账').slice(0,60);
  const body=String(input.body||'').slice(0,200);
  const feedback=quickFeedbackService.dispatch({title,body,beep:input.beep===true});
  appLogger.info('feedback','quick-feedback',{title,beepRequested:input.beep===true,beepEmitted:feedback.beepEmitted,beepThrottled:feedback.beepThrottled});
  let notification=false;
  try{if(body&&Notification.isSupported()){new Notification({title,body,silent:true}).show();notification=true;}}catch(_){notification=false;}
  return {ok:true,notification,beep:feedback.beepEmitted,beepThrottled:feedback.beepThrottled};
});
ipcMain.handle('qingchang:export-diagnostic-logs',async event=>{
  if(!senderOk(event))throw new Error('无效的排障日志导出请求');
  const result=await diagnosticLogExportService.exportDiagnosticLogs();
  if(result?.ok)trackTelemetry('diagnostic_export');
  return result;
});
ipcMain.handle('qingchang:open-logs-folder',event=>{
  if(!senderOk(event))throw new Error('无效的日志目录请求');
  return diagnosticLogExportService.openLogsFolder();
});
ipcMain.handle('qingchang:quick-trace',(event,record={})=>{
  if(event.sender!==mainWindow?.webContents)throw new Error('无效的快速记账事件记录请求');
  const requestId=String(record?.requestId||'').slice(0,120);
  const stage=String(record?.stage||'').slice(0,80);
  if(!requestId||!stage)return {ok:false};
  quickTrace.append({event:'renderer-stage',stage,requestId,payload:record});
  return {ok:true};
});
ipcMain.handle('qingchang:app-info',()=>({version:app.isPackaged?app.getVersion():'0.18.0-dev',runtimeId:workflowRuntimeId,dataPath:app.getPath('userData'),legacyDataPath:legacyDataDir(appDataRoot),trialDataPath:trialDataDirectory(),dataIsolated:app.isPackaged&&isQuickTrialVersion(app.getVersion()),trial:isQuickTrialVersion(app.isPackaged?app.getVersion():'0.18.0-dev'),trialLedgerImport:trialLedgerImportInfo(),closeBehavior:effectiveCloseBehavior(),trayAvailable:!!tray,quickTracePath:quickTrace.tracePath(),platform:process.platform,windows:require('node:os').release()}));
ipcMain.handle('qingchang:updater-status',event=>{
  if(!senderOk(event))throw new Error('无效的更新状态请求');
  return appUpdater?.getStatus?.()||{phase:'unconfigured',currentVersion:app.getVersion(),feedsConfigured:false,message:'更新服务尚未初始化'};
});
ipcMain.handle('qingchang:updater-check',async event=>{
  if(!senderOk(event))throw new Error('无效的更新检查请求');
  if(!appUpdater)throw new Error('更新服务尚未初始化');
  return appUpdater.checkForUpdates({silent:false});
});
ipcMain.handle('qingchang:updater-download',async event=>{
  if(!senderOk(event))throw new Error('无效的更新下载请求');
  if(!appUpdater)throw new Error('更新服务尚未初始化');
  return appUpdater.downloadUpdate();
});
ipcMain.handle('qingchang:updater-cancel',async event=>{
  if(!senderOk(event))throw new Error('无效的更新取消请求');
  if(!appUpdater)throw new Error('更新服务尚未初始化');
  return appUpdater.cancelDownload();
});
ipcMain.handle('qingchang:updater-install',async event=>{
  if(!senderOk(event))throw new Error('无效的更新安装请求');
  if(!appUpdater)throw new Error('更新服务尚未初始化');
  return appUpdater.installUpdate();
});
ipcMain.on('qingchang:updater-install-ready',(event,requestId,ok,message)=>{
  if(!senderOk(event)||!updaterFlushPending||updaterFlushPending.requestId!==requestId)return;
  if(ok===true)updaterFlushPending.finish(null,{ok:true});
  else updaterFlushPending.finish(new Error(String(message||'当前数据尚未保存，已取消更新')));
});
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
ipcMain.handle('qingchang:douyin-capture-start',async(event,input={})=>{
 if(event.sender!==mainWindow?.webContents)throw new Error('无效的弹幕记录请求');
 const sessionId=String(input.sessionId||'');
 const current=appData?.stream?.active===true?appData.stream:null;
 if(!current||String(current.id||'')!==sessionId)throw new Error('当前没有对应的直播场次');
 return douyinLiveCapture.start({sessionId,startedAt:current.startedAt});
});
ipcMain.handle('qingchang:douyin-capture-stop',async event=>{
 if(event.sender!==mainWindow?.webContents)throw new Error('无效的弹幕记录请求');
 return douyinLiveCapture.stop({reason:'下播'});
});
ipcMain.handle('qingchang:douyin-capture-status',event=>{
 if(event.sender!==mainWindow?.webContents)throw new Error('无效的弹幕记录请求');
 return douyinLiveCapture.status();
});
ipcMain.handle('qingchang:stream-review-load',async(event,sessionId)=>{
 if(event.sender!==mainWindow?.webContents)throw new Error('无效的复盘请求');
 const id=String(sessionId||'');
 const session=(appData?.streamSessions||[]).find(item=>String(item.id||'')===id);
 if(!session)throw new Error('没有找到这场直播记录');
 const capture=await douyinLiveCapture.loadReview(id);
 const sessionStart=Date.parse(session.startedAt||'');
 const sessionEnd=Date.parse(session.endedAt||'')||(session.active?Date.now():sessionStart);
 const recordings=(appData?.recordings||[]).map(record=>{
  const startedAt=Date.parse(record.videoStartedAt||record.createdAt||'');
  const durationMs=Math.max(0,Number(record.durationMs)||0);
  const recordSessionId=String(record.sessionId||'');
  const belongs=recordSessionId
   ?recordSessionId===id
   :Number.isFinite(startedAt)&&Number.isFinite(sessionStart)&&(!Number.isFinite(sessionEnd)||startedAt>=sessionStart&&startedAt<=sessionEnd+60000);
  if(!belongs||!record.path)return null;
  const exists=fs.existsSync(record.path);
  return {
   id:String(record.id||''),fileName:String(record.fileName||''),path:String(record.path),
   videoStartedAt:record.videoStartedAt||'',createdAt:record.createdAt||'',durationMs,
   width:Number(record.width)||0,height:Number(record.height)||0,fps:Number(record.fps)||0,
   fileSize:Number(record.fileSize)||0,hasAudio:record.hasAudio===true,missing:!exists,
   videoUrl:exists?pathToFileURL(record.path).href:''
  };
 }).filter(Boolean).sort((a,b)=>Date.parse(a.videoStartedAt||a.createdAt)-Date.parse(b.videoStartedAt||b.createdAt));
 return {
  session,
  capture:capture.exists?capture:{exists:false,meta:{},chat:[],viewers:[]},
  clips:(appData?.clips||[]).filter(clip=>String(clip.sessionId||'')===id),
  recordings
 };
});
ipcMain.handle('qingchang:douyin-capture-diagnostics',event=>{
 if(event.sender!==mainWindow?.webContents)throw new Error('无效的弹幕记录请求');
 return douyinLiveCapture.diagnostics();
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
  app.quit();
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
ipcMain.handle('qingchang:load', event => {
  if (!senderOk(event)) throw new Error('请在轻场主窗口读取账本');
  if(appData)markAttachmentAvailability(appData);
  return { data: appData, encrypted: safeStorage.isEncryptionAvailable(), error: loadError };
});
ipcMain.handle('qingchang:title-save',async(event,dataUrl)=>{
 if(event.sender!==mainWindow?.webContents||typeof dataUrl!=='string'||dataUrl.length>32*1024*1024||!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(dataUrl))throw Error('标题图片无效');
 const bytes=Buffer.from(dataUrl.split(',')[1],'base64');if(!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw Error('标题图片格式无效');
 const testExportPath=!app.isPackaged?process.env.QINGCHANG_TITLE_EXPORT_PATH:null;
 if(testExportPath){const filePath=path.resolve(testExportPath);if(path.extname(filePath).toLowerCase()!=='.png')throw Error('测试导出路径必须为 PNG');fs.mkdirSync(path.dirname(filePath),{recursive:true});fs.writeFileSync(filePath,bytes);return {canceled:false,file:filePath};}
 const result=await dialog.showSaveDialog(mainWindow,{title:'保存透明标题 PNG',defaultPath:'轻场-直播标题.png',filters:[{name:'PNG 图片',extensions:['png']}]});if(result.canceled)return {canceled:true};fs.writeFileSync(result.filePath,bytes);return {canceled:false,file:result.filePath};
});
ipcMain.handle('qingchang:test-show-main',event=>{
 if(app.isPackaged||!process.env.QINGCHANG_TITLE_EXPORT_PATH)throw new Error('测试接口不可用');
 if(event.sender!==mainWindow?.webContents)throw new Error('无效的窗口恢复请求');
 showMainWindow();
 return true;
});
ipcMain.handle('qingchang:title-fonts-list',event=>{
 if(event.sender!==mainWindow?.webContents)throw new Error('无效的字体状态请求');
 return getTitleFontService().list();
});
ipcMain.handle('qingchang:title-font-read',(event,id)=>{
 if(event.sender!==mainWindow?.webContents)throw new Error('无效的字体读取请求');
 if(typeof id!=='string'||! /^[a-z0-9-]{1,64}$/.test(id))throw new Error('字体编号无效');
 return getTitleFontService().read(id);
});
ipcMain.handle('qingchang:title-font-download',(event,id)=>{
 if(event.sender!==mainWindow?.webContents)throw new Error('无效的字体下载请求');
 if(typeof id!=='string'||! /^[a-z0-9-]{1,64}$/.test(id))throw new Error('字体编号无效');
 return getTitleFontService().download(id,{onProgress:value=>{
  if(mainWindow&&!mainWindow.isDestroyed()&&!mainWindow.webContents.isDestroyed())mainWindow.webContents.send('title-font:progress',value);
 }});
});
ipcMain.handle('qingchang:foreground-audio',(event,active)=>{
 if(event.sender!==mainWindow?.webContents)throw new Error('无效的前台音频状态请求');
 foregroundAudioActive=active===true;
 applyMainWindowBackgroundMode(!mainWindow?.isVisible()||mainWindow?.isMinimized());
 return {active:foregroundAudioActive};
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
  if (typeof imageBase64 !== 'string' || imageBase64.length > 12 * 1024 * 1024 || !/^[A-Za-z0-9+/=]+$/.test(imageBase64)) {
    throw new Error('截图识别数据无效');
  }
  return recognizeScreenshotAmount('total', imageBase64);
});
ipcMain.handle('qingchang:ocr-cash', async (_event, imageBase64) => {
  if (typeof imageBase64 !== 'string' || imageBase64.length > 12 * 1024 * 1024 || !/^[A-Za-z0-9+/=]+$/.test(imageBase64)) {
    throw new Error('截图识别数据无效');
  }
  return recognizeScreenshotAmount('cash', imageBase64);
});
function captureImageResult(image, source) {
  if (image.isEmpty()) return null;
  if (image.getSize().width > 2560) image = image.resize({ width: 2560, quality: 'best' });
  let dataUrl = image.toDataURL();
  if (dataUrl.length > 12 * 1024 * 1024) {
    image = image.resize({ width: 1920, quality: 'best' });
    dataUrl = image.toDataURL();
  }
  if (dataUrl.length > 12 * 1024 * 1024) throw new Error('游戏截图过大，无法保存；请降低游戏分辨率后重试');
  const size = image.getSize();
  return { dataUrl, source, width: size.width, height: size.height, capturedAt: new Date().toISOString() };
}
const fullscreenCaptureError = '游戏用的是全屏模式，轻场截不到画面。请在游戏设置里把显示模式改成无边框，或者先切回游戏再按快捷键。';
async function captureGameDisplay() {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const width = Math.max(1280, Math.round(display.size.width * display.scaleFactor));
  const height = Math.max(720, Math.round(display.size.height * display.scaleFactor));
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: Math.min(2560, width), height: Math.min(1600, height) },
    fetchWindowIcons: false
  });
  const source = sources.find(item => String(item.display_id) === String(display.id)) || sources[0];
  if (!source) return null;
  return captureImageResult(source.thumbnail, source.name || '显示器截图');
}
async function captureGameWindow() {
  const display = screen.getPrimaryDisplay();
  const width = Math.max(1920, Math.min(2560, Math.round(display.size.width * display.scaleFactor)));
  const height = Math.max(1080, Math.min(1600, Math.round(display.size.height * display.scaleFactor)));
  const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width, height }, fetchWindowIcons: false });
  const games = sources.filter(source => /DeltaForce|三角洲|DELTA FORCE/i.test(source.name) && !/^轻场/.test(source.name));
  if (games.length > 1) throw new Error('找到多个三角洲窗口，请只保留一个游戏窗口后重试');
  if (games.length === 1) {
    const captured = captureImageResult(games[0].thumbnail, games[0].name);
    if (captured) return captured;
  }
  const gameRunning = await optimizationTools.runNative('game-running')
    .then(result => result?.running === true)
    .catch(() => false);
  if (!gameRunning) throw new Error('没有检测到三角洲游戏，请先打开游戏后再截图。');
  const displayCapture = await captureGameDisplay();
  if (displayCapture) return displayCapture;
  throw new Error(fullscreenCaptureError);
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
async function captureQuickWithParser({ requestId = '', kind = '' } = {}) {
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
    ocr = await recognizeScreenshotAmount('total', capture.dataUrl.split(',')[1]);
  } catch (_) {
    ocr = { ok: false, reason: '这张图里的总资产没读准。请看截图，把正确的数字填进去。', region: 'failed' };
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
  let ocr;
  try {
    ocr = await recognizeScreenshotAmount('cash', capture.dataUrl.split(',')[1]);
  } catch (_) {
    ocr = { ok: false, reason: '这张图里的哈夫币余额没读准。请看截图，把正确的数字填进去。', region: 'failed' };
  }
  quickTrace.append({ event: 'ocr-complete', requestId, kind, ocr: cashOcrBrief(ocr) });
  return { ...capture, ocr };
}
ipcMain.handle('qingchang:quick-capture', async (event, requestId) => {
  if (event.sender !== mainWindow?.webContents) throw new Error('无效的截图请求');
  return captureQuickWithParser({ requestId, kind: 'total' });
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
ipcMain.handle('qingchang:save', async (event, data) => {
  if (!senderOk(event)) throw new Error('请在轻场主窗口保存账本');
  if (loadError) throw new Error(loadError + ' 请打开「设置 → 数据与备份」。');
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
ipcMain.handle('qingchang:archive-unreadable-ledger', event => {
  if (!senderOk(event)) throw new Error('请在轻场主窗口处理账本');
  if (!loadError) throw new Error('当前账本可以正常读取，无需封存。');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('本机暂时无法加密新账本，请稍后重试。');
  return withLedgerLock(databasePath(), file => {
    if (!loadError || !fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) {
      throw new Error('旧账本已变化，请重新打开轻场后再试。');
    }
    let readable = false;
    try { readable = Boolean(decryptLocalDataFile(file)); } catch (_) {}
    if (readable) throw new Error('旧账本现在可以读取，请重新打开轻场。');

    const fresh = prepareRestoredData({ version: 1, accounts: [], orders: [], settings: {}, demo: false });
    ensureStorageShape(fresh);
    const archivedPath = availableBackupPath(path.dirname(file), 'qingchang-local.unreadable-', '.enc.bak', new Date());
    const previous = { localKey, loadedSignature, loadError };
    let archived = false;
    try {
      fs.renameSync(file, archivedPath);
      archived = true;
      localKey = null;
      loadedSignature = null;
      loadError = '';
      saveLocal(fresh, { lockedFile: file });
    } catch (error) {
      ({ localKey, loadedSignature, loadError } = previous);
      appLogger.error('ledger', 'archive-failed', { message: error.message });
      if (archived && !fs.lstatSync(file, { throwIfNoEntry: false })) {
        try { fs.renameSync(archivedPath, file); }
        catch (restoreError) {
          appLogger.error('ledger', 'archive-rollback-failed', { message: restoreError.message });
          throw new Error('新账本未能创建，旧账本仍在封存文件中。请检查磁盘空间后重新打开轻场。');
        }
      }
      throw new Error('未能开始新账本，旧账本已保留。请检查磁盘空间后重试。');
    }
    return { ok: true, data: appData, archivedPath };
  });
});
ipcMain.handle('qingchang:backup', async (event, password) => {
  if (!senderOk(event)) throw new Error('无效的备份请求');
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
  if (!senderOk(event)) throw new Error('无效的恢复请求');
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
    ({ backupPath: databaseBackup = '' } = saveLocal(restored, { force: true, backup: true }));
    saved = true;
    await applyHotkeys(restored.settings?.shortcuts||{},restored.settings?.shortcutScopes||{});
    return { ok: true, data: restored, backup: databaseBackup, attachments: restoredFiles.length, skippedAttachments };
  } catch (error) {
    if (!saved) {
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
ipcMain.handle('qingchang:import-trial-ledger', async event => {
  if (!senderOk(event)) throw new Error('无效的试用版账本导入请求');
  if (!appData) throw new Error('当前正式账本尚未读取，暂时不能导入');
  if (trialLedgerImportInFlight) throw new Error('试用版账本正在导入，请稍候');
  if (performanceCapture?.status(false).running) throw new Error('请先完成或取消性能采样，再导入试用版账本');
  trialLedgerImportInFlight = true;
  try {
    const result = await importTrialLedger({
      targetDir: app.getPath('userData'),
      trialDir: trialDataDirectory(),
      readSource: file => readTrialLedgerInProfile(file),
      prepare: value => {
        const restored = prepareRestoredData(value);
        ensureStorageShape(restored);
        markAttachmentAvailability(restored);
        return restored;
      },
      writeTarget: (data, file) => saveLocal(data, { force: true, lockedFile: file }),
      withTargetLock: withLedgerLock,
      atomicTargetWrite: true
    });
    if (!result.ok) return result;
    try {
      await applyHotkeys(result.data.settings?.shortcuts || {}, result.data.settings?.shortcutScopes || {});
    } catch (error) {
      console.error('试用版账本导入后恢复快捷键失败：', error.message);
    }
    return {
      ...result,
      data: appData,
      status: trialLedgerImportInfo()
    };
  } finally {
    trialLedgerImportInFlight = false;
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
ipcMain.handle('qingchang:pc-checkup-run', async event => {
  if (!senderOk(event)) throw new Error('无效的电脑体检请求');
  const gamePath = await optimization.deltaGamePath().catch(() => '');
  return pcCheckup.run({ gamePath });
});
ipcMain.handle('qingchang:pc-checkup-open-display', async event => {
  if (!senderOk(event)) throw new Error('无效的显示设置请求');
  await shell.openExternal('ms-settings:display');
  return { ok: true };
});
ipcMain.handle('qingchang:game-session-status', async event => {
  if (!senderOk(event)) throw new Error('无效的游戏护航状态请求');
  if (!gameSessionService) throw new Error('游戏护航尚未初始化');
  return gameSessionService.status();
});
ipcMain.handle('qingchang:game-session-configure', async (event, change) => {
  if (!senderOk(event)) throw new Error('无效的游戏护航设置请求');
  if (!gameSessionService) throw new Error('游戏护航尚未初始化');
  return gameSessionService.configure(change && typeof change === 'object' ? change : {});
});
ipcMain.handle('qingchang:game-session-stop', async event => {
  if (!senderOk(event)) throw new Error('无效的游戏护航结束请求');
  if (!gameSessionService) throw new Error('游戏护航尚未初始化');
  return gameSessionService.stop();
});
ipcMain.handle('qingchang:game-session-restore-item', async (event, type) => {
  if (!senderOk(event)) throw new Error('无效的游戏护航恢复请求');
  if (!gameSessionService) throw new Error('游戏护航尚未初始化');
  return gameSessionService.restoreItem(type);
});
ipcMain.handle('qingchang:nvidia-vibrance-status', async event => {
  if (!senderOk(event)) throw new Error('无效的画面色彩状态请求');
  if (!nvidiaVibrance) throw new Error('画面色彩增强尚未初始化');
  if (nvidiaVibrance.status().supported == null) await nvidiaVibrance.inspect(false);
  return nvidiaVibrance.status();
});
ipcMain.handle('qingchang:nvidia-vibrance-preview', async (event, percent, durationMs) => {
  if (!senderOk(event)) throw new Error('无效的画面色彩试看请求');
  if (!nvidiaVibrance) throw new Error('画面色彩增强尚未初始化');
  return nvidiaVibrance.preview(percent, durationMs);
});
ipcMain.handle('qingchang:nvidia-vibrance-restore', async event => {
  if (!senderOk(event)) throw new Error('无效的画面色彩恢复请求');
  if (!nvidiaVibrance) throw new Error('画面色彩增强尚未初始化');
  return nvidiaVibrance.restore({ reason: 'user' });
});
ipcMain.handle('qingchang:rollback-center-status', async event => {
  if (!senderOk(event)) throw new Error('无效的备份与还原请求');
  const [pso, repair] = await Promise.allSettled([
    Promise.resolve().then(() => requireToolkit().status()),
    Promise.resolve().then(() => requireRepair().status())
  ]);
  return {
    psoStatus: pso.status === 'fulfilled'
      ? pso.value
      : { backups: [], error: pso.reason?.message || '着色器缓存备份读取失败' },
    repairStatus: repair.status === 'fulfilled'
      ? repair.value
      : { runs: [], error: repair.reason?.message || '掉帧修复备份读取失败' },
    gameSessionStatus: gameSessionService?.status?.() || null
  };
});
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

ipcMain.handle('qingchang:douyin-telemetry', () => douyinTelemetry.readSnapshot(appDataRoot));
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
  const info = await optimization.getOptimizationInfo();
  if (info?.elevated) return { ok: true, alreadyElevated: true, restarted: false };
  const executable = process.execPath.replace(/'/g, "''");
  await promisify(execFile)('powershell.exe', ['-NoLogo', '-NoProfile', '-Command', `Start-Process -FilePath '${executable}' -Verb RunAs`], { windowsHide: true, timeout: 45000 });
  setTimeout(() => app.quit(), 100);
  return { ok: true, alreadyElevated: false, restarted: true };
});
function requireNvidiaIntegrationController(){
  if(!nvidiaIntegrationController)throw new Error('NVIDIA 驱动设置服务尚未准备好');
  return nvidiaIntegrationController;
}
function normalizeNvidiaOptions(options){
  if(!options||typeof options!=='object')throw new Error('NVIDIA 方案参数无效');
  if(!['performance','clarity'].includes(options.preset))throw new Error('NVIDIA 驱动方案无效');
  if(!Object.hasOwn(nvidiaIntegration.DLSS_MODEL,options.model))throw new Error('DLSS 模型无效');
  if(typeof options.dlaa!=='boolean')throw new Error('DLAA 开关状态无效');
  if(typeof options.executable!=='string'||!path.isAbsolute(options.executable)||path.extname(options.executable).toLowerCase()!=='.exe'||options.executable.length>1500)throw new Error('请先选择《三角洲行动》的游戏程序');
  return {preset:options.preset,model:options.model,dlaa:options.dlaa,executable:options.executable};
}
ipcMain.handle('qingchang:open-nvidia-app', async event => {
  if(!senderOk(event))throw new Error('无效的 NVIDIA App 请求');
  const candidate = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'NVIDIA Corporation', 'NVIDIA App', 'CEF', 'NVIDIA App.exe');
  if (!fs.existsSync(candidate)) throw new Error('这台电脑未找到 NVIDIA App');
  const error = await shell.openPath(candidate);
  if (error) throw new Error(error);
  return { ok: true };
});
ipcMain.handle('qingchang:nvidia-select-game', async event => {
  if(!senderOk(event))throw new Error('无效的游戏程序选择请求');
  const result = await dialog.showOpenDialog(mainWindow, { title: '选择三角洲游戏程序', properties: ['openFile'], filters: [{ name: 'Windows 程序', extensions: ['exe'] }] });
  return result.canceled ? '' : (result.filePaths[0] || '');
});
ipcMain.handle('qingchang:nvidia-preset-status', async (event,savedExecutable='') => {
  if(!senderOk(event))throw new Error('无效的 NVIDIA 游戏探测请求');
  if(typeof savedExecutable!=='string'||savedExecutable.length>1500)throw new Error('上次选择的游戏程序路径无效');
  return requireNvidiaIntegrationController().status(savedExecutable);
});
ipcMain.handle('qingchang:nvidia-apply', async (event,options) => {
  if(!senderOk(event))throw new Error('无效的 NVIDIA 驱动应用请求');
  return requireNvidiaIntegrationController().apply(normalizeNvidiaOptions(options));
});
ipcMain.handle('qingchang:nvidia-recheck', async (event,options) => {
  if(!senderOk(event))throw new Error('无效的 NVIDIA 回读核验请求');
  return requireNvidiaIntegrationController().recheck(normalizeNvidiaOptions(options));
});
ipcMain.handle('qingchang:nvidia-restore', async (event,file) => {
  if(!senderOk(event))throw new Error('无效的 NVIDIA 驱动恢复请求');
  if(typeof file!=='string'||!path.isAbsolute(file)||file.length>1800)throw new Error('NVIDIA 配置备份路径无效');
  return requireNvidiaIntegrationController().restore(file);
});
ipcMain.handle('qingchang:nvidia-prepare', async (event,options) => {
  if(!senderOk(event))throw new Error('无效的 NVIDIA 配置准备请求');
  return requireNvidiaIntegrationController().apply(normalizeNvidiaOptions(options));
});
ipcMain.handle('qingchang:nvidia-open-preset', async event => {
  if(!senderOk(event))throw new Error('无效的 NVIDIA 配置工具请求');
  return requireNvidiaIntegrationController().openInspector();
});
ipcMain.handle('qingchang:nvidia-open-backup', async (event,file) => {
  if(!senderOk(event))throw new Error('无效的 NVIDIA 备份定位请求');
  if(typeof file!=='string'||!path.isAbsolute(file)||file.length>1800)throw new Error('找不到原配置备份');
  const allowedRoots=[
    path.join(app.getPath('userData'),'nvidia-backups'),
    path.join(app.getPath('userData'),'nvidia-profile-inspector'),
    path.join(app.getPath('userData'),'nvidia-presets')
  ].map(root=>path.resolve(root).toLowerCase());
  const resolved=path.resolve(file),lower=resolved.toLowerCase();
  if(!allowedRoots.some(root=>lower.startsWith(root+path.sep))||!fs.existsSync(resolved))throw new Error('找不到原配置备份');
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
  void logStartupSummary();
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
  if(optimizationQuitReady||(!toolkit&&!screenMonitor&&!performanceCapture&&!recordingService&&!highlightCutService&&!gameSessionService)){
    try{douyinLiveCapture?.flushPending();}
    catch(error){
      event.preventDefault();
      explicitQuit=false;
      closeApproved=false;
      optimizationQuitReady=false;
      gameSessionService?.resume().catch(()=>{});
      void showBusinessDialog({
        title:'复盘还没保存，已取消退出',
        message:error.message,
        buttons:[{label:'返回轻场',value:'ok',variant:'primary',autofocus:true}]
      });
    }
    return;
  }
  event.preventDefault();
  if(optimizationQuitPending)return;
  optimizationQuitPending=true;
  shortcutManager.shutdown();
  Promise.all([toolkit?.shutdown(),screenMonitor?.shutdown(),performanceCapture?.shutdown(),recordingService?.shutdown(),highlightCutService?.shutdown(),gameSessionService?.shutdown(),rifeEngineService?.cancelInstall()]).then(results=>{
    const recordingResult=results[3];
    if(recordingResult===null){
      optimizationQuitPending=false;
      explicitQuit=false;
      closeApproved=false;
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
    closeApproved=false;
    console.error('退出时恢复未完成，下次启动重试:',error.message);
    void showBusinessDialog({
      title:'退出前还有事情没处理完',
      message:'轻场已停止退出，当前数据还在。',
      detail:String(error.message||'请处理后重试。'),
      buttons:[{label:'返回轻场',value:'ok',variant:'primary',autofocus:true}]
    });
  }).finally(()=>{
    if(!optimizationQuitReady)gameSessionService?.resume().catch(error=>{
      appLogger.warn('game-session','resume-failed',{message:String(error.message||error)});
    });
  });
});
app.on('will-quit', () => { douyinLiveCapture?.shutdownSync();rifeEngineService?.cancelInstall?.().catch(()=>{});clearTimeout(updaterStartupTimer);appUpdater?.dispose();telemetryService?.dispose();rapidOcr?.cleanup();if(tray){tray.destroy();tray=null;}toolkit?.stop();gameSessionService?.dispose();nvidiaVibrance?.dispose();shortcutManager.shutdown();clearTimeout(copyTimer);if(copiedSecret&&clipboard.readText()===copiedSecret)clipboard.clear(); });
app.on('window-all-closed', () => {
  if (process.platform === 'darwin') return;
  if (workspaceStarted && mainWindow && !mainWindow.isDestroyed()) return;
  app.quit();
});
}
}
