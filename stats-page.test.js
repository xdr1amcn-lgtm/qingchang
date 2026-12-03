const test = require('node:test');
const assert = require('node:assert/strict');
const StatsPage = require('./stats-page');
const WorkdayStats = require('./workday-stats-model');

const NOW = new Date('2026-12-01T12:00:00');

function fixture() {
  const leaseA = {
    id: 'lease-stats-a',
    remark: '验收 A 号',
    loginAccount: 'stats-a',
    platform: 'QQ区',
    billingMode: 'balance-manual',
    defaultCoinPerYuan: 200000,
    initialHaufcoin: 20000000
  };
  const leaseB = {
    id: 'lease-stats-b',
    remark: '验收 B 号',
    loginAccount: 'stats-b',
    platform: '微信区',
    billingMode: 'balance-manual',
    defaultCoinPerYuan: 200000,
    initialHaufcoin: 18000000
  };
  const entry = (id, workdayId, accountingDate, leaseId, income, fee, otherExpense, endCashBalance) => ({
    id,
    status: 'confirmed',
    workdayId,
    accountingDate,
    confirmedAt: `${accountingDate}T10:00:00.000Z`,
    income,
    commissionRate: 10,
    splitCount: 1,
    otherExpenses: otherExpense,
    rentalMode: 'balance-manual',
    billingOption: 'coin',
    rentalLeaseId: leaseId,
    rentalBooking: {
      bookedCost: fee,
      parts: [{ leaseId, bookedCost: fee, settledMode: 'per-order' }]
    },
    segments: [{
      id: `segment-${id}`,
      rentalLeaseId: leaseId,
      billingMode: 'balance-manual',
      startedAt: `${accountingDate}T08:00:00.000Z`,
      endedAt: `${accountingDate}T10:00:00.000Z`,
      startCashBalance: endCashBalance + fee * 200000,
      endCashBalance
    }]
  });
  return {
    workdays: [
      {
        id: 'wd-stats-active',
        businessDate: '2026-12-01',
        openedAt: '2026-12-01T01:00:00.000Z',
        status: 'active'
      },
      {
        id: 'wd-stats-history',
        businessDate: '2026-11-27',
        openedAt: '2026-11-27T01:00:00.000Z',
        closedAt: '2026-11-27T10:00:00.000Z',
        status: 'closed'
      },
      {
        id: 'wd-stats-30d',
        businessDate: '2026-11-10',
        openedAt: '2026-11-10T01:00:00.000Z',
        closedAt: '2026-11-10T10:00:00.000Z',
        status: 'closed'
      }
    ],
    rentalLeases: [leaseA, leaseB],
    quickEntries: [
      entry('stats-active', 'wd-stats-active', '2026-12-01', leaseA.id, 300, 20, 5, 0),
      entry('stats-history', 'wd-stats-history', '2026-11-27', leaseB.id, 200, 10, 0, 8000000),
      entry('stats-30d', 'wd-stats-30d', '2026-11-10', leaseA.id, 100, 5, 0, 6000000)
    ],
    orders: [],
    rentalSettlements: [],
    accountingExpenses: [],
    settings: { goal: 500, quick: {}, shortcuts: {} }
  };
}

test('stats reports use the active workday and produce the four headline metrics', () => {
  const state = fixture();
  const report = StatsPage.buildReport(state, { mode: 'workday' }, NOW);
  assert.equal(report.range.label, '本接单日');
  assert.equal(report.range.startDate, '2026-12-01');
  assert.equal(report.range.endDate, '2026-12-01');
  assert.equal(report.range.isActiveWorkday, true);
  assert.equal(report.totals.net, 245);
  assert.equal(report.totals.afterCommissionIncome, 270);
  assert.equal(report.totals.takeHomeIncome, 270);
  assert.equal(report.totals.rentalCost, 20);
  assert.equal(report.totals.otherExpense, 5);
  assert.equal(report.totals.orderCount, 1);
  assert.equal(report.totals.avgOrderNet, 245);

  const html = StatsPage.render(state, { mode: 'workday' }, NOW);
  assert.match(html, /data-stats-page/);
  assert.match(html, /← 返回陪玩工作台/);
  assert.match(html, /周期净赚/);
  assert.match(html, /本人到手收入/);
  assert.match(html, /号费与支出/);
  assert.match(html, /接单笔数/);
  assert.match(html, /¥245\.00/);
  assert.match(html, /¥270\.00/);
  assert.match(html, /1 单/);
  assert.match(html, /data-stats-trend/);
  assert.doesNotMatch(html, /data-stats-empty/);
});

test('a split order shows personal take-home, partner share and net without double counting', () => {
  const state = fixture();
  state.quickEntries[0].splitCount = 2;
  state.quickEntries[0].otherExpenses = 0;
  const report = StatsPage.buildReport(state, { mode: 'workday' }, NOW);
  assert.equal(report.totals.afterCommissionIncome, 270);
  assert.equal(report.totals.takeHomeIncome, 135);
  assert.equal(report.totals.splitAdjustment, 135);
  assert.equal(report.totals.net, 115);
  const html = StatsPage.render(state, { mode: 'workday' }, NOW);
  assert.match(html, /本人到手收入<\/span>\s*<[^>]+>¥135\.00/);
  assert.match(html, /分给搭档<\/span><b[^>]*>¥135\.00/);
  assert.match(html, /最终净赚<\/span><b[^>]*>¥115\.00/);
});

test('7-day, 30-day, and custom ranges switch the report window and render SVG bars', () => {
  const state = fixture();
  const seven = StatsPage.buildReport(state, { mode: '7d' }, NOW);
  assert.equal(seven.range.startDate, '2026-11-25');
  assert.equal(seven.range.endDate, '2026-12-01');
  assert.equal(seven.range.days, 7);
  assert.equal(seven.totals.orderCount, 2);
  assert.equal(seven.totals.net, 415);

  const thirty = StatsPage.buildReport(state, { mode: '30d' }, NOW);
  assert.equal(thirty.range.days, 30);
  assert.equal(thirty.totals.orderCount, 3);
  assert.equal(thirty.totals.net, 500);

  const custom = StatsPage.buildReport(state, {
    mode: 'custom',
    startDate: '2026-11-27',
    endDate: '2026-12-01'
  }, NOW);
  assert.equal(custom.range.startDate, '2026-11-27');
  assert.equal(custom.range.endDate, '2026-12-01');
  assert.equal(custom.range.days, 5);
  assert.equal(custom.totals.orderCount, 2);
  assert.equal(custom.totals.net, 415);

  const sevenHtml = StatsPage.render(state, { mode: '7d' }, NOW);
  assert.match(sevenHtml, /data-mode="7d"/);
  assert.match(sevenHtml, /aria-selected="true"[^>]*data-act="stats-mode" data-mode="7d"/);
  assert.match(sevenHtml, /data-stats-day="2026-11-27"/);
  assert.match(sevenHtml, /data-stats-day="2026-12-01"/);
  assert.match(sevenHtml, /<svg class="stats-trend-svg"/);
  assert.match(sevenHtml, /class="stats-chart-bar"/);
  assert.match(sevenHtml, /class="stats-chart-value"[^>]*>¥/);
  const zeroDay = sevenHtml.match(/<g class="stats-chart-point[^"]*is-zero[\s\S]*?<\/g>/)?.[0] || '';
  assert.ok(zeroDay);
  assert.doesNotMatch(zeroDay, /class="stats-chart-bar"/);
  assert.match(sevenHtml, /class="stats-back" data-act="stats-back">← 返回陪玩工作台<\/button>/);
  const statsCss = require('node:fs').readFileSync(require.resolve('./stats-page.css'), 'utf8');
  assert.match(statsCss, /\.stats-back\{[^}]*border:0;[^}]*background:transparent/);

  const customHtml = StatsPage.render(state, {
    mode: 'custom',
    startDate: '2026-11-27',
    endDate: '2026-12-01'
  }, NOW);
  assert.match(customHtml, /stats-date-range is-open" aria-hidden="false"/);
  assert.match(customHtml, /data-stats-date="startDate" value="2026-11-27"/);
  assert.match(customHtml, /data-stats-date="endDate" value="2026-12-01"/);
  assert.match(customHtml, /自定义 · 2026-11-27 至 2026-12-01/);
});

test('stats page renders composition and lease contribution ranking with low-balance status', () => {
  const html = StatsPage.render(fixture(), { mode: '7d' }, NOW);
  assert.match(html, /收支构成/);
  assert.match(html, /data-stats-composition/);
  assert.match(html, /总单价/);
  assert.match(html, /俱乐部抽成/);
  assert.match(html, /租号与支出/);
  assert.match(html, /最终净赚/);
  assert.match(html, /成本占本周期总单价的/);
  assert.doesNotMatch(html, /成本占本月周期总单价的/);
  assert.match(html, /租号收益贡献排行/);
  assert.match(html, /验收 A 号/);
  assert.match(html, /验收 B 号/);
  assert.match(html, /data-act="stats-open-lease" data-id="lease-stats-a"/);
  assert.match(html, /已打空/);
  assert.match(html, /余额偏低/);
});

test('empty stats stay clean and do not draw a broken coordinate system', () => {
  const state = {
    workdays: [{
      id: 'wd-empty',
      businessDate: '2026-12-01',
      openedAt: '2026-12-01T01:00:00.000Z',
      status: 'active'
    }],
    quickEntries: [],
    rentalLeases: [],
    rentalSettlements: [],
    accountingExpenses: [],
    orders: [],
    settings: {}
  };
  const html = StatsPage.render(state, { mode: 'workday' }, NOW);
  assert.match(html, /data-stats-empty/);
  assert.match(html, /这个周期还没有收益记录/);
  assert.doesNotMatch(html, /stats-trend-svg/);
  assert.match(html, /这个周期还没有租号记录/);
  assert.match(html, /¥0\.00/);
  assert.match(html, /0 单/);
});

test('legacy records without workdays render with the same confirmed totals', () => {
  const state = fixture();
  delete state.workdays;
  for (const entry of state.quickEntries) {
    delete entry.workdayId;
    if (entry.accountingDate !== '2026-12-01') entry.status = 'draft';
  }
  const report = StatsPage.buildReport(state, { mode: 'workday' }, NOW);
  assert.equal(report.totals.net, 245);
  assert.equal(report.totals.afterCommissionIncome, 270);
  assert.equal(report.totals.orderCount, 1);
  const html = StatsPage.render(state, { mode: 'workday' }, NOW);
  assert.match(html, /¥245\.00/);
  assert.match(html, /1 单/);
  assert.equal(state.workdays, undefined);
});

test('custom dates are normalized and an invalid range is rejected in plain language', () => {
  assert.deepEqual(
    StatsPage.normalizeUi({ mode: '7d' }, NOW),
    { mode: '7d', startDate: '2026-11-25', endDate: '2026-12-01' }
  );
  assert.deepEqual(
    StatsPage.normalizeUi({ mode: 'banana', startDate: 'bad', endDate: 'bad' }, NOW),
    { mode: 'workday', startDate: '2026-11-25', endDate: '2026-12-01' }
  );
  assert.throws(
    () => WorkdayStats.buildStatsReport(fixture(), { mode: 'custom', startDate: '', endDate: '', now: NOW }),
    /请选择完整的开始和结束日期/
  );
  assert.throws(
    () => StatsPage.buildReport(fixture(), {
      mode: 'custom',
      startDate: '2024-01-01',
      endDate: '2026-12-01'
    }, NOW),
    /日期范围最多 366 天/
  );
  assert.equal(WorkdayStats.dayKey(NOW), '2026-12-01');
});

test('stats describes deferred fees separately and replaces them with one posted settlement', () => {
  const state = fixture();
  const entry = state.quickEntries[0];
  state.quickEntries = [entry];
  entry.otherExpenses = 0;
  state.rentalLeases[0].settlementMode = 'whole';
  entry.rentalBooking = {
    bookedCost: 0,
    parts: [{leaseId:entry.rentalLeaseId, settledMode:'whole', amount:24.10, bookedCost:0}]
  };

  const pending = StatsPage.render(state, {mode:'workday'}, NOW);
  assert.match(pending, /周期净赚<\/span><strong[^>]*>¥270\.00<\/strong><small>已扣除已结成本；扣完待结约 ¥245\.90/);
  assert.match(pending, /号费与支出<\/span><strong[^>]*>¥0\.00<\/strong><small>另有还号统一结的租号费约 ¥24\.10/);
  assert.match(pending, /还号待结约 ¥24\.10/);
  assert.doesNotMatch(pending, /data-stats-empty/);

  const settled = require('./accounting-ledger').upsertRentalSettlement(state, {
    leaseId:entry.rentalLeaseId, estimateMethod:'actual', actualAmount:26, accountingDate:entry.accountingDate
  }, {now:NOW.toISOString()}).state;
  const html = StatsPage.render(settled, {mode:'workday'}, NOW);
  assert.match(html, /号费与支出<\/span><strong[^>]*>¥26\.00<\/strong><small>租号费与其他支出/);
  assert.match(html, /周期净赚<\/span><strong[^>]*>¥244\.00<\/strong>/);
  assert.doesNotMatch(html, /另有还号统一结的租号费约|扣完待结约|还号待结约/);
});
