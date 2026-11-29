'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  DATABASE_NAME,
  MIGRATION_MARKER,
  migrateTrialDataIfNeeded
} = require('./data-dir');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-migration-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const targetDir = path.join(root, '轻场');
  const trialDir = path.join(root, '轻场-快速记账试用');
  fs.mkdirSync(trialDir, { recursive: true });
  return { root, targetDir, trialDir };
}

test('trial data is copied once without deleting or changing the source backup', t => {
  const { targetDir, trialDir } = fixture(t);
  const ledger = Buffer.from('encrypted-ledger');
  fs.writeFileSync(path.join(trialDir, DATABASE_NAME), ledger);
  fs.mkdirSync(path.join(trialDir, 'attachments'), { recursive: true });
  fs.writeFileSync(path.join(trialDir, 'attachments', 'shot.bin'), Buffer.from('shot'));
  fs.writeFileSync(path.join(trialDir, 'close-preference.json'), '{"mode":"ask"}');

  const first = migrateTrialDataIfNeeded({
    targetDir,
    trialDir,
    now: () => '2026-11-29T12:00:00.000Z'
  });
  assert.equal(first.migrated, true);
  assert.deepEqual(fs.readFileSync(path.join(targetDir, DATABASE_NAME)), ledger);
  assert.deepEqual(fs.readFileSync(path.join(targetDir, 'attachments', 'shot.bin')), Buffer.from('shot'));
  assert.equal(fs.existsSync(path.join(trialDir, DATABASE_NAME)), true, '试用目录原件必须保留');
  assert.equal(fs.existsSync(path.join(trialDir, 'attachments', 'shot.bin')), true);
  const marker = JSON.parse(fs.readFileSync(path.join(targetDir, MIGRATION_MARKER), 'utf8'));
  assert.equal(marker.format, 1);
  assert.equal(marker.sourcePreserved, true);
  assert.equal(marker.copiedFiles, 3);

  fs.writeFileSync(path.join(trialDir, DATABASE_NAME), 'changed-source');
  const second = migrateTrialDataIfNeeded({ targetDir, trialDir });
  assert.equal(second.migrated, false);
  assert.equal(second.reason, 'already-marked');
  assert.equal(fs.readFileSync(path.join(targetDir, DATABASE_NAME), 'utf8'), ledger.toString());
});

test('existing formal database is never overwritten', t => {
  const { targetDir, trialDir } = fixture(t);
  fs.mkdirSync(targetDir, { recursive: true });
  const trialLedger = Buffer.from('trial-data');
  const formalLedger = Buffer.from('formal-data');
  fs.writeFileSync(path.join(trialDir, DATABASE_NAME), trialLedger);
  fs.writeFileSync(path.join(targetDir, DATABASE_NAME), formalLedger);
  const result = migrateTrialDataIfNeeded({ targetDir, trialDir });
  assert.equal(result.migrated, false);
  assert.equal(result.reason, 'target-has-database');
  assert.equal(result.targetHasDatabase, true);
  assert.equal(result.trialHasDatabase, true);
  assert.equal(result.requiresExplicitImport, true);
  assert.deepEqual(fs.readFileSync(path.join(targetDir, DATABASE_NAME)), formalLedger);
  assert.deepEqual(fs.readFileSync(path.join(trialDir, DATABASE_NAME)), trialLedger);
  assert.equal(fs.existsSync(path.join(targetDir, MIGRATION_MARKER)), false);
});

test('file collisions are skipped while independent trial files are copied', t => {
  const { targetDir, trialDir } = fixture(t);
  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(path.join(trialDir, DATABASE_NAME), 'trial-ledger');
  fs.writeFileSync(path.join(trialDir, 'close-preference.json'), '{"mode":"tray"}');
  fs.writeFileSync(path.join(targetDir, 'close-preference.json'), '{"mode":"ask"}');
  const result = migrateTrialDataIfNeeded({ targetDir, trialDir });
  assert.equal(result.migrated, true);
  assert.equal(fs.readFileSync(path.join(targetDir, 'close-preference.json'), 'utf8'), '{"mode":"ask"}');
  assert.equal(fs.readFileSync(path.join(targetDir, DATABASE_NAME), 'utf8'), 'trial-ledger');
  assert.ok(result.skipped.some(item => item.reason === 'target-exists'));
});

test('same directory and missing/empty trial directories are safe no-ops', t => {
  const { targetDir, trialDir } = fixture(t);
  assert.equal(migrateTrialDataIfNeeded({ targetDir: trialDir, trialDir }).reason, 'same-directory');
  assert.equal(migrateTrialDataIfNeeded({ targetDir, trialDir: path.join(path.dirname(trialDir), 'missing') }).reason, 'trial-missing');
  assert.equal(migrateTrialDataIfNeeded({ targetDir, trialDir }).reason, 'trial-empty');
});
