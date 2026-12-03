(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.QingchangHighlightCutModel=api;
})(typeof globalThis!=='undefined'?globalThis:this,()=>{
 const PRE_ROLL_SEC=1.8;
 const POST_ROLL_SEC=1.5;
 const ASSIST_WINDOW_SEC=1.8;
 const MERGE_GAP_SEC=3.5;
 const MIN_SEGMENT_SEC=0.5;
 const RATE_PRESETS=[1,1.1];
 const TYPE_PRIORITY={knock:1,kill:2,squad_wipe:3};
 const TYPE_LABELS={knock:'击倒',kill:'击败',squad_wipe:'灭队'};
 const EXCLUSION_LABELS={assist:'助攻',ai:'AI 小兵',settlement:'结算误报'};
 const ENHANCE_FRAME_MODES={
  original:{id:'original',name:'原片快出',description:'素材原来啥样就啥样，几秒导出',targetFps:0},
  platform60:{id:'platform60',name:'平台顶配',description:'补到 60 帧，吃满抖音 / B 站高清高帧规格，清晰又丝滑',targetFps:60},
  high120:{id:'high120',name:'高帧直出',description:'补到 120 帧直接输出，本地高刷屏看或进剪映二剪最爽',targetFps:120}
 };
 const ENDING_STYLES=['clean-dark','black-glow'];
 const ENDING_SFX_IDS=['bass-drop','time-stop','heartbeat','none','custom'];
 const ACTION_SOURCE=/(灭队|击败|击倒)/g;
 const ASSIST_RE=/(?:[协办力]|助)助?击败|协助击败|助攻/;
 const SETTLEMENT_RE=/击败干员|战损比|撤离率|行动总结|带出价值/;
 const AI_RE=/阿萨拉|哈夫克|士兵|盾兵|机枪兵|狙击兵|喷火兵|突击兵|火箭兵|首领护卫|卫队|游荡者|小兵/;
 const DISTANCE_RE=/远距离\s*\d+(?:\.\d+)?\s*米?/i;

 function finite(value,fallback=0){const number=Number(value);return Number.isFinite(number)?number:fallback;}
 function clamp(value,min,max){return Math.min(max,Math.max(min,finite(value,min)));}
 function round(value,digits=3){const scale=10**digits;return Math.round(finite(value)*scale)/scale;}
 function normalizeText(value){
  return String(value??'')
   .replace(/[Ａ-Ｚａ-ｚ０-９]/g,char=>String.fromCharCode(char.charCodeAt(0)-0xfee0))
   .replace(/[\u200b-\u200d\ufeff]/g,'')
   .replace(/[，,。；;：:、|/\\()[\]{}【】<>《》]/g,'')
   .replace(/\s+/g,'')
   .trim();
 }
 function typeLabel(type){return TYPE_LABELS[type]||'高光';}
 function exclusionLabel(reason){return EXCLUSION_LABELS[reason]||'误报';}
 function hasPlayerName(text,action=''){
  const normalized=normalizeText(text);
  const at=action?normalized.lastIndexOf(action):-1;
  if(at<0)return false;
  let tail=normalized.slice(at+action.length).replace(/^了/,'');
  const distance=tail.search(DISTANCE_RE);
  if(distance>=0)tail=tail.slice(0,distance);
  tail=tail.replace(AI_RE,'').replace(/^(?:干员|敌人|目标|玩家)/,'');
  return /[\u3400-\u9fffA-Za-z0-9_-]{1,24}/u.test(tail);
 }
 function classifyBanner(value){
  const text=normalizeText(value);
  if(!text)return {kind:'none',included:false,excludedReason:'',label:'',text};
  if(/灭队/.test(text))return {kind:'squad_wipe',included:true,excludedReason:'',label:TYPE_LABELS.squad_wipe,text};
  if(ASSIST_RE.test(text))return {kind:'assist',included:false,excludedReason:'assist',label:EXCLUSION_LABELS.assist,text};
  if(SETTLEMENT_RE.test(text))return {kind:'settlement',included:false,excludedReason:'settlement',label:EXCLUSION_LABELS.settlement,text};
  const hasKnock=/击倒/.test(text);
  const hasKill=/击败/.test(text);
  if(!hasKnock&&!hasKill)return {kind:'none',included:false,excludedReason:'',label:'',text};
  if(AI_RE.test(text)||(DISTANCE_RE.test(text)&&!hasPlayerName(text,hasKill?'击败':'击倒'))){
   return {kind:hasKill?'kill':'knock',included:false,excludedReason:'ai',label:EXCLUSION_LABELS.ai,text};
  }
  const kind=hasKill?'kill':'knock';
  return {kind,included:true,excludedReason:'',label:TYPE_LABELS[kind],text};
 }
 function eventFromFrames(frames){
  const rows=(Array.isArray(frames)?frames:[]).filter(item=>item&&item.text);
  if(!rows.length)return null;
  const texts=[...new Set(rows.map(item=>String(item.text).trim()).filter(Boolean))];
  const classifications=rows.map(item=>item.classification||classifyBanner(item.text));
  const substantive=classifications.filter(item=>item.kind!=='none');
  if(!substantive.length)return null;
  const squad=substantive.find(item=>item.kind==='squad_wipe');
  const settlement=substantive.find(item=>item.excludedReason==='settlement');
  const assist=substantive.find(item=>item.excludedReason==='assist');
  const accepted=substantive.filter(item=>item.included&&item.kind!=='settlement'&&item.kind!=='assist');
  let kind=squad?.kind||accepted.sort((a,b)=>(TYPE_PRIORITY[b.kind]||0)-(TYPE_PRIORITY[a.kind]||0))[0]?.kind||substantive.find(item=>TYPE_PRIORITY[item.kind])?.kind||'';
  let included=!!squad||accepted.length>0;
  let excludedReason='';
  if(!squad&&settlement){included=false;excludedReason='settlement';kind=settlement.kind;}
  else if(!squad&&assist){included=false;excludedReason='assist';kind='assist';}
  else if(!included&&substantive.every(item=>item.excludedReason==='ai')){excludedReason='ai';}
  if(!kind||!TYPE_PRIORITY[kind])kind=included?'kill':(excludedReason==='assist'?'assist':'kill');
  let startSec=Infinity,endSec=-Infinity;
  for(let index=0;index<rows.length;index++){
   const timeSec=finite(rows[index].timeSec);
   if(timeSec<startSec)startSec=timeSec;
   if(timeSec>endSec)endSec=timeSec;
  }
  return {
   startSec:round(startSec),
   endSec:round(Math.max(startSec,endSec)),
   kind,
   included,
   excludedReason,
   label:included?typeLabel(kind):exclusionLabel(excludedReason),
   text:texts.join(' / '),
   sourcePath:String(rows[0].sourcePath||''),
   sourceFileName:String(rows[0].sourceFileName||''),
   sourceDurationSec:finite(rows[0].sourceDurationSec),
   frameCount:rows.length
  };
 }
 function eventsFromSamples(samples,{durationSec=0,sampleFps=2}={}){
  // At one frame per second the next observed banner after a single
  // unreadable frame is two seconds away, even if the banner never vanished.
  const joinGap=sampleFps===1?2:ASSIST_WINDOW_SEC;
  const rows=(Array.isArray(samples)?samples:[])
   .map((sample,index)=>({
    ...sample,
    timeSec:finite(sample?.timeSec,-1),
    text:String(sample?.text||'').trim(),
    sourcePath:String(sample?.sourcePath||''),
    sourceFileName:String(sample?.sourceFileName||'')
   }))
   .filter(sample=>sample.timeSec>=0&&sample.text)
   .map((sample,index)=>({...sample,index,classification:classifyBanner(sample.text)}))
   .filter(sample=>sample.classification.kind!=='none'||sample.classification.excludedReason)
   .sort((a,b)=>a.timeSec-b.timeSec||a.index-b.index);
  const groups=[];
  for(const row of rows){
   const last=groups.at(-1);
   const lastHasAssist=last?.rows.some(item=>item.classification?.excludedReason==='assist')===true;
   const startsSeparateSquadWipe=lastHasAssist&&row.classification.kind==='squad_wipe';
   if(last&&!startsSeparateSquadWipe&&last.sourcePath===row.sourcePath&&row.timeSec-last.endSec<=joinGap+1e-6){
    last.rows.push(row);
    last.endSec=row.timeSec;
   }else{
    groups.push({sourcePath:row.sourcePath,endSec:row.timeSec,rows:[row]});
   }
  }
  return groups.map(group=>eventFromFrames(group.rows)).filter(Boolean).map((event,index)=>{
   const sourceDuration=finite(event.sourceDurationSec,durationSec);
   const max=maxOut(event.endSec,sourceDuration);
   return {...event,id:`event-${index+1}`,endSec:round(Math.min(sourceDuration||max,event.endSec))};
  });
 }
 function maxOut(endSec,durationSec){return finite(endSec)+POST_ROLL_SEC}
 function makeSegment(event,{
  id='',
  fireSec=null,
  durationSec=0,
  sourcePath='',
  sourceFileName='',
  width=0,
  height=0,
  fps=0,
  bannerPath='',
 bannerUrl='',
 thumbnailPath='',
 thumbnailUrl='',
  sampleFps=2,
 hasAudio=true
 }={}){
  const duration=finite(durationSec,event?.sourceDurationSec);
  if(!event||!duration||duration<MIN_SEGMENT_SEC)return null;
  const fallbackFire=Math.max(0,finite(event.startSec)-0.7);
  const fireDetected=fireSec!=null&&fireSec!==''&&Number.isFinite(Number(fireSec));
  const fire=fireDetected?Number(fireSec):fallbackFire;
  let inSec=clamp(fire-PRE_ROLL_SEC,0,Math.max(0,duration-MIN_SEGMENT_SEC));
  // One-second sampling loses half a second of tail precision versus the
  // dense scan. Keep that footage in the clip without moving the event time.
  const tailAllowance=sampleFps===1?.5:0;
  let outSec=clamp(finite(event.endSec)+POST_ROLL_SEC+tailAllowance,inSec+MIN_SEGMENT_SEC,duration);
  if(outSec-inSec<MIN_SEGMENT_SEC){
   if(inSec+MIN_SEGMENT_SEC<=duration)outSec=inSec+MIN_SEGMENT_SEC;
   else inSec=Math.max(0,duration-MIN_SEGMENT_SEC);
  }
  return {
   id:String(id||event.id||''),
   eventId:String(event.id||''),
   sourcePath:String(sourcePath||event.sourcePath||''),
   sourceFileName:String(sourceFileName||event.sourceFileName||''),
   sourceDurationSec:round(duration),
   width:Math.max(0,Math.round(finite(width))),
   height:Math.max(0,Math.round(finite(height))),
   fps:round(Math.max(0,finite(fps)),3),
   kind:TYPE_PRIORITY[event.kind]?event.kind:'kill',
   label:typeLabel(event.kind),
   inSec:round(inSec),
   outSec:round(outSec),
   selected:true,
   fireSec:round(fire),
   fireDetected,
   eventSec:round(event.startSec),
   bannerPath:String(bannerPath||''),
   bannerUrl:String(bannerUrl||''),
   thumbnailPath:String(thumbnailPath||''),
   thumbnailUrl:String(thumbnailUrl||''),
   hasAudio:hasAudio!==false,
   ocrText:String(event.text||''),
   mergeCount:Math.max(1,Number(event.frameCount)||1)
  };
 }
 function mergeSegments(segments){
  const ordered=(Array.isArray(segments)?segments:[])
   .map(normalizeSegment).filter(Boolean)
   .sort((a,b)=>a.sourcePath.localeCompare(b.sourcePath,'zh-CN')||a.inSec-b.inSec);
  const output=[];
  for(const segment of ordered){
   const previous=output.at(-1);
   if(previous&&previous.sourcePath===segment.sourcePath&&segment.inSec-previous.outSec<=MERGE_GAP_SEC+1e-6){
    previous.outSec=Math.max(previous.outSec,segment.outSec);
    previous.kind=(TYPE_PRIORITY[segment.kind]||0)>(TYPE_PRIORITY[previous.kind]||0)?segment.kind:previous.kind;
    previous.label=typeLabel(previous.kind);
    previous.ocrText=[...new Set([previous.ocrText,segment.ocrText].filter(Boolean))].join(' / ');
    previous.mergeCount+=Math.max(1,Number(segment.mergeCount)||1);
    previous.hasAudio=previous.hasAudio!==false&&segment.hasAudio!==false;
    if(segment.bannerUrl&&!previous.bannerUrl){previous.bannerUrl=segment.bannerUrl;previous.bannerPath=segment.bannerPath;}
    if(segment.thumbnailUrl&&!previous.thumbnailUrl){previous.thumbnailUrl=segment.thumbnailUrl;previous.thumbnailPath=segment.thumbnailPath;}
   }else{
    output.push({...segment});
   }
  }
  return output.map((segment,index)=>({...segment,id:`clip-${index+1}`}));
 }
 function normalizeSegment(value){
  if(!value||typeof value!=='object')return null;
  const duration=finite(value.sourceDurationSec);
  let inSec=clamp(value.inSec,0,Math.max(0,duration));
  let outSec=clamp(value.outSec,inSec,duration);
  if(duration<MIN_SEGMENT_SEC)return null;
  if(outSec-inSec<MIN_SEGMENT_SEC){
   if(inSec+MIN_SEGMENT_SEC<=duration)outSec=inSec+MIN_SEGMENT_SEC;
   else inSec=Math.max(0,duration-MIN_SEGMENT_SEC),outSec=duration;
  }
  return {
   id:String(value.id||''),
   eventId:String(value.eventId||''),
   sourcePath:String(value.sourcePath||''),
   sourceFileName:String(value.sourceFileName||''),
   sourceDurationSec:round(duration),
   width:Math.max(0,Math.round(finite(value.width))),
   height:Math.max(0,Math.round(finite(value.height))),
   fps:round(Math.max(0,finite(value.fps)),3),
   kind:TYPE_PRIORITY[value.kind]?value.kind:'kill',
   label:typeLabel(value.kind),
   inSec:round(inSec),
   outSec:round(outSec),
   selected:value.selected!==false,
   fireSec:round(Math.max(0,finite(value.fireSec))),
   fireDetected:value.fireDetected===true,
   eventSec:value.eventSec!==null&&value.eventSec!==undefined&&String(value.eventSec).trim()!==''&&Number.isFinite(Number(value.eventSec))
    ?round(Number(value.eventSec))
    :null,
   bannerPath:String(value.bannerPath||''),
   bannerUrl:String(value.bannerUrl||''),
   thumbnailPath:String(value.thumbnailPath||''),
   thumbnailUrl:String(value.thumbnailUrl||''),
   hasAudio:value.hasAudio!==false,
   ocrText:String(value.ocrText||''),
   mergeCount:Math.max(1,Number(value.mergeCount)||1)
  };
 }
 function validateSegment(segment){
  if(!segment||typeof segment!=='object')return {ok:false,error:'片段时长无效'};
  const durationSec=Number(segment.sourceDurationSec),inSec=Number(segment.inSec),outSec=Number(segment.outSec);
  if(!Number.isFinite(durationSec)||durationSec<MIN_SEGMENT_SEC)return {ok:false,error:'片段时长无效'};
  if(!Number.isFinite(inSec)||inSec<0)return {ok:false,error:'入点不能小于 0'};
  if(!Number.isFinite(outSec)||!(inSec<outSec))return {ok:false,error:'入点必须早于出点'};
  if(outSec>durationSec+1e-6)return {ok:false,error:'出点不能超过视频时长'};
  if(outSec-inSec<MIN_SEGMENT_SEC-1e-6)return {ok:false,error:'片段最短不能少于 0.5 秒'};
  const normalized=normalizeSegment(segment);
  if(!normalized)return {ok:false,error:'片段时长无效'};
  if(!(normalized.inSec>=0))return {ok:false,error:'入点不能小于 0'};
  if(!(normalized.inSec<normalized.outSec))return {ok:false,error:'入点必须早于出点'};
  if(normalized.outSec>normalized.sourceDurationSec+1e-6)return {ok:false,error:'出点不能超过视频时长'};
  if(normalized.outSec-normalized.inSec<MIN_SEGMENT_SEC-1e-6)return {ok:false,error:'片段最短不能少于 0.5 秒'};
  return {ok:true,segment:normalized};
 }
 function updateSegment(segments,id,patch={}){
  const rows=Array.isArray(segments)?segments.map(normalizeSegment).filter(Boolean):[];
  const index=rows.findIndex(segment=>segment.id===String(id));
  if(index<0)return {ok:false,error:'片段不存在',segments:rows};
  const requestedIn=Object.prototype.hasOwnProperty.call(patch,'inSec')?finite(patch.inSec,rows[index].inSec):rows[index].inSec;
  const requestedOut=Object.prototype.hasOwnProperty.call(patch,'outSec')?finite(patch.outSec,rows[index].outSec):rows[index].outSec;
  if(requestedIn<0)return {ok:false,error:'入点不能小于 0',segments:rows};
  if(requestedOut>rows[index].sourceDurationSec+1e-6)return {ok:false,error:'出点不能超过视频时长',segments:rows};
  if(requestedIn>=rows[index].sourceDurationSec)return {ok:false,error:'入点必须早于视频结尾',segments:rows};
  if(!(requestedIn<requestedOut))return {ok:false,error:'入点必须早于出点',segments:rows};
  if(requestedOut-requestedIn<MIN_SEGMENT_SEC-1e-6)return {ok:false,error:'片段最短不能少于 0.5 秒',segments:rows};
  const merged={...rows[index],...patch,id:rows[index].id,eventId:rows[index].eventId,sourcePath:rows[index].sourcePath,sourceDurationSec:rows[index].sourceDurationSec};
  const checked=validateSegment(merged);
  if(!checked.ok)return {ok:false,error:checked.error,segments:rows};
  rows[index]=checked.segment;
  return {ok:true,segment:checked.segment,segments:rows};
 }
 function removeSegment(segments,id){
  return (Array.isArray(segments)?segments:[]).map(normalizeSegment).filter(segment=>segment&&segment.id!==String(id));
 }
 function addManualClip(segments,input={}){
  const checked=validateSegment(input);
  if(!checked.ok)return {ok:false,error:checked.error,segments:(Array.isArray(segments)?segments:[]).map(normalizeSegment).filter(Boolean)};
  const rows=(Array.isArray(segments)?segments:[]).map(normalizeSegment).filter(Boolean);
  const requestedId=String(input.id||'').trim();
  let nextId=requestedId||`manual-${rows.length+1}`;
  let suffix=2;
  while(rows.some(row=>row.id===nextId))nextId=`${requestedId||`manual-${rows.length+1}`}-${suffix++}`;
  const segment={...checked.segment,id:nextId,selected:input.selected!==false,label:typeLabel(checked.segment.kind)};
  const at=clamp(Number.isInteger(input.insertAt)?input.insertAt:rows.length,0,rows.length);
  rows.splice(at,0,segment);
  return {ok:true,segment,segments:rows};
 }
 function splitClipAt(segments,id,atSec,{leftId='',rightId=''}={}){
  const rows=(Array.isArray(segments)?segments:[]).map(normalizeSegment).filter(Boolean);
  const index=rows.findIndex(segment=>segment.id===String(id));
  if(index<0)return {ok:false,error:'片段不存在',segments:rows};
  const source=rows[index],cut=finite(atSec,NaN);
  if(!Number.isFinite(cut))return {ok:false,error:'播放头时间无效',segments:rows};
  if(cut<source.inSec+MIN_SEGMENT_SEC-1e-6||cut>source.outSec-MIN_SEGMENT_SEC+1e-6){
   return {ok:false,error:'分割点两侧都必须至少保留 0.5 秒',segments:rows};
  }
  const ids=new Set(rows.map(segment=>segment.id));
  const firstId=String(leftId||`${source.id}-a`),secondId=String(rightId||`${source.id}-b`);
  if(!firstId||!secondId||firstId===secondId||ids.has(firstId)||ids.has(secondId)){
   return {ok:false,error:'分割后的片段编号冲突',segments:rows};
  }
  const first={...source,id:firstId,outSec:round(cut)};
  const second={...source,id:secondId,inSec:round(cut),eventId:''};
  if(Number.isFinite(source.eventSec)){
   if(source.eventSec<cut)second.eventSec=null;
   else first.eventSec=null;
  }
  rows.splice(index,1,first,second);
  return {ok:true,segments:rows,first,second};
 }
 function reorderClips(segments,fromId,toIndex){
  const rows=(Array.isArray(segments)?segments:[]).map(normalizeSegment).filter(Boolean);
  const fromIndex=rows.findIndex(segment=>segment.id===String(fromId));
  if(fromIndex<0)return {ok:false,error:'片段不存在',segments:rows};
  const target=clamp(Math.trunc(finite(toIndex,fromIndex)),0,rows.length);
  const [moved]=rows.splice(fromIndex,1);
  const adjusted=fromIndex<target?target-1:target;
  rows.splice(clamp(adjusted,0,rows.length),0,moved);
  return {ok:true,segments:rows};
 }
 function toggleSegment(segments,id,selected){
  const rows=(Array.isArray(segments)?segments:[]).map(normalizeSegment).filter(Boolean);
  const segment=rows.find(row=>row.id===String(id));
  if(segment)segment.selected=typeof selected==='boolean'?selected:segment.selected===false;
  return rows;
 }
 function selectedSegments(segments,{includeOrder=true}={}){
  const rows=(Array.isArray(segments)?segments:[]).map(normalizeSegment).filter(segment=>segment&&segment.selected);
  return includeOrder?rows:[...rows].sort((a,b)=>a.sourceFileName.localeCompare(b.sourceFileName,'zh-CN')||a.inSec-b.inSec);
 }
 function padded(value,size=2){return String(Math.max(0,Math.floor(value))).padStart(size,'0');}
 function timecode(value,{milliseconds=false}={}){
  const seconds=Math.max(0,finite(value));
  if(milliseconds){
   const totalMs=Math.round(seconds*1000);
   const hours=Math.floor(totalMs/3600000),minutes=Math.floor(totalMs%3600000/60000),whole=Math.floor(totalMs%60000/1000),millis=totalMs%1000;
   return `${padded(hours)}:${padded(minutes)}:${padded(whole)},${padded(millis,3)}`;
  }
  const hours=Math.floor(seconds/3600),minutes=Math.floor(seconds%3600/60),whole=Math.floor(seconds%60);
  return `${padded(hours)}:${padded(minutes)}:${padded(whole)}`;
}
 function srtTimestamp(value){return timecode(value,{milliseconds:true});}
 function generateSrt(segments,{rate=1,originalTime=false}={}){
  const speed=RATE_PRESETS.includes(Number(rate))?Number(rate):1;
  let timeline=0;
  const lines=[];
  const rows=(Array.isArray(segments)?segments:[]).map(normalizeSegment).filter(segment=>segment&&segment.selected);
  rows.forEach((segment,index)=>{
   const duration=(segment.outSec-segment.inSec)/speed;
   const start=originalTime?segment.inSec:timeline;
   const end=originalTime?segment.outSec:timeline+duration;
   const textOriginal=segment.ocrText||`${segment.sourceFileName} · ${segment.label}`;
   const text=originalTime?`${segment.sourceFileName} · ${textOriginal}`:`${String(index+1).padStart(2,'0')} ${segment.label} · ${textOriginal}`;
   lines.push(`${index+1}`,`${srtTimestamp(start)} --> ${srtTimestamp(end)}`,text,'');
   timeline+=duration;
  });
  return `\ufeff${lines.join('\r\n')}`;
 }
 function safeFilePart(value,max=36){
  return normalizeText(value).replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/[. ]+$/g,'').slice(0,max)||'高光';
 }
 function sliceFileName(segment,index){
  const source=String(segment?.sourceFileName||'录像').replace(/\.mp4$/i,'');
  const total=Math.max(0,Math.floor(finite(segment?.inSec)));
  const hours=Math.floor(total/3600),minutes=Math.floor(total%3600/60),seconds=total%60;
  const clock=hours?`${padded(hours)}时${padded(minutes)}分${padded(seconds)}秒`:`${padded(minutes)}分${padded(seconds)}秒`;
  return `${String(index+1).padStart(2,'0')}_${safeFilePart(source)}_${typeLabel(segment?.kind)}_${clock}.mp4`;
 }
 function totalSelectedDuration(segments,{rate=1}={}){
  const speed=RATE_PRESETS.includes(Number(rate))?Number(rate):1;
  return selectedSegments(segments).reduce((total,segment)=>total+(segment.outSec-segment.inSec)/speed,0);
 }
 function normalizeEnhance(value){
  const input=value&&typeof value==='object'?value:{};
  const frameMode=Object.prototype.hasOwnProperty.call(ENHANCE_FRAME_MODES,String(input.frameMode||''))?String(input.frameMode):'original';
  const endingInput=input.ending&&typeof input.ending==='object'?input.ending:{};
  const bgmInput=input.bgm&&typeof input.bgm==='object'?input.bgm:{};
  const anchor=endingInput.anchorSec;
  const anchorSec=anchor===null||anchor===undefined||String(anchor).trim()===''?null:finite(anchor,NaN);
  return {
   frameMode,
   ending:{
    enabled:endingInput.enabled===true,
    anchorSec:Number.isFinite(anchorSec)?round(clamp(anchorSec,0,Number.MAX_SAFE_INTEGER)):null,
    style:ENDING_STYLES.includes(endingInput.style)?endingInput.style:'clean-dark',
    sfxId:ENDING_SFX_IDS.includes(endingInput.sfxId)?endingInput.sfxId:'bass-drop',
    customSfxPath:String(endingInput.customSfxPath||'')
   },
   bgm:{
    path:String(bgmInput.path||''),
    startSec:round(clamp(bgmInput.startSec,0,Number.MAX_SAFE_INTEGER)),
    bgmVolume:round(clamp(bgmInput.bgmVolume??0.35,0,1)),
    gameVolume:round(clamp(bgmInput.gameVolume??0.85,0,1)),
    gunDucking:bgmInput.gunDucking!==false,
    bassBoost:bgmInput.bassBoost===true
   }
  };
 }
 function isDefaultEnhance(value){
  const enhance=normalizeEnhance(value);
  return enhance.frameMode==='original'&&!enhance.ending.enabled&&!enhance.bgm.path;
 }
 return {
  PRE_ROLL_SEC,POST_ROLL_SEC,ASSIST_WINDOW_SEC,MERGE_GAP_SEC,MIN_SEGMENT_SEC,RATE_PRESETS,
  TYPE_PRIORITY,TYPE_LABELS,EXCLUSION_LABELS,ENHANCE_FRAME_MODES,ENDING_STYLES,ENDING_SFX_IDS,
  normalizeText,typeLabel,exclusionLabel,hasPlayerName,classifyBanner,eventFromFrames,eventsFromSamples,
  makeSegment,normalizeSegment,mergeSegments,validateSegment,updateSegment,removeSegment,toggleSegment,selectedSegments,
  addManualClip,splitClipAt,reorderClips,
  timecode,srtTimestamp,generateSrt,safeFilePart,sliceFileName,totalSelectedDuration,normalizeEnhance,isDefaultEnhance
 };
});
