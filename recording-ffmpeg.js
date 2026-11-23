const fs=require('node:fs');

function muxArguments({video,systemAudio='',microphone='',audioOffsetSeconds=0,output}){
  const args=['-hide_banner','-loglevel','error','-y','-i',video];
  const audio=[];
  const offset=Number(audioOffsetSeconds)||0;
  const skip=Math.max(0,offset),delay=Math.max(0,-offset);
  let nextInput=1;
  function addAudio(file){
    if(skip>0)args.push('-ss',String(skip));
    if(delay>0)args.push('-itsoffset',String(delay));
    args.push('-i',file);
    audio.push(nextInput++);
  }
  if(systemAudio)addAudio(systemAudio);
  if(microphone)addAudio(microphone);
  args.push('-map','0:v:0');
  if(audio.length===1){
    args.push('-map',`${audio[0]}:a:0`);
  }else if(audio.length>1){
    args.push('-filter_complex',audio.map((index,position)=>`[${index}:a]`).join('')+`amix=inputs=${audio.length}:duration=longest:dropout_transition=0[aout]`);
    args.push('-map','[aout]');
  }
  args.push('-c:v','copy');
  if(audio.length){
    args.push('-c:a','aac','-b:a','192k','-ar','48000','-ac','2');
  }else{
    args.push('-an');
  }
  args.push('-shortest','-movflags','+faststart',output);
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

module.exports={muxArguments,parseProgress,inspectBmp,snapshotStats};
