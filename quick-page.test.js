const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const QingchangQuickLedger = require('./quick-ledger');
const QingchangAccountingLedger = require('./accounting-ledger');
const QingchangRentalModel = require('./rental-model');

test('workbench take-home matches the split amount on a confirmed workday entry', () => {
  const page = loadPage();
  const date = '2026-12-02';
  const now = new Date(date + 'T12:30:00');
  const state = {
    workdays: [{id:'split-day',businessDate:date,openedAt:date+'T04:00:00Z',status:'active'}],
    quickEntries: [{
      id:'split-order',status:'confirmed',workdayId:'split-day',accountingDate:date,
      confirmedAt:date+'T04:30:00Z',income:300,commissionRate:10,splitCount:2,
      rentalMode:'manual',actualRentalFee:20,otherExpenses:0,segments:[]
    }],
    orders:[],rentalLeases:[],rentalSettlements:[],accountingExpenses:[],settings:{goal:0,quick:{},shortcuts:{}}
  };
  const html = page.home(state, {now,todayKey:date});
  assert.match(html,/本人到手 <b>¥135\.00<\/b>/);
  assert.match(html,/¥115\.00/);
  assert.doesNotMatch(html,/本人到手 <b>¥270\.00<\/b>/);
});

function loadPage() {
  const context = vm.createContext({
    window: {
      QingchangQuickLedger,
      QingchangAccountingLedger,
      QingchangRentalModel,
      QingchangWorkdayStats: require('./workday-stats-model'),
      qingchangDomain: require('./domain')
    },
    structuredClone,
    console
  });
  vm.runInContext(fs.readFileSync(require.resolve('./quick-page.js'), 'utf8'), context);
  return context.window.QingchangQuickPage;
}

test('a calculated ¥20 cash fee and a missing income have distinct footer states', () => {
  const page = loadPage();
  const entry = {
    billingOption: 'coin', rentalMode: 'balance-manual', income: null, commissionRate: 0, otherExpenses: 0,
    segments: [{ startCashBalance: 100000000, endCashBalance: 96000000, ratioCoinPerYuan: 200000 }]
  };
  const state = { rentalLeases: [] };
  assert.equal(QingchangQuickLedger.entryEstimate(entry), 20);
  assert.deepEqual(QingchangQuickLedger.rentalFeeIssues(entry, state), []);
  assert.equal(page.footerState(state, entry).hint, '还差本单收入，可填 0');
  assert.equal(page.footerState(state, entry).disabled, true);
  assert.equal(page.footerState(state, {...entry, income: 0}).net, -20);
  assert.equal(page.footerState(state, {...entry, income: 10, otherExpenses: -1}).hint, '其他支出还没填对，请填 0 或正数');
  assert.match(page.footerState(state, {...entry, income: 0, rentalMode: 'manual'}).hint, /还差实际租号费/);
});

test('cash calculation explains only billed items and honors each segment’s suit rule', () => {
  const page = loadPage();
  const base = { startCashBalance: 100000000, endCashBalance: 96000000, ratioCoinPerYuan: 200000, itemCashRule: 'asset-only' };
  const explain = segments => page.manualCalculationText(QingchangQuickLedger.entryBalanceBreakdown({segments}));
  assert.equal(explain([base]), '哈夫币变化 −400万 → 租号费 ¥20.00');
  const suit = {...base, suitQty: 1, suitPrice: 4, suitPriceUnit: 'cny', helmetQty: 12};
  const split = {...suit, suitBillingMode: 'split', helmetQty: 2, helmetPrice: 3, helmetPriceUnit: 'cny',
    armorQty: 1, armorPrice: 5, armorPriceUnit: 'cny', ammoQty: 3, ammoPrice: 1, ammoPriceUnit: 'cny'};
  assert.equal(explain([suit, split]), '哈夫币变化 −800万 · 六套 ×1 · 六头 ×2 · 六甲 ×1 · AW 子弹 ×3 → 租号费 ¥58.00');
  assert.equal(explain([{...suit, itemCashRule: '', suitCashTreatment: 'included'}]), '哈夫币变化 −400万 → 租号费 ¥20.00');
});

test('four-step guide uses the saved quick-capture shortcuts', () => {
  const page = loadPage();
  const html = page.home({
    role: '打手',
    quickEntries: [],
    settings: {
      quick: {
        defaultCoinPerYuan: 0,
        defaultBillingMode: 'balance-items'
      },
      shortcuts: {
        quickStart: 'F6',
        quickCashStart: 'Control+Shift+F6',
        quickEnd: 'F7',
        quickCashEnd: 'Control+Shift+F7'
      }
    }
  });

  assert.match(html, /Ctrl\+Shift\+F6/);
  assert.match(html, /Ctrl\+Shift\+F7/);
  assert.doesNotMatch(html, /Ctrl\+Alt\+F6/);
  assert.doesNotMatch(html, /Ctrl\+Alt\+F7/);
});

test('asset-only balance records hide the cash-deduction selector and collapse the manual fee override', () => {
  const page = loadPage();
  const segment = {
    id: 'seg-asset-only',
    startedAt: '2026-11-18T05:43:43.000Z',
    endedAt: '2026-11-18T05:49:19.000Z',
    itemCashRule: 'asset-only',
    ratioCoinPerYuan: 450000,
    startTotal: 319200000,
    endTotal: 318900000,
    startCashBalance: 6955000,
    endCashBalance: 6941000,
    suitQty: 3,
    suitPrice: 2,
    suitPriceUnit: 'cny',
    ammoQty: 22,
    ammoPrice: 0.6,
    ammoPriceUnit: 'cny'
  };
  const entry = {
    id: 'entry-asset-only',
    status: 'review',
    income: 188,
    rentalMode: 'balance-items',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: [segment]
  };
  const html = page.entryModal({ quickEntries: [entry] }, entry);
  const shotPanel = html.split('data-quick-mode-panel="balance-items"')[1].split('data-quick-mode-panel="asset"')[0];
  assert.doesNotMatch(shotPanel, /data-quick-item-treatment="suit"/);
  assert.doesNotMatch(shotPanel, /data-quick-item-treatment="ammo"/);
  assert.match(shotPanel, /只计入总资产，不从哈夫币现金扣/);
  assert.match(shotPanel, /data-quick-item-rule/);
  assert.match(shotPanel, /<option value="asset-only"\s+selected>/);
  assert.match(shotPanel, /<details class="quick-balance-override-box"[^>]*>/);
  assert.doesNotMatch(shotPanel, /<details class="quick-balance-override-box"[^>]*\sopen/);
});

test('legacy balance records keep their cash-deduction rule by default and can be switched explicitly', () => {
  const page = loadPage();
  const segment = {
    id: 'seg-legacy',
    startedAt: '2026-11-18T05:43:43.000Z',
    endedAt: '2026-11-18T05:49:19.000Z',
    ratioCoinPerYuan: 450000,
    startTotal: 319200000,
    endTotal: 318900000,
    startCashBalance: 6955000,
    endCashBalance: 6941000,
    suitQty: 3,
    suitPrice: 2,
    suitPriceUnit: 'cny',
    suitCashTreatment: 'included',
    ammoQty: 22,
    ammoPrice: 0.6,
    ammoPriceUnit: 'cny',
    ammoCashTreatment: 'manual',
    ammoManualFee: 6
  };
  const entry = {
    id: 'entry-legacy',
    status: 'review',
    income: 188,
    rentalMode: 'balance-items',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: [segment]
  };
  const html = page.entryModal({ quickEntries: [entry] }, entry);
  assert.match(html, /data-quick-item-rule/);
  assert.match(html, /<option value="legacy"\s+selected>/);
  assert.match(html, /data-quick-item-treatment="suit"/);
  assert.match(html, /data-quick-item-treatment="ammo"/);
  assert.match(html, /已扣过，不再另算/);
  assert.match(html, /部分包含，填实际另收/);
  assert.match(html, /旧账默认保留原规则/);
});

test('balance record with an increased cash balance calculates zero without a blocking prompt', () => {
  const page = loadPage();
  const segment = {
    id: 'seg-cash-increase',
    startedAt: '2026-11-18T05:43:43.000Z',
    endedAt: '2026-11-18T07:33:00.000Z',
    itemCashRule: 'asset-only',
    ratioCoinPerYuan: 450000,
    startTotal: 319200000,
    endTotal: 318900000,
    startCashBalance: 6955000,
    endCashBalance: 7334000,
    endCashShot: 'data:image/png;base64,c2NyZWVuc2hvdA==',
    suitQty: 3,
    suitPrice: 2,
    suitPriceUnit: 'cny',
    ammoQty: 22,
    ammoPrice: 0.6,
    ammoPriceUnit: 'cny'
  };
  const entry = {
    id: 'entry-cash-increase',
    status: 'review',
    income: 188,
    rentalMode: 'balance-items',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: [segment]
  };
  const html = page.entryModal({ quickEntries: [entry] }, entry);
  assert.match(html, /哈夫币比开始时多，自动按 0 计/);
  assert.doesNotMatch(html, /不能自动按 0 计算/);
  assert.match(html, /本次租号费（自动）/);
});

test('screenshot workspace uses two shortcut groups, in-app image actions, and keeps whole-entry delete out of the modal body', () => {
  const page = loadPage();
  const segment = {
    id: 'seg-layout',
    startedAt: '2026-11-18T05:43:43.000Z',
    endedAt: '2026-11-18T05:49:19.000Z',
    itemCashRule: 'asset-only',
    ratioCoinPerYuan: 450000,
    startTotal: 319200000,
    endTotal: 318900000,
    startCashBalance: 6955000,
    endCashBalance: 6941000,
    startShot: 'data:image/png;base64,c3RhcnQ=',
    startShotThumb: 'data:image/jpeg;base64,dGh1bWI=',
    startCashShot: 'data:image/png;base64,c3RhcnRjYXNo',
    startCashShotThumb: 'data:image/jpeg;base64,dGh1bWIy',
    endShot: 'data:image/png;base64,ZW5k',
    endCashShot: 'data:image/png;base64,ZW5kY2FzaA==',
    suitQty: 3,
    suitPrice: 2,
    suitPriceUnit: 'cny',
    ammoQty: 22,
    ammoPrice: 0.6,
    ammoPriceUnit: 'cny'
  };
  const entry = {
    id: 'entry-layout',
    status: 'review',
    income: 188,
    rentalMode: 'balance-items',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: [segment]
  };
  const state = {
    quickEntries: [entry],
    settings: { shortcuts: { quickStart: 'Control+Shift+F6', quickCashStart: 'Control+Shift+F7', quickEnd: 'Control+Shift+F8', quickCashEnd: 'Control+Shift+F9' } }
  };
  const home = page.home(state, { todayKey: '2026-11-18' });
  assert.match(home, /开打前/);
  assert.match(home, /收工后/);
  assert.match(home, /Ctrl\+Shift\+F6/);
  assert.match(home, /Ctrl\+Shift\+F9/);
  assert.match(home, /截图记账：开打前和收工后/);
  assert.match(home, /开打前截一次总资产和哈夫币余额/);
  assert.match(home, /data-act="quick-toggle-guide" aria-expanded="false"/);
  assert.match(home, /data-quick-guide-collapse aria-hidden="true"/);
  assert.doesNotMatch(home, /target="_blank"/);

  const modal = page.entryModal(state, entry);
  assert.ok(modal.indexOf('>本单收入<') < modal.indexOf('>租号费<'));
  assert.ok(modal.indexOf('>租号费<') < modal.indexOf('>截图与换号明细<'));
  assert.match(modal, /data-act="quick-view-shot"/);
  assert.equal((modal.match(/>查看截图<\/button>/g) || []).length, 4);
  assert.match(modal, /点击放大/);
  assert.doesNotMatch(modal, /target="_blank"/);
  assert.doesNotMatch(modal, /本次净收入/);
  assert.equal((modal.match(/data-act="quick-delete"/g) || []).length, 0);
  const app = fs.readFileSync(require.resolve('./app.js'), 'utf8');
  assert.match(app, /quick-foot-left[\s\S]*data-act="quick-delete"[^>]*>删除整笔记录<\/button>/);
});

test('no-rental mode does not repeat the section title inside the fee panel', () => {
  const page = loadPage();
  const entry = {
    id: 'entry-no-rental',
    status: 'review',
    income: 188,
    rentalMode: 'none',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: []
  };
  const html = page.entryModal({ quickEntries: [entry], settings: {} }, entry);
  assert.match(html, /本次不计租号费/);
  assert.doesNotMatch(html, /<div class="quick-zero-fee"><span>租号费<\/span>/);
});

test('manual billing is the primary six-field path and keeps the old direct-fee record separate', () => {
  const page = loadPage();
  const segment = {
    id: 'manual-seg',
    startedAt: '2026-11-26T08:00:00.000Z',
    endedAt: '2026-11-26T10:00:00.000Z',
    ratioCoinPerYuan: 450000,
    startTotal: 300000000,
    endTotal: 290000000,
    startCashBalance: 20000000,
    endCashBalance: 14000000,
    startTotalManual: 300000000,
    endTotalManual: 290000000,
    startCashManual: 20000000,
    endCashManual: 14000000,
    startTotalText: '300M',
    endTotalText: '290M',
    startCashText: '2000万',
    endCashText: '1400万',
    suitQty: 2,
    suitPrice: 18,
    suitPriceUnit: 'cny',
    suitCashTreatment: 'separate',
    ammoQty: 30,
    ammoPrice: 4000,
    ammoPriceUnit: 'game',
    ammoCashTreatment: 'separate'
  };
  const entry = {
    id: 'manual-entry', status: 'review', income: 100, rentalMode: 'balance-manual',
    actualRentalFee: null, otherExpenses: 0, segments: [segment]
  };
  const html = page.entryModal({ quickEntries: [entry], settings: { quick: {} } }, entry);
  assert.match(html, /data-quick-mode-panel="balance-manual"/);
  assert.match(html, /data-quick-amount-input="startAsset"/);
  assert.match(html, /data-quick-amount-input="endCash"/);
  assert.match(html, /300M/);
  assert.match(html, /已知实际金额？直接填/);
  assert.doesNotMatch(html, /data-quick-segment-wrap/);
  assert.match(html, /data-quick-amount-help="startAsset"/);

  const oldEntry = { ...entry, id: 'old-manual', rentalMode: 'manual', actualRentalFee: 80, segments: [] };
  const oldHtml = page.entryModal({ quickEntries: [oldEntry], settings: { quick: {} } }, oldEntry);
  assert.match(oldHtml, /name="quick-rental-mode" value="manual"/);
  assert.match(oldHtml, /直接填实付金额/);
  assert.doesNotMatch(oldHtml, /直接填写（旧版）/);
  assert.match(oldHtml, /id="quick-actual-fee"/);
  assert.match(oldHtml, /value="80"/);
  assert.doesNotMatch(oldHtml, /value="balance-manual" checked/);
});

test('screenshot balance editors expose the shared amount preview', () => {
  const page = loadPage();
  const segment = {
    id: 'shot-seg',
    startedAt: '2026-11-26T08:00:00.000Z',
    endedAt: '2026-11-26T10:00:00.000Z',
    ratioCoinPerYuan: 450000,
    startTotal: 300000000,
    endTotal: 290000000,
    startCashBalance: 20000000,
    endCashBalance: null,
    endShot: 'data:image/png;base64,ZW5k',
    endCashShot: 'data:image/png;base64,ZW5kY2FzaA==',
    endCashOcr: { ok: false, reason: '没有找到哈夫币余额' }
  };
  const entry = {
    id: 'shot-entry', status: 'review', income: 100, rentalMode: 'balance-items',
    actualRentalFee: null, otherExpenses: 0, segments: [segment]
  };
  const html = page.entryModal({ quickEntries: [entry], settings: { quick: {} } }, entry);
  assert.match(html, /data-quick-amount-help="startAsset"/);
  assert.match(html, /data-quick-amount-help="endCash"/);
  assert.match(html, /300,000,000 币 · 约 3 亿 · 300M/);
  assert.match(html, /name="quick-fill-method" value="manual"/);
  assert.match(html, /手填数字/);
  assert.match(html, /data-quick-mode-panel="balance-manual" hidden/);
  assert.match(html, /quick-shot-editor is-unread/);
  assert.match(html, /结束时的哈夫币余额没读准，请看截图填数字/);
  assert.match(html, /data-act="quick-use-manual"[^>]*data-kind="endCash"/);
  assert.match(html, /quick-manual-amount-field is-unread/);
  assert.match(html, /这张图没读准，请在这里手填/);
});

test('quick amount inputs reject fractional coins and keep accepted unit forms unchanged', () => {
  const page = loadPage();
  for (const [value, expected] of [['1.5M', 1_500_000], ['120w', 1_200_000], ['1亿2000万', 120_000_000]]) {
    assert.equal(page.parseAsset(value), expected, value);
    assert.doesNotMatch(page.amountHelpMarkup(value), /换算后不是整数/, value);
  }
  for (const value of ['1.5', '1.2345K']) {
    assert.equal(page.parseAsset(value), null, value);
    assert.match(page.amountHelpMarkup(value), /换算后不是整数/, value);
  }
});

test('workbench target uses confirmed unified income and costs without duplicating period cards', () => {
  const page = loadPage();
  const entry = {
    id: 'confirmed-today',
    status: 'confirmed',
    confirmedAt: '2026-11-28T09:00:00.000Z',
    accountingDate: '2026-11-28',
    income: 300,
    rentalMode: 'manual',
    actualRentalFee: 10,
    otherExpenses: 0,
    net: 290,
    segments: []
  };
  const draft = {
    id: 'draft-today',
    status: 'draft',
    income: 999,
    rentalMode: 'none',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: []
  };
  const state = {
    settings: { goal: 500, shortcuts: {}, quick: {} },
    quickEntries: [entry, draft],
    orders: [],
    rentalLeases: [{ id: 'lease-pending', cycleId: 'cycle-pending', settlementMode: 'whole' }],
    rentalSettlements: [],
    accountingExpenses: []
  };
  const html = page.home(state, {
    now: new Date('2026-11-28T12:00:00'),
    todayKey: '2026-11-28'
  });
  assert.match(html, /当前接单日净赚[\s\S]*¥290\.00/);
  assert.match(html, /还差 ¥210\.00/);
  assert.match(html, /号费 <b>¥10\.00<\/b>/);
  assert.doesNotMatch(html, /1 个租期还有号钱待结/);
  assert.doesNotMatch(html, /本周汇总|本月汇总/);
  assert.doesNotMatch(html, /草稿、待核对、演示数据和未结算取消单都不计收入/);
  assert.doesNotMatch(html, /¥1289\.00/);
});

test('workbench omits an empty tracking card and keeps the four-shot guide collapsed until needed', () => {
  const page = loadPage();
  const state = {
    settings: { goal: 0, shortcuts: {}, quick: {} },
    quickEntries: [],
    orders: [],
    rentalLeases: [],
    rentalSettlements: [],
    accountingExpenses: []
  };
  const html = page.home(state);
  assert.doesNotMatch(html, /开打前先建跟踪单/);
  assert.doesNotMatch(html, /data-quick-tracking-entry/);
  assert.match(html, /data-quick-guide-collapse aria-hidden="true"/);
});

test('the four-shot guide stays quietly collapsed even when a saved screenshot exists', () => {
  const page = loadPage();
  const segment = {
    id: 'guide-shot-seg',
    startedAt: '2026-11-29T01:00:00.000Z',
    startShot: 'data:image/png;base64,c2hvdA==',
    startShotThumb: 'data:image/jpeg;base64,dGh1bWI='
  };
  const entry = {
    id: 'guide-shot-entry',
    status: 'review',
    income: null,
    rentalMode: 'balance-items',
    segments: [segment]
  };
  const html = page.home({
    settings: { goal: 0, shortcuts: {}, quick: {} },
    quickEntries: [entry],
    orders: [],
    rentalLeases: [],
    rentalSettlements: [],
    accountingExpenses: []
  });
  assert.match(html, /data-quick-guide-collapse aria-hidden="true"/);
  assert.match(html, /data-act="quick-toggle-guide" aria-expanded="false"/);
});

test('new quick entries default to the three-second view with optional sections collapsed', () => {
  const page = loadPage();
  const entry = {
    id: 'blank-quick',
    status: 'draft',
    income: null,
    rentalMode: '',
    billingOption: '',
    actualRentalFee: null,
    otherExpenses: 0,
    note: '',
    segments: []
  };
  const html = page.entryModal({ quickEntries: [entry], rentalLeases: [], settings: { quick: {} } }, entry);
  assert.match(html, /id="quick-income"/);
  assert.match(html, /暂未登记租号 · 可直接记账/);
  assert.doesNotMatch(html, /data-quick-lease/);
  assert.match(html, /data-quick-detail-collapse="expenses" aria-hidden="true"/);
  assert.match(html, /data-quick-detail-collapse="note" aria-hidden="true"/);
  assert.match(html, /data-quick-detail-collapse="details" aria-hidden="true"/);
  assert.match(html, /data-quick-detail-collapse="more" aria-hidden="true"/);
});

test('three-second quick entry removes repeated guidance and keeps only one compact options entry', () => {
  const page = loadPage();
  const lease = {
    id: 'compact-lease',
    remark: '验收 A 号',
    loginAccount: 'compact-account',
    platform: 'QQ区',
    region: '华东'
  };
  const entry = {
    id: 'compact-entry',
    status: 'draft',
    income: null,
    rentalMode: 'balance-manual',
    billingOption: 'coin',
    fillMethod: 'manual',
    rentalLeaseId: lease.id,
    actualRentalFee: null,
    otherExpenses: 0,
    note: '',
    segments: [{
      id: 'compact-segment',
      rentalLeaseId: lease.id,
      startedAt: '2026-12-01T01:00:00.000Z',
      ratioCoinPerYuan: 200000,
      startCashBalance: 100000000,
      startTotal: 300000000
    }]
  };
  const html = page.entryModal({
    quickEntries: [entry],
    rentalLeases: [lease],
    settings: { quick: {} }
  }, entry);
  assert.doesNotMatch(html, /确认后才计入净收入|没有收入也请填 0|选择这一单实际采用的计费方式|纯币数字怎么填|截图和手填只是录数方式/);
  assert.equal((html.match(/class="quick-more-entry(?:\s|")/g) || []).length, 1);
  assert.match(html, /data-quick-detail="more"[\s\S]*data-quick-detail="expenses"[\s\S]*data-quick-detail="note"[\s\S]*data-quick-detail="details"/);
  assert.match(html, /quick-rental-section-head[\s\S]*name="quick-fill-method"/);
  assert.doesNotMatch(html, /class="quick-fill-method"/);
  assert.doesNotMatch(html, /<span>账号备注<\/span>/);
  assert.doesNotMatch(html, /删除本次用号/);
  const manualPanel = html.match(/data-quick-mode-panel="balance-manual"[\s\S]*?data-quick-mode-panel="balance-items"/)?.[0] || '';
  assert.doesNotMatch(manualPanel, /data-quick-seg-start(?=[\s>])/);
  assert.doesNotMatch(manualPanel, /data-quick-seg-end(?=[\s>])/);
});

test('a balance segment created only to open a new quick entry does not expand optional details', () => {
  const page = loadPage();
  const entry = {
    id: 'blank-quick-auto-segment',
    status: 'draft',
    income: null,
    rentalMode: 'balance-manual',
    billingOption: 'coin',
    actualRentalFee: null,
    otherExpenses: 0,
    note: '',
    segments: [{
      id: 'auto-created-segment',
      startedAt: '2026-11-29T01:00:00.000Z',
      endedAt: '2026-11-29T01:00:00.000Z'
    }]
  };
  const html = page.entryModal(
    { quickEntries: [entry], rentalLeases: [], settings: { quick: {} } },
    entry,
    { autoCreatedSegmentIds: ['auto-created-segment'] }
  );
  assert.match(html, /data-quick-detail-collapse="details" aria-hidden="true"/);
  assert.match(html, /换号 \/ 补截图/);
  assert.doesNotMatch(html, /换号段 \/ 截图 1/);
});

test('whole-lease quick entries collapse per-order fee fields unless historical consumption exists', () => {
  const page = loadPage();
  const lease = {
    id: 'lease-whole',
    cycleId: 'cycle-whole',
    settlementMode: 'whole',
    platform: 'QQ区',
    region: '华东',
    loginAccount: 'whole-account'
  };
  const blank = {
    id: 'quick-whole-blank',
    status: 'draft',
    income: 300,
    rentalMode: 'balance-manual',
    billingOption: 'coin',
    fillMethod: 'manual',
    rentalLeaseId: 'lease-whole',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: []
  };
  const html = page.entryModal({ quickEntries: [blank], rentalLeases: [lease], settings: { quick: {} } }, blank);
  assert.match(html, /如需每单直接扣费，可在租号管理改为「按单结」/);
  assert.equal(page.footerState({rentalLeases:[lease]}, blank).hint,
    '当前租号设为「还号统一结」，号费等还号时统一算清');
  assert.match(html, /data-quick-detail-collapse="whole-cost" aria-hidden="true"/);

  const historical = {
    ...blank,
    id: 'quick-whole-history',
    segments: [{
      id: 'whole-history-seg',
      rentalLeaseId: 'lease-whole',
      startCashBalance: 20_000_000,
      endCashBalance: 18_000_000
    }]
  };
  const expanded = page.entryModal({ quickEntries: [historical], rentalLeases: [lease], settings: { quick: {} } }, historical);
  assert.match(expanded, /data-quick-detail-collapse="whole-cost" aria-hidden="false"|data-quick-detail-collapse="whole-cost"[^>]*class="qc-collapse is-open"|class="qc-collapse is-open"[^>]*data-quick-detail-collapse="whole-cost"/);
});

test('shared billing cards always use the same four-card order and explicit selected class', () => {
  const page = loadPage();
  const html = page.billingChoiceCards({ name:'billing-check', selected:'actual' });
  const labels = [...html.matchAll(/data-billing-choice="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(labels, ['coin', 'asset', 'actual', 'none']);
  assert.match(html, /qc-billing-choice is-selected" data-billing-choice="actual"/);
  assert.doesNotMatch(html, /:has\(/);
});

test('quick balance editor carries the selected head-armor pricing mode', () => {
  const page = loadPage();
  const segment = {
    id: 'mode-seg',
    startedAt: '2026-11-28T08:00:00.000Z',
    endedAt: '2026-11-28T09:00:00.000Z',
    ratioCoinPerYuan: 500000,
    startCashBalance: 10000000,
    endCashBalance: 9000000,
    suitBillingMode: 'split',
    suitQty: 1,
    suitPrice: 6,
    suitPriceUnit: 'cny',
    helmetQty: 1,
    helmetPrice: 2,
    helmetPriceUnit: 'cny',
    armorQty: 1,
    armorPrice: 3,
    armorPriceUnit: 'cny',
    ammoQty: 0
  };
  const entry = {
    id: 'mode-entry',
    status: 'review',
    income: 100,
    rentalMode: 'balance-manual',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: [segment]
  };
  const html = page.entryModal({ quickEntries: [entry], settings: { quick: {} } }, entry);
  assert.match(html, /<option value="split"\s+selected>六头、六甲分开算<\/option>/);
  assert.doesNotMatch(html, /data-quick-item-qty="suit"/);
  assert.match(html, /data-quick-item-qty="helmet"/);
  assert.match(html, /data-quick-item-qty="armor"/);
  assert.match(html, /切换后只按当前选择计费/);
});

test('workbench shortcut pills size to their full shortcut without clipping', () => {
  const css = fs.readFileSync(require.resolve('./quick-page.css'), 'utf8');
  assert.match(css, /\.quick-guide-row\{[^}]*grid-template-columns:minmax\(0,1fr\) max-content minmax\(62px,78px\)/);
  assert.match(css, /\.quick-guide-row kbd\{[^}]*width:max-content/);
  assert.match(css, /\.quick-guide-row kbd\{[^}]*padding:3px 10px/);
  assert.match(css, /\.quick-guide-row kbd\{[^}]*white-space:nowrap[^}]*overflow:visible/);
});

test('quick entry exposes the split control and previews the owner take-home', () => {
  const page = loadPage();
  const entry = {
    id: 'split-preview',
    status: 'review',
    income: 100,
    commissionRate: 10,
    splitCount: 2,
    rentalMode: 'manual',
    actualRentalFee: 20,
    otherExpenses: 0,
    segments: []
  };
  const html = page.entryModal({ quickEntries: [entry], settings: { quick: {} } }, entry);
  assert.match(html, /role="radiogroup" aria-label="收入归属"/);
  assert.match(html, /name="quick-split-count" value="1"/);
  assert.match(html, /name="quick-split-count" value="2"[^>]*checked/);
  const incomeRow = html.split('<div class="quick-entry-primary">')[1].split('id="quick-take-home-preview"')[0];
  assert.match(incomeRow, /id="quick-income"[\s\S]*id="quick-commission-rate"[\s\S]*name="quick-split-count"/);
  assert.doesNotMatch(html, /data-quick-detail(?:-collapse)?="income"|收入归属与抽成/);
  assert.match(html, /id="quick-take-home-preview" class="qc-collapse is-open" aria-hidden="false"/);
  const solo = { ...entry, commissionRate: 0, splitCount: 1 };
  assert.match(page.entryModal({}, solo), /id="quick-take-home-preview" class="qc-collapse" aria-hidden="true"/);
  assert.equal(page.quickCommissionText(300, 10, 1), '抽成 ¥30.00 · 抽后本人到手 ¥270.00');
  assert.equal(page.quickCommissionText(300, 0, 2), '收入 ¥300.00 ÷ 2人 = 本人到手 ¥150.00');
  assert.match(page.quickCommissionText(300, 101), /请填写 0 到 100/);
  assert.doesNotMatch(html, /俱乐部抽成 ¥0\.00/);
  assert.match(html, /抽后 ¥90\.00 ÷ 2人 = 本人到手 ¥45\.00/);
  const home = page.home({
    orders: [],
    rentalLeases: [],
    rentalSettlements: [],
    accountingExpenses: [],
    settings: { goal: 0, quick: {}, shortcuts: {} },
    quickEntries: [{
      ...entry,
      status: 'confirmed',
      confirmedAt: '2026-11-30T09:00:00.000Z',
      accountingDate: '2026-11-30'
    }]
  }, { todayKey: '2026-11-30' });
  assert.match(home, /2人平分 · 本人到手 ¥45\.00/);
});

test('manual coin entry only asks for cash and keeps item extras collapsed', () => {
  const page = loadPage();
  const segment = {
    id: 'manual-cash-segment',
    rentalLeaseId: 'lease-cash',
    startedAt: '2026-11-30T01:00:00.000Z',
    ratioCoinPerYuan: 500000,
    startCashBalance: 100000000
  };
  const entry = {
    id: 'manual-cash-entry',
    status: 'draft',
    income: null,
    rentalMode: 'balance-manual',
    billingOption: 'coin',
    fillMethod: 'manual',
    rentalLeaseId: 'lease-cash',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: [segment]
  };
  const html = page.entryModal({
    quickEntries: [entry],
    rentalLeases: [{
      id: 'lease-cash',
      loginAccount: 'cash-account',
      platform: 'QQ区',
      region: '华东'
    }],
    settings: { quick: {} }
  }, entry);
  const panel = html.match(/data-quick-mode-panel="balance-manual"[\s\S]*?data-quick-mode-panel="balance-items"/)?.[0] || '';
  assert.match(panel, /data-quick-seg-start-cash/);
  assert.match(panel, /data-quick-seg-end-cash/);
  assert.doesNotMatch(panel, /data-quick-seg-start-total/);
  assert.match(panel, /六套 \/ AW 子弹（按需填写）/);
  assert.match(panel, /data-quick-detail-collapse="extras" aria-hidden="true"/);
  assert.doesNotMatch(panel, /没有请填 0/);
});

test('manual balance inputs stay visible beside an actual-fee override and use player-friendly examples', () => {
  const page = loadPage();
  const segment = {
    id: 'manual-override-segment',
    rentalLeaseId: 'lease-override',
    ratioCoinPerYuan: 200000,
    startCashBalance: 100000000,
    endCashBalance: 80000000
  };
  const entry = {
    id: 'manual-override-entry',
    status: 'review',
    income: 300,
    rentalMode: 'balance-manual',
    billingOption: 'coin',
    fillMethod: 'manual',
    rentalLeaseId: 'lease-override',
    actualRentalFee: 268.9998,
    otherExpenses: 0,
    segments: [segment]
  };
  const html = page.entryModal({
    quickEntries: [entry],
    rentalLeases: [{
      id: 'lease-override',
      remark: '验收A号',
      loginAccount: 'lease-account',
      platform: 'QQ区',
      region: 'Q区',
      defaultCoinPerYuan: 200000
    }],
    settings: { quick: {} }
  }, entry);
  assert.match(html, /当前按实付金额 <b>¥269\.00<\/b> 计费/);
  assert.match(html, /data-act="quick-clear-override">改回按余额自动算/);
  assert.match(html, /data-quick-manual-list/);
  assert.match(html, /data-quick-seg-start-cash/);
  assert.match(html, /data-quick-seg-end-cash/);
  assert.match(html, /placeholder="例如 1亿 或 8000万"/);
  assert.doesNotMatch(html, /例如 317,814,999 或 317\.8M/);
  assert.match(html, /验收A号 · QQ区 · 还号统一结|验收A号 · QQ区 · 按单结/);
  assert.doesNotMatch(html, /QQ区 \/ Q区|未填平台|未填区服/);
});

test('manual total asset entry does not render item or bullet fields inside its active panel', () => {
  const page = loadPage();
  const segment = {
    id: 'manual-asset-segment',
    rentalLeaseId: 'lease-asset',
    startedAt: '2026-11-30T01:00:00.000Z',
    ratioCoinPerYuan: 500000,
    startTotal: 300000000
  };
  const entry = {
    id: 'manual-asset-entry',
    status: 'draft',
    income: null,
    rentalMode: 'asset',
    billingOption: 'asset',
    fillMethod: 'manual',
    rentalLeaseId: 'lease-asset',
    actualRentalFee: null,
    otherExpenses: 0,
    segments: [segment]
  };
  const html = page.entryModal({
    quickEntries: [entry],
    rentalLeases: [{
      id: 'lease-asset',
      loginAccount: 'asset-account',
      platform: 'QQ区',
      region: '华东'
    }],
    settings: { quick: {} }
  }, entry);
  const panel = html.match(/data-quick-mode-panel="asset"[\s\S]*?data-quick-mode-panel="cash-items"/)?.[0] || '';
  assert.match(panel, /data-quick-amount-input="startAsset"/);
  assert.match(panel, /data-quick-amount-input="endAsset"/);
  assert.doesNotMatch(panel, /data-quick-item|六套费用|AW子弹费用/);
});

test('workbench shows a compact in-progress card only when a start balance is waiting for the end balance', () => {
  const page = loadPage();
  const lease = {
    id: 'lease-running',
    loginAccount: 'running-account',
    remark: '陪玩 A 号',
    platform: 'QQ区',
    region: '华东'
  };
  const running = {
    id: 'running-entry',
    status: 'draft',
    createdAt: '2026-11-30T01:00:00.000Z',
    updatedAt: '2026-11-30T01:00:00.000Z',
    income: null,
    rentalMode: 'balance-manual',
    rentalLeaseId: lease.id,
    segments: [{
      id: 'running-segment',
      rentalLeaseId: lease.id,
      startedAt: '2026-11-30T01:00:00.000Z',
      startCashBalance: 80000000,
      startTotal: 300000000
    }]
  };
  const state = {
    quickEntries: [running],
    rentalLeases: [lease],
    rentalSettlements: [],
    accountingExpenses: [],
    orders: [],
    settings: { goal: 0, quick: {}, shortcuts: {} }
  };
  const html = page.home(state, { todayKey: '2026-11-30' });
  assert.match(html, /data-quick-progress-card="running-entry"/);
  assert.match(html, /开始哈夫币/);
  assert.match(html, /<span class="quick-progress-mode">按纯币算 · 手填<\/span>/);
  assert.match(html, /8,000 万/);
  assert.match(html, />本单进行中</);
  assert.match(html, /class="btn primary" data-act="quick-finish-linear" data-id="running-entry">结清本单<\/button>/);
  assert.match(html, /class="btn" data-act="quick-new">\+ 快速记一笔<\/button>/);
  assert.equal((html.match(/class="btn primary"/g) || []).length, 1);
  assert.match(html, /中途换号/);
  const another = {...running, id: 'parallel-draft', updatedAt: '2026-11-30T02:00:00.000Z'};
  const parallel = page.home({...state,quickEntries:[running, another]}, {todayKey:'2026-11-30'});
  assert.equal((parallel.match(/class="btn primary"/g) || []).length, 1);
  assert.match(parallel, /class="btn primary" data-act="quick-finish-linear" data-id="parallel-draft"/);
  assert.match(parallel, /class="btn" data-act="quick-finish-linear" data-id="running-entry"/);
  assert.match(html, /放弃/);
  assert.equal((html.match(/data-quick-progress-card="running-entry"/g) || []).length, 1);
  assert.doesNotMatch(html, /data-quick-current/);
  assert.doesNotMatch(html, />本次记录</);
  assert.doesNotMatch(html, /data-quick-pending-link/);
  assert.doesNotMatch(html, /3 亿|总资产 3亿/);
});

test('rental linkage styles use Apple motion tokens and reduced-motion fallbacks', () => {
  const css = fs.readFileSync(require.resolve('./quick-page.css'), 'utf8');
  assert.match(css, /\.quick-progress-card\{[\s\S]*var\(--ease-apple/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)\{[\s\S]*\.quick-progress-card/);
  assert.match(css, /\.quick-progress-main(?:,[^{]+)?\{font-variant-numeric:tabular-nums/);
});

test('manual total-asset mode computes asset fee and wording instead of pure-coin breakdown', () => {
  const page = loadPage();
  const lease = {
    id: 'lease-asset-manual',
    loginAccount: 'asset-account',
    remark: '验收A号',
    platform: 'QQ区',
    region: 'Q区',
    defaultCoinPerYuan: 200000
  };
  const completeEntry = {
    id: 'asset-manual-entry',
    status: 'draft',
    income: 300,
    rentalMode: 'asset',
    fillMethod: 'manual',
    rentalLeaseId: lease.id,
    segments: [{
      id: 'asset-seg-1',
      rentalLeaseId: lease.id,
      accountLabel: '验收A号',
      startTotal: 300000000,
      endTotal: 280000000,
      ratioCoinPerYuan: 200000
    }]
  };
  const state = {
    quickEntries: [],
    rentalLeases: [lease],
    rentalSettlements: [],
    accountingExpenses: [],
    orders: [],
    settings: { goal: 0, quick: { defaultCoinPerYuan: 200000 }, shortcuts: {} }
  };
  const completeHtml = page.entryModal(state, completeEntry, { isNew: true });
  const assetPanelSlice = completeHtml.slice(
    completeHtml.indexOf('data-quick-mode-panel="asset"'),
    completeHtml.indexOf('data-quick-mode-panel="cash-items"')
  );
  assert.match(assetPanelSlice, /id="quick-manual-total">¥100\.00</);
  assert.match(assetPanelSlice, /总资产变化 −2000万 → 租号费 ¥100\.00/);
  assert.doesNotMatch(assetPanelSlice, /还差开始总资产/);
  assert.doesNotMatch(assetPanelSlice, /填好开始、结束哈夫币和收入后/);

  const incompleteEntry = {
    ...completeEntry,
    segments: [{ ...completeEntry.segments[0], endTotal: null }]
  };
  const incompleteCalc = page.assetManualCalculation(incompleteEntry);
  assert.equal(incompleteCalc.complete, false);
  assert.equal(incompleteCalc.statusText, '还差结束总资产');
  assert.match(incompleteCalc.text, /开始、结束总资产/);
});

test('workbench keeps one primary start path, a quiet supplement entry, and the six-hour workday prompt', () => {
  const page = loadPage();
  const entry = {
    id: 'confirmed-workday-entry',
    status: 'confirmed',
    workdayId: 'wd-active',
    accountingDate: '2026-11-30',
    confirmedAt: '2026-11-30T05:00:00.000Z',
    income: 300,
    commissionRate: 10,
    splitCount: 1,
    otherExpenses: 0,
    rentalMode: 'none',
    rentalBooking: { bookedCost: 0, parts: [] },
    segments: []
  };
  const state = {
    workdays: [{
      id: 'wd-active',
      businessDate: '2026-11-30',
      openedAt: '2026-11-30T04:00:00.000Z',
      status: 'active'
    }],
    quickEntries: [entry],
    rentalLeases: [],
    rentalSettlements: [],
    accountingExpenses: [],
    orders: [],
    settings: { goal: 500, quick: {}, shortcuts: {} }
  };
  const html = page.home(state, {
    now: new Date('2026-11-30T13:00:00.000Z'),
    todayKey: '2026-11-30'
  });
  assert.equal((html.match(/data-act="quick-new"/g) || []).length, 1);
  assert.equal((html.match(/class="btn primary"/g) || []).length, 1);
  assert.match(html, /class="btn primary" data-act="quick-new">\+ 快速记一笔<\/button>/);
  assert.doesNotMatch(html, /开始接单|再接一单|直接补记一笔|打完收工/);
  assert.match(html, /data-quick-workday-prompt/);
  assert.match(html, /距上一单已过 8 小时/);
  assert.match(html, /data-act="quick-workday-continue"[^>]*>继续当前接单日<\/button>/);
  assert.match(html, /data-act="quick-workday-new"[^>]*>开启新接单日<\/button>/);
  assert.match(html, /当前接单日净赚/);
  assert.match(html, /class="quick-text-action" data-act="stats-open"[^>]*><svg[\s\S]*?<span>查看统计<\/span><\/button>/);
  assert.match(html, /class="quick-end-workday" data-act="quick-workday-end">结束今日接单<\/button>/);
  assert.match(html, /quick-target-track/);
});

test('tracking orders never introduce a second saturated primary action', () => {
  const page = loadPage();
  const trackingOrder = {
    id: 'tracking-order',
    name: '当前跟踪单',
    status: '进行中',
    segments: [],
    quickEntryId: ''
  };
  const html = page.home({
    quickEntries: [],
    orders: [trackingOrder],
    rentalLeases: [],
    rentalSettlements: [],
    accountingExpenses: [],
    settings: { goal: 500, quick: {}, shortcuts: {} }
  }, {
    now: new Date('2026-12-02T10:00:00.000Z'),
    todayKey: '2026-12-02'
  });
  assert.match(html, /class="btn primary" data-act="quick-new">\+ 快速记一笔<\/button>/);
  assert.match(html, /class="btn" data-act="edit-order" data-id="tracking-order">去结算<\/button>/);
  assert.doesNotMatch(html, /class="btn primary" data-act="edit-order"/);
});

test('cold start explains the rental setup path and lets own-account work continue', () => {
  const page = loadPage();
  const html = page.rentalGuideMarkup();
  assert.match(html, /data-quick-linear-empty-guide/);
  assert.match(html, /<h3>先添加一个租号<\/h3>/);
  assert.match(html, /登记起租余额和兑换比例后，接单自动算号费、扣余额，并统计这个号的累计收益。/);
  assert.match(html, /class="quick-linear-guide-mark"[\s\S]*?<svg viewBox="0 0 24 24"[\s\S]*?<rect x="3" y="5" width="18" height="14" rx="3"><\/rect>/);
  assert.match(html, /class="btn primary quick-linear-guide-primary" data-act="quick-add-rental-start">去添加租号<\/button>/);
  assert.match(html, /class="btn quick-linear-guide-secondary" data-act="quick-use-own-start">用自有号直接记账（不计号费）<\/button>/);
  assert.doesNotMatch(html, /quick-linear-guide-card|quick-linear-guide-copy|quick-linear-own-link/);
});

test('closing the active workday clears the dashboard even when today already has confirmed records', () => {
  const page = loadPage();
  const state = {
    workdays: [{
      id: 'wd-closed',
      businessDate: '2026-12-02',
      openedAt: '2026-12-02T01:00:00.000Z',
      closedAt: '2026-12-02T09:00:00.000Z',
      status: 'closed'
    }],
    quickEntries: [{
      id: 'confirmed-before-close',
      status: 'confirmed',
      workdayId: 'wd-closed',
      accountingDate: '2026-12-02',
      confirmedAt: '2026-12-02T08:00:00.000Z',
      income: 300,
      commissionRate: 10,
      splitCount: 1,
      otherExpenses: 0,
      rentalMode: 'none',
      rentalBooking: { bookedCost: 0, parts: [] },
      segments: []
    }],
    rentalLeases: [],
    rentalSettlements: [],
    accountingExpenses: [],
    orders: [],
    settings: { goal: 500, quick: {}, shortcuts: {} }
  };
  const html = page.home(state, {
    now: new Date('2026-12-02T10:00:00.000Z'),
    todayKey: '2026-12-02',
    accounting: { net: 270, income: 270, rentalCost: 0, otherExpense: 0, confirmedCount: 1 }
  });
  const overview = html.match(/<section class="quick-panel quick-overview[\s\S]*?<\/section>/)?.[0] || '';
  assert.match(overview, /class="quick-total [^"]*">¥0\.00<\/strong>/);
  assert.match(overview, /接单 <b>0 笔<\/b>/);
  assert.doesNotMatch(overview, /¥270\.00/);
  assert.doesNotMatch(html, /data-act="quick-workday-end"/);
});

test('legacy ledgers without workdays keep the same dashboard totals', () => {
  const page = loadPage();
  const state = {
    quickEntries: [{
      id: 'legacy-confirmed',
      status: 'confirmed',
      accountingDate: '2026-12-02',
      confirmedAt: '2026-12-02T03:00:00.000Z',
      income: 300,
      commissionRate: 10,
      splitCount: 1,
      otherExpenses: 0,
      rentalMode: 'none',
      rentalBooking: { bookedCost: 0, parts: [] },
      segments: []
    }],
    rentalLeases: [],
    rentalSettlements: [],
    accountingExpenses: [],
    orders: [],
    settings: { goal: 500, quick: {}, shortcuts: {} }
  };
  const html = page.home(state, {
    now: new Date('2026-12-02T10:00:00.000Z'),
    todayKey: '2026-12-02'
  });
  assert.match(html, /当前接单日净赚[\s\S]*¥270\.00/);
  assert.match(html, /本人到手 <b>¥270\.00<\/b>/);
  assert.match(html, /接单 <b>1 笔<\/b>/);
  assert.ok(Object.prototype.hasOwnProperty.call(state, 'quickEntries'));
  assert.equal(state.workdays, undefined);
});

test('confirmed records without a cached net use the calculated amount in date subtotals', () => {
  const page = loadPage();
  const entry = {
    id: 'legacy-no-cached-net',
    status: 'confirmed',
    accountingDate: '2026-12-02',
    confirmedAt: '2026-12-02T03:00:00.000Z',
    income: 300,
    commissionRate: 10,
    splitCount: 1,
    otherExpenses: 0,
    rentalMode: 'none',
    rentalBooking: { bookedCost: 0, parts: [] },
    segments: []
  };
  assert.equal(Object.hasOwn(entry, 'net'), false);
  const html = page.home({
    quickEntries: [entry],
    rentalLeases: [],
    rentalSettlements: [],
    accountingExpenses: [],
    orders: [],
    settings: { goal: 500, quick: {}, shortcuts: {} }
  }, {
    now: new Date('2026-12-02T10:00:00.000Z'),
    todayKey: '2026-12-02'
  });
  const group = html.match(/<div class="quick-date-group"[\s\S]*?<div class="quick-date-group-head">([\s\S]*?)<\/div>/)?.[1] || '';
  assert.match(group, /1 笔 · 净收入 ¥270\.00/);
});

test('linear start, swap, and finish dialogs expose only the focused fields for each step', () => {
  const page = loadPage();
  const leaseA = {
    id: 'lease-linear-a',
    remark: '验收 A 号',
    loginAccount: 'linear-a',
    platform: 'QQ区',
    billingMode: 'balance-manual',
    defaultCoinPerYuan: 200000,
    initialHaufcoin: 100000000
  };
  const leaseB = {
    id: 'lease-linear-b',
    remark: '验收 B 号',
    loginAccount: 'linear-b',
    platform: '微信区',
    billingMode: 'balance-manual',
    defaultCoinPerYuan: 200000,
    initialHaufcoin: 80000000
  };
  const running = {
    id: 'linear-running',
    status: 'draft',
    income: null,
    commissionRate: 10,
    splitCount: 1,
    rentalMode: 'balance-manual',
    billingOption: 'coin',
    rentalLeaseId: leaseA.id,
    otherExpenses: 0,
    linearFlow: true,
    segments: [{
      id: 'linear-running-segment',
      rentalLeaseId: leaseA.id,
      billingMode: 'balance-manual',
      startedAt: '2026-12-02T01:00:00.000Z',
      startCashBalance: 100000000
    }]
  };
  const state = {
    rentalLeases: [leaseA, leaseB],
    quickEntries: [running],
    orders: [],
    rentalSettlements: [],
    accountingExpenses: [],
    settings: { quick: {} }
  };
  const swap = page.swapLinearModal(state, running);
  assert.match(swap, />已打空（填 0）<\/button>/);
  assert.match(swap, />旧号收尾</);
  assert.match(swap, />换上新号</);
  assert.match(swap, />新号开局余额</);

  const finish = page.finishLinearModal(state, running);
  assert.match(finish, /quick-finish-context/);
  assert.match(finish, /id="quick-linear-finish-income"/);
  assert.match(finish, /id="quick-linear-finish-commission"/);
  assert.match(finish, /name="quick-linear-split" value="1"/);
  assert.match(finish, /id="quick-linear-finish-end"/);
  assert.match(finish, /data-rate="0"[^>]*>0%<\/button>/);
  assert.match(finish, /data-rate="10"[^>]*>10%<\/button>/);
  assert.match(finish, /data-rate="15"[^>]*>15%<\/button>/);
  assert.match(finish, /data-rate="20"[^>]*>20%<\/button>/);
  assert.match(finish, /id="quick-linear-net-preview"/);

  const combined = `${swap}\n${finish}`;
  assert.doesNotMatch(combined, /这一班|开班|下班|营业日|safeStorage|ciphertext|API|IPC|JSON|SQL|HTTP/);
});

test('linear workday pages use Apple motion tokens, scaleX progress, and no masking blur', () => {
  const quickCss = fs.readFileSync(require.resolve('./quick-page.css'), 'utf8');
  const statsCss = fs.readFileSync(require.resolve('./stats-page.css'), 'utf8');
  const app = fs.readFileSync(require.resolve('./app.js'), 'utf8');
  assert.match(quickCss, /--ease-apple/);
  assert.match(quickCss, /prefers-reduced-motion:reduce/);
  assert.match(quickCss, /--goal-progress/);
  assert.match(quickCss, /\.quick-end-workday\{[\s\S]*align-self:flex-start/);
  assert.match(statsCss, /prefers-reduced-motion:reduce/);
  assert.doesNotMatch(`${quickCss}\n${statsCss}`, /backdrop-filter/);
  assert.match(app, /quick-new/);
  assert.match(app, /quick-swap-linear/);
  assert.match(app, /quick-finish-linear/);
  assert.match(app, /saveEntry\(state,entry\.id,input,\{confirm:true/);
  assert.match(app, /page='stats'/);
  assert.doesNotMatch(app, /收工结账/);
});

test('cold-start rental guide is one narrow Apple-style surface and expands into the standard start form', () => {
  const css = fs.readFileSync(require.resolve('./quick-page.css'), 'utf8');
  const app = fs.readFileSync(require.resolve('./app.js'), 'utf8');
  assert.match(css, /\.modal\.quick-linear-guide-dialog\{[\s\S]*?position:relative;[\s\S]*?width:min\(440px,calc\(100vw - 32px\)\)[\s\S]*?border-radius:16px/);
  assert.match(css, /\.quick-linear-guide-dialog>\.modal-head\{[\s\S]*?border:0/);
  assert.match(css, /\.quick-linear-guide-dialog>\.modal-body\{[\s\S]*?padding:28px 28px 24px/);
  assert.match(css, /\.quick-linear-guide-mark\{[\s\S]*?width:48px;[\s\S]*?height:48px;[\s\S]*?border-radius:14px;[\s\S]*?background:#eef4ff/);
  assert.match(css, /\.quick-linear-guide-mark svg\{[\s\S]*?width:22px;[\s\S]*?height:22px/);
  assert.match(css, /\.quick-linear-guide-actions\{[\s\S]*?gap:10px;[\s\S]*?margin-top:22px/);
  assert.match(css, /\.modal \.quick-linear-guide-primary\{[\s\S]*?height:40px;[\s\S]*?border-radius:10px/);
  assert.match(css, /\.modal \.quick-linear-guide-secondary\{[\s\S]*?height:38px;[\s\S]*?border-radius:10px;[\s\S]*?background:#f3f6fa/);
  assert.match(css, /@keyframes quick-linear-own-expand/);
  assert.doesNotMatch(app, /modal\('开打登记'/);
  assert.match(app, /openQuickNew\(\{ownAccount:true,returnFocusNode:accountModal\.returnFocusNode\}\)/);
  assert.match(app, /quick-linear-guide-dialog/);
  assert.match(app, /quick-linear-own-expand/);
});

test('workbench and whole-lease editor describe a deferred reference fee without deducting it', () => {
  const page = loadPage();
  const now = new Date(2026, 11, 3, 12);
  const accountingDate = '2026-12-03';
  const entry = {
    id:'deferred-reference', status:'confirmed', createdAt:now.toISOString(), confirmedAt:now.toISOString(),
    accountingDate, workdayId:'active-day', income:150, commissionRate:0, otherExpenses:0,
    rentalMode:'balance-items', billingOption:'coin', fillMethod:'screenshot', rentalLeaseId:'whole-lease', actualRentalFee:24.10,
    segments:[{id:'whole-segment', rentalLeaseId:'whole-lease', ratioCoinPerYuan:200000}]
  };
  const state = {
    workdays:[{id:entry.workdayId, businessDate:accountingDate, status:'active', openedAt:now.toISOString()}],
    quickEntries:[entry], rentalLeases:[{id:'whole-lease', settlementMode:'whole'}],
    rentalSettlements:[], orders:[], accountingExpenses:[], settings:{quick:{}, shortcuts:{}}
  };

  const home = page.home(state, {now});
  assert.match(home, /号费 <b>¥0\.00<\/b><\/span>\s*<span[^>]*>另有还号统一结的租号费约 ¥24\.10/);
  for (const rentalMode of ['balance-items', 'balance-manual', 'asset', 'manual']) {
    const edited = {...entry, rentalMode};
    const modal = page.entryModal(state, edited);
    assert.match(modal, /本单参考号费/);
    assert.match(modal, /如需每单直接扣费，可在租号管理改为「按单结」/);
    assert.doesNotMatch(modal, /本次按实际租号费|实际租号费（按这个数算）|当前按实付金额|当前使用实际支付金额|实际付给商行/);
    assert.match(modal, /<b>参考<\/b><small>直接填写本单参考号费/);
    const footer = page.footerState(state, edited);
    assert.equal(footer.net, 150);
    assert.equal(footer.hint, '本单估算号费约 ¥24.10 · 待还号统一结，不重复扣进单笔净收入');
  }
  const changed = page.footerState(state, {...entry, actualRentalFee:28.25});
  assert.equal(changed.net, 150);
  assert.match(changed.hint, /¥28\.25/);

  const settled = QingchangAccountingLedger.upsertRentalSettlement(state, {
    leaseId:entry.rentalLeaseId, estimateMethod:'actual', actualAmount:27, accountingDate
  }, {now:now.toISOString()}).state;
  const settledHome = page.home(settled, {now});
  assert.match(settledHome, /号费 <b>¥27\.00<\/b>/);
  assert.doesNotMatch(settledHome, /另有还号统一结的租号费约/);
  assert.match(page.footerState(settled, entry).hint, /已还号统一结/);
});
