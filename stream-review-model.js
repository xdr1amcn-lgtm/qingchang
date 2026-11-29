(function(root,factory){const value=factory();if(typeof module==='object'&&module.exports)module.exports=value;else root.QingchangStreamReview=value;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 function time(value){if(!value)return null;const n=Date.parse(value);return Number.isFinite(n)?n:null;}
 function chaptersForRecording(clips=[],recording={}){
  const start=time(recording.videoStartedAt);
  const duration=Math.max(0,Math.round(Number(recording.durationMs)||0));
  if(start===null||duration<=0)return [];
  const end=start+duration,marks=new Map();
  for(const clip of Array.isArray(clips)?clips:[]){
   const at=time(clip?.at);
   if(at===null||at<start||at>=end)continue;
   const offset=Math.max(0,Math.min(duration,Math.round(at-start)));
   if(offset>=duration||marks.has(offset))continue;
   marks.set(offset,String(clip?.title||'精彩操作').trim()||'精彩操作');
  }
  const sorted=[...marks.entries()].sort((a,b)=>a[0]-b[0]);
  if(!sorted.length)return [{startMs:0,endMs:duration,title:'开始'}];
  const boundaries=[];
  if(sorted[0][0]>0)boundaries.push({startMs:0,title:'开始'});
  sorted.forEach(([offset,title],index)=>boundaries.push({startMs:offset,title:`精彩 ${index+1} · ${title}`}));
  return boundaries.map((item,index)=>{
   const next=boundaries[index+1]?.startMs??duration;
   return {startMs:item.startMs,endMs:next,title:item.title};
  }).filter(item=>item.endMs>item.startMs);
 }
 function escapeMetadata(value){
  return String(value??'')
   .replace(/\\/g,'\\\\')
   .replace(/([=;#])/g,'\\$1')
   .replace(/\r\n|\r|\n/g,'\\\n');
 }
 function ffmetadata(chapters=[]){
  const rows=[';FFMETADATA1'];
  for(const chapter of Array.isArray(chapters)?chapters:[]){
   const start=Math.max(0,Math.round(Number(chapter?.startMs)||0));
   const end=Math.max(start,Math.round(Number(chapter?.endMs)||0));
   if(end<=start)continue;
   rows.push('[CHAPTER]','TIMEBASE=1/1000',`START=${start}`,`END=${end}`,`title=${escapeMetadata(chapter?.title||'章节')}`);
  }
  return rows.join('\n')+'\n';
 }
 function autoStartAllowed(settings={},phase='idle'){
  return settings?.autoWithStream===true&&!['starting','recording','saving'].includes(phase);
 }
 function autoStopNeeded(session={}){
  return session?.recordingAutoStarted===true;
 }
 function timestamp(value){
  if(typeof value==='number')return Number.isFinite(value)?value:null;
  if(typeof value==='string'&&value.trim()!==''){const n=Number(value);if(Number.isFinite(n))return n;return time(value);}
  return null;
 }
 function median(values=[]){
  const sorted=values.map(Number).filter(Number.isFinite).sort((a,b)=>a-b);
  if(!sorted.length)return null;
  const middle=Math.floor(sorted.length/2);
  return sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2;
 }
 function viewerSeries(rows=[],{bucketMs=10000}={}){
  const width=Math.max(1,Math.round(Number(bucketMs)||10000));
  const buckets=new Map();
  for(const row of Array.isArray(rows)?rows:[]){
   const at=timestamp(row?.t), viewers=Number(row?.total);
   if(at===null||!Number.isInteger(viewers)||viewers<=0)continue;
   const bucket=Math.floor(at/width)*width;
   if(!buckets.has(bucket))buckets.set(bucket,[]);
   buckets.get(bucket).push(viewers);
  }
  return [...buckets.entries()]
   .sort((a,b)=>a[0]-b[0])
   .map(([t,values])=>({t,viewers:median(values)}));
 }
 function chatPerMinute(rows=[],{startMs,endMs}={}){
  const start=timestamp(startMs),end=timestamp(endMs);
  if(start===null||end===null||end<=start)return [];
  const count=Math.ceil((end-start)/60000);
  const buckets=Array.from({length:count},(_,index)=>({t:start+index*60000,count:0}));
  for(const row of Array.isArray(rows)?rows:[]){
   const at=timestamp(row?.t);
   if(at===null||at<start||at>=end)continue;
   const index=Math.floor((at-start)/60000);
   if(buckets[index])buckets[index].count+=1;
  }
  return buckets;
 }
 function findSurges(series=[],{minRise=30,minRatio=0.05,limit=5}={}){
  const rows=(Array.isArray(series)?series:[])
   .map(row=>({t:timestamp(row?.t),viewers:Number(row?.viewers)}))
   .filter(row=>row.t!==null&&Number.isFinite(row.viewers))
   .sort((a,b)=>a.t-b.t);
  if(rows.length<2)return [];
  const smooth=rows.map((row,index)=>{
   const window=rows.slice(0,index+1).filter(item=>item.t>=row.t-60000).map(item=>item.viewers);
   return {t:row.t,viewers:median(window)};
  });
  const candidates=[];
  for(let index=0;index<smooth.length;index+=1){
   const fromTime=smooth[index].t-180000;
   let lowIndex=-1;
   for(let scan=index;scan>=0&&smooth[scan].t>=fromTime;scan-=1){
    if(lowIndex<0||smooth[scan].viewers<=smooth[lowIndex].viewers)lowIndex=scan;
   }
   if(lowIndex<0||lowIndex>=index)continue;
   const rise=smooth[index].viewers-smooth[lowIndex].viewers;
   const ratio=smooth[lowIndex].viewers>0?rise/smooth[lowIndex].viewers:0;
   if(rise>=Number(minRise)&&ratio>=Number(minRatio))candidates.push({startIndex:lowIndex,endIndex:index});
  }
  const merged=[];
  for(const item of candidates.sort((a,b)=>a.startIndex-b.startIndex||a.endIndex-b.endIndex)){
   const last=merged.at(-1);
   if(!last||item.startIndex>last.endIndex+1)merged.push({...item});
   else last.endIndex=Math.max(last.endIndex,item.endIndex);
  }
  const startTime=rows[0].t;
  const surges=[];
  for(const segment of merged){
   let peakIndex=segment.startIndex;
   for(let index=segment.startIndex+1;index<=segment.endIndex;index+=1){
    if(smooth[index].viewers>smooth[peakIndex].viewers)peakIndex=index;
   }
   const from=smooth[segment.startIndex].viewers;
   const to=smooth[peakIndex].viewers;
   const rise=to-from;
   const ratio=from>0?rise/from:0;
   if(rise<Number(minRise)||ratio<Number(minRatio))continue;
   const startMs=smooth[segment.startIndex].t;
   surges.push({
    startMs,
    peakMs:smooth[peakIndex].t,
    from,
    to,
    rise,
    ratio,
    jumpMs:Math.max(startTime,startMs-30000)
   });
  }
  return surges.sort((a,b)=>b.rise-a.rise).slice(0,Math.max(0,Math.round(Number(limit)||5)));
 }
 function surgeChatWords(chatRows=[],surge={}, {limit=5}={}){
  const start=timestamp(surge?.startMs),peak=timestamp(surge?.peakMs);
  if(start===null||peak===null||peak<start)return [];
  const words=new Map();
  for(const row of Array.isArray(chatRows)?chatRows:[]){
   const at=timestamp(row?.t),text=String(row?.content??'').trim();
   if(at===null||at<start||at>peak||!text)continue;
   const current=words.get(text);
   if(current)current.count+=1;
   else words.set(text,{text,count:1,firstAt:at});
  }
  return [...words.values()]
   .sort((a,b)=>b.count-a.count||a.firstAt-b.firstAt||a.text.localeCompare(b.text,'zh-CN'))
   .slice(0,Math.max(0,Math.round(Number(limit)||5)))
   .map(({text,count})=>({text,count}));
 }
 function summary({series=[],chat=[],clips=[],session={}}={}){
  const clean=(Array.isArray(series)?series:[])
   .filter(row=>timestamp(row?.t)!==null&&Number.isFinite(Number(row?.viewers)))
   .map(row=>({t:timestamp(row.t),viewers:Number(row.viewers)}));
  const sessionStart=timestamp(session?.startedAt);
  const sessionEnd=timestamp(session?.endedAt);
  const first=clean[0]?.t??timestamp(chat?.[0]?.t)??0;
  const last=clean.at(-1)?.t??timestamp(chat?.at(-1)?.t)??first;
  const startedAt=sessionStart??first;
  const endedAt=sessionEnd??last;
  let peak=null;
  for(const row of clean)if(!peak||row.viewers>peak.viewers)peak=row;
  const peakViewers=peak?Math.round(peak.viewers):0;
  return {
   durationMs:Math.max(0,endedAt-startedAt),
   peakViewers,
   peakAt:peak?.t??null,
   averageViewers:clean.length?Math.round(clean.reduce((sum,row)=>sum+row.viewers,0)/clean.length):0,
   chatCount:Array.isArray(chat)?chat.length:0,
   clipCount:Array.isArray(clips)?clips.length:0
  };
 }
 function recordingWindow(recording={},session={}){
  const started=timestamp(recording.videoStartedAt||recording.createdAt);
  const duration=Math.max(0,Number(recording.durationMs)||0);
  if(started===null||duration<=0)return null;
  const ended=started+duration;
  const sessionStart=timestamp(session.startedAt);
  const sessionEnd=timestamp(session.endedAt);
  const visibleStart=sessionStart===null?started:Math.max(started,sessionStart);
  const visibleEnd=sessionEnd===null?ended:Math.min(ended,sessionEnd);
  return {startMs:started,endMs:ended,visibleStartMs:visibleStart,visibleEndMs:visibleEnd,durationMs:duration,visible:visibleEnd>visibleStart};
 }
 function playbackAt(targetMs,recording={},session={}){
  const window=recordingWindow(recording,session);
  const target=timestamp(targetMs);
  if(!window||target===null||target<window.startMs||target>=window.endMs)return {inside:false,offsetMs:null,currentMs:null};
  return {inside:true,offsetMs:Math.max(0,Math.min(window.durationMs,target-window.startMs)),currentMs:target};
 }
 function sessionClock(ms,session={}){
  const start=timestamp(session.startedAt),value=timestamp(ms);
  return start===null||value===null?null:Math.max(0,value-start);
 }
 return {chaptersForRecording,escapeMetadata,ffmetadata,autoStartAllowed,autoStopNeeded,viewerSeries,chatPerMinute,findSurges,surgeChatWords,summary,recordingWindow,playbackAt,sessionClock};
});
