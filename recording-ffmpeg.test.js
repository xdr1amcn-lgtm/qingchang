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
    systemAudio: 'D:/temp/system.wav',
    microphone: 'D:/temp/microphone.wav',
    audioOffsetSeconds: -0.42,
    output: 'D:/录像/三角洲行动.mp4'
  });
  assert.equal(args.filter(value => value === '-c:v').length, 1);
  assert.equal(args[args.indexOf('-c:v') + 1], 'copy');
  assert.ok(args.includes('-filter_complex'));
  assert.match(args.join(' '), /amix=inputs=2/);
  assert.ok(args.includes('-itsoffset'));
  assert.ok(args.includes('0.42'));
  assert.ok(!args.includes('gdigrab'));
  assert.ok(!args.includes('rawvideo'));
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
