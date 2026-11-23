const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  encryptBackup,
  decryptBackup,
  encryptBackupPackage,
  decryptBackupPackage,
  writeEncryptedBackupPackage,
  readEncryptedBackupPackageFile,
  recoverInterruptedBackupReplacements
} = require('./backup-crypto');

test('encrypted backups preserve local credentials and screenshot data', () => {
  const data = { version: 1, accounts: [{ account: 'demo', password: 'local-secret' }], orders: [{ screenshot: 'data:image/png;base64,c2NyZWVuc2hvdA==' }] };
  const encrypted = encryptBackup(data, 'strong-pass-123');
  assert.equal(encrypted.includes('local-secret'), false);
  assert.deepEqual(decryptBackup(encrypted, 'strong-pass-123'), data);
});

test('encrypted backups reject incorrect passwords and weak passwords', () => {
  const encrypted = encryptBackup({ version: 1, accounts: [], orders: [] }, 'strong-pass-123');
  assert.throws(() => decryptBackup(encrypted, 'wrong-password'));
  assert.throws(() => encryptBackup({}, 'short'));
});

test('chunked backups round-trip ledger data and large attachments', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-backup-v3-'));
  const file = path.join(directory, '备份.qcbak');
  const data = { version: 1, accounts: [], orders: [], note: '分批备份' };
  const first = Buffer.alloc(180000, 7);
  const second = Buffer.alloc(90000, 8);
  const result = await writeEncryptedBackupPackage(file, data, [{
    kind: 'screenshot',
    originalPath: 'D:\\旧位置\\截图.qcimg',
    fileName: '截图.qcimg',
    mime: 'image/jpeg',
    bytes: first.length,
    data: first
  }, {
    kind: 'sound',
    originalPath: 'D:\\旧位置\\试音.wav',
    fileName: '试音.wav',
    mime: 'audio/wav',
    bytes: second.length,
    data: second
  }], 'strong-pass-123', { chunkBytes: 64 * 1024 });
  assert.ok(result.bytes > first.length + second.length);
  assert.equal(fs.readFileSync(file).subarray(0, 8).toString('ascii'), 'QCBAK3\r\n');
  const restored = await readEncryptedBackupPackageFile(file, 'strong-pass-123');
  assert.equal(restored.format, 'qingchang-backup-v3');
  assert.deepEqual(restored.data, data);
  assert.deepEqual(Buffer.from(restored.attachments[0].data, 'base64'), first);
  assert.deepEqual(Buffer.from(restored.attachments[1].data, 'base64'), second);
  assert.equal(restored.attachments[0].originalPath, 'D:\\旧位置\\截图.qcimg');
});

test('chunked backup writer preserves the existing backup when a write fails midway', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-backup-failure-'));
  const file = path.join(directory, '已有备份.qcbak');
  const database = path.join(directory, 'qingchang-local.enc');
  const originalBackup = Buffer.from('existing-backup-content');
  const originalDatabase = Buffer.from('current-ledger-content');
  fs.writeFileSync(file, originalBackup);
  fs.writeFileSync(database, originalDatabase);
  async function* brokenChunks() {
    yield Buffer.alloc(64 * 1024, 1);
    yield Buffer.alloc(64 * 1024, 2);
    throw new Error('模拟写入中断');
  }
  await assert.rejects(
    writeEncryptedBackupPackage(file, { version: 1, accounts: [], orders: [] }, [{
      kind: 'screenshot',
      originalPath: 'D:\\截图.qcimg',
      fileName: '截图.qcimg',
      mime: 'image/jpeg',
      bytes: 160 * 1024,
      openChunks: brokenChunks
    }], 'strong-pass-123', { chunkBytes: 64 * 1024 }),
    /模拟写入中断/
  );
  assert.deepEqual(fs.readFileSync(file), originalBackup);
  assert.deepEqual(fs.readFileSync(database), originalDatabase);
  assert.equal(fs.readdirSync(directory).some(name => name.includes('.tmp-')), false);
});

test('backup recovery restores the old package after the old target was renamed', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-backup-recover-'));
  const recoveryDir = path.join(directory, 'backup-recovery');
  const target = path.join(directory, '已有备份.qcbak');
  const oldPassword = 'old-pass-123';
  const oldData = { version: 1, accounts: [], orders: [], marker: 'old' };
  const oldPackage = encryptBackupPackage(oldData, [], oldPassword);
  fs.writeFileSync(target, oldPackage, 'utf8');
  const previous = `${target}.previous-crash`;
  const temporary = path.join(directory, '.已有备份.qcbak.tmp-crash');
  fs.renameSync(target, previous);
  fs.writeFileSync(temporary, 'incomplete-new-package');
  fs.mkdirSync(recoveryDir, { recursive: true });
  const journal = path.join(recoveryDir, 'backup-replace-20261120-deadbeef.json');
  fs.writeFileSync(journal, JSON.stringify({
    version: 1,
    kind: 'backup-replacement',
    target,
    previous,
    temporary
  }));
  const result = recoverInterruptedBackupReplacements(recoveryDir);
  assert.equal(result.restored, 1);
  assert.equal(result.errors.length, 0);
  assert.equal(fs.existsSync(target), true);
  assert.equal(fs.existsSync(previous), false);
  assert.equal(fs.existsSync(temporary), false);
  assert.equal(fs.existsSync(journal), false);
  const restored = await readEncryptedBackupPackageFile(target, oldPassword);
  assert.deepEqual(restored.data, oldData);
});

test('backup recovery leaves the completed new package and removes stale old files', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-backup-completed-'));
  const recoveryDir = path.join(directory, 'backup-recovery');
  const target = path.join(directory, '新备份.qcbak');
  const data = { version: 1, accounts: [], orders: [], marker: 'new' };
  fs.writeFileSync(target, encryptBackupPackage(data, [], 'new-pass-123'), 'utf8');
  const previous = `${target}.previous-crash`;
  const temporary = path.join(directory, '.新备份.qcbak.tmp-crash');
  fs.writeFileSync(previous, 'old');
  fs.writeFileSync(temporary, 'temp');
  fs.mkdirSync(recoveryDir, { recursive: true });
  const journal = path.join(recoveryDir, 'backup-replace-20261120-feedface.json');
  fs.writeFileSync(journal, JSON.stringify({
    version: 1,
    kind: 'backup-replacement',
    target,
    previous,
    temporary
  }));
  const result = recoverInterruptedBackupReplacements(recoveryDir);
  assert.equal(result.completed, 1);
  assert.equal(result.errors.length, 0);
  assert.equal(fs.existsSync(previous), false);
  assert.equal(fs.existsSync(temporary), false);
  assert.equal(fs.existsSync(journal), false);
  const restored = await readEncryptedBackupPackageFile(target, 'new-pass-123');
  assert.deepEqual(restored.data, data);
});

test('successful backup replacement removes its recovery record', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-backup-success-'));
  const recoveryDir = path.join(directory, 'backup-recovery');
  const target = path.join(directory, '成功备份.qcbak');
  const data = { version: 1, accounts: [], orders: [], marker: 'success' };
  await writeEncryptedBackupPackage(target, data, [], 'strong-pass-123', { recoveryDir });
  assert.equal(fs.existsSync(recoveryDir), true);
  assert.deepEqual(fs.readdirSync(recoveryDir), []);
  const restored = await readEncryptedBackupPackageFile(target, 'strong-pass-123');
  assert.deepEqual(restored.data, data);
});

test('old JSON backup packages remain readable through the same file reader', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-backup-legacy-'));
  const file = path.join(directory, '旧版.qcbak');
  const data = { version: 1, accounts: [], orders: [] };
  const raw = encryptBackupPackage(data, [{
    kind: 'screenshot',
    originalPath: 'D:\\截图.jpg',
    fileName: '截图.jpg',
    mime: 'image/jpeg',
    data: Buffer.from('legacy-image').toString('base64')
  }], 'strong-pass-123');
  fs.writeFileSync(file, raw, 'utf8');
  const restored = await readEncryptedBackupPackageFile(file, 'strong-pass-123');
  assert.equal(restored.format, 'qingchang-backup-v2');
  assert.deepEqual(restored.data, data);
  assert.equal(restored.attachments.length, 1);
  assert.deepEqual(decryptBackupPackage(raw, 'strong-pass-123'), restored);
});
