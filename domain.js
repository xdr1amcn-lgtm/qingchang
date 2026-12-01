(function attachDomain(root) {
  const COIN_PATTERN = /^(-?\d+(?:\.\d+)?)([MK万亿]?)$/;
  const AMOUNT_UNIT_FACTORS = Object.freeze({ K: 1e3, W: 1e4, M: 1e6, Y: 1e8 });
  const COIN_FACTORS = Object.freeze({
    M: AMOUNT_UNIT_FACTORS.M,
    K: AMOUNT_UNIT_FACTORS.K,
    '万': AMOUNT_UNIT_FACTORS.W,
    '亿': AMOUNT_UNIT_FACTORS.Y
  });
  const AMOUNT_EXAMPLE = '可以写 116M、850K、120万 或 1亿2000万';
  const filled = value => String(value ?? '').trim() !== '';
  const nonNegative = value => filled(value) && Number.isFinite(Number(value)) && Number(value) >= 0;
  const positive = value => filled(value) && Number.isFinite(Number(value)) && Number(value) > 0;

  function amountFailure(error, normalized = '') {
    const reason = String(error || '').replace(/。$/, '');
    const message = reason.includes(AMOUNT_EXAMPLE) ? reason : `${reason}。${AMOUNT_EXAMPLE}`;
    return { ok: false, value: null, error: message, hint: '', normalized };
  }

  function normalizeAmountText(value) {
    return String(value ?? '')
      .replace(/[０-９]/g, char => String.fromCharCode(char.charCodeAt(0) - 0xFEE0))
      .replace(/[．。]/g, '.')
      .replace(/[，,_\s]/g, '')
      .replace(/百万/g, 'M')
      .replace(/[千万]/g, char => char === '千' ? 'K' : 'W')
      .replace(/[萬]/g, 'W')
      .replace(/[億]/g, 'Y')
      .replace(/亿/g, 'Y')
      .replace(/[kmw]/g, char => char.toUpperCase());
  }

  function parseAmount(value) {
    const normalized = normalizeAmountText(value);
    if (!normalized) return { ok: true, value: null, error: '', hint: '', normalized: '' };
    if (/^-/.test(normalized)) return amountFailure(`金额不能是负数。${AMOUNT_EXAMPLE}`, normalized);
    if (!/^[\d.KWMY]+$/.test(normalized)) return amountFailure(`看不懂这个写法。${AMOUNT_EXAMPLE}`, normalized);

    const tokens = [];
    let offset = 0;
    while (offset < normalized.length) {
      const match = normalized.slice(offset).match(/^(\d+(?:\.\d+)?)([KWMY]?)/);
      if (!match) return amountFailure(`看不懂这个写法。${AMOUNT_EXAMPLE}`, normalized);
      const numberText = match[1];
      const suffix = match[2];
      if (!/^\d+(?:\.\d+)?$/.test(numberText)) return amountFailure(`看不懂这个写法。${AMOUNT_EXAMPLE}`, normalized);
      tokens.push({ numberText, suffix, factor: suffix ? AMOUNT_UNIT_FACTORS[suffix] : 1 });
      offset += match[0].length;
    }
    if (!tokens.length) return amountFailure(`没有填金额。${AMOUNT_EXAMPLE}`, normalized);

    const hasDecimal = tokens.some(token => token.numberText.includes('.'));
    const composite = tokens.length > 1;
    if (composite && hasDecimal) return amountFailure('组合写法不能用小数；请把整个数字换算后再填写', normalized);
    if (composite && tokens.slice(0, -1).some(token => !token.suffix)) return amountFailure('单位要跟在数字后面，最后一项才可以不带单位', normalized);

    let previousFactor = null;
    const seenUnits = new Set();
    let total = 0n;
    for (const token of tokens) {
      const [integerText, fractionText = ''] = token.numberText.split('.');
      if (fractionText && composite) return amountFailure('组合写法不能用小数；请把整个数字换算后再填写', normalized);
      if (token.suffix) {
        if (seenUnits.has(token.suffix)) return amountFailure('组合写法的单位要按从大到小写，而且每个单位只能用一次', normalized);
        if (previousFactor != null && token.factor >= previousFactor) {
          return amountFailure('组合写法的单位要按从大到小写，而且每个单位只能用一次', normalized);
        }
        seenUnits.add(token.suffix);
      }
      if (previousFactor != null) {
        const segmentNumber = Number(token.numberText);
        const segmentLimit = previousFactor / token.factor;
        if (!Number.isFinite(segmentNumber) || segmentNumber >= segmentLimit) {
          return amountFailure('每一段的数字要小于上一级单位；例如 1万2000，不要写 1万20000', normalized);
        }
      }

      const digits = `${integerText}${fractionText}`.replace(/^0+(?=\d)/, '') || '0';
      let part = BigInt(digits) * BigInt(token.factor);
      if (fractionText) {
        const scale = 10n ** BigInt(fractionText.length);
        if (part % scale !== 0n) return amountFailure('换算后不是整数，请检查小数位', normalized);
        part /= scale;
      }
      total += part;
      if (token.suffix) previousFactor = token.factor;
      if (total > BigInt(Number.MAX_SAFE_INTEGER)) return amountFailure('金额太大，无法计算', normalized);
    }

    const numeric = Number(total);
    if (!Number.isSafeInteger(numeric)) return amountFailure('金额太大，无法计算', normalized);
    let hint = '';
    if (composite && tokens.length > 1 && !tokens[tokens.length - 1].suffix) {
      const last = tokens[tokens.length - 1];
      const previous = tokens[tokens.length - 2];
      if (previous.suffix && /^[1-9]\d*$/.test(last.numberText) && last.numberText.length < Math.log10(previous.factor)) {
        const previousValue = BigInt(previous.numberText) * BigInt(previous.factor);
        const higherSegments = total - previousValue - BigInt(last.numberText);
        const suggestedValue = higherSegments + previousValue
          + BigInt(last.numberText) * BigInt(previous.factor) / (10n ** BigInt(last.numberText.length));
        const suggested = Number(suggestedValue);
        if (Number.isSafeInteger(suggested)) hint = `是不是想写 ${formatAmount(suggested)}（${suggested.toLocaleString('zh-CN')}）？`;
      }
    }
    return { ok: true, value: numeric, error: '', hint, normalized };
  }

  function formatAmount(value) {
    if (value == null || value === '') return '';
    const number = Number(value);
    if (!Number.isFinite(number)) return '';
    const absolute = Math.abs(number);
    if (absolute >= 1e8) return `${Number((number / 1e8).toFixed(8))}亿`;
    if (absolute >= 1e4) return `${Number((number / 1e4).toFixed(4))}万`;
    return number.toLocaleString('zh-CN');
  }

  function amountPreview(value) {
    if (value == null || String(value).trim() === '') return '';
    const number = Number(value);
    if (!Number.isFinite(number)) return '';
    return `= ${number.toLocaleString('zh-CN')} 币（${formatAmount(number)}）`;
  }

  function amountHelpText(value) {
    const parsed = parseAmount(value);
    if (!parsed.normalized) return '';
    if (!parsed.ok) return parsed.error;
    const conversion = coinConversionHint(parsed.value);
    if (conversion) {
      return `${formatCoinInput(parsed.value) || parsed.value} 币 · ${conversion}${parsed.hint ? ` ${parsed.hint}` : ''}`;
    }
    return `${amountPreview(parsed.value)}${parsed.hint ? ` ${parsed.hint}` : ''}`;
  }

  function round2(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return 0;
    return Math.round((number + Number.EPSILON) * 100) / 100;
  }

  function normalizeCommissionRate(value) {
    if (value == null || String(value).trim() === '') return 0;
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0 || number > 100) return null;
    return Math.round(number * 10) / 10;
  }

  function normalizeSplitCount(value) {
    return Number(value) === 2 ? 2 : 1;
  }

  function commissionBreakdown(income, commissionRate, rentalCost = 0, otherExpenses = 0, splitCount = 1) {
    const incomeValue =
      income == null || String(income).trim() === ''
        ? NaN
        : Number(income);
    const rate = normalizeCommissionRate(commissionRate) ?? 0;
    const split = normalizeSplitCount(splitCount);
    const rental = Math.max(0, Number(rentalCost) || 0);
    const other = Math.max(0, Number(otherExpenses) || 0);
    const commissionAmount = Number.isFinite(incomeValue)
      ? round2(incomeValue * rate / 100)
      : 0;
    const afterCommission = Number.isFinite(incomeValue)
      ? rate === 0 && split === 1 ? incomeValue : round2(incomeValue - commissionAmount)
      : null;
    const takeHome = Number.isFinite(incomeValue)
      ? split === 2 ? round2(afterCommission / 2) : afterCommission
      : null;
    // Existing ledgers had no commission field. Keep their fractional net
    // amounts byte-for-byte semantically stable instead of introducing a
    // new two-decimal rounding rule retroactively.
    const net = takeHome == null
      ? null
      : rate === 0 && split === 1
        ? takeHome - rental - other
        : round2(takeHome - rental - other);
    return {
      commissionRate: rate,
      commissionAmount,
      afterCommission,
      takeHome,
      splitCount: split,
      rentalCost: round2(rental),
      otherExpenses: round2(other),
      net
    };
  }

  function formatCoinInput(value) {
    const original = String(value ?? '').trim();
    const raw = original.replace(/[,_，\s]/g, '');
    if (!/^-?\d+$/.test(raw)) return String(value ?? '');
    if (raw.replace(/^-/, '').length < 4) return original;
    const number = Number(raw);
    return Number.isSafeInteger(number) ? number.toLocaleString('en-US') : original;
  }

  function coinConversionHint(value) {
    const number = legacyCoinsValue(value);
    if (number == null || number < 10000) return '';
    const absolute = Math.abs(number);
    let chinese;
    if (absolute >= 1e8) chinese = `${Number((number / 1e8).toFixed(2))} 亿`;
    else chinese = `${Number((number / 1e4).toFixed(2))} 万`;
    const compact = absolute >= 1e8
      ? `${Number((number / 1e6).toFixed(1))}M`
      : `${Number((number / 1e4).toFixed(1))}万`;
    return `约 ${chinese} · ${compact}`;
  }

  function coinsValue(value) {
    const parsed = parseAmount(value);
    return parsed.ok ? parsed.value : null;
  }

  function legacyCoinsValue(value) {
    const raw = String(value ?? '').trim().toUpperCase().replace(/[,_，\s]/g, '');
    if (!raw) return null;
    const match = raw.match(COIN_PATTERN);
    if (!match) return null;
    const factor = COIN_FACTORS[match[2]] || 1;
    const number = Number(match[1]) * factor;
    return Number.isFinite(number) ? Math.max(0, number) : null;
  }
  function parseCoins(value) {
    const number = legacyCoinsValue(value);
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
    if (segment?.itemCashRule === 'asset-only') return 'separate';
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
    const start = coinsDisplayValue(segment.startTotal);
    const end = coinsDisplayValue(segment.endTotal);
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
    const start = coinsDisplayValue(segment.startBalance);
    const end = coinsDisplayValue(segment.endBalance);
    const hasBalances = start != null && end != null;
    const usedCoins = hasBalances ? Math.max(0, start - end) : 0;
    const ratio = positive(segment.coinPerYuan) ? Number(segment.coinPerYuan) : 0;
    const cashComplete = hasBalances && ratio > 0;
    const coinCost = cashComplete ? usedCoins / ratio : 0;
    const suitBillingMode = segment.suitBillingMode === 'split' ? 'split' : 'suit';
    const suitPrefixes = suitBillingMode === 'split' ? ['helmet', 'armor'] : ['suit'];
    const suitParts = suitPrefixes.map(prefix => [prefix, itemCost(segment, prefix, ratio)]);
    const ammo = itemCost(segment, 'ammo', ratio);
    const suitTreatments = suitParts.map(([prefix]) => itemCashTreatment(segment, prefix));
    const ammoTreatment = itemCashTreatment(segment, 'ammo');
    const suitUsed = suitParts.some(([, part]) => part.used);
    const itemsUsed = suitUsed || ammo.used;
    const suitIncluded = suitUsed && suitParts.every(
      ([prefix, part]) =>
        !part.used || itemCashTreatment(segment, prefix) === 'included'
    );
    const ammoIncluded = ammoTreatment === 'included';
    const manualReview = suitTreatments.includes('manual') || ammoTreatment === 'manual';
    const countsReady = suitParts.every(([, part]) => !part.used || part.countsValid) && (!ammo.used || ammo.countsValid);
    const treatmentsReady = suitParts.every(([, part], index) => !part.used || ['separate', 'included', 'manual'].includes(suitTreatments[index])) &&
      (!ammo.used || ['separate', 'included', 'manual'].includes(ammoTreatment));
    const suitReady = suitParts.every(([, part], index) => !part.used || suitTreatments[index] === 'included' || suitTreatments[index] === 'manual' || part.complete);
    const ammoReady = !ammo.used || ammoIncluded || ammoTreatment === 'manual' || ammo.complete;
    const itemsComplete = !itemsUsed || (countsReady && treatmentsReady && !manualReview && suitReady && ammoReady);
    const suitValue = suitParts.reduce((sum, [, part]) => sum + part.value, 0);
    const suitCost = suitParts.reduce((sum, [, part], index) => {
      const treatment = suitTreatments[index];
      return sum + (treatment === 'included' || treatment === 'manual' ? 0 : part.value);
    }, 0);
    const ammoCost = ammoIncluded || ammoTreatment === 'manual' ? 0 : ammo.value;
    const itemValue = suitValue + ammo.value;
    const suits = suitPrefixes.reduce((sum, prefix) => sum + itemCost(segment, prefix, ratio).quantity, 0);
    return {
      mode: 'cash-items', complete: cashComplete && itemsComplete,
      usedCoins, coinCost, cashCost: coinCost,
      suits, suitValue, suitCost,
      suitBillingMode,
      suitComplete: suitParts.every(([, part]) => part.complete),
      suitCountsValid: suitParts.every(([, part]) => part.countsValid),
      suitTreatment: suitBillingMode === 'suit' ? suitTreatments[0] : '',
      suitIncluded,
      helmet: suitParts.find(([prefix]) => prefix === 'helmet')?.[1] || null,
      armor: suitParts.find(([prefix]) => prefix === 'armor')?.[1] || null,
      ammo: ammo.quantity, ammoValue: ammo.value, ammoCost, ammoComplete: ammo.complete, ammoCountsValid: ammo.countsValid, ammoTreatment, ammoIncluded,
      itemValue, itemCost: suitCost + ammoCost,
      itemsIncluded: itemsUsed && (!suitUsed || suitIncluded) && (!ammo.used || ammoIncluded),
      manualReview, itemCashTreatment: segment.itemCashTreatment || '',
      includedButNoCash: ((suitUsed && suitIncluded) || ammoIncluded) && itemsUsed && usedCoins === 0,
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
  function orderRentalBooking(state, order, legacy = false, quickBooking = null) {
    const segments = order.segments?.length ? order.segments : [null];
    const parts = segments.map(segment => ({
      leaseId: segment?.rentalLeaseId || '',
      amount: order.billingMode === 'none' || !segment ? 0 : Number(segmentCost(segment, order).total) || 0
    }));
    let actual = order.billingMode === 'none' ? null : actualRentalFee(order);
    if (legacy && order.actualRentalFee != null && actual == null) actual = 0;
    // A quick settlement can have newer readings than the detailed segments.
    // Keep that confirmation until a user actually corrects the detailed fees.
    if (quickBooking || order.rentalBooking?.orderInputs) {
      const orderInputs = JSON.stringify([order.billingMode, actual, parts]);
      if (quickBooking) return { ...quickBooking, orderInputs };
      if (order.rentalBooking.orderInputs === orderInputs) return order.rentalBooking;
    }
    return rentalBooking(state, order, parts, actual, legacy ? 'order' : '');
  }
  function orderRentalCost(order) {
    if (!order || order.billingMode === 'none') return { cost: 0, estimate: 0, overridden: false };
    const estimate = (order.segments || []).reduce((total, segment) => total + segmentCost(segment, order).total, 0);
    const actual = actualRentalFee(order);
    const cost = order.rentalBooking ? orderRentalBooking(null, order).bookedCost : actual ?? estimate;
    return { cost, estimate, overridden: actual != null };
  }
  function netIncome(order) {
    return commissionBreakdown(
      order.income,
      order.commissionRate,
      orderRentalCost(order).cost,
      order.expenses,
      order.splitCount
    ).net;
  }
  // Round cumulative shares, then take their differences. The final share absorbs
  // the last cent and the parts always add up to the original amount.
  function allocateMoney(amount, weights) {
    if (weights.length === 1) return [amount];
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    let cumulative = 0, assignedCents = 0;
    const cents = Math.round(round2(amount) * 100);
    return weights.map((weight, index) => {
      cumulative += weight;
      const through = total > 0 ? cumulative / total : (index + 1) / weights.length;
      const next = Math.round(cents * through);
      const share = (next - assignedCents) / 100;
      assignedCents = next;
      return share;
    });
  }

  function rentalBooking(state, record, inputs, actual, legacy = '') {
    const previous = record.rentalBooking?.parts || [];
    const parts = inputs.map(({ leaseId, amount }) => {
      const saved = previous.find(part => part.leaseId === leaseId);
      const lease = (state?.rentalLeases || []).find(item => item.id === leaseId);
      const settledMode = (saved?.settledMode || lease?.settlementMode) === 'whole' ? 'whole' : 'per-order';
      return { leaseId, settledMode, amount };
    });
    if (actual != null) {
      // An undivided payment follows estimates when all are available, otherwise
      // split by number of segments. Deferred portions stay out of this bill.
      const weights = parts.every(part => part.amount != null) ? parts.map(part => part.amount) : parts.map(() => 1);
      const shares = allocateMoney(actual, weights);
      parts.forEach((part, index) => { part.amount = shares[index]; });
    }
    if (!legacy && record.rentalBooking && parts.length === previous.length &&
      parts.every((part, index) => previous[index].leaseId === part.leaseId &&
        previous[index].settledMode === part.settledMode && previous[index].amount === part.amount)) {
      return record.rentalBooking;
    }
    const legacyDeferred = legacy === 'quick' && parts.some(part => part.settledMode === 'whole');
    for (const part of parts) {
      const deferred = part.settledMode === 'whole' && !(legacy === 'order' && actual != null);
      part.bookedCost = deferred || legacyDeferred ? 0 : part.amount;
    }
    if (legacy && actual != null && parts.every(part => part.bookedCost != null) &&
      (!legacyDeferred && (legacy === 'order' || parts.every(part => part.settledMode !== 'whole')))) {
      // Legacy manual overrides accepted sub-cent values. Keep the old total.
      const last = parts.at(-1);
      last.bookedCost = actual - parts.slice(0, -1).reduce((sum, part) => sum + part.bookedCost, 0);
    }
    const bookedCost = parts.some(part => part.bookedCost == null)
      ? null : parts.reduce((sum, part) => sum + part.bookedCost, 0);
    return { parts, bookedCost };
  }

  function ratioFromWan(value) { const raw=String(value??'').trim(), n=Number(raw); if(!raw||!Number.isFinite(n)||n<=0||!Number.isFinite(n*10000))throw Error('请输入有效比例，例如 45 表示 1 元兑换 45 万哈夫币'); return Math.round(n*10000*1000000)/1000000; }
  function ratioToWan(value) { return Number(value)>0?Number((Number(value)/10000).toFixed(8)):''; }
  function ratioStandardText(value) {
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0) return '填写后显示：1 元兑换多少哈夫币';
    return `1 元 = ${number.toLocaleString('zh-CN')} 哈夫币（${Number((number / 10000).toFixed(8))} 万）`;
  }
  function coinsDisplayValue(value) {
    const number = coinsValue(value);
    return number == null ? legacyCoinsValue(value) : number;
  }
  function coinsStandardText(value, { allowLegacy = false } = {}) {
    const number = allowLegacy ? coinsDisplayValue(value) : coinsValue(value);
    return number == null ? '无法识别为哈夫币余额' : `= ${number.toLocaleString('zh-CN')} 币`;
  }
  const api = {
    AMOUNT_UNIT_FACTORS,
    parseAmount, formatAmount, amountPreview, amountHelpText,
    allocateMoney, rentalBooking, orderRentalBooking, round2, normalizeCommissionRate, normalizeSplitCount, commissionBreakdown, formatCoinInput, coinConversionHint,
    parseCoins, coinsValue, legacyCoinsValue, coinsDisplayValue, parseOcrCoins, segmentCost, orderRentalCost,
    actualRentalFee, itemPriceCny, itemCashTreatment, orderBasis, netIncome,
    ratioFromWan, ratioToWan, ratioStandardText, coinsStandardText,
    filled, nonNegative, positive
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.qingchangDomain = api;
})(typeof window !== 'undefined' ? window : null);
