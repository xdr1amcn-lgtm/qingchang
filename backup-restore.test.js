const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  INCOMPLETE_BACKUP_MESSAGE,
  prepareRestoredData,
  cleanupRestoreArtifacts
} = require('./backup-restore');

test('backup restore rejects data without required settings', () => {
  assert.throws(
    () => prepareRestoredData({
      version: 1,
      accounts: [],
      orders: [],
      quickEntries: [{ id: 'old-entry' }],
      marker: 'first-failed-backup'
    }),
    error => error.incomplete === true && error.message === INCOMPLETE_BACKUP_MESSAGE
  );
});

test('backup restore fills optional defaults for a supported older ledger', () => {
  const prepared = prepareRestoredData({
    version: 1,
    accounts: [{ id: 'account-1' }],
    orders: [{ id: 'order-1' }],
    settings: {
      goal: 2600,
      quick: { defaultBillingMode: 'asset' },
      recording: { microphone: true }
    }
  }, { now: new Date('2026-11-20T09:00:00+08:00') });

  assert.equal(prepared.settings.goal, 2600);
  assert.equal(prepared.settings.quick.defaultBillingMode, 'asset');
  assert.equal(prepared.settings.quick.defaultCoinPerYuan, 0);
  assert.equal(prepared.settings.recording.microphone, true);
  assert.equal(prepared.settings.recording.quality, '1080p30');
  assert.equal(prepared.settings.storage.autoCleanup, false);
  assert.equal(prepared.settings.shortcuts.recordToggle, '');
  assert.equal(prepared.settings.shortcutScopes.recordToggle, 'global');
  assert.equal(prepared.settings.shortcutBindingsMigrated, true);
  assert.deepEqual(prepared.rentalLeases, []);
  assert.deepEqual(prepared.quickEntries, []);
  assert.deepEqual(prepared.loadouts, { weapons: [], codes: [] });
  assert.deepEqual(prepared.clips, []);
  assert.deepEqual(prepared.recordings, []);
  assert.deepEqual(prepared.streamSessions, []);
  assert.deepEqual(prepared.performanceReports, []);
  assert.deepEqual(prepared.soundTests, []);
  assert.deepEqual(prepared.workspaceAccountIds, []);
  assert.deepEqual(prepared.stream, { active: false, startedAt: null, endedAt: null });
  assert.equal(prepared.demo, false);
  assert.deepEqual(prepared.orders[0].segments, []);
  assert.deepEqual(prepared.orders[0].events, []);
  assert.deepEqual(prepared.accounts[0].loginEvents, []);
  assert.deepEqual(prepared.accounts[0].playEvents, []);
});

test('backup restore rejects malformed supported fields instead of replacing them', () => {
  assert.throws(
    () => prepareRestoredData({
      version: 1,
      accounts: [],
      orders: [],
      quickEntries: {},
      settings: { quick: [] }
    }),
    error => error.incomplete === true
  );
});

test('backup restore rejects null accounts and orders before migration', () => {
  const base = {
    version: 1,
    settings: {},
    accounts: [null],
    orders: []
  };
  assert.throws(
    () => prepareRestoredData(base),
    error => error.incomplete === true && error.message === INCOMPLETE_BACKUP_MESSAGE
  );
  assert.throws(
    () => prepareRestoredData({ ...base, accounts: [], orders: [null] }),
    error => error.incomplete === true && error.message === INCOMPLETE_BACKUP_MESSAGE
  );
});

test('backup restore rejects malformed order children', () => {
  assert.throws(
    () => prepareRestoredData({
      version: 1,
      settings: {},
      accounts: [],
      orders: [{ id: 'order-1', segments: [null] }]
    }),
    error => error.incomplete === true
  );
  assert.throws(
    () => prepareRestoredData({
      version: 1,
      settings: {},
      accounts: [],
      orders: [{ id: 'order-1', segments: [{ id: 'segment-1', checkpoints: [null] }] }]
    }),
    error => error.incomplete === true
  );
});

test('backup restore runs ledger migrations before the staged data is saved', () => {
  const prepared = prepareRestoredData({
    version: 1,
    accounts: [],
    orders: [{
      id: 'legacy-order',
      name: '旧订单',
      status: '进行中',
      segments: [{
        id: 'legacy-segment',
        accountName: '旧账号'
      }]
    }],
    quickEntries: [{
      id: 'legacy-entry',
      status: 'confirmed',
      income: 66,
      rentalMode: 'balance-items',
      note: '旧记录',
      segments: []
    }],
    settings: {
      monitor: { shortcut: 'F10' }
    }
  });
  assert.equal(prepared.orders[0].activeSegmentId, 'legacy-segment');
  assert.equal(prepared.quickEntries[0].billingRuleVersion, 2);
  assert.equal(prepared.settings.shortcuts.monitorToggle, 'F10');
  assert.equal(prepared.settings.shortcutBindingsMigrated, true);
});

test('backup restore keeps saved loadout codes, notes and favorites', () => {
  const prepared = prepareRestoredData({
    version: 1,
    accounts: [],
    orders: [],
    settings: {},
    loadouts: {
      weapons: [{ id: 'weapon-custom', name: '我的测试枪', category: '其他', custom: true }],
      codes: [{
        id: 'code-1',
        weaponId: 'weapon-custom',
        code: 'LONG-LOADOUT-CODE',
        note: '35万的M7',
        favorite: true,
        createdAt: '2026-11-20T01:00:00.000Z',
        updatedAt: '2026-11-20T01:00:00.000Z'
      }]
    }
  });

  assert.equal(prepared.loadouts.weapons[0].name, '我的测试枪');
  assert.equal(prepared.loadouts.codes[0].code, 'LONG-LOADOUT-CODE');
  assert.equal(prepared.loadouts.codes[0].note, '35万的M7');
  assert.equal(prepared.loadouts.codes[0].favorite, true);
});

test('restore cleanup aborts writers and removes newly written attachments', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-restore-cleanup-'));
  const first = path.join(directory, '截图.qcimg');
  const second = path.join(directory, '试音.wav');
  fs.writeFileSync(first, 'new screenshot');
  fs.writeFileSync(second, 'new sound');
  let aborted = 0;
  const result = cleanupRestoreArtifacts({
    writers: [{ abort() { aborted += 1; } }],
    files: [first, first, second]
  });
  assert.equal(aborted, 1);
  assert.equal(result.removed, 2);
  assert.equal(fs.existsSync(first), false);
  assert.equal(fs.existsSync(second), false);
  assert.deepEqual(result.errors, []);
});
