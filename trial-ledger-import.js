'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DATABASE_NAME } = require('./data-dir');

const TRIAL_LEDGER_IMPORT_MARKER = '.trial-ledger-import.json';

function normalizedPath(value) {
  const resolved = path.resolve(String(value || ''));
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function samePath(left, right) {
  return normalizedPath(left) === normalizedPath(right);
}

function timestamp(now) {
  const value = typeof now === 'function' ? now() : now;
  const date = value instanceof Date ? value : new Date(value || Date.now());
  if (Number.isNaN(date.getTime())) throw new Error('导入时间无效');
  return date.toISOString().replace(/[-:.]/g, '');
}

function readImportMarker(markerPath, fsImpl) {
  if (!fsImpl.existsSync(markerPath)) return null;
  try {
    return JSON.parse(fsImpl.readFileSync(markerPath, 'utf8'));
  } catch {
    return null;
  }
}

function trialLedgerImportStatus({
  targetDir,
  trialDir,
  fsImpl = fs
} = {}) {
  if (!targetDir || !trialDir) throw new Error('导入需要同时提供正式数据目录和试用数据目录');
  const target = path.resolve(targetDir);
  const trial = path.resolve(trialDir);
  const targetLedgerPath = path.join(target, DATABASE_NAME);
  const trialLedgerPath = path.join(trial, DATABASE_NAME);
  const markerPath = path.join(target, TRIAL_LEDGER_IMPORT_MARKER);
  const sameDirectory = samePath(target, trial);
  const targetLedgerExists = fsImpl.existsSync(targetLedgerPath);
  const trialLedgerExists = fsImpl.existsSync(trialLedgerPath);
  const lastImport = readImportMarker(markerPath, fsImpl);
  return {
    targetDir: target,
    trialDir: trial,
    targetLedgerPath,
    trialLedgerPath,
    targetLedgerExists,
    trialLedgerExists,
    sameDirectory,
    available: !sameDirectory && trialLedgerExists,
    alreadyImported: lastImport?.sourcePreserved === true,
    lastImport,
    markerPath
  };
}

function uniqueBackupPath(file, now, fsImpl) {
  const base = `${file}.bak-${timestamp(now)}`;
  let candidate = base;
  let suffix = 1;
  while (fsImpl.existsSync(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function writeJsonAtomic(file, value, fsImpl) {
  const temporary = `${file}.tmp`;
  fsImpl.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fsImpl.renameSync(temporary, file);
}

async function importTrialLedger({
  targetDir,
  trialDir,
  readSource,
  prepare = value => value,
  writeTarget,
  withTargetLock = (file, operation) => operation(file),
  atomicTargetWrite = false,
  fsImpl = fs,
  now = () => new Date()
} = {}) {
  if (typeof readSource !== 'function' || typeof writeTarget !== 'function') {
    throw new Error('导入服务缺少读取或写入函数');
  }
  const status = trialLedgerImportStatus({ targetDir, trialDir, fsImpl });
  if (status.sameDirectory) {
    return { ok: false, reason: 'same-directory', targetPreserved: true, status };
  }
  if (!status.trialLedgerExists) {
    return { ok: false, reason: 'source-missing', targetPreserved: true, status };
  }

  let source;
  try {
    source = await readSource(status.trialLedgerPath);
  } catch (error) {
    return {
      ok: false,
      reason: 'source-read-failed',
      error: error?.message || '无法读取 0.15 试用版账本',
      targetPreserved: true,
      status
    };
  }

  let prepared;
  try {
    prepared = await prepare(source);
  } catch (error) {
    return {
      ok: false,
      reason: 'source-invalid',
      error: error?.message || '0.15 试用版账本内容不完整',
      targetPreserved: true,
      status
    };
  }

  let backupPath = '';
  let writeStarted = false;
  let rolledBack = false;
  try {
    await withTargetLock(status.targetLedgerPath, async targetFile => {
      if (fsImpl.existsSync(targetFile)) {
        backupPath = uniqueBackupPath(targetFile, now, fsImpl);
        fsImpl.copyFileSync(targetFile, backupPath, fs.constants.COPYFILE_EXCL);
      }
      try {
        writeStarted = true;
        await writeTarget(prepared, targetFile);
      } catch (error) {
        if (!atomicTargetWrite) {
          try {
            if (backupPath) fsImpl.copyFileSync(backupPath, targetFile);
            else fsImpl.rmSync(targetFile, { force: true });
            rolledBack = true;
          } catch {}
        }
        throw error;
      }
    });
  } catch (error) {
    return {
      ok: false,
      reason: 'write-failed',
      error: error?.message || '无法写入正式账本',
      targetPreserved: atomicTargetWrite || !writeStarted || rolledBack,
      rolledBack,
      backupPath,
      status: trialLedgerImportStatus({ targetDir, trialDir, fsImpl })
    };
  }

  const importedAt = now();
  const marker = {
    format: 1,
    importedAt: importedAt instanceof Date ? importedAt.toISOString() : new Date(importedAt).toISOString(),
    source: status.trialLedgerPath,
    target: status.targetLedgerPath,
    backup: backupPath,
    sourcePreserved: true
  };
  let markerError = '';
  try {
    fsImpl.mkdirSync(status.targetDir, { recursive: true });
    writeJsonAtomic(status.markerPath, marker, fsImpl);
  } catch (error) {
    markerError = error?.message || '导入完成，但迁移记录没有写入';
  }

  return {
    ok: true,
    data: prepared,
    backupPath,
    trialLedgerPath: status.trialLedgerPath,
    importedAt: marker.importedAt,
    sourcePreserved: true,
    markerPath: markerError ? '' : status.markerPath,
    markerError,
    status: trialLedgerImportStatus({ targetDir, trialDir, fsImpl })
  };
}

module.exports = {
  TRIAL_LEDGER_IMPORT_MARKER,
  trialLedgerImportStatus,
  importTrialLedger
};
