(function(root,factory){const api=factory(root);if(typeof module==='object'&&module.exports)module.exports=api;else root.QingchangSettlement=api;})(typeof globalThis!=='undefined'?globalThis:this,(root)=>{
 const domain=typeof module==='object'&&module.exports?require('./domain.js'):root.qingchangDomain;
 const filled=v=>String(v??'').trim()!=='';
 const positive=v=>filled(v)&&Number.isFinite(Number(v))&&Number(v)>0;
 const nonnegative=v=>filled(v)&&Number.isFinite(Number(v))&&Number(v)>=0;
 const parsedAmount=v=>{const result=domain?.parseAmount?domain.parseAmount(v):null;return result?.ok&&result.value!=null?result:null;};
 const balance=v=>Boolean(parsedAmount(v));
 const coinValue=v=>parsedAmount(v)?.value??null;
 const amountError=v=>{const result=domain?.parseAmount?domain.parseAmount(v):null;return result?.normalized&&!result.ok?result.error:'';};
 const itemTreatment=(segment,prefix)=>segment?.itemCashRule==='asset-only'?'separate':Object.hasOwn(segment||{},prefix+'CashTreatment')?(['separate','included','manual'].includes(segment[prefix+'CashTreatment'])?segment[prefix+'CashTreatment']:''):(['separate','included'].includes(segment?.itemCashTreatment)?segment.itemCashTreatment:'');
 const basisOf=order=>!Object.hasOwn(order,'billingBasis')?'legacy':(['asset','cash-items'].includes(order.billingBasis)?order.billingBasis:'');
 function issues(order){
  const errors=[];const add=(segment,field,message)=>errors.push({segmentId:segment?.id,field,message});
  if(!nonnegative(order.income))add(null,'income','请填写有效的订单收入；没有收入请填 0');
  if(!nonnegative(order.expenses??0))add(null,'expenses','其他支出应为 0 或正数');
  if(order.billingMode==='none')return errors;
  if(!order.segments?.length)add(null,'segments','请添加租用账号并核对消耗');
  const basis=basisOf(order);
  if(basis==='')add(null,'billingBasis','请选择本单计费依据：总资产差额，或现金余额＋装备/子弹');
  const actualFilled=filled(order.actualRentalFee);
  const actualValid=actualFilled&&nonnegative(order.actualRentalFee);
  if(actualFilled&&!actualValid)add(null,'actualRentalFee','实际租号费应为 0 或正数；留空表示使用估算');
  if(actualValid)return errors;
  if(basis==='')return errors;
  for(const [i,s] of (order.segments||[]).entries()){
   const name=s.accountName||`账号 ${i+1}`;
   if(basis==='asset'){
     if(!balance(s.startTotal))add(s,'startTotal',`${name}：${amountError(s.startTotal)||'请填写有效的开始总资产，例如 116M'}`);
     if(!balance(s.endTotal))add(s,'endTotal',`${name}：${amountError(s.endTotal)||'请填写有效的结束总资产；没有剩余请填 0'}`);
    if(!positive(s.coinPerYuan))add(s,'coinPerYuan',`${name}：请填写总资产折算比例，例如 45 表示 1 元兑换 45 万哈夫币`);
    const startCoins=coinValue(s.startTotal),endCoins=coinValue(s.endTotal);
    if(startCoins!=null&&endCoins!=null&&endCoins>startCoins)add(null,'actualRentalFee',`${name}：总资产增加，不能按 0 费用完成结算；请核对交易、转入转出和估值变化，并填写实际租号费；确实没有费用请填 0`);
    continue;
   }
   if(basis==='cash-items'){
     if(!balance(s.startBalance))add(s,'startBalance',`${name}：${amountError(s.startBalance)||'请填写有效的开始现金余额，例如 116M'}`);
     if(!balance(s.endBalance))add(s,'endBalance',`${name}：${amountError(s.endBalance)||'请填写有效的结束现金余额；余额为零请填 0'}`);
    if(!positive(s.coinPerYuan))add(s,'coinPerYuan',`${name}：请填写租号比例，例如 45 表示 1 元兑换 45 万哈夫币`);
     const suitBillingMode=s.suitBillingMode==='split'?'split':'suit';
     const itemRows=suitBillingMode==='split'?[['helmet','六头'],['armor','六甲'],['ammo','AWM 子弹']]:[['suit','六套'],['ammo','AWM 子弹']];
     for(const [prefix,label] of itemRows){
     if(s[prefix+'Unused']===true)continue;
     const start=s[prefix+'Start'],end=s[prefix+'End'];
     const validCounts=nonnegative(start)&&Number.isInteger(Number(start))&&nonnegative(end)&&Number.isInteger(Number(end));
     const zero=validCounts&&Number(start)===Number(end);
     if(!validCounts){
      add(s,prefix+'Start',`${name}：请填写${label}开始数量`);
      add(s,prefix+'End',`${name}：请填写${label}结束数量；没有剩余请填 0`);
     }
     if(zero)continue;
     const treatment=itemTreatment(s,prefix);
     if(!['separate','included','manual'].includes(treatment))add(s,prefix+'CashTreatment',`${name}：请确认${label}是否已包含在现金扣款中，避免重复计费`);
     if(treatment==='manual')add(s,prefix+'CashTreatment',`${name}：${label}存在部分包含或无法拆分，请人工核对并填写实际租号费；不要猜测分类金额`);
     if(treatment==='separate'){
      if(!nonnegative(s[prefix+'Price']))add(s,prefix+'Price',`${name}：请填写${label}单价`);
      if(!['game','cny'].includes(s[prefix+'PriceUnit']))add(s,prefix+'PriceUnit',`${name}：请选择${label}单价单位（哈夫币或人民币）`);
     }
    }
    continue;
   }
   if(!balance(s.startBalance))add(s,'startBalance',`${name}：${amountError(s.startBalance)||'请填写有效的开始余额，例如 116M'}`);
   if(!balance(s.endBalance))add(s,'endBalance',`${name}：${amountError(s.endBalance)||'请填写有效的结束余额；余额为零请填 0'}`);
   if(!positive(s.coinPerYuan))add(s,'coinPerYuan',`${name}：请填写租号比例，例如 45 表示 1 元兑换 45 万`);
   for(const [prefix,label] of [['suit','六套'],['ammo','AWM 子弹']]){
    if(s[prefix+'Unused']===true)continue;
    for(const [suffix,caption] of [['Start','开始数量'],['End','结束数量'],['Price','单价']]){
     const v=s[prefix+suffix];
     if(!nonnegative(v)||(suffix!=='Price'&&!Number.isInteger(Number(v))))add(s,prefix+suffix,`${name}：请填写${label}${caption}，未使用可勾选“不计费”`);
    }
   }
  }
  return errors;
 }
 function correction(before,draft,reason,at){
  if(!String(reason||'').trim())throw Error('请填写更正原因');
  const errors=issues(draft);if(errors.length)throw Error(errors[0].message);
  const snapshot=o=>{const {corrections,...data}=o;return JSON.parse(JSON.stringify(data));};
  return {...draft,status:before.status,completedAt:before.completedAt,corrections:[...(before.corrections||[]),{at,reason:String(reason).trim(),before:snapshot(before),after:snapshot(draft)}]};
 }
 function removeDemo(state){const result=JSON.parse(JSON.stringify(state));result.accounts=result.accounts.filter(a=>!a.sample);result.orders=result.orders.filter(o=>!o.sample);const ids=new Set(result.accounts.map(a=>a.id));result.workspaceAccountIds=result.workspaceAccountIds.filter(id=>ids.has(id));if(!result.orders.some(o=>o.id===result.selectedOrderId))result.selectedOrderId='';result.demo=false;return result;}
 return {issues,correction,removeDemo};
});
