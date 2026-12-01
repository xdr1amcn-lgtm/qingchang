const test = require('node:test');
const assert = require('node:assert/strict');
const Q = require('./quick-ledger');
const { encryptBackup, decryptBackup } = require('./backup-crypto');

const png = 'data:image/png;base64,c2NyZWVuc2hvdA==';
const ratio = 450000;

function cashOcr(value, valueText, unit = 'K', icon = 'silver') {
  return { ok: true, value, valueText, unit, rawText: `哈夫币 ${valueText}`, reason: '', precision: '', icon };
}

function segment(overrides = {}) {
  return Q.normalizeSegment({
    id: 'seg-1',
    accountLabel: '验收号',
    startedAt: '2026-11-18T01:00:00.000Z',
    endedAt: '2026-11-18T05:00:00.000Z',
    startShot: png,
    endShot: png,
    startCashShot: png,
    endCashShot: png,
    startTotal: 300000000,
    endTotal: 290000000,
    startCashBalance: 20000000,
    endCashBalance: 14000000,
    ratioCoinPerYuan: ratio,
    startTotalSource: 'hotkey',
    endTotalSource: 'hotkey',
    startCashSource: 'hotkey',
    endCashSource: 'hotkey',
    startOcr: { ok: true, value: 300000000, valueText: '300M', unit: 'M' },
    endOcr: { ok: true, value: 290000000, valueText: '290M', unit: 'M' },
    startCashOcr: cashOcr(20000000, '20,000K'),
    endCashOcr: cashOcr(14000000, '14,000K'),
    startCashVerified: true,
    startCashVerifiedValue: 20000000,
    endCashVerified: true,
    endCashVerifiedValue: 14000000,
    suitQty: 2,
    suitPrice: 18,
    suitPriceUnit: 'cny',
    suitCashTreatment: 'separate',
    ammoQty: 30,
    ammoPrice: 4000,
    ammoPriceUnit: 'game',
    ammoCashTreatment: 'separate',
    ...overrides
  }, '2026-11-18T05:00:00.000Z');
}

function stateWith(segments, settings = {}) {
  const entry = Q.normalizeEntry({
    id: 'entry-1',
    status: 'review',
    createdAt: '2026-11-18T01:00:00.000Z',
    updatedAt: '2026-11-18T05:00:00.000Z',
    income: 100,
    rentalMode: 'balance-items',
    actualRentalFee: null,
    otherExpenses: 0,
    segments
  }, '2026-11-18T05:00:00.000Z');
  return {
    version: 1,
    accounts: [],
    orders: [],
    rentalLeases: [],
    settings: { quick: { defaultCoinPerYuan: ratio, defaultBillingMode: 'balance-items', ...settings }, shortcuts: { session: 'F8', marker: 'F9' } },
    quickEntries: [entry]
  };
}

function save(state, input = {}, options = { confirm: true }) {
  return Q.saveEntry(state, 'entry-1', {
    income: 100,
    rentalMode: 'balance-items',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: state.quickEntries[0].segments,
    ...input
  }, { now: '2026-11-18T06:00:00.000Z', ...options });
}

test('balance-items charges cash, suits and AW ammo with mixed price units', () => {
  const seg = segment();
  const breakdown = Q.balanceBreakdown(seg);
  assert.equal(breakdown.complete, true);
  assert.ok(Math.abs(breakdown.cashFee - 6000000 / ratio) < 1e-9);
  assert.equal(breakdown.suitFee, 36);
  assert.ok(Math.abs(breakdown.ammoFee - (30 * 4000) / ratio) < 1e-9);
  assert.ok(Math.abs(breakdown.totalFee - (6000000 / ratio + 36 + (30 * 4000) / ratio)) < 1e-9);
  assert.equal(breakdown.ruleVersion, 2);
  const entry = stateWith([seg]).quickEntries[0];
  assert.ok(Math.abs(Q.entryRentalFee(entry) - breakdown.totalFee) < 1e-9);
  assert.equal(Q.entryNet(entry), 100 - breakdown.totalFee);
});

test('suit and ammo keep independent inclusion choices', () => {
  const suitIncluded = Q.balanceBreakdown(segment({ suitCashTreatment: 'included', ammoCashTreatment: 'separate' }));
  assert.equal(suitIncluded.suitFee, 0);
  assert.ok(suitIncluded.ammoFee > 0);
  assert.equal(suitIncluded.complete, true);

  const ammoIncluded = Q.balanceBreakdown(segment({ suitCashTreatment: 'separate', ammoCashTreatment: 'included' }));
  assert.equal(ammoIncluded.ammoFee, 0);
  assert.equal(ammoIncluded.suitFee, 36);
  assert.equal(ammoIncluded.complete, true);

  const bothIncluded = Q.balanceBreakdown(segment({ suitCashTreatment: 'included', ammoCashTreatment: 'included' }));
  assert.equal(bothIncluded.suitFee, 0);
  assert.equal(bothIncluded.ammoFee, 0);
  assert.ok(Math.abs(bothIncluded.totalFee - 6000000 / ratio) < 1e-9);
  assert.equal(bothIncluded.complete, true);
});

test('partial inclusion requires the actual extra fee instead of guessing', () => {
  const manualMissing = Q.balanceBreakdown(segment({ suitCashTreatment: 'manual', suitManualFee: null }));
  assert.equal(manualMissing.complete, false);
  assert.ok(manualMissing.issues.some(issue => /六套实际另收费用/.test(issue)));
  assert.equal(manualMissing.suitFee, null);

  const manualFilled = Q.balanceBreakdown(segment({ suitCashTreatment: 'manual', suitManualFee: 20 }));
  assert.equal(manualFilled.complete, true);
  assert.equal(manualFilled.suitFee, 20);
});

test('empty quantity is treated as zero while a positive quantity still validates price', () => {
  const empty = Q.balanceBreakdown(segment({ suitQty: null }));
  assert.equal(empty.suit.complete, true);
  assert.equal(empty.suitFee, 0);
  assert.equal(empty.complete, true);

  const zero = Q.balanceBreakdown(segment({ suitQty: 0, suitPrice: null, suitPriceUnit: '' }));
  assert.equal(zero.suit.complete, true);
  assert.equal(zero.suitFee, 0);
  assert.equal(zero.complete, true);

  const positive = Q.balanceBreakdown(segment({ suitQty: 1, suitPrice: null, suitPriceUnit: '' }));
  assert.equal(positive.complete, false);
  assert.ok(positive.suit.issues.some(issue => /请填写六套单价/.test(issue)));
});

test('missing price or unit stays pending without guessing', () => {
  const noPrice = Q.balanceBreakdown(segment({ suitPrice: null }));
  assert.equal(noPrice.complete, false);
  assert.ok(noPrice.suit.issues.some(issue => /请填写六套单价/.test(issue)));

  const noUnit = Q.balanceBreakdown(segment({ ammoPriceUnit: '' }));
  assert.equal(noUnit.complete, false);
  assert.ok(noUnit.ammo.issues.some(issue => /请选择AW子弹单价单位/.test(issue)));

  const noRatio = Q.balanceBreakdown(segment({ ratioCoinPerYuan: 0 }));
  assert.equal(noRatio.complete, false);
  assert.ok(noRatio.cashFee == null);
});

test('total asset increase does not block manual suit and ammo consumption', () => {
  const seg = segment({ startTotal: 280000000, endTotal: 290000000 });
  const breakdown = Q.balanceBreakdown(seg);
  assert.equal(breakdown.assetIncrease, true);
  assert.equal(breakdown.cashDelta, 6000000);
  assert.equal(breakdown.complete, true);
  assert.equal(breakdown.suitFee, 36);
  assert.ok(breakdown.totalFee > 0);
  assert.match(breakdown.itemIncreaseMessage, /总资产比开始时多/);
  assert.ok(Math.abs(breakdown.itemDelta - (-16000000)) < 1e-9);
});

test('cash increase falls back to zero automatically and remains manually adjustable', () => {
  const seg = segment({ startCashBalance: 20000000, endCashBalance: 22000000 });
  const automatic = Q.balanceBreakdown(seg);
  assert.equal(automatic.cashIncrease, true);
  assert.equal(automatic.complete, true);
  assert.equal(automatic.cashFee, 0);
  assert.equal(automatic.billableCoins, 0);
  assert.match(automatic.cashIncreaseMessage, /自动按 0 计/);

  const manual = Q.balanceBreakdown({ ...seg, cashBillableCoins: 3000000 });
  assert.equal(manual.complete, true);
  assert.equal(manual.billableSource, 'manual');
  assert.ok(Math.abs(manual.cashFee - 3000000 / ratio) < 1e-9);

  const state = stateWith([seg]);
  const saved = save(state);
  assert.equal(saved.entry.status, 'confirmed');
  assert.equal(Q.entryRentalFee(saved.entry), 36 + (30 * 4000) / ratio);
});

test('actual rental fee overrides the whole entry without stacking item estimates', () => {
  const seg = segment();
  const state = stateWith([seg]);
  const saved = save(state, { actualRentalFee: 0 });
  assert.equal(saved.entry.status, 'confirmed');
  assert.equal(saved.entry.net, 100);
  assert.equal(Q.entryRentalFee(saved.entry), 0);
  assert.equal(Q.balanceBreakdown(saved.entry.segments[0]).totalFee > 0, true);
});

test('asset-only balance rule never asks whether six suits or AW ammo were deducted from cash', () => {
  const seg = segment({
    itemCashRule: 'asset-only',
    suitCashTreatment: '',
    ammoCashTreatment: ''
  });
  const breakdown = Q.balanceBreakdown(seg);
  assert.equal(breakdown.complete, true);
  assert.equal(breakdown.suit.treatment, 'separate');
  assert.equal(breakdown.ammo.treatment, 'separate');
  assert.equal(breakdown.suit.assetOnly, true);
  assert.equal(breakdown.ammo.assetOnly, true);
  assert.equal(breakdown.suitFee, 36);
  assert.ok(Math.abs(breakdown.ammoFee - (30 * 4000) / ratio) < 1e-9);
});

test('new balance-item segments store the asset-only item rule automatically', () => {
  const state = {
    version: 1,
    accounts: [],
    orders: [],
    rentalLeases: [],
    settings: {
      quick: {
        defaultCoinPerYuan: ratio,
        defaultBillingMode: 'balance-items',
        defaultSuitPrice: 2,
        defaultSuitPriceUnit: 'cny',
        defaultAmmoPrice: 0.6,
        defaultAmmoPriceUnit: 'cny'
      },
      shortcuts: {}
    },
    quickEntries: []
  };
  const started = Q.startSegment(state, {
    dataUrl: png,
    width: 2560,
    height: 1440,
    ocr: { ok: true, value: 300000000, valueText: '300M' }
  }, { now: '2026-11-18T09:00:00.000Z' });
  assert.equal(started.segment.itemCashRule, 'asset-only');
  assert.equal(started.segment.suitCashTreatment, 'separate');
  assert.equal(started.segment.ammoCashTreatment, 'separate');
});

test('legacy balance-item rules survive save when only the note changes', () => {
  const included = Q.normalizeEntry({
    id: 'legacy-included',
    status: 'confirmed',
    confirmedAt: '2026-11-18T05:00:00.000Z',
    accountingDate: '2026-11-18',
    income: 100,
    rentalMode: 'balance-items',
    actualRentalFee: null,
    otherExpenses: 0,
    note: '旧备注',
    segments: [segment({ id: 'seg-included', itemCashRule: '', suitCashTreatment: 'included', ammoCashTreatment: 'included' })]
  }, '2026-11-18T05:00:00.000Z');
  const partial = Q.normalizeEntry({
    id: 'legacy-partial',
    status: 'confirmed',
    confirmedAt: '2026-11-18T05:00:00.000Z',
    accountingDate: '2026-11-18',
    income: 100,
    rentalMode: 'balance-items',
    actualRentalFee: null,
    otherExpenses: 0,
    note: '旧备注',
    segments: [segment({
      id: 'seg-partial',
      itemCashRule: '',
      suitCashTreatment: 'manual',
      suitManualFee: 20,
      ammoCashTreatment: 'included'
    })]
  }, '2026-11-18T05:00:00.000Z');
  included.net = Q.entryNet(included);
  partial.net = Q.entryNet(partial);
  const state = stateWith([included.segments[0]]);
  state.quickEntries = [included, partial];

  for (const before of state.quickEntries) {
    const beforeFee = Q.entryRentalFee(before);
    const beforeNet = Q.entryNet(before);
    const saved = Q.saveEntry(state, before.id, {
      income: before.income,
      rentalMode: before.rentalMode,
      actualRentalFee: before.actualRentalFee,
      otherExpenses: before.otherExpenses,
      note: `${before.note}（只改备注）`,
      segments: structuredClone(before.segments)
    }, { confirm: true, now: '2026-11-18T06:00:00.000Z' });
    assert.equal(Q.entryRentalFee(saved.entry), beforeFee);
    assert.equal(Q.entryNet(saved.entry), beforeNet);
    assert.equal(saved.entry.segments[0].itemCashRule, '');
    assert.equal(saved.entry.segments[0].suitCashTreatment, before.segments[0].suitCashTreatment);
    assert.equal(saved.entry.segments[0].ammoCashTreatment, before.segments[0].ammoCashTreatment);
    assert.equal(saved.entry.note, `${before.note}（只改备注）`);
  }
});

test('legacy records switch to the asset-only rule only by explicit action', () => {
  const legacy = Q.normalizeEntry({
    id: 'legacy-switch',
    status: 'confirmed',
    confirmedAt: '2026-11-18T05:00:00.000Z',
    accountingDate: '2026-11-18',
    income: 100,
    rentalMode: 'balance-items',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: [segment({ itemCashRule: '', suitCashTreatment: 'included', ammoCashTreatment: 'included' })]
  }, '2026-11-18T05:00:00.000Z');
  legacy.net = Q.entryNet(legacy);
  const beforeFee = Q.entryRentalFee(legacy);
  const switched = Q.setItemCashRule(legacy, 'asset-only');
  const state = stateWith([legacy.segments[0]]);
  state.quickEntries = [legacy];
  const saved = Q.saveEntry(state, legacy.id, {
    income: legacy.income,
    rentalMode: legacy.rentalMode,
    actualRentalFee: legacy.actualRentalFee,
    otherExpenses: legacy.otherExpenses,
    note: '明确切换新规则',
    segments: switched.segments
  }, { confirm: true, now: '2026-11-18T06:00:00.000Z' });
  assert.equal(saved.entry.segments[0].itemCashRule, 'asset-only');
  assert.ok(Q.entryRentalFee(saved.entry) > beforeFee);
});

test('a new account segment follows an existing legacy entry rule', () => {
  const legacySegment = segment({ itemCashRule: '', suitCashTreatment: 'included', ammoCashTreatment: 'included' });
  const state = stateWith([legacySegment]);
  const started = Q.startSegment(state, {
    dataUrl: png,
    width: 2560,
    height: 1440,
    ocr: { ok: true, value: 300000000, valueText: '300M' }
  }, { now: '2026-11-18T09:00:00.000Z' });
  assert.equal(started.segment.itemCashRule, '');
  assert.equal(started.segment.suitCashTreatment, '');
  assert.equal(started.segment.ammoCashTreatment, '');
});

test('new segments copy current settings and old records keep their own prices', () => {
  let state = {
    version: 1,
    accounts: [],
    orders: [],
    rentalLeases: [],
    settings: {
      quick: {
        defaultCoinPerYuan: ratio,
        defaultBillingMode: 'balance-items',
        defaultSuitPrice: 20,
        defaultSuitPriceUnit: 'cny',
        defaultAmmoPrice: 5000,
        defaultAmmoPriceUnit: 'game'
      },
      shortcuts: {}
    },
    quickEntries: []
  };
  const started = Q.startSegment(state, { dataUrl: png, width: 2560, height: 1440, ocr: { ok: true, value: 300000000, valueText: '300M' } }, { now: '2026-11-18T01:00:00.000Z' });
  const first = started.segment;
  assert.equal(first.suitPrice, 20);
  assert.equal(first.suitPriceUnit, 'cny');
  assert.equal(first.ammoPrice, 5000);
  assert.equal(first.ammoPriceUnit, 'game');

  state = started.state;
  state.settings.quick.defaultSuitPrice = 99;
  assert.equal(state.quickEntries[0].segments[0].suitPrice, 20);
});

test('balance-items entry keeps rule version 2 while legacy cash-items stays version 1', () => {
  const balance = Q.normalizeEntry({ id: 'b', rentalMode: 'balance-items', segments: [] });
  assert.equal(balance.billingRuleVersion, 2);
  const legacy = Q.normalizeEntry({ id: 'c', rentalMode: 'cash-items', segments: [] });
  assert.equal(legacy.billingRuleVersion, 1);
  assert.equal(legacy.rentalMode, 'cash-items');
});

test('deleting one segment keeps other segments and recalculates', () => {
  const first = segment();
  const second = segment({ id: 'seg-2', accountLabel: '第二个号', startTotal: 100000000, endTotal: 90000000, startCashBalance: 10000000, endCashBalance: 6000000 });
  const state = stateWith([first, second]);
  const result = Q.deleteSegment(state, { entryId: 'entry-1', segmentId: 'seg-1' }, { now: '2026-11-18T06:00:00.000Z' });
  assert.equal(result.entry.segments.length, 1);
  assert.equal(result.entry.segments[0].id, 'seg-2');
  assert.equal(result.state.quickEntries[0].segments[0].id, 'seg-2');
});

test('confirmed records require an explicit correction before segment deletion', () => {
  const state = stateWith([segment()]);
  state.quickEntries[0].status = 'confirmed';
  state.quickEntries[0].confirmedAt = '2026-11-18T06:00:00.000Z';
  state.quickEntries[0].accountingDate = '2026-11-18';
  state.quickEntries[0].net = 50;
  assert.throws(() => Q.deleteSegment(state, { entryId: 'entry-1', segmentId: 'seg-1' }), /已确认记录/);
  const result = Q.deleteSegment(state, { entryId: 'entry-1', segmentId: 'seg-1' }, { allowConfirmed: true });
  assert.equal(result.entry.segments.length, 0);
});

test('saved balance fields survive normalization', () => {
  const seg = segment();
  const state = stateWith([seg]);
  const saved = save(state, { actualRentalFee: 0 });
  const again = Q.normalizeEntry(JSON.parse(JSON.stringify(saved.entry)), '2026-11-18T07:00:00.000Z');
  const kept = again.segments[0];
  assert.equal(kept.suitQty, 2);
  assert.equal(kept.suitPrice, 18);
  assert.equal(kept.suitPriceUnit, 'cny');
  assert.equal(kept.suitCashTreatment, 'separate');
  assert.equal(kept.ammoQty, 30);
  assert.equal(kept.ammoPrice, 4000);
  assert.equal(kept.ammoPriceUnit, 'game');
  assert.equal(kept.ammoCashTreatment, 'separate');
  assert.equal(again.billingRuleVersion, 2);
});

test('balance quantities, prices, units and review state survive encrypted backup', () => {
  const state = stateWith([segment()]);
  state.quickEntries[0].status = 'review';
  const encrypted = encryptBackup(state, 'strong-pass-123');
  const restored = decryptBackup(encrypted, 'strong-pass-123');
  const restoredSegment = restored.quickEntries[0].segments[0];
  assert.equal(restoredSegment.suitQty, 2);
  assert.equal(restoredSegment.suitPrice, 18);
  assert.equal(restoredSegment.suitPriceUnit, 'cny');
  assert.equal(restoredSegment.suitCashTreatment, 'separate');
  assert.equal(restoredSegment.ammoQty, 30);
  assert.equal(restoredSegment.ammoPrice, 4000);
  assert.equal(restoredSegment.ammoPriceUnit, 'game');
  assert.equal(restoredSegment.ammoCashTreatment, 'separate');
  assert.equal(restoredSegment.startCashVerified, true);
  assert.equal(restoredSegment.endCashVerified, true);
  assert.equal(restored.quickEntries[0].billingRuleVersion, 2);
  assert.equal(Q.balanceBreakdown(restoredSegment).complete, true);
});

test('two segments can use different ratios and units and still sum once', () => {
  const first = segment();
  const second = segment({
    id: 'seg-2', accountLabel: '第二个号', ratioCoinPerYuan: 500000,
    startTotal: 180000000, endTotal: 170000000, startCashBalance: 12000000, endCashBalance: 8000000,
    suitPrice: 25, ammoPrice: 3000
  });
  const entry = stateWith([first, second]).quickEntries[0];
  const breakdown = Q.entryBalanceBreakdown(entry);
  assert.equal(breakdown.complete, true);
  assert.equal(breakdown.parts.length, 2);
  assert.ok(Math.abs(breakdown.cashFee - (6000000 / 450000 + 4000000 / 500000)) < 1e-9);
  assert.ok(Math.abs(breakdown.suitFee - (2 * 18 + 2 * 25)) < 1e-9);
  assert.ok(Math.abs(breakdown.ammoFee - (30 * 4000 / 450000 + 30 * 3000 / 500000)) < 1e-9);
  assert.ok(Math.abs(Q.entryRentalFee(entry) - breakdown.totalFee) < 1e-9);
  assert.ok(Math.abs(Q.entryRentalFee(entry) - (breakdown.cashFee + breakdown.suitFee + breakdown.ammoFee)) < 1e-9);
});
