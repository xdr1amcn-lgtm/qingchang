const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const AccountImport=require('./account-import');
const AccountActivity=require('./account-activity');

const NOW='2026-11-30T10:00:00.000Z';
const CURRENT_WEEK=AccountImport.weekKey(NOW);

function event(id,at=NOW,week=CURRENT_WEEK){
 return {id,at,week};
}

function stateWithAccount(overrides={}){
 const account={
  id:'account-1',
  owner:'旧号主',
  source:'会员',
  customSource:'',
  account:'ABC123',
  password:'old-password',
  region:'微信区',
  note:'旧备注',
  createdAt:'2026-11-01T00:00:00.000Z',
  loginEvents:[event('login-1')],
  playEvents:[event('play-1')],
  sample:false,
  ...overrides
 };
 return {
  version:1,
  accounts:[account],
  workspaceAccountIds:[account.id],
  workspaceWeek:CURRENT_WEEK,
  demo:false
 };
}

function idFactory(){
 let index=0;
 return ()=>`new-${++index}`;
}

test('reimport keeps account identity and login/play history without duplicates',()=>{
 const state=stateWithAccount();
 const before=structuredClone(state.accounts[0]);
 const prepared=AccountImport.prepareImport(
  '游戏账号,密码,号主,备注\r\nabc123,new-password,新号主,新备注\r\n',
  state.accounts,
  state.workspaceAccountIds
 );
 assert.equal(prepared.duplicateMatches.length,1);
 assert.equal(prepared.freshItems.length,0);
 const result=AccountImport.applyImport(state,prepared,{
  now:NOW,
  createId:idFactory()
 });
 assert.equal(result.added,0);
 assert.equal(result.updated,1);
 assert.equal(result.state.accounts.length,1);
 assert.equal(result.state.accounts[0].id,before.id);
 assert.deepEqual(result.state.accounts[0].loginEvents,before.loginEvents);
 assert.deepEqual(result.state.accounts[0].playEvents,before.playEvents);
 assert.equal(result.state.accounts[0].password,'new-password');
 assert.equal(result.state.accounts[0].owner,'新号主');
 assert.equal(result.state.accounts[0].note,'新备注');
});

test('column detection ignores account-type and account-region columns before the real account',()=>{
 const prepared=AccountImport.prepareImport(
  '账号类型,账号分区,游戏账号,密码,昵称,备注\r\n会员,微信区,Player-001,pass,小王,测试\r\n',
  [],
  []
 );
 assert.equal(prepared.col.account,2);
 assert.equal(prepared.col.source,0);
 assert.equal(prepared.col.region,1);
 assert.equal(prepared.matchedHeaders.account,'游戏账号');
 assert.equal(prepared.items[0].account,'Player-001');
 assert.equal(prepared.items[0].owner,'小王');
});

test('questionnaire headers with numeric prefixes map all six fields without crossing columns',()=>{
 const prepared=AccountImport.prepareImport(
  '1.提交时间,2.您的账号类型,3.您的账号分区,4.您的游戏昵称,5.您的游戏账号,6.您的账号密码,7.您的账号备注\r\n'+
  '2026-11-30 10:00,会员,微信区,小王,Player-001,secret,重点账号\r\n',
  [],
  []
 );
 assert.deepEqual({...prepared.col},{account:4,password:5,owner:3,source:1,region:2,note:6});
 assert.deepEqual(prepared.matchedHeaders,{
  account:'5.您的游戏账号',
  password:'6.您的账号密码',
  owner:'4.您的游戏昵称',
  source:'2.您的账号类型',
  region:'3.您的账号分区',
  note:'7.您的账号备注'
 });
 assert.deepEqual(prepared.items[0],{
  account:'Player-001',
  password:'secret',
  owner:'小王',
  source:'会员',
  region:'微信区',
  note:'重点账号'
 });
});

test('Q-prefixed questionnaire headers map correctly and preserve events on reimport',()=>{
 const state=stateWithAccount();
 const prepared=AccountImport.prepareImport(
  'Q1：游戏昵称,Q2：游戏登录账号,Q3：游戏密码,Q4：账号备注说明\r\n'+
  '新号主,abc 123,new-secret,新备注说明\r\n',
  state.accounts,
  state.workspaceAccountIds
 );
 assert.deepEqual({...prepared.col},{account:1,password:2,owner:0,source:-1,region:-1,note:3});
 assert.deepEqual(prepared.matchedHeaders,{
  account:'Q2：游戏登录账号',
  password:'Q3：游戏密码',
  owner:'Q1：游戏昵称',
  source:'',
  region:'',
  note:'Q4：账号备注说明'
 });
 assert.equal(prepared.duplicateMatches.length,1);
 const result=AccountImport.applyImport(state,prepared,{
  now:NOW,
  createId:idFactory()
 });
 assert.equal(result.state.accounts.length,1);
 assert.equal(result.state.accounts[0].id,'account-1');
 assert.equal(result.state.accounts[0].owner,'新号主');
 assert.equal(result.state.accounts[0].password,'new-secret');
 assert.equal(result.state.accounts[0].note,'新备注说明');
 assert.equal(result.state.accounts[0].loginEvents.length,1);
 assert.equal(result.state.accounts[0].playEvents.length,1);
});

test('normalized matching handles case, spaces, full-width spaces, zero-width characters and apostrophes',()=>{
 const state=stateWithAccount({account:'AbC123'});
 const prepared=AccountImport.prepareImport(
  '游戏账号,密码,号主,备注\r\n \' a b C\u200B\u3000 1 2 3 ,,,\r\n',
  state.accounts,
  state.workspaceAccountIds
 );
 assert.equal(AccountImport.normalizeAccountKey(prepared.items[0].account),'abc123');
 assert.equal(prepared.duplicateMatches.length,1);
 const result=AccountImport.applyImport(state,prepared,{
  now:NOW,
  createId:idFactory()
 });
 assert.equal(result.added,0);
 assert.equal(result.state.accounts.length,1);
 assert.equal(result.state.accounts[0].account,'AbC123');
 assert.equal(result.state.accounts[0].loginEvents.length,1);
 assert.equal(result.state.accounts[0].playEvents.length,1);
});

test('blank CSV fields do not overwrite existing owner, password, note, source or region',()=>{
 const state=stateWithAccount();
 const prepared=AccountImport.prepareImport(
  '游戏账号,密码,号主,备注,账号类型,账号分区\r\nABC123,,,,,\r\n',
  state.accounts,
  state.workspaceAccountIds
 );
 const result=AccountImport.applyImport(state,prepared,{
  now:NOW,
  createId:idFactory()
 });
 const account=result.state.accounts[0];
 assert.equal(account.owner,'旧号主');
 assert.equal(account.password,'old-password');
 assert.equal(account.note,'旧备注');
 assert.equal(account.source,'会员');
 assert.equal(account.region,'微信区');
});

test('an archived duplicate is requeued by default while retaining history',()=>{
 const state=stateWithAccount();
 state.workspaceAccountIds=[];
 const prepared=AccountImport.prepareImport(
  '游戏账号,号主\r\nABC123,旧号主\r\n',
  state.accounts,
  state.workspaceAccountIds
 );
 const result=AccountImport.applyImport(state,prepared,{
  now:NOW,
  createId:idFactory()
 });
 assert.equal(result.requeued,1);
 assert.deepEqual(result.state.workspaceAccountIds,['account-1']);
 assert.equal(result.state.accounts[0].loginEvents.length,1);
 assert.equal(result.state.accounts[0].playEvents.length,1);
});

test('requeue can be disabled without deleting an archived duplicate or its history',()=>{
 const state=stateWithAccount();
 state.workspaceAccountIds=[];
 const prepared=AccountImport.prepareImport(
  '游戏账号,号主\r\nABC123,旧号主\r\n',
  state.accounts,
  state.workspaceAccountIds
 );
 const result=AccountImport.applyImport(state,prepared,{
  requeueArchivedDuplicates:false,
  now:NOW,
  createId:idFactory()
 });
 assert.equal(result.requeued,0);
 assert.equal(result.retainedArchived,1);
 assert.deepEqual(result.state.workspaceAccountIds,[]);
 assert.equal(result.state.accounts[0].loginEvents.length,1);
 assert.equal(result.state.accounts[0].playEvents.length,1);
});

test('new accounts append in CSV order after the existing marked account',()=>{
 const state=stateWithAccount();
 const prepared=AccountImport.prepareImport(
  '游戏账号,号主\r\nFirstNew,一号\r\nSecondNew,二号\r\nThirdNew,三号\r\n',
  state.accounts,
  state.workspaceAccountIds
 );
 const result=AccountImport.applyImport(state,prepared,{
  now:NOW,
  createId:idFactory()
 });
 assert.deepEqual(result.state.accounts.map(account=>account.account),[
  'ABC123','FirstNew','SecondNew','ThirdNew'
 ]);
 assert.deepEqual(result.state.workspaceAccountIds,[
  'account-1','new-1','new-2','new-3'
 ]);
 assert.equal(result.added,3);
 assert.deepEqual(result.state.accounts[0].loginEvents,state.accounts[0].loginEvents);
});

test('UTF-8 BOM and GB18030 CSV bytes both decode to the expected Chinese headers',()=>{
 const utf8Text='游戏账号,密码,号主,备注\r\nABC123,pass,小王,测试';
 const utf8=Buffer.concat([Buffer.from([0xEF,0xBB,0xBF]),Buffer.from(utf8Text,'utf8')]);
 const gbk=Buffer.from(
  '087Pt9XLusUsw9zC6yy6xdb3LLG416INCrLiytRBQkMxMjMscGFzcyzQoc31LLLiytQ=',
  'base64'
 );
 const decodedUtf8=AccountImport.decodeCsvBytes(utf8);
 const decodedGbk=AccountImport.decodeCsvBytes(gbk);
 assert.equal(decodedUtf8,utf8Text);
 assert.match(decodedGbk,/^游戏账号,密码,号主,备注/);
 assert.equal(AccountImport.detectColumns(AccountImport.parseCsvRows(decodedUtf8)[0]).col.account,0);
 assert.equal(AccountImport.detectColumns(AccountImport.parseCsvRows(decodedGbk)[0]).col.account,0);
});

test('cross-week history survives a later import unchanged',()=>{
 const oldLogin=event('old-login','2026-11-10T10:00:00.000Z','2026-11-09');
 const oldPlay=event('old-play','2026-11-11T10:00:00.000Z','2026-11-09');
 const state=stateWithAccount({loginEvents:[oldLogin],playEvents:[oldPlay]});
 const prepared=AccountImport.prepareImport(
  '游戏账号,号主,备注\r\nabc123,旧号主,旧备注\r\n',
  state.accounts,
  state.workspaceAccountIds
 );
 const result=AccountImport.applyImport(state,prepared,{
  now:NOW,
  createId:idFactory()
 });
 assert.deepEqual(result.state.accounts[0].loginEvents,[oldLogin]);
 assert.deepEqual(result.state.accounts[0].playEvents,[oldPlay]);
 assert.equal(AccountImport.weekKey(oldLogin.at),'2026-11-09');
 assert.notEqual(AccountImport.weekKey(oldLogin.at),CURRENT_WEEK);
});

test('CSV-internal account variants deduplicate by normalized key',()=>{
 const prepared=AccountImport.prepareImport(
  '游戏账号,号主\r\nABC123,一号\r\nabc 123,二号\r\n\'A B C 1 2 3,三号\r\n',
  [],
  []
 );
 assert.equal(prepared.items.length,1);
 assert.equal(prepared.items[0].owner,'一号');
 assert.equal(prepared.internalDuplicates.length,2);
});

test('accounts table highlights cross-week history without calling it lost',()=>{
 const source=fs.readFileSync(path.join(__dirname,'accounts-page.js'),'utf8');
 const context={window:{QingchangAccountActivity:AccountActivity},QingchangAccountActivity:AccountActivity,console};
 vm.runInNewContext(source,context,{filename:'accounts-page.js'});
 const state=stateWithAccount({
  loginEvents:[event('old-login','2026-11-10T10:00:00.000Z','2026-11-09')],
  playEvents:[event('old-play','2026-11-11T10:00:00.000Z','2026-11-09')]
 });
 const html=context.window.QingchangAccountsPage.render(state,{
  view:'all',
  search:'',
  sort:'queue',
  selectedId:'',
  tab:'info',
  stamp:value=>value
 });
 assert.match(html,/account-history-cross-week/);
 assert.match(html,/历史：上号 1 次 \/ 打过 1 次（跨周不清空）/);
});
