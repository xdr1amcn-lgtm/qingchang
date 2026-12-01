const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const sessionModel = require('./game-session-service');

function delay() {
  return new Promise(resolve => setImmediate(resolve));
}

function fixture(initial = {}) {
  let saved = initial.ledger ? JSON.parse(JSON.stringify(initial.ledger)) : null;
  let running = initial.running !== false;
  const calls = {
    powerApply: [],
    powerRestore: [],
    backgroundStart: [],
    backgroundRestore: [],
    sleepStart: [],
    sleepStop: [],
    vibranceApply: [],
    vibranceRestore: []
  };
  const state = {
    guid: initial.highPerformance ? '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c' : 'balanced',
    backgroundCount: Number(initial.backgroundCount) || 0,
    vibranceActive: false,
    blocker: 0
  };
  const service = sessionModel.createGameSessionService({
    read: () => saved,
    write: value => { saved = JSON.parse(JSON.stringify(value)); },
    detectGame: async () => ({ running }),
    now: () => 1000,
    setInterval: () => ({ unref() {} }),
    clearInterval: () => {},
    logger: { info() {}, warn() {}, error() {} },
    power: {
      async supply() {
        return initial.onBattery
          ? { batteryPresent: true, onAc: false }
          : { batteryPresent: false, onAc: true };
      },
      async snapshot() {
        return state.guid;
      },
      async apply() {
        calls.powerApply.push(state.guid);
        if (state.guid === '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c') {
          return { changed: false, previousGuid: state.guid };
        }
        const previousGuid = state.guid;
        state.guid = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c';
        return { changed: true, previousGuid };
      },
      async restore(guid) {
        calls.powerRestore.push(guid);
        if (initial.userChangedPower) throw new Error('当前电源计划已由其他程序更改，未覆盖你的设置');
        state.guid = guid;
      }
    },
    background: {
      status() {
        return {
          config: { names: initial.noBackgroundNames ? [] : ['obs64.exe'] },
          resource: { active: state.backgroundCount > 0, count: state.backgroundCount }
        };
      },
      async start() {
        calls.backgroundStart.push(1000);
        state.backgroundCount = 2;
        return this.status();
      },
      async restore() {
        calls.backgroundRestore.push(1000);
        state.backgroundCount = 0;
        return this.status();
      }
    },
    preventSleep: {
      async start() {
        calls.sleepStart.push(1000);
        state.blocker = 17;
        return 17;
      },
      async stop(id) {
        calls.sleepStop.push(id);
        state.blocker = 0;
      }
    },
    vibrance: {
      status() {
        return initial.noVibrance
          ? { supported: false, active: false }
          : {
              supported: true,
              active: initial.previewVibrance === true || state.vibranceActive,
              activeReason: state.vibranceActive
                ? 'game'
                : initial.previewVibrance === true
                  ? 'preview'
                  : ''
            };
      },
      async inspect() {
        return this.status();
      },
      async apply(percent, options) {
        calls.vibranceApply.push({ percent, options });
        state.vibranceActive = true;
      },
      async restore() {
        calls.vibranceRestore.push(1000);
        state.vibranceActive = false;
      }
    }
  });
  return {
    service,
    calls,
    state,
    setRunning(value) { running = value; },
    saved: () => saved
  };
}

test('config defaults are safe and clamp the future game vibrance value', () => {
  const config = sessionModel.normalizeConfig({});
  assert.equal(config.enabled, false);
  assert.equal(config.powerPlan, true);
  assert.equal(config.backgroundThrottle, true);
  assert.equal(config.preventSleep, true);
  assert.equal(config.nvidiaVibrance, true);
  assert.equal(config.vibrancePercent, 75);
  assert.equal(sessionModel.normalizeConfig({ vibrancePercent: 120 }).vibrancePercent, 100);
  assert.equal(sessionModel.normalizeConfig({ vibrancePercent: 1 }).vibrancePercent, 50);
});

test('starting Delta Force automatically and independently takes all four reversible items', async () => {
  const harness = fixture({
    ledger: { version: 1, config: { enabled: true, vibrancePercent: 75 } }
  });
  const result = await harness.service.poll();
  assert.equal(result.state, 'active');
  assert.deepEqual(result.heldTypes.sort(), [
    'backgroundThrottle',
    'nvidiaVibrance',
    'powerPlan',
    'preventSleep'
  ]);
  assert.deepEqual(harness.calls.powerApply, ['balanced']);
  assert.equal(harness.calls.backgroundStart.length, 1);
  assert.equal(harness.calls.sleepStart.length, 1);
  assert.deepEqual(harness.calls.vibranceApply, [{
    percent: 75,
    options: { reason: 'game' }
  }]);
});

test('leaving requires two consecutive missing polls before any item is restored', async () => {
  const harness = fixture({
    ledger: { version: 1, config: { enabled: true } }
  });
  await harness.service.poll();
  harness.setRunning(false);
  const first = await harness.service.poll();
  assert.equal(first.state, 'active');
  assert.equal(first.missingPolls, 1);
  assert.equal(harness.calls.powerRestore.length, 0);
  const second = await harness.service.poll();
  assert.equal(second.state, 'waiting');
  assert.equal(second.held.length, 0);
  assert.equal(harness.calls.powerRestore.length, 1);
  assert.equal(harness.calls.backgroundRestore.length, 1);
  assert.equal(harness.calls.sleepStop.length, 1);
  assert.equal(harness.calls.vibranceRestore.length, 1);
});

test('a laptop on battery skips the power-plan change while other items still work', async () => {
  const harness = fixture({
    onBattery: true,
    ledger: { version: 1, config: { enabled: true } }
  });
  const result = await harness.service.poll();
  assert.equal(result.heldTypes.includes('powerPlan'), false);
  assert.equal(result.heldTypes.includes('backgroundThrottle'), true);
  assert.match(result.notices.join(' '), /电池/);
});

test('background throttling already started by the user is not claimed or stopped later', async () => {
  const harness = fixture({
    backgroundCount: 1,
    ledger: { version: 1, config: { enabled: true } }
  });
  const active = await harness.service.poll();
  assert.equal(active.heldTypes.includes('backgroundThrottle'), false);
  assert.equal(harness.calls.backgroundStart.length, 0);
  harness.setRunning(false);
  await harness.service.poll();
  await harness.service.poll();
  assert.equal(harness.calls.backgroundRestore.length, 0);
  assert.equal(harness.state.backgroundCount, 1);
});

test('turning off the master switch restores every held item', async () => {
  const harness = fixture({
    ledger: { version: 1, config: { enabled: true } }
  });
  await harness.service.poll();
  const result = await harness.service.configure({ enabled: false });
  assert.equal(result.state, 'disabled');
  assert.equal(result.held.length, 0);
  assert.equal(harness.calls.powerRestore.length, 1);
  assert.equal(harness.calls.vibranceRestore.length, 1);
});

for (const action of ['disable', 'shutdown', 'stop']) {
  test(`an in-flight power change is rolled back before ${action} completes`, async () => {
    const started = Promise.withResolvers();
    const finish = Promise.withResolvers();
    const calls = [];
    let current = 'balanced';
    let journal = { version: 1, config: { enabled: true } };
    const service = sessionModel.createGameSessionService({
      read: () => journal,
      write: next => { journal = next; },
      detectGame: async () => true,
      power: {
        snapshot: () => current,
        async apply() {
          calls.push('apply');
          started.resolve();
          await finish.promise;
          current = 'high';
        },
        async restore(guid) {
          calls.push('restore');
          current = guid;
        }
      },
      preventSleep: { start() { calls.push('unexpected takeover'); } }
    });
    const entering = service.poll();
    await started.promise;
    let stopped = false;
    const stopping = (action === 'disable' ? service.configure({ enabled: false }) : service[action]())
      .then(() => { stopped = true; });
    await delay();
    assert.equal(stopped, false);
    finish.resolve();
    await Promise.all([entering, stopping]);
    assert.deepEqual(calls, ['apply', 'restore']);
    assert.equal(current, 'balanced');
    assert.equal(journal.active, null);
    if (action === 'disable') assert.equal(journal.config.enabled, false);
    service.dispose();
  });
}

test('unreadable game journal blocks configuration and takeover until its original value can be restored', async () => {
  const original = { version: 1, config: { enabled: true }, active: {
    held: [{ type: 'powerPlan', original: { guid: 'original' } }]
  } };
  let permitted = false;
  let saved = original;
  const actions = [];
  const service = sessionModel.createGameSessionService({
    read() {
      if (!permitted) throw Object.assign(new Error('denied'), { code: 'EACCES' });
      return saved;
    },
    write(next) { saved = next; actions.push('write'); },
    detectGame: async () => { actions.push('detect'); return true; },
    power: { restore(guid) { actions.push(guid); } }
  });
  assert.equal((await service.recover()).recoveryReadFailed, true);
  await service.start();
  assert.match(service.status().errors.join(' '), /保留原文件/);
  await assert.rejects(service.configure({ enabled: true }), /暂时读不到/);
  await assert.rejects(service.stop(), /暂时读不到/);
  assert.deepEqual(actions, []);
  assert.equal(saved, original);
  permitted = true;
  assert.equal((await service.stop()).recoveryReadFailed, false);
  assert.deepEqual(actions, ['original', 'write']);
  assert.equal(saved.active, null);
  service.dispose();
});

test('only a missing game journal allows initialization; malformed active records remain protected', async () => {
  let writes = 0;
  const missing = sessionModel.createGameSessionService({
    read() { throw Object.assign(new Error('missing'), { code: 'ENOENT' }); },
    write() { writes++; }
  });
  await missing.configure({ enabled: false });
  assert.equal(writes, 1);
  const invalid = sessionModel.createGameSessionService({
    read: () => ({ version: 1, config: { enabled: true }, active: { held: 'invalid' } }),
    write() { writes++; }
  });
  assert.equal((await invalid.recover()).recoveryReadFailed, true);
  await assert.rejects(invalid.configure({ enabled: true }), /暂时读不到/);
  assert.equal(writes, 1);
});

test('failed compensation keeps the original plan for retry and does not report a completed shutdown or disable', async () => {
  let canRestore = false;
  let saved = { version: 1, config: { enabled: true }, active: {
    held: [{ type: 'powerPlan', original: { guid: 'balanced' } }]
  } };
  const service = sessionModel.createGameSessionService({
    read: () => saved,
    write: next => { saved = next; },
    power: { async restore() { if (!canRestore) throw new Error('电源暂不可用'); } }
  });
  await assert.rejects(service.configure({ enabled: false }), /没能还原/);
  assert.equal(saved.config.enabled, true);
  await assert.rejects(service.shutdown(), /没能还原/);
  assert.equal(saved.active.held[0].original.guid, 'balanced');
  canRestore = true;
  assert.deepEqual((await service.shutdown()).held, []);
});

test('normal app shutdown restores the active session before exiting', async () => {
  const harness = fixture({
    ledger: { version: 1, config: { enabled: true } }
  });
  await harness.service.poll();
  await harness.service.shutdown();
  assert.equal(harness.calls.backgroundRestore.length, 1);
  assert.equal(harness.calls.sleepStop[0], 17);
  assert.equal(harness.calls.vibranceRestore.length, 1);
});

test('crash-recovery ledger restores held items before polling can start again', async () => {
  const held = [
    { type: 'powerPlan', at: 1, original: { guid: 'balanced' } },
    { type: 'backgroundThrottle', at: 1, original: {} },
    { type: 'preventSleep', at: 1, blockerId: 7 },
    { type: 'nvidiaVibrance', at: 1, original: { percent: 75 } }
  ];
  const harness = fixture({
    ledger: {
      version: 1,
      config: { enabled: true },
      active: { startedAt: 1, held, missingPolls: 0, notices: [], errors: [] }
    }
  });
  const result = await harness.service.recover();
  assert.equal(result.activeSince, 0);
  assert.equal(result.held.length, 0);
  assert.equal(harness.calls.powerRestore[0], 'balanced');
  assert.equal(harness.calls.backgroundRestore.length, 1);
  assert.deepEqual(harness.calls.sleepStop, [7]);
  assert.equal(harness.calls.vibranceRestore.length, 1);
});

test('manual early stop suppresses takeover until the game actually exits', async () => {
  const harness = fixture({
    ledger: { version: 1, config: { enabled: true } }
  });
  await harness.service.poll();
  const stopped = await harness.service.stop();
  assert.equal(stopped.suppressed, true);
  const whileStillRunning = await harness.service.poll();
  assert.equal(whileStillRunning.state, 'waiting');
  harness.setRunning(false);
  const afterExit = await harness.service.poll();
  assert.equal(afterExit.suppressed, false);
});

test('a user power-plan override is preserved instead of overwritten during restore', async () => {
  const harness = fixture({
    userChangedPower: true,
    ledger: { version: 1, config: { enabled: true } }
  });
  const active = await harness.service.poll();
  assert.equal(active.heldTypes.includes('powerPlan'), true);
  const result = await harness.service.configure({ enabled: false });
  assert.equal(result.heldTypes.includes('powerPlan'), false);
  assert.match(result.notices.join(' '), /保留了当前选择/);
});

test('unsupported NVIDIA output avoids an invalid vibrance takeover', async () => {
  const harness = fixture({
    noVibrance: true,
    ledger: { version: 1, config: { enabled: true } }
  });
  const result = await harness.service.poll();
  assert.equal(result.heldTypes.includes('nvidiaVibrance'), false);
  assert.equal(harness.calls.vibranceApply.length, 0);
});

test('an active five-second preview hands control to the game session', async () => {
  const harness = fixture({
    previewVibrance: true,
    ledger: { version: 1, config: { enabled: true, vibrancePercent: 80 } }
  });
  const result = await harness.service.poll();
  assert.equal(result.heldTypes.includes('nvidiaVibrance'), true);
  assert.deepEqual(harness.calls.vibranceApply, [{
    percent: 80,
    options: { reason: 'game' }
  }]);
});

test('new game-session IPC handlers enforce senderOk and preload stays on a fixed allowlist', () => {
  const repo = __dirname;
  const main = fs.readFileSync(path.join(repo, 'main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(repo, 'preload.js'), 'utf8');
  for (const name of [
    'qingchang:game-session-status',
    'qingchang:game-session-configure',
    'qingchang:game-session-stop',
    'qingchang:game-session-restore-item',
    'qingchang:nvidia-vibrance-status',
    'qingchang:nvidia-vibrance-preview',
    'qingchang:nvidia-vibrance-restore'
  ]) {
    assert.match(
      main,
      new RegExp(`ipcMain\\.handle\\('${name}',\\s*async\\s*\\(?event(?:,\\s*[^)]*)?\\)?\\s*=>\\s*\\{\\s*if\\s*\\(!senderOk\\(event\\)\\)`),
      `${name} must validate the sender first`
    );
  }
  assert.match(preload, /gameSessionStatus:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('qingchang:game-session-status'\)/);
  assert.match(preload, /configureGameSession:\s*change\s*=>\s*ipcRenderer\.invoke\('qingchang:game-session-configure',\s*change\)/);
  assert.match(preload, /previewNvidiaVibrance:\s*\(percent,\s*durationMs\)\s*=>\s*ipcRenderer\.invoke\('qingchang:nvidia-vibrance-preview',\s*percent,\s*durationMs\)/);
  const native = fs.readFileSync(path.join(repo, 'optimization-native.ps1'), 'utf8');
  assert.match(native, /Get-Process -Name 'DeltaForceClient-Win64-Shipping'/);
  assert.doesNotMatch(native, /Get-Process -ErrorAction SilentlyContinue \| Where-Object \{\$_\.ProcessName -like 'DeltaForce\*'\}/);
});
