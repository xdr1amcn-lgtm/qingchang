const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = __dirname;
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const app = read('app.js');
const motion = read('ui-motion.js');
const motionCss = read('ui-motion.css');
const quickPage = read('quick-page.js');
const quickPageCss = read('quick-page.css');
const accountsPage = read('accounts-page.js');
const rentalPage = read('rental-page.js');
const recordingPage = read('recording-page.js');

function functionBlock(source, start, end) {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first);
  assert.ok(first >= 0 && last > first, `${start} must be followed by ${end}`);
  return source.slice(first, last);
}

function loadMotion({ reduced = false } = {}) {
  const context = {
    window: { matchMedia: () => ({ matches: reduced }) },
    document: { addEventListener() {} },
    requestAnimationFrame: callback => {
      callback();
      return 1;
    },
    setTimeout,
    clearTimeout,
    queueMicrotask,
    console
  };
  context.window.window = context.window;
  vm.runInContext(motion, vm.createContext(context), { filename: 'ui-motion.js' });
  return context.window.QingchangMotion;
}

function fakeNode() {
  const classes = new Set();
  const calls = [];
  return {
    isConnected: true,
    classes,
    calls,
    focused: false,
    scrolled: false,
    classList: {
      add: name => classes.add(name),
      remove: name => classes.delete(name),
      toggle: (name, force) => force ? (classes.add(name), true) : (classes.delete(name), false),
      contains: name => classes.has(name)
    },
    scrollIntoView() {
      this.scrolled = true;
    },
    focus() {
      this.focused = true;
    },
    getAnimations() {
      return [];
    },
    animate(frames, options) {
      calls.push({ frames, options });
      return {
        cancel() {},
        finished: Promise.resolve()
      };
    }
  };
}

test('toast stays centered at the viewport bottom with the specified enter and exit motion', () => {
  assert.match(app, /duration:150,translateY:6/);
  assert.match(app, /duration:200,fromY:10,fromScale:1/);
  assert.match(app, /Math\.max\(5000,duration\)/);
  assert.match(motionCss, /\.toast-region\{right:auto;left:50vw;bottom:24px/);
  const workbench = read('workbench.css');
  assert.match(workbench, /\.toast-region\{top:auto;right:auto;bottom:24px;left:50vw/);
  assert.doesNotMatch(workbench, /\.toast-region\{top:72px/);
});

test('copy feedback resets its timer and restores the original two-state label after 1.2 seconds', () => {
  const copyBlock = functionBlock(app, 'function restoreCopyFeedback(', 'function setAnimatedText(');
  const scheduled = [];
  const cleared = [];
  const button = {
    isConnected: true,
    textContent: '复制',
    dataset: {},
    attributes: {},
    classes: new Set(),
    classList: {
      add(name) { this.owner.classes.add(name); },
      remove(name) { this.owner.classes.delete(name); }
    },
    setAttribute(name, value) { this.attributes[name] = value; },
    removeAttribute(name) { delete this.attributes[name]; }
  };
  button.classList.owner = button;
  let nextTimer = 0;
  const context = {
    copyFeedbackTimers: new WeakMap(),
    QingchangMotion: { copySuccess() {} },
    setTimeout(callback, delay) {
      scheduled.push({ id: ++nextTimer, callback, delay });
      return nextTimer;
    },
    clearTimeout(id) { cleared.push(id); }
  };
  vm.createContext(context);
  vm.runInContext(`${copyBlock}; this.flash=flashCopyFeedback;`, context);
  context.flash(button);
  assert.equal(button.textContent, '✓ 已复制');
  assert.equal(button.classes.has('is-copied'), true);
  assert.equal(scheduled.at(-1).delay, 1200);
  context.flash(button);
  assert.deepEqual(cleared.filter(Boolean), [1]);
  assert.equal(scheduled.at(-1).id, 2);
  assert.equal(button.dataset.copyOriginalLabel, '复制');
  scheduled.at(-1).callback();
  assert.equal(button.textContent, '复制');
  assert.equal(button.classes.has('is-copied'), false);
});

test('collapse carets rotate through CSS and recording controls no longer swap arrow characters', () => {
  assert.match(motionCss, /\.qc-collapse-caret\{[^}]*transform:rotate\(45deg\)/);
  assert.match(motionCss, /\[aria-expanded="true"\][^{]*\.qc-collapse-caret\{transform:rotate\(225deg\)/);
  assert.match(recordingPage, /class="qc-collapse-caret"/);
  assert.doesNotMatch(recordingPage, /[↓↑]/);
  assert.doesNotMatch(motionCss, /transition:[^;]*max-height/);
  assert.doesNotMatch(motionCss, /transition:[^;]*\ball\b/);
});

test('dynamic money uses pulse feedback while live clocks remain transition-free', () => {
  const quickPreview = functionBlock(app, 'function updateQuickPreview()', 'function quickErrorMessage(');
  const settlementPreview = functionBlock(app, 'function updateRentalSettlementPreview(', 'function rentalSettlementForm(');
  assert.match(quickPreview, /setAnimatedText\(netNode,/);
  assert.match(settlementPreview, /setAnimatedText\(resolved,/);
  assert.match(motionCss, /data-recording-clock[^{]*\{transition:none!important\}/);
  assert.match(quickPageCss, /--goal-progress/);
  assert.match(quickPageCss, /transform:scaleX\(var\(--goal-progress/);
});

test('saveModal releases inert before rendering the error and focusing the first invalid control', () => {
  const saveModal = functionBlock(app, 'async function saveModal()', 'function readImage');
  const unlock = saveModal.indexOf('appRoot.inert=false');
  const report = saveModal.indexOf('showModalSaveError(failure)');
  assert.ok(unlock >= 0 && report > unlock);
  assert.match(app, /function showModalSaveError\(error\)/);
  assert.match(app, /QingchangMotion\.shakeError\?\.\(control\)/);
  const errorFunction = functionBlock(app, 'function showModalSaveError(', 'function clearToastTimer(');
  assert.match(errorFunction, /control\.setAttribute\('aria-invalid','true'\)/);
  assert.match(app, /addEventListener\('input',\(event\)=>\{\s*const t=event\.target;\s*clearFormFieldError\(t\)/);
});

test('every required composite marker is covered by interruptible FLIP', () => {
  const selectors = functionBlock(motion, 'const SELECTORS = [', 'const CHOICE_CARDS');
  for (const selector of [
    '.d-sidebar .nav-link.is-active',
    '.role-switch .active',
    '.workflow-phases .active',
    '.settings-tabs .is-active',
    '.account-view-tabs:not(.rental-view-tabs) button.active',
    '.rental-view-tabs button.active',
    '.quick-filter button.is-active'
  ]) assert.ok(selectors.includes(selector), selector);
  assert.match(motion, /const sourceBox = previousMarkerRect\.width\s*\? previousMarkerRect\s*: markerBox\(previous\?\.rect \|\| currentRect, tab\)/);
  assert.match(motion, /const targetBox = markerBox\(currentRect, tab\)/);
  assert.match(motion, /cancelNodeAnimations\(marker\)/);
  assert.match(motion, /markerRuns\.get\(selector\) !== runId/);
});

test('saved and restored records receive confirmation highlights on stable rendered targets', () => {
  assert.match(quickPage, /data-quick-row="\$\{esc\(entry\.id\)\}"/);
  assert.match(accountsPage, /data-account-row="\$\{esc\(a\.id\)\}"/);
  assert.match(rentalPage, /data-rental-row="\$\{esc\(lease\.id\)\}"/);
  assert.match(app, /data-accounting-record="\$\{esc\(record\.kind\)\}:\$\{esc\(record\.refId\)\}"/);
  assert.match(rentalPage, /data-rental-settlement-record=/);
  assert.match(rentalPage, /data-accounting-expense=/);
  assert.match(functionBlock(app, 'async function saveQuickEntryModal()', 'async function quickAction('), /confirmAfterModal/);
  assert.match(functionBlock(app, 'async function accountEvent(', 'let roleEntering='), /confirmAfterModal/);
  assert.match(functionBlock(app, 'function focusLoadoutCode(', 'async function copyLoadoutCode('), /QingchangMotion\.confirm/);
});

test('directional drilling uses horizontal transitions and same-level content stays restrained', () => {
  assert.match(app, /renderWithMotion\('\.order-flow',\{axis:'x',direction:1,distance:10\}\)/);
  assert.match(app, /renderWithMotion\('\.quick-home',\{axis:'x',direction:-1,distance:10\}\)/);
  assert.match(app, /renderWithMotion\('\.rental-workspace',\{axis:'x',direction:1,distance:10\}\)/);
  assert.match(app, /renderWithMotion\('\.tool-workspace',\{axis:'x',direction:1,distance:10\}\)/);
  assert.match(motion, /duration:\s*horizontal\s*\? 190 : DURATION\.content/);
  assert.match(motion, /translateY\(4px\)/);
});

test('reduced motion removes transform animation while keeping focus, expansion and undo state usable', async () => {
  const api = loadMotion({ reduced: true });
  const node = fakeNode();
  api.shakeError(node);
  await Promise.resolve();
  assert.equal(node.focused, true);
  assert.equal(node.scrolled, true);
  assert.equal(node.classes.has('has-error'), true);
  assert.equal(node.calls.length, 0);
  api.copySuccess(node);
  api.valuePulse(node);
  assert.equal(node.calls.length, 0);
  assert.match(motionCss, /@media\(prefers-reduced-motion:reduce\)/);
  assert.match(motionCss, /\.q-motion-marker\{display:none!important\}/);
  assert.match(motionCss, /\.qc-collapse,.quick-image-viewer-image\{transition:none!important\}/);
});

test('Phase 3 keeps the shell, overlay and collapse red lines intact', () => {
  assert.doesNotMatch(app, /appRoot\.innerHTML\s*=/);
  const css = [
    'adminator-v4.css',
    'dialog-manager.css',
    'styles.css',
    'overrides.css',
    'quick-page.css',
    'recording-page.css',
    'privacy-consent.css',
    'workbench.css',
    'ui-motion.css'
  ].map(read).join('\n');
  assert.doesNotMatch(css, /transition[^;\r\n]*max-height/i);
  assert.doesNotMatch(css, /transition[^;\r\n]*\ball\b/i);
  assert.doesNotMatch(css, /:has\([^)]*:checked/i);
  assert.doesNotMatch(
    css,
    /\.(?:qc-dialog-back|modal-back|quick-image-viewer-back|recording-viewer-backdrop|privacy-dialog-back)\s*\{[^}]*backdrop-filter/i
  );
  assert.match(motion, /function animateExit/);
  assert.doesNotMatch(app, /style="zoom:/);
});
