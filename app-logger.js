const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_BACKUPS = 3;
const MAX_MESSAGE_LENGTH = 4096;
const MAX_META_LENGTH = 12000;
const SENSITIVE_KEY = /^(?:password|passwd|pwd|token|access[_-]?token|refresh[_-]?token|secret|authorization|cookie|api[_-]?key|stream[_-]?key|room[_-]?url|room[_-]?id|data[_-]?url|image|image[_-]?data|screenshot|account|username|email|phone|ledger|orders?|amount|price|income|cost|expense|balance|coin|coins)$/i;

function isSensitiveKey(key) {
  const compact = String(key || '').replace(/[^a-z0-9]/gi, '');
  return SENSITIVE_KEY.test(key) || /(?:password|passwd|token|secret|authorization|cookie|apikey|streamkey|roomurl|roomid|dataurl|imagebase64|screenshot|account(?:password|name)?|ledger|order(?:id|name|amount)?|amount|price|income|cost|expense|balance|coins?|rentalfee|actualrentalfee)/i.test(compact);
}

function oneLine(value, limit) {
  return String(value ?? '')
    .replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=\r\n]+/gi, 'data:image/[REDACTED]')
    .replace(/(password|passwd|pwd|token|secret|authorization|cookie|api[_-]?key|stream[_-]?key)\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1=[REDACTED]')
    .replace(/[A-Za-z0-9+/]{512,}={0,2}/g, '[BASE64 REDACTED]')
    .replace(/[\r\n]+/g, ' ')
    .slice(0, Math.max(1, limit));
}

function sanitizeMetadata(value, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return oneLine(value, 2000);
  if (typeof value !== 'object') return value;
  if (value instanceof Error) {
    return { name: value.name, message: oneLine(value.message, 2000), code: oneLine(value.code || '', 120) };
  }
  if (seen.has(value)) return '[Circular]';
  seen.add(value);
  if (Array.isArray(value)) return value.slice(0, 50).map(item => sanitizeMetadata(item, seen));
  const output = {};
  for (const [key, item] of Object.entries(value).slice(0, 80)) {
    output[key] = isSensitiveKey(key) ? '[REDACTED]' : sanitizeMetadata(item, seen);
  }
  return output;
}

function createAppLogger({
  directory,
  fileName = 'app-runtime.log',
  maxBytes = DEFAULT_MAX_BYTES,
  maxBackups = DEFAULT_MAX_BACKUPS,
  now = Date.now,
  fsImpl = fs
} = {}) {
  if (!directory) throw new TypeError('日志目录不能为空');
  const logsDirectory = path.resolve(String(directory));
  const file = path.join(logsDirectory, path.basename(fileName || 'app-runtime.log'));
  const byteLimit = Math.max(256, Number(maxBytes) || DEFAULT_MAX_BYTES);
  const backupLimit = Math.max(0, Math.min(9, Math.floor(Number(maxBackups) || 0)));

  function backupPath(index) {
    return `${file}.${index}`;
  }

  function rotate() {
    try {
      for (let index = backupLimit; index >= 1; index -= 1) {
        const backup = backupPath(index);
        if (index === backupLimit && fsImpl.existsSync(backup)) fsImpl.rmSync(backup, { force: true });
      }
      for (let index = backupLimit - 1; index >= 1; index -= 1) {
        const source = backupPath(index);
        if (fsImpl.existsSync(source)) fsImpl.renameSync(source, backupPath(index + 1));
      }
      if (backupLimit === 0) {
        if (fsImpl.existsSync(file)) fsImpl.rmSync(file, { force: true });
      } else if (fsImpl.existsSync(file)) {
        fsImpl.renameSync(file, backupPath(1));
      }
      return true;
    } catch (error) {
      try { console.error('运行日志滚动失败：', error.message); } catch (_) {}
      return false;
    }
  }

  function write(level, moduleName, message, metadata) {
    try {
      fsImpl.mkdirSync(logsDirectory, { recursive: true });
      const timestamp = new Date(Number(now()) || Date.now()).toISOString();
      const levelText = String(level || 'info').toUpperCase().slice(0, 7);
      const moduleText = oneLine(moduleName || 'app', 64) || 'app';
      const messageText = oneLine(message, MAX_MESSAGE_LENGTH) || '(empty)';
      let metaText = '';
      if (metadata !== undefined) {
        try {
          metaText = oneLine(JSON.stringify(sanitizeMetadata(metadata)), MAX_META_LENGTH);
        } catch (_) {
          metaText = '[metadata unavailable]';
        }
      }
      let line = `[${timestamp}] ${levelText} [${moduleText}] ${messageText}${metaText ? ` | ${metaText}` : ''}\n`;
      if (Buffer.byteLength(line, 'utf8') > byteLimit) {
        line = Buffer.from(line, 'utf8').subarray(0, Math.max(1, byteLimit - 1)).toString('utf8').replace(/\uFFFD+$/g, '') + '\n';
      }
      const currentBytes = fsImpl.existsSync(file) ? fsImpl.statSync(file).size : 0;
      if (currentBytes > 0 && currentBytes + Buffer.byteLength(line, 'utf8') > byteLimit) rotate();
      fsImpl.appendFileSync(file, line, 'utf8');
      return true;
    } catch (error) {
      try { console.error('运行日志写入失败：', error.message); } catch (_) {}
      return false;
    }
  }

  return {
    logPath: file,
    directory: logsDirectory,
    maxBytes: byteLimit,
    maxBackups: backupLimit,
    debug: (moduleName, message, metadata) => write('DEBUG', moduleName, message, metadata),
    info: (moduleName, message, metadata) => write('INFO', moduleName, message, metadata),
    warn: (moduleName, message, metadata) => write('WARN', moduleName, message, metadata),
    error: (moduleName, message, metadata) => write('ERROR', moduleName, message, metadata),
    files: () => [
      file,
      ...Array.from({ length: backupLimit }, (_, index) => backupPath(index + 1))
    ].filter(candidate => {
      try { return fsImpl.existsSync(candidate) && fsImpl.statSync(candidate).isFile(); } catch (_) { return false; }
    })
  };
}

module.exports = {
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_BACKUPS,
  createAppLogger,
  isSensitiveKey,
  oneLine,
  sanitizeMetadata
};
