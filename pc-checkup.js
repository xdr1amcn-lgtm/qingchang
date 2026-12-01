(function initPcCheckup(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.QingchangPcCheckup = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function pcCheckupFactory() {
  'use strict';

  const GB = 1024 ** 3;
  const LOW_DISK_BYTES = 20 * GB;
  const LOW_MEMORY_BYTES = 15 * GB;
  const HIGH_MEMORY_USE_PERCENT = 85;
  const VIRTUAL_GPU_PATTERN = /(?:todesk|parsec|oray|virtual\s*display|microsoft\s*basic\s*display|remote\s*display|indirect\s*display|idd\s*driver)/i;
  const DISCRETE_GPU_PATTERN = /(?:nvidia|geforce|radeon\s+(?:rx\s*)?\d|rx\s*\d{3,4}|arc\s*[ab]\d*)/i;

  const ITEM_TITLES = Object.freeze({
    display: '显示器刷新率',
    gameMode: 'Windows 游戏模式',
    capture: 'Windows 后台重复录屏',
    disk: '系统盘与游戏盘空间',
    power: '电源计划与供电',
    memory: '本机内存',
    gpu: '显卡与驱动'
  });

  function finiteNumber(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function formatGb(bytes) {
    const value = finiteNumber(bytes);
    if (value == null || value < 0) return '未读到';
    return `${(value / GB).toFixed(1)} GB`;
  }

  function formatGpuDriverVersion(name, driverVersion) {
    const raw = String(driverVersion || '').trim();
    if (!/nvidia|geforce/i.test(String(name || ''))) return raw;
    const parts = raw.match(/\d+/g) || [];
    if (parts.length < 3) return raw;
    const tail = parts.slice(2).join('').slice(-5);
    if (tail.length !== 5) return raw;
    return `${Number(tail.slice(0, -2))}.${tail.slice(-2)}`;
  }

  function isVirtualGpu(name) {
    return VIRTUAL_GPU_PATTERN.test(String(name || ''));
  }

  function isDiscreteGpu(name) {
    return DISCRETE_GPU_PATTERN.test(String(name || ''));
  }

  function baseItem(id, status, currentValue, summary, actionLabel, actionTarget) {
    const item = {
      id,
      title: ITEM_TITLES[id] || id,
      status: ['ok', 'warn', 'unknown'].includes(status) ? status : 'unknown',
      currentValue: String(currentValue || '未读到'),
      summary: String(summary || '这项信息暂时没有读到，不影响其它检查。')
    };
    if (actionLabel) item.actionLabel = String(actionLabel);
    if (actionTarget) item.actionTarget = String(actionTarget);
    return item;
  }

  function unknownItem(id, reason = '这项信息暂时没有读到，不影响其它检查。') {
    return baseItem(id, 'unknown', '未读到', reason);
  }

  function refreshRateItem(input = {}) {
    const current = finiteNumber(input.currentHz);
    const maximum = finiteNumber(input.maxHz);
    if (!(current > 0) || !(maximum > 0)) return unknownItem('display');
    const currentLabel = `${Math.round(current)}Hz`;
    const maximumLabel = `${Math.round(maximum)}Hz`;
    if (maximum >= 120 && current < 120) {
      return baseItem(
        'display',
        'warn',
        `当前 ${currentLabel} · 支持 ${maximumLabel}`,
        `显示器支持更高刷新率，目前仍停留在 ${currentLabel}。`,
        '打开 Windows 显示设置',
        'windows-display'
      );
    }
    return baseItem(
      'display',
      'ok',
      `当前 ${currentLabel} · 支持 ${maximumLabel}`,
      '当前刷新率已经与显示器能力匹配。'
    );
  }

  function gameModeItem(value) {
    const number = finiteNumber(value);
    if (number == null) return unknownItem('gameMode');
    if (number === 1) {
      return baseItem('gameMode', 'ok', '已开启', 'Windows 会把游戏负载放在更优先的位置。');
    }
    return baseItem(
      'gameMode',
      'warn',
      '未开启',
      '开启游戏模式后，Windows 会优先照顾游戏负载。',
      '一键开启',
      'checkup:apply-game-mode'
    );
  }

  function captureItem(input = {}) {
    const gameDvr = finiteNumber(input.gameDvr);
    const appCapture = finiteNumber(input.appCapture);
    if (gameDvr == null && appCapture == null) return unknownItem('capture');
    const enabled = gameDvr === 1 || appCapture === 1;
    const parts = [];
    if (gameDvr != null) parts.push(`游戏录制 ${gameDvr === 1 ? '开启' : '关闭'}`);
    if (appCapture != null) parts.push(`应用捕获 ${appCapture === 1 ? '开启' : '关闭'}`);
    if (enabled) {
      return baseItem(
        'capture',
        'warn',
        parts.join(' · '),
        'Windows 后台录屏可能和轻场、OBS 或直播伴侣同时占用显卡编码资源。',
        '一键关闭',
        'checkup:apply-capture'
      );
    }
    return baseItem(
      'capture',
      'ok',
      parts.join(' · '),
      '没有发现 Windows 后台重复录屏占用。',
      undefined,
      undefined
    );
  }

  function diskItem(input = []) {
    const rows = (Array.isArray(input) ? input : [input])
      .map(row => ({
        label: String(row?.label || row?.name || '磁盘'),
        freeBytes: finiteNumber(row?.freeBytes)
      }))
      .filter(row => row.freeBytes != null && row.freeBytes >= 0);
    if (!rows.length) return unknownItem('disk');
    const low = rows.filter(row => row.freeBytes < LOW_DISK_BYTES);
    const currentValue = rows.map(row => `${row.label} ${formatGb(row.freeBytes)} 可用`).join(' · ');
    if (low.length) {
      return baseItem(
        'disk',
        'warn',
        currentValue,
        low.length === 1
          ? `${low[0].label}剩余空间不足 20GB，着色器缓存或录屏可能失败。`
          : '部分系统盘或游戏盘剩余空间不足 20GB，着色器缓存或录屏可能失败。',
        '前往缓存维护',
        'maintenance:storage'
      );
    }
    return baseItem(
      'disk',
      'ok',
      currentValue,
      '系统盘与已识别的游戏盘都有足够可用空间。'
    );
  }

  function powerItem(input = {}) {
    const plan = String(input.planName || '').trim();
    const batteryPresent = input.batteryPresent === true;
    const onAc = typeof input.onAc === 'boolean' ? input.onAc : null;
    if (!plan && !batteryPresent) return unknownItem('power');
    const planValue = plan || '未读到电源方案';
    if (batteryPresent && onAc === false) {
      return baseItem(
        'power',
        'warn',
        `${planValue} · 电池供电`,
        '笔记本当前没有插电，FPS 和直播负载下可能自动降频。',
        '查看电源计划',
        'optimization:power'
      );
    }
    if (/节能|power\s*saver/i.test(planValue)) {
      return baseItem(
        'power',
        'warn',
        `${planValue}${batteryPresent && onAc === true ? ' · 已插电' : ''}`,
        '当前电源方案偏省电，可能限制游戏帧率。',
        '切到高性能',
        'checkup:apply-power'
      );
    }
    return baseItem(
      'power',
      'ok',
      `${planValue}${batteryPresent && onAc === true ? ' · 已插电' : batteryPresent && onAc === null ? ' · 供电状态未读到' : ''}`,
      batteryPresent && onAc === null
        ? '电源方案正常；电池是否插电暂时没有读到。'
        : '当前电源方案和供电状态适合游戏。'
    );
  }

  function memoryItem(input = {}) {
    const total = finiteNumber(input.totalBytes);
    const free = finiteNumber(input.freeBytes);
    if (!(total > 0) || !(free >= 0) || free > total) return unknownItem('memory');
    const usedPercent = Math.round(100 * (1 - free / total));
    const currentValue = `${formatGb(total)} · 已用 ${usedPercent}%`;
    if (total < LOW_MEMORY_BYTES || usedPercent >= HIGH_MEMORY_USE_PERCENT) {
      return baseItem(
        'memory',
        'warn',
        currentValue,
        total < LOW_MEMORY_BYTES
          ? '总内存低于 15GB，游戏、直播和录屏同时运行容易争抢内存。'
          : '当前内存占用已达到 85%，建议先关闭不必要的后台程序。',
        '前往后台与维护',
        'maintenance:background'
      );
    }
    return baseItem(
      'memory',
      'ok',
      currentValue,
      '当前内存容量与占用都有余量。'
    );
  }

  function gpuItem(input = {}) {
    const detected = (Array.isArray(input.gpus) ? input.gpus : input.gpus ? [input.gpus] : [])
      .filter(Boolean)
      .map(gpu => ({
        name: String(gpu.name || '').trim(),
        driverVersion: String(gpu.driverVersion || '').trim(),
        status: String(gpu.status || '').trim(),
        errorCode: finiteNumber(gpu.configManagerErrorCode)
      }))
      .filter(gpu => gpu.name);
    if (!detected.length) return unknownItem('gpu');
    const hasDiscrete = detected.some(gpu => isDiscreteGpu(gpu.name));
    const gpus = hasDiscrete
      ? detected.filter(gpu => !isVirtualGpu(gpu.name))
      : detected;
    const visible = gpus.length ? gpus : detected;
    const details = visible
      .sort((left, right) =>
        Number(isDiscreteGpu(right.name)) - Number(isDiscreteGpu(left.name)) ||
        Number(isVirtualGpu(left.name)) - Number(isVirtualGpu(right.name))
      )
      .map(gpu => {
        const driver = formatGpuDriverVersion(gpu.name, gpu.driverVersion);
        return `${gpu.name}${driver ? ` · 驱动 ${driver}` : ''}`;
      })
      .join(' / ');
    const hasDriver = visible.some(gpu => Boolean(gpu.driverVersion));
    const abnormal = visible.find(gpu =>
      (gpu.status && !/^ok$/i.test(gpu.status)) ||
      (gpu.errorCode != null && gpu.errorCode !== 0)
    );
    if (abnormal) {
      return baseItem(
        'gpu',
        'warn',
        details,
        'Windows 报告显卡或驱动状态异常，建议先在系统设置中检查驱动。',
        '查看显卡与 DLSS',
        'optimization:nvidia'
      );
    }
    if (!hasDiscrete) {
      return baseItem(
        'gpu',
        'warn',
        details,
        '没有识别到独立显卡；核显运行三角洲时可能需要更低画质。',
        '查看显卡与 DLSS',
        'optimization:nvidia'
      );
    }
    if (!hasDriver) {
      return baseItem(
        'gpu',
        'unknown',
        names,
        '已识别独立显卡，但暂时没有读到驱动版本。',
        '查看显卡与 DLSS',
        'optimization:nvidia'
      );
    }
    return baseItem(
      'gpu',
      'ok',
      details,
      '显卡与驱动状态已正常读到。',
      '查看显卡与 DLSS',
      'optimization:nvidia'
    );
  }

  function summarize(items, checkedAt = new Date().toISOString()) {
    const rows = Array.isArray(items) ? items.filter(item => item && ITEM_TITLES[item.id]) : [];
    const okCount = rows.filter(item => item.status === 'ok').length;
    const warnCount = rows.filter(item => item.status === 'warn').length;
    const unknownCount = rows.filter(item => item.status === 'unknown').length;
    const headline = warnCount
      ? `${rows.length} 项检查完成 · ${okCount} 项正常 · ${warnCount} 项建议处理`
      : unknownCount
        ? `${rows.length} 项检查完成 · ${okCount} 项正常 · ${unknownCount} 项未读到`
        : `${rows.length} 项检查完成 · 电脑状态良好`;
    return {
      checkedAt,
      total: rows.length,
      okCount,
      warnCount,
      unknownCount,
      headline,
      items: rows
    };
  }

  function safeItem(id, factory) {
    try {
      return factory();
    } catch {
      return unknownItem(id);
    }
  }

  function parsePowerShellOutput(output) {
    if (output && typeof output === 'object') return output;
    const text = String(output || '').replace(/^\uFEFF/, '').trim();
    if (!text) return {};
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end <= start) return {};
    try {
      const value = JSON.parse(text.slice(start, end + 1));
      return value && typeof value === 'object' ? value : {};
    } catch {
      return {};
    }
  }

  function defaultPowerShell(script, timeout = 3200) {
    if (process.platform !== 'win32') return Promise.reject(new Error('电脑体检当前仅支持 Windows'));
    const { execFile } = require('node:child_process');
    const { promisify } = require('node:util');
    return promisify(execFile)(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout, maxBuffer: 1024 * 1024 }
    ).then(result => result.stdout);
  }

  async function readNvidiaSmi() {
    if (process.platform !== 'win32') return [];
    const { execFile } = require('node:child_process');
    const { promisify } = require('node:util');
    try {
      const result = await promisify(execFile)(
        'nvidia-smi.exe',
        ['--query-gpu=name,driver_version', '--format=csv,noheader,nounits'],
        { windowsHide: true, timeout: 1200, maxBuffer: 128 * 1024 }
      );
      return String(result.stdout || '').split(/\r?\n/).map(line => {
        const parts = line.split(',').map(value => value.trim());
        return parts[0]
          ? { name: parts[0], driverVersion: parts[1] || '', status: 'OK', configManagerErrorCode: 0 }
          : null;
      }).filter(Boolean);
    } catch {
      return [];
    }
  }

  const WINDOWS_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$activeDisplay = @(Get-CimInstance Win32_VideoController |
  Where-Object { $_.CurrentHorizontalResolution -gt 0 } |
  Sort-Object CurrentHorizontalResolution -Descending) | Select-Object -First 1
$displayPool = @(Get-CimInstance Win32_VideoController)
$maxRefresh = ($displayPool | ForEach-Object { [double]$_.MaxRefreshRate } |
  Where-Object { $_ -gt 0 } | Measure-Object -Maximum).Maximum
$gameMode = (Get-ItemProperty 'HKCU:\Software\Microsoft\GameBar' -Name AutoGameModeEnabled -ErrorAction SilentlyContinue).AutoGameModeEnabled
$gameDvr = (Get-ItemProperty 'HKCU:\System\GameConfigStore' -Name GameDVR_Enabled -ErrorAction SilentlyContinue).GameDVR_Enabled
$appCapture = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\GameDVR' -Name AppCaptureEnabled -ErrorAction SilentlyContinue).AppCaptureEnabled
$powerText = @(powercfg.exe /getactivescheme) -join " "
$powerName = if ($powerText -match '\((.*?)\)') { $Matches[1] } else { '' }
$battery = @(Get-CimInstance Win32_Battery) | Select-Object -First 1
$os = Get-CimInstance Win32_OperatingSystem
$logicalDisks = @(Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | ForEach-Object {
  [ordered]@{
    deviceId = [string]$_.DeviceID
    freeBytes = [double]$_.FreeSpace
    sizeBytes = [double]$_.Size
  }
})
$gpuRows = @(Get-CimInstance Win32_VideoController | ForEach-Object {
  [ordered]@{
    name = [string]$_.Name
    driverVersion = [string]$_.DriverVersion
    status = [string]$_.Status
    configManagerErrorCode = $_.ConfigManagerErrorCode
  }
})
[ordered]@{
  refreshRate = [ordered]@{
    currentHz = if ($activeDisplay) { [double]$activeDisplay.CurrentRefreshRate } else { $null }
    maxHz = $maxRefresh
  }
  gameMode = [ordered]@{ value = $gameMode }
  capture = [ordered]@{ gameDvr = $gameDvr; appCapture = $appCapture }
  power = [ordered]@{
    planName = $powerName
    batteryPresent = [bool]$battery
    onAc = if ($battery) { ([int]$battery.BatteryStatus -ne 1) } else { $true }
  }
  memory = [ordered]@{
    totalBytes = if ($os.TotalVisibleMemorySize) { [double]$os.TotalVisibleMemorySize * 1024 } else { $null }
    freeBytes = if ($os.FreePhysicalMemory) { [double]$os.FreePhysicalMemory * 1024 } else { $null }
  }
  logicalDisks = $logicalDisks
  gpus = $gpuRows
} | ConvertTo-Json -Depth 5 -Compress
`;

  function diskRootForGame(gamePath, pathModule) {
    if (!gamePath || typeof gamePath !== 'string') return '';
    try {
      const parsed = pathModule.parse(gamePath);
      return parsed.root && parsed.root !== '/' ? parsed.root : '';
    } catch {
      return '';
    }
  }

  function disksFromLogicalVolumes(gamePath, volumes) {
    const path = require('node:path');
    const rows = (Array.isArray(volumes) ? volumes : volumes ? [volumes] : [])
      .map(row => ({
        root: String(row?.deviceId || row?.root || '').trim(),
        freeBytes: finiteNumber(row?.freeBytes)
      }))
      .filter(row => row.root && row.freeBytes != null && row.freeBytes >= 0);
    if (!rows.length) return [];

    const byRoot = new Map(rows.map(row => {
      const normalized = row.root.endsWith('\\') ? row.root : `${row.root}\\`;
      return [normalized.toLowerCase(), row];
    }));
    const requested = [];
    const systemRoot = path.parse(process.env.SystemRoot || process.env.SystemDrive || 'C:\\').root;
    if (systemRoot) requested.push({ label: '系统盘', root: systemRoot });
    const gameRoot = diskRootForGame(gamePath, path);
    if (gameRoot && !requested.some(row => row.root.toLowerCase() === gameRoot.toLowerCase())) {
      requested.push({ label: '游戏盘', root: gameRoot });
    }
    return requested.map(row => ({
      label: row.label,
      freeBytes: byRoot.get(row.root.toLowerCase())?.freeBytes ?? null
    }));
  }

  async function readDisks(gamePath) {
    const fs = require('node:fs');
    const path = require('node:path');
    const roots = [];
    const systemRoot = path.parse(process.env.SystemRoot || process.env.SystemDrive || 'C:\\').root;
    if (systemRoot) roots.push({ label: '系统盘', root: systemRoot });
    const gameRoot = diskRootForGame(gamePath, path);
    if (gameRoot && !roots.some(row => row.root.toLowerCase() === gameRoot.toLowerCase())) {
      roots.push({ label: '游戏盘', root: gameRoot });
    }
    return roots.map(row => {
      try {
        const stats = fs.statfsSync(row.root);
        return {
          label: row.label,
          freeBytes: Number(stats.bavail) * Number(stats.bsize)
        };
      } catch {
        return { label: row.label, freeBytes: null };
      }
    });
  }

  async function run(options = {}) {
    const startedAt = Date.now();
    const runPowerShell = typeof options.runPowerShell === 'function'
      ? options.runPowerShell
      : script => defaultPowerShell(script, Number(options.timeout) || 3200);
    const readDisk = typeof options.readDisks === 'function'
      ? options.readDisks
      : () => readDisks(options.gamePath);
    const readGpuFallback = typeof options.readGpuFallback === 'function'
      ? options.readGpuFallback
      : readNvidiaSmi;
    const [windowsResult, diskResult, gpuFallbackResult] = await Promise.allSettled([
      Promise.resolve().then(() => runPowerShell(WINDOWS_SCRIPT)),
      Promise.resolve().then(readDisk),
      Promise.resolve().then(readGpuFallback)
    ]);
    const raw = windowsResult.status === 'fulfilled'
      ? parsePowerShellOutput(windowsResult.value)
      : {};
    if (!Array.isArray(raw.gpus) || !raw.gpus.length) {
      raw.gpus = gpuFallbackResult.status === 'fulfilled' && Array.isArray(gpuFallbackResult.value)
        ? gpuFallbackResult.value
        : [];
    }
    if (!(finiteNumber(raw.memory?.totalBytes) > 0) || !(finiteNumber(raw.memory?.freeBytes) >= 0)) {
      try {
        const os = require('node:os');
        raw.memory = { totalBytes: os.totalmem(), freeBytes: os.freemem() };
      } catch {}
    }
    let disks = diskResult.status === 'fulfilled' && Array.isArray(diskResult.value)
      ? diskResult.value
      : [];
    if (!disks.some(row => finiteNumber(row?.freeBytes) >= 0)) {
      disks = disksFromLogicalVolumes(options.gamePath, raw.logicalDisks);
    }
    const items = [
      safeItem('display', () => refreshRateItem(raw.refreshRate || {})),
      safeItem('gameMode', () => gameModeItem(raw.gameMode?.value)),
      safeItem('capture', () => captureItem(raw.capture || {})),
      safeItem('disk', () => diskItem(disks)),
      safeItem('power', () => powerItem(raw.power || {})),
      safeItem('memory', () => memoryItem(raw.memory || {})),
      safeItem('gpu', () => gpuItem({ gpus: raw.gpus || [] }))
    ];
    const report = summarize(items, new Date(startedAt).toISOString());
    Object.defineProperty(report, 'elapsedMs', {
      value: Math.max(0, Date.now() - startedAt),
      enumerable: false
    });
    return report;
  }

  return {
    run,
    summarize,
    refreshRateItem,
    gameModeItem,
    captureItem,
    diskItem,
    powerItem,
    memoryItem,
    gpuItem,
    unknownItem,
    parsePowerShellOutput,
    readNvidiaSmi,
    disksFromLogicalVolumes,
    formatGpuDriverVersion,
    isVirtualGpu,
    isDiscreteGpu,
    constants: { GB, LOW_DISK_BYTES, LOW_MEMORY_BYTES, HIGH_MEMORY_USE_PERCENT, WINDOWS_SCRIPT }
  };
});
