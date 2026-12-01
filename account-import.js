(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.QingchangAccountImport=api;})(typeof globalThis!=='undefined'?globalThis:this,()=>{
 const ZERO_WIDTH=/[\u200B-\u200D\uFEFF]/g;
 const QUESTION_PREFIX=/^(?:(?:第\s*\d+\s*题|q(?:uestion)?\s*\d+)\s*(?:[:：、.．)）】\]]\s*)?|\d+\s*[.．、:：)）】\]]\s*)/i;
 const FIELD_LABELS={account:'账号',password:'密码',owner:'号主',source:'来源',region:'分区',note:'备注'};
 const FIELD_RULES={
  account:{
   aliases:['游戏账号','登录账号','账号','帐号','account','username','gameaccount','loginaccount'],
   exclude:/类型|来源|分类|分区|区服|密码|备注|说明|状态|时间|号主|昵称/i
  },
  password:{
   aliases:['账号密码','游戏密码','登录密码','密码','password','passwd','pwd'],
   exclude:/分区|区服|备注|说明|状态|时间|类型|来源|号主|昵称/i
  },
  owner:{
   aliases:['微信昵称','号主昵称','号主','昵称','联系人','owner'],
   exclude:/密码|分区|区服|备注|说明|状态|时间|类型|来源|分类/i
  },
  source:{
   aliases:['账号类型','账号来源','会员类型','来源','类型','分类','source','category'],
   exclude:/密码|备注|说明|状态|时间|号主|昵称|分区|区服/i
  },
  region:{
   aliases:['账号分区','游戏分区','平台区','区服','分区','region','platform'],
   exclude:/密码|备注|说明|状态|时间|类型|来源|号主|昵称/i
  },
  note:{
   aliases:['账号备注说明','账号备注','游戏备注','备注说明','备注','说明','note','notes','comment'],
   exclude:/密码|分区|区服|状态|时间|类型|来源|号主|昵称/i
  }
 };
 function cleanText(value){return String(value??'').replace(ZERO_WIDTH,'').trim();}
 function cleanAccount(value){
  let text=cleanText(value);
  while(text.startsWith("'"))text=text.slice(1).trim();
  return text;
 }
 function normalizeAccountKey(value){return cleanAccount(value).replace(/[\s\u3000]+/g,'').toLowerCase();}
 function normalizeHeader(value){
  let text=cleanText(value),previous='';
  do{previous=text;text=text.replace(QUESTION_PREFIX,'');}while(text!==previous);
  return text.replace(/[\s\u3000_（）()\[\]【】]/g,'').toLowerCase();
 }
 function toUint8Array(buffer){
  if(buffer instanceof Uint8Array)return buffer;
  if(buffer instanceof ArrayBuffer)return new Uint8Array(buffer);
  if(ArrayBuffer.isView(buffer))return new Uint8Array(buffer.buffer,buffer.byteOffset,buffer.byteLength);
  throw new TypeError('CSV 数据必须是 ArrayBuffer 或 Uint8Array');
 }
 function decodeCsvBytes(buffer){
  const bytes=toUint8Array(buffer);
  let text;
  try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
  catch(_){
   try{text=new TextDecoder('gb18030',{fatal:true}).decode(bytes);}
   catch(_){text=new TextDecoder('utf-8').decode(bytes);}
  }
  return text.replace(/^\uFEFF/,'');
 }
 function parseCsvRows(text){
  const rows=[];let row=[],field='',quoted=false,line=1,quoteLine=0;
  const source=String(text??'').replace(/^\uFEFF/,'');
  const pushCell=()=>{row.push(cleanText(field));field='';};
  const pushRow=()=>{
   pushCell();
   if(row.some(cell=>cell!==''))rows.push(row);
   row=[];
  };
  for(let index=0;index<source.length;index+=1){
   const char=source[index],next=source[index+1];
   if(char==='"'&&quoted&&next==='"'){field+='"';index+=1;}
   else if(char==='"'){
    quoted=!quoted;
    if(quoted)quoteLine=line;
   }
   else if(char===','&&!quoted)pushCell();
   else if(char==='\n'||char==='\r'){
    const crlf=char==='\r'&&next==='\n';
    if(quoted)field+=crlf?'\r\n':char;
    else pushRow();
    if(crlf)index+=1;
    line+=1;
   }else field+=char;
  }
  if(quoted)throw new Error(`第 ${quoteLine} 行的引号没有闭合。请检查问卷表格后再导入。`);
  if(field!==''||row.length)pushRow();
  return rows;
 }
 function chooseColumn(headers,aliases,exclude,reserved=new Set()){
  const normalizedAliases=aliases.map(alias=>({alias:normalizeHeader(alias),raw:alias})).filter(item=>item.alias).sort((a,b)=>b.alias.length-a.alias.length);
  let best=null;
  headers.forEach((header,index)=>{
   if(reserved.has(index))return;
   const normalized=normalizeHeader(header);
   if(!normalized)return;
   for(const alias of normalizedAliases){
    let score=0;
    if(normalized===alias.alias)score=10000+alias.alias.length*10;
    else if(!exclude.test(normalized)&&normalized.includes(alias.alias))score=1000+alias.alias.length*10;
    if(score&&(!best||score>best.score||(score===best.score&&index<best.index)))best={index,score,header:String(header??''),alias:alias.raw};
   }
  });
  return best;
 }
 function detectColumns(headerRow){
  const headers=Array.isArray(headerRow)?headerRow:[];
  const col={},matchedHeaders={};
  const reserved=new Set();
  for(const [field,rule] of Object.entries(FIELD_RULES)){
   const match=chooseColumn(headers,rule.aliases,rule.exclude,reserved);
   col[field]=match?match.index:-1;
   matchedHeaders[field]=match?cleanText(match.header):'';
   if(match)reserved.add(match.index);
  }
  return {col,matchedHeaders};
 }
 function weekKey(value=new Date()){
  const date=new Date(value);
  if(!Number.isFinite(date.getTime()))return '';
  date.setHours(0,0,0,0);
  date.setDate(date.getDate()-(date.getDay()+6)%7);
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
 }
 function weekEventCount(events,period=weekKey()){
  return (Array.isArray(events)?events:[]).filter(event=>{
   const parsed=Date.parse(event?.at);
   return (Number.isFinite(parsed)?weekKey(parsed):event?.week)===period;
  }).length;
 }
 function prepareImport(text,existingAccounts=[],workspaceAccountIds=[]){
  const rows=parseCsvRows(text);
  if(rows.length<2)throw new Error('CSV 文件没有可导入的账号行');
  const {col,matchedHeaders}=detectColumns(rows[0]);
  if(col.account<0)throw new Error('没找到账号列。请确保表头包含“账号”或“游戏账号”。');
  const workspace=new Set(Array.isArray(workspaceAccountIds)?workspaceAccountIds:[]);
  const existingMap=new Map();
  for(const account of Array.isArray(existingAccounts)?existingAccounts:[]){
   const key=normalizeAccountKey(account?.account);
   if(key&&!existingMap.has(key))existingMap.set(key,account);
  }
  const seen=new Set(),items=[],internalDuplicates=[];
  rows.slice(1).forEach((row,index)=>{
   const item={
    account:cleanAccount(row[col.account]),
    password:col.password>=0?cleanText(row[col.password]):'',
    owner:col.owner>=0?cleanText(row[col.owner]):'',
    source:col.source>=0?cleanText(row[col.source]):'',
    region:col.region>=0?cleanText(row[col.region]):'',
    note:col.note>=0?cleanText(row[col.note]):''
   };
   const key=normalizeAccountKey(item.account);
   if(!key)return;
   if(seen.has(key)){
    internalDuplicates.push({rowNumber:index+2,key,item});
    return;
   }
   seen.add(key);
   items.push(item);
  });
  const duplicateMatches=[],freshItems=[];
  const period=weekKey();
  for(const item of items){
   const account=existingMap.get(normalizeAccountKey(item.account));
   if(!account){freshItems.push(item);continue;}
   const loginEvents=Array.isArray(account.loginEvents)?account.loginEvents:[];
   const playEvents=Array.isArray(account.playEvents)?account.playEvents:[];
   duplicateMatches.push({
    item,
    accountId:String(account.id||''),
    inWorkspace:workspace.has(account.id),
    loginEventCount:loginEvents.length,
    playEventCount:playEvents.length,
    weekLoginCount:weekEventCount(loginEvents,period),
    weekPlayCount:weekEventCount(playEvents,period)
   });
  }
  return {
   rows,
   headers:rows[0],
   col,
   matchedHeaders,
   fieldLabels:FIELD_LABELS,
   items,
   freshItems,
   duplicateMatches,
   internalDuplicates,
   dataRowCount:Math.max(0,rows.length-1)
  };
 }
 function cloneState(state){
  if(typeof structuredClone==='function')return structuredClone(state);
  return JSON.parse(JSON.stringify(state));
 }
 function normalizeRegion(value){
  const text=cleanText(value);
  if(!text)return '';
  if(/QQ/i.test(text))return 'QQ区';
  if(/微信/i.test(text))return '微信区';
  return text;
 }
 function applyImport(state,prepared,options={}){
  if(!state||typeof state!=='object')throw new Error('缺少账号状态');
  if(!prepared||!Array.isArray(prepared.items))throw new Error('缺少有效的 CSV 预览结果');
  if(typeof options.createId!=='function')throw new Error('导入需要创建账号 ID 的函数');
  const next=cloneState(state);
  next.accounts=Array.isArray(next.accounts)?next.accounts:[];
  next.workspaceAccountIds=Array.isArray(next.workspaceAccountIds)?[...next.workspaceAccountIds]:[];
  const nowValue=typeof options.now==='function'?options.now():options.now||new Date().toISOString();
  const normalizeSource=typeof options.normalizeSource==='function'?options.normalizeSource:value=>cleanText(value)||'会员';
  const requeue=options.requeueArchivedDuplicates!==false;
  const byKey=new Map();
  for(const account of next.accounts){
   const key=normalizeAccountKey(account?.account);
   if(key&&!byKey.has(key))byKey.set(key,account);
  }
  const queued=new Set(next.workspaceAccountIds);
  let added=0,updated=0,requeued=0,retainedArchived=0;
  const uniqueId=()=>{
   for(let attempt=0;attempt<20;attempt+=1){
    const candidate=String(options.createId()||'');
    if(candidate&&!next.accounts.some(account=>account.id===candidate))return candidate;
   }
   throw new Error('无法创建唯一的账号 ID');
  };
  for(const item of prepared.items){
   const key=normalizeAccountKey(item.account);
   if(!key)continue;
   const existing=byKey.get(key);
   if(existing){
    const owner=cleanText(item.owner),password=cleanText(item.password),note=cleanText(item.note),sourceText=cleanText(item.source),region=normalizeRegion(item.region);
    if(owner)existing.owner=owner;
    if(password)existing.password=password;
    if(note)existing.note=note;
    if(sourceText){
     const source=normalizeSource(sourceText);
     existing.source=source;
     existing.customSource=source==='其他'?sourceText:'';
    }
    if(region)existing.region=region;
    existing.questionnaireUpdatedAt=nowValue;
    updated+=1;
    if(requeue&&!queued.has(existing.id)){
     next.workspaceAccountIds.push(existing.id);
     queued.add(existing.id);
     requeued+=1;
    }else if(!queued.has(existing.id))retainedArchived+=1;
    continue;
   }
   const sourceText=cleanText(item.source);
   const source=normalizeSource(sourceText||'会员');
   const account={
    owner:cleanText(item.owner),
    source,
    customSource:source==='其他'?(sourceText||'其他'):'',
    account:cleanAccount(item.account),
    password:cleanText(item.password),
    region:normalizeRegion(item.region||'微信区'),
    note:cleanText(item.note),
    id:uniqueId(),
    createdAt:nowValue,
    loginEvents:[],
    playEvents:[],
    sample:false,
    questionnaireUpdatedAt:nowValue
   };
   next.accounts.push(account);
   next.workspaceAccountIds.push(account.id);
   byKey.set(key,account);
   queued.add(account.id);
   added+=1;
  }
  next.demo=false;
  return {
   state:next,
   added,
   updated,
   requeued,
   retainedArchived,
   duplicateCount:prepared.duplicateMatches?.length||0
  };
 }
 return {
  FIELD_LABELS,
  cleanText,
  cleanAccount,
  normalizeAccountKey,
  decodeCsvBytes,
  parseCsvRows,
  detectColumns,
  prepareImport,
  applyImport,
  weekKey
 };
});
