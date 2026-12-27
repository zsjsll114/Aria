import { VisualizerBase } from './VisualizerBase.js';
import { getActiveAudio, registerAudioListener, unregisterAudioListener } from '../dualDeck.js';
import { translatePhrase as tx } from '../i18n.js';
import { logCatch } from '../../services/log.js';
import { buildEchoRoute, cueAt, seekSeconds, surveyPlaces, timedWords, wordInkAt } from './echoRoute.js';
import { makePlate, papers } from './echoPlate.js';
import { paintEcho, planEchoTrail, timeCode } from './echoChart.js';
import {
  adaptEmotionColorForSurface,
  buildWordColorRanges,
  emotionWordsStamp,
  resolveActiveEmotionWords,
} from './wordColoring.js';

function element(parent, tag, cls, text = '') {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  parent.appendChild(el);
  return el;
}

function button(parent, cls, title, action) {
  const el = element(parent, 'button', cls);
  el.type = 'button';
  nameButton(el, title);
  el.addEventListener('click', action);
  return el;
}

function nameButton(btn, label) {
  btn.title = label;
  btn.setAttribute('aria-label', label);
}

function optionalText(text, enabled, skip) {
  const s = typeof text === 'string' ? text.trim() : '';
  return enabled !== false && s !== '//' && !skip.includes(s) ? s : '';
}

function paperFor(settings) {
  const requested = settings.echoMapPaper;
  if (Object.hasOwn(papers, requested)) return papers[requested];
  const theme = document.documentElement.getAttribute('data-aria-mod-mode');
  const light = theme ? theme === 'light' : document.body.classList.contains('light-theme');
  return light ? papers.atlas : papers.blue;
}

const deckEvents = ['pause', 'play', 'ended', 'durationchange', 'seeked'];
const audioDeck = () => getActiveAudio() || globalThis.audio;
const readOnly = () => Boolean(globalThis.Aria?.__npActive?.());

/**
 * Echo Map. The chart is a static terrain plate + a projected route. Captions
 * and buttons stay in screen space. All motion is driven by the manager's
 * corrected lyric clock; there is no second timer or private playback loop.
 */
export class EchoMapVisualizer extends VisualizerBase {
  getModeId() { return 'echomap'; }

  onInit() {
    const stage = this.viewContainer;
    this.preview = this.container.classList.contains('preview-player');
    this.poster = Boolean(this.container.closest('#ariaPosterOffscreenHost'));
    this.live = !this.preview && !this.poster;
    this.pins = new Map();
    this.ms = 0;
    this.route = buildEchoRoute([]);
    this.ink = [];
    this._emotionStamp = '';
    this.posterCue = null;
    this.paper = paperFor(this.settings);
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.low = document.documentElement.classList.contains('is-software-renderer') ||
      document.body.matches('.perf-low, .perf-minimal');
    this.canvas = element(stage, 'canvas', 'echo-map');
    this.canvas.setAttribute('aria-hidden', 'true');
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    this.caption = element(stage, 'div', 'echo-caption');
    this.caption.setAttribute('role', 'group');
    this.caption.setAttribute('aria-label', tx('当前歌词'));
    this.copy = element(this.caption, 'div', 'echo-text');
    this.original = element(this.copy, 'div', 'echo-original');
    this.translation = element(this.copy, 'div', 'echo-translation');
    this.romaji = element(this.copy, 'div', 'echo-romaji');
    for (const el of this.copy.children) el.dir = 'auto';

    if (this.live) this._buildNavigation();
    this.redraw = () => this._invalidate();
    this.reflow = () => this.handleResize();
    this.refreshDeck = e => {
      if (e.type === 'play' || e.type === 'pause' || e.type === 'ended') this.forceOverview = null;
      this._invalidate();
    };
    this.refreshLanguage = () => {
      this.caption.setAttribute('aria-label', tx('当前歌词'));
      this._resetPins();
      this._closeIndex(false);
      this._invalidate();
    };
    this.themeObserver = new MutationObserver(() => {
      if (this.paper !== paperFor(this.settings)) this._invalidate();
    });
    this.resizeObserver = new ResizeObserver(this.reflow);
  }

  _buildNavigation() {
    const stage = this.viewContainer;
    this.tools = element(stage, 'div', 'echo-tools');
    this.overviewButton = button(this.tools, 'echo-overview', tx('查看全图'), () => {
      this.forceOverview = !this.overview;
      this._closeIndex(false);
      this._invalidate();
    });
    this.indexButton = button(this.tools, 'echo-list', tx('歌词索引'), e => this._openIndex(null, e.currentTarget));
    this.returnsButton = button(this.tools, 'echo-returns', tx('回声地标'), e => {
      const visit = this.route.visits[this.route.cues[this.at]?.visit];
      if (visit) this._openIndex(this.route.places[visit.place], e.currentTarget);
    });
    this.pinLayer = element(stage, 'div', 'echo-pins');
    this.index = element(stage, 'section', 'echo-index');
    this.index.hidden = true;
    this.indexTitle = element(this.index, 'div', 'echo-heading');
    this.closeBtn = button(this.index, 'echo-close', tx('收起索引'), () => this._closeIndex());
    this.closeBtn.textContent = '×';
    this.rows = element(this.index, 'div', 'echo-rows');
    this.index.addEventListener('keydown', e => this._navigateIndex(e));
    stage.addEventListener('pointerdown', e => {
      if (!this.index.hidden && !this.index.contains(e.target) && !this.tools.contains(e.target)) this._closeIndex(false);
    });
  }

  _navigateIndex(e) {
    if (e.altKey || e.metaKey || e.ctrlKey) return;
    const next = ['ArrowRight', 'ArrowDown'].includes(e.key);
    const prev = ['ArrowLeft', 'ArrowUp'].includes(e.key);
    if (next || prev || e.key === 'Home' || e.key === 'End') {
      const index = Array.prototype.indexOf.call(this.rows.children, e.target);
      const last = this.rows.children.length - 1;
      const i = e.key === 'Home' ? 0 : e.key === 'End' ? last : index + (next ? 1 : -1);
      this.rows.children[Math.min(last, Math.max(0, i))]?.focus();
    } else if (e.key === 'Escape') this._closeIndex();
    else if (e.key === 'Enter' || e.key === ' ') e.target.click();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  _openIndex(place, origin) {
    if (!this._canSeek()) return;
    if (!this.index.hidden && origin === this.origin) {
      this._closeIndex();
      return;
    }
    const route = this.route;
    this.origin = origin;
    this.rows.replaceChildren();
    const label = tx(place ? '此处的歌词' : '歌词索引');
    this.index.setAttribute('aria-label', label);
    this.indexTitle.textContent = label;
    nameButton(this.closeBtn, tx('收起索引'));
    this.rows.setAttribute('aria-label', tx('用左右键选句，按回车跳转'));
    const group = place ? place.visits.map(i => route.visits[i]) : route.visits;
    const children = document.createDocumentFragment();
    let focus;
    for (const visit of group) {
      const visits = route.places[visit.place].visits.length;
      for (let s = 0; s < visit.count; s++) {
        const i = visit.first + s;
        const cue = route.cues[i];
        const time = timeCode(seekSeconds(cue, this._offset()));
        const label = (visits > 1 ? '↺ ' + (visit.pass + 1) + ' / ' + visits + '   ' : '') + time;
        const row = button(children, 'echo-row', tx('跳到这句') + ' · ' + label + ' · ' + cue.text, () => this._seek(route, cue));
        row.dataset.cue = String(i);
        element(row, 'span', 'echo-stamp', label);
        element(row, 'span', 'echo-row-text', cue.text).dir = 'auto';
        if (i === this.at) {
          row.setAttribute('aria-current', 'true');
          focus = row;
        }
      }
    }
    this.rows.append(children);
    this.index.hidden = false;
    this._syncExpanded();
    const anchor = focus || this.rows.firstElementChild;
    anchor?.focus({ preventScroll: true });
    if (anchor) this.rows.scrollTop = anchor.offsetTop - this.rows.clientHeight * .4;
  }

  _syncExpanded() {
    for (const control of [this.indexButton, this.returnsButton]) {
      control.setAttribute('aria-expanded', String(!this.index.hidden && this.origin === control));
    }
  }

  _closeIndex(restoreFocus = true) {
    if (!this.index || this.index.hidden) return;
    this.index.hidden = true;
    this.rows.replaceChildren();
    this._syncExpanded();
    if (restoreFocus) (this.origin?.isConnected && !this.origin.hidden ? this.origin : this.indexButton).focus({ preventScroll: true });
    this.origin = null;
  }

  _offset() {
    return this.live ? Number(globalThis.lyricOffset) || 0 : 0;
  }

  _canSeek() {
    const manager = globalThis.mainVisManager;
    return this.live && this.isRunning && this.route.cues.length > 0 && !readOnly() &&
      this.generation === globalThis.playbackGeneration && this.liveLines === globalThis.lyrics &&
      (!manager || (manager.activeInstance === this && manager.lines === this.lines));
  }

  _seek(route, cue) {
    // Detached buttons can still receive keyboard activation after a track
    // switch or a source replacement within the same playback generation.
    if (route !== this.route || !this._canSeek()) return;
    const deck = audioDeck();
    if (!deck) return;
    const seconds = seekSeconds(cue, this._offset(), deck.duration);
    try {
      // Same active deck as the progress bar (HTML or native). The app's
      // seeked listener resets the smooth clock and updates both transports.
      deck.currentTime = seconds;
    } catch (e) {
      logCatch('echoMap', e);
      return;
    }
    this._closeIndex();
    this.update(seconds + this._offset() / 1000);
  }

  onLyricsLoaded() {
    const manager = this.live && globalThis.mainVisManager;
    const song = this.preview ? {} : manager && manager.activeInstance === this && manager._trackTitle
      ? { title: manager._trackTitle, artist: manager._trackArtist }
      : globalThis.currentSongData;
    if (this.generation !== globalThis.playbackGeneration) {
      this.ms = 0;
      this.forceOverview = null;
    }
    this.generation = globalThis.playbackGeneration;
    this.liveLines = globalThis.lyrics;
    this.route = buildEchoRoute(this.lines, song);
    this.posterCue = null;
    this._closeIndex(false);
    this._resetPins();
    this.viewContainer.dataset.route = this.route.type;
    this._survey();
    this.lastFrame = null;
    if (this.isRunning) this._invalidate();
  }

  onApplySettings(settings) {
    if (settings.echoMapTour !== undefined) this.forceOverview = null;
    const family = this.viewContainer.style.getPropertyValue('--vis-font-family');
    if (family) this.viewContainer.style.setProperty('--echo-font', family);
    else this.viewContainer.style.removeProperty('--echo-font');
    this._invalidate();
  }

  start() {
    if (this.isRunning) return;
    super.start();
    this.themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-aria-mod-mode'] });
    this.resizeObserver.observe(this.viewContainer);
    if (this.live) {
      for (const el of this.container.querySelectorAll('.top-action-buttons,.bottom-control-bar,.lyric-offset-control')) {
        this.resizeObserver.observe(el);
      }
      for (const event of deckEvents) registerAudioListener(event, this.refreshDeck);
      window.addEventListener('aria:languagechange', this.refreshLanguage);
    }
    this.reduced.addEventListener('change', this.redraw);
    document.fonts?.addEventListener('loadingdone', this.redraw);
    this._invalidate();
  }

  stop() {
    if (!this.isRunning) return;
    super.stop();
    this.themeObserver.disconnect();
    this.resizeObserver.disconnect();
    this.reduced.removeEventListener('change', this.redraw);
    document.fonts?.removeEventListener('loadingdone', this.redraw);
    if (this.live) {
      for (const event of deckEvents) unregisterAudioListener(event, this.refreshDeck);
      window.removeEventListener('aria:languagechange', this.refreshLanguage);
    }
  }

  destroy() {
    this.stop();
    this._closeIndex(false);
    this._resetPins();
    if (this.plate) this.plate.width = this.plate.height = 0;
    this.plate = this.route = this.liveLines = null;
    this.ink = [];
    super.destroy();
  }

  onResize(w, h) {
    if (!w || !h) return;
    const stage = this.viewContainer;
    // offsetTop and offsetHeight exclude the slide-in transform; measuring
    // the animated rectangle here can leave the last translation under it.
    const chrome = selector => this.live && this.container.querySelector(selector);
    const buttons = chrome('.top-action-buttons');
    const transport = chrome('.bottom-control-bar');
    const rail = this.live && document.getElementById('ariaWsRail')?.getBoundingClientRect();
    const offset = chrome('.lyric-offset-control');
    const left = stage.getBoundingClientRect().left;
    const pad = Math.max(10, Math.min(w, h) * .033);
    const above = buttons?.offsetHeight ? Math.max(pad, buttons.offsetTop + buttons.offsetHeight + 7) : pad;
    const below = transport?.offsetHeight ? Math.max(pad, h - transport.offsetTop + 10) : pad;
    const margin = Math.min(w * .2, Math.max(pad, rail?.width ? rail.right - left + 6 : 0,
      offset?.offsetWidth ? offset.offsetWidth + pad : 0));
    const usable = Math.max(96, h - above - below);
    const tools = this.live ? 44 : 0;
    const textEnd = w < 540 && rail?.width && (!offset?.offsetHeight ||
      offset.offsetTop + offset.offsetHeight < above + usable * .6) ? pad : margin;
    stage.style.setProperty('--echo-text-end', textEnd + 'px');
    const textHeight = Math.max(44, Math.round((usable - tools) * (w < 540 ? .36 : .31)));
    const mapHeight = Math.max(30, usable - tools - textHeight);
    const scale = Math.min(window.devicePixelRatio || 1, this.low ? 1 : 2,
      Math.sqrt((this.low ? 1700000 : 3600000) / (w * h)));
    const width = Math.round(w * scale), height = Math.round(h * scale);
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.ctx.setTransform(width / w, 0, 0, height / h, 0, 0);
    }
    this.mapBox = { x: margin, y: above, w: w - 2 * margin, h: mapHeight };
    this.scale = scale;
    this.textHeight = textHeight;
    this.small = w < 665 || h < 445;
    stage.style.setProperty('--echo-edge', margin + 'px');
    stage.style.setProperty('--echo-foot', below + 'px');
    stage.style.setProperty('--echo-title-h', textHeight + 'px');
    stage.style.setProperty('--echo-head', above + 'px');
    stage.style.setProperty('--echo-map-h', mapHeight + 'px');
    this._survey();
    if (this.isRunning || this.plate) this._invalidate();
  }

  _survey() {
    const box = this.mapBox;
    if (!box) return;
    const places = surveyPlaces(this.route.places.length || 7, this.route.seed, box.w / box.h);
    const xPad = Math.min(14, box.w * .22), yPad = Math.min(12, box.h * .22);
    this.points = places.map(point => ({
      x: box.x + xPad + point.x * (box.w - 2 * xPad),
      y: box.y + yPad + point.y * (box.h - 2 * yPad),
    }));
    this.trailPlan = planEchoTrail(this.route, this.points, this.small);
  }

  _resetPins() {
    this.pinLayer?.replaceChildren();
    this.pins.clear();
  }

  _syncPins(visible) {
    const route = this.route;
    for (const [id, pin] of this.pins) {
      if (!visible.some(v => v.id === id)) {
        pin.remove();
        this.pins.delete(id);
      }
    }
    for (const { id, x, y, hot, revisited } of visible) {
      let pin = this.pins.get(id);
      if (!pin) {
        const place = route.places[id];
        const cue = route.cues[route.visits[place.visits[0]].first];
        const label = tx(revisited ? '回声地标' : '歌词地标') + ' ' + (id + 1) + ' · ' + cue.text;
        pin = button(this.pinLayer, 'echo-pin', label, e => {
          if (route !== this.route) return;
          if (revisited) this._openIndex(place, e.currentTarget);
          else this._seek(route, cue);
        });
        pin.dataset.place = String(id);
        pin.setAttribute('aria-haspopup', String(revisited));
        this.pins.set(id, pin);
      }
      if (pin.getAttribute('aria-current') !== String(hot)) pin.setAttribute('aria-current', String(hot));
      pin.style.transform = 'translate(' + Math.round(x - 22) + 'px,' + Math.round(y - 22) + 'px)';
    }
  }

  _setCaption(cue, row) {
    const main = cue ? cue.text : this.route.title;
    const sub = cue ? optionalText(row?.translation, this.settings.showTranslation, [main]) : this.route.artist;
    const roma = cue ? optionalText(row?.romaji, this.settings.showRomaji, [main, sub]) : '';
    this.ink = [];
    this.original.replaceChildren();
    // LRC (including the player's estimated words) and posters emphasize
    // the whole line. Never present uniform per-character guesses as sung.
    const words = cue && this.posterCue == null && !this.poster ? timedWords(row, main) : [];
    const paper = paperFor(this.settings);
    const emoWords = cue && main ? resolveActiveEmotionWords(this.aiData) : [];
    const emoRanges = emoWords.length ? buildWordColorRanges(main, emoWords) : [];
    const adaptEmo = (hex) => adaptEmotionColorForSurface(hex, { paperHex: paper.paper, minContrast: 4.5 });
    const emoForRange = (from, to) => {
      for (const r of emoRanges) {
        if (r.startOffset < to && from < r.endOffset) return adaptEmo(r.color);
      }
      return '';
    };
    this.original.dataset.ink = !cue ? 'heading' : words.length ? 'words' : 'line';
    if (words.length) {
      let position = 0;
      for (const word of words) {
        if (word.index > position) this.original.append(main.slice(position, word.index));
        const node = element(this.original, 'span', 'echo-word', word.text);
        const emoColor = emoRanges.length ? emoForRange(word.index, word.index + word.text.length) : '';
        if (emoColor) {
          node.dataset.emotion = '1';
          node.style.setProperty('--em-emo', emoColor);
        }
        this.ink.push({ node, start: word.start, end: word.end });
        position = word.index + word.text.length;
      }
      if (position < main.length) this.original.append(main.slice(position));
    } else if (emoRanges.length) {
      let position = 0;
      for (const r of emoRanges) {
        if (r.startOffset > position) this.original.append(main.slice(position, r.startOffset));
        const node = element(this.original, 'span', 'echo-emo', main.slice(r.startOffset, r.endOffset));
        node.dataset.emotion = '1';
        node.style.setProperty('--em-emo', adaptEmo(r.color));
        position = r.endOffset;
      }
      if (position < main.length) this.original.append(main.slice(position));
    } else {
      this.original.append(main);
    }
    this.translation.textContent = sub;
    this.romaji.textContent = roma;
    const target = Math.min(this.small ? 36 : 55, this.mapBox.w * (this.small ? .11 : .065), this.textHeight * .35);
    const min = this.preview ? 9 : 16;
    let size = Math.max(min, Math.round(target * (Number(this.settings.fontSize) || 1)));
    this.caption.scrollTop = 0;
    // The browser owns shaping and bidi. Only remeasure on line/font/layout
    // changes; an unusually large annotation remains scrollable at the floor.
    for (let i = 0; i < 4; i++) {
      this.copy.style.fontSize = size + 'px';
      const used = this.copy.offsetHeight;
      if (used <= this.textHeight || size <= min) break;
      size = Math.max(min, Math.floor(size * this.textHeight / used));
    }
  }

  _sing() {
    for (const word of this.ink) {
      const fill = wordInkAt(word, this.ms, this.reduced.matches);
      if (fill === word.fill) continue;
      const state = fill < 0 ? 'waiting' : fill === 100 ? 'sung' : 'current';
      if (state !== word.state) {
        word.node.dataset.wordInk = state;
        word.state = state;
      }
      if (state === 'current') word.node.style.setProperty('--echo-flow', fill + '%');
      else word.node.style.removeProperty('--echo-flow');
      word.fill = fill;
    }
  }

  _syncTools(cue) {
    const allowed = this.route.cues.length > 0 && !readOnly();
    this.indexButton.hidden = !allowed;
    this.pinLayer.hidden = !allowed;
    const visit = this.route.visits[cue?.visit];
    const n = visit ? this.route.places[visit.place].visits.length : 0;
    this.returnsButton.hidden = !allowed || n < 2;
    if (n > 1) {
      this.returnsButton.textContent = '↺ ' + (visit.pass + 1) + ' / ' + n;
      nameButton(this.returnsButton, tx('回声地标') + ' · ' + (visit.pass + 1) + ' / ' + n);
    }
    this.overviewButton.hidden = this.reduced.matches;
    this.overviewButton.textContent = this.overview ? '◎ ' + tx('跟随') : '⊞ ' + tx('全图');
    nameButton(this.overviewButton, tx(this.overview ? '跟随播放' : '查看全图'));
    if (allowed) {
      this.indexButton.textContent = '≡  ' + Math.max(0, this.at + 1) + ' / ' + this.route.cues.length;
      nameButton(this.indexButton, tx('歌词索引') + ' · ' + this.indexButton.textContent);
    }
    if (!this.index.hidden) {
      if (!allowed) this._closeIndex(false);
      this.rows.querySelector('[aria-current]')?.removeAttribute('aria-current');
      this.rows.querySelector('[data-cue="' + this.at + '"]')?.setAttribute('aria-current', 'true');
    }
  }

  _invalidate() {
    this.lastFrame = null;
    if (this.mapBox) this.update(this.ms / 1000);
  }

  update(seconds = 0) {
    this.ms = Number.isFinite(seconds) ? seconds * 1000 : 0;
    if (!this.mapBox || !this.route) return;
    const at = this.posterCue ?? cueAt(this.route.cues, this.ms);
    const deck = this.live ? audioDeck() : null;
    const offset = this._offset();
    const duration = (Number.isFinite(deck?.duration) ? deck.duration : 0) * 1000;
    const overview = this.poster || this.posterCue != null || this.reduced.matches ||
      (this.forceOverview ?? (this.settings.echoMapTour === false || Boolean(deck?.paused || deck?.ended)));
    const timeOnly = !this.route.cues.length;
    const emoStamp = emotionWordsStamp(this.aiData);
    const emoChanged = emoStamp !== this._emotionStamp;
    if (emoChanged) this._emotionStamp = emoStamp;
    const changed = this.lastFrame === null || at !== this.at || this.overview !== overview || offset !== this.lastOffset || emoChanged;
    if (!changed) this._sing();
    if (!changed && this.lastFrame != null && this.ms >= this.lastFrame) {
      if (overview && !timeOnly && (this.reduced.matches || this.preview || this.poster)) return;
      if (this.ms - this.lastFrame < (this.low || this.preview ? 55 : 30)) return;
    }
    this.overview = overview;
    this.lastFrame = this.ms;
    this.lastOffset = offset;
    this.at = at;
    const cue = this.route.cues[at];
    this.activeLineIndex = cue?.source ?? -1;
    if (changed) {
      this._setCaption(cue, this.lines[this.activeLineIndex]);
      this._sing();
      if (this.live) this._syncTools(cue);
    }
    this._paint(timeOnly ? this.ms - offset : this.ms, duration, offset);
  }

  _paint(ms, duration, offset) {
    const paper = this.paper = paperFor(this.settings);
    const relief = Number(this.settings.echoMapRelief ?? 1);
    const plateKey = [this.width, this.height, this.scale, this.route.seed, paper.paper, relief].join('/');
    if (this.plateKey !== plateKey) {
      this.plateKey = plateKey;
      this.viewContainer.classList.toggle('echo-light', paper !== papers.blue);
      if (this.plate) this.plate.width = this.plate.height = 0;
      this.plate = makePlate(this.width, this.height, this.scale, this.route.seed, paper, relief, this.low);
      for (const key of ['ink', 'quiet', 'paper', 'accent', 'sung', 'waiting']) this.viewContainer.style.setProperty('--em-' + key, paper[key]);
    }
    const visible = paintEcho(this.ctx, {
      width: this.width, height: this.height, box: this.mapBox, small: this.small,
      ms, duration, offset, at: this.at, route: this.route, points: this.points, trailPlan: this.trailPlan,
      fullTrail: this.poster || this.preview || this.posterCue != null,
      follow: !this.overview, plate: this.plate, paper,
      labels: this.settings.echoMapLabels !== false, interactive: this.live, reduced: this.reduced.matches,
    });
    if (this.live) this._syncPins(visible);
  }

  // The studio uses a detached player. The older live snapshot API may
  // also stage a frame; never restore a stale capture over a newly loaded song.
  stageForPoster(source) {
    const route = this.route;
    const previous = this.ms;
    const target = route.cues.findIndex(c => c.source === source);
    this.posterCue = target >= 0 ? target : Math.max(0, this.at);
    const ms = route.cues[this.posterCue]?.start || 0;
    this.lastFrame = null;
    this.update(ms / 1000);
    return () => {
      if (!this.route || this.route !== route) return;
      this.posterCue = null;
      this.lastFrame = null;
      this.update(Math.abs(this.ms - ms) < .01 ? previous / 1000 : this.ms / 1000);
    };
  }
}
