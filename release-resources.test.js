const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = __dirname;
const configFiles = [
  path.join(root, 'electron-builder.release.yml'),
  path.join(root, 'electron-builder.quick.yml')
];

function extraResources(configFile) {
  const lines = fs.readFileSync(configFile, 'utf8').split(/\r?\n/);
  const start = lines.indexOf('extraResources:');
  assert.notEqual(start, -1, 'release 配置缺少 extraResources');
  const entries = [];
  let current = null;
  for (const line of lines.slice(start + 1)) {
    if (/^[A-Za-z]/.test(line)) break;
    const from = line.match(/^\s+- from:\s*(.+?)\s*$/);
    if (from) {
      current = { from: from[1].replace(/^['"]|['"]$/g, ''), to: '' };
      entries.push(current);
      continue;
    }
    const to = line.match(/^\s+to:\s*(.+?)\s*$/);
    if (current && to) current.to = to[1].replace(/^['"]|['"]$/g, '');
  }
  return entries;
}

function isCovered(resource, entries) {
  return entries.some(({ from, to }) => {
    if (!to) return false;
    if (resource === to) return true;
    const source = path.join(root, from);
    return resource.startsWith(`${to}/`) && (fs.statSync(source, { throwIfNoEntry: false })?.isDirectory() || Boolean(process.env.QINGCHANG_TEST_RESOURCES_DIR));
  });
}

function filePatterns(configFile) {
  const lines = fs.readFileSync(configFile, 'utf8').split(/\r?\n/);
  const start = lines.indexOf('files:');
  assert.notEqual(start, -1, '构建配置缺少 files');
  const patterns = [];
  for (const line of lines.slice(start + 1)) {
    if (/^[A-Za-z]/.test(line)) break;
    const match = line.match(/^\s+-\s*["'](.+?)["']\s*$/);
    if (match) patterns.push(match[1]);
  }
  return patterns;
}

function literalResourceReferences() {
  const found = new Set();
  const files = fs.readdirSync(root)
    .filter(name => /\.(?:c?js|mjs)$/.test(name));
  const pattern = /path\.join\(\s*process\.resourcesPath(?:\s*\|\|\s*['"]['"])?\s*,\s*['"]([^'"]+)['"]/g;
  const dynamicGroups = new Set(['app.asar.unpacked', 'ocr', 'recording']);
  for (const name of files) {
    const source = fs.readFileSync(path.join(root, name), 'utf8');
    for (const match of source.matchAll(pattern)) {
      if (!dynamicGroups.has(match[1])) found.add(match[1]);
    }
  }
  return [...found];
}

test('两种构建配置都打包所有运行资源，并校验模块实际路径', () => {
  const moduleResources = [
    'ocr/RapidOcrOnnx.exe',
    'ocr/models/ch_PP-OCRv3_det_infer.onnx',
    'ocr/models/ch_PP-OCRv3_rec_infer.onnx',
    'ocr/models/ch_ppocr_mobile_v2.0_cls_infer.onnx',
    'ocr/models/ppocr_keys_v1.txt',
    'ocr/licenses/RapidOcrOnnx-LICENSE',
    'ocr/licenses/OpenCV-LICENSE',
    'ocr/licenses/onnxruntime-LICENSE',
    'ocr/licenses/onnxruntime-ThirdPartyNotices.txt',
    'ocr/licenses/PaddleOCR-LICENSE'
  ];
  for (const configFile of configFiles) {
    const entries = extraResources(configFile);

    for (const entry of entries) {
      assert.equal(fs.existsSync(path.join(root, entry.from)) || Boolean(process.env.QINGCHANG_TEST_RESOURCES_DIR && fs.existsSync(path.join(process.env.QINGCHANG_TEST_RESOURCES_DIR, entry.to))), true, `${path.basename(configFile)} 打包来源不存在：${entry.from}`);
      assert.ok(entry.to, `${path.basename(configFile)} 打包来源没有目标路径：${entry.from}`);
    }

    const dynamicResources = [
      'ocr-balance.ps1',
      'ocr-total.ps1',
      'frame-repair-native.ps1',
      'nvidia-vibrance-native.ps1',
      'optimization-native.ps1',
      'recording-native.ps1',
      'shortcut-native.ps1',
      'presentmon/PresentMon.exe',
      'hardware-monitor/QingchangSensors.exe',
      'recording/ffmpeg/ffmpeg.exe',
      'recording/recording-audio.exe',
      'recording/recording-capture.exe',
      'recording/wcap-capture.exe',
      'recording/LICENSE_wcap',
      'recording/SOURCE.md',
      'live-speaker-campplus.onnx',
      'live-vad-model.onnx',
      'app.asar.unpacked/live-speaker-worker.js',
      'app.asar.unpacked/live-speaker-policy.js',
      ...moduleResources
    ];
    const resources = new Set([...dynamicResources, ...literalResourceReferences()]);

    for (const resource of resources) {
      const coveredByExtraResource = isCovered(resource, entries);
      const coveredByAsarUnpack = resource.startsWith('app.asar.unpacked/');
      assert.ok(coveredByExtraResource || coveredByAsarUnpack, `${path.basename(configFile)} 漏打包资源：${resource}`);
    }
  }
});

test('两套构建都排除重复 OCR 和离线大 TTF，并加载语言包瘦身钩子', () => {
  for (const configFile of configFiles) {
    const source = fs.readFileSync(configFile, 'utf8');
    const patterns = filePatterns(configFile);
    assert.ok(patterns.includes('!vendor/ocr/**'), `${path.basename(configFile)} 未排除 asar 内 OCR 副本`);
    assert.ok(patterns.includes('!media/*.ttf'), `${path.basename(configFile)} 未排除离线大 TTF`);
    assert.match(source, /^afterPack:\s*scripts\/after-pack-slim\.js$/m);
  }
});
