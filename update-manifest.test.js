'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const {
  parseArgs,
  generateManifest
} = require('./scripts/generate-update-manifest');

function tempFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-manifest-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const installer = path.join(root, 'qingchang-setup.exe');
  const bytes = Buffer.concat([Buffer.from('MZ'), Buffer.from('test installer body')]);
  fs.writeFileSync(installer, bytes);
  return { root, installer, bytes };
}

test('manifest CLI arguments support repeated mirrors and notes', () => {
  const parsed = parseArgs([
    '--version', 'v0.16.0',
    '--installer', 'setup.exe',
    '--url', 'https://updates.invalid/setup.exe',
    '--mirror', 'https://mirror.invalid/setup.exe',
    '--notes', '第一项',
    '--notes=第二项|第三项',
    '--mandatory'
  ]);
  assert.equal(parsed.version, 'v0.16.0');
  assert.deepEqual(parsed.mirrors, ['https://mirror.invalid/setup.exe']);
  assert.deepEqual(parsed.notes, ['第一项', '第二项', '第三项']);
  assert.equal(parsed.mandatory, true);
});

test('manifest generator calculates real size and SHA-256 from an MZ executable', async t => {
  const { root, installer, bytes } = tempFixture(t);
  const output = path.join(root, 'latest.json');
  const result = await generateManifest({
    version: '0.16.0',
    installer,
    url: 'https://updates.invalid/qingchang-0.16.0-setup.exe',
    mirrors: ['https://mirror.invalid/qingchang-0.16.0-setup.exe'],
    notes: ['新增内置更新'],
    releasedAt: '2026-11-29',
    out: output,
    mandatory: false
  });
  const digest = crypto.createHash('sha256').update(bytes).digest('hex');
  assert.equal(result.sha256, digest);
  assert.equal(result.bytes, bytes.length);
  const saved = JSON.parse(fs.readFileSync(output, 'utf8'));
  assert.deepEqual(saved, result.manifest);
  assert.equal(saved.installer.size, bytes.length);
  assert.equal(saved.installer.sha256, digest);
});

test('manifest generator rejects non-PE files and non-HTTPS URLs', async t => {
  const { root, installer } = tempFixture(t);
  const output = path.join(root, 'latest.json');
  fs.writeFileSync(installer, 'not-an-exe');
  await assert.rejects(generateManifest({
    version: '0.16.0',
    installer,
    url: 'https://updates.invalid/setup.exe',
    notes: ['x'],
    out: output
  }), /MZ/);
  fs.writeFileSync(installer, Buffer.from('MZok'));
  await assert.rejects(generateManifest({
    version: '0.16.0',
    installer,
    url: 'http://updates.invalid/setup.exe',
    notes: ['x'],
    out: output
  }), /HTTPS/);
});

test('manifest generator is runnable as a one-command CLI', t => {
  const { root, installer, bytes } = tempFixture(t);
  const output = path.join(root, 'cli-latest.json');
  const script = path.join(__dirname, 'scripts', 'generate-update-manifest.js');
  const result = spawnSync(process.execPath, [
    script,
    '--version', '0.16.0',
    '--installer', installer,
    '--url', 'https://updates.invalid/setup.exe',
    '--notes', '一键生成',
    '--released-at', '2026-11-29',
    '--out', output
  ], { encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.existsSync(output), true);
  const saved = JSON.parse(fs.readFileSync(output, 'utf8'));
  assert.equal(saved.installer.size, bytes.length);
  assert.equal(saved.notes[0], '一键生成');
});

test('installer script enables per-user install, app closing and conditional auto restart', () => {
  const source = fs.readFileSync(path.join(__dirname, 'installer.iss'), 'utf8');
  assert.match(source, /PrivilegesRequired=lowest/);
  assert.match(source, /CloseApplications=yes/);
  assert.match(source, /CloseApplicationsFilter=轻场\.exe/);
  assert.match(source, /\[Run\]/);
  assert.match(source, /Flags:\s*nowait shellexec/);
  assert.match(source, /ParamCount/);
  assert.match(source, /ParamStr\(Index\)/);
  assert.match(source, /ParamValue\s*=\s*'\/AUTORESTART=1'/);
  assert.match(source, /ParamValue\s*=\s*'\/AUTORESTART'/);
  assert.match(source, /ShouldAutoRestart/);
});

test('installer update mode preserves desktop choices, explains progress and uses faster compression', () => {
  const source = fs.readFileSync(path.join(__dirname, 'installer.iss'), 'utf8');
  const desktopIcon = source
    .split(/\r?\n/)
    .find(line => line.includes('{autodesktop}\\轻场'));
  assert.ok(desktopIcon, 'desktop icon entry must exist');
  assert.match(desktopIcon, /Check:\s*ShouldCreateDesktopIcon/);
  assert.match(
    source,
    /function\s+ShouldCreateDesktopIcon\(\):\s*Boolean;[\s\S]*?Result\s*:=\s*not\s+ShouldAutoRestart\(\);[\s\S]*?end;/i
  );
  assert.match(source, /WizardForm\.Caption\s*:=\s*'正在更新轻场'/);
  assert.match(source, /WizardForm\.PageNameLabel\.Caption\s*:=\s*'正在更新轻场 \{#MyAppVersion\}'/);
  assert.match(source, /WizardForm\.PageDescriptionLabel\.Caption\s*:=\s*'正在更新程序文件，完成后会自动重新打开轻场，请稍候…'/);
  assert.match(source, /^Compression=lzma2\/fast\s*$/m);
  assert.match(source, /^SolidCompression=no\s*$/m);
});
