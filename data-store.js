const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function lockOwnerIsGone(pid, lockedAt) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
  } catch (error) {
    return error.code === 'ESRCH';
  }
  if (process.platform !== 'win32' || pid === process.pid || Date.now() - lockedAt < 30000) return false;
  // A recycled PID must not hold an old lock. Verify process creation time
  // only for an aged lock, with a bounded lookup and a conservative fallback.
  const command = `(Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToUniversalTime().Ticks`;
  const result = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command], {
    encoding: 'utf8', windowsHide: true, timeout: 2000
  });
  const ticks = String(result.stdout || '').trim();
  if (result.status !== 0 || !/^\d+$/.test(ticks)) return false;
  const startedAt = Number((BigInt(ticks) - 621355968000000000n) / 10000n);
  return startedAt > lockedAt + 2000;
}

function removeLockOwner(directory, owner) {
  try { if (owner) fs.unlinkSync(path.join(directory, owner)); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  // A successor is always published with a unique owner file already inside.
  // Removing an empty directory can never remove a successor's lock.
  try { fs.rmdirSync(directory); }
  catch (error) { if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error; }
}

function withLedgerLock(file, write) {
  const absolute = path.resolve(file);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  const target = path.join(fs.realpathSync.native(path.dirname(absolute)), path.basename(absolute));
  const lock = target + '.writer-lock';
  const staging = fs.mkdtempSync(lock + '-');
  const owner = `owner-${process.pid}-${Date.now()}-${crypto.randomUUID()}`;
  let acquired = false;
  try {
    fs.writeFileSync(path.join(staging, owner), '', { flag: 'wx' });
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        fs.renameSync(staging, lock);
        acquired = true;
        break;
      } catch (renameError) {
        let owners;
        try { owners = fs.readdirSync(lock); }
        catch (error) { if (error.code === 'ENOENT' && ['EEXIST', 'ENOTEMPTY', 'EPERM', 'EACCES', 'EBUSY'].includes(renameError.code)) continue; throw renameError; }
        if (!owners.length) {
          removeLockOwner(lock);
          continue;
        }
        const match = owners.length === 1 && /^owner-(\d+)-(\d+)-[0-9a-f-]+$/i.exec(owners[0]);
        if (!match || !lockOwnerIsGone(Number(match[1]), Number(match[2]))) break;
        removeLockOwner(lock, owners[0]);
      }
    }
    if (!acquired) throw new Error('另一个轻场窗口正在保存这本账，请稍候再试。');
  } finally {
    if (!acquired) removeLockOwner(staging, owner);
  }
  const release = () => removeLockOwner(lock, owner);
  try {
    const result = write(target);
    if (result && typeof result.then === 'function') return Promise.resolve(result).finally(release);
    release();
    return result;
  } catch (error) {
    release();
    throw error;
  }
}

function replaceLedgerFile(file, bytes) {
  const temporary = `${file}.${process.pid}-${Date.now()}-${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, bytes, { flag: 'wx', flush: true });
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

function signatureOf(content) {
  const buffer = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8');
  return { size: buffer.length, hash: crypto.createHash('sha256').update(buffer).digest('hex') };
}

function fileSignature(file) {
  try { return signatureOf(fs.readFileSync(file)); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

function sameSignature(a, b) {
  return a && b && a.size === b.size && a.hash === b.hash;
}

function assertFileUnchanged(file, expected) {
  const current = fileSignature(file);
  if (expected == null) {
    if (current != null) {
      throw new Error('账本已被其他程序创建或修改，轻场已停止写入。请重新打开轻场或导入账本副本，不要直接覆盖。');
    }
    return current;
  }
  if (current == null) {
    throw new Error('账本在本应用启动后被其他程序移动或删除，轻场已停止写入。请重新打开轻场或导入账本副本。');
  }
  if (!sameSignature(current, expected)) {
    throw new Error('账本已被其他版本或程序修改，轻场已停止写入。请重新打开轻场或导入账本副本，不要直接覆盖。');
  }
  return current;
}

module.exports = { signatureOf, fileSignature, sameSignature, assertFileUnchanged, withLedgerLock, replaceLedgerFile };
