const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const D = require('./domain');
const Q = require('./quick-ledger');
const A = require('./accounting-ledger');
const F = require('./order-flow');
const Shortcut = require('./shortcut-model');
const Recording = require('./recording-model');
const Douyin = require('./douyin-live-model');
const Workflow = require('./workflow-model');
const Settings = require('./settings-page');
const { createAppUpdater } = require('./app-updater');
const { DEFAULT_FEED_URLS } = require('./update-config');

const root = __dirname;
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function browserModule(file, values = {}) {
  const window = { ...values };
  const sandbox = {
    window,
    console,
    structuredClone,
    URL,
    ...values
  };
  vm.createContext(sandbox);
  vm.runInContext(read(file), sandbox, { filename: file });
  return { api: window[Object.keys(window).find(key => /Page$/.test(key))] || window[Object.keys(window).at(-1)], window };
}

function loadQuickPage() {
  return browserModule('quick-page.js', { QingchangQuickLedger: Q, QingchangAccountingLedger: A, qingchangDomain: D }).api;
}

test('commission uses the same rounded formula and keeps legacy amounts unchanged', () => {
  assert.deepEqual(D.commissionBreakdown(300, 15, 20, 10), {
    commissionRate: 15,
    commissionAmount: 45,
    afterCommission: 255,
    takeHome: 255,
    splitCount: 1,
    rentalCost: 20,
    otherExpenses: 10,
    net: 225
  });
  assert.equal(D.commissionBreakdown(300, 12.5, 20, 10).commissionAmount, 37.5);
  assert.equal(D.commissionBreakdown(300, undefined, 20, 10).net, 270);
  assert.equal(D.commissionBreakdown(300, 0, 20, 10).net, 270);
  assert.equal(D.normalizeCommissionRate('12.56'), 12.6);
  assert.equal(D.normalizeCommissionRate('-0.1'), null);
  assert.equal(D.normalizeCommissionRate('100.1'), null);

  const legacyOrder = {
    billingMode: 'none',
    income: 300,
    expenses: 10,
    segments: []
  };
  assert.equal(F.amounts(legacyOrder).commissionRate, 0);
  assert.equal(F.amounts(legacyOrder).net, 290);
});

test('whole-lease quick preview subtracts commission but never repeats per-order rent', () => {
  const state = {
    rentalLeases: [
      { id: 'whole-lease', settlementMode: 'whole', cycleId: 'cycle-whole' },
      { id: 'per-order-lease', settlementMode: 'per-order', cycleId: 'cycle-per' }
    ],
    quickEntries: [],
    orders: [],
    rentalSettlements: [],
    accountingExpenses: []
  };
  const wholeEntry = {
    id: 'whole-entry',
    status: 'confirmed',
    accountingDate: '2026-11-29',
    income: 300,
    commissionRate: 15,
    otherExpenses: 10,
    rentalMode: 'manual',
    actualRentalFee: 80,
    rentalLeaseId: 'whole-lease',
    segments: []
  };
  const perOrderEntry = {
    ...wholeEntry,
    id: 'per-order-entry',
    actualRentalFee: 20,
    rentalLeaseId: 'per-order-lease'
  };

  assert.deepEqual(A.quickEntryPreview(state, wholeEntry), {
    leaseIds: ['whole-lease'],
    pendingWhole: true,
    net: 245
  });
  assert.equal(A.quickEntryPreview(state, perOrderEntry).net, 225);

  state.quickEntries = [wholeEntry];
  const [record] = A.unifiedRecords(state);
  assert.equal(record.commissionRate, 15);
  assert.equal(record.commissionAmount, 45);
  assert.equal(record.takeHome, 255);
  assert.equal(record.rentalCost, 0);
  assert.equal(record.net, 245);
  assert.equal(record.pendingWhole, true);
});

test('default commission applies to new quick captures and can be changed to zero', () => {
  const state = {
    settings: {
      quick: {
        defaultBillingOption: 'none',
        defaultBillingMode: 'none',
        defaultFillMethod: 'manual',
        defaultCommissionRate: 15
      }
    },
    quickEntries: [],
    quickActiveSegment: null
  };
  const started = Q.startSegment(state, {
    dataUrl: 'data:image/png;base64,AA==',
    width: 1,
    height: 1,
    source: 'hotkey'
  }, {
    now: '2026-11-29T00:00:00.000Z',
    idFactory: (() => {
      let index = 0;
      return () => `phase6-${++index}`;
    })()
  });
  assert.equal(started.entry.commissionRate, 15);
  assert.equal(Q.normalizeEntry({ income: 300, otherExpenses: 10 }).commissionRate, 0);

  const saved = Q.saveEntry(started.state, started.entry.id, {
    ...started.entry,
    income: 300,
    commissionRate: 0,
    otherExpenses: 10,
    rentalMode: 'none',
    billingOption: 'none',
    fillMethod: 'manual'
  }, {
    now: '2026-11-29T01:00:00.000Z'
  });
  assert.equal(saved.entry.commissionRate, 0);
  assert.equal(Q.entryNet(saved.entry), 290);
});

test('coin parsing, comma formatting and Chinese conversion stay aligned', () => {
  assert.equal(D.parseCoins('317,814,999'), 317814999);
  assert.equal(D.parseCoins('317，814，999'), 317814999);
  assert.equal(D.parseCoins('317.8M'), 317800000);
  assert.equal(D.formatCoinInput('317814999'), '317,814,999');
  assert.equal(D.formatCoinInput('317,814,999'), '317,814,999');
  assert.equal(D.formatCoinInput('317.8M'), '317.8M');
  assert.equal(D.coinConversionHint(317814999), '约 3.18 亿 · 317.8M');
  assert.match(D.amountHelpText('317,814,999'), /317,814,999 币 · 约 3\.18 亿 · 317\.8M/);
});

test('quick editor renders the segmented fill control, conversion hint and commission preview', () => {
  const page = loadQuickPage();
  const settings = {
    quick: {
      defaultCoinPerYuan: 450000,
      defaultBillingOption: 'coin',
      defaultFillMethod: 'manual',
      defaultSuitBillingMode: 'suit'
    }
  };
  const segment = Q.newBalanceManualSegment(settings, {
    now: '2026-11-29T00:00:00.000Z',
    idFactory: () => 'phase6-segment'
  });
  Object.assign(segment, {
    startTotal: 317814999,
    startTotalText: '317,814,999'
  });
  const entry = Q.normalizeEntry({
    id: 'phase6-entry',
    status: 'review',
    income: 300,
    commissionRate: 15,
    otherExpenses: 10,
    rentalMode: 'balance-manual',
    billingOption: 'coin',
    fillMethod: 'manual',
    rentalLeaseId: 'lease-per',
    segments: [segment]
  }, '2026-11-29T00:00:00.000Z', () => 'phase6-id');
  const html = page.entryModal({
    settings,
    quickEntries: [entry],
    rentalLeases: [
      { id: 'lease-per', loginAccount: 'A号', settlementMode: 'per-order', cycleId: 'cycle-a' }
    ]
  }, entry);

  assert.match(html, /class="qc-segment quick-fill-segment[^"]*"/);
  assert.match(html, /class="qc-segment-option is-selected"><input type="radio" name="quick-fill-method" value="manual" checked/);
  assert.match(html, /placeholder="例如 1亿 或 8000万"/);
  assert.match(html, /317,814,999 币 · 约 3\.18 亿 · 317\.8M/);
  assert.match(html, /value="15"/);
  assert.match(html, /抽成 ¥45\.00 · 抽后本人到手 ¥255\.00/);
});

test('hotkey badges split combinations into keycaps and keep unset links actionable', () => {
  const set = Shortcut.badgeMarkup('Control+Alt+F9');
  assert.match(set, /class="qc-hotkey-badge"/);
  assert.equal((set.match(/<kbd class="qc-kbd">/g) || []).length, 3);
  assert.match(set, />Ctrl<\/kbd>/);
  assert.match(set, />Alt<\/kbd>/);
  assert.match(set, />F9<\/kbd>/);
  assert.match(Shortcut.badgeMarkup(''), /class="qc-hotkey-badge is-missing" data-nav="settings" data-settings-tab="shortcuts">设快捷键/);
});

test('order and settings split controls patch their visible selection without rebuilding the page', () => {
  const app = read('app.js');
  assert.match(app, /const splitHelp=orderFlow\?\.querySelector\('\[data-order-split-help\]'\)/);
  assert.match(app, /\['income','commissionRate'\]\.includes\(changedField\)/);
  assert.match(app, /target\.name==='quick-default-split'/);
  assert.match(app, /closest\('\.settings-split-segment'\)/);
});

test('stream preparation card explains every record/capture combination', () => {
  const { api } = browserModule('workflow-page.js', {
    QingchangWorkflowModel: Workflow,
    QingchangRecordingModel: Recording,
    QingchangDouyinLiveModel: Douyin,
    QingchangShortcutModel: Shortcut,
    QingchangIcons: { icon: () => '<svg aria-hidden="true"></svg>' },
    QingchangHighlights: { format: () => '00:00:00', duration: () => 0 }
  });
  const render = (record, capture) => {
    const state = {
      role: '主播',
      accounts: [],
      workspaceAccountIds: [],
      orders: [],
      clips: [],
      streamSessions: [],
      stream: { active: false },
      selectedOrderId: '',
      settings: {
        recording: Recording.normalizeSettings({ autoWithStream: record }),
        streamReview: Douyin.normalizeSettings({
          captureEnabled: capture,
          roomUrl: capture ? 'https://live.douyin.com/123456' : '',
          roomId: capture ? '123456' : ''
        }),
        workflow: {},
        setup: { mode: 'douyin', program: '' },
        shortcuts: {}
      }
    };
    return api.streamer(state, { phase: 'prepare', preparation: { items: [], busy: false } });
  };

  assert.match(render(true, true), /本场将：录制回放 \+ 采集弹幕与人气/);
  assert.match(render(false, true), /本场将：不录回放，仅采集弹幕与人气（最省硬盘）/);
  assert.match(render(true, false), /本场将：仅录制直播回放，不采集弹幕数据/);
  assert.match(render(false, false), /本场仅计时，不录回放也不采数据/);
  const captureOnly = render(false, true);
  assert.match(captureOnly, /data-workflow-record-setting="captureEnabled" checked/);
  assert.match(captureOnly, /data-workflow-stream-room value="https:\/\/live\.douyin\.com\/123456"/);
});

test('role navigation, tools and empty data no longer expose demonstration content', () => {
  const app = read('app.js');
  const releaseUx = read('release-ux.js');
  const tools = read('tools-page.js');
  const nav = app.match(/const NAV = \{([\s\S]*?)\n\};/)?.[1] || '';
  const emptyData = app.slice(app.indexOf('function emptyData()'), app.indexOf('function hasSettingValue'));

  assert.match(nav, /\['recording','对局录屏'\]/);
  assert.match(nav, /\['highlights','直播复盘'\]/);
  assert.doesNotMatch(nav, /直播记录/);
  assert.match(tools, /key:'recording',title:'对局录屏'/);
  assert.match(tools, /key:'highlights',title:'直播复盘'/);
  assert.match(emptyData, /demo: false/);
  assert.match(emptyData, /accounts: \[\]/);
  assert.match(emptyData, /orders: \[\]/);
  assert.match(emptyData, /workspaceAccountIds: \[\]/);
  assert.doesNotMatch(emptyData, /演示号主|体验单-98保688w|sample:\s*true/);
  assert.doesNotMatch(releaseUx, /演示数据|当前包含演示/);
  assert.doesNotMatch(app, /data-act="[^"]*demo|演示数据|当前包含演示/);
});

test('hardware acceleration is enabled by default and stops only after an explicit GPU fallback signal', () => {
  const main = read('main.js');
  assert.match(main, /if \(\s*process\.env\.QINGCHANG_DISABLE_GPU === '1' \|\|[\s\S]*?displayCompatHardwareDisabled\s*\)\s*\{[\s\S]*app\.disableHardwareAcceleration\(\);/);
  assert.match(main, /app\.commandLine\.appendSwitch\('force-color-profile', 'srgb'\)/);
  assert.match(main, /saved\?\.disableHardwareAcceleration === true/);
  assert.match(main, /displayCompatHardwareDisabled = false;[\s\S]*displayCompatRuntimeHardwareDisabled = displayCompatHardwareDisabled/);
  assert.match(main, /ipcMain\.handle\('qingchang:display-compat-get',event=>\{[\s\S]{0,160}senderOk\(event\)/);
  assert.match(main, /ipcMain\.handle\('qingchang:display-compat-set',\(event,value\)=>\{[\s\S]{0,160}senderOk\(event\)/);
  const preload = read('preload.js');
  assert.match(preload, /displayCompatGet:\(\)=>ipcRenderer\.invoke\('qingchang:display-compat-get'\)/);
  assert.match(preload, /displayCompatSet:enabled=>ipcRenderer\.invoke\('qingchang:display-compat-set',enabled===true\)/);
  const app = read('app.js');
  assert.match(app, /displayCompatStatus=await api\.displayCompatGet\?\.\(\)/);
  assert.match(app, /displayCompatStatus=await api\.displayCompatSet\(enabled\)/);
  assert.match(app, /设置已保存，重新打开轻场后生效/);
  assert.match(main, /type === 'gpu' && \['abnormal-exit', 'crashed', 'oom', 'launch-failed', 'integrity-failure'\]\.includes\(reason\)/);
  assert.match(main, /gpu-hardware-fallback\.json/);
  const disableCalls = main.match(/\bapp\.disableHardwareAcceleration\(\);/g) || [];
  assert.equal(disableCalls.length, 1, 'hardware acceleration may only be disabled inside the guarded fallback branch');
});

test('final polish copy removes developer jargon and keeps focused rental billing controls', () => {
  const app = read('app.js');
  const adminator = read('adminator-adapter.css');
  const quickCss = read('quick-page.css');
  const rentalCss = read('rental-page.css');
  assert.doesNotMatch(app, /PSO 缓存|个逻辑核心|处理器逻辑核心|原始输入|轮询率|回读校验|相同平台、区服|复用原整期结算/);
  assert.match(app, /修改前会自动留备份，随时可一键还原，不会动游戏文件/);
  assert.match(app, /QingchangQuickLedger\.clearFeeOverride/);
  assert.match(app, /actualRentalFee=order\.billingMode==='none'[\s\S]*qingchangDomain\.round2/);
  assert.match(app, /function syncRentalDefaultPriceRows/);
  assert.match(adminator, /\.optimization-settings-side \.optimize-item \.optimize-actions \{margin:0;justify-content:flex-end;\}/);
  assert.doesNotMatch(adminator, /\.optimization-settings-side \.optimize-actions \{margin:0;justify-content:flex-end;\}/);
  assert.match(quickCss, /::placeholder\{color:#a3b1c2;font-weight:400;opacity:1\}/);
  assert.match(rentalCss, /::placeholder\{color:#a3b1c2;font-weight:400;opacity:1\}/);
});

test('stable updates keep Workers and R2 fallback sources without surfacing a silent 404', async () => {
  assert.deepEqual([...DEFAULT_FEED_URLS], [
    'https://qingchang-api.xdr1amcn.workers.dev/api/update/stable',
    'https://pub-b0bb9f8de3ef47b188a0ec7a51450ffa.r2.dev/qingchang/latest.json'
  ]);
  const configSource = read('update-config.js');
  assert.doesNotMatch(configSource, /个人网站|BETA-ACCESS-CODE/i);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-phase6-updater-'));
  try {
    const updater = createAppUpdater({
      currentVersion: '0.15.2',
      feedUrls: [...DEFAULT_FEED_URLS],
      userDataDir: dir,
      fetchImpl: async url => ({
        ok: false,
        status: 404,
        url,
        headers: { get: () => null }
      })
    });
    const status = await updater.checkForUpdates({ silent: true });
    assert.equal(status.phase, 'idle');
    assert.match(status.message, /静默检查/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
