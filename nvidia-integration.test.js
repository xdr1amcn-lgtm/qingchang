const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  DLAA_ENABLED_ID,
  DLSS_MODEL,
  DLSS_OVERRIDE_ID,
  DLSS_PRESET_ID,
  buildNip,
  detectDeltaForceExecutable,
  verifyNipReadback,
  createNvidiaIntegrationController
} = require('./nvidia-integration');

const EXE = 'D:\\Games\\Delta Force\\Game\\DeltaForce\\Binaries\\Win64\\DeltaForceClient-Win64-Shipping.exe';

function decode(options) {
  const buffer = buildNip({ executable: EXE, ...options });
  assert.equal(buffer[0], 0xff);
  assert.equal(buffer[1], 0xfe);
  return buffer.subarray(2).toString('utf16le');
}

function settingValue(xml, profileName, id) {
  const profile = [...xml.matchAll(/<Profile>[\s\S]*?<\/Profile>/g)]
    .map(match => match[0])
    .find(block => block.includes(`<ProfileName>${profileName}</ProfileName>`));
  assert.ok(profile, `missing profile ${profileName}`);
  const setting = new RegExp(
    `<SettingID>${id}</SettingID><SettingValue>([^<]+)</SettingValue>`
  ).exec(profile);
  return setting ? Number(setting[1]) : null;
}

test('builds every DLSS 4 model and keeps DLAA values internally consistent', () => {
  const expected = { off: 0, C: 3, J: 10, K: 11, L: 12, M: 13 };
  for (const [model, value] of Object.entries(expected)) {
    assert.equal(DLSS_MODEL[model], value);
    const withoutDlaa = decode({ preset: 'clarity', model, dlaa: false });
    assert.equal(settingValue(withoutDlaa, 'Delta Force', DLSS_PRESET_ID), value);
    assert.equal(settingValue(withoutDlaa, 'Delta Force', DLAA_ENABLED_ID), 0);
    assert.equal(settingValue(withoutDlaa, 'Delta Force', DLSS_OVERRIDE_ID), model === 'off' ? 0 : 1);

    const withDlaa = decode({ preset: 'performance', model, dlaa: true });
    assert.equal(settingValue(withDlaa, 'Delta Force', DLAA_ENABLED_ID), 1);
    assert.equal(settingValue(withDlaa, 'Delta Force', DLSS_OVERRIDE_ID), 1);
  }
});

test('keeps the two named driver presets isolated in Base Profile', () => {
  const clarity = decode({ preset: 'clarity', model: 'K', dlaa: false });
  const performance = decode({ preset: 'performance', model: 'J', dlaa: true });
  assert.equal(settingValue(clarity, 'Base Profile', 13510289), 0);
  assert.equal(settingValue(clarity, 'Base Profile', 276652957), 2);
  assert.equal(settingValue(performance, 'Base Profile', 13510289), 20);
  assert.equal(settingValue(performance, 'Base Profile', 276652957), 0);
  assert.equal(settingValue(clarity, 'Delta Force', 13510289), null);
});

test('verifies readback in UTF-16LE and UTF-8 with or without BOM', () => {
  const options = { preset: 'clarity', model: 'L', executable: EXE, dlaa: true };
  const utf16 = buildNip(options);
  const text = utf16.subarray(2).toString('utf16le');
  const utf8Bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, 'utf8')]);
  const utf8 = Buffer.from(text, 'utf8');
  for (const buffer of [utf16, utf8Bom, utf8]) {
    const result = verifyNipReadback(buffer, options);
    assert.equal(result.status, 'verified');
    assert.equal(result.verified, true);
    assert.deepEqual(result.mismatches, []);
  }
});

test('reports a mismatch for missing settings or damaged XML without throwing', () => {
  const options = { preset: 'performance', model: 'M', executable: EXE, dlaa: false };
  const text = decode(options).replace(
    new RegExp(`<SettingID>${DLAA_ENABLED_ID}</SettingID><SettingValue>0</SettingValue>`),
    ''
  );
  const mismatch = verifyNipReadback(Buffer.from(text, 'utf8'), options);
  assert.equal(mismatch.status, 'mismatch');
  assert.equal(mismatch.verified, false);
  assert.ok(mismatch.mismatches.length > 0);

  const damaged = verifyNipReadback(Buffer.from('<ArrayOfProfile><Profile>', 'utf8'), options);
  assert.equal(damaged.status, 'mismatch');
  assert.equal(damaged.verified, false);
  assert.match(damaged.error, /备份|回读|三角洲/);
});

test('automatic detection prefers a valid saved game path', async () => {
  const result = await detectDeltaForceExecutable({
    savedExecutable: EXE,
    exists: candidate => candidate === EXE,
    processPaths: async () => [],
    registryPaths: async () => [],
    driveRoots: () => []
  });
  assert.deepEqual(result, {
    found: true,
    executable: EXE,
    sourceLabel: '手动选择'
  });
});

test('automatic detection finds a running game before scanning drives', async () => {
  const running = 'E:\\Runtime\\DeltaForceClient-Win64-Shipping.exe';
  const result = await detectDeltaForceExecutable({
    exists: candidate => candidate === running,
    processPaths: async () => [running],
    registryPaths: async () => [],
    driveRoots: () => []
  });
  assert.equal(result.executable, running);
  assert.equal(result.sourceLabel, '正在运行的游戏');
});

test('automatic detection scans WeGame rail apps', async () => {
  const expected = path.join('D:\\', 'WeGameApps', 'rail_apps', '三角洲行动', 'Game', 'DeltaForce', 'Binaries', 'Win64', path.basename(EXE));
  const result = await detectDeltaForceExecutable({
    exists: candidate => candidate === expected,
    processPaths: async () => [],
    registryPaths: async () => [],
    driveRoots: () => ['D:\\'],
    readdir: candidate => {
      if (candidate === path.join('D:\\', 'WeGameApps', 'rail_apps')) return [{ name: '三角洲行动' }];
      throw new Error('not found');
    }
  });
  assert.equal(result.executable, expected);
  assert.equal(result.sourceLabel, 'WeGame 安装目录');
});

test('automatic detection scans Steam common libraries', async () => {
  const expected = path.join('D:\\', 'SteamLibrary', 'steamapps', 'common', 'Delta Force', 'Game', 'DeltaForce', 'Binaries', 'Win64', path.basename(EXE));
  const result = await detectDeltaForceExecutable({
    exists: candidate => candidate === expected,
    processPaths: async () => [],
    registryPaths: async () => [],
    driveRoots: () => ['D:\\'],
    readdir: () => {
      throw new Error('not found');
    }
  });
  assert.equal(result.executable, expected);
  assert.equal(result.sourceLabel, 'Steam 安装目录');
});

test('automatic detection returns a quiet not-found result', async () => {
  const result = await detectDeltaForceExecutable({
    exists: () => false,
    processPaths: async () => [],
    registryPaths: async () => [],
    driveRoots: () => ['C:\\']
  });
  assert.deepEqual(result, {
    found: false,
    executable: '',
    sourceLabel: '未自动找到'
  });
});

test('one-click apply backs up before writing and verifies the readback', async () => {
  const calls = [];
  const progress = [];
  const options = { preset: 'clarity', model: 'K', executable: EXE, dlaa: true };
  const adapter = {
    supported: async () => true,
    backup: async () => {
      calls.push('backup');
      return { file: 'C:\\Data\\original.nip', tool: { executable: 'tool.exe', folder: 'C:\\Tool' } };
    },
    prepareTarget: async input => {
      calls.push('prepareTarget');
      return JSON.stringify(input);
    },
    importPreset: async file => {
      calls.push(`import:${file.startsWith('{')}`);
      return { ok: true, mode: 'silent' };
    },
    readback: async () => {
      calls.push('readback');
      return buildNip(options);
    },
    openManual: async () => {
      calls.push('manual');
    },
    progress: async value => progress.push(value.stage)
  };
  const controller = createNvidiaIntegrationController({ adapter, now: () => 123 });
  const result = await controller.apply(options);
  assert.equal(result.status, 'verified');
  assert.equal(result.verified, true);
  assert.equal(result.backup, 'C:\\Data\\original.nip');
  assert.deepEqual(calls, ['backup', 'prepareTarget', 'import:true', 'readback']);
  assert.deepEqual(progress, ['backup', 'write', 'readback', 'done']);
});

test('silent import failure opens the tool and reports imported-unverified honestly', async () => {
  const options = { preset: 'performance', model: 'J', executable: EXE, dlaa: false };
  let manualOpened = false;
  const controller = createNvidiaIntegrationController({
    adapter: {
      supported: async () => true,
      backup: async () => ({ file: 'C:\\Data\\original.nip', tool: {} }),
      prepareTarget: async () => 'C:\\Data\\target.nip',
      importPreset: async () => ({ ok: false, mode: 'manual', error: 'unsupported' }),
      openManual: async () => {
        manualOpened = true;
      },
      progress: () => {}
    }
  });
  const result = await controller.apply(options);
  assert.equal(result.status, 'imported-unverified');
  assert.equal(result.verified, false);
  assert.equal(manualOpened, true);
});

test('restore imports the protected backup and confirms the resulting readback', async () => {
  const original = buildNip({
    preset: 'clarity',
    model: 'C',
    executable: EXE,
    dlaa: false
  });
  const calls = [];
  const controller = createNvidiaIntegrationController({
    adapter: {
      supported: async () => true,
      assertFile: async file => {
        calls.push('assert');
        return file;
      },
      readFile: async () => {
        calls.push('readFile');
        return original;
      },
      importPreset: async file => {
        calls.push(`import:${path.basename(file)}`);
        return { ok: true };
      },
      readback: async () => {
        calls.push('readback');
        return original;
      },
      openManual: async () => {},
      progress: () => {}
    }
  });
  const result = await controller.restore('C:\\Data\\original.nip');
  assert.equal(result.status, 'verified');
  assert.equal(result.verified, true);
  assert.deepEqual(calls, ['assert', 'readFile', 'import:original.nip', 'readback']);
});

test('NVIDIA IPC and preload signatures all enforce senderOk and fixed values', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
  for (const name of [
    'qingchang:open-nvidia-app',
    'qingchang:nvidia-select-game',
    'qingchang:nvidia-preset-status',
    'qingchang:nvidia-apply',
    'qingchang:nvidia-recheck',
    'qingchang:nvidia-restore',
    'qingchang:nvidia-open-preset',
    'qingchang:nvidia-open-backup'
  ]) {
    const pattern = new RegExp(`ipcMain\\.handle\\('${name}',\\s*async\\s*\\(?event(?:,\\s*[^)]*)?\\)?\\s*=>\\s*\\{\\s*if\\s*\\(!senderOk\\(event\\)\\)`);
    assert.match(main, pattern, `${name} must validate the sender before work`);
  }
  assert.match(main, /Object\.hasOwn\(nvidiaIntegration\.DLSS_MODEL,\s*options\.model\)/);
  assert.match(preload, /nvidiaPresetStatus:\s*savedExecutable\s*=>\s*ipcRenderer\.invoke\('qingchang:nvidia-preset-status',\s*savedExecutable\)/);
  assert.match(preload, /applyNvidiaPreset:\s*options\s*=>\s*ipcRenderer\.invoke\('qingchang:nvidia-apply',\s*options\)/);
  assert.match(preload, /restoreNvidiaPreset:\s*file\s*=>\s*ipcRenderer\.invoke\('qingchang:nvidia-restore',\s*file\)/);
  assert.match(preload, /openNvidiaPreset:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('qingchang:nvidia-open-preset'\)/);
});

test('verifyNipReadback supports restoring stock empty or partial original backups cleanly', () => {
  const emptyBackup = Buffer.concat([
    Buffer.from([0xff, 0xfe]),
    Buffer.from('<?xml version="1.0" encoding="utf-16"?>\r\n<ArrayOfProfile />\r\n', 'utf16le')
  ]);
  const emptyReadback = verifyNipReadback(emptyBackup, emptyBackup);
  assert.equal(emptyReadback.status, 'verified');
  assert.equal(emptyReadback.verified, true);

  const partialBackup = Buffer.from(
    '<?xml version="1.0" encoding="utf-8"?><ArrayOfProfile><Profile><ProfileName>Base Profile</ProfileName><Executeables /><Settings><ProfileSetting><SettingID>1675263</SettingID><SettingValue>1</SettingValue></ProfileSetting></Settings></Profile></ArrayOfProfile>',
    'utf8'
  );
  const partialReadback = verifyNipReadback(partialBackup, partialBackup);
  assert.equal(partialReadback.status, 'verified');
  assert.equal(partialReadback.verified, true);
});

test('native adapter resolves tool automatically on restore/recheck and keeps readback out of backups folder', () => {
  const source = fs.readFileSync(path.join(__dirname, 'nvidia-integration.js'), 'utf8');
  assert.match(source, /async function importPreset\(file, tool\)[\s\S]*const activeTool = tool \|\| prepareTool\(userDataPath\)/);
  assert.match(source, /async function openManual\(file, tool\)[\s\S]*const activeTool = tool \|\| prepareTool\(userDataPath\)/);
  assert.match(source, /async function readback\(tool\)[\s\S]*const activeTool = tool \|\| prepareTool\(userDataPath\)[\s\S]*'nvidia-readback'[\s\S]*fs\.rmSync\(file/);
});
