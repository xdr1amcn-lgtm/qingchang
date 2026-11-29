const test = require('node:test');
const assert = require('node:assert/strict');
const Q = require('./quick-ledger');

const png = 'data:image/png;base64,c2NyZWVuc2hvdA==';
const ratio = 450000;

function cashOcr(value, valueText, unit = 'K', icon = 'silver') {
  return { ok: true, value, valueText, unit, rawText: `哈夫币 ${valueText}`, reason: '', precision: '界面显示到千位（K），个位未显示', icon };
}

function capture(value, ocr = null) {
  return {
    dataUrl: png,
    width: 2560,
    height: 1440,
    ocr: ocr || { ok: true, value, valueText: `${value / 1e6}M`, unit: 'M' }
  };
}

function cashSegment(overrides = {}) {
  return {
    id: 'cash-seg',
    accountLabel: '验收号',
    startedAt: '2026-11-17T10:00:00.000Z',
    endedAt: '2026-11-17T11:00:00.000Z',
    startShot: png,
    endShot: png,
    startCashShot: png,
    endCashShot: png,
    startTotal: 20000000,
    endTotal: 10000000,
    startCashBalance: 8000000,
    endCashBalance: 2000000,
    ratioCoinPerYuan: ratio,
    startCashAt: '2026-11-17T10:00:10.000Z',
    endCashAt: '2026-11-17T11:00:10.000Z',
    startTotalSource: 'hotkey',
    endTotalSource: 'hotkey',
    startCashSource: 'hotkey',
    endCashSource: 'hotkey',
    startCashOcr: { ok: true, value: 8000000, valueText: '8,000K', unit: 'K', icon: 'silver', rawText: '哈夫币 8,000K', reason: '', precision: '界面显示到千位（K），个位未显示' },
    endCashOcr: { ok: true, value: 2000000, valueText: '2,000K', unit: 'K', icon: 'silver', rawText: '哈夫币 2,000K', reason: '', precision: '界面显示到千位（K），个位未显示' },
    ...overrides
  };
}

function stateWith(segments, mode = 'cash-items') {
  return {
    version: 1,
    accounts: [],
    orders: [],
    settings: { quick: { defaultCoinPerYuan: ratio, defaultBillingMode: mode }, shortcuts: { session: 'F8', marker: 'F9' } },
    quickEntries: [{
      id: 'entry-cash',
      source: 'quick',
      status: 'review',
      createdAt: '2026-11-17T10:00:00.000Z',
      updatedAt: '2026-11-17T11:00:00.000Z',
      income: 100,
      rentalMode: mode,
      actualRentalFee: null,
      otherExpenses: 0,
      note: '',
      segments,
      net: null,
      orderId: ''
    }]
  };
}

function line(text, x, y, words) {
  const items = words.map(([word, wx, width, height = 20]) => ({ text: word, x: wx, y, width, height }));
  return { text, x: items[0].x, y, width: items[items.length - 1].x + items[items.length - 1].width - items[0].x, height: 22, words: items };
}

function ocr(lines) {
  return { width: 2560, height: 1440, lines };
}

test('真实样本 3,319K 换算为 3,319,000，右侧 794 按三角券排除', () => {
  const result = Q.parseHaufcoinBalance(ocr([
    line('0 3，319K', 2010, 60, [['0', 2010, 19], ['3', 2039, 11], ['，', 2053, 3], ['319K', 2060, 55]]),
    line('0 794 +', 2150, 60, [['0', 2150, 19], ['794', 2178, 40], ['+', 2229, 16]])
  ]));
  assert.equal(result.ok, true);
  assert.equal(result.value, 3319000);
  assert.equal(result.valueText, '3,319K');
  assert.equal(result.rawValueText, '3，319K');
  assert.match(result.rawText, /原始：3，319K/);
  assert.equal(result.unit, 'K');
  assert.equal(result.excluded.value, 794);
  assert.equal(result.excluded.valueText, '794+');
  assert.match(result.precision, /千位/);
  assert.match(result.rawText, /794/);
  assert.notEqual(result.value, 3319794);
});

test('真实样本 6,930K 的末位方框字符按零识别，不当成两个图标零候选', () => {
  const result = Q.parseHaufcoinBalance(ocr([
    line('0 6，93囗K', 2010, 60, [['0', 2010, 19], ['6', 2039, 11], ['，', 2053, 3], ['93', 2060, 22], ['囗', 2085, 14], ['K', 2103, 14]]),
    line('0 794 +', 2150, 60, [['0', 2150, 19], ['794', 2178, 40], ['+', 2229, 16]])
  ]));
  assert.equal(result.ok, true);
  assert.equal(result.value, 6930000);
  assert.equal(result.valueText, '6,930K');
  assert.equal(result.rawValueText, '6，93囗K');
  assert.equal(result.excluded.valueText, '794+');
  assert.doesNotMatch(result.reason || '', /两个/);
});

test('哈夫币解析支持 M / 万 / 带逗号原始币值，并拒绝单位不明', () => {
  const million = Q.parseHaufcoinBalance(ocr([
    line('1.2M', 2010, 60, [['1.2M', 2010, 70]]),
    line('888 +', 2120, 60, [['888', 2120, 40], ['+', 2170, 16]])
  ]));
  assert.equal(million.ok, true);
  assert.equal(million.value, 1200000);
  assert.equal(million.unit, 'M');

  const wan = Q.parseHaufcoinBalance(ocr([
    line('450万', 2010, 60, [['450万', 2010, 70]]),
    line('794 +', 2120, 60, [['794', 2120, 40], ['+', 2170, 16]])
  ]));
  assert.equal(wan.ok, true);
  assert.equal(wan.value, 4500000);
  assert.equal(wan.unit, '万');

  const exact = Q.parseHaufcoinBalance(ocr([
    line('1,234,567', 2010, 60, [['1,234,567', 2010, 120]]),
    line('794 +', 2160, 60, [['794', 2160, 40], ['+', 2210, 16]])
  ]));
  assert.equal(exact.ok, true);
  assert.equal(exact.value, 1234567);
  assert.equal(exact.unit, '');

  const noUnit = Q.parseHaufcoinBalance(ocr([
    line('3319', 2010, 60, [['3319', 2010, 60]]),
    line('794 +', 2100, 60, [['794', 2100, 40], ['+', 2150, 16]])
  ]));
  assert.equal(noUnit.ok, false);
  assert.match(noUnit.reason, /没有单位/);

  const periodAmbiguous = Q.parseHaufcoinBalance(ocr([
    line('3.319K', 2010, 60, [['3.319K', 2010, 80]]),
    line('794 +', 2120, 60, [['794', 2120, 40], ['+', 2170, 16]])
  ]));
  assert.equal(periodAmbiguous.ok, false);
  assert.equal(periodAmbiguous.value, undefined);
  assert.match(periodAmbiguous.reason, /可能是 3,319 或 3,319,000/);
  assert.deepEqual(periodAmbiguous.candidates.map(candidate => candidate.value), [3319, 3319000]);
  assert.equal(periodAmbiguous.rawValueText, '3.319K');
  assert.match(periodAmbiguous.rawText, /原始：3\.319K/);

  const millionAmbiguous = Q.parseHaufcoinBalance(ocr([
    line('1.234M', 2010, 60, [['1.234M', 2010, 80]]),
    line('794 +', 2120, 60, [['794', 2120, 40], ['+', 2170, 16]])
  ]));
  assert.equal(millionAmbiguous.ok, false);
  assert.equal(millionAmbiguous.value, undefined);
  assert.deepEqual(millionAmbiguous.candidates.map(candidate => candidate.value), [1234000, 1234000000]);
  assert.equal(millionAmbiguous.rawValueText, '1.234M');

  const decimalShort = Q.parseHaufcoinBalance(ocr([
    line('1.2M', 2010, 60, [['1.2M', 2010, 70]]),
    line('794 +', 2120, 60, [['794', 2120, 40], ['+', 2170, 16]])
  ]));
  assert.equal(decimalShort.ok, true);
  assert.equal(decimalShort.value, 1200000);
});

test('哈夫币解析不会因为右侧数值更大就选右侧，也不会在多个金额之间猜一个', () => {
  const reversed = Q.parseHaufcoinBalance(ocr([
    line('794', 2010, 60, [['794', 2010, 40]]),
    line('3,319K', 2080, 60, [['3,319K', 2080, 76]])
  ]));
  assert.equal(reversed.ok, false);
  assert.notEqual(reversed.value, 3319000);
  assert.match(reversed.reason, /无法确认/);

  const middle = Q.parseHaufcoinBalance(ocr([
    line('2.5M', 1180, 700, [['2.5M', 1180, 60]]),
    line('3,319K', 1300, 700, [['3,319K', 1300, 80]])
  ]));
  assert.equal(middle.ok, false);
  assert.match(middle.reason, /无法确认/);

  const onlyCoupon = Q.parseHaufcoinBalance(ocr([
    line('794 +', 2150, 60, [['794', 2150, 40], ['+', 2200, 16]])
  ]));
  assert.equal(onlyCoupon.ok, false);
  assert.match(onlyCoupon.reason, /三角券/);
});

test('哈夫币按相邻关系定位，不依赖固定右上角比例，覆盖常见画面比例', () => {
  for (const [width, height] of [[2560, 1440], [1920, 1200], [1920, 1440], [3440, 1440]]) {
    const x = Math.round(width * 0.62);
    const couponX = x + 150;
    const row = {
      width,
      height,
      lines: [
        line('6,930K', x, Math.round(height * 0.05), [['6,930K', x, 90]]),
        line('794 +', couponX, Math.round(height * 0.05), [['794', couponX, 40], ['+', couponX + 49, 16]])
      ]
    };
    const result = Q.parseHaufcoinBalance(row);
    assert.equal(result.ok, true, `${width}x${height}`);
    assert.equal(result.value, 6930000);
    assert.equal(result.excluded.valueText, '794+');
  }
});

test('二次识别只从放大后的金额框里取唯一带单位值', () => {
  const result = Q.parseHaufcoinCrop({
    width: 320,
    height: 100,
    lines: [line('6,930K', 35, 25, [['6,930K', 35, 110]])]
  });
  assert.equal(result.ok, true);
  assert.equal(result.value, 6930000);
  assert.equal(result.valueText, '6,930K');
});

test('现金与物品同时减少、仅现金减少、仅物品减少分别计算且合计一致', () => {
  const both = Q.cashBreakdown(cashSegment());
  assert.equal(both.complete, true);
  assert.equal(both.totalDelta, 10000000);
  assert.equal(both.cashDelta, 6000000);
  assert.equal(both.itemDelta, 4000000);
  assert.equal(both.totalFee, 10000000 / ratio);
  assert.equal(both.cashFee, 6000000 / ratio);
  assert.equal(both.itemFee, 4000000 / ratio);
  assert.ok(Math.abs(both.cashFee + both.itemFee - both.totalFee) < 1e-12);

  const cashOnly = Q.cashBreakdown(cashSegment({ startTotal: 20000000, endTotal: 14000000, startCashBalance: 8000000, endCashBalance: 2000000 }));
  assert.equal(cashOnly.complete, true);
  assert.equal(cashOnly.cashDelta, 6000000);
  assert.equal(cashOnly.itemDelta, 0);

  const itemOnly = Q.cashBreakdown(cashSegment({ startTotal: 20000000, endTotal: 16000000, startCashBalance: 8000000, endCashBalance: 8000000 }));
  assert.equal(itemOnly.complete, true);
  assert.equal(itemOnly.cashDelta, 0);
  assert.equal(itemOnly.itemDelta, 4000000);
});

test('物品净损耗为负、总资产小于哈夫币、资产或现金增加都转还没记完', () => {
  const negativeItem = Q.cashBreakdown(cashSegment({ startTotal: 20000000, endTotal: 15000000, startCashBalance: 8000000, endCashBalance: 2000000 }));
  assert.equal(negativeItem.complete, false);
  assert.ok(negativeItem.issues.some(issue => /其他资产比开始时多/.test(issue)));
  assert.equal(negativeItem.dataComplete, true);
  assert.equal(negativeItem.canEstimate, false);
  assert.equal(negativeItem.totalFee, null);
  assert.equal(negativeItem.itemDelta, -1000000);

  const totalBelowCash = Q.cashBreakdown(cashSegment({ startTotal: 1000000, startCashBalance: 2000000, endTotal: 0, endCashBalance: 0 }));
  assert.equal(totalBelowCash.complete, false);
  assert.ok(totalBelowCash.issues.some(issue => /开始哈夫币余额高于总资产/.test(issue)));

  const assetIncrease = Q.cashBreakdown(cashSegment({ startTotal: 10000000, endTotal: 11000000 }));
  assert.equal(assetIncrease.complete, false);
  assert.ok(assetIncrease.issues.some(issue => /总资产比开始时多/.test(issue)));
  assert.equal(assetIncrease.dataComplete, true);
  assert.equal(assetIncrease.totalDelta, -1000000);
  assert.equal(assetIncrease.totalFee, null);
  assert.match(assetIncrease.estimateBlockedReason, /资产比开始时多/);

  const cashIncrease = Q.cashBreakdown(cashSegment({ startCashBalance: 1000000, endCashBalance: 2000000 }));
  assert.equal(cashIncrease.complete, false);
  assert.ok(cashIncrease.issues.some(issue => /哈夫币比开始时多/.test(issue)));
  assert.equal(cashIncrease.dataComplete, true);
  assert.equal(cashIncrease.totalFee, null);
});

test('四图模式缺图、缺值、阶段时间倒置都会列出具体原因', () => {
  const missingImages = cashSegment({ startShot: '', endShot: '', startCashShot: '', endCashShot: '' });
  const problems = Q.segmentProblems(missingImages, 'cash-items');
  assert.ok(problems.some(issue => /还差开始总资产截图/.test(issue)));
  assert.ok(problems.some(issue => /还差开始哈夫币余额截图/.test(issue)));
  const missingValues = Q.segmentProblems(cashSegment({ startCashBalance: null, endCashBalance: null }), 'cash-items');
  assert.ok(missingValues.some(issue => /还差开始哈夫币余额/.test(issue)));
  const reversedTime = Q.segmentProblems(cashSegment({ startCashAt: '2026-11-17T11:00:10.000Z', endCashAt: '2026-11-17T10:00:10.000Z' }), 'cash-items');
  assert.ok(reversedTime.some(issue => /结束哈夫币截图早于开始截图/.test(issue)));
  const importedAfterEnd = Q.segmentProblems(cashSegment({ startCashSource: 'import', startCashAt: '2026-11-17T12:00:10.000Z' }), 'cash-items');
  assert.equal(importedAfterEnd.some(issue => /时间早于/.test(issue)), false);
});

test('补哈夫币截图复用当前账号段，换号后不串图，不新建段', () => {
  let state = stateWith([], 'cash-items');
  state.quickEntries[0].segments = [];
  let result = Q.startSegment(state, capture(20000000), { now: '2026-11-17T10:00:00.000Z', idFactory: () => 'seg-a' });
  assert.equal(result.entry.segments.length, 1);
  result = Q.attachShot(result.state, { entryId: result.entry.id, segmentId: 'seg-a', kind: 'startCash', capture: { dataUrl: png, ocr: cashOcr(3319000, '3,319K'), at: '2026-11-17T10:00:10.000Z' } }, { now: '2026-11-17T10:00:10.000Z' });
  assert.equal(result.entry.segments.length, 1);
  assert.equal(result.segment.startCashBalance, 3319000);
  assert.equal(Q.shotOf(result.segment, 'startAsset').captureSource, 'hotkey');
  assert.equal(Q.shotOf(result.segment, 'startCash').captureSource, 'import');
  result = Q.finishSegment(result.state, capture(10000000), { now: '2026-11-17T11:00:00.000Z' });
  assert.equal(result.entry.segments.length, 1);
  result = Q.attachShot(result.state, { entryId: result.entry.id, segmentId: 'seg-a', kind: 'endCash', capture: { dataUrl: png, ocr: cashOcr(2000000, '2,000K'), at: '2026-11-17T11:00:10.000Z' } }, { now: '2026-11-17T11:00:10.000Z' });
  assert.equal(result.entry.segments.length, 1);
  assert.equal(result.segment.endCashBalance, 2000000);
  assert.equal(result.segment.endShot, png);
  assert.equal(result.segment.startShot, png);

  const otherStart = Q.startSegment(result.state, capture(50000000), { now: '2026-11-17T12:00:00.000Z', idFactory: () => 'seg-b' });
  assert.equal(otherStart.entry.segments.length, 2);
  const beforeB = otherStart.entry.segments.find(segment => segment.id === 'seg-b').startCashBalance;
  const explicitA = Q.attachShot(otherStart.state, { entryId: otherStart.entry.id, segmentId: 'seg-a', kind: 'endCash', capture: { dataUrl: png, ocr: cashOcr(1, '1K') } }, { replace: true });
  assert.equal(explicitA.segment.id, 'seg-a');
  assert.equal(explicitA.segment.endCashBalance, 1);
  assert.equal(explicitA.entry.segments.find(segment => segment.id === 'seg-b').startCashBalance, beforeB);
  assert.equal(explicitA.entry.segments.length, 2);
  const implicitB = Q.attachShot(otherStart.state, { entryId: otherStart.entry.id, kind: 'endCash', capture: { dataUrl: png, ocr: cashOcr(2, '2K') } });
  assert.equal(implicitB.segment.id, 'seg-b');
  assert.equal(implicitB.entry.segments.find(segment => segment.id === 'seg-a').endCashBalance, 2000000);
});

test('F6 建立活动段，F7 结束后现金快捷键仍绑定同一段', () => {
  const state = { version: 1, accounts: [], orders: [], settings: { quick: { defaultCoinPerYuan: ratio, defaultBillingMode: 'cash-items' }, shortcuts: {} }, quickEntries: [] };
  const started = Q.startSegment(state, capture(20000000), { now: '2026-11-17T10:00:00.000Z', idFactory: () => 'seg-a' });
  assert.deepEqual(started.state.quickActiveSegment, { entryId: started.entry.id, segmentId: 'seg-a', at: '2026-11-17T10:00:00.000Z' });
  const startCash = Q.attachShot(started.state, { entryId: started.entry.id, segmentId: 'seg-a', kind: 'startCash', source: 'hotkey', capture: { dataUrl: png, ocr: cashOcr(8000000, '8,000K'), at: '2026-11-17T10:00:10.000Z' } }, { now: '2026-11-17T10:00:10.000Z' });
  const finished = Q.finishSegment(startCash.state, capture(10000000), { now: '2026-11-17T11:00:00.000Z' });
  assert.equal(finished.state.quickActiveSegment.entryId, started.entry.id);
  assert.equal(finished.state.quickActiveSegment.segmentId, 'seg-a');
  assert.throws(() => Q.resolveCashTarget(finished.state, 'startCash'), /当前账号段已结束/);
  const target = Q.resolveCashTarget(finished.state, 'endCash');
  assert.equal(target.entry.id, started.entry.id);
  assert.equal(target.segment.id, 'seg-a');
  const endCash = Q.attachShot(finished.state, { entryId: target.entry.id, segmentId: 'seg-a', kind: 'endCash', source: 'hotkey', capture: { dataUrl: png, ocr: cashOcr(2000000, '2,000K'), at: '2026-11-17T11:00:10.000Z' } }, { now: '2026-11-17T11:00:10.000Z' });
  assert.equal(endCash.entry.segments.length, 1);
  assert.equal(endCash.segment.startShot, png);
  assert.equal(endCash.segment.startCashShot, png);
  assert.equal(endCash.segment.endShot, png);
  assert.equal(endCash.segment.endCashShot, png);
  assert.throws(() => Q.resolveCashTarget(endCash.state, 'endCash'), /已经有结束哈夫币截图/);
  assert.throws(() => Q.resolveCashTarget(startCash.state, 'startCash'), /已经有开始哈夫币截图/);
  assert.throws(() => Q.attachShot(startCash.state, { entryId: started.entry.id, segmentId: 'seg-a', kind: 'startCash', source: 'hotkey', capture: { dataUrl: png, ocr: cashOcr(8000000, '8,000K') } }), /已经有开始哈夫币(余额)?截图/);
  const replaced = Q.attachShot(startCash.state, { entryId: started.entry.id, segmentId: 'seg-a', kind: 'startCash', source: 'hotkey', capture: { dataUrl: png, ocr: cashOcr(8000000, '8,000K') } }, { replace: true });
  assert.equal(replaced.segment.startCashShot, png);
  assert.equal(replaced.segment.startCashVerified, false);

  const saved = Q.saveEntry(endCash.state, endCash.entry.id, { income: 100, rentalMode: 'cash-items', actualRentalFee: null, otherExpenses: 0, segments: endCash.entry.segments }, { confirm: true, now: '2026-11-17T12:00:00.000Z' });
  assert.equal(saved.state.quickActiveSegment, undefined);
  assert.equal(Q.deleteEntry(endCash.state, endCash.entry.id).quickActiveSegment, undefined);
});

test('现金快捷键无目标、指针失效或目标不唯一时明确失败', () => {
  const empty = { version: 1, accounts: [], orders: [], settings: { quick: {}, shortcuts: {} }, quickEntries: [] };
  assert.throws(() => Q.resolveCashTarget(empty, 'startCash'), /没有进行中的账号段/);
  assert.throws(() => Q.resolveCashTarget(empty, 'endCash'), /找不到可保存结束哈夫币/);
  const stale = { ...empty, quickActiveSegment: { entryId: 'missing', segmentId: 'missing' } };
  assert.throws(() => Q.resolveCashTarget(stale, 'startCash'), /已变化或已确认/);
  const openMultiple = { ...empty, quickEntries: [
    { id: 'e1', status: 'draft', segments: [{ id: 's1', startedAt: '2026-11-17T10:00:00.000Z' }] },
    { id: 'e2', status: 'draft', segments: [{ id: 's2', startedAt: '2026-11-17T10:10:00.000Z' }] }
  ] };
  assert.throws(() => Q.resolveCashTarget(openMultiple, 'startCash'), /截图对应多个账号段/);
  const endMultiple = { ...empty, quickEntries: [
    { id: 'e1', status: 'review', segments: [{ id: 's1', startedAt: '2026-11-17T10:00:00.000Z', endedAt: '2026-11-17T10:30:00.000Z', startCashShot: png, startCashOcr: cashOcr(1000000, '1,000K') }] },
    { id: 'e2', status: 'review', segments: [{ id: 's2', startedAt: '2026-11-17T10:40:00.000Z', endedAt: '2026-11-17T11:10:00.000Z', startCashShot: png, startCashOcr: cashOcr(1000000, '1,000K') }] }
  ] };
  assert.throws(() => Q.resolveCashTarget(endMultiple, 'endCash'), /截图对应多个账号段/);
  const endedWithoutStart = { ...empty, quickEntries: [{ id: 'e1', status: 'review', segments: [{ id: 's1', startedAt: '2026-11-17T10:00:00.000Z', endedAt: '2026-11-17T10:30:00.000Z' }] }] };
  assert.throws(() => Q.resolveCashTarget(endedWithoutStart, 'endCash'), /找不到可保存结束哈夫币/);
});

test('migrate 清理失效活动段，保留有效指针', () => {
  const valid = { settings: {}, quickEntries: [{ id: 'e', status: 'review', segments: [{ id: 's', startedAt: '2026-11-17T10:00:00.000Z' }] }], quickActiveSegment: { entryId: 'e', segmentId: 's' } };
  Q.migrate(valid);
  assert.deepEqual(valid.quickActiveSegment, { entryId: 'e', segmentId: 's' });
  const invalid = { settings: {}, quickEntries: [{ id: 'e', status: 'review', segments: [{ id: 's', startedAt: '2026-11-17T10:00:00.000Z' }] }], quickActiveSegment: { entryId: 'e', segmentId: 'missing' } };
  Q.migrate(invalid);
  assert.equal(invalid.quickActiveSegment, undefined);
  const confirmed = { settings: {}, quickEntries: [{ id: 'e', status: 'confirmed', segments: [{ id: 's', startedAt: '2026-11-17T10:00:00.000Z' }] }], quickActiveSegment: { entryId: 'e', segmentId: 's' } };
  Q.migrate(confirmed);
  assert.equal(confirmed.quickActiveSegment, undefined);
});

test('多账号四图费用逐段相加，保存后重启仍使用手动修正值', () => {
  const first = cashSegment({ id: 'a', accountLabel: 'A号' });
  const second = cashSegment({ id: 'b', accountLabel: 'B号', startTotal: 10000000, endTotal: 5000000, startCashBalance: 4000000, endCashBalance: 1000000 });
  let state = stateWith([first, second]);
  let saved = Q.saveEntry(state, 'entry-cash', { income: 100, rentalMode: 'cash-items', actualRentalFee: null, otherExpenses: 0, segments: [first, second] }, { confirm: true, now: '2026-11-17T12:00:00.000Z' });
  const expectedFee = (10000000 + 5000000) / ratio;
  assert.ok(Math.abs(saved.entry.net - (100 - expectedFee)) < 1e-12);
  const restored = Q.normalizeEntry(JSON.parse(JSON.stringify(saved.entry)));
  assert.equal(restored.segments.length, 2);
  assert.equal(restored.segments[0].startCashBalance, 8000000);
  assert.ok(Math.abs(Q.entryRentalFee(restored) - expectedFee) < 1e-12);

  const corrected = { ...restored.segments[0], startCashManual: 7000000, startCashBalance: 7000000 };
  const correctedEntry = { ...restored, segments: [corrected, restored.segments[1]] };
  const correctedBreakdown = Q.cashBreakdown(corrected);
  assert.equal(correctedBreakdown.cashDelta, 5000000);
  assert.equal(correctedBreakdown.itemDelta, 5000000);
  const correctedFee = Q.entryRentalFee(correctedEntry);
  assert.ok(Math.abs(correctedFee - ((10000000 + 5000000) / ratio)) < 1e-12);
  assert.equal(Q.shotOf(corrected, 'startCash').source, 'manual');
});

test('图标和数值未确认时不能直接确认记账；确认原值、手动录入或实际租号费可以解除', () => {
  const unconfirmed = cashSegment({
    startCashSource: 'legacy',
    startCashOcr: { ok: true, value: 8000000, valueText: '8,000K', unit: 'K', icon: 'unknown', rawText: '哈夫币 8,000K', reason: '银色硬币图标颜色未确认，请核对原图' }
  });
  assert.equal(Q.cashShotNeedsConfirmation(unconfirmed, 'startCash'), true);
  assert.ok(Q.segmentProblems(unconfirmed, 'cash-items').some(issue => /图标和数值/.test(issue)));
  assert.throws(() => Q.saveEntry(stateWith([unconfirmed]), 'entry-cash', { income: 100, rentalMode: 'cash-items', actualRentalFee: null, otherExpenses: 0, segments: [unconfirmed] }, { confirm: true }), /图标和数值/);

  const confirmed = Q.confirmShot(stateWith([unconfirmed]), { entryId: 'entry-cash', segmentId: 'cash-seg', kind: 'startCash' }, { now: '2026-11-17T12:00:00.000Z' });
  const confirmedSegment = confirmed.entry.segments[0];
  assert.equal(confirmedSegment.startCashBalance, 8000000);
  assert.equal(confirmedSegment.startCashManual ?? null, null);
  assert.equal(confirmedSegment.startCashVerified, true);
  assert.equal(confirmedSegment.startCashVerifiedValue, 8000000);
  assert.equal(Q.cashShotNeedsConfirmation(confirmedSegment, 'startCash'), false);
  assert.deepEqual(Q.segmentProblems(confirmedSegment, 'cash-items'), []);
  const saved = Q.saveEntry(confirmed.state, 'entry-cash', { income: 100, rentalMode: 'cash-items', actualRentalFee: null, otherExpenses: 0, segments: confirmed.entry.segments }, { confirm: true, now: '2026-11-17T12:01:00.000Z' });
  assert.equal(saved.entry.status, 'confirmed');
  assert.equal(saved.entry.segments[0].startCashBalance, 8000000);
  assert.ok(Math.abs(saved.entry.net - (100 - 10000000 / ratio)) < 1e-12);

  const restored = Q.normalizeEntry(JSON.parse(JSON.stringify(saved.entry)));
  assert.equal(restored.segments[0].startCashVerified, true);
  assert.equal(Q.cashShotNeedsConfirmation(restored.segments[0], 'startCash'), false);

  const replaced = Q.attachShot(confirmed.state, { entryId: 'entry-cash', segmentId: 'cash-seg', kind: 'startCash', capture: { dataUrl: png, ocr: cashOcr(8000000, '8,000K', 'K', 'unknown') } }, { now: '2026-11-17T12:02:00.000Z', replace: true });
  assert.equal(replaced.segment.startCashVerified, false);
  assert.equal(Q.cashShotNeedsConfirmation(replaced.segment, 'startCash'), true);

  const changed = { ...confirmedSegment, startCashBalance: 7000000 };
  assert.equal(Q.cashShotNeedsConfirmation(changed, 'startCash'), true);
});

test('手动录入同一数值也算确认；导入来源即使图标为银色仍需确认', () => {
  const manual = cashSegment({
    startCashSource: 'legacy',
    startCashManual: 8000000,
    startCashBalance: 8000000,
    startCashOcr: { ok: true, value: 8000000, valueText: '8,000K', unit: 'K', icon: 'unknown', rawText: '哈夫币 8,000K', reason: '银色硬币图标颜色未确认，请核对原图' }
  });
  assert.equal(Q.shotOf(manual, 'startCash').manualValue, 8000000);
  assert.equal(Q.cashShotNeedsConfirmation(manual, 'startCash'), false);
  assert.deepEqual(Q.segmentProblems(manual, 'cash-items'), []);
  const saved = Q.saveEntry(stateWith([manual]), 'entry-cash', { income: 100, rentalMode: 'cash-items', actualRentalFee: null, otherExpenses: 0, segments: [manual] }, { confirm: true });
  assert.equal(saved.entry.status, 'confirmed');
  assert.equal(saved.entry.segments[0].startCashBalance, 8000000);
  assert.ok(Math.abs(saved.entry.net - (100 - 10000000 / ratio)) < 1e-12);

  const importedSilver = cashSegment({ startCashSource: 'import' });
  assert.equal(Q.shotOf(importedSilver, 'startCash').ocr.icon, 'silver');
  assert.equal(Q.cashShotNeedsConfirmation(importedSilver, 'startCash'), true);
  const cleanHotkey = cashSegment();
  assert.equal(Q.cashShotNeedsConfirmation(cleanHotkey, 'startCash'), false);
});

test('四图模式确认需要四张图；实际租号费可以覆盖不完整四图，明确填 0 也有效', () => {
  const incomplete = cashSegment({ endCashShot: '', endCashBalance: null });
  const state = stateWith([incomplete]);
  assert.throws(() => Q.saveEntry(state, 'entry-cash', { income: 100, rentalMode: 'cash-items', actualRentalFee: null, otherExpenses: 0, segments: [incomplete] }, { confirm: true }), /还差结束哈夫币余额截图/);
  const saved = Q.saveEntry(state, 'entry-cash', { income: 100, rentalMode: 'cash-items', actualRentalFee: 80, otherExpenses: 0, segments: [incomplete] }, { confirm: true, now: '2026-11-17T12:00:00.000Z' });
  assert.equal(saved.entry.net, 20);
  assert.equal(saved.entry.actualRentalFee, 80);
  const zero = Q.saveEntry(state, 'entry-cash', { income: 100, rentalMode: 'cash-items', actualRentalFee: 0, otherExpenses: 10, segments: [incomplete] }, { confirm: true, now: '2026-11-17T12:00:00.000Z' });
  assert.equal(zero.entry.actualRentalFee, 0);
  assert.equal(zero.entry.net, 90);
});

test('历史总资产快速记账保持原计算，不因新增四图字段改写金额', () => {
  const legacySegment = {
    id: 'legacy', accountLabel: '旧号', startedAt: '2026-11-15T10:00:00.000Z', endedAt: '2026-11-15T11:00:00.000Z',
    startShot: png, endShot: png, startTotal: 100000000, endTotal: 90000000, ratioCoinPerYuan: ratio, estimatedFee: 10000000 / ratio
  };
  const state = {
    settings: { quick: { defaultCoinPerYuan: ratio, defaultBillingMode: 'asset' } },
    quickEntries: [{
      id: 'legacy-entry', status: 'confirmed', createdAt: '2026-11-15T10:00:00.000Z', confirmedAt: '2026-11-15T12:00:00.000Z', updatedAt: '2026-11-15T12:00:00.000Z',
      accountingDate: '2026-11-15', income: 100, rentalMode: 'asset', actualRentalFee: null, otherExpenses: 0, net: 100 - 10000000 / ratio, segments: [legacySegment]
    }]
  };
  assert.equal(Q.migrate(state), true);
  assert.equal(state.quickEntries[0].net, 100 - 10000000 / ratio);
  assert.equal(state.quickEntries[0].segments[0].startCashBalance, null);
  assert.equal(state.quickEntries[0].segments[0].startTotal, 100000000);
  assert.equal(Q.entryRentalFee(state.quickEntries[0]), 10000000 / ratio);
  assert.equal(Q.migrate(state), false);
});

test('待核对计数能识别四图模式缺少哈夫币截图', () => {
  const entry = { ...stateWith([cashSegment({ endCashShot: '', endCashBalance: null })]).quickEntries[0] };
  const state = { quickEntries: [entry] };
  const summary = Q.summary(state, '2026-11-17');
  assert.equal(summary.pendingEntryCount, 1);
  assert.equal(summary.pendingSegmentCount, 1);
  entry.segments[0] = cashSegment();
  assert.equal(Q.summary(state, '2026-11-17').pendingSegmentCount, 0);
});

test('手动填错造成的负物品净损耗不会截断为零或自动结算', () => {
  const segment = cashSegment({ startTotal: 20000000, endTotal: 15000000, startCashBalance: 8000000, endCashBalance: 1000000 });
  const state = stateWith([segment]);
  const breakdown = Q.cashBreakdown(segment);
  assert.equal(breakdown.itemDelta, -2000000);
  assert.equal(breakdown.complete, false);
  assert.throws(() => Q.saveEntry(state, 'entry-cash', { income: 100, rentalMode: 'cash-items', actualRentalFee: null, otherExpenses: 0, segments: [segment] }, { confirm: true }), /其他资产比开始时多/);
});


test('two zero candidates are not auto-selected and remain manual confirmation', () => {
  const result = Q.parseHaufcoinBalance(ocr([
    line('0 0', 2010, 60, [['0', 2010, 19], ['0', 2039, 19]]),
    line('0 0 +', 2150, 60, [['0', 2150, 19], ['0', 2178, 19], ['+', 2200, 16]])
  ]));
  assert.equal(result.ok, false);
  assert.equal(result.value, undefined);
  assert.match(result.reason, /两个/);
  assert.match(result.reason, /认成了数字/);
  assert.match(result.reason, /真的是 0/);
});


test('asset increase can be confirmed with an explicit actual fee of 0', () => {
  const segment = cashSegment({ startTotal: 10000000, endTotal: 11000000 });
  const state = stateWith([segment]);
  const result = Q.saveEntry(state, 'entry-cash', {
    income: 100, rentalMode: 'cash-items', actualRentalFee: 0, otherExpenses: 0, segments: [segment]
  }, { confirm: true });
  assert.equal(result.entry.status, 'confirmed');
  assert.equal(Q.entryRentalFee(result.entry), 0);
  assert.equal(result.entry.net, 100);
  assert.equal(Q.cashBreakdown(result.entry.segments[0]).canEstimate, false);
});
