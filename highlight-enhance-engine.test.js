const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const H = require('./highlight-enhance-engine');

const FFMPEG_PATH = path.join(__dirname, 'vendor', 'recording', 'ffmpeg', 'ffmpeg.exe');
const SFX_DIRECTORY = path.join(__dirname, 'media', 'sfx');

function wavInfo(buffer) {
  assert.equal(buffer.toString('ascii', 0, 4), 'RIFF');
  assert.equal(buffer.toString('ascii', 8, 12), 'WAVE');
  let offset = 12;
  let format = null;
  let data = null;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ') {
      format = {
        audioFormat: buffer.readUInt16LE(body),
        channels: buffer.readUInt16LE(body + 2),
        sampleRate: buffer.readUInt32LE(body + 4),
        bitsPerSample: buffer.readUInt16LE(body + 14)
      };
    } else if (id === 'data') {
      data = buffer.subarray(body, body + size);
    }
    offset = body + size + (size % 2);
  }
  assert.ok(format && data);
  let peak = 0;
  for (let at = 0; at + 1 < data.length; at += 2) peak = Math.max(peak, Math.abs(data.readInt16LE(at)) / 32768);
  return { ...format, peak, bytes: buffer.length };
}

test('all three bundled WAV effects are clean 48kHz stereo PCM at or below -1.5 dBFS', () => {
  let totalBytes = 0;
  for (const item of H.BUILTIN_SFX) {
    const file = path.join(SFX_DIRECTORY, item.fileName);
    assert.equal(fs.existsSync(file), true, item.fileName);
    const info = wavInfo(fs.readFileSync(file));
    assert.equal(info.audioFormat, 1);
    assert.equal(info.channels, 2);
    assert.equal(info.sampleRate, 48000);
    assert.equal(info.bitsPerSample, 16);
    assert.ok(info.peak <= 10 ** (-1.5 / 20) + 0.0001, `${item.fileName} peak ${info.peak}`);
    totalBytes += info.bytes;
  }
  assert.ok(totalBytes < 1024 * 1024);
  assert.equal(H.listBuiltinSfx(SFX_DIRECTORY).length, 3);
});

test('both packagers include only the external sound assets and never bundle the RIFE engine', () => {
  for (const name of ['electron-builder.release.yml', 'electron-builder.quick.yml']) {
    const source = fs.readFileSync(path.join(__dirname, name), 'utf8');
    assert.match(source, /-\s+from:\s*media\/sfx\s*\r?\n\s+to:\s*sfx/);
    assert.doesNotMatch(source, /rife-ncnn-vulkan/i);
  }
});

test('frame modes and rolling blocks use the real arbitrary-count RIFE semantics', () => {
  assert.equal(H.targetFpsFor('original', 30), 30);
  assert.equal(H.targetFpsFor('platform60', 30), 60);
  assert.equal(H.targetFpsFor('high120', 30), 120);
  assert.equal(H.interpolationFactor(30, 60), 2);
  assert.equal(H.interpolationFactor(30, 120), 4);
  assert.equal(H.interpolationFactor(60, 120), 2);
  const plan = H.buildRifeBlockPlan({
    inSec: 10,
    outSec: 10 + 125 / 30,
    sourceFps: 30,
    targetFps: 60,
    maxFrames: 60
  });
  assert.equal(plan.factor, 2);
  assert.equal(plan.totalFrames, 125);
  assert.equal(plan.blocks.length, 3);
  assert.equal(plan.blocks[0].coreOutputStart, 0);
  assert.equal(plan.blocks[0].coreOutputFrames, 120);
  assert.equal(plan.blocks[1].coreOutputStart, 2);
  assert.equal(plan.blocks[2].rifeOutputFrames, plan.blocks[2].inputFrames * 2);
  assert.equal(plan.blocks.reduce((sum, block) => sum + block.coreOutputFrames, 0), 250);
  const direct = H.buildRifeBlockPlan({
    inSec: 0,
    outSec: 2,
    sourceFps: 59.94,
    targetFps: 60,
    maxFrames: 60
  });
  assert.equal(direct.factor, 1);
  assert.equal(direct.timelineFps, 60);
  assert.equal(direct.totalFrames, 120);
});

test('motion resampling chooses a strictly increasing sequence for ultra-slow ending frames', () => {
  const width = 16;
  const height = 9;
  const frameCount = 181;
  const frames = Buffer.alloc(width * height * frameCount);
  for (let frame = 0; frame < frameCount; frame += 1) {
    frames.fill(frame, frame * width * height, (frame + 1) * width * height);
  }
  const analysis = H.frameDifferenceSeries(frames, width, height, 1);
  assert.equal(analysis.frameCount, frameCount);
  const indices = H.selectMotionIndices(analysis.differences, analysis.frameCount, 61, { includeEnd: true });
  assert.equal(indices.length, 61);
  assert.equal(indices[0], 0);
  assert.equal(indices.at(-1), 180);
  assert.equal(indices.every((value, index) => index === 0 || value > indices[index - 1]), true);
  const partial = H.selectMotionIndices(analysis.differences, analysis.frameCount, 60, { includeEnd: false });
  assert.equal(partial.length, 60);
  assert.equal(partial.every((value, index) => index === 0 || value > partial[index - 1]), true);
  const afterStart = H.selectMotionIndices(analysis.differences, analysis.frameCount, 60, {
    includeStart: false,
    includeEnd: true
  });
  assert.equal(afterStart.length, 60);
  assert.equal(afterStart[0] > 0, true);
  assert.equal(afterStart.at(-1), 180);
  assert.equal(H.buildEndingIntervalPlan(4, 181).map(row => row.outputFrames).join(','), '60,60,61');
  assert.equal(H.buildEndingIntervalPlan(4, 361).map(row => row.outputFrames).join(','), '120,120,121');
});

test('audio and video filters include sidechain ducking, smooth slow-motion mute, effects and limiter', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-enhance-filters-'));
  try {
    const bgm = path.join(directory, 'bgm.wav');
    fs.writeFileSync(bgm, Buffer.alloc(4096, 1));
    const segment = {
      sourcePath: path.join(directory, 'source.mp4'),
      sourceFileName: 'source.mp4',
      inSec: 1,
      outSec: 3,
      hasAudio: true,
      fps: 30
    };
    const enhance = {
      ending: { enabled: true, style: 'clean-dark', sfxId: 'bass-drop' },
      bgm: {
        path: bgm,
        startSec: 2,
        bgmVolume: 0.35,
        gameVolume: 0.85,
        gunDucking: true,
        bassBoost: true
      }
    };
    const timeline = H.buildTimeline([segment], enhance, 1);
    const audio = H.buildAudioMixArguments({
      segments: [segment],
      timeline,
      enhance,
      output: path.join(directory, 'mix.wav'),
      totalDurationSec: timeline.normalDurationSec + 181 / 60,
      slowStartSec: timeline.normalDurationSec,
      sfxPath: path.join(SFX_DIRECTORY, 'bass-drop.wav')
    }).join(' ');
    assert.match(audio, /afade=t=out:st=1\.500000:d=0\.15:curve=hsin/);
    assert.match(audio, /sidechaincompress=threshold=0\.035:ratio=7/);
    assert.match(audio, /equalizer=f=70/);
    assert.match(audio, /alimiter=limit=0\.891:level=false/);
    assert.match(audio, /adelay=1530\|1530/);
    assert.doesNotMatch(audio, /atempo=0\./);
    const video = H.buildVideoFilter({
      targetFps: 60,
      totalDurationSec: 5.02,
      slowStartSec: 2,
      ending: enhance.ending,
      width: 1920,
      height: 1080
    });
    assert.match(video, /rgbashift=edge=smear/);
    assert.match(video, /zoompan=/);
    assert.match(video, /exposure=exposure=0/);
    assert.match(video, /vignette=eval=frame:angle='if\(lt\(t,2\.000000\),0,PI\/4\*min\(1,\(t-2\.000000\)\/0\.45\)\)'/);
    assert.doesNotMatch(video, /vignette=angle=PI\/4(?:,|$)/);
    assert.match(video, /fade=t=out:st=4\.570000:d=0\.45/);
    assert.match(video, /format=yuv420p$/);
    assert.doesNotMatch(video, /(?:^|,)eq=/);
    const glow = H.buildVideoFilter({
      targetFps: 60,
      totalDurationSec: 5.12,
      slowStartSec: 2.1,
      ending: { enabled: true, style: 'black-glow' },
      width: 1920,
      height: 1080
    });
    assert.match(glow, /fade=t=in:st=2\.100000:d=0\.15/);
    assert.match(glow, /gblur=sigma=1\.0:enable='gte\(t,2\.100000\)'/);
    assert.match(glow, /exposure exposure 0\.0050/);
    assert.match(glow, /exposure exposure 0\.0800/);
    assert.match(glow, /vignette=eval=frame:angle='if\(lt\(t,2\.100000\),0/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('encoder settings keep one final hardware encode and use the requested bitrates', () => {
  assert.equal(H.endingFrameCount(60), 181);
  assert.equal(H.endingFrameCount(120), 361);
  assert.match(H.encodeOptionsForMode('platform60', 'h264_mf').join(' '), /-c:v h264_mf -hw_encoding 1 -b:v 12M -maxrate 16M -pix_fmt nv12/);
  assert.match(H.encodeOptionsForMode('high120', 'h264_mf').join(' '), /-b:v 18M -maxrate 24M/);
  assert.match(H.encodeOptionsForMode('platform60', 'libopenh264').join(' '), /libopenh264 -b:v 10M.*-pix_fmt yuv420p/);
  assert.doesNotMatch(H.encodeOptionsForMode('high120', 'h264_mf').join(' '), /libx264|-crf|-preset/);
  const hardwareFilter = H.buildVideoFilter({
    targetFps: 60,
    totalDurationSec: 5.2,
    slowStartSec: 2,
    ending: { enabled: false },
    width: 1920,
    height: 1080,
    encoder: 'h264_mf'
  });
  const fallbackFilter = H.buildVideoFilter({
    targetFps: 60,
    totalDurationSec: 5.2,
    slowStartSec: 2,
    ending: { enabled: false },
    width: 1920,
    height: 1080,
    encoder: 'libopenh264'
  });
  assert.match(hardwareFilter, /format=nv12$/);
  assert.doesNotMatch(hardwareFilter, /format=yuv420p$/);
  assert.match(fallbackFilter, /format=yuv420p$/);
  const args = H.buildEncoderArguments({
    encoder: 'h264_mf',
    output: 'out.mp4',
    targetFps: 60,
    totalDurationSec: 5.2,
    videoFilter: 'format=nv12',
    frameMode: 'platform60'
  });
  assert.equal(args[args.indexOf('-framerate') + 1], '60');
  assert.equal(args[args.indexOf('-t') + 1], '5.200000');
});

test('writer settlement waits for synchronous and delayed starts and preserves writer failures', async () => {
  for (const delayed of [false, true]) {
    const gate = H.createWriterSettlementGate();
    const processPromise = Promise.resolve().then(async () => {
      if (delayed) await new Promise(resolve => setTimeout(resolve, 15));
      gate.start(async () => {
        await new Promise(resolve => setTimeout(resolve, 20));
        return delayed ? 'late-writer' : 'early-writer';
      });
      return 'encoder-process';
    });
    processPromise.then(() => gate.closeIfPending(), () => gate.closeIfPending());
    const [writeResult, processResult] = await Promise.allSettled([gate.promise, processPromise]);
    assert.equal(writeResult.status, 'fulfilled');
    assert.equal(writeResult.value, delayed ? 'late-writer' : 'early-writer');
    assert.equal(processResult.status, 'fulfilled');
  }

  const failedGate = H.createWriterSettlementGate();
  const failedProcess = Promise.resolve().then(async () => {
    failedGate.start(async () => {
      await new Promise(resolve => setTimeout(resolve, 5));
      throw new Error('writer failed');
    });
    return 'encoder-process';
  });
  failedProcess.then(() => failedGate.closeIfPending(), () => failedGate.closeIfPending());
  const [writerResult, encoderResult] = await Promise.allSettled([failedGate.promise, failedProcess]);
  assert.equal(writerResult.status, 'rejected');
  assert.match(writerResult.reason.message, /writer failed/);
  assert.equal(encoderResult.status, 'fulfilled');
});

test('disk guard blocks low space with plain-language guidance and custom audio is validated', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-enhance-guard-'));
  try {
    const engine = H.createHighlightEnhanceEngine({
      ffmpegPath: FFMPEG_PATH,
      sfxDirectory: SFX_DIRECTORY,
      rifeService: null,
      runProcess: async () => ''
    });
    await assert.rejects(
      engine.ensureDiskSpace(directory, { statfs: async () => ({ bavail: 100, bsize: 1024 }) }),
      /当前磁盘剩余空间不足/
    );
    const free = await engine.ensureDiskSpace(directory, {
      statfs: async () => ({ bavail: 4 * 1024 * 1024, bsize: 1024 })
    });
    assert.equal(free, 4 * 1024 * 1024 * 1024);
    const valid = path.join(directory, 'custom.wav');
    fs.writeFileSync(valid, Buffer.alloc(512, 1));
    assert.equal(H.sanitizeAudioFile(valid, 'custom'), valid);
    const invalid = path.join(directory, 'custom.exe');
    fs.writeFileSync(invalid, Buffer.alloc(512, 1));
    assert.throws(() => H.sanitizeAudioFile(invalid, 'bgm'), /请选择 MP3、WAV、M4A、FLAC 或 OGG/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('custom audio duration is read from ffmpeg metadata without exposing technical fields', async () => {
  const file = path.join(os.tmpdir(), 'qingchang-probe-audio.wav');
  fs.writeFileSync(file, Buffer.alloc(512, 1));
  try {
    const result = await H.probeAudioDuration(file, {
      ffmpegPath: FFMPEG_PATH,
      execFileImpl: (_exe, _args, _options, callback) => callback(
        Object.assign(new Error('metadata only'), { code: 1 }),
        '',
        '  Duration: 00:01:23.456, start: 0.000000, bitrate: 192 kb/s'
      )
    });
    assert.deepEqual(result, { path: file, fileName: 'qingchang-probe-audio.wav', durationSec: 83.456 });
  } finally {
    fs.rmSync(file, { force: true });
  }
});
