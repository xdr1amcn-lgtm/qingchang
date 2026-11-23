const test = require('node:test');
const assert = require('node:assert/strict');
const content = require('./agreement-content');

test('协议使用统一提供者信息和生效日期', () => {
  assert.equal(content.VERSION, '2026-11-16');
  assert.equal(content.EFFECTIVE_DATE, '2026-11-16');
  assert.equal(content.PROVIDER.type, '个人开发者');
  assert.equal(content.PROVIDER.name, '凡梦大王');
  assert.equal(content.PROVIDER.wechat, 'XDr1amCN');
  for (const document of Object.values(content.documents)) {
    assert.match(document.text, /个人开发者：凡梦大王/);
    assert.match(document.text, /反馈微信：XDr1amCN/);
    assert.match(document.text, /生效日期：2026-11-16/);
    assert.doesNotMatch(document.text, /实际提供者姓名/);
    assert.doesNotMatch(document.text, /【正式发布/);
    assert.doesNotMatch(document.text, /草案/);
  }
});

test('两份协议包含完整章节和关键边界', () => {
  const user = content.documentFor('user');
  const privacy = content.documentFor('privacy');
  assert.match(user.text, /一、软件提供什么/);
  assert.match(user.text, /九、更新、停止使用与争议/);
  assert.match(user.text, /本协议不排除或限制依法不得排除或限制的责任/);
  assert.match(privacy.text, /声纹特征可能属于生物识别类敏感个人信息/);
  assert.match(privacy.text, /speed\.cloudflare\.com/);
  assert.match(privacy.text, /223\.5\.5\.5/);
  assert.match(privacy.text, /1\.1\.1\.1/);
  assert.match(privacy.text, /aka\.ms/);
  assert.match(privacy.text, /本地账本加密也不代表所有配置、声音特征、导出文件或第三方日志都经过相同加密/);
});

test('协议类型无效时拒绝返回文本', () => {
  assert.throws(() => content.documentFor('other'), /协议类型无效/);
});

test('组合文本包含两份协议', () => {
  const text = content.combinedText();
  assert.match(text, /轻场用户协议/);
  assert.match(text, /轻场隐私政策/);
});
