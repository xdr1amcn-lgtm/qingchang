const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadPreference, savePreference, normalizeMode } = require('./close-preference');

test('close preference defaults to asking and persists both modes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-close-pref-'));
  const file = path.join(dir, 'close-preference.json');
  try {
    assert.equal(loadPreference(file), 'ask');
    assert.equal(savePreference(file, 'tray'), 'tray');
    assert.equal(loadPreference(file), 'tray');
    assert.equal(savePreference(file, 'ask'), 'ask');
    assert.equal(loadPreference(file), 'ask');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('close preference rejects unknown values and damaged files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qingchang-close-pref-'));
  const file = path.join(dir, 'close-preference.json');
  try {
    assert.equal(normalizeMode('later'), 'ask');
    fs.writeFileSync(file, '{bad json', 'utf8');
    assert.equal(loadPreference(file), 'ask');
    fs.writeFileSync(file, JSON.stringify({ version: 1, mode: 'later' }), 'utf8');
    assert.equal(loadPreference(file), 'ask');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
