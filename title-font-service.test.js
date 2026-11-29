const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createTitleFontService, verifyFontBuffer } = require('./title-font-service');

function fixtureFont(bytes) {
  return {
    id: 'fixture-font',
    index: 1,
    name: '测试字体',
    family: 'Fixture Font',
    extension: 'woff2',
    builtIn: false,
    sizeBytes: bytes.length,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    sources: [{ name: '主源', url: 'https://example.test/font.woff2' }, { name: '备用源', url: 'https://example.test/backup.woff2' }],
    licenseUrl: 'https://example.test/OFL.txt',
    upstream: 'https://example.test/font'
  };
}

test('字体字节必须同时通过魔数、大小和 SHA-256 校验', () => {
  const bytes = Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(60, 1)]);
  const font = fixtureFont(bytes);
  assert.deepEqual(verifyFontBuffer(font, bytes), { bytes: bytes.length, sha256: font.sha256 });
  assert.throws(() => verifyFontBuffer(font, Buffer.concat([Buffer.from('<htm'), bytes.subarray(4)])), /不是有效的字体/);
  assert.throws(() => verifyFontBuffer(font, Buffer.from('<html></html>')), /大小不正确/);
});

test('校验失败不会落正式字体，也不会遗留 .part 文件', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'qingchang-font-invalid-'));
  try {
    const valid = Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(60, 2)]);
    const font = fixtureFont(valid);
    const service = createTitleFontService({ root, fonts: [font] });
    await assert.rejects(service.installBytes(font.id, Buffer.from(valid).fill(3, 4)), /SHA-256/);
    assert.deepEqual(await fs.readdir(root), []);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('合法字体原子落盘、可读取，并保存 OFL-1.1 许可文件', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'qingchang-font-valid-'));
  try {
    const bytes = Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(60, 4)]);
    const font = fixtureFont(bytes);
    const service = createTitleFontService({ root, fonts: [font], requestText: async () => 'SIL OPEN FONT LICENSE Version 1.1\nCopyright Fixture' });
    const result = await service.installBytes(font.id, bytes);
    assert.equal(result.verified, true);
    assert.deepEqual(await service.read(font.id), bytes);
    assert.match(await fs.readFile(path.join(root, 'OFL-1.1.txt'), 'utf8'), /SIL OPEN FONT LICENSE Version 1\.1/);
    assert.match(await fs.readFile(path.join(root, 'LICENSES', `${font.id}-OFL-1.1.txt`), 'utf8'), /Font: 测试字体/);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('下载主源失败会清理临时文件并自动回退到备用源', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'qingchang-font-fallback-'));
  try {
    const bytes = Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(60, 5)]);
    const font = fixtureFont(bytes);
    let attempts = 0;
    const service = createTitleFontService({
      root,
      fonts: [font],
      requestText: async () => 'SIL OPEN FONT LICENSE Version 1.1\nCopyright Fixture',
      requestFont: async (_font, source, part, { onProgress }) => {
        attempts++;
        await fs.writeFile(part, attempts === 1 ? Buffer.from('broken') : bytes);
        onProgress({ receivedBytes: bytes.length, totalBytes: bytes.length });
        return { source, bytes: bytes.length, sha256: font.sha256 };
      }
    });
    const result = await service.download(font.id, {
      onProgress: value => {
        if (value.completed) assert.equal(value.source, '备用源');
      }
    });
    assert.equal(result.source, '备用源');
    assert.equal(attempts, 2);
    assert.deepEqual(await service.read(font.id), bytes);
    const entries = await fs.readdir(root);
    assert.equal(entries.some(name => name.endsWith('.part')), false);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
