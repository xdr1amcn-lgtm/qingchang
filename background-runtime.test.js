const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const runtime = require('./background-runtime');

test('托盘后台不可见时跳过全部高频 UI 轮询', () => {
  assert.equal(runtime.shouldRunUiPolling({ backgroundMode: false, visibilityState: 'visible' }), true);
  assert.equal(runtime.shouldRunUiPolling({ backgroundMode: true, visibilityState: 'visible' }), false);
  assert.equal(runtime.shouldRunUiPolling({ backgroundMode: false, visibilityState: 'hidden' }), false);
});

test('后台静默只在没有音频、浮窗、采帧或修复任务时暂停资源', () => {
  assert.equal(runtime.shouldSuspendIdle({ hidden: true }), true);
  for (const active of [
    { hidden: false },
    { hidden: true, foregroundAudio: true },
    { hidden: true, monitorVisible: true },
    { hidden: true, captureRunning: true },
    { hidden: true, repairBusy: true }
  ]) assert.equal(runtime.shouldSuspendIdle(active), false);
});

test('主进程与渲染进程都已接入后台节流和 UI 门禁', () => {
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  assert.match(main, /setBackgroundThrottling\(mainWindowBackground\)/);
  assert.match(main, /mainWindowBackground\?'background':'foreground'/);
  assert.match(main, /screenMonitor\?\.suspendIdleResources/);
  assert.match(app, /onVisibilityMode\?\.\(applyAppVisibilityMode\)/);
  assert.match(app, /shouldRunUiPolling\(\{backgroundMode:appBackgroundMode,visibilityState:document\.visibilityState\}\)/);
  assert.match(app, /if\(appBackgroundMode\|\|document\.visibilityState!=='visible'\)return;/);
});
