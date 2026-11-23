const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const M = require('./file-storage-model');

test('new installations use a sibling 轻场文件 directory and keep custom recording folders', () => {
  const root = M.defaultRoot({ isPackaged: true, execPath: 'D:\\软件\\轻场\\轻场.exe' });
  assert.equal(root, path.resolve('D:\\软件\\轻场文件'));
  const legacy = M.storageFolders({
    settings: { storage: {}, recording: { folder: 'E:\\旧录像' } }
  }, { isPackaged: true, execPath: 'D:\\软件\\轻场\\轻场.exe' });
  assert.equal(legacy.recordings, path.resolve('E:\\旧录像'));
  assert.equal(legacy.sounds, path.join(root, '试音录音'));
  assert.equal(legacy.screenshots, path.join(root, '记账截图'));
  assert.equal(legacy.uniformRecordings, false);
});

test('choosing a unified root moves future subfolders without requiring old files to move', () => {
  const folders = M.storageFolders({
    settings: {
      storage: { root: 'D:\\轻场文件' },
      recording: { folder: 'C:\\旧录像' }
    }
  });
  assert.equal(folders.root, path.resolve('D:\\轻场文件'));
  assert.equal(folders.recordings, path.join(path.resolve('D:\\轻场文件'), '对局录像'));
  assert.equal(folders.sounds, path.join(path.resolve('D:\\轻场文件'), '试音录音'));
  assert.equal(folders.screenshots, path.join(path.resolve('D:\\轻场文件'), '记账截图'));
  assert.equal(folders.uniformRecordings, true);
});

test('recording cleanup separates age ranges, undated files and currently protected files', () => {
  const now = Date.parse('2026-11-20T12:00:00.000Z');
  const recordings = [
    { id: 'old', path: 'D:\\录像\\old.mp4', createdAt: '2026-10-01T00:00:00.000Z' },
    { id: 'new', path: 'D:\\录像\\new.mp4', createdAt: '2026-11-19T00:00:00.000Z' },
    { id: 'unknown', path: 'D:\\录像\\unknown.mp4', createdAt: '' },
    { id: 'active', path: 'D:\\录像\\active.mp4', createdAt: '2026-09-01T00:00:00.000Z' }
  ];
  const old = M.recordingCandidates(recordings, '30d', { now, protectedPaths: ['D:\\录像\\active.mp4'] });
  assert.deepEqual(old.map(item => item.id), ['old']);
  const all = M.recordingCandidates(recordings, 'all', { now, protectedPaths: ['D:\\录像\\active.mp4'] });
  assert.deepEqual(all.map(item => item.id), ['old', 'new', 'unknown']);
});

test('small thresholds can be injected for isolated auto-cleanup tests', () => {
  assert.deepEqual(M.resolveLimits({ QINGCHANG_STORAGE_LIMIT_BYTES: '120000', QINGCHANG_STORAGE_TARGET_BYTES: '80000' }), {
    autoLimitBytes: 120000,
    autoTargetBytes: 80000
  });
  assert.equal(M.resolveLimits({}).autoLimitBytes, M.DEFAULT_AUTO_LIMIT_BYTES);
  assert.equal(M.resolveLimits({}).autoTargetBytes, M.DEFAULT_AUTO_TARGET_BYTES);
});

test('limit blockers explain pending screenshots, recordings and C-drive temp files', () => {
  const blockers = M.cleanupLimitBlockers({
    pendingScreenshotBytes: 10,
    recordingBytes: 20,
    tempBytes: 30,
    otherManagedBytes: 0
  });
  assert.deepEqual(blockers.map(item => item.key), ['pending-screenshots', 'recordings', 'temp']);
  assert.match(blockers[0].label, /待核对的截图/);
});
