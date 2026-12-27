/**
 * LetterpressVisualizer.js
 * 「活字 Letterpress」歌词视觉 v3：可移动的铅字（活板）如何变成一页印品。
 *
 * 叙事（v3 起强化到肉眼可辨）：
 *   字盘里的**反字铅字** → 唱到哪个字，那枚字模在字盘里落印（翻转 + 压印）
 *   → 版面（色纸）上对应的字被压上墨 → 整句唱完，纸页翻过，下一句继续排版。
 *
 * 关键实现约定：
 * - 巨物（hero 词）**随每一行**更换（取该行最重的词），不再一段不变
 * - 版心逐字吃真实时间轴：优先 line.words（yrcParser 产出的词元 start/end），
 *   无数据才按行区间均分
 * - 每帧只切换 class，**绝不重建 innerHTML**（重建会打断过渡、逐帧掉帧）
 * - 纸页切换用 A/B 双张交叉淡入淡出，中间没有空白瞬间
 */
import { VisualizerBase } from './VisualizerBase.js';
import { buildSceneGroups } from '../lyricSceneGrouper.js';

/* 段落 kind → 纸色变体数组（同 kind 内按段序轮换，告别单调单色） */
const PAPER_BY_KIND = {
  chorus: [
    { cls: 'lp-paper-bright',  ink: 'dark' },
    { cls: 'lp-paper-bright2', ink: 'dark' },
    { cls: 'lp-paper-bright3', ink: 'dark' },
  ],
  lift: [
    { cls: 'lp-paper-bright3', ink: 'dark' },
    { cls: 'lp-paper-bright',  ink: 'dark' },
  ],
  verse: [
    { cls: 'lp-paper-neutral',  ink: 'light' },
    { cls: 'lp-paper-neutral2', ink: 'light' },
    { cls: 'lp-paper-neutral3', ink: 'light' },
    { cls: 'lp-paper-neutral4', ink: 'light' },
  ],
  break: [
    { cls: 'lp-paper-dark',  ink: 'light' },
    { cls: 'lp-paper-dark2', ink: 'light' },
  ],
  breath: [
    { cls: 'lp-paper-dark2', ink: 'light' },
    { cls: 'lp-paper-dark3', ink: 'light' },
  ],
  outro: [
    { cls: 'lp-paper-dark3', ink: 'light' },
  ],
};

/* 版式池：30 款，按段序确定性轮换（gi % 30）。
   设计语言（上游参考项目）：非对称、大留白、电影宽幅一族、角落极端构图、
   少量 ±1.6° 斜置（rotate 走独立属性，不与入场 transform 冲突）。
   巨物锚点在九宫格六位（tl/tr/ml/mr/bl/br）间随版式轮换。 */
const LAYOUTS = [
  { cls: 'lp-layout-duo',        giantAnchor: 'tr' },
  { cls: 'lp-layout-poster',     giantAnchor: 'bl' },
  { cls: 'lp-layout-note',       giantAnchor: 'tr' },
  { cls: 'lp-layout-banner',     giantAnchor: 'br' },
  { cls: 'lp-layout-banner-high', giantAnchor: 'tl' },
  { cls: 'lp-layout-banner-low',  giantAnchor: 'bl' },
  { cls: 'lp-layout-ribbon',      giantAnchor: 'tr' },
  { cls: 'lp-layout-strip',       giantAnchor: 'bl' },
  { cls: 'lp-layout-poster-wide', giantAnchor: 'br' },
  { cls: 'lp-layout-poster-right', giantAnchor: 'bl' },
  { cls: 'lp-layout-canvas',      giantAnchor: 'ml' },
  { cls: 'lp-layout-note-left',   giantAnchor: 'br' },
  { cls: 'lp-layout-card',        giantAnchor: 'tr' },
  { cls: 'lp-layout-ticket',      giantAnchor: 'bl' },
  { cls: 'lp-layout-pillar-left', giantAnchor: 'br' },
  { cls: 'lp-layout-pillar-right', giantAnchor: 'bl' },
  { cls: 'lp-layout-pillar-center', giantAnchor: 'mr' },
  { cls: 'lp-layout-cinema-scope', giantAnchor: 'tl' },
  { cls: 'lp-layout-cinema-upper', giantAnchor: 'bl' },
  { cls: 'lp-layout-cinema-lower', giantAnchor: 'tl' },
  { cls: 'lp-layout-tilt-l',      giantAnchor: 'br' },
  { cls: 'lp-layout-tilt-r',      giantAnchor: 'bl' },
  { cls: 'lp-layout-tilt-poster', giantAnchor: 'tr' },
  { cls: 'lp-layout-corner-tl',   giantAnchor: 'br' },
  { cls: 'lp-layout-corner-tr',   giantAnchor: 'bl' },
  { cls: 'lp-layout-corner-bl',   giantAnchor: 'tr' },
  { cls: 'lp-layout-corner-br',   giantAnchor: 'tl' },
  { cls: 'lp-layout-offset-band', giantAnchor: 'tr' },
  { cls: 'lp-layout-half-l',      giantAnchor: 'br' },
  { cls: 'lp-layout-half-r',      giantAnchor: 'bl' },
];

const LAYOUT_BY_CLS = new Map(LAYOUTS.map((l) => [l.cls, l]));

/* 乐段-语义版式族：告别盲目 gi % 30 轮盘，按对仗镜像 / 副歌海报 / 蓄力升腾 / 密句长条 / 桥段留白编排 */
const LP_MIRROR_PAIRS = [
  ['lp-layout-half-l', 'lp-layout-half-r'],
  ['lp-layout-pillar-left', 'lp-layout-pillar-right'],
  ['lp-layout-tilt-l', 'lp-layout-tilt-r'],
  ['lp-layout-corner-tl', 'lp-layout-corner-br'],
  ['lp-layout-corner-tr', 'lp-layout-corner-bl'],
];
const LP_CHORUS_POOL = ['lp-layout-poster', 'lp-layout-poster-wide', 'lp-layout-cinema-scope', 'lp-layout-banner', 'lp-layout-tilt-poster'];
const LP_PRECHORUS_POOL = ['lp-layout-cinema-upper', 'lp-layout-banner-high', 'lp-layout-offset-band', 'lp-layout-pillar-center'];
const LP_BRIDGE_POOL = ['lp-layout-note', 'lp-layout-note-left', 'lp-layout-corner-tl', 'lp-layout-corner-br', 'lp-layout-card'];
const LP_DENSE_POOL = ['lp-layout-ribbon', 'lp-layout-strip', 'lp-layout-banner-low', 'lp-layout-cinema-lower'];
const LP_VERSE_POOL = ['lp-layout-duo', 'lp-layout-card', 'lp-layout-ticket', 'lp-layout-canvas', 'lp-layout-poster-right'];

function pickLetterpressLayout(cue, fallbackGi, roleOverride) {
  if (cue) {
    if ((cue.phraseRelation === 'parallel' || cue.phraseRelation === 'echo') && cue.pairGroupId >= 0) {
      const pair = LP_MIRROR_PAIRS[cue.pairGroupId % LP_MIRROR_PAIRS.length];
      const cls = pair[cue.pairSlot === 1 ? 1 : 0];
      const found = LAYOUT_BY_CLS.get(cls);
      if (found) return found;
    }
    const role = roleOverride || cue.sectionRole || 'verse';
    let pool = LP_VERSE_POOL;
    let seed = cue.sectionId;
    if (role === 'chorus' || cue.motionVector === 'expand') {
      pool = LP_CHORUS_POOL;
      seed = cue.sectionId + fallbackGi;
    } else if (role === 'prechorus' || cue.motionVector === 'rise') {
      pool = LP_PRECHORUS_POOL;
      seed = cue.sectionId + fallbackGi;
    } else if (role === 'bridge' || role === 'outro' || cue.motionVector === 'still') {
      pool = LP_BRIDGE_POOL;
      seed = cue.sectionId;
    } else if (cue.density === 'dense') {
      pool = LP_DENSE_POOL;
      seed = fallbackGi;
    }
    const cls = pool[Math.abs(seed) % pool.length];
    const found = LAYOUT_BY_CLS.get(cls);
    if (found) return found;
  }
  return LAYOUTS[fallbackGi % LAYOUTS.length];
}

const isCjkCh = (ch) => /[\u2e80-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(ch);

/* 单元切分：CJK 每字一单元，拉丁整词一单元，空格独立（保词距，上游 §8.5） */
function splitUnits(text) {
  const out = [];
  let buf = '';
  const flush = () => { if (buf) { out.push({ t: buf, w: buf.length }); buf = ''; } };
  for (const ch of String(text || '')) {
    if (isCjkCh(ch)) { flush(); out.push({ t: ch, w: 1 }); }
    else if (ch === ' ') { flush(); out.push({ t: ' ', w: 0.35 }); }
    else buf += ch;
  }
  flush();
  return out;
}

/* 把一行拆成「上墨单元」：优先真实词元时间（line.words），无则按区间均分 */
function buildUnits(line) {
  const text = String(line.original || line.text || '').trim();
  const lineStart = line.start !== undefined ? line.start : line.time || 0;
  const lineEnd = line.end !== undefined ? line.end : lineStart + (line.duration || 5000);
  const units = [];
  const words = Array.isArray(line.words) ? line.words.filter(w => w && w.text) : [];
  const pushSplit = (str, ws, we) => {
    const subs = splitUnits(str);
    const tw = subs.reduce((s, x) => s + x.w, 0) || 1;
    let acc = 0;
    for (const su of subs) {
      const s0 = ws + (we - ws) * (acc / tw);
      const s1 = ws + (we - ws) * ((acc + su.w) / tw);
      acc += su.w;
      units.push({ t: su.t, s: s0, e: s1 });
    }
  };
  if (words.length) {
    /* ★ 词间空格修复：部分源（网易 YRC 三参排布、预览合成词元）的词元文本
       不携带空格，直接拼接会吃掉单词间距（预览实测踩坑）。
       以原文为基准推进游标对齐：词元之间被吞掉的空白补成空格单元；
       词元自带的前后空白一律剥离，空格只由 gap 统一供给（避免双空格）。 */
    let cursor = 0;
    let prevEnd = -1;
    for (const w of words) {
      const raw = String(w.text);
      const wtxt = raw.trim();
      const ws = typeof w.start === 'number' ? w.start : lineStart;
      const we = typeof w.end === 'number' ? w.end : ws + 200;
      if (wtxt && cursor < text.length) {
        const idx = text.indexOf(wtxt, cursor);
        if (idx >= 0) {
          const gap = text.slice(cursor, idx);
          if (gap && !/\S/.test(gap) && prevEnd >= 0 && units.length) {
            const gs = Math.min(prevEnd, ws);
            const ge = Math.max(prevEnd, ws);
            units.push({ t: ' ', s: gs, e: Math.max(ge, gs + 60) });
          }
          cursor = idx + wtxt.length;
        }
        /* idx<0：词元与原文对不上（元数据清洗差异），游标不动、不补空格——兜底安全 */
      }
      if (wtxt) pushSplit(wtxt, ws, Math.max(we, ws + 1));
      prevEnd = Math.max(we, ws + 1);
    }
  } else {
    pushSplit(text, lineStart, lineEnd);
  }
  /* 单调性兜底（无零长区间：60ms ≈ 2 帧，1ms 在 timeupdate 频率下来不及上墨） */
  for (let i = 0; i < units.length; i++) {
    if (units[i].e <= units[i].s) units[i].e = units[i].s + 60;
    if (i > 0 && units[i].s < units[i - 1].e) units[i].s = units[i - 1].e;
  }
  return units;
}

/* 一行里的 hero 词：优先 AI 情感词与 MusicalDirector 语义锚词，其次最长 CJK 片段或拉丁词 */
function heroOfLine(line, aiData, cue = null) {
  const text = String(line.original || line.text || '').trim();
  const emoWords = (aiData && Array.isArray(aiData.emotion_words))
    ? aiData.emotion_words.map(w => (typeof w === 'string' ? w : (w && w.word) || '')).filter(Boolean)
    : [];
  for (const w of emoWords) {
    if (w.length >= 2 && text.includes(w)) {
      /* CJK 词可截 4 字；拉丁词绝不腰斩（"story" 截成 "stor" 的教训） */
      return isCjkCh(w[0]) ? w.slice(0, 4) : w;
    }
  }
  if (cue && cue.focalWord && text.includes(cue.focalWord)) {
    return isCjkCh(cue.focalWord[0]) ? cue.focalWord.slice(0, 4) : cue.focalWord;
  }
  let best = '';
  for (const seg of text.split(/\s+/)) {
    const cjk = Array.from(seg).filter(isCjkCh).join('');
    if (cjk.length > best.length) best = cjk;
  }
  if (best) return best.slice(0, 4);
  /* ★ 纯拉丁行（英文歌等）：保留完整单词（不再硬截 6 字符把 "waiting" 腰斩成 "waitin"），
     slot._giant 已有自适应字号收敛保证绝不溢出。 */
  let bestWord = '';
  for (const seg of text.split(/\s+/)) {
    const w = seg.replace(/[^\p{L}\p{N}]/gu, '');
    if (w.length > bestWord.length && w.length <= 12) bestWord = w;
  }
  if (!bestWord) {
    for (const seg of text.split(/\s+/)) {
      const w = seg.replace(/[^\p{L}\p{N}]/gu, '');
      if (w.length > bestWord.length) bestWord = w;
    }
  }
  return bestWord;
}

export class LetterpressVisualizer extends VisualizerBase {
  constructor(container, options = {}) {
    super(container, options);
    this.sections = [];
    this.lineSection = [];
    this.currentPage = -1;
    this.activeSlot = 0;
    this.charEls = [];
    this.giantChars = [];
    this._curLine = null;
    this._caseW = 0;
    this._caseH = 0;
    this._ro = null;
    this._resizeTimer = 0;
    this._onWinResize = null;
  }

  getModeId() { return 'letterpress'; }

  /* 字号：外观面板的滑杆是乘数（0.5~2.0x）；若历史数据是 px（≥8）则按基准 56 归一 */
  onApplySettings(settings = {}) {
    const fs = parseFloat(settings.fontSize);
    if (fs > 0 && this.viewContainer) {
      const scale = fs >= 8 ? fs / 56 : fs;
      this.viewContainer.style.setProperty('--lp-font-scale', scale.toFixed(3));
    }
    /* 翻译开关：默认开（undefined 视为显示，与其它模式一致） */
    this.showTranslation = settings.showTranslation !== false;
  }

  onInit() {
    this.viewContainer.classList.add('lp-stage');
    this._ensurePaperGrain();
    /* A/B 双张纸页：交叉淡入淡出，换段时中间不留空白
       ★ v4：纸页之下铺一面「字盘」——本曲用到的字全部铸成反字铅字排满舞台，
         唱到哪个字，字盘里对应的那枚就被「拣出」亮起（活字叙事的第一幕） */
    this.viewContainer.innerHTML = `
      <div class="lp-case" aria-hidden="true"><canvas class="lp-case-canvas"></canvas></div>
      <div class="lp-paper lp-paper-a"></div>
      <div class="lp-paper lp-paper-b"></div>`;
    this._caseEl = this.viewContainer.querySelector('.lp-case');
    this._caseCanvas = this.viewContainer.querySelector('.lp-case-canvas');
    this._caseCtx = this._caseCanvas ? this._caseCanvas.getContext('2d') : null;
    this._caseBaseCanvas = null;
    this._caseCells = [];
    this._activePicks = new Map();
    this._caseDirtyCells = [];
    this._caseFont = '';
    this._caseMap = new Map();
    this.slots = [
      this.viewContainer.querySelector('.lp-paper-a'),
      this.viewContainer.querySelector('.lp-paper-b'),
    ];
    this.buildSlot(this.slots[0]);
    this.buildSlot(this.slots[1]);
    this.slots[0].classList.add('is-active');
    /* ★ 隐藏测量层：预计算下一页 fit 字号用——绝不写纸槽（写槽与挂起激活/自愈
       竞态，会把下一页内容写进当前可见画面）。visibility:hidden + 独立定位。 */
    const mea = document.createElement('div');
    mea.className = 'lp-paper lp-mea';
    this.viewContainer.appendChild(mea);
    this._meaEl = mea;
    this._preFit = null;
    /* ★ 字体加载完成 → 立刻重算适配（FOUT 根治）：自定义字体异步加载，
       首行先用回退字体排版，真字体到达后重新折行——版心居中布局会"突然上跳"，
       且用回退字体量出的尺寸对宽字体必然偏小（溢出纸页）。
       监听 loadingdone + fonts.ready，对当前纸页重跑 fitBody。 */
    this._refit = () => {
      if (this._destroyed) return;
      const slot = this.slots[this.activeSlot];
      if (slot) this.fitBody(slot);
    };
    document.fonts?.addEventListener?.('loadingdone', this._refit);
    /* 字体已就绪时不再重复执行一次 20ms 全量 fitBody 二分测量 */
    if (document.fonts && document.fonts.status !== 'loaded') {
      document.fonts.ready?.then(this._refit);
    }

    /* ★ 2026-11-19：监听舞台尺寸变化（窗口缩放/最大化/还原），重算背景铅字字盘矩阵与版心适配 */
    const scheduleResize = () => {
      if (this._resizeTimer) clearTimeout(this._resizeTimer);
      this._resizeTimer = setTimeout(() => {
        this._resizeTimer = 0;
        this.handleResize();
      }, 90);
    };
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const cr = entry.contentRect;
          if (cr && cr.width >= 40 && cr.height >= 40) {
            scheduleResize();
            break;
          }
        }
      });
      this._ro.observe(this.viewContainer);
    }
    this._onWinResize = () => scheduleResize();
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this._onWinResize);
    }
  }

  /* 预烘焙一次 SVG feTurbulence 棉纸细颗粒为 140×140 静态 PNG（视觉像素 100% 一致，零实时 SVG 滤镜开销） */
  _ensurePaperGrain() {
    if (!this.viewContainer || typeof document === 'undefined') return;
    if (!LetterpressVisualizer._grainDataUrl && !LetterpressVisualizer._grainLoading) {
      LetterpressVisualizer._grainLoading = true;
      const svg = "<svg xmlns='http://www.w3.org/2000/svg' width='140' height='140'><filter id='p'><feTurbulence type='fractalNoise' baseFrequency='0.82' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' opacity='0.11' filter='url(%23p)'/></svg>";
      const img = new Image();
      img.onload = () => {
        try {
          const cv = document.createElement('canvas');
          cv.width = 140;
          cv.height = 140;
          cv.getContext('2d').drawImage(img, 0, 0);
          LetterpressVisualizer._grainDataUrl = `url("${cv.toDataURL('image/png')}")`;
          if (this.viewContainer && this.viewContainer.isConnected) {
            this.viewContainer.style.setProperty('--lp-grain-url', LetterpressVisualizer._grainDataUrl);
          }
        } catch (_e) { /* 降级保留默认 SVG 背景 */ }
      };
      img.onerror = () => { LetterpressVisualizer._grainLoading = false; };
      img.src = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
    } else if (LetterpressVisualizer._grainDataUrl) {
      this.viewContainer.style.setProperty('--lp-grain-url', LetterpressVisualizer._grainDataUrl);
    }
  }

  /* 每张纸页内部结构（一次建好，后续只改内容与 class） */
  buildSlot(slot) {
    slot.innerHTML = `
      <div class="lp-specks" aria-hidden="true"></div>
      <div class="lp-marks" aria-hidden="true">
        <i class="lp-reg lp-reg-tl"></i><i class="lp-reg lp-reg-tr"></i>
        <i class="lp-reg lp-reg-bl"></i><i class="lp-reg lp-reg-br"></i>
      </div>
      <div class="lp-folio" aria-hidden="true"><span class="lp-folio-no"></span><span class="lp-folio-kind"></span></div>
      <div class="lp-colorbar" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      <div class="lp-seal" aria-hidden="true"></div>
      <div class="lp-giant"></div>
      <div class="lp-roller"></div>
      <div class="lp-body">
        <div class="lp-main"></div>
        <div class="lp-trans"></div>
      </div>`;
    slot._giant = slot.querySelector('.lp-giant');
    slot._roller = slot.querySelector('.lp-roller');
    slot._main = slot.querySelector('.lp-main');
    slot._trans = slot.querySelector('.lp-trans');
    slot._specks = slot.querySelector('.lp-specks');
    slot._folioNo = slot.querySelector('.lp-folio-no');
    slot._folioKind = slot.querySelector('.lp-folio-kind');
    slot._seal = slot.querySelector('.lp-seal');
  }

  /* 纸面印刷附件：页码 / 段落标签 / 钤印 / 墨点（按段序确定性生成，换页才刷新） */
  decorateSlot(slot, sec, line) {
    if (!slot || !slot._folioNo) return;
    const KIND_LABEL = { chorus: 'CHORUS', lift: 'PRE-CHORUS', verse: 'VERSE', break: 'INTERLUDE', breath: 'BREATH', outro: 'CODA' };
    slot._folioNo.textContent = 'No.' + String(sec.gi + 1).padStart(2, '0');
    slot._folioKind.textContent = KIND_LABEL[sec.kind] || 'VERSE';
    const hero = heroOfLine(line, this.aiData) || String(line.original || line.text || '').trim();
    slot._seal.textContent = Array.from(hero)[0] || '';
    /* 墨点：漏墨/飞白的小斑点，6~11 个，位置由 gi 决定 */
    let s = (sec.gi + 1) * 2654435761 >>> 0;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 0xffffffff; };
    const n = 6 + Math.floor(rnd() * 6);
    let html = '';
    for (let i = 0; i < n; i++) {
      const size = (rnd() < 0.8 ? 2 + rnd() * 4 : 8 + rnd() * 10).toFixed(1);
      html += `<i style="left:${(rnd() * 96 + 2).toFixed(1)}%;top:${(rnd() * 94 + 3).toFixed(1)}%;width:${size}px;height:${size}px;opacity:${(0.10 + rnd() * 0.22).toFixed(2)}"></i>`;
    }
    slot._specks.innerHTML = html;
  }

  /* 字盘：本曲去重后的字铸成反字铅字，预烘焙至单层 Canvas2D（像素 100% 等价，消除 420 个 DOM 节点与 7600+ 动画失效） */
  buildCase(optW, optH) {
    const el = this._caseEl;
    const cv = this._caseCanvas;
    const ctx = this._caseCtx;
    if (!el || !cv || !ctx || !this.viewContainer) return;
    const w = (optW && optW >= 40) ? optW : (this.viewContainer.clientWidth || 1280);
    const h = (optH && optH >= 40) ? optH : (this.viewContainer.clientHeight || 720);
    if (w < 40 || h < 40) return;
    this._caseW = w;
    this._caseH = h;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this._caseDpr = dpr;
    const pw = Math.max(1, Math.round((w + 4) * dpr));
    const ph = Math.max(1, Math.round((h + 4) * dpr));
    cv.width = pw;
    cv.height = ph;
    cv.style.width = `${w + 4}px`;
    cv.style.height = `${h + 4}px`;

    this._caseMap = new Map();
    this._caseCells = [];
    this._activePicks = new Map();
    this._caseDirtyCells = [];
    const seen = new Set();
    const chars = [];
    for (const ln of (this.lines || [])) {
      for (const ch of String(ln.original || ln.text || '')) {
        if (!/[\p{L}\p{N}]/u.test(ch) || seen.has(ch)) continue;
        seen.add(ch);
        chars.push(ch);
        if (chars.length >= 400) break;
      }
      if (chars.length >= 400) break;
    }
    if (!chars.length) chars.push(...'LETTERPRESS'.split(''));

    const targetCell = Math.max(46, Math.min(72, Math.min(w * 0.052, h * 0.088)));
    const cols = Math.max(4, Math.round(w / targetCell));
    const rows = Math.max(4, Math.round(h / targetCell));
    const effCell = Math.min(w / cols, h / rows);
    const cellW = (w + 4) / cols;
    const cellH = (h + 4) / rows;
    const total = Math.min(cols * rows, 420);
    let seed = (chars.length * 2654435761 ^ (cols * 40503) ^ (rows * 12289)) >>> 0;
    for (let k = 0; k < Math.min(chars.length, 24); k++) {
      seed = (Math.imul(seed ^ (chars[k].codePointAt(0) || 1), 1664525) + 1013904223) >>> 0;
    }
    const nextRnd = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const makeShuffledBag = () => {
      const bag = chars.slice();
      for (let k = bag.length - 1; k > 0; k--) {
        const j = Math.floor(nextRnd() * (k + 1));
        const tmp = bag[k];
        bag[k] = bag[j];
        bag[j] = tmp;
      }
      return bag;
    };
    let bag = makeShuffledBag();
    let bagPos = 0;
    const placed = new Array(total);
    const fontFamily = (typeof getComputedStyle === 'function' ? getComputedStyle(this.viewContainer).fontFamily : '')
      || '"PingFang SC", "Microsoft YaHei", sans-serif';
    const fontPx = effCell * 0.52;
    this._caseFont = `900 ${fontPx.toFixed(1)}px ${fontFamily}`;

    const base = document.createElement('canvas');
    base.width = pw;
    base.height = ph;
    const bctx = base.getContext('2d');
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    bctx.fillStyle = '#0a0a0b';
    bctx.fillRect(0, 0, w + 4, h + 4);
    bctx.font = this._caseFont;
    bctx.textAlign = 'center';
    bctx.textBaseline = 'middle';
    ctx.font = this._caseFont;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    this._pickSpriteCache = new Map();

    for (let i = 0; i < total; i++) {
      if (bagPos >= bag.length) {
        bag = makeShuffledBag();
        bagPos = 0;
      }
      const col = i % cols;
      const row = (i / cols) | 0;
      const leftCh = col > 0 ? placed[i - 1] : '';
      const upCh = i >= cols ? placed[i - cols] : '';
      const upLeftCh = (i >= cols && col > 0) ? placed[i - cols - 1] : '';
      const upRightCh = (i >= cols && col < cols - 1) ? placed[i - cols + 1] : '';
      let pick = bagPos;
      if (chars.length >= 5) {
        for (let probe = bagPos; probe < Math.min(bag.length, bagPos + 12); probe++) {
          const cand = bag[probe];
          if (cand !== leftCh && cand !== upCh && cand !== upLeftCh && cand !== upRightCh) {
            pick = probe;
            break;
          }
        }
        if (pick !== bagPos) {
          const tmp = bag[bagPos];
          bag[bagPos] = bag[pick];
          bag[pick] = tmp;
        }
      }
      const ch = bag[bagPos++];
      placed[i] = ch;
      const x = col * cellW;
      const y = row * cellH;
      const cell = { ch, x, y, w: cellW, h: cellH };
      this._caseCells.push(cell);
      let list = this._caseMap.get(ch);
      if (!list) { list = []; this._caseMap.set(ch, list); }
      list.push(i);

      // 金属铅字底面（160deg #1b1b1f -> #141417 + 1px 暗缝 + 内高光 + 反字浮雕）
      const grd = bctx.createLinearGradient(x, y, x + cellW * 0.36, y + cellH);
      grd.addColorStop(0, '#1b1b1f');
      grd.addColorStop(1, '#141417');
      bctx.fillStyle = grd;
      bctx.fillRect(x, y, cellW - 1, cellH - 1);
      bctx.fillStyle = 'rgba(255,255,255,0.035)';
      bctx.fillRect(x, y, cellW - 1, 1);
      bctx.fillRect(x, y, 1, cellH - 1);

      const cx = x + (cellW - 1) * 0.5;
      const cy = y + (cellH - 1) * 0.5;
      bctx.save();
      bctx.translate(cx, cy);
      bctx.scale(-1, 1);
      bctx.fillStyle = 'rgba(255,255,255,0.06)';
      bctx.fillText(ch, 0, -1);
      bctx.fillStyle = 'rgba(0,0,0,0.8)';
      bctx.fillText(ch, 0, 1);
      bctx.fillStyle = '#34343a';
      bctx.fillText(ch, 0, 0);
      bctx.restore();
    }
    this._caseBaseCanvas = base;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pw, ph);
    ctx.drawImage(base, 0, 0);
  }

  _drawCasePicks(nowMs) {
    const ctx = this._caseCtx;
    const base = this._caseBaseCanvas;
    if (!ctx || !base) return;
    if (!this._activePicks.size && !this._caseDirtyCells.length) return;
    const dpr = this._caseDpr || 1;
    const cells = this._caseCells;
    const dirty = this._caseDirtyCells;
    // 先把上一帧高亮过的格子还原成静态底图（含上方抬升 14% 的外扩区域）
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (let k = 0; k < dirty.length; k++) {
      const c = cells[dirty[k]];
      if (!c) continue;
      const pad = Math.ceil(Math.max(14, c.h * 0.24) * dpr) + 2;
      const sx = Math.max(0, Math.floor(c.x * dpr) - pad);
      const sy = Math.max(0, Math.floor(c.y * dpr) - pad);
      const sw = Math.min(base.width - sx, Math.ceil(c.w * dpr) + pad * 2);
      const sh = Math.min(base.height - sy, Math.ceil(c.h * dpr) + pad * 2);
      if (sw > 0 && sh > 0) ctx.drawImage(base, sx, sy, sw, sh, sx, sy, sw, sh);
    }
    dirty.length = 0;
    if (!this._activePicks.size) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // 绝不每帧重复设置 ctx.font（custom font 触发 Chromium 81ms 字体解析）且避免实时 ctx.shadowBlur 软件高斯模糊！
    const DUR = 1600;
    const pad = 12;
    const cache = this._pickSpriteCache || (this._pickSpriteCache = new Map());
    for (const [idx, startMs] of this._activePicks) {
      const t = (nowMs - startMs) / DUR;
      if (t >= 1) {
        this._activePicks.delete(idx);
        dirty.push(idx);
        continue;
      }
      if (t < 0) continue;
      const c = cells[idx];
      if (!c) { this._activePicks.delete(idx); continue; }
      const phase = t < 0.25 ? 0 : 1;
      const spriteKey = `${c.ch}|${phase}`;
      let sp = cache.get(spriteKey);
      if (!sp) {
        sp = document.createElement('canvas');
        sp.width = Math.max(1, Math.ceil((c.w + pad * 2) * dpr));
        sp.height = Math.max(1, Math.ceil((c.h + pad * 2) * dpr));
        const sctx = sp.getContext('2d');
        sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        sctx.fillStyle = '#3a2f1f';
        sctx.fillRect(pad, pad, c.w - 1, c.h - 1);
        sctx.font = this._caseFont;
        sctx.textAlign = 'center';
        sctx.textBaseline = 'middle';
        sctx.translate(pad + (c.w - 1) * 0.5, pad + (c.h - 1) * 0.5);
        sctx.scale(-1, 1);
        sctx.shadowColor = 'rgba(255,190,90,0.9)';
        sctx.shadowBlur = phase === 0 ? 10 : 6;
        sctx.fillStyle = phase === 0 ? '#ffe2a8' : '#e8b866';
        sctx.fillText(c.ch, 0, 0);
        if (cache.size > 160) cache.clear();
        cache.set(spriteKey, sp);
      }
      const glowAlpha = t < 0.25 ? 1 - (t / 0.25) * 0.28 : 0.72 * (1 - (t - 0.25) / 0.75);
      const liftRatio = t < 0.25 ? -0.14 * (1 - t / 0.25) : 0;
      const ty = c.h * liftRatio;
      ctx.globalAlpha = Math.max(0, Math.min(1, glowAlpha));
      ctx.drawImage(sp, c.x - pad, c.y + ty - pad, c.w + pad * 2, c.h + pad * 2);
      dirty.push(idx);
    }
    ctx.globalAlpha = 1;
  }

  onResize(width, height) {
    if (!this.viewContainer) return;
    const w = width || this.viewContainer.clientWidth || 0;
    const h = height || this.viewContainer.clientHeight || 0;
    if (w < 40 || h < 40) return;
    /* 尺寸未实际变化（如挂载后 ResizeObserver 首次回调）直接跳过，避免 90ms 后重复触发 28ms fitBody 重排 */
    if (this._caseW > 0 && this._caseH > 0 && Math.abs(w - this._caseW) <= 6 && Math.abs(h - this._caseH) <= 6) {
      return;
    }
    try { this.buildCase(w, h); } catch (_e) { /* 字盘重排降级忽略 */ }
    this._preFit = null;
    const slot = this.slots && this.slots[this.activeSlot];
    if (slot && slot._main) {
      this.fitBody(slot);
    }
  }

  /* 唱到某字：在 Canvas2D 字盘中标记拣出动画（零 DOM 重排、零 CSS 动画失效） */
  pickSort(ch) {
    const list = this._caseMap && this._caseMap.get(ch);
    if (!list || !list.length || !this._activePicks) return;
    list._k = ((list._k || 0) + 1) % list.length;
    const cellIdx = list[list._k];
    this._activePicks.set(cellIdx, performance.now());
  }

  onLyricsLoaded() {
    /* ★ 纯音乐（无歌词）：合成一页「纯音乐 请欣赏」，走正常渲染流程 */
    if (!this.lines || !this.lines.length) {
      this.lines = [{ original: '纯音乐', start: 0, end: 3600000, translation: '请欣赏' }];
    }
    const groups = buildSceneGroups(this.lines, { maxLines: 6, maxSpanSec: 7 }) || [];
    const builtSections = [];
    let pageSeq = 0;

    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi];
      const lineIdx = [];
      for (const ln of g.lines) {
        const i = this.lines.indexOf(ln);
        if (i >= 0) lineIdx.push(i);
      }
      if (!lineIdx.length) continue;

      /* 若本组内存在成对排比/复沓句（pairSlot 0 → pairSlot 1），拆分为同纸色镜像左右双页呼应 */
      const chunks = [];
      let curChunk = [];
      for (let k = 0; k < lineIdx.length; k++) {
        const idx = lineIdx[k];
        const cue = this.getLineDirection(idx);
        const prevIdx = curChunk.length ? curChunk[curChunk.length - 1] : -1;
        const prevCue = prevIdx >= 0 ? this.getLineDirection(prevIdx) : null;
        const isMirrorAnswer = Boolean(
          cue && prevCue && cue.pairGroupId >= 0
          && cue.pairGroupId === prevCue.pairGroupId
          && prevCue.pairSlot === 0 && cue.pairSlot === 1
        );
        if (isMirrorAnswer && curChunk.length > 0) {
          chunks.push(curChunk);
          curChunk = [idx];
        } else {
          curChunk.push(idx);
        }
      }
      if (curChunk.length > 0) chunks.push(curChunk);

      const groupLeadCue = this.getLineDirection(lineIdx[0]);
      const roleKind = groupLeadCue
        ? (groupLeadCue.sectionRole === 'prechorus' ? 'lift'
          : (groupLeadCue.sectionRole === 'bridge' ? 'break' : groupLeadCue.sectionRole))
        : (g.kind || 'verse');
      const papers = PAPER_BY_KIND[roleKind] || PAPER_BY_KIND.verse;
      const paperSeed = groupLeadCue ? groupLeadCue.sectionId : gi;
      const sharedPaper = papers[Math.abs(paperSeed) % papers.length];

      for (let ci = 0; ci < chunks.length; ci++) {
        const chunkIndices = chunks[ci];
        const leadCue = this.getLineDirection(chunkIndices[0]);
        const pg = pageSeq++;
        builtSections.push({
          gi: pg,
          kind: roleKind,
          paper: sharedPaper,
          layout: pickLetterpressLayout(leadCue, pg, groupLeadCue?.sectionRole),
          lineIdx: chunkIndices,
        });
      }
    }

    this.sections = builtSections;
    this.lineSection = [];
    for (const s of this.sections) for (const i of s.lineIdx) this.lineSection[i] = s;
    this.currentPage = -1;
    this._preGi = null;        /* 新歌词：预排缓存失效 */
    this._pendingApply = null;
    try { this.buildCase(); } catch (_e) { /* 字盘是装饰层，失败不影响歌词主体 */ }
  }

  onLineChange(activeIdx, line) {
    /* ★ 字体未就绪：保留当前画面，整次换行挂起，就绪后应用**最新**行。
       FOUT 期间渲染必然"先按回退字体排版→真字体到达重新折行→版面上跳"，
       用户要求预计算、不显示调整过程——挂起是唯一根治法。 */
    if (!this._fontsReady) {
      this._pendingApply = { activeIdx, line };
      /* ★ 冲刷必须自带出口（置 _fontsReady=true + 1.2s 超时兜底）：
         否则 fonts.ready 若在挂起后才 resolve，flush 会再次进挂起分支 →
         无限微任务循环 → 渲染进程崩溃（探针实测踩坑） */
      let fired = false;
      const flush = () => {
        if (fired) return;
        fired = true;
        this._fontsReady = true;
        const p = this._pendingApply;
        if (p) { this._pendingApply = null; this.onLineChange(p.activeIdx, p.line); }
      };
      document.fonts.ready?.then(flush);
      setTimeout(flush, 1200);
      return;
    }
    const sec = this.lineSection[activeIdx] || this.sections.find(s => s.lineIdx.includes(activeIdx));
    if (!sec) return;
    this._activeIdx = activeIdx;
    this._curGi = sec.gi;
    this._curLine = line;
    if (this.currentPage !== sec.gi) {
      this.currentPage = sec.gi;
      this.swapPaper(sec, line);
    } else {
      this.renderLine(line);
    }
  }

  /* 纸页切换（提前计算版）：
     1) 内容先填到**非活动槽**（离屏，用户不可见）；
     2) 等字体就绪（或 800ms 兜底）后同步跑 renderLine+fitBody——尺寸算好；
     3) 最后一步才交叉上屏。全程无可见的调整过程。 */
  swapPaper(sec, line) {
    const outgoing = this.slots[this.activeSlot];
    const incoming = this.slots[1 - this.activeSlot];
    incoming.className = `lp-paper lp-paper-${(1 - this.activeSlot) === 1 ? 'b' : 'a'} ${sec.paper.cls} ${sec.layout.cls}`;
    incoming.dataset.ink = sec.paper.ink;
    incoming._giant.className = `lp-giant lp-giant-${sec.layout.giantAnchor}`;
    incoming._giant.textContent = '';
    incoming._main.innerHTML = '';
    incoming._trans.textContent = '';
    try { this.decorateSlot(incoming, sec, line); } catch (_e) { /* 装饰失败不阻断换页 */ }
    this._renderSlot = incoming;
    const activate = () => {
      /* ★ 防御：真实歌词数据触发 renderLine 异常时，降级为无 fit 的直接显示，
         绝不让整页空白（用户反馈"活字什么东西都没了"的可能来源之一） */
      try {
        this.renderLine(line, incoming);            /* 填充 + fitBody 同步完成 */
      } catch {
        try {
          incoming._main.innerHTML = '';
          const span = document.createElement('span');
          span.className = 'lp-char lp-sung';
          span.textContent = String(line.original || line.text || '');
          incoming._main.appendChild(span);
          incoming._trans.textContent = String(line.trans || line.translation || '');
        } catch { /* 保底失败也只能放弃 */ }
      }
      incoming._roller.classList.remove('lp-inking');
      requestAnimationFrame(() => {
        if (incoming._roller && incoming._roller.isConnected) incoming._roller.classList.add('lp-inking');
      });
      outgoing.classList.remove('is-active');
      incoming.classList.add('is-active');
      if (this.activeSlot !== 1 - this.activeSlot) this.activeSlot = 1 - this.activeSlot;
      this._renderSlot = null;
    };
    this.whenSettled(activate);
  }

  /* 字体就绪门：就绪（或 800ms 兜底）才执行 fn——保证上屏前完成排版计算 */
  whenSettled(fn) {
    if (this._fontsReady) { fn(); return; }
    let done = false;
    const once = () => { if (done) return; done = true; this._fontsReady = true; fn(); };
    document.fonts.ready?.then(once);
    setTimeout(once, 800);
  }

  /* 渲染一行：版心逐字 + 字盘字模 + 巨物（本行 hero 词） */
  renderLine(line, slot = this._renderSlot || this.slots[this.activeSlot]) {
    const units = buildUnits(line);

    /* ① 版心（预缓存时间与状态，onUpdate 零 dataset 解析、零全表 classList 抖动） */
    this.charEls = [];
    this._charItems = [];
    this._lastGiantLit = -1;
    slot._main.innerHTML = '';
    const mainFrag = document.createDocumentFragment();
    for (const u of units) {
      const span = document.createElement('span');
      const isSpace = u.t === ' ';
      span.className = 'lp-char' + (isSpace ? ' lp-space' : '');
      span.textContent = u.t;
      if (!isSpace) span.dataset.ch = u.t;
      const s = Math.round(u.s);
      const e = Math.round(u.e);
      span.dataset.start = String(s);
      span.dataset.end = String(e);
      span.style.setProperty('--char-tilt', (((this.charEls.length % 3) - 1) * 0.5).toFixed(2) + 'deg');
      mainFrag.appendChild(span);
      this.charEls.push(span);
      this._charItems.push({
        el: span,
        s,
        e,
        isSpace,
        firstCh: isSpace ? '' : (Array.from(u.t)[0] || ''),
        state: 0,
      });
    }
    slot._main.appendChild(mainFrag);

    /* ② 钢印标记：情感词命中 → 唱响时用强调色；每个字带确定性墨量（手压不匀） */
    const full = units.map(u => u.t).join('');
    const emoHits = [];
    const emoWords = (this.aiData && Array.isArray(this.aiData.emotion_words))
      ? this.aiData.emotion_words.map(w => (typeof w === 'string' ? w : (w && w.word) || '')).filter(w => w && w.length)
      : [];
    for (const ew of emoWords) {
      let from = 0;
      while (emoHits.length < 400) {
        const i = full.indexOf(ew, from);
        if (i < 0) break;
        emoHits.push([i, i + ew.length]);
        from = i + ew.length;
      }
    }
    let off = 0;
    units.forEach((u, ui) => {
      const isEmo = emoHits.some(([a, b]) => off < b && (off + u.t.length) > a);
      if (isEmo) this.charEls[ui].classList.add('lp-emotion');
      const ink = 0.9 + ((ui * 37) % 11) / 100;
      this.charEls[ui].style.setProperty('--char-ink', ink.toFixed(2));
      off += u.t.length;
    });

    /* ③ 巨物：本行 hero 词（逐行更换，融合 MusicalDirector 语义锚词）；span 一次建好，之后只切 class */
    const curCue = this._activeIdx != null ? this.getLineDirection(this._activeIdx) : null;
    const hero = heroOfLine(line, this.aiData, curCue) || '';
    slot._giant.dataset.hero = hero;
    slot._giant.innerHTML = '';
    this.giantChars = [];
    const giantFrag = document.createDocumentFragment();
    for (const ch of Array.from(hero)) {
      const s = document.createElement('span');
      s.className = 'lp-giant-ch';
      s.textContent = ch;
      giantFrag.appendChild(s);
      this.giantChars.push(s);
    }
    slot._giant.appendChild(giantFrag);

    /* ④ 巨物自适应：一次比例估算收敛（1-2 次布局，取代 10 次逐级强制回流） */
    slot._giant.style.fontSize = '';
    const slotW = slot.clientWidth;
    if (slotW > 0 && hero) {
      const gw = slot._giant.scrollWidth;
      if (gw > slotW * 0.94) {
        const cur = parseFloat(getComputedStyle(slot._giant).fontSize) || 100;
        const nextFs = cur * Math.max(0.25, (slotW * 0.90) / gw);
        slot._giant.style.fontSize = nextFs.toFixed(1) + 'px';
      }
    }

    /* ⑤ 翻译：按设置开关显隐 */
    const trans = String(line.trans || line.translation || '');
    slot._trans.textContent = trans;
    slot._trans.style.display = (this.showTranslation && trans) ? '' : 'none';
    /* ★ 落印：零同步 offsetWidth 强排 */
    slot._giant.classList.remove('lp-giant-press');
    if (hero) {
      requestAnimationFrame(() => {
        if (slot._giant && slot._giant.isConnected) slot._giant.classList.add('lp-giant-press');
      });
    }
    this.fitBody(slot, this._curGi != null ? this._curGi : null);
    this._schedulePreRenderNext();
  }

  destroy() {
    if (this._resizeTimer) { clearTimeout(this._resizeTimer); this._resizeTimer = 0; }
    if (this._preFitTimer) { clearTimeout(this._preFitTimer); this._preFitTimer = 0; }
    if (this._ro) { this._ro.disconnect(); this._ro = null; }
    if (this._onWinResize && typeof window !== 'undefined') {
      window.removeEventListener('resize', this._onWinResize);
      this._onWinResize = null;
    }
    if (this._refit) document.fonts.removeEventListener?.('loadingdone', this._refit);
    super.destroy();
  }

  /* 版心字号自适应：按宽高比直接收敛（1-3 次布局取代旧 16 次连续强制同步重排） */
  fitBody(slot, gi = null) {
    if (!slot || !slot._main) return;
    const pre = (gi != null && this._preFit && this._preFit.gi === gi) ? this._preFit.size : null;
    if (pre) { slot.style.fontSize = pre; this._preFit = null; }
    else slot.style.fontSize = '';
    const body = slot._body || (slot._body = slot.querySelector('.lp-body'));
    if (!body) return;
    const maxH = slot.clientHeight * 0.60;
    const maxW = slot.clientWidth;
    if (maxH <= 0 || maxW <= 0) return;
    let cur = 0;
    for (let guard = 0; guard < 5; guard++) {
      const bh = body.scrollHeight;
      const bw = body.scrollWidth;
      if (bh <= maxH && bw <= maxW) break;
      if (!cur) cur = parseFloat(slot.style.fontSize) || parseFloat(getComputedStyle(slot).fontSize) || 48;
      const rH = bh > maxH ? Math.sqrt(maxH / bh) : 1;
      const rW = bw > maxW ? (maxW / bw) : 1;
      const factor = Math.max(0.32, Math.min(0.88, Math.min(rH, rW) * 0.96));
      cur = cur * factor;
      slot.style.fontSize = cur.toFixed(1) + 'px';
    }
  }

  /* 溢出自愈：仅由外部/resize/字体加载按需调用，严禁在每帧 onUpdate 中执行 getBoundingClientRect */
  checkOverflow() {
    const slot = this.slots[this.activeSlot];
    if (!slot || !slot._main) return;
    const body = slot._body || (slot._body = slot.querySelector('.lp-body'));
    if (!body) return;
    const pr = slot.getBoundingClientRect();
    const br = body.getBoundingClientRect();
    if (br.bottom > pr.bottom + 1 || br.right > pr.right + 1 || br.top < pr.top - 1) {
      this.fitBody(slot);
    }
  }

  _schedulePreRenderNext() {
    if (this._preFitTimer) clearTimeout(this._preFitTimer);
    this._preFitTimer = setTimeout(() => {
      this._preFitTimer = 0;
      if (this.viewContainer && this.viewContainer.isConnected) {
        this.maybePreRenderNext();
      }
    }, 80);
  }

  /* ★ 后台预计算下一页 fit 字号（纯 Canvas2D measureText 估算，零 5 次同步 DOM scrollHeight 回流） */
  maybePreRenderNext() {
    if (!this._fontsReady || !this._curLine) return;
    if (!this.lines || !this.lines.length) return;
    const nextIdx = (this._activeIdx != null ? this._activeIdx : -1) + 1;
    const nextLine = this.lines[nextIdx];
    if (!nextLine) return;
    const nextSec = this.lineSection[nextIdx];
    if (!nextSec) return;
    if (this._preFit && this._preFit.gi === nextSec.gi) return;
    const slot = this.slots[this.activeSlot];
    const maxW = (slot && slot.clientWidth ? slot.clientWidth : (this.viewContainer?.clientWidth || 1000)) * 0.84;
    const maxH = (slot && slot.clientHeight ? slot.clientHeight : (this.viewContainer?.clientHeight || 600)) * 0.60;
    if (maxW <= 0 || maxH <= 0) return;
    const text = String(nextLine.original || nextLine.text || '');
    const trans = String(nextLine.trans || nextLine.translation || '');
    if (!this._measureCtx && typeof document !== 'undefined') {
      this._measureCtx = document.createElement('canvas').getContext('2d');
    }
    const ctx = this._measureCtx;
    if (!ctx) return;
    const baseFs = parseFloat(slot ? getComputedStyle(slot).fontSize : '') || 48;
    const ff = (slot ? getComputedStyle(slot).fontFamily : '') || 'serif';
    let cur = baseFs;
    for (let guard = 0; guard < 5; guard++) {
      ctx.font = `700 ${cur}px ${ff}`;
      const mainW = ctx.measureText(text).width;
      const lines = Math.max(1, Math.ceil(mainW / Math.max(1, maxW)));
      const estH = lines * cur * 1.28 + (trans ? cur * 0.62 : 0);
      if (estH <= maxH && mainW <= maxW * lines) break;
      const rH = estH > maxH ? Math.sqrt(maxH / estH) : 1;
      cur = cur * Math.max(0.32, Math.min(0.88, rH * 0.96));
    }
    this._preFit = { gi: nextSec.gi, size: cur < baseFs - 0.5 ? cur.toFixed(1) + 'px' : '' };
  }

  /* 每帧只对状态真正变化的单字切 class（零回流、零 dataset 解析、零冗余样式失效） */
  onUpdate(timeMs) {
    const items = this._charItems;
    if (items && items.length) {
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const want = timeMs >= it.e ? 2 : (timeMs >= it.s ? 1 : 0);
        if (want === it.state) continue;
        const prev = it.state;
        it.state = want;
        const cl = it.el.classList;
        if (want === 2) {
          if (prev === 0) cl.add('lp-sung');
          if (prev === 1) cl.remove('lp-active');
        } else if (want === 1) {
          if (!it.isSpace && it.firstCh) this.pickSort(it.firstCh);
          cl.add('lp-sung', 'lp-active');
        } else {
          cl.remove('lp-sung', 'lp-active');
        }
      }
    }
    /* 巨物跟着唱到哪一字上墨 + 重拍/拖腔活字压印微脉冲（纯合成器 transform，零回流） */
    const line = this._curLine;
    if (line && this.giantChars.length) {
      const ls = line.start !== undefined ? line.start : line.time || 0;
      const le = line.end !== undefined ? line.end : ls + (line.duration || 5000);
      const p = Math.max(0, Math.min(1, (timeMs - ls) / Math.max(1, le - ls)));
      const lit = Math.floor(p * this.giantChars.length);
      if (lit !== this._lastGiantLit) {
        this._lastGiantLit = lit;
        for (let i = 0; i < this.giantChars.length; i++) {
          this.giantChars[i].classList.toggle('lp-giant-sung', i < lit);
        }
      }
    }
    const activeSlot = this.slots && this.slots[this.activeSlot];
    const mf = this.musicalFrame;
    if (activeSlot && activeSlot._giant && mf) {
      const kick = Math.min(1, Math.max(0, mf.beatKick || 0));
      const sus = Math.min(1, Math.max(0, mf.vocalSustain || 0));
      const cue = mf.cue;
      const dy = cue && cue.motionVec2 ? (cue.motionVec2.dy || 0) * (sus * 10 + kick * 6) : 0;
      const sc = 1 + kick * 0.055 + sus * 0.032;
      const tr = `translate3d(0, ${dy.toFixed(1)}px, 0) scale(${sc.toFixed(4)})`;
      if (this._lastGiantTr !== tr) {
        this._lastGiantTr = tr;
        activeSlot._giant.style.transform = tr;
      }
    }
    this._drawCasePicks(performance.now());
  }

  /**
   * 海报抓帧前将活字(letterpress)整句全部上墨显形，避免暂停或句中只亮半句。
   * @param {number} [targetLineIndex]
   * @returns {(() => void)|null}
   */
  stageForPoster(targetLineIndex) {
    if (!this.viewContainer) return null;
    const prevIdx = this._curIdx;
    const lines = Array.isArray(this.lines) ? this.lines : [];
    const targetIdx = (Number.isInteger(targetLineIndex) && targetLineIndex >= 0 && targetLineIndex < lines.length)
      ? targetLineIndex
      : (prevIdx >= 0 && prevIdx < lines.length ? prevIdx : (lines.length ? 0 : -1));
    if (targetIdx >= 0 && (targetIdx !== prevIdx || !this.charEls.length) && lines[targetIdx]) {
      /* 同步放行字体就绪门，确保抓帧前纸页 .lp-paper.is-active 与逐字 span 已即时落地 */
      this._fontsReady = true;
      this.onLineChange(targetIdx, lines[targetIdx]);
    }
    const charRestore = this.charEls.map((sp) => [sp, sp.classList.contains('lp-sung'), sp.classList.contains('lp-active')]);
    const giantRestore = this.giantChars.map((ch) => [ch, ch.classList.contains('lp-giant-sung')]);
    for (const sp of this.charEls) {
      sp.classList.add('lp-sung');
      sp.classList.remove('lp-active');
    }
    for (const ch of this.giantChars) ch.classList.add('lp-giant-sung');
    return () => {
      for (const [sp, wasS, wasA] of charRestore) {
        sp.classList.toggle('lp-sung', wasS);
        sp.classList.toggle('lp-active', wasA);
      }
      for (const [ch, wasG] of giantRestore) {
        ch.classList.toggle('lp-giant-sung', wasG);
      }
      if (targetIdx >= 0 && prevIdx !== targetIdx && prevIdx >= 0 && lines[prevIdx]) {
        this.onLineChange(prevIdx, lines[prevIdx]);
      }
    };
  }
}
