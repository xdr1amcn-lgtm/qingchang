const path = require('node:path');

const TRIAL_DIR_NAME = '轻场-快速记账试用';
const LEGACY_DIR_NAME = '轻场';

function isQuickTrialVersion(version) {
  return /^0\.15(?:\.|$)/.test(String(version || ''));
}

function resolveDataDir({ isPackaged = false, version = '', envDir = '', appData = '' } = {}) {
  const override = String(envDir || '').trim();
  if (override) return path.resolve(override);
  if (isPackaged && isQuickTrialVersion(version)) return path.join(appData, TRIAL_DIR_NAME);
  return path.join(appData, LEGACY_DIR_NAME);
}

function legacyDataDir(appData) {
  return path.join(appData, LEGACY_DIR_NAME);
}

module.exports = { TRIAL_DIR_NAME, LEGACY_DIR_NAME, isQuickTrialVersion, resolveDataDir, legacyDataDir };
