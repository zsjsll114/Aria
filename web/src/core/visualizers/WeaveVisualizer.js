import { VisualizerBase } from './VisualizerBase.js';
import { loomGeometry, createRoll, draftSong, knitLine, knitBorder } from './weaveLoom.js';
import { creditParts, rollWindow, drawLoops, stitchHandoff, returnYarn, blendCloth, seamPosition } from './weaveTransition.js';
import { surface } from './weaveFabric.js';
import { chartForLine, knitScene, drawScene } from './weaveScene.js';
import {
  adaptEmotionColorForSurface,
  buildWordColorRanges,
  emotionWordsStamp,
  resolveActiveEmotionWords,
} from './wordColoring.js';

// Linen, unvoiced, sung, ochre, foliage, distant landscape.
const materials = {
  silk:   ['#eee1c4', '#233a54', '#9a3026', '#bd842e', '#466854', '#89a6a1'],
  velvet: ['#e6cdb8', '#512e3d', '#9c3034', '#b6814c', '#756453', '#ae8381'],
  gold:   ['#ecd9af', '#564031', '#93551a', '#c7882d', '#737044', '#b39e70'],
  gauze:  ['#e1d5d4', '#53475f', '#913b65', '#b68465', '#737c76', '#99859c'],
  aurora: ['#cdded5', '#243a5d', '#006b63', '#b68b45', '#48817e', '#8294b1'],
  carbon: ['#ccc9be', '#23282f', '#505e68', '#866f58', '#55594d', '#969389'],
};
const clamp = v => Math.max(0, Math.min(1, v));
const smooth = v => v * v * (3 - 2 * v);
const textOf = word => String(word.text ?? word.word ?? '');
const lineText = line => String(line.original || line.text ||
  (Array.isArray(line.words) ? line.words.map(textOf).join('') : '')).trim();
const startOf = line => Number(line.start ?? line.time ?? 0);

// Weave displays one phrase at a time. A missing LRC end must not reserve
// five seconds in front of the next phrase, or it reappears after the
// handoff. Use the same start boundaries as the shuttle, also on a seek.
export function weaveIndex(lines,ms) {
  let lo = 0, hi = lines.length;
  while (lo<hi) {
    const mid = (lo+hi)>>1;
    if (startOf(lines[mid])<=ms) lo=mid+1;
    else hi=mid;
  }
  return lo-1;
}

function yarnEnd(row, right, limit) {
  const {loops,cols,rows,pitch} = row;
  const skip = Math.max(0,Math.ceil(cols/2+(right ? row.cx-limit : limit-row.cx)/pitch));
  for (let i=skip;i<cols;i++) {
    const col = right ? cols-1-i : i;
    for (let r=rows-1;r>=0;r--) {
      if (loops[r*cols+col]>100) {
        return {x:row.cx+(col+.5-cols/2)*pitch,y:row.cy+(r+.5-rows/2)*pitch};
      }
    }
  }
  return null;
}

function looseEnd(layout,right,limit) {
  let end = null;
  for (const row of layout.rows) {
    const loop = yarnEnd(row,right,limit);
    if (loop && (!end || Math.abs(loop.x-limit)<Math.abs(end.x-limit))) end = loop;
  }
  return end && {...end,size:layout.px};
}

// Raise just the loops crossing the dye front. The stockinette beneath
// stays untouched so text shaping and the counters of small glyphs survive.
function workingLoops(ctx,row,left,top,cut,rtl,color,motion,frame) {
  const {pitch,cols,rows,loops} = row;
  const strength = motion*(.55+.45*frame.mid+.34*frame.vocalSustain);
  const focus = (cut-left)/pitch;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let r=0;r<rows;r++) {
    const front = courseFront(focus,r);
    const end = rtl ? front : front-1;
    for (let i=0;i<3;i++) {
      const col = end+(rtl ? i : -i);
      if (col<0 || col>=cols || !loops[r*cols+col]) continue;
      const a = loops[r*cols+col]/255*(1-i/3);
      const x = left+(col+.5)*pitch;
      const y = top+(r+.5)*pitch;
      const rise = pitch*a*strength*(.65-.36*frame.beatKick);
      ctx.globalAlpha = a;
      ctx.beginPath();
      ctx.moveTo(x-.33*pitch,y-.35*pitch-rise);
      ctx.lineTo(x,y+.32*pitch);
      ctx.lineTo(x+.33*pitch,y-.35*pitch-rise);
      ctx.strokeStyle = color;
      ctx.lineWidth = pitch*.59;
      ctx.stroke();
      ctx.globalAlpha = Math.min(1,a*strength*(.72+frame.high));
      ctx.lineWidth = pitch*.18;
      ctx.strokeStyle = '#fff0ba';
      ctx.stroke();
    }
  }
  ctx.restore();
}

function courseFront(x,r) {
  return Math.round(x+.92*Math.sin(r*.47)+.31*Math.cos(r*2.2));
}

// Keep the shaped line intact (kerning, ligatures and RTL). Map word timings
// onto prefix advances once per layout, including whitespace absent from QRC.
export function weaveTimeline(line, text, measure, nextStart) {
  const start = startOf(line);
  const width = measure(text);
  const words = Array.isArray(line.words) ? line.words : [];
  const spans = [];
  let cursor = 0;
  for (const word of words) {
    const part = textOf(word);
    if (!part.trim()) continue;
    const at = text.indexOf(part, cursor);
    const from = Number(word.start ?? word.startTime);
    const to = Number(word.end ?? word.endTime ?? (from + Number(word.duration)));
    if (at < 0 || !(to > from)) {
      spans.length = 0;
      break;
    }
    cursor = at + part.length;
    spans.push({ from, to, x: measure(text.slice(0, cursor)) });
  }
  const last = spans.at(-1);
  const end = Math.min(nextStart, Math.max(last?.to || 0,
    Number(line.end) || start + (Number(line.duration) || (last ? 0 : 5000))));
  if (!last) spans.push({ from: start, to: Math.max(start + 1, end), x: width });
  else last.x = width;
  return {
    start, end,
    position(ms) {
      let x = 0;
      for (const span of spans) {
        if (ms < span.to) return x + (span.x - x) * clamp((ms - span.from) / (span.to - span.from));
        x = span.x;
      }
      return width;
    },
  };
}

// Preserve the shaped line for mixed or joining scripts. For short
// refrains a punctuation or word boundary wins over an arbitrary split.
export function refrainRows(text,role) {
  if (role!=='chorus' || !text || /[\u0590-\u08ff]/.test(text)) return [text];
  const han = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}，。！？、\s]+$/u.test(text);
  const units = han ? Array.from(text) : text.split(/(?<=\s)/u);
  if (units.length< (han ? 5 : 2) || units.length>(han ? 14 : 8) || text.length>36) return [text];
  let at = -1, best = Infinity;
  for (let i=1;i<units.length;i++) {
    if (/^[，。！？、\s]/.test(units[i])) continue;
    const n = units.slice(0,i).join('').length;
    const score = Math.abs(text.length/2-n)-(/[，、, ]$/.test(units[i-1]) ? 1.2 : 0);
    if (score<best) { best=score; at=i; }
  }
  if (at<1) return [text];
  return [units.slice(0,at).join(''), units.slice(at).join('')];
}

// Choose breaks from measured prefixes, not code-unit counts. Keep the
// exact source (including spaces) so QRC word advances still match after
// wrapping. Joining scripts only break between words, never inside one.
const eastAsian = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const afterPunctuation = /[,.!?，、。！？：；…）」』】》]$/u;
const graphemes = new Intl.Segmenter(undefined,{granularity:'grapheme'});
export function wovenRows(text, count, measure) {
  if (!text || count<=1) return [text];
  const cuts = [0];
  let prev = '';
  for (const {index,segment} of graphemes.segment(text)) {
    if (index>0 && !/^[\s,.!?，、。！？：；…）」』】》]/u.test(segment)
        && !/[（「『【《]$/u.test(prev)
        && (/\s/u.test(prev) || afterPunctuation.test(prev) || eastAsian.test(prev) || eastAsian.test(segment))) {
      cuts.push(index);
    }
    prev = segment;
  }
  if (cuts.length<2) return [text];
  count = Math.min(count,cuts.length);
  const parts = [];
  let first = 0;
  for (let n=count;n>1;n--) {
    const start = cuts[first];
    const target = measure(text.slice(start))/n;
    // Search a small window around the ideal width. A phrase boundary
    // may shift a few stitches away from centre but cannot orphan a word.
    const last = cuts.length-n+1;
    const widthAt = i => measure(text.slice(start,cuts[i]).trimEnd());
    let lo = first+1, hi = last;
    while (lo<hi) {
      const i = (lo+hi)>>1;
      if (widthAt(i)<target) lo=i+1;
      else hi=i;
    }
    let best = Infinity, chosen = lo;
    for (let i=Math.max(first+1,lo-2);i<=Math.min(last,lo+1);i++) {
      const phrase = text.slice(start,cuts[i]);
      const score = Math.abs(widthAt(i)-target)-(afterPunctuation.test(phrase.trimEnd()) ? target*.16 : 0);
      if (score<best) { best=score; chosen=i; }
    }
    parts.push(text.slice(start,cuts[chosen]));
    first = chosen;
  }
  parts.push(text.slice(cuts[first]));
  return parts;
}

export class WeaveVisualizer extends VisualizerBase {
  getModeId() { return 'weave'; }

  onInit() {
    this.low = document.documentElement.classList.contains('is-software-renderer')
      || document.body.matches('.perf-low, .perf-minimal');
    this._initWorker();
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.cloth = document.createElement('canvas');
    this.viewContainer.append(this.cloth);
    this.ink = document.createElement('canvas');
    this.viewContainer.append(this.ink);
    this.ctx = this.ink.getContext('2d');

    this.ms = 0;
    this._emotionStamp = '';
    this.onApplySettings();
    this.fontReady = () => this.invalidate();
    document.fonts.addEventListener('loadingdone', this.fontReady);
  }

  destroy() {
    if (this._prebuildTimer) { clearTimeout(this._prebuildTimer); this._prebuildTimer = 0; }
    if (this._worker) {
      try { this._worker.terminate(); } catch (_e) { /* 终止忽略 */ }
      this._worker = null;
    }
    this._workerFailed = false;
    document.fonts.removeEventListener('loadingdone', this.fontReady);
    this.fabrics?.clear();
    this.previousCloth = this.layout = this.neighbour = this.border = null;
    super.destroy();
  }

  onApplySettings() {
    this.palette = materials[this.settings.weaveMaterial] || materials.silk;
    this.redraft();
    this.invalidate();
  }

  redraft() {
    if (!this.width) return;
    const factor = Math.max(.65, Math.min(1.6, Number(this.settings.weaveWidth) || 1));
    this.geometry = loomGeometry(this.ink.width, this.ink.height, this.scale, factor, this.controlsTop);
    this.draft = draftSong(this.lines,this.direction);
    this.border = this.settings.weaveScene===false || !this.lines.length ? null :
      knitBorder(this.lines.map((line,i)=>{
        const text = lineText(line);
        const cue = this.getLineDirection(i);
        const {seed,chorus} = chartForLine(text,cue?.sectionRole,cue);
        return {text,seed,chorus,credit:creditParts(text)};
      }),this.ink.width,this.geometry.unit,this.palette);
    this.fabrics = new Map();
    this.previousCloth = null;
  }

  onResize(w, h) {
    this.scale = Math.min(window.devicePixelRatio || 1, this.low ? 1 : 2, Math.sqrt(3600000 / (w*h)));
    // Measure the live stage only at layout time. The right offset buttons
    // need a gutter, not a second, identical dead strip on the left.
    const bounds = this.viewContainer.getBoundingClientRect();
    const rail = this.container.querySelector('.lyric-offset-control')?.getBoundingClientRect();
    const upper = this.container.querySelector('.top-action-buttons')?.getBoundingClientRect();
    const controls = this.container.querySelector('.bottom-control-bar')?.getBoundingClientRect();
    const left = w*.083;
    const inset = rail?.width ? bounds.right-rail.left+9 : 0;
    const right = Math.max(left,Math.min(w*.32,inset));
    this.textWidth = (w-left-right)*this.scale;
    this.axis = (w+left-right)*this.scale*.5;
    this.safeTop = Math.max(h*.13,Math.min(h*.3,
      upper?.height ? upper.bottom-bounds.top+h*.018 : 0))*this.scale;
    this.controlsTop = (controls?.height ? controls.top-bounds.top : h*.92)*this.scale;
    const bar = this.container.classList.contains('preview-player') ? null : document.getElementById('appTitlebar');
    this.bandTop = Math.round(Math.max(0,(bar?.getBoundingClientRect().bottom || 0)-bounds.top)*this.scale);
    for (const canvas of [this.ink, this.cloth]) {
      canvas.width = Math.round(w * this.scale);
      canvas.height = Math.round(h * this.scale);
    }
    this.redraft();
    this.invalidate();
  }

  onLyricsLoaded() {
    if (!this.lines.length) this.ms = 0;
    this.redraft();
    this.invalidate();
  }
  onMusicalDirectionUpdated() { this.onLyricsLoaded(); }

  invalidate() {
    this.layout = this.neighbour = null;
    this.lastPaint = null;
    if (this.width) this.update(this.ms / 1000);
  }

  update(seconds = 0) {
    const ms = seconds*1000;
    const index = weaveIndex(this.lines,ms);
    this.stepMusicalFrame(ms,index);
    if (index!==this.activeLineIndex) {
      this.activeLineIndex = index;
      if (index>=0) this.onLineChange(index,this.lines[index]);
    }
    this.onUpdate(ms,seconds,index);
  }

  _initWorker() {
    if (this._worker || this._workerFailed || typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return;
    try {
      const w = new Worker(new URL('./weaveWorker.js', import.meta.url), { type: 'module' });
      w.onmessage = (ev) => {
        const msg = ev.data || {};
        if (msg.type === 'built' && msg.reqId === this._workerReqId && msg.index === this._workerPendingIdx) {
          const base = this._workerPendingBase;
          this._workerPendingBase = null;
          this._workerPendingIdx = -1;
          if (!base || !this.viewContainer?.isConnected) return;
          if (msg.scene && msg.scene.canvas && msg.scene.glint) {
            base.scene = msg.scene;
          }
          if (Array.isArray(msg.rows) && msg.rows.length === base.rows.length) {
            for (let i = 0; i < base.rows.length; i++) {
              const kr = msg.rows[i];
              if (kr && Array.isArray(kr.stitches) && kr.stitches.every(Boolean)) {
                Object.assign(base.rows[i], kr);
              }
            }
            this.neighbour = base;
          }
        }
      };
      w.onerror = () => {
        this._workerFailed = true;
        try { w.terminate(); } catch (_e) { /* 终止忽略 */ }
        this._worker = null;
      };
      this._worker = w;
      this._workerReqId = 0;
      this._workerPendingIdx = -1;
      this._workerPendingBase = null;
    } catch (_e) {
      this._workerFailed = true;
      this._worker = null;
    }
  }

  _schedulePrebuildNext(nextIdx) {
    if (nextIdx >= this.lines.length || this.neighbour?.index === nextIdx) return;
    if (this._prebuildTimer) clearTimeout(this._prebuildTimer);
    this._prebuildTimer = setTimeout(() => {
      this._prebuildTimer = 0;
      if (!this.viewContainer?.isConnected || this.layout?.index !== nextIdx - 1 || this.neighbour?.index === nextIdx || nextIdx >= this.lines.length) {
        return;
      }
      if (this._worker && !this._workerFailed) {
        try {
          const spec = this._prepareLineSpec(nextIdx);
          if (!spec) return;
          this._workerReqId = (this._workerReqId || 0) + 1;
          this._workerPendingIdx = nextIdx;
          this._workerPendingBase = spec.base;
          this._worker.postMessage({
            type: 'build',
            reqId: this._workerReqId,
            index: nextIdx,
            w: spec.w,
            h: spec.h,
            chart: spec.hasScene ? spec.chart : null,
            colors: spec.colors,
            hasScene: spec.hasScene,
            rowsSpec: spec.rowsSpec,
            fontSpacing: spec.fontSpacing,
            px: spec.px,
          });
          return;
        } catch (_e) { /* 回退同步预构建 */ }
      }
      try {
        this.neighbour = this.buildLine(nextIdx);
      } catch (_e) { /* 预构建失败将在切行时同步回退 */ }
    }, 120);
  }

  _prepareLineSpec(index) {
    const line = this.lines[index];
    if (!line) return null;
    const text = lineText(line);
    const ctx = this.ctx;
    const w = this.ink.width, h = this.ink.height;
    const family = this.viewContainer.style.getPropertyValue('--vis-font-family')
      || '"Noto Sans SC", "Microsoft YaHei", sans-serif';
    const size = Number(this.settings.fontSize) || 1;
    const cue = this.getLineDirection(index);
    const credit = creditParts(text);
    const chart = chartForLine(text, cue?.sectionRole, cue);
    const role = cue?.sectionRole;
    const style = credit ? 'credit' : role === 'chorus' || chart.moon ? 'indigo'
      : role === 'bridge' || chart.subject === 'garden' ? 'field'
        : (cue?.pairSlot === 1 || Math.floor(index / 2) % 2) ? 'reverse' : 'natural';
    const colors = style === 'indigo'
      ? [this.palette[1], '#fff0d8', '#ffb151', '#d1984c', '#87a99a', '#61849a'] : this.palette;
    const usable = this.textWidth;
    const portrait = h > w * 0.88;
    const measure = s => ctx.measureText(s).width;
    const capSize = Math.min(h * 0.033, w * 0.039);
    ctx.letterSpacing = '0px';
    ctx.font = `500 ${capSize}px ${family}`;
    const subtitles = [];
    const captions = credit ? [] : [this.settings.showTranslation !== false && line.translation,
      this.settings.showRomaji !== false && line.romaji];
    let capWidth = 1, secondCaption = -1;
    for (const caption of captions) {
      if (!caption || caption === text) continue;
      const str = String(caption).trim();
      if (!str) continue;
      const n = Math.min(portrait ? 3 : 2, Math.ceil(measure(str) / usable));
      const lines = wovenRows(str, n, measure).map(s => s.trim());
      capWidth = Math.max(capWidth, ...lines.map(measure));
      if (subtitles.length) secondCaption = subtitles.length;
      subtitles.push(...lines);
    }
    const scale = size > 4 ? size / 24 : size;
    const font = px => `600 ${px}px ${family}`;
    const tracking = eastAsian.test(text) ? 0.056 : 0;
    let parts = credit ? [credit.names] : refrainRows(text, role);
    const fs = (credit ? Math.min(w * 0.064, h * 0.082) : parts.length > 1
      ? Math.min(w * 0.16, h * 0.206) : Math.min(w * 0.106, h * 0.155)) * scale;
    ctx.font = font(fs);
    ctx.letterSpacing = (tracking * fs) + 'px';
    if (!credit && parts.length === 1) {
      const count = Math.min(portrait ? 3 : 2, Math.ceil(measure(text) * 0.68 / usable));
      parts = wovenRows(text, count, measure);
    }
    const widest = Math.max(1, ...parts.map(part => measure(part.trim())));
    const hasScene = Boolean(text && !credit && this.settings.weaveScene !== false);
    const span = Math.max(1, this.geometry.hem - this.safeTop - h * 0.018);
    const estRows = Math.max(28, Math.min(44, Math.floor(h * 0.246 / Math.max(2, Math.round(Math.min(h / 164, w / 105))))));
    const estSceneH = estRows * Math.max(2, Math.round(Math.min(h / 164, w / 105)));
    const sceneHeight = hasScene ? Math.round(Math.min(estSceneH, span * (chart.subject === 'pattern' ? 0.23 :
      parts.length > 1 && subtitles.length ? 0.292 : 0.385))) : 0;
    const room = span - sceneHeight;
    const sub = Math.min(capSize, capSize * usable / capWidth, room * 0.40 / (1.27 * Math.max(1, subtitles.length)));
    const capBlock = (subtitles.length * 1.27 + (secondCaption >= 0 ? 0.23 : 0)) * sub;
    const leading = 1.135;
    const px = Math.max(1, Math.min(fs, fs * usable / widest, (room - capBlock) / (parts.length * leading + 0.18)));
    const activeFont = font(px);
    const fontSpacing = (tracking * px) + 'px';
    ctx.font = activeFont;
    ctx.letterSpacing = fontSpacing;
    const width = measure(credit?.names || text);
    const timeline = weaveTimeline(line, text, measure,
      this.lines[index + 1] ? startOf(this.lines[index + 1]) : Infinity);
    const rtl = /[\u0590-\u08ff]/.test(text);
    const baseY = this.safeTop + (room - capBlock) * 0.5 + (credit ? h * 0.04 : 0);
    const custom = this.settings.highlightColor;
    const sung = custom && custom !== '#ffffff' ? custom : colors[2];
    const emoWords = credit ? [] : resolveActiveEmotionWords(this.aiData);
    const emoRanges = emoWords.length ? buildWordColorRanges(text, emoWords) : [];
    const canMeasureEmo = !(rtl && /[A-Za-z\u00c0-\u024f0-9]/u.test(text));
    let prefix = '';
    const rowsSpec = [];
    const rows = parts.map((part, i) => {
      const label = part.trim();
      const leadOffset = part.indexOf(label);
      const rowCharStart = prefix.length + leadOffset;
      const from = measure(prefix + part.slice(0, leadOffset));
      prefix += part;
      const to = measure(prefix.trimEnd());
      const advance = measure(label);
      const emotionSpans = [];
      if (emoRanges.length && canMeasureEmo && label.length) {
        const rowCharEnd = rowCharStart + label.length;
        for (const r of emoRanges) {
          const a = Math.max(r.startOffset, rowCharStart);
          const b = Math.min(r.endOffset, rowCharEnd);
          if (b <= a) continue;
          const w0 = measure(label.slice(0, a - rowCharStart));
          const w1 = measure(label.slice(0, b - rowCharStart));
          if (w1 <= w0) continue;
          const x0 = rtl ? advance - w1 : w0;
          const x1 = rtl ? advance - w0 : w1;
          emotionSpans.push({
            x0, x1,
            color: adaptEmotionColorForSurface(r.color, { paperHex: colors[0], minContrast: 4.3 }),
          });
        }
      }
      rowsSpec.push({ font: activeFont, label, rtl, advance, pairColors: [colors[1], sung], emotionSpans });
      const stagger = parts.length === 2 && role === 'chorus' ? (i ? -1 : 1) : 0;
      const cx = this.axis + stagger * Math.min(w * 0.075, Math.max(0, (usable - advance) * 0.40));
      const cy = baseY + (i - (parts.length - 1) * 0.5) * px * leading;
      return { from, to, advance, cx, cy, emotionSpans };
    });
    ctx.letterSpacing = '0px';
    return {
      w, h, chart, colors, hasScene, rowsSpec, fontSpacing, px,
      base: {
        index, px, width, rtl, timeline, text, rows, family, subtitles, secondCaption,
        scene: null, sceneHeight, sung, credit, style, colors, sub, base: baseY,
      },
    };
  }

  buildLine(index) {
    const line = this.lines[index];
    const text = lineText(line);
    const ctx = this.ctx;
    const w = this.ink.width, h = this.ink.height;
    const family = this.viewContainer.style.getPropertyValue('--vis-font-family')
      || '"Noto Sans SC", "Microsoft YaHei", sans-serif';
    const size = Number(this.settings.fontSize) || 1;
    const cue = this.getLineDirection(index);
    const credit = creditParts(text);
    const chart = chartForLine(text,cue?.sectionRole,cue);
    const role = cue?.sectionRole;
    const style = credit ? 'credit' : role==='chorus' || chart.moon ? 'indigo'
      : role==='bridge' || chart.subject==='garden' ? 'field'
      : (cue?.pairSlot===1 || Math.floor(index/2)%2) ? 'reverse' : 'natural';
    const colors = style==='indigo'
      ? [this.palette[1], '#fff0d8', '#ffb151', '#d1984c', '#87a99a', '#61849a'] : this.palette;
    const usable = this.textWidth;
    const portrait = h>w*.88;
    const measure = s => ctx.measureText(s).width;
    const capSize = Math.min(h*.033,w*.039);
    ctx.letterSpacing = '0px';
    ctx.font = `500 ${capSize}px ${family}`;
    const subtitles = [];
    const captions = credit ? [] : [this.settings.showTranslation !== false && line.translation,
      this.settings.showRomaji !== false && line.romaji];
    let capWidth = 1, secondCaption = -1;
    for (const caption of captions) {
      if (!caption || caption===text) continue;
      const str = String(caption).trim();
      if (!str) continue;
      const n = Math.min(portrait ? 3 : 2,Math.ceil(measure(str)/usable));
      const lines = wovenRows(str,n,measure).map(s=>s.trim());
      capWidth = Math.max(capWidth,...lines.map(measure));
      if (subtitles.length) secondCaption = subtitles.length;
      subtitles.push(...lines);
    }
    const scale = size>4 ? size/24 : size;
    const font = px => `600 ${px}px ${family}`;
    const tracking = eastAsian.test(text) ? .056 : 0;
    let parts = credit ? [credit.names] : refrainRows(text,role);
    const fs = (credit ? Math.min(w*.064,h*.082) : parts.length>1
      ? Math.min(w*.16,h*.206) : Math.min(w*.106,h*.155))*scale;
    ctx.font = font(fs);
    ctx.letterSpacing = (tracking*fs)+'px';
    if (!credit && parts.length===1) {
      const count = Math.min(portrait ? 3 : 2,Math.ceil(measure(text)*.68/usable));
      parts = wovenRows(text,count,measure);
    }
    const widest = Math.max(1,...parts.map(part=>measure(part.trim())));
    const scene = !text || credit || this.settings.weaveScene===false ? null : knitScene(w,h,chart,colors);
    const span = Math.max(1,this.geometry.hem-this.safeTop-h*.018);
    // Give the entire picture a berth *above* transport, even for a
    // two-line refrain or a portrait screen with bilingual captions.
    const sceneHeight = scene ? Math.round(Math.min(scene.height,span*(scene.abstract ? .23 :
      parts.length>1 && subtitles.length ? .292 : .385))) : 0;
    const room = span-sceneHeight;
    const sub = Math.min(capSize,capSize*usable/capWidth,room*.40/(1.27*Math.max(1,subtitles.length)));
    const capBlock = (subtitles.length*1.27+(secondCaption>=0 ? .23 : 0))*sub;
    const leading = 1.135;
    const px = Math.max(1,Math.min(fs,fs*usable/widest,(room-capBlock)/(parts.length*leading+.18)));
    ctx.font = font(px);
    ctx.letterSpacing = (tracking*px)+'px';
    const width = measure(credit?.names || text);
    const timeline = weaveTimeline(line, text, measure,
      this.lines[index+1] ? startOf(this.lines[index+1]) : Infinity);
    const rtl = /[\u0590-\u08ff]/.test(text);
    const base = this.safeTop+(room-capBlock)*.5+(credit ? h*.04 : 0);
    const custom = this.settings.highlightColor;
    const sung = custom && custom !== '#ffffff' ? custom : colors[2];
    const emoWords = credit ? [] : resolveActiveEmotionWords(this.aiData);
    const emoRanges = emoWords.length ? buildWordColorRanges(text, emoWords) : [];
    const canMeasureEmo = !(rtl && /[A-Za-z\u00c0-\u024f0-9]/u.test(text));
    let prefix = '';
    const rows = parts.map((part,i)=>{
      const label = part.trim();
      const leadOffset = part.indexOf(label);
      const rowCharStart = prefix.length + leadOffset;
      const from = measure(prefix+part.slice(0,leadOffset));
      prefix += part;
      const to = measure(prefix.trimEnd());
      const advance = measure(label);
      const emotionSpans = [];
      if (emoRanges.length && canMeasureEmo && label.length) {
        const rowCharEnd = rowCharStart + label.length;
        for (const r of emoRanges) {
          const a = Math.max(r.startOffset, rowCharStart);
          const b = Math.min(r.endOffset, rowCharEnd);
          if (b <= a) continue;
          const w0 = measure(label.slice(0, a - rowCharStart));
          const w1 = measure(label.slice(0, b - rowCharStart));
          if (w1 <= w0) continue;
          const x0 = rtl ? advance - w1 : w0;
          const x1 = rtl ? advance - w0 : w1;
          emotionSpans.push({
            x0, x1,
            color: adaptEmotionColorForSurface(r.color, { paperHex: colors[0], minContrast: 4.3 }),
          });
        }
      }
      const knit = knitLine(ctx.font,label,rtl,advance,px,[colors[1],sung],ctx.letterSpacing,emotionSpans);
      const stagger = parts.length===2 && role==='chorus' ? (i ? -1 : 1) : 0;
      const cx = this.axis+stagger*Math.min(w*.075,Math.max(0,(usable-advance)*.40));
      const cy = base+(i-(parts.length-1)*.5)*px*leading;
      return {from,to,advance,...knit,cx,cy,emotionSpans};
    });
    ctx.letterSpacing = '0px';
    return { index, px, width, rtl, timeline, text, rows, family, subtitles, secondCaption, scene, sceneHeight,
      sung, credit, style, colors, sub, base };
  }

  onUpdate(ms, _seconds, index) {
    this.ms = ms;
    const emoStamp = emotionWordsStamp(this.aiData);
    if (emoStamp !== this._emotionStamp) {
      this._emotionStamp = emoStamp;
      this.layout = this.neighbour = null;
      this.lastPaint = null;
    }
    if (this.lastPaint !== null && (this.layout?.index ?? -1) === index && ms >= this.lastPaint
      && ms - this.lastPaint < (this.low ? 32 : 15)) return;
    this.lastPaint = ms;
    const motion = this.reduced || (ms === 0 && this.container.classList.contains('preview-player'))
      ? 0 : Number(this.settings.weaveMotion ?? 1);
    const beat = this.musicalFrame?.beatKick || 0;
    const change = rollWindow(this.lines,index,ms,motion);
    if (index<0) {
      this.layout = null;
      this.viewContainer.removeAttribute('aria-label');
      this.ctx.clearRect(0,0,this.ink.width,this.ink.height);
      // Leave the real track heading alone while data is pending. During
      // an instrumental lead-in, show only the unvoiced first landscape.
      if (this.lines.length && this.settings.weaveScene!==false) {
        if (this.neighbour?.index!==0) this.neighbour = this.buildLine(0);
        this.paintCloth(this.neighbour,ms,motion);
        this.paintScene(this.neighbour,0,ms,motion,beat);
      } else this.paintCloth(null,ms,motion);
      return;
    }
    if (this.layout?.index!==index) {
      const prior = this.layout;
      this.layout = this.neighbour?.index===index ? this.neighbour : this.buildLine(index);
      this.neighbour = prior;
      this.viewContainer.setAttribute('aria-label',this.layout.text);
      this._schedulePrebuildNext(index + 1);
    }
    if (!change) {
      this.paint(this.layout,ms,motion,beat);
      this.paintBorder(ms,motion);
      return;
    }
    const other = change.incoming===index ? index-1 : index+1;
    if (this.neighbour?.index!==other) this.neighbour = this.buildLine(other);
    const incoming = change.incoming===index ? this.layout : this.neighbour;
    const outgoing = change.incoming===index ? this.neighbour : this.layout;
    change.rtl = outgoing.rtl;
    // On a single-syllable exchange a screen-wide fade would close almost
    // every stroke at once. Pass across the actual letter bounds instead.
    const widest = Math.max(...outgoing.rows.map(r=>r.advance),...incoming.rows.map(r=>r.advance));
    if (widest>0 && widest<this.ink.width*.42) {
      change.letterWidth = widest*1.16;
      change.letterLeft = this.axis-change.letterWidth*.5;
    }
    // Both dyes share the current warp position, even while seeking.
    if (outgoing.style!==incoming.style) {
      this.paintCloth(outgoing,ms,motion);
      this.previousCloth ??= surface(this.cloth.width,this.cloth.height);
      this.previousCloth.getContext('2d').drawImage(this.cloth,0,0);
    }
    this.paintCloth(incoming,ms,motion);
    if (outgoing.style!==incoming.style) {
      blendCloth(this.cloth.getContext('2d'),this.previousCloth,change);
    }
    if (!incoming.credit && !outgoing.credit && change.boundary-outgoing.timeline.end<1700) {
      const w = change.letterWidth || this.cloth.width;
      const seam = seamPosition(change.phase);
      const x = (change.letterLeft || 0)+w*(change.rtl ? seam : 1-seam);
      const offset = w*(change.rtl ? -.085 : .085);
      const from = looseEnd(outgoing,!change.rtl,x-offset);
      const to = looseEnd(incoming,change.rtl,x+offset);
      returnYarn(this.cloth.getContext('2d'),from,to,change,
        outgoing.sung,motion,incoming.sung);
    }
    this.paint(outgoing,Math.min(ms,change.boundary),motion,beat,change,false);
    this.paint(incoming,Math.max(ms,change.boundary),motion,beat,change,true);
    this.paintBorder(ms,motion);
  }

  paintBorder(ms,motion) {
    if (!this.border) return;
    const {index,timeline,width} = this.layout;
    const progress = motion && width ? timeline.position(ms)/width : 1;
    const elapsed = ms-timeline.end;
    const finish = index===this.lines.length-1 && elapsed>1050
      ? (motion ? clamp((elapsed-1050)/2200) : 1) : 0;
    this.border(this.cloth.getContext('2d'),index,progress,this.isRtlLyrics,finish,this.bandTop);
  }

  paintCloth(layout,ms,motion) {
    const {style='natural',colors=this.palette} = layout || {};
    if (!this.fabrics.has(style)) {
      const roll = createRoll(this.cloth,this.geometry,colors,this.draft,style);
      if (this.fabrics.size>=2) this.fabrics.delete(this.fabrics.keys().next().value);
      this.fabrics.set(style,roll);
    }
    this.fabrics.get(style)(ms,motion);
  }

  paintScene(layout,progress,ms,motion,beat,change=null,incoming=false) {
    const {scene,sceneHeight,rtl} = layout;
    if (!scene || !sceneHeight) return;
    const ctx = this.ctx;
    const top = this.geometry.hem-sceneHeight;
    ctx.save();
    if (change) {
      // Advance the landscape with the same seam as the letters. A plain
      // crossfade leaves doubled roofs and ghosts of stars on the linen.
      const w = this.ink.width;
      const seam = clamp(seamPosition(change.phase));
      const x = Math.round(w*(change.rtl ? seam : 1-seam));
      ctx.beginPath();
      if (incoming===change.rtl) ctx.rect(0,top,x,sceneHeight);
      else ctx.rect(x,top,w-x,sceneHeight);
      ctx.clip();
    }
    ctx.translate(0,top);
    ctx.scale(1,sceneHeight/scene.height);
    drawScene(ctx,scene,scene.height,motion ? clamp(progress) : 1,rtl,ms,motion,beat);
    ctx.restore();
  }

  paint(layout,ms,motion,beat,change=null,incoming=false) {
    if (!change) this.paintCloth(layout,ms,motion);
    const ctx = this.ctx;
    const w = this.ink.width, h = this.ink.height;
    if (!incoming) ctx.clearRect(0,0,w,h);
    if (!layout) return;
    const { index, px, width, rtl, timeline, text, rows, family, subtitles, credit, colors } = layout;
    if (!text || !width) return;
    const position = timeline.position(ms);
    this.paintScene(layout,position/width,ms,motion,beat,change,incoming);
    const nextStart = this.lines[index+1] ? startOf(this.lines[index+1]) : Infinity;
    const rest = nextStart-timeline.end;
    const canLift = !credit || (this.border && index===this.lines.length-1);
    const lift = canLift && rest>1700 ? (motion ? smooth(clamp((ms-timeline.end-400)/650)) :
      (ms-timeline.end>1050 ? 1 : 0)) : 0;
    if (lift>=1) return;
    const {sub,base} = layout;
    const y = base-lift*h*.19;
    ctx.save();
    ctx.globalAlpha = 1-lift;
    const labelAlpha = change ? stitchHandoff(change.phase,.5,incoming) : 1;
    if (credit) {
      ctx.save();
      ctx.globalAlpha *= labelAlpha;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `500 ${Math.min(w*.024,h*.035)}px ${family}`;
      ctx.letterSpacing = Math.min(w,h)*.008+'px';
      ctx.fillStyle = colors[2];
      ctx.fillText(credit.role,this.axis,y-h*.108,this.textWidth);
      ctx.restore();
    }
    for (const row of rows) {
      const {from,to,advance,stitches,cx} = row;
      const cy = row.cy-lift*h*.19;
      const ratio = credit ? 0 : clamp((position-from)/Math.max(1,to-from));
      const left = Math.round(cx-stitches[0].width/2);
      const top = Math.round(cy-stitches[0].height/2);
      const head = rtl ? 1-ratio : ratio;
      const cut = head<=0 ? 0 : head>=1 ? w : Math.round(cx+(head-.5)*advance);
      const pitch = row.pitch;
      for (let k=0;k<2;k++) {
        if ((k===0 && ratio===1) || (k===1 && !ratio)) continue;
        ctx.save();
        ctx.beginPath();
        const before = rtl ? k===0 : k===1;
        // Each course changes yarn at its own nearest stitch. Clip the
        // paired, already-shaped strips to exactly complementary regions.
        if (motion && cut>0 && cut<w && pitch>2) {
          for (let r=0;r<stitches[0].height;r+=pitch) {
            const phase = r/pitch;
            const n = courseFront((cut-left)/pitch,phase);
            const boundary = left+n*pitch;
            ctx.rect(before ? 0 : boundary,top+r,before ? boundary : w-boundary,pitch);
          }
        } else ctx.rect(before ? 0 : cut,0,before ? cut : w-cut,h);
        ctx.clip();
        drawLoops(ctx,stitches[k],left,top,change,incoming,change?.rtl,px);
        ctx.restore();
      }
      if (!change && motion && pitch>2 && ratio>0 && ratio<1 && this.musicalFrame) {
        const textLeft = cx - advance * .5;
        const hitEmo = row.emotionSpans?.find(s => cut >= textLeft + s.x0 && cut <= textLeft + s.x1);
        workingLoops(ctx,row,left,top,cut,rtl,hitEmo ? hitEmo.color : layout.sung,motion,this.musicalFrame);
      }
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = colors[1];
    ctx.globalAlpha *= labelAlpha;
    ctx.font = `500 ${sub}px ${family}`;
    let subY = rows.at(-1).cy-lift*h*.19+px*.64+sub*.71;
    for (let i=0;i<subtitles.length;i++) {
      if (i===layout.secondCaption) {
        subY += sub*.23;
        ctx.globalAlpha *= .84;
      }
      ctx.fillText(subtitles[i],this.axis,subY,this.textWidth);
      subY += sub*1.27;
    }
    ctx.restore();
  }
}
