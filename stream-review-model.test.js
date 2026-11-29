const test=require('node:test');
const assert=require('node:assert/strict');
const S=require('./stream-review-model');

const base={
 id:'recording-1',
 videoStartedAt:'2026-11-27T10:00:00.000Z',
 durationMs:120000
};

test('recording chapters include only markers inside the exact recording window',()=>{
 const chapters=S.chaptersForRecording([
  {id:'before',at:'2026-11-27T09:59:59.000Z',title:'录像前'},
  {id:'one',at:'2026-11-27T10:00:30.000Z',title:'精彩操作'},
  {id:'two',at:'2026-11-27T10:01:30.000Z',title:'第二名'},
  {id:'after',at:'2026-11-27T10:02:00.000Z',title:'录像后'}
 ],base);
 assert.deepEqual(chapters,[
  {startMs:0,endMs:30000,title:'开始'},
  {startMs:30000,endMs:90000,title:'精彩 1 · 精彩操作'},
  {startMs:90000,endMs:120000,title:'精彩 2 · 第二名'}
 ]);
});

test('recording chapters are independent per recording and merge duplicate milliseconds',()=>{
 const first=S.chaptersForRecording([
  {at:'2026-11-27T10:00:10.000Z',title:'甲'},
  {at:'2026-11-27T10:00:10.000Z',title:'重复'},
  {at:'2026-11-27T10:00:40.000Z',title:'乙'}
 ],base);
 assert.deepEqual(first.map(item=>item.title),['开始','精彩 1 · 甲','精彩 2 · 乙']);
 const second=S.chaptersForRecording([
  {at:'2026-11-27T10:02:30.000Z',title:'第二段'}
 ],{...base,id:'recording-2',videoStartedAt:'2026-11-27T10:02:00.000Z',durationMs:60000});
 assert.deepEqual(second.map(item=>item.title),['开始','精彩 1 · 第二段']);
});

test('recording without markers still gets one beginning chapter',()=>{
 assert.deepEqual(S.chaptersForRecording([],base),[{startMs:0,endMs:120000,title:'开始'}]);
});

test('ffmetadata uses milliseconds and escapes metadata special characters',()=>{
 const text=S.ffmetadata([{startMs:0,endMs:1500,title:'开始'},{startMs:1500,endMs:2000,title:'A=B;C#D\\E\n下一行'}]);
 assert.match(text,/^;FFMETADATA1\n/);
 assert.match(text,/TIMEBASE=1\/1000\nSTART=0\nEND=1500\ntitle=开始/);
 assert.match(text,/START=1500\nEND=2000\ntitle=A\\=B\\;C\\#D\\\\E\\\n下一行/);
});

test('auto recording helpers only start when enabled and only stop the session recording',()=>{
 assert.equal(S.autoStartAllowed({autoWithStream:true},'idle'),true);
 assert.equal(S.autoStartAllowed({autoWithStream:false},'idle'),false);
 assert.equal(S.autoStartAllowed({autoWithStream:true},'recording'),false);
 assert.equal(S.autoStopNeeded({recordingAutoStarted:true}),true);
 assert.equal(S.autoStopNeeded({recordingAutoStarted:false}),false);
});

test('viewerSeries mixes both viewer methods, sorts rows and drops invalid totals',()=>{
 const series=S.viewerSeries([
  {t:10500,method:'WebcastRoomStatsMessage',total:120},
  {t:1000,method:'WebcastRoomUserSeqMessage',total:100},
  {t:1200,method:'WebcastRoomStatsMessage',total:110},
  {t:25000,method:'WebcastRoomUserSeqMessage',total:0},
  {t:26000,method:'WebcastRoomUserSeqMessage',total:-5},
  {t:27000,method:'WebcastRoomUserSeqMessage',total:1.5},
  {t:28000,method:'WebcastRoomUserSeqMessage',total:'坏值'}
 ],{bucketMs:10000});
 assert.deepEqual(series,[
  {t:0,viewers:105},
  {t:10000,viewers:120}
 ]);
});

test('viewerSeries does not fill empty buckets',()=>{
 assert.deepEqual(S.viewerSeries([
  {t:0,total:100},
  {t:30000,total:130}
 ],{bucketMs:10000}),[
  {t:0,viewers:100},
  {t:30000,viewers:130}
 ]);
});

test('chatPerMinute fills every minute including empty minutes',()=>{
 const rows=[
  {t:1000,content:'甲'},
  {t:59000,content:'乙'},
  {t:121000,content:'丙'},
  {t:-1000,content:'out'}
 ];
 assert.deepEqual(S.chatPerMinute(rows,{startMs:0,endMs:180000}),[
  {t:0,count:2},
  {t:60000,count:0},
  {t:120000,count:1}
 ]);
});

function steadySeries(value,count,step=10000,from=0){
 return Array.from({length:count},(_,index)=>({t:from+index*step,viewers:value}));
}

test('findSurges returns no segment for a steady series',()=>{
 assert.deepEqual(S.findSurges(steadySeries(1000,20)),[]);
});

test('findSurges finds one clear rise and clamps jump time to stream start',()=>{
 const series=[
  ...steadySeries(1000,4),
  ...steadySeries(1100,4,10000,40000)
 ];
 const surges=S.findSurges(series);
 assert.equal(surges.length,1);
 assert.equal(surges[0].from,1000);
 assert.equal(surges[0].to,1100);
 assert.equal(surges[0].rise,100);
 assert.equal(surges[0].ratio,0.1);
 assert.equal(surges[0].startMs,0);
 assert.equal(surges[0].jumpMs,0);
});

test('findSurges merges nearby rises and ignores one-sample spikes',()=>{
 const near=[
  ...steadySeries(1000,8),
  ...steadySeries(1100,2,10000,80000),
  ...steadySeries(1000,1,10000,100000),
  ...steadySeries(1200,2,10000,110000)
 ];
 const surges=S.findSurges(near);
 assert.equal(surges.length,1);
 assert.equal(surges[0].peakMs,120000);
 assert.ok(surges[0].peakMs-surges[0].startMs>30000);
 const spike=steadySeries(1000,20).map((row,index)=>index===10?{...row,viewers:3000}:row);
 assert.deepEqual(S.findSurges(spike),[]);
});

test('surgeChatWords counts only matching times and identical trimmed text',()=>{
 const surge={startMs:60000,peakMs:120000};
 const rows=[
  {t:59999,content:'外面'},
  {t:60000,content:'  无名的  '},
  {t:90000,content:'无名的'},
  {t:120000,content:'新的'},
  {t:120001,content:'无名的'}
 ];
 assert.deepEqual(S.surgeChatWords(rows,surge,{limit:2}),[
  {text:'无名的',count:2},
  {text:'新的',count:1}
 ]);
});

test('summary reports duration, peak, average, chats and clips',()=>{
 const result=S.summary({
  series:[
   {t:1000,viewers:100},
   {t:61000,viewers:120},
   {t:121000,viewers:110}
  ],
  chat:[{t:1000},{t:2000},{t:3000},{t:4000}],
  clips:[{at:'2026-11-27T10:00:10.000Z'},{at:'2026-11-27T10:00:20.000Z'}],
  session:{startedAt:1000,endedAt:181000}
 });
 assert.deepEqual(result,{
  durationMs:180000,
  peakViewers:120,
  peakAt:61000,
  averageViewers:110,
  chatCount:4,
  clipCount:2
 });
});

test('summary takes the highest raw viewer record and keeps viewer metrics as integers',()=>{
  const result=S.summary({
    series:[
      {t:1000,viewers:1900},
      {t:11000,viewers:1909},
      {t:21000,viewers:1904.5}
    ],
    chat:[],
    clips:[],
    session:{startedAt:0,endedAt:30000}
  });
  assert.equal(result.peakViewers,1909);
  assert.equal(result.peakAt,11000);
  assert.ok(Number.isInteger(result.peakViewers));
  assert.ok(Number.isInteger(result.averageViewers));
});

test('recording windows stay aligned to videoStartedAt and clamp seek playback',()=>{
 const session={startedAt:'2026-11-27T01:00:00.000Z',endedAt:'2026-11-27T01:30:00.000Z'};
 const recording={videoStartedAt:'2026-11-27T01:02:00.000Z',durationMs:180000};
 assert.deepEqual(S.recordingWindow(recording,session),{
  startMs:Date.parse('2026-11-27T01:02:00.000Z'),
  endMs:Date.parse('2026-11-27T01:05:00.000Z'),
  visibleStartMs:Date.parse('2026-11-27T01:02:00.000Z'),
  visibleEndMs:Date.parse('2026-11-27T01:05:00.000Z'),
  durationMs:180000,
  visible:true
 });
 assert.deepEqual(S.playbackAt(Date.parse('2026-11-27T01:03:30.000Z'),recording,session),{
  inside:true,offsetMs:90000,currentMs:Date.parse('2026-11-27T01:03:30.000Z')
 });
 assert.equal(S.playbackAt(Date.parse('2026-11-27T01:06:00.000Z'),recording,session).inside,false);
});

test('sessionClock uses the same origin for highlights, chat and recordings',()=>{
 assert.equal(S.sessionClock(Date.parse('2026-11-27T01:12:03.000Z'),{startedAt:'2026-11-27T01:00:00.000Z'}),723000);
});
