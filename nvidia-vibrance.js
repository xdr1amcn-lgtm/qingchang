'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const LEDGER_VERSION = 1;
const MIN_PERCENT = 50;
const MAX_PERCENT = 100;
const UNSUPPORTED_REASON = '当前电脑未检测到支持色彩增强的 NVIDIA 显示输出';
const READ_ERROR = '上次的原色记录暂时读不到，已保留原文件。请重新读取后再调整色彩。';

function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function clampPercent(value) {
  const number = finiteNumber(value);
  if (number == null) return MIN_PERCENT;
  return Math.max(MIN_PERCENT, Math.min(MAX_PERCENT, Math.round(number)));
}

function neutralAnchor(minLevel, maxLevel, defaultLevel) {
  const min = finiteNumber(minLevel);
  const max = finiteNumber(maxLevel);
  if (min == null || max == null || max <= min) return null;
  const def = finiteNumber(defaultLevel);
  if (def != null && def >= min && def < max) return def;
  return min;
}

function percentToLevel(percent, minLevel = 0, maxLevel = 100, defaultLevel = minLevel) {
  const min = finiteNumber(minLevel);
  const max = finiteNumber(maxLevel);
  const neutral = neutralAnchor(min, max, defaultLevel);
  if (neutral == null) {
    throw new Error('色彩范围无效');
  }
  const ratio = (clampPercent(percent) - MIN_PERCENT) / (MAX_PERCENT - MIN_PERCENT);
  return Math.round(neutral + (max - neutral) * ratio);
}

function levelToPercent(level, minLevel = 0, maxLevel = 100, defaultLevel = minLevel) {
  const value = finiteNumber(level);
  const min = finiteNumber(minLevel);
  const max = finiteNumber(maxLevel);
  const neutral = neutralAnchor(min, max, defaultLevel);
  if (value == null || neutral == null) return MIN_PERCENT;
  if (value <= neutral) return MIN_PERCENT;
  const ratio = Math.max(0, Math.min(1, (value - neutral) / (max - neutral)));
  return Math.round(MIN_PERCENT + (MAX_PERCENT - MIN_PERCENT) * ratio);
}

function displayKey(display, index = 0) {
  if (display?.key) return String(display.key);
  const outputId = finiteNumber(display?.outputId);
  if (outputId != null) return `output:${outputId}`;
  const name = String(display?.name || '').trim();
  if (name) return `name:${name}`;
  return `display:${Number(display?.index ?? index)}`;
}

function normalizeDisplay(display, index = 0) {
  const minLevel = finiteNumber(display?.minLevel);
  const maxLevel = finiteNumber(display?.maxLevel);
  const currentLevel = finiteNumber(display?.currentLevel);
  const defaultLevel = finiteNumber(display?.defaultLevel);
  if (minLevel == null || maxLevel == null || maxLevel <= minLevel || currentLevel == null) {
    return null;
  }
  const resolvedDefault = defaultLevel == null ? minLevel : defaultLevel;
  const currentPercent = levelToPercent(currentLevel, minLevel, maxLevel, resolvedDefault);
  return {
    key: displayKey(display, index),
    index: Math.max(0, Math.round(finiteNumber(display?.index) ?? index)),
    outputId: Math.max(0, Math.round(finiteNumber(display?.outputId) ?? 0)),
    name: String(display?.name || `NVIDIA 显示输出 ${index + 1}`).slice(0, 120),
    minLevel,
    maxLevel,
    defaultLevel: resolvedDefault,
    currentLevel,
    currentPercent,
    defaultPercent: levelToPercent(resolvedDefault, minLevel, maxLevel, resolvedDefault)
  };
}

function normalizeInspection(value) {
  if (!value || value.supported !== true) {
    return {
      supported: false,
      reason: String(value?.reason || UNSUPPORTED_REASON).slice(0, 240),
      displays: []
    };
  }
  const displays = (Array.isArray(value.displays) ? value.displays : [])
    .map(normalizeDisplay)
    .filter(Boolean);
  if (!displays.length) {
    return { supported: false, reason: UNSUPPORTED_REASON, displays: [] };
  }
  const averagePercent = Math.round(
    displays.reduce((sum, display) => sum + display.currentPercent, 0) / displays.length
  );
  return {
    supported: true,
    reason: '',
    displays,
    percent: averagePercent
  };
}

function normalizeRecord(record, index = 0) {
  const minLevel = finiteNumber(record?.minLevel);
  const maxLevel = finiteNumber(record?.maxLevel);
  const originalLevel = finiteNumber(record?.originalLevel);
  if (minLevel == null || maxLevel == null || maxLevel <= minLevel || originalLevel == null) {
    return null;
  }
  const resolvedDefault = finiteNumber(record?.defaultLevel) ?? minLevel;
  return {
    key: displayKey(record, index),
    index: Math.max(0, Math.round(finiteNumber(record?.index) ?? index)),
    outputId: Math.max(0, Math.round(finiteNumber(record?.outputId) ?? 0)),
    name: String(record?.name || `NVIDIA 显示输出 ${index + 1}`).slice(0, 120),
    minLevel,
    maxLevel,
    defaultLevel: resolvedDefault,
    originalLevel,
    originalPercent: levelToPercent(originalLevel, minLevel, maxLevel, resolvedDefault)
  };
}

function normalizeLedger(value) {
  const source = value && typeof value === 'object' ? value : {};
  const activeSource = source.active && typeof source.active === 'object' ? source.active : null;
  const records = activeSource
    ? (Array.isArray(activeSource.records) ? activeSource.records : [])
      .map(normalizeRecord)
      .filter(Boolean)
    : [];
  return {
    version: LEDGER_VERSION,
    active: activeSource && records.length ? {
      reason: ['preview', 'game', 'manual', 'recovery'].includes(activeSource.reason)
        ? activeSource.reason
        : 'manual',
      percent: clampPercent(activeSource.percent),
      createdAt: finiteNumber(activeSource.createdAt) || Date.now(),
      updatedAt: finiteNumber(activeSource.updatedAt) || finiteNumber(activeSource.createdAt) || Date.now(),
      records
    } : null,
    lastRestoredAt: finiteNumber(source.lastRestoredAt) || 0,
    lastError: String(source.lastError || '').slice(0, 500)
  };
}

function runNativeScript(scriptPath, action, payload = {}, options = {}) {
  if (process.platform !== 'win32') {
    return Promise.resolve({ ok: false, supported: false, reason: '色彩增强当前仅支持 Windows' });
  }
  if (!['inspect', 'set'].includes(action)) {
    return Promise.reject(new Error('不支持的色彩操作'));
  }
  const executable = path.join(
    process.env.SystemRoot || 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe'
  );
  const timeoutMs = Math.max(1000, Number(options.timeoutMs) || 12000);
  return new Promise((resolve, reject) => {
    const child = spawn(
      executable,
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-Action', action],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }
    );
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(new Error('读取色彩设置超时，请稍后重试'));
    }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      stdout += chunk;
      if (stdout.length > 256 * 1024) {
        child.kill();
        finish(new Error('色彩设置返回内容超过限制'));
      }
    });
    child.stderr.on('data', chunk => {
      stderr = `${stderr}${chunk}`.slice(-4000);
    });
    child.on('error', error => finish(error));
    child.on('close', code => {
      const text = stdout.replace(/^\uFEFF/, '').trim();
      let parsed = null;
      try {
        const start = text.indexOf('{');
        const end = text.lastIndexOf('}');
        if (start >= 0 && end > start) parsed = JSON.parse(text.slice(start, end + 1));
      } catch {}
      if (code !== 0 && !parsed) {
        finish(new Error(stderr.trim() || '读取色彩设置失败'));
        return;
      }
      if (!parsed || typeof parsed !== 'object') {
        finish(new Error('色彩设置返回数据无法读取'));
        return;
      }
      finish(null, parsed);
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(payload || {}), 'utf8');
  });
}

function createNvidiaVibranceNativeAdapter(options = {}) {
  const scriptPath = options.scriptPath || path.join(__dirname, 'nvidia-vibrance-native.ps1');
  const execute = typeof options.execute === 'function'
    ? options.execute
    : (action, payload) => runNativeScript(scriptPath, action, payload, options);
  const hasLibrary = typeof options.hasLibrary === 'function'
    ? options.hasLibrary
    : () => process.platform === 'win32' &&
      fs.existsSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'nvapi64.dll'));

  async function inspect() {
    try {
      if (!hasLibrary()) return { supported: false, reason: UNSUPPORTED_REASON, displays: [] };
      const result = await execute('inspect', {});
      return normalizeInspection(result);
    } catch (error) {
      return {
        supported: false,
        reason: `${UNSUPPORTED_REASON}（${String(error?.message || 'NVIDIA 驱动接口暂时不可用').slice(0, 100)}）`,
        displays: []
      };
    }
  }

  async function setLevels(records) {
    if (!hasLibrary()) throw new Error(UNSUPPORTED_REASON);
    const requested = (Array.isArray(records) ? records : []).map(record => ({
      key: String(record.key || ''),
      index: Math.max(0, Number(record.index) || 0),
      outputId: Math.max(0, Number(record.outputId) || 0),
      name: String(record.name || '').slice(0, 120),
      level: Math.round(Number(record.targetLevel ?? record.originalLevel))
    }));
    const result = await execute('set', {
      displays: requested
    });
    if (result?.ok !== true) throw new Error(String(result?.reason || 'NVIDIA 未确认色彩修改'));
    const confirmed = normalizeInspection({ supported: true, displays: result.displays || [] });
    for (const expected of requested) {
      const actual = confirmed.displays.find(display =>
        expected.outputId
          ? display.outputId === expected.outputId
          : display.index === expected.index
      );
      if (!actual || actual.currentLevel !== expected.level) {
        throw new Error('NVIDIA 显示输出回读结果与设定不一致');
      }
    }
    return confirmed;
  }

  return { inspect, setLevels };
}

function createNvidiaVibranceController(options = {}) {
  const adapter = options.adapter || createNvidiaVibranceNativeAdapter(options);
  const read = typeof options.read === 'function' ? options.read : () => null;
  const write = typeof options.write === 'function' ? options.write : () => {};
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const setTimer = typeof options.setTimer === 'function' ? options.setTimer : setTimeout;
  const clearTimer = typeof options.clearTimer === 'function' ? options.clearTimer : clearTimeout;
  const onChange = typeof options.onChange === 'function' ? options.onChange : () => {};
  const logger = options.logger && typeof options.logger === 'object' ? options.logger : null;
  let ledger = normalizeLedger(null);
  let recoveryReadFailed = false;
  function readJournal() {
    try {
      const saved = read();
      const next = normalizeLedger(saved);
      if (saved != null && (
        !Object.hasOwn(saved, 'active') || (saved.version != null && saved.version !== LEDGER_VERSION) ||
        (saved.active != null && (!next.active || next.active.records.length !== saved.active.records?.length ||
          saved.active.records.some(record => record.originalLevel == null)))
      )) throw new Error('原色记录不完整');
      ledger = next;
      recoveryReadFailed = false;
    } catch (error) {
      recoveryReadFailed = error.code !== 'ENOENT';
      if (!recoveryReadFailed) ledger = normalizeLedger(null);
      else logger?.warn?.('vibrance', 'ledger-read-failed', { message: String(error?.message || error).slice(0, 500) });
    }
  }
  readJournal();
  let inspection = null;
  let inspectedAt = 0;
  let previewTimer = null;
  let previewEndsAt = 0;
  let busy = false;

  function persist(next) {
    if (recoveryReadFailed) throw new Error(READ_ERROR);
    write(JSON.parse(JSON.stringify(next)));
    ledger = next;
  }

  function clearPreviewTimer() {
    if (previewTimer != null) clearTimer(previewTimer);
    previewTimer = null;
    previewEndsAt = 0;
  }

  function status() {
    const active = ledger.active;
    const remainingMs = previewEndsAt ? Math.max(0, previewEndsAt - now()) : 0;
    return {
      version: LEDGER_VERSION,
      supported: inspection ? inspection.supported : null,
      reason: inspection && inspection.supported === false ? inspection.reason : '',
      displays: inspection?.displays || [],
      displayCount: inspection?.displays?.length || 0,
      currentPercent: active?.percent ?? inspection?.percent ?? MIN_PERCENT,
      targetPercent: active?.percent ?? MIN_PERCENT,
      active: Boolean(active),
      activeReason: active?.reason || '',
      activeSince: active?.createdAt || 0,
      previewEndsAt,
      previewRemainingMs: remainingMs,
      lastRestoredAt: ledger.lastRestoredAt,
      lastError: recoveryReadFailed ? READ_ERROR : ledger.lastError,
      recoveryReadFailed,
      busy
    };
  }

  function emit() {
    try {
      Promise.resolve(onChange(status())).catch(() => {});
    } catch {}
  }

  async function inspect(force = false) {
    if (busy) return status();
    if (!force && inspection && now() - inspectedAt < 5000) return status();
    try {
      inspection = normalizeInspection(await adapter.inspect());
      inspectedAt = now();
    } catch (error) {
      inspection = {
        supported: false,
        reason: `${UNSUPPORTED_REASON}（${String(error?.message || '驱动接口暂时不可用').slice(0, 100)}）`,
        displays: []
      };
      inspectedAt = now();
    }
    emit();
    return status();
  }

  async function restore({ reason = 'user' } = {}) {
    if (busy) throw new Error('正在调整画面色彩，请稍候');
    if (recoveryReadFailed) {
      readJournal();
      if (recoveryReadFailed) throw new Error(READ_ERROR);
    }
    clearPreviewTimer();
    if (!ledger.active) {
      emit();
      return status();
    }
    busy = true;
    const active = ledger.active;
    try {
      await adapter.setLevels(active.records.map(record => ({
        ...record,
        targetLevel: record.originalLevel
      })));
      const next = {
        ...ledger,
        active: null,
        lastRestoredAt: now(),
        lastError: '',
        restoredReason: reason
      };
      persist(next);
      inspection = null;
      inspectedAt = 0;
      logger?.info?.('vibrance', 'restored', { reason, displayCount: active.records.length });
      return status();
    } catch (error) {
      const next = {
        ...ledger,
        lastError: String(error?.message || '恢复原色失败').slice(0, 500)
      };
      try { persist(next); } catch {}
      logger?.error?.('vibrance', 'restore-failed', { reason, message: next.lastError });
      throw error;
    } finally {
      busy = false;
      emit();
    }
  }

  function schedulePreview(durationMs) {
    clearPreviewTimer();
    previewEndsAt = now() + durationMs;
    previewTimer = setTimer(() => {
      previewTimer = null;
      previewEndsAt = 0;
      restore({ reason: 'preview-timeout' }).catch(error => {
        logger?.error?.('vibrance', 'preview-restore-failed', {
          message: String(error?.message || error).slice(0, 500)
        });
      });
    }, durationMs);
    previewTimer?.unref?.();
  }

  async function apply(percent, { reason = 'manual', durationMs = 0 } = {}) {
    if (recoveryReadFailed) throw new Error(READ_ERROR);
    if (busy) throw new Error('正在调整画面色彩，请稍候');
    busy = true;
    clearPreviewTimer();
    try {
      if (!inspection || inspection.supported === false || now() - inspectedAt >= 5000) {
        inspection = normalizeInspection(await adapter.inspect());
        inspectedAt = now();
      }
      if (!inspection.supported) throw new Error(inspection.reason || UNSUPPORTED_REASON);
      const targetPercent = clampPercent(percent);
      const previousRecords = new Map(
        (ledger.active?.records || []).map(record => [record.key, record])
      );
      const records = inspection.displays.map((display, index) => {
        const key = displayKey(display, index);
        return previousRecords.get(key) || {
          key,
          index: display.index,
          outputId: display.outputId,
          name: display.name,
          minLevel: display.minLevel,
          maxLevel: display.maxLevel,
          defaultLevel: display.defaultLevel,
          originalLevel: display.currentLevel,
          originalPercent: display.currentPercent
        };
      });
      if (!records.length) throw new Error(UNSUPPORTED_REASON);
      const pendingActive = {
        reason: ['preview', 'game', 'manual', 'recovery'].includes(reason) ? reason : 'manual',
        percent: targetPercent,
        createdAt: ledger.active?.createdAt || now(),
        updatedAt: now(),
        records
      };
      const pending = { ...ledger, active: pendingActive, lastError: '' };
      // The encrypted recovery journal is committed before any display mutation.
      persist(pending);
      const confirmed = await adapter.setLevels(records.map(record => ({
        ...record,
        targetLevel: percentToLevel(targetPercent, record.minLevel, record.maxLevel, record.defaultLevel)
      })));
      if (confirmed?.supported === false || !confirmed?.displays?.length) {
        throw new Error(confirmed?.reason || 'NVIDIA 未确认色彩修改');
      }
      if (pendingActive.reason === 'preview') {
        schedulePreview(Math.max(1000, Math.min(60000, Number(durationMs) || 5000)));
      }
      logger?.info?.('vibrance', 'applied', {
        reason: pendingActive.reason,
        percent: targetPercent,
        displayCount: records.length
      });
      return status();
    } catch (error) {
      const next = {
        ...ledger,
        lastError: String(error?.message || '调整画面色彩失败').slice(0, 500)
      };
      try { persist(next); } catch {}
      logger?.error?.('vibrance', 'apply-failed', { reason, message: next.lastError });
      throw error;
    } finally {
      busy = false;
      emit();
    }
  }

  async function preview(percent, durationMs = 5000) {
    return apply(percent, { reason: 'preview', durationMs });
  }

  async function cancelPreview() {
    if (ledger.active?.reason !== 'preview') return status();
    return restore({ reason: 'preview-cancelled' });
  }

  async function recover() {
    if (!ledger.active && !recoveryReadFailed) return status();
    try {
      return await restore({ reason: 'crash-recovery' });
    } catch (error) {
      logger?.error?.('vibrance', 'crash-recovery-failed', {
        message: String(error?.message || error).slice(0, 500)
      });
      return status();
    }
  }

  return {
    status,
    inspect,
    apply,
    preview,
    cancelPreview,
    restore,
    recover,
    dispose() {
      clearPreviewTimer();
    }
  };
}

module.exports = {
  LEDGER_VERSION,
  MIN_PERCENT,
  MAX_PERCENT,
  UNSUPPORTED_REASON,
  clampPercent,
  percentToLevel,
  levelToPercent,
  normalizeDisplay,
  normalizeInspection,
  normalizeLedger,
  runNativeScript,
  createNvidiaVibranceNativeAdapter,
  createNvidiaVibranceController
};
