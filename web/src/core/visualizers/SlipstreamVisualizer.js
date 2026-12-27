import { VisualizerBase } from './VisualizerBase.js';
import { compileSlipstream, slipstreamAt } from './slipstreamClock.js';
import { layoutSlipstream, paintSlipstreamLyrics } from './slipstreamType.js';
import { paintSlipstream, paintSlipstreamRoom, slipstreamSilk } from './slipstreamSilk.js';

export class SlipstreamVisualizer extends VisualizerBase {
  getModeId() { return 'slipstream'; }

  onInit() {
    this.cues = [];
    this.ms = 0;
    this.models = new Map();
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'slipstream-surface';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.alt = document.createElement('div');
    this.alt.className = 'slipstream-readable';
    this.alt.dir = 'auto';
    this.alt.translate = false;
    this.viewContainer.append(this.canvas, this.alt);
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    this.room = document.createElement('canvas');
    this.roomCtx = this.room.getContext('2d', { alpha: false });
    this.reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.topBar = this.container.querySelector('.top-action-buttons');
    this.bottomBar = this.container.querySelector('.bottom-control-bar');
    this.offsetRail = this.container.querySelector('.lyric-offset-control');
    this.resize = new ResizeObserver(() => this.handleResize());
    this.resize.observe(this.viewContainer);
    if (this.topBar) this.resize.observe(this.topBar);
    if (this.bottomBar) this.resize.observe(this.bottomBar);
    if (this.offsetRail) this.resize.observe(this.offsetRail);
    this.refreshText = () => this.invalidate();
    this.refreshMotion = () => {
      this.frameKey = '';
      this.update(this.ms / 1000);
    };
    document.fonts?.addEventListener('loadingdone', this.refreshText);
    this.reduce.addEventListener('change', this.refreshMotion);
  }

  onLyricsLoaded() {
    this.cues = compileSlipstream(this.lines, index => this.getLineDirection(index));
    this.invalidate();
  }

  onMusicalDirectionUpdated() {
    this.cues = compileSlipstream(this.lines, index => this.getLineDirection(index));
    this.frameKey = '';
    this.update(this.ms / 1000);
  }

  onApplySettings() {
    this.invalidate();
  }

  setPerfConfig() {
    this.handleResize();
  }

  invalidate() {
    this.models.clear();
    this.frameKey = '';
    this.update(this.ms / 1000);
  }

  onResize() {
    if (!this.ctx || !this.roomCtx) return;
    const w = this.viewContainer.clientWidth, h = this.viewContainer.clientHeight;
    if (!w || !h) return;
    const low = document.documentElement.classList.contains('is-software-renderer') ||
      document.body.matches('.perf-low, .perf-minimal');
    const origin = this.viewContainer.getBoundingClientRect();
    const top = this.topBar?.getBoundingClientRect();
    const bottom = this.bottomBar?.getBoundingClientRect();
    const offset = this.offsetRail?.offsetWidth || 0;
    const workspace = this.container.classList.contains('player-container') && document.body.classList.contains('aria-ws-ready');
    const clearance = Math.min(w * .19, Math.max(offset + 15, workspace ? 67 : 0, w * .085));
    const hi = top?.height ? Math.min(h * .36, Math.max(h * .09, top.bottom - origin.top + 7)) : h * .1;
    const lo = bottom?.height ? Math.max(h * .49, Math.min(h * .89, bottom.top - origin.top - 8)) : h * .88;
    const viewport = {
      width: w, height: h, cx: w * .5, cy: (hi + lo) * .5,
      maxWidth: Math.max(65, w - clearance * 2), maxHeight: Math.max(57, (lo - hi) * .86),
    };
    const ratio = Math.min(window.devicePixelRatio || 1, low ? 1 : 1.55, Math.sqrt(1350000 / (w * h)));
    const sizeKey = [w, h, ratio, low, Math.round(viewport.cy), Math.round(viewport.maxHeight), clearance].join(':');
    if (sizeKey === this.sizeKey) return;
    this.sizeKey = sizeKey;
    this.low = low;
    this.viewport = viewport;
    this.canvas.width = this.room.width = Math.max(1, Math.round(w * ratio));
    this.canvas.height = this.room.height = Math.max(1, Math.round(h * ratio));
    for (const ctx of [this.ctx, this.roomCtx]) ctx.setTransform(this.canvas.width / w, 0, 0, this.canvas.height / h, 0, 0);
    paintSlipstreamRoom(this.roomCtx, w, h, this.low);
    this.invalidate();
  }

  visualFor(index) {
    if (index < 0) return null;
    if (this.models.has(index)) return this.models.get(index);
    const line = this.cues[index]?.line;
    if (!line) return null;
    const stored = Number(this.settings.fontSize) || 1;
    const family = this.viewContainer.style.getPropertyValue('--vis-font-family');
    const layout = layoutSlipstream(this.ctx, line, this.viewport, {
      fontSize: stored > 4 ? stored / 36 : stored, fontFamily: family,
      showTranslation: this.settings.showTranslation !== false,
      showRomaji: this.settings.showRomaji === true,
    });
    const { width, height } = this.viewport;
    const silk = slipstreamSilk(this.ctx, layout, width, height, this.low);
    const result = { layout, silk };
    if (this.models.size >= 5) this.models.delete(this.models.keys().next().value);
    this.models.set(index, result);
    return result;
  }

  update(timeSec = 0) {
    if (!this.viewContainer || !this.viewport || !Number.isFinite(timeSec)) return;
    this.ms = Math.max(0, timeSec * 1000);
    const reduced = this.reduce.matches;
    const frame = slipstreamAt(this.cues, this.ms, reduced);
    const cue = this.cues[frame.i];
    const { width, height } = this.viewport;
    const step = this.low ? 47 : 30;
    const bucket = Math.floor(this.ms / step);
    const t = Math.max(cue?.start ?? 0, bucket * step);
    const textOnly = !cue || frame.retreat >= .99;
    const keys = (reduced || textOnly ? '' : bucket) + ':' + frame.i + ':' + frame.showText + ':' +
      (reduced ? Math.round(frame.retreat * 5) + ':' + Math.round(frame.energy * 3) : '');
    const current = this.visualFor(frame.i);
    this.activeLineIndex = cue?.index ?? -1;
    if (frame.showText && current) {
      const alt = [current.layout.text, ...current.layout.notes.map(note => note.text)].join(' ');
      if (alt !== this.alt.textContent) this.alt.textContent = alt;
    } else if (this.alt.textContent) this.alt.textContent = '';
    const old = !reduced && frame.settled < 1 ? this.visualFor(frame.previous) : null;
    // Reduced motion keeps the fabric still, but a real word can still change color.
    const lyricMs = reduced ? this.ms : t;
    const wordState = current?.layout.words.filter(word => word.start <= lyricMs).length ?? 0;
    const frameKey = reduced ? keys + ':' + wordState : keys;
    if (frameKey === this.frameKey) return;
    this.frameKey = frameKey;
    this.ctx.drawImage(this.room, 0, 0, width, height);
    if (!current) return;
    const art = reduced ? frame : slipstreamAt(this.cues, t, false);
    paintSlipstream(this.ctx, current.silk, t / 1000, {
      energy: art.energy, retreat: art.retreat, settle: art.settled, previous: old?.silk, reduced,
    });
    if (frame.showText) paintSlipstreamLyrics(this.ctx, current.layout, lyricMs, reduced);
  }

  destroy() {
    this.resize?.disconnect();
    this.reduce?.removeEventListener('change', this.refreshMotion);
    document.fonts?.removeEventListener('loadingdone', this.refreshText);
    if (this.room) this.room.width = this.room.height = 0;
    this.models.clear();
    this.cues = [];
    super.destroy();
  }
}
