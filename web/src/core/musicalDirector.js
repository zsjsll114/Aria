/* ============================================================
 * core/musicalDirector.js — Aria 原创「音乐-语义联合导演层」
 *
 * 解决自动文字 PV 两大顽疾：
 *   1. 「按固定 BPM 硬卡节拍」会在弱起（anacrusis）、空拍、说唱/慢板密度变化
 *      与变速（rubato）歌曲里全面翻车 → 本模块将声画分工解耦：
 *        · 逐字显隐严格忠于真实歌词时间轴（保留弱起与拖腔）；
 *        · 镜头呼吸、冲击、切景与留白由「局部自适应瞬态 + 人声长音包络 + 乐段弧线」驱动。
 *   2. 「每句随机/取模切模板，和歌词与旋律毫无联系」→ 本模块在整首歌级别编译出
 *      确定性的导演总谱（MusicalDirection）：
 *        · 乐段视觉语法锁定（verse / prechorus / chorus / bridge / interlude / outro），
 *          同一乐段保持连贯构图语汇，只在真正转折处破框切镜；
 *        · 句式结构识别（parallel 排比 / echo 复沓 / climax 爆发），连续呼应句分配
 *          成对镜像/接力构图而非随机抽卡；
 *        · 多语种意象动势映射（rise / fall / expand / gather / drift / still）+
 *          情感视觉锚词（focalWord），让入场矢量与阻尼真正听懂这句词；
 *        · 实时 MusicalFrameTracker：无须固定 BPM，自适应跟踪局部重拍脉冲 beatKick、
 *          拖腔长音延展 vocalSustain 与间奏留白深度 restDepth。
 *
 * 纯函数 + 无 DOM 依赖（AudioAnalyser 仅在显式传入或浏览器运行时可选读取），
 * 确定性可复现，单测全覆盖。
 * ============================================================ */

import { buildSceneGroups, lineStartOf, lineEndOf } from './lyricSceneGrouper.js';

/**
 * @typedef {'verse' | 'prechorus' | 'chorus' | 'bridge' | 'interlude' | 'outro'} SectionRole
 * @typedef {'sparse' | 'normal' | 'dense'} PaceDensity
 * @typedef {'solo' | 'parallel' | 'echo' | 'climax'} PhraseRelation
 * @typedef {'rise' | 'fall' | 'expand' | 'gather' | 'drift' | 'still'} MotionVector
 *
 * @typedef {object} LineDirection
 * @property {number} lineIndex
 * @property {number} startMs
 * @property {number} endMs
 * @property {number} sectionId
 * @property {SectionRole} sectionRole
 * @property {number} sectionProgress  0..1 within current musical section
 * @property {number} tension          0..1 combined narrative + acoustic tension
 * @property {number} energy           0..1 acoustic / structural energy
 * @property {PaceDensity} density
 * @property {number} charsPerSec
 * @property {number} postGapSec       silence gap to next line (s)
 * @property {boolean} hasPickup       short pickup / anacrusis phrasing feel
 * @property {boolean} isLongSustain   long held phrase / vocal sustain candidate
 * @property {PhraseRelation} phraseRelation
 * @property {number} pairGroupId      >=0 when paired with adjacent parallel/echo line, else -1
 * @property {number} pairSlot         0 = first of pair, 1 = mirrored response, -1 = unpaired
 * @property {MotionVector} motionVector
 * @property {{ dx: number, dy: number, scaleBias: number, damping: number }} motionVec2
 * @property {string} focalWord        visual emphasis anchor word (AI emotion word or poetic keyword)
 * @property {boolean} isSectionEntry  true on the very first line of a musical section
 *
 * @typedef {object} MusicalDirection
 * @property {LineDirection[]} lines
 * @property {number} sectionCount
 * @property {boolean} hasChorusSignal
 * @property {boolean} hasSpectralSignal
 * @property {(lineIndex: number) => LineDirection | null} getLine
 *
 * @typedef {object} MusicalFrameState
 * @property {number} beatKick         0..1 sharp transient impulse (adaptive local onset, tempo-agnostic)
 * @property {number} vocalSustain     0..1 sustained vocal energy during held notes
 * @property {number} energy           0..1 smoothed overall audio energy
 * @property {number} bass             0..1 smoothed low-band energy
 * @property {number} mid              0..1 smoothed vocal/mid-band energy
 * @property {number} high             0..1 smoothed upper harmonic/air energy
 * @property {number} tension          0..1 blended section + real-time tension
 * @property {number} restDepth        0..1 rises smoothly during interlude / post-line silence
 * @property {boolean} isBeatHit       true on frames crossing local onset trigger
 * @property {LineDirection | null} cue
 */

const CJK_CHAR_RE = /[\u2e80-\u9fff\u3040-\u30ff\uac00-\ud7af]/g;
const STRIP_PUNCT_RE = /[\s\u3000.,!?;:'"“”‘’()（）[\]【】<>《》—\-~·、。，！？；：…]+/g;

/**
 * 意象动势词典（中 / 英 / 日）：按“高辨识度空间/物理动势”归类，避免泛词误触。
 * @type {Array<{ vector: MotionVector, priority: number, re: RegExp, keywords: RegExp }>}
 */
const IMAGERY_RULES = [
  {
    vector: 'fall',
    priority: 1.15,
    re: /坠落|下坠|沉沦|下沉|坠入|飘落|掉落|落泪|眼泪|大雨|落雨|雪落|凋落|崩塌|失重|\b(?:fall(?:ing|en|s)?|drop(?:ping|s)?|sink(?:ing|s)?|rain(?:ing|drops)?|tears?|down(?:ward)?|drown(?:ing)?|gravity)\b|落ち|降る|沈む|涙|雨/i,
    keywords: /坠落|下坠|沉沦|下沉|飘落|落泪|眼泪|落雨|凋落|崩塌|失重|\b(?:falling|fallen|fall|drop|sink|rain|tears?|drown)\b|落ち|降る|沈む|涙/i,
  },
  {
    vector: 'rise',
    priority: 1.15,
    re: /飞翔|飞向|起飞|升起|仰望|星空|星辰|苍穹|天际|黎明|破晓|日出|云端|翅膀|逆风|攀登|腾空|\b(?:rise|rising|fly|flying|soar(?:ing)?|sky|stars?|dawn|sunrise|wings?|heaven|upward|lift(?:ing)?)\b|飛ぶ|昇る|見上げ|星空|翼|夜明け/i,
    keywords: /飞翔|升起|仰望|星空|星辰|黎明|破晓|云端|翅膀|腾空|\b(?:rise|rising|fly|flying|soar|sky|stars?|dawn|wings?)\b|飛ぶ|昇る|星空|翼/i,
  },
  {
    vector: 'expand',
    priority: 1.2,
    re: /破碎|碎裂|炸裂|爆发|燃烧|烈火|火焰|炽热|闪耀|绽放|光芒|璀璨|呐喊|撕裂|疯狂|烟火|雷鸣|星火|\b(?:shatter(?:ed|ing)?|burst(?:ing)?|explode|burn(?:ing)?|fire|flame|blaze|bloom|shine|radiant|scream|ignite|spark|thunder|fireworks?)\b|砕け|燃え|炎|爆発|輝|叫ぶ|花火/i,
    keywords: /破碎|炸裂|爆发|燃烧|火焰|绽放|璀璨|呐喊|撕裂|烟火|\b(?:shatter|burst|explode|burn|fire|flame|bloom|shine|scream|ignite)\b|砕け|燃え|爆発|花火/i,
  },
  {
    vector: 'gather',
    priority: 1.05,
    re: /拥抱|相拥|靠近|紧握|牵手|怀里|心底|归来|重逢|守候|依偎|挽留|贴近|深爱|\b(?:embrace|hold(?:ing)?|closer|together|hug|reunite|stay|heart|warmth|home|belong)\b|抱き|寄り添|繋ぐ|再会|そばに/i,
    keywords: /拥抱|相拥|靠近|紧握|牵手|重逢|依偎|深爱|\b(?:embrace|hold|closer|together|reunite|heart|warmth)\b|抱き|繋ぐ|再会/i,
  },
  {
    vector: 'still',
    priority: 1.0,
    re: /寂静|安静|静止|屏息|沉默|无声|空荡|孤独|黑夜|深夜|梦境|沉睡|微弱|停住|定格|冰冷|\b(?:silence|silent|still(?:ness)?|quiet|freeze|frozen|pause|empty|lonely|midnight|sleep|dream(?:ing)?|whisper|cold)\b|静か|沈黙|止まる|孤独|真夜中|眠る|夢/i,
    keywords: /寂静|静止|屏息|沉默|无声|孤独|黑夜|梦境|沉睡|定格|\b(?:silence|silent|still|quiet|freeze|lonely|midnight|dream|whisper)\b|静か|沈黙|止まる|孤独|夢/i,
  },
  {
    vector: 'drift',
    priority: 0.9,
    re: /微风|晚风|清风|风吹|漂流|流浪|奔跑|远方|云朵|海浪|潮汐|穿梭|追逐|时光|岁月|流逝|旅途|\b(?:wind|breeze|drift(?:ing)?|wander|run(?:ning)?|waves?|tide|chase|flow(?:ing)?|journey|horizon|time)\b|風|流れ|走る|彼方|波|旅/i,
    keywords: /晚风|风吹|漂流|奔跑|远方|海浪|潮汐|追逐|时光|流逝|\b(?:wind|breeze|drift|run|waves?|tide|flow|horizon)\b|風|流れ|走る|彼方/i,
  },
];

/** @type {Record<MotionVector, { dx: number, dy: number, scaleBias: number, damping: number }>} */
const MOTION_VEC2_MAP = {
  rise:   { dx: 0,    dy: -1.0, scaleBias: 1.03, damping: 0.92 },
  fall:   { dx: 0,    dy:  1.0, scaleBias: 0.98, damping: 0.88 },
  expand: { dx: 0,    dy: -0.2, scaleBias: 1.09, damping: 0.80 },
  gather: { dx: 0,    dy:  0.15, scaleBias: 0.95, damping: 0.94 },
  drift:  { dx: 1.0,  dy:  0,   scaleBias: 1.01, damping: 0.93 },
  still:  { dx: 0,    dy:  0,   scaleBias: 0.97, damping: 0.98 },
};

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * 归一化歌词文本用于句式/重复比对。
 * @param {string} raw
 * @returns {string}
 */
function normalizeText(raw) {
  return String(raw || '').trim().toLowerCase().replace(STRIP_PUNCT_RE, '');
}

/**
 * 计算有效发音单元数（CJK 按字，拉丁按词）。
 * @param {string} raw
 * @returns {number}
 */
function countSyllableUnits(raw) {
  const s = String(raw || '').trim();
  if (!s) return 0;
  const cjkMatches = s.match(CJK_CHAR_RE);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;
  const nonCjk = s.replace(CJK_CHAR_RE, ' ').trim();
  const latinWords = nonCjk ? nonCjk.split(/\s+/).filter((w) => /[A-Za-zÀ-ÖØ-öø-ÿ0-9]/.test(w)).length : 0;
  return Math.max(1, cjkCount + latinWords * 1.35);
}

/**
 * 计算两句歌词的句式相似度（公共前缀/后缀 + 长度对称 + 字符重叠），用于识别排比/复沓呼应句。
 * @param {string} aRaw
 * @param {string} bRaw
 * @returns {{ relation: PhraseRelation, score: number }}
 */
function detectPhraseRelation(aRaw, bRaw) {
  const a = normalizeText(aRaw);
  const b = normalizeText(bRaw);
  if (!a || !b || a.length < 3 || b.length < 3) {
    return { relation: 'solo', score: 0 };
  }
  if (a === b) {
    return { relation: 'echo', score: 1.0 };
  }
  const minLen = Math.min(a.length, b.length);
  const maxLen = Math.max(a.length, b.length);
  const lenRatio = minLen / maxLen;

  /* 前缀 / 后缀重合度（中文排比常见 "风那么冷… / 心那么空…" 或 "如果… / 如果…"） */
  let pref = 0;
  while (pref < minLen && a[pref] === b[pref]) pref++;
  let suff = 0;
  while (suff < minLen - pref && a[a.length - 1 - suff] === b[b.length - 1 - suff]) suff++;

  /* 英文词级首词呼应（"When the night..." / "When the rain..."） */
  const aWords = String(aRaw || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const bWords = String(bRaw || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  let sharedHeadWords = 0;
  while (sharedHeadWords < Math.min(aWords.length, bWords.length) && aWords[sharedHeadWords] === bWords[sharedHeadWords]) {
    sharedHeadWords++;
  }

  /* 结构骨架相似度（同位相同字比例，捕捉 "风那么冷 / 心那么空" 中间同字结构！） */
  let positionalSame = 0;
  if (lenRatio >= 0.72) {
    for (let i = 0; i < minLen; i++) {
      if (a[i] === b[i]) positionalSame++;
    }
  }
  const posRatio = positionalSame / maxLen;

  /* 首子句骨架对仗检测（如 "风那么冷 吹得我的心好疼" vs "心那么空 这个冬天没能相拥"） */
  const aHeadClause = normalizeText(String(aRaw || '').trim().split(/[\s,，、；;]+/).find(Boolean) || '');
  const bHeadClause = normalizeText(String(bRaw || '').trim().split(/[\s,，、；;]+/).find(Boolean) || '');
  let headClausePosRatio = 0;
  if (aHeadClause.length >= 3 && bHeadClause.length >= 3) {
    const cMin = Math.min(aHeadClause.length, bHeadClause.length);
    const cMax = Math.max(aHeadClause.length, bHeadClause.length);
    if (cMin / cMax >= 0.85) {
      let cSame = 0;
      for (let i = 0; i < cMin; i++) {
        if (aHeadClause[i] === bHeadClause[i]) cSame++;
      }
      headClausePosRatio = cSame / cMax;
    }
  }

  const overlapRatio = (pref + suff) / maxLen;
  if (overlapRatio >= 0.52 || (pref >= 3 && lenRatio >= 0.65) || (sharedHeadWords >= 2 && lenRatio >= 0.6)) {
    return { relation: overlapRatio >= 0.75 ? 'echo' : 'parallel', score: Math.max(overlapRatio, posRatio) };
  }
  if (posRatio >= 0.34 && lenRatio >= 0.78 && minLen >= 4) {
    return { relation: 'parallel', score: posRatio };
  }
  if (headClausePosRatio >= 0.48 && lenRatio >= 0.68) {
    return { relation: 'parallel', score: headClausePosRatio };
  }
  if (suff >= 3 && lenRatio >= 0.75) {
    return { relation: 'parallel', score: Math.max(overlapRatio, 0.45) };
  }
  /* 设问→作答呼应句（问句紧接陈述答句） */
  const aTrim = String(aRaw || '').trim();
  const bTrim = String(bRaw || '').trim();
  if (/[?？吗呢么]$/.test(aTrim) && !/[?？]$/.test(bTrim) && lenRatio >= 0.55) {
    return { relation: 'parallel', score: 0.52 };
  }
  /* 双子句工整对仗（两行都含明显气口，且前后子句字数对称） */
  const aParts = aTrim.split(/[\s,，、；;]+/).map(normalizeText).filter((p) => p.length >= 2);
  const bParts = bTrim.split(/[\s,，、；;]+/).map(normalizeText).filter((p) => p.length >= 2);
  if (aParts.length === 2 && bParts.length === 2) {
    const p0a = aParts[0] || '';
    const p1a = aParts[1] || '';
    const p0b = bParts[0] || '';
    const p1b = bParts[1] || '';
    if (Math.abs(p0a.length - p0b.length) <= 1 && Math.abs(p1a.length - p1b.length) <= 1 && p0a.length >= 3 && p1a.length >= 3) {
      return { relation: 'parallel', score: 0.48 };
    }
  }
  return { relation: 'solo', score: 0 };
}

/**
 * 识别单句的语义动势矢量与视觉锚词。
 * @param {string} text
 * @param {string[]} emotionWords
 * @returns {{ motionVector: MotionVector, focalWord: string }}
 */
function analyzeLineSemantics(text, emotionWords) {
  const s = String(text || '').trim();
  let focalWord = '';
  const lower = s.toLowerCase();

  /* 优先采用 AI 情绪分析标注的情感词作为视觉锚点 */
  for (let i = 0; i < emotionWords.length; i++) {
    const w = emotionWords[i];
    if (w && w.length >= 2 && lower.includes(w.toLowerCase())) {
      focalWord = w;
      break;
    }
  }

  /** @type {MotionVector} */
  let bestVec = 'drift';
  let bestScore = 0;
  let imageryKeyword = '';

  for (let i = 0; i < IMAGERY_RULES.length; i++) {
    const rule = IMAGERY_RULES[i];
    if (!rule) continue;
    if (rule.re.test(s)) {
      const m = s.match(rule.keywords);
      const score = rule.priority + (m ? 0.15 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestVec = rule.vector;
        if (m && m[0]) imageryKeyword = m[0];
      }
    }
  }

  if (!focalWord && imageryKeyword) {
    focalWord = imageryKeyword;
  }

  return {
    motionVector: bestScore > 0 ? bestVec : 'drift',
    focalWord,
  };
}

/**
 * 在离线频谱剖面中计算 [startSec, endSec] 区间的平均能量与瞬态。
 * @param {Array<{ time: number, energy: number, vocalEnergy?: number, flux?: number }> | null | undefined} profile
 * @param {number} startSec
 * @param {number} endSec
 * @returns {{ energy: number, vocal: number, flux: number } | null}
 */
function sampleSpectralWindow(profile, startSec, endSec) {
  if (!Array.isArray(profile) || profile.length === 0) return null;
  let eSum = 0;
  let vSum = 0;
  let fSum = 0;
  let cnt = 0;
  const lo = Math.max(0, startSec - 0.15);
  const hi = Math.max(lo + 0.3, endSec + 0.15);
  for (let i = 0; i < profile.length; i++) {
    const pt = profile[i];
    if (!pt || !Number.isFinite(pt.time)) continue;
    if (pt.time < lo) continue;
    if (pt.time > hi) break;
    eSum += Number(pt.energy) || 0;
    vSum += pt.vocalEnergy !== undefined ? (Number(pt.vocalEnergy) || 0) : (Number(pt.energy) || 0);
    fSum += Number(pt.flux) || 0;
    cnt++;
  }
  if (cnt === 0) return null;
  return { energy: eSum / cnt, vocal: vSum / cnt, flux: fSum / cnt };
}

/**
 * 判断时间点是否落入高潮/副歌区间。
 * @param {Array<{ start: number, end: number }> | null | undefined} segments
 * @param {number} midSec
 * @returns {boolean}
 */
function isInChorusSegments(segments, midSec) {
  if (!Array.isArray(segments) || segments.length === 0) return false;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (!seg) continue;
    const s = Number(seg.start);
    const e = Number(seg.end);
    if (Number.isFinite(s) && Number.isFinite(e) && midSec >= s - 0.35 && midSec <= e + 0.35) {
      return true;
    }
  }
  return false;
}

/**
 * 编译整首歌的「音乐-语义联合导演总谱」（纯函数，确定性输出）。
 *
 * @param {Array<any>} lyrics
 * @param {{
 *   chorusSegments?: Array<{ start: number, end: number }> | null | undefined,
 *   spectralProfile?: Array<{ time: number, energy: number, vocalEnergy?: number, flux?: number }> | null | undefined,
 *   emotionWords?: Array<string | { word?: string }> | null | undefined,
 * }} [opts]
 * @returns {MusicalDirection}
 */
export function compileMusicalDirection(lyrics, opts = {}) {
  const safeLines = Array.isArray(lyrics) ? lyrics : [];
  if (safeLines.length === 0) {
    return {
      lines: [],
      sectionCount: 0,
      hasChorusSignal: false,
      hasSpectralSignal: false,
      getLine: () => null,
    };
  }

  const chorusSegments = Array.isArray(opts.chorusSegments) ? opts.chorusSegments : [];
  const spectralProfile = Array.isArray(opts.spectralProfile) ? opts.spectralProfile : [];
  const rawEmo = Array.isArray(opts.emotionWords) ? opts.emotionWords : [];
  /** @type {string[]} */
  const emotionWords = rawEmo
    .map((w) => (typeof w === 'string' ? w.trim() : String((w && w.word) || '').trim()))
    .filter((w) => w.length >= 2);

  /* 1. 复用乐段/镜组划分作为基础段落骨架，按原始行对象反查索引并合并同质相邻镜组 */
  /** @type {Map<any, number>} */
  const lineIndexMap = new Map();
  for (let i = 0; i < safeLines.length; i++) {
    lineIndexMap.set(safeLines[i], i);
  }
  const groups = buildSceneGroups(safeLines, { maxLines: 4, maxSpanSec: 8 });
  /** @type {Map<number, { sectionId: number, kind: string, posInSec: number, secLen: number }>} */
  const lineSecMap = new Map();
  let sectionCounter = 0;
  let prevKind = '';
  let prevEndSec = -999;
  let prevIsChorus = false;
  /** @type {Array<{ sectionId: number, kind: string, lineIndices: number[] }>} */
  const sections = [];

  for (let gi = 0; gi < groups.length; gi++) {
    const g = groups[gi];
    if (!g || !Array.isArray(g.lines) || g.lines.length === 0) continue;
    /** @type {number[]} */
    const groupIndices = [];
    let gChorusHits = 0;
    for (let j = 0; j < g.lines.length; j++) {
      const li = g.lines[j];
      const idx = lineIndexMap.get(li);
      if (idx !== undefined) {
        groupIndices.push(idx);
        const startSec = lineStartOf(li) / 1000;
        const endSec = lineEndOf(li) / 1000;
        if (isInChorusSegments(chorusSegments, (startSec + endSec) * 0.5)) {
          gChorusHits++;
        }
      }
    }
    if (groupIndices.length === 0) continue;

    const kind = String(g.kind || 'verse');
    const gStartSec = Number.isFinite(g.start) ? g.start : (lineStartOf(g.lines[0]) / 1000);
    const gEndSec = Number.isFinite(g.end) ? g.end : (lineEndOf(g.lines[g.lines.length - 1]) / 1000);
    const interGapSec = sections.length > 0 ? Math.max(0, gStartSec - prevEndSec) : 0;
    const gIsChorus = chorusSegments.length > 0 && (gChorusHits / groupIndices.length) >= 0.5;

    const shouldSplit = sections.length === 0
      || kind !== prevKind
      || gIsChorus !== prevIsChorus
      || interGapSec >= 1.8;

    if (shouldSplit) {
      sections.push({ sectionId: sectionCounter++, kind, lineIndices: [] });
    }
    const curSec = sections[sections.length - 1];
    if (curSec) {
      for (let k = 0; k < groupIndices.length; k++) {
        const idx = groupIndices[k];
        if (idx !== undefined) curSec.lineIndices.push(idx);
      }
    }
    prevKind = kind;
    prevEndSec = gEndSec;
    prevIsChorus = gIsChorus;
  }

  /* 2. 统计整首歌文本复现次数（高重复段落倾向副歌，即使无离线高潮段也能精准识别） */
  /** @type {Map<string, number>} */
  const textFreq = new Map();
  for (let i = 0; i < safeLines.length; i++) {
    const norm = normalizeText(String(safeLines[i]?.original || safeLines[i]?.text || ''));
    if (norm.length >= 4) {
      textFreq.set(norm, (textFreq.get(norm) || 0) + 1);
    }
  }

  /* 3. 为每个乐段融合声学高潮、频谱能量与文本重复，确定最终 SectionRole */
  const hasChorusSignal = chorusSegments.length > 0;
  const hasSpectralSignal = spectralProfile.length >= 4;

  /** @type {SectionRole[]} */
  const sectionRoles = sections.map((sec, sIdx) => {
    let chorusHits = 0;
    let repeatHits = 0;
    let energySum = 0;
    let energyCnt = 0;

    for (let k = 0; k < sec.lineIndices.length; k++) {
      const idx = sec.lineIndices[k];
      if (idx === undefined) continue;
      const ln = safeLines[idx];
      if (!ln) continue;
      const startSec = lineStartOf(ln) / 1000;
      const endSec = lineEndOf(ln) / 1000;
      const midSec = (startSec + endSec) * 0.5;
      if (isInChorusSegments(chorusSegments, midSec)) chorusHits++;
      const norm = normalizeText(String(ln.original || ln.text || ''));
      if ((textFreq.get(norm) || 0) >= 2) repeatHits++;
      const sp = sampleSpectralWindow(spectralProfile, startSec, endSec);
      if (sp) {
        energySum += sp.energy;
        energyCnt++;
      }
    }

    const total = Math.max(1, sec.lineIndices.length);
    const chorusRatio = chorusHits / total;
    const repeatRatio = repeatHits / total;
    const avgEnergy = energyCnt > 0 ? energySum / energyCnt : -1;

    if (sec.kind === 'outro' && sIdx === sections.length - 1 && chorusRatio < 0.4) return 'outro';
    if (chorusRatio >= 0.45 || sec.kind === 'chorus') return 'chorus';
    if (!hasChorusSignal && repeatRatio >= 0.40 && sIdx > 0 && total >= 2) return 'chorus';
    if (sec.kind === 'break' || sec.kind === 'breath') return 'bridge';
    if (avgEnergy >= 0 && avgEnergy < 0.30 && sIdx > 0 && sIdx < sections.length - 1) return 'bridge';
    return 'verse';
  });

  /* ★ 冷启动弧线兜底：若尚无外部高潮信号且全曲无完全重复副歌，但已有 >=3 段结构，
     按「声学能量 + 意象张力 + 词流速率 + 黄金比例曲式位置」定位主高潮段，确保首秒就有清晰的起承转合 */
  if (!hasChorusSignal && !sectionRoles.includes('chorus') && sections.length >= 3) {
    let bestIdx = -1;
    let bestScore = -1;
    /** @type {number[]} */
    const secScores = new Array(sections.length).fill(0);
    for (let sIdx = 1; sIdx < sections.length; sIdx++) {
      const sec = sections[sIdx];
      if (!sec || sec.lineIndices.length < 2) continue;
      let spSum = 0;
      let spCnt = 0;
      let intensityHits = 0;
      let paceSum = 0;
      for (let k = 0; k < sec.lineIndices.length; k++) {
        const li = sec.lineIndices[k];
        if (li === undefined) continue;
        const ln = safeLines[li];
        if (!ln) continue;
        const txt = String(ln.original || ln.text || '').trim();
        const sMs = lineStartOf(ln);
        const eMs = Math.max(sMs + 250, lineEndOf(ln));
        const sp = sampleSpectralWindow(spectralProfile, sMs / 1000, eMs / 1000);
        if (sp) { spSum += sp.energy; spCnt++; }
        const sem = analyzeLineSemantics(txt, emotionWords);
        if (sem.motionVector === 'expand' || sem.motionVector === 'rise' || sem.focalWord) intensityHits++;
        paceSum += countSyllableUnits(txt) / Math.max(0.4, (eMs - sMs) / 1000);
      }
      const cnt = Math.max(1, sec.lineIndices.length);
      const posRatio = sIdx / Math.max(1, sections.length - 1);
      const arcPrior = (sections.length <= 3)
        ? (posRatio >= 0.4 ? 0.24 : 0.14)
        : ((posRatio >= 0.28 && posRatio <= 0.85) ? 0.30 : 0.12);
      const spScore = spCnt > 0 ? (spSum / spCnt) * 0.55 : 0;
      const semScore = (intensityHits / cnt) * 0.45;
      const paceScore = clamp((paceSum / cnt) / 5.5, 0, 1) * 0.26;
      const totalScore = arcPrior + spScore + semScore + paceScore;
      secScores[sIdx] = totalScore;
      if (totalScore > bestScore) {
        bestScore = totalScore;
        bestIdx = sIdx;
      }
    }
    if (bestIdx >= 1) {
      sectionRoles[bestIdx] = 'chorus';
      for (let sIdx = 1; sIdx < sections.length; sIdx++) {
        if (sIdx !== bestIdx && (secScores[sIdx] || 0) >= bestScore * 0.90 && Math.abs(sIdx - bestIdx) >= 2) {
          sectionRoles[sIdx] = 'chorus';
        }
      }
      const lastChorus = sectionRoles.lastIndexOf('chorus');
      if (lastChorus >= 0 && lastChorus < sections.length - 1 && sectionRoles[sections.length - 1] === 'verse') {
        sectionRoles[sections.length - 1] = 'outro';
      }
    }
  }

  /* 若某非副歌段紧邻副歌之前，且不是结尾，升级为 prechorus（蓄力段） */
  for (let sIdx = 0; sIdx < sectionRoles.length - 1; sIdx++) {
    if (sectionRoles[sIdx] === 'verse' && sectionRoles[sIdx + 1] === 'chorus') {
      const sec = sections[sIdx];
      if (sec && sec.lineIndices.length >= 2) {
        sectionRoles[sIdx] = 'prechorus';
      }
    }
  }

  for (let sIdx = 0; sIdx < sections.length; sIdx++) {
    const sec = sections[sIdx];
    if (!sec) continue;
    const role = sectionRoles[sIdx] || 'verse';
    const len = Math.max(1, sec.lineIndices.length);
    for (let pos = 0; pos < sec.lineIndices.length; pos++) {
      const idx = sec.lineIndices[pos];
      if (idx !== undefined) {
        lineSecMap.set(idx, { sectionId: sec.sectionId, kind: role, posInSec: pos, secLen: len });
      }
    }
  }

  /* 4. 逐行编译节奏密度、语义动势与句式呼应 */
  /** @type {LineDirection[]} */
  const compiled = new Array(safeLines.length);
  let nextPairGroupId = 0;

  for (let i = 0; i < safeLines.length; i++) {
    const ln = safeLines[i];
    const text = String(ln?.original || ln?.text || '').trim();
    const startMs = lineStartOf(ln);
    const endMs = Math.max(startMs + 250, lineEndOf(ln));
    const durSec = Math.max(0.35, (endMs - startMs) / 1000);
    const nextLn = safeLines[i + 1];
    const postGapSec = nextLn ? Math.max(0, (lineStartOf(nextLn) - endMs) / 1000) : 4.0;

    const units = countSyllableUnits(text);
    const charsPerSec = units / durSec;
    /** @type {PaceDensity} */
    const density = charsPerSec >= 4.2 ? 'dense' : (charsPerSec <= 2.15 ? 'sparse' : 'normal');

    /* 弱起 / 抢拍特征：首词短促或前一行无缝紧接 */
    const prevLn = safeLines[i - 1];
    const preGapSec = prevLn ? Math.max(0, (startMs - lineEndOf(prevLn)) / 1000) : 2.0;
    const wordsArr = Array.isArray(ln?.words) ? ln.words : null;
    const firstWordDurMs = (wordsArr && wordsArr[0] && Number.isFinite(wordsArr[0].end) && Number.isFinite(wordsArr[0].start))
      ? (wordsArr[0].end - wordsArr[0].start) : 0;
    const hasPickup = (firstWordDurMs > 0 && firstWordDurMs <= 210 && units >= 4) || (preGapSec < 0.08 && i > 0);

    const secInfo = lineSecMap.get(i) || { sectionId: 0, kind: 'verse', posInSec: 0, secLen: 1 };
    const sectionRole = /** @type {SectionRole} */ (secInfo.kind);
    const sectionProgress = secInfo.secLen > 1 ? (secInfo.posInSec / (secInfo.secLen - 1)) : 0.5;
    const isSectionEntry = secInfo.posInSec === 0;

    const sp = sampleSpectralWindow(spectralProfile, startMs / 1000, endMs / 1000);
    const baseRoleEnergy =
      sectionRole === 'chorus' ? 0.82 :
      sectionRole === 'prechorus' ? (0.50 + sectionProgress * 0.28) :
      sectionRole === 'bridge' ? 0.34 :
      sectionRole === 'outro' ? 0.28 : 0.46;
    const energy = sp ? clamp(sp.energy * 0.65 + baseRoleEnergy * 0.35, 0.08, 1.0) : baseRoleEnergy;

    /* 拖腔长音判定：单字均时长较长，或高人声低瞬态 */
    const avgSecPerUnit = durSec / Math.max(1, units);
    const isLongSustain = (avgSecPerUnit >= 0.52 && durSec >= 2.2)
      || Boolean(sp && sp.vocal >= 0.55 && sp.flux <= 0.25 && durSec >= 2.0);

    const { motionVector: rawMotion, focalWord } = analyzeLineSemantics(text, emotionWords);
    /** @type {MotionVector} */
    let motionVector = rawMotion;
    /* 若无显式意象词，按乐段气质给一个稳定且合拍的默认动势（避免每句无意义乱晃） */
    if (motionVector === 'drift') {
      if (sectionRole === 'bridge' || sectionRole === 'outro') motionVector = 'still';
      else if (sectionRole === 'chorus' && energy >= 0.78) motionVector = 'expand';
      else if (sectionRole === 'prechorus' && sectionProgress >= 0.5) motionVector = 'rise';
    }

    const baseTension =
      sectionRole === 'chorus' ? 0.88 :
      sectionRole === 'prechorus' ? (0.45 + sectionProgress * 0.42) :
      sectionRole === 'bridge' ? 0.30 :
      sectionRole === 'outro' ? 0.20 : 0.40;
    const tension = clamp(baseTension * 0.65 + energy * 0.35, 0.05, 1.0);

    compiled[i] = {
      lineIndex: i,
      startMs,
      endMs,
      sectionId: secInfo.sectionId,
      sectionRole,
      sectionProgress,
      tension,
      energy,
      density,
      charsPerSec: Math.round(charsPerSec * 100) / 100,
      postGapSec: Math.round(postGapSec * 100) / 100,
      hasPickup,
      isLongSustain,
      phraseRelation: (sectionRole === 'chorus' && isSectionEntry) ? 'climax' : 'solo',
      pairGroupId: -1,
      pairSlot: -1,
      motionVector,
      motionVec2: MOTION_VEC2_MAP[motionVector],
      focalWord,
      isSectionEntry,
    };
  }

  /* 5. 配对相邻排比/复沓呼应句（限同一乐段内，跨段不乱配对） */
  for (let i = 0; i < compiled.length - 1; i++) {
    const a = compiled[i];
    const b = compiled[i + 1];
    if (!a || !b) continue;
    if (a.pairGroupId !== -1 || b.pairGroupId !== -1) continue;
    if (a.sectionId !== b.sectionId) continue;
    if (a.postGapSec > 3.2) continue;

    const textA = String(safeLines[i]?.original || safeLines[i]?.text || '');
    const textB = String(safeLines[i + 1]?.original || safeLines[i + 1]?.text || '');
    const rel = detectPhraseRelation(textA, textB);
    if (rel.relation === 'parallel' || rel.relation === 'echo') {
      const gid = nextPairGroupId++;
      a.phraseRelation = rel.relation;
      b.phraseRelation = rel.relation;
      a.pairGroupId = gid;
      b.pairGroupId = gid;
      a.pairSlot = 0;
      b.pairSlot = 1;
      i++; /* 成对配对，不重叠串联 */
    }
  }

  return {
    lines: compiled,
    sectionCount: sections.length,
    hasChorusSignal,
    hasSpectralSignal,
    getLine(lineIndex) {
      if (!Number.isInteger(lineIndex) || lineIndex < 0 || lineIndex >= compiled.length) return null;
      return compiled[lineIndex] || null;
    },
  };
}

/**
 * 模块级声学导演上下文（由 services/aiAnalyzer 在高潮检测与 FFT 频谱分析完成后写入，
 * 供所有视觉器零耦合共享，无需向 globalThis 追加新键）。
 */
/** @type {{ chorusSegments: Array<{ start: number, end: number }>, spectralProfile: Array<{ time: number, energy: number, vocalEnergy?: number, flux?: number }> }} */
let _acousticDirectorContext = {
  chorusSegments: [],
  spectralProfile: [],
};

/**
 * 更新当前曲目的声学高潮区间与 0.5s 频谱能量轮廓。
 * @param {{ chorusSegments?: any[], spectralProfile?: any[] } | null} [ctx]
 */
export function setAcousticDirectorContext(ctx) {
  _acousticDirectorContext = {
    chorusSegments: Array.isArray(ctx?.chorusSegments) ? ctx.chorusSegments : [],
    spectralProfile: Array.isArray(ctx?.spectralProfile) ? ctx.spectralProfile : [],
  };
}

/**
 * 获取当前曲目的声学高潮区间与 0.5s 频谱轮廓。
 * @returns {{ chorusSegments: Array<{ start: number, end: number }>, spectralProfile: Array<{ time: number, energy: number, vocalEnergy?: number, flux?: number }> }}
 */
export function getAcousticDirectorContext() {
  return _acousticDirectorContext;
}

/**
 * 实时声画动态追踪器（Tempo-Agnostic Adaptive Beat & Sustain Tracker）
 *
 * 不依赖固定 BPM，实时追踪：
 *   - beatKick     : 局部低频/全频瞬态重拍脉冲（自动适应变速、停拍、双倍速）
 *   - vocalSustain : 人声中频持续抬升且低瞬态时的拖腔延展度
 *   - restDepth    : 间奏/行后空拍留白深度（0 = 演唱中, 1 = 深度留白呼吸）
 */
export class MusicalFrameTracker {
  constructor() {
    /** @type {Uint8Array<ArrayBuffer> | null} */
    this._freqBuf = null;
    this._bassAvg = 0;
    this._energyAvg = 0;
    this._prevEnergy = 0;
    this._beatKick = 0;
    this._vocalSustain = 0;
    this._energy = 0;
    this._bass = 0;
    this._mid = 0;
    this._high = 0;
    this._restDepth = 0;
    this._lastBeatAtMs = -9999;
    this._lastTimeMs = -1;
    this._lastStepPerf = 0;
  }

  reset() {
    this._bassAvg = 0;
    this._energyAvg = 0;
    this._prevEnergy = 0;
    this._beatKick = 0;
    this._vocalSustain = 0;
    this._energy = 0;
    this._bass = 0;
    this._mid = 0;
    this._high = 0;
    this._restDepth = 0;
    this._lastBeatAtMs = -9999;
    this._lastTimeMs = -1;
    this._lastStepPerf = 0;
  }

  /**
   * 采样一帧实时音频频谱（若外部已提供归一化频段则直接消费，零额外 FFT 开销）。
   * @param {{ bass?: number, mid?: number, high?: number, energy?: number } | null} [externalBands]
   * @returns {{ bass: number, mid: number, high: number, energy: number, live: boolean }}
   */
  _readBands(externalBands) {
    if (externalBands && typeof externalBands.energy === 'number') {
      return {
        bass: clamp(Number(externalBands.bass) || 0, 0, 1),
        mid: clamp(Number(externalBands.mid) || 0, 0, 1),
        high: clamp(Number(externalBands.high) || 0, 0, 1),
        energy: clamp(Number(externalBands.energy) || 0, 0, 1),
        live: true,
      };
    }
    try {
      const g = typeof globalThis !== 'undefined' ? /** @type {any} */ (globalThis) : null;
      const analyser = g ? (g.playerAudioAnalyser || g.audioAnalyser || g.analyser || null) : null;
      if (!analyser || typeof analyser.getByteFrequencyData !== 'function') {
        return { bass: 0, mid: 0, high: 0, energy: 0, live: false };
      }
      const len = Number(analyser.frequencyBinCount) || 0;
      if (len <= 0) return { bass: 0, mid: 0, high: 0, energy: 0, live: false };
      if (!this._freqBuf || this._freqBuf.length !== len) {
        this._freqBuf = new Uint8Array(new ArrayBuffer(len));
      }
      analyser.getByteFrequencyData(this._freqBuf);

      const bEnd = Math.max(2, Math.min(len, Math.floor(len * 0.08)));
      const mEnd = Math.max(bEnd + 2, Math.min(len, Math.floor(len * 0.36)));
      const hEnd = Math.max(mEnd + 2, Math.min(len, Math.floor(len * 0.78)));

      let bSum = 0;
      for (let i = 0; i < bEnd; i++) bSum += this._freqBuf[i] || 0;
      let mSum = 0;
      for (let i = bEnd; i < mEnd; i++) mSum += this._freqBuf[i] || 0;
      let hSum = 0;
      for (let i = mEnd; i < hEnd; i++) hSum += this._freqBuf[i] || 0;

      const bass = bSum / Math.max(1, bEnd) / 255;
      const mid = mSum / Math.max(1, mEnd - bEnd) / 255;
      const high = hSum / Math.max(1, hEnd - mEnd) / 255;
      const energy = bass * 0.45 + mid * 0.40 + high * 0.15;
      return { bass, mid, high, energy, live: true };
    } catch {
      return { bass: 0, mid: 0, high: 0, energy: 0, live: false };
    }
  }

  /**
   * 推进一帧导演状态。
   * @param {number} timeMs
   * @param {number} activeLineIndex
   * @param {MusicalDirection | null} direction
   * @param {{ bass?: number, mid?: number, high?: number, energy?: number } | null} [externalBands]
   * @returns {MusicalFrameState}
   */
  step(timeMs, activeLineIndex, direction, externalBands = null) {
    const nowPerf = (typeof performance !== 'undefined' && typeof performance.now === 'function')
      ? performance.now() : timeMs;
    const rawTimeDeltaMs = this._lastTimeMs >= 0 ? (timeMs - this._lastTimeMs) : -1;
    let dtSec = 1 / 60;
    if (rawTimeDeltaMs > 0 && rawTimeDeltaMs <= 250) {
      dtSec = clamp(rawTimeDeltaMs / 1000, 0.004, 0.1);
    } else if (this._lastStepPerf > 0) {
      dtSec = clamp((nowPerf - this._lastStepPerf) / 1000, 0.004, 0.1);
    }
    this._lastTimeMs = timeMs;
    this._lastStepPerf = nowPerf;

    const cue = direction ? direction.getLine(activeLineIndex) : null;
    const bands = this._readBands(externalBands);

    /* 1. 留白/间奏深度：当播放时刻超过当前句尾超过 0.45s（或尚未进首句）时平滑进入呼吸留白 */
    let inRest = false;
    if (!cue) {
      inRest = true;
    } else if (timeMs > cue.endMs + 450 && cue.postGapSec >= 1.6) {
      inRest = true;
    } else if (timeMs < cue.startMs - 500) {
      inRest = true;
    }
    const restTarget = inRest ? 1 : 0;
    const restRate = inRest ? 1.8 : 6.5;
    this._restDepth += (restTarget - this._restDepth) * clamp(dtSec * restRate, 0, 1);

    /* 2. 实时局部自适应节拍脉冲 & 拖腔长音包络 */
    let isBeatHit = false;
    if (bands.live) {
      const alpha = clamp(dtSec * 12, 0.08, 0.45);
      this._bass += (bands.bass - this._bass) * alpha;
      this._mid += (bands.mid - this._mid) * alpha;
      this._high += (bands.high - this._high) * alpha;
      this._energy += (bands.energy - this._energy) * alpha;

      const flux = Math.max(0, bands.energy - this._prevEnergy);
      this._prevEnergy = bands.energy;

      if (this._bassAvg <= 0.001) {
        this._bassAvg = bands.bass;
        this._energyAvg = bands.energy;
      } else {
        const refractoryOk = (timeMs - this._lastBeatAtMs) >= 190 || timeMs < this._lastBeatAtMs;
        const bassSpike = bands.bass > 0.24 && bands.bass > this._bassAvg * 1.32;
        const fluxSpike = flux > 0.10 && bands.energy > this._energyAvg * 1.18;
        if (refractoryOk && (bassSpike || fluxSpike)) {
          const strength = clamp(
            Math.max(
              (bands.bass - this._bassAvg) * 2.6,
              flux * 3.2
            ),
            0.35,
            1.0
          );
          this._beatKick = Math.max(this._beatKick, strength);
          this._lastBeatAtMs = timeMs;
          isBeatHit = true;
        }
        const avgDecay = clamp(dtSec * 3.0, 0.02, 0.18);
        this._bassAvg += (bands.bass - this._bassAvg) * avgDecay;
        this._energyAvg += (bands.energy - this._energyAvg) * avgDecay;
      }

      /* 拖腔长音：中频人声持续高于阈值且瞬态波动平缓 */
      const sustainTarget = (!inRest && bands.mid > 0.28 && flux < 0.055)
        ? clamp((bands.mid - 0.24) * 1.6 + (cue && cue.isLongSustain ? 0.25 : 0), 0, 1)
        : (cue && cue.isLongSustain && !inRest ? 0.35 : 0);
      this._vocalSustain += (sustainTarget - this._vocalSustain) * clamp(dtSec * 3.2, 0, 1);
    } else {
      /* 无实时频谱（如预览 / 静音测试）：优雅退化到乐段能量与长音静态提示 */
      const fallbackE = cue ? cue.energy : 0.25;
      this._energy += (fallbackE - this._energy) * clamp(dtSec * 4, 0, 1);
      this._bass = this._energy * 0.85;
      this._mid = this._energy * 0.9;
      this._high = this._energy * 0.5;
      const susTarget = (cue && cue.isLongSustain && !inRest) ? 0.55 : 0;
      this._vocalSustain += (susTarget - this._vocalSustain) * clamp(dtSec * 3, 0, 1);
    }

    /* beatKick 指数衰减（~220ms 自然收尾，不呆滞） */
    this._beatKick *= Math.exp(-dtSec * 7.2);
    if (this._beatKick < 0.004) this._beatKick = 0;

    const sectionTension = cue ? cue.tension : 0.22;
    const tension = clamp(sectionTension * 0.65 + this._energy * 0.35, 0, 1);

    return {
      beatKick: this._beatKick,
      vocalSustain: this._vocalSustain,
      energy: this._energy,
      bass: this._bass,
      mid: this._mid,
      high: this._high,
      tension,
      restDepth: this._restDepth,
      isBeatHit,
      cue,
    };
  }
}
