const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('./recording-model');
globalThis.QingchangRecordingModel = M;
const P = require('./recording-page');

const state = {
  settings: { recording: M.normalizeSettings(), shortcuts: { recordToggle: 'Control+Alt+R' } },
  recordings: []
};
const menuState = (phase = 'idle', extra = {}) => ({
  phase,
  startedAt: Date.now() - 62000,
  elapsedMs: 62000,
  settings: M.normalizeSettings(),
  folder: 'D:/录像/轻场对局',
  recordingWindow: { found: true, width: 2560, height: 1440, windowTitle: '三角洲行动' },
  recordings: [],
  shortcut: 'Control+Alt+R',
  savedShortcut: 'Control+Alt+R',
  needsAudioConfirm: false,
  message: '',
  reference: { commit: 'aa25ccb806d7a6e1c0bfdcca863aabcd8e9badfa' },
  ...extra
});

test('idle page is a compact capture console with the target, shortcut, and setting-aligned choices', () => {
  const html = P.render(state, { status: menuState() });
  assert.match(html, /已找到三角洲行动/);
  assert.doesNotMatch(html, /GAME CAPTURE/);
  assert.match(html, /data-act="recording-start"/);
  assert.match(html, /快捷键 <kbd>Control\+Alt\+R<\/kbd>/);
  assert.match(html, /role="radiogroup" aria-label="画质"/);
  assert.match(html, /role="radiogroup" aria-label="帧率"/);
  assert.match(html, />720p<\/span>/);
  assert.match(html, />1080p<\/span>/);
  assert.match(html, />2K<\/span>/);
  assert.match(html, />30 帧<\/span>/);
  assert.match(html, />60 帧<\/span>/);
  assert.match(html, /录像保存到“文件存储”里的“对局录像”文件夹/);
  assert.match(html, /data-act="recording-open-folder"/);
  assert.match(html, /data-act="recording-choose-folder"/);
  assert.equal((html.match(/D:\/录像\/轻场对局/g) || []).length, 0);
  assert.doesNotMatch(html, /保存到：/);
});

test('quality choices map both groups to all six existing presets', () => {
  const thirty = P.render(state, { status: menuState('idle', { settings: M.normalizeSettings({quality:'720p30'}) }) });
  assert.match(thirty, /value="720p30" checked/);
  assert.match(thirty, /value="1080p30"/);
  assert.match(thirty, /value="1440p30"/);
  const sixty = P.render(state, { status: menuState('idle', { settings: M.normalizeSettings({quality:'1080p60'}) }) });
  assert.match(sixty, /value="720p60"/);
  assert.match(sixty, /value="1080p60" checked/);
  assert.match(sixty, /value="1440p60"/);
  assert.equal((sixty.match(/data-recording-setting="quality"/g) || []).length, 5);
});

test('missing target places a retry action beside the status and keeps start disabled', () => {
  const html = P.render(state, {
    status: menuState('idle', {
      recordingWindow: { found:false, message:'没有找到三角洲游戏窗口。请先进入游戏。' }
    })
  });
  assert.match(html, /还没有找到三角洲行动<\/span><button class="recording-inline-action" data-act="recording-refresh-window">重新检测<\/button>/);
  assert.match(html, /data-act="recording-start" disabled/);
});

test('recording state highlights the red dot and live timer while saving disables the action', () => {
  const recording = P.render(state, { status: menuState('recording') });
  assert.match(recording, /data-mode="recording"/);
  assert.match(recording, /class="recording-live-lockup"><i class="recording-live-dot"/);
  assert.match(recording, /data-recording-clock>01:02<\/strong>/);
  assert.match(recording, /data-act="recording-stop"/);
  assert.match(recording, /结束并保存/);
  const saving = P.render(state, { status: menuState('saving', { elapsedMs: 90000 }) });
  assert.match(saving, /正在保存…/);
  assert.match(saving, /disabled/);
});

test('saved state shows the finished duration and opens the new recording', () => {
  const saved = P.render(state, {
    status: menuState('saved', {
      elapsedMs: 0,
      lastSaved: {
        id: 'saved-1',
        fileName: '三角洲行动_2026-11-19_21-14-05.mp4',
        path: 'D:/录像/轻场对局/三角洲行动_2026-11-19_21-14-05.mp4',
        url: 'file:///D:/录像/轻场对局/三角洲行动_2026-11-19_21-14-05.mp4',
        durationMs: 1832000,
        width: 1920,
        height: 1080,
        fps: 30
      }
    })
  });
  assert.match(saved, /录像已保存 <em>· 30 分 32 秒<\/em>/);
  assert.match(saved, /data-act="recording-play" data-id="saved-1"[^>]*>播放录像<\/button>/);
  assert.match(saved, /data-act="recording-start"[^>]*>再次录制<\/button>/);
});

test('recent recordings show time, duration, actual media details and play inside the compact viewer', () => {
  const record = M.normalizeRecording({ id: 'r1', fileName: '三角洲行动_2026-11-19_21-14-05_这是一条用于检查超长中文文件名省略布局的录像.mp4', path: 'D:/录像/轻场对局/三角洲行动_2026-11-19_21-14-05_这是一条用于检查超长中文文件名省略布局的录像.mp4', url: 'file:///D:/录像/轻场对局/三角洲行动_2026-11-19_21-14-05_这是一条用于检查超长中文文件名省略布局的录像.mp4', createdAt: '2026-11-19T13:14:05.000Z', durationMs: 1832000, width: 2560, height: 1440, fps: 59.7, presetId: '1440p60', fileSize: 1024 * 1024 * 900, hasAudio: true, hasGameAudio:true });
  const html = P.render(state, { status: menuState('saved', { recordings: [record] }), viewerId: 'r1' });
  assert.match(html, /11月19日 21:14<\/time>/);
  assert.match(html, /<strong>30 分 32 秒<\/strong>/);
  assert.match(html, /<span>2560×1440<\/span><span>59.7 帧<\/span>/);
  assert.match(html, />系统声音<\/span>/);
  assert.match(html, /recording-viewer-video/);
  assert.match(html, /class="recording-file-name" title="三角洲行动_2026-11-19_21-14-05_这是一条用于检查超长中文文件名省略布局的录像\.mp4"/);
  assert.match(html, /data-act="recording-play" data-id="r1"[^>]*>播放<\/button>/);
  assert.match(html, /data-act="recording-remove" data-id="r1"[^>]*>删除<\/button>/);
  assert.match(html, /class="recording-viewer-head"/);
  assert.match(html, /class="recording-viewer-stage"/);
  assert.match(html, /class="recording-viewer-head-actions"><button class="btn sm primary" data-act="recording-close-viewer">关闭<\/button>/);
  assert.doesNotMatch(html, /target="_blank"/);
});

test('missing recordings can only be removed from the list and deletion is disabled while capture is active', () => {
  const missing = M.normalizeRecording({
    id: 'missing-1',
    fileName: '已从文件夹移走的录像.mp4',
    path: 'D:/录像/轻场对局/已从文件夹移走的录像.mp4',
    createdAt: '2026-11-19T10:00:00.000Z',
    missing: true
  });
  const idle = P.render(state, {status:menuState('idle', {recordings:[missing]})});
  assert.match(idle, /data-act="recording-play" data-id="missing-1" disabled>播放<\/button>/);
  assert.match(idle, /data-act="recording-remove" data-id="missing-1"[^>]*>从列表移除<\/button>/);
  const recording = P.render(state, {status:menuState('recording', {recordings:[missing]})});
  assert.match(recording, /data-act="recording-remove" data-id="missing-1" disabled>从列表移除<\/button>/);
});

test('audio disclosure names the switch system sound and explains system-wide capture', () => {
  const html = P.render(state, { status: menuState('idle', { needsAudioConfirm: true }), viewerId: 'r1', viewerError: '录像无法播放' });
  assert.match(html, /<b>系统声音<\/b>/);
  assert.match(html, /data-recording-setting="gameSound" checked/);
  assert.doesNotMatch(html, /游戏声音/);
  assert.match(html, /开启“系统声音”后/);
  assert.match(html, /浏览器、语音、系统提示音/);
  assert.match(html, /数据-act="recording-confirm-audio-start"|data-act="recording-confirm-audio-start"/);
});

test('page keeps capture, audio and FFmpeg explanations inside collapsed technical details', () => {
  const html = P.render(state, {
    status: menuState('idle', {
      backend: { id: 'wcap-wasapi-ffmpeg', label: 'Windows Graphics Capture · WASAPI 系统声音 · FFmpeg 5.1.6 合并', audioIsolation: false }
    })
  });
  assert.match(html, /<details class="recording-tech-details"><summary>录制方式与来源<\/summary>/);
  assert.match(html, /Windows Graphics Capture 只采集游戏窗口/);
  assert.match(html, /不会再回退到 GDI 桌面捕获/);
  assert.match(html, /WASAPI/);
  assert.match(html, /FFmpeg 只负责合并音轨/);
  assert.match(html, /不需要安装 OBS/);
  assert.doesNotMatch(html, /MediaRecorder|Windows Graphics Capture 与 Media Foundation/);
});
