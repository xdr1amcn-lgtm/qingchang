/* 设置页渲染与页签草稿；只维护界面状态，数据读写仍由 app.js 的现有 IPC 调用。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.QingchangSettingsPage = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  const domain = typeof qingchangDomain !== 'undefined' ? qingchangDomain : (typeof require === 'function' ? require('./domain.js') : null);
  const shortcutModel = typeof QingchangShortcutModel !== 'undefined' ? QingchangShortcutModel : (typeof require === 'function' ? require('./shortcut-model.js') : null);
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
    return TABS.filter(tab => tab.key !== 'accounting' || role === '打手');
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
      if (behavior || sound) drafts.general = { closeBehavior: behavior?.value || 'ask', shortcutSound: sound ? sound.checked : true };
    }
    if (tab === 'accounting') {
      const ratio = byId('quick-default-ratio');
      const mode = byId('quick-default-mode');
      const suitPrice = byId('quick-default-suit-price');
      const suitUnit = byId('quick-default-suit-unit');
      const ammoPrice = byId('quick-default-ammo-price');
      const ammoUnit = byId('quick-default-ammo-unit');
      if (ratio || mode || suitPrice || ammoPrice) drafts.accounting = {
        ratio: ratio?.value ?? '',
        mode: mode?.value || 'none',
        suitPrice: suitPrice?.value ?? '',
        suitUnit: suitUnit?.value ?? '',
        ammoPrice: ammoPrice?.value ?? '',
        ammoUnit: ammoUnit?.value ?? ''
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
    if (group === 'general') return { closeBehavior: ctx.closePreferenceMode === 'tray' ? 'tray' : 'ask', shortcutSound: state.settings?.quick?.shortcutSound !== false };
    if (group === 'shortcuts') return shortcuts;
    const quick = state.settings?.quick || {};
    return {
      ratio: domain ? domain.ratioToWan(quick.defaultCoinPerYuan) : '',
      mode: quick.defaultBillingMode || 'none',
      suitPrice: quick.defaultSuitPrice ?? '',
      suitUnit: quick.defaultSuitPriceUnit || '',
      ammoPrice: quick.defaultAmmoPrice ?? '',
      ammoUnit: quick.defaultAmmoPriceUnit || ''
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
    const saveLabel = binder.conflict ? '确认换绑并保存' : '保存绑定';
    return `<div class="settings-shortcut-binder" role="group" aria-label="确认快捷键绑定">
      <div class="settings-shortcut-candidate"><span>识别到</span><strong>${esc(candidate)}</strong><small>${binder.phase === 'saving' ? '正在保存…' : '键盘、组合键和鼠标键都能绑定；保存后生效。'}</small></div>
      ${scopeCheckbox}${danger}${conflict}
      ${binder.error ? `<p class="settings-shortcut-conflict">${esc(binder.error)}</p>` : ''}
      <div class="settings-shortcut-binder-actions">
        <button class="btn primary sm" type="button" data-act="shortcut-bind-save" ${binder.phase === 'saving' ? 'disabled' : ''}>${saveLabel}</button>
        ${current ? '<button class="btn sm" type="button" data-act="shortcut-unbind">解绑</button>' : ''}
        <button class="btn sm" type="button" data-act="shortcut-capture-cancel">取消</button>
      </div>
    </div>`;
  }
  function shortcutRow(action, label, draft, ctx) {
    const current = draft[action] || '';
    const status = shortcutStatus(action, current, ctx);
    const active = ctx.shortcutBinder?.action === action;
    return `<div class="settings-shortcut-row${active ? ' is-active' : ''}" data-shortcut-row="${action}">
      <div class="settings-shortcut-action"><span>${esc(label)}</span>${scopeControl(action, current, ctx)}</div>
      <button class="settings-shortcut-key" type="button" data-act="shortcut-capture" data-action="${action}" aria-label="设置${esc(label)}按键">${active && ctx.shortcutBinder.phase === 'capturing' ? '请按键盘或鼠标…' : esc(shortcutLabel(current))}</button>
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
      <details class="settings-details"><summary>后台运行会发生什么</summary><p>选“每次询问”时，点右上角 × 会先问你要后台运行还是退出。选“后台运行”后，× 会直接隐藏窗口；快捷键、计时和录制仍会工作，但已经关闭的功能不会自己打开。</p><p>快捷键提示音只在这台电脑播放。请进游戏按一下试试；没反应就换个键。</p></details>
      <div class="settings-actions"><button class="btn primary" type="button" data-act="save-general-settings" ${tray ? '' : ''}>保存设置</button>${statusMarkup('general')}</div>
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
    return `${recordingSection}${quickSection}${role === '打手' ? streamerDetails : controlSection}${monitorSection}
      <section class="settings-section settings-section-last">
        <div class="settings-shortcut-guidance"><b>键盘和鼠标都可以绑定</b><p>点击“未设置”或已有按键后，直接按一下键盘、组合键或鼠标左键、右键、中键、侧键。轻场只监听已绑定的按键，不会拦截游戏原本的键鼠操作；长按只触发一次。</p><p>鼠标左键、右键和常用单键可能在普通操作中反复误触。可以给每项单独开启“仅游戏前台”，只有三角洲行动在前台时才触发。</p></div>
        <p class="settings-note">按下的键要先保存才会生效。和别人重复时，会告诉你是哪一项；确认换绑后，旧动作会解绑。改键期间旧快捷键暂停。</p>
        <div class="settings-actions"><button class="btn" type="button" data-act="retry-shortcuts">重新启用快捷键</button>${statusMarkup('shortcuts')}</div>
      </section>`;
  }
  function accountingPanel(state, ctx, draft) {
    return `<section class="settings-section" aria-labelledby="settings-accounting-title">
      <div class="settings-section-head"><h2 id="settings-accounting-title">默认计费、比例与单价</h2><p>只影响后续新记录，不改变历史账目。</p></div>
      <div class="settings-row">
        <div class="settings-row-copy"><b>默认计费方式</b><span>新建快速记账时预选；仍可在每笔记录里改成本次实际方式。</span></div>
        <div class="settings-row-control"><select id="quick-default-mode" aria-label="默认计费方式">
          <option value="none" ${draft.mode === 'none' ? 'selected' : ''}>默认不计租号费</option>
          <option value="manual" ${draft.mode === 'manual' ? 'selected' : ''}>直接填写实际租号费</option>
          <option value="balance-items" ${draft.mode === 'balance-items' ? 'selected' : ''}>截图记账：六套 / AW 子弹（推荐）</option>
          <option value="asset" ${draft.mode === 'asset' ? 'selected' : ''}>按总资产截图估算（旧版）</option>
          <option value="cash-items" ${draft.mode === 'cash-items' ? 'selected' : ''}>旧版截图核对（历史）</option>
        </select></div>
      </div>
      <div class="settings-row">
        <div class="settings-row-copy"><b>默认兑换比例</b><span>填“万”的数值，例如 45 表示 1 元兑换 45 万哈夫币。</span></div>
        <div class="settings-row-control"><input id="quick-default-ratio" type="number" min="0" step="any" value="${esc(draft.ratio)}" placeholder="例如 45" aria-describedby="quick-ratio-preview"></div>
      </div>
      <p class="settings-ratio-preview" id="quick-ratio-preview">${esc(ratioPreview(draft.ratio))}</p>
      <div class="settings-row">
        <div class="settings-row-copy"><b>六套单价（每套）</b><span>一套头甲算一套；一顶头和一件甲不要算成两套。未设置请保持为空。</span></div>
        <div class="settings-row-control settings-price-control">
          <input id="quick-default-suit-price" type="number" min="0" step="any" value="${esc(draft.suitPrice)}" placeholder="留空表示未设置" aria-label="六套单价">
          <select id="quick-default-suit-unit" aria-label="六套单价单位">
            <option value="" ${draft.suitUnit === '' ? 'selected' : ''}>请选择单位</option>
            <option value="cny" ${draft.suitUnit === 'cny' ? 'selected' : ''}>元</option>
            <option value="game" ${draft.suitUnit === 'game' ? 'selected' : ''}>哈夫币</option>
          </select>
        </div>
      </div>
      <div class="settings-row">
        <div class="settings-row-copy"><b>AW子弹单价（每发）</b><span>按每发填写；单价为哈夫币时，会按本账号段的兑换比例折算成元。</span></div>
        <div class="settings-row-control settings-price-control">
          <input id="quick-default-ammo-price" type="number" min="0" step="any" value="${esc(draft.ammoPrice)}" placeholder="留空表示未设置" aria-label="AW子弹单价">
          <select id="quick-default-ammo-unit" aria-label="AW子弹单价单位">
            <option value="" ${draft.ammoUnit === '' ? 'selected' : ''}>请选择单位</option>
            <option value="cny" ${draft.ammoUnit === 'cny' ? 'selected' : ''}>元</option>
            <option value="game" ${draft.ammoUnit === 'game' ? 'selected' : ''}>哈夫币</option>
          </select>
        </div>
      </div>
      <details class="settings-details"><summary>了解详情</summary><p>新记录默认使用“截图记账”：开打前截总资产和哈夫币余额，收工后再各截一次。哈夫币费用按应计费哈夫币消耗 ÷ 兑换比例；六套和 AW 子弹按本次填写的消耗 × 单价计算。</p><p>六套和 AW 子弹只计入总资产，不从哈夫币现金里重复扣；旧账保留保存时的原计费关系。</p><p>这些只是新记录的默认值。修改后不会重算历史记录。</p></details>
      <div class="settings-actions"><button class="btn primary" type="button" data-act="save-quick-settings">保存记账设置</button>${statusMarkup('accounting')}</div>
    </section>`;
  }
  function dataPanel(state, ctx) {
    const info = ctx.appInfo || {};
    const pathValue = info.dataPath || '读取中';
    const isolated = info.dataIsolated === true;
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
    const storageRow = (item, action, actionLabel, disabled, extra = '') => `<div class="settings-storage-row">
      <div class="settings-storage-copy">
        <b>${esc(item.label)}</b>
        <span>${item.count} ${item.key === 'screenshots' ? '张' : '段'} · ${fileSize(item.bytes)}${item.missing ? ` · ${item.missing} 个找不到` : ''}</span>
        <small title="${esc(item.folder || '')}">${esc(item.folder || '还没创建')}</small>
        ${extra}
      </div>
      <div class="settings-storage-actions">
        <button class="btn sm" type="button" data-act="storage-open-folder" data-kind="${item.key}">打开文件夹</button>
        <button class="btn sm" type="button" data-act="${action}" ${disabled ? 'disabled' : ''}>${actionLabel}</button>
      </div>
      ${locationMarkup(item)}
    </div>`;
    const last = auto.last && auto.last.at ? auto.last : null;
    const blockers = Array.isArray(auto.blockers) ? auto.blockers : [];
    const lastMarkup = last
      ? `<p class="settings-inline-note${last.skipped || last.blockers?.length ? ' is-warn' : ''}">上次自动清理：清理 ${last.removed || 0} 项，释放 ${fileSize(last.freedBytes || 0)}${last.skipped ? `，跳过 ${last.skipped} 项` : ''}。${(last.blockers || []).map(item => item.label).join('；')}</p>`
      : '';
    const blockerMarkup = auto.overLimit && blockers.length
      ? `<div class="settings-storage-limit-note"><b>还有文件占着空间</b>${blockers.map(item => `<span>${esc(item.label)} · ${fileSize(item.bytes)}</span>`).join('')}</div>`
      : '';
    return `<section class="settings-section settings-storage-home" aria-labelledby="settings-file-storage-title">
      <div class="settings-section-head"><h2 id="settings-file-storage-title">文件存储</h2><p>录像、试音和记账截图分别放在三个文件夹里。账本仍保存在原来的数据目录。</p></div>
      <div class="settings-storage-path${rootState === 'unavailable' ? ' is-unavailable' : ''}">
        <div><span>保存位置${rootState === 'missing' ? ' · 第一次保存时创建' : rootState === 'unavailable' ? ' · 当前打不开' : ''}</span><div class="settings-path-input" id="settings-storage-path" role="textbox" aria-readonly="true" tabindex="0" aria-label="轻场文件保存位置" title="${esc(root)}">${esc(root)}</div></div>
        <div class="settings-storage-path-actions"><button class="btn" type="button" data-act="storage-open-folder" data-kind="root">打开文件夹</button><button class="btn primary" type="button" data-act="storage-choose-root">更换保存位置</button></div>
      </div>
      ${rootState === 'unavailable' ? '<div class="settings-storage-error" role="alert"><span>这个位置存不了文件，请选一个文件夹。</span><button class="btn primary sm" type="button" data-act="storage-choose-root">选择文件夹</button></div>' : ''}
      ${storage.legacyRecordingFolder ? '<p class="settings-inline-note is-warn">这套录像仍保存在原来的录像目录。你可以继续使用，也可以点“更换保存位置”把以后的文件统一放到新目录。</p>' : ''}
      <div class="settings-storage-list">
        ${storageRow(recordings, 'storage-clean-recordings', '清理录像', !recordings.count)}
        ${storageRow(sounds, 'storage-clean-sounds', '清理试音', !sounds.count)}
        ${storageRow(
          screenshots,
          'storage-clean-screenshots',
          '清理已确认截图',
          !screenshots.confirmedCount,
          screenshots.pendingCount ? `<small class="settings-storage-pending">待核对截图 ${screenshots.pendingCount} 张会保留</small>` : ''
        )}
      </div>
      <div class="settings-storage-auto">
        <div class="settings-row-copy"><b>自动清理</b><span>截图和试音超过 ${autoLimit} 时，自动清理较早的文件。只处理已确认的截图和轻场管理的试音，对局录像只手动清理。</span></div>
        <label class="settings-switch"><input type="checkbox" data-storage-auto-cleanup ${auto.enabled ? 'checked' : ''}><span class="settings-switch-track" aria-hidden="true"></span><span class="settings-switch-text">${auto.enabled ? '已开启' : '已关闭'}</span></label>
      </div>
      <p class="settings-inline-note">开启后会从最早的已确认截图和试音开始清理，降到约 ${autoTarget} 后停止。待核对截图和草稿不会自动删除。</p>
      ${lastMarkup}${blockerMarkup}
      <details class="settings-details"><summary>了解自动清理范围</summary><p>只清理轻场登记在“记账截图”和“试音录音”里的文件。已确认截图的金额、记账日期和识别值会保留；用户另存的 WAV 不受影响。对局录像不会自动删除。</p><p>如果符合条件的内容清理完仍然超过 ${autoLimit}，轻场会列出还在占空间的文件类型，例如待核对的截图或对局录像。</p></details>
    </section>
    <section class="settings-section" aria-labelledby="settings-backup-title">
      <div class="settings-section-head"><h2 id="settings-backup-title">加密备份</h2><p>备份文件包含账号密码、记账截图和已保存的试音。请记住密码；忘记后，轻场也打不开这份备份。</p></div>
      <div class="settings-action-row">
        <div class="settings-row-copy"><b>创建加密备份</b><span>选择保存位置，再设置至少 8 位密码。可以复制到其他电脑恢复。</span></div>
        <button class="btn primary" type="button" data-act="backup">创建加密备份</button>
      </div>
      <div class="settings-action-row">
        <div class="settings-row-copy"><b>恢复加密备份</b><span>恢复前会先备份当前账本。文件选错或密码不对时，当前数据不会变。</span></div>
        <button class="btn" type="button" data-act="restore">恢复加密备份</button>
      </div>
    </section>
    <section class="settings-section" aria-labelledby="settings-data-title">
      <div class="settings-section-head"><h2 id="settings-data-title">账本数据</h2><p>账号、订单和金额仍保存在轻场原来的加密数据目录。文件存储换位置不会移动账本。</p></div>
      <div class="settings-path-row"><textarea id="settings-data-path" class="settings-path-input" readonly rows="2" aria-label="实际数据目录">${esc(pathValue)}</textarea><div class="settings-path-actions"><button class="btn" type="button" data-act="copy-data-path">复制路径</button><button class="btn" type="button" data-act="open-data-dir">打开数据目录</button></div></div>
      <p class="settings-inline-note">${state.demo ? '当前账本包含演示数据；结束演示只会移除演示账号和订单，保留你创建的真实记录。' : '当前账本包含你的本地记录。'}${isolated ? ' 这是独立试用账本，不会覆盖 0.14 旧账本。' : ''}</p>
    </section>
    <details class="settings-details settings-legacy-migration">
      <summary>从旧版本迁移</summary>
      <p>旧版账本位置：<code>${esc(info.legacyDataPath || '读取中')}</code></p>
      <p>迁移步骤：先在 0.14 中创建加密备份（.qcbak），再回到这里选择“恢复加密备份”打开该文件。恢复前会先备份当前试用账本，0.14 原账本不会被改动。</p>
      <button class="btn" type="button" data-act="restore">选择 .qcbak 恢复</button>
      <p class="settings-note">不要直接复制本机账本文件（.enc）。它依赖原数据目录的 Windows 加密密钥，单独复制通常无法解密。</p>
    </details>`;
  }
  function privacyPanel(state, ctx) {
    const agreement = ctx.agreementStatus || {};
    const voice = ctx.voiceprintConsent || { granted: false };
    const info = ctx.appInfo || {};
    const version = info.version || '读取中';
    const trial = info.trial !== false;
    const acceptedVersion = agreement.acceptedVersion || agreement.currentVersion || '2026-11-16';
    return `<section class="settings-section" aria-labelledby="settings-about-title">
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
    };
    document.addEventListener('input', onChange);
    document.addEventListener('change', onChange);
    document.addEventListener('toggle', event => {
      if (event.target?.id === 'settings-streamer-shortcuts') streamerGroupOpen = event.target.open;
    }, true);
  }
  return {
    render, setTab, ensureRole, capture, markSaved, markError, invalidate, updateRatioPreview,
    tabsFor, effectiveTab, ratioPreview, duplicateShortcutActions,
    shortcutBinderMarkup:binderMarkup,
    getTab: () => activeTab,
    status: group => statuses[group],
    drafts: () => ({ ...drafts })
  };
});
