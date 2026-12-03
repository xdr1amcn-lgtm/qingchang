const test = require('node:test');
const assert = require('node:assert/strict');
const Q = require('./quick-ledger');
const { encryptBackup, decryptBackup } = require('./backup-crypto');

function baseState() {
  return {
    version: 1,
    accounts: [],
    orders: [],
    rentalLeases: [],
    settings: { quick: { defaultCoinPerYuan: 450000, defaultBillingMode: 'asset' }, shortcuts: { session: 'F8', marker: 'F9' } },
    quickEntries: []
  };
}

function capture(value, ok = true) {
  return {
    dataUrl: 'data:image/png;base64,c2NyZWVuc2hvdA==',
    width: 2560,
    height: 1440,
    ocr: ok ? { ok: true, value, valueText: `${value / 1e6}M`, unit: 'M', rawText: `总资产 | ${value / 1e6}M` } : { ok: false, reason: '没有找到总资产', rawText: '' }
  };
}

function sampleOcr(overrides = {}) {
  return {
    width: 2560,
    height: 1440,
    lines: [
      { text: '总 战 局', x: 943, y: 474, width: 72, height: 24, words: [{ text: '总' }, { text: '战' }, { text: '局' }] },
      { text: '127', x: 945, y: 518, width: 52, height: 23, words: [{ text: '127' }] },
      { text: '总 资 产', x: 1226, y: 474, width: 72, height: 24, words: [{ text: '总' }, { text: '资' }, { text: '产' }] },
      { text: '317 ． 8 M', x: 1227, y: 518, width: 105, height: 23, words: [{ text: '317' }, { text: '．' }, { text: '8' }, { text: 'M' }] },
      { text: '1 ． 2 M', x: 1228, y: 699, width: 66, height: 23, words: [{ text: '1' }, { text: '．' }, { text: '2' }, { text: 'M' }] },
      { text: '112 ． IM', x: 332, y: 1192, width: 93, height: 21, words: [{ text: '112' }, { text: '．' }, { text: 'IM' }] }
    ],
    ...overrides
  };
}

test('quick ledger migration preserves old data and leaves new shortcuts unset', () => {
  const state = { version: 1, accounts: [], orders: [], settings: {} };
  assert.equal(Q.migrate(state), true);
  assert.deepEqual(state.quickEntries, []);
  assert.equal(state.settings.quick.defaultBillingMode, '');
  assert.equal(state.settings.quick.defaultBillingOption, 'unset');
  assert.equal(state.settings.quick.defaultSplitCount, 1);
  assert.deepEqual(state.settings.shortcuts, {});
  assert.equal(state.settings.quick.shortcutSound, true);
  assert.equal(Q.migrate(state), false);
});

test('new quick entries inherit the default split and count only the owner take-home', () => {
  const state = {
    ...baseState(),
    settings: { ...baseState().settings, quick: { ...baseState().settings.quick, defaultSplitCount: 2 } }
  };
  const started = Q.startSegment(state, capture(100000000), { now: '2026-11-30T08:00:00.000Z', idFactory: () => 'split-segment' });
  assert.equal(started.entry.splitCount, 2);

  const saved = Q.saveEntry(started.state, started.entry.id, {
    income: 100,
    commissionRate: 10,
    splitCount: 2,
    rentalMode: 'manual',
    actualRentalFee: 20,
    otherExpenses: 0,
    segments: []
  }, { confirm: true, now: '2026-11-30T09:00:00.000Z' });
  assert.equal(saved.entry.splitCount, 2);
  assert.equal(Q.entryNet(saved.entry), 25);
  assert.equal(Q.summary(saved.state, '2026-11-30').todayNet, 25);
});

test('legacy quick entries without split data remain fully owned records', () => {
  const state = {
    ...baseState(),
    quickEntries: [{
      id: 'legacy-quick',
      status: 'confirmed',
      income: 100.125,
      commissionRate: 0,
      rentalMode: 'none',
      otherExpenses: 0,
      accountingDate: '2026-11-30',
      confirmedAt: '2026-11-30T09:00:00.000Z',
      segments: []
    }]
  };
  Q.migrate(state);
  assert.equal(state.quickEntries[0].splitCount, 1);
  assert.equal(Q.entryNet(state.quickEntries[0]), 100.125);
  assert.equal(Q.summary(state, '2026-11-30').todayNet, 100.125);
});

test('manual coin entry confirms without a total-asset value and treats blank gear as zero', () => {
  let state = baseState();
  let entry = Q.ensureManualSegment(Q.emptyEntry('2026-11-30T08:00:00.000Z', () => 'manual-cash-entry'), state.settings, {
    mode: 'balance-manual',
    now: '2026-11-30T08:00:00.000Z',
    idFactory: () => 'manual-cash-segment'
  });
  entry.rentalMode = 'balance-manual';
  entry.billingOption = 'coin';
  entry.fillMethod = 'manual';
  entry.segments[0].startCashBalance = 100000000;
  entry.segments[0].startCashManual = 100000000;
  entry.segments[0].endCashBalance = 80000000;
  entry.segments[0].endCashManual = 80000000;
  entry.segments[0].endedAt = '2026-11-30T09:00:00.000Z';
  entry.income = 100;
  const saved = Q.saveEntry(state, entry.id, {
    income: 100,
    rentalMode: 'balance-manual',
    billingOption: 'coin',
    fillMethod: 'manual',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: entry.segments
  }, { confirm: true, now: '2026-11-30T09:10:00.000Z' });
  assert.equal(saved.entry.status, 'confirmed');
  assert.equal(saved.entry.segments[0].startTotal, null);
  const breakdown = Q.balanceBreakdown(saved.entry.segments[0]);
  assert.equal(breakdown.suit.qty, 0);
  assert.equal(breakdown.ammo.qty, 0);
  assert.ok(saved.entry.net < 100);
});

test('manual total-asset entry confirms from typed balances without screenshots', () => {
  const state = baseState();
  let entry = Q.ensureManualSegment(Q.emptyEntry('2026-11-30T08:00:00.000Z', () => 'manual-asset-entry'), state.settings, {
    mode: 'asset',
    now: '2026-11-30T08:00:00.000Z',
    idFactory: () => 'manual-asset-segment'
  });
  entry.rentalMode = 'asset';
  entry.billingOption = 'asset';
  entry.fillMethod = 'manual';
  entry.segments[0].startTotal = 300000000;
  entry.segments[0].startTotalManual = 300000000;
  entry.segments[0].endTotal = 280000000;
  entry.segments[0].endTotalManual = 280000000;
  entry.segments[0].endedAt = '2026-11-30T09:00:00.000Z';
  const saved = Q.saveEntry(state, entry.id, {
    income: 100,
    rentalMode: 'asset',
    billingOption: 'asset',
    fillMethod: 'manual',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: entry.segments
  }, { confirm: true, now: '2026-11-30T09:10:00.000Z' });
  assert.equal(saved.entry.status, 'confirmed');
  assert.equal(Boolean(saved.entry.segments[0].startShot), false);
  assert.equal(Boolean(saved.entry.segments[0].endShot), false);
  assert.ok(saved.entry.net < 100);
});

test('single primary action switches from save-for-later to confirm when the end balance arrives', () => {
  const state = baseState();
  const entry = Q.ensureManualSegment(Q.emptyEntry('2026-11-30T08:00:00.000Z', () => 'primary-action-entry'), state.settings, {
    mode: 'balance-manual',
    now: '2026-11-30T08:00:00.000Z',
    idFactory: () => 'primary-action-segment'
  });
  entry.rentalMode = 'balance-manual';
  entry.income = 0;
  entry.segments[0].startCashBalance = 100000000;
  assert.equal(Q.primaryActionForEntry(entry), 'save-draft');
  const draft = Q.saveEntry(state, entry.id, {
    income: 0,
    rentalMode: 'balance-manual',
    segments: entry.segments
  }, { confirm: false, now: '2026-11-30T08:10:00.000Z' });
  assert.notEqual(draft.entry.status, 'confirmed');
  const ready = {
    ...draft.entry,
    segments: [{
      ...draft.entry.segments[0],
      endCashBalance: 80000000,
      endedAt: '2026-11-30T09:00:00.000Z'
    }]
  };
  assert.equal(Q.primaryActionForEntry(ready), 'confirm');
  const confirmed = Q.saveEntry(draft.state, draft.entry.id, {
    income: 0,
    rentalMode: 'balance-manual',
    segments: ready.segments
  }, { confirm: true, now: '2026-11-30T09:10:00.000Z' });
  assert.equal(confirmed.entry.status, 'confirmed');
});

test('total asset OCR reads the 总资产 value and ignores 赚损比 and 收藏室', () => {
  const result = Q.parseTotalAsset(sampleOcr());
  assert.equal(result.ok, true);
  assert.equal(result.value, 317800000);
  assert.equal(result.valueText, '317.8M');
  assert.equal(result.labelText, '总资产');
});

test('total asset OCR stays pending when the label or unit is missing', () => {
  const noLabel = sampleOcr({ lines: sampleOcr().lines.filter(line => !line.text.includes('资')) });
  assert.equal(Q.parseTotalAsset(noLabel).ok, false);
  const noUnit = sampleOcr({
    lines: sampleOcr().lines.map(line => line.text === '317 ． 8 M' ? { ...line, text: '317 ． 8' } : line)
  });
  const result = Q.parseTotalAsset(noUnit);
  assert.equal(result.ok, false);
  assert.match(result.reason, /单位/);
});

test('start and end screenshots create one account segment and estimate the fee', () => {
  const started = Q.startSegment(baseState(), capture(317800000), { now: '2026-11-16T10:00:00.000Z', idFactory: () => 'seg-1' });
  assert.equal(started.state.quickEntries.length, 1);
  assert.equal(started.segment.startTotal, 317800000);
  assert.equal(Q.openSegment(started.state).segment.id, 'seg-1');
  const finished = Q.finishSegment(started.state, capture(300000000), { now: '2026-11-16T11:00:00.000Z' });
  assert.ok(Math.abs(finished.segment.estimatedFee - (17800000 / 450000)) < 0.001);
  assert.equal(finished.entry.status, 'review');
  const saved = Q.saveEntry(finished.state, finished.entry.id, {
    income: 100,
    rentalMode: 'asset',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: finished.entry.segments
  }, { confirm: true, now: '2026-11-16T12:00:00.000Z' });
  assert.equal(saved.entry.status, 'confirmed');
  assert.ok(Math.abs(saved.entry.net - (100 - 17800000 / 450000)) < 0.001);
});

test('ending before starting is rejected and an increasing asset is not auto-charged', () => {
  assert.throws(() => Q.finishSegment(baseState(), capture(100000000)), /还没有开始截图/);
  const started = Q.startSegment(baseState(), capture(100000000), { idFactory: () => 'seg-1' });
  assert.throws(() => Q.startSegment(started.state, capture(99000000)), /还没有结束截图/);
  const finished = Q.finishSegment(started.state, capture(110000000));
  assert.equal(finished.segment.estimatedFee, null);
  assert.match(finished.segment.reviewReason, /比开始时多/);
  assert.throws(() => Q.saveEntry(finished.state, finished.entry.id, {
    income: 100,
    rentalMode: 'asset',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: finished.entry.segments
  }, { confirm: true }), /结束总资产比开始时多/);
});

test('asset and cash shot sources persist the actual trigger instead of always hotkey', () => {
  const started = Q.startSegment(baseState(), capture(317800000), {
    now: '2026-11-18T04:00:00.000Z',
    idFactory: () => 'seg-source',
    source: 'manual'
  });
  assert.equal(started.segment.startTotalSource, 'manual');
  const cash = Q.attachShot(started.state, {
    entryId: started.entry.id,
    segmentId: 'seg-source',
    kind: 'startCash',
    source: 'manual',
    capture: {
      dataUrl: 'data:image/png;base64,c2NyZWVuc2hvdA==',
      width: 2560,
      height: 1440,
      ocr: { ok: true, value: 6930000, valueText: '6,930K', unit: 'K', icon: 'silver' }
    }
  }, { now: '2026-11-18T04:01:00.000Z' });
  assert.equal(cash.segment.startCashSource, 'manual');
  const finished = Q.finishSegment(cash.state, capture(317700000), {
    now: '2026-11-18T05:00:00.000Z',
    source: 'manual'
  });
  assert.equal(finished.segment.endTotalSource, 'manual');
});

test('multiple account segments roll up into one shift entry', () => {
  let state = baseState();
  let started = Q.startSegment(state, capture(100000000), { idFactory: () => 'a' });
  let finished = Q.finishSegment(started.state, capture(90000000));
  started = Q.startSegment(finished.state, capture(80000000), { idFactory: () => 'b' });
  finished = Q.finishSegment(started.state, capture(75000000));
  assert.equal(finished.entry.segments.length, 2);
  assert.equal(finished.entry.status, 'review');
  const saved = Q.saveEntry(finished.state, finished.entry.id, {
    income: 200,
    rentalMode: 'asset',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: finished.entry.segments
  }, { confirm: true });
  const expected = (10000000 + 5000000) / 450000;
  assert.ok(Math.abs(saved.entry.net - (200 - expected)) < 0.001);
});

test('actual rental fee can override an unavailable asset estimate', () => {
  let state = baseState();
  const started = Q.startSegment(state, capture(100000000), { idFactory: () => 'seg-1' });
  const finished = Q.finishSegment(started.state, capture(110000000));
  assert.equal(Q.entryEstimate(finished.entry), null);
  const saved = Q.saveEntry(finished.state, finished.entry.id, {
    income: 100,
    rentalMode: 'asset',
    actualRentalFee: 80,
    otherExpenses: 5,
    segments: finished.entry.segments
  }, { confirm: true });
  assert.equal(saved.entry.net, 15);
});

test('editing a confirmed entry keeps its accounting date and first confirmation time', () => {
  let state = baseState();
  state.quickEntries.push(Q.emptyEntry('2026-11-15T08:00:00', () => 'dated-entry'));
  let saved = Q.saveEntry(state, 'dated-entry', {
    income: 300,
    rentalMode: 'manual',
    actualRentalFee: 80,
    otherExpenses: 20,
    segments: []
  }, { confirm: true, now: '2026-11-15T10:00:00' });
  assert.equal(saved.entry.accountingDate, '2026-11-15');
  const firstConfirmedAt = saved.entry.confirmedAt;
  assert.equal(Q.summary(saved.state, '2026-11-15').todayNet, 200);
  assert.equal(Q.summary(saved.state, '2026-11-16').todayNet, 0);

  saved = Q.saveEntry(saved.state, 'dated-entry', {
    income: 300,
    rentalMode: 'manual',
    actualRentalFee: 80,
    otherExpenses: 20,
    segments: []
  }, { confirm: true, now: '2026-11-16T10:00:00' });
  assert.equal(saved.entry.accountingDate, '2026-11-15');
  assert.equal(saved.entry.confirmedAt, firstConfirmedAt);
  assert.equal(Q.summary(saved.state, '2026-11-15').todayNet, 200);
  assert.equal(Q.summary(saved.state, '2026-11-16').todayNet, 0);

  saved = Q.saveEntry(saved.state, 'dated-entry', {
    income: 50,
    rentalMode: 'manual',
    actualRentalFee: 80,
    otherExpenses: 20,
    segments: []
  }, { confirm: true, now: '2026-11-17T10:00:00' });
  assert.equal(saved.entry.accountingDate, '2026-11-15');
  assert.equal(Q.summary(saved.state, '2026-11-15').todayNet, -50);
  assert.equal(Q.summary(saved.state, '2026-11-16').todayNet, 0);
});

test('legacy confirmed quick entries get an accounting date from first confirmation', () => {
  const state = {
    settings: {},
    quickEntries: [{
      id: 'legacy-entry', status: 'confirmed', createdAt: '2026-11-15T08:00:00Z',
      confirmedAt: '2026-11-15T10:00:00Z', updatedAt: '2026-11-15T10:00:00Z',
      income: 10, rentalMode: 'none', otherExpenses: 0, net: 10, segments: []
    }]
  };
  assert.equal(Q.migrate(state), true);
  assert.equal(state.quickEntries[0].accountingDate, Q.dayKey('2026-11-15T10:00:00Z'));
  assert.equal(Q.summary(state, Q.dayKey('2026-11-15T10:00:00Z')).todayNet, 10);
});

test('exact asset values survive an editor-style save without rounding', () => {
  let state = baseState();
  const started = Q.startSegment(state, capture(317814999), { idFactory: () => 'exact-seg' });
  const finished = Q.finishSegment(started.state, capture(300000000));
  let saved = Q.saveEntry(finished.state, finished.entry.id, {
    income: 100,
    rentalMode: 'asset',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: finished.entry.segments
  }, { confirm: true });
  const originalNet = 100 - (317814999 - 300000000) / 450000;
  assert.equal(saved.entry.segments[0].startTotal, 317814999);
  assert.equal(saved.entry.net, originalNet);
  saved = Q.saveEntry(saved.state, saved.entry.id, {
    income: 100,
    rentalMode: 'asset',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: saved.entry.segments
  }, { confirm: true, now: '2026-11-16T12:00:00' });
  assert.equal(saved.entry.segments[0].startTotal, 317814999);
  assert.equal(saved.entry.net, originalNet);
});

test('manual quick entry supports positive and negative net income', () => {
  let state = baseState();
  state.quickEntries.push(Q.emptyEntry('2026-11-16T08:00:00.000Z', () => 'entry-1'));
  let saved = Q.saveEntry(state, 'entry-1', {
    income: 300,
    rentalMode: 'manual',
    actualRentalFee: 80,
    otherExpenses: 20,
    note: '一单收工',
    segments: []
  }, { confirm: true, now: '2026-11-16T09:00:00.000Z' });
  assert.equal(saved.entry.net, 200);
  saved = Q.saveEntry(saved.state, 'entry-1', {
    income: 50,
    rentalMode: 'manual',
    actualRentalFee: 80,
    otherExpenses: 20,
    note: '改价',
    segments: []
  }, { confirm: true, now: '2026-11-16T09:10:00.000Z' });
  assert.equal(saved.entry.net, -50);
});

test('clearFeeOverride keeps the calculated segment data and removes only the stale actual fee', () => {
  const entry = Q.normalizeEntry({
    id: 'clear-override',
    status: 'review',
    income: 300,
    rentalMode: 'balance-manual',
    billingOption: 'coin',
    actualRentalFee: 268.9998,
    segments: [{
      id: 'clear-segment',
      ratioCoinPerYuan: 200000,
      startCashBalance: 100000000,
      endCashBalance: 80000000
    }]
  });
  const cleared = Q.clearFeeOverride(entry);
  assert.equal(entry.actualRentalFee, 268.9998);
  assert.equal(cleared.actualRentalFee, null);
  assert.equal(cleared.segments[0].startCashBalance, 100000000);
  assert.equal(cleared.segments[0].endCashBalance, 80000000);
  assert.equal(cleared.rentalMode, 'balance-manual');
});

test('saving a brand-new draft keeps the id supplied by the UI', () => {
  const result = Q.saveEntry(baseState(), 'new-entry-id', {
    income: 0,
    rentalMode: 'none',
    otherExpenses: 0,
    segments: []
  }, { confirm: true });
  assert.equal(result.entry.id, 'new-entry-id');
  assert.equal(result.entry.net, 0);
});

test('explicit no rental fee and manual fee validation', () => {
  let state = baseState();
  state.quickEntries.push(Q.emptyEntry('2026-11-16T08:00:00.000Z', () => 'entry-2'));
  const noFee = Q.saveEntry(state, 'entry-2', { income: 100, rentalMode: 'none', otherExpenses: 10, segments: [] }, { confirm: true });
  assert.equal(noFee.entry.net, 90);
  assert.throws(() => Q.saveEntry(state, 'entry-2', { income: 100, rentalMode: 'manual', actualRentalFee: '', otherExpenses: 0, segments: [] }, { confirm: true }), /实际租号费/);
});

test('drafts do not count and confirmed entries count only once per day', () => {
  let state = baseState();
  state.quickEntries.push(Q.emptyEntry('2026-11-16T08:00:00.000Z', () => 'entry-1'));
  state = Q.saveEntry(state, 'entry-1', { income: 300, rentalMode: 'none', otherExpenses: 0, segments: [] }, { confirm: false, now: '2026-11-16T09:00:00.000Z' }).state;
  assert.equal(Q.summary(state, '2026-11-16').todayNet, 0);
  assert.equal(Q.summary(state, '2026-11-16').draftCount, 1);
  state = Q.saveEntry(state, 'entry-1', { income: 300, rentalMode: 'none', otherExpenses: 0, segments: [] }, { confirm: true, now: '2026-11-16T10:00:00.000Z' }).state;
  assert.equal(Q.summary(state, '2026-11-16').todayNet, 300);
  assert.equal(Q.summary(state, '2026-11-16').confirmedCount, 1);
});

test('pending counts are reported by record and by segment', () => {
  const state = baseState();
  state.quickEntries.push(
    {
      status: 'review',
      segments: [
        { endShot: 'data:image/png;base64,c2NyZWVuc2hvdA==', startTotal: 10, endTotal: null },
        { endShot: 'data:image/png;base64,c2NyZWVuc2hvdA==', startTotal: 10, endTotal: null }
      ]
    },
    {
      status: 'draft',
      segments: [{ endShot: '', startTotal: null, endTotal: null }]
    }
  );
  const summary = Q.summary(state, '2026-11-16');
  assert.equal(summary.pendingCount, 2);
  assert.equal(summary.pendingEntryCount, 2);
  assert.equal(summary.pendingSegmentCount, 3);
});

test('manual asset corrections clear a stale OCR review reason', () => {
  const started = Q.startSegment(baseState(), capture(0, false), { idFactory: () => 'manual-asset-seg' });
  const finished = Q.finishSegment(started.state, capture(0, false), { now: '2026-11-16T11:00:00.000Z' });
  assert.match(finished.segment.reviewReason, /总资产没读准/);
  assert.equal(finished.segment.estimatedFee, null);
  const saved = Q.saveEntry(finished.state, finished.entry.id, {
    income: 100,
    rentalMode: 'asset',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: [{
      ...finished.segment,
      startTotal: 317814999,
      endTotal: 300000000,
      ratioCoinPerYuan: 450000
    }]
  }, { confirm: true, now: '2026-11-16T12:00:00.000Z' });
  assert.equal(saved.entry.segments[0].reviewReason, '');
  assert.equal(saved.entry.segments[0].estimatedFee, (317814999 - 300000000) / 450000);
  assert.equal(saved.entry.net, 100 - (317814999 - 300000000) / 450000);
});

test('a confirmed entry cannot be accidentally saved back to draft', () => {
  let state = baseState();
  state.quickEntries.push(Q.emptyEntry('2026-11-16T08:00:00.000Z', () => 'confirmed-entry'));
  state = Q.saveEntry(state, 'confirmed-entry', {
    income: 10,
    rentalMode: 'none',
    otherExpenses: 0,
    segments: []
  }, { confirm: true, now: '2026-11-16T10:00:00.000Z' }).state;
  assert.throws(() => Q.saveEntry(state, 'confirmed-entry', {
    income: 10,
    rentalMode: 'none',
    otherExpenses: 0,
    segments: []
  }, { confirm: false }), /不能存为草稿/);
  assert.equal(state.quickEntries[0].status, 'confirmed');
});

test('quick entries survive encrypted backup and restore', () => {
  let state = baseState();
  state.quickEntries.push(Q.emptyEntry('2026-11-16T08:00:00.000Z', () => 'entry-1'));
  state = Q.saveEntry(state, 'entry-1', { income: 300, rentalMode: 'none', otherExpenses: 20, segments: [] }, { confirm: true }).state;
  const encrypted = encryptBackup(state, 'strong-pass-123');
  const restored = decryptBackup(encrypted, 'strong-pass-123');
  assert.equal(restored.quickEntries.length, 1);
  assert.equal(restored.quickEntries[0].net, 280);
  assert.equal(Q.migrate(restored), true);
  assert.equal(Q.migrate(restored), false);
});

test('deleting a quick entry removes it from today and recent lists', () => {
  let state = baseState();
  state.quickEntries.push(Q.emptyEntry('2026-11-16T08:00:00.000Z', () => 'entry-1'));
  state = Q.saveEntry(state, 'entry-1', { income: 10, rentalMode: 'none', segments: [] }, { confirm: true }).state;
  state = Q.deleteEntry(state, 'entry-1');
  assert.equal(state.quickEntries.length, 0);
  assert.equal(Q.summary(state, Q.dayKey()).todayNet, 0);
});

test('single-shot delete keeps other shots and clears only the selected recognition fields', () => {
  const state = baseState();
  const entry = Q.emptyEntry('2026-11-17T08:00:00.000Z', () => 'entry-1');
  entry.rentalMode = 'cash-items';
  entry.status = 'review';
  entry.segments = [Q.normalizeSegment({
    id: 'seg-1', startedAt: '2026-11-17T08:00:00.000Z', endedAt: '2026-11-17T09:00:00.000Z',
    startShot: 'data:image/png;base64,c3RhcnQ=', startTotal: 319500000, startTotalSource: 'hotkey',
    endShot: 'data:image/png;base64,ZW5k', endTotal: 319200000, endTotalSource: 'hotkey',
    startCashShot: 'data:image/png;base64,c3RhcnRjYXNo', startCashBalance: 3319000, startCashSource: 'hotkey',
    startCashVerified: true, startCashVerifiedValue: 3319000,
    endCashShot: 'data:image/png;base64,ZW5kY2FzaA==', endCashBalance: 0, endCashSource: 'hotkey',
    ratioCoinPerYuan: 450000
  }, '2026-11-17T09:00:00.000Z')];
  state.quickEntries = [entry];
  const next = Q.deleteShotFromEntry(entry, 'seg-1', 'startCash', { now: '2026-11-17T09:05:00.000Z' });
  const segment = next.segments[0];
  assert.equal(segment.startCashShot, '');
  assert.equal(segment.startCashBalance, null);
  assert.equal(segment.startCashOcr, null);
  assert.equal(segment.startCashManual, null);
  assert.equal(segment.startCashVerified, false);
  assert.equal(segment.startCashVerifiedValue, null);
  assert.equal(segment.startShot.startsWith('data:image/'), true);
  assert.equal(segment.endShot.startsWith('data:image/'), true);
  assert.equal(segment.endCashShot.startsWith('data:image/'), true);
  assert.equal(segment.startTotal, 319500000);
  assert.equal(segment.endTotal, 319200000);
  assert.equal(next.status, 'review');
  assert.equal(Q.cashBreakdown(segment).complete, false);
});

test('external screenshot attachments stay as file references and keep the captured values', () => {
  const segment = Q.normalizeSegment({
    id: 'external-shot',
    startShotFile: {
      id: 'f1',
      path: 'D:\\轻场文件\\记账截图\\开始总资产.jpg',
      url: 'file:///D:/%E8%BD%BB%E5%9C%BA%E6%96%87%E4%BB%B6/%E8%AE%B0%E8%B4%A6%E6%88%AA%E5%9B%BE/%E5%BC%80%E5%A7%8B%E6%80%BB%E8%B5%84%E4%BA%A7.jpg',
      bytes: 1234,
      mime: 'image/jpeg'
    },
    startShotThumbFile: {
      id: 'f2',
      path: 'D:\\轻场文件\\记账截图\\开始总资产-缩略图.jpg',
      url: 'file:///D:/thumb.jpg',
      bytes: 456
    },
    startTotal: 310000000
  });
  const shot = Q.shotOf(segment, 'startAsset');
  assert.match(shot.image, /^file:/);
  assert.match(shot.thumb, /thumb\.jpg$/);
  assert.equal(shot.file.bytes, 1234);
  assert.equal(shot.value, 310000000);
  assert.equal(segment.startShot, '');
});

test('shot replacement is bound to the requested segment and confirmed entries need explicit correction', () => {
  const entry = Q.normalizeEntry({
    id: 'entry-1', status: 'confirmed', rentalMode: 'cash-items', income: 100, actualRentalFee: 0,
    accountingDate: '2026-11-17', segments: [{
      id: 'seg-1', startedAt: '2026-11-17T08:00:00.000Z', endedAt: '2026-11-17T09:00:00.000Z',
      startShot: 'data:image/png;base64,c3RhcnQ=', startTotal: 300,
      endShot: 'data:image/png;base64,ZW5k', endTotal: 200,
      startCashShot: 'data:image/png;base64,c3RhcnRjYXNo', startCashBalance: 100,
      endCashShot: 'data:image/png;base64,ZW5kY2FzaA==', endCashBalance: 50,
      ratioCoinPerYuan: 10
    }]
  }, '2026-11-17T09:00:00.000Z');
  assert.throws(() => Q.replaceShotOnEntry(entry, 'seg-1', 'endCash', capture(9), {}), /已确认记录/);
  const next = Q.replaceShotOnEntry(entry, 'seg-1', 'endCash', {
    dataUrl: 'data:image/png;base64,bmV3Y2FzaA==', width: 2560, height: 1440, source: 'hotkey',
    ocr: { ok: true, value: 40, valueText: '40', rawValueText: '40', unit: '', icon: 'silver' }
  }, { allowConfirmed: true, replace: true, now: '2026-11-17T09:10:00.000Z' });
  assert.equal(next.segments[0].endCashShot, 'data:image/png;base64,bmV3Y2FzaA==');
  assert.equal(next.segments[0].endCashBalance, 40);
  assert.equal(next.segments[0].endShot.startsWith('data:image/'), true);
  assert.equal(next.status, 'confirmed');
  assert.throws(() => Q.deleteShot({ ...baseState(), quickEntries: [entry] }, { entryId: 'entry-1', segmentId: 'seg-1', kind: 'endCash' }), /已确认记录/);
});

test('cleaning confirmed screenshot attachments preserves values, fees, net income, and pending images', () => {
  const state = {
    ...baseState(),
    quickEntries: [
      {
        id: 'confirmed-shot', status: 'confirmed', income: 188, rentalMode: 'manual', actualRentalFee: 50,
        otherExpenses: 0, accountingDate: '2026-11-18', confirmedAt: '2026-11-18T06:00:00.000Z', net: 138,
        segments: [{
          id: 'seg-confirmed', startedAt: '2026-11-18T05:00:00.000Z', endedAt: '2026-11-18T06:00:00.000Z',
          startShot: 'data:image/png;base64,c3RhcnQ=', startShotThumb: 'data:image/jpeg;base64,dGh1bWI=', startShotDetail: 'data:image/jpeg;base64,ZGV0YWls',
          startTotal: 319200000, startOcr: { ok: true, value: 319200000, valueText: '319.2M' },
          startCashShot: 'data:image/png;base64,Y2FzaA==', startCashShotThumb: 'data:image/jpeg;base64,Y2FzaHRodW1i',
          startCashBalance: 6955000, startCashOcr: { ok: true, value: 6955000, valueText: '6,955K', icon: 'silver' }
        }]
      },
      {
        id: 'pending-shot', status: 'review', income: 188, rentalMode: 'manual', actualRentalFee: 50,
        otherExpenses: 0,
        segments: [{
          id: 'seg-pending', startedAt: '2026-11-18T07:00:00.000Z', endedAt: '2026-11-18T08:00:00.000Z',
          endShot: 'data:image/png;base64,cGVuZGluZw==', endShotThumb: 'data:image/jpeg;base64,cGVuZGluZ3RodW1i',
          endTotal: 318900000, endOcr: { ok: true, value: 318900000, valueText: '318.9M' }
        }]
      }
    ]
  };
  const before = Q.screenshotStorageStats(state);
  assert.equal(before.confirmedImages, 2);
  assert.equal(before.pendingImages, 1);
  assert.ok(before.confirmedBytes > before.pendingBytes);
  const confirmedBefore = state.quickEntries[0];
  const feeBefore = Q.entryRentalFee(confirmedBefore);
  const netBefore = Q.entryNet(confirmedBefore);

  const result = Q.clearConfirmedScreenshotImages(state);
  const confirmed = result.state.quickEntries[0];
  const pending = result.state.quickEntries[1];
  const segment = confirmed.segments[0];
  assert.equal(result.removedImages, 2);
  assert.ok(result.releasedBytes > 0);
  assert.equal(segment.startShot, '');
  assert.equal(segment.startShotThumb, '');
  assert.equal(segment.startShotDetail, '');
  assert.equal(segment.startShotCleared, true);
  assert.equal(segment.startCashShot, '');
  assert.equal(segment.startCashShotCleared, true);
  assert.equal(segment.startTotal, 319200000);
  assert.equal(segment.startCashBalance, 6955000);
  assert.equal(segment.startOcr.value, 319200000);
  assert.equal(segment.startCashOcr.value, 6955000);
  assert.equal(Q.entryRentalFee(confirmed), feeBefore);
  assert.equal(Q.entryNet(confirmed), netBefore);
  assert.equal(confirmed.net, 138);
  assert.equal(pending.segments[0].endShot, 'data:image/png;base64,cGVuZGluZw==');
  assert.equal(Q.screenshotStorageStats(result.state).confirmedImages, 0);
  assert.equal(Q.screenshotStorageStats(result.state).pendingImages, 1);
  const problems = Q.segmentProblems(segment, 'balance-items');
  assert.ok(!problems.includes('还差开始总资产截图'));
  assert.ok(!problems.includes('还差开始哈夫币余额截图'));
  assert.equal(Q.clearConfirmedScreenshotImages(result.state).releasedBytes, 0);
});

test('linear start draft inherits the active lease balance and keeps workday metadata on the draft', () => {
  const state = baseState();
  state.settings.quick.defaultCommissionRate = 12.5;
  state.settings.quick.defaultSplitCount = 2;
  state.rentalLeases = [{
    id: 'lease-linear',
    remark: '验收号',
    loginAccount: 'abc',
    defaultCoinPerYuan: 200000,
    initialHaufcoin: 100000000,
    settlementMode: 'per-order',
    returnedAt: '',
    archivedAt: '',
    createdAt: '2026-12-01T08:00:00.000Z'
  }];
  const result = Q.createLinearStartDraft(state, {
    leaseId: 'lease-linear',
    now: '2026-12-02T13:00:00.000Z'
  });
  assert.equal(result.entry.status, 'draft');
  assert.equal(result.entry.income, null);
  assert.equal(result.entry.workdayId, result.workday.id);
  assert.equal(result.entry.accountingDate, result.workday.businessDate);
  assert.equal(result.entry.commissionRate, 12.5);
  assert.equal(result.entry.splitCount, 2);
  assert.equal(result.entry.segments.length, 1);
  assert.equal(result.entry.segments[0].startCashBalance, 100000000);
  assert.equal(result.entry.segments[0].endCashBalance, null);
  assert.equal(result.entry.segments[0].ratioCoinPerYuan, 200000);
  const normalized = Q.normalizeEntry(result.entry);
  assert.equal(normalized.workdayId, result.workday.id);
  assert.equal(normalized.accountingDate, result.workday.businessDate);
  const preferred = Q.preferredActiveLease(result.state);
  assert.equal(preferred.lease.id, 'lease-linear');
  assert.equal(preferred.balance, 100000000);
  assert.equal(preferred.billingMode, 'balance-manual');
  assert.equal(preferred.cashRate, 200000);
  assert.equal(preferred.lowBalance, false);
});

test('switching leases inside one draft accepts a zero ending balance and keeps both fees separate', () => {
  const state = baseState();
  state.settings.quick.defaultCommissionRate = 0;
  state.settings.quick.defaultSplitCount = 1;
  state.rentalLeases = [
    {
      id: 'lease-a', remark: 'A号', defaultCoinPerYuan: 200000,
      initialHaufcoin: 100000000, settlementMode: 'per-order', returnedAt: '', archivedAt: '',
      createdAt: '2026-12-01T08:00:00.000Z'
    },
    {
      id: 'lease-b', remark: 'B号', defaultCoinPerYuan: 400000,
      initialHaufcoin: 80000000, settlementMode: 'per-order', returnedAt: '', archivedAt: '',
      createdAt: '2026-12-02T08:00:00.000Z'
    }
  ];
  const started = Q.createLinearStartDraft(state, {
    leaseId: 'lease-a',
    commissionRate: 15,
    splitCount: 2,
    now: '2026-12-02T10:00:00.000Z',
    idFactory: (() => {
      const ids = ['entry-linear', 'segment-a'];
      return () => ids.shift();
    })()
  });
  const switched = Q.switchLeaseInDraft(started.state, started.entry.id, {
    oldEndBalance: 0,
    nextLeaseId: 'lease-b',
    now: '2026-12-02T11:00:00.000Z',
    idFactory: () => 'segment-b'
  });
  assert.equal(switched.entry.segments.length, 2);
  assert.equal(switched.entry.segments[0].endCashBalance, 0);
  assert.equal(switched.entry.segments[0].endedAt, '2026-12-02T11:00:00.000Z');
  assert.equal(switched.entry.segments[1].rentalLeaseId, 'lease-b');
  assert.equal(switched.entry.segments[1].billingMode, 'balance-manual');
  assert.equal(switched.entry.segments[1].ratioCoinPerYuan, 400000);
  assert.equal(switched.entry.segments[1].startCashBalance, 80000000);
  assert.equal(switched.entry.segments[1].endCashBalance, null);
  assert.equal(switched.entry.commissionRate, 15);
  assert.equal(switched.entry.splitCount, 2);

  const entry = switched.entry;
  entry.segments[1].endCashBalance = 40000000;
  entry.segments[1].endCashManual = 40000000;
  entry.segments[1].endCashAt = '2026-12-02T12:00:00.000Z';
  entry.segments[1].endCashSource = 'manual';
  entry.segments[1].endedAt = '2026-12-02T12:00:00.000Z';
  entry.accountingDate = '';
  const confirmed = Q.saveEntry(switched.state, entry.id, {
    income: 1400,
    commissionRate: entry.commissionRate,
    splitCount: entry.splitCount,
    rentalMode: entry.rentalMode,
    billingOption: entry.billingOption,
    fillMethod: 'manual',
    rentalLeaseId: entry.rentalLeaseId,
    workdayId: entry.workdayId,
    actualRentalFee: null,
    otherExpenses: 0,
    note: '',
    segments: entry.segments
  }, { confirm: true, now: '2026-12-02T12:01:00.000Z' });
  const booking = Q.quickRentalBooking(confirmed.state, confirmed.entry);
  assert.deepEqual(booking.parts.map(part => [part.leaseId, part.amount, part.bookedCost]), [
    ['lease-a', 500, 500],
    ['lease-b', 100, 100]
  ]);
  assert.equal(booking.bookedCost, 600);
  assert.equal(confirmed.entry.net, -5);
  assert.equal(confirmed.entry.accountingDate, started.workday.businessDate);
  assert.equal(confirmed.entry.workdayId, started.workday.id);
});

test('quick entry works as a draft or direct settlement without replacing a parallel record', () => {
  const L = require('./quick-ledger');
  const now = '2026-12-04T01:00:00.000Z';
  const state = {quickEntries: [], rentalLeases: []};
  const workday = {workdayId: 'active-day', accountingDate: '2026-12-03'};
  const own = {...L.emptyEntry(now, () => 'own'), ...workday, linearFlow: true, rentalMode: 'none'};
  assert.equal(L.primaryActionForEntry(own, state), 'save-draft');
  const draft = L.saveEntry(state, own.id, own, {confirm: false, now});
  assert.equal(draft.entry.status, 'draft');
  assert.equal(L.normalizeEntry(draft.entry).linearFlow, true);
  assert.equal(draft.entry.workdayId, workday.workdayId);

  const cash = {...L.emptyEntry(now, () => 'cash'), ...workday, linearFlow: true,
    rentalMode: 'balance-manual', billingOption: 'coin', fillMethod: 'manual',
    segments: [{startCashBalance: 100000000, ratioCoinPerYuan: 200000}]};
  assert.equal(L.primaryActionForEntry(cash, draft.state), 'save-draft');
  const ready = {...cash, income: 100, segments: [{...cash.segments[0], endCashBalance: 96000000}]};
  assert.equal(L.primaryActionForEntry(ready, draft.state), 'confirm');
  const settled = L.saveEntry(draft.state, ready.id, ready, {confirm: true, now});
  assert.equal(settled.entry.net, 80);
  assert.equal(settled.entry.accountingDate, workday.accountingDate);
  assert.deepEqual(settled.state.quickEntries.find(entry => entry.id === own.id), draft.entry);
  assert.equal(L.primaryActionForEntry({...own, income: 0}, settled.state), 'confirm');
});
