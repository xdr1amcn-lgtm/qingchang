'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const { EventEmitter, once } = require('node:events');
const {
  compareVersions,
  validateManifest,
  verifyInstallerFile,
  createAppUpdater,
  INSTALLER_ARGS
} = require('./app-updater');
const {
  resolveFeedUrls,
  resolveBetaUpdateUrl,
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
  assert.deepEqual(resolveFeedUrls({ env: {} }), [
    'https://qingchang-api.xdr1amcn.workers.dev/api/update/stable',
    'https://pub-b0bb9f8de3ef47b188a0ec7a51450ffa.r2.dev/qingchang/latest.json'
  ]);
  assert.deepEqual(
    resolveFeedUrls({
      env: {
        QINGCHANG_UPDATE_FEED_URL: 'http://127.0.0.1:7777/latest.json',
        QINGCHANG_UPDATE_ALLOW_LOCALHOST: '1'
      }
    }),
    ['http://127.0.0.1:7777/latest.json']
  );
  assert.equal(
    resolveBetaUpdateUrl({
      env: {
        QINGCHANG_BETA_UPDATE_URL: 'http://127.0.0.1:7777/beta',
        QINGCHANG_UPDATE_ALLOW_LOCALHOST: '1'
      }
    }),
    'http://127.0.0.1:7777/beta'
  );
  assert.equal(
    resolveBetaUpdateUrl({ env: {} }),
    'https://qingchang-api.xdr1amcn.workers.dev/api/update/beta'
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

test('stable channel falls back to the R2-compatible secondary source in the same check', async t => {
  const dataDir = await tempDirectory(t);
  const bytes = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(128, 2)]);
  const manifest = manifestFor(bytes, { version: '0.16.0' });
  const calls = [];
  const updater = createAppUpdater({
    currentVersion: '0.15.2',
    userDataDir: dataDir,
    feedUrls: [
      'https://primary.invalid/api/update/stable',
      'https://fallback.invalid/qingchang/latest.json'
    ],
    allowLocalhost: true,
    fetchImpl: async url => {
      calls.push(url);
      if (url.includes('primary.invalid')) return new Response('primary unavailable', { status: 503 });
      return new Response(JSON.stringify(manifest), { status: 200 });
    }
  });
  const status = await updater.checkForUpdates();
  assert.equal(status.phase, 'available');
  assert.equal(status.channel, 'stable');
  assert.equal(status.availableVersion, '0.16.0');
  assert.deepEqual(calls, [
    'https://primary.invalid/api/update/stable',
    'https://fallback.invalid/qingchang/latest.json'
  ]);
});

test('beta channel posts the access code and anonymous ID without a real network request', async t => {
  const dataDir = await tempDirectory(t);
  const bytes = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(96, 3)]);
  const manifest = manifestFor(bytes, { version: '0.17.0-beta.1' });
  const posts = [];
  const updater = createAppUpdater({
    currentVersion: '0.16.1',
    userDataDir: dataDir,
    feedUrls: [],
    betaUrl: 'https://beta.invalid/api/update/beta',
    getChannel: () => 'beta',
    getBetaAccessCode: () => 'TEST-ONLY-CODE',
    getAnonId: () => '0123456789abcdef0123456789abcdef',
    fetchImpl: async (url, init = {}) => {
      posts.push({ url, method: init.method, headers: init.headers, body: JSON.parse(init.body) });
      return new Response(JSON.stringify(manifest), { status: 200 });
    }
  });
  const status = await updater.checkForUpdates();
  assert.equal(status.phase, 'available');
  assert.equal(status.channel, 'beta');
  assert.equal(status.availableVersion, '0.17.0-beta.1');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].url, 'https://beta.invalid/api/update/beta');
  assert.equal(posts[0].method, 'POST');
  assert.equal(posts[0].headers['Content-Type'], 'application/json');
  assert.deepEqual(posts[0].body, {
    code: 'TEST-ONLY-CODE',
    anonId: '0123456789abcdef0123456789abcdef',
    version: '0.16.1'
  });
});

test('beta channel without a code returns guidance without sending a request', async t => {
  const dataDir = await tempDirectory(t);
  let requests = 0;
  const updater = createAppUpdater({
    currentVersion: '0.16.1',
    userDataDir: dataDir,
    feedUrls: [],
    betaUrl: 'https://beta.invalid/api/update/beta',
    getChannel: () => 'beta',
    getBetaAccessCode: () => '',
    fetchImpl: async () => {
      requests += 1;
      return new Response('{}', { status: 200 });
    }
  });
  await assert.rejects(updater.checkForUpdates(), /请先输入群内测码/);
  assert.equal(requests, 0);
  assert.equal(updater.getStatus().phase, 'error');
});

test('beta HTTP 403 returns the server friendly error and switching to stable recovers', async t => {
  const dataDir = await tempDirectory(t);
  const bytes = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(64, 8)]);
  const stableManifest = manifestFor(bytes, { version: '0.16.2' });
  let channel = 'beta';
  let betaPosts = 0;
  const updater = createAppUpdater({
    currentVersion: '0.16.1',
    userDataDir: dataDir,
    feedUrls: ['https://stable.invalid/api/update/stable'],
    betaUrl: 'https://beta.invalid/api/update/beta',
    getChannel: () => channel,
    getBetaAccessCode: () => 'EXPIRED-CODE',
    getAnonId: () => 'fedcba9876543210fedcba9876543210',
    fetchImpl: async (url, init = {}) => {
      if (url.includes('beta.invalid')) {
        betaPosts += 1;
        assert.equal(init.method, 'POST');
        return new Response(JSON.stringify({
          error: '内测码无效或已换期，请在轻场交流群公告查看最新免费内测码'
        }), { status: 403 });
      }
      return new Response(JSON.stringify(stableManifest), { status: 200 });
    }
  });
  await assert.rejects(
    updater.checkForUpdates(),
    /内测码无效或已换期，请在轻场交流群公告查看最新免费内测码/
  );
  assert.equal(updater.getStatus().phase, 'error');
  assert.equal(updater.getStatus().channel, 'beta');
  channel = 'stable';
  const stable = await updater.checkForUpdates();
  assert.equal(stable.phase, 'available');
  assert.equal(stable.channel, 'stable');
  assert.equal(stable.availableVersion, '0.16.2');
  assert.equal(betaPosts, 1);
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
    retryDelayMs: 1,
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
  assert.equal(calls.filter(url => url === manifest.installer.url).length, 6);
  assert.equal(calls.filter(url => url === manifest.installer.mirrors[0]).length, 1);
  assert.ok(statuses.some(status => status.phase === 'downloading' && status.downloadedBytes > 0));
  await updater.downloadUpdate();
  assert.equal(calls.filter(url => url === manifest.installer.mirrors[0]).length, 1, '缓存不应重复下载');
});

test('wrong SHA-256 is rejected and partial files are removed', async t => {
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
      return new Response(bytes, { status: 200 });
    }
  });
  await updater.checkForUpdates();
  await assert.rejects(updater.downloadUpdate(), /校验失败/);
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

async function downloadFixture(t, respond, options = {}, installer = {}) {
  const dataDir = await tempDirectory(t);
  const bytes = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(2048, 23)]);
  const manifest = manifestFor(bytes, { installer: { mirrors: [], ...installer } });
  const feed = 'https://updates.invalid/latest.json';
  const calls = [];
  const statuses = [];
  const updater = createAppUpdater({
    currentVersion: '0.15.2',
    userDataDir: dataDir,
    feedUrls: [feed],
    retryDelayMs: 1,
    onStatus: status => statuses.push(status),
    fetchImpl: async (url, init) => {
      if (url === feed) return Response.json(manifest);
      assert.ok([manifest.installer.url, ...manifest.installer.mirrors].includes(url), url);
      const request = { url, range: init.headers.Range, signal: init.signal };
      calls.push(request);
      return respond(request, bytes, calls.length);
    },
    ...options
  });
  const file = path.join(dataDir, 'updates', 'qingchang-0.16.0-setup.exe');
  const part = `${file}.part`;
  const meta = `${part}.meta.json`;
  const metadata = { version: manifest.version, size: bytes.length, sha256: sha256(bytes) };
  async function seed(contents, overrides = {}) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(part, contents);
    await fs.writeFile(meta, JSON.stringify({ ...metadata, ...overrides }));
  }
  async function assertReady() {
    assert.equal((await updater.downloadUpdate()).phase, 'ready');
    assert.deepEqual(await fs.readFile(file), bytes);
    assert.equal((await verifyInstallerFile(file, manifest.installer)).ok, true);
    assert.deepEqual(await fs.readdir(path.dirname(file)), [path.basename(file)]);
  }
  await updater.checkForUpdates();
  return { updater, bytes, calls, statuses, file, part, meta, metadata, seed, assertReady };
}

function remainingResponse(bytes, start, { status = 206, range, length, body } = {}) {
  return new Response(body || bytes.subarray(start), {
    status,
    headers: {
      'content-range': range ?? `bytes ${start}-${bytes.length - 1}/${bytes.length}`,
      'content-length': String(length ?? bytes.length - start)
    }
  });
}

test('early EOF and idle body both reconnect with the exact persisted offset', async t => {
  for (const kind of ['early EOF', 'idle body']) {
    await t.test(kind, async t => {
      const firstSize = 79;
      const fixture = await downloadFixture(t, (_, bytes, count) => {
        if (count > 1) return remainingResponse(bytes, firstSize);
        return new Response(new ReadableStream({
          start(controller) {
            controller.enqueue(bytes.subarray(0, firstSize));
            if (kind === 'early EOF') controller.close();
          }
        }), { headers: { 'content-length': String(bytes.length) } });
      }, { idleTimeoutMs: 250, maxRetries: 1 });
      await fixture.assertReady();
      assert.deepEqual(fixture.calls.map(call => call.range), [undefined, 'bytes=79-']);
      const retry = fixture.statuses.find(status => status.message.includes('第 1/1 次'));
      assert.equal(retry?.phase, 'downloading');
      assert.equal(retry?.downloadedBytes, firstSize);
      assert.equal(retry?.bytesPerSecond, 0);
    });
  }
});

test('localhost socket loss resumes the verified package using the actual HTTP request', { timeout: 8000 }, async t => {
  const directory = await tempDirectory(t);
  const bytes = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(2048, 23)]);
  const firstSize = 79;
  const ranges = [];
  let interruptedResponse;
  const server = http.createServer((req, res) => {
    if (req.url === '/latest.json') {
      res.end(JSON.stringify(manifestFor(bytes, { installer: { url: '/setup.exe', mirrors: [] } })));
      return;
    }
    ranges.push(req.headers.range);
    if (ranges.length === 1) {
      interruptedResponse = res;
      res.writeHead(200, { 'Content-Length': bytes.length });
      res.write(bytes.subarray(0, firstSize));
      return;
    }
    res.writeHead(206, {
      'Content-Range': `bytes ${firstSize}-${bytes.length - 1}/${bytes.length}`,
      'Content-Length': bytes.length - firstSize
    });
    res.end(bytes.subarray(firstSize));
  });
  t.after(() => {
    server.closeAllConnections();
    return new Promise(resolve => server.close(resolve));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const updater = createAppUpdater({
    currentVersion: '0.15.2',
    userDataDir: directory,
    feedUrls: [`http://127.0.0.1:${server.address().port}/latest.json`],
    allowLocalhost: true,
    idleTimeoutMs: 2500,
    maxRetries: 1,
    retryDelayMs: 1,
    onStatus(status) {
      if (status.downloadedBytes === firstSize && interruptedResponse) {
        interruptedResponse.destroy();
        interruptedResponse = null;
      }
    }
  });
  await updater.checkForUpdates();
  assert.equal((await updater.downloadUpdate()).phase, 'ready');
  assert.deepEqual(ranges, [undefined, 'bytes=79-']);
  assert.deepEqual(await fs.readFile(path.join(directory, 'updates', 'qingchang-0.16.0-setup.exe')), bytes);
});

test('slow continuous download has no default wall-clock limit and honors an explicit one', async t => {
  const slow = (_, bytes) => {
    let start = 0;
    return new Response(new ReadableStream({
      async pull(controller) {
        await new Promise(resolve => setTimeout(resolve, 30));
        controller.enqueue(bytes.subarray(start, start + 400));
        start += 400;
        if (start >= bytes.length) controller.close();
      }
    }, { highWaterMark: 0 }));
  };
  const normal = await downloadFixture(t, slow, { idleTimeoutMs: 750, maxRetries: 0 });
  const start = Date.now();
  await normal.assertReady();
  assert.ok(Date.now() - start >= 150);
  const limited = await downloadFixture(t, slow, { downloadTimeoutMs: 75, idleTimeoutMs: 750, maxRetries: 0 });
  await assert.rejects(limited.updater.downloadUpdate(), /下载更新超时/);
  assert.equal(limited.updater.getStatus().phase, 'error');
});

test('exhausted retries retain both files and actual progress for a later download', async t => {
  const firstSize = 79;
  const f = await downloadFixture(t, (_, bytes, count) => {
    if (count === 1) return new Response(bytes.subarray(0, firstSize));
    if (count < 4) return new Response(null, { status: 503 });
    return remainingResponse(bytes, firstSize);
  }, { maxRetries: 2 });
  await assert.rejects(f.updater.downloadUpdate(), /已保留已下载进度/);
  assert.equal(f.updater.getStatus().phase, 'error');
  assert.equal(f.updater.getStatus().downloadedBytes, firstSize);
  assert.equal(f.updater.getStatus().percent, firstSize / f.bytes.length * 100);
  assert.deepEqual(await fs.readFile(f.part), f.bytes.subarray(0, firstSize));
  assert.deepEqual(JSON.parse(await fs.readFile(f.meta, 'utf8')), f.metadata);
  await f.assertReady();
  assert.deepEqual(f.calls.map(call => call.range), [undefined, 'bytes=79-', 'bytes=79-', 'bytes=79-']);
});

test('a full response to a resume request replaces the previous file', async t => {
  const f = await downloadFixture(t, (_, bytes) => new Response(bytes), { maxRetries: 0 });
  await f.seed(Buffer.alloc(79, 99));
  await f.assertReady();
  assert.deepEqual(f.calls.map(call => call.range), ['bytes=79-']);
  assert.ok(f.statuses.some((s, i) => s.phase === 'downloading' && s.downloadedBytes === 0 &&
    f.statuses[i - 1]?.downloadedBytes === 79));
});

test('unsatisfiable and malformed ranges restart cleanly without appending', async t => {
  const invalid = [
    () => new Response(null, { status: 416 }),
    bytes => remainingResponse(bytes, 79, { range: 'bytes nonsense' }),
    bytes => remainingResponse(bytes, 78),
    bytes => remainingResponse(bytes, 79, { range: `bytes 79-${bytes.length - 2}/${bytes.length}` }),
    bytes => remainingResponse(bytes, 79, { range: `bytes 79-${bytes.length - 1}/${bytes.length + 1}` }),
    bytes => remainingResponse(bytes, 79, { length: bytes.length - 80 })
  ];
  for (const badResponse of invalid) {
    const f = await downloadFixture(t, (_, bytes, count) => count === 1 ? badResponse(bytes) : new Response(bytes),
      { maxRetries: 0 });
    await f.seed(Buffer.alloc(79, 99));
    await f.assertReady();
    assert.deepEqual(f.calls.map(call => call.range), ['bytes=79-', undefined]);
  }
});

test('mirror inherits the original source progress after the retry budget is exhausted', async t => {
  const mirror = 'https://mirror.invalid/setup.exe';
  const f = await downloadFixture(t, ({ url }, bytes, count) => {
    if (url === mirror) return remainingResponse(bytes, 79);
    return count === 1 ? new Response(bytes.subarray(0, 79)) : new Response(null, { status: 503 });
  }, { maxRetries: 1 }, { mirrors: [mirror] });
  await f.assertReady();
  assert.deepEqual(f.calls.map(call => call.range), [undefined, 'bytes=79-', 'bytes=79-']);
  assert.equal(f.calls.at(-1).url, mirror);
  assert.ok(f.statuses.some(s => s.message === '正在切换下载线路' && s.downloadedBytes === 79 && s.bytesPerSecond === 0));
});

test('cancel interrupts a pending backoff and discards the partial and its metadata', { timeout: 3000 }, async t => {
  const f = await downloadFixture(t, (_, bytes) => new Response(bytes.subarray(0, 79)),
    { retryDelayMs: 60_000, maxRetries: 1 });
  const pending = f.updater.downloadUpdate();
  await waitFor(() => f.statuses.some(s => s.message.includes('正在自动续传')));
  assert.equal((await f.updater.cancelDownload()).phase, 'cancelled');
  assert.equal((await pending).downloadedBytes, 0);
  assert.deepEqual(await fs.readdir(path.dirname(f.file)), []);
  assert.equal(f.calls.length, 1);
});

test('resume speed includes only bytes from the current connection', async t => {
  let now = 1000;
  t.mock.method(Date, 'now', () => now);
  const f = await downloadFixture(t, (_, bytes) => remainingResponse(bytes, bytes.length - 5, {
    body: new ReadableStream({
      pull(controller) {
        now += 1000;
        controller.enqueue(bytes.subarray(bytes.length - 5));
        controller.close();
      }
    }, { highWaterMark: 0 })
  }));
  await f.seed(f.bytes.subarray(0, -5));
  await f.assertReady();
  const complete = f.statuses.find(s => s.phase === 'downloading' && s.downloadedBytes === f.bytes.length);
  assert.equal(complete?.bytesPerSecond, 5);
});

test('wrong version, size, checksum, or excessive local length starts from zero', async t => {
  for (const overrides of [{ version: '0.16.1' }, { sha256: '1'.repeat(64) }, { size: 79 }, {}]) {
    const f = await downloadFixture(t, (_, bytes) => new Response(bytes));
    await f.seed(Buffer.alloc(Object.keys(overrides).length ? 79 : f.bytes.length + 1), overrides);
    const old = path.join(path.dirname(f.file), 'qingchang-0.15.9-setup.exe.part');
    await fs.writeFile(old, 'old package');
    await fs.writeFile(`${old}.meta.json`, '{}');
    await f.assertReady();
    assert.deepEqual(f.calls.map(call => call.range), [undefined]);
  }
});

test('a complete retained package is verified before reuse and corrupt data is replaced', async t => {
  const reused = await downloadFixture(t, () => { throw new Error('unexpected download'); });
  await reused.seed(reused.bytes);
  await reused.assertReady();
  assert.equal(reused.calls.length, 0);

  const replaced = await downloadFixture(t, (_, bytes) => new Response(bytes));
  await replaced.seed(Buffer.alloc(replaced.bytes.length, 99));
  await replaced.assertReady();
  assert.deepEqual(replaced.calls.map(call => call.range), [undefined]);
});

test('an oversized response body is rejected and discarded without publishing excess progress', async t => {
  const f = await downloadFixture(t, (_, bytes) => new Response(Buffer.concat([bytes, Buffer.of(1)])));
  await assert.rejects(f.updater.downloadUpdate(), /更新包大小不正确/);
  assert.deepEqual(await fs.readdir(path.dirname(f.file)), []);
  assert.equal(f.updater.getStatus().downloadedBytes, 0);
  assert.ok(f.statuses.every(status => status.downloadedBytes <= f.bytes.length));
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
      const child = new EventEmitter();
      child.unref = () => calls.push('unref');
      setImmediate(() => { calls.push('spawn'); child.emit('spawn'); });
      return child;
    },
    onLaunched: () => calls.push('handoff')
  });
  await updater.checkForUpdates();
  await updater.downloadUpdate();
  const result = await updater.installUpdate();
  assert.equal(calls[0], 'flush');
  assert.deepEqual(calls.slice(2), ['spawn', 'unref', 'handoff']);
  const spawned = calls[1];
  assert.equal(spawned.file, path.join(dataDir, 'updates', 'qingchang-0.16.0-setup.exe'));
  assert.deepEqual(spawned.args.slice(0, INSTALLER_ARGS.length), INSTALLER_ARGS);
  assert.equal(spawned.args.at(-1), '/DIR=C:\\Program Files\\轻场');
  assert.equal(spawned.spawnOptions.detached, true);
  assert.equal(spawned.spawnOptions.stdio, 'ignore');
  assert.equal(spawned.spawnOptions.windowsHide, false);
  assert.ok(spawned.args.includes('/SILENT'));
  assert.ok(spawned.args.includes('/AUTORESTART=1'));
  assert.equal(spawned.args.includes('/VERYSILENT'), false);
  assert.equal(spawned.args.includes('/AUTORESTART'), false, '无值参数只保留给旧安装包兼容');
  assert.equal(result.version, '0.16.0');
  assert.equal(updater.getStatus().phase, 'installing');
});

test('安装器异步启动失败保留窗口与已下载文件，用户可以直接重试', async t => {
  const dataDir = await tempDirectory(t);
  const bytes = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(64, 6)]);
  const manifest = manifestFor(bytes);
  let attempts = 0, exits = 0;
  const updater = createAppUpdater({
    currentVersion: '0.15.2', userDataDir: dataDir, feedUrls: ['https://updates.invalid/latest.json'],
    fetchImpl: async url => new Response(url.endsWith('.json') ? JSON.stringify(manifest) : bytes),
    spawnImpl: () => {
      const child = new EventEmitter();
      child.unref = () => {};
      attempts++;
      setImmediate(() => attempts === 1 ? child.emit('error', new Error('mock denied')) : child.emit('spawn'));
      return child;
    },
    onLaunched: () => exits++
  });
  await updater.checkForUpdates();
  await updater.downloadUpdate();
  await assert.rejects(updater.installUpdate(), /安装程序未能启动/);
  assert.equal(updater.getStatus().phase, 'ready');
  assert.match(updater.getStatus().message, /轻场会保持打开/);
  assert.equal(exits, 0);
  await updater.installUpdate();
  assert.equal(exits, 1);
});

test('background update notices never interrupt recording or live sessions', () => {
  const status = { phase: 'available', availableVersion: '0.16.0' };
  assert.equal(updateUi.shouldAnnounceUpdate(status, {}), true);
  assert.equal(updateUi.shouldAnnounceUpdate(status, { recordingActive: true }), false);
  assert.equal(updateUi.shouldAnnounceUpdate(status, { liveActive: true }), false);
  assert.equal(updateUi.isUpdateAttention({ phase: 'ready' }), true);
  assert.equal(updateUi.isUpdateAttention({ phase: 'idle' }), false);
});

test('renderer update surface auto-opens safely and delays exit for the install notice', () => {
  const app = fsSync.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  const main = fsSync.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  assert.match(app, /kind:'app-update'/);
  assert.match(app, /data-update-chip/);
  assert.match(app, /data-act="open-update-modal"/);
  assert.match(app, /shouldAutoOpenUpdateModal/);
  assert.match(app, /dismissedUpdateVersion/);
  assert.match(app, /INSTALL_WAIT_HINT/);
  assert.match(app, /INSTALLING_HINT/);
  assert.match(app, /data-update-modal-percent/);
  assert.match(main, /setTimeout\(\(\)=>app\.quit\(\),1000\)/);
  assert.doesNotMatch(main, /setTimeout\(\(\)=>app\.quit\(\),80\)/);
});

test('updater and telemetry IPC handlers reject untrusted renderer senders', () => {
  const source = fsSync.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  for (const name of [
    'qingchang:updater-status',
    'qingchang:updater-check',
    'qingchang:updater-download',
    'qingchang:updater-cancel',
    'qingchang:updater-install',
    'qingchang:telemetry-track'
  ]) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(
      source,
      new RegExp(`ipcMain\\.handle\\('${escaped}',[\\s\\S]{0,120}if\\(!senderOk\\(event\\)\\)`),
      `${name} must authenticate the sender`
    );
  }
});
