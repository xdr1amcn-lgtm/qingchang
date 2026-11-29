'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  compareVersions,
  validateManifest,
  verifyInstallerFile,
  createAppUpdater,
  INSTALLER_ARGS
} = require('./app-updater');
const {
  resolveFeedUrls,
  isAllowedUpdateUrl
} = require('./update-config');
const updateUi = require('./update-ui-model');

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function manifestFor(bytes, overrides = {}) {
  const { installer: installerOverrides = {}, ...manifestOverrides } = overrides;
  return {
    version: '0.16.0',
    releasedAt: '2026-11-29',
    mandatory: false,
    notes: ['修复录制稳定性', '改进更新体验'],
    installer: {
      url: 'https://updates.invalid/qingchang-0.16.0-setup.exe',
      mirrors: ['https://mirror.invalid/qingchang-0.16.0-setup.exe'],
      sha256: sha256(bytes),
      size: bytes.length,
      ...installerOverrides
    },
    ...manifestOverrides
  };
}

async function tempDirectory(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'qingchang-updater-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return directory;
}

async function waitFor(predicate, timeoutMs = 3000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = await predicate();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('等待测试条件超时');
}

test('compareVersions follows semantic version ordering', () => {
  assert.equal(compareVersions('0.15.2', '0.16.0'), -1);
  assert.equal(compareVersions('0.16.0', '0.16.1'), -1);
  assert.equal(compareVersions('0.16.1', '1.0.0'), -1);
  assert.equal(compareVersions('1.0.0', '1.0.0+build.2'), 0);
  assert.equal(compareVersions('1.0.0-rc.1', '1.0.0'), -1);
  assert.throws(() => compareVersions('v1.2.3', '1.2.3'), /版本号无效/);
  assert.throws(() => compareVersions('01.2.3', '1.2.3'), /版本号无效/);
});

test('update URLs enforce HTTPS and explicit localhost test opt-in', () => {
  assert.equal(isAllowedUpdateUrl('https://pub-example.r2.dev/qingchang/latest.json'), true);
  assert.equal(isAllowedUpdateUrl('http://updates.invalid/latest.json'), false);
  assert.equal(isAllowedUpdateUrl('http://127.0.0.1:8123/latest.json'), false);
  assert.equal(isAllowedUpdateUrl('http://127.0.0.1:8123/latest.json', { allowLocalhost: true }), true);
  assert.equal(isAllowedUpdateUrl('http://localhost:8123/latest.json', { allowLocalhost: true }), true);
  assert.equal(isAllowedUpdateUrl('http://localhost.example:8123/latest.json', { allowLocalhost: true }), false);
  assert.deepEqual(resolveFeedUrls({ env: {} }), []);
  assert.deepEqual(
    resolveFeedUrls({
      env: { QINGCHANG_UPDATE_FEED_URL: 'https://pub-example.r2.dev/qingchang/latest.json' }
    }),
    ['https://pub-example.r2.dev/qingchang/latest.json']
  );
  assert.deepEqual(
    resolveFeedUrls({
      env: {
        QINGCHANG_UPDATE_FEED_URL: 'http://127.0.0.1:7777/latest.json',
        QINGCHANG_UPDATE_ALLOW_LOCALHOST: '1'
      }
    }),
    ['http://127.0.0.1:7777/latest.json']
  );
  assert.throws(
    () => resolveFeedUrls({ env: { QINGCHANG_UPDATE_FEED_URL: 'http://example.com/latest.json' } }),
    /只允许 HTTPS/
  );
});

test('manifest validation rejects downgrade, bad URLs, hashes and sizes', () => {
  const bytes = Buffer.from('MZmanifest');
  const valid = manifestFor(bytes);
  assert.deepEqual(validateManifest(valid, { currentVersion: '0.15.2', allowLocalhost: false }), valid);
  assert.throws(() => validateManifest({ ...valid, version: '0.15.2' }, { currentVersion: '0.15.2' }), /不高于当前版本/);
  assert.equal(
    validateManifest({ ...valid, version: '0.15.2' }, {
      currentVersion: '0.15.2',
      allowCurrentOrOlder: true
    }).version,
    '0.15.2'
  );
  assert.throws(() => validateManifest({ ...valid, releasedAt: '2026-02-31' }), /releasedAt/);
  assert.throws(() => validateManifest(manifestFor(bytes, { installer: { sha256: 'A'.repeat(64) } })), /64 位小写/);
  assert.throws(() => validateManifest(manifestFor(bytes, { installer: { size: -1 } })), /字节数/);
  assert.throws(() => validateManifest(manifestFor(bytes, { installer: { url: 'ftp://example.com/setup.exe' } })), /HTTPS/);
  assert.equal(
    validateManifest(manifestFor(bytes, {
      installer: {
        url: 'http://127.0.0.1:9000/setup.exe',
        mirrors: []
      }
    }), { allowLocalhost: true }).installer.url,
    'http://127.0.0.1:9000/setup.exe'
  );
  assert.equal(
    validateManifest(manifestFor(bytes, {
      installer: {
        url: '../downloads/setup.exe',
        mirrors: []
      }
    }), { feedUrl: 'https://updates.invalid/qingchang/latest.json' }).installer.url,
    'https://updates.invalid/downloads/setup.exe'
  );
});

test('checkForUpdates treats current or older manifests as up to date', async t => {
  const dataDir = await tempDirectory(t);
  const bytes = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(128, 4)]);
  for (const version of ['0.15.2', '0.15.1']) {
    const manifest = manifestFor(bytes, { version });
    const updater = createAppUpdater({
      currentVersion: '0.15.2',
      userDataDir: dataDir,
      feedUrls: [`https://updates.invalid/${version}/latest.json`],
      fetchImpl: async () => new Response(JSON.stringify(manifest))
    });
    const status = await updater.checkForUpdates();
    assert.equal(status.phase, 'up-to-date');
    assert.equal(status.availableVersion, '');
    await assert.rejects(updater.downloadUpdate(), /还没有发现可下载/);
  }
});

test('update check timeout covers a stalled response body', async t => {
  const dataDir = await tempDirectory(t);
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(Buffer.from('{"version":'));
      setTimeout(() => {
        try { controller.close(); } catch (_) {}
      }, 300);
    }
  });
  const updater = createAppUpdater({
    currentVersion: '0.15.2',
    userDataDir: dataDir,
    feedUrls: ['https://updates.invalid/latest.json'],
    checkTimeoutMs: 100,
    fetchImpl: async () => new Response(body, { status: 200 })
  });
  const startedAt = Date.now();
  await assert.rejects(updater.checkForUpdates(), /检查更新超时/);
  assert.ok(Date.now() - startedAt < 1000, '响应体停滞时应在检查超时内结束');
});

test('installer verification requires exact bytes, SHA-256 and PE MZ magic', async t => {
  const directory = await tempDirectory(t);
  const file = path.join(directory, 'installer.exe');
  const bytes = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(24, 1)]);
  await fs.writeFile(file, bytes);
  const installer = { size: bytes.length, sha256: sha256(bytes) };
  assert.equal((await verifyInstallerFile(file, installer)).ok, true);
  assert.match((await verifyInstallerFile(file, { ...installer, size: bytes.length + 1 })).error, /字节数/);
  assert.match((await verifyInstallerFile(file, { ...installer, sha256: '0'.repeat(64) })).error, /SHA-256/);
  await fs.writeFile(file, Buffer.alloc(bytes.length, 2));
  assert.match((await verifyInstallerFile(file, installer)).error, /Windows PE/);
});

test('download falls back across mirrors and reuses a verified cache', async t => {
  const dataDir = await tempDirectory(t);
  const bytes = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(4096, 7)]);
  const manifest = manifestFor(bytes);
  const calls = [];
  const statuses = [];
  const updater = createAppUpdater({
    currentVersion: '0.15.2',
    userDataDir: dataDir,
    feedUrls: ['https://updates.invalid/latest.json'],
    allowLocalhost: false,
    onStatus: status => statuses.push(status),
    fetchImpl: async url => {
      calls.push(url);
      if (url === 'https://updates.invalid/latest.json') {
        return new Response(JSON.stringify(manifest), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url === manifest.installer.url) return new Response('primary unavailable', { status: 503 });
      if (url === manifest.installer.mirrors[0]) return new Response(bytes, { status: 200, headers: { 'content-length': String(bytes.length) } });
      throw new Error(`unexpected URL ${url}`);
    }
  });
  assert.equal((await updater.checkForUpdates()).phase, 'available');
  assert.equal((await updater.downloadUpdate()).phase, 'ready');
  const finalFile = path.join(dataDir, 'updates', 'qingchang-0.16.0-setup.exe');
  assert.deepEqual(await fs.readFile(finalFile), bytes);
  assert.equal((await fs.stat(finalFile)).size, bytes.length);
  assert.equal(fsSync.existsSync(`${finalFile}.part`), false);
  assert.equal(calls.filter(url => url === manifest.installer.mirrors[0]).length, 1);
  assert.ok(statuses.some(status => status.phase === 'downloading' && status.downloadedBytes > 0));
  await updater.downloadUpdate();
  assert.equal(calls.filter(url => url === manifest.installer.mirrors[0]).length, 1, '缓存不应重复下载');
});

test('wrong SHA-256 or short response is rejected and partial files are removed', async t => {
  const dataDir = await tempDirectory(t);
  const bytes = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(256, 3)]);
  const manifest = manifestFor(bytes, {
    installer: {
      mirrors: [],
      sha256: '1'.repeat(64)
    }
  });
  const updater = createAppUpdater({
    currentVersion: '0.15.2',
    userDataDir: dataDir,
    feedUrls: ['https://updates.invalid/latest.json'],
    fetchImpl: async url => {
      if (url === 'https://updates.invalid/latest.json') return new Response(JSON.stringify(manifest));
      return new Response(bytes.subarray(0, 100), { status: 200 });
    }
  });
  await updater.checkForUpdates();
  await assert.rejects(updater.downloadUpdate(), /大小/);
  const updatesDir = path.join(dataDir, 'updates');
  const files = await fs.readdir(updatesDir).catch(() => []);
  assert.deepEqual(files, []);
  assert.equal(updater.getStatus().phase, 'error');
});

test('cancelDownload cleans the partial file', async t => {
  const dataDir = await tempDirectory(t);
  const bytes = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(4096, 9)]);
  const manifest = manifestFor(bytes, { installer: { mirrors: [] } });
  const statuses = [];
  let interval;
  const updater = createAppUpdater({
    currentVersion: '0.15.2',
    userDataDir: dataDir,
    feedUrls: ['https://updates.invalid/latest.json'],
    onStatus: status => statuses.push(status),
    fetchImpl: async url => {
      if (url === 'https://updates.invalid/latest.json') return new Response(JSON.stringify(manifest));
      const body = new ReadableStream({
        start(controller) {
          let offset = 0;
          interval = setInterval(() => {
            if (offset >= bytes.length) {
              clearInterval(interval);
              controller.close();
              return;
            }
            const next = bytes.subarray(offset, Math.min(bytes.length, offset + 128));
            offset += next.length;
            controller.enqueue(next);
          }, 8);
        },
        cancel() { clearInterval(interval); }
      });
      return new Response(body, { status: 200, headers: { 'content-length': String(bytes.length) } });
    }
  });
  await updater.checkForUpdates();
  const downloading = updater.downloadUpdate();
  await waitFor(() => statuses.some(status => status.phase === 'downloading' && status.downloadedBytes > 0));
  await updater.cancelDownload();
  await downloading.catch(() => {});
  clearInterval(interval);
  assert.equal(updater.getStatus().phase, 'cancelled');
  assert.equal(fsSync.existsSync(path.join(dataDir, 'updates', 'qingchang-0.16.0-setup.exe.part')), false);
});

test('install is blocked before save barrier while recording or busy', async t => {
  const dataDir = await tempDirectory(t);
  const bytes = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(64, 5)]);
  const manifest = manifestFor(bytes, { installer: { mirrors: [] } });
  const state = { block: '', prepare: 0, spawn: 0 };
  const updater = createAppUpdater({
    currentVersion: '0.15.2',
    userDataDir: dataDir,
    feedUrls: ['https://updates.invalid/latest.json'],
    fetchImpl: async url => url.endsWith('latest.json')
      ? new Response(JSON.stringify(manifest))
      : new Response(bytes),
    getInstallBlockReason: () => state.block,
    prepareInstall: async () => { state.prepare += 1; },
    spawnImpl: () => { state.spawn += 1; return { unref() {} }; }
  });
  await updater.checkForUpdates();
  await updater.downloadUpdate();
  state.block = '当前正在录屏或处理任务，请先停止后再重启更新';
  await assert.rejects(updater.installUpdate(), /当前正在录屏/);
  assert.equal(state.prepare, 0);
  assert.equal(state.spawn, 0);
});

test('install waits for renderer flush and starts detached silent installer with AUTORESTART', async t => {
  const dataDir = await tempDirectory(t);
  const bytes = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(64, 6)]);
  const manifest = manifestFor(bytes, { installer: { mirrors: [] } });
  const calls = [];
  const updater = createAppUpdater({
    currentVersion: '0.15.2',
    userDataDir: dataDir,
    feedUrls: ['https://updates.invalid/latest.json'],
    fetchImpl: async url => url.endsWith('latest.json')
      ? new Response(JSON.stringify(manifest))
      : new Response(bytes),
    installExecutablePath: 'C:\\Program Files\\轻场\\轻场.exe',
    prepareInstall: async () => calls.push('flush'),
    spawnImpl: (file, args, spawnOptions) => {
      calls.push({ file, args, spawnOptions });
      return { unref() {} };
    }
  });
  await updater.checkForUpdates();
  await updater.downloadUpdate();
  const result = await updater.installUpdate();
  assert.equal(calls[0], 'flush');
  const spawned = calls[1];
  assert.equal(spawned.file, path.join(dataDir, 'updates', 'qingchang-0.16.0-setup.exe'));
  assert.deepEqual(spawned.args.slice(0, INSTALLER_ARGS.length), INSTALLER_ARGS);
  assert.equal(spawned.args.at(-1), '/DIR=C:\\Program Files\\轻场');
  assert.equal(spawned.spawnOptions.detached, true);
  assert.equal(spawned.spawnOptions.stdio, 'ignore');
  assert.equal(spawned.spawnOptions.windowsHide, false);
  assert.equal(result.version, '0.16.0');
  assert.equal(updater.getStatus().phase, 'installing');
});

test('background update notices never interrupt recording or live sessions', () => {
  const status = { phase: 'available', availableVersion: '0.16.0' };
  assert.equal(updateUi.shouldAnnounceUpdate(status, {}), true);
  assert.equal(updateUi.shouldAnnounceUpdate(status, { recordingActive: true }), false);
  assert.equal(updateUi.shouldAnnounceUpdate(status, { liveActive: true }), false);
  assert.equal(updateUi.isUpdateAttention({ phase: 'ready' }), true);
  assert.equal(updateUi.isUpdateAttention({ phase: 'idle' }), false);
});
