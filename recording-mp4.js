const fs=require('node:fs');

const CONTAINERS=new Set(['moov','trak','mdia','minf','stbl','mvex','moof','traf']);
function boxHeader(buffer,offset,end,{headerOnly=false}={}){if(offset+8>end)return null;let size=buffer.readUInt32BE(offset),header=8;const type=buffer.toString('ascii',offset+4,offset+8);if(size===1){if(offset+16>end)return null;size=Number(buffer.readBigUInt64BE(offset+8));header=16;}else if(size===0)size=end-offset;if(size<header||(!headerOnly&&offset+size>end))return null;return {type,start:offset,size,header,bodyStart:offset+header,bodyEnd:offset+size};}
function boxes(buffer,start=0,end=buffer.length){const rows=[];for(let offset=start;offset+8<=end;){const box=boxHeader(buffer,offset,end);if(!box)break;rows.push(box);offset+=box.size;}return rows;}
function childBoxes(buffer,parent,type){return parent?boxes(buffer,parent.bodyStart,parent.bodyEnd).filter(box=>!type||box.type===type):[];}
function descendants(buffer,parent,type,output=[]){if(!parent)return output;for(const box of boxes(buffer,parent.bodyStart,parent.bodyEnd)){if(box.type===type)output.push(box);if(CONTAINERS.has(box.type))descendants(buffer,box,type,output);}return output;}
function readTimeBox(buffer,box){const version=buffer[box.bodyStart];if(version===1){return {version,timescale:buffer.readUInt32BE(box.bodyStart+20),duration:Number(buffer.readBigUInt64BE(box.bodyStart+24))};}return {version,timescale:buffer.readUInt32BE(box.bodyStart+12),duration:buffer.readUInt32BE(box.bodyStart+16)};}
function trackId(buffer,tkhd){const version=buffer[tkhd.bodyStart];const offset=tkhd.bodyStart+(version===1?20:12);return buffer.readUInt32BE(offset);}
function trackDimensions(buffer,tkhd){const end=tkhd.bodyEnd;return {width:buffer.readUInt32BE(end-8)/65536,height:buffer.readUInt32BE(end-4)/65536};}
function sampleEntryCodec(buffer,stsd){if(!stsd||stsd.bodyStart+16>stsd.bodyEnd)return '';const entryOffset=stsd.bodyStart+8;if(entryOffset+8>stsd.bodyEnd)return '';return buffer.toString('ascii',entryOffset+4,entryOffset+8);}
function sumStts(buffer,stts){let count=0,duration=0;if(!stts||stts.bodyStart+8>stts.bodyEnd)return {count,duration};const entries=buffer.readUInt32BE(stts.bodyStart+4);for(let index=0;index<entries;index++){const at=stts.bodyStart+8+index*8;if(at+8>stts.bodyEnd)break;const samples=buffer.readUInt32BE(at);count+=samples;duration+=samples*buffer.readUInt32BE(at+4);}return {count,duration};}
function parseMoov(buffer,moov){
 const mvhd=descendants(buffer,moov,'mvhd')[0];
 const tracks=[];
 for(const trak of childBoxes(buffer,moov,'trak')){
  const hdlr=descendants(buffer,trak,'hdlr')[0];
  const tkhd=descendants(buffer,trak,'tkhd')[0];
  const mdhd=descendants(buffer,trak,'mdhd')[0];
  const stts=descendants(buffer,trak,'stts')[0];
  const stsd=descendants(buffer,trak,'stsd')[0];
  const handler=hdlr?buffer.toString('ascii',hdlr.bodyStart+8,hdlr.bodyStart+12):'';
  const time=mdhd?readTimeBox(buffer,mdhd):{timescale:0,duration:0};
  const samples=sumStts(buffer,stts);
  tracks.push({id:tkhd?trackId(buffer,tkhd):0,type:handler==='vide'?'video':handler==='soun'?'audio':'',timescale:time.timescale,duration:time.duration,sampleCount:samples.count,sampleDuration:samples.duration,...(tkhd?trackDimensions(buffer,tkhd):{width:0,height:0}),codec:sampleEntryCodec(buffer,stsd)});
 }
 const trex={};
 for(const box of descendants(buffer,moov,'trex')){const id=buffer.readUInt32BE(box.bodyStart+4);trex[id]={duration:buffer.readUInt32BE(box.bodyStart+12),size:buffer.readUInt32BE(box.bodyStart+16)};}
 return {movie:mvhd?readTimeBox(buffer,mvhd):null,tracks,trex};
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
  for(let offset=0;offset<stat.size;){
   const read=fs.readSync(fd,header,0,Math.min(16,stat.size-offset),offset);
   if(read<8)break;
   let size=header.readUInt32BE(0),head=8;
   const type=header.toString('ascii',4,8);
   if(size===1){if(read<16)break;size=Number(header.readBigUInt64BE(8));head=16;}else if(size===0)size=stat.size-offset;
   if(size<8||size>stat.size-offset)break;
   if(type==='moov'||type==='moof'){
    const limit=Math.min(size,8*1024*1024);
    const buffer=Buffer.alloc(limit);
    fs.readSync(fd,buffer,0,limit,offset);
    const top=boxes(buffer,0,limit)[0];
    if(top){
     if(type==='moov')Object.assign(parsed,parseMoov(buffer,top));
     else parseFragment(buffer,top,parsed);
    }
   }
   offset+=size;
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
