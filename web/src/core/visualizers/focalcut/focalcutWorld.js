/* ============================================================
 * focalcutWorld.js — 「镜幕 · FocalCut」世界坐标排印 × 双通道字形图集 × 硬切分镜机位
 *
 * 100% 原创自研模块（面向纯 WebGL2 双通道融墨场）：
 *   1. 书志、弧形活字、偏轴对开与海报等版式在世界（em）坐标内只排版一次。
 *   2. 图集对实墨和半调使用独立通道；特写与正文共享字形。
 *   3. 按时间、段落和词组编译分镜，再交给 focalcutReel 在整个画幅内安排机位。
 * ============================================================ */

import { scoreShotReel } from './focalcutReel.js';
export { evaluateFocalCutCamera } from './focalcutReel.js';

const CJK_RE = /[\u2e80-\u9fff\u3040-\u30ff\uac00-\ud7af]/;
const PUNCT_RE = /^[，。！？、；：,.!?;:·—…"'“”‘’()（）[\]【】]$/;

export const WORLD_LINE_H = 1.28;
export const CUE_PREROLL_SEC = 0.16;
export const CUE_TAIL_SEC = 1.65;
export const INTERLUDE_GAP_SEC = 2.4;
export const INTERLUDE_CHUNK_SEC = 20.0;

function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

export function hashRand(seed) {
  let x = (Math.imul(seed | 0, 1597334677) ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 2246822519) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 3266489917) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export function pickSeeded(arr, seed) {
  return arr[Math.floor(hashRand(seed) * arr.length) % arr.length];
}

function charAdvanceEm(ch) {
  if (ch === ' ') return 0.32;
  if (CJK_RE.test(ch)) return 1.02;
  if (/[.,'’!?:;|()[\]"-]/.test(ch)) return 0.34;
  if (/[MW@#%&]/.test(ch)) return 0.84;
  if (/[ilIjtfr]/.test(ch)) return 0.34;
  return 0.60;
}

/* 策展级版画专色映射（高雅纯净的 Risograph / 浮世绘专色：朱砂、琥珀金、松翠、普鲁士蓝、靛紫、胭脂） */
const PRINT_EMO_ANCHORS = [
  { hue: 10,  rgb: [0.78, 0.21, 0.14] }, /* 朱砂红 Vermilion */
  { hue: 38,  rgb: [0.76, 0.50, 0.12] }, /* 琥珀金 Warm Gold */
  { hue: 158, rgb: [0.12, 0.46, 0.36] }, /* 松石翠 Pine */
  { hue: 214, rgb: [0.14, 0.33, 0.60] }, /* 普鲁士蓝 Prussian */
  { hue: 266, rgb: [0.34, 0.26, 0.62] }, /* 黛青靛 Indigo */
  { hue: 344, rgb: [0.64, 0.17, 0.29] }, /* 胭脂梅 Carmine */
];

function sanitizePrintAccentRgb01(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const d = mx - mn;
  if (d < 0.06) return PRINT_EMO_ANCHORS[0].rgb;
  let h;
  if (mx === r) h = ((g - b) / d) % 6;
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  const hue = ((h * 60) + 360) % 360;
  let best = PRINT_EMO_ANCHORS[0];
  let bestD = 999;
  for (const item of PRINT_EMO_ANCHORS) {
    const rawD = Math.abs(hue - item.hue);
    const dist = Math.min(rawD, 360 - rawD);
    if (dist < bestD) { bestD = dist; best = item; }
  }
  return best.rgb;
}

/* ============================================================
 * 1. 双通道字形图集（R = 紧致核心，G = 宽柔半调晕）
 * ============================================================ */

function boxBlur1D(src, dst, w, h, radius, horizontal) {
  const win = radius * 2 + 1;
  if (horizontal) {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let sum = 0;
      for (let k = -radius; k <= radius; k++) {
        sum += src[row + clamp(k, 0, w - 1)];
      }
      for (let x = 0; x < w; x++) {
        dst[row + x] = sum / win;
        const addX = clamp(x + radius + 1, 0, w - 1);
        const subX = clamp(x - radius, 0, w - 1);
        sum += src[row + addX] - src[row + subX];
      }
    }
  } else {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) {
        sum += src[clamp(k, 0, h - 1) * w + x];
      }
      for (let y = 0; y < h; y++) {
        dst[y * w + x] = sum / win;
        const addY = clamp(y + radius + 1, 0, h - 1);
        const subY = clamp(y - radius, 0, h - 1);
        sum += src[addY * w + x] - src[subY * w + x];
      }
    }
  }
}

function blurAlphaThreePass(alphaBuf, w, h, radius) {
  const a = new Float32Array(alphaBuf);
  const b = new Float32Array(w * h);
  for (let p = 0; p < 3; p++) {
    boxBlur1D(a, b, w, h, radius, true);
    boxBlur1D(b, a, w, h, radius, false);
  }
  return a;
}

export class FocalCutGlyphAtlas {
  constructor() {
    this.cell = 112;
    this.cols = 16;
    this.rows = 8;
    this.width = this.cell * this.cols;
    this.height = this.cell * this.rows;
    this.canvas = null;
    this.ctx = null;
    this.scratch = null;
    this.scratchCtx = null;
    this.map = new Map();
    this.advances = new Map();
    this.useBookFace = false;
    this.nextSlot = 0;
    this.dirty = true;
    this.fullDirty = true;
    this.dirtySlots = [];
    this.lyricFont = '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STZhongsong", Georgia, serif';
    this.noteFont = '500 50px "JetBrains Mono", "Cascadia Mono", "Consolas", "Courier New", monospace';
  }

  _ensureCanvases() {
    if (this.canvas || typeof document === 'undefined') return;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.ctx = this.canvas.getContext('2d');
    if (this.ctx) this.ctx.clearRect(0, 0, this.width, this.height);

    this.scratch = document.createElement('canvas');
    this.scratch.width = this.cell;
    this.scratch.height = this.cell;
    this.scratchCtx = this.scratch.getContext('2d', { willReadFrequently: true });
  }

  // A dense single page can require more than the usual 128 cells. Grow
  // before assigning any UVs, never halfway through packing the same draw.
  reserve(count) {
    if (count <= this.cols * this.rows) return;
    this.cols = this.rows = 20; // 384 instances plus spare cells, below 2048px
    this.cell = 96;
    this.width = this.height = this.cell * this.cols;
    this.canvas = this.scratch = this.ctx = this.scratchCtx = null;
    this.reset();
  }

  setLyricFont(fontFamily, useBookFace = false) {
    const clean = String(fontFamily || '').trim();
    if (!clean || (clean === this.lyricFont && this.useBookFace === useBookFace)) return;
    this.useBookFace = useBookFace;
    this.lyricFont = clean;
    this.advances.clear();
    this.reset();
  }

  _font(face, isCjk, px) {
    const editorial = this.useBookFace
      ? '"Source Han Serif SC", "Noto Serif SC", "Songti SC", "STZhongsong", Georgia, serif'
      : this.lyricFont;
    if (face === 'display') return '700 ' + px + 'px ' + editorial;
    if (face === 'score') {
      return (isCjk ? '500 ' : 'italic 500 ') + px + 'px ' + editorial;
    }
    return (isCjk ? '600 ' : '500 ') + px + 'px ' + editorial;
  }

  // Measure each distinct Latin letter once per family in the same font
  // used for baking. No atlas allocation per character, no DOM at frame time.
  advance(ch, face = 'body') {
    if (CJK_RE.test(ch)) return charAdvanceEm(ch);
    const key = face + ':' + ch;
    if (this.advances.has(key)) return this.advances.get(key);
    this._ensureCanvases();
    const ctx = this.scratchCtx;
    if (!ctx) return charAdvanceEm(ch);
    ctx.font = this._font(face, false, 64);
    const measured = ctx.measureText(ch).width / 64;
    const em = measured > 0 ? clamp(measured + .022, .19, 1.4) : charAdvanceEm(ch);
    this.advances.set(key, em);
    return em;
  }

  reset() {
    this.map.clear();
    this.nextSlot = 0;
    if (this.ctx) this.ctx.clearRect(0, 0, this.width, this.height);
    this.dirty = true;
    this.fullDirty = true;
    this.dirtySlots = [];
  }

  /**
   * 获取或按需烘焙单字符双通道图集槽位（isNote=true 为科学笔记斜体衬线标注）
   */
  getGlyph(ch, isNote = false, face = 'body') {
    this._ensureCanvases();
    const key = (isNote ? 'N:' : face + ':') + ch;
    const hit = this.map.get(key);
    if (hit) {
      // Mark this slot as used. A full-atlas clear here used to erase
      // glyphs already referenced by the first half of the current frame.
      this.map.delete(key);
      this.map.set(key, hit);
      return hit;
    }

    let slot;
    if (this.nextSlot < this.cols * this.rows) {
      slot = this.nextSlot++;
    } else {
      const oldest = this.map.keys().next().value;
      slot = this.map.get(oldest).slot;
      this.map.delete(oldest);
    }
    const gx = slot % this.cols;
    const gy = Math.floor(slot / this.cols);
    const sz = this.cell;
    const emPx = isNote ? 54 : sz === 112 ? 78 : 66;
    const isCjk = CJK_RE.test(ch);

    let adv = charAdvanceEm(ch);
    if (this.scratchCtx && this.ctx) {
      const sctx = this.scratchCtx;
      sctx.clearRect(0, 0, sz, sz);
      if (isNote) {
        sctx.font = `500 ${emPx}px "JetBrains Mono", "Cascadia Mono", "SF Mono", Consolas, Georgia, monospace`;
      } else {
        sctx.font = this._font(face, isCjk, emPx);
      }
      sctx.textAlign = 'center';
      sctx.textBaseline = 'middle';
      sctx.fillStyle = '#ffffff';
      sctx.fillText(ch, sz * 0.5, sz * 0.52);

      const measured = sctx.measureText(ch).width;
      if (measured > 1) {
        adv = clamp(measured / emPx, 0.28, 1.18);
      }

      const raw = sctx.getImageData(0, 0, sz, sz);
      const alpha = new Float32Array(sz * sz);
      for (let i = 0; i < sz * sz; i++) {
        alpha[i] = raw.data[i * 4 + 3] / 255;
      }

      // 两版共用字形中心。宽版只负责扩散和网点，保留细笔画的实墨母版。
      const tight = blurAlphaThreePass(alpha, sz, sz, 1);
      const wide = blurAlphaThreePass(alpha, sz, sz, isNote ? 2 : Math.round(emPx * .064));
      const wideGain = isNote ? .55 : isCjk ? 1.14 : 1.28;

      const out = this.ctx.createImageData(sz, sz);
      const d = out.data;
      const rawWeight = isNote ? 0.82 : face === 'score' ? 0.94 : 0.88;
      for (let i = 0; i < sz * sz; i++) {
        const core = tight[i] + (alpha[i] - tight[i]) * rawWeight;
        const rVal = clamp(Math.round(core * 255), 0, 255);
        const gVal = clamp(Math.round(wide[i] * wideGain * 255), 0, 255);
        const o = i * 4;
        d[o] = rVal;
        d[o + 1] = gVal;
        d[o + 2] = 0;
        d[o + 3] = 255;
      }
      this.ctx.putImageData(out, gx * sz, gy * sz);
      this.dirty = true;
      if (!this.fullDirty) {
        if (!this.dirtySlots) this.dirtySlots = [];
        this.dirtySlots.push({ x: gx * sz, y: gy * sz, w: sz, h: sz, data: d });
      }
    }

    const uv = {
      slot,
      u0: (gx * sz + 1) / this.width,
      v0: (gy * sz + 1) / this.height,
      u1: ((gx + 1) * sz - 1) / this.width,
      v1: ((gy + 1) * sz - 1) / this.height,
      adv,
      cellToEm: sz / emPx,
    };
    this.map.set(key, uv);
    return uv;
  }
}

/* ============================================================
 * 2. 世界空间杂志/诗集排印（em 坐标系，以 (0,0) 为中心）
 * ============================================================ */

const COMPOSITIONS = ['column-block', 'cascade-stair', 'focal-hero', 'constellation-scatter', 'poster-flush'];

// Use the musical direction as a preference, not a command to repeat the
// same giant hero word on every line containing a detected keyword.
const TYPE_DECK = [...COMPOSITIONS, 'arch', 'spine', 'vertical-folio'];

function typeForLine(line, direction, cues, seed, chorusRun, verseRun, emphasis) {
  const shortHan = line.units?.length >= 4 && line.units.length <= 12 &&
    line.units.every(u => CJK_RE.test(u.text));
  const used = cues.slice(-3).map(c => c.layout.composition);
  if (!emphasis && verseRun && verseRun <= 2) return 'column-block';
  const lead = emphasis ? 'focal-hero' : direction?.pairSlot === 1 ? 'spine' :
    direction?.motionVector === 'rise' ? 'cascade-stair' :
    direction?.motionVector === 'fall' && shortHan ? 'arch' :
    chorusRun === 1 ? 'focal-hero' : null;
  if (lead && !used.includes(lead)) return lead;
  const offset = Math.floor(hashRand(seed + 89) * TYPE_DECK.length);
  for (let i = 0; i < TYPE_DECK.length; i++) {
    const type = TYPE_DECK[(offset + i) % TYPE_DECK.length];
    if (!shortHan && (type === 'arch' || type === 'vertical-folio')) continue;
    if (!used.includes(type)) return type;
  }
  return 'column-block';
}

const closingMark = /^[，。！？、；：,.!?;:…’”）】\])]/u;
const openingMark = /[“‘（【[(]$/u;
const danglingTail = /^[不无未没把被将向从让给与和在]$/u;
function wordGap(a, b) {
  if (!a || closingMark.test(b.text) || openingMark.test(a.text)) return 0;
  return a.isCjk && b.isCjk ? .085 : .32;
}

// Ragged-right typesetting with a small, bounded line-breaking search.
// A 4+4 reading beats 6+2; never start a line with the previous comma.
function groupWordsIntoRows(words, limit, fold) {
  const n = words.length;
  const cost = new Array(n + 1).fill(Infinity);
  const next = new Array(n);
  const widths = new Array(n);
  cost[n] = 0;
  for (let i = n - 1; i >= 0; i--) {
    let width = 0;
    for (let j = i; j < n; j++) {
      const word = words[j];
      width += word.width + (j > i ? wordGap(words[j-1], word) : 0);
      const badBreak = j + 1 < n && (closingMark.test(words[j+1].text) || openingMark.test(word.text));
      if (badBreak || (fold && !i && j + 1 === n && next[i])) continue;
      if (width > limit && next[i]) break;
      const pause = /[，。！？、；：,.!?;:]$/u.test(word.text);
      const hangPenalty = j + 1 < n && danglingTail.test(word.text) ? limit * limit * .42 : 0;
      const demerit = Number.isFinite(limit) ?
        (width - limit) ** 2 + limit * limit * (pause ? .09 : .16) + hangPenalty : n-j;
      const score = cost[j+1] + demerit;
      if (score < cost[i]) {
        cost[i] = score;
        next[i] = j + 1;
        widths[i] = width;
      }
    }
  }
  const rows = [];
  for (let i = 0; i < n; i = next[i]) {
    rows.push({ words: words.slice(i, next[i]), width: widths[i] });
  }
  return rows;
}

/**
 * 将一行歌词（含逐字时间戳与情感词标记）排布为世界空间词元与单字列表
 */
export function layoutCueInWorld(line, cueSeed, isChorus, compositionHint, advance = charAdvanceEm) {
  const units = Array.isArray(line.units) ? line.units : [];
  const rawWords = [];
  const score = compositionHint === 'score';
  const face = score ? 'score' : isChorus ? 'display' : 'body';
  const phrases=units.length>=7 && line.cutCards?.length ?
    new Map(line.cutCards.map(card=>[card.start,Array.from(card.text).length])) : null;

  /* 将单元按拉丁整词 / CJK 语义块聚合成词（同时保留每个字符的精确 start/end） */
  let idx = 0;
  while (idx < units.length) {
    const u = units[idx];
    if (u.isSpace) { idx++; continue; }
    const firstCh = String(u.text || '').charAt(0);
    const isCjkUnit = CJK_RE.test(firstCh);

    if (!isCjkUnit) {
      const chars = Array.from(String(u.text || ''));
      const dur = Math.max(0.12, ((u.end - u.start) || 260) / 1000);
      const sSec = (u.start || 0) / 1000;
      const eSec = sSec + dur;
      const emoRgb = u.isEmotion ? sanitizePrintAccentRgb01(u.emoInk ?? u.emoColor) : null;
      // One word stays intact in the lens; letter ink may move within it.
      const glyphs = chars.map((ch) => ({
        ch,
        adv: advance(ch, face) + (score ? .028 : 0),
        start: sSec,
        end: eSec,
        isEmotion: Boolean(u.isEmotion),
        emoRgb,
      }));
      const width = glyphs.reduce((s, g) => s + g.adv, 0);
      if (dur >= .24 && glyphs.length > 1) {
        let offset = 0;
        for (const glyph of glyphs) {
          glyph.fillStart = sSec + dur * offset / width;
          offset += glyph.adv;
          glyph.fillEnd = sSec + dur * offset / width;
        }
      }
      // Syllable-timed sources can split one English word across cues.
      // Keep the individual onsets, but use the full word for the lens.
      const prev=rawWords.at(-1);
      if (prev && !prev.isCjk && !units[idx-1].isSpace &&
          /[a-z'’-]$/i.test(prev.text) && /^[a-z'’-]/i.test(firstCh)) {
        prev.glyphs.push(...glyphs);
        prev.text+=u.text;
        prev.width+=width;
        prev.end=eSec;
        prev.isEmotion ||= Boolean(u.isEmotion);
        idx++;
        continue;
      }
      rawWords.push({
        text: u.text,
        isCjk: false,
        glyphs,
        width,
        start: sSec,
        end: eSec,
        isEmotion: Boolean(u.isEmotion),
      });
      idx++;
      continue;
    }

    /* CJK 词：优先按真实中文语义分词聚词（情感词整体保留，不/无/未/没与后词粘连，避免硬截"不落幕"为"首不|落幕"） */
    const grp = [];
    const targetEmo = Boolean(u.isEmotion);
    let maxLen = phrases?.get(u.start) || (targetEmo ? 4 : (isChorus ? 2 : 3));
    if (!targetEmo && !phrases?.get(u.start) && accentSegmenter) {
      let runEnd = idx;
      let runStr = '';
      while (
        runEnd < units.length
        && !units[runEnd].isSpace
        && CJK_RE.test(String(units[runEnd].text || '').charAt(0))
        && !units[runEnd].isEmotion
        && !PUNCT_RE.test(units[runEnd].text)
      ) {
        runStr += units[runEnd].text;
        runEnd++;
      }
      if (runStr.length > 0) {
        const segs = [...accentSegmenter.segment(runStr)].map(s => s.segment);
        if (segs.length) {
          let take = Array.from(segs[0]).length;
          if (take === 1 && /^[不无未没]$/u.test(segs[0]) && segs.length > 1) {
            take += Array.from(segs[1]).length;
          }
          maxLen = clamp(take, 1, 4);
          if (idx + maxLen < units.length && closingMark.test(String(units[idx + maxLen].text || ''))) {
            maxLen += 1;
          }
        }
      }
    }
    while (
      idx < units.length
      && !units[idx].isSpace
      && CJK_RE.test(String(units[idx].text || '').charAt(0))
      && Boolean(units[idx].isEmotion) === targetEmo
      && grp.length < maxLen
    ) {
      const cur = units[idx];
      grp.push(cur);
      idx++;
      if (PUNCT_RE.test(cur.text)) break;
    }
    const glyphs = grp.map((gu) => ({
      ch: gu.text,
      adv: charAdvanceEm(gu.text) + (score ? .13 : 0),
      start: (gu.start || 0) / 1000,
      end: Math.max((gu.start || 0) / 1000 + 0.08, (gu.end || (gu.start + 240)) / 1000),
      isEmotion: Boolean(gu.isEmotion),
      emoRgb: gu.isEmotion ? sanitizePrintAccentRgb01(gu.emoInk ?? gu.emoColor) : null,
    }));
    const width = glyphs.reduce((s, g) => s + g.adv, 0);
    rawWords.push({
      text: grp.map(g => g.text).join(''),
      isCjk: true,
      glyphs,
      width,
      start: glyphs[0].start,
      end: glyphs[glyphs.length - 1].end,
      isEmotion: targetEmo,
    });
  }

  if (!rawWords.length) {
    return {
      composition: 'column-block',
      words: [],
      glyphs: [],
      bounds: { minX: -2.5, maxX: 2.5, minY: -1.4, maxY: 1.4, cx: 0, cy: 0, w: 5.0, h: 2.8 },
    };
  }

  const allCjk = rawWords.every(w => w.isCjk);
  const totalChars = rawWords.reduce((s, w) => s + w.glyphs.length, 0);
  const hasEmo = rawWords.some(w => w.isEmotion);

  /* 选择排版原型：短中文句偶用竖排书志，含情感词倾向 focal-hero，其余五态均衡轮换 */
  let composition;
  if (compositionHint) {
    composition = compositionHint;
  } else if (allCjk && totalChars <= 12 && hashRand(cueSeed * 19 + 3) < 0.24) {
    composition = 'vertical-folio';
  } else if (hasEmo && hashRand(cueSeed * 23 + 7) < 0.44) {
    composition = 'focal-hero';
  } else {
    composition = pickSeeded(COMPOSITIONS, cueSeed * 31 + 11);
  }

  const placedGlyphs = [];
  const placedWords = [];

  if (composition === 'vertical-folio') {
    /* 日系/中文竖排：自右向左分列，每列最多 6 字 */
    const flat = [];
    for (const w of rawWords) {
      for (const g of w.glyphs) flat.push({ g, w });
    }
    // Avoid a lonely fifth character in an otherwise empty second column.
    const perCol = flat.length <= 4 ? flat.length : Math.min(6, Math.ceil(flat.length / 2));
    const colCount = Math.ceil(flat.length / perCol);
    const colGap = 1.42;
    const rowGap = 1.12;
    const wordBoxes = new Map();

    for (let i = 0; i < flat.length; i++) {
      const col = Math.floor(i / perCol);
      const row = i % perCol;
      const colLen = Math.min(perCol, flat.length - col * perCol);
      const x = ((colCount - 1) * 0.5 - col) * colGap;
      const y = ((colLen - 1) * 0.5 - row) * rowGap;
      const item = flat[i];
      const pg = {
        ...item.g,
        x,
        y,
        scale: item.g.isEmotion ? 1.18 : 1.0,
        rot: 0,
      };
      placedGlyphs.push(pg);
      if (!wordBoxes.has(item.w)) wordBoxes.set(item.w, []);
      wordBoxes.get(item.w).push(pg);
    }

    for (const w of rawWords) {
      const list = wordBoxes.get(w) || [];
      if (!list.length) continue;
      let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
      for (const pg of list) {
        minX = Math.min(minX, pg.x - 0.55 * pg.scale);
        maxX = Math.max(maxX, pg.x + 0.55 * pg.scale);
        minY = Math.min(minY, pg.y - 0.55 * pg.scale);
        maxY = Math.max(maxY, pg.y + 0.55 * pg.scale);
      }
      placedWords.push({ ...w, cx: (minX + maxX) * 0.5, cy: (minY + maxY) * 0.5, w: maxX - minX, h: maxY - minY, minX, maxX, minY, maxY });
    }
  } else {
    const arch = composition === 'arch';
    const spine = composition === 'spine';
    const dense = totalChars > (allCjk ? 14 : 24);
    const marquee = composition === 'marquee';
    const display = composition === 'poster-flush' || marquee;
    const latin = !rawWords.some(w => w.isCjk);
    const measure = latin ? (dense ? 10.8 : 8.4) : dense ? 8.8 : 8.2;
    const maxRowEm = arch ? Infinity : marquee && latin ? Math.max(measure, 9.45) :
      composition === 'cascade-stair' && !dense ? 6.35 :
      (display || spine) && !dense ? 7.05 : measure;
    const fold = (display && rawWords.length >= 3) || (spine && rawWords.length > 1);
    const rows = groupWordsIntoRows(rawWords, maxRowEm, fold);

    // A headline should support the rest of a long line, not shrink it into fine print.
    let heroWord = null;
    if (composition === 'focal-hero') {
      heroWord = rawWords.find(w => w.isEmotion) || rawWords.reduce((a, b) => (b.width > a.width ? b : a), rawWords[0]);
    }
    const heroScale = dense ? 1.24 : isChorus ? 1.54 : 1.40;
    const maxRowW = rows.reduce((m, r) => Math.max(m, r.width), 3.0);

    const rowInfos = rows.map((row, ri) => {
      let rowScale = 1.0;
      if (composition === 'poster-flush') {
        rowScale = clamp(maxRowW / Math.max(2.0, row.width), 0.96, 1.48);
      }
      if (spine) rowScale = ri === 0 ? 1.16 : .97;
      const strong = marquee ? row.words.findIndex(w =>
        w.isEmotion || (!weakBeat.test(w.text) && !PUNCT_RE.test(w.text))) : -1;
      if (marquee && strong >= 0) rowScale = clamp(maxRowW / Math.max(1.2, row.width), 1, dense ? 1.14 : 1.36);
      let rowH = (score ? 1.44 : marquee ? 1.24 : WORLD_LINE_H) * rowScale;
      if (composition === 'constellation-scatter') rowH = dense ? 1.36 : 1.56;
      if (heroWord && row.words.includes(heroWord)) {
        rowH = Math.max(rowH, WORLD_LINE_H * heroScale);
      }
      return { row, ri, rowScale, rowH, strong };
    });

    const totalH = rowInfos.reduce((s, r) => s + r.rowH, 0);
    let cursorY = totalH * 0.5;

    for (const info of rowInfos) {
      const { row, ri, rowScale, rowH, strong } = info;
      const yBase = cursorY - rowH * 0.5;
      cursorY -= rowH;

      /* 先计算该行各词缩放后的总宽 */
      const wordEntries = row.words.map((w, wi) => {
        let sc = rowScale;
        let rot = 0;
        let yOff = 0;
        if (heroWord && w === heroWord) {
          sc = heroScale;
          yOff = (heroScale - rowScale) * 0.12;
        } else if (composition === 'constellation-scatter') {
          sc = (dense ? .96 : .92) + hashRand(cueSeed * 43 + ri * 11 + wi * 7) * (dense ? .08 : .22);
          rot = (hashRand(cueSeed * 53 + ri * 17 + wi * 5) - 0.5) * 0.04;
          yOff = (hashRand(cueSeed * 61 + ri * 13 + wi * 3) - 0.5) * (dense ? .08 : .20);
        }
        return { w, sc, rot, yOff, gap: wordGap(row.words[wi-1], w) * rowScale, scaledW: w.width * sc };
      });

      const lineW = wordEntries.reduce((s, e) => s + e.scaledW + e.gap, 0);

      let startX = -lineW * 0.5;
      if (score) {
        startX = cueSeed % 2 ? -lineW : 0;
      } else if (marquee) {
        // Alternate hard left/right edges on a common poster grid.
        startX = ri % 2 ? maxRowW * .58 - lineW : -maxRowW * .58;
      } else if (spine) {
        // A common optical margin with a smaller answer below the headline.
        startX = cueSeed % 2 ? 0 : -lineW;
      } else if (composition === 'cascade-stair') {
        startX = -maxRowW * .45 + ri * Math.min(1.35, 2.8 / Math.max(1, rows.length - 1));
      } else if (composition === 'constellation-scatter') {
        startX += (hashRand(cueSeed * 71 + ri * 19) - 0.5) * 1.8;
      }

      let curX = startX;
      for (let wi = 0; wi < wordEntries.length; wi++) {
        const e = wordEntries[wi];
        curX += e.gap;
        const wordStartX = curX;
        const wordY = yBase + e.yOff;
        let gx = curX;
        let low = wordY, high = wordY;
        for (const g of e.w.glyphs) {
          const gw = g.adv * e.sc;
          const x = gx + gw * .5;
          // 端正平直的瑞士书志基线（彻底摒弃 WordArt 彩虹弯字，arch 改为开阔水平展幅排印）
          const y = wordY;
          low = Math.min(low, y);
          high = Math.max(high, y);
          placedGlyphs.push({
            ...g,
            spot: e.w === heroWord || (isChorus && composition === 'poster-flush' && ri === rows.length-1) ||
              (marquee && rows.length > 1 && ri === rows.length - 1 && wi === strong),
            x, y,
            scale: e.sc,
            rot: arch ? 0 : e.rot,
          });
          gx += gw;
        }
        placedWords.push({
          ...e.w,
          cx: wordStartX + e.scaledW * 0.5,
          cy: (low + high) * .5,
          w: e.scaledW,
          h: high - low + 1.08 * e.sc,
          minX: wordStartX,
          maxX: wordStartX + e.scaledW,
          minY: low - 0.54 * e.sc,
          maxY: high + 0.54 * e.sc,
        });
        curX += e.scaledW;
      }
    }
  }

  /* 将整段排印重心归零至世界原点 (0,0) */
  let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
  for (const g of placedGlyphs) {
    const sine = Math.abs(Math.sin(g.rot));
    const cosine = Math.abs(Math.cos(g.rot));
    const hw = (g.adv * .55 * cosine + .58 * sine) * g.scale;
    const hh = (.58 * cosine + g.adv * .55 * sine) * g.scale;
    minX = Math.min(minX, g.x - hw);
    maxX = Math.max(maxX, g.x + hw);
    minY = Math.min(minY, g.y - hh);
    maxY = Math.max(maxY, g.y + hh);
  }
  if (score) minY -= .86; // Space for the time rule, below the descenders.
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  for (const g of placedGlyphs) { g.x -= cx; g.y -= cy; }
  for (const w of placedWords) {
    w.cx -= cx; w.cy -= cy;
    w.minX -= cx; w.maxX -= cx;
    w.minY -= cy; w.maxY -= cy;
  }

  return {
    composition,
    face,
    words: placedWords,
    glyphs: placedGlyphs,
    bounds: {
      minX: minX - cx,
      maxX: maxX - cx,
      minY: minY - cy,
      maxY: maxY - cy,
      cx: 0,
      cy: 0,
      w: Math.max(2.0, maxX - minX),
      h: Math.max(1.4, maxY - minY),
    },
  };
}

/* ============================================================
 * 3. 分镜表编译与 2D 正面硬切机位引擎（无假 3D 透视畸变）
 * ============================================================ */

const HALFTONE_ANGLES = [0.26, 0.52, 0.79, 1.31];
const INTERLUDE_SHOTS = ['wide', 'rail', 'iris', 'pullback'];

/**
 * 将全曲编译为连续分镜队列（含歌词 Cue 与纯音乐间奏 Cue）
 */
export function compileFocalCutStoryboard(compiledLines, direction, songSeed = 101, rate = 'normal', advance = charAdvanceEm) {
  const cues = [];
  if (!Array.isArray(compiledLines) || !compiledLines.length) {
    cues.push(buildInterludeCue(0, 0, 24, songSeed, 0, true, rate));
    return cues;
  }

  /* 1. 前奏纯音乐段 */
  // Skip duplicate translations before calculating boundaries, otherwise
  // a duplicate timestamp can give the preceding page a zero duration.
  const timed=[];
  for (const line of compiledLines) {
    const delta = (line.start || 0) - (timed.at(-1)?.start || 0);
    // A real staccato run can contain four or five syllables a second.
    // Never discard its onsets as duplicate translations.
    const syllable = line.units?.length <= 2 && timed.at(-1)?.units?.length <= 2;
    if (!timed.length || delta >= (syllable ? 60 : 300)) timed.push(line);
  }
  compiledLines=timed;
  const firstStart = (compiledLines[0].start || 0) / 1000;
  if (firstStart >= INTERLUDE_GAP_SEC) {
    appendInterludeSpan(cues, 0, firstStart - CUE_PREROLL_SEC, songSeed, true, rate);
  }

  const calm = rate === 'calm';
  const fast = rate === 'intense';
  let chorusRun = 0;
  let verseRun = 0;
  const directions = compiledLines.map(ln => direction?.getLine(ln.lineIndex));
  // A single high-energy syllable inside a verse is not a new chapter.
  const chorus = directions.map(d => d?.sectionRole ? d.sectionRole === 'chorus' : d?.intensity >= .72);

  for (let i = 0; i < compiledLines.length; i++) {
    const ln = compiledLines[i];
    const startSec = (ln.start || 0) / 1000;
    const endSec = Math.max(startSec + 0.4, (ln.end || (ln.start + 3200)) / 1000);
    const nextLn = compiledLines[i + 1];
    const nextStart = nextLn ? (nextLn.start || 0) / 1000 : endSec + 6.0;

    const dirCue = directions[i];
    // Preserve the polarity through an isolated one-beat annotation even
    // when the section detector gives it an explicit but conflicting role.
    const isolated = i > 0 && nextLn && nextStart - startSec < 1.12 && chorus[i-1] === chorus[i+1];
    const isChorus = isolated ? chorus[i-1] : chorus[i];
    const role = isolated && isChorus !== chorus[i] ? directions[i-1]?.sectionRole : dirCue?.sectionRole;
    const sectionRole = role || (isChorus ? 'chorus' : 'verse');
    const cueSeed = songSeed * 37 + i * 97 + 13;
    chorusRun = isChorus ? chorusRun + 1 : 0;
    verseRun = isChorus ? 0 : verseRun + 1;
    const emphasis = ln.units?.some(u => u.isEmotion);
    // A verse reads like a print folio, the hook like a large two-colour
    // playbill, and a bridge like a single, spacious manuscript take.
    const score = sectionRole === 'bridge' || sectionRole === 'outro';
    const headline = isChorus && chorusRun % 4 === 1;
    const hint = score ? 'score' : headline ? 'marquee' :
      typeForLine(ln, dirCue, cues, cueSeed, chorusRun, verseRun, emphasis);
    const layout = layoutCueInWorld(ln, cueSeed, isChorus, hint, advance);

    // Reserve at least three quarters of a rapid cue for its own word,
    // even when the first onset coincides with the start of playback.
    const prevSec = i ? (compiledLines[i-1].start || 0) / 1000 : -1;
    const preRoll = Math.min(CUE_PREROLL_SEC, (startSec - prevSec) * .25);
    const nextRoll = Math.min(CUE_PREROLL_SEC, (nextStart - startSec) * .25);
    const visibleStart = Math.max(0, startSec - preRoll);
    const gapToNext = nextStart - endSec;
    const visibleEnd = gapToNext >= INTERLUDE_GAP_SEC
      ? endSec + Math.min(CUE_TAIL_SEC, gapToNext * 0.45)
      : nextStart - nextRoll;

    // Keep the last syllable on screen. Count the next page as a cut too.
    const shots = [];
    const words = layout.words;
    const cutPoints = [{ t: visibleStart, wordIdx: 0 }];
    let lastCutT = startSec;
    for (let wi = 1; !score && wi < words.length; wi++) {
      const wt = words[wi].start;
      const isEmoWord = words[wi].isEmotion;
      // The article belongs to its noun. Never open a close-up on "the",
      // punctuation, or the final weak particle of a long sentence.
      const token = words[wi].text;
      if (!isEmoWord && (PUNCT_RE.test(token) || weakBeat.test(token))) continue;
      const denseVerse = !isChorus && layout.glyphs.length >= 17;
      const phraseBreak = /[，。！？、；：,.!?;:]$/u.test(words[wi-1].text) ||
        wt - words[wi-1].end > .2;
      if (!fast && denseVerse && !isEmoWord && !phraseBreak) continue;
      const minGap = calm ? 2.6 : fast ? .68 : isChorus ? 1.12 : 1.65;
      if (visibleEnd-wt < (fast ? .48 : calm ? 1.4 : .82)) break;
      // A long line gets a real cut on its last usable stress. Don't gamble
      // away the only cut on a rest or on a long held final word.
      const sustained = words[wi].end - wt >= .65 || phraseBreak;
      const lastChance = !calm && !fast && wt - startSec >= 2.15 && visibleEnd - wt >= .96;
      if (wt - lastCutT >= minGap && (fast || isEmoWord || (!calm && (isChorus || sustained)) ||
          lastChance || (!calm && hashRand(cueSeed + wi * 29)<.46))) {
        cutPoints.push({ t: wt, wordIdx: wi });
        lastCutT = wt;
        if (cutPoints.length >= (fast ? 5 : calm ? 2 : isChorus ? 3 : 2)) break;
      }
    }

    for (let si = 0; si < cutPoints.length; si++) {
      const cp = cutPoints[si];
      const nextT = si + 1 < cutPoints.length ? cutPoints[si + 1].t : visibleEnd;
      shots.push({
        start: cp.t,
        end: nextT,
        kind: 'wide',
        wordIdx: cp.wordIdx,
        invert: false,
        halftoneAngle: pickSeeded(HALFTONE_ANGLES, cueSeed + si * 89),
        roll: 0,
        offsetX: (hashRand(cueSeed + si * 97) - 0.5) * 1.4,
        offsetY: (hashRand(cueSeed + si * 101) - 0.5) * 0.9,
        seed: cueSeed + si * 131,
      });
    }

    const transition = i>0 && (chorusRun===1 || cues.at(-1)?.lineIndex<0) ? 'flood' : 'cut';

    cues.push({
      id: `cue_${i}`,
      lineIndex: ln.lineIndex,
      cueIndex: cues.length,
      startSec,
      endSec,
      visibleStart,
      visibleEnd,
      isChorus,
      sectionRole,
      chorusRun,
      motion: dirCue?.motionVector || 'drift',
      pairSlot: dirCue?.pairSlot ?? -1,
      text: ln.text || '',
      translation: ln.translation || '',
      romaji: ln.romaji || '',
      edition: score ? 'score' : isChorus ? 'poster' : emphasis ? 'hero' : verseRun%4===0 ? 'quiet' : 'folio',
      layout,
      shots,
      transition,
      seed: cueSeed,
    });

    /* 句间 ≥2.4s 间奏自动插入纯音乐物理线稿展示段 */
    if (gapToNext >= INTERLUDE_GAP_SEC) {
      appendInterludeSpan(cues, visibleEnd, nextStart - CUE_PREROLL_SEC, songSeed + i * 17, false, rate);
    }
  }

  bindStaccato(cues);
  bindSpreads(cues,fast,calm);
  scorePrints(cues,songSeed);
  scoreShotReel(cues,rate);
  if (!calm) scoreInkAccents(cues,fast);
  return cues;
}

const accentSegmenter = typeof Intl.Segmenter==='function' ?
  new Intl.Segmenter('zh',{granularity:'word'}) : null;
const weakBeat=/^(?:[的得地了着过吗呢吧啊呀嘛也又还而与和是就都已曾在把被让从向到给为]|the|a|an|is|are|of|to|at|and|in|on|for|but|or)$/iu;

// Groups can span a layout boundary. Emphasize a CJK phrase only once
// its last syllable starts, so a highlight never anticipates a lyric.
function accentGroups(words) {
  const groups=[];
  for (let i=0;i<words.length;) {
    const word=words[i++];
    if (!word.isCjk || word.isEmotion || !accentSegmenter) {
      groups.push(word.glyphs);
      continue;
    }
    const run=word.glyphs.slice();
    while (words[i]?.isCjk && !words[i].isEmotion) run.push(...words[i++].glyphs);
    let cursor=0;
    for (const part of accentSegmenter.segment(run.map(g=>g.ch).join(''))) {
      const n=Array.from(part.segment).length;
      if (part.isWordLike) groups.push(run.slice(cursor,cursor+n));
      cursor+=n;
    }
  }
  return groups;
}

// Keep the rhythmic accents on the page. An accent only changes the ink
// of existing glyphs; it cannot replace the shot, illustration or polarity.
function scoreInkAccents(cues,fast) {
  let last=-Infinity;
  for (const cue of cues) {
    if (cue.lineIndex<0) continue;
    const candidates=[];
    const words=cue.layout.words;
    const groups=accentGroups(words);
    // Keep short accent groups when the segmenter splits them into singles.
    for (const word of words) {
      if (word.isCjk && word.glyphs.length===2 &&
          word.glyphs.every(g=>!weakBeat.test(g.ch) && !PUNCT_RE.test(g.ch))) groups.push(word.glyphs);
    }
    for (const glyphs of groups) {
      const head=glyphs[0];
      const text=glyphs.map(g=>g.ch).join('');
      if (!head || !/[\p{L}\p{N}]/u.test(text) || weakBeat.test(text)) continue;
      if (!head.isEmotion && glyphs.length > 1 && weakBeat.test(glyphs.at(-1).ch)) continue;
      const at=CJK_RE.test(head.ch) ? glyphs.at(-1).start : head.start;
      if (at-cue.startSec<.44) continue;
      const shot=cue.shots.find(s=>s.start<=at && at<s.end);
      if (!shot || shot.kind==='macro' || shot.end-at<.54) continue;
      if (at-shot.start<.4 && !(fast && at===shot.start)) continue;
      const hold=glyphs.at(-1).end-at;
      if (hold < .22) continue;
      const middle=(at-cue.startSec)/(cue.endSec-cue.startSec);
      const soft = /^(?:我|你|他|她|它|已|又|这|那|很|就|都|只)$/u.test(text);
      const weight=(head.isEmotion ? 3 : 0)+(glyphs.length>1 ? .55 : 0)
        +Math.min(.85,hold)-Math.abs(middle-.54)-(soft ? .48 : 0);
      candidates.push({at,weight,glyphs});
    }
    candidates.sort((a,b)=>b.weight-a.weight);
    const chosen=[];
    const gap=fast ? 1.25 : 1.85;
    for (const hit of candidates) {
      if (hit.at-last<gap || chosen.some(c=>Math.abs(c.at-hit.at)<gap)) continue;
      chosen.push(hit);
      if (chosen.length>=(fast ? 2 : 1)) break;
    }
    if (!chosen.length) continue;
    // Placement preserves reading order, including vertical layouts. A
    // spread shares its display list, so offset the second line explicitly.
    const raw=words.flatMap(w=>w.glyphs);
    for (const {at,glyphs} of chosen.sort((a,b)=>a.at-b.at)) {
      const first=(cue.layout.glyphOffset || 0)+raw.indexOf(glyphs[0]);
      for (let i=0;i<glyphs.length;i++) cue.layout.glyphs[first+i].accentAt=at;
      last=at;
    }
  }
}

// Illustration and study share one subject even if the actual plate has
// to yield its margin to a lens. Latin phrases match complete words only.
const subjects = [
  [6, 'kepler-epicycle', /月|星|宇宙|太空|银河|밤하늘|별|\b(?:moon\w*|stars?|orbit|galaxy)\b/iu],
  [7, 'polar-compass', /信笺|纸页|来信|书信|明信片|邮票|寄给|折纸|飞机|纸鹤|封信|手紙|\b(?:postcard|envelope|letter|aeroplane|airplane)\b/iu],
  [9, 'wave-interference', /雨|水滴|泪|淚|雫|눈물|빗방울|\b(?:rain(?:y|ing|drops?)?|drizzle|tears?|ripples?)\b/iu],
  [10, 'harmonic-pendulum', /心跳|脉搏|脈搏|心动|心動|呼吸|鼓動|숨결|\b(?:heartbeats?|pulse|breath(?:e|ing)?)\b/iu],
  [4, 'optical-prism', /路灯|车站|城市|归途|晚归|霓虹|街|\b(?:city|cities|trains?|streets?)\b/iu],
  [2, 'polar-compass', /山|日落|夕阳|黎明|天涯|峰|\b(?:sunset|mountains?|dawn)\b/iu],
  [1, 'wave-interference', /风|海|浪|波|流|云|\b(?:winds?|windy|sea|waves?|ocean)\b/iu],
  [8, 'harmonic-pendulum', /时间|时钟|钟声|指针|秒针|分钟|一秒|昨天|明天|時計|\b(?:clock|seconds?|minutes?|time)\b/iu],
  [3, 'acoustic-tube', /声|旋律|唱|歌|音乐|\b(?:music|echo(?:es)?|sing(?:ing)?|songs?)\b/iu],
];

// The two newest drops both stay in flight. They belong to the paper,
// so a cut, an inter-line handoff, or a backward seek cannot restart them.
function plateStrikes(glyphs) {
  const times = [];
  for (const g of glyphs) {
    if (PUNCT_RE.test(g.ch) || !Number.isFinite(g.start) || g.start - (times.at(-1) ?? -Infinity) < .32) continue;
    times.push(g.start);
  }
  return times;
}

// A plate belongs to a musical phrase, not to each shot. Leave blank pages
// in the sequence, and avoid repeating the same illustration back-to-back.
function scorePrints(cues,seed) {
  let previous=0, lastAbstract=0, page=0;
  for (const cue of cues) {
    if (cue.lineIndex<0) { previous=0; continue; }
    if (cue.spread && cue.spread.number!==cue.cueIndex) {
      cue.print=cues[cue.spread.number].print;
      cue.studyKind=cues[cue.spread.number].studyKind;
      continue;
    }
    const text = cue.spread?.text || cue.text;
    const subject = subjects.find(([, , match]) => match.test(text));
    const suggested = subject?.[0];
    cue.studyKind = subject?.[1];
    const abstract=lastAbstract ? 8-lastAbstract : hashRand(seed+page*97)>.5 ? 3 : 5;
    let kind=suggested || (page%3===1 ? 0 : abstract);
    if (cue.edition === 'score' || (cue.edition==='quiet' && !suggested) || kind===previous ||
        cue.spread?.staccato || cue.endSec-cue.startSec<1.65 || cue.layout.glyphs.length>38) kind=0;
    if (kind) {
      cue.print={kind, start:cue.visibleStart, end:cue.spread?.end ?? cue.visibleEnd};
      if (kind === 9 || kind === 10) cue.print.strikes = plateStrikes(cue.layout.glyphs);
      if (kind===3 || kind===5) lastAbstract=kind;
    }
    previous=kind;
    page++;
  }
}

function sharedSheet(pages) {
  const first = pages[0], last = pages.at(-1);
  return {
    number: first.cueIndex, start: first.visibleStart, end: last.visibleEnd,
    turn: pages[1].visibleStart,
    text: pages.map(p => p.text).join(' '),
    captions: pages.map(p => ({ translation: p.translation, romaji: p.romaji })),
  };
}

// Multiple consecutive one-beat lines used to defeat the two-line guard:
// each syllable got a different aperture and even an inverted paper stock.
// Typeset a short run as one reading line. Only the singing ink advances;
// lyric indices, translations, seek positions and individual posters survive.
function bindStaccato(cues) {
  const quick = c => c && c.lineIndex >= 0 && c.layout.glyphs.length > 0 &&
    c.layout.glyphs.length <= 2 &&
    Math.min(c.visibleEnd - c.visibleStart, c.endSec - c.startSec) < 1.12;
  for (let i = 0; i < cues.length;) {
    if (!quick(cues[i]) || !quick(cues[i+1])) { i++; continue; }
    const begin = i;
    while (quick(cues[i])) i++;
    const run = cues.slice(begin, i);
    const before = cues[begin-1], after = cues[i];
    const sameSection = before?.lineIndex >= 0 && after?.lineIndex >= 0 &&
      before.isChorus === after.isChorus;
    const master = sameSection ? before : run[0];
    // Balance the final measure instead of leaving a lone syllable at the end.
    let at = 0;
    while (at < run.length) {
      const left = run.length - at;
      const count = Math.ceil(left / Math.ceil(left / 6));
      const pages = run.slice(at, at + count);
      at += count;
      const first = pages[0];
      const spread = sharedSheet(pages);
      spread.turn = (spread.start + spread.end) / 2;
      spread.staccato = true;
      const glyphs = [];
      let x = 0;
      for (const cue of pages) {
        const solo = cue.layout;
        const words = [];
        const glyphOffset = glyphs.length;
        for (const word of solo.words) {
          if (glyphs.length) x += word.isCjk ? .16 : .32;
          const start = x;
          for (const g of word.glyphs) {
            glyphs.push({ ...g, x: x + g.adv / 2, y: 0, scale: 1, rot: 0 });
            x += g.adv;
          }
          words.push({ ...word, minX: start, maxX: x, cx: (x + start) / 2, cy: 0,
            minY: -.54, maxY: .54, w: x - start, h: 1.08 });
        }
        cue.soloLayout = solo;
        cue.layout = { ...solo, face: master.layout.face, words, glyphs, glyphOffset };
        cue.edition = 'spread';
        cue.isChorus = master.isChorus;
        cue.sectionRole = master.sectionRole;
        cue.seed = first.seed;
        cue.spread = spread;
        cue.transition = 'cut';
        cue.shots.length = 1;
        cue.shots[0].end = cue.visibleEnd;
        cue.shots[0].halftoneAngle = .52;
      }
      const half = x / 2;
      for (const g of glyphs) g.x -= half;
      for (const cue of pages) {
        for (const w of cue.layout.words) { w.cx -= half; w.minX -= half; w.maxX -= half; }
        cue.layout.bounds = { cx: 0, cy: 0, w: x + .16, h: 1.4,
          minX: -half - .08, maxX: half + .08, minY: -.7, maxY: .7 };
      }
      if (sameSection && after.isChorus) after.transition = 'cut';
    }
  }
}

// Two adjacent short lines can share one physical sheet. Keep the glyph
// positions and illustration fixed and let the camera travel between them.
function bindSpreads(cues,fast,calm) {
  const oneBeat = c => c.layout.glyphs.length === 1 &&
    Math.min(c.visibleEnd - c.visibleStart, c.endSec - c.startSec) < 1.12;
  for (let i=0;i<cues.length-1;i++) {
    const a=cues[i], b=cues[i+1];
    if (a.spread || b.spread) continue;
    // A separately timed single character still belongs to the neighbouring
    // phrase. Retain its onset and poster index, not a half-second camera cut.
    const answer = a.isChorus === b.isChorus && oneBeat(a) !== oneBeat(b) &&
      [a,b].every(c => c.lineIndex >= 0 && c.layout.glyphs.length && c.layout.bounds.h <= 4.4);
    const couplet = !fast && [a,b].every(c=>c.edition==='folio' && c.layout.composition==='column-block' &&
      c.layout.bounds.h<1.6 && c.layout.glyphs.length && c.endSec-c.startSec>1.4);
    if (!answer && !couplet) continue;
    const width=Math.max(a.layout.bounds.w,b.layout.bounds.w);
    const height = a.layout.bounds.h + b.layout.bounds.h + .38;
    const glyphs=[];
    const spread = sharedSheet([a, b]);
    // On a long couplet the opening wide can cut in once on a sung
    // word. The second line inherits that take, including the screen angle.
    if (couplet && !calm && spread.end - spread.start >= 5.8) {
      const words = a.layout.words;
      const hit = words.findIndex((w, i) => i && w.start >= a.startSec + 1.35 &&
        w.start <= a.visibleEnd - 1.05 && !weakBeat.test(w.text) && !PUNCT_RE.test(w.text));
      if (hit > 0) spread.pickup = {at: words[hit].start, wordIdx: hit};
    }
    for (const [cue,sign] of [[a,1],[b,-1]]) {
      const dx=-sign*(width-cue.layout.bounds.w)*.5-sign*.38;
      const dy=sign*(height-cue.layout.bounds.h)*.5;
      // Preserve each original layout for single-line poster export.
      cue.soloLayout = cue.layout;
      cue.layout = {
        ...cue.soloLayout,
        face: a.layout.face,
        glyphOffset: glyphs.length,
        words: cue.soloLayout.words.map(w => ({
          ...w, cx: w.cx + dx, minX: w.minX + dx, maxX: w.maxX + dx,
          cy: w.cy + dy, minY: w.minY + dy, maxY: w.maxY + dy,
        })),
      };
      for (const g of cue.soloLayout.glyphs) glyphs.push({...g,x:g.x+dx,y:g.y+dy});
      cue.edition='spread';
      cue.seed=a.seed;
      cue.spread = spread;
      cue.layout.bounds={cx:0,cy:0,w:width+.76,h:height,minX:-width/2-.38,maxX:width/2+.38,minY:-height/2,maxY:height/2};
      cue.layout.glyphs=glyphs;
      cue.shots.length=1;
      cue.shots[0].end=cue.visibleEnd;
      cue.shots[0].halftoneAngle=.52;
      if (cue === a && spread.pickup) {
        const {at, wordIdx} = spread.pickup;
        cue.shots.push({...cue.shots[0], start:at, wordIdx, seed:cue.seed+131});
        cue.shots[0].end = at;
      }
    }
    i++;
  }
}

function appendInterludeSpan(cues, fromSec, toSec, seed, isIntro, rate) {
  let cur = fromSec;
  let part = 0;
  while (toSec > cur) {
    const segEnd = toSec-cur < INTERLUDE_CHUNK_SEC+1.2 ? toSec : cur+INTERLUDE_CHUNK_SEC;
    cues.push(buildInterludeCue(cues.length, cur, segEnd, seed + part * 47, part, isIntro && part === 0, rate));
    cur = segEnd;
    part++;
  }
}

function buildInterludeCue(cueIndex, startSec, endSec, seed, part, showTitle, rate) {
  const shotCount = rate === 'calm' ? 1 :
    Math.max(1, Math.min(4, Math.floor((endSec - startSec) / 2.6) + 1));
  const shots = [];
  const step = (endSec - startSec) / shotCount;
  for (let s = 0; s < shotCount; s++) {
    // Establish the full sheet, then enlarge two different studies from
    // the page in a film rail and an iris before opening back out.
    const gate = part % 2 && (s === 1 || s === 2) ? 3 - s : s;
    const kind = !s && seed % 2 ? 'dutch' : INTERLUDE_SHOTS[gate];
    const rollSign = hashRand(seed + s * 59) < 0.5 ? -1 : 1;
    shots.push({
      start: startSec + s * step,
      end: startSec + (s + 1) * step,
      kind,
      side: rollSign,
      study: !showTitle && (s === 1 || s === 2) ? s - 1 : -1,
      wordIdx: 0,
      invert: !showTitle && s % 2 === 1,
      halftoneAngle: pickSeeded(HALFTONE_ANGLES, seed + s * 71),
      roll: showTitle ? 0 : (kind === 'dutch' ? rollSign * 0.075 : 0),
      offsetX: showTitle ? 0 : (hashRand(seed + s * 83) - 0.5) * 1.4,
      offsetY: showTitle ? 0 : (hashRand(seed + s * 89) - 0.5) * 0.8,
      seed: seed + s * 107,
    });
  }
  return {
    id: `interlude_${cueIndex}_${part}`,
    lineIndex: -1,
    cueIndex,
    startSec,
    endSec,
    visibleStart: startSec,
    visibleEnd: endSec,
    isChorus: false,
    sectionRole: showTitle ? 'intro' : 'interlude',
    showTitle,
    text: '',
    translation: '',
    layout: {
      composition: 'interlude',
      words: [],
      glyphs: [],
      bounds: { minX: -4.6, maxX: 4.6, minY: -2.6, maxY: 2.6, cx: 0, cy: 0, w: 9.2, h: 5.2 },
    },
    shots,
    transition: 'cut',
    seed,
  };
}
