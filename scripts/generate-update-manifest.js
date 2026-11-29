#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { validateManifest } = require('../app-updater');
const { localhostAllowed, normalizeFeedUrl } = require('../update-config');

function booleanValue(value, fallback = false) {
  if (value == null) return fallback;
  if (value === true || value === 'true' || value === '1') return true;
  if (value === false || value === 'false' || value === '0') return false;
  throw new Error(`无法识别布尔值：${value}`);
}

function parseArgs(argv = process.argv.slice(2)) {
  const result = { mirrors: [], notes: [], mandatory: false };
  for (let index = 0; index < argv.length; index += 1) {
    const raw = argv[index];
    if (!raw.startsWith('--')) throw new Error(`无法识别的参数：${raw}`);
    const equal = raw.indexOf('=');
    const key = raw.slice(2, equal >= 0 ? equal : undefined);
    if (key === 'mandatory') {
      result.mandatory = equal >= 0 ? booleanValue(raw.slice(equal + 1)) : booleanValue(argv[index + 1]?.startsWith('--') ? undefined : argv[++index], true);
      continue;
    }
    const value = equal >= 0 ? raw.slice(equal + 1) : argv[++index];
    if (value == null || value.startsWith?.('--')) throw new Error(`参数 --${key} 缺少值`);
    if (key === 'mirror') result.mirrors.push(value);
    else if (key === 'notes') result.notes.push(...String(value).split(/\r?\n|\|/).map(item => item.trim()).filter(Boolean));
    else if (['version', 'installer', 'url', 'notes-file', 'out', 'released-at'].includes(key)) {
      result[key.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = value;
    } else throw new Error(`未知参数：--${key}`);
  }
  return result;
}

function notesFromFile(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  return text.split(/\r?\n/)
    .map(line => line.replace(/^\s*(?:[-*]|\d+[.)]|#{1,6})\s*/, '').trim())
    .filter(Boolean);
}

async function hashFile(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('error', reject);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function generateManifest(options) {
  const version = String(options.version || '').trim().replace(/^v/i, '');
  const installer = path.resolve(String(options.installer || ''));
  const url = String(options.url || '').trim();
  if (!version) throw new Error('缺少 --version');
  if (!options.installer) throw new Error('缺少 --installer');
  if (!url) throw new Error('缺少 --url');
  const stat = fs.statSync(installer, { throwIfNoEntry: false });
  if (!stat?.isFile()) throw new Error(`安装包不存在：${installer}`);
  const handle = fs.openSync(installer, 'r');
  let magic;
  try {
    const buffer = Buffer.alloc(2);
    const bytes = fs.readSync(handle, buffer, 0, 2, 0);
    magic = buffer.subarray(0, bytes).toString('ascii');
  } finally {
    fs.closeSync(handle);
  }
  if (magic !== 'MZ') throw new Error('安装包没有 Windows PE 的 MZ 文件头');
  const fileNotes = options.notesFile ? notesFromFile(path.resolve(options.notesFile)) : [];
  const notes = [...(Array.isArray(options.notes) ? options.notes : []), ...fileNotes].map(note => String(note).trim()).filter(Boolean);
  if (!notes.length) throw new Error('至少提供一条 --notes 或 --notes-file');
  const allowLocalhost = options.allowLocalhost === true || localhostAllowed(process.env);
  normalizeFeedUrl(url, { allowLocalhost });
  for (const mirror of options.mirrors || []) normalizeFeedUrl(mirror, { allowLocalhost });
  const candidate = {
    version,
    releasedAt: options.releasedAt || new Date().toISOString().slice(0, 10),
    mandatory: booleanValue(options.mandatory, false),
    notes,
    installer: {
      url,
      mirrors: Array.isArray(options.mirrors) ? options.mirrors : [],
      sha256: await hashFile(installer),
      size: stat.size
    }
  };
  const manifest = validateManifest(candidate, { allowLocalhost });
  const output = path.resolve(options.out || path.join(path.dirname(installer), 'latest.json'));
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const temporary = `${output}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  fs.renameSync(temporary, output);
  return { manifest, output, installer, bytes: stat.size, sha256: manifest.installer.sha256 };
}

function usage() {
  return [
    '用法：node scripts/generate-update-manifest.js --version 0.16.0 --installer <安装包.exe> --url <HTTPS安装包地址>',
    '可选：--mirror <镜像地址>（可重复） --notes "要点一"（可重复/换行分隔） --notes-file <文件>',
    '      --released-at YYYY-MM-DD --out latest.json --mandatory[=true|false]',
    '本地验收可设置 QINGCHANG_UPDATE_ALLOW_LOCALHOST=1 并传入 http://127.0.0.1 地址。'
  ].join('\n');
}

async function main() {
  try {
    const options = parseArgs();
    const result = await generateManifest(options);
    const relative = path.relative(process.cwd(), result.output) || result.output;
    process.stdout.write(`${relative}\n${result.sha256}  ${result.bytes} bytes\n`);
  } catch (error) {
    console.error(`生成更新清单失败：${error.message}`);
    console.error(usage());
    process.exitCode = 1;
  }
}

if (require.main === module) main();

module.exports = {
  parseArgs,
  notesFromFile,
  generateManifest,
  usage
};
