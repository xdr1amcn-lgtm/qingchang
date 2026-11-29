'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DATABASE_NAME } = require('./data-dir');
const {
  TRIAL_LEDGER_IMPORT_MARKER,
  trialLedgerImportStatus,
  importTrialLedger
} = require('./trial-ledger-import');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-trial-import-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const targetDir = path.join(root, '轻场');
  const trialDir = path.join(root, '轻场-快速记账试用');
  fs.mkdirSync(targetDir, { recursive: true });
  fs.mkdirSync(trialDir, { recursive: true });
  return { root, targetDir, trialDir };
}

test('explicit import backs up the formal ledger and preserves the trial original', async t => {
  const { targetDir, trialDir } = fixture(t);
  const formal = Buffer.from('formal-ledger');
  const trial = Buffer.from(JSON.stringify({ source: '0.15-trial', accounts: ['试用账号'] }));
  fs.writeFileSync(path.join(targetDir, DATABASE_NAME), formal);
  fs.writeFileSync(path.join(trialDir, DATABASE_NAME), trial);

  const status = trialLedgerImportStatus({ targetDir, trialDir });
  assert.equal(status.available, true);
  assert.equal(status.targetLedgerExists, true);
  assert.equal(status.trialLedgerExists, true);

  const result = await importTrialLedger({
    targetDir,
    trialDir,
    readSource: async file => fs.readFileSync(file),
    prepare: value => JSON.parse(value.toString('utf8')),
    writeTarget: value => fs.writeFileSync(path.join(targetDir, DATABASE_NAME), JSON.stringify(value)),
    now: () => '2026-11-29T12:34:56.789Z'
  });

  assert.equal(result.ok, true);
  assert.equal(result.sourcePreserved, true);
  assert.deepEqual(fs.readFileSync(result.backupPath), formal);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(targetDir, DATABASE_NAME), 'utf8')), {
    source: '0.15-trial',
    accounts: ['试用账号']
  });
  assert.deepEqual(fs.readFileSync(path.join(trialDir, DATABASE_NAME)), trial);
  const marker = JSON.parse(fs.readFileSync(path.join(targetDir, TRIAL_LEDGER_IMPORT_MARKER), 'utf8'));
  assert.equal(marker.sourcePreserved, true);
  assert.equal(marker.backup, result.backupPath);
  assert.equal(marker.source, path.join(trialDir, DATABASE_NAME));
});

test('invalid trial ledger leaves the formal ledger untouched', async t => {
  const { targetDir, trialDir } = fixture(t);
  const formal = Buffer.from('formal-ledger');
  fs.writeFileSync(path.join(targetDir, DATABASE_NAME), formal);
  fs.writeFileSync(path.join(trialDir, DATABASE_NAME), 'broken');

  const result = await importTrialLedger({
    targetDir,
    trialDir,
    readSource: file => fs.readFileSync(file),
    prepare: () => {
      throw new Error('内容不完整');
    },
    writeTarget: () => {
      throw new Error('不应写入');
    }
  });

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'source-invalid');
  assert.equal(result.targetPreserved, true);
  assert.deepEqual(fs.readFileSync(path.join(targetDir, DATABASE_NAME)), formal);
  assert.equal(fs.readdirSync(targetDir).some(name => name.includes('.bak-')), false);
});

test('a failed write rolls the formal ledger back from the automatic backup', async t => {
  const { targetDir, trialDir } = fixture(t);
  const formal = Buffer.from('formal-ledger');
  fs.writeFileSync(path.join(targetDir, DATABASE_NAME), formal);
  fs.writeFileSync(path.join(trialDir, DATABASE_NAME), 'trial-ledger');

  const result = await importTrialLedger({
    targetDir,
    trialDir,
    readSource: file => fs.readFileSync(file, 'utf8'),
    prepare: value => value,
    writeTarget: () => {
      fs.writeFileSync(path.join(targetDir, DATABASE_NAME), 'partial-write');
      throw new Error('磁盘写入失败');
    },
    now: () => new Date('2026-11-29T13:00:00.000Z')
  });

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'write-failed');
  assert.equal(result.rolledBack, true);
  assert.deepEqual(fs.readFileSync(path.join(targetDir, DATABASE_NAME)), formal);
  assert.deepEqual(fs.readFileSync(result.backupPath), formal);
  assert.equal(fs.readFileSync(path.join(trialDir, DATABASE_NAME), 'utf8'), 'trial-ledger');
});

test('the trial directory cannot import into itself and missing trials are reported', t => {
  const { targetDir, trialDir } = fixture(t);
  fs.writeFileSync(path.join(trialDir, DATABASE_NAME), 'trial-ledger');
  assert.equal(trialLedgerImportStatus({ targetDir: trialDir, trialDir }).sameDirectory, true);
  assert.equal(trialLedgerImportStatus({
    targetDir,
    trialDir: path.join(path.dirname(trialDir), 'missing')
  }).available, false);
});
