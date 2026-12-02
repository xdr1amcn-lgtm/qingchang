/* 设置页渲染与页签草稿；只维护界面状态，数据读写仍由 app.js 的现有 IPC 调用。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.QingchangSettingsPage = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  const domain = typeof qingchangDomain !== 'undefined' ? qingchangDomain : (typeof require === 'function' ? require('./domain.js') : null);
  const shortcutModel = typeof QingchangShortcutModel !== 'undefined' ? QingchangShortcutModel : (typeof require === 'function' ? require('./shortcut-model.js') : null);
  const douyinLive = typeof QingchangDouyinLiveModel !== 'undefined' ? QingchangDouyinLiveModel : (typeof require === 'function' ? require('./douyin-live-model.js') : null);
  const updateUi = typeof QingchangUpdateUi !== 'undefined' ? QingchangUpdateUi : (typeof require === 'function' ? require('./update-ui-model.js') : null);
  const TABS = [
    { key: 'general', label: '通用' },
    { key: 'shortcuts', label: '快捷键' },
    { key: 'accounting', label: '记账' },
    { key: 'data', label: '数据与备份' },
    { key: 'privacy', label: '隐私与关于' }
  ];
  const SHORTCUT_ROWS = [
    ['recordToggle', '开始 / 结束录屏'],
    ['quickStart', '开始总资产'],
    ['quickCashStart', '开始哈夫币'],
    ['quickEnd', '结束总资产'],
    ['quickCashEnd', '结束哈夫币'],
    ['session', '开播 / 下播计时'],
    ['marker', '精彩标记'],
    ['monitorToggle', '显示 / 隐藏监测条']
  ];
  const drafts = { general: null, shortcuts: null, accounting: null };
  const statuses = { general: null, shortcuts: null, accounting: null };
  let activeTab = 'general';
  let streamerGroupOpen = false;

  const text = value => String(value ?? '');
  const esc = (value = '') => text(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const shortcutLabel = value => shortcutModel ? shortcutModel.formatKey(value) : text(value || '未设置').replace(/CommandOrControl/g, 'Ctrl').replace(/Control/g, 'Ctrl');
  const consentTime = value => {
    if (!value) return '未记录';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('zh-CN', { hour12: false });
  };
  function tabsFor(role) {
    return TABS;
  }
  function effectiveTab(tab, role) {
    const allowed = tabsFor(role).map(item => item.key);
    return allowed.includes(tab) ? tab : 'general';
  }
  function ratioPreview(raw) {
    const value = text(raw).trim();
    if (!value) return '填写后显示：1 元兑换多少哈夫币';
    if (!domain) return '';
    try {
      return domain.ratioStandardText(domain.ratioFromWan(value));
    } catch (error) {
      return error.message;
    }
  }
  function duplicateShortcutActions(values = {}) {
    const firstAction = new Map();
    const duplicates = new Set();
    for (const [action, key] of Object.entries(values)) {
      if (!key) continue;
      if (firstAction.has(key)) {
        duplicates.add(firstAction.get(key));
        duplicates.add(action);
      } else {
        firstAction.set(key, action);
      }
    }
    return [...duplicates];
  }
  function statusMarkup(group) {
    const status = statuses[group];
    return `<span class="settings-status${status ? ` is-${status.tone}` : ''}" data-settings-status="${group}" role="status">${esc(status?.text || '')}</span>`;
  }
  function fileSize(bytes) {
    const value = Math.max(0, Number(bytes) || 0);
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(value < 10 * 1024 ? 1 : 0)} KB`;
    if (value < 1024 ** 3) return `${(value / 1024 / 1024).toFixed(value < 10 * 1024 * 1024 ? 1 : 0)} MB`;
    return `${(value / 1024 ** 3).toFixed(1)} GB`;
  }
  function paintStatus(group) {
    if (typeof document === 'undefined') return;
    const node = document.querySelector(`[data-settings-status="${group}"]`);
    if (!node) return;
    const status = statuses[group];
    node.textContent = status?.text || '';
    node.className = `settings-status${status ? ` is-${status.tone}` : ''}`;
  }
  function updateRatioPreview(raw) {
    if (typeof document === 'undefined') return;
    const node = document.querySelector('#quick-ratio-preview');
    if (!node) return;
    const message = ratioPreview(raw);
    node.textContent = message;
    node.classList.toggle('is-error', /请输入有效比例|无效/.test(message));
  }
  function capture(rootNode) {
    if (typeof document === 'undefined') return;
    const root = rootNode?.querySelector?.('[data-settings-root]') || document.querySelector('[data-settings-root]');
    if (!root) return;
    const tab = root.dataset.settingsTab;
    const byId = id => document.getElementById(id);
    if (tab === 'general') {
      const behavior = byId('close-behavior');
      const sound = byId('quick-shortcut-sound');
      const roomUrl = byId('douyin-room-url');
      const captureEnabled = byId('douyin-capture-enabled');
      if (behavior || sound || roomUrl || captureEnabled) drafts.general = {
        closeBehavior: behavior?.value || 'ask',
        shortcutSound: sound ? sound.checked : true,
        roomUrl: roomUrl?.value ?? '',
        captureEnabled: captureEnabled ? captureEnabled.checked : false
      };
    }
    if (tab === 'accounting') {
      const ratio = byId('quick-default-ratio');
      const mode = byId('quick-default-mode');
      const suitPrice = byId('quick-default-suit-price');
      const suitUnit = byId('quick-default-suit-unit');
      const helmetPrice = byId('quick-default-helmet-price');
      const helmetUnit = byId('quick-default-helmet-unit');
      const armorPrice = byId('quick-default-armor-price');
      const armorUnit = byId('quick-default-armor-unit');
      const ammoPrice = byId('quick-default-ammo-price');
      const ammoUnit = byId('quick-default-ammo-unit');
      const suitBillingMode = byId('quick-default-suit-mode');
      const rentalSettlementMode = byId('quick-default-rental-settlement');
      if (ratio || mode || suitPrice || ammoPrice) drafts.accounting = {
        goal: byId('quick-default-goal')?.value ?? '',
        ratio: ratio?.value ?? '',
        mode: mode?.value || 'none',
        suitPrice: suitPrice?.value ?? '',
        suitUnit: suitUnit?.value ?? '',
        helmetPrice: helmetPrice?.value ?? '',
        helmetUnit: helmetUnit?.value ?? '',
        armorPrice: armorPrice?.value ?? '',
        armorUnit: armorUnit?.value ?? '',
        ammoPrice: ammoPrice?.value ?? '',
        ammoUnit: ammoUnit?.value ?? '',
        suitBillingMode: suitBillingMode?.value || 'suit',
        rentalSettlementMode: rentalSettlementMode?.value || 'per-order',
        defaultCommissionRate: byId('quick-default-commission')?.value ?? '',
        defaultSplitCount: document.querySelector('input[name="quick-default-split"]:checked')?.value || '1'
      };
    }
  }
  function setTab(tab, role) {
    capture();
    activeTab = effectiveTab(tab, role);
  }
  function ensureRole(role) {
    activeTab = effectiveTab(activeTab, role);
  }
  function markSaved(group, message = '已保存') {
    drafts[group] = null;
    statuses[group] = { text: message, tone: 'ok' };
    paintStatus(group);
  }
  function markError(group, message) {
    statuses[group] = { text: message || '保存失败，请重试', tone: 'error' };
    paintStatus(group);
  }
  function invalidate(group) {
    drafts[group] = null;
    statuses[group] = null;
  }
  function draftFor(group, state, ctx) {
    if (drafts[group]) return drafts[group];
    const shortcuts = { ...(state.settings?.shortcuts || {}) };
    if (group === 'general') {
      const streamReview = douyinLive ? douyinLive.normalizeSettings(state.settings?.streamReview) : (state.settings?.streamReview || {});
      return {
        closeBehavior: ctx.closePreferenceMode === 'tray' ? 'tray' : 'ask',
        shortcutSound: state.settings?.quick?.shortcutSound !== false,
        roomUrl: streamReview.roomUrl || '',
        captureEnabled: streamReview.captureEnabled === true
      };
    }
    if (group === 'shortcuts') return shortcuts;
    const quick = state.settings?.quick || {};
    const billingOption = quick.defaultBillingOption
      || (quick.defaultBillingMode === 'none' ? 'none'
        : quick.defaultBillingMode === 'asset' ? 'asset'
          : ['cash-items', 'balance-items'].includes(quick.defaultBillingMode) ? 'coin'
            : ['manual', 'balance-manual'].includes(quick.defaultBillingMode) ? 'actual'
              : 'unset');
    const fillMethod = quick.defaultFillMethod
      || (quick.defaultBillingMode === 'balance-manual' ? 'manual' : 'screenshot');
    return {
      goal: Number(state.settings?.goal) || 0,
      ratio: domain ? domain.ratioToWan(quick.defaultCoinPerYuan) : '',
      mode: billingOption,
      fillMethod: ['screenshot', 'manual'].includes(fillMethod) ? fillMethod : 'manual',
      suitPrice: quick.defaultSuitPrice ?? '',
      suitUnit: quick.defaultSuitPriceUnit || '',
      helmetPrice: quick.defaultHelmetPrice ?? '',
      helmetUnit: quick.defaultHelmetPriceUnit || '',
      armorPrice: quick.defaultArmorPrice ?? '',
      armorUnit: quick.defaultArmorPriceUnit || '',
      ammoPrice: quick.defaultAmmoPrice ?? '',
      ammoUnit: quick.defaultAmmoPriceUnit || '',
      suitBillingMode: quick.defaultSuitBillingMode === 'split' ? 'split' : 'suit',
      rentalSettlementMode: quick.defaultRentalSettlementMode === 'whole' ? 'whole' : 'per-order',
      defaultCommissionRate: domain?.normalizeCommissionRate(quick.defaultCommissionRate) ?? 0,
      defaultSplitCount: domain?.normalizeSplitCount(quick.defaultSplitCount) ?? 1
    };
  }
  function shortcutStatus(action, key, ctx) {
    const item = ctx.shortcutState?.[action];
    if (!key) return { text: '未设置', tone: 'muted' };
    if (!item) return { text: '正在检查', tone: 'warn' };
    return item.ok === true ? { text: '可用', tone: 'ok' } : { text: item.message || '现在没生效，请重新启用', tone: 'warn' };
  }
  function scopeControl(action, current, ctx) {
    if (!current) return '';
    const gameOnly = ctx.shortcutScopes?.[action] === 'game';
    return `<label class="settings-shortcut-scope-inline" title="开启后，只有三角洲行动在前台时才触发">
      <input type="checkbox" data-shortcut-scope="${action}" ${gameOnly ? 'checked' : ''}><span>仅游戏前台</span>
    </label>`;
  }
  function binderMarkup(binder, current) {
    if (!binder) return '';
    if (binder.phase === 'capturing') {
      return `<div class="settings-shortcut-binder is-capturing" role="status">
        <div class="settings-shortcut-capture-live"><i aria-hidden="true"></i><div><b>请按一个键、组合键或鼠标键</b><span>轻场正在识别按键，旧快捷键先暂停。</span></div></div>
        <small>按 <kbd>Esc</kbd> 取消</small>
      </div>`;
    }
    const candidate = binder.display || shortcutLabel(binder.key);
    const scopeCheckbox = `<label class="settings-shortcut-scope"><input type="checkbox" data-shortcut-binder-scope ${binder.gameOnly ? 'checked' : ''}><span><b>仅游戏在前台时生效</b><small>不勾选时，在桌面和轻场里也会触发。</small></span></label>`;
    const danger = binder.dangerous
      ? '<p class="settings-shortcut-risk">这个键在普通操作中容易反复触发。建议只在游戏前台生效，或换一个组合键。</p>'
      : '';
    const conflict = binder.conflict
      ? `<p class="settings-shortcut-conflict">「${esc(binder.conflict.label || '其他动作')}」已经绑定了 ${esc(candidate)}。保存后会从那一项解绑，再绑定到这里。</p>`
      : '';
    const blocked = binder.compatibility?.level === 'blocked';
    const gameWarning = binder.compatibility?.level === 'warn'
      ? `<p class="settings-shortcut-risk">${esc(binder.compatibility.reason)}</p>`
      : '';
    const blockedWarning = blocked
      ? `<p class="settings-shortcut-conflict">${esc(binder.compatibility.reason)}</p>`
      : '';
    const saveLabel = blocked ? '这个键不能保存' : binder.conflict ? '确认换绑并保存' : '保存绑定';
    return `<div class="settings-shortcut-binder" role="group" aria-label="确认快捷键绑定">
      <div class="settings-shortcut-candidate"><span>识别到</span><strong>${esc(candidate)}</strong><small>${binder.phase === 'saving' ? '正在保存…' : '键盘、组合键和鼠标键都能绑定；保存后生效。'}</small></div>
      ${scopeCheckbox}${blockedWarning}${gameWarning}${danger}${conflict}
      ${binder.error ? `<p class="settings-shortcut-conflict">${esc(binder.error)}</p>` : ''}
      <div class="settings-shortcut-binder-actions">
        <button class="btn primary sm" type="button" data-act="shortcut-bind-save" ${binder.phase === 'saving' || blocked ? 'disabled' : ''}>${saveLabel}</button>
        ${current ? '<button class="btn sm" type="button" data-act="shortcut-unbind">解绑</button>' : ''}
        <button class="btn sm" type="button" data-act="shortcut-capture-cancel">取消</button>
      </div>
    </div>`;
  }
  function shortcutRow(action, label, draft, ctx) {
    const current = draft[action] || '';
    const status = shortcutStatus(action, current, ctx);
    const active = ctx.shortcutBinder?.action === action;
    const badge = shortcutModel?.badgeMarkup?.(current, { link: false }) || esc(shortcutLabel(current));
    const display = active && ctx.shortcutBinder.phase === 'capturing'
      ? '<span class="qc-hotkey-badge is-missing"><span>请按键盘或鼠标…</span></span>'
      : badge;
    return `<div class="settings-shortcut-row${active ? ' is-active' : ''}" data-shortcut-row="${action}">
      <div class="settings-shortcut-action"><span>${esc(label)}</span>${scopeControl(action, current, ctx)}</div>
      <button class="settings-shortcut-key" type="button" data-act="shortcut-capture" data-action="${action}" aria-label="设置${esc(label)}按键">${display}</button>
      <em class="settings-shortcut-state is-${status.tone}">${esc(status.text)}</em>
      ${active ? binderMarkup(ctx.shortcutBinder, current) : ''}
    </div>`;
  }
  function shortcutTable(actions, draft, ctx) {
    const rows = SHORTCUT_ROWS.filter(([action]) => actions.includes(action));
    return `<div class="settings-shortcut-table" role="table" aria-label="快捷键">
      <div class="settings-shortcut-row is-head" role="row"><span>动作</span><span>当前按键</span><span>是否可用</span></div>
      ${rows.map(([action, label]) => shortcutRow(action, label, draft, ctx)).join('')}
    </div>`;
  }
  function generalPanel(state, ctx, draft) {
    const tray = ctx.appInfo?.trayAvailable !== false;
    const mode = tray ? draft.closeBehavior : 'ask';
    const room = douyinLive ? douyinLive.normalizeRoom(draft.roomUrl) : { ok: false, roomId: '' };
    const captureStatus = douyinLive ? douyinLive.statusLabel(ctx.douyinCaptureStatus, { captureEnabled: draft.captureEnabled, roomId: room.roomId }) : '';
    const displayCompat = ctx.displayCompatStatus?.disableHardwareAcceleration === true;
    return `<section class="settings-section" aria-labelledby="settings-general-title">
      <div class="settings-section-head"><h2 id="settings-general-title">窗口与提示</h2><p>关闭方式和快捷键反馈，保存后立即生效。</p></div>
      <div class="settings-row">
        <div class="settings-row-copy"><b>关闭窗口时</b><span>选择“后台运行”后，轻场从窗口隐藏，快捷键、计时和正在进行的录制继续工作。</span></div>
        <div class="settings-row-control"><select id="close-behavior" aria-label="关闭窗口时" ${tray ? '' : 'disabled'}>
          <option value="ask" ${mode !== 'tray' ? 'selected' : ''}>每次询问</option>
          <option value="tray" ${mode === 'tray' ? 'selected' : ''}>后台运行</option>
        </select></div>
      </div>
      ${tray ? '' : '<p class="settings-inline-note is-warn">系统托盘不可用，不能放到后台。关闭轻场时可以选择返回或退出软件。</p>'}
      <div class="settings-row">
        <div class="settings-row-copy"><b>快捷键提示音</b><span>截图和标记后响一声，不会把游戏切到后台。</span></div>
        <div class="settings-row-control"><label class="settings-switch"><input id="quick-shortcut-sound" type="checkbox" ${draft.shortcutSound !== false ? 'checked' : ''}><span class="settings-switch-track" aria-hidden="true"></span><span class="settings-switch-text">${draft.shortcutSound !== false ? '开启' : '关闭'}</span></label></div>
      </div>
      <div class="settings-row">
        <div class="settings-row-copy"><b>兼容显示模式（修复显卡滤镜导致的画面爆色或偏色）</b><span>仅在开启显卡游戏滤镜后轻场界面发蓝、发绿或爆色时开启，重启轻场生效；不影响录屏和导出速度。</span></div>
        <div class="settings-row-control"><label class="settings-switch"><input id="display-compat" type="checkbox" data-display-compat ${displayCompat ? 'checked' : ''}><span class="settings-switch-track" aria-hidden="true"></span><span class="settings-switch-text">${displayCompat ? '开启' : '关闭'}</span></label></div>
      </div>
      ${ctx.displayCompatStatus?.restartRequired ? '<p class="settings-inline-note" data-display-compat-restart>设置已保存，重新打开轻场后生效。</p>' : ''}
      <details class="settings-details"><summary>后台运行会发生什么</summary><p>选“每次询问”时，点右上角 × 会先问你要后台运行还是退出。选“后台运行”后，× 会直接隐藏窗口；快捷键、计时和录制仍会工作，但已经关闭的功能不会自己打开。</p><p>快捷键提示音只在这台电脑播放。请进游戏按一下试试；没反应就换个键。</p></details>
    </section>
    <section class="settings-section settings-section-last" aria-labelledby="settings-stream-review-title">
      <div class="settings-section-head"><h2 id="settings-stream-review-title">直播复盘</h2><p>开播后在后台记录弹幕和在线人数，下播后可以按时间对照录像。</p></div>
      <div class="settings-row">
        <div class="settings-row-copy"><b>我的抖音直播间地址</b><span>粘贴 live.douyin.com 开头的链接即可，链接后面的分享参数可以保留。</span></div>
        <div class="settings-row-control settings-stream-room-control">
          <input id="douyin-room-url" type="url" value="${esc(draft.roomUrl)}" placeholder="https://live.douyin.com/..." aria-describedby="douyin-room-result">
          <small id="douyin-room-result" class="settings-field-result${draft.roomUrl && !room.ok ? ' is-error' : ''}">${draft.roomUrl ? room.ok ? `直播间号 ${esc(room.roomId)}` : '没认出直播间号，请粘贴 live.douyin.com 开头的链接' : '填写后自动识别直播间号'}</small>
        </div>
      </div>
      <div class="settings-row">
        <div class="settings-row-copy"><b>开播时记录弹幕和人数</b><span>只读取直播间公开显示的内容，不登录、不发弹幕，也不会上传。</span></div>
        <div class="settings-row-control"><label class="settings-switch"><input id="douyin-capture-enabled" type="checkbox" ${draft.captureEnabled ? 'checked' : ''}><span class="settings-switch-track" aria-hidden="true"></span><span class="settings-switch-text">${draft.captureEnabled ? '开启' : '关闭'}</span></label></div>
      </div>
      <p class="settings-inline-note${ctx.douyinCaptureStatus?.state==='reconnecting' ? ' is-warn' : ''}" data-douyin-capture-status>${esc(captureStatus)}</p>
      <details class="settings-details"><summary>记录哪些内容</summary><p>每场会在数据目录的 stream-reviews 文件夹里保存弹幕时间、昵称、内容和在线人数，不保存用户 ID、截图或原始画面，也不上传到服务器。下播后会清掉抖音网页缓存。</p></details>
      <div class="settings-actions"><button class="btn primary" type="button" data-act="save-general-settings">保存设置</button>${statusMarkup('general')}</div>
    </section>`;
  }
  function shortcutPanel(state, ctx, draft) {
    const role = state.role === '打手' ? '打手' : '主播';
    const quick = ['quickStart', 'quickCashStart', 'quickEnd', 'quickCashEnd'];
    const control = ['session', 'marker'];
    const recordingSection = `<section class="settings-section" aria-labelledby="settings-recording-shortcuts-title">
      <div class="settings-section-head"><h2 id="settings-recording-shortcuts-title">对局录屏</h2><p>同一个键负责开始和结束录制。和其他功能重复时，保存前会告诉你是哪一项。</p></div>
      ${shortcutTable(['recordToggle'], draft, ctx)}
    </section>`;
    const quickSection = `<section class="settings-section" aria-labelledby="settings-quick-shortcuts-title">
      <div class="settings-section-head"><h2 id="settings-quick-shortcuts-title">截图记账</h2><p>${role === '打手' ? '陪玩先看这四项；总资产和哈夫币分开截图，收工后配对核对。' : '直播中也可以截图留证；截图动作与直播控制一起检查冲突。'}</p></div>
      ${shortcutTable(quick, draft, ctx)}
      <details class="settings-details"><summary>全屏切换黑屏一下是游戏本身表现</summary><p>截图和切回桌面时黑屏一下是游戏全屏模式在切换画面，不是轻场改了显示设置。截图仍会尽量读取游戏所在的整块屏幕。</p></details>
    </section>`;
    const controlSection = `<section class="settings-section" aria-labelledby="settings-stream-shortcuts-title">
      <div class="settings-section-head"><h2 id="settings-stream-shortcuts-title">直播计时与精彩标记</h2><p>只记录开播计时和精彩标记，不向游戏发送按键。</p></div>
      ${shortcutTable(control, draft, ctx)}
    </section>`;
    const streamerDetails = `<details class="settings-details settings-shortcut-group" id="settings-streamer-shortcuts" ${streamerGroupOpen ? 'open' : ''}>
      <summary>主播计时与精彩标记</summary>
      <p>这几个键主要在直播时用。同一个键只能设给一个功能。</p>
      ${shortcutTable(control, draft, ctx)}
    </details>`;
    const monitorSection = `<section class="settings-section" aria-labelledby="settings-monitor-shortcuts-title">
      <div class="settings-section-head"><h2 id="settings-monitor-shortcuts-title">监测条</h2><p>显示或隐藏游戏运行监测悬浮条；与录屏和截图共用同一套按键绑定。</p></div>
      ${shortcutTable(['monitorToggle'], draft, ctx)}
    </section>`;
    const healthNotice = ctx.shortcutHealth?.state === 'game-no-input'
      ? '<section class="settings-section settings-section-last"><div class="notice warn">游戏里的快捷键没生效，请用管理员身份打开轻场。</div></section>'
      : '';
    return `${recordingSection}${quickSection}${role === '打手' ? streamerDetails : controlSection}${monitorSection}
      <section class="settings-section settings-section-last">
        <div class="settings-shortcut-guidance"><b>键盘和鼠标都可以绑定</b><p>推荐使用 F6 到 F11。如果你在游戏里给这个键绑过功能，请换一个。</p><p>点击“未设置”或已有按键后，直接按一下键盘、组合键或鼠标左键、右键、中键、侧键。轻场只监听已绑定的按键，不会拦截游戏原本的键鼠操作；长按只触发一次。</p><p>鼠标左键、右键和常用单键可能在普通操作中反复误触。可以给每项单独开启“仅游戏前台”，只有三角洲行动在前台时才触发。</p></div>
        <p class="settings-note">按下的键要先保存才会生效。和别人重复时，会告诉你是哪一项；确认换绑后，旧动作会解绑。改键期间旧快捷键暂停。</p>
        <div class="settings-actions"><button class="btn" type="button" data-act="retry-shortcuts">重新启用快捷键</button>${statusMarkup('shortcuts')}</div>
      </section>${healthNotice}`;
  }
  function accountingPanel(state, ctx, draft) {
    return `<section class="settings-section" aria-labelledby="settings-accounting-title">
      <div class="settings-section-head"><h2 id="settings-accounting-title">默认计费、比例与单价</h2><p>只影响后续新记录，不改变历史账目。</p></div>
      <div class="settings-row">
        <div class="settings-row-copy"><b>每日净赚目标</b><span>与陪玩工作台共用同一个目标；修改后两处同步。</span></div>
        <div class="settings-row-control"><input id="quick-default-goal" type="number" min="0" step="10" value="${esc(draft.goal)}" aria-label="每日净赚目标"></div>
      </div>
      <div class="settings-row">
        <div class="settings-row-copy"><b>默认计费方式</b><span>新建快速记账时预选；仍可在每笔记录里改成本次实际方式。</span></div>
        <div class="settings-row-control"><select id="quick-default-mode" aria-label="默认计费方式">
          <option value="unset" ${draft.mode === 'unset' ? 'selected' : ''}>请选择默认计费方式</option>
          <option value="none" ${draft.mode === 'none' ? 'selected' : ''}>不计租号费</option>
          <option value="asset" ${draft.mode === 'asset' ? 'selected' : ''}>按总资产算</option>
          <option value="coin" ${draft.mode === 'coin' ? 'selected' : ''}>按纯币算</option>
          <option value="actual" ${draft.mode === 'actual' ? 'selected' : ''}>直接填实付金额</option>
        </select></div>
      </div>
      <div class="settings-row" id="quick-default-fill-row">
        <div class="settings-row-copy"><b>纯币数字怎么填</b><span>“截图”和“手填”是录数方式，不是两种号钱算法。</span></div>
        <div class="settings-row-control"><select id="quick-default-fill" aria-label="纯币数字填写方式">
          <option value="screenshot" ${draft.fillMethod === 'screenshot' ? 'selected' : ''}>截图识别</option>
          <option value="manual" ${draft.fillMethod === 'manual' ? 'selected' : ''}>手填数字</option>
        </select></div>
      </div>
      <div class="settings-row">
        <div class="settings-row-copy"><b>默认兑换比例</b><span>填“万”的数值，例如 45 表示 1 元兑换 45 万哈夫币。</span></div>
        <div class="settings-row-control"><input id="quick-default-ratio" type="number" min="0" step="any" value="${esc(draft.ratio)}" placeholder="例如 45" aria-describedby="quick-ratio-preview"></div>
      </div>
      <p class="settings-ratio-preview" id="quick-ratio-preview">${esc(ratioPreview(draft.ratio))}</p>
      <div class="settings-row">
        <div class="settings-row-copy"><b>默认俱乐部抽成（%）</b><span>新建快记和跟踪单自动带入；私单可改成 0，单笔仍可随时调整。</span></div>
        <div class="settings-row-control"><input id="quick-default-commission" type="number" min="0" max="100" step="0.1" value="${esc(draft.defaultCommissionRate)}" placeholder="0" aria-label="默认俱乐部抽成百分比"></div>
      </div>
      <div class="settings-row">
        <div class="settings-row-copy"><b>默认收入归属</b><span>只决定本人收入是否按两人平分；不会改变订单填写的整单总收入。</span></div>
        <div class="settings-row-control"><div class="qc-segment settings-split-segment" role="radiogroup" aria-label="默认收入归属">
          <label class="qc-segment-option${draft.defaultSplitCount === 1 ? ' is-selected' : ''}"><input id="quick-default-split-1" type="radio" name="quick-default-split" value="1" ${draft.defaultSplitCount === 1 ? 'checked' : ''}><span>1人独享</span></label>
          <label class="qc-segment-option${draft.defaultSplitCount === 2 ? ' is-selected' : ''}"><input id="quick-default-split-2" type="radio" name="quick-default-split" value="2" ${draft.defaultSplitCount === 2 ? 'checked' : ''}><span>2人平分</span></label>
        </div></div>
      </div>
      <div class="settings-row">
        <div class="settings-row-copy"><b>六套单价（每套）</b><span>一套头甲算一套；一顶头和一件甲不要算成两套。未设置请保持为空。</span></div>
        <div class="settings-row-control settings-price-control">
          <input id="quick-default-suit-price" type="number" min="0" step="any" value="${esc(draft.suitPrice)}" placeholder="留空表示未设置" aria-label="六套单价">
          <select id="quick-default-suit-unit" aria-label="六套单价单位">
            <option value="" ${draft.suitUnit === '' ? 'selected' : ''}>选单位</option>
            <option value="cny" ${draft.suitUnit === 'cny' ? 'selected' : ''}>元</option>
            <option value="game" ${draft.suitUnit === 'game' ? 'selected' : ''}>哈夫币</option>
          </select>
        </div>
      </div>
      <div class="settings-row">
        <div class="settings-row-copy"><b>六头单价（每顶）</b><span>只有选择“六头、六甲分开算”时使用；旧套价不会自动拆成头价和甲价。</span></div>
        <div class="settings-row-control settings-price-control">
          <input id="quick-default-helmet-price" type="number" min="0" step="any" value="${esc(draft.helmetPrice)}" placeholder="留空表示未设置" aria-label="六头单价">
          <select id="quick-default-helmet-unit" aria-label="六头单价单位">
            <option value="" ${draft.helmetUnit === '' ? 'selected' : ''}>选单位</option>
            <option value="cny" ${draft.helmetUnit === 'cny' ? 'selected' : ''}>元</option>
            <option value="game" ${draft.helmetUnit === 'game' ? 'selected' : ''}>哈夫币</option>
          </select>
        </div>
      </div>
      <div class="settings-row">
        <div class="settings-row-copy"><b>六甲单价（每件）</b><span>选择分开算时，六头和六甲各按本次数量计算，不会和六套同时叠加。</span></div>
        <div class="settings-row-control settings-price-control">
          <input id="quick-default-armor-price" type="number" min="0" step="any" value="${esc(draft.armorPrice)}" placeholder="留空表示未设置" aria-label="六甲单价">
          <select id="quick-default-armor-unit" aria-label="六甲单价单位">
            <option value="" ${draft.armorUnit === '' ? 'selected' : ''}>选单位</option>
            <option value="cny" ${draft.armorUnit === 'cny' ? 'selected' : ''}>元</option>
            <option value="game" ${draft.armorUnit === 'game' ? 'selected' : ''}>哈夫币</option>
          </select>
        </div>
      </div>
      <div class="settings-row">
        <div class="settings-row-copy"><b>AW子弹单价（每发）</b><span>按每发填写；单价为哈夫币时，会按本账号段的兑换比例折算成元。</span></div>
        <div class="settings-row-control settings-price-control">
          <input id="quick-default-ammo-price" type="number" min="0" step="any" value="${esc(draft.ammoPrice)}" placeholder="留空表示未设置" aria-label="AW子弹单价">
          <select id="quick-default-ammo-unit" aria-label="AW子弹单价单位">
            <option value="" ${draft.ammoUnit === '' ? 'selected' : ''}>选单位</option>
            <option value="cny" ${draft.ammoUnit === 'cny' ? 'selected' : ''}>元</option>
            <option value="game" ${draft.ammoUnit === 'game' ? 'selected' : ''}>哈夫币</option>
          </select>
        </div>
      </div>
      <div class="settings-row">
        <div class="settings-row-copy"><b>头甲默认算法</b><span>只预选新记录；切换后只算当前选择，不会把按套和按六头＋六甲同时相加。</span></div>
        <div class="settings-row-control"><select id="quick-default-suit-mode" aria-label="头甲默认算法">
          <option value="suit" ${draft.suitBillingMode === 'suit' ? 'selected' : ''}>按六套计费</option>
          <option value="split" ${draft.suitBillingMode === 'split' ? 'selected' : ''}>六头、六甲分开计费</option>
        </select></div>
      </div>
      <div class="settings-row">
        <div class="settings-row-copy"><b>新建租号默认结算方式</b><span>按单结在订单里结；还号统一结在归还这次租用一次结清。已有租期不被静默改写。</span></div>
        <div class="settings-row-control"><select id="quick-default-rental-settlement" aria-label="新建租号默认结算方式">
          <option value="per-order" ${draft.rentalSettlementMode === 'per-order' ? 'selected' : ''}>按单结</option>
          <option value="whole" ${draft.rentalSettlementMode === 'whole' ? 'selected' : ''}>还号统一结</option>
        </select></div>
      </div>
      <details class="settings-details"><summary>了解详情</summary><p>新版号钱只有四种计法：不计租号费、按总资产算、按纯币算、直接填实付金额。选“按纯币算”后，再决定用截图识别还是手填数字。</p><p>按纯币算时，头甲、子弹和附加费收在“商行另收的装备和费用”里，默认收起；只有双方明确另收时才填。旧账保留保存时的原计费关系。</p><p>这些只是新记录的默认值。修改后不会重算历史记录。</p></details>
      <div class="settings-actions"><button class="btn primary" type="button" data-act="save-quick-settings">保存记账设置</button>${statusMarkup('accounting')}</div>
    </section>`;
  }
  function dataPanel(state, ctx) {
    const info = ctx.appInfo || {};
    const pathValue = info.dataPath || '读取中';
    const isolated = info.dataIsolated === true;
    const trialImport = info.trialLedgerImport || {};
    const trialImportAvailable = trialImport.available === true;
    const trialLedgerExists = trialImport.trialLedgerExists === true;
    const formalLedgerExists = trialImport.targetLedgerExists === true;
    const bothLedgersExist = trialLedgerExists && formalLedgerExists;
    const lastTrialImport = trialImport.lastImport?.importedAt
      ? `上次导入：${consentTime(trialImport.lastImport.importedAt)}。`
      : '';
    const trialImportState = trialImport.sameDirectory
      ? '当前正在使用这份 0.15 试用账本，不需要导入自身。'
      : trialLedgerExists
        ? bothLedgersExist
          ? '正式账本和 0.15 试用版账本同时存在。轻场会保留正式账本，不会自动覆盖。'
          : '已检测到 0.15 试用版账本，可以手动导入当前账本。'
        : '当前没有检测到 0.15 试用版账本，正式账本不会被自动覆盖。';
    const storage = ctx.storage || {};
    const folders = storage.folders || {};
    const recordings = storage.recordings || { count: 0, bytes: 0, locations: [] };
    const sounds = storage.sounds || { count: 0, bytes: 0, locations: [] };
    const screenshots = storage.screenshots || { count: 0, bytes: 0, confirmedCount: 0, locations: [] };
    const auto = storage.autoCleanup || { enabled: false, limitBytes: 5 * 1024 ** 3, blockers: [] };
    const root = storage.root || folders.root || '正在读取保存位置';
    const rootState = storage.rootState || 'missing';
    const autoLimit = fileSize(auto.limitBytes || 5 * 1024 ** 3);
    const autoTarget = fileSize(auto.targetBytes || 4 * 1024 ** 3);
    const locationMarkup = item => {
      const others = (item.locations || []).filter(location => !location.current);
      if (!others.length) return '';
      return `<details class="settings-storage-locations"><summary>旧文件位置</summary>${others.map((location, index) => `<div><code title="${esc(location.path)}">${esc(location.path)}</code><span>${location.exists ? '仍可打开' : '当前不可用'}${location.missing ? ` · ${location.missing} 个文件找不到` : ''}</span><button class="btn sm" type="button" data-act="storage-open-location" data-kind="${esc(item.key)}" data-path="${esc(location.path)}">打开</button></div>`).join('')}</details>`;
    };
    const storageRow = (item, extra = '') => `<div class="settings-storage-row">
      <div class="settings-storage-copy">
        <b>${esc(item.label)}</b>
        <span>${item.count} ${item.key === 'screenshots' ? '张' : '段'} · ${fileSize(item.bytes)}${item.missing ? ` · ${item.missing} 个找不到` : ''}</span>
        <small title="${esc(item.folder || '')}">${esc(item.folder || '还没创建')}</small>
        ${extra}
      </div>
      <div class="settings-storage-actions">
        <button class="btn sm" type="button" data-act="storage-open-folder" data-kind="${item.key}">打开文件夹</button>
      </div>
      ${locationMarkup(item)}
    </div>`;
    const cleanupRow = (item, action, actionLabel, disabled, note = '') => `<div class="settings-danger-row">
      <div class="settings-row-copy"><b>${actionLabel}</b><span>${item.count} ${item.key === 'screenshots' ? '张' : '段'} · ${fileSize(item.bytes)}${note ? ` · ${note}` : ''}</span></div>
      <button class="btn sm danger" type="button" data-act="${action}" ${disabled ? 'disabled' : ''}>${actionLabel}</button>
    </div>`;
    const last = auto.last && auto.last.at ? auto.last : null;
    const blockers = Array.isArray(auto.blockers) ? auto.blockers : [];
    const lastMarkup = last
      ? `<p class="settings-inline-note${last.skipped || last.blockers?.length ? ' is-warn' : ''}">上次自动清理：清理 ${last.removed || 0} 项，释放 ${fileSize(last.freedBytes || 0)}${last.skipped ? `，跳过 ${last.skipped} 项` : ''}。${(last.blockers || []).map(item => item.label).join('；')}</p>`
      : '';
    const blockerMarkup = auto.overLimit && blockers.length
      ? `<div class="settings-storage-limit-note"><b>还有文件占着空间</b>${blockers.map(item => `<span>${esc(item.label)} · ${fileSize(item.bytes)}</span>`).join('')}</div>`
      : '';
    const recovery = ctx.ledgerLoadError ? `<section class="settings-section" data-ledger-recovery aria-labelledby="settings-ledger-recovery-title">
      <div class="settings-section-head"><h2 id="settings-ledger-recovery-title">旧账本暂时打不开</h2><p>${esc(ctx.ledgerLoadError)}</p></div>
      <div class="settings-row"><div class="settings-row-copy"><b>有加密备份</b><span>优先恢复你导出的 .qcbak 备份。</span></div><button type="button" class="btn sm" data-act="restore">恢复加密备份</button></div>
      <div class="settings-row"><div class="settings-row-copy"><b>没有备份</b><span>把旧账本封存留底，再开始使用新的空白账本。</span></div><button type="button" class="btn sm" data-act="archive-unreadable-ledger">封存旧账本并重新开始</button></div>
    </section>` : '';
    return `${recovery}<section class="settings-section settings-storage-home" aria-labelledby="settings-file-storage-title">
      <div class="settings-section-head"><h2 id="settings-file-storage-title">文件存储</h2><p>录像、试音和记账截图分别放在三个文件夹里。账本仍保存在原来的数据目录。</p></div>
      <div class="settings-storage-path${rootState === 'unavailable' ? ' is-unavailable' : ''}">
        <div><span>保存位置${rootState === 'missing' ? ' · 第一次保存时创建' : rootState === 'unavailable' ? ' · 当前打不开' : ''}</span><div class="settings-path-input" id="settings-storage-path" role="textbox" aria-readonly="true" tabindex="0" aria-label="轻场文件保存位置" title="${esc(root)}">${esc(root)}</div></div>
        <div class="settings-storage-path-actions"><button class="btn" type="button" data-act="storage-open-folder" data-kind="root">打开文件夹</button><button class="btn primary" type="button" data-act="storage-choose-root">更换保存位置</button></div>
      </div>
      ${rootState === 'unavailable' ? '<div class="settings-storage-error" role="alert"><span>这个位置存不了文件，请选一个文件夹。</span><button class="btn primary sm" type="button" data-act="storage-choose-root">选择文件夹</button></div>' : ''}
      ${storage.legacyRecordingFolder ? '<p class="settings-inline-note is-warn">这套录像仍保存在原来的录像目录。你可以继续使用，也可以点“更换保存位置”把以后的文件统一放到新目录。</p>' : ''}
      <div class="settings-storage-list">
        ${storageRow(recordings)}
        ${storageRow(sounds)}
        ${storageRow(screenshots, screenshots.pendingCount ? `<small class="settings-storage-pending">待核对截图 ${screenshots.pendingCount} 张会保留</small>` : '')}
      </div>
      ${lastMarkup}${blockerMarkup}
      <p class="settings-inline-note">这里只查看位置和占用。所有会删除文件的动作集中在页面底部「危险操作区」。</p>
    </section>
    <section class="settings-section" aria-labelledby="settings-backup-title">
      <div class="settings-section-head"><h2 id="settings-backup-title">加密备份</h2><p>备份包含本机数据。请记住密码；忘记后轻场也打不开。</p></div>
      <div class="settings-action-row">
        <div class="settings-row-copy"><b>创建加密备份</b><span>选择保存位置，再设置至少 8 位密码。可以复制到其他电脑恢复。</span></div>
        <button class="btn primary" type="button" data-act="backup">创建加密备份</button>
      </div>
    </section>
    <section class="settings-section" aria-labelledby="settings-data-title">
      <div class="settings-section-head"><h2 id="settings-data-title">账本数据</h2><p>账号、订单和金额保存在本机加密目录；更换文件位置不会移动账本。</p></div>
      <div class="settings-path-row"><textarea id="settings-data-path" class="settings-path-input" readonly rows="2" aria-label="实际数据目录">${esc(pathValue)}</textarea><div class="settings-path-actions"><button class="btn" type="button" data-act="copy-data-path">复制路径</button><button class="btn" type="button" data-act="open-data-dir">打开数据目录</button></div></div>
      <p class="settings-inline-note">${(state.accounts||[]).some(item=>item.sample)||(state.orders||[]).some(item=>item.sample)?'旧账里仍有带 sample 标记的演示记录；轻场会只读兼容，不把它们计入正式收入。':'当前账本包含你的本地记录。'}${isolated ? ' 这是独立试用账本，不会覆盖 0.14 旧账本。' : ''}</p>
    </section>
    <details class="settings-details settings-legacy-migration"${trialImportAvailable ? ' open' : ''}>
      <summary>从旧版本迁移</summary>
      <div class="settings-action-row settings-trial-ledger-import">
        <div class="settings-row-copy">
          <b>导入 0.15 试用版账本</b>
          <span>${esc(trialImportState)}</span>
          ${trialImportAvailable ? `<span>导入前会先自动备份当前正式账本。试用目录里的原件只读保留，不会被移动或删除。${lastTrialImport}</span>` : ''}
          ${trialImport.trialLedgerPath ? `<span><code>${esc(trialImport.trialLedgerPath)}</code></span>` : ''}
        </div>
        ${trialImportAvailable ? '<button class="btn primary" type="button" data-act="import-trial-ledger">导入 0.15 试用版账本</button>' : ''}
      </div>
      <p>旧版账本位置：<code>${esc(info.legacyDataPath || '读取中')}</code></p>
      <p>先在 0.14 中创建加密备份（.qcbak），再在下方「危险操作区」选择恢复。0.14 原账本不会被改动。</p>
      <p class="settings-note">不要直接复制本机账本文件（.enc）。它依赖原数据目录的 Windows 加密密钥，单独复制通常无法解密。</p>
    </details>
    <section class="settings-danger-zone" aria-labelledby="settings-danger-title">
      <header><div><h2 id="settings-danger-title">危险操作区</h2><p>这些操作会删除文件或覆盖当前账本，确认前请先备份。</p></div><span>谨慎操作</span></header>
      <div class="settings-danger-list">
        ${cleanupRow(recordings, 'storage-clean-recordings', '清理录像', !recordings.count)}
        ${cleanupRow(sounds, 'storage-clean-sounds', '清理试音', !sounds.count)}
        ${cleanupRow(screenshots, 'storage-clean-screenshots', '清理已确认截图', !screenshots.confirmedCount, screenshots.pendingCount ? `待核对截图 ${screenshots.pendingCount} 张会保留` : '')}
        <div class="settings-danger-row">
          <div class="settings-row-copy"><b>自动清理截图和试音</b><span>超过 ${autoLimit} 时清到约 ${autoTarget}；录像不会自动删除。</span></div>
          <label class="settings-switch"><input type="checkbox" data-storage-auto-cleanup ${auto.enabled ? 'checked' : ''}><span class="settings-switch-track" aria-hidden="true"></span><span class="settings-switch-text">${auto.enabled ? '已开启' : '已关闭'}</span></label>
        </div>
        <div class="settings-danger-row">
          <div class="settings-row-copy"><b>恢复加密备份</b><span>会用备份内容覆盖当前账本。恢复前轻场会先保留当前账本。</span></div>
          <button class="btn sm danger" type="button" data-act="restore">选择备份恢复</button>
        </div>
      </div>
      <details class="settings-details"><summary>查看清理范围</summary><p>自动清理只处理已确认截图和轻场管理的试音录音，待核对截图、草稿、用户另存的 WAV 与对局录像不会自动删除。恢复前会先保留当前账本；密码错误或文件不兼容时不会覆盖。</p></details>
    </section>`;
  }
  function updaterPanel(state, ctx) {
    const status = ctx.updaterStatus || {};
    const updates = state.settings?.updates || {};
    const channel = updates.channel === 'beta' ? 'beta' : 'stable';
    const betaAccessCode = String(updates.betaAccessCode || '');
    const phase = String(status.phase || 'idle');
    const currentVersion = String(status.currentVersion || ctx.appInfo?.version || '0.0.0').replace(/-dev$/, '');
    const recordingActive = ['starting', 'recording', 'saving'].includes(String(ctx.recordingStatus?.phase || ''));
    const installBlockReason = String(status.installBlockReason || (recordingActive ? '当前正在录屏，请先停止并保存录像后再重启更新' : ''));
    const percent = Math.max(0, Math.min(100, Number(status.percent) || 0));
    const notes = Array.isArray(status.notes) ? status.notes : [];
    const checked = updateUi?.formatCheckedAt(status.checkedAt) || '尚未检查';
    const statusLabel = updateUi?.phaseLabel(status) || '等待检查';
    const progress = updateUi?.formatBytes(status.downloadedBytes) || '0 B';
    const total = updateUi?.formatBytes(status.totalBytes) || '0 B';
    const rate = updateUi?.formatRate(status.bytesPerSecond) || '—';
    const checking = phase === 'checking';
    const downloading = phase === 'downloading';
    const available = phase === 'available';
    const retryable = phase === 'error' && Boolean(status.availableVersion);
    const hasRetainedProgress = retryable && Number(status.downloadedBytes) > 0;
    const ready = phase === 'ready';
    const installing = phase === 'installing';
    const pillTone = ['available','ready'].includes(phase) ? 'is-ok' : ['error','cancelled'].includes(phase) ? 'is-warn' : '';
    const action = installing
      ? '<button class="btn primary" type="button" data-act="update-install" disabled>正在安装…</button>'
      : downloading
      ? `<button class="btn" type="button" data-act="update-cancel">取消下载</button>`
      : ready
        ? `<button class="btn primary" type="button" data-act="update-install" ${installBlockReason ? 'disabled' : ''}>重启并更新</button>`
        : available || retryable
          ? `<button class="btn primary" type="button" data-act="update-download">${available ? '立即下载更新' : hasRetainedProgress ? '继续下载更新' : '重新下载更新'}</button><button class="btn" type="button" data-act="update-check">重新检查</button>`
          : channel === 'beta'
            ? ''
            : `<button class="btn" type="button" data-act="update-check" ${checking ? 'disabled' : ''}>${checking ? '正在检查…' : '检查更新'}</button>`;
    const detail = available || downloading || ready || retryable
      ? `<div class="settings-update-release"><div><strong>v${esc(status.availableVersion || '')}</strong>${status.mandatory ? '<span class="settings-pill is-warn">重要更新</span>' : ''}<span>发布于 ${esc(status.releasedAt || '未知日期')}</span></div>${notes.length ? `<ul>${notes.map(note => `<li>${esc(note)}</li>`).join('')}</ul>` : ''}</div>`
      : '';
    const progressMarkup = downloading || ready || hasRetainedProgress
      ? `<div class="settings-update-progress ${ready ? 'is-ready' : ''}" aria-label="更新下载进度">
          <div class="settings-update-progress-track"><i data-updater-progress-fill style="transform:scaleX(${percent / 100})"></i></div>
          <div class="settings-update-progress-meta"><b data-updater-percent>${percent.toFixed(0)}%</b><span data-updater-bytes>${esc(progress)} / ${esc(total)}</span><span data-updater-rate>${esc(rate)}</span></div>
        </div>`
      : '';
    const installHint = ready || installing
      ? `<div class="settings-update-install-hint ${installing ? 'is-installing' : ''}" data-updater-install-hint>
          <b>${installing ? '正在重启并安装' : '安装需要一点时间'}</b>
          <p>${esc(installing ? (updateUi?.INSTALLING_HINT || '') : (updateUi?.INSTALL_WAIT_HINT || ''))}</p>
        </div>`
      : '';
    const channelControl = `<div class="settings-update-channel" role="radiogroup" aria-label="更新通道">
      <button type="button" role="radio" aria-checked="${channel === 'stable'}" class="${channel === 'stable' ? 'is-selected' : ''}" data-act="update-channel" data-channel="stable" ${installing ? 'disabled' : ''}>正式稳定版</button>
      <button type="button" role="radio" aria-checked="${channel === 'beta'}" class="${channel === 'beta' ? 'is-selected' : ''}" data-act="update-channel" data-channel="beta" ${installing ? 'disabled' : ''}>抢先内测版</button>
    </div>`;
    const channelCopy = channel === 'stable'
      ? '<p class="settings-update-channel-copy" data-update-channel-copy>接收已验证的正式稳定版本（免口令自动更新）。</p>'
      : `<div class="settings-update-beta" data-update-beta-panel>
          <label for="beta-access-code"><span>输入群内测码</span><input id="beta-access-code" type="password" autocomplete="off" spellcheck="false" maxlength="256" value="${esc(betaAccessCode)}" placeholder="输入轻场交流群公告中的当期内测码" ${installing ? 'disabled' : ''}></label>
          <button class="btn primary" type="button" data-act="update-save-check" ${checking || installing ? 'disabled' : ''}>保存并检查更新</button>
          <p>在轻场交流群公告免费领取当期内测码，抢先体验最新功能；口令换期后仍可随时切回正式稳定版。</p>
        </div>`;
    const statusCopy = String(status.message || '').trim();
    return `<section class="settings-section settings-update-section" aria-labelledby="settings-update-title">
      <div class="settings-section-head"><h2 id="settings-update-title">软件更新</h2><p>选择正式稳定版，或用群内测码体验抢先版；所有安装包都会在本机校验。</p></div>
      ${channelControl}
      ${channelCopy}
      <div class="settings-update-summary">
        <div class="settings-row-copy"><b>当前版本 v${esc(currentVersion)}</b><span>上次检查：${esc(checked)}</span></div>
        <span class="settings-pill ${pillTone}" data-updater-phase>${esc(statusLabel)}</span>
      </div>
      ${statusCopy ? `<p class="settings-update-message" data-updater-message>${esc(statusCopy)}</p>` : ''}
      ${detail}
      ${progressMarkup}
      ${installHint}
      ${ready && installBlockReason ? `<p class="settings-update-blocked" data-updater-blocked>${esc(installBlockReason)}</p>` : ''}
      <div class="settings-actions settings-update-actions">${action}</div>
      <details class="settings-details settings-update-help"><summary>更新如何生效</summary><p>安装包下载后会自动检查文件是否完整安全，保存好本地数据后再覆盖安装并自动重新打开新版（原有账号、订单和设置都会保留）。使用内测通道检查更新时，仅会核对匿名设备编号、当前版本与你填写的内测码。</p></details>
    </section>`;
  }
  function diagnosticPanel(ctx) {
    const busy = ctx.diagnosticExportBusy === true;
    return `<section class="settings-section settings-diagnostic-section" aria-labelledby="settings-diagnostic-title">
      <div class="settings-section-head"><h2 id="settings-diagnostic-title">问题排查与日志</h2><p>遇到录屏、快捷键、声音或闪退问题时，可手动导出运行日志发给作者排查。仅含运行与错误日志，不含账本、账号密码、截图和录像，绝不自动上传。</p></div>
      <div class="settings-actions" aria-busy="${busy}">
        <button class="btn primary" type="button" data-act="export-diagnostic-logs" ${busy ? 'disabled' : ''}>${busy ? '正在导出…' : '导出排障日志'}</button>
        <button class="btn" type="button" data-act="open-logs-folder" ${busy ? 'disabled' : ''}>打开日志文件夹</button>
      </div>
      <p class="settings-inline-note">导出的 ZIP 包只包含受控的运行日志、环境摘要与最近录屏临时日志；本地账本、租号凭据、业务截图和录像文件会被强制排除。</p>
    </section>`;
  }
  function privacyPanel(state, ctx) {
    const agreement = ctx.agreementStatus || {};
    const voice = ctx.voiceprintConsent || { granted: false };
    const info = ctx.appInfo || {};
    const version = info.version || '读取中';
    const trial = info.trial !== false;
    const acceptedVersion = agreement.acceptedVersion || agreement.currentVersion || '2026-11-16';
    const anonymousTelemetry = state.settings?.privacy?.anonymousTelemetry !== false;
    return `<section class="settings-section" aria-labelledby="settings-telemetry-title">
      <div class="settings-section-head"><h2 id="settings-telemetry-title">隐私控制</h2><p>你可以随时关闭匿名使用统计；关闭后不会发起统计请求。</p></div>
      <div class="settings-row">
        <div class="settings-row-copy"><b>匿名使用统计</b><span>仅发送本机随机匿名 ID、版本号与功能使用计数，用于改进轻场；绝不上传账本、金额、账号密码、截图或电脑路径，随时可关闭。</span></div>
        <div class="settings-row-control"><label class="settings-switch"><input id="anonymous-telemetry" type="checkbox" ${anonymousTelemetry ? 'checked' : ''}><span class="settings-switch-track" aria-hidden="true"></span><span class="settings-switch-text">${anonymousTelemetry ? '开启' : '关闭'}</span></label></div>
      </div>
      <div class="settings-actions"><button class="btn primary" type="button" data-act="save-privacy-settings">保存隐私设置</button>${statusMarkup('privacy')}</div>
    </section>
    ${updaterPanel(state, ctx)}
    <section class="settings-section" aria-labelledby="settings-about-title">
      <div class="settings-section-head"><h2 id="settings-about-title">协议与关于</h2><p>查看用户协议、隐私政策与当前版本信息。</p></div>
      <div class="settings-link-row">
        <div class="settings-row-copy"><b>轻场用户协议</b><span>版本 ${esc(acceptedVersion)} · 同意时间 ${esc(consentTime(agreement.acceptedAt))}</span></div>
        <button class="btn" type="button" data-act="view-agreement" data-kind="user">查看全文</button>
      </div>
      <div class="settings-link-row">
        <div class="settings-row-copy"><b>轻场隐私政策</b><span>版本 ${esc(acceptedVersion)} · 了解本地数据与隐私边界</span></div>
        <button class="btn" type="button" data-act="view-agreement" data-kind="privacy">查看全文</button>
      </div>
      <dl class="settings-facts">
        <div><dt>开发者</dt><dd>凡梦大王</dd></div>
        <div><dt>反馈微信</dt><dd>XDr1amCN</dd></div>
        <div><dt>软件版本</dt><dd>${esc(version)}</dd></div>
        <div><dt>版本状态</dt><dd>${trial ? '试用版' : '正式版'}</dd></div>
      </dl>
    </section>
    ${diagnosticPanel(ctx)}
    <section class="settings-section" aria-labelledby="settings-voiceprint-title">
      <div class="settings-section-head"><h2 id="settings-voiceprint-title">声纹处理</h2><p>单独同意，不用于身份认证；可随时撤回同意并删除本机声纹。</p></div>
      <div class="settings-row">
        <div class="settings-row-copy"><b>同意状态</b><span>${voice.granted ? `已单独同意 · ${esc(consentTime(voice.at))}` : '还没同意。直播形象助手不会提取或识别你的声纹。'}</span></div>
        <div class="settings-row-control"><span class="settings-pill ${voice.granted ? 'is-ok' : 'is-warn'}">${voice.granted ? '已同意' : '未同意'}</span></div>
      </div>
      <div class="settings-actions">
        <button class="btn primary" type="button" data-act="grant-voiceprint" ${voice.granted ? 'disabled' : ''}>阅读说明并单独同意</button>
        <button class="btn" type="button" data-act="revoke-voiceprint" ${voice.granted ? '' : 'disabled'}>撤回同意并删除声纹</button>
      </div>
      <details class="settings-details"><summary>了解详情</summary><p>处理目的：提取并保存主播声音特征，用于区分主播与其他声音，不用于身份认证。保存位置：当前数据目录的 <code>live-speaker-campplus-profile.json</code>；该文件不属于加密业务账本。</p><p>保存期限：保留至你撤回同意、删除声纹或替换校准资料。撤回会立即停止识别并删除当前数据目录的声纹文件；已导出或另行复制的文件需自行清理。撤回不影响基础记账，也不影响撤回前依法完成的处理。</p><p>声纹特征可能属于生物识别类敏感个人信息。请防止其他 Windows 账户或程序读取该文件；拒绝或撤回不影响无关的基础记账和资料管理。</p></details>
      <p class="settings-inline-note">已有授权时，可在这里撤回同意并删除本机声纹。</p>
    </section>
    <section class="settings-section settings-section-last" aria-labelledby="settings-storage-title">
      <div class="settings-section-head"><h2 id="settings-storage-title">数据如何保存与使用</h2></div>
      <dl class="settings-facts settings-facts-wide">
        <div><dt>账号密码</dt><dd>列表默认遮挡；详情中按需复制到登录设备，剪贴板 30 秒后自动清除。</dd></div>
        <div><dt>直播场景</dt><dd>使用独立安全输出窗口；请在直播伴侣或 OBS 里捕获该窗口，不要用整屏捕获账号资料页。</dd></div>
        <div><dt>本地与网络</dt><dd>账号、订单和截图不会上传。你点网速测试时，测速服务会看到这台电脑的公网 IP。</dd></div>
      </dl>
    </section>`;
  }
  function render(state, ctx = {}) {
    const role = state.role === '打手' ? '打手' : '主播';
    ensureRole(role);
    const tab = activeTab;
    const tabs = tabsFor(role);
    let panel = '';
    if (tab === 'general') panel = generalPanel(state, ctx, draftFor('general', state, ctx));
    else if (tab === 'shortcuts') panel = shortcutPanel(state, ctx, draftFor('shortcuts', state, ctx));
    else if (tab === 'accounting') panel = accountingPanel(state, ctx, draftFor('accounting', state, ctx));
    else if (tab === 'data') panel = dataPanel(state, ctx);
    else panel = privacyPanel(state, ctx);
    return `<div class="settings-page" data-settings-root data-settings-tab="${tab}">
      <header class="settings-head"><h1>设置</h1><p>关闭方式、快捷键、记账默认值和本地数据都集中在这里。</p></header>
      <nav class="settings-tabs" role="tablist" aria-label="设置分类">${tabs.map(item => `<button type="button" role="tab" aria-selected="${item.key === tab}" class="${item.key === tab ? 'is-active' : ''}" data-act="settings-tab" data-tab="${item.key}">${item.label}</button>`).join('')}</nav>
      <div class="settings-panel" role="tabpanel">${panel}</div>
    </div>`;
  }
  if (typeof document !== 'undefined') {
    const onChange = event => {
      const root = event.target?.closest?.('[data-settings-root]');
      if (!root) return;
      capture(root);
      if (event.target?.dataset?.shortcutScope || event.target?.hasAttribute?.('data-shortcut-binder-scope')) return;
      const group = root.dataset.settingsTab;
      statuses[group] = { text: '有未保存修改', tone: 'dirty' };
      paintStatus(group);
      if (event.target.id === 'quick-default-ratio') updateRatioPreview(event.target.value);
      if (event.target.id === 'quick-shortcut-sound') {
        const label = event.target.closest('.settings-switch')?.querySelector('.settings-switch-text');
        if (label) label.textContent = event.target.checked ? '开启' : '关闭';
      }
      if (event.target.id === 'display-compat') {
        const label = event.target.closest('.settings-switch')?.querySelector('.settings-switch-text');
        if (label) label.textContent = event.target.checked ? '开启' : '关闭';
      }
      if (event.target.id === 'douyin-capture-enabled') {
        const label = event.target.closest('.settings-switch')?.querySelector('.settings-switch-text');
        if (label) label.textContent = event.target.checked ? '开启' : '关闭';
      }
      if (event.target.id === 'anonymous-telemetry') {
        const label = event.target.closest('.settings-switch')?.querySelector('.settings-switch-text');
        if (label) label.textContent = event.target.checked ? '开启' : '关闭';
      }
      if (event.target.id === 'douyin-room-url' && douyinLive) {
        const room = douyinLive.normalizeRoom(event.target.value);
        const result = document.getElementById('douyin-room-result');
        if (result) {
          result.textContent = event.target.value ? room.ok ? `直播间号 ${room.roomId}` : '没认出直播间号，请粘贴 live.douyin.com 开头的链接' : '填写后自动识别直播间号';
          result.classList.toggle('is-error', Boolean(event.target.value) && !room.ok);
        }
        const toggle = document.getElementById('douyin-capture-enabled');
        if (toggle && room.ok && event.target.dataset.autoEnabled !== '1') {
          toggle.checked = true;
          toggle.dataset.autoEnabled = '1';
          const label = toggle.closest('.settings-switch')?.querySelector('.settings-switch-text');
          if (label) label.textContent = '开启';
        }
        if (!room.ok) delete event.target.dataset.autoEnabled;
      }
    };
    document.addEventListener('input', onChange);
    document.addEventListener('change', onChange);
    document.addEventListener('toggle', event => {
      if (event.target?.id === 'settings-streamer-shortcuts') streamerGroupOpen = event.target.open;
    }, true);
  }
  return {
    render, setTab, ensureRole, capture, markSaved, markError, invalidate, updateRatioPreview, updaterPanel,
    tabsFor, effectiveTab, ratioPreview, duplicateShortcutActions,
    shortcutBinderMarkup:binderMarkup,
    getTab: () => activeTab,
    status: group => statuses[group],
    drafts: () => ({ ...drafts })
  };
});
