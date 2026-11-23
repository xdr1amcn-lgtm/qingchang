const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('./recording-model');

test('recording quality presets expose six choices and default to 1080p30', () => {
  assert.deepEqual(M.PRESETS.map(item => item.id), ['720p30', '720p60', '1080p30', '1080p60', '1440p30', '1440p60']);
  assert.equal(M.DEFAULT_QUALITY, '1080p30');
  assert.deepEqual(M.PRESETS.filter(item => item.fps === 60).map(item => item.id), ['720p60', '1080p60', '1440p60']);
  assert.equal(M.normalizeSettings({ quality: 'bad' }).quality, '1080p30');
  assert.equal(M.normalizeSettings({ microphone: true }).microphone, true);
});

test('target size keeps aspect ratio, uses even dimensions, and never upscales the game window', () => {
  assert.deepEqual(M.targetSize(2560, 1440, '1080p30'), { width: 1920, height: 1080, fps: 30, bitrate: 12000000, presetId: '1080p30' });
  assert.deepEqual(M.targetSize(1600, 900, '1440p60'), { width: 1600, height: 900, fps: 60, bitrate: 28000000, presetId: '1440p60' });
  assert.deepEqual(M.targetSize(1279, 719, '720p30'), { width: 1278, height: 718, fps: 30, bitrate: 6000000, presetId: '720p30' });
  assert.deepEqual(M.targetSize(1280, 720, '1440p30'), { width: 1280, height: 720, fps: 30, bitrate: 20000000, presetId: '1440p30' });
});

test('file names are timestamped, removable, and safe for Chinese save folders', () => {
  const date = new Date(2026, 10, 19, 21, 14, 5);
  assert.equal(M.fileName(date, '三角洲行动'), '三角洲行动_2026-11-19_21-14-05.mp4');
  assert.equal(M.safeBaseName('a/b:c*delta?'), 'a_b_c_delta_');
  assert.equal(M.qualityLabel({ width: 1920, height: 1080, fps: 59.94, presetId: '1080p60' }), '1920×1080 · 59.9 帧');
  assert.equal(M.qualityLabel({ width: 0, height: 0, presetId: '720p30' }), '720p · 30 帧');
});

test('recording records normalize and sort newest first without losing actual media specs', () => {
  const list = M.normalizeRecordingList([
    { id: 'older', path: 'C:/录像/旧.mp4', createdAt: '2026-11-18T10:00:00.000Z', width: 1280, height: 720, fps: 30 },
    { id: 'newer', path: 'C:/录像/新.mp4', createdAt: '2026-11-19T10:00:00.000Z', width: 2560, height: 1440, fps: 59.5, fileSize: 1024, hasAudio: true },
    { id: 'bad' }
  ]);
  assert.deepEqual(list.map(item => item.id), ['newer', 'older']);
  assert.equal(list[0].width, 2560);
  assert.equal(list[0].fps, 59.5);
  assert.equal(list[0].hasAudio, true);
});

test('status labels distinguish a failed recording from an idle recorder', () => {
  assert.equal(M.statusLabel({ phase: 'error' }), '录制失败');
  assert.equal(M.statusLabel({ phase: 'idle' }), '准备录制');
});
