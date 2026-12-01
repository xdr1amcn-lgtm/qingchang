const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

const DEFAULT_TAIL_BYTES = 512 * 1024;
const RECORDING_TAIL_BYTES = 256 * 1024;
const SENSITIVE_KEY = /^(?:password|passwd|pwd|account[_-]?password|token|access[_-]?token|refresh[_-]?token|secret|authorization|cookie|cookies|api[_-]?key|stream[_-]?key|room[_-]?url|room[_-]?id|live[_-]?url|data[_-]?url|image|images|image[_-]?data|screenshot|attachment|proof|account|username|login|email|phone|mobile|ledger|ledgers|order|orders|amount|price|income|cost|expense|balance|coin|coins|actual[_-]?rental[_-]?fee|rental[_-]?fee)$/i;

function isSensitiveKey(key) {
  const compact = String(key || '').replace(/[^a-z0-9]/gi, '');
  return SENSITIVE_KEY.test(key) || /(?:password|passwd|token|secret|authorization|cookie|apikey|streamkey|roomurl|roomid|dataurl|imagebase64|screenshot|attachment|proof|account(?:password|name)?|username|login|email|phone|mobile|ledger|order(?:id|name|amount)?|amount|price|income|cost|expense|balance|coins?|rentalfee|actualrentalfee)/i.test(compact);
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = (value & 1) ? (0xEDB88320 ^ (value >>> 1)) : (value >>> 1);
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let value = 0xFFFFFFFF;
  for (const byte of buffer) value = CRC_TABLE[(value ^ byte) & 0xFF] ^ (value >>> 8);
  return (value ^ 0xFFFFFFFF) >>> 0;
}

function dosDateTime(dateInput) {
  const date = new Date(dateInput);
  const safe = Number.isFinite(date.getTime()) ? date : new Date();
  const year = Math.max(1980, Math.min(2107, safe.getFullYear()));
  const month = safe.getMonth() + 1;
  const day = safe.getDate();
  const hours = safe.getHours();
  const minutes = safe.getMinutes();
  const seconds = Math.floor(safe.getSeconds() / 2);
  return {
    date: ((year - 1980) << 9) | (month << 5) | day,
    time: (hours << 11) | (minutes << 5) | seconds
  };
}

function safeEntryName(value) {
  const parts = String(value || '').replace(/\\/g, '/').split('/').filter(part => part && part !== '.' && part !== '..');
  return parts.join('/') || 'unnamed.txt';
}

function createZipBuffer(inputEntries, dateInput = new Date()) {
  const entries = (Array.isArray(inputEntries) ? inputEntries : []).map(entry => ({
    name: safeEntryName(entry.name),
    data: Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data ?? '', 'utf8')
  }));
  if (!entries.length) throw new Error('排障日志包没有可导出的文件');
  if (entries.length > 65535) throw new Error('排障日志文件数量过多');
  const stamp = dosDateTime(dateInput);
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const compressed = zlib.deflateRawSync(entry.data, { level: 6 });
    const crc = crc32(entry.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034B50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(stamp.time, 10);
    local.writeUInt16LE(stamp.date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014B50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(stamp.time, 12);
    central.writeUInt16LE(stamp.date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + compressed.length;
  }
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054B50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, ...centralParts, end]);
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function redactText(input, { username = '' } = {}) {
  let value = String(input ?? '');
  value = value.replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=\r\n]+/gi, 'data:image/[REDACTED]');
  value = value.replace(/[A-Za-z]:[\\/]+Users[\\/]+[^\\/\r\n"'<>]+[\\/]?/gi, 'C:\\Users\\<USER>\\');
  if (username && String(username).length >= 2) value = value.replace(new RegExp(escapeRegExp(username), 'gi'), '<USER>');
  value = value.replace(/"?(password|passwd|pwd|token|access[_-]?token|refresh[_-]?token|secret|authorization|cookie|api[_-]?key|stream[_-]?key|room[_-]?url|room[_-]?id|data[_-]?url|image|image[_-]?data|screenshot|account(?:[_-]?password|[_-]?name)?|username|email|phone|ledger|orders?|amount|price|income|cost|expense|balance|coins?|actual[_-]?rental[_-]?fee|rental[_-]?fee)"?\s*:\s*"(?:\\.|[^"])*"/gi, '"$1":"[REDACTED]"');
  value = value.replace(/\b(password|passwd|pwd|token|secret|authorization|cookie|api[_-]?key|stream[_-]?key|room[_-]?(?:url|id)|account(?:[_-]?password|[_-]?name)?|ledger|orders?|amount|price|income|cost|expense|balance|coins?|actual[_-]?rental[_-]?fee|rental[_-]?fee)\b\s*=\s*[^\s,;&]+/gi, '$1=[REDACTED]');
  value = value.replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi, 'Bearer [REDACTED]');
  value = value.replace(/[A-Za-z0-9+/]{512,}={0,2}/g, '[BASE64 REDACTED]');
  return value;
}

function redactValue(value, options = {}, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactText(value, options);
  if (typeof value !== 'object') return value;
  if (value instanceof Error) return { name: value.name, message: redactText(value.message, options), code: redactText(value.code || '', options) };
  if (seen.has(value)) return '[Circular]';
  seen.add(value);
  if (Array.isArray(value)) return value.slice(0, 500).map(item => redactValue(item, options, seen));
  const output = {};
  for (const [key, item] of Object.entries(value).slice(0, 200)) {
    output[key] = isSensitiveKey(key) ? '[REDACTED]' : redactValue(item, options, seen);
  }
  return output;
}

function redactLogContent(text, options = {}) {
  return String(text || '').split(/\r?\n/).map(line => {
    const trimmed = line.trim();
    if (!trimmed) return line;
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try { return JSON.stringify(redactValue(JSON.parse(trimmed), options)); } catch (_) {}
    }
    return redactText(line, options);
  }).join('\n');
}

function tailText(file, maxBytes = DEFAULT_TAIL_BYTES) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size <= 0) return '';
    const start = Math.max(0, stat.size - Math.max(1, Number(maxBytes) || DEFAULT_TAIL_BYTES));
    const handle = fs.openSync(file, 'r');
    try {
      const buffer = Buffer.alloc(Math.min(stat.size - start, Math.max(1, Number(maxBytes) || DEFAULT_TAIL_BYTES)));
      const bytesRead = fs.readSync(handle, buffer, 0, buffer.length, start);
      return buffer.subarray(0, bytesRead).toString('utf8');
    } finally {
      fs.closeSync(handle);
    }
  } catch (_) {
    return '';
  }
}

function collectFiles(root, matcher, depth = 0, output = []) {
  if (depth > 24) return output;
  let entries;
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch (_) { return output; }
  for (const entry of entries) {
    const file = path.join(root, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) collectFiles(file, matcher, depth + 1, output);
    else if (entry.isFile() && matcher(entry.name)) {
      try { output.push({ file, mtimeMs: fs.statSync(file).mtimeMs }); } catch (_) {}
    }
  }
  return output;
}

function collectTemporaryDirectories(root, depth = 0, output = []) {
  if (depth > 10) return output;
  let entries;
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch (_) { return output; }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const directory = path.join(root, entry.name);
    if (entry.name === '.轻场临时') output.push(directory);
    else collectTemporaryDirectories(directory, depth + 1, output);
  }
  return output;
}

function formatExportTimestamp(dateInput) {
  const date = new Date(dateInput);
  const safe = Number.isFinite(date.getTime()) ? date : new Date();
  const two = value => String(value).padStart(2, '0');
  return `${safe.getFullYear()}${two(safe.getMonth() + 1)}${two(safe.getDate())}-${two(safe.getHours())}${two(safe.getMinutes())}${two(safe.getSeconds())}`;
}

function isTrustedSender(event, mainWindow, trustedPageUrl) {
  try {
    if (!mainWindow || mainWindow.isDestroyed() || !event?.senderFrame) return false;
    const contents = mainWindow.webContents;
    if (!contents || contents.isDestroyed() || event.sender !== contents || event.senderFrame !== contents.mainFrame) return false;
    const documentUrl = new URL(event.senderFrame.url);
    documentUrl.hash = '';
    return documentUrl.href === trustedPageUrl;
  } catch (_) {
    return false;
  }
}

function defaultEnvironmentSummary({ userDataDir = '', recordingDirectories = [], updates = {} } = {}) {
  return {
    generatedAt: new Date().toISOString(),
    softwareVersion: process.versions.electron ? String(process.versions.electron) : '',
    platform: process.platform,
    osVersion: typeof os.version === 'function' ? os.version() : os.release(),
    architecture: process.arch,
    userDataDirectory: userDataDir,
    recordingDirectoryCount: recordingDirectories.length,
    updates: {
      configured: updates.configured === true,
      sourceCount: Math.max(0, Number(updates.sourceCount) || 0)
    }
  };
}

function createDiagnosticLogExportService({
  userDataDir,
  dialog,
  shell,
  getMainWindow = () => null,
  getEnvSummary = () => ({}),
  getRecordingDirectories = () => [],
  getDesktopPath = () => path.join(os.homedir(), 'Desktop'),
  now = Date.now,
  username = os.userInfo().username
} = {}) {
  if (!userDataDir) throw new TypeError('排障日志导出缺少 userData 目录');
  if (!dialog?.showSaveDialog) throw new TypeError('排障日志导出缺少保存对话框');
  if (!shell?.showItemInFolder || !shell?.openPath) throw new TypeError('排障日志导出缺少系统文件定位能力');
  const root = path.resolve(String(userDataDir));
  const logsDirectory = path.join(root, 'logs');
  const redactOptions = { username };

  function addTextEntry(entries, file, entryName, limit = DEFAULT_TAIL_BYTES) {
    if (!file) return;
    const text = tailText(file, limit);
    if (!text) return;
    entries.push({ name: entryName, data: Buffer.from(redactLogContent(text, redactOptions), 'utf8') });
  }

  function collectRecordingEntries(entries) {
    const roots = [...new Set((Array.isArray(getRecordingDirectories()) ? getRecordingDirectories() : []).map(value => {
      try { return path.resolve(String(value || '')); } catch (_) { return ''; }
    }).filter(Boolean))];
    const recordingLogs = [];
    const durationChecks = [];
    for (const recordingRoot of roots) {
      for (const temporary of collectTemporaryDirectories(recordingRoot)) {
        recordingLogs.push(...collectFiles(temporary, name => name === 'recording.log'));
        durationChecks.push(...collectFiles(temporary, name => name === 'duration-check.json'));
      }
    }
    const latest = rows => rows.sort((left, right) => right.mtimeMs - left.mtimeMs).slice(0, 5);
    latest(recordingLogs).forEach((row, index) => {
      addTextEntry(entries, row.file, `recordings/recording-${String(index + 1).padStart(2, '0')}.log`, RECORDING_TAIL_BYTES);
    });
    latest(durationChecks).forEach((row, index) => {
      addTextEntry(entries, row.file, `recordings/duration-check-${String(index + 1).padStart(2, '0')}.json`, RECORDING_TAIL_BYTES);
    });
  }

  async function collectEntries() {
    const entries = [];
    const summary = await Promise.resolve().then(() => getEnvSummary()).catch(error => ({
      generatedAt: new Date(Number(now()) || Date.now()).toISOString(),
      softwareVersion: '',
      platform: process.platform,
      osVersion: typeof os.version === 'function' ? os.version() : os.release(),
      architecture: process.arch,
      environmentSummaryError: error?.message || '环境摘要读取失败'
    }));
    entries.push({
      name: 'env-summary.json',
      data: Buffer.from(`${JSON.stringify(redactValue(summary, redactOptions), null, 2)}\n`, 'utf8')
    });
    addTextEntry(entries, path.join(logsDirectory, 'app-runtime.log'), 'logs/app-runtime.log');
    for (let index = 1; index <= 3; index += 1) {
      addTextEntry(entries, path.join(logsDirectory, `app-runtime.log.${index}`), `logs/app-runtime.log.${index}`);
    }
    addTextEntry(entries, path.join(logsDirectory, 'shortcut-native.log'), 'logs/shortcut-native.log');
    addTextEntry(entries, path.join(logsDirectory, 'quick-feedback.log'), 'logs/quick-feedback.log');
    addTextEntry(entries, path.join(logsDirectory, 'recording-last-failure.log'), 'logs/recording-last-failure.log', RECORDING_TAIL_BYTES);
    for (let index = 1; index <= 2; index += 1) {
      addTextEntry(
        entries,
        path.join(logsDirectory, `recording-last-failure.log.${index}`),
        `logs/recording-last-failure.log.${index}`,
        RECORDING_TAIL_BYTES
      );
    }
    addTextEntry(entries, path.join(root, 'quick-event-chain.jsonl'), 'logs/quick-trace.jsonl');
    collectRecordingEntries(entries);
    return entries;
  }

  async function exportDiagnosticLogs() {
    fs.mkdirSync(logsDirectory, { recursive: true });
    const entries = await collectEntries();
    const zip = createZipBuffer(entries, new Date(Number(now()) || Date.now()));
    const fileName = `轻场排障日志-${formatExportTimestamp(now())}.zip`;
    const defaultPath = path.join(getDesktopPath(), fileName);
    const parent = getMainWindow();
    const selection = await dialog.showSaveDialog(parent || undefined, {
      title: '导出轻场排障日志',
      defaultPath,
      buttonLabel: '导出',
      filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }]
    });
    if (!selection || selection.canceled || !selection.filePath) return { ok: false, canceled: true };
    let outPath = path.resolve(String(selection.filePath));
    if (path.extname(outPath).toLowerCase() !== '.zip') outPath += '.zip';
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    const temporary = `${outPath}.part-${process.pid}-${Date.now()}`;
    try {
      fs.writeFileSync(temporary, zip);
      fs.rmSync(outPath, { force: true });
      fs.renameSync(temporary, outPath);
    } catch (error) {
      try { fs.rmSync(temporary, { force: true }); } catch (_) {}
      throw error;
    }
    try { shell.showItemInFolder(outPath); } catch (_) {}
    return { ok: true, path: outPath, fileCount: entries.length, bytes: zip.length };
  }

  async function openLogsFolder() {
    fs.mkdirSync(logsDirectory, { recursive: true });
    const result = await shell.openPath(logsDirectory);
    if (result) throw new Error(result);
    return { ok: true, path: logsDirectory };
  }

  return {
    logsDirectory,
    collectEntries,
    exportDiagnosticLogs,
    openLogsFolder
  };
}

module.exports = {
  createZipBuffer,
  createDiagnosticLogExportService,
  defaultEnvironmentSummary,
  formatExportTimestamp,
  isSensitiveKey,
  isTrustedSender,
  redactLogContent,
  redactText,
  redactValue,
  tailText
};
