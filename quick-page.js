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
  const quickCommissionText = (income, rate = 0, splitCount = 1) => {
    const normalized = D.normalizeCommissionRate(rate);
    const split = D.normalizeSplitCount(splitCount);
    if (rate === null || normalized == null) return '请填写 0 到 100，最多保留 1 位小数';
    if (normalized === 0 && split === 1) return '';
    if (income == null || String(income).trim() === '') return '填写本单收入后显示本人到手金额';
    const amount = D.commissionBreakdown(income, normalized, 0, 0, split);
    if (split === 2) {
      const label = normalized > 0 ? '抽后' : '收入';
      return `${label} ${money(amount.afterCommission)} ÷ 2人 = 本人到手 ${money(amount.takeHome)}`;
    }
    return `抽成 ${money(amount.commissionAmount)} · 抽后本人到手 ${money(amount.takeHome)}`;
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
  const shortcutBadge = (value, options = {}) =>
    window.QingchangShortcutModel?.badgeMarkup?.(value, options)
    || `<span class="qc-hotkey-badge is-missing"><span>设快捷键</span></span>`;
  const modeLabel = mode => mode === 'none' ? '不计租号费' : mode === 'manual' ? '直接填实付金额' : mode === 'balance-manual' ? '按纯币算 · 手填' : mode === 'balance-items' ? '按纯币算 · 截图' : mode === 'cash-items' ? '旧版纯币截图' : mode === 'asset' ? '按总资产算' : '请选择计费方式';
  const statusLabel = status => status === 'confirmed' ? '已确认' : status === 'review' ? '还没记完' : '草稿';
  const statusClass = status => status === 'confirmed' ? 'green' : status === 'review' ? 'orange' : '';
  const parseAsset = value => D.parseAmount(value).value;
  const formatAsset = value => D.formatAmount(value);
  const formatCoins = value => {
    if (value == null || value === '') return '';
    const number = Number(value);
    return Number.isFinite(number) ? `${number.toLocaleString('zh-CN')} 币` : '';
  };
  const ratioWan = value => Number(value) > 0 ? D.ratioToWan(value) : '';
  const assetInput = value => value == null || value === '' ? '' : String(value);
  const balanceText = value => {
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0) return '未登记';
    if (number >= 100000000) return `${Number((number / 100000000).toFixed(2))} 亿`;
    if (number >= 10000) return `${Math.round(number / 10000).toLocaleString('zh-CN')} 万`;
    return number.toLocaleString('zh-CN');
  };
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
  const isShotBalanceMode = mode => mode === 'balance-items';
  const isManualBalanceMode = mode => mode === 'balance-manual';
  const isBalanceMode = mode => isShotBalanceMode(mode) || isManualBalanceMode(mode);
  const supportsFeeIssues = mode => supportsShots(mode) || isManualBalanceMode(mode);
  const estimateModeOf = mode => isBalanceMode(mode) ? mode : isCashMode(mode) ? 'cash-items' : 'asset';
  const canDraftEntry = entry => L.primaryActionForEntry(entry) === 'save-draft';
  const leaseName = lease => lease ? String(lease.remark || lease.loginAccount || '当前租号') : '未关联租号';
  const startFieldForMode = mode => mode === 'asset' ? 'startTotal' : 'startCashBalance';
  const endFieldForMode = mode => mode === 'asset' ? 'endTotal' : 'endCashBalance';
  const BILLING_CHOICE_KEYS = ['coin', 'asset', 'actual', 'none'];
  const BILLING_CHOICE_COPY = {
    coin: ['纯币', '按哈夫币消耗和约定的另收费计算'],
    asset: ['总资产', '按开始、结束总资产和兑换比例计算'],
    actual: ['实付', '直接填写这次实际付给商行的号钱'],
    none: ['不计', '自有号或明确没有租号费']
  };
  function billingChoiceCards(options = {}) {
    const name = String(options.name || 'rental-billing-choice');
    const selected = String(options.selected || '');
    const values = options.values || {};
    const disabled = options.disabled === true ? ' disabled' : '';
    const copy = { ...BILLING_CHOICE_COPY, ...(options.copy || {}) };
    return `<div class="qc-billing-choice-grid${options.className ? ` ${options.className}` : ''}" role="radiogroup" aria-label="${esc(options.label || '租号计费方式')}">
      ${BILLING_CHOICE_KEYS.map(key => {
        const value = String(values[key] ?? key);
        const active = selected === key;
        const [title, detail] = copy[key] || BILLING_CHOICE_COPY[key];
        return `<label class="qc-billing-choice${active ? ' is-selected' : ''}" data-billing-choice="${key}" data-billing-value="${esc(value)}">
          <input type="radio" name="${esc(name)}" value="${esc(value)}" ${active ? 'checked' : ''}${disabled}>
          <span><b>${esc(title)}</b><small>${esc(detail)}</small></span>
        </label>`;
      }).join('')}
    </div>`;
  }
  function hasConsumptionData(entry) {
    if (!entry) return false;
    if (entry.actualRentalFee != null && entry.actualRentalFee !== '') return true;
    return (entry.segments || []).some(segment => Object.keys(segment || {}).some(key =>
      /Shot(?:Thumb)?$/i.test(key) && Boolean(segment[key])
    ) || Boolean(
      segment.startTotal != null ||
      segment.endTotal != null ||
      segment.startCashBalance != null ||
      segment.endCashBalance != null ||
      segment.startBalance != null ||
      segment.endBalance != null ||
      segment.cashBillableCoins != null ||
      Number(segment.suitQty) > 0 ||
      Number(segment.helmetQty) > 0 ||
      Number(segment.armorQty) > 0 ||
      Number(segment.ammoQty) > 0
    ));
  }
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
  const manualSwitchButton = (kind, entry, segment) => `<button type="button" class="quick-badge manual" data-act="quick-use-manual" data-kind="${esc(kind)}" data-entry="${esc(entry.id)}" data-segment="${esc(segment.id)}">改成手动填写</button>`;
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
      .replace(/^还差这次收入；没有收入也请填 0$/, '还差本单收入，可填 0')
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
    if (!entry || !supportsFeeIssues(entry.rentalMode) || entry.actualRentalFee != null) return [];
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
    : isManualBalanceMode(mode)
      ? overrideActive
        ? '这笔目前按实际租号费计算。编辑开始或结束余额后，会自动改回按余额计算。'
        : '只有实际金额和自动结果不一样时才填。填多少，这笔就按多少算。'
      : isShotBalanceMode(mode)
      ? overrideActive
        ? '这笔目前按实际租号费计算，不会再叠加哈夫币、六套和 AW 子弹费用。编辑余额后会自动改回。'
        : '只有实际付的钱和自动结果不一样时才填。填多少，这笔就按多少算。'
      : supportsShots(mode) && blockedReason
        ? friendlyIssue(blockedReason)
        : supportsShots(mode) && overrideActive
          ? '这笔目前按实际租号费计算。编辑开始或结束余额后，会自动改回自动计算。'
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
    return `<button class="btn ${primary ? 'primary' : ''} quick-capture-btn" data-act="${action}" ${disabled ? 'disabled' : ''} ${title ? `title="${esc(title)}"` : ''}>${esc(label)}${shortcutBadge(shortcut, { link: false })}</button>`;
  }

  function feedbackMarkup() {
    if (!captureFeedback) return '';
    const status = ['busy', 'ok', 'warn', 'error'].includes(captureFeedback.status) ? captureFeedback.status : 'warn';
    const action = ['error', 'warn'].includes(status)
      ? captureFeedback.action || (captureFeedback.kind === 'end' ? 'quick-capture-end' : 'quick-capture-start')
      : '';
    const actionLabel = captureFeedback.actionLabel || '重试';
    const manual = ['error', 'warn'].includes(status) && captureFeedback.manualEntryId
      ? `<button class="btn sm" data-act="quick-use-manual" data-entry="${esc(captureFeedback.manualEntryId)}" data-segment="${esc(captureFeedback.manualSegmentId || '')}" data-kind="${esc(captureFeedback.manualKind || '')}">改成手动填写</button>`
      : '';
    return `<div class="quick-capture-feedback is-${status}" role="status">
      <span class="quick-feedback-dot" aria-hidden="true"></span>
      <p>${esc(captureFeedback.message || '')}</p>
      ${action ? `<button class="btn sm" data-act="${esc(action)}">${esc(actionLabel)}</button>` : ''}
      ${manual}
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
      <div class="quick-badges"><span class="quick-badge ${source.tone}">${esc(source.label)}</span>${unreadEndCash ? '' : `<span class="quick-badge ${recognition.tone}">${esc(recognition.label)}</span>`}${isCash && ocr?.icon === 'silver' ? '<span class="quick-badge ok">银色硬币</span>' : ''}${ocr && ocr.ok !== true ? manualSwitchButton(kind, entry, segment) : ''}</div>
      ${note ? `<small class="quick-shot-note">${esc(note)}</small>` : ''}
      ${shotPreviewMarkup(kind, segment, entry, shot)}
      ${unreadEndCash ? `<div class="quick-unread-row"><small class="quick-shot-note quick-shot-hint">${END_CASH_HINT}</small>${manualSwitchButton(kind, entry, segment)}</div>` : ''}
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
      <div class="quick-shot-action-row"><b>哈夫币</b><button class="btn sm" data-act="quick-capture-cash-start" ${attrs}>补开始哈夫币 ${shortcutBadge(shortcuts.quickCashStart, { link: false })}</button><button class="btn sm" data-act="quick-capture-cash-end" ${attrs}>补结束哈夫币 ${shortcutBadge(shortcuts.quickCashEnd, { link: false })}</button></div>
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

  const manualAmountKeys = {
    startAsset: { value: 'startTotal', text: 'startTotalText', attr: 'data-quick-seg-start', label: '开始总资产' },
    endAsset: { value: 'endTotal', text: 'endTotalText', attr: 'data-quick-seg-end', label: '结束总资产' },
    startCash: { value: 'startCashBalance', text: 'startCashText', attr: 'data-quick-seg-start-cash', label: '开始哈夫币' },
    endCash: { value: 'endCashBalance', text: 'endCashText', attr: 'data-quick-seg-end-cash', label: '结束哈夫币' }
  };

  function manualAmountValue(segment, key) {
    const meta = manualAmountKeys[key];
    if (!meta) return '';
    if (segment?.[meta.text]) return String(segment[meta.text]);
    return segment?.[meta.value] == null ? '' : String(segment[meta.value]);
  }

  function amountHelpMarkup(value) {
    const parsed = D.parseAmount(value);
    if (parsed.normalized && !parsed.ok) return parsed.error;
    const conversion = D.coinConversionHint(value);
    if (parsed.ok && conversion) {
      const formatted = D.formatCoinInput(parsed.value) || String(parsed.value);
      return `${formatted} 币 · ${conversion}`;
    }
    return D.amountHelpText(value) || '例如 1亿 或 8000万';
  }

  function manualAmountField(segment, key) {
    const meta = manualAmountKeys[key];
    const raw = manualAmountValue(segment, key);
    const parsed = D.parseAmount(raw);
    const shot = L.shotOf(segment, key);
    const unread = Boolean(shot?.ocr && shot.ocr.ok !== true && raw === '');
    return `<label class="quick-manual-amount-field${unread ? ' is-unread' : ''}">
      <span>${meta.label}</span>
      <input class="input" ${meta.attr} data-quick-amount-input="${key}" data-coin-format inputmode="decimal" autocomplete="off" value="${esc(raw)}" placeholder="例如 1亿 或 8000万" aria-invalid="${parsed.ok ? 'false' : 'true'}">
      <small class="quick-amount-help ${parsed.normalized ? parsed.ok ? 'is-ok' : 'is-error' : ''}" data-quick-amount-help="${key}">${esc(unread ? '这张图没读准，请在这里手填' : amountHelpMarkup(raw))}</small>
    </label>`;
  }

  function manualItemFields(segment, prefix) {
    const meta = prefix === 'suit'
      ? { label: '六套', unit: '套', example: '18' }
      : prefix === 'helmet'
        ? { label: '六头', unit: '顶', example: '2' }
        : prefix === 'armor'
          ? { label: '六甲', unit: '件', example: '3' }
          : { label: 'AW子弹', unit: '发', example: '4000' };
    const qty = segment[prefix + 'Qty'];
    const price = segment[prefix + 'Price'];
    const unit = segment[prefix + 'PriceUnit'] || '';
    const treatment = segment[prefix + 'CashTreatment'] || '';
    const manualFee = segment[prefix + 'ManualFee'];
    const part = L.itemBalancePart(segment, prefix);
    const assetOnly = segment.itemCashRule === 'asset-only';
    const pricingOpen = part.issues.some(issue => !/消耗/.test(issue));
    const note = part.issues.length
      ? `<small class="quick-balance-need">${esc(part.issues[0])}</small>`
      : part.assetOnly
        ? `<small class="quick-balance-note">双方约定另收，只按这里的数量和单价计算，不从哈夫币现金重复扣。</small>`
        : part.included
        ? '<small class="quick-balance-note">已从哈夫币余额扣过，不再另算。</small>'
        : part.manual
          ? '<small class="quick-balance-note">按这里填写的实际另收费用计算。</small>'
          : `<small class="quick-balance-note">按 ${esc(qty ?? 0)} ${meta.unit} × ${part.priceCny == null ? '单价' : unitMoney(part.priceCny)} 计算。</small>`;
    return `<div class="quick-balance-item quick-manual-item" data-quick-item-row="${prefix}">
      <div class="quick-manual-item-main">
        <label class="quick-mini-field quick-manual-qty"><span>${meta.label}消耗</span><input data-quick-item-qty="${prefix}" type="number" min="0" step="1" inputmode="numeric" value="${qty == null ? '' : esc(qty)}" placeholder="没有填 0"><em>${meta.unit}</em></label>
        <div><span>${meta.label}费用</span><b data-quick-item-money="${prefix}">${part.fee == null ? '还没算好' : money(part.fee)}</b></div>
      </div>
      <details class="quick-pricing-details" data-quick-pricing-details="${prefix}" ${pricingOpen ? 'open' : ''}>
        <summary>计费参数 <span>单价、单位和是否已扣过</span></summary>
        <div class="quick-balance-fields">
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
      </details>
      ${note}
    </div>`;
  }

  function suitBillingSelector(segment) {
    const mode = segment?.suitBillingMode === 'split' ? 'split' : 'suit';
    return `<label class="quick-mini-field quick-suit-mode"><span>六套和头甲怎么算</span><select data-quick-suit-mode>
      <option value="suit" ${mode === 'suit' ? 'selected' : ''}>按六套算（一份头＋甲算一套）</option>
      <option value="split" ${mode === 'split' ? 'selected' : ''}>六头、六甲分开算</option>
    </select><small>切换后只按当前选择计费，不会同时加两份。</small></label>`;
  }

  function signedAmount(value) {
    if (value == null) return '还没填';
    if (value === 0) return '0';
    return value > 0 ? `−${formatAsset(value)}` : `+${formatAsset(-value)}`;
  }

  function manualCalculationText(breakdown) {
    if (!breakdown || !breakdown.complete) return '填好开始、结束哈夫币及另收费用后，这里会显示租号费。';
    const parts = Array.isArray(breakdown.parts) ? breakdown.parts : [breakdown];
    const details = [`哈夫币变化 ${signedAmount(breakdown.cashDelta)}`];
    if (parts.some(part => part.billableSource === 'manual')) {
      details.push(`应计费 ${formatAsset(breakdown.billableCoins)}`);
    }
    for (const [key, label] of [['suit','六套'], ['helmet','六头'], ['armor','六甲'], ['ammo','AW 子弹']]) {
      const quantity = parts.reduce((sum, part) => {
        const item = part[key];
        return sum + (item?.fee > 0 && !item.split ? item.qty : 0);
      }, 0);
      if (quantity > 0) details.push(`${label} ×${quantity}`);
    }
    return `${details.join(' · ')} → 租号费 ${money(breakdown.totalFee)}`;
  }

  function footerState(state, entry) {
    const feeIssues = L.rentalFeeIssues(entry, state);
    const errors = [];
    if (entry.commissionRate === null) errors.push('俱乐部抽成应填写 0 到 100');
    if (entry.income == null) errors.push('还差本单收入，可填 0');
    if (entry.otherExpenses == null || entry.otherExpenses < 0) errors.push('其他支出还没填对，请填 0 或正数');
    if (feeIssues.length) errors.push(friendlyIssue(feeIssues[0]));
    const preview = window.QingchangAccountingLedger.quickEntryPreview(state, entry);
    const saveDraft = entry.status !== 'confirmed' && L.primaryActionForEntry(entry, state) === 'save-draft';
    const allWhole = preview.pendingWhole && L.quickRentalBooking(state, entry).parts.every(part => part.settledMode === 'whole');
    const readyHint = allWhole ? '号钱待还号统一结，不按单重复扣'
      : preview.pendingWhole ? '按单结的号费现在扣，其他号费等还号时结'
      : entry.status === 'confirmed' ? '保存修改不会改变记账日期'
      : entry.actualRentalFee != null ? '已按实际租号费计算，可以直接确认' : '费用和收入已齐，可以确认';
    return {
      disabled: !saveDraft && errors.length > 0,
      net: errors.length ? null : preview.net,
      hint: saveDraft ? '先存着，去打单；关弹窗或重启都不会丢' : errors.join('；') || readyHint
    };
  }

  function assetManualCalculation(entry) {
    const segments = entry?.segments || [];
    const issues = [];
    for (const segment of segments) {
      if (segment.startTotal == null) issues.push('还差开始总资产');
      if (segment.endTotal == null) issues.push('还差结束总资产');
      if (segment.startTotal != null && segment.endTotal != null && segment.endTotal > segment.startTotal) {
        issues.push('结束总资产比开始时多，请填写实际租号费');
      }
      if (!(segment.ratioCoinPerYuan > 0)) issues.push('还差每元兑换比例');
    }
    const estimate = L.entryEstimate(entry);
    const deltas = segments.map(segment => (
      segment.startTotal != null && segment.endTotal != null ? segment.startTotal - segment.endTotal : null
    ));
    const hasAllDeltas = segments.length > 0 && deltas.every(value => value != null);
    const totalDelta = hasAllDeltas ? deltas.reduce((sum, value) => sum + value, 0) : null;
    const increased = segments.some(segment => segment.startTotal != null && segment.endTotal != null && segment.endTotal > segment.startTotal);
    const complete = estimate != null && issues.length === 0;
    const statusText = complete
      ? money(estimate)
      : increased
        ? '总资产有增加'
        : issues[0]
          ? friendlyIssue(issues[0])
          : '还没算好';
    const text = complete
      ? `总资产变化 ${signedAmount(totalDelta)} → 租号费 ${money(estimate)}`
      : increased
        ? '结束总资产高于开始总资产；如实际没有租号费，可切到“实付”填 0。'
        : '填好开始、结束总资产和收入后，这里显示完整计算过程。';
    return { complete, totalFee: estimate, totalDelta, statusText, text, issues };
  }

  function manualRatioControl(segment, open) {
    const ratio = ratioWan(segment.ratioCoinPerYuan);
    return `<div class="qc-collapse quick-ratio-collapse${open ? ' is-open' : ''}" data-quick-detail-collapse="ratio" aria-hidden="${!open}">
      <div><label class="quick-mini-field quick-manual-ratio"><span>每元兑换比例</span><input data-quick-seg-ratio type="number" min="0" step="any" value="${esc(ratio)}" placeholder="例如 45"><em>万 / 元</em><small>填 45 表示 1 元约等于 45 万哈夫币；留空不会自动猜成 0。</small></label></div>
    </div>`;
  }

  function manualBalancePanel(entry, state, options = {}) {
    const segments = entry.segments || [];
    const breakdown = L.entryBalanceBreakdown(entry);
    const override = entry.actualRentalFee != null;
    const preferActual = state?.settings?.quick?.balanceManualActualOpen === true;
    const cards = segments.map((segment, index) => {
      const per = L.balanceBreakdown(segment);
      const issues = L.segmentProblems(segment, 'balance-manual');
      const warnings = L.balanceManualWarnings(segment);
      const ratioValue = Number(segment.ratioCoinPerYuan) || 0;
      const ratioOpen = options.advanced?.ratio === true || ratioValue <= 0;
      const extrasOpen = options.advanced?.extras === true || ['suitQty','helmetQty','armorQty','ammoQty']
        .some(key => Number(segment[key]) > 0);
      const leaseBound = Boolean(segment.rentalLeaseId || entry.rentalLeaseId);
      const ratioLabel = ratioValue > 0 ? `1 元 = ${esc(ratioWan(ratioValue))} 万` : '设置兑换比例';
      return `<article class="quick-manual-card" data-quick-segment="${esc(segment.id)}" data-quick-balance-segment="${esc(segment.id)}">
        <div class="quick-balance-head">
          <div class="quick-manual-copy">
            <div class="quick-manual-titleline">
              <b>${esc(segmentTitle(segment, index))}</b>
              <button type="button" class="quick-ratio-pill${ratioOpen ? ' is-open' : ''}" data-act="quick-toggle-detail" data-quick-detail="ratio" aria-expanded="${ratioOpen}">${ratioLabel}</button>
            </div>
            <small>哈夫币按上面的兑换比例换算；六套和 AW 子弹默认按 0。</small>
          </div>
          <div class="quick-manual-card-actions">
            ${leaseBound ? '' : `<label class="quick-manual-label"><span>账号备注</span><input data-quick-seg-label value="${esc(segment.accountLabel || '')}" placeholder="例如 A号"></label>`}
            ${segments.length > 1 ? `<button type="button" class="quick-seg-delete" data-act="quick-delete-segment" data-entry="${esc(entry.id)}" data-segment="${esc(segment.id)}">删除本次用号</button>` : ''}
          </div>
        </div>
        <div class="quick-manual-amount-grid quick-manual-cash-grid">
          ${manualAmountField(segment, 'startCash')}
          ${manualAmountField(segment, 'endCash')}
        </div>
        ${manualRatioControl(segment, ratioOpen)}
        <button type="button" class="quick-detail-toggle quick-extras-toggle${extrasOpen ? ' is-open' : ''}" data-act="quick-toggle-detail" data-quick-detail="extras" aria-expanded="${extrasOpen}">六套 / AW 子弹（按需填写）</button>
        <div class="qc-collapse${extrasOpen ? ' is-open' : ''}" data-quick-detail-collapse="extras" aria-hidden="${!extrasOpen}">
          <div class="quick-extras-panel">
          ${suitBillingSelector(segment)}
          ${segment.suitBillingMode === 'split'
            ? `${manualItemFields(segment, 'helmet')}${manualItemFields(segment, 'armor')}`
            : manualItemFields(segment, 'suit')}
          ${manualItemFields(segment, 'ammo')}
          </div>
        </div>
        <ul class="quick-issues" data-quick-manual-segment-issues ${issues.length ? '' : 'hidden'}>${issues.map(issue => `<li>${esc(friendlyIssue(issue))}</li>`).join('')}</ul>
        <div class="quick-manual-warnings" data-quick-manual-warnings ${warnings.length ? '' : 'hidden'}>${warnings.map(warning => `<p>${esc(warning)}</p>`).join('')}</div>
      </article>`;
    }).join('');
    const issues = segments.flatMap(segment => L.segmentProblems(segment, 'balance-manual'));
    return `<div class="quick-balance-panel quick-manual-panel">
      ${override ? `<p class="quick-balance-override" data-quick-balance-override>当前按实付金额 <b>${money(entry.actualRentalFee)}</b> 计费 <button type="button" class="btn sm quiet" data-act="quick-clear-override">改回按余额自动算</button></p>` : ''}
      <div class="quick-manual-list" data-quick-manual-list>${cards || '<p class="quick-mode-hint">正在准备账号段。</p>'}</div>
      <div class="quick-manual-result" data-quick-manual-auto>
        <div class="quick-manual-result-head"><span>自动计算</span><b id="quick-manual-total">${breakdown.complete ? money(breakdown.totalFee) : issues[0] ? friendlyIssue(issues[0]) : '还没算好'}</b></div>
        <p data-quick-calculation>${esc(manualCalculationText(breakdown))}</p>
        <div class="quick-manual-warnings" data-quick-manual-warnings ${breakdown.warnings?.length ? '' : 'hidden'}>${(breakdown.warnings || []).map(warning => `<p>${esc(warning)}</p>`).join('')}</div>
      </div>
      <details class="quick-balance-override-box quick-manual-override" data-quick-balance-fee-row ${override || preferActual ? 'open' : ''}>
        <summary>已知实际金额？直接填</summary>
        <div class="quick-fee-row quick-balance-fee-row">
          <label class="quick-field"><span>实际租号费</span><input id="quick-balance-actual-fee" data-quick-field="actualRentalFee" type="number" step="0.01" min="0" value="${entry.actualRentalFee == null ? '' : esc(entry.actualRentalFee)}" placeholder="没有费用可填 0"><small id="quick-manual-fee-help">${esc(feeHelpText('balance-manual', override))}</small></label>
        </div>
      </details>
    </div>`;
  }

  function manualAssetPanel(entry, options = {}) {
    const segments = entry.segments || [];
    const calc = assetManualCalculation(entry);
    const override = entry.actualRentalFee != null;
    const cards = segments.map((segment, index) => {
      const ratioValue = Number(segment.ratioCoinPerYuan) || 0;
      const ratioOpen = options.advanced?.ratio === true || ratioValue <= 0;
      const leaseBound = Boolean(segment.rentalLeaseId || entry.rentalLeaseId);
      const ratioLabel = ratioValue > 0 ? `1 元 = ${esc(ratioWan(ratioValue))} 万` : '设置兑换比例';
      return `<article class="quick-manual-card" data-quick-segment="${esc(segment.id)}" data-quick-balance-segment="${esc(segment.id)}">
        <div class="quick-balance-head">
          <div class="quick-manual-copy">
            <div class="quick-manual-titleline">
              <b>${esc(segmentTitle(segment, index))}</b>
              <button type="button" class="quick-ratio-pill${ratioOpen ? ' is-open' : ''}" data-act="quick-toggle-detail" data-quick-detail="ratio" aria-expanded="${ratioOpen}">${ratioLabel}</button>
            </div>
            <small>总资产已包含六套和 AW 子弹，不另算</small>
          </div>
          <div class="quick-manual-card-actions">${leaseBound ? '' : `<label class="quick-manual-label"><span>账号备注</span><input data-quick-seg-label value="${esc(segment.accountLabel || '')}" placeholder="例如 A号"></label>`}${segments.length > 1 ? `<button type="button" class="quick-seg-delete" data-act="quick-delete-segment" data-entry="${esc(entry.id)}" data-segment="${esc(segment.id)}">删除本次用号</button>` : ''}</div>
        </div>
        <div class="quick-manual-amount-grid quick-manual-asset-grid">
          ${manualAmountField(segment, 'startAsset')}
          ${manualAmountField(segment, 'endAsset')}
        </div>
        ${manualRatioControl(segment, ratioOpen)}
      </article>`;
    }).join('');
    return `<div class="quick-balance-panel quick-manual-panel quick-asset-manual-panel">
      ${override ? `<p class="quick-balance-override" data-quick-balance-override>当前按实付金额 <b>${money(entry.actualRentalFee)}</b> 计费 <button type="button" class="btn sm quiet" data-act="quick-clear-override">改回按余额自动算</button></p>` : ''}
      <div class="quick-manual-list" data-quick-manual-list>${cards || '<p class="quick-mode-hint">正在准备账号段。</p>'}</div>
      <div class="quick-manual-result" data-quick-manual-auto>
        <div class="quick-manual-result-head"><span>自动计算</span><b id="quick-manual-total">${esc(calc.statusText)}</b></div>
        <p data-quick-calculation>${esc(calc.text)}</p>
        <div class="quick-manual-warnings" data-quick-manual-warnings hidden></div>
      </div>
    </div>`;
  }

  function balanceItemFields(segment, prefix) {
    const meta = prefix === 'suit'
      ? { label: '六套', unit: '套', example: '18' }
      : prefix === 'helmet'
        ? { label: '六头', unit: '顶', example: '2' }
        : prefix === 'armor'
          ? { label: '六甲', unit: '件', example: '3' }
          : { label: 'AW子弹', unit: '发', example: '4000' };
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
        <div class="quick-balance-head"><b>${esc(segmentTitle(segment, index))}</b><small>${per.ratio > 0 ? `1 元 = ${esc(ratioWan(per.ratio))} 万哈夫币` : '还差每元兑换比例'}</small>${segments.length > 1 ? `<button type="button" class="quick-seg-delete" data-act="quick-delete-segment" data-entry="${esc(entry.id)}" data-segment="${esc(segment.id)}">删除本次用号</button>` : ''}</div>
        ${balanceCashFields(segment)}
        <details class="quick-extras-details">
          <summary>商行另收的装备和费用</summary>
          ${assetOnlyRule ? suitBillingSelector(segment) : ''}
          ${segment.suitBillingMode === 'split'
            ? `${balanceItemFields(segment, 'helmet')}${balanceItemFields(segment, 'armor')}`
            : balanceItemFields(segment, 'suit')}
          ${balanceItemFields(segment, 'ammo')}
        </details>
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
    const fourShots = isCashMode(entry.rentalMode) || isShotBalanceMode(entry.rentalMode);
    const estimate = L.estimateSegment(segment, estimateModeOf(entry.rentalMode));
    const waitingBalance = endCashUnread(segment);
    const expanded = isOpen || (!isBalanceMode(entry.rentalMode) && issues.length > 0 && supportsShots(entry.rentalMode) && entry.actualRentalFee == null);
    const balanceSummary = isBalanceMode(entry.rentalMode)
      ? `<span>哈夫币 <b>${esc(cashOrDash(segment.startCashBalance))}</b> → <b>${segment.endedAt ? esc(cashOrDash(segment.endCashBalance)) : '—'}</b></span>`
      : entry.rentalMode === 'asset'
        ? `<span>总资产 <b>${esc(assetOrDash(segment.startTotal))}</b> → <b>${segment.endedAt ? esc(assetOrDash(segment.endTotal)) : '—'}</b></span>`
        : entry.rentalMode === 'manual'
          ? `<span>实际租号费 <b>${entry.actualRentalFee == null ? '还没填' : money(entry.actualRentalFee)}</b></span>`
          : fourShots
            ? `<span>总资产 <b>${esc(assetOrDash(segment.startTotal))}</b> → <b>${segment.endedAt ? esc(assetOrDash(segment.endTotal)) : '—'}</b></span><span>哈夫币 <b>${esc(cashOrDash(segment.startCashBalance))}</b> → <b>${segment.endedAt ? esc(cashOrDash(segment.endCashBalance)) : '—'}</b></span>`
            : `<span>本次不计租号费</span>`;
    return `<details class="quick-seg${isOpen ? ' is-current' : ''}" ${expanded ? 'open' : ''}>
      <summary class="quick-seg-summary">
        <span class="quick-seg-marker" aria-hidden="true"></span>
        <span class="quick-seg-name"><b>${esc(segmentTitle(segment, index))}</b><small>${esc(clock(segment.startedAt))} → ${segment.endedAt ? esc(clock(segment.endedAt)) : '进行中'}</small></span>
        <span class="quick-seg-values">${balanceSummary}</span>
        <span class="quick-seg-side"><span class="pill ${state.cls}">${esc(state.label)}</span>${(entry.segments || []).length > 1 ? `<button type="button" class="quick-seg-delete" data-act="quick-delete-segment" data-entry="${esc(entry.id)}" data-segment="${esc(segment.id)}">删除本次用号</button>` : ''}</span>
      </summary>
      <div class="quick-seg-detail">
        ${fourShots ? `<div class="quick-seg-pair quick-shot-grid">
          ${shotColumn('startAsset', segment, entry, clock(segment.startTotalAt || segment.startedAt))}
          ${shotColumn('startCash', segment, entry, clock(segment.startCashAt))}
          ${shotColumn('endAsset', segment, entry, segment.endedAt ? clock(segment.endTotalAt || segment.endedAt) : '结束后再截')}
          ${shotColumn('endCash', segment, entry, segment.endCashAt ? clock(segment.endCashAt) : '还没补')}
        </div>${isShotBalanceMode(entry.rentalMode) ? balanceChangesMarkup(segment) : cashBreakdownMarkup(segment)}` : `<div class="quick-seg-pair">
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
    const fourShots = isCashMode(entry.rentalMode) || isShotBalanceMode(entry.rentalMode);
    const entryPending = L.rentalFeeIssues(entry).length > 0;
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
          ? `<button class="btn primary" data-act="quick-capture-end">截结束总资产 ${shortcutBadge(shortcuts.quickEnd, { link: false })}</button><button class="btn" data-act="quick-review">收工核对</button><button class="btn" data-act="quick-capture-start" disabled title="先结束当前账号">截开始总资产 ${shortcutBadge(shortcuts.quickStart, { link: false })}</button>`
          : `<button class="btn primary" data-act="quick-review">收工核对</button><button class="btn" data-act="quick-capture-start">继续下一个号 ${shortcutBadge(shortcuts.quickStart, { link: false })}</button>`}
        ${fourShots && target ? `<button class="btn sm" data-act="quick-capture-cash-start" data-entry="${esc(entry.id)}" data-segment="${esc(target.id)}">补开始哈夫币 ${shortcutBadge(shortcuts.quickCashStart, { link: false })}</button><button class="btn sm" data-act="quick-capture-cash-end" data-entry="${esc(entry.id)}" data-segment="${esc(target.id)}">补结束哈夫币 ${shortcutBadge(shortcuts.quickCashEnd, { link: false })}</button>` : ''}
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
    const commission = D.commissionBreakdown(entry.income, entry.commissionRate, 0, 0, entry.splitCount);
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
        <div class="quick-record-cell quick-record-income" role="cell"><span class="quick-cell-label">收入</span><b>${entry.income == null ? '还差收入' : money(entry.income)}</b>${commission.splitCount === 2 ? `<small>2人平分 · 本人到手 ${money(commission.takeHome)}</small>` : commission.commissionRate > 0 ? `<small>抽成 ${money(commission.commissionAmount)}</small>` : ''}</div>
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
        groups.push({ key: key || 'unknown', label: key ? dateLabel(key) : '日期不详', entries, sum: entries.reduce((sum, entry) => sum + (Number(entry.net ?? L.entryNet(entry)) || 0), 0) });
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
        <li>在游戏“个人信息 → 烽火地带”打开总资产页，按 ${shortcutBadge(shortcuts.quickStart)} 保存开始总资产。</li>
        <li>切到游戏内可见哈夫币的页面，按 ${shortcutBadge(shortcuts.quickCashStart)} 保存开始哈夫币余额。</li>
        <li>正常游玩；换号前总资产页按 ${shortcutBadge(shortcuts.quickEnd)}，哈夫币页按 ${shortcutBadge(shortcuts.quickCashEnd)}。全过程不需要切回轻场。</li>
        <li>收工后再回轻场点“收工核对”，检查截图、确认数值并填写收入和费用。</li>
      </ol>
      <p>总资产和哈夫币各用独立快捷键：${esc(shortcutLabel(shortcuts.quickStart))} / ${esc(shortcutLabel(shortcuts.quickCashStart))} / ${esc(shortcutLabel(shortcuts.quickEnd))} / ${esc(shortcutLabel(shortcuts.quickCashEnd))}。截图不会操作游戏；按钮仍保留为备用入口。</p>
      <p>自动读数只给候选值，保存前请对一眼原图。哈夫币只认银色硬币旁的数值，三角券不算。没读准时不会自动填成余额，也不会按 0 计算。总资产比开始时多，可以照常收工，但要填实际用掉的六套和 AW子弹数量；哈夫币比开始时多，要填应计费哈夫币消耗或整笔实际租号费。</p>
      <p>快速记账和接单跟踪都进入统一账本；从跟踪单的“继续记账”打开时会更新原单，不会重复入账。单独补记与已有原单无关时，请只记录一次。</p>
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
      <div><b>正在重拍：${esc(retake.label || '截图')}</b><p>请在游戏内按 ${shortcutBadge(retake.shortcut, { link: false })}。新图保存成功前旧图保留。</p></div>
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
            ${shortcutBadge(shortcuts[step.shortcut])}
            <span class="quick-guide-state">${status.label}</span>
          </div>`;
        }).join('')}</div>
      </section>`).join('')}</div>
      ${allReady
        ? `<div class="quick-guide-callout is-ready"><span><b>四张截图已齐</b>，去核对金额、自动读出的数字和截图。</span><button type="button" class="btn sm primary" data-act="quick-review">去核对</button></div>`
        : !segment
          ? `<div class="quick-guide-callout"><span>还没有开始本轮截图。先打开总资产页，按 ${shortcutBadge(shortcuts.quickStart)} 开始。</span><button type="button" class="btn sm" data-act="quick-capture-start">开始截图</button></div>`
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

  function activeLinearLeases(state) {
    return [...(state.rentalLeases || [])]
      .filter(lease => lease && lease.id && !lease.returnedAt && !lease.archivedAt)
      .sort((a, b) => Date.parse(b.updatedAt || b.createdAt || 0) - Date.parse(a.updatedAt || a.createdAt || 0));
  }

  function leaseMode(lease) {
    const requested = lease?.billingMode || lease?.rentalMode || lease?.defaultBillingMode;
    if (L.VALID_MODES.includes(requested)) return requested;
    if (requested === 'coin' || requested === 'pure-coin') return 'balance-manual';
    if (requested === 'actual') return 'manual';
    if (Number(lease?.defaultCoinPerYuan) > 0 || lease?.initialHaufcoin != null) return 'balance-manual';
    if (lease?.initialTotalAsset != null) return 'asset';
    return 'manual';
  }

  function leaseRateCopy(lease) {
    const ratio = Number(lease?.defaultCoinPerYuan);
    if (!(ratio > 0)) return '比例未填写';
    return `1 元 = ${balanceText(ratio)}哈夫币`;
  }

  function linearLeaseChoices(state, selectedId = '', option = 'start') {
    const leases = activeLinearLeases(state);
    return leases.map(lease => {
      const balance = window.QingchangAccountingLedger?.leaseBalanceSummary?.(state, lease);
      const mode = leaseMode(lease);
      const value = mode === 'asset'
        ? balance?.currentTotalAsset ?? balance?.currentHaufcoin ?? null
        : balance?.currentHaufcoin ?? balance?.currentTotalAsset ?? null;
      const checked = lease.id === selectedId;
      return `<label class="quick-linear-choice${checked ? ' is-selected' : ''}">
        <input type="radio" name="quick-linear-lease" value="${esc(lease.id)}" ${checked ? 'checked' : ''}
          data-linear-balance="${esc(value ?? '')}" data-linear-mode="${esc(mode)}"
          data-linear-name="${esc(leaseName(lease))}">
        <span><b>${esc(leaseName(lease))}</b><small>${esc(modeLabel(mode))} · ${esc(leaseRateCopy(lease))}</small></span>
      </label>`;
    }).join('');
  }

  function startLinearModal(state, options = {}) {
    const leases = activeLinearLeases(state);
    if (!options.ownAccount && leases.length === 0) {
      return `<div class="quick-linear-dialog quick-linear-start-dialog quick-linear-cold-start" data-quick-linear-start data-quick-linear-empty-guide>
        <span class="quick-linear-guide-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" focusable="false">
            <rect x="3" y="5" width="18" height="14" rx="3"></rect>
            <circle cx="9" cy="10.5" r="2"></circle>
            <path d="M6.5 15.2c.45-1.35 1.3-2.05 2.5-2.05s2.05.7 2.5 2.05M14.2 10h3.8M14.2 14h3"></path>
          </svg>
        </span>
        <h3>先添加一个租号</h3>
        <p>登记起租余额和兑换比例后，接单自动算号费、扣余额，并统计这个号的累计收益。</p>
        <div class="quick-linear-guide-actions">
          <button type="button" class="btn primary quick-linear-guide-primary" data-act="quick-add-rental-start">去添加租号</button>
          <button type="button" class="btn quick-linear-guide-secondary" data-act="quick-use-own-start">用自有号直接接单（不计号费）</button>
        </div>
      </div>`;
    }
    const preferred = L.preferredActiveLease(state);
    const selectedId = preferred.lease?.id || '';
    const selectedMode = selectedId ? leaseMode(preferred.lease) : 'none';
    const selectedBalance = preferred.balance;
    return `<div class="quick-linear-dialog quick-linear-start-dialog" data-quick-linear-start>
      <p class="quick-linear-lead">选好这次用的号，确认开局余额就可以开打。收入和抽成可以现在填，也可以收工时再填。</p>
      <section class="quick-linear-section">
        <div class="quick-linear-section-head"><div><h3>这次用哪个号</h3><p>默认选中最近使用、仍可接单的租号。</p></div><button type="button" class="btn sm quiet" data-act="quick-open-rental-manager">管理租号</button></div>
        <div class="quick-linear-choice-row">
          ${linearLeaseChoices(state, selectedId, 'start')}
          <label class="quick-linear-choice${selectedId ? '' : ' is-selected'}">
            <input type="radio" name="quick-linear-lease" value="" ${selectedId ? '' : 'checked'} data-linear-balance="" data-linear-mode="none" data-linear-name="自有号">
            <span><b>自有号 / 不计</b><small>不用租号，不扣号费</small></span>
          </label>
        </div>
        ${leases.length ? '' : '<p class="quick-linear-empty">租号库还没有可用账号。可以先用自有号开打，需要时再去租号管理添加。</p>'}
      </section>
      <section class="quick-linear-section" data-linear-start-balance-section ${selectedId ? '' : 'hidden'}>
        <label class="quick-linear-field" for="quick-linear-start-balance">
          <span>开局余额</span>
          <div class="quick-linear-balance-row"><input id="quick-linear-start-balance" data-coin-format data-quick-linear-start-balance value="${esc(selectedBalance ?? '')}" placeholder="例如 1亿 或 8000万" autocomplete="off"><button type="button" class="btn sm quick-linear-shot" data-act="quick-linear-capture-start" data-field="quick-linear-start-balance" data-kind="${selectedMode === 'asset' ? 'asset' : 'cash'}">截图回填</button></div>
          <small class="quick-linear-amount-help" data-coin-help>${esc(amountHelpMarkup(selectedBalance ?? ''))}</small>
          <small data-quick-linear-balance-help>${selectedId ? `已带入该号最新剩余，可直接开打。计费方式：${esc(modeLabel(selectedMode))}` : '自有号不需要填写余额'}</small>
        </label>
      </section>
      <section class="quick-linear-section quick-linear-income-section">
        <label class="quick-linear-field" for="quick-linear-start-income">
          <span>本单收入 <em>选填</em></span>
          <input id="quick-linear-start-income" type="number" min="0" step="0.01" placeholder="留空也能先开打" autocomplete="off">
          <small>现在不确定可以先留空，打完收工时再填。</small>
        </label>
      </section>
    </div>`;
  }

  function swapLinearModal(state, entry) {
    const segments = entry?.segments || [];
    const current = [...segments].reverse().find(segment => !segment.endedAt) || segments.at(-1) || {};
    const currentLease = (state.rentalLeases || []).find(lease => lease.id === current.rentalLeaseId) || null;
    const candidates = activeLinearLeases(state).filter(lease => lease.id !== current.rentalLeaseId);
    const selected = candidates[0] || null;
    const selectedMode = leaseMode(selected);
    const balanceSummary = selected ? window.QingchangAccountingLedger?.leaseBalanceSummary?.(state, selected) : null;
    const selectedBalance = selectedMode === 'asset'
      ? balanceSummary?.currentTotalAsset ?? balanceSummary?.currentHaufcoin ?? null
      : balanceSummary?.currentHaufcoin ?? balanceSummary?.currentTotalAsset ?? null;
    return `<div class="quick-linear-dialog quick-linear-swap-dialog" data-quick-linear-swap>
      <section class="quick-linear-section quick-linear-old-lease">
        <div class="quick-linear-section-head"><div><h3>旧号收尾</h3><p>${esc(leaseName(currentLease))} · 开局 ${esc(balanceText(L.entryBalanceValue(entry, 'start')))}</p></div>
          <button type="button" class="quick-linear-chip" data-act="quick-linear-fill-empty">已打空（填 0）</button></div>
        <label class="quick-linear-field" for="quick-linear-old-end">
          <span>${current.billingMode === 'asset' ? '旧号当前总资产' : '旧号当前剩余哈夫币'}</span>
          <input id="quick-linear-old-end" data-coin-format value="${esc(current.linearEndBalance ?? current.endTotal ?? current.endCashBalance ?? '')}" placeholder="已经打空就填 0" autocomplete="off">
        </label>
      </section>
      <section class="quick-linear-section">
        <div class="quick-linear-section-head"><div><h3>换上新号</h3><p>新号会从租号库里带的剩余余额继续。</p></div></div>
        ${candidates.length ? `<div class="quick-linear-choice-row">
          ${candidates.map(lease => {
            const mode = leaseMode(lease);
            const summary = window.QingchangAccountingLedger?.leaseBalanceSummary?.(state, lease);
            const value = mode === 'asset'
              ? summary?.currentTotalAsset ?? summary?.currentHaufcoin ?? null
              : summary?.currentHaufcoin ?? summary?.currentTotalAsset ?? null;
            return `<label class="quick-linear-choice${lease.id === selected?.id ? ' is-selected' : ''}">
              <input type="radio" name="quick-linear-next-lease" value="${esc(lease.id)}" ${lease.id === selected?.id ? 'checked' : ''} data-linear-balance="${esc(value ?? '')}" data-linear-mode="${esc(mode)}">
              <span><b>${esc(leaseName(lease))}</b><small>${esc(modeLabel(mode))} · ${esc(leaseRateCopy(lease))}</small></span>
            </label>`;
          }).join('')}
        </div>
        <label class="quick-linear-field" for="quick-linear-next-start">
          <span>新号开局余额</span>
          <div class="quick-linear-balance-row"><input id="quick-linear-next-start" data-coin-format value="${esc(selectedBalance ?? '')}" placeholder="例如 1亿 或 8000万" autocomplete="off"><button type="button" class="btn sm quick-linear-shot" data-act="quick-linear-capture-end" data-field="quick-linear-next-start" data-kind="${selectedMode === 'asset' ? 'asset' : 'cash'}">截图回填</button></div>
          <small>${selected ? `已带入 ${esc(leaseName(selected))} 的最新剩余。` : ''}</small>
        </label>` : `<div class="quick-linear-inline-empty"><b>租号库没有第二个可用账号</b><p>先补一个租号，再回来继续这单；当前进行中记录不会丢。</p><button type="button" class="btn sm" data-nav="rental">去租号管理</button></div>`}
      </section>
    </div>`;
  }

  function finishLinearModal(state, entry) {
    const segments = entry?.segments || [];
    const current = [...segments].reverse().find(segment => !segment.endedAt) || segments.at(-1) || {};
    const currentLease = (state.rentalLeases || []).find(lease => lease.id === current.rentalLeaseId) || null;
    const mode = current.billingMode || entry.rentalMode;
    const start = L.entryBalanceValue(entry, 'start');
    const endSeed = current.linearEndBalance ?? current.endTotal ?? current.endCashBalance ?? '';
    const splitCount = D.normalizeSplitCount(entry.splitCount);
    const commissionRate = D.normalizeCommissionRate(entry.commissionRate) ?? 0;
    const segmentCopy = segments.map((segment, index) => {
      const lease = (state.rentalLeases || []).find(item => item.id === segment.rentalLeaseId) || null;
      const segmentMode = segment.billingMode || entry.rentalMode;
      return `<div class="quick-linear-segment-row"><span>${index + 1}</span><b>${esc(leaseName(lease))}</b><small>${esc(modeLabel(segmentMode))} · ${esc(leaseRateCopy(lease))}</small></div>`;
    }).join('');
    return `<div class="quick-linear-dialog quick-linear-finish-dialog" data-quick-linear-finish>
      <section class="quick-finish-context">
        <div><span>本次打单</span><b>${esc(leaseName(currentLease))}</b><small>${segments.length > 1 ? `已用 ${segments.length} 个租号` : modeLabel(mode)}</small></div>
        <div><span>开局余额</span><b class="tabular-nums">${esc(balanceText(start))}</b><small>${esc(leaseRateCopy(currentLease))}</small></div>
      </section>
      <details class="quick-finish-account-details">
        <summary>调整账号与比例</summary>
        <div class="quick-finish-segment-list">${segmentCopy || '<p>自有号，不计租号费。</p>'}</div>
        ${segments.some(segment => (segment.billingMode || entry.rentalMode) === 'manual') ? `<label class="quick-linear-field"><span>本单实际租号费</span><input id="quick-linear-actual-fee" type="number" min="0" step="0.01" value="${esc(entry.actualRentalFee ?? '')}" placeholder="没有号费填 0"></label>` : ''}
      </details>
      <section class="quick-finish-primary-grid">
        <label class="quick-linear-field quick-finish-income" for="quick-linear-finish-income">
          <span>本单收入</span>
          <input id="quick-linear-finish-income" type="number" min="0" step="0.01" value="${entry.income ?? ''}" placeholder="无收入填 0" autocomplete="off">
        </label>
        <div class="quick-linear-field quick-finish-commission">
          <span>俱乐部抽成</span>
          <div class="quick-linear-percent"><input id="quick-linear-finish-commission" type="number" min="0" max="100" step="0.1" value="${esc(commissionRate)}" aria-label="俱乐部抽成百分比"><i>%</i></div>
          <div class="quick-linear-rate-chips" aria-label="常用抽成">
            ${[0, 10, 15, 20].map(rate => `<button type="button" class="quick-linear-chip${commissionRate === rate ? ' is-selected' : ''}" data-act="quick-linear-commission" data-rate="${rate}">${rate}%</button>`).join('')}
          </div>
        </div>
        <div class="quick-linear-field quick-finish-split">
          <span>收入归属</span>
          <div class="qc-segment quick-linear-split-segment" role="radiogroup" aria-label="收入归属">
            <label class="qc-segment-option${splitCount === 1 ? ' is-selected' : ''}"><input type="radio" name="quick-linear-split" value="1" ${splitCount === 1 ? 'checked' : ''}><span>1人</span></label>
            <label class="qc-segment-option${splitCount === 2 ? ' is-selected' : ''}"><input type="radio" name="quick-linear-split" value="2" ${splitCount === 2 ? 'checked' : ''}><span>2人</span></label>
          </div>
        </div>
        ${mode === 'none'
          ? '<div class="quick-linear-field quick-finish-end quick-linear-no-rental"><span>租号费</span><b>自有号 / 不计</b><small>这一单只记收入，不收结束余额。</small></div>'
          : `<label class="quick-linear-field quick-finish-end" for="quick-linear-finish-end">
              <span>${mode === 'asset' ? '结束总资产' : '结束哈夫币'}</span>
              <div class="quick-linear-end-row"><input id="quick-linear-finish-end" data-coin-format placeholder="已经打空就填 0" autofocus autocomplete="off"><button type="button" class="btn sm quick-linear-shot" data-act="quick-linear-capture-end" data-field="quick-linear-finish-end" data-kind="${mode === 'asset' ? 'asset' : 'cash'}">截图回填</button></div>
              <small class="quick-linear-amount-help" data-coin-help>${esc(amountHelpMarkup(endSeed))}</small>
            </label>`}
      </section>
      <section class="quick-linear-net-panel">
        <div><span>本单净赚</span><b id="quick-linear-net-preview" class="tabular-nums">待填结束余额</b><small id="quick-linear-low-balance" hidden>当前租号余额偏低，下把前记得换号</small></div>
        <span class="quick-linear-calc-copy" id="quick-linear-calc-copy">按当前计费方式、抽成与收入归属自动计算</span>
      </section>
    </div>`;
  }

  function home(state, opts = {}) {
    const now = opts.now instanceof Date ? opts.now : new Date(opts.now || Date.now());
    const todayKey = opts.todayKey || L.dayKey(now);
    const quickSummary = L.summary(state, todayKey);
    const accounting = opts.accounting || window.QingchangAccountingLedger?.summaryForDate?.(state, todayKey) || null;
    const W = window.QingchangWorkdayStats;
    const activeWorkday = W?.activeWorkday?.(state) || null;
    const hasWorkdayHistory = Array.isArray(state.workdays);
    let report = null;
    if (!hasWorkdayHistory || activeWorkday) {
      try {
        report = W?.buildStatsReport?.(state, { mode: 'workday', now });
      } catch (_) {}
    }
    const totalNet = report ? Number(report.totals?.net) || 0 : hasWorkdayHistory ? 0 : Number(accounting?.net) || 0;
    const income = report ? Number(report.totals?.afterCommissionIncome) || 0 : hasWorkdayHistory ? 0 : Number(accounting?.income) || 0;
    const rentalCost = report ? Number(report.totals?.rentalCost) || 0 : hasWorkdayHistory ? 0 : Number(accounting?.rentalCost) || 0;
    const otherExpense = report ? Number(report.totals?.otherExpense) || 0 : hasWorkdayHistory ? 0 : Number(accounting?.otherExpense) || 0;
    const confirmedCount = report ? Number(report.totals?.orderCount) || 0 : hasWorkdayHistory ? 0 : Number(accounting?.confirmedCount) || quickSummary.confirmedCount;
    let workdayPrompt = opts.workdayPrompt;
    if (!workdayPrompt && W?.workdayPromptState) {
      try { workdayPrompt = W.workdayPromptState(state, now); } catch (_) {}
    }
    const promptVisible = Boolean(workdayPrompt?.needsConfirm && !opts.workdayPromptDismissed && activeWorkday);
    const target = Math.max(0, Number(state.settings?.goal) || 0);
    const remaining = target > 0 ? Math.max(0, target - totalNet) : 0;
    const progress = target > 0 ? Math.max(0, Math.min(100, totalNet / target * 100)) : 0;
    const shortcuts = { ...L.defaultShortcuts(), ...(state.settings?.shortcuts || {}) };
    const open = L.openSegment(state);
    const { all, pending, confirmed } = splitEntries(state);
    const trackingOrder = [...(state.orders || [])]
      .filter(order => order && !order.sample && ['未开始', '进行中', '已暂停'].includes(order.status))
      .sort((a, b) => Date.parse(b.updatedAt || b.startedAt || b.createdAt || 0) - Date.parse(a.updatedAt || a.startedAt || a.createdAt || 0))[0] || null;
    const inProgressEntries = [...(state.quickEntries || [])]
      .filter(entry => entry?.status !== 'confirmed' && (
        entry.linearFlow === true ||
        entry.id === open?.entry?.id ||
        (entry.segments || []).some(segment => !segment.endedAt)
      ))
      .sort((a, b) => Date.parse(b.updatedAt || b.createdAt || 0) - Date.parse(a.updatedAt || a.createdAt || 0));
    const inProgressIds = new Set(inProgressEntries.map(entry => entry.id));
    const recordPending = pending.filter(entry => !inProgressIds.has(entry.id));
    const isEmptyBook = all.length === 0 &&
      !(state.orders || []).length &&
      !(state.rentalSettlements || []).length &&
      !(state.accountingExpenses || []).length;
    if (isEmptyBook) recentFilter = 'all';
    const groups = recentGroups(recordPending, confirmed, recentFilter);
    const counts = { all: recordPending.length + confirmed.length, pending: recordPending.length, confirmed: confirmed.length };
    const guideExpanded = opts.guideClosed ? false : Boolean(opts.guideOpen || opts.quickRetake || opts.capture?.busy);
    return `<div class="workflow-home quick-home">
      <header class="quick-page-head">
        <div><h1>陪玩工作台</h1><p>${isEmptyBook ? '打单前点一下开始，收工时把收入补齐。' : '当前接单日集中在一处，历史记录仍按原样保留。'}</p></div>
        <div class="quick-head-actions">
          ${helpMarkup(shortcuts)}
          <button class="btn${inProgressEntries.length ? '' : ' primary'}" data-act="quick-start-linear">${inProgressEntries.length ? '再接一单' : '开始接单'}</button>
          <button class="btn quiet" data-act="quick-new">直接补记一笔</button>
        </div>
      </header>
      ${retakeBanner(opts.quickRetake)}
      ${promptVisible ? `<section class="quick-panel quick-workday-prompt" data-quick-workday-prompt role="status">
        <span><b>距上一单已过 ${esc(workdayPrompt.elapsedHours)} 小时</b><small>继续会沿用当前接单日；开启新接单日会把上一段收好并重新累计。</small></span>
        <div><button type="button" class="btn sm quiet" data-act="quick-workday-continue">继续当前接单日</button><button type="button" class="btn sm" data-act="quick-workday-new">开启新接单日</button></div>
      </section>` : ''}
      <section class="quick-panel quick-overview quick-accounting-overview quick-primary-dashboard without-pending">
        <div class="quick-overview-main">
          <div class="quick-workday-title"><span class="quick-label">当前接单日净赚</span><button type="button" class="quick-text-action" data-act="stats-open"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19v-5m7 5V9m7 10V5"/></svg><span>查看统计</span></button></div>
          <strong class="quick-total ${totalNet < 0 ? 'is-negative' : ''}">${money(totalNet)}</strong>
          <div class="quick-sources quick-unified-sources">
            <span>本人到手 <b>${money(income)}</b></span>
            <span>号费 <b>${money(rentalCost)}</b></span>
            <span>其他支出 <b>${money(otherExpense)}</b></span>
            <span>接单 <b>${confirmedCount} 笔</b></span>
          </div>
          ${activeWorkday && confirmedCount ? `<button type="button" class="quick-end-workday" data-act="quick-workday-end">结束今日接单</button>` : ''}
        </div>
        <div class="quick-target-copy quick-target-compact">
          <div><span class="quick-label">今日接单目标</span><label class="quick-target-input">¥ <input type="number" min="0" step="10" data-setting="goal" value="${esc(target)}" aria-label="今日接单目标"></label></div>
          <strong>${target > 0 ? (remaining > 0 ? `还差 ${money(remaining)}` : totalNet > target ? `已超额 ${money(totalNet - target)}` : '今天已达标') : '还没设置目标'}</strong>
          <div class="quick-target-track" role="progressbar" aria-valuemin="0" aria-valuemax="${target || 100}" aria-valuenow="${Math.max(0, Math.min(target || 100, totalNet))}"><i style="--goal-progress:${(progress / 100).toFixed(4)}"></i></div>
          <small>${target > 0 ? `已完成 ${progress.toFixed(1)}%` : '点金额可直接设置'}</small>
        </div>
      </section>
      ${trackingOrder ? `<section class="quick-panel quick-tracking-entry quick-tracking-compact" data-quick-tracking-entry>
        <div><span class="quick-label">进行中的接单跟踪</span><h2>${esc(trackingOrder.name || '当前跟踪单')}</h2><p>${esc(trackingOrder.status)} · 继续补记会更新同一笔订单</p></div>
        <div class="quick-head-actions"><button class="btn" data-act="quick-order-settle" data-id="${esc(trackingOrder.id)}">继续记账</button><button class="btn" data-act="edit-order" data-id="${esc(trackingOrder.id)}">去结算</button></div>
      </section>` : ''}
      ${inProgressEntries.length ? `<section class="quick-progress-stack" data-quick-progress-cards aria-label="进行中的快速记账">
        ${inProgressEntries.map(entry => {
          const segments = entry.segments || [];
          const segment = [...segments].reverse().find(item => !item.endedAt) || segments.at(-1) || {};
          const lease = (state.rentalLeases || []).find(item => item.id === segment.rentalLeaseId || item.id === entry.rentalLeaseId) || null;
          const start = L.entryBalanceValue(entry, 'start');
          const ownAccount = entry.rentalMode === 'none' && !segments.length;
          const label = ownAccount ? '账号' : entry.rentalMode === 'asset' ? '开始总资产' : '开始哈夫币';
          return `<article class="quick-panel quick-progress-card" data-quick-progress-card="${esc(entry.id)}">
            <div class="quick-progress-main"><span class="quick-label">正在接单</span><h2>${esc(leaseName(lease))}<span class="quick-progress-mode">${esc(modeLabel(entry.rentalMode))}</span></h2><p><span>${label}</span><b class="tabular-nums">${segments.length ? esc(balanceText(start)) : '自有号 / 不计'}</b>${segments.length > 1 ? `<span>已用 ${segments.length} 个租号</span>` : ''}<span>开始时间</span><time>${esc(stamp(segments[0]?.startedAt || entry.createdAt))}</time></p></div>
            <div class="quick-progress-actions"><button class="btn quiet sm" data-act="quick-abandon-draft" data-id="${esc(entry.id)}">放弃</button><button class="btn sm" data-act="quick-swap-linear" data-id="${esc(entry.id)}">中途换号</button><button class="btn primary" data-act="quick-finish-linear" data-id="${esc(entry.id)}">打完收工</button></div>
          </article>`;
        }).join('')}
      </section>` : ''}
      <section class="quick-panel quick-guide-entry" aria-label="四图快捷截图">
        <button type="button" class="quick-guide-entry-toggle" data-act="quick-toggle-guide" aria-expanded="${guideExpanded}">
          <span><b>四图快捷截图</b><small>${guideExpanded ? '正在进行或已有截图' : `总资产 + 哈夫币，共四张 · ${esc(shortcutLabel(shortcuts.quickStart))} 开始`}</small></span>
          <span class="quick-guide-entry-action">${guideExpanded ? '收起' : '查看步骤'}</span>
        </button>
        <div class="qc-collapse${guideExpanded ? ' is-open' : ''}" data-quick-guide-collapse aria-hidden="${!guideExpanded}">
          <div>${guideMarkup(state, opts)}</div>
        </div>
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
    return `<section class="quick-asset-editor quick-shot-editor${unreadEndCash ? ' is-unread' : ''}" ${isCash ? `data-quick-cash-editor ${isCashMode(entry.rentalMode) ? '' : 'hidden'}` : ''}>
      <div class="quick-asset-editor-head"><span>${esc(shotLabel(kind))}</span><small>${esc(when)}</small></div>
      <input class="input" ${attr} data-quick-input="${kind}" data-coin-format aria-label="${esc(shotLabel(kind))}" value="${esc(assetInput(value))}" aria-invalid="${D.parseAmount(assetInput(value)).ok ? 'false' : 'true'}" placeholder="例如 1亿 或 8000万">
      <small class="quick-amount-help ${D.parseAmount(assetInput(value)).normalized ? D.parseAmount(assetInput(value)).ok ? 'is-ok' : 'is-error' : ''}" data-quick-amount-help="${kind}">${esc(amountHelpMarkup(assetInput(value)))}</small>
      ${note ? `<small class="quick-shot-note">${esc(note)}</small>` : ''}
      <div class="quick-badges"><span class="quick-badge ${source.tone}">${esc(source.label)}</span>${unreadEndCash ? '' : `<span class="quick-badge ${recognition.tone}">${esc(recognition.label)}</span>`}${canUseOcr ? `<button type="button" class="quick-badge manual" data-act="quick-use-ocr" data-kind="${kind}" data-entry="${esc(entry.id)}" data-segment="${esc(segment.id)}">采用自动读数 ${esc(ocr.valueText || '')}</button>` : ''}${ocr && ocr.ok !== true ? manualSwitchButton(kind, entry, segment) : ''}</div>
      ${shotPreviewMarkup(kind, segment, entry, shot)}
      ${unreadEndCash ? `<div class="quick-unread-row"><small class="quick-shot-note quick-shot-hint">${END_CASH_HINT}</small>${manualSwitchButton(kind, entry, segment)}</div>` : ''}
      ${shotTools(entry, segment, kind)}
      ${isCash && !unreadEndCash ? cashConfirmMarkup(segment, entry, kind) : ''}
    </section>`;
  }

  function segmentEditor(segment, index, entry) {
    const issues = displaySegmentIssues(segment, entry);
    const state = segmentState(segment, entry);
    const cash = isCashMode(entry.rentalMode);
    const balance = isShotBalanceMode(entry.rentalMode);
    const fourShots = cash || balance;
    return `<article class="quick-segment-editor" data-quick-segment="${esc(segment.id)}">
        <div class="quick-segment-editor-head"><div><b>${esc(segmentTitle(segment, index))}</b><small>${esc(clock(segment.startedAt))} → ${segment.endedAt ? esc(clock(segment.endedAt)) : '进行中'}</small></div><div class="quick-segment-editor-tools"><span class="pill ${state.cls}">${esc(state.label)}</span>${(entry.segments || []).length > 1 ? `<button type="button" class="quick-seg-delete" data-act="quick-delete-segment" data-entry="${esc(entry.id)}" data-segment="${esc(segment.id)}">删除本次用号</button>` : ''}</div></div>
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

  function entryModal(state, entry, options = {}) {
    const splitCount = D.normalizeSplitCount(entry.splitCount);
    const segments = entry.segments || [];
    const estimate = L.entryEstimate(entry);
    const issues = entryIssues(entry);
    const mode = entry.rentalMode;
    const billingOption = entry.billingOption || L.billingOptionForMode(mode);
    const cash = isCashMode(mode);
    const balance = isBalanceMode(mode);
    const balanceManual = isManualBalanceMode(mode);
    const balanceItems = isShotBalanceMode(mode);
    const fillMethod = entry.fillMethod || (balanceManual ? 'manual' : 'screenshot');
    const coinMode = balanceManual ? 'balance-manual' : 'balance-items';
    const leases = state.rentalLeases || [];
    const entryLeaseIds = [...new Set([entry.rentalLeaseId, ...segments.map(segment => segment.rentalLeaseId)].filter(Boolean))];
    const selectedLeaseId = entryLeaseIds.length === 1 ? entryLeaseIds[0] : '';
    const selectedLease = leases.find(lease => lease.id === selectedLeaseId) || null;
    const bookingParts = L.quickRentalBooking(state, entry).parts;
    const wholeLinked = bookingParts.length > 0 && bookingParts.every(part => part.settledMode === 'whole');
    const wholeLease = selectedLease && wholeLinked;
    const mixedOverride = !wholeLinked && entry.actualRentalFee != null && bookingParts.some(part => part.settledMode === 'whole');
    const consumptionExists = hasConsumptionData(entry);
    const wholeCostOpen = !wholeLinked || options.wholeCostOpen === true || (options.wholeCostOpen == null && consumptionExists);
    const autoCreatedSegmentIds = new Set(options.autoCreatedSegmentIds || []);
    const segmentDetailsHaveContent = segments.some(segment =>
      ['startShot','startShotThumb','startCashShot','startCashShotThumb','endShot','endShotThumb','endCashShot','endCashShotThumb']
        .some(key => Boolean(segment[key]))
    );
    const detailSegmentCount = segments.filter(segment => !autoCreatedSegmentIds.has(segment.id)).length;
    const advanced = {
      expenses: options.advanced?.expenses === true || Number(entry.otherExpenses) > 0,
      note: options.advanced?.note === true || Boolean(String(entry.note || '').trim()),
      details: options.advanced?.details === true || segmentDetailsHaveContent,
      more: options.advanced?.more === true,
      ratio: options.advanced?.ratio === true,
      extras: options.advanced?.extras === true
    };
    const commissionPreview = quickCommissionText(entry.income, entry.commissionRate ?? 0, splitCount);
    const optionalCount = [
      Number(entry.otherExpenses) > 0,
      Boolean(String(entry.note || '').trim()),
      segments.length > 1 || segmentDetailsHaveContent
    ].filter(Boolean).length;
    const leaseOptions = leases.map(lease => `<option value="${esc(lease.id)}" ${lease.id === selectedLeaseId ? 'selected' : ''}>${esc(lease.remark || lease.loginAccount || '未命名租号')} · ${esc(window.QingchangRentalModel?.areaLabel(lease) || '未填登录大区')} · ${lease.settlementMode === 'whole' ? '还号统一结' : '按单结'}</option>`).join('');
    const manualNumeric = balanceManual || (mode === 'asset' && fillMethod === 'manual');
    const fillMethodVisible = billingOption === 'coin' || mode === 'asset';
    const fillMethodControl = fillMethodVisible ? `<div class="qc-segment quick-fill-segment quick-rental-fill-toggle" role="radiogroup" aria-label="录入方式">
      <label class="qc-segment-option${fillMethod !== 'manual' ? ' is-selected' : ''}"><input type="radio" name="quick-fill-method" value="screenshot" ${fillMethod !== 'manual' ? 'checked' : ''}><span>截图识别</span></label>
      <label class="qc-segment-option${fillMethod === 'manual' ? ' is-selected' : ''}"><input type="radio" name="quick-fill-method" value="manual" ${fillMethod === 'manual' ? 'checked' : ''}><span>手填数字</span></label>
    </div>` : '';
    const cashBreakdown = L.entryCashBreakdown(entry);
    const cashDataReady = cashBreakdown.dataComplete;
    const cashFeeReady = cashBreakdown.complete && segments.every(segment => segmentIssues(segment, entry).length === 0);
    const waitingBalance = segments.some(endCashUnread);
    const cashTotalsReady = cashBreakdown.parts.length > 0 && cashBreakdown.parts.every(part => part.totalDelta != null);
    const cashCashReady = cashBreakdown.parts.length > 0 && cashBreakdown.parts.every(part => part.cashDelta != null);
    const cashItemReady = cashBreakdown.parts.length > 0 && cashBreakdown.parts.every(part => part.itemDelta != null);
    const cashFeeNeeded = cash && cashNeedsManualFee(cashBreakdown);
    const cashLabels = cashDeltaLabels(cashBreakdown);
    const overrideActive = supportsFeeIssues(mode) && entry.actualRentalFee != null;
    const legacyMode = mode === 'cash-items';
    const feeRowVisible = !balance && (mode === 'manual' || overrideActive || cashFeeNeeded);
    const cashWarningText = cashFeeNeeded ? cashBreakdown.estimateBlockedReason : '';
    const issueMarkup = overrideActive
      ? '<span class="quick-issue is-clear">已按实际支付确认，截图明细仅留档。</span>'
      : issues.length
        ? issues.map(issue => `<span class="quick-issue">${esc(friendlyIssue(issue))}</span>`).join('')
        : waitingBalance && (cash || balance)
          ? `<span class="quick-issue">${CALC_AFTER_BALANCE}</span>`
          : '<span class="quick-issue is-clear">截图数据完整，可以确认。</span>';
    const selectedBillingKey = legacyMode ? '' : billingOption === 'coin' ? 'coin' : mode === 'manual' ? 'actual' : mode === 'asset' ? 'asset' : mode === 'none' ? 'none' : '';
    const togglePill = (key,label,active) => `<button type="button" class="quick-detail-toggle${active ? ' is-open' : ''}" data-act="quick-toggle-detail" data-quick-detail="${key}" aria-expanded="${active}">${esc(label)}</button>`;
    return `<div class="quick-entry-modal" data-quick-entry="${esc(entry.id)}">
      <section class="quick-form-section">
        ${entry.status === 'confirmed' ? `<div class="quick-form-section-head quick-income-meta"><span class="pill">记账日期 ${esc(entry.accountingDate || '—')}</span></div>` : ''}
        ${entry.status === 'confirmed' ? `<div class="quick-accounting-date">首次确认 ${esc(stamp(entry.confirmedAt))}。修改金额或备注不会搬动收入日期。</div>` : ''}
        <div class="quick-entry-primary">
          <label class="quick-field quick-income-field"><span>本单收入</span><input id="quick-income" data-quick-field="income" type="number" step="0.01" value="${entry.income == null ? '' : esc(entry.income)}" placeholder="无收入填 0"></label>
          <label class="quick-field quick-commission-field"><span>抽成</span><span class="quick-percent-input"><input id="quick-commission-rate" data-quick-field="commissionRate" type="number" min="0" max="100" step="0.1" aria-label="抽成百分比" aria-describedby="quick-commission-preview" value="${esc(entry.commissionRate ?? 0)}"><i aria-hidden="true">%</i></span></label>
          <div class="quick-field quick-split-field"><span>收入归属</span><div class="qc-segment quick-split-segment" role="radiogroup" aria-label="收入归属">
                <label class="qc-segment-option${splitCount === 1 ? ' is-selected' : ''}"><input type="radio" name="quick-split-count" value="1" ${splitCount === 1 ? 'checked' : ''}><span>1人</span></label>
                <label class="qc-segment-option${splitCount === 2 ? ' is-selected' : ''}"><input type="radio" name="quick-split-count" value="2" ${splitCount === 2 ? 'checked' : ''}><span>2人</span></label>
              </div></div>
        </div>
        <div id="quick-take-home-preview" class="qc-collapse${commissionPreview ? ' is-open' : ''}" aria-hidden="${!commissionPreview}"><div><small id="quick-commission-preview" role="status">${esc(commissionPreview)}</small></div></div>
        ${leases.length ? `<label class="quick-field quick-lease-picker"><span>账号 / 租期</span><select data-quick-lease>
          <option value="">不关联租号管理</option>
          ${leaseOptions}
        </select><small>${options.carryoverStart ? '已沿用该号上次剩余，有变动可直接改。' : selectedLease ? `已关联 ${esc(selectedLease.remark || selectedLease.loginAccount || '当前租号')}；${wholeLease ? '本单只记收入，号钱在还号时统一结。' : '号钱按本单计费方式结算。'}` : entryLeaseIds.length > 1 ? '这笔包含多个租号；请在各个使用记录里保留原关联。' : '打完补记时也可以选择这次实际租用的账号。'}</small></label>` : '<p class="quick-no-lease-hint">暂未登记租号 · 可直接记账</p>'}
        <div class="quick-more-entry-row">
          <button type="button" class="quick-more-entry${advanced.more ? ' is-open' : ''}" data-act="quick-toggle-detail" data-quick-detail="more" aria-expanded="${advanced.more}">
            <span>更多选项</span><small>· 其他支出 / 备注 / 换号</small>${optionalCount ? `<b aria-label="已填写 ${optionalCount} 项">${optionalCount}</b>` : ''}
          </button>
        </div>
        <div class="qc-collapse quick-more-menu${advanced.more ? ' is-open' : ''}" data-quick-detail-collapse="more" aria-hidden="${!advanced.more}">
          <div class="quick-detail-toggles" aria-label="可选记账内容">
            ${togglePill('expenses', Number(entry.otherExpenses) > 0 ? `其他支出 ${money(entry.otherExpenses)}` : '其他支出', advanced.expenses)}
            ${togglePill('note', entry.note ? '备注已填写' : '备注', advanced.note)}
            ${togglePill('details', detailSegmentCount > 1 || segmentDetailsHaveContent ? `换号 / 截图 ${detailSegmentCount}` : '换号 / 补截图', advanced.details)}
          </div>
        </div>
        <div class="qc-collapse${advanced.expenses ? ' is-open' : ''}" data-quick-detail-collapse="expenses" aria-hidden="${!advanced.expenses}">
          <div><label class="quick-field quick-advanced-field"><span>其他支出</span><input id="quick-other-expenses" data-quick-field="otherExpenses" type="number" step="0.01" min="0" value="${esc(entry.otherExpenses ?? 0)}"><small>默认 0；不是租号费的支出记在这里。</small></label></div>
        </div>
      </section>
      <section class="quick-form-section">
        <div class="quick-form-section-head quick-rental-section-head"><div><h3>租号费</h3>${mixedOverride ? '<p>实付按各段估价分摊；估价不齐或都为零时按段平分。本单只扣按单结的部分。</p>' : ''}${wholeLinked ? '<p>本单只记收入，号钱在还号时统一结。</p>' : ''}</div><div class="quick-rental-head-actions">${fillMethodControl}<span class="pill">${wholeLinked ? '还号统一结' : esc(modeLabel(mode))}</span></div></div>
        ${wholeLinked ? `<div class="quick-whole-lease-note"><span>本单只记收入，号钱在还号时统一结</span><button type="button" class="quick-detail-toggle${wholeCostOpen ? ' is-open' : ''}" data-act="quick-toggle-detail" data-quick-detail="whole-cost" aria-expanded="${wholeCostOpen}">记录本单消耗（可选）</button></div>` : ''}
        <div class="qc-collapse quick-single-cost${wholeCostOpen ? ' is-open' : ''}" data-quick-detail-collapse="whole-cost" aria-hidden="${!wholeCostOpen}">
          <div>
            ${billingChoiceCards({
              name:'quick-rental-mode',
              label:'本单租号计费方式',
              selected:selectedBillingKey,
              values:{coin:coinMode,asset:'asset',actual:'manual',none:'none'}
            })}
            ${legacyMode ? `<details class="quick-legacy-modes" open>
              <summary>查看旧版计费记录</summary>
              <div class="quick-mode-options">
                <label class="quick-mode-option is-selected"><input type="radio" name="quick-rental-mode" value="cash-items" checked><span><b>旧版截图核对</b><small>历史记录保留，不按新规则重算</small></span></label>
              </div>
            </details>` : ''}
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
            <div class="quick-mode-panel" data-quick-mode-panel="balance-manual" ${balanceManual ? '' : 'hidden'}>
              ${manualBalancePanel(entry, state, options)}
            </div>
            <div class="quick-mode-panel" data-quick-mode-panel="balance-items" ${balanceItems ? '' : 'hidden'}>
              ${balancePanel(entry)}
            </div>
            <div class="quick-mode-panel" data-quick-mode-panel="asset" ${mode === 'asset' ? '' : 'hidden'}>
              ${fillMethod === 'manual' ? manualAssetPanel(entry, options) : `<div class="quick-asset-summary">
                <div><span>截图估算</span><b id="quick-estimate-preview">${estimate == null ? '还没算好' : money(estimate)}</b></div>
                <div><span>账号数</span><b>${segments.length}</b></div>
                <div><span>当前采用</span><b id="quick-fee-status">${esc(feeStatus(entry))}</b></div>
              </div>
              <div class="quick-asset-tools"><button type="button" class="btn sm" data-act="quick-toggle-override">${overrideActive ? '恢复按截图估算' : '按实际支付修改'}</button><small>${overrideActive ? '当前使用实际支付金额' : '当前使用截图估算'}</small></div>
              <div id="quick-asset-issues" class="quick-asset-issues">${issueMarkup}</div>
              ${segments.length ? '' : '<p class="quick-mode-hint">这笔没有截图账号；可切换到“手填数字”，直接填写开始和结束总资产。</p>'}`}
            </div>
            <div class="quick-mode-panel" data-quick-mode-panel="cash-items" ${cash ? '' : 'hidden'}>
              <div class="quick-asset-summary quick-cash-summary">
                <div><span id="quick-cash-total-label">${cashLabels.total}</span><b id="quick-cash-total">${cashTotalsReady ? formatCoins(Math.abs(cashBreakdown.totalCoins)) : '还没填'}</b></div>
                <div><span id="quick-cash-cash-label">${cashLabels.cash}</span><b id="quick-cash-cash">${cashCashReady ? formatCoins(Math.abs(cashBreakdown.cashCoins)) : waitingBalance ? CALC_AFTER_BALANCE : '还没填'}</b></div>
                <div><span id="quick-cash-item-label">${cashLabels.item}</span><b id="quick-cash-item">${cashItemReady ? formatCoins(Math.abs(cashBreakdown.itemCoins)) : waitingBalance ? CALC_AFTER_BALANCE : '还没填'}</b></div>
                <div><span>合计费用</span><b id="quick-cash-fee">${overrideActive ? '按实际支付' : cashFeeReady ? money(cashBreakdown.totalFee) : waitingBalance ? CALC_AFTER_BALANCE : cashDataReady ? '需要补费用' : '还没填'}</b></div>
              </div>
              <p class="quick-mode-hint">这是旧版截图核对，历史记录保持原金额和确认时间。新记录请使用“纯币”。</p>
              <div class="quick-asset-tools"><button type="button" class="btn sm" data-act="quick-toggle-override">${overrideActive ? '恢复按截图估算' : '按实际支付修改'}</button><small>${overrideActive ? '当前使用实际支付金额' : '当前使用截图估算'}</small></div>
              <p class="quick-cash-warning" id="quick-cash-warning" ${cashWarningText && !overrideActive ? '' : 'hidden'}>${esc(cashWarningText || '本次资产有增加，无法仅凭截图估算租号费；请填写实际租号费，确无费用请填 0')}</p>
              <div id="quick-cash-issues" class="quick-asset-issues">${issueMarkup}</div>
              ${segments.length ? '' : '<p class="quick-mode-hint">这笔没有截图账号段；可切换为“实付”，或关闭窗口后开始截图。</p>'}
            </div>
          </div>
        </div>
      </section>
      <div class="qc-collapse${advanced.details ? ' is-open' : ''}" data-quick-detail-collapse="details" aria-hidden="${!advanced.details}">
        <div>
          ${manualNumeric ? '' : segments.length ? `<section class="quick-form-section quick-detail-section" data-quick-segment-wrap ${mode === 'none' ? 'hidden' : ''}>
            <div class="quick-form-section-head"><div><h3>截图与换号明细</h3><p>缩略图只用于预览；点开后可查看大图和清晰局部。</p></div><span class="pill">${segments.length} 个账号段</span></div>
            ${segmentDetails(entry)}
            <p class="quick-shot-edit-note">删除图片${segments.length > 1 ? '、删除本次用号' : ''}或重拍后，点底部按钮统一保存。</p>
          </section>` : `<section class="quick-form-section quick-detail-section"><div class="quick-empty-detail"><b>这笔还没有换号段或截图</b><p>先保存或关闭窗口，再从工作台按截图快捷键开始下一个号。</p></div></section>`}
        </div>
      </div>
      <div class="qc-collapse${advanced.note ? ' is-open' : ''}" data-quick-detail-collapse="note" aria-hidden="${!advanced.note}">
        <div><details class="quick-note-details"><summary>备注</summary><label class="quick-field"><textarea id="quick-note" maxlength="500" placeholder="例如：今天三个号一起收工">${esc(entry.note || '')}</textarea></label></details></div>
      </div>
    </div>`;
  }

  return { home, entryModal, footerState, quickCommissionText, billingChoiceCards, hasConsumptionData, retakeBanner, parseAsset, formatAsset, formatCoins, unitMoney, cashDeltaLabels, modeLabel, statusLabel, setRecentFilter, setCaptureFeedback, assetIssues, feeStatus, feeHelpText, cashBreakdownMarkup, balanceChangesMarkup, balancePanel, manualBalancePanel, amountHelpMarkup, manualCalculationText, assetManualCalculation, isBalanceMode, isManualBalanceMode, isShotBalanceMode, cashConfirmState, friendlyIssue, displaySegmentIssues, endCashUnread, cashNeedsManualFee, activeLinearLeases, startLinearModal, swapLinearModal, finishLinearModal, END_CASH_HINT, CALC_AFTER_BALANCE };
})();
