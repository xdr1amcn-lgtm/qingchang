'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);
const TOOL_NAME = 'nvidiaProfileInspector.exe';
const PROFILE_NAME = 'Delta Force';
const GAME_EXECUTABLE = 'DeltaForceClient-Win64-Shipping.exe';
const BACKUP_DIRECTORY = 'nvidia-backups';
const TARGET_DIRECTORY = 'nvidia-presets';

const COMMON = Object.freeze({
  1675263: 1,
  1686376: 1,
  3066610: 0,
  5912412: 2525368439,
  6600001: 1,
  6714153: 0,
  8102046: 1,
  8703344: 1,
  10011052: 0,
  11041231: 138504007,
  11306135: 4294967295,
  15151633: 1,
  269553971: 1,
  274197361: 1,
  276089202: 0,
  277041154: 0,
  550932728: 0,
  553505273: 0,
  6524559: 0
});

const PRESETS = Object.freeze({
  performance: Object.freeze({
    ...COMMON,
    13510289: 20,
    276652957: 0,
    279476652: 1,
    279476687: 1,
    549528094: 2
  }),
  clarity: Object.freeze({
    ...COMMON,
    13510289: 0,
    276652957: 2,
    279476652: 0,
    279476687: 0,
    549528094: 0
  })
});

const DLSS_MODEL = Object.freeze({
  off: 0,
  C: 3,
  J: 10,
  K: 11,
  L: 12,
  M: 13
});

const DLSS_OVERRIDE_ID = 0x10e41e01;
const DLSS_PRESET_ID = 0x10e41df3;
const DLAA_ENABLED_ID = 0x10e41df4;
const DLSS_IDS = Object.freeze([DLSS_OVERRIDE_ID, DLSS_PRESET_ID, DLAA_ENABLED_ID]);

const PRESET_LABELS = Object.freeze({
  clarity: '清晰流畅',
  performance: '性能优先'
});

const MODEL_LABELS = Object.freeze({
  off: '关闭驱动模型覆盖',
  C: 'C 模型',
  J: 'J 模型',
  K: 'K 模型',
  L: 'L 模型',
  M: 'M 模型'
});

function xmlEscape(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;'
  })[character]);
}

function profileXml(name, executables, settings) {
  return `  <Profile>\r\n    <ProfileName>${xmlEscape(name)}</ProfileName>\r\n    <Executeables>${executables.map(value => `<string>${xmlEscape(value)}</string>`).join('')}</Executeables>\r\n    <Settings>\r\n${Object.entries(settings).map(([id, value]) =>
    `      <ProfileSetting><SettingNameInfo /><SettingID>${id}</SettingID><SettingValue>${value}</SettingValue><ValueType>Dword</ValueType></ProfileSetting>`
  ).join('\r\n')}\r\n    </Settings>\r\n  </Profile>`;
}

function normalizeExecutable(value) {
  const executable = String(value || '').trim();
  const basename = path.basename(executable);
  if (!/^[\w. -]+\.exe$/i.test(basename) || basename.length > 120) {
    throw new Error('请先选择《三角洲行动》的游戏程序');
  }
  return { executable, basename };
}

function dlssSettings(model, dlaa) {
  if (!Object.hasOwn(DLSS_MODEL, model)) throw new Error('未知的 DLSS 模型');
  if (typeof dlaa !== 'boolean') throw new Error('DLAA 开关状态无效');
  const enabled = model !== 'off' || dlaa;
  return {
    [DLSS_OVERRIDE_ID]: enabled ? 1 : 0,
    [DLSS_PRESET_ID]: DLSS_MODEL[model],
    [DLAA_ENABLED_ID]: dlaa ? 1 : 0
  };
}

function buildNip({ preset, model, executable, dlaa = false }) {
  if (!Object.hasOwn(PRESETS, preset)) throw new Error('未知的 NVIDIA 驱动方案');
  const normalized = normalizeExecutable(executable);
  const gameSettings = dlssSettings(model, dlaa);
  const xml = `<?xml version="1.0" encoding="utf-16"?>\r\n<ArrayOfProfile>\r\n${profileXml('Base Profile', [], PRESETS[preset])}\r\n${profileXml(PROFILE_NAME, [normalized.basename], gameSettings)}\r\n</ArrayOfProfile>\r\n`;
  return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(xml, 'utf16le')]);
}

function decodeNipBuffer(buffer) {
  if (!Buffer.isBuffer(buffer)) throw new Error('驱动配置回读结果无效');
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.subarray(2).toString('utf16le');
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    const swapped = Buffer.allocUnsafe(buffer.length - 2);
    for (let index = 2; index + 1 < buffer.length; index += 2) {
      swapped[index - 2] = buffer[index + 1];
      swapped[index - 1] = buffer[index];
    }
    return swapped.toString('utf16le');
  }
  const utf8 = buffer.toString('utf8').replace(/^\uFEFF/, '');
  if (utf8.includes('<')) return utf8;
  return buffer.toString('utf16le').replace(/^\uFEFF/, '');
}

function numberValue(value) {
  const text = String(value ?? '').trim();
  if (/^0x[0-9a-f]+$/i.test(text)) return Number.parseInt(text.slice(2), 16);
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function firstElement(xml, name) {
  const match = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return match ? match[1].trim() : '';
}

function parseNipProfiles(buffer) {
  const xml = decodeNipBuffer(buffer).replace(/^\uFEFF/, '');
  const profiles = [];
  for (const match of xml.matchAll(/<Profile(?:\s[^>]*)?>([\s\S]*?)<\/Profile>/gi)) {
    const body = match[1];
    const name = firstElement(body, 'ProfileName');
    const executeables = [...body.matchAll(/<string(?:\s[^>]*)?>([\s\S]*?)<\/string>/gi)]
      .map(item => item[1].trim())
      .filter(Boolean);
    const settings = {};
    for (const setting of body.matchAll(/<ProfileSetting(?:\s[^>]*)?>([\s\S]*?)<\/ProfileSetting>/gi)) {
      const id = numberValue(firstElement(setting[1], 'SettingID'));
      const value = numberValue(firstElement(setting[1], 'SettingValue'));
      if (Number.isFinite(id)) settings[id] = value;
    }
    profiles.push({ name, executeables, settings });
  }
  return profiles;
}

function expectedProfileSettings(options) {
  const normalized = normalizeExecutable(options.executable);
  if (!Object.hasOwn(PRESETS, options.preset)) throw new Error('未知的 NVIDIA 驱动方案');
  return {
    base: { ...PRESETS[options.preset] },
    game: dlssSettings(options.model, options.dlaa === true),
    executable: normalized.basename
  };
}

function expectedFromNip(buffer) {
  const xml = decodeNipBuffer(buffer);
  if (!/<ArrayOfProfile\b/i.test(xml)) {
    throw new Error('备份文件格式无效，无法作为恢复基准');
  }
  const profiles = parseNipProfiles(buffer);
  if (!profiles.length) {
    return { base: null, game: null, executable: '', allowEmpty: true };
  }
  const base = profiles.find(profile => profile.name === 'Base Profile') || null;
  const game = profiles.find(profile => profile.name === PROFILE_NAME) ||
    profiles.find(profile => profile.executeables.some(value => path.basename(value).toLowerCase() === GAME_EXECUTABLE.toLowerCase())) ||
    null;
  return {
    base: base ? { ...base.settings } : null,
    game: game ? Object.fromEntries(DLSS_IDS.filter(id => Object.hasOwn(game.settings, id)).map(id => [id, game.settings[id]])) : null,
    executable: game?.executeables?.[0] ? path.basename(game.executeables[0]) : '',
    allowEmpty: !base && !game
  };
}

function verifyNipReadback(buffer, expected) {
  try {
    const wanted = Buffer.isBuffer(expected)
      ? expectedFromNip(expected)
      : expected && (Object.hasOwn(expected, 'base') || Object.hasOwn(expected, 'game'))
        ? expected
        : expectedProfileSettings(expected);
    const xml = decodeNipBuffer(buffer);
    const profiles = parseNipProfiles(buffer);
    const base = profiles.find(profile => profile.name === 'Base Profile');
    const game = profiles.find(profile => profile.name === PROFILE_NAME) ||
      (wanted.executable
        ? profiles.find(profile => profile.executeables.some(value => path.basename(value).toLowerCase() === String(wanted.executable).toLowerCase()))
        : null);
    const mismatches = [];
    if (!/<ArrayOfProfile\b/i.test(xml)) {
      mismatches.push('驱动配置回读文件损坏，未找到可核验的设置');
    } else if (!profiles.length && !wanted.allowEmpty) {
      mismatches.push('驱动配置回读文件损坏，未找到可核验的设置');
    }
    if (wanted.base) {
      if (!base) mismatches.push('缺少驱动方案回读');
      else {
        for (const [id, value] of Object.entries(wanted.base)) {
          if (base.settings[id] !== value) mismatches.push(`驱动方案 ${id}`);
        }
      }
    }
    if (wanted.game) {
      if (!game) mismatches.push('缺少《三角洲行动》游戏配置回读');
      else {
        if (wanted.executable && !game.executeables.some(value => path.basename(value).toLowerCase() === String(wanted.executable).toLowerCase())) {
          mismatches.push('游戏程序名称');
        }
        for (const [id, value] of Object.entries(wanted.game)) {
          if (game.settings[id] !== value) mismatches.push(`DLSS 设置 ${id}`);
        }
      }
    }
    return {
      status: mismatches.length ? 'mismatch' : 'verified',
      verified: mismatches.length === 0,
      mismatches,
      ...((!/<ArrayOfProfile\b/i.test(xml) || (!profiles.length && !wanted.allowEmpty)) ? { error: '驱动配置回读文件损坏，未找到可核验的设置' } : {})
    };
  } catch (error) {
    return {
      status: 'mismatch',
      verified: false,
      mismatches: [String(error?.message || '驱动配置回读失败').slice(0, 180)],
      error: String(error?.message || '驱动配置回读失败').slice(0, 180)
    };
  }
}

function validExecutable(file, options = {}) {
  const exists = typeof options.exists === 'function' ? options.exists : fs.existsSync;
  const value = String(file || '').trim();
  if (!value || path.extname(value).toLowerCase() !== '.exe') return false;
  try {
    return exists(value) === true;
  } catch {
    return false;
  }
}

function pushCandidate(list, value, sourceLabel) {
  const file = String(value || '').trim().replace(/^"|"$/g, '');
  if (file) list.push({ executable: file, sourceLabel });
}

function parseRegistryOutput(output) {
  const values = [];
  for (const line of String(output || '').split(/\r?\n/)) {
    const match = line.match(/^\s*(?:InstallLocation|UninstallString|DisplayIcon|ExecutablePath|Path)\s+REG_\w+\s+(.+?)\s*$/i);
    if (match) values.push(match[1]);
    else {
      try {
        const parsed = JSON.parse(line);
        if (parsed) values.push(parsed);
      } catch {}
    }
  }
  return values.flatMap(item => typeof item === 'object' ? Object.values(item) : [item]).filter(Boolean).map(String);
}

async function defaultProcessExecutables() {
  if (process.platform !== 'win32') return [];
  const executable = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  try {
    const { stdout } = await execFileAsync(executable, [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `(Get-CimInstance Win32_Process -Filter "Name='${GAME_EXECUTABLE}'" -ErrorAction SilentlyContinue | ForEach-Object { $_.ExecutablePath }) | ConvertTo-Json -Compress`
    ], { windowsHide: true, timeout: 6000, maxBuffer: 256 * 1024, encoding: 'utf8' });
    const text = stdout.trim();
    if (!text) return [];
    const parsed = JSON.parse(text);
    return (Array.isArray(parsed) ? parsed : [parsed]).map(String);
  } catch {
    return [];
  }
}

async function defaultRegistryCandidates() {
  if (process.platform !== 'win32') return [];
  const executable = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const roots = [
    'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKCU:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall'
  ];
  const script = roots.map(root => `Get-ChildItem '${root}' -ErrorAction SilentlyContinue | Get-ItemProperty -ErrorAction SilentlyContinue`).join(';') +
    ";Get-ChildItem 'HKCU:\\SOFTWARE\\Tencent' -Recurse -ErrorAction SilentlyContinue | ForEach-Object { Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue }";
  try {
    const { stdout } = await execFileAsync(executable, [
      '-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
      `$items=${script}; $items | Where-Object { $_.DisplayName -match '三角洲|Delta.?Force|WeGame' -or $_.PSPath -match '三角洲|Delta.?Force|WeGame' } | ForEach-Object { [pscustomobject]@{InstallLocation=[string]$_.InstallLocation;UninstallString=[string]$_.UninstallString;DisplayIcon=[string]$_.DisplayIcon;Path=[string]$_.Path} } | ConvertTo-Json -Compress`
    ], { windowsHide: true, timeout: 9000, maxBuffer: 512 * 1024, encoding: 'utf8' });
    const text = stdout.trim();
    if (!text) return [];
    const parsed = JSON.parse(text);
    return (Array.isArray(parsed) ? parsed : [parsed]).flatMap(item => Object.values(item || {})).map(String).filter(Boolean);
  } catch {
    return [];
  }
}

function executableFromCandidate(candidate) {
  if (!candidate) return '';
  const text = typeof candidate === 'object'
    ? candidate.executable || candidate.path || candidate.file || candidate.InstallLocation || ''
    : String(candidate);
  if (path.basename(text).toLowerCase() === GAME_EXECUTABLE.toLowerCase()) return text;
  if (path.extname(text).toLowerCase() === '.exe') {
    const folder = path.dirname(text);
    return path.join(folder, 'Game', 'DeltaForce', 'Binaries', 'Win64', GAME_EXECUTABLE);
  }
  return path.join(text, 'Game', 'DeltaForce', 'Binaries', 'Win64', GAME_EXECUTABLE);
}

async function detectDeltaForceExecutable(options = {}) {
  const exists = typeof options.exists === 'function' ? options.exists : fs.existsSync;
  const readdir = typeof options.readdir === 'function' ? options.readdir : fs.readdirSync;
  const processPaths = typeof options.processPaths === 'function'
    ? options.processPaths
    : defaultProcessExecutables;
  const registryPaths = typeof options.registryPaths === 'function'
    ? options.registryPaths
    : defaultRegistryCandidates;
  const driveRoots = typeof options.driveRoots === 'function'
    ? options.driveRoots
    : () => {
      const roots = [];
      for (let code = 65; code <= 90; code++) {
        const root = `${String.fromCharCode(code)}:\\`;
        try {
          if (fs.existsSync(root)) roots.push(root);
        } catch {}
      }
      return roots;
    };

  const candidates = [];
  pushCandidate(candidates, options.savedExecutable, '手动选择');

  try {
    for (const executable of await processPaths()) pushCandidate(candidates, executable, '正在运行的游戏');
  } catch {}
  try {
    for (const candidate of parseRegistryOutput(await registryPaths())) {
      pushCandidate(candidates, executableFromCandidate(candidate), '游戏安装记录');
    }
  } catch {}

  let roots = [];
  try {
    roots = (await driveRoots()).map(String).filter(Boolean);
  } catch {}
  const suffixes = [
    ['WeGameApps', 'rail_apps'],
    ['Program Files', 'WeGameApps', 'rail_apps'],
    ['Program Files (x86)', 'WeGameApps', 'rail_apps'],
    ['Tencent', 'WeGameApps', 'rail_apps']
  ];
  for (const root of roots) {
    for (const suffix of suffixes) {
      const rail = path.join(root, ...suffix);
      try {
        for (const entry of readdir(rail, { withFileTypes: true })) {
          const name = String(entry?.name || entry || '');
          if (!/三角洲|delta.?force/i.test(name)) continue;
          const base = path.join(rail, name);
          pushCandidate(candidates, path.join(base, 'Game', 'DeltaForce', 'Binaries', 'Win64', GAME_EXECUTABLE), 'WeGame 安装目录');
        }
      } catch {}
    }
    for (const suffix of [
      ['SteamLibrary', 'steamapps', 'common', 'Delta Force'],
      ['Program Files (x86)', 'Steam', 'steamapps', 'common', 'Delta Force'],
      ['SteamLibrary', 'steamapps', 'common', 'DeltaForce']
    ]) {
      pushCandidate(candidates, path.join(root, ...suffix, 'Game', 'DeltaForce', 'Binaries', 'Win64', GAME_EXECUTABLE), 'Steam 安装目录');
    }
    for (const suffix of [['Games', 'Delta Force'], ['Games', 'DeltaForce'], ['Delta Force']]) {
      pushCandidate(candidates, path.join(root, ...suffix, 'Game', 'DeltaForce', 'Binaries', 'Win64', GAME_EXECUTABLE), '本地游戏目录');
    }
  }

  for (const candidate of candidates) {
    if (validExecutable(candidate.executable, { exists })) {
      return {
        found: true,
        executable: candidate.executable,
        sourceLabel: candidate.sourceLabel
      };
    }
  }
  return {
    found: false,
    executable: '',
    sourceLabel: '未自动找到'
  };
}

function toolSource() {
  const packaged = process.resourcesPath ? path.join(process.resourcesPath, 'nvidia-profile-inspector') : '';
  if (packaged && fs.existsSync(path.join(packaged, TOOL_NAME))) return packaged;
  return path.join(__dirname, 'vendor', 'nvidia-profile-inspector');
}

function prepareTool(userDataPath) {
  const source = toolSource();
  const target = path.join(userDataPath, 'nvidia-profile-inspector');
  fs.mkdirSync(target, { recursive: true });
  for (const filename of [TOOL_NAME, `${TOOL_NAME}.config`, 'Reference.xml', 'LICENSE.txt']) {
    const from = path.join(source, filename);
    if (!fs.existsSync(from)) throw new Error('轻场缺少 NVIDIA 配置工具文件，请重新安装完整版本');
    const to = path.join(target, filename);
    if (!fs.existsSync(to) || fs.statSync(from).size !== fs.statSync(to).size) {
      fs.copyFileSync(from, to);
    }
  }
  return { executable: path.join(target, TOOL_NAME), folder: target };
}

async function runTool(executable, folder, args, timeout = 60000) {
  await execFileAsync(executable, args, {
    cwd: folder,
    windowsHide: true,
    timeout,
    maxBuffer: 1024 * 1024
  });
}

function uniqueFile(folder, prefix, extension = '.nip') {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  let candidate = path.join(folder, `${prefix}-${stamp}${extension}`);
  let index = 1;
  while (fs.existsSync(candidate)) {
    candidate = path.join(folder, `${prefix}-${stamp}-${index++}${extension}`);
  }
  return candidate;
}

async function exportCustomized(tool, destinationFolder) {
  const before = new Set(fs.readdirSync(tool.folder).filter(name => name.toLowerCase().endsWith('.nip')));
  await runTool(tool.executable, tool.folder, ['-exportCustomized']);
  let created = '';
  for (let attempt = 0; attempt < 150; attempt++) {
    const files = fs.readdirSync(tool.folder)
      .filter(name => name.toLowerCase().endsWith('.nip') && !before.has(name))
      .map(name => path.join(tool.folder, name))
      .sort((left, right) => fs.statSync(right).mtimeMs - fs.statSync(left).mtimeMs);
    created = files[0] || '';
    if (created) break;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  if (!created) throw new Error('没有取得当前驱动配置备份，已停止写入');
  fs.mkdirSync(destinationFolder, { recursive: true });
  const destination = uniqueFile(destinationFolder, 'nvidia-original');
  fs.copyFileSync(created, destination);
  return destination;
}

async function openToolWithPreset(tool, file) {
  await new Promise((resolve, reject) => {
    const args = file ? [file] : [];
    const child = spawn(tool.executable, args, {
      cwd: tool.folder,
      detached: true,
      stdio: 'ignore',
      windowsHide: false
    });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

function createNativeNvidiaAdapter(options = {}) {
  const userDataPath = path.resolve(String(options.userDataPath || ''));
  const smokeMode = options.smokeMode === true;
  const logger = options.logger && typeof options.logger === 'object' ? options.logger : null;
  const progress = typeof options.progress === 'function' ? options.progress : () => {};
  let lastSmokeOptions = null;
  let smokeBackup = '';
  let smokeReadback = null;

  async function supported() {
    if (smokeMode) return true;
    return process.platform === 'win32' &&
      fs.existsSync(path.join(process.env.WINDIR || process.env.SystemRoot || 'C:\\Windows', 'System32', 'nvapi64.dll'));
  }

  async function detect(savedExecutable) {
    if (smokeMode) {
      return {
        found: true,
        executable: 'D:\\Games\\Delta Force\\Game\\DeltaForce\\Binaries\\Win64\\DeltaForceClient-Win64-Shipping.exe',
        sourceLabel: '游戏安装记录'
      };
    }
    return detectDeltaForceExecutable({
      savedExecutable,
      ...options.detection
    });
  }

  async function backup() {
    if (smokeMode) {
      smokeBackup = path.join(userDataPath, BACKUP_DIRECTORY, 'nvidia-original-acceptance.nip');
      return { file: smokeBackup, createdAt: Date.now(), simulated: true };
    }
    const tool = prepareTool(userDataPath);
    const destination = path.join(userDataPath, BACKUP_DIRECTORY);
    const file = await exportCustomized(tool, destination);
    return { file, createdAt: Date.now(), tool };
  }

  async function prepareTarget(input) {
    if (smokeMode) {
      lastSmokeOptions = { ...input };
      smokeReadback = null;
      return path.join(userDataPath, TARGET_DIRECTORY, 'nvidia-acceptance.nip');
    }
    const folder = path.join(userDataPath, TARGET_DIRECTORY);
    fs.mkdirSync(folder, { recursive: true });
    const file = uniqueFile(folder, `qingchang-${input.preset}-${input.model}${input.dlaa ? '-dlaa' : ''}`);
    fs.writeFileSync(file, buildNip(input));
    return file;
  }

  async function importPreset(file, tool) {
    if (smokeMode) return { ok: true, mode: 'simulated' };
    try {
      const activeTool = tool || prepareTool(userDataPath);
      await runTool(activeTool.executable, activeTool.folder, ['-silentImport', file]);
      return { ok: true, mode: 'silent' };
    } catch (error) {
      logger?.warn?.('nvidia', 'silent-import-failed', {
        message: String(error?.message || error).slice(0, 500)
      });
      return {
        ok: false,
        mode: 'manual',
        error: String(error?.message || '静默导入失败').slice(0, 500)
      };
    }
  }

  async function openManual(file, tool) {
    if (smokeMode) return { ok: true, simulated: true };
    const activeTool = tool || prepareTool(userDataPath);
    await openToolWithPreset(activeTool, file);
    return { ok: true };
  }

  async function readback(tool) {
    if (smokeMode) {
      return smokeReadback || buildNip(lastSmokeOptions || {
        preset: 'clarity',
        model: 'K',
        executable: 'DeltaForceClient-Win64-Shipping.exe',
        dlaa: true
      });
    }
    const activeTool = tool || prepareTool(userDataPath);
    const tempDir = path.join(userDataPath, 'nvidia-readback');
    const file = await exportCustomized(activeTool, tempDir);
    try {
      return fs.readFileSync(file);
    } finally {
      try { fs.rmSync(file, { force: true }); } catch {}
    }
  }

  async function readFile(file) {
    if (smokeMode && file === smokeBackup && lastSmokeOptions) {
      smokeReadback = buildNip({
        preset: 'clarity',
        model: 'C',
        executable: lastSmokeOptions.executable,
        dlaa: false
      });
      return smokeReadback;
    }
    return fs.readFileSync(file);
  }

  async function assertFile(file) {
    const root = userDataPath.toLowerCase();
    const absolute = path.resolve(String(file || ''));
    if (!absolute.toLowerCase().startsWith(root + path.sep) || !fs.existsSync(absolute)) {
      if (smokeMode && absolute === smokeBackup) return absolute;
      throw new Error('找不到可恢复的 NVIDIA 配置备份');
    }
    return absolute;
  }

  async function openInspector() {
    if (smokeMode) return { ok: true, simulated: true };
    const tool = prepareTool(userDataPath);
    await openToolWithPreset(tool, '');
    return { ok: true };
  }

  return {
    supported,
    detect,
    backup,
    prepareTarget,
    importPreset,
    openManual,
    readback,
    readFile,
    assertFile,
    openInspector,
    progress
  };
}

function summarizeResult(options) {
  return `NVIDIA 驱动（${PRESET_LABELS[options.preset] || options.preset}） + ${MODEL_LABELS[options.model] || options.model}${options.dlaa ? ' + DLAA' : ''}`;
}

function createNvidiaIntegrationController(options = {}) {
  const adapter = options.adapter || createNativeNvidiaAdapter(options);
  const logger = options.logger && typeof options.logger === 'object' ? options.logger : null;
  const now = typeof options.now === 'function' ? options.now : Date.now;
  let busy = false;

  function announce(stage, percent, message) {
    try {
      Promise.resolve(adapter.progress?.({
        stage,
        percent: Math.max(0, Math.min(100, Math.round(percent))),
        message
      })).catch(() => {});
    } catch {}
  }

  function validate(input) {
    if (!input || typeof input !== 'object') throw new Error('NVIDIA 方案参数无效');
    if (!Object.hasOwn(PRESETS, input.preset)) throw new Error('驱动方案无效');
    if (!Object.hasOwn(DLSS_MODEL, input.model)) throw new Error('DLSS 模型无效');
    if (typeof input.dlaa !== 'boolean') throw new Error('DLAA 开关状态无效');
    const normalized = normalizeExecutable(input.executable);
    return {
      preset: input.preset,
      model: input.model,
      dlaa: input.dlaa,
      executable: normalized.executable,
      basename: normalized.basename
    };
  }

  async function status(savedExecutable = '') {
    const supported = await adapter.supported();
    if (!supported) {
      return {
        supported: false,
        reason: '当前电脑未检测到可用的 NVIDIA 驱动',
        found: false,
        executable: '',
        sourceLabel: '未自动找到',
        checkedAt: now()
      };
    }
    const detection = await adapter.detect(String(savedExecutable || '').slice(0, 1000));
    return {
      supported: true,
      reason: '',
      found: detection.found === true,
      executable: detection.found ? detection.executable : '',
      sourceLabel: detection.sourceLabel || (detection.found ? '自动找到' : '未自动找到'),
      checkedAt: now()
    };
  }

  async function apply(input) {
    if (busy) throw new Error('正在应用 NVIDIA 驱动设置，请稍候');
    const normalized = validate(input);
    busy = true;
    let backup = null;
    try {
      if (!await adapter.supported()) throw new Error('当前电脑未检测到可用的 NVIDIA 驱动');
      announce('backup', 18, '正在备份原配置');
      backup = await adapter.backup();
      if (!backup?.file) throw new Error('没有取得原配置备份，已停止写入驱动');

      announce('write', 48, '正在写入驱动');
      const target = await adapter.prepareTarget(normalized);
      const imported = await adapter.importPreset(target, backup.tool);

      if (!imported?.ok) {
        announce('manual', 70, '静默写入未完成，正在打开配置工具');
        await adapter.openManual(target, backup.tool);
        const result = {
          ok: true,
          status: 'imported-unverified',
          verified: false,
          backup: backup.file,
          target,
          summary: summarizeResult(normalized),
          message: '配置已交给 NVIDIA 配置工具，请完成导入后重新回读核验',
          at: now()
        };
        announce('done', 100, '已提交导入，等待复核');
        return result;
      }

      announce('readback', 78, '正在回读核验');
      let verified;
      try {
        const exported = await adapter.readback(backup.tool);
        verified = verifyNipReadback(exported, normalized);
      } catch (error) {
        verified = {
          status: 'mismatch',
          verified: false,
          mismatches: [String(error?.message || '驱动配置回读失败').slice(0, 180)]
        };
      }
      const result = {
        ok: true,
        status: verified.verified ? 'verified' : 'imported-unverified',
        verified: verified.verified,
        mismatches: verified.mismatches || [],
        backup: backup.file,
        target,
        summary: summarizeResult(normalized),
        message: verified.verified
          ? '驱动配置已写入并回读一致，进入游戏后可在画面中确认效果'
          : '导入请求已提交，但回读尚未一致，请重新核验',
        at: now()
      };
      announce('done', 100, verified.verified ? '已写入并核验' : '已提交导入，等待复核');
      logger?.info?.('nvidia', 'preset-applied', {
        status: result.status,
        preset: normalized.preset,
        model: normalized.model,
        dlaa: normalized.dlaa
      });
      return result;
    } catch (error) {
      announce('failed', 100, '应用未完成');
      logger?.error?.('nvidia', 'preset-apply-failed', {
        message: String(error?.message || error).slice(0, 500)
      });
      return {
        ok: false,
        status: 'failed',
        verified: false,
        backup: backup?.file || '',
        message: String(error?.message || 'NVIDIA 驱动设置未完成').slice(0, 500),
        at: now()
      };
    } finally {
      busy = false;
    }
  }

  async function recheck(input) {
    const normalized = validate(input);
    if (!await adapter.supported()) throw new Error('当前电脑未检测到可用的 NVIDIA 驱动');
    announce('readback', 55, '正在重新回读核验');
    const exported = await adapter.readback();
    const verified = verifyNipReadback(exported, normalized);
    announce('done', 100, verified.verified ? '回读核验通过' : '回读仍不一致');
    return {
      status: verified.verified ? 'verified' : 'mismatch',
      verified: verified.verified,
      mismatches: verified.mismatches,
      summary: summarizeResult(normalized),
      message: verified.verified ? '回读确认驱动参数与所选方案一致' : '回读结果仍与所选方案不一致',
      at: now()
    };
  }

  async function restore(file) {
    if (busy) throw new Error('正在应用 NVIDIA 驱动设置，请稍候');
    busy = true;
    try {
      if (!await adapter.supported()) throw new Error('当前电脑未检测到可用的 NVIDIA 驱动');
      const backupFile = await adapter.assertFile(file);
      const expected = await adapter.readFile(backupFile);
      announce('restore', 35, '正在恢复原驱动配置');
      const imported = await adapter.importPreset(backupFile);
      if (!imported?.ok) {
        await adapter.openManual(backupFile);
        announce('done', 100, '已打开原配置，等待复核');
        return {
          ok: true,
          status: 'imported-unverified',
          verified: false,
          message: '原配置已交给 NVIDIA 配置工具，完成导入后请重新回读',
          at: now()
        };
      }
      announce('readback', 78, '正在回读确认恢复结果');
      const exported = await adapter.readback();
      const verified = verifyNipReadback(exported, expected);
      announce('done', 100, verified.verified ? '原驱动配置已恢复' : '恢复请求已提交，等待复核');
      return {
        ok: true,
        status: verified.verified ? 'verified' : 'imported-unverified',
        verified: verified.verified,
        mismatches: verified.mismatches || [],
        message: verified.verified ? '原驱动配置已恢复并核验' : '恢复请求已提交，但回读尚未一致',
        at: now()
      };
    } catch (error) {
      announce('failed', 100, '恢复未完成');
      return {
        ok: false,
        status: 'failed',
        verified: false,
        message: String(error?.message || '原驱动配置未恢复').slice(0, 500),
        at: now()
      };
    } finally {
      busy = false;
    }
  }

  return {
    status,
    apply,
    recheck,
    restore,
    openInspector: () => adapter.openInspector()
  };
}

module.exports = {
  DLSS_MODEL,
  PRESETS,
  DLSS_OVERRIDE_ID,
  DLSS_PRESET_ID,
  DLAA_ENABLED_ID,
  buildNip,
  decodeNipBuffer,
  parseNipProfiles,
  verifyNipReadback,
  detectDeltaForceExecutable,
  createNativeNvidiaAdapter,
  createNvidiaIntegrationController,
  expectedProfileSettings,
  expectedFromNip,
  summarizeResult,
  prepareTool
};
