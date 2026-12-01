const fs=require('node:fs');

const CONTAINERS=new Set(['moov','trak','mdia','minf','stbl','mvex','moof','traf']);
function boxHeader(buffer,offset,end,{headerOnly=false}={}){if(offset+8>end)return null;let size=buffer.readUInt32BE(offset),header=8;const type=buffer.toString('ascii',offset+4,offset+8);if(size===1){if(offset+16>end)return null;size=Number(buffer.readBigUInt64BE(offset+8));header=16;}else if(size===0)size=end-offset;if(size<header||(!headerOnly&&offset+size>end))return null;return {type,start:offset,size,header,bodyStart:offset+header,bodyEnd:offset+size};}
function boxes(buffer,start=0,end=buffer.length){const rows=[];for(let offset=start;offset+8<=end;){const box=boxHeader(buffer,offset,end);if(!box)break;rows.push(box);offset+=box.size;}return rows;}
function childBoxes(buffer,parent,type){return parent?boxes(buffer,parent.bodyStart,parent.bodyEnd).filter(box=>!type||box.type===type):[];}
function readBoxAt(fd,offset,end,header){
 const read=fs.readSync(fd,header,0,Math.min(header.length,end-offset),offset);
 if(read<8)return null;
 const box=boxHeader(header,0,read,{headerOnly:true});
 if(!box)return null;
 if(header.readUInt32BE(0)===0)box.size=end-offset;
 if(!Number.isSafeInteger(box.size)||box.size<box.header||box.size>end-offset)return null;
 return {type:box.type,bodyStart:offset+box.header,bodyEnd:offset+box.size};
}

function readMoov(fd,moov){
 const header=Buffer.alloc(16);
 const tracks=[],trex={};
 let movie=null;
 const read=(offset,length)=>{
  const bytes=Buffer.alloc(length);
  if(fs.readSync(fd,bytes,0,length,offset)!==length)throw new Error('MP4 索引读取不完整');
  return bytes;
 };
 const prefix=(box,length)=>read(box.bodyStart,Math.min(length,box.bodyEnd-box.bodyStart));
 const readTime=box=>{
  const bytes=prefix(box,32);
  if(bytes.length<(bytes[0]===1?32:20))return {timescale:0,duration:0};
  return bytes[0]===1
   ?{timescale:bytes.readUInt32BE(20),duration:Number(bytes.readBigUInt64BE(24))}
   :{timescale:bytes.readUInt32BE(12),duration:bytes.readUInt32BE(16)};
 };
 const samples=box=>{
  let sampleCount=0,sampleDuration=0;
  if(box.bodyEnd-box.bodyStart<8)return {sampleCount,sampleDuration};
  const start=box.bodyStart+8;
  const end=start+8*Math.min(read(box.bodyStart+4,4).readUInt32BE(),Math.floor((box.bodyEnd-start)/8));
  for(let offset=start;offset<end;){
   const bytes=read(offset,Math.min(65536,end-offset));
   for(let at=0;at<bytes.length;at+=8){
    const count=bytes.readUInt32BE(at);
    sampleCount+=count;
    sampleDuration+=count*bytes.readUInt32BE(at+4);
   }
   offset+=bytes.length;
  }
  return {sampleCount,sampleDuration};
 };
 function visit(parent,track=null,depth=0){
  if(depth>8)return;
  for(let offset=parent.bodyStart;offset+8<=parent.bodyEnd;){
   const box=readBoxAt(fd,offset,parent.bodyEnd,header);
   if(!box)break;
   offset=box.bodyEnd;
   if(box.type==='trak'&&parent.type==='moov'){
    const row={id:0,type:'',timescale:0,duration:0,sampleCount:0,sampleDuration:0,width:0,height:0,codec:''};
    visit(box,row,depth+1);
    tracks.push(row);
   }else if(box.type==='mvhd'&&parent.type==='moov'){
    movie=readTime(box);
   }else if(box.type==='trex'&&parent.type==='mvex'){
    const bytes=prefix(box,20);
    if(bytes.length>=20)trex[bytes.readUInt32BE(4)]={duration:bytes.readUInt32BE(12),size:bytes.readUInt32BE(16)};
   }else if(CONTAINERS.has(box.type)){
    visit(box,track,depth+1);
   }else if(track){
    switch(box.type){
    case 'tkhd':{
     const bytes=prefix(box,24);
     const idOffset=bytes[0]===1?20:12;
     if(bytes.length<idOffset+4)break;
     track.id=bytes.readUInt32BE(idOffset);
     const dims=read(box.bodyEnd-8,8);
     track.width=dims.readUInt32BE(0)/65536;
     track.height=dims.readUInt32BE(4)/65536;
     break;
    }
    case 'hdlr':{
     const handler=prefix(box,12).toString('ascii',8,12);
     track.type=handler==='vide'?'video':handler==='soun'?'audio':'';
     break;
    }
    case 'mdhd':Object.assign(track,readTime(box));break;
    case 'stts':Object.assign(track,samples(box));break;
    case 'stsd':track.codec=prefix(box,16).toString('ascii',12,16);break;
    }
   }
  }
 }
 visit(moov);
 return {movie,tracks,trex};
}
function parseFragment(buffer,moof,parsed){
 for(const traf of childBoxes(buffer,moof,'traf')){
  const tfhd=childBoxes(buffer,traf,'tfhd')[0];
  if(!tfhd)continue;
  const tfFlags=buffer.readUInt32BE(tfhd.bodyStart)&0xffffff;
  const id=buffer.readUInt32BE(tfhd.bodyStart+4);
  const track=parsed.tracks.find(item=>item.id===id);
  if(!track)continue;
  let at=tfhd.bodyStart+8;
  if(tfFlags&0x000001)at+=8;
  if(tfFlags&0x000002)at+=4;
  if(tfFlags&0x000008){track.defaultSampleDuration=buffer.readUInt32BE(at);at+=4;}
  if(tfFlags&0x000010)at+=4;
  for(const trun of childBoxes(buffer,traf,'trun')){
   const flags=buffer.readUInt32BE(trun.bodyStart)&0xffffff;
   const count=buffer.readUInt32BE(trun.bodyStart+4);
   track.fragmentSampleCount=(track.fragmentSampleCount||0)+count;
   let cursor=trun.bodyStart+8;
   if(flags&0x000001)cursor+=4;
   if(flags&0x000004)cursor+=4;
   if(flags&0x000100){
    const entrySize=4+((flags&0x000200)?4:0)+((flags&0x000400)?4:0)+((flags&0x000800)?4:0);
    for(let index=0;index<count;index++){
     if(cursor+4>trun.bodyEnd)break;
     track.fragmentDuration=(track.fragmentDuration||0)+buffer.readUInt32BE(cursor);
     cursor+=entrySize;
    }
   }else{
    const duration=track.defaultSampleDuration||parsed.trex[id]?.duration||0;
    track.fragmentDuration=(track.fragmentDuration||0)+count*duration;
   }
  }
 }
}
function trackDurationMs(track){
 if(!track?.timescale)return 0;
 const ticks=(track.sampleDuration||0)+(track.fragmentDuration||0);
 if(ticks>0)return Math.round(ticks/track.timescale*1000);
 return track.duration>0?Math.round(track.duration/track.timescale*1000):0;
}
function hasFirstFrame(file){
 let stat;
 try{stat=fs.statSync(file);}catch{return false;}
 if(!stat.size)return false;
 const fd=fs.openSync(file,'r');
 try{
  const header=Buffer.alloc(16);
  let offset=0,moov=false,media=false;
  while(offset<stat.size){
   const read=fs.readSync(fd,header,0,Math.min(header.length,stat.size-offset),offset);
   if(read<8)return false;
   const box=boxHeader(header,0,read,{headerOnly:true});
   if(!box)return false;
   const size=header.readUInt32BE(0)===0?stat.size-offset:box.size;
   if(size<box.header||offset+size>stat.size)return false;
   if(box.type==='moov')moov=true;
   if(box.type==='moof'||box.type==='mdat')media=true;
   if(moov&&media)return true;
   offset+=size;
  }
  return false;
 }finally{fs.closeSync(fd);}
}
function inspectRecording(file){
 const stat=fs.statSync(file);
 const fd=fs.openSync(file,'r');
 const parsed={movie:null,tracks:[],trex:{}};
 try{
  const header=Buffer.alloc(16);
  for(let offset=0;offset+8<=stat.size;){
   const box=readBoxAt(fd,offset,stat.size,header);
   if(!box)break;
   if(box.type==='moov')Object.assign(parsed,readMoov(fd,box));
   if(box.type==='moof'){
    const limit=Math.min(box.bodyEnd-offset,8*1024*1024);
    const buffer=Buffer.alloc(limit);
    fs.readSync(fd,buffer,0,limit,offset);
    const top=boxes(buffer,0,limit)[0];
    if(top)parseFragment(buffer,top,parsed);
   }
   offset=box.bodyEnd;
  }
 }finally{fs.closeSync(fd);}
 const video=parsed.tracks.find(track=>track.type==='video');
 const audio=parsed.tracks.find(track=>track.type==='audio');
 const videoSamples=(video?.sampleCount||0)+(video?.fragmentSampleCount||0);
 const videoTicks=(video?.sampleDuration||0)+(video?.fragmentDuration||0);
 const videoDurationMs=trackDurationMs(video);
 const audioDurationMs=trackDurationMs(audio);
 const containerDurationMs=parsed.movie?.timescale?Math.round(parsed.movie.duration/parsed.movie.timescale*1000):0;
 return {
  file,bytes:stat.size,width:video?Math.round(video.width):0,height:video?Math.round(video.height):0,
  durationMs:videoSamples>0?videoDurationMs:containerDurationMs,
  videoDurationMs,audioDurationMs,containerDurationMs,videoFrames:videoSamples,
  fps:video?.timescale&&videoTicks?videoSamples*video.timescale/videoTicks:0,
  hasVideo:!!video&&videoSamples>0,hasAudio:!!audio,audioCodec:audio?.codec||'',videoCodec:video?.codec||''
 };
}
module.exports={inspectRecording,hasFirstFrame};
