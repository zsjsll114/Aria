import { VisualizerBase } from './VisualizerBase.js';
import { getAcousticDirectorContext } from '../musicalDirector.js';
import { compileLinebreak, linebreakAt } from './linebreakTimeline.js';
import { linebreakShotAt } from './linebreakScore.js';
import { layoutLinebreak, linebreakComposition } from './linebreakType.js';
import { linebreakInk, paintLinebreakPaper } from './linebreakScene.js';
import { inkSnapshotKey, paintLinebreak } from './linebreakPrint.js';
import { emotionWordsStamp, resolveActiveEmotionWords } from './wordColoring.js';

function knownChoruses(ai) {
  const acoustic = getAcousticDirectorContext().chorusSegments;
  return [ai?.chorusSegments, acoustic, globalThis.fullChorusSegments, globalThis.currentChorusSegments]
    .find(list => Array.isArray(list) && list.length > 0) || [];
}

export class LinebreakVisualizer extends VisualizerBase {
  getModeId() { return 'linebreak'; }

  onInit() {
    this.cues = [];
    this.ms = 0;
    this._emotionStamp = '';
    this.layouts = new Map();
    this.paper = document.createElement('canvas');
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'linebreak-print';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.reader = document.createElement('div');
    this.reader.className = 'linebreak-text';
    this.reader.dir = 'auto';
    this.reader.translate = false;
    this.viewContainer.append(this.canvas, this.reader);
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.topBar = this.container.querySelector('.top-action-buttons');
    this.bottomBar = this.container.querySelector('.bottom-control-bar');
    this.offsetControl = this.container.querySelector('.lyric-offset-control');
    this.ro = new ResizeObserver(() => this.handleResize());
    this.ro.observe(this.viewContainer);
    if (this.topBar) this.ro.observe(this.topBar);
    if (this.bottomBar) this.ro.observe(this.bottomBar);
    if (this.offsetControl) this.ro.observe(this.offsetControl);
    this.refreshMotion = () => { this.key = ''; this.update(this.ms / 1000); };
    this.refreshFont = () => this.invalidate();
    this.reduced.addEventListener('change', this.refreshMotion);
    document.fonts?.addEventListener('loadingdone', this.refreshFont);
  }

  onLyricsLoaded() {
    this.cues = compileLinebreak(this.lines, knownChoruses(this.aiData), this.direction);
    this.invalidate();
  }

  onMusicalDirectionUpdated() {
    const refined = compileLinebreak(this.lines, knownChoruses(this.aiData), this.direction);
    if (refined.length !== this.cues.length || refined.some((cue, i) => cue.kind !== this.cues[i]?.kind ||
      cue.shot !== this.cues[i]?.shot || cue.shotStart !== this.cues[i]?.shotStart ||
      cue.shotEnd !== this.cues[i]?.shotEnd)) {
      this.cues = refined;
      this.invalidate();
    }
  }

  setPerfConfig() { this.handleResize(); }

  onApplySettings() { this.invalidate(); }

  invalidate() {
    this.layouts.clear();
    this.key = '';
    this.update(this.ms / 1000);
  }

  onResize() {
    if (!this.ctx) return;
    const stage = this.viewContainer;
    const width = stage.clientWidth, height = stage.clientHeight;
    if (width < 1 || height < 1) return;
    const bounds = stage.getBoundingClientRect();
    const topBar = this.topBar?.getBoundingClientRect();
    const bottomBar = this.bottomBar?.getBoundingClientRect();
    const workspace = this.container.classList.contains('player-container') &&
      document.body.classList.contains('aria-ws-ready');
    const offset = this.offsetControl?.offsetWidth || 0;
    // Reserve the collapsed rail, not a drawer temporarily expanded by hover.
    const rail = workspace ? document.getElementById('ariaWsRail')?.offsetWidth : 0;
    const railInset = workspace ? (rail && rail <= 96 ? rail : 56) + 20 : 0;
    const gutter = Math.min(width * .24, Math.max(width * .098, offset + 16, railInset));
    const top = topBar?.height ? Math.min(height * .40, Math.max(height * .07, topBar.bottom - bounds.top + 7)) : height * .1;
    const bottom = bottomBar?.height ? Math.max(top + 34, Math.min(height * .92, bottomBar.top - bounds.top - 7)) : height * .87;
    const low = document.documentElement.classList.contains('is-software-renderer') ||
      document.body.matches('.perf-low, .perf-minimal');
    const ratio = Math.min(window.devicePixelRatio || 1, low ? 1 : 2, Math.sqrt((low ? 1450000 : 2800000) / (width * height)));
    const left = Math.round(gutter), right = Math.round(width - gutter);
    const key = [width, height, ratio, left, right, Math.round(top), Math.round(bottom), low].join('/');
    if (key === this.sizeKey) return;
    this.sizeKey = key;
    this.viewport = { width, height, left, right, top: Math.round(top), bottom: Math.round(bottom) };
    this.low = low;
    this.canvas.width = Math.max(1, Math.round(width * ratio));
    this.canvas.height = Math.max(1, Math.round(height * ratio));
    this.ctx.setTransform(this.canvas.width / width, 0, 0, this.canvas.height / height, 0, 0);
    this.paper.width = this.canvas.width;
    this.paper.height = this.canvas.height;
    this.paperKey = '';
    this.invalidate();
  }

  modelFor(index, kind, canLead) {
    const cue = this.cues[index];
    if (!cue || kind === 'empty') return null;
    const key = index + ':' + kind + ':' + canLead;
    if (this.layouts.has(key)) return this.layouts.get(key);
    const previous = this.cues[index - 1];
    const prior = canLead && previous?.kind === kind ? previous : null;
    const stored = Number(this.settings.fontSize) || 1;
    const layout = layoutLinebreak(this.ctx, cue, prior, kind, this.viewport, {
      fontSize: stored > 4 ? stored / 36 : stored,
      fontFamily: this.viewContainer.style.getPropertyValue('--vis-font-family'),
      showTranslation: this.settings.showTranslation !== false,
      showRomaji: this.settings.showRomaji !== false,
      emotionWords: resolveActiveEmotionWords(this.aiData),
    });
    if (this.layouts.size >= 7) this.layouts.delete(this.layouts.keys().next().value);
    this.layouts.set(key, layout);
    return layout;
  }

  update(currentTimeSec = 0) {
    if (!this.ctx || !this.viewport || !Number.isFinite(currentTimeSec)) return;
    const emoStamp = emotionWordsStamp(this.aiData);
    if (emoStamp !== this._emotionStamp) {
      this._emotionStamp = emoStamp;
      this.layouts.clear();
      this.key = '';
    }
    this.ms = Math.max(0, currentTimeSec * 1000);
    const hit = linebreakAt(this.cues, this.ms);
    const cue = this.cues[hit.index];
    const { shot, shotStart, shotEnd } = linebreakShotAt(this.cues, hit, this.ms);
    const reduced = this.reduced.matches;
    const step = this.low ? 44 : 28;
    const sample = reduced ? this.ms : Math.max(cue?.start ?? 0, Math.floor(this.ms / step) * step);
    const layout = this.modelFor(hit.index, hit.kind, hit.canLead);
    this.activeLineIndex = cue?.source ?? -1;
    const amount = reduced ? Number(hit.kind === 'press') : Math.round(hit.amount * 60) / 60;
    const ink = inkSnapshotKey(layout, sample, reduced, this.low);
    const motionStep = this.low ? 125 : 36;
    const elapsed = reduced ? 0 : Math.floor(Math.max(0, this.ms - shotStart) / motionStep) * motionStep;
    const progress = reduced ? .5 : Math.min(1, elapsed / Math.max(1, shotEnd - shotStart));
    // Seekable motion: the shot travels across a phrase, the lyric enters on its own cue.
    const age = !reduced && !this.low && layout && hit.kind !== 'echo' && cue.end - cue.start >= 720
      ? Math.min(720, sample - cue.start) : 720;
    const key = [hit.index, hit.kind, shot, amount, reduced, ink, elapsed, age].join(':');
    if (key === this.key) return;
    this.key = key;

    const scene = layout?.scene ?? linebreakComposition(this.viewport, this.isRtlLyrics, shot);
    const paperKey = shot + ':' + scene.isRtl;
    if (this.paperKey !== paperKey) {
      const paperCtx = this.paper.getContext('2d', { alpha: false });
      paperCtx.setTransform(this.ctx.getTransform());
      paintLinebreakPaper(paperCtx, scene, this.low);
      this.paperKey = paperKey;
      this.reader.style.color = linebreakInk(shot).navy;
    }
    if (this.readerLayout !== layout) {
      this.readerLayout = layout;
      this.reader.textContent = layout ? [
        cue.text,
        hit.kind !== 'echo' && this.settings.showTranslation !== false ? cue.translation : '',
        hit.kind !== 'echo' && this.settings.showRomaji !== false ? cue.romaji : '',
      ].filter(Boolean).join('\n') : '';
      this.reader.classList.toggle('linebreak-overflow', Boolean(layout?.overflow));
      if (layout?.overflow) {
        this.reader.tabIndex = 0;
        this.reader.style.inset = [scene.top, scene.width - scene.right, scene.height - scene.bottom, scene.left]
          .map(n => n + 'px').join(' ');
        this.reader.scrollTop = 0;
      } else {
        this.reader.removeAttribute('tabindex');
        this.reader.style.removeProperty('inset');
      }
    }
    paintLinebreak(this.ctx, this.paper, scene, layout, {
      amount, ms: sample, reduced, time: elapsed / 1000, age, progress,
      turn: !reduced && !this.low && shotStart > 0 ? Math.min(1, elapsed / 540) : 1,
    });
  }

  destroy() {
    this.ro?.disconnect();
    this.reduced?.removeEventListener('change', this.refreshMotion);
    document.fonts?.removeEventListener('loadingdone', this.refreshFont);
    this.layouts.clear();
    this.cues = [];
    this.readerLayout = null;
    this.paper.width = this.paper.height = 0;
    super.destroy();
  }
}
