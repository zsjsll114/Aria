/* ============================================================
 * 315-workspace-hub.js — 固定一体骨架（48px 标题栏 + 常驻左导轨 + 底部播控条）
 *
 * 交互架构（固定骨架，任何页面切换绝不位移或消失）：
 *  1. 顶部 48px 固定标题栏（复用 #appTitlebar，空白区可拖窗）：
 *       左：Aria Logo + 浏览器式 后退 ← / 前进 →
 *       中：全站唯一全局搜索框（实时历史 + 热门 + 联想下拉，Ctrl+K 直接聚焦）
 *       右：桌面窗口三大金刚键（网页端自动隐藏）
 *  2. 左侧常驻导航导轨（#ariaWsRail）：
 *       正在播放 / 发现（每日推荐·音乐榜单·以词寻歌·听歌识曲）/ 曲库（我的歌单·我喜欢的歌·最近播放·听歌统计）/ 设置
 *       · 处于「正在播放」舞台时收窄为 56px 细图标列，鼠标静置 3.5s 自动淡出，滑近即现。
 *       · 处于发现/曲库页面时展开为 216px 完整导轨，与右侧页面无缝衔接。
 *  3. 舞台右上角仅保留「切换样式 / 桌面歌词 / ⋯」三颗常用键，其余控制收入「⋯」玻璃菜单。
 *  4. 底部 68px 毛玻璃播控 + 实时单句歌词栏仅在发现/曲库页面出现（点封面/歌名回舞台）。
 *  5. 记忆上次关闭时所在页面（localStorage），下次启动无缝恢复（首跑引导时不打断）。
 * ============================================================ */
import Aria from './000-aria-ns.js';
import { audio } from './20-lyrics-render.js';
import { registerAudioListener } from '../core/dualDeck.js';
import { setStageOccluded } from '../core/backgroundThrottle.js';
import { translatePhrase } from '../core/i18n.js';
import {
    createWorkspaceRouter,
    DISCOVER_TABS,
    HUB_OVERLAY_IDS,
    LIBRARY_TABS,
    PERSISTABLE_ROUTES,
    ROUTE_META,
    routeForOverlay,
} from '../core/workspaceRouter.js';
import { fetchHotWords, fetchSuggestions, suggestSupported } from '../services/searchSuggest.js';
import { prewarmAdjacentRoutes, prewarmRoute, scheduleIdleHubPrewarm } from '../services/hubPreloader.js';
import { logCatch } from '../services/log.js';
import { overlayDepth } from '../ui/overlay.js';
import { esc } from '../utils/formatters.js';
import { volumePercentToGain } from '../utils/volumeCurve.js';
import { state } from '../infrastructure/state.js';
import { syncSegmentedThumb } from '../core/playlistGallery.js';
import { hydrateSourceToggleIcons } from '../utils/platformIcons.js';
import { findLyricSnippetAtMs } from '../core/progressPreview.js';
import { closeShortcutGuide, isShortcutGuideOpen, openShortcutGuide, toggleShortcutGuide } from '../ui/shortcutGuide.js';

const TAG = 'workspaceHub';
const LAST_ROUTE_KEY = 'aria_last_workspace_route';
const SEARCH_HISTORY_KEY = 'aria_search_history_v1';
const SEARCH_HOT_KEY = 'aria_search_hot_v1';

/** @param {string} zh */
function tx(zh) {
    try { return translatePhrase(zh); } catch (e) { logCatch(TAG, e); return zh; }
}

/** @param {string} id */
function byId(id) {
    return typeof document !== 'undefined' ? document.getElementById(id) : null;
}

const ICON_BACK = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>';
const ICON_FWD = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>';
const ICON_SEARCH = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7.5"/><line x1="20" y1="20" x2="16.5" y2="16.5"/></svg>';
const ICON_CLOSE = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>';
const ICON_MORE = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';
const ICON_PLAY = '<svg viewBox="0 0 32 28" width="22" height="20" fill="currentColor" aria-hidden="true"><path d="M10.345 23.287c.415 0 .763-.15 1.22-.407l12.742-7.404c.838-.481 1.178-.855 1.178-1.46 0-.599-.34-.972-1.178-1.462L11.565 5.158c-.457-.265-.805-.407-1.22-.407-.789 0-1.345.606-1.345 1.57V21.71c0 .971.556 1.577 1.345 1.577z" fill-rule="nonzero"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 32 28" width="22" height="20" fill="currentColor" aria-hidden="true"><path d="M13.293 22.772c.955 0 1.436-.481 1.436-1.436V6.677c0-.98-.481-1.427-1.436-1.427h-2.457c-.954 0-1.436.473-1.436 1.427v14.66c-.008.954.473 1.435 1.436 1.435h2.457zm7.87 0c.954 0 1.427-.481 1.427-1.436V6.677c0-.98-.473-1.427-1.428-1.427h-2.465c-.955 0-1.428.473-1.428 1.427v14.66c0 .954.473 1.435 1.428 1.435h2.465z" fill-rule="nonzero"/></svg>';
const ICON_PREV = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><rect x="5" y="5.2" width="2.1" height="13.6" rx="1"/><path d="M18.6 5.65c0-.88-.96-1.42-1.72-.97l-8.1 4.82a1.12 1.12 0 0 0 0 1.94l8.1 4.82c.76.45 1.72-.09 1.72-.97V5.65z"/></svg>';
const ICON_NEXT = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><rect x="16.9" y="5.2" width="2.1" height="13.6" rx="1"/><path d="M5.4 5.65c0-.88.96-1.42 1.72-.97l8.1 4.82a1.12 1.12 0 0 1 0 1.94l-8.1 4.82c-.76.45-1.72-.09-1.72-.97V5.65z"/></svg>';
const ICON_VOL = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>';
const ICON_VOL_MUTE = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>';
const ICON_QUEUE = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="6" x2="19" y2="6"/><line x1="4" y1="12" x2="14" y2="12"/><line x1="4" y1="18" x2="12" y2="18"/><circle cx="18.2" cy="17.2" r="2.2"/><path d="M20.4 17.2V10.5l2.6.9"/></svg>';
const ICON_SETTINGS = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
const ICON_STAGE_EXPAND = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';
const ICON_FAV_STAR = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
const ICON_LYRIC_WAVE = '<svg viewBox="0 0 12 12" width="11" height="11" fill="currentColor" aria-hidden="true"><rect x="1.5" y="4" width="1.6" height="5" rx="0.8"/><rect x="5.2" y="2" width="1.6" height="8.5" rx="0.8"/><rect x="8.9" y="4.5" width="1.6" height="4.5" rx="0.8"/></svg>';

const NAV_ICONS = Object.freeze({
    daily: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>',
    hotPlaylists: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7.5" height="7.5" rx="1.8"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.8"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.8"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.8"/></svg>',
    roaming: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="2.2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.48"/><path d="M7.76 16.24a6 6 0 0 1 0-8.48"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/><path d="M4.93 19.07a10 10 0 0 1 0-14.14"/></svg>',
    rankings: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 20V10"/><path d="M12 20V4"/><path d="M6 20v-6"/></svg>',
    mods: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2 3 7l9 5 9-5-9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/></svg>',
    lyricSearch: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="13" y2="12"/><line x1="4" y1="18" x2="11" y2="18"/><circle cx="17.5" cy="15.5" r="3"/><line x1="20.5" y1="18.5" x2="22" y2="20"/></svg>',
    recognize: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>',
    playlists: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="6" x2="15" y2="6"/><line x1="4" y1="12" x2="15" y2="12"/><line x1="4" y1="18" x2="11" y2="18"/><polygon points="17 13 22 16 17 19" fill="currentColor" stroke="none"/></svg>',
    favorites: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>',
    recent: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>',
    stats: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>',
});

const DEFAULT_COVER_SVG = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 88 88"><defs><radialGradient id="g" cx="50%" cy="42%" r="65%"><stop offset="0%" stop-color="#223a33"/><stop offset="100%" stop-color="#11161f"/></radialGradient></defs><rect width="88" height="88" rx="16" fill="url(#g)"/><circle cx="44" cy="44" r="20" fill="none" stroke="rgba(104,199,159,0.28)" stroke-width="1.5"/><path d="M48 31v18.5a5.5 5.5 0 1 1-3-4.9V34.5l12-3v15a5.5 5.5 0 1 1-3-4.9V35l-6 1.5z" fill="#68C79F" opacity="0.88"/></svg>'
);

const SUPPRESS_OVERLAY_IDS = ['ariaOobeOverlay', 'welcomeOverlay', 'performanceDialog'];

function initWorkspaceHub() {
    if (typeof document === 'undefined' || !document.body) return;
    if (byId('ariaWsRail')) return;

    const router = createWorkspaceRouter();
    let applyingRoute = false;
    let lastScrollTargetOverlayId = null;
    let dropOpen = false;
    let dropSelectedIdx = -1;
    let suggestSeq = 0;
    let suggestTimer = 0;
    /** @type {string[]} */
    let cachedHotWords = [];
    let hotFetchedSrc = '';
    /** @type {Array<{ run: () => void }>} */
    let currentDropActions = [];
    let railIdleTimer = 0;
    let railPeekTimer = 0;
    let railCloseTimer = 0;
    let railIndicatorRaf = 0;
    let railHovered = false;
    let railPeeking = false;
    let suppressPeekUntilLeave = false;
    let lastInHub = false;
    let stageMenuOpen = false;
    let initialRouteRestored = false;

    /* 标记固定骨架就绪：首帧停靠无弹窗闪跳、精简舞台右上角工具栏 */
    document.body.classList.add('aria-ws-ready');
    const slimPref = !(typeof window !== 'undefined' && window.appSettings && window.appSettings.interface && window.appSettings.interface.slimStageToolbar === false);
    document.body.classList.toggle('aria-ws-slim-tb', slimPref);

    /* ==================== 1. 增强固定 48px 标题栏（← → + 唯一真搜索框） ==================== */
    const titlebar = byId('appTitlebar');
    if (titlebar) {
        const tbLeft = titlebar.querySelector('.tb-left');
        if (tbLeft && !byId('ariaTbNav')) {
            const navWrap = document.createElement('div');
            navWrap.id = 'ariaTbNav';
            navWrap.className = 'aria-tb-nav aria-tb-nodrag';
            navWrap.innerHTML = `
                <button type="button" class="aria-tb-nav-btn" id="ariaTbBackBtn" disabled title="${esc(tx('后退'))}" aria-label="${esc(tx('后退'))}">${ICON_BACK}</button>
                <button type="button" class="aria-tb-nav-btn" id="ariaTbFwdBtn" disabled title="${esc(tx('前进'))}" aria-label="${esc(tx('前进'))}">${ICON_FWD}</button>
            `;
            tbLeft.appendChild(navWrap);
        }

        const tbCenter = titlebar.querySelector('.tb-center');
        if (tbCenter && !byId('ariaGlobalSearchWrap')) {
            const searchWrap = document.createElement('div');
            searchWrap.id = 'ariaGlobalSearchWrap';
            searchWrap.className = 'aria-tb-search aria-tb-nodrag';
            searchWrap.innerHTML = `
                <span class="aria-tb-search-ico" aria-hidden="true">${ICON_SEARCH}</span>
                <input type="text" class="aria-tb-search-input" id="ariaGlobalSearchInput" autocomplete="off" spellcheck="false" placeholder="${esc(tx('搜索歌曲、歌手…'))}" aria-label="${esc(tx('搜索'))}" />
                <button type="button" class="aria-tb-search-clear" id="ariaGlobalSearchClear" hidden title="${esc(tx('清空'))}" aria-label="${esc(tx('清空'))}">${ICON_CLOSE}</button>
                <span class="aria-ws-kbd aria-tb-search-kbd">Ctrl K</span>
            `;
            tbCenter.appendChild(searchWrap);
        }
    }

    /* 搜索下拉独立挂在 body 下（绝不嵌套在带 backdrop-filter 的搜索胶囊内，避免 Chromium Backdrop Root 吞掉毛玻璃） */
    const globalSearchDropEl = document.createElement('div');
    globalSearchDropEl.id = 'ariaGlobalSearchDrop';
    globalSearchDropEl.className = 'aria-tb-search-drop';
    globalSearchDropEl.setAttribute('role', 'listbox');
    globalSearchDropEl.setAttribute('aria-label', tx('搜索'));

    /* ==================== 2. 挂载玻璃底幕 + 常驻左导轨 + 深钻面包屑 + 底部播控条 ==================== */
    const backdrop = document.createElement('div');
    backdrop.id = 'ariaWsBackdrop';
    backdrop.className = 'aria-ws-backdrop';
    backdrop.setAttribute('aria-hidden', 'true');

    const rail = document.createElement('aside');
    rail.id = 'ariaWsRail';
    rail.className = 'aria-ws-rail';
    rail.setAttribute('aria-label', tx('工作区切换'));
    const renderRailGroup = (titleZh, list) => `
        <div class="aria-ws-rail-group">
            <div class="aria-ws-rail-gtitle"><span class="aria-ws-rail-gtitle-txt" data-ws-gtitle="${esc(titleZh)}">${esc(tx(titleZh))}</span></div>
            ${list.map((it) => `
                <button type="button" class="aria-ws-rail-item" data-ws-route="${esc(it.id)}" data-tooltip="${esc(tx(it.label))}" title="${esc(tx(it.label))}">
                    <span class="aria-ws-rail-ico">${NAV_ICONS[it.id] || ''}</span>
                    <span class="aria-ws-rail-lbl" data-ws-zh="${esc(it.label)}">${esc(tx(it.label))}</span>
                </button>
            `).join('')}
        </div>
    `;
    rail.innerHTML = `
        <div class="aria-ws-rail-wing-clip" aria-hidden="true"><div class="aria-ws-rail-wing"></div></div>
        <div class="aria-ws-rail-scroll" id="ariaWsRailScroll">
            <div class="aria-ws-rail-indicator" id="ariaWsRailIndicator" aria-hidden="true"></div>
            <button type="button" class="aria-ws-rail-item is-stage active" data-ws-route="stage" id="ariaWsRailStageBtn" data-tooltip="${esc(tx('正在播放'))}" title="${esc(tx('正在播放'))}">
                <span class="aria-ws-rail-ico"><span class="aria-ws-eq" aria-hidden="true"><span></span><span></span><span></span></span></span>
                <span class="aria-ws-rail-lbl" data-ws-zh="正在播放">${esc(tx('正在播放'))}</span>
            </button>
            ${renderRailGroup('发现', DISCOVER_TABS)}
            ${renderRailGroup('曲库', LIBRARY_TABS)}
        </div>
        <div class="aria-ws-rail-foot">
            <button type="button" class="aria-ws-rail-item aria-ws-rail-util" data-ws-route="settings" id="ariaWsRailSettingsBtn" data-tooltip="${esc(tx('设置'))}" title="${esc(tx('设置'))}">
                <span class="aria-ws-rail-ico">${ICON_SETTINGS}</span>
                <span class="aria-ws-rail-lbl" data-ws-zh="设置">${esc(tx('设置'))}</span>
            </button>
        </div>
    `;

    const subbar = document.createElement('div');
    subbar.id = 'ariaWsSubbar';
    subbar.className = 'aria-ws-subbar';
    subbar.innerHTML = `
        <div class="aria-ws-subbar-inner">
            <div class="aria-ws-subtabs" id="ariaWsSubbarLeft"></div>
        </div>
    `;

    const bottomBar = document.createElement('div');
    bottomBar.id = 'ariaWsBottomBar';
    bottomBar.className = 'aria-ws-bottombar';
    bottomBar.innerHTML = `
        <div class="aria-ws-bottom-inner">
            <div class="aria-ws-now-left" id="ariaWsNowLeft" title="${esc(tx('回到沉浸歌词舞台'))}">
                <img class="aria-ws-now-cover" id="ariaWsNowCover" src="${DEFAULT_COVER_SVG}" alt="" />
                <div class="aria-ws-now-meta">
                    <div class="aria-ws-now-title" id="ariaWsNowTitle">--</div>
                    <div class="aria-ws-now-sub">
                        <button type="button" class="aria-ws-now-artist" id="ariaWsNowArtist">--</button>
                        <span class="aria-ws-now-sep" aria-hidden="true"></span>
                        <span class="aria-ws-now-lyric-wrap">
                            <span class="aria-ws-now-lyric-ico" aria-hidden="true">${ICON_LYRIC_WAVE}</span>
                            <span class="aria-ws-now-lyric" id="ariaWsNowLyric"></span>
                        </span>
                    </div>
                </div>
            </div>
            <div class="aria-ws-center-deck">
                <div class="aria-ws-ctrl-row">
                    <button type="button" class="aria-ws-ctrl-btn" id="ariaWsPrevBtn" title="${esc(tx('上一曲'))}" aria-label="${esc(tx('上一曲'))}">${ICON_PREV}</button>
                    <button type="button" class="aria-ws-ctrl-btn is-play" id="ariaWsPlayBtn" title="${esc(tx('播放/暂停'))}" aria-label="${esc(tx('播放/暂停'))}"><span class="aria-ws-play-ico" id="ariaWsPlayIcon">${ICON_PLAY}</span></button>
                    <button type="button" class="aria-ws-ctrl-btn" id="ariaWsNextBtn" title="${esc(tx('下一曲'))}" aria-label="${esc(tx('下一曲'))}">${ICON_NEXT}</button>
                </div>
                <div class="aria-ws-scrubber-row">
                    <span class="aria-ws-time" id="ariaWsTimeCur">00:00</span>
                    <div class="aria-ws-prog-track" id="ariaWsProgTrack" title="${esc(tx('播放进度'))}">
                        <div class="aria-ws-prog-fill" id="ariaWsProgFill"></div>
                    </div>
                    <span class="aria-ws-time" id="ariaWsTimeDur">00:00</span>
                </div>
            </div>
            <div class="aria-ws-now-right">
                <button type="button" class="aria-ws-ctrl-btn aria-ws-fav-btn" id="ariaWsFavBtn" title="${esc(tx('收藏'))}" aria-label="${esc(tx('收藏'))}">${ICON_FAV_STAR}</button>
                <div class="aria-ws-vol-wrap">
                    <button type="button" class="aria-ws-ctrl-btn" id="ariaWsVolBtn" title="${esc(tx('静音'))}" aria-label="${esc(tx('静音'))}">${ICON_VOL}</button>
                    <input type="range" class="aria-ws-vol-slider" id="ariaWsVolSlider" min="0" max="100" value="80" aria-label="${esc(tx('音量'))}" />
                </div>
                <button type="button" class="aria-ws-ctrl-btn" id="ariaWsQueueBtn" title="${esc(tx('当前播放队列'))}" aria-label="${esc(tx('当前播放队列'))}">${ICON_QUEUE}</button>
                <button type="button" class="aria-ws-ctrl-btn" id="ariaWsStageBtn" title="${esc(tx('回到沉浸歌词舞台'))}" aria-label="${esc(tx('回到沉浸歌词舞台'))}">${ICON_STAGE_EXPAND}</button>
            </div>
        </div>
    `;

    /* 舞台右上角「⋯」二级玻璃菜单（收拢次要舞台控制） */
    const stageMenu = document.createElement('div');
    stageMenu.id = 'ariaStageMoreMenu';
    stageMenu.className = 'aria-stage-more-menu';
    stageMenu.setAttribute('role', 'menu');

    const chromeGlass = document.createElement('div');
    chromeGlass.id = 'ariaWsChromeGlass';
    chromeGlass.className = 'aria-ws-chrome-glass';
    chromeGlass.setAttribute('aria-hidden', 'true');

    document.body.appendChild(backdrop);
    document.body.appendChild(chromeGlass);
    document.body.appendChild(rail);
    document.body.appendChild(subbar);
    document.body.appendChild(bottomBar);
    document.body.appendChild(stageMenu);
    document.body.appendChild(globalSearchDropEl);

    /* ==================== 3. 舞台右上角精简为「切换样式 / 桌面歌词 / ⋯」 ==================== */
    function mountStageOverflowButton() {
        const bar = document.querySelector('.top-action-buttons');
        if (!bar || byId('ariaStageMoreBtn')) return;
        const moreBtn = document.createElement('button');
        moreBtn.type = 'button';
        moreBtn.id = 'ariaStageMoreBtn';
        moreBtn.className = 'icon-action-btn aria-stage-more-btn';
        moreBtn.setAttribute('data-tooltip', tx('更多舞台控制'));
        moreBtn.setAttribute('aria-label', tx('更多舞台控制'));
        moreBtn.setAttribute('aria-haspopup', 'menu');
        moreBtn.setAttribute('aria-expanded', 'false');
        moreBtn.innerHTML = ICON_MORE;
        bar.appendChild(moreBtn);

        moreBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (stageMenuOpen) closeStageMenu();
            else openStageMenu();
        });
    }

    /* 舞台右上角「⋯」菜单统一 15px 线性 SVG 图标表（统一 1.8 线宽，每个入口语义独立无重复图标） */
    const _mkMenuIco = (body) =>
        `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

    const STAGE_MENU_ICONS = {
        speed: _mkMenuIco('<path d="M12 14l4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>'),
        eq: _mkMenuIco('<line x1="5" y1="20" x2="5" y2="14"/><line x1="5" y1="10" x2="5" y2="4"/><line x1="12" y1="20" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="4"/><line x1="19" y1="20" x2="19" y2="16"/><line x1="19" y1="12" x2="19" y2="4"/><line x1="3" y1="14" x2="7" y2="14"/><line x1="10" y1="8" x2="14" y2="8"/><line x1="17" y1="16" x2="21" y2="16"/>'),
        'stem-studio': _mkMenuIco('<path d="M4 10v4"/><path d="M8 6v12"/><path d="M12 4v16"/><path d="M16 7v10"/><path d="M20 10v4"/>'),
        'mv-export': _mkMenuIco('<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M7.5 4v16"/><path d="M16.5 4v16"/><path d="M3 12h18"/>'),
        'lyric-notes': _mkMenuIco('<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>'),
        'listen-together': _mkMenuIco('<path d="M16 19.5v-1.2a3.3 3.3 0 0 0-3.3-3.3H6.8a3.3 3.3 0 0 0-3.3 3.3v1.2"/><circle cx="9.8" cy="8.2" r="3.2"/><path d="M17 7.2a4.5 4.5 0 0 1 0 6.6"/><path d="M19.8 5a7.5 7.5 0 0 1 0 11"/>'),
        /* 单句循环：带数字 1 的循环箭头 */
        'ab-line': _mkMenuIco('<path d="m17 3 3 3-3 3"/><path d="M4 11V9a3 3 0 0 1 3-3h13"/><path d="m7 21-3-3 3-3"/><path d="M20 13v2a3 3 0 0 1-3 3H4"/><path d="M11 10.5l1.2-1v5"/>'),
        /* A-B 循环：清晰的区间双端点折返符号（与单句循环完全区分） */
        'ab-mark': _mkMenuIco('<line x1="4" y1="5" x2="4" y2="19"/><line x1="20" y1="5" x2="20" y2="19"/><path d="M8 9h8"/><path d="m13.5 6.5 2.5 2.5-2.5 2.5"/><path d="M16 15H8"/><path d="m10.5 12.5-2.5 2.5 2.5 2.5"/>'),
        bilingual: _mkMenuIco('<path d="M3 6h9"/><path d="M7.5 3.5V6"/><path d="M9.5 6c-.5 3.2-2.6 5.6-5.5 6.8"/><path d="M5.5 8.5c1 1.8 2.6 3.3 4.5 4.2"/><path d="m13.5 20 3.5-9 3.5 9"/><path d="M14.7 17h4.6"/>'),
        lyricsource: _mkMenuIco('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><polyline points="14 3 14 8 19 8"/><line x1="8.5" y1="13" x2="15.5" y2="13"/><line x1="8.5" y1="16.5" x2="13" y2="16.5"/>'),
        'lyric-poster': _mkMenuIco('<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="1.8"/><path d="m21 15.5-3.4-3.4a2 2 0 0 0-2.8 0L6.5 20.5"/>'),
        'lyric-download': _mkMenuIco('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><polyline points="14 3 14 8 19 8"/><path d="M12 11.5v5.5"/><path d="m9.5 14.5 2.5 2.5 2.5-2.5"/>'),
        download: _mkMenuIco('<path d="M21 15v3.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V15"/><polyline points="7.5 10.5 12 15 16.5 10.5"/><line x1="12" y1="15" x2="12" y2="3.5"/>'),
        'play-source': _mkMenuIco('<path d="M10 13a4.5 4.5 0 0 0 6.8.5l2.6-2.6a4.5 4.5 0 0 0-6.4-6.4l-1.5 1.5"/><path d="M14 11a4.5 4.5 0 0 0-6.8-.5l-2.6 2.6a4.5 4.5 0 0 0 6.4 6.4l1.5-1.5"/>'),
        diagnostics: _mkMenuIco('<polyline points="21 12 17.5 12 14.8 19.5 9.2 4.5 6.5 12 3 12"/>'),
        'roaming-seed': _mkMenuIco('<path d="M5.5 18.5a9.2 9.2 0 0 1 0-13"/><path d="M8.5 15.5a5 5 0 0 1 0-7"/><circle cx="12" cy="12" r="1.8"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9.2 9.2 0 0 1 0 13"/>'),
        /* 桌面小组件：非对称小组件面板（上宽下双卡），彻底区别于顶栏 4 宫格切换样式图标 */
        desktopWidgetsBtn: _mkMenuIco('<rect x="3" y="3.5" width="18" height="7" rx="2"/><rect x="3" y="13.5" width="8" height="7" rx="2"/><rect x="13" y="13.5" width="8" height="7" rx="2"/>'),
        npQuickToggle: _mkMenuIco('<rect x="3" y="4" width="18" height="13" rx="2.5"/><line x1="8.5" y1="20.5" x2="15.5" y2="20.5"/><line x1="12" y1="17" x2="12" y2="20.5"/>'),
        sleepTimerBtn: _mkMenuIco('<path d="M12.5 3.5a6.2 6.2 0 0 0 8 8A8.5 8.5 0 1 1 12.5 3.5Z"/>'),
        readabilityBtn: _mkMenuIco('<path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>'),
        zenModeBtn: _mkMenuIco('<path d="M8 3.5H5.5a2 2 0 0 0-2 2V8"/><path d="M20.5 8V5.5a2 2 0 0 0-2-2H16"/><path d="M3.5 16v2.5a2 2 0 0 0 2 2H8"/><path d="M16 20.5h2.5a2 2 0 0 0 2-2V16"/>'),
        'customize-toolbar': _mkMenuIco('<line x1="3.5" y1="6.5" x2="20.5" y2="6.5"/><line x1="3.5" y1="12" x2="20.5" y2="12"/><line x1="3.5" y1="17.5" x2="20.5" y2="17.5"/><circle cx="8.5" cy="6.5" r="1.8" fill="currentColor"/><circle cx="15.5" cy="12" r="1.8" fill="currentColor"/><circle cx="10.5" cy="17.5" r="1.8" fill="currentColor"/>'),
        'shortcut-guide': _mkMenuIco('<rect x="2.5" y="5.5" width="19" height="13" rx="2.5"/><line x1="6.5" y1="9.5" x2="6.51" y2="9.5"/><line x1="10" y1="9.5" x2="10.01" y2="9.5"/><line x1="14" y1="9.5" x2="14.01" y2="9.5"/><line x1="17.5" y1="9.5" x2="17.51" y2="9.5"/><line x1="8" y1="14.5" x2="16" y2="14.5"/>'),
        'sub-create': _mkMenuIco('<path d="M12 3.5 13.7 8.3 18.5 10l-4.8 1.7L12 16.5l-1.7-4.8L5.5 10l4.8-1.7Z"/><path d="M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7Z"/>'),
        'sub-tools': _mkMenuIco('<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.3-3.3a5.5 5.5 0 0 1-7.3 7.3l-6.6 6.6a2 2 0 0 1-2.8-2.8l6.6-6.6a5.5 5.5 0 0 1 7.3-7.3l-3.5 3.1Z"/>'),
        'chev-right': _mkMenuIco('<polyline points="9.5 17.5 15 12 9.5 6.5"/>'),
        'chev-left': _mkMenuIco('<polyline points="14.5 17.5 9 12 14.5 6.5"/>'),
        fallback: _mkMenuIco('<circle cx="12" cy="12" r="3.5"/><circle cx="12" cy="12" r="8.5"/>'),
    };

    function getStageMenuIcon(idOrKey) {
        if (idOrKey && STAGE_MENU_ICONS[idOrKey]) return STAGE_MENU_ICONS[idOrKey];
        if (idOrKey) {
            const btn = byId(idOrKey);
            const svg = btn && btn.querySelector ? btn.querySelector('svg') : null;
            if (svg) {
                const clone = svg.cloneNode(true);
                clone.setAttribute('width', '15');
                clone.setAttribute('height', '15');
                clone.setAttribute('aria-hidden', 'true');
                return clone.outerHTML;
            }
        }
        return STAGE_MENU_ICONS.fallback;
    }

    /* ==================== 统一三分页「⋯」菜单（常用 / 创作 / 工具 — 单一规范行样式） ==================== */
    const _btnHasAnyClass = (id, clsList) => {
        const el = byId(id);
        return Boolean(el && Array.isArray(clsList) && clsList.some((c) => el.classList.contains(c)));
    };

    const _getLoopMode = () => {
        try {
            return (window.Aria && Aria.abLoop && typeof Aria.abLoop.state === 'function')
                ? Aria.abLoop.state().mode
                : '';
        } catch (e) { logCatch(TAG, e); return ''; }
    };

    const STAGE_TAB_ITEMS = {
        quick: [
            {
                key: 'eq',
                label: '均衡器',
                badge: () => {
                    const st = window.Aria && Aria.stageTools;
                    const p = st && typeof st.getEqPreset === 'function' ? st.getEqPreset() : '默认';
                    return (p && p !== '默认') ? p : '';
                },
                isActive: () => {
                    const st = window.Aria && Aria.stageTools;
                    const p = st && typeof st.getEqPreset === 'function' ? st.getEqPreset() : '默认';
                    return Boolean(p && p !== '默认');
                },
                onClick: () => {
                    const st = window.Aria && Aria.stageTools;
                    if (st && typeof st.openEqPanel === 'function') st.openEqPanel();
                },
            },
            { id: 'sleepTimerBtn', key: 'sleepTimerBtn', label: '睡眠定时', activeCls: ['active', 'has-timer'] },
            { id: 'zenModeBtn', key: 'zenModeBtn', label: '专注模式', activeCls: ['active', 'on'] },
            {
                key: 'ab-line',
                label: '单句循环',
                keepOpen: true,
                isAvailable: () => Boolean(window.Aria && Aria.abLoop && typeof Aria.abLoop.toggleLineLoop === 'function'),
                isActive: () => _getLoopMode() === 'line',
                onClick: () => {
                    try { Aria.abLoop && Aria.abLoop.toggleLineLoop(); } catch (e) { logCatch(TAG, e); }
                },
            },
            {
                key: 'ab-mark',
                label: 'A-B 循环',
                keepOpen: true,
                isAvailable: () => Boolean(window.Aria && Aria.abLoop && typeof Aria.abLoop.markBoundary === 'function'),
                isActive: () => _getLoopMode() === 'ab',
                onClick: () => {
                    try { Aria.abLoop && Aria.abLoop.markBoundary(); } catch (e) { logCatch(TAG, e); }
                },
            },
            {
                key: 'lyricsource',
                label: '切换歌词来源',
                badge: () => {
                    try {
                        const st = window.Aria && Aria.getOfflineWordAlignState && Aria.getOfflineWordAlignState();
                        if (!st) return '';
                        if (st.busy) return `逐字 ${Math.round((st.progress || 0) * 100)}%`;
                        if (st.hasAligned && st.activeMode === 'aligned') return '本地逐字';
                        return '';
                    } catch (e) { logCatch(TAG, e); return ''; }
                },
                isActive: () => {
                    try {
                        const st = window.Aria && Aria.getOfflineWordAlignState && Aria.getOfflineWordAlignState();
                        return Boolean(st && (st.busy || (st.hasAligned && st.activeMode === 'aligned')));
                    } catch (e) { logCatch(TAG, e); return false; }
                },
                onClick: () => {
                    const st = window.Aria && Aria.stageTools;
                    if (st && typeof st.switchLyricSource === 'function') st.switchLyricSource();
                    else if (typeof window.switchLyricSource === 'function') window.switchLyricSource();
                },
            },
            {
                key: 'bilingual',
                label: '双语排版',
                isAvailable: () => Boolean(window.Aria && Aria.__bilingualCycle && typeof Aria.__bilingualCycle.cycle === 'function'),
                onClick: () => {
                    try { Aria.__bilingualCycle && Aria.__bilingualCycle.cycle(); } catch (e) { logCatch(TAG, e); }
                },
            },
        ],
        create: [
            {
                key: 'stem-studio',
                label: '音轨混音与练歌',
                isAvailable: () => Boolean(window.Aria && typeof Aria.openStemMixer === 'function'),
                isActive: () => {
                    try { return Boolean(Aria.getStemMixerState && Aria.getStemMixerState().active); }
                    catch (e) { logCatch(TAG, e); return false; }
                },
                onClick: () => {
                    try { if (Aria.openStemMixer) Aria.openStemMixer(); } catch (e) { logCatch(TAG, e); }
                },
            },
            {
                key: 'roaming-seed',
                label: '从这首歌漫游',
                isAvailable: () => {
                    const song = window.currentSongData;
                    return Boolean(Aria.roaming && typeof Aria.roaming.startFromCurrent === 'function' && song && (song.title || song.id));
                },
                onClick: () => {
                    try { Aria.roaming && Aria.roaming.startFromCurrent(); } catch (e) { logCatch(TAG, e); }
                },
            },
            {
                key: 'listen-together',
                label: '一起听 · 共振空间',
                isAvailable: () => Boolean(window.Aria && typeof Aria.openListenTogether === 'function'),
                isActive: () => Boolean(window.Aria && typeof Aria.isInListenTogetherRoom === 'function' && Aria.isInListenTogetherRoom()),
                onClick: () => {
                    try { if (Aria.openListenTogether) Aria.openListenTogether(); } catch (e) { logCatch(TAG, e); }
                },
            },
            {
                key: 'lyric-poster',
                label: '歌词海报',
                isAvailable: () => Boolean(window.Aria && Aria.poster && typeof Aria.poster.openStudio === 'function'),
                onClick: () => {
                    try {
                        const p = Aria.poster && Aria.poster.openStudio();
                        if (p && typeof p.catch === 'function') p.catch((e) => logCatch(TAG, e));
                    } catch (e) { logCatch(TAG, e); }
                },
            },
            {
                key: 'lyric-notes',
                label: '歌词批注手账',
                isAvailable: () => Boolean(window.Aria && typeof Aria.openLyricNotes === 'function'),
                onClick: () => {
                    try { if (Aria.openLyricNotes) Aria.openLyricNotes(); } catch (e) { logCatch(TAG, e); }
                },
            },
            {
                key: 'mv-export',
                label: '高潮 30 秒 MV 导出',
                isAvailable: () => Boolean(window.Aria && typeof Aria.openMvExporter === 'function'),
                onClick: () => {
                    try { if (Aria.openMvExporter) Aria.openMvExporter(); } catch (e) { logCatch(TAG, e); }
                },
            },
            {
                key: 'download',
                label: '下载歌曲',
                onClick: () => {
                    const st = window.Aria && Aria.stageTools;
                    if (st && typeof st.downloadCurrentSong === 'function') st.downloadCurrentSong();
                },
            },
            {
                key: 'lyric-download',
                label: '下载歌词',
                onClick: () => {
                    const st = window.Aria && Aria.stageTools;
                    if (st && typeof st.openLyricDownloadModal === 'function') st.openLyricDownloadModal();
                },
            },
        ],
        tools: [
            { id: 'desktopWidgetsBtn', key: 'desktopWidgetsBtn', label: '桌面小组件', activeCls: ['active-dl'] },
            { id: 'readabilityBtn', key: 'readabilityBtn', label: '护眼高可读', activeCls: ['active', 'on'] },
            { id: 'npQuickToggle', key: 'npQuickToggle', label: '本机 Now Playing 接管', activeCls: ['on', 'active'] },
            {
                key: 'play-source',
                label: '取链详情',
                isAvailable: () => Boolean(window.Aria && Aria.playSource && typeof Aria.playSource.show === 'function'),
                onClick: () => {
                    try { Aria.playSource && Aria.playSource.show(); } catch (e) { logCatch(TAG, e); }
                },
            },
            {
                key: 'diagnostics',
                label: '应用诊断',
                isAvailable: () => Boolean(window.Aria && Aria.diagnostics && typeof Aria.diagnostics.show === 'function'),
                onClick: () => {
                    try { Aria.diagnostics && Aria.diagnostics.show(); } catch (e) { logCatch(TAG, e); }
                },
            },
            {
                key: 'customize-toolbar',
                label: '自定义右上角栏',
                onClick: () => {
                    if (window.Aria && Aria.__toolbar && typeof Aria.__toolbar.openSettings === 'function') {
                        Aria.__toolbar.openSettings();
                    }
                },
            },
            {
                key: 'shortcut-guide',
                label: '快捷键指南',
                badge: () => '?',
                onClick: () => openShortcutGuide(),
            },
        ],
    };

    const ALL_STAGE_KEY_ITEMS = [
        ...STAGE_TAB_ITEMS.quick,
        ...STAGE_TAB_ITEMS.create,
        ...STAGE_TAB_ITEMS.tools,
    ];

    const STAGE_TAB_DEFS = [
        { key: 'quick', label: '常用' },
        { key: 'create', label: '创作' },
        { key: 'tools', label: '工具' },
    ];

    /* 左侧常驻导轨或三分页已承载的按钮，不再在自定义溢出区重复刷屏 */
    const RAIL_COVERED_TB_IDS = new Set([
        'openSearchBtn', 'lyricSearchBtn', 'openDailyBtn', 'openRankingsBtn',
        'openStatsBtn', 'openFavoritesBtn', 'openPlaylistsBtn', 'bilingualCycleBtn',
        'openSettingsBtn', 'desktopWidgetsBtn', 'sleepTimerBtn', 'zenModeBtn',
        'readabilityBtn', 'npQuickToggle',
    ]);

    let _stageMenuTab = 'quick'; /* 'quick' | 'create' | 'tools' */

    function hasAnyActiveStageFx() {
        try {
            const st = window.Aria && Aria.stageTools;
            const eqP = st && typeof st.getEqPreset === 'function' ? st.getEqPreset() : '默认';
            if (eqP && eqP !== '默认') return true;
            const m = _getLoopMode();
            if (m === 'line' || m === 'ab') return true;
            if (window.Aria && Aria.getStemMixerState && Aria.getStemMixerState().active) return true;
            if (window.Aria && typeof Aria.isInListenTogetherRoom === 'function' && Aria.isInListenTogetherRoom()) return true;
            if (_btnHasAnyClass('sleepTimerBtn', ['active', 'has-timer'])) return true;
            if (_btnHasAnyClass('readabilityBtn', ['active', 'on'])) return true;
            if (_btnHasAnyClass('zenModeBtn', ['active', 'on'])) return true;
            if (_btnHasAnyClass('desktopWidgetsBtn', ['active-dl'])) return true;
            if (_btnHasAnyClass('npQuickToggle', ['on', 'active'])) return true;
        } catch (e) { logCatch(TAG, e); }
        return false;
    }

    function syncStageMoreDot() {
        const trigger = byId('ariaStageMoreBtn');
        if (!trigger) return;
        trigger.classList.toggle('has-active-fx', hasAnyActiveStageFx());
    }

    function renderMenuRow(item) {
        if (typeof item.isAvailable === 'function' && !item.isAvailable()) return '';
        if (typeof item.onClick === 'function') {
            const isOn = Boolean(typeof item.isActive === 'function' && item.isActive());
            const badgeText = typeof item.badge === 'function' ? item.badge(isOn) : '';
            const icoHtml = getStageMenuIcon(item.key || '');
            const trailText = badgeText || (isOn ? '已开启' : '');
            return `
                <button type="button" class="aria-stage-menu-item${isOn ? ' is-on' : ''}" data-stage-key="${esc(item.key || '')}" role="menuitem">
                    <span class="aria-stage-menu-ico" aria-hidden="true">${icoHtml}</span>
                    <span class="aria-stage-menu-lbl">${esc(tx(item.label || ''))}</span>
                    ${trailText ? `<span class="aria-stage-menu-badge">${esc(tx(trailText))}</span>` : ''}
                </button>
            `;
        }
        const btn = item.id ? byId(item.id) : null;
        if (!btn) return '';
        const isOn = _btnHasAnyClass(item.id, item.activeCls);
        const icoHtml = getStageMenuIcon(item.id || '');
        return `
            <button type="button" class="aria-stage-menu-item${isOn ? ' is-on' : ''}" data-stage-target="${esc(item.id || '')}" role="menuitem">
                <span class="aria-stage-menu-ico" aria-hidden="true">${icoHtml}</span>
                <span class="aria-stage-menu-lbl">${esc(tx(item.label || ''))}</span>
                ${isOn ? `<span class="aria-stage-menu-badge">${esc(tx('已开启'))}</span>` : ''}
            </button>
        `;
    }

    /** @type {HTMLElement|null} */
    let _stageTabsEl = null;
    /** @type {HTMLElement|null} */
    let _stageListEl = null;
    /** @type {Map<string, any>} */
    let _stageOverflowMap = new Map();

    function ensureStageMenuShell() {
        if (_stageTabsEl && _stageListEl && stageMenu.contains(_stageTabsEl)) return;
        stageMenu.innerHTML = `
            <div class="aria-stage-tabs" role="tablist" aria-label="${esc(tx('更多舞台控制'))}">
                ${STAGE_TAB_DEFS.map((t) => `
                    <button type="button" class="aria-stage-tab${t.key === _stageMenuTab ? ' is-active' : ''}" data-stage-tab="${esc(t.key)}" role="tab" aria-selected="${t.key === _stageMenuTab ? 'true' : 'false'}">${esc(tx(t.label))}</button>
                `).join('')}
            </div>
            <div class="aria-stage-list" role="none"></div>
        `;
        _stageTabsEl = /** @type {HTMLElement|null} */ (stageMenu.querySelector('.aria-stage-tabs'));
        _stageListEl = /** @type {HTMLElement|null} */ (stageMenu.querySelector('.aria-stage-list'));

        _stageTabsEl?.addEventListener('click', (e) => {
            e.stopPropagation();
            const t = e.target instanceof Element ? e.target.closest('[data-stage-tab]') : null;
            if (!t) return;
            const nextTab = t.getAttribute('data-stage-tab') || 'quick';
            if (nextTab === _stageMenuTab) return;
            _stageMenuTab = nextTab;
            renderStageMenu({ animateTab: true });
            repositionStageMenu();
        });

        _stageListEl?.addEventListener('click', (e) => {
            e.stopPropagation();
            const el = e.target instanceof Element ? e.target.closest('.aria-stage-menu-item') : null;
            if (!el) return;
            const tid = el.getAttribute('data-stage-target');
            const key = el.getAttribute('data-stage-key');
            const tbId = el.getAttribute('data-toolbar-id');
            const hitKey = key ? ALL_STAGE_KEY_ITEMS.find((it) => it.key === key) : null;
            const keepOpen = Boolean(hitKey && hitKey.keepOpen);
            if (!keepOpen) closeStageMenu();
            if (tbId) {
                const hit = _stageOverflowMap.get(tbId);
                if (hit && typeof hit.activate === 'function') hit.activate();
                setTimeout(syncStageMoreDot, 60);
                return;
            }
            if (hitKey && typeof hitKey.onClick === 'function') {
                hitKey.onClick();
                if (keepOpen) renderStageMenu({ animateTab: false });
                setTimeout(syncStageMoreDot, 60);
                return;
            }
            if (tid) {
                byId(tid)?.click();
                setTimeout(syncStageMoreDot, 60);
            }
        });
    }

    function renderStageMenu(opts = {}) {
        const tbApi = window.Aria && Aria.__toolbar;
        const tbOverflow = tbApi && typeof tbApi.overflow === 'function' ? tbApi.overflow() : [];
        _stageOverflowMap = new Map(tbOverflow.map((it) => [it.id, it]));
        stageMenu.classList.remove('is-multi');
        ensureStageMenuShell();

        if (_stageTabsEl) {
            _stageTabsEl.querySelectorAll('[data-stage-tab]').forEach((btn) => {
                const on = btn.getAttribute('data-stage-tab') === _stageMenuTab;
                btn.classList.toggle('is-active', on);
                btn.setAttribute('aria-selected', on ? 'true' : 'false');
            });
            syncSegmentedThumb(_stageTabsEl, { animate: Boolean(opts.animateTab) });
        }

        if (_stageListEl) {
            const list = STAGE_TAB_ITEMS[_stageMenuTab] || STAGE_TAB_ITEMS.quick;
            const rowsHtml = list.map((it) => renderMenuRow(it)).join('');
            const extraOverflow = _stageMenuTab === 'tools'
                ? tbOverflow.filter((it) => !RAIL_COVERED_TB_IDS.has(it.id))
                : [];
            const extraHtml = extraOverflow.length
                ? `<div class="aria-stage-menu-sep" role="separator"></div>` + extraOverflow.map((ctrl) => `
                    <button type="button" class="aria-stage-menu-item tb-overflow-item${ctrl.on ? ' is-on' : ''}" data-toolbar-id="${esc(ctrl.id)}" data-on="${ctrl.on ? '1' : '0'}"${ctrl.tip && ctrl.tip !== ctrl.label ? ` data-tooltip="${esc(ctrl.tip)}"` : ''} role="menuitem">
                        <span class="aria-stage-menu-ico" aria-hidden="true">${getStageMenuIcon(ctrl.id)}</span>
                        <span class="aria-stage-menu-lbl tb-overflow-label">${esc(ctrl.label)}</span>
                        ${ctrl.on ? `<span class="aria-stage-menu-badge">${esc(tx('已开启'))}</span>` : ''}
                    </button>
                `).join('')
                : '';
            _stageListEl.innerHTML = rowsHtml + extraHtml;
            if (opts.animateTab) {
                _stageListEl.classList.remove('is-list-swap');
                void _stageListEl.offsetWidth;
                _stageListEl.classList.add('is-list-swap');
            }
        }
        syncStageMoreDot();
    }

    function repositionStageMenu() {
        const trigger = byId('ariaStageMoreBtn');
        if (!trigger) return;
        /* 与右上角 .top-action-buttons 药丸右缘严格齐平、下方留 10px 悬浮间距 */
        const anchor = trigger.closest('.top-action-buttons') || trigger;
        const r = anchor.getBoundingClientRect();
        const mh = stageMenu.offsetHeight;
        const winH = window.innerHeight;
        const topMin = document.body.classList.contains('aria-ws-ready') ? 54 : 8;
        let topPx = Math.round(r.bottom + 10);
        if (topPx + mh > winH - 14) topPx = Math.max(topMin, winH - mh - 14);
        stageMenu.style.top = `${Math.max(topMin, topPx)}px`;
        stageMenu.style.right = `${Math.max(12, Math.round(window.innerWidth - r.right))}px`;
    }

    function openStageMenu() {
        const trigger = byId('ariaStageMoreBtn');
        _stageMenuTab = 'quick';
        stageMenu.style.right = '16px';
        stageMenu.style.top = '64px';
        stageMenuOpen = true;
        stageMenu.classList.add('visible');
        document.body.classList.add('aria-stage-menu-open');
        renderStageMenu({ animateTab: false });
        if (trigger) {
            repositionStageMenu();
            trigger.classList.add('is-open');
            trigger.setAttribute('aria-expanded', 'true');
        }
    }

    function closeStageMenu() {
        if (!stageMenuOpen) return;
        stageMenuOpen = false;
        stageMenu.classList.remove('visible');
        document.body.classList.remove('aria-stage-menu-open');
        const trigger = byId('ariaStageMoreBtn');
        if (trigger) {
            trigger.classList.remove('is-open');
            trigger.setAttribute('aria-expanded', 'false');
        }
        syncStageMoreDot();
    }

    mountStageOverflowButton();
    window.addEventListener('aria:stage-fx-change', syncStageMoreDot);
    setTimeout(syncStageMoreDot, 1200);

    /* ==================== 4. 统一 9 大内容页 58px 顶栏槽位 ==================== */
    (function unifyPageHeaders() {
        const rankHdr = document.querySelector('#rankingsOverlay > .search-modal > .search-modal-header');
        const rankTabs = byId('rankTabs');
        if (rankHdr && rankTabs && rankTabs.parentElement !== rankHdr) {
            rankHdr.appendChild(rankTabs);
        }
        const injectTitle = (selector, zh) => {
            const hdr = document.querySelector(selector);
            if (!hdr || hdr.querySelector('.aria-ws-injected-title')) return;
            const titleEl = document.createElement('div');
            titleEl.className = 'favorites-title aria-ws-injected-title';
            titleEl.setAttribute('data-ws-zh', zh);
            titleEl.textContent = tx(zh);
            hdr.insertBefore(titleEl, hdr.firstChild);
        };
        injectTitle('#searchOverlay > .search-modal > .search-modal-header', '搜索音乐');
        injectTitle('#audioRecognizeOverlay > .audio-recognize-modal > .search-modal-header', '听歌识曲');
        hydrateSourceToggleIcons(document);
    })();

    /* ==================== 5. 舞台细图标侧栏静置淡出 + 悬停平滑展开抽屉 ==================== */
    function hideGlobalTooltip() {
        const tip = byId('aria-tip');
        if (tip && (tip.classList.contains('visible') || tip.style.display !== 'none')) {
            tip.classList.remove('visible');
            tip.style.display = 'none';
        }
    }

    function clearRailClosing() {
        if (railCloseTimer) {
            clearTimeout(railCloseTimer);
            railCloseTimer = 0;
        }
        rail.classList.remove('is-rail-closing', 'has-modal-backdrop');
    }

    function startRailClosing() {
        clearRailClosing();
        if (router.snapshot().inHub) return;
        rail.classList.toggle('has-modal-backdrop', Boolean(document.querySelector(STAGE_BACKDROP_MODAL_SEL)));
        rail.classList.add('is-rail-closing');
        railCloseTimer = window.setTimeout(() => {
            railCloseTimer = 0;
            rail.classList.remove('is-rail-closing', 'has-modal-backdrop');
        }, 295);
    }

    const STAGE_BACKDROP_MODAL_SEL = '#viewModeOverlay.visible, #lyricSourceOverlay.visible, #playSourceOverlay.visible, #diagnosticsOverlay.visible, #lyricDownloadOverlay.visible, #colorPickerOverlay.visible, #aiModelsOverlay.visible, #aiTestResultOverlay.visible, #sleepTimerOverlay.visible, #addToPlaylistOverlay.visible, #importPlaylistOverlay.visible, #createPlaylistModalOverlay.visible, #selfFavOverlay.visible, #desktopWidgetsOverlay.visible, #ariaMvExportOverlay.visible, #ariaLyricNotesOverlay.visible, #ariaRoomOverlay.visible, .aria-dialog-overlay, .aria-modal-backdrop.visible';

    function isCompactRailMode() {
        const modRail = document.documentElement.getAttribute('data-aria-mod-rail') || '';
        return modRail === 'm3-rail' || modRail === 'floating-rail';
    }

    function setRailPeek(on) {
        const compactLocked = isCompactRailMode();
        const next = Boolean(on && !compactLocked && !router.snapshot().inHub && window.innerWidth > 820);
        if (railPeeking === next) {
            if (compactLocked) syncRailTooltips(true);
            return;
        }
        const wasPeeking = railPeeking;
        railPeeking = next;
        if (next) {
            clearRailClosing();
            rail.classList.toggle('has-modal-backdrop', Boolean(document.querySelector(STAGE_BACKDROP_MODAL_SEL)));
            rail.classList.add('aria-rail-peek');
            titlebar?.classList.add('aria-rail-peek');
            hideGlobalTooltip();
        } else {
            rail.classList.remove('aria-rail-peek');
            titlebar?.classList.remove('aria-rail-peek');
            if (wasPeeking && !router.snapshot().inHub && !compactLocked) startRailClosing();
            else rail.classList.remove('has-modal-backdrop');
        }
        syncRailTooltips(router.snapshot().inHub || next || compactLocked);
    }

    if (typeof MutationObserver === 'function') {
        const railAttrObs = new MutationObserver(() => {
            if (isCompactRailMode()) {
                clearRailClosing();
                setRailPeek(false);
                syncRailTooltips(true);
            } else {
                syncRailTooltips(router.snapshot().inHub || railPeeking, true);
            }
        });
        railAttrObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-aria-mod-rail'] });
    }

    let railIsIdle = false;
    let railLastWakeAt = 0;

    function clearRailIdle() {
        if (railIsIdle) {
            railIsIdle = false;
            document.body.classList.remove('aria-rail-idle');
        }
    }

    function wakeStageRail() {
        clearRailIdle();
        if (router.snapshot().inHub || railHovered) {
            if (railIdleTimer) { clearTimeout(railIdleTimer); railIdleTimer = 0; }
            return;
        }
        const now = performance.now();
        if (railIdleTimer && (now - railLastWakeAt) < 250) return;
        railLastWakeAt = now;
        if (railIdleTimer) clearTimeout(railIdleTimer);
        railIdleTimer = window.setTimeout(() => {
            railIdleTimer = 0;
            if (!router.snapshot().inHub && !railHovered && !dropOpen && !stageMenuOpen) {
                railIsIdle = true;
                document.body.classList.add('aria-rail-idle');
            }
        }, 3500);
    }

    rail.addEventListener('mouseenter', () => {
        railHovered = true;
        clearRailIdle();
        if (railIdleTimer) { clearTimeout(railIdleTimer); railIdleTimer = 0; }
        if (railPeekTimer) clearTimeout(railPeekTimer);
        if (isCompactRailMode()) {
            syncRailTooltips(true);
            hideGlobalTooltip();
            return;
        }
        if (!router.snapshot().inHub && !suppressPeekUntilLeave && window.innerWidth > 820) {
            /* 悬停即准备展开显示完整文字，提前清掉黑气泡避免遮住相邻条目 */
            syncRailTooltips(true);
            hideGlobalTooltip();
            railPeekTimer = window.setTimeout(() => {
                if (railHovered && !isCompactRailMode() && !router.snapshot().inHub && !suppressPeekUntilLeave) {
                    setRailPeek(true);
                }
            }, 65);
        }
    });
    rail.addEventListener('mouseover', () => {
        if (isCompactRailMode() || railPeeking || router.snapshot().inHub || (railHovered && !suppressPeekUntilLeave && window.innerWidth > 820)) {
            hideGlobalTooltip();
        }
    }, true);
    rail.addEventListener('mouseleave', () => {
        railHovered = false;
        suppressPeekUntilLeave = false;
        if (railPeekTimer) { clearTimeout(railPeekTimer); railPeekTimer = 0; }
        setRailPeek(false);
        syncRailTooltips(router.snapshot().inHub || isCompactRailMode());
        wakeStageRail();
    });
    let lastMouseWakeAt = 0;
    document.addEventListener('mousemove', (e) => {
        if (document.body.classList.contains('aria-hub-open')) return;
        /* 收起过渡期间（wing 区域 pointer-events: none 让位弹窗点击），若指针回到 56px 导轨则立即响应再展开 */
        if (railCloseTimer && !isCompactRailMode() && !suppressPeekUntilLeave && window.innerWidth > 820 && e.clientX <= 56 && e.clientY >= 48) {
            railHovered = true;
            clearRailIdle();
            if (railIdleTimer) { clearTimeout(railIdleTimer); railIdleTimer = 0; }
            clearRailClosing();
            setRailPeek(true);
            return;
        }
        const now = performance.now();
        if (now - lastMouseWakeAt < 180) return;
        lastMouseWakeAt = now;
        wakeStageRail();
    }, { passive: true });

    /* ==================== 6. 既有浮层联动与路由执行 ==================== */
    function isOverlayVisible(id) {
        const el = byId(id);
        return !!(el && el.classList.contains('visible'));
    }

    function detectRankingsIsDaily() {
        const titleEl = byId('rankPageTitle');
        const txt = titleEl ? (titleEl.textContent || '') : '';
        return /每日推荐|Daily/i.test(txt);
    }

    function findScrollableInOverlay(overlayId) {
        const root = byId(overlayId);
        if (!root) return null;
        return root.querySelector('.search-results, .favorites-list, .playlists-body, .artist-body, .stats-body, .rank-content, .rank-list, .ls-results, .roam-body, .hp-body, .mm-body, .settings-body')
            || root.querySelector('.search-modal, .artist-modal, .settings-panel');
    }

    function captureCurrentScroll() {
        if (!lastScrollTargetOverlayId) return;
        const sc = findScrollableInOverlay(lastScrollTargetOverlayId);
        if (sc) router.saveScrollTop(sc.scrollTop || 0);
    }

    const ROUTE_ORDER = ['stage', 'daily', 'hotPlaylists', 'roaming', 'rankings', 'mods', 'search', 'lyricSearch', 'recognize', 'playlists', 'favorites', 'recent', 'stats', 'settings'];
    let lastRenderedRoute = 'stage';

    /* ★ 4 槽温热标签页 LRU：最近访问过的 Hub 浮层挂 data-ws-warm="1"，保持 LayoutObject 树
       不被 content-visibility:hidden 销毁，多标签往返切换 0ms 布局重建；回到舞台 5s 后冷却释放 */
    const MAX_WARM_OVERLAYS = 4;
    /** @type {string[]} */
    const warmOverlayLru = [];
    let warmCoolTimer = 0;

    function cancelCoolWarmOverlays() {
        if (warmCoolTimer) {
            clearTimeout(warmCoolTimer);
            warmCoolTimer = 0;
        }
    }

    /** @param {string|null|undefined} overlayId */
    function markOverlayWarm(overlayId) {
        if (!overlayId) return;
        cancelCoolWarmOverlays();
        const el = byId(overlayId);
        if (el) el.setAttribute('data-ws-warm', '1');
        const idx = warmOverlayLru.indexOf(overlayId);
        if (idx >= 0) warmOverlayLru.splice(idx, 1);
        warmOverlayLru.push(overlayId);
        while (warmOverlayLru.length > MAX_WARM_OVERLAYS) {
            const evictIdx = warmOverlayLru.findIndex((id) => {
                if (id === overlayId) return false;
                const cand = byId(id);
                return !cand || !cand.classList.contains('visible');
            });
            if (evictIdx < 0) break;
            const [evictId] = warmOverlayLru.splice(evictIdx, 1);
            const evictEl = byId(evictId);
            if (evictEl && !evictEl.classList.contains('visible')) {
                evictEl.removeAttribute('data-ws-warm');
            }
        }
    }

    function scheduleCoolWarmOverlays() {
        cancelCoolWarmOverlays();
        warmCoolTimer = window.setTimeout(() => {
            warmCoolTimer = 0;
            if (router.snapshot().inHub) return;
            for (const id of warmOverlayLru.splice(0)) {
                const el = byId(id);
                if (el && !el.classList.contains('visible')) {
                    el.removeAttribute('data-ws-warm');
                }
            }
        }, 5000);
    }

    /** @param {string} fromRoute @param {string} toRoute */
    function resolveNavDirection(fromRoute, toRoute) {
        if (toRoute === 'artist') return 'fwd';
        if (fromRoute === 'artist') return 'back';
        const iFrom = ROUTE_ORDER.indexOf(fromRoute || 'stage');
        const iTo = ROUTE_ORDER.indexOf(toRoute || 'stage');
        if (iFrom < 0 || iTo < 0 || iTo === iFrom) return 'down';
        return iTo > iFrom ? 'down' : 'up';
    }

    /** @param {string} overlayId @param {string} dir @param {boolean} [forceReflow] */
    function replayPageEnter(overlayId, dir, forceReflow = false) {
        const root = byId(overlayId);
        if (!root) return;
        const pane = /** @type {HTMLElement|null} */ (root.querySelector(':scope > .search-modal, :scope > .artist-modal, :scope > .audio-recognize-modal, :scope > .settings-panel'));
        if (!pane) return;
        pane.classList.remove('aria-ws-page-enter');
        pane.setAttribute('data-ws-in-dir', dir || 'down');
        /* 零同步 offsetWidth 强排：同浮层内切子页用双 rAF 重启动画，首次进场单 rAF */
        const commit = () => {
            if (root.classList.contains('visible')) {
                pane.classList.add('aria-ws-page-enter');
            }
        };
        if (forceReflow) {
            window.requestAnimationFrame(() => window.requestAnimationFrame(commit));
        } else {
            window.requestAnimationFrame(commit);
        }
    }

    /** @param {HTMLElement|null} pane */
    function replayPaneEnter(pane) {
        if (!pane) return;
        pane.classList.remove('aria-ws-pane-enter');
        window.requestAnimationFrame(() => {
            if (pane.isConnected) pane.classList.add('aria-ws-pane-enter');
        });
    }

    /** 关闭除 keepId 之外的所有工作区内容浮层（保留 160ms 退场交叉过渡） */
    function closeOtherHubOverlays(keepId, outDir = 'down') {
        for (const id of HUB_OVERLAY_IDS) {
            const el = byId(id);
            if (!el) continue;
            if (id === keepId) {
                el.removeAttribute('data-ws-out-dir');
                continue;
            }
            if (el.classList.contains('visible')) {
                el.setAttribute('data-ws-out-dir', outDir);
                if (id === 'audioRecognizeOverlay') {
                    byId('audioRecognizeCloseBtn')?.click();
                } else {
                    el.classList.remove('visible');
                    if (id === 'settingsOverlay') {
                        try { window.dispatchEvent(new CustomEvent('aria:settings-close')); } catch (_e) { /* ignore */ }
                    }
                }
            }
        }
    }

    /** 根据路由打开对应的既有业务浮层 */
    function triggerRouteOverlay(route, opts = {}) {
        const prevRoute = lastRenderedRoute;
        const dir = opts.dir || resolveNavDirection(prevRoute, route);
        lastRenderedRoute = route || 'stage';
        if (!route || route === 'stage') {
            applyingRoute = true;
            try {
                closeOtherHubOverlays(null, dir);
                lastScrollTargetOverlayId = null;
                scheduleCoolWarmOverlays();
            } finally {
                setTimeout(() => { applyingRoute = false; }, 60);
            }
            return;
        }
        const meta = ROUTE_META[route];
        if (!meta) return;
        const prevMeta = prevRoute && prevRoute !== 'stage' ? ROUTE_META[prevRoute] : null;
        if (prevMeta && prevMeta.overlayId) markOverlayWarm(prevMeta.overlayId);
        markOverlayWarm(meta.overlayId);
        const wasAlreadyVisible = isOverlayVisible(meta.overlayId);
        const sameOverlaySwap = wasAlreadyVisible && prevRoute !== route;
        applyingRoute = true;
        try {
            closeOtherHubOverlays(meta.overlayId, dir);
            switch (route) {
                case 'daily':
                    byId('openDailyBtn')?.click();
                    break;
                case 'hotPlaylists':
                    if (Aria.hotPlaylists && typeof Aria.hotPlaylists.openHub === 'function') {
                        Aria.hotPlaylists.openHub();
                    } else {
                        byId('hotPlaylistsOverlay')?.classList.add('visible');
                    }
                    break;
                case 'roaming':
                    if (Aria.roaming && typeof Aria.roaming.openHub === 'function') {
                        Aria.roaming.openHub();
                    } else {
                        byId('roamingOverlay')?.classList.add('visible');
                    }
                    break;
                case 'rankings':
                    byId('openRankingsBtn')?.click();
                    break;
                case 'mods':
                    if (Aria.mods && typeof Aria.mods.openHub === 'function') {
                        Aria.mods.openHub();
                    } else {
                        byId('modMarketplaceOverlay')?.classList.add('visible');
                    }
                    break;
                case 'recognize':
                    byId('openAudioRecognizeBtn')?.click();
                    break;
                case 'playlists':
                    byId('openPlaylistsBtn')?.click();
                    break;
                case 'favorites':
                    byId('openFavoritesBtn')?.click();
                    break;
                case 'recent':
                    if (typeof window.openRecent === 'function') window.openRecent();
                    else byId('recentOverlay')?.classList.add('visible');
                    break;
                case 'stats':
                    byId('openStatsBtn')?.click();
                    break;
                case 'search':
                    if (opts.query) {
                        const kw = String(opts.query).trim();
                        if (typeof Aria !== 'undefined' && typeof Aria.__openSearchWithKeyword === 'function') {
                            Aria.__openSearchWithKeyword(kw);
                        } else if (typeof window.openSearchWithKeyword === 'function') {
                            window.openSearchWithKeyword(kw);
                        } else {
                            byId('openSearchBtn')?.click();
                            const si = /** @type {HTMLInputElement|null} */ (byId('searchInput'));
                            if (si) {
                                si.value = kw;
                                byId('searchBtn')?.click();
                            }
                        }
                    } else {
                        byId('openSearchBtn')?.click();
                    }
                    break;
                case 'lyricSearch':
                    byId('lyricSearchBtn')?.click();
                    break;
                case 'artist':
                    byId('artistOverlay')?.classList.add('visible');
                    break;
                case 'settings':
                    byId('openSettingsBtn')?.click();
                    break;
                default:
                    break;
            }
            if (!wasAlreadyVisible || sameOverlaySwap) {
                replayPageEnter(meta.overlayId, dir, sameOverlaySwap);
            }
            requestAnimationFrame(() => syncSegmentedHostsInOverlay(meta.overlayId, { animate: false }));
            lastScrollTargetOverlayId = meta.overlayId;
            if (typeof opts.scrollTop === 'number' && opts.scrollTop > 0) {
                const targetTop = opts.scrollTop;
                requestAnimationFrame(() => {
                    const sc = findScrollableInOverlay(meta.overlayId);
                    if (sc) sc.scrollTop = targetTop;
                });
            }
            prewarmAdjacentRoutes(route);
        } catch (e) {
            logCatch(TAG, e);
        } finally {
            setTimeout(() => { applyingRoute = false; }, 60);
        }
    }

    function applyHistorySnap(snap, dirOverride) {
        if (!snap.inHub || !snap.route) {
            triggerRouteOverlay('stage', { dir: dirOverride });
            return;
        }
        triggerRouteOverlay(snap.route, {
            query: snap.current ? snap.current.query : '',
            scrollTop: snap.current ? snap.current.scrollTop : 0,
            dir: dirOverride,
        });
    }

    function navigateTo(route, opts = {}) {
        initialRouteRestored = true;
        closeSearchDrop();
        closeStageMenu();
        byId('eqPanel')?.classList.remove('visible');
        captureCurrentScroll();
        const snap = route === 'stage'
            ? router.toStage(opts)
            : router.navigate(route, opts);
        applyHistorySnap(snap, opts.dir);
        return snap;
    }

    function goBack() {
        if (!router.snapshot().canGoBack) return;
        closeSearchDrop();
        closeStageMenu();
        captureCurrentScroll();
        const wasSub = Boolean(router.snapshot().route && ROUTE_META[router.snapshot().route]?.isSubpage);
        const snap = router.back();
        applyHistorySnap(snap, wasSub ? 'back' : undefined);
    }

    function goForward() {
        if (!router.snapshot().canGoForward) return;
        closeSearchDrop();
        closeStageMenu();
        captureCurrentScroll();
        const snap = router.forward();
        applyHistorySnap(snap);
    }

    /* ==================== 7. 顶栏唯一全局搜索框（历史 / 热门 / 联想下拉） ==================== */
    const globalSearchInput = /** @type {HTMLInputElement|null} */ (byId('ariaGlobalSearchInput'));
    const globalSearchClear = byId('ariaGlobalSearchClear');
    const globalSearchDrop = byId('ariaGlobalSearchDrop');
    const globalSearchWrap = byId('ariaGlobalSearchWrap');

    function getActiveSearchSource() {
        const s = (typeof globalThis !== 'undefined' && globalThis.searchSource) || 'tencent';
        return (s === 'netease' || s === 'kugou') ? s : 'tencent';
    }

    function readSearchHistoryList() {
        try {
            const raw = JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) || '{}');
            const src = getActiveSearchSource();
            const merged = [];
            const seen = new Set();
            const buckets = [raw[src], ...Object.values(raw)];
            for (const arr of buckets) {
                if (!Array.isArray(arr)) continue;
                for (const kw of arr) {
                    const w = String(kw || '').trim();
                    if (!w || seen.has(w)) continue;
                    seen.add(w);
                    merged.push(w);
                    if (merged.length >= 10) return merged;
                }
            }
            return merged;
        } catch (e) {
            logCatch(TAG, e);
            return [];
        }
    }

    function removeHistoryKeyword(kw) {
        try {
            const raw = JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) || '{}');
            for (const k of Object.keys(raw)) {
                if (Array.isArray(raw[k])) {
                    raw[k] = raw[k].filter((x) => x !== kw);
                }
            }
            localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(raw));
        } catch (e) { logCatch(TAG, e); }
    }

    function clearAllHistory() {
        try {
            localStorage.setItem(SEARCH_HISTORY_KEY, '{}');
        } catch (e) { logCatch(TAG, e); }
    }

    function readCachedHotWords() {
        const src = getActiveSearchSource();
        if (cachedHotWords.length && hotFetchedSrc === src) return cachedHotWords;
        try {
            const o = JSON.parse(localStorage.getItem(SEARCH_HOT_KEY) || '{}');
            const entry = o && o[src];
            if (entry && Array.isArray(entry.words) && entry.words.length) {
                cachedHotWords = entry.words.slice(0, 10);
                hotFetchedSrc = src;
                return cachedHotWords;
            }
        } catch (e) { logCatch(TAG, e); }
        return [];
    }

    function warmHotWordsIfNeeded() {
        const src = getActiveSearchSource();
        if (hotFetchedSrc === src && cachedHotWords.length) return;
        hotFetchedSrc = src;
        fetchHotWords(src).then((words) => {
            if (Array.isArray(words) && words.length) {
                cachedHotWords = words.slice(0, 10);
                if (dropOpen && globalSearchInput && !globalSearchInput.value.trim()) {
                    renderSearchDrop();
                }
            }
        }).catch((e) => logCatch(TAG, e));
    }

    function syncSearchClearBtn() {
        const val = globalSearchInput ? globalSearchInput.value : '';
        if (globalSearchClear) globalSearchClear.hidden = !val;
        if (globalSearchWrap) globalSearchWrap.classList.toggle('has-value', Boolean(val));
    }

    function executeGlobalSearch(keyword) {
        const kw = String(keyword || '').trim();
        if (globalSearchInput) {
            globalSearchInput.value = kw;
            globalSearchInput.blur();
        }
        syncSearchClearBtn();
        closeSearchDrop();
        if (!kw) {
            navigateTo('search');
            return;
        }
        navigateTo('search', { query: kw });
    }

    function positionSearchDrop() {
        if (!globalSearchDrop || !globalSearchWrap) return;
        const r = globalSearchWrap.getBoundingClientRect();
        const width = Math.min(Math.max(Math.round(r.width), 360), window.innerWidth - 24);
        const left = Math.max(12, Math.min(Math.round(r.left + (r.width - width) / 2), window.innerWidth - width - 12));
        globalSearchDrop.style.top = `${Math.round(r.bottom + 8)}px`;
        globalSearchDrop.style.left = `${left}px`;
        globalSearchDrop.style.width = `${width}px`;
    }

    function openSearchDrop() {
        if (!globalSearchDrop || !globalSearchWrap) return;
        dropOpen = true;
        dropSelectedIdx = -1;
        positionSearchDrop();
        globalSearchWrap.classList.add('is-open');
        globalSearchDrop.classList.add('visible');
        warmHotWordsIfNeeded();
        renderSearchDrop();
    }

    function closeSearchDrop() {
        /* ★ 无论是否已打开，关闭时一律取消待发联想定时器并递增序号，避免搜索结果页异步延迟弹回联想词 */
        suggestSeq++;
        if (suggestTimer) {
            clearTimeout(suggestTimer);
            suggestTimer = 0;
        }
        if (!dropOpen) return;
        dropOpen = false;
        dropSelectedIdx = -1;
        globalSearchWrap?.classList.remove('is-open');
        globalSearchDrop?.classList.remove('visible');
    }

    /** @param {string[]} [suggestions] */
    function renderSearchDrop(suggestions) {
        if (!globalSearchDrop || !globalSearchInput) return;
        const kw = globalSearchInput.value.trim();
        currentDropActions = [];
        let html = '';

        if (kw) {
            const list = Array.isArray(suggestions) ? suggestions : [];
            html += `<div class="aria-drop-section-head"><span>${esc(tx('联想词'))}</span></div>`;
            /* 首项固定为直接搜当前输入词 */
            const firstIdx = currentDropActions.length;
            currentDropActions.push({ run: () => executeGlobalSearch(kw) });
            html += `
                <button type="button" class="aria-drop-row${dropSelectedIdx === firstIdx ? ' is-selected' : ''}" data-drop-idx="${firstIdx}">
                    <span class="aria-drop-ico">${ICON_SEARCH}</span>
                    <span class="aria-drop-text">${esc(tx('搜索'))}「<strong>${esc(kw)}</strong>」</span>
                    <span class="aria-drop-tag">Enter</span>
                </button>
            `;
            for (const item of list.slice(0, 8)) {
                if (item.toLowerCase() === kw.toLowerCase()) continue;
                const idx = currentDropActions.length;
                currentDropActions.push({ run: () => executeGlobalSearch(item) });
                html += `
                    <button type="button" class="aria-drop-row${dropSelectedIdx === idx ? ' is-selected' : ''}" data-drop-idx="${idx}">
                        <span class="aria-drop-ico">${ICON_SEARCH}</span>
                        <span class="aria-drop-text">${esc(item)}</span>
                    </button>
                `;
            }
            /* 本地最近播放即时匹配 */
            try {
                const recent = typeof window.getRecentHistory === 'function' ? window.getRecentHistory() : [];
                const qLow = kw.toLowerCase();
                const matched = Array.isArray(recent)
                    ? recent.filter((s) => `${s.title || s.name || ''} ${s.artist || s.singer || ''}`.toLowerCase().includes(qLow)).slice(0, 3)
                    : [];
                if (matched.length) {
                    html += `<div class="aria-drop-section-head"><span>${esc(tx('最近播放'))}</span></div>`;
                    for (const s of matched) {
                        const idx = currentDropActions.length;
                        const sTitle = s.title || s.name || tx('未知歌曲');
                        const sArtist = s.artist || s.singer || tx('未知歌手');
                        currentDropActions.push({
                            run: () => {
                                closeSearchDrop();
                                globalSearchInput.blur();
                                if (typeof window.playTrackObject === 'function') window.playTrackObject(s);
                                else executeGlobalSearch(sTitle);
                            },
                        });
                        html += `
                            <button type="button" class="aria-drop-row${dropSelectedIdx === idx ? ' is-selected' : ''}" data-drop-idx="${idx}">
                                <span class="aria-drop-text">${esc(sTitle)} <span class="aria-drop-sub">— ${esc(sArtist)}</span></span>
                                <span class="aria-drop-tag">${esc(tx('立即播放'))}</span>
                            </button>
                        `;
                    }
                }
            } catch (e) { logCatch(TAG, e); }
        } else {
            const history = readSearchHistoryList();
            if (history.length) {
                html += `
                    <div class="aria-drop-section-head">
                        <span>${esc(tx('历史搜索'))}</span>
                        <button type="button" class="aria-drop-clear-all" id="ariaDropClearHist">${esc(tx('清空'))}</button>
                    </div>
                    <div class="aria-drop-chips">
                        ${history.map((w) => {
                            const idx = currentDropActions.length;
                            currentDropActions.push({ run: () => executeGlobalSearch(w) });
                            return `<span class="aria-drop-chip${dropSelectedIdx === idx ? ' is-selected' : ''}" data-drop-idx="${idx}" data-kw="${esc(w)}"><span>${esc(w)}</span><button type="button" class="aria-drop-chip-del" data-del-kw="${esc(w)}" aria-label="${esc(tx('删除'))}">${ICON_CLOSE}</button></span>`;
                        }).join('')}
                    </div>
                `;
            }
            const hots = readCachedHotWords();
            if (hots.length) {
                html += `<div class="aria-drop-section-head"><span>${esc(tx('热门搜索'))}</span></div><div class="aria-drop-hots">`;
                hots.slice(0, 8).forEach((w, i) => {
                    const idx = currentDropActions.length;
                    currentDropActions.push({ run: () => executeGlobalSearch(w) });
                    html += `
                        <button type="button" class="aria-drop-hot${dropSelectedIdx === idx ? ' is-selected' : ''}" data-drop-idx="${idx}">
                            <span class="aria-drop-hot-no">${String(i + 1).padStart(2, '0')}</span>
                            <span class="aria-drop-hot-txt">${esc(w)}</span>
                        </button>
                    `;
                });
                html += '</div>';
            }
            if (!history.length && !hots.length) {
                html += `<div class="aria-drop-empty">${esc(tx('输入关键词回车搜索'))}</div>`;
            }
        }

        globalSearchDrop.innerHTML = html;

        globalSearchDrop.querySelectorAll('[data-drop-idx]').forEach((el) => {
            el.addEventListener('mousedown', (e) => {
                if (/** @type {HTMLElement} */ (e.target).closest?.('[data-del-kw]')) return;
                e.preventDefault();
                const idx = Number(el.getAttribute('data-drop-idx'));
                if (currentDropActions[idx]) currentDropActions[idx].run();
            });
        });
        globalSearchDrop.querySelectorAll('[data-del-kw]').forEach((el) => {
            el.addEventListener('mousedown', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const w = el.getAttribute('data-del-kw');
                if (w) {
                    removeHistoryKeyword(w);
                    renderSearchDrop();
                }
            });
        });
        byId('ariaDropClearHist')?.addEventListener('mousedown', (e) => {
            e.preventDefault();
            clearAllHistory();
            renderSearchDrop();
        });
    }

    if (globalSearchInput) {
        globalSearchInput.addEventListener('focus', () => {
            /* ★ 搜索结果页已有当前词的展示结果时，单纯聚焦顶栏不再弹出遮挡结果的联想词下拉（开始改字时才出现） */
            const srEl = byId('searchResults');
            const si = /** @type {HTMLInputElement|null} */ (byId('searchInput'));
            const kw = globalSearchInput.value.trim();
            if (isOverlayVisible('searchOverlay') && srEl && srEl.children.length > 0 && kw && si && si.value.trim() === kw) {
                return;
            }
            openSearchDrop();
        });
        globalSearchInput.addEventListener('input', () => {
            syncSearchClearBtn();
            dropSelectedIdx = -1;
            const kw = globalSearchInput.value.trim();
            /* ★ 不再往隐藏的旧 #searchInput 派发 input 事件（此前会导致搜索结果页被清空并同时弹出双份联想词面板）；
               仅在用户完全清空顶栏且正处于搜索页时同步清空以回到历史/热词态 */
            if (isOverlayVisible('searchOverlay') && !kw) {
                const si = /** @type {HTMLInputElement|null} */ (byId('searchInput'));
                if (si && si.value !== '') {
                    si.value = '';
                    si.dispatchEvent(new Event('input', { bubbles: true }));
                }
            }
            if (!dropOpen) openSearchDrop();
            else renderSearchDrop();
            if (suggestTimer) clearTimeout(suggestTimer);
            const src = getActiveSearchSource();
            if (!kw || !suggestSupported(src)) return;
            const seq = ++suggestSeq;
            suggestTimer = window.setTimeout(() => {
                fetchSuggestions(src, kw).then((list) => {
                    if (seq !== suggestSeq || !dropOpen) return;
                    if (globalSearchInput.value.trim() !== kw) return;
                    renderSearchDrop(list);
                }).catch((e) => logCatch(TAG, e));
            }, 180);
        });
        globalSearchInput.addEventListener('keydown', (e) => {
            const key = (e.key || '').toLowerCase();
            if (key === 'escape') {
                e.preventDefault();
                e.stopPropagation();
                closeSearchDrop();
                globalSearchInput.blur();
            } else if (key === 'arrowdown' && dropOpen && currentDropActions.length) {
                e.preventDefault();
                dropSelectedIdx = (dropSelectedIdx + 1) % currentDropActions.length;
                globalSearchDrop?.querySelectorAll('[data-drop-idx]').forEach((el) => {
                    const sel = Number(el.getAttribute('data-drop-idx')) === dropSelectedIdx;
                    el.classList.toggle('is-selected', sel);
                    if (sel && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
                });
            } else if (key === 'arrowup' && dropOpen && currentDropActions.length) {
                e.preventDefault();
                dropSelectedIdx = (dropSelectedIdx - 1 + currentDropActions.length) % currentDropActions.length;
                globalSearchDrop?.querySelectorAll('[data-drop-idx]').forEach((el) => {
                    const sel = Number(el.getAttribute('data-drop-idx')) === dropSelectedIdx;
                    el.classList.toggle('is-selected', sel);
                    if (sel && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
                });
            } else if (key === 'enter' && !e.isComposing) {
                e.preventDefault();
                if (dropOpen && dropSelectedIdx >= 0 && currentDropActions[dropSelectedIdx]) {
                    currentDropActions[dropSelectedIdx].run();
                } else {
                    executeGlobalSearch(globalSearchInput.value);
                }
            }
        });
    }

    /* 阻止点击清空按钮时输入框先 blur 造成下拉短暂闪烁 */
    globalSearchClear?.addEventListener('mousedown', (e) => { e.preventDefault(); });
    globalSearchClear?.addEventListener('click', () => {
        if (!globalSearchInput) return;
        globalSearchInput.value = '';
        syncSearchClearBtn();
        const si = /** @type {HTMLInputElement|null} */ (byId('searchInput'));
        if (si && si.value) {
            si.value = '';
            si.dispatchEvent(new Event('input', { bubbles: true }));
        }
        globalSearchInput.focus();
        renderSearchDrop();
    });

    /* 与原 #searchInput 双向同步（例如点热词榜卡片时把词映回顶栏搜索框） */
    const legacySearchInput = /** @type {HTMLInputElement|null} */ (byId('searchInput'));
    if (legacySearchInput && globalSearchInput) {
        const syncLegacyToGlobal = () => {
            if (document.activeElement === globalSearchInput) return;
            if (globalSearchInput.value !== legacySearchInput.value) {
                globalSearchInput.value = legacySearchInput.value;
                syncSearchClearBtn();
            }
        };
        legacySearchInput.addEventListener('input', syncLegacyToGlobal);
        byId('searchOverlay')?.addEventListener('click', (e) => {
            const target = /** @type {HTMLElement|null} */ (e.target instanceof Element ? e.target : null);
            if (!target || !target.closest('#searchHistory .history-chip, #searchHistory .suggest-item')) return;
            setTimeout(syncLegacyToGlobal, 40);
        });
    }

    /* ==================== 8. 同步壳层文案 / 侧栏选中态 / 后退前进 / 记忆位置 ==================== */
    /** @type {boolean|null} */
    let lastRailTooltipsSuppressed = null;

    function syncRailTooltips(inHub, force = false) {
        const suppressed = Boolean(inHub);
        if (!force && lastRailTooltipsSuppressed === suppressed) return;
        lastRailTooltipsSuppressed = suppressed;
        rail.querySelectorAll('.aria-ws-rail-item').forEach((btn) => {
            const lbl = btn.querySelector('.aria-ws-rail-lbl');
            const z = lbl ? lbl.getAttribute('data-ws-zh') : null;
            if (!lbl || !z) return;
            if (suppressed) {
                /* 侧栏展开后已显示完整文字标签，移除 tooltip 避免悬停黑气泡遮挡文字 */
                if (btn.hasAttribute('data-tooltip')) btn.removeAttribute('data-tooltip');
                if (btn.hasAttribute('title')) btn.removeAttribute('title');
            } else {
                const t = tx(z);
                if (btn.getAttribute('data-tooltip') !== t) btn.setAttribute('data-tooltip', t);
                if (btn.getAttribute('title') !== t) btn.setAttribute('title', t);
            }
        });
    }

    function syncShellText() {
        const backBtn = byId('ariaTbBackBtn');
        const fwdBtn = byId('ariaTbFwdBtn');
        if (backBtn) { backBtn.title = tx('后退'); backBtn.setAttribute('aria-label', tx('后退')); }
        if (fwdBtn) { fwdBtn.title = tx('前进'); fwdBtn.setAttribute('aria-label', tx('前进')); }
        if (globalSearchInput) {
            globalSearchInput.placeholder = tx('搜索歌曲、歌手…');
            globalSearchInput.setAttribute('aria-label', tx('搜索'));
        }
        rail.querySelectorAll('.aria-ws-rail-gtitle-txt').forEach((el) => {
            const z = el.getAttribute('data-ws-gtitle');
            if (z) el.textContent = tx(z);
        });
        rail.querySelectorAll('.aria-ws-rail-item').forEach((btn) => {
            const lbl = btn.querySelector('.aria-ws-rail-lbl');
            const z = lbl ? lbl.getAttribute('data-ws-zh') : null;
            if (lbl && z) lbl.textContent = tx(z);
        });
        syncRailTooltips(router.snapshot().inHub || railPeeking, true);
        document.querySelectorAll('.aria-ws-injected-title').forEach((el) => {
            const z = el.getAttribute('data-ws-zh');
            if (z) el.textContent = tx(z);
        });
        const moreBtn = byId('ariaStageMoreBtn');
        if (moreBtn) {
            moreBtn.setAttribute('data-tooltip', tx('更多舞台控制'));
            moreBtn.setAttribute('aria-label', tx('更多舞台控制'));
        }
    }

    let railIndicatorInitDone = false;
    let railIndLastY = -1;
    let railIndLastH = -1;
    let railIndLastVis = false;
    let railIndRafId = 0;

    function _applyRailIndicatorNow(animateOpt) {
        const scrollEl = byId('ariaWsRailScroll');
        const indEl = byId('ariaWsRailIndicator');
        if (!scrollEl || !indEl) return;
        if (window.innerWidth <= 820) {
            if (railIndLastVis) {
                railIndLastVis = false;
                scrollEl.classList.remove('has-indicator');
                indEl.classList.remove('is-visible');
            }
            return;
        }
        const activeBtn = /** @type {HTMLElement|null} */ (scrollEl.querySelector('.aria-ws-rail-item[data-ws-route].active'));
        if (!activeBtn) {
            if (railIndLastVis) {
                railIndLastVis = false;
                scrollEl.classList.remove('has-indicator');
                indEl.classList.remove('is-visible');
            }
            return;
        }
        const sr = scrollEl.getBoundingClientRect();
        const br = activeBtn.getBoundingClientRect();
        if (br.height <= 0) return;
        const y = Math.round(br.top - sr.top + scrollEl.scrollTop);
        const h = Math.round(br.height);
        if (railIndLastVis && railIndLastY === y && railIndLastH === h) return;
        railIndLastY = y;
        railIndLastH = h;
        railIndLastVis = true;
        const animate = animateOpt !== false && railIndicatorInitDone;
        if (!animate) {
            indEl.classList.add('is-no-anim');
            indEl.style.height = `${h}px`;
            indEl.style.transform = `translate3d(0, ${y}px, 0)`;
            scrollEl.classList.add('has-indicator');
            indEl.classList.add('is-visible');
            window.requestAnimationFrame(() => indEl.classList.remove('is-no-anim'));
            railIndicatorInitDone = true;
        } else {
            scrollEl.classList.add('has-indicator');
            indEl.style.height = `${h}px`;
            indEl.style.transform = `translate3d(0, ${y}px, 0)`;
            indEl.classList.add('is-visible');
        }
    }

    /** @param {{ animate?: boolean }} [opts] */
    function syncRailIndicator(opts = {}) {
        /* ★ 合并至下一帧 rAF 测量导轨激活条：消灭每次切标签页点击事件内的同步强制回流 */
        const wantAnim = opts.animate !== false;
        if (railIndRafId) window.cancelAnimationFrame(railIndRafId);
        railIndRafId = window.requestAnimationFrame(() => {
            railIndRafId = 0;
            _applyRailIndicatorNow(wantAnim);
        });
    }

    const SEG_SPECS = [
        { hostSel: '#rankingsOverlay .rank-source-toggle', paneId: 'rankList' },
        { hostSel: '#hotPlaylistsOverlay .hp-source-toggle', paneId: 'hpBody' },
        { hostSel: '#modMarketplaceOverlay .mm-tab-toggle', paneId: 'mmBody' },
        { hostSel: '#searchOverlay .source-toggle', paneId: 'searchResults' },
        { hostSel: '#audioRecognizeOverlay .source-toggle', paneId: '' },
        { hostSel: '#artistOverlay .artist-tabs', paneId: 'artistList' },
    ];
    /** @type {WeakMap<Element, { left: number, top: number, width: number, height: number }>} */
    const segThumbCache = new WeakMap();

    /** @param {HTMLElement} host @param {{ animate?: boolean, paneId?: string }} [opts] */
    function syncSegmentedHost(host, opts = {}) {
        if (!host) return;
        const activeBtn = /** @type {HTMLElement|null} */ (host.querySelector('.source-btn.active, .artist-tab.active'));
        let thumb = /** @type {HTMLElement|null} */ (host.querySelector(':scope > .aria-seg-thumb'));
        let newlyMounted = false;
        if (!thumb) {
            thumb = document.createElement('span');
            thumb.className = 'aria-seg-thumb';
            thumb.setAttribute('aria-hidden', 'true');
            host.insertBefore(thumb, host.firstChild);
            newlyMounted = true;
        }
        if (!activeBtn || activeBtn.offsetWidth <= 0) {
            thumb.classList.remove('is-visible');
            return;
        }
        const nextRect = {
            left: activeBtn.offsetLeft,
            top: activeBtn.offsetTop,
            width: activeBtn.offsetWidth,
            height: activeBtn.offsetHeight,
        };
        const prevRect = segThumbCache.get(host);
        const tabKey = activeBtn.getAttribute('data-rsrc')
            || activeBtn.getAttribute('data-daily')
            || activeBtn.getAttribute('data-hpsrc')
            || activeBtn.getAttribute('data-source')
            || activeBtn.getAttribute('data-atab')
            || (activeBtn.textContent || '').trim();
        const keyChanged = Boolean(host.dataset.wsSegKey && tabKey && host.dataset.wsSegKey !== tabKey);
        host.dataset.wsSegKey = tabKey;

        if (!newlyMounted && !keyChanged && prevRect && thumb.classList.contains('is-visible')
            && prevRect.left === nextRect.left && prevRect.top === nextRect.top
            && prevRect.width === nextRect.width && prevRect.height === nextRect.height) {
            return;
        }

        const commitThumb = (r) => {
            thumb.style.width = `${r.width}px`;
            thumb.style.height = `${r.height}px`;
            thumb.style.transform = `translate3d(${r.left}px, ${r.top}px, 0)`;
        };

        const animate = opts.animate !== false && Boolean(prevRect);
        if (animate && newlyMounted && prevRect) {
            thumb.classList.add('is-no-anim');
            commitThumb(prevRect);
            host.classList.add('aria-seg-ready');
            thumb.classList.add('is-visible');
            window.requestAnimationFrame(() => {
                thumb.classList.remove('is-no-anim');
                commitThumb(nextRect);
            });
        } else if (!animate || !prevRect) {
            thumb.classList.add('is-no-anim');
            commitThumb(nextRect);
            host.classList.add('aria-seg-ready');
            thumb.classList.add('is-visible');
            window.requestAnimationFrame(() => thumb.classList.remove('is-no-anim'));
        } else {
            host.classList.add('aria-seg-ready');
            commitThumb(nextRect);
            thumb.classList.add('is-visible');
        }
        segThumbCache.set(host, nextRect);
        if (keyChanged && opts.paneId) {
            replayPaneEnter(byId(opts.paneId));
        }
    }

    /** @param {string} overlayId @param {{ animate?: boolean }} [opts] */
    function syncSegmentedHostsInOverlay(overlayId, opts = {}) {
        const prefix = overlayId ? `#${overlayId} ` : '';
        for (const spec of SEG_SPECS) {
            if (prefix && !spec.hostSel.startsWith(prefix)) continue;
            const host = /** @type {HTMLElement|null} */ (document.querySelector(spec.hostSel));
            if (host) syncSegmentedHost(host, { animate: opts.animate, paneId: spec.paneId });
        }
    }

    /** @param {{ animate?: boolean }} [opts] */
    function syncAllSegmentedHosts(opts = {}) {
        for (const spec of SEG_SPECS) {
            const host = /** @type {HTMLElement|null} */ (document.querySelector(spec.hostSel));
            if (host) syncSegmentedHost(host, { animate: opts.animate, paneId: spec.paneId });
        }
    }

    function mountSegmentedTabController() {
        for (const spec of SEG_SPECS) {
            const host = /** @type {HTMLElement|null} */ (document.querySelector(spec.hostSel));
            if (!host || host.dataset.wsSegObserved) continue;
            host.dataset.wsSegObserved = '1';
            syncSegmentedHost(host, { animate: false });
            try {
                const segObs = new MutationObserver((muts) => {
                    const realChange = muts.some((m) => {
                        if (m.type === 'attributes') {
                            const t = /** @type {HTMLElement} */ (m.target);
                            return Boolean(t && t !== host && !t.classList.contains('aria-seg-thumb'));
                        }
                        for (const n of [...m.addedNodes, ...m.removedNodes]) {
                            const el = /** @type {HTMLElement} */ (n);
                            if (el && el.nodeType === 1 && !el.classList?.contains('aria-seg-thumb')) return true;
                        }
                        return false;
                    });
                    if (!realChange) return;
                    requestAnimationFrame(() => syncSegmentedHost(host, { animate: true, paneId: spec.paneId }));
                });
                segObs.observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
            } catch (e) { logCatch(TAG, e); }
        }
    }

    function renderSubbar(snap) {
        /* 更新顶栏 ← → 按钮可用态 */
        const backBtn = /** @type {HTMLButtonElement|null} */ (byId('ariaTbBackBtn'));
        const fwdBtn = /** @type {HTMLButtonElement|null} */ (byId('ariaTbFwdBtn'));
        if (backBtn) backBtn.disabled = !snap.canGoBack;
        if (fwdBtn) fwdBtn.disabled = !snap.canGoForward;

        /* 同步左侧常驻导航导轨选中态（永远与当前页面一一对应） */
        syncRailTooltips(snap.inHub || railPeeking);
        const activeKey = snap.activeKey || 'stage';
        rail.querySelectorAll('.aria-ws-rail-item[data-ws-route]').forEach((btn) => {
            const r = btn.getAttribute('data-ws-route');
            const active = r === activeKey;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-current', active ? 'page' : 'false');
        });
        if (!railIndicatorRaf) {
            railIndicatorRaf = window.requestAnimationFrame(() => {
                railIndicatorRaf = 0;
                syncRailIndicator({ animate: true });
            });
        }

        /* 深钻子页（歌手页）在右侧顶部展示面包屑返回条 */
        const left = byId('ariaWsSubbarLeft');
        if (!left) return;
        const curMeta = snap.route ? ROUTE_META[snap.route] : null;
        const isSub = Boolean(snap.inHub && curMeta && curMeta.isSubpage);
        document.body.classList.toggle('aria-hub-subpage', isSub);
        if (!isSub) {
            left.innerHTML = '';
            return;
        }
        const backLbl = snap.prev ? tx(snap.prev.label) : tx('发现');
        let pageTitle = tx(curMeta.label);
        if (snap.route === 'artist') {
            const artTitle = byId('artistPageTitle');
            if (artTitle && artTitle.textContent && artTitle.textContent.trim()) {
                pageTitle = artTitle.textContent.trim();
            }
        }
        left.innerHTML = `
            <div class="aria-ws-subpage-crumb">
                <button type="button" class="aria-ws-back-btn" id="ariaWsSubBackBtn">${ICON_BACK}<span>${esc(tx('返回'))}「${esc(backLbl)}」</span></button>
                <span class="aria-ws-subpage-title">${esc(pageTitle)}</span>
            </div>
        `;
        byId('ariaWsSubBackBtn')?.addEventListener('click', () => goBack());
    }

    router.subscribe((snap) => {
        const prevInHub = lastInHub;
        lastInHub = Boolean(snap.inHub);
        document.body.classList.toggle('aria-hub-open', snap.inHub);
        if (snap.inHub) {
            clearRailClosing();
            document.body.classList.remove('aria-rail-idle');
            if (railIdleTimer) clearTimeout(railIdleTimer);
            if (railPeekTimer) { clearTimeout(railPeekTimer); railPeekTimer = 0; }
            setRailPeek(false);
            closeStageMenu();
        } else {
            if (railPeekTimer) { clearTimeout(railPeekTimer); railPeekTimer = 0; }
            if (railHovered) suppressPeekUntilLeave = true;
            const wasPeeking = railPeeking;
            setRailPeek(false);
            if (prevInHub && !wasPeeking && window.innerWidth > 820) {
                startRailClosing();
            }
            wakeStageRail();
        }
        renderSubbar(snap);

        /* 记忆「上次关闭时所在位置」 */
        const persistKey = snap.activeKey || 'stage';
        if (PERSISTABLE_ROUTES.includes(persistKey)) {
            try { localStorage.setItem(LAST_ROUTE_KEY, persistKey); } catch (e) { logCatch(TAG, e); }
        }

        /* 景深休眠：切进发现/曲库玻璃层时暂停底层重型 GPU 视觉循环，回舞台即刻恢复 */
        try { setStageOccluded(snap.inHub); } catch (e) { logCatch(TAG, e); }
        if (snap.inHub) {
            syncBottomBarNowPlaying();
        }
    });

    /* ==================== 9. 事件绑定（标题栏 ← → / 左导轨 / 底栏 / 鼠标侧键 / 快捷键） ==================== */
    byId('ariaTbBackBtn')?.addEventListener('click', () => goBack());
    byId('ariaTbFwdBtn')?.addEventListener('click', () => goForward());

    rail.querySelectorAll('.aria-ws-rail-item[data-ws-route]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const r = btn.getAttribute('data-ws-route');
            if (!r) return;
            navigateTo(r);
        });
        const warmThisRoute = (reason) => {
            const r = btn.getAttribute('data-ws-route');
            if (!r || r === 'stage') return;
            if (reason === 'pointerdown') {
                const m = ROUTE_META[r];
                if (m && m.overlayId) markOverlayWarm(m.overlayId);
            }
            if (r !== 'settings') prewarmRoute(r, { reason, priority: true });
        };
        btn.addEventListener('pointerdown', () => warmThisRoute('pointerdown'), { passive: true });
        btn.addEventListener('pointerenter', () => warmThisRoute('hover'), { passive: true });
        btn.addEventListener('focus', () => warmThisRoute('hover'), { passive: true });
    });

    scheduleIdleHubPrewarm();

    /* 底栏点击左侧封面/歌名回舞台（唯一除侧栏「正在播放」外的回舞台方式） */
    byId('ariaWsNowLeft')?.addEventListener('click', (e) => {
        if (e.target && /** @type {HTMLElement} */ (e.target).closest?.('#ariaWsNowArtist')) return;
        navigateTo('stage');
    });
    byId('ariaWsNowArtist')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const artistName = (byId('ariaWsNowArtist')?.textContent || '').trim();
        if (!artistName || artistName === '--') return;
        captureCurrentScroll();
        if (typeof Aria !== 'undefined' && typeof Aria.openArtist === 'function') {
            const cur = window.currentSongData || {};
            const firstArtist = Array.isArray(cur.artists) && cur.artists[0] ? cur.artists[0] : null;
            Aria.openArtist({
                name: (firstArtist && firstArtist.name) || artistName,
                artistId: (firstArtist && firstArtist.id) || cur.artistId || '',
                artistMid: (firstArtist && firstArtist.mid) || cur.artistMid || '',
                source: cur.source || '',
            });
        }
    });

    byId('ariaWsFavBtn')?.addEventListener('click', () => {
        if (typeof Aria !== 'undefined' && typeof Aria.toggleFavorite === 'function') Aria.toggleFavorite();
        else byId('favoriteBtn')?.click();
    });
    byId('ariaWsPrevBtn')?.addEventListener('click', () => byId('prevBtn')?.click());
    byId('ariaWsPlayBtn')?.addEventListener('click', () => byId('playBtn')?.click());
    byId('ariaWsNextBtn')?.addEventListener('click', () => byId('nextBtn')?.click());
    byId('ariaWsQueueBtn')?.addEventListener('click', () => byId('playlistManagerToggle')?.click());
    byId('ariaWsStageBtn')?.addEventListener('click', () => navigateTo('stage'));
    byId('ariaWsVolBtn')?.addEventListener('click', () => {
        byId('volumeIcon')?.click();
        setTimeout(syncBottomBarVolume, 20);
    });
    const applyWsVolume = (nextVal, showOsd = false) => {
        const val = Math.max(0, Math.min(100, Math.round(nextVal)));
        if (typeof globalThis.updateVolume === 'function') {
            globalThis.updateVolume(val);
        } else {
            state.volume = val;
            if (audio) {
                audio.muted = val === 0;
                audio.volume = volumePercentToGain(val);
            }
            const vb = byId('volumeBar');
            if (vb) vb.style.width = `${val}%`;
        }
        syncBottomBarVolume();
        if (showOsd && typeof globalThis.showVolume === 'function') {
            globalThis.showVolume(val);
        }
    };
    byId('ariaWsVolSlider')?.addEventListener('input', (e) => {
        applyWsVolume(Number(/** @type {HTMLInputElement} */ (e.target).value) || 0, true);
    });
    /* 底栏音量区支持鼠标滚轮顺滑微调（±5%），并显示实时音量百分比 OSD */
    const wsVolWrap = byId('ariaWsVolSlider')?.closest('.aria-ws-vol-wrap') || byId('ariaWsVolSlider')?.parentElement;
    wsVolWrap?.addEventListener('wheel', (e) => {
        e.preventDefault();
        const slider = /** @type {HTMLInputElement|null} */ (byId('ariaWsVolSlider'));
        const cur = slider ? (Number(slider.value) || 0) : (typeof volume === 'number' ? volume : 80);
        const step = e.deltaY < 0 ? 5 : -5;
        applyWsVolume(cur + step, true);
    }, { passive: false });
    {
        const progTrack = byId('ariaWsProgTrack');
        if (progTrack) {
            const scrubRow = progTrack.closest('.aria-ws-scrubber-row');
            const fillEl = byId('ariaWsProgFill');
            const curTimeEl = byId('ariaWsTimeCur');
            /* 悬停/拖拽时间与歌词预览浮签：精准预判跳转落点且拖动全程缓存轨道几何，零每像素回流 */
            let progTip = progTrack.querySelector('.aria-ws-prog-tip');
            let progTipTime = progTip?.querySelector('.aria-ws-prog-tip-time') || null;
            let progTipLyric = progTip?.querySelector('.aria-ws-prog-tip-lyric') || null;
            if (!progTip) {
                progTip = document.createElement('span');
                progTip.className = 'aria-ws-prog-tip';
                progTip.setAttribute('aria-hidden', 'true');
                progTipTime = document.createElement('span');
                progTipTime.className = 'aria-ws-prog-tip-time';
                progTipLyric = document.createElement('span');
                progTipLyric.className = 'aria-ws-prog-tip-lyric';
                progTip.appendChild(progTipTime);
                progTip.appendChild(progTipLyric);
                progTrack.appendChild(progTip);
            }
            let scrubbing = false;
            let pendingSeekSec = null;
            /** @type {DOMRect|null} */
            let cachedTrackRect = null;
            const showTipAt = (clientX, rect) => {
                if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) {
                    progTip.classList.remove('visible');
                    return null;
                }
                const w = Math.max(1, rect.width);
                const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / w));
                const sec = ratio * audio.duration;
                const txt = formatBottomTime(sec);
                const lyrPool = Array.isArray(/** @type {any} */ (globalThis).lyrics) ? /** @type {any} */ (globalThis).lyrics : null;
                const snippet = findLyricSnippetAtMs(lyrPool, sec * 1000, 20);
                if (progTipTime) {
                    if (progTipTime.textContent !== txt) progTipTime.textContent = txt;
                } else if (progTip.textContent !== txt) {
                    progTip.textContent = txt;
                }
                if (progTipLyric) {
                    if (progTipLyric.textContent !== snippet) progTipLyric.textContent = snippet;
                    progTip.classList.toggle('has-lyric', Boolean(snippet));
                }
                const edgePad = snippet ? 16 : 4;
                const clampedPct = Math.max(edgePad, Math.min(100 - edgePad, ratio * 100));
                progTip.style.left = `${clampedPct.toFixed(2)}%`;
                progTip.classList.add('visible');
                return { ratio, sec };
            };
            const previewSeekClientX = (clientX) => {
                const rect = cachedTrackRect || progTrack.getBoundingClientRect();
                const hit = showTipAt(clientX, rect);
                if (!hit) return;
                pendingSeekSec = hit.sec;
                if (fillEl) fillEl.style.width = `${(hit.ratio * 100).toFixed(2)}%`;
                const txt = formatBottomTime(pendingSeekSec);
                if (curTimeEl && curTimeEl.textContent !== txt) curTimeEl.textContent = txt;
            };
            progTrack.addEventListener('pointerenter', () => {
                cachedTrackRect = progTrack.getBoundingClientRect();
            }, { passive: true });
            progTrack.addEventListener('pointerleave', () => {
                if (!scrubbing) {
                    cachedTrackRect = null;
                    progTip.classList.remove('visible');
                }
            }, { passive: true });
            progTrack.addEventListener('pointerdown', (e) => {
                if (e.button !== 0) return;
                scrubbing = true;
                cachedTrackRect = progTrack.getBoundingClientRect();
                Aria.__draggingProgress = true;
                scrubRow?.classList.add('is-scrubbing');
                try { progTrack.setPointerCapture(e.pointerId); } catch (_err) { /* ignore */ }
                previewSeekClientX(e.clientX);
            });
            progTrack.addEventListener('pointermove', (e) => {
                if (scrubbing) {
                    previewSeekClientX(e.clientX);
                } else {
                    const rect = cachedTrackRect || (cachedTrackRect = progTrack.getBoundingClientRect());
                    showTipAt(e.clientX, rect);
                }
            }, { passive: true });
            const endScrub = (commit) => {
                if (!scrubbing) return;
                scrubbing = false;
                cachedTrackRect = null;
                Aria.__draggingProgress = false;
                scrubRow?.classList.remove('is-scrubbing');
                progTip.classList.remove('visible');
                const target = pendingSeekSec;
                pendingSeekSec = null;
                if (commit && target !== null && audio && Number.isFinite(audio.duration) && audio.duration > 0) {
                    audio.currentTime = Math.max(0, Math.min(audio.duration, target));
                }
                syncBottomBarProgress();
            };
            progTrack.addEventListener('pointerup', () => endScrub(true));
            progTrack.addEventListener('pointercancel', () => endScrub(false));
        }
    }

    /* 点击外部关闭搜索下拉与「⋯」菜单（绝不误触关闭当前页面！） */
    document.addEventListener('mousedown', (e) => {
        const target = /** @type {HTMLElement|null} */ (e.target);
        if (dropOpen && globalSearchWrap && target && !globalSearchWrap.contains(target) && !(globalSearchDrop && globalSearchDrop.contains(target))) {
            closeSearchDrop();
        }
        if (stageMenuOpen && target && !stageMenu.contains(target) && !target.closest?.('#ariaStageMoreBtn')) {
            closeStageMenu();
        }
    });

    let resizeRaf = 0;
    window.addEventListener('resize', () => {
        if (resizeRaf) return;
        resizeRaf = window.requestAnimationFrame(() => {
            resizeRaf = 0;
            if (dropOpen) positionSearchDrop();
            if (window.innerWidth <= 820 && railPeeking) setRailPeek(false);
            syncRailIndicator({ animate: false });
            syncAllSegmentedHosts({ animate: false });
        });
    }, { passive: true });

    /* 桌面鼠标侧键（后退 / 前进） */
    window.addEventListener('mouseup', (e) => {
        if (e.button === 3) { e.preventDefault(); goBack(); }
        else if (e.button === 4) { e.preventDefault(); goForward(); }
    });

    const nowCoverEl = /** @type {HTMLImageElement|null} */ (byId('ariaWsNowCover'));
    if (nowCoverEl) {
        nowCoverEl.addEventListener('error', () => {
            if (nowCoverEl.src !== DEFAULT_COVER_SVG) nowCoverEl.src = DEFAULT_COVER_SVG;
        });
    }

    /* ==================== 10. 底部迷你条实时同步 ==================== */
    function readCurrentLyricText() {
        try {
            const list = typeof lyrics !== 'undefined' && Array.isArray(lyrics) ? lyrics : [];
            const idx = typeof activeLineIndex === 'number' ? activeLineIndex : -1;
            if (idx >= 0 && list[idx]) {
                const line = list[idx];
                const txt = (line.text || line.original || '').trim();
                if (txt) return txt;
            }
            if (list.length > 0 && list[0] && (list[0].text || list[0].original)) {
                return String(list[0].text || list[0].original).trim();
            }
        } catch (e) { logCatch(TAG, e); }
        return tx('纯音乐 / 暂无歌词');
    }

    function formatBottomTime(sec) {
        if (!Number.isFinite(sec) || sec < 0) return '00:00';
        const total = Math.floor(sec);
        const m = Math.floor(total / 60);
        const s = total % 60;
        return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }

    const wsProgFillEl = byId('ariaWsProgFill');
    const wsTimeCurEl = byId('ariaWsTimeCur');
    const wsTimeDurEl = byId('ariaWsTimeDur');
    const wsNowLyricEl = byId('ariaWsNowLyric');
    let lastWsPct = '';
    let lastWsCurStr = '';
    let lastWsDurStr = '';
    let lastWsMuted = null;

    function syncBottomBarProgress() {
        if (Aria.__draggingProgress) return;
        const fill = wsProgFillEl || byId('ariaWsProgFill');
        const curEl = wsTimeCurEl || byId('ariaWsTimeCur');
        const durEl = wsTimeDurEl || byId('ariaWsTimeDur');
        if (!audio) return;
        const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
        const cur = Number.isFinite(audio.currentTime) && audio.currentTime > 0 ? audio.currentTime : 0;
        const pctStr = `${(dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0).toFixed(2)}%`;
        if (fill && pctStr !== lastWsPct) {
            lastWsPct = pctStr;
            fill.style.width = pctStr;
        }
        const curStr = formatBottomTime(cur);
        if (curEl && curStr !== lastWsCurStr) {
            lastWsCurStr = curStr;
            curEl.textContent = curStr;
        }
        const durStr = dur > 0 ? formatBottomTime(dur) : '00:00';
        if (durEl && durStr !== lastWsDurStr) {
            lastWsDurStr = durStr;
            durEl.textContent = durStr;
        }
    }

    function syncBottomBarVolume() {
        const slider = /** @type {HTMLInputElement|null} */ (byId('ariaWsVolSlider'));
        const btn = byId('ariaWsVolBtn');
        const globalVol = (typeof volume === 'number' && Number.isFinite(volume))
            ? Math.max(0, Math.min(100, Math.round(volume)))
            : (audio ? Math.round((audio.muted ? 0 : audio.volume) * 100) : 80);
        const muted = audio ? (audio.muted || globalVol <= 0) : (globalVol <= 0);
        const pct = muted ? 0 : globalVol;
        if (slider) {
            if (document.activeElement !== slider) slider.value = String(pct);
            slider.style.setProperty('--vol-pct', `${pct}%`);
        }
        if (btn && lastWsMuted !== muted) {
            lastWsMuted = muted;
            btn.innerHTML = muted ? ICON_VOL_MUTE : ICON_VOL;
        }
    }
    Aria.__syncBottomBarVolume = syncBottomBarVolume;

    function syncBottomBarNowPlaying() {
        const song = (typeof window !== 'undefined' && window.currentSongData) || null;
        const titleEl = byId('ariaWsNowTitle');
        const artistEl = byId('ariaWsNowArtist');
        const coverEl = /** @type {HTMLImageElement|null} */ (byId('ariaWsNowCover'));
        const lyricEl = byId('ariaWsNowLyric');
        const playBtn = byId('ariaWsPlayBtn');

        const title = (song && (song.title || song.name)) || (byId('songTitle')?.textContent || '').trim() || '--';
        const artist = (song && (song.artist || song.singer)) || (byId('songArtist')?.textContent || '').trim() || '--';
        const songCoverEl = /** @type {HTMLImageElement|null} */ (byId('songCover'));
        const domCoverAttr = songCoverEl ? (songCoverEl.getAttribute('src') || '').trim() : '';
        const coverSrc = (song && song.cover) || domCoverAttr || DEFAULT_COVER_SVG;

        if (titleEl && titleEl.textContent !== title) titleEl.textContent = title;
        if (artistEl && artistEl.textContent !== artist) artistEl.textContent = artist;
        if (coverEl && coverEl.src !== coverSrc) coverEl.src = coverSrc;

        const lyricStr = readCurrentLyricText();
        if (lyricEl && lyricEl.textContent !== lyricStr) lyricEl.textContent = lyricStr;

        const playing = !!(audio && !audio.paused);
        document.body.classList.toggle('aria-ws-playing', playing);
        if (playBtn && playBtn.dataset.playing !== String(playing)) {
            playBtn.dataset.playing = String(playing);
            const iconSlot = byId('ariaWsPlayIcon');
            if (iconSlot) iconSlot.innerHTML = playing ? ICON_PAUSE : ICON_PLAY;
            else playBtn.innerHTML = playing ? ICON_PAUSE : ICON_PLAY;
        }

        syncBottomBarProgress();
        syncBottomBarVolume();
        if (typeof Aria !== 'undefined' && typeof Aria.updateFavoriteBtn === 'function') {
            Aria.updateFavoriteBtn();
        }
    }

    /* 走 dualDeck 常驻监听：Automix 交叉淡入或切换 WASAPI 原生输出后底栏进度与播控仍实时同步 */
    registerAudioListener('timeupdate', () => {
        if (!document.body.classList.contains('aria-hub-open')) return;
        syncBottomBarProgress();
        const lyricEl = wsNowLyricEl || byId('ariaWsNowLyric');
        const lyricStr = readCurrentLyricText();
        if (lyricEl && lyricEl.textContent !== lyricStr) lyricEl.textContent = lyricStr;
    });
    registerAudioListener('play', syncBottomBarNowPlaying);
    registerAudioListener('pause', syncBottomBarNowPlaying);
    registerAudioListener('loadedmetadata', syncBottomBarNowPlaying);
    registerAudioListener('volumechange', syncBottomBarVolume);

    try {
        const metaObs = new MutationObserver(() => {
            if (router.snapshot().inHub) syncBottomBarNowPlaying();
        });
        const st = byId('songTitle');
        const sa = byId('songArtist');
        const sc = byId('songCover');
        if (st) metaObs.observe(st, { childList: true, characterData: true, subtree: true });
        if (sa) metaObs.observe(sa, { childList: true, characterData: true, subtree: true });
        if (sc) metaObs.observe(sc, { attributes: true, attributeFilter: ['src'] });
    } catch (e) { logCatch(TAG, e); }

    /* ==================== 11. 观察 9 大既有内容浮层：任意入口触发均同步进统一历史 ==================== */
    function hasBlockingModalOpen() {
        return SUPPRESS_OVERLAY_IDS.some((id) => {
            const el = byId(id);
            if (!el) return false;
            if (id === 'ariaOobeOverlay') return el.style.display !== 'none';
            if (id === 'welcomeOverlay' || id === 'performanceDialog') {
                return !el.classList.contains('hidden') && el.style.display !== 'none';
            }
            return el.classList.contains('visible');
        });
    }

    function syncSuppressedNav() {
        const blocked = hasBlockingModalOpen();
        document.body.classList.toggle('aria-ws-nav-suppressed', blocked);
        if (blocked) {
            if (railPeekTimer) { clearTimeout(railPeekTimer); railPeekTimer = 0; }
            setRailPeek(false);
            clearRailClosing();
        }
        if (!blocked && !initialRouteRestored) {
            setTimeout(restoreLastRouteIfClean, 80);
        }
    }

    function handleOverlayClassChange(id) {
        if (applyingRoute) return;
        const visible = isOverlayVisible(id);
        if (visible) {
            captureCurrentScroll();
            const route = routeForOverlay(id, { isDaily: detectRankingsIsDaily() });
            if (!route) return;
            const dir = resolveNavDirection(lastRenderedRoute, route);
            lastRenderedRoute = route;
            applyingRoute = true;
            try {
                closeOtherHubOverlays(id, dir);
                replayPageEnter(id, dir);
                requestAnimationFrame(() => syncAllSegmentedHosts({ animate: false }));
                lastScrollTargetOverlayId = id;
                router.navigate(route);
            } finally {
                setTimeout(() => { applyingRoute = false; }, 60);
            }
        } else {
            const anyLeft = HUB_OVERLAY_IDS.some((oid) => isOverlayVisible(oid));
            if (!anyLeft && router.snapshot().inHub) {
                lastRenderedRoute = 'stage';
                router.toStage();
            }
        }
    }

    try {
        const ovObs = new MutationObserver((muts) => {
            const touched = new Set();
            for (const m of muts) {
                const el = /** @type {HTMLElement} */ (m.target);
                if (el && el.id) touched.add(el.id);
            }
            for (const id of touched) {
                if (HUB_OVERLAY_IDS.includes(id)) handleOverlayClassChange(id);
                if (SUPPRESS_OVERLAY_IDS.includes(id)) syncSuppressedNav();
            }
        });
        const attachOverlayObservers = () => {
            for (const id of [...HUB_OVERLAY_IDS, ...SUPPRESS_OVERLAY_IDS]) {
                const el = byId(id);
                if (el && !el.dataset.wsObserved) {
                    el.dataset.wsObserved = '1';
                    ovObs.observe(el, { attributes: true, attributeFilter: ['class', 'style'] });
                }
            }
        };
        attachOverlayObservers();
        const trackedBodyIds = new Set([...HUB_OVERLAY_IDS, ...SUPPRESS_OVERLAY_IDS]);
        let bodyMutRaf = 0;
        new MutationObserver((muts) => {
            let relevant = false;
            for (const m of muts) {
                for (const node of m.addedNodes) {
                    if (node instanceof HTMLElement && (trackedBodyIds.has(node.id) || node.classList.contains('aria-dialog-overlay') || node.classList.contains('search-overlay'))) {
                        relevant = true;
                        break;
                    }
                }
                if (relevant) break;
                for (const node of m.removedNodes) {
                    if (node instanceof HTMLElement && (trackedBodyIds.has(node.id) || node.classList.contains('aria-dialog-overlay'))) {
                        relevant = true;
                        break;
                    }
                }
                if (relevant) break;
            }
            if (!relevant || bodyMutRaf) return;
            bodyMutRaf = window.requestAnimationFrame(() => {
                bodyMutRaf = 0;
                attachOverlayObservers();
                mountSegmentedTabController();
                syncSuppressedNav();
            });
        }).observe(document.body, { childList: true });
        setTimeout(() => { attachOverlayObservers(); mountSegmentedTabController(); syncSuppressedNav(); mountStageOverflowButton(); syncRailIndicator({ animate: false }); }, 600);
        setTimeout(() => { attachOverlayObservers(); mountSegmentedTabController(); syncSuppressedNav(); mountStageOverflowButton(); syncRailIndicator({ animate: false }); }, 2200);

        const artTitle = byId('artistPageTitle');
        if (artTitle) {
            new MutationObserver(() => {
                const snap = router.snapshot();
                if (snap.inHub && snap.route === 'artist') renderSubbar(snap);
            }).observe(artTitle, { childList: true, characterData: true, subtree: true });
        }
    } catch (e) { logCatch(TAG, e); }

    /* ==================== 12. 全局快捷键（Ctrl+K 聚焦搜索框 / Alt+←→ 历史 / Esc） ==================== */
    window.addEventListener('keydown', (e) => {
        const key = (e.key || '').toLowerCase();
        if ((e.ctrlKey || e.metaKey) && key === 'k') {
            e.preventDefault();
            if (globalSearchInput) {
                globalSearchInput.focus();
                globalSearchInput.select();
                openSearchDrop();
            }
            return;
        }
        if (e.altKey && !e.ctrlKey && !e.metaKey) {
            if (key === 'arrowleft') { e.preventDefault(); e.stopImmediatePropagation(); goBack(); return; }
            if (key === 'arrowright') { e.preventDefault(); e.stopImmediatePropagation(); goForward(); return; }
            if (key === '1') { e.preventDefault(); navigateTo('stage'); return; }
            if (key === '2') { e.preventDefault(); navigateTo('daily'); return; }
            if (key === '3') { e.preventDefault(); navigateTo('playlists'); return; }
            if (key === '4') { e.preventDefault(); navigateTo('favorites'); return; }
            if (key === '5') { e.preventDefault(); navigateTo('search'); return; }
            if (key === '6') { e.preventDefault(); navigateTo('settings'); return; }
        }
        if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.key === '/') {
            const ae = /** @type {HTMLElement|null} */ (document.activeElement);
            const inEditable = Boolean(ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable));
            if (!inEditable && !hasBlockingModalOpen() && overlayDepth() === 0 && globalSearchInput) {
                e.preventDefault();
                e.stopPropagation();
                globalSearchInput.focus();
                globalSearchInput.select();
                openSearchDrop();
                return;
            }
        }
        if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === '?' || (e.shiftKey && e.code === 'Slash'))) {
            const ae = /** @type {HTMLElement|null} */ (document.activeElement);
            const inEditable = Boolean(ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable));
            if (!inEditable) {
                e.preventDefault();
                e.stopPropagation();
                toggleShortcutGuide();
                return;
            }
        }
        if (key === 'escape') {
            /* 1. 由 ui/overlay.js 托管的模态确认/输入弹窗优先自己消费 Escape，不向下穿透 */
            if (overlayDepth() > 0) return;

            /* 2. 顶部浮动菜单 / 弹出气泡（单次 Escape 只收起最顶层） */
            const openCtx = byId('ctxMenu');
            if (openCtx && openCtx.classList.contains('visible')) {
                e.preventDefault();
                e.stopImmediatePropagation();
                openCtx.classList.remove('visible');
                document.querySelectorAll('.ctx-submenu.visible').forEach((n) => n.classList.remove('visible'));
                return;
            }
            const openBottomPop = document.querySelector('#speedSubmenu.open, #volumeSliderPopup.open, #moreSubmenu.open');
            if (openBottomPop) {
                e.preventDefault();
                e.stopImmediatePropagation();
                document.querySelectorAll('#speedSubmenu.open, #volumeSliderPopup.open, #moreSubmenu.open').forEach((n) => n.classList.remove('open'));
                return;
            }
            if (isShortcutGuideOpen()) {
                e.preventDefault();
                e.stopImmediatePropagation();
                closeShortcutGuide();
                return;
            }
            if (stageMenuOpen) {
                e.preventDefault();
                e.stopImmediatePropagation();
                closeStageMenu();
                return;
            }
            if (dropOpen) {
                e.preventDefault();
                e.stopImmediatePropagation();
                closeSearchDrop();
                globalSearchInput?.blur();
                return;
            }

            /* 3. 补齐原先缺失 Escape 闭环的 5 个高频弹层 / 队列抽屉（单层收起且不穿透背景页） */
            const plmPanelEl = byId('plmPanel');
            if (plmPanelEl && plmPanelEl.classList.contains('visible')) {
                const plmInput = /** @type {HTMLInputElement|null} */ (byId('plmFilterInput'));
                /* 队列内筛词框聚焦且有文字时，交由 245 自己的 Escape 先清空筛选词 */
                if (!(plmInput && document.activeElement === plmInput && plmInput.value)) {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    byId('plmClose')?.click();
                }
                return;
            }
            const escClosePairs = [
                ['sleepTimerOverlay', 'stClose'],
                ['viewModeOverlay', 'viewModeClose'],
                ['lyricSourceOverlay', 'lyricSourceClose'],
                ['playSourceOverlay', 'playSourceClose'],
            ];
            for (const [ovId, closeBtnId] of escClosePairs) {
                const ovEl = byId(ovId);
                if (ovEl && ovEl.classList.contains('visible')) {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    const btn = byId(closeBtnId);
                    if (btn) btn.click();
                    else ovEl.classList.remove('visible');
                    return;
                }
            }

            const hasTopModal = overlayDepth() > 0
                || Boolean(document.querySelector('.aria-dialog-overlay, .aria-modal-backdrop.visible, #viewModeOverlay.visible, #colorPickerOverlay.visible, #eqOverlay.visible, #eqPanel.visible, #ariaStemMixerPanel.visible, #ctxMenu.visible, #plmPanel.visible, #vfxRecipeOverlay.visible, #lyricSearchOverlay.visible, #lyricPosterOverlay.visible, #aiModelsOverlay.visible, #aiTestResultOverlay.visible, #lyricSourceOverlay.visible, #playSourceOverlay.visible, #lyricDownloadOverlay.visible, #sleepTimerOverlay.visible, #selfhostQrOverlay.visible, #diagnosticsOverlay.visible, #addToPlaylistOverlay.visible, #importPlaylistOverlay.visible, #createPlaylistModalOverlay.visible, #desktopWidgetsOverlay.visible, #ariaMvExportOverlay.visible, #ariaLyricNotesOverlay.visible, #ariaRoomOverlay.visible'));
            if (router.snapshot().inHub && !hasBlockingModalOpen() && !hasTopModal) {
                e.preventDefault();
                e.stopImmediatePropagation();
                navigateTo('stage');
            }
        }
    }, true);

    window.addEventListener('aria:languagechange', () => {
        syncShellText();
        renderSubbar(router.snapshot());
        syncRailIndicator({ animate: false });
        syncAllSegmentedHosts({ animate: false });
        if (dropOpen) renderSearchDrop();
        if (stageMenuOpen) renderStageMenu();
    });

    /* ==================== 13. 启动恢复上次关闭时所在页面（首跑引导时不打断） ==================== */
    function restoreLastRouteIfClean() {
        if (initialRouteRestored) return;
        try {
            if (hasBlockingModalOpen()) return;
            initialRouteRestored = true;
            if (globalThis.appSettings?.interface?.rememberLastRoute === false) return;
            const saved = localStorage.getItem(LAST_ROUTE_KEY) || '';
            if (!saved || saved === 'stage' || !PERSISTABLE_ROUTES.includes(saved)) return;
            if (HUB_OVERLAY_IDS.some((oid) => isOverlayVisible(oid))) return;
            const snap = router.navigate(saved, { replace: true });
            applyHistorySnap(snap);
        } catch (e) { logCatch(TAG, e); }
    }

    syncShellText();
    syncSuppressedNav();
    syncBottomBarNowPlaying();
    mountSegmentedTabController();
    renderSubbar(router.snapshot());
    requestAnimationFrame(() => {
        syncRailIndicator({ animate: false });
        syncAllSegmentedHosts({ animate: false });
    });
    wakeStageRail();
    setTimeout(restoreLastRouteIfClean, 120);

    Aria.openStageMenu = openStageMenu;
    Aria.closeStageMenu = closeStageMenu;

    Aria.set('workspaceHub', {
        router,
        toStage: () => navigateTo('stage'),
        back: goBack,
        forward: goForward,
        focusSearch() {
            if (globalSearchInput) {
                globalSearchInput.focus();
                globalSearchInput.select();
                openSearchDrop();
            }
        },
        openWorkspace(ws) {
            const s = router.setWorkspace(ws);
            applyHistorySnap(s);
        },
        openRoute(route, opts) {
            navigateTo(route, opts);
        },
    });
}

if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initWorkspaceHub, { once: true });
    } else {
        initWorkspaceHub();
    }
}

export { initWorkspaceHub };
