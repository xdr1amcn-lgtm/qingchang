const fs = require('node:fs');
const path = require('node:path');

const MODES = ['ask', 'tray'];

function normalizeMode(mode) {
  return MODES.includes(mode) ? mode : 'ask';
}

function loadPreference(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return normalizeMode(data && data.mode);
  } catch (_) {
    return 'ask';
  }
}

function savePreference(file, mode) {
  const value = normalizeMode(mode);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify({ version: 1, mode: value }), 'utf8');
  fs.renameSync(temporary, file);
  return value;
}

module.exports = { MODES, normalizeMode, loadPreference, savePreference };
