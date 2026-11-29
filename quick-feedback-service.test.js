const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createQuickFeedbackService}=require('./quick-feedback-service');

test('quick feedback logs the sound decision and throttles repeated beeps',()=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'qingchang-feedback-'));
  const logPath=path.join(directory,'logs','quick-feedback.log');
  let now=1000;
  let beeps=0;
  try{
    const service=createQuickFeedbackService({logPath,now:()=>now,minBeepIntervalMs:1500,beep:()=>{beeps++;}});
    assert.deepEqual(service.dispatch({title:'第一次',body:'有声音',beep:true}),{
      beepRequested:true,beepEmitted:true,beepThrottled:false,logged:true
    });
    now=1600;
    assert.deepEqual(service.dispatch({title:'第二次',body:'立即连响',beep:true}),{
      beepRequested:true,beepEmitted:false,beepThrottled:true,logged:true
    });
    now=2600;
    assert.equal(service.dispatch({title:'安静提示',body:'不响',beep:false}).beepEmitted,false);
    now=2600;
    assert.equal(service.dispatch({title:'冷却结束',body:'可以响',beep:true}).beepEmitted,true);
    assert.equal(beeps,2);

    const records=fs.readFileSync(logPath,'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(records.length,4);
    assert.deepEqual(records.map(item=>item.beepRequested),[true,true,false,true]);
    assert.deepEqual(records.map(item=>item.beepEmitted),[true,false,false,true]);
    assert.equal(records[1].beepThrottled,true);
    assert.equal(records[1].title,'第二次');
    assert.match(records[0].at,/Z$/);
  }finally{
    fs.rmSync(directory,{recursive:true,force:true});
  }
});
