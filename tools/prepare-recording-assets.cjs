const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const assets = [
  ['wcap-capture.exe', 'wcap-capture.exe', '38863BC19D2FACE3899A4FDEBE6C773F97C48DEBD5D1F9207734B4670FDC88D3', 'BEA30B2411D8E53059B526034E7446B15D3D899481310018FB2E8296ABC07017'],
  ['recording-audio.exe', 'audio/recording-audio.exe', '0ED05B1EDF46BBE9C044A3025000D38177CC2845C4A5D5B01261CEEE6FFF0C1B'],
  ['recording-capture.exe', 'capture/recording-capture.exe', '4435A00CFF8FC87BF515FCDDFAA5DFEB1BC41C166D920C9C58E5A228ED0E916A'],
  ['ffmpeg/ffmpeg.exe', 'ffmpeg/ffmpeg.exe', '77B8D8F14C55F1624C333F4BEF75C0E7ED9D509514872AB30ECFD355F2262804'],
  ['ffmpeg/libopenh264.dll', 'ffmpeg/libopenh264.dll', 'C733D1FE250E4BC05B1265A5FA206289C5F1F4DDC4F03A4E6455AE934B6B5D31'],
];
const repository = path.join(__dirname, '..');
const argument = process.argv[2];
const checkOnly = argument === '--check';

try {
  if (process.argv.length !== 3) {
    throw new Error('用法：node tools/prepare-recording-assets.cjs "<0.15.2 安装目录的 resources>"');
  }
  const prepared = assets.map(([relativeInput, relativeTarget, sourceSha256, targetSha256=sourceSha256]) => {
    const target = path.join(repository, 'vendor', 'recording', relativeTarget);
    const input = checkOnly ? target : path.resolve(argument, 'recording', relativeInput);
    const bytes = fs.readFileSync(input);
    const expected=checkOnly?targetSha256:sourceSha256;
    if (createHash('sha256').update(bytes).digest('hex').toUpperCase() !== expected) {
      throw new Error(`${checkOnly?'录屏组件校验失败':'录屏组件与 0.15.2 安装包不匹配'}：${input}`);
    }
    return { target, bytes };
  });
  if (!checkOnly) {
    for (const { target, bytes } of prepared) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, bytes);
    }
  }
  console.log('录屏组件校验通过。');
} catch (error) {
  console.error(error.message);
  if (checkOnly) console.error('请按 README 从已安装的 0.15.2 准备录屏组件后再打包。');
  process.exitCode = 1;
}
