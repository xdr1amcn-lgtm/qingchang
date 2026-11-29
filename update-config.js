'use strict';

const { URL } = require('node:url');

// 发布前只需在这里填入公开的 latest.json 地址。
// 例如 Cloudflare R2：https://pub-xxxx.r2.dev/qingchang/latest.json
// 也可以设置 QINGCHANG_UPDATE_FEED_URL 临时覆盖，不把具体域名写进源码。
const DEFAULT_FEED_URLS = Object.freeze([]);
const LOCALHOST_OPT_IN = 'QINGCHANG_UPDATE_ALLOW_LOCALHOST';

function localhostAllowed(env = process.env) {
  return String(env?.[LOCALHOST_OPT_IN] || '') === '1';
}

function isAllowedUpdateUrl(value, { allowLocalhost = false } = {}) {
  let parsed;
  try {
    parsed = value instanceof URL ? value : new URL(String(value || '').trim());
  } catch {
    return false;
  }
  if (parsed.username || parsed.password || parsed.hash) return false;
  if (parsed.protocol === 'https:') return true;
  if (!allowLocalhost || parsed.protocol !== 'http:') return false;
  return parsed.hostname === '127.0.0.1' || parsed.hostname.toLowerCase() === 'localhost';
}

function normalizeFeedUrl(value, options = {}) {
  const text = String(value || '').trim();
  if (!text) throw new Error('更新源地址不能为空');
  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    throw new Error(`更新源地址无效：${text}`);
  }
  if (!isAllowedUpdateUrl(parsed, options)) {
    throw new Error('更新源只允许 HTTPS；本地验收需显式启用 localhost 测试开关');
  }
  return parsed.href;
}

function resolveFeedUrls({ env = process.env, defaults = DEFAULT_FEED_URLS, allowLocalhost = localhostAllowed(env) } = {}) {
  const override = String(env?.QINGCHANG_UPDATE_FEED_URL || '').trim();
  const values = override
    ? override.split(',').map(value => value.trim()).filter(Boolean)
    : Array.isArray(defaults) ? defaults : [];
  const seen = new Set();
  const urls = [];
  for (const value of values) {
    const normalized = normalizeFeedUrl(value, { allowLocalhost });
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    urls.push(normalized);
  }
  return urls;
}

module.exports = {
  DEFAULT_FEED_URLS,
  LOCALHOST_OPT_IN,
  localhostAllowed,
  isAllowedUpdateUrl,
  normalizeFeedUrl,
  resolveFeedUrls
};
