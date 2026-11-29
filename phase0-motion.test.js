const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = __dirname;
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const index = read('index.html');
const app = read('app.js');
const motion = read('ui-motion.js');
const motionCss = read('ui-motion.css');
const adminator = read('adminator-v4.css');
const dialogs = read('dialog-manager.js');
const viewerCss = read('quick-page.css');
const overlayCss = [
  'adminator-v4.css',
  'dialog-manager.css',
  'styles.css',
  'overrides.css',
  'quick-page.css',
  'recording-page.css',
  'privacy-consent.css',
  'workbench.css'
].map(read).join('\n');

function loadMotion({ reduced = false } = {}) {
  const documentListeners = new Map();
  const context = {
    window: {
      matchMedia: () => ({ matches: reduced })
    },
    document: {
      addEventListener(type, listener) {
        documentListeners.set(type, listener);
      }
    },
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
  return { api: context.window.QingchangMotion, documentListeners };
}

function fakeMotionNode() {
  const classes = new Set();
  return {
    classes,
    isConnected: true,
    style: {},
    classList: {
      add: name => classes.add(name),
      remove: name => classes.delete(name),
      toggle: (name, force) => force ? (classes.add(name), true) : (classes.delete(name), false),
      contains: name => classes.has(name)
    },
    setAttribute() {},
    removeAttribute() {},
    querySelector() { return null; },
    getAnimations() { return []; },
    animate() {
      return {
        cancel() {},
        finished: new Promise(() => {})
      };
    }
  };
}

function markerMotionHarness() {
  const selector = '.d-sidebar .nav-link.is-active';
  const markerAnimations = [];
  let currentRect = { left: 20, top: 20, width: 100, height: 52, bottom: 72 };

  const classList = () => {
    const classes = new Set();
    return {
      add: name => classes.add(name),
      remove: name => classes.delete(name),
      toggle: (name, force) => force ? (classes.add(name), true) : (classes.delete(name), false),
      contains: name => classes.has(name)
    };
  };
  const current = {
    textContent: 'B',
    isConnected: true,
    classList: classList(),
    setAttribute() {},
    removeAttribute() {},
    getAnimations() { return []; },
    getBoundingClientRect() { return currentRect; },
    animate() {
      return { cancel() {}, finished: new Promise(() => {}) };
    }
  };
  const marker = {
    className: '',
    style: {},
    dataset: {},
    isConnected: true,
    classList: classList(),
    setAttribute() {},
    remove() { this.isConnected = false; },
    getAnimations() { return []; },
    getBoundingClientRect() {
      const left = Number.parseFloat(this.style.left) || 0;
      const top = Number.parseFloat(this.style.top) || 0;
      const width = Number.parseFloat(this.style.width) || 0;
      const height = Number.parseFloat(this.style.height) || 0;
      return { left, top, width, height, right: left + width, bottom: top + height };
    },
    animate(frames) {
      const animation = { cancel() {}, finished: new Promise(() => {}) };
      markerAnimations.push({ frames, animation });
      return animation;
    }
  };
  const document = {
    addEventListener() {},
    querySelector(value) { return value === selector ? current : null; },
    createElement() { return marker; },
    body: { append() {} }
  };
  const context = {
    window: { matchMedia: () => ({ matches: false }) },
    document,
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
  return {
    api: context.window.QingchangMotion,
    selector,
    markerAnimations,
    setCurrent(rect, text) {
      currentRect = rect;
      current.textContent = text;
    }
  };
}

test('Phase 0 keeps the three persistent layers as direct children of app', () => {
  const appMarkup = index.match(/<div id="app">([\s\S]*?)<\/div>\s*<div id="toast-region"/)?.[1] || '';
  assert.match(appMarkup, /<div id="shell-layer"><\/div>/);
  assert.match(appMarkup, /<div id="modal-layer"><\/div>/);
  assert.match(appMarkup, /<div id="viewer-layer"><\/div>/);
  assert.ok(appMarkup.indexOf('shell-layer') < appMarkup.indexOf('modal-layer'));
  assert.ok(appMarkup.indexOf('modal-layer') < appMarkup.indexOf('viewer-layer'));
  assert.match(app, /\$\('\.q-content',shellLayer\)/);
});

test('workspace navigation reuses the shell and updates only navigation, crumbs and main content', () => {
  assert.doesNotMatch(app, /appRoot\.innerHTML\s*=/);
  assert.match(app, /function renderShell\(\)/);
  assert.match(app, /main\.innerHTML=renderPage\(\)/);
  assert.match(app, /function updateWorkspaceNavigation\(\)/);
  assert.match(app, /crumbs\.innerHTML=workspaceCrumbsHtml\(\)/);
  assert.match(app, /const reused=shellLayer\.dataset\.shellMode===mode/);
});

test('business modals and screenshot viewer render in their own persistent layers', () => {
  assert.match(app, /function renderModalLayer\(/);
  assert.match(app, /modalLayer\.innerHTML=accountModalHtml\(\)/);
  assert.match(app, /function renderQuickImageViewer\(/);
  assert.match(app, /viewerLayer\.innerHTML=quickImageViewerHtml\(\)/);
  const modalBody = app.slice(app.indexOf('function modal('), app.indexOf('function accountModalHtml'));
  assert.doesNotMatch(modalBody, /\brender\(\)/);
});

test('legacy UI patches are native and the second-pass fidelity script is gone', () => {
  assert.doesNotMatch(index, /ui-fidelity\.js/);
  assert.equal(fs.existsSync(path.join(root, 'ui-fidelity.js')), false);
  assert.match(app, /class="q-safe-preview"/);
  assert.match(app, /class="grid half q-filter-grid"/);
  assert.match(read('title-editor.js'), /<h2>标题预览<\/h2>/);
  assert.match(read('order-page.js'), /data-order-flow/);
});

test('motion tokens and explicit selected/open/leaving states are the single source', () => {
  for (const snippet of [
    '--ease-apple:cubic-bezier(0.22, 1, 0.36, 1)',
    '--ease-exit:cubic-bezier(0.4, 0, 1, 1)',
    '--ease-spring:cubic-bezier(0.34, 1.56, 0.64, 1)',
    '--dur-micro:110ms',
    '--dur-state:200ms',
    '--dur-surface-in:240ms',
    '--dur-surface-out:150ms'
  ]) assert.ok(motionCss.includes(snippet), snippet);
  assert.match(motionCss, /scrollbar-gutter:stable/);
  assert.match(motionCss, /font-variant-numeric:tabular-nums/);
  assert.match(motionCss, /grid-template-rows:0fr/);
  assert.match(motionCss, /\.qc-collapse\.is-open/);
  assert.doesNotMatch(`${motionCss}\n${read('quick-page.css')}\n${read('rental-page.css')}\n${read('agreement.css')}`, /:has\([^)]*:checked/i);
});

test('overlay backdrops stay flat and mouse focus does not draw a frame', () => {
  assert.doesNotMatch(
    overlayCss,
    /\.(?:qc-dialog-back|modal-back|quick-image-viewer-back|recording-viewer-backdrop|privacy-dialog-back|drawer-backdrop|palette-backdrop)\s*\{[^}]*backdrop-filter/i
  );
  assert.match(
    motionCss,
    /:is\(\.quick-image-viewer,\.modal,\.qc-dialog\):focus:not\(:focus-visible\)\{outline:none\}/
  );
  assert.doesNotMatch(dialogs, /\.qc-dialog\{[^}]*outline:none/i);
});

test('old adminator entrance, bar, draw and catch-all transitions are removed', () => {
  assert.doesNotMatch(adminator, /animation:\s*(?:rise-in|bar-in|draw)\b/);
  assert.doesNotMatch(adminator, /transition:\s*all\b/);
  assert.doesNotMatch(adminator, /transition:\s*max-height\b/);
});

test('dialogs are single-shot and use the shared exit animation', () => {
  assert.match(dialogs, /if\(entry\.settled\)return;/);
  assert.match(dialogs, /QingchangMotion\.animateExit\(entry\.back,finish\)/);
  assert.match(dialogs, /QingchangMotion\?\.enterSurface\?\.\(back\)/);
});

test('action toast stays five seconds and pauses while hovered or focused', () => {
  const toastBlock = app.slice(app.indexOf('function clearToastTimer'), app.indexOf('function migrateDemoLabels'));
  assert.match(toastBlock, /Math\.max\(5000,duration\)/);
  assert.match(toastBlock, /pointerenter/);
  assert.match(toastBlock, /pointerleave/);
  assert.match(toastBlock, /animateExit/);
});

test('screenshot viewer uses GPU transforms, pointer-centered wheel zoom and drag', () => {
  const viewerBlock = app.slice(app.indexOf('function quickImageViewerHtml'), app.indexOf('function openAccountModal'));
  assert.doesNotMatch(viewerBlock, /style="zoom:/);
  assert.match(viewerBlock, /--zoom:/);
  assert.match(viewerBlock, /--pan-x:/);
  assert.match(viewerBlock, /paintQuickImageViewer/);
  assert.match(motionCss, /translate3d\(var\(--pan-x,0px\),var\(--pan-y,0px\),0\) scale\(var\(--zoom,1\)\)/);
  assert.match(app, /viewerLayer\.addEventListener\('wheel'/);
  assert.match(app, /stage\.classList\.add\('is-dragging'\)/);
  assert.match(viewerCss, /touch-action:none/);
});

test('reduced motion resolves directly and an interrupted exit still settles once', async () => {
  const reducedMotion = loadMotion({ reduced: true });
  const reducedNode = fakeMotionNode();
  reducedMotion.api.enterSurface(reducedNode, { surface: reducedNode });
  assert.equal(reducedNode.classes.has('is-entered'), true);

  const fullMotion = loadMotion({ reduced: false });
  const node = fakeMotionNode();
  let done = 0;
  const exit = fullMotion.api.animateExit(node, () => { done += 1; });
  assert.equal(fullMotion.api.cancelExit(node), true);
  await exit;
  assert.equal(done, 0);
  assert.equal(node.classes.has('is-leaving'), false);
});

test('interrupted FLIP keeps indicator-box geometry without compression or drift', () => {
  const harness = markerMotionHarness();
  harness.api.enter([{
    selector: harness.selector,
    rect: { left: 200, top: 20, width: 120, height: 52, bottom: 72 },
    text: 'A'
  }], harness.selector);

  harness.setCurrent(
    { left: 140, top: 20, width: 110, height: 48, bottom: 68 },
    'C'
  );
  harness.api.enter([{
    selector: harness.selector,
    rect: { left: 20, top: 20, width: 100, height: 52, bottom: 72 },
    text: 'B'
  }], harness.selector);

  const interruptedFrames = harness.markerAnimations.at(-1).frames;
  assert.equal(interruptedFrames[0].transform, 'translate(-120px,0px) scale(1,1.125)');
});
