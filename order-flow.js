(function(root,factory){
 const api=typeof module==='object'&&module.exports?factory(require('./domain'),require('./settlement-validation'),require('./workflow-progress')):factory(root.qingchangDomain,root.QingchangSettlement,root.QingchangWorkflowProgress);
 if(typeof module==='object'&&module.exports)module.exports=api;else root.QingchangOrderFlow=api;
})(typeof globalThis!=='undefined'?globalThis:this,(D,S,P)=>{
 const filled=v=>String(v??'').trim()!=='';
 const nonnegative=v=>filled(v)&&Number.isFinite(Number(v))&&Number(v)>=0;
 const rental=o=>o?.billingMode!=='none';
 function segment(values={},segmentId){return {id:segmentId,accountName:'',startBalance:'',endBalance:'',startTotal:'',endTotal:'',coinPerYuan:'',suitBillingMode:'suit',suitStart:'',suitEnd:'',suitPrice:'',suitPriceUnit:'',suitUnused:true,helmetStart:'',helmetEnd:'',helmetPrice:'',helmetPriceUnit:'',helmetUnused:true,armorStart:'',armorEnd:'',armorPrice:'',armorPriceUnit:'',armorUnused:true,ammoStart:'',ammoEnd:'',ammoPrice:'',ammoPriceUnit:'',ammoUnused:true,itemCashTreatment:'',beforeShot:'',afterShot:'',checkpoints:[],...values};}
 function create(input,{orderId,segmentId,at,start=true}){
  const account=segment({accountName:String(input.accountName||'').trim(),startBalance:String(input.startBalance||'').trim(),startTotal:String(input.startTotal||'').trim(),coinPerYuan:input.coinPerYuan??'',beforeShot:input.beforeShot||'',itemCashTreatment:input.itemCashTreatment??''},segmentId);
  account.suitBillingMode=input.suitBillingMode==='split'?'split':'suit';
  for(const prefix of ['suit','helmet','armor','ammo']){account[prefix+'Unused']=input[prefix+'Unused']!==false;for(const suffix of ['Start','End','Price','PriceUnit'])account[prefix+suffix]=input[prefix+suffix]??'';if(Object.hasOwn(input,prefix+'CashTreatment'))account[prefix+'CashTreatment']=input[prefix+'CashTreatment']??'';}
  const commissionRate=D.normalizeCommissionRate(input.commissionRate);
  if(commissionRate==null)throw Error('俱乐部抽成应为 0 到 100，最多保留 1 位小数');
  const order={id:orderId,name:String(input.name||'').trim()||'新订单',status:'未开始',billingMode:input.billingMode==='none'?'none':'rental',income:input.income??'',commissionRate,splitCount:D.normalizeSplitCount(input.splitCount),expenses:0,segments:[account],activeSegmentId:account.id,createdAt:at,sample:false};
  if(Object.hasOwn(input,'billingBasis'))order.billingBasis=['asset','cash-items'].includes(input.billingBasis)?input.billingBasis:'';
  if(Object.hasOwn(input,'actualRentalFee'))order.actualRentalFee=input.actualRentalFee??'';
  if(filled(order.income)&&!nonnegative(order.income))throw Error('约定收入应为 0 或正数，也可以留到结算时填写');
  if(start){const issue=P.startIssue(order);if(issue)throw Error(issue);order.status='进行中';order.startedAt=at;}
  return order;
 }
 const terminal=o=>['已完成','已取消'].includes(o?.status);
 const settled=o=>o?.status==='已完成'||o?.status==='已取消'&&o.cancellationSettlement==='confirmed';
 function phase(order,requested){if(terminal(order))return requested===2?2:3;return [1,2,3].includes(requested)?requested:order?.status==='未开始'?1:['进行中','已暂停'].includes(order?.status)?2:3;}
 function event(order,kind,at,detail=''){return [...(order.events||[]),{kind,at,detail}].slice(-500);}
 function pause(order,at){if(order.status!=='进行中')throw Error('只有进行中的订单可以暂停');return {...order,status:'已暂停',pausedAt:at,events:event(order,'pause',at)};}
 function resume(order,at){if(order.status!=='已暂停')throw Error('当前订单没有暂停');const issue=P.startIssue(order);if(issue)throw Error(issue);return {...order,status:'进行中',events:event(order,'resume',at)};}
 function cancel(order,{reason,settle=false,at}){
  if(terminal(order))throw Error('已结束的订单不能再次取消');if(!String(reason||'').trim())throw Error('请填写取消原因');
  return {...order,status:settle?'待结算':'已取消',cancelAfterSettlement:settle,cancelReason:String(reason).trim(),canceledAt:at,cancellationSettlement:settle?'pending':'waived',events:event(order,'cancel',at,settle?'结算已有费用后取消':'直接取消，不计入收益')};
 }
 function amounts(order){
  const issues=[...S.issues(order)];
  if(D.normalizeCommissionRate(order?.commissionRate)==null)issues.push({field:'commissionRate',segmentId:'',message:'俱乐部抽成应为 0 到 100，最多保留 1 位小数'});
  const recordIssues=issues.filter(x=>!['income','expenses','commissionRate'].includes(x.field));
  const rentalCostInfo=rental(order)?D.orderRentalCost(order):{cost:0,estimate:0,overridden:false};
  const rentalReady=!rental(order)||rentalCostInfo.overridden||recordIssues.length===0,expensesReady=nonnegative(order.expenses??0),incomeReady=nonnegative(order.income);
  const rentalCost=rentalCostInfo.cost;
  const otherExpenses=expensesReady?Number(order.expenses??0):0;
  const total=rentalCost+otherExpenses,costReady=rentalReady&&expensesReady;
  const commission=D.commissionBreakdown(order.income,order.commissionRate,rentalCost,otherExpenses,order.splitCount);
  return {issues,recordIssues,rentalReady,expensesReady,incomeReady,costReady,netReady:costReady&&incomeReady&&!issues.some(x=>x.field==='commissionRate'),rentalCost,rentalEstimate:rentalCostInfo.estimate,rentalOverridden:rentalCostInfo.overridden,total,commissionRate:commission.commissionRate,commissionAmount:commission.commissionAmount,afterCommission:commission.afterCommission,takeHome:commission.takeHome,splitCount:commission.splitCount,net:commission.net};
 }
 function advance(order,at){
  if(terminal(order))return order;
  if(order.status==='未开始'){const issue=P.startIssue(order);if(issue)throw Error(issue);return {...order,status:'进行中',startedAt:order.startedAt||at,activeSegmentId:P.currentSegment(order)?.id||''};}
  if(['进行中','已暂停'].includes(order.status))return {...order,status:'待结算',endedAt:at};
  if(order.status!=='待结算')throw Error('订单状态无法识别，请重新打开订单');
  const issues=S.issues(order);if(issues.length)throw Error(issues[0].message);
  return {...order,status:order.cancelAfterSettlement?'已取消':'已完成',...(order.cancelAfterSettlement?{cancellationSettlement:'confirmed'}:{}),completedAt:at};
 }
 return {rental,segment,create,phase,amounts,advance,pause,resume,cancel,terminal,settled};
});
