'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const {
  DEFAULT_TELEMETRY_URL,
  TELEMETRY_ID_FILENAME,
  ALLOWED_EVENTS,
  readOrCreateAnonymousId,
  createTelemetryService
} = require('./telemetry-service');

function tempDirectory(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-telemetry-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

async function localServer(t, handler) {
  const server = http.createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return {
    server,
    url: `http://127.0.0.1:${server.address().port}/api/telemetry`
  };
}

test('anonymous ID is a random persistent 32-character hex value', t => {
  const directory = tempDirectory(t);
  const first = readOrCreateAnonymousId({
    userDataDir: directory,
    randomBytes: () => Buffer.from('00112233445566778899aabbccddeeff', 'hex')
  });
  assert.equal(first.created, true);
  assert.equal(first.anonId, '00112233445566778899aabbccddeeff');
  assert.match(first.anonId, /^[a-f0-9]{32}$/);
  assert.equal(path.basename(first.file), TELEMETRY_ID_FILENAME);
  const second = readOrCreateAnonymousId({
    userDataDir: directory,
    randomBytes: () => Buffer.alloc(16, 0xaa)
  });
  assert.equal(second.created, false);
  assert.equal(second.anonId, first.anonId);
  assert.deepEqual(JSON.parse(fs.readFileSync(first.file, 'utf8')), {
    version: 1,
    anonId: first.anonId
  });
});

test('a blank telemetry endpoint is silent and makes zero requests', async t => {
  assert.equal(DEFAULT_TELEMETRY_URL, '');
  let requests = 0;
  const errors = [];
  const service = createTelemetryService({
    userDataDir: tempDirectory(t),
    env: {},
    fetchImpl: async () => { requests += 1; },
    onError: error => errors.push(error)
  });
  t.after(() => service.dispose());
  assert.deepEqual(await service.track('app_start'), { ok: false, suppressed: true });
  assert.equal(requests, 0);
  assert.deepEqual(errors, []);
});

test('telemetry posts only the whitelisted payload and accepts 204 from a local mock server', async t => {
  const directory = tempDirectory(t);
  const received = [];
  const local = await localServer(t, (request, response) => {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      received.push({
        method: request.method,
        contentType: request.headers['content-type'],
        payload: JSON.parse(body)
      });
      response.writeHead(204);
      response.end();
    });
  });
  const service = createTelemetryService({
    userDataDir: directory,
    env: {
      QINGCHANG_TELEMETRY_URL: local.url,
      QINGCHANG_TELEMETRY_ALLOW_LOCALHOST: '1'
    },
    version: '0.17.0',
    platform: 'win32',
    osRelease: () => '10.0.28000',
    enabled: true,
    channel: 'beta',
    role: '主播',
    throttleMs: 0
  });
  t.after(() => service.dispose());
  assert.deepEqual(await service.track('highlight_scan'), { ok: true, status: 204 });
  assert.equal(received.length, 1);
  assert.equal(received[0].method, 'POST');
  assert.match(received[0].contentType, /^application\/json/);
  assert.deepEqual(Object.keys(received[0].payload).sort(), [
    'anonId', 'channel', 'event', 'os', 'role', 'version'
  ]);
  assert.deepEqual(received[0].payload, {
    anonId: service.getAnonymousId(),
    version: '0.17.0',
    channel: 'beta',
    role: '主播',
    os: 'win32 10.0.28000',
    event: 'highlight_scan'
  });
  assert.match(received[0].payload.anonId, /^[a-f0-9]{32}$/);
  assert.doesNotMatch(JSON.stringify(received[0].payload), /Users|AppData|ledger|password|price|income/i);
  assert.deepEqual(ALLOWED_EVENTS, [
    'app_start',
    'quick_ledger_save',
    'order_settle',
    'rental_settle',
    'recording_start',
    'recording_finish',
    'highlight_scan',
    'highlight_export',
    'diagnostic_export'
  ]);
});

test('environment disable, privacy disable, unknown events and throttling make zero requests', async t => {
  const directory = tempDirectory(t);
  let requests = 0;
  const service = createTelemetryService({
    userDataDir: directory,
    env: { QINGCHANG_TELEMETRY_DISABLED: '1' },
    enabled: true,
    fetchImpl: async () => {
      requests += 1;
      return new Response('{}', { status: 200 });
    }
  });
  assert.equal((await service.track('app_start')).suppressed, true);
  const privacyOff = createTelemetryService({
    userDataDir: directory,
    env: {},
    enabled: false,
    fetchImpl: async () => {
      requests += 1;
      return new Response('{}', { status: 200 });
    }
  });
  assert.equal((await privacyOff.track('app_start')).suppressed, true);
  const unknown = createTelemetryService({
    userDataDir: directory,
    env: {},
    enabled: true,
    fetchImpl: async () => {
      requests += 1;
      return new Response('{}', { status: 200 });
    }
  });
  assert.equal((await unknown.track('password_or_ledger_contents')).suppressed, true);
  assert.equal(requests, 0);
  service.dispose();
  privacyOff.dispose();
  unknown.dispose();
});

test('network failures are swallowed and never interrupt the caller', async t => {
  const directory = tempDirectory(t);
  const local = await localServer(t, request => request.socket.destroy());
  const service = createTelemetryService({
    userDataDir: directory,
    env: {
      QINGCHANG_TELEMETRY_URL: local.url,
      QINGCHANG_TELEMETRY_ALLOW_LOCALHOST: '1'
    },
    enabled: true,
    channel: 'stable',
    role: '打手',
    throttleMs: 0
  });
  t.after(() => service.dispose());
  await assert.doesNotReject(service.track('quick_ledger_save'));
  const result = await service.track('quick_ledger_save');
  assert.equal(result.ok, false);
});

test('telemetry and updater IPC require trusted senders and the preload bridge only exposes enumerations', () => {
  const mainSource = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  const preloadSource = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
  const telemetrySource = fs.readFileSync(path.join(__dirname, 'telemetry-service.js'), 'utf8');
  assert.match(
    mainSource,
    /ipcMain\.handle\('qingchang:telemetry-track',\(event,name\)=>\{\s*if\(!senderOk\(event\)\)/
  );
  assert.match(
    mainSource,
    /ipcMain\.handle\('qingchang:highlight-cut-scan',async\(event,files\)=>\{\s*if\(!senderOk\(event\)\)/
  );
  assert.match(
    mainSource,
    /ipcMain\.handle\('qingchang:highlight-cut-export',async\(event,options=\{\}\)=>\{\s*if\(!senderOk\(event\)\)/
  );
  assert.match(preloadSource, /trackTelemetry:event=>ipcRenderer\.invoke\('qingchang:telemetry-track',event\)/);
  assert.doesNotMatch(telemetrySource, /macAddress|serialNumber|userName|userPath|screenshotData|ledgerContents/);
});
