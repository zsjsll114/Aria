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
    STUDIO_TABS,
    routeForOverlay,
} from '../core/workspaceRouter.js';
import { commands, registerCommandHandlers } from '../core/playback/commands.js';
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
const ICON_PLAY = '<svg viewBox="0 0 32 28" width="22" height="20" fill="currentColor" aria-hidden="true"><path d="M10.345 23.287c.415 0 .763-.15 1.22-.407l12.742-7.404c.838-.481 1.178-.855 1.178-1.46 0-.599-.34-.972-1.178-1.462L11.565 5.158c-.457-.265-.805-.407-1.22-.407-.789 0-1.345.606-1.345 1.57V21.71c0 .971.556 1.577 1.345 1.577z" fill-rule="nonzero"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 32 28" width="22" height="20" fill="currentColor" aria-hidden="true"><path d="M13.293 22.772c.955 0 1.436-.481 1.436-1.436V6.677c0-.98-.481-1.427-1.436-1.427h-2.457c-.954 0-1.436.473-1.436 1.427v14.66c-.008.954.473 1.435 1.436 1.435h2.457zm7.87 0c.954 0 1.427-.481 1.427-1.436V6.677c0-.98-.473-1.427-1.428-1.427h-2.465c-.955 0-1.428.473-1.428 1.427v14.66c0 .954.473 1.435 1.428 1.435h2.465z" fill-rule="nonzero"/></svg>';
const ICON_PREV = '<svg viewBox="0 0 32 28" width="20" height="18" fill="currentColor" style="transform:scaleX(-1)" aria-hidden="true"><path d="M18.14 20.68c.365 0 .672-.107 1.038-.323l8.508-4.997c.623-.365.938-.814.938-1.37 0-.564-.307-.988-.938-1.361l-8.508-4.997c-.366-.216-.68-.324-1.046-.324-.73 0-1.337.556-1.337 1.569v4.773c-.108-.399-.406-.73-.904-1.021L7.382 7.632c-.357-.216-.672-.324-1.037-.324-.73 0-1.345.556-1.345 1.569v10.235c0 1.013.614 1.569 1.345 1.569.365 0 .68-.108 1.037-.324l8.509-4.997c.49-.29.796-.631.904-1.038v4.79c0 1.013.615 1.569 1.345 1.569z" fill-rule="nonzero"/></svg>';
const ICON_NEXT = '<svg viewBox="0 0 32 28" width="20" height="18" fill="currentColor" aria-hidden="true"><path d="M18.14 20.68c.365 0 .672-.107 1.038-.323l8.508-4.997c.623-.365.938-.814.938-1.37 0-.564-.307-.988-.938-1.361l-8.508-4.997c-.366-.216-.68-.324-1.046-.324-.73 0-1.337.556-1.337 1.569v4.773c-.108-.399-.406-.73-.904-1.021L7.382 7.632c-.357-.216-.672-.324-1.037-.324-.73 0-1.345.556-1.345 1.569v10.235c0 1.013.614 1.569 1.345 1.569.365 0 .68-.108 1.037-.324l8.509-4.997c.49-.29.796-.631.904-1.038v4.79c0 1.013.615 1.569 1.345 1.569z" fill-rule="nonzero"/></svg>';
const ICON_VOL = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5.5 6.5 9h-3a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h3l4.5 3.5c.65.51 1.6.05 1.6-.78V6.28c0-.83-.95-1.29-1.6-.78Z"/><path d="M16.1 8.85a4.6 4.6 0 0 1 0 6.3"/><path d="M18.95 6.2a8.2 8.2 0 0 1 0 11.6"/></svg>';
const ICON_VOL_LOW = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5.5 6.5 9h-3a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h3l4.5 3.5c.65.51 1.6.05 1.6-.78V6.28c0-.83-.95-1.29-1.6-.78Z"/><path d="M16.1 8.85a4.6 4.6 0 0 1 0 6.3"/></svg>';
const ICON_VOL_MUTE = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5.5 6.5 9h-3a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h3l4.5 3.5c.65.51 1.6.05 1.6-.78V6.28c0-.83-.95-1.29-1.6-.78Z"/><path d="M21 9.5l-5 5M16 9.5l5 5"/></svg>';
const ICON_QUEUE = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="6" x2="19" y2="6"/><line x1="4" y1="12" x2="14" y2="12"/><line x1="4" y1="18" x2="12" y2="18"/><circle cx="18.2" cy="17.2" r="2.2"/><path d="M20.4 17.2V10.5l2.6.9"/></svg>';
const ICON_SETTINGS = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
const ICON_STAGE_EXPAND = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';
const ICON_FAV_STAR = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
const ICON_LYRIC_WAVE = '<svg viewBox="0 0 12 12" width="11" height="11" fill="currentColor" aria-hidden="true"><rect x="1.5" y="4" width="1.6" height="5" rx="0.8"/><rect x="5.2" y="2" width="1.6" height="8.5" rx="0.8"/><rect x="8.9" y="4.5" width="1.6" height="4.5" rx="0.8"/></svg>';

const NAV_ICONS = Object.freeze({
    home: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"/><path d="M9.5 21v-6h5v6"/></svg>',
    studio: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2a10 10 0 1 0 0 20 1.65 1.65 0 0 0 1.65-1.65c0-.44-.18-.84-.44-1.13a1.65 1.65 0 0 1 1.23-2.76h1.96A5.6 5.6 0 0 0 22 10.8C22 5.9 17.5 2 12 2Z"/></svg>',
    localMusic: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><circle cx="12" cy="13.5" r="2"/></svg>',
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
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 88 88"><rect width="88" height="88" fill="#808080" fill-opacity="0.12"/><circle cx="44" cy="44" r="26" fill="none" stroke="#808080" stroke-opacity="0.22" stroke-width="1.5"/><circle cx="44" cy="44" r="18" fill="none" stroke="#808080" stroke-opacity="0.16" stroke-width="1.2"/><circle cx="44" cy="44" r="6.5" fill="#808080" fill-opacity="0.26"/><circle cx="44" cy="44" r="2.2" fill="#ffffff" fill-opacity="0.65"/></svg>'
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

    /* 标记固定骨架就绪：首帧停靠无弹窗闪跳、舞台右上角固定仅留桌面歌词与切换样式 */
    document.body.classList.add('aria-ws-ready', 'aria-ws-slim-tb');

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
                <input type="text" class="aria-tb-search-input" id="ariaGlobalSearchInput" autocomplete="off" spellcheck="false" placeholder="${esc(tx('搜索歌曲、歌手、专辑或歌词…'))}" aria-label="${esc(tx('搜索'))}" />
                <button type="button" class="aria-tb-search-clear" id="ariaGlobalSearchClear" hidden title="${esc(tx('清空'))}" aria-label="${esc(tx('清空'))}">${ICON_CLOSE}</button>
                <button type="button" class="aria-tb-search-mic" id="ariaGlobalSearchMicBtn" title="${esc(tx('听歌识曲'))}" aria-label="${esc(tx('听歌识曲'))}">${NAV_ICONS.recognize}</button>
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
            ${renderRailGroup('我的音乐', LIBRARY_TABS)}
            ${renderRailGroup('视觉与扩展', STUDIO_TABS)}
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
                            <span class="aria-ws-now-lyric-slot" id="ariaWsNowLyricSlot"><span class="aria-ws-now-lyric" id="ariaWsNowLyric"></span></span>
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

    /* ==================== 3. 舞台右上角已收口为单一底部控制面板入口（移除冗余「⋯」） ==================== */
    function mountStageOverflowButton() {
        const old = byId('ariaStageMoreBtn');
        if (old) old.remove();
        closeStageMenu();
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
        return root.querySelector('.a4-hub-scroll, .artist-list, .search-results, .favorites-list, .playlists-body, .artist-body, .stats-body, .rank-content, .rank-list, .ls-results, .roam-body, .hp-body, .mm-body, .settings-body')
            || root.querySelector('.search-modal, .artist-modal, .settings-panel');
    }

    function captureCurrentScroll() {
        if (!lastScrollTargetOverlayId) return;
        const sc = findScrollableInOverlay(lastScrollTargetOverlayId);
        if (sc) router.saveScrollTop(sc.scrollTop || 0);
    }

    const ROUTE_ORDER = ['stage', 'home', 'localMusic', 'studio', 'daily', 'hotPlaylists', 'roaming', 'rankings', 'mods', 'search', 'lyricSearch', 'recognize', 'playlists', 'favorites', 'recent', 'stats', 'settings'];
    let lastRenderedRoute = 'stage';
    // 搜索、榜单等页面会重建列表。原页面仍在时，后退/前进直接还原原来的 DOM。
    const renderedEntries = new Map();
    const detailRestorers = Aria.__wsDetailRestorers instanceof Map
        ? Aria.__wsDetailRestorers
        : (Aria.__wsDetailRestorers = new Map());
    function pageKey(route, query, detailKey) {
        return JSON.stringify([route, query || '', detailKey || '']);
    }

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

    let lastPageNavAt = 0;
    /** @type {WeakMap<HTMLElement, number>} */
    const pageEnterTimers = new WeakMap();

    /** @param {string} overlayId @param {string} dir @param {boolean} [forceReflow] */
    function replayPageEnter(overlayId, dir, forceReflow = false) {
        const root = byId(overlayId);
        if (!root) return;
        const pane = /** @type {HTMLElement|null} */ (root.querySelector(':scope > .search-modal, :scope > .artist-modal, :scope > .audio-recognize-modal, :scope > .settings-panel'));
        if (!pane) return;
        const prevTimer = pageEnterTimers.get(pane);
        if (prevTimer) {
            clearTimeout(prevTimer);
            pageEnterTimers.delete(pane);
        }
        const nowTs = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
        const isBurstNav = lastPageNavAt > 0 && (nowTs - lastPageNavAt) < 180;
        lastPageNavAt = nowTs;
        const isDrill = dir === 'fwd' || dir === 'back';
        const effectiveDir = (!isDrill && isBurstNav) ? 'quick' : (dir || 'down');
        pane.setAttribute('data-ws-in-dir', effectiveDir);
        const clearAfter = () => {
            const t = pageEnterTimers.get(pane);
            if (t) {
                clearTimeout(t);
                pageEnterTimers.delete(pane);
            }
            pane.classList.remove('aria-ws-page-enter');
        };
        const armCleanup = () => {
            pane.addEventListener('animationend', clearAfter, { once: true });
            pageEnterTimers.set(pane, window.setTimeout(clearAfter, effectiveDir === 'quick' ? 280 : 440));
        };
        if (!forceReflow) {
            /* 首次进场同步挂类：原地去雾淡显，动画结束即卸类释放模糊层 */
            pane.classList.add('aria-ws-page-enter');
            armCleanup();
            return;
        }
        /* 同浮层内切换大页面（如 榜单 ↔ 每日推荐）移除后下一帧重播 */
        pane.classList.remove('aria-ws-page-enter');
        window.requestAnimationFrame(() => {
            if (root.classList.contains('visible')) {
                pane.classList.add('aria-ws-page-enter');
                armCleanup();
            }
        });
    }

    /** @param {HTMLElement|null} pane */
    function replayPaneEnter(pane) {
        if (!pane) return;
        pane.classList.remove('aria-ws-pane-enter');
        window.requestAnimationFrame(() => {
            if (pane.isConnected) pane.classList.add('aria-ws-pane-enter');
        });
    }

    /** 关闭除 keepId 之外的所有工作区内容浮层（保留对称退场交叉过渡，并复位进场类） */
    function closeOtherHubOverlays(keepId, outDir = 'down', instantHubSwap = false) {
        for (const id of HUB_OVERLAY_IDS) {
            const el = byId(id);
            if (!el) continue;
            if (id === keepId) {
                el.removeAttribute('data-ws-out-dir');
                continue;
            }
            if (el.classList.contains('visible')) {
                /* Hub 同级大页面之间（含后退/前进切换不同侧栏页）旧页 0ms 即时退场，避免双层叠影透字 */
                const resolvedOut = (keepId && (instantHubSwap || outDir === 'down' || outDir === 'up')) ? 'instant' : outDir;
                el.setAttribute('data-ws-out-dir', resolvedOut);
                const pane = el.querySelector(':scope > .search-modal, :scope > .artist-modal, :scope > .audio-recognize-modal, :scope > .settings-panel');
                if (pane) pane.classList.remove('aria-ws-page-enter');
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

    let prewarmAfterNavTimer = 0;

    /** 根据路由打开对应的既有业务浮层 */
    function triggerRouteOverlay(route, opts = {}) {
        if (prewarmAfterNavTimer) {
            clearTimeout(prewarmAfterNavTimer);
            prewarmAfterNavTimer = 0;
        }
        const prevRoute = lastRenderedRoute;
        const dir = opts.dir || resolveNavDirection(prevRoute, route);
        lastRenderedRoute = route || 'stage';
        if (!route || route === 'stage') {
            document.body.classList.remove('aria-hub-subpage');
            applyingRoute = true;
            try {
                closeOtherHubOverlays(null, dir);
                lastScrollTargetOverlayId = null;
                scheduleCoolWarmOverlays();
            } finally {
                queueMicrotask(() => { applyingRoute = false; });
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
        /* 同步切换 subpage 状态，避免面包屑/容器在 .visible 之后晚一帧才跳位 */
        document.body.classList.toggle('aria-hub-subpage', Boolean(meta.isSubpage));
        applyingRoute = true;
        try {
            const isSubpageSwap = Boolean(meta.isSubpage || prevMeta?.isSubpage);
            closeOtherHubOverlays(meta.overlayId, dir, !isSubpageSwap);
            const detailKey = typeof opts.detailKey === 'string' ? opts.detailKey : '';
            const detailData = opts.detailData !== undefined ? opts.detailData : null;
            const key = pageKey(route, opts.query, detailKey);
            const restorer = detailRestorers.get(route);
            const reuse = opts.history && renderedEntries.get(meta.overlayId) === key
                && ['search', 'playlists', 'rankings', 'daily', 'hotPlaylists', 'artist'].includes(route);
            if (reuse) {
                byId(meta.overlayId)?.classList.add('visible');
            } else if (restorer && (opts.history || detailKey || detailData !== null)) {
                byId(meta.overlayId)?.classList.add('visible');
                restorer({
                    route,
                    detailKey,
                    detailData,
                    subTitle: opts.subTitle || '',
                    fromHistory: Boolean(opts.history),
                });
            } else switch (route) {
                case 'home':
                    if (Aria.homeWorkspace && typeof Aria.homeWorkspace.open === 'function') {
                        Aria.homeWorkspace.open();
                    } else {
                        byId('ariaHomeOverlay')?.classList.add('visible');
                    }
                    break;
                case 'studio':
                    if (Aria.visualStudio && typeof Aria.visualStudio.open === 'function') {
                        Aria.visualStudio.open(opts.subTitle || '');
                    } else {
                        byId('ariaStudioOverlay')?.classList.add('visible');
                    }
                    break;
                case 'localMusic':
                    if (Aria.localLibrary && typeof Aria.localLibrary.open === 'function') {
                        Aria.localLibrary.open();
                    } else {
                        byId('ariaLibraryOverlay')?.classList.add('visible');
                    }
                    break;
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
            renderedEntries.set(meta.overlayId, key);
            if (!wasAlreadyVisible || sameOverlaySwap) {
                replayPageEnter(meta.overlayId, dir, sameOverlaySwap);
            }
            requestAnimationFrame(() => {
                mountSegmentedTabController(meta.overlayId);
                syncSegmentedHostsInOverlay(meta.overlayId, { animate: false });
            });
            lastScrollTargetOverlayId = meta.overlayId;
            if (opts.history && typeof opts.scrollTop === 'number') {
                const targetTop = opts.scrollTop;
                const scNow = findScrollableInOverlay(meta.overlayId);
                if (scNow) scNow.scrollTop = targetTop;
                requestAnimationFrame(() => {
                    if (router.snapshot().route !== route) return;
                    const sc = findScrollableInOverlay(meta.overlayId);
                    if (sc && Math.abs(sc.scrollTop - targetTop) > 1) sc.scrollTop = targetTop;
                });
            }
            /* 等 220ms 进场过渡落稳后再预热邻近路由，避免第 0 帧主线程抢占造成卡顿 */
            prewarmAfterNavTimer = window.setTimeout(() => {
                prewarmAfterNavTimer = 0;
                if (router.snapshot().route === route) prewarmAdjacentRoutes(route);
            }, 320);
        } catch (e) {
            logCatch(TAG, e);
        } finally {
            queueMicrotask(() => { applyingRoute = false; });
        }
    }

    function applyHistorySnap(snap, dirOverride, history = false) {
        if (!snap.inHub || !snap.route) {
            triggerRouteOverlay('stage', { dir: dirOverride });
            return;
        }
        triggerRouteOverlay(snap.route, {
            history,
            subTitle: snap.current?.subTitle || '',
            query: snap.current ? snap.current.query : '',
            detailKey: snap.current?.detailKey || '',
            detailData: snap.current?.detailData ?? null,
            scrollTop: snap.current ? snap.current.scrollTop : 0,
            dir: dirOverride,
        });
    }

    function pushDetail(route, opts = {}) {
        if (applyingRoute) return false;
        const snap = router.snapshot();
        if (snap.route !== route) return false;
        const detailKey = typeof opts.detailKey === 'string' ? opts.detailKey : '';
        if ((snap.current?.detailKey || '') === detailKey) {
            if (opts.detailData !== undefined || opts.subTitle !== undefined) {
                router.updateCurrent({
                    detailData: opts.detailData,
                    subTitle: opts.subTitle,
                });
            }
            return false;
        }
        captureCurrentScroll();
        const meta = ROUTE_META[route];
        router.navigate(route, {
            detailKey,
            detailData: opts.detailData !== undefined ? opts.detailData : null,
            subTitle: opts.subTitle || '',
            replace: Boolean(opts.replace),
        });
        if (meta && meta.overlayId) {
            renderedEntries.set(meta.overlayId, pageKey(route, '', detailKey));
            lastScrollTargetOverlayId = meta.overlayId;
        }
        return true;
    }

    function popDetail(route) {
        if (applyingRoute) return false;
        const snap = router.snapshot();
        if (snap.route !== route || !snap.current?.detailKey || !snap.canGoBack) return false;
        captureCurrentScroll();
        applyHistorySnap(router.back(), 'back', true);
        return true;
    }

    function setDetailData(route, detailData, subTitle) {
        const snap = router.snapshot();
        if (snap.route !== route) return;
        router.updateCurrent({ detailData, subTitle });
    }

    function navigateTo(route, opts = {}) {
        initialRouteRestored = true;
        closeSearchDrop();
        closeStageMenu();
        if (route !== 'stage' && commands.panels.state()?.open) {
            commands.panels.close();
        }
        byId('eqPanel')?.classList.remove('visible');
        captureCurrentScroll();
        const snap = route === 'stage'
            ? router.toStage(opts)
            : router.navigate(route, opts);
        applyHistorySnap(snap, opts.dir);
        return snap;
    }

    function leaveDetail(route) {
        if (route === 'studio') return Boolean(Aria.visualStudio?.backToList?.());
        if (route === 'playlists' && Aria.__playlistBackToRoute === 'home') {
            Aria.__playlistBackToRoute = '';
            return false;
        }
        const selector = {
            localMusic: '[data-lib-act="back-drill"]',
            playlists: '#playlistBackBtn.visible',
            rankings: '#rankNav:not([hidden]) #rankBackBtn',
            hotPlaylists: '#hpBackGridBtn',
            artist: '#artistAlbumBackBtn',
        }[route];
        const action = selector && document.querySelector(selector);
        if (!action || action.disabled || !action.getClientRects().length) return false;
        action.click();
        return true;
    }

    function goBack() {
        const current = router.snapshot();
        closeSearchDrop();
        closeStageMenu();
        if (commands.panels.state()?.open) {
            commands.panels.close();
            return;
        }
        /* 子详情已入栈时直接退历史栈，保留前进分支；仅对未入栈的兜底状态走 leaveDetail */
        if (!current.current?.detailKey && leaveDetail(current.route)) return;
        if (!current.canGoBack) {
            if (current.current?.detailKey && leaveDetail(current.route)) return;
            if (current.inHub) navigateTo('stage');
            return;
        }
        captureCurrentScroll();
        applyHistorySnap(router.back(), 'back', true);
    }

    function goForward() {
        if (!router.snapshot().canGoForward) return;
        closeSearchDrop();
        closeStageMenu();
        if (commands.panels.state()?.open) {
            commands.panels.close();
        }
        captureCurrentScroll();
        const snap = router.forward();
        applyHistorySnap(snap, 'fwd', true);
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
    /** @type {WeakMap<HTMLElement, { y: number, h: number }>} */
    let railItemMetrics = new WeakMap();
    let railMetricsKey = '';

    function invalidateRailMetrics() {
        railMetricsKey = '';
        railItemMetrics = new WeakMap();
    }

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
        const curKey = `${window.innerWidth}x${window.innerHeight}:${scrollEl.childElementCount}:${document.documentElement.getAttribute('data-aria-mod-id') || ''}`;
        if (curKey !== railMetricsKey) {
            railMetricsKey = curKey;
            railItemMetrics = new WeakMap();
        }
        let cached = railItemMetrics.get(activeBtn);
        if (!cached) {
            /* 一次批量测完所有导轨项几何，后续切任意侧栏页 100% 命中缓存（零 getBoundingClientRect） */
            const sr = scrollEl.getBoundingClientRect();
            const st = scrollEl.scrollTop;
            const allBtns = scrollEl.querySelectorAll('.aria-ws-rail-item[data-ws-route]');
            for (const btn of allBtns) {
                const r = btn.getBoundingClientRect();
                if (r.height > 0) {
                    railItemMetrics.set(/** @type {HTMLElement} */ (btn), {
                        y: Math.round(r.top - sr.top + st),
                        h: Math.round(r.height),
                    });
                }
            }
            cached = railItemMetrics.get(activeBtn);
            if (!cached) return;
        }
        const { y, h } = cached;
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

    /* 音源切换页（榜单/日推/歌单广场/搜索）自带封面水墨点阵过渡，不再整页淡出为白屏 */
    const SEG_SPECS = [
        { hostSel: '#rankingsOverlay .rank-source-toggle', paneId: '' },
        { hostSel: '#hotPlaylistsOverlay .hp-source-toggle', paneId: '' },
        { hostSel: '#modMarketplaceOverlay .mm-tab-toggle', paneId: 'mmBody' },
        { hostSel: '#ariaStudioOverlay .a4-studio-seg', paneId: '' },
        { hostSel: '#searchOverlay .source-toggle', paneId: '' },
        { hostSel: '#audioRecognizeOverlay .source-toggle', paneId: '' },
        { hostSel: '#artistOverlay .artist-tabs', paneId: 'artistList' },
    ];
    /** @type {WeakMap<Element, { left: number, top: number, width: number, height: number }>} */
    const segThumbCache = new WeakMap();
    // 日推切源时卡片也在换图。只在布局完成后记录按钮几何，避免滑块每次激活
    // 都在 rAF 里强制提交刚写入的整张列表。换字体、缩放、按钮增删均会重测。
    const rankTabRects = new WeakMap();
    function observeRankTabSizes(host) {
        if (typeof ResizeObserver !== 'function') return;
        const observer = new ResizeObserver(() => {
            for (const btn of host.querySelectorAll('.source-btn')) {
                if (btn.offsetWidth > 0) {
                    rankTabRects.set(btn, {
                        left: btn.offsetLeft, top: btn.offsetTop,
                        width: btn.offsetWidth, height: btn.offsetHeight,
                    });
                } else rankTabRects.delete(btn);
            }
            syncSegmentedHost(host, { animate: false, forceLayout: true });
        });
        const watch = () => {
            observer.disconnect();
            observer.observe(host);
            for (const btn of host.querySelectorAll('.source-btn')) {
                rankTabRects.delete(btn);
                observer.observe(btn);
            }
        };
        watch();
        new MutationObserver(watch).observe(host, { childList: true });
    }

    /** @param {HTMLElement} host @param {{ animate?: boolean, paneId?: string, forceLayout?: boolean }} [opts] */
    function syncSegmentedHost(host, opts = {}) {
        if (!host) return;
        const activeBtn = /** @type {HTMLElement|null} */ (host.querySelector('.source-btn.active, .artist-tab.active'));
        let thumb = /** @type {HTMLElement|null} */ (host.querySelector(':scope > .aria-seg-thumb'));
        let newlyMounted = false;
        if (!activeBtn) {
            if (thumb) thumb.classList.remove('is-visible');
            return;
        }
        const prevRect = segThumbCache.get(host);
        const tabKey = activeBtn.getAttribute('data-rsrc')
            || activeBtn.getAttribute('data-daily')
            || activeBtn.getAttribute('data-hpsrc')
            || activeBtn.getAttribute('data-st-tab')
            || activeBtn.getAttribute('data-source')
            || activeBtn.getAttribute('data-atab')
            || (activeBtn.textContent || '').trim();
        const keyChanged = Boolean(host.dataset.wsSegKey && tabKey && host.dataset.wsSegKey !== tabKey);
        if (thumb && !keyChanged && !opts.forceLayout && prevRect && thumb.classList.contains('is-visible')
            && host.dataset.wsSegKey === tabKey) {
            /* 零布局快路径：键与可见态均未变，直接跳过 offsetWidth/offsetLeft 读取 */
            return;
        }
        /* 先完成全部布局读取再插入 thumb 节点，彻底避免 Write-then-Read 强制同步重排 */
        const measured = !opts.forceLayout && rankTabRects.get(activeBtn);
        const btnW = measured ? measured.width : activeBtn.offsetWidth;
        if (btnW <= 0) {
            if (thumb) thumb.classList.remove('is-visible');
            return;
        }
        const nextRect = measured || {
            left: activeBtn.offsetLeft,
            top: activeBtn.offsetTop,
            width: btnW,
            height: activeBtn.offsetHeight,
        };
        if (!thumb) {
            thumb = document.createElement('span');
            thumb.className = 'aria-seg-thumb';
            thumb.setAttribute('aria-hidden', 'true');
            host.insertBefore(thumb, host.firstChild);
            newlyMounted = true;
        }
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
        /* 纯 GPU 合成器 FLIP（transform translate3d + scaleX/scaleY），彻底消灭 width/height 逐帧布局与 1599×791 重绘 */
        const animateThumbFlip = (fromR, toR) => {
            if (!fromR || !toR || toR.width <= 0 || toR.height <= 0) {
                commitThumb(toR);
                return;
            }
            const sx = fromR.width / toR.width;
            const sy = fromR.height / toR.height;
            const dx = fromR.left - toR.left;
            const dy = fromR.top - toR.top;
            thumb.classList.add('is-no-anim');
            commitThumb(toR);
            if (thumb._segFlipAnim) {
                try { thumb._segFlipAnim.cancel(); } catch { /* ignore */ }
                thumb._segFlipAnim = null;
            }
            if (typeof thumb.animate === 'function' && (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5 || Math.abs(sx - 1) > 0.005 || Math.abs(sy - 1) > 0.005)) {
                thumb.style.transformOrigin = 'top left';
                const anim = thumb.animate(
                    [
                        { transform: `translate3d(${toR.left + dx}px, ${toR.top + dy}px, 0) scale(${sx}, ${sy})` },
                        { transform: `translate3d(${toR.left}px, ${toR.top}px, 0) scale(1, 1)` },
                    ],
                    { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
                );
                thumb._segFlipAnim = anim;
                anim.onfinish = () => { if (thumb._segFlipAnim === anim) thumb._segFlipAnim = null; };
            }
            window.requestAnimationFrame(() => thumb.classList.remove('is-no-anim'));
        };

        const animate = opts.animate !== false && Boolean(prevRect);
        if (animate && prevRect) {
            host.classList.add('aria-seg-ready');
            thumb.classList.add('is-visible');
            animateThumbFlip(prevRect, nextRect);
        } else {
            thumb.classList.add('is-no-anim');
            commitThumb(nextRect);
            host.classList.add('aria-seg-ready');
            thumb.classList.add('is-visible');
            window.requestAnimationFrame(() => thumb.classList.remove('is-no-anim'));
        }
        segThumbCache.set(host, nextRect);
        if (keyChanged && opts.paneId) {
            replayPaneEnter(byId(opts.paneId));
        }
    }

    /** @param {string} overlayId @param {{ animate?: boolean, forceLayout?: boolean }} [opts] */
    function syncSegmentedHostsInOverlay(overlayId, opts = {}) {
        const prefix = overlayId ? `#${overlayId} ` : '';
        for (const spec of SEG_SPECS) {
            if (prefix && !spec.hostSel.startsWith(prefix)) continue;
            const host = /** @type {HTMLElement|null} */ (document.querySelector(spec.hostSel));
            if (host) syncSegmentedHost(host, { animate: opts.animate, paneId: spec.paneId, forceLayout: opts.forceLayout });
        }
    }

    /** @param {{ animate?: boolean, forceLayout?: boolean }} [opts] */
    function syncAllSegmentedHosts(opts = {}) {
        for (const spec of SEG_SPECS) {
            const host = /** @type {HTMLElement|null} */ (document.querySelector(spec.hostSel));
            if (host) syncSegmentedHost(host, { animate: opts.animate, paneId: spec.paneId, forceLayout: opts.forceLayout });
        }
    }

    function mountSegmentedTabController(overlayId = '') {
        const prefix = overlayId ? `#${overlayId} ` : '';
        for (const spec of SEG_SPECS) {
            if (prefix && !spec.hostSel.startsWith(prefix)) continue;
            const host = /** @type {HTMLElement|null} */ (document.querySelector(spec.hostSel));
            if (!host || host.dataset.wsSegObserved) continue;
            host.dataset.wsSegObserved = '1';
            syncSegmentedHost(host, { animate: false });
            try {
                if (host.id === 'rankTabs') observeRankTabSizes(host);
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
        if (backBtn) backBtn.disabled = !(snap.canGoBack || snap.inHub);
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
            if (left.firstChild) left.replaceChildren();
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

    // 切页 Container Transform：整个底栏圆角收缩/展开，封面、标题、播放按钮与进度条同步相呼应变形
    let _morphLayer = null;
    /** @type {Animation[]} */
    let _morphAnims = [];
    let _morphCleanupTimer = 0;

    function cancelBarMorph() {
        if (_morphCleanupTimer) {
            clearTimeout(_morphCleanupTimer);
            _morphCleanupTimer = 0;
        }
        for (const a of _morphAnims) {
            try { a.cancel(); } catch (e) { logCatch(TAG, e); }
        }
        _morphAnims = [];
        if (_morphLayer) {
            _morphLayer.remove();
            _morphLayer = null;
        }
        document.body.classList.remove('aria-bar-morphing', 'aria-bar-morph-card', 'aria-bar-morph-snap', 'aria-bar-extras-in');
    }

    function shouldRunBarMorph() {
        try {
            if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
        } catch (e) { logCatch(TAG, e); }
        const html = document.documentElement;
        const body = document.body;
        if (html && html.classList.contains('is-software-renderer')) return false;
        if (body && (body.classList.contains('perf-low') || body.classList.contains('perf-minimal'))) return false;
        return true;
    }

    function rectOf(el) {
        if (!el || !el.isConnected) return null;
        const r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) return null;
        /* 严格校验元素在当前可视窗口内，杜绝过渡期/隐藏态异常坐标把变形元素甩出窗口 */
        const vw = window.innerWidth || 1200;
        const vh = window.innerHeight || 800;
        if (r.right < -24 || r.left > vw + 24 || r.bottom < -24 || r.top > vh + 24) return null;
        return r;
    }

    function getCoverBoxTarget(coverEl) {
        if (!coverEl) return null;
        const rect = rectOf(coverEl);
        if (!rect) return null;
        const cs = window.getComputedStyle(coverEl);
        const area = coverEl.closest?.('.cover-area');
        const areaCs = area ? window.getComputedStyle(area) : null;
        const shadow = (areaCs && areaCs.boxShadow && areaCs.boxShadow !== 'none')
            ? areaCs.boxShadow
            : (cs.boxShadow || 'none');
        const filter = (areaCs && areaCs.filter && areaCs.filter !== 'none')
            ? areaCs.filter
            : (cs.filter && cs.filter !== 'none' ? cs.filter : 'none');
        const radius = (cs.borderRadius && cs.borderRadius !== '0px')
            ? cs.borderRadius
            : ((areaCs && areaCs.borderRadius) || '0px');
        return { el: coverEl, rect, cs, shadow, filter, radius };
    }

    function captureStageTargets() {
        const pc = document.querySelector('.player-container:not(.preview-player)');
        if (!pc) return null;
        /* 非封面歌词/视觉模式：目标容器为舞台悬浮播控条 #bottomControlBar */
        const bar = byId('bottomControlBar');
        if (bar && !pc.classList.contains('view-cover')) {
            const bs = window.getComputedStyle(bar);
            const barRect = bs.display !== 'none' ? rectOf(bar) : null;
            if (barRect) {
                const collapsed = bar.classList.contains('is-collapsed');
                const coverEl = collapsed ? null : byId('bottomSongCover');
                const metaEl = collapsed ? null : bar.querySelector('.bottom-song-info');
                const prevEl = collapsed ? null : byId('bottomPrevBtn');
                const playEl = collapsed ? null : byId('bottomPlayBtn');
                const nextEl = collapsed ? null : byId('bottomNextBtn');
                const progEl = byId('bottomProgressTrack');
                const curTimeEl = collapsed ? null : byId('bottomCurrentTime');
                const durTimeEl = collapsed ? null : byId('bottomTotalTime');
                return {
                    kind: 'bar',
                    shell: { el: bar, rect: barRect, cs: bs },
                    panel: null,
                    cover: coverEl ? getCoverBoxTarget(coverEl) : null,
                    meta: metaEl ? { el: metaEl, rect: rectOf(metaEl), cs: window.getComputedStyle(metaEl) } : null,
                    prev: prevEl ? { el: prevEl, rect: rectOf(prevEl), cs: window.getComputedStyle(prevEl) } : null,
                    play: playEl ? { el: playEl, rect: rectOf(playEl), cs: window.getComputedStyle(playEl) } : null,
                    next: nextEl ? { el: nextEl, rect: rectOf(nextEl), cs: window.getComputedStyle(nextEl) } : null,
                    prog: progEl ? { el: progEl, rect: rectOf(progEl), cs: window.getComputedStyle(progEl) } : null,
                    curTime: curTimeEl ? { el: curTimeEl, rect: rectOf(curTimeEl), cs: window.getComputedStyle(curTimeEl) } : null,
                    durTime: durTimeEl ? { el: durTimeEl, rect: rectOf(durTimeEl), cs: window.getComputedStyle(durTimeEl) } : null,
                };
            }
        }
        /* 默认封面模式：目标容器为舞台主播控卡 .player-controls-wrapper */
        if (pc.classList.contains('view-cover')) {
            const card = pc.querySelector('.player-controls-wrapper');
            const c1 = byId('songCover');
            const c2 = byId('songCover2');
            const hasRealSrc = (img) => {
                if (!img) return false;
                const s = img.currentSrc || img.getAttribute('src') || '';
                return Boolean(s && !s.startsWith('data:image/svg'));
            };
            const op1 = c1 ? parseFloat(window.getComputedStyle(c1).opacity || '0') : 0;
            const op2 = c2 ? parseFloat(window.getComputedStyle(c2).opacity || '0') : 0;
            const coverEl = (c2 && hasRealSrc(c2) && op2 > 0.05 && op2 >= op1) ? c2
                : (c1 && hasRealSrc(c1) && op1 > 0.05) ? c1
                : (c2 && hasRealSrc(c2)) ? c2
                : (c1 && hasRealSrc(c1)) ? c1
                : (c2 || c1);
            const metaEl = pc.querySelector('.song-info-container');
            const panelEl = card ? card.querySelector('.controls-area') : null;
            const prevEl = byId('prevBtn');
            const playEl = byId('playBtn');
            const nextEl = byId('nextBtn');
            const progEl = byId('progressTrack');
            const curTimeEl = byId('currentTime');
            const durTimeEl = byId('totalTime');
            const shellRect = rectOf(card) || rectOf(coverEl);
            if (shellRect) {
                const shellEl = card || coverEl;
                const panelRect = panelEl ? rectOf(panelEl) : null;
                return {
                    kind: 'card',
                    shell: { el: shellEl, rect: shellRect, cs: window.getComputedStyle(shellEl) },
                    panel: (panelEl && panelRect) ? { el: panelEl, rect: panelRect, cs: window.getComputedStyle(panelEl) } : null,
                    cover: coverEl ? getCoverBoxTarget(coverEl) : null,
                    meta: metaEl ? { el: metaEl, rect: rectOf(metaEl), cs: window.getComputedStyle(metaEl) } : null,
                    prev: prevEl ? { el: prevEl, rect: rectOf(prevEl), cs: window.getComputedStyle(prevEl) } : null,
                    play: playEl ? { el: playEl, rect: rectOf(playEl), cs: window.getComputedStyle(playEl) } : null,
                    next: nextEl ? { el: nextEl, rect: rectOf(nextEl), cs: window.getComputedStyle(nextEl) } : null,
                    prog: progEl ? { el: progEl, rect: rectOf(progEl), cs: window.getComputedStyle(progEl) } : null,
                    curTime: curTimeEl ? { el: curTimeEl, rect: rectOf(curTimeEl), cs: window.getComputedStyle(curTimeEl) } : null,
                    durTime: durTimeEl ? { el: durTimeEl, rect: rectOf(durTimeEl), cs: window.getComputedStyle(durTimeEl) } : null,
                };
            }
        }
        return null;
    }

    function captureHubTargets() {
        const bar = byId('ariaWsBottomBar');
        const barRect = rectOf(bar);
        if (!bar || !barRect) return null;
        const coverEl = byId('ariaWsNowCover');
        const metaEl = bar.querySelector('.aria-ws-now-meta');
        const prevEl = byId('ariaWsPrevBtn');
        const playEl = byId('ariaWsPlayBtn');
        const nextEl = byId('ariaWsNextBtn');
        const progEl = byId('ariaWsProgTrack');
        const curTimeEl = byId('ariaWsTimeCur');
        const durTimeEl = byId('ariaWsTimeDur');
        return {
            kind: 'hub',
            shell: { el: bar, rect: barRect, cs: window.getComputedStyle(bar) },
            panel: null,
            cover: coverEl ? getCoverBoxTarget(coverEl) : null,
            meta: metaEl ? { el: metaEl, rect: rectOf(metaEl), cs: window.getComputedStyle(metaEl) } : null,
            prev: prevEl ? { el: prevEl, rect: rectOf(prevEl), cs: window.getComputedStyle(prevEl) } : null,
            play: playEl ? { el: playEl, rect: rectOf(playEl), cs: window.getComputedStyle(playEl) } : null,
            next: nextEl ? { el: nextEl, rect: rectOf(nextEl), cs: window.getComputedStyle(nextEl) } : null,
            prog: progEl ? { el: progEl, rect: rectOf(progEl), cs: window.getComputedStyle(progEl) } : null,
            curTime: curTimeEl ? { el: curTimeEl, rect: rectOf(curTimeEl), cs: window.getComputedStyle(curTimeEl) } : null,
            durTime: durTimeEl ? { el: durTimeEl, rect: rectOf(durTimeEl), cs: window.getComputedStyle(durTimeEl) } : null,
        };
    }

    function resolveOpaqueBg(cs, el) {
        const raw = cs.backgroundColor || '';
        const m = raw.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
        if (m && (m[4] === undefined || parseFloat(m[4]) >= 0.85)) return raw;
        /* 半透明/渐变底色（如原版毛玻璃）回退到对应主题不透明底色，杜绝变形过程中底栏发虚渐隐 */
        const root = document.documentElement;
        const rootCs = window.getComputedStyle(root);
        const modDock = rootCs.getPropertyValue('--md-dock-bg').trim();
        const surf = rootCs.getPropertyValue('--md-sys-color-surface-container').trim();
        if (el && el.id === 'ariaWsBottomBar' && root.getAttribute('data-aria-mod-bottombar') === 'docked' && surf) return surf;
        if (root.hasAttribute('data-aria-mod-id') && modDock) return modDock;
        return m ? `rgb(${m[1]}, ${m[2]}, ${m[3]})` : (surf || 'rgb(18, 22, 32)');
    }

    function snapshotPair(fromHub) {
        if (!shouldRunBarMorph()) return null;
        const snap = fromHub ? captureHubTargets() : captureStageTargets();
        if (!snap || !snap.shell) return null;
        const freeze = (item) => {
            if (!item || !item.rect) return null;
            const cs = item.cs;
            const titleEl = item.el.querySelector?.('.aria-ws-now-title, .bottom-song-title, .song-title');
            const artistEl = item.el.querySelector?.('.aria-ws-now-artist, .bottom-song-artist, .song-artist');
            const tCs = titleEl ? window.getComputedStyle(titleEl) : null;
            const aCs = artistEl ? window.getComputedStyle(artistEl) : null;
            return {
                rect: { left: item.rect.left, top: item.rect.top, width: item.rect.width, height: item.rect.height },
                radius: item.radius || cs.borderRadius || '0px',
                bg: resolveOpaqueBg(cs, item.el),
                rawBg: cs.backgroundColor || 'transparent',
                bgImg: cs.backgroundImage && cs.backgroundImage !== 'none' ? cs.backgroundImage : '',
                shadow: item.shadow || cs.boxShadow || 'none',
                filter: item.filter || 'none',
                border: cs.border || 'none',
                color: cs.color || '',
                fontSize: cs.fontSize || '',
                justifyContent: cs.justifyContent || 'center',
                gap: cs.gap || '3px',
                src: item.el.tagName === 'IMG' ? (item.el.currentSrc || item.el.getAttribute('src') || '') : '',
                html: item.el.tagName === 'BUTTON' ? item.el.innerHTML : '',
                title: titleEl?.textContent || '',
                artist: artistEl?.textContent || '',
                titleRect: titleEl ? titleEl.getBoundingClientRect() : null,
                artistRect: artistEl ? artistEl.getBoundingClientRect() : null,
                titleStyle: tCs ? `font-family:${tCs.fontFamily};font-size:${tCs.fontSize};font-weight:${tCs.fontWeight};line-height:${tCs.lineHeight};letter-spacing:${tCs.letterSpacing};color:${tCs.color};text-align:${tCs.textAlign};` : '',
                artistStyle: aCs ? `font-family:${aCs.fontFamily};font-size:${aCs.fontSize};font-weight:${aCs.fontWeight};line-height:${aCs.lineHeight};color:${aCs.color};text-align:${aCs.textAlign};` : '',
                textAlign: cs.textAlign || 'start',
                text: (item.el.textContent || '').trim(),
            };
        };
        return {
            kind: snap.kind,
            shell: freeze(snap.shell),
            panel: freeze(snap.panel),
            cover: freeze(snap.cover),
            meta: freeze(snap.meta),
            prev: freeze(snap.prev),
            play: freeze(snap.play),
            next: freeze(snap.next),
            prog: freeze(snap.prog),
            curTime: freeze(snap.curTime),
            durTime: freeze(snap.durTime),
        };
    }

    function launchBarContainerMorph(fromSnap, toHub) {
        if (!fromSnap || !fromSnap.shell) return;
        cancelBarMorph();
        /* 识别默认封面卡 ↔ 宽底栏跨形态过渡：保留完整壳体、内卡片、封面阴影、歌名/歌手、进度条、时间与次要按钮 */
        const isCardTransition = fromSnap.kind === 'card' || (!toHub && Boolean(document.querySelector('.player-container:not(.preview-player)')?.classList.contains('view-cover')));
        const clampRect = (r, minMargin = 24) => {
            const vw = window.innerWidth || 1200;
            const vh = window.innerHeight || 800;
            const left = Math.max(0, Math.min(vw - minMargin, r.left));
            const top = Math.max(0, Math.min(vh - minMargin, r.top));
            const width = Math.max(4, Math.min(vw - left, r.width));
            const height = Math.max(4, Math.min(vh - top, r.height));
            return { left, top, width, height };
        };

        /* 同步先挂载变形层 + 初始封面（完全不透明，0 空白帧），再静默隐藏真实源/目标栏 */
        const layer = document.createElement('div');
        layer.className = 'aria-bar-morph-layer';
        layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:100080;overflow:hidden;';
        const shellEl = document.createElement('div');
        const s0 = { ...fromSnap.shell, rect: clampRect(fromSnap.shell.rect) };
        const _shellSrcShadow = s0.shadow || 'none';
        let shellSrcShadowEl = null;
        if (_shellSrcShadow !== 'none') {
            shellSrcShadowEl = document.createElement('div');
            shellSrcShadowEl.style.cssText = `position:fixed;box-sizing:border-box;pointer-events:none;background:transparent;opacity:1;border-radius:${s0.radius};box-shadow:${_shellSrcShadow};left:${s0.rect.left}px;top:${s0.rect.top}px;width:${s0.rect.width}px;height:${s0.rect.height}px;`;
            layer.appendChild(shellSrcShadowEl);
        }
        shellEl.style.cssText = `position:fixed;box-sizing:border-box;overflow:hidden;opacity:1;background:${s0.bg};box-shadow:none;border-radius:${s0.radius};left:${s0.rect.left}px;top:${s0.rect.top}px;width:${s0.rect.width}px;height:${s0.rect.height}px;`;
        layer.appendChild(shellEl);

        let coverPreEl = null;
        let coverSrcShadowEl = null;
        const _coverSrcShadow = (fromSnap.cover && fromSnap.cover.shadow) || 'none';
        if (fromSnap.cover && fromSnap.cover.src) {
            const cr0 = clampRect(fromSnap.cover.rect);
            if (_coverSrcShadow !== 'none') {
                coverSrcShadowEl = document.createElement('div');
                coverSrcShadowEl.style.cssText = `position:fixed;margin:0;box-sizing:border-box;pointer-events:none;background:transparent;left:${cr0.left}px;top:${cr0.top}px;width:${cr0.width}px;height:${cr0.height}px;border-radius:${fromSnap.cover.radius};box-shadow:${_coverSrcShadow};opacity:1;`;
                layer.appendChild(coverSrcShadowEl);
            }
            coverPreEl = document.createElement('img');
            coverPreEl.src = fromSnap.cover.src;
            coverPreEl.alt = '';
            coverPreEl.style.cssText = `position:fixed;margin:0;box-sizing:border-box;pointer-events:none;object-fit:cover;left:${cr0.left}px;top:${cr0.top}px;width:${cr0.width}px;height:${cr0.height}px;border-radius:${fromSnap.cover.radius};box-shadow:none;${fromSnap.cover.filter && fromSnap.cover.filter !== 'none' ? `filter:${fromSnap.cover.filter};` : ''}`;
            layer.appendChild(coverPreEl);
        }

        document.body.appendChild(layer);
        _morphLayer = layer;
        document.body.classList.add('aria-bar-morphing');
        if (isCardTransition) document.body.classList.add('aria-bar-morph-card');

        requestAnimationFrame(() => {
            /* ★ 严格 Read-then-Write 分批：在写入任何 DOM/样式之前一次性完成所有目标测量，杜绝帧内强制重排 */
            const dstRaw = toHub ? captureHubTargets() : captureStageTargets();
            if (!dstRaw || !dstRaw.shell || !dstRaw.shell.rect) {
                cancelBarMorph();
                return;
            }
            const dstShell = {
                rect: clampRect(dstRaw.shell.rect),
                radius: dstRaw.shell.cs.borderRadius || '0px',
                bg: resolveOpaqueBg(dstRaw.shell.cs, dstRaw.shell.el),
                shadow: dstRaw.shell.cs.boxShadow || 'none',
            };
            const dstPanelRect = dstRaw.panel?.rect ? clampRect(dstRaw.panel.rect) : null;
            const dstProgSurfaceBg = dstRaw.panel ? resolveOpaqueBg(dstRaw.panel.cs, dstRaw.panel.el) : dstShell.bg;
            const dstTitleEl = dstRaw.meta?.el?.querySelector?.('.aria-ws-now-title, .bottom-song-title, .song-title') || null;
            const dstArtistEl = dstRaw.meta?.el?.querySelector?.('.aria-ws-now-artist, .bottom-song-artist, .song-artist') || null;
            const dstTitleRect = dstTitleEl ? rectOf(dstTitleEl) : null;
            const dstArtistRect = dstArtistEl ? rectOf(dstArtistEl) : null;
            const dstTitleCs = dstTitleEl ? window.getComputedStyle(dstTitleEl) : null;
            const dstArtistCs = dstArtistEl ? window.getComputedStyle(dstArtistEl) : null;
            const dstFillEl = dstRaw.prog?.el?.querySelector?.('.aria-ws-prog-fill, .bottom-progress-bar, .progress-bar, #ariaWsProgFill, #bottomProgressBar, #progress') || null;
            const dstFillCs = dstFillEl ? window.getComputedStyle(dstFillEl) : null;
            const dstFillWidthStr = dstFillEl
                ? (dstFillEl.style.width || `${((dstFillEl.getBoundingClientRect().width / Math.max(1, dstRaw.prog.rect.width)) * 100).toFixed(2)}%`)
                : '';
            const srcWaveEl = dstFillEl ? dstFillEl.querySelector('.m3e-wave-inner') : null;
            const liveWaveAnim = srcWaveEl && typeof srcWaveEl.getAnimations === 'function' ? srcWaveEl.getAnimations()[0] : null;
            const liveWavePhaseMs = liveWaveAnim && typeof liveWaveAnim.currentTime === 'number' ? -(liveWaveAnim.currentTime % 1350) : null;

            const dur = isCardTransition ? 260 : 240;
            const ease = 'cubic-bezier(0.22, 1, 0.36, 1)';
            const s1 = dstShell;
            /* ★ 100% GPU 合成器变换（仅动画 transform + opacity，彻底消除旧版 left/top/width/height/borderRadius/boxShadow
               及深层次要按钮重克隆引起的每帧主线程 Layout + Paint，确保 300Hz 满帧切页） */
            if (shellSrcShadowEl) shellSrcShadowEl.remove();
            const sxShell = s0.rect.width / Math.max(1, s1.rect.width);
            const syShell = s0.rect.height / Math.max(1, s1.rect.height);
            const dxShell = s0.rect.left - s1.rect.left;
            const dyShell = s0.rect.top - s1.rect.top;
            shellEl.style.left = `${s1.rect.left}px`;
            shellEl.style.top = `${s1.rect.top}px`;
            shellEl.style.width = `${s1.rect.width}px`;
            shellEl.style.height = `${s1.rect.height}px`;
            shellEl.style.borderRadius = s1.radius;
            shellEl.style.backgroundColor = s1.bg;
            shellEl.style.boxShadow = s1.shadow || 'none';
            shellEl.style.transformOrigin = 'top left';
            shellEl.style.contain = 'layout paint';
            const shellAnim = shellEl.animate(
                [
                    { transform: `translate3d(${dxShell}px, ${dyShell}px, 0) scale(${sxShell}, ${syShell})`, opacity: 0.92 },
                    { transform: 'translate3d(0, 0, 0) scale(1, 1)', opacity: 1 },
                ],
                { duration: dur, easing: ease, fill: 'forwards' }
            );
            _morphAnims.push(shellAnim);

            /* 0. 默认封面卡内部控件底座面板（M3E m3-split / minimal 的圆角 controls-area）：平滑淡出/淡入，绝不突然消失或闪现 */
            const appendPanelGhost = (pRect, pCs, fadeIn) => {
                if (!pRect || !pCs) return;
                const pEl = document.createElement('div');
                pEl.style.cssText = `position:fixed;box-sizing:border-box;pointer-events:none;left:${pRect.left}px;top:${pRect.top}px;width:${pRect.width}px;height:${pRect.height}px;border-radius:${pCs.borderRadius || pCs.radius || '24px'};background:${pCs.backgroundColor || pCs.rawBg || 'transparent'};border:${pCs.border || 'none'};box-shadow:${pCs.boxShadow || pCs.shadow || 'none'};`;
                layer.appendChild(pEl);
                const pa = pEl.animate(
                    fadeIn
                        ? [
                            { opacity: 0, transform: 'translate3d(0, 10px, 0) scale(0.97)' },
                            { opacity: 0, offset: 0.22, transform: 'translate3d(0, 8px, 0) scale(0.98)' },
                            { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
                        ]
                        : [
                            { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
                            { opacity: 0, offset: 0.38, transform: 'translate3d(0, 6px, 0) scale(0.98)' },
                            { opacity: 0, transform: 'translate3d(0, 6px, 0) scale(0.98)' },
                        ],
                    { duration: dur, easing: ease, fill: 'forwards' }
                );
                _morphAnims.push(pa);
            };
            if (fromSnap.panel && fromSnap.panel.rect) {
                appendPanelGhost(clampRect(fromSnap.panel.rect), fromSnap.panel, false);
            }
            if (dstPanelRect && dstRaw.panel) {
                appendPanelGhost(dstPanelRect, dstRaw.panel.cs, true);
            }

            /* 纯 GPU 合成器变换（目标尺寸锚定 + translate3d/scale，零每帧 Layout/Paint） */
            const morphBox = (aSnap, bItem, buildNode) => {
                if (!aSnap || !bItem || !bItem.rect) return null;
                const r0 = clampRect(aSnap.rect, 2);
                const r1 = clampRect(bItem.rect, 2);
                if (r0.width < 4 || r1.width < 4) return null;
                const node = buildNode(aSnap, bItem);
                if (!node) return null;
                node.style.position = 'fixed';
                node.style.margin = '0';
                node.style.boxSizing = 'border-box';
                node.style.pointerEvents = 'none';
                node.style.left = `${r1.left}px`;
                node.style.top = `${r1.top}px`;
                node.style.width = `${r1.width}px`;
                node.style.height = `${r1.height}px`;
                node.style.borderRadius = bItem.radius || bItem.cs.borderRadius || aSnap.radius;
                node.style.transformOrigin = 'top left';
                layer.appendChild(node);
                const dx = r0.left - r1.left;
                const dy = r0.top - r1.top;
                const sx = r0.width / Math.max(1, r1.width);
                const sy = r0.height / Math.max(1, r1.height);
                const a = node.animate(
                    [
                        { transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`, opacity: 0.92 },
                        { transform: 'translate3d(0, 0, 0) scale(1, 1)', opacity: 1 },
                    ],
                    { duration: dur, easing: ease, fill: 'forwards' }
                );
                _morphAnims.push(a);
                return node;
            };

            /* 1. 封面：复用首帧已挂载的 coverPreEl 并以纯 GPU transform 缩放滑移（正方形等比零畸变，零每帧重排与阴影重绘） */
            if (coverPreEl && dstRaw.cover) {
                if (coverSrcShadowEl) coverSrcShadowEl.remove();
                const rawDstShadow = dstRaw.cover.shadow || 'none';
                const dstFilter = dstRaw.cover.filter || 'none';
                const srcFilter = fromSnap.cover.filter || 'none';
                const r0 = clampRect(fromSnap.cover.rect, 2);
                const r1 = clampRect(dstRaw.cover.rect, 2);
                const dstRadius = dstRaw.cover.radius || dstRaw.cover.cs.borderRadius || fromSnap.cover.radius;
                const dx = r0.left - r1.left;
                const dy = r0.top - r1.top;
                const sx = r0.width / Math.max(1, r1.width);
                const sy = r0.height / Math.max(1, r1.height);
                layer.appendChild(coverPreEl);
                coverPreEl.style.left = `${r1.left}px`;
                coverPreEl.style.top = `${r1.top}px`;
                coverPreEl.style.width = `${r1.width}px`;
                coverPreEl.style.height = `${r1.height}px`;
                coverPreEl.style.borderRadius = dstRadius;
                coverPreEl.style.boxShadow = rawDstShadow;
                coverPreEl.style.transformOrigin = 'top left';
                if (dstFilter !== 'none') coverPreEl.style.filter = dstFilter;
                else if (srcFilter !== 'none') coverPreEl.style.filter = srcFilter;
                else coverPreEl.style.filter = 'none';
                const dstSrc = dstRaw.cover.el.currentSrc || dstRaw.cover.el.getAttribute('src') || '';
                if (!coverPreEl.src && dstSrc) coverPreEl.src = dstSrc;
                _morphAnims.push(coverPreEl.animate(
                    [
                        { transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`, opacity: 1 },
                        { transform: 'translate3d(0, 0, 0) scale(1, 1)', opacity: 1 },
                    ],
                    { duration: dur, easing: ease, fill: 'forwards' }
                ));
            } else {
                if (coverSrcShadowEl) coverSrcShadowEl.remove();
                if (coverPreEl) coverPreEl.remove();
            }

            /* 2. 歌名与歌手：复用首帧批量读取的真实坐标与样式（零帧内强制重排） */
            const srcTitleText = (fromSnap.meta?.title || '').trim();
            const srcArtistText = (fromSnap.meta?.artist || '').trim();
            const makeExactTextNode = (rect, csOrStyle, text, alignOverride = '') => {
                if (!rect || !text) return null;
                const el = document.createElement('div');
                const css = typeof csOrStyle === 'string'
                    ? csOrStyle
                    : `font-family:${csOrStyle.fontFamily};font-size:${csOrStyle.fontSize};font-weight:${csOrStyle.fontWeight};line-height:${csOrStyle.lineHeight};letter-spacing:${csOrStyle.letterSpacing};color:${csOrStyle.color};text-align:${csOrStyle.textAlign};`;
                el.textContent = text;
                el.style.cssText = `position:fixed;margin:0;padding:0;box-sizing:border-box;pointer-events:none;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;${css}${alignOverride ? `text-align:${alignOverride};` : ''}`;
                layer.appendChild(el);
                return el;
            };
            const morphTextPair = (srcRect, srcStyle, srcText, dstEl, dstRect, dCs, fallbackAlign = 'left') => {
                if (!dstEl || !dstRect || !dCs) return;
                const txt = (dstEl.textContent || srcText || '').trim();
                if (!txt) return;
                const dAlign = dCs.textAlign === 'center' && dstRect.width > 120 ? fallbackAlign : dCs.textAlign;
                if (isCardTransition && srcRect && srcStyle) {
                    const outEl = makeExactTextNode(srcRect, srcStyle, srcText || txt, fallbackAlign);
                    if (outEl) {
                        _morphAnims.push(outEl.animate(
                            [
                                { transform: 'translate3d(0, 0, 0)', opacity: 1 },
                                { transform: 'translate3d(0, -4px, 0)', opacity: 0, offset: 0.36 },
                                { transform: 'translate3d(0, -4px, 0)', opacity: 0 },
                            ],
                            { duration: dur, easing: ease, fill: 'forwards' }
                        ));
                    }
                    const inEl = makeExactTextNode(dstRect, dCs, txt, dAlign);
                    if (inEl) {
                        _morphAnims.push(inEl.animate(
                            [
                                { transform: 'translate3d(0, 5px, 0)', opacity: 0 },
                                { transform: 'translate3d(0, 5px, 0)', opacity: 0, offset: 0.36 },
                                { transform: 'translate3d(0, 0, 0)', opacity: 1 },
                            ],
                            { duration: dur, easing: ease, fill: 'forwards' }
                        ));
                    }
                } else if (srcRect) {
                    const node = makeExactTextNode(dstRect, dCs, txt, dAlign);
                    if (node) {
                        const dx = srcRect.left - dstRect.left;
                        const dy = srcRect.top - dstRect.top;
                        _morphAnims.push(node.animate(
                            [
                                { transform: `translate3d(${dx}px, ${dy}px, 0)`, opacity: 1 },
                                { transform: 'translate3d(0, 0, 0)', opacity: 1 },
                            ],
                            { duration: dur, easing: ease, fill: 'forwards' }
                        ));
                    }
                }
            };
            if (fromSnap.meta && dstRaw.meta) {
                morphTextPair(fromSnap.meta.titleRect, fromSnap.meta.titleStyle, srcTitleText, dstTitleEl, dstTitleRect, dstTitleCs, 'left');
                morphTextPair(fromSnap.meta.artistRect, fromSnap.meta.artistStyle, srcArtistText, dstArtistEl, dstArtistRect, dstArtistCs, 'left');
            }

            /* 3. 上一曲 / 播放 / 下一曲：目标外观静态落位 + 纯 GPU transform 平滑滑移（零每帧重绘） */
            const morphButton = (srcP, dstP) => {
                if (!srcP || !dstP || !dstP.rect) return;
                const dBg = dstP.cs.backgroundColor || srcP.bg;
                const dSh = dstP.cs.boxShadow && dstP.cs.boxShadow !== 'none' ? dstP.cs.boxShadow : (srcP.shadow || 'none');
                const dCol = dstP.cs.color || srcP.color;
                morphBox(
                    srcP,
                    dstP,
                    () => {
                        const btn = document.createElement('div');
                        btn.style.cssText = `display:flex;align-items:center;justify-content:center;position:relative;overflow:hidden;background:${dBg};color:${dCol};box-shadow:${dSh};`;
                        const ico = document.createElement('div');
                        ico.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;';
                        ico.innerHTML = dstP.el.innerHTML || srcP.html;
                        btn.appendChild(ico);
                        return btn;
                    }
                );
            };
            morphButton(fromSnap.prev, dstRaw.prev);
            morphButton(fromSnap.play, dstRaw.play);
            morphButton(fromSnap.next, dstRaw.next);

            /* 4. 进度条：目标底色静态落位 + 纯 GPU transform 平滑过渡 */
            if (fromSnap.prog && dstRaw.prog) {
                const dTrBg = dstRaw.prog.cs.backgroundColor || fromSnap.prog.rawBg || fromSnap.prog.bg;
                morphBox(
                    fromSnap.prog,
                    dstRaw.prog,
                    (srcTr, dstTr) => {
                        const tr = document.createElement('div');
                        tr.className = dstTr.el.className;
                        tr.style.background = dTrBg;
                        tr.style.overflow = 'visible';
                        tr.style.setProperty('--md-prog-surface-bg', dstProgSurfaceBg);
                        tr.innerHTML = dstTr.el.innerHTML;
                        const cloneFill = tr.querySelector('.aria-ws-prog-fill, .bottom-progress-bar, .progress-bar, #ariaWsProgFill, #bottomProgressBar, #progress');
                        if (dstFillCs && cloneFill) {
                            cloneFill.style.width = dstFillWidthStr;
                            cloneFill.style.backgroundColor = dstFillCs.backgroundColor;
                            cloneFill.style.setProperty('--m3e-track-w', `${dstTr.rect.width}px`);
                            const waveLayer = cloneFill.querySelector('.m3e-wave-layer');
                            if (waveLayer && document.body.classList.contains('aria-ws-playing') && document.documentElement.getAttribute('data-aria-mod-wavy') === '1') {
                                waveLayer.style.transition = 'none';
                                waveLayer.style.opacity = '1';
                                waveLayer.style.transform = 'translateY(-50%) scaleY(1)';
                            }
                            const flatChorus = cloneFill.querySelector('.m3e-flat-chorus');
                            if (flatChorus && document.body.classList.contains('aria-ws-playing') && document.documentElement.getAttribute('data-aria-mod-wavy') === '1') {
                                flatChorus.style.transition = 'none';
                                flatChorus.style.opacity = '0';
                            }
                            /* 同步波形 CSS 动画相位与 running 状态，避免过渡期静止或跳相 */
                            const dstWave = cloneFill.querySelector('.m3e-wave-inner');
                            if (dstWave && document.body.classList.contains('aria-ws-playing')) {
                                dstWave.style.animationPlayState = 'running';
                                const waveRail = /** @type {HTMLElement|null} */ (dstWave.querySelector('.m3e-chorus-rail'));
                                if (waveRail) waveRail.style.animationPlayState = 'running';
                                if (liveWavePhaseMs !== null) {
                                    dstWave.style.animationDelay = `${liveWavePhaseMs}ms`;
                                    if (waveRail) waveRail.style.animationDelay = `${liveWavePhaseMs}ms`;
                                }
                            }
                        }
                        return tr;
                    }
                );
            }

            /* 5. 当前时间 & 总时长：精确复制 width/height/textAlign，bar ↔ hub 1:1 滑移；card ↔ hub 原地交叉淡入淡出 */
            const morphTime = (aSnap, bItem) => {
                if (!aSnap || !bItem || !bItem.rect || !aSnap.text) return;
                const dCs = bItem.cs;
                if (isCardTransition) {
                    const outEl = document.createElement('span');
                    outEl.textContent = aSnap.text;
                    outEl.style.cssText = `position:fixed;margin:0;pointer-events:none;white-space:nowrap;box-sizing:border-box;font-variant-numeric:tabular-nums;color:${aSnap.color};left:${aSnap.rect.left}px;top:${aSnap.rect.top}px;width:${aSnap.rect.width}px;height:${aSnap.rect.height}px;text-align:${aSnap.textAlign || 'start'};font-size:${aSnap.fontSize || dCs.fontSize};font-weight:${dCs.fontWeight};line-height:${dCs.lineHeight};font-family:${dCs.fontFamily};`;
                    layer.appendChild(outEl);
                    _morphAnims.push(outEl.animate(
                        [{ opacity: 1 }, { opacity: 0, offset: 0.34 }, { opacity: 0 }],
                        { duration: dur, easing: ease, fill: 'forwards' }
                    ));
                    const inEl = document.createElement('span');
                    inEl.textContent = (bItem.el.textContent || aSnap.text).trim();
                    inEl.style.cssText = `position:fixed;margin:0;pointer-events:none;white-space:nowrap;box-sizing:border-box;font-family:${dCs.fontFamily};font-size:${dCs.fontSize};font-weight:${dCs.fontWeight};font-variant-numeric:tabular-nums;line-height:${dCs.lineHeight};color:${dCs.color};text-align:${dCs.textAlign};left:${bItem.rect.left}px;top:${bItem.rect.top}px;width:${bItem.rect.width}px;height:${bItem.rect.height}px;`;
                    layer.appendChild(inEl);
                    _morphAnims.push(inEl.animate(
                        [{ opacity: 0 }, { opacity: 0, offset: 0.36 }, { opacity: 1 }],
                        { duration: dur, easing: ease, fill: 'forwards' }
                    ));
                    return;
                }
                const el = document.createElement('span');
                el.textContent = (bItem.el.textContent || aSnap.text).trim();
                el.style.cssText = `position:fixed;margin:0;pointer-events:none;white-space:nowrap;box-sizing:border-box;font-family:${dCs.fontFamily};font-size:${dCs.fontSize};font-weight:${dCs.fontWeight};font-variant-numeric:tabular-nums;line-height:${dCs.lineHeight};color:${dCs.color};text-align:${dCs.textAlign};left:${bItem.rect.left}px;top:${bItem.rect.top}px;width:${bItem.rect.width}px;height:${bItem.rect.height}px;`;
                layer.appendChild(el);
                const dx = aSnap.rect.left - bItem.rect.left;
                const dy = aSnap.rect.top - bItem.rect.top;
                const ta = el.animate(
                    [
                        { transform: `translate3d(${dx}px, ${dy}px, 0)`, opacity: 0.92 },
                        { transform: 'translate3d(0, 0, 0)', opacity: 1 },
                    ],
                    { duration: dur, easing: ease, fill: 'forwards' }
                );
                _morphAnims.push(ta);
            };
            morphTime(fromSnap.curTime, dstRaw.curTime);
            morphTime(fromSnap.durTime, dstRaw.durTime);

            /* 等待动画真正抵达最后一帧（100% 0.0px 接棒，不再因 rAF 延迟提前 16ms 撕下动画层导致漂移！） */
            const finishMorph = () => {
                if (_morphLayer !== layer) return;
                document.body.classList.add('aria-bar-morph-snap');
                document.body.classList.remove('aria-bar-morphing');
                if (!toHub) {
                    document.body.classList.remove('aria-bar-extras-in');
                    requestAnimationFrame(() => document.body.classList.add('aria-bar-extras-in'));
                }
                requestAnimationFrame(() => {
                    if (_morphLayer === layer) {
                        layer.remove();
                        _morphLayer = null;
                        _morphAnims = [];
                    }
                    requestAnimationFrame(() => {
                        document.body.classList.remove('aria-bar-morph-snap', 'aria-bar-morph-card');
                    });
                });
                if (!toHub) {
                    window.setTimeout(() => document.body.classList.remove('aria-bar-extras-in'), 340);
                }
            };
            _morphCleanupTimer = window.setTimeout(finishMorph, dur + 120);
            shellAnim.finished.then(() => {
                if (_morphCleanupTimer) { clearTimeout(_morphCleanupTimer); _morphCleanupTimer = 0; }
                finishMorph();
            }).catch((err) => logCatch(TAG, err));
        });
    }

    // The live editor occupies a workspace route but still needs the active player.
    function syncStageVisibility() {
        const snapshot = router.snapshot();
        const editing = snapshot.route === 'studio' && document.body.classList.contains('a4-studio-live');
        const occluded = snapshot.inHub && !editing;
        document.body.classList.toggle('aria-hub-open', occluded);
        setStageOccluded(occluded);
    }

    router.subscribe((snap) => {
        if (snap.route !== 'playlists' && Aria.__playlistBackToRoute) {
            Aria.__playlistBackToRoute = '';
        }
        const prevInHub = lastInHub;
        const nextInHub = Boolean(snap.inHub);
        const crossingSpace = prevInHub !== nextInHub;
        const barSnap = crossingSpace ? snapshotPair(prevInHub) : null;
        lastInHub = nextInHub;
        syncStageVisibility();
        if (barSnap) {
            launchBarContainerMorph(barSnap, nextInHub);
        }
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

    /* 底栏点击左侧封面/歌名回舞台（未选歌也直接进入播放页） */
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

    byId('ariaGlobalSearchMicBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        navigateTo('recognize');
    });
    byId('ariaWsFavBtn')?.addEventListener('click', () => commands.playback.toggleFavorite());
    byId('ariaWsPrevBtn')?.addEventListener('click', () => commands.playback.previous());
    byId('ariaWsPlayBtn')?.addEventListener('click', () => {
        if (!window.currentSongData && !commands.queue.getTracks().length && !audio?.currentSrc) {
            Aria.workspaceHub?.focusSearch();
        } else commands.playback.toggle();
    });
    byId('ariaWsNextBtn')?.addEventListener('click', () => commands.playback.next());
    byId('ariaWsQueueBtn')?.addEventListener('click', () => {
        commands.panels.toggle('queue');
    });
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
            invalidateRailMetrics();
            syncRailIndicator({ animate: false });
            syncAllSegmentedHosts({ animate: false, forceLayout: true });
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
        return '';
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
    let lastWsVolState = null;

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
        const volState = muted ? 'mute' : (pct <= 50 ? 'low' : 'high');
        if (btn && lastWsVolState !== volState) {
            lastWsVolState = volState;
            btn.innerHTML = volState === 'mute' ? ICON_VOL_MUTE : (volState === 'low' ? ICON_VOL_LOW : ICON_VOL);
        }
    }
    Aria.__syncBottomBarVolume = syncBottomBarVolume;

    let _wsLyricExitTimer = 0;
    function setBottomBarLyric(lyricEl, nextText) {
        if (!lyricEl) return;
        const next = String(nextText || '');
        const prev = lyricEl.textContent || '';
        if (prev === next) return;
        const slot = lyricEl.parentElement;
        const canAnim = Boolean(
            slot
            && prev
            && next
            && document.body.classList.contains('aria-hub-open')
            && !document.documentElement.classList.contains('is-software-renderer')
            && !document.body.classList.contains('perf-low')
            && !document.body.classList.contains('perf-minimal')
        );
        if (!canAnim) {
            lyricEl.classList.remove('is-entering');
            lyricEl.textContent = next;
            return;
        }
        if (_wsLyricExitTimer) {
            clearTimeout(_wsLyricExitTimer);
            _wsLyricExitTimer = 0;
        }
        slot.querySelectorAll('.aria-ws-now-lyric-exit').forEach((n) => n.remove());
        const exitEl = document.createElement('span');
        exitEl.className = 'aria-ws-now-lyric-exit';
        exitEl.setAttribute('aria-hidden', 'true');
        exitEl.textContent = prev;
        slot.insertBefore(exitEl, lyricEl);
        lyricEl.textContent = next;
        lyricEl.classList.remove('is-entering');
        requestAnimationFrame(() => {
            if (lyricEl.isConnected) lyricEl.classList.add('is-entering');
        });
        _wsLyricExitTimer = window.setTimeout(() => {
            _wsLyricExitTimer = 0;
            exitEl.remove();
            lyricEl.classList.remove('is-entering');
        }, 360);
    }

    function syncBottomBarNowPlaying() {
        const song = (typeof window !== 'undefined' && window.currentSongData) || null;
        const titleEl = byId('ariaWsNowTitle');
        const artistEl = byId('ariaWsNowArtist');
        const coverEl = /** @type {HTMLImageElement|null} */ (byId('ariaWsNowCover'));
        const lyricEl = byId('ariaWsNowLyric');
        const playBtn = byId('ariaWsPlayBtn');

        const title = song?.title || song?.name || song?.song || tx('未选择歌曲');
        const artist = song?.artist || song?.singer || '';
        const coverSrc = song?.cover || song?.coverUrl || DEFAULT_COVER_SVG;
        byId('ariaWsNowLeft')?.classList.toggle('is-empty', !song);

        if (titleEl && titleEl.textContent !== title) titleEl.textContent = title;
        if (artistEl && artistEl.textContent !== artist) artistEl.textContent = artist;
        if (coverEl && coverEl.getAttribute('src') !== coverSrc) coverEl.src = coverSrc;

        const lyricStr = song ? readCurrentLyricText() : '';
        setBottomBarLyric(lyricEl, lyricStr);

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
        setBottomBarLyric(lyricEl, lyricStr);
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
            const before = router.snapshot();
            if (before.route === route) return;
            const dir = resolveNavDirection(lastRenderedRoute, route);
            lastRenderedRoute = route;
            document.body.classList.toggle('aria-hub-subpage', Boolean(ROUTE_META[route]?.isSubpage));
            applyingRoute = true;
            try {
                closeOtherHubOverlays(id, dir);
                replayPageEnter(id, dir);
                requestAnimationFrame(() => syncSegmentedHostsInOverlay(id, { animate: false }));
                lastScrollTargetOverlayId = id;
                if (before.route === 'artist' && before.prev?.route === route) {
                    const prevSnap = router.back();
                    renderedEntries.set(id, pageKey(route, prevSnap.current?.query, prevSnap.current?.detailKey));
                } else {
                    renderedEntries.set(id, pageKey(route, '', ''));
                    router.navigate(route);
                }
            } finally {
                queueMicrotask(() => { applyingRoute = false; });
            }
        } else {
            const closing = byId(id);
            const closingPane = closing?.querySelector(':scope > .search-modal, :scope > .artist-modal, :scope > .audio-recognize-modal, :scope > .settings-panel');
            if (closingPane) closingPane.classList.remove('aria-ws-page-enter');
            const anyLeft = HUB_OVERLAY_IDS.some((oid) => isOverlayVisible(oid));
            if (!anyLeft && router.snapshot().inHub) {
                // 页面自身的关闭按钮也返回来源页，不把舞台再压入历史。
                const snap = router.snapshot();
                applyHistorySnap(snap.canGoBack ? router.back() : router.toStage(), 'back', true);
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
            /* 1. 由 ui/overlay.js 托管的模态确认/输入弹窗、控制面板下拉菜单与导演设置弹窗优先消费 Escape */
            if (overlayDepth() > 0) return;
            if (document.querySelector('.a4-dd-menu.is-open')) return;
            if (byId('a4DirectorSettingsOverlay')?.classList.contains('visible')) return;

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

            const panel = commands.panels.state();
            if (panel?.open && !panel.pinned) {
                e.preventDefault();
                e.stopImmediatePropagation();
                commands.panels.close();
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
                || Boolean(document.querySelector('.aria-dialog-overlay, .aria-modal-backdrop.visible, #viewModeOverlay.visible, #colorPickerOverlay.visible, #eqOverlay.visible, #eqPanel.visible, #ariaStemMixerPanel.visible, #ctxMenu.visible, #plmPanel.visible, #vfxRecipeOverlay.visible, #lyricSearchOverlay.visible, #lyricPosterOverlay.visible, #aiModelsOverlay.visible, #aiTestResultOverlay.visible, #lyricSourceOverlay.visible, #playSourceOverlay.visible, #lyricDownloadOverlay.visible, #sleepTimerOverlay.visible, #selfhostQrOverlay.visible, #diagnosticsOverlay.visible, #addToPlaylistOverlay.visible, #importPlaylistOverlay.visible, #createPlaylistModalOverlay.visible, #desktopWidgetsOverlay.visible, #ariaMvExportOverlay.visible, #ariaLyricNotesOverlay.visible, #ariaRoomOverlay.visible, #a4DirectorSettingsOverlay.visible'));
            if (router.snapshot().inHub && !hasBlockingModalOpen() && !hasTopModal) {
                e.preventDefault();
                e.stopImmediatePropagation();
                goBack();
            }
        }
    }, true);

    window.addEventListener('aria:languagechange', () => {
        syncShellText();
        renderSubbar(router.snapshot());
        invalidateRailMetrics();
        syncRailIndicator({ animate: false });
        syncAllSegmentedHosts({ animate: false, forceLayout: true });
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
            /* 保留索引 0 的 stage，避免启动后点返回把 stage 追加到末尾导致前进按钮失效 */
            const snap = router.navigate(saved);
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
    Aria.__returnFromPlaylistDetail = () => {
        Aria.__playlistBackToRoute = '';
        if (router.snapshot().canGoBack) {
            captureCurrentScroll();
            applyHistorySnap(router.back(), 'back', true);
        } else {
            navigateTo('home');
        }
    };

    registerCommandHandlers({
        navigate: (route, opts) => navigateTo(route, opts),
        openStudio: (mode) => navigateTo('studio', mode ? { subTitle: String(mode) } : {}),
        openHome: () => navigateTo('home'),
    });

    Aria.set('workspaceHub', {
        router,
        syncStageVisibility,
        toStage: () => navigateTo('stage'),
        back: goBack,
        forward: goForward,
        pushDetail,
        popDetail,
        setDetailData,
        registerDetailRestorer(route, fn) {
            if (route && typeof fn === 'function') detailRestorers.set(route, fn);
        },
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
