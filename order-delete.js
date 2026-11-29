(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.QingchangOrderDelete=api;
})(typeof globalThis!=='undefined'?globalThis:this,()=>{
 const clone=value=>typeof structuredClone==='function'?structuredClone(value):JSON.parse(JSON.stringify(value));

 function deleteOrder(source,orderId){
  const next=clone(source||{});
  const orders=Array.isArray(next.orders)?next.orders:[];
  const index=orders.findIndex(order=>order?.id===orderId);
  if(index<0)throw new Error('要删除的订单已经不存在');
  const order=clone(orders[index]);
  const quickEntries=clone(next.quickEntries||[]);
  const linkedIds=new Set(quickEntries.filter(entry=>entry?.orderId===orderId).map(entry=>entry.id).filter(Boolean));
  const toolTaskLinked=next.settings?.toolTask?.orderId===orderId;
  const snapshot={
   order,
   index,
   selectedOrderId:next.selectedOrderId||'',
   quickEntries,
   quickActiveSegment:clone(next.quickActiveSegment||null),
   toolTask:toolTaskLinked?clone(next.settings.toolTask):null
  };

  orders.splice(index,1);
  next.orders=orders;
  if(next.selectedOrderId===orderId)next.selectedOrderId='';
  next.quickEntries=(next.quickEntries||[]).filter(entry=>!linkedIds.has(entry?.id));
  if(next.quickActiveSegment&&linkedIds.has(next.quickActiveSegment.entryId))delete next.quickActiveSegment;
  if(toolTaskLinked)next.settings.toolTask={...next.settings.toolTask,orderId:'',step:undefined,recordId:''};
  return {state:next,snapshot,order};
 }

 function restoreOrder(source,snapshot){
  if(!snapshot?.order?.id)throw new Error('找不到这笔订单的撤销记录');
  const next=clone(source||{});
  if(!Array.isArray(next.orders))next.orders=[];
  if(!next.orders.some(order=>order?.id===snapshot.order.id)){
   const index=Math.max(0,Math.min(Number(snapshot.index)||0,next.orders.length));
   next.orders.splice(index,0,clone(snapshot.order));
  }
  if(snapshot.selectedOrderId)next.selectedOrderId=snapshot.selectedOrderId;
  if(Array.isArray(snapshot.quickEntries))next.quickEntries=clone(snapshot.quickEntries);
  if(snapshot.quickActiveSegment)next.quickActiveSegment=clone(snapshot.quickActiveSegment);
  if(snapshot.toolTask)next.settings.toolTask=clone(snapshot.toolTask);
  return next;
 }

 return {deleteOrder,restoreOrder};
});
