const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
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

test('settings keeps the same five tabs for both roles', () => {
  assert.deepEqual(S.tabsFor('打手').map(tab => tab.key), ['general', 'shortcuts', 'accounting', 'data', 'privacy']);
  assert.deepEqual(S.tabsFor('主播').map(tab => tab.key), ['general', 'shortcuts', 'accounting', 'data', 'privacy']);
  assert.equal(S.effectiveTab('accounting', '主播'), 'accounting');
  assert.equal(S.effectiveTab('accounting', '打手'), 'accounting');
  assert.equal(S.effectiveTab('data', '主播'), 'data');
});

test('default billing units use complete labels and a stable select width', () => {
  S.setTab('accounting', '打手');
  const html = S.render(fixture('打手'), context);
  assert.equal((html.match(/<option value=""[^>]*>选单位<\/option>/g) || []).length, 4);
  assert.doesNotMatch(html, /请选择单/);
  const css = fs.readFileSync(require.resolve('./settings-page.css'), 'utf8');
  assert.match(css, /\.settings-price-control select\{min-width:108px;padding-right:28px\}/);
  S.setTab('general', '打手');
});

test('data settings show recovery only while the ledger is unreadable', () => {
  S.setTab('data', '打手');
  assert.doesNotMatch(S.render(fixture(), context), /data-ledger-recovery/);
  const html = S.render(fixture(), { ...context, ledgerLoadError: '已暂停自动写入以保护旧数据。' });
  assert.match(html, /data-ledger-recovery[\s\S]+恢复加密备份[\s\S]+class="btn sm" data-act="archive-unreadable-ledger">封存旧账本并重新开始/);
  S.setTab('general', '打手');
  assert.doesNotMatch(S.render(fixture(), { ...context, ledgerLoadError: '打不开账本' }), /data-ledger-recovery/);
});

test('general settings exposes the opt-in display compatibility switch with a restart notice', () => {
  S.setTab('general', '打手');
  const off = S.render(fixture(), context);
  assert.match(off, /兼容显示模式（修复显卡滤镜导致的画面爆色或偏色）/);
  assert.match(off, /仅在开启显卡游戏滤镜后轻场界面发蓝、发绿或爆色时开启/);
  assert.match(off, /data-display-compat/);
  assert.doesNotMatch(off, /data-display-compat checked/);
  assert.doesNotMatch(off, /data-display-compat-restart/);

  const on = S.render(fixture(), {
    ...context,
    displayCompatStatus: { disableHardwareAcceleration: true, restartRequired: true }
  });
  assert.match(on, /data-display-compat checked/);
  assert.match(on, /设置已保存，重新打开轻场后生效/);
});

test('privacy settings includes update discovery, progress and safe restart states', () => {
  S.setTab('privacy', '打手');
  const available = S.render(fixture('打手'), {
    ...context,
    updaterStatus: {
      phase: 'available',
      currentVersion: '0.15.2',
      availableVersion: '0.16.0',
      releasedAt: '2026-11-29',
      notes: ['修复录制稳定性'],
      feedsConfigured: true
    }
  });
  assert.match(available, /软件更新/);
  assert.match(available, /v0\.16\.0/);
  assert.match(available, /data-act="update-download"/);
  const ready = S.render(fixture('打手'), {
    ...context,
    updaterStatus: {
      phase: 'ready',
      currentVersion: '0.15.2',
      availableVersion: '0.16.0',
      releasedAt: '2026-11-29',
      notes: ['修复录制稳定性'],
      percent: 100,
      downloadedBytes: 1024,
      totalBytes: 1024,
      installBlockReason: '当前正在录屏，请先停止并保存录像后再重启更新'
    }
  });
  assert.match(ready, /data-updater-progress-fill/);
  assert.match(ready, /data-act="update-install" disabled/);
  assert.match(ready, /data-updater-install-hint/);
  assert.match(ready, /通常只需几秒至十几秒/);
  assert.match(ready, /自动重新打开新版/);
  assert.match(ready, /不要手动双击桌面图标/);
  assert.match(ready, /当前正在录屏/);
  const installing = S.render(fixture('打手'), {
    ...context,
    updaterStatus: {
      phase: 'installing',
      currentVersion: '0.15.2',
      availableVersion: '0.16.0',
      releasedAt: '2026-11-29',
      notes: ['修复录制稳定性'],
      mandatory: true
    }
  });
  assert.match(installing, /data-updater-install-hint/);
  assert.match(installing, /正在启动更新安装程序/);
  assert.match(installing, /data-act="update-install" disabled>正在安装/);
  assert.match(installing, /data-channel="stable" disabled/);
  assert.match(installing, /data-channel="beta" disabled/);
});

test('privacy settings exposes diagnostic export actions and a busy state', () => {
  S.setTab('privacy', '打手');
  const ready = S.render(fixture('打手'), { ...context, diagnosticExportBusy: false });
  assert.match(ready, /问题排查与日志/);
  assert.match(ready, /仅含运行与错误日志，不含账本、账号密码、截图和录像，绝不自动上传/);
  assert.match(ready, /data-act="export-diagnostic-logs"/);
  assert.match(ready, /data-act="open-logs-folder"/);
  assert.doesNotMatch(ready, /data-act="export-diagnostic-logs" disabled/);

  const busy = S.render(fixture('打手'), { ...context, diagnosticExportBusy: true });
  assert.match(busy, /data-act="export-diagnostic-logs" disabled>正在导出…/);
  assert.match(busy, /data-act="open-logs-folder" disabled/);
});

test('privacy settings retains download progress and distinguishes continue from restart', () => {
  S.setTab('privacy', '打手');
  const status = { phase: 'error', availableVersion: '0.17.2', totalBytes: 2048 };
  const renderError = extra => S.render(fixture(), { ...context, updaterStatus: { ...status, ...extra } });
  const retained = renderError({
    downloadedBytes: 1024, percent: 50, message: '已保留已下载进度，点继续下载会接着下。'
  });
  assert.match(retained, /data-act="update-download">继续下载更新<\/button>/);
  assert.match(retained, /data-act="update-check">重新检查/);
  assert.match(retained, /data-updater-progress-fill style="transform:scaleX\(0\.5\)"/);
  assert.match(retained, /data-updater-percent>50%/);
  assert.match(retained, /已保留已下载进度/);
  const empty = renderError({ downloadedBytes: 0 });
  assert.match(empty, /data-act="update-download">重新下载更新<\/button>/);
  assert.doesNotMatch(empty, /data-updater-progress-fill/);
});

test('privacy settings exposes telemetry consent and stable/beta update channels', () => {
  S.setTab('privacy', '打手');
  const base = fixture('打手');
  const betaState = {
    ...base,
    settings: {
      ...base.settings,
      privacy: { anonymousTelemetry: false },
      updates: { channel: 'beta', betaAccessCode: 'TEST-ONLY' }
    }
  };
  const beta = S.render(betaState, context);
  assert.match(beta, /匿名使用统计/);
  assert.match(beta, /绝不上传账本、金额、账号密码、截图或电脑路径，随时可关闭/);
  assert.match(beta, /id="anonymous-telemetry" type="checkbox"/);
  assert.doesNotMatch(beta, /id="anonymous-telemetry" type="checkbox" checked/);
  assert.match(beta, /data-act="save-privacy-settings"/);
  assert.match(beta, /role="radiogroup" aria-label="更新通道"/);
  assert.match(beta, /data-channel="stable"/);
  assert.match(beta, /aria-checked="true"[^>]*data-channel="beta"/);
  assert.match(beta, /id="beta-access-code" type="password"/);
  assert.match(beta, /value="TEST-ONLY"/);
  assert.match(beta, /data-act="update-save-check"/);
  assert.match(beta, /在轻场交流群公告免费领取当期内测码/);
  assert.match(beta, /口令换期后仍可随时切回正式稳定版/);
  assert.ok(beta.indexOf('id="settings-telemetry-title"') < beta.indexOf('id="settings-update-title"'));
  assert.ok(beta.indexOf('id="settings-update-title"') < beta.indexOf('id="settings-about-title"'));

  const stable = S.render(base, context);
  assert.match(stable, /接收已验证的正式稳定版本（免口令自动更新）/);
  assert.doesNotMatch(stable, /id="beta-access-code"/);
});

test('accounting renders for both roles without a broken active panel', () => {
  S.setTab('accounting', '打手');
  const escort = S.render(fixture('打手'), context);
  assert.match(escort, /data-settings-tab="accounting"/);
  assert.match(escort, /默认计费、比例与单价/);
  assert.match(escort, /只影响后续新记录，不改变历史账目/);
  assert.match(escort, /name="quick-default-split" value="1"[^>]*checked/);
  S.setTab('accounting', '主播');
  const streamer = S.render(fixture('主播'), context);
  assert.match(streamer, /data-settings-tab="accounting"/);
  assert.match(streamer, /data-tab="accounting"/);
  assert.match(streamer, /默认计费、比例与单价/);
});

test('ratio preview uses the standardized yuan to coin conversion and rejects invalid units', () => {
  assert.equal(S.ratioPreview(''), '填写后显示：1 元兑换多少哈夫币');
  assert.equal(S.ratioPreview('45'), '1 元 = 450,000 哈夫币（45 万）');
  assert.match(S.ratioPreview('-1'), /请输入有效比例/);
});

test('accounting settings include six-set, split head-armor prices and rental settlement defaults', () => {
  S.setTab('accounting', '打手');
  const base = fixture('打手');
  const state = {
    ...base,
    settings: {
      ...base.settings,
      quick: {
        ...base.settings.quick,
        defaultSuitPrice: 6,
        defaultSuitPriceUnit: 'cny',
        defaultHelmetPrice: 2,
        defaultHelmetPriceUnit: 'cny',
        defaultArmorPrice: 3,
        defaultArmorPriceUnit: 'cny',
        defaultAmmoPrice: 4000,
        defaultAmmoPriceUnit: 'game',
        defaultSuitBillingMode: 'split',
        defaultRentalSettlementMode: 'whole',
        defaultCommissionRate: 12.5,
        defaultSplitCount: 2
      }
    }
  };
  const html = S.render(state, context);
  assert.match(html, /每日净赚目标/);
  assert.match(html, /id="quick-default-goal"/);
  const modeStart = html.indexOf('id="quick-default-mode"');
  const modeEnd = html.indexOf('</select>', modeStart);
  const modeOptions = html.slice(modeStart, modeEnd);
  assert.ok(modeOptions.indexOf('value="none"') < modeOptions.indexOf('value="asset"'));
  assert.ok(modeOptions.indexOf('value="asset"') < modeOptions.indexOf('value="coin"'));
  assert.ok(modeOptions.indexOf('value="coin"') < modeOptions.indexOf('value="actual"'));
  assert.match(html, /id="quick-default-fill"/);
  assert.match(html, /aria-label="默认收入归属"/);
  assert.match(html, /name="quick-default-split" value="2"[^>]*checked/);
  assert.match(html, /name="quick-default-split" value="2"[^>]*>\s*<span>2人平分/);
  assert.match(html, /六头/);
  assert.match(html, /六甲/);
  assert.match(html, /六头、六甲分开计费/);
  assert.match(html, /<option value="whole"\s+selected>还号统一结<\/option>/);
  assert.match(html, /id="quick-default-commission"[^>]*value="12\.5"/);
  assert.match(html, /默认俱乐部抽成（%）/);
  assert.match(html, /默认收入归属/);
  assert.match(html, /name="quick-default-split" value="1"/);
  assert.match(html, /name="quick-default-split" value="2"[^>]*checked/);
  assert.match(html, /只影响后续新记录，不改变历史账目/);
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
  assert.match(html, /全屏切换黑屏一下是游戏本身表现/);
  assert.match(html, /截图仍会尽量读取游戏所在的整块屏幕/);
  assert.equal((html.match(/>设快捷键<\/span>/g) || []).length, 8);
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

test('shortcut review explains game conflicts and refuses focus-changing keys', () => {
  S.setTab('shortcuts', '打手');
  const warning = {
    action: 'quickStart',
    label: '开始总资产',
    display: 'F5',
    key: 'F5',
    phase: 'ready',
    gameOnly: true,
    dangerous: false,
    compatibility: { level: 'warn', reason: 'F5 会打开商城。按了会同时触发，建议换成 F6 到 F11。' },
    conflict: null,
    error: ''
  };
  let html = S.render(fixture('打手'), { ...context, shortcutBinder: warning });
  assert.match(html, /F5 会打开商城/);
  assert.match(html, /如果你在游戏里给这个键绑过功能，请换一个/);
  assert.match(html, /推荐使用 F6 到 F11/);

  html = S.render(fixture('打手'), {
    ...context,
    shortcutBinder: {
      ...warning,
      display: 'Alt + Tab',
      key: 'Alt+Tab',
      compatibility: { level: 'blocked', reason: 'Alt+Tab 会切到其他窗口，不能设为快捷键。' }
    }
  });
  assert.match(html, /不能设为快捷键/);
  assert.match(html, /data-act="shortcut-bind-save" disabled/);
});

test('shortcut page shows the administrator hint when Windows input never reaches the hook', () => {
  S.setTab('shortcuts', '打手');
  const html = S.render(fixture('打手'), {
    ...context,
    shortcutHealth: { state: 'game-no-input', message: '系统收到输入，但监听没有收到' }
  });
  assert.match(html, /游戏里的快捷键没生效，请用管理员身份打开轻场/);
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

test('data settings exposes a backed-up one-click import when both ledgers exist', () => {
  S.setTab('data', '打手');
  const html = S.render(fixture('打手'), {
    ...context,
    appInfo: {
      ...context.appInfo,
      trialLedgerImport: {
        available: true,
        targetLedgerExists: true,
        trialLedgerExists: true,
        trialLedgerPath: 'C:/Users/demo/AppData/Roaming/轻场-快速记账试用/qingchang-local.enc',
        lastImport: null
      }
    },
    storage: {}
  });
  assert.match(html, /<details class="settings-details settings-legacy-migration" open>/);
  assert.match(html, /正式账本和 0\.15 试用版账本同时存在/);
  assert.match(html, /导入前会先自动备份当前正式账本/);
  assert.match(html, /试用目录里的原件只读保留/);
  assert.match(html, /data-act="import-trial-ledger">导入 0\.15 试用版账本/);
});

test('data settings does not offer the import button when no trial ledger exists', () => {
  S.setTab('data', '打手');
  const html = S.render(fixture('打手'), {
    ...context,
    appInfo: {
      ...context.appInfo,
      trialLedgerImport: {
        available: false,
        targetLedgerExists: true,
        trialLedgerExists: false,
        trialLedgerPath: 'C:/Users/demo/AppData/Roaming/轻场-快速记账试用/qingchang-local.enc'
      }
    },
    storage: {}
  });
  assert.match(html, /当前没有检测到 0\.15 试用版账本/);
  assert.doesNotMatch(html, /data-act="import-trial-ledger"/);
});
