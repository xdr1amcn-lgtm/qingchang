(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.QingchangLoadoutsModel = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  const CATEGORIES = Object.freeze(['步枪', '冲锋枪', '精确射手步枪', '狙击枪', '机枪', '其他']);

  const PRESET_WEAPONS = Object.freeze([
    { id: 'preset-m7', name: 'M7战斗步枪', shortName: 'M7', category: '步枪', aliases: ['M7', 'M7步枪'] },
    { id: 'preset-as-val', name: 'AS Val突击步枪', shortName: 'AS Val', category: '步枪', aliases: ['AS Val', 'ASVal', 'VAL'] },
    { id: 'preset-sr3m', name: 'SR-3M紧凑突击步枪', shortName: 'SR-3M', category: '步枪', aliases: ['SR-3M', 'SR3M', 'SR 3M'] },
    { id: 'preset-tenglong', name: '腾龙突击步枪', shortName: '腾龙', category: '步枪', aliases: ['腾龙'] },
    { id: 'preset-k416', name: 'K416突击步枪', shortName: 'K416', category: '步枪', aliases: ['K416'] },
    { id: 'preset-k437', name: 'K437突击步枪', shortName: 'K437', category: '步枪', aliases: ['K437'] },
    { id: 'preset-ash12', name: 'ASh-12战斗步枪', shortName: 'ASh-12', category: '步枪', aliases: ['ASh-12', 'ASH12', 'ASh12'] },
    { id: 'preset-kc17', name: 'KC17突击步枪', shortName: 'KC17', category: '步枪', aliases: ['KC17'] },
    { id: 'preset-mp7', name: 'MP7冲锋枪', shortName: 'MP7', category: '冲锋枪', aliases: ['MP7'] },
    { id: 'preset-p90', name: 'P90冲锋枪', shortName: 'P90', category: '冲锋枪', aliases: ['P90'] },
    { id: 'preset-mk4', name: 'MK4冲锋枪', shortName: 'MK4', category: '冲锋枪', aliases: ['MK4'] },
    { id: 'preset-m14', name: 'M14射手步枪', shortName: 'M14', category: '精确射手步枪', aliases: ['M14'] },
    { id: 'preset-svd', name: 'SVD狙击步枪', shortName: 'SVD', category: '精确射手步枪', aliases: ['SVD'] },
    { id: 'preset-awm', name: 'AWM狙击步枪', shortName: 'AWM', category: '狙击枪', aliases: ['AWM'] },
    { id: 'preset-m700', name: 'M700狙击步枪', shortName: 'M700', category: '狙击枪', aliases: ['M700'] },
    { id: 'preset-m250', name: 'M250通用机枪', shortName: 'M250', category: '机枪', aliases: ['M250'] },
    { id: 'preset-pkm', name: 'PKM通用机枪', shortName: 'PKM', category: '机枪', aliases: ['PKM'] }
  ].map((weapon) => Object.freeze({ ...weapon, aliases: Object.freeze(weapon.aliases) })));

  const PRESET_IDS = new Set(PRESET_WEAPONS.map((weapon) => weapon.id));
  let generatedId = 0;

  function text(value) {
    return String(value == null ? '' : value).trim();
  }

  function normalized(value) {
    return text(value).toLocaleLowerCase('zh-CN');
  }

  function makeId(prefix, factory) {
    if (typeof factory === 'function') return String(factory(prefix));
    generatedId += 1;
    return `${prefix}-${Date.now().toString(36)}-${generatedId.toString(36)}`;
  }

  function emptyLoadouts() {
    return { weapons: [], codes: [] };
  }

  function migrate(state) {
    if (!state || typeof state !== 'object') return false;
    let changed = false;
    if (!state.loadouts || typeof state.loadouts !== 'object' || Array.isArray(state.loadouts)) {
      state.loadouts = emptyLoadouts();
      return true;
    }
    const loadouts = state.loadouts;
    if (!Array.isArray(loadouts.weapons)) {
      loadouts.weapons = [];
      changed = true;
    }
    if (!Array.isArray(loadouts.codes)) {
      loadouts.codes = [];
      changed = true;
    }
    for (const weapon of loadouts.weapons) {
      if (!weapon || typeof weapon !== 'object') continue;
      if (!text(weapon.id)) { weapon.id = makeId('weapon'); changed = true; }
      if (!text(weapon.name)) { weapon.name = '未命名武器'; changed = true; }
      if (!CATEGORIES.includes(weapon.category)) { weapon.category = '其他'; changed = true; }
      if (weapon.custom !== true) { weapon.custom = true; changed = true; }
      if (!Array.isArray(weapon.aliases)) { weapon.aliases = []; changed = true; }
    }
    for (const code of loadouts.codes) {
      if (!code || typeof code !== 'object') continue;
      if (!text(code.id)) { code.id = makeId('code'); changed = true; }
      if (!text(code.weaponId)) { code.weaponId = ''; changed = true; }
      if (!text(code.code)) { code.code = ''; changed = true; }
      if (code.note == null) { code.note = ''; changed = true; }
      if (typeof code.favorite !== 'boolean') { code.favorite = Boolean(code.favorite); changed = true; }
      if (!text(code.createdAt)) { code.createdAt = new Date().toISOString(); changed = true; }
      if (!text(code.updatedAt)) { code.updatedAt = code.createdAt; changed = true; }
    }
    return changed;
  }

  function customWeapons(state) {
    const loadouts = state?.loadouts;
    if (!loadouts || !Array.isArray(loadouts.weapons)) return [];
    return loadouts.weapons.filter((weapon) => weapon && text(weapon.id) && !PRESET_IDS.has(weapon.id));
  }

  function allWeapons(state) {
    return [...PRESET_WEAPONS, ...customWeapons(state)];
  }

  function weaponById(state, weaponId) {
    return allWeapons(state).find((weapon) => weapon.id === weaponId) || null;
  }

  function codesFor(state, weaponId) {
    const codes = Array.isArray(state?.loadouts?.codes) ? state.loadouts.codes : [];
    return codes
      .filter((code) => code && code.weaponId === weaponId && text(code.code))
      .slice()
      .sort((a, b) => {
        const byTime = Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0);
        return byTime || String(b.id).localeCompare(String(a.id));
      });
  }

  function codeById(state, codeId) {
    return (state?.loadouts?.codes || []).find((code) => code?.id === codeId) || null;
  }

  function searchTerms(query) {
    return normalized(query).split(/\s+/).filter(Boolean);
  }

  function weaponSearchText(state, weapon) {
    const aliases = Array.isArray(weapon.aliases) ? weapon.aliases : [];
    const notes = codesFor(state, weapon.id).map((code) => code.note || '');
    return normalized([weapon.name, weapon.shortName, ...aliases, ...notes].join(' '));
  }

  function searchWeapons(state, query) {
    const terms = searchTerms(query);
    const weapons = allWeapons(state);
    if (!terms.length) return weapons;
    const matched = weapons.filter((weapon) => {
      const haystack = weaponSearchText(state, weapon);
      return terms.every((term) => haystack.includes(term));
    });
    if (terms.length === 1) {
      const exactIds = new Set(weapons.filter((weapon) => {
        const names = [weapon.name, weapon.shortName, ...(Array.isArray(weapon.aliases) ? weapon.aliases : [])];
        return names.some((name) => normalized(name) === terms[0]);
      }).map((weapon) => weapon.id));
      return [
        ...matched.filter((weapon) => exactIds.has(weapon.id)),
        ...matched.filter((weapon) => !exactIds.has(weapon.id))
      ];
    }
    return matched;
  }

  function codeLabel(code, weapon) {
    return text(code?.note) || text(weapon?.name) || '未命名武器';
  }

  function duplicateFor(state, weaponId, code, excludeId = '') {
    const target = text(code);
    if (!target) return null;
    return (state?.loadouts?.codes || []).find((item) => (
      item
      && item.id !== excludeId
      && item.weaponId === weaponId
      && text(item.code) === target
    )) || null;
  }

  function addCode(state, input = {}, meta = {}) {
    migrate(state);
    const weapon = weaponById(state, input.weaponId);
    if (!weapon) return { ok: false, error: '这个武器已经不在列表里了，请重新选择' };
    const codeText = text(input.code);
    if (!codeText) return { ok: false, error: '请先填写改枪码' };
    const duplicate = duplicateFor(state, weapon.id, codeText);
    if (duplicate) return { ok: false, duplicate, weapon };
    const at = meta.at || new Date().toISOString();
    const record = {
      id: makeId('code', meta.idFactory),
      weaponId: weapon.id,
      code: codeText,
      note: text(input.note),
      favorite: false,
      createdAt: at,
      updatedAt: at
    };
    state.loadouts.codes.push(record);
    return { ok: true, record, weapon };
  }

  function updateCode(state, codeId, patch = {}, meta = {}) {
    migrate(state);
    const record = codeById(state, codeId);
    if (!record) return { ok: false, error: '这条改枪码已经不在列表里了' };
    const codeText = text(patch.code);
    if (!codeText) return { ok: false, error: '请先填写改枪码' };
    const duplicate = duplicateFor(state, record.weaponId, codeText, record.id);
    if (duplicate) return { ok: false, duplicate, weapon: weaponById(state, record.weaponId) };
    record.code = codeText;
    record.note = text(patch.note);
    record.updatedAt = meta.at || new Date().toISOString();
    return { ok: true, record, weapon: weaponById(state, record.weaponId) };
  }

  function addWeapon(state, input = {}, meta = {}) {
    migrate(state);
    const name = text(input.name);
    if (!name) return { ok: false, error: '请填写枪名' };
    const category = CATEGORIES.includes(input.category) ? input.category : '其他';
    const duplicate = allWeapons(state).find((weapon) => normalized(weapon.name) === normalized(name));
    if (duplicate) return { ok: false, error: '这个武器已经在列表里了', duplicate };
    const at = meta.at || new Date().toISOString();
    const weapon = {
      id: makeId('weapon', meta.idFactory),
      name,
      shortName: text(input.shortName),
      category,
      aliases: [],
      custom: true,
      createdAt: at,
      updatedAt: at
    };
    state.loadouts.weapons.push(weapon);
    return { ok: true, weapon };
  }

  function toggleFavorite(state, codeId, meta = {}) {
    migrate(state);
    const record = codeById(state, codeId);
    if (!record) return { ok: false, error: '这条改枪码已经不在列表里了' };
    record.favorite = !record.favorite;
    record.favoritedAt = record.favorite ? (meta.at || new Date().toISOString()) : '';
    record.updatedAt = meta.at || new Date().toISOString();
    return { ok: true, record, favorite: record.favorite, weapon: weaponById(state, record.weaponId) };
  }

  function favoriteCodes(state) {
    return (state?.loadouts?.codes || [])
      .filter((code) => code?.favorite && text(code.code) && weaponById(state, code.weaponId))
      .slice()
      .sort((a, b) => Date.parse(b.favoritedAt || b.updatedAt || 0) - Date.parse(a.favoritedAt || a.updatedAt || 0));
  }

  function removeCode(state, codeId) {
    migrate(state);
    const before = state.loadouts.codes.length;
    state.loadouts.codes = state.loadouts.codes.filter((code) => code?.id !== codeId);
    return { ok: state.loadouts.codes.length !== before };
  }

  function restoreCode(state, record, index = Infinity) {
    migrate(state);
    if (!record?.id || !text(record.code) || !weaponById(state, record.weaponId)) {
      return { ok: false, error: '这条改枪码无法恢复' };
    }
    if (state.loadouts.codes.some((item) => item?.id === record.id)) {
      return { ok: false, error: '这条改枪码已经在列表里' };
    }
    const position = Number.isFinite(Number(index))
      ? Math.max(0, Math.min(state.loadouts.codes.length, Number(index)))
      : state.loadouts.codes.length;
    state.loadouts.codes.splice(position, 0, structuredClone(record));
    return { ok: true, index: position, record: state.loadouts.codes[position] };
  }

  function codeCount(state) {
    return (state?.loadouts?.codes || []).filter((code) => text(code?.code)).length;
  }

  return {
    CATEGORIES,
    PRESET_WEAPONS,
    migrate,
    allWeapons,
    customWeapons,
    weaponById,
    codesFor,
    codeById,
    searchWeapons,
    codeLabel,
    duplicateFor,
    addCode,
    updateCode,
    addWeapon,
    toggleFavorite,
    favoriteCodes,
    removeCode,
    restoreCode,
    codeCount
  };
});
