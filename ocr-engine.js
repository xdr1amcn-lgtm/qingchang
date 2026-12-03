'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const RAPID_VERSION = '1.2.2';
const RAPID_PADDING = 50;
const RAPID_FILES = Object.freeze({
  executable: 'RapidOcrOnnx.exe',
  det: 'ch_PP-OCRv3_det_infer.onnx',
  cls: 'ch_ppocr_mobile_v2.0_cls_infer.onnx',
  rec: 'ch_PP-OCRv3_rec_infer.onnx',
  keys: 'ppocr_keys_v1.txt'
});

function finite(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function parseScale(stdout) {
  const match = String(stdout).match(/ScaleParam\(\s*sw:\s*(\d+)\s*,\s*sh:\s*(\d+)/i);
  return match ? { width: Number(match[1]), height: Number(match[2]) } : null;
}

function parseTextBoxes(stdout, padding) {
  const boxes = new Map();
  for (const line of String(stdout).split(/\r?\n/)) {
    const indexMatch = line.match(/^TextBox\[(\d+)\]/);
    if (!indexMatch) continue;
    const points = [...line.matchAll(/\[x:\s*(-?\d+(?:\.\d+)?),\s*y:\s*(-?\d+(?:\.\d+)?)\]/g)]
      .map(match => ({ x: Number(match[1]), y: Number(match[2]) }));
    if (!points.length) continue;
    const padded = line.includes('(+padding)');
    const rawMinX = Math.min(...points.map(point => point.x));
    const rawMinY = Math.min(...points.map(point => point.y));
    const rawMaxX = Math.max(...points.map(point => point.x));
    const rawMaxY = Math.max(...points.map(point => point.y));
    const offset = padded ? padding : 0;
    boxes.set(Number(indexMatch[1]), {
      x: rawMinX - offset,
      y: rawMinY - offset,
      width: Math.max(1, rawMaxX - rawMinX),
      height: Math.max(1, rawMaxY - rawMinY)
    });
  }
  return boxes;
}

function parseRapidOutput(stdout, { width = 0, height = 0, padding = RAPID_PADDING } = {}) {
  const boxes = parseTextBoxes(stdout, padding);
  const texts = new Map();
  for (const line of String(stdout).split(/\r?\n/)) {
    const match = line.match(/^textLine\[(\d+)\]\((.*)\)$/);
    if (match) texts.set(Number(match[1]), match[2]);
  }
  const scale = parseScale(stdout);
  const resolvedWidth = Math.max(0, Math.round(finite(width > 0 ? width : scale?.width - padding * 2, 0)));
  const resolvedHeight = Math.max(0, Math.round(finite(height > 0 ? height : scale?.height - padding * 2, 0)));
  const lines = [];
  for (const [index, text] of texts) {
    if (!String(text).trim()) continue;
    const box = boxes.get(index);
    if (!box) continue;
    const x = Math.max(0, Math.min(resolvedWidth || Infinity, box.x));
    const y = Math.max(0, Math.min(resolvedHeight || Infinity, box.y));
    lines.push({
      text,
      x,
      y,
      width: box.width,
      height: box.height,
      words: [{ text, x, y, width: box.width, height: box.height }]
    });
  }
  lines.sort((a, b) => a.y - b.y || a.x - b.x);
  return { width: resolvedWidth, height: resolvedHeight, source: 'rapidocr', lines };
}

function expandBox(box, imageWidth, imageHeight, { horizontal = 0.35, vertical = 0.45 } = {}) {
  if (!box || !imageWidth || !imageHeight) return null;
  const lineHeight = Math.max(8, finite(box.height, 24));
  const left = Math.max(0, Math.floor(finite(box.x) - lineHeight * horizontal));
  const top = Math.max(0, Math.floor(finite(box.y) - lineHeight * vertical));
  const right = Math.min(imageWidth, Math.ceil(finite(box.x) + finite(box.width, lineHeight) + lineHeight * horizontal));
  const bottom = Math.min(imageHeight, Math.ceil(finite(box.y) + lineHeight + lineHeight * vertical));
  if (right <= left || bottom <= top) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function amountMatches(first, second) {
  if (!first?.ok) return false;
  const expected = Number(first.value);
  if (!Number.isFinite(expected)) return false;
  const matches = value => {
    const actual = Number(value);
    return Number.isFinite(actual) && Math.abs(expected - actual) <= Math.max(1, Math.abs(expected) * 1e-9);
  };
  if (second?.ok && matches(second.value)) return true;
  return Array.isArray(second?.candidates) && second.candidates.some(candidate => matches(candidate?.value));
}

function rapidArguments(imageName) {
  return [
    '--models', 'models',
    '--det', RAPID_FILES.det,
    '--cls', RAPID_FILES.cls,
    '--rec', RAPID_FILES.rec,
    '--keys', RAPID_FILES.keys,
    '--image', imageName,
    '--numThread', '4',
    '--padding', String(RAPID_PADDING),
    '--maxSideLen', '1024',
    '--boxScoreThresh', '0.5',
    '--boxThresh', '0.3',
    '--unClipRatio', '1.6',
    '--doAngle', '1',
    '--mostAngle', '1',
    '--GPU', '-1'
  ];
}

function runProcess(executable, args, { cwd, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch (_) {}
      finish(new Error('内置文字识别超时'));
    }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      stdout += chunk;
      if (stdout.length > 160000) {
        try { child.kill(); } catch (_) {}
        finish(new Error('内置文字识别输出过大'));
      }
    });
    child.stderr.on('data', chunk => { stderr += chunk.slice(0, 4000); });
    child.on('error', error => finish(error));
    child.on('close', code => {
      if (code === 0) finish(null, stdout);
      else finish(new Error(stderr.trim() || `内置文字识别退出码 ${code}`));
    });
  });
}

function createRapidOcr({
  sourceDirectory,
  tempRoot = os.tmpdir(),
  timeoutMs = 20000,
  spawnProcess = runProcess,
  argumentFactory = rapidArguments,
  padding = RAPID_PADDING
} = {}) {
  if (!sourceDirectory) throw new Error('缺少内置文字识别目录');
  const cacheName = `qingchang-rapidocr-${RAPID_VERSION}`;
  const runtimeDirectory = path.join(tempRoot, cacheName);
  let prepared = false;

  const requiredFiles = [
    RAPID_FILES.executable,
    path.join('models', RAPID_FILES.det),
    path.join('models', RAPID_FILES.cls),
    path.join('models', RAPID_FILES.rec),
    path.join('models', RAPID_FILES.keys)
  ];

  function ensureFile(file) {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size <= 0) throw new Error(`文字识别文件不完整：${path.basename(file)}`);
  }

  function prepare() {
    if (prepared) return;
    for (const relative of requiredFiles) ensureFile(path.join(sourceDirectory, relative));
    const cacheParent = path.resolve(tempRoot);
    const resolvedCache = path.resolve(runtimeDirectory);
    if (!resolvedCache.startsWith(`${cacheParent}${path.sep}`)) throw new Error('文字识别临时目录无效');
    fs.mkdirSync(cacheParent, { recursive: true });
    const complete = requiredFiles.every(relative => {
      try { ensureFile(path.join(runtimeDirectory, relative)); return true; } catch (_) { return false; }
    });
    if (!complete) {
      fs.rmSync(runtimeDirectory, { recursive: true, force: true });
      fs.mkdirSync(runtimeDirectory, { recursive: true });
      for (const relative of requiredFiles) {
        const target = path.join(runtimeDirectory, relative);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.copyFileSync(path.join(sourceDirectory, relative), target);
      }
    }
    prepared = true;
  }

  async function recognize(image, { width = 0, height = 0 } = {}) {
    const buffer = Buffer.isBuffer(image) ? image : Buffer.from(String(image || ''), 'base64');
    if (!buffer.length || buffer.length > 16 * 1024 * 1024) throw new Error('截图识别数据无效');
    prepare();
    const imageName = `capture-${process.pid}-${crypto.randomUUID()}.png`;
    const imagePath = path.join(runtimeDirectory, imageName);
    fs.writeFileSync(imagePath, buffer, { flag: 'wx' });
    try {
      const stdout = await spawnProcess(`.${path.sep}${RAPID_FILES.executable}`, argumentFactory(imageName), {
        cwd: runtimeDirectory,
        timeoutMs
      });
      return parseRapidOutput(stdout, { width, height, padding });
    } finally {
      for (const suffix of ['', '-result.txt', '-result.jpg']) {
        try { fs.rmSync(`${imagePath}${suffix}`, { force: true }); } catch (_) {}
      }
    }
  }

  function cleanup() {
    const resolvedCache = path.resolve(runtimeDirectory);
    const cacheParent = path.resolve(tempRoot);
    if (!resolvedCache.startsWith(`${cacheParent}${path.sep}`)) return;
    try { fs.rmSync(resolvedCache, { recursive: true, force: true }); } catch (_) {}
    prepared = false;
  }

  return { recognize, cleanup, runtimeDirectory };
}

module.exports = {
  RAPID_VERSION,
  RAPID_PADDING,
  RAPID_FILES,
  rapidArguments,
  parseRapidOutput,
  expandBox,
  amountMatches,
  createRapidOcr
};
