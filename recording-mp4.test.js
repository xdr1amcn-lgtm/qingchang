const { nativeResource } = require('./test-support/native-resources');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { inspectRecording, hasFirstFrame } = require('./recording-mp4');

const ffmpeg = nativeResource('recording', 'ffmpeg', 'ffmpeg.exe');

function runFfmpeg(args) {
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
    windowsHide: true,
    stdio: 'ignore',
    timeout: 30000
  });
}

function box(type, body = Buffer.alloc(0)) {
  const value = Buffer.alloc(8 + body.length);
  value.writeUInt32BE(value.length, 0);
  value.write(type, 4, 'ascii');
  body.copy(value, 8);
  return value;
}

test('inspectRecording reports video duration separately from longer audio', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-mp4-'));
  const file = path.join(directory, 'short-video-long-audio.mp4');
  try {
    runFfmpeg([
      '-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=2',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=10',
      '-map', '0:v:0', '-map', '1:a:0',
      '-c:v', 'mpeg4', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
      '-movflags', '+faststart', file
    ]);
    const info = inspectRecording(file);
    assert.ok(Math.abs(info.videoDurationMs - 2000) <= 200);
    assert.ok(Math.abs(info.audioDurationMs - 10000) <= 500);
    assert.ok(info.containerDurationMs >= info.videoDurationMs);
    assert.equal(info.durationMs, info.videoDurationMs);
    assert.equal(info.videoFrames, 50);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('hasFirstFrame accepts a one-frame fragmented mp4 even when it is small', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-first-frame-'));
  const file = path.join(directory, 'one-frame.mp4');
  try {
    runFfmpeg([
      '-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=1',
      '-frames:v', '1', '-an', '-c:v', 'mpeg4', '-pix_fmt', 'yuv420p',
      '-movflags', 'frag_keyframe+empty_moov', file
    ]);
    assert.ok(fs.statSync(file).size < 32768);
    assert.equal(hasFirstFrame(file), true);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('hasFirstFrame waits on a file without moof or mdat', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-first-frame-empty-'));
  const file = path.join(directory, 'headers-only.mp4');
  try {
    fs.writeFileSync(file, Buffer.concat([
      box('ftyp', Buffer.from('isom0000', 'ascii')),
      box('moov')
    ]));
    assert.equal(hasFirstFrame(file), false);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
