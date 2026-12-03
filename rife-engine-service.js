'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const zlib = require('node:zlib');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

const RIFE_VERSION = '20250112';
const DEFAULT_DOWNLOAD_URL = 'https://pub-b0bb9f8de3ef47b188a0ec7a51450ffa.r2.dev/qingchang/rife-v4.26-win-x64-20250112.zip';
const MAX_ARCHIVE_BYTES = 320 * 1024 * 1024;
const MAX_EXTRACTED_BYTES = 512 * 1024 * 1024;
const CORE_FILES = Object.freeze({
  executable: {
    relativePath: 'rife-ncnn-vulkan.exe',
    sha256: 'ddee627a5342e6ac4456625921b8d5ff52c2b459102c1c220106623ae358725a'
  },
  modelBin: {
    relativePath: path.join('rife-v4.26', 'flownet.bin'),
    sha256: '94d58e30b75d7c7609cfa6f3bdad524deddd14f5f75e85c36d2f827ef5c64731'
  },
  modelParam: {
    relativePath: path.join('rife-v4.26', 'flownet.param'),
    sha256: 'a08a2bbe1cff44baad19a3ba9cef2a7b5db47b02300386de2422e5fc9f8459f2'
  }
});
const OPTIONAL_RUNTIME = Object.freeze({
  relativePath: 'vcomp140.dll',
  sha256: '036b9b3f7ece8dfd48aeccd77113721c5305043aaa9c64d1e72812252727aa7c'
});

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let value = 0xffffffff;
  for (const byte of buffer) value = CRC_TABLE[(value ^ byte) & 0xff] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

function readUInt64LE(buffer, offset) {
  const low = buffer.readUInt32LE(offset);
  const high = buffer.readUInt32LE(offset + 4);
  if (high > 0x1fffff) throw new Error('压缩包过大，当前版本无法安全读取');
  return high * 0x100000000 + low;
}

function ensureInside(root, candidate) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function zipEntries(zipBuffer) {
  const buffer = Buffer.isBuffer(zipBuffer) ? zipBuffer : Buffer.from(zipBuffer || []);
  if (buffer.length < 22 || buffer.readUInt32LE(0) !== 0x04034b50) throw new Error('下载内容不是可读取的压缩包');
  let eocd = -1;
  for (let offset = buffer.length - 22; offset >= Math.max(0, buffer.length - 65557); offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0) throw new Error('压缩包缺少目录信息');
  const entryCount = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  if (entryCount === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
    throw new Error('压缩包格式过新，当前版本无法安全读取');
  }
  if (centralOffset + centralSize > buffer.length) throw new Error('压缩包目录不完整');
  const entries = [];
  let offset = centralOffset;
  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error('压缩包目录损坏');
    }
    const flags = buffer.readUInt16LE(offset + 8);
    const method = buffer.readUInt16LE(offset + 10);
    const checksum = buffer.readUInt32LE(offset + 16);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const nameEnd = offset + 46 + nameLength;
    if (nameEnd > buffer.length) throw new Error('压缩包文件名损坏');
    const name = buffer.subarray(offset + 46, nameEnd).toString(flags & 0x800 ? 'utf8' : 'latin1').replace(/\\/g, '/');
    if (flags & 0x1) throw new Error('压缩包包含加密文件');
    entries.push({ name, flags, method, checksum, compressedSize, uncompressedSize, localOffset });
    offset = nameEnd + extraLength + commentLength;
  }
  return entries;
}

function extractEntry(zipBuffer, entry) {
  if (entry.uncompressedSize > MAX_EXTRACTED_BYTES) throw new Error('压缩包内文件过大');
  if (entry.localOffset + 30 > zipBuffer.length || zipBuffer.readUInt32LE(entry.localOffset) !== 0x04034b50) {
    throw new Error('压缩包文件位置损坏');
  }
  const nameLength = zipBuffer.readUInt16LE(entry.localOffset + 26);
  const extraLength = zipBuffer.readUInt16LE(entry.localOffset + 28);
  const dataStart = entry.localOffset + 30 + nameLength + extraLength;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > zipBuffer.length) throw new Error('压缩包文件不完整');
  const compressed = zipBuffer.subarray(dataStart, dataEnd);
  let output;
  if (entry.method === 0) output = Buffer.from(compressed);
  else if (entry.method === 8) output = zlib.inflateRawSync(compressed, { maxOutputLength: MAX_EXTRACTED_BYTES });
  else throw new Error('压缩包使用了不支持的压缩方式');
  if (output.length !== entry.uncompressedSize || crc32(output) !== entry.checksum) throw new Error('压缩包内容损坏');
  return output;
}

function findEntry(entries, predicate) {
  return entries.find(entry => predicate(entry.name.replace(/^\/+/, ''))) || null;
}

function selectRifeEntries(zipBuffer) {
  const entries = zipEntries(zipBuffer);
  const executable = findEntry(entries, name => name.toLowerCase().endsWith('rife-ncnn-vulkan.exe'));
  const modelBin = findEntry(entries, name => name.toLowerCase().endsWith('rife-v4.26/flownet.bin'));
  const modelParam = findEntry(entries, name => name.toLowerCase().endsWith('rife-v4.26/flownet.param'));
  const runtime = findEntry(entries, name => name.toLowerCase().endsWith('vcomp140.dll'));
  const license = findEntry(entries, name => /(^|\/)license(?:\.txt|\.md)?$/i.test(name));
  if (!executable || !modelBin || !modelParam) throw new Error('压缩包缺少补帧所需程序或模型');
  return {
    executable: extractEntry(zipBuffer, executable),
    modelBin: extractEntry(zipBuffer, modelBin),
    modelParam: extractEntry(zipBuffer, modelParam),
    runtime: runtime ? extractEntry(zipBuffer, runtime) : null,
    license: license ? extractEntry(zipBuffer, license) : Buffer.from(
      'rife-ncnn-vulkan is distributed under the MIT License.\nSource: https://github.com/TNTwise/rife-ncnn-vulkan\n'
    )
  };
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function recommendationForGpuNames(names) {
  const rows = (Array.isArray(names) ? names : [])
    .map(name => String(name || '').trim())
    .filter(Boolean);
  const real = rows.filter(name => !/todesk|parsec|oray|virtual|remote|basic display|idddriver|spacedesk/i.test(name));
  const discrete = real.find(name => /nvidia.*(?:rtx|gtx)|geforce|amd.*(?:radeon\s+)?rx|intel.*arc/i.test(name));
  const gpuName = discrete || real[0] || '';
  return {
    gpuName,
    recommendedMode: discrete ? 'platform60' : 'original'
  };
}

async function defaultGpuNames() {
  if (process.platform !== 'win32') return [];
  const script = 'Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name';
  try {
    const { stdout } = await execFileAsync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
      timeout: 5000,
      windowsHide: true,
      maxBuffer: 64 * 1024
    });
    const names = String(stdout || '').split(/\r?\n/).map(value => value.trim()).filter(Boolean);
    if (names.length) return names;
  } catch {}
  try {
    const { stdout } = await execFileAsync('nvidia-smi', ['--query-gpu=name', '--format=csv,noheader'], {
      timeout: 5000,
      windowsHide: true,
      maxBuffer: 64 * 1024
    });
    return String(stdout || '').split(/\r?\n/).map(value => value.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

async function fileSize(file) {
  try {
    const info = await fsp.stat(file);
    return info.isFile() ? info.size : 0;
  } catch {
    return 0;
  }
}

function createRifeEngineService({
  userDataDir,
  env = process.env,
  fetchImpl = globalThis.fetch,
  detectGpuNames = defaultGpuNames,
  downloadUrl = env.QINGCHANG_RIFE_DOWNLOAD_URL || DEFAULT_DOWNLOAD_URL,
  existingDir = env.QINGCHANG_RIFE_DIR || '',
  logger = null,
  coreFiles = CORE_FILES,
  optionalRuntime = OPTIONAL_RUNTIME
} = {}) {
  if (!userDataDir) throw new Error('缺少补帧工具数据目录');
  if (typeof fetchImpl !== 'function') throw new Error('本机缺少下载能力');
  const managedRoot = path.join(path.resolve(userDataDir), 'rife-engine', RIFE_VERSION);
  let activeRoot = existingDir ? path.resolve(existingDir) : managedRoot;
  let installing = false;
  let progress = 0;
  let lastError = '';
  let controller = null;

  function resolvePaths(root = activeRoot) {
    const base = path.resolve(root);
    return {
      root: base,
      executablePath: path.join(base, coreFiles.executable.relativePath),
      modelDir: path.join(base, 'rife-v4.26'),
      modelBinPath: path.join(base, coreFiles.modelBin.relativePath),
      modelParamPath: path.join(base, coreFiles.modelParam.relativePath),
      runtimePath: optionalRuntime ? path.join(base, optionalRuntime.relativePath) : '',
      licensePath: path.join(base, 'LICENSE.md')
    };
  }

  async function verifyRoot(root = activeRoot) {
    const paths = resolvePaths(root);
    const rows = [
      ['程序', paths.executablePath, coreFiles.executable.sha256],
      ['模型数据', paths.modelBinPath, coreFiles.modelBin.sha256],
      ['模型配置', paths.modelParamPath, coreFiles.modelParam.sha256]
    ];
    if (optionalRuntime && await fileSize(paths.runtimePath) > 0) {
      rows.push(['运行库', paths.runtimePath, optionalRuntime.sha256]);
    }
    let totalBytes = 0;
    for (const [label, file, expected] of rows) {
      const info = await fsp.stat(file).catch(() => null);
      if (!info?.isFile() || info.size < 16) throw new Error(`${label}文件不存在或不完整`);
      const actual = sha256(await fsp.readFile(file));
      if (actual !== expected) throw new Error(`${label}文件校验失败`);
      totalBytes += info.size;
    }
    return { installed: true, ...paths, engineSizeMb: Math.round(totalBytes / 1024 / 1024 * 10) / 10 };
  }

  async function verifyInstalled() {
    try {
      return await verifyRoot();
    } catch (error) {
      return { installed: false, ...resolvePaths(), engineSizeMb: 0, error: error.message };
    }
  }

  async function detectGpu() {
    try {
      return recommendationForGpuNames(await detectGpuNames());
    } catch (error) {
      logger?.warn?.('rife', 'gpu-detect-failed', { message: error?.message || String(error) });
      return { gpuName: '', recommendedMode: 'original' };
    }
  }

  async function getStatus() {
    const [verified, gpu] = await Promise.all([verifyInstalled(), detectGpu()]);
    return {
      installed: verified.installed,
      installing,
      progress,
      version: RIFE_VERSION,
      engineSizeMb: verified.engineSizeMb,
      executablePath: verified.executablePath,
      modelDir: verified.modelDir,
      gpuName: gpu.gpuName,
      recommendedMode: gpu.recommendedMode,
      error: lastError || (verified.installed ? '' : verified.error || '')
    };
  }

  async function cancelInstall() {
    if (controller) controller.abort();
    return { canceled: installing, status: await getStatus() };
  }

  async function install({ onProgress = () => {} } = {}) {
    if (installing) throw new Error('补帧工具正在安装，请稍候');
    const current = await verifyInstalled();
    if (current.installed) {
      progress = 100;
      return { ...current, version: RIFE_VERSION };
    }
    installing = true;
    progress = 1;
    lastError = '';
    controller = new AbortController();
    const taskRoot = path.join(path.dirname(managedRoot), `.install-${process.pid}-${crypto.randomUUID()}`);
    const stagingRoot = path.join(taskRoot, 'staging');
    const archivePath = path.join(taskRoot, 'windows.zip');
    const report = value => {
      progress = Math.max(progress, Math.min(99, Number(value) || 0));
      try {
        onProgress({ progress, message: progress < 15 ? '正在连接补帧工具下载源…' : progress < 75 ? '正在下载补帧工具…' : progress < 92 ? '正在检查补帧工具…' : '正在安装补帧工具…' });
      } catch {}
    };
    report(2);
    try {
      await fsp.mkdir(taskRoot, { recursive: true });
      const signal = controller.signal;
      const downloadError = error => {
        if (signal.aborted || error?.name === 'AbortError' || error?.code === 'CANCELED') throw error;
        throw new Error('补帧工具下载失败，请检查网络后重试', { cause: error });
      };
      const response = await Promise.resolve().then(() => fetchImpl(downloadUrl, {
        signal,
        redirect: 'follow',
        headers: { 'user-agent': `Qingchang/${RIFE_VERSION} rife-installer` }
      })).catch(downloadError);
      if (!response?.ok) throw new Error('补帧工具下载失败，请检查网络后重试');
      const declared = Number(response.headers?.get?.('content-length'));
      if (Number.isFinite(declared) && declared > MAX_ARCHIVE_BYTES) throw new Error('补帧工具压缩包超过安全大小');
      report(15);
      const archive = Buffer.from(await response.arrayBuffer().catch(downloadError));
      if (controller.signal.aborted) throw Object.assign(new Error('补帧工具安装已取消'), { code: 'CANCELED' });
      if (!archive.length || archive.length > MAX_ARCHIVE_BYTES) throw new Error('补帧工具压缩包为空或超过安全大小');
      await fsp.writeFile(archivePath, archive, { flag: 'wx' });
      report(72);
      const files = selectRifeEntries(archive);
      const expected = [
        [files.executable, coreFiles.executable.sha256, '补帧程序'],
        [files.modelBin, coreFiles.modelBin.sha256, '补帧模型数据'],
        [files.modelParam, coreFiles.modelParam.sha256, '补帧模型配置']
      ];
      if (files.runtime) expected.push([files.runtime, optionalRuntime?.sha256 || sha256(files.runtime), '运行库']);
      for (const [buffer, hash, label] of expected) {
        if (sha256(buffer) !== hash) throw new Error(`${label}校验失败`);
      }
      report(88);
      const executablePath = path.join(stagingRoot, coreFiles.executable.relativePath);
      const modelDir = path.join(stagingRoot, 'rife-v4.26');
      await fsp.mkdir(modelDir, { recursive: true });
      await fsp.writeFile(executablePath, files.executable, { flag: 'wx' });
      await fsp.writeFile(path.join(modelDir, 'flownet.bin'), files.modelBin, { flag: 'wx' });
      await fsp.writeFile(path.join(modelDir, 'flownet.param'), files.modelParam, { flag: 'wx' });
      if (files.runtime && optionalRuntime) {
        await fsp.writeFile(path.join(stagingRoot, optionalRuntime.relativePath), files.runtime, { flag: 'wx' });
      }
      await fsp.writeFile(path.join(stagingRoot, 'LICENSE.md'), files.license, { flag: 'wx' });
      if (!ensureInside(taskRoot, stagingRoot)) throw new Error('补帧工具临时目录异常');
      await verifyRoot(stagingRoot);
      report(96);
      await fsp.mkdir(path.dirname(managedRoot), { recursive: true });
      const backupRoot = `${managedRoot}.previous-${process.pid}-${crypto.randomUUID()}`;
      let movedOld = false;
      try {
        if (await fileSize(path.join(managedRoot, coreFiles.executable.relativePath)) > 0) {
          await fsp.rename(managedRoot, backupRoot);
          movedOld = true;
        }
        await fsp.rename(stagingRoot, managedRoot);
      } catch (error) {
        if (movedOld) await fsp.rename(backupRoot, managedRoot).catch(() => {});
        throw error;
      } finally {
        if (movedOld) await fsp.rm(backupRoot, { recursive: true, force: true }).catch(() => {});
      }
      activeRoot = managedRoot;
      const verified = await verifyRoot(managedRoot);
      progress = 100;
      try {
        onProgress({ progress: 100, message: '补帧工具安装完成' });
      } catch {}
      logger?.info?.('rife', 'install-complete', { version: RIFE_VERSION, engineSizeMb: verified.engineSizeMb });
      return { ...verified, version: RIFE_VERSION };
    } catch (error) {
      const canceled = controller.signal.aborted || error?.code === 'CANCELED' || error?.name === 'AbortError';
      lastError = canceled ? '安装已取消' : String(error?.message || error);
      logger?.warn?.('rife', canceled ? 'install-canceled' : 'install-failed', { message: lastError });
      throw canceled ? Object.assign(new Error('补帧工具安装已取消'), { code: 'CANCELED' }) : error;
    } finally {
      await fsp.rm(taskRoot, { recursive: true, force: true }).catch(() => {});
      installing = false;
      controller = null;
    }
  }

  return {
    version: RIFE_VERSION,
    downloadUrl,
    getStatus,
    install,
    cancelInstall,
    verifyInstalled,
    resolvePaths
  };
}

module.exports = {
  RIFE_VERSION,
  DEFAULT_DOWNLOAD_URL,
  CORE_FILES,
  OPTIONAL_RUNTIME,
  crc32,
  zipEntries,
  selectRifeEntries,
  recommendationForGpuNames,
  createRifeEngineService
};
