const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { signatureOf, fileSignature, sameSignature, assertFileUnchanged } = require('./data-store');

test('signatureOf hashes the same bytes that are read for signature checks', () => {
  const bytes = Buffer.from('qingchang-ledger-v1', 'utf8');
  const signature = signatureOf(bytes);
  assert.equal(signature.size, bytes.length);
  assert.equal(signature.hash, crypto.createHash('sha256').update(bytes).digest('hex'));
});

test('stale-snapshot guard allows the first write and detects another writer', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-store-'));
  const file = path.join(dir, 'ledger.enc');
  try {
    assert.equal(assertFileUnchanged(file, null), null);
    fs.writeFileSync(file, 'v1', 'utf8');
    const first = fileSignature(file);
    assert.ok(first && first.hash);
    assert.equal(sameSignature(first, fileSignature(file)), true);
    assert.throws(() => assertFileUnchanged(file, null), /其他程序/);
    assert.equal(sameSignature(assertFileUnchanged(file, first), first), true);
    fs.writeFileSync(file, 'v2', 'utf8');
    assert.throws(() => assertFileUnchanged(file, first), /其他版本/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
