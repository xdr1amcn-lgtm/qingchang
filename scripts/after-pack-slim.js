'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

const KEEP_LOCALES = new Set(['zh-CN.pak', 'en-US.pak']);

async function slimLocales(appOutDir) {
  const localesDirectory = path.join(appOutDir, 'locales');
  let entries = [];
  try {
    entries = await fs.readdir(localesDirectory, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return { removed: [], kept: [] };
    throw error;
  }
  const removed = [];
  const kept = [];
  for (const entry of entries) {
    if (!entry.isFile() || path.extname(entry.name).toLowerCase() !== '.pak') continue;
    if (KEEP_LOCALES.has(entry.name)) {
      kept.push(entry.name);
      continue;
    }
    await fs.rm(path.join(localesDirectory, entry.name), { force: true });
    removed.push(entry.name);
  }
  return { removed: removed.sort(), kept: kept.sort() };
}

module.exports = async function afterPack(context) {
  if (!context?.appOutDir) throw new Error('afterPack 缺少 appOutDir');
  const result = await slimLocales(context.appOutDir);
  console.log(`语言包裁剪完成：保留 ${result.kept.join(', ') || '无'}，移除 ${result.removed.length} 个`);
  return result;
};

module.exports.KEEP_LOCALES = KEEP_LOCALES;
module.exports.slimLocales = slimLocales;
