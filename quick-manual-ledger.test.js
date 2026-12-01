const test = require('node:test');
const assert = require('node:assert/strict');
const Q = require('./quick-ledger');

const ratio = 450000;

function manualSegment(overrides = {}) {
  return Q.normalizeSegment({
    id: 'manual-seg',
    accountLabel: '手填号',
    startedAt: '2026-11-26T08:00:00.000Z',
    endedAt: '2026-11-26T10:00:00.000Z',
    ratioCoinPerYuan: ratio,
    itemCashRule: 'asset-only',
    startTotal: 300000000,
    endTotal: 290000000,
    startCashBalance: 20000000,
    endCashBalance: 14000000,
    startTotalManual: 300000000,
    endTotalManual: 290000000,
    startCashManual: 20000000,
    endCashManual: 14000000,
    startTotalText: '300M',
    endTotalText: '290M',
    startCashText: '2000万',
    endCashText: '1400万',
    startTotalSource: 'manual',
    endTotalSource: 'manual',
    startCashSource: 'manual',
    endCashSource: 'manual',
    suitQty: 2,
    suitPrice: 18,
    suitPriceUnit: 'cny',
    suitCashTreatment: 'separate',
    ammoQty: 30,
    ammoPrice: 4000,
    ammoPriceUnit: 'game',
    ammoCashTreatment: 'separate',
    ...overrides
  }, '2026-11-26T10:00:00.000Z');
}

function manualState(segment = manualSegment(), settings = {}) {
  const entry = Q.normalizeEntry({
    id: 'manual-entry',
    status: 'review',
    createdAt: '2026-11-26T08:00:00.000Z',
    updatedAt: '2026-11-26T10:00:00.000Z',
    income: 100,
    rentalMode: 'balance-manual',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: [segment]
  }, '2026-11-26T10:00:00.000Z');
  return {
    version: 1,
    accounts: [],
    orders: [],
    rentalLeases: [],
    settings: { quick: { defaultCoinPerYuan: ratio, defaultBillingMode: 'balance-manual', ...settings }, shortcuts: {} },
    quickEntries: [entry]
  };
}

function save(state, input = {}, options = { confirm: true }) {
  return Q.saveEntry(state, state.quickEntries[0].id, {
    income: state.quickEntries[0].income,
    rentalMode: state.quickEntries[0].rentalMode,
    actualRentalFee: state.quickEntries[0].actualRentalFee,
    otherExpenses: 0,
    segments: state.quickEntries[0].segments,
    ...input
  }, { now: '2026-11-26T10:30:00.000Z', ...options });
}

test('balance-manual calculates without screenshots and matches the same balance-items numbers', () => {
  const segment = manualSegment();
  const state = manualState(segment);
  const manual = Q.entryBalanceBreakdown(state.quickEntries[0]);
  const screenshotEntry = { ...state.quickEntries[0], id: 'shot-entry', rentalMode: 'balance-items' };
  const screenshot = Q.entryBalanceBreakdown(screenshotEntry);
  assert.equal(manual.complete, true);
  assert.equal(manual.totalFee, screenshot.totalFee);
  assert.equal(manual.cashFee, screenshot.cashFee);
  assert.equal(manual.suitFee, screenshot.suitFee);
  assert.equal(manual.ammoFee, screenshot.ammoFee);
  assert.equal(Q.segmentProblems(segment, 'balance-manual').length, 0);
  assert.ok(Q.segmentProblems(segment, 'balance-items').some(issue => /截图/.test(issue)));
});

test('balance-manual only asks for the missing cash balance and treats blank item quantities as zero', () => {
  const segment = manualSegment({
    startTotal: null,
    startTotalManual: null,
    endTotal: null,
    endTotalManual: null,
    startCashBalance: null,
    startCashManual: null,
    startTotalText: '',
    endTotalText: '',
    suitQty: null,
    ammoQty: null
  });
  const problems = Q.segmentProblems(segment, 'balance-manual');
  assert.ok(problems.includes('还差开始哈夫币余额'));
  assert.ok(!problems.some(issue => /总资产|六套消耗|AW子弹消耗/.test(issue)));
  assert.ok(!problems.some(issue => /截图|收工后/.test(issue)));
  assert.equal(Q.itemBalancePart(segment, 'suit').qty, 0);
  assert.equal(Q.itemBalancePart(segment, 'ammo').fee, 0);
});

test('cash-only manual records do not require start or end total assets', () => {
  const segment = manualSegment({
    startTotal: null,
    startTotalManual: null,
    endTotal: null,
    endTotalManual: null
  });
  assert.deepEqual(Q.segmentProblems(segment, 'balance-manual').filter(issue => /总资产/.test(issue)), []);
  const saved = save(manualState(segment));
  assert.equal(saved.entry.status, 'confirmed');
});

test('a started balance-only entry saves as an in-progress draft and switches to confirm after the end balance', () => {
  const started = manualState(manualSegment({
    endedAt: '',
    endTotal: null,
    endTotalManual: null,
    endCashBalance: null,
    endCashManual: null
  }));
  assert.equal(Q.primaryActionForEntry(started.quickEntries[0]), 'save-draft');
  const draft = Q.saveEntry(started, started.quickEntries[0].id, {
    income: null,
    rentalMode: 'balance-manual',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: started.quickEntries[0].segments
  }, { confirm: false, now: '2026-11-26T08:10:00.000Z' });
  assert.equal(draft.entry.status, 'draft');
  assert.equal(draft.entry.segments[0].startCashBalance, 20000000);
  const finished = Q.saveEntry(draft.state, draft.entry.id, {
    income: 100,
    rentalMode: 'balance-manual',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: manualSegment().segments || [manualSegment()]
  }, { confirm: true, now: '2026-11-26T10:30:00.000Z' });
  assert.equal(Q.primaryActionForEntry(finished.entry), 'confirm');
  assert.equal(finished.entry.status, 'confirmed');
});

test('manual total-asset mode can confirm with start, end and income without screenshots', () => {
  const entity = Q.normalizeEntry({
    id: 'asset-manual',
    status: 'review',
    income: 100,
    rentalMode: 'asset',
    fillMethod: 'manual',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: [Q.normalizeSegment({
      id: 'asset-manual-seg',
      startedAt: '2026-11-26T08:00:00.000Z',
      endedAt: '2026-11-26T10:00:00.000Z',
      startTotal: 300000000,
      endTotal: 291000000,
      startTotalManual: 300000000,
      endTotalManual: 291000000,
      startTotalSource: 'manual',
      endTotalSource: 'manual',
      ratioCoinPerYuan: ratio
    }, '2026-11-26T10:00:00.000Z')]
  }, '2026-11-26T10:00:00.000Z');
  const state = { quickEntries: [entity], orders: [], rentalLeases: [], settings: { quick: {} } };
  const saved = Q.saveEntry(state, entity.id, entity, { confirm: true, now: '2026-11-26T10:30:00.000Z' });
  assert.equal(Q.primaryActionForEntry(saved.entry), 'confirm');
  assert.equal(saved.entry.fillMethod, 'manual');
  assert.equal(saved.entry.status, 'confirmed');
});

test('actual fee overrides manual calculation and clearing it restores auto calculation', () => {
  const state = manualState();
  const automatic = Q.entryRentalFee(state.quickEntries[0]);
  const overridden = save(state, { actualRentalFee: 12.5 });
  assert.equal(overridden.entry.status, 'confirmed');
  assert.equal(overridden.entry.net, 87.5);
  assert.equal(Q.entryRentalFee(overridden.entry), 12.5);
  const restored = Q.saveEntry(overridden.state, overridden.entry.id, {
    income: 100,
    rentalMode: 'balance-manual',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: overridden.entry.segments
  }, { confirm: true, now: '2026-11-26T11:00:00.000Z' });
  assert.ok(Math.abs(Q.entryRentalFee(restored.entry) - automatic) < 1e-9);
  assert.ok(Math.abs(restored.entry.net - (100 - automatic)) < 1e-9);
});

test('switching between screenshot and manual balance modes keeps the same segment data', () => {
  const state = manualState();
  const entry = state.quickEntries[0];
  const screenshotEntry = { ...entry, rentalMode: 'balance-items' };
  const manualEntry = { ...screenshotEntry, rentalMode: 'balance-manual' };
  assert.deepEqual(manualEntry.segments, screenshotEntry.segments);
  assert.equal(manualEntry.segments[0].startTotal, 300000000);
  assert.equal(manualEntry.segments[0].endCashBalance, 14000000);
  assert.equal(manualEntry.segments[0].startShot, '');
  assert.equal(manualEntry.segments[0].endShot, '');
});

test('legacy manual records remain unchanged and still use the actual fee', () => {
  const entry = Q.normalizeEntry({
    id: 'legacy-manual',
    status: 'confirmed',
    income: 80,
    rentalMode: 'manual',
    actualRentalFee: 30,
    otherExpenses: 5,
    accountingDate: '2026-11-26',
    segments: []
  }, '2026-11-26T10:00:00.000Z');
  assert.equal(entry.rentalMode, 'manual');
  assert.equal(Q.entryRentalFee(entry), 30);
  assert.equal(Q.entryNet(entry), 45);
});

test('legacy manual default maps to the direct-actual billing option once', () => {
  const state = {
    quickEntries: [],
    settings: { quick: { defaultBillingMode: 'manual' }, shortcuts: {} }
  };
  assert.equal(Q.migrate(state), true);
  assert.equal(state.settings.quick.defaultBillingMode, 'manual');
  assert.equal(state.settings.quick.defaultBillingOption, 'actual');
  assert.equal(state.settings.quick.defaultFillMethod, 'manual');
  assert.equal(Q.migrate(state), false);
  assert.equal(state.settings.quick.defaultBillingMode, 'manual');
});

test('existing asset, cash-items and balance-items fees do not change after migration', () => {
  const asset = Q.normalizeEntry({
    id: 'asset',
    rentalMode: 'asset',
    income: 100,
    segments: [{ startTotal: '300M', endTotal: '291M', coinPerYuan: ratio }]
  });
  const cash = Q.normalizeEntry({
    id: 'cash',
    rentalMode: 'cash-items',
    income: 100,
    segments: [{ startBalance: '20M', endBalance: '14M', coinPerYuan: ratio, suitStart: 2, suitEnd: 0, suitPrice: 18, ammoUnused: true }]
  });
  const balance = Q.normalizeEntry({
    id: 'balance',
    rentalMode: 'balance-items',
    income: 100,
    segments: [manualSegment()]
  });
  const entries = [asset, cash, balance];
  const before = entries.map(entry => Q.entryRentalFee(entry));
  const state = { quickEntries: entries, settings: { quick: {}, shortcuts: {} } };
  Q.migrate(state);
  const after = state.quickEntries.map(entry => Q.entryRentalFee(entry));
  assert.deepEqual(after, before);
  assert.deepEqual(state.quickEntries.map(entry => entry.rentalMode), ['asset', 'cash-items', 'balance-items']);
});

test('manual warnings do not block save when start and end are reversed', () => {
  const segment = manualSegment({
    startTotal: 290000000,
    startTotalManual: 290000000,
    endTotal: 300000000,
    endTotalManual: 300000000,
    startCashBalance: 14000000,
    startCashManual: 14000000,
    endCashBalance: 20000000,
    endCashManual: 20000000
  });
  const warnings = Q.balanceManualWarnings(segment);
  assert.ok(warnings.some(message => /结束总资产高于开始总资产/.test(message)));
  assert.ok(warnings.some(message => /结束哈夫币高于开始哈夫币/.test(message)));
  assert.equal(Q.segmentProblems(segment, 'balance-manual').length, 0);
  const state = manualState(segment);
  const saved = save(state);
  assert.equal(saved.entry.status, 'confirmed');
});
