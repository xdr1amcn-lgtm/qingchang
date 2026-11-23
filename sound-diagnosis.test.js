const test=require('node:test'),assert=require('node:assert/strict'),D=require('./sound-diagnosis');
const rate=8000,quiet=()=>new Float32Array(rate*3),speech=()=>{const value=new Float32Array(rate*7);for(let i=0;i<value.length;i++)value[i]=.06*Math.sin(i*.2);return value;};
const scores=(overrides={})=>({hum:0,humFreq:0,humLevel:-Infinity,click:0,hi:.01,wind:0,snr:Infinity,steady:false,tones:[],toneLevel:-Infinity,...overrides});
const plan=(method='none',overrides={})=>({method,scores:scores(overrides),humFreq:overrides.humFreq||0});
test('input validation bounds sample rate, typed audio, and total length',()=>{
 assert.throws(()=>D._validate({sampleRate:44100,quiet:[],speech:[]}),/过短/);
 assert.throws(()=>D._validate({sampleRate:1000,quiet:[0],speech:[0]}),/采样率/);
 assert.throws(()=>D._validate({sampleRate:8000,quiet:new Float32Array(8000*8),speech:new Float32Array(8000*8)}),/长度限制/);
 const input=new Float32Array(2000);input.set([NaN,2,-2]);const value=D._validate({sampleRate:8000,quiet:input,speech:new Float32Array(2000)});assert.equal(value.quiet[0],0);assert.equal(value.quiet[1],1);assert.equal(value.quiet[2],-1);
});
test('clean and slight background evidence stay listen-required instead of becoming an automatic pass',async()=>{
 const report=await D._analyzeWith({sampleRate:rate,quiet:quiet(),speech:speech()},()=>plan('none',{snr:37}));
 assert.equal(report.verdict,'clear');assert.equal(report.requiresRetest,false);assert.deepEqual(report.findings,[]);assert.match(report.summaryTitle,/仍请试听确认/);
});
test('continuous hum is localized as a significant retest clue and suppresses a duplicate wind clue',async()=>{
 const q=quiet();for(let i=0;i<q.length;i++)q[i]=.02*Math.sin(i*2*Math.PI*50/rate);
 const report=await D._analyzeWith({sampleRate:rate,quiet:q,speech:speech()},samples=>samples===q?plan('dehum',{hum:3,humFreq:50,humLevel:-18,snr:6}):plan('dehum',{hum:3,humFreq:50,humLevel:-35,snr:14}));
 assert.equal(report.recommendDelay,true);assert.equal(report.requiresRetest,true);assert.equal(report.findings.filter(x=>x.code==='hum').length,1);assert.equal(report.findings.filter(x=>x.code==='wind').length,0);assert.ok(report.clips.length>=1);assert.match(report.summaryTitle,/建议调整后再开播/);
});
test('repeated clicks require the upstream repeated-pulse threshold while a single knock does not',async()=>{
 const repeated=await D._analyzeWith({sampleRate:rate,quiet:quiet(),speech:speech()},()=>plan('declick',{click:3.5}));
 assert.equal(repeated.findings[0].code,'clicks');assert.equal(repeated.recommendDelay,true);
 const single=await D._analyzeWith({sampleRate:rate,quiet:quiet(),speech:speech()},()=>plan('none',{click:.43}));
 assert.equal(single.findings.some(x=>x.code==='clicks'),false);assert.equal(single.recommendDelay,false);
});
test('speech-only interference and indistinguishable background use the required listen-now wording',async()=>{
 let calls=0;const only=await D._analyzeWith({sampleRate:rate,quiet:quiet(),speech:speech()},()=>++calls===1?plan('none'):plan('omlsa',{snr:18}));
 assert.equal(only.findings[0].code,'speech-only');assert.equal(only.uncertain,true);assert.match(only.findings[0].detail,/背景声较明显，请回听确认/);
});
test('the classifier package metadata is pinned and disclosure identifies the local engine',async()=>{
 assert.deepEqual(D.ENGINE,{name:'@audio/denoise-detect',version:'0.7.1'});
 const report=await D._analyzeWith({sampleRate:rate,quiet:quiet(),speech:speech()},()=>plan());
 assert.equal(report.engine.local,true);assert.equal(report.engine.version,'0.7.1');
});
