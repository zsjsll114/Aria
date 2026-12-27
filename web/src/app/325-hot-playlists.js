/* ============================================================
 * app/325-hot-playlists.js — 首页「热门歌单」页面（多平台分类广场 + 歌单详情播控）
 *
 * 与服务层分工：
 *  · services/hotPlaylistsApi.js：纯本机自建代理请求与三平台数据归一化（网易云/QQ/酷狗）
 *  · 本分片：自挂载 #hotPlaylistsOverlay、接入 Workspace Hub「发现 → 热门歌单」、
 *            提供分类筛选、分页加载、封面快播、歌单详情播放/收藏入本地歌单与空闲预热。
 * ============================================================ */
import Aria from './000-aria-ns.js';
import { state } from '../infrastructure/state.js';
import { getFavorites, makeSongKey, setHint, toggleFavCore } from './120-search-results.js';
import { getPlaylists, renderPlaylistsView, savePlaylists } from './130-playlists.js';
import { loadOnlineSong } from './175-track-index-online.js';
import { buildCollectionQueue, enqueueTrack } from '../core/playlistQueue.js';
import { translatePhrase } from '../core/i18n.js';
import {
    clearHotPlaylistsCache,
    DEFAULT_HOT_CATEGORIES,
    fetchHotPlaylistCategories,
    fetchHotPlaylistDetail,
    fetchHotPlaylists,
    formatPlayCount,
    HOT_PLAYLIST_SOURCE_LABELS,
    HOT_PLAYLIST_SOURCES,
} from '../services/hotPlaylistsApi.js';
import {
    EXTRA_SOURCE_LABELS,
    fetchExtraSourcePlaylists,
    fetchExtraSourcePlaylistTracks,
    isExtraSource,
    isPlatformEnabledCached,
} from '../services/extraSourcesApi.js';
import { collectCoverUrls, preloadImages, registerRoutePrewarmer } from '../services/hubPreloader.js';
import { logCatch, logWarn } from '../services/log.js';
import { esc } from '../utils/formatters.js';
import { bindUniversalSleeveEffects, enhanceDetailContainer, mountUniversalGalleryControls } from '../ui/playlistDetailShell.js';
import { pickDeterministicRgb, rgbTupleToCssVar } from '../core/playlistGallery.js';
import { sourceTabInnerHtml } from '../utils/platformIcons.js';

const TAG = 'hotPlaylists';
const OVERLAY_ID = 'hotPlaylistsOverlay';

const ICONS = Object.freeze({
    close: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    play: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.69L9.54 5.98A.998.998 0 0 0 8 6.82z"/></svg>',
    headphones: '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>',
    back: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>',
    save: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>',
    music: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
    next: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4l8 5-8 5V4z"/><line x1="15" y1="6" x2="21" y2="6"/><line x1="15" y1="12" x2="21" y2="12"/><line x1="5" y1="18" x2="21" y2="18"/></svg>',
    queue: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5v14l11-7z"/></svg>',
});

/** @param {string} zh */
function tx(zh) {
    try { return translatePhrase(zh); } catch (e) { logCatch(TAG, e); return zh; }
}

/** @param {string} id */
function byId(id) {
    return typeof document !== 'undefined' ? document.getElementById(id) : null;
}

/** @param {number} sec */
function formatDur(sec) {
    const n = Number(sec);
    if (!Number.isFinite(n) || n <= 0) return '';
    const s = Math.round(n);
    const mm = Math.floor(s / 60);
    const ss = s % 60;
    return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

const EXTRA_PLAYLIST_SOURCES = ['bodian', 'qishui', 'ytmusic', 'spotify', 'apple', 'feiniu', 'navidrome'];

/** @param {string} src */
function sourceLabelOf(src) {
    return HOT_PLAYLIST_SOURCE_LABELS[src] || EXTRA_SOURCE_LABELS[src] || src;
}

const CANONICAL_CORE_SOURCES = ['qq', 'netease', 'kugou'];

function orderedSources() {
    const baseCore = CANONICAL_CORE_SOURCES.filter((s) => HOT_PLAYLIST_SOURCES.includes(s));
    const coreEnabled = baseCore.filter((s) => isPlatformEnabledCached(s));
    const extrasEnabled = EXTRA_PLAYLIST_SOURCES.filter((s) => isPlatformEnabledCached(s));
    const merged = [...coreEnabled, ...extrasEnabled];
    return merged.length ? merged : baseCore;
}

const hpState = {
    source: /** @type {string} */ ('netease'),
    sourceChosen: false,
    view: /** @type {'grid'|'detail'} */ ('grid'),
    categoryId: '',
    categories: /** @type {Array<{ id: string, name: string }>} */ ([]),
    playlists: /** @type {Array<any>} */ ([]),
    page: 1,
    batchSeed: 0,
    hasMore: false,
    loading: false,
    loadingMore: false,
    error: '',
    activeCard: /** @type {any} */ (null),
    detailTracks: /** @type {Array<any>} */ ([]),
    detailLoading: false,
    detailError: '',
    lastReturnId: '',
    reqSeq: 0,
    renderedGridSig: '',
};

function defaultCategoryFor(src) {
    if (isExtraSource(src)) return '全部';
    const defs = DEFAULT_HOT_CATEGORIES[src];
    return (defs && defs[0] && defs[0].id) || '全部';
}

function ensureOverlayMounted() {
    if (typeof document === 'undefined' || !document.body) return null;
    let ov = byId(OVERLAY_ID);
    if (ov) return ov;

    ov = document.createElement('div');
    ov.className = 'search-overlay';
    ov.id = OVERLAY_ID;
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-label', tx('热门歌单'));

    ov.innerHTML = `
        <div class="search-modal">
            <div class="search-modal-header">
                <span class="stats-title" id="hpPageTitle">${esc(tx('热门歌单'))}</span>
                <div class="source-toggle hp-source-toggle" id="hpSourceTabs"></div>
                <button class="search-close" id="hpCloseBtn" type="button" aria-label="${esc(tx('关闭'))}">${ICONS.close}</button>
            </div>
            <div class="hp-body" id="hpBody"></div>
        </div>
    `;
    document.body.appendChild(ov);

    ov.addEventListener('click', (e) => {
        if (e.target === ov) closeHub();
    });
    byId('hpCloseBtn')?.addEventListener('click', closeHub);

    return ov;
}

const hpScrollBySrc = new Map();
let hpPendingSourceFx = false;
let hpPrevCovers = [];

function renderSourceTabs() {
    const host = byId('hpSourceTabs');
    if (!host) return;
    const order = orderedSources();
    if (!order.includes(hpState.source)) {
        hpState.source = order[0] || 'netease';
        hpState.categoryId = defaultCategoryFor(hpState.source);
    }
    const existing = Array.from(host.querySelectorAll('.source-btn[data-hpsrc]'));
    const sameOrder = existing.length === order.length
        && existing.every((b, idx) => b.getAttribute('data-hpsrc') === order[idx]);
    if (sameOrder) {
        existing.forEach((b) => {
            const s = b.getAttribute('data-hpsrc');
            b.classList.toggle('active', s === hpState.source);
        });
        return;
    }
    host.innerHTML = order
        .map((s) => `<button type="button" class="source-btn${s === hpState.source ? ' active' : ''}" data-hpsrc="${esc(s)}">${sourceTabInnerHtml(s, sourceLabelOf(s))}</button>`)
        .join('');
    host.querySelectorAll('.source-btn[data-hpsrc]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const next = btn.getAttribute('data-hpsrc');
            if (!next || (!HOT_PLAYLIST_SOURCES.includes(next) && !isExtraSource(next))) return;
            if (next === hpState.source && hpState.view === 'grid' && !hpState.error) return;
            const curBody = byId('hpBody');
            if (curBody && hpState.view === 'grid') {
                hpScrollBySrc.set(hpState.source, curBody.scrollTop || 0);
                hpPrevCovers = Aria.inkImage?.capturePrevCovers?.(curBody, 120) || [];
            }
            hpState.source = next;
            hpState.sourceChosen = true;
            hpState.view = 'grid';
            hpState.activeCard = null;
            hpState.categoryId = defaultCategoryFor(next);
            hpState.page = 1;
            hpPendingSourceFx = true;
            renderSourceTabs();
            loadGrid(false);
        });
    });
}

function openSelfhostSettingsTab() {
    if (Aria.workspaceHub && typeof Aria.workspaceHub.openRoute === 'function') {
        Aria.workspaceHub.openRoute('settings');
    } else {
        byId('openSettingsBtn')?.click();
    }
    setTimeout(() => {
        try {
            if (typeof window !== 'undefined' && typeof window.switchSettingsTab === 'function') {
                window.switchSettingsTab('selfhost');
            }
        } catch (e) { logCatch(TAG, e); }
    }, 80);
}

function playTrackList(tracks, startIdx = 0) {
    if (!Array.isArray(tracks) || !tracks.length) return;
    const fallbackSrc = hpState.source === 'qq' ? 'tencent' : hpState.source;
    const q = buildCollectionQueue(tracks, startIdx, fallbackSrc);
    if (!q.playlist.length) return;
    try {
        state.playlist = q.playlist;
        state.currentTrackIndex = q.currentTrackIndex;
    } catch (e) { logCatch(TAG, e); }
    const first = q.playlist[q.currentTrackIndex] || q.playlist[0];
    if (first) {
        loadOnlineSong(first, true).catch((e) => logWarn(TAG, '[HotPlaylists] 播放失败:', e));
        if (typeof window !== 'undefined' && typeof window.recordRecentPlay === 'function') {
            try { window.recordRecentPlay(first); } catch (e) { logCatch(TAG, e); }
        }
    }
    if (typeof setHint === 'function') {
        setHint(`${tx('播放全部')}：${q.playlist.length}`);
    }
}

function playSingleTrack(track) {
    if (!track) return;
    loadOnlineSong(track).catch((e) => logWarn(TAG, '[HotPlaylists] 单曲播放失败:', e));
    if (typeof window !== 'undefined' && typeof window.recordRecentPlay === 'function') {
        try { window.recordRecentPlay(track); } catch (e) { logCatch(TAG, e); }
    }
}

function playNextTrack(track) {
    if (!track) return;
    const fallbackSrc = track.source || (hpState.source === 'qq' ? 'tencent' : hpState.source);
    if (typeof Aria.enqueuePlayNextTrack === 'function') {
        const res = Aria.enqueuePlayNextTrack(track, fallbackSrc);
        if (typeof setHint === 'function' && res && res.message) setHint(res.message);
        return;
    }
    enqueueOneTrack(track);
}

function enqueueOneTrack(track) {
    if (!track) return;
    const fallbackSrc = track.source || (hpState.source === 'qq' ? 'tencent' : hpState.source);
    try {
        const list = Array.isArray(state.playlist) ? state.playlist : [];
        const res = enqueueTrack(list, track, fallbackSrc);
        state.playlist = list;
        if (typeof setHint === 'function') {
            if (res.added) setHint('已加入当前播放队列');
            else if (res.duplicate) setHint('已在当前播放队列中');
        }
    } catch (e) { logCatch(TAG, e); }
}

function saveHotPlaylistToLocal(card, tracks) {
    if (!card || !Array.isArray(tracks) || !tracks.length) return;
    try {
        const list = getPlaylists();
        const name = card.title || '热门歌单';
        const existing = list.find((p) => p && p.name === name);
        if (existing) {
            if (typeof setHint === 'function') setHint(tx('已收藏过该歌单'));
            return;
        }
        const songs = tracks.map((t) => ({
            id: t.id,
            mid: t.mid || '',
            hash: t.hash || '',
            title: t.title || t.song || '',
            artist: t.artist || t.singer || '',
            cover: t.cover || '',
            source: t.source || (hpState.source === 'qq' ? 'tencent' : hpState.source),
            interval: t.interval || 0,
        }));
        list.unshift({
            id: `hp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            name,
            cover: card.cover || (songs[0] && songs[0].cover) || '',
            songs,
            createdAt: Date.now(),
        });
        savePlaylists(list);
        try { renderPlaylistsView(); } catch (e) { logCatch(TAG, e); }
        if (typeof setHint === 'function') setHint(tx('已收藏到我的歌单'));
    } catch (e) {
        logCatch(TAG, e);
    }
}

function renderGridView() {
    const body = byId('hpBody');
    if (!body) return;
    const cats = isExtraSource(hpState.source)
        ? []
        : (hpState.categories.length ? hpState.categories : [...(DEFAULT_HOT_CATEGORIES[hpState.source] || [])]);

    const chipsHtml = cats.length ? `
        <div class="hp-chips" id="hpChips">
            ${cats.map((c) => `
                <button type="button" class="hp-chip${c.id === hpState.categoryId ? ' active' : ''}" data-hpcat="${esc(c.id)}">${esc(c.name)}</button>
            `).join('')}
            <button type="button" class="hp-chip" id="hpRotateBatchBtn" title="${esc(tx('换一批推荐歌单'))}">↻ ${esc(tx('换一批'))}</button>
        </div>
    ` : '';

    if (hpState.loading && !hpState.playlists.length) {
        if (hpPendingSourceFx) body.scrollTop = 0;
        const chipsSkel = !cats.length && Aria.__skeleton ? Aria.__skeleton('chips', 8) : chipsHtml;
        const skel = Aria.__skeleton ? Aria.__skeleton('sleeve-cards', 10, { showUniBar: true }) : `<div class="hp-state-box"><div class="hp-state-sub">${esc(tx('正在加载热门歌单…'))}</div></div>`;
        body.setAttribute('aria-busy', 'true');
        body.innerHTML = chipsSkel + skel;
        bindChipClicks(body);
        return;
    }
    body.removeAttribute('aria-busy');

    if (hpState.error && !hpState.playlists.length) {
        const platLabel = sourceLabelOf(hpState.source);
        body.innerHTML = chipsHtml + `
            <div class="hp-state-box">
                <div class="hp-state-title">${esc(tx('暂未获取到热门歌单'))}</div>
                <div class="hp-state-sub">${esc(platLabel)} · ${esc(hpState.error)}</div>
                <div class="hp-state-actions">
                    <button type="button" class="hp-action-btn is-primary" id="hpRetryBtn">${esc(tx('重新加载'))}</button>
                    <button type="button" class="hp-action-btn" id="hpGotoSelfhostBtn">${esc(tx('前往自建服务设置'))}</button>
                </div>
            </div>
        `;
        bindChipClicks(body);
        byId('hpRetryBtn')?.addEventListener('click', () => loadGrid(true));
        byId('hpGotoSelfhostBtn')?.addEventListener('click', openSelfhostSettingsTab);
        return;
    }

    if (!hpState.playlists.length) {
        body.innerHTML = chipsHtml + `
            <div class="hp-state-box">
                <div class="hp-state-title">${esc(tx('暂未获取到热门歌单'))}</div>
                <div class="hp-state-actions">
                    <button type="button" class="hp-action-btn is-primary" id="hpRetryBtn">${esc(tx('重新加载'))}</button>
                </div>
            </div>
        `;
        bindChipClicks(body);
        byId('hpRetryBtn')?.addEventListener('click', () => loadGrid(true));
        return;
    }

    const cardsHtml = hpState.playlists.map((card, i) => {
        const playStr = formatPlayCount(card.playCount);
        const subParts = [];
        if (card.creator) subParts.push(card.creator);
        if (card.trackCount > 0) subParts.push(`${card.trackCount} 首`);
        const subText = subParts.join(' · ');
        const coverHtml = card.cover
            ? `<div class="hp-card-ph">${ICONS.music}</div><img class="hp-card-cover pl-art-img is-overlay" src="${esc(card.cover)}" alt="" loading="lazy" decoding="async" onerror="this.style.display='none'">`
            : `<div class="hp-card-ph">${ICONS.music}</div>`;
        const auraRgb = rgbTupleToCssVar(pickDeterministicRgb(card.title || card.id || String(i)));
        return `
            <article class="hp-card pl-sleeve-card" data-hpidx="${i}" tabindex="0" role="button" aria-label="${esc(card.title)}" style="--card-aura-rgb:${auraRgb};">
                <div class="pl-sleeve-inner">
                    <div class="pl-sleeve-stage">
                        <div class="pl-sleeve-art hp-card-cover-wrap">
                            ${coverHtml}
                            <div class="pl-sleeve-glint" aria-hidden="true"></div>
                            ${playStr ? `<span class="hp-card-plays">${ICONS.headphones}<span>${esc(playStr)}</span></span>` : ''}
                            <button type="button" class="hp-card-quickplay" data-hpquick="${i}" title="${esc(tx('立即播放歌单'))}" aria-label="${esc(tx('立即播放歌单'))}">${ICONS.play}</button>
                        </div>
                    </div>
                    <div class="pl-sleeve-body">
                        <div class="pl-sleeve-head">
                            <div class="hp-card-title pl-sleeve-title">${esc(card.title)}</div>
                            ${subText ? `<div class="hp-card-sub pl-sleeve-meta">${esc(subText)}</div>` : ''}
                        </div>
                    </div>
                </div>
            </article>
        `;
    }).join('');

    const moreHtml = hpState.hasMore
        ? `<div class="hp-more-row"><button type="button" class="hp-more-btn" id="hpLoadMoreBtn"${hpState.loadingMore ? ' disabled' : ''}>${esc(hpState.loadingMore ? tx('正在加载热门歌单…') : tx('加载更多'))}</button></div>`
        : '';

    body.classList.remove('pl-detail-enhanced');
    body.classList.add('pl-uni-aura-host');
    body.innerHTML = `<div class="pl-uni-aura" aria-hidden="true"></div>${chipsHtml}<div class="hp-grid is-sleeve-grid" id="hpGrid">${cardsHtml}</div>${moreHtml}`;
    bindChipClicks(body);
    const hpGrid = byId('hpGrid');
    if (hpGrid) {
        bindUniversalSleeveEffects(hpGrid, { cardSelector: '.hp-card', coverSelector: '.hp-card-cover', auraHost: body });
        mountUniversalGalleryControls(body, hpGrid, {
            items: hpState.playlists.map((card) => {
                const playStr = formatPlayCount(card.playCount);
                const subParts = [];
                if (card.creator) subParts.push(card.creator);
                if (card.trackCount > 0) subParts.push(`${card.trackCount} 首`);
                if (playStr) subParts.push(playStr);
                return {
                    title: card.title,
                    subtitle: subParts.join(' · '),
                    badge: sourceLabelOf(card.source),
                    cover: card.cover || '',
                    description: card.description || '',
                };
            }),
            openLabel: tx('进入歌单'),
            onOpen: (i) => {
                const card = hpState.playlists[i];
                const cardEl = hpGrid.querySelector(`.hp-card[data-hpidx="${i}"]`);
                Aria.sharedTransition?.capture('pl-hero', cardEl?.querySelector('.hp-card-cover-wrap') || cardEl);
                if (card) openPlaylistDetail(card);
            },
            onQuickPlay: async (i) => {
                const card = hpState.playlists[i];
                if (!card) return;
                const res = isExtraSource(card.source)
                    ? await fetchExtraSourcePlaylistTracks(card.source, card.id, card.playlistSource || 4)
                        .then((r) => ({ ok: r.ok, tracks: r.list || [], err: r.err }))
                    : await fetchHotPlaylistDetail(card.source, card.id);
                if (res.ok && res.tracks.length) {
                    playTrackList(res.tracks, 0);
                } else if (typeof setHint === 'function') {
                    setHint(res.err || tx('该歌单暂无可播放曲目'));
                }
            },
        });
    }

    body.querySelectorAll('.hp-card').forEach((el) => {
        const idx = Number(el.getAttribute('data-hpidx'));
        el.addEventListener('click', (e) => {
            if (e.target && e.target.closest && e.target.closest('.hp-card-quickplay')) return;
            const card = hpState.playlists[idx];
            Aria.sharedTransition?.capture('pl-hero', el.querySelector('.hp-card-cover-wrap') || el);
            if (card) openPlaylistDetail(card);
        });
        el.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                const card = hpState.playlists[idx];
                Aria.sharedTransition?.capture('pl-hero', el.querySelector('.hp-card-cover-wrap') || el);
                if (card) openPlaylistDetail(card);
            }
        });
    });

    if (hpState.lastReturnId) {
        const retIdx = hpState.playlists.findIndex((p) => String(p.id) === hpState.lastReturnId);
        hpState.lastReturnId = '';
        if (retIdx >= 0) {
            const retEl = body.querySelector(`.hp-card[data-hpidx="${retIdx}"] .hp-card-cover-wrap`) || body.querySelector(`.hp-card[data-hpidx="${retIdx}"]`);
            if (retEl instanceof HTMLElement) Aria.sharedTransition?.play('pl-hero-back', retEl);
        }
    }
    if (hpPendingSourceFx && !hpState.loading) {
        const prevCovers = hpPrevCovers;
        hpPendingSourceFx = false;
        hpPrevCovers = [];
        const hasSaved = hpScrollBySrc.has(hpState.source);
        const savedTop = hpScrollBySrc.get(hpState.source) || 0;
        Aria.inkImage?.replayContainer?.(body, { max: 20, prevCovers, savedTop, preloadAll: true });
        Aria.inkImage?.scrollToMatch?.(body, { savedTop, hasSaved, preferPlaying: false });
    }

    body.querySelectorAll('.hp-card-quickplay').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const idx = Number(btn.getAttribute('data-hpquick'));
            const card = hpState.playlists[idx];
            if (!card) return;
            const res = isExtraSource(card.source)
                ? await fetchExtraSourcePlaylistTracks(card.source, card.id, card.playlistSource || 4)
                    .then((r) => ({ ok: r.ok, tracks: r.list || [], err: r.err }))
                : await fetchHotPlaylistDetail(card.source, card.id);
            if (res.ok && res.tracks.length) {
                playTrackList(res.tracks, 0);
            } else if (typeof setHint === 'function') {
                setHint(res.err || tx('该歌单暂无可播放曲目'));
            }
        });
    });

    byId('hpLoadMoreBtn')?.addEventListener('click', () => loadMorePage());
    preloadImages(collectCoverUrls(hpState.playlists, 24), { limit: 24 });
}

function bindChipClicks(root) {
    root.querySelectorAll('.hp-chip[data-hpcat]').forEach((chip) => {
        chip.addEventListener('click', () => {
            const cat = chip.getAttribute('data-hpcat');
            if (!cat || cat === hpState.categoryId) return;
            const curBody = byId('hpBody');
            if (curBody) {
                hpPrevCovers = Aria.inkImage?.capturePrevCovers?.(curBody, 120) || [];
            }
            hpPendingSourceFx = true;
            hpState.categoryId = cat;
            hpState.page = 1;
            loadGrid(false);
        });
    });
    root.querySelector('#hpRotateBatchBtn')?.addEventListener('click', () => {
        const curBody = byId('hpBody');
        if (curBody) {
            hpPrevCovers = Aria.inkImage?.capturePrevCovers?.(curBody, 120) || [];
        }
        hpPendingSourceFx = true;
        hpState.batchSeed += 1;
        hpState.page = 1;
        clearHotPlaylistsCache();
        loadGrid(true);
    });
}

function renderDetailView() {
    const body = byId('hpBody');
    const card = hpState.activeCard;
    if (!body || !card) return;

    const wasAlreadyHero = Boolean(body.querySelector('.pl-detail-hero'));
    const playStr = formatPlayCount(card.playCount);
    const subParts = [];
    if (card.creator) subParts.push(card.creator);
    if (playStr) subParts.push(playStr);

    const barHtml = `
        <div class="hp-detail-bar">
            <button type="button" class="hp-back-btn" id="hpBackGridBtn">${ICONS.back}<span>${esc(tx('返回热门歌单'))}</span></button>
        </div>
        <div class="hp-detail-actions">
            <button type="button" class="hp-action-btn is-primary" id="hpDetailPlayAll"${hpState.detailTracks.length ? '' : ' disabled'}>${ICONS.play}<span>${esc(tx('播放全部'))}</span></button>
            <button type="button" class="hp-action-btn" id="hpDetailSaveLocal"${hpState.detailTracks.length ? '' : ' disabled'}>${ICONS.save}<span>${esc(tx('收藏到我的歌单'))}</span></button>
        </div>
    `;

    body.classList.remove('pl-uni-aura-host');

    if (hpState.detailLoading) {
        const skel = Aria.__skeleton ? Aria.__skeleton('detail-songs', 8, { skipHero: true, showIndex: false }) : `<div class="hp-state-box"><div class="hp-state-sub">${esc(tx('正在加载歌单曲目…'))}</div></div>`;
        body.setAttribute('aria-busy', 'true');
        body.innerHTML = barHtml + skel;
        enhanceDetailContainer(body, {
            title: card.title,
            badge: sourceLabelOf(card.source),
            subtitle: subParts.join(' · '),
            description: card.description,
            songs: [],
            cover: card.cover,
            headSelector: '.hp-detail-actions',
            afterSelector: '.hp-detail-bar',
            skipFilterBar: true,
            animateHero: !wasAlreadyHero,
        });
        byId('hpBackGridBtn')?.addEventListener('click', backToGrid);
        return;
    }
    body.removeAttribute('aria-busy');

    if (hpState.detailError || !hpState.detailTracks.length) {
        body.innerHTML = barHtml + `
            <div class="hp-state-box">
                <div class="hp-state-title">${esc(hpState.detailError || tx('该歌单暂无可播放曲目'))}</div>
                <div class="hp-state-actions">
                    <button type="button" class="hp-action-btn is-primary" id="hpDetailRetry">${esc(tx('重新加载'))}</button>
                </div>
            </div>
        `;
        enhanceDetailContainer(body, {
            title: card.title,
            badge: sourceLabelOf(card.source),
            subtitle: subParts.join(' · '),
            description: card.description,
            songs: [],
            cover: card.cover,
            headSelector: '.hp-detail-actions',
            afterSelector: '.hp-detail-bar',
            skipFilterBar: true,
            animateHero: !wasAlreadyHero,
        });
        byId('hpBackGridBtn')?.addEventListener('click', backToGrid);
        byId('hpDetailRetry')?.addEventListener('click', () => openPlaylistDetail(card, true));
        return;
    }

    const favSet = new Set((getFavorites() || []).map((f) => makeSongKey(f)));
    const rowsHtml = hpState.detailTracks.map((t, i) => {
        const isFav = favSet.has(makeSongKey(t));
        const dur = formatDur(t.interval);
        const cov = t.cover
            ? `<img class="result-cover" src="${esc(t.cover)}" alt="" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'">`
            : `<div class="result-cover" style="display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,0.08);">${ICONS.music}</div>`;
        return `
            <div class="result-item" data-hptrack="${i}">
                ${cov}
                <div class="result-info">
                    <div class="result-title">${esc(t.song)}</div>
                    <div class="result-artist">${esc(t.singer)}${t.album ? ` · ${esc(t.album)}` : ''}</div>
                </div>
                <div class="result-meta-col">${dur ? `<span>${esc(dur)}</span>` : ''}</div>
                <div class="result-actions">
                    <button type="button" class="result-action-btn" data-hpact="next" data-hptrack="${i}" title="${esc(tx('下一首播放'))}">${ICONS.next}</button>
                    <button type="button" class="result-action-btn" data-hpact="queue" data-hptrack="${i}" title="${esc(tx('加入当前播放'))}">${ICONS.queue}</button>
                    <button type="button" class="result-action-btn ${isFav ? 'active-fav' : ''}" data-hpact="fav" data-hptrack="${i}" title="${esc(isFav ? tx('取消收藏') : tx('收藏'))}">
                        <svg viewBox="0 0 24 24" width="14" height="14" fill="${isFav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>
                    </button>
                </div>
            </div>
        `;
    }).join('');

    body.innerHTML = `${barHtml}<div class="hp-tracks" id="hpTrackList">${rowsHtml}</div>`;
    body.scrollTop = 0;

    enhanceDetailContainer(body, {
        title: card.title,
        badge: sourceLabelOf(card.source),
        subtitle: subParts.join(' · '),
        description: card.description,
        songs: hpState.detailTracks,
        cover: card.cover,
        rowSelector: '.result-item',
        headSelector: '.hp-detail-actions',
        afterSelector: '.hp-detail-bar',
        animateHero: !wasAlreadyHero,
    });

    byId('hpBackGridBtn')?.addEventListener('click', backToGrid);
    byId('hpDetailPlayAll')?.addEventListener('click', () => playTrackList(hpState.detailTracks, 0));
    byId('hpDetailSaveLocal')?.addEventListener('click', () => saveHotPlaylistToLocal(card, hpState.detailTracks));

    body.querySelectorAll('.result-item[data-hptrack]').forEach((row) => {
        const idx = Number(row.getAttribute('data-hptrack'));
        row.addEventListener('click', (e) => {
            if (e.target && e.target.closest && e.target.closest('.result-action-btn')) return;
            const tr = hpState.detailTracks[idx];
            if (tr) playSingleTrack(tr);
        });
    });

    body.querySelectorAll('.result-action-btn[data-hpact]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const act = btn.getAttribute('data-hpact');
            const idx = Number(btn.getAttribute('data-hptrack'));
            const tr = hpState.detailTracks[idx];
            if (!tr) return;
            if (act === 'next') playNextTrack(tr);
            else if (act === 'queue') enqueueOneTrack(tr);
            else if (act === 'fav') {
                try {
                    const { faved } = toggleFavCore(tr);
                    btn.classList.toggle('active-fav', faved);
                    const svg = btn.querySelector('svg');
                    if (svg) svg.setAttribute('fill', faved ? 'currentColor' : 'none');
                    if (typeof setHint === 'function') setHint(faved ? '已加入收藏' : '已取消收藏');
                } catch (err) { logCatch(TAG, err); }
            }
        });
    });

    preloadImages(collectCoverUrls(hpState.detailTracks, 20), { limit: 20 });
}

function backToGrid(opts = {}) {
    if (!opts.fromHistory && globalThis.Aria?.workspaceHub?.popDetail?.('hotPlaylists')) return;
    const heroArt = byId('hpBody')?.querySelector('.pl-detail-hero-art');
    if (heroArt && hpState.activeCard) {
        hpState.lastReturnId = String(hpState.activeCard.id || '');
        Aria.sharedTransition?.capture('pl-hero-back', heroArt);
    }
    hpState.view = 'grid';
    hpState.activeCard = null;
    hpState.detailTracks = [];
    hpState.detailError = '';
    renderGridView();
}

/** @type {Map<string, Promise<any>>} 在飞去重表，避免空闲预热与用户点击发出双份歌单请求 */
const hpGridInFlight = new Map();

function fetchHotPlaylistsDedup(src, categoryId, force = false) {
    const seedOffset = hpState.batchSeed;
    const key = `${src}|${categoryId}|${seedOffset}`;
    if (!force && hpGridInFlight.has(key)) {
        return hpGridInFlight.get(key);
    }
    const p = Promise.all([
        fetchHotPlaylistCategories(src),
        fetchHotPlaylists(src, { categoryId, page: 1, limit: 30, force, seedOffset }),
    ]).finally(() => {
        if (hpGridInFlight.get(key) === p) hpGridInFlight.delete(key);
    });
    hpGridInFlight.set(key, p);
    return p;
}

async function loadGrid(force = false) {
    const seq = ++hpState.reqSeq;
    const src = hpState.source;
    if (!hpState.categoryId) hpState.categoryId = defaultCategoryFor(src);
    hpState.renderedGridSig = '';
    hpState.loading = true;
    hpState.error = '';
    if (force) hpState.playlists = [];
    renderGridView();

    try {
        if (isExtraSource(src)) {
            const ex = await fetchExtraSourcePlaylists(src);
            if (seq !== hpState.reqSeq) return;
            hpState.categories = [];
            hpState.loading = false;
            if (ex.ok) {
                hpState.playlists = (ex.list || []).map((it) => ({
                    id: String(it.id || ''),
                    title: String(it.title || it.name || ''),
                    cover: String(it.cover || ''),
                    creator: String(it.creator || ''),
                    trackCount: Number(it.trackCount || 0),
                    playCount: Number(it.playCount || 0),
                    description: String(it.description || ''),
                    playlistSource: Number(it.playlistSource || 4),
                    source: src,
                }));
                hpState.hasMore = false;
                hpState.page = 1;
                hpState.error = '';
            } else {
                hpState.playlists = [];
                hpState.hasMore = false;
                hpState.error = ex.err || '获取失败';
            }
            if (hpState.view === 'grid') renderGridView();
            return;
        }
        const [cats, res] = await fetchHotPlaylistsDedup(src, hpState.categoryId, force);
        if (seq !== hpState.reqSeq) return;
        hpState.categories = cats;
        if (!cats.some((c) => c.id === hpState.categoryId) && cats[0]) {
            hpState.categoryId = cats[0].id;
        }
        hpState.loading = false;
        if (res.ok) {
            hpState.playlists = res.list;
            hpState.hasMore = res.hasMore;
            hpState.page = 1;
            hpState.error = '';
        } else {
            hpState.playlists = [];
            hpState.hasMore = false;
            hpState.error = res.err || '获取失败';
        }
        if (hpState.view === 'grid') renderGridView();
    } catch (e) {
        logCatch(TAG, e);
        if (seq !== hpState.reqSeq) return;
        hpState.loading = false;
        hpState.error = '加载热门歌单失败';
        if (hpState.view === 'grid') renderGridView();
    }
}

async function loadMorePage() {
    if (hpState.loadingMore || !hpState.hasMore) return;
    const seq = hpState.reqSeq;
    const nextPage = hpState.page + 1;
    hpState.loadingMore = true;
    renderGridView();
    try {
        const res = await fetchHotPlaylists(hpState.source, {
            categoryId: hpState.categoryId,
            page: nextPage,
            limit: 30,
            seedOffset: hpState.batchSeed,
        });
        if (seq !== hpState.reqSeq) return;
        hpState.loadingMore = false;
        if (res.ok && res.list.length) {
            const seen = new Set(hpState.playlists.map((x) => `${x.source}:${x.id}`));
            for (const item of res.list) {
                const k = `${item.source}:${item.id}`;
                if (!seen.has(k)) {
                    seen.add(k);
                    hpState.playlists.push(item);
                }
            }
            hpState.page = nextPage;
            hpState.hasMore = res.hasMore;
        } else {
            hpState.hasMore = false;
        }
        if (hpState.view === 'grid') renderGridView();
    } catch (e) {
        logCatch(TAG, e);
        hpState.loadingMore = false;
        if (hpState.view === 'grid') renderGridView();
    }
}

async function openPlaylistDetail(card, force = false, opts = {}) {
    if (!card) return;
    if (!opts.fromHistory) {
        globalThis.Aria?.workspaceHub?.pushDetail?.('hotPlaylists', {
            detailKey: `detail:${card.source || ''}:${card.id || ''}`,
            detailData: { card: { ...card } },
            subTitle: card.title || '',
        });
    }
    const seq = ++hpState.reqSeq;
    hpState.view = 'detail';
    hpState.renderedGridSig = '';
    hpState.activeCard = { ...card };
    hpState.detailTracks = [];
    hpState.detailError = '';
    hpState.detailLoading = true;
    renderDetailView();

    try {
        const res = isExtraSource(card.source)
            ? await fetchExtraSourcePlaylistTracks(card.source, card.id, card.playlistSource || 4)
                .then((r) => ({ ok: r.ok, meta: null, tracks: r.list || [], err: r.err }))
            : await fetchHotPlaylistDetail(card.source, card.id, { force });
        if (seq !== hpState.reqSeq) return;
        hpState.detailLoading = false;
        if (res.ok) {
            if (res.meta) {
                if (res.meta.title && !hpState.activeCard.title) hpState.activeCard.title = res.meta.title;
                if (res.meta.cover && !hpState.activeCard.cover) hpState.activeCard.cover = res.meta.cover;
                if (res.meta.description && !hpState.activeCard.description) hpState.activeCard.description = res.meta.description;
                if (res.meta.creator && !hpState.activeCard.creator) hpState.activeCard.creator = res.meta.creator;
            }
            hpState.detailTracks = res.tracks;
            hpState.detailError = '';
        } else {
            hpState.detailTracks = [];
            hpState.detailError = res.err || '获取歌单曲目失败';
        }
        if (hpState.view === 'detail') renderDetailView();
    } catch (e) {
        logCatch(TAG, e);
        if (seq !== hpState.reqSeq) return;
        hpState.detailLoading = false;
        hpState.detailError = '加载歌单曲目失败';
        if (hpState.view === 'detail') renderDetailView();
    }
}

function openHub() {
    const ov = ensureOverlayMounted();
    if (!ov) return;
    if (!hpState.sourceChosen) {
        const order = orderedSources();
        hpState.source = order[0] || 'netease';
    }
    if (!hpState.categoryId) hpState.categoryId = defaultCategoryFor(hpState.source);
    ov.classList.add('visible');
    renderSourceTabs();
    const gridSig = `${hpState.source}|${hpState.categoryId}|${hpState.playlists.length}|${hpState.page}`;
    const bodyEl = byId('hpBody');
    if (hpState.view === 'detail' && hpState.activeCard) {
        renderDetailView();
    } else if (!hpState.playlists.length || hpState.error) {
        hpState.renderedGridSig = '';
        loadGrid(false);
    } else if (!bodyEl || !bodyEl.children.length || hpState.renderedGridSig !== gridSig) {
        hpState.renderedGridSig = gridSig;
        renderGridView();
    }
}

function closeHub() {
    const ov = byId(OVERLAY_ID);
    if (ov) ov.classList.remove('visible');
}

function isOpen() {
    const ov = byId(OVERLAY_ID);
    return Boolean(ov && ov.classList.contains('visible'));
}

function refresh() {
    clearHotPlaylistsCache();
    if (hpState.view === 'detail' && hpState.activeCard) {
        openPlaylistDetail(hpState.activeCard, true);
    } else {
        loadGrid(true);
    }
}

if (typeof window !== 'undefined') {
    (globalThis.Aria.__wsDetailRestorers ||= new Map()).set('hotPlaylists', ({ detailKey, detailData }) => {
        if (!detailKey) {
            if (hpState.view !== 'grid') backToGrid({ fromHistory: true });
            else openHub();
            return;
        }
        if (detailData && detailData.card) {
            void openPlaylistDetail(detailData.card, false, { fromHistory: true });
        } else {
            backToGrid({ fromHistory: true });
        }
    });
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && isOpen()) {
            if (hpState.view === 'detail') {
                e.stopImmediatePropagation();
                backToGrid();
            }
        }
    }, true);

    window.addEventListener('selfhost-auth-changed', () => {
        clearHotPlaylistsCache();
        if (isOpen()) renderSourceTabs();
    });

    window.addEventListener('aria-sources-changed', () => {
        clearHotPlaylistsCache();
        if (isOpen()) {
            const prevSrc = hpState.source;
            renderSourceTabs();
            if (hpState.source !== prevSrc) loadGrid(false);
        }
    });
}

registerRoutePrewarmer('hotPlaylists', async (opts) => {
    try {
        if (!byId(OVERLAY_ID)) ensureOverlayMounted();
    } catch (e) { logCatch(TAG, e); }
    const priority = Boolean(opts && opts.priority);
    const order = orderedSources();
    const src = order[0] || 'netease';
    const catId = defaultCategoryFor(src);
    if (isExtraSource(src)) return;
    try {
        const [cats, res] = await fetchHotPlaylistsDedup(src, catId, false);
        if (res && res.ok && res.list.length) {
            /* 预热结果直接水合到 hpState，首次点开热门歌单第 1 帧即同步出图、零骨架闪烁 */
            if (!hpState.playlists.length && (!hpState.sourceChosen || hpState.source === src)) {
                hpState.source = src;
                hpState.categories = Array.isArray(cats) ? cats : [];
                hpState.categoryId = (hpState.categories.some((c) => c.id === catId) || !hpState.categories[0])
                    ? catId
                    : hpState.categories[0].id;
                hpState.playlists = res.list;
                hpState.hasMore = Boolean(res.hasMore);
                hpState.page = 1;
                hpState.error = '';
            }
            await preloadImages(collectCoverUrls(res.list, 18), { limit: 18, priority });
        }
    } catch (e) { logCatch(TAG, e); }
});

Aria.hotPlaylists = {
    openHub,
    closeHub,
    isOpen,
    refresh,
};
