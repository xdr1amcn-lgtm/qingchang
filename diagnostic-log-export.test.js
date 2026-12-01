const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const {
  createDiagnosticLogExportService,
  isTrustedSender,
  redactText
} = require('./diagnostic-log-export');

function temporaryDirectory(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-diagnostics-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function readZip(buffer) {
  const entries = new Map();
  let offset = 0;
  while (offset + 30 <= buffer.length && buffer.readUInt32LE(offset) === 0x04034B50) {
    const flags = buffer.readUInt16LE(offset + 6);
    const method = buffer.readUInt16LE(offset + 8);
    const compressedBytes = buffer.readUInt32LE(offset + 18);
    const uncompressedBytes = buffer.readUInt32LE(offset + 22);
    const nameBytes = buffer.readUInt16LE(offset + 26);
    const extraBytes = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const name = buffer.subarray(nameStart, nameStart + nameBytes).toString('utf8');
    const dataStart = nameStart + nameBytes + extraBytes;
    const compressed = buffer.subarray(dataStart, dataStart + compressedBytes);
    const data = method === 8 ? zlib.inflateRawSync(compressed) : Buffer.from(compressed);
    assert.equal(data.length, uncompressedBytes);
    assert.equal((flags & 0x0800) !== 0, true);
    entries.set(name, data);
    offset = dataStart + compressedBytes;
  }
  return entries;
}

test('diagnostic export creates a readable ZIP from an explicit privacy whitelist', async t => {
  const root = temporaryDirectory(t);
  const userData = path.join(root, 'user-data');
  const desktop = path.join(root, 'Desktop');
  const recordings = path.join(root, 'recordings');
  const logs = path.join(userData, 'logs');
  write(path.join(logs, 'app-runtime.log'), [
    '[2026-11-29T00:00:00.000Z] ERROR [test] C:\\Users\\Alice\\AppData\\Roaming\\轻场\\data.json',
    '[2026-11-29T00:00:01.000Z] ERROR [test] password=hunter2 token=secret-token amount=98765 data:image/png;base64,QUJDREVGRw=='
  ].join('\n'));
  write(path.join(logs, 'shortcut-native.log'), 'shortcut ok\naccountPassword=not-exported');
  write(path.join(logs, 'quick-feedback.log'), '{"beepRequested":false}\n');
  write(path.join(logs, 'recording-last-failure.log'), 'WGC failed at C:\\Users\\Alice\\AppData\\Roaming\\轻场\\recording.log token=failure-secret exitCode=1');
  write(path.join(logs, 'recording-last-failure.log.1'), 'older monitor failure at d:/users/alice/AppData/Local/轻场 roomUrl=https://live.example/old');
  write(path.join(logs, 'recording-last-failure.log.2'), 'oldest window failure');
  write(path.join(userData, 'quick-event-chain.jsonl'), JSON.stringify({
    event: 'renderer-stage',
    password: 'quick-secret',
    amount: 8888,
    image: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
    path: 'c:/users/alice/AppData/Local/轻场'
  }));
  for (let index = 1; index <= 6; index += 1) {
    const directory = path.join(recordings, '对局', `.轻场临时`, `job-${index}`);
    const recordingLog = path.join(directory, 'recording.log');
    write(recordingLog, `recording-${index} roomUrl=https://live.example/123 token=recording-secret`);
    const stamp = new Date(1_800_000_000_000 + index * 1000);
    fs.utimesSync(recordingLog, stamp, stamp);
    const duration = path.join(directory, 'duration-check.json');
    write(duration, JSON.stringify({ job: index, durationMs: 1000 + index, roomId: 'private-room' }));
    fs.utimesSync(duration, stamp, stamp);
  }
  write(path.join(userData, 'data.json'), '{"ledgerSecret":"never-export-this"}');
  write(path.join(userData, 'backup.qcbak'), 'encrypted-backup-secret');
  write(path.join(recordings, 'screenshot.png'), 'png-image-secret');
  write(path.join(recordings, 'capture.mp4'), 'video-file-secret');

  let dialogOptions;
  let shownFile = '';
  const outPath = path.join(root, 'exports', '轻场排障日志-20261129-090102.zip');
  const service = createDiagnosticLogExportService({
    userDataDir: userData,
    dialog: {
      showSaveDialog: async (_parent, options) => {
        dialogOptions = options;
        return { canceled: false, filePath: outPath };
      }
    },
    shell: {
      showItemInFolder: file => { shownFile = file; },
      openPath: async () => ''
    },
    getMainWindow: () => ({ isDestroyed: () => false }),
    getRecordingDirectories: () => [recordings],
    getDesktopPath: () => desktop,
    username: 'Alice',
    now: () => Date.parse('2026-11-29T09:01:02+08:00'),
    getEnvSummary: () => ({
      softwareVersion: '0.16.0',
      administrator: true,
      shortcutBindings: { quickStart: 'F6' },
      accountPassword: 'env-secret',
      roomUrl: 'https://live.example/private',
      home: 'C:\\Users\\ALICE\\Desktop',
      updates: { configured: true, sourceCount: 1 }
    })
  });
  const result = await service.exportDiagnosticLogs();
  assert.equal(result.ok, true);
  assert.equal(result.path, outPath);
  assert.equal(result.bytes, fs.statSync(outPath).size);
  assert.equal(shownFile, outPath);
  assert.match(dialogOptions.defaultPath, /轻场排障日志-20261129-090102\.zip$/);
  assert.equal(path.dirname(dialogOptions.defaultPath), desktop);

  const entries = readZip(fs.readFileSync(outPath));
  assert.equal(result.fileCount, entries.size);
  assert.ok(entries.has('env-summary.json'));
  assert.ok(entries.has('logs/app-runtime.log'));
  assert.ok(entries.has('logs/shortcut-native.log'));
  assert.ok(entries.has('logs/quick-feedback.log'));
  assert.ok(entries.has('logs/quick-trace.jsonl'));
  assert.ok(entries.has('logs/recording-last-failure.log'));
  assert.ok(entries.has('logs/recording-last-failure.log.1'));
  assert.ok(entries.has('logs/recording-last-failure.log.2'));
  const recordingEntries = [...entries.keys()].filter(name => /^recordings\/recording-\d{2}\.log$/.test(name));
  const durationEntries = [...entries.keys()].filter(name => /^recordings\/duration-check-\d{2}\.json$/.test(name));
  assert.equal(recordingEntries.length, 5);
  assert.equal(durationEntries.length, 5);
  assert.match(entries.get('recordings/recording-01.log').toString('utf8'), /recording-6/);
  assert.doesNotMatch(entries.get('recordings/recording-01.log').toString('utf8'), /recording-1\b/);

  const names = [...entries.keys()].join('\n');
  const content = [...entries.values()].map(value => value.toString('utf8')).join('\n');
  assert.doesNotMatch(names, /data\.json|\.qcbak|screenshot|\.mp4/i);
  assert.doesNotMatch(content, /never-export-this|encrypted-backup-secret|png-image-secret|video-file-secret/);
  assert.doesNotMatch(content, /failure-secret|\/Users\/Alice\/|\/users\/alice\//i);
  assert.match(entries.get('logs/recording-last-failure.log').toString('utf8'), /WGC failed/);
  assert.match(entries.get('logs/recording-last-failure.log').toString('utf8'), /C:\\Users\\<USER>\\/);
  assert.doesNotMatch(content, /hunter2|secret-token|quick-secret|recording-secret|env-secret|private-room|98765/i);
  assert.doesNotMatch(content, /data:image\/png;base64|QUJDREVGRw|iVBORw0KGgo/);
  assert.doesNotMatch(content, /C:[\\/]+Users[\\/]+Alice/i);
  assert.match(content, /C:\\Users\\<USER>\\/i);
  assert.match(entries.get('logs/quick-trace.jsonl').toString('utf8'), /"amount":"\[REDACTED\]"/);
  assert.match(entries.get('env-summary.json').toString('utf8'), /"accountPassword": "\[REDACTED\]"/);
});

test('diagnostic export cancellation is explicit and opens only the log directory', async t => {
  const root = temporaryDirectory(t);
  let opened = '';
  const service = createDiagnosticLogExportService({
    userDataDir: path.join(root, 'user-data'),
    dialog: { showSaveDialog: async () => ({ canceled: true, filePath: '' }) },
    shell: { showItemInFolder: () => {}, openPath: async file => { opened = file; return ''; } },
    getEnvSummary: () => ({ softwareVersion: 'test' })
  });
  assert.deepEqual(await service.exportDiagnosticLogs(), { ok: false, canceled: true });
  const result = await service.openLogsFolder();
  assert.equal(result.ok, true);
  assert.equal(opened, path.join(root, 'user-data', 'logs'));
  assert.equal(fs.statSync(opened).isDirectory(), true);
});

test('IPC sender validation accepts only the live main renderer', () => {
  const trustedPage = pathToFileURL(path.join(__dirname, 'index.html')).href;
  const frame = { url: trustedPage };
  const sender = { mainFrame: frame, isDestroyed: () => false };
  const window = { webContents: sender, isDestroyed: () => false };
  const event = { sender, senderFrame: frame };
  assert.equal(isTrustedSender(event, window, trustedPage), true);
  assert.equal(isTrustedSender({ ...event, sender: {} }, window, trustedPage), false);
  assert.equal(isTrustedSender({ ...event, senderFrame: { ...frame } }, window, trustedPage), false);
  assert.equal(isTrustedSender({ sender }, window, trustedPage), false);
  assert.equal(isTrustedSender(event, { ...window, isDestroyed: () => true }, trustedPage), false);
  frame.url = pathToFileURL(path.join(__dirname, 'agreement.html')).href;
  assert.equal(isTrustedSender(event, window, trustedPage), false);
});

test('账本读取、保存、备份、还原和导入均在读写前拒绝其他窗口或页面', async () => {
  const source = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  const trustedPage = pathToFileURL(path.join(__dirname, 'index.html')).href;
  const senderFrame = { url: trustedPage };
  const sender = { mainFrame: senderFrame, isDestroyed: () => false };
  const handlers = new Map();
  const reads = [], writes = [];
  const context = {
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    mainWindow: { webContents: sender, isDestroyed: () => false }, isTrustedSender,
    pathToFileURL, path, __dirname, appData: { accounts: [] }, loadError: '',
    safeStorage: { isEncryptionAvailable: () => true },
    markAttachmentAvailability: data => reads.push(data), saveLocal: data => writes.push(data),
    applyHotkeys: async () => {}, fileStorageService: null, shortcutManager: { status: () => ({}) }
  };
  const guard = source.slice(source.indexOf('const mainPageUrl ='), source.indexOf("ipcMain.handle('qingchang:telemetry-track'"));
  vm.runInNewContext(guard, context);
  const channels = ['load', 'save', 'backup', 'restore', 'import-trial-ledger'];
  const data = { version: 1, accounts: [], orders: [] };
  for (const name of channels) {
    const channel = 'qingchang:' + name;
    const start = source.indexOf("ipcMain.handle('" + channel + "'");
    assert.notEqual(start, -1, name);
    const end = source.indexOf('\n});', start);
    vm.runInNewContext(source.slice(start, end + 4), context);
    const handle = handlers.get(channel);
    for (const event of [{ sender: {}, senderFrame }, { sender, senderFrame: { ...senderFrame } }, { sender }]) {
      await assert.rejects(async () => handle(event, data), /轻场主窗口|无效的/);
    }
    senderFrame.url = pathToFileURL(path.join(__dirname, 'close-dialog.html')).href;
    await assert.rejects(async () => handle({ sender, senderFrame }, data), /轻场主窗口|无效的/);
    senderFrame.url = trustedPage;
  }
  assert.equal(reads.length, 0);
  assert.equal(writes.length, 0);
  assert.equal(handlers.get('qingchang:load')({ sender, senderFrame }).data, context.appData);
  assert.equal((await handlers.get('qingchang:save')({ sender, senderFrame }, data)).ok, true);
  assert.deepEqual(reads, [context.appData]);
  assert.deepEqual(writes, [data]);
});

test('renderer, preload and privacy settings expose the complete log workflow', () => {
  const root = __dirname;
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  const settings = fs.readFileSync(path.join(root, 'settings-page.js'), 'utf8');
  assert.match(app, /window\.onerror=/);
  assert.match(app, /unhandledrejection/);
  assert.match(app, /rendererErrorTimestamps\.length>=20/);
  assert.match(app, /data-act=.*export-diagnostic-logs|act==='export-diagnostic-logs'/);
  assert.match(app, /diagnosticExportBusy=true/);
  assert.match(app, /排障日志已导出/);
  assert.match(preload, /logRendererError:\s*input\s*=>\s*ipcRenderer\.invoke\('qingchang:log-error'/);
  assert.match(preload, /exportDiagnosticLogs:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('qingchang:export-diagnostic-logs'\)/);
  assert.match(preload, /openLogsFolder:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('qingchang:open-logs-folder'\)/);
  assert.match(main, /ipcMain\.handle\('qingchang:log-error',\(event[\s\S]{0,180}if\(!senderOk\(event\)\)/);
  assert.match(main, /ipcMain\.handle\('qingchang:export-diagnostic-logs',(?:async\s+)?event=>\{\s*if\(!senderOk\(event\)\)/);
  assert.match(main, /ipcMain\.handle\('qingchang:open-logs-folder',event=>\{\s*if\(!senderOk\(event\)\)/);
  assert.match(settings, /问题排查与日志/);
  assert.match(settings, /data-act="export-diagnostic-logs"/);
  assert.match(settings, /data-act="open-logs-folder"/);
  assert.match(settings, /绝不自动上传/);
});

test('redaction covers Windows user profiles in all common slash and case variants', () => {
  const input = [
    'C:\\Users\\Alice\\AppData\\Roaming',
    'c:/users/alice/AppData/Local',
    'D:/USERS/Alice/Documents',
    'C:\\Users\\Alice'
  ].join('\n');
  const output = redactText(input, { username: 'Alice' });
  assert.equal((output.match(/C:\\Users\\<USER>\\/gi) || []).length, 4);
  assert.doesNotMatch(output, /(?:C|D):[\\/]Users[\\/]Alice/i);
});
