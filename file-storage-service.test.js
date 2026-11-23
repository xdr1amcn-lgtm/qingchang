const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createFileStorageService } = require('./file-storage-service');
const A = require('./attachment-crypto');
const {
  encryptBackupPackage,
  decryptBackupPackage,
  writeEncryptedBackupPackage,
  readEncryptedBackupPackageFile
} = require('./backup-crypto');

function temporaryRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-storage-'));
}

function attachment(file, root, at = new Date().toISOString()) {
  return {
    id: path.basename(file),
    path: file,
    url: pathToFileURL(file).href,
    relative: path.relative(root, file).replace(/\\/g, '/'),
    bytes: fs.statSync(file).size,
    mime: 'image/jpeg',
    width: 100,
    height: 100,
    at
  };
}

function setup(overrides = {}) {
  const temp = temporaryRoot();
  const key = crypto.randomBytes(32);
  const root = path.join(temp, '轻场文件');
  const screenshots = path.join(root, '记账截图');
  const sounds = path.join(root, '试音录音');
  const recordings = path.join(root, '对局录像');
  const recoveryDir = path.join(temp, 'storage-recovery');
  fs.mkdirSync(screenshots, { recursive: true });
  fs.mkdirSync(sounds, { recursive: true });
  fs.mkdirSync(recordings, { recursive: true });
  const state = {
    version: 1,
    accounts: [],
    orders: [],
    settings: {
      storage: { root, autoCleanup: false },
      recording: {}
    },
    recordings: [],
    soundTests: [],
    quickEntries: []
  };
  Object.assign(state, overrides);
  let current = state;
  const recycled = [];
  const opened = [];
  const service = createFileStorageService({
    app: { isPackaged: false, getPath: name => name === 'temp' ? path.join(temp, 'temp') : temp },
    shell: {
      openPath: async file => { opened.push(file); return ''; },
      trashItem: async file => { recycled.push(file); fs.rmSync(file, { force: true }); }
    },
    dialog: {},
    getData: () => current,
    saveData: next => { current = next; },
    recyclePath: async file => { recycled.push(file); fs.rmSync(file, { force: true }); },
    getAttachmentKey: () => key,
    fileOps: overrides.fileOps || fs,
    recoveryDir,
    env: { QINGCHANG_STORAGE_ROOT: root }
  });
  return { temp, key, root, screenshots, sounds, recordings, recoveryDir, state, service, recycled, opened, get current() { return current; } };
}

test('the settings root can be opened directly and reports a missing default before first save', async () => {
  const ctx = setup();
  const status = ctx.service.status();
  assert.equal(status.rootState, 'writable');
  assert.equal(status.attachmentAvailability.length, 0);
  await ctx.service.openFolder('root');
  assert.deepEqual(ctx.opened, [ctx.root]);
});

test('screenshot attachments stay outside the ledger and confirmed cleanup releases their files', async () => {
  const ctx = setup();
  const image = path.join(ctx.screenshots, '长文件名-已确认.jpg');
  const pending = path.join(ctx.screenshots, '待核对.jpg');
  fs.writeFileSync(image, Buffer.alloc(4096, 1));
  fs.writeFileSync(pending, Buffer.alloc(2048, 2));
  ctx.state.quickEntries = [
    {
      id: 'confirmed', status: 'confirmed', confirmedAt: '2026-11-20T00:00:00.000Z',
      segments: [{
        id: 's1',
        startShotFile: attachment(image, ctx.root),
        startShotThumbFile: attachment(image, ctx.root),
        startTotal: 12345
      }]
    },
    {
      id: 'pending', status: 'review',
      segments: [{
        id: 's2',
        endShotFile: attachment(pending, ctx.root),
        endTotal: 23456
      }]
    }
  ];
  const status = ctx.service.status();
  assert.equal(status.screenshots.count, 2);
  assert.equal(status.screenshots.confirmedCount, 1);
  assert.equal(status.screenshots.pendingCount, 1);
  assert.equal(status.screenshots.bytes, 6144);
  const cleaned = await ctx.service.clearConfirmedScreenshots();
  assert.equal(cleaned.removedImages, 1);
  assert.equal(fs.existsSync(image), false);
  assert.equal(fs.existsSync(pending), true);
  const confirmed = ctx.current.quickEntries[0].segments[0];
  assert.equal(confirmed.startShotFile, null);
  assert.equal(confirmed.startShotCleared, true);
  assert.equal(confirmed.startTotal, 12345);
  assert.deepEqual(fs.readdirSync(ctx.recoveryDir), []);
});

test('cleaning recovery restores a staged screenshot when the ledger still references it', () => {
  const ctx = setup();
  const image = path.join(ctx.screenshots, '后台中断后恢复.jpg');
  const temporary = path.join(ctx.screenshots, '.qingchang-cleanup-interrupted.tmp');
  fs.writeFileSync(temporary, Buffer.from('still-needed'));
  ctx.state.quickEntries = [{
    id: 'confirmed',
    status: 'confirmed',
    segments: [{
      id: 'segment',
      startShotFile: {
        ...attachment(temporary, ctx.root),
        path: image,
        relative: path.relative(ctx.root, image).replace(/\\/g, '/')
      },
      startTotal: 12
    }]
  }];
  fs.mkdirSync(ctx.recoveryDir, { recursive: true });
  const journal = path.join(ctx.recoveryDir, 'cleanup-20261120-deadbeef.json');
  fs.writeFileSync(journal, JSON.stringify({
    version: 1,
    kind: 'managed-file-cleanup',
    entries: [{ kind: 'screenshot', original: image, temporary }]
  }));
  const result = ctx.service.recoverInterruptedCleanup();
  assert.equal(result.restored, 1);
  assert.equal(result.errors.length, 0);
  assert.equal(fs.existsSync(image), true);
  assert.equal(fs.existsSync(temporary), false);
  assert.equal(fs.existsSync(journal), false);
  assert.equal(ctx.state.quickEntries[0].segments[0].startShotFile.missing, false);
});

test('cleaning recovery finishes a staged screenshot when the saved ledger no longer references it', () => {
  const ctx = setup();
  const image = path.join(ctx.screenshots, '已经清理完成.jpg');
  const temporary = path.join(ctx.screenshots, '.qingchang-cleanup-finished.tmp');
  fs.writeFileSync(temporary, Buffer.from('already-committed'));
  ctx.state.quickEntries = [];
  fs.mkdirSync(ctx.recoveryDir, { recursive: true });
  const journal = path.join(ctx.recoveryDir, 'cleanup-20261120-feedface.json');
  fs.writeFileSync(journal, JSON.stringify({
    version: 1,
    kind: 'managed-file-cleanup',
    entries: [{ kind: 'screenshot', original: image, temporary }]
  }));
  const result = ctx.service.recoverInterruptedCleanup();
  assert.equal(result.finished, 1);
  assert.equal(result.errors.length, 0);
  assert.equal(fs.existsSync(image), false);
  assert.equal(fs.existsSync(temporary), false);
  assert.equal(fs.existsSync(journal), false);
});

test('new external screenshots are encrypted at rest and can be decrypted for in-app preview', () => {
  const ctx = setup();
  const full = Buffer.from('full-image-bytes');
  const thumb = Buffer.from('thumb-image-bytes');
  const detail = Buffer.from('detail-image-bytes');
  const stored = ctx.service.saveScreenshotEnvelope({
    storageDataUrl: `data:image/jpeg;base64,${full.toString('base64')}`,
    thumbDataUrl: `data:image/jpeg;base64,${thumb.toString('base64')}`,
    detailDataUrl: `data:image/jpeg;base64,${detail.toString('base64')}`,
    width: 1600,
    height: 900,
    detailWidth: 880,
    detailHeight: 198
  }, 'startCash');
  assert.equal(stored.files.image.encrypted, true);
  assert.match(stored.files.image.url, /^qingchang-shot:\/\/attachment\//);
  assert.equal(path.extname(stored.files.image.path), '.qcimg');
  assert.equal(A.isEncryptedFile(stored.files.image.path), true);
  assert.equal(fs.readFileSync(stored.files.image.path).includes(full), false);
  ctx.state.quickEntries = [{
    id: 'saved',
    status: 'draft',
    segments: [{ id: 'segment', startCashShotFile: stored.files.image, startCashTotal: 1 }]
  }];
  const preview = ctx.service.readEncryptedScreenshot(stored.files.image.path);
  assert.deepEqual(preview.data, full);
  assert.equal(preview.mime, 'image/jpeg');
});

test('manual and automatic cleanup both keep shared files referenced by a pending record', async () => {
  const ctx = setup();
  ctx.state.settings.storage.autoCleanup = true;
  const shared = path.join(ctx.screenshots, '已确认与待核对共用.jpg');
  fs.writeFileSync(shared, Buffer.alloc(70000, 4));
  ctx.state.quickEntries = [
    {
      id: 'confirmed', status: 'confirmed', confirmedAt: '2026-01-01T00:00:00.000Z',
      segments: [{
        id: 'confirmed-segment',
        startShotFile: attachment(shared, ctx.root, '2026-01-01T00:00:00.000Z'),
        startShotThumbFile: attachment(shared, ctx.root, '2026-01-01T00:00:00.000Z'),
        startTotal: 1
      }]
    },
    {
      id: 'pending', status: 'review',
      segments: [{
        id: 'pending-segment',
        endShotFile: attachment(shared, ctx.root),
        endTotal: 2
      }]
    }
  ];
  const service = createFileStorageService({
    app: { isPackaged: false, getPath: () => ctx.temp },
    shell: { openPath: async () => '', trashItem: async () => {} },
    dialog: {},
    getData: () => ctx.state,
    saveData: next => { ctx.state = next; },
    getAttachmentKey: () => ctx.key,
    env: {
      QINGCHANG_STORAGE_ROOT: ctx.root,
      QINGCHANG_STORAGE_LIMIT_BYTES: '1000',
      QINGCHANG_STORAGE_TARGET_BYTES: '500'
    }
  });
  const manual = await service.clearConfirmedScreenshots();
  assert.equal(manual.removedImages, 0);
  assert.equal(manual.skipped, 1);
  assert.equal(fs.existsSync(shared), true);
  const automatic = await service.maybeAutoCleanup();
  assert.equal(automatic.removed, 0);
  assert.equal(fs.existsSync(shared), true);
  assert.equal(ctx.state.quickEntries[0].segments[0].startShotFile.path, shared);
  assert.equal(ctx.state.quickEntries[1].segments[0].endShotFile.path, shared);
});

test('screenshot cleanup rolls back earlier files when a later file cannot be moved', async () => {
  const ctx = setup();
  const image = path.join(ctx.screenshots, '原图.jpg');
  const detail = path.join(ctx.screenshots, '局部图.jpg');
  fs.writeFileSync(image, Buffer.alloc(1024, 1));
  fs.writeFileSync(detail, Buffer.alloc(512, 2));
  let calls = 0;
  const fileOps = Object.assign({}, fs, {
    renameSync(from, to) {
      calls += 1;
      if (calls === 2) {
        const error = new Error('sharing violation');
        error.code = 'EBUSY';
        throw error;
      }
      return fs.renameSync(from, to);
    }
  });
  const service = createFileStorageService({
    app: { isPackaged: false, getPath: () => ctx.temp },
    shell: { openPath: async () => '', trashItem: async () => {} },
    dialog: {},
    getData: () => ctx.state,
    saveData: next => { ctx.state = next; },
    getAttachmentKey: () => ctx.key,
    fileOps,
    env: { QINGCHANG_STORAGE_ROOT: ctx.root }
  });
  ctx.state.quickEntries = [{
    id: 'confirmed',
    status: 'confirmed',
    segments: [{
      id: 'segment',
      startShotFile: attachment(image, ctx.root),
      startShotDetailFile: attachment(detail, ctx.root),
      startTotal: 1
    }]
  }];
  const result = await service.clearConfirmedScreenshots();
  assert.equal(result.removedImages, 0);
  assert.equal(result.skipped, 1);
  assert.equal(fs.existsSync(image), true);
  assert.equal(fs.existsSync(detail), true);
  assert.equal(fs.readdirSync(ctx.screenshots).some(name => name.startsWith('.qingchang-cleanup-')), false);
  assert.equal(ctx.state.quickEntries[0].segments[0].startShotFile.path, image);
});

test('automatic screenshot cleanup uses the same all-or-nothing file move', async () => {
  const ctx = setup();
  ctx.state.settings.storage.autoCleanup = true;
  const image = path.join(ctx.screenshots, '自动原图.jpg');
  const thumb = path.join(ctx.screenshots, '自动缩略图.jpg');
  fs.writeFileSync(image, Buffer.alloc(70000, 5));
  fs.writeFileSync(thumb, Buffer.alloc(50000, 6));
  let calls = 0;
  const service = createFileStorageService({
    app: { isPackaged: false, getPath: () => ctx.temp },
    shell: { openPath: async () => '', trashItem: async () => {} },
    dialog: {},
    getData: () => ctx.state,
    saveData: next => { ctx.state = next; },
    getAttachmentKey: () => ctx.key,
    fileOps: Object.assign({}, fs, {
      renameSync(from, to) {
        calls += 1;
        if (calls === 2) throw Object.assign(new Error('locked'), { code: 'EBUSY' });
        return fs.renameSync(from, to);
      }
    }),
    env: {
      QINGCHANG_STORAGE_ROOT: ctx.root,
      QINGCHANG_STORAGE_LIMIT_BYTES: '80000',
      QINGCHANG_STORAGE_TARGET_BYTES: '40000'
    }
  });
  ctx.state.quickEntries = [{
    id: 'confirmed',
    status: 'confirmed',
    segments: [{
      id: 'segment',
      startShotFile: attachment(image, ctx.root),
      startShotThumbFile: attachment(thumb, ctx.root),
      startTotal: 1
    }]
  }];
  const result = await service.maybeAutoCleanup();
  assert.equal(result.removed, 0);
  assert.equal(result.skipped, 1);
  assert.equal(fs.existsSync(image), true);
  assert.equal(fs.existsSync(thumb), true);
  assert.equal(ctx.state.quickEntries[0].segments[0].startShotFile.path, image);
});

test('recording cleanup moves only selected registered files to the recycle path', () => {
  const ctx = setup();
  const old = path.join(ctx.recordings, '30天前.mp4');
  const recent = path.join(ctx.recordings, '最近.mp4');
  fs.writeFileSync(old, Buffer.alloc(100));
  fs.writeFileSync(recent, Buffer.alloc(200));
  ctx.state.recordings = [
    { id: 'old', fileName: '30天前.mp4', path: old, createdAt: '2026-10-01T00:00:00.000Z', fileSize: 100 },
    { id: 'new', fileName: '最近.mp4', path: recent, createdAt: '2026-11-20T00:00:00.000Z', fileSize: 200 }
  ];
  const preview = ctx.service.previewRecordingCleanup('30d');
  assert.equal(preview.count, 1);
  assert.equal(preview.bytes, 100);
  return ctx.service.clearRecordings('30d').then(result => {
    assert.equal(result.removed, 1);
    assert.equal(fs.existsSync(old), false);
    assert.equal(fs.existsSync(recent), true);
    assert.deepEqual(ctx.current.recordings.map(item => item.id), ['new']);
  });
});

test('recording cleanup falls back to the Windows native recycle action when Electron trash is unavailable', async () => {
  const ctx = setup();
  const file = path.join(ctx.recordings, '需要回收站兜底.mp4');
  fs.writeFileSync(file, Buffer.alloc(300));
  ctx.state.recordings = [{
    id: 'fallback',
    fileName: path.basename(file),
    path: file,
    createdAt: '2026-10-01T00:00:00.000Z',
    fileSize: 300
  }];
  const recycled = [];
  const service = createFileStorageService({
    app: { isPackaged: false, getPath: () => ctx.temp },
    shell: {
      openPath: async () => '',
      trashItem: async () => { throw new Error('Failed to perform delete operation'); }
    },
    dialog: {},
    getData: () => ctx.state,
    saveData: next => { ctx.state = next; },
    recyclePath: async target => { recycled.push(target); fs.rmSync(target, { force: true }); },
    env: { QINGCHANG_STORAGE_ROOT: ctx.root }
  });
  const result = await service.clearRecordings('all');
  assert.equal(result.removed, 1);
  assert.equal(result.skipped, 0);
  assert.deepEqual(recycled, [file]);
  assert.equal(fs.existsSync(file), false);
  assert.equal(ctx.state.recordings.length, 0);
});

test('recording cleanup keeps the record and explains a failed recycle', async () => {
  const ctx = setup();
  const file = path.join(ctx.recordings, '被占用.mp4');
  fs.writeFileSync(file, Buffer.alloc(100));
  ctx.state.recordings = [{
    id: 'locked',
    fileName: path.basename(file),
    path: file,
    createdAt: '2026-10-01T00:00:00.000Z',
    fileSize: 100
  }];
  const service = createFileStorageService({
    app: { isPackaged: false, getPath: () => ctx.temp },
    shell: {
      openPath: async () => '',
      trashItem: async () => { throw new Error('sharing violation'); }
    },
    dialog: {},
    getData: () => ctx.state,
    saveData: next => { ctx.state = next; },
    recyclePath: async () => { throw new Error('sharing violation'); },
    env: { QINGCHANG_STORAGE_ROOT: ctx.root }
  });
  const result = await service.clearRecordings('all');
  assert.equal(result.removed, 0);
  assert.equal(result.skipped, 1);
  assert.match(result.reasons[0], /文件正在被其他程序占用/);
  assert.equal(fs.existsSync(file), true);
  assert.equal(ctx.state.recordings.length, 1);
});

test('switching roots keeps checking an old recording drive for leftover temporary files', () => {
  const ctx = setup();
  const oldTemp = path.join(ctx.recordings, '.轻场临时', 'wcap.mkv');
  fs.mkdirSync(path.dirname(oldTemp), { recursive: true });
  fs.writeFileSync(oldTemp, Buffer.alloc(50000, 8));
  const nextRoot = path.join(ctx.temp, 'D盘', '轻场文件');
  const changed = ctx.service.changeRoot(nextRoot);
  assert.equal(changed.root, nextRoot);
  assert.ok(ctx.current.settings.storage.previousRoots.includes(ctx.root));
  assert.equal(ctx.service.status().folders.recordings, path.join(nextRoot, '对局录像'));
  assert.ok(ctx.service.status().temp.bytes >= 50000);
});

test('sound registry writes to the managed folder and cleanup leaves unrelated WAV alone', () => {
  const ctx = setup();
  const wav = Buffer.alloc(100);
  wav.write('RIFF', 0, 'ascii');
  wav.write('WAVE', 8, 'ascii');
  const saved = ctx.service.registerSound(wav, { deviceId: 'mic-1' });
  assert.equal(fs.existsSync(saved.file), true);
  assert.equal(ctx.current.soundTests.length, 1);
  const unrelated = path.join(ctx.temp, '用户自己保存.wav');
  fs.writeFileSync(unrelated, Buffer.alloc(30));
  return ctx.service.clearSounds().then(result => {
    assert.equal(result.removed, 1);
    assert.equal(fs.existsSync(saved.file), false);
    assert.equal(fs.existsSync(unrelated), true);
    assert.equal(ctx.current.soundTests.length, 0);
  });
});

test('small auto-cleanup thresholds remove oldest eligible files and keep pending screenshots', () => {
  const ctx = setup();
  ctx.state.settings.storage.autoCleanup = true;
  ctx.state.settings.storage.root = ctx.root;
  const oldest = path.join(ctx.screenshots, 'old.jpg');
  const newer = path.join(ctx.sounds, 'new.wav');
  const pending = path.join(ctx.screenshots, 'pending.jpg');
  fs.writeFileSync(oldest, Buffer.alloc(70000, 1));
  fs.writeFileSync(newer, Buffer.alloc(70000, 2));
  fs.writeFileSync(pending, Buffer.alloc(150000, 3));
  ctx.state.quickEntries = [
    {
      id: 'old-entry', status: 'confirmed', confirmedAt: '2026-01-01T00:00:00.000Z',
      segments: [{ id: 'old-segment', startShotFile: attachment(oldest, ctx.root, '2026-01-01T00:00:00.000Z'), startTotal: 1 }]
    },
    {
      id: 'pending-entry', status: 'review',
      segments: [{ id: 'pending-segment', endShotFile: attachment(pending, ctx.root), endTotal: 2 }]
    }
  ];
  ctx.state.soundTests = [{ id: 'sound', path: newer, bytes: 70000, at: '2026-02-01T00:00:00.000Z' }];
  const service = createFileStorageService({
    app: { isPackaged: false, getPath: () => ctx.temp },
    shell: { openPath: async () => '', trashItem: async () => {} },
    dialog: {},
    getData: () => ctx.state,
    saveData: next => { ctx.state = next; },
    recyclePath: async file => fs.rmSync(file, { force: true }),
    env: {
      QINGCHANG_STORAGE_ROOT: ctx.root,
      QINGCHANG_STORAGE_LIMIT_BYTES: '120000',
      QINGCHANG_STORAGE_TARGET_BYTES: '80000'
    }
  });
  return service.maybeAutoCleanup().then(result => {
    assert.equal(fs.existsSync(oldest), false);
    assert.equal(fs.existsSync(newer), false);
    assert.equal(fs.existsSync(pending), true);
    assert.equal(result.removed, 2);
    assert.equal(ctx.state.quickEntries[0].segments[0].startShotCleared, true);
    assert.equal(ctx.state.quickEntries[1].segments[0].endShotFile.path, pending);
    assert.ok(result.blockedBy.some(item => item.key === 'pending-screenshots'));
  });
});

test('chunked encrypted backup restores encrypted screenshots into a different managed root', async () => {
  const ctx = setup();
  const image = path.join(ctx.screenshots, '备份图.jpg');
  fs.writeFileSync(image, Buffer.from('image-data'));
  const data = {
    version: 1,
    accounts: [],
    orders: [],
    settings: { storage: { root: ctx.root } },
    quickEntries: [{
      id: 'e', status: 'confirmed', segments: [{
        id: 's', startShotFile: attachment(image, ctx.root), startTotal: 9
      }]
    }]
  };
  const attachments = ctx.service.backupAttachments(data);
  assert.equal(attachments.length, 1);
  const backupFile = path.join(ctx.temp, '大备份.qcbak');
  await writeEncryptedBackupPackage(backupFile, data, attachments, 'strong-pass-123', { chunkBytes: 64 * 1024 });
  const target = setup();
  const packageValue = await readEncryptedBackupPackageFile(backupFile, 'strong-pass-123', {
    attachmentWriter: meta => target.service.createRestoreAttachmentWriter(meta)
  });
  const prepared = target.service.applyRestoredAttachments(packageValue.data, packageValue.attachments);
  const restoredFile = prepared.data.quickEntries[0].segments[0].startShotFile.path;
  assert.equal(fs.existsSync(restoredFile), true);
  assert.equal(prepared.data.quickEntries[0].segments[0].startShotFile.encrypted, true);
  assert.match(prepared.data.quickEntries[0].segments[0].startShotFile.url, /^qingchang-shot:\/\//);
  assert.equal(A.decryptBuffer(fs.readFileSync(restoredFile), target.key).toString('utf8'), 'image-data');
  assert.equal(prepared.data.quickEntries[0].segments[0].startTotal, 9);
  assert.ok(restoredFile.startsWith(target.screenshots));
});

test('legacy encrypted backup packages remain readable after the chunked format is added', () => {
  const ctx = setup();
  const data = {
    version: 1,
    accounts: [],
    orders: [],
    settings: { storage: { root: ctx.root } },
    quickEntries: []
  };
  const sealed = encryptBackupPackage(data, [{
    kind: 'screenshot',
    originalPath: path.join(ctx.screenshots, '旧图.jpg'),
    fileName: '旧图.jpg',
    mime: 'image/jpeg',
    data: Buffer.from('old-image').toString('base64')
  }], 'strong-pass-123');
  const packageValue = decryptBackupPackage(sealed, 'strong-pass-123');
  const prepared = ctx.service.restoreAttachments(packageValue.data, packageValue.attachments);
  const restoredFile = prepared.data.quickEntries[0]?.segments?.[0]?.startShotFile?.path
    || prepared.restoredFiles[0];
  assert.equal(packageValue.format, 'qingchang-backup-v2');
  assert.equal(fs.existsSync(restoredFile), true);
  assert.equal(A.decryptBuffer(fs.readFileSync(restoredFile), ctx.key).toString('utf8'), 'old-image');
});

test('confirmed screenshot cleanup keeps records when the external file is unavailable', async () => {
  const ctx = setup();
  const missing = path.join(ctx.screenshots, '已经拔掉的移动盘', '找不到.jpg');
  ctx.state.quickEntries = [{
    id: 'confirmed-missing',
    status: 'confirmed',
    segments: [{
      id: 'segment',
      startShotFile: {
        id: 'missing', path: missing, url: pathToFileURL(missing).href,
        relative: '', bytes: 1000, mime: 'image/jpeg', width: 100, height: 100,
        at: '2026-11-20T00:00:00.000Z', missing: true
      },
      startTotal: 123
    }]
  }];
  const preview = ctx.service.previewScreenshotCleanup();
  assert.equal(preview.count, 1);
  assert.equal(preview.missingCount, 1);
  const result = await ctx.service.clearConfirmedScreenshots();
  assert.equal(result.removedImages, 0);
  assert.equal(result.skipped, 1);
  assert.equal(ctx.current.quickEntries[0].segments[0].startShotFile.path, missing);
  assert.equal(ctx.current.quickEntries[0].segments[0].startTotal, 123);
});

test('auto cleanup reports an unremovable confirmed screenshot when the limit is still exceeded', async () => {
  const ctx = setup();
  ctx.state.settings.storage.autoCleanup = true;
  const missing = path.join(ctx.screenshots, '离线移动盘', '大截图.jpg');
  ctx.state.quickEntries = [{
    id: 'confirmed-missing',
    status: 'confirmed',
    segments: [{
      id: 'segment',
      startShotFile: {
        id: 'missing', path: missing, url: pathToFileURL(missing).href,
        relative: '', bytes: 200000, mime: 'image/jpeg', width: 100, height: 100,
        at: '2026-01-01T00:00:00.000Z', missing: true
      },
      startTotal: 123
    }]
  }];
  const service = createFileStorageService({
    app: { isPackaged: false, getPath: () => ctx.temp },
    shell: { openPath: async () => '', trashItem: async () => {} },
    dialog: {},
    getData: () => ctx.state,
    saveData: next => { ctx.state = next; },
    recyclePath: async file => fs.rmSync(file, { force: true }),
    env: {
      QINGCHANG_STORAGE_ROOT: ctx.root,
      QINGCHANG_STORAGE_LIMIT_BYTES: '120000',
      QINGCHANG_STORAGE_TARGET_BYTES: '80000'
    }
  });
  const result = await service.maybeAutoCleanup();
  assert.equal(result.removed, 0);
  assert.equal(result.skipped, 1);
  assert.ok(result.blockedBy.some(item => item.key === 'other'));
  assert.equal(ctx.state.quickEntries[0].segments[0].startShotFile.path, missing);
});
