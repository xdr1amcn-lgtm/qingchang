const fs = require('node:fs');
const shortcutModel = require('./shortcut-model');
const highlightsModel = require('./highlights-model');
const rentalModel = require('./rental-model');
const quickLedger = require('./quick-ledger');
const loadoutsModel = require('./loadouts-model');
const workflowProgress = require('./workflow-progress');

const INCOMPLETE_BACKUP_MESSAGE = '这份备份内容不完整，当前账本已保留';

class BackupRestoreError extends Error {
  constructor() {
    super(INCOMPLETE_BACKUP_MESSAGE);
    this.name = 'BackupRestoreError';
    this.code = 'backup-incomplete';
    this.incomplete = true;
    this.preserved = true;
  }
}

function isIncompleteBackupError(error) {
  return error?.incomplete === true || error?.code === 'backup-incomplete';
}

function plainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function clone(value) {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

function weekKey(date = new Date()) {
  const value = new Date(date);
  value.setHours(0, 0, 0, 0);
  value.setDate(value.getDate() - ((value.getDay() + 6) % 7));
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
}

function defaultSettings() {
  const bindings = shortcutModel.defaultBindings();
  return {
    goal: 1000,
    quick: {
      defaultCoinPerYuan: 0,
      defaultBillingMode: 'none',
      shortcutSound: true,
      defaultSuitPrice: null,
      defaultSuitPriceUnit: '',
      defaultAmmoPrice: null,
      defaultAmmoPriceUnit: ''
    },
    shortcuts: bindings.shortcuts,
    shortcutScopes: bindings.scopes,
    recording: {
      quality: '1080p30',
      folder: '',
      gameSound: true,
      microphone: false,
      micDeviceId: '',
      audioAcknowledged: false,
      autoWithStream: false
    },
    title: {
      text: '绝秘航天最锋利的剑',
      font: 0,
      size: 88,
      spacing: 10,
      outline: 0,
      colors: ['#f5e900', '#f5e900', '#f5e900', '#f5e900', '#ff4a24', '#ff4a24', '#ff4a24', '#16d7ed', '#16d7ed']
    },
    setup: {
      mode: 'douyin',
      filter: 'natural',
      profile: 'balanced',
      obsUrl: 'ws://127.0.0.1:4455',
      obsPassword: ''
    },
    storage: {
      root: '',
      previousRoots: [],
      autoCleanup: false,
      configuredAt: '',
      lastAutoCleanupAt: '',
      lastAutoCleanup: null
    }
  };
}

function mergeDefaults(target, defaults) {
  const result = plainObject(target) ? clone(target) : {};
  for (const [key, fallback] of Object.entries(defaults)) {
    if (!Object.hasOwn(result, key) || result[key] == null) {
      result[key] = clone(fallback);
    } else if (plainObject(fallback) && plainObject(result[key])) {
      result[key] = mergeDefaults(result[key], fallback);
    } else if (Array.isArray(fallback) && Array.isArray(result[key])) {
      result[key] = clone(result[key]);
    }
  }
  return result;
}

function requireSettings(value) {
  if (!plainObject(value)) throw new BackupRestoreError();
  return value;
}

function optionalObject(settings, key) {
  if (settings[key] == null) return;
  if (!plainObject(settings[key])) throw new BackupRestoreError();
}

function childRecords(owner, key) {
  if (owner[key] == null) {
    owner[key] = [];
    return owner[key];
  }
  if (!Array.isArray(owner[key]) || owner[key].some(item => !plainObject(item))) {
    throw new BackupRestoreError();
  }
  return owner[key];
}

function validateLedgerRecords(data) {
  for (const account of data.accounts) {
    if (!plainObject(account)) throw new BackupRestoreError();
    childRecords(account, 'loginEvents');
    childRecords(account, 'playEvents');
  }
  for (const order of data.orders) {
    if (!plainObject(order)) throw new BackupRestoreError();
    const segments = childRecords(order, 'segments');
    childRecords(order, 'events');
    for (const segment of segments) {
      childRecords(segment, 'checkpoints');
    }
  }
}

function prepareRestoredData(value, { now = new Date() } = {}) {
  if (!plainObject(value) || value.version !== 1
    || !Array.isArray(value.accounts) || !Array.isArray(value.orders)) {
    throw new BackupRestoreError();
  }
  const data = clone(value);
  data.settings = requireSettings(data.settings);
  for (const key of ['quick', 'shortcuts', 'shortcutScopes', 'recording', 'title', 'setup', 'storage']) {
    optionalObject(data.settings, key);
  }
  data.settings = mergeDefaults(data.settings, defaultSettings());

  const arrays = ['rentalLeases', 'quickEntries', 'clips', 'recordings', 'streamSessions', 'performanceReports', 'soundTests'];
  for (const key of arrays) {
    if (data[key] == null) data[key] = [];
    else if (!Array.isArray(data[key])) throw new BackupRestoreError();
  }
  const objects = {
    stream: { active: false, startedAt: null, endedAt: null }
  };
  for (const [key, fallback] of Object.entries(objects)) {
    if (data[key] == null) data[key] = clone(fallback);
    else if (!plainObject(data[key])) throw new BackupRestoreError();
  }
  const strings = {
    role: '',
    page: '',
    workspaceWeek: weekKey(now),
    selectedOrderId: '',
    highlightSelectedSessionId: ''
  };
  for (const [key, fallback] of Object.entries(strings)) {
    if (data[key] == null) data[key] = fallback;
    else if (typeof data[key] !== 'string') throw new BackupRestoreError();
  }
  if (data.workspaceAccountIds == null) data.workspaceAccountIds = [];
  else if (!Array.isArray(data.workspaceAccountIds)) throw new BackupRestoreError();
  if (data.demo == null) data.demo = false;
  else if (typeof data.demo !== 'boolean') throw new BackupRestoreError();

  validateLedgerRecords(data);
  try {
    highlightsModel.migrate(data);
    rentalModel.migrate(data);
    quickLedger.migrate(data);
    loadoutsModel.migrate(data);
    workflowProgress.migrate(data);
    data.settings = shortcutModel.migrateLegacySettings(data.settings).settings;
  } catch (error) {
    if (isIncompleteBackupError(error)) throw error;
    throw new BackupRestoreError();
  }
  return data;
}

function cleanupRestoreArtifacts({ writers = [], files = [] } = {}) {
  const result = { aborted: 0, removed: 0, errors: [] };
  for (const writer of writers) {
    try {
      writer?.abort?.();
      result.aborted += 1;
    } catch (error) {
      result.errors.push(`中止附件写入：${error.message || error}`);
    }
  }
  for (const value of [...new Set(files.filter(item => typeof item === 'string' && item))]) {
    try {
      if (fs.existsSync(value)) {
        fs.rmSync(value, { force: true });
        result.removed += 1;
      }
    } catch (error) {
      result.errors.push(`删除附件：${error.message || error}`);
    }
  }
  return result;
}

module.exports = {
  INCOMPLETE_BACKUP_MESSAGE,
  BackupRestoreError,
  isIncompleteBackupError,
  defaultSettings,
  prepareRestoredData,
  cleanupRestoreArtifacts
};
