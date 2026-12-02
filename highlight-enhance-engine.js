'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFile } = require('node:child_process');

const DISK_GUARD_BYTES = 1.5 * 1024 * 1024 * 1024;
const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.m4a', '.flac', '.ogg']);
const MAX_AUDIO_BYTES = 256 * 1024 * 1024;
const RIFE_BLOCK_FRAMES = 60;
const ENDING_SOURCE_FRAMES = 4;
const ENDING_ANALYSIS_WIDTH = 160;
const ENDING_ANALYSIS_HEIGHT = 90;
const BUILTIN_SFX = Object.freeze([
  { id: 'bass-drop', name: '重低音冲击', description: '抽刀停格时落下一记深沉低音', fileName: 'bass-drop.wav' },
  { id: 'time-stop', name: '时间停止', description: '清亮短音迅速下潜，适合凝固瞬间', fileName: 'time-stop.wav' },
  { id: 'heartbeat', name: '心跳低鸣', description: '两次低缓心跳，适合残局安静收尾', fileName: 'heartbeat.wav' }
]);

function finite(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, finite(value, minimum)));
}

function round(value, digits = 3) {
  const scale = 10 ** digits;
  return Math.round(finite(value) * scale) / scale;
}

function even(value) {
  const number = Math.max(2, Math.round(finite(value)));
  return number - (number % 2);
}

function targetFpsFor(frameMode, sourceFps) {
  if (frameMode === 'platform60') return 60;
  if (frameMode === 'high120') return 120;
  return Math.max(1, round(finite(sourceFps, 30), 3));
}

function interpolationFactor(sourceFps, targetFps) {
  const source = Math.max(1, finite(sourceFps, 30));
  const target = Math.max(1, finite(targetFps, source));
  if (source >= target - 2) return 1;
  if (target >= 115) return source >= 58 ? 2 : 4;
  return source >= 58 ? 1 : 2;
}

function buildRifeBlockPlan({ inSec, outSec, sourceFps, targetFps, maxFrames = 60 } = {}) {
  const fps = Math.max(1, finite(sourceFps, 30));
  const factor = interpolationFactor(fps, targetFps);
  const target = Math.max(1, finite(targetFps, fps));
  const timelineFps = factor > 1 ? fps : target;
  const duration = Math.max(0, finite(outSec) - finite(inSec));
  const totalFrames = Math.max(1, Math.round(duration * timelineFps));
  const coreLimit = Math.max(1, Math.floor(finite(maxFrames, 60)));
  const blocks = [];
  for (let startFrame = 0; startFrame < totalFrames; startFrame += coreLimit) {
    const coreFrames = Math.min(coreLimit, totalFrames - startFrame);
    const previousFrames = startFrame > 0 ? 1 : 0;
    const nextFrames = startFrame + coreFrames < totalFrames ? 1 : 0;
    const inputFrames = previousFrames + coreFrames + nextFrames;
    blocks.push({
      index: blocks.length,
      startFrame,
      coreFrames,
      previousFrames,
      nextFrames,
      inputFrames,
      factor,
      timelineFps: round(timelineFps, 6),
      inputStartSec: round(Math.max(0, finite(inSec) + (startFrame - previousFrames) / timelineFps), 6),
      coreOutputStart: previousFrames * factor,
      coreOutputFrames: coreFrames * factor,
      rifeOutputFrames: factor > 1
        ? (nextFrames ? (inputFrames - 1) * factor + 1 : inputFrames * factor)
        : inputFrames
    });
  }
  return { totalFrames, factor, timelineFps: round(timelineFps, 6), blocks };
}

function buildBlockExtractArguments({ sourcePath, block, width, height, sourceFps, outputPattern }) {
  const outputWidth = even(width);
  const outputHeight = even(height);
  return [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
    '-ss', finite(block.inputStartSec).toFixed(6),
    '-i', sourcePath,
    '-frames:v', String(block.inputFrames),
    '-vf', `fps=${round(finite(block.timelineFps, sourceFps || 30), 6)},scale=${outputWidth}:${outputHeight}:force_original_aspect_ratio=increase:flags=lanczos,crop=${outputWidth}:${outputHeight},format=rgb24`,
    '-start_number', '1',
    outputPattern
  ];
}

function buildRifeArguments({ inputDirectory, outputDirectory, modelDir, outputFrames }) {
  return [
    '-i', inputDirectory,
    '-o', outputDirectory,
    '-m', modelDir,
    '-g', '0',
    '-j', '2:2:2',
    '-n', String(Math.max(2, Math.round(finite(outputFrames, 2)))),
    '-f', '%08d.png'
  ];
}

function buildRawFrameArguments({ inputPattern, inputFps }) {
  return [
    '-hide_banner', '-loglevel', 'error', '-nostdin',
    '-framerate', String(round(finite(inputFps, 60), 6)),
    '-start_number', '1',
    '-i', inputPattern,
    '-f', 'rawvideo',
    '-pix_fmt', 'bgr24',
    'pipe:1'
  ];
}

function buildFrameAnalysisArguments({ inputPattern, inputFps }) {
  return [
    '-hide_banner', '-loglevel', 'error', '-nostdin',
    '-framerate', String(round(finite(inputFps, 60), 6)),
    '-start_number', '1',
    '-i', inputPattern,
    '-vf', `scale=${ENDING_ANALYSIS_WIDTH}:${ENDING_ANALYSIS_HEIGHT}:flags=area,format=gray`,
    '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'
  ];
}

function frameDifferenceSeries(buffer, width = ENDING_ANALYSIS_WIDTH, height = ENDING_ANALYSIS_HEIGHT, sampleStride = 31) {
  const frameBytes = Math.max(1, Math.round(finite(width, ENDING_ANALYSIS_WIDTH))) *
    Math.max(1, Math.round(finite(height, ENDING_ANALYSIS_HEIGHT)));
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  const frameCount = Math.floor(bytes.length / frameBytes);
  if (frameCount < 2) return { frameCount, differences: [] };
  const stride = Math.max(1, Math.round(finite(sampleStride, 31)));
  const sampled = [];
  for (let offset = 0; offset < frameBytes; offset += stride) sampled.push(offset);
  const differences = [];
  for (let frame = 1; frame < frameCount; frame += 1) {
    const previous = (frame - 1) * frameBytes;
    const current = frame * frameBytes;
    let total = 0;
    for (const offset of sampled) total += Math.abs(bytes[current + offset] - bytes[previous + offset]);
    differences.push(total / sampled.length);
  }
  return { frameCount, differences };
}

function selectMotionIndices(differences, frameCount, wanted, { includeStart = true, includeEnd = true } = {}) {
  const count = Math.max(2, Math.round(finite(wanted, 2)));
  const total = Math.max(count, Math.round(finite(frameCount, count)));
  const values = Array.isArray(differences) ? differences.slice(0, total - 1) : [];
  const cumulative = new Float64Array(total);
  for (let index = 1; index < total; index += 1) {
    cumulative[index] = cumulative[index - 1] + Math.max(0, finite(values[index - 1], 0));
  }
  const motionTotal = cumulative[total - 1];
  const fractionFor = slot => {
    if (count === 1) return includeStart ? 0 : (includeEnd ? 1 : 0.5);
    if (includeStart && includeEnd) return slot / (count - 1);
    if (includeStart) return slot / count;
    if (includeEnd) return (slot + 1) / count;
    return (slot + 0.5) / count;
  };
  const minimum = includeStart ? 0 : Math.min(1, total - 1);
  const maximum = includeEnd ? total - 1 : Math.max(0, total - 2);
  if (!(motionTotal > 1e-9)) {
    return Array.from({ length: count }, (_unused, index) =>
      clamp(Math.round(fractionFor(index) * (total - 1)), minimum, maximum));
  }
  const selected = [];
  for (let slot = 0; slot < count; slot += 1) {
    const fraction = fractionFor(slot);
    const targetMotion = motionTotal * fraction;
    let low = slot === 0 ? minimum : selected[slot - 1] + 1;
    const remaining = count - slot - 1;
    let high = maximum - remaining;
    if (low > high) low = high;
    let lo = low;
    let hi = high;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (cumulative[mid] < targetMotion) lo = mid + 1;
      else hi = mid;
    }
    let best = lo;
    if (best > low && Math.abs(cumulative[best - 1] - targetMotion) <= Math.abs(cumulative[best] - targetMotion)) {
      best -= 1;
    }
    best = clamp(best, low, high);
    selected.push(best);
  }
  return selected;
}

function buildEndingIntervalPlan(sourceFrames, outputFrames) {
  const frames = Math.max(2, Math.round(finite(sourceFrames, ENDING_SOURCE_FRAMES)));
  const count = Math.max(frames, Math.round(finite(outputFrames, frames)));
  const intervals = [];
  for (let interval = 0; interval < frames - 1; interval += 1) {
    const startSlot = Math.floor(interval * count / (frames - 1));
    const endSlot = interval === frames - 2
      ? count
      : Math.floor((interval + 1) * count / (frames - 1));
    intervals.push({
      outputFrames: Math.max(2, endSlot - startSlot),
      includeStart: interval === 0,
      includeEnd: true
    });
  }
  return intervals;
}

function sanitizeAudioFile(file, kind, { fileSystem = fs } = {}) {
  if (kind !== 'bgm' && kind !== 'sfx' && kind !== 'custom') throw new Error('音频用途无效');
  const resolved = path.resolve(String(file || ''));
  if (!resolved || !fileSystem.existsSync(resolved)) throw new Error('选择的音频文件不存在，请重新选择');
  const extension = path.extname(resolved).toLowerCase();
  if (!AUDIO_EXTENSIONS.has(extension)) throw new Error('请选择 MP3、WAV、M4A、FLAC 或 OGG 音频');
  const info = fileSystem.statSync(resolved);
  if (!info.isFile() || info.size < 128 || info.size > MAX_AUDIO_BYTES) throw new Error('这个音频文件为空或过大，请换一个文件');
  return resolved;
}

async function probeAudioDuration(file, { ffmpegPath, execFileImpl = execFile } = {}) {
  if (!ffmpegPath) throw new Error('缺少内置音频处理程序');
  const resolved = sanitizeAudioFile(file, 'custom');
  const output = await new Promise((resolve, reject) => {
    execFileImpl(ffmpegPath, [
      '-hide_banner', '-nostdin', '-i', resolved,
      '-map', '0:a:0', '-t', '0.01', '-f', 'null',
      process.platform === 'win32' ? 'NUL' : '/dev/null'
    ], { windowsHide: true, timeout: 15000, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
      if (error && !stderr) reject(error);
      else resolve({ stdout: String(stdout || ''), stderr: String(stderr || ''), error });
    });
  });
  const match = output.stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/i);
  if (!match) throw new Error('读不到这个音频的时长，请换一个文件');
  const durationSec = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  if (!(durationSec > 0)) throw new Error('这个音频文件为空，请换一个文件');
  return {
    path: resolved,
    fileName: path.basename(resolved),
    durationSec: round(durationSec, 3)
  };
}

function listBuiltinSfx(sfxDirectory, { fileSystem = fs } = {}) {
  return BUILTIN_SFX.map(item => {
    const filePath = path.join(path.resolve(sfxDirectory), item.fileName);
    if (!fileSystem.existsSync(filePath)) throw new Error(`内置音效缺失：${item.name}`);
    return {
      id: item.id,
      name: item.name,
      description: item.description,
      filePath,
      previewUrl: pathToFileURL(filePath).href
    };
  });
}

function resolveEndingAnchor(segment, ending) {
  if (!ending?.enabled || !segment) return null;
  const fps = Math.max(1, finite(segment.fps, 30));
  const upper = Math.max(finite(segment.inSec), finite(segment.outSec) - 4 / fps);
  const requested = ending.anchorSec == null ? finite(segment.outSec) - 0.35 : finite(ending.anchorSec, upper);
  return round(clamp(requested, finite(segment.inSec), upper));
}

function buildTimeline(segments, enhance, rate = 1) {
  const speed = Number(rate) === 1.1 ? 1.1 : 1;
  const endingAnchor = enhance.ending.enabled ? resolveEndingAnchor(segments.at(-1), enhance.ending) : null;
  const rows = segments.map((segment, index) => {
    const isLast = index === segments.length - 1;
    const endSec = isLast && endingAnchor != null ? endingAnchor : segment.outSec;
    return { segment, inSec: segment.inSec, outSec: endSec, durationSec: Math.max(0, endSec - segment.inSec), speed };
  });
  const normalDurationSec = rows.reduce((total, row) => total + row.durationSec / speed, 0);
  return {
    rows,
    speed,
    endingAnchor,
    normalDurationSec: round(normalDurationSec, 6)
  };
}

function endingFrameCount(targetFps) {
  return Number(targetFps) >= 115 ? 361 : 181;
}

function endingSfxStart(slowStartSec, sfxId) {
  return round(Math.max(0, finite(slowStartSec) - (sfxId === 'bass-drop' ? 0.12 : 0)), 6);
}

function resolveSfxPath(enhance, sfxDirectory) {
  const ending = enhance.ending;
  if (!ending.enabled || ending.sfxId === 'none') return '';
  if (ending.sfxId === 'custom') return sanitizeAudioFile(ending.customSfxPath, 'custom');
  const item = BUILTIN_SFX.find(entry => entry.id === ending.sfxId);
  if (!item) return '';
  const file = path.join(path.resolve(sfxDirectory), item.fileName);
  if (!fs.existsSync(file)) throw new Error('所选内置音效文件缺失，请重新下载或更新轻场');
  return file;
}

function buildAudioMixArguments({
  segments,
  timeline,
  enhance,
  output,
  totalDurationSec,
  slowStartSec,
  sfxPath
}) {
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y'];
  segments.forEach(segment => args.push('-i', segment.sourcePath));
  let bgmIndex = -1;
  if (enhance.bgm.path) {
    bgmIndex = segments.length;
    args.push('-stream_loop', '-1', '-i', sanitizeAudioFile(enhance.bgm.path, 'bgm'));
  }
  let sfxIndex = -1;
  if (sfxPath) {
    sfxIndex = segments.length + (bgmIndex >= 0 ? 1 : 0);
    args.push('-i', sfxPath);
  }
  const duration = Math.max(0.01, finite(totalDurationSec, 0.01));
  const filters = [];
  timeline.rows.forEach((row, index) => {
    const clipDuration = Math.max(0.001, row.durationSec / timeline.speed);
    const end = finite(row.outSec).toFixed(6);
    if (row.segment.hasAudio === false) {
      filters.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${clipDuration.toFixed(6)},asetpts=PTS-STARTPTS[g${index}]`);
      return;
    }
    const fade = enhance.ending.enabled && index === timeline.rows.length - 1
      ? `,afade=t=out:st=${Math.max(0, clipDuration - 0.15).toFixed(6)}:d=0.15:curve=hsin`
      : '';
    filters.push(
      `[${index}:a:0]atrim=start=${finite(row.inSec).toFixed(6)}:end=${end},` +
      `asetpts=PTS-${finite(row.inSec).toFixed(6)}/TB,aresample=48000:async=1:first_pts=0,` +
      `atempo=${timeline.speed},apad=whole_dur=${clipDuration.toFixed(6)},atrim=0:${clipDuration.toFixed(6)}${fade},` +
      `asetpts=PTS-STARTPTS[g${index}]`
    );
  });
  filters.push(`${timeline.rows.map((_row, index) => `[g${index}]`).join('')}concat=n=${timeline.rows.length}:v=0:a=1[game]`);
  let gameLabel = 'game';
  if (enhance.bgm.bassBoost) {
    filters.push(`[game]equalizer=f=70:t=q:w=1:g=2,alimiter=limit=0.98[gameboost]`);
    gameLabel = 'gameboost';
  }
  filters.push(`[${gameLabel}]volume=${finite(enhance.bgm.gameVolume, 0.85).toFixed(3)}[gamevol]`);
  let mixLabel = 'gamevol';
  if (bgmIndex >= 0) {
    filters.push(
      `[${bgmIndex}:a:0]atrim=start=${finite(enhance.bgm.startSec).toFixed(6)},asetpts=PTS-STARTPTS,` +
      `aresample=48000,volume=${finite(enhance.bgm.bgmVolume, 0.35).toFixed(3)},atrim=duration=${duration.toFixed(6)}[music]`
    );
    if (enhance.bgm.gunDucking) {
      filters.push(`[gamevol]asplit=2[gameout][side]`);
      filters.push(`[music][side]sidechaincompress=threshold=0.035:ratio=7:attack=5:release=220[ducked]`);
      filters.push(`[gameout][ducked]amix=inputs=2:duration=longest:normalize=0[mixed]`);
    } else {
      filters.push(`[gamevol][music]amix=inputs=2:duration=longest:normalize=0[mixed]`);
    }
    mixLabel = 'mixed';
  }
  if (sfxIndex >= 0) {
    const delayMs = Math.max(0, Math.round(endingSfxStart(slowStartSec, enhance.ending.sfxId) * 1000));
    filters.push(`[${sfxIndex}:a:0]aresample=48000,aformat=channel_layouts=stereo,adelay=${delayMs}|${delayMs}[sfx]`);
    filters.push(`[${mixLabel}][sfx]amix=inputs=2:duration=longest:normalize=0[sfxmix]`);
    mixLabel = 'sfxmix';
  }
  filters.push(
    `[${mixLabel}]apad=whole_dur=${duration.toFixed(6)},atrim=0:${duration.toFixed(6)},` +
    `afade=t=out:st=${Math.max(0, duration - 0.45).toFixed(6)}:d=0.45,` +
    `alimiter=limit=0.891:level=false,asetpts=PTS-STARTPTS[aout]`
  );
  args.push('-filter_complex', filters.join(';'), '-map', '[aout]', '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', output);
  return args;
}

function buildVideoFilter({
  targetFps,
  totalDurationSec,
  slowStartSec,
  ending,
  width,
  height,
  encoder = 'libopenh264'
}) {
  const fps = Math.max(1, Math.round(finite(targetFps, 60)));
  const total = Math.max(0.1, finite(totalDurationSec, 0.1));
  const slowFrame = Math.max(0, Math.round(finite(slowStartSec) * fps));
  const slowStart = Math.max(0, finite(slowStartSec, 0));
  const chains = [];
  if (ending.enabled && ending.style === 'clean-dark') {
    const commands = [];
    for (let index = 0; index <= 12; index += 1) {
      const strength = Math.round(8 * Math.sin(Math.PI * index / 12) ** 2);
      const at = (slowFrame + index) / fps;
      commands.push(`${at.toFixed(5)} rgbashift rh ${strength}`);
      commands.push(`${at.toFixed(5)} rgbashift gh ${-Math.round(strength / 2)}`);
      commands.push(`${at.toFixed(5)} rgbashift bh ${-Math.round(strength / 2)}`);
    }
    for (let index = 0; index <= 12; index += 1) {
      const value = Math.sin(Math.PI * index / 12);
      commands.push(`${((slowFrame + index) / fps).toFixed(5)} exposure exposure ${(0.16 * value).toFixed(4)}`);
    }
    chains.push('format=gbrp', `sendcmd=c='${commands.join(';')}'`, 'rgbashift=edge=smear');
    chains.push(`zoompan=z='if(between(on,${slowFrame},${slowFrame + 12}),1+0.09*sin(PI*(on-${slowFrame})/12),1)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${even(width)}x${even(height)}:fps=${fps}`);
    chains.push('exposure=exposure=0');
  }
  if (ending.enabled && ending.style === 'black-glow') {
    const commands = [`${slowStart.toFixed(5)} exposure exposure 0`];
    for (let index = 1; index <= 16; index += 1) {
      const progress = index / 16;
      const at = slowStart + (total - slowStart) * progress;
      commands.push(`${at.toFixed(5)} exposure exposure ${(0.08 * progress).toFixed(4)}`);
    }
    chains.push(`sendcmd=c='${commands.join(';')}'`);
    chains.push(`gblur=sigma=1.0:enable='gte(t,${slowStart.toFixed(6)})'`);
    chains.push('exposure=exposure=0');
    chains.push(`fade=t=in:st=${slowStart.toFixed(6)}:d=0.15`);
  }
  if (ending.enabled) {
    chains.push(`vignette=eval=frame:angle='if(lt(t,${slowStart.toFixed(6)}),0,PI/4*min(1,(t-${slowStart.toFixed(6)})/0.45))'`);
    chains.push(`fade=t=out:st=${Math.max(0, total - 0.45).toFixed(6)}:d=0.45`);
  }
  chains.push(`fps=${fps}`, `format=${encoder === 'h264_mf' ? 'nv12' : 'yuv420p'}`);
  return chains.join(',');
}

function buildEncoderArguments({ encoder, output, targetFps, totalDurationSec, videoFilter, frameMode }) {
  return [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
    '-f', 'rawvideo', '-pixel_format', 'bgr24', '-video_size', '${WIDTH}x${HEIGHT}', '-framerate', String(targetFps), '-i', 'pipe:0',
    '-i', '${AUDIO}',
    '-vf', videoFilter,
    '-map', '0:v:0', '-map', '1:a:0',
    ...encodeOptionsForMode(frameMode, encoder),
    '-r', String(targetFps), '-t', finite(totalDurationSec, 0.01).toFixed(6),
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
    '-movflags', '+faststart',
    output
  ];
}

function encodeOptionsForMode(frameMode, encoder) {
  const high = frameMode === 'high120';
  if (encoder === 'h264_mf') {
    return high
      ? ['-c:v', 'h264_mf', '-hw_encoding', '1', '-b:v', '18M', '-maxrate', '24M', '-pix_fmt', 'nv12']
      : ['-c:v', 'h264_mf', '-hw_encoding', '1', '-b:v', '12M', '-maxrate', '16M', '-pix_fmt', 'nv12'];
  }
  return high
    ? ['-c:v', 'libopenh264', '-b:v', '14M', '-pix_fmt', 'yuv420p']
    : ['-c:v', 'libopenh264', '-b:v', '10M', '-pix_fmt', 'yuv420p'];
}

function createWriterSettlementGate() {
  let settled = false;
  let settle;
  const promise = new Promise(resolve => {
    settle = resolve;
  });
  return {
    promise,
    start(factory) {
      if (settled) return false;
      settled = true;
      settle(Promise.resolve().then(factory));
      return true;
    },
    closeIfPending() {
      if (settled) return false;
      settled = true;
      settle(null);
      return true;
    }
  };
}

function createHighlightEnhanceEngine({
  ffmpegPath,
  rifeService,
  sfxDirectory,
  runProcess,
  logger = null,
  fileSystem = fs
} = {}) {
  if (!ffmpegPath) throw new Error('缺少内置视频处理程序');
  if (!sfxDirectory) throw new Error('缺少内置音效目录');

  async function ensureDiskSpace(directory, { statfs = fsp.statfs } = {}) {
    await fsp.mkdir(directory, { recursive: true });
    const info = await statfs(directory);
    const freeBytes = finite(info.bavail, finite(info.blocks, 0)) * finite(info.bsize, 0);
    if (freeBytes < DISK_GUARD_BYTES) {
      throw new Error('当前磁盘剩余空间不足，请清理空间、更换输出位置，或改选「原片快出」');
    }
    return freeBytes;
  }

  async function requireRife(root) {
    if (!rifeService) throw new Error('补帧工具还没有准备好，请重新打开轻场');
    const status = await rifeService.verifyInstalled();
    if (!status.installed) throw new Error('请先下载补帧工具，或改选「原片快出」');
    return rifeService.resolvePaths(status.root);
  }

  async function detectEncoder(task, { width, height, frameMode, assertTask }) {
    const probe = path.join(task.workDirectory, `encoder-probe-${crypto.randomUUID()}.mp4`);
    try {
      await runProcess(task, {
        executable: ffmpegPath,
        args: [
          '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
          '-f', 'lavfi', '-i', `color=c=black:s=${even(width)}x${even(height)}:r=${frameMode === 'high120' ? 120 : 60}:d=0.05`,
          '-an', ...encodeOptionsForMode(frameMode, 'h264_mf'), '-t', '0.05', probe
        ],
        collectStdout: false,
        timeoutMs: 30000
      });
      if (!fileSystem.existsSync(probe) || fileSystem.statSync(probe).size < 512) throw new Error('硬件编码没有生成测试文件');
      return 'h264_mf';
    } catch (error) {
      if (error?.code === 'CANCELED') throw error;
      assertTask();
      logger?.warn?.('highlight-enhance', 'hardware-encoder-unavailable', { message: error?.message || String(error) });
      return 'libopenh264';
    } finally {
      await fsp.rm(probe, { force: true }).catch(() => {});
    }
  }

  async function createMixedAudio(task, { segments, timeline, enhance, sfxPath, totalDurationSec, slowStartSec }) {
    const output = path.join(task.workDirectory, `mix-${crypto.randomUUID()}.wav`);
    await runProcess(task, {
      executable: ffmpegPath,
      args: buildAudioMixArguments({ segments, timeline, enhance, output, totalDurationSec, slowStartSec, sfxPath }),
      collectStdout: false,
      timeoutMs: Math.max(120000, totalDurationSec * 8000)
    });
    if (!fileSystem.existsSync(output) || fileSystem.statSync(output).size < 1024) throw new Error('音频混合没有生成有效文件');
    return output;
  }

  async function extractBlockFrames(task, segment, block, directory, { width, height }) {
    await fsp.mkdir(directory, { recursive: true });
    const pattern = path.join(directory, '%08d.png');
    await runProcess(task, {
      executable: ffmpegPath,
      args: buildBlockExtractArguments({
        sourcePath: segment.sourcePath,
        block,
        width,
        height,
        sourceFps: segment.fps,
        outputPattern: pattern
      }),
      collectStdout: false,
      timeoutMs: 120000
    });
    const count = (await fsp.readdir(directory)).filter(name => /\.png$/i.test(name)).length;
    if (count < block.inputFrames) throw new Error('读取录像画面时没有取到完整片段');
  }

  async function interpolateBlock(task, block, inputDirectory, outputDirectory, paths) {
    await fsp.mkdir(outputDirectory, { recursive: true });
    await runProcess(task, {
      executable: paths.executablePath,
      args: buildRifeArguments({
        inputDirectory,
        outputDirectory,
        modelDir: paths.modelDir,
        outputFrames: block.rifeOutputFrames
      }),
      collectStdout: false,
      timeoutMs: Math.max(120000, block.rifeOutputFrames * 900)
    });
    const count = (await fsp.readdir(outputDirectory)).filter(name => /\.png$/i.test(name)).length;
    if (count < block.coreOutputStart + block.coreOutputFrames) throw new Error('补帧没有生成完整画面');
  }

  async function framesToRaw(task, { inputPattern, inputFps }) {
    const output = await runProcess(task, {
      executable: ffmpegPath,
      args: buildRawFrameArguments({ inputPattern, inputFps }),
      collectStdout: true,
      binary: true,
      maxStdout: 512 * 1024 * 1024,
      timeoutMs: 120000
    });
    return Buffer.isBuffer(output) ? output : Buffer.from(output || '');
  }

  function writeToStream(stream, chunk) {
    return new Promise((resolve, reject) => {
      if (!chunk?.length) {
        resolve();
        return;
      }
      if (stream.destroyed) {
        reject(Object.assign(new Error('高光成片输出已中断'), { code: 'STREAM_CLOSED' }));
        return;
      }
      let settled = false;
      const finish = error => {
        if (settled) return;
        settled = true;
        stream.off('drain', onDrain);
        stream.off('error', onError);
        if (error) reject(error);
        else resolve();
      };
      const onDrain = () => finish();
      const onError = error => finish(error);
      stream.once('error', onError);
      const ready = stream.write(chunk);
      if (ready) finish();
      else stream.once('drain', onDrain);
    });
  }

  async function pipeFrameSequence(task, { inputPattern, inputFps, stream, assertTask }) {
    let bytes = 0;
    let writing = Promise.resolve();
    let writeError = null;
    let child = null;
    await runProcess(task, {
      executable: ffmpegPath,
      args: buildRawFrameArguments({ inputPattern, inputFps }),
      collectStdout: false,
      binary: true,
      timeoutMs: 180000,
      onStarted: started => { child = started; },
      onStdout: chunk => {
        assertTask();
        bytes += chunk.length;
        writing = writing.then(() => writeToStream(stream, chunk)).catch(error => {
          writeError = error;
          try { child?.kill(); } catch {}
          throw error;
        });
      }
    });
    await writing;
    if (writeError) throw writeError;
    return bytes;
  }

  async function analyzeSequenceMotion(task, { inputPattern, inputFps }) {
    const output = await runProcess(task, {
      executable: ffmpegPath,
      args: buildFrameAnalysisArguments({ inputPattern, inputFps }),
      collectStdout: true,
      binary: true,
      maxStdout: 8 * 1024 * 1024,
      timeoutMs: 120000
    });
    return frameDifferenceSeries(output);
  }

  async function writeNormalSegment(task, stream, row, context) {
    const segment = row.segment;
    const sourceFps = Math.max(1, finite(segment.fps, 30));
    const targetFps = context.targetFps;
    const requestedFrames = Math.max(1, Math.round(row.durationSec * targetFps / context.timeline.speed));
    let rowFrames = 0;
    const plan = buildRifeBlockPlan({ inSec: row.inSec, outSec: row.outSec, sourceFps, targetFps, maxFrames: RIFE_BLOCK_FRAMES });
    for (const block of plan.blocks) {
      context.assertTask();
      const blockRoot = path.join(task.workDirectory, `block-${crypto.randomUUID()}`);
      const inputDirectory = path.join(blockRoot, 'in');
      let outputDirectory = path.join(blockRoot, 'out');
      try {
        await extractBlockFrames(task, segment, block, inputDirectory, context);
        let frameDirectory = inputDirectory;
        let inputFps = sourceFps;
        if (block.factor > 1) {
          const paths = await requireRife(context.rifeStatus?.root);
          await interpolateBlock(task, block, inputDirectory, outputDirectory, paths);
          frameDirectory = outputDirectory;
          inputFps = targetFps;
          await fsp.rm(inputDirectory, { recursive: true, force: true });
        }
        const selectedDirectory = path.join(blockRoot, 'selected');
        await fsp.mkdir(selectedDirectory, { recursive: true });
        const available = (await fsp.readdir(frameDirectory)).filter(name => /\.png$/i.test(name)).sort();
        const coreStart = block.factor > 1 ? block.coreOutputStart : block.previousFrames;
        const coreCount = block.factor > 1 ? block.coreOutputFrames : block.coreFrames;
        const blockFrom = Math.round(block.startFrame / plan.totalFrames * requestedFrames);
        const blockTo = Math.round((block.startFrame + block.coreFrames) / plan.totalFrames * requestedFrames);
        const selectedCount = Math.max(0, blockTo - blockFrom);
        for (let index = 0; index < selectedCount; index += 1) {
          const local = selectedCount <= 1 ? 0 : Math.round(index * (coreCount - 1) / (selectedCount - 1));
          const sourceIndex = Math.min(available.length - 1, coreStart + local);
          const target = path.join(selectedDirectory, `${String(index + 1).padStart(8, '0')}.png`);
          await fsp.copyFile(path.join(frameDirectory, available[sourceIndex]), target);
        }
        const bytes = await pipeFrameSequence(task, {
          inputPattern: path.join(selectedDirectory, '%08d.png'),
          inputFps,
          stream,
          assertTask: context.assertTask
        });
        if (bytes !== selectedCount * context.frameBytes) throw new Error('补帧结果尺寸不正确');
        context.assertTask();
        context.frameCount += selectedCount;
        rowFrames += selectedCount;
        context.progress?.('export', 8 + context.frameCount / Math.max(1, context.objectiveFrames) * 78, `正在生成第 ${context.frameCount}/${context.objectiveFrames} 帧`);
      } finally {
        await fsp.rm(blockRoot, { recursive: true, force: true }).catch(() => {});
      }
    }
    if (rowFrames !== requestedFrames) throw new Error('片段补帧数量与预计时长不一致');
  }

  async function buildEndingSequence(task, timeline, context, paths) {
    const last = timeline.rows.at(-1)?.segment;
    if (!last || timeline.endingAnchor == null) return null;
    const blockRoot = path.join(task.workDirectory, `ending-${crypto.randomUUID()}`);
    const inputDirectory = path.join(blockRoot, 'in');
    const selectedDirectory = path.join(blockRoot, 'selected');
    await fsp.mkdir(selectedDirectory, { recursive: true });
    try {
      await fsp.mkdir(inputDirectory, { recursive: true });
      await runProcess(task, {
        executable: ffmpegPath,
        args: [
          '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
          '-ss', timeline.endingAnchor.toFixed(6), '-i', last.sourcePath,
          '-frames:v', String(ENDING_SOURCE_FRAMES),
          '-vf', `fps=${round(last.fps, 6)},scale=${context.width}:${context.height}:force_original_aspect_ratio=increase:flags=lanczos,crop=${context.width}:${context.height},format=rgb24`,
          '-start_number', '1', path.join(inputDirectory, '%08d.png')
        ],
        collectStdout: false,
        timeoutMs: 120000
      });
      const inputs = (await fsp.readdir(inputDirectory)).filter(name => /\.png$/i.test(name)).sort();
      if (inputs.length < ENDING_SOURCE_FRAMES) throw new Error('慢放起点附近没有足够的录像画面');
      const count = endingFrameCount(context.targetFps);
      const intervalPlan = buildEndingIntervalPlan(ENDING_SOURCE_FRAMES, count);
      let sequenceIndex = 0;
      for (let interval = 0; interval < ENDING_SOURCE_FRAMES - 1; interval += 1) {
        context.assertTask();
        const pairRoot = path.join(blockRoot, `pair-${interval + 1}`);
        const pairInput = path.join(pairRoot, 'in');
        const pairOutput = path.join(pairRoot, 'out');
        await fsp.mkdir(pairInput, { recursive: true });
        await fsp.copyFile(path.join(inputDirectory, inputs[interval]), path.join(pairInput, '00000001.png'));
        await fsp.copyFile(path.join(inputDirectory, inputs[interval + 1]), path.join(pairInput, '00000002.png'));
        const intervalSettings = intervalPlan[interval];
        const wanted = intervalSettings.outputFrames;
        const oversample = Math.max(181, wanted * 3);
        await interpolateBlock(task, {
          rifeOutputFrames: oversample,
          coreOutputStart: 0,
          coreOutputFrames: oversample
        }, pairInput, pairOutput, paths);
        const available = (await fsp.readdir(pairOutput)).filter(name => /\.png$/i.test(name)).sort();
        if (available.length < oversample) throw new Error('慢放画面没有完整生成');
        const analysis = await analyzeSequenceMotion(task, {
          inputPattern: path.join(pairOutput, '%08d.png'),
          inputFps: context.targetFps
        });
        const indices = selectMotionIndices(analysis.differences, analysis.frameCount, wanted, {
          includeStart: intervalSettings.includeStart,
          includeEnd: intervalSettings.includeEnd
        });
        for (const index of indices) {
          sequenceIndex += 1;
          await fsp.copyFile(
            path.join(pairOutput, available[index]),
            path.join(selectedDirectory, `${String(sequenceIndex).padStart(8, '0')}.png`)
          );
        }
        await fsp.rm(pairRoot, { recursive: true, force: true }).catch(() => {});
      }
      if (sequenceIndex !== count) throw new Error('慢放画面数量与预计时长不一致');
      return { directory: selectedDirectory, pattern: path.join(selectedDirectory, '%08d.png'), count, root: blockRoot };
    } catch (error) {
      await fsp.rm(blockRoot, { recursive: true, force: true }).catch(() => {});
      throw error;
    }
  }

  async function writeEndingFrames(task, stream, timeline, context, paths) {
    const ending = await buildEndingSequence(task, timeline, context, paths);
    if (!ending) return;
    try {
      if (context.enhance.ending.style === 'black-glow') {
        const blackFrames = Math.round(context.targetFps * 0.10);
        await writeToStream(stream, Buffer.alloc(context.frameBytes * blackFrames));
        context.frameCount += blackFrames;
      }
      const bytes = await pipeFrameSequence(task, {
        inputPattern: ending.pattern,
        inputFps: context.targetFps,
        stream,
        assertTask: context.assertTask
      });
      if (bytes !== ending.count * context.frameBytes) throw new Error('慢放画面数量不正确');
      context.frameCount += ending.count;
    } finally {
      await fsp.rm(ending.root, { recursive: true, force: true }).catch(() => {});
    }
  }

  async function exportMerged({
    task,
    segments,
    output,
    width,
    height,
    rate,
    enhance,
    runTaskProcess,
    progress,
    assertTask,
    probeMedia
  }) {
    await ensureDiskSpace(task.workDirectory);
    const sourceFps = Math.max(1, finite(segments[0]?.fps, 30));
    const targetFps = targetFpsFor(enhance.frameMode, sourceFps);
    const needsRife = enhance.frameMode !== 'original' || enhance.ending.enabled;
    const rifeStatus = needsRife ? await requireRife() : null;
    const timeline = buildTimeline(segments, enhance, rate);
    const slowFrames = enhance.ending.enabled ? endingFrameCount(targetFps) : 0;
    const blackFrames = enhance.ending.enabled && enhance.ending.style === 'black-glow' ? Math.round(targetFps * 0.10) : 0;
    const objectiveFrames = timeline.rows.reduce((total, row) => total + Math.max(1, Math.round(row.durationSec * targetFps / timeline.speed)), 0) + slowFrames + blackFrames;
    const totalDurationSec = objectiveFrames / targetFps;
    const slowStartSec = timeline.normalDurationSec + blackFrames / targetFps;
    const sfxPath = resolveSfxPath(enhance, sfxDirectory);
    progress('export', 4, enhance.frameMode === 'original' ? '正在准备高光成片' : `正在准备 ${targetFps} 帧高光成片`, { fileIndex: 0, totalFiles: 1 });
    const audio = await createMixedAudio(task, { segments, timeline, enhance, sfxPath, totalDurationSec, slowStartSec });
    const encoder = await detectEncoder(task, { width, height, frameMode: enhance.frameMode, assertTask });
    const videoFilter = buildVideoFilter({
      targetFps,
      totalDurationSec,
      slowStartSec,
      ending: enhance.ending,
      width,
      height,
      encoder
    });
    const args = buildEncoderArguments({
      encoder,
      output,
      targetFps,
      totalDurationSec,
      videoFilter,
      frameMode: enhance.frameMode
    }).map(value => {
      if (value === '${WIDTH}x${HEIGHT}') return `${even(width)}x${even(height)}`;
      if (value === '${AUDIO}') return audio;
      return value;
    });
    let streamError = null;
    const writerGate = createWriterSettlementGate();
    let processPromise;
    try {
      processPromise = Promise.resolve(runTaskProcess(task, {
        executable: ffmpegPath,
        args,
        collectStdout: false,
        stdinMode: 'pipe',
        timeoutMs: Math.max(300000, totalDurationSec * 30000),
        onStarted: child => {
          child.stdin.on('error', error => {
            if (!streamError) streamError = error;
          });
          writerGate.start(async () => {
            const context = {
              assertTask,
              targetFps,
              timeline,
              frameBytes: even(width) * even(height) * 3,
              width: even(width),
              height: even(height),
              enhance,
              rifeStatus,
              objectiveFrames,
              progress,
              frameCount: 0
            };
            try {
              for (const row of timeline.rows) await writeNormalSegment(task, child.stdin, row, context);
              if (enhance.ending.enabled) await writeEndingFrames(task, child.stdin, timeline, context, rifeStatus);
              if (context.frameCount !== objectiveFrames) throw new Error('成片画面数量与预计时长不一致');
              child.stdin.end();
              return context;
            } catch (error) {
              streamError = error;
              child.stdin.destroy(error);
              throw error;
            }
          });
        }
      }));
    } catch (error) {
      writerGate.closeIfPending();
      throw error;
    }
    processPromise.then(
      () => writerGate.closeIfPending(),
      () => writerGate.closeIfPending()
    );
    const [writeResult, processResult] = await Promise.allSettled([
      writerGate.promise,
      processPromise
    ]);
    if (writeResult.status === 'rejected') throw writeResult.reason;
    if (processResult.status === 'rejected') throw processResult.reason;
    if (streamError) throw streamError;
    const context = writeResult.value;
    const media = probeMedia(output);
    if (!media?.hasVideo || media.bytes < 1024) throw new Error('增强导出没有生成可播放成片');
    return {
      encoder,
      media,
      totalDurationSec,
      targetFps,
      slowStartSec,
      slowFrameCount: slowFrames,
      frameCount: context?.frameCount || 0,
      rifeVersion: rifeService?.version || ''
    };
  }

  return {
    ensureDiskSpace,
    exportMerged,
    listBuiltinSfx: () => listBuiltinSfx(sfxDirectory, { fileSystem })
  };
}

module.exports = {
  DISK_GUARD_BYTES,
  AUDIO_EXTENSIONS,
  BUILTIN_SFX,
  targetFpsFor,
  interpolationFactor,
  buildRifeBlockPlan,
  buildBlockExtractArguments,
  buildRifeArguments,
  buildRawFrameArguments,
  buildFrameAnalysisArguments,
  frameDifferenceSeries,
  selectMotionIndices,
  buildEndingIntervalPlan,
  sanitizeAudioFile,
  probeAudioDuration,
  listBuiltinSfx,
  resolveEndingAnchor,
  buildTimeline,
  endingFrameCount,
  endingSfxStart,
  resolveSfxPath,
  buildAudioMixArguments,
  buildVideoFilter,
  buildEncoderArguments,
  encodeOptionsForMode,
  createWriterSettlementGate,
  createHighlightEnhanceEngine
};
