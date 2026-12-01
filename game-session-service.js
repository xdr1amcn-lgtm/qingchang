'use strict';

const LEDGER_VERSION = 1;
const DEFAULT_POLL_MS = 3000;
const LEAVE_CONFIRMATIONS = 2;
const READ_ERROR = '上次护航的还原记录暂时读不到，已保留原文件。请重新读取后再调整设置。';
const HELD_TYPES = Object.freeze([
  'powerPlan',
  'backgroundThrottle',
  'preventSleep',
  'nvidiaVibrance'
]);

const ITEM_LABELS = Object.freeze({
  powerPlan: '高性能电源',
  backgroundThrottle: '后台资源让位',
  preventSleep: '防息屏',
  nvidiaVibrance: '画面色彩增强'
});

function clampVibrancePercent(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 75;
  return Math.max(50, Math.min(100, Math.round(number)));
}

function normalizeConfig(value = {}) {
  const source = value && typeof value === 'object' ? value : {};
  return {
    enabled: source.enabled === true,
    powerPlan: source.powerPlan !== false,
    backgroundThrottle: source.backgroundThrottle !== false,
    preventSleep: source.preventSleep !== false,
    nvidiaVibrance: source.nvidiaVibrance !== false,
    vibrancePercent: clampVibrancePercent(source.vibrancePercent)
  };
}

function normalizeHeldItem(value) {
  const source = value && typeof value === 'object' ? value : {};
  if (!HELD_TYPES.includes(source.type)) return null;
  const original = source.original && typeof source.original === 'object' ? source.original : {};
  const item = {
    type: source.type,
    label: ITEM_LABELS[source.type],
    at: Number(source.at) || Date.now(),
    original: JSON.parse(JSON.stringify(original))
  };
  if (source.type === 'powerPlan') {
    item.original.guid = String(original.guid || '');
  }
  if (source.type === 'preventSleep') {
    item.blockerId = Number.isInteger(Number(source.blockerId)) ? Number(source.blockerId) : null;
  }
  if (source.type === 'nvidiaVibrance') {
    item.original.percent = clampVibrancePercent(original.percent);
  }
  return item;
}

function normalizeActive(value) {
  const source = value && typeof value === 'object' ? value : null;
  if (!source) return null;
  return {
    startedAt: Number(source.startedAt) || Date.now(),
    missingPolls: Math.max(0, Number(source.missingPolls) || 0),
    held: (Array.isArray(source.held) ? source.held : []).map(normalizeHeldItem).filter(Boolean),
    notices: (Array.isArray(source.notices) ? source.notices : [])
      .map(item => String(item).slice(0, 240))
      .slice(0, 12),
    errors: (Array.isArray(source.errors) ? source.errors : [])
      .map(item => String(item).slice(0, 240))
      .slice(0, 12)
  };
}

function normalizeLedger(value) {
  const source = value && typeof value === 'object' ? value : {};
  return {
    version: LEDGER_VERSION,
    config: normalizeConfig(source.config),
    active: normalizeActive(source.active),
    suppressed: source.suppressed === true,
    lastNotices: (Array.isArray(source.lastNotices) ? source.lastNotices : [])
      .map(item => String(item).slice(0, 240))
      .slice(-12),
    lastErrors: (Array.isArray(source.lastErrors) ? source.lastErrors : [])
      .map(item => String(item).slice(0, 240))
      .slice(-12),
    updatedAt: Number(source.updatedAt) || Date.now()
  };
}

function detectRunning(value) {
  if (value === true) return true;
  if (value === false || value == null) return false;
  if (Array.isArray(value)) return value.length > 0;
  return value.running === true ||
    value.active === true ||
    Number(value.count) > 0 ||
    Number(value.processId) > 0 ||
    Number(value.pid) > 0;
}

function createGameSessionService(options = {}) {
  const read = typeof options.read === 'function' ? options.read : () => null;
  const write = typeof options.write === 'function' ? options.write : () => {};
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const setIntervalFn = typeof options.setInterval === 'function' ? options.setInterval : setInterval;
  const clearIntervalFn = typeof options.clearInterval === 'function' ? options.clearInterval : clearInterval;
  const detectGame = typeof options.detectGame === 'function'
    ? options.detectGame
    : async () => false;
  const power = options.power && typeof options.power === 'object' ? options.power : {};
  const background = options.background && typeof options.background === 'object' ? options.background : {};
  const preventSleep = options.preventSleep && typeof options.preventSleep === 'object' ? options.preventSleep : {};
  const vibrance = options.vibrance && typeof options.vibrance === 'object' ? options.vibrance : {};
  const logger = options.logger && typeof options.logger === 'object' ? options.logger : null;
  const onChange = typeof options.onChange === 'function' ? options.onChange : () => {};
  const pollIntervalMs = Math.max(1000, Number(options.pollIntervalMs) || DEFAULT_POLL_MS);

  let ledger = normalizeLedger(null);
  let recoveryReadFailed = false;
  function readJournal() {
    try {
      const saved = read();
      const next = normalizeLedger(saved);
      if (saved != null && (
        !saved.config || typeof saved.config !== 'object' || Array.isArray(saved.config) ||
        (saved.version != null && saved.version !== LEDGER_VERSION) ||
        (saved.active != null && (!Array.isArray(saved.active.held) ||
          next.active.held.length !== saved.active.held.length ||
          next.active.held.some(item => item.type === 'powerPlan' && !item.original.guid.trim())))
      )) throw new Error('还原记录不完整');
      ledger = next;
      recoveryReadFailed = false;
    } catch (error) {
      recoveryReadFailed = error.code !== 'ENOENT';
      if (!recoveryReadFailed) ledger = normalizeLedger(null);
      else logger?.warn?.('game-session', 'ledger-read-failed', {
        message: String(error?.message || error).slice(0, 500)
      });
    }
  }
  readJournal();
  let timer = null;
  let busy = false;
  let pendingPoll = null;
  let operations = Promise.resolve();
  let generation = 0;
  let closing = false;
  let lastCheckAt = 0;
  let lastGameRunning = false;
  let lastError = '';

  function persist(next) {
    if (recoveryReadFailed) throw new Error(READ_ERROR);
    const normalized = normalizeLedger({ ...next, updatedAt: now() });
    write(JSON.parse(JSON.stringify(normalized)));
    ledger = normalized;
  }

  function status() {
    const active = ledger.active;
    const held = active?.held || [];
    const currentBackground = (() => {
      try { return background.status?.() || {}; } catch { return {}; }
    })();
    return {
      version: LEDGER_VERSION,
      enabled: ledger.config.enabled,
      state: !ledger.config.enabled
        ? 'disabled'
        : active
          ? 'active'
          : 'waiting',
      config: { ...ledger.config },
      activeSince: active?.startedAt || 0,
      missingPolls: active?.missingPolls || 0,
      held,
      heldTypes: held.map(item => item.type),
      heldLabels: held.map(item => item.label),
      notices: active?.notices || ledger.lastNotices || [],
      errors: recoveryReadFailed ? [READ_ERROR] : active?.errors || ledger.lastErrors || [],
      suppressed: ledger.suppressed,
      lastCheckAt,
      lastGameRunning,
      lastError: recoveryReadFailed ? READ_ERROR : lastError,
      recoveryReadFailed,
      busy,
      backgroundConfigured: Boolean(currentBackground?.config?.names?.length),
      pollIntervalMs
    };
  }

  function emit() {
    try {
      Promise.resolve(onChange(status())).catch(() => {});
    } catch {}
  }

  function addError(active, message) {
    const text = String(message || '这项自动接管没有完成').slice(0, 240);
    if (!active.errors.includes(text)) active.errors.push(text);
    active.errors = active.errors.slice(-12);
  }

  function addNotice(active, message) {
    const text = String(message || '').slice(0, 240);
    if (text && !active.notices.includes(text)) active.notices.push(text);
    active.notices = active.notices.slice(-12);
  }

  function withHeld(active, held) {
    return { ...active, held };
  }

  async function takePower(active) {
    if (!ledger.config.powerPlan || typeof power.apply !== 'function') return;
    try {
      const supply = typeof power.supply === 'function' ? await power.supply() : {};
      if (supply?.batteryPresent === true && supply?.onAc === false) {
        addNotice(active, '笔记本正在使用电池，本次没有切换电源计划。');
        return;
      }
      const previousGuid = typeof power.snapshot === 'function'
        ? String(await power.snapshot() || '').trim()
        : '';
      if (!previousGuid) throw new Error('暂时读不到原电源计划，本次没有切换');
      const planned = normalizeHeldItem({
        type: 'powerPlan',
        at: now(),
        original: { guid: previousGuid }
      });
      if (planned) {
        active.held.push(planned);
        persist({ ...ledger, active });
      }
      const result = await power.apply();
      if (result?.changed === false) {
        active.held = active.held.filter(item => item !== planned);
        persist({ ...ledger, active });
      }
    } catch (error) {
      addError(active, `电源计划：${error.message}`);
    }
  }

  async function takeBackground(active) {
    if (!ledger.config.backgroundThrottle || typeof background.start !== 'function') return;
    try {
      const current = background.status?.() || {};
      if (!current?.config?.names?.length) {
        addNotice(active, '还没有选择后台让位程序，本次跳过后台资源让位。');
        return;
      }
      if (Number(current?.resource?.count) > 0) return;
      const planned = normalizeHeldItem({ type: 'backgroundThrottle', at: now() });
      active.held.push(planned);
      persist({ ...ledger, active });
      await background.start();
    } catch (error) {
      addError(active, `后台资源让位：${error.message}`);
    }
  }

  async function takeSleepBlocker(active) {
    if (!ledger.config.preventSleep || typeof preventSleep.start !== 'function') return;
    try {
      const blockerId = await preventSleep.start();
      if (blockerId == null || blockerId === false) throw new Error('系统没有返回防息屏状态');
      const held = normalizeHeldItem({
        type: 'preventSleep',
        at: now(),
        blockerId: Number(blockerId)
      });
      if (held) active.held.push(held);
      persist({ ...ledger, active });
    } catch (error) {
      addError(active, `防息屏：${error.message}`);
    }
  }

  async function takeVibrance(active) {
    if (!ledger.config.nvidiaVibrance || typeof vibrance.apply !== 'function') return;
    try {
      let current = typeof vibrance.status === 'function' ? vibrance.status() : {};
      if (current?.supported == null && typeof vibrance.inspect === 'function') {
        current = await vibrance.inspect();
      }
      if (current?.supported === false) return;
      if (current?.active === true && current?.activeReason === 'game') return;
      if (ledger.config.vibrancePercent <= 50) return;
      await vibrance.apply(ledger.config.vibrancePercent, { reason: 'game' });
      const held = normalizeHeldItem({
        type: 'nvidiaVibrance',
        at: now(),
        original: { percent: 50 }
      });
      if (held) active.held.push(held);
      persist({ ...ledger, active });
    } catch (error) {
      addError(active, `画面色彩增强：${error.message}`);
    }
  }

  async function enterGame(expectedGeneration) {
    if (!ledger.config.enabled || ledger.active || ledger.suppressed) return status();
    const active = {
      startedAt: now(),
      missingPolls: 0,
      held: [],
      notices: [],
      errors: []
    };
    persist({ ...ledger, active });
    emit();
    for (const take of [takePower, takeBackground, takeSleepBlocker, takeVibrance]) {
      if (generation !== expectedGeneration) break;
      await take(active);
    }
    persist({ ...ledger, active });
    logger?.info?.('game-session', 'game-started', {
      held: active.held.map(item => item.type),
      errors: active.errors,
      notices: active.notices
    });
    emit();
    return status();
  }

  async function restoreHeldItem(item, active) {
    if (!item) throw new Error('护航记录无效');
    try {
      if (item.type === 'powerPlan') {
        if (!item.original.guid) throw new Error('没有记录原电源计划');
        await power.restore(item.original.guid);
      } else if (item.type === 'backgroundThrottle') {
        const result = await background.restore();
        if (Number(result?.resource?.count) > 0) throw new Error('仍有后台程序等待恢复');
      } else if (item.type === 'preventSleep') {
        if (item.blockerId != null) await preventSleep.stop(item.blockerId);
      } else if (item.type === 'nvidiaVibrance') {
        await vibrance.restore();
      } else {
        throw new Error('未知的护航项目');
      }
      return true;
    } catch (error) {
      if (item.type === 'powerPlan' && /其他程序|已由其他|未覆盖/.test(String(error?.message || ''))) {
        addNotice(active, '电源计划已由你或其他程序调整，轻场保留了当前选择。');
        return true;
      }
      addError(active, `${item.label || ITEM_LABELS[item.type]}：${error.message}`);
      return false;
    }
  }

  async function restoreAll({ reason = 'game-exit', suppress = false } = {}) {
    if (!ledger.active) {
      if (suppress && ledger.config.enabled) {
        persist({ ...ledger, suppressed: true });
        emit();
      }
      return status();
    }
    const active = ledger.active;
    const remaining = [];
    for (const item of [...active.held].reverse()) {
      const restored = await restoreHeldItem(item, active);
      if (!restored) remaining.push(item);
    }
    const nextActive = remaining.length ? withHeld(active, remaining) : null;
    persist({
      ...ledger,
      active: nextActive,
      suppressed: suppress && ledger.config.enabled,
      lastNotices: active.notices,
      lastErrors: active.errors,
      updatedAt: now()
    });
    logger?.info?.('game-session', 'restored', {
      reason,
      restoredCount: active.held.length - remaining.length,
      remainingCount: remaining.length
    });
    emit();
    return status();
  }

  async function checkGame(expectedGeneration) {
    if (!ledger.config.enabled || recoveryReadFailed || closing || generation !== expectedGeneration) return status();
    busy = true;
    try {
      let running = false;
      try {
        running = detectRunning(await detectGame());
        lastError = '';
      } catch (error) {
        lastError = String(error?.message || '暂时没能检查游戏进程').slice(0, 240);
        logger?.warn?.('game-session', 'detect-failed', { message: lastError });
        return status();
      }
      lastCheckAt = now();
      lastGameRunning = running;
      if (generation !== expectedGeneration) return status();
      if (running) {
        if (ledger.active) {
          ledger.active.missingPolls = 0;
          persist({ ...ledger, active: ledger.active });
        } else if (!ledger.suppressed) {
          await enterGame(expectedGeneration);
        }
      } else if (ledger.active) {
        ledger.active.missingPolls = Math.max(0, ledger.active.missingPolls) + 1;
        persist({ ...ledger, active: ledger.active });
        if (ledger.active.missingPolls >= LEAVE_CONFIRMATIONS) {
          await restoreAll({ reason: 'game-exit', suppress: false });
        }
      } else {
        if (ledger.suppressed) persist({ ...ledger, suppressed: false });
        ledger.active = null;
      }
    } finally {
      busy = false;
      emit();
    }
    return status();
  }

  function enqueue(operation) {
    const result = operations.then(operation);
    operations = result.catch(() => {});
    return result;
  }

  function poll() {
    if (pendingPoll) return pendingPoll;
    const expectedGeneration = generation;
    pendingPoll = enqueue(() => checkGame(expectedGeneration)).finally(() => { pendingPoll = null; });
    return pendingPoll;
  }

  function enablePolling() {
    if (timer || closing || recoveryReadFailed || !ledger.config.enabled) return;
    timer = setIntervalFn(() => poll().catch(error => {
      lastError = String(error?.message || error).slice(0, 240);
      logger?.warn?.('game-session', 'poll-failed', { message: lastError });
    }), pollIntervalMs);
    timer?.unref?.();
  }

  async function configure(change = {}) {
    if (recoveryReadFailed) throw new Error(READ_ERROR);
    if (closing) throw new Error('轻场正在退出，请稍候');
    const previous = ledger.config;
    const next = normalizeConfig({ ...previous, ...change });
    const disabledHeldTypes = HELD_TYPES.filter(type =>
      previous[type] === true &&
      next[type] === false &&
      ledger.active?.held?.some(item => item.type === type)
    );
    if (previous.enabled && !next.enabled && ledger.active) {
      const result = await restoreAll({ reason: 'disabled', suppress: false });
      if (result.held.length) throw new Error('还有护航设置没能还原，请稍后再试。');
    }
    persist({
      ...ledger,
      config: next,
      suppressed: !previous.enabled && next.enabled ? false : ledger.suppressed,
      updatedAt: now()
    });
    for (const type of disabledHeldTypes) {
      if (ledger.active?.held?.some(item => item.type === type)) await restoreItem(type);
    }
    if (next.enabled) {
      enablePolling();
      Promise.resolve().then(() => poll()).catch(() => {});
    } else if (timer) {
      clearIntervalFn(timer);
      timer = null;
    }
    emit();
    return status();
  }

  async function restoreItem(type) {
    if (!HELD_TYPES.includes(type) || !ledger.active) return status();
    const item = ledger.active.held.find(row => row.type === type);
    if (!item) return status();
    const restored = await restoreHeldItem(item, ledger.active);
    if (!restored) {
      persist({ ...ledger, active: ledger.active });
      emit();
      return status();
    }
    const held = ledger.active.held.filter(row => row.type !== type);
    const active = held.length ? withHeld(ledger.active, held) : null;
    persist({ ...ledger, active });
    emit();
    return status();
  }

  async function recover() {
    if (timer) {
      clearIntervalFn(timer);
      timer = null;
    }
    if (recoveryReadFailed) readJournal();
    if (recoveryReadFailed || !ledger.active) return status();
    logger?.warn?.('game-session', 'recovering-interrupted-session', {
      held: ledger.active.held.map(item => item.type)
    });
    await restoreAll({ reason: 'crash-recovery', suppress: false });
    persist({ ...ledger, suppressed: false });
    emit();
    return status();
  }

  async function start() {
    if (closing || recoveryReadFailed || !ledger.config.enabled) return status();
    enablePolling();
    return checkGame(generation);
  }

  async function stop() {
    if (recoveryReadFailed) {
      readJournal();
      if (recoveryReadFailed) throw new Error(READ_ERROR);
    }
    const result = await restoreAll({ reason: 'manual-stop', suppress: true });
    enablePolling();
    return result;
  }

  async function shutdown() {
    closing = true;
    generation++;
    if (timer) clearIntervalFn(timer);
    timer = null;
    return enqueue(async () => {
      const result = await restoreAll({ reason: 'app-exit', suppress: false });
      if (result.held.length) throw new Error('还有护航设置没能还原，请稍后再试。');
      return result;
    });
  }

  function dispose() {
    if (timer) clearIntervalFn(timer);
    timer = null;
  }

  return {
    status,
    configure(change) {
      if (change?.enabled === false) generation++;
      return enqueue(() => configure(change));
    },
    poll,
    start: () => enqueue(start),
    stop() {
      generation++;
      return enqueue(stop);
    },
    restoreItem: type => enqueue(() => restoreItem(type)),
    recover: () => enqueue(recover),
    shutdown,
    resume() {
      closing = false;
      return enqueue(start);
    },
    dispose
  };
}

module.exports = {
  LEDGER_VERSION,
  DEFAULT_POLL_MS,
  LEAVE_CONFIRMATIONS,
  HELD_TYPES,
  ITEM_LABELS,
  clampVibrancePercent,
  normalizeConfig,
  normalizeLedger,
  detectRunning,
  createGameSessionService
};
