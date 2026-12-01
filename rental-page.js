/* 租号管理页与结算页的只读展示。状态、占用和账目始终由数据推导。 */
window.QingchangRentalPage=(()=>{
 const M=window.QingchangRentalModel;
 const D=window.qingchangDomain;
 const A=window.QingchangAccountingLedger;
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const money=n=>`¥${(Number(n)||0).toFixed(2)}`;
 const priceWithUnit=(value,unit)=>unit==='game'?`${Number(value)||0} 哈夫币`:`¥${(Number(value)||0).toFixed(2)}`;
 const balanceText=value=>{
  if(value==null||!Number.isFinite(Number(value)))return '未登记';
  const number=Number(value);
  if(number>=100000000)return `${Number((number/100000000).toFixed(2))} 亿`;
  if(number>=10000)return `${Math.round(number/10000).toLocaleString('zh-CN')} 万`;
  return number.toLocaleString('zh-CN');
 };
 const percentText=value=>value==null?'':`${Math.max(0,Math.min(100,Number(value)||0)).toFixed(0)}%`;
 const date=v=>v||'未记录';
 const platformText=lease=>M.areaLabel(lease)||'未填登录大区';
 const sourceText=lease=>lease.source||'未记录';
 const statusPill=status=>`<span class="pill ${status.pill||''}">${esc(status.label)}</span>`;
 const isReferenced=(state,lease)=>(state.orders||[]).some(order=>(order.segments||[]).some(s=>s.rentalLeaseId===lease.id));
 function filtered(state,{search='',filter='all'}={}){
  const query=String(search||'').trim().toLocaleLowerCase();
  const rows=(state.rentalLeases||[]).map(lease=>({lease,status:M.status(state,lease)})).filter(({lease,status})=>{
   if(filter==='available'&&!status.selectable)return false;
   if(filter==='in-use'&&status.key!=='in-use')return false;
   if(filter==='returned'&&!['returned','archived'].includes(status.key))return false;
   if(!query)return true;
   return [M.displayName(lease),lease.loginAccount,lease.platform,lease.region,lease.source,lease.note].some(value=>String(value||'').toLocaleLowerCase().includes(query));
  });
  const rank={ 'in-use':0,available:1,returned:2,archived:3,missing:4 };
  return rows.sort((a,b)=>(rank[a.status.key]??9)-(rank[b.status.key]??9)||Date.parse(b.lease.updatedAt||b.lease.createdAt||0)-Date.parse(a.lease.updatedAt||a.lease.createdAt||0));
 }
 function counts(state){
  const rows=(state.rentalLeases||[]).map(lease=>M.status(state,lease));
  return {all:rows.length,available:rows.filter(x=>x.selectable).length,inUse:rows.filter(x=>x.key==='in-use').length,returned:rows.filter(x=>['returned','archived'].includes(x.key)).length};
 }
 function rows(state,options){
  const items=filtered(state,options);
  if(!items.length)return `<div class="empty rental-empty"><b>${options.search?'没有找到符合条件的租号':'当前视图还没有租号资料'}</b><p>${options.search?'可搜索备注、登录账号、登录大区或来源。':'添加或批量导入账号后，这里会集中显示登录资料和占用情况。'}</p><button class="btn sm" data-act="rental-reset-filter">查看全部租号</button></div>`;
  const availableCount=M.availableLeases(state).length;
  const explicitDefaultId=String(state.settings?.quick?.defaultLeaseId||'');
  return `<div class="table-wrap"><table class="table rental-table${options.selectedId?' is-compact':''}"><thead><tr><th class="rental-col-name">备注名</th><th class="rental-col-balance">剩余余额</th><th class="rental-col-account">登录账号</th><th class="rental-col-platform">登录大区</th><th class="rental-col-source">租号来源</th><th class="rental-col-status">状态</th><th class="rental-col-order">当前订单</th><th class="rental-col-expiry">到期时间</th><th class="rental-col-actions">操作</th></tr></thead><tbody>${items.map(({lease,status})=>{
   const missing=!String(lease.password??'');
   const expired=status.expired||M.isExpired(lease);
   const order=status.order;
    const balance=A?.leaseBalanceSummary?.(state,lease);
    const isDefault=explicitDefaultId===lease.id;
    const defaultControl=availableCount>=2&&status.selectable?`<button type="button" class="rental-default-button${isDefault?' is-default':''}" data-act="rental-set-default" data-id="${esc(lease.id)}" aria-pressed="${isDefault}" title="${isDefault?'取消默认号':'设为快速记账默认号'}">${isDefault?'★ 默认号':'☆ 设为默认'}</button>`:'';
    return `<tr class="${options.selectedId===lease.id?'is-selected':''}" data-rental-row="${esc(lease.id)}" data-act="rental-show" data-id="${esc(lease.id)}"><td class="rental-col-name"><b class="rental-name">${esc(M.displayName(lease))}</b>${defaultControl}${missing?'<small class="rental-warning">登录资料还没填完</small>':''}</td><td class="rental-col-balance"><div class="rental-balance-cell"><div><b class="tabular-nums">${balance?.currentHaufcoin==null?'—':esc(balanceText(balance.currentHaufcoin))}</b>${balance?.lowHaufcoin?'<span class="rental-balance-low">余额偏低</span>':''}</div><small class="tabular-nums">${balance?.currentTotalAsset==null?'总资产未登记':`总资产 ${esc(balanceText(balance.currentTotalAsset))}`}</small><span class="rental-balance-track" aria-label="剩余哈夫币 ${esc(percentText(balance?.haufcoinPercent))}"><i style="--balance-progress:${Math.max(0,Math.min(100,Number(balance?.haufcoinPercent)||0))/100}"></i></span></div></td><td class="rental-col-account"><span class="rental-mask">${esc(M.maskAccount(lease.loginAccount))}</span></td><td class="rental-col-platform">${esc(platformText(lease))}</td><td class="rental-col-source">${esc(sourceText(lease))}</td><td class="rental-col-status"><div class="rental-status">${statusPill(status)}${expired?'<small class="rental-warning">已到期</small>':''}</div></td><td class="rental-col-order">${order?`<button class="rental-order-link" data-act="rental-open-order" data-order="${esc(order.id)}" title="打开正在使用这个账号的订单">${esc(order.name||'未命名订单')}</button>`:'—'}</td><td class="rental-col-expiry ${expired?'is-expired':''}">${esc(date(lease.expiresAt))}</td><td class="rental-col-actions"><div class="table-action">${status.key==='in-use'?`<button class="btn sm" data-act="rental-open-order" data-order="${esc(order.id)}">查看订单</button>`:status.selectable?`<button class="btn sm primary" data-act="rental-use" data-id="${esc(lease.id)}">用于订单</button>`:`<button class="btn sm" data-act="rental-show" data-id="${esc(lease.id)}">查看</button>`}</div></td></tr>`;
  }).join('')}</tbody></table></div>`;
 }
  function clock(value){
   if(!value)return '';
   const date=new Date(value);
   return Number.isNaN(date.getTime())?'':date.toLocaleString('zh-CN',{hour12:false});
  }
  function orderRange(order){
   const starts=(order.segments||[]).map(segment=>segment.useStartedAt||segment.startedAt||'').filter(Boolean).sort();
   const ends=(order.segments||[]).map(segment=>segment.useEndedAt||segment.endedAt||'').filter(Boolean).sort();
   const start=clock(starts[0]||order.createdAt);
   const end=clock(ends.at(-1)||order.completedAt);
   return `${start||'开始时间未记录'}${end?` → ${end}`:start?' · 仍在用':''}`;
  }
  function segmentDetail(segment,order,index){
   const cost=D.segmentCost(segment,order);
   const asset=Object.hasOwn(order,'billingBasis')&&order.billingBasis==='asset';
   return `<div class="rental-usage-segment">
    <div><b>第 ${index+1} 段</b><small>${asset?`总资产 ${esc(segment.startTotal||'待填')} → ${esc(segment.endTotal||'待填')}`:`${esc(segment.startBalance||'待填')} → ${esc(segment.endBalance||'待填')}`} · 1 元兑换 ${esc(D.ratioToWan(segment.coinPerYuan)||'待填')} 万</small><small>${esc(orderRange({...order,segments:[segment]}))}</small></div>
    <strong>${money(cost.total)}</strong>
   </div>`;
  }
  function summaryOrders(state,lease){
   const summary=A?.leaseSummary?.(state,lease.id);
   if(!summary)return '';
   if(!summary.orders.length)return '<p class="metric-note">这段租期还没有关联订单。</p>';
   return `<div class="rental-order-list">${summary.orders.map(order=>{
    const sourceOrder=(state.orders||[]).find(item=>item.id===order.orderId)||{...order};
    const allocated=order.allocation==='assigned';
    const incomeText=allocated?money(order.attributedIncome):'跨号订单，收入未分配';
    const rawText=!allocated&&order.income?`<small class="rental-warning">跨号订单，整单 ${money(order.income)} 未分配到本号；可在总账点“分配收入”。</small>`:'';
    const costText=order.costLabel==='还号统一结'?'还号统一结':order.cost==null?order.costLabel||'待核对':money(order.cost);
    const segmentMarkup=order.segments.length>1?`<details class="rental-order-segments"><summary>展开 ${order.segments.length} 段使用明细</summary><div class="rental-usage-segments">${(order.segments||[]).map((segment,index)=>order.sourceKind==='quick'
      ?`<div class="rental-usage-segment"><div><b>第 ${index+1} 段</b><small>${esc(segment.accountLabel||'快速账账号')}</small><small>${esc(orderRange({...order,segments:[segment]}))}</small></div><strong>${money(order.attributedIncome)}</strong></div>`
      :segmentDetail(segment,sourceOrder,index)).join('')}</div></details>`:'';
    const action=order.sourceKind==='quick'
      ?`<button class="btn sm" data-act="quick-edit" data-id="${esc(order.entryId||'')}">编辑快速账</button>`
      :`<button class="btn sm" data-act="rental-open-order" data-order="${esc(order.orderId)}">打开原单</button>`;
    return `<article class="rental-accounting-order">
      <div class="rental-order-main"><div><b>${esc(order.name)}</b><small>${esc(orderRange(order))}</small></div>${statusPill({label:order.sourceKind==='quick'?'快速记账':order.status,pill:order.sourceKind==='quick'?'green':order.status==='进行中'?'blue':order.status==='待结算'?'orange':order.status==='已完成'?'green':''})}</div>
      <div class="rental-order-money"><div><span>本号收入</span><b>${incomeText}</b>${rawText}</div><div><span>本号成本</span><b>${esc(costText)}</b></div><div class="rental-order-action">${action}</div></div>
      ${segmentMarkup}
    </article>`;
   }).join('')}</div>`;
  }
  function accountingPanel(state,lease){
   const summary=A?.leaseSummary?.(state,lease.id);
   if(!summary)return '';
   const settlement=summary.settlement;
   const whole=A.settlementMode(lease)==='whole';
   const settlementLabel=settlement
    ? `${settlement.status==='confirmed'?'已入账':'待核对'} ${settlement.accountingDate||''}`.trim()
    : whole?'还有号钱待结':'按单结，费用随订单入账';
   return `<section class="account-detail-section rental-accounting-section" aria-label="租期账目">
    <div class="rental-accounting-head"><div><h3>本次租用收益</h3><p>一个订单只计一笔整单收入；同一订单在这个号上用了多段时会合并显示。</p></div><span class="pill ${whole&&!settlement?'orange':'green'}">${esc(A.settlementMode(lease)==='whole'?'还号统一结':'按单结')}</span></div>
    <div class="rental-accounting-metrics">
     <div><span>接单数</span><b>${summary.orderCount} 单</b><small>${summary.confirmedOrderCount} 单已确认</small></div>
     <div><span>确认收入</span><b>${money(summary.income)}</b><small>${summary.unallocatedCount?`${summary.unallocatedCount} 单跨号收入未分配`:'按本号归属'}</small></div>
     <div><span>已入账号钱</span><b>${money(summary.cost)}</b><small>${summary.independentCost?`整期/按单 ${money(summary.settledCost)} + 独立号钱 ${money(summary.independentCost)}`:`${esc(settlementLabel)}`}</small></div>
     <div><span>扣除号钱后收益</span><b class="${summary.profit<0?'is-negative':''}">${money(summary.profit)}</b><small>${summary.pendingWhole?'待结费用未当作 0':'汇总已确认记录'}</small></div>
    </div>
    ${whole?`<div class="rental-settlement-bar"${settlement?` data-rental-settlement-record="${esc(settlement.id)}"`:''}><div><b>${settlement?'整期结算已保存':'还号时录结束数据并结一次'}</b><small>${esc(settlementLabel)}${settlement?.estimatedAmount!=null&&settlement?.amount!=null&&Number(settlement.amount)!==Number(settlement.estimatedAmount)?` · 估算 ${money(settlement.estimatedAmount)}，实付 ${money(settlement.amount)}`:''}</small></div><div class="actions"><button class="btn sm ${settlement?'':'primary'}" data-act="rental-settlement-edit" data-id="${esc(lease.id)}" data-settlement="${esc(settlement?.id||'')}">${settlement?'查看 / 更正':'去整期结算'}</button>${settlement?`<button class="btn sm danger" data-act="rental-settlement-delete" data-id="${esc(settlement.id)}">删除结算</button>`:''}</div></div>`:`<p class="workflow-note">本次租用按单结：订单确认时已经记录号钱，还号只登记归还，不会再扣一次。</p>`}
     ${summary.independentExpenses.length?`<section class="rental-independent-costs"><div><h4>独立号钱</h4><p>这些是整期结算以外的补付或附加费用，单独计入本租期，不写入正式按单号钱。</p></div><div class="rental-independent-list">${summary.independentExpenses.map(expense=>`<article data-accounting-expense="${esc(expense.id)}"><div><b>${esc(expense.note||'独立号钱支出')}</b><small>${esc(expense.accountingDate||'')}</small></div><strong>${money(expense.amount)}</strong><div class="actions"><button class="btn sm" data-act="accounting-expense-edit" data-id="${esc(expense.id)}">更正</button><button class="btn sm danger" data-act="accounting-expense-delete" data-id="${esc(expense.id)}">删除</button></div></article>`).join('')}</div></section>`:''}
    <h4>订单明细</h4>${summaryOrders(state,lease)}
   </section>`;
  }

  function balancePanel(state,lease,{calibrationOpen=false}={}){
   const balance=A?.leaseBalanceSummary?.(state,lease);
   if(!balance)return '';
   const cashPercent=Math.max(0,Math.min(100,Number(balance.haufcoinPercent)||0));
   const totalPercent=Math.max(0,Math.min(100,Number(balance.totalAssetPercent)||0));
   return `<section class="account-detail-section rental-balance-section" data-rental-balance-summary>
    <div class="rental-balance-head"><div><h3>当前余额与消耗</h3><p>按最近一笔已确认账单自动更新；手动校准后以校准为准。</p></div>${balance.lowBalance?'<span class="pill orange">余额偏低</span>':''}</div>
    <div class="rental-balance-summary-grid">
       <div class="rental-balance-primary">
         <div class="rental-balance-amount-row"><span>剩余哈夫币</span><b class="tabular-nums">${esc(balanceText(balance.currentHaufcoin))}</b></div>
         <small>${balance.consumedHaufcoin==null?'未登记起租余额':`较起租消耗 ${esc(balanceText(balance.consumedHaufcoin))}`}</small>
         <span class="rental-balance-track"><i style="--balance-progress:${cashPercent/100}"></i></span>
       </div>
       <div class="rental-balance-secondary">
         <div><span>剩余总资产</span><b class="tabular-nums">${esc(balanceText(balance.currentTotalAsset))}</b><small>${balance.consumedTotalAsset==null?'未登记起租总资产':`较起租消耗 ${esc(balanceText(balance.consumedTotalAsset))}`}</small><span class="rental-balance-track"><i style="--balance-progress:${totalPercent/100}"></i></span></div>
         <div><span>关联记录</span><b>${balance.linkedSegmentCount} 段</b><small>${balance.haufcoinSource==='calibration'?'当前余额以手动校准为准':'当前余额来自最近一笔已确认账单'}</small></div>
       </div>
    </div>
    <div class="rental-balance-actions"><button class="btn sm" data-act="rental-balance-calibrate" data-id="${esc(lease.id)}" aria-expanded="${calibrationOpen}">${calibrationOpen?'收起校准':'校准余额'}</button>${balance.calibration?`<button class="btn sm quiet" data-act="rental-balance-calibration-clear" data-id="${esc(lease.id)}">撤销校准</button><small>${esc(clock(balance.calibration.at)||'已校准')}${balance.calibration.note?` · ${esc(balance.calibration.note)}`:''}</small>`:''}</div>
    <div class="qc-collapse${calibrationOpen?' is-open':''}" data-rental-balance-calibrate-collapse aria-hidden="${!calibrationOpen}">
      <div class="rental-balance-calibrate-panel">
        <label><span>当前哈夫币</span><input data-rental-calibration-cash data-coin-format inputmode="decimal" value="${balance.currentHaufcoin==null?'':esc(D.formatCoinInput(balance.currentHaufcoin))}" placeholder="例如 9500万"><small data-coin-help>改过一次后以校准值为准；可随时撤销</small></label>
        <label><span>当前总资产</span><input data-rental-calibration-total data-coin-format inputmode="decimal" value="${balance.currentTotalAsset==null?'':esc(D.formatCoinInput(balance.currentTotalAsset))}" placeholder="例如 2.8亿"><small data-coin-help>不填则继续沿用账单推算</small></label>
        <div class="rental-balance-calibrate-actions"><button class="btn sm" data-act="rental-balance-calibrate" data-id="${esc(lease.id)}">取消</button><button class="btn sm primary" data-act="rental-balance-calibration-save" data-id="${esc(lease.id)}">保存校准</button></div>
      </div>
    </div>
   </section>`;
  }
  function usageRows(state,lease){
   return M.usageRecords(state,lease).map(({order,segment},index)=>segmentDetail(segment,order,index)).join('');
  }
 function detail(state,lease,options={}){
  if(!lease)return '';
  const status=M.status(state,lease);
   const records=M.usageRecords(state,lease);
   const summary=A?.leaseSummary?.(state,lease.id);
   const used=records.length>0;
  const archive=used||isReferenced(state,lease);
  const missing=!String(lease.password??'');
  return `<aside class="account-inspector rental-inspector" aria-label="租号资料" data-record-context="${esc(lease.id)}"><header><span>租号资料</span><button class="btn quiet sm" data-act="rental-close-detail" aria-label="关闭租号详情">×</button></header><div class="account-inspector-body"><div class="account-detail-owner"><i>${esc(Array.from(M.displayName(lease)).at(-1)||'号')}</i><div><h2 tabindex="-1" data-rental-detail-title>${esc(M.displayName(lease))}</h2><p>${statusPill(status)} · ${esc(platformText(lease))}</p></div></div>
   ${missing?'<div class="notice warn rental-password-warning">登录资料还没填完：还没有保存密码。需要登录游戏时可在编辑资料中补上。</div>':''}
   <div class="account-secret"><label for="rental-detail-account">账号</label><input id="rental-detail-account" type="password" readonly value="${esc(lease.loginAccount||'')}" autocomplete="off"><button class="btn sm" data-act="rental-reveal" data-target="rental-detail-account" aria-label="显示登录账号">显示</button><button class="btn sm" data-act="rental-copy" data-id="${esc(lease.id)}" data-kind="account" aria-label="复制登录账号">复制</button></div>
   <div class="account-secret"><label for="rental-detail-password">密码</label><input id="rental-detail-password" type="password" readonly value="${esc(lease.password||'')}" placeholder="未填写密码" autocomplete="off"><button class="btn sm" data-act="rental-reveal" data-target="rental-detail-password" aria-label="显示账号密码" ${missing?'disabled':''}>显示</button><button class="btn sm" data-act="rental-copy" data-id="${esc(lease.id)}" data-kind="password" aria-label="复制账号密码" ${missing?'disabled':''}>复制</button></div>
   <section class="account-detail-section"><h3>租用信息</h3><div class="account-detail-fields"><div><span>租号来源</span><b>${esc(sourceText(lease))}</b></div><div><span>租用时间</span><b>${esc(date(lease.rentedAt))}</b></div><div><span>到期时间</span><b class="${M.isExpired(lease)?'is-expired':''}">${esc(date(lease.expiresAt))}${M.isExpired(lease)?' · 已到期':''}</b></div><div><span>当前订单</span><b>${status.order?`<button class="rental-order-link" data-act="rental-open-order" data-order="${esc(status.order.id)}">${esc(status.order.name||'未命名订单')}</button>`:'—'}</b></div><div><span>备注</span><b>${esc(lease.note||'—')}</b></div></div></section>
   ${balancePanel(state,lease,{calibrationOpen:options.calibrationOpen===true})}
    <section class="account-detail-section"><h3>默认计费</h3><div class="account-detail-fields"><div><span>哈夫币比例</span><b>${lease.defaultCoinPerYuan?`1 元兑换 ${esc(D.ratioToWan(lease.defaultCoinPerYuan))} 万`:'未记录'}</b></div><div><span>六套默认单价</span><b>${lease.defaultSuitPrice===''||lease.defaultSuitPrice==null?'未记录':`${priceWithUnit(lease.defaultSuitPrice,lease.defaultSuitPriceUnit)} / 套`}</b></div><div><span>六头默认单价</span><b>${lease.defaultHelmetPrice===''||lease.defaultHelmetPrice==null?'未记录':`${priceWithUnit(lease.defaultHelmetPrice,lease.defaultHelmetPriceUnit)} / 顶`}</b></div><div><span>六甲默认单价</span><b>${lease.defaultArmorPrice===''||lease.defaultArmorPrice==null?'未记录':`${priceWithUnit(lease.defaultArmorPrice,lease.defaultArmorPriceUnit)} / 件`}</b></div><div><span>AWM 子弹默认单价</span><b>${lease.defaultAmmoPrice===''||lease.defaultAmmoPrice==null?'未记录':`${priceWithUnit(lease.defaultAmmoPrice,lease.defaultAmmoPriceUnit)} / 发`}</b></div><div><span>默认结算</span><b>${A?.settlementMode?.(lease)==='whole'?'还号统一结':'按单结'}</b></div></div><p class="metric-note">单价单位按租号资料保存，只是下一次使用的预填值；游戏内展示价不是实际租金，修改默认值不会改变已经开始或已结算的记录。</p></section>
    ${accountingPanel(state,lease)}
    <section class="account-detail-section"><h3>原始使用记录 · ${records.length} 段</h3>${records.length?`<div class="rental-usage-segments">${usageRows(state,lease)}</div>`:'<p class="metric-note">还没有用于订单；选中后开始订单才会生成消耗记录。</p>'}</section>
    <div class="rental-detail-actions">${status.selectable?`<button class="btn sm primary" data-act="rental-use" data-id="${esc(lease.id)}">用于订单</button>`:status.key==='in-use'?`<button class="btn sm primary" data-act="rental-open-order" data-order="${esc(status.order.id)}">查看当前订单</button>`:''}<button class="btn sm" data-act="rental-edit" data-id="${esc(lease.id)}">编辑资料</button>${status.key==='returned'?`<button class="btn sm" data-act="rental-unreturn" data-id="${esc(lease.id)}">撤销归还</button>`:''}${status.key==='archived'?`<button class="btn sm" data-act="rental-unreturn" data-id="${esc(lease.id)}">恢复资料</button>`:''}${['available','in-use'].includes(status.key)?`<button class="btn sm" data-act="rental-return" data-id="${esc(lease.id)}" ${status.key==='in-use'?'disabled title="请先换号或结束订单"':''}>${summary?.pendingWhole?'还号统一结':'登记归还'}</button>`:''}${lease.password?`<button class="btn sm" data-act="rental-clear-password" data-id="${esc(lease.id)}">清除密码</button>`:''}${status.key!=='archived'?`<button class="btn sm ${archive?'':'danger'}" data-act="rental-archive" data-id="${esc(lease.id)}" ${status.key==='in-use'?'disabled title="请先换号或结束订单"':''}>${archive?'归档':'删除'}</button>`:''}</div><p class="metric-note rental-detail-footnote">${archive?'有使用记录或被订单引用的账号默认归档，不删除历史账目。':'未被使用、未被订单引用的误录资料可以直接删除。'} 列表、结算页和普通报表都不展示密码。</p></div></aside>`;
 }
 function render(state,{search='',filter='all',selectedId='',calibrationOpenId=''}={}){
  const all=state.rentalLeases||[];
  const selected=all.find(x=>x.id===selectedId);
  const c=counts(state);
  return `<div class="rental-workspace"><header class="account-page-heading rental-page-heading"><div><h1>租号管理 <span>${all.length} 个账号</span></h1><p>集中保存租号资料与剩余余额；开始订单时只选本次真正使用的账号。</p></div><div class="actions"><button class="btn" data-act="rental-import">批量导入</button><button class="btn primary" data-act="rental-new">＋ 添加账号</button></div></header><nav class="account-view-tabs rental-view-tabs" aria-label="租号视图">${[['all','全部',c.all],['available','可使用',c.available],['in-use','使用中',c.inUse],['returned','已归还',c.returned]].map(([key,label,count])=>`<button class="${filter===key?'active':''}" data-act="rental-filter" data-rental-filter="${key}" aria-pressed="${filter===key}">${label}<small>${count}</small></button>`).join('')}</nav><div class="account-toolbar rental-toolbar"><input class="search" type="search" data-search="rental" aria-label="搜索租号" placeholder="搜索备注、登录账号、登录大区或来源" value="${esc(search)}"><div><span class="metric-note">登录账号在列表脱敏显示 · 密码不显示</span></div></div><div class="account-workspace-grid rental-workspace-grid ${selected?'has-selection':''}"><section class="account-records rental-records">${rows(state,{search,filter,selectedId})}<footer class="account-list-footer"><span>显示 ${filtered(state,{search,filter}).length} / ${all.length} 个租号 · 占用由进行中或已暂停的订单推导</span><span>到期不会自动退号或改账目</span></footer></section>${selected?detail(state,selected,{calibrationOpen:calibrationOpenId===selected.id}):''}</div></div>`;
 }

 function usageSummaryForOrder(order,state){
  if(!order||order.billingMode==='none')return '';
  if(!(order.segments||[]).some(s=>s.rentalLeaseId))return '';
  const groups=new Map();
  for(const segment of order.segments||[]){
   const key=segment.rentalLeaseId?`lease:${segment.rentalLeaseId}`:`manual:${segment.accountName||segment.id}`;
   if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push(segment);
  }
  return `<section class="rental-usage-summary" data-rental-usage-summary><div class="order-section-title"><div><h2>按租号汇总</h2><p>同一个号多次使用会汇总在这里；展开后可逐段核对。${window.qingchangDomain.actualRentalFee(order)!=null?' 本单已填实际租号费，以下为分段估算。':''}</p></div></div>${[...groups.entries()].map(([key,segments])=>{
   const found=String(key).startsWith('lease:')?M.leaseById(state,key.slice('lease:'.length)):null;
   const name=found?M.displayName(found):(segments[0]?.rentalRemark||segments[0]?.accountName||'手动账号');
   const total=segments.reduce((sum,s)=>sum+D.segmentCost(s,order).total,0);
   const canLink=!found&&!(window.QingchangOrderFlow&&window.QingchangOrderFlow.settled(order));
   return `<details class="rental-usage-group"><summary><span><b>${esc(name)}</b><small>${segments.length} 段使用</small></span><strong>${money(total)}</strong></summary><div class="rental-usage-segments">${segments.map((s,index)=>{const cost=D.segmentCost(s,order),asset=Object.hasOwn(order,'billingBasis')&&order.billingBasis==='asset';return `<div class="rental-usage-segment"><div><b>第 ${index+1} 段</b><small>${asset?`总资产 ${esc(s.startTotal||'待填')} → ${esc(s.endTotal||'待填')}`:`${esc(s.startBalance||'待填')} → ${esc(s.endBalance||'待填')}`} · 比例 ${esc(D.ratioToWan(s.coinPerYuan)||'待填')} 万 / 元</small>${s.useStartedAt?`<small>${esc(new Date(s.useStartedAt).toLocaleString('zh-CN',{hour12:false}))}${s.useEndedAt?` → ${esc(new Date(s.useEndedAt).toLocaleString('zh-CN',{hour12:false}))}`:' · 仍在用'}</small>`:''}</div><strong>${money(cost.total)}</strong>${found?`<button class="btn sm" data-act="rental-preview" data-id="${esc(found.id)}" data-order="${esc(order.id)}">租用资料</button>`:canLink?`<button class="btn sm" data-act="rental-link-segment" data-order="${esc(order.id)}" data-segment="${esc(s.id)}">关联租号资料</button>`:''}</div>`;}).join('')}</div></details>`;
  }).join('')}</section>`;
 }

 function leasePreview(state,lease,{fromOrderId=''}={}){
  if(!lease)return '';
  const status=M.status(state,lease);
  const records=M.usageRecords(state,lease);
   return `<div class="rental-preview"><div class="notice">账目页只显示脱敏资料，不展开密码。需要登录信息时请到租号管理查看。</div><div class="account-detail-owner"><i>${esc(Array.from(M.displayName(lease)).at(-1)||'号')}</i><div><h2>${esc(M.displayName(lease))}</h2><p>${statusPill(status)} · ${esc(platformText(lease))}</p></div></div><section class="account-detail-section"><h3>租用信息</h3><div class="account-detail-fields"><div><span>登录账号</span><b>${esc(M.maskAccount(lease.loginAccount))}</b></div><div><span>租号来源</span><b>${esc(sourceText(lease))}</b></div><div><span>租用时间</span><b>${esc(date(lease.rentedAt))}</b></div><div><span>到期时间</span><b>${esc(date(lease.expiresAt))}</b></div><div><span>密码</span><b>${lease.password?'已保存（不在账目页展示）':'未记录'}</b></div></div></section><section class="account-detail-section"><h3>默认计费</h3><div class="account-detail-fields"><div><span>哈夫币比例</span><b>${lease.defaultCoinPerYuan?`1 元兑换 ${esc(D.ratioToWan(lease.defaultCoinPerYuan))} 万`:'未记录'}</b></div><div><span>六套单价</span><b>${lease.defaultSuitPrice===''||lease.defaultSuitPrice==null?'未记录':priceWithUnit(lease.defaultSuitPrice,lease.defaultSuitPriceUnit)}</b></div><div><span>六头 / 六甲</span><b>${lease.defaultHelmetPrice===''||lease.defaultHelmetPrice==null?'未记录':priceWithUnit(lease.defaultHelmetPrice,lease.defaultHelmetPriceUnit)} / ${lease.defaultArmorPrice===''||lease.defaultArmorPrice==null?'未记录':priceWithUnit(lease.defaultArmorPrice,lease.defaultArmorPriceUnit)}</b></div><div><span>AWM 子弹单价</span><b>${lease.defaultAmmoPrice===''||lease.defaultAmmoPrice==null?'未记录':priceWithUnit(lease.defaultAmmoPrice,lease.defaultAmmoPriceUnit)}</b></div></div></section>${accountingPanel(state,lease)}<section class="account-detail-section"><h3>原始使用记录 · ${records.length} 段</h3>${records.length?`<div class="rental-usage-segments">${usageRows(state,lease)}</div>`:'<p class="metric-note">还没有使用记录。</p>'}</section>${fromOrderId?`<div class="rental-preview-actions"><button class="btn" data-act="rental-open-order" data-order="${esc(fromOrderId)}">回到订单核对</button></div>`:''}</div>`;
 }
 return {render,detail,leasePreview,usageSummaryForOrder,filtered,counts,balancePanel};
})();
