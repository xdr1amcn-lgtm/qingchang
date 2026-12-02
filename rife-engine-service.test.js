const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const R = require('./rife-engine-service');

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function makeZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const data = Buffer.from(entry.data);
    const checksum = R.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const centralBuffer = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuffer.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuffer, end]);
}

function fixture() {
  const executable = Buffer.from('fake-rife-executable-with-enough-bytes');
  const modelBin = Buffer.from('fake-rife-model-bin-with-enough-bytes');
  const modelParam = Buffer.from('fake-rife-model-param-with-enough-bytes');
  const rules = {
    executable: { relativePath: 'rife-ncnn-vulkan.exe', sha256: sha256(executable) },
    modelBin: { relativePath: path.join('rife-v4.26', 'flownet.bin'), sha256: sha256(modelBin) },
    modelParam: { relativePath: path.join('rife-v4.26', 'flownet.param'), sha256: sha256(modelParam) }
  };
  const zip = makeZip([
    { name: 'windows/rife-ncnn-vulkan.exe', data: executable },
    { name: 'windows/rife-v4.26/flownet.bin', data: modelBin },
    { name: 'windows/rife-v4.26/flownet.param', data: modelParam },
    { name: 'windows/LICENSE', data: Buffer.from('MIT License') }
  ]);
  return { executable, modelBin, modelParam, rules, zip };
}

function responseFor(buffer) {
  return new Response(buffer, {
    status: 200,
    headers: { 'content-length': String(buffer.length) }
  });
}

test('GPU recommendation prefers a real discrete card and ignores virtual displays', () => {
  assert.deepEqual(
    R.recommendationForGpuNames([
      'ToDesk Virtual Display',
      'Microsoft Basic Display Adapter',
      'NVIDIA GeForce RTX 4060',
      'Intel(R) UHD Graphics'
    ]),
    { gpuName: 'NVIDIA GeForce RTX 4060', recommendedMode: 'platform60' }
  );
  assert.equal(R.recommendationForGpuNames(['Intel(R) UHD Graphics']).recommendedMode, 'original');
  assert.equal(R.recommendationForGpuNames(['Parsec Virtual Display']).gpuName, '');
});

test('RIFE installs from a local mock download and verifies the three required files', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-rife-install-'));
  const data = fixture();
  try {
    const service = R.createRifeEngineService({
      userDataDir: root,
      fetchImpl: async () => responseFor(data.zip),
      detectGpuNames: async () => ['NVIDIA GeForce RTX 4060'],
      coreFiles: data.rules,
      optionalRuntime: null
    });
    const progress = [];
    const installed = await service.install({ onProgress: value => progress.push(value.progress) });
    assert.equal(installed.installed, true);
    assert.equal(progress.at(-1), 100);
    assert.equal(fs.readFileSync(path.join(installed.root, 'rife-v4.26', 'flownet.bin')).toString(), data.modelBin.toString());
    assert.equal((await service.verifyInstalled()).installed, true);
    assert.equal((await service.getStatus()).recommendedMode, 'platform60');
    assert.deepEqual(fs.readdirSync(path.join(root, 'rife-engine')).filter(name => name.startsWith('.install-')), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a tampered downloaded file is rejected without leaving a partially installed engine', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-rife-tamper-'));
  try {
    const data = fixture();
    const tampered = makeZip([
      { name: 'windows/rife-ncnn-vulkan.exe', data: Buffer.from(`${data.executable}tampered`) },
      { name: 'windows/rife-v4.26/flownet.bin', data: data.modelBin },
      { name: 'windows/rife-v4.26/flownet.param', data: data.modelParam },
      { name: 'windows/LICENSE', data: Buffer.from('MIT License') }
    ]);
    const service = R.createRifeEngineService({
      userDataDir: root,
      fetchImpl: async () => responseFor(tampered),
      detectGpuNames: async () => [],
      coreFiles: data.rules,
      optionalRuntime: null
    });
    await assert.rejects(service.install(), /补帧程序校验失败/);
    assert.equal((await service.verifyInstalled()).installed, false);
    assert.deepEqual(fs.readdirSync(path.join(root, 'rife-engine')).filter(name => name.startsWith('.install-')), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('cancelInstall aborts an in-flight download and removes temporary files', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-rife-cancel-'));
  const data = fixture();
  try {
    let started;
    const begun = new Promise(resolve => { started = resolve; });
    const service = R.createRifeEngineService({
      userDataDir: root,
      detection: async () => [],
      detectGpuNames: async () => [],
      coreFiles: data.rules,
      optionalRuntime: null,
      fetchImpl: async (_url, { signal }) => {
        started();
        return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
          }, { once: true });
        });
      }
    });
    const install = service.install();
    await begun;
    assert.equal((await service.getStatus()).installing, true);
    await service.cancelInstall();
    await assert.rejects(install, /安装已取消/);
    assert.equal((await service.getStatus()).installing, false);
    assert.deepEqual(fs.readdirSync(path.join(root, 'rife-engine')).filter(name => name.startsWith('.install-')), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
