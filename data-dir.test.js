const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { resolveDataDir, TRIAL_DIR_NAME, DATABASE_NAME, MIGRATION_MARKER, migrateTrialDataIfNeeded } = require('./data-dir');

const appData = 'C:/Users/demo/AppData/Roaming';

test('packaged 0.15 trial uses an isolated data directory', () => {
  assert.equal(resolveDataDir({ isPackaged: true, version: '0.15.0', appData }), path.join(appData, TRIAL_DIR_NAME));
  assert.equal(resolveDataDir({ isPackaged: true, version: '0.15.2', appData }), path.join(appData, TRIAL_DIR_NAME));
  assert.notEqual(resolveDataDir({ isPackaged: true, version: '0.15.2', appData }), path.join(appData, '轻场'));
});

test('0.14 and development keep the legacy directory, env override wins', () => {
  assert.equal(resolveDataDir({ isPackaged: true, version: '0.14.0', appData }), path.join(appData, '轻场'));
  assert.equal(resolveDataDir({ isPackaged: false, version: '0.15.2', appData }), path.join(appData, '轻场'));
  assert.equal(resolveDataDir({ isPackaged: true, version: '0.15.2', appData, envDir: 'D:/isolated' }), path.resolve('D:/isolated'));
});

function pairedFolders(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-key-pair-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const trialDir = path.join(root, 'trial');
  const targetDir = path.join(root, 'target');
  fs.mkdirSync(trialDir);
  fs.mkdirSync(targetDir);
  fs.writeFileSync(path.join(trialDir, DATABASE_NAME), 'trial ledger');
  fs.writeFileSync(path.join(trialDir, 'Local State'), 'trial key');
  fs.writeFileSync(path.join(targetDir, 'Local State'), 'formal key');
  return { trialDir, targetDir, now: () => '2026-12-01T10:00:00.000Z' };
}

test('trial ledger migrates with its key while timestamp collision preserves both earlier key files', t => {
  const fixture = pairedFolders(t);
  const { trialDir, targetDir } = fixture;
  const firstBackup = 'Local State.pre-migration-bak-2026-12-01T10-00-00-000Z';
  fs.writeFileSync(path.join(targetDir, firstBackup), 'older key backup');
  assert.equal(migrateTrialDataIfNeeded(fixture).migrated, true);
  const marker = JSON.parse(fs.readFileSync(path.join(targetDir, MIGRATION_MARKER)));
  assert.equal(marker.localStateReplaced, true);
  assert.equal(marker.localStateBackup, firstBackup + '-1');
  assert.equal(fs.readFileSync(path.join(targetDir, marker.localStateBackup), 'utf8'), 'formal key');
  assert.equal(fs.readFileSync(path.join(targetDir, firstBackup), 'utf8'), 'older key backup');
  assert.equal(fs.readFileSync(path.join(targetDir, 'Local State'), 'utf8'), 'trial key');
  assert.equal(fs.readFileSync(path.join(targetDir, DATABASE_NAME), 'utf8'), 'trial ledger');
  assert.equal(fs.readFileSync(path.join(trialDir, 'Local State'), 'utf8'), 'trial key');
});

test('an existing formal ledger and its Local State are kept together', t => {
  const fixture = pairedFolders(t);
  fs.writeFileSync(path.join(fixture.targetDir, DATABASE_NAME), 'formal ledger');
  assert.equal(migrateTrialDataIfNeeded(fixture).reason, 'target-has-database');
  assert.equal(fs.readFileSync(path.join(fixture.targetDir, 'Local State'), 'utf8'), 'formal key');
  assert.equal(fs.readFileSync(path.join(fixture.targetDir, DATABASE_NAME), 'utf8'), 'formal ledger');
  assert.deepEqual(fs.readdirSync(fixture.targetDir).sort(), ['Local State', DATABASE_NAME]);
});

test('a failed ledger publish restores the original Local State and leaves the trial pair intact', t => {
  const fixture = pairedFolders(t);
  assert.throws(() => migrateTrialDataIfNeeded({
    ...fixture,
    fsImpl: {
      ...fs,
      renameSync(source, destination) {
        if (destination === path.join(fixture.targetDir, DATABASE_NAME)) throw new Error('mock disk error');
        fs.renameSync(source, destination);
      }
    }
  }), /mock disk error/);
  assert.deepEqual(fs.readdirSync(fixture.targetDir), ['Local State']);
  assert.equal(fs.readFileSync(path.join(fixture.targetDir, 'Local State'), 'utf8'), 'formal key');
  assert.equal(fs.readFileSync(path.join(fixture.trialDir, DATABASE_NAME), 'utf8'), 'trial ledger');
});
