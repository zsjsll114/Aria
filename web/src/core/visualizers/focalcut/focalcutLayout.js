/* ============================================================
 * focalcutLayout.js — 「镜幕 · FocalCut」巨型溢出闪切 × 胶片排印编译器
 *
 * 将歌词编译为展墙与「逐词/逐块闪切镜头队列（cutCards）」：
 *   - 保留完整展墙/行/逐字坐标与情感词渐变切片（兼容既有契约与单测）；
 *   - 为每一行额外拆出高冲击力「闪切词卡（cutCards）」：
 *     · 主歌：按 2~4 字语义节奏块硬切，每切一卡换巨型溢出构图；
 *     · 副歌 / 情感词 / 高张力句：逐词甚至单字巨幅撑爆闪切（可以大到装不下）；
 *   - 8 种溢出破框构图原型：
 *     full-bleed-center / bleed-left / bleed-right / stacked-slab /
 *     diagonal-slash / vertical-pillar / echo-repeat / invert-punch。
 * ============================================================ */

import { buildSceneGroups } from '../../lyricSceneGrouper.js';
import { deriveEmotionGradient, diversifyEmotionPalette, interpolateHexColor } from '../../../utils/colorUtils.js';

export const WORLD_W = 1920;
export const WORLD_H = 1080;

const CJK_RE = /[\u2e80-\u9fff\u3040-\u30ff\uac00-\ud7af]/;
const WALL_ARCHETYPES = ['editorial-left', 'cinema-center', 'staggered-step', 'gallery-right'];

const ZH_SEGMENTER = (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function')
  ? new Intl.Segmenter('zh-CN', { granularity: 'word' })
  : null;

const CJK_PARTICLES = new Set(['的', '了', '着', '过', '地', '得', '啊', '呢', '吧', '吗', '呀', '哦']);

const SHOT_TEMPLATES_CJK = [
  'full-bleed-center',
  'bleed-left',
  'stacked-slab',
  'bleed-right',
  'diagonal-slash',
  'vertical-pillar',
  'echo-repeat',
];

const SHOT_TEMPLATES_LATIN = [
  'full-bleed-center',
  'bleed-left',
  'stacked-slab',
  'bleed-right',
  'diagonal-slash',
  'echo-repeat',
];

const COMPOSITIONS_CJK = [
  'swiss-grid',
  'diagonal-shutter',
  'vertical-editorial',
  'cover-aperture',
  'bleed-monolith',
  'echo-ticker',
];

const COMPOSITIONS_LATIN = [
  'swiss-grid',
  'diagonal-shutter',
  'cover-aperture',
  'bleed-monolith',
  'echo-ticker',
];

function isCjk(ch) {
  return CJK_RE.test(ch);
}

function charWidthRatio(ch) {
  if (ch === ' ') return 0.34;
  if (isCjk(ch)) return 1.04;
  if (/[.,'’!?:;|()[\]"-]/.test(ch)) return 0.36;
  if (/[MW@#%&]/.test(ch)) return 0.80;
  if (/[ilIjtfr]/.test(ch)) return 0.36;
  return 0.62;
}

/* 将一句歌词拆分为渲染单元（CJK 单字 / 拉丁整词 / 空格），保留精确词界时间戳 */
function buildLineUnits(line) {
  const text = String(line.original || line.text || '').trim();
  const lineStart = line.start !== undefined ? Number(line.start) : (Number(line.time) || 0);
  const rawEnd = line.end !== undefined ? Number(line.end) : lineStart + (Number(line.duration) || 4200);
  const lineEnd = Math.max(lineStart + 240, rawEnd);
  const units = [];

  const splitRaw = (str, ws, we) => {
    const tokens = [];
    let buf = '';
    const flush = () => {
      if (buf) {
        tokens.push({ t: buf, isSpace: false, w: Array.from(buf).reduce((s, c) => s + charWidthRatio(c), 0) });
        buf = '';
      }
    };
    for (const ch of Array.from(String(str || ''))) {
      if (isCjk(ch)) {
        flush();
        tokens.push({ t: ch, isSpace: false, w: charWidthRatio(ch) });
      } else if (ch === ' ') {
        flush();
        tokens.push({ t: ' ', isSpace: true, w: 0.34 });
      } else {
        buf += ch;
      }
    }
    flush();

    const totalW = tokens.reduce((s, x) => s + x.w, 0) || 1;
    let acc = 0;
    for (const tk of tokens) {
      const s = ws + (we - ws) * (acc / totalW);
      const e = ws + (we - ws) * ((acc + tk.w) / totalW);
      acc += tk.w;
      units.push({ text: tk.t, isSpace: tk.isSpace, widthRatio: tk.w, start: s, end: e });
    }
  };

  const words = Array.isArray(line.words) ? line.words.filter(w => w && w.text) : [];
  if (words.length > 0) {
    let cursor = 0;
    let prevEnd = -1;
    for (const w of words) {
      const wtxt = String(w.text).trim();
      const ws = typeof w.start === 'number' ? w.start : lineStart;
      const we = typeof w.end === 'number' ? w.end : ws + 220;
      if (wtxt && cursor < text.length) {
        const idx = text.indexOf(wtxt, cursor);
        if (idx >= 0) {
          const gap = text.slice(cursor, idx);
          if (gap && !/\S/.test(gap) && prevEnd >= 0 && units.length) {
            const gs = Math.min(prevEnd, ws);
            const ge = Math.max(prevEnd, ws);
            units.push({ text: ' ', isSpace: true, widthRatio: 0.34, start: gs, end: Math.max(ge, gs + 60) });
          }
          cursor = idx + wtxt.length;
        }
      }
      if (wtxt) splitRaw(wtxt, ws, Math.max(we, ws + 40));
      prevEnd = Math.max(we, ws + 40);
    }
  } else {
    splitRaw(text, lineStart, lineEnd);
  }

  for (let i = 0; i < units.length; i++) {
    if (units[i].end <= units[i].start) units[i].end = units[i].start + 60;
    if (i > 0 && units[i].start < units[i - 1].end) units[i].start = units[i - 1].end;
  }

  return { text, lineStart, lineEnd, units };
}

function extractEmotionSpecs(aiData) {
  if (!aiData || !Array.isArray(aiData.emotion_words)) return [];
  const rawObjs = aiData.emotion_words
    .map((w) => (typeof w === 'string' ? { word: w.trim() } : { ...w, word: String((w && w.word) || '').trim() }))
    .filter((w) => w.word && w.word.length >= 2);
  const diversified = diversifyEmotionPalette(rawObjs);
  const specs = [];
  for (let i = 0; i < diversified.length; i++) {
    const w = diversified[i];
    const rawColor = w.color || null;
    const rawEnd = w.color_end || w.colorEnd || null;
    const gOpts = { seed: w.word, variant: i % 3 };
    const gradDark = rawColor ? deriveEmotionGradient(rawColor, rawEnd, false, gOpts) : null;
    const gradLight = rawColor ? deriveEmotionGradient(rawColor, rawEnd, true, gOpts) : null;
    specs.push({
      word: w.word,
      startDark: gradDark ? gradDark.start : null,
      endDark: gradDark ? gradDark.end : null,
      startLight: gradLight ? gradLight.start : null,
      endLight: gradLight ? gradLight.end : null,
    });
  }
  return specs.sort((a, b) => b.word.length - a.word.length);
}

function pickWatermarkGlyph(lineItems, wallIndex) {
  const focal = lineItems.find(l => l.isFocal) || lineItems[0];
  if (focal && focal.units) {
    const emoChars = focal.units.filter(u => !u.isSpace && u.isEmotion).map(u => u.text);
    if (emoChars.length > 0) return emoChars.slice(0, 2).join('');
    const nonSpace = focal.units.filter(u => !u.isSpace && /[\u2e80-\u9fff\u3040-\u30ff\uac00-\ud7afA-Za-z]/.test(u.text));
    if (nonSpace.length > 0) {
      const mid = nonSpace[Math.floor(nonSpace.length * 0.4)];
      return mid.text.slice(0, 2);
    }
  }
  return String(wallIndex + 1).padStart(2, '0');
}

/* 对连续 CJK 字块按语义词边界切分（告别「午夜街 / 头」式机械硬切） */
function segmentCjkUnitRun(runUnits, isChorus) {
  if (!runUnits.length) return [];
  const joined = runUnits.map(u => u.text).join('');
  let words = [];

  if (ZH_SEGMENTER) {
    let cursor = 0;
    for (const seg of ZH_SEGMENTER.segment(joined)) {
      const len = Array.from(seg.segment).length;
      if (len <= 0) continue;
      words.push(runUnits.slice(cursor, cursor + len));
      cursor += len;
    }
  } else {
    for (let i = 0; i < runUnits.length; i += 2) {
      words.push(runUnits.slice(i, i + 2));
    }
  }

  /* 合并孤立单字虚词与过碎单字，保持自然语义词感（2~3 字为主，长拖音保留单字爆点） */
  const merged = [];
  for (let wi = 0; wi < words.length; wi++) {
    const cur = words[wi];
    const curTxt = cur.map(u => u.text).join('');
    const dur = (cur[cur.length - 1].end || 0) - (cur[0].start || 0);

    /* 虚词「的/了/着…」尽量吸附到前一个 ≤2 字词尾，绝不孤零零占满全屏 */
    if (cur.length === 1 && CJK_PARTICLES.has(curTxt) && merged.length > 0 && merged[merged.length - 1].length <= 2) {
      merged[merged.length - 1].push(...cur);
      continue;
    }
    /* 相邻的两个普通单字（非长拖音且非副歌爆点）合成 2 字词组 */
    if (
      cur.length === 1
      && !(/[，。！？、；：,.!?;:]/.test(curTxt))
      && !(isChorus && dur >= 460)
      && merged.length > 0
      && merged[merged.length - 1].length === 1
      && !(/[，。！？、；：,.!?;:]/.test(merged[merged.length - 1][0].text))
    ) {
      merged[merged.length - 1].push(...cur);
      continue;
    }
    /* 超过 4 字的长词拆成 2+2 保持巨字冲击力 */
    if (cur.length >= 4) {
      const mid = Math.ceil(cur.length / 2);
      merged.push(cur.slice(0, mid));
      merged.push(cur.slice(mid));
      continue;
    }
    merged.push(cur.slice());
  }

  /* 末尾残留单字虚词/单字若前块仅 1~2 字且总长 <=3，合并收尾 */
  if (merged.length >= 2) {
    const last = merged[merged.length - 1];
    const prev = merged[merged.length - 2];
    if (last.length === 1 && prev.length <= 2 && CJK_PARTICLES.has(last[0].text)) {
      prev.push(...last);
      merged.pop();
    }
  }

  return merged;
}

/**
 * 为一行歌词编译「语义词闪切 × 物理构图词卡（cutCards）」：
 * - 拉丁/空格分词语言：每个词独立成卡；
 * - CJK 歌词：使用 Intl.Segmenter 语义分词，情感词独立成核，杜绝「午夜街 / 头」式乱切；
 * - 为每张词卡分配版式原型（composition）、60fps 物理线稿编号（physicsPlate）、
 *   动效编排（choreo：湮灭对撞 / 融墨交棒 / 急推 / 闸门切片）与衬线/黑体对比策略。
 */
function buildLineCutCards(positionedUnits, lineIndex, isChorus, lineCue) {
  const cards = [];
  const rawChunks = [];

  let i = 0;
  while (i < positionedUnits.length) {
    const u = positionedUnits[i];
    if (u.isSpace) { i++; continue; }

    /* 1. 连续情感词：独立情感冲击核心 */
    if (u.isEmotion) {
      const group = [];
      while (i < positionedUnits.length && !positionedUnits[i].isSpace && positionedUnits[i].isEmotion) {
        group.push(positionedUnits[i]);
        i++;
      }
      if (isChorus && group.length >= 3) {
        rawChunks.push({ units: [group[0]], isEmotion: true, isPunch: true });
        rawChunks.push({ units: group.slice(1), isEmotion: true, isPunch: true });
      } else {
        rawChunks.push({ units: group, isEmotion: true, isPunch: true });
      }
      continue;
    }

    /* 2. 非 CJK（拉丁/西里尔/数字词）：每个词独立一卡 */
    if (!isCjk(u.text.charAt(0))) {
      rawChunks.push({ units: [u], isEmotion: false, isPunch: isChorus && u.text.length <= 5 });
      i++;
      continue;
    }

    /* 3. CJK 连续非情感字：先收集整段，再按 Intl.Segmenter 语义边界切分 */
    const run = [];
    while (
      i < positionedUnits.length
      && !positionedUnits[i].isSpace
      && !positionedUnits[i].isEmotion
      && isCjk(positionedUnits[i].text.charAt(0))
    ) {
      const cur = positionedUnits[i];
      run.push(cur);
      i++;
      if (/[，。！？、；：,.!?;:]/.test(cur.text)) break;
    }
    const segGroups = segmentCjkUnitRun(run, isChorus);
    for (const grp of segGroups) {
      if (grp.length > 0) {
        rawChunks.push({ units: grp, isEmotion: false, isPunch: grp.length === 1 });
      }
    }
  }

  let prevTemplate = '';
  let prevComp = '';
  let prevPlate = -1;
  const motionVec = (lineCue && lineCue.motionVector) || 'drift';
  const isQuiet = Boolean(lineCue && (lineCue.sectionRole === 'intro' || lineCue.sectionRole === 'bridge' || lineCue.density === 'sparse'));

  for (let ci = 0; ci < rawChunks.length; ci++) {
    const ch = rawChunks[ci];
    const txt = ch.units.map(x => x.text).join('');
    const hasCjk = CJK_RE.test(txt);
    const pool = hasCjk ? SHOT_TEMPLATES_CJK : SHOT_TEMPLATES_LATIN;
    const compPool = hasCjk ? COMPOSITIONS_CJK : COMPOSITIONS_LATIN;

    let template;
    if (ch.isEmotion && (ci % 2 === 1 || (!isChorus && ci % 2 === 0))) {
      template = 'invert-punch';
    } else {
      const seed = (lineIndex * 13 + ci * 7 + txt.charCodeAt(0)) % pool.length;
      template = pool[seed];
      if (template === prevTemplate) {
        template = pool[(seed + 1) % pool.length];
      }
      if (template === 'vertical-pillar' && txt.length > 3) {
        template = 'diagonal-slash';
      }
      if (template === 'stacked-slab' && txt.length <= 1) {
        template = 'full-bleed-center';
      }
    }
    prevTemplate = template;

    /* 高级平面设计构图原型 */
    let composition;
    if (ch.isEmotion && (isChorus || ci > 0)) {
      composition = 'annihilation-clash';
    } else if (template === 'invert-punch') {
      composition = 'invert-impact';
    } else if (template === 'vertical-pillar') {
      composition = 'vertical-editorial';
    } else {
      const cSeed = (lineIndex * 11 + ci * 5 + txt.charCodeAt(0)) % compPool.length;
      composition = compPool[cSeed];
      if (composition === prevComp) {
        composition = compPool[(cSeed + 1) % compPool.length];
      }
    }
    prevComp = composition;

    /* 6 套 60fps 物理线稿轮换（相邻卡绝不重复） */
    let physicsPlate = Math.abs(lineIndex * 7 + ci * 5 + (txt.charCodeAt(0) || 1)) % 6;
    if (physicsPlate === prevPlate) physicsPlate = (physicsPlate + 1) % 6;
    prevPlate = physicsPlate;

    /* 动效编排：情感词/副歌爆点触发「湮灭对撞」，其余在融墨交棒/急推/闸门切片间错落 */
    let choreo;
    if (composition === 'annihilation-clash' || (isChorus && ch.isPunch)) {
      choreo = 'annihilate';
    } else if (composition === 'diagonal-shutter') {
      choreo = 'shutter-slice';
    } else if (template === 'vertical-pillar') {
      choreo = 'stamp-drop';
    } else if (template === 'bleed-left' || motionVec === 'rise') {
      choreo = 'whip-right';
    } else if (template === 'bleed-right' || motionVec === 'fall') {
      choreo = 'whip-left';
    } else if (ci % 3 === 1) {
      choreo = 'liquid-bridge';
    } else {
      choreo = ci % 2 === 0 ? 'whip-right' : 'stamp-drop';
    }

    /* 巨型溢出字号 */
    const glyphCount = Array.from(txt).reduce((acc, c) => acc + (isCjk(c) ? 1 : 0.56), 0) || 1;
    let scalePx;
    if (glyphCount <= 1.1) {
      scalePx = isChorus || ch.isEmotion ? 680 : 560;
    } else if (glyphCount <= 2.2) {
      scalePx = isChorus || ch.isEmotion ? 440 : 380;
    } else if (glyphCount <= 3.4) {
      scalePx = isChorus || ch.isEmotion ? 350 : 315;
    } else {
      scalePx = Math.max(210, Math.min(295, Math.round(1280 / glyphCount)));
    }

    const chars = Array.from(txt);
    const splitAt = Math.ceil(chars.length / 2);
    const topHalf = chars.slice(0, splitAt).join('');
    const botHalf = chars.slice(splitAt).join('');

    const firstU = ch.units[0];
    const lastU = ch.units[ch.units.length - 1];
    const showCoverWindow = composition === 'cover-aperture' || (!isChorus && ci === 0 && lineIndex % 2 === 1);
    const splitBand = composition === 'diagonal-shutter' || (composition === 'annihilation-clash' && ci % 2 === 0);
    const serifHero = hasCjk && (isQuiet || composition === 'vertical-editorial' || (ci % 4 === 2 && !isChorus));

    cards.push({
      id: `${lineIndex}_${ci}`,
      cardIndex: ci,
      lineIndex,
      text: txt,
      topHalf,
      botHalf,
      start: firstU.start,
      end: lastU.end,
      isEmotion: ch.isEmotion,
      isInvert: template === 'invert-punch' || composition === 'invert-impact',
      template,
      composition,
      physicsPlate,
      choreo,
      splitBand,
      showCoverWindow,
      serifHero,
      fontSizePx: scalePx,
      tiltDeg: template === 'diagonal-slash' ? ((ci % 2 === 0 ? -1 : 1) * 6.5) : ((ci % 3 === 0 ? -1 : 1) * 0.9),
      bleedShiftX: template === 'bleed-left' ? -11 : (template === 'bleed-right' ? 11 : ((ci % 2 === 0 ? -1 : 1) * 2.0)),
      bleedShiftY: template === 'stacked-slab' ? -4 : ((ci % 2 === 0 ? -2.5 : 1.5)),
      emoColor: firstU.emoColor || null,
      emoColorEnd: lastU.emoColorEnd || null,
      emoLight: firstU.emoLight || null,
      emoLightEnd: lastU.emoLightEnd || null,
      units: ch.units,
    });
  }

  return cards;
}

/**
 * 将全曲歌词编译为若干「宽银幕闪切电影展墙 Wall」
 * @param {Array} lines
 * @param {Object} aiData
 * @param {import('../../musicalDirector.js').MusicalDirection | null} [direction]
 */
export function compileFocalCutWalls(lines = [], aiData = {}, direction = null) {
  if (!Array.isArray(lines) || !lines.length) return { walls: [], lineToWall: new Map() };

  const groups = buildSceneGroups(lines, { maxLines: 3, maxSpanSec: 11 }) || [];
  const emoSpecs = extractEmotionSpecs(aiData);

  const walls = [];
  const lineToWall = new Map();

  groups.forEach((grp, wi) => {
    const lineIndices = [];
    for (const ln of grp.lines) {
      const idx = lines.indexOf(ln);
      if (idx >= 0) lineIndices.push(idx);
    }

    const wallCues = direction ? lineIndices.map((idx) => direction.getLine(idx)).filter(Boolean) : [];
    const primaryCue = wallCues[0] || null;
    const sectionRole = primaryCue ? primaryCue.sectionRole : (grp.kind || 'verse');
    const sectionId = primaryCue ? primaryCue.sectionId : wi;
    const hasParallel = wallCues.some((c) => c.phraseRelation === 'parallel' || c.phraseRelation === 'echo');
    const dominantMotion = (wallCues.find((c) => c.motionVector !== 'drift') || primaryCue)?.motionVector || 'drift';

    const kind = sectionRole || grp.kind || 'verse';
    const isChorus = sectionRole === 'chorus' || grp.kind === 'chorus' || (grp.kind === 'lift' && wi > 0);
    const polarity = (wi === 0) ? 'dark' : (isChorus ? 'light' : 'dark');

    let archetype;
    if (direction && primaryCue) {
      if (hasParallel) {
        archetype = 'staggered-step';
      } else if (isChorus || dominantMotion === 'expand') {
        archetype = 'cinema-center';
      } else if (sectionRole === 'prechorus') {
        archetype = 'editorial-left';
      } else if (sectionRole === 'bridge' || sectionRole === 'outro' || dominantMotion === 'still') {
        archetype = 'gallery-right';
      } else {
        archetype = (sectionId % 2 === 0) ? 'editorial-left' : 'gallery-right';
      }
    } else {
      archetype = isChorus
        ? (wi % 2 === 0 ? 'cinema-center' : 'staggered-step')
        : WALL_ARCHETYPES[wi % WALL_ARCHETYPES.length];
    }

    const lineItems = [];
    const count = grp.lines.length;

    let focalRow = Math.floor((count - 1) / 2);
    grp.lines.forEach((ln, ri) => {
      const idx = lines.indexOf(ln);
      const cue = direction && idx >= 0 ? direction.getLine(idx) : null;
      const txt = String(ln.original || ln.text || '');
      if (emoSpecs.some(ew => txt.includes(ew.word)) || (cue && cue.focalWord && txt.includes(cue.focalWord))) {
        focalRow = ri;
      }
    });

    const rowPitch = count <= 2 ? 156 : (count === 3 ? 142 : 122);
    const totalSpan = (count - 1) * rowPitch;
    const yCenterOffset = -68;

    grp.lines.forEach((ln, ri) => {
      const idx = lines.indexOf(ln);
      const { text, lineStart, lineEnd, units } = buildLineUnits(ln);
      const isFocal = ri === focalRow;
      const charCount = units.reduce((s, u) => s + (u.isSpace ? 0.34 : u.widthRatio), 0) || 1;

      const basePx = isFocal ? (isChorus ? 110 : 102) : (isChorus ? 90 : 84);
      const maxRowW = isFocal ? 1420 : 1320;
      const estW = charCount * basePx * 1.05;
      const fitPx = estW > maxRowW ? Math.max(46, basePx * (maxRowW / estW)) : basePx;
      const rowW = charCount * fitPx * 1.05;

      let align;
      let startX;
      if (archetype === 'cinema-center') {
        align = 'center';
        startX = -rowW / 2;
      } else if (archetype === 'gallery-right') {
        align = 'right';
        const indent = (ri % 2 === 1 && !isFocal) ? 56 : 0;
        startX = (590 - indent) - rowW;
      } else if (archetype === 'staggered-step') {
        align = (ri % 2 === 0) ? 'left' : 'right';
        const shift = (ri % 2 === 0 ? -1 : 1) * Math.min(180, Math.max(60, 680 - rowW / 2));
        startX = shift - rowW / 2;
      } else {
        align = 'left';
        const indent = (ri % 2 === 1 && !isFocal) ? 58 : 0;
        startX = -590 + indent;
      }

      if (startX < -740) startX = -740;
      if (startX + rowW > 740) startX = Math.max(-740, 740 - rowW);

      const wy = yCenterOffset - totalSpan / 2 + ri * rowPitch;

      const lineCue = direction && idx >= 0 ? direction.getLine(idx) : null;
      const fullStr = units.map(u => u.text).join('');
      const emoSpans = [];
      for (const spec of emoSpecs) {
        let from = 0;
        while (emoSpans.length < 120) {
          const hitAt = fullStr.indexOf(spec.word, from);
          if (hitAt < 0) break;
          const hitEnd = hitAt + spec.word.length;
          const overlaps = emoSpans.some(s => hitAt < s.end && hitEnd > s.start);
          if (!overlaps) {
            emoSpans.push({
              start: hitAt,
              end: hitEnd,
              startDark: spec.startDark,
              endDark: spec.endDark,
              startLight: spec.startLight,
              endLight: spec.endLight,
            });
          }
          from = hitEnd;
        }
      }
      if (emoSpans.length === 0 && lineCue && lineCue.focalWord) {
        const hitAt = fullStr.indexOf(lineCue.focalWord);
        if (hitAt >= 0) {
          emoSpans.push({
            start: hitAt,
            end: hitAt + lineCue.focalWord.length,
            startDark: null,
            endDark: null,
            startLight: null,
            endLight: null,
          });
        }
      }

      let cursorX = startX;
      let strOff = 0;
      const positionedUnits = units.map((u, ui) => {
        const uw = u.widthRatio * fitPx * 1.05;
        const cx = cursorX + uw / 2;
        cursorX += uw;
        const uStart = strOff;
        const uEnd = strOff + u.text.length;
        strOff = uEnd;
        const matchedSpan = !u.isSpace
          ? emoSpans.find(s => uStart < s.end && uEnd > s.start) || null
          : null;
        let emoColor = null;
        let emoColorEnd = null;
        let emoLight = null;
        let emoLightEnd = null;
        if (matchedSpan && matchedSpan.startDark && matchedSpan.endDark) {
          // 同一词的相邻分片共享边界色。偏移量和 indexOf 一样按 UTF-16 计数。
          const spanLength = matchedSpan.end - matchedSpan.start;
          const from = Math.max(0, (uStart - matchedSpan.start) / spanLength);
          const to = Math.min(1, (uEnd - matchedSpan.start) / spanLength);
          emoColor = interpolateHexColor(matchedSpan.startDark, matchedSpan.endDark, from);
          emoColorEnd = interpolateHexColor(matchedSpan.startDark, matchedSpan.endDark, to);
          if (matchedSpan.startLight && matchedSpan.endLight) {
            emoLight = interpolateHexColor(matchedSpan.startLight, matchedSpan.endLight, from);
            emoLightEnd = interpolateHexColor(matchedSpan.startLight, matchedSpan.endLight, to);
          }
        }
        return {
          ...u,
          ui,
          wx: cx,
          wy,
          ww: uw,
          wh: fitPx * 1.24,
          isEmotion: Boolean(matchedSpan),
          // 版画用整词的主色，避免逐字取最近专色时在词中央突然换色。
          emoInk: matchedSpan?.startDark ?? null,
          emoColor,
          emoColorEnd,
          emoLight,
          emoLightEnd,
        };
      });

      const lineCenterX = startX + rowW / 2;
      const emoUnits = positionedUnits.filter(u => u.isEmotion);
      const focalCenterX = emoUnits.length > 0
        ? (emoUnits[0].wx + emoUnits[emoUnits.length - 1].wx) / 2
        : lineCenterX;
      const cutCards = buildLineCutCards(positionedUnits, idx, isChorus, lineCue);

      const item = {
        lineIndex: idx,
        rowIndex: ri,
        text,
        translation: String(ln.trans || ln.translation || ''),
        romaji: String(ln.romaji || ''),
        start: lineStart,
        end: lineEnd,
        isFocal,
        align,
        fontSize: fitPx,
        weight: isFocal ? 900 : 800,
        wx: lineCenterX,
        wy,
        focalCenterX,
        hasEmotion: emoUnits.length > 0,
        leftX: startX,
        width: rowW,
        height: fitPx * 1.28,
        cue: lineCue || null,
        units: positionedUnits,
        cutCards,
      };
      lineItems.push(item);
      if (idx >= 0) lineToWall.set(idx, wi);
    });

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const li of lineItems) {
      minX = Math.min(minX, li.leftX);
      maxX = Math.max(maxX, li.leftX + li.width);
      minY = Math.min(minY, li.wy - li.height * 0.58);
      maxY = Math.max(maxY, li.wy + li.height * 0.58);
    }
    if (!Number.isFinite(minX)) { minX = -480; maxX = 480; minY = -200; maxY = 200; }

    walls.push({
      id: wi,
      kind,
      sectionRole,
      sectionId,
      hasParallel,
      dominantMotion,
      polarity,
      archetype,
      watermarkGlyph: pickWatermarkGlyph(lineItems, wi),
      lineIndices,
      lines: lineItems,
      bounds: {
        minX, maxX, minY, maxY,
        cx: (minX + maxX) / 2,
        cy: (minY + maxY) / 2,
        w: Math.max(360, maxX - minX),
        h: Math.max(180, maxY - minY),
      },
      start: lineItems[0] ? lineItems[0].start : 0,
      end: lineItems[lineItems.length - 1] ? lineItems[lineItems.length - 1].end : 5000,
    });
  });

  return { walls, lineToWall };
}
