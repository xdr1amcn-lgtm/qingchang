const crypto = require('node:crypto');
const fs = require('node:fs');

const MAGIC = Buffer.from('QCSHOT01', 'ascii');
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + IV_BYTES;
const MIN_BYTES = HEADER_BYTES + TAG_BYTES;
const DEFAULT_CHUNK_BYTES = 1024 * 1024;

function keyBuffer(key) {
  const value = Buffer.isBuffer(key) ? key : Buffer.from(String(key || ''), 'base64');
  if (value.length !== 32) throw new Error('截图加密密钥无效');
  return value;
}

function isEncryptedBuffer(value) {
  return Buffer.isBuffer(value) && value.length >= MAGIC.length && value.subarray(0, MAGIC.length).equals(MAGIC);
}

function isEncryptedFile(file, fsImpl = fs) {
  let fd;
  try {
    fd = fsImpl.openSync(file, 'r');
    const header = Buffer.alloc(MAGIC.length);
    const read = fsImpl.readSync(fd, header, 0, header.length, 0);
    return read === header.length && header.equals(MAGIC);
  } catch {
    return false;
  } finally {
    if (fd != null) {
      try {
        fsImpl.closeSync(fd);
      } catch {}
    }
  }
}

function encryptBuffer(value, key) {
  const body = Buffer.isBuffer(value) ? value : Buffer.from(value);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBuffer(key), iv);
  const ciphertext = Buffer.concat([cipher.update(body), cipher.final()]);
  return Buffer.concat([MAGIC, iv, ciphertext, cipher.getAuthTag()]);
}

function decryptBuffer(value, key) {
  const body = Buffer.isBuffer(value) ? value : Buffer.from(value);
  if (!isEncryptedBuffer(body) || body.length < MIN_BYTES) throw new Error('截图加密文件不完整');
  const ivStart = MAGIC.length;
  const tagStart = body.length - TAG_BYTES;
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    keyBuffer(key),
    body.subarray(ivStart, ivStart + IV_BYTES)
  );
  decipher.setAuthTag(body.subarray(tagStart));
  return Buffer.concat([
    decipher.update(body.subarray(HEADER_BYTES, tagStart)),
    decipher.final()
  ]);
}

function* fileChunks(file, chunkBytes = DEFAULT_CHUNK_BYTES, fsImpl = fs) {
  const fd = fsImpl.openSync(file, 'r');
  const buffer = Buffer.allocUnsafe(Math.max(1, Number(chunkBytes) || DEFAULT_CHUNK_BYTES));
  let position = 0;
  try {
    while (true) {
      const read = fsImpl.readSync(fd, buffer, 0, buffer.length, position);
      if (!read) break;
      position += read;
      yield Buffer.from(buffer.subarray(0, read));
    }
  } finally {
    fsImpl.closeSync(fd);
  }
}

function* decryptFileChunks(file, key, chunkBytes = DEFAULT_CHUNK_BYTES, fsImpl = fs) {
  const fd = fsImpl.openSync(file, 'r');
  const size = fsImpl.fstatSync(fd).size;
  try {
    if (size < MIN_BYTES) throw new Error('截图加密文件不完整');
    const header = Buffer.alloc(HEADER_BYTES);
    if (fsImpl.readSync(fd, header, 0, header.length, 0) !== header.length || !header.subarray(0, MAGIC.length).equals(MAGIC)) {
      throw new Error('截图加密文件格式不正确');
    }
    const tag = Buffer.alloc(TAG_BYTES);
    if (fsImpl.readSync(fd, tag, 0, TAG_BYTES, size - TAG_BYTES) !== TAG_BYTES) {
      throw new Error('截图加密文件不完整');
    }
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      keyBuffer(key),
      header.subarray(MAGIC.length, HEADER_BYTES)
    );
    decipher.setAuthTag(tag);
    const buffer = Buffer.allocUnsafe(Math.max(1, Number(chunkBytes) || DEFAULT_CHUNK_BYTES));
    let position = HEADER_BYTES;
    const end = size - TAG_BYTES;
    while (position < end) {
      const length = Math.min(buffer.length, end - position);
      const read = fsImpl.readSync(fd, buffer, 0, length, position);
      if (!read) throw new Error('截图加密文件不完整');
      position += read;
      const clear = decipher.update(buffer.subarray(0, read));
      if (clear.length) yield clear;
    }
    const final = decipher.final();
    if (final.length) yield final;
  } finally {
    fsImpl.closeSync(fd);
  }
}

function createEncryptedFileWriter(file, key, fsImpl = fs) {
  const value = keyBuffer(key);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', value, iv);
  const fd = fsImpl.openSync(file, 'wx');
  let finished = false;
  let bytes = 0;
  try {
    fsImpl.writeFileSync(fd, MAGIC);
    fsImpl.writeFileSync(fd, iv);
    bytes = HEADER_BYTES;
  } catch (error) {
    fsImpl.closeSync(fd);
    try {
      fsImpl.rmSync(file, { force: true });
    } catch {}
    throw error;
  }
  return {
    write(chunk) {
      if (finished) throw new Error('截图写入已经结束');
      const valueChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (!valueChunk.length) return;
      const encrypted = cipher.update(valueChunk);
      if (encrypted.length) fsImpl.writeFileSync(fd, encrypted);
      bytes += encrypted.length;
    },
    finish() {
      if (finished) return { bytes };
      finished = true;
      try {
        const tail = cipher.final();
        if (tail.length) fsImpl.writeFileSync(fd, tail);
        fsImpl.writeFileSync(fd, cipher.getAuthTag());
        bytes += tail.length + TAG_BYTES;
      } finally {
        fsImpl.closeSync(fd);
      }
      return { bytes };
    },
    abort() {
      if (finished) return;
      finished = true;
      try {
        fsImpl.closeSync(fd);
      } catch {}
      try {
        fsImpl.rmSync(file, { force: true });
      } catch {}
    }
  };
}

module.exports = {
  MAGIC,
  HEADER_BYTES,
  TAG_BYTES,
  DEFAULT_CHUNK_BYTES,
  keyBuffer,
  isEncryptedBuffer,
  isEncryptedFile,
  encryptBuffer,
  decryptBuffer,
  fileChunks,
  decryptFileChunks,
  createEncryptedFileWriter
};
