const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  DEFAULT_MAX_BACKUPS,
  DEFAULT_MAX_BYTES,
  createAppLogger
} = require('./app-logger');

function temporaryDirectory(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-app-logger-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

test('app logger writes one ISO-timestamped structured line per event', t => {
  const directory = temporaryDirectory(t);
  let now = Date.parse('2026-11-29T06:00:00.000Z');
  const logger = createAppLogger({ directory, now: () => now });
  assert.equal(logger.info('recording', 'start', { phase: 'starting', beep: false }), true);
  now += 1000;
  assert.equal(logger.error('shortcut', 'failed\nretry', { code: 'E_TEST' }), true);
  const lines = fs.readFileSync(logger.logPath, 'utf8').trim().split(/\r?\n/);
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^\[2026-11-29T06:00:00\.000Z\] INFO \[recording\] start \| \{/);
  assert.match(lines[0], /"phase":"starting"/);
  assert.match(lines[1], /^\[2026-11-29T06:00:01\.000Z\] ERROR \[shortcut\] failed retry \| \{/);
});

test('app logger rotates at the byte limit and retains only three recent backups', t => {
  const directory = temporaryDirectory(t);
  let now = Date.parse('2026-11-29T07:00:00.000Z');
  const logger = createAppLogger({
    directory,
    maxBytes: 512,
    maxBackups: DEFAULT_MAX_BACKUPS,
    now: () => {
      now += 1000;
      return now;
    }
  });
  for (let index = 0; index < 30; index += 1) {
    logger.info('rotation', `event-${index}`, { index, payload: 'x'.repeat(120) });
  }
  const names = fs.readdirSync(directory).sort();
  assert.equal(DEFAULT_MAX_BYTES, 2 * 1024 * 1024);
  assert.ok(names.includes('app-runtime.log'));
  assert.ok(names.includes('app-runtime.log.1'));
  assert.ok(names.includes('app-runtime.log.2'));
  assert.ok(names.includes('app-runtime.log.3'));
  assert.equal(names.includes('app-runtime.log.4'), false);
  assert.equal(logger.files().length <= 4, true);
  for (const name of names.filter(item => item.startsWith('app-runtime.log'))) {
    assert.ok(fs.statSync(path.join(directory, name)).size <= 512);
  }
});

test('app logger redacts obvious credentials and image payloads before writing', t => {
  const directory = temporaryDirectory(t);
  const logger = createAppLogger({ directory, now: () => Date.parse('2026-11-29T08:00:00.000Z') });
  logger.error('renderer', 'password=hunter2 token=abc data:image/png;base64,QUJDREVGRw==', {
    password: 'do-not-write',
    nested: { streamKey: 'secret' }
  });
  const content = fs.readFileSync(logger.logPath, 'utf8');
  assert.doesNotMatch(content, /hunter2|do-not-write|secret|QUJDREVGRw/);
  assert.match(content, /password=\[REDACTED\]/);
  assert.match(content, /data:image\/\[REDACTED\]/);
});
