(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.QingchangUpdateUi = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  const ATTENTION_PHASES = new Set(['available', 'downloading', 'ready', 'installing']);
  const HOME_PAGES = new Set(['welcome', 'streamer-home', 'escort-home']);
  const INSTALL_WAIT_HINT = '点击“重启并更新”后，轻场会先关闭并在后台覆盖安装，通常只需几秒至十几秒。安装完成后会自动重新打开新版，期间请稍候片刻，不要手动双击桌面图标，以免打开旧版或打断更新。';
  const INSTALLING_HINT = '正在启动更新安装程序，轻场即将关闭；安装完成后会自动重新打开新版，通常只需几秒至十几秒，这期间请不要手动点击桌面图标。';

  function isUpdateAttention(status = {}) {
    return ATTENTION_PHASES.has(String(status?.phase || ''));
  }

  function shouldAnnounceUpdate(status = {}, { recordingActive = false, liveActive = false } = {}) {
    return isUpdateAttention(status) && !recordingActive && !liveActive;
  }

  function isHomePage(page) {
    return HOME_PAGES.has(String(page || ''));
  }

  function shouldAutoOpenUpdateModal(status = {}, {
    page = '',
    recordingActive = false,
    liveActive = false,
    highlightBusy = false,
    hasOpenModal = false,
    dismissedVersion = ''
  } = {}) {
    const phase = String(status?.phase || '');
    const version = String(status?.availableVersion || '').trim();
    if (!version || !['available', 'ready'].includes(phase)) return false;
    if (!isHomePage(page)) return false;
    if (recordingActive || liveActive || highlightBusy || hasOpenModal) return false;
    if (status?.mandatory !== true && String(dismissedVersion || '') === version) return false;
    return true;
  }

  function topbarChipLabel(status = {}) {
    const phase = String(status?.phase || '');
    const version = String(status?.availableVersion || '').trim();
    const percent = Math.max(0, Math.min(100, Math.round(Number(status?.percent) || 0)));
    if (phase === 'available') return version ? `新版本 v${version}` : '发现新版本';
    if (phase === 'downloading') return `更新下载中 ${percent}%`;
    if (phase === 'ready') return version ? `重启更新 v${version}` : '重启更新';
    if (phase === 'installing') return '正在安装更新…';
    return '';
  }

  function formatBytes(value) {
    const bytes = Math.max(0, Number(value) || 0);
    if (bytes < 1024) return `${Math.round(bytes)} B`;
    if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
    if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(bytes < 10 * 1024 ** 2 ? 1 : 0)} MB`;
    return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  }

  function formatRate(value) {
    const bytes = Math.max(0, Number(value) || 0);
    return bytes ? `${formatBytes(bytes)}/s` : '—';
  }

  function formatCheckedAt(value) {
    if (!value) return '尚未检查';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString('zh-CN', { hour12: false });
  }

  function phaseLabel(status = {}) {
    return ({
      unconfigured: '未接入更新源',
      idle: '等待检查',
      checking: '正在检查',
      'up-to-date': '已是最新',
      available: '发现新版本',
      downloading: '正在下载',
      cancelled: '已取消',
      ready: '等待重启',
      installing: '正在更新',
      error: '本次检查未完成'
    })[status.phase] || '等待检查';
  }

  return {
    INSTALL_WAIT_HINT,
    INSTALLING_HINT,
    isUpdateAttention,
    shouldAnnounceUpdate,
    isHomePage,
    shouldAutoOpenUpdateModal,
    topbarChipLabel,
    formatBytes,
    formatRate,
    formatCheckedAt,
    phaseLabel
  };
});
