(function attachTitleFonts(root, factory) {
  const catalog = factory();
  if (typeof module === 'object' && module.exports) module.exports = catalog;
  root.QingchangTitleFonts = catalog;
})(typeof globalThis === 'object' ? globalThis : this, function createTitleFontCatalog() {
  const QIAOMU_MIRRORS = Object.freeze([
    { name: 'jsDelivr', prefix: 'https://cdn.jsdelivr.net/gh/joeseesun/qiaomu-cover-fonts@1.0.0/fonts/' },
    { name: 'Fastly jsDelivr', prefix: 'https://fastly.jsdelivr.net/gh/joeseesun/qiaomu-cover-fonts@1.0.0/fonts/' },
    { name: 'Gcore jsDelivr', prefix: 'https://gcore.jsdelivr.net/gh/joeseesun/qiaomu-cover-fonts@1.0.0/fonts/' }
  ]);
  const LICENSE_ROOT = 'https://raw.githubusercontent.com/joeseesun/qiaomu-cover-fonts/1.0.0/licenses/';
  const fontCatalogVersion = 2;

  function githubSources(repo, ref, filePath) {
    return Object.freeze([
      Object.freeze({ name: 'jsDelivr', url: `https://cdn.jsdelivr.net/gh/${repo}@${ref}/${filePath}` }),
      Object.freeze({ name: 'Fastly jsDelivr', url: `https://fastly.jsdelivr.net/gh/${repo}@${ref}/${filePath}` }),
      Object.freeze({ name: 'GitHub raw', url: `https://raw.githubusercontent.com/${repo}/${ref}/${filePath}` })
    ]);
  }

  function remoteFont(input) {
    const sources = input.sources || QIAOMU_MIRRORS.map(mirror => ({
      name: mirror.name,
      url: `${mirror.prefix}${input.file}`
    }));
    return Object.freeze({
      ...input,
      builtIn: false,
      license: 'SIL OFL 1.1',
      sizeBytes: Number(input.sizeBytes),
      sha256: input.sha256.toLowerCase(),
      sources: Object.freeze(sources.map(source => Object.freeze({ ...source }))),
      licenseUrl: input.licenseUrl || `${LICENSE_ROOT}${input.licenseFile}`
    });
  }

  const all = Object.freeze([
    Object.freeze({
      id: 'smiley-sans',
      index: 0,
      name: '得意黑',
      nameLabel: '得意黑 · 窄斜体',
      style: '窄斜体',
      family: 'Qingchang Smiley Sans',
      cssFamily: '"Qingchang Smiley Sans"',
      file: 'SmileySans.woff2',
      extension: 'woff2',
      builtIn: true,
      license: 'SIL OFL 1.1',
      sizeBytes: 1361268,
      sha256: '4895e7a5b72753b7d4bf090581fbc4375e0ec53484944f369a584588f1eeaf08',
      sources: Object.freeze([]),
      licenseUrl: 'https://github.com/atelier-anchor/smiley-sans/blob/main/LICENSE',
      upstream: 'https://github.com/atelier-anchor/smiley-sans'
    }),
    remoteFont({
      id: 'douyin-sans',
      index: 1,
      name: '抖音美好体',
      nameLabel: '抖音美好体 · 几何黑体',
      style: '几何黑体',
      family: 'Qingchang Douyin Sans',
      cssFamily: '"Qingchang Douyin Sans"',
      file: 'douyin.ttf',
      extension: 'ttf',
      licenseFile: 'douyin.txt',
      sizeBytes: 1919404,
      sha256: 'fbecfacdfac33982774e301073a8d357a09c698cd3134bb6ddec0f5bfc268fa1',
      upstream: 'https://github.com/bytedance/fonts'
    }),
    remoteFont({
      id: 'noto-sans-sc-bold',
      index: 2,
      name: '思源黑体 Bold',
      nameLabel: '思源黑体 Bold · 标准粗黑',
      style: '标准粗黑',
      family: 'Qingchang Noto Sans SC',
      cssFamily: '"Qingchang Noto Sans SC"',
      file: 'notosans-bold.woff2',
      extension: 'woff2',
      licenseFile: 'notosans-bold.txt',
      sizeBytes: 1294524,
      sha256: '0e7e551d15e71a354679130765b7d45d4225a1eb46a995f08ad1c101d9ff3ad3',
      upstream: 'https://github.com/notofonts/noto-cjk'
    }),
    remoteFont({
      id: 'glow-sans-bold',
      index: 3,
      name: '未来荧黑 Bold',
      nameLabel: '未来荧黑 Bold · 科技黑体',
      style: '科技黑体',
      family: 'Qingchang Glow Sans',
      cssFamily: '"Qingchang Glow Sans"',
      file: 'glow.woff2',
      extension: 'woff2',
      licenseFile: 'glow.txt',
      sizeBytes: 1826500,
      sha256: 'c12d4668a33019c757a9ec2c6d7fc43629189a8d5e8636d9bb38c3936020684c',
      upstream: 'https://github.com/welai/glow-sans'
    }),
    remoteFont({
      id: 'jiangcheng-round',
      index: 4,
      name: '江城圆体',
      nameLabel: '江城圆体 · 粗圆黑体',
      style: '粗圆黑体',
      family: 'Qingchang Jiangcheng Round',
      cssFamily: '"Qingchang Jiangcheng Round"',
      file: 'jiangcheng.woff2',
      extension: 'woff2',
      licenseFile: 'jiangcheng.txt',
      sizeBytes: 1565164,
      sha256: '0be9728fe58f3c69ad93a2a952ab0e78089873f06ebe80110b67664ffa22cbdc',
      upstream: 'https://github.com/Zh-yy/Jiangcheng-Round'
    }),
    remoteFont({
      id: 'zcool-huangyou',
      index: 5,
      name: '站酷庆科黄油体',
      nameLabel: '站酷庆科黄油体 · 圆润标题',
      style: '圆润标题',
      family: 'Qingchang ZCOOL HuangYou',
      cssFamily: '"Qingchang ZCOOL HuangYou"',
      file: 'huangyou.woff2',
      extension: 'woff2',
      licenseFile: 'huangyou.txt',
      sizeBytes: 1742972,
      sha256: 'a15d7e72cd7ad20b67ecf6adf46d08bab5764ea700ec8fae7cc29055e9cb9fbc',
      upstream: 'https://www.zcool.com.cn/special/zcoolfonts/'
    }),
    remoteFont({
      id: 'noto-serif-sc-bold',
      index: 6,
      name: '思源宋体 Bold',
      nameLabel: '思源宋体 Bold · 锐利宋体',
      style: '锐利宋体',
      family: 'Qingchang Noto Serif SC',
      cssFamily: '"Qingchang Noto Serif SC"',
      file: 'notoserif-bold.woff2',
      extension: 'woff2',
      licenseFile: 'notoserif-bold.txt',
      sizeBytes: 1715756,
      sha256: 'd08e531b6e2476d6a68307f6b0c0144da650491889cf814679c34d2f9fd168c5',
      upstream: 'https://github.com/notofonts/noto-cjk'
    }),
    remoteFont({
      id: 'dela-gothic-one',
      index: 7,
      name: '德拉黑体',
      nameLabel: '德拉黑体 · 重装粗黑',
      style: '重装粗黑',
      family: 'Qingchang Dela Gothic One',
      cssFamily: '"Qingchang Dela Gothic One"',
      file: 'DelaGothicOne-Regular.ttf',
      extension: 'ttf',
      sizeBytes: 5469244,
      sha256: 'f73c81ed56ca9d07b796228f7f0f7e8f0117b64dcb54da7246f1001ace5c6d19',
      sources: githubSources(
        'syakuzen/DelaGothic',
        'da8b03e57a8977132b3d0358c48c8463374c74ab',
        'fonts/ttf/DelaGothicOne-Regular.ttf'
      ),
      licenseUrl: 'https://raw.githubusercontent.com/syakuzen/DelaGothic/da8b03e57a8977132b3d0358c48c8463374c74ab/OFL.txt',
      upstream: 'https://github.com/syakuzen/DelaGothic'
    }),
    remoteFont({
      id: 'swei-triangle-sans-bold',
      index: 8,
      name: '狮尾三角黑 Bold',
      nameLabel: '狮尾三角黑 Bold · 装甲切割',
      style: '装甲切割',
      family: 'Qingchang Swei Triangle Sans',
      cssFamily: '"Qingchang Swei Triangle Sans"',
      file: 'Swei3TSansCJKsc-Bold.woff2',
      extension: 'woff2',
      sizeBytes: 5440400,
      sha256: '7569aca4629130bd69b3dec57955fa76dbb5620cb5e4e76f6c50a580064590c7',
      sources: githubSources(
        'max32002/swei-3t-sans',
        '420d2154507ae0562cbbb0464642f8891fdc9337',
        'WebFont/CJK%20SC/Swei3TSansCJKsc-Bold.woff2'
      ),
      licenseUrl: 'https://raw.githubusercontent.com/max32002/swei-3t-sans/420d2154507ae0562cbbb0464642f8891fdc9337/SIL_Open_Font_License_1.1.txt',
      upstream: 'https://github.com/max32002/swei-3t-sans'
    }),
    remoteFont({
      id: 'mantou-sans',
      index: 9,
      name: '馒头黑体',
      nameLabel: '馒头黑体 · 超粗扁黑',
      style: '超粗扁黑',
      family: 'Qingchang Mantou Sans',
      cssFamily: '"Qingchang Mantou Sans"',
      file: 'MantouSans-Regular.ttf',
      extension: 'ttf',
      sizeBytes: 2747592,
      sha256: '9ffe52b861b1b5f175c4aadf25dfcb95aff949e956f658b3072b1e2c6ff714bc',
      sources: githubSources(
        'mant0u0/MantouSans',
        '826e7a941f3b722033bad786db364287dee55780',
        'Font/MantouSans-Regular.ttf'
      ),
      licenseUrl: 'https://raw.githubusercontent.com/mant0u0/MantouSans/826e7a941f3b722033bad786db364287dee55780/OFL.txt',
      upstream: 'https://github.com/mant0u0/MantouSans'
    })
  ]);

  const byId = new Map(all.map(font => [font.id, font]));
  const legacyIndexMaps = Object.freeze({
    0: Object.freeze([0, 2, 6, 0, 0, 0, 0, 2, 2, 0]),
    1: Object.freeze([0, 1, 2, 3, 4, 5, 0, 6, 0, 0])
  });
  const legacyIndexMap = legacyIndexMaps[1];

  function fontAt(index) {
    return Number.isInteger(Number(index)) ? all[Number(index)] || null : null;
  }

  function fontById(id) {
    return byId.get(String(id || '')) || null;
  }

  function migrateIndex(index, version) {
    const value = Number(index);
    const sourceVersion = Math.max(0, Math.floor(Number(version) || 0));
    if (sourceVersion >= fontCatalogVersion) return fontAt(value) ? value : 0;
    const map = legacyIndexMaps[Math.min(sourceVersion, fontCatalogVersion - 1)] || legacyIndexMaps[0];
    if (!Number.isInteger(value) || value < 0 || value >= map.length) return 0;
    return map[value];
  }

  function indexForReference(value, version) {
    if (typeof value === 'number' || /^\d+$/.test(String(value ?? '').trim())) {
      return migrateIndex(Number(value), version);
    }
    const text = String(value ?? '').trim().toLowerCase();
    if (!text) return 0;
    const match = all.find(font => [font.id, font.name, font.nameLabel, font.family]
      .some(candidate => candidate.toLowerCase() === text));
    if (match) return match.index;
    if (/微软雅黑|microsoft\s*yahei|黑体|simhei/.test(text)) return 2;
    if (/马善政|ma\s*shan|霞鹜文楷|lxgw\s*wenkai|站酷快乐体|zcool\s*kuai|楷体|kaiti/.test(text)) return 0;
    return 0;
  }

  return Object.freeze({
    fontCatalogVersion,
    all,
    legacyIndexMap,
    legacyIndexMaps,
    fontAt,
    fontById,
    migrateIndex,
    indexForReference
  });
});
