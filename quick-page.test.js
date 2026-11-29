const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const QingchangQuickLedger = require('./quick-ledger');
const QingchangAccountingLedger = require('./accounting-ledger');

function loadPage() {
  const context = vm.createContext({
    window: {
      QingchangQuickLedger,
      QingchangAccountingLedger,
      qingchangDomain: require('./domain')
    },
    structuredClone,
    console
  });
  vm.runInContext(fs.readFileSync(require.resolve('./quick-page.js'), 'utf8'), context);
  return context.window.QingchangQuickPage;
}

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
  assert.match(home, /data-act="quick-view-shot"/);
  assert.match(home, /点击放大/);
  assert.doesNotMatch(home, /target="_blank"/);

  const modal = page.entryModal(state, entry);
  assert.ok(modal.indexOf('>这次收入<') < modal.indexOf('>租号费<'));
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
  const html = page.home(state, { todayKey: '2026-11-28' });
  assert.match(html, /今日净收入[\s\S]*¥290\.00/);
  assert.match(html, /还差 ¥210\.00/);
  assert.match(html, /号钱 <b>¥10\.00<\/b>/);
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

test('the four-shot guide opens automatically when a saved screenshot exists', () => {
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
  assert.match(html, /data-quick-guide-collapse aria-hidden="false"|data-quick-guide-collapse[^>]*class="qc-collapse is-open"|class="qc-collapse is-open"[^>]*data-quick-guide-collapse/);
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
  assert.match(html, /data-quick-lease/);
  assert.match(html, /data-quick-detail-collapse="expenses" aria-hidden="true"/);
  assert.match(html, /data-quick-detail-collapse="note" aria-hidden="true"/);
  assert.match(html, /data-quick-detail-collapse="details" aria-hidden="true"/);
  assert.match(html, /data-quick-detail-collapse="more" aria-hidden="true"/);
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
  assert.match(html, /添加换号段 \/ 补截图/);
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
  assert.match(html, /本单只记收入，号钱在还号时统一结/);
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
