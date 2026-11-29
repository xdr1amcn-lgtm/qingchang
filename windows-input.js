const {spawn}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
const {EventEmitter}=require('node:events');

function parseEventLine(line){
 if(!String(line).startsWith('EVENT\t'))return null;
 const parts=String(line).split('\t');
 if(parts[1]==='READY')return {type:'ready'};
 if(parts[1]==='TRIGGER'&&parts[2])return {type:'trigger',action:parts[2],key:parts[3]||'',at:Number(parts[4])||Date.now()};
 if(parts[1]==='CAPTURE'&&parts[2])return {type:'capture',key:parts[2],at:Number(parts[3])||Date.now()};
 if(parts[1]==='CANCEL')return {type:'cancel'};
 if(parts[1]==='HEALTH'&&parts[2]){
  return {
   type:'health',state:parts[2],message:parts.slice(3,-1).join('\t')||parts[3]||'',
   at:Number(parts.at(-1))||Date.now()
  };
 }
 if(parts[1]==='ERROR')return {type:'error',message:parts.slice(2).join('\t')||'输入监听失败'};
 return null;
}

function createWindowsInput({scriptPath,spawnProcess=spawn,powershellPath=null,logPath=''}={}){
 const executable=powershellPath||path.join(process.env.WINDIR||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
 const events=new EventEmitter();
 let child=null,startPromise=null,buffer='',lastError='';
 function emit(event){try{events.emit('event',event);}catch(error){console.error('快捷键事件处理失败：',error.message);}}
 function appendLog(line){
  if(!logPath||!line)return;
  try{
   fs.mkdirSync(path.dirname(logPath),{recursive:true});
   fs.appendFileSync(logPath,`${new Date().toISOString()} ${String(line)}\n`,'utf8');
  }catch(error){console.error('快捷键日志写入失败：',error.message);}
 }
 function handleLine(line){
  const event=parseEventLine(line);
  if(!event)return;
  if(event.type==='health')appendLog(line);
  emit(event);
 }
 function start(){
  if(child&&child.exitCode===null)return startPromise||Promise.resolve();
  if(startPromise)return startPromise;
  lastError='';buffer='';
  startPromise=new Promise((resolve,reject)=>{
   let settled=false;
   let readyTimer=null;
   const finish=(error)=>{if(settled)return;settled=true;clearTimeout(readyTimer);if(error)reject(error);else resolve();};
   if(!scriptPath||!fs.existsSync(scriptPath)){finish(new Error('输入监听组件缺失，请重新安装轻场'));return;}
   try{
    child=spawnProcess(executable,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',scriptPath],{
     windowsHide:true,stdio:['pipe','pipe','pipe']
    });
   }catch(error){finish(new Error(`无法启动输入监听：${error.message}`));return;}
   child.stdout.setEncoding('utf8');
   child.stderr.setEncoding('utf8');
   child.stdout.on('data',chunk=>{
    buffer+=chunk;
    const lines=buffer.replace(/\r/g,'\n').split('\n');
    buffer=lines.pop()||'';
    for(const line of lines){
     if(!line)continue;
     if(line==='EVENT\tREADY')finish();
     handleLine(line);
    }
   });
   child.stderr.on('data',chunk=>{
    lastError=(lastError+chunk.toString('utf8')).slice(-4000);
   });
   child.on('error',error=>{
    finish(new Error(`输入监听无法启动：${error.message}`));
    emit({type:'error',message:lastError||error.message});
   });
   child.on('exit',code=>{
    const error=lastError.trim();
    child=null;
    if(!settled)finish(new Error(error||`输入监听异常退出（${code}）`));
    else if(code!==0)emit({type:'error',message:error||`输入监听异常退出（${code}）`});
    else emit({type:'exit'});
    startPromise=null;
   });
   readyTimer=setTimeout(()=>{
    if(!settled){
     try{child?.kill();}catch{}
     finish(new Error(lastError.trim()||'输入监听启动超时'));
    }
   },6500);
  }).finally(()=>{startPromise=null;});
  return startPromise;
 }
 function command(line){
  if(!child||child.exitCode!==null)throw new Error('输入监听尚未启动');
  child.stdin.write(line+'\n','utf8');
 }
 async function configure(bindings=[]){
  await start();
  const text=(bindings||[]).map(item=>`${item.action}\t${item.key}\t${item.scope}`).join('\n');
  command(`configure\t${Buffer.from(text,'utf8').toString('base64')}`);
 }
 async function capture(){await start();command('cancel-capture');command('capture');}
 async function cancelCapture(){if(child&&child.exitCode===null)command('cancel-capture');}
 async function setPaused(value){if(child&&child.exitCode===null)command(`pause\t${value?'on':'off'}`);}
 function stop(){if(!child)return;try{child.stdin.write('quit\n');}catch{}try{child.kill();}catch{}child=null;startPromise=null;}
 return {events,start,configure,capture,cancelCapture,setPaused,stop,isRunning:()=>!!child&&child.exitCode===null,error:()=>lastError};
}

module.exports={
 createWindowsInput,parseEventLine,
 handleLineForTest:(line,emit)=>{const event=parseEventLine(line);if(event)emit(event);}
};
