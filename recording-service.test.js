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
  assert.match(paths.system, /\.system\.aac$/);
  assert.match(paths.microphone, /\.microphone\.aac$/);
});

test('three-hour disk estimate includes video and both AAC streams', () => {
  const service = createRecordingService({
    app: { getPath: () => 'C:\\Videos' },
    getSettings: () => M.DEFAULT_SETTINGS,
    getRecordings: () => [],
    autoRecover: false
  });
  const result = service._test.checkDisk('C:\\Videos', M.preset('1080p30'));
  assert.ok(result.required > 16 * 1024 ** 3);
  assert.ok(result.hours === null || result.hours >= 0);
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
  assert.match(ini, /HardwarePreferIntegrated=0/);
  assert.match(ini, /ShortcutMonitor=0/);
  assert.match(ini, /ShortcutWindow=0/);
  assert.equal(ini.charCodeAt(0), 0xfeff);
  const integrated = service._test.wcapIni({ folder:'D:\\录像',width:1920,height:1080,fps:30,bitrate:12000000,preferIntegrated:true });
  assert.match(integrated, /HardwarePreferIntegrated=1/);
  const monitor = service._test.wcapIni({ folder:'D:\\录像',width:2560,height:1440,fps:60,bitrate:18000000,captureScope:'monitor' });
  assert.match(monitor, /OnlyClientArea=0/);
});

test('monitor fallback resolves the cursor display without requiring a game window', async () => {
  const calls=[];
  const service = createRecordingService({
    app: { getPath: () => 'C:\\Videos' },
    getSettings: () => M.normalizeSettings({captureScope:'monitor'}),
    getRecordings: () => [],
    autoRecover:false,
    nativeRunner: async (action,args) => {
      calls.push({action,args});
      return {found:true,x:-2560,y:0,width:2560,height:1440,cursorX:-1200,cursorY:540,primary:false};
    }
  });
  const monitor = await service.detectMonitor();
  assert.equal(calls.length,1);
  assert.equal(calls[0].action,'monitor-at-cursor');
  assert.equal(monitor.found,true);
  assert.equal(monitor.handle,0);
  assert.equal(monitor.captureScope,'monitor');
  assert.equal(monitor.width,2560);
  assert.equal(monitor.height,1440);
  assert.deepEqual(monitor.captureRect,{x:-2560,y:0,width:2560,height:1440});
  assert.equal(service.status().captureScope,'monitor');
});

test('startup stderr is never throttled while active recording still gets a one-second cadence', () => {
  const service = createRecordingService({
    app: { getPath: () => 'C:\\Videos' },
    getSettings: () => M.DEFAULT_SETTINGS,
    getRecordings: () => [],
    autoRecover:false
  });
  assert.equal(service._test.shouldEmitWcapDiagnostic('starting',1001,1000,1000),true);
  assert.equal(service._test.shouldEmitWcapDiagnostic('starting',1000,1000,1000),true);
  assert.equal(service._test.shouldEmitWcapDiagnostic('recording',1500,1000,1000),false);
  assert.equal(service._test.shouldEmitWcapDiagnostic('recording',2000,1000,1000),true);
});

test('failed Wcap attempts persist a redacted rolling recording.log before cleanup', () => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'qingchang-wcap-failure-'));
  const work=path.join(root,'work');
  const userData=path.join(root,'user-data');
  fs.mkdirSync(work,{recursive:true});
  const service=createRecordingService({
    app:{getPath:()=>root},
    getSettings:()=>M.DEFAULT_SETTINGS,
    getRecordings:()=>[],
    autoRecover:false
  });
  for(let index=0;index<3;index+=1){
    fs.writeFileSync(path.join(work,'recording.log'),[
      `attempt=${index}`,
      'Cannot start D3D device',
      'C:\\Users\\Alice\\AppData\\Roaming\\轻场\\data.json',
      'token=super-secret'
    ].join('\n'));
    service._test.persistRecordingFailureLog(work,userData,{
      exitCode:-1073741819,hardwarePreferIntegrated:index===1,captureScope:'monitor'
    });
  }
  const logs=path.join(userData,'logs');
  const latest=fs.readFileSync(path.join(logs,'recording-last-failure.log'),'utf8');
  const previous=fs.readFileSync(path.join(logs,'recording-last-failure.log.1'),'utf8');
  const oldest=fs.readFileSync(path.join(logs,'recording-last-failure.log.2'),'utf8');
  assert.match(latest,/attempt=2/);
  assert.match(previous,/attempt=1/);
  assert.match(oldest,/attempt=0/);
  assert.match(latest,/Cannot start D3D device/);
  assert.match(latest,/"captureScope":"monitor"/);
  assert.match(latest,/C:\\Users\\<USER>\\/);
  assert.doesNotMatch(latest,/super-secret|Users\\Alice/);
  assert.equal(fs.existsSync(path.join(logs,'recording-last-failure.log.3')),false);
  fs.rmSync(root,{recursive:true,force:true});
});

test('native bridge sends wParam 1 for window capture and wParam 2 for monitor capture', () => {
  const source=fs.readFileSync(path.join(__dirname,'recording-native.ps1'),'utf8');
  assert.match(source,/function Send-WcapHotkey\(\[IntPtr\]\$Wcap,\[int\]\$Hotkey=1\)/);
  assert.match(source,/PostMessageW\(\$Wcap,0x0312,\[IntPtr\]\$Hotkey/);
  assert.match(source,/if \(\$Mode -eq 'monitor'\) \{\s*\$sent=Send-WcapHotkey \$wcap 2\s*\} else \{\s*\$focus=Focus-Window/);
  assert.match(source,/monitor-at-cursor/);
});

test('main process forwards every failed-attempt field into app-runtime logging', () => {
  const source=fs.readFileSync(path.join(__dirname,'main.js'),'utf8');
  assert.match(source,/exitCode:event\?\.exitCode/);
  assert.match(source,/hardwarePreferIntegrated:event\?\.hardwarePreferIntegrated/);
  assert.match(source,/captureScope:event\?\.captureScope/);
  assert.match(source,/wcapErrorLog:event\?\.wcapErrorLog/);
  assert.match(source,/\[\x27recording-error\x27,\x27wcap-stderr\x27,\x27wcap-attempt-failed\x27\]/);
  assert.match(source,/const logMessage=.*wcapErrorLog/);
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

test('chapter planning drops marks after the real video end and clamps chapter bounds', () => {
  const service = createRecordingService({
    app: { getPath: () => 'C:\\Videos' },
    getSettings: () => M.DEFAULT_SETTINGS,
    getRecordings: () => []
  });
  const start = Date.parse('2026-11-27T10:00:00.000Z');
  const clips = [
    { id: 'one', at: new Date(start + 1000).toISOString(), title: '第一条' },
    { id: 'two', at: new Date(start + 4000).toISOString(), title: '第二条' },
    { id: 'late', at: new Date(start + 9000).toISOString(), title: '超出画面' }
  ];
  const plan = service._test.planChapters({ clips, startMs: start, durationMs: 5000 });
  assert.equal(plan.clips.length, 2);
  assert.equal(plan.droppedMarks, 1);
  assert.ok(plan.chapters.length > 0);
  assert.ok(plan.chapters.every(chapter => chapter.endMs <= 5000));
});

test('spoken duration drops empty units and keeps the warning readable', () => {
  const service = createRecordingService({
    app: { getPath: () => 'C:\\Videos' },
    getSettings: () => M.DEFAULT_SETTINGS,
    getRecordings: () => []
  });
  assert.equal(service._test.spokenDuration(3507), '3 秒');
  assert.equal(service._test.spokenDuration(180000), '3 分钟');
  assert.equal(service._test.spokenDuration(196324), '3 分 16 秒');
  assert.equal(service._test.spokenDuration(3900000), '1 小时 5 分');
});

test('failed sound recovery keeps source files and a later click restores the recording', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-recover-'));
  const final = path.join(directory, '对局.mp4');
  const raw = path.join(directory, '.轻场临时', 'work', 'wcap', 'capture.mp4');
  const system = path.join(directory, '对局.system.aac');
  const mic = path.join(directory, '对局.microphone.aac');
  fs.mkdirSync(path.dirname(raw), { recursive: true });
  fs.writeFileSync(final, 'video-without-audio');
  fs.writeFileSync(raw, 'raw-video');
  fs.writeFileSync(system, 'ADTS-system');
  fs.writeFileSync(mic, 'ADTS-microphone');
  let records = [M.normalizeRecording({
    id: 'pending',
    fileName: '对局.mp4',
    path: final,
    createdAt: '2026-11-27T10:00:00.000Z',
    audioPending: true,
    warning: '这段录像的声音没保存上，点「恢复声音」找回来。',
    intermediates: {rawVideo:raw, systemAudio:system, microphone:mic, workDir:path.dirname(path.dirname(raw))}
  })];
  let shouldFail = true;
  const service = createRecordingService({
    app: { getPath: () => directory },
    getSettings: () => M.DEFAULT_SETTINGS,
    getRecordings: () => records,
    persistRecordings: next => { records = next; },
    autoRecover: false,
    muxRunner: async output => {
      if (shouldFail) throw new Error('synthetic ffmpeg failure');
      fs.writeFileSync(output, 'video-with-audio');
      return {ok:true};
    }
  });
  const failed = await service.recover('pending');
  assert.equal(failed.ok, false);
  assert.equal(records[0].audioPending, true);
  assert.equal(fs.existsSync(system), true);
  assert.equal(fs.existsSync(mic), true);

  shouldFail = false;
  const recovered = await service.recover('pending');
  assert.equal(recovered.ok, true);
  assert.equal(records[0].audioPending, false);
  assert.equal(records[0].hasAudio, true);
  assert.equal(fs.existsSync(final), true);
  assert.equal(fs.existsSync(system), false);
  assert.equal(fs.existsSync(mic), false);
  fs.rmSync(directory, {recursive:true, force:true});
});

test('sound mux automatically retries once and reports live progress', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-mux-retry-'));
  const video = path.join(directory, 'capture.mp4');
  const audio = path.join(directory, 'capture.system.aac');
  const output = path.join(directory, 'final.mp4');
  fs.writeFileSync(video, 'raw-video');
  fs.writeFileSync(audio, 'ADTS-audio');
  let attempts = 0;
  const service = createRecordingService({
    app: { getPath: () => directory },
    getSettings: () => M.DEFAULT_SETTINGS,
    getRecordings: () => [],
    autoRecover: false,
    probeAudioDuration: () => 60,
    muxRunner: async (temp, _inputs, progress) => {
      attempts += 1;
      progress({percent:35});
      if (attempts === 1) throw new Error('first attempt failed');
      fs.writeFileSync(temp, 'video-with-audio');
      progress({percent:100});
      return {ok:true};
    }
  });
  const result = await service._test.muxAudio(output, {
    inputs: {video, systemAudio:audio},
    retries: 1,
    workDir: directory
  });
  assert.equal(result.ok, true);
  assert.equal(attempts, 2);
  assert.equal(fs.readFileSync(output, 'utf8'), 'video-with-audio');
  assert.equal(service.status().saveProgress.percent, 100);
  assert.match(fs.readFileSync(path.join(directory,'recording.log'),'utf8'), /录像音画时长检查[\s\S]*audioDurationSeconds/);
  fs.rmSync(directory, {recursive:true, force:true});
});

test('patched WGC source uses fixed cadence, safe buffers, one-second stats and low-latency encoding', () => {
  const root=path.join(__dirname,'vendor','recording','wcap-src');
  const capture=fs.readFileSync(path.join(root,'wcap.c'),'utf8');
  const screen=fs.readFileSync(path.join(root,'wcap_screen_capture.h'),'utf8');
  const encoder=fs.readFileSync(path.join(root,'wcap_encoder.h'),'utf8');
  assert.match(encoder,/ENCODER_VIDEO_BUFFER_COUNT 16/);
  assert.match(screen,/SCREEN_CAPTURE_BUFFER_COUNT 3/);
  assert.match(capture,/ScreenCapture_Create\(&gCapture, &OnCaptureFrame, true\)/);
  assert.match(capture,/STATS \{/);
  assert.match(capture,/gRecordingRepeatedFrames/);
  assert.match(capture,/D3DKMTSetProcessSchedulingPriorityClass/);
  assert.match(capture,/IDXGIDevice_SetGPUThreadPriority/);
  assert.match(capture,/gRecordingFrameStep/);
  assert.match(encoder,/set GOP size to 2 seconds/);
  assert.match(encoder,/LowLatency = \{ \.vt = VT_BOOL, \.boolVal = VARIANT_TRUE \}/);
  assert.match(encoder,/Bframes = \{ \.vt = VT_UI4, \.ulVal = 0 \}/);
  assert.doesNotMatch(encoder,/SendStreamTick/);
});
