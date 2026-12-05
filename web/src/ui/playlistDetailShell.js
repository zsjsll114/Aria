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
  clampStageIndex,
  collectItemCovers,
  computeCardTilt,
  computeVinylStageSlots,
  loadGalleryPrefs,
  pickDeterministicRgb,
  resolveCoverAuraRgb,
  rgbTupleToCssVar,
  saveGalleryPrefs,
  stepStageIndex,
  transitionAuraRgb,
} from '../core/playlistGallery.js';
import { logCatch } from '../services/log.js';

const SVG_MUSIC_NOTE = '<svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
const SVG_SEARCH = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.65" y2="16.65"/></svg>';
const SVG_CLEAR = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
const SVG_PLAY_SM = '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.69L9.54 5.98A.998.998 0 0 0 8 6.82z"/></svg>';
const SVG_PLAY_MD = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.69L9.54 5.98A.998.998 0 0 0 8 6.82z"/></svg>';
const SVG_VIEW_LATTICE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7.5" height="9" rx="2"/><rect x="13.5" y="3" width="7.5" height="6" rx="2"/><rect x="13.5" y="12" width="7.5" height="9" rx="2"/><rect x="3" y="15" width="7.5" height="6" rx="2"/></svg>';
const SVG_VIEW_STAGE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="4" width="10" height="16" rx="2.2"/><path d="M3.5 7.5v9"/><path d="M20.5 7.5v9"/></svg>';
const SVG_VIEW_CLASSIC = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><rect x="14" y="14" width="7" height="7" rx="1.6"/></svg>';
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
 *   animate?: boolean,
 *   animateHero?: boolean,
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
  container.style.setProperty('--detail-aura-rgb', rgbTupleToCssVar(fallbackRgb));

  /* 注入顶层无边界氛围光场（防重复） */
  container.querySelectorAll(':scope > .pl-detail-aura, :scope > .pl-detail-hero-wrap, :scope > .pl-detail-filter-bar').forEach((n) => n.remove());

  const auraEl = document.createElement('div');
  auraEl.className = 'pl-detail-aura';
  auraEl.setAttribute('aria-hidden', 'true');

  const attachFilterBar = (/** @type {Element | null} */ beforeNode) => {
    if (opts.skipFilterBar) return;
    const rows = Array.from(container.querySelectorAll(rowSelector));
    if (rows.length < 4) return;
    const filterBar = document.createElement('div');
    filterBar.className = 'pl-detail-filter-bar';
    filterBar.innerHTML = `
      <div class="pl-detail-filter-box">
        <span class="pl-detail-filter-ico">${SVG_SEARCH}</span>
        <input type="text" class="pl-detail-filter-input" placeholder="筛选歌单内歌曲或歌手..." aria-label="筛选歌单内歌曲或歌手">
        <button type="button" class="pl-detail-filter-clear" title="清空筛选" aria-label="清空筛选" hidden>${SVG_CLEAR}</button>
      </div>
      <span class="pl-detail-filter-stat" aria-live="polite"></span>`;

    const input = /** @type {HTMLInputElement | null} */ (filterBar.querySelector('.pl-detail-filter-input'));
    const clearBtn = /** @type {HTMLButtonElement | null} */ (filterBar.querySelector('.pl-detail-filter-clear'));
    const statEl = /** @type {HTMLElement | null} */ (filterBar.querySelector('.pl-detail-filter-stat'));

    const applyFilter = () => {
      const q = normalizeTrackQuery(input?.value || '');
      if (clearBtn) clearBtn.hidden = !q;
      let matched = 0;
      const liveRows = container.querySelectorAll(rowSelector);
      liveRows.forEach((row) => {
        const el = /** @type {HTMLElement} */ (row);
        const t = el.querySelector('.result-title, .hp-track-title')?.textContent || '';
        const a = el.querySelector('.result-artist, .hp-track-artist')?.textContent || '';
        const ok = matchesTrackFilter(t, a, q);
        el.classList.toggle('is-filter-hidden', !ok);
        if (ok) matched += 1;
      });
      if (statEl) {
        statEl.textContent = q ? `匹配 ${matched} / ${liveRows.length} 首` : '';
      }
    };

    input?.addEventListener('input', applyFilter);
    clearBtn?.addEventListener('click', () => {
      if (input) { input.value = ''; input.focus(); }
      applyFilter();
    });

    if (beforeNode && beforeNode.parentNode === container) {
      container.insertBefore(filterBar, beforeNode);
    } else {
      container.appendChild(filterBar);
    }
  };

  if (!opts.preserveExistingHero) {
    const heroWrap = document.createElement('div');
    heroWrap.className = `pl-detail-hero-wrap${shouldAnimateHero ? ' is-entering' : ''}`;
    const descHtml = opts.description
      ? `<div class="pl-detail-hero-desc">${escapeHtml(opts.description)}</div>`
      : '';
    const countLabel = songs.length > 0 ? `${songs.length} 首曲目` : '';
    heroWrap.innerHTML = `
      <div class="pl-detail-hero">
        <div class="pl-detail-hero-stage${playingHere ? ' is-playing-here' : ''}">
          <div class="pl-detail-hero-art">
            ${buildDetailHeroArtHtml(cover, covers, fallbackRgb)}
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
    attachFilterBar(insertRef);

    const heroArtEl = /** @type {HTMLElement | null} */ (heroWrap.querySelector('.pl-detail-hero-art'));
    const heroImg = /** @type {HTMLImageElement | null} */ (heroArtEl?.querySelector('img') || null);
    if (cover) {
      resolveCoverAuraRgb(cover, fallbackRgb, heroImg).then((rgb) => {
        if (!container.isConnected) return;
        transitionAuraRgb(container, '--detail-aura-rgb', rgb, { durationMs: 480, instant: isDetailMotionDegraded() });
      }).catch((e) => logCatch('playlistDetail', e));
    }
  } else {
    container.insertBefore(auraEl, container.firstElementChild);
    const tracksWrap = container.querySelector('#hpTrackList, .hp-tracks');
    if (tracksWrap) attachFilterBar(tracksWrap);
    const existingArt = /** @type {HTMLElement | null} */ (container.querySelector('.hp-detail-cover, .pl-detail-hero-art'));
    if (cover) {
      const img = /** @type {HTMLImageElement | null} */ (existingArt?.tagName === 'IMG' ? existingArt : (existingArt?.querySelector('img') || null));
      resolveCoverAuraRgb(cover, fallbackRgb, img).then((rgb) => {
        if (!container.isConnected) return;
        transitionAuraRgb(container, '--detail-aura-rgb', rgb, { durationMs: 480, instant: isDetailMotionDegraded() });
      }).catch((e) => logCatch('playlistDetail', e));
    }
  }

  /* 升级曲目行：序曲索引 / 悬浮播控三角 / 正在播放声波律动 / 轻量阶梯入场 */
  const allRows = container.querySelectorAll(rowSelector);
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
 * }} opts
 */
export function bindUniversalSleeveEffects(rootEl, opts) {
  if (!rootEl || typeof document === 'undefined') return;
  const cardSel = opts.cardSelector;
  const coverSel = opts.coverSelector || 'img';
  const auraHost = opts.auraHost || rootEl;

  /** @type {HTMLElement | null} */
  let activeCard = null;
  let rafId = 0;
  let pendingX = 0;
  let pendingY = 0;
  let auraSeq = 0;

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
    const rect = activeCard.getBoundingClientRect();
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
      transitionAuraRgb(auraHost, '--gal-aura-rgb', fb, { durationMs: 460, instant: degraded });
      return;
    }
    resolveCoverAuraRgb(cover, fb, img).then((rgb) => {
      if (seq !== auraSeq || !auraHost.isConnected) return;
      transitionAuraRgb(auraHost, '--gal-aura-rgb', rgb, { durationMs: 480, instant: degraded });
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
      if (card) {
        updateAuraForCard(card);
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
  });

  rootEl.addEventListener('focusin', (e) => {
    const target = /** @type {Element | null} */ (e.target instanceof Element ? e.target : null);
    const card = /** @type {HTMLElement | null} */ (target?.closest(cardSel) || null);
    if (card) updateAuraForCard(card);
  });

  /* 初始为首张卡片平滑采样氛围光场 */
  const firstCard = /** @type {HTMLElement | null} */ (rootEl.querySelector(cardSel));
  if (firstCard) updateAuraForCard(firstCard);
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

  container.classList.remove('pl-uni-aura-host');
  container.classList.add('pl-detail-enhanced');
  container.style.setProperty('--detail-aura-rgb', rgbTupleToCssVar(fallbackRgb));
  container.querySelectorAll(':scope > .pl-detail-aura, :scope > .pl-detail-filter-bar').forEach((n) => n.remove());

  const auraEl = document.createElement('div');
  auraEl.className = 'pl-detail-aura';
  auraEl.setAttribute('aria-hidden', 'true');
  container.insertBefore(auraEl, container.firstElementChild);

  const allRows = container.querySelectorAll(rowSelector);
  if (!opts.skipFilterBar && allRows.length >= 6) {
    const filterBar = document.createElement('div');
    filterBar.className = 'pl-detail-filter-bar';
    filterBar.innerHTML = `
      <div class="pl-detail-filter-box">
        <span class="pl-detail-filter-ico">${SVG_SEARCH}</span>
        <input type="text" class="pl-detail-filter-input" placeholder="筛选列表内歌曲或歌手..." aria-label="筛选列表内歌曲或歌手">
        <button type="button" class="pl-detail-filter-clear" title="清空筛选" aria-label="清空筛选" hidden>${SVG_CLEAR}</button>
      </div>
      <span class="pl-detail-filter-stat" aria-live="polite"></span>`;
    const input = /** @type {HTMLInputElement | null} */ (filterBar.querySelector('.pl-detail-filter-input'));
    const clearBtn = /** @type {HTMLButtonElement | null} */ (filterBar.querySelector('.pl-detail-filter-clear'));
    const statEl = /** @type {HTMLElement | null} */ (filterBar.querySelector('.pl-detail-filter-stat'));
    const applyFilter = () => {
      const q = normalizeTrackQuery(input?.value || '');
      if (clearBtn) clearBtn.hidden = !q;
      let matched = 0;
      const liveRows = container.querySelectorAll(rowSelector);
      liveRows.forEach((row) => {
        const el = /** @type {HTMLElement} */ (row);
        const t = el.querySelector('.result-title')?.textContent || '';
        const a = el.querySelector('.result-artist')?.textContent || '';
        const ok = matchesTrackFilter(t, a, q);
        el.classList.toggle('is-filter-hidden', !ok);
        if (ok) matched += 1;
      });
      if (statEl) statEl.textContent = q ? `匹配 ${matched} / ${liveRows.length} 首` : '';
    };
    input?.addEventListener('input', applyFilter);
    clearBtn?.addEventListener('click', () => {
      if (input) { input.value = ''; input.focus(); }
      applyFilter();
    });
    const beforeNode = opts.filterBeforeSelector
      ? container.querySelector(opts.filterBeforeSelector)
      : container.querySelector(rowSelector);
    if (beforeNode && beforeNode.parentNode === container) {
      container.insertBefore(filterBar, beforeNode);
    } else {
      container.appendChild(filterBar);
    }
  }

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

  if (cover) {
    const firstImg = /** @type {HTMLImageElement | null} */ (container.querySelector(`${rowSelector} img`));
    resolveCoverAuraRgb(cover, fallbackRgb, firstImg).then((rgb) => {
      if (!container.isConnected) return;
      transitionAuraRgb(container, '--detail-aura-rgb', rgb, { durationMs: 480, instant: isDetailMotionDegraded() });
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
    if (!it.cover) {
      transitionAuraRgb(hostEl, '--gal-aura-rgb', fb, { durationMs: 460, instant: degraded });
      return;
    }
    const img = /** @type {HTMLImageElement | null} */ (stageWrap.querySelector(`.pl-stage-card[data-stage-idx="${idx}"] img`));
    resolveCoverAuraRgb(it.cover, fb, img).then((rgb) => {
      if (seq !== auraSeq || !hostEl.isConnected) return;
      transitionAuraRgb(hostEl, '--gal-aura-rgb', rgb, { durationMs: 480, instant: degraded });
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

  const renderStage = () => {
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
          ${items.slice(0, 24).map((it, i) => {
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
    applyStageAura(stageIdx);
  };

  const setStageIdx = (/** @type {number} */ nextIdx) => {
    const clamped = clampStageIndex(nextIdx, items.length);
    if (clamped === stageIdx) return;
    stageIdx = clamped;
    const slots = computeVinylStageSlots(items.length, stageIdx, 3);
    stageWrap.querySelectorAll('.pl-stage-card').forEach((cardEl) => {
      const idx = Number(cardEl.getAttribute('data-stage-idx'));
      const slot = slots[idx];
      if (!slot) return;
      const el = /** @type {HTMLElement} */ (cardEl);
      el.classList.toggle('is-center', slot.isCenter);
      el.classList.toggle('is-hidden', !slot.visible);
      el.style.setProperty('--st-tx', `${slot.tx}px`);
      el.style.setProperty('--st-tz', `${slot.tz}px`);
      el.style.setProperty('--st-ry', `${slot.ry}deg`);
      el.style.setProperty('--st-s', String(slot.scale));
      el.style.setProperty('--st-op', String(slot.opacity));
      el.style.setProperty('--st-z', String(slot.zIndex));
    });
    const prevBtn = /** @type {HTMLButtonElement | null} */ (stageWrap.querySelector('.pl-stage-nav.is-prev'));
    const nextBtn = /** @type {HTMLButtonElement | null} */ (stageWrap.querySelector('.pl-stage-nav.is-next'));
    if (prevBtn) prevBtn.disabled = stageIdx <= 0;
    if (nextBtn) nextBtn.disabled = stageIdx >= items.length - 1;
    stageWrap.querySelectorAll('.pl-stage-dot').forEach((dotEl) => {
      const isAct = Number(dotEl.getAttribute('data-stage-jump')) === stageIdx;
      dotEl.classList.toggle('is-active', isAct);
      dotEl.setAttribute('aria-selected', isAct ? 'true' : 'false');
    });
    const spot = stageWrap.querySelector('.pl-stage-spotlight');
    if (spot) {
      spot.classList.toggle('is-single-col', !items[stageIdx]?.description);
      spot.innerHTML = renderSpotlight(stageIdx);
    }
    applyStageAura(stageIdx);
  };

  let wheelLockUntil = 0;
  stageWrap.addEventListener('wheel', (e) => {
    if (uniView !== 'stage' || items.length <= 1) return;
    const target = /** @type {Element | null} */ (e.target instanceof Element ? e.target : null);
    if (!target?.closest('.pl-stage-viewport')) return;
    const primary = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (Math.abs(primary) < 8) return;
    e.preventDefault();
    const now = Date.now();
    if (now < wheelLockUntil) return;
    wheelLockUntil = now + 150;
    setStageIdx(stepStageIndex(stageIdx, primary > 0 ? 1 : -1, items.length));
  }, { passive: false });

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
      setStageIdx(stepStageIndex(stageIdx, Number(stepBtn.getAttribute('data-stage-step') || 0), items.length));
      return;
    }
    const jumpBtn = target.closest('[data-stage-jump]');
    if (jumpBtn) {
      e.stopPropagation();
      setStageIdx(Number(jumpBtn.getAttribute('data-stage-jump') || 0));
      return;
    }
    const card = target.closest('.pl-stage-card[data-stage-idx]');
    if (card) {
      e.stopPropagation();
      const idx = Number(card.getAttribute('data-stage-idx'));
      if (idx !== stageIdx) setStageIdx(idx);
      else opts.onOpen(idx);
    }
  });

  stageWrap.addEventListener('keydown', (e) => {
    if (uniView !== 'stage' || items.length <= 1) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setStageIdx(stepStageIndex(stageIdx, -1, items.length));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setStageIdx(stepStageIndex(stageIdx, 1, items.length));
    }
  });

  const renderBar = () => {
    const denBtns = [
      { key: 'compact', label: '紧凑' },
      { key: 'cozy', label: '舒适' },
      { key: 'poster', label: '大海报' },
    ];
    const showDensity = uniView !== 'stage';
    bar.innerHTML = `
      <span class="pl-uni-bar-count">${items.length} 项精选</span>
      <div class="pl-gal-controls">
        <div class="pl-gal-seg" role="group" aria-label="歌单视图切换">
          <button type="button" class="pl-gal-seg-btn${uniView === 'lattice' ? ' is-active' : ''}" data-uni-view="lattice" aria-pressed="${uniView === 'lattice' ? 'true' : 'false'}">${SVG_VIEW_LATTICE}<span>光影晶格</span></button>
          <button type="button" class="pl-gal-seg-btn${uniView === 'stage' ? ' is-active' : ''}" data-uni-view="stage" aria-pressed="${uniView === 'stage' ? 'true' : 'false'}">${SVG_VIEW_STAGE}<span>封面展台</span></button>
          <button type="button" class="pl-gal-seg-btn${uniView === 'classic' ? ' is-active' : ''}" data-uni-view="classic" aria-pressed="${uniView === 'classic' ? 'true' : 'false'}">${SVG_VIEW_CLASSIC}<span>经典宫格</span></button>
        </div>
        ${showDensity ? `
        <div class="pl-gal-density" role="group" aria-label="海报密度">
          ${denBtns.map((d) => `<button type="button" class="pl-gal-den-btn${density === d.key ? ' is-active' : ''}" data-uni-den="${escapeHtml(d.key)}" aria-pressed="${density === d.key ? 'true' : 'false'}">${escapeHtml(d.label)}</button>`).join('')}
        </div>` : ''}
      </div>`;
  };

  const syncMode = () => {
    gridEl.setAttribute('data-density', density);
    gridEl.setAttribute('data-view-mode', uniView);
    renderBar();
    if (uniView === 'stage') {
      gridEl.hidden = true;
      stageWrap.hidden = false;
      renderStage();
    } else {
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
