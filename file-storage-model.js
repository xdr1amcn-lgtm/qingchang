const path = require('node:path');

const GIB = 1024 ** 3;
const FOLDER_NAMES = Object.freeze({
  recordings: '对局录像',
  sounds: '试音录音',
  screenshots: '记账截图'
});
const DEFAULT_AUTO_LIMIT_BYTES = 5 * GIB;
const DEFAULT_AUTO_TARGET_BYTES = 4 * GIB;
const RECORDING_DAY_MS = 24 * 60 * 60 * 1000;

function normalizeSettings(value = {}) {
  const source = value && typeof value === 'object' ? value : {};
  return {
    root: typeof source.root === 'string' ? source.root.trim() : '',
    previousRoots: Array.isArray(source.previousRoots)
      ? source.previousRoots.filter(item => typeof item === 'string' && item.trim()).map(item => path.resolve(item.trim())).slice(-10)
      : [],
    autoCleanup: source.autoCleanup === true,
    configuredAt: source.configuredAt || '',
    lastAutoCleanupAt: source.lastAutoCleanupAt || '',
    lastAutoCleanup: source.lastAutoCleanup && typeof source.lastAutoCleanup === 'object'
      ? source.lastAutoCleanup
      : null
  };
}

function defaultRoot({ isPackaged = false, execPath = '', devRoot = '', envRoot = '' } = {}) {
  if (typeof envRoot === 'string' && envRoot.trim()) return path.resolve(envRoot.trim());
  if (isPackaged && execPath) return path.join(path.dirname(path.dirname(path.resolve(execPath))), '轻场文件');
  const projectRoot = path.resolve(devRoot || process.cwd());
  return path.join(path.dirname(projectRoot), '轻场文件');
}

function effectiveRoot(storageSettings, options = {}) {
  const normalized = normalizeSettings(storageSettings);
  return normalized.root ? path.resolve(normalized.root) : defaultRoot(options);
}

function folderPath(root, kind) {
  const name = FOLDER_NAMES[kind];
  if (!name) throw new Error('未知的文件类型');
  return path.join(path.resolve(root), name);
}

function storageFolders(data, options = {}) {
  const settings = data?.settings || {};
  const root = effectiveRoot(settings.storage, options);
  const savedRecordingFolder = typeof settings.recording?.folder === 'string'
    ? settings.recording.folder.trim()
    : '';
  const recordingFolder = normalizeSettings(settings.storage).root
    ? folderPath(root, 'recordings')
    : savedRecordingFolder
      ? path.resolve(savedRecordingFolder)
      : folderPath(root, 'recordings');
  return {
    root,
    recordings: recordingFolder,
    sounds: folderPath(root, 'sounds'),
    screenshots: folderPath(root, 'screenshots'),
    uniformRecordings: path.resolve(recordingFolder) === path.resolve(folderPath(root, 'recordings'))
  };
}

function resolveLimits(env = {}) {
  const limit = Number(env.QINGCHANG_STORAGE_LIMIT_BYTES);
  const target = Number(env.QINGCHANG_STORAGE_TARGET_BYTES);
  const autoLimitBytes = Number.isFinite(limit) && limit > 0 ? limit : DEFAULT_AUTO_LIMIT_BYTES;
  const autoTargetBytes = Number.isFinite(target) && target >= 0 && target < autoLimitBytes
    ? target
    : Math.min(DEFAULT_AUTO_TARGET_BYTES, autoLimitBytes);
  return { autoLimitBytes, autoTargetBytes };
}

function recordingCandidates(recordings = [], mode = '30d', { now = Date.now(), protectedPaths = [] } = {}) {
  if (!['30d', 'all'].includes(mode)) throw new Error('请选择清理范围');
  const cutoff = now - 30 * RECORDING_DAY_MS;
  const protectedSet = new Set(protectedPaths.map(value => path.resolve(value).toLowerCase()));
  return recordings.map(record => {
    const filePath = typeof record?.path === 'string' ? path.resolve(record.path) : '';
    const createdAt = Date.parse(record?.createdAt || '');
    return {
      ...record,
      path: filePath,
      createdAtMs: Number.isFinite(createdAt) ? createdAt : 0
    };
  }).filter(record => record.path).filter(record => {
    if (protectedSet.has(record.path.toLowerCase())) return false;
    return mode === 'all' || (record.createdAtMs > 0 && record.createdAtMs < cutoff);
  });
}

function cleanupLimitBlockers(usage = {}) {
  const blockers = [];
  if (usage.pendingScreenshotBytes > 0) {
    blockers.push({ key: 'pending-screenshots', label: '待核对的截图还占着空间，确认记账后可以清理', bytes: usage.pendingScreenshotBytes });
  }
  if (usage.recordingBytes > 0) {
    blockers.push({ key: 'recordings', label: '对局录像只在你手动清理时处理', bytes: usage.recordingBytes });
  }
  if (usage.tempBytes > 0) {
    blockers.push({ key: 'temp', label: '录屏临时文件还占用空间，正常结束录制后会自动删除', bytes: usage.tempBytes });
  }
  if (usage.otherManagedBytes > 0) {
    blockers.push({ key: 'other', label: '已确认截图或试音暂时清理不了，请检查文件是否被占用', bytes: usage.otherManagedBytes });
  }
  return blockers;
}

module.exports = {
  GIB,
  FOLDER_NAMES,
  DEFAULT_AUTO_LIMIT_BYTES,
  DEFAULT_AUTO_TARGET_BYTES,
  normalizeSettings,
  defaultRoot,
  effectiveRoot,
  folderPath,
  storageFolders,
  resolveLimits,
  recordingCandidates,
  cleanupLimitBlockers
};
