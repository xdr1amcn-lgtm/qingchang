const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const domain = require('./domain');
const rentalModel = require('./rental-model');
const quickLedger = require('./quick-ledger');
const orderFlow = require('./order-flow');
const accountingLedger = require('./accounting-ledger');

function loadPage() {
  const context = vm.createContext({
    window: {
      qingchangDomain: domain,
      QingchangRentalModel: rentalModel,
      QingchangQuickLedger: quickLedger,
      QingchangOrderFlow: orderFlow,
      QingchangAccountingLedger: accountingLedger
    },
    console
  });
  vm.runInContext(fs.readFileSync(require.resolve('./rental-page'), 'utf8'), context);
  return context.window.QingchangRentalPage;
}

function lease(overrides = {}) {
  return {
    id: 'lease-1',
    cycleId: 'cycle-1',
    remark: '测试租号',
    loginAccount: 'test-account',
    platform: 'QQ区',
    region: '华东',
    settlementMode: 'whole',
    defaultCoinPerYuan: 500000,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides
  };
}

function segment(id, leaseId, at) {
  return {
    id,
    rentalLeaseId: leaseId,
    accountName: leaseId,
    useStartedAt: at,
    useEndedAt: new Date(new Date(at).getTime() + 3600000).toISOString()
  };
}

function order(id, income, segments, completedAt) {
  return {
    id,
    name: `订单 ${id}`,
    status: '已完成',
    income,
    expenses: 0,
    billingMode: 'none',
    segments,
    createdAt: completedAt,
    completedAt
  };
}

function baseState(overrides = {}) {
  return {
    rentalLeases: [lease()],
    rentalSettlements: [],
    accountingExpenses: [],
    quickEntries: [],
    orders: [],
    settings: { quick: quickLedger.defaultQuickSettings() },
    ...overrides
  };
}

test('rental detail shows twelve orders and one whole-lease settlement', () => {
  const page = loadPage();
  const orders = [];
  for (let day = 1; day <= 3; day += 1) {
    for (let index = 1; index <= 4; index += 1) {
      const at = `2026-11-0${day}T0${index}:00:00.000Z`;
      orders.push(order(`${day}-${index}`, 100, [segment(`s-${day}-${index}`, 'lease-1', at)], at));
    }
  }
  const state = baseState({ orders });
  const settled = accountingLedger.upsertRentalSettlement(state, {
    leaseId: 'lease-1',
    method: 'actual',
    actualAmount: 120,
    markReturned: true
  }, { now: '2026-11-03T12:00:00.000Z', idFactory: () => 'settlement-1' });
  const html = page.detail(settled.state, settled.state.rentalLeases[0]);
  assert.match(html, /接单数[\s\S]*12 单/);
  assert.match(html, /确认收入[\s\S]*¥1200\.00/);
  assert.match(html, /已入账号钱[\s\S]*¥120\.00/);
  assert.match(html, /扣除号钱后收益[\s\S]*¥1080\.00/);
  assert.match(html, /还号统一结/);
  assert.match(html, /整期结算已保存/);
  assert.equal((html.match(/data-act="rental-open-order"/g) || []).length, 12);
});

test('multiple uses of one lease in one order stay collapsed into one order row', () => {
  const page = loadPage();
  const shared = order('same', 300, [
    segment('use-a', 'lease-1', '2026-11-04T01:00:00.000Z'),
    segment('use-b', 'lease-1', '2026-11-04T03:00:00.000Z')
  ], '2026-11-04T05:00:00.000Z');
  const state = baseState({ orders: [shared] });
  const html = page.detail(state, state.rentalLeases[0]);
  assert.match(html, /订单 same/);
  assert.equal((html.match(/data-act="rental-open-order"/g) || []).length, 1);
  assert.match(html, /第 1 段/);
  assert.match(html, /第 2 段/);
});

test('cross-lease income is not duplicated when it has not been allocated', () => {
  const page = loadPage();
  const leases = [
    lease({ id: 'lease-a', remark: 'A 号', settlementMode: 'per-order' }),
    lease({ id: 'lease-b', cycleId: 'cycle-b', remark: 'B 号', settlementMode: 'per-order' })
  ];
  const shared = {
    ...order('cross', 300, [
      segment('use-a', 'lease-a', '2026-11-05T01:00:00.000Z'),
      segment('use-b', 'lease-b', '2026-11-05T03:00:00.000Z')
    ], '2026-11-05T05:00:00.000Z'),
    billingBasis: 'asset'
  };
  const state = baseState({ rentalLeases: leases, orders: [shared] });
  const html = page.detail(state, leases[0]);
  assert.match(html, /收入未分配/);
  assert.match(html, /跨号订单，整单 ¥300\.00 未分配到本号/);
  assert.match(html, /确认收入[\s\S]*¥0\.00/);
});

test('rental list shows the latest remaining balance and only offers a default star when several leases are available', () => {
  const page = loadPage();
  const baseLease = lease({ initialHaufcoin: 100000000, initialTotalAsset: 300000000 });
  const second = lease({
    id: 'lease-2',
    cycleId: 'cycle-2',
    loginAccount: 'test-account-2'
  });
  const state = baseState({
    rentalLeases: [baseLease, second],
    quickEntries: [{
      id: 'quick-balance',
      status: 'confirmed',
      income: 100,
      rentalMode: 'balance-manual',
      rentalLeaseId: baseLease.id,
      confirmedAt: '2026-12-01T03:00:00.000Z',
      segments: [{
        id: 'quick-balance-seg',
        rentalLeaseId: baseLease.id,
        useStartedAt: '2026-12-01T01:00:00.000Z',
        useEndedAt: '2026-12-01T02:00:00.000Z',
        startCashBalance: 100000000,
        endCashBalance: 80000000,
        startTotal: 300000000,
        endTotal: 280000000
      }]
    }]
  });
  const html = page.render(state, { filter: 'all' });
  assert.match(html, /剩余余额/);
  assert.match(html, /8,000 万/);
  assert.match(html, /总资产 2\.8 亿/);
  assert.match(html, /data-act="rental-set-default"/);
  assert.match(html, /设为默认/);
  assert.match(html, /<th class="rental-col-platform">登录大区<\/th>/);
  assert.doesNotMatch(html, /登录平台 \/ 区服/);
  assert.doesNotMatch(html, /QQ区 \/ Q区|微信区 \/ V区/);

  const singleLeaseHtml = page.render(baseState(), { filter: 'all' });
  assert.doesNotMatch(singleLeaseHtml, /data-act="rental-set-default"/);
});

test('selected rental detail switches the table to compact columns without losing actions', () => {
  const page = loadPage();
  const html = page.render(baseState(), { filter: 'all', selectedId: 'lease-1' });
  assert.match(html, /<table class="table rental-table is-compact">/);
  assert.match(html, /class="rental-col-name"/);
  assert.match(html, /class="rental-col-balance"/);
  assert.match(html, /class="rental-col-status"/);
  assert.match(html, /class="rental-col-actions"/);
  assert.match(html, /class="rental-col-source"/);
  assert.match(html, /class="rental-col-expiry"/);
  const css = fs.readFileSync(require.resolve('./rental-page.css'), 'utf8');
  assert.match(css, /\.rental-table\.is-compact \.rental-col-source,[\s\S]*\.rental-col-expiry\{[\s\S]*display:none/);
  assert.match(css, /\.rental-workspace-grid\.has-selection \.rental-records \.table-wrap\{[\s\S]*max-width:100%/);
});

test('rental editor keeps one login-region field, preserves historical legacy values and switches default price rows', () => {
  const app = fs.readFileSync(require.resolve('./app'), 'utf8');
  const css = fs.readFileSync(require.resolve('./rental-page.css'), 'utf8');
  assert.match(app, /<label for="m-rental-platform">登录大区<\/label>/);
  assert.doesNotMatch(app, /<label for="m-rental-region">区服<\/label>/);
  assert.match(app, /<input id="m-rental-region" type="hidden" value="\$\{esc\(preservedRegion\)\}">/);
  assert.match(app, /QingchangRentalModel\.logicalRegion\(platform,value\('region'\)\)/);
  assert.match(app, /function syncRentalDefaultPriceRows\(\)\{[\s\S]*data-rental-default-price/);
  assert.match(app, /target\.id==='m-rental-suit-mode'[\s\S]*accountModal\?\.kind==='rental-edit'[\s\S]*syncRentalDefaultPriceRows\(\)/);
  assert.match(app, /<option value=""[^>]*>选单位<\/option>/);
  assert.match(css, /\.rental-default-price-row:not\(\.is-open\)\{display:none\}/);
  assert.match(css, /\.rental-price-control\{display:flex;flex-wrap:nowrap/);
  assert.match(css, /\.settings-price-control\.rental-price-control select\{box-sizing:border-box;flex:0 0 108px;width:108px;min-width:108px;max-width:108px;padding-right:28px;white-space:nowrap\}/);
  assert.match(css, /\.rental-price-control input\{flex:1 1 auto;min-width:0\}/);
});

test('rental detail keeps balance calibration inline and exposes undo', () => {
  const page = loadPage();
  const current = lease({
    initialHaufcoin: 100000000,
    initialTotalAsset: 300000000,
    balanceCalibration: {
      haufcoin: 95000000,
      totalAsset: 290000000,
      at: '2026-12-01T08:00:00.000Z',
      note: '手动核对'
    }
  });
  const html = page.detail(baseState({ rentalLeases: [current] }), current, { calibrationOpen: true });
  assert.match(html, /当前余额与消耗/);
  assert.match(html, /9,500 万/);
  assert.match(html, /当前余额以手动校准为准/);
  assert.match(html, /data-rental-balance-calibrate-collapse/);
  assert.match(html, /data-act="rental-balance-calibration-save"/);
  assert.match(html, /data-act="rental-balance-calibration-clear"/);
  assert.match(html, /撤销校准/);
  assert.match(html, /class="rental-balance-primary"/);
  assert.match(html, /class="rental-balance-secondary"/);
  assert.equal((html.match(/class="rental-balance-secondary"/g) || []).length, 1);
  const css = fs.readFileSync(require.resolve('./rental-page.css'), 'utf8');
  assert.match(css, /\.rental-balance-amount-row>b\{[\s\S]*white-space:nowrap/);
  assert.match(css, /\.rental-balance-secondary b\{[\s\S]*white-space:nowrap/);
});
