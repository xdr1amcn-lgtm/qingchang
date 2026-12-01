const { nativeResource } = require('./test-support/native-resources');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { RAPID_FILES, parseRapidOutput, expandBox, amountMatches, rapidArguments } = require('./ocr-engine');
const Q = require('./quick-ledger');

const sampleOutput = `
ScaleParam(sw:2660,sh:1540,dw:1120,dh:640,0.421053,0.415584)
TextBox[0](+padding)[score(0.9),[x: 1270, y: 520], [x: 1390, y: 514], [x: 1392, y: 548], [x: 1271, y: 553]]
TextBox[1](+padding)[score(0.9),[x: 1268, y: 560], [x: 1391, y: 560], [x: 1391, y: 601], [x: 1268, y: 601]]
textLine[0](总资产<？)
textLine[1](319.2M)
`;

test('RapidOCR 输出保留文字框并把 padding 还原到原图坐标', () => {
  const result = parseRapidOutput(sampleOutput);
  assert.equal(result.width, 2560);
  assert.equal(result.height, 1440);
  assert.equal(result.lines.length, 2);
  assert.deepEqual(result.lines[0], {
    text: '总资产<？',
    x: 1220,
    y: 464,
    width: 122,
    height: 39,
    words: [{ text: '总资产<？', x: 1220, y: 464, width: 122, height: 39 }]
  });
  const parsed = Q.parseTotalAsset(result);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.value, 319200000);
  assert.deepEqual(parsed.box, { x: 1218, y: 510, width: 123, height: 41 });
});

test('金额复核框四周留出固定字形边距并限制在原图内', () => {
  assert.deepEqual(expandBox({ x: 100, y: 80, width: 60, height: 20 }, 640, 360), {
    x: 93,
    y: 71,
    width: 74,
    height: 38
  });
  assert.deepEqual(expandBox({ x: 0, y: 0, width: 40, height: 20 }, 100, 60), {
    x: 0,
    y: 0,
    width: 47,
    height: 29
  });
});

test('内置 OCR 使用相对路径参数，避开中文绝对路径兼容问题', () => {
  const args = rapidArguments('capture.png');
  assert.deepEqual(args.slice(0, 2), ['--models', 'models']);
  assert.equal(args[args.indexOf('--image') + 1], 'capture.png');
  assert.equal(args.includes('D:\\AI\\opencode\\轻场-软件'), false);
});

test('二次识别出现点号歧义时，只有候选值与整图读数一致才确认', () => {
  const first = { ok: true, value: 6930000 };
  const ambiguous = {
    ok: false,
    candidates: [{ value: 6930 }, { value: 6930000 }]
  };
  assert.equal(amountMatches(first, { ok: true, value: 6930000 }), true);
  assert.equal(amountMatches(first, ambiguous), true);
  assert.equal(amountMatches(first, { candidates: [{ value: 6930 }] }), false);
  assert.equal(amountMatches({ ok: false, value: 6930000 }, ambiguous), false);
});

test('内置 OCR 程序、模型和许可证随仓库存在且哈希稳定', () => {
  const root = nativeResource('ocr');
  const hashes = {
    [RAPID_FILES.executable]: '796a45c6ed56e7baf32e5525561c9ec3b9d66a9a81319716593a9d2762023eb8',
    [`models/${RAPID_FILES.det}`]: '3439588c030faea393a54515f51e983d8e155b19a2e8aba7891934c1cf0de526',
    [`models/${RAPID_FILES.rec}`]: '897a3ededb38fee0dae2c1ccee38241f37df202c9509e3abca02e9217c5ee615',
    [`models/${RAPID_FILES.cls}`]: 'e47acedf663230f8863ff1ab0e64dd2d82b838fceb5957146dab185a89d6215c',
    [`models/${RAPID_FILES.keys}`]: '28b2362ad4ab2dc38769aa72feb535e3a9ddb3fd2a7585a05920e6393b1dc7f7'
  };
  for (const [relative, expected] of Object.entries(hashes)) {
    const file = path.join(root, relative);
    assert.equal(fs.existsSync(file), true, relative);
    const actual = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    assert.equal(actual, expected, relative);
  }
  for (const license of ['RapidOcrOnnx-LICENSE', 'OpenCV-LICENSE', 'onnxruntime-LICENSE', 'onnxruntime-ThirdPartyNotices.txt', 'PaddleOCR-LICENSE']) {
    assert.equal(fs.existsSync(path.join(root, 'licenses', license)), true, license);
  }
});
