/* ============================================================
 * app/335-stage-control-panel.js — Aria 4.0 正在播放右侧统一控制面板（全功能内联版）
 *
 * 6 大深度页签，所有高频能力均在当前舞台旁原地完成（不打断歌词画面，不踢回旧弹窗）：
 *  1. 样式（Style）：23 模式速切、Schema 核心实时参数、重置默认、字号/字重/背景律动、4 级作用域预设保存（单曲/歌单/歌手/全局）；
 *  2. 队列（Queue）：原生拖拽排序、播放模式切换、存为歌单、下一首插播、队列 / 最近播放双视图；
 *  3. 歌词（Lyrics）：并发多源实时探测（匹配度/逐字/双语徽章 + 点击直切）、本地 LRC 导入、偏移与排版滑块、全文歌词点击跳转；
 *  4. 声音（Audio）：音量滑块、实时信号链路、倍速、真内联 10 段均衡器滑块 + 预设、空间音频/虚拟声场开关、内联睡眠定时器；
 *  5. 详情（Track）：统一歌曲身份、跨 QQ/网易云/酷狗/扩展源元数据搜索、同版本/其他版本分组、独立选封面/歌词源与手动覆写；
 *  6. 设备（Devices）：桌面歌词、桌面小组件/动态壁纸、手机遥控器局域网地址与在线状态、外接播放器接管。
 * ============================================================ */
import Aria from './000-aria-ns.js';
import { audio } from './20-lyrics-render.js';
import { songArtistEl, songTitleEl } from './30-dom-refs.js';
import { setLyricOffset } from './40-playback-state.js';
import { togglePlayPause, updatePlaybackPosition } from './65-playback-position.js';
import { updateVolume } from './70-audio-engine.js';
import { setPlayMode } from './75-play-mode.js';
import { applyPlaybackRate } from './85-rate-download.js';
import { nextTrack, prevTrack } from './95-track-loading.js';
import { sanitizeImageUrl, setBlurBackground, setCoverImage } from './100-cover-background.js';
import { setHint } from './120-search-results.js';
import { saveQueueAsPlaylist } from './130-playlists.js';
import { loadPlaylistTrack } from './135-crossfade.js';
import {
    applyLyricSourceResult,
    currentLyricSource,
    probeLyricSourcesAvailability,
    switchLyricSource,
} from './170-lyric-sources.js';
import { loadOnlineSong } from './175-track-index-online.js';
import { saveSettings } from './180-boot-config.js';
import { applyModeSettings } from './190-settings-fontsize.js';
import { applyFontWeight } from './210-color-multilang.js';
import { showPlaySourceModal } from './275-play-source.js';
import { API_BASE, EQ_BANDS, EQ_LABELS as EQ_BAND_LABELS, EQ_PRESETS } from '../config/constants.js';
import { APPEARANCE_FAMILIES, APPEARANCE_MODES, APPEARANCE_SECTIONS } from '../config/appearanceSchema.js';
import { DEFAULT_SETTINGS } from '../config/defaults.js';
import { getActiveAudio, registerAudioListener } from '../core/dualDeck.js';
import {
    applyEqGains,
    applyEqPreset,
    applySpatialAudio,
    applyVirtualStage,
    getCustomEqs,
    initEqAudioGraph,
    saveEqSettings,
    setEqBand,
} from '../core/equalizer.js';
import { getModeThumbnail } from '../core/studio/modeThumbnails.js';
import { translatePhrase } from '../core/i18n.js';
import { canonicalTrackIdentity, groupRelatedVersions, trackIdentityStore } from '../core/library/trackIdentity.js';
import { isNativeDeck } from '../core/nativeDeck.js';
import { commands, registerCommandHandlers } from '../core/playback/commands.js';
import {
    SLEEP_PRESET_MINUTES,
    cancelSleepTimer,
    getSleepRemainingMs,
    isSleepActive,
    startSleepTimer,
} from '../core/sleepTimer.js';
import {
    makeArtistScopeKey,
    makeGlobalScopeKey,
    makePlaylistScopeKey,
    makeTrackScopeKey,
    studioPresetStore,
} from '../core/studio/presetStore.js';
import { state } from '../infrastructure/state.js';
import { parseEnhancedLrc } from '../services/enhancedLrcConverter.js';
import {
    EXTRA_SOURCE_IDS,
    EXTRA_SOURCE_LABELS,
    isPlatformEnabledCached,
    searchExtraSource,
} from '../services/extraSourcesApi.js';
import { logCatch } from '../services/log.js';
import { fetchKugouVendorSearch, proxyFetch } from '../services/musicApi.js';
import { channelMeta, describeDetail, qualityLabel } from '../services/playSource.js';
import { getPlaylists } from '../services/playlistService.js';
import { esc, formatTime } from '../utils/formatters.js';
import { hasRealWordTiming } from '../parsers/lyricMatch.js';
import { openShortcutGuide } from '../ui/shortcutGuide.js';

const TAG = 'stagePanel';
const PANEL_ID = 'ariaStagePanel';
const BACKDROP_ID = 'ariaStagePanelBackdrop';
const TRIGGER_ID = 'ariaStagePanelBtn';
const RECENT_KEY = 'aria_recent_history';
const LAST_TAB_KEY = 'aria_stage_panel_tab';

const _ICON_PANEL = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5"/><line x1="15" y1="4" x2="15" y2="20"/></svg>';
const ICON_PIN = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>';
const ICON_CLOSE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" aria-hidden="true"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>';
const ICON_DRAG = '<svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor" aria-hidden="true"><circle cx="5.5" cy="4" r="1.2"/><circle cx="10.5" cy="4" r="1.2"/><circle cx="5.5" cy="8" r="1.2"/><circle cx="10.5" cy="8" r="1.2"/><circle cx="5.5" cy="12" r="1.2"/><circle cx="10.5" cy="12" r="1.2"/></svg>';
const ICON_CHEVRON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 6 8 10 12 6"/></svg>';

const TABS = [
    { id: 'style', label: '样式' },
    { id: 'queue', label: '队列' },
    { id: 'lyrics', label: '歌词' },
    { id: 'audio', label: '声音' },
    { id: 'track', label: '详情' },
    { id: 'devices', label: '设备' },
];

const LYRIC_SOURCE_LIST = [
    { key: 'tencent', name: 'QQ 音乐' },
    { key: 'netease', name: '网易云音乐' },
    { key: 'kugou', name: '酷狗音乐 (KRC)' },
    { key: 'kuwo', name: '酷我音乐' },
    { key: 'amll', name: 'AMLL 逐字库' },
    { key: 'lrclib', name: 'LRCLIB 开放词库' },
];

const PLAY_MODE_OPTS = [
    { id: 'sequence', label: '顺序播放' },
    { id: 'loop', label: '单曲循环' },
    { id: 'random', label: '随机播放' },
];

/** @param {string} zh */
function tx(zh) {
    try { return translatePhrase(zh); } catch (e) { logCatch(TAG, e); return zh; }
}

function getAppSettings() {
    return /** @type {any} */ (globalThis).appSettings || null;
}

function getCurrentMode() {
    const g = /** @type {any} */ (globalThis);
    return String(g.currentViewMode || 'cover');
}

function getCurrentSong() {
    const g = /** @type {any} */ (globalThis);
    return (g.currentSongData && typeof g.currentSongData === 'object') ? g.currentSongData : {};
}

function getModeLabel(modeId) {
    const hit = APPEARANCE_MODES.find((m) => m.id === modeId);
    return hit ? hit.label : modeId;
}

function readRecentHistory() {
    try {
        const raw = localStorage.getItem(RECENT_KEY);
        const list = raw ? JSON.parse(raw) : [];
        return Array.isArray(list) ? list : [];
    } catch (e) {
        logCatch(TAG, e);
        return [];
    }
}

/* ==================== 作用域预设实时应用 ==================== */

let _applyingPreset = false;
let _lastResolvedTrackKey = '';
let _lastActiveBinding = null;

/**
 * 采集当前活跃模式的完整预设快照
 * @param {string} [modeOverride]
 */
export function captureCurrentVisualSnapshot(modeOverride) {
    const mode = String(modeOverride || getCurrentMode());
    const cfg = getAppSettings();
    const ms = (cfg && cfg.modeSettings && cfg.modeSettings[mode]) ? { ...cfg.modeSettings[mode] } : {};
    const iface = (cfg && cfg.interface) || {};
    const bg = (cfg && cfg.background) || {};
    return {
        mode,
        modeParams: ms,
        fontFamily: typeof iface.fontFamily === 'string' ? iface.fontFamily : 'default',
        fontWeight: Number(iface.fontWeight) || 0,
        bgAudioPulse: bg.bgAudioPulse !== false,
        bgAudioPulseStrength: Number.isFinite(Number(bg.bgAudioPulseStrength)) ? Number(bg.bgAudioPulseStrength) : 60,
    };
}

/**
 * 应用一份视觉预设到当前舞台与配置
 * @param {any} preset
 * @param {{ persist?: boolean, markTemp?: boolean }} [opts]
 */
export function applyVisualPreset(preset, opts = {}) {
    if (!preset || !preset.mode) return false;
    _applyingPreset = true;
    try {
        const cfg = getAppSettings();
        const mode = String(preset.mode);
        if (cfg) {
            if (!cfg.modeSettings) cfg.modeSettings = {};
            cfg.modeSettings[mode] = {
                ...(cfg.modeSettings[mode] || {}),
                ...(preset.modeParams || {}),
            };
            if (typeof preset.fontWeight === 'number') {
                if (!cfg.interface) cfg.interface = {};
                cfg.interface.fontWeight = preset.fontWeight;
                applyFontWeight(preset.fontWeight);
            }
            if (typeof preset.bgAudioPulse === 'boolean') {
                if (!cfg.background) cfg.background = {};
                cfg.background.bgAudioPulse = preset.bgAudioPulse;
            }
            if (typeof preset.bgAudioPulseStrength === 'number') {
                if (!cfg.background) cfg.background = {};
                cfg.background.bgAudioPulseStrength = preset.bgAudioPulseStrength;
            }
            if (Aria.energyMotion && typeof Aria.energyMotion.syncBgPulse === 'function') {
                Aria.energyMotion.syncBgPulse();
            }
        }
        studioPresetStore.recordRecentMode(mode);
        if (typeof Aria.switchViewMode === 'function') {
            Aria.switchViewMode(mode);
        }
        try { applyModeSettings(mode); } catch (e) { logCatch(TAG, e); }
        if (opts.persist) saveSettings();
        return true;
    } catch (e) {
        logCatch(TAG, e);
        return false;
    } finally {
        setTimeout(() => { _applyingPreset = false; }, 120);
    }
}

function resolveAndApplyPresetForCurrentTrack() {
    if (_applyingPreset) return;
    const song = getCurrentSong();
    const tKey = makeTrackScopeKey(song);
    if (!tKey || tKey === _lastResolvedTrackKey) return;
    _lastResolvedTrackKey = tKey;
    studioPresetStore.clearTemporaryOverride();
    const g = /** @type {any} */ (globalThis);
    const playlistId = String(g.currentPlaylistId || '');
    const hit = studioPresetStore.resolveForContext({ song, playlistId });
    _lastActiveBinding = hit.binding || null;
    if (hit.preset) {
        applyVisualPreset(hit.preset, { persist: false });
    }
}

/* ==================== 断点续播快照（含队列上下文） ==================== */

let _lastResumeSaveAt = 0;

function persistResumeSnapshot(force = false) {
    const now = Date.now();
    if (!force && now - _lastResumeSaveAt < 5000) return;
    const song = getCurrentSong();
    if (!song || !song.title) return;
    _lastResumeSaveAt = now;
    try {
        const activeEl = getActiveAudio() || audio;
        const curSec = (activeEl && Number.isFinite(activeEl.currentTime)) ? activeEl.currentTime : 0;
        const durSec = (activeEl && Number.isFinite(activeEl.duration)) ? activeEl.duration : 0;
        const tracks = commands.queue.getTracks();
        const curIdx = commands.queue.currentIndex();
        const queuePreview = tracks.slice(curIdx + 1, curIdx + 12).map((t) => ({
            title: t.title || t.song || t.name || '',
            artist: t.artist || t.singer || '',
            album: t.album || '',
            source: t.source || '',
            id: t.id || '',
            mid: t.mid || '',
            hash: t.hash || '',
            url: t.audioUrl || t.url || '',
        }));
        studioPresetStore.saveResumeSession({
            title: song.title || song.song || '',
            artist: song.artist || song.singer || '',
            album: song.album || '',
            cover: song.cover || '',
            source: song.source || '',
            id: song.id || '',
            mid: song.mid || '',
            url: song.url || '',
            currentTimeSec: curSec,
            durationSec: durSec,
            viewMode: getCurrentMode(),
            queuePreview,
        });
    } catch (e) {
        logCatch(TAG, e);
    }
}

/* ==================== Stage 5: 统一歌曲身份与 Folia 式元数据覆写 ==================== */

let _lastAppliedIdentityKey = '';

function syncTrackTextToDom(title, artist) {
    if (typeof document === 'undefined') return;
    if (title) {
        if (songTitleEl) songTitleEl.textContent = title;
        const bt = document.getElementById('bottomSongTitle');
        if (bt) bt.textContent = title;
        const ht = document.getElementById('ariaWsNowTitle');
        if (ht) ht.textContent = title;
    }
    if (artist) {
        if (songArtistEl) songArtistEl.textContent = artist;
        const ba = document.getElementById('bottomSongArtist');
        if (ba) ba.textContent = artist;
        const ha = document.getElementById('ariaWsNowArtist');
        if (ha) ha.textContent = artist;
    }
}

function syncCoverToDom(url) {
    const clean = sanitizeImageUrl(url || '');
    if (!clean) return;
    try { setCoverImage(clean); } catch (e) { logCatch(TAG, e); }
    try { setBlurBackground(clean); } catch (e) { logCatch(TAG, e); }
    if (typeof document !== 'undefined') {
        const hm = /** @type {HTMLImageElement|null} */ (document.getElementById('ariaWsNowCover'));
        if (hm) hm.src = clean;
    }
}

function captureOriginalSongMeta(song) {
    if (!song || typeof song !== 'object' || song.__ariaOrigMeta) return;
    song.__ariaOrigMeta = {
        title: String(song.title || song.song || ''),
        artist: String(song.artist || song.singer || ''),
        album: String(song.album || ''),
        cover: String(song.cover || ''),
    };
}

/**
 * 将本地持久化的元数据覆写实时应用到当前曲目（封面 / 标题 / 歌手 / 专辑 / 歌词源）
 * @param {any} song
 * @param {{ applyLyric?: boolean, force?: boolean }} [opts]
 */
export function applyTrackIdentityOverride(song, opts = {}) {
    if (!song || typeof song !== 'object') return false;
    const idInfo = canonicalTrackIdentity(song);
    const trackKey = idInfo.exactKey || idInfo.key;
    if (!trackKey) return false;
    const ov = trackIdentityStore.getOverride(song);
    if (!ov) return false;

    captureOriginalSongMeta(song);
    if (ov.title) {
        song.title = ov.title;
        song.song = ov.title;
    }
    if (ov.artist) {
        song.artist = ov.artist;
        song.singer = ov.artist;
    }
    if (ov.album) song.album = ov.album;
    syncTrackTextToDom(ov.title || '', ov.artist || '');

    if (ov.cover) {
        const clean = sanitizeImageUrl(ov.cover);
        song.cover = clean;
        syncCoverToDom(clean);
    }

    if (opts.applyLyric && ov.lyricSource && (opts.force || _lastAppliedIdentityKey !== trackKey)) {
        _lastAppliedIdentityKey = trackKey;
        void switchLyricSource(ov.lyricSource).catch((e) => logCatch(TAG, e));
    } else if (opts.applyLyric) {
        _lastAppliedIdentityKey = trackKey;
    }
    return true;
}

export function restoreOriginalTrackMetadata(song) {
    if (!song || typeof song !== 'object') return false;
    const orig = song.__ariaOrigMeta || null;
    const cleared = trackIdentityStore.clearOverride(orig || song);
    if (orig) {
        song.title = orig.title;
        song.song = orig.title;
        song.artist = orig.artist;
        song.singer = orig.artist;
        song.album = orig.album;
        song.cover = orig.cover;
        syncTrackTextToDom(orig.title, orig.artist);
        if (orig.cover) syncCoverToDom(orig.cover);
    }
    _lastAppliedIdentityKey = '';
    return cleared || Boolean(orig);
}

function normCandidate(raw, source, sourceLabel, lyricKey) {
    if (!raw || typeof raw !== 'object') return null;
    const title = String(raw.title || raw.song || raw.songname || raw.name || '').trim();
    if (!title) return null;
    let artist = String(raw.artist || raw.singer || '').trim();
    if (!artist && Array.isArray(raw.artists)) {
        artist = raw.artists.map((a) => (a && a.name) || '').filter(Boolean).join(' / ');
    }
    if (!artist && Array.isArray(raw.ar)) {
        artist = raw.ar.map((a) => (a && a.name) || '').filter(Boolean).join(' / ');
    }
    const album = String(
        raw.album || raw.albumname || (raw.al && raw.al.name) || (raw.album && raw.album.name) || ''
    ).trim();
    let cover = String(raw.cover || (raw.al && raw.al.picUrl) || '').trim();
    if (!cover && raw.albummid) {
        cover = `https://y.gtimg.cn/music/photo_new/T002R500x500M000${raw.albummid}.jpg`;
    }
    if (cover) cover = sanitizeImageUrl(cover.replace(/^http:\/\//, 'https://'));
    const idInfo = canonicalTrackIdentity({ title, artist });
    return {
        source,
        sourceLabel,
        lyricKey,
        id: String(raw.id || raw.songid || raw.songmid || raw.mid || ''),
        mid: String(raw.mid || raw.songmid || ''),
        title,
        artist: artist || tx('未知歌手'),
        album,
        cover,
        versionLabel: idInfo.displayVersion,
    };
}

async function searchMetadataCandidates(query) {
    const q = String(query || '').trim();
    if (!q) return [];

    const tasks = [];
    const fetchJsonWithTimeout = async (url, ms = 4200) => {
        const ac = new AbortController();
        const tid = setTimeout(() => ac.abort(), ms);
        try {
            const res = await fetch(url, { signal: ac.signal });
            if (!res.ok) return null;
            return await res.json();
        } catch (e) {
            logCatch(TAG, e);
            return null;
        } finally {
            clearTimeout(tid);
        }
    };

    if (isPlatformEnabledCached('tencent')) {
        tasks.push((async () => {
            const j = await fetchJsonWithTimeout(`/api/selfhost/qq/proxy?path=${encodeURIComponent(`/getSearchByKey?key=${encodeURIComponent(q)}&num=5&page=1`)}`);
            const list = j?.response?.data?.song?.list || j?.data?.song?.list || [];
            if (Array.isArray(list) && list.length) {
                return list.slice(0, 4).map((x) => normCandidate(x, 'tencent', 'QQ 音乐', 'tencent')).filter(Boolean);
            }
            const res = await proxyFetch(`${API_BASE}/tencent?word=${encodeURIComponent(q)}&num=4&page=1`, { timeout: 4000 }).catch(() => null);
            const vj = res ? await res.json().catch(() => null) : null;
            const arr = Array.isArray(vj?.data) ? vj.data : [];
            return arr.slice(0, 4).map((x) => normCandidate(x, 'tencent', 'QQ 音乐', 'tencent')).filter(Boolean);
        })());
    }

    if (isPlatformEnabledCached('netease')) {
        tasks.push((async () => {
            const j = await fetchJsonWithTimeout(`/api/selfhost/netease/proxy?path=${encodeURIComponent(`/search?keywords=${encodeURIComponent(q)}&limit=5&offset=0&type=1`)}`);
            const list = j?.result?.songs || j?.data?.result?.songs || [];
            if (Array.isArray(list) && list.length) {
                return list.slice(0, 4).map((x) => normCandidate(x, 'netease', '网易云音乐', 'netease')).filter(Boolean);
            }
            const res = await proxyFetch(`${API_BASE}/netease?word=${encodeURIComponent(q)}&num=4&page=1`, { timeout: 4000 }).catch(() => null);
            const vj = res ? await res.json().catch(() => null) : null;
            const arr = Array.isArray(vj?.data) ? vj.data : [];
            return arr.slice(0, 4).map((x) => normCandidate(x, 'netease', '网易云音乐', 'netease')).filter(Boolean);
        })());
    }

    if (isPlatformEnabledCached('kugou')) {
        tasks.push((async () => {
            const list = await fetchKugouVendorSearch(q, 1, 4).catch(() => null);
            if (!Array.isArray(list)) return [];
            return list.slice(0, 4).map((x) => normCandidate(x, 'kugou', '酷狗音乐', 'kugou')).filter(Boolean);
        })());
    }

    /* 已启用的扩展音源也参与元数据匹配（如 Apple Music / Spotify / YTMusic 等） */
    for (const eid of EXTRA_SOURCE_IDS) {
        if (!isPlatformEnabledCached(eid)) continue;
        tasks.push((async () => {
            const r = await searchExtraSource(eid, q, 1, 3).catch(() => null);
            const arr = (r && r.ok && Array.isArray(r.list)) ? r.list : [];
            const lbl = EXTRA_SOURCE_LABELS[eid] || eid;
            return arr.slice(0, 3).map((x) => normCandidate(x, eid, lbl, 'netease')).filter(Boolean);
        })());
    }

    /* 兜底本机 /api/cover */
    tasks.push((async () => {
        const parts = q.split(/\s+/);
        const titlePart = parts[0] || q;
        const artistPart = parts.slice(1).join(' ');
        const j = await fetchJsonWithTimeout(`/api/cover?title=${encodeURIComponent(titlePart)}&artist=${encodeURIComponent(artistPart)}`, 3200);
        if (j && j.cover) {
            return [normCandidate({ title: titlePart, artist: artistPart, cover: j.cover }, j.source || 'netease', tx('在线封面'), j.source === 'tencent' ? 'tencent' : 'netease')].filter(Boolean);
        }
        return [];
    })());

    const settled = await Promise.all(tasks);
    const merged = [];
    const seen = new Set();
    for (const batch of settled) {
        for (const item of (batch || [])) {
            const sig = `${item.source}:${item.title}:${item.artist}:${item.cover}`;
            if (seen.has(sig)) continue;
            seen.add(sig);
            merged.push(item);
        }
    }
    return merged.slice(0, 12);
}

/* ==================== 右侧统一控制面板状态与渲染 ==================== */

function readSavedPanelTab() {
    try {
        const saved = localStorage.getItem(LAST_TAB_KEY) || '';
        if (TABS.some((t) => t.id === saved)) return saved;
    } catch (e) { logCatch(TAG, e); }
    return 'style';
}

function savePanelTab(tab) {
    try { localStorage.setItem(LAST_TAB_KEY, tab); } catch (e) { logCatch(TAG, e); }
}

const panelState = {
    open: false,
    pinned: false,
    tab: readSavedPanelTab(),
    tabDir: 0,               /* -1 向左切换, +1 向右切换, 0 无方向 */
    familyFilter: 'all',
    modePickerOpen: false,
    queueSub: 'current',     /* 'current' | 'history' */
    dragFromIdx: -1,
    matchQuery: '',
    matchForKey: '',
    matchLoading: false,
    matchError: '',
    matchCandidates: /** @type {Array<any>} */ ([]),
    previewCover: '',
    remoteInfo: /** @type {{ remoteUrl?: string, ip?: string, port?: string, viewers?: number }|null} */ (null),
    remoteLoading: false,
    remoteAttempted: false,
    copyNotice: '',
    selectedBindPlId: '',
    sleepTickTimer: 0,
};

function stopSleepTick() {
    if (panelState.sleepTickTimer) {
        clearInterval(panelState.sleepTickTimer);
        panelState.sleepTickTimer = 0;
    }
}

function syncSleepTick() {
    stopSleepTick();
    if (!panelState.open || panelState.tab !== 'audio' || !isSleepActive()) return;
    panelState.sleepTickTimer = window.setInterval(() => {
        const el = document.getElementById('a4SleepRemVal');
        if (!el || !isSleepActive()) {
            stopSleepTick();
            if (panelState.open && panelState.tab === 'audio') renderPanel();
            return;
        }
        el.textContent = `${tx('剩余')} ${formatTime(getSleepRemainingMs())}`;
    }, 1000);
}

async function fetchRemoteInfo(force = false) {
    if (panelState.remoteLoading) return;
    if (panelState.remoteInfo && !force) return;
    panelState.remoteLoading = true;
    panelState.remoteAttempted = true;
    panelState.remoteInfo = null;
    try {
        const res = await fetch('/api/remote/info');
        if (res.ok) {
            const j = await res.json();
            if (j?.ok && j.ip && j.port && j.remoteUrl === `http://${j.ip}:${j.port}/remote.html`) {
                panelState.remoteInfo = {
                    remoteUrl: j.remoteUrl,
                    ip: String(j.ip || ''),
                    port: String(j.port || location.port || '8001'),
                    viewers: Number(j.stats && j.stats.viewers) || 0,
                };
            }
        }
    } catch (e) {
        logCatch(TAG, e);
    } finally {
        panelState.remoteLoading = false;
        if (panelState.open && panelState.tab === 'devices') renderPanel();
    }
}

function ensurePanelDom() {
    if (typeof document === 'undefined' || !document.body) return null;
    let bd = document.getElementById(BACKDROP_ID);
    if (!bd) {
        bd = document.createElement('div');
        bd.id = BACKDROP_ID;
        bd.className = 'a4-panel-backdrop';
        bd.addEventListener('click', () => {
            if (!panelState.pinned) closeStagePanel();
        });
        document.body.appendChild(bd);
    }
    let panel = document.getElementById(PANEL_ID);
    let created = false;
    if (!panel) {
        created = true;
        panel = document.createElement('aside');
        panel.id = PANEL_ID;
        panel.className = 'a4-stage-panel';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', tx('正在播放控制面板'));
        const tabsHtml = TABS.map((t) => (
            `<button type="button" class="a4-panel-tab" data-a4-tab="${t.id}" aria-pressed="false">${esc(tx(t.label))}</button>`
        )).join('');
        panel.innerHTML = `
            <div class="a4-panel-head">
                <div class="a4-panel-tabs" role="tablist">
                    <span class="a4-panel-tab-indicator" aria-hidden="true"></span>
                    ${tabsHtml}
                </div>
                <div class="a4-panel-head-acts">
                    <button type="button" class="a4-icon-btn" data-a4-act="toggle-pin" title="${esc(tx('固定控制面板'))}" aria-label="${esc(tx('固定控制面板'))}">${ICON_PIN}</button>
                    <button type="button" class="a4-icon-btn" data-a4-act="close" title="${esc(tx('关闭'))}" aria-label="${esc(tx('关闭'))}">${ICON_CLOSE}</button>
                </div>
            </div>
            <div class="a4-panel-body"></div>
        `;
        panel.querySelectorAll('[data-a4-tab]').forEach((btn) => {
            btn.addEventListener('click', () => {
                openStagePanel(btn.getAttribute('data-a4-tab'));
            });
        });
        panel.querySelector('[data-a4-act="toggle-pin"]')?.addEventListener('click', () => {
            panelState.pinned = !panelState.pinned;
            renderPanel();
        });
        panel.querySelector('[data-a4-act="close"]')?.addEventListener('click', () => closeStagePanel());
        document.body.appendChild(panel);
    }
    return { bd, panel, created };
}

function syncPanelTabIndicator(panel, animate = true) {
    const tabsEl = panel?.querySelector('.a4-panel-tabs');
    const indicator = /** @type {HTMLElement|null} */ (tabsEl?.querySelector('.a4-panel-tab-indicator'));
    const activeBtn = /** @type {HTMLElement|null} */ (tabsEl?.querySelector(`.a4-panel-tab[data-a4-tab="${panelState.tab}"]`));
    if (!tabsEl || !indicator || !activeBtn) return;
    const x = activeBtn.offsetLeft;
    const w = activeBtn.offsetWidth;
    if (w <= 0) return;
    if (!animate) indicator.style.transition = 'none';
    indicator.style.transform = `translate3d(${x}px, 0, 0)`;
    indicator.style.width = `${w}px`;
    indicator.style.opacity = '1';
    if (!animate) {
        void indicator.offsetWidth;
        indicator.style.transition = '';
    }
}

/** 统一使用右下角队列按钮承载舞台控制面板，清理上方胶囊中冗余的控制面板按钮 */
function mountStageTrigger() {
    if (typeof document === 'undefined') return;
    const oldTopBtn = document.getElementById(TRIGGER_ID);
    if (oldTopBtn) oldTopBtn.remove();
    const qBtn = document.getElementById('playlistManagerToggle');
    if (qBtn) {
        const label = tx('控制面板与播放队列');
        qBtn.setAttribute('data-tooltip', label);
        qBtn.setAttribute('aria-label', label);
        qBtn.setAttribute('title', label);
    }
}

function renderSchemaControlsHtml(mode, typographyOnly = false) {
    const sec = /** @type {Record<string, any>} */ (APPEARANCE_SECTIONS)[mode];
    const rows = (sec && Array.isArray(sec.core)) ? sec.core : [];
    const cfg = getAppSettings();
    const curVals = (cfg && cfg.modeSettings && cfg.modeSettings[mode]) || {};
    if (!rows.length && !typographyOnly) {
        return `<div class="a4-card-sub">${esc(tx('当前样式暂无额外核心参数，可在实时工坊调整细节'))}</div>`;
    }
    const items = [];
    for (const row of rows) {
        const ctrls = Array.isArray(row.controls) ? row.controls : [];
        for (const c of ctrls) {
            if (typographyOnly && c.var !== 'fontSize' && c.var !== 'blurLevel') continue;
            if (c.kind === 'dropdown' && c.var && Array.isArray(c.options)) {
                const cur = curVals[c.var] !== undefined ? String(curVals[c.var]) : '';
                const optsHtml = c.options.map((op) => {
                    const sel = cur ? (String(op.value) === cur) : Boolean(op.selected);
                    return `<option value="${esc(op.value)}"${sel ? ' selected' : ''}>${esc(tx(op.text || op.value))}</option>`;
                }).join('');
                items.push(`
                    <div class="a4-ctrl-row">
                        <span class="a4-ctrl-label">${esc(tx(row.label || c.var))}</span>
                        <div class="a4-ctrl-right">
                            <select class="a4-select" data-a4-mode-var="${esc(c.var)}" data-a4-kind="select">${optsHtml}</select>
                        </div>
                    </div>
                `);
            } else if (c.kind === 'slider' && c.var) {
                const min = Number(c.min ?? 0);
                const max = Number(c.max ?? 100);
                const step = Number(c.step ?? 1);
                const cur = curVals[c.var] !== undefined ? Number(curVals[c.var]) : Number(c.value ?? min);
                const disp = c.var === 'lyricSpringSpeed'
                    ? cur.toFixed(1)
                    : (step < 1 ? cur.toFixed(2) : String(Math.round(cur)));
                items.push(`
                    <div class="a4-ctrl-row">
                        <span class="a4-ctrl-label">${esc(tx(row.label || c.var))}</span>
                        <div class="a4-ctrl-right">
                            <input type="range" class="a4-range" data-a4-mode-var="${esc(c.var)}" data-a4-kind="range" min="${esc(min)}" max="${esc(max)}" step="${esc(step)}" value="${esc(cur)}" />
                            <span class="a4-val" data-a4-val-for="${esc(c.var)}">${esc(disp)}</span>
                        </div>
                    </div>
                `);
            } else if (c.kind === 'toggle' && c.var) {
                const on = curVals[c.var] !== undefined ? Boolean(curVals[c.var]) : Boolean(c.active);
                items.push(`
                    <div class="a4-ctrl-row">
                        <span class="a4-ctrl-label">${esc(tx(row.label || c.var))}</span>
                        <div class="a4-ctrl-right">
                            <button type="button" class="a4-pill${on ? ' active' : ''}" data-a4-mode-var="${esc(c.var)}" data-a4-kind="toggle">${esc(on ? tx('已开启') : tx('已关闭'))}</button>
                        </div>
                    </div>
                `);
            }
        }
    }
    if (typographyOnly) return items.join('');
    return items.join('') || `<div class="a4-card-sub">${esc(tx('可在视觉工坊中调整更多进阶参数'))}</div>`;
}

/* ---------- 1. 样式页签 ---------- */
function renderStyleTabHtml() {
    const mode = getCurrentMode();
    const cfg = getAppSettings();
    const fw = Number((cfg && cfg.interface && cfg.interface.fontWeight) || 0);
    const pulseOn = !cfg || !cfg.background || cfg.background.bgAudioPulse !== false;
    const song = getCurrentSong();
    const pls = (() => { try { return getPlaylists() || []; } catch (e) { logCatch(TAG, e); return []; } })();
    if (!panelState.selectedBindPlId && pls.length) panelState.selectedBindPlId = String(pls[0].id || '');

    const scopeHint = _lastActiveBinding?.scopeLabel || tx('切换样式');

    const famPills = [
        { id: 'all', label: '全部' },
        ...APPEARANCE_FAMILIES.map((f) => ({ id: f.id, label: f.label })),
    ].map((f) => `<button type="button" class="a4-pill${panelState.familyFilter === f.id ? ' active' : ''}" data-a4-fam="${esc(f.id)}">${esc(tx(f.label))}</button>`).join('');

    const modes = panelState.familyFilter === 'all'
        ? APPEARANCE_MODES
        : APPEARANCE_MODES.filter((m) => m.family === panelState.familyFilter);

    const modeGrid = modes.map((m) => `
        <button type="button" class="a4-mode-chip${m.id === mode ? ' active' : ''}" data-a4-pick-mode="${esc(m.id)}">
            <img width="52" height="30" loading="lazy" src="${esc(getModeThumbnail(m.id))}" alt=""><span>${esc(tx(m.label))}</span>
        </button>
    `).join('');

    const hasSong = Boolean(song && song.title);
    const hasArtist = Boolean(song && (song.artist || song.singer));
    const zenOn = Boolean(document.getElementById('zenModeBtn')?.classList.contains('active') || document.getElementById('zenModeBtn')?.classList.contains('on'));
    const readOn = Boolean(document.getElementById('readabilityBtn')?.classList.contains('active') || document.getElementById('readabilityBtn')?.classList.contains('on'));
    const plOpts = pls.map((pl) => `<option value="${esc(pl.id)}"${String(pl.id) === panelState.selectedBindPlId ? ' selected' : ''}>${esc(pl.name || pl.id)}</option>`).join('');

    return `
        ${typeof Aria.aiDirector?.renderCardHtml === 'function' ? Aria.aiDirector.renderCardHtml() : ''}
        <div class="a4-card">
            <div class="a4-accordion a4-mode-picker${panelState.modePickerOpen ? ' is-open' : ''}">
                <button type="button" class="a4-mode-picker-trigger" aria-expanded="${panelState.modePickerOpen ? 'true' : 'false'}" aria-controls="a4ModePickerBody">
                    <img src="${esc(getModeThumbnail(mode))}" alt="">
                    <span class="a4-mode-picker-meta"><strong>${esc(tx(getModeLabel(mode)))}</strong><small>${esc(scopeHint)}</small></span>
                    <span class="a4-accordion-chev" aria-hidden="true">${ICON_CHEVRON}</span>
                </button>
                <div class="a4-accordion-body" id="a4ModePickerBody">
                    <div class="a4-accordion-inner">
                        <div class="a4-pill-row">${famPills}</div>
                        <div class="a4-mode-grid-mini" data-family="${esc(panelState.familyFilter)}">${modeGrid}</div>
                    </div>
                </div>
            </div>
            <button type="button" class="a4-pill primary" data-a4-act="open-studio">${esc(tx('编辑当前样式'))}</button>
        </div>

        <div class="a4-card">
            <div class="a4-card-head">
                <div class="a4-card-title">${esc(tx('实时场景与排版'))}</div>
                <button type="button" class="a4-pill" data-a4-act="reset-mode-default">${esc(tx('重置默认'))}</button>
            </div>
            ${renderSchemaControlsHtml(mode)}
            <div class="a4-ctrl-row">
                <span class="a4-ctrl-label">${esc(tx('歌词字重'))}</span>
                <div class="a4-ctrl-right">
                    <input type="range" class="a4-range" id="a4PanelFontWeight" min="100" max="900" step="50" value="${esc(fw > 0 ? fw : 700)}" />
                    <span class="a4-val" id="a4PanelFontWeightVal">${esc(fw > 0 ? String(fw) : tx('默认'))}</span>
                </div>
            </div>
            <div class="a4-ctrl-row">
                <span class="a4-ctrl-label">${esc(tx('背景随频谱律动'))}</span>
                <div class="a4-ctrl-right">
                    <button type="button" class="a4-pill${pulseOn ? ' active' : ''}" data-a4-act="toggle-bg-pulse">${esc(pulseOn ? tx('已开启') : tx('已关闭'))}</button>
                </div>
            </div>
        </div>

        <div class="a4-card">
            <div class="a4-card-title">${esc(tx('舞台氛围与专注'))}</div>
            <div class="a4-pill-row a4-pill-grid-2">
                <button type="button" class="a4-pill${zenOn ? ' active' : ''}" data-a4-act="toggle-zen">${esc(tx('专注模式'))}</button>
                <button type="button" class="a4-pill${readOn ? ' active' : ''}" data-a4-act="toggle-readability">${esc(tx('护眼高可读'))}</button>
            </div>
        </div>

        <div class="a4-card">
            <div class="a4-card-title">${esc(tx('保存并绑定预设'))}</div>
            <div class="a4-card-sub">${esc(tx('优先级：临时切换 → 单曲 → 歌单 → 歌手 → 全局'))}</div>
            <div class="a4-pill-row">
                <button type="button" class="a4-pill primary" data-a4-save-scope="track"${hasSong ? '' : ' disabled'}>${esc(tx('存为本曲专属'))}</button>
                <button type="button" class="a4-pill" data-a4-save-scope="artist"${hasArtist ? '' : ' disabled'}>${esc(tx('存为歌手专属'))}</button>
                <button type="button" class="a4-pill" data-a4-save-scope="global">${esc(tx('存为全局默认'))}</button>
            </div>
            ${pls.length ? `
                <div class="a4-inline-form">
                    <select class="a4-select" id="a4PanelBindPlSelect" style="flex:1;max-width:none">${plOpts}</select>
                    <button type="button" class="a4-pill" data-a4-save-scope="playlist">${esc(tx('存为歌单专属'))}</button>
                </div>
            ` : ''}
        </div>
    `;
}

/* ---------- 2. 队列页签（真·拖拽排序 + 播放模式 + 存歌单 + 历史记录） ---------- */
function renderQueueTabHtml() {
    const tracks = commands.queue.getTracks();
    const curIdx = commands.queue.currentIndex();
    const curPlayMode = String(state.playMode || 'sequence');
    const history = readRecentHistory().slice(0, 40);

    const modePills = PLAY_MODE_OPTS.map((op) => (
        `<button type="button" class="a4-pill${curPlayMode === op.id ? ' active' : ''}" data-a4-playmode="${esc(op.id)}">${esc(tx(op.label))}</button>`
    )).join('');

    const subPills = `
        <div class="a4-pill-row">
            <button type="button" class="a4-pill${panelState.queueSub === 'current' ? ' active' : ''}" data-a4-qsub="current">${esc(tx('当前队列'))} (${tracks.length})</button>
            <button type="button" class="a4-pill${panelState.queueSub === 'history' ? ' active' : ''}" data-a4-qsub="history">${esc(tx('最近历史'))} (${history.length})</button>
        </div>
    `;

    if (panelState.queueSub === 'history') {
        const hRows = history.length ? history.map((t, i) => `
            <div class="a4-queue-item" data-a4-hist-play="${i}">
                ${t.cover ? `<img class="a4-queue-cover" src="${esc(t.cover)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'" />` : '<div class="a4-queue-cover"></div>'}
                <div class="a4-queue-meta">
                    <div class="a4-queue-title">${esc(t.title || t.song || tx('未知歌曲'))}</div>
                    <div class="a4-queue-artist">${esc(t.artist || t.singer || '')}</div>
                </div>
            </div>
        `).join('') : `<div class="a4-card-sub">${esc(tx('暂无最近播放记录'))}</div>`;

        return `
            <div class="a4-card">
                ${subPills}
                <div class="a4-queue-list">${hRows}</div>
            </div>
        `;
    }

    const rows = tracks.length ? tracks.map((t, i) => {
        const title = t.title || t.song || t.name || tx('未知歌曲');
        const artist = t.artist || t.singer || '';
        const cover = t.cover || '';
        return `
            <div class="a4-queue-item${i === curIdx ? ' is-current' : ''}" data-a4-q-idx="${i}" data-a4-q-play="${i}">
                <span class="a4-drag-handle" data-a4-q-drag="${i}" title="${esc(tx('拖动排序'))}" aria-label="${esc(tx('拖动排序'))}">${ICON_DRAG}</span>
                ${cover ? `<img class="a4-queue-cover" src="${esc(cover)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'" />` : '<div class="a4-queue-cover"></div>'}
                <div class="a4-queue-meta">
                    <div class="a4-queue-title">${esc(title)}</div>
                    <div class="a4-queue-artist">${esc(artist)}</div>
                </div>
                ${i !== curIdx && i !== curIdx + 1 ? `<button type="button" class="a4-pill a4-pill-xs" data-a4-q-next="${i}" title="${esc(tx('下一首播'))}">${esc(tx('插播'))}</button>` : ''}
                <button type="button" class="a4-icon-btn" data-a4-q-del="${i}" title="${esc(tx('移除'))}" aria-label="${esc(tx('移除'))}">${ICON_CLOSE}</button>
            </div>
        `;
    }).join('') : `<div class="a4-card-sub">${esc(tx('当前播放队列为空，在发现页、曲库或搜索中点播任意歌曲即可生成队列'))}</div>`;

    const curSong = getCurrentSong();
    const canRoamSeed = Boolean(Aria.roaming && typeof Aria.roaming.startFromCurrent === 'function' && curSong && (curSong.title || curSong.id));
    const canRoamHub = Boolean(Aria.roaming && typeof Aria.roaming.openHub === 'function');
    return `
        <div class="a4-card">
            ${subPills}
            <div class="a4-pill-row">${modePills}</div>
            <div class="a4-pill-row">
                <button type="button" class="a4-pill" data-a4-act="manage-queue">${esc(tx('整理队列'))}</button>
                <button type="button" class="a4-pill" data-a4-act="save-queue-pl"${tracks.length ? '' : ' disabled'}>${esc(tx('存为歌单'))}</button>
                <button type="button" class="a4-pill" data-a4-act="clear-queue"${tracks.length ? '' : ' disabled'}>${esc(tx('清空队列'))}</button>
            </div>
            ${(canRoamSeed || canRoamHub) ? `
                <div class="a4-pill-row a4-pill-grid-2">
                    ${canRoamSeed ? `<button type="button" class="a4-pill" data-a4-act="roam-seed">${esc(tx('从这首歌漫游'))}</button>` : ''}
                    ${canRoamHub ? `<button type="button" class="a4-pill" data-a4-act="roam-hub">${esc(tx('听歌漫游'))}</button>` : ''}
                </div>
            ` : ''}
            <div class="a4-card-sub">${esc(tx('拖动左侧手柄可直接调整播放顺序'))}</div>
            <div class="a4-queue-list" id="a4QueueDragList">${rows}</div>
        </div>
    `;
}

function getAlignSnapshot() {
    try {
        if (typeof Aria.getOfflineWordAlignState === 'function') {
            return Aria.getOfflineWordAlignState() || { busy: false, progress: 0, message: '', hasAligned: false, activeMode: 'original', confidence: 0 };
        }
    } catch (e) { logCatch(TAG, e); }
    return { busy: false, progress: 0, message: '', hasAligned: false, activeMode: 'original', confidence: 0 };
}

function syncPanelAlignUi() {
    const st = getAlignSnapshot();
    const pct = Math.max(0, Math.min(100, Math.round((Number(st.progress) || 0) * 100)));
    const confPct = Math.round((Number(st.confidence) || 0) * 100);
    const stepIdx = st.busy ? (pct >= 65 ? 2 : (pct >= 58 ? 1 : 0)) : -1;

    const qBtn = document.getElementById('playlistManagerToggle');
    if (qBtn) {
        qBtn.toggleAttribute('data-align-busy', Boolean(st.busy));
        qBtn.style.setProperty('--a4-align-pct', `${Math.max(st.busy ? 6 : 0, pct)}%`);
    }

    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    const lyricsTab = panel.querySelector('.a4-panel-tab[data-a4-tab="lyrics"]');
    if (lyricsTab) {
        lyricsTab.classList.toggle('is-aligning', Boolean(st.busy));
        /** @type {HTMLElement} */ (lyricsTab).style.setProperty('--a4-align-pct', `${Math.max(st.busy ? 6 : 0, pct)}%`);
    }

    const card = /** @type {HTMLElement|null} */ (panel.querySelector('#a4AlignCard'));
    if (!card) return;
    const curLines = Array.isArray(state.lyrics) ? state.lyrics : [];
    const hideForWordTimed = curLines.length > 0 && hasRealWordTiming(curLines) && !st.hasAligned && !st.busy;
    card.style.display = hideForWordTimed ? 'none' : '';
    if (hideForWordTimed) return;
    const badge = card.querySelector('#a4AlignStatusBadge');
    const runBtn = /** @type {HTMLButtonElement|null} */ (card.querySelector('#a4AlignRunBtn'));
    const seg = /** @type {HTMLElement|null} */ (card.querySelector('#a4AlignModeSeg'));
    const alignedBtn = card.querySelector('[data-a4-align-mode="aligned"]');
    const progWrap = /** @type {HTMLElement|null} */ (card.querySelector('#a4AlignProgWrap'));
    const progFill = /** @type {HTMLElement|null} */ (card.querySelector('#a4AlignProgFill'));
    const progTxt = card.querySelector('#a4AlignProgTxt');
    const progPct = card.querySelector('#a4AlignProgPct');

    card.classList.toggle('is-busy', Boolean(st.busy));
    if (badge) {
        badge.classList.toggle('is-accent', Boolean(st.busy || (st.hasAligned && st.activeMode === 'aligned')));
        badge.textContent = st.busy
            ? `${tx('分析中')} ${pct}%`
            : (st.hasAligned ? `${tx(st.activeMode === 'aligned' ? '已对齐' : '原版歌词')} · ${confPct}%` : tx('未分析'));
    }
    if (runBtn) {
        runBtn.disabled = Boolean(st.busy) || runBtn.dataset.hasSong === '0';
        runBtn.textContent = st.busy
            ? `${tx('分析中')} ${pct}%`
            : (st.hasAligned ? tx('重新解析') : tx('本地解析逐字歌词'));
    }
    if (seg) {
        seg.style.display = st.hasAligned ? 'inline-flex' : 'none';
        seg.querySelectorAll('[data-a4-align-mode]').forEach((b) => {
            b.classList.toggle('active', b.getAttribute('data-a4-align-mode') === st.activeMode);
        });
    }
    if (alignedBtn) {
        alignedBtn.textContent = st.hasAligned ? `${tx('本地逐字')} · ${confPct}%` : tx('本地逐字');
    }
    if (progWrap) {
        progWrap.style.display = st.busy ? 'flex' : 'none';
        progWrap.classList.toggle('is-indeterminate', Boolean(st.busy && pct <= 8));
        progWrap.setAttribute('aria-valuenow', String(pct));
    }
    if (progFill) progFill.style.width = `${Math.max(st.busy ? 6 : 0, pct)}%`;
    if (progTxt) progTxt.textContent = st.message || tx('正在分析本地逐字歌词...');
    if (progPct) progPct.textContent = `${pct}%`;
    card.querySelectorAll('[data-a4-align-step]').forEach((el) => {
        const idx = parseInt(el.getAttribute('data-a4-align-step') || '-1', 10);
        el.classList.toggle('is-active', stepIdx === idx);
        el.classList.toggle('is-done', stepIdx > idx);
    });
}

/* ---------- 3. 歌词页签（本地逐字解析 + 进度条 + 多源探测 + 循环/排版 + 点击跳转） ---------- */
function renderLyricsTabHtml() {
    const g = /** @type {any} */ (globalThis);
    const offsetMs = Number(g.lyricOffset) || 0;
    const secLabel = `${offsetMs >= 0 ? '+' : ''}${(offsetMs / 1000).toFixed(1)}s`;
    const curSrc = (() => { try { return currentLyricSource(); } catch (e) { logCatch(TAG, e); return 'tencent'; } })();
    const song = getCurrentSong();
    const hasSong = Boolean(song && (song.title || song.song));
    const cfg = getAppSettings();
    const fw = Number((cfg && cfg.interface && cfg.interface.fontWeight) || 0);
    const lines = Array.isArray(state.lyrics) ? state.lyrics : [];
    const activeIdx = Number(state.activeLineIndex ?? -1);
    const alignSt = getAlignSnapshot();
    const hideAlignForWordTimed = lines.length > 0 && hasRealWordTiming(lines) && !alignSt.hasAligned && !alignSt.busy;
    const alignPct = Math.max(0, Math.min(100, Math.round((Number(alignSt.progress) || 0) * 100)));
    const alignConf = Math.round((Number(alignSt.confidence) || 0) * 100);
    const alignStep = alignSt.busy ? (alignPct >= 65 ? 2 : (alignPct >= 58 ? 1 : 0)) : -1;
    const loopMode = (() => {
        try { return (Aria.abLoop && typeof Aria.abLoop.state === 'function') ? Aria.abLoop.state().mode : ''; }
        catch (e) { logCatch(TAG, e); return ''; }
    })();

    const srcRows = LYRIC_SOURCE_LIST.map((s) => {
        const isAct = s.key === curSrc;
        return `
            <button type="button" class="a4-lrc-src-row${isAct ? ' active' : ''}" id="a4LrcOpt_${esc(s.key)}" data-a4-lrc-pick="${esc(s.key)}"${hasSong ? '' : ' disabled'}>
                <div class="a4-lrc-src-top">
                    <span class="a4-lrc-src-name">${esc(tx(s.name))}</span>
                    <span class="a4-lrc-src-badges" id="a4LrcBadge_${esc(s.key)}">${isAct ? `<span class="a4-mini-tag is-accent">${esc(tx('当前生效'))}</span>` : (hasSong ? `<span class="a4-mini-tag">${esc(tx('探测中…'))}</span>` : '')}</span>
                </div>
            </button>
        `;
    }).join('');

    const linesHtml = lines.length ? lines.map((ln, idx) => {
        const text = String(ln.text || ln.original || '').trim();
        const trans = String(ln.translation || ln.trans || '').trim();
        // 与主舞台点击歌词使用相同的毫秒时间轴和偏移。
        const tMs = Math.max(0, (Number(ln.start ?? ln.time) || 0) - offsetMs);
        if (!text) return '';
        return `
            <button type="button" class="a4-lrc-line-jump${idx === activeIdx ? ' is-active' : ''}" data-a4-line="${idx}" data-a4-lrc-seek="${Math.round(tMs)}">
                <span class="a4-lrc-jump-time">${esc(formatTime(tMs))}</span>
                <span class="a4-lrc-jump-txt">${esc(text)}${trans ? `<small>${esc(trans)}</small>` : ''}</span>
            </button>
        `;
    }).join('') : `<div class="a4-card-sub">${esc(tx('当前暂无已加载歌词'))}</div>`;

    return `
        <div class="a4-card a4-align-card${alignSt.busy ? ' is-busy' : ''}" id="a4AlignCard"${hideAlignForWordTimed ? ' style="display:none"' : ''}>
            <div class="a4-card-head">
                <div class="a4-card-title">${esc(tx('本地解析逐字歌词'))}</div>
                <span class="a4-mini-tag${alignSt.busy || (alignSt.hasAligned && alignSt.activeMode === 'aligned') ? ' is-accent' : ''}" id="a4AlignStatusBadge">${esc(alignSt.busy ? `${tx('分析中')} ${alignPct}%` : (alignSt.hasAligned ? `${tx(alignSt.activeMode === 'aligned' ? '已对齐' : '原版歌词')} · ${alignConf}%` : tx('未分析')))}</span>
            </div>
            <div class="a4-card-sub">${esc(tx('本地干声分离与声学强制对齐，为行级歌词补全逐字时间'))}</div>
            <div class="a4-align-seg" id="a4AlignModeSeg" style="display:${alignSt.hasAligned ? 'inline-flex' : 'none'}" role="group" aria-label="${esc(tx('切换歌词版本'))}">
                <button type="button" class="a4-align-seg-btn${alignSt.activeMode === 'original' ? ' active' : ''}" data-a4-align-mode="original">${esc(tx('原版歌词'))}</button>
                <button type="button" class="a4-align-seg-btn${alignSt.activeMode === 'aligned' ? ' active' : ''}" data-a4-align-mode="aligned">${esc(alignSt.hasAligned ? `${tx('本地逐字')} · ${alignConf}%` : tx('本地逐字'))}</button>
            </div>
            <div class="a4-pill-row a4-pill-grid-2">
                <button type="button" class="a4-pill primary" id="a4AlignRunBtn" data-a4-act="run-local-align" data-has-song="${hasSong ? '1' : '0'}"${hasSong && !alignSt.busy ? '' : ' disabled'}>${esc(alignSt.busy ? `${tx('分析中')} ${alignPct}%` : (alignSt.hasAligned ? tx('重新解析') : tx('本地解析逐字歌词')))}</button>
                <button type="button" class="a4-pill" data-a4-act="open-stem-studio">${esc(tx('音轨混音台'))}</button>
            </div>
            <div class="a4-align-prog${alignSt.busy && alignPct <= 8 ? ' is-indeterminate' : ''}" id="a4AlignProgWrap" style="display:${alignSt.busy ? 'flex' : 'none'}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${alignPct}">
                <div class="a4-align-prog-head">
                    <span class="a4-align-dot" aria-hidden="true"></span>
                    <span class="a4-align-prog-txt" id="a4AlignProgTxt">${esc(alignSt.message || tx('正在分析本地逐字歌词...'))}</span>
                    <span class="a4-align-pct" id="a4AlignProgPct">${alignPct}%</span>
                    <button type="button" class="a4-pill a4-pill-xs" data-a4-act="cancel-local-align">${esc(tx('取消'))}</button>
                </div>
                <div class="a4-align-prog-track"><div class="a4-align-prog-fill" id="a4AlignProgFill" style="width:${Math.max(alignSt.busy ? 6 : 0, alignPct)}%"></div></div>
                <div class="a4-align-steps">
                    <span class="a4-align-step${alignStep === 0 ? ' is-active' : (alignStep > 0 ? ' is-done' : '')}" data-a4-align-step="0">${esc(tx('提取干声'))}</span>
                    <span class="a4-align-step${alignStep === 1 ? ' is-active' : (alignStep > 1 ? ' is-done' : '')}" data-a4-align-step="1">${esc(tx('声学包络'))}</span>
                    <span class="a4-align-step${alignStep === 2 ? ' is-active' : (alignStep > 2 ? ' is-done' : '')}" data-a4-align-step="2">${esc(tx('逐行对齐'))}</span>
                </div>
            </div>
        </div>

        <div class="a4-card">
            <div class="a4-card-head">
                <div class="a4-card-title">${esc(tx('歌词源实时匹配与切换'))}</div>
                <button type="button" class="a4-pill a4-pill-xs" data-a4-act="open-lyric-modal">${esc(tx('更多词源'))}</button>
            </div>
            <div class="a4-lrc-src-list">${srcRows}</div>
            <div class="a4-pill-row a4-pill-grid-2">
                <button type="button" class="a4-pill" data-a4-act="upload-local-lrc">${esc(tx('导入本地 LRC'))}</button>
                <button type="button" class="a4-pill" data-a4-act="download-lyrics"${hasSong ? '' : ' disabled'}>${esc(tx('下载歌词'))}</button>
            </div>
            <input type="file" id="a4PanelLrcInput" accept=".lrc,.elrc,.txt" style="display:none" />
        </div>

        <div class="a4-card">
            <div class="a4-card-head">
                <div class="a4-card-title">${esc(tx('时间轴微调与排版'))}</div>
                <span class="a4-val">${esc(secLabel)}</span>
            </div>
            <div class="a4-pill-row">
                <button type="button" class="a4-pill" data-a4-offset="-500">-0.5s</button>
                <button type="button" class="a4-pill" data-a4-offset="-100">-0.1s</button>
                <button type="button" class="a4-pill" data-a4-offset="0">${esc(tx('归零'))}</button>
                <button type="button" class="a4-pill" data-a4-offset="100">+0.1s</button>
                <button type="button" class="a4-pill" data-a4-offset="500">+0.5s</button>
            </div>
            ${renderSchemaControlsHtml(getCurrentMode(), true)}
            <div class="a4-ctrl-row">
                <span class="a4-ctrl-label">${esc(tx('歌词字重'))}</span>
                <div class="a4-ctrl-right">
                    <input type="range" class="a4-range" id="a4LrcTabFw" min="100" max="900" step="50" value="${esc(fw > 0 ? fw : 700)}" />
                    <span class="a4-val" id="a4LrcTabFwVal">${esc(fw > 0 ? String(fw) : tx('默认'))}</span>
                </div>
            </div>
            <div class="a4-pill-row a4-pill-grid-2">
                <button type="button" class="a4-pill${loopMode === 'line' ? ' active' : ''}" data-a4-act="ab-line-loop"${hasSong ? '' : ' disabled'}>${esc(tx('单句循环'))}</button>
                <button type="button" class="a4-pill${loopMode === 'ab' ? ' active' : ''}" data-a4-act="ab-mark-loop"${hasSong ? '' : ' disabled'}>${esc(tx('A-B 循环'))}</button>
            </div>
            <div class="a4-pill-row">
                <button type="button" class="a4-pill" data-a4-act="cycle-bilingual">${esc(tx('双语排版'))}</button>
                <button type="button" class="a4-pill" data-a4-act="lyric-notes">${esc(tx('批注手账'))}</button>
                <button type="button" class="a4-pill" data-a4-act="lyric-poster">${esc(tx('歌词海报'))}</button>
            </div>
        </div>

        <div class="a4-card">
            <div class="a4-card-head">
                <div class="a4-card-title">${esc(tx('歌词速览（点击跳转）'))}</div>
                <span class="a4-val">${lines.length}</span>
            </div>
            <div class="a4-lrc-jump-list">${linesHtml}</div>
        </div>
    `;
}

/* ---------- 4. 声音页签（真·内联 10 段 EQ + 空间音频/虚拟声场 + 音量 + 睡眠定时） ---------- */
function renderAudioTabHtml() {
    let activeEl = null;
    try { activeEl = getActiveAudio(); } catch (e) { logCatch(TAG, e); }
    const native = isNativeDeck(activeEl);
    const sr = native ? Number(activeEl.sampleRate || 0) : Number((state && state.audioCtx && state.audioCtx.sampleRate) || 0);
    const rate = (activeEl && Number.isFinite(Number(activeEl.playbackRate)) && Number(activeEl.playbackRate) > 0) ? Number(activeEl.playbackRate) : 1;
    const cfg = getAppSettings();
    const audioCfg = (cfg && cfg.audio) || {};
    const vol = Math.round(Number(state.volume ?? 80));
    const gains = Array.isArray(state.eqGains) && state.eqGains.length === 10 ? state.eqGains : new Array(10).fill(0);
    const curEq = String(state.eqActivePreset || '默认');
    const customEqs = getCustomEqs();
    const allEqNames = [...Object.keys(EQ_PRESETS), ...Object.keys(customEqs)];
    const spatialOn = Boolean(state.spatialOn || audioCfg.spatialAudio);
    const stageOn = Boolean(state.stageOn || audioCfg.virtualStage);
    const sleepOn = isSleepActive();
    const sleepRem = sleepOn ? `${tx('剩余')} ${formatTime(getSleepRemainingMs())}` : tx('未设置');

    const outLabel = native && activeEl.outputMode === 'exclusive'
        ? tx('WASAPI 独占直通')
        : (native ? tx('WASAPI 共享模式') : tx('WebAudio / 系统混音器'));

    const rates = [0.75, 1, 1.25, 1.5].map((r) => (
        `<button type="button" class="a4-pill${Math.abs(rate - r) < 0.02 ? ' active' : ''}" data-a4-rate="${r}">${r}×</button>`
    )).join('');

    const eqPills = allEqNames.slice(0, 10).map((k) => (
        `<button type="button" class="a4-pill${curEq === k ? ' active' : ''}" data-a4-eq="${esc(k)}">${esc(tx(k))}</button>`
    )).join('');

    const eqSliders = EQ_BANDS.map((_freq, i) => {
        const v = Number(gains[i]) || 0;
        const txt = (v > 0 ? '+' : '') + v;
        return `
            <div class="a4-eq-col">
                <span class="a4-eq-db" id="a4EqDb_${i}">${esc(txt)}</span>
                <input type="range" class="a4-eq-vrange" min="-12" max="12" step="1" value="${esc(v)}" data-a4-eq-band="${i}" aria-label="${esc(EQ_BAND_LABELS[i] || String(i))}" />
                <span class="a4-eq-hz">${esc(EQ_BAND_LABELS[i] || '')}</span>
            </div>
        `;
    }).join('');

    const sleepPills = SLEEP_PRESET_MINUTES.map((m) => (
        `<button type="button" class="a4-pill" data-a4-sleep="${m}">${m}${esc(tx('分'))}</button>`
    )).join('');

    return `
        <div class="a4-card">
            <div class="a4-card-head">
                <div class="a4-card-title">${esc(tx('音频输出与音量'))}</div>
                <button type="button" class="a4-pill" data-a4-act="open-play-source">${esc(tx('完整信号链'))}</button>
            </div>
            <div class="a4-card-sub">${esc(outLabel)}${sr ? ` · ${(sr / 1000).toFixed(1)} kHz` : ''} · ${rate.toFixed(2)}×</div>
            <div class="a4-ctrl-row">
                <span class="a4-ctrl-label">${esc(tx('主音量'))}</span>
                <div class="a4-ctrl-right">
                    <input type="range" class="a4-range" id="a4PanelVol" min="0" max="100" step="1" value="${esc(vol)}" />
                    <span class="a4-val" id="a4PanelVolVal">${esc(String(vol))}%</span>
                </div>
            </div>
            <div class="a4-ctrl-row">
                <span class="a4-ctrl-label">${esc(tx('播放倍速'))}</span>
                <div class="a4-pill-row">${rates}</div>
            </div>
        </div>

        <div class="a4-card">
            <div class="a4-card-head">
                <div class="a4-card-title">${esc(tx('10 段均衡器'))} · ${esc(tx(curEq))}</div>
                <button type="button" class="a4-pill" data-a4-act="reset-eq-flat">${esc(tx('平直归零'))}</button>
            </div>
            <div class="a4-pill-row">${eqPills}</div>
            <div class="a4-eq-grid">${eqSliders}</div>
        </div>

        <div class="a4-card">
            <div class="a4-card-title">${esc(tx('声场与音频增强'))}</div>
            <div class="a4-ctrl-row">
                <span class="a4-ctrl-label">${esc(tx('空间音频'))}</span>
                <button type="button" class="a4-pill${spatialOn ? ' active' : ''}" data-a4-act="toggle-spatial">${esc(spatialOn ? tx('已开启') : tx('已关闭'))}</button>
            </div>
            <div class="a4-ctrl-row">
                <span class="a4-ctrl-label">${esc(tx('虚拟声场扩展'))}</span>
                <button type="button" class="a4-pill${stageOn ? ' active' : ''}" data-a4-act="toggle-vstage">${esc(stageOn ? tx('已开启') : tx('已关闭'))}</button>
            </div>
            <div class="a4-pill-row a4-pill-grid-2">
                <button type="button" class="a4-pill" data-a4-act="open-stem-studio">${esc(tx('AI 音轨分离台'))}</button>
                <button type="button" class="a4-pill" data-a4-act="open-pitch-coach">${esc(tx('练歌打分'))}</button>
                <button type="button" class="a4-pill" data-a4-act="open-eq-window">${esc(tx('均衡器窗口'))}</button>
                <button type="button" class="a4-pill" data-a4-act="open-audio-settings">${esc(tx('输出与独占设置'))}</button>
            </div>
        </div>

        <div class="a4-card">
            <div class="a4-card-head">
                <div class="a4-card-title">${esc(tx('睡眠定时器'))}</div>
                <span class="a4-val" id="a4SleepRemVal">${esc(sleepRem)}</span>
            </div>
            <div class="a4-pill-row">
                ${sleepPills}
                ${sleepOn ? `<button type="button" class="a4-pill primary" data-a4-act="cancel-sleep">${esc(tx('取消定时'))}</button>` : ''}
            </div>
        </div>
    `;
}

/* ---------- 5. 详情页签（统一歌曲身份 + 多源版本分组 + 封面对比预览） ---------- */
function renderTrackTabHtml() {
    const song = getCurrentSong();
    const title = song.title || song.song || tx('当前未播放歌曲');
    const artist = song.artist || song.singer || '';
    const album = song.album || '';
    const cover = song.cover || '';
    const hasSong = Boolean(song && (song.title || song.song));
    const idInfo = canonicalTrackIdentity(song.__ariaOrigMeta || song);
    const activeOv = hasSong ? trackIdentityStore.getOverride(song.__ariaOrigMeta || song) : null;
    const trackKey = idInfo.exactKey || idInfo.key || '';
    if (trackKey !== panelState.matchForKey) {
        panelState.matchForKey = trackKey;
        panelState.matchQuery = hasSong ? `${title}${artist ? ` ${artist}` : ''}`.trim() : '';
        panelState.matchCandidates = [];
        panelState.matchError = '';
        panelState.previewCover = '';
    }
    const { hit } = describeDetail();
    const meta = hit ? channelMeta(hit.channelId) : null;
    const qText = (hit && qualityLabel(hit.quality)) ? tx(qualityLabel(hit.quality)) : '';

    const renderCandItem = (c, idx) => `
        <div class="a4-match-item">
            ${c.cover ? `<img class="a4-queue-cover a4-clickable-cov" src="${esc(c.cover)}" alt="" loading="lazy" data-a4-preview-cov="${esc(c.cover)}" title="${esc(tx('预览封面对比'))}" onerror="this.style.visibility='hidden'" />` : '<div class="a4-queue-cover"></div>'}
            <div class="a4-queue-meta">
                <div class="a4-queue-title">${esc(c.title)}</div>
                <div class="a4-queue-artist">${esc(c.artist)}${c.album ? ` · ${esc(c.album)}` : ''}</div>
                <div class="a4-pill-row" style="margin-top:6px">
                    <span class="a4-mini-tag">${esc(c.sourceLabel)}</span>
                    ${c._versionLabel && c._versionLabel !== '原版' ? `<span class="a4-mini-tag">${esc(c._versionLabel)}</span>` : ''}
                    <button type="button" class="a4-pill" data-a4-cand-idx="${idx}" data-a4-cand-mode="cover">${esc(tx('仅用封面'))}</button>
                    <button type="button" class="a4-pill" data-a4-cand-idx="${idx}" data-a4-cand-mode="lyric">${esc(tx('仅用歌词'))}</button>
                    <button type="button" class="a4-pill primary" data-a4-cand-idx="${idx}" data-a4-cand-mode="all">${esc(tx('套用全部'))}</button>
                </div>
            </div>
        </div>
    `;

    let candHtml = `<div class="a4-card-sub">${esc(tx('可跨 QQ / 网易云 / 酷狗及已启用扩展源独立指定封面、歌词源或元数据'))}</div>`;
    if (panelState.matchLoading) {
        candHtml = (typeof Aria !== 'undefined' && typeof Aria.__skeleton === 'function')
            ? Aria.__skeleton('match-list', 4)
            : `<div class="a4-card-sub">${esc(tx('正在跨源搜索匹配候选…'))}</div>`;
    } else if (panelState.matchError) {
        candHtml = `<div class="a4-card-sub">${esc(panelState.matchError)}</div>`;
    } else if (panelState.matchCandidates.length) {
        const indexed = panelState.matchCandidates.map((c, idx) => ({ ...c, _idx: idx }));
        const grouped = groupRelatedVersions(indexed);
        const primaryGroup = grouped[0];
        const sameVerHtml = primaryGroup ? primaryGroup.sources.map((c) => renderCandItem(c, c._idx)).join('') : '';
        const otherVerItems = grouped.flatMap((g, gi) => (gi === 0 ? g.versions : [...g.sources, ...g.versions]));
        const otherVerHtml = otherVerItems.length
            ? `<div class="a4-card-sub" style="margin-top:6px;font-weight:600">${esc(tx('其他版本与相关候选'))}</div>${otherVerItems.map((c) => renderCandItem(c, c._idx)).join('')}`
            : '';
        candHtml = `
            ${panelState.previewCover ? `
                <div class="a4-cover-compare">
                    <div><div class="a4-card-sub">${esc(tx('当前封面'))}</div><img src="${esc(cover || panelState.previewCover)}" alt="" /></div>
                    <div><div class="a4-card-sub">${esc(tx('候选预览'))}</div><img src="${esc(panelState.previewCover)}" alt="" /></div>
                </div>
            ` : ''}
            <div class="a4-match-list">${sameVerHtml}${otherVerHtml}</div>
        `;
    }

    return `
        <div class="a4-card">
            <div class="a4-track-hero">
                ${cover ? `<img class="a4-track-cover" src="${esc(cover)}" alt="" onerror="this.style.visibility='hidden'" />` : '<div class="a4-track-cover"></div>'}
                <div class="a4-queue-meta">
                    <div class="a4-card-title">${esc(title)}</div>
                    <div class="a4-card-sub">${esc(artist || tx('未知歌手'))}</div>
                    ${album ? `<div class="a4-card-sub">${esc(album)}</div>` : ''}
                    <div class="a4-pill-row" style="margin-top:6px">
                        ${hasSong ? `<span class="a4-mini-tag">${esc(tx('版本'))} · ${esc(tx(idInfo.displayVersion))}</span>` : ''}
                        ${meta ? `<span class="a4-mini-tag">${esc(tx(meta.name))}${qText ? ` · ${esc(qText)}` : ''}</span>` : ''}
                        ${activeOv ? `<span class="a4-mini-tag is-accent">${esc(tx('已自定义元数据'))}</span>` : ''}
                    </div>
                </div>
            </div>
            <div class="a4-pill-row">
                ${artist ? `<button type="button" class="a4-pill primary" data-a4-act="open-artist">${esc(tx('前往歌手主页'))}</button>` : ''}
                <button type="button" class="a4-pill" data-a4-act="open-play-source">${esc(tx('音频源与取链'))}</button>
                ${activeOv ? `<button type="button" class="a4-pill" data-a4-act="reset-meta-override">${esc(tx('恢复原始元数据'))}</button>` : ''}
            </div>
        </div>

        <div class="a4-card">
            <div class="a4-card-title">${esc(tx('歌曲身份与元数据匹配'))}</div>
            <div class="a4-inline-form">
                <input type="text" class="a4-input" id="a4MatchQueryInput" value="${esc(panelState.matchQuery)}" placeholder="${esc(tx('输入歌名或歌手跨源匹配…'))}"${hasSong ? '' : ' disabled'} />
                <button type="button" class="a4-pill primary" data-a4-act="run-meta-match"${hasSong && !panelState.matchLoading ? '' : ' disabled'}>${esc(tx('搜索匹配'))}</button>
            </div>
            ${candHtml}
            ${hasSong ? `
                <div class="a4-accordion" id="a4ManualMetaAccordion">
                    <button type="button" class="a4-accordion-trigger" aria-expanded="false" aria-controls="a4ManualMetaBody">
                        <span>${esc(tx('手动编辑封面与曲目信息'))}</span>
                        <span class="a4-accordion-chev" aria-hidden="true"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 6 8 10 12 6"/></svg></span>
                    </button>
                    <div class="a4-accordion-body" id="a4ManualMetaBody">
                        <div class="a4-accordion-inner">
                            <div class="a4-manual-meta">
                                <input type="text" class="a4-input" id="a4MetaTitle" value="${esc(title)}" placeholder="${esc(tx('歌曲名'))}" />
                                <input type="text" class="a4-input" id="a4MetaArtist" value="${esc(artist)}" placeholder="${esc(tx('歌手'))}" />
                                <input type="text" class="a4-input" id="a4MetaAlbum" value="${esc(album)}" placeholder="${esc(tx('专辑名'))}" />
                                <input type="text" class="a4-input" id="a4MetaCover" value="${esc(cover)}" placeholder="${esc(tx('封面图片 URL'))}" />
                                <button type="button" class="a4-pill primary" data-a4-act="save-manual-meta">${esc(tx('保存并实时应用'))}</button>
                            </div>
                        </div>
                    </div>
                </div>
            ` : ''}
        </div>

        <div class="a4-card">
            <div class="a4-card-title">${esc(tx('分享与共听'))}</div>
            <div class="a4-pill-row">
                <button type="button" class="a4-pill" data-a4-act="listen-together">${esc(tx('一起听'))}</button>
                <button type="button" class="a4-pill" data-a4-act="mv-export">${esc(tx('导出高潮 MV'))}</button>
                <button type="button" class="a4-pill" data-a4-act="lyric-poster">${esc(tx('歌词海报'))}</button>
                <button type="button" class="a4-pill" data-a4-act="download-song"${hasSong ? '' : ' disabled'}>${esc(tx('下载歌曲'))}</button>
                <button type="button" class="a4-pill" data-a4-act="download-lyrics"${hasSong ? '' : ' disabled'}>${esc(tx('下载歌词'))}</button>
                ${Aria.roaming?.startFromCurrent ? `<button type="button" class="a4-pill" data-a4-act="roam-seed"${hasSong ? '' : ' disabled'}>${esc(tx('从这首歌漫游'))}</button>` : ''}
            </div>
        </div>
    `;
}

/* ---------- 6. 设备页签 ---------- */
function renderDevicesTabHtml() {
    let dtkOn = false;
    let dtkLocked = false;
    try {
        dtkOn = localStorage.getItem('aria_dtk_enabled') === '1';
        dtkLocked = dtkOn && localStorage.getItem('aria_dtk_locked') === '1';
    } catch (e) { logCatch(TAG, e); }
    const cfg = getAppSettings();
    const npEnabled = Boolean(cfg && cfg.nowPlaying && cfg.nowPlaying.enabled);
    const remoteUrl = panelState.remoteInfo?.remoteUrl;
    const viewers = panelState.remoteInfo ? Number(panelState.remoteInfo.viewers || 0) : 0;
    const tbOverflow = (() => {
        try {
            const api = Aria.__toolbar;
            const list = (api && typeof api.overflow === 'function') ? api.overflow() : [];
            const covered = new Set([
                'openSearchBtn', 'lyricSearchBtn', 'openDailyBtn', 'openRankingsBtn',
                'openStatsBtn', 'openFavoritesBtn', 'openPlaylistsBtn', 'bilingualCycleBtn',
                'openSettingsBtn', 'desktopWidgetsBtn', 'sleepTimerBtn', 'zenModeBtn',
                'readabilityBtn', 'npQuickToggle',
            ]);
            return Array.isArray(list) ? list.filter((it) => it && it.id && !covered.has(it.id)) : [];
        } catch (e) { logCatch(TAG, e); return []; }
    })();
    const overflowHtml = tbOverflow.length
        ? `<div class="a4-pill-row" style="padding-top:6px;border-top:1px solid color-mix(in srgb, currentColor 10%, transparent)">${tbOverflow.map((ctrl) => (
            `<button type="button" class="a4-pill tb-overflow-item${ctrl.on ? ' active' : ''}" data-toolbar-id="${esc(ctrl.id)}" data-a4-tb-overflow="${esc(ctrl.id)}" data-on="${ctrl.on ? '1' : '0'}">${esc(ctrl.label)}</button>`
        )).join('')}</div>`
        : '';

    return `
        <div class="a4-card">
            <div class="a4-card-head">
                <div>
                    <div class="a4-card-title">${esc(tx('桌面歌词'))}</div>
                    <div class="a4-card-sub">${esc(dtkLocked ? tx('已开启 · 鼠标穿透锁定') : (dtkOn ? tx('已开启 · 悬浮显示中') : tx('未开启 · 支持逐字情感色同步')))}</div>
                </div>
                <span class="a4-mini-tag${dtkOn ? ' is-accent' : ''}">${esc(dtkOn ? tx('已开启') : tx('已关闭'))}</span>
            </div>
            <div class="a4-pill-row">
                <button type="button" class="a4-pill primary" data-a4-act="toggle-desktop-lyrics">${esc(dtkLocked ? tx('解锁桌面歌词') : (dtkOn ? tx('关闭桌面歌词') : tx('开启桌面歌词')))}</button>
                <button type="button" class="a4-pill" data-a4-act="open-dtk-settings">${esc(tx('桌面歌词样式'))}</button>
            </div>
        </div>

        <div class="a4-card">
            <div class="a4-card-title">${esc(tx('桌面小组件与动态壁纸'))}</div>
            <div class="a4-card-sub">${esc(tx('灵动音乐岛、黑胶唱片机、迷你卡片、频谱条与歌词动态壁纸'))}</div>
            <div class="a4-pill-row">
                <button type="button" class="a4-pill primary" data-a4-act="open-widgets">${esc(tx('打开小组件中心'))}</button>
                <button type="button" class="a4-pill" data-a4-act="toggle-wallpaper">${esc(tx('切换动态壁纸'))}</button>
            </div>
        </div>

        <div class="a4-card">
            <div class="a4-card-head">
                <div>
                    <div class="a4-card-title">${esc(tx('手机遥控器'))}</div>
                    <div class="a4-card-sub">${esc(tx('请在可信网络开启局域网访问，并将手机连接到同一网络'))}</div>
                </div>
                <span class="a4-mini-tag${viewers > 0 ? ' is-accent' : ''}">${esc(`${viewers} ${tx('台在线')}`)}</span>
            </div>
            <div class="a4-mono-box">${esc(remoteUrl || tx(panelState.remoteLoading ? '正在获取地址' : '暂时无法获取局域网地址'))}</div>
            <div class="a4-pill-row">
                <button type="button" class="a4-pill primary" data-a4-act="copy-remote-url"${remoteUrl ? "" : " disabled"}>${esc(tx('复制遥控链接'))}</button>
                <button type="button" class="a4-pill" data-a4-act="open-remote-page">${esc(tx('浏览器预览'))}</button>
                <button type="button" class="a4-pill" data-a4-act="refresh-remote-info">${esc(tx('刷新状态'))}</button>
            </div>
            ${panelState.copyNotice ? `<div class="a4-card-sub" style="color:var(--md-sys-color-primary,var(--aria-accent,#68c79f))">${esc(panelState.copyNotice)}</div>` : ''}
        </div>

        <div class="a4-card">
            <div class="a4-card-head">
                <div>
                    <div class="a4-card-title">${esc(tx('外接播放器接管'))}</div>
                    <div class="a4-card-sub">${esc(tx('将外部 Spotify / Apple Music / 系统媒体播放接入 Aria 歌词舞台'))}</div>
                </div>
                <span class="a4-mini-tag${npEnabled ? ' is-accent' : ''}">${esc(npEnabled ? tx('已开启') : tx('已关闭'))}</span>
            </div>
            <div class="a4-pill-row">
                <button type="button" class="a4-pill primary" data-a4-act="toggle-nowplaying">${esc(npEnabled ? tx('停止接管') : tx('开启接管'))}</button>
                <button type="button" class="a4-pill" data-a4-act="open-np-settings">${esc(tx('接管服务配置'))}</button>
            </div>
        </div>

        <div class="a4-card">
            <div class="a4-card-title">${esc(tx('舞台工具与系统'))}</div>
            <div class="a4-pill-row">
                <button type="button" class="a4-pill" data-a4-act="open-diagnostics">${esc(tx('应用诊断'))}</button>
                <button type="button" class="a4-pill" data-a4-act="open-shortcuts">${esc(tx('快捷键指南'))}</button>
                <button type="button" class="a4-pill" data-a4-act="open-play-source">${esc(tx('取链详情'))}</button>
            </div>
            ${overflowHtml}
        </div>
    `;
}

function renderPanel() {
    const dom = ensurePanelDom();
    if (!dom) return;
    const { bd, panel, created } = dom;
    const wasOpen = panel.classList.contains('visible');
    document.body.classList.toggle('a4-panel-open', panelState.open);
    const bodyEl = /** @type {HTMLElement|null} */ (panel.querySelector('.a4-panel-body'));
    const view = panelState.tab === 'queue' ? 'queue-' + panelState.queueSub : panelState.tab;
    const prevView = panel.dataset.view || '';
    const sameView = prevView === view;
    const scrollTop = sameView && bodyEl ? bodyEl.scrollTop : 0;
    const modeList = panel.querySelector('.a4-mode-grid-mini');
    const modeScroll = sameView && modeList?.dataset.family === panelState.familyFilter ? modeList.scrollTop : 0;
    const expanded = sameView && Boolean(panelState.modePickerOpen);
    if (!sameView) panelState.modePickerOpen = false;

    document.getElementById('playlistManagerToggle')?.classList.toggle('active', panelState.open);

    if (!panelState.open) {
        panel.classList.remove('visible');
        bd.classList.remove('visible');
        bd.classList.toggle('is-pinned', panelState.pinned);
        stopSleepTick();
        panelState.remoteAttempted = false;
        panel.dataset.view = '';
        return;
    }

    panel.dataset.view = view;
    /* 同步顶部固定页签态与钉选态，不重建整个页头以保留弹簧指示器滑行 */
    panel.querySelectorAll('.a4-panel-tab[data-a4-tab]').forEach((btn) => {
        const isAct = btn.getAttribute('data-a4-tab') === panelState.tab;
        btn.classList.toggle('active', isAct);
        btn.setAttribute('aria-pressed', String(isAct));
    });
    panel.querySelector('[data-a4-act="toggle-pin"]')?.classList.toggle('active', panelState.pinned);

    let bodyHtml;
    if (panelState.tab === 'queue') bodyHtml = renderQueueTabHtml();
    else if (panelState.tab === 'lyrics') bodyHtml = renderLyricsTabHtml();
    else if (panelState.tab === 'audio') bodyHtml = renderAudioTabHtml();
    else if (panelState.tab === 'track') bodyHtml = renderTrackTabHtml();
    else if (panelState.tab === 'devices') {
        if (!panelState.remoteAttempted) void fetchRemoteInfo(false);
        bodyHtml = renderDevicesTabHtml();
    } else bodyHtml = renderStyleTabHtml();

    if (bodyEl) {
        const slideDir = (!sameView && wasOpen) ? (panelState.tabDir || 1) : 0;
        const stageCls = slideDir < 0 ? 'a4-pane-stage a4-pane-enter-left' : (slideDir > 0 ? 'a4-pane-stage a4-pane-enter-right' : 'a4-pane-stage');
        bodyEl.innerHTML = `<div class="${stageCls}">${bodyHtml}</div>`;
        bindPanelEvents(bodyEl);
    }

    /* 首次挂载时先强制提交离屏初态再加 .visible，确保首开就有丝滑右滑弹簧动画 */
    if (created || !wasOpen) {
        void panel.offsetWidth;
    }
    panel.classList.add('visible');
    bd.classList.toggle('visible', !panelState.pinned);
    bd.classList.toggle('is-pinned', panelState.pinned);

    requestAnimationFrame(() => syncPanelTabIndicator(panel, wasOpen && !sameView));

    const picker = panel.querySelector('.a4-mode-picker');
    if (picker && expanded) {
        picker.classList.add('is-open');
        picker.querySelector('.a4-mode-picker-trigger')?.setAttribute('aria-expanded', 'true');
        const gridEl = picker.querySelector('.a4-mode-grid-mini');
        if (gridEl) gridEl.scrollTop = modeScroll;
    }
    /* 切换页签时始终重置外层滚动到顶部；仅在内层列表容器内定位当前项（绝不使用 scrollIntoView 扯动整块面板） */
    if (bodyEl) bodyEl.scrollTop = sameView ? scrollTop : 0;
    if (panelState.tab === 'queue' && !sameView) {
        const qList = /** @type {HTMLElement|null} */ (panel.querySelector('#a4QueueDragList'));
        const curRow = /** @type {HTMLElement|null} */ (qList?.querySelector('.a4-queue-item.is-current'));
        if (qList && curRow && qList.scrollHeight > qList.clientHeight) {
            qList.scrollTop = Math.max(0, curRow.offsetTop - qList.offsetTop - (qList.clientHeight - curRow.offsetHeight) / 2);
        }
    }

    if (panelState.tab === 'lyrics') {
        syncPanelAlignUi();
        const song = getCurrentSong();
        if (song && (song.title || song.song)) {
            void probeLyricSourcesAvailability(
                song.title || song.song,
                song.artist || song.singer || '',
                currentLyricSource(),
                'a4LrcBadge_',
                'a4LrcOpt_'
            ).catch((e) => logCatch(TAG, e));
        }
        const jumpList = /** @type {HTMLElement|null} */ (panel.querySelector('.a4-lrc-jump-list'));
        const activeRow = /** @type {HTMLElement|null} */ (jumpList?.querySelector('.a4-lrc-line-jump.is-active'));
        if (!sameView && jumpList && activeRow && jumpList.scrollHeight > jumpList.clientHeight) {
            jumpList.scrollTop = Math.max(0, activeRow.offsetTop - jumpList.offsetTop - (jumpList.clientHeight - activeRow.offsetHeight) / 2);
        }
    }

    syncSleepTick();
}

function reorderQueueTracks(fromIdx, toIdx) {
    const pl = commands.queue.getTracks();
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= pl.length || toIdx >= pl.length) return;
    const curIdx = commands.queue.currentIndex();

    const [moved] = pl.splice(fromIdx, 1);
    pl.splice(toIdx, 0, moved);
    if (curIdx === fromIdx) state.currentTrackIndex = toIdx;
    else if (fromIdx < curIdx && curIdx <= toIdx) state.currentTrackIndex--;
    else if (toIdx <= curIdx && curIdx < fromIdx) state.currentTrackIndex++;
}

let _activeA4DropdownClose = null;
let _modePickerCloseTimer = 0;

export function enhancePanelSelects(root) {
    if (!root || typeof document === 'undefined') return;
    root.querySelectorAll('select.a4-select').forEach((rawSel) => {
        const sel = /** @type {HTMLSelectElement} */ (rawSel);
        if (sel.dataset.a4DdEnhanced === '1') return;
        sel.dataset.a4DdEnhanced = '1';

        const wrap = document.createElement('div');
        wrap.className = 'a4-dd';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'a4-dd-btn';
        const lbl = document.createElement('span');
        lbl.className = 'a4-dd-label';
        const chev = document.createElement('span');
        chev.className = 'a4-dd-chev';
        chev.innerHTML = '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 6 8 10 12 6"/></svg>';
        btn.append(lbl, chev);

        const syncLabel = () => {
            const opt = sel.options[sel.selectedIndex];
            lbl.textContent = opt ? opt.textContent : (sel.value || '');
        };
        syncLabel();

        sel.classList.add('a4-dd-native');
        sel.parentNode?.insertBefore(wrap, sel);
        wrap.append(sel, btn);

        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (wrap.classList.contains('is-open')) {
                _activeA4DropdownClose?.();
                return;
            }
            _activeA4DropdownClose?.();

            const menu = document.createElement('div');
            menu.className = 'a4-dd-menu';
            const opts = Array.from(sel.options);
            opts.forEach((opt, i) => {
                const item = document.createElement('button');
                item.type = 'button';
                item.className = `a4-dd-opt${i === sel.selectedIndex ? ' is-selected' : ''}`;
                item.textContent = opt.textContent || opt.value;
                item.addEventListener('click', (ev) => {
                    ev.stopPropagation();
                    sel.selectedIndex = i;
                    sel.value = opt.value;
                    syncLabel();
                    sel.dispatchEvent(new Event('change', { bubbles: true }));
                    closeMenu();
                });
                menu.appendChild(item);
            });
            document.body.appendChild(menu);

            const br = btn.getBoundingClientRect();
            const mw = Math.min(Math.max(br.width, 168), Math.min(320, window.innerWidth - 16));
            menu.style.minWidth = `${Math.max(br.width, 156)}px`;
            menu.style.maxWidth = `${mw}px`;
            menu.style.left = `${Math.max(8, Math.min(window.innerWidth - menu.offsetWidth - 8, br.right - menu.offsetWidth))}px`;
            const actualH = Math.min(240, menu.scrollHeight || opts.length * 34 + 12);
            const openUp = (window.innerHeight - br.bottom) < (actualH + 16) && br.top > actualH;
            menu.style.top = openUp ? `${Math.max(8, br.top - actualH - 6)}px` : `${br.bottom + 6}px`;
            menu.style.transformOrigin = openUp ? 'bottom right' : 'top right';

            wrap.classList.add('is-open');
            requestAnimationFrame(() => menu.classList.add('is-open'));

            const closeMenu = () => {
                wrap.classList.remove('is-open');
                menu.classList.remove('is-open');
                document.removeEventListener('pointerdown', onOutside, true);
                window.removeEventListener('keydown', onEsc, true);
                window.removeEventListener('scroll', onScroll, true);
                setTimeout(() => menu.remove(), 180);
                if (_activeA4DropdownClose === closeMenu) _activeA4DropdownClose = null;
            };
            const onOutside = (ev) => {
                if (!menu.contains(ev.target) && !wrap.contains(ev.target)) closeMenu();
            };
            const onEsc = (ev) => {
                if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); closeMenu(); }
            };
            const onScroll = (ev) => {
                if (ev && menu.contains(ev.target)) return;
                closeMenu();
            };
            document.addEventListener('pointerdown', onOutside, true);
            window.addEventListener('keydown', onEsc, true);
            window.addEventListener('scroll', onScroll, true);
            _activeA4DropdownClose = closeMenu;
        });
    });
}

function bindPanelEvents(panel) {
    enhancePanelSelects(panel);
    panel.querySelectorAll('[data-a4-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            openStagePanel(btn.getAttribute('data-a4-tab'));
        });
    });

    panel.querySelectorAll('[data-a4-fam]').forEach((btn) => {
        btn.addEventListener('click', () => {
            panelState.familyFilter = btn.getAttribute('data-a4-fam') || 'all';
            renderPanel();
        });
    });

    const syncRangePct = (inp) => {
        if (!inp) return;
        const min = Number(inp.min || 0);
        const max = Number(inp.max || 100);
        const val = Number(inp.value || 0);
        const pct = max > min ? Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)) : 0;
        inp.style.setProperty('--a4-pct', `${pct.toFixed(1)}%`);
    };
    panel.querySelectorAll('.a4-range').forEach((inp) => syncRangePct(inp));
    if (!panel.dataset.a4RangePctBound) {
        panel.dataset.a4RangePctBound = '1';
        panel.addEventListener('input', (ev) => {
            const t = ev.target;
            if (t && /** @type {HTMLElement} */ (t).classList && /** @type {HTMLElement} */ (t).classList.contains('a4-range')) {
                syncRangePct(/** @type {HTMLInputElement} */ (t));
            }
        });
    }

    panel.querySelectorAll('.a4-mode-picker-trigger').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (_modePickerCloseTimer) { clearTimeout(_modePickerCloseTimer); _modePickerCloseTimer = 0; }
            const box = btn.closest('.a4-mode-picker');
            if (!box) return;
            const next = !box.classList.contains('is-open');
            panelState.modePickerOpen = next;
            box.classList.toggle('is-open', next);
            btn.setAttribute('aria-expanded', String(next));
        });
    });

    panel.querySelectorAll('[data-a4-pick-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const m = btn.getAttribute('data-a4-pick-mode') || 'cover';
            studioPresetStore.markTemporaryOverride(getCurrentSong());
            studioPresetStore.recordRecentMode(m);
            Aria.aiDirector?.notifyManualMode?.(m);
            panel.querySelectorAll('[data-a4-pick-mode]').forEach((b) => b.classList.toggle('active', b === btn));
            panelState.modePickerOpen = false;
            const picker = panel.querySelector('.a4-mode-picker');
            if (picker) {
                picker.classList.remove('is-open');
                picker.querySelector('.a4-mode-picker-trigger')?.setAttribute('aria-expanded', 'false');
                const img = /** @type {HTMLImageElement|null} */ (picker.querySelector('.a4-mode-picker-trigger img'));
                const title = picker.querySelector('.a4-mode-picker-trigger strong');
                if (img) img.src = getModeThumbnail(m);
                if (title) title.textContent = tx(getModeLabel(m));
            }
            commands.playback.setMode(m);
            if (_modePickerCloseTimer) clearTimeout(_modePickerCloseTimer);
            _modePickerCloseTimer = window.setTimeout(() => {
                _modePickerCloseTimer = 0;
                if (panelState.open) renderPanel();
            }, 260);
        });
    });

    if (typeof Aria.aiDirector?.bindCardEvents === 'function') {
        Aria.aiDirector.bindCardEvents(panel);
    }

    panel.querySelectorAll('[data-a4-mode-var]').forEach((el) => {
        const key = el.getAttribute('data-a4-mode-var') || '';
        const kind = el.getAttribute('data-a4-kind') || '';
        const mode = getCurrentMode();
        const commitVal = (val) => {
            const cfg = getAppSettings();
            if (!cfg) return;
            if (!cfg.modeSettings) cfg.modeSettings = {};
            if (!cfg.modeSettings[mode]) cfg.modeSettings[mode] = {};
            cfg.modeSettings[mode][key] = val;
            try { applyModeSettings(mode); } catch (e) { logCatch(TAG, e); }
            saveSettings();
        };
        if (kind === 'select') {
            el.addEventListener('change', () => commitVal(/** @type {HTMLSelectElement} */ (el).value));
        } else if (kind === 'range') {
            el.addEventListener('input', () => {
                const raw = parseFloat(/** @type {HTMLInputElement} */ (el).value);
                const step = parseFloat(el.getAttribute('step') || '1');
                const valEl = panel.querySelector(`[data-a4-val-for="${key}"]`);
                if (valEl) {
                    valEl.textContent = key === 'lyricSpringSpeed'
                        ? raw.toFixed(1)
                        : (step < 1 ? raw.toFixed(2) : String(Math.round(raw)));
                }
                commitVal(raw);
            });
        } else if (kind === 'toggle') {
            el.addEventListener('click', () => {
                commitVal(!el.classList.contains('active'));
                renderPanel();
            });
        }
    });

    const bindFwSlider = (inpId, valId) => {
        const sl = /** @type {HTMLInputElement|null} */ (panel.querySelector(`#${inpId}`));
        const vl = panel.querySelector(`#${valId}`);
        sl?.addEventListener('input', () => {
            const w = Math.max(100, Math.min(900, parseInt(sl.value, 10) || 700));
            const cfg = getAppSettings();
            if (cfg) {
                if (!cfg.interface) cfg.interface = {};
                cfg.interface.fontWeight = w;
            }
            if (vl) vl.textContent = String(w);
            applyFontWeight(w);
        });
        sl?.addEventListener('change', () => saveSettings());
    };
    bindFwSlider('a4PanelFontWeight', 'a4PanelFontWeightVal');
    bindFwSlider('a4LrcTabFw', 'a4LrcTabFwVal');

    const bindPlSel = /** @type {HTMLSelectElement|null} */ (panel.querySelector('#a4PanelBindPlSelect'));
    bindPlSel?.addEventListener('change', () => {
        panelState.selectedBindPlId = bindPlSel.value || '';
    });

    panel.querySelectorAll('[data-a4-save-scope]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const scopeType = /** @type {'track'|'playlist'|'artist'|'global'} */ (btn.getAttribute('data-a4-save-scope') || 'global');
            const song = getCurrentSong();
            const snap = captureCurrentVisualSnapshot();
            let scopeKey = makeGlobalScopeKey();
            let scopeLabel = tx('全局默认');
            if (scopeType === 'track') {
                scopeKey = makeTrackScopeKey(song);
                scopeLabel = `${song.title || song.song || ''}`;
            } else if (scopeType === 'playlist') {
                const pls = getPlaylists() || [];
                const pid = panelState.selectedBindPlId || String((pls[0] && pls[0].id) || '');
                const pl = pls.find((x) => String(x.id) === pid);
                scopeKey = makePlaylistScopeKey(pid);
                scopeLabel = pl ? String(pl.name || pid) : pid;
            } else if (scopeType === 'artist') {
                const ar = String(song.artist || song.singer || '').split(/\s*[/、,&]\s*/)[0].trim();
                scopeKey = makeArtistScopeKey(ar);
                scopeLabel = ar;
            }
            if (!scopeKey) return;
            const saved = studioPresetStore.savePreset({ ...snap, name: `${scopeLabel} · ${tx(getModeLabel(snap.mode))}` });
            _lastActiveBinding = studioPresetStore.bindPreset({ scopeKey, scopeType, scopeLabel, presetId: saved.id });
            if (typeof setHint === 'function') setHint(`${tx('已保存预设并绑定')}：${scopeLabel}`);
            renderPanel();
        });
    });

    /* ---------- 队列交互（含原生拖拽排序） ---------- */
    panel.querySelectorAll('[data-a4-qsub]').forEach((btn) => {
        btn.addEventListener('click', () => {
            panelState.queueSub = btn.getAttribute('data-a4-qsub') || 'current';
            renderPanel();
        });
    });

    panel.querySelectorAll('[data-a4-playmode]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const m = btn.getAttribute('data-a4-playmode') || 'sequence';
            setPlayMode(m);
            renderPanel();
        });
    });

    let _suppressQueueClickUntil = 0;
    const queueList = /** @type {HTMLElement|null} */ (panel.querySelector('#a4QueueDragList'));
    const queueRows = queueList ? Array.from(queueList.querySelectorAll('.a4-queue-item[data-a4-q-idx]')) : [];
    const scrollBox = /** @type {HTMLElement|null} */ (panel.querySelector('.a4-panel-body'));

    panel.querySelectorAll('[data-a4-q-play]').forEach((row) => {
        row.addEventListener('click', (e) => {
            if (Date.now() < _suppressQueueClickUntil) {
                e.preventDefault();
                e.stopPropagation();
                return;
            }
            const target = /** @type {HTMLElement} */ (e.target);
            if (target.closest('[data-a4-q-del]') || target.closest('[data-a4-q-next]') || target.closest('[data-a4-q-drag]')) return;
            const idx = parseInt(row.getAttribute('data-a4-q-play') || '-1', 10);
            if (idx >= 0) {
                commands.queue.playIndex(idx);
                setTimeout(() => renderPanel(), 80);
            }
        });
    });

    /* 基于 Pointer Events 的队列拖拽排序（兼容 WebView2 / 触控 / 高 DPI，规避 HTML5 DnD 失效与误点切歌） */
    if (queueList && queueRows.length > 1) {
        queueList.querySelectorAll('[data-a4-q-drag]').forEach((handleEl) => {
            const handle = /** @type {HTMLElement} */ (handleEl);
            handle.addEventListener('pointerdown', (downEv) => {
                if (downEv.button !== 0 && downEv.pointerType === 'mouse') return;
                const row = /** @type {HTMLElement|null} */ (handle.closest('.a4-queue-item[data-a4-q-idx]'));
                if (!row) return;
                const fromIdx = parseInt(row.getAttribute('data-a4-q-idx') || '-1', 10);
                if (fromIdx < 0) return;

                downEv.preventDefault();
                downEv.stopPropagation();
                const pointerId = downEv.pointerId;
                const startClientY = downEv.clientY;
                const startScrollTop = scrollBox ? scrollBox.scrollTop : 0;
                const rects = queueRows.map((el) => el.getBoundingClientRect());
                const step = rects.length > 1 ? Math.max(40, rects[1].top - rects[0].top) : Math.max(40, rects[0].height);
                const centers = rects.map((r) => r.top + r.height * 0.5);
                let toIdx = fromIdx;
                let moved = false;
                let lastClientY = startClientY;
                let autoScrollRaf = 0;

                panelState.dragFromIdx = fromIdx;
                queueList.classList.add('is-reordering');
                row.classList.add('is-dragging');
                try { handle.setPointerCapture(pointerId); } catch (e) { logCatch(TAG, e); }

                const applyShift = () => {
                    const scrollDelta = scrollBox ? (scrollBox.scrollTop - startScrollTop) : 0;
                    const dy = (lastClientY - startClientY) + scrollDelta;
                    if (Math.abs(dy) > 3) moved = true;
                    row.style.transform = `translate3d(0, ${dy.toFixed(1)}px, 0)`;

                    const dragCenter = centers[fromIdx] + dy;
                    let nextTo = fromIdx;
                    for (let i = 0; i < centers.length; i++) {
                        if (dragCenter > centers[i] - step * 0.08) nextTo = i;
                    }
                    nextTo = Math.max(0, Math.min(queueRows.length - 1, nextTo));
                    toIdx = nextTo;

                    for (let i = 0; i < queueRows.length; i++) {
                        if (i === fromIdx) continue;
                        const el = /** @type {HTMLElement} */ (queueRows[i]);
                        let shift = 0;
                        if (fromIdx < toIdx && i > fromIdx && i <= toIdx) shift = -step;
                        else if (toIdx < fromIdx && i >= toIdx && i < fromIdx) shift = step;
                        el.style.transform = shift ? `translate3d(0, ${shift.toFixed(1)}px, 0)` : '';
                        el.classList.toggle('is-drop-over', i === toIdx && toIdx !== fromIdx);
                    }
                };

                const stepAutoScroll = () => {
                    if (!scrollBox || panelState.dragFromIdx < 0) return;
                    const sr = scrollBox.getBoundingClientRect();
                    const edge = 46;
                    let speed = 0;
                    if (lastClientY < sr.top + edge) speed = -Math.ceil((sr.top + edge - lastClientY) / 5);
                    else if (lastClientY > sr.bottom - edge) speed = Math.ceil((lastClientY - (sr.bottom - edge)) / 5);
                    if (speed !== 0) {
                        const prev = scrollBox.scrollTop;
                        scrollBox.scrollTop += speed;
                        if (scrollBox.scrollTop !== prev) applyShift();
                    }
                    autoScrollRaf = requestAnimationFrame(stepAutoScroll);
                };

                const onMove = (moveEv) => {
                    if (moveEv.pointerId !== pointerId) return;
                    moveEv.preventDefault();
                    lastClientY = moveEv.clientY;
                    applyShift();
                };

                const finish = (commit) => {
                    if (autoScrollRaf) { cancelAnimationFrame(autoScrollRaf); autoScrollRaf = 0; }
                    handle.removeEventListener('pointermove', onMove);
                    handle.removeEventListener('pointerup', onUp);
                    handle.removeEventListener('pointercancel', onCancel);
                    try { if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId); } catch (e) { logCatch(TAG, e); }
                    queueList.classList.remove('is-reordering');
                    queueRows.forEach((el) => {
                        const node = /** @type {HTMLElement} */ (el);
                        node.style.transform = '';
                        node.classList.remove('is-dragging', 'is-drop-over');
                    });
                    panelState.dragFromIdx = -1;
                    if (moved) _suppressQueueClickUntil = Date.now() + 300;
                    if (commit && moved && toIdx !== fromIdx) {
                        reorderQueueTracks(fromIdx, toIdx);
                        renderPanel();
                    }
                };

                const onUp = (upEv) => {
                    if (upEv.pointerId !== pointerId) return;
                    finish(true);
                };
                const onCancel = (cancelEv) => {
                    if (cancelEv.pointerId !== pointerId) return;
                    finish(false);
                };

                handle.addEventListener('pointermove', onMove);
                handle.addEventListener('pointerup', onUp);
                handle.addEventListener('pointercancel', onCancel);
                if (scrollBox) autoScrollRaf = requestAnimationFrame(stepAutoScroll);
            });
        });
    }

    panel.querySelectorAll('[data-a4-q-next]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const idx = parseInt(btn.getAttribute('data-a4-q-next') || '-1', 10);
            const cur = commands.queue.currentIndex();
            const dest = cur < 0 ? 0 : (idx > cur ? cur + 1 : cur);
            if (idx >= 0 && dest >= 0) {
                reorderQueueTracks(idx, dest);
                renderPanel();
            }
        });
    });

    panel.querySelectorAll('[data-a4-q-del]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const idx = parseInt(btn.getAttribute('data-a4-q-del') || '-1', 10);
            if (idx >= 0) {
                commands.queue.removeAt(idx);
                renderPanel();
            }
        });
    });

    panel.querySelectorAll('[data-a4-hist-play]').forEach((row) => {
        row.addEventListener('click', () => {
            const idx = parseInt(row.getAttribute('data-a4-hist-play') || '-1', 10);
            const rec = readRecentHistory()[idx];
            if (!rec) return;
            if (rec.source && rec.source !== 'local' && (rec.id || rec.mid)) {
                loadOnlineSong({
                    id: rec.id || rec.mid,
                    mid: rec.mid || rec.id || '',
                    song: rec.title || rec.song || '',
                    singer: rec.artist || rec.singer || '',
                    album: rec.album || '',
                    cover: rec.cover || '',
                    source: rec.source,
                });
            }
        });
    });

    /* ---------- 歌词页交互（多源切换 + 本地 LRC + 点击跳转） ---------- */
    panel.querySelectorAll('[data-a4-lrc-pick]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const src = btn.getAttribute('data-a4-lrc-pick') || '';
            if (!src) return;
            btn.setAttribute('disabled', 'true');
            try {
                await switchLyricSource(src);
            } catch (e) {
                logCatch(TAG, e);
            } finally {
                renderPanel();
            }
        });
    });

    const lrcFileInp = /** @type {HTMLInputElement|null} */ (panel.querySelector('#a4PanelLrcInput'));
    lrcFileInp?.addEventListener('change', async () => {
        const f = lrcFileInp.files && lrcFileInp.files[0];
        if (!f) return;
        try {
            const text = await f.text();
            const parsed = parseEnhancedLrc(text);
            if (parsed && Array.isArray(parsed.lines) && parsed.lines.length) {
                applyLyricSourceResult('custom_local', { originals: parsed.lines, translations: [], romaji: [] }, {
                    toastText: tx('已成功应用自定义本地歌词'),
                });
                renderPanel();
            }
        } catch (e) { logCatch(TAG, e); }
    });

    panel.querySelectorAll('[data-a4-lrc-seek]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const ms = parseInt(btn.getAttribute('data-a4-lrc-seek') || '0', 10);
            if (Number.isFinite(ms) && ms >= 0) {
                commands.playback.seek(ms / 1000);
            }
        });
    });

    panel.querySelectorAll('[data-a4-offset]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const delta = parseInt(btn.getAttribute('data-a4-offset') || '0', 10);
            const g = /** @type {any} */ (globalThis);
            const nextOffset = delta === 0 ? 0 : ((Number(g.lyricOffset) || 0) + delta);
            try {
                setLyricOffset(nextOffset / 1000);
            } catch (e) { logCatch(TAG, e); }
            renderPanel();
        });
    });

    /* ---------- 声音页交互（内联音量 / 10 段 EQ / 声场 / 睡眠定时） ---------- */
    const volSl = /** @type {HTMLInputElement|null} */ (panel.querySelector('#a4PanelVol'));
    const volVl = panel.querySelector('#a4PanelVolVal');
    volSl?.addEventListener('input', () => {
        const v = Math.max(0, Math.min(100, parseInt(volSl.value, 10) || 0));
        if (volVl) volVl.textContent = `${v}%`;
        commands.playback.setVolume(v);
    });

    panel.querySelectorAll('[data-a4-rate]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const r = parseFloat(btn.getAttribute('data-a4-rate') || '1');
            if (Number.isFinite(r) && r > 0) {
                applyPlaybackRate(r);
                renderPanel();
            }
        });
    });

    panel.querySelectorAll('[data-a4-eq]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const k = btn.getAttribute('data-a4-eq') || '默认';
            try { if (!state.eqInited) await initEqAudioGraph(); } catch (e) { logCatch(TAG, e); }
            applyEqPreset(k);
            saveEqSettings();
            renderPanel();
        });
    });

    panel.querySelectorAll('[data-a4-eq-band]').forEach((sl) => {
        sl.addEventListener('input', () => {
            const idx = parseInt(sl.getAttribute('data-a4-eq-band') || '0', 10);
            const val = parseInt(/** @type {HTMLInputElement} */ (sl).value, 10) || 0;
            if (!state.eqInited) void initEqAudioGraph().catch((e) => logCatch(TAG, e));
            setEqBand(idx, val);
            const dbEl = document.getElementById(`a4EqDb_${idx}`);
            if (dbEl) dbEl.textContent = (val > 0 ? '+' : '') + val;
        });
    });

    panel.querySelectorAll('[data-a4-sleep]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const mins = parseInt(btn.getAttribute('data-a4-sleep') || '30', 10);
            if (mins > 0) {
                startSleepTimer(mins);
                renderPanel();
            }
        });
    });

    /* ---------- 封面对比预览 ---------- */
    panel.querySelectorAll('[data-a4-preview-cov]').forEach((img) => {
        img.addEventListener('click', () => {
            panelState.previewCover = img.getAttribute('data-a4-preview-cov') || '';
            renderPanel();
        });
    });

    panel.querySelectorAll('.a4-accordion-trigger').forEach((btn) => {
        /* 导演卡片折叠区由 340-ai-director.js 独占维护 detailsOpen 状态，避免同一按钮双绑互抵 */
        if (btn.closest('.a4-dir-accordion')) return;
        btn.addEventListener('click', () => {
            const box = btn.closest('.a4-accordion');
            if (!box) return;
            const next = !box.classList.contains('is-open');
            box.classList.toggle('is-open', next);
            btn.setAttribute('aria-expanded', String(next));
        });
    });

    panel.querySelectorAll('[data-a4-tb-overflow]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const tid = btn.getAttribute('data-a4-tb-overflow') || '';
            if (tid) document.getElementById(tid)?.click();
        });
    });

    panel.querySelectorAll('[data-a4-align-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const mode = btn.getAttribute('data-a4-align-mode') || 'aligned';
            try { Aria.toggleOfflineWordAlignMode?.(mode); } catch (e) { logCatch(TAG, e); }
            syncPanelAlignUi();
        });
    });

    /* ---------- 统一动作分发 ---------- */
    panel.querySelectorAll('[data-a4-act]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const act = btn.getAttribute('data-a4-act');
            if (act === 'close') { closeStagePanel(); return; }
            if (act === 'toggle-pin') { panelState.pinned = !panelState.pinned; renderPanel(); return; }
            if (act === 'open-studio') { closeStagePanel(); commands.nav.openStudio(getCurrentMode()); return; }
            if (act === 'run-local-align') {
                if (typeof Aria.runOfflineWordAlign === 'function') {
                    void Aria.runOfflineWordAlign();
                }
                return;
            }
            if (act === 'cancel-local-align') {
                try { Aria.cancelOfflineWordAlign?.(); } catch (e) { logCatch(TAG, e); }
                syncPanelAlignUi();
                return;
            }
            if (act === 'open-lyric-modal') {
                if (typeof window.showLyricSourceModal === 'function') {
                    void window.showLyricSourceModal();
                }
                return;
            }
            if (act === 'ab-line-loop') {
                try { Aria.abLoop?.toggleLineLoop?.(); } catch (e) { logCatch(TAG, e); }
                setTimeout(() => renderPanel(), 60);
                return;
            }
            if (act === 'ab-mark-loop') {
                try { Aria.abLoop?.markBoundary?.(); } catch (e) { logCatch(TAG, e); }
                setTimeout(() => renderPanel(), 60);
                return;
            }
            if (act === 'toggle-zen') {
                closeStagePanel();
                document.getElementById('zenModeBtn')?.click();
                return;
            }
            if (act === 'toggle-readability') {
                document.getElementById('readabilityBtn')?.click();
                setTimeout(() => renderPanel(), 80);
                return;
            }
            if (act === 'roam-seed') {
                closeStagePanel();
                try { Aria.roaming?.startFromCurrent?.(); } catch (e) { logCatch(TAG, e); }
                return;
            }
            if (act === 'roam-hub') {
                closeStagePanel();
                try { Aria.roaming?.openHub?.(); } catch (e) { logCatch(TAG, e); }
                return;
            }
            if (act === 'download-song') {
                try { Aria.stageTools?.downloadCurrentSong?.(); } catch (e) { logCatch(TAG, e); }
                return;
            }
            if (act === 'download-lyrics') {
                try { Aria.stageTools?.openLyricDownloadModal?.(); } catch (e) { logCatch(TAG, e); }
                return;
            }
            if (act === 'open-eq-window') {
                try { Aria.stageTools?.openEqPanel?.(); } catch (e) { logCatch(TAG, e); }
                return;
            }
            if (act === 'open-pitch-coach') {
                try { Aria.openStemMixer?.('pitch'); } catch (e) { logCatch(TAG, e); }
                return;
            }
            if (act === 'open-diagnostics') {
                try { Aria.diagnostics?.show?.(); } catch (e) { logCatch(TAG, e); }
                return;
            }
            if (act === 'open-shortcuts') {
                try { openShortcutGuide(); } catch (e) { logCatch(TAG, e); }
                return;
            }
            if (act === 'reset-mode-default') {
                const mode = getCurrentMode();
                const cfg = getAppSettings();
                if (cfg) {
                    const defs = (DEFAULT_SETTINGS && DEFAULT_SETTINGS.modeSettings && DEFAULT_SETTINGS.modeSettings[mode]) || {};
                    if (!cfg.modeSettings) cfg.modeSettings = {};
                    cfg.modeSettings[mode] = { ...defs };
                    try { applyModeSettings(mode); } catch (e) { logCatch(TAG, e); }
                    saveSettings();
                }
                renderPanel();
                return;
            }
            if (act === 'toggle-bg-pulse') {
                const cfg = getAppSettings();
                if (cfg) {
                    if (!cfg.background) cfg.background = {};
                    cfg.background.bgAudioPulse = !(cfg.background.bgAudioPulse !== false);
                    if (Aria.energyMotion && typeof Aria.energyMotion.syncBgPulse === 'function') Aria.energyMotion.syncBgPulse();
                    saveSettings();
                }
                renderPanel();
                return;
            }
            if (act === 'manage-queue') {
                document.getElementById('plmPanel')?.dispatchEvent(new Event('aria:manage-queue'));
                return;
            }
            if (act === 'clear-queue') {
                const confirm = window.showGlassConfirm;
                const prompt = tx('清空当前整个播放队列？');
                const answer = confirm ? confirm({ title: tx('清空播放队列'), desc: prompt, danger: true }) : window.confirm(prompt);
                Promise.resolve(answer).then(ok => {
                    if (!ok) return;
                    commands.queue.clear();
                    renderPanel();
                }).catch(e => logCatch(TAG, e));
                return;
            }
            if (act === 'save-queue-pl') {
                try { saveQueueAsPlaylist(); } catch (e) { logCatch(TAG, e); }
                return;
            }
            if (act === 'upload-local-lrc') { lrcFileInp?.click(); return; }
            if (act === 'cycle-bilingual') { Aria.__bilingualCycle?.cycle?.(); return; }
            if (act === 'toggle-desktop-lyrics') {
                document.getElementById('desktopLyricsBtn')?.click();
                setTimeout(() => renderPanel(), 120);
                return;
            }
            if (act === 'lyric-notes') { Aria.openLyricNotes?.(); return; }
            if (act === 'lyric-poster') {
                try {
                    const p = Aria.poster?.openStudio?.();
                    if (p && typeof p.catch === 'function') p.catch((e) => logCatch(TAG, e));
                } catch (e) { logCatch(TAG, e); }
                return;
            }
            if (act === 'open-play-source') { showPlaySourceModal(); return; }
            if (act === 'reset-eq-flat') {
                applyEqGains(new Array(10).fill(0));
                state.eqActivePreset = '默认';
                saveEqSettings();
                renderPanel();
                return;
            }
            if (act === 'toggle-spatial') {
                const cfg = getAppSettings();
                const next = !(state.spatialOn || (cfg && cfg.audio && cfg.audio.spatialAudio));
                try { if (!state.eqInited) await initEqAudioGraph(); } catch (e) { logCatch(TAG, e); }
                applySpatialAudio(next, state.spatialLevel || 50, state.spatialIrName || 'hall');
                if (cfg) {
                    if (!cfg.audio) cfg.audio = {};
                    cfg.audio.spatialAudio = next;
                    saveSettings();
                }
                renderPanel();
                return;
            }
            if (act === 'toggle-vstage') {
                const cfg = getAppSettings();
                const next = !(state.stageOn || (cfg && cfg.audio && cfg.audio.virtualStage));
                try { if (!state.eqInited) await initEqAudioGraph(); } catch (e) { logCatch(TAG, e); }
                applyVirtualStage(next, state.stageLevel || 50);
                if (cfg) {
                    if (!cfg.audio) cfg.audio = {};
                    cfg.audio.virtualStage = next;
                    saveSettings();
                }
                renderPanel();
                return;
            }
            if (act === 'cancel-sleep') {
                cancelSleepTimer();
                renderPanel();
                return;
            }
            if (act === 'open-stem-studio') { Aria.openStemMixer?.('mixer'); return; }
            if (act === 'open-audio-settings') {
                closeStagePanel();
                commands.nav.go('settings');
                setTimeout(() => {
                    if (typeof /** @type {any} */ (window).switchSettingsTab === 'function') /** @type {any} */ (window).switchSettingsTab('audio');
                }, 80);
                return;
            }
            if (act === 'open-artist') {
                const s = getCurrentSong();
                const ar = String(s.artist || s.singer || '').split(/\s*[/、,&]\s*/)[0].trim();
                if (ar && typeof Aria.openArtist === 'function') {
                    closeStagePanel();
                    Aria.openArtist({ name: ar, source: s.source || '' });
                }
                return;
            }
            if (act === 'listen-together') { Aria.openListenTogether?.(); return; }
            if (act === 'mv-export') { Aria.openMvExporter?.(); return; }
            if (act === 'run-meta-match') {
                const inp = /** @type {HTMLInputElement|null} */ (panel.querySelector('#a4MatchQueryInput'));
                const q = String((inp && inp.value) || panelState.matchQuery || '').trim();
                if (!q) return;
                panelState.matchQuery = q;
                panelState.matchLoading = true;
                panelState.matchError = '';
                panelState.previewCover = '';
                renderPanel();
                void searchMetadataCandidates(q).then((list) => {
                    panelState.matchLoading = false;
                    panelState.matchCandidates = list;
                    if (!list.length) panelState.matchError = tx('未检索到匹配的在线候选，可尝试简化关键词或手动编辑');
                    renderPanel();
                }).catch((e) => {
                    logCatch(TAG, e);
                    panelState.matchLoading = false;
                    panelState.matchError = tx('跨源匹配请求失败，请稍后重试');
                    renderPanel();
                });
                return;
            }
            if (act === 'save-manual-meta') {
                const song = getCurrentSong();
                const titleInp = /** @type {HTMLInputElement|null} */ (panel.querySelector('#a4MetaTitle'));
                const artistInp = /** @type {HTMLInputElement|null} */ (panel.querySelector('#a4MetaArtist'));
                const albumInp = /** @type {HTMLInputElement|null} */ (panel.querySelector('#a4MetaAlbum'));
                const coverInp = /** @type {HTMLInputElement|null} */ (panel.querySelector('#a4MetaCover'));
                const patch = {
                    title: String(titleInp?.value || '').trim(),
                    artist: String(artistInp?.value || '').trim(),
                    album: String(albumInp?.value || '').trim(),
                    cover: String(coverInp?.value || '').trim(),
                    matchedFrom: 'manual',
                };
                captureOriginalSongMeta(song);
                trackIdentityStore.saveOverride(song.__ariaOrigMeta || song, patch);
                applyTrackIdentityOverride(song, { applyLyric: false, force: true });
                if (typeof setHint === 'function') setHint(tx('已保存自定义元数据并实时应用'));
                renderPanel();
                return;
            }
            if (act === 'reset-meta-override') {
                restoreOriginalTrackMetadata(getCurrentSong());
                if (typeof setHint === 'function') setHint(tx('已恢复歌曲原始元数据'));
                renderPanel();
                return;
            }
            if (act === 'open-dtk-settings') {
                closeStagePanel();
                commands.nav.go('settings');
                setTimeout(() => {
                    if (typeof /** @type {any} */ (window).switchSettingsTab === 'function') /** @type {any} */ (window).switchSettingsTab('desktop');
                }, 80);
                return;
            }
            if (act === 'open-widgets') {
                if (typeof Aria.openDesktopWidgets === 'function') Aria.openDesktopWidgets();
                return;
            }
            if (act === 'toggle-wallpaper') {
                if (typeof Aria.toggleWallpaperMode === 'function') Aria.toggleWallpaperMode();
                return;
            }
            if (act === 'copy-remote-url') {
                const url = panelState.remoteInfo?.remoteUrl;
                if (!url) return;
                if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                    navigator.clipboard.writeText(url).then(() => {
                        panelState.copyNotice = tx('已复制手机遥控链接');
                        renderPanel();
                    }).catch((e) => logCatch(TAG, e));
                }
                return;
            }
            if (act === 'open-remote-page') {
                const url = new URL('/remote.html', location.origin).href;
                if (typeof Aria.openExternalUrl === 'function') {
                    Aria.openExternalUrl(url);
                } else {
                    window.open(url, '_blank', 'noopener,noreferrer');
                }
                return;
            }
            if (act === 'refresh-remote-info') {
                panelState.copyNotice = '';
                void fetchRemoteInfo(true);
                return;
            }
            if (act === 'toggle-nowplaying') {
                const btnNp = document.getElementById('npQuickToggle');
                if (btnNp) {
                    btnNp.click();
                    setTimeout(() => renderPanel(), 100);
                } else {
                    closeStagePanel();
                    commands.nav.go('settings');
                }
                return;
            }
            if (act === 'open-np-settings') {
                closeStagePanel();
                commands.nav.go('settings');
                setTimeout(() => {
                    if (typeof /** @type {any} */ (window).switchSettingsTab === 'function') /** @type {any} */ (window).switchSettingsTab('playback');
                }, 80);
            }
        });
    });

    const matchInput = /** @type {HTMLInputElement|null} */ (panel.querySelector('#a4MatchQueryInput'));
    matchInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            /** @type {HTMLButtonElement|null} */ (panel.querySelector('[data-a4-act="run-meta-match"]'))?.click();
        }
    });

    panel.querySelectorAll('[data-a4-cand-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const idx = parseInt(btn.getAttribute('data-a4-cand-idx') || '-1', 10);
            const mode = btn.getAttribute('data-a4-cand-mode') || 'all';
            const cand = panelState.matchCandidates[idx];
            if (!cand) return;
            const song = getCurrentSong();
            captureOriginalSongMeta(song);
            const keyAnchor = song.__ariaOrigMeta || song;
            if (mode === 'cover') {
                if (!cand.cover) return;
                trackIdentityStore.saveOverride(keyAnchor, { cover: cand.cover, matchedFrom: cand.source });
                applyTrackIdentityOverride(song, { applyLyric: false, force: true });
                if (typeof setHint === 'function') setHint(tx('已独立套用在线封面'));
            } else if (mode === 'lyric') {
                trackIdentityStore.saveOverride(keyAnchor, { lyricSource: cand.lyricKey, matchedFrom: cand.source });
                applyTrackIdentityOverride(song, { applyLyric: true, force: true });
                if (typeof setHint === 'function') setHint(`${tx('已绑定并切换歌词源')}：${cand.sourceLabel}`);
            } else {
                trackIdentityStore.saveOverride(keyAnchor, {
                    title: cand.title,
                    artist: cand.artist,
                    album: cand.album,
                    cover: cand.cover,
                    lyricSource: cand.lyricKey,
                    matchedFrom: cand.source,
                });
                applyTrackIdentityOverride(song, { applyLyric: true, force: true });
                if (typeof setHint === 'function') setHint(`${tx('已套用全部匹配元数据')}：${cand.sourceLabel}`);
            }
            renderPanel();
        });
    });
}

export function openStagePanel(tab) {
    const targetTab = (tab && TABS.some((t) => t.id === tab)) ? tab : (TABS.some((t) => t.id === panelState.tab) ? panelState.tab : 'style');
    const prevIdx = TABS.findIndex((t) => t.id === panelState.tab);
    const nextIdx = TABS.findIndex((t) => t.id === targetTab);
    panelState.tabDir = (panelState.open && prevIdx >= 0 && nextIdx >= 0 && prevIdx !== nextIdx)
        ? (nextIdx > prevIdx ? 1 : -1)
        : 0;
    panelState.tab = targetTab;
    savePanelTab(targetTab);
    panelState.open = true;
    renderPanel();
}

export function closeStagePanel() {
    _activeA4DropdownClose?.();
    if (!panelState.open) return;
    panelState.open = false;
    panelState.tabDir = 0;
    renderPanel();
}

export function toggleStagePanel(tab) {
    const explicitTab = (tab && TABS.some((t) => t.id === tab)) ? tab : null;
    if (panelState.open && (!explicitTab || panelState.tab === explicitTab)) {
        closeStagePanel();
        return false;
    }
    openStagePanel(explicitTab || undefined);
    return true;
}

/* ==================== 装配统一命令总线与生命周期钩子 ==================== */

function initStageControlPanel() {
    if (typeof document === 'undefined') return;
    registerCommandHandlers({
        togglePlay: () => togglePlayPause(),
        nextTrack: () => nextTrack(),
        prevTrack: () => prevTrack(),
        seekSeconds: (sec) => {
            const activeEl = getActiveAudio() || audio;
            if (!activeEl) return;
            activeEl.currentTime = sec;
            updatePlaybackPosition();
        },
        setVolume: (pct) => updateVolume(pct),
        playTrackAt: (idx) => {
            const pl = commands.queue.getTracks();
            if (idx < 0 || idx >= pl.length) return;
            state.currentTrackIndex = idx;
            void loadPlaylistTrack(idx);
        },
        removeQueueAt: (idx) => {
            const pl = commands.queue.getTracks();
            if (idx < 0 || idx >= pl.length) return;
            pl.splice(idx, 1);
            if (idx < state.currentTrackIndex) state.currentTrackIndex--;
            else if (idx === state.currentTrackIndex) {
                state.currentTrackIndex = Math.min(idx, pl.length - 1);
                if (pl.length) void loadPlaylistTrack(state.currentTrackIndex);
            }
        },
        clearQueue: () => {
            const pl = commands.queue.getTracks();
            pl.length = 0;
            state.currentTrackIndex = -1;
        },
        openPanel: (tab) => openStagePanel(tab),
        togglePanel: (tab) => toggleStagePanel(tab),
        closePanel: () => closeStagePanel(),
        panelState: () => ({ ...panelState }),
    });

    Aria.commands = commands;
    Aria.stagePanel = {
        open: openStagePanel,
        close: closeStagePanel,
        toggle: toggleStagePanel,
        captureSnapshot: captureCurrentVisualSnapshot,
        applyPreset: applyVisualPreset,
        presetStore: studioPresetStore,
        trackIdentityStore,
        applyTrackIdentityOverride,
        restoreOriginalTrackMetadata,
        refresh: () => { if (panelState.open) renderPanel(); },
        enhanceSelects: enhancePanelSelects,
        formatTime,
    };

    mountStageTrigger();
    setTimeout(mountStageTrigger, 350);

    const bindAlignSub = () => {
        if (typeof Aria.subscribeOfflineWordAlign === 'function') {
            Aria.subscribeOfflineWordAlign(() => syncPanelAlignUi());
            return true;
        }
        return false;
    };
    if (!bindAlignSub()) {
        setTimeout(() => { bindAlignSub(); syncPanelAlignUi(); }, 500);
    }

    try {
        registerAudioListener('play', () => {
            resolveAndApplyPresetForCurrentTrack();
            applyTrackIdentityOverride(getCurrentSong(), { applyLyric: true });
            persistResumeSnapshot(true);
            if (panelState.open) renderPanel();
        });
        registerAudioListener('loadedmetadata', () => {
            resolveAndApplyPresetForCurrentTrack();
            applyTrackIdentityOverride(getCurrentSong(), { applyLyric: true });
            if (panelState.open) renderPanel();
        });
        registerAudioListener('timeupdate', () => {
            persistResumeSnapshot(false);
            if (panelState.open && panelState.tab === 'lyrics') {
                const panel = document.getElementById(PANEL_ID);
                const prev = panel?.querySelector('.a4-lrc-line-jump.is-active');
                const next = panel?.querySelector(`[data-a4-line="${state.activeLineIndex}"]`);
                if (prev !== next) {
                    prev?.classList.remove('is-active');
                    next?.classList.add('is-active');
                }
            }
        });
        registerAudioListener('pause', () => {
            persistResumeSnapshot(true);
        });
    } catch (e) {
        logCatch(TAG, e);
    }

    window.addEventListener('beforeunload', () => persistResumeSnapshot(true));

}

initStageControlPanel();
