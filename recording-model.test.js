const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('./recording-model');

test('recording quality presets expose six choices and default to 1080p30', () => {
  assert.deepEqual(M.PRESETS.map(item => item.id), ['720p30', '720p60', '1080p30', '1080p60', '1440p30', '1440p60']);
  assert.equal(M.DEFAULT_QUALITY, '1080p30');
  assert.deepEqual(M.PRESETS.filter(item => item.fps === 60).map(item => item.id), ['720p60', '1080p60', '1440p60']);
  assert.equal(M.normalizeSettings({ quality: 'bad' }).quality, '1080p30');
  assert.equal(M.normalizeSettings({ microphone: true }).microphone, true);
  assert.equal(M.normalizeSettings({ autoWithStream: true }).autoWithStream, true);
  assert.equal(M.normalizeSettings({}).autoWithStream, false);
  assert.equal(M.normalizeSettings({}).captureScope, 'window');
  assert.equal(M.normalizeSettings({ captureScope:'monitor' }).captureScope, 'monitor');
  assert.equal(M.normalizeSettings({ captureScope:'desktop' }).captureScope, 'window');
  assert.equal(M.normalizeSettings({ autoAdjustedFrom:'1080p60' }).autoAdjustedFrom,'1080p60');
  assert.equal(M.nextQuality('1440p60'),'1440p30');
  assert.equal(M.nextQuality('1440p30'),'1080p60');
  assert.equal(M.nextQuality('1080p60'),'1080p30');
  assert.equal(M.nextQuality('1080p30'),'720p30');
  assert.equal(M.nextQuality('720p30'),'720p30');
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
    { id: 'newer', path: 'C:/录像/新.mp4', createdAt: '2026-11-19T10:00:00.000Z', videoStartedAt: '2026-11-19T09:00:00.000Z', sessionId: 'stream-1', width: 2560, height: 1440, fps: 59.5, captureScope:'monitor', fileSize: 1024, hasAudio: true },
    { id: 'bad' }
  ]);
  assert.deepEqual(list.map(item => item.id), ['newer', 'older']);
  assert.equal(list[0].width, 2560);
  assert.equal(list[0].fps, 59.5);
  assert.equal(list[0].hasAudio, true);
  assert.equal(list[0].videoStartedAt, '2026-11-19T09:00:00.000Z');
  assert.equal(list[0].sessionId, 'stream-1');
  assert.equal(list[0].captureScope, 'monitor');
  assert.equal(list[1].captureScope, 'window');
});

test('status labels distinguish a failed recording from an idle recorder', () => {
  assert.equal(M.statusLabel({ phase: 'error' }), '录制失败');
  assert.equal(M.statusLabel({ phase: 'idle' }), '准备录制');
});

test('active recording timer, save progress and metrics patch the mounted page without rebuilding the video viewer', () => {
  const recording = {
    phase: 'recording', elapsedMs: 1000, message: '', metrics: { encoded: 30 },
    recordings: [{ id: 'video-1', path: 'C:/录像/一局.mp4' }], warning: null
  };
  assert.equal(M.shouldPatchRecordingStatus(recording, {
    ...recording, elapsedMs: 1500, metrics: { encoded: 60 }
  }), true);
  assert.equal(M.shouldPatchRecordingStatus(recording, {
    ...recording, warning: { code: 'frozen', message: '画面停住' }
  }), false);
  assert.equal(M.shouldPatchRecordingStatus(recording, {
    ...recording, recordings: [...recording.recordings, { id: 'video-2' }]
  }), false);
  assert.equal(M.shouldPatchRecordingStatus(recording, {
    ...recording, phase: 'saving', saveProgress: { percent: 40 }
  }), false);
  const saving = {...recording, phase: 'saving', saveProgress: { percent: 20 }, message: '正在保存'};
  assert.equal(M.shouldPatchRecordingStatus(saving, {
    ...saving, elapsedMs: 2000, saveProgress: { percent: 45 }, message: '正在合并声音'
  }), true);
});

test('duration mismatch uses the requested two percent limit', () => {
  assert.deepEqual(M.durationMismatch({ wallMs: 180000, videoMs: 176400 }), { mismatch: false, diffMs: 3600, limitMs: 3600 });
  assert.equal(M.durationMismatch({ wallMs: 180000, videoMs: 176300 }).mismatch, true);
  assert.deepEqual(M.durationMismatch({ wallMs: 20000, videoMs: 19600 }), { mismatch: false, diffMs: 400, limitMs: 400 });
  assert.equal(M.durationMismatch({ wallMs: 20000, videoMs: 19500 }).mismatch, true);
  assert.equal(M.durationMismatch({ wallMs: 180000, videoMs: 3470 }).mismatch, true);
  assert.equal(M.durationMismatch({ wallMs: 0, videoMs: 3470 }).mismatch, false);
  assert.equal(M.durationMismatch({ wallMs: 180000, videoMs: 0 }).mismatch, false);
});
