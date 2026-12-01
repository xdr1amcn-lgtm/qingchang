const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vibrance = require('./nvidia-vibrance');

function display(level = 0) {
  return {
    key: 'output:1',
    index: 0,
    outputId: 1,
    name: 'NVIDIA 主显示输出',
    currentLevel: level,
    defaultLevel: 0,
    minLevel: 0,
    maxLevel: 100
  };
}

function createHarness(options = {}) {
  let state = options.ledger ? JSON.parse(JSON.stringify(options.ledger)) : null;
  const levels = [Number(options.initialLevel) || 0];
  const calls = [];
  const writes = [];
  const adapter = {
    async inspect() {
      return { supported: true, displays: [display(levels.at(-1))] };
    },
    async setLevels(records) {
      calls.push(records.map(record => ({ ...record })));
      if (options.setFailure && calls.length <= options.setFailure) throw new Error('驱动写入失败');
      levels.push(Number(records[0]?.targetLevel) || 0);
      return { supported: true, displays: [display(levels.at(-1))] };
    }
  };
  const controller = vibrance.createNvidiaVibranceController({
    adapter,
    read: () => state,
    write: value => {
      state = JSON.parse(JSON.stringify(value));
      writes.push(state);
    },
    now: () => 1000,
    setTimer: (callback, delay) => ({ callback, delay, unref() {} }),
    clearTimer: () => {},
    onChange: () => {}
  });
  return {
    controller,
    adapter,
    calls,
    writes,
    levels,
    state: () => state
  };
}

test('50–100 percent values convert to native levels and back without drift', () => {
  assert.equal(vibrance.percentToLevel(50, 0, 100), 0);
  assert.equal(vibrance.percentToLevel(65, 0, 100), 30);
  assert.equal(vibrance.percentToLevel(75, 0, 100), 50);
  assert.equal(vibrance.percentToLevel(100, 0, 100), 100);
  assert.equal(vibrance.levelToPercent(0, 0, 100), 50);
  assert.equal(vibrance.levelToPercent(30, 0, 100), 65);
  assert.equal(vibrance.levelToPercent(50, 0, 100), 75);
  assert.equal(vibrance.levelToPercent(100, 0, 100), 100);
  assert.equal(vibrance.percentToLevel(75, 10, 30), 20);
});

test('modern NVIDIA drivers with defaultLevel=50 anchor 50% at neutral instead of grayscale 0', () => {
  assert.equal(vibrance.percentToLevel(50, 0, 100, 50), 50);
  assert.equal(vibrance.percentToLevel(65, 0, 100, 50), 65);
  assert.equal(vibrance.percentToLevel(75, 0, 100, 50), 75);
  assert.equal(vibrance.percentToLevel(100, 0, 100, 50), 100);
  assert.equal(vibrance.levelToPercent(50, 0, 100, 50), 50);
  assert.equal(vibrance.levelToPercent(55, 0, 100, 50), 55);
  assert.equal(vibrance.levelToPercent(75, 0, 100, 50), 75);
  assert.equal(vibrance.levelToPercent(100, 0, 100, 50), 100);
  // Legacy 0..63 drivers with defaultLevel=0 still map 50..100 across 0..63
  assert.equal(vibrance.percentToLevel(50, 0, 63, 0), 0);
  assert.equal(vibrance.percentToLevel(75, 0, 63, 0), 32);
  assert.equal(vibrance.percentToLevel(100, 0, 63, 0), 63);
});

test('unsupported or non-NVIDIA machines return the friendly no-output result', async () => {
  const controller = vibrance.createNvidiaVibranceController({
    adapter: {
      async inspect() {
        return { supported: false, reason: vibrance.UNSUPPORTED_REASON, displays: [] };
      },
      async setLevels() {
        throw new Error('should not run');
      }
    },
    read: () => null,
    write: () => {}
  });
  const result = await controller.inspect();
  assert.equal(result.supported, false);
  assert.equal(result.reason, vibrance.UNSUPPORTED_REASON);
  assert.equal(result.displayCount, 0);
});

test('the first original level is persisted before mutation and repeated apply keeps that baseline', async () => {
  const harness = createHarness({ initialLevel: 8 });
  await harness.controller.apply(75, { reason: 'manual' });
  assert.equal(harness.calls[0][0].targetLevel, 50);
  assert.equal(harness.state().active.records[0].originalLevel, 8);
  await harness.controller.apply(90, { reason: 'manual' });
  assert.equal(harness.calls[1][0].targetLevel, 80);
  assert.equal(harness.state().active.records[0].originalLevel, 8);
  assert.ok(harness.writes.some(write => write.active?.records?.[0]?.originalLevel === 8));
});

test('five-second preview automatically restores the exact original level', async () => {
  let timer = null;
  const harness = createHarness({ initialLevel: 12 });
  const controller = vibrance.createNvidiaVibranceController({
    adapter: harness.adapter,
    read: () => null,
    write: () => {},
    now: () => 1000,
    setTimer: (callback, delay) => {
      timer = { callback, delay, unref() {} };
      return timer;
    },
    clearTimer: () => {}
  });
  await controller.preview(75);
  assert.equal(timer.delay, 5000);
  assert.equal(controller.status().activeReason, 'preview');
  timer.callback();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(controller.status().active, false);
  assert.equal(harness.calls.at(-1)[0].targetLevel, 12);
});

test('a new preview interrupts the old countdown and cancellation also restores color', async () => {
  const timers = [];
  const cleared = [];
  const harness = createHarness({ initialLevel: 4 });
  const controller = vibrance.createNvidiaVibranceController({
    adapter: harness.adapter,
    read: () => null,
    write: () => {},
    now: () => 1000,
    setTimer: (callback, delay) => {
      const value = { id: timers.length + 1, callback, delay, unref() {} };
      timers.push(value);
      return value;
    },
    clearTimer: timer => cleared.push(timer.id)
  });
  await controller.preview(65);
  await controller.preview(75);
  assert.deepEqual(cleared, [1]);
  assert.equal(timers.length, 2);
  await controller.cancelPreview();
  assert.equal(controller.status().active, false);
  assert.equal(harness.levels.at(-1), 4);
});

test('a failed restore keeps the crash-recovery ledger so the next attempt can retry', async () => {
  const ledger = {
    version: 1,
    active: {
      reason: 'manual',
      percent: 75,
      createdAt: 10,
      records: [{
        key: 'output:1',
        index: 0,
        outputId: 1,
        name: 'NVIDIA 主显示输出',
        minLevel: 0,
        maxLevel: 100,
        defaultLevel: 0,
        originalLevel: 20
      }]
    }
  };
  let saved = ledger;
  const controller = vibrance.createNvidiaVibranceController({
    adapter: {
      async inspect() {
        return { supported: true, displays: [display(50)] };
      },
      async setLevels() {
        throw new Error('驱动暂时不可用');
      }
    },
    read: () => ledger,
    write: value => { saved = value; }
  });
  const result = await controller.recover();
  assert.equal(result.active, true);
  assert.equal(saved.active.records[0].originalLevel, 20);
  assert.match(result.lastError, /驱动暂时不可用/);
});

test('startup crash recovery silently restores the saved original baseline', async () => {
  const ledger = {
    version: 1,
    active: {
      reason: 'game',
      percent: 80,
      createdAt: 10,
      records: [{
        key: 'output:1',
        index: 0,
        outputId: 1,
        name: 'NVIDIA 主显示输出',
        minLevel: 0,
        maxLevel: 100,
        defaultLevel: 0,
        originalLevel: 16
      }]
    }
  };
  const calls = [];
  let saved = ledger;
  const controller = vibrance.createNvidiaVibranceController({
    adapter: {
      async inspect() {
        return { supported: true, displays: [display(60)] };
      },
      async setLevels(records) {
        calls.push(records);
        return { supported: true, displays: [display(records[0].targetLevel)] };
      }
    },
    read: () => ledger,
    write: value => { saved = value; }
  });
  const result = await controller.recover();
  assert.equal(result.active, false);
  assert.equal(calls[0][0].targetLevel, 16);
  assert.equal(saved.active, null);
});

test('the native adapter verifies each requested display level after writing', async () => {
  const calls = [];
  const adapter = vibrance.createNvidiaVibranceNativeAdapter({
    hasLibrary: () => true,
    execute: async (action, payload) => {
      calls.push({ action, payload });
      return {
        ok: true,
        supported: true,
        displays: [display(payload.displays[0].level)]
      };
    }
  });
  const result = await adapter.setLevels([{ ...display(8), targetLevel: 50 }]);
  assert.equal(calls[0].action, 'set');
  assert.equal(calls[0].payload.displays[0].level, 50);
  assert.equal(result.displays[0].currentLevel, 50);
});

test('failed decryption keeps the vibrance journal untouched until the original color can be read again', async () => {
  const harness = createHarness({ initialLevel: 13 });
  await harness.controller.apply(75);
  const original = harness.state();
  let saved = original;
  let readable = false;
  const controller = vibrance.createNvidiaVibranceController({
    read() {
      if (!readable) throw new Error('cannot decrypt');
      return saved;
    },
    write(value) { saved = value; },
    adapter: harness.adapter
  });
  assert.equal((await controller.recover()).recoveryReadFailed, true);
  assert.match(controller.status().lastError, /保留原文件/);
  await assert.rejects(controller.preview(80), /暂时读不到/);
  await assert.rejects(controller.restore(), /暂时读不到/);
  assert.equal(saved, original);
  assert.equal(harness.calls.length, 1);
  readable = true;
  const restored = await controller.restore();
  assert.equal(restored.recoveryReadFailed, false);
  assert.equal(saved.active, null);
  assert.equal(harness.calls.at(-1)[0].targetLevel, 13);
});

test('missing vibrance journal can be created while malformed active records cannot be overwritten', async () => {
  const harness = createHarness();
  let writes = 0;
  const missing = vibrance.createNvidiaVibranceController({
    read() { throw Object.assign(new Error('missing'), { code: 'ENOENT' }); },
    write() { writes++; }, adapter: harness.adapter
  });
  await missing.apply(70);
  assert.equal(writes, 1);
  const invalid = vibrance.createNvidiaVibranceController({
    read: () => ({ version: 1, active: { records: [] } }),
    write() { writes++; }, adapter: harness.adapter
  });
  assert.equal((await invalid.recover()).recoveryReadFailed, true);
  await assert.rejects(invalid.apply(80), /暂时读不到/);
  assert.equal(writes, 1);
});

test('the native adapter rejects a silent no-op when readback does not match', async () => {
  const adapter = vibrance.createNvidiaVibranceNativeAdapter({
    hasLibrary: () => true,
    execute: async () => ({
      ok: true,
      supported: true,
      displays: [display(8)]
    })
  });
  await assert.rejects(
    () => adapter.setLevels([{ ...display(8), targetLevel: 50 }]),
    /回读结果与设定不一致/
  );
});

test('native bridge uses the official display-level calls and never trusts an empty write result', () => {
  const scriptPath = path.join(__dirname, 'nvidia-vibrance-native.ps1');
  const bytes = fs.readFileSync(scriptPath);
  const script = bytes.toString('utf8');
  assert.deepEqual([...bytes.subarray(0, 3)], [0xEF, 0xBB, 0xBF]);
  assert.match(script, /NvApiGetDvcInfoExId\s*=\s*0x0E45002D/);
  assert.match(script, /NvApiSetDvcLevelExId\s*=\s*0x4A82C2B1/);
  assert.match(script, /public int CurrentLevel/);
  assert.match(script, /IDictionary/);
  assert.match(script, /NVIDIA 显示输出回读结果与设定不一致/);
  assert.match(script, /if \(requested == null \|\| requested\.Length == 0\)/);
  assert.doesNotMatch(script, /\$item\.[A-Za-z]+\s*\?\?/);
});
