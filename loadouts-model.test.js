const test = require('node:test');
const assert = require('node:assert/strict');
const model = require('./loadouts-model');
const { encryptBackup, decryptBackup } = require('./backup-crypto');

function state() {
  return { version: 1, accounts: [], orders: [], loadouts: { weapons: [], codes: [] } };
}

function ids() {
  let value = 0;
  return () => `test-${++value}`;
}

test('preset weapons match the requested categories and names', () => {
  assert.equal(model.PRESET_WEAPONS.length, 17);
  assert.deepEqual(
    [...new Set(model.PRESET_WEAPONS.map((weapon) => weapon.category))],
    ['步枪', '冲锋枪', '精确射手步枪', '狙击枪', '机枪']
  );
  assert.deepEqual(
    model.PRESET_WEAPONS.filter((weapon) => weapon.category === '步枪').map((weapon) => weapon.name),
    ['M7战斗步枪', 'AS Val突击步枪', 'SR-3M紧凑突击步枪', '腾龙突击步枪', 'K416突击步枪', 'K437突击步枪', 'ASh-12战斗步枪', 'KC17突击步枪']
  );
  assert.equal(model.weaponById(state(), 'preset-m250').name, 'M250通用机枪');
  assert.equal(model.weaponById(state(), 'preset-pkm').name, 'PKM通用机枪');
});

test('migration adds the shared loadout store once and is idempotent', () => {
  const value = { version: 1, accounts: [], orders: [] };
  assert.equal(model.migrate(value), true);
  assert.deepEqual(value.loadouts, { weapons: [], codes: [] });
  assert.equal(model.migrate(value), false);
});

test('one weapon can hold several codes, duplicates stay scoped to that weapon', () => {
  const value = state();
  const idFactory = ids();
  const first = model.addCode(value, { weaponId: 'preset-m7', code: 'M7-CODE-A', note: '35万的M7' }, { idFactory, at: '2026-11-20T01:00:00.000Z' });
  const second = model.addCode(value, { weaponId: 'preset-m7', code: 'M7-CODE-B', note: '' }, { idFactory, at: '2026-11-20T02:00:00.000Z' });
  const duplicate = model.addCode(value, { weaponId: 'preset-m7', code: ' M7-CODE-A ', note: '重复' }, { idFactory });
  const otherWeapon = model.addCode(value, { weaponId: 'preset-p90', code: 'M7-CODE-A', note: '' }, { idFactory });

  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.duplicate.id, first.record.id);
  assert.equal(otherWeapon.ok, true);
  assert.equal(model.codesFor(value, 'preset-m7').length, 2);
  assert.equal(model.codesFor(value, 'preset-m7')[0].code, 'M7-CODE-B');
});

test('search covers names, short names, aliases, notes and custom weapons', () => {
  const value = state();
  const idFactory = ids();
  const custom = model.addWeapon(value, { name: '我的试验步枪', category: '其他' }, { idFactory });
  model.addCode(value, { weaponId: custom.weapon.id, code: 'CUSTOM-CODE', note: '红点测试改法' }, { idFactory });
  model.addCode(value, { weaponId: 'preset-m7', code: 'M7-CODE', note: '3.5倍镜M7' }, { idFactory });

  assert.deepEqual(model.searchWeapons(value, 'M7').map((weapon) => weapon.id), ['preset-m7', 'preset-m700']);
  assert.deepEqual(model.searchWeapons(value, 'asval').map((weapon) => weapon.id), ['preset-as-val']);
  assert.deepEqual(model.searchWeapons(value, '红点').map((weapon) => weapon.id), [custom.weapon.id]);
  assert.deepEqual(model.searchWeapons(value, '3.5倍镜').map((weapon) => weapon.id), ['preset-m7']);
  assert.deepEqual(model.searchWeapons(value, '试验 红点').map((weapon) => weapon.id), [custom.weapon.id]);
});

test('an exact weapon name stays first without hiding note matches on other weapons', () => {
  const value = state();
  const idFactory = ids();
  model.addCode(value, { weaponId: 'preset-p90', code: 'P90-NOTE-MATCH', note: 'M7' }, { idFactory });

  assert.deepEqual(
    model.searchWeapons(value, 'M7').map((weapon) => weapon.id),
    ['preset-m7', 'preset-p90', 'preset-m700']
  );

  const reverse = state();
  const reverseIds = ids();
  model.addCode(reverse, { weaponId: 'preset-m7', code: 'M7-NOTE-MATCH', note: 'P90' }, { idFactory: reverseIds });
  assert.deepEqual(
    model.searchWeapons(reverse, 'P90').map((weapon) => weapon.id),
    ['preset-p90', 'preset-m7']
  );
});

test('favorite, edit and delete keep the remaining weapon records intact', () => {
  const value = state();
  const idFactory = ids();
  const first = model.addCode(value, { weaponId: 'preset-m7', code: 'CODE-A', note: '红点M7' }, { idFactory });
  const second = model.addCode(value, { weaponId: 'preset-m7', code: 'CODE-B', note: '倍镜M7' }, { idFactory });

  assert.equal(model.toggleFavorite(value, first.record.id, { at: '2026-11-20T03:00:00.000Z' }).favorite, true);
  assert.equal(model.favoriteCodes(value)[0].id, first.record.id);
  assert.equal(model.toggleFavorite(value, first.record.id).favorite, false);
  assert.equal(model.favoriteCodes(value).length, 0);
  assert.equal(model.codesFor(value, 'preset-m7').length, 2);

  const updated = model.updateCode(value, second.record.id, { code: 'CODE-B2', note: '3.5倍镜M7' }, { at: '2026-11-20T04:00:00.000Z' });
  assert.equal(updated.ok, true);
  assert.equal(model.codeById(value, second.record.id).code, 'CODE-B2');
  assert.equal(model.removeCode(value, first.record.id).ok, true);
  assert.equal(model.codesFor(value, 'preset-m7').length, 1);
  assert.equal(model.codeById(value, second.record.id).note, '3.5倍镜M7');
});

test('encrypted backup round trip preserves custom weapons, codes and favorites', () => {
  const value = state();
  const idFactory = ids();
  const custom = model.addWeapon(value, { name: '备份试验枪', category: '其他' }, { idFactory });
  const code = model.addCode(value, { weaponId: custom.weapon.id, code: 'BACKUP-LONG-CODE', note: '备份备注' }, { idFactory });
  model.toggleFavorite(value, code.record.id, { at: '2026-11-20T05:00:00.000Z' });

  const restored = decryptBackup(encryptBackup(value, 'backup-pass-123'), 'backup-pass-123');
  assert.equal(model.migrate(restored), false);
  assert.equal(model.weaponById(restored, custom.weapon.id).name, '备份试验枪');
  assert.equal(model.codeById(restored, code.record.id).code, 'BACKUP-LONG-CODE');
  assert.equal(model.favoriteCodes(restored)[0].id, code.record.id);
});
