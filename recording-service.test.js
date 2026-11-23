const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const M = require('./recording-model');
const { createRecordingService, selectDeltaNativeWindow, selectDeltaSource } = require('./recording-service');

test('window selection ignores large desktop windows and binds only the Delta game process', () => {
  const sources = [
    { id: 'window:100:0', name: 'Remote connections | ChatGPT Learn - Microsoft Edge' },
    { id: 'window:200:0', name: '三角洲行动' }
  ];
  const native = [
    { handle: 100, title: 'Remote connections | ChatGPT Learn - Microsoft Edge', processName: 'msedge.exe', rect: { width: 2560, height: 1440 } },
    { handle: 200, title: '三角洲行动', processName: 'DeltaForceClient-Win64-Shipping.exe', rect: { width: 1920, height: 1080 } }
  ];
  const selected = selectDeltaSource(sources, native);
  assert.equal(selected.source.id, 'window:200:0');
  assert.equal(selected.info.processName, 'DeltaForceClient-Win64-Shipping.exe');
  assert.equal(selectDeltaSource([sources[0]], native), null);
});

test('Delta launcher is not accepted as the game window', () => {
  const source = { id: 'window:300:0', name: '三角洲行动' };
  const native = [{ handle: 300, title: '三角洲行动', processName: 'delta_force_launcher.exe', rect: { width: 1600, height: 900 } }];
  assert.equal(selectDeltaSource([source], native), null);
});

test('system error dialogs with Delta Force in the title are not accepted as the game window', () => {
  const selected = selectDeltaNativeWindow([
    {
      handle: 350,
      title: 'Delta Force recording acceptance: electron.exe - 应用程序错误',
      processName: 'csrss.exe',
      rect: { width: 538, height: 215 }
    }
  ]);
  assert.equal(selected, null);
});

test('missing-window detection keeps the Chinese hint in recording status', async () => {
  const service = createRecordingService({
    app: { getPath: () => 'C:\\Videos' },
    getSettings: () => M.DEFAULT_SETTINGS,
    getRecordings: () => [],
    windowProvider: async () => [],
    testWindowTitle: 'Delta Force capture acceptance'
  });
  const detected = await service.detectWindow();
  assert.equal(detected.found, false);
  assert.match(detected.message, /没有找到本次录屏验收窗口/);
  assert.equal(service.status().recordingWindow.found, false);
  assert.match(service.status().recordingWindow.message, /没有找到本次录屏验收窗口/);
});

test('a titleless Delta game process can still be selected by process name', () => {
  const selected = selectDeltaNativeWindow([
    {
      handle: 401,
      title: '',
      processName: 'DeltaForceClient-Win64-Shipping.exe',
      rect: { width: 2560, height: 1440 }
    }
  ]);
  assert.equal(selected.handle, 401);
});

test('a titleless game window is rejected with a retry hint instead of capturing the desktop', async () => {
  const service = createRecordingService({
    app: { getPath: () => 'C:\\Videos' },
    getSettings: () => M.DEFAULT_SETTINGS,
    getRecordings: () => [],
    windowProvider: async () => [{
      handle: 402,
      title: '',
      processName: 'DeltaForceClient-Win64-Shipping.exe',
      rect: { width: 2560, height: 1440 }
    }]
  });
  const detected = await service.detectWindow();
  assert.equal(detected.found, false);
  assert.equal(detected.processName, 'DeltaForceClient-Win64-Shipping.exe');
  assert.match(detected.message, /没有可录制的游戏窗口/);
  assert.match(detected.message, /无边框模式/);
  assert.match(detected.message, /重新检测/);
});

test('recording work files stay on the selected save drive instead of the system temp drive', () => {
  const directory = 'D:\\轻场文件\\对局录像';
  const service = createRecordingService({
    app: { getPath: name => name === 'temp' ? 'C:\\Users\\Administrator\\AppData\\Local\\Temp' : 'C:\\Videos' },
    getSettings: () => M.DEFAULT_SETTINGS,
    getRecordings: () => [],
    getStorageFolders: () => ({ root: 'D:\\轻场文件', recordings: directory })
  });
  assert.equal(service.status().folder, path.resolve(directory));
  const paths = service._test.workPaths(directory);
  assert.ok(paths.work.startsWith(path.join(path.resolve(directory), '.轻场临时')));
  assert.equal(paths.work.startsWith('C:'), false);
});

test('the recording backend reports WGC and never falls back to the desktop', () => {
  const service = createRecordingService({
    app: { getPath: () => 'C:\\Videos' },
    getSettings: () => M.DEFAULT_SETTINGS,
    getRecordings: () => []
  });
  const status = service.status();
  assert.equal(status.backend.id, 'wcap-wasapi-ffmpeg');
  assert.match(status.backend.label, /Windows Graphics Capture/);
  assert.match(status.backend.label, /WASAPI/);
  assert.doesNotMatch(status.backend.label, /GDI|PrintWindow/);
});

test('WGC config records only the game client area, stays silent, and avoids global shortcut conflicts', () => {
  const service = createRecordingService({
    app: { getPath: () => 'C:\\Videos' },
    getSettings: () => M.DEFAULT_SETTINGS,
    getRecordings: () => []
  });
  const ini = service._test.wcapIni({ folder: 'D:\\录像\\轻场对局', width: 1920, height: 1080, fps: 30, bitrate: 12000000 });
  assert.match(ini, /OutputFolder=D:\\录像\\轻场对局/);
  assert.match(ini, /OnlyClientArea=1/);
  assert.match(ini, /CaptureAudio=0/);
  assert.match(ini, /VideoMaxWidth=1920/);
  assert.match(ini, /VideoMaxHeight=1080/);
  assert.match(ini, /VideoMaxFramerate=30/);
  assert.match(ini, /VideoBitrate=12000/);
  assert.match(ini, /ShortcutMonitor=0/);
  assert.match(ini, /ShortcutWindow=0/);
  assert.equal(ini.charCodeAt(0), 0xfeff);
});

test('window capture uses the client area instead of the outer frame', async () => {
  const service = createRecordingService({
    app: { getPath: () => 'C:\\Videos' },
    getSettings: () => M.DEFAULT_SETTINGS,
    getRecordings: () => [],
    windowProvider: async () => [{
      handle: 405,
      title: 'Delta Force capture acceptance',
      processName: 'powershell.exe',
      rect: { x: 64, y: 32, width: 1920, height: 1080 },
      clientRect: { x: 72, y: 63, width: 1904, height: 1041 }
    }],
    testWindowTitle: 'Delta Force capture acceptance'
  });
  const detected = await service.detectWindow();
  assert.equal(detected.width, 1904);
  assert.equal(detected.height, 1041);
  assert.deepEqual(detected.captureRect, { x: 72, y: 63, width: 1904, height: 1041 });
});

test('the real Delta title keeps significant trailing spaces for exact capture diagnostics', async () => {
  const service = createRecordingService({
    app: { getPath: () => 'C:\\Videos' },
    getSettings: () => M.DEFAULT_SETTINGS,
    getRecordings: () => [],
    windowProvider: async () => [{
      handle: 406,
      title: '三角洲行动  ',
      processName: 'DeltaForceClient-Win64-Shipping.exe',
      rect: { width: 2560, height: 1440 },
      clientRect: { width: 2560, height: 1440 }
    }]
  });
  const detected = await service.detectWindow();
  assert.equal(detected.found, true);
  assert.equal(detected.windowTitle, '三角洲行动  ');
});

test('sound acknowledgment survives unrelated settings changes and resets when audio capture changes', async () => {
  let saved = M.normalizeSettings({ gameSound: true, audioAcknowledged: true });
  const service = createRecordingService({
    app: { getPath: () => 'C:\\Videos' },
    getSettings: () => saved,
    saveSettings: async next => { saved = next; },
    getRecordings: () => []
  });
  await service.updateSettings({ quality: '1080p60' });
  assert.equal(saved.quality, '1080p60');
  assert.equal(saved.audioAcknowledged, true);
  await service.updateSettings({ microphone: true });
  assert.equal(saved.audioAcknowledged, false);
});

test('deleting one recording moves only that file to recycle bin and keeps the rest in the list', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-delete-'));
  const first = path.join(directory, '第一条.mp4');
  const second = path.join(directory, '第二条.mp4');
  fs.writeFileSync(first, 'one');
  fs.writeFileSync(second, 'two');
  let records = [
    { ...M.normalizeRecording({ id: 'first', fileName: '第一条.mp4', path: first }), createdAt: '2026-11-19T10:00:00.000Z' },
    { ...M.normalizeRecording({ id: 'second', fileName: '第二条.mp4', path: second }), createdAt: '2026-11-19T09:00:00.000Z' }
  ];
  const recycled = [];
  const service = createRecordingService({
    app: { getPath: () => directory },
    getSettings: () => M.DEFAULT_SETTINGS,
    getRecordings: () => records,
    persistRecordings: next => { records = next; },
    recycleFile: async file => { recycled.push(file); fs.rmSync(file); }
  });
  const result = await service.remove('first');
  assert.equal(result.ok, true);
  assert.deepEqual(recycled, [first]);
  assert.deepEqual(records.map(item => item.id), ['second']);
  assert.equal(fs.existsSync(first), false);
  assert.equal(fs.existsSync(second), true);
});

test('a recording already removed outside Lightfield is only removed from the list', async () => {
  let records = [{ ...M.normalizeRecording({ id: 'missing', fileName: '已移走.mp4', path: path.join(os.tmpdir(), 'missing-qingchang.mp4') }) }];
  let recycled = false;
  const service = createRecordingService({
    app: { getPath: () => os.tmpdir() },
    getSettings: () => M.DEFAULT_SETTINGS,
    getRecordings: () => records,
    persistRecordings: next => { records = next; },
    recycleFile: async () => { recycled = true; }
  });
  const result = await service.remove('missing');
  assert.equal(result.ok, true);
  assert.equal(result.mode, 'missing');
  assert.equal(recycled, false);
  assert.deepEqual(records, []);
});

test('recycle failure keeps the recording record instead of pretending deletion succeeded', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-delete-fail-'));
  const file = path.join(directory, '保留.mp4');
  fs.writeFileSync(file, 'one');
  let records = [{ ...M.normalizeRecording({ id: 'keep', fileName: '保留.mp4', path: file }) }];
  const service = createRecordingService({
    app: { getPath: () => directory },
    getSettings: () => M.DEFAULT_SETTINGS,
    getRecordings: () => records,
    persistRecordings: next => { records = next; },
    recycleFile: async () => { throw new Error('shell rejected'); }
  });
  await assert.rejects(() => service.remove('keep'), /没有移到回收站/);
  assert.deepEqual(records.map(item => item.id), ['keep']);
  assert.equal(fs.existsSync(file), true);
});

test('recycle failure explains why a locked file was kept', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-delete-locked-'));
  const file = path.join(directory, '占用中.mp4');
  fs.writeFileSync(file, 'one');
  let records = [{ ...M.normalizeRecording({ id: 'locked', fileName: '占用中.mp4', path: file }) }];
  const service = createRecordingService({
    app: { getPath: () => directory },
    getSettings: () => M.DEFAULT_SETTINGS,
    getRecordings: () => records,
    persistRecordings: next => { records = next; },
    recycleFile: async () => {
      const error = new Error('Command failed');
      error.stderr = '文件正由另一进程使用，因此该进程无法访问此文件。';
      throw error;
    }
  });
  await assert.rejects(
    () => service.remove('locked'),
    /没有移到回收站：文件正在被其他程序占用/
  );
  assert.deepEqual(records.map(item => item.id), ['locked']);
  assert.equal(fs.existsSync(file), true);
});
