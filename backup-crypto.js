const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const CHUNKED_MAGIC = Buffer.from('QCBAK3\r\n', 'ascii');
const CHUNKED_HEADER_BYTES = CHUNKED_MAGIC.length + 16 + 12 + 16 + 4;
const DEFAULT_CHUNK_BYTES = 1024 * 1024;

function decryptPayload(password, salt, iv, tag, ciphertext) {
  const key = crypto.scryptSync(String(password), salt, 32);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

function sealPayload(payload, password, format) {
  if (typeof password !== 'string' || password.length < 8) throw new Error('备份密码至少需要 8 位');
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(password, salt, 32);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  return JSON.stringify({ format, salt: salt.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: ciphertext.toString('base64') });
}

function encryptBackup(data, password) {
  return sealPayload(data, password, 'qingchang-backup-v1');
}

function encryptBackupPackage(data, attachments, password) {
  if (!Array.isArray(attachments)) throw new Error('备份附件列表无效');
  return sealPayload({ format: 'qingchang-backup-package-v1', data, attachments }, password, 'qingchang-backup-v2');
}

function decryptBackupPackage(raw, password) {
  const parsed = JSON.parse(raw);
  if (parsed.format !== 'qingchang-backup-v2') {
    const data = decryptBackup(raw, password);
    return { format: 'qingchang-backup-v1', data, attachments: [] };
  }
  const clear = decryptPayload(password, Buffer.from(parsed.salt, 'base64'), Buffer.from(parsed.iv, 'base64'), Buffer.from(parsed.tag, 'base64'), Buffer.from(parsed.data, 'base64'));
  const payload = JSON.parse(clear.toString('utf8'));
  if (!payload || payload.format !== 'qingchang-backup-package-v1' || !payload.data) throw new Error('备份内容不完整或版本不支持');
  const data = payload.data;
  if (!data || data.version !== 1 || !Array.isArray(data.accounts) || !Array.isArray(data.orders)) throw new Error('备份内容不完整或版本不支持');
  if (!Array.isArray(payload.attachments)) throw new Error('备份附件内容不完整');
  return { format: 'qingchang-backup-v2', data, attachments: payload.attachments };
}

function decryptBackup(raw, password) {
  const parsed = JSON.parse(raw);
  if (parsed.format !== 'qingchang-backup-v1') throw new Error('这不是轻场的加密备份文件');
  const clear = decryptPayload(password, Buffer.from(parsed.salt, 'base64'), Buffer.from(parsed.iv, 'base64'), Buffer.from(parsed.tag, 'base64'), Buffer.from(parsed.data, 'base64'));
  const data = JSON.parse(clear.toString('utf8'));
  if (!data || data.version !== 1 || !Array.isArray(data.accounts) || !Array.isArray(data.orders)) throw new Error('备份内容不完整或版本不支持');
  return data;
}

function assertPassword(password) {
  if (typeof password !== 'string' || password.length < 8) throw new Error('备份密码至少需要 8 位');
}

function uint32(value) {
  const buffer = Buffer.allocUnsafe(4);
  buffer.writeUInt32BE(value >>> 0, 0);
  return buffer;
}

function chunkAad(streamId, index, plainBytes) {
  return Buffer.concat([
    CHUNKED_MAGIC,
    Buffer.from([(streamId >>> 8) & 0xff, streamId & 0xff]),
    uint32(index),
    uint32(plainBytes)
  ]);
}

function encryptChunk(value, key, streamId, index) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(chunkAad(streamId, index, value.length));
  const ciphertext = Buffer.concat([cipher.update(value), cipher.final()]);
  return Buffer.concat([
    Buffer.from([(streamId >>> 8) & 0xff, streamId & 0xff]),
    uint32(index),
    iv,
    cipher.getAuthTag(),
    ciphertext
  ]);
}

function decryptChunk(record, key, expectedStream, expectedIndex, expectedBytes) {
  const minimum = 2 + 4 + 12 + 16;
  if (!Buffer.isBuffer(record) || record.length !== minimum + expectedBytes) {
    throw new Error('备份分块内容不完整');
  }
  const streamId = record.readUInt16BE(0);
  const index = record.readUInt32BE(2);
  if (streamId !== expectedStream || index !== expectedIndex) throw new Error('备份分块顺序不正确');
  const iv = record.subarray(6, 18);
  const tag = record.subarray(18, 34);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(chunkAad(streamId, index, expectedBytes));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(record.subarray(34)), decipher.final()]);
}

function* bufferChunks(buffer, chunkBytes) {
  for (let offset = 0; offset < buffer.length; offset += chunkBytes) {
    yield buffer.subarray(offset, Math.min(buffer.length, offset + chunkBytes));
  }
}

async function* attachmentChunks(attachment, chunkBytes) {
  if (typeof attachment?.openChunks === 'function') {
    for await (const chunk of attachment.openChunks()) {
      if (chunk?.length) yield Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    }
    return;
  }
  let data = attachment?.data;
  if (typeof data === 'string') data = Buffer.from(data, 'base64');
  if (Buffer.isBuffer(data)) {
    yield* bufferChunks(data, chunkBytes);
    return;
  }
  if (typeof attachment?.path === 'string' && attachment.path) {
    const fd = fs.openSync(attachment.path, 'r');
    const buffer = Buffer.allocUnsafe(chunkBytes);
    let position = 0;
    try {
      while (true) {
        const read = fs.readSync(fd, buffer, 0, buffer.length, position);
        if (!read) break;
        position += read;
        yield Buffer.from(buffer.subarray(0, read));
      }
    } finally {
      fs.closeSync(fd);
    }
    return;
  }
  throw new Error('备份附件无法读取');
}

function attachmentClearBytes(attachment) {
  if (Number.isFinite(Number(attachment?.bytes)) && Number(attachment.bytes) >= 0) return Number(attachment.bytes);
  if (Buffer.isBuffer(attachment?.data)) return attachment.data.length;
  if (typeof attachment?.data === 'string') return Buffer.byteLength(attachment.data, 'base64');
  if (typeof attachment?.path === 'string') return fs.statSync(attachment.path).size;
  return 0;
}

function publicAttachmentMeta(attachment, index, chunkBytes) {
  const bytes = attachmentClearBytes(attachment);
  return {
    index,
    kind: attachment?.kind === 'sound' ? 'sound' : 'screenshot',
    originalPath: String(attachment?.originalPath || attachment?.path || ''),
    fileName: String(attachment?.fileName || path.basename(String(attachment?.path || '')) || '文件'),
    mime: String(attachment?.mime || (attachment?.kind === 'sound' ? 'audio/wav' : 'image/jpeg')),
    width: Number(attachment?.width) || 0,
    height: Number(attachment?.height) || 0,
    bytes,
    chunkBytes,
    chunks: Math.ceil(bytes / chunkBytes)
  };
}

function writeAll(fd, value) {
  let offset = 0;
  while (offset < value.length) {
    offset += fs.writeSync(fd, value, offset, value.length - offset, null);
  }
}

function readExactly(fd, length, position) {
  const buffer = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const read = fs.readSync(fd, buffer, offset, length - offset, position + offset);
    if (!read) throw new Error('备份文件不完整');
    offset += read;
  }
  return buffer;
}

function writeBackupRecoveryRecord(recoveryDir, record) {
  if (!recoveryDir) return '';
  fs.mkdirSync(recoveryDir, { recursive: true });
  const journal = path.join(
    recoveryDir,
    `backup-replace-${Date.now()}-${crypto.randomUUID()}.json`
  );
  const temporary = `${journal}.tmp-${process.pid}-${crypto.randomUUID().slice(0, 8)}`;
  try {
    fs.writeFileSync(temporary, JSON.stringify({
      version: 1,
      kind: 'backup-replacement',
      at: new Date().toISOString(),
      ...record
    }, null, 2), 'utf8');
    fs.renameSync(temporary, journal);
    return journal;
  } catch (error) {
    try {
      fs.rmSync(temporary, { force: true });
    } catch {}
    throw error;
  }
}

function removeBackupRecoveryRecord(journal) {
  if (!journal) return true;
  try {
    fs.rmSync(journal, { force: true });
    return true;
  } catch {
    return false;
  }
}

function recoverInterruptedBackupReplacements(recoveryDir) {
  const result = { at: new Date().toISOString(), journals: 0, restored: 0, completed: 0, errors: [] };
  if (!recoveryDir) return result;
  let names = [];
  try {
    names = fs.readdirSync(recoveryDir).filter(name => /^backup-replace-[0-9a-f-]+\.json$/i.test(name));
  } catch (error) {
    if (error?.code !== 'ENOENT') result.errors.push(`无法读取备份恢复目录：${error.message}`);
    return result;
  }
  result.journals = names.length;
  for (const name of names) {
    const journalPath = path.join(recoveryDir, name);
    let record;
    try {
      record = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
      if (record?.version !== 1 || record?.kind !== 'backup-replacement'
        || !record.target || !record.previous || !record.temporary) {
        throw new Error('恢复记录版本不支持或内容不完整');
      }
    } catch (error) {
      result.errors.push(`${name}：${error.message}`);
      continue;
    }
    const target = path.resolve(record.target);
    const previous = path.resolve(record.previous);
    const temporary = path.resolve(record.temporary);
    try {
      const targetExists = fs.existsSync(target);
      const previousExists = fs.existsSync(previous);
      const temporaryExists = fs.existsSync(temporary);
      if (targetExists) {
        result.completed += 1;
      } else if (previousExists) {
        fs.renameSync(previous, target);
        result.restored += 1;
      } else if (temporaryExists) {
        fs.renameSync(temporary, target);
        result.restored += 1;
      } else {
        result.errors.push(`${name}：原备份和新备份都找不到，记录已保留`);
        continue;
      }
      if (fs.existsSync(previous)) fs.rmSync(previous, { force: true });
      if (fs.existsSync(temporary)) fs.rmSync(temporary, { force: true });
      if (!removeBackupRecoveryRecord(journalPath)) {
        result.errors.push(`${name}：备份已恢复，但恢复记录暂时无法删除`);
      }
    } catch (error) {
      result.errors.push(`${name}：${error.message}`);
    }
  }
  return result;
}

function replaceFile(temporary, target, options = {}) {
  const previous = `${target}.previous-${process.pid}-${crypto.randomUUID().slice(0, 8)}`;
  const hadTarget = fs.existsSync(target);
  const recoveryDir = options.recoveryDir ? path.resolve(options.recoveryDir) : '';
  const recoveryRecord = writeBackupRecoveryRecord(recoveryDir, {
    target,
    previous,
    temporary
  });
  try {
    if (hadTarget) fs.renameSync(target, previous);
    if (typeof options.beforeTargetRename === 'function') {
      options.beforeTargetRename({ target, previous, temporary, recoveryRecord });
    }
    fs.renameSync(temporary, target);
  } catch (error) {
    let restored = !hadTarget;
    if (hadTarget && fs.existsSync(previous)) {
      try {
        fs.renameSync(previous, target);
        restored = true;
      } catch {}
    }
    if (restored) removeBackupRecoveryRecord(recoveryRecord);
    throw error;
  }
  let cleaned = true;
  if (hadTarget) {
    try {
      fs.rmSync(previous, { force: true });
    } catch {
      cleaned = false;
    }
  }
  if (cleaned) removeBackupRecoveryRecord(recoveryRecord);
}

async function writeEncryptedBackupPackage(targetPath, data, attachments, password, options = {}) {
  assertPassword(password);
  if (!Array.isArray(attachments)) throw new Error('备份附件列表无效');
  const chunkBytes = Math.max(64 * 1024, Number(options.chunkBytes) || DEFAULT_CHUNK_BYTES);
  const target = path.resolve(targetPath);
  const temporary = path.join(path.dirname(target), `.${path.basename(target)}.tmp-${process.pid}-${crypto.randomUUID().slice(0, 8)}`);
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(password, salt, 32);
  const dataBytes = Buffer.from(JSON.stringify(data), 'utf8');
  const manifest = {
    format: 'qingchang-backup-package-v2',
    createdAt: new Date().toISOString(),
    chunkBytes,
    data: {
      bytes: dataBytes.length,
      chunks: Math.ceil(dataBytes.length / chunkBytes)
    },
    attachments: attachments.map((attachment, index) => publicAttachmentMeta(attachment, index + 1, chunkBytes))
  };
  const manifestIv = crypto.randomBytes(12);
  const manifestCipher = crypto.createCipheriv('aes-256-gcm', key, manifestIv);
  manifestCipher.setAAD(CHUNKED_MAGIC);
  const manifestBody = Buffer.concat([
    manifestCipher.update(Buffer.from(JSON.stringify(manifest), 'utf8')),
    manifestCipher.final()
  ]);
  const manifestTag = manifestCipher.getAuthTag();
  let fd = null;
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fd = fs.openSync(temporary, 'wx');
    writeAll(fd, CHUNKED_MAGIC);
    writeAll(fd, salt);
    writeAll(fd, manifestIv);
    writeAll(fd, manifestTag);
    writeAll(fd, uint32(manifestBody.length));
    writeAll(fd, manifestBody);

    const writeStream = async (streamId, bytes, chunks) => {
      let index = 0;
      let written = 0;
      for await (const chunk of chunks) {
        if (index >= Math.ceil(bytes / chunkBytes)) throw new Error('备份附件大小与声明不一致');
        if (options.beforeChunk) await options.beforeChunk({ streamId, index, bytes: chunk.length });
        const expected = Math.min(chunkBytes, bytes - written);
        if (chunk.length !== expected) throw new Error('备份附件大小与声明不一致');
        writeAll(fd, encryptChunk(chunk, key, streamId, index));
        written += chunk.length;
        index += 1;
      }
      if (written !== bytes || index !== Math.ceil(bytes / chunkBytes)) throw new Error('备份附件大小与声明不一致');
    };

    await writeStream(0, dataBytes.length, bufferChunks(dataBytes, chunkBytes));
    for (let index = 0; index < attachments.length; index += 1) {
      const meta = manifest.attachments[index];
      await writeStream(index + 1, meta.bytes, attachmentChunks(attachments[index], chunkBytes));
    }
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    replaceFile(temporary, target, options);
    return { ok: true, filePath: target, attachments: attachments.length, bytes: fs.statSync(target).size };
  } catch (error) {
    if (fd != null) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
    try {
      fs.rmSync(temporary, { force: true });
    } catch {}
    throw error;
  }
}

async function readEncryptedBackupPackageFile(filePath, password, options = {}) {
  const file = path.resolve(filePath);
  let fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const magic = readExactly(fd, CHUNKED_MAGIC.length, 0);
    if (!magic.equals(CHUNKED_MAGIC)) {
      fs.closeSync(fd);
      fd = null;
      const raw = fs.readFileSync(file, 'utf8');
      return decryptBackupPackage(raw, password);
    }
    if (size < CHUNKED_HEADER_BYTES) throw new Error('备份文件不完整');
    const salt = readExactly(fd, 16, CHUNKED_MAGIC.length);
    const manifestIv = readExactly(fd, 12, CHUNKED_MAGIC.length + 16);
    const manifestTag = readExactly(fd, 16, CHUNKED_MAGIC.length + 16 + 12);
    const manifestLength = readExactly(fd, 4, CHUNKED_MAGIC.length + 16 + 12 + 16).readUInt32BE(0);
    if (manifestLength <= 0 || manifestLength > 16 * 1024 * 1024) throw new Error('备份目录信息无效');
    const manifestBody = readExactly(fd, manifestLength, CHUNKED_HEADER_BYTES);
    const key = crypto.scryptSync(String(password), salt, 32);
    const manifestDecipher = crypto.createDecipheriv('aes-256-gcm', key, manifestIv);
    manifestDecipher.setAAD(CHUNKED_MAGIC);
    manifestDecipher.setAuthTag(manifestTag);
    const manifest = JSON.parse(Buffer.concat([
      manifestDecipher.update(manifestBody),
      manifestDecipher.final()
    ]).toString('utf8'));
    if (manifest?.format !== 'qingchang-backup-package-v2' || !manifest.data || !Array.isArray(manifest.attachments)) {
      throw new Error('备份内容不完整或版本不支持');
    }
    const chunkBytes = Number(manifest.chunkBytes);
    if (!Number.isFinite(chunkBytes) || chunkBytes < 1024) throw new Error('备份分块大小无效');
    let position = CHUNKED_HEADER_BYTES + manifestLength;
    const readStream = async streamId => {
      const stream = streamId === 0 ? manifest.data : manifest.attachments[streamId - 1];
      if (!stream) throw new Error('备份附件目录不完整');
      const chunks = [];
      for (let index = 0; index < Number(stream.chunks || 0); index += 1) {
        const expected = Math.min(chunkBytes, Number(stream.bytes) - index * chunkBytes);
        const record = readExactly(fd, 34 + expected, position);
        position += record.length;
        const clear = decryptChunk(record, key, streamId, index, expected);
        if (!options.attachmentWriter || streamId === 0) chunks.push(clear);
        else if (options.attachmentWriter) {
          if (!stream.sink) stream.sink = await options.attachmentWriter(stream);
          if (typeof stream.sink?.write === 'function') await stream.sink.write(clear);
        }
      }
      return Buffer.concat(chunks);
    };
    const dataBytes = await readStream(0);
    if (dataBytes.length !== Number(manifest.data.bytes)) throw new Error('备份账本大小不正确');
    const data = JSON.parse(dataBytes.toString('utf8'));
    if (!data || data.version !== 1 || !Array.isArray(data.accounts) || !Array.isArray(data.orders)) {
      throw new Error('备份内容不完整或版本不支持');
    }
    const restoredAttachments = [];
    try {
      for (let index = 0; index < manifest.attachments.length; index += 1) {
        const meta = manifest.attachments[index];
        const clear = await readStream(index + 1);
        let stagedPath = '';
        if (options.attachmentWriter) {
          const finished = meta.sink?.finish ? await meta.sink.finish() : {};
          stagedPath = String(finished?.path || meta.sink?.path || '');
        }
        restoredAttachments.push({
          kind: meta.kind,
          originalPath: meta.originalPath,
          fileName: meta.fileName,
          mime: meta.mime,
          width: meta.width,
          height: meta.height,
          bytes: meta.bytes,
          stagedPath,
          data: options.attachmentWriter ? undefined : clear.toString('base64')
        });
      }
      if (position !== size) throw new Error('备份文件包含未知内容');
      return { format: 'qingchang-backup-v3', data, attachments: restoredAttachments };
    } catch (error) {
      for (const item of manifest.attachments) {
        try {
          item.sink?.abort?.();
        } catch {}
      }
      throw error;
    }
  } finally {
    if (fd != null) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
  }
}

module.exports = {
  encryptBackup,
  decryptBackup,
  encryptBackupPackage,
  decryptBackupPackage,
  writeEncryptedBackupPackage,
  readEncryptedBackupPackageFile,
  recoverInterruptedBackupReplacements
};
