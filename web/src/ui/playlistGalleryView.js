/* ============================================================
 * ui/playlistGalleryView.js — Aria 声景画廊三视图歌单选择界面
 *
 * 视图：
 *  1. lattice — 光影晶格（3D 指针倾斜纯净封面卡 + 镜面高光 + 前 3 首曲目速览）
 *  2. stage   — 封面展台（3D 弧形封面展台 + 滚轮/方向键翻阅 + 实时焦点曲目试听面板）
 *  3. classic — 经典宫格（保留三段式结构 + 封面密度切换 + 封面圆角一键播放）
 *
 * 约束遵守：
 *  - 所有外部文本统一经 escapeHtml() 转义（满足 aria/no-unescaped-html）
 *  - 无 emoji；播放图标统一采用圆角三角形 SVG
 *  - 零空 catch；错误走 logCatch
 *  - 软件渲染 / perf-low / perf-minimal / prefers-reduced-motion 自动停用 3D 指针倾斜
 * ============================================================ */

import { escapeHtml } from '../utils/formatters.js';
import {
  clampStageIndex,
  computeCardTilt,
  computeVinylStageSlots,
  consumeDensityTransition,
  countGalleryCategories,
  createStageCrownController,
  filterGalleryItems,
  loadGalleryPrefs,
  normalizeCrownWheelDelta,
  resolveCoverAuraRgb,
  rgbTupleToCssVar,
  saveGalleryPrefs,
  snapshotDensityVisible,
  snapshotSegmentedThumb,
  syncSegmentedThumb,
  syncStageRailScroll,
  transitionAuraRgb,
} from '../core/playlistGallery.js';
import { logCatch } from '../services/log.js';

/* ---------- 圆角精致矢量图标 ---------- */
const SVG_PLAY_ROUNDED = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.69L9.54 5.98A.998.998 0 0 0 8 6.82z"/></svg>';
const SVG_PLAY_SM = '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.69L9.54 5.98A.998.998 0 0 0 8 6.82z"/></svg>';
const SVG_MUSIC_NOTE = '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
const SVG_VIEW_LATTICE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7.5" height="9" rx="2"/><rect x="13.5" y="3" width="7.5" height="6" rx="2"/><rect x="13.5" y="12" width="7.5" height="9" rx="2"/><rect x="3" y="15" width="7.5" height="6" rx="2"/></svg>';
const SVG_VIEW_STAGE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="4" width="10" height="16" rx="2.2"/><path d="M3.5 7.5v9"/><path d="M20.5 7.5v9"/></svg>';
const SVG_VIEW_CLASSIC = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><rect x="14" y="14" width="7" height="7" rx="1.6"/></svg>';
const SVG_PLUS = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
const SVG_LINK = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
const SVG_TRASH = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
const SVG_CHEVRON_LEFT = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>';
const SVG_CHEVRON_RIGHT = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>';
const SVG_OPEN_ARROW = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7"/><polyline points="8 7 17 7 17 16"/></svg>';

/** 当前展台焦点条目 ID（跨重渲染尽量保持选中同一歌单） */
let _activeStageItemId = '';
/** 清理上一次挂载的全局键盘监听 */
/** @type {(() => void) | null} */
let _cleanupActiveListeners = null;

/**
 * 是否处于低性能 / 软件渲染 / 减弱动态效果模式
 * @returns {boolean}
 */
function isMotionDegraded() {
  if (typeof document === 'undefined') return true;
  const root = document.documentElement;
  const body = document.body;
  if (root.classList.contains('is-software-renderer') || root.classList.contains('aria-reduced-motion')) return true;
  if (body && (body.classList.contains('perf-low') || body.classList.contains('perf-minimal'))) return true;
  try {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
      return true;
    }
  } catch (e) { logCatch('playlistGallery', e); }
  return false;
}

/**
 * 构建封套封面 HTML（支持 4 图 2×2 拼贴、单图或音乐符号回退）
 * @param {import('../core/playlistGallery.js').GalleryItem} item
 * @param {boolean} [eager=false]
 * @returns {string}
 */
function buildArtworkHtml(item, eager = false) {
  const loadAttr = eager ? 'eager' : 'lazy';
  const fbRgb = rgbTupleToCssVar(item.fallbackRgb);
  if (item.covers && item.covers.length >= 4) {
    return `<div class="pl-art-mosaic">${item.covers.slice(0, 4).map((u) => `<img src="${escapeHtml(u)}" alt="" loading="${loadAttr}" decoding="async" onerror="this.style.visibility='hidden'">`).join('')}</div>`;
  }
  if (item.cover) {
    return `<div class="pl-art-fallback" style="--pl-fb-rgb: ${fbRgb};">${SVG_MUSIC_NOTE}</div><img class="pl-art-img is-overlay" src="${escapeHtml(item.cover)}" alt="" loading="${loadAttr}" decoding="async" onerror="this.style.display='none'">`;
  }
  return `<div class="pl-art-fallback" style="--pl-fb-rgb: ${fbRgb};">${SVG_MUSIC_NOTE}</div>`;
}

/**
 * 构建前 3 首曲目速览 HTML
 * @param {import('../core/playlistGallery.js').GalleryItem} item
 * @param {'card'|'spotlight'} variant
 * @returns {string}
 */
function buildTrackPeekHtml(item, variant = 'card') {
  const tracks = Array.isArray(item.previewTracks) ? item.previewTracks : [];
  if (!tracks.length) {
    const emptyText = item.kind === 'cloud'
      ? '打开后自动同步曲目速览'
      : (item.count > 0 ? '点击查看全部曲目' : '暂无曲目');
    return `<div class="pl-peek-empty">${escapeHtml(emptyText)}</div>`;
  }
  return tracks.map((t, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    return `
      <button type="button" class="pl-peek-row${variant === 'spotlight' ? ' is-spotlight' : ''}" data-gal-track="${escapeHtml(item.id)}" data-track-idx="${t.trackIndex}" title="${escapeHtml(`${t.title} - ${t.artist}`)}">
        <span class="pl-peek-idx">${num}</span>
        <span class="pl-peek-play-ico">${SVG_PLAY_SM}</span>
        <span class="pl-peek-title">${escapeHtml(t.title)}</span>
        <span class="pl-peek-artist">${escapeHtml(t.artist)}</span>
      </button>`;
  }).join('');
}

/**
 * 构建顶部一体化声景工具栏（来源筛选 + 云端平台入口 + 视图切换 + 封面密度 + 新建/导入）
 * @param {{
 *   prefs: { viewStyle: string, density: string, filter: string },
 *   counts: { all: number, mine: number, cloud: number, quick: number },
 *   platforms: Array<{ src: string, name: string, icon: string, online: boolean|null, count: number }>,
 * }} opts
 * @returns {string}
 */
function buildToolbarHtml({ prefs, counts, platforms }) {
  const showFilters = prefs.viewStyle !== 'classic';
  const showDensity = prefs.viewStyle !== 'stage';

  const filterDefs = [
    { key: 'all', label: '全部', count: counts.all },
    { key: 'mine', label: '我的歌单', count: counts.mine },
    { key: 'cloud', label: '云端歌单', count: counts.cloud },
    { key: 'quick', label: '快捷入口', count: counts.quick },
  ];

  const viewDefs = [
    { key: 'lattice', label: '光影晶格', icon: SVG_VIEW_LATTICE },
    { key: 'stage', label: '封面展台', icon: SVG_VIEW_STAGE },
    { key: 'classic', label: '经典宫格', icon: SVG_VIEW_CLASSIC },
  ];

  const densityDefs = [
    { key: 'compact', label: '紧凑' },
    { key: 'cozy', label: '舒适' },
    { key: 'poster', label: '大海报' },
  ];

  const filtersHtml = showFilters ? `
    <div class="pl-gal-filters" role="tablist" aria-label="歌单来源筛选">
      ${filterDefs.map((f) => `
        <button type="button" role="tab" aria-selected="${prefs.filter === f.key ? 'true' : 'false'}" class="pl-gal-filter-pill${prefs.filter === f.key ? ' is-active' : ''}" data-gal-filter="${escapeHtml(f.key)}">
          <span>${escapeHtml(f.label)}</span>
          <span class="pl-gal-filter-cnt">${f.count}</span>
        </button>`).join('')}
    </div>` : '<div class="pl-gal-classic-lead"><span class="pl-gal-classic-title">歌单总览</span></div>';

  const platBarHtml = showFilters ? `
    <div class="pl-gal-plat-strip" aria-label="云端音乐平台">
      <span class="pl-gal-plat-label">云端平台</span>
      ${platforms.map((p) => {
        const dotCls = p.online === true ? 'is-online' : (p.online === false ? 'is-off' : '');
        const hint = p.online === true
          ? (p.count > 0 ? `${p.count}` : '已连')
          : (p.online === false ? '未登录' : '查看');
        return `
          <button type="button" class="pl-gal-plat-chip selfplat-entry${p.online === false ? ' selfplat-off' : ''}" data-selfplat="${escapeHtml(p.src)}" title="${escapeHtml(p.name)}">
            <img src="${escapeHtml(p.icon)}" alt="" class="pl-gal-plat-ico">
            <span>${escapeHtml(p.name)}</span>
            <span class="pl-plat-state-dot ${dotCls}" aria-hidden="true"></span>
            <span class="pl-gal-plat-hint">${escapeHtml(hint)}</span>
          </button>`;
      }).join('')}
    </div>` : '';

  return `
    <div class="pl-gal-toolbar">
      <div class="pl-gal-toolbar-row">
        ${filtersHtml}
        <div class="pl-gal-controls">
          <div class="pl-gal-seg" role="group" aria-label="歌单视图切换">
            ${viewDefs.map((v) => `
              <button type="button" class="pl-gal-seg-btn${prefs.viewStyle === v.key ? ' is-active' : ''}" data-gal-view="${escapeHtml(v.key)}" aria-pressed="${prefs.viewStyle === v.key ? 'true' : 'false'}">
                ${v.icon}<span>${escapeHtml(v.label)}</span>
              </button>`).join('')}
          </div>
          <div class="pl-gal-density-wrap${showDensity ? '' : ' is-collapsed'}" aria-hidden="${showDensity ? 'false' : 'true'}">
            <div class="pl-gal-density" role="group" aria-label="海报密度">
              ${densityDefs.map((d) => `
                <button type="button" class="pl-gal-den-btn${prefs.density === d.key ? ' is-active' : ''}" data-gal-density="${escapeHtml(d.key)}" aria-pressed="${prefs.density === d.key ? 'true' : 'false'}"${showDensity ? '' : ' tabindex="-1"'}>${escapeHtml(d.label)}</button>`).join('')}
            </div>
          </div>
          <div class="pl-gal-actions">
            <button type="button" class="pl-head-pill" id="plHubImportAction">${SVG_LINK}<span>从链接导入</span></button>
            <button type="button" class="pl-head-pill is-accent" id="plHubCreateAction">${SVG_PLUS}<span>新建歌单</span></button>
          </div>
        </div>
      </div>
      ${platBarHtml}
    </div>`;
}

/**
 * 构建视图 1：光影晶格（Aria Prism Lattice — 3D 黑胶封套海报墙）
 * @param {import('../core/playlistGallery.js').GalleryItem[]} items
 * @param {string} density
 * @returns {string}
 */
function buildLatticeViewHtml(items, density) {
  if (!items.length) {
    return `
      <div class="pl-gal-empty">
        <div class="pl-gal-empty-icon">${SVG_MUSIC_NOTE}</div>
        <div class="pl-gal-empty-title">当前分类暂无歌单</div>
        <div class="pl-gal-empty-sub">可以通过右上角「新建歌单」「从链接导入」，或登录云端平台同步你的收藏</div>
      </div>`;
  }

  return `
    <div class="pl-lattice-grid" data-density="${escapeHtml(density)}">
      ${items.map((item, idx) => {
        const isCustom = item.kind === 'custom';
        const isQuick = item.kind === 'quick';
        const extraClasses = [
          'pl-sleeve-card',
          (isCustom || isQuick) ? 'playlist-item' : '',
          isCustom ? 'custom-playlist-item' : '',
          item.quickKind === 'now' ? 'now-playing-entry' : '',
          item.quickKind === 'recent' ? 'recent-entry' : '',
          item.quickKind === 'local' ? 'local-music-entry' : '',
          `tone-${item.badgeTone || 'mine'}`,
        ].filter(Boolean).join(' ');
        const pidAttr = (isCustom || isQuick) ? ` data-pid="${escapeHtml(item.pid)}"` : '';
        const cloudAttr = item.kind === 'cloud' ? ` data-selfplat-card="${escapeHtml(item.src)}:${item.cloudIdx}"` : '';
        const dragAttr = isCustom ? ' draggable="true"' : '';
        const auraStyle = `--card-aura-rgb: ${rgbTupleToCssVar(item.fallbackRgb)};`;
        return `
          <article class="${extraClasses}" data-gal-id="${escapeHtml(item.id)}"${pidAttr}${cloudAttr}${dragAttr} style="${auraStyle}" tabindex="0">
            <div class="pl-sleeve-inner">
              <div class="pl-sleeve-stage">
                <div class="pl-sleeve-art">
                  ${buildArtworkHtml(item, idx < 8)}
                  <div class="pl-sleeve-glint" aria-hidden="true"></div>
                  <span class="pl-sleeve-badge">${escapeHtml(item.badge)}</span>
                  ${item.canPlayDirect ? `
                    <button type="button" class="pl-sleeve-play" data-gal-play="${escapeHtml(item.id)}" title="直接播放全部" aria-label="播放全部">
                      ${SVG_PLAY_ROUNDED}
                    </button>` : ''}
                  ${item.canDelete ? `
                    <button type="button" class="fav-item-delete pl-sleeve-del" data-del-pl="${escapeHtml(item.pid)}" title="删除歌单" aria-label="删除歌单">
                      ${SVG_TRASH}
                    </button>` : ''}
                </div>
              </div>
              <div class="pl-sleeve-body">
                <div class="pl-sleeve-head">
                  <div class="pl-sleeve-title playlist-name">${escapeHtml(item.title)}</div>
                  <div class="pl-sleeve-meta playlist-meta">${escapeHtml(item.subtitle)}</div>
                </div>
                <div class="pl-sleeve-peek">
                  ${buildTrackPeekHtml(item, 'card')}
                </div>
              </div>
            </div>
          </article>`;
      }).join('')}
    </div>`;
}

/**
 * 构建唱片展台下方的焦点精选面板 HTML
 * @param {import('../core/playlistGallery.js').GalleryItem | undefined} item
 * @param {number} activeIdx
 * @param {number} total
 * @returns {string}
 */
function buildStageSpotlightHtml(item, activeIdx, total) {
  if (!item) return '';
  return `
    <div class="pl-spot-left">
      <div class="pl-spot-kicker">
        <span class="pl-spot-badge tone-${escapeHtml(item.badgeTone || 'mine')}">${escapeHtml(item.badge)}</span>
        <span class="pl-spot-counter">${activeIdx + 1} / ${total}</span>
      </div>
      <h3 class="pl-spot-title">${escapeHtml(item.title)}</h3>
      <div class="pl-spot-sub">${escapeHtml(item.subtitle)}</div>
      <div class="pl-spot-actions">
        ${item.canPlayDirect ? `
          <button type="button" class="pl-spot-btn is-primary" data-gal-play="${escapeHtml(item.id)}">
            ${SVG_PLAY_ROUNDED}<span>播放全部</span>
          </button>` : ''}
        <button type="button" class="pl-spot-btn" data-gal-open="${escapeHtml(item.id)}">
          <span>进入歌单</span>${SVG_OPEN_ARROW}
        </button>
        ${item.canDelete ? `
          <button type="button" class="pl-spot-btn is-danger fav-item-delete" data-del-pl="${escapeHtml(item.pid)}" title="删除歌单" aria-label="删除歌单">
            ${SVG_TRASH}
          </button>` : ''}
      </div>
    </div>
    <div class="pl-spot-right">
      <div class="pl-spot-peek-head">
        <span>曲目速览</span>
        <span class="pl-spot-peek-hint">点击单曲直接试听</span>
      </div>
      <div class="pl-spot-peek-list" data-spot-tracks="${escapeHtml(item.id)}">
        ${buildTrackPeekHtml(item, 'spotlight')}
      </div>
    </div>`;
}

/**
 * 构建视图 2：唱片展台（Aria Arc Vinyl Stage — 3D 弧形实体唱片架 + 焦点速览）
 * @param {import('../core/playlistGallery.js').GalleryItem[]} items
 * @param {number} activeIdx
 * @returns {string}
 */
function buildStageViewHtml(items, activeIdx) {
  if (!items.length) {
    return `
      <div class="pl-gal-empty">
        <div class="pl-gal-empty-icon">${SVG_MUSIC_NOTE}</div>
        <div class="pl-gal-empty-title">当前分类暂无歌单</div>
        <div class="pl-gal-empty-sub">切换上方来源筛选，或新建/导入你的第一个歌单</div>
      </div>`;
  }
  const safeIdx = clampStageIndex(activeIdx, items.length);
  const slots = computeVinylStageSlots(items.length, safeIdx, 3);
  const activeItem = items[safeIdx];

  return `
    <div class="pl-stage-shell" data-stage-index="${safeIdx}" data-stage-total="${items.length}">
      <div class="pl-stage-viewport" tabindex="0" aria-label="3D 封面展台，使用左右方向键或滚轮切换歌单">
        <button type="button" class="pl-stage-nav is-prev" data-stage-step="-1" title="上一个歌单" aria-label="上一个歌单"${safeIdx <= 0 ? ' disabled' : ''}>${SVG_CHEVRON_LEFT}</button>
        <div class="pl-stage-track">
          ${items.map((item, i) => {
            const slot = slots[i];
            if (!slot) return '';
            const styleStr = [
              `--st-tx:${slot.tx}px`,
              `--st-tz:${slot.tz}px`,
              `--st-ry:${slot.ry}deg`,
              `--st-s:${slot.scale}`,
              `--st-op:${slot.opacity}`,
              `--st-z:${slot.zIndex}`,
              `--card-aura-rgb:${rgbTupleToCssVar(item.fallbackRgb)}`,
            ].join(';');
            return `
              <div class="pl-stage-card${slot.isCenter ? ' is-center' : ''}${slot.visible ? '' : ' is-hidden'}" data-stage-idx="${i}" data-gal-id="${escapeHtml(item.id)}" style="${styleStr}">
                <div class="pl-stage-sleeve">
                  ${buildArtworkHtml(item, Math.abs(i - safeIdx) <= 2)}
                  <span class="pl-sleeve-badge">${escapeHtml(item.badge)}</span>
                  ${item.canPlayDirect ? `
                    <button type="button" class="pl-sleeve-play" data-gal-play="${escapeHtml(item.id)}" title="直接播放全部" aria-label="播放全部">
                      ${SVG_PLAY_ROUNDED}
                    </button>` : ''}
                </div>
                <div class="pl-stage-caption">
                  <div class="pl-stage-cap-title">${escapeHtml(item.title)}</div>
                  <div class="pl-stage-cap-sub">${escapeHtml(item.subtitle)}</div>
                </div>
              </div>`;
          }).join('')}
        </div>
        <button type="button" class="pl-stage-nav is-next" data-stage-step="1" title="下一个歌单" aria-label="下一个歌单"${safeIdx >= items.length - 1 ? ' disabled' : ''}>${SVG_CHEVRON_RIGHT}</button>
        <div class="pl-stage-floor-glow" aria-hidden="true"></div>
      </div>
      <div class="pl-stage-spotlight" id="plStageSpotlight">
        ${buildStageSpotlightHtml(activeItem, safeIdx, items.length)}
      </div>
      <div class="pl-stage-rail" role="tablist" aria-label="歌单快速定位">
        ${items.map((item, i) => `
          <button type="button" class="pl-stage-dot${i === safeIdx ? ' is-active' : ''}" data-stage-jump="${i}" title="${escapeHtml(item.title)}" aria-label="${escapeHtml(item.title)}" aria-selected="${i === safeIdx ? 'true' : 'false'}">
            ${item.cover
              ? `<img src="${escapeHtml(item.cover)}" alt="" loading="lazy" decoding="async">`
              : `<span class="pl-stage-dot-fb" style="--pl-fb-rgb:${rgbTupleToCssVar(item.fallbackRgb)};">${escapeHtml(item.title.slice(0, 1))}</span>`}
          </button>`).join('')}
      </div>
    </div>`;
}

/**
 * 挂载 Aria 声景画廊到 #playlistsList
 * @param {{
 *   container: HTMLElement,
 *   allItems: import('../core/playlistGallery.js').GalleryItem[],
 *   platforms: Array<{ src: string, name: string, icon: string, online: boolean|null, count: number }>,
 *   classicHtml: string,
 *   onOpenItem: (item: import('../core/playlistGallery.js').GalleryItem) => void,
 *   onPlayItem: (item: import('../core/playlistGallery.js').GalleryItem) => void,
 *   onPlayPreviewTrack: (item: import('../core/playlistGallery.js').GalleryItem, trackIndex: number) => void,
 *   onFetchCloudPreview?: (item: import('../core/playlistGallery.js').GalleryItem) => Promise<import('../core/playlistGallery.js').PreviewTrack[]>,
 *   onOpenPlatform: (src: string) => void,
 *   onCreate: () => void,
 *   onImport: () => void,
 *   onBindCustomDrag: (gridEl: HTMLElement) => void,
 *   onPrefChanged: () => void,
 * }} opts
 */
export function mountPlaylistGallery(opts) {
  const { container, allItems, platforms, classicHtml } = opts;
  if (!container) return;

  if (typeof _cleanupActiveListeners === 'function') {
    try { _cleanupActiveListeners(); } catch (e) { logCatch('playlistGallery', e); }
    _cleanupActiveListeners = null;
  }

  const prefs = loadGalleryPrefs();
  const counts = countGalleryCategories(allItems);
  const filtered = filterGalleryItems(allItems, prefs.filter);
  /** @type {Map<string, import('../core/playlistGallery.js').GalleryItem>} */
  const itemById = new Map(allItems.map((it) => [it.id, it]));

  let activeStageIdx = 0;
  if (prefs.viewStyle === 'stage' && filtered.length) {
    const found = filtered.findIndex((it) => it.id === _activeStageItemId);
    activeStageIdx = found >= 0 ? found : 0;
    const focused = filtered[activeStageIdx];
    _activeStageItemId = focused ? focused.id : '';
  }

  const initialAuraItem = (prefs.viewStyle === 'stage' ? filtered[activeStageIdx] : filtered[0]) || allItems[0];
  const initialRgbStr = initialAuraItem ? rgbTupleToCssVar(initialAuraItem.fallbackRgb) : '104, 199, 159';

  const bodyHtml = prefs.viewStyle === 'classic'
    ? `<div class="pl-classic-wrap" data-density="${escapeHtml(prefs.density)}">${classicHtml}</div>`
    : (prefs.viewStyle === 'stage'
      ? buildStageViewHtml(filtered, activeStageIdx)
      : buildLatticeViewHtml(filtered, prefs.density));

  container.innerHTML = `
    <div class="pl-hub-shell pl-gal-root is-view-${escapeHtml(prefs.viewStyle)}" data-density="${escapeHtml(prefs.density)}" style="--gal-aura-rgb: ${initialRgbStr};">
      <div class="pl-gal-aura" aria-hidden="true"></div>
      ${buildToolbarHtml({ prefs, counts, platforms })}
      <div class="pl-gal-canvas">${bodyHtml}</div>
    </div>`;

  const root = /** @type {HTMLElement|null} */ (container.querySelector('.pl-gal-root'));
  if (!root) return;
  /* ★ 氛围主色过渡锚定在零子节点的 .pl-gal-aura 叶节点，杜绝 60~300Hz 整树卡片样式重算 */
  const auraLeaf = /** @type {HTMLElement|null} */ (root.querySelector(':scope > .pl-gal-aura')) || root;

  /* ---------- 氛围主色动态联动（叶节点缓出混色过渡 + 竞态防抖） ---------- */
  let auraSeq = 0;
  const applyItemAura = (/** @type {import('../core/playlistGallery.js').GalleryItem|undefined} */ item, /** @type {HTMLImageElement|null} */ imgEl = null, instant = false) => {
    if (!item || !root) return;
    const seq = ++auraSeq;
    const degraded = instant || isMotionDegraded();
    /* 无封面时平滑切至预设主色；有封面时待采样后单次平滑混色（避免先跳到 fallback 再二次跳色） */
    if (!item.cover) {
      transitionAuraRgb(auraLeaf, '--gal-aura-rgb', item.fallbackRgb, { durationMs: 460, instant: degraded });
      return;
    }
    resolveCoverAuraRgb(item.cover, item.fallbackRgb, imgEl).then((rgb) => {
      if (seq !== auraSeq || !auraLeaf.isConnected) return;
      transitionAuraRgb(auraLeaf, '--gal-aura-rgb', rgb, { durationMs: 480, instant: degraded });
    }).catch((e) => logCatch('playlistGallery', e));
  };

  if (initialAuraItem) {
    const firstImg = /** @type {HTMLImageElement|null} */ (root.querySelector(`[data-gal-id="${CSS.escape(initialAuraItem.id)}"] img`));
    applyItemAura(initialAuraItem, firstImg, false);
  }

  /* 挂载视图/密度分段胶囊弹簧滑块（跨重渲染无缝续接滑动与右侧密度条平滑折叠/展开动画） */
  const showDensityNow = prefs.viewStyle === 'lattice' || prefs.viewStyle === 'classic';
  const denWrapEl = /** @type {HTMLElement|null} */ (root.querySelector('.pl-gal-density-wrap'));
  const prevDenVis = consumeDensityTransition('pl-hub-density-vis', showDensityNow);
  if (denWrapEl && prevDenVis !== null) {
    denWrapEl.style.transition = 'none';
    denWrapEl.classList.toggle('is-collapsed', !prevDenVis);
    requestAnimationFrame(() => {
      if (!denWrapEl.isConnected) return;
      requestAnimationFrame(() => {
        if (!denWrapEl.isConnected) return;
        denWrapEl.style.transition = '';
        denWrapEl.classList.toggle('is-collapsed', !showDensityNow);
      });
    });
  }
  syncSegmentedThumb(/** @type {HTMLElement|null} */ (root.querySelector('.pl-gal-seg')), { persistKey: 'pl-hub-view' });
  syncSegmentedThumb(/** @type {HTMLElement|null} */ (root.querySelector('.pl-gal-density')), { persistKey: 'pl-hub-density' });

  /* ---------- 云端歌单曲目速览按需懒加载（唱片展台焦点停留 240ms 后） ---------- */
  /** @type {ReturnType<typeof setTimeout>|null} */
  let cloudPreviewTimer = null;
  let cloudPreviewSeq = 0;
  const scheduleCloudSpotlightPreview = (/** @type {import('../core/playlistGallery.js').GalleryItem|undefined} */ item) => {
    if (cloudPreviewTimer) { clearTimeout(cloudPreviewTimer); cloudPreviewTimer = null; }
    const fetcher = opts.onFetchCloudPreview;
    if (!item || item.kind !== 'cloud' || item.previewTracks.length > 0 || typeof fetcher !== 'function') return;
    const seq = ++cloudPreviewSeq;
    cloudPreviewTimer = setTimeout(async () => {
      try {
        const tracks = await fetcher(item);
        if (seq !== cloudPreviewSeq || !root.isConnected || !Array.isArray(tracks) || !tracks.length) return;
        item.previewTracks = tracks;
        const spotList = root.querySelector(`[data-spot-tracks="${CSS.escape(item.id)}"]`);
        if (spotList) spotList.innerHTML = buildTrackPeekHtml(item, 'spotlight');
      } catch (e) { logCatch('playlistGallery', e); }
    }, 240);
  };

  /* ---------- 唱片展台实时切换逻辑（Apple Watch 表冠式连续旋转 + 底部胶片条自动居中） ---------- */
  /** @type {ReturnType<typeof createStageCrownController>|null} */
  let stageCrown = null;
  /** @type {ReturnType<typeof setTimeout>|null} */
  let stageAuraTimer = null;
  let suppressStageClickUntil = 0;

  if (prefs.viewStyle === 'stage' && filtered.length) {
    const stageShell = /** @type {HTMLElement|null} */ (root.querySelector('.pl-stage-shell'));
    const viewport = /** @type {HTMLElement|null} */ (root.querySelector('.pl-stage-viewport'));
    const railEl = /** @type {HTMLElement|null} */ (root.querySelector('.pl-stage-rail'));
    const spotlightEl = /** @type {HTMLElement|null} */ (root.querySelector('#plStageSpotlight'));
    const prevBtn = /** @type {HTMLButtonElement|null} */ (root.querySelector('.pl-stage-nav.is-prev'));
    const nextBtn = /** @type {HTMLButtonElement|null} */ (root.querySelector('.pl-stage-nav.is-next'));
    const cardEls = /** @type {HTMLElement[]} */ (Array.from(root.querySelectorAll('.pl-stage-card')));
    const dotEls = /** @type {HTMLElement[]} */ (Array.from(root.querySelectorAll('.pl-stage-dot')));
    const prevVisible = cardEls.map((el) => !el.classList.contains('is-hidden'));

    const applyStageSlotsFrame = (/** @type {number} */ floatPos, /** @type {number} */ nearestIdx, /** @type {boolean} */ rolling) => {
      if (viewport) viewport.classList.toggle('is-crown-rolling', rolling);
      const slots = computeVinylStageSlots(filtered.length, floatPos, 3);
      for (let i = 0; i < cardEls.length; i++) {
        const slot = slots[i];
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
    };

    const commitStageIndexUi = (/** @type {number} */ idx, /** @type {boolean} */ immediateAura) => {
      activeStageIdx = clampStageIndex(idx, filtered.length);
      const activeItem = filtered[activeStageIdx];
      _activeStageItemId = activeItem ? activeItem.id : '';
      if (stageShell) stageShell.setAttribute('data-stage-index', String(activeStageIdx));
      if (prevBtn) prevBtn.disabled = activeStageIdx <= 0;
      if (nextBtn) nextBtn.disabled = activeStageIdx >= filtered.length - 1;
      syncStageRailScroll(railEl, stageCrown ? stageCrown.getPosition() : activeStageIdx, activeStageIdx, dotEls, true);
      if (spotlightEl && activeItem) {
        spotlightEl.innerHTML = buildStageSpotlightHtml(activeItem, activeStageIdx, filtered.length);
      }
      if (stageAuraTimer) { clearTimeout(stageAuraTimer); stageAuraTimer = null; }
      const fireHeavy = () => {
        stageAuraTimer = null;
        if (!root.isConnected || !activeItem) return;
        const centerImg = /** @type {HTMLImageElement|null} */ (cardEls[activeStageIdx]?.querySelector('img') || null);
        applyItemAura(activeItem, centerImg);
        scheduleCloudSpotlightPreview(activeItem);
      };
      if (immediateAura) fireHeavy();
      else stageAuraTimer = setTimeout(fireHeavy, 95);
    };

    stageCrown = createStageCrownController({
      count: filtered.length,
      initialIndex: activeStageIdx,
      reducedMotion: () => Boolean(
        document.documentElement.classList.contains('aria-reduced-motion')
        || document.body?.classList.contains('perf-minimal')
      ),
      onFrame: applyStageSlotsFrame,
      onIndexChange: (nextIdx) => commitStageIndexUi(nextIdx, false),
      onSettle: (finalIdx) => commitStageIndexUi(finalIdx, true),
    });

    requestAnimationFrame(() => {
      if (root.isConnected) syncStageRailScroll(railEl, activeStageIdx, activeStageIdx, dotEls, true);
    });
    if (filtered[activeStageIdx]) {
      scheduleCloudSpotlightPreview(filtered[activeStageIdx]);
    }
  }

  /* ---------- 统一事件委托（拦截于 .pl-gal-root，确保一键播放/单曲速览不触发外层进入详情） ---------- */
  root.addEventListener('click', (e) => {
    const target = /** @type {Element|null} */ (e.target instanceof Element ? e.target : null);
    if (!target) return;

    const viewBtn = target.closest('[data-gal-view]');
    if (viewBtn) {
      e.stopPropagation();
      const v = viewBtn.getAttribute('data-gal-view');
      if (v && v !== prefs.viewStyle) {
        snapshotSegmentedThumb(/** @type {HTMLElement|null} */ (viewBtn.closest('.pl-gal-seg')), 'pl-hub-view');
        snapshotDensityVisible('pl-hub-density-vis', prefs.viewStyle === 'lattice' || prefs.viewStyle === 'classic');
        saveGalleryPrefs({ viewStyle: /** @type {any} */ (v) });
        opts.onPrefChanged();
      }
      return;
    }

    const denBtn = target.closest('[data-gal-density]');
    if (denBtn) {
      e.stopPropagation();
      const d = denBtn.getAttribute('data-gal-density');
      if (d && d !== prefs.density) {
        snapshotSegmentedThumb(/** @type {HTMLElement|null} */ (denBtn.closest('.pl-gal-density')), 'pl-hub-density');
        saveGalleryPrefs({ density: /** @type {any} */ (d) });
        opts.onPrefChanged();
      }
      return;
    }

    const filterBtn = target.closest('[data-gal-filter]');
    if (filterBtn) {
      e.stopPropagation();
      const f = filterBtn.getAttribute('data-gal-filter');
      if (f && f !== prefs.filter) {
        saveGalleryPrefs({ filter: /** @type {any} */ (f) });
        opts.onPrefChanged();
      }
      return;
    }

    if (target.closest('#plHubImportAction') || target.closest('#plHubImportTile')) {
      e.stopPropagation();
      opts.onImport();
      return;
    }
    if (target.closest('#plHubCreateAction') || target.closest('#plHubCreateTile')) {
      e.stopPropagation();
      opts.onCreate();
      return;
    }

    const platBtn = target.closest('.selfplat-entry[data-selfplat]');
    if (platBtn) {
      e.stopPropagation();
      const src = platBtn.getAttribute('data-selfplat');
      if (src) opts.onOpenPlatform(src);
      return;
    }

    /* 一键直接播放整单 */
    const playBtn = target.closest('[data-gal-play]');
    if (playBtn) {
      e.stopPropagation();
      const id = playBtn.getAttribute('data-gal-play') || '';
      const item = itemById.get(id);
      if (item) opts.onPlayItem(item);
      return;
    }

    /* 点击曲目速览直接试听该首单曲 */
    const trackBtn = target.closest('[data-gal-track]');
    if (trackBtn) {
      e.stopPropagation();
      const id = trackBtn.getAttribute('data-gal-track') || '';
      const tIdx = Number(trackBtn.getAttribute('data-track-idx') || 0);
      const item = itemById.get(id);
      if (item) opts.onPlayPreviewTrack(item, tIdx);
      return;
    }

    /* 展台焦点按钮「进入歌单」 */
    const openBtn = target.closest('[data-gal-open]');
    if (openBtn) {
      e.stopPropagation();
      const id = openBtn.getAttribute('data-gal-open') || '';
      const item = itemById.get(id);
      if (item) opts.onOpenItem(item);
      return;
    }

    /* 展台左右切换 & 缩略点跳转 */
    const stepBtn = target.closest('[data-stage-step]');
    if (stepBtn) {
      e.stopPropagation();
      const delta = Number(stepBtn.getAttribute('data-stage-step') || 0);
      stageCrown?.stepBy(delta);
      return;
    }

    const jumpBtn = target.closest('[data-stage-jump]');
    if (jumpBtn) {
      e.stopPropagation();
      stageCrown?.goTo(Number(jumpBtn.getAttribute('data-stage-jump') || 0));
      return;
    }

    /* 展台唱片卡：点击侧边卡居中，点击居中卡进入详情（刚拖完展台时抑制误触打开） */
    const stageCard = target.closest('.pl-stage-card[data-stage-idx]');
    if (stageCard) {
      e.stopPropagation();
      if (Date.now() < suppressStageClickUntil) return;
      const idx = Number(stageCard.getAttribute('data-stage-idx'));
      if (idx !== activeStageIdx) {
        stageCrown?.goTo(idx);
      } else {
        const id = stageCard.getAttribute('data-gal-id') || '';
        const item = itemById.get(id);
        if (item) opts.onOpenItem(item);
      }
      return;
    }

    /* 云端同步卡片（光影晶格 & 经典宫格） */
    const cloudCard = target.closest('[data-selfplat-card]');
    if (cloudCard) {
      e.stopPropagation();
      const raw = cloudCard.getAttribute('data-selfplat-card') || '';
      const [src, idxStr] = raw.split(':');
      const item = itemById.get(`cloud:${src}:${idxStr}`);
      if (item) opts.onOpenItem(item);
      return;
    }
  });

  /* ---------- 光影晶格：rAF 节流 3D 指针倾斜 + 镜面高光 + 氛围色联动 ---------- */
  if (prefs.viewStyle === 'lattice') {
    /** @type {HTMLElement|null} */
    let activeTiltCard = null;
    /** @type {DOMRect|null} */
    let activeTiltRect = null;
    let rafId = 0;
    let pendingX = 0;
    let pendingY = 0;

    const resetTilt = (/** @type {HTMLElement|null} */ card) => {
      if (!card) return;
      card.classList.remove('is-tilting');
      card.style.setProperty('--rx', '0deg');
      card.style.setProperty('--ry', '0deg');
      card.style.setProperty('--gx', '50%');
      card.style.setProperty('--gy', '20%');
    };

    const flushTilt = () => {
      rafId = 0;
      if (!activeTiltCard || !activeTiltCard.isConnected || isMotionDegraded()) return;
      const rect = activeTiltRect || (activeTiltRect = activeTiltCard.getBoundingClientRect());
      const { rx, ry, gx, gy } = computeCardTilt(pendingX, pendingY, rect, 7.2);
      activeTiltCard.style.setProperty('--rx', `${rx}deg`);
      activeTiltCard.style.setProperty('--ry', `${ry}deg`);
      activeTiltCard.style.setProperty('--gx', `${gx}%`);
      activeTiltCard.style.setProperty('--gy', `${gy}%`);
    };

    root.addEventListener('pointermove', (e) => {
      const target = /** @type {Element|null} */ (e.target instanceof Element ? e.target : null);
      const card = /** @type {HTMLElement|null} */ (target?.closest('.pl-sleeve-card') || null);
      if (card !== activeTiltCard) {
        resetTilt(activeTiltCard);
        activeTiltCard = card;
        activeTiltRect = card ? card.getBoundingClientRect() : null;
        if (card) {
          const item = itemById.get(card.getAttribute('data-gal-id') || '');
          const img = /** @type {HTMLImageElement|null} */ (card.querySelector('.pl-sleeve-art img'));
          applyItemAura(item, img);
          if (!isMotionDegraded()) card.classList.add('is-tilting');
        }
      }
      if (!card || isMotionDegraded()) return;
      pendingX = e.clientX;
      pendingY = e.clientY;
      if (!rafId) rafId = requestAnimationFrame(flushTilt);
    }, { passive: true });

    root.addEventListener('pointerleave', () => {
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      resetTilt(activeTiltCard);
      activeTiltCard = null;
      activeTiltRect = null;
    });

    if (typeof window !== 'undefined') {
      const clearTiltRect = () => {
        if (!root.isConnected) {
          window.removeEventListener('resize', clearTiltRect);
          container.removeEventListener?.('scroll', clearTiltRect);
          return;
        }
        activeTiltRect = null;
      };
      window.addEventListener('resize', clearTiltRect, { passive: true });
      container.addEventListener?.('scroll', clearTiltRect, { passive: true });
    }

    /* 键盘聚焦卡片也能联动氛围色 & Enter 打开 */
    root.addEventListener('focusin', (e) => {
      const target = /** @type {Element|null} */ (e.target instanceof Element ? e.target : null);
      const card = /** @type {HTMLElement|null} */ (target?.closest('.pl-sleeve-card') || null);
      if (!card) return;
      const item = itemById.get(card.getAttribute('data-gal-id') || '');
      const img = /** @type {HTMLImageElement|null} */ (card.querySelector('.pl-sleeve-art img'));
      applyItemAura(item, img);
    });

    root.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const target = /** @type {Element|null} */ (e.target instanceof Element ? e.target : null);
      if (!target || !target.classList.contains('pl-sleeve-card')) return;
      e.preventDefault();
      const item = itemById.get(target.getAttribute('data-gal-id') || '');
      if (item) opts.onOpenItem(item);
    });

    const latticeGrid = /** @type {HTMLElement|null} */ (root.querySelector('.pl-lattice-grid'));
    if (latticeGrid && typeof opts.onBindCustomDrag === 'function') {
      opts.onBindCustomDrag(latticeGrid);
    }
  } else if (prefs.viewStyle === 'classic') {
    /* 经典宫格同样联动封面氛围光晕与自建歌单拖拽排序 */
    root.addEventListener('pointerover', (e) => {
      const target = /** @type {Element|null} */ (e.target instanceof Element ? e.target : null);
      const card = /** @type {HTMLElement|null} */ (target?.closest('[data-gal-id]') || null);
      if (!card) return;
      const item = itemById.get(card.getAttribute('data-gal-id') || '');
      const img = /** @type {HTMLImageElement|null} */ (card.querySelector('img'));
      applyItemAura(item, img);
    }, { passive: true });

    const posterGrid = /** @type {HTMLElement|null} */ (root.querySelector('.pl-poster-grid'));
    if (posterGrid && typeof opts.onBindCustomDrag === 'function') {
      opts.onBindCustomDrag(posterGrid);
    }
  } else if (prefs.viewStyle === 'stage') {
    /* 唱片展台：Apple Watch 表冠式无停顿滚轮 + 连续拖滑惯性 + 底部胶片条联动 + 方向键 */
    const viewport = /** @type {HTMLElement|null} */ (root.querySelector('.pl-stage-viewport'));
    const railEl = /** @type {HTMLElement|null} */ (root.querySelector('.pl-stage-rail'));

    const onCrownWheel = (/** @type {WheelEvent} */ e) => {
      if (filtered.length <= 1 || !stageCrown) return;
      const deltaPx = normalizeCrownWheelDelta(e);
      if (Math.abs(deltaPx) < 0.5) return;
      e.preventDefault();
      stageCrown.feedWheel(deltaPx);
    };
    viewport?.addEventListener('wheel', onCrownWheel, { passive: false });
    railEl?.addEventListener('wheel', onCrownWheel, { passive: false });

    let pointerId = -1;
    let pointerDownX = 0;
    let pointerDownY = 0;
    let isScrubbing = false;

    viewport?.addEventListener('pointerdown', (e) => {
      if (filtered.length <= 1 || !stageCrown) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const target = /** @type {Element|null} */ (e.target instanceof Element ? e.target : null);
      if (target?.closest('button')) return;
      pointerId = e.pointerId;
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
      isScrubbing = false;
    }, { passive: true });

    const onPointerMove = (/** @type {PointerEvent} */ e) => {
      if (e.pointerId !== pointerId || !stageCrown) return;
      const dx = e.clientX - pointerDownX;
      const dy = e.clientY - pointerDownY;
      if (!isScrubbing) {
        if (Math.abs(dx) < 8 || Math.abs(dx) <= Math.abs(dy)) return;
        isScrubbing = true;
        viewport?.classList.add('is-crown-dragging');
        stageCrown.beginDrag(e.clientX);
      }
      stageCrown.moveDrag(e.clientX);
    };

    const onPointerFinish = (/** @type {PointerEvent} */ e) => {
      if (e.pointerId !== pointerId) return;
      pointerId = -1;
      if (isScrubbing) {
        isScrubbing = false;
        viewport?.classList.remove('is-crown-dragging');
        suppressStageClickUntil = Date.now() + 120;
        stageCrown?.endDrag();
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerFinish, { passive: true });
    window.addEventListener('pointercancel', onPointerFinish, { passive: true });

    const onStageResize = () => {
      if (!root.isConnected || !railEl) return;
      syncStageRailScroll(railEl, stageCrown ? stageCrown.getPosition() : activeStageIdx, activeStageIdx, undefined, false);
    };
    window.addEventListener('resize', onStageResize, { passive: true });

    const onStageKeydown = (/** @type {KeyboardEvent} */ e) => {
      if (!root.isConnected || !stageCrown) return;
      const ov = document.getElementById('playlistsOverlay');
      if (!ov || !ov.classList.contains('visible')) return;
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || /** @type {HTMLElement|null} */ (document.activeElement)?.isContentEditable) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stageCrown.stepBy(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stageCrown.stepBy(1);
      }
    };
    window.addEventListener('keydown', onStageKeydown);
    _cleanupActiveListeners = () => {
      window.removeEventListener('keydown', onStageKeydown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerFinish);
      window.removeEventListener('pointercancel', onPointerFinish);
      window.removeEventListener('resize', onStageResize);
      stageCrown?.destroy();
      stageCrown = null;
      if (stageAuraTimer) { clearTimeout(stageAuraTimer); stageAuraTimer = null; }
      if (cloudPreviewTimer) { clearTimeout(cloudPreviewTimer); cloudPreviewTimer = null; }
    };
  }
}
