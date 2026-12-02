const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const Q = require('./quick-ledger');
const A = require('./accounting-ledger');
const D = require('./domain');
const M = require('./rental-model');
const O = require('./order-flow');

function loadPage(relativePath, extras = {}) {
  const context = vm.createContext({
    window: {
      qingchangDomain: D,
      QingchangRentalModel: M,
      QingchangQuickLedger: Q,
      QingchangOrderFlow: O,
      QingchangAccountingLedger: A,
      ...extras
    },
    console,
    structuredClone
  });
  vm.runInContext(fs.readFileSync(require.resolve(relativePath), 'utf8'), context);
  return context.window;
}

function quickSegment(leaseId = '') {
  return Q.normalizeSegment({
    id: 'quick-segment',
    rentalLeaseId: leaseId,
    accountLabel: 'A 号',
    startedAt: '2026-11-28T08:00:00.000Z',
    endedAt: '2026-11-28T09:00:00.000Z',
    startCashBalance: 20000000,
    endCashBalance: 15000000,
    ratioCoinPerYuan: 500000,
    itemCashRule: 'asset-only',
    suitBillingMode: 'suit'
  }, '2026-11-28T09:00:00.000Z', () => 'generated');
}

test('four billing choices keep numeric entry method separate and leave old defaults unselected', () => {
  const defaults = Q.defaultQuickSettings();
  assert.equal(defaults.defaultBillingOption, 'unset');
  assert.equal(defaults.defaultBillingMode, '');
  assert.equal(Q.billingOptionForMode('none'), 'none');
  assert.equal(Q.billingOptionForMode('asset'), 'asset');
  assert.equal(Q.billingOptionForMode('balance-items'), 'coin');
  assert.equal(Q.billingOptionForMode('balance-manual'), 'coin');
  assert.equal(Q.billingOptionForMode('manual'), 'actual');
  assert.equal(Q.modeForBilling('coin', 'screenshot'), 'balance-items');
  assert.equal(Q.modeForBilling('coin', 'manual'), 'balance-manual');

  const { QingchangQuickPage: page } = loadPage('./quick-page');
  const entry = {
    ...Q.emptyEntry('2026-11-28T08:00:00.000Z', () => 'billing-entry'),
    billingOption: 'coin',
    fillMethod: 'screenshot',
    rentalMode: 'balance-items',
    status: 'review',
    income: 100,
    otherExpenses: 0,
    segments: [quickSegment()]
  };
  const html = page.entryModal({ quickEntries: [entry], settings: { quick: {} } }, entry);
  assert.match(html, />不计<\/b>/);
  assert.match(html, />总资产<\/b>/);
  assert.match(html, />纯币<\/b>/);
  assert.match(html, />实付<\/b>/);
  assert.match(html, /name="quick-fill-method" value="screenshot"/);
  assert.match(html, /name="quick-fill-method" value="manual"/);
  assert.match(html, /quick-rental-fill-toggle/);
});

test('quick editor exposes active lease management records and keeps their attribution', () => {
  const { QingchangQuickPage: page } = loadPage('./quick-page');
  const leases = [
    { id: 'lease-a', cycleId: 'cycle-a', remark: 'A 号', platform: 'QQ区', region: '华东', settlementMode: 'whole' },
    { id: 'lease-b', cycleId: 'cycle-b', remark: 'B 号', platform: '微信区', region: '华南', settlementMode: 'per-order' }
  ];
  const segment = quickSegment('lease-a');
  const entry = {
    ...Q.emptyEntry('2026-11-28T08:00:00.000Z', () => 'lease-entry'),
    billingOption: 'coin',
    fillMethod: 'manual',
    rentalMode: 'balance-manual',
    rentalLeaseId: 'lease-a',
    status: 'review',
    income: 180,
    otherExpenses: 0,
    segments: [segment]
  };
  const html = page.entryModal({ quickEntries: [entry], rentalLeases: leases, settings: { quick: {} } }, entry);
  assert.match(html, /<option value="lease-a"\s+selected>A 号 · QQ区 · 华东 · 还号统一结<\/option>/);
  assert.match(html, /已关联 A 号/);

  const state = {
    rentalLeases: leases,
    rentalSettlements: [],
    accountingExpenses: [],
    orders: [],
    settings: { quick: Q.defaultQuickSettings() },
    quickEntries: [{
      ...entry,
      status: 'confirmed',
      confirmedAt: '2026-11-28T09:00:00.000Z',
      accountingDate: '2026-11-28',
      actualRentalFee: 0
    }]
  };
  const record = A.unifiedRecords(state).find(item => item.kind === 'quick');
  assert.deepEqual(record.leaseIds, ['lease-a']);
  assert.equal(A.leaseSummary(state, 'lease-a').income, 180);
});

test('workbench shows the active tracking entry and keeps period rollups in the unified ledger', () => {
  const { QingchangQuickPage: page } = loadPage('./quick-page');
  const sharedOrder = {
    id: 'shared',
    name: '跨号订单',
    status: '进行中',
    income: 300,
    expenses: 0,
    billingMode: 'rental',
    billingBasis: 'asset',
    segments: [
      { id: 'a', rentalLeaseId: 'lease-a', useStartedAt: '2026-11-28T08:00:00.000Z' },
      { id: 'b', rentalLeaseId: 'lease-b', useStartedAt: '2026-11-28T09:00:00.000Z' }
    ]
  };
  const state = {
    orders: [sharedOrder],
    quickEntries: [],
    rentalLeases: [
      { id: 'lease-a', cycleId: 'cycle-a', settlementMode: 'per-order' },
      { id: 'lease-b', cycleId: 'cycle-b', settlementMode: 'per-order' }
    ],
    rentalSettlements: [],
    accountingExpenses: [],
    settings: { goal: 1000, shortcuts: {}, quick: {} }
  };
  const html = page.home(state, {
    now: new Date('2026-11-28T12:00:00'),
    todayKey: '2026-11-28'
  });
  assert.match(html, /data-quick-tracking-entry/);
  assert.match(html, /接单跟踪/);
  assert.match(html, /继续记账/);
  assert.match(html, /去结算/);
  assert.match(html, /当前接单日净赚[\s\S]*本人到手[\s\S]*号费[\s\S]*其他支出/);
  assert.doesNotMatch(html, /本周[\s\S]*收入[\s\S]*号钱[\s\S]*净收入/);
  assert.doesNotMatch(html, /本月[\s\S]*收入[\s\S]*号钱[\s\S]*净收入/);
});

test('settings page shares daily goal and maps the four billing choices explicitly', () => {
  const S = require('./settings-page');
  const fixture = {
    role: '打手',
    settings: {
      goal: 680,
      quick: {
        defaultBillingOption: 'coin',
        defaultFillMethod: 'manual',
        defaultCoinPerYuan: 500000,
        defaultSuitBillingMode: 'suit',
        defaultRentalSettlementMode: 'per-order'
      },
      shortcuts: {}
    }
  };
  S.setTab('accounting', '打手');
  const html = S.render(fixture, {
    appInfo: { version: '0.15.2' },
    closePreferenceMode: 'ask',
    agreementStatus: {},
    voiceprintConsent: {},
    shortcutState: {},
    shortcutScopes: {}
  });
  assert.match(html, /每日净赚目标/);
  assert.match(html, /value="680"/);
  assert.match(html, /<option value="unset"/);
  assert.match(html, /<option value="none"/);
  assert.match(html, /<option value="asset"/);
  assert.match(html, /<option value="coin"\s+selected/);
  assert.match(html, /<option value="actual"/);
  assert.match(html, /截图识别/);
  assert.match(html, /手填数字/);
});

test('rental detail shows ordinary orders directly, folds only repeated use and keeps independent costs separate', () => {
  const { QingchangRentalPage: page } = loadPage('./rental-page');
  const lease = {
    id: 'lease-a',
    cycleId: 'cycle-a',
    remark: 'A 号',
    loginAccount: 'account-a',
    platform: 'QQ区',
    region: '华东',
    settlementMode: 'whole',
    defaultHelmetPrice: 2,
    defaultHelmetPriceUnit: 'cny',
    defaultArmorPrice: 3000,
    defaultArmorPriceUnit: 'game'
  };
  const otherLease = {
    id: 'lease-b',
    cycleId: 'cycle-b',
    remark: 'B 号',
    loginAccount: 'account-b',
    platform: 'QQ区',
    region: '华东',
    settlementMode: 'per-order'
  };
  const order = {
    id: 'order-a',
    name: '跨号订单',
    status: '已完成',
    income: 300,
    expenses: 0,
    billingMode: 'rental',
    billingBasis: 'asset',
    createdAt: '2026-11-28T08:00:00.000Z',
    completedAt: '2026-11-28T10:00:00.000Z',
    segments: [
      { id: 'a1', rentalLeaseId: 'lease-a', useStartedAt: '2026-11-28T08:00:00.000Z', useEndedAt: '2026-11-28T09:00:00.000Z' },
      { id: 'a2', rentalLeaseId: 'lease-a', useStartedAt: '2026-11-28T09:00:00.000Z', useEndedAt: '2026-11-28T10:00:00.000Z' },
      { id: 'b1', rentalLeaseId: 'lease-b', useStartedAt: '2026-11-28T10:00:00.000Z', useEndedAt: '2026-11-28T11:00:00.000Z' }
    ]
  };
  const state = {
    rentalLeases: [lease, otherLease],
    orders: [order],
    quickEntries: [],
    rentalSettlements: [],
    accountingExpenses: [{
      id: 'extra',
      kind: 'rental',
      leaseId: 'lease-a',
      status: 'confirmed',
      amount: 15,
      accountingDate: '2026-11-28',
      note: '独立装备费'
    }]
  };
  const html = page.detail(state, lease);
  assert.match(html, /<b>跨号订单<\/b>/);
  assert.match(html, /本号收入/);
  assert.match(html, /本号成本/);
  assert.match(html, /跨号订单，收入未分配/);
  assert.match(html, /data-act="rental-open-order" data-order="order-a"/);
  assert.equal((html.match(/展开 2 段使用明细/g) || []).length, 1);
  assert.match(html, /独立号钱/);
  assert.match(html, /独立装备费/);
  assert.match(html, /¥2\.00 \/ 顶/);
  assert.match(html, /3000 哈夫币 \/ 件/);
});

test('adding a new lease round creates a distinct id and cycle id while preserving defaults and units', () => {
  const first = M.leaseFromRow({
    id: 'lease-old',
    remark: 'A 号',
    loginAccount: 'account-a',
    ratio: 50,
    helmetPrice: 2,
    helmetPriceUnit: 'cny',
    armorPrice: 3000,
    armorPriceUnit: 'game',
    settlementMode: 'whole'
  }, { now: '2026-11-28T08:00:00.000Z', idFactory: () => 'lease-old' });
  const next = M.leaseFromRow({
    id: 'lease-new',
    remark: 'A 号',
    loginAccount: 'account-a',
    ratio: 50,
    helmetPrice: 2,
    helmetPriceUnit: 'cny',
    armorPrice: 3000,
    armorPriceUnit: 'game',
    settlementMode: 'whole'
  }, { now: '2026-11-28T09:00:00.000Z', idFactory: () => 'lease-new' });
  assert.equal(first.id, 'lease-old');
  assert.equal(first.cycleId, 'cycle-lease-old');
  assert.equal(next.id, 'lease-new');
  assert.equal(next.cycleId, 'cycle-lease-new');
  assert.notEqual(first.cycleId, next.cycleId);
  assert.equal(next.defaultHelmetPrice, 2);
  assert.equal(next.defaultHelmetPriceUnit, 'cny');
  assert.equal(next.defaultArmorPrice, 3000);
  assert.equal(next.defaultArmorPriceUnit, 'game');
});
