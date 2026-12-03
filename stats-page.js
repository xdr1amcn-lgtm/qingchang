(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.QingchangStatsPage = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  function statsApi() {
    if (typeof window !== 'undefined' && window.QingchangWorkdayStats) return window.QingchangWorkdayStats;
    if (typeof globalThis !== 'undefined' && globalThis.QingchangWorkdayStats) return globalThis.QingchangWorkdayStats;
    if (typeof require === 'function') return require('./workday-stats-model.js');
    return null;
  }

  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));
  const money = value => {
    const number = Number(value);
    if (!Number.isFinite(number)) return '¥0.00';
    return `${number < 0 ? '-' : ''}¥${Math.abs(number).toFixed(2)}`;
  };
  const clamp = (value, min, max) => Math.max(min, Math.min(max, Number(value) || 0));
  const pct = (value, total) => total > 0 ? clamp(value / total * 100, 0, 100) : 0;
  const fmtDate = key => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(key || ''))) return '日期未知';
    return `${key.slice(5, 7)}月${key.slice(8, 10)}日`;
  };
  const balanceText = (value, unit = '哈夫币') => {
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0) return '未登记';
    const amount = number >= 100000000
      ? `${Number((number / 100000000).toFixed(2))} 亿`
      : number >= 10000
        ? `${Math.round(number / 10000).toLocaleString('zh-CN')} 万`
        : number.toLocaleString('zh-CN');
    return `${amount} ${unit}`;
  };

  function todayKey(date = new Date()) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  function addDays(key, amount) {
    const date = new Date(`${key}T12:00:00`);
    date.setDate(date.getDate() + Number(amount || 0));
    return todayKey(date);
  }

  function normalizeUi(value = {}, now = new Date()) {
    const mode = ['workday', '7d', '30d', 'custom'].includes(value.mode) ? value.mode : 'workday';
    const endDate = /^\d{4}-\d{2}-\d{2}$/.test(String(value.endDate || ''))
      ? value.endDate
      : todayKey(now);
    const startDate = /^\d{4}-\d{2}-\d{2}$/.test(String(value.startDate || ''))
      ? value.startDate
      : addDays(endDate, -6);
    return { mode, startDate, endDate };
  }

  function buildReport(state, ui = {}, now = new Date()) {
    const W = statsApi();
    if (!W?.buildStatsReport) throw new Error('收益统计暂时无法读取');
    const normalized = normalizeUi(ui, now);
    return W.buildStatsReport(state, {
      mode: normalized.mode,
      startDate: normalized.startDate,
      endDate: normalized.endDate,
      now
    });
  }

  function metricCard(label, value, note = '', extraClass = '') {
    return `<article class="stats-metric ${extraClass}"><span>${esc(label)}</span><strong class="tabular-nums">${esc(value)}</strong>${note ? `<small>${esc(note)}</small>` : ''}</article>`;
  }

  function trendChart(report) {
    const rows = Array.isArray(report.dailySeries) ? report.dailySeries : [];
    const hasData = rows.some(row =>
      Number(row.net) !== 0 ||
      Number(row.income) !== 0 ||
      Number(row.rentalCost) !== 0 ||
      Number(row.otherExpense) !== 0 ||
      Number(row.count) !== 0
    );
    if (!hasData) {
      return `<div class="stats-empty" data-stats-empty>
        <span class="stats-empty-mark" aria-hidden="true">↗</span>
        <b>这个周期还没有收益记录</b>
        <p>完成一单后，这里会按接单日画出每天的净赚变化。</p>
      </div>`;
    }

    const width = 960;
    const height = 258;
    const left = 52;
    const right = 22;
    const top = 24;
    const bottom = 38;
    const innerW = width - left - right;
    const innerH = height - top - bottom;
    const values = rows.map(row => Number(row.net) || 0);
    const maxPositive = Math.max(1, ...values.filter(value => value > 0));
    const maxNegative = Math.min(0, ...values.filter(value => value < 0));
    const span = maxPositive - maxNegative || 1;
    const zeroY = top + (maxPositive / span) * innerH;
    const slot = innerW / Math.max(1, rows.length);
    const barWidth = Math.min(22, Math.max(3, slot * .54));
    const labelEvery = rows.length > 14 ? 5 : 1;
    const showValueLabels = rows.length <= 10;
    const compactMoney = value => {
      const amount = Number(value) || 0;
      if (Math.abs(amount) >= 10000) {
        const wan = amount / 10000;
        return `¥${Number.isInteger(wan) ? wan : wan.toFixed(1)}万`;
      }
      return `¥${Number.isInteger(amount) ? amount : amount.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}`;
    };
    const bars = rows.map((row, index) => {
      const value = Number(row.net) || 0;
      const rawHeight = Math.abs(value) / span * innerH;
      const barHeight = value === 0 ? 0 : Math.max(2, rawHeight);
      const x = left + slot * index + (slot - barWidth) / 2;
      const y = value >= 0 ? zeroY - barHeight : zeroY;
      const pending = row.pendingWholeRentalEstimate > 0;
      const pendingLabel = pending ? `还号待结约 ${money(row.pendingWholeRentalEstimate)}` : '';
      const label = `${fmtDate(row.date)} · 净赚 ${money(value)} · ${Number(row.count) || 0} 单 · 号费 ${money(row.rentalCost)}${pending ? ` · ${pendingLabel}` : ''}`;
      const showLabel = index % labelEvery === 0 || index === rows.length - 1;
      const tipWidth = Math.max(154, Math.min(210, String(label).length * 7.2));
      const tipX = clamp(x + barWidth / 2 - tipWidth / 2, 4, width - tipWidth - 4);
      const tipHeight = pending ? 52 : 38;
      const tipY = value >= 0 ? Math.max(3, y - tipHeight - 10) : Math.min(height - tipHeight - 8, y + barHeight + 8);
      const showValue = showValueLabels && value > 0;
      return `<g class="stats-chart-point${value < 0 ? ' is-negative' : ''}${value === 0 ? ' is-zero' : ''}" tabindex="0" role="img" aria-label="${esc(label)}" data-stats-day="${esc(row.date)}" data-stats-zero="${value === 0}">
        <rect class="stats-chart-hit" x="${(left + slot * index).toFixed(2)}" y="${top}" width="${slot.toFixed(2)}" height="${innerH.toFixed(2)}" fill="transparent"></rect>
        ${value === 0 ? '' : `<rect class="stats-chart-bar" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${barWidth.toFixed(2)}" height="${barHeight.toFixed(2)}" rx="${Math.min(5, barWidth / 2).toFixed(2)}"></rect>`}
        ${showValue ? `<text class="stats-chart-value" x="${(x + barWidth / 2).toFixed(2)}" y="${Math.max(11, y - 6).toFixed(2)}" text-anchor="middle">${esc(compactMoney(value))}</text>` : ''}
        ${showLabel ? `<text class="stats-chart-date" x="${(x + barWidth / 2).toFixed(2)}" y="${height - 14}" text-anchor="middle">${esc(row.shortLabel || fmtDate(row.date))}</text>` : ''}
        <g class="stats-chart-tip" transform="translate(${tipX.toFixed(2)} ${tipY.toFixed(2)})" aria-hidden="true">
          <rect width="${tipWidth.toFixed(2)}" height="${tipHeight}" rx="10"></rect>
          <text x="10" y="15">${esc(fmtDate(row.date))} · ${esc(money(value))}</text>
          <text class="is-muted" x="10" y="29">${Number(row.count) || 0} 单 · 号费 ${esc(money(row.rentalCost))}</text>
          ${pending ? `<text class="is-muted" x="10" y="43">${esc(pendingLabel)}</text>` : ''}
        </g>
      </g>`;
    }).join('');
    const topLabel = `${maxPositive >= 1000 ? `${(maxPositive / 1000).toFixed(1)}k` : Math.round(maxPositive)}`;
    return `<div class="stats-chart-wrap" data-stats-trend>
      <svg class="stats-trend-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(report.range.label)}每日净赚趋势">
        <line class="stats-chart-grid" x1="${left}" y1="${top}" x2="${width - right}" y2="${top}"></line>
        <line class="stats-chart-grid is-zero" x1="${left}" y1="${zeroY.toFixed(2)}" x2="${width - right}" y2="${zeroY.toFixed(2)}"></line>
        <line class="stats-chart-grid" x1="${left}" y1="${(top + innerH).toFixed(2)}" x2="${width - right}" y2="${(top + innerH).toFixed(2)}"></line>
        <text class="stats-chart-axis" x="${left - 10}" y="${top + 4}" text-anchor="end">¥${esc(topLabel)}</text>
        <text class="stats-chart-axis" x="${left - 10}" y="${(top + innerH).toFixed(2)}" text-anchor="end">${maxNegative < 0 ? `-¥${Math.abs(Math.round(maxNegative))}` : '¥0'}</text>
        ${bars}
      </svg>
    </div>`;
  }

  function composition(report) {
    const totals = report.totals || {};
    const gross = Math.max(0, Number(totals.grossIncome) || 0);
    const commission = Math.max(0, Number(totals.commissionFee) || 0);
    const split = Math.max(0, Number(totals.splitAdjustment) || 0);
    const rental = Math.max(0, Number(totals.rentalCost) || 0);
    const other = Math.max(0, Number(totals.otherExpense) || 0);
    const net = Number(totals.net) || 0;
    const commissionWidth = pct(commission, gross);
    const splitWidth = pct(split, gross);
    const costWidth = pct(rental + other, gross);
    const netWidth = Math.max(0, 100 - commissionWidth - splitWidth - costWidth);
    return `<section class="stats-panel stats-breakdown">
      <div class="stats-panel-head"><div><h2>收支构成</h2><p>一眼看清钱花在哪里、最后留下多少。</p></div><span>${esc(money(gross))} 总单价</span></div>
      <div class="stats-composition-bar" data-stats-composition>
        ${commissionWidth > 0 ? `<i class="is-commission" style="width:${commissionWidth.toFixed(2)}%"></i>` : ''}
        ${splitWidth > 0 ? `<i class="is-split" style="width:${splitWidth.toFixed(2)}%"></i>` : ''}
        ${costWidth > 0 ? `<i class="is-cost" style="width:${costWidth.toFixed(2)}%"></i>` : ''}
        ${netWidth > 0 ? `<i class="is-net" style="width:${netWidth.toFixed(2)}%"></i>` : ''}
      </div>
      <div class="stats-breakdown-grid">
        <div><span>总单价</span><b class="tabular-nums">${money(gross)}</b></div>
        <div><span>俱乐部抽成</span><b class="tabular-nums">${money(commission)}</b></div>
        ${split > 0 ? `<div><span>分给搭档</span><b class="tabular-nums">${money(split)}</b></div>` : ''}
        <div><span>租号与支出</span><b class="tabular-nums">${money(rental + other)}</b></div>
        <div class="is-net"><span>最终净赚</span><b class="tabular-nums">${money(net)}</b></div>
      </div>
      <p class="stats-cost-ratio">成本占本周期总单价的 <b class="tabular-nums">${Number(report.breakdown?.costRatio) || 0}%</b></p>
    </section>`;
  }

  function leaseRanking(report) {
    const rows = report.leaseRanking || [];
    return `<section class="stats-panel stats-lease-ranking">
      <div class="stats-panel-head"><div><h2>租号收益贡献排行</h2><p>按这个周期实际贡献的净赚排序。</p></div></div>
      ${rows.length ? `<div class="stats-ranking-list">${rows.map((row, index) => `
        <button type="button" class="stats-ranking-row" data-act="stats-open-lease" data-id="${esc(row.leaseId)}" aria-label="查看 ${esc(row.name)} 的租号详情">
          <span class="stats-ranking-index">${index + 1}</span>
          <span class="stats-ranking-name"><b>${esc(row.name)}</b><small>${Number(row.orderCount) || 0} 单 · 净赚 ${esc(money(row.net))}</small></span>
          <span class="stats-ranking-balance"><b class="tabular-nums">${esc(balanceText(row.remainingBalance, row.remainingUnit))}</b><small class="${row.lowBalance ? 'is-warning' : ''}">${row.lowBalance ? (Number(row.remainingBalance) === 0 ? '已打空' : '余额偏低') : '当前剩余'}</small></span>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
        </button>`).join('')}</div>` : `<div class="stats-panel-empty"><b>这个周期还没有租号记录</b><p>租号参与接单后，会按贡献自动排在这里。</p></div>`}
    </section>`;
  }

  function render(state, ui = {}, now = new Date()) {
    const W = statsApi();
    const normalized = normalizeUi(ui, now);
    let report;
    try {
      report = buildReport(state, normalized, now);
    } catch (error) {
      report = {
        range: { mode: normalized.mode, label: '收益统计', startDate: normalized.startDate, endDate: normalized.endDate, days: 0 },
        totals: { net: 0, takeHomeIncome: 0, rentalCost: 0, otherExpense: 0, orderCount: 0, avgOrderNet: 0, grossIncome: 0, commissionFee: 0 },
        breakdown: { costRatio: 0 },
        dailySeries: [],
        leaseRanking: [],
        error: error?.message || '收益统计暂时无法读取'
      };
    }
    const totals = report.totals || {};
    const hasPending = totals.pendingWholeRentalEstimate > 0;
    const netNote = hasPending
      ? `已扣除已结成本；扣完待结约 ${money(totals.estimatedNetAfterPending)}`
      : '已扣除抽成、号费与其他支出';
    const costNote = hasPending
      ? `另有还号统一结的租号费约 ${money(totals.pendingWholeRentalEstimate)}`
      : '租号费与其他支出';
    const modeTabs = [
      ['workday', '本接单日'],
      ['7d', '近 7 天'],
      ['30d', '近 30 天'],
      ['custom', '自定义日期']
    ];
    return `<div class="stats-page" data-stats-page>
      <header class="stats-page-head">
        <button type="button" class="stats-back" data-act="stats-back">← 返回陪玩工作台</button>
        <div><h1>收益统计</h1><p>${esc(report.range?.label || '收益统计')}</p></div>
      </header>
      <div class="stats-toolbar">
        <div class="qc-segment stats-period-tabs" role="tablist" aria-label="收益统计周期">
          ${modeTabs.map(([mode, label]) => `<button type="button" class="qc-segment-option${normalized.mode === mode ? ' is-selected' : ''}" role="tab" aria-selected="${normalized.mode === mode}" data-act="stats-mode" data-mode="${mode}">${label}</button>`).join('')}
        </div>
        <div class="qc-collapse stats-date-range${normalized.mode === 'custom' ? ' is-open' : ''}" aria-hidden="${normalized.mode !== 'custom'}">
          <div>
            <label>开始日期<input type="date" data-stats-date="startDate" value="${esc(normalized.startDate)}"></label>
            <span>至</span>
            <label>结束日期<input type="date" data-stats-date="endDate" value="${esc(normalized.endDate)}"></label>
          </div>
        </div>
      </div>
      ${report.error ? `<div class="stats-inline-error">${esc(report.error)}</div>` : ''}
      <section class="stats-metrics" data-stats-metrics>
        ${metricCard('周期净赚', money(totals.net), netNote, 'is-primary')}
        ${metricCard('本人到手收入', money(totals.takeHomeIncome), '抽成与平分后、扣除成本前')}
        ${metricCard('号费与支出', money((Number(totals.rentalCost) || 0) + (Number(totals.otherExpense) || 0)), costNote, hasPending ? 'has-pending-cost' : '')}
        ${metricCard('接单笔数', `${Number(totals.orderCount) || 0} 单`, `均单净赚 ${money(totals.avgOrderNet)}`)}
      </section>
      <section class="stats-panel stats-trend-panel">
        <div class="stats-panel-head"><div><h2>每日净赚趋势</h2><p>按接单日归入日期；零点以后仍算同一次接单日。</p></div><span>${W?.STATS_MODES ? `${Math.max(0, Number(report.range?.days) || 0)} 天` : ''}</span></div>
        ${trendChart(report)}
      </section>
      <div class="stats-lower-grid">
        ${composition(report)}
        ${leaseRanking(report)}
      </div>
    </div>`;
  }

  return {
    render,
    buildReport,
    normalizeUi,
    todayKey,
    addDays,
    trendChart,
    composition,
    leaseRanking
  };
});
