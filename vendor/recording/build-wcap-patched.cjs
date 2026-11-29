const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');

const root=__dirname;
const sourceDir=path.join(root,'wcap-src');
const sourceBinary=path.join(sourceDir,'wcap-x64.exe');
const output=path.join(root,'wcap-capture.exe');
const projectRoot=path.resolve(root,'..','..');
const evidenceDir=path.join(projectRoot,'.tmp-recording-build');
const buildLog=path.join(evidenceDir,'wcap-build.log');
const resultFile=path.join(evidenceDir,'build-result.json');

const vswhere=path.join(process.env['ProgramFiles(x86)']||'C:\\Program Files (x86)','Microsoft Visual Studio','Installer','vswhere.exe');
if(!fs.existsSync(vswhere)){
  console.error('wcap 编译失败：未安装 Visual Studio C++ Build Tools、Windows SDK 和 DirectX Shader Compiler (fxc.exe)。');
  process.exit(1);
}

const locate=spawnSync(vswhere,[
  '-products','*',
  '-latest',
  '-requires','Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
  '-property','installationPath'
],{encoding:'utf8',windowsHide:true,timeout:30000});
const vsInstall=String(locate.stdout||'').trim().split(/\r?\n/).find(Boolean)||'';
if(locate.status!==0||!vsInstall){
  const details=(locate.stderr||locate.stdout||'').trim();
  console.error(`wcap 编译失败：vswhere 没有找到带 x64 C++ 工具的 Build Tools。${details?`\n${details}`:''}`);
  process.exit(locate.status||1);
}

const vsDevCmd=path.join(vsInstall,'Common7','Tools','VsDevCmd.bat');
if(!fs.existsSync(vsDevCmd)){
  console.error(`wcap 编译失败：找不到 VsDevCmd.bat：${vsDevCmd}`);
  process.exit(1);
}

fs.mkdirSync(evidenceDir,{recursive:true});
const batchFile=path.join(evidenceDir,'build-wcap.cmd');
const batchSource=[
  '@echo off',
  'setlocal',
  `call "${vsDevCmd}" -arch=x64 -host_arch=x64 -startdir=none -no_logo`,
  'if errorlevel 1 exit /b %errorlevel%',
  `echo QINGCHANG_VS_PATH=${vsInstall}`,
  'echo QINGCHANG_VCTOOLS_VERSION=%VCToolsVersion%',
  'echo QINGCHANG_SDK_VERSION=%WindowsSDKVersion%',
  'where cl.exe',
  'where rc.exe',
  'where fxc.exe',
  'cl.exe 2>&1',
  'rc.exe /? 2>&1',
  'fxc.exe /? 2>&1',
  'call build.cmd x64',
  'exit /b %errorlevel%'
].join('\r\n');
fs.writeFileSync(batchFile,batchSource,'utf8');

const command=process.env.ComSpec||path.join(process.env.WINDIR||'C:\\Windows','System32','cmd.exe');
const build=spawnSync(command,['/d','/s','/c','call %QINGCHANG_BUILD_SCRIPT%'],{
  cwd:sourceDir,
  env:{...process.env,QINGCHANG_BUILD_SCRIPT:batchFile},
  encoding:'utf8',
  windowsHide:true,
  timeout:10*60*1000
});
const completeLog=[
  `command: ${command} /d /s /c call %QINGCHANG_BUILD_SCRIPT%`,
  `workingDirectory: ${sourceDir}`,
  `buildScript: ${batchFile}`,
  `started: ${new Date().toISOString()}`,
  '',
  String(build.stdout||''),
  String(build.stderr||''),
  '',
  `exitCode: ${build.status}`,
  `signal: ${build.signal||''}`,
  `error: ${build.error?.stack||''}`
].join('\r\n');
fs.writeFileSync(buildLog,completeLog,'utf8');

if(build.status!==0||!fs.existsSync(sourceBinary)){
  const details=(build.stderr||build.stdout||build.error?.message||'').trim();
  console.error(`${details||'wcap 编译失败：未找到 Visual Studio C++ 编译工具。'}\n完整日志：${buildLog}`);
  process.exit(build.status||1);
}

fs.copyFileSync(sourceBinary,output);
const outputBytes=fs.readFileSync(output);
const logText=completeLog;
const compilerVersion=logText.match(/Microsoft \(R\) C\/C\+\+ Optimizing Compiler Version ([^\r\n]+)/i)?.[1]?.trim()||'';
const vcToolsVersion=logText.match(/QINGCHANG_VCTOOLS_VERSION=([^\r\n]*)/)?.[1]?.trim()||'';
const sdkVersion=logText.match(/QINGCHANG_SDK_VERSION=([^\r\n]*)/)?.[1]?.trim()||'';
const result={
  compiler:'Microsoft C/C++ Optimizing Compiler x64',
  compilerVersion,
  vcToolsVersion,
  sdkVersion,
  vsInstall,
  source:sourceBinary,
  output,
  outputSha256:crypto.createHash('sha256').update(outputBytes).digest('hex').toUpperCase(),
  bytes:outputBytes.length,
  buildLog
};
fs.writeFileSync(resultFile,JSON.stringify(result,null,2),'utf8');
console.log(JSON.stringify(result));
