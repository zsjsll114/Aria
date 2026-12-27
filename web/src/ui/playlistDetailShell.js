/* ============================================================
 * ui/playlistDetailShell.js — Aria 声景歌单详情页 + 平滑入场动效 + 通用纯净封面 3D 增强
 *
 * 职责：
 *  1. animateGalleryReturn
 *     — 从详情页返回画廊时的零位移轻量淡入，避免缩放/位移带来的回弹感
 *  2. enhanceDetailContainer
 *     — 为全站歌单/榜单/收藏/日推/历史/广场详情注入统一体验：
 *       · 无边界封面主色氛围光场 + 纯净无裁切圆角大头图（播放中带柔光环）
 *       · 歌手阵容摘要 + 完整保留原全部动作按钮的统一 Hero 操作栏
 *       · 实时单曲/歌手筛选输入条（零重载 O(N) 即时过滤 + 匹配计数，可按需关闭）
 *       · 轻量阶梯入场 + 悬浮序曲播控三角 + 正在播放三柱声波律动指示器
 *  3. bindUniversalSleeveEffects
 *     — 为非主歌单页（热门歌单广场 / 排行榜 / 云端平台子页 / 自建收藏宫格）
 *       复用无截断 3D 指针倾斜、镜面流光与主色光晕
 * ============================================================ */

import { escapeHtml } from '../utils/formatters.js';
import {
  cancelAuraRgb,
  clampStageIndex,
  collectItemCovers,
  rankGridCover,
  galleryThumbnail,
  computeCardTilt,
  computeVinylStageSlots,
  createStageCrownController,
  loadGalleryPrefs,
  loadSongViewPrefs,
  normalizeCrownWheelDelta,
  normalizeSongViewStyle,
  pickDeterministicRgb,
  resolveCoverAuraRgb,
  rgbTupleToCssVar,
  saveGalleryPrefs,
  saveSongViewPrefs,
  syncSegmentedThumb,
  syncStageRailScroll,
  transitionAuraRgb,
} from '../core/playlistGallery.js';
import { logCatch } from '../services/log.js';

// 两层光晕颜色相同，只有透明度分布不同。合并成一张可复用的透明度图，
// 让封面取色只更新纯色背景，避免 WebView2 在首次进入收藏时编译多重渐变。
let detailAuraMask = '';
/** @param {HTMLElement} el */
function setupDetailAura(el) {
  el.className = 'pl-detail-aura';
  if (!detailAuraMask) {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 128;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      for (const [x, y, rx, ry, alpha, end] of /** @type {Array<[number, number, number, number, number, number]>} */ ([
        [.78, .24, .42, .62, .14, .76],
        [.18, .30, .46, .74, .25, .78],
      ])) {
        ctx.setTransform(rx * canvas.width, 0, 0, ry * canvas.height, x * canvas.width, y * canvas.height);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        g.addColorStop(0, 'rgba(255,255,255,' + alpha + ')');
        if (alpha === .25) g.addColorStop(.48, 'rgba(255,255,255,.07)');
        g.addColorStop(end, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(-1, -1, 2, 2);
      }
      detailAuraMask = 'url("' + canvas.toDataURL() + '")';
    } catch (e) { logCatch('playlistDetail', e); return; }
  }
  el.style.mask = detailAuraMask + ' center / 100% 100% no-repeat';
  if (el.style.mask) el.style.background = 'rgb(var(--detail-aura-rgb))';
}

const SVG_MUSIC_NOTE = '<svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
const SVG_SEARCH = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.65" y2="16.65"/></svg>';
const SVG_CLEAR = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
const SVG_PLAY_SM = '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.69L9.54 5.98A.998.998 0 0 0 8 6.82z"/></svg>';
const SVG_PLAY_MD = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.69L9.54 5.98A.998.998 0 0 0 8 6.82z"/></svg>';
const SVG_VIEW_LIST = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" aria-hidden="true"><line x1="8" y1="6" x2="20" y2="6"/><line x1="8" y1="12" x2="20" y2="12"/><line x1="8" y1="18" x2="20" y2="18"/><circle cx="4" cy="6" r="1.15" fill="currentColor" stroke="none"/><circle cx="4" cy="12" r="1.15" fill="currentColor" stroke="none"/><circle cx="4" cy="18" r="1.15" fill="currentColor" stroke="none"/></svg>';
const SVG_VIEW_LATTICE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7.5" height="9" rx="2"/><rect x="13.5" y="3" width="7.5" height="6" rx="2"/><rect x="13.5" y="12" width="7.5" height="9" rx="2"/><rect x="3" y="15" width="7.5" height="6" rx="2"/></svg>';
const SVG_VIEW_STAGE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="4" width="10" height="16" rx="2.2"/><path d="M3.5 7.5v9"/><path d="M20.5 7.5v9"/></svg>';
const SVG_VIEW_CLASSIC = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><rect x="14" y="14" width="7" height="7" rx="1.6"/></svg>';
const SVG_PLAY_NEXT = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4l8 5-8 5V4z"/><line x1="15" y1="6" x2="21" y2="6"/><line x1="15" y1="12" x2="21" y2="12"/><line x1="15" y1="18" x2="21" y2="18"/></svg>';
const SVG_HEART = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>';

/** 容器级歌曲视图清理表（防重复挂载泄露表冠动画或事件） */
/** @type {WeakMap<HTMLElement, () => void>} */
const _songViewCleanupMap = new WeakMap();
/** 容器级原地更新控制器（切源时复用 Hero 与 60 张卡片池，零整页重建与 GC 抖动） */
/** @type {WeakMap<HTMLElement, { updateDetail: (opts: any) => boolean }>} */
const _detailControllerMap = new WeakMap();
const SVG_CHEVRON_LEFT = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>';
const SVG_CHEVRON_RIGHT = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>';
const SVG_OPEN_ARROW = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7"/><polyline points="8 7 17 7 17 16"/></svg>';

/**
 * 是否处于低性能 / 软件渲染 / 系统减弱动效模式
 * @returns {boolean}
 */
export function isDetailMotionDegraded() {
  if (typeof document === 'undefined') return true;
  const root = document.documentElement;
  const body = document.body;
  if (root.classList.contains('is-software-renderer') || root.classList.contains('aria-reduced-motion')) return true;
  if (body && (body.classList.contains('perf-low') || body.classList.contains('perf-minimal'))) return true;
  try {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
      return true;
    }
  } catch (e) { logCatch('playlistDetail', e); }
  return false;
}

/**
 * 返回画廊时的零位移轻量淡入动画
 * @param {HTMLElement | null} rootEl
 */
export function animateGalleryReturn(rootEl) {
  if (!rootEl || isDetailMotionDegraded()) return;
  rootEl.classList.remove('is-returning');
  /* 触发一次轻量类名重放，走 CSS keyframes */
  void rootEl.offsetWidth;
  rootEl.classList.add('is-returning');
}

/**
 * 从歌曲列表提取不重复的主要歌手摘要（最多 4 位）
 * @param {any[]} songs
 * @returns {string}
 */
export function summarizeSongArtists(songs) {
  if (!Array.isArray(songs) || !songs.length) return '';
  /** @type {string[]} */
  const artists = [];
  for (let i = 0; i < songs.length && artists.length < 4; i++) {
    const s = songs[i];
    if (!s || typeof s !== 'object') continue;
    const raw = String(s.artist || s.singer || s.author || '').trim();
    if (!raw || raw === '未知歌手') continue;
    const first = raw.split(/[/、,&]/)[0]?.trim() || raw;
    if (first && !artists.includes(first)) artists.push(first);
  }
  if (!artists.length) return '';
  return songs.length > artists.length ? `${artists.join(' · ')} 等` : artists.join(' · ');
}

/**
 * 判断当前正在播放的歌曲是否属于该歌单
 * @param {any[]} songs
 * @returns {boolean}
 */
function isAnyTrackPlaying(songs) {
  try {
    const cur = /** @type {any} */ (globalThis).currentSongData;
    if (!cur || !Array.isArray(songs) || !songs.length) return false;
    const curId = cur.id ? String(cur.id) : '';
    const curTitle = String(cur.title || cur.song || '').trim().toLowerCase();
    return songs.some((s) => {
      if (!s) return false;
      if (curId && s.id && String(s.id) === curId) return true;
      const t = String(s.title || s.name || s.song || '').trim().toLowerCase();
      return Boolean(curTitle && t && t === curTitle);
    });
  } catch {
    /* 非运行时环境忽略 */
    return false;
  }
}

/**
 * 构建详情页 Hero 封面 HTML
 * @param {string} cover
 * @param {string[]} covers
 * @param {[number, number, number]} fallbackRgb
 * @returns {string}
 */
function buildDetailHeroArtHtml(cover, covers, fallbackRgb) {
  const fbRgb = rgbTupleToCssVar(fallbackRgb);
  if (covers.length >= 4) {
    return `<div class="pl-art-mosaic">${covers.slice(0, 4).map((u) => `<img src="${escapeHtml(u)}" alt="" decoding="async" onerror="this.style.visibility='hidden'">`).join('')}</div>`;
  }
  if (cover) {
    return `<div class="pl-art-fallback" style="--pl-fb-rgb:${fbRgb};">${SVG_MUSIC_NOTE}</div><img class="pl-art-img is-overlay" src="${escapeHtml(cover)}" alt="" decoding="async" onerror="this.style.display='none'">`;
  }
  return `<div class="pl-art-fallback" style="--pl-fb-rgb:${fbRgb};">${SVG_MUSIC_NOTE}</div>`;
}

/**
 * 规范化查询文本（用于歌单内实时筛选，纯函数可单测）
 * @param {string} q
 * @returns {string}
 */
export function normalizeTrackQuery(q) {
  return String(q || '').trim().toLowerCase();
}

/**
 * 判断曲目行文本是否命中筛选词（纯函数可单测）
 * @param {string} title
 * @param {string} artist
 * @param {string} query
 * @returns {boolean}
 */
export function matchesTrackFilter(title, artist, query) {
  const q = normalizeTrackQuery(query);
  if (!q) return true;
  const hay = `${String(title || '').toLowerCase()} ${String(artist || '').toLowerCase()}`;
  return hay.includes(q);
}

/**
 * 为任意歌单/榜单/广场/收藏/日推/历史详情容器注入「Aria 声景详情头图 + 实时筛选 + 声波律动曲目表」
 * 完整保留容器内原有的 .rank-list-head / .hp-detail-actions / 全部按钮 ID 与事件监听。
 *
 * @param {HTMLElement | null} container
 * @param {{
 *   title: string,
 *   badge: string,
 *   subtitle?: string,
 *   description?: string,
 *   songs?: any[],
 *   cover?: string,
 *   covers?: string[],
 *   fallbackRgb?: [number, number, number],
 *   rowSelector?: string,
 *   headSelector?: string,
 *   afterSelector?: string,
 *   skipFilterBar?: boolean,
 *   preserveExistingHero?: boolean,
 *   preferSingleCover?: boolean,
 *   animate?: boolean,
 *   animateHero?: boolean,
 *   onPlay?: ((idx: number, song?: any) => void) | undefined,
 *   onSubAction?: ((idx: number, kind: 'next'|'fav', song?: any) => void) | undefined,
 *   buildRowsHtml?: ((songs: any[]) => string) | undefined,
 *   favKeys?: Set<string> | undefined,
 *   favoriteKey?: (song: any) => string,
 *   formatMeta?: ((song: any) => string) | undefined,
 * }} opts
 */
export function enhanceDetailContainer(container, opts) {
  if (!container || typeof document === 'undefined') return;
  const songs = Array.isArray(opts.songs) ? opts.songs : [];
  const covers = Array.isArray(opts.covers) && opts.covers.length
    ? opts.covers
    : collectItemCovers(opts.cover || '', songs);
  const cover = String(opts.cover || covers[0] || '').trim();
  const fallbackRgb = opts.fallbackRgb || pickDeterministicRgb(opts.title || opts.badge || 'aria');
  const artistsSummary = opts.subtitle || summarizeSongArtists(songs);
  const playingHere = isAnyTrackPlaying(songs);
  const rowSelector = opts.rowSelector || '.result-item';
  const headSelector = opts.headSelector || '.rank-list-head';
  const shouldAnimate = opts.animate !== false && !isDetailMotionDegraded();
  const shouldAnimateHero = opts.animateHero !== undefined ? (opts.animateHero && !isDetailMotionDegraded()) : shouldAnimate;

  container.classList.add('pl-detail-enhanced');
  container.classList.remove('song-grid-view');
  container.style.setProperty('--detail-aura-rgb', rgbTupleToCssVar(fallbackRgb));

  /* 清理旧的歌曲视图挂载与顶层光场（防重复与动画泄露） */
  _songViewCleanupMap.get(container)?.();
  _songViewCleanupMap.delete(container);
  _detailControllerMap.delete(container);
  container.querySelectorAll(':scope > .pl-detail-aura, :scope > .pl-detail-hero-wrap, :scope > .pl-detail-filter-bar, :scope > .pl-song-gallery-host').forEach((n) => n.remove());
  container.classList.remove('is-song-gallery-active');

  const auraEl = document.createElement('div');
  setupDetailAura(auraEl);
  auraEl.setAttribute('aria-hidden', 'true');

  /** @type {Element | null} */
  let toolbarInsertBefore;
  /** @type {HTMLElement | null} */
  let heroWrapRef = null;

  if (!opts.preserveExistingHero) {
    const heroWrap = document.createElement('div');
    heroWrapRef = heroWrap;
    heroWrap.className = `pl-detail-hero-wrap${shouldAnimateHero ? ' is-entering' : ''}`;
    const descHtml = opts.description
      ? `<div class="pl-detail-hero-desc">${escapeHtml(opts.description)}</div>`
      : '';
    const countLabel = songs.length > 0 ? `${songs.length} 首曲目` : '';
    heroWrap.innerHTML = `
      <div class="pl-detail-hero">
        <div class="pl-detail-hero-stage${playingHere ? ' is-playing-here' : ''}">
          <div class="pl-detail-hero-art">
            ${buildDetailHeroArtHtml(cover, opts.preferSingleCover && cover ? [] : covers, fallbackRgb)}
          </div>
        </div>
        <div class="pl-detail-hero-info">
          <div class="pl-detail-hero-kicker">
            <span class="pl-detail-hero-badge">${escapeHtml(opts.badge || '歌单')}</span>
            ${countLabel ? `<span class="pl-detail-hero-count">${escapeHtml(countLabel)}</span>` : ''}
          </div>
          <h2 class="pl-detail-hero-title">${escapeHtml(opts.title || '未命名歌单')}</h2>
          ${artistsSummary ? `<div class="pl-detail-hero-artists">${escapeHtml(artistsSummary)}</div>` : ''}
          ${descHtml}
          <div class="pl-detail-hero-actions"></div>
        </div>
      </div>`;

    /* 将原有的 .rank-list-head / .hp-detail-actions 移入 Hero 操作区（零破坏原按钮 ID / onclick / Aria.__mountSongView） */
    const existingHead = container.querySelector(headSelector);
    const actionsSlot = heroWrap.querySelector('.pl-detail-hero-actions');
    if (existingHead && actionsSlot) {
      existingHead.classList.add('is-in-hero');
      actionsSlot.appendChild(existingHead);
    }

    const afterEl = opts.afterSelector ? container.querySelector(opts.afterSelector) : null;
    const insertRef = (afterEl && afterEl.parentNode === container)
      ? afterEl.nextElementSibling
      : container.firstElementChild;

    container.insertBefore(auraEl, container.firstElementChild);
    if (insertRef && insertRef.parentNode === container) {
      container.insertBefore(heroWrap, insertRef);
    } else {
      container.appendChild(heroWrap);
    }
    toolbarInsertBefore = insertRef;

    const heroArtEl = /** @type {HTMLElement | null} */ (heroWrap.querySelector('.pl-detail-hero-art'));
    if (heroArtEl) {
      globalThis.Aria?.sharedTransition?.play('pl-hero', heroArtEl);
    }
    const heroImg = /** @type {HTMLImageElement | null} */ (heroArtEl?.querySelector('img') || null);
    if (cover) {
      /* 仅把动态氛围色写到零子节点叶元素 .pl-detail-aura，避免 480ms rAF 改容器自定义属性引发全表样式重算 */
      resolveCoverAuraRgb(cover, fallbackRgb, heroImg).then((rgb) => {
        if (!container.isConnected) return;
        transitionAuraRgb(auraEl, '--detail-aura-rgb', rgb, { durationMs: 420, instant: isDetailMotionDegraded() });
      }).catch((e) => logCatch('playlistDetail', e));
    }
  } else {
    container.insertBefore(auraEl, container.firstElementChild);
    toolbarInsertBefore = container.querySelector('#hpTrackList, .hp-tracks');
    const existingArt = /** @type {HTMLElement | null} */ (container.querySelector('.hp-detail-cover, .pl-detail-hero-art'));
    if (cover) {
      const img = /** @type {HTMLImageElement | null} */ (existingArt?.tagName === 'IMG' ? existingArt : (existingArt?.querySelector('img') || null));
      resolveCoverAuraRgb(cover, fallbackRgb, img).then((rgb) => {
        if (!container.isConnected) return;
        transitionAuraRgb(auraEl, '--detail-aura-rgb', rgb, { durationMs: 420, instant: isDetailMotionDegraded() });
      }).catch((e) => logCatch('playlistDetail', e));
    }
  }

  /* 升级曲目行：序曲索引 / 悬浮播控三角 / 正在播放声波律动 / 轻量阶梯入场 */
  const allRows = Array.from(container.querySelectorAll(rowSelector));
  allRows.forEach((row, idx) => {
    const el = /** @type {HTMLElement} */ (row);
    el.classList.add('pl-track-row');
    if (shouldAnimate && idx < 12) {
      el.classList.add('pl-stagger-in');
      el.style.setProperty('--stagger-i', String(idx));
    }
    const isPlaying = el.classList.contains('now-playing-active') || el.classList.contains('is-playing');
    /* 如果行里尚无序号/声波栏，则前置精致序曲位（兼顾多选复选框） */
    if (!el.querySelector('.pl-track-lead') && !el.querySelector('.rank-sno') && !el.querySelector('.hp-track-idx')) {
      const lead = document.createElement('span');
      lead.className = 'pl-track-lead';
      lead.setAttribute('aria-hidden', 'true');
      lead.innerHTML = isPlaying
        ? '<span class="pl-eq-wave"><i></i><i></i><i></i></span>'
        : `<span class="pl-track-num">${String(idx + 1).padStart(2, '0')}</span><span class="pl-track-hover-play">${SVG_PLAY_SM}</span>`;
      const cb = el.querySelector('.pl-multi-cb');
      if (cb && cb.nextSibling) el.insertBefore(lead, cb.nextSibling);
      else el.insertBefore(lead, el.firstChild);
    } else if (isPlaying) {
      const existingIdx = el.querySelector('.rank-sno, .hp-track-idx');
      if (existingIdx && !existingIdx.querySelector('.pl-eq-wave')) {
        existingIdx.innerHTML = '<span class="pl-eq-wave"><i></i><i></i><i></i></span>';
      }
    }
  });

  if (allRows.length > 0 || songs.length > 0) {
    const songCtl = mountSongGalleryViews(container, {
      songs,
      rows: /** @type {HTMLElement[]} */ (allRows),
      insertBeforeNode: toolbarInsertBefore,
      showFilter: !opts.skipFilterBar && Math.max(allRows.length, songs.length) >= 4,
      filterPlaceholder: '筛选歌单内歌曲或歌手...',
      fallbackRgb,
      noViewFade: !shouldAnimate,
      ...(opts.onPlay !== undefined ? { onPlay: opts.onPlay } : {}),
      ...(opts.onSubAction !== undefined ? { onSubAction: opts.onSubAction } : {}),
      ...(opts.buildRowsHtml !== undefined ? { buildRowsHtml: opts.buildRowsHtml } : {}),
      ...(opts.favKeys !== undefined ? { favKeys: opts.favKeys } : {}),
      ...(opts.favoriteKey !== undefined ? { favoriteKey: opts.favoriteKey } : {}),
      ...(opts.formatMeta !== undefined ? { formatMeta: opts.formatMeta } : {}),
    });
    if (songCtl && heroWrapRef) {
      let heroAuraSeq = 0;
      _detailControllerMap.set(container, {
        updateDetail(nextOpts) {
          if (!container.isConnected || !heroWrapRef || !heroWrapRef.isConnected) return false;
          const nextSongs = Array.isArray(nextOpts.songs) ? nextOpts.songs : [];
          const nextCovers = Array.isArray(nextOpts.covers) && nextOpts.covers.length
            ? nextOpts.covers
            : collectItemCovers(nextOpts.cover || '', nextSongs);
          const nextCover = String(nextOpts.cover || nextCovers[0] || '').trim();
          const nextFallback = nextOpts.fallbackRgb || pickDeterministicRgb(nextOpts.title || nextOpts.badge || 'aria');
          const nextArtists = nextOpts.subtitle || summarizeSongArtists(nextSongs);
          const nextPlaying = isAnyTrackPlaying(nextSongs);

          const stageEl = heroWrapRef.querySelector('.pl-detail-hero-stage');
          if (stageEl) stageEl.classList.toggle('is-playing-here', nextPlaying);
          const badgeEl = heroWrapRef.querySelector('.pl-detail-hero-badge');
          if (badgeEl && nextOpts.badge && badgeEl.textContent !== nextOpts.badge) badgeEl.textContent = nextOpts.badge;
          const countEl = heroWrapRef.querySelector('.pl-detail-hero-count');
          const countLabel = nextSongs.length > 0 ? `${nextSongs.length} 首曲目` : '';
          if (countEl && countEl.textContent !== countLabel) countEl.textContent = countLabel;
          const titleEl = heroWrapRef.querySelector('.pl-detail-hero-title');
          if (titleEl && nextOpts.title && titleEl.textContent !== nextOpts.title) titleEl.textContent = nextOpts.title;
          const artSumEl = heroWrapRef.querySelector('.pl-detail-hero-artists');
          if (artSumEl && artSumEl.textContent !== nextArtists) artSumEl.textContent = nextArtists;
          const headMeta = heroWrapRef.querySelector('.rank-head-meta');
          if (headMeta && headMeta.textContent !== `${nextSongs.length} 首歌曲`) headMeta.textContent = `${nextSongs.length} 首歌曲`;

          /* 原地更新 Hero 封面（4图拼贴复用既有 img 节点，避免整块 Hero 重建） */
          const heroArtEl = /** @type {HTMLElement | null} */ (heroWrapRef.querySelector('.pl-detail-hero-art'));
          if (heroArtEl) {
            const wantMosaic = !(nextOpts.preferSingleCover && nextCover) && nextCovers.length >= 4;
            const existingMosaic = heroArtEl.querySelector(':scope > .pl-art-mosaic');
            if (wantMosaic && existingMosaic) {
              const tiles = existingMosaic.querySelectorAll('img');
              if (tiles.length === 4) {
                for (let i = 0; i < 4; i++) {
                  const tile = tiles[i];
                  const u = nextCovers[i] || '';
                  if (tile && tile.getAttribute('src') !== u) {
                    tile.style.visibility = '';
                    tile.setAttribute('src', u);
                  }
                }
              } else {
                heroArtEl.innerHTML = buildDetailHeroArtHtml(nextCover, nextCovers, nextFallback);
              }
            } else {
              heroArtEl.innerHTML = buildDetailHeroArtHtml(nextCover, nextOpts.preferSingleCover && nextCover ? [] : nextCovers, nextFallback);
            }
          }

          if (nextCover) {
            const seq = ++heroAuraSeq;
            const hImg = /** @type {HTMLImageElement | null} */ (heroArtEl?.querySelector(':scope > .pl-art-mosaic img, :scope > img') || null);
            resolveCoverAuraRgb(nextCover, nextFallback, hImg).then((rgb) => {
              if (seq !== heroAuraSeq || !container.isConnected) return;
              transitionAuraRgb(auraEl, '--detail-aura-rgb', rgb, { durationMs: 420, instant: isDetailMotionDegraded() });
            }).catch((e) => logCatch('playlistDetail', e));
          } else {
            transitionAuraRgb(auraEl, '--detail-aura-rgb', nextFallback, { durationMs: 360, instant: isDetailMotionDegraded() });
          }

          return songCtl.updateSongs(nextSongs, nextOpts);
        },
      });
    }
  }
}

/**
 * 原地切源更新已增强的详情容器（复用 Hero、工具栏、分段器与 60 张卡片 DOM 池，
 * 零 listEl.innerHTML 重建、零 scrollTop 归零、零隐藏行开销、零 detached DOM 泄露）。
 * 若容器尚未挂载或结构不匹配则返回 false，调用方无缝回退全量渲染。
 *
 * @param {HTMLElement | null} container
 * @param {any} opts
 * @returns {boolean}
 */
export function patchDetailContainerSongs(container, opts) {
  if (!container || !container.classList.contains('pl-detail-enhanced')) return false;
  const ctl = _detailControllerMap.get(container);
  if (!ctl) return false;
  return ctl.updateDetail(opts);
}

/**
 * 为任意卡片墙容器（热门歌单广场 / 排行榜 / 云端平台子页 / 自建收藏宫格）挂载：
 *  · 无截断 3D 指针倾斜（--rx / --ry）+ 镜面流光（--gx / --gy）
 *  · 悬停动态封面主色氛围光晕（--gal-aura-rgb）
 *
 * @param {HTMLElement | null} rootEl
 * @param {{
 *   cardSelector: string,
 *   coverSelector?: string,
 *   auraHost?: HTMLElement | null,
 *   auraVar?: string,
 *   skipInitialAura?: boolean,
 * }} opts
 * @returns {() => void}
 */
export function bindUniversalSleeveEffects(rootEl, opts) {
  if (!rootEl || typeof document === 'undefined') return () => {};
  const cardSel = opts.cardSelector;
  const coverSel = opts.coverSelector || 'img';
  const rawAuraHost = opts.auraHost || rootEl;
  /* 自动收窄到零子节点叶元素（.pl-uni-aura / .pl-detail-aura），杜绝悬停时 440ms rAF 改容器自定义属性触发全表样式重算 */
  const auraHost = /** @type {HTMLElement} */ (rawAuraHost.querySelector?.(':scope > .pl-uni-aura, :scope > .pl-detail-aura') || rawAuraHost);
  const auraVar = opts.auraVar || '--gal-aura-rgb';

  /** @type {HTMLElement | null} */
  let activeCard = null;
  /** @type {DOMRect | null} */
  let activeCardRect = null;
  let rafId = 0;
  let pendingX = 0;
  let pendingY = 0;
  let auraSeq = 0;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let auraDebounce = null;

  const resetCard = (/** @type {HTMLElement | null} */ card) => {
    if (!card) return;
    card.classList.remove('is-tilting');
    card.style.setProperty('--rx', '0deg');
    card.style.setProperty('--ry', '0deg');
    card.style.setProperty('--gx', '50%');
    card.style.setProperty('--gy', '20%');
  };

  const flush = () => {
    rafId = 0;
    if (!activeCard || !activeCard.isConnected || isDetailMotionDegraded()) return;
    if (rootEl.getAttribute('data-view-mode') === 'classic') return;
    const rect = activeCardRect || (activeCardRect = activeCard.getBoundingClientRect());
    const { rx, ry, gx, gy } = computeCardTilt(pendingX, pendingY, rect, 7.2);
    activeCard.style.setProperty('--rx', `${rx}deg`);
    activeCard.style.setProperty('--ry', `${ry}deg`);
    activeCard.style.setProperty('--gx', `${gx}%`);
    activeCard.style.setProperty('--gy', `${gy}%`);
  };

  const updateAuraForCard = (/** @type {HTMLElement} */ card) => {
    const seq = ++auraSeq;
    const img = /** @type {HTMLImageElement | null} */ (card.querySelector(coverSel));
    const cover = String(img?.currentSrc || img?.getAttribute('src') || '').trim();
    const seed = card.getAttribute('aria-label') || card.getAttribute('title') || cover || 'aria';
    const fb = pickDeterministicRgb(seed);
    const degraded = isDetailMotionDegraded();
    if (!cover) {
      transitionAuraRgb(auraHost, auraVar, fb, { durationMs: 420, instant: degraded });
      return;
    }
    resolveCoverAuraRgb(cover, fb, img).then((rgb) => {
      if (seq !== auraSeq || !auraHost.isConnected) return;
      transitionAuraRgb(auraHost, auraVar, rgb, { durationMs: 440, instant: degraded });
      card.style.setProperty('--card-aura-rgb', rgbTupleToCssVar(rgb));
    }).catch((e) => logCatch('playlistDetail', e));
  };

  rootEl.addEventListener('pointermove', (e) => {
    const target = /** @type {Element | null} */ (e.target instanceof Element ? e.target : null);
    const card = /** @type {HTMLElement | null} */ (target?.closest(cardSel) || null);
    const isClassic = rootEl.getAttribute('data-view-mode') === 'classic';
    if (card !== activeCard) {
      resetCard(activeCard);
      activeCard = card;
      activeCardRect = card ? card.getBoundingClientRect() : null;
      if (auraDebounce) { clearTimeout(auraDebounce); auraDebounce = null; }
      if (card) {
        auraDebounce = setTimeout(() => {
          auraDebounce = null;
          if (activeCard === card && card.isConnected) updateAuraForCard(card);
        }, 55);
        if (!isClassic && !isDetailMotionDegraded()) card.classList.add('is-tilting');
      }
    }
    if (!card || isClassic || isDetailMotionDegraded()) return;
    pendingX = e.clientX;
    pendingY = e.clientY;
    if (!rafId) rafId = requestAnimationFrame(flush);
  }, { passive: true });

  rootEl.addEventListener('pointerleave', () => {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    resetCard(activeCard);
    activeCard = null;
    activeCardRect = null;
  });

  /** @type {(() => void) | null} */
  let clearRect = null;
  if (typeof window !== 'undefined') {
    const onClear = () => {
      if (!rootEl.isConnected) {
        window.removeEventListener('resize', onClear);
        rawAuraHost.removeEventListener?.('scroll', onClear);
        return;
      }
      activeCardRect = null;
    };
    clearRect = onClear;
    window.addEventListener('resize', onClear, { passive: true });
    rawAuraHost.addEventListener?.('scroll', onClear, { passive: true });
  }

  rootEl.addEventListener('focusin', (e) => {
    const target = /** @type {Element | null} */ (e.target instanceof Element ? e.target : null);
    const card = /** @type {HTMLElement | null} */ (target?.closest(cardSel) || null);
    if (card) updateAuraForCard(card);
  });

  /* 初始为首张卡片平滑采样氛围光场（详情页 Hero 已采样时跳过重复计算） */
  if (!opts.skipInitialAura) {
    const firstCard = /** @type {HTMLElement | null} */ (rootEl.querySelector(cardSel));
    if (firstCard) updateAuraForCard(firstCard);
  }

  return () => {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (auraDebounce) { clearTimeout(auraDebounce); auraDebounce = null; }
    resetCard(activeCard);
    activeCard = null;
    activeCardRect = null;
    cancelAuraRgb(auraHost);
    if (clearRect && typeof window !== 'undefined') {
      window.removeEventListener('resize', clearRect);
      rawAuraHost.removeEventListener?.('scroll', clearRect);
    }
  };
}

/**
 * 为自带顶部头部的曲目列表页（搜索结果、歌手主页歌曲表等）注入统一的声景氛围光场与编辑风曲目行
 * 不覆盖原页面头部，仅增强氛围光场、可选实时筛选、序曲编号、悬浮播控三角与播放声波律动。
 *
 * @param {HTMLElement | null} container
 * @param {{
 *   songs?: any[],
 *   cover?: string,
 *   seed?: string,
 *   rowSelector?: string,
 *   skipFilterBar?: boolean,
 *   filterBeforeSelector?: string,
 *   kind?: 'song'|'artist'|'playlist',
 *   animate?: boolean,
 * }} [opts]
 */
export function enhanceTracklistOnly(container, opts = {}) {
  if (!container || typeof document === 'undefined') return;
  const songs = Array.isArray(opts.songs) ? opts.songs : [];
  const covers = collectItemCovers(opts.cover || '', songs);
  const cover = String(opts.cover || covers[0] || '').trim();
  const fallbackRgb = pickDeterministicRgb(opts.seed || cover || 'aria-tracks');
  const rowSelector = opts.rowSelector || '.result-item';
  const shouldAnimate = opts.animate !== false && !isDetailMotionDegraded();

  container.classList.remove('pl-uni-aura-host', 'song-grid-view', 'is-song-gallery-active');
  container.classList.add('pl-detail-enhanced');
  container.style.setProperty('--detail-aura-rgb', rgbTupleToCssVar(fallbackRgb));
  _songViewCleanupMap.get(container)?.();
  _songViewCleanupMap.delete(container);
  container.querySelectorAll(':scope > .pl-detail-aura, :scope > .pl-detail-filter-bar, :scope > .pl-song-gallery-host').forEach((n) => n.remove());

  const auraEl = document.createElement('div');
  setupDetailAura(auraEl);
  auraEl.setAttribute('aria-hidden', 'true');
  container.insertBefore(auraEl, container.firstElementChild);

  const allRows = Array.from(container.querySelectorAll(rowSelector));
  const beforeNode = opts.filterBeforeSelector
    ? container.querySelector(opts.filterBeforeSelector)
    : container.querySelector(rowSelector);

  allRows.forEach((row, idx) => {
    const el = /** @type {HTMLElement} */ (row);
    el.classList.add('pl-track-row');
    if (shouldAnimate && idx < 12) {
      el.classList.add('pl-stagger-in');
      el.style.setProperty('--stagger-i', String(idx));
    }
    const isPlaying = el.classList.contains('now-playing-active') || el.classList.contains('is-playing');
    if (!el.querySelector('.pl-track-lead') && !el.querySelector('.rank-sno') && !el.querySelector('.hp-track-idx')) {
      const lead = document.createElement('span');
      lead.className = 'pl-track-lead';
      lead.setAttribute('aria-hidden', 'true');
      lead.innerHTML = isPlaying
        ? '<span class="pl-eq-wave"><i></i><i></i><i></i></span>'
        : `<span class="pl-track-num">${String(idx + 1).padStart(2, '0')}</span><span class="pl-track-hover-play">${SVG_PLAY_SM}</span>`;
      el.insertBefore(lead, el.firstChild);
    }
  });

  if (allRows.length > 0) {
    mountSongGalleryViews(container, {
      songs,
      rows: /** @type {HTMLElement[]} */ (allRows),
      insertBeforeNode: beforeNode,
      showFilter: !opts.skipFilterBar && allRows.length >= 6,
      filterPlaceholder: '筛选列表内歌曲或歌手...',
      fallbackRgb,
      kind: opts.kind || 'song',
    });
  }

  if (cover) {
    const firstImg = /** @type {HTMLImageElement | null} */ (container.querySelector(`${rowSelector} img`));
    resolveCoverAuraRgb(cover, fallbackRgb, firstImg).then((rgb) => {
      if (!container.isConnected) return;
      transitionAuraRgb(auraEl, '--detail-aura-rgb', rgb, { durationMs: 420, instant: isDetailMotionDegraded() });
    }).catch((e) => logCatch('playlistDetail', e));
  }
}

/**
 * 为全站任意卡片墙页面（热门歌单广场 / 音乐榜单 / 云端平台子页 / 自建收藏宫格 / 歌手专辑墙）
 * 挂载与「我的歌单」100% 一致的「光影晶格 / 封面展台 / 经典宫格」三视图切换 + 「紧凑 / 舒适 / 大海报」密度调节。
 *
 * @param {HTMLElement | null} hostEl
 * @param {HTMLElement | null} gridEl
 * @param {{
 *   items: Array<{ title: string, subtitle?: string, badge?: string, cover?: string, description?: string }>,
 *   onOpen: (index: number) => void,
 *   onQuickPlay?: (index: number) => void,
 *   openLabel?: string,
 *   insertBeforeEl?: Element | null,
 * }} opts
 */
export function mountUniversalGalleryControls(hostEl, gridEl, opts) {
  if (!hostEl || !gridEl || typeof document === 'undefined') return;
  const items = Array.isArray(opts.items) ? opts.items : [];
  if (!items.length) return;

  const prefs = loadGalleryPrefs();
  /** @type {'lattice'|'stage'|'classic'} */
  let uniView = prefs.viewStyle === 'stage' ? 'stage' : (prefs.viewStyle === 'classic' ? 'classic' : 'lattice');
  let density = prefs.density || 'cozy';
  let stageIdx = 0;

  hostEl.querySelectorAll(':scope > .pl-uni-bar, :scope > .pl-uni-stage-wrap').forEach((n) => n.remove());

  const bar = document.createElement('div');
  bar.className = 'pl-uni-bar';
  const stageWrap = document.createElement('div');
  stageWrap.className = 'pl-uni-stage-wrap';
  stageWrap.hidden = true;

  const openLabel = opts.openLabel || '进入查看';
  const beforeEl = opts.insertBeforeEl && opts.insertBeforeEl.parentNode === hostEl ? opts.insertBeforeEl : gridEl;
  hostEl.insertBefore(bar, beforeEl);
  hostEl.insertBefore(stageWrap, gridEl);

  let auraSeq = 0;
  const applyStageAura = (/** @type {number} */ idx) => {
    const it = items[idx];
    if (!it) return;
    const seq = ++auraSeq;
    const fb = pickDeterministicRgb(it.title || it.badge || 'aria');
    const degraded = isDetailMotionDegraded();
    const auraTarget = /** @type {HTMLElement} */ (hostEl.querySelector(':scope > .pl-uni-aura') || hostEl);
    if (!it.cover) {
      transitionAuraRgb(auraTarget, '--gal-aura-rgb', fb, { durationMs: 360, instant: degraded });
      return;
    }
    const img = /** @type {HTMLImageElement | null} */ (stageWrap.querySelector(`.pl-stage-card[data-stage-idx="${idx}"] img`));
    resolveCoverAuraRgb(it.cover, fb, img).then((rgb) => {
      if (seq !== auraSeq || !hostEl.isConnected) return;
      transitionAuraRgb(auraTarget, '--gal-aura-rgb', rgb, { durationMs: 360, instant: degraded });
    }).catch((e) => logCatch('playlistDetail', e));
  };

  const renderSpotlight = (/** @type {number} */ idx) => {
    const it = items[idx];
    if (!it) return '';
    return `
      <div class="pl-spot-left">
        <div class="pl-spot-kicker">
          ${it.badge ? `<span class="pl-spot-badge">${escapeHtml(it.badge)}</span>` : ''}
          <span class="pl-spot-counter">${idx + 1} / ${items.length}</span>
        </div>
        <h3 class="pl-spot-title">${escapeHtml(it.title)}</h3>
        ${it.subtitle ? `<div class="pl-spot-sub">${escapeHtml(it.subtitle)}</div>` : ''}
        <div class="pl-spot-actions">
          ${typeof opts.onQuickPlay === 'function' ? `
            <button type="button" class="pl-spot-btn is-primary" data-uni-play="${idx}">
              ${SVG_PLAY_MD}<span>播放全部</span>
            </button>` : ''}
          <button type="button" class="pl-spot-btn${typeof opts.onQuickPlay === 'function' ? '' : ' is-primary'}" data-uni-open="${idx}">
            <span>${escapeHtml(openLabel)}</span>${SVG_OPEN_ARROW}
          </button>
        </div>
      </div>
      ${it.description ? `<div class="pl-spot-right"><div class="pl-spot-peek-head"><span>简介</span></div><div class="pl-uni-spot-desc">${escapeHtml(it.description)}</div></div>` : ''}`;
  };

  /** @type {ReturnType<typeof createStageCrownController>|null} */
  let stageCrown = null;
  /** @type {ReturnType<typeof setTimeout>|null} */
  let stageAuraTimer = null;
  let suppressStageClickUntil = 0;

  const cleanupStageCrown = () => {
    stageCrown?.destroy();
    stageCrown = null;
    if (stageAuraTimer) { clearTimeout(stageAuraTimer); stageAuraTimer = null; }
  };

  const renderStage = () => {
    cleanupStageCrown();
    stageIdx = clampStageIndex(stageIdx, items.length);
    const slots = computeVinylStageSlots(items.length, stageIdx, 3);
    stageWrap.innerHTML = `
      <div class="pl-stage-shell" data-stage-index="${stageIdx}" data-stage-total="${items.length}">
        <div class="pl-stage-viewport" tabindex="0" aria-label="3D 封面展台，使用左右方向键或滚轮切换歌单">
          <button type="button" class="pl-stage-nav is-prev" data-stage-step="-1" title="上一个歌单" aria-label="上一个歌单"${stageIdx <= 0 ? ' disabled' : ''}>${SVG_CHEVRON_LEFT}</button>
          <div class="pl-stage-track">
            ${items.map((it, i) => {
              const slot = slots[i];
              if (!slot) return '';
              const fb = pickDeterministicRgb(it.title || String(i));
              const fbStr = rgbTupleToCssVar(fb);
              const styleStr = [
                `--st-tx:${slot.tx}px`,
                `--st-tz:${slot.tz}px`,
                `--st-ry:${slot.ry}deg`,
                `--st-s:${slot.scale}`,
                `--st-op:${slot.opacity}`,
                `--st-z:${slot.zIndex}`,
                `--card-aura-rgb:${fbStr}`,
              ].join(';');
              const artHtml = it.cover
                ? `<div class="pl-art-fallback" style="--pl-fb-rgb:${fbStr};">${SVG_MUSIC_NOTE}</div><img class="pl-art-img is-overlay" src="${escapeHtml(it.cover)}" alt="" loading="${Math.abs(i - stageIdx) <= 2 ? 'eager' : 'lazy'}" decoding="async" onerror="this.style.display='none'">`
                : `<div class="pl-art-fallback" style="--pl-fb-rgb:${fbStr};">${SVG_MUSIC_NOTE}</div>`;
              return `
                <div class="pl-stage-card${slot.isCenter ? ' is-center' : ''}${slot.visible ? '' : ' is-hidden'}" data-stage-idx="${i}" style="${styleStr}">
                  <div class="pl-stage-sleeve">
                    ${artHtml}
                    ${it.badge ? `<span class="pl-sleeve-badge">${escapeHtml(it.badge)}</span>` : ''}
                    ${typeof opts.onQuickPlay === 'function' ? `
                      <button type="button" class="pl-sleeve-play" data-uni-play="${i}" title="直接播放全部" aria-label="播放全部">${SVG_PLAY_MD}</button>` : ''}
                  </div>
                  <div class="pl-stage-caption">
                    <div class="pl-stage-cap-title">${escapeHtml(it.title)}</div>
                    ${it.subtitle ? `<div class="pl-stage-cap-sub">${escapeHtml(it.subtitle)}</div>` : ''}
                  </div>
                </div>`;
            }).join('')}
          </div>
          <button type="button" class="pl-stage-nav is-next" data-stage-step="1" title="下一个歌单" aria-label="下一个歌单"${stageIdx >= items.length - 1 ? ' disabled' : ''}>${SVG_CHEVRON_RIGHT}</button>
          <div class="pl-stage-floor-glow" aria-hidden="true"></div>
        </div>
        <div class="pl-stage-spotlight${items[stageIdx]?.description ? '' : ' is-single-col'}">${renderSpotlight(stageIdx)}</div>
        <div class="pl-stage-rail" role="tablist" aria-label="歌单快速定位">
          ${items.map((it, i) => {
            const fbStr = rgbTupleToCssVar(pickDeterministicRgb(it.title || String(i)));
            return `
              <button type="button" class="pl-stage-dot${i === stageIdx ? ' is-active' : ''}" data-stage-jump="${i}" title="${escapeHtml(it.title)}" aria-label="${escapeHtml(it.title)}" aria-selected="${i === stageIdx ? 'true' : 'false'}">
                ${it.cover
                  ? `<img src="${escapeHtml(it.cover)}" alt="" loading="lazy" decoding="async">`
                  : `<span class="pl-stage-dot-fb" style="--pl-fb-rgb:${fbStr};">${escapeHtml(it.title.slice(0, 1))}</span>`}
              </button>`;
          }).join('')}
        </div>
      </div>`;

    const shellEl = /** @type {HTMLElement | null} */ (stageWrap.querySelector('.pl-stage-shell'));
    const viewportEl = /** @type {HTMLElement | null} */ (stageWrap.querySelector('.pl-stage-viewport'));
    const railEl = /** @type {HTMLElement | null} */ (stageWrap.querySelector('.pl-stage-rail'));
    const spotEl = /** @type {HTMLElement | null} */ (stageWrap.querySelector('.pl-stage-spotlight'));
    const prevBtn = /** @type {HTMLButtonElement | null} */ (stageWrap.querySelector('.pl-stage-nav.is-prev'));
    const nextBtn = /** @type {HTMLButtonElement | null} */ (stageWrap.querySelector('.pl-stage-nav.is-next'));
    const cardEls = /** @type {HTMLElement[]} */ (Array.from(stageWrap.querySelectorAll('.pl-stage-card')));
    const dotEls = /** @type {HTMLElement[]} */ (Array.from(stageWrap.querySelectorAll('.pl-stage-dot')));
    const prevVisible = cardEls.map((el) => !el.classList.contains('is-hidden'));

    const commitIdxUi = (/** @type {number} */ idx, /** @type {boolean} */ immediateAura) => {
      stageIdx = clampStageIndex(idx, items.length);
      if (shellEl) shellEl.setAttribute('data-stage-index', String(stageIdx));
      if (prevBtn) prevBtn.disabled = stageIdx <= 0;
      if (nextBtn) nextBtn.disabled = stageIdx >= items.length - 1;
      syncStageRailScroll(railEl, stageCrown ? stageCrown.getPosition() : stageIdx, stageIdx, dotEls, true);
      if (spotEl) {
        spotEl.classList.toggle('is-single-col', !items[stageIdx]?.description);
        spotEl.innerHTML = renderSpotlight(stageIdx);
      }
      if (stageAuraTimer) { clearTimeout(stageAuraTimer); stageAuraTimer = null; }
      if (immediateAura) {
        applyStageAura(stageIdx);
      } else {
        stageAuraTimer = setTimeout(() => {
          stageAuraTimer = null;
          if (stageWrap.isConnected) applyStageAura(stageIdx);
        }, 95);
      }
    };

    stageCrown = createStageCrownController({
      count: items.length,
      initialIndex: stageIdx,
      reducedMotion: () => Boolean(
        document.documentElement.classList.contains('aria-reduced-motion')
        || document.body?.classList.contains('perf-minimal')
      ),
      onFrame: (floatPos, nearestIdx, rolling) => {
        if (viewportEl) viewportEl.classList.toggle('is-crown-rolling', rolling);
        const curSlots = computeVinylStageSlots(items.length, floatPos, 3);
        for (let i = 0; i < cardEls.length; i++) {
          const slot = curSlots[i];
          if (!slot) continue;
          if (!slot.visible && !prevVisible[i]) continue;
          prevVisible[i] = slot.visible;
          const el = cardEls[i];
          if (!el) continue;
          el.classList.toggle('is-center', slot.isCenter);
          el.classList.toggle('is-hidden', !slot.visible);
          el.style.setProperty('--st-tx', `${slot.tx}px`);
          el.style.setProperty('--st-tz', `${slot.tz}px`);
          el.style.setProperty('--st-ry', `${slot.ry}deg`);
          el.style.setProperty('--st-s', String(slot.scale));
          el.style.setProperty('--st-op', String(slot.opacity));
          el.style.setProperty('--st-z', String(slot.zIndex));
        }
        syncStageRailScroll(railEl, floatPos, nearestIdx, dotEls, false);
      },
      onIndexChange: (nextIdx) => commitIdxUi(nextIdx, false),
      onSettle: (finalIdx) => commitIdxUi(finalIdx, true),
    });

    requestAnimationFrame(() => {
      if (stageWrap.isConnected) syncStageRailScroll(railEl, stageIdx, stageIdx, dotEls, true);
    });
    applyStageAura(stageIdx);
  };

  /* 表冠式连续滚轮（主展台与底部缩略胶片条均支持无停顿连续滚动） */
  stageWrap.addEventListener('wheel', (e) => {
    if (uniView !== 'stage' || items.length <= 1 || !stageCrown) return;
    const target = /** @type {Element | null} */ (e.target instanceof Element ? e.target : null);
    if (!target?.closest('.pl-stage-viewport, .pl-stage-rail')) return;
    const deltaPx = normalizeCrownWheelDelta(e);
    if (Math.abs(deltaPx) < 0.5) return;
    e.preventDefault();
    stageCrown.feedWheel(deltaPx);
  }, { passive: false });

  /* 展台鼠标/触控横向连续拖滑 + 甩手惯性 */
  let dragPid = -1;
  let dragDownX = 0;
  let dragDownY = 0;
  let dragActive = false;

  stageWrap.addEventListener('pointerdown', (e) => {
    if (uniView !== 'stage' || items.length <= 1 || !stageCrown) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = /** @type {Element | null} */ (e.target instanceof Element ? e.target : null);
    if (!target?.closest('.pl-stage-viewport') || target.closest('button')) return;
    dragPid = e.pointerId;
    dragDownX = e.clientX;
    dragDownY = e.clientY;
    dragActive = false;
  }, { passive: true });

  stageWrap.addEventListener('pointermove', (e) => {
    if (e.pointerId !== dragPid || !stageCrown) return;
    const dx = e.clientX - dragDownX;
    const dy = e.clientY - dragDownY;
    if (!dragActive) {
      if (Math.abs(dx) < 8 || Math.abs(dx) <= Math.abs(dy)) return;
      dragActive = true;
      stageWrap.querySelector('.pl-stage-viewport')?.classList.add('is-crown-dragging');
      stageCrown.beginDrag(e.clientX);
    }
    stageCrown.moveDrag(e.clientX);
  }, { passive: true });

  const endUniDrag = (/** @type {PointerEvent} */ e) => {
    if (e.pointerId !== dragPid) return;
    dragPid = -1;
    if (dragActive) {
      dragActive = false;
      stageWrap.querySelector('.pl-stage-viewport')?.classList.remove('is-crown-dragging');
      suppressStageClickUntil = Date.now() + 120;
      stageCrown?.endDrag();
    }
  };
  stageWrap.addEventListener('pointerup', endUniDrag, { passive: true });
  stageWrap.addEventListener('pointercancel', endUniDrag, { passive: true });

  stageWrap.addEventListener('click', (e) => {
    const target = /** @type {Element | null} */ (e.target instanceof Element ? e.target : null);
    if (!target) return;
    const playBtn = target.closest('[data-uni-play]');
    if (playBtn) {
      e.stopPropagation();
      opts.onQuickPlay?.(Number(playBtn.getAttribute('data-uni-play') || 0));
      return;
    }
    const openBtn = target.closest('[data-uni-open]');
    if (openBtn) {
      e.stopPropagation();
      opts.onOpen(Number(openBtn.getAttribute('data-uni-open') || 0));
      return;
    }
    const stepBtn = target.closest('[data-stage-step]');
    if (stepBtn) {
      e.stopPropagation();
      stageCrown?.stepBy(Number(stepBtn.getAttribute('data-stage-step') || 0));
      return;
    }
    const jumpBtn = target.closest('[data-stage-jump]');
    if (jumpBtn) {
      e.stopPropagation();
      stageCrown?.goTo(Number(jumpBtn.getAttribute('data-stage-jump') || 0));
      return;
    }
    const card = target.closest('.pl-stage-card[data-stage-idx]');
    if (card) {
      e.stopPropagation();
      if (Date.now() < suppressStageClickUntil) return;
      const idx = Number(card.getAttribute('data-stage-idx'));
      if (idx !== stageIdx) stageCrown?.goTo(idx);
      else opts.onOpen(idx);
    }
  });

  stageWrap.addEventListener('keydown', (e) => {
    if (uniView !== 'stage' || items.length <= 1 || !stageCrown) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stageCrown.stepBy(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      stageCrown.stepBy(1);
    }
  });

  const denBtns = [
    { key: 'compact', label: '紧凑' },
    { key: 'cozy', label: '舒适' },
    { key: 'poster', label: '大海报' },
  ];
  bar.innerHTML = `
    <span class="pl-uni-bar-count">${items.length} 项精选</span>
    <div class="pl-gal-controls">
      <div class="pl-gal-seg" role="group" aria-label="歌单视图切换">
        <button type="button" class="pl-gal-seg-btn${uniView === 'lattice' ? ' is-active' : ''}" data-uni-view="lattice" aria-pressed="${uniView === 'lattice' ? 'true' : 'false'}">${SVG_VIEW_LATTICE}<span>光影晶格</span></button>
        <button type="button" class="pl-gal-seg-btn${uniView === 'stage' ? ' is-active' : ''}" data-uni-view="stage" aria-pressed="${uniView === 'stage' ? 'true' : 'false'}">${SVG_VIEW_STAGE}<span>封面展台</span></button>
        <button type="button" class="pl-gal-seg-btn${uniView === 'classic' ? ' is-active' : ''}" data-uni-view="classic" aria-pressed="${uniView === 'classic' ? 'true' : 'false'}">${SVG_VIEW_CLASSIC}<span>经典宫格</span></button>
      </div>
      <div class="pl-gal-density-wrap${uniView === 'stage' ? ' is-collapsed' : ''}" aria-hidden="${uniView === 'stage' ? 'true' : 'false'}">
        <div class="pl-gal-density" role="group" aria-label="海报密度">
          ${denBtns.map((d) => `<button type="button" class="pl-gal-den-btn${density === d.key ? ' is-active' : ''}" data-uni-den="${escapeHtml(d.key)}" aria-pressed="${density === d.key ? 'true' : 'false'}"${uniView === 'stage' ? ' tabindex="-1"' : ''}>${escapeHtml(d.label)}</button>`).join('')}
        </div>
      </div>
    </div>`;
  const uniSegGroup = /** @type {HTMLElement | null} */ (bar.querySelector('.pl-gal-seg'));
  const uniDenWrap = /** @type {HTMLElement | null} */ (bar.querySelector('.pl-gal-density-wrap'));
  const uniDenGroup = /** @type {HTMLElement | null} */ (bar.querySelector('.pl-gal-density'));

  const syncBar = (/** @type {boolean} */ animate) => {
    const showDensity = uniView !== 'stage';
    if (uniSegGroup) {
      uniSegGroup.querySelectorAll('[data-uni-view]').forEach((el) => {
        const on = el.getAttribute('data-uni-view') === uniView;
        el.classList.toggle('is-active', on);
        el.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      syncSegmentedThumb(uniSegGroup, { animate });
    }
    if (uniDenWrap) {
      uniDenWrap.classList.toggle('is-collapsed', !showDensity);
      uniDenWrap.setAttribute('aria-hidden', showDensity ? 'false' : 'true');
    }
    if (uniDenGroup) {
      uniDenGroup.querySelectorAll('[data-uni-den]').forEach((el) => {
        const on = el.getAttribute('data-uni-den') === density;
        el.classList.toggle('is-active', on);
        el.setAttribute('aria-pressed', on ? 'true' : 'false');
        if (showDensity) el.removeAttribute('tabindex');
        else el.setAttribute('tabindex', '-1');
      });
      syncSegmentedThumb(uniDenGroup, { animate: animate && showDensity });
    }
  };

  let uniInitialized = false;
  const syncMode = () => {
    gridEl.setAttribute('data-density', density);
    gridEl.setAttribute('data-view-mode', uniView);
    syncBar(uniInitialized);
    uniInitialized = true;
    if (uniView === 'stage') {
      gridEl.hidden = true;
      stageWrap.hidden = false;
      renderStage();
    } else {
      cleanupStageCrown();
      stageWrap.hidden = true;
      gridEl.hidden = false;
    }
  };

  bar.addEventListener('click', (e) => {
    const target = /** @type {Element | null} */ (e.target instanceof Element ? e.target : null);
    if (!target) return;
    const vBtn = target.closest('[data-uni-view]');
    if (vBtn) {
      const rawV = vBtn.getAttribute('data-uni-view');
      const next = rawV === 'stage' ? 'stage' : (rawV === 'classic' ? 'classic' : 'lattice');
      if (next !== uniView) {
        uniView = next;
        saveGalleryPrefs({ viewStyle: next });
        syncMode();
      }
      return;
    }
    const dBtn = target.closest('[data-uni-den]');
    if (dBtn) {
      const next = dBtn.getAttribute('data-uni-den') || 'cozy';
      if (next !== density) {
        density = /** @type {any} */ (next);
        saveGalleryPrefs({ density });
        syncMode();
      }
    }
  });

  syncMode();
}

/**
 * 从已渲染的歌曲行 DOM 与可选歌曲数组提取统一的单曲画廊项（零重复数据解析）
 * @param {HTMLElement[]} rows
 * @param {any[]} [songs]
 * @returns {Array<{
 *   idx: number,
 *   title: string,
 *   artist: string,
 *   cover: string,
 *   meta: string,
 *   playing: boolean,
 *   hasNextBtn: boolean,
 *   hasFavBtn: boolean,
 *   isFavActive: boolean,
 *   rowEl: HTMLElement,
 *   fallbackRgb: [number, number, number],
 * }>}
 */
export function extractSongViewItems(rows, songs = []) {
  const sameLen = Array.isArray(songs) && songs.length === rows.length;
  return rows.map((rowEl, idx) => {
    const raw = sameLen ? songs[idx] : null;
    const title = (
      rowEl.querySelector('.result-title, .hp-track-title')?.textContent
      || raw?.title || raw?.song || raw?.name || '未知歌曲'
    ).trim();
    const artist = (
      rowEl.querySelector('.result-artist-txt')?.textContent
      || rowEl.querySelector('.result-artist, .hp-track-artist')?.textContent
      || raw?.artist || raw?.singer || raw?.author || '未知歌手'
    ).trim();
    const imgEl = /** @type {HTMLImageElement | null} */ (rowEl.querySelector('img.result-cover, .result-cover img, img'));
    const cover = String(raw?.cover || imgEl?.getAttribute('src') || raw?.pic || '').trim();
    const metaCol = rowEl.querySelector('.result-meta-col');
    const meta = metaCol
      ? (metaCol.children.length
          ? Array.from(metaCol.children).map((el) => (el.textContent || '').trim()).filter(Boolean).join(' · ')
          : (metaCol.textContent || '').trim())
      : '';
    const playing = rowEl.classList.contains('now-playing-active') || rowEl.classList.contains('is-playing');
    const nextBtn = rowEl.querySelector('[data-action="playnext"], [data-hpact="next"], [title*="下一首"]');
    const favBtn = rowEl.querySelector('[data-hpact="fav"], [data-action="fav"], [title*="收藏"]');
    const isFavActive = Boolean(favBtn && (favBtn.classList.contains('active-fav') || favBtn.classList.contains('is-fav')));
    return {
      idx,
      title,
      artist,
      cover,
      meta,
      playing,
      hasNextBtn: Boolean(nextBtn),
      hasFavBtn: Boolean(favBtn),
      isFavActive,
      rowEl,
      fallbackRgb: pickDeterministicRgb(`${title}|${artist}|${idx}`),
    };
  });
}

/**
 * 为全站所有歌曲列表页（歌单详情 / 收藏 / 榜单 / 日推 / 最近 / 本地 / 热门歌单 / 搜索 / 歌手页）
 * 挂载与歌单画廊 100% 一致的视图切换：列表 / 光影晶格 / 封面展台 / 经典宫格 + 三档海报密度。
 *
 * @param {HTMLElement} container
 * @param {{
 *   songs?: any[],
 *   rows: HTMLElement[],
 *   insertBeforeNode?: Element | null,
 *   showFilter?: boolean,
 *   kind?: 'song'|'artist'|'playlist',
 *   filterPlaceholder?: string,
 *   fallbackRgb?: [number, number, number],
 *   noViewFade?: boolean,
 * }} opts
 */
/**
 * 直接从歌曲数据数组构建统一的单曲画廊项（切源原地更新用，零隐藏行 DOM 扫描）
 * @param {any[]} songs
 * @param {{ favKeys?: Set<string> | undefined, favoriteKey?: (song: any) => string, formatMeta?: ((song: any) => string) | undefined, hasNextBtn?: boolean, hasFavBtn?: boolean }} [opts]
 */
function buildSongViewItemsFromData(songs, opts = {}) {
  const curId = (() => {
    try {
      const cur = /** @type {any} */ (globalThis).currentSongData;
      return cur && cur.id != null ? String(cur.id) : '';
    } catch { return ''; }
  })();
  const favKeys = opts.favKeys instanceof Set ? opts.favKeys : null;
  const formatMeta = typeof opts.formatMeta === 'function' ? opts.formatMeta : null;
  const hasNextBtn = opts.hasNextBtn !== false;
  const hasFavBtn = opts.hasFavBtn !== false;
  return (Array.isArray(songs) ? songs : []).map((raw, idx) => {
    const title = String(raw?.song || raw?.name || raw?.title || '未知歌曲').trim();
    const artist = String(raw?.singer || raw?.artist || raw?.author || '未知歌手').trim();
    const cover = String(raw?.cover || raw?.pic || '').trim();
    const meta = formatMeta ? formatMeta(raw) : '';
    const playing = Boolean(curId && raw?.id != null && String(raw.id) === curId);
    const favKey = opts.favoriteKey ? opts.favoriteKey(raw) : raw && (raw.songmid || raw.mid || raw.hash || raw.id)
      ? `${raw.source || ''}|${raw.songmid || raw.mid || raw.hash || raw.id}`
      : '';
    const isFavActive = Boolean(favKeys && favKey && favKeys.has(favKey));
    return {
      idx,
      title,
      artist,
      cover,
      meta,
      playing,
      hasNextBtn,
      hasFavBtn,
      isFavActive,
      rowEl: /** @type {HTMLElement | null} */ (null),
      fallbackRgb: pickDeterministicRgb(`${title}|${artist}|${idx}`),
    };
  });
}

/**
 * @param {HTMLElement} container
 * @param {{
 *   songs?: any[],
 *   rows: HTMLElement[],
 *   insertBeforeNode?: Element | null,
 *   showFilter?: boolean,
 *   kind?: 'song'|'artist'|'playlist',
 *   filterPlaceholder?: string,
 *   fallbackRgb?: [number, number, number],
 *   noViewFade?: boolean,
 *   onPlay?: ((idx: number, song?: any) => void) | undefined,
 *   onSubAction?: ((idx: number, kind: 'next'|'fav', song?: any) => void) | undefined,
 *   buildRowsHtml?: ((songs: any[]) => string) | undefined,
 *   favKeys?: Set<string> | undefined,
 *   favoriteKey?: (song: any) => string,
 *   formatMeta?: ((song: any) => string) | undefined,
 * }} opts
 */
function mountSongGalleryViews(container, opts) {
  const rows = Array.isArray(opts.rows) ? opts.rows : [];
  const initSongs = Array.isArray(opts.songs) ? opts.songs : [];
  if (!rows.length && !initSongs.length) return null;
  if (typeof document === 'undefined') return null;

  const kind = opts.kind === 'artist' ? 'artist' : (opts.kind === 'playlist' ? 'playlist' : 'song');
  const KIND_TEXT = kind === 'artist'
    ? { badge: '歌手', cta: '进入主页', empty: '暂无歌手', icon: SVG_OPEN_ARROW, hideSubActs: true }
    : kind === 'playlist'
      ? { badge: '歌单', cta: '打开歌单', empty: '暂无歌单', icon: SVG_OPEN_ARROW, hideSubActs: true }
      : { badge: '单曲', cta: '播放此曲', empty: '暂无匹配歌曲', icon: SVG_PLAY_MD, hideSubActs: false };

  let items = rows.length ? extractSongViewItems(rows, initSongs) : buildSongViewItemsFromData(initSongs, opts);
  let onPlayCb = typeof opts.onPlay === 'function' ? opts.onPlay : null;
  let onSubActionCb = typeof opts.onSubAction === 'function' ? opts.onSubAction : null;
  let buildRowsHtmlCb = typeof opts.buildRowsHtml === 'function' ? opts.buildRowsHtml : null;
  let currentSongsRef = initSongs;
  let rowsStale = rows.length === 0;
  const prefs = loadSongViewPrefs();
  /** @type {'list'|'lattice'|'stage'|'classic'} */
  let viewStyle = normalizeSongViewStyle(prefs.viewStyle);
  let density = prefs.density || 'cozy';
  let filterQuery = '';

  /* 若当前列表含正在播放曲目，封面展台默认直接聚焦在该曲 */
  const playingPos = items.findIndex((it) => it.playing);
  let stageIdx = playingPos >= 0 ? playingPos : 0;

  const toolbar = document.createElement('div');
  toolbar.className = 'pl-detail-filter-bar pl-song-view-bar';
  const placeholder = opts.filterPlaceholder || '筛选列表内歌曲或歌手...';
  const leftHtml = opts.showFilter
    ? `
      <div class="pl-song-bar-left">
        <div class="pl-detail-filter-box">
          <span class="pl-detail-filter-ico">${SVG_SEARCH}</span>
          <input type="text" class="pl-detail-filter-input" placeholder="${escapeHtml(placeholder)}" aria-label="${escapeHtml(placeholder)}">
          <button type="button" class="pl-detail-filter-clear" title="清空筛选" aria-label="清空筛选" hidden>${SVG_CLEAR}</button>
        </div>
        <span class="pl-detail-filter-stat" aria-live="polite"></span>
      </div>`
    : `<div class="pl-song-bar-left"><span class="pl-uni-bar-count">${items.length} 首歌曲</span></div>`;

  toolbar.innerHTML = `${leftHtml}<div class="pl-gal-controls pl-song-view-controls"></div>`;

  const host = document.createElement('div');
  host.className = 'pl-song-gallery-host';
  host.hidden = true;
  const gridWrap = document.createElement('div');
  gridWrap.className = `pl-song-lattice-grid is-sleeve-grid${opts.noViewFade ? ' is-no-fade' : ''}`;
  const stageWrap = document.createElement('div');
  stageWrap.className = `pl-song-stage-wrap${opts.noViewFade ? ' is-no-fade' : ''}`;
  stageWrap.hidden = true;
  host.appendChild(gridWrap);
  host.appendChild(stageWrap);

  const insertRef = opts.insertBeforeNode && opts.insertBeforeNode.parentNode === container
    ? opts.insertBeforeNode
    : (rows[0]?.parentNode === container ? rows[0] : container.querySelector('.hp-tracks, #hpTrackList'));

  if (insertRef && insertRef.parentNode === container) {
    container.insertBefore(toolbar, insertRef);
    container.insertBefore(host, insertRef);
  } else {
    container.appendChild(toolbar);
    container.appendChild(host);
  }

  const controlsSlot = /** @type {HTMLElement} */ (toolbar.querySelector('.pl-song-view-controls'));
  const inputEl = /** @type {HTMLInputElement | null} */ (toolbar.querySelector('.pl-detail-filter-input'));
  const clearBtn = /** @type {HTMLButtonElement | null} */ (toolbar.querySelector('.pl-detail-filter-clear'));
  const statEl = /** @type {HTMLElement | null} */ (toolbar.querySelector('.pl-detail-filter-stat'));

  /** @type {ReturnType<typeof createStageCrownController>|null} */
  let stageCrown = null;
  /** @type {ReturnType<typeof setTimeout>|null} */
  let stageAuraTimer = null;
  let suppressStageClickUntil = 0;
  let auraSeq = 0;
  let visibleItems = items.slice();

  const cleanupStageCrown = () => {
    stageCrown?.destroy();
    stageCrown = null;
    if (stageAuraTimer) { clearTimeout(stageAuraTimer); stageAuraTimer = null; }
  };

  const auraLeafEl = /** @type {HTMLElement | null} */ (container.querySelector(':scope > .pl-detail-aura'));

  const applySongAura = (/** @type {typeof items[number] | undefined} */ item, /** @type {HTMLImageElement | null} */ imgEl) => {
    if (!item) return;
    const seq = ++auraSeq;
    const degraded = isDetailMotionDegraded();
    /* 仅把动态氛围色写到零子节点的 .pl-detail-aura 与 .pl-stage-floor-glow 叶节点，
       避免 60fps 改容器自定义属性触发数百张子卡片全量样式重算 */
    const targetAura = auraLeafEl || container;
    const floorGlowEl = /** @type {HTMLElement | null} */ (stageWrap.querySelector('.pl-stage-floor-glow'));
    const applyRgb = (/** @type {[number, number, number]} */ rgb) => {
      transitionAuraRgb(targetAura, '--detail-aura-rgb', rgb, { durationMs: 420, instant: degraded });
      if (floorGlowEl) {
        transitionAuraRgb(floorGlowEl, '--detail-aura-rgb', rgb, { durationMs: 420, instant: degraded });
      }
    };
    if (!item.cover) {
      applyRgb(item.fallbackRgb);
      return;
    }
    resolveCoverAuraRgb(item.cover, item.fallbackRgb, imgEl).then((rgb) => {
      if (seq !== auraSeq || !container.isConnected) return;
      applyRgb(rgb);
    }).catch((e) => logCatch('playlistDetail', e));
  };

  const triggerPlayItem = (/** @type {typeof items[number] | undefined} */ item) => {
    if (!item) return;
    items.forEach((it) => { it.playing = (it === item); });
    if (onPlayCb) {
      onPlayCb(item.idx, currentSongsRef[item.idx]);
    } else if (item.rowEl && item.rowEl.isConnected) {
      item.rowEl.click();
    } else {
      return;
    }
    applySongAura(item, null);
    if (viewStyle === 'lattice' || viewStyle === 'classic') {
      gridWrap.querySelectorAll('.pl-song-sleeve-card:not([hidden])').forEach((card) => {
        const isMe = Number(card.getAttribute('data-song-idx')) === item.idx;
        card.classList.toggle('is-playing-song', isMe);
        const existingPill = card.querySelector('.pl-song-playing-pill');
        if (isMe && !existingPill) {
          const art = card.querySelector('.pl-sleeve-art');
          if (art) {
            const pill = document.createElement('span');
            pill.className = 'pl-song-playing-pill';
            pill.setAttribute('aria-hidden', 'true');
            pill.innerHTML = '<span class="pl-eq-wave"><i></i><i></i><i></i></span>';
            art.appendChild(pill);
          }
        } else if (!isMe && existingPill) {
          existingPill.remove();
        }
      });
    } else if (viewStyle === 'stage') {
      const spotEl = stageWrap.querySelector('.pl-stage-spotlight');
      if (spotEl) spotEl.innerHTML = renderStageSpotlight(stageIdx);
    }
  };

  const triggerRowSubAction = (/** @type {typeof items[number] | undefined} */ item, /** @type {'next'|'fav'} */ kind) => {
    if (!item) return;
    if (onSubActionCb) {
      onSubActionCb(item.idx, kind, currentSongsRef[item.idx]);
      if (kind === 'fav') item.isFavActive = !item.isFavActive;
      return;
    }
    if (!item.rowEl || !item.rowEl.isConnected) return;
    const sel = kind === 'next'
      ? '[data-action="playnext"], [data-hpact="next"], [title*="下一首"]'
      : '[data-hpact="fav"], [data-action="fav"], [title*="收藏"]';
    const btn = /** @type {HTMLElement | null} */ (item.rowEl.querySelector(sel));
    if (btn) {
      btn.click();
      if (kind === 'fav') {
        item.isFavActive = !item.isFavActive;
      }
    }
  };

  const viewDefs = [
    { key: 'list', label: '列表', icon: SVG_VIEW_LIST },
    { key: 'lattice', label: '光影晶格', icon: SVG_VIEW_LATTICE },
    { key: 'stage', label: '封面展台', icon: SVG_VIEW_STAGE },
    { key: 'classic', label: '经典宫格', icon: SVG_VIEW_CLASSIC },
  ];
  const denDefs = [
    { key: 'compact', label: '紧凑' },
    { key: 'cozy', label: '舒适' },
    { key: 'poster', label: '大海报' },
  ];
  const initShowDensity = viewStyle === 'lattice' || viewStyle === 'classic';
  controlsSlot.innerHTML = `
    <div class="pl-gal-seg" role="group" aria-label="歌曲视图切换">
      ${viewDefs.map((v) => `
        <button type="button" class="pl-gal-seg-btn${viewStyle === v.key ? ' is-active' : ''}" data-song-view="${escapeHtml(v.key)}" aria-pressed="${viewStyle === v.key ? 'true' : 'false'}">
          ${v.icon}<span>${escapeHtml(v.label)}</span>
        </button>`).join('')}
    </div>
    <div class="pl-gal-density-wrap${initShowDensity ? '' : ' is-collapsed'}" aria-hidden="${initShowDensity ? 'false' : 'true'}">
      <div class="pl-gal-density" role="group" aria-label="海报密度">
        ${denDefs.map((d) => `
          <button type="button" class="pl-gal-den-btn${density === d.key ? ' is-active' : ''}" data-song-den="${escapeHtml(d.key)}" aria-pressed="${density === d.key ? 'true' : 'false'}"${initShowDensity ? '' : ' tabindex="-1"'}>${escapeHtml(d.label)}</button>`).join('')}
      </div>
    </div>`;
  const songSegGroup = /** @type {HTMLElement | null} */ (controlsSlot.querySelector('.pl-gal-seg'));
  const songDenWrap = /** @type {HTMLElement | null} */ (controlsSlot.querySelector('.pl-gal-density-wrap'));
  const songDenGroup = /** @type {HTMLElement | null} */ (controlsSlot.querySelector('.pl-gal-density'));
  let songControlsInitialized = false;

  const renderControls = () => {
    const animate = songControlsInitialized;
    songControlsInitialized = true;
    const showDensity = viewStyle === 'lattice' || viewStyle === 'classic';
    if (songSegGroup) {
      songSegGroup.querySelectorAll('[data-song-view]').forEach((el) => {
        const on = el.getAttribute('data-song-view') === viewStyle;
        el.classList.toggle('is-active', on);
        el.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      syncSegmentedThumb(songSegGroup, { animate });
    }
    if (songDenWrap) {
      songDenWrap.classList.toggle('is-collapsed', !showDensity);
      songDenWrap.setAttribute('aria-hidden', showDensity ? 'false' : 'true');
    }
    if (songDenGroup) {
      songDenGroup.querySelectorAll('[data-song-den]').forEach((el) => {
        const on = el.getAttribute('data-song-den') === density;
        el.classList.toggle('is-active', on);
        el.setAttribute('aria-pressed', on ? 'true' : 'false');
        if (showDensity) el.removeAttribute('tabindex');
        else el.setAttribute('tabindex', '-1');
      });
      syncSegmentedThumb(songDenGroup, { animate: animate && showDensity });
    }
  };

  const gridCover = (/** @type {string} */ url) => container.id === 'rankList' && viewStyle === 'lattice'
    ? rankGridCover(url, density, window.devicePixelRatio)
    : url;
  const buildSingleCardHtml = (/** @type {typeof items[number]} */ it, /** @type {number} */ pos) => {
    const fbStr = rgbTupleToCssVar(it.fallbackRgb);
    const num = String(it.idx + 1).padStart(2, '0');
    const loadAttr = pos < 16 ? 'eager' : 'lazy';
    const artHtml = it.cover
      ? `<div class="pl-art-fallback" style="--pl-fb-rgb:${fbStr};">${SVG_MUSIC_NOTE}</div><img class="pl-art-img is-overlay" src="${escapeHtml(gridCover(it.cover))}" alt="" loading="${loadAttr}" decoding="async" onerror="this.style.display='none'">`
      : `<div class="pl-art-fallback" style="--pl-fb-rgb:${fbStr};">${SVG_MUSIC_NOTE}</div>`;
    const metaSub = it.meta ? `${it.artist} · ${it.meta}` : it.artist;
    const quickBtns = (it.hasNextBtn || it.hasFavBtn) ? `
      <div class="pl-song-card-acts">
        ${it.hasNextBtn ? `<button type="button" class="pl-song-card-act" data-song-act="next" data-song-idx="${it.idx}" title="下一首播放" aria-label="下一首播放">${SVG_PLAY_NEXT}</button>` : ''}
        ${it.hasFavBtn ? `<button type="button" class="pl-song-card-act${it.isFavActive ? ' is-fav' : ''}" data-song-act="fav" data-song-idx="${it.idx}" title="收藏" aria-label="收藏">${SVG_HEART}</button>` : ''}
      </div>` : '';
    return `
      <div class="pl-sleeve-card pl-song-sleeve-card${it.playing ? ' is-playing-song' : ''}" data-song-idx="${it.idx}" style="--card-aura-rgb:${fbStr};" tabindex="0" aria-label="${escapeHtml(`${it.title} - ${it.artist}`)}">
        <div class="pl-sleeve-inner">
          <div class="pl-sleeve-glint" aria-hidden="true"></div>
          <div class="pl-sleeve-art">
            ${artHtml}
            <span class="pl-sleeve-badge">${num}</span>
            ${it.playing ? '<span class="pl-song-playing-pill" aria-hidden="true"><span class="pl-eq-wave"><i></i><i></i><i></i></span></span>' : ''}
            ${quickBtns}
            <button type="button" class="pl-sleeve-play" data-song-play="${it.idx}" title="${KIND_TEXT.cta}" aria-label="${KIND_TEXT.cta}">${KIND_TEXT.icon}</button>
          </div>
          <div class="pl-sleeve-body pl-song-sleeve-body">
            <div class="pl-sleeve-head">
              <div class="pl-sleeve-title" title="${escapeHtml(it.title)}">${escapeHtml(it.title)}</div>
              <div class="pl-sleeve-meta" title="${escapeHtml(metaSub)}">${escapeHtml(metaSub)}</div>
            </div>
          </div>
        </div>
      </div>`;
  };

  /**
   * 原地复用已有 `.pl-song-sleeve-card` DOM 池（仅更新变化的文本与封面 src），
   * 彻底消灭切源重建 60 张卡片带来的 20ms+ 阻塞与 50k 游离节点 GC 抖动。
   */
  const patchSingleCardEl = (/** @type {HTMLElement} */ card, /** @type {typeof items[number]} */ it, /** @type {number} */ pos) => {
    const fbStr = rgbTupleToCssVar(it.fallbackRgb);
    const num = String(it.idx + 1).padStart(2, '0');
    const metaSub = it.meta ? `${it.artist} · ${it.meta}` : it.artist;
    if (card.hidden) card.hidden = false;
    const changedIndex = card.dataset.songIdx !== String(it.idx);
    if (changedIndex) card.setAttribute('data-song-idx', String(it.idx));
    card.classList.toggle('is-playing-song', Boolean(it.playing));
    card.style.setProperty('--card-aura-rgb', fbStr);
    card.setAttribute('aria-label', `${it.title} - ${it.artist}`);

    const art = /** @type {HTMLElement | null} */ (card.querySelector('.pl-sleeve-art'));
    if (art) {
      const fb = /** @type {HTMLElement | null} */ (art.querySelector(':scope > .pl-art-fallback'));
      if (fb) fb.style.setProperty('--pl-fb-rgb', fbStr);
      let img = /** @type {HTMLImageElement | null} */ (art.querySelector(':scope > img.pl-art-img'));
      if (it.cover) {
        if (!img) {
          img = document.createElement('img');
          img.className = 'pl-art-img is-overlay';
          img.alt = '';
          img.decoding = 'async';
          img.onerror = function onErr() { this.style.display = 'none'; };
          if (fb && fb.nextSibling) art.insertBefore(img, fb.nextSibling);
          else art.insertBefore(img, art.firstChild);
        }
        img.style.display = '';
        const loading = pos < 21 ? 'eager' : 'lazy';
        if (img.loading !== loading) img.loading = loading;
        const nextSrc = gridCover(it.cover);
        if (img.getAttribute('src') !== nextSrc) {
          // 上一次未解码完成的槽位不能把旧图地址和延迟带入新一轮。
          delete img.dataset.inkPendingPrev;
          delete img.dataset.inkPendingDelay;
          delete img.dataset.inkNoAnim;
          delete img.dataset.inkRealSrc;
          delete img.dataset.inkEager;
          delete img.dataset.ariaInk;
          img.setAttribute('src', nextSrc);
        }
      } else if (img) {
        img.remove();
      }
      const badge = art.querySelector(':scope > .pl-sleeve-badge');
      if (badge && badge.textContent !== num) badge.textContent = num;
      const pill = art.querySelector(':scope > .pl-song-playing-pill');
      if (it.playing && !pill) {
        const p = document.createElement('span');
        p.className = 'pl-song-playing-pill';
        p.setAttribute('aria-hidden', 'true');
        p.innerHTML = '<span class="pl-eq-wave"><i></i><i></i><i></i></span>';
        art.appendChild(p);
      } else if (!it.playing && pill) {
        pill.remove();
      }
      if (changedIndex) {
        art.querySelector('[data-song-play]')?.setAttribute('data-song-play', String(it.idx));
        art.querySelector('[data-song-act="next"]')?.setAttribute('data-song-idx', String(it.idx));
      }
      const favBtn = art.querySelector('[data-song-act="fav"]');
      if (favBtn) {
        if (changedIndex) favBtn.setAttribute('data-song-idx', String(it.idx));
        favBtn.classList.toggle('is-fav', Boolean(it.isFavActive));
      }
    }
    const titleEl = card.querySelector('.pl-sleeve-title');
    if (titleEl && titleEl.textContent !== it.title) {
      titleEl.textContent = it.title;
      titleEl.setAttribute('title', it.title);
    }
    const metaEl = card.querySelector('.pl-sleeve-meta');
    if (metaEl && metaEl.textContent !== metaSub) {
      metaEl.textContent = metaSub;
      metaEl.setAttribute('title', metaSub);
    }
  };

  /** @type {Map<Element, () => void> | null} */
  let pendingCards = null;
  // 键盘、点击和悬浮可能抢在该卡片的波纹之前，交互时立即填充该槽位。
  const fillTarget = (/** @type {Event} */ e) => {
    if (!pendingCards?.size || !(e.target instanceof Element)) return;
    const card = e.target.closest('.pl-song-sleeve-card, .pl-track-row');
    if (!card) return;
    const fill = pendingCards.get(card);
    if (fill) { pendingCards.delete(card); fill(); }
  };
  const fillEvents = ['pointerover', 'focusin', 'click', 'keydown'];
  for (const event of fillEvents) container.addEventListener(event, fillTarget, true);
  const finishPendingRows = () => {
    if (!pendingCards?.size || container.dataset.songViewMode !== 'list') return;
    for (const fill of pendingCards.values()) fill();
    pendingCards.clear();
  };

  const renderGridCards = (inPlace = false, /** @type {Map<Element, () => void> | null} */ updates = null) => {
    pendingCards?.clear();
    pendingCards = updates;
    if (gridWrap.dataset.density !== density) gridWrap.dataset.density = density;
    const mode = viewStyle === 'classic' ? 'classic' : 'lattice';
    if (gridWrap.dataset.viewMode !== mode) gridWrap.dataset.viewMode = mode;
    if (!visibleItems.length) {
      gridWrap.innerHTML = `
        <div class="pl-gal-empty pl-song-gal-empty">
          <div class="pl-gal-empty-icon">${SVG_MUSIC_NOTE}</div>
          <div class="pl-gal-empty-title">${KIND_TEXT.empty}</div>
        </div>`;
      return;
    }
    const existingCards = inPlace
      ? /** @type {HTMLElement[]} */ (Array.from(gridWrap.querySelectorAll(':scope > .pl-song-sleeve-card')))
      : [];
    if (inPlace && existingCards.length > 0) {
      const emptyEl = gridWrap.querySelector(':scope > .pl-song-gal-empty');
      if (emptyEl) emptyEl.remove();
      const shared = Math.min(existingCards.length, visibleItems.length);
      for (let i = 0; i < shared; i++) {
        const cardEl = existingCards[i];
        const item = visibleItems[i];
        if (!cardEl || !item) continue;
        if (updates && !cardEl.hidden && cardEl.dataset.songIdx === String(item.idx) && !cardEl.matches(':focus-within, :hover')) {
          // scrollToMatch 在下一帧查找播放项，需立即更新定位标记。
          cardEl.classList.toggle('is-playing-song', Boolean(item.playing));
          updates.set(cardEl, () => patchSingleCardEl(cardEl, item, i));
        } else patchSingleCardEl(cardEl, item, i);
      }
      if (visibleItems.length > existingCards.length) {
        const tmp = document.createElement('div');
        let extraHtml = '';
        for (let i = existingCards.length; i < visibleItems.length; i++) {
          const item = visibleItems[i];
          if (item) extraHtml += buildSingleCardHtml(item, i);
        }
        tmp.innerHTML = extraHtml;
        const frag = document.createDocumentFragment();
        while (tmp.firstElementChild) frag.appendChild(tmp.firstElementChild);
        gridWrap.appendChild(frag);
      } else {
        for (let i = visibleItems.length; i < existingCards.length; i++) {
          const cardEl = existingCards[i];
          if (!cardEl) continue;
          if (i < 80) cardEl.hidden = true;
          else cardEl.remove();
        }
      }
      return;
    }
    gridWrap.innerHTML = visibleItems.map((it, pos) => buildSingleCardHtml(it, pos)).join('');
  };

  const renderStageSpotlight = (/** @type {number} */ pos) => {
    const it = visibleItems[pos];
    if (!it) return '';
    return `
      <div class="pl-spot-left">
        <div class="pl-spot-kicker">
          ${it.meta ? `<span class="pl-spot-badge">${escapeHtml(it.meta)}</span>` : `<span class="pl-spot-badge">${KIND_TEXT.badge}</span>`}
          <span class="pl-spot-counter">${pos + 1} / ${visibleItems.length}</span>
          ${it.playing ? '<span class="pl-eq-wave" aria-hidden="true"><i></i><i></i><i></i></span>' : ''}
        </div>
        <h3 class="pl-spot-title">${escapeHtml(it.title)}</h3>
        <div class="pl-spot-sub">${escapeHtml(it.artist)}</div>
        <div class="pl-spot-actions">
          <button type="button" class="pl-spot-btn is-primary" data-song-play="${it.idx}">
            ${KIND_TEXT.icon}<span>${KIND_TEXT.cta}</span>
          </button>
          ${!KIND_TEXT.hideSubActs && it.hasNextBtn ? `
            <button type="button" class="pl-spot-btn" data-song-act="next" data-song-idx="${it.idx}">
              ${SVG_PLAY_NEXT}<span>下一首播放</span>
            </button>` : ''}
          ${!KIND_TEXT.hideSubActs && it.hasFavBtn ? `
            <button type="button" class="pl-spot-btn${it.isFavActive ? ' is-fav' : ''}" data-song-act="fav" data-song-idx="${it.idx}">
              ${SVG_HEART}<span>${it.isFavActive ? '已收藏' : '收藏'}</span>
            </button>` : ''}
        </div>
      </div>`;
  };

  const renderSongStage = () => {
    cleanupStageCrown();
    if (!visibleItems.length) {
      stageWrap.innerHTML = `
        <div class="pl-gal-empty pl-song-gal-empty">
          <div class="pl-gal-empty-icon">${SVG_MUSIC_NOTE}</div>
          <div class="pl-gal-empty-title">暂无匹配歌曲</div>
        </div>`;
      return;
    }
    stageIdx = clampStageIndex(stageIdx, visibleItems.length);
    const slots = computeVinylStageSlots(visibleItems.length, stageIdx, 3);
    stageWrap.innerHTML = `
      <div class="pl-stage-shell" data-stage-index="${stageIdx}" data-stage-total="${visibleItems.length}">
        <div class="pl-stage-viewport" tabindex="0" aria-label="3D 歌曲封面展台，使用左右方向键或滚轮切换歌曲">
          <button type="button" class="pl-stage-nav is-prev" data-stage-step="-1" title="上一个曲目" aria-label="上一个曲目"${stageIdx <= 0 ? ' disabled' : ''}>${SVG_CHEVRON_LEFT}</button>
          <div class="pl-stage-track">
            ${visibleItems.map((it, i) => {
              const slot = slots[i];
              if (!slot) return '';
              const fbStr = rgbTupleToCssVar(it.fallbackRgb);
              const styleStr = [
                `--st-tx:${slot.tx}px`,
                `--st-tz:${slot.tz}px`,
                `--st-ry:${slot.ry}deg`,
                `--st-s:${slot.scale}`,
                `--st-op:${slot.opacity}`,
                `--st-z:${slot.zIndex}`,
                `--card-aura-rgb:${fbStr}`,
              ].join(';');
              const artHtml = it.cover
                ? `<div class="pl-art-fallback" style="--pl-fb-rgb:${fbStr};">${SVG_MUSIC_NOTE}</div><img class="pl-art-img is-overlay" src="${escapeHtml(it.cover)}" alt="" loading="${Math.abs(i - stageIdx) <= 2 ? 'eager' : 'lazy'}" decoding="async" onerror="this.style.display='none'">`
                : `<div class="pl-art-fallback" style="--pl-fb-rgb:${fbStr};">${SVG_MUSIC_NOTE}</div>`;
              return `
                <div class="pl-stage-card${slot.isCenter ? ' is-center' : ''}${slot.visible ? '' : ' is-hidden'}" data-stage-idx="${i}" data-song-idx="${it.idx}" style="${styleStr}">
                  <div class="pl-stage-sleeve">
                    ${artHtml}
                    <span class="pl-sleeve-badge">${String(it.idx + 1).padStart(2, '0')}</span>
                    <button type="button" class="pl-sleeve-play" data-song-play="${it.idx}" title="${KIND_TEXT.cta}" aria-label="${KIND_TEXT.cta}">${KIND_TEXT.icon}</button>
                  </div>
                  <div class="pl-stage-caption">
                    <div class="pl-stage-cap-title">${escapeHtml(it.title)}</div>
                    <div class="pl-stage-cap-sub">${escapeHtml(it.artist)}</div>
                  </div>
                </div>`;
            }).join('')}
          </div>
          <button type="button" class="pl-stage-nav is-next" data-stage-step="1" title="下一个曲目" aria-label="下一个曲目"${stageIdx >= visibleItems.length - 1 ? ' disabled' : ''}>${SVG_CHEVRON_RIGHT}</button>
          <div class="pl-stage-floor-glow" aria-hidden="true"></div>
        </div>
        <div class="pl-stage-spotlight is-single-col">${renderStageSpotlight(stageIdx)}</div>
        <div class="pl-stage-rail" role="tablist" aria-label="曲目快速定位">
          ${visibleItems.map((it, i) => {
            const fbStr = rgbTupleToCssVar(it.fallbackRgb);
            return `
              <button type="button" class="pl-stage-dot${i === stageIdx ? ' is-active' : ''}" data-stage-jump="${i}" title="${escapeHtml(`${it.title} - ${it.artist}`)}" aria-label="${escapeHtml(it.title)}" aria-selected="${i === stageIdx ? 'true' : 'false'}">
                ${it.cover
                  ? `<img src="${escapeHtml(it.cover)}" alt="" loading="lazy" decoding="async">`
                  : `<span class="pl-stage-dot-fb" style="--pl-fb-rgb:${fbStr};">${escapeHtml(it.title.slice(0, 1))}</span>`}
              </button>`;
          }).join('')}
        </div>
      </div>`;

    const shellEl = /** @type {HTMLElement | null} */ (stageWrap.querySelector('.pl-stage-shell'));
    const viewportEl = /** @type {HTMLElement | null} */ (stageWrap.querySelector('.pl-stage-viewport'));
    const railEl = /** @type {HTMLElement | null} */ (stageWrap.querySelector('.pl-stage-rail'));
    const spotEl = /** @type {HTMLElement | null} */ (stageWrap.querySelector('.pl-stage-spotlight'));
    const prevBtn = /** @type {HTMLButtonElement | null} */ (stageWrap.querySelector('.pl-stage-nav.is-prev'));
    const nextBtn = /** @type {HTMLButtonElement | null} */ (stageWrap.querySelector('.pl-stage-nav.is-next'));
    const cardEls = /** @type {HTMLElement[]} */ (Array.from(stageWrap.querySelectorAll('.pl-stage-card')));
    const dotEls = /** @type {HTMLElement[]} */ (Array.from(stageWrap.querySelectorAll('.pl-stage-dot')));
    const prevVisible = cardEls.map((el) => !el.classList.contains('is-hidden'));
    /** 追踪当前可见窗口卡片下标，onFrame 仅更新窗口内外差集（O(1) 而非 O(N)） */
    /** @type {Set<number>} */
    const activeCardSet = new Set();
    for (let i = 0; i < prevVisible.length; i++) {
      if (prevVisible[i]) activeCardSet.add(i);
    }

    const commitIdxUi = (/** @type {number} */ pos, /** @type {boolean} */ immediateAura) => {
      stageIdx = clampStageIndex(pos, visibleItems.length);
      if (shellEl) shellEl.setAttribute('data-stage-index', String(stageIdx));
      if (prevBtn) prevBtn.disabled = stageIdx <= 0;
      if (nextBtn) nextBtn.disabled = stageIdx >= visibleItems.length - 1;
      syncStageRailScroll(railEl, stageCrown ? stageCrown.getPosition() : stageIdx, stageIdx, dotEls, true);
      if (spotEl) spotEl.innerHTML = renderStageSpotlight(stageIdx);
      if (stageAuraTimer) { clearTimeout(stageAuraTimer); stageAuraTimer = null; }
      const focused = visibleItems[stageIdx];
      const img = /** @type {HTMLImageElement | null} */ (stageWrap.querySelector(`.pl-stage-card[data-stage-idx="${stageIdx}"] img`));
      if (immediateAura) {
        applySongAura(focused, img);
      } else {
        stageAuraTimer = setTimeout(() => {
          stageAuraTimer = null;
          if (stageWrap.isConnected) applySongAura(focused, img);
        }, 95);
      }
    };

    stageCrown = createStageCrownController({
      count: visibleItems.length,
      initialIndex: stageIdx,
      reducedMotion: () => Boolean(
        document.documentElement.classList.contains('aria-reduced-motion')
        || document.body?.classList.contains('perf-minimal')
      ),
      onFrame: (floatPos, nearestIdx, rolling) => {
        if (viewportEl) viewportEl.classList.toggle('is-crown-rolling', rolling);
        const curSlots = computeVinylStageSlots(visibleItems.length, floatPos, 3);
        const winLo = Math.max(0, Math.floor(floatPos) - 4);
        const winHi = Math.min(cardEls.length - 1, Math.ceil(floatPos) + 4);
        /* 仅隐藏离开窗口的旧卡片 */
        for (const oldIdx of activeCardSet) {
          if (oldIdx < winLo || oldIdx > winHi) {
            const el = cardEls[oldIdx];
            if (el) {
              el.classList.remove('is-center');
              el.classList.add('is-hidden');
            }
            prevVisible[oldIdx] = false;
            activeCardSet.delete(oldIdx);
          }
        }
        /* 仅更新当前可见窗口内 ≤9 张卡片 */
        for (let i = winLo; i <= winHi; i++) {
          const slot = curSlots[i];
          if (!slot) continue;
          if (!slot.visible && !prevVisible[i]) continue;
          prevVisible[i] = slot.visible;
          const el = cardEls[i];
          if (!el) continue;
          el.classList.toggle('is-center', slot.isCenter);
          el.classList.toggle('is-hidden', !slot.visible);
          if (slot.visible) {
            activeCardSet.add(i);
            el.style.setProperty('--st-tx', `${slot.tx}px`);
            el.style.setProperty('--st-tz', `${slot.tz}px`);
            el.style.setProperty('--st-ry', `${slot.ry}deg`);
            el.style.setProperty('--st-s', String(slot.scale));
            el.style.setProperty('--st-op', String(slot.opacity));
            el.style.setProperty('--st-z', String(slot.zIndex));
          } else {
            activeCardSet.delete(i);
          }
        }
        syncStageRailScroll(railEl, floatPos, nearestIdx, dotEls, false);
      },
      onIndexChange: (nextPos) => commitIdxUi(nextPos, false),
      onSettle: (finalPos) => commitIdxUi(finalPos, true),
    });

    requestAnimationFrame(() => {
      if (stageWrap.isConnected) syncStageRailScroll(railEl, stageIdx, stageIdx, dotEls, true);
    });
    const firstImg = /** @type {HTMLImageElement | null} */ (stageWrap.querySelector(`.pl-stage-card[data-stage-idx="${stageIdx}"] img`));
    applySongAura(visibleItems[stageIdx], firstImg);
  };

  const materializeListRowsIfStale = (/** @type {Map<Element, () => void> | null} */ updates) => {
    if (!rowsStale || !buildRowsHtmlCb) return;
    rowsStale = false;
    const existingRows = /** @type {HTMLElement[]} */ (Array.from(container.querySelectorAll(':scope > .result-item')));
    const canPatchInPlace = existingRows.length > 0
      && existingRows.every((r) => r.querySelector('.result-title') && r.querySelector('.result-artist') && r.querySelector('.result-actions'));
    if (canPatchInPlace && existingRows.length >= items.length) {
      /* 原地复用既有行与 SVG 按钮（切源/连点零 780 节点销毁重建、零 GC 与全表重排） */
      const n = items.length;
      const patchRow = (/** @type {number} */ idx) => {
        const el = existingRows[idx];
        const it = items[idx];
        if (!el || !it) return;
        const raw = currentSongsRef[idx] || {};
        const sno = el.querySelector('.rank-sno');
        if (sno && sno.textContent !== String(idx + 1)) sno.textContent = String(idx + 1);
        const tEl = el.querySelector('.result-title');
        if (tEl && tEl.textContent !== it.title) tEl.textContent = it.title;
        const aEl = el.querySelector('.result-artist');
        if (aEl && aEl.textContent !== it.artist) aEl.textContent = it.artist;
        const metaCol = el.querySelector('.result-meta-col');
        if (metaCol) {
          const badge = metaCol.querySelector('.result-meta-badge');
          const metaStr = String(it.meta || '');
          const parts = metaStr.split(' · ');
          if (badge && parts[0] && badge.textContent !== parts[0]) badge.textContent = parts[0];
          const durStr = parts.length > 1 ? parts.slice(1).join(' · ') : '';
          let durSpan = badge ? badge.nextElementSibling : null;
          if (durStr) {
            if (!durSpan) {
              durSpan = document.createElement('span');
              metaCol.appendChild(durSpan);
            }
            if (durSpan.textContent !== durStr) durSpan.textContent = durStr;
          } else if (durSpan) {
            durSpan.remove();
          }
        }
        const coverEl = /** @type {HTMLElement | null} */ (el.querySelector('.result-cover'));
        const nextCover = galleryThumbnail(String(it.cover || raw.cover || '').trim(), 68, window.devicePixelRatio);
        if (coverEl && coverEl.tagName === 'IMG') {
          const img = /** @type {HTMLImageElement} */ (coverEl);
          if (nextCover && img.getAttribute('src') !== nextCover) {
            img.style.visibility = '';
            img.loading = 'lazy';
            delete img.dataset.ariaInk;
            delete img.dataset.inkNoAnim;
            delete img.dataset.inkPendingDelay;
            delete img.dataset.inkPendingPrev;
            img.setAttribute('src', nextCover);
          } else if (!nextCover) {
            // 与初次渲染使用相同的占位符，并彻底移除旧图及其加载回调。
            const placeholder = document.createElement('div');
            placeholder.className = 'result-cover rank-cover-placeholder';
            placeholder.innerHTML = SVG_MUSIC_NOTE;
            img.replaceWith(placeholder);
          }
        } else if (coverEl && nextCover) {
          const img = document.createElement('img');
          img.className = 'result-cover';
          img.alt = '';
          img.loading = 'lazy';
          img.decoding = 'async';
          img.src = nextCover;
          img.onerror = () => { img.style.visibility = 'hidden'; };
          coverEl.replaceWith(img);
        }
        // 复用按原位置进行，操作按钮的索引不变。
        const btn = el.querySelector('[data-action="fav-rank"]');
        if (btn) {
          btn.classList.toggle('active-fav', it.isFavActive);
          const title = it.isFavActive ? '取消收藏' : '收藏';
          if (btn.getAttribute('title') !== title) btn.setAttribute('title', title);
          const svg = btn.querySelector('svg');
          const fill = it.isFavActive ? 'currentColor' : 'none';
          if (svg && svg.getAttribute('fill') !== fill) svg.setAttribute('fill', fill);
        }
      };
      pendingCards = updates;
      for (let idx = 0; idx < n; idx++) {
        const el = existingRows[idx];
        const it = items[idx];
        if (!el || !it) continue;
        it.rowEl = el;
        if (el.dataset.i !== String(idx)) el.dataset.i = String(idx);
        el.classList.toggle('now-playing-active', Boolean(it.playing));
        el.classList.toggle('is-filter-hidden', false);
        if (updates && !el.matches(':focus-within, :hover')) updates.set(el, () => patchRow(idx));
        else patchRow(idx);
      }
      for (let idx = n; idx < existingRows.length; idx++) {
        existingRows[idx]?.remove();
      }
      return;
    }
    existingRows.forEach((n) => n.remove());
    const tmp = document.createElement('div');
    tmp.innerHTML = buildRowsHtmlCb(currentSongsRef);
    const frag = document.createDocumentFragment();
    const newRows = /** @type {HTMLElement[]} */ (Array.from(tmp.querySelectorAll('.result-item')));
    newRows.forEach((el, idx) => {
      el.classList.add('pl-track-row');
      if (items[idx]) items[idx].rowEl = el;
      frag.appendChild(el);
    });
    container.appendChild(frag);
  };

  const applyView = (inPlace = false, /** @type {Map<Element, () => void> | null} */ updates = null) => {
    if (!inPlace) finishPendingRows();
    pendingCards?.clear();
    if (container.classList.contains('song-grid-view')) container.classList.remove('song-grid-view');
    if (!inPlace) renderControls();
    if (viewStyle === 'list') {
      cleanupStageCrown();
      materializeListRowsIfStale(updates);
      if (container.classList.contains('is-song-gallery-active')) container.classList.remove('is-song-gallery-active');
      if (container.dataset.songViewMode !== 'list') container.dataset.songViewMode = 'list';
      if (!host.hidden) host.hidden = true;
      if (!gridWrap.hidden) gridWrap.hidden = true;
      if (!stageWrap.hidden) stageWrap.hidden = true;
    } else if (viewStyle === 'stage') {
      container.classList.add('is-song-gallery-active');
      container.setAttribute('data-song-view-mode', 'stage');
      host.hidden = false;
      gridWrap.hidden = true;
      stageWrap.hidden = false;
      renderSongStage();
    } else {
      cleanupStageCrown();
      if (!container.classList.contains('is-song-gallery-active')) container.classList.add('is-song-gallery-active');
      if (container.dataset.songViewMode !== viewStyle) container.dataset.songViewMode = viewStyle;
      if (host.hidden) host.hidden = false;
      if (!stageWrap.hidden) stageWrap.hidden = true;
      if (gridWrap.hidden) gridWrap.hidden = false;
      renderGridCards(inPlace, updates);
    }
  };

  /* 实时筛选同步至全部 4 种歌曲视图 */
  const applyFilter = () => {
    finishPendingRows();
    filterQuery = normalizeTrackQuery(inputEl?.value || '');
    if (clearBtn) clearBtn.hidden = !filterQuery;
    visibleItems = [];
    items.forEach((it) => {
      const ok = matchesTrackFilter(it.title, it.artist, filterQuery);
      if (it.rowEl) it.rowEl.classList.toggle('is-filter-hidden', !ok);
      if (ok) visibleItems.push(it);
    });
    if (statEl) {
      statEl.textContent = filterQuery ? `匹配 ${visibleItems.length} / ${items.length} 首` : '';
    }
    if (viewStyle === 'lattice' || viewStyle === 'classic') renderGridCards(true);
    else if (viewStyle === 'stage') {
      stageIdx = 0;
      renderSongStage();
    }
  };

  inputEl?.addEventListener('input', applyFilter);
  clearBtn?.addEventListener('click', () => {
    if (inputEl) { inputEl.value = ''; inputEl.focus(); }
    applyFilter();
  });

  /* 绑定 3D 指针微倾 + 镜面高光 + 悬停氛围色（氛围色仅作用于零子节点叶元素 .pl-detail-aura，零全表样式重算） */
  const cleanupSleeveEffects = bindUniversalSleeveEffects(gridWrap, {
    cardSelector: '.pl-song-sleeve-card',
    coverSelector: 'img.pl-art-img',
    auraHost: auraLeafEl || gridWrap,
    auraVar: '--detail-aura-rgb',
    skipInitialAura: true,
  });

  /* 卡片墙点击 / 键盘播放 */
  gridWrap.addEventListener('click', (e) => {
    const target = /** @type {Element | null} */ (e.target instanceof Element ? e.target : null);
    if (!target) return;
    const actBtn = target.closest('[data-song-act]');
    if (actBtn) {
      e.stopPropagation();
      const idx = Number(actBtn.getAttribute('data-song-idx') || -1);
      const act = actBtn.getAttribute('data-song-act') === 'fav' ? 'fav' : 'next';
      const item = items[idx];
      triggerRowSubAction(item, act);
      if (act === 'fav' && item) actBtn.classList.toggle('is-fav', item.isFavActive);
      return;
    }
    const playBtn = target.closest('[data-song-play]');
    if (playBtn) {
      e.stopPropagation();
      triggerPlayItem(items[Number(playBtn.getAttribute('data-song-play') || -1)]);
      return;
    }
    const card = target.closest('.pl-song-sleeve-card[data-song-idx]');
    if (card) {
      e.stopPropagation();
      triggerPlayItem(items[Number(card.getAttribute('data-song-idx') || -1)]);
    }
  });

  gridWrap.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const target = /** @type {Element | null} */ (e.target instanceof Element ? e.target : null);
    const card = target?.closest('.pl-song-sleeve-card[data-song-idx]');
    if (!card) return;
    e.preventDefault();
    triggerPlayItem(items[Number(card.getAttribute('data-song-idx') || -1)]);
  });

  /* 歌曲封面展台：表冠连续滚轮 + 拖拽甩手惯性 + 键盘方向键 */
  stageWrap.addEventListener('wheel', (e) => {
    if (viewStyle !== 'stage' || visibleItems.length <= 1 || !stageCrown) return;
    const target = /** @type {Element | null} */ (e.target instanceof Element ? e.target : null);
    if (!target?.closest('.pl-stage-viewport, .pl-stage-rail')) return;
    const deltaPx = normalizeCrownWheelDelta(e);
    if (Math.abs(deltaPx) < 0.5) return;
    e.preventDefault();
    stageCrown.feedWheel(deltaPx);
  }, { passive: false });

  let dragPid = -1;
  let dragDownX = 0;
  let dragDownY = 0;
  let dragActive = false;

  stageWrap.addEventListener('pointerdown', (e) => {
    if (viewStyle !== 'stage' || visibleItems.length <= 1 || !stageCrown) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = /** @type {Element | null} */ (e.target instanceof Element ? e.target : null);
    if (!target?.closest('.pl-stage-viewport') || target.closest('button')) return;
    dragPid = e.pointerId;
    dragDownX = e.clientX;
    dragDownY = e.clientY;
    dragActive = false;
  }, { passive: true });

  stageWrap.addEventListener('pointermove', (e) => {
    if (e.pointerId !== dragPid || !stageCrown) return;
    const dx = e.clientX - dragDownX;
    const dy = e.clientY - dragDownY;
    if (!dragActive) {
      if (Math.abs(dx) < 8 || Math.abs(dx) <= Math.abs(dy)) return;
      dragActive = true;
      stageWrap.querySelector('.pl-stage-viewport')?.classList.add('is-crown-dragging');
      stageCrown.beginDrag(e.clientX);
    }
    stageCrown.moveDrag(e.clientX);
  }, { passive: true });

  const endSongStageDrag = (/** @type {PointerEvent} */ e) => {
    if (e.pointerId !== dragPid) return;
    dragPid = -1;
    if (dragActive) {
      dragActive = false;
      stageWrap.querySelector('.pl-stage-viewport')?.classList.remove('is-crown-dragging');
      suppressStageClickUntil = Date.now() + 120;
      stageCrown?.endDrag();
    }
  };
  stageWrap.addEventListener('pointerup', endSongStageDrag, { passive: true });
  stageWrap.addEventListener('pointercancel', endSongStageDrag, { passive: true });

  stageWrap.addEventListener('click', (e) => {
    const target = /** @type {Element | null} */ (e.target instanceof Element ? e.target : null);
    if (!target) return;
    const actBtn = target.closest('[data-song-act]');
    if (actBtn) {
      e.stopPropagation();
      const idx = Number(actBtn.getAttribute('data-song-idx') || -1);
      const act = actBtn.getAttribute('data-song-act') === 'fav' ? 'fav' : 'next';
      const item = items[idx];
      triggerRowSubAction(item, act);
      if (act === 'fav') {
        const spotEl = stageWrap.querySelector('.pl-stage-spotlight');
        if (spotEl) spotEl.innerHTML = renderStageSpotlight(stageIdx);
      }
      return;
    }
    const playBtn = target.closest('[data-song-play]');
    if (playBtn) {
      e.stopPropagation();
      triggerPlayItem(items[Number(playBtn.getAttribute('data-song-play') || -1)]);
      return;
    }
    const stepBtn = target.closest('[data-stage-step]');
    if (stepBtn) {
      e.stopPropagation();
      stageCrown?.stepBy(Number(stepBtn.getAttribute('data-stage-step') || 0));
      return;
    }
    const jumpBtn = target.closest('[data-stage-jump]');
    if (jumpBtn) {
      e.stopPropagation();
      stageCrown?.goTo(Number(jumpBtn.getAttribute('data-stage-jump') || 0));
      return;
    }
    const card = target.closest('.pl-stage-card[data-stage-idx]');
    if (card) {
      e.stopPropagation();
      if (Date.now() < suppressStageClickUntil) return;
      const pos = Number(card.getAttribute('data-stage-idx'));
      if (pos !== stageIdx) stageCrown?.goTo(pos);
      else triggerPlayItem(visibleItems[pos]);
    }
  });

  stageWrap.addEventListener('keydown', (e) => {
    if (viewStyle !== 'stage' || visibleItems.length <= 1 || !stageCrown) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stageCrown.stepBy(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      stageCrown.stepBy(1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      triggerPlayItem(visibleItems[stageIdx]);
    }
  });

  /* 顶部视图与密度胶囊点击 */
  controlsSlot.addEventListener('click', (e) => {
    const target = /** @type {Element | null} */ (e.target instanceof Element ? e.target : null);
    if (!target) return;
    const vBtn = target.closest('[data-song-view]');
    if (vBtn) {
      const next = normalizeSongViewStyle(vBtn.getAttribute('data-song-view'));
      if (next !== viewStyle) {
        viewStyle = next;
        saveSongViewPrefs({ viewStyle: next });
        applyView();
        document.dispatchEvent(new CustomEvent('aria:song-view-changed', {
          detail: { viewStyle, density, source: container },
        }));
      }
      return;
    }
    const dBtn = target.closest('[data-song-den]');
    if (dBtn) {
      const next = /** @type {'compact'|'cozy'|'poster'} */ (dBtn.getAttribute('data-song-den') || 'cozy');
      if (next !== density) {
        density = next;
        saveSongViewPrefs({ density });
        applyView();
        document.dispatchEvent(new CustomEvent('aria:song-view-changed', {
          detail: { viewStyle, density, source: container },
        }));
      }
    }
  });

  /* 跨页面同步视图偏好（如从收藏页切到封面展台后，歌单详情页同步生效） */
  const onExternalViewChange = (/** @type {Event} */ ev) => {
    if (!container.isConnected) {
      cleanupAll();
      return;
    }
    const detail = /** @type {CustomEvent} */ (ev).detail;
    if (!detail || detail.source === container) return;
    const nextStyle = normalizeSongViewStyle(detail.viewStyle);
    const nextDen = detail.density || density;
    if (nextStyle !== viewStyle || nextDen !== density) {
      viewStyle = nextStyle;
      density = nextDen;
      applyView();
    }
  };
  document.addEventListener('aria:song-view-changed', onExternalViewChange);

  const cleanupAll = () => {
    for (const event of fillEvents) container.removeEventListener(event, fillTarget, true);
    pendingCards?.clear();
    cleanupStageCrown();
    cleanupSleeveEffects();
    cancelAuraRgb(auraLeafEl);
    document.removeEventListener('aria:song-view-changed', onExternalViewChange);
    _detailControllerMap.delete(container);
  };
  _songViewCleanupMap.set(container, cleanupAll);

  applyView();

  return {
    updateSongs(/** @type {any[]} */ nextSongs, /** @type {any} */ nextOpts = {}) {
      currentSongsRef = Array.isArray(nextSongs) ? nextSongs : [];
      if (typeof nextOpts.onPlay === 'function') onPlayCb = nextOpts.onPlay;
      if (typeof nextOpts.onSubAction === 'function') onSubActionCb = nextOpts.onSubAction;
      if (typeof nextOpts.buildRowsHtml === 'function') buildRowsHtmlCb = nextOpts.buildRowsHtml;
      items = buildSongViewItemsFromData(currentSongsRef, nextOpts);
      filterQuery = '';
      if (inputEl?.value) inputEl.value = '';
      if (clearBtn && !clearBtn.hidden) clearBtn.hidden = true;
      if (statEl?.textContent) statEl.textContent = '';
      visibleItems = items.slice();
      const nextPlayingPos = items.findIndex((it) => it.playing);
      stageIdx = nextPlayingPos >= 0 ? nextPlayingPos : 0;
      rowsStale = true;
      if (viewStyle !== 'list') {
        /* 卡片/展台模式下先移除旧隐藏行，等切回列表视图再按需构建，零闲置 DOM 负担 */
        container.querySelectorAll(':scope > .result-item').forEach((/** @type {Element} */ n) => n.remove());
      }
      applyView(true, nextOpts.cardUpdates);
      return true;
    },
  };
}
