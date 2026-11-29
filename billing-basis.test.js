const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('./domain');
const F = require('./order-flow');
const S = require('./settlement-validation');
const P = require('./workflow-progress');
const W = require('./workflow-model');

const ratio = 450000;
const sample = {
  suitStart: 1,
  suitEnd: 0,
  suitPrice: 1560930,
  suitPriceUnit: 'game',
  suitUnused: false,
  ammoStart: 10,
  ammoEnd: 0,
  ammoPrice: 79272,
  ammoPriceUnit: 'game',
  ammoUnused: false,
  itemCashTreatment: 'separate'
};

test('总资产差额模式只按总资产差额估算，不再叠加物品费用', () => {
  const order = {
    billingMode: 'rental', billingBasis: 'asset', income: '', expenses: 0,
    segments: [{ startTotal: '100M', endTotal: '93146350', coinPerYuan: ratio, ...sample }]
  };
  const cost = D.segmentCost(order.segments[0], order);
  assert.equal(cost.usedCoins, 6853650);
  assert.ok(Math.abs(cost.coinCost - 6853650 / ratio) < 1e-12);
  assert.ok(Math.abs(cost.total - 15.230333333333333) < 1e-12);
  assert.equal(cost.suitCost, 0);
  assert.equal(cost.ammoCost, 0);
  assert.equal(cost.itemCost, 0);
  assert.equal(D.orderRentalCost(order).cost, cost.total);
});

test('订单两种计费路径统一识别组合金额，并与纯数字写法算出相同费用', () => {
  const cases = [
    ['120w', '100w', '1200000', '1000000'],
    ['1亿2000万', '1亿', '120000000', '100000000'],
    ['1M200K', '1M', '1200000', '1000000']
  ];
  for (const basis of ['asset', 'cash-items']) {
    const startKey = basis === 'asset' ? 'startTotal' : 'startBalance';
    const endKey = basis === 'asset' ? 'endTotal' : 'endBalance';
    for (const [start, end, numericStart, numericEnd] of cases) {
      const segment = (startValue, endValue) => ({
        coinPerYuan: ratio,
        [startKey]: startValue,
        [endKey]: endValue,
        suitUnused: true,
        ammoUnused: true
      });
      const order = { billingMode: 'rental', billingBasis: basis, income: 0, expenses: 0 };
      const parsed = D.segmentCost(segment(start, end), order);
      const numeric = D.segmentCost(segment(numericStart, numericEnd), order);
      assert.equal(parsed.complete, true, `${basis} ${start}→${end}`);
      assert.equal(parsed.usedCoins, numeric.usedCoins, `${basis} ${start}→${end}`);
      assert.equal(parsed.total, numeric.total, `${basis} ${start}→${end}`);
      assert.ok(parsed.total > 0, `${basis} ${start}→${end}`);
    }
  }
});

test('订单旧写法费用保持不变', () => {
  const cases = [
    ['1200000', 1_200_000],
    ['116.5M', 116_500_000],
    ['850K', 850_000],
    ['120万', 1_200_000]
  ];
  for (const basis of ['asset', 'cash-items']) {
    const startKey = basis === 'asset' ? 'startTotal' : 'startBalance';
    const endKey = basis === 'asset' ? 'endTotal' : 'endBalance';
    for (const [input, expectedCoins] of cases) {
      const segment = { coinPerYuan: ratio, [startKey]: input, [endKey]: '0', suitUnused: true, ammoUnused: true };
      const cost = D.segmentCost(segment, { billingMode: 'rental', billingBasis: basis });
      assert.equal(cost.usedCoins, expectedCoins, `${basis} ${input}`);
      assert.equal(cost.total, expectedCoins / ratio, `${basis} ${input}`);
    }
  }
});

test('含小数的旧订单记录继续按原值估算，显式租号费不改写', () => {
  for (const basis of ['asset', 'cash-items']) {
    const startKey = basis === 'asset' ? 'startTotal' : 'startBalance';
    const endKey = basis === 'asset' ? 'endTotal' : 'endBalance';
    const segment = {
      [startKey]: '10.5',
      [endKey]: '9.5',
      coinPerYuan: 1,
      suitUnused: true,
      ammoUnused: true
    };
    const order = { billingMode: 'rental', billingBasis: basis, income: 20, expenses: 0, segments: [segment] };
    const cost = D.segmentCost(segment, order);
    assert.equal(cost.complete, true, basis);
    assert.equal(cost.usedCoins, 1, basis);
    assert.equal(cost.total, 1, basis);
    assert.equal(D.coinsDisplayValue('1.5'), 1.5);
    assert.equal(D.coinsStandardText('1.5', { allowLegacy: true }), '= 1.5 币');
  }

  const segment = { startTotal: '10.5', endTotal: '9.5', coinPerYuan: 1 };
  const order = { billingMode: 'rental', billingBasis: 'asset', actualRentalFee: '7.25', income: 20, expenses: 0, segments: [segment] };
  const before = structuredClone(order);
  assert.equal(D.orderRentalCost(order).cost, 7.25);
  assert.deepEqual(order, before);
});

test('现金余额＋物品模式按明确单位分别计费，游戏币单价除以兑换比例', () => {
  const order = {
    billingMode: 'rental', billingBasis: 'cash-items', income: '', expenses: 0,
    segments: [{ startBalance: '10M', endBalance: '5.5M', coinPerYuan: ratio, ...sample }]
  };
  const cost = D.segmentCost(order.segments[0], order);
  assert.equal(cost.coinCost, 10);
  assert.ok(Math.abs(cost.suitValue - 1560930 / ratio) < 1e-12);
  assert.ok(Math.abs(cost.ammoValue - 792720 / ratio) < 1e-12);
  assert.ok(Math.abs(cost.suitCost - 3.4687333333333334) < 1e-12);
  assert.ok(Math.abs(cost.ammoCost - 1.7616) < 1e-12);
  assert.ok(Math.abs(cost.total - 15.230333333333333) < 1e-12);
  assert.equal(cost.itemsIncluded, false);
});

test('人民币单价直接计算，不需要把游戏币价格当人民币', () => {
  const order = {
    billingMode: 'rental', billingBasis: 'cash-items', income: '', expenses: 0,
    segments: [{
      startBalance: '10M', endBalance: '5.5M', coinPerYuan: ratio,
      suitStart: 1, suitEnd: 0, suitPrice: 3.47, suitPriceUnit: 'cny', suitUnused: false,
      ammoStart: 10, ammoEnd: 0, ammoPrice: 0.176, ammoPriceUnit: 'cny', ammoUnused: false,
      itemCashTreatment: 'separate'
    }]
  };
  const cost = D.segmentCost(order.segments[0], order);
  assert.equal(cost.total, 10 + 3.47 + 1.76);
  assert.equal(cost.complete, true);
});

test('六套和子弹分别判断现金包含关系，支持子弹已含而头甲另计', () => {
  const segment = { startBalance: '10M', endBalance: '5.5M', coinPerYuan: ratio, ...sample, itemCashTreatment: undefined, suitCashTreatment: 'separate', ammoCashTreatment: 'included' };
  const order = { billingMode: 'rental', billingBasis: 'cash-items', income: 100, expenses: 0, segments: [segment] };
  const cost = D.segmentCost(segment, order);
  assert.ok(Math.abs(cost.total - 13.468733333333333) < 1e-12);
  assert.equal(cost.suitCost > 3 && cost.suitCost < 4, true);
  assert.equal(cost.ammoCost, 0);
  assert.equal(cost.ammoIncluded, true);
  assert.deepEqual(S.issues(order), []);
  const reverse = { ...segment, suitCashTreatment: 'included', ammoCashTreatment: 'separate' };
  assert.ok(Math.abs(D.segmentCost(reverse, order).total - 11.7616) < 1e-12);
});

test('同一类物品部分包含或无法拆分时转人工核对，不允许猜测自动结算', () => {
  const segment = { startBalance: '10M', endBalance: '5.5M', coinPerYuan: ratio, ...sample, suitCashTreatment: 'manual', ammoCashTreatment: 'included' };
  const order = { billingMode: 'rental', billingBasis: 'cash-items', income: 100, expenses: 0, segments: [segment] };
  assert.equal(D.segmentCost(segment, order).manualReview, true);
  assert.equal(D.segmentCost(segment, order).complete, false);
  assert.ok(S.issues(order).some(x => x.field === 'suitCashTreatment' && /人工核对/.test(x.message)));
  const withActual = { ...order, actualRentalFee: '12' };
  assert.deepEqual(S.issues(withActual), []);
});

test('旧版 itemCashTreatment 继续作为两项的后备关系，不改变历史金额', () => {
  const segment = { startBalance: '10M', endBalance: '5.5M', coinPerYuan: ratio, ...sample, itemCashTreatment: 'included' };
  const order = { billingMode: 'rental', billingBasis: 'cash-items', income: 100, expenses: 0, segments: [segment] };
  const cost = D.segmentCost(segment, order);
  assert.equal(cost.coinCost, 10);
  assert.equal(cost.suitCost, 0);
  assert.equal(cost.ammoCost, 0);
  assert.equal(cost.total, 10);
});

test('总资产增加时没有实际租号费不能完成结算；明确填写 0 可以', () => {
  const order = { status: '待结算', billingMode: 'rental', billingBasis: 'asset', income: 100, expenses: 0, segments: [{ accountName: 'a', startTotal: '100M', endTotal: '101M', coinPerYuan: ratio }] };
  assert.equal(D.orderRentalCost(order).cost, 0);
  assert.ok(S.issues(order).some(x => x.field === 'actualRentalFee'));
  assert.throws(() => F.advance(order, 'now'), /总资产增加/);
  const explicitZero = { ...order, actualRentalFee: '0' };
  assert.deepEqual(S.issues(explicitZero), []);
  assert.equal(F.advance(explicitZero, 'now').status, '已完成');
});

test('物品已包含在现金扣款中时不重复计费，但仍保留物品参考值', () => {
  const order = {
    billingMode: 'rental', billingBasis: 'cash-items', income: '', expenses: 0,
    segments: [{ startBalance: '10M', endBalance: '5.5M', coinPerYuan: ratio, ...sample, itemCashTreatment: 'included' }]
  };
  const cost = D.segmentCost(order.segments[0], order);
  assert.equal(cost.coinCost, 10);
  assert.equal(cost.suitCost, 0);
  assert.equal(cost.ammoCost, 0);
  assert.equal(cost.itemCost, 0);
  assert.equal(cost.total, 10);
  assert.ok(cost.itemValue > 5);
  assert.equal(cost.itemsIncluded, true);
});

test('物品已包含在现金扣款时，不要求再填物品单价和单位', () => {
  const segment = { startBalance: '10M', endBalance: '5.5M', coinPerYuan: ratio, suitStart: 1, suitEnd: 0, suitUnused: false, itemCashTreatment: 'included', ammoUnused: true };
  const order = { billingMode: 'rental', billingBasis: 'cash-items', income: 100, expenses: 0, segments: [segment] };
  const cost = D.segmentCost(segment, order);
  assert.equal(cost.complete, true);
  assert.equal(cost.total, 10);
  assert.equal(cost.itemsIncluded, true);
  assert.deepEqual(S.issues(order), []);
});

test('缺失比例、缺失物品单位或未确认现金重复关系时不会按零费用完成', () => {
  const missingRatio = { startBalance: '10M', endBalance: '5M', coinPerYuan: '' };
  const missingUnit = { startBalance: '10M', endBalance: '5M', coinPerYuan: ratio, suitStart: 1, suitEnd: 0, suitPrice: 100, suitUnused: false, itemCashTreatment: 'separate' };
  const missingTreatment = { startBalance: '10M', endBalance: '5M', coinPerYuan: ratio, suitStart: 1, suitEnd: 0, suitPrice: 100, suitPriceUnit: 'game', suitUnused: false };
  for (const segment of [missingRatio, missingUnit, missingTreatment]) {
    const order = { billingMode: 'rental', billingBasis: 'cash-items', income: 0, expenses: 0, segments: [segment] };
    assert.equal(D.segmentCost(segment, order).complete, false);
    assert.ok(S.issues(order).length > 0);
  }
});

test('实际租号费覆盖估算，估算值仍保留用于核对', () => {
  const order = {
    billingMode: 'rental', billingBasis: 'cash-items', actualRentalFee: '12.5', income: 100, expenses: 0,
    segments: [{ startBalance: '10M', endBalance: '5M', coinPerYuan: ratio, ...sample }]
  };
  const cost = D.orderRentalCost(order);
  assert.equal(cost.overridden, true);
  assert.equal(cost.cost, 12.5);
  assert.ok(cost.estimate > 10);
  assert.equal(D.netIncome(order), 87.5);
  assert.deepEqual(S.issues(order), []);
});

test('比例单位对照：45 万/元和把 450000 填进万字段会产生不同结果', () => {
  const normal = { startBalance: '162M', endBalance: '60M', coinPerYuan: D.ratioFromWan('45') };
  assert.ok(Math.abs(D.segmentCost(normal).coinCost - 102000000 / 450000) < 1e-12);
  const normalSixMillion = { ...normal, endBalance: '6M' };
  assert.ok(Math.abs(D.segmentCost(normalSixMillion).coinCost - 156000000 / 450000) < 1e-12);
  const mistaken = { ...normal, coinPerYuan: D.ratioFromWan('450000') };
  assert.equal(mistaken.coinPerYuan, 4_500_000_000);
  assert.ok(Math.abs(D.segmentCost(mistaken).coinCost - 102000000 / 4_500_000_000) < 1e-12);
  assert.match(D.ratioStandardText(mistaken.coinPerYuan), /4,500,000,000/);
  assert.equal(D.coinsStandardText('0.1'), '无法识别为哈夫币余额');
  assert.equal(D.coinsStandardText('0.1', { allowLegacy: true }), '= 0.1 币');
});

test('旧版订单没有 billingBasis 时保持原计算和校验行为', () => {
  const order = {
    billingMode: 'rental', income: 100, expenses: 0,
    segments: [{ startBalance: '1M', endBalance: '580K', coinPerYuan: 420000, suitStart: 2, suitEnd: 1, suitPrice: 5, ammoStart: 10, ammoEnd: 5, ammoPrice: 0.8 }]
  };
  const cost = D.segmentCost(order.segments[0], order);
  assert.equal(cost.mode, 'legacy');
  assert.equal(cost.coinCost, 1);
  assert.equal(cost.suitCost, 5);
  assert.equal(cost.ammoCost, 4);
  assert.equal(D.orderRentalCost(order).cost, 10);
  assert.deepEqual(S.issues(order), []);
});

test('新订单开始前必须选择计费依据，总资产模式校验总资产，现金模式校验余额', () => {
  assert.match(P.startIssue({ billingMode: 'rental', billingBasis: '', segments: [{ accountName: 'a' }] }), /计费依据/);
  const asset = { billingMode: 'rental', billingBasis: 'asset', segments: [{ accountName: 'a', startTotal: '100M', coinPerYuan: ratio }] };
  assert.equal(P.startIssue(asset), '');
  assert.match(P.startIssue({ ...asset, segments: [{ accountName: 'a', startBalance: '100M', coinPerYuan: ratio }] }), /开始总资产/);
  const cash = { billingMode: 'rental', billingBasis: 'cash-items', segments: [{ accountName: 'a', startBalance: '100M', coinPerYuan: ratio }] };
  assert.equal(P.startIssue(cash), '');
});

test('仅现金、仅物品和混合消耗分别得到正确结果', () => {
  const cashOnly = { billingMode: 'rental', billingBasis: 'cash-items', income: 0, expenses: 0, segments: [{ startBalance: '10M', endBalance: '5.5M', coinPerYuan: ratio, suitUnused: true, ammoUnused: true }] };
  assert.equal(D.orderRentalCost(cashOnly).cost, 10);
  const itemsOnly = { billingMode: 'rental', billingBasis: 'cash-items', income: 0, expenses: 0, segments: [{ startBalance: '5M', endBalance: '5M', coinPerYuan: ratio, ...sample }] };
  assert.ok(Math.abs(D.orderRentalCost(itemsOnly).cost - 5.230333333333333) < 1e-12);
  const mixed = { billingMode: 'rental', billingBasis: 'cash-items', income: 0, expenses: 0, segments: [{ startBalance: '10M', endBalance: '5.5M', coinPerYuan: ratio, ...sample }] };
  assert.ok(Math.abs(D.orderRentalCost(mixed).cost - 15.230333333333333) < 1e-12);
  const none = { billingMode: 'none', billingBasis: 'cash-items', income: 100, expenses: 0, segments: [{ startBalance: '10M', endBalance: '5M', coinPerYuan: ratio }] };
  assert.equal(D.orderRentalCost(none).cost, 0);
  assert.equal(D.netIncome(none), 100);
});

test('换号不同费率按各自账户比例累计，不覆盖历史段', () => {
  const order = {
    billingMode: 'rental', billingBasis: 'cash-items', income: 0, expenses: 0,
    segments: [
      { startBalance: '10M', endBalance: '5.5M', coinPerYuan: 450000, suitUnused: true, ammoUnused: true },
      { startBalance: '10M', endBalance: '9M', coinPerYuan: 500000, suitUnused: true, ammoUnused: true }
    ]
  };
  assert.ok(Math.abs(D.orderRentalCost(order).cost - (10 + 2)) < 1e-12);
});

test('实际租号费为负数时不覆盖估算且校验报错', () => {
  const order = { billingMode: 'rental', billingBasis: 'asset', actualRentalFee: '-1', income: 0, expenses: 0, segments: [{ startTotal: '10M', endTotal: '9M', coinPerYuan: ratio }] };
  assert.equal(D.orderRentalCost(order).overridden, false);
  assert.ok(S.issues(order).some(x => x.field === 'actualRentalFee'));
});

test('更正保留计费依据、单位和实际租号费，不静默重算历史对象', () => {
  const before = {
    id: 'o', status: '已完成', completedAt: '2026-10-20', income: 100, expenses: 0,
    billingMode: 'rental', billingBasis: 'cash-items', actualRentalFee: '12.5',
    segments: [{ accountName: 'a', startBalance: '10M', endBalance: '5M', coinPerYuan: ratio, suitUnused: true, ammoUnused: true }]
  };
  const draft = structuredClone(before);
  draft.income = 110;
  const result = S.correction(before, draft, '补录收入', '2026-10-21');
  assert.equal(result.income, 110);
  assert.equal(result.completedAt, before.completedAt);
  assert.equal(result.billingBasis, 'cash-items');
  assert.equal(result.actualRentalFee, '12.5');
  assert.equal(result.segments[0].suitPriceUnit, undefined);
  assert.equal(before.income, 100);
});

test('换号时按订单计费依据保存当前段和下一段', () => {
  const asset = W.swapAccount(
    { accountName: '旧号', startTotal: '100M', endTotal: '', coinPerYuan: ratio },
    { startTotal: '100M', endTotal: '90M', coinPerYuan: '45', nextName: '新号', nextStartTotal: '80M', nextRatio: '45' },
    'asset'
  );
  assert.equal(asset.previous.startTotal, '100M');
  assert.equal(asset.previous.endTotal, '90M');
  assert.equal(asset.next.startTotal, '80M');
  assert.equal(asset.next.startBalance, '');
  const cash = W.swapAccount(
    { accountName: '旧号', startBalance: '10M', coinPerYuan: ratio },
    { startBalance: '10M', endBalance: '8M', coinPerYuan: '45', nextName: '新号', nextStart: '7M', nextRatio: '45', suitUnused: false, suitStart: 1, suitEnd: 0, suitPrice: 1560930, suitPriceUnit: 'game', itemCashTreatment: 'separate', ammoUnused: true },
    'cash-items'
  );
  assert.equal(cash.previous.suitPriceUnit, 'game');
  assert.equal(cash.previous.suitCashTreatment, 'separate');
  assert.equal(cash.next.startBalance, '7M');
});
