'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { isAllowedUpdateUrl, normalizeFeedUrl } = require('./update-config');

const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
const SHA256_RE = /^[a-f0-9]{64}$/;
const INSTALLER_ARGS = Object.freeze([
  '/SILENT',
  '/SUPPRESSMSGBOXES',
  '/NORESTART',
  '/CLOSEAPPLICATIONS',
  '/SP-',
  '/AUTORESTART=1'
]);
const MAX_MANIFEST_BYTES = 256 * 1024;
const MAX_INSTALLER_BYTES = 2 * 1024 * 1024 * 1024;
const DEFAULT_CHECK_TIMEOUT_MS = 6000;
const DEFAULT_DOWNLOAD_TIMEOUT_MS = 5 * 60 * 1000;
const DEFAULT_IDLE_TIMEOUT_MS = 30 * 1000;
const DOWNLOAD_FILENAME_RE = /^[0-9A-Za-z.+-]+$/;

function parseVersion(value) {
  const text = String(value || '').trim();
  const match = SEMVER_RE.exec(text);
  if (!match) throw new Error(`版本号无效：${text || '空'}`);
  return {
    raw: text,
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: match[4] ? match[4].split('.') : []
  };
}

function compareVersions(a, b) {
  const left = typeof a === 'string' ? parseVersion(a) : a;
  const right = typeof b === 'string' ? parseVersion(b) : b;
  for (let index = 0; index < 3; index += 1) {
    if (left.core[index] !== right.core[index]) return left.core[index] > right.core[index] ? 1 : -1;
  }
  if (!left.prerelease.length && !right.prerelease.length) return 0;
  if (!left.prerelease.length) return 1;
  if (!right.prerelease.length) return -1;
  const length = Math.max(left.prerelease.length, right.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    if (left.prerelease[index] == null) return -1;
    if (right.prerelease[index] == null) return 1;
    const leftPart = left.prerelease[index];
    const rightPart = right.prerelease[index];
    if (leftPart === rightPart) continue;
    const leftNumeric = /^\d+$/.test(leftPart);
    const rightNumeric = /^\d+$/.test(rightPart);
    if (leftNumeric && rightNumeric) return Number(leftPart) > Number(rightPart) ? 1 : -1;
    if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1;
    return leftPart.localeCompare(rightPart, 'en') > 0 ? 1 : -1;
  }
  return 0;
}

function validReleaseDate(value) {
  const text = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const [year, month, day] = text.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function normalizeManifestUrl(value, { baseUrl = '', allowLocalhost = false } = {}) {
  const text = String(value || '').trim();
  if (!text) throw new Error('安装包地址不能为空');
  let parsed;
  try {
    parsed = baseUrl ? new URL(text, baseUrl) : new URL(text);
  } catch {
    throw new Error(`安装包地址无效：${text}`);
  }
  if (!isAllowedUpdateUrl(parsed, { allowLocalhost })) {
    throw new Error('安装包只允许 HTTPS；本地验收仅允许显式放行的 localhost');
  }
  if (parsed.username || parsed.password || parsed.hash) throw new Error('安装包地址不能包含凭据或片段');
  return parsed.href;
}

function validateManifest(input, options = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('更新清单格式不正确');
  parseVersion(input.version);
  if (
    options.currentVersion &&
    options.allowCurrentOrOlder !== true &&
    compareVersions(input.version, options.currentVersion) <= 0
  ) {
    throw new Error(`更新清单版本 ${input.version} 不高于当前版本 ${options.currentVersion}`);
  }
  if (!validReleaseDate(input.releasedAt)) throw new Error('releasedAt 必须是有效的 YYYY-MM-DD 日期');
  if (typeof input.mandatory !== 'boolean') throw new Error('mandatory 必须是布尔值');
  if (!Array.isArray(input.notes) || !input.notes.length || input.notes.length > 30) {
    throw new Error('notes 必须包含 1 至 30 条更新要点');
  }
  const notes = input.notes.map(note => String(note || '').trim());
  if (notes.some(note => !note || note.length > 500)) throw new Error('更新要点不能为空且每条不能超过 500 字');
  const installer = input.installer;
  if (!installer || typeof installer !== 'object' || Array.isArray(installer)) throw new Error('installer 字段缺失');
  const allowLocalhost = options.allowLocalhost === true;
  const url = normalizeManifestUrl(installer.url, { baseUrl: options.feedUrl, allowLocalhost });
  const rawMirrors = installer.mirrors == null ? [] : installer.mirrors;
  if (!Array.isArray(rawMirrors) || rawMirrors.length > 8) throw new Error('mirrors 必须是最多 8 项的数组');
  const mirrors = rawMirrors.map(item => normalizeManifestUrl(item, { baseUrl: options.feedUrl, allowLocalhost }));
  if (new Set([url, ...mirrors]).size !== mirrors.length + 1) throw new Error('安装包地址和镜像不能重复');
  if (!SHA256_RE.test(String(installer.sha256 || ''))) throw new Error('sha256 必须是 64 位小写十六进制');
  const size = Number(installer.size);
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_INSTALLER_BYTES) {
    throw new Error('size 必须是有效的安装包字节数');
  }
  return {
    version: input.version,
    releasedAt: input.releasedAt,
    mandatory: input.mandatory,
    notes,
    installer: {
      url,
      mirrors,
      sha256: installer.sha256,
      size
    }
  };
}

async function sha256File(file, fsImpl = fs.promises) {
  const hash = crypto.createHash('sha256');
  const stream = fsImpl.createReadStream
    ? fsImpl.createReadStream(file)
    : fs.createReadStream(file);
  for await (const chunk of stream) hash.update(chunk);
  return hash.digest('hex');
}

async function verifyInstallerFile(file, installer, { fsPromises = fs.promises } = {}) {
  try {
    const stat = await fsPromises.stat(file);
    if (!stat.isFile()) return { ok: false, error: '安装包不是普通文件', bytes: stat.size };
    if (stat.size !== installer.size) return { ok: false, error: '安装包字节数不准确', bytes: stat.size };
    const handle = await fsPromises.open(file, 'r');
    let magic;
    try {
      const buffer = Buffer.alloc(2);
      const result = await handle.read(buffer, 0, 2, 0);
      magic = buffer.subarray(0, result.bytesRead).toString('ascii');
    } finally {
      await handle.close();
    }
    if (magic !== 'MZ') return { ok: false, error: '安装包不是 Windows PE 文件', bytes: stat.size, magic };
    const sha256 = await sha256File(file, fsPromises);
    if (sha256 !== installer.sha256) return { ok: false, error: '安装包 SHA-256 校验失败', bytes: stat.size, sha256 };
    return { ok: true, bytes: stat.size, sha256, magic };
  } catch (error) {
    return { ok: false, error: error?.message || '安装包无法读取' };
  }
}

function publicStatus(status) {
  return {
    phase: status.phase,
    currentVersion: status.currentVersion,
    channel: status.channel === 'beta' ? 'beta' : 'stable',
    feedsConfigured: status.feedsConfigured,
    availableVersion: status.availableVersion || '',
    releasedAt: status.releasedAt || '',
    mandatory: status.mandatory === true,
    notes: Array.isArray(status.notes) ? [...status.notes] : [],
    checkedAt: status.checkedAt || '',
    downloadedBytes: Number(status.downloadedBytes) || 0,
    totalBytes: Number(status.totalBytes) || 0,
    percent: Number(status.percent) || 0,
    bytesPerSecond: Number(status.bytesPerSecond) || 0,
    message: status.message || '',
    installBlockReason: status.installBlockReason || '',
    safetyBusy: status.safetyBusy === true
  };
}

function createHttpError(message, code = 'UPDATER_HTTP_ERROR') {
  const error = new Error(message);
  error.code = code;
  return error;
}

async function responseTextLimited(response, limit = MAX_MANIFEST_BYTES) {
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > limit) throw createHttpError('更新清单过大');
  if (typeof response.text === 'function') {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > limit) throw createHttpError('更新清单过大');
    return text;
  }
  if (!response.body) throw createHttpError('更新清单为空');
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    const bytes = Buffer.from(chunk);
    total += bytes.length;
    if (total > limit) throw createHttpError('更新清单过大');
    chunks.push(bytes);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function createAppUpdater(options = {}) {
  const fsPromises = options.fsPromises || fs.promises;
  const fsSync = options.fsSync || fs;
  const pathApi = options.path || path;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const spawnImpl = options.spawnImpl || spawn;
  const currentVersion = String(options.currentVersion || '0.0.0');
  parseVersion(currentVersion);
  const feedUrls = Array.isArray(options.feedUrls) ? [...new Set(options.feedUrls)] : [];
  const allowLocalhost = options.allowLocalhost === true;
  let betaUrl = '';
  if (options.betaUrl) {
    betaUrl = normalizeFeedUrl(String(options.betaUrl), { allowLocalhost });
  }
  const userDataDir = pathApi.resolve(String(options.userDataDir || ''));
  if (!options.userDataDir) throw new Error('更新服务缺少 userData 目录');
  const updatesDir = pathApi.join(userDataDir, 'updates');
  const emitStatus = typeof options.onStatus === 'function' ? options.onStatus : () => {};
  const getInstallBlockReason = typeof options.getInstallBlockReason === 'function'
    ? options.getInstallBlockReason
    : () => '';
  const prepareInstall = typeof options.prepareInstall === 'function'
    ? options.prepareInstall
    : async () => undefined;
  const onLaunched = typeof options.onLaunched === 'function' ? options.onLaunched : () => {};
  const getChannel = typeof options.getChannel === 'function'
    ? options.getChannel
    : () => options.channel || 'stable';
  const getBetaAccessCode = typeof options.getBetaAccessCode === 'function'
    ? options.getBetaAccessCode
    : () => options.betaAccessCode || '';
  const getAnonId = typeof options.getAnonId === 'function'
    ? options.getAnonId
    : () => options.anonId || '';
  const checkTimeoutMs = Math.max(100, Number(options.checkTimeoutMs) || DEFAULT_CHECK_TIMEOUT_MS);
  const downloadTimeoutMs = Math.max(100, Number(options.downloadTimeoutMs) || DEFAULT_DOWNLOAD_TIMEOUT_MS);
  const idleTimeoutMs = Math.max(100, Number(options.idleTimeoutMs) || DEFAULT_IDLE_TIMEOUT_MS);
  let manifest = null;
  let manifestChannel = '';
  let activeDownload = null;
  let downloadPromise = null;
  let disposed = false;
  function currentChannel() {
    try {
      return String(getChannel() || '').trim() === 'beta' ? 'beta' : 'stable';
    } catch (_) {
      return 'stable';
    }
  }

  function feedsConfiguredFor(channel) {
    return channel === 'beta' ? Boolean(betaUrl) : feedUrls.length > 0;
  }

  let status = {
    phase: feedsConfiguredFor(currentChannel()) ? 'idle' : 'unconfigured',
    currentVersion,
    channel: currentChannel(),
    feedsConfigured: feedsConfiguredFor(currentChannel()),
    availableVersion: '',
    releasedAt: '',
    mandatory: false,
    notes: [],
    checkedAt: '',
    downloadedBytes: 0,
    totalBytes: 0,
    percent: 0,
    bytesPerSecond: 0,
    message: feedsConfiguredFor(currentChannel()) ? '' : '当前为本地开发或尚未接入更新源'
  };

  function installBlockReason() {
    try {
      return String(getInstallBlockReason() || '').trim();
    } catch (error) {
      return `更新前检查失败：${error?.message || '当前状态未知'}`;
    }
  }

  function publish(patch = {}) {
    const channel = currentChannel();
    status = { ...status, ...patch, channel, feedsConfigured: feedsConfiguredFor(channel) };
    const block = installBlockReason();
    status.installBlockReason = block;
    status.safetyBusy = Boolean(block);
    const value = publicStatus(status);
    try { emitStatus(value); } catch (error) { console.error('更新状态推送失败：', error); }
    return value;
  }

  function getStatus() {
    const block = installBlockReason();
    const channel = currentChannel();
    return publicStatus({
      ...status,
      channel,
      feedsConfigured: feedsConfiguredFor(channel),
      installBlockReason: block,
      safetyBusy: Boolean(block)
    });
  }

  function installerPathFor(nextManifest) {
    if (!DOWNLOAD_FILENAME_RE.test(nextManifest.version)) throw new Error('更新版本号不能用于文件名');
    return pathApi.join(updatesDir, `qingchang-${nextManifest.version}-setup.exe`);
  }

  async function fetchManifestWithTimeout(url, timeoutMs) {
    if (typeof fetchImpl !== 'function') throw new Error('当前运行环境不支持网络更新');
    const controller = new AbortController();
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(createHttpError('检查更新超时', 'UPDATER_TIMEOUT'));
      }, timeoutMs);
    });
    try {
      return await Promise.race([
        (async () => {
          const response = await fetchImpl(url, {
            signal: controller.signal,
            redirect: 'follow',
            headers: { Accept: 'application/json, application/octet-stream;q=0.9' }
          });
          if (!response?.ok) throw createHttpError(`更新源返回 HTTP ${response?.status || '未知'}`);
          return {
            url: response?.url || url,
            text: await responseTextLimited(response)
          };
        })(),
        timeout
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchBetaManifestWithTimeout(code, timeoutMs) {
    if (typeof fetchImpl !== 'function') throw new Error('当前运行环境不支持网络更新');
    const controller = new AbortController();
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(createHttpError('检查内测更新超时', 'UPDATER_TIMEOUT'));
      }, timeoutMs);
    });
    try {
      return await Promise.race([
        (async () => {
          let anonId = '';
          try { anonId = String(getAnonId() || '').trim(); } catch (_) {}
          const response = await fetchImpl(betaUrl, {
            method: 'POST',
            signal: controller.signal,
            redirect: 'error',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              code,
              anonId,
              version: currentVersion
            })
          });
          const text = await responseTextLimited(response);
          let parsed = null;
          try { parsed = JSON.parse(text); } catch (_) {}
          if (response?.status === 403) {
            throw createHttpError(
              String(parsed?.error || '内测码无效或已换期，请在轻场交流群公告查看最新免费内测码').trim(),
              'UPDATER_BETA_FORBIDDEN'
            );
          }
          if (response?.status !== 200) {
            throw createHttpError(
              String(parsed?.error || `内测更新源返回 HTTP ${response?.status || '未知'}`).trim(),
              'UPDATER_HTTP_ERROR'
            );
          }
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('内测更新响应不是有效 JSON');
          }
          return {
            url: response?.url || betaUrl,
            manifest: parsed.manifest && typeof parsed.manifest === 'object' ? parsed.manifest : parsed
          };
        })(),
        timeout
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function checkForUpdates({ silent = false } = {}) {
    if (activeDownload || status.phase === 'downloading' || status.phase === 'installing') return getStatus();
    const checkedAt = new Date().toISOString();
    const channel = currentChannel();
    if (!feedsConfiguredFor(channel)) {
      publish({ phase: 'unconfigured', checkedAt, message: '当前为本地开发或尚未接入更新源' });
      return getStatus();
    }
    publish({
      phase: 'checking',
      channel,
      checkedAt,
      message: channel === 'beta' ? '正在验证内测码并检查更新' : '正在检查更新',
      downloadedBytes: 0,
      percent: 0,
      bytesPerSecond: 0
    });
    if (channel === 'beta') {
      let code = '';
      try { code = String(getBetaAccessCode() || '').trim(); } catch (_) {}
      if (!code) {
        const message = '请先输入群内测码';
        publish({ phase: silent ? 'idle' : 'error', channel, checkedAt, message, notes: [], availableVersion: '' });
        if (!silent) throw new Error(message);
        return getStatus();
      }
      try {
        const response = await fetchBetaManifestWithTimeout(code, checkTimeoutMs);
        const validated = validateManifest(response.manifest, {
          feedUrl: response.url,
          allowLocalhost,
          allowCurrentOrOlder: true
        });
        if (compareVersions(validated.version, currentVersion) > 0) {
          manifest = validated;
          manifestChannel = 'beta';
          return publish({
            phase: 'available',
            channel: 'beta',
            availableVersion: validated.version,
            releasedAt: validated.releasedAt,
            mandatory: validated.mandatory,
            notes: [...validated.notes],
            checkedAt,
            downloadedBytes: 0,
            totalBytes: validated.installer.size,
            percent: 0,
            bytesPerSecond: 0,
            message: `发现内测新版本 v${validated.version}`
          });
        }
        manifest = null;
        manifestChannel = '';
        return publish({
          phase: 'up-to-date',
          channel: 'beta',
          availableVersion: '',
          releasedAt: '',
          mandatory: false,
          notes: [],
          checkedAt,
          downloadedBytes: 0,
          totalBytes: 0,
          percent: 0,
          bytesPerSecond: 0,
          message: '当前已经是最新内测版本'
        });
      } catch (error) {
        const message = error?.message || '内测更新检查失败';
        publish({
          phase: silent ? 'idle' : 'error',
          channel: 'beta',
          checkedAt,
          availableVersion: '',
          notes: [],
          message
        });
        if (!silent) throw new Error(message);
        return getStatus();
      }
    }
    let newest = null;
    let latestVersion = '';
    const errors = [];
    for (const feedUrl of feedUrls) {
      try {
        const response = await fetchManifestWithTimeout(feedUrl, checkTimeoutMs);
        let parsed;
        try { parsed = JSON.parse(response.text); }
        catch { throw new Error('更新清单不是有效 JSON'); }
        const validated = validateManifest(parsed, {
          feedUrl: response.url,
          allowLocalhost,
          allowCurrentOrOlder: true
        });
        if (!latestVersion || compareVersions(validated.version, latestVersion) > 0) latestVersion = validated.version;
        if (
          compareVersions(validated.version, currentVersion) > 0 &&
          (!newest || compareVersions(validated.version, newest.version) > 0)
        ) {
          newest = validated;
        }
      } catch (error) {
        errors.push({ feedUrl, message: error?.message || String(error) });
      }
    }
    if (newest) {
      manifest = newest;
      manifestChannel = 'stable';
      return publish({
        phase: 'available',
        channel: 'stable',
        availableVersion: newest.version,
        releasedAt: newest.releasedAt,
        mandatory: newest.mandatory,
        notes: [...newest.notes],
        checkedAt,
        downloadedBytes: 0,
        totalBytes: newest.installer.size,
        percent: 0,
        bytesPerSecond: 0,
        message: `发现新版本 v${newest.version}`
      });
    }
    if (latestVersion) {
      manifest = null;
      manifestChannel = '';
      return publish({
        phase: 'up-to-date',
        channel: 'stable',
        availableVersion: '',
        releasedAt: '',
        mandatory: false,
        notes: [],
        checkedAt,
        downloadedBytes: 0,
        totalBytes: 0,
        percent: 0,
        bytesPerSecond: 0,
        message: '当前已经是最新版本'
      });
    }
    const message = errors[0]?.message || '暂时无法连接更新源';
    publish({
      phase: silent ? 'idle' : 'error',
      channel: 'stable',
      checkedAt,
      message: silent ? '已静默检查，本次暂时无法连接更新源' : message,
      notes: [],
      availableVersion: ''
    });
    if (!silent) throw new Error(message);
    return getStatus();
  }

  async function removeFile(file) {
    try { await fsPromises.rm(file, { force: true }); } catch (_) {}
  }

  async function cachedInstaller(nextManifest) {
    const file = installerPathFor(nextManifest);
    try {
      const info = await verifyInstallerFile(file, nextManifest.installer, { fsPromises });
      if (info.ok) return { file, info };
      await removeFile(file);
    } catch (_) {}
    return null;
  }

  async function writeResponseToPart(response, partPath, nextManifest, controller) {
    if (!response?.body) throw createHttpError('安装包响应为空');
    const declared = Number(response.headers?.get?.('content-length'));
    if (Number.isFinite(declared) && declared > nextManifest.installer.size) {
      throw createHttpError('安装包响应超过清单大小');
    }
    let idleTimer;
    let byteCount = 0;
    let lastPublishAt = 0;
    const startedAt = Date.now();
    const bumpIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => controller.abort(createHttpError('下载长时间没有数据', 'UPDATER_IDLE_TIMEOUT')), idleTimeoutMs);
    };
    const totalTimer = setTimeout(() => controller.abort(createHttpError('下载更新超时', 'UPDATER_TIMEOUT')), downloadTimeoutMs);
    const handle = await fsPromises.open(partPath, 'w');
    try {
      bumpIdle();
      for await (const chunk of response.body) {
        if (disposed || activeDownload?.cancelled) throw createHttpError('下载已取消', 'UPDATER_CANCELLED');
        if (controller.signal.aborted) throw controller.signal.reason || createHttpError('下载已中止', 'UPDATER_ABORTED');
        bumpIdle();
        const bytes = Buffer.from(chunk);
        byteCount += bytes.length;
        if (byteCount > nextManifest.installer.size) throw createHttpError('安装包实际大小超过清单');
        await handle.write(bytes);
        const now = Date.now();
        if (now - lastPublishAt >= 80 || byteCount === nextManifest.installer.size) {
          lastPublishAt = now;
          const elapsedSeconds = Math.max(.001, (now - startedAt) / 1000);
          publish({
            phase: 'downloading',
            downloadedBytes: byteCount,
            totalBytes: nextManifest.installer.size,
            percent: Math.min(100, byteCount / nextManifest.installer.size * 100),
            bytesPerSecond: Math.round(byteCount / elapsedSeconds),
            message: '正在下载更新'
          });
        }
      }
      if (byteCount !== nextManifest.installer.size) throw createHttpError('安装包实际大小与清单不一致');
      return byteCount;
    } catch (error) {
      if (controller.signal.aborted && controller.signal.reason) throw controller.signal.reason;
      throw error;
    } finally {
      clearTimeout(idleTimer);
      clearTimeout(totalTimer);
      await handle.close().catch(() => {});
    }
  }

  async function performDownload() {
    if (!manifest) throw new Error('还没有发现可下载的新版本');
    if (manifestChannel !== currentChannel()) {
      throw new Error('更新通道已经切换，请重新检查后再下载');
    }
    const nextManifest = manifest;
    const finalPath = installerPathFor(nextManifest);
    const partPath = `${finalPath}.part`;
    await fsPromises.mkdir(updatesDir, { recursive: true });
    await removeFile(partPath);
    const cached = await cachedInstaller(nextManifest);
    if (cached) {
      return publish({
        phase: 'ready',
        downloadedBytes: nextManifest.installer.size,
        totalBytes: nextManifest.installer.size,
        percent: 100,
        bytesPerSecond: 0,
        message: '更新包已校验，可以重启更新'
      });
    }
    publish({
      phase: 'downloading',
      downloadedBytes: 0,
      totalBytes: nextManifest.installer.size,
      percent: 0,
      bytesPerSecond: 0,
      message: '正在连接更新源'
    });
    const sources = [nextManifest.installer.url, ...nextManifest.installer.mirrors];
    const failures = [];
    for (const source of sources) {
      if (disposed) throw new Error('更新服务已关闭');
      const controller = new AbortController();
      activeDownload = { cancelled: false, partPath, source, controller };
      try {
        const response = await fetchImpl(source, {
          signal: controller.signal,
          redirect: 'follow',
          headers: { Accept: 'application/octet-stream' }
        });
        if (!response?.ok) throw createHttpError(`下载源返回 HTTP ${response?.status || '未知'}`);
        await writeResponseToPart(response, partPath, nextManifest, controller);
        const verified = await verifyInstallerFile(partPath, nextManifest.installer, { fsPromises });
        if (!verified.ok) throw new Error(verified.error || '安装包校验失败');
        await removeFile(finalPath);
        await fsPromises.rename(partPath, finalPath);
        return publish({
          phase: 'ready',
          downloadedBytes: verified.bytes,
          totalBytes: nextManifest.installer.size,
          percent: 100,
          bytesPerSecond: status.bytesPerSecond,
          message: '更新包已校验，可以重启更新'
        });
      } catch (error) {
        await removeFile(partPath);
        if (activeDownload?.cancelled || error?.code === 'UPDATER_CANCELLED') {
          return publish({
            phase: 'cancelled',
            downloadedBytes: 0,
            percent: 0,
            bytesPerSecond: 0,
            message: '下载已取消'
          });
        }
        failures.push(error?.message || String(error));
      } finally {
        activeDownload = null;
      }
    }
    const message = failures[0] || '更新包下载失败';
    publish({
      phase: 'error',
      downloadedBytes: 0,
      percent: 0,
      bytesPerSecond: 0,
      message: failures.length > 1 ? `所有下载源都失败：${message}` : message
    });
    throw new Error(message);
  }

  function downloadUpdate() {
    if (downloadPromise) return downloadPromise;
    downloadPromise = performDownload()
      .finally(() => { downloadPromise = null; });
    return downloadPromise;
  }

  async function cancelDownload() {
    if (!activeDownload) return getStatus();
    const active = activeDownload;
    active.cancelled = true;
    try { active.controller?.abort(createHttpError('下载已取消', 'UPDATER_CANCELLED')); } catch (_) {}
    publish({ phase: 'cancelled', message: '正在取消下载' });
    if (downloadPromise) await downloadPromise.catch(() => {});
    await removeFile(active.partPath);
    return getStatus();
  }

  async function installUpdate() {
    if (status.phase !== 'ready') throw new Error('更新包尚未下载并校验完成');
    const block = installBlockReason();
    if (block) {
      publish({ message: block });
      throw new Error(block);
    }
    if (!manifest) throw new Error('更新清单已失效，请重新检查');
    const file = installerPathFor(manifest);
    const verified = await verifyInstallerFile(file, manifest.installer, { fsPromises });
    if (!verified.ok) {
      await removeFile(file);
      publish({ phase: 'error', message: verified.error || '更新包校验失败' });
      throw new Error(verified.error || '更新包校验失败');
    }
    try {
      await prepareInstall();
    } catch (error) {
      publish({ phase: 'ready', message: error?.message || '保存数据失败，已取消更新' });
      throw error;
    }
    const installDir = pathApi.dirname(String(options.installExecutablePath || process.execPath));
    const args = [...INSTALLER_ARGS, `/DIR=${installDir}`];
    publish({ phase: 'installing', message: '正在启动安装程序' });
    let child;
    try {
      child = spawnImpl(file, args, {
        detached: true,
        stdio: 'ignore',
        windowsHide: false
      });
      await once(child, 'spawn');
      child.unref();
    } catch (error) {
      const message = '安装程序未能启动，轻场会保持打开。请稍后重试。';
      publish({ phase: 'ready', message });
      throw new Error(message, { cause: error });
    }
    try { onLaunched({ file, args }); } catch (error) { console.error('更新安装交接失败：', error); }
    return { ok: true, version: manifest.version, installerPath: file, args };
  }

  function scheduleSilentCheck(delayMs = 3000) {
    const timer = setTimeout(() => {
      checkForUpdates({ silent: true }).catch(() => {});
    }, Math.max(0, Number(delayMs) || 0));
    timer.unref?.();
    return timer;
  }

  function dispose() {
    disposed = true;
    if (activeDownload) activeDownload.cancelled = true;
  }

  publish();
  return {
    checkForUpdates,
    downloadUpdate,
    cancelDownload,
    installUpdate,
    scheduleSilentCheck,
    getStatus,
    dispose
  };
}

module.exports = {
  INSTALLER_ARGS,
  parseVersion,
  compareVersions,
  validReleaseDate,
  validateManifest,
  verifyInstallerFile,
  createAppUpdater
};
