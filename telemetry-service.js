'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { URL } = require('node:url');

const DEFAULT_TELEMETRY_URL = '';
const TELEMETRY_ID_FILENAME = 'telemetry-id.json';
const ANON_ID_RE = /^[a-f0-9]{32}$/;
const ALLOWED_EVENTS = Object.freeze([
  'app_start',
  'quick_ledger_save',
  'order_settle',
  'rental_settle',
  'recording_start',
  'recording_finish',
  'highlight_scan',
  'highlight_export',
  'diagnostic_export'
]);
const ALLOWED_EVENTS_SET = new Set(ALLOWED_EVENTS);
const ALLOWED_CHANNELS = new Set(['stable', 'beta']);
const ALLOWED_ROLES = new Set(['主播', '打手', 'unknown']);
const LOCALHOST_OPT_IN = 'QINGCHANG_TELEMETRY_ALLOW_LOCALHOST';

function telemetryDisabled(env = process.env) {
  return String(env?.QINGCHANG_TELEMETRY_DISABLED || '').trim() === '1';
}

function isAllowedTelemetryUrl(value, { allowLocalhost = false } = {}) {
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

function normalizeTelemetryUrl(value, env = process.env) {
  const text = String(value || '').trim();
  if (!text) throw new Error('匿名统计地址不能为空');
  const allowLocalhost = String(env?.[LOCALHOST_OPT_IN] || '') === '1';
  if (!isAllowedTelemetryUrl(text, { allowLocalhost })) {
    throw new Error('匿名统计只允许 HTTPS；本地验收需显式启用 localhost 测试开关');
  }
  return new URL(text).href;
}

function normalizeRole(value) {
  return ALLOWED_ROLES.has(value) ? value : 'unknown';
}

function normalizeChannel(value) {
  return ALLOWED_CHANNELS.has(value) ? value : 'stable';
}

function readOrCreateAnonymousId({
  userDataDir,
  fsImpl = fs,
  randomBytes = crypto.randomBytes,
  filename = TELEMETRY_ID_FILENAME
} = {}) {
  const directory = path.resolve(String(userDataDir || ''));
  if (!userDataDir) throw new Error('匿名统计缺少 userData 目录');
  const file = path.join(directory, filename);
  try {
    const saved = JSON.parse(fsImpl.readFileSync(file, 'utf8'));
    const value = String(saved?.anonId || '').trim().toLowerCase();
    if (ANON_ID_RE.test(value)) return { anonId: value, file, created: false };
  } catch (_) {}

  fsImpl.mkdirSync(directory, { recursive: true });
  const anonId = Buffer.from(randomBytes(16)).toString('hex');
  if (!ANON_ID_RE.test(anonId)) throw new Error('匿名 ID 生成失败');
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  fsImpl.writeFileSync(temporary, `${JSON.stringify({ version: 1, anonId })}\n`, {
    encoding: 'utf8',
    mode: 0o600
  });
  try {
    fsImpl.renameSync(temporary, file);
  } catch (error) {
    try { fsImpl.rmSync(temporary, { force: true }); } catch (_) {}
    throw error;
  }
  try { fsImpl.chmodSync(file, 0o600); } catch (_) {}
  return { anonId, file, created: true };
}

function createTelemetryService(options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const userDataDir = String(options.userDataDir || '');
  const version = String(options.version || '0.0.0').slice(0, 80);
  const timeoutMs = Math.max(250, Number(options.timeoutMs) || 4000);
  const throttleMs = Math.max(0, Number.isFinite(Number(options.throttleMs))
    ? Number(options.throttleMs)
    : 5000);
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const platform = String(options.platform || process.platform);
  const osRelease = typeof options.osRelease === 'function'
    ? options.osRelease
    : () => (options.osRelease || os.release());
  const getEnabled = typeof options.enabled === 'function'
    ? options.enabled
    : () => options.enabled !== false;
  const getChannel = typeof options.channel === 'function'
    ? options.channel
    : () => options.channel || 'stable';
  const getRole = typeof options.role === 'function'
    ? options.role
    : () => options.role || 'unknown';
  const configuredUrl = String(env?.QINGCHANG_TELEMETRY_URL || '').trim() || DEFAULT_TELEMETRY_URL;
  let endpoint = '';
  if (configuredUrl) {
    try {
      endpoint = normalizeTelemetryUrl(configuredUrl, env);
    } catch (error) {
      if (typeof options.onError === 'function') {
        try { options.onError(error); } catch (_) {}
      }
    }
  }
  let identity = null;
  try {
    identity = readOrCreateAnonymousId({ userDataDir, fsImpl: options.fsImpl || fs });
  } catch (error) {
    if (typeof options.onError === 'function') {
      try { options.onError(error); } catch (_) {}
    }
  }
  const lastSentAt = new Map();
  const activeControllers = new Set();
  let disposed = false;

  function isEnabled() {
    if (disposed || !identity?.anonId || !endpoint || telemetryDisabled(env)) return false;
    try { return getEnabled() !== false; } catch (_) { return false; }
  }

  function payloadFor(event) {
    let channel = 'stable';
    let role = 'unknown';
    try { channel = normalizeChannel(getChannel()); } catch (_) {}
    try { role = normalizeRole(getRole()); } catch (_) {}
    return {
      anonId: identity.anonId,
      version,
      channel,
      role,
      os: `${platform} ${String(osRelease() || '').trim()}`.trim().slice(0, 160),
      event
    };
  }

  async function request(event) {
    if (!ALLOWED_EVENTS_SET.has(event) || !isEnabled()) {
      return { ok: false, suppressed: true };
    }
    const timestamp = Number(now()) || Date.now();
    const previous = Number(lastSentAt.get(event)) || 0;
    if (previous && timestamp - previous < throttleMs) {
      return { ok: false, throttled: true };
    }
    lastSentAt.set(event, timestamp);
    if (typeof fetchImpl !== 'function') return { ok: false, suppressed: true };

    const controller = new AbortController();
    activeControllers.add(controller);
    let timer;
    try {
      const timedOut = new Promise(resolve => {
        timer = setTimeout(() => {
          try { controller.abort(); } catch (_) {}
          resolve({ ok: false, timedOut: true });
        }, timeoutMs);
      });
      const response = await Promise.race([
        fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(payloadFor(event)),
          redirect: 'error',
          signal: controller.signal
        }).then(value => ({ ok: Boolean(value?.ok), status: Number(value?.status) || 0 }))
          .catch(() => ({ ok: false, networkError: true })),
        timedOut
      ]);
      return response;
    } catch (_) {
      return { ok: false, networkError: true };
    } finally {
      clearTimeout(timer);
      activeControllers.delete(controller);
    }
  }

  function track(event) {
    const normalized = String(event || '').trim();
    return request(normalized).catch(() => ({ ok: false, networkError: true }));
  }

  function dispose() {
    disposed = true;
    for (const controller of activeControllers) {
      try { controller.abort(); } catch (_) {}
    }
    activeControllers.clear();
  }

  return {
    track,
    dispose,
    getAnonymousId: () => identity?.anonId || '',
    getEndpoint: () => endpoint,
    isEnabled
  };
}

module.exports = {
  DEFAULT_TELEMETRY_URL,
  TELEMETRY_ID_FILENAME,
  ALLOWED_EVENTS,
  ANON_ID_RE,
  telemetryDisabled,
  isAllowedTelemetryUrl,
  normalizeTelemetryUrl,
  normalizeRole,
  normalizeChannel,
  readOrCreateAnonymousId,
  createTelemetryService
};
