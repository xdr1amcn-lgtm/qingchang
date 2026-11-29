const path=require('node:path');
const fields=require('./monitor-fields');
const telemetry=require('./douyin-telemetry');
const {create:createAlerts,normalize:normalizeAlerts}=require('./monitor-alerts');
const {createCollector}=require('./frame-monitor');
function boundsFor(display,top=0,count=4){const b=display.bounds,width=Math.min(Math.max(980,count*132),Math.max(320,b.width-40));return {x:Math.round(b.x+(b.width-width)/2),y:b.y+Math.min(100,Math.max(0,top)),width,height:38*Math.ceil(count/Math.max(1,Math.floor(width/120)))};}
function createScreenMonitor({BrowserWindow,screen,globalShortcut,executable,appDataDirectory,listProcesses,sampleHardware=async()=>null,loadConfig=()=>({}),saveConfig=()=>{},onChange=()=>{},onAlert=()=>{},clock=Date.now,collectorFactory=createCollector,readLive=telemetry.readSnapshot,liveSource=null}){
 let config={displayId:'primary',opacity:1,top:0,gpuId:'auto',liveSource:'douyin',shortcut:'Ctrl+Shift+F10',...loadConfig()},overlay=null,timer=null,enabled=false,visible=false,suspended=false,selected=null,game={state:'waiting',fps:null,frameMs:null},live={available:false,state:'waiting'},lastLive=0,lastScan=0,scanBusy=false,registered='',shuttingDown=false;
 if(config.overlayEdgeVersion!==1)config.top=0;config.overlayEdgeVersion=1;
 config.gpuId=typeof config.gpuId==='string'&&config.gpuId.length<=350?config.gpuId:'auto';config.fields=fields.normalize(config.fields);config.alerts=normalizeAlerts(config.alerts);
 const alerts=createAlerts({clock,onAlert});alerts.configure(config.alerts);let alertLayout=false;
 let hardware=null,hardwareBusy=false,lastHardware=0;
 let epoch=0,starting=null,scanTask=null;
 const collector=collectorFactory(executable,()=>publish(),async pid=>{const target=(await listProcesses()).find(x=>x.pid===pid);return !!target?.started&&target.started===selected?.started&&target.name===selected?.name;});
 function status(){return {enabled,visible,suspended,config,selected,game,live,hardware,alerts:alerts.status(),displays:screen.getAllDisplays().map(x=>({id:String(x.id),label:x.label||`${x.bounds.width} × ${x.bounds.height}`}))};}
 function publish(){game=collector.read();if(game.state==='exited')selected=null;const value=status();if(overlay&&!overlay.isDestroyed())overlay.webContents.send('monitor:update',value);onChange(value);return value;}
 function display(){return screen.getAllDisplays().find(x=>String(x.id)===String(config.displayId))||screen.getPrimaryDisplay();}
 function position(){if(overlay&&!overlay.isDestroyed()){const bounds=boundsFor(display(),config.top,config.fields.length);bounds.height+=alerts.status().active.length?30:0;overlay.setBounds(bounds);overlay.setOpacity(config.opacity);}}
 async function toggleVisibility(){if(!enabled)return false;if(suspended)await resumeIdleResources();if(visible){overlay?.hide();visible=false;}else{overlay?.showInactive();visible=true;}publish();return visible;}
 function registerHotkey(){if(!globalShortcut)return false;if(registered)globalShortcut.unregister(registered);registered='';const key=config.shortcut;if(!globalShortcut.register(key,()=>toggleVisibility()))throw new Error('监测条快捷键已被占用，请换一个组合');registered=key;return true;}
 async function configure(input){const before=config,next={...config,...input};if(typeof next.gpuId!=='string'||!next.gpuId||next.gpuId.length>350)throw Error('显卡选择无效');if(!['douyin','obs'].includes(next.liveSource))throw Error('请选择直播伴侣或 OBS 监测来源');next.fields=fields.normalize(next.fields);next.alerts=normalizeAlerts(next.alerts);next.opacity=Number(next.opacity);next.top=Number(next.top);if(!Number.isFinite(next.opacity)||next.opacity<.4||next.opacity>1||!Number.isFinite(next.top)||next.top<0||next.top>100||typeof next.shortcut!=='string'||!/^[A-Za-z0-9+]{2,64}$/.test(next.shortcut))throw new Error('监测条设置无效');config=next;try{registerHotkey();saveConfig(config);}catch(error){config=before;try{registerHotkey();}catch{}throw error;}if(JSON.stringify(config.alerts)!==JSON.stringify(before.alerts)||config.liveSource!==before.liveSource){alerts.configure(config.alerts);live={source:config.liveSource,available:false,state:'waiting'};if(enabled&&!suspended)liveSource?.start(config);}if(config.gpuId!==before.gpuId){hardware=null;lastHardware=0;alerts.resetHardware();}const detailed=value=>value.fields.some(key=>key==='nativeFps'||key==='generatedFps');if(enabled&&!suspended&&selected&&detailed(config)!==detailed(before))await collector.start(selected.pid,{detailed:detailed(config)});position();return publish();}
 async function attach(pid=0,current=()=>true){const items=await listProcesses();if(!current())return;const target=pid?items.find(x=>x.pid===pid):items.find(x=>/^DeltaForce/i.test(x.name));if(pid&&!target)throw new Error('游戏进程已退出，请刷新列表');selected=target||null;if(target)await collector.start(target.pid,{detailed:config.fields.some(key=>key==='nativeFps'||key==='generatedFps')});}
 async function tick(){if(!enabled||suspended||shuttingDown)return;const now=clock();if(!hardwareBusy&&now-lastHardware>=2000){hardwareBusy=true;lastHardware=now;const mine=epoch,gpuId=config.gpuId;Promise.resolve().then(()=>enabled&&mine===epoch?sampleHardware([...new Set([...config.fields,'cpuTemp','cpuClock'])],{gpuId}):null).then(value=>{if(enabled&&mine===epoch&&gpuId===config.gpuId){hardware=value;publish();}}).catch(()=>{if(mine===epoch)hardware=null;}).finally(()=>{hardwareBusy=false;});}if(now-lastLive>=2000){lastLive=now;live=liveSource?liveSource.read(config):readLive(appDataDirectory,now);}if(!selected&&now-lastScan>=10000&&!scanBusy){lastScan=now;scanBusy=true;const mine=epoch;scanTask=attach(0,()=>enabled&&mine===epoch);try{await scanTask;}catch{}finally{scanBusy=false;scanTask=null;}}if(enabled){game=collector.read();const a=alerts.update({game,live,selected,hardware});const expanded=!!a.active.length;if(expanded!==alertLayout){alertLayout=expanded;position();}publish();}}
 async function startImpl(pid=0){if(!Number.isInteger(pid)||pid<0)throw new Error('游戏进程无效');const mine=++epoch;await stopInternal();if(mine!==epoch)return status();shuttingDown=false;suspended=false;try{await attach(pid,()=>mine===epoch);}catch(error){if(pid)throw error;selected=null;}if(mine!==epoch){await collector.stop();return status();}enabled=true;live={source:config.liveSource,available:false,state:'waiting'};liveSource?.start(config);alerts.start();alertLayout=false;hardware=null;lastHardware=0;lastLive=0;lastScan=Date.now();
  overlay=new BrowserWindow({...boundsFor(display(),config.top,config.fields.length),frame:false,thickFrame:false,minWidth:1,minHeight:1,transparent:true,resizable:false,movable:false,focusable:false,skipTaskbar:true,show:false,hasShadow:false,webPreferences:{preload:path.join(__dirname,'monitor-preload.js'),contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  overlay.setAlwaysOnTop(true,'screen-saver');overlay.setIgnoreMouseEvents(true,{forward:true});overlay.setOpacity(config.opacity);overlay.on('closed',()=>{overlay=null;visible=false;});await overlay.loadFile(path.join(__dirname,'monitor-overlay.html'));if(!enabled||mine!==epoch){overlay?.destroy();return status();}position();overlay.showInactive();visible=true;timer=setInterval(()=>tick().catch(()=>{}),500);timer.unref?.();await tick();return publish();
 }
 async function stopInternal(){enabled=false;suspended=false;liveSource?.stop();hardware=null;live={source:config.liveSource,available:false,state:'stopped'};alerts.stop();alertLayout=false;visible=false;clearInterval(timer);timer=null;if(overlay&&!overlay.isDestroyed())overlay.destroy();overlay=null;selected=null;sampleHardware.stop?.();await collector.stop();return publish();}
 async function suspendIdleResources(){
  if(suspended)return status();
  suspended=true;clearInterval(timer);timer=null;liveSource?.stop();sampleHardware.stop?.();await collector.stop();
  return publish();
 }
 async function resumeIdleResources(){
  if(!suspended||shuttingDown)return status();
  suspended=false;
  if(!enabled)return publish();
  liveSource?.start(config);
  if(selected)await collector.start(selected.pid,{detailed:config.fields.some(key=>key==='nativeFps'||key==='generatedFps')});
  clearInterval(timer);timer=setInterval(()=>tick().catch(()=>{}),500);timer.unref?.();await tick();
  return publish();
 }
 function start(pid){if(starting)return starting;starting=startImpl(pid).catch(async error=>{await stopInternal();throw error;}).finally(()=>{starting=null;});return starting;}
 async function stop(){epoch++;if(starting)await starting.catch(()=>{});if(scanTask)await scanTask.catch(()=>{});return stopInternal();}
 screen.on('display-metrics-changed',position);screen.on('display-removed',position);
 return {status,publish,registerHotkey,toggleVisibility,configure,start,stop,suspendIdleResources,resumeIdleResources,muteAlerts(muted=true){muted?alerts.mute():alerts.unmute();return publish();},async probeHardware(){const mine=epoch,gpuId=config.gpuId;const value=sampleHardware.probe?await sampleHardware.probe({gpuId}):await sampleHardware(['cpuTemp','cpuClock'],{gpuId});if(mine===epoch&&gpuId===config.gpuId)hardware=value;return publish();},async shutdown(){shuttingDown=true;await stop();if(registered&&globalShortcut)globalShortcut.unregister(registered);}};
}
module.exports={boundsFor,createScreenMonitor};
