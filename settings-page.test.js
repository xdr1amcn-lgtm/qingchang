const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('./settings-page.js');

const shortcuts = {
  session: 'F8',
  marker: 'F9',
  quickStart: 'F6',
  quickCashStart: 'Control+Alt+F6',
  quickEnd: 'F7',
  quickCashEnd: 'Control+Alt+F7',
  recordToggle: 'Control+Alt+R',
  monitorToggle: 'Mouse4'
};
function fixture(role = '打手') {
  return {
    role,
    settings: {
      quick: { defaultCoinPerYuan: 450000, defaultBillingMode: 'asset', shortcutSound: true },
      shortcuts: { ...shortcuts }
    }
  };
}
const context = {
  appInfo: { trayAvailable: true, version: '0.15.2', trial: true, dataPath: 'C:/qingchang', legacyDataPath: 'C:/legacy', dataIsolated: true },
  closePreferenceMode: 'ask',
  agreementStatus: { acceptedVersion: '2026-11-16', acceptedAt: '2026-11-16T00:00:00.000Z' },
  voiceprintConsent: { granted: false },
  shortcutState: {},
  shortcutScopes: { recordToggle: 'game', monitorToggle: 'game' }
};

test('role tabs keep accounting for escort only and fall back to an effective tab', () => {
  assert.deepEqual(S.tabsFor('打手').map(tab => tab.key), ['general', 'shortcuts', 'accounting', 'data', 'privacy']);
  assert.deepEqual(S.tabsFor('主播').map(tab => tab.key), ['general', 'shortcuts', 'data', 'privacy']);
  assert.equal(S.effectiveTab('accounting', '主播'), 'general');
  assert.equal(S.effectiveTab('accounting', '打手'), 'accounting');
  assert.equal(S.effectiveTab('data', '主播'), 'data');
});

test('accounting renders for escort and role fallback removes it without a broken active panel', () => {
  S.setTab('accounting', '打手');
  const escort = S.render(fixture('打手'), context);
  assert.match(escort, /data-settings-tab="accounting"/);
  assert.match(escort, /默认计费、比例与单价/);
  assert.match(escort, /只影响后续新记录，不改变历史账目/);
  S.setTab('accounting', '主播');
  const streamer = S.render(fixture('主播'), context);
  assert.match(streamer, /data-settings-tab="general"/);
  assert.doesNotMatch(streamer, /data-tab="accounting"/);
  assert.match(streamer, /窗口与提示/);
});

test('ratio preview uses the standardized yuan to coin conversion and rejects invalid units', () => {
  assert.equal(S.ratioPreview(''), '填写后显示：1 元兑换多少哈夫币');
  assert.equal(S.ratioPreview('45'), '1 元 = 450,000 哈夫币（45 万）');
  assert.match(S.ratioPreview('-1'), /请输入有效比例/);
});

test('all eight shortcut actions are checked together, including hidden streamer actions', () => {
  assert.deepEqual(
    S.duplicateShortcutActions({ ...shortcuts, quickCashEnd: 'F8' }).sort(),
    ['quickCashEnd', 'session'].sort()
  );
  assert.deepEqual(S.duplicateShortcutActions({ ...shortcuts }), []);
  assert.deepEqual(
    S.duplicateShortcutActions({ ...shortcuts, quickStart: 'F7', quickEnd: 'F7' }).sort(),
    ['quickEnd', 'quickStart'].sort()
  );
  assert.deepEqual(
    S.duplicateShortcutActions({ ...shortcuts, recordToggle: 'F8' }).sort(),
    ['recordToggle', 'session'].sort()
  );
});

test('new users see unset bindings and the shortcut page uses direct key capture instead of choice menus', () => {
  S.setTab('shortcuts', '打手');
  const empty = {
    role: '打手',
    settings: { quick: fixture('打手').settings.quick, shortcuts: {} }
  };
  const html = S.render(empty, context);
  assert.match(html, /data-settings-tab="shortcuts"/);
  assert.match(html, /开始 \/ 结束录屏/);
  assert.match(html, /截图记账/);
  assert.match(html, /主播计时与精彩标记/);
  assert.match(html, /显示 \/ 隐藏监测条/);
  assert.equal((html.match(/>未设置<\/button>/g) || []).length, 8);
  assert.equal((html.match(/data-act="shortcut-capture"/g) || []).length, 8);
  assert.doesNotMatch(html, /<select data-shortcut=/);
});

test('capture review names the recognized mouse key and shows conflict and foreground-only controls', () => {
  S.setTab('shortcuts', '打手');
  const binder = {
    action: 'recordToggle',
    label: '开始 / 结束录屏',
    display: '鼠标侧键 1',
    key: 'Mouse4',
    phase: 'ready',
    gameOnly: true,
    dangerous: true,
    conflict: { action: 'session', label: '开播 / 下播计时' },
    error: ''
  };
  const html = S.render(fixture('打手'), { ...context, shortcutBinder: binder });
  assert.match(html, /<span>识别到<\/span><strong>鼠标侧键 1<\/strong>/);
  assert.match(html, /「开播 \/ 下播计时」已经绑定了 鼠标侧键 1/);
  assert.match(html, /仅游戏在前台时生效/);
  assert.match(html, /确认换绑并保存/);
  assert.match(html, /data-act="shortcut-unbind"/);
});

test('data tab shows the unified storage folders and safe cleanup entry', () => {
  S.setTab('data', '打手');
  const state = { ...fixture('打手'), quickEntries: [], demo: false };
  const html = S.render(state, {
    ...context,
    storage: {
      root: 'D:\\轻场文件',
      rootState: 'writable',
      folders: {
        root: 'D:\\轻场文件',
        recordings: 'D:\\轻场文件\\对局录像',
        sounds: 'D:\\轻场文件\\试音录音',
        screenshots: 'D:\\轻场文件\\记账截图'
      },
      recordings: { key: 'recordings', label: '对局录像', count: 3, bytes: 3 * 1024 * 1024 * 1024, folder: 'D:\\轻场文件\\对局录像', locations: [] },
      sounds: { key: 'sounds', label: '试音录音', count: 2, bytes: 2 * 1024 * 1024, folder: 'D:\\轻场文件\\试音录音', locations: [] },
      screenshots: { key: 'screenshots', label: '记账截图', count: 7, confirmedCount: 5, pendingCount: 2, bytes: 3 * 1024 * 1024, folder: 'D:\\轻场文件\\记账截图', locations: [] },
      autoCleanup: { enabled: false, last: null, blockers: [] }
    }
  });
  assert.match(html, /文件存储/);
  assert.match(html, /对局录像/);
  assert.match(html, /试音录音/);
  assert.match(html, /记账截图/);
  assert.match(html, /3\.0 GB/);
  assert.match(html, /C:\/qingchang/);
  assert.match(html, /清理已确认截图/);
  assert.match(html, /待核对截图 2 张会保留/);
  assert.match(html, /data-act="storage-choose-root"/);
  assert.match(html, /data-act="storage-open-folder" data-kind="root"/);
  assert.match(html, /data-act="open-data-dir"/);
  assert.match(html, /data-act="storage-clean-screenshots"/);
  assert.match(html, /data-storage-auto-cleanup/);
});

test('an unavailable storage root puts the folder picker on the error card', () => {
  S.setTab('data', '打手');
  const state = { ...fixture('打手'), quickEntries: [], demo: false };
  const html = S.render(state, {
    ...context,
    storage: {
      root: 'E:\\拔掉的移动盘\\轻场文件',
      rootState: 'unavailable',
      folders: {},
      recordings: { key: 'recordings', label: '对局录像', count: 0, bytes: 0, locations: [] },
      sounds: { key: 'sounds', label: '试音录音', count: 0, bytes: 0, locations: [] },
      screenshots: { key: 'screenshots', label: '记账截图', count: 0, confirmedCount: 0, pendingCount: 0, bytes: 0, locations: [] },
      autoCleanup: { enabled: false, last: null, blockers: [] }
    }
  });
  assert.match(html, /这个位置存不了文件，请选一个文件夹。/);
  assert.match(html, /class="btn primary sm" type="button" data-act="storage-choose-root">选择文件夹/);
});
