const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function browserModule(file, extra = {}) {
  const sandbox = {
    console,
    structuredClone,
    window: {},
    ...extra
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), sandbox);
  const apiKey = Object.keys(sandbox.window).find(key => /Page$/.test(key)) || Object.keys(sandbox.window).at(-1);
  return { sandbox, api: sandbox.window[apiKey] };
}

function functionBlock(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, `${startMarker} must be followed by ${endMarker}`);
  return source.slice(start, end);
}

test('new-order render resyncs billing visibility and runtime chips only show active tasks', () => {
  const source = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  const renderModal = functionBlock(source, 'function renderModalLayer(', 'function syncOverlayState(');
  assert.match(renderModal, /modalLayer\.innerHTML=accountModalHtml\(\);\s*syncOrderCreateControls\(\);/);
  const syncOrder = functionBlock(source, 'function syncOrderCreateControls()', 'function openCheckpoint(');
  assert.match(syncOrder, /\[data-create-choice="actual"\].*hidden=!actual/);
  assert.match(syncOrder, /\[data-create-basis\].*hidden=modeNone\|\|actual/);

  const runtimeFunction = functionBlock(source, 'function runtimeStatusChips()', 'function heading(');
  const sandbox = {
    state: { stream: { active: false } },
    recordingStatus: { phase: 'idle' },
    duration: () => '01:05',
    QingchangRecordingModel: { formatDuration: () => '00:42' }
  };
  vm.createContext(sandbox);
  vm.runInContext(`${runtimeFunction}; this.renderRuntime=runtimeStatusChips;`, sandbox);
  assert.equal(sandbox.renderRuntime(), '');
  sandbox.state.stream.active = true;
  sandbox.state.stream.startedAt = new Date(Date.now() - 65000).toISOString();
  assert.match(sandbox.renderRuntime(), /正在开播/);
  assert.match(sandbox.renderRuntime(), /data-nav="streamer-home"/);
  sandbox.state.stream.active = false;
  sandbox.recordingStatus = { phase: 'recording', startedAt: Date.now() - 42000 };
  assert.match(sandbox.renderRuntime(), /正在录屏/);
  assert.match(sandbox.renderRuntime(), /data-nav="recording"/);
});

test('account and loadout undo actions use five-second actionable toasts', () => {
  const source = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  const accountEvent = functionBlock(source, 'async function accountEvent(', 'let roleEntering=');
  assert.match(accountEvent, /false,false,5000/);
  assert.match(accountEvent, /label:'撤销'/);
  assert.match(accountEvent, /QingchangAccountActivity\.removeEvent/);

  const deleteLoadout = functionBlock(source, 'async function deleteLoadoutCode(', 'function applyTitleColorPreset(');
  assert.match(deleteLoadout, /false,false,5000/);
  assert.match(deleteLoadout, /label:'撤销'/);
  assert.match(deleteLoadout, /QingchangLoadoutsModel\.restoreCode/);
});

test('performance and frame-repair prefill keep user values and fill the current environment', () => {
  const { api } = browserModule('performance-page.js', {
    window: { QingchangPerformanceReport: {} }
  });
  const draft = {
    pid: 0,
    scene: '',
    resolution: '',
    graphics: ''
  };
  const filled = api.autoPrefillDraft(draft, {
    processes: [
      { pid: 41, name: 'WeGame.exe' },
      { pid: 8848, name: 'DeltaForceClient-Win64-Shipping.exe' }
    ],
    monitor: {
      config: { displayId: 'display-2' },
      displays: [
        { id: 'display-1', label: '1920 × 1080' },
        { id: 'display-2', label: '2560 × 1440' }
      ],
      hardware: { gpu: { name: 'NVIDIA RTX 4070' } }
    },
    viewport: { width: 1280, height: 720, devicePixelRatio: 1.25 }
  });
  assert.deepEqual(structuredClone(filled), {
    pid: 8848,
    scene: '当前游戏画面',
    resolution: '2560 × 1440',
    graphics: 'NVIDIA RTX 4070'
  });

  const edited = api.autoPrefillDraft({ pid: 7, scene: '训练场', resolution: '1920 × 1080', graphics: '低画质' }, {
    processes: [{ pid: 8848, name: 'DeltaForceClient-Win64-Shipping.exe' }],
    optimization: { gpus: ['另一块显卡'] }
  });
  assert.deepEqual(structuredClone(edited), { pid: 7, scene: '训练场', resolution: '1920 × 1080', graphics: '低画质' });
});

test('performance comparison gives a plain-language result and refuses incompatible samples', () => {
  const { api } = browserModule('performance-page.js', {
    window: { QingchangPerformanceReport: {} }
  });
  const improved = api.conclusion({
    warnings: [],
    rows: [
      { key: 'fps', before: 90, after: 102, delta: 12 },
      { key: 'low1', before: 62, after: 70, delta: 8 },
      { key: 'dropRateMax', before: 5, after: 1 }
    ]
  });
  assert.equal(improved.tone, 'better');
  assert.match(improved.title, /提高 12\.0 FPS/);
  assert.match(improved.detail, /1% Low 提高 8\.0 FPS/);

  const incompatible = api.conclusion({
    warnings: ['两次分辨率不同，结果不能直接归因于优化。'],
    rows: []
  });
  assert.equal(incompatible.tone, 'warn');
  assert.match(incompatible.title, /先别下结论/);
});

test('title editor provides six distinct Delta Force color presets and exact-length color arrays', () => {
  const { sandbox } = browserModule('title-fonts-catalog.js');
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'title-editor.js'), 'utf8'), sandbox);
  const presets = vm.runInContext('TITLE_PRESETS', sandbox);
  const presetColors = vm.runInContext('presetColors', sandbox);
  assert.equal(presets.length, 6);
  assert.equal(new Set(presets.map(item => item.id)).size, 6);
  for (const preset of presets) {
    const colors = Array.from(presetColors(preset, 7));
    assert.equal(colors.length, 7);
    assert.ok(colors.every(color => /^#[0-9a-f]{6}$/i.test(color)));
    assert.equal(colors.at(-1), preset.colors.at(-1));
  }
});

test('account undo removes only the event created by the current check-in', () => {
  const activity = require('./account-activity.js');
  const account = {
    loginEvents: [{ id: 'old' }, { id: 'current' }, { id: 'later' }],
    playEvents: [{ id: 'played' }]
  };
  assert.equal(activity.removeEvent(account, 'login', 'current'), true);
  assert.deepEqual(account.loginEvents.map(item => item.id), ['old', 'later']);
  assert.equal(activity.removeEvent(account, 'login', 'missing'), false);
  assert.equal(activity.removeEvent(account, 'login', 'played'), false);
  assert.deepEqual(account.playEvents.map(item => item.id), ['played']);
});

test('loadout undo restores the removed code at its original position', () => {
  const model = require('./loadouts-model.js');
  const state = { loadouts: { weapons: [], codes: [] } };
  model.migrate(state);
  model.addCode(state, { weaponId: 'preset-m7', code: 'M7-FIRST', note: '第一条' }, { idFactory: () => 'code-first' });
  model.addCode(state, { weaponId: 'preset-m7', code: 'M7-SECOND', note: '第二条' }, { idFactory: () => 'code-second' });
  const removed = structuredClone(model.codeById(state, 'code-first'));
  assert.equal(model.removeCode(state, 'code-first').ok, true);
  const restored = model.restoreCode(state, removed, 0);
  assert.equal(restored.ok, true);
  assert.deepEqual(state.loadouts.codes.map(item => item.id), ['code-first', 'code-second']);
  assert.equal(model.restoreCode(state, removed, 0).ok, false);
});

test('stream filter hold button switches to the original preview and restores on release', () => {
  const listeners = new Map();
  const button = {
    disabled: false,
    textContent: '按住看原图',
    classList: {
      toggle(name, up) { this[name] = up; }
    },
    setAttribute(name, value) { this[name] = value; }
  };
  const document = {
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(handler);
    },
    querySelector(selector) { return selector.includes('stream-filter-compare-hold') ? button : null; },
    querySelectorAll() { return []; }
  };
  const { api } = browserModule('stream-filter-page.js', {
    document,
    requestAnimationFrame() { return 1; },
    cancelAnimationFrame() {},
    window: {
      QingchangStreamFilter: {
        normalize: value => value || {},
        signature: () => 'natural',
        fields: [],
        channels: [],
        presets: []
      }
    }
  });
  const state = {
    settings: {
      setup: {
        streamFilter: { preset: 'natural', params: {} }
      }
    }
  };
  const page = api.create({
    api: {},
    getState: () => state,
    save() {},
    repaint() {},
    toast() {}
  });
  assert.match(page.render(), /按住看原图/);
  const event = { preventDefault() {}, target: { closest: selector => selector.includes('stream-filter-compare-hold') ? button : null } };
  for (const handler of listeners.get('pointerdown') || []) handler(event);
  assert.equal(button.classList['is-holding'], true);
  assert.equal(button.textContent, '正在看原图');
  assert.equal(button['aria-pressed'], 'true');
  for (const handler of listeners.get('pointerup') || []) handler(event);
  assert.equal(button.classList['is-holding'], false);
  assert.equal(button.textContent, '按住看原图');
});

test('tools overview exposes four role-specific shortcuts without dimming maintenance tools', () => {
  const { api } = browserModule('tools-page.js');
  const streamer = api.render('主播', {});
  assert.equal((streamer.match(/class="tools-quick-entry"/g) || []).length, 4);
  assert.match(streamer, /id="tools-quick-title">常用工具/);
  assert.match(streamer, /class="tools-entry" data-act="workflow-tool" data-tool="maintenance"/);
  assert.match(streamer, /class="tools-entry" data-act="workflow-tool" data-tool="nvidia"/);
  assert.doesNotMatch(streamer, /is-low-frequency/);
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, 'tools-page.css'), 'utf8'), /is-low-frequency|opacity\s*:\s*\.72/);
  const escort = api.render('打手', {});
  assert.match(escort, /data-tools-role="打手"/);
  assert.equal((escort.match(/class="tools-quick-entry"/g) || []).length, 4);
});

test('avatar page uses semantic classes without legacy inline style attributes', () => {
  const source = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  const avatar = functionBlock(source, 'function renderAvatar()', 'function renderHighlights(');
  assert.match(avatar, /class="avatar-action-row"/);
  assert.doesNotMatch(avatar, /\sstyle="/);
  assert.equal((avatar.match(/\breturn\s+`/g) || []).length, 1);
});

test('settings keeps all five tabs and isolates destructive actions at the bottom', () => {
  const settings = require('./settings-page.js');
  const state = {
    role: '主播',
    demo: false,
    quickEntries: [],
    settings: { shortcuts: {}, quick: {}, streamReview: {} }
  };
  const context = {
    appInfo: { dataPath: 'C:/isolated', version: '0.15.2' },
    storage: {
      root: 'C:/isolated-files',
      rootState: 'writable',
      recordings: { key: 'recordings', label: '对局录像', count: 2, bytes: 1024, locations: [] },
      sounds: { key: 'sounds', label: '试音录音', count: 1, bytes: 1024, locations: [] },
      screenshots: { key: 'screenshots', label: '记账截图', count: 3, confirmedCount: 2, pendingCount: 1, bytes: 1024, locations: [] },
      autoCleanup: { enabled: false, blockers: [] }
    }
  };
  assert.deepEqual(settings.tabsFor('主播').map(item => item.key), ['general', 'shortcuts', 'accounting', 'data', 'privacy']);
  settings.setTab('data', '主播');
  const html = settings.render(state, context);
  const danger = html.indexOf('危险操作区');
  assert.ok(danger > html.indexOf('文件存储'));
  assert.ok(html.indexOf('data-act="storage-clean-recordings"') > danger);
  assert.ok(html.indexOf('data-act="storage-clean-screenshots"') > danger);
  assert.ok(html.indexOf('data-act="restore"') > danger);
  assert.match(html, /待核对截图 1 张会保留/);
});
