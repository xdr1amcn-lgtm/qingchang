(function attachQuickLedger(root) {
  const VALID_MODES = ['none', 'manual', 'asset', 'cash-items', 'balance-items', 'balance-manual'];
  const BALANCE_MODES = ['balance-items', 'balance-manual'];
  const BILLING_OPTIONS = ['unset', 'none', 'asset', 'coin', 'actual'];
  const FILL_METHODS = ['screenshot', 'manual'];
  const SHOT_KINDS = ['startAsset', 'startCash', 'endAsset', 'endCash'];
  const domain = typeof qingchangDomain !== 'undefined' ? qingchangDomain : (typeof require === 'function' ? require('./domain.js') : null);
  const SHOT_DEFS = {
    startAsset: { image: 'startShot', thumb: 'startShotThumb', detail: 'startShotDetail', file: 'startShotFile', thumbFile: 'startShotThumbFile', detailFile: 'startShotDetailFile', cleared: 'startShotCleared', ocr: 'startOcr', value: 'startTotal', manual: 'startTotalManual', at: 'startTotalAt', source: 'startTotalSource', fallbackAt: 'startedAt', label: '开始总资产', stage: 'start', currency: 'asset' },
    startCash: { image: 'startCashShot', thumb: 'startCashShotThumb', detail: 'startCashShotDetail', file: 'startCashShotFile', thumbFile: 'startCashShotThumbFile', detailFile: 'startCashShotDetailFile', cleared: 'startCashShotCleared', ocr: 'startCashOcr', value: 'startCashBalance', manual: 'startCashManual', at: 'startCashAt', source: 'startCashSource', verified: 'startCashVerified', verifiedValue: 'startCashVerifiedValue', verifiedAt: 'startCashVerifiedAt', fallbackAt: '', label: '开始哈夫币余额', stage: 'start', currency: 'haufcoin' },
    endAsset: { image: 'endShot', thumb: 'endShotThumb', detail: 'endShotDetail', file: 'endShotFile', thumbFile: 'endShotThumbFile', detailFile: 'endShotDetailFile', cleared: 'endShotCleared', ocr: 'endOcr', value: 'endTotal', manual: 'endTotalManual', at: 'endTotalAt', source: 'endTotalSource', fallbackAt: 'endedAt', label: '结束总资产', stage: 'end', currency: 'asset' },
    endCash: { image: 'endCashShot', thumb: 'endCashShotThumb', detail: 'endCashShotDetail', file: 'endCashShotFile', thumbFile: 'endCashShotThumbFile', detailFile: 'endCashShotDetailFile', cleared: 'endCashShotCleared', ocr: 'endCashOcr', value: 'endCashBalance', manual: 'endCashManual', at: 'endCashAt', source: 'endCashSource', verified: 'endCashVerified', verifiedValue: 'endCashVerifiedValue', verifiedAt: 'endCashVerifiedAt', fallbackAt: '', label: '结束哈夫币余额', stage: 'end', currency: 'haufcoin' }
  };

  function makeId() {
    try {
      if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    } catch (_) {}
    return 'quick-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
  }

  function clone(value) {
    if (typeof structuredClone === 'function') return structuredClone(value);
    return JSON.parse(JSON.stringify(value));
  }

  function finiteNumber(value) {
    if (value === '' || value == null) return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function nonNegative(value) {
    const number = finiteNumber(value);
    return number != null && number >= 0 ? number : null;
  }

  function defaultQuickSettings() {
    return {
      defaultCoinPerYuan: 0,
      defaultBillingMode: '',
      defaultBillingOption: 'unset',
      defaultFillMethod: 'manual',
      defaultCommissionRate: 0,
      defaultSplitCount: 1,
      shortcutSound: true,
      defaultSuitPrice: null,
      defaultSuitPriceUnit: '',
      defaultHelmetPrice: null,
      defaultHelmetPriceUnit: '',
      defaultArmorPrice: null,
      defaultArmorPriceUnit: '',
      defaultSuitBillingMode: 'suit',
      defaultRentalSettlementMode: 'per-order',
      defaultAmmoPrice: null,
      defaultAmmoPriceUnit: '',
      balanceManualActualOpen: false
    };
  }

  const PRICE_UNITS = ['cny', 'game'];
  const CASH_TREATMENTS = ['separate', 'included', 'manual'];
  const ITEM_LABELS = {
    suit: { name: '六套', unit: '套' },
    helmet: { name: '六头', unit: '顶' },
    armor: { name: '六甲', unit: '件' },
    ammo: { name: 'AW子弹', unit: '发' }
  };

  function normalizePriceUnit(value) {
    return PRICE_UNITS.includes(value) ? value : '';
  }

  function normalizeTreatment(value) {
    return CASH_TREATMENTS.includes(value) ? value : '';
  }

  function billingOptionForMode(mode) {
    if (mode === 'manual') return 'actual';
    if (mode === 'asset') return 'asset';
    if (mode === 'cash-items' || mode === 'balance-items' || mode === 'balance-manual') return 'coin';
    if (mode === 'none') return 'none';
    return 'unset';
  }

  function billingModeForSegment(entry, segment) {
    return VALID_MODES.includes(segment?.billingMode)
      ? segment.billingMode
      : (VALID_MODES.includes(entry?.rentalMode) ? entry.rentalMode : 'none');
  }

  function fillMethodForMode(mode, preferredMethod = '') {
    if (mode === 'balance-manual' || mode === 'manual' || preferredMethod === 'manual') return 'manual';
    return 'screenshot';
  }

  function modeForBilling(option, fillMethod = 'manual') {
    if (option === 'none') return 'none';
    if (option === 'asset') return 'asset';
    if (option === 'actual' || option === 'manual') return 'manual';
    if (option === 'coin') return fillMethod === 'manual' ? 'balance-manual' : 'balance-items';
    return '';
  }

  function storedBillingOption(mode) {
    return billingOptionForMode(mode);
  }

  function tracksReview(mode) {
    return mode === 'asset' || mode === 'cash-items' || BALANCE_MODES.includes(mode);
  }

  function defaultShortcuts() {
    return {
      quickStart: '',
      quickCashStart: '',
      quickEnd: '',
      quickCashEnd: ''
    };
  }

  function emptyEntry(now = new Date().toISOString(), idFactory = makeId) {
    return {
      id: idFactory(),
      source: 'quick',
      status: 'draft',
      createdAt: now,
      updatedAt: now,
      confirmedAt: null,
      accountingDate: '',
      workdayId: '',
      income: null,
      commissionRate: 0,
      splitCount: 1,
      rentalMode: 'none',
      billingOption: 'unset',
      fillMethod: 'manual',
      rentalLeaseId: '',
      actualRentalFee: null,
      otherExpenses: 0,
      note: '',
      segments: [],
      net: null,
      orderId: ''
    };
  }

  function normalizeBox(value) {
    if (!value || typeof value !== 'object') return null;
    const box = {
      x: finiteNumber(value.x),
      y: finiteNumber(value.y),
      width: nonNegative(value.width),
      height: nonNegative(value.height)
    };
    return Object.values(box).every(item => item != null) ? box : null;
  }

  function normalizeOcr(value) {
    if (!value || typeof value !== 'object') return null;
    const result = {
      ok: value.ok === true,
      value: nonNegative(value.value),
      valueText: String(value.valueText || '').slice(0, 80),
      rawValueText: String(value.rawValueText || '').slice(0, 80),
      unit: String(value.unit || '').slice(0, 8),
      labelText: String(value.labelText || '').slice(0, 80),
      rawText: String(value.rawText || '').slice(0, 500),
      reason: String(value.reason || '').slice(0, 160),
      at: value.at || null,
      box: normalizeBox(value.box),
      precision: String(value.precision || '').slice(0, 100),
      icon: String(value.icon || '').slice(0, 20)
    };
    if (!result.ok) result.value = null;
    if (Array.isArray(value.candidates)) {
      result.candidates = value.candidates.slice(0, 4).map(candidate => ({
        value: nonNegative(candidate?.value),
        label: String(candidate?.label || '').slice(0, 120)
      })).filter(candidate => candidate.value != null && candidate.label);
    }
    if (value.excluded && typeof value.excluded === 'object') {
      result.excluded = {
        value: nonNegative(value.excluded.value),
        valueText: String(value.excluded.valueText || '').slice(0, 80),
        reason: String(value.excluded.reason || '').slice(0, 120)
      };
    }
    return result;
  }

  function imageValue(value) {
    return typeof value === 'string' && /^data:image\//.test(value) ? value : '';
  }

  function attachmentValue(value) {
    if (!value || typeof value !== 'object' || typeof value.path !== 'string' || !value.path.trim()) return null;
    return {
      id: String(value.id || '').slice(0, 80),
      path: String(value.path),
      url: typeof value.url === 'string' ? value.url : '',
      relative: String(value.relative || '').slice(0, 240),
      bytes: Math.max(0, Number(value.bytes) || 0),
      mime: String(value.mime || 'image/jpeg').slice(0, 40),
      width: Math.max(0, Number(value.width) || 0),
      height: Math.max(0, Number(value.height) || 0),
      at: value.at || null,
      missing: value.missing === true,
      encrypted: value.encrypted === true,
      encryptedFormat: value.encrypted === true ? String(value.encryptedFormat || 'qingchang-image-v1').slice(0, 40) : ''
    };
  }

  function shotAttachments(segment, kind) {
    const def = SHOT_DEFS[kind];
    if (!def || !segment) return null;
    return {
      image: attachmentValue(segment[def.file]),
      thumb: attachmentValue(segment[def.thumbFile]),
      detail: attachmentValue(segment[def.detailFile])
    };
  }

  function normalizeSegment(segment, now = new Date().toISOString(), idFactory = makeId) {
    const next = segment && typeof segment === 'object' ? segment : {};
    const startTotalManual = nonNegative(next.startTotalManual);
    const endTotalManual = nonNegative(next.endTotalManual);
    const startCashManual = nonNegative(next.startCashManual);
    const endCashManual = nonNegative(next.endCashManual);
    const startTotal = startTotalManual ?? nonNegative(next.startTotal);
    const endTotal = endTotalManual ?? nonNegative(next.endTotal);
    const startCashBalance = startCashManual ?? nonNegative(next.startCashBalance);
    const endCashBalance = endCashManual ?? nonNegative(next.endCashBalance);
    const ratio = nonNegative(next.ratioCoinPerYuan);
    const estimatedFee = finiteNumber(next.estimatedFee);
    return {
      id: String(next.id || idFactory()),
      rentalLeaseId: String(next.rentalLeaseId || '').slice(0, 120),
      rentalPlatform: String(next.rentalPlatform || '').slice(0, 80),
      rentalRegion: String(next.rentalRegion || '').slice(0, 80),
      rentalLoginAccount: String(next.rentalLoginAccount || '').slice(0, 160),
      rentalRemark: String(next.rentalRemark || '').slice(0, 80),
      accountLabel: String(next.accountLabel || '').slice(0, 80),
      startedAt: next.startedAt || now,
      endedAt: next.endedAt || '',
      startShot: imageValue(next.startShot),
      startShotThumb: imageValue(next.startShotThumb),
      startShotDetail: imageValue(next.startShotDetail),
      startShotFile: attachmentValue(next.startShotFile),
      startShotThumbFile: attachmentValue(next.startShotThumbFile),
      startShotDetailFile: attachmentValue(next.startShotDetailFile),
      startShotCleared: next.startShotCleared === true,
      endShot: imageValue(next.endShot),
      endShotThumb: imageValue(next.endShotThumb),
      endShotDetail: imageValue(next.endShotDetail),
      endShotFile: attachmentValue(next.endShotFile),
      endShotThumbFile: attachmentValue(next.endShotThumbFile),
      endShotDetailFile: attachmentValue(next.endShotDetailFile),
      endShotCleared: next.endShotCleared === true,
      startTotal,
      endTotal,
      ratioCoinPerYuan: ratio,
      estimatedFee: estimatedFee != null && estimatedFee >= 0 ? estimatedFee : null,
      startOcr: normalizeOcr(next.startOcr),
      endOcr: normalizeOcr(next.endOcr),
      startTotalManual,
      endTotalManual,
      startTotalText: String(next.startTotalText || '').slice(0, 80),
      endTotalText: String(next.endTotalText || '').slice(0, 80),
      startTotalAt: next.startTotalAt || next.startedAt || null,
      endTotalAt: next.endTotalAt || next.endedAt || null,
      startTotalSource: ['hotkey', 'import', 'manual', 'legacy'].includes(next.startTotalSource) ? next.startTotalSource : (next.startShot || next.startTotal != null ? 'legacy' : ''),
      endTotalSource: ['hotkey', 'import', 'manual', 'legacy'].includes(next.endTotalSource) ? next.endTotalSource : (next.endShot || next.endTotal != null ? 'legacy' : ''),
      startCashShot: imageValue(next.startCashShot),
      startCashShotThumb: imageValue(next.startCashShotThumb),
      startCashShotDetail: imageValue(next.startCashShotDetail),
      startCashShotFile: attachmentValue(next.startCashShotFile),
      startCashShotThumbFile: attachmentValue(next.startCashShotThumbFile),
      startCashShotDetailFile: attachmentValue(next.startCashShotDetailFile),
      startCashShotCleared: next.startCashShotCleared === true,
      endCashShot: imageValue(next.endCashShot),
      endCashShotThumb: imageValue(next.endCashShotThumb),
      endCashShotDetail: imageValue(next.endCashShotDetail),
      endCashShotFile: attachmentValue(next.endCashShotFile),
      endCashShotThumbFile: attachmentValue(next.endCashShotThumbFile),
      endCashShotDetailFile: attachmentValue(next.endCashShotDetailFile),
      endCashShotCleared: next.endCashShotCleared === true,
      startCashBalance,
      endCashBalance,
      startCashManual,
      endCashManual,
      startCashText: String(next.startCashText || '').slice(0, 80),
      endCashText: String(next.endCashText || '').slice(0, 80),
      startCashOcr: normalizeOcr(next.startCashOcr),
      endCashOcr: normalizeOcr(next.endCashOcr),
      startCashAt: next.startCashAt || null,
      endCashAt: next.endCashAt || null,
      startCashSource: ['hotkey', 'import', 'manual', 'legacy'].includes(next.startCashSource) ? next.startCashSource : (next.startCashShot || next.startCashBalance != null ? 'legacy' : ''),
      endCashSource: ['hotkey', 'import', 'manual', 'legacy'].includes(next.endCashSource) ? next.endCashSource : (next.endCashShot || next.endCashBalance != null ? 'legacy' : ''),
      startCashVerified: next.startCashVerified === true,
      startCashVerifiedValue: nonNegative(next.startCashVerifiedValue),
      startCashVerifiedAt: next.startCashVerifiedAt || null,
      endCashVerified: next.endCashVerified === true,
      endCashVerifiedValue: nonNegative(next.endCashVerifiedValue),
      endCashVerifiedAt: next.endCashVerifiedAt || null,
      billingMode: VALID_MODES.includes(next.billingMode) ? next.billingMode : '',
      linearStartBalance: nonNegative(next.linearStartBalance),
      linearEndBalance: nonNegative(next.linearEndBalance),
      reviewReason: String(next.reviewReason || '').slice(0, 200),
      capturedWidth: finiteNumber(next.capturedWidth),
      capturedHeight: finiteNumber(next.capturedHeight),
      suitQty: nonNegative(next.suitQty),
      suitPrice: nonNegative(next.suitPrice),
      suitPriceUnit: normalizePriceUnit(next.suitPriceUnit),
      suitBillingMode: next.suitBillingMode === 'split' ? 'split' : next.suitBillingMode === 'suit' ? 'suit' : '',
      helmetQty: nonNegative(next.helmetQty),
      helmetPrice: nonNegative(next.helmetPrice),
      helmetPriceUnit: normalizePriceUnit(next.helmetPriceUnit),
      armorQty: nonNegative(next.armorQty),
      armorPrice: nonNegative(next.armorPrice),
      armorPriceUnit: normalizePriceUnit(next.armorPriceUnit),
      itemCashRule: next.itemCashRule === 'asset-only' ? 'asset-only' : '',
      suitCashTreatment: normalizeTreatment(next.suitCashTreatment),
      suitManualFee: nonNegative(next.suitManualFee),
      ammoQty: nonNegative(next.ammoQty),
      ammoPrice: nonNegative(next.ammoPrice),
      ammoPriceUnit: normalizePriceUnit(next.ammoPriceUnit),
      ammoCashTreatment: normalizeTreatment(next.ammoCashTreatment),
      ammoManualFee: nonNegative(next.ammoManualFee),
      cashBillableCoins: nonNegative(next.cashBillableCoins)
    };
  }

  function newBalanceManualSegment(settings = {}, options = {}) {
    const now = options.now || new Date().toISOString();
    const idFactory = options.idFactory || makeId;
    const quick = settings?.quick || settings || {};
    const ratio = nonNegative(quick.defaultCoinPerYuan);
    const suitPrice = nonNegative(quick.defaultSuitPrice);
    const helmetPrice = nonNegative(quick.defaultHelmetPrice);
    const armorPrice = nonNegative(quick.defaultArmorPrice);
    const ammoPrice = nonNegative(quick.defaultAmmoPrice);
    return normalizeSegment({
      id: idFactory(),
      startedAt: now,
      endedAt: options.endedAt === undefined ? '' : options.endedAt,
      ratioCoinPerYuan: ratio > 0 ? ratio : null,
      itemCashRule: 'asset-only',
      suitCashTreatment: '',
      ammoCashTreatment: '',
      suitPrice,
      suitPriceUnit: suitPrice != null ? normalizePriceUnit(quick.defaultSuitPriceUnit) : '',
      suitBillingMode: quick.defaultSuitBillingMode === 'split' ? 'split' : 'suit',
      helmetPrice,
      helmetPriceUnit: helmetPrice != null ? normalizePriceUnit(quick.defaultHelmetPriceUnit) : '',
      armorPrice,
      armorPriceUnit: armorPrice != null ? normalizePriceUnit(quick.defaultArmorPriceUnit) : '',
      ammoPrice,
      ammoPriceUnit: ammoPrice != null ? normalizePriceUnit(quick.defaultAmmoPriceUnit) : ''
    }, now, idFactory);
  }

  function ensureBalanceManualSegment(entry, settings = {}, options = {}) {
    const next = clone(entry);
    next.segments = Array.isArray(next.segments) ? next.segments : [];
    if (!next.segments.length) next.segments.push(newBalanceManualSegment(settings, { ...options, endedAt: options.endedAt }));
    return next;
  }

  function ensureManualSegment(entry, settings = {}, options = {}) {
    const next = clone(entry);
    next.segments = Array.isArray(next.segments) ? next.segments : [];
    if (next.segments.length) return next;
    const mode = options.mode || next.rentalMode;
    if (!['asset', 'balance-items', 'balance-manual'].includes(mode)) return next;
    const now = options.now || new Date().toISOString();
    const idFactory = options.idFactory || makeId;
    const segment = newBalanceManualSegment(settings, { now, idFactory, endedAt: '' });
    if (mode === 'asset') {
      segment.itemCashRule = '';
      segment.suitCashTreatment = '';
      segment.ammoCashTreatment = '';
    }
    next.segments.push(segment);
    return next;
  }

  function entryBalanceValue(entry, side = 'start') {
    const mode = entry?.rentalMode;
    if (!['asset', ...BALANCE_MODES].includes(mode)) return null;
    const segments = entry?.segments || [];
    if (!segments.length) return null;
    if (side === 'start') {
      return mode === 'asset'
        ? nonNegative(segments[0]?.startTotal)
        : nonNegative(segments[0]?.startCashBalance);
    }
    return mode === 'asset'
      ? nonNegative(segments[segments.length - 1]?.endTotal)
      : nonNegative(segments[segments.length - 1]?.endCashBalance);
  }

  function primaryActionForEntry(entry, state) {
    const mode = entry?.rentalMode;
    if (mode === 'none' && entry.linearFlow === true && entry.income == null) return 'save-draft';
    if (!['asset', ...BALANCE_MODES].includes(mode)) return 'confirm';
    const start = entryBalanceValue(entry, 'start');
    const end = entryBalanceValue(entry, 'end');
    if (start == null || end != null) return 'confirm';
    // A deferred final segment may have no closing balance even when this bill is ready.
    if (state && entry.income != null && quickRentalBooking(state, entry).parts.at(-1)?.settledMode === 'whole'
      && rentalFeeIssues(entry, state).length === 0) return 'confirm';
    return 'save-draft';
  }

  function normalizeEntry(entry, now = new Date().toISOString(), idFactory = makeId) {
    const next = entry && typeof entry === 'object' ? entry : {};
    const normalized = {
      id: String(next.id || idFactory()),
      source: 'quick',
      status: ['draft', 'review', 'confirmed'].includes(next.status) ? next.status : 'draft',
      createdAt: next.createdAt || now,
      updatedAt: next.updatedAt || now,
      confirmedAt: next.confirmedAt || null,
      accountingDate: /^\d{4}-\d{2}-\d{2}$/.test(String(next.accountingDate || '')) ? next.accountingDate : '',
      workdayId: String(next.workdayId || '').slice(0, 120),
      ...(next.linearFlow === true ? { linearFlow: true } : {}),
      income: finiteNumber(next.income),
      commissionRate: nonNegative(next.commissionRate) == null
        ? 0
        : Math.min(100, Math.round(nonNegative(next.commissionRate) * 10) / 10),
      splitCount: domain.normalizeSplitCount(next.splitCount),
      rentalMode: VALID_MODES.includes(next.rentalMode) ? next.rentalMode : 'none',
      billingOption: BILLING_OPTIONS.includes(next.billingOption)
        ? next.billingOption
        : billingOptionForMode(VALID_MODES.includes(next.rentalMode) ? next.rentalMode : 'none'),
      fillMethod: FILL_METHODS.includes(next.fillMethod)
        ? next.fillMethod
        : fillMethodForMode(VALID_MODES.includes(next.rentalMode) ? next.rentalMode : 'none'),
      rentalLeaseId: String(next.rentalLeaseId || '').slice(0, 120),
      actualRentalFee: nonNegative(next.actualRentalFee),
      otherExpenses: nonNegative(next.otherExpenses) ?? 0,
      note: String(next.note || '').slice(0, 500),
      segments: Array.isArray(next.segments) ? next.segments.map(segment => normalizeSegment(segment, now, idFactory)) : [],
      ...(next.rentalBooking?.parts && Array.isArray(next.rentalBooking.parts) ? { rentalBooking: clone(next.rentalBooking) } : {}),
      ...(next.incomeAllocations ? { incomeAllocations: clone(next.incomeAllocations) } : {}),
      net: finiteNumber(next.net),
      orderId: String(next.orderId || ''),
      billingRuleVersion: [1, 2].includes(Number(next.billingRuleVersion))
        ? Number(next.billingRuleVersion)
        : (VALID_MODES.includes(next.rentalMode) && BALANCE_MODES.includes(next.rentalMode) ? 2 : 1)
    };
    if (normalized.status !== 'confirmed') {
      normalized.confirmedAt = null;
      normalized.net = null;
    } else if (!normalized.accountingDate) {
      normalized.accountingDate = dayKey(normalized.confirmedAt || normalized.updatedAt || normalized.createdAt);
    }
    return normalized;
  }

  function migrate(state) {
    let changed = false;
    if (!Array.isArray(state.quickEntries)) {
      state.quickEntries = [];
      changed = true;
    }
    state.settings ||= {};
    state.settings.quick ||= {};
    const quick = state.settings.quick;
    if (typeof quick.balanceManualActualOpen !== 'boolean') {
      quick.balanceManualActualOpen = false;
      changed = true;
    }
    const ratio = nonNegative(quick.defaultCoinPerYuan);
    if (ratio == null) {
      quick.defaultCoinPerYuan = 0;
      changed = true;
    } else if (quick.defaultCoinPerYuan !== ratio) {
      quick.defaultCoinPerYuan = ratio;
      changed = true;
    }
    if (!BILLING_OPTIONS.includes(quick.defaultBillingOption)) {
      quick.defaultBillingOption = VALID_MODES.includes(quick.defaultBillingMode)
        ? billingOptionForMode(quick.defaultBillingMode)
        : 'unset';
      changed = true;
    }
    if (!FILL_METHODS.includes(quick.defaultFillMethod)) {
      quick.defaultFillMethod = VALID_MODES.includes(quick.defaultBillingMode)
        ? fillMethodForMode(quick.defaultBillingMode)
        : 'manual';
      changed = true;
    }
    if (quick.defaultBillingOption !== 'unset') {
      const mappedMode = modeForBilling(quick.defaultBillingOption, quick.defaultFillMethod);
      if (mappedMode && quick.defaultBillingMode !== mappedMode) {
        quick.defaultBillingMode = mappedMode;
        changed = true;
      }
    } else if (quick.defaultBillingMode !== '') {
      quick.defaultBillingMode = '';
      changed = true;
    }
    if (typeof quick.shortcutSound !== 'boolean') {
      quick.shortcutSound = true;
      changed = true;
    }
    const defaultCommissionRate = domain.normalizeCommissionRate(quick.defaultCommissionRate);
    if (defaultCommissionRate == null) {
      quick.defaultCommissionRate = 0;
      changed = true;
    } else if (quick.defaultCommissionRate !== defaultCommissionRate) {
      quick.defaultCommissionRate = defaultCommissionRate;
      changed = true;
    }
    const defaultSplitCount = domain.normalizeSplitCount(quick.defaultSplitCount);
    if (quick.defaultSplitCount !== defaultSplitCount) {
      quick.defaultSplitCount = defaultSplitCount;
      changed = true;
    }
    for (const key of ['defaultSuitPrice', 'defaultHelmetPrice', 'defaultArmorPrice', 'defaultAmmoPrice']) {
      if (!Object.hasOwn(quick, key)) {
        quick[key] = null;
        changed = true;
      } else if (quick[key] != null && nonNegative(quick[key]) == null) {
        quick[key] = null;
        changed = true;
      }
    }
    for (const key of ['defaultSuitPriceUnit', 'defaultHelmetPriceUnit', 'defaultArmorPriceUnit', 'defaultAmmoPriceUnit']) {
      if (!Object.hasOwn(quick, key)) {
        quick[key] = '';
        changed = true;
      } else if (quick[key] !== normalizePriceUnit(quick[key])) {
        quick[key] = normalizePriceUnit(quick[key]);
        changed = true;
      }
    }
    if (!['suit', 'split'].includes(quick.defaultSuitBillingMode)) {
      quick.defaultSuitBillingMode = 'suit';
      changed = true;
    }
    if (!['per-order', 'whole'].includes(quick.defaultRentalSettlementMode)) {
      quick.defaultRentalSettlementMode = 'per-order';
      changed = true;
    }
    state.settings.shortcuts ||= {};
    for (let index = 0; index < state.quickEntries.length; index += 1) {
      const before = JSON.stringify(state.quickEntries[index]);
      state.quickEntries[index] = normalizeEntry(state.quickEntries[index]);
      if (JSON.stringify(state.quickEntries[index]) !== before) changed = true;
    }
    const pointer = state.quickActiveSegment;
    if (pointer != null) {
      const entry = pointer && typeof pointer === 'object' && pointer.entryId ? findEntry(state, pointer.entryId) : null;
      const segment = entry && pointer.segmentId ? (entry.segments || []).find(item => item.id === pointer.segmentId) : null;
      if (!entry || !segment || entry.status === 'confirmed') {
        delete state.quickActiveSegment;
        changed = true;
      }
    }
    return changed;
  }

  function summarizeOcr(ocr) {
    if (!ocr) return { status: 'missing', label: '还没识别' };
    if (ocr.ok) return { status: 'ok', label: `已读出 ${ocr.valueText || ''}` };
    return { status: 'pending', label: ocr.reason || '请核对原图' };
  }

  function amountUnitKey(unit) {
    return unit === '万' ? 'W' : unit === '亿' || unit === '億' ? 'Y' : String(unit || '').toUpperCase();
  }

  function amountUnitFactor(unit) {
    return domain?.AMOUNT_UNIT_FACTORS?.[amountUnitKey(unit)] || 1;
  }

  function convertUnit(value, unit) {
    return value * amountUnitFactor(unit);
  }

  function normalizeOcrText(value) {
    return String(value ?? '')
      .replace(/[．。]/g, '.')
      .replace(/[，,]/g, '')
      .replace(/[＋+]/g, '+')
      .replace(/[％%]/g, '%')
      .replace(/[０ＯОOo〇囗]/g, '0')
      .replace(/[Ｍ]/g, 'M')
      .replace(/[ＫК]/g, 'K')
      .replace(/\s+/g, '')
      .trim();
  }

  function parseTotalAsset(input) {
    let ocr = input;
    if (typeof ocr === 'string') {
      try { ocr = JSON.parse(ocr); } catch (_) { return { ok: false, reason: '这张图的识别数据不完整，请对照原图填写。' }; }
    }
    if (!ocr || !Array.isArray(ocr.lines) || !ocr.lines.length) {
      return { ok: false, reason: '没有识别到文字' };
    }
    const lines = ocr.lines
      .filter(line => line && Array.isArray(line.words) && line.words.length)
      .map(line => ({
        ...line,
        normalized: normalizeOcrText(line.text || line.words.map(word => word.text).join('')),
        x: Number(line.x) || 0,
        y: Number(line.y) || 0,
        width: Number(line.width) || 0,
        height: Number(line.height) || 0
      }));
    const label = lines.find(line => line.normalized.includes('总资产'))
      || lines.find(line => /^总.*资.*产/.test(line.normalized));
    if (!label) {
      return { ok: false, reason: '没有找到“总资产”标签' };
    }
    const labelCenter = label.x + label.width / 2;
    const candidates = [];
    for (const line of lines) {
      if (line === label) continue;
      const matches = [...line.normalized.matchAll(/(-?\d+(?:\.\d+)?)(M|K|万|亿|億)/gi)];
      for (const match of matches) {
        const unit = match[2].toUpperCase().replace('億', '亿');
        const value = Number(match[1]);
        if (!Number.isFinite(value) || value < 0) continue;
        const dy = line.y - (label.y + label.height);
        const dx = Math.abs(line.x + line.width / 2 - labelCenter);
        candidates.push({ line, value, valueText: match[0], unit, dy, dx });
      }
    }
    const imageHeight = Number(ocr.height) || 0;
    const imageWidth = Number(ocr.width) || 0;
    const verticalLimit = Math.max(60, imageHeight * 0.07);
    const horizontalLimit = Math.max(label.width * 2.2, imageWidth * 0.12);
    const nearby = candidates
      .filter(item => item.dy >= -label.height * 0.5 && item.dy <= verticalLimit && item.dx <= horizontalLimit)
      .sort((a, b) => (a.dx + a.dy * 2) - (b.dx + b.dy * 2));
    if (!nearby.length) {
      const numeric = lines.find(line => {
        const dy = line.y - (label.y + label.height);
        const dx = Math.abs(line.x + line.width / 2 - labelCenter);
        return dy >= -label.height * 0.5 && dy <= verticalLimit && dx <= horizontalLimit && /\d/.test(line.normalized);
      });
      if (numeric) {
        return {
          ok: false,
          reason: `“${numeric.normalized}”后面没有 M、K、万或亿，请对照原图补上单位`,
          labelText: label.normalized,
          rawText: `${label.normalized} | ${numeric.normalized}`
        };
      }
      return { ok: false, reason: '找到“总资产”标签，但下方没有可识别数值', labelText: label.normalized };
    }
    const best = nearby[0];
    const sameScore = nearby.filter(item => Math.abs((item.dx + item.dy * 2) - (best.dx + best.dy * 2)) < 2);
    if (sameScore.length > 1) {
      return {
        ok: false,
        reason: '这张图里找到几个“总资产”数字。请看截图，把正确的数字填进去。',
        labelText: label.normalized,
        rawText: sameScore.map(item => item.valueText).join(' / ')
      };
    }
    return {
      ok: true,
      value: convertUnit(best.value, best.unit),
      valueText: best.valueText,
      unit: best.unit,
      labelText: label.normalized,
      rawText: `${label.normalized} | ${best.valueText}`,
      box: { x: best.line.x, y: best.line.y, width: best.line.width, height: best.line.height }
    };
  }

  function lineWords(line) {
    const words = Array.isArray(line?.words) && line.words.length
      ? line.words
      : [{ text: line?.text, x: line?.x, y: line?.y, width: line?.width, height: line?.height }];
    return words.map(word => ({
      text: String(word?.text || ''),
      x: Number(word?.x) || 0,
      y: Number(word?.y) || 0,
      width: Math.max(0, Number(word?.width) || 0),
      height: Math.max(0, Number(word?.height) || 0)
    })).filter(word => word.text.trim()).sort((a, b) => a.x - b.x);
  }

  function sameRow(a, b) {
    const overlap = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    return overlap >= Math.min(a.height, b.height) * 0.35;
  }

  function balanceTokensInLine(line) {
    const words = lineWords(line);
    if (!words.length) return [];
    const height = Number(line.height) || Math.max(...words.map(word => word.height), 1);
    const groups = [];
    for (const word of words) {
      const last = groups[groups.length - 1];
      if (!last) { groups.push([word]); continue; }
      const previous = last[last.length - 1];
      const gap = word.x - (previous.x + previous.width);
      if (sameRow(previous, word) && gap >= -2 && gap <= Math.max(7, height * 0.4)) last.push(word);
      else groups.push([word]);
    }
    const merged = [];
    for (const group of groups) {
      if (group.length === 1 && /^[+＋]$/.test(group[0].text) && merged.length) {
        const previous = merged[merged.length - 1];
        const last = previous[previous.length - 1];
        const gap = group[0].x - (last.x + last.width);
        if (sameRow(last, group[0]) && gap <= height * 1.2) {
          previous.push(group[0]);
          continue;
        }
      }
      merged.push(group);
    }
    const tokens = [];
    for (const group of merged) {
      let items = group.slice();
      if (items.length > 1 && /^[0Oo]$/.test(items[0].text)) {
        const rest = items.slice(1).map(word => word.text).join('');
        const gap = items[1].x - (items[0].x + items[0].width);
        if (/^[\d,，.]+[KkMm万億亿]?$/.test(rest) && gap >= Math.max(4, height * 0.3)) items = items.slice(1);
      }
      const text = items.map(word => word.text).join('').replace(/\s+/g, '');
      const x = Math.min(...items.map(word => word.x));
      const y = Math.min(...items.map(word => word.y));
      const right = Math.max(...items.map(word => word.x + word.width));
      const bottom = Math.max(...items.map(word => word.y + word.height));
      tokens.push({ text, x, y, width: right - x, height: bottom - y, lineHeight: height });
    }
    return tokens;
  }

  function parseBalanceToken(token) {
    let text = token.text.replace(/\s+/g, '');
    let plus = false;
    if (/[+＋]$/.test(text)) {
      plus = true;
      text = text.replace(/[+＋]$/, '');
    }
    if (/^0\d/.test(text)) text = text.slice(1);
    const rawValueText = text;
    const normalized = normalizeOcrText(text);
    const match = normalized.match(/^(-?\d+(?:\.\d+)?)(K|M|万|亿|億)?$/i);
    if (!match) return null;
    const unit = (match[2] || '').toUpperCase().replace('億', '亿');
    const numberText = match[1];
    const factor = amountUnitFactor(unit);
    const decimalPlaces = numberText.includes('.') ? numberText.split('.')[1].length : 0;
    const ambiguous = Boolean(unit) && decimalPlaces === 3;
    const value = Number(numberText) * factor;
    if (!Number.isFinite(value) || value < 0) return null;
    const commaGrouped = /[，,]/.test(text) && !unit;
    const displayText = text
      .replace(/[０ＯОOo〇囗]/g, '0')
      .replace(/，/g, ',')
      .replace(/．/g, '.');
    const thousandsValue = Number(numberText.replace('.', '')) * factor;
    const candidates = ambiguous ? [
      { value, label: `按小数点：${displayText} = ${value.toLocaleString('zh-CN')} 币` },
      { value: thousandsValue, label: `按千位分隔：${numberText.replace('.', ',')}${unit} = ${thousandsValue.toLocaleString('zh-CN')} 币` }
    ] : undefined;
    return {
      ...token,
      displayText,
      evidenceText: plus ? `${displayText}+` : displayText,
      rawValueText,
      value,
      unit,
      plus,
      commaGrouped,
      ambiguous,
      candidates,
      unitMissing: !unit && !commaGrouped && displayText !== '0'
    };
  }

  function haufcoinPrecision(unit, text) {
    if (unit === 'K') return '界面显示到千位（K），个位未显示';
    if (unit === 'M') return '界面显示到百万位（M），低位未显示';
    if (unit === '万') return '界面显示到万位，低位未显示';
    if (unit === '亿') return '界面显示到亿位，低位未显示';
    if (text === '0') return '精确 0';
    return '原始币值（含千位分隔符）';
  }

  function ocrInput(input) {
    if (typeof input !== 'string') return input;
    try { return JSON.parse(input); } catch (_) { return null; }
  }

  function dedupeBalanceTokens(tokens) {
    const kept = [];
    for (const token of tokens.slice().sort((a, b) => a.y - b.y || a.x - b.x)) {
      const duplicate = kept.find(existing => {
        const distance = Math.hypot(existing.x - token.x, existing.y - token.y);
        return existing.displayText === token.displayText
          && existing.plus === token.plus
          && distance <= Math.max(existing.height, token.height, 1) * 1.6;
      });
      if (!duplicate) kept.push(token);
    }
    return kept;
  }

  function balanceResult(chosen, excluded = null) {
    if (chosen.ambiguous) {
      const values = chosen.candidates.map(candidate => candidate.value.toLocaleString('zh-CN')).join(' 或 ');
      return {
        ok: false,
        reason: `“${chosen.displayText}”可能是 ${values}。请看截图，把正确的数字填进去。`,
        rawValueText: chosen.rawValueText,
        rawText: `原始：${chosen.text}${excluded ? ` | 右侧：${excluded.text}` : ''}`,
        candidates: chosen.candidates,
        box: { x: chosen.x, y: chosen.y, width: chosen.width, height: chosen.height },
        labelText: '哈夫币余额',
        unit: chosen.unit
      };
    }
    if (chosen.unitMissing) {
      return {
        ok: false,
        reason: `这张图里的余额“${chosen.displayText}”没有单位。请看截图，把正确的数字填进去。`,
        rawText: chosen.displayText
      };
    }
    const excludedReason = excluded
      ? excluded.plus
        ? '右侧相邻数值带 +，按三角券排除'
        : '右侧相邻数值，按三角券排除'
      : '';
    return {
      ok: true,
      value: chosen.value,
      valueText: chosen.displayText,
      rawValueText: chosen.rawValueText || chosen.text,
      unit: chosen.unit,
      labelText: '哈夫币余额',
      rawText: `原始：${chosen.text}${excluded ? ` | 右侧：${excluded.text}` : ''} | 哈夫币 ${chosen.displayText}${excluded ? `（已排除右侧 ${excluded.evidenceText}）` : ''}`,
      reason: '',
      precision: haufcoinPrecision(chosen.unit, chosen.displayText),
      box: { x: chosen.x, y: chosen.y, width: chosen.width, height: chosen.height },
      icon: 'unverified',
      excluded: excluded ? { value: excluded.value, valueText: excluded.evidenceText, reason: excludedReason } : undefined
    };
  }

  function parseHaufcoinCrop(input) {
    const ocr = ocrInput(input);
    if (!ocr || !Array.isArray(ocr.lines) || !ocr.lines.length) {
      return { ok: false, reason: '没有识别到文字' };
    }
    const tokens = [];
    for (const line of ocr.lines) {
      for (const token of balanceTokensInLine(line)) {
        const parsed = parseBalanceToken(token);
        if (parsed && !parsed.plus) tokens.push(parsed);
      }
    }
    const unique = dedupeBalanceTokens(tokens);
    const valid = unique.filter(token => !token.unitMissing && (token.unit || token.commaGrouped || token.displayText === '0'));
    if (valid.length === 1) return balanceResult(valid[0]);
    if (valid.length > 1) {
      return {
        ok: false,
        reason: `放大后找到几个可能的值（${valid.map(token => token.displayText).join(' / ')}），请手动填写。`,
        rawText: valid.map(token => token.displayText).join(' / ')
      };
    }
    return { ok: false, reason: '放大后没有找到带单位的金额', rawText: unique.map(token => token.displayText).join(' / ') };
  }

  function parseHaufcoinBalance(input) {
    const ocr = ocrInput(input);
    if (!ocr && typeof input === 'string') return { ok: false, reason: '这张图的识别数据不完整，请对照原图填写。' };
    if (!ocr || !Array.isArray(ocr.lines) || !ocr.lines.length) {
      return { ok: false, reason: '没有识别到文字' };
    }
    const width = Number(ocr.width) || 0;
    const height = Number(ocr.height) || 0;
    if (!width || !height) {
      return { ok: false, reason: '截图位置信息不完整，不能自动排除三角券。请对照原图填写哈夫币余额。' };
    }
    const tokens = [];
    for (const line of ocr.lines) {
      for (const token of balanceTokensInLine(line)) {
        const parsed = parseBalanceToken(token);
        if (parsed) tokens.push(parsed);
      }
    }
    const unique = dedupeBalanceTokens(tokens);
    if (!unique.length) {
      return { ok: false, reason: '没有找到哈夫币数值' };
    }
    const unitValid = unique.filter(token => !token.plus && !token.unitMissing && (token.unit || token.commaGrouped));
    const zeroOnly = unique.filter(token => !token.plus && token.displayText === '0' && !token.unit);
    const valid = unitValid.length ? unitValid : zeroOnly;
    if (!valid.length) {
      const missingUnit = unique.find(token => !token.plus && token.unitMissing && token.displayText !== '0');
      if (missingUnit) {
        return {
          ok: false,
          reason: `这张图里的余额“${missingUnit.displayText}”没有单位。请看截图，把正确的数字填进去。`,
          rawText: unique.map(token => token.displayText).join(' / ')
        };
      }
      const coupon = unique.find(token => token.plus) || unique[0];
      return {
        ok: false,
        reason: coupon?.plus
          ? `只找到带 + 的数值“${coupon.evidenceText || coupon.displayText}”，按三角券排除；没找到哈夫币余额。请看截图，把正确的数字填进去。`
          : `这张图里的余额“${coupon.displayText}”没有单位。请看截图，把正确的数字填进去。`,
        rawText: unique.map(token => token.displayText).join(' / ')
      };
    }

    // 哈夫币和三角券在游戏里总是并排出现。先按同排相邻关系配对，
    // 不依赖画面右上角的固定百分比，因此能兼容 16:9、16:10、4:3 和 21:9。
    const couponCandidates = unique.filter(token => token.plus);
    const rightCandidates = couponCandidates.length
      ? couponCandidates
      : unique.filter(token => !token.plus && token.displayText === '0' && !token.unit);
    const pairs = [];
    for (const left of valid) {
      for (const right of rightCandidates) {
        if (right === left || right.x < left.x + left.width - left.height * 0.5) continue;
        const gap = right.x - (left.x + left.width);
        if (gap < -left.height * 0.5 || gap > Math.max(left.height, right.height) * 10) continue;
        const overlap = Math.min(left.y + left.height, right.y + right.height) - Math.max(left.y, right.y);
        if (overlap < Math.min(left.height, right.height) * 0.4) continue;
        pairs.push({
          left,
          right,
          score: (right.plus ? 0 : 20) + Math.abs(gap - left.height * 2)
        });
      }
    }
    let chosen = null;
    let excluded = null;
    if (pairs.length) {
      pairs.sort((a, b) => a.score - b.score || a.left.x - b.left.x);
      const distinct = [...new Set(pairs.map(pair => pair.left))];
      if (distinct.length > 1) {
        const allZero = distinct.every(token => token.displayText === '0');
        return {
          ok: false,
          reason: allZero
            ? '找到两个“0”，可能是把图标认成了数字。请看截图；真的是 0 就手动填 0。'
            : `找到几个可能的哈夫币数值（${distinct.map(token => token.displayText).join(' / ')}）。请看截图，把正确的数字填进去。`,
          rawText: unique.map(token => token.displayText).join(' / ')
        };
      }
      chosen = pairs[0].left;
      excluded = pairs[0].right;
    } else {
      const numericToLeft = unique.filter(token => token.x + token.width <= valid[0].x + valid[0].height * 0.5);
      if (valid.length !== 1 || numericToLeft.length) {
        return {
          ok: false,
          reason: `找到几个数值（${unique.map(token => token.displayText).join(' / ')}），无法确认哪个是哈夫币。请看截图，把正确的数字填进去。`,
          rawText: unique.map(token => token.displayText).join(' / ')
        };
      }
      chosen = valid[0];
    }
    return balanceResult(chosen, excluded);
  }

  function shotOf(segment, kind) {
    const def = SHOT_DEFS[kind];
    if (!def || !segment) return null;
    const attachments = shotAttachments(segment, kind);
    const imageFile = attachments?.image;
    const thumbFile = attachments?.thumb || imageFile;
    const detailFile = attachments?.detail;
    const image = imageFile && !imageFile.missing ? imageFile.url : imageValue(segment[def.image]);
    const thumb = imageFile && !thumbFile?.missing ? thumbFile.url : imageValue(segment[def.thumb]) || image;
    const detail = detailFile && !detailFile.missing ? detailFile.url : imageValue(segment[def.detail]);
    const cleared = segment[def.cleared] === true;
    const ocr = normalizeOcr(segment[def.ocr]);
    const manualValue = nonNegative(segment[def.manual]);
    const value = manualValue ?? nonNegative(segment[def.value]) ?? (ocr?.ok ? ocr.value : null);
    const at = segment[def.at] || (def.fallbackAt ? segment[def.fallbackAt] : null) || null;
    const unavailable = (imageFile?.missing === true) || (thumbFile?.missing === true) || (detailFile?.missing === true);
    if (!image && !unavailable && !cleared && value == null && !ocr) return null;
    const source = manualValue != null ? 'manual' : ocr?.ok ? 'ocr' : value != null ? 'manual' : 'missing';
    const captureSource = segment[def.source] || 'legacy';
    const verified = def.verified ? segment[def.verified] === true : false;
    const verifiedValue = def.verifiedValue ? nonNegative(segment[def.verifiedValue]) : null;
    const verifiedAt = def.verifiedAt ? segment[def.verifiedAt] || null : null;
    return {
      kind, type: kind, label: def.label, stage: def.stage, currency: def.currency,
      at, image, thumb: thumb || image, detail, cleared, unavailable,
      file: imageFile, thumbFile, detailFile,
      ocr, value, manualValue, source, captureSource, verified, verifiedValue, verifiedAt
    };
  }

  function cashShotNeedsConfirmation(segment, kind) {
    const def = SHOT_DEFS[kind];
    if (!def?.verified) return false;
    const shot = shotOf(segment, kind);
    if (!shot || shot.value == null) return false;
    if (shot.manualValue != null) return false;
    if (shot.verified === true && shot.verifiedValue != null && Number(shot.verifiedValue) === Number(shot.value)) return false;
    const iconConfirmed = shot.ocr?.icon === 'silver';
    const sourceConfirmed = shot.captureSource === 'hotkey';
    return !(iconConfirmed && sourceConfirmed);
  }

  function confirmShot(state, input = {}, options = {}) {
    const now = options.now || input.now || new Date().toISOString();
    const kind = input.kind;
    const def = SHOT_DEFS[kind];
    if (!def?.verified) throw new Error('只有哈夫币截图可以确认原图和数值');
    const next = clone(state);
    let entry = null;
    let segment = null;
    if (input.entryId) {
      entry = findEntry(next, input.entryId);
      if (!entry) throw new Error('找不到要确认的账号段');
      segment = input.segmentId
        ? entry.segments.find(item => item.id === input.segmentId)
        : entry.segments.find(item => !item.endedAt) || entry.segments[entry.segments.length - 1];
    } else {
      const open = openSegment(next);
      if (!open) throw new Error('还没有可确认的账号段');
      entry = open.entry;
      segment = open.segment;
    }
    if (!segment) throw new Error('目标账号段已变化，请重新打开记录后再确认');
    const shot = shotOf(segment, kind);
    if (!shot || shot.value == null) throw new Error('请先录入这个哈夫币数值，再确认原图');
    segment[def.verified] = true;
    segment[def.verifiedValue] = shot.value;
    segment[def.verifiedAt] = now;
    segment.estimatedFee = estimateSegment(segment, entry.rentalMode);
    segment.reviewReason = tracksReview(entry.rentalMode) ? segmentReviewReason(segment, entry.rentalMode) : '';
    touch(entry, now);
    return { state: next, entry: findEntry(next, entry.id), segment: entry.segments.find(item => item.id === segment.id) };
  }

  function setShot(segment, kind, capture, options = {}) {
    const def = SHOT_DEFS[kind];
    if (!def) throw new Error('未知截图类型');
    const files = capture?.files && typeof capture.files === 'object' ? capture.files : null;
    const fileImage = attachmentValue(files?.image);
    if ((!capture || typeof capture.dataUrl !== 'string' || !/^data:image\//.test(capture.dataUrl)) && !fileImage) {
      throw new Error('截图无效，未保存记录');
    }
    const ocr = normalizeOcr(capture.ocr);
    const manualValue = capture.manualValue === '' || capture.manualValue == null ? null : nonNegative(capture.manualValue);
    const value = manualValue ?? (ocr?.ok ? ocr.value : null);
    const storedImage = imageValue(capture.storageDataUrl) || capture.dataUrl;
    const storedThumb = imageValue(capture.thumbDataUrl);
    const storedDetail = imageValue(capture.detailDataUrl);
    segment[def.image] = fileImage ? '' : storedImage;
    segment[def.thumb] = fileImage ? '' : storedThumb || storedImage;
    segment[def.detail] = fileImage ? '' : storedDetail;
    segment[def.file] = attachmentValue(files?.image);
    segment[def.thumbFile] = attachmentValue(files?.thumb) || attachmentValue(files?.image);
    segment[def.detailFile] = attachmentValue(files?.detail);
    segment[def.cleared] = false;
    segment[def.ocr] = ocr;
    segment[def.value] = value;
    segment[def.manual] = manualValue;
    segment[def.at] = capture.at || options.now || new Date().toISOString();
    segment[def.source] = ['hotkey', 'import', 'manual', 'legacy'].includes(capture.source) ? capture.source : (options.source || 'import');
    if (def.verified) {
      segment[def.verified] = false;
      segment[def.verifiedValue] = null;
      segment[def.verifiedAt] = null;
    }
    return segment;
  }

  function cashBreakdown(segment) {
    const ratio = nonNegative(segment?.ratioCoinPerYuan);
    const startTotal = nonNegative(segment?.startTotal);
    const endTotal = nonNegative(segment?.endTotal);
    const startCash = nonNegative(segment?.startCashBalance);
    const endCash = nonNegative(segment?.endCashBalance);
    const issues = [];
    if (startTotal == null) issues.push('还差开始总资产');
    if (endTotal == null) issues.push('还差结束总资产');
    if (startCash == null) issues.push('还差开始哈夫币余额');
    if (endCash == null) issues.push('还差结束时的哈夫币余额');
    if (!(ratio > 0)) issues.push('还差每元兑换比例');
    let totalDelta = null;
    let cashDelta = null;
    let itemDelta = null;
    let totalFee = null;
    let cashFee = null;
    let itemFee = null;
    let assetIncrease = false;
    let cashIncrease = false;
    let itemIncrease = false;
    if (startTotal != null && endTotal != null) {
      totalDelta = startTotal - endTotal;
      if (totalDelta < 0) {
        assetIncrease = true;
        issues.push('总资产比开始时多，不能只按截图差额估算。请填写实际租号费。');
      }
    }
    if (startCash != null && endCash != null) {
      cashDelta = startCash - endCash;
      if (cashDelta < 0) {
        cashIncrease = true;
        issues.push('哈夫币比开始时多，不能按消耗估算。请填写应计费哈夫币，或整笔实际租号费。');
      }
    }
    if (startTotal != null && startCash != null && startCash > startTotal) issues.push('开始哈夫币余额高于总资产，请核对这两张截图');
    if (endTotal != null && endCash != null && endCash > endTotal) issues.push('结束哈夫币余额高于总资产，请核对这两张截图');
    if (totalDelta != null && cashDelta != null) {
      itemDelta = totalDelta - cashDelta;
      if (itemDelta < 0) {
        itemIncrease = true;
        issues.push('其他资产比开始时多，不能按消耗估算。请按实际填写。');
      }
    }
    const dataComplete = [startTotal, endTotal, startCash, endCash].every(value => value != null) && ratio > 0;
    const canEstimate = dataComplete && issues.length === 0;
    if (canEstimate) {
      totalFee = totalDelta != null ? totalDelta / ratio : null;
      cashFee = cashDelta != null ? cashDelta / ratio : null;
      itemFee = itemDelta != null ? itemDelta / ratio : null;
    }
    const estimateBlockedReason = !dataComplete
      ? (issues[0] || '截图还没齐，暂时算不出费用。请补缺少的截图和数字。')
      : assetIncrease || cashIncrease || itemIncrease
        ? '这次资产比开始时多，不能只按截图估算。请填写实际租号费；确实没有费用就填 0。'
        : (issues[0] || '');
    return {
      mode: 'cash-items',
      complete: canEstimate,
      dataComplete,
      canEstimate,
      estimateBlockedReason,
      assetIncrease,
      cashIncrease,
      itemIncrease,
      issues,
      startTotal,
      endTotal,
      startCash,
      endCash,
      totalDelta,
      cashDelta,
      itemDelta,
      ratio,
      totalFee,
      cashFee,
      itemFee
    };
  }

  function itemBalancePart(segment, prefix) {
    const meta = ITEM_LABELS[prefix];
    const rawQty = nonNegative(segment?.[prefix + 'Qty']);
    const qty = rawQty ?? 0;
    const qtyFilled = rawQty != null;
    const price = nonNegative(segment?.[prefix + 'Price']);
    const unit = normalizePriceUnit(segment?.[prefix + 'PriceUnit']);
    const assetOnly = segment?.itemCashRule === 'asset-only';
    const treatment = assetOnly ? 'separate' : normalizeTreatment(segment?.[prefix + 'CashTreatment']);
    const manualFee = nonNegative(segment?.[prefix + 'ManualFee']);
    const ratio = nonNegative(segment?.ratioCoinPerYuan);
    const issues = [];
    let priceCny = null;
    let fee = null;
    let complete = false;
    let included = false;
    let manual = false;
    if (!qtyFilled || qty === 0) {
      complete = true;
      fee = 0;
    } else if (!treatment) {
      issues.push(`请选择${meta.name}是否已从哈夫币余额扣过`);
    } else {
      included = treatment === 'included';
      manual = treatment === 'manual';
      if (included) {
        complete = true;
        fee = 0;
      } else if (manual) {
        if (manualFee == null) issues.push(`请填写${meta.name}实际另收费用；不确定请改用整笔实际租号费`);
        else {
          complete = true;
          fee = manualFee;
        }
      } else if (price == null) {
        issues.push(`请填写${meta.name}单价`);
      } else if (!unit) {
        issues.push(`请选择${meta.name}单价单位（元或哈夫币）`);
      } else {
        priceCny = domain
          ? domain.itemPriceCny(price, unit, ratio)
          : unit === 'cny' ? price : ratio > 0 ? price / ratio : null;
        if (priceCny == null) issues.push('还差每元兑换比例，才能把哈夫币单价换成元');
        else {
          complete = true;
          fee = qty * priceCny;
        }
      }
    }
    return {
      name: meta.name,
      unit: meta.unit,
      qty,
      qtyFilled,
      qtyFilled: qty != null,
      price,
      priceUnit: unit,
      priceCny,
      treatment,
      assetOnly,
      included,
      manual,
      manualFee,
      fee,
      complete,
      issues
    };
  }

  function balanceBreakdown(segment) {
    const ratio = nonNegative(segment?.ratioCoinPerYuan);
    const startTotal = nonNegative(segment?.startTotal);
    const endTotal = nonNegative(segment?.endTotal);
    const startCash = nonNegative(segment?.startCashBalance);
    const endCash = nonNegative(segment?.endCashBalance);
    const issues = [];
    if (startCash == null) issues.push('还差开始哈夫币余额');
    if (endCash == null) issues.push('还差结束时的哈夫币余额');
    if (!(ratio > 0)) issues.push('还差每元兑换比例');
    if (startTotal != null && startCash != null && startCash > startTotal) issues.push('开始哈夫币余额高于总资产，请核对这两张截图');
    if (endTotal != null && endCash != null && endCash > endTotal) issues.push('结束哈夫币余额高于总资产，请核对这两张截图');

    const totalDelta = startTotal != null && endTotal != null ? startTotal - endTotal : null;
    const cashDelta = startCash != null && endCash != null ? startCash - endCash : null;
    const itemDelta = totalDelta != null && cashDelta != null ? totalDelta - cashDelta : null;
    const manualBillable = nonNegative(segment?.cashBillableCoins);
    const billableCoins = manualBillable != null
      ? manualBillable
      : cashDelta != null ? Math.max(0, cashDelta) : null;
    const billableSource = manualBillable != null ? 'manual' : billableCoins != null ? 'screenshot' : '';
    const cashIncrease = cashDelta != null && cashDelta < 0;
    const cashComplete = billableCoins != null && ratio > 0;
    const cashFee = cashComplete ? billableCoins / ratio : null;

    const suitMode = segment?.suitBillingMode === 'split' ? 'split' : 'suit';
    const helmet = suitMode === 'split' ? itemBalancePart(segment, 'helmet') : null;
    const armor = suitMode === 'split' ? itemBalancePart(segment, 'armor') : null;
    const suit = suitMode === 'split'
      ? {
          name: '六头＋六甲',
          unit: '件',
          qty: helmet.qty == null || armor.qty == null ? null : helmet.qty + armor.qty,
          qtyFilled: helmet.qtyFilled && armor.qtyFilled,
          price: null,
          priceUnit: '',
          priceCny: null,
          treatment: 'separate',
          assetOnly: helmet.assetOnly && armor.assetOnly,
          included: false,
          manual: false,
          manualFee: null,
          fee: helmet.fee == null || armor.fee == null ? null : helmet.fee + armor.fee,
          complete: helmet.complete && armor.complete,
          issues: [...helmet.issues, ...armor.issues],
          split: true
        }
      : itemBalancePart(segment, 'suit');
    const ammo = itemBalancePart(segment, 'ammo');
    issues.push(...suit.issues, ...ammo.issues);

    const assetIncrease = totalDelta != null && totalDelta < 0;
    const itemIncrease = itemDelta != null && itemDelta < 0;
    const itemIncreaseMessage = assetIncrease
      ? '总资产比开始时多，不能用差额判断消耗。请填写实际用掉的六套和 AW子弹数量。'
      : '';
    const cashIncreaseMessage = cashIncrease
      ? '哈夫币比开始时多，自动按 0 计；如实际有现金消耗，可填写应计费哈夫币。'
      : '';
    const complete = cashComplete && suit.complete && ammo.complete;
    const totalFee = complete ? cashFee + (suit.fee || 0) + (ammo.fee || 0) : null;
    const uniqueIssues = [...new Set(issues)];
    return {
      mode: 'balance-items',
      ruleVersion: 2,
      complete,
      cashComplete,
      cashFee,
      suit,
      helmet,
      armor,
      suitMode,
      ammo,
      suitFee: suit.fee,
      ammoFee: ammo.fee,
      itemsFee: complete ? (suit.fee || 0) + (ammo.fee || 0) : null,
      totalFee,
      suitMode,
      issues: uniqueIssues,
      estimateBlockedReason: uniqueIssues.find(issue => issue !== cashIncreaseMessage && issue !== itemIncreaseMessage) || '',
      ratio,
      startTotal,
      endTotal,
      startCash,
      endCash,
      totalDelta,
      cashDelta,
      itemDelta,
      assetIncrease,
      cashIncrease,
      itemIncrease,
      itemIncreaseMessage,
      cashIncreaseMessage,
      billableCoins,
      billableSource,
      manualBillable
    };
  }

  function balanceManualWarningsFromBreakdown(breakdown) {
    const warnings = [];
    if (breakdown.totalFee != null && breakdown.totalFee < 0) warnings.push('算出的租号费是负数，请核对填写的数字。');
    if (breakdown.startTotal != null && breakdown.endTotal != null && breakdown.endTotal > breakdown.startTotal) {
      warnings.push('结束总资产高于开始总资产，可能把开始和结束填反了。');
    }
    if (breakdown.startCash != null && breakdown.endCash != null && breakdown.endCash > breakdown.startCash) {
      warnings.push('结束哈夫币高于开始哈夫币，可能把开始和结束填反了。');
    }
    return [...new Set(warnings)];
  }

  function balanceManualWarnings(segment) {
    return balanceManualWarningsFromBreakdown(balanceBreakdown(segment));
  }

  function entryBalanceBreakdown(entry) {
    const parts = (entry?.segments || []).map(balanceBreakdown);
    const sumOrNull = key => {
      if (!parts.length) return null;
      const values = parts.map(part => part[key]);
      return values.every(value => value != null) ? values.reduce((sum, value) => sum + value, 0) : null;
    };
    return {
      mode: 'balance-items',
      ruleVersion: 2,
      parts,
      complete: parts.length > 0 && parts.every(part => part.complete),
      cashComplete: parts.length > 0 && parts.every(part => part.cashComplete),
      cashFee: sumOrNull('cashFee'),
      suitFee: sumOrNull('suitFee'),
      ammoFee: sumOrNull('ammoFee'),
      itemsFee: sumOrNull('itemsFee'),
      totalFee: sumOrNull('totalFee'),
      billableCoins: sumOrNull('billableCoins'),
      totalDelta: sumOrNull('totalDelta'),
      cashDelta: sumOrNull('cashDelta'),
      itemDelta: sumOrNull('itemDelta'),
      assetIncrease: parts.some(part => part.assetIncrease),
      cashIncrease: parts.some(part => part.cashIncrease),
      itemIncrease: parts.some(part => part.itemIncrease),
      itemIncreaseMessage: parts.find(part => part.itemIncreaseMessage)?.itemIncreaseMessage || '',
      cashIncreaseMessage: parts.find(part => part.cashIncreaseMessage)?.cashIncreaseMessage || '',
      estimateBlockedReason: parts.find(part => part.estimateBlockedReason)?.estimateBlockedReason || '',
      warnings: [...new Set(parts.flatMap(balanceManualWarningsFromBreakdown))]
    };
  }

  function timestamp(value) {
    const time = Date.parse(value || '');
    return Number.isFinite(time) ? time : null;
  }

  function segmentProblems(segment, mode = 'asset') {
    const issues = [];
    if (!segment) return ['这笔还没有账号段，请补截图或直接填写实际租号费'];
    if (mode === 'balance-manual') {
      const breakdown = balanceBreakdown(segment);
      issues.push(...breakdown.issues);
      return [...new Set(issues.filter(issue => !/总资产/.test(issue)))];
    }
    if (mode === 'balance-items') {
      for (const kind of SHOT_KINDS) {
        const shot = shotOf(segment, kind);
        if (!shot?.image && !shot?.cleared) issues.push(`还差${SHOT_DEFS[kind].label}截图`);
      }
      if (!segment.endedAt) {
        issues.push('还差收工后的截图');
        return [...new Set(issues)];
      }
      const breakdown = balanceBreakdown(segment);
      issues.push(...breakdown.issues);
      for (const kind of ['startCash', 'endCash']) {
        const shot = shotOf(segment, kind);
        if (shot && shot.value == null && shot.ocr && !shot.ocr.ok) {
          issues.push(`${SHOT_DEFS[kind].label}没读准。请看截图，把正确的数字填进去。`);
        }
        if (cashShotNeedsConfirmation(segment, kind)) {
          issues.push(`请确认${SHOT_DEFS[kind].label}里的哈夫币图标和数值`);
        }
      }
      const startAssetShot = shotOf(segment, 'startAsset');
      const endAssetShot = shotOf(segment, 'endAsset');
      const startTotalAt = timestamp(segment.startTotalAt || segment.startedAt);
      const endTotalAt = timestamp(segment.endTotalAt || segment.endedAt);
      if (startAssetShot?.captureSource === 'hotkey' && endAssetShot?.captureSource === 'hotkey' && startTotalAt != null && endTotalAt != null && endTotalAt < startTotalAt) issues.push('结束总资产截图早于开始截图，请按顺序重截');
      const startCashShot = shotOf(segment, 'startCash');
      const endCashShot = shotOf(segment, 'endCash');
      const startCashAt = timestamp(segment.startCashAt);
      const endCashAt = timestamp(segment.endCashAt);
      if (startCashShot?.captureSource === 'hotkey' && endCashShot?.captureSource === 'hotkey' && startCashAt != null && endCashAt != null && endCashAt < startCashAt) issues.push('结束哈夫币截图早于开始截图，请按顺序重截');
      return [...new Set(issues)];
    }
    if (mode === 'cash-items') {
      for (const kind of SHOT_KINDS) {
        const shot = shotOf(segment, kind);
        if (!shot?.image && !shot?.cleared) issues.push(`还差${SHOT_DEFS[kind].label}截图`);
      }
      if (!segment.endedAt) {
        issues.push('还差收工后的截图');
        return [...new Set(issues)];
      }
      const breakdown = cashBreakdown(segment);
      issues.push(...breakdown.issues);
      for (const kind of ['startCash', 'endCash']) {
        const shot = shotOf(segment, kind);
        if (shot && shot.value == null && shot.ocr && !shot.ocr.ok) {
          issues.push(`${SHOT_DEFS[kind].label}没读准。请看截图，把正确的数字填进去。`);
        }
        if (cashShotNeedsConfirmation(segment, kind)) {
          issues.push(`请确认${SHOT_DEFS[kind].label}里的哈夫币图标和数值`);
        }
      }
      const startAssetShot = shotOf(segment, 'startAsset');
      const endAssetShot = shotOf(segment, 'endAsset');
      const startTotalAt = timestamp(segment.startTotalAt || segment.startedAt);
      const endTotalAt = timestamp(segment.endTotalAt || segment.endedAt);
      if (startAssetShot?.captureSource === 'hotkey' && endAssetShot?.captureSource === 'hotkey' && startTotalAt != null && endTotalAt != null && endTotalAt < startTotalAt) issues.push('结束总资产截图早于开始截图，请按顺序重截');
      const startCashShot = shotOf(segment, 'startCash');
      const endCashShot = shotOf(segment, 'endCash');
      const startCashAt = timestamp(segment.startCashAt);
      const endCashAt = timestamp(segment.endCashAt);
      if (startCashShot?.captureSource === 'hotkey' && endCashShot?.captureSource === 'hotkey' && startCashAt != null && endCashAt != null && endCashAt < startCashAt) issues.push('结束哈夫币截图早于开始截图，请按顺序重截');
      return [...new Set(issues)];
    }
    if (segment.startTotal == null) issues.push('还差开始总资产');
    if (!segment.endedAt) {
      issues.push('还差收工后的截图');
      return issues;
    }
    if (segment.endTotal == null) issues.push('还差结束总资产');
    if (segment.startTotal != null && segment.endTotal != null && segment.endTotal > segment.startTotal) issues.push('结束总资产比开始时多，请填写实际租号费');
    if (!(segment.ratioCoinPerYuan > 0)) issues.push('还差每元兑换比例');
    return issues;
  }

  function estimateSegment(segment, mode = 'asset') {
    if (!segment) return null;
    mode = billingModeForSegment({ rentalMode: mode }, segment);
    if (BALANCE_MODES.includes(mode)) {
      const breakdown = balanceBreakdown(segment);
      return breakdown.complete ? breakdown.totalFee : null;
    }
    if (mode === 'cash-items') {
      const breakdown = cashBreakdown(segment);
      return breakdown.complete ? breakdown.totalFee : null;
    }
    if (segment.startTotal == null || segment.endTotal == null || !(segment.ratioCoinPerYuan > 0)) return null;
    if (segment.endTotal > segment.startTotal) return null;
    return (segment.startTotal - segment.endTotal) / segment.ratioCoinPerYuan;
  }

  function estimateMode(entry) {
    return entry?.rentalMode === 'cash-items'
      ? 'cash-items'
      : BALANCE_MODES.includes(entry?.rentalMode)
        ? entry.rentalMode
        : 'asset';
  }

  function entryEstimate(entry) {
    if (!entry || !entry.segments.length) return null;
    const mode = estimateMode(entry);
    const values = entry.segments.map(segment => estimateSegment(segment, billingModeForSegment(entry, segment)));
    if (values.some(value => value == null)) return null;
    return values.reduce((sum, value) => sum + value, 0);
  }

  function entryCashBreakdown(entry) {
    const parts = (entry?.segments || []).map(cashBreakdown);
    const complete = parts.length > 0 && parts.every(part => part.complete);
    const dataComplete = parts.length > 0 && parts.every(part => part.dataComplete);
    const sumOrNull = key => {
      if (!parts.length) return null;
      const values = parts.map(part => part[key]);
      return values.every(value => value != null) ? values.reduce((sum, value) => sum + value, 0) : null;
    };
    return {
      complete,
      dataComplete,
      estimateBlockedReason: parts.find(part => part.estimateBlockedReason)?.estimateBlockedReason || '',
      parts,
      cashCoins: sumOrNull('cashDelta'),
      itemCoins: sumOrNull('itemDelta'),
      totalCoins: sumOrNull('totalDelta'),
      cashFee: parts.reduce((sum, part) => sum + (part.cashFee || 0), 0),
      itemFee: parts.reduce((sum, part) => sum + (part.itemFee || 0), 0),
      totalFee: parts.reduce((sum, part) => sum + (part.totalFee || 0), 0)
    };
  }

  function entryRentalFee(entry) {
    if (!entry) return null;
    if (entry.rentalMode === 'none') return 0;
    if (entry.rentalMode === 'manual') return entry.actualRentalFee;
    if (entry.actualRentalFee != null) return entry.actualRentalFee;
    return entryEstimate(entry);
  }

  function quickRentalBooking(state, entry, legacy = false) {
    const segments = entry.segments?.length ? entry.segments : [null];
    const parts = segments.map(segment => ({
      leaseId: segment?.rentalLeaseId || entry.rentalLeaseId || '',
      amount: entry.rentalMode === 'none'
        ? 0
        : billingModeForSegment(entry, segment) === 'manual' && entry.actualRentalFee == null
          ? null
          : estimateSegment(segment, billingModeForSegment(entry, segment))
    }));
    // A quick settlement opened from a detailed order must keep that order's
    // segment weights, including equipment charges not present in its quick form.
    const linkedOrder = entry.orderId && state?.orders?.find(order => order.id === entry.orderId);
    if (linkedOrder && entry.rentalMode === 'manual') {
      const orderParts = domain.orderRentalBooking(state, linkedOrder).parts;
      for (const [index, segment] of segments.entries()) {
        const sourceIndex = (linkedOrder.segments || []).findIndex(item => item.id === segment?.id);
        if (sourceIndex >= 0 && orderParts[sourceIndex]?.leaseId === parts[index].leaseId) {
          parts[index].amount = orderParts[sourceIndex].amount;
        }
      }
    }
    const actual = entry.rentalMode === 'none' ? null : nonNegative(entry.actualRentalFee);
    const booking = domain.rentalBooking(state, entry, parts, actual, legacy ? 'quick' : '');
    if (legacy && entry.rentalLeaseId && state.rentalLeases?.some(lease =>
      lease.id === entry.rentalLeaseId && lease.settlementMode === 'whole')) {
      booking.bookedCost = 0;
      for (const part of booking.parts) part.bookedCost = 0;
    }
    return booking;
  }

  function clearFeeOverride(entry) {
    if (!entry) return entry;
    const next = clone(entry);
    next.actualRentalFee = null;
    return next;
  }

  function entryNet(entry) {
    if (!entry || entry.income == null) return null;
    const fee = entry.status === 'confirmed' && entry.rentalBooking ? entry.rentalBooking.bookedCost : entryRentalFee(entry);
    if (fee == null) return null;
    return domain.commissionBreakdown(entry.income, entry.commissionRate, fee, entry.otherExpenses, entry.splitCount).net;
  }

  function setItemCashRule(entry, rule) {
    const next = clone(entry);
    const itemCashRule = rule === 'asset-only' ? 'asset-only' : '';
    for (const segment of next.segments || []) segment.itemCashRule = itemCashRule;
    return next;
  }

  function rentalFeeIssues(entry, state) {
    const issues = [];
    if (!entry.billingOption || entry.billingOption === 'unset') issues.push('请选择这次号钱怎么算');
    let checkedEntry = entry;
    let wholeIndexes = new Set();
    if (state) {
      const { parts } = quickRentalBooking(state, entry);
      if (parts.length && parts.every(part => part.settledMode === 'whole')) return issues;
      wholeIndexes = new Set(parts
        .map((part, index) => part.settledMode === 'whole' ? index : -1)
        .filter(index => index >= 0));
    }
    if (checkedEntry.rentalMode === 'manual' && checkedEntry.actualRentalFee == null) {
      issues.push('还差实际租号费；没有就填 0');
    }
    const segments = checkedEntry.segments || [];
    const modes = [...new Set((segments.length ? segments : [null])
      .map(segment => billingModeForSegment(checkedEntry, segment)))];
    for (const mode of modes) {
      if (mode === 'none' || mode === 'manual' || checkedEntry.actualRentalFee != null) continue;
      const matching = segments.filter((segment, index) =>
        !wholeIndexes.has(index) && billingModeForSegment(checkedEntry, segment) === mode
      );
      if (!matching.length) {
        if (mode === 'asset') issues.push('这笔还没有截图。请补开始和结束截图，或直接填写实际租号费');
        if (mode === 'cash-items') issues.push('这笔旧账还没有截图。请补截图，或直接填写实际租号费');
        if (mode === 'balance-items') issues.push('这笔还没有四张截图。请补截图，或直接填写实际租号费');
        if (mode === 'balance-manual') issues.push('这笔还没有账号段，请添加一个再填写资产和哈夫币');
        continue;
      }
      for (const segment of matching) {
        const problems = segmentProblems(segment, mode);
        for (const problem of problems) issues.push(`账号段“${segment.accountLabel || '未命名'}”：${problem}`);
      }
    }
    return [...new Set(issues)];
  }

  function entryIssues(entry, state) {
    const issues = rentalFeeIssues(entry, state);
    if (entry.income == null) issues.push('还差这次收入；没有收入也请填 0');
    if (entry.otherExpenses == null || entry.otherExpenses < 0) issues.push('其他支出没填对，请填 0 或正数');
    return issues;
  }

  function touch(entry, now) {
    entry.updatedAt = now;
    if (entry.status !== 'confirmed') {
      entry.status = entry.segments.some(segment => segment.endedAt) ? 'review' : 'draft';
      entry.confirmedAt = null;
      entry.net = null;
    }
    return entry;
  }

  function findEntry(state, id) {
    return (state.quickEntries || []).find(entry => entry.id === id) || null;
  }

  function openSegment(state) {
    for (const entry of state.quickEntries || []) {
      if (entry.status === 'confirmed') continue;
      const segment = (entry.segments || []).find(item => !item.endedAt);
      if (segment) return { entry, segment };
    }
    return null;
  }

  function hasCashStart(segment) {
    return Boolean(segment && (segment.startCashShot || segment.startCashBalance != null || segment.startCashOcr));
  }

  function resolveCashTarget(state, kind) {
    if (kind !== 'startCash' && kind !== 'endCash') throw new Error('未知截图类型');
    const label = kind === 'startCash' ? '开始哈夫币' : '结束哈夫币';
    const pointer = state?.quickActiveSegment;
    if (pointer && typeof pointer === 'object' && pointer.entryId && pointer.segmentId) {
      const entry = findEntry(state, pointer.entryId);
      const segment = entry?.segments?.find(item => item.id === pointer.segmentId);
      if (!entry || !segment || entry.status === 'confirmed') {
        throw new Error('当前账号段已变化或已确认，不能自动绑定；请先在轻场核对');
      }
      if (kind === 'startCash') {
        if (segment.endedAt) throw new Error('当前账号段已结束；请先开始下一个账号，再保存开始哈夫币余额');
        if (shotOf(segment, kind)?.image) throw new Error(`本段已经有${label}截图；请先在当前窗口手动替换`);
      } else {
        if (shotOf(segment, kind)?.image) throw new Error(`本段已经有${label}截图；请先在当前窗口手动替换`);
        if (!hasCashStart(segment)) throw new Error('当前账号段还没有开始哈夫币截图；请先补开始哈夫币，避免只保存结束图');
      }
      return { entry, segment, fromPointer: true };
    }
    const entries = (state.quickEntries || []).filter(entry => entry.status !== 'confirmed');
    const candidates = [];
    for (const entry of entries) {
      for (const segment of entry.segments || []) {
        if (kind === 'startCash') {
          if (!segment.endedAt) candidates.push({ entry, segment });
        } else if (hasCashStart(segment) && !shotOf(segment, kind)?.image) {
          candidates.push({ entry, segment });
        }
      }
    }
    if (!candidates.length) {
      throw new Error(kind === 'startCash' ? '没有进行中的账号段；请先保存开始总资产' : '找不到可保存结束哈夫币的账号段；请先在轻场核对截图');
    }
    if (candidates.length > 1) throw new Error('截图对应多个账号段，不能确定存到哪一段。请先在轻场核对。');
    const target = candidates[0];
    if (shotOf(target.segment, kind)?.image) throw new Error(`本段已经有${label}截图；请先在当前窗口手动替换`);
    return { ...target, fromPointer: false };
  }

  function segmentReviewReason(segment, mode = 'asset') {
    if (mode === 'balance-manual') {
      return segmentProblems(segment, 'balance-manual')[0] || '';
    }
    if (!segment || !segment.endedAt) return '还差收工后的截图';
    if (mode === 'asset' && (segment.startTotal == null || segment.endTotal == null)) {
      const ocrReason = segment.startOcr?.reason || segment.endOcr?.reason;
      if (ocrReason) return '总资产没读准。请看截图，把正确的数字填进去。';
    }
    const problems = segmentProblems(segment, mode);
    if (problems.length) return problems.slice(0, 2).join('；');
    if (mode === 'asset') {
      if (!(segment.ratioCoinPerYuan > 0)) return '还差每元兑换比例，才能估算租号费';
    }
    return '';
  }

  function startSegment(state, capture, options = {}) {
    const open = openSegment(state);
    if (open) throw new Error('上一段还没有结束截图，请先按结束截图，再换号开始下一段');
    if (!capture || typeof capture.dataUrl !== 'string' || !capture.dataUrl.startsWith('data:image/')) {
      throw new Error('截图无效，未保存资产记录');
    }
    const now = options.now || new Date().toISOString();
    const idFactory = options.idFactory || makeId;
    const source = capture.source || options.source || 'hotkey';
    const next = clone(state);
    let entry = (next.quickEntries || []).find(item => item.status !== 'confirmed' && item.segments.length);
    const newEntry = !entry;
    if (!entry) {
      entry = emptyEntry(now, idFactory);
      const quick = next.settings?.quick || defaultQuickSettings();
      const option = BILLING_OPTIONS.includes(quick.defaultBillingOption)
        ? quick.defaultBillingOption
        : storedBillingOption(quick.defaultBillingMode);
      entry.billingOption = option;
      entry.fillMethod = FILL_METHODS.includes(quick.defaultFillMethod)
        ? quick.defaultFillMethod
        : fillMethodForMode(quick.defaultBillingMode);
      entry.rentalMode = modeForBilling(entry.billingOption, entry.fillMethod)
        || (VALID_MODES.includes(quick.defaultBillingMode) ? quick.defaultBillingMode : '');
      entry.commissionRate = domain.normalizeCommissionRate(quick.defaultCommissionRate) ?? 0;
      entry.splitCount = domain.normalizeSplitCount(quick.defaultSplitCount);
      next.quickEntries.unshift(entry);
    }
    const quick = next.settings?.quick || defaultQuickSettings();
    const defaultSuitPrice = nonNegative(quick.defaultSuitPrice);
    const defaultHelmetPrice = nonNegative(quick.defaultHelmetPrice);
    const defaultArmorPrice = nonNegative(quick.defaultArmorPrice);
    const defaultAmmoPrice = nonNegative(quick.defaultAmmoPrice);
    const assetOnlyRule = entry.rentalMode === 'balance-items'
      && (newEntry || entry.segments.every(segment => segment.itemCashRule === 'asset-only'));
    const segment = normalizeSegment({
      id: idFactory(),
      startedAt: now,
      startTotalAt: now,
      ratioCoinPerYuan: quick.defaultCoinPerYuan > 0 ? quick.defaultCoinPerYuan : null,
      itemCashRule: assetOnlyRule ? 'asset-only' : '',
      suitCashTreatment: assetOnlyRule ? 'separate' : '',
      ammoCashTreatment: assetOnlyRule ? 'separate' : '',
      suitPrice: defaultSuitPrice,
      suitPriceUnit: defaultSuitPrice != null ? normalizePriceUnit(quick.defaultSuitPriceUnit) : '',
      suitBillingMode: quick.defaultSuitBillingMode === 'split' ? 'split' : 'suit',
      helmetPrice: defaultHelmetPrice,
      helmetPriceUnit: defaultHelmetPrice != null ? normalizePriceUnit(quick.defaultHelmetPriceUnit) : '',
      armorPrice: defaultArmorPrice,
      armorPriceUnit: defaultArmorPrice != null ? normalizePriceUnit(quick.defaultArmorPriceUnit) : '',
      ammoPrice: defaultAmmoPrice,
      ammoPriceUnit: defaultAmmoPrice != null ? normalizePriceUnit(quick.defaultAmmoPriceUnit) : '',
      capturedWidth: capture.width,
      capturedHeight: capture.height
    }, now, idFactory);
    setShot(segment, 'startAsset', { ...capture, at: now, source }, { now, source });
    segment.estimatedFee = estimateSegment(segment, entry.rentalMode);
    segment.reviewReason = tracksReview(entry.rentalMode) ? segmentReviewReason(segment, entry.rentalMode) : '';
    entry.segments.push(segment);
    next.quickActiveSegment = { entryId: entry.id, segmentId: segment.id, at: now };
    touch(entry, now);
    entry.updatedAt = now;
    return { state: next, entry: findEntry(next, entry.id), segment };
  }

  function finishSegment(state, capture, options = {}) {
    const open = openSegment(state);
    if (!open) throw new Error('还没有开始截图，请先在游戏内按开始截图');
    if (!capture || typeof capture.dataUrl !== 'string' || !capture.dataUrl.startsWith('data:image/')) {
      throw new Error('截图无效，未保存结束资产');
    }
    const now = options.now || new Date().toISOString();
    const source = capture.source || options.source || 'hotkey';
    const next = clone(state);
    const entry = findEntry(next, open.entry.id);
    const segment = entry.segments.find(item => item.id === open.segment.id);
    segment.endedAt = now;
    segment.endTotalAt = now;
    setShot(segment, 'endAsset', { ...capture, at: now, source }, { now, source });
    segment.capturedWidth = capture.width || segment.capturedWidth;
    segment.capturedHeight = capture.height || segment.capturedHeight;
    segment.estimatedFee = estimateSegment(segment, entry.rentalMode);
    segment.reviewReason = tracksReview(entry.rentalMode) ? segmentReviewReason(segment, entry.rentalMode) : '';
    next.quickActiveSegment = { entryId: entry.id, segmentId: segment.id, at: now };
    touch(entry, now);
    return { state: next, entry: findEntry(next, entry.id), segment };
  }

  function attachShot(state, input = {}, options = {}) {
    const now = options.now || input.now || new Date().toISOString();
    const kind = input.kind;
    if (!SHOT_DEFS[kind]) throw new Error('未知截图类型');
    const next = clone(state);
    let entry = null;
    let segment = null;
    if (input.entryId) {
      entry = findEntry(next, input.entryId);
      if (!entry) throw new Error('找不到要补充截图的记录');
      segment = input.segmentId
        ? entry.segments.find(item => item.id === input.segmentId)
        : entry.segments.find(item => !item.endedAt) || entry.segments[entry.segments.length - 1];
    } else {
      const open = openSegment(next);
      if (!open) throw new Error('还没有开始截图，请先按开始截图');
      entry = open.entry;
      segment = open.segment;
    }
    if (!segment) throw new Error('目标账号段已变化，请重新打开记录后再补图');
    if (input.segmentId && segment.id !== input.segmentId) throw new Error('目标账号段已变化，请重新打开记录后再补图');
    if (entry.status === 'confirmed' && options.allowConfirmed !== true) throw new Error('已确认记录不能直接补图，请先更正记录');
    const existing = shotOf(segment, kind);
    if (!options.replace && existing?.image) throw new Error(`本段已经有${SHOT_DEFS[kind].label}截图；请先在当前窗口手动替换`);
    const source = input.source || options.source || 'import';
    const capture = { ...(input.capture || {}), source, at: input.capture?.at || now };
    setShot(segment, kind, capture, { now, source });
    if (kind === 'startAsset' && !segment.startedAt) segment.startedAt = capture.at;
    if (kind === 'endAsset' && !segment.endedAt) segment.endedAt = capture.at;
    segment.estimatedFee = estimateSegment(segment, entry.rentalMode);
    segment.reviewReason = tracksReview(entry.rentalMode) ? segmentReviewReason(segment, entry.rentalMode) : '';
    touch(entry, now);
    return { state: next, entry: findEntry(next, entry.id), segment: entry.segments.find(item => item.id === segment.id) };
  }

  function clearShotFields(segment, kind) {
    const def = SHOT_DEFS[kind];
    if (!def) throw new Error('未知截图类型');
    segment[def.image] = '';
    segment[def.thumb] = '';
    segment[def.detail] = '';
    segment[def.file] = null;
    segment[def.thumbFile] = null;
    segment[def.detailFile] = null;
    segment[def.cleared] = false;
    segment[def.ocr] = null;
    segment[def.value] = null;
    segment[def.manual] = null;
    if (def.manual === 'startTotalManual') segment.startTotalText = '';
    if (def.manual === 'endTotalManual') segment.endTotalText = '';
    if (def.manual === 'startCashManual') segment.startCashText = '';
    if (def.manual === 'endCashManual') segment.endCashText = '';
    segment[def.at] = null;
    segment[def.source] = '';
    if (def.verified) {
      segment[def.verified] = false;
      segment[def.verifiedValue] = null;
      segment[def.verifiedAt] = null;
    }
    return segment;
  }

  function refreshEntrySegment(entry, segment, now) {
    segment.estimatedFee = estimateSegment(segment, entry.rentalMode);
    segment.reviewReason = tracksReview(entry.rentalMode) ? segmentReviewReason(segment, entry.rentalMode) : '';
    touch(entry, now);
    return entry;
  }

  function deleteShotFromEntry(entry, segmentId, kind, options = {}) {
    if (!entry) throw new Error('找不到要修改的快速记账');
    if (entry.status === 'confirmed' && options.allowConfirmed !== true) throw new Error('已确认记录不能直接删图，请先进入更正');
    const next = clone(entry);
    const segment = (next.segments || []).find(item => item.id === segmentId);
    if (!segment) throw new Error('目标账号段已变化，请重新打开记录');
    clearShotFields(segment, kind);
    refreshEntrySegment(next, segment, options.now || new Date().toISOString());
    return next;
  }

  function replaceShotOnEntry(entry, segmentId, kind, capture, options = {}) {
    if (!entry) throw new Error('找不到要修改的快速记账');
    if (entry.status === 'confirmed' && options.allowConfirmed !== true) throw new Error('已确认记录不能直接重拍，请先进入更正');
    const next = clone(entry);
    const segment = (next.segments || []).find(item => item.id === segmentId);
    if (!segment) throw new Error('目标账号段已变化，请重新打开记录');
    const now = options.now || new Date().toISOString();
    const existing = shotOf(segment, kind);
    if (existing?.image && options.replace !== true) throw new Error(`本段已有${SHOT_DEFS[kind].label}截图；请使用重拍`);
    setShot(segment, kind, { ...capture, at: capture?.at || now }, { now, source: capture?.source || 'hotkey' });
    if (kind === 'startAsset' && !segment.startedAt) segment.startedAt = capture?.at || now;
    if (kind === 'endAsset' && !segment.endedAt) segment.endedAt = capture?.at || now;
    refreshEntrySegment(next, segment, now);
    return next;
  }

  function deleteShot(state, input = {}, options = {}) {
    const next = clone(state);
    const entry = findEntry(next, input.entryId);
    if (!entry) throw new Error('找不到要修改的快速记账');
    if (entry.status === 'confirmed' && options.allowConfirmed !== true) throw new Error('已确认记录不能直接删图，请先进入更正');
    const updated = deleteShotFromEntry(entry, input.segmentId, input.kind, { ...options, allowConfirmed: true });
    next.quickEntries = next.quickEntries.map(item => item.id === updated.id ? updated : item);
    return { state: next, entry: updated };
  }

  function deleteSegmentFromEntry(entry, segmentId, options = {}) {
    if (!entry) throw new Error('找不到要修改的快速记账');
    if (entry.status === 'confirmed' && options.allowConfirmed !== true) throw new Error('已确认记录不能直接删除账号段，请先进入更正');
    const next = clone(entry);
    const before = (next.segments || []).length;
    next.segments = (next.segments || []).filter(segment => segment.id !== segmentId);
    if (next.segments.length === before) throw new Error('目标账号段已变化，请重新打开记录');
    touch(next, options.now || new Date().toISOString());
    return next;
  }

  function deleteSegment(state, input = {}, options = {}) {
    const next = clone(state);
    const entry = findEntry(next, input.entryId);
    if (!entry) throw new Error('找不到要修改的快速记账');
    if (entry.status === 'confirmed' && options.allowConfirmed !== true) throw new Error('已确认记录不能直接删除账号段，请先进入更正');
    const updated = deleteSegmentFromEntry(entry, input.segmentId, { ...options, allowConfirmed: true });
    next.quickEntries = next.quickEntries.map(item => item.id === updated.id ? updated : item);
    if (next.quickActiveSegment?.entryId === entry.id && next.quickActiveSegment.segmentId === input.segmentId) delete next.quickActiveSegment;
    return { state: next, entry: updated };
  }

  function saveEntry(state, entryId, input = {}, options = {}) {
    const now = options.now || new Date().toISOString();
    const idFactory = options.idFactory || makeId;
    const next = clone(state);
    let entry = findEntry(next, entryId);
    if (!entry) {
      entry = emptyEntry(now, () => String(entryId || idFactory()));
      next.quickEntries.unshift(entry);
    }
    if (!entry.orderId && input.orderId && next.orders?.some(order => order.id === input.orderId)) {
      entry.orderId = input.orderId;
      const order = next.orders.find(order => order.id === input.orderId);
      if (order.rentalBooking) entry.rentalBooking = clone(order.rentalBooking);
    }
    const wasConfirmed = entry.status === 'confirmed';
    if (wasConfirmed && !options.confirm) throw new Error('已确认记录不能存为草稿；请直接保存修改。');
    const previousConfirmedAt = entry.confirmedAt || '';
    const previousAccountingDate = entry.accountingDate || '';
    entry.income = input.income === '' || input.income == null ? null : nonNegative(input.income);
    entry.commissionRate = domain.normalizeCommissionRate(input.commissionRate);
    if (entry.commissionRate == null) throw new Error('俱乐部抽成应为 0 到 100，最多保留 1 位小数');
    entry.splitCount = domain.normalizeSplitCount(input.splitCount ?? entry.splitCount);
    entry.rentalMode = VALID_MODES.includes(input.rentalMode) ? input.rentalMode : entry.rentalMode;
    entry.billingOption = BILLING_OPTIONS.includes(input.billingOption)
      ? input.billingOption
      : billingOptionForMode(entry.rentalMode);
    entry.fillMethod = FILL_METHODS.includes(input.fillMethod)
      ? input.fillMethod
      : fillMethodForMode(entry.rentalMode);
    entry.rentalLeaseId = String(input.rentalLeaseId ?? entry.rentalLeaseId ?? '').slice(0, 120);
    entry.workdayId = String(input.workdayId ?? entry.workdayId ?? '').slice(0, 120);
    if (input.linearFlow === true) entry.linearFlow = true;
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(input.accountingDate || ''))) {
      entry.accountingDate = input.accountingDate;
    }
    entry.billingRuleVersion = BALANCE_MODES.includes(entry.rentalMode) ? 2 : (entry.billingRuleVersion === 2 ? 1 : (entry.billingRuleVersion || 1));
    entry.actualRentalFee = input.actualRentalFee === '' || input.actualRentalFee == null ? null : nonNegative(input.actualRentalFee);
    entry.otherExpenses = input.otherExpenses === '' || input.otherExpenses == null ? 0 : nonNegative(input.otherExpenses);
    entry.note = String(input.note || '').slice(0, 500);
    entry.segments = Array.isArray(input.segments) ? input.segments.map((segment, index) => normalizeSegment({
      ...(entry.segments.find(item => item.id === segment.id) || entry.segments[index] || {}),
      ...segment,
      billingMode: segment.billingMode || entry.rentalMode,
      ...(entry.rentalLeaseId ? { rentalLeaseId: segment.rentalLeaseId || entry.rentalLeaseId } : {})
    }, now, idFactory)) : entry.segments;
    if (next.quickActiveSegment?.entryId === entry.id && !entry.segments.some(segment => segment.id === next.quickActiveSegment.segmentId)) delete next.quickActiveSegment;
    for (const segment of entry.segments) {
      const mode = billingModeForSegment(entry, segment);
      segment.estimatedFee = estimateSegment(segment, mode);
      segment.reviewReason = tracksReview(mode) ? segmentReviewReason(segment, mode) : '';
    }
    if (entry.segments.some(segment => BALANCE_MODES.includes(billingModeForSegment(entry, segment)))) {
      entry.billingRuleVersion = 2;
    }
    entry.updatedAt = now;
    if (options.confirm) {
      const issues = entryIssues(entry, next);
      if (issues.length) throw new Error(issues[0]);
      if (wasConfirmed) {
        entry.confirmedAt = previousConfirmedAt || now;
        entry.accountingDate = previousAccountingDate || dayKey(previousConfirmedAt || now);
      } else {
        const workdayBusinessDate = (next.workdays || [])
          .find(workday => String(workday?.id || '') === String(entry.workdayId || ''))?.businessDate || '';
        const requestedDate = /^\d{4}-\d{2}-\d{2}$/.test(String(input.accountingDate || entry.accountingDate || workdayBusinessDate || ''))
          ? (input.accountingDate || entry.accountingDate || workdayBusinessDate)
          : '';
        entry.confirmedAt = now;
        entry.accountingDate = requestedDate || dayKey(now);
      }
      entry.status = 'confirmed';
      entry.rentalBooking = quickRentalBooking(next, entry);
      entry.net = domain.commissionBreakdown(entry.income, entry.commissionRate, entry.rentalBooking.bookedCost, entry.otherExpenses, entry.splitCount).net;
      if (next.quickActiveSegment?.entryId === entry.id) delete next.quickActiveSegment;
    } else {
      entry.status = entry.segments.some(segment => segment.endedAt) ? 'review' : 'draft';
      entry.confirmedAt = null;
      entry.net = null;
    }
    return { state: next, entry: findEntry(next, entry.id) };
  }

  function deleteEntry(state, entryId) {
    const next = clone(state);
    next.quickEntries = (next.quickEntries || []).filter(entry => entry.id !== entryId);
    if (next.quickActiveSegment?.entryId === entryId) delete next.quickActiveSegment;
    return next;
  }

  function dataUrlBytes(value) {
    if (typeof value !== 'string' || !value.startsWith('data:image/')) return 0;
    const comma = value.indexOf(',');
    if (comma < 0) return 0;
    const payload = value.slice(comma + 1);
    const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0;
    return Math.max(0, Math.floor(payload.length * 3 / 4) - padding);
  }

  function shotAttachmentBytes(segment, def) {
    const files = [
      attachmentValue(segment?.[def.file]),
      attachmentValue(segment?.[def.thumbFile]),
      attachmentValue(segment?.[def.detailFile])
    ].filter(Boolean);
    const filePaths = new Set(files.map(file => file.path.toLowerCase()));
    const fileBytes = files.reduce((total, file, index) =>
      files.findIndex(item => item.path.toLowerCase() === file.path.toLowerCase()) === index ? total + file.bytes : total, 0);
    return dataUrlBytes(segment?.[def.image])
      + dataUrlBytes(segment?.[def.thumb])
      + dataUrlBytes(segment?.[def.detail])
      + (filePaths.size ? fileBytes : 0);
  }

  function shotHasImage(segment, kind) {
    const def = SHOT_DEFS[kind];
    if (!def || !segment) return false;
    const files = shotAttachments(segment, kind);
    return Boolean(files?.image || segment[def.image] || segment[def.thumb] || segment[def.detail]);
  }

  function screenshotFileRefs(segment, kind) {
    const files = shotAttachments(segment, kind);
    if (!files) return [];
    const result = [];
    const seen = new Set();
    for (const file of [files.image, files.thumb, files.detail].filter(Boolean)) {
      const key = file.path.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(file);
    }
    return result;
  }

  function confirmedScreenshotAttachments(state) {
    const result = [];
    for (const entry of state?.quickEntries || []) {
      if (entry.status !== 'confirmed') continue;
      for (const segment of entry.segments || []) {
        for (const kind of SHOT_KINDS) {
          const def = SHOT_DEFS[kind];
          if (!shotHasImage(segment, kind)) continue;
          result.push({
            entryId: entry.id,
            segmentId: segment.id,
            kind,
            files: screenshotFileRefs(segment, kind),
            inlineBytes: dataUrlBytes(segment?.[def.image]) + dataUrlBytes(segment?.[def.thumb]) + dataUrlBytes(segment?.[def.detail]),
            at: segment?.[def.at] || segment?.endedAt || entry.confirmedAt || entry.updatedAt || entry.createdAt || ''
          });
        }
      }
    }
    return result;
  }

  function screenshotStorageStats(state) {
    const stats = { totalImages: 0, confirmedImages: 0, pendingImages: 0, totalBytes: 0, confirmedBytes: 0, pendingBytes: 0, confirmedEntries: 0, pendingEntries: 0 };
    for (const entry of state?.quickEntries || []) {
      const confirmed = entry.status === 'confirmed';
      let entryHasImage = false;
      for (const segment of entry.segments || []) {
        for (const kind of SHOT_KINDS) {
          const def = SHOT_DEFS[kind];
          if (!shotHasImage(segment, kind)) continue;
          const bytes = shotAttachmentBytes(segment, def);
          stats.totalImages += 1;
          stats.totalBytes += bytes;
          entryHasImage = true;
          if (confirmed) {
            stats.confirmedImages += 1;
            stats.confirmedBytes += bytes;
          } else {
            stats.pendingImages += 1;
            stats.pendingBytes += bytes;
          }
        }
      }
      if (entryHasImage) {
        if (confirmed) stats.confirmedEntries += 1;
        else stats.pendingEntries += 1;
      }
    }
    return stats;
  }

  function clearConfirmedScreenshotImages(state) {
    const next = clone(state);
    let removedImages = 0;
    let releasedBytes = 0;
    let affectedEntries = 0;
    const removedFiles = [];
    for (const entry of next.quickEntries || []) {
      if (entry.status !== 'confirmed') continue;
      let changed = false;
      for (const segment of entry.segments || []) {
        for (const kind of SHOT_KINDS) {
          const def = SHOT_DEFS[kind];
          const files = screenshotFileRefs(segment, kind);
          if (!shotHasImage(segment, kind)) continue;
          releasedBytes += shotAttachmentBytes(segment, def);
          removedImages += 1;
          segment[def.image] = '';
          segment[def.thumb] = '';
          segment[def.detail] = '';
          segment[def.file] = null;
          segment[def.thumbFile] = null;
          segment[def.detailFile] = null;
          if (files.length) removedFiles.push(...files);
          segment[def.cleared] = true;
          changed = true;
        }
      }
      if (changed) affectedEntries += 1;
    }
    return { state: next, removedImages, releasedBytes, affectedEntries, removedFiles };
  }

  function dayKey(date) {
    const value = date instanceof Date ? date : new Date(date || Date.now());
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  }

  function segmentPending(segment, mode) {
    mode = billingModeForSegment({ rentalMode: mode }, segment);
    if (mode === 'balance-manual') return segmentProblems(segment, 'balance-manual').length > 0;
    if (mode === 'balance-items') {
      if (!segment.endedAt) return true;
      return segmentProblems(segment, 'balance-items').length > 0;
    }
    if (mode === 'cash-items') {
      if (!segment.endedAt) return true;
      return segmentProblems(segment, 'cash-items').length > 0;
    }
    if (!segment.endShot) return true;
    return segment.startTotal == null || segment.endTotal == null || segment.endTotal > segment.startTotal;
  }

  function accountingLedgerApi() {
    if (root?.QingchangAccountingLedger) return root.QingchangAccountingLedger;
    if (typeof require === 'function') return require('./accounting-ledger.js');
    return null;
  }

  function workdayStatsApi() {
    if (root?.QingchangWorkdayStats) return root.QingchangWorkdayStats;
    if (typeof require === 'function') return require('./workday-stats-model.js');
    return null;
  }

  function leaseIsActive(lease) {
    return Boolean(lease && !lease.returnedAt && !lease.archivedAt);
  }

  function inferredLeaseBillingMode(lease) {
    const candidates = [lease?.billingMode, lease?.rentalMode, lease?.defaultBillingMode];
    for (const candidate of candidates) {
      if (VALID_MODES.includes(candidate)) return candidate;
      if (candidate === 'coin' || candidate === 'pure-coin') return 'balance-manual';
      if (candidate === 'actual') return 'manual';
    }
    if (Number(lease?.defaultCoinPerYuan) > 0 || lease?.initialHaufcoin != null) return 'balance-manual';
    if (lease?.initialTotalAsset != null) return 'asset';
    return 'balance-manual';
  }

  function latestLeaseForQuickEntries(state, activeIds) {
    const entries = [...(state?.quickEntries || [])]
      .filter(entry => entry && !entry.sample)
      .sort((a, b) =>
        Date.parse(b.updatedAt || b.confirmedAt || b.createdAt || 0) -
        Date.parse(a.updatedAt || a.confirmedAt || a.createdAt || 0)
      );
    for (const entry of entries) {
      const ids = [...new Set([
        ...(entry.segments || []).map(segment => segment?.rentalLeaseId).filter(Boolean),
        entry.rentalLeaseId
      ].filter(Boolean))];
      for (let index = ids.length - 1; index >= 0; index -= 1) {
        if (activeIds.has(ids[index])) return ids[index];
      }
    }
    return '';
  }

  function preferredActiveLease(state) {
    const active = (state?.rentalLeases || []).filter(leaseIsActive);
    if (!active.length) {
      return { lease: null, balance: null, billingMode: 'none', cashRate: null, lowBalance: false };
    }
    const activeIds = new Set(active.map(lease => lease.id));
    const recentId = latestLeaseForQuickEntries(state, activeIds);
    const recent = recentId ? active.find(lease => lease.id === recentId) : null;
    const lease = recent || [...active].sort((a, b) =>
      Date.parse(b.createdAt || b.updatedAt || 0) - Date.parse(a.createdAt || a.updatedAt || 0)
    )[0];
    const billingMode = inferredLeaseBillingMode(lease);
    const A = accountingLedgerApi();
    const balanceSummary = A?.leaseBalanceSummary(state, lease) || null;
    const balance = billingMode === 'asset'
      ? balanceSummary?.currentTotalAsset ?? balanceSummary?.currentHaufcoin ?? null
      : balanceSummary?.currentHaufcoin ?? balanceSummary?.currentTotalAsset ?? null;
    const cashRate = nonNegative(lease.defaultCoinPerYuan);
    const lowBalance = billingMode === 'asset'
      ? balance === 0
      : balance != null && balance <= 10000000;
    return {
      lease,
      balance,
      billingMode,
      cashRate,
      lowBalance
    };
  }

  function ensureLinearWorkday(state, now) {
    const W = workdayStatsApi();
    if (W?.ensureActiveWorkday) return W.ensureActiveWorkday(state, now);
    const next = clone(state || {});
    next.workdays = Array.isArray(next.workdays) ? next.workdays : [];
    const existing = [...next.workdays]
      .filter(workday => workday?.status === 'active')
      .sort((a, b) => Date.parse(b.openedAt || 0) - Date.parse(a.openedAt || 0))[0];
    if (existing) return { state: next, workday: existing, created: false };
    const workday = {
      id: `workday-${now.replace(/[-:.TZ]/g, '')}-${Math.random().toString(36).slice(2, 7)}`,
      businessDate: dayKey(now),
      openedAt: now,
      closedAt: '',
      status: 'active'
    };
    next.workdays.unshift(workday);
    return { state: next, workday, created: true };
  }

  function linearSegmentForLease(lease, startBalance, mode, now, idFactory) {
    const start = nonNegative(startBalance);
    return normalizeSegment({
      id: idFactory(),
      rentalLeaseId: lease.id,
      rentalPlatform: lease.platform || '',
      rentalRegion: lease.region || '',
      rentalLoginAccount: lease.loginAccount || '',
      rentalRemark: lease.remark || '',
      accountLabel: lease.remark || lease.loginAccount || '租号',
      startedAt: now,
      useStartedAt: now,
      startedBy: 'linear',
      billingMode: mode,
      linearStartBalance: start,
      startCashBalance: mode === 'asset' ? null : start,
      startCashManual: mode === 'asset' ? null : start,
      startTotal: mode === 'asset' ? start : null,
      startTotalManual: mode === 'asset' ? start : null,
      ratioCoinPerYuan: nonNegative(lease.defaultCoinPerYuan),
      suitPrice: nonNegative(lease.defaultSuitPrice),
      suitPriceUnit: lease.defaultSuitPriceUnit || '',
      suitBillingMode: lease.suitBillingMode === 'split' ? 'split' : 'suit',
      helmetPrice: nonNegative(lease.defaultHelmetPrice),
      helmetPriceUnit: lease.defaultHelmetPriceUnit || '',
      armorPrice: nonNegative(lease.defaultArmorPrice),
      armorPriceUnit: lease.defaultArmorPriceUnit || '',
      ammoPrice: nonNegative(lease.defaultAmmoPrice),
      ammoPriceUnit: lease.defaultAmmoPriceUnit || ''
    }, now, idFactory);
  }

  function createLinearStartDraft(state, input = {}) {
    const requestedNow = input.now || new Date();
    const parsedNow = requestedNow instanceof Date ? requestedNow : new Date(requestedNow);
    const now = Number.isNaN(parsedNow.getTime()) ? new Date().toISOString() : parsedNow.toISOString();
    const idFactory = input.idFactory || makeId;
    const lease = (state?.rentalLeases || []).find(item => item?.id === input.leaseId);
    if (!lease || !leaseIsActive(lease)) throw new Error('请选择一个仍可使用的租号');
    const duplicate = (state?.quickEntries || []).find(entry =>
      entry.status !== 'confirmed' &&
      (entry.segments || []).some(segment => !segment.endedAt && segment.rentalLeaseId === lease.id)
    );
    if (duplicate) throw new Error('这个租号已有进行中的记录，请继续当前记录');

    const workdayResult = ensureLinearWorkday(state, now);
    const next = workdayResult.state;
    const mode = inferredLeaseBillingMode(lease);
    const quick = next.settings?.quick || defaultQuickSettings();
    let balance = input.startBalance === '' || input.startBalance == null
      ? null
      : nonNegative(input.startBalance);
    if (balance == null) {
      const A = accountingLedgerApi();
      const summary = A?.leaseBalanceSummary(next, lease);
      balance = mode === 'asset'
        ? summary?.currentTotalAsset ?? summary?.currentHaufcoin ?? null
        : summary?.currentHaufcoin ?? summary?.currentTotalAsset ?? null;
    }
    const entry = emptyEntry(now, idFactory);
    entry.status = 'draft';
    entry.workdayId = workdayResult.workday.id;
    entry.accountingDate = workdayResult.workday.businessDate;
    entry.income = input.income === '' || input.income == null ? null : nonNegative(input.income);
    entry.commissionRate = domain.normalizeCommissionRate(
      input.commissionRate == null ? quick.defaultCommissionRate : input.commissionRate
    ) ?? 0;
    entry.splitCount = domain.normalizeSplitCount(input.splitCount ?? quick.defaultSplitCount);
    entry.rentalMode = mode;
    entry.billingOption = billingOptionForMode(mode);
    entry.fillMethod = 'manual';
    entry.rentalLeaseId = lease.id;
    entry.note = String(input.note || '').slice(0, 500);
    const segment = linearSegmentForLease(lease, balance, mode, now, idFactory);
    segment.estimatedFee = estimateSegment(segment, mode);
    entry.segments = [segment];
    entry.billingRuleVersion = BALANCE_MODES.includes(mode) ? 2 : 1;
    next.quickEntries = Array.isArray(next.quickEntries) ? next.quickEntries : [];
    next.quickEntries.unshift(entry);
    next.quickActiveSegment = { entryId: entry.id, segmentId: segment.id, at: now };
    return {
      state: next,
      entry: next.quickEntries.find(item => item.id === entry.id),
      workday: workdayResult.workday,
      workdayCreated: workdayResult.created,
      lease,
      balance
    };
  }

  function switchLeaseInDraft(state, entryId, input = {}) {
    const requestedNow = input.now || new Date();
    const parsedNow = requestedNow instanceof Date ? requestedNow : new Date(requestedNow);
    const now = Number.isNaN(parsedNow.getTime()) ? new Date().toISOString() : parsedNow.toISOString();
    const idFactory = input.idFactory || makeId;
    const next = clone(state);
    const entry = findEntry(next, entryId);
    if (!entry || entry.status === 'confirmed') throw new Error('找不到可换号的进行中记录');
    const segments = entry.segments || [];
    const current = segments.at(-1);
    if (!current || current.endedAt) throw new Error('当前记录没有可换号的进行中账号段');
    if (!input.nextLeaseId || input.nextLeaseId === current.rentalLeaseId) {
      throw new Error('请选择另一个租号继续这单');
    }
    const nextLease = (next.rentalLeases || []).find(lease => lease?.id === input.nextLeaseId);
    if (!nextLease || !leaseIsActive(nextLease)) throw new Error('新租号已退号、归档或不存在');
    const oldEndBalance = nonNegative(input.oldEndBalance);
    if (input.oldEndBalance === '' || input.oldEndBalance == null || oldEndBalance == null) {
      throw new Error('请填写旧号结束余额；已打空请填 0');
    }
    const oldMode = billingModeForSegment(entry, current);
    current.endedAt = now;
    current.useEndedAt = now;
    current.linearEndBalance = oldEndBalance;
    if (oldMode === 'asset') {
      current.endTotal = oldEndBalance;
      current.endTotalManual = oldEndBalance;
      current.endTotalAt = now;
      current.endTotalSource = 'manual';
    } else if (oldMode !== 'manual') {
      current.endCashBalance = oldEndBalance;
      current.endCashManual = oldEndBalance;
      current.endCashAt = now;
      current.endCashSource = 'manual';
    }
    current.estimatedFee = estimateSegment(current, oldMode);
    current.reviewReason = tracksReview(oldMode) ? segmentReviewReason(current, oldMode) : '';

    const nextMode = inferredLeaseBillingMode(nextLease);
    let nextBalance = input.nextStartBalance === '' || input.nextStartBalance == null
      ? null
      : nonNegative(input.nextStartBalance);
    if (nextBalance == null) {
      const A = accountingLedgerApi();
      const summary = A?.leaseBalanceSummary(next, nextLease);
      nextBalance = nextMode === 'asset'
        ? summary?.currentTotalAsset ?? summary?.currentHaufcoin ?? null
        : summary?.currentHaufcoin ?? summary?.currentTotalAsset ?? null;
    }
    const segment = linearSegmentForLease(nextLease, nextBalance, nextMode, now, idFactory);
    segment.estimatedFee = estimateSegment(segment, nextMode);
    entry.segments.push(segment);
    entry.status = 'draft';
    entry.updatedAt = now;
    entry.net = null;
    if (BALANCE_MODES.includes(nextMode)) entry.billingRuleVersion = 2;
    next.quickActiveSegment = { entryId: entry.id, segmentId: segment.id, at: now };
    return {
      state: next,
      entry: next.quickEntries.find(item => item.id === entry.id),
      previousLease: (next.rentalLeases || []).find(lease => lease.id === current.rentalLeaseId) || null,
      nextLease,
      nextBalance
    };
  }

  function summary(state, todayKey = dayKey()) {
    const confirmed = (state.quickEntries || []).filter(entry => entry.status === 'confirmed');
    const todayNet = confirmed
      .filter(entry => (entry.accountingDate || dayKey(entry.confirmedAt || entry.updatedAt)) === todayKey)
      .reduce((sum, entry) => sum + (entry.net ?? entryNet(entry) ?? 0), 0);
    const drafts = (state.quickEntries || []).filter(entry => entry.status !== 'confirmed');
    const pendingSegments = drafts.reduce((sum, entry) => sum + entry.segments.filter(segment => segmentPending(segment, entry.rentalMode)).length, 0);
    return {
      todayNet,
      confirmedCount: confirmed.length,
      draftCount: drafts.length,
      pendingCount: drafts.length,
      pendingEntryCount: drafts.length,
      pendingSegmentCount: pendingSegments,
      recent: [...(state.quickEntries || [])].sort((a, b) => Date.parse(b.updatedAt || b.createdAt) - Date.parse(a.updatedAt || a.createdAt))
    };
  }

  const api = {
    VALID_MODES,
    BILLING_OPTIONS,
    FILL_METHODS,
    PRICE_UNITS,
    CASH_TREATMENTS,
    SHOT_KINDS,
    SHOT_DEFS,
    defaultQuickSettings,
    billingOptionForMode,
    fillMethodForMode,
    modeForBilling,
    storedBillingOption,
    billingModeForSegment,
    defaultShortcuts,
    emptyEntry,
    normalizeEntry,
    normalizeSegment,
    newBalanceManualSegment,
    ensureBalanceManualSegment,
    ensureManualSegment,
    entryBalanceValue,
    primaryActionForEntry,
    inferredLeaseBillingMode,
    normalizeOcr,
    migrate,
    parseTotalAsset,
    parseHaufcoinBalance,
    parseHaufcoinCrop,
    shotOf,
    setShot,
    cashShotNeedsConfirmation,
    confirmShot,
    cashBreakdown,
    entryCashBreakdown,
    balanceBreakdown,
    entryBalanceBreakdown,
    balanceManualWarnings,
    itemBalancePart,
    estimateMode,
    segmentProblems,
    estimateSegment,
    entryEstimate,
    entryRentalFee,
    quickRentalBooking,
    clearFeeOverride,
    entryNet,
    setItemCashRule,
    entryIssues,
    rentalFeeIssues,
    openSegment,
    hasCashStart,
    resolveCashTarget,
    startSegment,
    finishSegment,
    attachShot,
    deleteShotFromEntry,
    replaceShotOnEntry,
    deleteShot,
    deleteSegmentFromEntry,
    deleteSegment,
    saveEntry,
    deleteEntry,
    screenshotStorageStats,
    clearConfirmedScreenshotImages,
    shotAttachments,
    screenshotFileRefs,
    confirmedScreenshotAttachments,
    shotHasImage,
    preferredActiveLease,
    createLinearStartDraft,
    switchLeaseInDraft,
    summary,
    summarizeOcr,
    dayKey
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.QingchangQuickLedger = api;
})(typeof window !== 'undefined' ? window : globalThis);
