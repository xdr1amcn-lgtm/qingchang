const fs=require('node:fs');
const path=require('node:path');

function createQuickFeedbackService({
  logPath,
  beep,
  now=Date.now,
  minBeepIntervalMs=1500
}={}){
  if(typeof beep!=='function')throw new TypeError('beep 必须是函数');
  const interval=Math.max(0,Number(minBeepIntervalMs)||0);
  let lastBeepAt=0;
  let hasBeeped=false;

  function appendLog(record){
    if(!logPath)return false;
    try{
      fs.mkdirSync(path.dirname(logPath),{recursive:true});
      fs.appendFileSync(logPath,`${JSON.stringify(record)}\n`,'utf8');
      return true;
    }catch(error){
      console.error('快捷键反馈日志写入失败：',error.message);
      return false;
    }
  }

  function dispatch({title='轻场快速记账',body='',beep:beepRequested=false}={}){
    const at=Number(now())||0;
    const requested=beepRequested===true;
    const beepEmitted=requested&&(!hasBeeped||at-lastBeepAt>=interval);
    if(beepEmitted){
      hasBeeped=true;
      lastBeepAt=at;
      beep();
    }
    const logged=appendLog({
      at:new Date(at).toISOString(),
      title:String(title||''),
      beepRequested:requested,
      beepEmitted,
      beepThrottled:requested&&!beepEmitted
    });
    return {beepRequested:requested,beepEmitted,beepThrottled:requested&&!beepEmitted,logged};
  }

  return {dispatch};
}

module.exports={createQuickFeedbackService};
