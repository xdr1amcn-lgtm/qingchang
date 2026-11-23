const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const M = require('./file-storage-model');
const L = require('./quick-ledger');
const R = require('./recording-model');
const A = require('./attachment-crypto');

const IMAGE_KINDS = new Set(['startAsset', 'startCash', 'endAsset', 'endCash']);

function clone(value) {
  return typeof structuredClone === 'function'
    ? structuredClone(value)
    : JSON.parse(JSON.stringify(value));
}

function number(value) {
  const result = Number(value);
  return Number.isFinite(result) && result >= 0 ? result : 0;
}

function fileSize(file) {
  try {
    const stat = fs.statSync(file);
    return stat.isFile() ? stat.size : 0;
  } catch {
    return 0;
  }
}

function exists(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function uniqueFile(directory, baseName, extension) {
  const safeBase = String(baseName || '文件')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/[. ]+$/g, '')
    .slice(0, 100) || '文件';
  let candidate = path.join(directory, `${safeBase}${extension}`);
  let index = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(directory, `${safeBase}-${index}${extension}`);
    index += 1;
  }
  return candidate;
}

function uniqueTemporaryFile(directory, baseName, extension) {
  return path.join(directory, `${baseName}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}${extension}`);
}

function dataUrlPayload(value) {
  if (typeof value !== 'string') return null;
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i.exec(value);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const extension = mime === 'image/png' ? '.png' : mime === 'image/webp' ? '.webp' : '.jpg';
  return { mime, extension, buffer: Buffer.from(match[2], 'base64') };
}

function safeRelative(root, file) {
  try {
    return path.relative(path.resolve(root), path.resolve(file)).replace(/\\/g, '/');
  } catch {
    return '';
  }
}

function attachmentProtocolUrl(file) {
  const encoded = Buffer.from(path.resolve(file), 'utf8').toString('base64url');
  return `qingchang-shot://attachment/${encoded}`;
}

function attachmentFor(file, root, {
  id = '',
  at = '',
  mime = '',
  width = 0,
  height = 0,
  encrypted = false,
  encryptedFormat = ''
} = {}) {
  const resolved = path.resolve(file);
  return {
    id: id || crypto.randomUUID(),
    path: resolved,
    url: encrypted ? attachmentProtocolUrl(resolved) : pathToFileURL(resolved).href,
    relative: safeRelative(root, file),
    bytes: fileSize(file),
    mime,
    width: number(width),
    height: number(height),
    at: at || new Date().toISOString(),
    missing: !exists(file),
    encrypted: encrypted === true,
    encryptedFormat: encrypted ? String(encryptedFormat || 'qingchang-image-v1') : ''
  };
}

function normalizeSoundTests(data) {
  if (!Array.isArray(data.soundTests)) data.soundTests = [];
  data.soundTests = data.soundTests.map(item => {
    if (!item || typeof item !== 'object' || typeof item.path !== 'string' || !item.path.trim()) return null;
    return {
      id: String(item.id || crypto.randomUUID()),
      path: path.resolve(item.path),
      bytes: number(item.bytes),
      at: item.at || new Date().toISOString(),
      deviceId: String(item.deviceId || '').slice(0, 200),
      durationMs: number(item.durationMs)
    };
  }).filter(Boolean);
  return data.soundTests;
}

function ensureStorageShape(data) {
  if (!data || typeof data !== 'object') return data;
  data.settings ||= {};
  data.settings.storage = M.normalizeSettings(data.settings.storage);
  if (!Array.isArray(data.recordings)) data.recordings = [];
  normalizeSoundTests(data);
  return data;
}

function markAttachmentAvailability(data) {
  for (const entry of data?.quickEntries || []) {
    for (const segment of entry.segments || []) {
      for (const kind of L.SHOT_KINDS) {
        const def = L.SHOT_DEFS[kind];
        for (const field of [def.file, def.thumbFile, def.detailFile]) {
          const attachment = segment?.[field];
          if (!attachment || typeof attachment.path !== 'string') continue;
          attachment.missing = !exists(attachment.path);
          attachment.bytes = attachment.missing ? number(attachment.bytes) : fileSize(attachment.path);
          if (!attachment.missing && attachment.encrypted !== true && A.isEncryptedFile(attachment.path)) {
            attachment.encrypted = true;
            attachment.encryptedFormat = 'qingchang-image-v1';
          }
          attachment.url = attachment.encrypted === true
            ? attachmentProtocolUrl(attachment.path)
            : (attachment.url || pathToFileURL(attachment.path).href);
        }
      }
    }
  }
  for (const item of data?.soundTests || []) {
    if (!item || typeof item.path !== 'string') continue;
    item.missing = !exists(item.path);
    item.bytes = item.missing ? number(item.bytes) : fileSize(item.path);
  }
  return data;
}

function attachmentAvailability(data) {
  const result = new Map();
  const add = (kind, attachment) => {
    if (!attachment || typeof attachment.path !== 'string' || !attachment.path.trim()) return;
    const resolved = path.resolve(attachment.path);
    result.set(`${kind}:${resolved.toLowerCase()}`, {
      kind,
      path: resolved,
      missing: !exists(resolved)
    });
  };
  for (const entry of data?.quickEntries || []) {
    for (const segment of entry.segments || []) {
      for (const kind of L.SHOT_KINDS) {
        const def = L.SHOT_DEFS[kind];
        add('screenshot', segment?.[def.file]);
        add('screenshot', segment?.[def.thumbFile]);
        add('screenshot', segment?.[def.detailFile]);
      }
    }
  }
  for (const item of data?.soundTests || []) add('sound', item);
  return [...result.values()];
}

function directoryState(directory) {
  if (!directory) return 'missing';
  try {
    const stat = fs.statSync(directory);
    if (!stat.isDirectory()) return 'unavailable';
    fs.accessSync(directory, fs.constants.W_OK);
    return 'writable';
  } catch (error) {
    if (error?.code === 'ENOENT') return 'missing';
    return 'unavailable';
  }
}

function recycleFailureText(error) {
  const text = [error?.stderr, error?.stdout, error?.message].map(value => String(value || '')).join('\n');
  if (/拒绝访问|权限不足|没有权限|access is denied|permission/i.test(text)) {
    return 'Windows 拒绝访问这个文件，请检查文件权限后再试';
  }
  if (/找不到|不存在|cannot find|not found/i.test(text)) {
    return '文件已经不在原位置，记录已保留';
  }
  if (/占用|正在使用|being used|sharing violation|locked/i.test(text)) {
    return '文件正在被其他程序占用，关闭占用它的程序后再试';
  }
  return 'Windows 回收站暂时不可用，文件没有移动，记录已保留';
}

function folderOptions(app, env = process.env) {
  return {
    isPackaged: app?.isPackaged === true,
    execPath: process.execPath,
    devRoot: __dirname,
    envRoot: env.QINGCHANG_STORAGE_ROOT || ''
  };
}

function createFileStorageService(options = {}) {
  const {
    app,
    shell,
    dialog,
    getMainWindow = () => null,
    getData = () => null,
    saveData = () => {},
    getRecordings = () => [],
    persistRecordings = () => {},
    recyclePath = null,
    isRecordingActive = () => false,
    getProtectedRecordingPaths = () => [],
    getAttachmentKey = () => null,
    fileOps = fs,
    env = process.env,
    recoveryDir = ''
  } = options;
  const cleanupRecoveryDir = path.resolve(
    recoveryDir || path.join(app?.getPath?.('userData') || process.cwd(), 'storage-recovery')
  );
  let lastCleanupRecovery = { at: '', journals: 0, restored: 0, finished: 0, waiting: 0, errors: [] };

  function cleanupJournalFiles() {
    try {
      return fileOps.readdirSync(cleanupRecoveryDir)
        .filter(name => /^cleanup-[0-9a-f-]+\.json$/i.test(name))
        .map(name => path.join(cleanupRecoveryDir, name));
    } catch (error) {
      if (error?.code === 'ENOENT') return [];
      throw error;
    }
  }

  function atomicJsonWrite(target, value) {
    fileOps.mkdirSync(path.dirname(target), { recursive: true });
    const temporary = `${target}.tmp-${process.pid}-${crypto.randomUUID().slice(0, 8)}`;
    try {
      fileOps.writeFileSync(temporary, JSON.stringify(value, null, 2), 'utf8');
      fileOps.renameSync(temporary, target);
    } catch (error) {
      try {
        fileOps.rmSync(temporary, { force: true });
      } catch {}
      throw error;
    }
  }

  function writeCleanupJournal(entries) {
    const journalPath = path.join(
      cleanupRecoveryDir,
      `cleanup-${Date.now()}-${crypto.randomUUID()}.json`
    );
    atomicJsonWrite(journalPath, {
      version: 1,
      kind: 'managed-file-cleanup',
      at: new Date().toISOString(),
      entries: entries.map(item => ({
        kind: item.kind === 'sound' ? 'sound' : 'screenshot',
        original: item.original,
        temporary: item.temporary
      }))
    });
    return journalPath;
  }

  function removeCleanupJournal(journalPath) {
    if (!journalPath) return true;
    try {
      fileOps.rmSync(journalPath, { force: true });
      return true;
    } catch {
      return false;
    }
  }

  function attachmentKey() {
    const value = getAttachmentKey?.();
    return A.keyBuffer(value);
  }

  function encryptedAttachment(file) {
    try {
      return A.isEncryptedFile(file, fileOps);
    } catch {
      return false;
    }
  }

  function data() {
    const current = getData?.();
    if (!current) throw new Error('本地数据尚未打开，请进入工作台后重试');
    return ensureStorageShape(current);
  }

  function rootOptions() {
    return folderOptions(app, env);
  }

  function folders(forData = data()) {
    return M.storageFolders(forData, rootOptions());
  }

  function storageSettings(forData = data()) {
    ensureStorageShape(forData);
    return M.normalizeSettings(forData.settings.storage);
  }

  function writableDirectory(directory) {
    fs.mkdirSync(directory, { recursive: true });
    const probe = path.join(directory, `.qingchang-write-${process.pid}-${crypto.randomUUID()}.tmp`);
    fs.writeFileSync(probe, 'ok', 'utf8');
    fs.rmSync(probe, { force: true });
  }

  function ensureFolder(kind) {
    const target = folders()[kind];
    if (!target) throw new Error('未知的文件类型');
    try {
      writableDirectory(target);
      return target;
    } catch (error) {
      const suffix = error?.code === 'ENOSPC' ? '磁盘空间不够。' : '';
      throw new Error(`这个位置存不了文件，请选一个文件夹。${suffix}`);
    }
  }

  function ensureRoot(targetRoot) {
    const resolved = path.resolve(targetRoot);
    try {
      writableDirectory(resolved);
      for (const kind of ['recordings', 'sounds', 'screenshots']) {
        writableDirectory(M.folderPath(resolved, kind));
      }
      return resolved;
    } catch (error) {
      const suffix = error?.code === 'ENOSPC' ? '磁盘空间不够。' : '';
      throw new Error(`这个位置存不了文件，请选一个文件夹。${suffix}`);
    }
  }

  function addLocation(map, directory, record = {}) {
    if (!directory) return;
    const resolved = path.resolve(directory);
    const key = resolved.toLowerCase();
    const existing = map.get(key) || {
      path: resolved,
      exists: fs.existsSync(resolved),
      count: 0,
      bytes: 0,
      missing: 0
    };
    existing.count += number(record.count);
    existing.bytes += number(record.bytes);
    existing.missing += number(record.missing);
    existing.exists ||= fs.existsSync(resolved);
    map.set(key, existing);
  }

  function locationsOf(map, current) {
    if (current) addLocation(map, current);
    return [...map.values()]
      .sort((a, b) => Number(b.path.toLowerCase() === path.resolve(current).toLowerCase())
        - Number(a.path.toLowerCase() === path.resolve(current).toLowerCase())
        || a.path.localeCompare(b.path, 'zh-CN'))
      .map(item => ({
        ...item,
        current: path.resolve(item.path).toLowerCase() === path.resolve(current).toLowerCase()
      }));
  }

  function recordingUsage(forData, paths) {
    const records = R.normalizeRecordingList(forData.recordings || getRecordings?.() || []);
    const locations = new Map();
    let bytes = 0;
    let missing = 0;
    for (const record of records) {
      const filePath = record.path || '';
      const size = exists(filePath) ? fileSize(filePath) : number(record.fileSize);
      const absent = !filePath || !exists(filePath);
      bytes += size;
      if (absent) missing += 1;
      addLocation(locations, filePath ? path.dirname(filePath) : paths.recordings, {
        count: 1,
        bytes: size,
        missing: absent ? 1 : 0
      });
    }
    return {
      key: 'recordings',
      label: '对局录像',
      count: records.length,
      bytes,
      missing,
      folder: paths.recordings,
      uniform: paths.uniformRecordings,
      locations: locationsOf(locations, paths.recordings)
    };
  }

  function soundUsage(forData, paths) {
    const sounds = normalizeSoundTests(forData);
    const locations = new Map();
    let bytes = 0;
    let missing = 0;
    for (const item of sounds) {
      const absent = !exists(item.path);
      const size = absent ? number(item.bytes) : fileSize(item.path);
      bytes += size;
      if (absent) missing += 1;
      addLocation(locations, path.dirname(item.path), {
        count: 1,
        bytes: size,
        missing: absent ? 1 : 0
      });
    }
    return {
      key: 'sounds',
      label: '试音录音',
      count: sounds.length,
      bytes,
      missing,
      folder: paths.sounds,
      uniform: true,
      locations: locationsOf(locations, paths.sounds)
    };
  }

  function screenshotUsage(forData, paths) {
    const locations = new Map();
    let count = 0;
    let bytes = 0;
    let missing = 0;
    let confirmedCount = 0;
    let confirmedBytes = 0;
    let pendingCount = 0;
    let pendingBytes = 0;
    for (const entry of forData.quickEntries || []) {
      const confirmed = entry.status === 'confirmed';
      for (const segment of entry.segments || []) {
        for (const kind of L.SHOT_KINDS) {
          if (!L.shotHasImage(segment, kind)) continue;
          const def = L.SHOT_DEFS[kind];
          const files = L.screenshotFileRefs(segment, kind);
          const seen = new Set();
          let shotBytes = 0;
          let shotMissing = false;
          for (const file of files) {
            const key = file.path.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            const absent = !exists(file.path);
            const size = absent ? number(file.bytes) : fileSize(file.path);
            shotBytes += size;
            shotMissing ||= absent;
            addLocation(locations, path.dirname(file.path), {
              count: 1,
              bytes: size,
              missing: absent ? 1 : 0
            });
          }
          shotBytes += dataUrlBytes(segment?.[def.image]);
          shotBytes += dataUrlBytes(segment?.[def.thumb]);
          shotBytes += dataUrlBytes(segment?.[def.detail]);
          count += 1;
          bytes += shotBytes;
          if (shotMissing) missing += 1;
          if (confirmed) {
            confirmedCount += 1;
            confirmedBytes += shotBytes;
          } else {
            pendingCount += 1;
            pendingBytes += shotBytes;
          }
        }
      }
    }
    return {
      key: 'screenshots',
      label: '记账截图',
      count,
      bytes,
      missing,
      confirmedCount,
      confirmedBytes,
      pendingCount,
      pendingBytes,
      folder: paths.screenshots,
      uniform: true,
      locations: locationsOf(locations, paths.screenshots)
    };
  }

  function dataUrlBytes(value) {
    if (typeof value !== 'string' || !value.startsWith('data:image/')) return 0;
    const comma = value.indexOf(',');
    if (comma < 0) return 0;
    const payload = value.slice(comma + 1);
    const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0;
    return Math.max(0, Math.floor(payload.length * 3 / 4) - padding);
  }

  function temporaryUsage(recordingInfo = null, extraRecordingDirs = []) {
    const roots = [app?.getPath?.('temp') || process.env.TEMP || ''];
    const current = folders();
    if (current.recordings && !roots.some(item => path.resolve(item).toLowerCase() === path.resolve(current.recordings).toLowerCase())) {
      roots.push(current.recordings);
    }
    for (const directory of [...(recordingInfo?.locations || []).map(item => item?.path), ...extraRecordingDirs].filter(Boolean)) {
      if (directory && !roots.some(item => path.resolve(item).toLowerCase() === path.resolve(directory).toLowerCase())) {
        roots.push(directory);
      }
    }
    let bytes = 0;
    const dirs = [];
    for (const root of roots.filter(Boolean)) {
      let names = [];
      try {
        names = fs.readdirSync(root, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of names) {
        if (!entry.isDirectory() || !entry.name.startsWith('qingchang-recording-')) continue;
        const directory = path.join(root, entry.name);
        const size = directoryBytes(directory);
        bytes += size;
        dirs.push({ path: directory, bytes: size });
      }
    }
    const localTemps = new Map();
    for (const directory of [current.recordings, ...(recordingInfo?.locations || []).map(item => item?.path), ...extraRecordingDirs].filter(Boolean)) {
      const localTemp = path.join(path.resolve(directory), '.轻场临时');
      localTemps.set(localTemp.toLowerCase(), localTemp);
    }
    for (const localTemp of localTemps.values()) {
      try {
        if (fs.existsSync(localTemp)) bytes += directoryBytes(localTemp);
      } catch {}
    }
    return { bytes, dirs };
  }

  function directoryBytes(directory) {
    let total = 0;
    let items = [];
    try {
      items = fs.readdirSync(directory, { withFileTypes: true });
    } catch {
      return 0;
    }
    for (const item of items) {
      const target = path.join(directory, item.name);
      if (item.isDirectory()) total += directoryBytes(target);
      else total += fileSize(target);
    }
    return total;
  }

  function status() {
    const current = data();
    markAttachmentAvailability(current);
    const paths = folders(current);
    const recordings = recordingUsage(current, paths);
    const sounds = soundUsage(current, paths);
    const screenshots = screenshotUsage(current, paths);
    const settings = storageSettings(current);
    const limits = M.resolveLimits(env);
    const legacyRecordingDirs = [
      current.settings?.recording?.folder,
      ...(settings.previousRoots || []).map(root => M.folderPath(root, 'recordings'))
    ].filter(Boolean);
    const temp = temporaryUsage(recordings, legacyRecordingDirs);
    const autoUsage = screenshots.bytes + sounds.bytes;
    const eligibleBytes = screenshots.confirmedBytes + sounds.bytes;
    const blockers = M.cleanupLimitBlockers({
      pendingScreenshotBytes: screenshots.pendingBytes,
      recordingBytes: recordings.bytes,
      tempBytes: temp.bytes,
      otherManagedBytes: 0
    });
    const rootExists = fs.existsSync(paths.root);
    return {
      root: paths.root,
      folders: paths,
      configured: Boolean(settings.root),
      legacyRecordingFolder: Boolean(!settings.root && current.settings?.recording?.folder),
      rootExists,
      rootState: settings.root && !rootExists ? 'unavailable' : directoryState(paths.root),
      totalBytes: recordings.bytes + sounds.bytes + screenshots.bytes + temp.bytes,
      attachmentAvailability: attachmentAvailability(current),
      recordings,
      sounds,
      screenshots,
      autoCleanup: {
        enabled: settings.autoCleanup,
        limitBytes: limits.autoLimitBytes,
        targetBytes: limits.autoTargetBytes,
        usageBytes: autoUsage,
        eligibleBytes,
        overLimit: autoUsage > limits.autoLimitBytes,
        blockers,
        lastAt: settings.lastAutoCleanupAt,
        last: settings.lastAutoCleanup
      },
      temp
    };
  }

  function saveScreenshotEnvelope(stored, kind) {
    if (!IMAGE_KINDS.has(kind)) throw new Error('未知截图类型');
    if (!stored || typeof stored !== 'object') throw new Error('截图处理结果无效');
    const full = dataUrlPayload(stored.storageDataUrl);
    const thumb = dataUrlPayload(stored.thumbDataUrl);
    const detail = dataUrlPayload(stored.detailDataUrl);
    if (!full) throw new Error('截图压缩结果无效，未保存图片');
    const directory = ensureFolder('screenshots');
    const root = folders().root;
    const at = new Date().toISOString();
    const base = `截图-${at.slice(0, 19).replace(/[-:T]/g, '')}-${kind}`;
    const key = attachmentKey();
    const fullFile = uniqueTemporaryFile(directory, `${base}-原图`, '.qcimg');
    const thumbFile = uniqueTemporaryFile(directory, `${base}-缩略图`, '.qcimg');
    const detailFile = detail ? uniqueTemporaryFile(directory, `${base}-局部`, '.qcimg') : '';
    const written = [];
    try {
      fs.writeFileSync(fullFile, A.encryptBuffer(full.buffer, key));
      written.push(fullFile);
      if (thumb) {
        fs.writeFileSync(thumbFile, A.encryptBuffer(thumb.buffer, key));
        written.push(thumbFile);
      }
      if (detail) {
        fs.writeFileSync(detailFile, A.encryptBuffer(detail.buffer, key));
        written.push(detailFile);
      }
      return {
        ...stored,
        files: {
          image: attachmentFor(fullFile, root, {
            at,
            mime: full.mime,
            width: stored.width,
            height: stored.height,
            encrypted: true,
            encryptedFormat: 'qingchang-image-v1'
          }),
          thumb: thumb ? attachmentFor(thumbFile, root, {
            at,
            mime: thumb.mime,
            width: Math.min(stored.width || 0, 360),
            height: stored.height && stored.width ? Math.round(stored.height * Math.min(stored.width, 360) / stored.width) : 0,
            encrypted: true,
            encryptedFormat: 'qingchang-image-v1'
          }) : null,
          detail: detail ? attachmentFor(detailFile, root, {
            at,
            mime: detail.mime,
            width: stored.detailWidth,
            height: stored.detailHeight,
            encrypted: true,
            encryptedFormat: 'qingchang-image-v1'
          }) : null
        }
      };
    } catch (error) {
      for (const file of written) {
        try {
          fs.rmSync(file, { force: true });
        } catch {}
      }
      if (error?.code === 'ENOSPC') throw new Error('磁盘空间不够，截图没有保存。请清理磁盘或更换保存位置。');
      throw new Error(`截图没有保存：${error.message || '无法写入保存位置'}`);
    }
  }

  function changeRoot(targetRoot) {
    if (isRecordingActive()) throw new Error('正在录制或保存，结束后再更换保存位置');
    if (typeof targetRoot !== 'string' || !targetRoot.trim()) throw new Error('请选择保存文件夹');
    const resolved = ensureRoot(targetRoot.trim());
    const next = clone(data());
    ensureStorageShape(next);
    const previous = M.storageFolders(next, rootOptions()).root;
    next.settings.storage.root = resolved;
    next.settings.storage.configuredAt = new Date().toISOString();
    next.settings.storage.previousRoots = [...new Set([
      ...(next.settings.storage.previousRoots || []),
      previous
    ].map(item => path.resolve(item)).filter(item => item.toLowerCase() !== resolved.toLowerCase()))].slice(-10);
    saveData(next);
    return {
      ok: true,
      previousRoot: previous,
      root: resolved,
      message: '以后保存的文件会放到新位置，旧文件还在原处',
      status: status()
    };
  }

  async function chooseRoot() {
    const current = folders();
    const result = await dialog.showOpenDialog(getMainWindow(), {
      title: '选择轻场文件保存位置',
      defaultPath: current.root,
      properties: ['openDirectory', 'createDirectory']
    });
    if (result.canceled || !result.filePaths[0]) return { canceled: true, status: status() };
    return {
      canceled: false,
      root: path.resolve(result.filePaths[0]),
      previousRoot: current.root,
      status: status()
    };
  }

  async function openFolder(kind, locationPath = '') {
    const current = status();
    let target = '';
    if (locationPath) {
      const allowed = ['recordings', 'sounds', 'screenshots']
        .flatMap(key => current[key]?.locations || [])
        .some(item => path.resolve(item.path).toLowerCase() === path.resolve(locationPath).toLowerCase());
      if (!allowed) throw new Error('这个位置不在轻场管理的文件列表中');
      target = path.resolve(locationPath);
    } else {
      if (kind === 'root') target = current.root;
      else {
        if (!['recordings', 'sounds', 'screenshots'].includes(kind)) throw new Error('未知的文件类型');
        target = current.folders[kind];
      }
      try {
        writableDirectory(target);
      } catch (error) {
        throw new Error(`这个位置存不了文件，请选一个文件夹。${error?.code === 'ENOSPC' ? '磁盘空间不够。' : ''}`);
      }
    }
    const error = await shell.openPath(target);
    if (error) throw new Error(`打不开这个文件夹：${error}`);
    return { ok: true, path: target };
  }

  function recordingCleanupCandidates(mode) {
    const current = data();
    const protectedPaths = getProtectedRecordingPaths?.() || [];
    return M.recordingCandidates(
      R.normalizeRecordingList(current.recordings || []),
      mode,
      { now: Date.now(), protectedPaths }
    ).map(record => ({
      ...record,
      exists: exists(record.path),
      bytes: exists(record.path) ? fileSize(record.path) : number(record.fileSize)
    }));
  }

  function previewRecordingCleanup(mode) {
    const records = recordingCleanupCandidates(mode);
    return {
      mode,
      count: records.length,
      existingCount: records.filter(item => item.exists).length,
      missingCount: records.filter(item => !item.exists).length,
      bytes: records.reduce((total, item) => total + (item.exists ? item.bytes : 0), 0),
      records: records.map(item => ({
        id: item.id,
        fileName: item.fileName,
        createdAt: item.createdAt,
        path: item.path,
        exists: item.exists,
        bytes: item.bytes
      }))
    };
  }

  async function clearRecordings(mode) {
    const preview = previewRecordingCleanup(mode);
    if (!preview.count) return { ok: true, removed: 0, skipped: 0, bytes: 0, preview };
    const next = clone(data());
    const records = R.normalizeRecordingList(next.recordings || []);
    const selectedIds = new Set(preview.records.map(item => item.id));
    const recycledIds = new Set();
    let removed = 0;
    let skipped = 0;
    let freed = 0;
    const reasons = [];
    for (const record of preview.records) {
      if (!record.exists) {
        skipped += 1;
        reasons.push(`${record.fileName || '录像'}：文件当前找不到，记录保留`);
        continue;
      }
      try {
        try {
          await shell.trashItem(record.path);
        } catch (shellError) {
          if (!recyclePath) throw shellError;
          await recyclePath(record.path);
        }
        recycledIds.add(record.id);
        removed += 1;
        freed += record.bytes;
      } catch (error) {
        skipped += 1;
        reasons.push(`${record.fileName || '录像'}：${recycleFailureText(error)}`);
      }
    }
    if (removed) {
      next.recordings = records.filter(item => !(selectedIds.has(item.id) && recycledIds.has(item.id)));
      saveData(next);
    }
    return {
      ok: true,
      mode,
      removed,
      skipped,
      bytes: freed,
      reasons: [...new Set(reasons)].slice(0, 4),
      preview,
      status: status()
    };
  }

  async function clearSounds() {
    const next = clone(data());
    const sounds = normalizeSoundTests(next);
    let removed = 0;
    let skipped = 0;
    let freed = 0;
    const reasons = [];
    const keep = [];
    for (const item of sounds) {
      if (!exists(item.path)) {
        skipped += 1;
        reasons.push(`${path.basename(item.path)}：文件当前找不到，记录保留`);
        keep.push(item);
        continue;
      }
      try {
        const size = fileSize(item.path);
        fs.unlinkSync(item.path);
        removed += 1;
        freed += size;
      } catch (error) {
        skipped += 1;
        reasons.push(`${path.basename(item.path)}：文件正在使用或无法删除，记录保留`);
        keep.push(item);
      }
    }
    if (removed) {
      next.soundTests = keep;
      saveData(next);
    }
    return {
      ok: true,
      removed,
      skipped,
      bytes: freed,
      reasons: [...new Set(reasons)].slice(0, 4),
      status: status()
    };
  }

  function previewScreenshotCleanup() {
    const current = data();
    markAttachmentAvailability(current);
    const stats = L.screenshotStorageStats(current);
    return {
      count: stats.confirmedImages,
      bytes: stats.confirmedBytes,
      missingCount: L.confirmedScreenshotAttachments(current).filter(item =>
        item.files.some(file => !exists(file.path))
      ).length,
      pendingCount: stats.pendingImages,
      pendingBytes: stats.pendingBytes,
      entries: stats.confirmedEntries
    };
  }

  function screenshotReferenceMap(forData) {
    const references = new Map();
    for (const entry of forData?.quickEntries || []) {
      for (const segment of entry.segments || []) {
        for (const kind of L.SHOT_KINDS) {
          for (const file of L.screenshotFileRefs(segment, kind)) {
            const key = path.resolve(file.path).toLowerCase();
            const list = references.get(key) || [];
            if (!list.some(item => item.entryId === entry.id && item.segmentId === segment.id && item.kind === kind)) {
              list.push({ entryId: entry.id, segmentId: segment.id, kind, status: entry.status });
            }
            references.set(key, list);
          }
        }
      }
    }
    return references;
  }

  function pendingScreenshotPaths(forData) {
    const result = new Set();
    for (const [file, references] of screenshotReferenceMap(forData)) {
      if (references.some(item => item.status !== 'confirmed')) result.add(file);
    }
    return result;
  }

  function screenshotShot(shot) {
    return {
      ...shot,
      keys: [...new Set(shot.files.map(file => path.resolve(file.path).toLowerCase()))]
    };
  }

  function missingScreenshotFile(shot) {
    return shot.files.find(file => !exists(file.path));
  }

  function stageScreenshotFiles(files, options = {}) {
    const planned = [];
    for (const file of files) {
      const original = path.resolve(file.path);
      if (!exists(original)) {
        const error = new Error(`${path.basename(original)}：文件当前找不到，这张截图保留`);
        error.filePath = original;
        error.userMessage = error.message;
        throw error;
      }
      planned.push({
        kind: file.managedKind === 'sound' ? 'sound' : 'screenshot',
        original,
        temporary: path.join(
          path.dirname(original),
          `.qingchang-cleanup-${crypto.randomUUID().slice(0, 12)}.tmp`
        ),
        bytes: fileSize(original)
      });
    }
    const journalPath = options.journal === false ? '' : writeCleanupJournal(planned);
    const staged = [];
    try {
      for (const item of planned) {
        try {
          fileOps.renameSync(item.original, item.temporary);
        } catch (error) {
          error.filePath = item.original;
          error.userMessage = `${path.basename(item.original)}：正在使用或无法移动，这张截图保留`;
          throw error;
        }
        staged.push({ ...item, bytes: fileSize(item.temporary) });
      }
      return { items: staged, journalPath };
    } catch (error) {
      let rollbackFailed = false;
      for (const item of staged.reverse()) {
        try {
          fileOps.renameSync(item.temporary, item.original);
        } catch {
          rollbackFailed = true;
        }
      }
      if (!rollbackFailed) removeCleanupJournal(journalPath);
      throw error;
    }
  }

  function rollbackScreenshotFiles(staged) {
    let failed = false;
    for (const item of [...staged].reverse()) {
      try {
        if (fileOps.existsSync(item.temporary)) {
          fileOps.renameSync(item.temporary, item.original);
        } else if (!fileOps.existsSync(item.original)) {
          failed = true;
        }
      } catch {
        failed = true;
      }
    }
    return !failed;
  }

  function finishScreenshotFiles(staged) {
    let failed = 0;
    for (const item of staged) {
      try {
        fileOps.rmSync(item.temporary, { force: true });
      } catch {
        failed += 1;
      }
    }
    return failed;
  }

  function managedReferenceSet(kind, forData) {
    if (kind === 'sound') {
      return new Set(normalizeSoundTests(forData).map(item => path.resolve(item.path).toLowerCase()));
    }
    return new Set(screenshotReferenceMap(forData).keys());
  }

  function recoverInterruptedCleanup() {
    const result = {
      at: new Date().toISOString(),
      journals: 0,
      restored: 0,
      finished: 0,
      waiting: 0,
      errors: []
    };
    let currentData = null;
    try {
      currentData = getData?.();
    } catch (error) {
      result.errors.push(`账本当前不可读：${error.message}`);
    }
    let journals = [];
    try {
      journals = cleanupJournalFiles();
    } catch (error) {
      result.errors.push(`无法读取清理恢复目录：${error.message}`);
      lastCleanupRecovery = result;
      return result;
    }
    result.journals = journals.length;
    if (!currentData) {
      result.waiting += journals.reduce((total, journalPath) => {
        try {
          const journal = JSON.parse(fileOps.readFileSync(journalPath, 'utf8'));
          return total + (Array.isArray(journal.entries) ? journal.entries.length : 0);
        } catch {
          return total + 1;
        }
      }, 0);
      if (journals.length) result.errors.push('账本尚未打开，清理恢复暂时等待');
      lastCleanupRecovery = result;
      return result;
    }
    for (const journalPath of journals) {
      let journal;
      try {
        journal = JSON.parse(fileOps.readFileSync(journalPath, 'utf8'));
        if (journal?.version !== 1 || journal?.kind !== 'managed-file-cleanup' || !Array.isArray(journal.entries)) {
          throw new Error('恢复记录版本不支持');
        }
      } catch (error) {
        result.errors.push(`${path.basename(journalPath)}：${error.message}`);
        continue;
      }
      let unresolved = false;
      for (const entry of journal.entries) {
        const kind = entry?.kind === 'sound' ? 'sound' : 'screenshot';
        const originalText = String(entry?.original || '').trim();
        const temporaryText = String(entry?.temporary || '').trim();
        if (!originalText || !temporaryText) {
          result.errors.push(`${path.basename(journalPath)}：恢复记录缺少文件路径`);
          unresolved = true;
          continue;
        }
        const original = path.resolve(originalText);
        const temporary = path.resolve(temporaryText);
        try {
          const originalExists = fileOps.existsSync(original);
          const temporaryExists = fileOps.existsSync(temporary);
          const referenced = managedReferenceSet(kind, currentData).has(original.toLowerCase());
          if (referenced) {
            if (!originalExists && temporaryExists) {
              fileOps.renameSync(temporary, original);
              result.restored += 1;
            } else if (originalExists) {
              if (temporaryExists) fileOps.rmSync(temporary, { force: true });
            } else {
              result.waiting += 1;
              unresolved = true;
            }
          } else {
            if (temporaryExists) {
              fileOps.rmSync(temporary, { force: true });
              result.finished += 1;
            } else if (!originalExists) {
              result.finished += 1;
            }
          }
        } catch (error) {
          result.errors.push(`${path.basename(original || temporary)}：${error.message}`);
          unresolved = true;
        }
      }
      if (!unresolved && !removeCleanupJournal(journalPath)) {
        result.errors.push(`${path.basename(journalPath)}：文件已处理，但恢复记录暂时无法删除`);
      }
    }
    try {
      markAttachmentAvailability(currentData);
    } catch (error) {
      result.errors.push(`刷新截图状态失败：${error.message}`);
    }
    lastCleanupRecovery = result;
    return result;
  }

  function cleanupReason(error) {
    if (error?.userMessage) return error.userMessage;
    const file = path.basename(error?.filePath || error?.path || '');
    if (error?.code === 'ENOENT') return `${file || '截图文件'}：文件当前找不到，这张截图保留`;
    return `${file || '截图文件'}：正在使用或无法移动，这张截图保留`;
  }

  async function clearConfirmedScreenshots() {
    const next = clone(data());
    markAttachmentAvailability(next);
    const pendingPaths = pendingScreenshotPaths(next);
    const shots = L.confirmedScreenshotAttachments(next).map(screenshotShot);
    const removable = [];
    let skipped = 0;
    const reasons = [];
    for (const shot of shots) {
      if (shot.keys.some(key => pendingPaths.has(key))) {
        skipped += 1;
        reasons.push('这张截图和待核对的记录共用文件，已保留');
        continue;
      }
      const missing = missingScreenshotFile(shot);
      if (missing) {
        skipped += 1;
        reasons.push(`${path.basename(missing.path)}：文件当前找不到，这张截图保留`);
        continue;
      }
      removable.push(shot);
    }
    if (!removable.length) {
      return {
        ok: true,
        removedImages: 0,
        releasedBytes: 0,
        affectedEntries: 0,
        skipped,
        reasons: [...new Set(reasons)].slice(0, 4),
        status: status()
      };
    }
    const files = new Map();
    for (const shot of removable) {
      for (const file of shot.files) {
        files.set(path.resolve(file.path).toLowerCase(), { ...file, managedKind: 'screenshot' });
      }
    }
    let staged = [];
    let journalPath = '';
    try {
      const stagedResult = stageScreenshotFiles([...files.values()]);
      staged = stagedResult.items;
      journalPath = stagedResult.journalPath;
    } catch (error) {
      return {
        ok: true,
        removedImages: 0,
        releasedBytes: 0,
        affectedEntries: 0,
        skipped: skipped + removable.length,
        reasons: [...new Set([...reasons, cleanupReason(error)])].slice(0, 4),
        status: status()
      };
    }
    const removedIds = new Map();
    let affectedEntries = 0;
    let inlineReleased = 0;
    for (const shot of removable) {
      const def = L.SHOT_DEFS[shot.kind];
      const entryBefore = (next.quickEntries || []).find(item => item.id === shot.entryId);
      const segmentBefore = entryBefore?.segments?.find(item => item.id === shot.segmentId);
      inlineReleased += dataUrlBytes(segmentBefore?.[def.image])
        + dataUrlBytes(segmentBefore?.[def.thumb])
        + dataUrlBytes(segmentBefore?.[def.detail]);
      applyScreenshotCleanup(next, shot);
      const entryKey = shot.entryId;
      if (!removedIds.has(entryKey)) removedIds.set(entryKey, true);
    }
    affectedEntries = removedIds.size;
    try {
      saveData(next);
    } catch (error) {
      if (rollbackScreenshotFiles(staged)) removeCleanupJournal(journalPath);
      throw error;
    }
    const pendingTemporary = finishScreenshotFiles(staged);
    if (pendingTemporary) reasons.push(`有 ${pendingTemporary} 个临时文件暂时无法释放，稍后重试`);
    else removeCleanupJournal(journalPath);
    return {
      ok: true,
      removedImages: removable.length,
      releasedBytes: staged.reduce((total, item) => total + item.bytes, 0) + inlineReleased,
      affectedEntries,
      skipped,
      reasons: [...new Set(reasons)].slice(0, 4),
      status: status()
    };
  }

  function registerSound(buffer, metadata = {}) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 44) throw new Error('试音文件无效');
    if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
      throw new Error('试音格式不正确');
    }
    const directory = ensureFolder('sounds');
    const file = uniqueTemporaryFile(directory, `轻场-麦克风试音-${new Date().toISOString().slice(0, 10)}`, '.wav');
    fs.writeFileSync(file, buffer);
    const next = clone(data());
    normalizeSoundTests(next);
    next.soundTests.unshift({
      id: crypto.randomUUID(),
      path: file,
      bytes: buffer.length,
      at: new Date().toISOString(),
      deviceId: String(metadata.deviceId || '').slice(0, 200),
      durationMs: number(metadata.durationMs)
    });
    try {
      saveData(next);
    } catch (error) {
      try {
        fs.rmSync(file, { force: true });
      } catch {}
      throw error;
    }
    return { ok: true, file, bytes: buffer.length, status: status() };
  }

  function setAutoCleanup(enabled) {
    if (typeof enabled !== 'boolean') throw new Error('自动清理设置无效');
    const next = clone(data());
    ensureStorageShape(next);
    next.settings.storage.autoCleanup = enabled;
    saveData(next);
    return { ok: true, enabled, status: status() };
  }

  function oldestTime(value) {
    const parsed = Date.parse(value || '');
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function autoCleanupCandidates(forData) {
    const screenshots = L.confirmedScreenshotAttachments(forData).map(item => ({
      type: 'screenshot',
      atMs: oldestTime(item.at),
      at: item.at,
      entryId: item.entryId,
      segmentId: item.segmentId,
      kind: item.kind,
      files: item.files,
      inlineBytes: item.inlineBytes,
      bytes: item.files.reduce((sum, file) => sum + (exists(file.path) ? fileSize(file.path) : 0), 0) + item.inlineBytes
    }));
    const sounds = normalizeSoundTests(forData).map(item => ({
      type: 'sound',
      atMs: oldestTime(item.at),
      at: item.at,
      id: item.id,
      path: item.path,
      bytes: exists(item.path) ? fileSize(item.path) : number(item.bytes)
    }));
    return [...screenshots, ...sounds].sort((a, b) => a.atMs - b.atMs);
  }

  function applyScreenshotCleanup(next, item) {
    const entry = (next.quickEntries || []).find(entryItem => entryItem.id === item.entryId);
    const segment = entry?.segments?.find(segmentItem => segmentItem.id === item.segmentId);
    const def = L.SHOT_DEFS[item.kind];
    if (!entry || !segment || !def) return false;
    segment[def.image] = '';
    segment[def.thumb] = '';
    segment[def.detail] = '';
    segment[def.file] = null;
    segment[def.thumbFile] = null;
    segment[def.detailFile] = null;
    segment[def.cleared] = true;
    return true;
  }

  async function maybeAutoCleanup() {
    const current = data();
    const settings = storageSettings(current);
    if (!settings.autoCleanup) return { ok: true, skipped: true, reason: 'disabled' };
    const paths = folders(current);
    const screenshotStats = L.screenshotStorageStats(current);
    const sounds = normalizeSoundTests(current);
    const soundBytes = sounds.reduce((sum, item) => sum + (exists(item.path) ? fileSize(item.path) : number(item.bytes)), 0);
    const before = screenshotStats.totalBytes + soundBytes;
    const limits = M.resolveLimits(env);
    if (before <= limits.autoLimitBytes) return { ok: true, skipped: true, reason: 'under-limit', before, status: status() };

    const next = clone(current);
    normalizeSoundTests(next);
    const candidates = autoCleanupCandidates(next);
    let skipped = 0;
    const reasons = [];
    const pendingPaths = pendingScreenshotPaths(next);
    const confirmedReferences = screenshotReferenceMap(next);
    const selectedScreenshots = [];
    const selectedSounds = [];
    let projected = before;
    for (const item of candidates) {
      if (projected <= limits.autoTargetBytes) break;
      if (item.type === 'screenshot') {
        const shot = screenshotShot(item);
        if (shot.keys.some(key => pendingPaths.has(key))) {
          skipped += 1;
          reasons.push('这张截图和待核对的记录共用文件，自动清理已保留');
          continue;
        }
        if (shot.keys.some(key => (confirmedReferences.get(key) || []).length > 1)) {
          skipped += 1;
          reasons.push('这张截图和其他已确认记录共用文件，自动清理已保留');
          continue;
        }
        const missing = missingScreenshotFile(shot);
        if (missing) {
          skipped += 1;
          reasons.push(`${path.basename(missing.path)}：文件当前找不到，自动清理已保留记录`);
          continue;
        }
        selectedScreenshots.push(item);
        projected -= item.bytes;
      } else {
        selectedSounds.push(item);
        projected -= item.bytes;
      }
    }

    const files = new Map();
    for (const item of selectedScreenshots) {
      for (const file of item.files) {
        files.set(path.resolve(file.path).toLowerCase(), { ...file, managedKind: 'screenshot' });
      }
    }
    for (const item of selectedSounds) {
      if (item.path && exists(item.path)) {
        files.set(path.resolve(item.path).toLowerCase(), { path: item.path, managedKind: 'sound' });
      }
    }
    let staged = [];
    let journalPath = '';
    let stageError = null;
    try {
      const stagedResult = stageScreenshotFiles([...files.values()]);
      staged = stagedResult.items;
      journalPath = stagedResult.journalPath;
    } catch (error) {
      stageError = error;
      reasons.push(cleanupReason(error));
      skipped += selectedScreenshots.length + selectedSounds.filter(item => exists(item.path)).length;
    }

    let removed = 0;
    let freed = 0;
    if (!stageError) {
      for (const item of selectedScreenshots) {
        if (applyScreenshotCleanup(next, item)) {
          removed += 1;
          freed += item.inlineBytes;
        }
      }
      if (selectedSounds.length) {
        const ids = new Set(selectedSounds.map(item => item.id));
        next.soundTests = (next.soundTests || []).filter(item => !ids.has(item.id));
        removed += selectedSounds.length;
      }
      freed += staged.reduce((total, item) => total + item.bytes, 0);
    }
    const nextScreenshotBytes = L.screenshotStorageStats(next).totalBytes;
    const nextScreenshotConfirmedBytes = L.screenshotStorageStats(next).confirmedBytes;
    const nextSoundBytes = normalizeSoundTests(next).reduce(
      (sum, item) => sum + (exists(item.path) ? fileSize(item.path) : number(item.bytes)),
      0
    );
    const afterBytes = nextScreenshotBytes + nextSoundBytes;
    const legacyRecordingDirs = [
      next.settings?.recording?.folder,
      ...(settings.previousRoots || []).map(root => M.folderPath(root, 'recordings'))
    ].filter(Boolean);
    const blockers = afterBytes > limits.autoLimitBytes
      ? M.cleanupLimitBlockers({
        pendingScreenshotBytes: screenshotStats.pendingBytes,
        recordingBytes: recordingUsage(next, paths).bytes,
        tempBytes: temporaryUsage(recordingUsage(next, paths), legacyRecordingDirs).bytes,
        otherManagedBytes: nextScreenshotConfirmedBytes
      })
      : [];
    const result = {
      at: new Date().toISOString(),
      beforeBytes: before,
      afterBytes,
      freedBytes: freed,
      removed,
      skipped,
      limitBytes: limits.autoLimitBytes,
      targetBytes: limits.autoTargetBytes,
      reasons: [...new Set(reasons)].slice(0, 4),
      blockers
    };
    next.settings.storage.lastAutoCleanupAt = result.at;
    next.settings.storage.lastAutoCleanup = result;
    try {
      saveData(next);
    } catch (error) {
      if (rollbackScreenshotFiles(staged)) removeCleanupJournal(journalPath);
      throw error;
    }
    const pendingTemporary = finishScreenshotFiles(staged);
    if (pendingTemporary) {
      result.reasons = [...new Set([...result.reasons, `有 ${pendingTemporary} 个临时文件暂时无法释放，稍后重试`])].slice(0, 4);
      next.settings.storage.lastAutoCleanup = result;
      saveData(next);
    } else removeCleanupJournal(journalPath);
    const nextStatus = status();
    return { ok: true, ...result, blockedBy: blockers, status: nextStatus };
  }

  function backupAttachments(sourceData = data()) {
    const result = [];
    const seen = new Set();
    const add = (file, kind) => {
      if (!file?.path || seen.has(file.path.toLowerCase()) || !exists(file.path)) return;
      seen.add(file.path.toLowerCase());
      const encrypted = file.encrypted === true || encryptedAttachment(file.path);
      const size = fileSize(file.path);
      result.push({
        kind,
        originalPath: path.resolve(file.path),
        fileName: path.basename(file.path),
        mime: file.mime || (kind === 'sound' ? 'audio/wav' : 'image/jpeg'),
        width: number(file.width),
        height: number(file.height),
        bytes: encrypted ? Math.max(0, size - A.HEADER_BYTES - A.TAG_BYTES) : size,
        storageEncrypted: encrypted,
        openChunks: () => encrypted
          ? A.decryptFileChunks(file.path, attachmentKey(), 1024 * 1024, fileOps)
          : A.fileChunks(file.path, 1024 * 1024, fileOps)
      });
    };
    for (const entry of sourceData.quickEntries || []) {
      for (const segment of entry.segments || []) {
        for (const kind of L.SHOT_KINDS) {
          for (const file of L.screenshotFileRefs(segment, kind)) add(file, 'screenshot');
        }
      }
    }
    for (const item of normalizeSoundTests(sourceData)) {
      add(item, 'sound');
    }
    return result;
  }

  function createRestoreAttachmentWriter(item) {
    if (!item || !['screenshot', 'sound'].includes(item.kind)) throw new Error('备份附件类型无效');
    const root = folders().root;
    const folder = ensureFolderFromRoot(root, item.kind === 'sound' ? 'sounds' : 'screenshots');
    const sourceName = path.basename(String(item.fileName || '恢复文件'));
    const base = sourceName.replace(/\.[^.]+$/, '') || '恢复文件';
    const extension = item.kind === 'sound' ? '.wav' : '.qcimg';
    const target = uniqueTemporaryFile(folder, `恢复-${base}`, extension);
    let fd = null;
    let writer = null;
    let bytes = 0;
    let finished = false;
    try {
      if (item.kind === 'screenshot') {
        writer = A.createEncryptedFileWriter(target, attachmentKey(), fileOps);
      } else {
        fd = fs.openSync(target, 'wx');
      }
    } catch (error) {
      try {
        fs.rmSync(target, { force: true });
      } catch {}
      throw error;
    }
    return {
      path: target,
      write(chunk) {
        if (finished) throw new Error('附件写入已经结束');
        const value = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        if (writer) writer.write(value);
        else {
          fs.writeSync(fd, value, 0, value.length, null);
          bytes += value.length;
        }
      },
      finish() {
        if (finished) return { path: target, bytes };
        finished = true;
        try {
          if (writer) {
            const result = writer.finish();
            bytes = result.bytes;
          } else {
            fs.closeSync(fd);
            fd = null;
            bytes = fileSize(target);
          }
          return { path: target, bytes };
        } catch (error) {
          try {
            fs.closeSync(fd);
          } catch {}
          fd = null;
          try {
            fs.rmSync(target, { force: true });
          } catch {}
          throw error;
        }
      },
      abort() {
        if (finished) return;
        finished = true;
        try {
          if (writer) writer.abort();
          else if (fd != null) fs.closeSync(fd);
        } catch {}
        fd = null;
        try {
          fs.rmSync(target, { force: true });
        } catch {}
      }
    };
  }

  function applyRestoredAttachments(restoredData, attachments = []) {
    const next = clone(restoredData);
    ensureStorageShape(next);
    const root = ensureRoot(folders().root);
    const mapping = new Map();
    const restoredFiles = [];
    const skipped = [];
    for (const item of Array.isArray(attachments) ? attachments : []) {
      if (!item?.stagedPath || !['screenshot', 'sound'].includes(item.kind)) continue;
      const original = path.resolve(String(item.originalPath || ''));
      if (!original) continue;
      mapping.set(original.toLowerCase(), {
        path: path.resolve(item.stagedPath),
        kind: item.kind
      });
      restoredFiles.push(path.resolve(item.stagedPath));
    }
    next.settings.storage.root = root;
    next.settings.storage.configuredAt = next.settings.storage.configuredAt || new Date().toISOString();
    const updateAttachment = (attachment, kind) => {
      if (!attachment?.path) return;
      const target = mapping.get(path.resolve(attachment.path).toLowerCase());
      if (!target) {
        attachment.missing = true;
        return;
      }
      attachment.path = target.path;
      attachment.encrypted = kind === 'screenshot';
      attachment.encryptedFormat = kind === 'screenshot' ? 'qingchang-image-v1' : '';
      attachment.url = attachment.encrypted
        ? attachmentProtocolUrl(target.path)
        : pathToFileURL(target.path).href;
      attachment.relative = safeRelative(root, target.path);
      attachment.bytes = fileSize(target.path);
      attachment.missing = false;
    };
    for (const entry of next.quickEntries || []) {
      for (const segment of entry.segments || []) {
        for (const kind of L.SHOT_KINDS) {
          const def = L.SHOT_DEFS[kind];
          for (const field of [def.file, def.thumbFile, def.detailFile]) {
            updateAttachment(segment?.[field], 'screenshot');
          }
        }
      }
    }
    const sounds = normalizeSoundTests(next);
    for (const item of sounds) updateAttachment(item, 'sound');
    for (const item of Array.isArray(attachments) ? attachments : []) {
      if (item?.originalPath && !mapping.has(path.resolve(item.originalPath).toLowerCase())) {
        skipped.push(path.basename(item.originalPath));
      }
    }
    return {
      data: next,
      root,
      restoredFiles,
      skipped
    };
  }

  function restoreAttachments(restoredData, attachments = []) {
    const prepared = [];
    const skipped = [];
    for (const item of Array.isArray(attachments) ? attachments : []) {
      if (!item || !['screenshot', 'sound'].includes(item.kind) || typeof item.data !== 'string') continue;
      let writer = null;
      try {
        writer = createRestoreAttachmentWriter(item);
        writer.write(Buffer.from(item.data, 'base64'));
        const finished = writer.finish();
        prepared.push({ ...item, stagedPath: finished.path });
      } catch (error) {
        try {
          writer?.abort?.();
        } catch {}
        skipped.push(path.basename(item.fileName || item.originalPath || '文件'));
      }
    }
    const result = applyRestoredAttachments(restoredData, prepared);
    return { ...result, skipped: [...new Set([...skipped, ...result.skipped])] };
  }

  function ensureFolderFromRoot(root, kind) {
    const target = M.folderPath(root, kind);
    writableDirectory(target);
    return target;
  }

  function registeredScreenshotAttachment(file) {
    const target = path.resolve(String(file || ''));
    const key = target.toLowerCase();
    for (const entry of data().quickEntries || []) {
      for (const segment of entry.segments || []) {
        for (const kind of L.SHOT_KINDS) {
          for (const attachment of L.screenshotFileRefs(segment, kind)) {
            if (path.resolve(attachment.path).toLowerCase() === key) return attachment;
          }
        }
      }
    }
    return null;
  }

  function readEncryptedScreenshot(file) {
    const attachment = registeredScreenshotAttachment(file);
    if (!attachment || attachment.encrypted !== true) throw new Error('这张截图没有登记加密读取');
    const target = path.resolve(attachment.path);
    if (!exists(target)) throw new Error('截图文件当前找不到');
    return {
      data: A.decryptBuffer(fs.readFileSync(target), attachmentKey()),
      mime: attachment.mime || 'image/jpeg'
    };
  }

  return {
    status,
    folders,
    ensureFolder,
    ensureRoot,
    saveScreenshotEnvelope,
    changeRoot,
    chooseRoot,
    openFolder,
    previewRecordingCleanup,
    clearRecordings,
    clearSounds,
    previewScreenshotCleanup,
    clearConfirmedScreenshots,
    recoverInterruptedCleanup,
    cleanupRecoveryStatus: () => clone(lastCleanupRecovery),
    registerSound,
    setAutoCleanup,
    maybeAutoCleanup,
    backupAttachments,
    restoreAttachments,
    createRestoreAttachmentWriter,
    applyRestoredAttachments,
    readEncryptedScreenshot,
    markAttachmentAvailability,
    ensureStorageShape,
    _test: {
      dataUrlPayload,
      attachmentFor,
      fileSize,
      uniq: uniqueFile
    }
  };
}

module.exports = {
  createFileStorageService,
  ensureStorageShape,
  markAttachmentAvailability
};
