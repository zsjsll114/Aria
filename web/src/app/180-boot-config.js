/* ============================================================
 * 180-boot-config.js — 由 src/app.js 拆分自动生成（split_app.js）
 * 来源区间: 原第 8210-8840 行 | 单元数: 21
 * 参照源 web/src/app.js 已删除（拆分完成，勿按旧行号定位）；仅改分片
 * ============================================================ */
import { rerankByFreshness } from '../utils/recencyWeight.js';
import { AI_PROVIDERS, EQ_STORAGE_KEY, FAV_STORAGE_KEY, PERF_STORAGE_KEY, PLAYLIST_STORAGE_KEY, SETTINGS_STORAGE_KEY, VOLUME_STORAGE_KEY, VOLUME_TS_STORAGE_KEY } from '../config/constants.js';
import { DEFAULT_SETTINGS, DEFAULT_SONG } from '../config/defaults.js';
import { PERFORMANCE_PROFILES, readSavedVolume } from './10-config-state.js';
import { audio } from './20-lyrics-render.js';
import { handleAudioPlayError } from './70-audio-engine.js';
import { getFavorites } from './120-search-results.js';
import { getPlaylists } from './130-playlists.js';
import { applyVolumeOnSongChange, loadPlaylistTrack } from './135-crossfade.js';
import { lyricSourceProbeCache } from './170-lyric-sources.js';
import { initPlayer, loadOnlineSong, pickInitialTrackSelection } from './175-track-index-online.js';
import { autoKugouCheckinOnce, dayRecommend, selfhostEnabled, updateSelfHostBadge } from './selfhost-runtime.js';
import { applyAllSettings, applyInterfaceSettings } from './190-settings-fontsize.js';
import { initSettingsPanel, initAboutLinks } from './200-settings-panel.js';
import { hydrateCustomFontsFromCache, initCustomFonts } from './215-multilang-fonts.js';
import { wordcloudApplyPerf } from './57-wordcloud-camera.js';
import { setLanguage } from '../core/i18n.js';
import { vfxFromIntensity } from '../core/vfxIntensity.js';
import { getStats as getProbeStats } from '../core/frameProbe.js';
import { backgroundThrottleTier } from '../core/backgroundThrottle.js';
import { logInfo, logWarn, logError, logCatch } from '../services/log.js';
import { esc } from '../utils/formatters.js';

const IS_WALLPAPER_MIRROR = typeof window !== 'undefined' && /[?&]wallpaper=1(?:&|$)/.test(window.location.search || '');

/* ★ 开篇歌单（刚进入应用播放的歌单，装进播放队列的那一份）：
   优先 三平台日推合并（QQ → 酷狗 → 网易云，登录且有日推才会返回）；
   无日推 → 各平台热歌榜前 30 首合并（258 提供）；
   都拿不到 → 返回 null（交给原逻辑：收藏/歌单/默认曲）。
   ★ 音源顺序按用户要求：QQ 优先 → 酷狗 → 网易云；
     **未启用自建 vendor 的平台往后延**（稳定排序，组内仍保持该次序）。
     注：dayRecommend 本身依赖自建服务，没启用的平台本来也拿不到数据。 */
const START_QUEUE_SRC_ORDER = ['qq', 'kugou', 'netease'];
const RECENT_HISTORY_KEY = 'aria_recent_history';
const BOOT_PLAYED_TS_KEY = 'aria_boot_played_ts_v1';
const DAILY_BOOT_CACHE_KEY = 'aria_daily_boot_cache_v1';
const BOOT_FRESH_WINDOW_MS = 48 * 3600 * 1000; /* 48 小时（近两天）内听过的曲目尽量跳过 */
const BOOT_TS_RETENTION_MS = 7 * 24 * 3600 * 1000;
const DAILY_CACHE_TTL_MS = 36 * 3600 * 1000;

function normalizeBootTrackKeys(track) {
    if (!track || typeof track !== 'object') return [];
    const keys = [];
    const src = String(track.source || '').toLowerCase();
    const id = track.id != null ? String(track.id).trim() : '';
    const mid = track.mid != null ? String(track.mid).trim() : '';
    const hash = track.hash != null ? String(track.hash).trim() : '';
    if (src && id) keys.push(`${src}:${id}`);
    if (src && mid && mid !== id) keys.push(`${src}:${mid}`);
    if (src && hash && hash !== id) keys.push(`${src}:${hash}`);
    const title = String(track.title || track.name || track.song || '')
        .toLowerCase()
        .replace(/\(.*?\)|（.*?）|\[.*?\]|【.*?】/g, '')
        .replace(/\b(feat|ft|live|remix|ver|version|dj|explicit|instrumental)\b.*/gi, '')
        .replace(/[\s\-_.,!?;:'"·，。！？、]+/g, '')
        .trim();
    /* 取主歌手（忽略合作排布与分隔符差异），避免同一首歌在 QQ/网易云/酷狗重复入列 */
    const rawArtist = String(track.artist || track.singer || '').split(/\s*(?:\/|、|,|&|feat\.?|ft\.?|×|x\s+)\s*/i)[0] || '';
    const artist = rawArtist
        .toLowerCase()
        .replace(/[\s\-_.,!?;:'"·，。！？、/]+/g, '')
        .trim();
    if (title) keys.push(`sig:${title}|${artist}`);
    return keys;
}

function loadPlayedTimestampMap(nowMs) {
    /** @type {Map<string, number>} */
    const map = new Map();
    const put = (k, ts) => {
        if (!k || !Number.isFinite(ts) || ts <= 0) return;
        const prev = map.get(k) || 0;
        if (ts > prev) map.set(k, ts);
    };
    try {
        const bootRaw = JSON.parse(localStorage.getItem(BOOT_PLAYED_TS_KEY) || '{}');
        if (bootRaw && typeof bootRaw === 'object') {
            for (const [k, v] of Object.entries(bootRaw)) {
                const ts = Number(v);
                if (Number.isFinite(ts) && nowMs - ts <= BOOT_TS_RETENTION_MS) put(k, ts);
            }
        }
    } catch (e) { logCatch('bootConfig', e); }
    try {
        const recRaw = JSON.parse(localStorage.getItem(RECENT_HISTORY_KEY) || '[]');
        if (Array.isArray(recRaw)) {
            for (const item of recRaw) {
                if (!item || typeof item !== 'object') continue;
                const ts = Number(item.playedAt || item.ts || item.time || item.timestamp || 0);
                if (!Number.isFinite(ts) || ts <= 0) continue;
                const ms = ts < 1e12 ? ts * 1000 : ts;
                for (const k of normalizeBootTrackKeys(item)) put(k, ms);
            }
        }
    } catch (e) { logCatch('bootConfig', e); }
    return map;
}

function recordBootPickedTrack(track, nowMs) {
    try {
        const raw = JSON.parse(localStorage.getItem(BOOT_PLAYED_TS_KEY) || '{}');
        const next = {};
        if (raw && typeof raw === 'object') {
            for (const [k, v] of Object.entries(raw)) {
                const ts = Number(v);
                if (Number.isFinite(ts) && nowMs - ts <= BOOT_TS_RETENTION_MS) next[k] = ts;
            }
        }
        for (const k of normalizeBootTrackKeys(track)) next[k] = nowMs;
        localStorage.setItem(BOOT_PLAYED_TS_KEY, JSON.stringify(next));
    } catch (e) { logCatch('bootConfig', e); }
}

/**
 * 结合最近 48 小时听歌时间戳挑选开屏首曲：
 * 优先从未听过或超过 48 小时未听过的候选池随机选一首；若全部都在 48 小时内听过，
 * 则按上次播放时间从久到近排序，从最久未听的一批中挑选，避免重启总是同一首歌。
 * @param {Array<any>} tracks
 * @returns {number}
 */
function pickFreshStartTrackIndex(tracks) {
    if (!Array.isArray(tracks) || tracks.length <= 1) return 0;
    const nowMs = Date.now();
    const playedMap = loadPlayedTimestampMap(nowMs);
    const freshIndices = [];
    const scored = [];
    for (let i = 0; i < tracks.length; i++) {
        const keys = normalizeBootTrackKeys(tracks[i]);
        let lastTs = 0;
        for (const k of keys) {
            const t = playedMap.get(k) || 0;
            if (t > lastTs) lastTs = t;
        }
        scored.push({ idx: i, lastTs });
        if (!lastTs || (nowMs - lastTs) >= BOOT_FRESH_WINDOW_MS) {
            freshIndices.push(i);
        }
    }
    let chosenIdx;
    if (freshIndices.length > 0) {
        chosenIdx = freshIndices[Math.floor(Math.random() * freshIndices.length)];
    } else {
        scored.sort((a, b) => a.lastTs - b.lastTs);
        const oldestPoolSize = Math.max(1, Math.min(scored.length - 1, Math.ceil(scored.length * 0.25)));
        chosenIdx = scored[Math.floor(Math.random() * oldestPoolSize)].idx;
    }
    recordBootPickedTrack(tracks[chosenIdx], nowMs);
    return chosenIdx;
}

function readCachedDailyPlaylist() {
    try {
        const raw = JSON.parse(localStorage.getItem(DAILY_BOOT_CACHE_KEY) || 'null');
        if (!raw || !Array.isArray(raw.list) || !raw.list.length) return [];
        if (Date.now() - Number(raw.ts || 0) > DAILY_CACHE_TTL_MS) return [];
        return raw.list;
    } catch (e) {
        logCatch('bootConfig', e);
        return [];
    }
}

function saveCachedDailyPlaylist(list) {
    try {
        if (!Array.isArray(list) || !list.length) return;
        localStorage.setItem(DAILY_BOOT_CACHE_KEY, JSON.stringify({
            ts: Date.now(),
            list: list.slice(0, 120),
        }));
    } catch (e) { logCatch('bootConfig', e); }
}

function dedupeStartPlaylist(items) {
    const seen = new Set();
    const out = [];
    for (const item of items) {
        if (!item) continue;
        const keys = normalizeBootTrackKeys(item);
        if (keys.some((k) => seen.has(k))) continue;
        for (const k of keys) seen.add(k);
        out.push(item);
    }
    return out;
}

/** 将三平台合并队列按「近期播放指数降权 + 次数衰减 + 随机打散」重排，杜绝每次启动连播相同歌曲 */
function shuffleFreshStartPlaylist(items) {
    if (!Array.isArray(items) || items.length <= 2) return items || [];
    return rerankByFreshness(items);
}

function orderedStartQueueSources() {
    const enabled = (src) => {
        try { return !!(typeof selfhostEnabled === 'function' && selfhostEnabled(src)); }
        catch { return false; }
    };
    return [...START_QUEUE_SRC_ORDER].sort((a, b) => (enabled(b) ? 1 : 0) - (enabled(a) ? 1 : 0));
}

async function pickPlatformStartQueue() {
    const dRes = await Promise.all(
        orderedStartQueueSources().map(src => dayRecommend(src)
            .then(r => ({ src, r }))
            .catch(e => ({ src, r: { ok: false, err: (e && e.message) || 'fail' } })))
    );
    const daily = [];
    for (const { r } of dRes) {
        if (r && r.ok && Array.isArray(r.list) && r.list.length) {
            for (const s of r.list) daily.push(s);
        }
    }
    if (daily.length) {
        const playlist = shuffleFreshStartPlaylist(dedupeStartPlaylist(daily.map(s => ({
            url: null, title: s.name || '', artist: s.singer || '', cover: s.cover || '',
            source: s.source || '', id: s.id, mid: s.mid || '', hash: s.hash || '',
            key: (s.source || '') + '_' + (s.id || '')
        }))));
        saveCachedDailyPlaylist(playlist);
        const trackIndex = pickFreshStartTrackIndex(playlist);
        return { tag: 'daily', playlist, trackIndex };
    }
    /* 自建日推冷启动未就绪时，优先使用最近 36h 本地日推缓存，保持开屏仍为每日推荐 */
    const cachedDaily = shuffleFreshStartPlaylist(dedupeStartPlaylist(readCachedDailyPlaylist()));
    if (cachedDaily.length) {
        const trackIndex = pickFreshStartTrackIndex(cachedDaily);
        return { tag: 'daily', playlist: cachedDaily, trackIndex };
    }
    /* 未登录/无日推：热歌榜前 30 合并（同样应用 48h 时间戳去重与打散） */
    if (typeof Aria !== 'undefined' && typeof Aria.__fetchHotBoardQueue === 'function') {
        try {
            const hot = await Aria.__fetchHotBoardQueue(30);
            if (Array.isArray(hot) && hot.length) {
                const dedupedHot = shuffleFreshStartPlaylist(dedupeStartPlaylist(hot));
                const trackIndex = pickFreshStartTrackIndex(dedupedHot);
                return { tag: 'hot', playlist: dedupedHot, trackIndex };
            }
        } catch (e) { logWarn('bootConfig', '热歌榜开篇队列失败:', e); }
    }
    return null;
}

/* 预加载默认歌曲：在用户点击公告前就获取 URL、歌词、封面并加载音频，但不播放；
   首曲若取链失败则自动顺延最多 4 首新鲜候选，杜绝开屏空载/卡加载 */
async function tryPreloadFromQueue(list, startIdx, maxTries = 4) {
    if (!Array.isArray(list) || !list.length) return false;
    const tries = Math.min(maxTries, list.length);
    for (let attempt = 0; attempt < tries; attempt++) {
        const idx = (startIdx + attempt) % list.length;
        try {
            currentTrackIndex = idx;
            await loadPlaylistTrack(idx, true);
            if (preloadedSongReady === true || (audio && audio.currentSrc && !audio.error)) {
                return true;
            }
        } catch (e) {
            logWarn('bootConfig', `开屏预加载第 ${attempt + 1} 首失败，自动顺延下一首:`, e);
        }
        // 已由用户接管。区别于候选耗尽，调用方也不能回退到收藏或默认曲。
        if (playlist !== list || currentTrackIndex !== idx) return 'superseded';
    }
    return false;
}

async function preloadDefaultSong() {
            if (IS_WALLPAPER_MIRROR) return;
            if (initSongStarted) return;
            initSongStarted = true;
            preloadedSongReady = false;  /* 标记为加载中 */
            try {
                /* ★ 开篇歌单 = 平台内容（日推合并 → 热歌榜前30合并），空才走收藏/歌单/默认曲 */
                const startupQueue = playlist;
                const startupIndex = currentTrackIndex;
                const plat = await pickPlatformStartQueue();
                if (playlist !== startupQueue || currentTrackIndex !== startupIndex) return;
                if (plat && plat.playlist.length > 0) {
                    playlist = plat.playlist;
                    const ok = await tryPreloadFromQueue(playlist, plat.trackIndex, 4);
                    if (ok === 'superseded') return;
                    if (ok) {
                        logInfo('bootConfig', `开篇歌单：${plat.tag === 'daily' ? '三平台日推' : '各平台热歌榜'}（${plat.playlist.length} 首）`);
                        return;
                    }
                    logWarn('bootConfig', '开篇歌单前 4 首均不可播，回退本地收藏/默认曲');
                }
                const initialSel = pickInitialTrackSelection();
                if (!initialSel.isDefault && initialSel.playlist.length > 0) {
                    playlist = initialSel.playlist;
                    const ok = await tryPreloadFromQueue(playlist, initialSel.trackIndex, 3);
                    if (ok) return;
                }
                /* 无收藏/歌单或均失败，加载硬编码默认歌曲 */
                currentSource = DEFAULT_SONG.source;
                await loadOnlineSong(DEFAULT_SONG, false, false, true);  /* preloadOnly=true */
            } catch (e) {
                logError('bootConfig', '预加载失败:', e);
                preloadedSongReady = null;  /* 标记为失败 */
            }
        }

async function initDefaultSong() {
            if (IS_WALLPAPER_MIRROR) return;
            /* 如果预加载已启动，不再重复初始化 */
            if (initSongStarted) return;
            initSongStarted = true;
            /* ★ 开篇歌单 = 平台内容（日推合并 → 热歌榜前30合并），空才走收藏/歌单/默认曲 */
            const startupQueue = playlist;
            const startupIndex = currentTrackIndex;
            const plat = await pickPlatformStartQueue();
            if (playlist !== startupQueue || currentTrackIndex !== startupIndex) return;
            if (plat && plat.playlist.length > 0) {
                playlist = plat.playlist;
                for (let attempt = 0; attempt < Math.min(4, playlist.length); attempt++) {
                    const idx = (plat.trackIndex + attempt) % playlist.length;
                    currentTrackIndex = idx;
                    try {
                        await loadPlaylistTrack(idx);
                        if (audio && audio.currentSrc && !audio.error) {
                            logInfo('bootConfig', `开篇歌单：${plat.tag === 'daily' ? '三平台日推' : '各平台热歌榜'}（${plat.playlist.length} 首）`);
                            return;
                        }
                    } catch (e) {
                        logWarn('bootConfig', `开屏第 ${attempt + 1} 首加载失败，自动顺延:`, e);
                    }
                    if (playlist !== plat.playlist || currentTrackIndex !== idx) return;
                }
            }
            const initialSel = pickInitialTrackSelection();
            if (!initialSel.isDefault && initialSel.playlist.length > 0) {
                playlist = initialSel.playlist;
                currentTrackIndex = initialSel.trackIndex;
                await loadPlaylistTrack(initialSel.trackIndex);
                return;
            }
            /* 无收藏/歌单，播放硬编码默认歌曲 */
            currentSource = DEFAULT_SONG.source;
            await loadOnlineSong(DEFAULT_SONG);
        }

globalThis.previewEngineInstance = null;

/* 提前声明，避免 initSettingsPanel 内部访问时触发 TDZ */
async function bootApp() {
            let hadLocalSettings = false;
            let hadFirstFontInit = false;
            try {
                hadLocalSettings = Boolean(localStorage.getItem(SETTINGS_STORAGE_KEY));
                hadFirstFontInit = Boolean(localStorage.getItem('aria_first_font_init_done'));
            } catch (e) { logCatch('bootConfig', e); }
            if (hadLocalSettings) {
                try {
                    loadSettings();
                    hydrateCustomFontsFromCache();
                    applyInterfaceSettings();
                } catch (e) { logCatch('bootConfig', e); }
            }
            try {
                const loaded = await loadConfigFromBackend();
                if (loaded) {
                    loadSettings();
                }
            } catch(e) {
                logWarn('bootConfig', 'Backend config load fallback:', e);
            }
            /* ★ 首次启动识别：本地与后端均无已落盘设置且尚未做过首启字体探测时打标，
               供 215-multilang-fonts 在检测到字体拓展包（思源宋体-VF.ttf）时自动设为默认字体 */
            let hasPersistedSettings = hadLocalSettings;
            if (!hasPersistedSettings) {
                try { hasPersistedSettings = Boolean(localStorage.getItem(SETTINGS_STORAGE_KEY)); } catch (e) { logCatch('bootConfig', e); }
            }
            if (!hasPersistedSettings && !hadFirstFontInit && typeof Aria !== 'undefined') {
                Aria.__isFirstLaunch = true;
            }
            try { loadSettings(); } catch(e) { logError('bootConfig', 'loadSettings error:', e); }
            /* ★ 强刷即时水合已激活自定义字体，避免等空闲初始化前先以默认黑体闪现 */
            try { hydrateCustomFontsFromCache(); } catch (e) { logCatch('bootConfig', e); }
            /* ★ 音量跟随上次关闭时的状态：仅在启动尚未被用户改动时同步一次，
               绝不放进 applyAllSettings()（后者 2.5s 后会因字体注册重跑）。 */
            if (!globalThis.__ariaVolumeTouched) {
                try { volume = readSavedVolume(); } catch (e) { logCatch('bootConfig', e); }
            }
            /* 自动检测性能并应用配置（首次访问时；动态壁纸镜像窗不弹性能对话框） */
            autoDetectAndApplyPerformance(true).then(result => {
                if (result && result.auto) {
                    if (!IS_WALLPAPER_MIRROR) showPerformanceDialog(result);
                    /* 重新应用设置 */
                    applyAllSettings();
                }
            }).catch(e => logWarn('bootConfig', '自动性能检测跳过:', e));
            try { applyAllSettings(); } catch(e) { logError('bootConfig', 'applyAllSettings error:', e); }
            try { initPlayer(); } catch(e) { logError('bootConfig', 'initPlayer error:', e); }
            /* ★ 通知启动信标：核心配置与播放器布局已落地，桌面启动屏可以无缝切入主窗口 */
            if (typeof window !== 'undefined' && typeof window.__notifyAriaBootReady === 'function') {
                try { window.__notifyAriaBootReady(); } catch(e) { logCatch('bootConfig', e); }
            }
            /* ★ 开屏零掉帧：把重型设置面板 DOM 装配（13 个页签 + 全部控件）移出启动屏淡出帧，
               淡出完成（360ms）后空闲构建；若用户极早点击设置按钮则立即同步兜底。 */
            const ensureSettingsBooted = () => {
                try { initSettingsPanel(); } catch(e) { logError('bootConfig', 'initSettingsPanel error:', e); }
                try { initAboutLinks(); } catch(e) { logWarn('bootConfig', 'initAboutLinks 跳过:', e); }
            };
            const earlyOpenBtn = typeof document !== 'undefined' ? document.getElementById('openSettingsBtn') : null;
            if (earlyOpenBtn) {
                earlyOpenBtn.addEventListener('click', ensureSettingsBooted, { capture: true, once: true });
            }
            setTimeout(() => {
                if (typeof requestIdleCallback === 'function') {
                    requestIdleCallback(ensureSettingsBooted, { timeout: 900 });
                } else {
                    ensureSettingsBooted();
                }
            }, 360);
            /* ★ 性能（2026-09-20）：自定义字体同步（IndexedDB 全量 + /api/font/list 逐个
               fetch+FontFace 解析，仓库内置字体约 100MB）挪出启动关键路径——低端机冷启动
               少几十次大 buffer 解析卡顿；延迟到启动屏退场后再执行，避免淡出动画掉帧。 */
            const isFirstBootFontCheck = typeof Aria !== 'undefined' && !!Aria.__isFirstLaunch;
            const hasActiveCustomFont = (() => {
                try {
                    const intf = typeof appSettings !== 'undefined' && appSettings && appSettings.interface;
                    if (intf && (/^custom/i.test(intf.fontFamily || '') || (intf.advancedFonts && intf.advancedFonts.enabled) || (intf.desktopLyrics && /^custom/i.test(intf.desktopLyrics.fontFamily || '')))) {
                        return true;
                    }
                    const ms = typeof appSettings !== 'undefined' && appSettings && appSettings.modeSettings;
                    if (ms && Object.values(ms).some(m => m && /^custom/i.test(m.fontFamily || ''))) {
                        return true;
                    }
                } catch (e) { logCatch('bootConfig', e); }
                return false;
            })();
            const scheduleFontInit = (fn) => (isFirstBootFontCheck || hasActiveCustomFont)
                ? setTimeout(fn, 420)
                : ((typeof requestIdleCallback === 'function')
                    ? requestIdleCallback(fn, { timeout: 4000 })
                    : setTimeout(fn, 1500));
            try { scheduleFontInit(() => { try { initCustomFonts(); } catch(e) { logError('bootConfig', 'initCustomFonts error:', e); } }); } catch(e) { logError('bootConfig', 'initCustomFonts schedule error:', e); }
            /* ★ 动态壁纸镜像窗口（?wallpaper=1）只负责被动承接主窗口实时舞台镜像，
               不抢占签到/默认首曲/配置回写/欢迎遮罩，杜绝与主窗口争夺小组件与播放态 */
            if (IS_WALLPAPER_MIRROR) {
                const wpWelcome = typeof document !== 'undefined' ? document.getElementById('welcomeOverlay') : null;
                if (wpWelcome) {
                    try { wpWelcome.remove(); } catch (err) { logCatch('bootConfig', err); }
                }
                return;
            }
            /* 打开应用即自动签到酷狗 VIP（静默；启用+已登录+今日未签才触发） */
            try { autoKugouCheckinOnce(); } catch(e) { logWarn('bootConfig', '启动签到跳过:', e); }
            /* 右上角「自建服务」入口：更新未登录角标 */
            try { updateSelfHostBadge(); } catch(e) { logWarn('bootConfig', 'badge 跳过:', e); }
            /* 在用户阅读公告期间就开始预加载第一首歌（获取URL、歌词、封面，加载音频但不播放） */
            try { preloadDefaultSong(); } catch(e) { logError('bootConfig', 'preloadDefaultSong error:', e); }
            /* 启动时自动同步当前完整配置到本地 user_config.json */
            setTimeout(() => {
                if (typeof syncConfigToBackend === 'function') syncConfigToBackend();
            }, 1000);

            const welcomeOverlay = typeof document !== 'undefined' ? document.getElementById('welcomeOverlay') : null;
            const welcomeBtn = typeof document !== 'undefined' ? document.getElementById('welcomeBtn') : null;
            
            const handleWelcomeEnter = (e) => {
                if (e && e.stopPropagation) e.stopPropagation();
                if (welcomeOverlay) {
                    welcomeOverlay.classList.add('hidden');
                    setTimeout(() => {
                        try { welcomeOverlay.remove(); } catch (err) { logCatch('bootConfig', err); }
                    }, 400);
                }
                /* 用户手势已触发，安全激活 Web Audio Context 并播放音频 */
                if (typeof audioCtx !== 'undefined' && audioCtx && audioCtx.state === 'suspended') {
                    /* resume() 返回 Promise：桌面端自动调用时没有用户手势，
                       在策略未放开的环境会 reject —— 必须吞掉，否则是未处理拒绝。
                       （真被拦的话下面 audio.play() 也会 reject 并走 handleAudioPlayError。） */
                    try {
                        const r = audioCtx.resume();
                        if (r && typeof r.catch === 'function') r.catch((e) => logCatch('bootConfig', e));
                    } catch (e) { logCatch('bootConfig', e); }
                }
                if (preloadedSongReady === true) {
                    /* 预加载已就绪：直接播放，秒开 */
                    if (audio) {
                        audio.play().then(() => {
                            retryCount = 0;
                            applyVolumeOnSongChange();
                            /* AI 智能分析 + 高潮检测（立即触发，不改原行为；见 triggerPostLoadTasks） */
                            if (typeof triggerPostLoadTasks === 'function') triggerPostLoadTasks({ refill: false });
                        }).catch(err => {
                            handleAudioPlayError();
                            logError('bootConfig', '预加载后播放失败:', err);
                        });
                    }
                } else if (preloadedSongReady === false) {
                    /* 预加载仍在进行中：标记待播放，加载完成后自动播放 */
                    pendingPlayAfterPreload = true;
                } else {
                    /* 预加载未开始或失败：回退到正常初始化 */
                    initSongStarted = false;  /* 重置标志，允许 initDefaultSong 执行 */
                    initDefaultSong();
                }
            };

            /* ★ 2026-10-05：桌面壳不再需要这层手势闸门。
               欢迎页最初的唯一目的是"用一次用户手势解锁浏览器自动播放策略"，
               桌面端已在 tauri.conf.json 给主窗加了
               `--autoplay-policy=no-user-gesture-required`（WebView2 默认拦带声音的自动播放）。
               ★ 但不能只是把节点删掉：handleWelcomeEnter 里还挂着**首曲初始化与播放**
               （preloadedSongReady 的三分支：直接播 / 标记待播 / 回退 initDefaultSong），
               漏掉它桌面端启动后不会加载任何歌曲。所以在桌面端原地自调一次。
               （aria-desktop 由 index.html head 的内联脚本在首帧前打上；
                CSS 侧另有 `html.aria-desktop #welcomeOverlay{display:none}` 防首帧闪一下。） */
            const isDesktopShell = typeof document !== 'undefined'
                && document.documentElement.classList.contains('aria-desktop');
            if (isDesktopShell) {
                handleWelcomeEnter();
            } else {
                welcomeBtn?.addEventListener('click', handleWelcomeEnter);
                welcomeOverlay?.addEventListener('click', (e) => {
                    if (e.target === welcomeOverlay || e.target.closest('.welcome-card')) {
                        handleWelcomeEnter(e);
                    }
                });
            }
        }

if (typeof document !== 'undefined') {
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', bootApp);
            } else {
                bootApp();
            }
        }

/* ========== 设置系统 ========== */
/* ========== 硬件检测与性能优化 ========== */
/* 性能等级配置 */
/* PERFORMANCE_PROFILES 已提升至顶部 */
/* 检测硬件信息 */
/* ★ GPU 名称清洗（2026-09-22 用户反馈「不要显示别名」）：
   WebGL 原始 renderer 是 'ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 Ti Laptop D3D11)'
   这类包装串——取 ANGLE 括号内第二段（真实显卡名）、剥掉尾部图形 API 后缀与
   PCI 设备 ID，得到 'NVIDIA GeForce RTX 5070 Ti Laptop' 干净名。 */
function cleanGpuName(raw) {
    if (!raw) return null;
    let s = String(raw).trim();
    const angle = /^ANGLE\s*\((.+)\)\s*$/i.exec(s);
    if (angle) {
        const parts = angle[1].split(',').map(p => p.trim());
        s = (parts.length >= 2) ? parts[1] : parts[0];
    }
    /* 尾部图形 API 后缀（含 Direct3D12 vs_5_0 ps_5_0 shader profile 组合） */
    s = s.replace(/\s+(vs_\d+_\d+\s+ps_\d+_\d+)\s*/gi, ' ');
    s = s.replace(/\s*(D3D1[01]|Direct3D\s*\d+(\s+vs_\d+_\d+\s+ps_\d+_\d+)?|Vulkan(\.\d+)*|OpenGL(\.\d+)*|Metal(\.\d+)*)\s*$/i, '');
    /* PCI 设备 ID（0x + 4~12 位十六进制） */
    s = s.replace(/\s*\((0x)?[0-9a-fA-F]{4,12}\)\s*/g, ' ');
    s = s.replace(/\s{2,}/g, ' ').trim();
    return s || String(raw);
}

/**
 * 挂/摘「软件渲染（纯 CPU）」标记。
 *
 * 为什么单独成函数：modals.css 的 `.is-software-renderer *` 会全局关掉 backdrop-filter /
 * box-shadow / text-shadow，并给面板换实色底；JS 侧（预烘焙背景替代实时高斯、停止背景摇摆、
 * 词云降级）读的是 window.__isSoftwareRenderer。这套降级此前只在 detectHardware() 内部挂载，
 * 而「用户设过手动性能档」那条分支会在 detectHardware() 之前 return —— 于是纯 CPU 设备
 * 只要动过手动档就拿不到任何降级。标记与档位是两件事：档位听用户的，标记只看有没有 GPU。
 * @param {boolean} isSoftware
 */
function markSoftwareRenderer(isSoftware) {
    if (typeof document === 'undefined' || !document.documentElement) return;
    document.documentElement.classList.toggle('is-software-renderer', !!isSoftware);
    if (typeof window !== 'undefined') {
        if (isSoftware) window.__isSoftwareRenderer = true;
        else delete window.__isSoftwareRenderer;
    }
}

function classifyGpuHardware(rawGpu, hasWebgl2, maxTexSize) {
            const g = String(rawGpu || '').toLowerCase();
            if (!g) {
                return {
                    tier: hasWebgl2 ? 'medium' : 'low',
                    isSoftware: false,
                    isLowPower: !hasWebgl2,
                };
            }
            const softwareRe = /(swiftshader|llvmpipe|microsoft basic|basic render|software|vmware|virtualbox|vbox|qemu|parallels|svga|softpipe|gdi generic|warp\b|virtio|virgl|hyper-v|remotefx|red hat|qxl|bochs|vga compatible)/i;
            if (softwareRe.test(g)) {
                return { tier: 'software', isSoftware: true, isLowPower: true };
            }
            /* 现代高性能独显与旗舰核显/SoC（含 RTX 20~50、RX 5600~9000、Intel Arc、Apple M 系列、Radeon 680M~890M） */
            const highRe = /(rtx\s*[2345]\d{3}|rtx\s*(?:a\d{3,4}|pro|ada)|gtx\s*16\d{2}|gtx\s*10[678]\d|titan|quadro\s*rtx|radeon\s*rx\s*[56789]\d{3}|radeon\s*rx\s*vega|radeon\s*pro\s*w[67]|radeon(?:\(tm\))?\s*(?:680m|780m|880m|890m)|intel(?:\(r\))?\s*arc|apple\s*m[1-9]|apple\s*gpu)/i;
            if (highRe.test(g)) {
                return { tier: 'high', isSoftware: false, isLowPower: false };
            }
            /* 中端独显与主流核显（Iris Xe/Plus、GTX 1050/9xx、MX 350~570、RX 4xx/5xx、Vega 6~11、Radeon 660M/740M/760M） */
            const medRe = /(gtx\s*(?:1050|9\d{2})|geforce\s*mx[345]\d{2}|radeon\s*rx\s*[45]\d{2}|radeon(?:\(tm\))?\s*(?:660m|740m|760m)|vega\s*(?:[6789]|1[01])|iris(?:\(r\))?\s*(?:xe|plus|pro)|nvidia\s*geforce|amd\s*radeon)/i;
            const lowRe = /(uhd\s*graphics|hd\s*graphics|gma\b|geforce\s*(?:gt\s*[2-7]\d{2}|mx[12]\d{2})|radeon\s*r[2345]\b|radeon\s*hd\s*[4-8]\d{3}|vega\s*[23]\b|mali-g[35]\d|adreno\s*[345]\d{2})/i;
            if (lowRe.test(g) && !/(iris|arc|rtx|gtx|rx\s*[56789]|680m|780m|880m|890m)/i.test(g)) {
                return { tier: 'low', isSoftware: false, isLowPower: true };
            }
            if (medRe.test(g)) {
                return { tier: 'medium', isSoftware: false, isLowPower: false };
            }
            return {
                tier: (hasWebgl2 && maxTexSize >= 8192) ? 'medium' : 'low',
                isSoftware: false,
                isLowPower: !hasWebgl2,
            };
        }

async function detectHardware() {
            const screenW = (typeof window !== 'undefined' && window.screen && window.screen.width) || 1920;
            const screenH = (typeof window !== 'undefined' && window.screen && window.screen.height) || 1080;
            const hw = {
                memory: (typeof navigator !== 'undefined' && navigator.deviceMemory) || 8,
                memoryCapped: (typeof navigator !== 'undefined' && navigator.deviceMemory === 8),
                cpuCores: (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4,
                gpu: null,
                gpuRaw: '',
                gpuTier: 'unknown',
                isLowPower: false,
                isSoftwareRenderer: false,
                hasWebgl: false,
                hasWebgl2: false,
                maxTextureSize: 0,
                screenWidth: screenW,
                screenHeight: screenH,
                screenResolution: screenW * screenH,
                pixelRatio: (typeof window !== 'undefined' && window.devicePixelRatio) || 1
            };

            /* GPU 检测：优先 WebGL2 探测真实显卡能力，并在探测后立即 loseContext 避免残留上下文 */
            let probeGl = null;
            try {
                const canvas = document.createElement('canvas');
                canvas.width = 2;
                canvas.height = 2;
                probeGl = canvas.getContext('webgl2', { powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false });
                if (probeGl) {
                    hw.hasWebgl2 = true;
                    hw.hasWebgl = true;
                } else {
                    probeGl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
                    hw.hasWebgl = !!probeGl;
                }
                if (probeGl) {
                    try { hw.maxTextureSize = Number(probeGl.getParameter(probeGl.MAX_TEXTURE_SIZE)) || 0; } catch (_m) { /* ignore */ }
                    const debugInfo = probeGl.getExtension('WEBGL_debug_renderer_info');
                    if (debugInfo) {
                        const rawGpu = probeGl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL);
                        hw.gpuRaw = String(rawGpu || '');
                        hw.gpu = cleanGpuName(rawGpu) || hw.gpuRaw;
                    } else {
                        const rendererStr = probeGl.getParameter(probeGl.RENDERER);
                        hw.gpuRaw = String(rendererStr || '');
                        hw.gpu = cleanGpuName(rendererStr) || hw.gpuRaw;
                    }
                    const cls = classifyGpuHardware(hw.gpuRaw, hw.hasWebgl2, hw.maxTextureSize);
                    hw.gpuTier = cls.tier;
                    hw.isSoftwareRenderer = cls.isSoftware;
                    hw.isLowPower = cls.isLowPower;
                }
            } catch (e) {
                logWarn('bootConfig', 'GPU 检测失败:', e);
            } finally {
                if (probeGl) {
                    try {
                        const loseExt = probeGl.getExtension('WEBGL_lose_context');
                        if (loseExt) loseExt.loseContext();
                    } catch (_l) { /* ignore */ }
                }
            }
            /* ★ 无 WebGL / 纯软件渲染 → 视为无 GPU 设备，强制拉低档位 */
            hw.isSoftwareRenderer = hw.isSoftwareRenderer || !hw.hasWebgl;
            if (!hw.hasWebgl) {
                hw.isLowPower = true;
                hw.gpuTier = 'software';
            }

            /* 百分制加权评分（GPU 55 + CPU 20 + RAM 15 + WebGL2/纹理 10），不再误伤 2K/4K 高分屏高配机 */
            let score = 0;
            score += hw.gpuTier === 'high' ? 55
                : hw.gpuTier === 'medium' ? 38
                : hw.gpuTier === 'unknown' ? (hw.hasWebgl2 ? 38 : 22)
                : hw.gpuTier === 'low' ? 18 : 0;
            score += hw.cpuCores >= 12 ? 20 : hw.cpuCores >= 8 ? 17 : hw.cpuCores >= 6 ? 14 : hw.cpuCores >= 4 ? 10 : 5;
            score += hw.memory >= 8 ? 15 : hw.memory >= 4 ? 10 : 5;
            score += (hw.hasWebgl2 && hw.maxTextureSize >= 8192) ? 10 : hw.hasWebgl2 ? 7 : hw.hasWebgl ? 4 : 0;

            /* ★ 无 GPU（WebGL 缺失或软件渲染）：所有视觉模式全靠 CPU 合成，强制不高于 low */
            if (hw.isSoftwareRenderer) {
                score = Math.min(score, 28);
            }
            markSoftwareRenderer(hw.isSoftwareRenderer);

            hw.performanceScore = Math.max(0, Math.min(100, Math.round(score)));
            hw.scoreScale = 100;
            hw.recommendedProfile = hw.isSoftwareRenderer
                ? (hw.cpuCores >= 6 && hw.memory >= 8 ? 'low' : 'minimal')
                : (hw.performanceScore >= 72 ? 'high' : hw.performanceScore >= 48 ? 'medium' : hw.performanceScore >= 26 ? 'low' : 'minimal');

            if (typeof window !== 'undefined') {
                window.__ariaLastHardware = hw;
            }
            return hw;
        }

/* 快速性能测试（真实 DOM 合成提交帧率采样，非空 rAF 回调） */
async function runPerformanceTest() {
            return new Promise((resolve) => {
                let probeEl = null;
                try {
                    if (typeof document !== 'undefined' && document.body) {
                        probeEl = document.createElement('div');
                        probeEl.setAttribute('aria-hidden', 'true');
                        probeEl.style.cssText = 'position:fixed;left:0;top:0;width:48px;height:20px;opacity:0.01;pointer-events:none;z-index:-1;contain:strict;will-change:transform;background:#fff;';
                        document.body.appendChild(probeEl);
                    }
                } catch { /* ignore */ }
                const startTime = performance.now();
                let lastTs = startTime;
                const dts = [];
                let frames = 0;
                const testDuration = 450;

                function testFrame(ts) {
                    const now = (typeof ts === 'number' && ts > 0) ? ts : performance.now();
                    if (frames > 0) {
                        const dt = now - lastTs;
                        if (dt > 0.2 && dt < 1000) dts.push(dt);
                    }
                    lastTs = now;
                    frames++;
                    if (probeEl) {
                        probeEl.style.transform = `translate3d(${(frames & 15) * 2}px, 0, 0)`;
                    }
                    const elapsed = now - startTime;
                    if (elapsed < testDuration) {
                        requestAnimationFrame(testFrame);
                    } else {
                        if (probeEl) { try { probeEl.remove(); } catch { /* ignore */ } }
                        const avgFps = (frames / Math.max(1, elapsed)) * 1000;
                        if (dts.length >= 4) {
                            dts.sort((a, b) => a - b);
                            const p90 = dts[Math.min(dts.length - 1, Math.floor(dts.length * 0.9))];
                            const p90Fps = 1000 / Math.max(1, p90);
                            /* 若存在严重卡帧（p90 远慢于均值），以保守值反映真实流畅度 */
                            resolve(Math.min(avgFps, p90Fps * 1.15));
                        } else {
                            resolve(avgFps);
                        }
                    }
                }
                requestAnimationFrame(testFrame);
            });
        }

/* ★ 渲染压力测试：真实在屏合成层 + 2D 渐变微压测，准确暴露纯 CPU 光栅化与弱集显 */
async function runRenderStressTest() {
            return new Promise((resolve) => {
                if (typeof document === 'undefined') return resolve(60);
                const canvas = document.createElement('canvas');
                canvas.width = 480;
                canvas.height = 270;
                canvas.setAttribute('aria-hidden', 'true');
                /* 挂载到文档并设极低透明度，强制触发真实 Viz 合成器纹理上传与栅格提交 */
                canvas.style.cssText = 'position:fixed;left:0;top:0;width:240px;height:135px;opacity:0.01;pointer-events:none;z-index:-1;contain:strict;';
                const ctx = canvas.getContext('2d');
                if (!ctx) return resolve(60);
                let mounted = false;
                try {
                    if (document.body) {
                        document.body.appendChild(canvas);
                        mounted = true;
                    }
                } catch { /* ignore */ }

                const startTime = performance.now();
                let frames = 0;
                let totalDrawMs = 0;
                const testDuration = 360;

                function frame() {
                    const t0 = performance.now();
                    ctx.clearRect(0, 0, 480, 270);
                    for (let i = 0; i < 28; i++) {
                        const x = 60 + Math.sin(frames * 0.08 + i) * 180 + 180;
                        const y = 40 + Math.cos(frames * 0.06 + i * 0.7) * 90 + 95;
                        const g = ctx.createRadialGradient(x, y, 2, x, y, 42);
                        g.addColorStop(0, 'rgba(180,210,255,0.45)');
                        g.addColorStop(1, 'rgba(0,0,0,0)');
                        ctx.fillStyle = g;
                        ctx.fillRect(x - 42, y - 42, 84, 84);
                    }
                    totalDrawMs += (performance.now() - t0);
                    frames++;
                    const elapsed = performance.now() - startTime;
                    if (elapsed < testDuration) {
                        requestAnimationFrame(frame);
                    } else {
                        if (mounted) { try { canvas.remove(); } catch { /* ignore */ } }
                        canvas.width = 0;
                        canvas.height = 0;
                        const avgDraw = totalDrawMs / Math.max(1, frames);
                        const rafFps = (frames / Math.max(1, elapsed)) * 1000;
                        /* 合并实际帧率与每帧绘制预算（高刷高配机 avgDraw < 2ms，软件光栅化常 > 16ms） */
                        const drawCappedFps = avgDraw > 0.2 ? Math.min(240, 1000 / avgDraw) : 240;
                        resolve(Math.min(rafFps, drawCappedFps));
                    }
                }
                requestAnimationFrame(frame);
            });
        }

/* ========== 实时调试浮窗（设置 -> 性能 -> 调试模式；关闭时零 rAF 与零 DOM 开销） ========== */
let _debugHudEl = null;
let _debugHudRaf = 0;
let _debugHudEnabled = false;
let _debugHudLastTs = 0;
let _debugHudLastPaintTs = 0;
const _debugHudFrameMs = new Float32Array(120);
let _debugHudIdx = 0;
let _debugHudCount = 0;
/** @type {Array<{ valEl: HTMLElement, lastV: string, lastColor: string }> | null} */
let _debugHudRows = null;
const _DEBUG_HUD_KEYS = ['ARIA DEBUG', 'Lyrics', 'Frame', 'JS Heap', 'GPU', 'CPU / RAM', 'Display', 'Stage'];

function _ensureDebugHudEl() {
            if (_debugHudEl && _debugHudEl.isConnected) return _debugHudEl;
            if (typeof document === 'undefined' || !document.body) return null;
            const el = document.createElement('div');
            el.id = 'ariaPerfDebugHud';
            el.setAttribute('aria-live', 'off');
            el.style.cssText = [
                'position:fixed',
                'top:122px',
                'right:16px',
                'z-index:2147483000',
                'min-width:252px',
                'max-width:340px',
                'padding:10px 12px',
                'border-radius:14px',
                'background:rgba(16,20,28,0.88)',
                'border:1px solid rgba(255,255,255,0.16)',
                'box-shadow:0 10px 30px rgba(0,0,0,0.42)',
                'color:#e8eef8',
                'font-family:ui-monospace,SFMono-Regular,Consolas,Menlo,monospace',
                'font-size:11.5px',
                'line-height:1.48',
                'pointer-events:auto',
                'user-select:none',
                'cursor:grab',
                'contain:layout style paint',
            ].join(';');
            /* 预建 8 行固定 DOM 节点：后续每 250ms 仅差量改 textContent，零节点创建/销毁与 GC 尖刺 */
            const rows = [];
            for (let i = 0; i < _DEBUG_HUD_KEYS.length; i++) {
                const div = document.createElement('div');
                div.style.cssText = 'display:flex;justify-content:space-between;gap:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
                const sK = document.createElement('span');
                sK.style.color = 'rgba(200,212,235,0.62)';
                sK.textContent = _DEBUG_HUD_KEYS[i];
                const sV = document.createElement('span');
                sV.style.cssText = `overflow:hidden;text-overflow:ellipsis;text-align:right;${i === 0 ? 'font-weight:700;' : ''}`;
                div.appendChild(sK);
                div.appendChild(sV);
                el.appendChild(div);
                rows.push({ valEl: sV, lastV: '', lastColor: '' });
            }
            _debugHudRows = rows;
            /* 允许拖动浮窗到任意角落 */
            let drag = null;
            el.addEventListener('pointerdown', (ev) => {
                if (ev.button !== 0) return;
                const r = el.getBoundingClientRect();
                drag = { ox: ev.clientX - r.left, oy: ev.clientY - r.top };
                el.style.cursor = 'grabbing';
                try { el.setPointerCapture(ev.pointerId); } catch (_e) { /* ignore */ }
            });
            el.addEventListener('pointermove', (ev) => {
                if (!drag) return;
                const x = Math.max(8, Math.min(window.innerWidth - el.offsetWidth - 8, ev.clientX - drag.ox));
                const y = Math.max(8, Math.min(window.innerHeight - el.offsetHeight - 8, ev.clientY - drag.oy));
                el.style.left = `${Math.round(x)}px`;
                el.style.top = `${Math.round(y)}px`;
                el.style.right = 'auto';
            });
            const stopDrag = () => { drag = null; el.style.cursor = 'grab'; };
            el.addEventListener('pointerup', stopDrag);
            el.addEventListener('pointercancel', stopDrag);
            document.body.appendChild(el);
            _debugHudEl = el;
            return el;
        }

function _paintDebugHud(nowTs) {
            if (!_debugHudEl || _debugHudCount < 2) return;
            const n = Math.min(_debugHudCount, _debugHudFrameMs.length);
            const sorted = [];
            let sum = 0;
            let maxMs = 0;
            for (let i = 0; i < n; i++) {
                const v = _debugHudFrameMs[i];
                if (v > 0 && v < 1000) {
                    sorted.push(v);
                    sum += v;
                    if (v > maxMs) maxMs = v;
                }
            }
            if (!sorted.length) return;
            sorted.sort((a, b) => a - b);
            const avgMs = sum / sorted.length;
            const fps = 1000 / Math.max(0.5, avgMs);
            const p99Ms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))];
            const low1Fps = 1000 / Math.max(0.5, p99Ms);

            const savedPerf = getPerformanceSettings();
            const hw = (typeof window !== 'undefined' && window.__ariaLastHardware) || (savedPerf && savedPerf.hardware) || null;
            const profile = (savedPerf && savedPerf.profile) || 'medium';
            const gpuName = hw ? (cleanGpuName(hw.gpu) || hw.gpu || 'Unknown') : 'Detecting...';
            const gpuTier = hw ? (hw.gpuTier || '?') : '?';
            const glTag = hw ? (hw.hasWebgl2 ? 'WebGL2' : (hw.hasWebgl ? 'WebGL1' : 'NoGL')) : '--';
            const cores = (hw && hw.cpuCores) || (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || '?';
            const memGb = (hw && hw.memory) || (typeof navigator !== 'undefined' && navigator.deviceMemory) || '?';
            const scoreStr = hw && hw.performanceScore !== undefined ? `${hw.performanceScore}/${hw.scoreScale || 100}` : '--';
            const modeStr = (typeof currentViewMode === 'string' && currentViewMode) || 'cover';
            const modAttr = (typeof document !== 'undefined' && document.documentElement)
                ? (document.documentElement.getAttribute('data-aria-mod-engine') || document.documentElement.getAttribute('data-aria-mod-layout') || 'native')
                : 'native';
            let heapStr = 'N/A';
            try {
                const pm = /** @type {any} */ (performance).memory;
                if (pm && pm.usedJSHeapSize) {
                    heapStr = `${(pm.usedJSHeapSize / 1048576).toFixed(1)} / ${(pm.jsHeapSizeLimit / 1048576).toFixed(0)} MB`;
                }
            } catch (_m) { /* ignore */ }
            const fpsColor = fps >= 110 ? '#4ade80' : fps >= 55 ? '#facc15' : '#f87171';
            const vw = typeof window !== 'undefined' ? window.innerWidth : 0;
            const vh = typeof window !== 'undefined' ? window.innerHeight : 0;
            const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1).toFixed(2) : '1.00';

            /* ★ 歌词区真实提交帧率 + 主循环帧率 + 声卡时钟频率（直观暴露空 rAF 与歌词区不一致） */
            const lrcLoop = getProbeStats('lyricsLoop');
            const lrcMetrics = (typeof window !== 'undefined' && window.Aria && window.Aria.__lyricsPerfMetrics) || null;
            const bgTier = typeof backgroundThrottleTier === 'function' ? backgroundThrottleTier() : '';
            const audPlaying = Boolean(audio && !audio.paused && isPlaying);
            let lrcLineVal = 'paused';
            let lrcColor = '';
            if (audPlaying) {
                const loopFps = (lrcLoop && lrcLoop.running && lrcLoop.fps > 0) ? lrcLoop.fps : 0;
                const paintFresh = lrcMetrics && lrcMetrics.lastPaintTs && (nowTs - lrcMetrics.lastPaintTs) < 2000;
                const paintFps = paintFresh ? (lrcMetrics.paintFps || 0) : 0;
                const clkHz = (lrcMetrics && lrcMetrics.audioTickHz > 0) ? `${lrcMetrics.audioTickHz.toFixed(0)}Hz` : '--';
                const tierTag = bgTier ? ` [${bgTier.toUpperCase()}]` : '';
                lrcLineVal = `loop ${loopFps.toFixed(0)} · paint ${paintFps.toFixed(0)} fps · clk ${clkHz}${tierTag}`;
                lrcColor = (paintFps > 0 && paintFps < 15) ? '#f87171' : (loopFps >= 45 ? '#4ade80' : '#facc15');
            } else if (bgTier) {
                lrcLineVal = `paused [${bgTier.toUpperCase()}]`;
            }

            const vals = [
                { v: `${fps.toFixed(0)} FPS  |  1% Low ${low1Fps.toFixed(0)}`, color: fpsColor },
                { v: lrcLineVal, color: lrcColor },
                { v: `avg ${avgMs.toFixed(2)}ms · p99 ${p99Ms.toFixed(1)}ms · max ${maxMs.toFixed(1)}ms`, color: '' },
                { v: heapStr, color: '' },
                { v: `${gpuName} (${gpuTier} · ${glTag})`, color: '' },
                { v: `${cores} cores · >=${memGb} GB · Score ${scoreStr}`, color: '' },
                { v: `${vw}×${vh} @${dpr}x · Tier ${profile}`, color: '' },
                { v: `${modeStr} · Engine ${modAttr}`, color: '' },
            ];
            if (_debugHudRows) {
                for (let i = 0; i < vals.length && i < _debugHudRows.length; i++) {
                    const slot = _debugHudRows[i];
                    const item = vals[i];
                    if (slot.lastV !== item.v) {
                        slot.lastV = item.v;
                        const node = slot.valEl.firstChild;
                        if (node?.nodeType === 3 && !node.nextSibling) node.nodeValue = item.v;
                        else slot.valEl.textContent = item.v;
                    }
                    if (slot.lastColor !== item.color) {
                        slot.lastColor = item.color;
                        slot.valEl.style.color = item.color;
                    }
                }
            }
            _debugHudLastPaintTs = nowTs;
        }

let _debugHudBgTimer = 0;

function _debugHudTick(ts) {
            if (!_debugHudEnabled) { _debugHudRaf = 0; return; }
            if (typeof document !== 'undefined' && (document.hidden || (document.documentElement && document.documentElement.classList.contains('is-window-hidden')))) {
                _debugHudRaf = 0;
                _debugHudLastTs = 0;
                if (!_debugHudBgTimer) {
                    _debugHudBgTimer = setTimeout(() => {
                        _debugHudBgTimer = 0;
                        if (_debugHudEnabled && typeof requestAnimationFrame === 'function') {
                            _debugHudRaf = requestAnimationFrame(_debugHudTick);
                        }
                    }, 500);
                }
                return;
            }
            if (_debugHudLastTs > 0) {
                const dt = ts - _debugHudLastTs;
                if (dt > 0.2 && dt < 1000) {
                    _debugHudFrameMs[_debugHudIdx] = dt;
                    _debugHudIdx = (_debugHudIdx + 1) % _debugHudFrameMs.length;
                    if (_debugHudCount < _debugHudFrameMs.length) _debugHudCount++;
                }
            }
            _debugHudLastTs = ts;
            if (ts - _debugHudLastPaintTs >= 250) {
                _paintDebugHud(ts);
            }
            _debugHudRaf = requestAnimationFrame(_debugHudTick);
        }

function setPerfDebugHud(enabled) {
            const on = Boolean(enabled);
            _debugHudEnabled = on;
            if (!on) {
                if (_debugHudRaf) { cancelAnimationFrame(_debugHudRaf); _debugHudRaf = 0; }
                if (_debugHudBgTimer) { clearTimeout(_debugHudBgTimer); _debugHudBgTimer = 0; }
                _debugHudLastTs = 0;
                _debugHudIdx = 0;
                _debugHudCount = 0;
                if (_debugHudEl) { _debugHudEl.remove(); _debugHudEl = null; }
                _debugHudRows = null;
                return;
            }
            _ensureDebugHudEl();
            if (!(typeof window !== 'undefined' && window.__ariaLastHardware)) {
                detectHardware().catch((e) => logCatch('bootConfig', e));
            }
            _debugHudLastTs = 0;
            _debugHudLastPaintTs = 0;
            if (!_debugHudRaf && typeof requestAnimationFrame === 'function') {
                _debugHudRaf = requestAnimationFrame(_debugHudTick);
            }
        }

if (typeof window !== 'undefined' && window) {
            Aria.__setPerfDebugHud = setPerfDebugHud;
        }

/* 获取保存的性能配置（内存缓存，避免 HUD / 热路径每 250ms 同步 JSON.parse localStorage） */
let _perfSettingsCacheLoaded = false;
let _perfSettingsCache = null;

function getPerformanceSettings() {
            if (_perfSettingsCacheLoaded) return _perfSettingsCache;
            _perfSettingsCacheLoaded = true;
            try {
                const raw = localStorage.getItem(PERF_STORAGE_KEY);
                _perfSettingsCache = raw ? JSON.parse(raw) : null;
                return _perfSettingsCache;
            } catch (e) { logCatch('bootConfig', e); }
            _perfSettingsCache = null;
            return null;
        }

/* 保存性能配置（含可选后端落盘：手动确认/切档后立即同步 user_config.json，避免刷新时被旧文件回滚成未配置） */
function savePerformanceSettings(settings, opts = {}) {
            _perfSettingsCacheLoaded = true;
            _perfSettingsCache = settings || null;
            try {
                localStorage.setItem(PERF_STORAGE_KEY, JSON.stringify(settings));
                const shouldSync = opts.sync !== undefined ? Boolean(opts.sync) : Boolean(settings && settings.manuallyConfigured);
                if (shouldSync) {
                    if (opts.immediate) {
                        if (_configSaveDebounceTimer) {
                            clearTimeout(_configSaveDebounceTimer);
                            _configSaveDebounceTimer = null;
                        }
                        syncConfigToBackend();
                    } else {
                        debouncedSaveConfigToBackend();
                    }
                }
            } catch (e) { logCatch('bootConfig', e); }
        }

/* ========== 「视觉开销」手动覆盖（设置面板微调项，在所选档位 vfx 矩阵上叠加） ========== */
const PERF_VFX_KEY = 'perf_vfx_overrides_v1';

/* 手调表的原样读写（不含滑杆推导值）——写入侧必须用它，见 setVfxOverride */
function getManualVfxOverrides() {
            try {
                const raw = localStorage.getItem(PERF_VFX_KEY);
                if (raw) return JSON.parse(raw) || {};
            } catch (e) { logCatch('bootConfig', e); }
            return {};
        }

function getVfxOverrides() {
            /* ★ 「动效强度」滑杆（todos #6）在这里叠加，而不是写进 perf_vfx_overrides_v1：
               滑杆在下、手动微调在上。反过来（滑杆覆盖手调）会让用户拖一次滑杆就
               无声丢掉他调过的 4 个特效开关——那是数据丢失，不是「重置」。
               未设定时 vfxFromIntensity 返回 {}，等于今天的行为（跟随档位）。 */
            const fromSlider = vfxFromIntensity(((globalThis.appSettings || {}).interface || {}).vfxIntensity);
            return Object.assign({}, fromSlider, getManualVfxOverrides());
        }

function setVfxOverride(key, value) {
            /* ★ 基底必须是**原样手调表**，不能是 getVfxOverrides() 的合并视图：
               后者含滑杆推导出的 10 个键，拿它当基底写盘 = 每点一次单项开关就把滑杆
               当时的值冻结进手调表，从此这些键永远「手动优先」于滑杆——滑杆直接失效。
               （E2E 实测到过一次：stored 里出现完整 10 键。） */
            const cur = getManualVfxOverrides();
            cur[key] = value;
            try {
                localStorage.setItem(PERF_VFX_KEY, JSON.stringify(cur));
            } catch (e) { logCatch('bootConfig', e); }
            return cur;
        }

/* 重建/读取当前生效的视觉效果矩阵（档位 vfx + 用户手动覆盖），供引擎与全局读取 */
function getPerfVfx() {
            const saved = getPerformanceSettings();
            const prof = (saved && saved.profile && PERFORMANCE_PROFILES[saved.profile]) || null;
            return Object.assign({}, prof ? prof.vfx || {} : {}, getVfxOverrides());
        }

if (typeof window !== 'undefined' && window) {
            window.getPerfVfx = getPerfVfx;
        }

/* ★ OOBE 首启性能档即时生效口子（000-tooltip 引导调用；balanced→medium 档位映射） */
if (typeof window !== 'undefined' && window) {
            Aria.__applyPerfTier = (tier) => {
                const map = { low: 'low', balanced: 'medium', high: 'high', minimal: 'minimal' };
                const key = map[tier] || tier;
                if (!key || !PERFORMANCE_PROFILES[key]) return;
                try {
                    applyPerformanceProfile(key, true);
                    const prev = getPerformanceSettings() || {};
                    savePerformanceSettings({
                        ...prev,
                        profile: key,
                        manuallyConfigured: true,
                        configuredAt: Date.now()
                    }, { immediate: true });
                } catch (e) { logCatch('bootConfig', e); }
            };
        }

/* 应用性能配置到系统与所有视觉模式 */
function applyPerformanceProfile(profileName, applyToSettings = true) {
            let profile = PERFORMANCE_PROFILES[profileName];
            if (!profile) return;

            /* ★ 用户「视觉开销」手动覆盖：在档位 vfx 矩阵上叠加后再分发（不污染共享配置对象） */
            const overrides = getVfxOverrides();
            if (overrides && Object.keys(overrides).length) {
                profile = Object.assign({}, profile, { vfx: Object.assign({}, profile.vfx || {}, overrides) });
            }

            if (applyToSettings) {
                /* 应用到背景设置 */
                Object.assign(appSettings.background, profile.background);
                /* 应用到歌词设置 */
                Object.assign(appSettings.lyrics, profile.lyrics);
                /* 应用到界面设置 */
                Object.assign(appSettings.interface, profile.interface);

                /* 更新全局动画配置 */
                if (profile.animation) {
                    window.BG_CROSSFADE_DURATION = profile.animation.crossfadeDuration;
                }

                /* 动态向 body 注入性能等级 class 便于 CSS 降级渲染压力 */
                if (typeof document !== 'undefined' && document.body) {
                    document.body.classList.remove('perf-high', 'perf-medium', 'perf-low', 'perf-minimal');
                    document.body.classList.add(`perf-${profileName}`);
                }

                /* 分发模式特定性能参数给全量视觉管理器 (FlyIn, WordCloud, Floating, PV) */
                if (typeof window !== 'undefined') {
                    Aria.__lastPerfProfile = profile;
                }
                if (typeof mainVisManager !== 'undefined' && mainVisManager) {
                    if (typeof mainVisManager.applyPerformanceProfile === 'function') {
                        mainVisManager.applyPerformanceProfile(profile);
                    }
                }
                if (typeof pvEngineInstance !== 'undefined' && pvEngineInstance) {
                    if (typeof pvEngineInstance.setPerformanceConfig === 'function') {
                        pvEngineInstance.setPerformanceConfig({ pv: profile.pv, vfx: profile.vfx });
                    }
                }
                /* ★ 流光隧道引擎（懒加载，创建晚于配置下发 → 220-shortcuts-viewmode 创建后再次消费） */
                if (typeof tunnelEngineInstance !== 'undefined' && tunnelEngineInstance) {
                    if (typeof tunnelEngineInstance.setPerfConfig === 'function') {
                        tunnelEngineInstance.setPerfConfig(profile);
                    }
                }
                /* ★ 词云相机跟焦节流 */
                if (typeof wordcloudApplyPerf === 'function') {
                    try { wordcloudApplyPerf(profile); } catch(e) { logWarn('bootConfig', '词云性能配置失败:', e); }
                }

                /* 内存清理与缓存修剪策略 */
                if (profile.memory) {
                    const maxCache = profile.memory.maxProbeCache || 30;
                    if (typeof lyricSourceProbeCache !== 'undefined' && lyricSourceProbeCache.size > maxCache) {
                        const keysToDelete = Array.from(lyricSourceProbeCache.keys()).slice(0, lyricSourceProbeCache.size - maxCache);
                        keysToDelete.forEach(k => lyricSourceProbeCache.delete(k));
                    }
                }

                saveSettings();
            }

            return profile;
        }

/* ★ 60fps 自适应帧率护航器：仅在自动档 + 前台播放时低频抽样（每 12 秒采 1 秒窗口），
   若连续两次真实帧率 < 46fps，自动平滑降一档（high→medium→low），确保中低配/虚拟机稳住 60fps */
let _fpsGuardTimer = 0;
let _fpsGuardLowStreak = 0;
function startAdaptiveFpsGuard(initialTier) {
            if (typeof window === 'undefined' || typeof requestAnimationFrame !== 'function') return;
            if (_fpsGuardTimer) { clearInterval(_fpsGuardTimer); _fpsGuardTimer = 0; }
            let curTier = initialTier;
            if (curTier !== 'high' && curTier !== 'medium') return;
            _fpsGuardLowStreak = 0;
            _fpsGuardTimer = setInterval(() => {
                try {
                    if (document.hidden) return;
                    const saved = getPerformanceSettings();
                    if (saved && saved.manuallyConfigured) { clearInterval(_fpsGuardTimer); _fpsGuardTimer = 0; return; }
                    if (curTier !== 'high' && curTier !== 'medium') { clearInterval(_fpsGuardTimer); _fpsGuardTimer = 0; return; }
                    const aud = globalThis.audio || document.getElementById('audioPlayer');
                    if (!aud || aud.paused) return;

                    let frames = 0;
                    const t0 = performance.now();
                    const sample = () => {
                        frames++;
                        const dt = performance.now() - t0;
                        if (dt < 900) {
                            requestAnimationFrame(sample);
                            return;
                        }
                        const fps = (frames / Math.max(1, dt)) * 1000;
                        if (fps < 46) {
                            _fpsGuardLowStreak++;
                            if (_fpsGuardLowStreak >= 2) {
                                _fpsGuardLowStreak = 0;
                                const nextTier = curTier === 'high' ? 'medium' : 'low';
                                curTier = nextTier;
                                applyPerformanceProfile(nextTier, true);
                                savePerformanceSettings({ ...(saved || {}), profile: nextTier, autoDowngraded: true });
                                logInfo('bootConfig', `60fps 护航：实测 ${fps.toFixed(1)}fps，已自动平滑切至 ${nextTier} 档`);
                            }
                        } else {
                            _fpsGuardLowStreak = 0;
                        }
                    };
                    requestAnimationFrame(sample);
                } catch (e) { logCatch('bootConfig', e); }
            }, 12000);
        }

/* 自动检测并应用配置 */
async function autoDetectAndApplyPerformance(skipIfSaved = true) {
            /* 检查是否已有保存的手动配置 */
            const saved = getPerformanceSettings();
            if (skipIfSaved && saved && saved.manuallyConfigured) {
                logInfo('bootConfig', '使用已保存的手动性能配置:', saved.profile);
                applyPerformanceProfile(saved.profile);
                /* ★ 手动档也要嗅一次硬件：不为改档位，只为挂上 is-software-renderer 标记。
                   此前这条分支直接 return，跳过了 detectHardware()，导致纯 CPU 设备（虚拟机/
                   无独显）一旦设过手动档，全局 backdrop-filter 禁用、实色面板保底、预烘焙背景、
                   停止背景摇摆整套降级全部失效。放在套用档位之后，避免等 WebGL 而推迟档位生效。 */
                try {
                    await detectHardware();
                } catch (e) {
                    logCatch('bootConfig', e);
                }
                return { profile: saved.profile, hardware: saved.hardware, auto: false };
            }

            /* 检测硬件 */
            const hw = await detectHardware();
            logInfo('bootConfig', '硬件检测结果:', hw);

            /* ★ 软件渲染/无 WebGL 设备已知无独立 GPU 加速：直接采纳硬件档（low/minimal）并跳过
               48 卡全屏 backdrop-blur 压测，避免在 CPU 光栅化设备上制造 1~4.5 秒冷启动卡死 */
            if (hw.isSoftwareRenderer) {
                const rp = hw.recommendedProfile;
                logInfo('bootConfig', '检测到软件渲染/无独立 GPU，跳过合成压测并直用档位:', rp);
                applyPerformanceProfile(rp);
                savePerformanceSettings({ profile: rp, hardware: hw, testFps: 0, stressFps: 0, effectiveFps: 0, detectedAt: Date.now(), manuallyConfigured: false });
                return { profile: rp, hardware: hw, testFps: 0, stressFps: 0, effectiveFps: 0, auto: true };
            }

            /* 冷启动等待主线程安定（欢迎页/字体/首曲预加载会明显压低 FPS，易造成假阴性），
           再进行双测：基础 rAF + 全样式合成压力短测（覆盖词云/飞入/PV/浮空/隧道
           共用的模糊+阴影+transform 开销场景） */
            await new Promise(r => setTimeout(r, 600));

            /* 页面在后台/离屏时 rAF 会被浏览器节流到约 0~1 FPS，实测无意义 → 直接信任硬件档 */
            if (typeof document !== 'undefined' && document.hidden) {
                logWarn('bootConfig', '检测时页面在后台，跳过渲染实测，采用硬件推荐配置:', hw.recommendedProfile);
                const rp = hw.recommendedProfile;
                applyPerformanceProfile(rp);
                savePerformanceSettings({ profile: rp, hardware: hw, testFps: 0, stressFps: 0, effectiveFps: 0, detectedAt: Date.now(), manuallyConfigured: false });
                return { profile: rp, hardware: hw, testFps: 0, stressFps: 0, effectiveFps: 0, auto: true };
            }

            const testFps = await runPerformanceTest();
            const stressFps = await runRenderStressTest();
            const effectiveFps = Math.min(testFps, stressFps || testFps);
            logInfo('bootConfig', '性能测试 FPS:', testFps, '| 合成压力 FPS:', stressFps, '| 取用:', effectiveFps);

            /* 根据测试结果调整推荐配置
               ★ 高配硬件（detectHardware 判定 high）：只接受极端/可信的压力结果降级；
                 FPS<8 且高配有 WebGL → 环境节流/离屏假阴性，保持硬件推荐不降档 */
            let recommendedProfile = hw.recommendedProfile;
            if (recommendedProfile === 'high') {
                if (effectiveFps < 8 && hw.hasWebgl && !hw.isSoftwareRenderer) {
                    logWarn('bootConfig', '实测 FPS 异常低但硬件为高配(有 WebGL)，判定为环境节流/假阴性，保持:', hw.recommendedProfile);
                    recommendedProfile = hw.recommendedProfile;
                } else if (effectiveFps < 24) {
                    recommendedProfile = 'minimal';
                } else if (effectiveFps < 40) {
                    recommendedProfile = 'low';
                }
            } else if (effectiveFps < 24) {
                recommendedProfile = 'minimal';
            } else if (effectiveFps < 45) {
                recommendedProfile = 'low';
            } else if (recommendedProfile === 'medium' && effectiveFps > 60 && hw.gpuTier === 'high') {
                /* 硬件信息不全被低估(如拿不到显卡名)，但实测极其流畅 → 升档 */
                recommendedProfile = 'high';
            }

            /* 应用配置 */
            applyPerformanceProfile(recommendedProfile);
            startAdaptiveFpsGuard(recommendedProfile);

            /* 保存检测结果 */
            savePerformanceSettings({
                profile: recommendedProfile,
                hardware: hw,
                testFps: testFps,
                stressFps: stressFps || testFps,
                effectiveFps: effectiveFps,
                detectedAt: Date.now(),
                manuallyConfigured: false
            });

            return { profile: recommendedProfile, hardware: hw, testFps, stressFps, effectiveFps, auto: true };
        }

/* 显示性能检测对话框 */
function showPerformanceDialog(detectResult) {
            /* 首启全屏向导或聚光灯教学进行期间绝不弹性能检测遮罩（向导本身已提供性能档位选择） */
            if (typeof document !== 'undefined' && (document.getElementById('ariaOobeOverlay') || document.getElementById('ariaSpotlightOverlay'))) {
                return;
            }
            const profile = PERFORMANCE_PROFILES[detectResult.profile];
            const hw = detectResult.hardware;

            const dialog = document.createElement('div');
            dialog.className = 'welcome-overlay';
            dialog.id = 'performanceDialog';
            dialog.innerHTML = `
                <div class="welcome-bg"></div>
                <div class="welcome-card" style="max-width: 420px; padding: 0 20px;">
                    <div class="welcome-icon">
                        <svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" stroke-width="1.5">
                            <rect x="4" y="4" width="16" height="16" rx="2" ry="2"></rect>
                            <rect x="9" y="9" width="6" height="6"></rect>
                            <line x1="9" y1="1" x2="9" y2="4"></line>
                            <line x1="15" y1="1" x2="15" y2="4"></line>
                            <line x1="9" y1="20" x2="9" y2="23"></line>
                            <line x1="15" y1="20" x2="15" y2="23"></line>
                            <line x1="20" y1="9" x2="23" y2="9"></line>
                            <line x1="20" y1="14" x2="23" y2="14"></line>
                            <line x1="1" y1="9" x2="4" y2="9"></line>
                            <line x1="1" y1="14" x2="4" y2="14"></line>
                        </svg>
                    </div>
                    <div class="welcome-title">性能优化配置</div>
                    <div class="welcome-desc" style="text-align: left; line-height: 1.6;">
                        <p>已根据您的电脑配置自动优化设置：</p>
                        <div style="background: rgba(255,255,255,0.1); border-radius: 8px; padding: 12px; margin: 12px 0; font-size: 13px;">
                            <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                                <span style="color: rgba(255,255,255,0.6)">推荐配置</span>
                                <span style="color: var(--theme-color);">${esc(profile.name)}</span>
                            </div>
                            <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                                <span style="color: rgba(255,255,255,0.6)">内存</span>
                                <span>${hw.memory} GB</span>
                            </div>
                            <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                                <span style="color: rgba(255,255,255,0.6)">CPU 核心</span>
                                <span>${hw.cpuCores} 核</span>
                            </div>
                            ${hw.gpu ? `<div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                                <span style="color: rgba(255,255,255,0.6)">显卡</span>
                                <span style="max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${hw.gpu}</span>
                            </div>` : ''}
                            ${detectResult.effectiveFps ? `<div style="display: flex; justify-content: space-between;">
                                <span style="color: rgba(255,255,255,0.6)">渲染测试</span>
                                <span>${Math.round(detectResult.effectiveFps)} FPS</span>
                            </div>` : (detectResult.testFps ? `<div style="display: flex; justify-content: space-between;">
                                <span style="color: rgba(255,255,255,0.6)">渲染测试</span>
                                <span>${Math.round(detectResult.testFps)} FPS</span>
                            </div>` : '')}
                        </div>
                        <p style="font-size: 13px; color: rgba(255,255,255,0.5);">${esc(profile.description)}</p>
                    </div>
                    <div style="display: flex; gap: 12px; justify-content: center;">
                        <button class="welcome-btn" id="perfAcceptBtn" style="background: var(--theme-color); color: #1a1a1a;">应用推荐</button>
                        <button class="welcome-btn" id="perfCustomBtn" style="background: rgba(255,255,255,0.15); color: #fff;">手动调整</button>
                    </div>
                </div>
            `;
            document.body.appendChild(dialog);
            if (typeof globalThis.AriaI18n?.applyLanguageToUiRoots === 'function') {
                try { globalThis.AriaI18n.applyLanguageToUiRoots('.welcome-overlay'); } catch (e) { logCatch('bootConfig', e); }
            }

            /* 绑定按钮事件 */
document.getElementById('perfAcceptBtn')?.addEventListener('click', () => {
                /* 标记为已配置并立即同步到后端 user_config.json，下次刷新不再弹窗 */
                savePerformanceSettings({
                    profile: detectResult.profile,
                    hardware: hw,
                    testFps: detectResult.testFps,
                    manuallyConfigured: true,
                    configuredAt: Date.now()
                }, { immediate: true });
                dialog.classList.add('hidden');
                setTimeout(() => dialog.remove(), 400);
            });

document.getElementById('perfCustomBtn')?.addEventListener('click', () => {
                /* 标记为已配置并立即同步到后端 user_config.json，下次刷新不再弹窗 */
                savePerformanceSettings({
                    profile: detectResult.profile,
                    hardware: hw,
                    testFps: detectResult.testFps,
                    manuallyConfigured: true,
                    configuredAt: Date.now()
                }, { immediate: true });
                dialog.classList.add('hidden');
                setTimeout(() => dialog.remove(), 400);
                /* 打开设置面板并切换到「性能」分栏（openSettingsPanel 不存在于分片，改用按钮触发） */
                try {
                    const openBtn = typeof document !== 'undefined' ? document.getElementById('openSettingsBtn') : null;
                    if (openBtn) openBtn.click();
                } catch (e) { logWarn('bootConfig', '打开设置失败:', e); }
                setTimeout(() => {
                    const perfTab = typeof document !== 'undefined' ? document.querySelector('#settingsTabs .settings-tab[data-tab="performance"]') : null;
                    if (perfTab) perfTab.click();
                }, 60);
                /* 滚动到性能设置部分 */
                setTimeout(() => {
                    const perfSection = typeof document !== 'undefined' ? document.querySelector('[data-section="performance"]') : null;
                    if (perfSection) perfSection.scrollIntoView({ behavior: 'smooth' });
                }, 150);
            });
        }

function loadSettings() {
            try {
                const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
                if (raw) {
                    const saved = JSON.parse(raw);
                    const savedPlayback = Object.assign({}, saved.playback || {});
                    const rawVol = savedPlayback.lastVolume ?? savedPlayback.initialVolume;
                    if (rawVol != null && rawVol !== '') {
                        const n = Math.round(Number(rawVol));
                        if (Number.isFinite(n)) {
                            savedPlayback.lastVolume = Math.max(0, Math.min(100, n));
                            try {
                                if (localStorage.getItem(VOLUME_STORAGE_KEY) === null) {
                                    localStorage.setItem(VOLUME_STORAGE_KEY, String(savedPlayback.lastVolume));
                                }
                            } catch (e) { logCatch('bootConfig', e); }
                        }
                    }
                    delete savedPlayback.initialVolume;
                    /* ★ 2026-10-06：「播放状态持久化与崩溃恢复」已**整体删除**
                       （用户报"开机恢复上次播放"与"启动时播放默认歌单"直接冲突 ——
                       两个机制都在抢着决定"现在该放哪一首"）。
                       删掉的不只是入口，还要**清掉遗留数据**：旧配置里的 resumeSession
                       键会一直跟着 user_config.json / 备份文件传下去，localStorage 里那份
                       会话快照也不再有属主（既不会读、也不会被存储面板清理）。 */
                    delete savedPlayback.resumeSession;
                    try { localStorage.removeItem('lyrics_player_session'); } catch { /* 旧快照，已无属主 */ }
                    appSettings = {
                        playback: { ...DEFAULT_SETTINGS.playback, ...savedPlayback },
                        lyrics: { ...DEFAULT_SETTINGS.lyrics, ...(saved.lyrics || {}) },
                        background: { ...DEFAULT_SETTINGS.background, ...(saved.background || {}) },
                        interface: {
                            ...DEFAULT_SETTINGS.interface,
                            ...(saved.interface || {}),
                            advancedFonts: {
                                ...DEFAULT_SETTINGS.interface.advancedFonts,
                                ...((saved.interface && saved.interface.advancedFonts) || {})
                            }
                        },
                        audio: { ...DEFAULT_SETTINGS.audio, ...(saved.audio || {}) },
                        /* ★ 2026-10-09：backup 曾漏在这份白名单外 —— 只要 localStorage 里
                           有存档，本块就会用「少一个键」的新对象整体替换 appSettings，
                           于是 303-storage-backup.js 读到的自动备份开关静默变成 undefined
                           （不报错、但功能永远失效）。此处补齐。
                           配套门禁 scripts/audits/settings-contract.mjs 防复发。 */
                        backup: { ...DEFAULT_SETTINGS.backup, ...(saved.backup || {}) },
                        sleepTimer: { ...DEFAULT_SETTINGS.sleepTimer, ...(saved.sleepTimer || {}) },
                        nowPlaying: { ...DEFAULT_SETTINGS.nowPlaying, ...(saved.nowPlaying || {}) },
                        quality: { ...DEFAULT_SETTINGS.quality, ...(saved.quality || {}) },
                        shortcuts: { ...DEFAULT_SETTINGS.shortcuts, ...(saved.shortcuts || {}) },
                        ai: (() => {
                            const defAi = DEFAULT_SETTINGS.ai || {};
                            const savedAi = saved.ai || {};
                            const mergedConfigs = {};
                            if (defAi.providerConfigs) {
                                Object.keys(defAi.providerConfigs).forEach(p => {
                                    mergedConfigs[p] = { ...defAi.providerConfigs[p] };
                                });
                            }
                            if (savedAi.providerConfigs && typeof savedAi.providerConfigs === 'object') {
                                Object.keys(savedAi.providerConfigs).forEach(p => {
                                    mergedConfigs[p] = { ...(mergedConfigs[p] || {}), ...(savedAi.providerConfigs[p] || {}) };
                                    if (savedAi.providerConfigs[p] && savedAi.providerConfigs[p].model) {
                                        mergedConfigs[p].model = savedAi.providerConfigs[p].model;
                                    }
                                });
                            }
                            const activeProv = savedAi.provider || defAi.provider || 'openai';
                            if (savedAi.apiKey && !mergedConfigs[activeProv]?.apiKey) {
                                if (!mergedConfigs[activeProv]) mergedConfigs[activeProv] = {};
                                mergedConfigs[activeProv].apiKey = savedAi.apiKey;
                            }
                            if (savedAi.apiBase && !mergedConfigs[activeProv]?.apiBase) {
                                if (!mergedConfigs[activeProv]) mergedConfigs[activeProv] = {};
                                mergedConfigs[activeProv].apiBase = savedAi.apiBase;
                            }
                            if (savedAi.model && !mergedConfigs[activeProv]?.model) {
                                if (!mergedConfigs[activeProv]) mergedConfigs[activeProv] = {};
                                mergedConfigs[activeProv].model = savedAi.model;
                            }

                            const activeSaved = mergedConfigs[activeProv] || {};
                            return {
                                ...defAi,
                                ...savedAi,
                                provider: activeProv,
                                apiKey: activeSaved.apiKey || '',
                                apiBase: activeSaved.apiBase || '',
                                model: (activeSaved.model !== undefined && activeSaved.model !== '') ? activeSaved.model : (AI_PROVIDERS[activeProv]?.defaultModel || ''),
                                providerConfigs: mergedConfigs
                            };
                        })(),
                        /* ★ 各模式独立设置深度合并（覆盖默认配置并保留用户修改） */
                        modeSettings: (() => {
                            const merged = JSON.parse(JSON.stringify(DEFAULT_SETTINGS.modeSettings || {}));
                            if (saved.modeSettings && typeof saved.modeSettings === 'object') {
                                Object.keys(saved.modeSettings).forEach(m => {
                                    if (m === 'exposure') return;
                                    merged[m] = { ...(merged[m] || {}), ...(saved.modeSettings[m] || {}) };
                                    /* ★ 迁移旧像素 fontSize 值到倍率系统 (24px = 1.0x) */
                                    if (merged[m].fontSize !== undefined) {
                                        const fsNum = parseFloat(merged[m].fontSize);
                                        if (!isNaN(fsNum) && fsNum > 3) {
                                            merged[m].fontSize = fsNum / 24;
                                        }
                                    }
                                });
                            }
                            return merged;
                        })()
                    };
                }

                /* 读取/兼容独立 ai_api_base, ai_api_key, ai_model 配置（严格绑定到 ai_api_provider，不再串台污染 openai） */
                if (typeof localStorage !== 'undefined' && appSettings && appSettings.ai) {
                    const rawProv = localStorage.getItem('ai_api_provider');
                    const rawBase = localStorage.getItem('ai_api_base');
                    const rawKey = localStorage.getItem('ai_api_key');
                    const rawModel = localStorage.getItem('ai_model');
                    const curP = appSettings.ai.provider || 'openai';
                    const isLikelyGemini = Boolean(
                        (rawKey && (rawKey.startsWith('AIza') || rawKey.startsWith('AQ.'))) ||
                        (rawBase && (rawBase.includes('generativelanguage') || rawBase.includes('zsjsll-cf')))
                    );
                    const targetP = (rawProv && AI_PROVIDERS[rawProv]) ? rawProv : (isLikelyGemini ? 'gemini' : curP);
                    if (targetP === curP && appSettings.ai.providerConfigs) {
                        if (!appSettings.ai.providerConfigs[curP]) appSettings.ai.providerConfigs[curP] = {};
                        const pc = appSettings.ai.providerConfigs[curP];
                        if (rawBase && !pc.apiBase) { pc.apiBase = rawBase; if (!appSettings.ai.apiBase) appSettings.ai.apiBase = rawBase; }
                        if (rawKey && !pc.apiKey) { pc.apiKey = rawKey; if (!appSettings.ai.apiKey) appSettings.ai.apiKey = rawKey; }
                        if (rawModel && !pc.model) { pc.model = rawModel; if (!appSettings.ai.model) appSettings.ai.model = rawModel; }
                    }
                }
            } catch (e) { logError('bootConfig', '加载设置失败:', e); }
            /* appSettings 被整体替换后同步全局引用，避免 window.appSettings / previewEngine 持有过期对象 */
            if (typeof window !== 'undefined') window.appSettings = appSettings;
            if (typeof previewEngineInstance !== 'undefined' && previewEngineInstance) previewEngineInstance.appSettings = appSettings;
            if (appSettings.interface && appSettings.interface.language) {
                try { setLanguage(appSettings.interface.language); } catch (_) { logCatch('bootConfig', _); }
            }
        }

/* ★ 后端本地全量配置文件 (user_config.json) 双向持久化与同步 */
const SETTINGS_TS_STORAGE_KEY = 'lyrics_player_settings_ts';

globalThis._isLocalBackendAvailable = null;

globalThis._configSaveDebounceTimer = null;

function buildFullConfigBundle(now = Date.now()) {
                const savedRaw = localStorage.getItem(SETTINGS_STORAGE_KEY);
                let currentSettings = (appSettings && Object.keys(appSettings).length > 0) ? appSettings : null;
                if (!currentSettings && savedRaw) {
                    try { currentSettings = JSON.parse(savedRaw); } catch (e) { logCatch('bootConfig', e); }
                }
                if (!currentSettings) currentSettings = DEFAULT_SETTINGS;

                let favs = [];
                try {
                    favs = typeof getFavorites === 'function' ? getFavorites() : JSON.parse(localStorage.getItem(FAV_STORAGE_KEY) || '[]');
                } catch (e) { logCatch('bootConfig', e); }

                let pls = [];
                try {
                    pls = typeof getPlaylists === 'function' ? getPlaylists() : JSON.parse(localStorage.getItem(PLAYLIST_STORAGE_KEY) || '[]');
                } catch (e) { logCatch('bootConfig', e); }

                let eqData = {};
                try {
                    eqData = typeof eqGains !== 'undefined' ? { gains: eqGains, activePreset: eqActivePreset } : JSON.parse(localStorage.getItem(EQ_STORAGE_KEY) || '{}');
                } catch (e) { logCatch('bootConfig', e); }

                let perfData = {};
                try {
                    perfData = JSON.parse(localStorage.getItem(PERF_STORAGE_KEY) || '{}');
                } catch (e) { logCatch('bootConfig', e); }

                const rawVol = (typeof volume === 'number' && Number.isFinite(volume))
                    ? Math.max(0, Math.min(100, Math.round(volume)))
                    : readSavedVolume();
                if (currentSettings && currentSettings.playback) {
                    currentSettings.playback.lastVolume = rawVol;
                    delete currentSettings.playback.initialVolume;
                }

                let dtkPos = null;
                try {
                    const rawDtk = localStorage.getItem('aria_dtk_pos');
                    if (rawDtk) dtkPos = JSON.parse(rawDtk);
                } catch (e) { logCatch('bootConfig', e); }

                let lyricOffsets = null;
                try {
                    const rawOff = localStorage.getItem('lyrics_player_offsets');
                    if (rawOff) lyricOffsets = JSON.parse(rawOff);
                } catch (e) { logCatch('bootConfig', e); }

                const oobeDone = localStorage.getItem('aria_oobe_done') === '1';

                return {
                    settings: currentSettings,
                    volume: rawVol,
                    playlists: pls,
                    favorites: favs,
                    eq: eqData,
                    performance: perfData,
                    oobeDone,
                    ...(Array.isArray(dtkPos) ? { dtkPos } : {}),
                    ...(lyricOffsets && typeof lyricOffsets === 'object' ? { lyricOffsets } : {}),
                    lastUpdated: now
                };
}

let _syncInFlight = false;

async function syncConfigToBackend() {
            try {
                const syncTs = Date.now();
                const fullBundle = buildFullConfigBundle(syncTs);
                const body = JSON.stringify(fullBundle);
                _syncInFlight = true;
                /* ★ Chromium 对 keepalive / sendBeacon 严格限制 ≤64KB；超过 60KB 时全量保存
                   不能传 keepalive:true（否则整个请求会被浏览器静默拒发），同时在失败或页面卸载时
                   用 settingsOnlyPatch + sendBeacon 兜底保住 settings.ai 等关键设置。 */
                const useKeepalive = body.length <= 60000;
                const res = await fetch('/api/config/save', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body,
                    ...(useKeepalive ? { keepalive: true } : {})
                });
                if (res.ok) {
                    _isLocalBackendAvailable = true;
                    logInfo('bootConfig', '[Config] 成功同步全量配置（含收藏、歌单、设置）到本地 user_config.json');
                }
            } catch (e) {
                logCatch('bootConfig', e);
            } finally {
                _syncInFlight = false;
            }
        }

if (typeof window !== 'undefined') window.syncConfigToBackend = syncConfigToBackend;

function debouncedSaveConfigToBackend() {
            if (_configSaveDebounceTimer) clearTimeout(_configSaveDebounceTimer);
            _configSaveDebounceTimer = setTimeout(() => {
                _configSaveDebounceTimer = null;
                syncConfigToBackend();
            }, 400);
        }

/* ★ AI 跨端/重刷无损合并：保留双端所有供应商凭据并集，活跃供应商/启用状态以较新一侧为准，永不拿旧 openai 回滚 */
function hasAnyAiKey(ai) {
            if (!ai || typeof ai !== 'object') return false;
            if (typeof ai.apiKey === 'string' && ai.apiKey.trim().length > 4) return true;
            const pc = ai.providerConfigs;
            if (pc && typeof pc === 'object') {
                return Object.values(pc).some(c => c && typeof c.apiKey === 'string' && c.apiKey.trim().length > 4);
            }
            return false;
        }

function mergeAiSettings(localAi, serverAi, localNewer) {
            const defAi = DEFAULT_SETTINGS.ai || {};
            const l = (localAi && typeof localAi === 'object') ? localAi : null;
            const s = (serverAi && typeof serverAi === 'object') ? serverAi : null;
            if (!l && !s) return undefined;
            if (!l) return s;
            if (!s) return l;

            // 若本地有真实密钥而服务端一无所有（例如测试/异常重置清空了后端），优先以本地为主
            const localHasKey = hasAnyAiKey(l);
            const serverHasKey = hasAnyAiKey(s);
            const preferLocal = Boolean(localNewer || (localHasKey && !serverHasKey));
            const primary = preferLocal ? l : s;
            const secondary = preferLocal ? s : l;

            const mergedConfigs = {};
            const sources = [defAi.providerConfigs, secondary.providerConfigs, primary.providerConfigs];
            sources.forEach((src) => {
                if (!src || typeof src !== 'object') return;
                Object.keys(src).forEach((prov) => {
                    const conf = src[prov];
                    if (!conf || typeof conf !== 'object') return;
                    const prev = mergedConfigs[prov] || {};
                    const next = { ...prev };
                    if (conf.apiKey !== undefined && (conf.apiKey !== '' || !prev.apiKey)) next.apiKey = conf.apiKey;
                    if (conf.apiBase !== undefined && (conf.apiBase !== '' || !prev.apiBase)) next.apiBase = conf.apiBase;
                    if (conf.model !== undefined && (conf.model !== '' || !prev.model)) next.model = conf.model;
                    mergedConfigs[prov] = next;
                });
            });

            // 同时把双端顶层字段并入对应供应商槽位，确保不丢历史密钥
            [secondary, primary].forEach((side) => {
                const p = side.provider;
                if (!p) return;
                const prev = mergedConfigs[p] || {};
                const next = { ...prev };
                if (typeof side.apiKey === 'string' && side.apiKey.trim()) next.apiKey = side.apiKey.trim();
                if (typeof side.apiBase === 'string' && side.apiBase.trim()) next.apiBase = side.apiBase.trim();
                if (typeof side.model === 'string' && side.model.trim()) next.model = side.model.trim();
                mergedConfigs[p] = next;
            });

            const activeProv = primary.provider || secondary.provider || defAi.provider || 'openai';
            const activeConf = mergedConfigs[activeProv] || {};
            const resolvedEnabled = (primary.enabled !== undefined) ? primary.enabled
                : ((secondary.enabled !== undefined) ? secondary.enabled : Boolean(defAi.enabled));

            return {
                ...defAi,
                ...secondary,
                ...primary,
                provider: activeProv,
                enabled: Boolean(resolvedEnabled),
                useProxy: (primary.useProxy !== undefined) ? primary.useProxy
                    : ((secondary.useProxy !== undefined) ? secondary.useProxy : defAi.useProxy),
                proxyToken: (typeof primary.proxyToken === 'string' && primary.proxyToken !== '')
                    ? primary.proxyToken
                    : (secondary.proxyToken || ''),
                apiKey: (primary.apiKey !== undefined && primary.apiKey !== '') ? primary.apiKey : (activeConf.apiKey || ''),
                apiBase: (primary.apiBase !== undefined && primary.apiBase !== '') ? primary.apiBase : (activeConf.apiBase || ''),
                model: (primary.model !== undefined && primary.model !== '') ? primary.model : (activeConf.model || AI_PROVIDERS[activeProv]?.defaultModel || ''),
                providerConfigs: mergedConfigs
            };
        }

/* 退出前（<400ms 防抖窗口内关闭窗口/刷新，或大库同步尚未完成时）立即 flush 待同步配置 */
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', () => {
        const hadPending = Boolean(_configSaveDebounceTimer || _syncInFlight);
        if (_configSaveDebounceTimer) {
            clearTimeout(_configSaveDebounceTimer);
            _configSaveDebounceTimer = null;
        }
        if (hadPending && _isLocalBackendAvailable) {
            try {
                const bundle = buildFullConfigBundle(Date.now());
                const body = JSON.stringify(bundle);
                if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
                    if (body.length <= 60000) {
                        if (navigator.sendBeacon('/api/config/save', new Blob([body], { type: 'application/json' }))) return;
                    } else {
                        // 歌单/收藏超过 60KB 时改发轻量设置补丁，保证 settings.ai 与性能确认态 100% 落盘
                        const patch = JSON.stringify({
                            settingsOnlyPatch: true,
                            settings: bundle.settings,
                            volume: bundle.volume,
                            performance: bundle.performance,
                            lastUpdated: bundle.lastUpdated
                        });
                        if (patch.length <= 60000 && navigator.sendBeacon('/api/config/save', new Blob([patch], { type: 'application/json' }))) return;
                    }
                }
            } catch (e) { logCatch('bootConfig', e); }
            syncConfigToBackend();
        }
    });
}

async function loadConfigFromBackend() {
            try {
                const res = await fetch('/api/config/load');
                if (res.ok) {
                    _isLocalBackendAvailable = true;
                    const data = await res.json();
                    let hasValidData = false;
                    if (data && data.settings && typeof data.settings === 'object' && Object.keys(data.settings).length > 0) {
                        const localRaw = localStorage.getItem(SETTINGS_STORAGE_KEY);
                        const localSettingsTs = Number(localStorage.getItem(SETTINGS_TS_STORAGE_KEY) || 0);
                        const serverUpdated = Number(data.lastUpdated || 0);
                        const localNewer = Boolean(localRaw && localSettingsTs && (!serverUpdated || localSettingsTs > serverUpdated));
                        /* ★ 强刷本地修改优先保护：若本地改动晚于服务端时间戳（例如 <400ms 内强刷未及落盘），
                           保留本地更新的配置并回推服务端，不拿旧 user_config.json 回滚用户字体、AI 供应商与开关 */
                        let mergedSettings = data.settings;
                        let shouldResyncServer = false;
                        if (localNewer) {
                            try {
                                mergedSettings = JSON.parse(localRaw);
                                shouldResyncServer = true;
                            } catch (e) {
                                logCatch('bootConfig', e);
                                mergedSettings = data.settings;
                            }
                        }
                        try {
                            const localParsed = localRaw ? JSON.parse(localRaw) : {};
                            const localAi = localParsed && localParsed.ai ? localParsed.ai : null;
                            const serverAi = data.settings.ai || data.ai || null;
                            const mergedAi = mergeAiSettings(localAi, serverAi, localNewer);
                            if (mergedAi) {
                                mergedSettings = { ...mergedSettings, ai: mergedAi };
                                if (JSON.stringify(mergedAi) !== JSON.stringify(serverAi)) {
                                    shouldResyncServer = true;
                                }
                            }
                        } catch (_mergeErr) { logCatch('bootConfig', _mergeErr); }
                        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(mergedSettings));
                        if (shouldResyncServer) {
                            setTimeout(syncConfigToBackend, 80);
                        }
                        /* 同步恢复上次关闭音量：仅当本端 localStorage 没有更新时间戳更晚的本地改动时采用后端音量 */
                        try {
                            const localVolTs = Number(localStorage.getItem(VOLUME_TS_STORAGE_KEY) || 0);
                            const serverUpdated = Number(data.lastUpdated || 0);
                            const serverVol = data.volume ?? mergedSettings?.playback?.lastVolume ?? mergedSettings?.playback?.initialVolume;
                            if (serverVol != null && serverVol !== '' && Number.isFinite(Number(serverVol))) {
                                const clamped = Math.max(0, Math.min(100, Math.round(Number(serverVol))));
                                if (localStorage.getItem(VOLUME_STORAGE_KEY) === null || !localVolTs || serverUpdated >= localVolTs) {
                                    localStorage.setItem(VOLUME_STORAGE_KEY, String(clamped));
                                }
                            }
                        } catch (e) { logCatch('bootConfig', e); }
                        hasValidData = true;
                    } else if (data && data.volume != null && Number.isFinite(Number(data.volume))) {
                        try {
                            const localVolTs = Number(localStorage.getItem(VOLUME_TS_STORAGE_KEY) || 0);
                            const serverUpdated = Number(data.lastUpdated || 0);
                            if (localStorage.getItem(VOLUME_STORAGE_KEY) === null || !localVolTs || serverUpdated >= localVolTs) {
                                const clamped = Math.max(0, Math.min(100, Math.round(Number(data.volume))));
                                localStorage.setItem(VOLUME_STORAGE_KEY, String(clamped));
                            }
                        } catch (e) { logCatch('bootConfig', e); }
                        hasValidData = true;
                    }
                    if (data && data.playlists && Array.isArray(data.playlists) && data.playlists.length > 0) {
                        localStorage.setItem(PLAYLIST_STORAGE_KEY, JSON.stringify(data.playlists));
                        hasValidData = true;
                    }
                    if (data && data.favorites && Array.isArray(data.favorites) && data.favorites.length > 0) {
                        localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(data.favorites));
                        hasValidData = true;
                    }
                    if (data && data.eq && Object.keys(data.eq).length > 0) {
                        localStorage.setItem(EQ_STORAGE_KEY, JSON.stringify(data.eq));
                        hasValidData = true;
                    }
                    if (data && data.performance && Object.keys(data.performance).length > 0) {
                        /* ★ 防旧 user_config.json 回滚：若本端已确认配置（manuallyConfigured:true）
                           或本端配置时间戳更新，绝不拿服务端旧的 manuallyConfigured:false 覆盖本端，
                           而是反向把本端确认态回推到 user_config.json，彻底消除每次刷新重复弹窗 */
                        let localPerf = null;
                        try {
                            const rawLocalPerf = localStorage.getItem(PERF_STORAGE_KEY);
                            if (rawLocalPerf) localPerf = JSON.parse(rawLocalPerf);
                        } catch (e) { logCatch('bootConfig', e); }
                        const localTs = Number(localPerf?.configuredAt || localPerf?.detectedAt || 0);
                        const serverTs = Number(data.performance.configuredAt || data.performance.detectedAt || 0);
                        const keepLocalPerf = Boolean(
                            localPerf
                            && typeof localPerf === 'object'
                            && (
                                (localPerf.manuallyConfigured && !data.performance.manuallyConfigured)
                                || (localTs > 0 && serverTs > 0 && localTs > serverTs)
                            )
                        );
                        if (keepLocalPerf) {
                            setTimeout(syncConfigToBackend, 80);
                        } else {
                            localStorage.setItem(PERF_STORAGE_KEY, JSON.stringify(data.performance));
                        }
                        hasValidData = true;
                    }
                    /* 跨端口无缝延续：主服务端口因冲突顺延（如 8001 → 8002）时，新 Origin 的 localStorage 为空；
                       这里从 user_config.json 自动补回 OOBE 完成态、桌面歌词坐标与单曲歌词偏移，避免重弹首启引导或丢失位置。 */
                    try {
                        if (data && data.oobeDone && localStorage.getItem('aria_oobe_done') === null) {
                            localStorage.setItem('aria_oobe_done', '1');
                        }
                        if (data && Array.isArray(data.dtkPos) && data.dtkPos.length === 2 && !localStorage.getItem('aria_dtk_pos')) {
                            localStorage.setItem('aria_dtk_pos', JSON.stringify(data.dtkPos));
                        }
                        if (data && data.lyricOffsets && typeof data.lyricOffsets === 'object' && !localStorage.getItem('lyrics_player_offsets')) {
                            localStorage.setItem('lyrics_player_offsets', JSON.stringify(data.lyricOffsets));
                        }
                    } catch (e) { logCatch('bootConfig', e); }
                    if (hasValidData) {
                        return true;
                    } else {
                        /* 后端 user_config.json 为空，立即将前端已有配置推送到后端 */
                        setTimeout(syncConfigToBackend, 600);
                    }
                }
            } catch {
                // 本地服务未运行
            }
            return false;
        }

/* ★ 在线音频流短时本地缓存代理（防 QQ 音乐 URL 3~5分钟失效风控） */
function getStreamCachedAudioUrl(rawUrl, songId) {
            if (!rawUrl || typeof rawUrl !== 'string') return rawUrl;
            if (rawUrl.startsWith('blob:') || rawUrl.startsWith('data:') || rawUrl.startsWith('/local_music/') || rawUrl.startsWith('/api/sources/') || rawUrl.startsWith('/api/local/')) {
                return rawUrl;
            }
            /* ★ 仅当确认后端不可用时才使用裸外链：启动初期 _isLocalBackendAvailable 尚为 null（配置
               未加载完），也一律走本地流式代理——否则冷启动阶段 audio.src 直接用外网原链
               （QQ 系需要 Referer/跨域），正是"刚启动就播放失败、运行一会后才正常"的根因之一。 */
            if (_isLocalBackendAvailable !== false && (rawUrl.startsWith('http://') || rawUrl.startsWith('https://'))) {
                const sid = encodeURIComponent(songId || (currentSongData ? (currentSongData.mid || currentSongData.id || currentSongData.title) : 'track'));
                return (window.__TAURI_API_ORIGIN || '') + `/api/audio/stream?url=${encodeURIComponent(rawUrl)}&songId=${sid}`;
            }
            return rawUrl;
        }

function saveSettings(opts) {
            try {
                localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(appSettings));
                localStorage.setItem(SETTINGS_TS_STORAGE_KEY, String(Date.now()));
                if (appSettings.ai) {
                    if (appSettings.ai.provider) localStorage.setItem('ai_api_provider', appSettings.ai.provider);
                    if (appSettings.ai.apiBase !== undefined) localStorage.setItem('ai_api_base', appSettings.ai.apiBase);
                    if (appSettings.ai.apiKey !== undefined) localStorage.setItem('ai_api_key', appSettings.ai.apiKey);
                    if (appSettings.ai.model !== undefined) localStorage.setItem('ai_model', appSettings.ai.model);
                }
                if (opts && opts.immediate) {
                    if (_configSaveDebounceTimer) {
                        clearTimeout(_configSaveDebounceTimer);
                        _configSaveDebounceTimer = null;
                    }
                    syncConfigToBackend();
                } else {
                    debouncedSaveConfigToBackend();
                }
            } catch (e) { logError('bootConfig', '保存设置失败:', e); }
        }

export { applyPerformanceProfile, autoDetectAndApplyPerformance, bootApp, cleanGpuName, debouncedSaveConfigToBackend, detectHardware, getPerformanceSettings, getPerfVfx, getStreamCachedAudioUrl, getVfxOverrides, initDefaultSong, loadConfigFromBackend, loadSettings, preloadDefaultSong, runPerformanceTest, runRenderStressTest, savePerformanceSettings, saveSettings, setVfxOverride, showPerformanceDialog, syncConfigToBackend };
