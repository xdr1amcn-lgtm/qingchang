const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');

const root=__dirname;
const source=path.join(root,'wcap-x64.exe');
const output=path.join(root,'wcap-capture.exe');
const expected='4BD124FEBF537F0F569BD5CB7486DDBB9E664B509F39E421E6949767829B6BE6';
const original=fs.readFileSync(source);
const hash=crypto.createHash('sha256').update(original).digest('hex').toUpperCase();
if(hash!==expected)throw new Error(`wcap-x64.exe 校验失败：${hash}`);
const from=Buffer.from('wcap_window_class\0','utf16le');
const to=Buffer.from('qingchang_cap_win\0','utf16le');
if(from.length!==to.length)throw new Error('窗口类名长度不一致');
const offset=original.indexOf(from);
if(offset<0)throw new Error('没有找到 wcap 窗口类名');
to.copy(original,offset);
fs.writeFileSync(output,original);
console.log(JSON.stringify({
 sourceSha256:hash,
 outputSha256:crypto.createHash('sha256').update(original).digest('hex').toUpperCase(),
 classOffset:offset,
 bytes:original.length
}));
