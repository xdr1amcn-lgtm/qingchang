const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('./accounting-ledger');
const Q = require('./quick-ledger');
const { encryptBackup, decryptBackup } = require('./backup-crypto');

function lease(id, overrides = {}) {
  return {
    id,
    cycleId: `cycle-${id}`,
    loginAccount: `account-${id}`,
    remark: id,
    platform: 'QQ区',
    region: '华东',
    settlementMode: 'whole',
    defaultCoinPerYuan: 500000,
    returnedAt: '',
    archivedAt: '',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides
  };
}

function segment(id, leaseId, overrides = {}) {
  return {
    id,
    rentalLeaseId: leaseId,
    accountName: leaseId,
    startTotal: 300000000,
    endTotal: 240000000,
    coinPerYuan: 500000,
    useStartedAt: '2026-11-01T08:00:00.000Z',
    useEndedAt: '2026-11-01T09:00:00.000Z',
    ...overrides
  };
}

function order(id, status, income, segments, overrides = {}) {
  return {
    id,
    name: `订单-${id}`,
    status,
    income,
    expenses: 0,
    billingMode: 'rental',
    billingBasis: 'asset',
    segments,
    createdAt: '2026-11-01T08:00:00.000Z',
    completedAt: ['已完成'].includes(status) ? '2026-11-01T10:00:00.000Z' : null,
    ...overrides
  };
}

function state(overrides = {}) {
  return {
    version: 1,
    accounts: [],
    orders: [],
    rentalLeases: [],
    rentalSettlements: [],
    quickEntries: [],
    accountingExpenses: [],
    settings: { quick: Q.defaultQuickSettings(), shortcuts: {} },
    ...overrides
  };
}

test('unified summary counts confirmed quick and detailed records once per day', () => {
  const quick = Q.emptyEntry('2026-11-01T08:00:00.000Z', () => 'quick-1');
  Object.assign(quick, {
    status: 'confirmed',
    confirmedAt: '2026-11-01T10:00:00.000Z',
    accountingDate: '2026-11-01',
    income: 100,
    rentalMode: 'manual',
    actualRentalFee: 20,
    otherExpenses: 5,
    net: 75
  });
  const detailed = order('order-1', '已完成', 300, [], { billingMode: 'none' });
  const data = state({ quickEntries: [quick], orders: [detailed] });
  const summary = A.summaryForDate(data, '2026-11-01');
  assert.equal(summary.income, 400);
  assert.equal(summary.rentalCost, 20);
  assert.equal(summary.otherExpense, 5);
  assert.equal(summary.net, 375);
  assert.equal(A.unifiedRecords(data).filter(record => record.confirmed).length, 2);
});

test('one order linked from the quick editor stays one canonical order', () => {
  const quick = Q.emptyEntry('2026-11-01T08:00:00.000Z', () => 'quick-linked');
  Object.assign(quick, {
    orderId: 'order-1',
    status: 'confirmed',
    confirmedAt: '2026-11-01T10:00:00.000Z',
    accountingDate: '2026-11-01',
    income: 300,
    rentalMode: 'manual',
    actualRentalFee: 10,
    otherExpenses: 0,
    net: 290
  });
  const data = state({
    quickEntries: [quick],
    orders: [order('order-1', '已完成', 300, [], { billingMode: 'rental', actualRentalFee: 10, quickEntryId: 'quick-linked' })]
  });
  assert.equal(A.unifiedRecords(data).filter(record => record.confirmed).length, 1);
  assert.equal(A.summaryForDate(data, '2026-11-01').net, 290);
});

test('a pure-coin plus ammo cost stays on one canonical order', () => {
  const breakdown = Q.balanceBreakdown({
    ratioCoinPerYuan: 500000,
    cashBillableCoins: 4000000,
    itemCashRule: 'asset-only',
    suitBillingMode: 'suit',
    suitQty: 0,
    suitPrice: 6,
    suitPriceUnit: 'cny',
    ammoQty: 1,
    ammoPrice: 2,
    ammoPriceUnit: 'cny'
  });
  assert.equal(breakdown.cashFee, 8);
  assert.equal(breakdown.ammoFee, 2);
  assert.equal(breakdown.totalFee, 10);

  const quick = Q.emptyEntry('2026-11-01T08:00:00.000Z', () => 'quick-linked');
  Object.assign(quick, {
    orderId: 'order-1',
    status: 'confirmed',
    confirmedAt: '2026-11-01T10:00:00.000Z',
    accountingDate: '2026-11-01',
    income: 300,
    rentalMode: 'manual',
    actualRentalFee: breakdown.totalFee,
    otherExpenses: 0,
    net: 300 - breakdown.totalFee
  });
  const data = state({
    quickEntries: [quick],
    orders: [order('order-1', '已完成', 300, [], {
      billingMode: 'rental',
      actualRentalFee: breakdown.totalFee,
      quickEntryId: 'quick-linked'
    })]
  });
  assert.equal(A.unifiedRecords(data).filter(record => record.confirmed).length, 1);
  assert.equal(A.summaryForDate(data, '2026-11-01').net, 290);
});

test('twelve orders on one lease settle once and split income across days correctly', () => {
  const orders = [];
  const days = ['2026-11-01', '2026-11-02', '2026-11-03'];
  for (let day = 0; day < 3; day += 1) {
    for (let index = 0; index < 4; index += 1) {
      const id = `${day + 1}-${index + 1}`;
      orders.push(order(id, '已完成', 100, [segment(`s-${id}`, 'lease-1')], {
        completedAt: `${days[day]}T10:0${index}:00.000Z`
      }));
    }
  }
  let data = state({ rentalLeases: [lease('lease-1')], orders });
  const settled = A.upsertRentalSettlement(data, {
    leaseId: 'lease-1',
    method: 'actual',
    actualAmount: 120,
    markReturned: true
  }, { now: '2026-11-03T12:00:00.000Z', idFactory: () => 'settlement-1' });
  data = settled.state;
  const again = A.upsertRentalSettlement(data, {
    leaseId: 'lease-1',
    method: 'actual',
    actualAmount: 120,
    markReturned: true
  }, { now: '2026-11-03T12:05:00.000Z', idFactory: () => 'settlement-2' });
  data = again.state;
  assert.equal(data.rentalSettlements.length, 1);
  assert.equal(data.rentalSettlements[0].id, 'settlement-1');
  const detail = A.leaseSummary(data, 'lease-1');
  assert.equal(detail.orderCount, 12);
  assert.equal(detail.income, 1200);
  assert.equal(detail.cost, 120);
  assert.equal(detail.profit, 1080);
  const day3 = A.summaryForDate(data, '2026-11-03');
  assert.equal(day3.income, 400);
  assert.equal(day3.rentalCost, 120);
  assert.equal(day3.net, 280);
});

test('a cross-lease order counts once in the total and stays unallocated until shares are set', () => {
  const shared = order('shared', '已完成', 300, [
    segment('s-a', 'lease-a'),
    segment('s-b', 'lease-b')
  ], { completedAt: '2026-11-03T10:00:00.000Z' });
  let data = state({
    rentalLeases: [lease('lease-a', { settlementMode: 'per-order' }), lease('lease-b', { settlementMode: 'per-order' })],
    orders: [shared]
  });
  assert.equal(A.summaryForDate(data, '2026-11-03').income, 300);
  const a = A.leaseSummary(data, 'lease-a');
  const b = A.leaseSummary(data, 'lease-b');
  assert.equal(a.income, 0);
  assert.equal(b.income, 0);
  assert.equal(a.unallocatedCount, 1);
  data = A.setOrderIncomeAllocations(data, 'shared', { 'lease-a': 180, 'lease-b': 120 });
  assert.equal(A.leaseSummary(data, 'lease-a').income, 180);
  assert.equal(A.leaseSummary(data, 'lease-b').income, 120);
  assert.equal(A.summaryForDate(data, '2026-11-03').income, 300);
});

test('whole-lease settlement refuses to stack on top of a formal per-order cost', () => {
  const data = state({
    rentalLeases: [lease('lease-1', { settlementMode: 'per-order' })],
    orders: [order('order-1', '已完成', 100, [segment('s-1', 'lease-1')])]
  });
  assert.equal(A.hasFormalPerOrderCost(data, 'lease-1'), true);
  assert.throws(() => A.upsertRentalSettlement(data, {
    leaseId: 'lease-1',
    method: 'actual',
    actualAmount: 20
  }), /已有按单号钱/);
});

test('explicit zero actual rent is valid and settlement update keeps one id', () => {
  const data = state({ rentalLeases: [lease('lease-1')] });
  const first = A.upsertRentalSettlement(data, {
    leaseId: 'lease-1',
    method: 'actual',
    actualAmount: 0
  }, { now: '2026-11-03T12:00:00.000Z', idFactory: () => 'settlement-zero' });
  const updated = A.upsertRentalSettlement(first.state, {
    leaseId: 'lease-1',
    method: 'actual',
    actualAmount: 5
  }, { now: '2026-11-03T12:10:00.000Z', idFactory: () => 'must-not-be-used' });
  assert.equal(updated.state.rentalSettlements.length, 1);
  assert.equal(updated.state.rentalSettlements[0].id, 'settlement-zero');
  assert.equal(updated.state.rentalSettlements[0].amount, 5);
});

test('asset increase and incomplete balances do not silently become zero', () => {
  assert.match(A.settlementEstimate({ method: 'asset', startTotal: 100, endTotal: 120, ratioCoinPerYuan: 10 }).issues[0], /总资产比开始时多/);
  assert.match(A.settlementEstimate({ method: 'cash', ratioCoinPerYuan: 10 }).issues[0], /哈夫币余额/);
  assert.throws(() => A.upsertRentalSettlement(state({ rentalLeases: [lease('lease-1')] }), {
    leaseId: 'lease-1',
    method: 'asset',
    startTotal: 100,
    endTotal: 120,
    ratioCoinPerYuan: 10
  }), /总资产比开始时多/);
});

test('helmet and armor mode switches instead of charging both ways', () => {
  const common = {
    ratioCoinPerYuan: 500000,
    startCashBalance: 10000000,
    endCashBalance: 9000000,
    itemCashRule: 'asset-only',
    suitQty: 1,
    suitPrice: 6,
    suitPriceUnit: 'cny',
    helmetQty: 1,
    helmetPrice: 2,
    helmetPriceUnit: 'cny',
    armorQty: 1,
    armorPrice: 3,
    armorPriceUnit: 'cny',
    ammoQty: 0
  };
  const suit = Q.balanceBreakdown({ ...common, suitBillingMode: 'suit' });
  const split = Q.balanceBreakdown({ ...common, suitBillingMode: 'split' });
  assert.equal(suit.suitFee, 6);
  assert.equal(split.helmet.fee, 2);
  assert.equal(split.armor.fee, 3);
  assert.equal(split.suitFee, 5);
  assert.equal(split.totalFee, 7);
  assert.notEqual(split.suitFee, 11);
});

test('whole-lease cash settlement treats optional gear as separately agreed charges', () => {
  const common = {
    method: 'cash',
    ratioCoinPerYuan: 500000,
    billableCoins: 4000000,
    itemCashRule: 'asset-only',
    suitQty: 1,
    suitPrice: 6,
    suitPriceUnit: 'cny',
    helmetQty: 1,
    helmetPrice: 2,
    helmetPriceUnit: 'cny',
    armorQty: 1,
    armorPrice: 3,
    armorPriceUnit: 'cny',
    ammoQty: 0
  };
  const suit = A.settlementEstimate({ ...common, suitBillingMode: 'suit' });
  const split = A.settlementEstimate({ ...common, suitBillingMode: 'split' });
  assert.equal(suit.complete, true);
  assert.equal(suit.amount, 14);
  assert.equal(split.complete, true);
  assert.equal(split.amount, 13);
});

test('old entries and old order amounts survive migration, restart and encrypted restore unchanged', () => {
  const oldQuick = {
    id: 'old-quick',
    status: 'confirmed',
    accountingDate: '2026-10-01',
    income: 88,
    rentalMode: 'manual',
    actualRentalFee: 13,
    otherExpenses: 2,
    net: 73,
    segments: [{ suitQty: 2, suitPrice: 6, suitPriceUnit: 'cny' }]
  };
  const oldOrder = order('old-order', '已完成', 260, [segment('old-seg', 'lease-old')], {
    completedAt: '2026-10-02T10:00:00.000Z',
    actualRentalFee: 77
  });
  let data = state({
    quickEntries: [oldQuick],
    orders: [oldOrder],
    rentalLeases: [lease('lease-old', { cycleId: '' })]
  });
  delete data.rentalSettlements;
  delete data.accountingExpenses;
  assert.equal(A.migrate(data), true);
  assert.equal(data.quickEntries[0].income, 88);
  assert.equal(data.quickEntries[0].segments[0].suitPrice, 6);
  assert.equal(data.orders[0].income, 260);
  const encrypted = encryptBackup(data, 'test-password');
  const restored = decryptBackup(encrypted, 'test-password');
  assert.equal(restored.quickEntries[0].net, 73);
  assert.equal(restored.orders[0].actualRentalFee, 77);
  assert.equal(restored.quickEntries[0].segments[0].suitPriceUnit, 'cny');
});

test('a whole-lease draft stays pending and confirmation reuses the same settlement', () => {
  let data = state({ rentalLeases: [lease('lease-draft')] });
  const drafted = A.upsertRentalSettlement(data, {
    leaseId: 'lease-draft',
    method: 'asset',
    ratioCoinPerYuan: 500000,
    confirmed: false
  }, { now: '2026-11-05T12:00:00.000Z', idFactory: () => 'settlement-draft' });
  data = drafted.state;
  assert.equal(data.rentalSettlements[0].status, 'draft');
  assert.equal(data.rentalLeases[0].returnedAt, '');
  assert.equal(A.summaryForDate(data, '2026-11-05').rentalCost, 0);
  assert.equal(A.summaryForDate(data, '2026-11-05').pendingWhole, 1);
  assert.equal(A.leaseSummary(data, 'lease-draft').pendingWhole, true);

  const confirmed = A.upsertRentalSettlement(data, {
    leaseId: 'lease-draft',
    method: 'actual',
    actualAmount: 0,
    markReturned: true
  }, { now: '2026-11-05T12:05:00.000Z', idFactory: () => 'must-not-be-used' });
  assert.equal(confirmed.state.rentalSettlements.length, 1);
  assert.equal(confirmed.state.rentalSettlements[0].id, 'settlement-draft');
  assert.equal(confirmed.state.rentalSettlements[0].status, 'confirmed');
  assert.equal(confirmed.state.rentalSettlements[0].amount, 0);
  assert.ok(confirmed.state.rentalLeases[0].returnedAt);
});

test('independent expenses keep paid lease costs separate from other spending', () => {
  const data = state({
    rentalLeases: [lease('lease-expense')],
    accountingExpenses: [
      {
        id: 'expense-rent',
        kind: 'rental',
        amount: 120,
        leaseId: 'lease-expense',
        status: 'confirmed',
        accountingDate: '2026-11-06',
        note: '整期补付'
      },
      {
        id: 'expense-other',
        kind: 'other',
        amount: 20,
        status: 'confirmed',
        accountingDate: '2026-11-06',
        note: '软件订阅'
      }
    ]
  });
  const summary = A.summaryForDate(data, '2026-11-06');
  assert.equal(summary.rentalCost, 120);
  assert.equal(summary.otherExpense, 20);
  assert.equal(summary.net, -140);
  assert.equal(A.unifiedRecords(data).find(record => record.refId === 'expense-rent').expenseKind, 'rental');
});

test('settlement screenshot values and file references stay with the same lease cycle', () => {
  const shot = 'data:image/jpeg;base64,c2NyZWVuc2hvdA==';
  const file = { path: 'D:/isolated/startCash.qcimg', encrypted: true, bytes: 123 };
  let data = state({ rentalLeases: [lease('lease-shot', { cycleId: 'cycle-shot' })] });
  const saved = A.upsertRentalSettlement(data, {
    leaseId: 'lease-shot',
    method: 'actual',
    actualAmount: 50,
    startCashShot: shot,
    startCashFile: file
  }, { now: '2026-11-07T10:00:00.000Z', idFactory: () => 'settlement-shot' });
  const updated = A.upsertRentalSettlement(saved.state, {
    id: 'settlement-shot',
    leaseId: 'lease-shot',
    method: 'actual',
    actualAmount: 55
  }, { now: '2026-11-07T10:05:00.000Z' });
  assert.equal(updated.state.rentalSettlements[0].cycleId, 'cycle-shot');
  assert.equal(updated.state.rentalSettlements[0].snapshots.startCash, shot);
  assert.equal(updated.state.rentalSettlements[0].snapshotFiles.startCash.path, file.path);
});

test('quick entries keep and expose their rental lease attribution', () => {
  const segment = Q.normalizeSegment({
    id: 'quick-segment',
    rentalLeaseId: 'lease-quick',
    accountLabel: 'A 号'
  }, '2026-11-08T10:00:00.000Z', () => 'generated');
  assert.equal(segment.rentalLeaseId, 'lease-quick');
  const quick = {
    ...Q.emptyEntry('2026-11-08T09:00:00.000Z', () => 'quick-lease'),
    billingOption: 'actual',
    rentalMode: 'manual',
    rentalLeaseId: 'lease-quick',
    status: 'confirmed',
    confirmedAt: '2026-11-08T10:00:00.000Z',
    accountingDate: '2026-11-08',
    income: 100,
    actualRentalFee: 20
  };
  const data = state({
    rentalLeases: [lease('lease-quick', { settlementMode: 'per-order' })],
    quickEntries: [quick]
  });
  const record = A.unifiedRecords(data).find(item => item.kind === 'quick');
  assert.deepEqual(record.leaseIds, ['lease-quick']);
  const summary = A.leaseSummary(data, 'lease-quick');
  assert.equal(summary.orderCount, 1);
  assert.equal(summary.income, 100);
  assert.equal(summary.cost, 20);
  assert.equal(summary.profit, 80);
});

test('quick preview skips per-order rent only for whole-lease links', () => {
  const data = state({
    rentalLeases: [
      lease('lease-whole'),
      lease('lease-segment-whole'),
      lease('lease-per-order', { settlementMode: 'per-order' })
    ]
  });
  const wholeEntry = {
    ...Q.emptyEntry('2026-11-08T09:00:00.000Z', () => 'quick-whole-preview'),
    billingOption: 'coin',
    rentalMode: 'manual',
    rentalLeaseId: 'lease-whole',
    income: 300,
    actualRentalFee: 8,
    otherExpenses: 0
  };
  assert.deepEqual(A.quickEntryPreview(data, wholeEntry), {
    leaseIds: ['lease-whole'],
    pendingWhole: true,
    net: 300
  });

  const segmentLinked = {
    ...wholeEntry,
    rentalLeaseId: '',
    segments: [segment('quick-segment-whole', 'lease-segment-whole')]
  };
  assert.equal(A.quickEntryPreview(data, segmentLinked).pendingWhole, true);
  assert.equal(A.quickEntryPreview(data, segmentLinked).net, 300);

  const perOrder = {
    ...wholeEntry,
    rentalLeaseId: 'lease-per-order'
  };
  assert.deepEqual(A.quickEntryPreview(data, perOrder), {
    leaseIds: ['lease-per-order'],
    pendingWhole: false,
    net: 292
  });
});

test('whole-lease settlement extras default and explicit open state follow entered values', () => {
  const empty = { suitQty: 0, helmetQty: 0, armorQty: 0, ammoQty: 0, otherCharges: [] };
  assert.equal(A.rentalSettlementExtrasOpen(empty), false);
  assert.equal(A.rentalSettlementExtrasOpen({ ...empty, helmetQty: 1 }), true);
  assert.equal(A.rentalSettlementExtrasOpen({ ...empty, otherCharges: [{ label: '运输费', amount: 0 }] }), true);
  assert.equal(A.rentalSettlementExtrasOpen({ ...empty, ammoQty: 2 }, false), false);
  assert.equal(A.rentalSettlementExtrasOpen(empty, true), true);
});

test('a whole-lease quick settlement never writes a formal zero fee onto the order', () => {
  const quick = {
    ...Q.emptyEntry('2026-11-08T09:00:00.000Z', () => 'quick-whole'),
    orderId: 'order-whole',
    status: 'confirmed',
    income: 300,
    rentalMode: 'none',
    rentalLeaseId: 'lease-whole',
    actualRentalFee: 0
  };
  const data = state({
    rentalLeases: [lease('lease-whole')],
    quickEntries: [quick],
    orders: [order('order-whole', '进行中', 300, [segment('whole-segment', 'lease-whole')], {
      actualRentalFee: null,
      billingMode: 'rental'
    })]
  });
  const next = A.saveLinkedQuickOrder(data, quick);
  assert.equal(next.orders[0].billingMode, 'rental');
  assert.equal(next.orders[0].actualRentalFee, null);
  assert.equal(A.hasFormalPerOrderCost(next, 'lease-whole'), false);
});

test('single-lease actual cost overrides segment estimates in lease detail', () => {
  const actualOrder = order('actual-order', '已完成', 300, [segment('actual-segment', 'lease-1')], {
    billingMode: 'rental',
    actualRentalFee: 17
  });
  const data = state({
    rentalLeases: [lease('lease-1', { settlementMode: 'per-order' })],
    orders: [actualOrder]
  });
  const summary = A.leaseSummary(data, 'lease-1');
  assert.equal(summary.formalCost, 17);
  assert.equal(summary.cost, 17);
  assert.equal(summary.profit, 283);
});

test('independent paid lease money is included in lease detail without replacing the settlement', () => {
  const data = state({
    rentalLeases: [lease('lease-1')],
    orders: [order('order-1', '已完成', 300, [segment('segment-1', 'lease-1')])],
    rentalSettlements: [{
      id: 'settlement-1',
      leaseId: 'lease-1',
      cycleId: 'cycle-lease-1',
      status: 'confirmed',
      amount: 120,
      estimatedAmount: 110,
      accountingDate: '2026-11-03'
    }],
    accountingExpenses: [{
      id: 'extra-1',
      kind: 'rental',
      leaseId: 'lease-1',
      status: 'confirmed',
      amount: 15,
      accountingDate: '2026-11-04',
      note: '独立装备费'
    }]
  });
  const summary = A.leaseSummary(data, 'lease-1');
  assert.equal(summary.settledCost, 120);
  assert.equal(summary.independentCost, 15);
  assert.equal(summary.cost, 135);
  assert.equal(summary.profit, 165);
  assert.equal(summary.independentExpenses[0].id, 'extra-1');
});

test('an actual settlement amount keeps the calculation method estimate for comparison', () => {
  const data = state({ rentalLeases: [lease('lease-1')] });
  const result = A.upsertRentalSettlement(data, {
    leaseId: 'lease-1',
    estimateMethod: 'asset',
    startTotal: 300000000,
    endTotal: 240000000,
    ratioCoinPerYuan: 500000,
    actualAmount: 120
  }, { now: '2026-11-09T10:00:00.000Z', idFactory: () => 'settlement-compare' });
  const record = result.state.rentalSettlements[0];
  assert.equal(record.estimateMethod, 'asset');
  assert.equal(record.estimatedAmount, 120);
  assert.equal(record.amount, 120);

  const changed = A.upsertRentalSettlement(result.state, {
    leaseId: 'lease-1',
    estimateMethod: 'asset',
    startTotal: 300000000,
    endTotal: 240000000,
    ratioCoinPerYuan: 500000,
    actualAmount: 125
  }, { now: '2026-11-09T10:05:00.000Z' });
  assert.equal(changed.state.rentalSettlements[0].estimatedAmount, 120);
  assert.equal(changed.state.rentalSettlements[0].amount, 125);
});

test('split orders use owner take-home in daily, period, and lease summaries', () => {
  const data = state({
    rentalLeases: [lease('lease-split', { settlementMode: 'per-order' })],
    orders: [order('split-order', '已完成', 100, [segment('segment-split', 'lease-split')], {
      commissionRate: 10,
      splitCount: 2,
      actualRentalFee: 20
    })]
  });
  const record = A.unifiedRecords(data).find(item => item.refId === 'split-order');
  assert.equal(record.income, 100);
  assert.equal(record.commissionAmount, 10);
  assert.equal(record.afterCommission, 90);
  assert.equal(record.takeHome, 45);
  assert.equal(record.splitCount, 2);
  assert.equal(record.net, 25);

  for (const summary of [
    A.summaryForDate(data, '2026-11-01'),
    A.summaryForPeriod(data, 'week', '2026-11-01'),
    A.summaryForPeriod(data, 'month', '2026-11-01')
  ]) {
    assert.equal(summary.grossIncome, 100);
    assert.equal(summary.afterCommission, 90);
    assert.equal(summary.takeHome, 45);
    assert.equal(summary.income, 45);
    assert.equal(summary.net, 25);
  }

  const leaseDetail = A.leaseSummary(data, 'lease-split');
  assert.equal(leaseDetail.grossIncome, 100);
  assert.equal(leaseDetail.income, 45);
  assert.equal(leaseDetail.profit, 25);
});

test('lease balance follows confirmed records, allows undoable calibration and recalculates after edits', () => {
  const leaseRow = lease('lease-balance', {
    initialHaufcoin: 100000000,
    initialTotalAsset: 300000000,
    balanceCalibration: null
  });
  const entry = Q.normalizeEntry({
    id: 'quick-balance',
    status: 'confirmed',
    confirmedAt: '2026-12-01T10:00:00.000Z',
    accountingDate: '2026-12-01',
    income: 100,
    rentalMode: 'balance-manual',
    rentalLeaseId: leaseRow.id,
    actualRentalFee: 10,
    otherExpenses: 0,
    segments: [Q.normalizeSegment({
      id: 'quick-balance-seg',
      rentalLeaseId: leaseRow.id,
      startedAt: '2026-12-01T08:00:00.000Z',
      endedAt: '2026-12-01T09:00:00.000Z',
      ratioCoinPerYuan: 500000,
      startCashBalance: 100000000,
      endCashBalance: 80000000,
      startTotal: 300000000,
      endTotal: 280000000
    }, '2026-12-01T10:00:00.000Z')]
  }, '2026-12-01T10:00:00.000Z');
  const data = state({ rentalLeases: [leaseRow], quickEntries: [entry] });

  let balance = A.leaseBalanceSummary(data, leaseRow);
  assert.equal(balance.currentHaufcoin, 80000000);
  assert.equal(balance.currentTotalAsset, 280000000);
  assert.equal(balance.haufcoinPercent, 80);
  assert.equal(balance.confirmedOrderCount, 1);

  data.rentalLeases[0].balanceCalibration = {
    haufcoin: 95000000,
    totalAsset: 290000000,
    at: '2026-12-01T11:00:00.000Z',
    note: '手动校准'
  };
  balance = A.leaseBalanceSummary(data, leaseRow);
  assert.equal(balance.currentHaufcoin, 95000000);
  assert.equal(balance.currentTotalAsset, 290000000);
  assert.equal(balance.haufcoinSource, 'calibration');

  data.rentalLeases[0].balanceCalibration = null;
  balance = A.leaseBalanceSummary(data, leaseRow);
  assert.equal(balance.currentHaufcoin, 80000000);

  data.quickEntries[0].segments[0].endCashBalance = 70000000;
  balance = A.leaseBalanceSummary(data, leaseRow);
  assert.equal(balance.currentHaufcoin, 70000000);

  data.quickEntries = [];
  balance = A.leaseBalanceSummary(data, leaseRow);
  assert.equal(balance.currentHaufcoin, 100000000);
  assert.equal(balance.currentTotalAsset, 300000000);
});

function cashPart(leaseId, start = 100000000, end = 96000000) {
  return { ...Q.newBalanceManualSegment({ defaultCoinPerYuan: 200000 }),
    id: `segment-${leaseId}`, rentalLeaseId: leaseId, startCashBalance: start, endCashBalance: end };
}

test('#01 confirmed quick and detailed fees survive a lease mode change, reload, and editing income', () => {
  const initial = state({ rentalLeases: [lease('A', { settlementMode: 'per-order' })] });
  const draft = { income: 100, rentalMode: 'balance-manual', segments: [cashPart('A')] };
  const saved = Q.saveEntry(initial, 'q', draft, { confirm: true });
  const detail = order('d', '已完成', 100, [segment('s', 'A')], { actualRentalFee: 20 });
  detail.rentalBooking = A.orderRentalBooking(saved.state, detail);
  saved.state.orders.push(detail);
  saved.state.rentalLeases[0].settlementMode = 'whole';
  const restored = JSON.parse(JSON.stringify(saved.state));
  Q.migrate(restored);
  A.migrate(restored);
  assert.deepEqual(A.unifiedRecords(restored).map(row => row.net), [80, 80]);
  assert.equal(A.leaseSummary(restored, 'A').formalCost, 40);
  assert.equal(require('./domain').netIncome(restored.orders[0]), 80);
  const corrected = Q.saveEntry(restored, 'q', { ...draft, income: 110 }, { confirm: true });
  assert.equal(corrected.entry.net, 90);
  const newDraft = Q.saveEntry(restored, 'new', draft, { confirm: true });
  assert.equal(newDraft.entry.net, 100);
  assert.equal(saved.entry.rentalBooking.parts[0].settledMode, 'per-order');
});

test('#01 legacy mixed quick totals and old actual order costs freeze on first migration', () => {
  const data = state({ rentalLeases: [lease('A', { settlementMode: 'per-order' }), lease('B')],
    quickEntries: [{ ...Q.emptyEntry(), id: 'legacy', status: 'confirmed', income: 100,
      rentalMode: 'balance-manual', segments: [cashPart('A'), cashPart('B')] }],
    orders: [order('legacy-order', '已完成', 100, [segment('s', 'B')], { actualRentalFee: 20 })] });
  A.migrate(data);
  assert.equal(A.migrate(data), false);
  data.rentalLeases[1].settlementMode = 'per-order';
  const rows = A.unifiedRecords(data);
  assert.equal(rows.find(row => row.refId === 'legacy').net, 100);
  assert.equal(rows.find(row => row.refId === 'legacy-order').net, 80);
  assert.equal(A.quickEntryPreview(data, data.quickEntries[0]).net, 100);
});

test('#02 mixed quick bill posts only immediate segments, even with an incomplete deferred segment', () => {
  const data = state({ rentalLeases: [lease('A', { settlementMode: 'per-order' }), lease('B')] });
  for (const end of [96000000, null]) {
    const draft = { ...Q.emptyEntry(), income: 100, rentalMode: 'balance-manual', billingOption: 'coin',
      segments: [cashPart('A'), cashPart('B', 100000000, end)] };
    assert.equal(Q.primaryActionForEntry(draft, data), 'confirm');
    assert.equal(A.quickEntryPreview(data, draft).net, 80);
    const saved = Q.saveEntry(data, 'mixed', draft, { confirm: true });
    assert.equal(saved.entry.net, 80);
    assert.equal(A.unifiedRecords(saved.state)[0].rentalCost, 20);
    assert.equal(A.leaseSummary(saved.state, 'A').formalCost, 20);
    assert.equal(A.leaseSummary(saved.state, 'B').formalCost, 0);
    assert.equal(A.hasFormalPerOrderCost(saved.state, 'A'), true);
    assert.equal(A.hasFormalPerOrderCost(saved.state, 'B'), false);
  }
});

test('#02 undivided mixed payment follows estimates, falls back to equal segments and preserves cents', () => {
  const data = state({ rentalLeases: [lease('A', { settlementMode: 'per-order' }), lease('B')] });
  const draft = { ...Q.emptyEntry(), income: 100, rentalMode: 'balance-manual', billingOption: 'coin', actualRentalFee: 30.01,
    segments: [cashPart('A'), cashPart('B', 100000000, 98000000)] };
  let saved = Q.saveEntry(data, 'mixed', draft, { confirm: true });
  assert.deepEqual(saved.entry.rentalBooking.parts.map(part => part.amount), [20.01, 10]);
  assert.equal(A.unifiedRecords(saved.state)[0].rentalCost, 20.01);
  draft.segments[1].endCashBalance = null;
  saved = Q.saveEntry(data, 'mixed', draft, { confirm: true });
  assert.deepEqual(saved.entry.rentalBooking.parts.map(part => part.amount), [15.01, 15]);
});

test('#02 linked quick settlement preserves the detailed order identity and posts mixed cost once', () => {
  const data = state({ rentalLeases: [lease('A', { settlementMode: 'per-order' }), lease('B')],
    orders: [order('detail', '待结算', 100, [
      segment('s1', 'A', { startTotal: 20000000, endTotal: 0 }),
      segment('s2', 'B', { startTotal: 10000000, endTotal: 0 })])] });
  const input = { orderId: 'detail', income: 100, rentalMode: 'manual', actualRentalFee: 30,
    segments: data.orders[0].segments.map(({ id, rentalLeaseId }) => ({ id, rentalLeaseId })) };
  const saved = Q.saveEntry(data, 'q', input, { confirm: true });
  const linked = A.saveLinkedQuickOrder(saved.state, saved.entry);
  assert.equal(saved.entry.orderId, 'detail');
  assert.equal(saved.entry.net, 80);
  assert.equal(A.unifiedRecords(linked).length, 1);
  assert.equal(A.unifiedRecords(linked)[0].net, 80);
});

test('#03 zero calibration carries into a new cash or asset entry; undo restores both record balances', () => {
  const leaseRow = lease('A');
  const data = state({ rentalLeases: [leaseRow], quickEntries: [{ status: 'confirmed', income: 100,
    segments: [{ ...cashPart('A'), endTotal: 280000000, endedAt: '2026-12-01T09:00:00Z' }] }] });
  leaseRow.balanceCalibration = { haufcoin: 0, totalAsset: 0, at: '2026-12-01T10:00:00Z' };
  const source = require('node:fs').readFileSync(require.resolve('./app'), 'utf8');
  const fn = source.slice(source.indexOf('function quickApplyLeaseDefaults('), source.indexOf('function openQuickEntry('));
  const apply = require('node:vm').runInNewContext(fn + ';quickApplyLeaseDefaults', {
    state: data, structuredClone, quickEnsureNumericSegment: entry => entry, QingchangAccountingLedger: A,
    QingchangRentalModel: { displayName: row => row.id }
  });
  for (const [mode, key] of [['asset', 'startTotal'], ['balance-manual', 'startCashBalance']]) {
    const next = apply({ rentalMode: mode, segments: [{}] }, leaseRow, { includeRatio: false });
    assert.equal(next.carryoverStart, true);
    assert.equal(next.entry.segments[0][key], 0);
  }
  leaseRow.balanceCalibration = null;
  assert.equal(A.leaseBalanceSummary(data, leaseRow).currentHaufcoin, 96000000);
  assert.equal(A.leaseBalanceSummary(data, leaseRow).currentTotalAsset, 280000000);
});

test('#15 allocate previously rounded take-home and commission, independent of segment order', () => {
  for (const rate of [0, 10.5]) {
    const shared = order('shared', '已完成', 100.02, [segment('b', 'B'), segment('a', 'A')], {
      billingMode: 'none', splitCount: 2, commissionRate: rate, incomeAllocations: { A: 50.01, B: 50.01 }
    });
    const data = state({ orders: [shared] });
    const totals = A.unifiedRecords(data)[0];
    const amounts = () => ['A', 'B'].map(id => A.leaseSummary(data, id));
    const before = amounts();
    assert.equal(before.reduce((sum, row) => sum + Math.round(row.income * 100), 0), Math.round(totals.takeHome * 100));
    assert.equal(before.reduce((sum, row) => sum + Math.round(row.commissionAmount * 100), 0), Math.round(totals.commissionAmount * 100));
    if (rate === 0) assert.deepEqual(before.map(row => row.income), [25.01, 25]);
    shared.segments.reverse();
    assert.deepEqual(amounts().map(row => row.income), before.map(row => row.income));
  }
});

test('#01 a prior whole settlement and a later per-order use are each counted once in lease totals', () => {
  const data = state({ rentalLeases: [lease('A', { settlementMode: 'per-order' })],
    rentalSettlements: [{ id: 's', cycleId: 'cycle-A', leaseId: 'A', status: 'confirmed', amount: 40 }] });
  const saved = Q.saveEntry(data, 'after', { income: 100, rentalMode: 'manual', actualRentalFee: 20,
    rentalLeaseId: 'A' }, { confirm: true });
  const detail = A.leaseSummary(saved.state, 'A');
  assert.equal(detail.formalCost, 20);
  assert.equal(detail.cost, 60);
  assert.equal(detail.profit, A.summarizeRecords(A.unifiedRecords(saved.state)).net);
});

test('#02 a linked quick correction supersedes stale order estimates when the deferred reading is absent', () => {
  const data = state({ rentalLeases: [lease('A', { settlementMode: 'per-order' }), lease('B')],
    orders: [order('details', '待结算', 100, [segment('segment-A', 'A'), segment('segment-B', 'B')])] });
  const saved = Q.saveEntry(data, 'edit', { orderId: 'details', income: 100, rentalMode: 'balance-manual',
    segments: [cashPart('A'), cashPart('B', 100000000, null)] }, { confirm: true });
  const result = A.saveLinkedQuickOrder(saved.state, saved.entry);
  assert.equal(result.orders[0].rentalBooking.bookedCost, 20);
  assert.equal(require('./domain').netIncome(result.orders[0]), 80);
  assert.equal(A.unifiedRecords(result)[0].net, 80);
  result.orders[0].actualRentalFee = 60;
  assert.equal(require('./domain').netIncome(result.orders[0]), 70);
});

test('workday summaries include cross-midnight receipts and expose their exact timestamps', () => {
  const receipt = {
    id: 'workday-receipt',
    source: 'quick',
    status: 'confirmed',
    createdAt: '2026-12-03T01:10:00.000+08:00',
    updatedAt: '2026-12-03T02:05:00.000+08:00',
    confirmedAt: '2026-12-03T02:05:00.000+08:00',
    accountingDate: '2026-12-02',
    workdayId: 'workday-cross-midnight',
    income: 300,
    commissionRate: 10,
    splitCount: 1,
    rentalMode: 'none',
    billingOption: 'none',
    fillMethod: 'manual',
    rentalLeaseId: '',
    actualRentalFee: null,
    otherExpenses: 0,
    note: '',
    segments: [],
    net: 270,
    orderId: ''
  };
  const data = state({
    workdays: [{
      id: 'workday-cross-midnight',
      businessDate: '2026-12-02',
      openedAt: '2026-12-02T14:00:00.000Z',
      closedAt: '',
      status: 'active'
    }],
    quickEntries: [receipt]
  });
  const record = A.unifiedRecords(data)[0];
  assert.equal(record.workdayId, 'workday-cross-midnight');
  assert.equal(record.createdAt, receipt.createdAt);
  assert.equal(record.confirmedAt, receipt.confirmedAt);
  assert.equal(A.summaryForWorkday(data, receipt.workdayId).net, 270);
  assert.equal(A.currentWorkdaySummary(data, new Date('2026-12-03T03:00:00.000+08:00')).net, 270);
  assert.equal(A.summaryForDate(data, '2026-12-03').net, 0);
});

test('legacy records without workday ids count once and current summary falls back to today', () => {
  const legacy = Q.emptyEntry('2026-12-02T08:00:00.000Z', () => 'legacy-date-only');
  Object.assign(legacy, {
    status: 'confirmed',
    confirmedAt: '2026-12-02T09:00:00.000Z',
    updatedAt: '2026-12-02T09:00:00.000Z',
    accountingDate: '2026-12-02',
    income: 100,
    commissionRate: 0,
    splitCount: 1,
    rentalMode: 'none',
    billingOption: 'none',
    fillMethod: 'manual',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: [],
    net: 100
  });
  const data = state({
    workdays: [
      { id: 'first', businessDate: '2026-12-02', openedAt: '2026-12-02T01:00:00.000Z', closedAt: '2026-12-02T08:00:00.000Z', status: 'closed' },
      { id: 'second', businessDate: '2026-12-02', openedAt: '2026-12-02T10:00:00.000Z', closedAt: '2026-12-02T12:00:00.000Z', status: 'closed' }
    ],
    quickEntries: [legacy]
  });
  assert.equal(A.summaryForWorkday(data, 'first').net, 100);
  assert.equal(A.summaryForWorkday(data, 'second').net, 0);
  assert.equal(A.currentWorkdaySummary(data, new Date('2026-12-02T13:00:00.000Z')).net, 100);
  assert.equal(A.currentWorkdaySummary(data, new Date('2026-12-03T13:00:00.000Z')).net, 0);
});
