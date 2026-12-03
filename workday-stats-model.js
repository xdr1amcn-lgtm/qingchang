/* 接单日状态机与多周期收益统计；浏览器和 Node 共用。 */
(function attachWorkdayStats(root, factory) {
  const api = typeof module === 'object' && module.exports
    ? factory(
        require('./domain'),
        require('./accounting-ledger'),
        require('./rental-model')
      )
    : factory(
        root.qingchangDomain,
        root.QingchangAccountingLedger,
        root.QingchangRentalModel
      );
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.QingchangWorkdayStats = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, (D, A, R) => {
  const IDLE_SPLIT_HOURS = 6;
  const STATS_MODES = ['workday', '7d', '30d', 'custom'];
  const MAX_CUSTOM_DAYS = 366;
  const DAY_MS = 24 * 60 * 60 * 1000;

  const clone = value => typeof structuredClone === 'function'
    ? structuredClone(value)
    : JSON.parse(JSON.stringify(value));

  function makeId() {
    try {
      if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    } catch (_) {}
    return `workday-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
  }

  function dateKey(value) {
    if (!value) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return String(value);
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  function validDateKey(value) {
    const key = dateKey(value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return '';
    const date = new Date(`${key}T12:00:00`);
    return dateKey(date) === key ? key : '';
  }

  function isoValue(value, fallback = '') {
    const date = value instanceof Date ? value : new Date(value || fallback || 0);
    return Number.isNaN(date.getTime()) ? '' : date.toISOString();
  }

  function dayKey(date = new Date()) {
    return dateKey(date);
  }

  function normalizeWorkdays(source) {
    const state = clone(source || {});
    const sourceRows = Array.isArray(state.workdays) ? state.workdays : [];
    const usedIds = new Set();
    const rows = sourceRows
      .filter(row => row && typeof row === 'object')
      .map((row, index) => {
        const openedAt = isoValue(row.openedAt, new Date(0).toISOString()) || new Date(0).toISOString();
        const businessDate = validDateKey(row.businessDate) || dateKey(openedAt) || dayKey(new Date());
        let id = String(row.id || '').trim();
        if (!id) id = `workday-${businessDate}-${Date.parse(openedAt) || index}`;
        let uniqueId = id;
        let suffix = 2;
        while (usedIds.has(uniqueId)) uniqueId = `${id}-${suffix++}`;
        usedIds.add(uniqueId);
        return {
          ...row,
          id: uniqueId,
          businessDate,
          openedAt,
          closedAt: row.closedAt ? isoValue(row.closedAt) : '',
          status: row.status === 'active' ? 'active' : 'closed'
        };
      })
      .sort((a, b) => Date.parse(b.openedAt) - Date.parse(a.openedAt));

    const active = rows.filter(row => row.status === 'active');
    if (active.length > 1) {
      const latest = active[0];
      for (const row of active.slice(1)) {
        row.status = 'closed';
        row.closedAt = row.closedAt || latest.openedAt;
      }
    }
    state.workdays = rows;
    return state;
  }

  function activeWorkday(state) {
    return (state?.workdays || [])
      .filter(workday => workday?.status === 'active')
      .sort((a, b) => Date.parse(b.openedAt || 0) - Date.parse(a.openedAt || 0))[0] || null;
  }

  function activityRecords(state, workdayId) {
    const rows = [
      ...(state?.quickEntries || []),
      ...(state?.orders || []),
      ...(state?.rentalSettlements || []),
      ...(state?.accountingExpenses || [])
    ];
    return rows.filter(record =>
      record &&
      !record.sample &&
      String(record.workdayId || '') === String(workdayId || '')
    );
  }

  function lastActivityAt(state, workday) {
    const times = activityRecords(state, workday?.id)
      .map(record => record.confirmedAt || record.completedAt || record.updatedAt || record.createdAt || '')
      .filter(Boolean)
      .map(value => ({ value, time: Date.parse(value) }))
      .filter(item => Number.isFinite(item.time));
    times.sort((a, b) => b.time - a.time);
    return times[0]?.value || workday?.openedAt || '';
  }

  function workdayPromptState(state, now = new Date()) {
    const normalized = normalizeWorkdays(state);
    const workday = activeWorkday(normalized);
    if (!workday) return { needsConfirm: false, elapsedHours: 0, workday: null };
    const last = Date.parse(lastActivityAt(normalized, workday) || 0);
    const current = now instanceof Date ? now.getTime() : Date.parse(now);
    const elapsedHours = Number.isFinite(last) && Number.isFinite(current)
      ? Math.max(0, (current - last) / 3600000)
      : 0;
    return {
      needsConfirm: elapsedHours > IDLE_SPLIT_HOURS,
      elapsedHours: Math.round(elapsedHours * 10) / 10,
      workday
    };
  }

  function ensureActiveWorkday(state, now = new Date()) {
    const next = normalizeWorkdays(state);
    const existing = activeWorkday(next);
    if (existing) return { state: next, workday: existing, created: false };
    const at = isoValue(now, new Date().toISOString());
    const workday = {
      id: makeId(),
      businessDate: dayKey(at),
      openedAt: at,
      closedAt: '',
      status: 'active'
    };
    next.workdays.unshift(workday);
    return { state: next, workday, created: true };
  }

  function summarySnapshot(summary = {}) {
    return {
      net: D.round2(Number(summary.net) || 0),
      income: D.round2(Number(summary.takeHome ?? summary.income) || 0),
      rentalCost: D.round2(Number(summary.rentalCost) || 0),
      otherExpense: D.round2(Number(summary.otherExpense) || 0),
      orderCount: Number(summary.orderCount) || 0
    };
  }

  function closeActiveWorkday(state, now = new Date()) {
    const next = normalizeWorkdays(state);
    const workday = activeWorkday(next);
    if (!workday) {
      const summary = A.summarizeRecords([]);
      return { state: next, workday: null, summary: summarySnapshot(summary) };
    }
    const at = isoValue(now, new Date().toISOString());
    for (const row of next.workdays) {
      if (row.id === workday.id) {
        row.status = 'closed';
        row.closedAt = at;
      }
    }
    const closed = next.workdays.find(row => row.id === workday.id);
    const summary = A.summaryForWorkday(next, closed);
    const confirmed = recordsForWorkday(next, closed);
    return {
      state: next,
      workday: closed,
      summary: summarySnapshot({ ...summary, orderCount: orderCount(confirmed) })
    };
  }

  function startNewWorkday(state, now = new Date()) {
    const closed = closeActiveWorkday(state, now);
    const opened = ensureActiveWorkday(closed.state, now);
    return {
      state: opened.state,
      workday: opened.workday,
      closedWorkday: closed.workday,
      previousSummary: closed.summary,
      created: opened.created
    };
  }

  function accountingDateForWorkday(state, now = new Date()) {
    const workday = activeWorkday(normalizeWorkdays(state));
    return workday?.businessDate || dayKey(now);
  }

  function addDays(key, amount) {
    const date = new Date(`${key}T12:00:00`);
    date.setDate(date.getDate() + amount);
    return dayKey(date);
  }

  function inclusiveDays(start, end) {
    return Math.round((new Date(`${end}T12:00:00`) - new Date(`${start}T12:00:00`)) / DAY_MS) + 1;
  }

  function dateRange(start, end) {
    const rows = [];
    for (let key = start; key <= end; key = addDays(key, 1)) rows.push(key);
    return rows;
  }

  function recordsForWorkday(state, workday, sourceRecords = null) {
    const all = sourceRecords || A.unifiedRecords(state);
    const sameDate = (state?.workdays || [])
      .filter(item => dateKey(item.businessDate) === dateKey(workday.businessDate))
      .sort((a, b) =>
        Date.parse(a.openedAt || 0) - Date.parse(b.openedAt || 0) ||
        String(a.id || '').localeCompare(String(b.id || ''))
      );
    const legacyOwnerId = String((sameDate[0] || workday).id || '');
    return all.filter(record => record.confirmed && (
      record.workdayId
        ? record.workdayId === String(workday.id)
        : legacyOwnerId === String(workday.id) && record.accountingDate === dateKey(workday.businessDate)
    ));
  }

  function orderCount(records) {
    return records.filter(record =>
      record.confirmed && ['quick', 'order'].includes(record.kind)
    ).length;
  }

  function settledWholeLeaseIds(state) {
    const cycles = new Map((state?.rentalLeases || []).filter(lease => lease?.id)
      .map(lease => [lease.id, lease.cycleId || `cycle-${lease.id}`]));
    const settled = new Set();
    for (const item of state?.rentalSettlements || []) {
      if (item?.status !== 'confirmed' || !item.leaseId) continue;
      const cycle = cycles.get(item.leaseId);
      if (!cycle || !item.cycleId || item.cycleId === cycle) settled.add(item.leaseId);
    }
    return settled;
  }

  function totalsFor(records, settledLeaseIds) {
    const summary = A.summarizeRecords(records);
    const count = orderCount(records);
    const net = D.round2(Number(summary.net) || 0);
    let pending = 0;
    for (const record of records) {
      for (const part of record.rentalParts || []) {
        // A historical order may already have booked a whole-lease payment.
        if (part.settledMode === 'whole' && part.leaseId && !settledLeaseIds.has(part.leaseId)
          && !(part.bookedCost > 0) && Number.isFinite(part.amount) && part.amount > 0) {
          pending += part.amount;
        }
      }
    }
    const pendingWholeRentalEstimate = D.round2(pending);
    return {
      net,
      pendingWholeRentalEstimate,
      estimatedNetAfterPending: D.round2(net - pendingWholeRentalEstimate),
      grossIncome: D.round2(Number(summary.grossIncome) || 0),
      commissionFee: D.round2(Number(summary.commissionAmount) || 0),
      afterCommissionIncome: D.round2(Number(summary.afterCommission) || 0),
      takeHomeIncome: D.round2(Number(summary.takeHome) || 0),
      splitAdjustment: D.round2(Number(summary.splitAdjustment) || 0),
      rentalCost: D.round2(Number(summary.rentalCost) || 0),
      otherExpense: D.round2(Number(summary.otherExpense) || 0),
      orderCount: count,
      avgOrderNet: count > 0 ? D.round2(net / count) : 0
    };
  }

  function inferLeaseMode(lease) {
    const requested = lease?.billingMode || lease?.rentalMode || lease?.defaultBillingMode;
    if (['none', 'manual', 'asset', 'cash-items', 'balance-items', 'balance-manual'].includes(requested)) {
      return requested;
    }
    if (requested === 'coin' || requested === 'pure-coin') return 'balance-manual';
    if (requested === 'actual') return 'manual';
    if (Number(lease?.defaultCoinPerYuan) > 0 || lease?.initialHaufcoin != null) return 'balance-manual';
    if (lease?.initialTotalAsset != null) return 'asset';
    return 'manual';
  }

  function allocationWeights(record, leaseIds) {
    const allocations = record.incomeAllocations && typeof record.incomeAllocations === 'object'
      ? record.incomeAllocations
      : {};
    const weights = leaseIds.map(id => Math.max(0, Number(allocations[id]) || 0));
    return weights.some(value => value > 0) ? weights : leaseIds.map(() => 1);
  }

  function rentalWeights(record, leaseIds) {
    const totals = new Map();
    for (const part of record.rentalParts || []) {
      const id = String(part?.leaseId || '');
      if (!id || !leaseIds.includes(id)) continue;
      totals.set(id, (totals.get(id) || 0) + Math.max(0, Number(part.bookedCost) || 0));
    }
    const weights = leaseIds.map(id => totals.get(id) || 0);
    return weights.some(value => value > 0) ? weights : leaseIds.map(() => 1);
  }

  function leaseRankingFor(state, records) {
    const groups = new Map();
    for (const record of records) {
      const leaseIds = [...new Set((record.leaseIds || []).filter(Boolean))];
      if (!leaseIds.length) continue;
      const incomeWeights = allocationWeights(record, leaseIds);
      const incomeShares = D.allocateMoney(Number(record.takeHome) || 0, incomeWeights);
      const costShares = D.allocateMoney(Number(record.rentalCost) || 0, rentalWeights(record, leaseIds));
      const expenseShares = D.allocateMoney(Number(record.otherExpense) || 0, incomeWeights);
      leaseIds.forEach((leaseId, index) => {
        const group = groups.get(leaseId) || {
          leaseId,
          name: '',
          orderCount: 0,
          income: 0,
          rentalCost: 0,
          otherExpense: 0,
          net: 0
        };
        group.orderCount += 1;
        group.income += incomeShares[index];
        group.rentalCost += costShares[index];
        group.otherExpense += expenseShares[index];
        groups.set(leaseId, group);
      });
    }

    return [...groups.values()].map(group => {
      const lease = (state?.rentalLeases || []).find(item => item?.id === group.leaseId) || null;
      const balances = A.leaseBalanceSummary(state, lease || group.leaseId);
      const mode = inferLeaseMode(lease);
      const remainingBalance = mode === 'asset'
        ? balances?.currentTotalAsset ?? balances?.currentHaufcoin ?? null
        : balances?.currentHaufcoin ?? balances?.currentTotalAsset ?? null;
      const remainingUnit = mode === 'asset' ? '总资产' : '哈夫币';
      return {
        leaseId: group.leaseId,
        name: lease ? R.displayName(lease) : '已删除租号',
        orderCount: group.orderCount,
        income: D.round2(group.income),
        rentalCost: D.round2(group.rentalCost),
        net: D.round2(group.income - group.rentalCost - group.otherExpense),
        remainingBalance,
        remainingUnit,
        lowBalance: remainingBalance != null && (
          remainingBalance === 0 ||
          (remainingUnit === '哈夫币' && remainingBalance <= 10000000)
        )
      };
    }).sort((a, b) =>
      b.net - a.net ||
      b.income - a.income ||
      a.name.localeCompare(b.name, 'zh-CN')
    );
  }

  function dailySeriesFor(records, dates, settledLeaseIds) {
    return dates.map(date => {
      const dayRecords = records.filter(record => record.accountingDate === date);
      const totals = totalsFor(dayRecords, settledLeaseIds);
      return {
        date,
        shortLabel: date.slice(5).replace('-', '/'),
        net: totals.net,
        income: D.round2(dayRecords.reduce((sum, record) => sum + (Number(record.takeHome) || 0), 0)),
        rentalCost: totals.rentalCost,
        pendingWholeRentalEstimate: totals.pendingWholeRentalEstimate,
        otherExpense: totals.otherExpense,
        count: totals.orderCount
      };
    });
  }

  function rangeLabel(mode, start, end) {
    if (mode === 'workday') return '本接单日';
    if (mode === '7d') return `近 7 天 · ${start.slice(5)} 至 ${end.slice(5)}`;
    if (mode === '30d') return `近 30 天 · ${start.slice(5)} 至 ${end.slice(5)}`;
    return `自定义 · ${start} 至 ${end}`;
  }

  function buildStatsReport(source, options = {}) {
    const now = options.now instanceof Date ? options.now : new Date(options.now || Date.now());
    const state = normalizeWorkdays(source);
    const mode = STATS_MODES.includes(options.mode) ? options.mode : 'workday';
    const all = A.unifiedRecords(state).filter(record => record.confirmed);
    let startDate = dayKey(now);
    let endDate = startDate;
    let records = [];
    let workday = null;

    if (mode === 'workday') {
      workday = activeWorkday(state);
      if (!workday) {
        workday = [...state.workdays]
          .filter(item => item.status === 'closed')
          .sort((a, b) => Date.parse(b.openedAt || 0) - Date.parse(a.openedAt || 0))[0] || null;
      }
      if (workday) {
        startDate = workday.businessDate;
        endDate = startDate;
        records = recordsForWorkday(state, workday, all);
      } else {
        records = all.filter(record => record.accountingDate === startDate);
      }
    } else {
      if (mode === 'custom') {
        const first = validDateKey(options.startDate);
        const last = validDateKey(options.endDate);
        if (!first || !last) throw new Error('请选择完整的开始和结束日期');
        startDate = first <= last ? first : last;
        endDate = first <= last ? last : first;
      } else {
        const active = activeWorkday(state);
        const anchor = validDateKey(options.anchorDate) || active?.businessDate || dayKey(now);
        const days = mode === '7d' ? 7 : 30;
        endDate = anchor;
        startDate = addDays(anchor, -(days - 1));
      }
      const days = inclusiveDays(startDate, endDate);
      if (days > MAX_CUSTOM_DAYS) throw new Error(`日期范围最多 ${MAX_CUSTOM_DAYS} 天`);
      records = all.filter(record => record.accountingDate >= startDate && record.accountingDate <= endDate);
    }

    const dates = dateRange(startDate, endDate);
    const settledLeaseIds = settledWholeLeaseIds(state);
    const totals = totalsFor(records, settledLeaseIds);
    const totalCost = totals.rentalCost + totals.otherExpense;
    return {
      range: {
        mode,
        startDate,
        endDate,
        days: dates.length,
        label: rangeLabel(mode, startDate, endDate),
        workdayId: workday?.id || '',
        isActiveWorkday: workday?.status === 'active'
      },
      totals,
      dailySeries: dailySeriesFor(records, dates, settledLeaseIds),
      breakdown: {
        grossIncome: totals.grossIncome,
        commissionFee: totals.commissionFee,
        rentalCost: totals.rentalCost,
        otherExpense: totals.otherExpense,
        net: totals.net,
        costRatio: totals.grossIncome > 0
          ? D.round2(totalCost / totals.grossIncome * 100)
          : 0
      },
      leaseRanking: leaseRankingFor(state, records)
    };
  }

  return {
    IDLE_SPLIT_HOURS,
    STATS_MODES,
    dayKey,
    normalizeWorkdays,
    activeWorkday,
    lastActivityAt,
    workdayPromptState,
    ensureActiveWorkday,
    closeActiveWorkday,
    startNewWorkday,
    accountingDateForWorkday,
    settledWholeLeaseIds,
    buildStatsReport
  };
});
