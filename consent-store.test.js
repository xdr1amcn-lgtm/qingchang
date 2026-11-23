const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const store = require('./consent-store');

const meta = {
  version: '2026-11-16',
  effectiveDate: '2026-11-16',
  provider: '凡梦大王',
  wechat: 'XDr1amCN'
};

function tempFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-consent-'));
  return path.join(dir, store.CONSENT_NAME);
}

test('首次启动需要确认，不预置同意', () => {
  const file = tempFile();
  const status = store.status(file, meta);
  assert.equal(status.required, true);
  assert.equal(status.mode, 'first');
  assert.equal(status.acceptedAt, '');
  assert.deepEqual(status.documents, { user: false, privacy: false });
});

test('同意后记录版本、时间和提供者，重启不再要求', () => {
  const file = tempFile();
  store.accept(file, meta, '2026-11-16T01:02:03.000Z');
  const status = store.status(file, meta);
  assert.equal(status.required, false);
  assert.equal(status.mode, 'accepted');
  assert.equal(status.acceptedVersion, '2026-11-16');
  assert.equal(status.acceptedAt, '2026-11-16T01:02:03.000Z');
  assert.equal(status.provider, '凡梦大王');
  assert.equal(status.wechat, 'XDr1amCN');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(raw.agreement.documents.user, true);
  assert.equal(raw.agreement.documents.privacy, true);
});

test('协议版本变化时要求重新确认', () => {
  const file = tempFile();
  store.accept(file, meta, '2026-11-16T01:02:03.000Z');
  const status = store.status(file, { ...meta, version: '2027-01-01' });
  assert.equal(status.required, true);
  assert.equal(status.mode, 'update');
  assert.equal(status.versionChanged, true);
  assert.equal(status.acceptedVersion, '2026-11-16');
});

test('提供者信息变化时要求重新确认', () => {
  const file = tempFile();
  store.accept(file, meta, '2026-11-16T01:02:03.000Z');
  const status = store.status(file, { ...meta, wechat: 'changed' });
  assert.equal(status.required, true);
  assert.equal(status.mode, 'update');
  assert.equal(status.identityChanged, true);
});

test('损坏或缺失文件按首次启动处理', () => {
  const file = tempFile();
  fs.writeFileSync(file, '{bad json', 'utf8');
  assert.equal(store.status(file, meta).mode, 'first');
  fs.rmSync(file);
  assert.equal(store.status(file, meta).mode, 'first');
});

test('带 UTF-8 BOM 的确认文件仍可读取', () => {
  const file = tempFile();
  store.accept(file, meta, '2026-11-16T01:02:03.000Z');
  fs.writeFileSync(file, `\uFEFF${fs.readFileSync(file, 'utf8')}`, 'utf8');
  const status = store.status(file, meta);
  assert.equal(status.mode, 'accepted');
  assert.equal(status.acceptedVersion, '2026-11-16');
});

test('声纹同意可单独授予和撤回，不依赖基础协议状态', () => {
  const file = tempFile();
  assert.equal(store.feature(file, 'voiceprint').granted, false);
  store.setFeature(file, 'voiceprint', true, meta, '2026-11-16T02:00:00.000Z');
  assert.equal(store.feature(file, 'voiceprint').granted, true);
  assert.equal(store.feature(file, 'voiceprint').at, '2026-11-16T02:00:00.000Z');
  assert.equal(store.status(file, meta).required, true, '基础协议仍未同意');
  store.setFeature(file, 'voiceprint', false, meta, '2026-11-16T03:00:00.000Z');
  assert.equal(store.feature(file, 'voiceprint').granted, false);
  assert.equal(store.feature(file, 'voiceprint').withdrawnAt, '2026-11-16T03:00:00.000Z');
});

test('截图与麦克风首次说明分别记录', () => {
  const file = tempFile();
  assert.equal(store.notice(file, 'screenshot'), '');
  store.acknowledgeNotice(file, 'screenshot', '2026-11-16T04:00:00.000Z');
  assert.equal(store.notice(file, 'screenshot'), '2026-11-16T04:00:00.000Z');
  assert.equal(store.notice(file, 'microphone'), '');
  assert.throws(() => store.notice(file, 'camera'), /使用说明类型无效/);
});

test('不同数据目录的确认状态互不复用', () => {
  const first = tempFile();
  const second = tempFile();
  store.accept(first, meta, '2026-11-16T01:02:03.000Z');
  assert.equal(store.status(first, meta).required, false);
  assert.equal(store.status(second, meta).required, true);
});
