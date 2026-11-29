(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.QingchangUpdateUi = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  const ATTENTION_PHASES = new Set(['available', 'downloading', 'ready', 'installing']);

  function isUpdateAttention(status = {}) {
    return ATTENTION_PHASES.has(String(status?.phase || ''));
  }

  function shouldAnnounceUpdate(status = {}, { recordingActive = false, liveActive = false } = {}) {
    return isUpdateAttention(status) && !recordingActive && !liveActive;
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
    isUpdateAttention,
    shouldAnnounceUpdate,
    formatBytes,
    formatRate,
    formatCheckedAt,
    phaseLabel
  };
});
