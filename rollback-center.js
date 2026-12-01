(function initRollbackCenter(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.QingchangRollbackCenter = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function rollbackCenterFactory() {
  'use strict';

  const TWEAK_TITLES = Object.freeze({
    gameMode: 'Windows 游戏模式',
    backgroundCapture: 'Windows 后台游戏录制',
    appCapture: 'Windows 应用后台捕获',
    mouseSpeed: '鼠标指针精确度',
    mouseThreshold1: '鼠标加速阈值 1',
    mouseThreshold2: '鼠标加速阈值 2',
    keyboardDelay: '键盘重复延迟',
    keyboardSpeed: '键盘重复速度',
    startupDelay: '开机启动延迟',
    windowAnimation: '窗口最小化动画',
    lastAccess: 'NTFS 最后访问更新',
    shortNames: '8.3 短文件名创建',
    nvmeMemory: 'NVMe 连续内存参数',
    nvmeLog: 'NVMe 日志大小',
    nvmeIdle: 'NVMe 空闲电源模式'
  });

  const CATEGORY_ORDER = Object.freeze({
    系统优化: 1,
    电源计划: 2,
    显卡配置: 3,
    显卡名称: 4,
    游戏缓存: 5,
    掉帧修复: 6,
    游戏护航: 7
  });

  function number(value) {
    if (value instanceof Date) return value.getTime();
    const parsed = typeof value === 'number' ? value : Date.parse(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  function validTweakBackup(value) {
    return value && typeof value === 'object' && typeof value.exists === 'boolean';
  }

  function tweakDetail(id, backup) {
    const name = TWEAK_TITLES[id] || id;
    if (!backup.exists) return `删除轻场新增的「${name}」设置，还原为系统默认。`;
    if (id === 'gameMode') {
      return Number(backup.value) === 1
        ? '恢复为轻场修改前的开启状态。'
        : '恢复为轻场修改前的状态（关闭）。';
    }
    if (['backgroundCapture', 'appCapture'].includes(id)) {
      return '恢复为轻场修改前的后台录屏设置。';
    }
    return `恢复「${name}」为轻场修改前的系统原设置。`;
  }

  function makeItem(input) {
    return {
      id: String(input.id),
      category: String(input.category),
      title: String(input.title),
      detail: String(input.detail),
      updatedAt: number(input.updatedAt),
      canRestoreDirectly: input.canRestoreDirectly === true,
      restoreKind: String(input.restoreKind),
      restoreRef: input.restoreRef && typeof input.restoreRef === 'object'
        ? input.restoreRef
        : { value: input.restoreRef }
    };
  }

  function aggregateRollback(input = {}) {
    const state = input.state && typeof input.state === 'object' ? input.state : {};
    const psoStatus = input.psoStatus && typeof input.psoStatus === 'object' ? input.psoStatus : {};
    const repairStatus = input.repairStatus && typeof input.repairStatus === 'object' ? input.repairStatus : {};
    const gameSessionStatus = input.gameSessionStatus && typeof input.gameSessionStatus === 'object'
      ? input.gameSessionStatus
      : {};
    const optimization = state.settings?.optimization && typeof state.settings.optimization === 'object'
      ? state.settings.optimization
      : {};
    const fallbackAt = number(state.savedAt || state.updatedAt);
    const items = [];

    const tweakBackup = optimization.tweakBackup && typeof optimization.tweakBackup === 'object'
      ? optimization.tweakBackup
      : {};
    const tweakBackupAt = optimization.tweakBackupAt && typeof optimization.tweakBackupAt === 'object'
      ? optimization.tweakBackupAt
      : {};
    for (const [id, backup] of Object.entries(tweakBackup)) {
      if (!validTweakBackup(backup)) continue;
      items.push(makeItem({
        id: `tweak:${id}`,
        category: '系统优化',
        title: TWEAK_TITLES[id] || id,
        detail: tweakDetail(id, backup),
        updatedAt: tweakBackupAt[id] || fallbackAt,
        canRestoreDirectly: true,
        restoreKind: 'optimization-tweak',
        restoreRef: { id, before: backup }
      }));
    }

    const previousPowerGuid = String(optimization.previousPowerGuid || '').trim();
    if (/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(previousPowerGuid)) {
      items.push(makeItem({
        id: 'power:previous',
        category: '电源计划',
        title: 'Windows 原电源计划',
        detail: '把当前电源方案恢复为轻场切换前记录的 Windows 电源计划。',
        updatedAt: optimization.previousPowerGuidAt || fallbackAt,
        canRestoreDirectly: true,
        restoreKind: 'power-plan',
        restoreRef: { guid: previousPowerGuid }
      }));
    }

    const nvidiaBackup = optimization.nvidiaBackup;
    const nvidiaFile = typeof nvidiaBackup === 'string'
      ? nvidiaBackup
      : String(nvidiaBackup?.file || nvidiaBackup?.path || '').trim();
    if (nvidiaFile) {
      const savedSummary = String(
        (typeof nvidiaBackup === 'object' && nvidiaBackup?.summary) ||
        optimization.nvidiaBackupSummary ||
        ''
      ).trim();
      items.push(makeItem({
        id: 'nvidia:latest',
        category: '显卡配置',
        title: 'NVIDIA 驱动与 DLSS 设置',
        detail: savedSummary
          ? `把驱动设置恢复为应用「${savedSummary}」前的状态。`
          : '把驱动设置恢复为这次画面方案应用前的状态。',
        updatedAt: nvidiaBackupAt(optimization, nvidiaBackup) || fallbackAt,
        canRestoreDirectly: true,
        restoreKind: 'nvidia-profile',
        restoreRef: { file: nvidiaFile }
      }));
    }

    const gpuBackup = optimization.gpuSpoofBackup;
    if (gpuBackup && typeof gpuBackup === 'object') {
      items.push(makeItem({
        id: 'gpu-spoof:original',
        category: '显卡名称',
        title: '原始显卡名称',
        detail: '把显卡显示名称恢复为电脑原本的名称。',
        updatedAt: optimization.gpuSpoofBackupAt || fallbackAt,
        canRestoreDirectly: true,
        restoreKind: 'gpu-spoof',
        restoreRef: { backup: gpuBackup }
      }));
    }

    const psoBackups = Array.isArray(psoStatus.backups) ? psoStatus.backups : [];
    for (const backup of psoBackups) {
      if (!backup || !backup.id || !backup.backup) continue;
      const size = Number(backup.bytes) > 0
        ? ` · ${(Number(backup.bytes) / 1024 / 1024).toFixed(1)} MB`
        : '';
      items.push(makeItem({
        id: `pso:${backup.id}`,
        category: '游戏缓存',
        title: '三角洲着色器缓存备份',
        detail: `恢复轻场重建前的游戏着色器缓存${size}。需要先完全退出三角洲。`,
        updatedAt: backup.at,
        canRestoreDirectly: true,
        restoreKind: 'pso-cache',
        restoreRef: { id: String(backup.id), executable: String(backup.executable || '') }
      }));
    }

    const runs = Array.isArray(repairStatus.runs) ? repairStatus.runs : [];
    for (const run of runs) {
      if (!run || !run.id || !Array.isArray(run.backups)) continue;
      const pending = run.backups.filter(backup => backup && backup.restored !== true);
      if (!pending.length || run.phase === 'restored') continue;
      items.push(makeItem({
        id: `repair:${run.id}`,
        category: '掉帧修复',
        title: '卡顿与掉帧修复备份',
        detail: `${pending.length} 项缓存、游戏设置或启动参数备份尚未恢复。需要先退出游戏；Steam 启动参数项目还需退出 Steam。`,
        updatedAt: run.at,
        canRestoreDirectly: true,
        restoreKind: 'frame-repair',
        restoreRef: { runId: String(run.id), pendingCount: pending.length }
      }));
    }

    const sessionDetails = {
      powerPlan: ['临时高性能电源', '把游戏护航切换过的 Windows 电源计划恢复为进入游戏前的方案。'],
      backgroundThrottle: ['后台资源让位', '恢复游戏护航期间临时降低优先级的后台程序。'],
      preventSleep: ['对局防息屏', '结束对局期间为轻场开启的屏幕常亮状态。'],
      nvidiaVibrance: ['游戏画面色彩增强', '恢复进入游戏前保存的原色设置。']
    };
    const sessionHeld = Array.isArray(gameSessionStatus.held) ? gameSessionStatus.held : [];
    for (const held of sessionHeld) {
      if (!held || !sessionDetails[held.type]) continue;
      const [title, detail] = sessionDetails[held.type];
      items.push(makeItem({
        id: `game-session:${held.type}`,
        category: '游戏护航',
        title,
        detail,
        updatedAt: held.at || gameSessionStatus.activeSince || fallbackAt,
        canRestoreDirectly: true,
        restoreKind: 'game-session-item',
        restoreRef: { type: held.type }
      }));
    }

    items.sort((left, right) =>
      (right.updatedAt - left.updatedAt) ||
      ((CATEGORY_ORDER[left.category] || 99) - (CATEGORY_ORDER[right.category] || 99)) ||
      left.title.localeCompare(right.title, 'zh-CN')
    );
    return {
      items,
      pendingCount: items.length,
      directCount: items.filter(item => item.canRestoreDirectly).length,
      guidanceCount: items.filter(item => !item.canRestoreDirectly).length,
      empty: items.length === 0,
      emptyTitle: '当前没有待恢复的改动，这台电脑保持原状。'
    };
  }

  function nvidiaBackupAt(optimization, backup) {
    return optimization.nvidiaBackupAt ||
      (typeof backup === 'object' ? backup?.at || backup?.updatedAt || backup?.createdAt : 0);
  }

  function bulkSystemPowerItems(snapshotOrItems) {
    const items = Array.isArray(snapshotOrItems)
      ? snapshotOrItems
      : Array.isArray(snapshotOrItems?.items)
        ? snapshotOrItems.items
        : [];
    return items.filter(item =>
      item?.canRestoreDirectly === true &&
      ['optimization-tweak', 'power-plan'].includes(item.restoreKind)
    );
  }

  function formatUpdatedAt(value, locale = 'zh-CN') {
    const at = number(value);
    if (!at) return '时间未记录';
    return new Intl.DateTimeFormat(locale, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(at));
  }

  return {
    aggregateRollback,
    bulkSystemPowerItems,
    formatUpdatedAt,
    TWEAK_TITLES,
    CATEGORY_ORDER
  };
});
