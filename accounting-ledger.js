/* 统一账本、租期整期结算与单号收益的纯逻辑；浏览器和 Node 测试共用。 */
(function attachAccountingLedger(root, factory) {
  const api = typeof module === 'object' && module.exports
    ? factory(
        require('./domain'),
        require('./order-flow'),
        require('./quick-ledger'),
        require('./rental-model')
      )
    : factory(
        root.qingchangDomain,
        root.QingchangOrderFlow,
        root.QingchangQuickLedger,
        root.QingchangRentalModel
      );
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.QingchangAccountingLedger = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, (D, F, Q, R) => {
  const clone = value => typeof structuredClone === 'function'
    ? structuredClone(value)
    : JSON.parse(JSON.stringify(value));
  const finite = value => {
    if (value === '' || value == null) return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  };
  const nonNegative = value => {
    const number = finite(value);
    return number != null && number >= 0 ? number : null;
  };
  const dateKey = value => {
    if (!value) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return String(value);
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  };
  const monthKey = value => String(value || '').slice(0, 7);
  const startOfWeek = value => {
    const date = new Date(`${dateKey(value) || dateKey(new Date())}T00:00:00`);
    date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
    return dateKey(date);
  };
  const makeId = () => {
    try {
      if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    } catch (_) {}
    return `accounting-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
  };
  const settlementMode = lease => lease?.settlementMode === 'whole' ? 'whole' : 'per-order';
  const cycleId = lease => String(lease?.cycleId || `cycle-${lease?.id || 'unknown'}`);
  const settlementKey = lease => `${lease?.id || ''}:${cycleId(lease)}`;
  const leaseIdsForOrder = order => [...new Set((order?.segments || [])
    .map(segment => segment?.rentalLeaseId)
    .filter(Boolean))];
  const leaseIdsForQuickEntry = entry => [...new Set([
    entry?.rentalLeaseId,
    ...(entry?.segments || []).map(segment => segment?.rentalLeaseId)
  ].filter(Boolean))];
  const leaseById = (state, id) => (state?.rentalLeases || []).find(lease => lease?.id === id) || null;
  function quickEntryPreview(state, entry) {
    const leaseIds = leaseIdsForQuickEntry(entry);
    const pendingWhole = leaseIds.some(id => settlementMode(leaseById(state, id)) === 'whole');
    const income = finite(entry?.income);
    const otherExpense = finite(entry?.otherExpenses) ?? 0;
    const commission = D.commissionBreakdown(income, entry?.commissionRate, 0, otherExpense);
    return {
      leaseIds,
      pendingWhole,
      net: pendingWhole
        ? commission.net
        : Q.entryNet(entry)
    };
  }
  function rentalSettlementExtrasOpen(draft, overrideOpen) {
    if (typeof overrideOpen === 'boolean') return overrideOpen;
    if (['suitQty', 'helmetQty', 'armorQty', 'ammoQty'].some(key => Number(draft?.[key]) > 0)) return true;
    return (draft?.otherCharges || []).some(charge =>
      String(charge?.label || '').trim() !== '' || finite(charge?.amount) != null
    );
  }
  const settledOrder = order => !order?.sample && F.settled(order);
  const orderDate = order => dateKey(order?.completedAt || order?.updatedAt || order?.createdAt || new Date());
  const entryDate = entry => dateKey(entry?.accountingDate || entry?.confirmedAt || entry?.updatedAt || entry?.createdAt || new Date());
  const settlementDate = settlement => dateKey(settlement?.accountingDate || settlement?.confirmedAt || settlement?.updatedAt || settlement?.createdAt || new Date());

  function migrate(state) {
    if (!state || typeof state !== 'object') return false;
    let changed = false;
    if (!Array.isArray(state.rentalSettlements)) {
      state.rentalSettlements = [];
      changed = true;
    }
    if (!Array.isArray(state.accountingExpenses)) {
      state.accountingExpenses = [];
      changed = true;
    }
    for (const lease of state.rentalLeases || []) {
      if (!lease || typeof lease !== 'object') continue;
      if (!['per-order', 'whole'].includes(lease.settlementMode)) {
        lease.settlementMode = 'per-order';
        changed = true;
      }
      if (!lease.cycleId) {
        lease.cycleId = `cycle-${lease.id || makeId()}`;
        changed = true;
      }
    }
    return changed;
  }

  function perOrderLeaseCost(state, order, onlyLeaseId = '') {
    if (!order || order.billingMode === 'none') return { cost: 0, formal: true, wholeLeaseIds: [] };
    const segments = (order.segments || []).filter(segment => !onlyLeaseId || segment.rentalLeaseId === onlyLeaseId);
    const wholeLeaseIds = [...new Set(segments
      .filter(segment => settlementMode(leaseById(state, segment.rentalLeaseId)) === 'whole')
      .map(segment => segment.rentalLeaseId)
      .filter(Boolean))];
    if (order.actualRentalFee != null) {
      const amount = nonNegative(order.actualRentalFee);
      return { cost: amount || 0, formal: amount != null, wholeLeaseIds, actual: amount != null };
    }
    const cost = segments
      .filter(segment => !wholeLeaseIds.includes(segment.rentalLeaseId))
      .reduce((sum, segment) => sum + (Number(D.segmentCost(segment, order).total) || 0), 0);
    return { cost, formal: true, wholeLeaseIds, actual: false };
  }

  function quickFee(entry) {
    const fee = Q.entryRentalFee(entry);
    return fee == null ? null : Number(fee) || 0;
  }

  function unifiedRecords(state) {
    const records = [];
    const orderIds = new Set((state?.orders || []).map(order => order?.id).filter(Boolean));
    for (const entry of state?.quickEntries || []) {
      if (!entry || entry.sample) continue;
      if (entry.orderId && orderIds.has(entry.orderId)) continue;
      const confirmed = entry.status === 'confirmed';
      const fee = quickFee(entry);
      const leaseIds = leaseIdsForQuickEntry(entry);
      const pendingWhole = leaseIds.some(id => settlementMode(leaseById(state, id)) === 'whole');
      const income = finite(entry.income) || 0;
      const commission = D.commissionBreakdown(income, entry.commissionRate, 0, entry.otherExpenses);
      records.push({
        key: `quick:${entry.id}`,
        kind: 'quick',
        refId: entry.id,
        title: entry.note || ((entry.segments || []).length ? `${entry.segments.length} 个账号 · 快速记账` : '快速记账'),
        status: entry.status,
        confirmed,
        accountingDate: confirmed ? entryDate(entry) : '',
        updatedAt: entry.confirmedAt || entry.updatedAt || entry.createdAt || '',
        income,
        commissionRate: commission.commissionRate,
        commissionAmount: commission.commissionAmount,
        takeHome: commission.takeHome,
        rentalCost: pendingWhole ? 0 : fee || 0,
        otherExpense: Number(entry.otherExpenses) || 0,
        net: fee == null && !pendingWhole
          ? null
          : D.commissionBreakdown(income, entry.commissionRate, pendingWhole ? 0 : fee || 0, entry.otherExpenses).net,
        orderId: entry.orderId || '',
        leaseIds,
        pendingWhole
      });
    }
    for (const order of state?.orders || []) {
      if (!order || order.sample) continue;
      if ((state?.quickEntries || []).some(entry => entry?.orderId === order.id && entry?.status === 'confirmed' && order.quickEntryId === entry.id)) {
        // The order remains the canonical record; quick entries linked to it are audit history only.
      }
      const confirmed = settledOrder(order);
      const fee = perOrderLeaseCost(state, order);
      const otherExpense = Number(order.expenses) || 0;
      const commission = D.commissionBreakdown(order.income, order.commissionRate, fee.cost, otherExpense);
      records.push({
        key: `order:${order.id}`,
        kind: 'order',
        refId: order.id,
        title: order.name || '未命名订单',
        status: order.status,
        confirmed,
        accountingDate: confirmed ? orderDate(order) : '',
        updatedAt: order.completedAt || order.updatedAt || order.createdAt || '',
        income: finite(order.income) || 0,
        commissionRate: commission.commissionRate,
        commissionAmount: commission.commissionAmount,
        takeHome: commission.takeHome,
        rentalCost: fee.cost,
        otherExpense,
        net: confirmed ? commission.net : null,
        orderId: order.id,
        leaseIds: leaseIdsForOrder(order),
        pendingWhole: fee.wholeLeaseIds.length > 0,
        quickEntryId: order.quickEntryId || ''
      });
    }
    for (const settlement of state?.rentalSettlements || []) {
      if (!settlement || settlement.status !== 'confirmed') continue;
      const lease = leaseById(state, settlement.leaseId);
      records.push({
        key: `settlement:${settlement.id}`,
        kind: 'rental-settlement',
        refId: settlement.id,
        title: `${lease ? R.displayName(lease) : '已删除租号'} · 还号整期费`,
        status: 'confirmed',
        confirmed: true,
        accountingDate: settlementDate(settlement),
        updatedAt: settlement.confirmedAt || settlement.updatedAt || settlement.createdAt || '',
        income: 0,
        rentalCost: Number(settlement.amount) || 0,
        otherExpense: 0,
        net: -(Number(settlement.amount) || 0),
        orderId: '',
        leaseIds: settlement.leaseId ? [settlement.leaseId] : []
      });
    }
    for (const expense of state?.accountingExpenses || []) {
      if (!expense || expense.status !== 'confirmed') continue;
      const amount = Number(expense.amount) || 0;
      const rentalExpense = expense.kind === 'rental';
      records.push({
        key: `expense:${expense.id}`,
        kind: 'expense',
        expenseKind: rentalExpense ? 'rental' : 'other',
        refId: expense.id,
        title: expense.note || '独立支出',
        status: 'confirmed',
        confirmed: true,
        accountingDate: dateKey(expense.accountingDate || expense.confirmedAt || expense.createdAt),
        updatedAt: expense.confirmedAt || expense.updatedAt || expense.createdAt || '',
        income: 0,
        rentalCost: rentalExpense ? amount : 0,
        otherExpense: rentalExpense ? 0 : amount,
        net: -amount,
        orderId: '',
        leaseIds: expense.leaseId ? [expense.leaseId] : []
      });
    }
    return records.sort((a, b) =>
      String(b.accountingDate || '9999-99-99').localeCompare(String(a.accountingDate || '9999-99-99')) ||
      Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0)
    );
  }

  function summarizeRecords(records) {
    const totals = records.reduce((sum, record) => {
      sum.income += Number(record.income) || 0;
      sum.commissionAmount += Number(record.commissionAmount) || 0;
      sum.rentalCost += Number(record.rentalCost) || 0;
      sum.otherExpense += Number(record.otherExpense) || 0;
      sum.confirmedCount += record.confirmed ? 1 : 0;
      return sum;
    }, { income: 0, commissionAmount: 0, rentalCost: 0, otherExpense: 0, confirmedCount: 0 });
    totals.net = totals.income - totals.commissionAmount - totals.rentalCost - totals.otherExpense;
    totals.recordCount = records.length;
    return totals;
  }

  function summaryForDate(state, key = dateKey(new Date()), providedRecords = null) {
    const all = providedRecords || unifiedRecords(state);
    const confirmed = all.filter(record => record.confirmed && record.accountingDate === key);
    const result = summarizeRecords(confirmed);
    result.pendingCount = all.filter(record => !record.confirmed).length;
    result.pendingWhole = (state?.rentalLeases || []).filter(lease =>
      settlementMode(lease) === 'whole' &&
      !lease.returnedAt &&
      !(state?.rentalSettlements || []).some(item => item?.leaseId === lease.id && item?.cycleId === cycleId(lease) && item?.status === 'confirmed')
    ).length;
    return result;
  }

  function summaryForPeriod(state, period = 'day', anchor = dateKey(new Date()), providedRecords = null) {
    const records = (providedRecords || unifiedRecords(state)).filter(record => record.confirmed);
    const key = dateKey(anchor);
    let start = key;
    let end = key;
    if (period === 'week') {
      start = startOfWeek(key);
      const date = new Date(`${start}T00:00:00`);
      date.setDate(date.getDate() + 6);
      end = dateKey(date);
    } else if (period === 'month') {
      start = `${monthKey(key)}-01`;
      const date = new Date(`${start}T00:00:00`);
      date.setMonth(date.getMonth() + 1);
      date.setDate(0);
      end = dateKey(date);
    }
    return {
      ...summarizeRecords(records.filter(record => record.accountingDate >= start && record.accountingDate <= end)),
      start,
      end
    };
  }

  function itemCost(part) {
    if (!part) return { fee: null, issues: [] };
    if (part.fee != null) return { fee: part.fee, issues: [] };
    return { fee: null, issues: part.issues || ['还差费用单价'] };
  }

  function settlementEstimate(input = {}) {
    const requestedMethod = input.estimateMethod || input.method;
    const method = ['none', 'asset', 'cash', 'actual'].includes(requestedMethod) ? requestedMethod : '';
    const ratio = nonNegative(input.ratioCoinPerYuan);
    if (method === 'none') return { complete: true, amount: 0, estimated: 0, issues: [], method };
    if (method === 'actual') {
      const amount = nonNegative(input.actualAmount);
      return amount == null
        ? { complete: false, amount: null, estimated: null, issues: ['请填写实际付给商行的号钱；零元也请明确填 0'], method }
        : { complete: true, amount, estimated: amount, issues: [], method };
    }
    if (method === 'asset') {
      const start = nonNegative(input.startTotal);
      const end = nonNegative(input.endTotal);
      const issues = [];
      if (start == null) issues.push('还差开始总资产');
      if (end == null) issues.push('还差结束总资产');
      if (!(ratio > 0)) issues.push('还差每元兑换比例');
      if (start != null && end != null && end > start) issues.push('总资产比开始时多，请核对或直接填实际号钱');
      const amount = !issues.length ? (start - end) / ratio : null;
      return { complete: amount != null, amount, estimated: amount, issues, method };
    }
    if (method === 'cash') {
      const start = nonNegative(input.startCashBalance);
      const end = nonNegative(input.endCashBalance);
      const manual = nonNegative(input.billableCoins);
      const issues = [];
      if (!(ratio > 0)) issues.push('还差每元兑换比例');
      if (manual == null && (start == null || end == null)) issues.push('还差开始和结束哈夫币余额');
      if (manual == null && start != null && end != null && end > start) issues.push('哈夫币比开始时多，请填写应计费消耗或实际号钱');
      const billable = manual != null ? manual : start != null && end != null ? Math.max(0, start - end) : null;
      const cashFee = billable != null && ratio > 0 ? billable / ratio : null;
      const suitMode = input.suitBillingMode === 'split' ? 'split' : 'suit';
      const parts = suitMode === 'split'
        ? [Q.itemBalancePart(input, 'helmet'), Q.itemBalancePart(input, 'armor'), Q.itemBalancePart(input, 'ammo')]
        : [Q.itemBalancePart(input, 'suit'), Q.itemBalancePart(input, 'ammo')];
      const itemResults = parts.map(itemCost);
      issues.push(...itemResults.flatMap(item => item.issues));
      const extras = itemResults.every(item => item.fee != null)
        ? itemResults.reduce((sum, item) => sum + item.fee, 0)
        : null;
      const otherCharges = normalizedChargeList(input.otherCharges);
      const otherChargesTotal = otherCharges.reduce((sum, charge) => sum + charge.amount, 0);
      const amount = cashFee != null && extras != null ? cashFee + extras + otherChargesTotal : null;
      return { complete: amount != null, amount, estimated: amount, issues: [...new Set(issues)], method, cashFee, extras, otherCharges, otherChargesTotal, suitMode };
    }
    return { complete: false, amount: null, estimated: null, issues: ['请选择号钱计费方式'], method };
  }

  function normalizedChargeList(charges) {
    if (!Array.isArray(charges)) return [];
    return charges.map(charge => ({
      id: String(charge?.id || makeId()),
      label: String(charge?.label || '').slice(0, 80),
      amount: Math.max(0, Number(charge?.amount) || 0),
      note: String(charge?.note || '').slice(0, 200)
    })).filter(charge => charge.label && charge.amount > 0);
  }

  function existingSettlement(state, lease) {
    const key = settlementKey(lease);
    return (state?.rentalSettlements || []).find(item =>
      item?.leaseId === lease.id && `${item.leaseId}:${item.cycleId || cycleId(lease)}` === key
    ) || null;
  }

  function hasFormalPerOrderCost(state, leaseId) {
    const lease = leaseById(state, leaseId);
    const currentMode = settlementMode(lease);
    return (state?.orders || []).some(order => {
      if (!settledOrder(order) || order.billingMode === 'none') return false;
      const segments = (order.segments || []).filter(segment => segment.rentalLeaseId === leaseId);
      if (!segments.length) return false;
      if (order.actualRentalFee != null && Number(order.actualRentalFee) >= 0) return true;
      if (currentMode === 'whole') return false;
      return segments.some(segment => Number(D.segmentCost(segment, order).total) > 0);
    });
  }

  function upsertRentalSettlement(source, input = {}, options = {}) {
    const next = clone(source || {});
    migrate(next);
    const lease = leaseById(next, input.leaseId);
    if (!lease) throw new Error('租号资料已不存在');
    const currentCycle = cycleId(lease);
    let existing = input.id
      ? next.rentalSettlements.find(item => item.id === input.id)
      : existingSettlement(next, lease);
    if (!existing && hasFormalPerOrderCost(next, lease.id)) {
      throw new Error('这个租期已有按单号钱，不能无提示地再生成整期费；请先核对原成本');
    }
    const now = options.now || new Date().toISOString();
    const idFactory = options.idFactory || makeId;
    const confirmed = input.confirmed !== false;
    const estimateMethod = ['none', 'asset', 'cash', 'actual'].includes(input.estimateMethod)
      ? input.estimateMethod
      : ['none', 'asset', 'cash', 'actual'].includes(input.method) ? input.method : '';
    const estimate = settlementEstimate({ ...input, method: estimateMethod });
    const charges = normalizedChargeList(input.otherCharges);
    const actualAmount = nonNegative(input.actualAmount);
    if (confirmed && !estimate.complete && actualAmount == null) {
      throw new Error(estimate.issues[0] || '还差结算数据');
    }
    const amount = actualAmount ?? nonNegative(input.confirmAmount) ?? estimate.amount;
    if (confirmed && amount == null) throw new Error('号钱入账金额无效');
    const record = {
      ...(existing || {}),
      id: existing?.id || String(input.id || idFactory()),
      leaseId: lease.id,
      cycleId: existing?.cycleId || currentCycle,
      settlementKey: settlementKey(lease),
      status: confirmed ? 'confirmed' : 'draft',
      method: estimate.method,
      estimateMethod: estimate.method,
      estimatedAmount: estimate.estimated,
      actualAmount,
      amount: amount == null ? null : amount,
      ratioCoinPerYuan: nonNegative(input.ratioCoinPerYuan),
      startTotal: nonNegative(input.startTotal),
      endTotal: nonNegative(input.endTotal),
      startCashBalance: nonNegative(input.startCashBalance),
      endCashBalance: nonNegative(input.endCashBalance),
      billableCoins: nonNegative(input.billableCoins),
      suitBillingMode: input.suitBillingMode === 'split' ? 'split' : 'suit',
      suitQty: nonNegative(input.suitQty),
      suitPrice: nonNegative(input.suitPrice),
      suitPriceUnit: Q.PRICE_UNITS.includes(input.suitPriceUnit) ? input.suitPriceUnit : '',
      helmetQty: nonNegative(input.helmetQty),
      helmetPrice: nonNegative(input.helmetPrice),
      helmetPriceUnit: Q.PRICE_UNITS.includes(input.helmetPriceUnit) ? input.helmetPriceUnit : '',
      armorQty: nonNegative(input.armorQty),
      armorPrice: nonNegative(input.armorPrice),
      armorPriceUnit: Q.PRICE_UNITS.includes(input.armorPriceUnit) ? input.armorPriceUnit : '',
      ammoQty: nonNegative(input.ammoQty),
      ammoPrice: nonNegative(input.ammoPrice),
      ammoPriceUnit: Q.PRICE_UNITS.includes(input.ammoPriceUnit) ? input.ammoPriceUnit : '',
      itemCashRule: 'asset-only',
      otherCharges: charges,
      note: String(input.note || '').slice(0, 500),
      snapshots: {
        startAsset: typeof input.startAssetShot === 'string' && input.startAssetShot.startsWith('data:image/') ? input.startAssetShot : String(existing?.snapshots?.startAsset || ''),
        endAsset: typeof input.endAssetShot === 'string' && input.endAssetShot.startsWith('data:image/') ? input.endAssetShot : String(existing?.snapshots?.endAsset || ''),
        startCash: typeof input.startCashShot === 'string' && input.startCashShot.startsWith('data:image/') ? input.startCashShot : String(existing?.snapshots?.startCash || ''),
        endCash: typeof input.endCashShot === 'string' && input.endCashShot.startsWith('data:image/') ? input.endCashShot : String(existing?.snapshots?.endCash || '')
      },
      snapshotFiles: {
        startAsset: input.startAssetFile && typeof input.startAssetFile === 'object' ? input.startAssetFile : (existing?.snapshotFiles?.startAsset || null),
        endAsset: input.endAssetFile && typeof input.endAssetFile === 'object' ? input.endAssetFile : (existing?.snapshotFiles?.endAsset || null),
        startCash: input.startCashFile && typeof input.startCashFile === 'object' ? input.startCashFile : (existing?.snapshotFiles?.startCash || null),
        endCash: input.endCashFile && typeof input.endCashFile === 'object' ? input.endCashFile : (existing?.snapshotFiles?.endCash || null)
      },
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      confirmedAt: confirmed ? (existing?.confirmedAt || input.confirmedAt || now) : null,
      accountingDate: confirmed ? (existing?.accountingDate || input.accountingDate || dateKey(input.confirmedAt || now)) : ''
    };
    if (existing) {
      next.rentalSettlements = next.rentalSettlements.map(item => item.id === existing.id ? record : item);
    } else {
      next.rentalSettlements.unshift(record);
      existing = record;
    }
    const targetLease = leaseById(next, lease.id);
    if (input.markReturned === true) targetLease.returnedAt = input.returnedAt || now;
    targetLease.updatedAt = now;
    next.demo = false;
    const created = !(source?.rentalSettlements || []).some(item => item.id === record.id);
    return { state: next, settlement: record, created };
  }

  function deleteRentalSettlement(source, settlementId) {
    const next = clone(source || {});
    const index = (next.rentalSettlements || []).findIndex(item => item?.id === settlementId);
    if (index < 0) throw new Error('这条整期结算已经不存在');
    const [settlement] = next.rentalSettlements.splice(index, 1);
    return {
      state: next,
      snapshot: { settlement: clone(settlement), index }
    };
  }

  function restoreRentalSettlement(source, snapshot) {
    if (!snapshot?.settlement?.id) throw new Error('找不到可恢复的整期结算');
    const next = clone(source || {});
    migrate(next);
    if (!next.rentalSettlements.some(item => item.id === snapshot.settlement.id)) {
      const index = Math.max(0, Math.min(Number(snapshot.index) || 0, next.rentalSettlements.length));
      next.rentalSettlements.splice(index, 0, clone(snapshot.settlement));
    }
    return next;
  }

  function incomeForLease(order, leaseId, leaseIds) {
    const allocations = order?.incomeAllocations;
    if (allocations && typeof allocations === 'object' && Object.hasOwn(allocations, leaseId)) {
      const amount = nonNegative(allocations[leaseId]);
      if (amount != null) return { amount, allocated: true, ambiguous: false };
    }
    if (leaseIds.length === 1) return { amount: Number(order?.income) || 0, allocated: true, ambiguous: false };
    return { amount: 0, allocated: false, ambiguous: true };
  }

  function leaseSummary(state, leaseId) {
    const lease = leaseById(state, leaseId);
    const byOrder = new Map();
    for (const order of state?.orders || []) {
      if (!order || order.sample) continue;
      const segments = (order.segments || []).filter(segment => segment.rentalLeaseId === leaseId);
      if (!segments.length) continue;
      byOrder.set(order.id, { order, segments });
    }
    const orderIds = new Set((state?.orders || []).map(order => order?.id).filter(Boolean));
    const quickEntries = (state?.quickEntries || []).filter(entry =>
      entry && !entry.sample && !(entry.orderId && orderIds.has(entry.orderId)) &&
      leaseIdsForQuickEntry(entry).includes(leaseId)
    );
    const settlement = lease ? existingSettlement(state, lease) : null;
    let confirmedIncome = 0;
    let commissionAmount = 0;
    let formalCost = 0;
    let unallocatedCount = 0;
    const orders = [...byOrder.values()].map(({ order, segments }) => {
      const leaseIds = leaseIdsForOrder(order);
      const allocation = incomeForLease(order, leaseId, leaseIds);
      const confirmed = settledOrder(order);
      if (confirmed) {
        confirmedIncome += allocation.amount;
        const orderCommission = D.commissionBreakdown(
          order.income,
          order.commissionRate,
          0,
          0
        ).commissionAmount;
        if (leaseIds.length === 1) commissionAmount += orderCommission;
        else if (Number(order.income) > 0) commissionAmount += orderCommission * allocation.amount / Number(order.income);
        if (allocation.ambiguous) unallocatedCount += 1;
      }
      const whole = settlementMode(lease) === 'whole';
      const orderActual = D.actualRentalFee(order);
      const segmentCost = whole
        ? null
        : leaseIds.length === 1 && orderActual != null
          ? orderActual
          : segments.reduce((sum, segment) => sum + (Number(D.segmentCost(segment, order).total) || 0), 0);
      if (confirmed && segmentCost != null) formalCost += segmentCost;
      return {
        sourceKind: 'order',
        orderId: order.id,
        name: order.name || '未命名订单',
        status: order.status,
        confirmed,
        income: Number(order.income) || 0,
        attributedIncome: allocation.amount,
        commissionAmount: leaseIds.length === 1
          ? D.commissionBreakdown(order.income, order.commissionRate).commissionAmount
          : D.commissionBreakdown(allocation.amount, order.commissionRate).commissionAmount,
        allocation: allocation.allocated ? 'assigned' : 'ambiguous',
        cost: segmentCost,
        costLabel: whole ? '还号统一结' : null,
        startedAt: segments.map(segment => segment.useStartedAt || segment.startedAt).filter(Boolean).sort()[0] || order.createdAt || '',
        endedAt: [...segments.map(segment => segment.useEndedAt || segment.endedAt).filter(Boolean)].sort().at(-1) || order.completedAt || '',
        segments
      };
    });
    for (const entry of quickEntries) {
      const leaseIds = leaseIdsForQuickEntry(entry);
      const allocation = incomeForLease(entry, leaseId, leaseIds);
      const confirmed = entry.status === 'confirmed';
      if (confirmed) {
        confirmedIncome += allocation.amount;
        commissionAmount += D.commissionBreakdown(
          allocation.amount,
          entry.commissionRate,
          0,
          0
        ).commissionAmount;
        if (allocation.ambiguous) unallocatedCount += 1;
      }
      const whole = settlementMode(lease) === 'whole';
      const fee = quickFee(entry);
      const segmentCost = whole ? null : leaseIds.length === 1 ? fee : null;
      if (confirmed && segmentCost != null) formalCost += segmentCost;
      const segments = (entry.segments || []).filter(segment => segment?.rentalLeaseId === leaseId);
      orders.push({
        sourceKind: 'quick',
        entryId: entry.id,
        orderId: '',
        name: entry.note || '快速记账',
        status: entry.status,
        confirmed,
        income: Number(entry.income) || 0,
        attributedIncome: allocation.amount,
        commissionAmount: D.commissionBreakdown(
          allocation.amount,
          entry.commissionRate,
          0,
          0
        ).commissionAmount,
        allocation: allocation.allocated ? 'assigned' : 'ambiguous',
        cost: segmentCost,
        costLabel: whole ? '还号统一结' : segmentCost == null ? '待核对' : null,
        startedAt: segments.map(segment => segment.useStartedAt || segment.startedAt).filter(Boolean).sort()[0] || entry.createdAt || '',
        endedAt: [...segments.map(segment => segment.useEndedAt || segment.endedAt).filter(Boolean)].sort().at(-1) || entry.confirmedAt || '',
        segments
      });
    }
    orders.sort((a, b) => Date.parse(a.startedAt || 0) - Date.parse(b.startedAt || 0));
    const independentExpenses = (state?.accountingExpenses || []).filter(expense =>
      expense?.kind === 'rental' && expense?.leaseId === leaseId && expense?.status === 'confirmed'
    ).sort((a, b) => String(a.accountingDate || '').localeCompare(String(b.accountingDate || '')));
    const independentCost = independentExpenses.reduce((sum, expense) => sum + (Number(expense.amount) || 0), 0);
    const settledCost = settlement?.status === 'confirmed' ? Number(settlement.amount) || 0 : formalCost;
    const pendingWhole = settlementMode(lease) === 'whole' && (!settlement || settlement.status !== 'confirmed');
    const confirmedOrders = orders.filter(order => order.confirmed);
    const cost = settledCost + independentCost;
    return {
      lease,
      orderCount: orders.length,
      confirmedOrderCount: confirmedOrders.length,
      income: confirmedIncome,
      commissionAmount: D.round2(commissionAmount),
      rawIncome: confirmedOrders.reduce((sum, order) => sum + order.income, 0),
      cost,
      formalCost,
      settledCost,
      independentCost,
      independentExpenses,
      pendingWhole,
      settlement,
      unallocatedCount,
      profit: D.round2(confirmedIncome - commissionAmount - cost),
      orders
    };
  }

  function saveLinkedQuickOrder(source, entry = {}) {
    if (!entry.orderId) return source;
    const next = clone(source || {});
    const order = (next.orders || []).find(item => item?.id === entry.orderId);
    if (!order) return next;
    order.quickEntryId = entry.id || order.quickEntryId || '';
    order.quickSegmentLinks = clone((entry.segments || []).map(segment => ({
      id: segment.id,
      rentalLeaseId: segment.rentalLeaseId || '',
      accountLabel: segment.accountLabel || '',
      startedAt: segment.startedAt || '',
      endedAt: segment.endedAt || ''
    })));
    if (entry.status !== 'confirmed') return next;
    order.income = entry.income;
    order.commissionRate = entry.commissionRate;
    order.expenses = Number(entry.otherExpenses) || 0;
    const wholeLease = leaseIdsForOrder(order).some(id => settlementMode(leaseById(next, id)) === 'whole');
    if (wholeLease) {
      // 还号统一结的费用必须在租期结账时一次入账；快速补记只更新收入和明细。
    } else if (entry.rentalMode === 'none') {
      order.billingMode = 'none';
      order.actualRentalFee = null;
    } else {
      order.billingMode = 'rental';
      const fee = quickFee(entry);
      order.actualRentalFee = fee;
    }
    if (entry.status === 'confirmed') {
      order.status = '已完成';
      order.completedAt = entry.confirmedAt || order.completedAt || new Date().toISOString();
      order.updatedAt = entry.updatedAt || order.updatedAt;
      if (entry.note) order.note = entry.note;
    }
    return next;
  }

  function setOrderIncomeAllocations(source, orderId, allocations = {}) {
    const next = clone(source || {});
    const order = (next.orders || []).find(item => item?.id === orderId);
    if (!order) throw new Error('订单已不存在');
    const normalized = {};
    for (const leaseId of leaseIdsForOrder(order)) {
      const amount = nonNegative(allocations[leaseId]);
      if (amount != null) normalized[leaseId] = amount;
    }
    const total = Object.values(normalized).reduce((sum, amount) => sum + amount, 0);
    const income = Number(order.income);
    if (Number.isFinite(income) && total > income + 1e-8) throw new Error('各租号分配收入合计不能超过整单收入');
    order.incomeAllocations = normalized;
    return next;
  }

  return {
    migrate,
    dayKey: dateKey,
    settlementMode,
    settlementKey,
    quickEntryPreview,
    rentalSettlementExtrasOpen,
    unifiedRecords,
    summaryForDate,
    summaryForPeriod,
    summarizeRecords,
    perOrderLeaseCost,
    settlementEstimate,
    upsertRentalSettlement,
    existingSettlement,
    hasFormalPerOrderCost,
    deleteRentalSettlement,
    restoreRentalSettlement,
    leaseSummary,
    saveLinkedQuickOrder,
    setOrderIncomeAllocations
  };
});
