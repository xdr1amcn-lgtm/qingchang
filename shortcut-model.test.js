const test=require('node:test');
const assert=require('node:assert/strict');
const S=require('./shortcut-model');

test('keyboard keys, combinations and mouse buttons normalize to one canonical binding',()=>{
 assert.equal(S.normalizeKey('Ctrl+Alt+F6'),'Control+Alt+F6');
 assert.equal(S.normalizeKey('Shift + a'),'Shift+A');
 assert.equal(S.normalizeKey('XBUTTON1'),'Mouse4');
 assert.equal(S.normalizeKey('右键'),'');
 assert.equal(S.formatKey('Control+Alt+F6'),'Ctrl + Alt + F6');
 assert.equal(S.formatKey('Mouse4'),'鼠标侧键 1');
 assert.equal(S.formatKey(''),'未设置');
});

test('new users receive no default key and every action stays unbound',()=>{
 const defaults=S.defaultBindings();
 assert.deepEqual(defaults.shortcuts,Object.fromEntries(S.ACTION_KEYS.map(action=>[action,''])));
 assert.ok(S.ACTION_KEYS.includes('recordToggle'));
 assert.ok(S.ACTION_KEYS.includes('monitorToggle'));
});

test('conflicts identify the other action and only enabled keys count',()=>{
 const shortcuts={session:'F8',marker:'F9',recordToggle:'Mouse4',quickStart:'',quickEnd:''};
 assert.equal(S.conflictFor('quickEnd','F8',shortcuts).action,'session');
 assert.equal(S.conflictFor('quickEnd','',shortcuts),null);
 assert.deepEqual(S.conflicts({...shortcuts,quickEnd:'F8'}).sort(),['quickEnd','session'].sort());
});

test('mouse buttons and single typing keys recommend foreground-only triggering',()=>{
 assert.equal(S.suggestedGameOnly('MouseLeft'),true);
 assert.equal(S.suggestedGameOnly('Mouse4'),true);
 assert.equal(S.suggestedGameOnly('F8'),false);
 assert.equal(S.suggestedGameOnly('Control+Alt+F6'),false);
 assert.equal(S.isDangerous('A'),true);
 assert.equal(S.isDangerous('F8'),false);
});

test('legacy monitor shortcut migrates once and later unbinding is preserved',()=>{
 const settings={shortcuts:{recordToggle:'F9'},monitor:{shortcut:'Ctrl+Shift+F10'}};
 const first=S.migrateLegacySettings(settings);
 assert.equal(first.changed,true);
 assert.equal(settings.shortcuts.monitorToggle,'Control+Shift+F10');
 assert.equal(settings.shortcuts.recordToggle,'F9');
 assert.equal(settings.shortcutBindingsMigrated,true);
 settings.shortcuts.monitorToggle='';
 const second=S.migrateLegacySettings(settings);
 assert.equal(second.changed,false);
 assert.equal(settings.shortcuts.monitorToggle,'');
});

test('legacy monitor shortcut is preserved while filling new binding defaults',()=>{
 const settings={monitor:{shortcut:'F10'}};
 const migrated=S.migrateLegacySettings(settings);
 assert.equal(migrated.changed,true);
 assert.equal(settings.shortcuts.monitorToggle,'F10');
 assert.equal(settings.shortcutBindingsMigrated,true);
});
