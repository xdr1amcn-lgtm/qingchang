const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('order checkpoint screenshots use the in-app viewer instead of a new window', () => {
  const source = fs.readFileSync(path.join(__dirname, 'order-page.js'), 'utf8');
  assert.doesNotMatch(source, /target="_blank"/);
  assert.match(source, /data-act="order-view-shot"/);
  assert.match(source, /data-checkpoint=/);
});
