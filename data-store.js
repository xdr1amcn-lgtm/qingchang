const fs = require('node:fs');
const crypto = require('node:crypto');

function signatureOf(content) {
  const buffer = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8');
  return { size: buffer.length, hash: crypto.createHash('sha256').update(buffer).digest('hex') };
}

function fileSignature(file) {
  if (!fs.existsSync(file)) return null;
  return signatureOf(fs.readFileSync(file));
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

module.exports = { signatureOf, fileSignature, sameSignature, assertFileUnchanged };
