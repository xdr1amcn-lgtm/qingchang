const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const page = require('./loadouts-page');
const model = require('./loadouts-model');

function seededState() {
  const state = { version: 1, loadouts: { weapons: [], codes: [] } };
  let value = 0;
  const idFactory = () => `page-${++value}`;
  const first = model.addCode(state, { weaponId: 'preset-m7', code: 'M7-LONG-CODE-ABCDEFGHIJKLMNOPQRSTUVWXYZ', note: '35万的M7 · 红点＋3.5倍镜' }, { idFactory, at: '2026-11-20T01:00:00.000Z' });
  const second = model.addCode(state, { weaponId: 'preset-m7', code: 'M7-SECOND-CODE', note: '红点M7' }, { idFactory, at: '2026-11-20T02:00:00.000Z' });
  model.toggleFavorite(state, first.record.id, { at: '2026-11-20T03:00:00.000Z' });
  return { state, first, second };
}

function categoryStates(html) {
  return [...html.matchAll(/data-act="loadout-toggle-category" data-category="([^"]+)" aria-expanded="(true|false)"/g)]
    .map((match) => ({ category: match[1], expanded: match[2] }));
}

test('first view starts collapsed with no selected weapon and no repeated page summary', () => {
  const { state } = seededState();
  const html = page.render(state, { search: '', selectedWeaponId: '', expandedCategory: '' });
  assert.deepEqual(categoryStates(html), [
    { category: '步枪', expanded: 'false' },
    { category: '冲锋枪', expanded: 'false' },
    { category: '精确射手步枪', expanded: 'false' },
    { category: '机枪', expanded: 'false' },
    { category: '狙击枪', expanded: 'false' }
  ]);
  assert.match(html, /从左边选一把枪/);
  assert.doesNotMatch(html, /class="loadout-weapon/);
  assert.doesNotMatch(html, /loadouts-summary/);
  assert.doesNotMatch(html, /主播和陪玩共用这台电脑上的记录/);
});

test('one category opens at a time and the selected weapon gets the light blue row', () => {
  const { state } = seededState();
  const html = page.render(state, { search: '', selectedWeaponId: 'preset-m7', expandedCategory: '步枪' });
  const states = categoryStates(html);
  assert.equal(states.filter((item) => item.expanded === 'true').length, 1);
  assert.deepEqual(states.find((item) => item.category === '步枪'), { category: '步枪', expanded: 'true' });
  assert.match(html, /id="loadout-category-panel-0"/);
  assert.match(html, /M7战斗步枪/);
  assert.match(html, /loadout-weapon is-selected/);
});

test('favorite codes use the compact note, code and copy row before the directory', () => {
  const { state, first } = seededState();
  const html = page.render(state, { search: '', selectedWeaponId: 'preset-m7', expandedCategory: '步枪' });
  assert.match(html, /class="loadouts-favorites"/);
  assert.match(html, /class="loadout-favorites-list"/);
  assert.doesNotMatch(html, /置顶的是具体改枪码/);
  assert.match(html, new RegExp(`class="loadout-code loadout-code-favorite"[^>]*data-id="${first.record.id}"`));
  assert.ok(html.indexOf('loadout-favorite-note') < html.indexOf('loadout-code-favorite'));
  assert.ok(html.indexOf('loadout-code-favorite') < html.indexOf('loadout-copy', html.indexOf('loadout-favorite-note')));
});

test('records put note first, keep code and copy in the same row, and highlight the current gun', () => {
  const { state, first, second } = seededState();
  const html = page.render(state, { search: '', selectedWeaponId: 'preset-m7', expandedCategory: '步枪' });
  assert.match(html, /class="loadouts-records has-selection"/);
  assert.match(html, /<h2>M7战斗步枪<\/h2>/);
  assert.match(html, /＋ 添加改枪码/);
  assert.match(html, /35万的M7/);
  assert.match(html, /红点M7/);
  assert.match(html, new RegExp(`id="loadout-code-${first.record.id}"`));
  assert.match(html, new RegExp(`id="loadout-code-${second.record.id}"`));
  assert.ok(html.indexOf('loadout-note') < html.indexOf('loadout-code" data-act="loadout-open-code"'));
  assert.ok(html.indexOf('data-act="loadout-copy"') < html.indexOf('class="loadout-more"'));
});

test('blank notes fall back to the weapon name and only then show the other category', () => {
  const state = { version: 1, loadouts: { weapons: [], codes: [] } };
  let value = 0;
  const idFactory = () => `fallback-${++value}`;
  const custom = model.addWeapon(state, { name: '自制试验枪', category: '其他' }, { idFactory });
  model.addCode(state, { weaponId: custom.weapon.id, code: 'CUSTOM-CODE', note: '' }, { idFactory, at: '2026-11-20T01:00:00.000Z' });
  const html = page.render(state, { search: '', selectedWeaponId: custom.weapon.id, expandedCategory: '其他' });
  assert.deepEqual(categoryStates(html).slice(-1), [{ category: '其他', expanded: 'true' }]);
  assert.match(html, /class="loadout-note" title="自制试验枪"/);
  assert.match(html, /CUSTOM-CODE/);
  assert.match(html, /<h2>自制试验枪<\/h2>/);
});

test('long notes keep priority while codes stay truncated and copy remains fixed at the end', () => {
  const { state, first } = seededState();
  const html = page.render(state, { search: '', selectedWeaponId: 'preset-m7', expandedCategory: '步枪' });
  assert.match(html, new RegExp(`title="${first.record.code}"`));
  const css = fs.readFileSync(require.resolve('./loadouts-page.css'), 'utf8');
  assert.match(css, /\.loadout-row\{[^}]*grid-template-columns:minmax\(170px,1\.6fr\) minmax\(120px,\.6fr\) auto auto/);
  assert.match(css, /\.loadout-note>span\{[^}]*line-clamp:2/);
  assert.match(css, /\.loadout-code\{[^}]*text-overflow:ellipsis/);
  assert.match(css, /\.loadout-copy\{[^}]*flex:none/);
});

test('search stays flat in result order, keeps note matches, and clearing restores the previous category', () => {
  const state = { version: 1, loadouts: { weapons: [], codes: [] } };
  const idFactory = (() => {
    let value = 0;
    return () => `order-${++value}`;
  })();
  model.addCode(state, { weaponId: 'preset-m7', code: 'M7-CODE', note: 'P90' }, { idFactory });
  model.addCode(state, { weaponId: 'preset-p90', code: 'P90-CODE', note: 'M7' }, { idFactory });
  const ids = (html) => [...html.matchAll(/data-act="loadout-select-weapon" data-id="([^"]+)"/g)].map((match) => match[1]);

  const m7Search = page.render(state, { search: 'M7', selectedWeaponId: 'preset-m7', expandedCategory: '步枪' });
  assert.deepEqual(ids(m7Search), ['preset-m7', 'preset-p90', 'preset-m700']);
  assert.match(m7Search, /class="loadout-search-results"/);
  assert.doesNotMatch(m7Search, /loadout-category-toggle/);
  assert.match(m7Search, /loadout-weapon-category">步枪/);
  assert.match(m7Search, /loadout-weapon-category">冲锋枪/);

  const p90Search = page.render(state, { search: 'P90', selectedWeaponId: 'preset-p90', expandedCategory: '步枪' });
  assert.deepEqual(ids(p90Search), ['preset-p90', 'preset-m7']);
  assert.match(p90Search, /M7战斗步枪/);

  const cleared = page.render(state, { search: '', selectedWeaponId: 'preset-m7', expandedCategory: '步枪' });
  assert.doesNotMatch(cleared, /loadout-search-results/);
  assert.deepEqual(categoryStates(cleared).filter((item) => item.expanded === 'true'), [{ category: '步枪', expanded: 'true' }]);
});
