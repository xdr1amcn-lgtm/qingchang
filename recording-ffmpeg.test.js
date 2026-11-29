const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const F = require('./recording-ffmpeg');

function bmp(width, height, pixel) {
  const stride = Math.ceil(width * 3 / 4) * 4;
  const offset = 54;
  const buffer = Buffer.alloc(offset + stride * height);
  buffer.write('BM', 0, 'ascii');
  buffer.writeUInt32LE(buffer.length, 2);
  buffer.writeUInt32LE(offset, 10);
  buffer.writeUInt32LE(40, 14);
  buffer.writeInt32LE(width, 18);
  buffer.writeInt32LE(height, 22);
  buffer.writeUInt16LE(1, 26);
  buffer.writeUInt16LE(24, 28);
  buffer.writeUInt32LE(stride * height, 34);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = offset + y * stride + x * 3;
      const value = pixel(x, y);
      buffer[at] = value;
      buffer[at + 1] = value;
      buffer[at + 2] = value;
    }
  }
  return buffer;
}

test('mux arguments copy the WGC video and add system and microphone audio when present', () => {
  const args = F.muxArguments({
    video: 'D:/temp/wcap.mp4',
    systemAudio: 'D:/temp/system.aac',
    microphone: 'D:/temp/microphone.aac',
    audioOffsetSeconds: -0.42,
    output: 'D:/录像/三角洲行动.mp4'
  });
  assert.equal(args.filter(value => value === '-c:v').length, 1);
  assert.equal(args[args.indexOf('-c:v') + 1], 'copy');
  assert.ok(args.includes('-filter_complex'));
  assert.match(args.join(' '), /amix=inputs=2/);
  assert.match(args.join(' '), /adelay=420:all=1/);
  assert.ok(!args.includes('gdigrab'));
  assert.ok(!args.includes('rawvideo'));
  assert.ok(!args.includes('-shortest'));
  assert.match(args.join(' '), /duration=longest/);
});

test('one aligned AAC stream is copied and a shorter stream is padded without changing speed', () => {
  const copied = F.muxArguments({
    video: 'D:/temp/wcap.mp4',
    systemAudio: 'D:/temp/system.aac',
    audioDurations: [3600.05],
    videoDurationSeconds: 3600,
    output: 'D:/temp/copied.mp4'
  });
  assert.equal(copied[copied.indexOf('-c:a') + 1], 'copy');
  assert.equal(copied[copied.indexOf('-bsf:a') + 1], 'aac_adtstoasc');
  assert.ok(!copied.includes('-filter:a'));

  const calibrated = F.muxArguments({
    video: 'D:/temp/wcap.mp4',
    systemAudio: 'D:/temp/system.aac',
    audioDurations: [3598.8],
    videoDurationSeconds: 3600,
    output: 'D:/temp/calibrated.mp4'
  });
  assert.equal(calibrated[calibrated.indexOf('-c:a') + 1], 'aac');
  const filter = calibrated[calibrated.indexOf('-filter:a') + 1];
  assert.match(filter, /apad=whole_dur=3600\.000000/);
  assert.match(filter, /atrim=duration=3600\.000000/);
  assert.doesNotMatch(filter, /atempo/);
});

test('audio startup lead is trimmed before duration calibration', () => {
  const args = F.muxArguments({
    video: 'D:/temp/wcap.mp4',
    systemAudio: 'D:/temp/system.aac',
    audioOffsetSeconds: 1.19,
    audioDurations: [22.357],
    videoDurationSeconds: 21.167,
    output: 'D:/temp/trimmed.mp4'
  });
  assert.ok(Math.abs(F.audioTimelineDuration(22.357, 1.19) - 21.167) < 1e-9);
  assert.equal(args[args.indexOf('-c:a') + 1], 'aac');
  assert.ok(!args.includes('-ss'));
  const filter = args[args.indexOf('-filter:a') + 1];
  assert.match(filter, /aresample=async=1:first_pts=0/);
  assert.match(filter, /atrim=start=1\.190000/);
  assert.match(filter, /asetpts=PTS-STARTPTS/);
});

test('separate system and microphone offsets keep every stream in its own clock', () => {
  const args = F.muxArguments({
    video: 'D:/temp/wcap.mp4',
    systemAudio: 'D:/temp/system.aac',
    microphone: 'D:/temp/microphone.aac',
    audioOffsetSeconds: [0.75, -0.2],
    audioDurations: [60.25, 60.2],
    videoDurationSeconds: 60,
    output: 'D:/temp/mixed.mp4'
  });
  assert.ok(!args.includes('-ss'));
  assert.ok(!args.includes('-itsoffset'));
  const filter = args[args.indexOf('-filter_complex') + 1];
  assert.match(filter, /atrim=start=0\.750000/);
  assert.match(filter, /adelay=200:all=1/);
  assert.match(filter, /amix=inputs=2/);
  assert.doesNotMatch(filter, /atempo/);
});

test('progress parsing and duration calibration use the real media duration', () => {
  const progress = F.parseMuxProgress('frame=1\nout_time_us=1250000\nout_time=00:00:01.250000\nprogress=continue\n');
  assert.equal(progress.outTimeMs, 1250);
  assert.equal(progress.done, false);
  assert.equal(F.durationFromFfmpegOutput('Duration: 01:13:22.50, start: 0.000000'), 4402.5);
  assert.ok(F.audioTempo(100.05, 100) === 0);
  assert.ok(F.audioTempo(102, 100) > 1);
});

test('chapter remux adds one metadata input and maps its chapters without re-encoding video', () => {
  const args = F.muxArguments({
    video: 'D:/temp/wcap.mp4',
    chaptersFile: 'D:/temp/chapters.ffmetadata',
    output: 'D:/temp/out.mp4'
  });
  const chapterInput = args.lastIndexOf('-i');
  assert.equal(args[chapterInput + 1], 'D:/temp/chapters.ffmetadata');
  assert.ok(args.includes('-map_metadata'));
  assert.ok(args.includes('-map_chapters'));
  assert.equal(args[args.indexOf('-map_metadata') + 1], '1');
  assert.equal(args[args.indexOf('-map_chapters') + 1], '1');
  assert.equal(args[args.indexOf('-c:v') + 1], 'copy');
});

test('near-black capture tolerates a few bright cursor or edge pixels', () => {
  const stats = F.inspectBmp(bmp(100, 60, (x, y) => x === 0 && y === 0 ? 255 : 0));
  assert.equal(stats.black, true);
  assert.ok(stats.brightRatio < 0.01);
});

test('a visibly bright capture is not treated as a black screen', () => {
  const stats = F.inspectBmp(bmp(100, 60, x => x < 20 ? 0 : 120));
  assert.equal(stats.black, false);
  assert.ok(stats.brightRatio > 0.01);
});

test('black snapshot detection works from a real BMP file', () => {
  const file = path.join(os.tmpdir(), `qingchang-black-${process.pid}.bmp`);
  fs.writeFileSync(file, bmp(96, 54, () => 0));
  try {
    const stats = F.snapshotStats(file);
    assert.equal(stats.black, true);
    assert.equal(stats.mean, 0);
  } finally {
    fs.rmSync(file, { force: true });
  }
});
