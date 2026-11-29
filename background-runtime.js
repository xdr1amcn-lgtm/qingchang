(function attachBackgroundRuntime(root, factory) {
  const runtime = factory();
  if (typeof module === 'object' && module.exports) module.exports = runtime;
  root.QingchangBackgroundRuntime = runtime;
})(typeof globalThis === 'object' ? globalThis : this, function createBackgroundRuntime() {
  function shouldRunUiPolling({ backgroundMode = false, visibilityState = 'visible' } = {}) {
    return backgroundMode !== true && visibilityState === 'visible';
  }

  function shouldSuspendIdle({
    hidden = false,
    foregroundAudio = false,
    monitorVisible = false,
    captureRunning = false,
    repairBusy = false
  } = {}) {
    return hidden === true &&
      foregroundAudio !== true &&
      monitorVisible !== true &&
      captureRunning !== true &&
      repairBusy !== true;
  }

  return Object.freeze({ shouldRunUiPolling, shouldSuspendIdle });
});
