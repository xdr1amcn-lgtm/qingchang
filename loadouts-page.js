(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.QingchangLoadoutsPage = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  const model = typeof require === 'function' ? require('./loadouts-model') : globalThis.QingchangLoadoutsModel;
  const DIRECTORY_CATEGORIES = Object.freeze(['步枪', '冲锋枪', '精确射手步枪', '机枪', '狙击枪', '其他']);

  function esc(value = '') {
    return String(value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[character]));
  }

  function normalizeView(state, view = {}) {
    model.migrate(state);
    view.search = String(view.search || '');
    view.expandedCategory = String(view.expandedCategory || '');
    view.selectedWeaponId = String(view.selectedWeaponId || '');
    if (view.selectedWeaponId && !model.weaponById(state, view.selectedWeaponId)) view.selectedWeaponId = '';
    return view;
  }

  function favoriteCard(state, code) {
    const weapon = model.weaponById(state, code.weaponId);
    const label = model.codeLabel(code, weapon);
    return `<article class="loadout-favorite-card">
      <div class="loadout-favorite-note" title="${esc(label)}">
        <span class="loadout-favorite-title">${esc(label)}</span>
        <small title="${esc(weapon.category)} · ${esc(weapon.name)}">${esc(weapon.category)} · ${esc(weapon.name)}</small>
      </div>
      <button class="loadout-code loadout-code-favorite" data-act="loadout-open-code" data-id="${esc(code.id)}" title="${esc(code.code)}" aria-label="查看完整改枪码">${esc(code.code)}</button>
      <button class="btn sm primary loadout-copy" data-act="loadout-copy" data-id="${esc(code.id)}" title="复制完整改枪码">复制</button>
    </article>`;
  }

  function weaponButton(state, weapon, selectedId, showCategory = false) {
    const count = model.codesFor(state, weapon.id).length;
    return `<button type="button" class="loadout-weapon${weapon.id === selectedId ? ' is-selected' : ''}" data-act="loadout-select-weapon" data-id="${esc(weapon.id)}" aria-pressed="${weapon.id === selectedId}">
      <span title="${esc(weapon.name)}"><span class="loadout-weapon-name">${esc(weapon.name)}</span>${showCategory ? `<em class="loadout-weapon-category">${esc(weapon.category)}</em>` : ''}</span>
      ${count ? `<small class="loadout-weapon-count">${count}</small>` : ''}
    </button>`;
  }

  function categoryGroup(state, group, index, selectedId, expandedCategory) {
    const expanded = group.category === expandedCategory;
    const panelId = `loadout-category-panel-${index}`;
    return `<section class="loadout-directory-group${expanded ? ' is-open' : ''}">
      <h3 class="loadout-category-heading">
        <button type="button" class="loadout-category-toggle" data-act="loadout-toggle-category" data-category="${esc(group.category)}" aria-expanded="${expanded}" aria-controls="${panelId}">
          <span>${esc(group.category)}</span>
          <svg class="loadout-category-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
        </button>
      </h3>
      ${expanded ? `<div class="loadout-weapon-list" id="${panelId}">${group.weapons.map((weapon) => weaponButton(state, weapon, selectedId)).join('')}</div>` : ''}
    </section>`;
  }

  function codeRow(state, code, weapon) {
    const label = model.codeLabel(code, weapon);
    return `<article class="loadout-row" id="loadout-code-${esc(code.id)}" data-code-id="${esc(code.id)}" tabindex="-1">
      <div class="loadout-note" title="${esc(label)}">
        <span>${esc(label)}</span>
        ${code.favorite ? '<small>常用</small>' : ''}
      </div>
      <button class="loadout-code" data-act="loadout-open-code" data-id="${esc(code.id)}" title="${esc(code.code)}" aria-label="查看 ${esc(label)} 的完整改枪码">${esc(code.code)}</button>
      <button class="btn sm loadout-copy" data-act="loadout-copy" data-id="${esc(code.id)}" title="复制完整改枪码">复制</button>
      <details class="loadout-more">
        <summary aria-label="更多操作" title="更多操作">⋯</summary>
        <div class="loadout-menu">
          <button data-act="loadout-favorite" data-id="${esc(code.id)}">${code.favorite ? '取消常用' : '设为常用'}</button>
          <button data-act="loadout-edit-code" data-id="${esc(code.id)}">编辑</button>
          <button class="is-danger" data-act="loadout-delete-code" data-id="${esc(code.id)}">删除</button>
        </div>
      </details>
    </article>`;
  }

  function render(state, view = {}) {
    normalizeView(state, view);
    const visibleWeapons = model.searchWeapons(state, view.search);
    const selected = view.selectedWeaponId ? model.weaponById(state, view.selectedWeaponId) : null;
    const selectedCodes = selected ? model.codesFor(state, selected.id) : [];
    const favorites = model.favoriteCodes(state);
    const groups = DIRECTORY_CATEGORIES
      .map((category, index) => ({
        category,
        index,
        weapons: visibleWeapons.filter((weapon) => weapon.category === category)
      }))
      .filter((group) => group.weapons.length);

    const searching = Boolean(String(view.search || '').trim());
    const searchResultsHtml = visibleWeapons.length
      ? `<section class="loadout-search-results">
          <div class="loadout-search-results-head"><h3>搜索结果</h3><span>${visibleWeapons.length}</span></div>
          <div class="loadout-weapon-list">${visibleWeapons.map((weapon) => weaponButton(state, weapon, selected?.id, true)).join('')}</div>
        </section>`
      : '';
    const categoryHtml = groups.length
      ? `<div class="loadout-directory" aria-label="武器目录">${groups.map((group) => categoryGroup(state, group, group.index, selected?.id, view.expandedCategory)).join('')}</div>`
      : '';
    const weaponsHtml = searching
      ? searchResultsHtml || `<div class="loadout-side-empty"><b>没有找到武器</b><p>换个枪名、简称或备注试试。</p><button class="btn sm" data-act="loadout-clear-search">清除搜索</button></div>`
      : categoryHtml || `<div class="loadout-side-empty"><b>没有找到武器</b><p>换个枪名、简称或备注试试。</p></div>`;

    const recordContent = !selected
      ? `<div class="loadout-empty loadout-records-idle"><b>从左边选一把枪</b></div>`
      : `<div class="loadout-records-head">
          <div>
            <span class="loadout-category-label">${esc(selected.category)}${selectedCodes.length ? ` · ${selectedCodes.length} 条改枪码` : ''}</span>
            <h2>${esc(selected.name)}</h2>
          </div>
          <button class="btn primary" data-act="loadout-add-code" data-weapon-id="${esc(selected.id)}">＋ 添加改枪码</button>
        </div>
        ${selectedCodes.length
          ? `<div class="loadout-code-list">${selectedCodes.map((code) => codeRow(state, code, selected)).join('')}</div>`
          : `<div class="loadout-empty loadout-records-empty"><b>还没有 ${esc(selected.name)} 的改枪码</b><p>添加后换号也能直接复制。</p><button class="btn primary" data-act="loadout-add-code" data-weapon-id="${esc(selected.id)}">＋ 添加改枪码</button></div>`}`;

    return `<section class="loadouts-page">
      <header class="loadouts-page-head">
        <h1>我的改枪</h1>
      </header>

      ${favorites.length ? `<section class="loadouts-favorites" aria-labelledby="loadouts-favorites-title">
        <div class="loadouts-favorites-head"><h2 id="loadouts-favorites-title">常用</h2></div>
        <div class="loadout-favorites-list">${favorites.map((code) => favoriteCard(state, code)).join('')}</div>
      </section>` : ''}

      <div class="loadouts-layout">
        <aside class="loadouts-weapon-panel" aria-label="武器分类">
          <div class="loadout-search-wrap">
            <input class="search loadouts-search" data-search="loadouts" value="${esc(view.search)}" placeholder="搜索枪名、简称或备注" aria-label="搜索武器">
            ${view.search ? '<button class="loadout-search-clear" data-act="loadout-clear-search" aria-label="清除搜索">清除</button>' : ''}
          </div>
          <div class="loadouts-weapon-scroll">${weaponsHtml}</div>
          <button class="loadout-add-weapon" data-act="loadout-add-weapon">＋ 添加其他武器</button>
        </aside>

        <section class="loadouts-records${selected ? ' has-selection' : ''}" aria-live="polite">${recordContent}</section>
      </div>
    </section>`;
  }

  return { DIRECTORY_CATEGORIES, normalizeView, render };
});
