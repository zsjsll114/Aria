/* ============================================================
 * ShadowplayVisualizer.js — 「走马影 · Shadowplay」传统皮影戏台歌词模式
 *
 * 架构：
 *   1. WebGL2 白布亮子背光与雕花红木外框渲染器（shadowplayRenderer.js，自动回退 Canvas 2D）：
 *      红木榫卯外框 + 棉麻亮子织纹 + 油灯暖辉 + 七幕微光氛围；
 *   2. 博物馆级纯矢量皮影 SVG 舞台（shadowplayScenesPart1.js / Part2.js）：
 *      暗红绣金雕花戏帘 + 四角镂空雀替 + 七出非遗级多关节镂空彩皮 SVG 折子戏，
 *      通过 mix-blend-mode: multiply 让亮子背光真实穿透彩绘牛皮与刀刻花眼，
 *      并由播放时钟确定性驱动全部关节摆动（暂停即定格、前后拖动精确复现）；
 *   3. 剧场书刻排版（点字刻宋 + 霞鹜新晰黑），接入 domSnapshot.registerCanvasSnapshot
 *      保证歌词海报零黑屏高保真抓帧。
 * ============================================================ */
import { VisualizerBase } from './VisualizerBase.js';
import { shadowAt, shadowScore, wordHeat, wordLight } from './shadowplayScore.js';
import { computeScreenRect, getSceneMeta } from './shadowplay/shadowplayPalettes.js';
import {
  PROSCENIUM_CORNER_SVG,
  PROSCENIUM_PELMET_SVG,
  SCENE_SVGS_PART1,
} from './shadowplay/shadowplayScenesPart1.js';
import { SCENE_SVGS_PART2 } from './shadowplay/shadowplayScenesPart2.js';
import { ShadowplayRenderer } from './shadowplay/shadowplayRenderer.js';
import { registerCanvasSnapshot } from '../domSnapshot.js';
import {
  adaptEmotionColorForSurface,
  buildWordColorRanges,
  emotionWordsStamp,
  resolveActiveEmotionWords,
} from './wordColoring.js';
import { logCatch } from '../../services/log.js';

const ALL_SCENE_SVGS = {
  ...SCENE_SVGS_PART1,
  ...SCENE_SVGS_PART2,
};

let _svgInstanceCounter = 0;

const make = (tag, cls) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  return el;
};

/**
 * 为每个视觉器实例给 SVG 内部 <defs> ID 加上实例前缀，防止主播放器与设置预览同时挂载时发生 ID 冲突。
 */
function scopeSvgIds(rawSvg, prefix) {
  return rawSvg
    .replace(/\bid="([^"]+)"/g, `id="${prefix}$1"`)
    .replace(/url\(#([^)]+)\)/g, `url(#${prefix}$1)`)
    .replace(/href="#([^"]+)"/g, `href="#${prefix}$1"`);
}

function parseSvgElement(rawSvg, prefix) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(scopeSvgIds(rawSvg, prefix), 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.tagName.toLowerCase() === 'parsererror') return null;
  return document.importNode(root, true);
}

/**
 * 将单份巨型皮影 SVG 按原始绘制顺序无损拆分为：
 *   1. backStaticSvg（含 <defs> 与动件之前全部静态山亭树石，挂载后永不改动 -> GPU 零重绘）；
 *   2. animSvg（仅含携带 [data-anim] 动件的子树，体积缩小 4-8 倍 -> 60fps 零卡顿）；
 *   3. frontStaticSvg（动件之后的静态前景波浪等，挂载后永不改动 -> GPU 零重绘）。
 * 严格保持前后遮挡 z-order 100% 一致，且通过全局唯一 scoped ID 共享 <defs>。
 */
function mountSplitSceneSvg(container, rootSvg) {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const makeShell = (extraCls) => {
    const el = document.createElementNS(SVG_NS, 'svg');
    el.setAttribute('viewBox', rootSvg.getAttribute('viewBox') || '0 0 1200 600');
    el.setAttribute('preserveAspectRatio', 'xMidYMax meet');
    el.setAttribute('class', `sp-scene-svg ${extraCls}`);
    return el;
  };

  const hasAnim = (node) =>
    Boolean(
      node &&
        node.nodeType === 1 &&
        (node.hasAttribute?.('data-anim') || node.querySelector?.('[data-anim]'))
    );

  // 展平直接包裹层（仅针对无 transform/opacity/mask 的纯语义分组 <g class="sp-hide-layer|sp-glow-layer">）
  const items = [];
  const defsNodes = [];
  for (const child of [...rootSvg.children]) {
    const tag = child.tagName.toLowerCase();
    if (tag === 'defs') {
      defsNodes.push(child);
      continue;
    }
    const cls = child.getAttribute('class') || '';
    const canUnwrap =
      tag === 'g' &&
      (cls === 'sp-hide-layer' || cls === 'sp-glow-layer') &&
      !child.hasAttribute('transform') &&
      !child.hasAttribute('opacity') &&
      !child.hasAttribute('mask') &&
      !child.hasAttribute('clip-path') &&
      !child.hasAttribute('data-anim') &&
      child.children.length > 1;
    if (canUnwrap) {
      for (const grand of [...child.children]) {
        const wrap = document.createElementNS(SVG_NS, 'g');
        wrap.setAttribute('class', cls);
        wrap.append(grand);
        items.push(wrap);
      }
    } else {
      items.push(child);
    }
  }

  let firstAnim = -1;
  let lastAnim = -1;
  for (let i = 0; i < items.length; i++) {
    if (hasAnim(items[i])) {
      if (firstAnim < 0) firstAnim = i;
      lastAnim = i;
    }
  }

  // 若整幕几乎全静态或无拆分收益，直接单层挂载
  if (firstAnim < 0 || (firstAnim === 0 && lastAnim === items.length - 1)) {
    rootSvg.setAttribute('preserveAspectRatio', 'xMidYMax meet');
    rootSvg.classList.add('sp-scene-svg');
    container.append(rootSvg);
    return collectAnimNodes(rootSvg);
  }

  const backSvg = makeShell('sp-scene-svg-static');
  for (const d of defsNodes) backSvg.append(d);
  for (let i = 0; i < firstAnim; i++) backSvg.append(items[i]);

  const animSvg = makeShell('sp-scene-svg-anim');
  for (let i = firstAnim; i <= lastAnim; i++) animSvg.append(items[i]);

  container.append(backSvg, animSvg);

  if (lastAnim < items.length - 1) {
    const frontSvg = makeShell('sp-scene-svg-static');
    for (let i = lastAnim + 1; i < items.length; i++) frontSvg.append(items[i]);
    container.append(frontSvg);
  }

  return collectAnimNodes(animSvg);
}

function collectAnimNodes(svgEl) {
  if (!svgEl) return [];
  const list = [];
  for (const el of svgEl.querySelectorAll('[data-anim]')) {
    const kind = el.getAttribute('data-anim') || '';
    const pivotParts = (el.getAttribute('data-pivot') || '0 0').trim().split(/[\s,]+/);
    list.push({
      el,
      kind,
      px: Number(pivotParts[0]) || 0,
      py: Number(pivotParts[1]) || 0,
      amp: Number(el.getAttribute('data-amp')) || 0,
      ampX: Number(el.getAttribute('data-amp-x')) || 0,
      ampY: Number(el.getAttribute('data-amp-y')) || 0,
      freq: Number(el.getAttribute('data-freq')) || 1,
      phase: Number(el.getAttribute('data-phase')) || 0,
      lastTx: '',
    });
  }
  return list;
}

function applySlotAnimation(slot, t) {
  if (!slot?.anims?.length) return;
  for (const a of slot.anims) {
    let tx;
    if (a.kind === 'bob') {
      const dx = Math.sin(t * a.freq + a.phase) * a.ampX;
      const dy = Math.cos(t * a.freq * 1.3 + a.phase) * a.ampY;
      tx = `translate(${dx.toFixed(2)} ${dy.toFixed(2)})`;
    } else if (a.kind === 'float-x') {
      const dx = Math.sin(t * a.freq + a.phase) * a.amp;
      tx = `translate(${dx.toFixed(2)} 0)`;
    } else {
      // sway / flap
      const deg = Math.sin(t * a.freq + a.phase) * a.amp;
      tx = `rotate(${deg.toFixed(2)} ${a.px} ${a.py})`;
    }
    if (tx !== a.lastTx) {
      a.el.setAttribute('transform', tx);
      a.lastTx = tx;
    }
  }
}

export class ShadowplayVisualizer extends VisualizerBase {
  getModeId() {
    return 'shadowplay';
  }

  onInit() {
    this._uid = `sp${++_svgInstanceCounter}-`;
    this.cues = [];
    this.t = 0;
    this.nodes = [];
    this.lineTokens = [];
    this.scene = 'bough';
    this.current = undefined;
    this._emotionStamp = '';
    this.poster = null;
    this.low = this._detectLowPower();
    this._lastFrameKey = null;
    this._frameInsets = null;
    this.screenRect = null;

    // 1. 底层 WebGL2 白布亮子背光与红木外框画布
    this.canvas = make('canvas', 'sp-canvas');
    this.canvas.setAttribute('aria-hidden', 'true');

    // 2. 中层纯矢量博物馆级皮影 SVG 舞台（严格贴合亮子矩形）
    this.stage = make('div', 'sp-stage');
    this.stage.setAttribute('aria-hidden', 'true');

    this.slotA = { el: make('div', 'sp-scene-slot'), scene: null, anims: [], tag: 'a-' };
    this.slotB = { el: make('div', 'sp-scene-slot'), scene: null, anims: [], tag: 'b-' };
    this.slotB.el.style.display = 'none';

    this.proscenium = this._buildProsceniumOverlay();
    this.stage.append(this.slotA.el, this.slotB.el, this.proscenium);

    // 3. 顶部戏牌角标
    this.badge = make('div', 'sp-act-badge');
    this.badge.setAttribute('aria-hidden', 'true');
    this.badgeDot = make('span', 'sp-act-dot');
    this.badgeZh = make('span', 'sp-act-zh');
    this.badgeSep = make('span', 'sp-act-sep');
    this.badgeSep.textContent = '·';
    this.badgeEn = make('span', 'sp-act-en');
    this.badge.append(this.badgeDot, this.badgeZh, this.badgeSep, this.badgeEn);

    // 4. 亮子中上方剧场书刻歌词区
    this.box = make('div', 'sp-box');
    this.copy = make('div', 'sp-copy');
    this.ghost = make('div', 'sp-ghost');
    this.ghost.setAttribute('aria-hidden', 'true');
    this.original = make('div', 'sp-original');
    this.divider = make('div', 'sp-divider');
    this.divider.setAttribute('aria-hidden', 'true');
    this.translation = make('div', 'sp-reading');
    this.romaji = make('div', 'sp-romaji');
    for (const el of [this.ghost, this.original, this.translation, this.romaji]) el.dir = 'auto';
    this.copy.translate = false;
    this.copy.append(this.ghost, this.original, this.divider, this.translation, this.romaji);
    this.box.append(this.copy);

    this.viewContainer.append(this.canvas, this.stage, this.badge, this.box);

    this.renderer = new ShadowplayRenderer(this.canvas);
    this.viewContainer.dataset.renderer = this.renderer.isWebGL ? 'webgl2' : 'canvas2d';
    this._unregSnapshot = registerCanvasSnapshot((el) =>
      el === this.canvas ? this.renderer?.snapshotDataUrl() || null : null
    );

    this.motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.rerender = () => {
      if (this.viewContainer) {
        this._lastFrameKey = null;
        this.fit();
        this.update(this.t);
      }
    };
    this.motion.addEventListener('change', this.rerender);
    document.fonts?.addEventListener('loadingdone', this.rerender);

    this.observer = new ResizeObserver(() => this.handleResize());
    this.observer.observe(this.viewContainer);
    this.top = this.container.querySelector('.top-action-buttons');
    this.foot = this.container.querySelector('.bottom-control-bar');
    if (this.top) this.observer.observe(this.top);
    if (this.foot) this.observer.observe(this.foot);

    this._applySceneChrome('bough');
  }

  _buildProsceniumOverlay() {
    const wrap = make('div', 'sp-proscenium');
    const pelmetWrap = make('div', 'sp-pelmet');
    const pelmetSvg = parseSvgElement(PROSCENIUM_PELMET_SVG, `${this._uid}pm-`);
    if (pelmetSvg) {
      pelmetSvg.setAttribute('preserveAspectRatio', 'none');
      pelmetSvg.classList.add('sp-pelmet-svg');
      pelmetWrap.append(pelmetSvg);
    }
    wrap.append(pelmetWrap);

    for (const pos of ['tl', 'tr', 'bl', 'br']) {
      const cornerWrap = make('div', `sp-corner sp-corner-${pos}`);
      const cSvg = parseSvgElement(PROSCENIUM_CORNER_SVG, `${this._uid}c-${pos}-`);
      if (cSvg) {
        cSvg.setAttribute('preserveAspectRatio', 'xMinYMin meet');
        cSvg.classList.add('sp-corner-svg');
        cornerWrap.append(cSvg);
      }
      wrap.append(cornerWrap);
    }

    const sill = make('div', 'sp-stage-sill');
    wrap.append(sill);
    return wrap;
  }

  _ensureSceneSlot(slot, sceneKey) {
    if (!slot) return;
    const key = ALL_SCENE_SVGS[sceneKey] ? sceneKey : 'bough';
    if (slot.scene === key) return;
    slot.scene = key;
    if (!this._slotCache) this._slotCache = new Map();
    const cacheKey = `${slot.tag}:${key}`;
    let cached = this._slotCache.get(cacheKey);
    if (!cached) {
      const holder = document.createDocumentFragment();
      const svg = parseSvgElement(ALL_SCENE_SVGS[key], `${this._uid}${slot.tag}${key}-`);
      let anims = [];
      if (svg) {
        const tmp = make('div');
        anims = mountSplitSceneSvg(tmp, svg);
        while (tmp.firstChild) holder.appendChild(tmp.firstChild);
        cached = { nodes: Array.from(holder.childNodes), anims };
      } else {
        cached = { nodes: [], anims: [] };
      }
      if (this._slotCache.size >= 8) {
        const fk = this._slotCache.keys().next().value;
        this._slotCache.delete(fk);
      }
      this._slotCache.set(cacheKey, cached);
    }
    slot.el.replaceChildren(...cached.nodes);
    slot.anims = cached.anims;
  }

  _detectLowPower(config) {
    if (config?.lowPower) return true;
    const root = document.documentElement;
    const body = document.body;
    return Boolean(
      root?.classList.contains('is-software-renderer') ||
        body?.matches('.perf-low, .perf-minimal')
    );
  }

  onResize() {
    if (!this.viewContainer) return;
    const r = this.viewContainer.getBoundingClientRect();
    if (!r.width || !r.height) return;

    const top = this.top?.getBoundingClientRect();
    const foot = this.foot?.getBoundingClientRect();
    const isMain = this.container.classList.contains('player-container');
    const isPreview = !isMain || (r.width < 440 && r.height < 340);
    const portrait = r.height > r.width;
    const rail = isMain && document.body.classList.contains('aria-ws-ready') ? 68 : 0;
    const offsetCtrl = this.container.querySelector('.lyric-offset-control');
    const offsetW = offsetCtrl && offsetCtrl.offsetWidth ? offsetCtrl.offsetWidth : 0;

    let leftPad;
    let rightPad;
    let topPad;
    let bottomPad;
    if (isPreview) {
      leftPad = Math.max(12, r.width * 0.038);
      rightPad = Math.max(12, r.width * 0.038);
      topPad = Math.max(12, r.height * 0.065);
      bottomPad = Math.max(12, r.height * 0.065);
    } else if (portrait) {
      leftPad = Math.max(14, Math.min(r.width * 0.20, rail ? rail - 4 : 14));
      rightPad = Math.max(14, r.width * 0.038);
      topPad = Math.min(r.height * 0.22, Math.max(64, top?.height ? top.bottom - r.top + 12 : 64));
      bottomPad = Math.min(
        r.height * 0.27,
        Math.max(110, foot?.height ? r.bottom - foot.top + 14 : 118)
      );
    } else {
      leftPad = Math.max(48, Math.min(r.width * 0.14, rail ? rail + 10 : r.width * 0.048));
      rightPad = Math.max(48, Math.min(r.width * 0.14, offsetW ? offsetW + 16 : r.width * 0.052));
      topPad = Math.min(r.height * 0.22, Math.max(58, top?.height ? top.bottom - r.top + 12 : 58));
      bottomPad = Math.min(
        r.height * 0.25,
        Math.max(92, foot?.height ? r.bottom - foot.top + 14 : 96)
      );
    }

    const key = [
      Math.round(r.width),
      Math.round(r.height),
      Math.round(leftPad),
      Math.round(rightPad),
      Math.round(topPad),
      Math.round(bottomPad),
    ].join();
    if (key === this.sizeKey) return;
    this.sizeKey = key;

    this._frameInsets = {
      l: leftPad / r.width,
      r: rightPad / r.width,
      t: topPad / r.height,
      b: bottomPad / r.height,
    };
    this.screenRect = computeScreenRect(r.width, r.height, this._frameInsets);
    this.stageRect = {
      w: r.width,
      h: r.height,
      left: this.screenRect.left,
      right: this.screenRect.right,
      top: this.screenRect.top,
      bottom: this.screenRect.bottom,
    };

    // 将 SVG 戏台容器精确对齐到亮子内部区域
    this.stage.style.left = `${this.screenRect.left}px`;
    this.stage.style.top = `${this.screenRect.top}px`;
    this.stage.style.width = `${this.screenRect.fw}px`;
    this.stage.style.height = `${this.screenRect.fh}px`;

    this.renderer?.resize(r.width, r.height, this.low, this._frameInsets);
    this._layoutBox();
    this._lastFrameKey = null;
    this.update(this.t);
  }

  _layoutBox() {
    if (!this.stageRect || !this.screenRect || !this.box) return;
    const { w, h } = this.stageRect;
    const { left, top, right, bottom, fw, fh } = this.screenRect;
    const portrait = h > w;
    const isMain = this.container.classList.contains('player-container');
    const isPreview = !isMain || (w < 440 && h < 340);

    // 精确对应 SVG 留白区（x: 285..915 => 约 52.5% 居中宽；y: 78..330，断桥 y: 78..275）
    const pelmetH = Math.min(48, Math.max(18, fh * 0.095));
    const safeTop = top + pelmetH + (isPreview ? 4 : portrait ? 16 : 8);
    const lowerKeep = isPreview
      ? 0.86
      : portrait
        ? 0.62
        : this.scene === 'bridge'
          ? 0.48
          : this.scene === 'wings'
            ? 0.60
            : 0.56;
    const safeBottom = Math.min(bottom - 10, top + fh * lowerKeep);
    const safeH = Math.max(54, safeBottom - safeTop);

    const widthRatio = isPreview
      ? 0.82
      : portrait
        ? 0.80
        : this.scene === 'wings'
          ? 0.45
          : 0.50;
    const boxW = Math.max(120, Math.min(fw * widthRatio, portrait ? 340 : 620));
    const boxH = Math.max(52, Math.min(safeH * 0.94, 260));

    const centerX = left + fw * 0.5;
    const centerY = safeTop + safeH * 0.5;

    const bx = Math.max(left + 12, Math.min(right - 12 - boxW, centerX - boxW / 2));
    const by = Math.max(safeTop, Math.min(safeBottom - boxH, centerY - boxH / 2));

    this.box.style.left = `${bx.toFixed(1)}px`;
    this.box.style.top = `${by.toFixed(1)}px`;
    this.box.style.width = `${boxW.toFixed(1)}px`;
    this.box.style.height = `${boxH.toFixed(1)}px`;

    if (this.badge) {
      const badgeTop = top >= 36 ? Math.max(12, top * 0.5 - 6) : Math.max(12, top + pelmetH + 6);
      this.badge.style.left = `${Math.max(18, left + 4).toFixed(1)}px`;
      this.badge.style.top = `${badgeTop.toFixed(1)}px`;
      this.badge.classList.toggle('is-hidden', isPreview || w < 520);
    }
    this.viewContainer.classList.toggle('sp-compact', isPreview || safeH < 140);
  }

  _applySceneChrome(scene) {
    const meta = getSceneMeta(scene);
    this.scene = meta.key;
    if (this.viewContainer) {
      this.viewContainer.dataset.scene = meta.key;
      this.viewContainer.dataset.tone = meta.tone;
    }
    if (this.badgeZh) this.badgeZh.textContent = meta.actZh;
    if (this.badgeEn) this.badgeEn.textContent = meta.actEn;
    this._layoutBox();
  }

  onLyricsLoaded() {
    this.cues = shadowScore(this.lines);
    this.current = undefined;
    this._emotionStamp = '';
    this.poster = null;
    this._lastFrameKey = null;
    this.update(this.t);
  }

  onApplySettings() {
    if (this.viewContainer) {
      const family = this.settings.fontFamily;
      if (family && family !== 'default' && family !== 'inherit') {
        const chosen = this.viewContainer.style.getPropertyValue('--vis-font-family');
        if (chosen) this.viewContainer.style.setProperty('--sp-user-face', chosen);
      } else {
        this.viewContainer.style.removeProperty('--sp-user-face');
      }
    }
    this.current = undefined;
    this._lastFrameKey = null;
    this.update(this.t);
  }

  _previousCueText(cue) {
    if (!cue || !this.cues.length) return '';
    const idx = this.cues.indexOf(cue);
    if (idx <= 0) return '';
    const prev = this.cues[idx - 1];
    if (!prev || prev.scene !== cue.scene) return '';
    return prev.text || '';
  }

  _precedingScene(sceneStart, currentScene) {
    if (!this.cues.length) return currentScene;
    let prev = currentScene;
    for (let i = 0; i < this.cues.length; i++) {
      if (this.cues[i].start >= sceneStart) break;
      prev = this.cues[i].scene;
    }
    return prev;
  }

  mountCue(cue) {
    this.current = cue;
    this.nodes = [];
    this.lineTokens = [];
    this.original.replaceChildren();

    const showGhost = Boolean(
      cue &&
        this.stageRect &&
        this.stageRect.h >= 360 &&
        this.stageRect.w >= 500
    );
    this.ghost.textContent = showGhost ? this._previousCueText(cue) : '';

    const clauses = cue?.text.match(/^([\p{Script=Han}]{2,12}[，。！？；])([\p{Script=Han}]{2,12}[。！？]?)$/u);
    const hasWordSpans = Boolean(cue?.spans.length);
    const emoWords = cue?.text ? resolveActiveEmotionWords(this.aiData) : [];
    const emoRanges = emoWords.length ? buildWordColorRanges(cue.text, emoWords) : [];
    const pickEmoColor = (from, to) => {
      for (const r of emoRanges) {
        if (r.startOffset < to && from < r.endOffset) {
          return adaptEmotionColorForSurface(r.color, { paperHex: '#f2e6cf', minContrast: 4.5 });
        }
      }
      return '';
    };

    if (hasWordSpans) {
      const spans = cue.spans;
      let stop = 0;
      const boundary = clauses
        ? spans.findIndex((span) => (stop += span.text.length) === clauses[1].length)
        : -1;
      const parts = boundary >= 0 ? [make('span', 'sp-phrase'), make('span', 'sp-phrase')] : null;
      if (parts) this.original.append(...parts);
      let cursor = 0;
      for (const [i, span] of spans.entries()) {
        const parent = parts ? parts[i <= boundary ? 0 : 1] : this.original;
        const from = cursor;
        cursor += span.text.length;
        if (span.start === undefined) {
          parent.append(document.createTextNode(span.text));
          continue;
        }
        const el = make('span', 'sp-syllable');
        el.textContent = span.text;
        const emoColor = emoRanges.length ? pickEmoColor(from, cursor) : '';
        if (emoColor) {
          el.dataset.emotion = '1';
          el.style.setProperty('--sp-emo', emoColor);
        }
        parent.append(el);
        this.nodes.push({ e: el, span, light: -1, heat: -1, state: '' });
      }
    } else if (cue?.text) {
      const groups = clauses ? [clauses[1], clauses[2]] : [cue.text];
      const parts = clauses ? [make('span', 'sp-phrase'), make('span', 'sp-phrase')] : null;
      if (parts) this.original.append(...parts);
      const tokenRe = /(\s+|[A-Za-zÀ-ÖØ-öø-ÿ0-9]+(?:['’-][A-Za-zÀ-ÖØ-öø-ÿ0-9]+)*|[^\s])/gu;
      let totalWeight = 0;
      let cursor = 0;
      const rawItems = [];
      groups.forEach((grpText, gi) => {
        const parent = parts ? parts[gi] : this.original;
        const pieces = grpText.match(tokenRe) || [grpText];
        for (const piece of pieces) {
          const from = cursor;
          cursor += piece.length;
          if (/^\s+$/.test(piece)) {
            parent.append(document.createTextNode(piece));
            continue;
          }
          const el = make('span', 'sp-char');
          el.textContent = piece;
          const emoColor = emoRanges.length ? pickEmoColor(from, cursor) : '';
          if (emoColor) {
            el.dataset.emotion = '1';
            el.style.setProperty('--sp-emo', emoColor);
          }
          parent.append(el);
          const weight = Math.max(0.6, piece.length * (/^[A-Za-z0-9]/.test(piece) ? 0.55 : 1));
          rawItems.push({ e: el, from: totalWeight, to: totalWeight + weight, state: '', lit: -1 });
          totalWeight += weight;
        }
      });
      if (totalWeight > 0) {
        for (const item of rawItems) {
          item.from /= totalWeight;
          item.to /= totalWeight;
          this.lineTokens.push(item);
        }
      }
    }

    const transText = this.settings.showTranslation !== false ? cue?.translation || '' : '';
    const romaText = this.settings.showRomaji !== false ? cue?.romaji || '' : '';
    this.translation.textContent = transText;
    this.romaji.textContent = romaText;
    this.divider.classList.toggle('is-visible', Boolean(cue && (transText || romaText)));

    const rtl = /[\u0590-\u08ff]/u.test(cue?.text || '');
    this.original.style.setProperty('--sp-sweep', rtl ? '270deg' : '90deg');
    this.activeLineIndex = cue?.source ?? -1;
    this.viewContainer.dataset.timing = this.nodes.length ? 'word' : 'line';
    this.copy.scrollTop = 0;
    this.fit();
  }

  fit() {
    if (!this.current || !this.box?.clientHeight || !this.stageRect) return;
    this.copy.classList.remove('sp-scroll');
    const w = this.box.clientWidth;
    const h = this.box.clientHeight;
    const stored = Number(this.settings.fontSize) || 1;
    const size = stored > 4 ? stored / 36 : stored;
    const portrait = this.stageRect.h > this.stageRect.w;
    const target = Math.max(
      15,
      Math.min(w * 0.15, h * 0.36, this.stageRect.w * (portrait ? 0.086 : 0.048)) * size
    );
    this.copy.style.setProperty('--sp-size', target.toFixed(2) + 'px');

    const min = Math.min(target, w < 240 ? 11.5 : 14);
    let lo = min;
    let hi = target;
    const fits = () =>
      this.copy.scrollHeight <= h - 2 &&
      this.copy.scrollHeight <= this.copy.clientHeight + 1 &&
      this.copy.scrollWidth <= w + 1;

    if (!fits()) {
      if (this.ghost.textContent) {
        this.ghost.textContent = '';
      }
      if (!fits()) {
        for (let i = 0; i < 8; i++) {
          const mid = (lo + hi) / 2;
          this.copy.style.setProperty('--sp-size', mid.toFixed(2) + 'px');
          if (fits()) lo = mid;
          else hi = mid;
        }
        this.copy.style.setProperty('--sp-size', lo.toFixed(2) + 'px');
      }
    }

    const overflowing = !fits();
    this.copy.classList.toggle('sp-scroll', overflowing);
    if (overflowing) this.copy.tabIndex = 0;
    else this.copy.removeAttribute('tabindex');
  }

  _readAudioEnergy(still) {
    if (still) return 0;
    try {
      const mf = this.musicalFrame;
      if (mf && Number.isFinite(mf.energy)) return Math.max(0, Math.min(1, mf.energy));
    } catch (e) {
      logCatch('shadowplay', e);
    }
    return 0;
  }

  update(seconds = 0) {
    if (!this.stageRect || !Number.isFinite(seconds)) return;
    this.t = seconds;
    const ms = seconds * 1000;
    const frame = shadowAt(this.cues, ms);
    const cue = this.poster || frame.cue;
    const toScene = this.poster?.scene || frame.scene;
    const sceneChanged = toScene !== this.scene;

    const emoStamp = emotionWordsStamp(this.aiData);
    const emoChanged = emoStamp !== this._emotionStamp;
    if (emoChanged) this._emotionStamp = emoStamp;

    if (sceneChanged) this._applySceneChrome(toScene);
    if (this.current !== cue || emoChanged) this.mountCue(cue);
    else if (sceneChanged) this.fit();

    const still = this.motion.matches || Boolean(this.poster);

    // 1. 歌词光学入场（高帧率顺滑缓动，零步进抖动）
    if (cue) {
      const enter = still ? 1 : Math.min(1, Math.max(0, (ms - cue.start) / 360));
      const easedEnter = enter * enter * (3 - 2 * enter);
      const qEnter = Math.round(easedEnter * 250) / 250;
      if (qEnter !== this._lastEnter) {
        this.copy.style.setProperty('--sp-enter', String(qEnter));
        this._lastEnter = qEnter;
      }
    }

    // 2. 60fps 浮点级顺滑扫字高亮（逐字与行级均零边界跳变、零红光闪跳）
    if (this.nodes.length) {
      for (const n of this.nodes) {
        const light = this.poster ? 100 : wordLight(ms, n.span.start, n.span.end);
        const exactLit = this.poster
          ? 100
          : Math.max(
              0,
              Math.min(100, (100 * (ms - n.span.start)) / Math.max(1, n.span.end - n.span.start))
            );
        const heat = this.poster ? 0 : wordHeat(ms, n.span.start, n.span.end);
        const state = heat ? (ms < n.span.end ? 'lit' : 'fading') : light === 100 ? 'sung' : 'waiting';
        if (state !== n.state) {
          n.e.dataset.light = state;
          n.state = state;
        }
        if (heat !== n.heat) {
          n.e.style.setProperty('--sp-heat', String(heat));
          n.heat = heat;
        }
        n.light = light;
        const litStr = `${exactLit.toFixed(2)}%`;
        if (litStr !== n.litStr) {
          n.e.style.setProperty('--sp-lit', litStr);
          n.litStr = litStr;
        }
      }
    } else if (cue && this.lineTokens?.length) {
      const span = Number.isFinite(cue.end) && cue.end > cue.start ? cue.end - cue.start : 4200;
      const prog = still ? 1 : Math.max(0, Math.min(1, (ms - cue.start) / Math.max(600, span * 0.94)));
      // 相邻字间采用连续羽化重叠窗，水墨笔锋跨字无缝漫过，彻底消除逐字顿挫感
      const pad = Math.min(0.04, 0.38 / Math.max(1, this.lineTokens.length));
      const pos = -pad + prog * (1 + 2 * pad);
      for (const tok of this.lineTokens) {
        const startP = tok.from - pad;
        const endP = tok.to + pad;
        let state = 'waiting';
        let lit = 0;
        if (pos >= endP) {
          state = 'sung';
          lit = 100;
        } else if (pos > startP) {
          state = 'lit';
          lit = Math.max(0, Math.min(100, ((pos - startP) / Math.max(0.0001, endP - startP)) * 100));
        }
        if (state !== tok.state) {
          tok.e.dataset.light = state;
          tok.state = state;
        }
        if (state === 'lit') {
          const litStr = `${lit.toFixed(2)}%`;
          if (litStr !== tok.litStr) {
            tok.e.style.setProperty('--sp-lit', litStr);
            tok.litStr = litStr;
          }
        }
      }
    }

    // 3. 确定性同步驱动底层亮子背光与 SVG 活动皮影关节（节流重绘不抢占 60fps 歌词主线程）
    const fps = this.low ? 12 : 20;
    const tick = still ? 0 : Math.floor(seconds * fps);
    const fromScene = this.poster
      ? toScene
      : this._precedingScene(frame.sceneStart, toScene);
    const blend =
      still || fromScene === toScene
        ? 1.0
        : Math.min(1.0, Math.max(0.0, (ms - frame.sceneStart) / 1200));
    const qBlend = Math.round(blend * 64) / 64;
    const frameKey = `${tick}|${fromScene}|${toScene}|${qBlend}|${still ? 1 : 0}`;
    if (frameKey === this._lastFrameKey) return;
    this._lastFrameKey = frameKey;

    const renderTime = still ? 0 : tick / fps;
    this.viewContainer.dataset.renderTick = String(tick);

    // 3a. 更新 SVG 舞台双槽溶影与多关节时钟动画（满不透明时清除 opacity 避免孤立层叠阻断 multiply）
    const crossfading = fromScene !== toScene && qBlend > 0.001 && qBlend < 0.999;
    if (crossfading) {
      this._ensureSceneSlot(this.slotA, fromScene);
      this._ensureSceneSlot(this.slotB, toScene);
      this.slotA.el.style.display = '';
      this.slotB.el.style.display = '';
      this.slotA.el.style.opacity = (1 - qBlend).toFixed(3);
      this.slotB.el.style.opacity = qBlend.toFixed(3);
      applySlotAnimation(this.slotA, renderTime);
      applySlotAnimation(this.slotB, renderTime);
    } else {
      const activeScene = qBlend >= 0.5 ? toScene : fromScene;
      this._ensureSceneSlot(this.slotA, activeScene);
      this.slotA.el.style.display = '';
      this.slotA.el.style.removeProperty('opacity');
      this.slotB.el.style.display = 'none';
      applySlotAnimation(this.slotA, renderTime);
    }

    // 3b. 渲染底层 WebGL2 白布亮子背光与红木戏框
    this.renderer?.render({
      time: renderTime,
      still,
      energy: this._readAudioEnergy(still),
      fromScene,
      toScene,
      blend: qBlend,
    });
  }

  setPerfConfig(config) {
    const nextLow = this._detectLowPower(config);
    if (nextLow !== this.low) {
      this.low = nextLow;
      if (this.stageRect) {
        this.renderer?.resize(this.stageRect.w, this.stageRect.h, this.low, this._frameInsets);
      }
    }
    this._lastFrameKey = null;
  }

  stageForPoster(source) {
    const before = this.t;
    const oldPoster = this.poster;
    this.poster = this.cues.find((c) => c.source === source) || this.current;
    this._lastFrameKey = null;
    if (this.poster) {
      this.update(this.poster.start / 1000);
    }
    return () => {
      this.poster = oldPoster;
      this._lastFrameKey = null;
      this.update(before);
    };
  }

  destroy() {
    this._slotCache?.clear();
    this._slotCache = null;
    this._unregSnapshot?.();
    this._unregSnapshot = null;
    this.observer?.disconnect();
    this.motion?.removeEventListener('change', this.rerender);
    document.fonts?.removeEventListener('loadingdone', this.rerender);
    this.renderer?.destroy();
    this.renderer = null;
    this.cues = [];
    this.nodes = [];
    this.lineTokens = [];
    this.slotA = null;
    this.slotB = null;
    this.poster = null;
    this.current = null;
    super.destroy();
  }
}
