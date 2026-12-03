const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const W = require('./workday-stats-model');
const A = require('./accounting-ledger');
const Q = require('./quick-ledger');

function lease(id, overrides = {}) {
  return {
    id,
    cycleId: `cycle-${id}`,
    remark: `租号${id}`,
    loginAccount: `login-${id}`,
    platform: 'QQ区',
    settlementMode: 'per-order',
    defaultCoinPerYuan: 1000000,
    initialHaufcoin: 20000000,
    returnedAt: '',
    archivedAt: '',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides
  };
}

function quick(input) {
  const leaseId = input.leaseId || '';
  const segments = leaseId ? [{
    id: `segment-${input.id}`,
    rentalLeaseId: leaseId,
    accountLabel: leaseId,
    billingMode: 'manual',
    startedAt: input.createdAt || `${input.accountingDate}T08:00:00.000Z`,
    endedAt: input.confirmedAt || `${input.accountingDate}T09:00:00.000Z`,
    endCashBalance: input.endBalance
  }] : [];
  return {
    id: input.id,
    source: 'quick',
    status: 'confirmed',
    createdAt: input.createdAt || `${input.accountingDate}T08:00:00.000Z`,
    updatedAt: input.confirmedAt || `${input.accountingDate}T09:00:00.000Z`,
    confirmedAt: input.confirmedAt || `${input.accountingDate}T09:00:00.000Z`,
    accountingDate: input.accountingDate,
    workdayId: input.workdayId || '',
    income: input.income,
    commissionRate: input.commissionRate || 0,
    splitCount: input.splitCount || 1,
    rentalMode: leaseId ? 'manual' : 'none',
    billingOption: leaseId ? 'actual' : 'none',
    fillMethod: 'manual',
    rentalLeaseId: leaseId,
    actualRentalFee: leaseId ? Number(input.rentalCost) || 0 : null,
    otherExpenses: Number(input.otherExpense) || 0,
    note: '',
    segments,
    net: null,
    orderId: ''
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
    workdays: [],
    settings: { quick: Q.defaultQuickSettings(), shortcuts: {} },
    ...overrides
  };
}

test('workday normalization keeps only the newest active row', () => {
  const normalized = W.normalizeWorkdays(state({
    workdays: [
      { id: 'old', businessDate: '2026-12-01', openedAt: '2026-12-01T01:00:00.000Z', status: 'active' },
      { id: 'new', businessDate: '2026-12-02', openedAt: '2026-12-02T01:00:00.000Z', status: 'active' },
      { id: 'closed', businessDate: '2026-11-30', openedAt: '2026-11-30T01:00:00.000Z', status: 'closed' }
    ]
  }));
  assert.equal(normalized.workdays.filter(row => row.status === 'active').length, 1);
  assert.equal(W.activeWorkday(normalized).id, 'new');
  assert.equal(normalized.workdays.find(row => row.id === 'old').status, 'closed');
});

test('receipts after midnight stay on the workday that started before midnight', () => {
  const opened = new Date(2026, 11, 2, 22, 0, 0);
  let result = W.ensureActiveWorkday(state(), opened);
  const workday = result.workday;
  assert.equal(workday.businessDate, '2026-12-02');
  assert.equal(W.accountingDateForWorkday(result.state, new Date(2026, 11, 3, 2, 5, 0)), '2026-12-02');

  result.state.quickEntries.push(quick({
    id: 'after-midnight',
    accountingDate: '2026-12-02',
    workdayId: workday.id,
    income: 300,
    createdAt: '2026-12-03T01:00:00.000+08:00',
    confirmedAt: '2026-12-03T02:00:00.000+08:00'
  }));
  const workdaySummary = A.summaryForWorkday(result.state, workday.id);
  assert.equal(workdaySummary.grossIncome, 300);
  assert.equal(A.summaryForDate(result.state, '2026-12-03').grossIncome, 0);
  assert.equal(A.unifiedRecords(result.state)[0].confirmedAt, '2026-12-03T02:00:00.000+08:00');
});

test('the idle reminder waits until more than six hours have passed', () => {
  const open = W.ensureActiveWorkday(state(), new Date('2026-12-02T01:00:00.000Z'));
  open.state.quickEntries.push(quick({
    id: 'last-order',
    accountingDate: '2026-12-02',
    workdayId: open.workday.id,
    income: 100,
    confirmedAt: '2026-12-02T03:00:00.000Z'
  }));
  assert.equal(W.workdayPromptState(open.state, new Date('2026-12-02T09:00:00.000Z')).needsConfirm, false);
  const reminder = W.workdayPromptState(open.state, new Date('2026-12-02T09:01:00.000Z'));
  assert.equal(reminder.needsConfirm, true);
  assert.equal(reminder.elapsedHours, 6);

  open.state.quickEntries.push({
    id: 'open-draft',
    status: 'draft',
    workdayId: open.workday.id,
    createdAt: '2026-12-02T03:00:00.000Z',
    updatedAt: '2026-12-02T04:00:00.000Z',
    confirmedAt: null,
    segments: []
  });
  assert.equal(W.lastActivityAt(open.state, open.workday), '2026-12-02T04:00:00.000Z');
});

test('closing and starting a workday preserves a clean summary handoff', () => {
  const opened = W.ensureActiveWorkday(state(), new Date('2026-12-02T01:00:00.000Z'));
  opened.state.quickEntries.push(quick({
    id: 'closing-order',
    accountingDate: '2026-12-02',
    workdayId: opened.workday.id,
    income: 200,
    commissionRate: 10
  }));
  const next = W.startNewWorkday(opened.state, new Date('2026-12-03T01:00:00.000Z'));
  assert.equal(next.closedWorkday.status, 'closed');
  assert.equal(next.previousSummary.net, 180);
  assert.equal(next.previousSummary.orderCount, 1);
  assert.equal(next.workday.status, 'active');
  assert.equal(next.workday.businessDate, '2026-12-03');
  assert.equal(next.state.workdays.filter(row => row.status === 'active').length, 1);
});

test('old ledgers without workday metadata produce the same daily totals', () => {
  const oldState = state({
    quickEntries: [
      quick({ id: 'old-1', accountingDate: '2026-11-30', income: 100 }),
      quick({ id: 'old-2', accountingDate: '2026-12-01', income: 200, commissionRate: 10 })
    ],
    accountingExpenses: [{
      id: 'expense', kind: 'other', status: 'confirmed', amount: 5,
      accountingDate: '2026-12-01', confirmedAt: '2026-12-01T10:00:00.000Z'
    }]
  });
  const report = W.buildStatsReport(oldState, {
    mode: 'custom',
    startDate: '2026-12-01',
    endDate: '2026-11-30',
    now: new Date('2026-12-02T00:00:00.000Z')
  });
  assert.equal(report.range.startDate, '2026-11-30');
  assert.equal(report.range.endDate, '2026-12-01');
  assert.equal(report.range.days, 2);
  assert.equal(report.totals.net, 275);
  assert.equal(report.totals.orderCount, 2);
  assert.deepEqual(report.dailySeries.map(row => row.net), [100, 175]);
  assert.equal(A.summaryForDate(oldState, '2026-12-01').net, 175);
});

test('7-day and 30-day reports fill every empty day and merge same dated workdays', () => {
  const workdays = [
    { id: 'w1', businessDate: '2026-12-01', openedAt: '2026-12-01T01:00:00.000Z', closedAt: '2026-12-01T08:00:00.000Z', status: 'closed' },
    { id: 'w2', businessDate: '2026-12-01', openedAt: '2026-12-01T10:00:00.000Z', closedAt: '2026-12-01T12:00:00.000Z', status: 'closed' }
  ];
  const merged = state({
    workdays,
    quickEntries: [
      quick({ id: 'w1-order', accountingDate: '2026-12-01', workdayId: 'w1', income: 100 }),
      quick({ id: 'w2-order', accountingDate: '2026-12-01', workdayId: 'w2', income: 200 }),
      quick({ id: 'legacy-order', accountingDate: '2026-12-01', income: 50 })
    ]
  });
  const seven = W.buildStatsReport(merged, {
    mode: '7d', anchorDate: '2026-12-02', now: new Date('2026-12-02T00:00:00.000Z')
  });
  assert.equal(seven.dailySeries.length, 7);
  assert.equal(seven.dailySeries.find(row => row.date === '2026-12-01').net, 350);
  assert.equal(A.summaryForWorkday(merged, 'w1').grossIncome, 150);
  assert.equal(A.summaryForWorkday(merged, 'w2').grossIncome, 200);
  assert.equal(W.buildStatsReport(merged, {
    mode: '30d', anchorDate: '2026-12-02', now: new Date('2026-12-02T00:00:00.000Z')
  }).dailySeries.length, 30);
});

test('workday mode prefers active, then recent closed, and falls back to today', () => {
  const activeState = state({
    workdays: [
      { id: 'closed', businessDate: '2026-12-01', openedAt: '2026-12-01T01:00:00.000Z', closedAt: '2026-12-01T10:00:00.000Z', status: 'closed' },
      { id: 'active', businessDate: '2026-12-02', openedAt: '2026-12-02T01:00:00.000Z', closedAt: '', status: 'active' }
    ],
    quickEntries: [
      quick({ id: 'closed-order', accountingDate: '2026-12-01', workdayId: 'closed', income: 100 }),
      quick({ id: 'active-order', accountingDate: '2026-12-02', workdayId: 'active', income: 200 })
    ]
  });
  const activeReport = W.buildStatsReport(activeState, {
    mode: 'workday', now: new Date('2026-12-02T04:00:00.000Z')
  });
  assert.equal(activeReport.range.workdayId, 'active');
  assert.equal(activeReport.range.isActiveWorkday, true);
  assert.equal(activeReport.totals.net, 200);

  const closedState = state({
    workdays: [activeState.workdays[0]],
    quickEntries: [activeState.quickEntries[0]]
  });
  assert.equal(W.buildStatsReport(closedState, {
    mode: 'workday', now: new Date('2026-12-03T04:00:00.000Z')
  }).range.workdayId, 'closed');

  const legacyReport = W.buildStatsReport(state({
    quickEntries: [quick({ id: 'today-order', accountingDate: '2026-12-02', income: 88 })]
  }), { mode: 'workday', now: new Date(2026, 11, 2, 20, 0, 0) });
  assert.equal(legacyReport.range.workdayId, '');
  assert.equal(legacyReport.totals.net, 88);
});

test('lease ranking allocates a shared order once and warns on low coin balance', () => {
  const leases = [
    lease('A', { initialHaufcoin: 9000000 }),
    lease('B', { initialHaufcoin: 80000000 })
  ];
  const entry = quick({
    id: 'shared',
    accountingDate: '2026-12-02',
    workdayId: 'w',
    income: 100,
    commissionRate: 10
  });
  entry.rentalMode = 'manual';
  entry.rentalLeaseId = 'A';
  entry.actualRentalFee = 10;
  entry.segments = [
    { id: 'a', rentalLeaseId: 'A', billingMode: 'manual', endCashBalance: 9000000, startedAt: '2026-12-02T08:00:00.000Z', endedAt: '2026-12-02T09:00:00.000Z' },
    { id: 'b', rentalLeaseId: 'B', billingMode: 'manual', endCashBalance: 80000000, startedAt: '2026-12-02T09:00:00.000Z', endedAt: '2026-12-02T10:00:00.000Z' }
  ];
  entry.incomeAllocations = { A: 30, B: 70 };
  const data = state({
    workdays: [{ id: 'w', businessDate: '2026-12-02', openedAt: '2026-12-02T01:00:00.000Z', closedAt: '', status: 'active' }],
    rentalLeases: leases,
    quickEntries: [entry]
  });
  const report = W.buildStatsReport(data, { mode: 'workday', now: new Date('2026-12-02T20:00:00.000Z') });
  assert.equal(report.leaseRanking.reduce((sum, row) => sum + row.income, 0), 90);
  assert.equal(report.leaseRanking.find(row => row.leaseId === 'A').lowBalance, true);
  assert.equal(report.leaseRanking.find(row => row.leaseId === 'B').lowBalance, false);
});

test('custom ranges longer than 366 days are rejected', () => {
  assert.throws(() => W.buildStatsReport(state(), {
    mode: 'custom',
    startDate: '2025-01-01',
    endDate: '2026-12-31'
  }), /最多 366 天/);
});

test('new source text consistently uses the approved workday wording', () => {
  const root = __dirname;
  const files = ['workday-stats-model.js', 'accounting-ledger.js', 'quick-ledger.js', 'index.html'];
  const source = files.map(file => fs.readFileSync(path.join(root, file), 'utf8')).join('\n');
  assert.doesNotMatch(source, /这一班|开班|下班|营业日/);
});

test('deferred estimates use confirmed rental parts and disappear when the matching cycle settles', () => {
  const accountingDate = '2026-12-03';
  const earlierDate = '2026-12-02';
  const now = new Date(2026, 11, 3, 14);
  const active = {id:'active-day', businessDate:accountingDate, status:'active', openedAt:now.toISOString()};
  const source = state({
    workdays: [active],
    rentalLeases: [lease('whole', {settlementMode:'whole'}), lease('per-order'), lease('other-whole', {settlementMode:'whole'})],
    quickEntries: [
      quick({id:'manual-estimate', workdayId:active.id, accountingDate, income:100, leaseId:'whole', rentalCost:24.10}),
      {...quick({id:'draft-estimate', workdayId:active.id, accountingDate, income:100, leaseId:'whole', rentalCost:50}), status:'draft'},
      {...quick({id:'mixed-segments', accountingDate:earlierDate, income:160}), rentalBooking:{bookedCost:12, parts:[
        {leaseId:'whole', settledMode:'whole', amount:14, bookedCost:0},
        {leaseId:'other-whole', settledMode:'whole', amount:7.25, bookedCost:0},
        {leaseId:'per-order', settledMode:'per-order', amount:12, bookedCost:12}
      ]}},
      {...quick({id:'already-booked', accountingDate:earlierDate, income:60}), rentalBooking:{bookedCost:9, parts:[
        {leaseId:'other-whole', settledMode:'whole', amount:9, bookedCost:9}
      ]}}
    ]
  });
  const workday = current => W.buildStatsReport(current, {mode:'workday', now});
  const week = current => W.buildStatsReport(current, {mode:'7d', now});
  const before = workday(source);
  assert.equal(before.totals.rentalCost, 0);
  assert.equal(before.totals.net, 100);
  assert.equal(before.totals.pendingWholeRentalEstimate, 24.10);
  assert.equal(before.totals.estimatedNetAfterPending, 75.90);
  assert.equal(before.dailySeries[0].pendingWholeRentalEstimate, 24.10);
  assert.equal(week(source).totals.pendingWholeRentalEstimate, 45.35);

  const settlement = {leaseId:'whole', estimateMethod:'actual', actualAmount:30, accountingDate};
  const draft = A.upsertRentalSettlement(source, {...settlement, confirmed:false}, {now:now.toISOString()}).state;
  assert.equal(workday(draft).totals.pendingWholeRentalEstimate, 24.10);
  const unrelated = state({...source, rentalSettlements:[
    {id:'old-cycle', leaseId:'whole', cycleId:'different-cycle', status:'confirmed', amount:30, accountingDate:earlierDate}
  ]});
  assert.equal(workday(unrelated).totals.pendingWholeRentalEstimate, 24.10);

  const settled = A.upsertRentalSettlement(draft, settlement, {now:now.toISOString()}).state;
  const report = workday(settled);
  assert.equal(report.totals.pendingWholeRentalEstimate, 0);
  assert.equal(report.totals.rentalCost, 30);
  assert.equal(report.totals.net, 70);
  assert.equal(report.totals.estimatedNetAfterPending, 70);
  assert.equal(week(settled).totals.pendingWholeRentalEstimate, 7.25);
  assert.equal(week(settled).totals.rentalCost, 51);
  const historical = W.buildStatsReport(settled, {mode:'custom', startDate:earlierDate, endDate:earlierDate, now});
  assert.equal(historical.totals.pendingWholeRentalEstimate, 7.25);
  assert.equal(historical.totals.rentalCost, 21);
});
