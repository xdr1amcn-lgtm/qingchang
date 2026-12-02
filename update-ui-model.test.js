const test = require('node:test');
const assert = require('node:assert/strict');

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const U = require('./update-ui-model');

test('update UI exposes the complete install wait copy', () => {
  assert.match(U.INSTALL_WAIT_HINT, /几秒至十几秒/);
  assert.match(U.INSTALL_WAIT_HINT, /自动重新打开新版/);
  assert.match(U.INSTALL_WAIT_HINT, /不要手动双击桌面图标/);
  assert.match(U.INSTALLING_HINT, /即将关闭/);
  assert.match(U.INSTALLING_HINT, /自动重新打开新版/);
  assert.match(U.INSTALLING_HINT, /几秒至十几秒/);
  assert.match(U.INSTALLING_HINT, /不要手动点击桌面图标/);
});

test('首页更新弹窗等写盘完成才放行，真实编辑与写盘失败仍拦截', async () => {
  const replies = [];
  const context = {
    accountModal: { kind: 'app-update' }, quickCaptureBusy: false, modalSaving: false, orderScreenshotPending: false,
    document: { activeElement: { blur() {} } }, toast() {},
    api: {
      onUpdaterPrepareInstall(callback) { context.prepare = callback; },
      updaterInstallReady(...reply) { replies.push(reply); },
      save() { return new Promise(resolve => { context.finishSave = resolve; }); }
    },
    state: {}
  };
  const script = fs.readFileSync(path.join(__dirname, 'release-ux.js'), 'utf8');
  vm.runInNewContext(script + '\ninitializeUpdaterSaveBarrier();', context);
  const pending = context.prepare({ requestId: 'home' });
  assert.deepEqual(replies, []);
  context.finishSave();
  await pending;
  assert.deepEqual(replies.pop(), ['home', true]);
  context.accountModal = { kind: 'quick-entry' };
  await context.prepare({ requestId: 'draft' });
  assert.deepEqual(replies.pop(), ['draft', false, '当前编辑还没有确认，请先完成或取消后再更新']);
  context.accountModal = { kind: 'app-update' };
  context.api.save = async () => { throw Error('保存失败'); };
  await context.prepare({ requestId: 'disk' });
  assert.deepEqual(replies.pop(), ['disk', false, '保存失败']);
});

test('the ready dialog shows why installer launch failed and keeps the retry action', () => {
  const source = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  const render = source.slice(source.indexOf('function updateModalBody('), source.indexOf('function isUpdateInstalling('));
  const { body, foot } = vm.runInNewContext(render + '\n({body:updateModalBody,foot:updateModalFoot})', {
    updateReleaseMarkup: () => '', updateProgressMarkup: () => '', window: { QingchangUpdateUi: U },
    esc: value => String(value).replaceAll('<', '&lt;')
  });
  const status = { phase: 'ready', message: '安装程序未能启动，轻场会保持打开。请稍后重试。' };
  assert.match(body(status), /安装程序未能启动/);
  assert.match(foot(status), /data-act="update-install"\s*>重启并更新/);
});

test('the update dialog shows retained bytes and a continue action after a download error', () => {
  const source = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  const render = source.slice(source.indexOf('function updateProgressMarkup('), source.indexOf('function isUpdateInstalling('));
  const { body, foot } = vm.runInNewContext(render + '\n({body:updateModalBody,foot:updateModalFoot})', {
    updateReleaseMarkup: () => '', window: { QingchangUpdateUi: U },
    esc: value => String(value).replaceAll('<', '&lt;')
  });
  const failed = { phase: 'error', downloadedBytes: 1024, totalBytes: 2048, percent: 50 };
  assert.match(body(failed), /data-update-modal-percent>50%/);
  assert.match(body(failed), /已保留已下载进度/);
  assert.match(foot(failed), /data-act="update-download">继续下载<\/button>/);
  const empty = { ...failed, downloadedBytes: 0, percent: 0 };
  assert.doesNotMatch(body(empty), /data-update-modal-progress-fill/);
  assert.match(foot(empty), /data-act="update-download">重试下载<\/button>/);
});

test('home pages and automatic update prompts follow the safety gates', () => {
  assert.equal(U.isHomePage('welcome'), true);
  assert.equal(U.isHomePage('streamer-home'), true);
  assert.equal(U.isHomePage('escort-home'), true);
  assert.equal(U.isHomePage('settings'), false);

  const available = {
    phase: 'available',
    availableVersion: '0.17.1',
    mandatory: false
  };
  assert.equal(U.shouldAutoOpenUpdateModal(available, { page: 'welcome' }), true);
  assert.equal(U.shouldAutoOpenUpdateModal(available, { page: 'settings' }), false);
  assert.equal(U.shouldAutoOpenUpdateModal(available, { page: 'welcome', recordingActive: true }), false);
  assert.equal(U.shouldAutoOpenUpdateModal(available, { page: 'streamer-home', liveActive: true }), false);
  assert.equal(U.shouldAutoOpenUpdateModal(available, { page: 'escort-home', highlightBusy: true }), false);
  assert.equal(U.shouldAutoOpenUpdateModal(available, { page: 'welcome', hasOpenModal: true }), false);
  assert.equal(U.shouldAutoOpenUpdateModal(available, {
    page: 'welcome',
    dismissedVersion: '0.17.1'
  }), false);
  assert.equal(U.shouldAutoOpenUpdateModal({ ...available, mandatory: true }, {
    page: 'welcome',
    dismissedVersion: '0.17.1'
  }), true);
  assert.equal(U.shouldAutoOpenUpdateModal({
    phase: 'ready',
    availableVersion: '0.17.1'
  }, { page: 'escort-home' }), true);
  assert.equal(U.shouldAutoOpenUpdateModal({
    phase: 'downloading',
    availableVersion: '0.17.1'
  }, { page: 'welcome' }), false);
});

test('top bar chip copy tracks update phases and rounded progress', () => {
  assert.equal(U.topbarChipLabel({ phase: 'available', availableVersion: '0.17.1' }), '新版本 v0.17.1');
  assert.equal(U.topbarChipLabel({ phase: 'downloading', percent: 41.6 }), '更新下载中 42%');
  assert.equal(U.topbarChipLabel({ phase: 'downloading', percent: 160 }), '更新下载中 100%');
  assert.equal(U.topbarChipLabel({ phase: 'ready', availableVersion: '0.17.1' }), '重启更新 v0.17.1');
  assert.equal(U.topbarChipLabel({ phase: 'installing' }), '正在安装更新…');
  assert.equal(U.topbarChipLabel({ phase: 'idle' }), '');
});
