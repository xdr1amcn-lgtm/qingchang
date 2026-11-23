const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const QingchangQuickLedger = require('./quick-ledger');

function loadPage() {
  const context = vm.createContext({
    window: {
      QingchangQuickLedger,
      qingchangDomain: { ratioToWan: value => String(Number(value) / 10000) }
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
  assert.doesNotMatch(html, /data-quick-item-treatment="suit"/);
  assert.doesNotMatch(html, /data-quick-item-treatment="ammo"/);
  assert.match(html, /只计入总资产，不从哈夫币现金扣/);
  assert.match(html, /data-quick-item-rule/);
  assert.match(html, /<option value="asset-only"\s+selected>/);
  assert.match(html, /<details class="quick-balance-override-box"[^>]*>/);
  assert.doesNotMatch(html, /<details class="quick-balance-override-box"[^>]*\sopen/);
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

test('screenshot workspace uses two shortcut groups, in-app image actions, and one whole-entry delete in the editor', () => {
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
  assert.ok(modal.indexOf('>收入与支出<') < modal.indexOf('>租号费<'));
  assert.ok(modal.indexOf('>租号费<') < modal.indexOf('>截图与消耗明细<'));
  assert.match(modal, /data-act="quick-view-shot"/);
  assert.equal((modal.match(/>查看截图<\/button>/g) || []).length, 4);
  assert.match(modal, /点击放大/);
  assert.doesNotMatch(modal, /target="_blank"/);
  assert.doesNotMatch(modal, /本次净收入/);
  assert.equal((modal.match(/data-act="quick-delete"/g) || []).length, 1);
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
