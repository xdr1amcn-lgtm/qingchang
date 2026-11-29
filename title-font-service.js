'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const https = require('node:https');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');
const catalog = require('./title-fonts-catalog');

const MAX_LICENSE_BYTES = 128 * 1024;
const MAX_REDIRECTS = 5;

function fontMagic(buffer) {
  if (!buffer || buffer.length < 4) return '';
  if (buffer.subarray(0, 4).toString('ascii') === 'wOF2') return 'woff2';
  if (buffer.subarray(0, 4).toString('ascii') === 'OTTO') return 'opentype';
  if (buffer.subarray(0, 4).toString('ascii') === 'ttcf') return 'collection';
  if (buffer.subarray(0, 4).toString('hex') === '00010000') return 'truetype';
  return '';
}

function expectedMagic(font) {
  return font?.extension === 'woff2' ? new Set(['woff2']) : new Set(['opentype', 'truetype', 'collection']);
}

function verifyFontBuffer(font, bytes) {
  if (!font) throw new Error('未知字体');
  const buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || []);
  if (buffer.byteLength !== font.sizeBytes) throw new Error(`${font.name} 文件大小不正确`);
  if (!expectedMagic(font).has(fontMagic(buffer))) throw new Error(`${font.name} 不是有效的字体文件`);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  if (sha256 !== font.sha256) throw new Error(`${font.name} SHA-256 校验失败`);
  return { bytes: buffer.byteLength, sha256 };
}

function fetchText(url, { timeoutMs = 12000, maxBytes = MAX_LICENSE_BYTES, redirects = MAX_REDIRECTS } = {}) {
  return new Promise((resolve, reject) => {
    let request = null;
    const finish = error => {
      if (request) request.destroy();
      if (error) reject(error);
    };
    request = https.get(url, {
      headers: { 'user-agent': 'Qingchang/0.16.0 font metadata' },
      timeout: timeoutMs
    }, response => {
      const status = Number(response.statusCode || 0);
      if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
        response.resume();
        if (redirects <= 0) return reject(new Error('字体许可下载跳转次数过多'));
        const next = new URL(response.headers.location, url).toString();
        return fetchText(next, { timeoutMs, maxBytes, redirects: redirects - 1 }).then(resolve, reject);
      }
      if (status !== 200) {
        response.resume();
        return reject(new Error(`字体许可下载失败：HTTP ${status}`));
      }
      const chunks = [];
      let bytes = 0;
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > maxBytes) {
          response.destroy(new Error('字体许可文件过大'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });
    request.on('timeout', () => finish(new Error('字体许可下载超时')));
    request.on('error', finish);
  });
}

function downloadToPart(font, source, partPath, { timeoutMs = 45000, onProgress = () => {}, redirects = MAX_REDIRECTS } = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let activeRequest = null;
    const fail = error => {
      if (settled) return;
      settled = true;
      if (activeRequest) activeRequest.destroy();
      reject(error);
    };

    function request(url, redirectsLeft) {
      activeRequest = https.get(url, {
        headers: {
          accept: 'font/woff2,font/ttf,application/octet-stream;q=0.9,*/*;q=0.1',
          'user-agent': 'Qingchang/0.16.0 title-fonts'
        },
        timeout: timeoutMs
      }, response => {
        const status = Number(response.statusCode || 0);
        if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
          response.resume();
          if (redirectsLeft <= 0) return fail(new Error('字体下载跳转次数过多'));
          const next = new URL(response.headers.location, url).toString();
          return request(next, redirectsLeft - 1);
        }
        if (status !== 200) {
          response.resume();
          return fail(new Error(`HTTP ${status}`));
        }
        const type = String(response.headers['content-type'] || '').toLowerCase();
        if (/text\/html|application\/json/.test(type)) {
          response.resume();
          return fail(new Error('字体源返回了网页而不是字体文件'));
        }
        const declared = Number(response.headers['content-length']);
        if (Number.isFinite(declared) && declared > 16 * 1024 * 1024) {
          response.resume();
          return fail(new Error('字体文件超过 16 MB 安全上限'));
        }
        const output = fs.createWriteStream(partPath, { flags: 'wx' });
        const hash = crypto.createHash('sha256');
        let bytes = 0;
        let first = Buffer.alloc(0);
        let lastProgress = 0;
        const meter = new Transform({
          transform(chunk, _encoding, callback) {
            bytes += chunk.length;
            if (bytes > 16 * 1024 * 1024) return callback(new Error('字体文件超过 16 MB 安全上限'));
            if (first.length < 4) first = Buffer.concat([first, chunk.subarray(0, 4 - first.length)]);
            hash.update(chunk);
            const now = Date.now();
            if (now - lastProgress >= 80) {
              lastProgress = now;
              onProgress({ receivedBytes: bytes, totalBytes: Number.isFinite(declared) && declared > 0 ? declared : null });
            }
            callback(null, chunk);
          }
        });
        pipeline(response, meter, output).then(() => {
          if (settled) return;
          settled = true;
          onProgress({ receivedBytes: bytes, totalBytes: bytes });
          resolve({ source, bytes, sha256: hash.digest('hex'), first, finalUrl: url });
        }).catch(fail);
      });
      activeRequest.on('timeout', () => fail(new Error('字体下载超时')));
      activeRequest.on('error', fail);
    }

    request(source.url, redirects);
  });
}

function createTitleFontService({
  root,
  fonts = catalog.all,
  requestText = fetchText,
  requestFont = downloadToPart,
  licenseFallbackPath = path.join(__dirname, 'media', 'SmileySans-LICENSE.txt')
} = {}) {
  if (!root) throw new Error('缺少字体的本机缓存目录');
  const fontRoot = path.resolve(root);
  const licensesDirectory = path.join(fontRoot, 'LICENSES');
  const active = new Map();
  const byId = new Map(fonts.map(font => [font.id, font]));

  function resolveFont(fontId) {
    const font = byId.get(String(fontId || ''));
    if (!font || !/^[a-z0-9-]+$/.test(font.id) || !['ttf', 'woff2'].includes(font.extension)) {
      throw new Error('字体编号无效');
    }
    return font;
  }

  function targetPath(font) {
    return path.join(fontRoot, `${font.id}.${font.extension}`);
  }

  async function status(font) {
    if (font.builtIn) return { id: font.id, builtIn: true, downloaded: true, verified: true, bytes: font.sizeBytes };
    try {
      const info = await fsp.stat(targetPath(font));
      return {
        id: font.id,
        builtIn: false,
        downloaded: info.isFile() && info.size === font.sizeBytes,
        verified: false,
        bytes: info.isFile() ? info.size : 0
      };
    } catch {
      return { id: font.id, builtIn: false, downloaded: false, verified: false, bytes: 0 };
    }
  }

  async function list() {
    return Promise.all(fonts.map(status));
  }

  async function read(fontId) {
    const font = resolveFont(fontId);
    if (font.builtIn) return fsp.readFile(path.join(__dirname, 'media', font.file));
    const bytes = await fsp.readFile(targetPath(font));
    verifyFontBuffer(font, bytes);
    return bytes;
  }

  async function installLicense(font) {
    await fsp.mkdir(licensesDirectory, { recursive: true });
    const fallback = await fsp.readFile(licenseFallbackPath, 'utf8').catch(() => '');
    let text = '';
    try {
      text = await requestText(font.licenseUrl);
    } catch {}
    if (!/SIL OPEN FONT LICENSE Version 1\.1/i.test(text)) text = fallback;
    if (!/SIL OPEN FONT LICENSE Version 1\.1/i.test(text)) {
      text = 'This font is distributed under the SIL Open Font License, Version 1.1.\n\nSource: ' + font.licenseUrl + '\n';
    }
    const notice = [
      `Font: ${font.name}`,
      `License: SIL OFL 1.1`,
      `Source: ${font.licenseUrl}`,
      `Upstream: ${font.upstream}`,
      ''
    ].join('\n');
    await fsp.mkdir(fontRoot, { recursive: true });
    await fsp.writeFile(path.join(fontRoot, 'OFL-1.1.txt'), `${notice}${text}\n`, 'utf8');
    await fsp.writeFile(path.join(licensesDirectory, `${font.id}-OFL-1.1.txt`), `${notice}${text}\n`, 'utf8');
  }

  async function installBytes(fontId, bytes) {
    const font = resolveFont(fontId);
    if (font.builtIn) throw new Error(`${font.name} 已内置，无需下载`);
    const verdict = verifyFontBuffer(font, bytes);
    await fsp.mkdir(fontRoot, { recursive: true });
    const target = targetPath(font);
    const part = `${target}.${process.pid}-${crypto.randomUUID()}.part`;
    try {
      await fsp.writeFile(part, bytes, { flag: 'wx' });
      await fsp.rename(part, target);
    } catch (error) {
      await fsp.rm(part, { force: true }).catch(() => {});
      throw error;
    }
    await installLicense(font);
    return { id: font.id, ...verdict, downloaded: true, verified: true };
  }

  async function download(fontId, { onProgress = () => {} } = {}) {
    const font = resolveFont(fontId);
    if (font.builtIn) return { font, result: { id: font.id, builtIn: true, downloaded: true, verified: true, bytes: font.sizeBytes } };
    if (active.has(font.id)) return active.get(font.id);
    const task = (async () => {
      await fsp.mkdir(fontRoot, { recursive: true });
      const target = targetPath(font);
      const errors = [];
      for (const source of font.sources) {
        const part = `${target}.${process.pid}-${crypto.randomUUID()}.part`;
        try {
          const downloaded = await requestFont(font, source, part, {
            timeoutMs: 45000,
            onProgress: progress => onProgress({
              id: font.id,
              source: source.name,
              receivedBytes: progress.receivedBytes,
              totalBytes: progress.totalBytes
            })
          });
          const sourceBytes = await fsp.readFile(part);
          verifyFontBuffer(font, sourceBytes);
          if (downloaded.bytes !== font.sizeBytes || downloaded.sha256 !== font.sha256) throw new Error('下载校验结果不一致');
          await fsp.rename(part, target);
          await installLicense(font);
          const result = { id: font.id, downloaded: true, verified: true, bytes: font.sizeBytes, sha256: font.sha256, source: source.name };
          onProgress({ id: font.id, source: source.name, receivedBytes: font.sizeBytes, totalBytes: font.sizeBytes, completed: true });
          return result;
        } catch (error) {
          errors.push(`${source.name}: ${error.message}`);
          await fsp.rm(part, { force: true }).catch(() => {});
        }
      }
      throw new Error(`${font.name} 下载失败，已尝试全部公共镜像。${errors.join('；')}`);
    })().finally(() => active.delete(font.id));
    active.set(font.id, task);
    return task;
  }

  return { root: fontRoot, list, status, read, download, installBytes };
}

module.exports = {
  fontMagic,
  expectedMagic,
  verifyFontBuffer,
  fetchText,
  downloadToPart,
  createTitleFontService
};
