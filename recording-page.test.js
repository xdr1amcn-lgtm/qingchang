const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('./recording-model');
globalThis.QingchangRecordingModel = M;
globalThis.QingchangShortcutModel = require('./shortcut-model');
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

test('idle page keeps settings in one summary line and gives the recording list the full width', () => {
  const html = P.render(state, { status: menuState() });
  assert.match(html, /已找到三角洲行动/);
  assert.doesNotMatch(html, /GAME CAPTURE/);
  assert.match(html, /data-act="recording-start"/);
  assert.match(html, /class="recording-highlight-handoff"/);
  assert.match(html, /高光剪辑 · 自动挑出击杀与灭队/);
  assert.match(html, /自动剔除助攻和小兵；支持轻场录屏、N 卡即时回放与 OBS 录像，不会修改原文件/);
  assert.match(html, /data-act="recording-subpage" data-subpage="highlight">进入高光剪辑<\/button>/);
  assert.match(html, /快捷键 <span class="qc-hotkey-badge"><kbd class="qc-kbd">Ctrl<\/kbd><i aria-hidden="true">\+<\/i><kbd class="qc-kbd">Alt<\/kbd><i aria-hidden="true">\+<\/i><kbd class="qc-kbd">R<\/kbd><\/span>/);
  assert.match(html, /data-act="recording-toggle-settings"/);
  assert.match(html, /省空间 1080p·30帧/);
  assert.match(html, /游戏音开 · 麦克风关 · 存至 D:\/录像\/轻场对局/);
  assert.match(html, /data-recording-settings-collapse aria-hidden="true"/);
  assert.doesNotMatch(html, /class="recording-columns"/);
  assert.doesNotMatch(html, /与下一行组合成六档画质/);
  assert.match(html, /录像保存到“文件存储”里的“对局录像”文件夹/);
  assert.match(html, /data-act="recording-open-folder"/);
  assert.match(html, /data-act="recording-choose-folder"/);
  assert.match(html, /data-recording-setting="autoWithStream"/);
  assert.match(html, /开播计时时自动开始录屏，下播时自动保存/);
  assert.equal((html.match(/D:\/录像\/轻场对局/g) || []).length, 1);
  assert.doesNotMatch(html, /保存到：/);
});

test('three primary presets and three more presets cover all six existing quality ids', () => {
  const sixty = P.render(state, { status: menuState('idle', { settings: M.normalizeSettings({quality:'1080p60'}) }), settingsOpen:true });
  assert.equal((sixty.match(/data-recording-setting="quality"/g) || []).length, 6);
  for (const id of M.PRESETS.map(item => item.id)) assert.match(sixty, new RegExp(`value="${id}"`));
  assert.match(sixty, /recording-quality-card is-selected[\s\S]*value="1080p60" checked/);
  assert.match(sixty, />省空间<\/b><small>1080p · 30帧/);
  assert.match(sixty, />推荐流畅<\/b><small>1080p · 60帧/);
  assert.match(sixty, />高清<\/b><small>2K · 60帧/);
  assert.match(sixty, /data-act="recording-toggle-more-quality"/);
  assert.match(sixty, /720p · 30帧/);
  assert.match(sixty, /720p · 60帧/);
  assert.match(sixty, /2K · 30帧/);
});

test('a legacy quality preset reopens the more-quality section and exposes the selected card', () => {
  const html = P.render(state, {
    status: menuState('idle', { settings: M.normalizeSettings({quality:'720p60'}) }),
    settingsOpen:true
  });
  assert.match(html, /data-recording-more-quality aria-hidden="false"/);
  assert.match(html, /data-recording-more-quality[^>]*class="qc-collapse is-open"|class="qc-collapse is-open"[^>]*data-recording-more-quality/);
  assert.match(html, /recording-quality-card is-selected[\s\S]*value="720p60" checked/);
  assert.match(html, /自定义画质|小体积高刷 720p·60帧/);
});

test('automatic quality reduction is visible and can still be overridden', () => {
  const html = P.render(state, {
    status: menuState('idle', { settings: M.normalizeSettings({ quality:'1080p30', autoAdjustedFrom:'1080p60' }) })
  });
  assert.match(html, /上次录制电脑吃力，已自动调到 1080p 30 帧/);
  assert.match(html, /你仍可以手动改回更高画质/);
  assert.match(html, /value="1080p60"/);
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
  assert.match(recording, /data-act="recording-toggle-settings" aria-expanded="false" disabled/);
  assert.match(recording, /录制中已收起设置/);
  assert.match(recording, /data-recording-settings-collapse aria-hidden="true"/);
  const saving = P.render(state, { status: menuState('saving', { elapsedMs: 90000, saveProgress: { percent: 42 } }) });
  assert.match(saving, /正在保存录像/);
  assert.match(saving, /<progress max="100" value="42" aria-label="保存进度"><\/progress><span>42%<\/span>/);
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
  assert.match(saved, /data-act="recording-highlight" data-id="saved-1"[^>]*>提取本局高光<\/button>/);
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
  assert.match(html, /data-act="recording-highlight" data-id="r1" title="自动识别本段录像中的击杀与灭队，不修改原文件"[^>]*>提取高光<\/button>/);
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

test('saved duration warning stays visible in the recording list after the top status is gone', () => {
  const warning = '这段录像的画面只有 0 分 3 秒，但实际录了 3 分 16 秒，回看时会不完整。排查文件已保留在：D:/录像/排查';
  const record = M.normalizeRecording({
    id: 'warned', fileName: '三角洲行动_2026-11-27_01-46-04.mp4', path: 'D:/录像/三角洲行动_2026-11-27_01-46-04.mp4',
    createdAt: '2026-11-27T01:46:04.000Z', durationMs: 3507, width: 1578, height: 850, fps: 50.4, fileSize: 4765988, hasAudio: true, warning
  });
  const html = P.render(state, {status:menuState('idle', {recordings:[record]})});
  assert.match(html, /class="recording-file-warning" role="status">这段录像的画面只有 0 分 3 秒/);
  assert.match(html, /<strong>3 秒<\/strong>/);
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
  assert.match(html, /不会再回退到 GDI 或 CPU 软件编码/);
  assert.match(html, /WASAPI/);
  assert.match(html, /FFmpeg 只负责合并音轨/);
  assert.match(html, /不需要安装 OBS/);
  assert.doesNotMatch(html, /MediaRecorder|Windows Graphics Capture 与 Media Foundation/);
});

test('recording scope defaults to the game window and exposes an Apple-style two-choice control', () => {
  const html = P.render(state, { status: menuState('idle'), settingsOpen:true });
  assert.equal((html.match(/data-recording-setting="captureScope"/g) || []).length, 2);
  assert.match(html, /value="window" checked/);
  assert.match(html, /value="monitor"/);
  assert.match(html, /仅录游戏窗口（推荐）/);
  assert.match(html, /录整个显示器（兼容兜底）/);
  assert.match(html, /游戏窗口 · 2560×1440 · 游戏音开/);
  assert.doesNotMatch(html, /recording-scope-warning/);
});

test('monitor fallback keeps capture available without a game window and shows the exact privacy warning', () => {
  const monitor = M.normalizeSettings({ captureScope:'monitor' });
  const html = P.render(state, {
    status: menuState('idle', {
      settings: monitor,
      recordingWindow: { found:false, message:'没有找到三角洲游戏窗口。' }
    }),
    settingsOpen:true
  });
  assert.match(html, /准备录制整个显示器/);
  assert.match(html, /data-act="recording-start">开始录制<\/button>/);
  assert.match(html, /整个显示器 · 开录时按鼠标所在屏幕确定范围 · 游戏音开/);
  assert.match(html, /value="monitor" checked/);
  assert.match(html, /class="recording-scope-warning" role="status"/);
  assert.match(html, /兼容兜底模式/);
  assert.match(html, /会录制鼠标所在整个显示器，切出游戏时会录到桌面内容；建议在游戏屏幕内按快捷键开录，仅在游戏窗口录不到或全屏不兼容时切换使用。/);
  assert.match(html, /始终使用纯显卡捕获与编码/);
  assert.match(html, /不会再回退到 GDI 或 CPU 软件编码/);
});

test('a recording whose sound failed keeps the recovery action and progress visible', () => {
  const record = M.normalizeRecording({
    id: 'recover-1',
    fileName: '声音待恢复.mp4',
    path: 'D:/录像/声音待恢复.mp4',
    audioPending: true,
    hasAudio: false
  });
  const idle = P.render(state, {status:menuState('saved', {recordings:[record]})});
  assert.match(idle, /<b>声音待恢复<\/b><span>这段录像的声音没保存上，点这里找回来。<\/span>/);
  assert.match(idle, /data-act="recording-recover" data-id="recover-1"[^>]*>恢复声音<\/button>/);
  const recovering = P.render(state, {status:menuState('saved', {recordings:[record], recovery:{id:'recover-1',percent:63}})});
  assert.match(recovering, /<progress max="100" value="63"><\/progress><span>63%<\/span>/);
  assert.match(recovering, /data-act="recording-recover" data-id="recover-1" disabled>恢复声音<\/button>/);
});

test('a minimized or unreliable game window never displays its placeholder dimensions', () => {
  for (const flags of [{minimized: true}, {sizeReliable: false}]) {
    const recordingWindow = {found: true, width: 160, height: 28, ...flags};
    const html = P.render(state, {status: menuState('idle', {recordingWindow})});
    assert.match(html, /游戏窗口已最小化 · 切回游戏后按原分辨率录制/);
    assert.match(html, /<small>游戏窗口已最小化 · 游戏音开/);
    assert.doesNotMatch(html, /160×28/);
  }
  const restored = P.render(state, {status: menuState('idle', {
    recordingWindow: {found: true, minimized: false, sizeReliable: true, width: 2560, height: 1440}
  })});
  assert.match(restored, /2560×1440/);
  assert.doesNotMatch(restored, /游戏窗口已最小化/);
});
