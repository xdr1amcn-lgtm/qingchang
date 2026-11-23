const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const A = require('./attachment-crypto');

test('external screenshots round-trip through the encrypted file format', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-attachment-'));
  const key = crypto.randomBytes(32);
  const source = Buffer.from('jpeg-preview-content');
  const encrypted = A.encryptBuffer(source, key);
  assert.equal(A.isEncryptedBuffer(encrypted), true);
  assert.equal(encrypted.includes(source), false);
  assert.deepEqual(A.decryptBuffer(encrypted, key), source);

  const file = path.join(directory, '截图.qcimg');
  const writer = A.createEncryptedFileWriter(file, key);
  writer.write(source.subarray(0, 7));
  writer.write(source.subarray(7));
  writer.finish();
  assert.equal(A.isEncryptedFile(file), true);
  assert.deepEqual(Buffer.concat([...A.decryptFileChunks(file, key, 4)]), source);
});

test('encrypted screenshot files reject a wrong key and incomplete content', () => {
  const key = crypto.randomBytes(32);
  const encrypted = A.encryptBuffer(Buffer.from('image'), key);
  assert.throws(() => A.decryptBuffer(encrypted, crypto.randomBytes(32)));
  assert.throws(() => A.decryptBuffer(encrypted.subarray(0, encrypted.length - 1), key));
});
