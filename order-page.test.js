const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('order checkpoint screenshots use the in-app viewer instead of a new window', () => {
  const source = fs.readFileSync(path.join(__dirname, 'order-page.js'), 'utf8');
  assert.doesNotMatch(source, /target="_blank"/);
  assert.match(source, /data-act="order-view-shot"/);
  assert.match(source, /data-checkpoint=/);
  assert.match(source, /data-act="order-delete"/);
});

function loadOrderPage() {
  const context = vm.createContext({ window: {}, console });
  for (const file of ['domain.js', 'order-page.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), context);
  }
  return context.window.QingchangOrderPage;
}

test('order balance hints reuse the shared amount parser without blocking', () => {
  const page = loadOrderPage();
  const suspicious = page.amountInputState('1万2');
  assert.equal(suspicious.tone, 'is-hint');
  assert.match(suspicious.text, /是不是想写 1\.2万（12,000）/);
  assert.equal(page.amountInputState('12000').tone, '');
  assert.doesNotMatch(page.amountInputState('12000').text, /是不是想写/);
});

test('order balance input rejects fractional coins while saved legacy values stay readable', () => {
  const page = loadOrderPage();
  for (const value of ['1.5', '1.2345K']) {
    const state = page.amountInputState(value);
    assert.equal(state.tone, 'is-error', value);
    assert.match(state.text, /换算后不是整数/, value);
  }
  assert.equal(page.amountInputState('1.5', { allowLegacy: true }).tone, 'is-legacy');
  for (const [value, expected] of [
    ['1.5M', '1,500,000 币 · 约 150 万 · 150万'],
    ['120w', '1,200,000 币 · 约 120 万 · 120万'],
    ['1亿2000万', '120,000,000 币 · 约 1.2 亿 · 120M']
  ]) {
    assert.equal(page.amountInputState(value).tone, '', value);
    assert.match(page.amountInputState(value).text, new RegExp(expected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), value);
  }
});
