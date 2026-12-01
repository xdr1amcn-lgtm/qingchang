const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const center = require('./rollback-center');

function fixture() {
  return {
    state: {
      savedAt: 50,
      settings: {
        optimization: {
          tweakBackup: {
            gameMode: { exists: true, type: 'REG_DWORD', value: 0 }
          },
          tweakBackupAt: { gameMode: 100 },
          previousPowerGuid: '381b4222-f694-41f0-9685-ff5bb260df2e',
          previousPowerGuidAt: 200,
          nvidiaBackup: 'C:\\Data\\nvidia-profile-inspector\\original.nip',
          nvidiaBackupAt: 300,
          gpuSpoofBackup: {
            pnpId: 'PCI\\VEN_10DE&DEV_2882&SUBSYS_00000000&REV_A1\\4&123&0&0008',
            name: 'NVIDIA GeForce RTX 4060',
            friendlyName: { exists: true, value: 'NVIDIA GeForce RTX 4060' },
            driverDesc: { exists: true, value: 'NVIDIA GeForce RTX 4060' }
          },
          gpuSpoofBackupAt: 400
        }
      }
    },
    psoStatus: {
      backups: [{
        id: 'cache-1',
        executable: 'D:\\Games\\DeltaForce\\Binaries\\Win64\\DeltaForceClient-Win64-Shipping.exe',
        backup: 'D:\\Games\\DeltaForce\\Saved\\PSOCache.qingchang-backup-500',
        bytes: 10 * 1024 * 1024,
        at: 500
      }]
    },
    repairStatus: {
      runs: [{
        id: 'repair-1',
        at: 600,
        phase: 'followup',
        backups: [
          { id: 'b1', title: '缓存', restored: false },
          { id: 'b2', title: '设置', restored: true }
        ]
      }]
    }
  };
}

test('rollback center aggregates all six existing backup sources', () => {
  const snapshot = center.aggregateRollback(fixture());
  assert.equal(snapshot.pendingCount, 6);
  assert.deepEqual(new Set(snapshot.items.map(item => item.category)), new Set([
    '系统优化', '电源计划', '显卡配置', '显卡名称', '游戏缓存', '掉帧修复'
  ]));
  assert.equal(snapshot.guidanceCount, 0);
  assert.equal(snapshot.directCount, 6);
});

test('rollback items are ordered by latest update first', () => {
  const snapshot = center.aggregateRollback(fixture());
  assert.deepEqual(snapshot.items.map(item => item.updatedAt), [600, 500, 400, 300, 200, 100]);
});

test('rollback center has an explicit empty state', () => {
  const snapshot = center.aggregateRollback({ state: { settings: { optimization: {} } } });
  assert.equal(snapshot.empty, true);
  assert.equal(snapshot.pendingCount, 0);
  assert.equal(snapshot.emptyTitle, '当前没有待恢复的改动，这台电脑保持原状。');
});

test('direct restore and guided restoration are distinguished', () => {
  const snapshot = center.aggregateRollback(fixture());
  const nvidia = snapshot.items.find(item => item.restoreKind === 'nvidia-profile');
  const pso = snapshot.items.find(item => item.restoreKind === 'pso-cache');
  const repair = snapshot.items.find(item => item.restoreKind === 'frame-repair');
  assert.equal(nvidia.canRestoreDirectly, true);
  assert.match(nvidia.detail, /恢复为这次画面方案应用前的状态/);
  assert.equal(pso.canRestoreDirectly, true);
  assert.equal(repair.restoreRef.pendingCount, 1);
});

test('NVIDIA DLSS backup is summarized in plain language and stays directly recoverable', () => {
  const data = fixture();
  data.state.settings.optimization.nvidiaBackup = {
    file: 'C:\\Data\\nvidia-backups\\original.nip',
    at: 300,
    summary: 'NVIDIA 驱动（性能优先） + K 模型 + DLAA'
  };
  const snapshot = center.aggregateRollback(data);
  const nvidia = snapshot.items.find(item => item.restoreKind === 'nvidia-profile');
  assert.equal(nvidia.canRestoreDirectly, true);
  assert.match(nvidia.detail, /性能优先/);
  assert.match(nvidia.detail, /K 模型/);
  assert.match(nvidia.detail, /DLAA/);
  assert.doesNotMatch(`${nvidia.title}\n${nvidia.detail}`, /0x|DWORD|ProfileSetting|Base Profile|\.nip/i);
});

test('rollback copy avoids registry and file-format jargon', () => {
  const snapshot = center.aggregateRollback(fixture());
  const details = snapshot.items.map(item => item.detail).join('\n');
  for (const jargon of ['REG_DWORD', 'REG_SZ', 'FriendlyName', 'DriverDesc', 'PSOCache', '.nip']) {
    assert.doesNotMatch(details, new RegExp(jargon.replace('.', '\\.'), 'i'));
  }
  assert.match(
    snapshot.items.find(item => item.id === 'tweak:gameMode').detail,
    /轻场修改前的状态（关闭）/
  );
  assert.match(
    snapshot.items.find(item => item.id === 'gpu-spoof:original').detail,
    /电脑原本的名称/
  );
  assert.match(
    snapshot.items.find(item => item.id === 'pso:cache-1').detail,
    /重建前的游戏着色器缓存/
  );
});

test('bulk restoration selection is limited to system tweaks and the power plan', () => {
  const snapshot = center.aggregateRollback(fixture());
  const selected = center.bulkSystemPowerItems(snapshot);
  assert.deepEqual(selected.map(item => item.restoreKind).sort(), ['optimization-tweak', 'power-plan']);
});

test('restored frame repair runs are omitted from the pending list', () => {
  const data = fixture();
  data.repairStatus.runs[0].phase = 'restored';
  data.repairStatus.runs[0].backups.forEach(item => {
    item.restored = true;
  });
  const snapshot = center.aggregateRollback(data);
  assert.equal(snapshot.items.some(item => item.restoreKind === 'frame-repair'), false);
});

test('active game-session holds are aggregated as directly recoverable items with shared wording', () => {
  const data = fixture();
  data.gameSessionStatus = {
    activeSince: 700,
    held: [
      { type: 'powerPlan', at: 710, label: '高性能电源' },
      { type: 'backgroundThrottle', at: 711, label: '后台资源让位' },
      { type: 'preventSleep', at: 712, label: '防息屏' },
      { type: 'nvidiaVibrance', at: 713, label: '画面色彩增强' }
    ]
  };
  const snapshot = center.aggregateRollback(data);
  const gameItems = snapshot.items.filter(item => item.category === '游戏护航');
  assert.equal(gameItems.length, 4);
  assert.equal(gameItems.every(item => item.canRestoreDirectly), true);
  assert.equal(gameItems.every(item => item.restoreKind === 'game-session-item'), true);
  assert.match(gameItems.find(item => item.restoreRef.type === 'nvidiaVibrance').detail, /原色/);
  assert.equal(snapshot.pendingCount, 10);
});

test('new IPC handlers enforce senderOk and preload exposes only fixed operations', () => {
  const repo = __dirname;
  const main = fs.readFileSync(path.join(repo, 'main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(repo, 'preload.js'), 'utf8');
  for (const name of [
    'qingchang:pc-checkup-run',
    'qingchang:pc-checkup-open-display',
    'qingchang:rollback-center-status',
    'qingchang:game-session-status',
    'qingchang:game-session-configure',
    'qingchang:game-session-stop',
    'qingchang:game-session-restore-item',
    'qingchang:nvidia-vibrance-status',
    'qingchang:nvidia-vibrance-preview',
    'qingchang:nvidia-vibrance-restore'
  ]) {
    assert.match(
      main,
      new RegExp(`ipcMain\\.handle\\('${name}',\\s*async\\s*\\(?event(?:,\\s*[^)]*)?\\)?\\s*=>\\s*\\{\\s*if\\s*\\(!senderOk\\(event\\)\\)`),
      `${name} must validate the sender before doing work`
    );
  }
  assert.match(preload, /pcCheckup:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('qingchang:pc-checkup-run'\)/);
  assert.match(preload, /openWindowsDisplaySettings:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('qingchang:pc-checkup-open-display'\)/);
  assert.match(preload, /rollbackCenterStatus:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('qingchang:rollback-center-status'\)/);
  assert.match(preload, /gameSessionStatus:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('qingchang:game-session-status'\)/);
  assert.match(preload, /restoreNvidiaVibrance:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('qingchang:nvidia-vibrance-restore'\)/);
});
