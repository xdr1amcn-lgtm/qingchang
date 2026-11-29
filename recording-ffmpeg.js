const fs=require('node:fs');

function durationSeconds(value){const n=Number(value);return Number.isFinite(n)&&n>0?n:0;}
function audioTimelineDuration(audioSeconds,offsetSeconds=0){
  const audio=durationSeconds(audioSeconds),offset=Number(offsetSeconds)||0;
  if(!audio)return 0;
  return Math.max(0,audio-Math.max(0,offset)+Math.max(0,-offset));
}
function audioTempo(audioSeconds,videoSeconds){
  const audio=durationSeconds(audioSeconds),video=durationSeconds(videoSeconds);
  if(!audio||!video||Math.abs(audio-video)<=0.1)return 0;
  return Math.max(0.5,Math.min(2,audio/video));
}
function muxArguments({video,systemAudio='',microphone='',audioOffsetSeconds=0,audioDurations=[],videoDurationSeconds=0,chaptersFile='',output,progress=false}){
  const args=['-hide_banner','-loglevel','error','-y','-i',video];
  if(progress)args.unshift('-progress','pipe:1','-nostats');
  const audio=[];
  const offsets=Array.isArray(audioOffsetSeconds)
    ?audioOffsetSeconds.map(value=>Number(value)||0)
    :[Number(audioOffsetSeconds)||0];
  let nextOffset=0;
  let nextInput=1;
  function addAudio(file){
    nextOffset+=1;
    args.push('-i',file);
    audio.push(nextInput++);
  }
  if(systemAudio)addAudio(systemAudio);
  if(microphone)addAudio(microphone);
  const needsCalibration=audio.map((_stream,index)=>{
    const timeline=audioTimelineDuration(audioDurations[index],offsets[index]??0);
    return timeline>0&&durationSeconds(videoDurationSeconds)>0&&Math.abs(timeline-videoDurationSeconds)>0.1;
  });
  const audioFilter=index=>{
    const filters=['aresample=async=1:first_pts=0'];
    const offset=offsets[index]??0;
    if(offset>0){
      filters.push(`atrim=start=${Number(offset).toFixed(6)}`,'asetpts=PTS-STARTPTS');
    }else if(offset<0){
      filters.push(`adelay=${Math.max(1,Math.round(-offset*1000))}:all=1`,'asetpts=PTS-STARTPTS');
    }
    if(needsCalibration[index]){
      filters.push(`apad=whole_dur=${Number(videoDurationSeconds).toFixed(6)}`,
        `atrim=duration=${Number(videoDurationSeconds).toFixed(6)}`,
        'asetpts=PTS-STARTPTS');
    }
    return filters.join(',');
  };
  let chapterInput=0;
  if(chaptersFile){args.push('-i',chaptersFile);chapterInput=nextInput++;}
  args.push('-map','0:v:0');
  let copyAudio=false;
  if(audio.length===1){
    args.push('-map',`${audio[0]}:a:0`);
    if(needsCalibration[0]||Math.abs(offsets[0]??0)>1e-6){
      args.push('-filter:a',audioFilter(0));
    }else{
      copyAudio=true;
    }
  }else if(audio.length>1){
    const chains=audio.map((index,position)=>`[${index}:a]${audioFilter(position)}[a${position}]`);
    args.push('-filter_complex',chains.join(';')+`;${audio.map((_index,position)=>`[a${position}]`).join('')}amix=inputs=${audio.length}:duration=longest:dropout_transition=0[aout]`);
    args.push('-map','[aout]');
  }
  args.push('-c:v','copy');
  if(audio.length){
    if(copyAudio)args.push('-c:a','copy','-bsf:a','aac_adtstoasc');
    else args.push('-c:a','aac','-b:a','192k','-ar','48000','-ac','2');
  }else{
    args.push('-an');
  }
  if(chaptersFile){args.push('-map_metadata',String(chapterInput),'-map_chapters',String(chapterInput));}
  args.push('-movflags','+faststart',output);
  return args;
}

function parseProgress(text=''){
  const source=String(text);
  const frame=[...source.matchAll(/frame=\s*(\d+)/g)].at(-1);
  const fps=[...source.matchAll(/fps=\s*([\d.]+)/g)].at(-1);
  const drop=[...source.matchAll(/drop=\s*(\d+)/g)].at(-1);
  const speed=[...source.matchAll(/speed=\s*([\d.]+)x/g)].at(-1);
  return {
    frames:frame?Number(frame[1]):0,
    fps:fps?Number(fps[1]):0,
    dropped:drop?Number(drop[1]):0,
    speed:speed?Number(speed[1]):0
  };
}

function parseMuxProgress(text=''){
  const source=String(text);
  const timeUs=[...source.matchAll(/^out_time_us=(\d+)\s*$/gm)].map(match=>Number(match[1])).filter(Number.isFinite).at(-1);
  const timeMs=[...source.matchAll(/^out_time_ms=(\d+)\s*$/gm)].map(match=>Number(match[1])).filter(Number.isFinite).at(-1);
  const clock=[...source.matchAll(/^out_time=(\d+):(\d+):([\d.]+)\s*$/gm)].at(-1);
  const micros=timeUs??timeMs??(clock?Math.round((Number(clock[1])*3600+Number(clock[2])*60+Number(clock[3]))*1e6):0);
  const state=[...source.matchAll(/^progress=(\w+)\s*$/gm)].at(-1)?.[1]||'';
  return {outTimeMs:Math.max(0,micros/1000),done:state==='end'};
}

function durationFromFfmpegOutput(text=''){
  const match=/Duration:\s*(\d+):(\d+):([\d.]+)/.exec(String(text));
  if(!match)return 0;
  return Number(match[1])*3600+Number(match[2])*60+Number(match[3]);
}

function inspectBmp(buffer){
  if(!Buffer.isBuffer(buffer)||buffer.length<54||buffer.toString('ascii',0,2)!=='BM')throw new Error('截图不是有效的 BMP');
  const pixelOffset=buffer.readUInt32LE(10);
  const headerSize=buffer.readUInt32LE(14);
  if(headerSize<40)throw new Error('BMP 头不受支持');
  const width=buffer.readInt32LE(18);
  const signedHeight=buffer.readInt32LE(22);
  const height=Math.abs(signedHeight);
  const bits=buffer.readUInt16LE(28);
  if(width<1||height<1||pixelOffset>=buffer.length)throw new Error('BMP 尺寸无效');
  const bytes=bits/8;
  if(![3,4].includes(bytes))throw new Error('BMP 像素格式不受支持');
  const stride=Math.floor((bits*width+31)/32)*4;
  let sum=0,sumSquared=0,count=0,min=255,max=0,brightPixels=0;
  const pixels=[];
  for(let y=0;y<height;y++){
    let at=pixelOffset+y*stride;
    for(let x=0;x<width;x++,at+=bytes){
      if(at+2>=buffer.length)break;
      const b=buffer[at],g=buffer[at+1],r=buffer[at+2];
      const luma=0.2126*r+0.7152*g+0.0722*b;
      sum+=luma;sumSquared+=luma*luma;min=Math.min(min,luma);max=Math.max(max,luma);count++;
      if(luma>=24)brightPixels+=1;
      pixels.push((r>>4)<<8|(g>>4)<<4|(b>>4));
    }
  }
  if(!count)throw new Error('BMP 没有可读像素');
  const mean=sum/count;
  const variance=Math.max(0,sumSquared/count-mean*mean);
  let hash=2166136261;
  for(const value of pixels){hash^=value;hash=Math.imul(hash,16777619);}
  const brightRatio=count?brightPixels/count:1;
  return {width,height,bits,mean,deviation:Math.sqrt(variance),min,max,brightRatio,hash:hash>>>0,black:mean<4&&brightRatio<0.01};
}

function snapshotStats(file){
  return inspectBmp(fs.readFileSync(file));
}

module.exports={muxArguments,parseProgress,parseMuxProgress,durationFromFfmpegOutput,audioTimelineDuration,audioTempo,inspectBmp,snapshotStats};
