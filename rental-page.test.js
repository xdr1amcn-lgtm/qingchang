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
