const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const checkup = require('./pc-checkup');

const GB = 1024 ** 3;

test('60Hz display with 144Hz support is flagged and 144Hz is accepted', () => {
  const warn = checkup.refreshRateItem({ currentHz: 60, maxHz: 144 });
  const ok = checkup.refreshRateItem({ currentHz: 144, maxHz: 144 });
  assert.equal(warn.status, 'warn');
  assert.match(warn.summary, /目前仍停留在 60Hz/);
  assert.equal(warn.actionTarget, 'windows-display');
  assert.equal(ok.status, 'ok');
});

test('game mode, duplicate capture and GPU state use plain-language conclusions', () => {
  assert.equal(checkup.gameModeItem(0).status, 'warn');
  assert.equal(checkup.gameModeItem(0).actionLabel, '一键开启');
  assert.equal(checkup.gameModeItem(0).actionTarget, 'checkup:apply-game-mode');
  assert.equal(checkup.gameModeItem(1).status, 'ok');
  assert.equal(Object.hasOwn(checkup.gameModeItem(1), 'actionLabel'), false);
  assert.equal(checkup.captureItem({ gameDvr: 1, appCapture: 0 }).status, 'warn');
  assert.equal(checkup.captureItem({ gameDvr: 1, appCapture: 0 }).actionLabel, '一键关闭');
  assert.equal(checkup.captureItem({ gameDvr: 0, appCapture: 0 }).status, 'ok');
  assert.equal(Object.hasOwn(checkup.captureItem({ gameDvr: 0, appCapture: 0 }), 'actionLabel'), false);
  assert.equal(checkup.gpuItem({
    gpus: [{ name: 'NVIDIA GeForce RTX 4060', driverVersion: '32.0.15.7270', status: 'OK', configManagerErrorCode: 0 }]
  }).status, 'ok');
  assert.equal(checkup.gpuItem({
    gpus: [{ name: 'Intel UHD Graphics', driverVersion: '31.0.101', status: 'OK', configManagerErrorCode: 0 }]
  }).status, 'warn');
  const multiple = checkup.gpuItem({
    gpus: [
      { name: 'ToDesk Virtual Display Adapter', driverVersion: '1.2.3', status: 'OK', configManagerErrorCode: 0 },
      { name: 'NVIDIA GeForce RTX 4060', driverVersion: '32.0.15.9174', status: 'OK', configManagerErrorCode: 0 }
    ]
  });
  assert.match(multiple.currentValue, /^NVIDIA GeForce RTX 4060 · 驱动 591\.74$/);
  assert.doesNotMatch(multiple.currentValue, /ToDesk/);
  assert.equal(checkup.formatGpuDriverVersion('NVIDIA GeForce RTX 4060', '32.0.15.9174'), '591.74');
});

test('system or game drive below 20GB is flagged without hiding healthy drives', () => {
  const result = checkup.diskItem([
    { label: '系统盘', freeBytes: 60 * GB },
    { label: '游戏盘', freeBytes: 19 * GB }
  ]);
  assert.equal(result.status, 'warn');
  assert.match(result.currentValue, /系统盘 60\.0 GB/);
  assert.match(result.summary, /游戏盘/);
  assert.equal(checkup.diskItem([{ label: '系统盘', freeBytes: 20 * GB }]).status, 'ok');
});

test('laptop battery power and power-saver plan are flagged', () => {
  const onBattery = checkup.powerItem({ planName: '平衡', batteryPresent: true, onAc: false });
  const saver = checkup.powerItem({ planName: '节能', batteryPresent: false, onAc: true });
  assert.equal(onBattery.status, 'warn');
  assert.match(onBattery.summary, /没有插电/);
  assert.equal(saver.status, 'warn');
  assert.match(saver.summary, /省电/);
});

test('standard 16GB memory is accepted while genuinely low capacity or high use is flagged', () => {
  assert.equal(checkup.memoryItem({ totalBytes: 16 * GB, freeBytes: 2 * GB }).status, 'warn');
  assert.equal(checkup.memoryItem({ totalBytes: 15.8 * GB, freeBytes: 4 * GB }).status, 'ok');
  assert.equal(checkup.memoryItem({ totalBytes: 14.9 * GB, freeBytes: 3 * GB }).status, 'warn');
  assert.equal(checkup.memoryItem({ totalBytes: 8 * GB, freeBytes: 6 * GB }).status, 'warn');
  assert.equal(checkup.memoryItem({ totalBytes: 32 * GB, freeBytes: 8 * GB }).status, 'ok');
});

test('one failed collector degrades only its own item and run always returns seven items', async () => {
  const report = await checkup.run({
    runPowerShell: async () => ({
      refreshRate: { currentHz: 144, maxHz: 144 },
      gameMode: { value: 1 },
      capture: { gameDvr: 0, appCapture: 0 },
      power: { planName: '平衡', batteryPresent: false, onAc: true },
      memory: { totalBytes: 32 * GB, freeBytes: 12 * GB },
      gpus: [{ name: 'NVIDIA GeForce RTX 4060', driverVersion: '32.0.15.7270', status: 'OK', configManagerErrorCode: 0 }]
    }),
    readDisks: async () => {
      throw new Error('disk read failed');
    },
    readGpuFallback: async () => []
  });
  assert.equal(report.total, 7);
  assert.equal(report.items.length, 7);
  assert.equal(report.items.find(item => item.id === 'disk').status, 'unknown');
  assert.equal(report.items.find(item => item.id === 'display').status, 'ok');
  assert.equal(report.items.find(item => item.id === 'memory').status, 'ok');
});

test('logical disk fallback reports system and game drives when statfs is unavailable', async () => {
  const report = await checkup.run({
    gamePath: 'E:\\Games\\DeltaForce\\DeltaForceClient-Win64-Shipping.exe',
    runPowerShell: async () => ({
      refreshRate: { currentHz: 144, maxHz: 144 },
      gameMode: { value: 1 },
      capture: { gameDvr: 0, appCapture: 0 },
      power: { planName: '平衡', batteryPresent: false, onAc: true },
      memory: { totalBytes: 32 * GB, freeBytes: 12 * GB },
      logicalDisks: [
        { deviceId: 'C:', freeBytes: 60 * GB, sizeBytes: 200 * GB },
        { deviceId: 'E:', freeBytes: 35 * GB, sizeBytes: 500 * GB }
      ],
      gpus: [{ name: 'NVIDIA GeForce RTX 4060', driverVersion: '591.74', status: 'OK', configManagerErrorCode: 0 }]
    }),
    readDisks: async () => [],
    readGpuFallback: async () => []
  });
  const disk = report.items.find(item => item.id === 'disk');
  assert.equal(disk.status, 'ok');
  assert.match(disk.currentValue, /系统盘 60\.0 GB 可用/);
  assert.match(disk.currentValue, /游戏盘 35\.0 GB 可用/);
});

test('Node memory and NVIDIA SMI fallbacks fill missing PowerShell fields', async () => {
  const report = await checkup.run({
    runPowerShell: async () => ({
      refreshRate: { currentHz: 144, maxHz: 144 },
      gameMode: { value: 1 },
      capture: { gameDvr: 0, appCapture: 0 },
      power: { planName: '平衡', batteryPresent: false, onAc: true },
      memory: {},
      gpus: []
    }),
    readDisks: async () => [{ label: '系统盘', freeBytes: 60 * GB }],
    readGpuFallback: async () => [{
      name: 'NVIDIA GeForce RTX 4060',
      driverVersion: '591.74',
      status: 'OK',
      configManagerErrorCode: 0
    }]
  });
  const gpu = report.items.find(item => item.id === 'gpu');
  const memory = report.items.find(item => item.id === 'memory');
  assert.match(gpu.currentValue, /RTX 4060 · 驱动 591\.74/);
  assert.notEqual(memory.status, 'unknown');
  assert.match(memory.currentValue, /GB · 已用 \d+%/);
});

test('summary counts warnings and unknown values and uses a useful headline', () => {
  const items = [
    checkup.refreshRateItem({ currentHz: 60, maxHz: 144 }),
    checkup.gameModeItem(1),
    checkup.unknownItem('gpu')
  ];
  const report = checkup.summarize(items, '2026-12-01T00:00:00.000Z');
  assert.deepEqual({
    total: report.total,
    okCount: report.okCount,
    warnCount: report.warnCount,
    unknownCount: report.unknownCount
  }, { total: 3, okCount: 1, warnCount: 1, unknownCount: 1 });
  assert.match(report.headline, /1 项建议处理/);
});

test('PowerShell collection is fixed, read-only, clean-profile and timeout bounded', async () => {
  let received = '';
  let readDisksCalled = false;
  await checkup.run({
    gamePath: 'D:\\Games\\DeltaForce\\DeltaForceClient-Win64-Shipping.exe',
    timeout: 2500,
    runPowerShell: async script => {
      received = script;
      return '{}';
    },
    readDisks: async () => {
      readDisksCalled = true;
      return [{ label: '系统盘', freeBytes: 100 * GB }];
    },
    readGpuFallback: async () => []
  });
  assert.match(received, /Get-CimInstance Win32_VideoController/);
  assert.match(received, /Get-CimInstance Win32_LogicalDisk/);
  assert.match(received, /powercfg\.exe \/getactivescheme/);
  assert.doesNotMatch(received, /D:\\Games|DeltaForceClient/);
  assert.equal(readDisksCalled, true);
});

test('P1 markup keeps actionable issues separate from quiet healthy rows and wires motion', () => {
  const app = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'pc-checkup.css'), 'utf8');
  const motionJs = fs.readFileSync(path.join(__dirname, 'ui-motion.js'), 'utf8');
  const motionCss = fs.readFileSync(path.join(__dirname, 'ui-motion.css'), 'utf8');
  assert.doesNotMatch(app, /class="pc-checkup-summary"/);
  assert.match(app, /data-pc-checkup-summary/);
  assert.match(app, /filter\(item=>item\.status!=='ok'\)/);
  assert.match(app, /issues\.length===1\?' is-single'/);
  assert.match(app, /class="pc-checkup-ok-list"/);
  assert.match(app, /data-checkup-id=/);
  assert.match(app, /'checkup:apply-game-mode':\['gameMode'/);
  assert.match(app, /'checkup:apply-capture':\['capture'/);
  assert.match(app, /'checkup:apply-power':\['power'/);
  assert.match(app, /runPcCheckup\(\{silentRefresh:true/);
  assert.match(app, /QingchangMotion\.springPop\(item\?\.querySelector\('\.pc-checkup-dot'\)\)/);
  assert.match(app, /class="card rollback-promise"><div>[\s\S]*?<\/section>\s+\$\{rollbackCenterError/);
  assert.match(css, /\.pc-checkup-issues\{[^}]*auto-fit/);
  assert.match(css, /\.pc-checkup-issues\.is-single \.pc-checkup-item\{[^}]*display:grid/);
  assert.match(css, /\.pc-checkup-ok-list\{[^}]*repeat\(2/);
  assert.match(css, /\.rollback-item-shell\.is-removing\{[^}]*grid-template-rows:0fr[^}]*opacity:0/);
  assert.match(css, /\.rollback-target-highlight\{[^}]*animation:rollback-highlight 1200ms var\(--ease-apple\)\}/);
  assert.doesNotMatch(css, /border-color:inherit/);
  assert.match(motionJs, /\.optimization-tabs \.optimization-tab\.is-active/);
  assert.match(motionCss, /\.optimization-tabs/);
  assert.match(app, /\['nvidia-profile','nvidia-nip'\]\.includes\(item\.restoreKind\)/);
  assert.match(app, /api\.restoreNvidiaPreset\(item\.restoreRef\.file\)/);
  assert.match(app, /config\.nvidiaLastApply=\{\.\.\.result,status:'restored',verified:true/);
  assert.match(app, /await animateRollbackItemRestore\(id,button\)/);
  assert.doesNotMatch(app, /toast\('已打开原始 NVIDIA 配置/);
});

test('P2 game-session and NVIDIA cards stay plain-language, stateful and motion-safe', () => {
  const app = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'pc-checkup.css'), 'utf8');
  const gameCard = app.match(/function renderGameSessionCard\(\)\{[\s\S]*?\n\}/)?.[0] || '';
  const nvidiaCard = app.match(/function renderNvidiaVibranceCard\(\)\{[\s\S]*?\n\}/)?.[0] || '';
  const userFacing = `${gameCard}\n${nvidiaCard}`;
  assert.match(gameCard, /data-game-session-master/);
  assert.match(gameCard, /qc-collapse game-session-options/);
  assert.match(gameCard, /data-act="game-session-stop"/);
  assert.match(gameCard, /笔记本使用电池时自动跳过/);
  assert.match(gameCard, /画面色彩增强/);
  assert.match(nvidiaCard, /nvidiaVibranceStatus\.supported===false/);
  assert.match(nvidiaCard, /nvidiaVibranceStatus\.supported==null/);
  assert.match(nvidiaCard, /data-nvidia-vibrance-range/);
  assert.match(nvidiaCard, /data-act="nvidia-vibrance-preview"/);
  assert.match(nvidiaCard, /原色/);
  assert.match(nvidiaCard, /通透/);
  assert.match(nvidiaCard, /浓郁/);
  assert.doesNotMatch(userFacing, /NvAPI|DVCLevel|DisplayHandle|0x4A82C2B1|powerSaveBlocker|GUID|REG_DWORD/);
  assert.match(app, /api\.onGameSessionUpdate\?\.\(value=>applyGameSessionStatus\(value\)\)/);
  assert.match(app, /api\.onNvidiaVibranceUpdate\?\.\(value=>applyNvidiaVibranceStatus\(value\)\)/);
  assert.match(css, /\.game-session-pulse\.is-waiting/);
  assert.match(css, /\.game-session-pulse\.is-active/);
  assert.match(css, /\.nvidia-vibrance-slider-row input\[type="range"\]::-webkit-slider-runnable-track/);
  assert.match(css, /var\(--dur-state\) var\(--ease-apple\)/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)/);
  assert.doesNotMatch(css, /transition\s*:\s*all/);
  assert.doesNotMatch(css, /max-height\s*:/);
});

test('P3 NVIDIA DLSS card keeps the complete control set and honest result states', () => {
  const app = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'adminator-adapter.css'), 'utf8');
  const card = app.match(/function renderNvidiaDlssCard\(\)\{[\s\S]*?\n\}/)?.[0] || '';
  const tone = app.match(/function nvidiaResultTone\(result\)\{[\s\S]*?\n\}/)?.[0] || '';
  assert.match(card, /已自动找到《三角洲行动》/);
  assert.match(card, /data-act="select-nvidia-game"/);
  assert.match(card, /清晰流畅 · 主播/);
  assert.match(card, /性能优先 · 陪玩/);
  for (const model of ['K', 'J', 'L', 'M', 'C', 'off']) {
    assert.match(card, new RegExp(`\\['${model}',`));
  }
  assert.match(card, /强制 DLAA 原生抗锯齿/);
  assert.equal((card.match(/data-act="apply-nvidia-preset"/g) || []).length, 1);
  assert.match(tone, /已写入并核验/);
  assert.match(tone, /已提交导入 · 待复核/);
  assert.match(tone, /status==='restored'.*?已恢复原配置/);
  assert.match(card, /result&&!resultComplete.*?重新回读核验/);
  assert.doesNotMatch(card, /0x10E41|DWORD|ProfileSetting|Base Profile|\.nip|DRS/);
  assert.match(css, /\.nvidia-model-grid\{[^}]*repeat\(6/);
  assert.match(css, /\.nvidia-dlaa-row\.is-on/);
  assert.match(css, /\.nvidia-dlss-progress\{[^}]*margin:0 22px/);
  assert.match(css, /\.nvidia-dlss-progress\.is-open\{[^}]*margin-top:16px/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)/);
});
