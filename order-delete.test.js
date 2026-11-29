const test=require('node:test');
const assert=require('node:assert/strict');
const Delete=require('./order-delete');
const Flow=require('./order-flow');
const Domain=require('./domain');
const Rental=require('./rental-model');

function makeState(status='已完成'){
 const order={
  id:'order-delete-1',
  name:'待删除订单',
  status,
  billingMode:'rental',
  billingBasis:'asset',
  income:200,
  expenses:10,
  actualRentalFee:30,
  activeSegmentId:'segment-1',
  createdAt:'2026-11-27T01:00:00.000Z',
  completedAt:['已完成','已取消'].includes(status)?'2026-11-27T03:00:00.000Z':undefined,
  cancellationSettlement:status==='已取消'?'confirmed':undefined,
  segments:[{
   id:'segment-1',
   accountName:'租用号 A',
   rentalLeaseId:'lease-1',
   useStartedAt:'2026-11-27T01:00:00.000Z',
   useEndedAt:'2026-11-27T03:00:00.000Z'
  }]
 };
 return {
  version:1,
  selectedOrderId:order.id,
  orders:[order,{
   id:'other-order',
   name:'其他订单',
   status:'已完成',
   billingMode:'none',
   income:50,
   expenses:0,
   segments:[],
   completedAt:'2026-11-27T03:00:00.000Z'
  }],
  rentalLeases:[{
   id:'lease-1',
   accountName:'租号资料',
   loginAccount:'demo',
   platform:'微信区',
   region:'国服',
   rentedAt:'2026-11-20'
  }],
  quickEntries:[{id:'quick-1',orderId:order.id,segments:[]},{id:'quick-2',orderId:'',segments:[]}],
  settings:{toolTask:{page:'settlement',orderId:order.id,step:3,recordId:'segment-1'}},
  clips:[{id:'clip-1',sessionId:'session-1'}],
  recordings:[{id:'video-1',sessionId:'session-1'}]
 };
}

test('deleting an order removes every order-derived total while preserving unrelated data',()=>{
 const source=makeState();
 const before=Flow.settled(source.orders[0])?Domain.netIncome(source.orders[0])+Domain.netIncome(source.orders[1]):null;
 const result=Delete.deleteOrder(source,'order-delete-1');
 assert.equal(before,210);
 assert.deepEqual(result.state.orders.map(order=>order.id),['other-order']);
 assert.equal(result.state.selectedOrderId,'');
  assert.deepEqual(result.state.quickEntries.map(entry=>entry.id),['quick-2']);
 assert.equal(result.state.rentalLeases.length,1);
 assert.equal(result.state.clips.length,1);
 assert.equal(result.state.recordings.length,1);
 assert.equal(result.state.settings.toolTask.orderId,'');
 assert.equal(Domain.netIncome(result.state.orders[0]),50);
});

test('every order status can be deleted',()=>{
 for(const status of ['未开始','进行中','已暂停','待结算','已完成','已取消']){
  const result=Delete.deleteOrder(makeState(status),'order-delete-1');
  assert.equal(result.state.orders.length,1,status);
  assert.equal(result.order.status,status,status);
 }
});

test('undo restores the exact order snapshot, position, selection and linked quick entry',()=>{
 const source=makeState();
 const deleted=Delete.deleteOrder(source,'order-delete-1');
 const restored=Delete.restoreOrder(deleted.state,deleted.snapshot);
 assert.deepEqual(restored.orders,source.orders);
 assert.equal(restored.selectedOrderId,source.selectedOrderId);
  assert.deepEqual(restored.quickEntries,source.quickEntries);
 assert.deepEqual(restored.settings.toolTask,source.settings.toolTask);
});

test('deleting an active order releases its rental lease and undo reserves it again',()=>{
 const source=makeState('进行中');
 const lease=source.rentalLeases[0];
 assert.equal(Rental.status(source,lease).key,'in-use');
 const deleted=Delete.deleteOrder(source,'order-delete-1');
 assert.equal(Rental.status(deleted.state,lease).key,'available');
 const restored=Delete.restoreOrder(deleted.state,deleted.snapshot);
 assert.equal(Rental.status(restored,lease).key,'in-use');
});

test('unknown or repeated deletion fails without changing the source',()=>{
 const source=makeState();
 const deleted=Delete.deleteOrder(source,'order-delete-1');
 assert.throws(()=>Delete.deleteOrder(deleted.state,'order-delete-1'),/不存在/);
 assert.equal(source.orders.length,2);
});
