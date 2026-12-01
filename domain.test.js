const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCoins, parseOcrCoins, parseAmount, formatAmount, amountPreview, amountHelpText, coinsValue, legacyCoinsValue, coinsStandardText, segmentCost, netIncome, normalizeSplitCount, commissionBreakdown } = require('./domain');

test('parseAmount accepts plain and grouped amounts with shared units', () => {
  const cases = {
    '0': 0,
    '1,200,000': 1_200_000,
    '１２００００': 120_000,
    ' 1_200 ': 1_200,
    '850k': 850_000,
    '1.1M': 1_100_000,
    '116.5M': 116_500_000,
    '1.25亿': 125_000_000,
    '1.2万': 12_000,
    '0K': 0,
    '1亿2000万': 120_000_000,
    '1亿2000万500': 120_000_500,
    '1M200K': 1_200_000,
    '3M500': 3_000_500,
    '1万2000': 12_000
  };
  for (const [input, expected] of Object.entries(cases)) {
    const result = parseAmount(input);
    assert.equal(result.ok, true, input);
    assert.equal(result.value, expected, input);
    assert.equal(result.error, '', input);
  }
});

test('parseAmount distinguishes empty input from zero', () => {
  const empty = parseAmount('   ');
  assert.deepEqual({ ok: empty.ok, value: empty.value, normalized: empty.normalized }, { ok: true, value: null, normalized: '' });
  assert.equal(parseAmount('0').value, 0);
  assert.equal(parseAmount('0K').value, 0);
});

test('parseAmount rejects ambiguous or malformed composite amounts', () => {
  for (const input of ['1万2亿', '1M1M', '1.2万3000', '1万20000', '1.2345K', 'abc', 'M', '-1万', '1M2000K']) {
    const result = parseAmount(input);
    assert.equal(result.ok, false, input);
    assert.equal(result.value, null, input);
    assert.match(result.error, /可以写 116M、850K、120万 或 1亿2000万/, input);
  }
});

test('parseAmount explains likely shorthand for a bare tail number', () => {
  const cases = {
    '1万2': ['1.2万（12,000）', 10_002],
    '3M500': ['350万（3,500,000）', 3_000_500],
    '1亿2000万500': ['1.20005亿（120,005,000）', 120_000_500],
    '1亿1万1千1': ['1.000111亿（100,011,100）', 100_011_001]
  };
  for (const [input, [suggested, value]] of Object.entries(cases)) {
    const result = parseAmount(input);
    assert.equal(result.ok, true, input);
    assert.equal(result.value, value, input);
    assert.equal(result.hint, `是不是想写 ${suggested}？`, input);
  }
});

test('parseAmount results use the shared display formatter', () => {
  assert.equal(formatAmount(120_000_000), '1.2亿');
  assert.equal(formatAmount(850_000), '85万');
  assert.equal(formatAmount(20_000_000), '2000万');
  assert.equal(formatAmount(3_500_000), '350万');
  assert.equal(formatAmount(120_005_000), '1.20005亿');
  assert.equal(formatAmount(100_011_100), '1.000111亿');
  assert.equal(amountPreview(120_000_000), '= 120,000,000 币（1.2亿）');
  assert.equal(amountPreview(null), '');
  assert.equal(amountPreview(undefined), '');
  assert.equal(amountPreview(''), '');
  assert.equal(amountPreview('   '), '');
  assert.equal(amountPreview(0), '= 0 币（0）');
});

test('new amount inputs stay strict while legacy saved values remain readable', () => {
  assert.equal(coinsValue('120w'), 1_200_000);
  assert.equal(coinsValue('1亿2000万'), 120_000_000);
  assert.equal(coinsValue('1M200K'), 1_200_000);
  assert.equal(coinsValue('1.5M'), 1_500_000);
  assert.equal(coinsValue('1.5'), null);
  assert.equal(coinsValue('1.2345K'), null);
  assert.equal(coinsValue('-1万'), null);
  assert.equal(coinsValue('abc'), null);
  assert.equal(legacyCoinsValue('1.5'), 1.5);
  assert.equal(legacyCoinsValue('1.2345K'), 1_234.5);
  assert.equal(parseCoins('1.5'), 1.5);
  assert.equal(coinsStandardText('120w'), '= 1,200,000 币');
  assert.equal(coinsStandardText('1.5'), '无法识别为哈夫币余额');
  assert.equal(coinsStandardText('1.5', { allowLegacy: true }), '= 1.5 币');
  assert.match(amountHelpText('1万2'), /是不是想写 1\.2万（12,000）/);
  assert.doesNotMatch(amountHelpText('12000'), /是不是想写/);
});

test('parses game balance suffixes without rounding away M', () => {
  assert.equal(parseCoins('116M'), 116_000_000);
  assert.equal(parseCoins('420K'), 420_000);
  assert.equal(parseCoins('1.5亿'), 150_000_000);
});

test('extracts Haufcoin values from OCR text surrounded by coin icons', () => {
  assert.equal(parseOcrCoins('0 116M 0'), '116M');
  assert.equal(parseOcrCoins('余额 1.25 М'), '1.25M');
  assert.equal(parseOcrCoins('116,000,000'), '116000000');
  assert.equal(parseOcrCoins('0 16 +'), '');
});

test('calculates consumed Haufcoins using the ratio entered by the user', () => {
  const result = segmentCost({ startBalance: '116M', endBalance: '108M', coinPerYuan: 420_000 });
  assert.equal(result.usedCoins, 8_000_000);
  assert.equal(result.coinCost, 8_000_000 / 420_000);
});

test('balance gains and increased item counts create no negative consumption', () => {
  const result = segmentCost({ startBalance: '100M', endBalance: '102M', coinPerYuan: 420_000, suitStart: 1, suitEnd: 3, suitPrice: 5, ammoStart: 100, ammoEnd: 120, ammoPrice: 0.8 });
  assert.equal(result.total, 0);
});

test('does not charge incomplete balances or item counts before the user enters both values', () => {
  const result = segmentCost({ startBalance: '116M', coinPerYuan: 420_000, suitStart: 6, suitPrice: 5, ammoStart: 50, ammoPrice: 0.8 });
  assert.equal(result.total, 0);
});

test('charges each category independently and subtracts costs from order income', () => {
  const result = netIncome({ income: 100, expenses: 3, segments: [{ startBalance: '1M', endBalance: '580K', coinPerYuan: 420_000, suitStart: 2, suitEnd: 1, suitPrice: 5, ammoStart: 10, ammoEnd: 5, ammoPrice: 0.8 }] });
  assert.equal(result, 100 - 3 - 1 - 5 - 4);
});

 test('wan-unit ratio entry preserves legacy rates and computes user supplied pricing',()=>{const D=require('./domain');assert.equal(D.ratioFromWan('45'),450000);assert.equal(D.ratioFromWan('45.5'),455000);assert.equal(D.ratioToWan(450000),45);assert.equal(D.ratioToWan(''), '');assert.throws(()=>D.ratioFromWan(''));assert.throws(()=>D.ratioFromWan('abc'));assert.throws(()=>D.ratioFromWan(0));assert.equal(D.segmentCost({startBalance:'116M',endBalance:'107M',coinPerYuan:D.ratioFromWan(45)}).coinCost,20);});

test('split income keeps the whole commission before calculating each person take-home', () => {
  assert.equal(normalizeSplitCount(1), 1);
  assert.equal(normalizeSplitCount(2), 2);
  assert.equal(normalizeSplitCount('2'), 2);
  assert.equal(normalizeSplitCount(null), 1);
  assert.equal(normalizeSplitCount(0), 1);
  assert.equal(normalizeSplitCount(3), 1);

  assert.deepEqual(commissionBreakdown(100, 10, 20, 0, 2), {
    commissionRate: 10,
    commissionAmount: 10,
    afterCommission: 90,
    takeHome: 45,
    splitCount: 2,
    rentalCost: 20,
    otherExpenses: 0,
    net: 25
  });
  assert.equal(commissionBreakdown(300, 10, 0, 0, 1).takeHome, 270);
});

test('legacy income without split data keeps its original decimal precision', () => {
  const result = commissionBreakdown(100.123, 0, 0.003, 0, undefined);
  assert.equal(result.afterCommission, 100.123);
  assert.equal(result.takeHome, 100.123);
  assert.equal(result.net, 100.12);
  assert.equal(netIncome({ income: '100.123', expenses: 0, billingMode: 'none' }), 100.123);
});
