const fs = require('node:fs');
const path = require('node:path');

const TRIAL_DIR_NAME = '轻场-快速记账试用';
const LEGACY_DIR_NAME = '轻场';
const DATABASE_NAME = 'qingchang-local.enc';
const LOCAL_STATE_NAME = 'Local State';
const MIGRATION_MARKER = '.migrated-from-trial.json';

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

function samePath(left, right) {
  const normalize = value => {
    const resolved = path.resolve(value);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return normalize(left) === normalize(right);
}

function copyMissingTree(source, target, fsImpl, copied, skipped, exclude = new Set()) {
  fsImpl.mkdirSync(target, { recursive: true });
  for (const entry of fsImpl.readdirSync(source, { withFileTypes: true })) {
    if (entry.name === MIGRATION_MARKER || exclude.has(entry.name)) continue;
    if (entry.name.startsWith(DATABASE_NAME + '.writer-lock') ||
        (entry.name.startsWith(DATABASE_NAME + '.') && entry.name.endsWith('.tmp'))) continue;
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (entry.isSymbolicLink()) {
      skipped.push({ from, reason: 'symbolic-link' });
      continue;
    }
    if (entry.isDirectory()) {
      if (fsImpl.existsSync(to) && !fsImpl.statSync(to).isDirectory()) {
        skipped.push({ from, reason: 'target-type-conflict' });
        continue;
      }
      copyMissingTree(from, to, fsImpl, copied, skipped);
      continue;
    }
    if (!entry.isFile()) {
      skipped.push({ from, reason: 'unsupported-file-type' });
      continue;
    }
    if (fsImpl.existsSync(to)) {
      skipped.push({ from, reason: 'target-exists' });
      continue;
    }
    try {
      fsImpl.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
      copied.push(from);
    } catch (error) {
      if (error?.code === 'EEXIST') skipped.push({ from, reason: 'target-exists' });
      else throw error;
    }
  }
}

function writeJsonAtomic(file, value, fsImpl) {
  const temporary = `${file}.tmp`;
  fsImpl.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fsImpl.renameSync(temporary, file);
}

function availableBackupPath(dir, prefix, suffix, at, fsImpl = fs) {
  const stamp = new Date(at).toISOString().replace(/[:.]/g, '-');
  let sequence = 0;
  let candidate;
  do {
    candidate = path.join(dir, prefix + stamp + (sequence ? '-' + sequence : '') + suffix);
    sequence++;
  } while (fsImpl.lstatSync(candidate, { throwIfNoEntry: false }));
  return candidate;
}

function copyLedgerPair(trial, target, fsImpl, copied, at) {
  const sourceLedger = path.join(trial, DATABASE_NAME);
  const sourceState = path.join(trial, LOCAL_STATE_NAME);
  const targetState = path.join(target, LOCAL_STATE_NAME);
  if (!fsImpl.lstatSync(sourceLedger).isFile()) throw new Error('试用账本不是普通文件');
  const stateInfo = fsImpl.lstatSync(sourceState, { throwIfNoEntry: false });
  if (stateInfo && !stateInfo.isFile()) throw new Error('试用账本的钥匙文件不是普通文件');
  const staging = fsImpl.mkdtempSync(path.join(target, '.trial-pair-'));
  const stagedLedger = path.join(staging, DATABASE_NAME);
  const stagedState = path.join(staging, LOCAL_STATE_NAME);
  let backupPath = '';
  let stateInstalled = false;
  try {
    fsImpl.copyFileSync(sourceLedger, stagedLedger, fs.constants.COPYFILE_EXCL);
    if (stateInfo) {
      fsImpl.copyFileSync(sourceState, stagedState, fs.constants.COPYFILE_EXCL);
      if (fsImpl.lstatSync(targetState, { throwIfNoEntry: false })) {
        const backup = availableBackupPath(target, 'Local State.pre-migration-bak-', '', at, fsImpl);
        fsImpl.renameSync(targetState, backup);
        backupPath = backup;
      }
      fsImpl.renameSync(stagedState, targetState);
      stateInstalled = true;
    }
    // Publish the ledger last. Once it exists, its key file is already in place.
    fsImpl.renameSync(stagedLedger, path.join(target, DATABASE_NAME));
  } catch (error) {
    if (stateInstalled) fsImpl.unlinkSync(targetState);
    if (backupPath) fsImpl.renameSync(backupPath, targetState);
    throw error;
  } finally {
    fsImpl.rmSync(stagedLedger, { force: true });
    fsImpl.rmSync(stagedState, { force: true });
    fsImpl.rmdirSync(staging);
  }
  if (stateInstalled) copied.push(sourceState);
  copied.push(sourceLedger);
  return backupPath ? path.basename(backupPath) : '';
}

function migrateTrialDataIfNeeded({
  targetDir,
  trialDir,
  fsImpl = fs,
  now = () => new Date().toISOString()
} = {}) {
  if (!targetDir || !trialDir) throw new Error('迁移需要同时提供正式数据目录和试用数据目录');
  const target = path.resolve(targetDir);
  const trial = path.resolve(trialDir);
  const markerPath = path.join(target, MIGRATION_MARKER);
  if (samePath(target, trial)) return { migrated: false, reason: 'same-directory', targetDir: target, trialDir: trial };
  if (fsImpl.existsSync(markerPath)) return { migrated: false, reason: 'already-marked', targetDir: target, trialDir: trial, markerPath };
  const targetHasDatabase = fsImpl.existsSync(path.join(target, DATABASE_NAME));
  const trialHasDatabase = fsImpl.existsSync(path.join(trial, DATABASE_NAME));
  if (targetHasDatabase) {
    return {
      migrated: false,
      reason: 'target-has-database',
      targetDir: target,
      trialDir: trial,
      targetHasDatabase,
      trialHasDatabase,
      requiresExplicitImport: trialHasDatabase
    };
  }
  if (!fsImpl.existsSync(trial) || !fsImpl.statSync(trial).isDirectory()) {
    return { migrated: false, reason: 'trial-missing', targetDir: target, trialDir: trial };
  }
  const trialEntries = fsImpl.readdirSync(trial).filter(name => name !== MIGRATION_MARKER);
  if (!trialHasDatabase && !trialEntries.length) {
    return { migrated: false, reason: 'trial-empty', targetDir: target, trialDir: trial };
  }
  fsImpl.mkdirSync(target, { recursive: true });
  const copied = [];
  const skipped = [];
  const migratedAt = now();
  const exclude = trialHasDatabase ? new Set([DATABASE_NAME, LOCAL_STATE_NAME]) : undefined;
  copyMissingTree(trial, target, fsImpl, copied, skipped, exclude);
  const localStateBackup = trialHasDatabase ? copyLedgerPair(trial, target, fsImpl, copied, migratedAt) : '';
  const marker = {
    format: 1,
    migratedAt,
    source: trial,
    target,
    copiedFiles: copied.length,
    skippedFiles: skipped.length,
    sourcePreserved: true,
    ...(localStateBackup ? { localStateReplaced: true, localStateBackup } : {})
  };
  writeJsonAtomic(markerPath, marker, fsImpl);
  return {
    migrated: true,
    reason: 'copied',
    targetDir: target,
    trialDir: trial,
    markerPath,
    copied,
    skipped
  };
}

module.exports = {
  TRIAL_DIR_NAME,
  LEGACY_DIR_NAME,
  DATABASE_NAME,
  MIGRATION_MARKER,
  isQuickTrialVersion,
  resolveDataDir,
  legacyDataDir,
  availableBackupPath,
  migrateTrialDataIfNeeded
};
