'use strict';

const { URL } = require('node:url');

// 稳定通道保留主源与 R2 兜底；测试可通过环境变量改写为 localhost。
const DEFAULT_STABLE_FEED_URLS = Object.freeze([
  'https://qingchang-api.xdr1amcn.workers.dev/api/update/stable',
  'https://pub-b0bb9f8de3ef47b188a0ec7a51450ffa.r2.dev/qingchang/latest.json'
]);
const DEFAULT_BETA_UPDATE_URL = 'https://qingchang-api.xdr1amcn.workers.dev/api/update/beta';
// 保留旧导出名，避免已有更新清单和发布脚本发生无意义迁移。
const DEFAULT_FEED_URLS = DEFAULT_STABLE_FEED_URLS;
const LOCALHOST_OPT_IN = 'QINGCHANG_UPDATE_ALLOW_LOCALHOST';
const BETA_UPDATE_URL_ENV = 'QINGCHANG_BETA_UPDATE_URL';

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

function resolveFeedUrls({ env = process.env, defaults = DEFAULT_STABLE_FEED_URLS, allowLocalhost = localhostAllowed(env) } = {}) {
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

function resolveBetaUpdateUrl({
  env = process.env,
  defaultUrl = DEFAULT_BETA_UPDATE_URL,
  allowLocalhost = localhostAllowed(env)
} = {}) {
  const value = String(env?.[BETA_UPDATE_URL_ENV] || '').trim() || defaultUrl;
  return normalizeFeedUrl(value, { allowLocalhost });
}

module.exports = {
  DEFAULT_STABLE_FEED_URLS,
  DEFAULT_BETA_UPDATE_URL,
  DEFAULT_FEED_URLS,
  LOCALHOST_OPT_IN,
  BETA_UPDATE_URL_ENV,
  localhostAllowed,
  isAllowedUpdateUrl,
  normalizeFeedUrl,
  resolveFeedUrls,
  resolveBetaUpdateUrl
};
