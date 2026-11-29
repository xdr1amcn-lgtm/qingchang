const api = window.qingchangAgreement;
const $ = (selector) => document.querySelector(selector);
const userCheck = $('#agree-user');
const privacyCheck = $('#agree-privacy');
const acceptButton = $('#accept');
const hint = $('#agreement-hint');
const updateBanner = $('#update-banner');
const modeLabel = $('#mode-label');
let info = null;
let currentDoc = 'user';

function renderDocument() {
  if (!info) return;
  const documentInfo = info.documents[currentDoc];
  $('#agreement-text').textContent = documentInfo.text;
  $('#doc-version').textContent = `文本版本：${documentInfo.version} · 生效日期：${documentInfo.effectiveDate}`;
  for (const button of window.document.querySelectorAll('[data-doc]')) {
    const active = button.dataset.doc === currentDoc;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
  }
  $('#agreement-text').scrollTop = 0;
}

function syncAcceptState() {
  const ready = userCheck.checked && privacyCheck.checked;
  for (const label of document.querySelectorAll('.agreement-checks label')) {
    label.classList.toggle('is-selected', !!label.querySelector('input')?.checked);
  }
  acceptButton.disabled = !ready;
  if (ready) {
    hint.textContent = '将记录本次协议版本和确认时间到当前数据目录。';
    hint.classList.remove('error');
  } else if (!hint.classList.contains('error')) {
    hint.textContent = '两个勾选框均不预选；点击协议全文不等于同意。';
  }
}

async function accept() {
  if (!userCheck.checked || !privacyCheck.checked) {
    hint.textContent = '请先分别勾选《用户协议》和《隐私政策》，再开始使用。';
    hint.classList.add('error');
    return;
  }
  acceptButton.disabled = true;
  acceptButton.textContent = '正在进入工作台…';
  try {
    const result = await api.accept({ user: userCheck.checked, privacy: privacyCheck.checked });
    if (result?.ok === false) throw new Error(result.error || '协议确认后启动失败');
  } catch (error) {
    acceptButton.disabled = false;
    acceptButton.textContent = '同意并开始';
    hint.textContent = error.message || '协议确认失败，请重试。';
    hint.classList.add('error');
  }
}

async function boot() {
  info = await api.info();
  if (!info) throw new Error('无法读取协议文本');
  if (info.mode === 'update') {
    document.title = '协议已更新 · 轻场';
    modeLabel.textContent = '协议更新';
    modeLabel.classList.add('update');
    updateBanner.hidden = false;
    updateBanner.textContent = `协议已于 ${info.effectiveDate} 更新。${info.acceptedVersion ? `上次确认版本：${info.acceptedVersion}。` : ''}请重点阅读试用限制、数据备份、第三方联网、敏感信息、责任范围和您的权利等条款，并重新确认后继续。`;
  }
  $('#doc-version').textContent = `文本版本：${info.documents.user.version} · 生效日期：${info.documents.user.effectiveDate}`;
  renderDocument();
  syncAcceptState();
  userCheck.addEventListener('change', syncAcceptState);
  privacyCheck.addEventListener('change', syncAcceptState);
  for (const button of document.querySelectorAll('[data-doc]')) {
    button.addEventListener('click', () => {
      currentDoc = button.dataset.doc === 'privacy' ? 'privacy' : 'user';
      renderDocument();
    });
  }
  $('#reject').addEventListener('click', () => api.reject());
  acceptButton.addEventListener('click', accept);
  setTimeout(() => $('#agreement-text').focus({ preventScroll: true }), 60);
}

boot().catch((error) => {
  hint.textContent = error.message || '协议页面无法加载';
  hint.classList.add('error');
  acceptButton.disabled = true;
});
