const { nativeResource } = require('./test-support/native-resources');
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const R=require('./recording-service');

const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8');

test('shortcut input only clears the game warning after fresh real input and never auto-rehooks in the background',()=>{
  const source=read('shortcut-native.ps1');
  assert.doesNotMatch(source,/hookInstalledTicks/);
  assert.doesNotMatch(source,/Math\.Max\(lastHookInputTicks,hookInstalledTicks\)/);
  assert.doesNotMatch(source,/noInputProbeCount/);
  assert.doesNotMatch(source,/PostThreadMessageW\(hookThreadId,WM_QINGCHANG_REHOOK/);
  assert.match(source,/hookInputIdleMs=TicksToMs\(now-hookInputTicks\)/);
  assert.match(source,/gameNoInputTriggeredTicks=now/);
  assert.match(source,/hookInputTicks>gameNoInputTriggeredTicks&&hookInputIdleMs<3000/);
});

test('game-no-input health feedback is silent and limited to one prompt per renderer session',()=>{
  const source=read('app.js');
  const start=source.indexOf("if(shortcutHealth.state==='game-no-input'");
  const end=source.indexOf("if(['hook-reinstalled'",start);
  assert.ok(start>=0&&end>start);
  const block=source.slice(start,end);
  assert.match(block,/gameShortcutWarningShown/);
  assert.match(block,/beep:false/);
  assert.doesNotMatch(block,/beep:true|shortcutSound!==false/);
  assert.match(source,/let gameShortcutWarningShown=false/);
});

test('production recording helper reads the cursor only for monitor targeting and contains no synthetic mouse input',()=>{
  const source=read('recording-native.ps1');
  assert.doesNotMatch(source,/mouse_event/i);
  assert.doesNotMatch(source,/SetCursorPos/);
  assert.match(source,/GetCursorPos\(out POINT point\)/);
  assert.match(source,/SetForegroundWindow/);
});

test('wcap failures stay on stderr without sounds or modal message boxes',()=>{
  const capture=read('vendor/recording/wcap-src/wcap.c');
  const encoder=read('vendor/recording/wcap-src/wcap_encoder.h');
  assert.doesNotMatch(capture,/MessageBoxW/);
  assert.doesNotMatch(encoder,/MessageBoxW/);
  assert.match(capture,/fwprintf\(stderr/);
  assert.match(capture,/static void ShowNotification[\s\S]*?fwprintf\(stderr/);
  assert.match(encoder,/static void Encoder_LogFailure[\s\S]*?fwprintf\(stderr/);
});

test('the packaged wcap binary matches the service hash and current source build',()=>{
  const binary=fs.readFileSync(nativeResource('recording','wcap-capture.exe'));
  const actual=crypto.createHash('sha256').update(binary).digest('hex').toUpperCase();
  assert.equal(R.WCAP_BINARY_SHA256,actual);
});

test('recording progress patches the mounted page instead of rebuilding the open video viewer',()=>{
  const source=read('app.js');
  const start=source.indexOf('function applyRecordingStatus');
  const end=source.indexOf('function douyinCaptureForSession',start);
  assert.ok(start>=0&&end>start);
  const block=source.slice(start,end);
  assert.match(block,/shouldPatchRecordingStatus\(previousStatus,recordingStatus\)/);
  assert.match(block,/patchActiveRecordingStatus\(recordingStatus\)/);
  assert.match(block,/if\(!patched\)render\(\)/);
  assert.doesNotMatch(block,/if\(page==='recording'&&!appBackgroundMode\)render\(\)/);
});
