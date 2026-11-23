(function attachDomain(root) {
  const COIN_PATTERN = /^(-?\d+(?:\.\d+)?)([MK万亿]?)$/;
  const COIN_FACTORS = { M: 1e6, K: 1e3, '万': 1e4, '亿': 1e8 };
  const filled = value => String(value ?? '').trim() !== '';
  const nonNegative = value => filled(value) && Number.isFinite(Number(value)) && Number(value) >= 0;
  const positive = value => filled(value) && Number.isFinite(Number(value)) && Number(value) > 0;

  function coinsValue(value) {
    const raw = String(value ?? '').trim().toUpperCase().replace(/[,_，\s]/g, '');
    const match = raw.match(COIN_PATTERN);
    if (!match) return null;
    const factor = COIN_FACTORS[match[2]] || 1;
    const number = Number(match[1]) * factor;
    return Number.isFinite(number) ? Math.max(0, number) : null;
  }
  function parseCoins(value) {
    const number = coinsValue(value);
    return number == null ? 0 : number;
  }
  function parseOcrCoins(text) {
    const normalized = String(text ?? '').toUpperCase().replace(/[，,]/g, '').replace(/[ＯОO]/g, '0').replace(/[ＭМ]/g, 'M').replace(/[ＫК]/g, 'K');
    const matches = [...normalized.matchAll(/(\d+(?:\.\d+)?)\s*(M|K|万|亿)?/g)].map(match => ({ value: `${match[1]}${match[2] || ''}`, suffix: match[2] || '', number: Number(match[1]) }));
    const withUnit = matches.find(match => match.suffix && match.number > 0);
    if (withUnit) return withUnit.value;
    if (/[+＋]/.test(normalized)) return '';
    const plain = matches.filter(match => !match.suffix && match.number >= 10).sort((a, b) => b.number - a.number)[0];
    return plain?.value || '';
  }
  function orderBasis(order) {
    if (!order) return 'legacy';
    if (!Object.hasOwn(order, 'billingBasis')) return 'legacy';
    if (order.billingBasis === 'legacy') return 'legacy';
    return ['asset', 'cash-items'].includes(order.billingBasis) ? order.billingBasis : '';
  }
  function actualRentalFee(order) {
    if (!filled(order?.actualRentalFee)) return null;
    const number = Number(order.actualRentalFee);
    return Number.isFinite(number) && number >= 0 ? number : null;
  }
  function itemPriceCny(price, unit, coinPerYuan) {
    if (!nonNegative(price)) return null;
    const value = Number(price);
    if (unit === 'game') return positive(coinPerYuan) ? value / Number(coinPerYuan) : null;
    if (unit === 'cny' || unit === '') return value;
    return null;
  }
  function itemCashTreatment(segment, prefix) {
    const key = `${prefix}CashTreatment`;
    if (Object.hasOwn(segment || {}, key)) {
      return ['separate', 'included', 'manual'].includes(segment[key]) ? segment[key] : '';
    }
    return ['separate', 'included'].includes(segment?.itemCashTreatment) ? segment.itemCashTreatment : '';
  }
  function itemCost(segment, prefix, coinPerYuan) {
    const unused = segment[prefix + 'Unused'] === true;
    const start = segment[prefix + 'Start'];
    const end = segment[prefix + 'End'];
    const price = segment[prefix + 'Price'];
    const unit = String(segment[prefix + 'PriceUnit'] || '');
    const validCounts = nonNegative(start) && Number.isInteger(Number(start)) && nonNegative(end) && Number.isInteger(Number(end));
    const quantity = validCounts ? Math.max(0, Number(start) - Number(end)) : 0;
    const zeroQuantity = validCounts && quantity === 0;
    const converted = itemPriceCny(price, unit, coinPerYuan);
    const complete = !unused && (zeroQuantity || (validCounts && converted != null));
    return {
      used: !unused && !zeroQuantity,
      countsValid: validCounts,
      complete: unused || complete,
      quantity,
      price: nonNegative(price) ? Number(price) : null,
      unit,
      priceCny: converted,
      value: complete ? quantity * converted : 0
    };
  }
  function legacySegmentCost(segment) {
    const hasBalances = filled(segment.startBalance) && filled(segment.endBalance);
    const usedCoins = hasBalances ? Math.max(0, parseCoins(segment.startBalance) - parseCoins(segment.endBalance)) : 0;
    const coinPerYuan = Math.max(0, Number(segment.coinPerYuan) || 0);
    const coinCost = hasBalances && coinPerYuan ? usedCoins / coinPerYuan : 0;
    const hasSuits = segment.suitUnused !== true && filled(segment.suitStart) && filled(segment.suitEnd);
    const hasAmmo = segment.ammoUnused !== true && filled(segment.ammoStart) && filled(segment.ammoEnd);
    const suits = hasSuits ? Math.max(0, Number(segment.suitStart) - Number(segment.suitEnd)) : 0;
    const ammo = hasAmmo ? Math.max(0, Number(segment.ammoStart) - Number(segment.ammoEnd)) : 0;
    const suitCost = hasSuits ? suits * Math.max(0, Number(segment.suitPrice) || 0) : 0;
    const ammoCost = hasAmmo ? ammo * Math.max(0, Number(segment.ammoPrice) || 0) : 0;
    return {
      mode: 'legacy', complete: true,
      usedCoins, coinCost, cashCost: coinCost, suits, suitCost,
      ammo, ammoCost, itemValue: suitCost + ammoCost, itemCost: suitCost + ammoCost,
      itemsIncluded: false, itemCashTreatment: '',
      total: coinCost + suitCost + ammoCost
    };
  }
  function assetSegmentCost(segment) {
    const start = coinsValue(segment.startTotal);
    const end = coinsValue(segment.endTotal);
    const hasTotals = start != null && end != null;
    const usedCoins = hasTotals ? Math.max(0, start - end) : 0;
    const ratio = positive(segment.coinPerYuan) ? Number(segment.coinPerYuan) : 0;
    const complete = hasTotals && ratio > 0;
    const total = complete ? usedCoins / ratio : 0;
    return {
      mode: 'asset', complete,
      startTotalCoins: start, endTotalCoins: end,
      assetIncrease: hasTotals && end > start,
      usedCoins, coinCost: total, cashCost: total,
      suits: 0, suitCost: 0, ammo: 0, ammoCost: 0,
      itemValue: 0, itemCost: 0, itemsIncluded: false, itemCashTreatment: '',
      total
    };
  }
  function cashItemsSegmentCost(segment) {
    const start = coinsValue(segment.startBalance);
    const end = coinsValue(segment.endBalance);
    const hasBalances = start != null && end != null;
    const usedCoins = hasBalances ? Math.max(0, start - end) : 0;
    const ratio = positive(segment.coinPerYuan) ? Number(segment.coinPerYuan) : 0;
    const cashComplete = hasBalances && ratio > 0;
    const coinCost = cashComplete ? usedCoins / ratio : 0;
    const suit = itemCost(segment, 'suit', ratio);
    const ammo = itemCost(segment, 'ammo', ratio);
    const suitTreatment = itemCashTreatment(segment, 'suit');
    const ammoTreatment = itemCashTreatment(segment, 'ammo');
    const itemsUsed = suit.used || ammo.used;
    const suitIncluded = suitTreatment === 'included';
    const ammoIncluded = ammoTreatment === 'included';
    const manualReview = suitTreatment === 'manual' || ammoTreatment === 'manual';
    const countsReady = (!suit.used || suit.countsValid) && (!ammo.used || ammo.countsValid);
    const treatmentsReady = (!suit.used || ['separate', 'included', 'manual'].includes(suitTreatment)) &&
      (!ammo.used || ['separate', 'included', 'manual'].includes(ammoTreatment));
    const suitReady = !suit.used || suitIncluded || suitTreatment === 'manual' || suit.complete;
    const ammoReady = !ammo.used || ammoIncluded || ammoTreatment === 'manual' || ammo.complete;
    const itemsComplete = !itemsUsed || (countsReady && treatmentsReady && !manualReview && suitReady && ammoReady);
    const suitCost = suitIncluded || suitTreatment === 'manual' ? 0 : suit.value;
    const ammoCost = ammoIncluded || ammoTreatment === 'manual' ? 0 : ammo.value;
    const itemValue = suit.value + ammo.value;
    return {
      mode: 'cash-items', complete: cashComplete && itemsComplete,
      usedCoins, coinCost, cashCost: coinCost,
      suits: suit.quantity, suitValue: suit.value, suitCost, suitComplete: suit.complete, suitCountsValid: suit.countsValid, suitTreatment, suitIncluded,
      ammo: ammo.quantity, ammoValue: ammo.value, ammoCost, ammoComplete: ammo.complete, ammoCountsValid: ammo.countsValid, ammoTreatment, ammoIncluded,
      itemValue, itemCost: suitCost + ammoCost,
      itemsIncluded: itemsUsed && (!suit.used || suitIncluded) && (!ammo.used || ammoIncluded),
      manualReview, itemCashTreatment: segment.itemCashTreatment || '',
      includedButNoCash: (suitIncluded || ammoIncluded) && itemsUsed && usedCoins === 0,
      total: coinCost + suitCost + ammoCost
    };
  }
  function segmentCost(segment, order) {
    const value = segment || {};
    const basis = orderBasis(order);
    if (basis === 'asset') return assetSegmentCost(value);
    if (basis === 'cash-items') return cashItemsSegmentCost(value);
    if (basis === '') {
      return {
        mode: 'unset', complete: false, usedCoins: 0, coinCost: 0, cashCost: 0,
        suits: 0, suitCost: 0, ammo: 0, ammoCost: 0, itemValue: 0, itemCost: 0,
        itemsIncluded: false, itemCashTreatment: '', total: 0
      };
    }
    return legacySegmentCost(value);
  }
  function orderRentalCost(order) {
    if (!order || order.billingMode === 'none') return { cost: 0, estimate: 0, overridden: false };
    const estimate = (order.segments || []).reduce((total, segment) => total + segmentCost(segment, order).total, 0);
    const actual = actualRentalFee(order);
    return { cost: actual == null ? estimate : actual, estimate, overridden: actual != null };
  }
  function netIncome(order) {
    return (Number(order.income) || 0)
      - (Number(order.expenses) || 0)
      - orderRentalCost(order).cost;
  }
  function ratioFromWan(value) { const raw=String(value??'').trim(), n=Number(raw); if(!raw||!Number.isFinite(n)||n<=0||!Number.isFinite(n*10000))throw Error('请输入有效比例，例如 45 表示 1 元兑换 45 万哈夫币'); return Math.round(n*10000*1000000)/1000000; }
  function ratioToWan(value) { return Number(value)>0?Number((Number(value)/10000).toFixed(8)):''; }
  function ratioStandardText(value) {
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0) return '填写后显示：1 元兑换多少哈夫币';
    return `1 元 = ${number.toLocaleString('zh-CN')} 哈夫币（${Number((number / 10000).toFixed(8))} 万）`;
  }
  function coinsStandardText(value) {
    const number = coinsValue(value);
    return number == null ? '无法识别为哈夫币余额' : `= ${number.toLocaleString('zh-CN')} 币`;
  }
  const api = {
    parseCoins, coinsValue, parseOcrCoins, segmentCost, orderRentalCost,
    actualRentalFee, itemPriceCny, itemCashTreatment, orderBasis, netIncome,
    ratioFromWan, ratioToWan, ratioStandardText, coinsStandardText,
    filled, nonNegative, positive
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.qingchangDomain = api;
})(typeof window !== 'undefined' ? window : null);
