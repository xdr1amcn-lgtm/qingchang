const fs = require('node:fs');
const path = require('node:path');

const CONSENT_NAME = 'agreement-consent.json';
const FEATURES = ['voiceprint'];
const NOTICES = ['screenshot', 'microphone'];

function emptyState() {
  return { version: 1, agreement: null, features: {}, notices: {} };
}

function clean(value, max = 200) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function normalizeFeature(value) {
  if (!value || typeof value !== 'object') return null;
  return {
    granted: value.granted === true,
    at: clean(value.at, 80),
    version: clean(value.version, 40),
    withdrawnAt: clean(value.withdrawnAt, 80)
  };
}

function normalize(value) {
  const state = emptyState();
  if (!value || typeof value !== 'object') return state;
  if (value.agreement && typeof value.agreement === 'object') {
    const documents = value.agreement.documents && typeof value.agreement.documents === 'object' ? value.agreement.documents : {};
    state.agreement = {
      documentVersion: clean(value.agreement.documentVersion, 40),
      acceptedAt: clean(value.agreement.acceptedAt, 80),
      provider: clean(value.agreement.provider, 120),
      wechat: clean(value.agreement.wechat, 120),
      documents: { user: documents.user === true, privacy: documents.privacy === true }
    };
  }
  if (value.features && typeof value.features === 'object') {
    for (const name of FEATURES) {
      const feature = normalizeFeature(value.features[name]);
      if (feature) state.features[name] = feature;
    }
  }
  if (value.notices && typeof value.notices === 'object') {
    for (const name of NOTICES) {
      const at = clean(value.notices[name]?.at, 80);
      if (at) state.notices[name] = { at };
    }
  }
  return state;
}

function load(file) {
  try {
    return normalize(JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')));
  } catch (_) {
    return emptyState();
  }
}

function save(file, state) {
  const value = normalize(state);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(temporary, file);
  return value;
}

function status(file, meta = {}) {
  const state = load(file);
  const currentVersion = clean(meta.version, 40);
  const provider = clean(meta.provider, 120);
  const wechat = clean(meta.wechat, 120);
  const agreement = state.agreement;
  const accepted = !!agreement && agreement.documents.user === true && agreement.documents.privacy === true && !!agreement.acceptedAt;
  const versionChanged = accepted && agreement.documentVersion !== currentVersion;
  const identityChanged = accepted && (agreement.provider !== provider || agreement.wechat !== wechat);
  const required = !accepted || versionChanged || identityChanged;
  return {
    required,
    mode: !accepted ? 'first' : required ? 'update' : 'accepted',
    currentVersion,
    effectiveDate: clean(meta.effectiveDate, 40),
    provider,
    wechat,
    acceptedAt: agreement?.acceptedAt || '',
    acceptedVersion: agreement?.documentVersion || '',
    documents: {
      user: agreement?.documents.user === true,
      privacy: agreement?.documents.privacy === true
    },
    versionChanged,
    identityChanged
  };
}

function accept(file, meta = {}, at = new Date().toISOString()) {
  const state = load(file);
  const documentVersion = clean(meta.version, 40);
  const provider = clean(meta.provider, 120);
  const wechat = clean(meta.wechat, 120);
  if (!documentVersion || !provider || !wechat) throw new Error('协议确认信息不完整');
  state.agreement = {
    documentVersion,
    acceptedAt: clean(at, 80) || new Date().toISOString(),
    provider,
    wechat,
    documents: { user: true, privacy: true }
  };
  return save(file, state);
}

function feature(file, name) {
  if (!FEATURES.includes(name)) throw new Error('可选功能类型无效');
  const state = load(file);
  return state.features[name] || { granted: false, at: '', version: '', withdrawnAt: '' };
}

function setFeature(file, name, granted, meta = {}, at = new Date().toISOString()) {
  if (!FEATURES.includes(name)) throw new Error('可选功能类型无效');
  const state = load(file);
  const previous = state.features[name];
  state.features[name] = granted === true
    ? {
        granted: true,
        at: clean(at, 80) || new Date().toISOString(),
        version: clean(meta.version, 40),
        withdrawnAt: previous?.withdrawnAt || ''
      }
    : {
        granted: false,
        at: previous?.at || '',
        version: previous?.version || clean(meta.version, 40),
        withdrawnAt: clean(at, 80) || new Date().toISOString()
      };
  return save(file, state);
}

function notice(file, name) {
  if (!NOTICES.includes(name)) throw new Error('使用说明类型无效');
  const state = load(file);
  return state.notices[name]?.at || '';
}

function acknowledgeNotice(file, name, at = new Date().toISOString()) {
  if (!NOTICES.includes(name)) throw new Error('使用说明类型无效');
  const state = load(file);
  state.notices[name] = { at: clean(at, 80) || new Date().toISOString() };
  return save(file, state);
}

module.exports = {
  CONSENT_NAME,
  FEATURES,
  NOTICES,
  emptyState,
  normalize,
  load,
  save,
  status,
  accept,
  feature,
  setFeature,
  notice,
  acknowledgeNotice
};
