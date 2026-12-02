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
  const balanceNumber = value => {
    if (value === '' || value == null) return null;
    const parsed = D.parseAmount ? D.parseAmount(value) : null;
    if (parsed?.ok && parsed.value != null) return parsed.value;
    return R.balanceValue ? R.balanceValue(value) : nonNegative(value);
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
    const booking = Q.quickRentalBooking(state, entry);
    const pendingWhole = booking.parts.some(part => part.settledMode === 'whole');
    const net = booking.bookedCost == null ? null : D.commissionBreakdown(
      entry.income, entry.commissionRate, booking.bookedCost, entry.otherExpenses, entry.splitCount
    ).net;
    return { leaseIds, pendingWhole, net };
  }
  function rentalSettlementExtrasOpen(draft, overrideOpen) {
    if (typeof overrideOpen === 'boolean') return overrideOpen;
    if (['suitQty', 'helmetQty', 'armorQty', 'ammoQty'].some(key => Number(draft?.[key]) > 0)) return true;
    return (draft?.otherCharges || []).some(charge =>
      String(charge?.label || '').trim() !== '' || finite(charge?.amount) != null
    );
  }
  const settledOrder = order => !order?.sample && F.settled(order);
  const orderDate = order => dateKey(order?.accountingDate || order?.completedAt || order?.updatedAt || order?.createdAt || new Date());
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
    for (const order of state.orders || []) {
      if (!order || typeof order !== 'object') continue;
      const splitCount = D.normalizeSplitCount(order.splitCount);
      if (order.splitCount !== splitCount) {
        order.splitCount = splitCount;
        changed = true;
      }
    }
    // Freeze the totals the old client actually showed, including its historical
    // mixed-lease rule. Never retroactively "correct" already posted statements.
    for (const entry of state.quickEntries || []) {
      if (entry?.status !== 'confirmed' || entry.rentalBooking) continue;
      entry.rentalBooking = Q.quickRentalBooking(state, entry, true);
      changed = true;
    }
    for (const order of state.orders || []) {
      if (!settledOrder(order) || order.rentalBooking) continue;
      order.rentalBooking = orderRentalBooking(state, order, true);
      changed = true;
    }
    return changed;
  }

  const orderRentalBooking = D.orderRentalBooking;

  function perOrderLeaseCost(state, order, onlyLeaseId = '') {
    if (!order || order.billingMode === 'none') return { cost: 0, formal: true, wholeLeaseIds: [] };
    const booking = (settledOrder(order) && order.rentalBooking) || orderRentalBooking(state, order);
    const parts = booking.parts.filter(part => !onlyLeaseId || part.leaseId === onlyLeaseId);
    const wholeLeaseIds = [...new Set(parts.filter(part => part.settledMode === 'whole').map(part => part.leaseId).filter(Boolean))];
    const cost = parts.reduce((sum, part) => sum + part.bookedCost, 0);
    return { cost, parts, formal: true, wholeLeaseIds, actual: D.actualRentalFee(order) != null };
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
      const booking = (confirmed && entry.rentalBooking) || Q.quickRentalBooking(state, entry);
      const fee = booking.bookedCost;
      const leaseIds = leaseIdsForQuickEntry(entry);
      const pendingWhole = booking.parts.some(part => part.settledMode === 'whole');
      const income = finite(entry.income) || 0;
      const commission = D.commissionBreakdown(income, entry.commissionRate, 0, entry.otherExpenses, entry.splitCount);
      records.push({
        key: `quick:${entry.id}`,
        kind: 'quick',
        refId: entry.id,
        title: entry.note || ((entry.segments || []).length ? `${entry.segments.length} 个账号 · 快速记账` : '快速记账'),
        status: entry.status,
        confirmed,
        accountingDate: confirmed ? entryDate(entry) : '',
        workdayId: String(entry.workdayId || ''),
        createdAt: entry.createdAt || '',
        confirmedAt: entry.confirmedAt || '',
        updatedAt: entry.confirmedAt || entry.updatedAt || entry.createdAt || '',
        income,
        commissionRate: commission.commissionRate,
        commissionAmount: commission.commissionAmount,
        afterCommission: commission.afterCommission,
        takeHome: commission.takeHome,
        splitCount: commission.splitCount,
        rentalCost: fee ?? 0,
        otherExpense: Number(entry.otherExpenses) || 0,
        net: fee == null
          ? null
          : D.commissionBreakdown(income, entry.commissionRate, fee, entry.otherExpenses, entry.splitCount).net,
        orderId: entry.orderId || '',
        leaseIds,
        pendingWhole,
        rentalParts: booking.parts || [],
        incomeAllocations: entry.incomeAllocations && typeof entry.incomeAllocations === 'object'
          ? clone(entry.incomeAllocations)
          : {}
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
      const commission = D.commissionBreakdown(order.income, order.commissionRate, fee.cost, otherExpense, order.splitCount);
      records.push({
        key: `order:${order.id}`,
        kind: 'order',
        refId: order.id,
        title: order.name || '未命名订单',
        status: order.status,
        confirmed,
        accountingDate: confirmed ? orderDate(order) : '',
        workdayId: String(order.workdayId || ''),
        createdAt: order.createdAt || '',
        confirmedAt: order.completedAt || '',
        updatedAt: order.completedAt || order.updatedAt || order.createdAt || '',
        income: finite(order.income) || 0,
        commissionRate: commission.commissionRate,
        commissionAmount: commission.commissionAmount,
        afterCommission: commission.afterCommission,
        takeHome: commission.takeHome,
        splitCount: commission.splitCount,
        rentalCost: fee.cost,
        otherExpense,
        net: confirmed ? commission.net : null,
        orderId: order.id,
        leaseIds: leaseIdsForOrder(order),
        pendingWhole: fee.wholeLeaseIds.length > 0,
        quickEntryId: order.quickEntryId || '',
        rentalParts: fee.parts || [],
        incomeAllocations: order.incomeAllocations && typeof order.incomeAllocations === 'object'
          ? clone(order.incomeAllocations)
          : {}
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
        workdayId: String(settlement.workdayId || ''),
        createdAt: settlement.createdAt || '',
        confirmedAt: settlement.confirmedAt || '',
        updatedAt: settlement.confirmedAt || settlement.updatedAt || settlement.createdAt || '',
        income: 0,
        rentalCost: Number(settlement.amount) || 0,
        otherExpense: 0,
        afterCommission: 0,
        takeHome: 0,
        splitCount: 1,
        net: -(Number(settlement.amount) || 0),
        orderId: '',
        leaseIds: settlement.leaseId ? [settlement.leaseId] : [],
        rentalParts: settlement.leaseId ? [{ leaseId: settlement.leaseId, bookedCost: Number(settlement.amount) || 0 }] : []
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
        workdayId: String(expense.workdayId || ''),
        createdAt: expense.createdAt || '',
        confirmedAt: expense.confirmedAt || '',
        updatedAt: expense.confirmedAt || expense.updatedAt || expense.createdAt || '',
        income: 0,
        rentalCost: rentalExpense ? amount : 0,
        otherExpense: rentalExpense ? 0 : amount,
        afterCommission: 0,
        takeHome: 0,
        splitCount: 1,
        net: -amount,
        orderId: '',
        leaseIds: expense.leaseId ? [expense.leaseId] : [],
        rentalParts: rentalExpense && expense.leaseId
          ? [{ leaseId: expense.leaseId, bookedCost: amount }]
          : []
      });
    }
    return records.sort((a, b) =>
      String(b.accountingDate || '9999-99-99').localeCompare(String(a.accountingDate || '9999-99-99')) ||
      Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0)
    );
  }

  function summarizeRecords(records) {
    const totals = records.reduce((sum, record) => {
      sum.grossIncome += Number(record.income) || 0;
      sum.commissionAmount += Number(record.commissionAmount) || 0;
      sum.afterCommission += Number(record.afterCommission ?? ((Number(record.income) || 0) - (Number(record.commissionAmount) || 0))) || 0;
      sum.takeHome += Number(record.takeHome ?? ((Number(record.income) || 0) - (Number(record.commissionAmount) || 0))) || 0;
      sum.rentalCost += Number(record.rentalCost) || 0;
      sum.otherExpense += Number(record.otherExpense) || 0;
      sum.confirmedCount += record.confirmed ? 1 : 0;
      return sum;
    }, { grossIncome: 0, commissionAmount: 0, afterCommission: 0, takeHome: 0, rentalCost: 0, otherExpense: 0, confirmedCount: 0 });
    totals.income = totals.takeHome;
    totals.splitAdjustment = D.round2(totals.afterCommission - totals.takeHome);
    totals.net = totals.takeHome - totals.rentalCost - totals.otherExpense;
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

  function summaryForWorkday(state, workdayOrId, providedRecords = null) {
    const workdays = Array.isArray(state?.workdays) ? state.workdays.filter(item => item && typeof item === 'object') : [];
    const requestedId = typeof workdayOrId === 'string' ? workdayOrId : String(workdayOrId?.id || '');
    const workday = workdays.find(item => String(item.id || '') === requestedId) || null;
    const all = providedRecords || unifiedRecords(state);
    if (!workday?.id || !dateKey(workday.businessDate)) {
      const empty = summarizeRecords([]);
      empty.pendingCount = all.filter(record => !record.confirmed).length;
      empty.pendingWhole = pendingWholeCount(state);
      return empty;
    }

    // Old records have no workdayId. Give a date's unmarked history to the
    // earliest workday on that date so summaries never count it twice.
    const sameDate = workdays
      .filter(item => dateKey(item.businessDate) === dateKey(workday.businessDate))
      .sort((a, b) =>
        Date.parse(a.openedAt || 0) - Date.parse(b.openedAt || 0) ||
        String(a.id || '').localeCompare(String(b.id || ''))
      );
    const legacyOwnerId = String((sameDate[0] || workday).id || '');
    const belongs = record =>
      record.workdayId
        ? record.workdayId === String(workday.id)
        : legacyOwnerId === String(workday.id) && record.accountingDate === dateKey(workday.businessDate);
    const confirmed = all.filter(record => record.confirmed && belongs(record));
    const result = summarizeRecords(confirmed);
    result.pendingCount = all.filter(record => !record.confirmed && belongs(record)).length;
    result.pendingWhole = pendingWholeCount(state);
    result.workdayId = String(workday.id);
    result.businessDate = dateKey(workday.businessDate);
    return result;
  }

  function pendingWholeCount(state) {
    return (state?.rentalLeases || []).filter(lease =>
      settlementMode(lease) === 'whole' &&
      !lease.returnedAt &&
      !(state?.rentalSettlements || []).some(item => item?.leaseId === lease.id && item?.cycleId === cycleId(lease) && item?.status === 'confirmed')
    ).length;
  }

  function currentWorkdaySummary(state, now = new Date(), providedRecords = null) {
    const active = (state?.workdays || [])
      .filter(workday => workday?.status === 'active' && dateKey(workday?.businessDate))
      .sort((a, b) => Date.parse(b.openedAt || 0) - Date.parse(a.openedAt || 0))[0];
    if (active) return summaryForWorkday(state, active, providedRecords);
    return summaryForDate(state, dateKey(now), providedRecords);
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
    return leaseSummary(state, leaseId).orders.some(row => row.confirmed && row.cost > 0);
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

  function commissionForLease(record, leaseId, leaseIds, attributed) {
    const result = D.commissionBreakdown(attributed, record.commissionRate, 0, 0, record.splitCount);
    if (leaseIds.length < 2 || (!result.commissionRate && result.splitCount === 1)) return result;
    const sortedIds = [...leaseIds].sort();
    const shares = sortedIds.map(id => incomeForLease(record, id, leaseIds).amount);
    const income = Number(record.income) || 0;
    const unassigned = income - shares.reduce((sum, value) => sum + value, 0);
    if (unassigned > 0.0000001) shares.push(unassigned);
    const index = sortedIds.indexOf(leaseId);
    const total = D.commissionBreakdown(income, record.commissionRate, 0, 0, record.splitCount);
    result.takeHome = D.allocateMoney(total.takeHome, shares)[index];
    result.commissionAmount = D.allocateMoney(total.commissionAmount, shares)[index];
    return result;
  }

  function leaseCharge(booking, leaseId) {
    const parts = booking.parts.filter(part => part.leaseId === leaseId);
    const whole = parts.length > 0 && parts.every(part => part.settledMode === 'whole' && !part.bookedCost);
    const cost = whole || parts.some(part => part.bookedCost == null) ? null :
      parts.reduce((sum, part) => sum + part.bookedCost, 0);
    return { whole, cost };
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
    let takeHomeIncome = 0;
    let commissionAmount = 0;
    let formalCost = 0;
    let unallocatedCount = 0;
    const orders = [...byOrder.values()].map(({ order, segments }) => {
      const leaseIds = leaseIdsForOrder(order);
      const allocation = incomeForLease(order, leaseId, leaseIds);
      const confirmed = settledOrder(order);
      const attributedCommission = commissionForLease(order, leaseId, leaseIds, allocation.amount);
      if (confirmed) {
        confirmedIncome += allocation.amount;
        takeHomeIncome += attributedCommission.takeHome || 0;
        commissionAmount += attributedCommission.commissionAmount;
        if (allocation.ambiguous) unallocatedCount += 1;
      }
      const booking = (confirmed && order.rentalBooking) || orderRentalBooking(state, order);
      const { whole, cost: segmentCost } = leaseCharge(booking, leaseId);
      if (confirmed && segmentCost != null) formalCost += segmentCost;
      return {
        sourceKind: 'order',
        orderId: order.id,
        name: order.name || '未命名订单',
        status: order.status,
        confirmed,
        income: Number(order.income) || 0,
        attributedIncome: allocation.amount,
        commissionAmount: attributedCommission.commissionAmount,
        takeHome: attributedCommission.takeHome,
        splitCount: attributedCommission.splitCount,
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
      const attributedCommission = commissionForLease(entry, leaseId, leaseIds, allocation.amount);
      if (confirmed) {
        confirmedIncome += allocation.amount;
        takeHomeIncome += attributedCommission.takeHome || 0;
        commissionAmount += attributedCommission.commissionAmount;
        if (allocation.ambiguous) unallocatedCount += 1;
      }
      const booking = (confirmed && entry.rentalBooking) || Q.quickRentalBooking(state, entry);
      const { whole, cost: segmentCost } = leaseCharge(booking, leaseId);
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
        commissionAmount: attributedCommission.commissionAmount,
        takeHome: attributedCommission.takeHome,
        splitCount: attributedCommission.splitCount,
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
    const settledCost = formalCost + (settlement?.status === 'confirmed' ? Number(settlement.amount) || 0 : 0);
    const pendingWhole = settlementMode(lease) === 'whole' && (!settlement || settlement.status !== 'confirmed');
    const confirmedOrders = orders.filter(order => order.confirmed);
    const cost = settledCost + independentCost;
    return {
      lease,
      orderCount: orders.length,
      confirmedOrderCount: confirmedOrders.length,
      income: D.round2(takeHomeIncome),
      grossIncome: D.round2(confirmedIncome),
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
      profit: D.round2(takeHomeIncome - cost),
      orders
    };
  }

  function leaseBalanceSummary(state, leaseOrId) {
    const lease = typeof leaseOrId === 'string' ? leaseById(state, leaseOrId) : leaseOrId;
    if (!lease) return null;
    const leaseId = lease.id;
    const accounting = leaseSummary(state, leaseId);
    const orderIds = new Set((state?.orders || []).map(order => order?.id).filter(Boolean));
    const cashCandidates = [];
    const totalCandidates = [];
    let linkedSegments = 0;

    for (const entry of state?.quickEntries || []) {
      if (!entry || entry.sample || entry.status !== 'confirmed') continue;
      if (entry.orderId && orderIds.has(entry.orderId)) continue;
      if (!leaseIdsForQuickEntry(entry).includes(leaseId)) continue;
      const segments = (entry.segments || []).filter(segment =>
        segment?.rentalLeaseId === leaseId || (!segment?.rentalLeaseId && entry.rentalLeaseId === leaseId)
      );
      for (const segment of segments) {
        linkedSegments += 1;
        const at = segment.useEndedAt || segment.endedAt || entry.confirmedAt || entry.updatedAt || entry.createdAt || '';
        const cash = balanceNumber(segment.endCashBalance ?? segment.endBalance);
        const total = balanceNumber(segment.endTotal);
        if (cash != null) cashCandidates.push({ value: cash, at, source: 'record', entryId: entry.id, segmentId: segment.id });
        if (total != null) totalCandidates.push({ value: total, at, source: 'record', entryId: entry.id, segmentId: segment.id });
      }
    }

    for (const order of state?.orders || []) {
      if (!order || order.sample || !settledOrder(order)) continue;
      const segments = (order.segments || []).filter(segment => segment?.rentalLeaseId === leaseId);
      for (const segment of segments) {
        linkedSegments += 1;
        const at = segment.useEndedAt || segment.endedAt || order.completedAt || order.updatedAt || order.createdAt || '';
        const cash = balanceNumber(segment.endCashBalance ?? segment.endBalance);
        const total = balanceNumber(segment.endTotal);
        if (cash != null) cashCandidates.push({ value: cash, at, source: 'record', orderId: order.id, segmentId: segment.id });
        if (total != null) totalCandidates.push({ value: total, at, source: 'record', orderId: order.id, segmentId: segment.id });
      }
    }

    const calibration = R.normalizeCalibration(lease.balanceCalibration);
    const latest = candidates => candidates
      .map(candidate => ({ ...candidate, time: Date.parse(candidate.at || 0) || 0 }))
      .sort((a, b) => b.time - a.time)[0] || null;
    const latestCash = latest(cashCandidates);
    const latestTotal = latest(totalCandidates);
    const calibrationTime = Date.parse(calibration?.at || 0) || 0;
    const choose = (record, calibrated) => {
      if (record && (calibrated == null || record.time > calibrationTime)) return record;
      if (calibrated != null) return { value: calibrated, at: calibration?.at || '', source: 'calibration' };
      return record || null;
    };
    const currentCash = choose(latestCash, calibration?.haufcoin);
    const currentTotal = choose(latestTotal, calibration?.totalAsset);
    const initialHaufcoin = balanceNumber(lease.initialHaufcoin);
    const initialTotalAsset = balanceNumber(lease.initialTotalAsset);
    const percent = (remaining, initial) =>
      remaining == null || initial == null || initial <= 0
        ? null
        : Math.max(0, Math.min(100, remaining / initial * 100));
    const consumed = (initial, remaining) =>
      initial == null || remaining == null ? null : Math.max(0, initial - remaining);

    const currentHaufcoin = currentCash?.value ?? initialHaufcoin;
    const currentTotalAsset = currentTotal?.value ?? initialTotalAsset;
    const haufcoinPercent = percent(currentHaufcoin, initialHaufcoin);
    const totalAssetPercent = percent(currentTotalAsset, initialTotalAsset);
    const lowHaufcoin = initialHaufcoin != null && currentHaufcoin != null && initialHaufcoin > 0 && currentHaufcoin < initialHaufcoin * 0.2;
    const lowTotalAsset = initialTotalAsset != null && currentTotalAsset != null && initialTotalAsset > 0 && currentTotalAsset < initialTotalAsset * 0.2;

    return {
      lease,
      initialHaufcoin,
      initialTotalAsset,
      currentHaufcoin,
      currentTotalAsset,
      haufcoinPercent,
      totalAssetPercent,
      haufcoinSource: currentCash?.source || (initialHaufcoin != null ? 'initial' : 'none'),
      totalAssetSource: currentTotal?.source || (initialTotalAsset != null ? 'initial' : 'none'),
      haufcoinAt: currentCash?.at || '',
      totalAssetAt: currentTotal?.at || '',
      consumedHaufcoin: consumed(initialHaufcoin, currentHaufcoin),
      consumedTotalAsset: consumed(initialTotalAsset, currentTotalAsset),
      lowHaufcoin,
      lowTotalAsset,
      lowBalance: lowHaufcoin || lowTotalAsset,
      linkedSegmentCount: linkedSegments,
      confirmedOrderCount: accounting?.confirmedOrderCount || 0,
      income: accounting?.income || 0,
      rentalCost: accounting?.cost || 0,
      net: accounting?.profit || 0,
      calibration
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
    order.splitCount = D.normalizeSplitCount(entry.splitCount);
    order.expenses = Number(entry.otherExpenses) || 0;
    const wholeLease = orderRentalBooking(next, order).parts.every(part => part.settledMode === 'whole');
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
      const captured = entry.rentalBooking;
      const basisMatches = captured && (order.segments || []).length === captured.parts.length &&
        order.segments.every((segment, i) => (segment.rentalLeaseId || '') === captured.parts[i].leaseId);
      order.rentalBooking = orderRentalBooking(next, order, false, basisMatches ? captured : null);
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
    summaryForWorkday,
    currentWorkdaySummary,
    summaryForPeriod,
    summarizeRecords,
    perOrderLeaseCost,
    orderRentalBooking,
    settlementEstimate,
    upsertRentalSettlement,
    existingSettlement,
    hasFormalPerOrderCost,
    deleteRentalSettlement,
    restoreRentalSettlement,
    leaseSummary,
    leaseBalanceSummary,
    saveLinkedQuickOrder,
    setOrderIncomeAllocations
  };
});
