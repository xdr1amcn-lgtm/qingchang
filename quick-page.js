window.QingchangQuickPage = (() => {
  const L = window.QingchangQuickLedger;
  const D = window.qingchangDomain;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const pad = value => String(value).padStart(2, '0');
  const money = value => {
    const number = Number(value);
    if (!Number.isFinite(number)) return '¥0.00';
    return `${number < 0 ? '-' : ''}¥${Math.abs(number).toFixed(2)}`;
  };
  const time = value => {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return `${date.getMonth() + 1}/${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  };
  const clock = value => {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  };
  const stamp = value => {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  };
  const dateLabel = value => {
    if (!value) return '日期不详';
    const date = new Date(`${value}T00:00:00`);
    if (Number.isNaN(date.getTime())) return value;
    return `${value} · 周${'日一二三四五六'[date.getDay()]}`;
  };
  const shortcutLabel = value => window.QingchangShortcutModel?.formatKey?.(value) || String(value || '未设置').replace(/CommandOrControl/g, 'Ctrl').replace(/Control/g, 'Ctrl');
  const modeLabel = mode => mode === 'none' ? '不计租号费' : mode === 'manual' ? '直接填写' : mode === 'balance-items' ? '截图记账' : mode === 'cash-items' ? '旧版截图核对' : '按总资产截图估算';
  const statusLabel = status => status === 'confirmed' ? '已确认' : status === 'review' ? '还没记完' : '草稿';
  const statusClass = status => status === 'confirmed' ? 'green' : status === 'review' ? 'orange' : '';
  const parseAsset = value => {
    const raw = String(value ?? '').trim().replace(/[,_，\s]/g, '').toUpperCase();
    if (!raw) return null;
    const match = raw.match(/^(-?\d+(?:\.\d+)?)([MK万亿]?)$/);
    if (!match) return null;
    const factor = { M: 1e6, K: 1e3, '万': 1e4, '亿': 1e8 }[match[2]] || 1;
    const number = Number(match[1]) * factor;
    return Number.isFinite(number) && number >= 0 ? number : null;
  };
  const formatAsset = value => {
    if (value == null || value === '') return '';
    const number = Number(value);
    if (!Number.isFinite(number)) return '';
    if (number >= 1e6) return `${Number((number / 1e6).toFixed(2))}M`;
    if (number >= 1e4) return `${Number((number / 1e4).toFixed(2))}万`;
    return String(number);
  };
  const formatCoins = value => {
    if (value == null || value === '') return '';
    const number = Number(value);
    return Number.isFinite(number) ? `${number.toLocaleString('zh-CN')} 币` : '';
  };
  const ratioWan = value => Number(value) > 0 ? D.ratioToWan(value) : '';
  const assetInput = value => value == null || value === '' ? '' : String(value);
  const segmentTitle = (segment, index) => String(segment.accountLabel || '').trim() || `账号 ${index + 1}`;
  const assetOrDash = value => value == null ? '还没填' : formatAsset(value);
  const cashOrDash = value => value == null ? '还没填' : formatCoins(value);
  const cashDeltaLabel = (label, value) => value == null ? `${label}净变化` : value < 0 ? `${label}净增加` : value > 0 ? `${label}净减少` : `${label}无变化`;
  const cashDeltaLabels = breakdown => {
    const total = breakdown?.totalDelta ?? breakdown?.totalCoins;
    const cash = breakdown?.cashDelta ?? breakdown?.cashCoins;
    const item = breakdown?.itemDelta ?? breakdown?.itemCoins;
    return {
      total: cashDeltaLabel('总资产', total),
      cash: cashDeltaLabel('哈夫币', cash),
      item: cashDeltaLabel('物品', item)
    };
  };
  const supportsShots = mode => mode === 'asset' || mode === 'cash-items' || mode === 'balance-items';
  const isCashMode = mode => mode === 'cash-items';
  const isBalanceMode = mode => mode === 'balance-items';
  const estimateModeOf = mode => isBalanceMode(mode) ? 'balance-items' : isCashMode(mode) ? 'cash-items' : 'asset';
  const priceUnitText = unit => unit === 'game' ? '哈夫币' : unit === 'cny' ? '元' : '未选单位';
  const treatmentText = value => value === 'included' ? '已从哈夫币余额扣过，不再另算' : value === 'separate' ? '没扣过，单独加' : value === 'manual' ? '部分包含 / 无法拆分' : '请选择是否已扣过';
  const unitMoney = value => {
    const number = Number(value);
    if (!Number.isFinite(number)) return '';
    return number > 0 && number < 1 ? `¥${Number(number.toFixed(4))}` : money(number);
  };
  const END_CASH_HINT = '结束时的哈夫币余额没读准，请看截图填数字';
  const CALC_AFTER_BALANCE = '填好余额后计算';
  const shotLabel = kind => L.SHOT_DEFS[kind]?.label || kind;
  const ocrBadge = ocr => {
    if (!ocr) return { tone: 'muted', label: '还没读出' };
    if (ocr.ok) return { tone: 'ok', label: `已读出 ${ocr.valueText || formatAsset(ocr.value)}` };
    return { tone: 'warn', label: '没读准，请核对原图' };
  };
  const sourceBadge = (value, ocr, manualValue) => {
    if (value == null) return { tone: 'muted', label: '还没填' };
    if (manualValue != null) return { tone: 'manual', label: '已手动修改' };
    if (ocr?.ok && Number(ocr.value) === Number(value)) return { tone: 'ok', label: '自动读出' };
    if (ocr?.ok) return { tone: 'manual', label: '已手动修改' };
    return { tone: 'manual', label: '手动填写' };
  };
  const segmentIssues = (segment, entry) => L.segmentProblems(segment, entry?.rentalMode || 'asset');
  const endCashUnread = segment => {
    const shot = L.shotOf(segment, 'endCash');
    return Boolean(shot?.image) && shot?.value == null;
  };
  const isEndCashIssue = issue => /还差结束时的哈夫币余额|结束哈夫币余额没读准/.test(String(issue || ''));
  const displaySegmentIssues = (segment, entry) => segmentIssues(segment, entry).filter(issue => !(endCashUnread(segment) && isEndCashIssue(issue)));
  const cashNeedsManualFee = breakdown => Boolean(breakdown?.assetIncrease || breakdown?.cashIncrease || breakdown?.itemIncrease);
  const friendlyIssue = issue => {
    const text = String(issue || '').trim();
    return text
      .replace(/^缺少开始总资产截图$/, '还差开始总资产截图')
      .replace(/^缺少结束总资产截图$/, '还差结束总资产截图')
      .replace(/^缺少开始哈夫币截图$/, '还差开始哈夫币截图')
      .replace(/^缺少结束哈夫币截图$/, '还差结束哈夫币截图')
      .replace(/^缺少(.+)截图$/, '还差$1截图')
      .replace(/^等待结束截图$/, '还差收工后的截图')
      .replace(/^缺少开始总资产$/, '还差开始总资产')
      .replace(/^缺少结束总资产$/, '还差结束总资产')
      .replace(/^缺少开始哈夫币余额$/, '还差开始哈夫币余额')
      .replace(/^缺少结束哈夫币余额$/, '还差结束时的哈夫币余额')
      .replace(/^缺少每元兑换比例$/, '还差每元兑换比例')
      .replace(/^截图数据未齐，无法估算$/, '截图还没齐，暂时算不出费用')
      .replace(/^还差这次收入；没有收入也请填 0$/, '还差这次收入；没有收入就填 0')
      .replace(/^其他支出没填对，请填 0 或正数$/, '其他支出还没填对，请填 0 或正数')
      .replace(/OCR 未识别：?/, '这张图没读准：')
      .replace(/请手动核对/g, '请核对原图')
      .replace(/待核对/g, '还没记完');
  };
  const compactIssue = issue => {
    const text = friendlyIssue(issue).replace(/^账号段“[^”]*”：/, '');
    if (/还差结束时的哈夫币余额/.test(text)) return CALC_AFTER_BALANCE;
    if (/还差开始哈夫币余额/.test(text)) return '还差开始哈夫币';
    if (/还差结束总资产/.test(text)) return '还差结束总资产';
    if (/还差开始总资产/.test(text)) return '还差开始总资产';
    if (/还差这次收入/.test(text)) return '还差收入';
    if (/其他支出还没填对/.test(text)) return '其他支出填 0 或正数';
    if (/还差实际租号费/.test(text)) return '还差实际租号费';
    if (/这笔(?:旧账)?还没有(?:四张)?截图/.test(text)) return '还差截图';
    if (/还差每元兑换比例/.test(text)) return '还差兑换比例';
    if (/还差收工后的截图/.test(text)) return '还差收工截图';
    return text.length > 10 ? `${text.slice(0, 10)}…` : text;
  };
  const assetIssues = entry => {
    if (!entry || !supportsShots(entry.rentalMode) || entry.actualRentalFee != null) return [];
    if (!entry.segments?.length) return ['这笔还没有截图。可以直接填收入和租号费，或先按快捷键开始截图。'];
    const issues = [];
    entry.segments.forEach((segment, index) => {
      displaySegmentIssues(segment, entry).forEach(issue => issues.push(`${segmentTitle(segment, index)}：${friendlyIssue(issue)}`));
    });
    return issues;
  };
  const entryIssues = entry => {
    const issues = L.entryIssues?.(entry);
    if (Array.isArray(issues)) {
      return issues.filter(issue => {
        if (!isEndCashIssue(issue)) return true;
        const matched = String(issue || '').match(/^账号段“([^”]*)”：/);
        if (!matched) return !(entry.segments || []).some(endCashUnread);
        return !(entry.segments || []).some((segment, index) => segmentTitle(segment, index) === matched[1] && endCashUnread(segment));
      });
    }
    return assetIssues(entry);
  };
  const entryState = (entry, isOpen) => {
    if (isOpen) return { label: '进行中', cls: 'blue' };
    if (entry.status === 'review') {
      const issues = entryIssues(entry);
      const issue = issues.find(item => /截图|哈夫币|总资产|兑换比例|租号费/.test(item)) || issues[0];
      return {
        label: issue ? compactIssue(issue) : (entry.segments || []).some(endCashUnread) ? CALC_AFTER_BALANCE : '还没记完',
        title: issues.length ? issues.map(friendlyIssue).join('；') : '补上缺少的金额或截图后即可确认',
        cls: 'orange'
      };
    }
    return { label: statusLabel(entry.status), title: '', cls: statusClass(entry.status) };
  };
  const segmentState = (segment, entry) => {
    if (!segment.endedAt) return { label: '进行中', cls: 'blue' };
    if (entry.rentalMode === 'none') return { label: '不计租号费', cls: '' };
    if (entry.rentalMode === 'manual') return { label: '按实际租号费', cls: '' };
    if (entry.actualRentalFee != null) return { label: '已按实际支付', cls: 'green' };
    const issues = displaySegmentIssues(segment, entry);
    if (issues.length) return { label: friendlyIssue(issues[0]), cls: 'orange' };
    if ((isCashMode(entry.rentalMode) || isBalanceMode(entry.rentalMode)) && endCashUnread(segment)) return { label: CALC_AFTER_BALANCE, cls: 'orange' };
    const estimate = L.estimateSegment(segment, estimateModeOf(entry.rentalMode));
    return estimate == null ? { label: '还没算出费用', cls: 'orange' } : { label: `估算 ${money(estimate)}`, cls: 'green' };
  };
  const feeStatus = entry => {
    if (!entry) return '还没算';
    if (entry.rentalMode === 'none') return '不计租号费';
    if (entry.rentalMode === 'manual') return entry.actualRentalFee == null ? '还没填实际租号费' : money(entry.actualRentalFee);
    if (entry.actualRentalFee != null) return `实际支付 ${money(entry.actualRentalFee)}`;
    if (isBalanceMode(entry.rentalMode)) {
      const breakdown = L.entryBalanceBreakdown(entry);
      const segmentReady = (entry.segments || []).every(segment => segmentIssues(segment, entry).length === 0);
      if (!breakdown.complete && (entry.segments || []).some(endCashUnread) && !assetIssues(entry).length) return CALC_AFTER_BALANCE;
      return breakdown.complete && segmentReady ? `按分项计算 ${money(breakdown.totalFee)}` : friendlyIssue(assetIssues(entry)[0] || '还没算完');
    }
    if (isCashMode(entry.rentalMode)) {
      const breakdown = L.entryCashBreakdown(entry);
      const segmentReady = (entry.segments || []).every(segment => segmentIssues(segment, entry).length === 0);
      if (!breakdown.complete && (entry.segments || []).some(endCashUnread) && !assetIssues(entry).length) return CALC_AFTER_BALANCE;
      return breakdown.complete && segmentReady ? `按截图估算 ${money(breakdown.totalFee)}（现金 ${money(breakdown.cashFee)} + 物品 ${money(breakdown.itemFee)}）` : friendlyIssue(assetIssues(entry)[0] || '还没算完');
    }
    const estimate = L.entryEstimate(entry);
    return estimate == null ? friendlyIssue(assetIssues(entry)[0] || '还没算完') : `按截图估算 ${money(estimate)}`;
  };
  const feeHelpText = (mode, overrideActive, blockedReason = '') => mode === 'manual'
    ? '填写这次实际付的租号费；没有费用填 0。'
    : isBalanceMode(mode)
      ? overrideActive
        ? '填多少，这笔租号费就按多少算；不会再叠加哈夫币、六套和 AW 子弹费用。清空后恢复自动计算。'
        : '只有实际付的钱和自动结果不一样时才填。填多少，这笔就按多少算；清空后恢复自动计算。'
      : supportsShots(mode) && blockedReason
        ? friendlyIssue(blockedReason)
        : supportsShots(mode) && overrideActive
          ? '填多少，这笔就按多少算；清空后恢复截图估算。'
          : '';

  let recentFilter = 'all';
  let captureFeedback = null;
  function setRecentFilter(value) {
    if (['all', 'pending', 'confirmed'].includes(value)) recentFilter = value;
  }
  function setCaptureFeedback(value) {
    captureFeedback = value && typeof value === 'object' ? value : null;
  }

  function captureButton(action, label, shortcut, disabled = false, primary = false, title = '') {
    return `<button class="btn ${primary ? 'primary' : ''} quick-capture-btn" data-act="${action}" ${disabled ? 'disabled' : ''} ${title ? `title="${esc(title)}"` : ''}>${esc(label)}<kbd>${esc(shortcutLabel(shortcut))}</kbd></button>`;
  }

  function feedbackMarkup() {
    if (!captureFeedback) return '';
    const status = ['busy', 'ok', 'warn', 'error'].includes(captureFeedback.status) ? captureFeedback.status : 'warn';
    const action = ['error', 'warn'].includes(status)
      ? captureFeedback.action || (captureFeedback.kind === 'end' ? 'quick-capture-end' : 'quick-capture-start')
      : '';
    const actionLabel = captureFeedback.actionLabel || '重试';
    return `<div class="quick-capture-feedback is-${status}" role="status">
      <span class="quick-feedback-dot" aria-hidden="true"></span>
      <p>${esc(captureFeedback.message || '')}</p>
      ${action ? `<button class="btn sm" data-act="${esc(action)}">${esc(actionLabel)}</button>` : ''}
    </div>`;
  }

  function shotNote(kind, shot) {
    if (!shot) return '';
    if (kind === 'startCash' || kind === 'endCash') {
      const parts = [];
      if (shot.ocr?.precision) parts.push(shot.ocr.precision);
      if (shot.ocr?.candidates?.length) parts.push(`这张图里找到几个可能的值：${shot.ocr.candidates.map(candidate => candidate.label).join('；')}`);
      if (shot.ocr?.excluded?.valueText) parts.push(`右侧 ${shot.ocr.excluded.valueText} 已按三角券排除，不参与计算`);
      if (shot.ocr?.icon === 'silver') parts.push('银色硬币图标已核对');
      if (shot.ocr?.icon === 'gold') parts.push('看到金色三角券图标，请对着截图手动填余额');
      return parts.join('；');
    }
    return '';
  }

  function cashConfirmState(segment, kind) {
    if (kind !== 'startCash' && kind !== 'endCash') return null;
    const shot = L.shotOf(segment, kind);
    const value = shot?.value ?? null;
    const needs = value != null && L.cashShotNeedsConfirmation(segment, kind);
    const verified = shot?.verified === true && shot.verifiedValue != null && Number(shot.verifiedValue) === Number(value);
    const manual = shot?.manualValue != null;
    const label = value == null ? '还没填' : needs ? '请确认截图和数值' : verified ? '已确认截图' : manual ? '已手动填写' : '图标和数值已确认';
    const action = value == null ? '确认截图和数值' : needs ? '确认截图和数值' : verified ? '已确认截图和数值' : manual ? '已手动填写' : '图标和数值已确认';
    return { shot, value, needs, verified, manual, label, action };
  }

  function cashConfirmMarkup(segment, entry, kind) {
    const state = cashConfirmState(segment, kind);
    if (!state) return '';
    const attrs = `data-kind="${kind}" data-entry="${esc(entry.id)}" data-segment="${esc(segment.id)}"`;
    return `<div class="quick-confirm-row">
      <span class="quick-badge ${state.value == null ? 'muted' : state.needs ? 'warn' : 'ok'}" data-quick-cash-state="${kind}">${esc(state.label)}</span>
      <button type="button" class="btn sm quick-confirm-btn ${state.value != null && !state.needs ? 'is-confirmed' : ''}" data-act="quick-confirm-cash" ${attrs} ${state.value == null || !state.needs ? 'disabled' : ''}>${esc(state.action)}</button>
    </div>`;
  }

  function shotColumn(kind, segment, entry, when) {
    const shot = L.shotOf(segment, kind);
    const value = shot?.value ?? null;
    const ocr = shot?.ocr || null;
    const unreadEndCash = kind === 'endCash' && endCashUnread(segment);
    const source = sourceBadge(value, ocr, shot?.manualValue);
    const recognition = ocrBadge(ocr);
    const isCash = kind === 'startCash' || kind === 'endCash';
    const display = value == null ? '—' : isCash ? formatCoins(value) : formatAsset(value);
    const note = shotNote(kind, shot);
    return `<div class="quick-asset-col">
      <div class="quick-asset-head"><span>${esc(shotLabel(kind))}</span><b>${esc(display)}</b><small>${esc(when)}</small></div>
      <div class="quick-badges"><span class="quick-badge ${source.tone}">${esc(source.label)}</span>${unreadEndCash ? '' : `<span class="quick-badge ${recognition.tone}">${esc(recognition.label)}</span>`}${isCash && ocr?.icon === 'silver' ? '<span class="quick-badge ok">银色硬币</span>' : ''}</div>
      ${note ? `<small class="quick-shot-note">${esc(note)}</small>` : ''}
      ${shotPreviewMarkup(kind, segment, entry, shot)}
      ${unreadEndCash ? `<small class="quick-shot-note quick-shot-hint">${END_CASH_HINT}</small>` : ''}
      ${shotTools(entry, segment, kind)}
      ${isCash && !unreadEndCash ? cashConfirmMarkup(segment, entry, kind) : ''}
    </div>`;
  }

  function shotPreviewMarkup(kind, segment, entry, shot = L.shotOf(segment, kind)) {
    const attrs = `data-kind="${kind}" data-entry="${esc(entry.id)}" data-segment="${esc(segment.id)}"`;
    if (shot?.image) {
      return `<button type="button" class="quick-shot" data-act="quick-view-shot" ${attrs} aria-label="查看${esc(shotLabel(kind))}截图">
        <img src="${esc(shot.thumb || shot.image)}" alt="${esc(shotLabel(kind))}缩略图" loading="lazy"><span>点击放大</span>
      </button>`;
    }
    if (shot?.unavailable) return `<div class="quick-shot is-missing">截图所在位置当前不可用；金额和账目仍保留。</div>`;
    if (shot?.cleared) return `<div class="quick-shot is-cleared">截图已清理；自动读出的数字、费用和净收入仍保留</div>`;
    return `<div class="quick-shot is-empty">还没有${esc(shotLabel(kind))}截图</div>`;
  }

  function shotActions(segment, entry, index, shortcuts) {
    if (entry.status === 'confirmed') return '';
    const attrs = `data-entry="${esc(entry.id)}" data-segment="${esc(segment.id)}"`;
    return `<details class="quick-shot-actions"><summary>补图 / 替换截图</summary><div>
      <div class="quick-shot-action-row"><b>哈夫币</b><button class="btn sm" data-act="quick-capture-cash-start" ${attrs}>补开始哈夫币 <kbd>${esc(shortcutLabel(shortcuts.quickCashStart))}</kbd></button><button class="btn sm" data-act="quick-capture-cash-end" ${attrs}>补结束哈夫币 <kbd>${esc(shortcutLabel(shortcuts.quickCashEnd))}</kbd></button></div>
      <div class="quick-shot-action-row"><b>导入</b>${['startAsset', 'startCash', 'endAsset', 'endCash'].map(kind => `<button class="btn sm" data-act="quick-import-shot" data-kind="${kind}" ${attrs}>${esc(shotLabel(kind))}</button>`).join('')}</div>
      <p>补图只挂到「${esc(segmentTitle(segment, index))}」这一段，不会操作游戏，也不会新建账号段。同一阶段的总资产和哈夫币截图尽量连续截取，中间不要交易或改变资产。</p>
    </div></details>`;
  }

  function cashBreakdownMarkup(segment) {
    const breakdown = L.cashBreakdown(segment);
    const labels = cashDeltaLabels(breakdown);
    const waitingBalance = endCashUnread(segment);
    const feeText = waitingBalance ? CALC_AFTER_BALANCE : breakdown.canEstimate ? money(breakdown.totalFee) : (breakdown.dataComplete ? '需要补费用' : '还没填');
    const warning = waitingBalance && isEndCashIssue(breakdown.estimateBlockedReason) ? '' : breakdown.estimateBlockedReason;
    return `<div class="quick-cash-breakdown">
      <div><span>${labels.total}</span><b>${breakdown.totalDelta == null ? '还没填' : formatCoins(Math.abs(breakdown.totalDelta))}</b></div>
      <div><span>${labels.cash}</span><b>${waitingBalance ? CALC_AFTER_BALANCE : breakdown.cashDelta == null ? '还没填' : formatCoins(Math.abs(breakdown.cashDelta))}</b></div>
      <div><span>${labels.item}</span><b>${waitingBalance ? CALC_AFTER_BALANCE : breakdown.itemDelta == null ? '还没填' : formatCoins(Math.abs(breakdown.itemDelta))}</b></div>
      <div><span>哈夫币费用</span><b>${waitingBalance ? CALC_AFTER_BALANCE : breakdown.canEstimate ? money(breakdown.cashFee) : '需要补费用'}</b></div>
      <div><span>其他资产费用</span><b>${waitingBalance ? CALC_AFTER_BALANCE : breakdown.canEstimate ? money(breakdown.itemFee) : '需要补费用'}</b></div>
      <div><span>合计费用</span><b>${feeText}</b></div>
    </div>
    ${warning ? `<p class="quick-cash-warning">${esc(warning)}</p>` : ''}
    <p class="quick-breakdown-note">“其他资产”是总资产变化里除去哈夫币的部分，只用于核对，不能反推六套和 AW子弹数量。交易、带回物资和估值变化都会影响差额；三角券不参与计算。</p>`;
  }

  function balanceChangesMarkup(segment) {
    const breakdown = L.balanceBreakdown(segment);
    const labels = cashDeltaLabels(breakdown);
    const waitingBalance = endCashUnread(segment);
    return `<div class="quick-cash-breakdown">
      <div><span>${labels.total}</span><b>${breakdown.totalDelta == null ? '还没填' : formatCoins(Math.abs(breakdown.totalDelta))}</b></div>
      <div><span>${labels.cash}</span><b>${waitingBalance ? CALC_AFTER_BALANCE : breakdown.cashDelta == null ? '还没填' : formatCoins(Math.abs(breakdown.cashDelta))}</b></div>
      <div><span>${labels.item}</span><b>${waitingBalance ? CALC_AFTER_BALANCE : breakdown.itemDelta == null ? '还没填' : formatCoins(Math.abs(breakdown.itemDelta))}</b></div>
      <div><span>本次应计费哈夫币</span><b>${waitingBalance ? CALC_AFTER_BALANCE : breakdown.billableCoins == null ? '还没填' : `${formatCoins(breakdown.billableCoins)}${breakdown.billableSource === 'manual' ? '（手动填写）' : ''}`}</b></div>
    </div>
    <p class="quick-breakdown-note">其他资产变化只用于核对，不会自动加钱，也不能反推六套和 AW子弹消耗数量。哈夫币按右上角银色硬币旁的数值填写；三角券不算。</p>`;
  }

  function balanceItemFields(segment, prefix) {
    const meta = prefix === 'suit' ? { label: '六套', unit: '套', example: '18' } : { label: 'AW子弹', unit: '发', example: '4000' };
    const qty = segment[prefix + 'Qty'];
    const price = segment[prefix + 'Price'];
    const unit = segment[prefix + 'PriceUnit'] || '';
    const treatment = segment[prefix + 'CashTreatment'] || '';
    const manualFee = segment[prefix + 'ManualFee'];
    const part = L.itemBalancePart(segment, prefix);
    const assetOnly = part.assetOnly;
    const note = part.issues.length
      ? `<small class="quick-balance-need">${esc(part.issues[0])}</small>`
      : part.assetOnly
        ? `<small class="quick-balance-note">只计入总资产消耗，不从哈夫币现金扣；按 ${esc(qty ?? 0)} ${meta.unit} × ${part.priceCny == null ? '单价' : unitMoney(part.priceCny)} 自动计费。</small>`
        : part.included
          ? '<small class="quick-balance-note">已从哈夫币余额扣过，不再另算。</small>'
          : part.manual
            ? '<small class="quick-balance-note">按这里填写的实际另收费用计算。</small>'
            : `<small class="quick-balance-note">按 ${esc(qty ?? 0)} ${meta.unit} × ${part.priceCny == null ? '单价' : unitMoney(part.priceCny)} 计算。</small>`;
    return `<div class="quick-balance-item" data-quick-item-row="${prefix}">
      <div class="quick-balance-item-head"><span>${meta.label}费用</span><b data-quick-item-money="${prefix}">${part.fee == null ? '还没算好' : money(part.fee)}</b></div>
      <div class="quick-balance-fields">
        <label class="quick-mini-field"><span>消耗</span><input data-quick-item-qty="${prefix}" type="number" min="0" step="1" inputmode="numeric" value="${qty == null ? '' : esc(qty)}" placeholder="没有填 0"><em>${meta.unit}</em></label>
        <label class="quick-mini-field"><span>单价</span><input data-quick-item-price="${prefix}" type="number" min="0" step="any" value="${price == null ? '' : esc(price)}" placeholder="例如 ${meta.example}"></label>
        <label class="quick-mini-field"><span>单位</span><select data-quick-item-unit="${prefix}">
          <option value="" ${unit === '' ? 'selected' : ''}>请选择</option>
          <option value="cny" ${unit === 'cny' ? 'selected' : ''}>元</option>
          <option value="game" ${unit === 'game' ? 'selected' : ''}>哈夫币</option>
        </select></label>
        ${assetOnly ? '' : `<label class="quick-mini-field quick-mini-wide"><span>是否已从哈夫币余额扣过</span><select data-quick-item-treatment="${prefix}">
          <option value="" ${treatment === '' ? 'selected' : ''}>请选择，不默认</option>
          <option value="included" ${treatment === 'included' ? 'selected' : ''}>已扣过，不再另算</option>
          <option value="separate" ${treatment === 'separate' ? 'selected' : ''}>没扣过，单独加</option>
          <option value="manual" ${treatment === 'manual' ? 'selected' : ''}>部分包含，填实际另收</option>
        </select></label>`}
        ${assetOnly ? '' : `<label class="quick-mini-field" data-quick-item-manual="${prefix}" ${treatment === 'manual' ? '' : 'hidden'}><span>实际另收</span><input data-quick-item-manual-fee="${prefix}" type="number" min="0" step="0.01" value="${manualFee == null ? '' : esc(manualFee)}" placeholder="例如 20"><em>元</em></label>`}
      </div>
      ${note}
    </div>`;
  }

  function balanceCashFields(segment) {
    const breakdown = L.balanceBreakdown(segment);
    const delta = breakdown.cashDelta;
    const manualBillable = segment.cashBillableCoins;
    const waitingBalance = endCashUnread(segment);
    const note = delta == null
      ? waitingBalance ? CALC_AFTER_BALANCE : '先补开始和结束哈夫币截图；也可以直接填写实际租号费。'
      : !(breakdown.ratio > 0)
        ? '请填写每元兑换比例（万/元），才能计算哈夫币费用。'
        : delta < 0
          ? manualBillable != null
            ? `已按手动填写的 ${formatCoins(manualBillable)} 计费；截图余额比开始时多，原值保留用于核对。`
            : '哈夫币比开始时多，自动按 0 计；如实际有现金消耗，可填写应计费哈夫币。'
          : manualBillable != null
            ? `已按手动填写的 ${formatCoins(manualBillable)} 计费；截图余额净减少 ${formatCoins(delta)} 保留用于核对。`
            : `截图余额净减少 ${formatCoins(delta)}；默认按这个数计费，可手动修正。`;
    const need = delta == null || !(breakdown.ratio > 0);
    return `<div class="quick-balance-item" data-quick-item-row="cash">
      <div class="quick-balance-item-head"><span>哈夫币费用</span><b data-quick-item-money="cash">${waitingBalance ? CALC_AFTER_BALANCE : breakdown.cashFee == null ? '还没算好' : money(breakdown.cashFee)}</b></div>
      <div class="quick-balance-fields">
        <label class="quick-mini-field quick-mini-wide"><span>应计费哈夫币消耗</span><input data-quick-billable type="number" min="0" step="any" value="${segment.cashBillableCoins == null ? '' : esc(segment.cashBillableCoins)}" placeholder="${delta > 0 ? esc(delta) : delta < 0 ? '默认 0，可修正' : '填写本次应计费消耗'}"><em>币</em></label>
        <label class="quick-mini-field"><span>比例</span><input data-quick-seg-ratio type="number" min="0" step="any" value="${esc(ratioWan(segment.ratioCoinPerYuan))}" placeholder="例如 45"><em>万/元</em></label>
      </div>
      <small class="${need ? 'quick-balance-need' : 'quick-balance-note'}">${esc(note)}</small>
    </div>`;
  }

  function balancePanel(entry) {
    const segments = entry.segments || [];
    const breakdown = L.entryBalanceBreakdown(entry);
    const override = entry.actualRentalFee != null;
    const waitingBalance = segments.some(endCashUnread);
    const ruleKinds = segments.map(segment => segment.itemCashRule === 'asset-only' ? 'asset-only' : 'legacy');
    const assetOnlyRule = ruleKinds.length > 0 && ruleKinds.every(rule => rule === 'asset-only');
    const legacyRule = ruleKinds.length > 0 && ruleKinds.every(rule => rule === 'legacy');
    const mixedRule = !assetOnlyRule && !legacyRule;
    const lede = mixedRule
      ? '这笔记录含不同计费规则。未主动切换时，各账号段继续按保存时的原规则计算；切换整笔后会按新规则重算。'
      : assetOnlyRule
        ? '填六套和 AW子弹的实际消耗与单价，费用自动计算；这两项只计入总资产，不从哈夫币现金扣。没有消耗请明确填 0，空着不会当成 0。'
        : '这是旧账，六套和 AW子弹保留原来的哈夫币扣款关系；只改备注或数量不会自动切换成新规则。没有消耗请明确填 0，空着不会当成 0。';
    const ruleSelect = segments.length ? `<label class="quick-balance-rule"><span>六套 / AW 计费规则</span><select data-quick-item-rule aria-label="六套和 AW 子弹计费规则">
      ${mixedRule ? '<option value="" selected disabled>当前为混合规则，请选择</option>' : ''}
      <option value="legacy" ${legacyRule ? 'selected' : ''}>旧规则：逐项判断是否已从哈夫币扣过</option>
      <option value="asset-only" ${assetOnlyRule ? 'selected' : ''}>新规则：只计入总资产，不从哈夫币现金扣</option>
    </select><small>旧账默认保留原规则；只有在这里主动切换后，保存时才会重算。</small></label>` : '';
    const cards = segments.map((segment, index) => {
      const per = L.balanceBreakdown(segment);
      return `<article class="quick-balance-card" data-quick-balance-segment="${esc(segment.id)}">
        <div class="quick-balance-head"><b>${esc(segmentTitle(segment, index))}</b><small>${per.ratio > 0 ? `1 元 = ${esc(ratioWan(per.ratio))} 万哈夫币` : '还差每元兑换比例'}</small><button type="button" class="quick-seg-delete" data-act="quick-delete-segment" data-entry="${esc(entry.id)}" data-segment="${esc(segment.id)}">删除本次用号</button></div>
        ${balanceCashFields(segment)}
        ${balanceItemFields(segment, 'suit')}
        ${balanceItemFields(segment, 'ammo')}
      </article>`;
    }).join('');
    return `<div class="quick-balance-panel">
      <p class="quick-balance-lede">${lede}</p>
      ${ruleSelect}
      <div class="quick-balance-list" data-quick-balance-list ${override ? 'hidden' : ''}>${cards || '<p class="quick-mode-hint">这笔还没有截图账号段；可切换为直接填写，或关闭窗口后开始截图并补哈夫币余额。</p>'}</div>
      <p class="quick-balance-override" data-quick-balance-override ${override ? '' : 'hidden'}>本次按实际租号费 <b>${override ? money(entry.actualRentalFee) : ''}</b></p>
      <div class="quick-balance-summary" data-quick-balance-summary ${override ? 'hidden' : ''}>
        <div><span>本次租号费（自动）</span><b id="quick-balance-total">${breakdown.complete ? money(breakdown.totalFee) : waitingBalance ? CALC_AFTER_BALANCE : '还差费用项'}</b><small>哈夫币费用 + 六套费用 + AW子弹费用</small></div>
      </div>
      <p class="quick-cash-warning" id="quick-balance-asset-warning" ${breakdown.itemIncreaseMessage && !override ? '' : 'hidden'}>${esc(breakdown.itemIncreaseMessage || '总资产比开始时多，不能用差额判断消耗。请填写实际用掉的六套和 AW子弹数量。')}</p>
      <details class="quick-balance-override-box" data-quick-balance-fee-row ${override ? 'open' : ''}>
        <summary>实际支付有差异时再手动修正（可选）</summary>
        <div class="quick-fee-row quick-balance-fee-row">
          <label class="quick-field"><span>实际租号费（按这个数算）</span><input id="quick-balance-actual-fee" data-quick-field="actualRentalFee" type="number" step="0.01" min="0" value="${entry.actualRentalFee == null ? '' : esc(entry.actualRentalFee)}" placeholder="没有费用可填 0"><small id="quick-balance-fee-help">${esc(feeHelpText('balance-items', override))}</small></label>
        </div>
      </details>
    </div>`;
  }

  function segmentRow(segment, index, entry, isOpen, shortcuts) {
    const issues = segmentIssues(segment, entry);
    const displayIssues = displaySegmentIssues(segment, entry);
    const state = segmentState(segment, entry);
    const fourShots = isCashMode(entry.rentalMode) || isBalanceMode(entry.rentalMode);
    const estimate = L.estimateSegment(segment, estimateModeOf(entry.rentalMode));
    const waitingBalance = endCashUnread(segment);
    const expanded = isOpen || (!isBalanceMode(entry.rentalMode) && issues.length > 0 && supportsShots(entry.rentalMode) && entry.actualRentalFee == null);
    return `<details class="quick-seg${isOpen ? ' is-current' : ''}" ${expanded ? 'open' : ''}>
      <summary class="quick-seg-summary">
        <span class="quick-seg-marker" aria-hidden="true"></span>
        <span class="quick-seg-name"><b>${esc(segmentTitle(segment, index))}</b><small>${esc(clock(segment.startedAt))} → ${segment.endedAt ? esc(clock(segment.endedAt)) : '进行中'}</small></span>
        <span class="quick-seg-values"><span>总资产 <b>${esc(assetOrDash(segment.startTotal))}</b> → <b>${segment.endedAt ? esc(assetOrDash(segment.endTotal)) : '—'}</b></span>${fourShots ? `<span>哈夫币 <b>${esc(cashOrDash(segment.startCashBalance))}</b> → <b>${segment.endedAt ? esc(cashOrDash(segment.endCashBalance)) : '—'}</b></span>` : ''}</span>
        <span class="quick-seg-side"><span class="pill ${state.cls}">${esc(state.label)}</span><button type="button" class="quick-seg-delete" data-act="quick-delete-segment" data-entry="${esc(entry.id)}" data-segment="${esc(segment.id)}">删除本次用号</button></span>
      </summary>
      <div class="quick-seg-detail">
        ${fourShots ? `<div class="quick-seg-pair quick-shot-grid">
          ${shotColumn('startAsset', segment, entry, clock(segment.startTotalAt || segment.startedAt))}
          ${shotColumn('startCash', segment, entry, clock(segment.startCashAt))}
          ${shotColumn('endAsset', segment, entry, segment.endedAt ? clock(segment.endTotalAt || segment.endedAt) : '结束后再截')}
          ${shotColumn('endCash', segment, entry, segment.endCashAt ? clock(segment.endCashAt) : '还没补')}
        </div>${isBalanceMode(entry.rentalMode) ? balanceChangesMarkup(segment) : cashBreakdownMarkup(segment)}` : `<div class="quick-seg-pair">
          ${shotColumn('startAsset', segment, entry, clock(segment.startTotalAt || segment.startedAt))}
          ${shotColumn('endAsset', segment, entry, segment.endedAt ? clock(segment.endTotalAt || segment.endedAt) : '结束后再截')}
        </div>`}
        <div class="quick-seg-meta">
          <span>每元兑换 <b>${segment.ratioCoinPerYuan > 0 ? `${esc(ratioWan(segment.ratioCoinPerYuan))} 万` : '未填写'}</b></span>
          <span>${isBalanceMode(entry.rentalMode) ? '分项费用' : fourShots ? '截图估算' : '估算租号费'} <b>${estimate == null ? waitingBalance ? CALC_AFTER_BALANCE : '还没算好' : money(estimate)}</b></span>
          ${isBalanceMode(entry.rentalMode) ? (() => { const b = L.balanceBreakdown(segment); return `<span>哈夫币 / 六套 / AW子弹 <b>${b.complete ? `${money(b.cashFee)} / ${money(b.suitFee)} / ${money(b.ammoFee)}` : waitingBalance ? CALC_AFTER_BALANCE : '还差费用项'}</b></span>`; })() : fourShots ? (() => { const breakdown = L.cashBreakdown(segment); return `<span>哈夫币 / 其他资产 <b>${waitingBalance ? CALC_AFTER_BALANCE : breakdown.canEstimate ? `${money(breakdown.cashFee)} / ${money(breakdown.itemFee)}` : '需要补费用'}</b></span>`; })() : ''}
        </div>
        ${displayIssues.length && supportsShots(entry.rentalMode) && entry.actualRentalFee == null ? `<ul class="quick-issues">${displayIssues.map(issue => `<li>${esc(issue)}</li>`).join('')}</ul>` : ''}
        ${shotActions(segment, entry, index, shortcuts)}
      </div>
    </details>`;
  }

  function currentMarkup(entry, open, shortcuts) {
    const segments = entry.segments || [];
    const openSegment = open && open.entry.id === entry.id ? open.segment : null;
    const fee = L.entryRentalFee(entry);
    const other = Number(entry.otherExpenses) || 0;
    const fourShots = isCashMode(entry.rentalMode) || isBalanceMode(entry.rentalMode);
    const entryPending = entryIssues(entry).length > 0;
    const waitingBalance = segments.some(endCashUnread);
    const target = openSegment || segments[segments.length - 1];
    const targetReady = Boolean(target && ['startAsset', 'startCash', 'endAsset', 'endCash'].every(kind => L.shotOf(target, kind)?.image || L.shotOf(target, kind)?.cleared));
    const currentHint = openSegment
      ? `继续截图：${shortcutLabel(shortcuts.quickEnd)} 截结束总资产，${shortcutLabel(shortcuts.quickCashEnd)} 截结束哈夫币余额。`
      : targetReady
        ? '截图已齐，金额核对后再确认。'
        : segments.length
          ? '截图还没齐；按上方“开打前 / 收工后”对应快捷键补齐。'
          : '还没有截图账号；可以直接收工核对，填写收入和租号费。';
    return `<div class="quick-current-entry">
      <div class="quick-entry-title">
        <div><h3>${segments.length ? `${segments.length} 个账号` : '这笔账还没确认'}</h3><p>${segments.length ? '截图和金额分开核对；收入与费用在收工时填一次。' : '没有截图也可以直接填写收入和费用。'}</p></div>
        <button type="button" class="btn quiet danger-text sm quick-delete-entry-top" data-act="quick-delete" data-id="${esc(entry.id)}">删除整笔记录</button>
      </div>
      <div class="quick-current-actions">
        ${openSegment
          ? `<button class="btn primary" data-act="quick-capture-end">截结束总资产 <kbd>${esc(shortcutLabel(shortcuts.quickEnd))}</kbd></button><button class="btn" data-act="quick-review">收工核对</button><button class="btn" data-act="quick-capture-start" disabled title="先结束当前账号">截开始总资产 <kbd>${esc(shortcutLabel(shortcuts.quickStart))}</kbd></button>`
          : `<button class="btn primary" data-act="quick-review">收工核对</button><button class="btn" data-act="quick-capture-start">继续下一个号 <kbd>${esc(shortcutLabel(shortcuts.quickStart))}</kbd></button>`}
        ${fourShots && target ? `<button class="btn sm" data-act="quick-capture-cash-start" data-entry="${esc(entry.id)}" data-segment="${esc(target.id)}">补开始哈夫币 <kbd>${esc(shortcutLabel(shortcuts.quickCashStart))}</kbd></button><button class="btn sm" data-act="quick-capture-cash-end" data-entry="${esc(entry.id)}" data-segment="${esc(target.id)}">补结束哈夫币 <kbd>${esc(shortcutLabel(shortcuts.quickCashEnd))}</kbd></button>` : ''}
        <details class="quick-more"><summary>更多操作</summary><div>
          <button class="btn sm" data-act="quick-filter" data-quick-filter="pending">查看还没记完的</button>
          ${openSegment ? '<span class="quick-more-note">当前账号结束后才能开始下一个号。</span>' : ''}
        </div></details>
      </div>
      <p class="quick-current-hint">${currentHint}</p>
      <div class="quick-current-metrics">
        <div><span>租号费</span><b class="${fee == null || entryPending ? 'is-pending' : ''}">${fee == null || entryPending ? waitingBalance ? CALC_AFTER_BALANCE : '还没算好' : money(fee)}</b></div>
        <div><span>其他支出</span><b>${money(other)}</b></div>
        <div><span>计费方式</span><b>${esc(modeLabel(entry.rentalMode))}</b></div>
      </div>
      ${segments.length ? `<div class="quick-timeline">${segments.map((segment, index) => segmentRow(segment, index, entry, openSegment?.id === segment.id, shortcuts)).join('')}</div>` : '<div class="quick-no-segments">没有截图账号；点“收工核对”直接填写收入与费用。</div>'}
    </div>`;
  }

  function otherPendingMarkup(entries) {
    return `<div class="quick-other-pending">
      <div class="quick-other-head"><b>还有 ${entries.length} 笔还没记完</b><button class="btn sm" data-act="quick-filter" data-quick-filter="pending">查看全部</button></div>
      ${entries.map(entry => `<button class="quick-other-row" data-act="quick-edit" data-id="${esc(entry.id)}">
        <span class="quick-other-state">${esc(statusLabel(entry.status))}</span>
        <span class="quick-other-main">${entry.segments.length ? `${entry.segments.length} 个账号` : '手工记账'} · ${entry.income == null ? '还差收入' : money(entry.income)}</span>
        <span class="quick-other-time">更新 ${esc(time(entry.updatedAt || entry.createdAt))}</span>
        <span class="quick-other-go">核对</span>
      </button>`).join('')}
    </div>`;
  }

  function feeDetail(entry) {
    const fee = L.entryRentalFee(entry);
    const other = Number(entry.otherExpenses) || 0;
    const total = fee == null ? null : fee + other;
    const cash = isCashMode(entry.rentalMode) ? L.entryCashBreakdown(entry) : null;
    const balance = isBalanceMode(entry.rentalMode) ? L.entryBalanceBreakdown(entry) : null;
    const waitingBalance = (entry.segments || []).some(endCashUnread);
    return `<details class="quick-fee"><summary><b>${total == null ? waitingBalance ? CALC_AFTER_BALANCE : '还没算好' : money(total)}</b></summary>
      <div><span>租号费</span><b>${fee == null ? waitingBalance ? CALC_AFTER_BALANCE : '还没算好' : money(fee)}</b></div>
      ${balance?.complete ? `<div><span>哈夫币费用</span><b>${money(balance.cashFee)}</b></div><div><span>六套费用</span><b>${money(balance.suitFee)}</b></div><div><span>AW子弹费用</span><b>${money(balance.ammoFee)}</b></div>` : ''}
      ${cash?.complete ? `<div><span>其中哈夫币</span><b>${money(cash.cashFee)}</b></div><div><span>其中其他资产</span><b>${money(cash.itemFee)}</b></div>` : ''}
      <div><span>其他支出</span><b>${money(other)}</b></div>
    </details>`;
  }

  function recordRow(entry) {
    const confirmed = entry.status === 'confirmed';
    const net = confirmed ? (entry.net ?? L.entryNet(entry)) : null;
    const state = entryState(entry);
    const waitingBalance = (entry.segments || []).some(endCashUnread);
    const note = String(entry.note || '').trim();
    return `<div class="quick-record" role="row" data-quick-row="${esc(entry.id)}">
      <div class="quick-record-main" role="cell">
        <b>${confirmed ? esc(entry.accountingDate || '—') : '还没确认'}</b>
        <span class="quick-record-note" title="${esc(note)}">${esc(note || (entry.segments.length ? `${entry.segments.length} 个账号` : '手工记账'))}</span>
        <details class="quick-record-detail"><summary>详情</summary><p>更新于 ${esc(time(entry.updatedAt || entry.createdAt))} · ${entry.segments.length} 个账号</p>${note ? `<p>备注：${esc(note)}</p>` : ''}</details>
      </div>
      <div class="quick-record-amounts">
        <div class="quick-record-cell quick-record-income" role="cell"><span class="quick-cell-label">收入</span><b>${entry.income == null ? '还差收入' : money(entry.income)}</b></div>
        <div class="quick-record-cell quick-record-fee" role="cell"><span class="quick-cell-label">费用</span>${feeDetail(entry)}</div>
        <div class="quick-record-cell quick-record-net" role="cell"><span class="quick-cell-label">净收入</span><b class="${net != null && net < 0 ? 'is-negative' : ''}">${net == null ? waitingBalance ? CALC_AFTER_BALANCE : '还没算好' : money(net)}</b></div>
      </div>
      <div class="quick-record-status" role="cell"><span class="pill ${state.cls}" title="${esc(state.title || state.label)}">${esc(state.label)}</span></div>
      <div class="quick-record-action" role="cell"><button class="btn sm" data-act="quick-edit" data-id="${esc(entry.id)}">${confirmed ? '查看' : '核对'}</button></div>
    </div>`;
  }

  function splitEntries(state) {
    const all = [...(state.quickEntries || [])];
    const byUpdated = (a, b) => Date.parse(b.updatedAt || b.createdAt) - Date.parse(a.updatedAt || a.createdAt);
    const pending = all.filter(entry => entry.status !== 'confirmed').sort(byUpdated);
    const confirmed = all.filter(entry => entry.status === 'confirmed').sort((a, b) => String(b.accountingDate || '').localeCompare(String(a.accountingDate || '')) || byUpdated(a, b));
    return { all, pending, confirmed };
  }

  function recentGroups(pending, confirmed, filter) {
    const groups = [];
    if (filter !== 'confirmed' && pending.length) groups.push({ key: 'pending', label: '还没记完', entries: pending, sum: null });
    if (filter !== 'pending' && confirmed.length) {
      const dates = new Map();
      for (const entry of confirmed) {
        const key = entry.accountingDate || '';
        if (!dates.has(key)) dates.set(key, []);
        dates.get(key).push(entry);
      }
      for (const key of [...dates.keys()].sort((a, b) => b.localeCompare(a))) {
        const entries = dates.get(key);
        groups.push({ key: key || 'unknown', label: key ? dateLabel(key) : '日期不详', entries, sum: entries.reduce((sum, entry) => sum + (Number(entry.net) || 0), 0) });
      }
    }
    return groups;
  }

  function filterMarkup(counts) {
    return `<div class="quick-filter" role="group" aria-label="记录筛选">
      ${[['all', '全部'], ['pending', '还没记完'], ['confirmed', '已确认']].map(([key, label]) => `<button type="button" class="${recentFilter === key ? 'is-active' : ''}" data-act="quick-filter" data-quick-filter="${key}" aria-pressed="${recentFilter === key}">${label}<span>${counts[key]}</span></button>`).join('')}
    </div>`;
  }

  function helpMarkup(shortcuts) {
    return `<details class="quick-help"><summary class="btn quiet sm">使用说明</summary><div class="quick-help-panel">
      <h3>快速记账怎么用</h3>
      <ol>
        <li>在游戏“个人信息 → 烽火地带”打开总资产页，按 <kbd>${esc(shortcutLabel(shortcuts.quickStart))}</kbd> 保存开始总资产。</li>
        <li>切到游戏内可见哈夫币的页面，按 <kbd>${esc(shortcutLabel(shortcuts.quickCashStart))}</kbd> 保存开始哈夫币余额。</li>
        <li>正常游玩；换号前总资产页按 <kbd>${esc(shortcutLabel(shortcuts.quickEnd))}</kbd>，哈夫币页按 <kbd>${esc(shortcutLabel(shortcuts.quickCashEnd))}</kbd>。全过程不需要切回轻场。</li>
        <li>收工后再回轻场点“收工核对”，检查截图、确认数值并填写收入和费用。</li>
      </ol>
      <p>总资产和哈夫币各用独立快捷键：${esc(shortcutLabel(shortcuts.quickStart))} / ${esc(shortcutLabel(shortcuts.quickCashStart))} / ${esc(shortcutLabel(shortcuts.quickEnd))} / ${esc(shortcutLabel(shortcuts.quickCashEnd))}。截图不会操作游戏；按钮仍保留为备用入口。</p>
      <p>自动读数只给候选值，保存前请对一眼原图。哈夫币只认银色硬币旁的数值，三角券不算。没读准时不会自动填成余额，也不会按 0 计算。总资产比开始时多，可以照常收工，但要填实际用掉的六套和 AW子弹数量；哈夫币比开始时多，要填应计费哈夫币消耗或整笔实际租号费。</p>
      <p>快速记账和详细订单不会自动合并；同一笔收入请只记一次。</p>
      <button class="btn sm" data-nav="settings" data-settings-tab="accounting">修改默认比例、六套和 AW子弹单价</button>
    </div></details>`;
  }

  const GUIDE_GROUPS = [
    { title: '开打前', note: '进游戏后先截这一组', steps: [
      { kind: 'startAsset', title: '开始总资产', page: '总资产页', shortcut: 'quickStart' },
      { kind: 'startCash', title: '开始哈夫币余额', page: '游戏右上角', shortcut: 'quickCashStart' }
    ] },
    { title: '收工后', note: '结束本局后再截这一组', steps: [
      { kind: 'endAsset', title: '结束总资产', page: '总资产页', shortcut: 'quickEnd' },
      { kind: 'endCash', title: '结束哈夫币余额', page: '游戏右上角', shortcut: 'quickCashEnd' }
    ] }
  ];

  function guideSegment(state) {
    const open = L.openSegment(state);
    if (open?.segment) return open.segment;
    const latest = (state.quickEntries || [])
      .filter(entry => entry.status !== 'confirmed' && entry.segments?.length)
      .sort((a, b) => Date.parse(b.updatedAt || b.createdAt) - Date.parse(a.updatedAt || a.createdAt))[0];
    return latest?.segments?.[latest.segments.length - 1] || null;
  }

  function guideStepState(segment, kind, capture = {}) {
    if (capture.busy && capture.kind === kind) return { label: '正在读取', tone: 'working' };
    if (!segment) return { label: '还没截图', tone: 'missing' };
    const shot = L.shotOf(segment, kind);
    if (shot?.cleared && !shot.image) return { label: '已清理', tone: 'cleared' };
    if (!shot?.image) return { label: '还没截图', tone: 'missing' };
    if (shot.value == null) return { label: '请核对', tone: 'pending' };
    if ((kind === 'startCash' || kind === 'endCash') && L.cashShotNeedsConfirmation(segment, kind)) return { label: '请核对', tone: 'pending' };
    return { label: '已读出', tone: 'ok' };
  }

  function retakeBanner(retake) {
    if (!retake) return '';
    return `<section class="quick-retake-banner" role="status">
      <div><b>正在重拍：${esc(retake.label || '截图')}</b><p>请在游戏内按 <kbd>${esc(shortcutLabel(retake.shortcut))}</kbd>。新图保存成功前旧图保留。</p></div>
      <button type="button" class="btn sm" data-act="quick-cancel-retake">取消重拍</button>
    </section>`;
  }

  function guideMarkup(state, opts = {}) {
    const segment = guideSegment(state);
    const shortcuts = { ...L.defaultShortcuts(), ...(state.settings?.shortcuts || {}), ...(opts.shortcuts || {}) };
    const allReady = Boolean(segment && GUIDE_GROUPS.every(group => group.steps.every(step => L.shotOf(segment, step.kind)?.image)));
    return `<section class="quick-panel quick-guide" aria-labelledby="quick-guide-title">
      <div class="quick-guide-head"><div><h2 id="quick-guide-title">截图记账：开打前和收工后</h2><p>开打前截一次总资产和哈夫币余额，收工后再各截一次，共四张。总资产在总资产页，哈夫币在游戏右上角，需要分别截图。</p></div><span class="pill">共四张</span></div>
      <div class="quick-guide-groups">${GUIDE_GROUPS.map(group => `<section class="quick-guide-group">
        <div class="quick-guide-group-head"><b>${group.title}</b><span>${group.note}</span></div>
        <div class="quick-guide-rows">${group.steps.map(step => {
          const status = guideStepState(segment, step.kind, opts.capture);
          return `<div class="quick-guide-row is-${status.tone}">
            <span class="quick-guide-page"><b>${step.title}</b><small>${step.page}</small></span>
            <kbd>${esc(shortcutLabel(shortcuts[step.shortcut]))}</kbd>
            <span class="quick-guide-state">${status.label}</span>
          </div>`;
        }).join('')}</div>
      </section>`).join('')}</div>
      ${allReady
        ? `<div class="quick-guide-callout is-ready"><span><b>四张截图已齐</b>，去核对金额、自动读出的数字和截图。</span><button type="button" class="btn sm primary" data-act="quick-review">去核对</button></div>`
        : !segment
          ? `<div class="quick-guide-callout"><span>还没有开始本轮截图。先打开总资产页，按 <kbd>${esc(shortcutLabel(shortcuts.quickStart))}</kbd> 开始。</span><button type="button" class="btn sm" data-act="quick-capture-start">开始截图</button></div>`
          : `<div class="quick-guide-callout"><span>总资产和哈夫币要分别截；每行只按对应的快捷键。</span></div>`}
    </section>`;
  }

  function shotTools(entry, segment, kind) {
    const shot = L.shotOf(segment, kind);
    const attrs = `data-kind="${kind}" data-entry="${esc(entry.id)}" data-segment="${esc(segment.id)}"`;
    return `<div class="quick-shot-tools">
      ${shot?.image ? `<button type="button" class="quick-shot-tool" data-act="quick-view-shot" ${attrs}>查看截图</button>` : ''}
      <button type="button" class="quick-shot-tool" data-act="quick-retake" ${attrs}>${shot?.image ? '重拍' : '补拍'}</button>
      <button type="button" class="quick-shot-tool is-danger" data-act="quick-delete-shot" ${attrs} ${shot?.image || shot?.unavailable ? '' : 'disabled'}>删除图片</button>
    </div>`;
  }

  function home(state, opts = {}) {
    const todayKey = opts.todayKey || L.dayKey();
    const summary = L.summary(state, todayKey);
    const shortcuts = { ...L.defaultShortcuts(), ...(state.settings?.shortcuts || {}) };
    const open = L.openSegment(state);
    const { all, pending, confirmed } = splitEntries(state);
    const current = open?.entry || pending[0] || null;
    const otherPending = pending.filter(entry => entry.id !== current?.id);
    const detailedNet = Number.isFinite(Number(opts.detailedNet)) ? Number(opts.detailedNet) : typeof opts.net === 'function' ? (Number(opts.net()) || 0) : 0;
    const totalNet = summary.todayNet + detailedNet;
    const isEmptyBook = all.length === 0 && totalNet === 0;
    if (isEmptyBook) recentFilter = 'all';
    const groups = recentGroups(pending, confirmed, recentFilter);
    const counts = { all: all.length, pending: pending.length, confirmed: confirmed.length };
    return `<div class="workflow-home quick-home">
      <header class="quick-page-head">
        <div><h1>陪玩工作台</h1><p>${isEmptyBook ? `记一笔，或按 ${esc(shortcutLabel(shortcuts.quickStart))} 开始截图留证。` : '打完几个号再一起记；截图只留证，确认后才计入收入。'}</p></div>
        <div class="quick-head-actions">
          ${state.demo ? '<span class="quick-demo-badge">演示数据</span>' : ''}
          ${helpMarkup(shortcuts)}
          <button class="btn primary" data-act="quick-new">${pending.length ? '继续记账' : '记一笔'}</button>
        </div>
      </header>
      ${retakeBanner(opts.quickRetake)}
      <section class="quick-panel quick-overview">
        <div class="quick-overview-main">
          <span class="quick-label">今日净收入</span>
          <strong class="quick-total ${totalNet < 0 ? 'is-negative' : ''}">${money(totalNet)}</strong>
          ${isEmptyBook
            ? '<small>今天还没有收入；记一笔后，快速记账和详细订单会分别汇总。</small>'
            : `<div class="quick-sources">
              <span>快速记账 <b>${money(summary.todayNet)}</b></span>
              <span>详细订单 <b>${money(detailedNet)}</b></span>
              <details class="quick-source-help"><summary aria-label="两套账说明">?</summary><div><b>两套账不自动合并</b><p>快速记账和详细订单各自记录；同一笔收入请只记一次。</p></div></details>
            </div>
            <small>还没记完的记录不计入今日净收入；详细订单以“订单记录”为准。</small>`}
        </div>
        ${isEmptyBook ? '' : `<button class="quick-pending-link ${pending.length ? '' : 'is-empty'}" data-act="quick-filter" data-quick-filter="pending" ${pending.length ? '' : 'disabled'}>
          <span>还没记完</span><b>${pending.length} 笔</b><em>${pending.length ? '查看' : '暂无'}</em>
        </button>`}
      </section>
      <section class="quick-panel quick-current${current ? '' : ' is-empty'}" data-quick-current>
        <div class="quick-section-head"><div><h2>本次记录</h2>${current ? '<p>当前这笔和未完成的账号</p>' : ''}</div>${current ? (() => { const currentState = entryState(current, open?.entry.id === current.id); return `<span class="pill ${currentState.cls}" title="${esc(currentState.title || currentState.label)}">${esc(currentState.label)}</span>`; })() : ''}</div>
        ${feedbackMarkup()}
        ${guideMarkup(state, opts)}
        ${current ? currentMarkup(current, open, shortcuts) : `<div class="quick-current-empty">
          <div class="quick-empty-mark">¥</div>
          <div><h3>收工了，记下这次收入</h3>${isEmptyBook ? '' : `<p>没有进行中的截图；可以直接记一笔，或按 ${esc(shortcutLabel(shortcuts.quickStart))} 开始截图留证。</p>`}</div>
          <div class="quick-empty-actions">${captureButton('quick-capture-start', '开始截图', shortcuts.quickStart, captureFeedback?.status === 'busy')}</div>
        </div>`}
        ${otherPending.length ? otherPendingMarkup(otherPending) : ''}
      </section>
      <section class="quick-panel quick-recent${isEmptyBook ? ' is-empty' : ''}" data-quick-recent>
        <div class="quick-section-head"><div><h2>最近记录</h2>${isEmptyBook ? '' : '<p>已确认的账按日期排；还没记完的也可以接着填。</p>'}</div>${isEmptyBook ? '' : filterMarkup(counts)}</div>
        ${groups.length ? `<div class="quick-table" role="table" aria-label="快速记账记录">
          <div class="quick-table-head" role="row">
            <span role="columnheader">日期 / 备注</span>
            <span class="quick-head-amounts" role="columnheader"><span>收入</span><span>费用</span><span>净收入</span></span>
            <span role="columnheader">状态</span>
            <span role="columnheader">操作</span>
          </div>
          ${groups.map(group => `<div class="quick-date-group" role="rowgroup">
            <div class="quick-date-group-head"><b>${esc(group.label)}</b><span>${group.entries.length} 笔${group.sum == null ? '' : ` · 净收入 ${money(group.sum)}`}</span></div>
            ${group.entries.map(recordRow).join('')}
          </div>`).join('')}
        </div>` : `<div class="quick-recent-empty"><b>${recentFilter === 'pending' ? '没有未完成的记录' : recentFilter === 'confirmed' ? '还没有已确认记录' : '还没有记账记录'}</b>${isEmptyBook ? '<span class="quick-recent-empty-note">确认后会按日期出现在这里。</span>' : `<p>${recentFilter === 'pending' ? '还没记完的记录都会出现在这里，可以接着填。' : '记一笔并确认后，会按日期出现在这里。'}</p>${recentFilter === 'all' ? '<button class="btn" data-act="quick-new">记一笔</button>' : `<button class="btn sm" data-act="quick-filter" data-quick-filter="all">查看全部</button>`}`}</div>`}
      </section>
    </div>`;
  }

  function shotEditor(kind, segment, entry) {
    const shot = L.shotOf(segment, kind);
    const value = shot?.value ?? null;
    const ocr = shot?.ocr || null;
    const unreadEndCash = kind === 'endCash' && endCashUnread(segment);
    const source = sourceBadge(value, ocr, shot?.manualValue);
    const recognition = ocrBadge(ocr);
    const isCash = kind === 'startCash' || kind === 'endCash';
    const attr = kind === 'startAsset' ? 'data-quick-seg-start' : kind === 'endAsset' ? 'data-quick-seg-end' : kind === 'startCash' ? 'data-quick-seg-start-cash' : 'data-quick-seg-end-cash';
    const when = shot?.at ? clock(shot.at) : kind.startsWith('start') ? clock(segment.startedAt) : segment.endedAt ? clock(segment.endedAt) : '结束后再截';
    const note = shotNote(kind, shot);
    const canUseOcr = ocr?.ok && Number(ocr.value) !== Number(value);
    return `<section class="quick-asset-editor quick-shot-editor" ${isCash ? `data-quick-cash-editor ${isCashMode(entry.rentalMode) ? '' : 'hidden'}` : ''}>
      <div class="quick-asset-editor-head"><span>${esc(shotLabel(kind))}</span><small>${esc(when)}</small></div>
      <input class="input" ${attr} data-quick-input="${kind}" aria-label="${esc(shotLabel(kind))}" value="${esc(assetInput(value))}" placeholder="${isCash ? '例如 3319K、3,319,000 或 450万' : '例如 317814999 或 317.8M'}">
      <small>${value == null ? (isCash ? '界面显示值或原始币值；三角券不要填进来' : '可输入原始币值或 M / 万缩写') : isCash ? `换算为 ${esc(formatCoins(value))}` : `显示约 ${esc(formatAsset(value))}`}</small>
      ${note ? `<small class="quick-shot-note">${esc(note)}</small>` : ''}
      <div class="quick-badges"><span class="quick-badge ${source.tone}">${esc(source.label)}</span>${unreadEndCash ? '' : `<span class="quick-badge ${recognition.tone}">${esc(recognition.label)}</span>`}${canUseOcr ? `<button type="button" class="quick-badge manual" data-act="quick-use-ocr" data-kind="${kind}" data-entry="${esc(entry.id)}" data-segment="${esc(segment.id)}">采用自动读数 ${esc(ocr.valueText || '')}</button>` : ''}</div>
      ${shotPreviewMarkup(kind, segment, entry, shot)}
      ${unreadEndCash ? `<small class="quick-shot-note quick-shot-hint">${END_CASH_HINT}</small>` : ''}
      ${shotTools(entry, segment, kind)}
      ${isCash && !unreadEndCash ? cashConfirmMarkup(segment, entry, kind) : ''}
    </section>`;
  }

  function segmentEditor(segment, index, entry) {
    const issues = displaySegmentIssues(segment, entry);
    const state = segmentState(segment, entry);
    const cash = isCashMode(entry.rentalMode);
    const balance = isBalanceMode(entry.rentalMode);
    const fourShots = cash || balance;
    return `<article class="quick-segment-editor" data-quick-segment="${esc(segment.id)}">
      <div class="quick-segment-editor-head"><div><b>${esc(segmentTitle(segment, index))}</b><small>${esc(clock(segment.startedAt))} → ${segment.endedAt ? esc(clock(segment.endedAt)) : '进行中'}</small></div><div class="quick-segment-editor-tools"><span class="pill ${state.cls}">${esc(state.label)}</span><button type="button" class="quick-seg-delete" data-act="quick-delete-segment" data-entry="${esc(entry.id)}" data-segment="${esc(segment.id)}">删除本次用号</button></div></div>
      <div class="quick-pair quick-shot-grid">${fourShots ? `${shotEditor('startAsset', segment, entry)}${shotEditor('startCash', segment, entry)}${shotEditor('endAsset', segment, entry)}${shotEditor('endCash', segment, entry)}` : `${shotEditor('startAsset', segment, entry)}${shotEditor('endAsset', segment, entry)}`}</div>
      <div data-quick-cash-breakdown ${cash ? '' : 'hidden'}>${cashBreakdownMarkup(segment)}</div>
      <div data-quick-balance-changes ${balance ? '' : 'hidden'}>${balanceChangesMarkup(segment)}</div>
      <div class="quick-editor-meta">
        ${balance ? '' : `<label class="quick-field quick-ratio"><span>每元兑换（万）</span><input class="input" data-quick-seg-ratio type="number" min="0" step="any" value="${esc(ratioWan(segment.ratioCoinPerYuan))}" placeholder="例如 45"></label>`}
        <label class="quick-field"><span>账号备注（可选）</span><input class="input" data-quick-seg-label value="${esc(segment.accountLabel || '')}" placeholder="例如 A号 / 朋友号"></label>
      </div>
      <ul class="quick-issues" data-quick-segment-issues ${issues.length ? '' : 'hidden'}>${issues.map(issue => `<li>${esc(friendlyIssue(issue))}</li>`).join('')}</ul>
      ${fourShots ? '<p class="quick-editor-hint">这里是详细截图和余额变化，只用于核对。哈夫币、六套和 AW子弹的费用在上方“收工核对”区填写。</p>' : '<p class="quick-editor-hint">导入或替换截图请关闭本窗口后，在首页当前记录的账号段卡片操作；这里可以手动改自动读出的数字。</p>'}
    </article>`;
  }

  function segmentDetails(entry) {
    const segments = entry.segments || [];
    return `<details class="quick-segment-details" open>
      <summary>展开截图、自动读数和余额变化 <span>${segments.length} 个账号</span></summary>
      <div class="quick-segment-list">${segments.map((segment, index) => segmentEditor(segment, index, entry)).join('')}</div>
    </details>`;
  }

  function entryModal(state, entry) {
    const segments = entry.segments || [];
    const estimate = L.entryEstimate(entry);
    const issues = entryIssues(entry);
    const mode = entry.rentalMode;
    const cash = isCashMode(mode);
    const balance = isBalanceMode(mode);
    const cashBreakdown = L.entryCashBreakdown(entry);
    const cashDataReady = cashBreakdown.dataComplete;
    const cashFeeReady = cashBreakdown.complete && segments.every(segment => segmentIssues(segment, entry).length === 0);
    const waitingBalance = segments.some(endCashUnread);
    const cashTotalsReady = cashBreakdown.parts.length > 0 && cashBreakdown.parts.every(part => part.totalDelta != null);
    const cashCashReady = cashBreakdown.parts.length > 0 && cashBreakdown.parts.every(part => part.cashDelta != null);
    const cashItemReady = cashBreakdown.parts.length > 0 && cashBreakdown.parts.every(part => part.itemDelta != null);
    const cashFeeNeeded = cash && cashNeedsManualFee(cashBreakdown);
    const cashLabels = cashDeltaLabels(cashBreakdown);
    const overrideActive = supportsShots(mode) && entry.actualRentalFee != null;
    const legacyMode = mode === 'asset' || mode === 'cash-items';
    const feeRowVisible = !balance && (mode === 'manual' || overrideActive || cashFeeNeeded);
    const cashWarningText = cashFeeNeeded ? cashBreakdown.estimateBlockedReason : '';
    const issueMarkup = overrideActive
      ? '<span class="quick-issue is-clear">已按实际支付确认，截图明细仅留档。</span>'
      : issues.length
        ? issues.map(issue => `<span class="quick-issue">${esc(issue)}</span>`).join('')
        : waitingBalance && (cash || balance)
          ? `<span class="quick-issue">${CALC_AFTER_BALANCE}</span>`
          : '<span class="quick-issue is-clear">截图数据完整，可以确认。</span>';
    const modeOption = (value, title, detail) => `<label class="quick-mode-option"><input type="radio" name="quick-rental-mode" value="${value}" ${mode === value ? 'checked' : ''}><span><b>${title}</b><small>${detail}</small></span></label>`;
    return `<div class="quick-entry-modal" data-quick-entry="${esc(entry.id)}">
      <div class="quick-entry-topbar">
        <span>${entry.status === 'confirmed' ? '这笔已确认；修改金额、删图或删账号段会进入更正。' : '确认后才计入净收入；保存前可继续核对。'}</span>
        <button type="button" class="btn quiet danger-text sm" data-act="quick-delete" data-id="${esc(entry.id)}">删除整笔记录</button>
      </div>
      <section class="quick-form-section">
        <div class="quick-form-section-head"><div><h3>收入与支出</h3><p>收入为 0 也要明确填写；留空和 0 不是一回事。</p></div>${entry.status === 'confirmed' ? `<span class="pill">记账日期 ${esc(entry.accountingDate || '—')}</span>` : ''}</div>
        ${entry.status === 'confirmed' ? `<div class="quick-accounting-date">首次确认 ${esc(stamp(entry.confirmedAt))}。修改金额或备注不会搬动收入日期。</div>` : ''}
        <div class="quick-entry-primary">
          <label class="quick-field quick-income-field"><span>这次收入</span><input id="quick-income" data-quick-field="income" type="number" step="0.01" value="${entry.income == null ? '' : esc(entry.income)}" placeholder="例如 300"><small>没有收入也请填 0</small></label>
          <label class="quick-field"><span>其他支出</span><input id="quick-other-expenses" data-quick-field="otherExpenses" type="number" step="0.01" min="0" value="${esc(entry.otherExpenses ?? 0)}"><small>默认 0</small></label>
        </div>
      </section>
      <section class="quick-form-section">
        <div class="quick-form-section-head"><div><h3>租号费</h3><p>按这次实际约定选择一种计费方式。</p></div><span class="pill">${esc(modeLabel(mode))}</span></div>
        <div class="quick-mode-options quick-mode-primary">
          ${modeOption('none', '不计租号费', '明确没有租号费')}
          ${modeOption('manual', '直接填写', '按实际支付填写')}
          ${modeOption('balance-items', '截图记账', '填六套 / AW 子弹，软件算费用')}
        </div>
        <details class="quick-legacy-modes" ${legacyMode ? 'open' : ''}>
          <summary>使用旧版计费方式（历史记录）</summary>
          <div class="quick-mode-options">
            ${modeOption('asset', '按总资产截图估算', '旧版：只用总资产差额')}
            ${modeOption('cash-items', '旧版截图核对', '历史记录保留，不按新规则重算')}
          </div>
        </details>
        <div class="quick-fee-row${cashFeeNeeded && !overrideActive ? ' is-required' : ''}" data-quick-fee-row ${feeRowVisible ? '' : 'hidden'}>
          <label class="quick-field"><span>实际租号费</span><input id="quick-actual-fee" data-quick-field="actualRentalFee" type="number" step="0.01" min="0" value="${entry.actualRentalFee == null ? '' : esc(entry.actualRentalFee)}" placeholder="例如 80"><small id="quick-fee-help">${esc(feeHelpText(mode, overrideActive, cashFeeNeeded && !overrideActive ? cashBreakdown.estimateBlockedReason : ''))}</small></label>
        </div>
        <div class="quick-mode-panel" data-quick-mode-panel="none" ${mode === 'none' ? '' : 'hidden'}>
          <div class="quick-zero-fee"><span>本次不计租号费</span><b>¥0.00</b></div>
          ${segments.length ? '<p class="quick-preserve-note">截图和自动读数仍保留；切换计费方式不会删除它们。</p>' : ''}
        </div>
        <div class="quick-mode-panel" data-quick-mode-panel="manual" ${mode === 'manual' ? '' : 'hidden'}>
          <p class="quick-mode-hint">直接填写实际支付的租号费；没有截图也可以正常记账。</p>
        </div>
        <div class="quick-mode-panel" data-quick-mode-panel="balance-items" ${balance ? '' : 'hidden'}>
          ${balancePanel(entry)}
        </div>
        <div class="quick-mode-panel" data-quick-mode-panel="asset" ${mode === 'asset' ? '' : 'hidden'}>
          <div class="quick-asset-summary">
            <div><span>截图估算</span><b id="quick-estimate-preview">${estimate == null ? '还没算好' : money(estimate)}</b></div>
            <div><span>账号数</span><b>${segments.length}</b></div>
            <div><span>当前采用</span><b id="quick-fee-status">${esc(feeStatus(entry))}</b></div>
          </div>
          <div class="quick-asset-tools"><button type="button" class="btn sm" data-act="quick-toggle-override">${overrideActive ? '恢复按截图估算' : '按实际支付修改'}</button><small>${overrideActive ? '当前使用实际支付金额' : '当前使用截图估算'}</small></div>
          <div id="quick-asset-issues" class="quick-asset-issues">${issueMarkup}</div>
          ${segments.length ? '' : '<p class="quick-mode-hint">这笔没有截图账号；可切换为“直接填写”，或关闭窗口后开始截图。</p>'}
        </div>
        <div class="quick-mode-panel" data-quick-mode-panel="cash-items" ${cash ? '' : 'hidden'}>
          <div class="quick-asset-summary quick-cash-summary">
            <div><span id="quick-cash-total-label">${cashLabels.total}</span><b id="quick-cash-total">${cashTotalsReady ? formatCoins(Math.abs(cashBreakdown.totalCoins)) : '还没填'}</b></div>
            <div><span id="quick-cash-cash-label">${cashLabels.cash}</span><b id="quick-cash-cash">${cashCashReady ? formatCoins(Math.abs(cashBreakdown.cashCoins)) : waitingBalance ? CALC_AFTER_BALANCE : '还没填'}</b></div>
            <div><span id="quick-cash-item-label">${cashLabels.item}</span><b id="quick-cash-item">${cashItemReady ? formatCoins(Math.abs(cashBreakdown.itemCoins)) : waitingBalance ? CALC_AFTER_BALANCE : '还没填'}</b></div>
            <div><span>合计费用</span><b id="quick-cash-fee">${overrideActive ? '按实际支付' : cashFeeReady ? money(cashBreakdown.totalFee) : waitingBalance ? CALC_AFTER_BALANCE : cashDataReady ? '需要补费用' : '还没填'}</b></div>
          </div>
          <p class="quick-mode-hint">这是旧版截图核对，历史记录保持原金额和确认时间。新记录请使用“截图记账”。</p>
          <div class="quick-asset-tools"><button type="button" class="btn sm" data-act="quick-toggle-override">${overrideActive ? '恢复按截图估算' : '按实际支付修改'}</button><small>${overrideActive ? '当前使用实际支付金额' : '当前使用截图估算'}</small></div>
          <p class="quick-cash-warning" id="quick-cash-warning" ${cashWarningText && !overrideActive ? '' : 'hidden'}>${esc(cashWarningText || '本次资产有增加，无法仅凭截图估算租号费；请填写实际租号费，确无费用请填 0')}</p>
          <div id="quick-cash-issues" class="quick-asset-issues">${issueMarkup}</div>
          ${segments.length ? '' : '<p class="quick-mode-hint">这笔没有截图账号段；可切换为“直接填写”，或关闭窗口后开始截图。</p>'}
        </div>
      </section>
      ${segments.length ? `<section class="quick-form-section quick-detail-section" data-quick-segment-wrap ${mode === 'none' ? 'hidden' : ''}>
        <div class="quick-form-section-head"><div><h3>截图与消耗明细</h3><p>缩略图只用于预览；点开后在轻场内查看大图和清晰局部。</p></div><span class="pill">${segments.length} 个账号段</span></div>
        ${segmentDetails(entry)}
        <p class="quick-shot-edit-note">删除图片、删除本次用号或重拍会先停在当前编辑中；点底部“${entry.status === 'confirmed' ? '保存修改' : '确认记账'}”后更新金额。</p>
      </section>` : ''}
      <details class="quick-note-details" ${entry.note ? 'open' : ''}><summary>${entry.note ? '备注' : '添加备注（可选）'}</summary><label class="quick-field"><textarea id="quick-note" maxlength="500" placeholder="例如：今天三个号一起收工">${esc(entry.note || '')}</textarea></label></details>
    </div>`;
  }

  return { home, entryModal, retakeBanner, parseAsset, formatAsset, formatCoins, unitMoney, cashDeltaLabels, modeLabel, statusLabel, setRecentFilter, setCaptureFeedback, assetIssues, feeStatus, feeHelpText, cashBreakdownMarkup, balanceChangesMarkup, balancePanel, cashConfirmState, friendlyIssue, displaySegmentIssues, endCashUnread, cashNeedsManualFee, END_CASH_HINT, CALC_AFTER_BALANCE };
})();
