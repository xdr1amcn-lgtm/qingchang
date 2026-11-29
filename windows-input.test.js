const test=require('node:test');
const assert=require('node:assert/strict');
const {handleLineForTest}=require('./windows-input');

test('Windows helper events map keyboard, mouse and cancellation without swallowing input',()=>{
 const events=[];
 handleLineForTest('EVENT\tTRIGGER\tquickStart\tF6\t100',event=>events.push(event));
 handleLineForTest('EVENT\tCAPTURE\tMouse4\t101',event=>events.push(event));
 handleLineForTest('EVENT\tCANCEL',event=>events.push(event));
 handleLineForTest('EVENT\tHEALTH\thook-reinstalled\t已自动重装\t102',event=>events.push(event));
 assert.deepEqual(events,[
  {type:'trigger',action:'quickStart',key:'F6',at:100},
  {type:'capture',key:'Mouse4',at:101},
  {type:'cancel'},
  {type:'health',state:'hook-reinstalled',message:'已自动重装',at:102}
 ]);
});
