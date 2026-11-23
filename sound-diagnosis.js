const ENGINE = Object.freeze({ name: '@audio/denoise-detect', version: '0.7.1' });
const ANALYSIS_VERSION = 1;
const MAX_SECONDS = 15;
const QUIET_ACTIVE_DB = -55;
const BED_SNR_DB = 25;
const CLICK_RATE = 1;
const HUM_LEVEL_DB = -50;
const LOW_SHARE_WIND = .35;

let classifierPromise = null;
function classifier() {
  if (!classifierPromise) classifierPromise = import('@audio/denoise-detect').then(module => module.classify);
  return classifierPromise;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function finite(value) {
  return Number.isFinite(value) ? Number(value.toFixed(4)) : null;
}

function db(value) {
  return value > 0 ? 20 * Math.log10(value) : -100;
}

function samplesOf(value) {
  if (!Array.isArray(value) && !ArrayBuffer.isView(value)) throw Error('声音分析数据格式无效');
  const output = new Float32Array(value.length);
  for (let i = 0; i < value.length; i++) {
    const sample = Number(value[i]);
    output[i] = Number.isFinite(sample) ? clamp(sample, -1, 1) : 0;
  }
  return output;
}

function validate(input) {
  if (!input || typeof input !== 'object') throw Error('声音分析请求无效');
  const sampleRate = Number(input.sampleRate);
  if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 192000) throw Error('声音分析采样率无效');
  const quiet = samplesOf(input.quiet);
  const speech = samplesOf(input.speech);
  if (quiet.length < sampleRate * .25 || speech.length < sampleRate * .25) throw Error('试音片段过短，无法分析');
  if (quiet.length + speech.length > sampleRate * MAX_SECONDS) throw Error('试音片段超过分析长度限制');
  return { sampleRate, quiet, speech };
}

function rms(samples) {
  let power = 0;
  for (let i = 0; i < samples.length; i++) power += samples[i] * samples[i];
  return Math.sqrt(power / Math.max(1, samples.length));
}

function lowBandShare(samples, sampleRate) {
  const width = Math.max(2, Math.round(sampleRate / 320));
  let sum = 0, lowPower = 0, totalPower = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i];
    if (i >= width) sum -= samples[i - width];
    const low = sum / width;
    lowPower += low * low;
    totalPower += samples[i] * samples[i];
  }
  return totalPower > 0 ? clamp(lowPower / totalPower, 0, 1) : 0;
}

function scoresOf(plan) {
  const scores = plan?.scores || {};
  const tones = Array.isArray(scores.tones) ? scores.tones.filter(Number.isFinite).slice(0, 8).map(finite) : [];
  return {
    hum: finite(scores.hum) || 0,
    humFreq: finite(scores.humFreq) || 0,
    humLevel: finite(scores.humLevel),
    click: finite(scores.click) || 0,
    hi: finite(scores.hi) || 0,
    wind: finite(scores.wind) || 0,
    snr: finite(scores.snr),
    steady: scores.steady === true,
    tones,
    toneLevel: finite(scores.toneLevel),
  };
}

function segment(plan, samples, sampleRate) {
  return {
    method: plan?.method || 'none',
    scores: scoresOf(plan),
    seconds: Number((samples.length / sampleRate).toFixed(2)),
    rmsDb: finite(db(rms(samples))),
    lowBandShare: finite(lowBandShare(samples, sampleRate)),
  };
}

function loudestWindow(samples, sampleRate, seconds = 2) {
  const length = Math.max(1, Math.min(samples.length, Math.round(sampleRate * seconds)));
  if (samples.length <= length) return { at: 0, length: samples.length };
  const step = Math.max(1, Math.round(sampleRate * .2));
  let bestAt = 0, best = -1;
  for (let at = 0; at + length <= samples.length; at += step) {
    let power = 0;
    for (let i = at; i < at + length; i++) power += samples[i] * samples[i];
    if (power > best) { best = power; bestAt = at; }
  }
  return { at: bestAt, length };
}

function lowBandWindow(samples, sampleRate, seconds = 2) {
  const length = Math.max(1, Math.min(samples.length, Math.round(sampleRate * seconds)));
  if (samples.length <= length) return { at: 0, length: samples.length };
  const width = Math.max(2, Math.round(sampleRate / 320));
  const step = Math.max(1, Math.round(sampleRate * .2));
  let bestAt = 0, best = -1;
  for (let at = 0; at + length <= samples.length; at += step) {
    let sum = 0, power = 0;
    for (let i = 0; i < length; i++) {
      const sample = samples[at + i];
      sum += sample;
      if (i >= width) sum -= samples[at + i - width];
      const low = sum / width;
      power += low * low;
    }
    if (power > best) { best = power; bestAt = at; }
  }
  return { at: bestAt, length };
}

function clickWindow(samples, sampleRate) {
  const length = Math.min(samples.length, Math.round(sampleRate * .8));
  if (!samples.length) return { at: 0, length: 0 };
  let bestAt = 0, best = -1;
  for (let i = 1; i < samples.length; i++) {
    const value = Math.abs(samples[i] - samples[i - 1]);
    if (value > best) { best = value; bestAt = i; }
  }
  const at = Math.max(0, Math.min(samples.length - length, bestAt - Math.round(length * .25)));
  return { at, length };
}

function clipFor(type, quiet, speech, sampleRate) {
  if (type === 'clicks') {
    if ((speech.scores.click || 0) >= (quiet.scores.click || 0)) {
      const window = clickWindow(speech.samples, sampleRate);
      return { label: '说话段 · 原始片段', start: quiet.samples.length / sampleRate + window.at / sampleRate, end: quiet.samples.length / sampleRate + (window.at + window.length) / sampleRate };
    }
    const window = clickWindow(quiet.samples, sampleRate);
    return { label: '安静段 · 原始片段', start: window.at / sampleRate, end: (window.at + window.length) / sampleRate };
  }
  const inSpeech = type === 'speech'
    || (type === 'hum' && speech.scores.humLevel !== null && speech.scores.humLevel > (quiet.scores.humLevel ?? -Infinity))
    || (type === 'wind' && (speech.lowBandShare || 0) > (quiet.lowBandShare || 0));
  const source = inSpeech ? speech : quiet;
  const window = type === 'wind' ? lowBandWindow(source.samples, sampleRate) : loudestWindow(source.samples, sampleRate);
  const offset = inSpeech ? quiet.samples.length / sampleRate : 0;
  return { label: `${inSpeech ? '说话段' : '安静段'} · 原始片段`, start: offset + window.at / sampleRate, end: offset + (window.at + window.length) / sampleRate };
}

function methodLabel(method) {
  return ({
    none: '未发现明确缺陷',
    dehum: '持续嗡声或稳定音调',
    declick: '反复脉冲或噼啪声',
    dewind: '风噪',
    deesser: '高频嘶声',
    omlsa: '持续背景声',
    wiener: '持续背景声',
    dereverb: '混响',
  })[method] || '未分类';
}

function normalizedSegment(raw) {
  return {
    method: raw.method,
    methodLabel: methodLabel(raw.method),
    seconds: raw.seconds,
    rmsDb: raw.rmsDb,
    lowBandShare: raw.lowBandShare,
    scores: raw.scores,
  };
}

function buildReport({ sampleRate, quietSamples, speechSamples, quietPlan, speechPlan }) {
  const quietRaw = segment(quietPlan, quietSamples, sampleRate);
  const speechRaw = segment(speechPlan, speechSamples, sampleRate);
  const quiet = { ...quietRaw, samples: quietSamples };
  const speech = { ...speechRaw, samples: speechSamples };
  const quietActive = quiet.rmsDb > QUIET_ACTIVE_DB;
  const findings = [];
  const clips = [];
  const addClip = (code, type) => {
    const clip = clipFor(type, quiet, speech, sampleRate);
    const id = `clip-${clips.length + 1}`;
    clips.push({ id, ...clip, start: Number(clip.start.toFixed(2)), end: Number(clip.end.toFixed(2)) });
    return id;
  };

  const humSpeech = (speech.scores.humLevel ?? -Infinity) >= HUM_LEVEL_DB || (speech.scores.toneLevel ?? -Infinity) >= HUM_LEVEL_DB;
  const humQuiet = (quiet.scores.humLevel ?? -Infinity) >= HUM_LEVEL_DB || (quiet.scores.toneLevel ?? -Infinity) >= HUM_LEVEL_DB;
  const hasHum = humSpeech || (quietActive && humQuiet);
  if (humSpeech || (quietActive && humQuiet)) {
    const both = humSpeech && humQuiet;
    const onlySpeech = humSpeech && !humQuiet;
    const source = both ? '安静段和说话段' : humSpeech ? '说话段' : '安静段';
    const hz = speech.scores.humFreq || quiet.scores.humFreq;
    findings.push({
      code: 'hum',
      severity: 'retest',
      significant: true,
      title: '持续嗡声或电流样底噪',
      detail: `${source}有${both ? '持续的' : '较明显的'}嗡嗡声线索${hz ? `，频率约 ${Math.round(hz)} Hz` : ''}。先回听原始录音确认来源，再检查电源、充电线、接口或输入音量，调整后重新试音。`,
      clipId: addClip('hum', humSpeech ? 'hum' : 'quiet'),
    });
  }

  const clickRate = Math.max(speech.scores.click || 0, quiet.scores.click || 0);
  if (clickRate > CLICK_RATE) {
    findings.push({
      code: 'clicks',
      severity: 'retest',
      significant: true,
      title: '反复噼啪声或脉冲声',
      detail: `检测到约每秒 ${clickRate.toFixed(1)} 次离散脉冲。分类只说明存在重复脉冲，不代表已经确定是线材、接口还是环境声；请回听片段并调整后再开播。`,
      clipId: addClip('clicks', 'clicks'),
    });
  } else if (clickRate >= .5) {
    findings.push({
      code: 'transient',
      severity: 'info',
      significant: false,
      title: '检测到偶发瞬态声',
      detail: `约每秒 ${clickRate.toFixed(1)} 次，未达到“反复噼啪声”门槛。它可能是一次敲击、碰麦或正常爆破音，请试听确认，不单独据此判定失败。`,
      clipId: null,
    });
  }

  const windRate = Math.max(speech.scores.wind || 0, quiet.scores.wind || 0);
  const lowShare = Math.max(speech.lowBandShare || 0, quiet.lowBandShare || 0);
  const windByShares = !hasHum && ((windRate > .1) || (lowShare >= LOW_SHARE_WIND && ((speech.scores.snr ?? Infinity) < BED_SNR_DB || (quietActive && (quiet.scores.snr ?? Infinity) < BED_SNR_DB))));
  if (windByShares) {
    const specific = windRate > .1;
    findings.push({
      code: 'wind',
      severity: 'retest',
      significant: true,
      title: '疑似风噪或低频环境声',
      detail: specific
        ? `检测到不稳定的低频能量，约占 ${Math.round(windRate * 100)}% 的分析块。请检查风扇、空调、窗边气流或麦克风指向，回听原始录音后再决定。`
        : `低频声音约占 ${Math.round(lowShare * 100)}%，背景声比较近。本机分析没有把它单独判成风噪，也可能是风扇、空调或低频轰鸣；请回听确认来源。`,
      clipId: addClip('wind', 'wind'),
    });
  }

  const bedSnr = !quietActive ? speech.scores.snr : Math.min(
    speech.scores.snr ?? Infinity,
    quiet.scores.snr ?? Infinity,
  );
  const hasSpecific = findings.some(item => item.significant && ['hum', 'clicks', 'wind'].includes(item.code));
  if (!hasSpecific && bedSnr !== null && bedSnr < BED_SNR_DB) {
    const speechOnly = !quietActive && speech.rmsDb > QUIET_ACTIVE_DB;
    const source = quietActive && (quiet.scores.snr ?? Infinity) < BED_SNR_DB ? '安静段和说话段' : '说话段';
    findings.push({
      code: speechOnly ? 'speech-only' : 'bed',
      severity: 'retest',
      significant: true,
      title: speechOnly ? '只在说话时出现的杂音' : '背景声可能盖住人声',
      detail: `本机分析显示，${speechOnly ? '只在说话段，' : source + '，'}人声与背景只相差约 ${bedSnr.toFixed(0)} dB。分类无法可靠区分旁人说话、持续环境声或电流样杂音，背景声较明显，请回听确认。`,
      clipId: addClip('speech', speechOnly ? 'speech' : 'hum'),
    });
  } else if (!hasSpecific && speech.method === 'deesser' && (speech.scores.hi || 0) > 8) {
    findings.push({
      code: 'hiss',
      severity: 'review',
      significant: false,
      title: '高频嘶声或齿音偏强',
      detail: '高频能量偏高，但不能区分正常齿音与电流样嘶声。请回听原始录音确认，不据此直接判定失败。',
      clipId: addClip('speech', 'speech'),
    });
  } else if (!hasSpecific && !findings.length && quietActive && quiet.method !== 'none' && quiet.scores.snr !== null && quiet.scores.snr < BED_SNR_DB) {
    findings.push({
      code: 'quiet-bed',
      severity: 'review',
      significant: false,
      title: '安静段有持续背景声',
      detail: '安静段能测到背景声，但说话段没有足够证据说明它盖住人声。请回听确认；若实际听到电流声，请点“听到杂音”并重新试音。',
      clipId: addClip('quiet', 'quiet'),
    });
  }

  const significant = findings.some(item => item.significant);
  const uncertain = findings.some(item => ['bed', 'speech-only', 'wind', 'hiss', 'quiet-bed'].includes(item.code));
  const recommendDelay = significant;
  const verdict = recommendDelay ? 'retest' : uncertain ? 'listen' : 'clear';
  const summaryTitle = recommendDelay ? '建议调整后再开播' : uncertain ? '背景声较明显，请回听确认' : '未发现明确的持续杂音线索，仍请试听确认';
  const summaryDetail = recommendDelay
    ? `${uncertain ? '背景声来源还不能确定，请先回听原始录音。' : ''}先处理这次听到的杂音或电平问题，再重新完成 10 秒试音。本机分析只提供线索，不能代替试听。`
    : uncertain
      ? '录音里可能还有背景声。请播放原始录音确认；不确定就调整后再试一次。'
      : '本机分析没有给出明确的杂音线索，但仍要播放完整原始录音确认。';
  return {
    version: ANALYSIS_VERSION,
    engine: { ...ENGINE, local: true },
    analyzedAt: Date.now(),
    method: null,
    quiet: normalizedSegment(quietRaw),
    speech: normalizedSegment(speechRaw),
    findings,
    clips,
    verdict,
    significant,
    uncertain,
    recommendDelay,
    requiresRetest: recommendDelay,
    summaryTitle,
    summaryDetail,
    notice: uncertain ? '背景声较明显，请回听确认' : '',
  };
}

async function diagnose(input, options = {}) {
  const { sampleRate, quiet, speech } = validate(input);
  const classify = options.classify || await classifier();
  const quietPlan = classify(quiet, sampleRate);
  const speechPlan = classify(speech, sampleRate);
  const report = buildReport({ sampleRate, quietSamples: quiet, speechSamples: speech, quietPlan, speechPlan });
  return report;
}

module.exports = {
  ENGINE,
  ANALYSIS_VERSION,
  diagnose,
  _validate: validate,
  _analyzeWith: (input, classify) => diagnose(input, { classify }),
};
