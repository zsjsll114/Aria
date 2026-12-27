/* ============================================================
 * app/320-roaming-mode.js — 听歌漫游模式（运行时编排 + 发现工作台 + 舞台悬浮胶囊）
 *
 * 与核心层/服务层分工：
 *  · core/roamingEngine.js：纯状态机、滑窗尺寸、去重打散重排、喜欢/不喜欢/早跳算法
 *  · services/roamingApi.js：网易/酷狗/QQ 漫游接口、本地种子检索、公网榜单兜底、AI DJ 选曲
 *  · 本分片：挂载 #roamingOverlay 与 #roamingStageHud、衔接 95/135/175/289/315 播放流水线、
 *            注册「播放与性能」设置组、暴露唯一命名空间 Aria.roaming
 * ============================================================ */
import Aria from './000-aria-ns.js';
import { state } from '../infrastructure/state.js';
import { audio } from './20-lyrics-render.js';
import { favoritesOverlay, searchOverlay } from './30-dom-refs.js';
import { setPlayMode } from './75-play-mode.js';
import { getFavorites, makeSongKey, setHint, toggleFavCore } from './120-search-results.js';
import { getPlaylists } from './130-playlists.js';
import { loadPlaylistTrack } from './135-crossfade.js';
import { localMusicManager } from './10-config-state.js';
import { saveSettings } from './180-boot-config.js';
import { rerankByFreshness } from '../utils/recencyWeight.js';
import { getRecentHistory } from './258-rankings.js';
import { loadStoredStats } from './256-listen-stats.js';
import { registerAudioListener } from '../core/dualDeck.js';
import { translatePhrase } from '../core/i18n.js';
import { registerSettingsGroup } from '../core/settingsRegistry.js';
import { mountDropdown, mountToggle, syncDropdownSelection, syncToggle } from '../ui/settingsPrimitives.js';
import {
    MAX_CONSECUTIVE_FAILURES,
    ROAMING_FEEDBACK_STORAGE_KEY,
    ROAMING_WINDOW,
    applyDislikeFeedback,
    applyLikeFeedback,
    applyListenOutcome,
    createEmptyFeedbackStore,
    evaluateRoamingBuffer,
    getRoamingChannel,
    listRoamingChannels,
    normalizeRoamingPrefs,
    parseFeedbackStore,
    rankRoamingCandidates,
    recordRecentPlayed,
    roamTrackSignature,
    toRoamingQueueTrack,
    trimRoamingQueueWindow,
} from '../core/roamingEngine.js';
import { fetchRoamingCandidatesBatch, getSelfhostStatusCached, syncRoamingFeedbackToPlatform } from '../services/roamingApi.js';
import { collectCoverUrls, preloadImages, registerRoutePrewarmer } from '../services/hubPreloader.js';
import { logCatch, logInfo, logWarn } from '../services/log.js';
import { esc } from '../utils/formatters.js';

const TAG = 'roamingMode';
const OVERLAY_ID = 'roamingOverlay';
const HUD_ID = 'roamingStageHud';

/** @param {string} zh */
function tx(zh) {
    try { return translatePhrase(zh); } catch (e) { logCatch(TAG, e); return zh; }
}

/** @param {string} id */
function byId(id) {
    return typeof document !== 'undefined' ? document.getElementById(id) : null;
}

const ICONS = Object.freeze({
    radio: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="2.2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.48"/><path d="M7.76 16.24a6 6 0 0 1 0-8.48"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/><path d="M4.93 19.07a10 10 0 0 1 0-14.14"/></svg>',
    heart: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>',
    heartSolid: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>',
    dislike: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3zm7-13h2.67A2.31 2.31 0 0 1 22 4v7a2.31 2.31 0 0 1-2.33 2H17"/></svg>',
    close: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>',
    sparkles: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.7 4.6L18 9.3l-4.3 1.7L12 15.6l-1.7-4.6L6 9.3l4.3-1.7z"/></svg>',
    compass: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>',
    moon: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
    target: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/></svg>',
    bolt: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
});

function channelIcon(id) {
    switch (id) {
        case 'familiar': return ICONS.heart;
        case 'explore': return ICONS.compass;
        case 'night': return ICONS.moon;
        case 'focus': return ICONS.target;
        case 'workout': return ICONS.bolt;
        case 'aidj':
        case 'seed': return ICONS.sparkles;
        default: return ICONS.radio;
    }
}

/* ==================== 1. 偏好与反馈仓持久化 ==================== */

function readPrefs() {
    const raw = state.appSettings && state.appSettings.interface
        ? state.appSettings.interface.roaming
        : null;
    return normalizeRoamingPrefs(raw);
}

function writePrefs(patch) {
    if (!state.appSettings) return readPrefs();
    if (!state.appSettings.interface || typeof state.appSettings.interface !== 'object') {
        state.appSettings.interface = {};
    }
    const merged = normalizeRoamingPrefs({ ...(state.appSettings.interface.roaming || {}), ...patch });
    state.appSettings.interface.roaming = merged;
    try { saveSettings(); } catch (e) { logCatch(TAG, e); }
    syncSettingsUI();
    return merged;
}

function loadFeedbackStore() {
    try {
        if (typeof localStorage === 'undefined') return createEmptyFeedbackStore();
        return parseFeedbackStore(localStorage.getItem(ROAMING_FEEDBACK_STORAGE_KEY));
    } catch (e) {
        logCatch(TAG, e);
        return createEmptyFeedbackStore();
    }
}

function saveFeedbackStore(store) {
    try {
        if (typeof localStorage === 'undefined') return;
        localStorage.setItem(ROAMING_FEEDBACK_STORAGE_KEY, JSON.stringify(store));
    } catch (e) { logCatch(TAG, e); }
}

/* ==================== 2. 运行时会话状态 ==================== */

const roamState = {
    active: false,
    channelId: 'free',
    seedTrack: null,
    prevPlayMode: 'sequence',
    sessionEpoch: 0,
    loading: false,
    popoverOpen: false,
    earlySkipStreak: 0,
    consecutiveFailures: 0,
    pivotTastePending: false,
    outcomeConsumedForKey: '',
    /** @type {Set<string>} */
    sessionFailedKeys: new Set(),
    /** @type {Set<string>} */
    sessionDislikedArtists: new Set(),
    /** @type {AbortController|null} */
    abortCtl: null,
    /** @type {Promise<any>|null} */
    refillInflight: null,
    /** @type {Record<string, any>} */
    lastStatusSnap: {},
    /** @type {string[]} */
    lastSourcesUsed: [],
    /** @type {Record<string, any[]>} */
    previewByChannel: {},
    /** @type {Promise<void>|null} */
    prewarmInflight: null,
};

let _feedbackStore = loadFeedbackStore();

function currentQueueTrack() {
    const pl = Array.isArray(state.playlist) ? state.playlist : [];
    const idx = typeof state.currentTrackIndex === 'number' ? state.currentTrackIndex : -1;
    return (idx >= 0 && idx < pl.length) ? pl[idx] : null;
}

function isTrackFavorited(track) {
    if (!track) return false;
    try {
        const key = makeSongKey(track);
        return (getFavorites() || []).some((f) => f && f.key === key);
    } catch (e) {
        logCatch(TAG, e);
        return false;
    }
}

function deriveArtistSignals() {
    const likedMap = new Map();
    const avoided = new Set(roamState.sessionDislikedArtists);
    const now = Date.now();

    for (const [ak, val] of Object.entries(_feedbackStore.artistAffinity || {})) {
        if (!ak || !val) continue;
        if (val.mutedUntil > now || val.score <= -2) {
            avoided.add(ak);
        } else if (val.score > 0) {
            likedMap.set(ak, (likedMap.get(ak) || 0) + val.score * 2);
        }
    }

    try {
        for (const f of (getFavorites() || [])) {
            const art = String(f && (f.artist || f.singer) || '').trim();
            if (art && !avoided.has(art.toLowerCase())) {
                likedMap.set(art, (likedMap.get(art) || 0) + 3);
            }
        }
    } catch (e) { logCatch(TAG, e); }

    try {
        const stats = loadStoredStats();
        if (stats && stats.songs && typeof stats.songs === 'object') {
            for (const entry of Object.values(stats.songs)) {
                const art = String(entry && entry.artist || '').trim();
                const plays = Number(entry && entry.playCount) || 0;
                if (art && plays > 0 && !avoided.has(art.toLowerCase())) {
                    likedMap.set(art, (likedMap.get(art) || 0) + Math.min(10, plays));
                }
            }
        }
    } catch (e) { logCatch(TAG, e); }

    const likedArtists = [...likedMap.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([name]) => name);

    return { likedArtists, dislikedArtists: [...avoided].slice(0, 16) };
}

async function collectLocalSeeds() {
    /** @type {any[]} */
    const out = [];
    const seen = new Set();
    const pushSeed = (raw) => {
        if (!raw || typeof raw !== 'object') return;
        const norm = toRoamingQueueTrack(raw, roamState.channelId);
        if (!norm) return;
        const sig = roamTrackSignature(norm);
        const k = sig.semanticKey || sig.identityKey;
        if (!k || seen.has(k)) return;
        seen.add(k);
        out.push(norm);
    };
    try { for (const f of (getFavorites() || []).slice(0, 40)) pushSeed(f); } catch (e) { logCatch(TAG, e); }
    try { for (const r of (getRecentHistory() || []).slice(0, 30)) pushSeed(r); } catch (e) { logCatch(TAG, e); }
    try {
        for (const pl of (getPlaylists() || []).slice(0, 8)) {
            if (pl && Array.isArray(pl.songs)) {
                for (const s of pl.songs.slice(0, 20)) pushSeed(s);
            }
        }
    } catch (e) { logCatch(TAG, e); }
    try {
        if (localMusicManager && typeof localMusicManager.getLocalSongs === 'function') {
            const locals = await localMusicManager.getLocalSongs();
            for (const s of (locals || []).slice(0, 30)) pushSeed({ ...s, source: s.source || 'local' });
        }
    } catch (e) { logCatch(TAG, e); }
    return rerankByFreshness(out).slice(0, 80);
}

/* ==================== 3. 候选拉取与滚动缓冲队列管理 ==================== */

async function fetchAndRankBatch({ replaceFuture = false, resetWholeQueue = false, interactive = false } = {}) {
    if (roamState.refillInflight && !replaceFuture && !resetWholeQueue) {
        return roamState.refillInflight;
    }
    const epoch = roamState.sessionEpoch;
    const channelId = roamState.channelId;
    if (roamState.abortCtl && (replaceFuture || resetWholeQueue)) {
        try { roamState.abortCtl.abort(); } catch (e) { logCatch(TAG, e); }
    }
    const ctl = new AbortController();
    roamState.abortCtl = ctl;
    roamState.loading = true;
    syncAllUI();

    const task = (async () => {
        try {
            const prefs = readPrefs();
            const signals = deriveArtistSignals();
            const localSeeds = await collectLocalSeeds();
            const recentTitles = [];
            for (const t of (Array.isArray(state.playlist) ? state.playlist : [])) {
                const name = String(t && (t.title || t.song || t.name) || '').trim();
                if (name) recentTitles.push(name);
            }
            const { candidates, sourcesUsed } = await fetchRoamingCandidatesBatch({
                channelId,
                seedTrack: roamState.seedTrack,
                localSeeds,
                likedArtists: signals.likedArtists,
                dislikedArtists: signals.dislikedArtists,
                recentTitles,
                aiSettings: state.appSettings && state.appSettings.ai,
                interactive,
                signal: ctl.signal,
            });
            if (epoch !== roamState.sessionEpoch || !roamState.active) return [];

            roamState.lastSourcesUsed = sourcesUsed;
            const curPl = Array.isArray(state.playlist) ? state.playlist : (state.playlist = []);
            const curIdx = typeof state.currentTrackIndex === 'number' ? state.currentTrackIndex : -1;
            const keptPrefix = resetWholeQueue
                ? []
                : (replaceFuture && curIdx >= 0 ? curPl.slice(0, curIdx + 1) : curPl);

            const ranked = rankRoamingCandidates(candidates, {
                channelId,
                exploreLevel: prefs.exploreLevel,
                feedbackStore: _feedbackStore,
                existingQueue: keptPrefix,
                sessionFailedKeys: roamState.sessionFailedKeys,
                sessionDislikedArtists: roamState.sessionDislikedArtists,
                pivotTasteBoost: roamState.pivotTastePending,
                limit: ROAMING_WINDOW.targetBuffer,
            });
            roamState.pivotTastePending = false;

            const tagged = ranked.map((t) => ({ ...t, _roamingManaged: true }));
            roamState.previewByChannel[channelId] = tagged.slice(0, 12);
            preloadImages(collectCoverUrls(tagged, 16), { limit: 16 });
            if (resetWholeQueue) {
                state.playlist = tagged;
                state.currentTrackIndex = 0;
            } else if (replaceFuture && curIdx >= 0) {
                state.playlist = [...curPl.slice(0, curIdx + 1), ...tagged];
            } else {
                state.playlist.push(...tagged);
            }

            if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('aria:roaming-updated'));
            }
            return tagged;
        } catch (e) {
            logWarn(TAG, '[Refill] 漫游补流异常:', (e && e.message) || e);
            return [];
        } finally {
            if (roamState.abortCtl === ctl) roamState.abortCtl = null;
            if (roamState.refillInflight === task) roamState.refillInflight = null;
            roamState.loading = false;
            syncAllUI();
        }
    })();

    roamState.refillInflight = task;
    return task;
}

async function startRoaming(channelId, opts = {}) {
    const targetChannel = getRoamingChannel(channelId || readPrefs().lastChannel || readPrefs().defaultChannel).id;
    const wasActive = roamState.active;

    if (!wasActive) {
        roamState.prevPlayMode = typeof state.playMode === 'string' ? state.playMode : 'sequence';
    }
    roamState.sessionEpoch += 1;
    roamState.active = true;
    roamState.channelId = targetChannel;
    roamState.seedTrack = opts.seedTrack || (targetChannel === 'seed' ? currentQueueTrack() : null);
    roamState.popoverOpen = false;
    roamState.earlySkipStreak = 0;
    roamState.consecutiveFailures = 0;
    roamState.pivotTastePending = false;
    roamState.outcomeConsumedForKey = '';

    if (targetChannel !== 'seed') {
        writePrefs({ lastChannel: targetChannel });
    }
    setPlayMode('sequence');
    document.body?.classList.add('aria-roam-active');

    const ch = getRoamingChannel(targetChannel);
    if (opts.toStage !== false && Aria.workspaceHub && typeof Aria.workspaceHub.toStage === 'function') {
        try { Aria.workspaceHub.toStage(); } catch (e) { logCatch(TAG, e); }
    }
    setHint(`${tx('正在准备')}「${tx(ch.label)}」…`);

    const keepSeedPlaying = Boolean(opts.keepSeedPlaying && roamState.seedTrack);
    if (keepSeedPlaying) {
        const seedItem = { ...toRoamingQueueTrack(roamState.seedTrack, 'seed'), _roamingManaged: true };
        state.playlist = [seedItem];
        state.currentTrackIndex = 0;
        const added = await fetchAndRankBatch({
            replaceFuture: true,
            resetWholeQueue: false,
            interactive: opts.interactive !== false,
        });
        if (!roamState.active) return;
        if (added.length > 0) {
            setHint(`${tx('已开启同频漫游')} · ${tx(ch.label)}`);
        } else {
            setHint(tx('暂时没有更多相似推荐，稍后自动补充'));
        }
        syncAllUI();
        return;
    }

    const batch = await fetchAndRankBatch({
        resetWholeQueue: true,
        interactive: opts.interactive !== false,
    });
    if (!roamState.active) return;

    if (!batch.length) {
        setHint(tx('暂时没有可播推荐，请检查网络或配置自建服务'));
        stopRoaming(true);
        return;
    }

    setHint(`${tx('开始漫游')} · ${tx(ch.label)}`);
    await loadPlaylistTrack(0);
    syncAllUI();
}

function stopRoaming(silent = false) {
    if (!roamState.active) return;
    roamState.sessionEpoch += 1;
    roamState.active = false;
    roamState.popoverOpen = false;
    roamState.seedTrack = null;
    if (roamState.abortCtl) {
        try { roamState.abortCtl.abort(); } catch (e) { logCatch(TAG, e); }
        roamState.abortCtl = null;
    }
    document.body?.classList.remove('aria-roam-active');
    if (roamState.prevPlayMode) {
        setPlayMode(roamState.prevPlayMode);
    }
    syncAllUI();
    if (!silent) setHint(tx('已退出听歌漫游'));
}

async function switchChannel(channelId) {
    const ch = getRoamingChannel(channelId);
    roamState.channelId = ch.id;
    if (ch.id !== 'seed') {
        roamState.seedTrack = null;
        writePrefs({ lastChannel: ch.id });
    }
    if (!roamState.active) {
        await startRoaming(ch.id, { interactive: true });
        return;
    }
    roamState.sessionEpoch += 1;
    roamState.popoverOpen = false;
    roamState.earlySkipStreak = 0;
    roamState.consecutiveFailures = 0;
    setHint(`${tx('已切换到')}「${tx(ch.label)}」`);

    const added = await fetchAndRankBatch({ replaceFuture: true, interactive: true });
    if (added.length > 0 && Array.isArray(state.playlist)) {
        const curIdx = typeof state.currentTrackIndex === 'number' ? state.currentTrackIndex : 0;
        if (curIdx + 1 < state.playlist.length) {
            roamState.outcomeConsumedForKey = currentOutcomeKey();
            await loadPlaylistTrack(curIdx + 1);
        }
    }
    syncAllUI();
}

function currentOutcomeKey() {
    const cur = currentQueueTrack();
    const sig = roamTrackSignature(cur);
    return `${state.playbackGeneration || 0}:${sig.identityKey || ''}`;
}

function recordOutcomeOnTrack(reason) {
    if (!roamState.active) return;
    const cur = currentQueueTrack();
    if (!cur) return;
    const outKey = currentOutcomeKey();
    if (roamState.outcomeConsumedForKey === outKey) return;
    roamState.outcomeConsumedForKey = outKey;

    const listenedSec = audio && Number.isFinite(audio.currentTime) ? Math.max(0, audio.currentTime) : 0;
    const durSec = audio && Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    const res = applyListenOutcome(_feedbackStore, {
        track: cur,
        listenedSec,
        durationSec: durSec,
        reason,
        currentStreak: roamState.earlySkipStreak,
    });
    roamState.earlySkipStreak = res.nextEarlySkipStreak;
    saveFeedbackStore(_feedbackStore);

    if (res.kind === 'complete' && readPrefs().syncPlatformFeedback) {
        syncRoamingFeedbackToPlatform('complete', cur, { listenedSec }).catch((e) => logCatch(TAG, e));
    }

    if (res.shouldPivotTaste) {
        roamState.earlySkipStreak = 0;
        roamState.pivotTastePending = true;
        setHint(tx('已为你调整漫游口味'));
        fetchAndRankBatch({ replaceFuture: true, interactive: false }).catch((e) => logCatch(TAG, e));
    }
}

async function dislikeCurrentTrack() {
    if (!roamState.active) return;
    const cur = currentQueueTrack();
    if (!cur) return;

    const listenedSec = audio && Number.isFinite(audio.currentTime) ? Math.max(0, audio.currentTime) : 0;
    roamState.outcomeConsumedForKey = currentOutcomeKey();
    roamState.earlySkipStreak = 0;

    const sig = roamTrackSignature(cur);
    const { artistMuted } = applyDislikeFeedback(_feedbackStore, cur);
    if (sig.artist) roamState.sessionDislikedArtists.add(sig.artist);
    saveFeedbackStore(_feedbackStore);

    if (readPrefs().syncPlatformFeedback) {
        syncRoamingFeedbackToPlatform('dislike', cur, { listenedSec }).catch((e) => logCatch(TAG, e));
    }

    // 从未播出的后续队列里过滤同一首歌或刚屏蔽的歌手
    const pl = Array.isArray(state.playlist) ? state.playlist : [];
    const curIdx = typeof state.currentTrackIndex === 'number' ? state.currentTrackIndex : 0;
    if (pl.length > curIdx + 1) {
        const prefix = pl.slice(0, curIdx + 1);
        const tail = pl.slice(curIdx + 1).filter((t) => {
            const s = roamTrackSignature(t);
            if (sig.semanticKey && s.semanticKey === sig.semanticKey) return false;
            if (artistMuted && sig.artist && s.artist === sig.artist) return false;
            return true;
        });
        state.playlist = [...prefix, ...tail];
    }

    setHint(tx(artistMuted ? '已屏蔽该歌曲，并减少该歌手推荐' : '已跳过并减少此类推荐'));
    await advanceNextRoamingTrack();
    syncAllUI();
}

function toggleLikeCurrentTrack() {
    const cur = currentQueueTrack();
    if (!cur) return;
    const wasFav = isTrackFavorited(cur);
    try {
        const { faved } = toggleFavCore(cur);
        if (faved) {
            applyLikeFeedback(_feedbackStore, cur);
            saveFeedbackStore(_feedbackStore);
            if (readPrefs().syncPlatformFeedback) {
                syncRoamingFeedbackToPlatform('like', cur).catch((e) => logCatch(TAG, e));
            }
            setHint(tx('已加入收藏，漫游将多推类似风格'));
        } else if (wasFav) {
            setHint(tx('已取消收藏'));
        }
    } catch (e) { logCatch(TAG, e); }
    syncAllUI();
}

async function advanceNextRoamingTrack() {
    if (!roamState.active) return;
    const pl = Array.isArray(state.playlist) ? state.playlist : [];
    const curIdx = typeof state.currentTrackIndex === 'number' ? state.currentTrackIndex : -1;
    if (curIdx + 1 < pl.length) {
        await loadPlaylistTrack(curIdx + 1);
        onQueueWatermark();
        return;
    }
    const added = await fetchAndRankBatch({ resetWholeQueue: false, interactive: false });
    if (!roamState.active) return;
    if (added.length > 0 && Array.isArray(state.playlist)) {
        const nextIdx = typeof state.currentTrackIndex === 'number' ? state.currentTrackIndex + 1 : 0;
        if (nextIdx < state.playlist.length) {
            await loadPlaylistTrack(nextIdx);
            return;
        }
    }
    setHint(tx('暂无更多新推荐，稍后可切换频道'));
}

function onQueueWatermark() {
    if (!roamState.active) return;
    const pl = Array.isArray(state.playlist) ? state.playlist : [];
    const idx = typeof state.currentTrackIndex === 'number' ? state.currentTrackIndex : 0;
    const evalRes = evaluateRoamingBuffer(pl.length, idx, ROAMING_WINDOW.lowWatermark);
    if (evalRes.needsRefill) {
        fetchAndRankBatch({ interactive: false }).catch((e) => logCatch(TAG, e));
    }
}

function onTrackPlayFailed(songInfo, failGen) {
    if (!roamState.active) return false;
    if (typeof failGen === 'number' && failGen !== state.playbackGeneration) {
        return false;
    }
    const sig = roamTrackSignature(songInfo || currentQueueTrack());
    if (sig.identityKey) roamState.sessionFailedKeys.add(sig.identityKey);
    if (sig.semanticKey) roamState.sessionFailedKeys.add(sig.semanticKey);
    roamState.outcomeConsumedForKey = currentOutcomeKey();
    roamState.consecutiveFailures += 1;

    if (roamState.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        logWarn(TAG, `[CircuitBreaker] 连续 ${roamState.consecutiveFailures} 首不可播，暂停自动跳歌`);
        setHint(tx('连续多首歌曲加载失败，请检查网络或切换频道'));
        return true;
    }

    logInfo(TAG, `[FailSkip] 自动跳过不可播漫游歌曲 (${roamState.consecutiveFailures}/${MAX_CONSECUTIVE_FAILURES})`);
    setHint(tx('当前歌曲暂不可播，已自动切换下一首'));
    const snapGen = state.playbackGeneration;
    setTimeout(() => {
        if (!roamState.active || snapGen !== state.playbackGeneration) return;
        advanceNextRoamingTrack().catch((e) => logCatch(TAG, e));
    }, 90);
    return true;
}

/* ==================== 4. 播放事件同步与外部队列自动退场 ==================== */

if (audio) {
    registerAudioListener('play', () => {
        if (!roamState.active) return;
        const pl = Array.isArray(state.playlist) ? state.playlist : [];
        const curIdx = typeof state.currentTrackIndex === 'number' ? state.currentTrackIndex : -1;
        const cur = (curIdx >= 0 && curIdx < pl.length) ? pl[curIdx] : null;
        // 如果用户主动点播了普通歌单/搜索/收藏，自动优雅退出漫游，避免误伤歌单体验
        if (!cur || cur._roamingManaged !== true) {
            stopRoaming(true);
            return;
        }
        roamState.consecutiveFailures = 0;
        recordRecentPlayed(_feedbackStore, cur);
        saveFeedbackStore(_feedbackStore);

        if (curIdx > ROAMING_WINDOW.maxHistory) {
            const trimmed = trimRoamingQueueWindow(pl, curIdx, ROAMING_WINDOW.maxHistory);
            if (trimmed.trimmed > 0) {
                state.playlist = trimmed.queue;
                state.currentTrackIndex = trimmed.currentIndex;
            }
        }
        onQueueWatermark();
        syncAllUI();
    });

    registerAudioListener('ended', () => {
        if (!roamState.active) return;
        recordOutcomeOnTrack('ended');
    });
}

/* ==================== 5. UI 构建：舞台胶囊 & 发现漫游工作台 ==================== */

function ensureOverlayMounted() {
    if (typeof document === 'undefined') return null;
    let ov = byId(OVERLAY_ID);
    if (ov) return ov;

    ov = document.createElement('div');
    ov.className = 'search-overlay';
    ov.id = OVERLAY_ID;
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-label', tx('听歌漫游'));

    ov.innerHTML = `
        <div class="search-modal">
            <div class="search-modal-header">
                <span class="stats-title" id="roamPageTitle">${esc(tx('听歌漫游'))}</span>
                <div class="roam-head-actions">
                    <button type="button" class="roam-head-btn" id="roamSeedHeadBtn">${esc(tx('从当前歌漫游'))}</button>
                    <button type="button" class="roam-head-btn is-primary" id="roamQuickStartBtn">${esc(tx('一键漫游'))}</button>
                </div>
                <button class="search-close" id="roamingCloseBtn" type="button" aria-label="${esc(tx('关闭'))}">${ICONS.close}</button>
            </div>
            <div class="roam-body" id="roamHubBody"></div>
        </div>
    `;
    document.body.appendChild(ov);

    ov.addEventListener('click', (e) => {
        if (e.target === ov) closeHub();
    });
    byId('roamingCloseBtn')?.addEventListener('click', closeHub);
    byId('roamQuickStartBtn')?.addEventListener('click', () => {
        if (roamState.active) {
            Aria.workspaceHub?.toStage?.();
        } else {
            const prefs = readPrefs();
            startRoaming(prefs.lastChannel || prefs.defaultChannel, { interactive: true });
        }
    });
    byId('roamSeedHeadBtn')?.addEventListener('click', () => {
        startFromCurrent();
    });

    return ov;
}

function ensureStageHudMounted() {
    if (typeof document === 'undefined') return null;
    let hud = byId(HUD_ID);
    if (hud) return hud;

    hud = document.createElement('div');
    hud.id = HUD_ID;
    hud.className = 'roam-hud-layer';
    hud.setAttribute('role', 'region');
    hud.setAttribute('aria-label', tx('漫游控制'));

    hud.innerHTML = `
        <div class="roam-stage-pill">
            <button type="button" class="roam-hud-channel-btn" id="roamHudChannelBtn" aria-expanded="false">
                <span class="roam-hud-pulse" aria-hidden="true"></span>
                <span id="roamHudChannelLbl"></span>
                ${ICONS.chevron}
            </button>
            <span class="roam-hud-reason" id="roamHudReason"></span>
            <span class="roam-hud-sep" aria-hidden="true"></span>
            <button type="button" class="roam-hud-act is-dislike" id="roamHudDislikeBtn" title="${esc(tx('不喜欢这首并切换下一首'))}">
                ${ICONS.dislike}
                <span id="roamHudDislikeLbl">${esc(tx('不喜欢'))}</span>
            </button>
            <button type="button" class="roam-hud-act is-icon" id="roamHudLikeBtn" title="${esc(tx('收藏并加权同类风格'))}" aria-label="${esc(tx('喜欢'))}">
                ${ICONS.heart}
            </button>
            <button type="button" class="roam-hud-act is-icon is-exit" id="roamHudExitBtn" title="${esc(tx('退出漫游'))}" aria-label="${esc(tx('退出漫游'))}">
                ${ICONS.close}
            </button>
        </div>
        <div class="roam-channel-popover" id="roamHudPopover" role="menu"></div>
    `;
    document.body.appendChild(hud);

    byId('roamHudChannelBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        roamState.popoverOpen = !roamState.popoverOpen;
        syncStageHud();
    });
    byId('roamHudDislikeBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        dislikeCurrentTrack();
    });
    byId('roamHudLikeBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleLikeCurrentTrack();
    });
    byId('roamHudExitBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        stopRoaming(false);
    });
    document.addEventListener('click', (e) => {
        if (!roamState.popoverOpen) return;
        const target = /** @type {Node|null} */ (e.target);
        if (hud && target && !hud.contains(target)) {
            roamState.popoverOpen = false;
            syncStageHud();
        }
    });

    return hud;
}

function syncStageHud() {
    const hud = ensureStageHudMounted();
    if (!hud) return;
    hud.classList.toggle('is-active', roamState.active);
    hud.classList.toggle('is-menu-open', roamState.active && roamState.popoverOpen);
    hud.setAttribute('aria-label', tx('漫游控制'));

    const chBtn = byId('roamHudChannelBtn');
    const chLbl = byId('roamHudChannelLbl');
    const reasonEl = byId('roamHudReason');
    const dislikeBtn = byId('roamHudDislikeBtn');
    const dislikeLbl = byId('roamHudDislikeLbl');
    const likeBtn = byId('roamHudLikeBtn');
    const exitBtn = byId('roamHudExitBtn');
    const popover = byId('roamHudPopover');

    const ch = getRoamingChannel(roamState.channelId);
    const cur = currentQueueTrack();
    const faved = isTrackFavorited(cur);

    if (chBtn) chBtn.setAttribute('aria-expanded', String(roamState.popoverOpen));
    if (chLbl) chLbl.textContent = tx(ch.shortLabel);
    if (reasonEl) {
        const txt = roamState.loading
            ? tx('正在挑下一批好歌…')
            : (cur && cur.roamReason ? String(cur.roamReason) : tx(ch.defaultReason));
        reasonEl.textContent = txt;
        reasonEl.title = txt;
    }
    if (dislikeBtn) dislikeBtn.title = tx('不喜欢这首并切换下一首');
    if (dislikeLbl) dislikeLbl.textContent = tx('不喜欢');
    if (likeBtn) {
        likeBtn.classList.toggle('is-liked', faved);
        likeBtn.innerHTML = faved ? ICONS.heartSolid : ICONS.heart;
        likeBtn.title = tx('收藏并加权同类风格');
        likeBtn.setAttribute('aria-label', tx('喜欢'));
    }
    if (exitBtn) {
        exitBtn.title = tx('退出漫游');
        exitBtn.setAttribute('aria-label', tx('退出漫游'));
    }
    if (popover) {
        const list = listRoamingChannels(false);
        popover.innerHTML = `
            <div class="roam-pop-grid">
                ${list.map((it) => `
                    <button type="button" class="roam-pop-item${it.id === roamState.channelId ? ' active' : ''}" data-roam-pop="${esc(it.id)}" role="menuitem">
                        <span class="roam-pop-title">${esc(tx(it.label))}</span>
                        <span class="roam-pop-desc">${esc(tx(it.desc))}</span>
                    </button>
                `).join('')}
            </div>
        `;
        popover.querySelectorAll('[data-roam-pop]').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = btn.getAttribute('data-roam-pop');
                if (id) switchChannel(id);
            });
        });
    }
}

function pickChannelThumbCovers(channels, queueTracks, poolTracks) {
    const out = {};
    const fallbackCovers = [];
    const seen = new Set();
    const pushCover = (c) => {
        if (typeof c === 'string' && c.trim() && !c.includes('{size}') && !seen.has(c.trim())) {
            seen.add(c.trim());
            fallbackCovers.push(c.trim());
        }
    };
    for (const t of (queueTracks || [])) pushCover(t && t.cover);
    for (const t of (poolTracks || [])) pushCover(t && t.cover);
    try { for (const f of (getFavorites() || []).slice(0, 16)) pushCover(f && f.cover); } catch (e) { logCatch(TAG, e); }
    try { for (const r of (getRecentHistory() || []).slice(0, 16)) pushCover(r && r.cover); } catch (e) { logCatch(TAG, e); }

    let rr = 0;
    for (const it of (channels || [])) {
        const chPool = roamState.previewByChannel[it.id];
        const chFirst = Array.isArray(chPool) ? chPool.find(x => x && x.cover) : null;
        if (chFirst && chFirst.cover) {
            out[it.id] = chFirst.cover;
        } else if (fallbackCovers.length > 0) {
            out[it.id] = fallbackCovers[rr % fallbackCovers.length];
            rr++;
        }
    }
    return { map: out, fallbackCovers };
}

function prewarmRoamingPreview(channelId = 'free') {
    const target = getRoamingChannel(channelId).id;
    const cached = roamState.previewByChannel[target];
    if (Array.isArray(cached) && cached.length >= 4) {
        preloadImages(collectCoverUrls(cached, 14), { limit: 14 });
        return Promise.resolve();
    }
    if (roamState.prewarmInflight) return roamState.prewarmInflight;
    const task = (async () => {
        try {
            const prefs = readPrefs();
            const signals = deriveArtistSignals();
            const localSeeds = await collectLocalSeeds();
            const { candidates } = await fetchRoamingCandidatesBatch({
                channelId: target,
                seedTrack: null,
                localSeeds,
                likedArtists: signals.likedArtists,
                dislikedArtists: signals.dislikedArtists,
                recentTitles: [],
                aiSettings: null,
                interactive: false,
            });
            const ranked = rankRoamingCandidates(candidates, {
                channelId: target,
                exploreLevel: prefs.exploreLevel,
                feedbackStore: _feedbackStore,
                existingQueue: [],
                sessionFailedKeys: roamState.sessionFailedKeys,
                sessionDislikedArtists: roamState.sessionDislikedArtists,
                pivotTasteBoost: false,
                limit: 10,
            });
            if (Array.isArray(ranked) && ranked.length) {
                roamState.previewByChannel[target] = ranked;
                await preloadImages(collectCoverUrls(ranked, 16), { limit: 16 });
                const ov = byId(OVERLAY_ID);
                if (ov && ov.classList.contains('visible')) {
                    renderHubBody();
                }
            }
        } catch (e) { logCatch(TAG, e); }
    })().finally(() => {
        if (roamState.prewarmInflight === task) roamState.prewarmInflight = null;
    });
    roamState.prewarmInflight = task;
    return task;
}

registerRoutePrewarmer('roaming', async () => {
    try { roamState.lastStatusSnap = await getSelfhostStatusCached(); } catch (e) { logCatch(TAG, e); }
    const seedCovers = [
        ...collectCoverUrls(getFavorites(), 8),
        ...collectCoverUrls(getRecentHistory(), 8),
    ];
    preloadImages(seedCovers, { limit: 14 });
    const targetCh = roamState.active ? roamState.channelId : (readPrefs().lastChannel || readPrefs().defaultChannel || 'free');
    await prewarmRoamingPreview(targetCh === 'seed' ? 'free' : targetCh);
});

async function renderHubBody() {
    const ov = ensureOverlayMounted();
    if (!ov) return;
    const body = byId('roamHubBody');
    const titleEl = byId('roamPageTitle');
    const quickBtn = byId('roamQuickStartBtn');
    const seedHeadBtn = byId('roamSeedHeadBtn');
    const closeBtn = byId('roamingCloseBtn');

    if (titleEl) titleEl.textContent = tx('听歌漫游');
    if (closeBtn) closeBtn.setAttribute('aria-label', tx('关闭'));
    if (quickBtn) quickBtn.textContent = roamState.active ? tx('回到舞台') : tx('一键漫游');

    const cur = currentQueueTrack() || state.currentSongData || null;
    if (seedHeadBtn) {
        seedHeadBtn.style.display = (cur && (cur.title || cur.song || cur.id)) ? '' : 'none';
        seedHeadBtn.textContent = tx('从当前歌漫游');
    }

    if (!body) return;
    const ch = getRoamingChannel(roamState.channelId);
    const channels = listRoamingChannels(false);
    const { likedArtists } = deriveArtistSignals();
    const stats = _feedbackStore.stats || { likes: 0, completions: 0, dislikes: 0 };

    try {
        roamState.lastStatusSnap = await getSelfhostStatusCached();
    } catch (e) { logCatch(TAG, e); }

    const st = roamState.lastStatusSnap || {};
    const livePlatCount = ['netease', 'kugou', 'qq'].filter((k) => Boolean(st[k] && st[k].alive)).length;
    const curTitle = cur ? String(cur.title || cur.song || cur.name || '').trim() : '';
    const curArtist = cur ? String(cur.artist || cur.singer || '').trim() : '';

    const fullPlaylist = Array.isArray(state.playlist) ? state.playlist : [];
    const curIdx = typeof state.currentTrackIndex === 'number' ? Math.max(0, state.currentTrackIndex) : 0;
    const previewKey = roamState.channelId === 'seed' ? 'free' : roamState.channelId;
    const cachedPreview = Array.isArray(roamState.previewByChannel[previewKey]) ? roamState.previewByChannel[previewKey] : [];
    if (!roamState.active && !cachedPreview.length) {
        prewarmRoamingPreview(previewKey);
    }

    let upNextRows = [];
    if (roamState.active && fullPlaylist.length) {
        upNextRows = fullPlaylist.slice(curIdx, curIdx + 7).map((t, offset) => ({
            track: t,
            absIndex: curIdx + offset,
            isCurrent: offset === 0,
        }));
    } else if (cachedPreview.length) {
        upNextRows = cachedPreview.slice(0, 6).map((t) => ({ track: t, absIndex: -1, isCurrent: false }));
    } else {
        const localFallback = [...(getFavorites() || []).slice(0, 4), ...(getRecentHistory() || []).slice(0, 4)];
        upNextRows = localFallback.slice(0, 6).map((t) => ({ track: t, absIndex: -1, isCurrent: false }));
    }

    const { map: thumbMap, fallbackCovers } = pickChannelThumbCovers(
        channels,
        upNextRows.map(r => r.track),
        cachedPreview
    );

    const heroCoverFront = (cur && cur.cover) || fallbackCovers[0] || '';
    const heroCoverBack = fallbackCovers.find((u) => u && u !== heroCoverFront) || '';

    /* ★ 2026-11-29 漫游页渲染签名去重：热切标签页时状态未变则跳过整页 innerHTML 重建与全量重排 */
    const upHead = upNextRows[0]?.track || {};
    const hubSig = [
        roamState.active ? 1 : 0,
        roamState.channelId,
        curTitle,
        curArtist,
        heroCoverFront,
        heroCoverBack,
        upNextRows.length,
        upHead.id || upHead.mid || upHead.hash || upHead.title || upHead.song || '',
        stats.completions,
        stats.likes,
        likedArtists.join(','),
        livePlatCount,
        document.documentElement?.lang || '',
    ].join('|');
    if (body._roamHubSig === hubSig && body.children.length > 0) {
        return;
    }
    body._roamHubSig = hubSig;

    const heroArtHtml = `
      <div class="roam-hero-art">
        ${heroCoverBack ? `<div class="roam-hero-art-back"><img src="${esc(heroCoverBack)}" alt="" loading="eager"></div>` : ''}
        <div class="roam-hero-art-front">
          ${heroCoverFront ? `<img src="${esc(heroCoverFront)}" alt="" loading="eager">` : ICONS.radio}
        </div>
      </div>`;

    const playSmallSvg = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.69L9.54 5.98A.998.998 0 0 0 8 6.82z"/></svg>';

    body.innerHTML = `
        <div class="roam-banner${roamState.active ? ' is-playing' : ''}">
            <div class="roam-hero-left">
                ${heroArtHtml}
                <div class="roam-banner-main">
                    <div class="roam-banner-kicker">
                        <span>${roamState.active ? esc(tx('漫游进行中')) : esc(tx('随心电台'))}</span>
                        ${!roamState.active ? `<span class="roam-dot-sep" aria-hidden="true"></span><span>${esc(tx('无限续播'))}</span>` : ''}
                    </div>
                    <div class="roam-banner-title">${roamState.active
                        ? `${esc(tx(ch.label))}${curTitle ? `<span class="roam-dot-sep" style="margin:0 8px" aria-hidden="true"></span>${esc(curTitle)}${curArtist ? ` - ${esc(curArtist)}` : ''}` : ''}`
                        : esc(tx('选一个氛围频道，顺着你的听歌口味无限续播'))}</div>
                    <div class="roam-banner-sub">
                        <span>${esc(roamState.active && cur && cur.roamReason ? String(cur.roamReason) : tx(ch.desc))}</span>
                    </div>
                </div>
            </div>
            <div class="roam-banner-actions">
                ${roamState.active ? `
                    <button type="button" class="roam-head-btn" id="roamBannerDislikeBtn">${esc(tx('不喜欢这首'))}</button>
                    <button type="button" class="roam-head-btn" id="roamBannerStopBtn">${esc(tx('退出漫游'))}</button>
                ` : `
                    <button type="button" class="roam-head-btn is-primary" id="roamBannerStartBtn">${esc(tx('开启随心漫游'))}</button>
                `}
            </div>
        </div>

        <section>
            <div class="roam-section-head">
                <div class="roam-section-title">${esc(tx('漫游频道'))}</div>
                <div class="roam-section-sub">${esc(tx('点击频道卡片立刻开播，自动避开近期重复与不喜欢'))}</div>
            </div>
            <div class="roam-channel-grid">
                ${channels.map((it) => {
                    const active = roamState.active && roamState.channelId === it.id;
                    const thumb = thumbMap[it.id] || '';
                    return `
                        <button type="button" class="roam-channel-card${active ? ' is-active' : ''}" data-roam-ch="${esc(it.id)}">
                            <div class="roam-card-art">
                                ${thumb
                                    ? `<img src="${esc(thumb)}" alt="" loading="eager">`
                                    : channelIcon(it.id)}
                                <span class="roam-card-playhint" aria-hidden="true">${playSmallSvg}</span>
                            </div>
                            <div class="roam-card-body">
                                <div class="roam-card-headrow">
                                    <div class="roam-card-name">${esc(tx(it.label))}</div>
                                    ${active ? `<span class="roam-card-badge">${esc(tx('漫游中'))}</span>` : ''}
                                </div>
                                <div class="roam-card-desc">${esc(tx(it.desc))}</div>
                            </div>
                        </button>
                    `;
                }).join('')}
                ${curTitle ? `
                    <button type="button" class="roam-channel-card${roamState.active && roamState.channelId === 'seed' ? ' is-active' : ''}" id="roamCardSeedBtn">
                        <div class="roam-card-art">
                            ${heroCoverFront
                                ? `<img src="${esc(heroCoverFront)}" alt="" loading="eager">`
                                : ICONS.sparkles}
                            <span class="roam-card-playhint" aria-hidden="true">${playSmallSvg}</span>
                        </div>
                        <div class="roam-card-body">
                            <div class="roam-card-headrow">
                                <div class="roam-card-name">${esc(tx('同频漫游'))}</div>
                                ${roamState.active && roamState.channelId === 'seed' ? `<span class="roam-card-badge">${esc(tx('漫游中'))}</span>` : ''}
                            </div>
                            <div class="roam-card-desc">${esc(tx('围绕这首歌延伸'))} - ${esc(curTitle)}</div>
                        </div>
                    </button>
                ` : ''}
            </div>
        </section>

        ${upNextRows.length ? `
        <section>
            <div class="roam-section-head">
                <div class="roam-section-title">${esc(tx(roamState.active ? '即将漫游' : '频道精选预览'))}</div>
                <div class="roam-section-sub">${esc(tx(roamState.active ? '点击任意曲目可立即切听' : '点选曲目开启同频或切入电台'))}</div>
            </div>
            <div class="roam-queue-list">
                ${upNextRows.map((entry, idx) => {
                    const t = entry.track || {};
                    const tName = String(t.title || t.song || t.name || tx('未知歌曲')).trim();
                    const tArt = String(t.artist || t.singer || tx('未知歌手')).trim();
                    const tCov = t.cover || '';
                    const tReason = t.roamReason ? String(t.roamReason) : (entry.isCurrent ? tx('正在播放') : tx(ch.label));
                    return `
                        <div class="roam-queue-row${entry.isCurrent ? ' is-current' : ''}" data-roam-qidx="${idx}" data-roam-abs="${entry.absIndex}">
                            ${tCov
                                ? `<img class="roam-queue-art" src="${esc(tCov)}" alt="" loading="eager">`
                                : `<div class="roam-queue-art">${ICONS.radio}</div>`}
                            <div class="roam-queue-info">
                                <div class="roam-queue-title">${esc(tName)}</div>
                                <div class="roam-queue-sub">${esc(tArt)}</div>
                            </div>
                            <span class="roam-queue-tag">${esc(tReason)}</span>
                        </div>
                    `;
                }).join('')}
            </div>
        </section>
        ` : ''}

        <section class="roam-taste-strip">
            <div class="roam-taste-left">
                <span class="roam-taste-lbl">${esc(tx('口味记忆'))}</span>
                <div class="roam-chip-list">
                    ${likedArtists.length
                        ? likedArtists.map((name) => `<span class="roam-chip is-on">${esc(name)}</span>`).join('')
                        : `<span class="roam-section-sub">${esc(tx('多听几首或点红心，我会逐渐记住你偏爱的歌手'))}</span>`}
                </div>
            </div>
            <div class="roam-taste-right">
                <div class="roam-stat-row">
                    <span class="roam-stat-item"><b>${stats.completions}</b><span>${esc(tx('完整收听'))}</span></span>
                    <span class="roam-stat-item"><b>${stats.likes}</b><span>${esc(tx('漫游红心'))}</span></span>
                    ${livePlatCount > 0 ? `<span class="roam-chip is-on">${livePlatCount} ${esc(tx('平台在线'))}</span>` : ''}
                </div>
                <button type="button" class="roam-head-btn" id="roamResetTasteBtn">${esc(tx('清空记忆'))}</button>
            </div>
        </section>
    `;

    body.querySelectorAll('[data-roam-ch]').forEach((card) => {
        card.addEventListener('click', () => {
            const id = card.getAttribute('data-roam-ch');
            if (id) startRoaming(id, { interactive: true });
        });
    });
    body.querySelectorAll('[data-roam-qidx]').forEach((row) => {
        row.addEventListener('click', () => {
            const qidx = Number(row.getAttribute('data-roam-qidx'));
            const abs = Number(row.getAttribute('data-roam-abs'));
            const entry = upNextRows[qidx];
            if (!entry || !entry.track) return;
            if (roamState.active && abs >= 0 && Array.isArray(state.playlist) && abs < state.playlist.length) {
                roamState.outcomeConsumedForKey = '';
                loadPlaylistTrack(abs);
            } else {
                startRoaming('seed', { seedTrack: entry.track, keepSeedPlaying: false, interactive: true });
            }
        });
    });
    byId('roamCardSeedBtn')?.addEventListener('click', () => startFromCurrent());
    byId('roamBannerStartBtn')?.addEventListener('click', () => startRoaming(readPrefs().lastChannel || 'free', { interactive: true }));
    byId('roamBannerStageBtn')?.addEventListener('click', () => Aria.workspaceHub?.toStage?.());
    byId('roamBannerStopBtn')?.addEventListener('click', () => stopRoaming(false));
    byId('roamBannerDislikeBtn')?.addEventListener('click', () => dislikeCurrentTrack());
    byId('roamResetTasteBtn')?.addEventListener('click', () => {
        _feedbackStore = createEmptyFeedbackStore();
        roamState.sessionDislikedArtists.clear();
        roamState.sessionFailedKeys.clear();
        saveFeedbackStore(_feedbackStore);
        setHint(tx('已清空漫游口味记忆'));
        renderHubBody();
    });
}

function openHub() {
    const ov = ensureOverlayMounted();
    if (!ov) return;
    if (Aria.workspaceHub && typeof Aria.workspaceHub.openRoute === 'function') {
        ov.classList.add('visible');
    } else {
        searchOverlay?.classList.remove('visible');
        favoritesOverlay?.classList.remove('visible');
        ov.classList.add('visible');
    }
    renderHubBody();
}

function closeHub() {
    const ov = byId(OVERLAY_ID);
    if (ov) ov.classList.remove('visible');
}

function startFromCurrent() {
    const cur = currentQueueTrack() || state.currentSongData;
    if (!cur || (!cur.title && !cur.song && !cur.id)) {
        setHint(tx('请先播放一首歌再围绕它漫游'));
        return;
    }
    startRoaming('seed', {
        seedTrack: cur,
        keepSeedPlaying: Boolean(audio && audio.src && !audio.ended),
        interactive: true,
    });
}

function syncAllUI() {
    syncStageHud();
    const ov = byId(OVERLAY_ID);
    if (ov && ov.classList.contains('visible')) {
        renderHubBody();
    }
}

/* ==================== 6. 设置页注册（playback 标签下，持久化于 appSettings.interface.roaming） ==================== */

function channelOptions() {
    return listRoamingChannels(false).map((ch) => ({ value: ch.id, label: tx(ch.label) }));
}

function exploreOptions() {
    return [
        { value: 'conservative', label: tx('偏熟悉') },
        { value: 'balanced', label: tx('均衡推荐') },
        { value: 'adventurous', label: tx('重探索') },
    ];
}

function mountRoamingSettingsUI(wrapper) {
    if (!wrapper || byId('roamingSettingsGroup')) return;
    const prefs = readPrefs();
    const group = document.createElement('div');
    group.className = 'settings-group';
    group.id = 'roamingSettingsGroup';
    group.innerHTML = `
        <div class="settings-group-title">${esc(tx('听歌漫游'))}</div>
        <div class="setting-row">
            <div>
                <div class="setting-label">${esc(tx('默认漫游频道'))}</div>
                <div class="setting-desc">${esc(tx('点击一键漫游或无队列自动开启时使用的频道'))}</div>
            </div>
            <div class="setting-control">
                <div class="setting-dropdown" id="roamDefaultChannelDd"></div>
            </div>
        </div>
        <div class="setting-row">
            <div>
                <div class="setting-label">${esc(tx('探索度偏好'))}</div>
                <div class="setting-desc">${esc(tx('控制推荐流里熟人歌手与陌生新歌的比例'))}</div>
            </div>
            <div class="setting-control">
                <div class="setting-dropdown" id="roamExploreLevelDd"></div>
            </div>
        </div>
        <div class="setting-row">
            <div>
                <div class="setting-label">${esc(tx('同步红心与不喜欢到自建平台'))}</div>
                <div class="setting-desc">${esc(tx('开启后漫游里的红心和不喜欢会同步给已登录的平台账号'))}</div>
            </div>
            <div class="setting-control">
                <button type="button" class="setting-toggle" id="roamSyncFeedbackToggle"></button>
            </div>
        </div>
        <div class="setting-row">
            <div>
                <div class="setting-label">${esc(tx('空队列启动时自动漫游'))}</div>
                <div class="setting-desc">${esc(tx('打开软件且当前没有待播歌曲时自动续播推荐流'))}</div>
            </div>
            <div class="setting-control">
                <button type="button" class="setting-toggle" id="roamAutoBootToggle"></button>
            </div>
        </div>
        <div class="setting-row">
            <div>
                <div class="setting-label">${esc(tx('打开漫游工作台'))}</div>
                <div class="setting-desc">${esc(tx('选择漫游频道或查看口味记录'))}</div>
            </div>
            <div class="setting-control">
                <button type="button" class="setting-btn" id="roamOpenHubFromSettingsBtn">${esc(tx('打开'))}</button>
            </div>
        </div>
    `;
    wrapper.appendChild(group);

    const chDd = byId('roamDefaultChannelDd');
    if (chDd) {
        mountDropdown(chDd, channelOptions(), prefs.defaultChannel, {
            onSelect: (opt) => writePrefs({ defaultChannel: opt.value }),
        });
    }
    const expDd = byId('roamExploreLevelDd');
    if (expDd) {
        mountDropdown(expDd, exploreOptions(), prefs.exploreLevel, {
            onSelect: (opt) => writePrefs({ exploreLevel: opt.value }),
        });
    }
    mountToggle(byId('roamSyncFeedbackToggle'), prefs.syncPlatformFeedback, (on) => writePrefs({ syncPlatformFeedback: on }));
    mountToggle(byId('roamAutoBootToggle'), prefs.autoStartOnEmpty, (on) => writePrefs({ autoStartOnEmpty: on }));

    byId('roamOpenHubFromSettingsBtn')?.addEventListener('click', () => {
        if (Aria.workspaceHub && typeof Aria.workspaceHub.openRoute === 'function') {
            Aria.workspaceHub.openRoute('roaming');
        } else {
            byId('settingsOverlay')?.classList.remove('visible');
            openHub();
        }
    });
}

function syncSettingsUI() {
    const prefs = readPrefs();
    const chDd = byId('roamDefaultChannelDd');
    if (chDd) syncDropdownSelection(chDd, prefs.defaultChannel, channelOptions(), { fallbackFirst: true });
    const expDd = byId('roamExploreLevelDd');
    if (expDd) syncDropdownSelection(expDd, prefs.exploreLevel, exploreOptions(), { fallbackFirst: true });
    syncToggle(byId('roamSyncFeedbackToggle'), prefs.syncPlatformFeedback);
    syncToggle(byId('roamAutoBootToggle'), prefs.autoStartOnEmpty);
}

registerSettingsGroup('playback', {
    id: 'roaming-mode',
    order: 45,
    render: (wrapper) => mountRoamingSettingsUI(wrapper),
    onMount: syncSettingsUI,
    onShow: syncSettingsUI,
});

/* ==================== 7. 对外 API（Aria.roaming 唯一挂载点） ==================== */

function handleBeforeTrackStep(delta, opts) {
    if (!roamState.active) return;
    const o = opts || {};
    if (o.reason === 'auto') {
        recordOutcomeOnTrack('ended');
    } else if (delta > 0) {
        recordOutcomeOnTrack('manual-skip');
    }
}

Aria.set('roaming', {
    isActive: () => roamState.active,
    state: () => ({
        active: roamState.active,
        channelId: roamState.channelId,
        loading: roamState.loading,
        sourcesUsed: roamState.lastSourcesUsed,
    }),
    start: (channelId, opts) => startRoaming(channelId, opts),
    startFromCurrent: () => startFromCurrent(),
    stop: () => stopRoaming(false),
    switchChannel: (id) => switchChannel(id),
    dislikeCurrent: () => dislikeCurrentTrack(),
    likeCurrent: () => toggleLikeCurrentTrack(),
    openHub: () => openHub(),
    closeHub: () => closeHub(),
    onQueueWatermark: () => onQueueWatermark(),
    advancePastTail: () => advanceNextRoamingTrack(),
    onBeforeTrackStep: (delta, opts) => handleBeforeTrackStep(delta, opts),
    onTrackPlayFailed: (songInfo, failGen) => onTrackPlayFailed(songInfo, failGen),
});

/* ==================== 8. 初始化装配 ==================== */

function initRoamingMode() {
    if (typeof document === 'undefined') return;
    ensureOverlayMounted();
    ensureStageHudMounted();
    syncStageHud();

    window.addEventListener('aria:languagechange', () => {
        try {
            syncAllUI();
            const grp = byId('roamingSettingsGroup');
            if (grp && grp.parentElement) {
                const parent = grp.parentElement;
                grp.remove();
                mountRoamingSettingsUI(parent);
            }
        } catch (e) { logCatch(TAG, e); }
    });

    // 若用户开启了「空队列启动时自动漫游」，启动稳定后若无待播歌曲则后台温和开启
    window.addEventListener('load', () => {
        setTimeout(() => {
            try {
                const prefs = readPrefs();
                if (!prefs.autoStartOnEmpty || roamState.active) return;
                const pl = Array.isArray(state.playlist) ? state.playlist : [];
                if (pl.length > 0 || (audio && audio.src)) return;
                startRoaming(prefs.defaultChannel, { interactive: false, toStage: false });
            } catch (e) { logCatch(TAG, e); }
        }, 1400);
    }, { once: true });

    logInfo(TAG, '听歌漫游模块已挂载');
}

if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initRoamingMode, { once: true });
    } else {
        initRoamingMode();
    }
}

export {
    closeHub,
    dislikeCurrentTrack,
    openHub,
    startFromCurrent,
    startRoaming,
    stopRoaming,
    switchChannel,
    toggleLikeCurrentTrack,
};
