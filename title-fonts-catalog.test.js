const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const catalog = require('./title-fonts-catalog');

test('标题字体目录固定为 1 款内置和 9 款 OFL 按需字体', () => {
  assert.equal(catalog.fontCatalogVersion, 2);
  assert.equal(catalog.all.length, 10);
  assert.equal(catalog.all.filter(font => font.builtIn).length, 1);
  assert.equal(catalog.all.filter(font => !font.builtIn).length, 9);
  for (const font of catalog.all) {
    assert.equal(font.license, 'SIL OFL 1.1');
    assert.match(font.sha256, /^[0-9a-f]{64}$/);
    assert.ok(font.sizeBytes > 0);
    if (!font.builtIn) {
      assert.equal(font.sources.length, 3);
      assert.equal(new Set(font.sources.map(source => source.name)).size, 3);
      assert.match(font.licenseUrl, /^https:\/\/raw\.githubusercontent\.com\//);
      assert.ok(font.sources.every(source => /^https:\/\//.test(source.url)));
      assert.ok(font.sources.every(source => !source.url.includes('/main/') && !source.url.includes('/master/')));
    }
  }
});

test('目录保留主力字体并新增三款硬朗战斗风字体', () => {
  const byName = new Map(catalog.all.map(font => [font.name, font]));
  for (const name of ['得意黑', '抖音美好体', '思源黑体 Bold', '未来荧黑 Bold', '站酷庆科黄油体', '思源宋体 Bold']) {
    assert.ok(byName.has(name), `${name} should remain`);
  }
  assert.equal(['江城圆体', '站酷快乐体'].filter(name => byName.has(name)).length, 1);
  assert.equal(byName.get('江城圆体').style, '粗圆黑体');
  for (const name of ['马善政毛笔楷书', '霞鹜文楷 Bold', '站酷快乐体']) {
    assert.equal(byName.has(name), false, `${name} should be removed`);
  }
  assert.deepEqual(
    catalog.all.slice(-3).map(font => [font.name, font.style]),
    [['德拉黑体', '重装粗黑'], ['狮尾三角黑 Bold', '装甲切割'], ['馒头黑体', '超粗扁黑']]
  );
  assert.equal(byName.get('得意黑').style, '窄斜体');
  assert.equal(byName.get('抖音美好体').style, '几何黑体');
  assert.equal(byName.get('思源黑体 Bold').style, '标准粗黑');
  assert.equal(byName.get('江城圆体').style, '粗圆黑体');
  assert.equal(byName.get('站酷庆科黄油体').style, '圆润标题');
  assert.equal(byName.get('思源宋体 Bold').style, '锐利宋体');
});

test('新增硬朗字体使用固定提交、三公共源和真实 SHA-256', () => {
  const expected = [
    ['dela-gothic-one', 5469244, 'f73c81ed56ca9d07b796228f7f0f7e8f0117b64dcb54da7246f1001ace5c6d19'],
    ['swei-triangle-sans-bold', 5440400, '7569aca4629130bd69b3dec57955fa76dbb5620cb5e4e76f6c50a580064590c7'],
    ['mantou-sans', 2747592, '9ffe52b861b1b5f175c4aadf25dfcb95aff949e956f658b3072b1e2c6ff714bc']
  ];
  for (const [id, sizeBytes, sha256] of expected) {
    const font = catalog.fontById(id);
    assert.ok(font);
    assert.equal(font.sizeBytes, sizeBytes);
    assert.equal(font.sha256, sha256);
    assert.ok(font.sizeBytes <= 15 * 1024 * 1024);
    assert.equal(font.sources.length, 3);
    assert.equal(font.sources.filter(source => source.name === 'GitHub raw').length, 1);
  }
});

test('内置得意黑文件大小和 SHA-256 与目录完全一致', () => {
  const font = catalog.all[0];
  const bytes = fs.readFileSync(path.join(__dirname, 'media', font.file));
  assert.equal(bytes.length, font.sizeBytes);
  assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), font.sha256);
  assert.equal(bytes.subarray(0, 4).toString('ascii'), 'wOF2');
});

test('旧字体索引和旧系统字体名称会无感迁移到免费商用字体', () => {
  assert.deepEqual(Array.from(catalog.legacyIndexMaps[0]), [0, 2, 6, 0, 0, 0, 0, 2, 2, 0]);
  assert.deepEqual(Array.from(catalog.legacyIndexMap), [0, 1, 2, 3, 4, 5, 0, 6, 0, 0]);
  assert.equal(catalog.indexForReference(0, 0), 0);
  assert.equal(catalog.indexForReference(1, 0), 2);
  assert.equal(catalog.indexForReference(2, 0), 6);
  assert.equal(catalog.indexForReference(7, 0), 2);
  assert.equal(catalog.indexForReference(8, 0), 2);
  assert.equal(catalog.indexForReference(9, 0), 0);
  assert.equal(catalog.indexForReference(7, 1), 6);
  assert.equal(catalog.indexForReference(8, 1), 0);
  assert.equal(catalog.indexForReference(9, 1), 0);
  assert.equal(catalog.indexForReference('微软雅黑 (Microsoft YaHei)', 1), 2);
  assert.equal(catalog.indexForReference('黑体 (SimHei)', 1), 2);
  assert.equal(catalog.indexForReference('楷体 (KaiTi)', 1), 0);
  assert.equal(catalog.indexForReference('马善政毛笔楷书 · 霸气题字', 1), 0);
  assert.equal(catalog.indexForReference('霞鹜文楷 Bold · 温润粗楷', 1), 0);
  assert.equal(catalog.indexForReference(99, 1), 0);
});

test('ensureTitleSettings 同时迁移全局字体和局部字体且不会重复迁移', () => {
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'title-fonts-catalog.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'title-editor.js'), 'utf8'), sandbox);
  const ensure = vm.runInContext('ensureTitleSettings', sandbox);
  const title = { text: '测试', font: 7, fontCatalogVersion: 1, charStyles: [{ font: 8 }, { font: 9 }], colors: [] };
  ensure(title);
  assert.equal(title.font, 6);
  assert.equal(title.charStyles[0].font, 0);
  assert.equal(title.charStyles[1].font, 0);
  assert.equal(title.fontCatalogVersion, 2);
  title.font = 5;
  title.charStyles[0].font = 6;
  ensure(title);
  assert.equal(title.font, 5);
  assert.equal(title.charStyles[0].font, 6);
});

test('标题编辑器源码已清除高风险系统字体和旧丑字', () => {
  const source = fs.readFileSync(path.join(__dirname, 'title-editor.js'), 'utf8');
  assert.doesNotMatch(source, /Microsoft YaHei|SimHei|\bKaiTi\b|龙藏|志莽|刘建毛草|马善政|霞鹜文楷/);
  assert.match(source, /SIL OFL 1\.1/);
});
