const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { slimLocales } = require('./scripts/after-pack-slim');

test('安装包只保留简体中文和英文语言包并保留许可证文件', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'qingchang-locales-'));
  try {
    const locales = path.join(root, 'locales');
    await fs.mkdir(locales);
    for (const name of ['zh-CN.pak', 'en-US.pak', 'ja.pak', 'fr.pak', 'de.pak']) await fs.writeFile(path.join(locales, name), name);
    await fs.writeFile(path.join(locales, 'LICENSES.chromium.html'), 'license');
    const result = await slimLocales(root);
    assert.deepEqual(result.kept, ['en-US.pak', 'zh-CN.pak']);
    assert.deepEqual((await fs.readdir(locales)).sort(), ['LICENSES.chromium.html', 'en-US.pak', 'zh-CN.pak']);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
