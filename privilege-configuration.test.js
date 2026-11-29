const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const root=__dirname;
const read=name=>fs.readFileSync(path.join(root,name),'utf8');

test('both Windows application manifests require administrator and allow installer elevation',()=>{
 for(const file of ['electron-builder.quick.yml','electron-builder.release.yml']){
  const source=read(file);
  assert.match(source,/^win:\s*$[\s\S]*?^  requestedExecutionLevel:\s*requireAdministrator\s*$/m,file);
  assert.match(source,/^nsis:\s*$[\s\S]*?^  allowElevation:\s*true\s*$/m,file);
 }
});

test('the in-app-update installer is per-user while the standalone quick installer can still elevate',()=>{
 const inApp=read('installer.iss');
 assert.match(inApp,/^PrivilegesRequired=lowest\s*$/m,'installer.iss');
 assert.doesNotMatch(inApp,/^PrivilegesRequired=admin\s*$/m,'installer.iss');
 const standalone=read('installer-quick.iss');
 assert.match(standalone,/^PrivilegesRequired=admin\s*$/m,'installer-quick.iss');
});

test('packaged Windows disables Chromium process sandboxes before every readiness path',()=>{
 const source=read('main.js');
 const guard=/if \(process\.platform === 'win32' && app\.isPackaged\) \{[\s\S]*?appendSwitch\('no-sandbox'\)[\s\S]*?appendSwitch\('disable-gpu-sandbox'\)[\s\S]*?\}/;
 assert.match(source,guard,'Windows packaged sandbox guard');
 const guardIndex=source.search(guard);
 const firstReadyIndex=source.indexOf('app.whenReady()');
 const ledgerModeIndex=source.indexOf('const ledgerReaderMode');
 assert.ok(guardIndex>=0&&guardIndex<firstReadyIndex,'sandbox guard must precede app.whenReady()');
 assert.ok(guardIndex<ledgerModeIndex,'sandbox guard must precede the packaged ledger-reader branch');
});
