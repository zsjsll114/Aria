/* ============================================================
 * focalcutDiagrams.js — 「镜幕 · FocalCut」原创科学/光学/声学手稿线稿 × 融球 × 气泡室湮灭对撞
 *
 * 100% 原创 Aria 物理与艺术线稿引擎（面向 WebGL2 单次 Instanced 批渲染）：
 *   - 5 种解析几何原语（0=融球、1=圆环/冲击波、2=笔触线段/虚线、3=圆弧、4=驻波/传播子）；
 *   - 10 套原创科学笔记线稿（棱镜折射 / 声学驻波管 / 开普勒轨道 / 磁偶极场 / 双缝干涉 /
 *     阻尼相空间 / 布拉格晶格 / 傅里叶谱线 / 方位罗盘 / 引力势阱），配斜体衬线数学注记；
 *   - 半调网点底图、书志边栏、间奏墨团；歌词墨珠由独立的纸面轨迹提供。
 * ============================================================ */

import { hashRand } from './focalcutWorld.js';
import { compileLyricInk, inkAperture, writeLyricInk } from './focalcutParticles.js';

export const SHAPE_STRIDE = 16; /* 4 × vec4 per instance */
export const MAX_SHAPES = 1280;

const STROKE_W = 0.0095;

const DIAGRAM_KINDS = [
  'optical-prism',
  'acoustic-tube',
  'kepler-epicycle',
  'magnetic-dipole',
  'wave-interference',
  'harmonic-pendulum',
  'crystal-diffraction',
  'fourier-spectrum',
  'polar-compass',
  'gravity-well',
];

function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

function formatTimeMMSS(sec) {
  const s = Math.max(0, Math.floor(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

// Pin the drops to the outside edge of this sheet. Clamping their centres
// to fixed world coordinates made long first and last words disappear.
function marginInk(cue, clean) {
  const {bounds: b, glyphs} = cue.layout;
  const quiet = cue.edition === 'quiet';
  const blobs = [], collisions = [];
  if (cue.lineIndex < 0 || (clean && quiet)) return {blobs, collisions};
  const seed = cue.seed || 7;
  const plate = cue.print?.kind;
  const free = plate && plate !== 1 ? ([3, 5, 7].includes(plate) ? -1 : 1) : 0;
  const groups = quiet || clean || free ? 1 : 2;
  for (let i = 0; i < groups; i++) {
    const side = free || (i ? -1 : 1);
    const phase = hashRand(seed * 71 + i * 17) * 6.283;
    const radius = clean ? .24 : free ? .30 : .345 + hashRand(seed * 43 + i) * .14;
    const bx = (side > 0 ? b.maxX : b.minX) + side * (radius + .19);
    const by = b.cy + (i ? 1 : -1) * (.23 * b.h + .05);
    const isAccent = !i && !clean;
    // The smaller lobe traces an ellipse across the neck of the larger one.
    blobs.push(
      {bx, by, radius, driftX:.085, driftY:.11, freq:.65, phase, isAccent},
      {bx:bx + side * radius * .32, by:by + radius * .84, radius:radius * .72,
        driftX:side * radius * .53, driftY:radius * .46, freq:1.05, phase:phase + 1.7, isAccent},
      {bx:bx + side * radius * 1.27, by:by - radius * .21, radius:radius * .29,
        driftX:side * radius * .31, driftY:.16, freq:.78, phase:phase + 2.6, isAccent},
    );
  }
  if (!quiet) {
    const strike = glyphs.find(g => g.isEmotion) ||
      (cue.isChorus && glyphs.find(g => g.start >= cue.startSec + .32 * (cue.endSec - cue.startSec)));
    if (strike) {
      const edge = strike.y >= b.cy ? 1 : -1;
      const y = edge > 0 ? b.maxY + .71 : b.minY - .71;
      const x = clamp(strike.x, b.minX + .45, b.maxX - .45);
      const hit = makeCollisionSpec(strike.start, x, y, seed + 307, clean ? .49 : .63);
      // Keep both incoming trails on the same side of the type. The
      // fragments move on flattened spirals with a bounded vertical reach.
      hit.axis = .065 * edge;
      hit.squash = .41;
      collisions.push(hit);
    }
  }
  return {blobs, collisions};
}

/**
 * 绘图笔收集器：将所有线稿原语与斜体数学注记收集为结构化列表，再统一写入 GPU Instanced 缓冲
 */
class InkSketchPen {
  constructor(originTime, accentRgb) {
    this.shapes = [];
    this.notes = [];
    this.orbiters = [];
    this.originTime = originTime;
    this.accentRgb = accentRgb || [0.85, 0.25, 0.20];
    this._seq = 0;
  }

  _born(stepDelay = 0.035) {
    /* 前 0.35s 内快速流利落笔成形（保证切镜瞬间与纯音乐间奏首帧即满载精美手稿线稿，绝不空屏！） */
    const step = Math.min(10, Math.floor(this._seq / 4));
    const t = this.originTime - 0.05 + step * stepDelay;
    this._seq++;
    return t;
  }

  pushRaw(x, y, sx, sy, rot, kind, p1, p2, inkW, toneW, accW, born, rgb, alpha = 1) {
    const col = rgb || this.accentRgb;
    this.shapes.push({
      x, y, sx, sy, rot, kind, p1, p2,
      inkW, toneW, accW, born,
      r: col[0], g: col[1], b: col[2], a: alpha,
    });
  }

  blob(x, y, radius, { ink = 1.0, tone = 0.45, accent = 0, born = -100, rgb = null, alpha = 1 } = {}) {
    this.pushRaw(x, y, radius, radius, 0, 0, 1.35, 0.55, ink, tone, accent, born, rgb, alpha);
  }

  ring(x, y, radius, { width = STROKE_W, dash = 0, ink = 0.92, tone = 0.30, accent = 0, born, rgb = null, alpha = 1 } = {}) {
    this.pushRaw(x, y, radius, radius, 0, 1, width, dash, ink, tone, accent, born !== undefined ? born : this._born(), rgb, alpha);
  }

  line(x1, y1, x2, y2, { width = STROKE_W, dash = 0, ink = 0.92, tone = 0.26, accent = 0, born, rgb = null, alpha = 1 } = {}) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 0.01) return;
    const ang = Math.atan2(dy, dx);
    this.pushRaw((x1 + x2) * 0.5, (y1 + y2) * 0.5, len * 0.5, width, ang, 2, dash, 0, ink, tone, accent, born !== undefined ? born : this._born(), rgb, alpha);
  }

  arc(x, y, radius, midAngle, halfSweep, { width = STROKE_W, ink = 0.92, tone = 0.28, accent = 0, born, rgb = null, alpha = 1 } = {}) {
    this.pushRaw(x, y, radius, radius, midAngle, 3, width, halfSweep, ink, tone, accent, born !== undefined ? born : this._born(), rgb, alpha);
  }

  wave(x1, y1, x2, y2, amp, cycles, { width = STROKE_W, ink = 0.92, tone = 0.28, accent = 0, born, rgb = null, alpha = 1 } = {}) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 0.05) return;
    const ang = Math.atan2(dy, dx);
    this.pushRaw((x1 + x2) * 0.5, (y1 + y2) * 0.5, len * 0.5, amp, ang, 4, cycles, width, ink, tone, accent, born !== undefined ? born : this._born(), rgb, alpha);
  }

  cross(x, y, size = 0.14, opts = {}) {
    const b = opts.born !== undefined ? opts.born : this._born();
    this.line(x - size, y, x + size, y, { ...opts, born: b });
    this.line(x, y - size, x, y + size, { ...opts, born: b });
  }

  note(text, x, y, scale = 0.28, opts = {}) {
    const b = opts.born !== undefined ? opts.born : this._born(0.08);
    this.notes.push({
      text: String(text || ''),
      x,
      y,
      scale,
      born: b,
      isAccent: Boolean(opts.accent),
      isToneOnly: Boolean(opts.toneOnly),
    });
  }
}

/* ============================================================
 * 10 套原创科学 / 光学 / 声学手稿线稿
 * ============================================================ */

function drawScientificDiagram(pen, kind, cx, cy, sc, mode, seed) {
  const toneOnly = mode === 'tone';
  const ch = toneOnly
    ? { ink: 0, tone: 0.72, accent: 0 }
    : { ink: 0.90, tone: 0.30, accent: 0 };
  const accCh = toneOnly
    ? { ink: 0, tone: 0.78, accent: 0 }
    : { ink: 0.15, tone: 0.25, accent: 0.95 };

  const w = STROKE_W * (toneOnly ? 1.35 : 1.0);

  if (kind === 'optical-prism') {
    /* 光学三棱镜与斯涅耳折射色散 */
    const r = 0.85 * sc;
    const pTop = [cx, cy + r * 0.92];
    const pL = [cx - r * 0.95, cy - r * 0.65];
    const pR = [cx + r * 0.95, cy - r * 0.65];
    pen.line(pTop[0], pTop[1], pL[0], pL[1], { ...ch, width: w });
    pen.line(pL[0], pL[1], pR[0], pR[1], { ...ch, width: w });
    pen.line(pR[0], pR[1], pTop[0], pTop[1], { ...ch, width: w });
    /* 入射光线 + 内部折射 + 3 束色散出射光 */
    pen.line(cx - r * 1.85, cy - r * 0.22, cx - r * 0.42, cy + r * 0.18, { ...ch, width: w * 1.1 });
    pen.line(cx - r * 0.42, cy + r * 0.18, cx + r * 0.44, cy + r * 0.12, { ...accCh, width: w, dash: 7 });
    pen.line(cx + r * 0.44, cy + r * 0.12, cx + r * 1.95, cy + r * 0.42, { ...accCh, width: w });
    pen.line(cx + r * 0.44, cy + r * 0.12, cx + r * 1.95, cy + r * 0.04, { ...ch, width: w });
    pen.line(cx + r * 0.44, cy + r * 0.12, cx + r * 1.95, cy - r * 0.34, { ...ch, width: w, dash: 5 });
    pen.arc(cx - r * 0.42, cy + r * 0.18, r * 0.36, 0.2, 0.55, { ...ch, width: w * 0.85 });
    if (!toneOnly) pen.note('n₁ sin θ₁ = n₂ sin θ₂', cx, cy - r * 0.96, 0.24 * sc);
  } else if (kind === 'acoustic-tube') {
    /* 声学共鸣管与谐波驻波节腹 */
    const hw = 1.45 * sc;
    const hh = 0.52 * sc;
    pen.line(cx - hw, cy + hh, cx + hw, cy + hh, { ...ch, width: w });
    pen.line(cx - hw, cy - hh, cx + hw, cy - hh, { ...ch, width: w });
    pen.line(cx - hw, cy, cx + hw, cy, { ...ch, width: w * 0.8, dash: 9 });
    pen.wave(cx - hw, cy, cx + hw, cy, hh * 0.80, 2.0, { ...accCh, width: w * 1.1 });
    pen.wave(cx - hw, cy, cx + hw, cy, -hh * 0.80, 2.0, { ...ch, width: w * 0.9 });
    for (let i = -2; i <= 2; i++) {
      pen.blob(cx + (hw * i) / 2, cy, 0.055 * sc, { ink: toneOnly ? 0 : 0.95, tone: 0.4, accent: 0, born: pen._born(0.06) });
    }
    if (!toneOnly) pen.note('fn = n·v / 2L', cx, cy - hh - 0.30 * sc, 0.24 * sc);
  } else if (kind === 'kepler-epicycle') {
    /* 开普勒轨道与实时公转天体 */
    const rOuter = 1.12 * sc;
    const rInner = 0.62 * sc;
    pen.ring(cx, cy, rOuter, { ...ch, width: w });
    pen.ring(cx + 0.18 * sc, cy - 0.06 * sc, rInner, { ...ch, width: w * 0.9, dash: 18 });
    pen.cross(cx - 0.24 * sc, cy, 0.14 * sc, accCh);
    pen.line(cx - rOuter * 1.25, cy, cx + rOuter * 1.25, cy, { ...ch, width: w * 0.75, dash: 10 });
    pen.line(cx - 0.24 * sc, cy, cx + rOuter * 0.72, cy + rOuter * 0.68, { ...accCh, width: w });
    pen.orbiters.push({ cx, cy, rx: rOuter, ry: rOuter, speed: 0.65 * (seed % 2 === 0 ? 1 : -1), phase: seed * 1.3, r: 0.095 * sc, isAccent: !toneOnly });
    if (!toneOnly) pen.note('T² ∝ a³', cx + 0.55 * sc, cy - rOuter - 0.22 * sc, 0.25 * sc);
  } else if (kind === 'magnetic-dipole') {
    /* 磁偶极子对称磁力线弧 */
    const r = 0.58 * sc;
    pen.line(cx - 0.36 * sc, cy, cx + 0.36 * sc, cy, { ...accCh, width: w * 1.5 });
    pen.ring(cx, cy + r * 0.88, r * 0.88, { ...ch, width: w });
    pen.ring(cx, cy - r * 0.88, r * 0.88, { ...ch, width: w });
    pen.arc(cx, cy + r * 1.35, r * 1.35, -Math.PI * 0.5, 2.3, { ...ch, width: w * 0.85, dash: 0 });
    pen.arc(cx, cy - r * 1.35, r * 1.35, Math.PI * 0.5, 2.3, { ...ch, width: w * 0.85, dash: 0 });
    pen.cross(cx - 0.38 * sc, cy, 0.10 * sc, ch);
    pen.cross(cx + 0.38 * sc, cy, 0.10 * sc, accCh);
    if (!toneOnly) pen.note('∮ B·dl = μ₀ I', cx, cy - r * 3.05, 0.24 * sc);
  } else if (kind === 'wave-interference') {
    /* 双缝相干波纹与节线 */
    const sep = 0.68 * sc;
    for (let k = 1; k <= 3; k++) {
      pen.ring(cx - sep, cy, k * 0.44 * sc, { ...ch, width: w * 0.85, dash: k === 3 ? 22 : 0 });
      pen.ring(cx + sep, cy, k * 0.44 * sc, { ...ch, width: w * 0.85, dash: k === 3 ? 22 : 0 });
    }
    pen.line(cx, cy - 1.35 * sc, cx, cy + 1.35 * sc, { ...accCh, width: w, dash: 8 });
    pen.blob(cx - sep, cy, 0.065 * sc, { ink: toneOnly ? 0 : 0.95, tone: 0.35, born: pen._born(0.05) });
    pen.blob(cx + sep, cy, 0.065 * sc, { ink: toneOnly ? 0 : 0.95, tone: 0.35, born: pen._born(0.05) });
    if (!toneOnly) pen.note('Δr = m·λ', cx, cy - 1.56 * sc, 0.24 * sc);
  } else if (kind === 'harmonic-pendulum') {
    /* 阻尼谐振子相空间螺线 */
    const ax = 1.25 * sc;
    pen.line(cx - ax, cy, cx + ax, cy, { ...ch, width: w * 0.85 });
    pen.line(cx, cy - ax * 0.82, cx, cy + ax * 0.82, { ...ch, width: w * 0.85 });
    for (let k = 0; k < 4; k++) {
      const rr = (1.02 - k * 0.22) * sc;
      pen.arc(cx + (k % 2 === 0 ? 0.05 : -0.05) * sc, cy, rr, k * 1.4, 2.2, { ...(k === 0 ? accCh : ch), width: w });
    }
    pen.blob(cx, cy, 0.07 * sc, { ink: toneOnly ? 0 : 0.95, tone: 0.35, born: pen._born(0.05) });
    if (!toneOnly) pen.note('ω₀ = √(k / m)', cx + 0.15 * sc, cy - ax * 1.18, 0.25 * sc);
  } else if (kind === 'crystal-diffraction') {
    /* 布拉格晶格点阵与衍射射线 */
    const step = 0.52 * sc;
    for (let gx = -1; gx <= 1; gx++) {
      for (let gy = -1; gy <= 1; gy++) {
        pen.blob(cx + gx * step, cy + gy * step, 0.068 * sc, { ink: toneOnly ? 0 : 0.92, tone: 0.35, born: pen._born(0.05) });
      }
    }
    pen.line(cx - step * 1.8, cy + step * 1.2, cx, cy, { ...accCh, width: w * 1.1 });
    pen.line(cx, cy, cx + step * 1.8, cy + step * 1.2, { ...accCh, width: w * 1.1 });
    pen.line(cx - step * 1.4, cy, cx + step * 1.4, cy, { ...ch, width: w * 0.8, dash: 7 });
    pen.line(cx - step * 1.4, cy - step, cx + step * 1.4, cy - step, { ...ch, width: w * 0.8, dash: 7 });
    if (!toneOnly) pen.note('2d sin θ = nλ', cx, cy - step * 1.65, 0.24 * sc);
  } else if (kind === 'fourier-spectrum') {
    /* 傅里叶频谱脉冲梳 */
    const hw = 1.38 * sc;
    const by = cy - 0.55 * sc;
    pen.line(cx - hw, by, cx + hw, by, { ...ch, width: w });
    const heights = [0.22, 0.48, 0.86, 1.18, 0.72, 0.96, 0.54, 0.30, 0.16];
    for (let i = 0; i < heights.length; i++) {
      const x = cx - hw * 0.85 + (hw * 1.7 * i) / (heights.length - 1);
      const hh = heights[i] * sc;
      const isPeak = i === 3 || i === 5;
      pen.line(x, by, x, by + hh, { ...(isPeak ? accCh : ch), width: w * (isPeak ? 1.2 : 0.95) });
      pen.blob(x, by + hh, 0.05 * sc, { ink: toneOnly ? 0 : (isPeak ? 0.2 : 0.9), tone: 0.3, accent: isPeak && !toneOnly ? 0.95 : 0, born: pen._born(0.05) });
    }
    if (!toneOnly) pen.note('F(ω) = ∫ f(t) dt', cx, by - 0.30 * sc, 0.24 * sc);
  } else if (kind === 'polar-compass') {
    /* 精密极坐标方位测绘盘 */
    const r = 1.06 * sc;
    pen.ring(cx, cy, r, { ...ch, width: w });
    pen.ring(cx, cy, r * 0.62, { ...ch, width: w * 0.8, dash: 14 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const len = i % 3 === 0 ? 0.22 * sc : 0.10 * sc;
      pen.line(cx + Math.cos(a) * (r - len), cy + Math.sin(a) * (r - len), cx + Math.cos(a) * r, cy + Math.sin(a) * r, { ...ch, width: w * 0.9 });
    }
    const bear = 0.68 + hashRand(seed * 7) * 1.8;
    pen.line(cx, cy, cx + Math.cos(bear) * r * 1.25, cy + Math.sin(bear) * r * 1.25, { ...accCh, width: w * 1.15 });
    pen.cross(cx, cy, 0.13 * sc, accCh);
    if (!toneOnly) pen.note('θ = arctan(y/x)', cx, cy - r - 0.26 * sc, 0.24 * sc);
  } else {
    /* gravity-well：引力势阱同心环 + 双曲线弹弓轨迹 */
    for (let k = 1; k <= 4; k++) {
      pen.ring(cx, cy, Math.pow(k / 4, 1.35) * 1.15 * sc, { ...ch, width: w * 0.85, dash: k === 4 ? 18 : 0 });
    }
    pen.arc(cx + 0.85 * sc, cy + 0.65 * sc, 1.12 * sc, Math.PI * 1.22, 0.92, { ...accCh, width: w * 1.2 });
    pen.blob(cx, cy, 0.095 * sc, { ink: toneOnly ? 0 : 0.95, tone: 0.45, born: pen._born(0.05) });
    if (!toneOnly) pen.note('U = −GMm / r', cx, cy - 1.36 * sc, 0.24 * sc);
  }
}

/**
 * 为单个分镜 Cue 生成全套静态线稿、半调底图、书志角标、游动墨团与湮灭对撞计划
 */
export function buildCueVisualPlan(cue, accentRgb, guides=true, clean=false, study=-1) {
  const pen = new InkSketchPen(cue.spread?.start ?? cue.visibleStart, accentRgb);
  const b = cue.layout.bounds;
  const seed = cue.seed || 7;
  const isInterlude = cue.lineIndex < 0;
  const lyricInk = compileLyricInk(cue);
  const quiet=cue.edition==='quiet';
  const poster=cue.edition==='poster';
  const marquee=cue.layout.composition==='marquee';
  const plate=String((cue.spread?.number ?? cue.cueIndex)+1).padStart(2,'0');
  const motif = cue.studyKind || DIAGRAM_KINDS[Math.abs(seed*3+1)%DIAGRAM_KINDS.length];

  // Read the phrase as a time rule, not a decorative waveform. Marks
  // correspond to real onsets; the cursor stays on the same scale through
  // repeated staccato cues, including after a backward seek.
  if (cue.edition === 'score' || cue.spread?.staccato) {
    const glyphs = cue.layout.glyphs;
    const first = glyphs[0]?.start ?? cue.startSec;
    const last = Math.max(first + .12, glyphs.at(-1)?.end ?? cue.endSec);
    const start = b.minX + .09, width = b.w - .18;
    const y = cue.spread ? b.minY - .08 : b.minY + .3;
    pen.line(start, y, start + width, y, {width:.011, ink:.67, tone:.13, born:-100});
    if (guides) {
      let prev = -Infinity;
      for (const g of glyphs) {
        const x = start + width * clamp((g.start - first) / (last - first), 0, 1);
        if (x - prev < .09) continue;
        const tick = g.isEmotion ? .15 : .075;
        pen.line(x, y - tick, x, y + tick, {width:.011, ink:.82, born:-100});
        prev = x;
      }
      pen.line(start + width, y - .1, start + width, y + .1, {width:.012, born:-100});
    }
    return {staticShapes: pen.shapes, notes: [], orbiters: [], ambientBlobs: [], collisions: [], lyricInk,
      rule: {first, last, start, width, y}};
  }

  // A lens, film gate or fan already occupies the outer margins: only
  // print a registration dash and a small folio label on the inner paper.
  if (clean) {
    if (isInterlude && study >= 0) {
      const k = DIAGRAM_KINDS[(Math.abs(seed) + study * 3) % DIAGRAM_KINDS.length];
      drawScientificDiagram(pen, k, 0, .12, 1.31, 'ink', seed + study * 19);
      if (guides) {
        for (const side of [-1, 1]) {
          pen.cross(side * 3.45, 0, .16, {born:-100});
          pen.line(side * 3.05, 0, side * 2.03, 0, {width:.015, dash:16, born:-100});
        }
      }
    } else if (guides) {
      const x = isInterlude ? -2.4 : b.minX;
      const y = isInterlude ? .98 : b.maxY + .18;
      pen.line(x, y, x + .34, y, {width:.014, ink:0, accent:1, born:-100});
      pen.note('Nº ' + plate, x + .82, y, .17, {born:-100});
    }
    const {blobs, collisions} = marginInk(cue, true);
    return {staticShapes: pen.shapes, notes: pen.notes, orbiters: [], ambientBlobs: blobs, collisions, lyricInk};
  }

  /* 1. 外科手术级克制半调底纹（仅局部点缀于留白象限，保持 85%+ 纯净底纸，绝不覆盖未唱半调字！） */
  const bgStyle = Math.floor(hashRand(seed * 11) * 4);
  if (cue.print && !cue.spread) {
    if (guides) {
      const hy = b.maxY + .20;
      pen.line(b.minX, hy, b.minX + .34, hy, {width:.014, ink:0, accent:1, born:-100});
      pen.note('FIG. ' + plate, b.minX + .84, hy, .16, {born:-100});
      pen.note(formatTimeMMSS(cue.startSec), b.maxX - .34, hy, .16, {born:-100});
    }
    /* 非占满侧翼的版画页，在对侧留白隅点缀一组极细半调斜带或测绘弧，呼应先锋版画统一语汇 */
    if (cue.print.kind === 1 || poster) {
      const side = seed % 2 === 0 ? 1 : -1;
      pen.ring(b.cx + side * (b.w * 0.5 + 1.05), b.cy + 0.45, 0.92, { width: 0.14, ink: 0, tone: 0.48, accent: 0, born: -100 });
    }
  } else if (poster) {
    const y = b.minY - (marquee ? .24 : .30);
    pen.line(b.minX, y, b.minX + b.w * .26, y, {width:.016, ink:0, accent:1, born:-100});
    if (guides) {
      pen.note('FIG. ' + plate, b.maxX - .40, y, .16, {accent:true, born:-100});
    }
    /* 副歌海报页：斜角半调网点光带 + 远侧精密光学轨道线，绝不压字 */
    const side = seed % 2 === 0 ? 1 : -1;
    pen.line(b.cx + side * (b.w * 0.42), b.minY - 1.35, b.cx + side * (b.w * 0.62 + 1.8), b.maxY + 1.35, {
      width: 0.48, ink: 0, tone: 0.46, accent: 0, born: -100,
    });
  } else if (!isInterlude) {
    if (cue.spread && guides) pen.line(b.minX,b.maxY+.34,b.minX+.42,b.maxY+.34,
      {width:.014,ink:0,accent:1,born:-100});
    if (!cue.print) {
      const side = seed % 2 === 0 ? 1 : -1;
      pen.ring(b.cx + side * (b.w * 0.48 + 1.35), b.cy + 0.3, 1.35, { width: 0.18, ink: 0, tone: 0.44, accent: 0, born: -100 });
    }
  } else if (bgStyle === 0 || bgStyle === 2) {
    const side = seed % 2 === 0 ? 1 : -1;
    pen.line(side * 1.6, -2.5, side * 4.8, 2.3, { width: 0.64, ink: 0, tone: 0.42, accent: 0, born: -100 });
  } else {
    for (let gx = -4.2; gx <= 4.2; gx += 2.8) {
      pen.line(gx, -2.2, gx, 2.2, { width: 0.009, ink: 0, tone: 0.28, accent: 0, born: -100 });
    }
  }

  /* 2. 周边锐利精密的原创物理/光学/声学手稿线稿（严守正文净空，永不撞字！） */
  if (isInterlude) {
    pen.line(-3.8, 1.72, 3.8, 1.72, { width: 0.008, ink: 0.42, tone: 0.16, born: cue.visibleStart - 0.1 });
    pen.line(-3.8, -1.72, 3.8, -1.72, { width: 0.008, ink: 0.42, tone: 0.16, born: cue.visibleStart - 0.1 });
    if (guides) {
      pen.note(`PLATE ${String(cue.cueIndex + 1).padStart(2, '0')} · ${cue.showTitle ? 'OVERTURE' : 'INTERLUDE'}`, -2.86, 1.94, 0.16, { born: cue.visibleStart - 0.1 });
      pen.note(formatTimeMMSS(cue.startSec), 3.46, 1.94, 0.16, { born: cue.visibleStart - 0.1 });
    }
    if (cue.showTitle) {
      /* 片头曲名页：精密双轨光学干涉圆环 + 两侧对角物理草图微景，克制高雅同时宣告融墨+线稿气质 */
      pen.ring(0, 0, 1.56, { width: 0.008, dash: 0, ink: 0.30, tone: 0.20, born: cue.visibleStart - 0.1 });
      pen.ring(0, 0, 1.44, { width: 0.007, dash: 28, ink: 0.26, tone: 0.18, born: cue.visibleStart - 0.1 });
      pen.line(-3.8, 0, -2.18, 0, { width: 0.008, ink: 0.36, tone: 0.12, born: cue.visibleStart - 0.1 });
      pen.line(2.18, 0, 3.8, 0, { width: 0.008, ink: 0.36, tone: 0.12, born: cue.visibleStart - 0.1 });
      pen.line(-0.24, -1.48, 0.24, -1.48, { width: 0.016, ink: 0, accent: 0.94, born: cue.visibleStart - 0.1 });
      const kA = DIAGRAM_KINDS[Math.abs(seed) % DIAGRAM_KINDS.length];
      const kB = DIAGRAM_KINDS[(Math.abs(seed) + 4) % DIAGRAM_KINDS.length];
      drawScientificDiagram(pen, kA, -2.75, 0.92, 0.42, 'tone', seed + 11);
      drawScientificDiagram(pen, kB, 2.75, -0.88, 0.42, 'tone', seed + 29);
    } else {
      pen.line(0, -1.58, 0, 1.58, { width: 0.008, ink: 0.38, tone: 0.12, dash: 9, born: cue.visibleStart - 0.1 });
      const page = cue.cueIndex % 3;
      const slots = [
        [[-2.05, .04, .96], [2.05, .98, .48], [2.05, -.88, .48]],
        [[-2.05, .08, 1.02], [2.05, .08, 1.02]],
        [[-2.10, .92, .50], [2.10, .92, .50], [-2.10, -.88, .48], [2.10, -.88, .48]],
      ][page];
      for (let i = 0; i < slots.length; i++) {
        const k = DIAGRAM_KINDS[(Math.abs(seed) + i * 3) % DIAGRAM_KINDS.length];
        drawScientificDiagram(pen, k, slots[i][0], slots[i][1], slots[i][2], 'ink', seed + i * 19);
      }
    }
  } else if (cue.spread) {
    if (!cue.print) drawScientificDiagram(pen,motif,b.maxX-1.35,b.maxY+.68,.44,'ink',seed);
    if (guides) {
      pen.note('PL. '+plate,b.minX+.84,b.maxY+.34,.16,{born:-100});
      pen.note(formatTimeMMSS(cue.spread.start),b.maxX-.34,b.maxY+.34,.16,{born:-100});
    }
    if (guides) {
      for (const side of (cue.print ? [-1] : [-1,1])) {
        pen.line(side*(b.w*.5+.10),b.minY-.38,side*b.w*.34,b.minY-.38,{width:.008,born:-100});
      }
    }
  } else if (cue.print) {
    /* 侧边已有完整半调版画，仅在对侧远角留极轻量几何十字基准线 */
    const freeSide = [3, 5, 7].includes(cue.print.kind) ? -1 : 1;
    if (cue.print.kind !== 1) {
      drawScientificDiagram(pen, motif, b.cx + freeSide * (b.w * 0.44), b.minY - 0.88, 0.34, 'tone', seed + 17);
    }
  } else if (quiet || poster) {
    const diagX = poster ? (seed % 2 === 0 ? b.maxX + 0.95 : b.minX - 0.95) : 0;
    const diagY = poster ? b.cy + 0.15 : b.maxY + 0.86;
    drawScientificDiagram(pen, motif, diagX, diagY, poster ? 0.52 : 0.42, 'ink', seed);
  } else {
    /* 歌词页：宽横句（英文等 b.w > 5.0）落于上下角隅避让正文，窄句/竖排落于左右翼留白（永不撞字！） */
    const kRight = motif;
    const kLeft = DIAGRAM_KINDS[(Math.abs(seed * 3 + 1) + 4) % DIAGRAM_KINDS.length];
    if (b.w > 5.0) {
      const topY = b.maxY + 1.05;
      const botY = b.minY - 0.98;
      drawScientificDiagram(pen, kRight, b.cx + b.w * 0.34, topY, 0.52, 'ink', seed + 31);
      drawScientificDiagram(pen, kLeft, b.cx - b.w * 0.34, botY, 0.50, 'ink', seed + 67);
    } else {
      const sideX = b.w * 0.5 + 1.72;
      drawScientificDiagram(pen, kRight, b.cx + sideX, 0.28, 0.62, 'ink', seed + 31);
      drawScientificDiagram(pen, kLeft, b.cx - sideX, -0.22, 0.58, 'ink', seed + 67);
    }

    /* 3. 极简书志装帧线、四角十字定位标与页码时间戳（严守正文上下边距） */
    const fx0 = b.minX - 0.55;
    const fx1 = b.maxX + 0.55;
    const fy0 = b.minY - 0.44;
    const fy1 = b.maxY + 0.44;
    if (guides) {
      pen.line(fx0, fy1, fx1, fy1, { width: 0.010, ink: 0.62, tone: 0.16, born: cue.visibleStart - 0.1 });
      pen.line(fx0, fy0, fx1, fy0, { width: 0.010, ink: 0.62, tone: 0.16, born: cue.visibleStart - 0.1 });
      pen.cross(fx0 - 0.10, fy1 + 0.10, 0.08, { width: 0.010, ink: 0.72, tone: 0.18, born: cue.visibleStart - 0.1 });
      pen.cross(fx1 + 0.10, fy0 - 0.10, 0.08, { width: 0.010, ink: 0.72, tone: 0.18, born: cue.visibleStart - 0.1 });
    }

    const cueLabel = `No.${String(cue.cueIndex + 1).padStart(2, '0')} · ${formatTimeMMSS(cue.startSec)}`;
    if (guides) pen.note(cueLabel, fx0 + 0.90, fy1 + 0.22, 0.17, { born: cue.visibleStart - 0.1 });
  }

  const {blobs: ambientBlobs, collisions} = marginInk(cue, false);
  if (isInterlude) {
    /* 间奏页：两隅雕塑级 3 瓣拉丝墨团（严格避让中间公式基线、底线短杠与四角裁切标） */
    const anchors = cue.showTitle
      ? [[-3.18, 0.96, 0.36, false], [3.12, -0.88, 0.34, true]]
      : [[-3.38, -1.24, 0.36, false], [3.32, 1.18, 0.34, true]];
    for (let c = 0; c < anchors.length; c++) {
      const [cx, cy, mainR, isAcc] = anchors[c];
      const dir = cx < 0 ? 1 : -1;
      const vDir = cy < 0 ? 1 : -1;
      const basePhase = hashRand(seed * 71 + c * 17) * Math.PI * 2;
      ambientBlobs.push(
        { bx: cx, by: cy, radius: mainR, driftX: 0.12, driftY: 0.10, freq: 0.68 + c * 0.16, phase: basePhase, isAccent: isAcc },
        { bx: cx + dir * mainR * 1.08, by: cy + vDir * mainR * 0.38, radius: mainR * 0.74, driftX: -0.22 * dir, driftY: -0.14 * vDir, freq: 1.02 + c * 0.18, phase: basePhase + 0.5, isAccent: isAcc },
        { bx: cx - dir * mainR * 0.42, by: cy + vDir * mainR * 0.96, radius: mainR * 0.52, driftX: 0.16 * dir, driftY: -0.18 * vDir, freq: 1.28 + c * 0.14, phase: basePhase + 1.4, isAccent: isAcc },
      );
    }
    if (!cue.showTitle) collisions.push(makeCollisionSpec(cue.startSec + .45, 0, .05, seed + 211));
  }

  return {
    staticShapes: pen.shapes,
    notes: pen.notes,
    orbiters: pen.orbiters,
    ambientBlobs,
    collisions,
    lyricInk,
  };
}

function makeCollisionSpec(hitTime, hx, hy, seed, scale = 1.0) {
  const axis = hashRand(seed * 13) * Math.PI;
  const fragCount = 4 + Math.floor(hashRand(seed * 17) * 2);
  const frags = [];
  for (let i = 0; i < fragCount; i++) {
    const ang = (i / fragCount) * Math.PI * 2 + (hashRand(seed * 23 + i) - 0.5) * 0.35;
    const size = (0.055 + hashRand(seed * 29 + i) * 0.052) * Math.max(0.75, scale);
    const range = (1.05 + hashRand(seed * 31 + i) * 1.05) * scale;
    /* 优雅克制的磁场弧线曲率（杜绝打结乱缠成低面数多边形！） */
    const curvSign = i % 2 === 0 ? 1 : -1;
    const curv = curvSign * (0.11 / Math.max(0.06, size));
    frags.push({ ang, size, range, curv, life: 3.0 + hashRand(seed * 37 + i) * 1.4, isAccent: i % 2 === 0 });
  }
  return { hitTime, hx, hy, axis, frags, seed, scale };
}

/**
 * 将当前帧的所有静态线稿 + 实时游动融球 + 唱字螺旋墨滴 + 气泡室湮灭对撞打包进 GPU Float32Array
 * @returns {number} 写入的实例总数
 */
export function packFrameShapesToBuffer(outBuf, plan, _cue, timeSec, beatKick, accentRgb, particleStage = null) {
  let count = 0;
  const write = (x, y, sx, sy, rot, kind, p1, p2, inkW, toneW, accW, born, r, g, b, a) => {
    if (count >= MAX_SHAPES) return;
    const o = count * SHAPE_STRIDE;
    outBuf[o] = x;
    outBuf[o + 1] = y;
    outBuf[o + 2] = sx;
    outBuf[o + 3] = sy;
    outBuf[o + 4] = rot;
    outBuf[o + 5] = kind;
    outBuf[o + 6] = p1;
    outBuf[o + 7] = p2;
    outBuf[o + 8] = inkW;
    outBuf[o + 9] = toneW;
    outBuf[o + 10] = accW;
    outBuf[o + 11] = born;
    outBuf[o + 12] = r;
    outBuf[o + 13] = g;
    outBuf[o + 14] = b;
    outBuf[o + 15] = a;
    count++;
  };

  const ar = accentRgb[0];
  const ag = accentRgb[1];
  const ab = accentRgb[2];

  /* 1. 静态科学线稿与半调底图 */
  for (let i = 0; i < plan.staticShapes.length; i++) {
    const s = plan.staticShapes[i];
    if (s.born > timeSec + 0.02) continue;
    write(s.x, s.y, s.sx, s.sy, s.rot, s.kind, s.p1, s.p2, s.inkW, s.toneW, s.accW, s.born, s.r, s.g, s.b, s.a);
  }

  const aperture = plan.lyricInk && particleStage?.camera ? inkAperture(particleStage) : null;
  if (aperture && !particleStage.still) {
    writeLyricInk(write, plan.lyricInk, timeSec, beatKick, accentRgb, particleStage, aperture);
  }

  if (plan.rule) {
    const { first, last, start, width, y } = plan.rule;
    const x = width * clamp((timeSec - first) / (last - first), 0, 1);
    if (x > .01) write(start + x / 2, y, x / 2, .018, 0, 2, 0, 0, 0, .3, 1, -100, ar, ag, ab, 1);
    write(start + x, y, .065, .065, 0, 1, .023, 0, 0, .35, 1, -100, ar, ag, ab, 1);
    return count;
  }

  /* 2. 开普勒公转质点 */
  for (let i = 0; i < plan.orbiters.length; i++) {
    const ob = plan.orbiters[i];
    const ang = ob.phase + timeSec * ob.speed;
    const ox = ob.cx + Math.cos(ang) * ob.rx;
    const oy = ob.cy + Math.sin(ang) * ob.ry;
    write(ox, oy, ob.r, ob.r, 0, 0, 1.4, 0.5, ob.isAccent ? 0 : 0.95, 0.35, ob.isAccent ? 0.95 : 0, -100, ar, ag, ab, 1);
  }

  /* 3. 有机游动墨色融球（缓慢呼吸与漂移，同通道靠近跨阈值拉丝粘连、外带倾斜半调网点晕） */
  for (let i = 0; i < plan.ambientBlobs.length; i++) {
    const bl = plan.ambientBlobs[i];
    const x = bl.bx + Math.sin(timeSec * bl.freq + bl.phase) * bl.driftX;
    const y = bl.by + Math.cos(timeSec * bl.freq * 0.85 + bl.phase) * bl.driftY;
    const r = bl.radius * (1 + Math.sin(timeSec * 1.7 + bl.phase) * 0.10 + beatKick * 0.14);
    const alpha = aperture ? aperture(x, y, r * .86) : 1;
    if (alpha < .02) continue;
    if (bl.isAccent) {
      write(x, y, r, r, 0, 0, 1.38, 0.72, 0, 0.58, 0.96, -100, ar, ag, ab, alpha);
    } else {
      write(x, y, r, r, 0, 0, 1.40, 0.70, 0.96, 0.60, 0, -100, ar, ag, ab, alpha);
    }
  }

  // Instrumental collisions are independent of the lyric ink pass.

  /* 5. 气泡室湮灭对撞（双团加速对冲 → 碰撞墨爆 + 冲击波由实墨化半调 + 磁场弯曲螺旋径迹！） */
  for (let ci = 0; ci < plan.collisions.length; ci++) {
    const col = plan.collisions[ci];
    const dt = timeSec - col.hitTime;

    /* 碰撞前 2.0s：两团墨球沿轴线加速逼近，各带 3 颗尾迹微滴 */
    if (dt >= -2.0 && dt < 0) {
      const u = clamp(1 + dt / 2.0, 0, 1); /* 0 → 1 */
      const rem = (1 - u * u * u) * 3.2;
      const ca = Math.cos(col.axis);
      const sa = Math.sin(col.axis);
      for (let side = -1; side <= 1; side += 2) {
        for (let tr = 0; tr < 4; tr++) {
          const dOff = rem + tr * 0.26 * (0.4 + u * 0.6);
          const rr = (0.20 - tr * 0.038) * (0.65 + u * 0.45);
          const px = col.hx + side * ca * dOff;
          const py = col.hy + side * sa * dOff;
          write(px, py, rr, rr, 0, 0, 1.4, 0.55, side > 0 ? 0.95 : 0.2, 0.45, side < 0 ? 0.95 : 0, -100, ar, ag, ab, 1 - tr * 0.18);
        }
      }
    }

    /* 碰撞后 0~4.5s：墨爆核心 + 冲击波环（实墨 → 半调）+ 磁场弯曲螺旋碎片与尾迹珠 */
    if (dt >= 0 && dt <= 4.8) {
      /* 中心爆发墨团 */
      const cSc = col.scale || 1.0;
      if (dt < 1.8) {
        const burstEnv = Math.exp(-dt * 1.9);
        const br = (0.56 * burstEnv + 0.10) * cSc;
        write(col.hx, col.hy, br, br, 0, 0, 1.45, 0.72, 0.95 * burstEnv, 0.68 * burstEnv, 0.85 * burstEnv, -100, ar, ag, ab, burstEnv);
      }

      /* 扩张冲击波环：纤细锐利 0.016 笔触环（绝不糊成厚黑圈） */
      if (dt < 3.0) {
        const reach = col.squash ? .52 * (1 - Math.exp(-dt * 2.5)) : dt * 1.35;
        const ringR = (.18 + reach) * cSc;
        const inkFade = clamp(1 - dt / 1.3, 0, 1);
        const toneFade = clamp(1 - dt / 3.0, 0, 1);
        write(col.hx, col.hy, ringR, ringR, 0, 1, 0.016, 18, 0.88 * inkFade, 0.58 * toneFade, 0.45 * inkFade, -100, ar, ag, ab, toneFade);
      }

      /* 磁场螺旋弯曲径迹：18 段高细分丝滑钢笔弧线 + 末端液态微墨珠（零多边形折角！） */
      for (let fi = 0; fi < col.frags.length; fi++) {
        const f = col.frags[fi];
        if (dt > f.life) continue;
        let prevX = col.hx;
        let prevY = col.hy;
        const lifeFade = clamp(1 - dt / f.life, 0, 1);
        const segTotal = 18;
        for (let seg = 1; seg <= segTotal; seg++) {
          const sampleT = (dt * seg) / segTotal;
          const travelled = f.range * (1 - Math.exp(-sampleT * 1.10));
          const a = f.ang + f.curv * sampleT * (col.squash ? 1.22 : .72);
          const px = col.hx + Math.cos(a) * travelled;
          const py = col.hy + Math.sin(a) * travelled * (col.squash || 1);
          const dx = px - prevX;
          const dy = py - prevY;
          const segLen = Math.hypot(dx, dy);
          if (segLen > 0.008) {
            write(
              (prevX + px) * 0.5, (prevY + py) * 0.5, segLen * 0.56, 0.012,
              Math.atan2(dy, dx), 2, 0, 0,
              f.isAccent ? 0 : 0.86, 0.14, f.isAccent ? 0.90 : 0, -100, ar, ag, ab, lifeFade,
            );
          }
          if (seg === segTotal || seg === 12) {
            const pr = f.size * (seg === segTotal ? 1.05 : 0.55);
            write(px, py, pr, pr, 0, 0, 1.38, 0.45, f.isAccent ? 0 : 0.92, 0.30, f.isAccent ? 0.95 : 0, -100, ar, ag, ab, lifeFade);
          }
          prevX = px;
          prevY = py;
        }
      }
    }
  }

  return count;
}
