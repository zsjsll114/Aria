/* ============================================================
 * FocalCutVisualizer.js — 「镜幕 · FocalCut」纯原生 WebGL2 统一融墨场 × 科学手稿线稿 × 硬切分镜
 *
 * 世界坐标中的铅字和图稿共享同一张印版。乐段总谱先编排机位；
 * 显影时再加入连贯的镜门、摄影测量标记、纸纹和专色套印。
 * 逐词变色不切镜，双视口共用字形与时钟。
 * ============================================================ */

import { VisualizerBase } from './VisualizerBase.js';
import { mvBackdropAlpha, onMvBackdropChange } from './mvBackdrop.js';
import { extractCoverColors, buildFocalCutTheme } from './focalcut/focalcutPalette.js';
import { compileFocalCutWalls } from './focalcut/focalcutLayout.js';
import { FocalCutDirector } from './focalcut/focalcutCamera.js';
import {
  FocalCutGlyphAtlas,
  compileFocalCutStoryboard,
  evaluateFocalCutCamera,
} from './focalcut/focalcutWorld.js';
import {
  buildCueVisualPlan,
  packFrameShapesToBuffer,
} from './focalcut/focalcutDiagrams.js';
import {
  FocalCutWebGLRenderer,
  GLYPH_STRIDE,
  MAX_GLYPHS,
} from './focalcut/focalcutWebGL.js';
import { logCatch } from '../../services/log.js';

function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

function hexToRgb01(hex, fallback = [0.80, 0.22, 0.16]) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return fallback;
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function rgb01ToHue(rgb) {
  const [r, g, b] = rgb;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const d = mx - mn;
  if (d < 0.05) return -1;
  let h;
  if (mx === r) h = ((g - b) / d) % 6;
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return ((h * 60) + 360) % 360;
}

/* 策展级 Risograph / Criterion 专色锚点（温润克制的高级版画色阶） */
const PRINT_ACCENTS = [
  { hue: 10,  rgb: [0.80, 0.23, 0.14] }, /* 朱砂红 Vermilion */
  { hue: 34,  rgb: [0.76, 0.44, 0.14] }, /* 琥珀赭 Ochre */
  { hue: 158, rgb: [0.12, 0.46, 0.35] }, /* 深松翠 Pine */
  { hue: 214, rgb: [0.14, 0.34, 0.64] }, /* 普鲁士蓝 Prussian */
  { hue: 266, rgb: [0.35, 0.26, 0.64] }, /* 黛青靛 Indigo */
  { hue: 344, rgb: [0.66, 0.17, 0.29] }, /* 胭脂梅 Crimson */
];

function pickCuratedAccent01(hex) {
  const raw = hexToRgb01(hex, [0.82, 0.21, 0.15]);
  const hue = rgb01ToHue(raw);
  if (hue < 0) return PRINT_ACCENTS[0].rgb;
  let best = PRINT_ACCENTS[0];
  let bestD = 999;
  for (const item of PRINT_ACCENTS) {
    const rawD = Math.abs(hue - item.hue);
    const d = Math.min(rawD, 360 - rawD);
    if (d < bestD) { bestD = d; best = item; }
  }
  return best.rgb;
}

export class FocalCutVisualizer extends VisualizerBase {
  constructor(container, options = {}) {
    super(container, options);
    this.director = new FocalCutDirector();
    this.atlas = new FocalCutGlyphAtlas();
    this.renderer = null;
    this.walls = [];
    this.lineToWall = new Map();
    this.cues = [];
    this._planCache = new Map();
    this.activePolarity = 'light';
    this.coverColors = { primaryHex: '#D13828', secondaryHex: '#2152C8' };
    this._palette = this._buildWebGLPalette(true);
    this._wallAlpha = 1;
    this._vw = 1280;
    this._vh = 720;
    this._perfLow = false;
    this._showTranslation = true;
    this._lastLightSurface = null;
    this._captionSheet = null;
    this._captionHeight = 0;
    this._sidePad = 0;
    this._audioSmooth = 0;
    this._unsubBackdrop = null;
    this._songSeed = 101;
  }

  getModeId() { return 'focalcut'; }

  _buildWebGLPalette(baseIsLight) {
    const acc01 = pickCuratedAccent01(this.coverColors.primaryHex);
    if (baseIsLight) {
      return {
        baseIsLight: true,
        paper01: [0.955, 0.937, 0.902], /* 馆藏暖白棉纸 #F4EFE6 */
        ink01:   [0.094, 0.092, 0.088], /* 温润炭墨 #181716 */
        tone01:  [0.240, 0.232, 0.218], /* 浅石版灰 */
        accent01: acc01,
      };
    }
    return {
      baseIsLight: false,
      paper01: [0.056, 0.060, 0.072],   /* Criterion 暗房曜石 #0E0F12 */
      ink01:   [0.935, 0.916, 0.876],   /* 暖象牙骨白 #EFEAE0 */
      tone01:  [0.640, 0.618, 0.585],   /* 银盐浅灰 */
      accent01: [
        clamp(acc01[0] * 1.12 + 0.06, 0, 1),
        clamp(acc01[1] * 1.12 + 0.06, 0, 1),
        clamp(acc01[2] * 1.12 + 0.06, 0, 1),
      ],
    };
  }

  onInit() {
    this._reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    this._onMotionChange = () => this.onApplySettings();
    this._reducedMotion.addEventListener?.('change', this._onMotionChange);
    this.viewContainer.classList.add('fc-stage');
    this.viewContainer.innerHTML = `
      <canvas class="fc-canvas fc-gl-canvas" aria-hidden="true"></canvas>
      <div class="fc-anamorphic-slit" aria-hidden="true">
        <div class="fc-slit-halo"></div>
        <div class="fc-slit-core"></div>
      </div>
      <div class="fc-trans-strip" aria-hidden="true"></div>
      <div class="fc-subtitles" aria-hidden="true">
        <div class="fc-context-line"></div>
        <div class="fc-trans"></div>
        <div class="fc-romaji"></div>
      </div>`;

    this._glCanvas = this.viewContainer.querySelector('.fc-gl-canvas');
    this._transStripEl = this.viewContainer.querySelector('.fc-trans-strip');
    this._fallbackLine = this.viewContainer.querySelector('.fc-context-line');
    this._fallbackLine.dir = 'auto';
    this._onContextLost = event => {
      event.preventDefault();
      this.renderer = null;
      this.viewContainer.classList.add('fc-type-only');
      this._renderAtTime(this._lastSec || 0);
    };
    this._onContextRestored = () => {
      this._createRenderer();
      this.atlas.dirty = true;
      this._syncSize(this._vw, this._vh);
      this._renderAtTime(this._lastSec || 0);
    };
    this._glCanvas.addEventListener('webglcontextlost', this._onContextLost);
    this._glCanvas.addEventListener('webglcontextrestored', this._onContextRestored);
    this._createRenderer();

    this._syncBackdropAlpha();
    if (!this._unsubBackdrop) {
      this._unsubBackdrop = onMvBackdropChange(() => this._syncBackdropAlpha());
    }
    this._refreshPaletteAndFont();
    this._syncSize(this.viewContainer.clientWidth || 1280, this.viewContainer.clientHeight || 720);
  }

  _createRenderer() {
    try {
      this.renderer = new FocalCutWebGLRenderer(this._glCanvas);
    } catch (e) {
      logCatch('FocalCutVisualizer', e);
      this.renderer = null;
    }
    this.viewContainer.classList.toggle('fc-type-only', !this.renderer?.ready);
    if (this.renderer?.ready) this._fallbackLine.textContent = '';
  }

  _syncSize(w, h) {
    if (w <= 0 || h <= 0) return;
    this._vw = w;
    this._vh = h;
    const controls=this.container.querySelector('.bottom-control-bar');
    this._footer=controls ? (controls.offsetHeight || 90)+32 : 0;
    // The workspace rail and offset controls float above the canvas. Measure
    // them only on resize; posters and detached settings previews have none.
    let pad = 0;
    if (this._footer) {
      const stage = this.viewContainer.getBoundingClientRect();
      const rail = document.getElementById('ariaWsRail')?.getBoundingClientRect();
      const offset = this.container.querySelector('.lyric-offset-control')?.getBoundingClientRect();
      if (rail?.width) pad = Math.max(pad, rail.right - stage.left);
      if (offset?.width) pad = Math.max(pad, stage.right - offset.left);
    }
    this._sidePad = Math.min(w * .22, pad + 8);
    this._captionSheet = null;
    const style = this.viewContainer.style;
    style.setProperty('--fc-caption-bottom', this._footer ? this._footer + 'px' : '6%');
    style.setProperty('--fc-caption-width', Math.max(100, w - 2 * this._sidePad) + 'px');
    const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) ? window.devicePixelRatio : 1;
    if (this.renderer && this.renderer.ready) {
      this.renderer.resize(w, h, this._perfLow ? 1 : Math.min(1.5, dpr));
      if (!this.renderer.ready) this.viewContainer.classList.add('fc-type-only');
    }
  }

  onResize(w, h) {
    this._syncSize(w, h);
    // Resizing a WebGL canvas clears its backing buffer even while paused.
    if (this.cues.length && !this._posterLocked) this._renderAtTime(this._lastSec || 0);
  }

  _syncBackdropAlpha() {
    if (!this.viewContainer) return;
    this._wallAlpha = mvBackdropAlpha(this.container);
    this.viewContainer.style.setProperty('--fc-wall-alpha', this._wallAlpha.toFixed(3));
  }

  _refreshPaletteAndFont() {
    const fallback = (this.settings && (this.settings.highlightColor || this.settings.themeColor)) || this.themeColor || '#D13828';
    this.coverColors = extractCoverColors(fallback);
    const pref = (this.settings && this.settings.focalcutPolarity) || 'auto';
    /* 默认采用最具书志/隐喻版画气质的暖白棉纸底（反相镜头瞬时切黑底），用户选深色时以暗房为基底 */
    const baseIsLight = pref !== 'dark';
    this.activePolarity = baseIsLight ? 'light' : 'dark';
    this._palette = this._buildWebGLPalette(baseIsLight);
    const book = [.94, .94, .89], night = [.045, .116, .184];
    this._scorePalette = { ...this._palette, paper01: baseIsLight ? book : night, ink01: baseIsLight ? night : book };

    const aiTheme = this.aiData || (typeof globalThis !== 'undefined' ? globalThis.currentAiTheme : null) || null;
    const theme = buildFocalCutTheme(this.activePolarity, this.coverColors, aiTheme);
    if (this.viewContainer) {
      const st = this.viewContainer.style;
      st.setProperty('--fc-bg', theme.wallBg);
      st.setProperty('--fc-lit', theme.litText);
      st.setProperty('--fc-accent', theme.accent);
      st.setProperty('--fc-emo-start', theme.emoStart);
      st.setProperty('--fc-emo-end', theme.emoEnd);
    }

    try {
      if (typeof getComputedStyle === 'function' && this.viewContainer) {
        const rootCs = typeof document !== 'undefined' ? getComputedStyle(document.documentElement) : null;
        const userGlobal = rootCs ? rootCs.getPropertyValue('--aria-user-font-family').trim() : '';
        const ff = getComputedStyle(this.viewContainer).fontFamily;
        const key = this.settings.fontFamily;
        const explicitModeFont = key && key !== 'default' && key !== 'inherit';
        const chosen = explicitModeFont ? ff : (userGlobal || ff);
        const system = !explicitModeFont && !userGlobal;
        if (chosen) this.atlas.setLyricFont(chosen, system);
      }
    } catch { /* ignore */ }
  }

  _syncLightChrome(isLightSurface) {
    if (this._lastLightSurface === isLightSurface) return;
    this._lastLightSurface = isLightSurface;
    if (this.container && this.container.classList) {
      this.container.classList.toggle('fc-light-surface', isLightSurface);
    }
    if (this.viewContainer && this.viewContainer.classList) {
      this.viewContainer.classList.toggle('is-light-surface', isLightSurface);
    }
    // Previews and offscreen posters must not recolour the live title bar.
    if (this._footer && typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.classList.toggle('fc-light-surface-active', isLightSurface);
    }
  }

  onApplySettings() {
    if (!this.viewContainer) return;
    this._showTranslation = this.settings.showTranslation !== false;
    const rate = this._reducedMotion?.matches ? 'calm' : this.settings.focalcutCutRate;
    const previousFont = this.atlas.lyricFont;
    const previousBook = this.atlas.useBookFace;
    this._refreshPaletteAndFont();
    this._captionSheet = null;
    if (this._rate !== rate || previousFont !== this.atlas.lyricFont || previousBook !== this.atlas.useBookFace) {
      this._rate = rate;
      if (this.lines.length) this._rebuildStoryboard();
    }
    this._planCache.clear();
    if (this.cues.length && !this._posterLocked) this._renderAtTime(this._lastSec || 0);
  }

  setPerfConfig(cfg = {}) {
    const v = cfg.vfx || {};
    const isSw = Boolean(
      (typeof window !== 'undefined' && window.__isSoftwareRenderer)
      || (typeof document !== 'undefined' && document.documentElement && document.documentElement.classList.contains('is-software-renderer'))
    );
    const bodyLow = typeof document !== 'undefined' && document.body
      && (document.body.classList.contains('perf-low') || document.body.classList.contains('perf-minimal'));
    this._perfLow = Boolean(isSw || bodyLow || (v.renderScale !== undefined && v.renderScale <= 0.75));
    this._syncSize(this._vw, this._vh);
  }

  _computeSongSeed() {
    let h = 131;
    try {
      const s = typeof globalThis !== 'undefined' ? globalThis.currentSongData : null;
      const key = `${(s && (s.title || s.name || s.songname || s.song)) || ''}|${(this.lines && this.lines[0] && (this.lines[0].original || this.lines[0].text)) || ''}`;
      for (let i = 0; i < key.length; i++) {
        h = (Math.imul(h, 31) + key.charCodeAt(i)) | 0;
      }
    } catch { /* ignore */ }
    return Math.abs(h) + 17;
  }

  _rebuildStoryboard() {
    this._planCache.clear();
    if (!this.lines || !this.lines.length) {
      this.walls = [];
      this.lineToWall = new Map();
      this.cues = compileFocalCutStoryboard([], null, this._songSeed);
      return;
    }
    const compiled = compileFocalCutWalls(this.lines, this.aiData, this.direction);
    this.walls = compiled.walls || [];
    this.lineToWall = compiled.lineToWall || new Map();
    const flatLines = [];
    for (const w of this.walls) {
      for (const ln of w.lines) flatLines.push(ln);
    }
    this.cues = compileFocalCutStoryboard(flatLines, this.direction, this._songSeed,
      this._reducedMotion?.matches ? 'calm' : this.settings.focalcutCutRate, (ch, face) => this.atlas.advance(ch, face));
  }

  onLyricsLoaded() {
    const seed = this._computeSongSeed();
    if (this._songSeed !== seed || !this.lines.length) {
      this._audioSmooth = 0;
      this._lastSec = 0;
    }
    this._songSeed = seed;
    this._refreshPaletteAndFont();
    this.director.reset();
    this._rebuildStoryboard();
    if (this.isRunning && !this._posterLocked) this._renderAtTime(this._lastSec || 0);
  }

  onMusicalDirectionUpdated(direction) {
    if (this._posterLocked) return;
    this.direction = direction;
    this._rebuildStoryboard();
  }

  _getCueAtTime(timeSec) {
    if (!this.cues.length) return null;
    let lo=0,hi=this.cues.length;
    while (lo<hi) {
      const mid=(lo+hi)>>1;
      if (this.cues[mid].visibleStart<=timeSec) lo=mid+1;
      else hi=mid;
    }
    return this.cues[Math.max(0,lo-1)];
  }

  _getCuePlan(cue, clean = false, study = -1) {
    const key = clean ? cue.id + ':type:' + study : cue.id;
    let plan = this._planCache.get(key);
    if (!plan) {
      const cueAccent = cue.layout?.glyphs?.find(g => g.isEmotion && g.emoRgb)?.emoRgb || this._palette.accent01;
      plan = buildCueVisualPlan(cue, cueAccent, this.settings.focalcutGuides !== false, clean, study);
      if (this._planCache.size >= 12) {
        const firstKey = this._planCache.keys().next().value;
        if (firstKey !== undefined) this._planCache.delete(firstKey);
      }
      this._planCache.set(key, plan);
    }
    return plan;
  }

  /**
   * 将当前 Cue 的全部歌词字形、科学笔记公式注记与间奏曲名打包进 GPU 字形实例缓冲
   */
  _packCueGlyphs(cue, plan, timeSec, inkAccents, emPx = Infinity) {
    const buf = this.renderer.getGlyphBuffer();
    let count = 0;
    const acc01 = this._palette.accent01;

    const pushGlyph = (ch, isNote, x, y, emScale, rot, startSec, endSec, flags, bornSec, rgb, alpha) => {
      if (count >= MAX_GLYPHS || !ch || ch === ' ') return;
      const gInfo = this.atlas.getGlyph(ch, isNote, cue.layout.face);
      const quadEm = emScale * gInfo.cellToEm;
      const o = count * GLYPH_STRIDE;
      buf[o] = x;
      buf[o + 1] = y;
      buf[o + 2] = quadEm;
      buf[o + 3] = rot;
      buf[o + 4] = gInfo.u0;
      buf[o + 5] = gInfo.v0;
      buf[o + 6] = gInfo.u1;
      buf[o + 7] = gInfo.v1;
      buf[o + 8] = startSec;
      buf[o + 9] = endSec;
      buf[o + 10] = flags;
      buf[o + 11] = bornSec;
      buf[o + 12] = rgb[0];
      buf[o + 13] = rgb[1];
      buf[o + 14] = rgb[2];
      buf[o + 15] = alpha;
      count++;
    };

    /* 1. 歌词正文单字（硬切胶片观感：整句保持完整锐利直到切镜前 0.18s 利落收束，杜绝长拖尾残影！） */
    const tailRem = this._posterLocked ? 1 : Math.max(0, (cue.spread?.end ?? cue.visibleEnd) - timeSec);
    const tailFade = cue.lineIndex >= 0 && tailRem < 0.18
      ? clamp(tailRem / 0.18, 0, 1)
      : 1;

    const glyphs = cue.layout.glyphs || [];
    const capacity = glyphs.length + (cue.showTitle ? 16 : 0) +
      plan.notes.reduce((sum, note) => sum + note.text.length, 0);
    this.atlas.reserve?.(Math.min(MAX_GLYPHS, capacity));
    for (let i = 0; i < glyphs.length; i++) {
      const g = glyphs[i];
      const rgb = g.isEmotion && g.emoRgb ? g.emoRgb : acc01;
      const accented = g.isEmotion || (inkAccents && g.accentAt != null && timeSec >= g.accentAt);
      pushGlyph(
        g.ch, false, g.x, g.y, g.scale, g.rot || 0,
        g.fillStart ?? g.start, g.fillEnd ?? g.end, accented ? 1 : 0,
        cue.layout.face === 'display' ? -200 : -100, rgb, tailFade,
      );
    }

    /* 2. 前奏标题卡（若当前是首段间奏且曲名存在） */
    if (cue.showTitle && cue.lineIndex < 0) {
      let title = '';
      try {
        const s = typeof globalThis !== 'undefined' ? globalThis.currentSongData : null;
        title = String((s && (s.title || s.name || s.songname || s.song)) || '').trim();
      } catch { /* ignore */ }
      if (title) {
        const chars = Array.from(title).slice(0, 16);
        const totalAdv = chars.reduce((s, c) => s + this.atlas.getGlyph(c, false).adv, 0);
        const scale = Math.min(1.05, 8.35 / Math.max(totalAdv, 1));
        let cx = -totalAdv * .5 * scale;
        for (let i = 0; i < chars.length; i++) {
          const info = this.atlas.getGlyph(chars[i], false);
          const w = info.adv * scale;
          pushGlyph(chars[i], false, cx + w * 0.5, 0, scale, 0, cue.startSec + i * 0.08, cue.endSec, 0, cue.startSec, acc01, 1);
          cx += w;
        }
      }
    }

    /* 3. 科学笔记公式与书志页码斜体注记 */
    for (let i = 0; i < plan.notes.length && count < MAX_GLYPHS; i++) {
      const n = plan.notes[i];
      if (n.born > timeSec + 0.02 || n.scale * emPx < 9) continue;
      const chars = Array.from(n.text).slice(0, MAX_GLYPHS - count);
      const advs = chars.map(ch => (ch === ' ' ? 0.32 : this.atlas.getGlyph(ch, true).adv));
      const totalW = advs.reduce((s, a) => s + a, 0) * n.scale;
      let cx = n.x - totalW * 0.5;
      const flags = n.isToneOnly ? 4 : (n.isAccent ? 3 : 2);
      for (let k = 0; k < chars.length; k++) {
        const w = advs[k] * n.scale;
        if (chars[k] !== ' ') {
          pushGlyph(chars[k], true, cx + w * 0.5, n.y, n.scale, 0, -100, 1e6, flags, n.born, acc01, 0.92);
        }
        cx += w;
      }
    }

    return count;
  }

  _syncCaptions(cue) {
    const strip = this._transStripEl;
    if (!strip) return;
    // Place all translations from a continuous take in one grid cell.
    // Their tallest wrapping determines the lens clearance for the WHOLE
    // take, so a second line of romaji cannot jolt the camera on a beat.
    const sheet = cue.spread || cue;
    if (this._captionSheet !== sheet) {
      this._captionSheet = sheet;
      this._captionCurrent = null;
      const rows = [];
      this._captionRows = (sheet.captions || [cue]).map(part => {
        const romaji = this.settings.showRomaji !== false && part.romaji;
        const translation = this._showTranslation && part.translation;
        if (!romaji && !translation) return null;
        const row = document.createElement('span');
        row.className = 'fc-caption-pair';
        for (const [key, text] of [['reading', romaji], ['meaning', translation]]) {
          if (!text) continue;
          const item = document.createElement('span');
          item.className = 'fc-caption-' + key;
          item.dir = 'auto';
          item.textContent = text;
          row.append(item);
        }
        rows.push(row);
        return row;
      });
      strip.replaceChildren(...rows);
      this._captionHeight = rows.length ? strip.offsetHeight : 0;
    }
    const current = this._captionRows[cue.spread ? cue.cueIndex - cue.spread.number : 0];
    if (current !== this._captionCurrent) {
      this._captionCurrent?.classList.remove('is-current');
      current?.classList.add('is-current');
      this._captionCurrent = current;
    }
  }

  _renderAtTime(timeSec, beatKick = 0, energy = 0, overrideCam = null, overrideCue = null) {
    const cue = overrideCue || this._getCueAtTime(timeSec);
    if (!cue) return;
    this._syncCaptions(cue);

    if (!this.renderer?.ready) {
      const song = globalThis.currentSongData;
      const line = cue.text || song?.title || song?.name || song?.songname || song?.song || '♪';
      if (this._fallbackLine && this._fallbackLine.textContent !== line) this._fallbackLine.textContent = line;
      this._syncLightChrome(this._palette.baseIsLight);
      return;
    }
    const aspect = this._vw / Math.max(1, this._vh);
    const camGain = clamp(Number(this.settings?.focalcutCamera ?? 1.0), 0.2, 1.4);
    const settings = this._reducedMotion?.matches
      ? { ...this.settings, focalcutCutRate: 'calm', reducedMotion: true } : this.settings;
    const stage = {
      top: this._footer ? 96 / this._vh : 0,
      bottom: this._footer ? (this._footer + this._captionHeight + 14) / this._vh :
        this._captionHeight ? .06 + (this._captionHeight + 6) / this._vh : 0,
      side: this._sidePad / this._vw, width: this._vw,
    };
    const cam = overrideCam || evaluateFocalCutCamera(cue, timeSec, aspect, beatKick, camGain, settings, stage);
    const inkAccents = !overrideCam && settings.focalcutCutRate !== 'calm';
    const missingTitle = cue.showTitle && !globalThis.currentSongData?.title &&
      !globalThis.currentSongData?.name && !globalThis.currentSongData?.songname && !globalThis.currentSongData?.song;
    const plan = this._getCuePlan(cue, !missingTitle && Boolean(cam.mask || cam.split || cam.compact), cam.shot?.study);
    // Freeze paper grain, plates, ink wobble and diagrams on reduced motion;
    // the lyric timeline itself must continue to advance in real time.
    const motionTime = settings.reducedMotion ? (cue.spread?.start ?? cue.visibleStart) + 1.5 : timeSec;

    const effectiveLight = this._palette.baseIsLight ? !cam.invert : cam.invert;
    this._syncLightChrome(effectiveLight);

    /* 分屏特写时将底栏译文自动居中至主画幅半侧、光圈镜门时抬升避开底部光圈叶片与刻度（差量写入，零 300Hz 无效样式变更） */
    if (this.viewContainer) {
      const st = this.viewContainer.style;
      const nextLeft = cam.split
        ? `${((cam.split.left ? (1 - cam.split.ratio * 0.5) : (cam.split.ratio * 0.5)) * 100).toFixed(2)}%`
        : '50%';
      const nextMaxW = cam.split
        ? `${Math.max(220, Math.round(this._vw * cam.split.ratio - 64))}px`
        : '880px';
      const isIris = Math.abs(cam.mask || 0) === 1;
      const isRail = Math.abs(cam.mask || 0) === 2;
      const nextLift = isIris ? '42px' : isRail ? '52px' : '0px';
      if (nextLeft !== this._lastCapLeft) { this._lastCapLeft = nextLeft; st.setProperty('--fc-caption-left', nextLeft); }
      if (nextMaxW !== this._lastCapMaxW) { this._lastCapMaxW = nextMaxW; st.setProperty('--fc-caption-max-w', nextMaxW); }
      if (nextLift !== this._lastCapLift) { this._lastCapLift = nextLift; st.setProperty('--fc-caption-lift', nextLift); }
    }

    const shapeCount = packFrameShapesToBuffer(
      this.renderer.getShapeBuffer(),
      plan,
      cue,
      motionTime,
      settings.reducedMotion ? 0 : beatKick,
      this._palette.accent01,
      {
        camera: cam, width: this._vw, height: this._vh, sideInset: stage.side, low: this._perfLow,
        still: settings.reducedMotion || this._posterLocked,
      },
    );
    const glyphCount = this._packCueGlyphs(cue, plan, timeSec, inkAccents, this._vh / cam.viewH);
    this.renderer.syncAtlas(this.atlas);

    this.renderer.render({
      shapeCount,
      glyphCount,
      cam,
      guides:this.settings.focalcutGuides!==false,
      timeSec,
      motionTime,
      still: Boolean(settings.reducedMotion || this._posterLocked),
      audioEnergy: settings.reducedMotion ? 0 : clamp(energy, 0, 1),
      palette: cue.layout.face === 'score' ? this._scorePalette : this._palette,
      wallAlpha: this._wallAlpha,
      grain: this._perfLow ? 0.35 : 1.0,
    });
  }

  onUpdate(timeMs) {
    const timeSec = Math.max(0, (Number(timeMs) || 0) / 1000);
    // Keep receiving the managed clock (including lyric offset) while the
    // export owns the framebuffer. It may not be the HTML audio element.
    this._lastSec = timeSec;
    if (this._posterLocked) return;
    const mf = this.musicalFrame;
    const beat = mf ? clamp(mf.beatKick || 0, 0, 1) : 0;
    const rawEnergy = mf ? clamp(mf.energy || 0, 0, 1) : 0;
    this._audioSmooth += (rawEnergy - this._audioSmooth) * 0.18;
    this._renderAtTime(timeSec, beat, this._audioSmooth);
  }

  /**
   * 歌词海报离线抓帧协议：整句全墨凝结 + 情感词专色高亮 + 周边科学手稿完整入画（零半唱残影与遮挡）
   */
  stageForPoster(targetLineIdx) {
    if (!this.viewContainer || !this.cues.length) return () => {};
    this._posterLocked = true;
    const safeIdx = Number.isInteger(targetLineIdx) && targetLineIdx >= 0 ? targetLineIdx : 0;
    const page = this.cues.find(c => c.lineIndex === safeIdx) || this.cues.find(c => c.lineIndex >= 0) || this.cues[0];
    const cue = page.soloLayout ? {
      ...page, id: page.id + ':solo', layout: page.soloLayout, edition: 'folio', spread: null,
    } : page;
    if (cue) {
      /* 定格在整句刚全部唱完凝墨完成的黄金瞬间（大气占屏 ~52%，每个字与公式都如馆藏印刷海报般锐利） */
      // The next line is already visible during preroll. Render the requested
      // cue explicitly, not whichever sheet happens to own the snap clock.
      const snapTime = Math.max(cue.startSec + .4, cue.endSec + .42);
      const b = cue.layout.bounds;
      const aspect = this._vw / Math.max(1, this._vh);
      const fitAllH = Math.max(b.h * 1.82, (b.w * 1.36) / Math.max(.2, aspect), 4.65);
      const cover = { ...cue.shots[0], kind: 'wide', roll: 0, offsetX: 0, offsetY: 0 };
      const frame = cue.print ? evaluateFocalCutCamera({ ...cue, shots: [cover] }, snapTime, aspect, 0, 0,
        { reducedMotion: true, focalcutPolarity: 'light', fontSize: 1.1 }) : {
        x: b.cx,
        y: b.cy - fitAllH * 0.02,
        viewH: fitAllH,
        roll: 0,
        invert: false,
        halftoneAngle: 0.52,
        flood: 0,
        shotAge: 0.5,
        shot: cue.shots[0] || null,
      };
      this._renderAtTime(snapTime, .2, .3, frame, cue);
    }
    return () => {
      this._posterLocked = false;
      try {
        this.update(this._lastSec || 0);
      } catch (_e) { logCatch('FocalCutVisualizer', _e); }
    };
  }

  destroy() {
    this._glCanvas?.removeEventListener('webglcontextlost', this._onContextLost);
    this._glCanvas?.removeEventListener('webglcontextrestored', this._onContextRestored);
    this._reducedMotion?.removeEventListener?.('change', this._onMotionChange);
    this._syncLightChrome(false);
    if (this.renderer) {
      this.renderer.destroy();
      this.renderer = null;
    }
    this._planCache.clear();
    if (typeof this._unsubBackdrop === 'function') {
      try { this._unsubBackdrop(); } catch { /* 卸载清理忽略 */ }
      this._unsubBackdrop = null;
    }
    super.destroy();
  }
}
