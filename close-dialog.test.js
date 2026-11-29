const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = __dirname;
const html = fs.readFileSync(path.join(root, 'close-dialog.html'), 'utf8');
const mainSource = fs.readFileSync(path.join(root, 'main.js'), 'utf8');

function inlineScript() {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length, 'close-dialog.html should contain its interaction script');
  return scripts.at(-1)[1];
}

class FakeClassList {
  constructor(values = []) {
    this.values = new Set(values);
  }
  add(name) {
    this.values.add(name);
  }
  remove(name) {
    this.values.delete(name);
  }
  toggle(name, force) {
    const enabled = force === undefined ? !this.values.has(name) : force === true;
    if (enabled) this.values.add(name);
    else this.values.delete(name);
    return enabled;
  }
  contains(name) {
    return this.values.has(name);
  }
}

class FakeElement {
  constructor(document, { checked = false, disabled = false, hidden = false, textContent = '' } = {}) {
    this.document = document;
    this.checked = checked;
    this.disabled = disabled;
    this.hidden = hidden;
    this.textContent = textContent;
    this.dataset = {};
    this.classList = new FakeClassList();
    this.listeners = new Map();
    this.focusCount = 0;
  }
  addEventListener(type, listener) {
    const list = this.listeners.get(type) || [];
    list.push(listener);
    this.listeners.set(type, list);
  }
  dispatch(type, extra = {}) {
    const event = {
      type,
      target: this,
      currentTarget: this,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
      ...extra
    };
    for (const listener of this.listeners.get(type) || []) listener(event);
    return event;
  }
  click() {
    if (!this.disabled) this.dispatch('click');
  }
  focus() {
    this.focusCount += 1;
    this.document.activeElement = this;
  }
}

function createHarness(search) {
  const choices = [];
  const document = {
    activeElement: null,
    listeners: new Map(),
    addEventListener(type, listener) {
      const list = this.listeners.get(type) || [];
      list.push(listener);
      this.listeners.set(type, list);
    },
    querySelector(selector) {
      return this.elements.get(selector) || null;
    },
    querySelectorAll(selector) {
      return selector === 'input[name="close-choice"]' ? choices : [];
    }
  };
  document.elements = new Map();
  const make = (selector, init) => {
    const element = new FakeElement(document, init);
    document.elements.set(selector, element);
    return element;
  };

  const trayCard = make('#tray-card');
  const quitCard = make('#quit-card');
  const trayChoice = make('input[name="close-choice"][value="tray"]', { checked: true });
  const quitChoice = make('input[name="close-choice"][value="quit"]');
  choices.push(trayChoice, quitChoice);
  const recommend = make('#recommend-pill');
  const trayDescription = make('#tray-description');
  const recordingHint = make('#recording-hint', { hidden: true });
  const rememberRow = make('#remember-row');
  const remember = make('#remember-background');
  const closeButton = make('.close-x');
  const cancelButton = make('#cancel-action');
  const primaryButton = make('#primary-action', { textContent: '后台运行' });
  primaryButton.dataset.action = 'tray';

  const decisions = [];
  let closeCount = 0;
  const window = {
    close() {
      closeCount += 1;
    },
    closeDialog: {
      choose(action, remembered) {
        decisions.push({ action, remembered });
      }
    }
  };
  vm.runInNewContext(inlineScript(), {
    URLSearchParams,
    location: { search },
    document,
    window,
    requestAnimationFrame: callback => {
      callback();
      return 1;
    }
  }, { filename: 'close-dialog.html' });

  return {
    trayCard,
    quitCard,
    trayChoice,
    quitChoice,
    recommend,
    trayDescription,
    recordingHint,
    rememberRow,
    remember,
    closeButton,
    cancelButton,
    primaryButton,
    document,
    decisions,
    closeCount: () => closeCount,
    dispatchKey(key, target = document.activeElement) {
      const event = {
        key,
        target,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        }
      };
      for (const listener of document.listeners.get('keydown') || []) listener(event);
      return event;
    }
  };
}

test('close dialog keeps the single-layer structure, CSP and two-card visual states', () => {
  assert.match(html, /default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'/);
  assert.equal((html.match(/type="radio"/g) || []).length, 2);
  assert.equal((html.match(/<input class="choice-input" type="radio" name="close-choice" value="(?:tray|quit)"/g) || []).length, 2);
  assert.equal((html.match(/class="close-x"/g) || []).length, 1);
  assert.equal((html.match(/id="primary-action"/g) || []).length, 1);
  assert.match(html, /后台运行（最小化到托盘）/);
  assert.match(html, /直接退出轻场/);
  assert.match(html, /以后关闭时直接后台运行/);
  assert.match(html, /当前系统托盘不可用，无法放到后台/);
  assert.match(html, /-webkit-app-region:drag/);
  assert.match(html, /-webkit-app-region:no-drag/);
  assert.match(html, /border:1px solid #d8e2ef/);
  assert.match(html, /background:#f4f7ff/);
  assert.match(html, /border-color:#90b4f8/);
  assert.match(html, /primary\.warning\{[^}]*background:#fff8f7/);
});

test('showCloseDialog uses a frameless 420px modal and passes recording state', () => {
  const start = mainSource.indexOf('function showCloseDialog()');
  const end = mainSource.indexOf('function beginClose(', start);
  const block = mainSource.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(block, /width: 420, height: \d+, useContentSize: true, frame: false/);
  assert.match(block, /resizable: false/);
  assert.match(block, /modal: true/);
  assert.match(block, /backgroundColor: '#ffffff'/);
  assert.match(block, /recordingService\?\.isActive\(\) === true/);
  assert.match(block, /tray: tray \? '1' : '0', recording: recordingActive \? '1' : '0'/);
  assert.match(block, /setContentSize\(420, Math\.max\(300, height\)\)/);
});

test('tray mode is selected by default and records the opt-in checkbox', () => {
  const harness = createHarness('?tray=1&recording=1');
  assert.equal(harness.trayChoice.checked, true);
  assert.equal(harness.quitChoice.checked, false);
  assert.equal(harness.remember.disabled, false);
  assert.equal(harness.rememberRow.hidden, false);
  assert.equal(harness.recordingHint.hidden, false);
  assert.equal(harness.trayCard.classList.contains('is-selected'), true);
  assert.equal(harness.quitCard.classList.contains('is-selected'), false);
  assert.equal(harness.primaryButton.dataset.action, 'tray');
  assert.equal(harness.primaryButton.textContent, '后台运行');
  assert.equal(harness.primaryButton.classList.contains('warning'), false);
  assert.equal(harness.document.activeElement, harness.trayChoice);

  harness.remember.checked = true;
  harness.primaryButton.click();
  assert.deepEqual(harness.decisions, [{ action: 'tray', remembered: true }]);
  harness.primaryButton.click();
  assert.equal(harness.decisions.length, 1);
});

test('switching to quit weakens and disables remembering and always submits false', () => {
  const harness = createHarness('?tray=1');
  harness.remember.checked = true;
  harness.trayChoice.checked = false;
  harness.quitChoice.checked = true;
  harness.quitChoice.dispatch('change');

  assert.equal(harness.remember.checked, false);
  assert.equal(harness.remember.disabled, true);
  assert.equal(harness.rememberRow.classList.contains('is-disabled'), true);
  assert.equal(harness.trayCard.classList.contains('is-selected'), false);
  assert.equal(harness.quitCard.classList.contains('is-selected'), true);
  assert.equal(harness.primaryButton.dataset.action, 'quit');
  assert.equal(harness.primaryButton.textContent, '确认退出');
  assert.equal(harness.primaryButton.classList.contains('warning'), true);

  harness.trayChoice.checked = true;
  harness.quitChoice.checked = false;
  harness.trayChoice.dispatch('change');
  assert.equal(harness.remember.disabled, false);
  assert.equal(harness.trayCard.classList.contains('is-selected'), true);
  assert.equal(harness.quitCard.classList.contains('is-selected'), false);
  assert.equal(harness.primaryButton.classList.contains('warning'), false);

  harness.trayChoice.checked = false;
  harness.quitChoice.checked = true;
  harness.quitChoice.dispatch('change');
  harness.primaryButton.click();
  assert.deepEqual(harness.decisions, [{ action: 'quit', remembered: false }]);
});

test('missing tray disables background mode and selects quit without a separate warning row', () => {
  const harness = createHarness('?tray=0');
  assert.equal(harness.trayChoice.disabled, true);
  assert.equal(harness.trayCard.classList.contains('is-disabled'), true);
  assert.equal(harness.trayDescription.textContent, '当前系统托盘不可用，无法放到后台');
  assert.equal(harness.recommend.hidden, true);
  assert.equal(harness.rememberRow.hidden, true);
  assert.equal(harness.quitChoice.checked, true);
  assert.equal(harness.trayCard.classList.contains('is-selected'), false);
  assert.equal(harness.quitCard.classList.contains('is-selected'), true);
  assert.equal(harness.primaryButton.dataset.action, 'quit');
  assert.equal(harness.primaryButton.textContent, '确认退出');
  assert.equal(harness.primaryButton.classList.contains('warning'), true);
  assert.equal(harness.recordingHint.hidden, true);
  assert.equal(harness.document.activeElement, harness.quitChoice);

  harness.dispatchKey('Enter', harness.quitChoice);
  assert.deepEqual(harness.decisions, [{ action: 'quit', remembered: false }]);
});

test('Escape returns to Lightfield and Enter respects cancel and close controls', () => {
  const escapeHarness = createHarness('?tray=1');
  escapeHarness.dispatchKey('Escape', escapeHarness.trayChoice);
  assert.equal(escapeHarness.closeCount(), 1);
  assert.equal(escapeHarness.decisions.length, 0);

  for (const target of ['cancelButton', 'closeButton']) {
    const harness = createHarness('?tray=1');
    harness.dispatchKey('Enter', harness[target]);
    assert.equal(harness.decisions.length, 0);
    assert.equal(harness.closeCount(), 0);
  }

  const enterHarness = createHarness('?tray=1');
  enterHarness.dispatchKey('Enter', enterHarness.trayChoice);
  assert.deepEqual(enterHarness.decisions, [{ action: 'tray', remembered: false }]);
});
