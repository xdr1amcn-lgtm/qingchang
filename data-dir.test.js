const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { resolveDataDir, TRIAL_DIR_NAME } = require('./data-dir');

const appData = 'C:/Users/demo/AppData/Roaming';

test('packaged 0.15 trial uses an isolated data directory', () => {
  assert.equal(resolveDataDir({ isPackaged: true, version: '0.15.0', appData }), path.join(appData, TRIAL_DIR_NAME));
  assert.equal(resolveDataDir({ isPackaged: true, version: '0.15.2', appData }), path.join(appData, TRIAL_DIR_NAME));
  assert.notEqual(resolveDataDir({ isPackaged: true, version: '0.15.2', appData }), path.join(appData, '轻场'));
});

test('0.14 and development keep the legacy directory, env override wins', () => {
  assert.equal(resolveDataDir({ isPackaged: true, version: '0.14.0', appData }), path.join(appData, '轻场'));
  assert.equal(resolveDataDir({ isPackaged: false, version: '0.15.2', appData }), path.join(appData, '轻场'));
  assert.equal(resolveDataDir({ isPackaged: true, version: '0.15.2', appData, envDir: 'D:/isolated' }), path.resolve('D:/isolated'));
});
