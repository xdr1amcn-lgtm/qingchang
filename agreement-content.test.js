const test = require('node:test');
const assert = require('node:assert/strict');
const content = require('./agreement-content');

test('协议使用统一提供者信息和生效日期', () => {
  assert.equal(content.VERSION, '2026-11-30');
  assert.equal(content.EFFECTIVE_DATE, '2026-11-30');
  assert.deepEqual(content.PROVIDER, {
    type: '个人开发者',
    name: '凡梦大王',
    wechat: 'XDr1amCN'
  });
  for (const document of Object.values(content.documents)) {
    assert.equal(document.version, '2026-11-30');
    assert.equal(document.effectiveDate, '2026-11-30');
    assert.match(document.text, /个人开发者：凡梦大王/);
    assert.match(document.text, /反馈微信：XDr1amCN/);
    assert.match(document.text, /生效日期：2026-11-30/);
    assert.doesNotMatch(document.text, /实际提供者姓名/);
    assert.doesNotMatch(document.text, /【正式发布/);
    assert.doesNotMatch(document.text, /草案/);
  }
});

test('两份协议包含完整章节和关键边界', () => {
  const user = content.documentFor('user');
  const privacy = content.documentFor('privacy');
  assert.match(user.text, /一、软件提供什么/);
  assert.match(user.text, /九、协议更新、停止使用与争议/);
  assert.match(user.text, /本协议不排除或限制依法不得排除或限制的责任/);
  assert.match(privacy.text, /声纹特征可能属于生物识别类敏感个人信息/);
  assert.match(privacy.text, /speed\.cloudflare\.com/);
  assert.match(privacy.text, /223\.5\.5\.5/);
  assert.match(privacy.text, /1\.1\.1\.1/);
  assert.match(privacy.text, /aka\.ms/);
  assert.match(privacy.text, /匿名使用统计/);
  assert.match(privacy.text, /随机 32 位十六进制匿名 ID/);
  assert.match(privacy.text, /不会发送 MAC 地址、硬盘序列号、电脑用户名、账本内容、金额、账号密码、截图或电脑路径/);
  assert.match(privacy.text, /群内测码/);
  assert.match(privacy.text, /正式稳定版不发送口令/);
  assert.match(privacy.text, /本地账本加密也不代表所有配置、声音特征、录像文件、下载缓存、导出文件或第三方日志都经过相同加密/);
});

test('新版协议覆盖录屏、复盘、字体、更新和数据迁移边界', () => {
  const user = content.documentFor('user').text;
  const privacy = content.documentFor('privacy').text;
  const combined = content.combinedText();

  assert.match(user, /对局录屏/);
  assert.match(user, /直播复盘/);
  assert.match(user, /SIL Open Font License 1\.1（SIL OFL 1\.1）/);
  assert.match(user, /校验文件完整性（如 SHA-256）/);
  assert.match(user, /自动保留或无感复制原有本地数据目录/);
  assert.match(privacy, /对局录屏与本地音视频文件/);
  assert.match(privacy, /主动开启“直播复盘”/);
  assert.match(privacy, /SIL OFL 1\.1/);
  assert.match(privacy, /cdn\.jsdelivr\.net/);
  assert.match(privacy, /fastly\.jsdelivr\.net/);
  assert.match(privacy, /gcore\.jsdelivr\.net/);
  assert.match(privacy, /raw\.githubusercontent\.com/);
  assert.match(privacy, /软件内置更新/);
  assert.match(privacy, /SHA-256 校验/);
  assert.match(privacy, /跨版本迁移/);
  assert.match(privacy, /完整保留旧目录原件作为备份/);
  assert.doesNotMatch(combined, /以加粗方式提示/);
});

test('协议类型无效时拒绝返回文本', () => {
  assert.throws(() => content.documentFor('other'), /协议类型无效/);
});

test('组合文本包含两份协议', () => {
  const text = content.combinedText();
  assert.match(text, /轻场用户协议/);
  assert.match(text, /轻场隐私政策/);
});
