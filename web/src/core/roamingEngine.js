/* ============================================================
 * core/roamingEngine.js — 听歌漫游模式（Roaming Radio）纯状态机与重排核心
 *
 * 零 DOM / 零网络请求依赖，完全可单测，并按 strict checkJs（0 error）约束标注 JSDoc。
 * 核心职责：
 *  1. 频道定义与偏好归一化（随心 / 懂我红心 / 小众探索 / 深夜情绪 / 专注学习 / 运动燃曲 / AI DJ / 从当前歌漫游）
 *  2. 滑动窗口队列决策（history ≤ 5 + current + buffer 5~8），低水位（≤3）触发续流
 *  3. 跨平台歌曲指纹去重（24h 已播环 + 黑名单 + 失败隔离）与歌手/同名版本打散重排
 *  4. 正负向反馈学习（红心、不喜欢、自然完播、早跳 <25s、连续失败熔断）
 * ============================================================ */
import { artistKey, coreTitle } from './scatterPick.js';
import { normalizeQueueTrack, trackIdentityKey } from './playlistQueue.js';

export const ROAMING_FEEDBACK_STORAGE_KEY = 'aria_roaming_feedback_v1';
export const ROAMING_SESSION_STORAGE_KEY = 'aria_roaming_session_v1';

export const ROAMING_WINDOW = Object.freeze({
    maxHistory: 5,
    lowWatermark: 3,
    targetBuffer: 7,
    maxQueueLength: 24,
});

export const RECENT_HISTORY_CAP = 120;
export const DISLIKED_CAP = 600;
export const RECENT_TTL_MS = 24 * 60 * 60 * 1000;
export const ARTIST_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
export const EARLY_SKIP_THRESHOLD_SEC = 25;
export const EARLY_SKIP_MIN_DURATION_SEC = 45;
export const EARLY_SKIP_PIVOT_STREAK = 2;
export const COMPLETE_LISTEN_RATIO = 0.7;
export const MAX_CONSECUTIVE_FAILURES = 5;
export const MIN_ARTIST_GAP = 3;

/**
 * @typedef {'free'|'familiar'|'explore'|'night'|'focus'|'workout'|'aidj'|'seed'} RoamingChannelId
 */

/**
 * @typedef {{
 *   id: RoamingChannelId,
 *   label: string,
 *   shortLabel: string,
 *   desc: string,
 *   defaultReason: string,
 *   exploreRatio: number,
 *   kugouKeywords: string[],
 *   localKeywords: string[],
 *   requiresAi?: boolean,
 *   isSeedChannel?: boolean,
 * }} RoamingChannelDef
 */

/**
 * @typedef {{
 *   defaultChannel?: RoamingChannelId,
 *   exploreLevel?: 'conservative'|'balanced'|'adventurous',
 *   autoStartOnEmpty?: boolean,
 *   syncPlatformFeedback?: boolean,
 *   lastChannel?: RoamingChannelId,
 * }} RoamingPrefs
 */

/**
 * @typedef {{
 *   key: string,
 *   ts: number,
 * }} RecentPlayedEntry
 */

/**
 * @typedef {{
 *   score: number,
 *   dislikes: number,
 *   mutedUntil: number,
 *   updatedAt: number,
 * }} ArtistAffinityEntry
 */

/**
 * @typedef {{
 *   version: number,
 *   dislikedSongs: Record<string, number>,
 *   artistAffinity: Record<string, ArtistAffinityEntry>,
 *   recentPlayed: RecentPlayedEntry[],
 *   stats: {
 *     likes: number,
 *     dislikes: number,
 *     completions: number,
 *     earlySkips: number,
 *   },
 * }} RoamingFeedbackStore
 */

/**
 * @typedef {{
 *   title?: string,
 *   song?: string,
 *   name?: string,
 *   artist?: string,
 *   singer?: string,
 *   album?: string,
 *   cover?: string,
 *   source?: string,
 *   id?: string|number,
 *   mid?: string,
 *   hash?: string,
 *   url?: string|null,
 *   interval?: number|string,
 *   duration?: number,
 *   albumAudioId?: string|number,
 *   roamReason?: string,
 *   roamChannelId?: string,
 *   roamBaseScore?: number,
 *   [k: string]: any,
 * }} RoamingCandidate
 */

/** @type {readonly RoamingChannelDef[]} */
export const ROAMING_CHANNELS = Object.freeze([
    {
        id: 'free',
        label: '随心漫游',
        shortLabel: '随心',
        desc: '贴近日常口味与适度新鲜探索混排',
        defaultReason: '顺着你的日常口味延伸',
        exploreRatio: 0.3,
        kugouKeywords: ['私人', '热门', '精选', '潮流'],
        localKeywords: [],
    },
    {
        id: 'familiar',
        label: '懂我红心',
        shortLabel: '红心',
        desc: '优先熟悉艺人、高好感曲风与相似私藏',
        defaultReason: '贴近你常听与收藏的风格',
        exploreRatio: 0.12,
        kugouKeywords: ['怀旧', '经典', '红心', '华语'],
        localKeywords: [],
    },
    {
        id: 'explore',
        label: '小众探索',
        shortLabel: '探索',
        desc: '少推大众热单，优先新锐、宝藏与冷门曲风',
        defaultReason: '换换耳朵发现宝藏作品',
        exploreRatio: 0.72,
        kugouKeywords: ['小众', '独立', '新歌', '欧美', '电子'],
        localKeywords: ['独立', 'demo', 'remix'],
    },
    {
        id: 'night',
        label: '深夜情绪',
        shortLabel: '深夜',
        desc: '温柔抒情、夜间独处与走心氛围流',
        defaultReason: '夜色温柔时刻的情绪陪伴',
        exploreRatio: 0.25,
        kugouKeywords: ['夜晚', '睡前', '民谣', '伤感', '治愈', '抒情'],
        localKeywords: ['夜', '雨', '眠', '月', '安静', '独白', '蓝'],
    },
    {
        id: 'focus',
        label: '专注学习',
        shortLabel: '专注',
        desc: '稳态节拍、低干扰纯音与氛围音乐',
        defaultReason: '适合保持专注的平稳律动',
        exploreRatio: 0.22,
        kugouKeywords: ['轻音乐', '纯音乐', '学习', '工作', '钢琴', '爵士'],
        localKeywords: ['piano', 'lofi', 'ambient', 'study', '纯音', '钢琴', '伴奏'],
    },
    {
        id: 'workout',
        label: '运动燃曲',
        shortLabel: '燃曲',
        desc: '高节拍、强鼓点与高能量动能旋律',
        defaultReason: '提神提速的高能量节拍',
        exploreRatio: 0.32,
        kugouKeywords: ['运动', '跑步', 'DJ', '电音', '摇滚', '热歌'],
        localKeywords: ['dj', 'remix', 'club', 'rock', '舞曲', '燃'],
    },
    {
        id: 'aidj',
        label: 'AI DJ 策展',
        shortLabel: 'AI DJ',
        desc: '由 AI 按你的听歌脉络和当下心情编排电台',
        defaultReason: 'AI 为你定制的连续选曲',
        exploreRatio: 0.38,
        kugouKeywords: ['个性', '新锐', '欧美', '独立'],
        localKeywords: [],
        requiresAi: true,
    },
    {
        id: 'seed',
        label: '同频漫游',
        shortLabel: '同频',
        desc: '以一首歌为原点，顺着相似气质一路延伸',
        defaultReason: '顺着当前歌曲的气质延展',
        exploreRatio: 0.28,
        kugouKeywords: [],
        localKeywords: [],
        isSeedChannel: true,
    },
]);

/** @type {Readonly<Record<string, RoamingChannelDef>>} */
const CHANNEL_MAP = Object.freeze(
    ROAMING_CHANNELS.reduce((acc, ch) => {
        acc[ch.id] = ch;
        return acc;
    }, /** @type {Record<string, RoamingChannelDef>} */ ({})),
);

/**
 * 获取漫游频道定义，未知值安全回落到默认随心漫游。
 * @param {string|null|undefined} id
 * @returns {RoamingChannelDef}
 */
export function getRoamingChannel(id) {
    const key = typeof id === 'string' ? id.trim() : '';
    const found = key ? CHANNEL_MAP[key] : undefined;
    if (found) return found;
    return /** @type {RoamingChannelDef} */ (ROAMING_CHANNELS[0]);
}

/**
 * 返回适合在频道选择器中展示的常规频道（不含隐藏的临时种子通道，除非显式包含）。
 * @param {boolean} [includeSeed=false]
 * @returns {RoamingChannelDef[]}
 */
export function listRoamingChannels(includeSeed = false) {
    return ROAMING_CHANNELS.filter((ch) => includeSeed || !ch.isSeedChannel);
}

/**
 * 归一化漫游设置（挂载在 appSettings.interface.roaming 下，兼容老版本缺省配置）。
 * @param {any} raw
 * @returns {Required<RoamingPrefs>}
 */
export function normalizeRoamingPrefs(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const defCh = getRoamingChannel(src.defaultChannel).id;
    const lastCh = getRoamingChannel(src.lastChannel || defCh).id;
    const exp = src.exploreLevel === 'conservative' || src.exploreLevel === 'adventurous'
        ? src.exploreLevel
        : 'balanced';
    return {
        defaultChannel: defCh,
        lastChannel: lastCh,
        exploreLevel: exp,
        autoStartOnEmpty: Boolean(src.autoStartOnEmpty),
        syncPlatformFeedback: src.syncPlatformFeedback !== false,
    };
}

/**
 * 生成兼顾跨平台的规范歌曲去重键，以及语义标题键（用于拦截翻唱/异平台重名同曲）。
 * @param {any} track
 * @returns {{ identityKey: string, semanticKey: string, artist: string, titleCore: string }}
 */
export function roamTrackSignature(track) {
    if (!track || typeof track !== 'object') {
        return { identityKey: '', semanticKey: '', artist: '', titleCore: '' };
    }
    const idKey = trackIdentityKey(track);
    const ak = artistKey(track);
    const rawTitle = String(track.title || track.song || track.name || track.songname || '').trim();
    const ct = coreTitle(rawTitle);
    const semanticKey = ct ? `${ak}|${ct}` : idKey;
    return {
        identityKey: idKey || semanticKey,
        semanticKey: semanticKey || idKey,
        artist: ak,
        titleCore: ct,
    };
}

/**
 * 把任意漫游候选对象转换为可入队播放条目，并保留漫游原因/专辑音轨 ID 元数据。
 * @param {RoamingCandidate|null|undefined} raw
 * @param {string} [fallbackChannelId='free']
 * @returns {any|null}
 */
export function toRoamingQueueTrack(raw, fallbackChannelId = 'free') {
    if (!raw || typeof raw !== 'object') return null;
    const normalized = normalizeQueueTrack(raw, raw.source || '');
    if (!normalized) return null;
    if (normalized.interval == null && typeof normalized.duration === 'number' && normalized.duration > 10000) {
        const sec = Math.round(normalized.duration / 1000);
        normalized.interval = sec;
        normalized.duration = sec;
    } else if (normalized.interval != null && (normalized.duration == null || normalized.duration > 10000)) {
        const sec = Number(normalized.interval);
        if (Number.isFinite(sec) && sec > 0) normalized.duration = sec;
    }
    const ch = getRoamingChannel(raw.roamChannelId || fallbackChannelId);
    normalized.roamChannelId = ch.id;
    normalized.roamReason = String(raw.roamReason || ch.defaultReason || '').trim() || ch.defaultReason;
    if (raw.albumAudioId != null && raw.albumAudioId !== '') {
        normalized.albumAudioId = String(raw.albumAudioId);
    }
    if (raw.roamSeedTag) {
        normalized.roamSeedTag = String(raw.roamSeedTag);
    }
    return normalized;
}

/**
 * 创建空反馈仓。
 * @returns {RoamingFeedbackStore}
 */
export function createEmptyFeedbackStore() {
    return {
        version: 1,
        dislikedSongs: {},
        artistAffinity: {},
        recentPlayed: [],
        stats: {
            likes: 0,
            dislikes: 0,
            completions: 0,
            earlySkips: 0,
        },
    };
}

/**
 * 安全反序列化与清理过期数据的反馈仓。
 * @param {any} raw
 * @param {number} [now=Date.now()]
 * @returns {RoamingFeedbackStore}
 */
export function parseFeedbackStore(raw, now = Date.now()) {
    const out = createEmptyFeedbackStore();
    let obj = raw;
    if (typeof raw === 'string') {
        try {
            obj = JSON.parse(raw);
        } catch {
            return out;
        }
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;

    if (obj.dislikedSongs && typeof obj.dislikedSongs === 'object') {
        const entries = Object.entries(obj.dislikedSongs)
            .filter(([k, ts]) => Boolean(k) && typeof ts === 'number' && Number.isFinite(ts))
            .sort((a, b) => b[1] - a[1])
            .slice(0, DISLIKED_CAP);
        for (const [k, ts] of entries) out.dislikedSongs[k] = ts;
    }

    if (obj.artistAffinity && typeof obj.artistAffinity === 'object') {
        for (const [ak, val] of Object.entries(obj.artistAffinity)) {
            if (!ak || !val || typeof val !== 'object') continue;
            const score = Number(val.score);
            const dislikes = Number(val.dislikes);
            const mutedUntil = Number(val.mutedUntil);
            const updatedAt = Number(val.updatedAt);
            const entry = {
                score: Number.isFinite(score) ? Math.max(-30, Math.min(30, score)) : 0,
                dislikes: Number.isFinite(dislikes) && dislikes > 0 ? Math.floor(dislikes) : 0,
                mutedUntil: Number.isFinite(mutedUntil) && mutedUntil > now ? mutedUntil : 0,
                updatedAt: Number.isFinite(updatedAt) ? updatedAt : now,
            };
            if (entry.score !== 0 || entry.dislikes > 0 || entry.mutedUntil > 0) {
                out.artistAffinity[ak] = entry;
            }
        }
    }

    if (Array.isArray(obj.recentPlayed)) {
        const cutoff = now - RECENT_TTL_MS;
        /** @type {Set<string>} */
        const seen = new Set();
        const cleaned = [];
        for (const item of obj.recentPlayed) {
            if (!item || typeof item !== 'object') continue;
            const k = String(item.key || '').trim();
            const ts = Number(item.ts);
            if (!k || !Number.isFinite(ts) || ts < cutoff || seen.has(k)) continue;
            seen.add(k);
            cleaned.push({ key: k, ts });
            if (cleaned.length >= RECENT_HISTORY_CAP) break;
        }
        out.recentPlayed = cleaned;
    }

    if (obj.stats && typeof obj.stats === 'object') {
        out.stats = {
            likes: Math.max(0, Number(obj.stats.likes) || 0),
            dislikes: Math.max(0, Number(obj.stats.dislikes) || 0),
            completions: Math.max(0, Number(obj.stats.completions) || 0),
            earlySkips: Math.max(0, Number(obj.stats.earlySkips) || 0),
        };
    }

    return out;
}

/**
 * 确保歌手条目存在并返回可写引用。
 * @param {RoamingFeedbackStore} store
 * @param {string} ak
 * @param {number} now
 * @returns {ArtistAffinityEntry|null}
 */
function ensureArtistEntry(store, ak, now) {
    if (!ak || ak === '未知歌手') return null;
    let cur = store.artistAffinity[ak];
    if (!cur) {
        cur = { score: 0, dislikes: 0, mutedUntil: 0, updatedAt: now };
        store.artistAffinity[ak] = cur;
    }
    return cur;
}

/**
 * 写入近期已播记录（兼顾 identityKey 与 semanticKey 双去重）。
 * @param {RoamingFeedbackStore} store
 * @param {any} track
 * @param {number} [now=Date.now()]
 * @returns {RoamingFeedbackStore}
 */
export function recordRecentPlayed(store, track, now = Date.now()) {
    const sig = roamTrackSignature(track);
    const keys = [sig.identityKey, sig.semanticKey].filter(Boolean);
    if (!keys.length) return store;
    const cutoff = now - RECENT_TTL_MS;
    const filtered = store.recentPlayed.filter((it) => it.ts >= cutoff && !keys.includes(it.key));
    for (let i = keys.length - 1; i >= 0; i--) {
        const k = keys[i];
        if (k) filtered.unshift({ key: k, ts: now });
    }
    store.recentPlayed = filtered.slice(0, RECENT_HISTORY_CAP);
    return store;
}

/**
 * 显式正反馈（红心/收藏）：清除屏蔽并显著提高艺人权重。
 * @param {RoamingFeedbackStore} store
 * @param {any} track
 * @param {number} [now=Date.now()]
 * @returns {RoamingFeedbackStore}
 */
export function applyLikeFeedback(store, track, now = Date.now()) {
    const sig = roamTrackSignature(track);
    if (sig.identityKey) delete store.dislikedSongs[sig.identityKey];
    if (sig.semanticKey) delete store.dislikedSongs[sig.semanticKey];
    const art = ensureArtistEntry(store, sig.artist, now);
    if (art) {
        art.score = Math.min(30, Math.max(3, art.score + 3));
        art.dislikes = 0;
        art.mutedUntil = 0;
        art.updatedAt = now;
    }
    store.stats.likes += 1;
    return store;
}

/**
 * 显式负反馈（不喜欢）：屏蔽当前歌曲（跨源语义同步），并累计艺人冷却。
 * @param {RoamingFeedbackStore} store
 * @param {any} track
 * @param {number} [now=Date.now()]
 * @returns {{ artistMuted: boolean }}
 */
export function applyDislikeFeedback(store, track, now = Date.now()) {
    const sig = roamTrackSignature(track);
    if (sig.identityKey) store.dislikedSongs[sig.identityKey] = now;
    if (sig.semanticKey) store.dislikedSongs[sig.semanticKey] = now;
    const entries = Object.entries(store.dislikedSongs);
    if (entries.length > DISLIKED_CAP) {
        entries.sort((a, b) => b[1] - a[1]);
        store.dislikedSongs = Object.fromEntries(entries.slice(0, DISLIKED_CAP));
    }
    let artistMuted = false;
    const art = ensureArtistEntry(store, sig.artist, now);
    if (art) {
        art.score = Math.max(-30, art.score - 3);
        art.dislikes += 1;
        art.updatedAt = now;
        if (art.dislikes >= 2) {
            art.mutedUntil = now + ARTIST_COOLDOWN_MS;
            artistMuted = true;
        }
    }
    store.stats.dislikes += 1;
    return { artistMuted };
}

/**
 * 隐式收听事件更新：区分自然完播（>=70% 或自然结束）与早跳（<25s 手动跳过）。
 * 注意：取链/播放报错触发的自动跳过不得调用此函数惩罚口味。
 * @param {RoamingFeedbackStore} store
 * @param {{
 *   track: any,
 *   listenedSec: number,
 *   durationSec: number,
 *   reason: 'ended'|'manual-skip'|'dislike'|'error'|'channel-switch',
 *   currentStreak?: number,
 *   now?: number,
 * }} evt
 * @returns {{ kind: 'complete'|'early-skip'|'neutral', nextEarlySkipStreak: number, shouldPivotTaste: boolean }}
 */
export function applyListenOutcome(store, evt) {
    const now = evt.now ?? Date.now();
    const curStreak = Math.max(0, Math.floor(evt.currentStreak || 0));
    const sig = roamTrackSignature(evt.track);
    const listened = Math.max(0, Number(evt.listenedSec) || 0);
    const dur = Math.max(0, Number(evt.durationSec) || 0);

    if (evt.reason === 'error' || evt.reason === 'channel-switch') {
        return { kind: 'neutral', nextEarlySkipStreak: curStreak, shouldPivotTaste: false };
    }

    if (evt.reason === 'ended' || (dur > 0 && listened / dur >= COMPLETE_LISTEN_RATIO)) {
        const art = ensureArtistEntry(store, sig.artist, now);
        if (art) {
            art.score = Math.min(30, art.score + 1);
            art.updatedAt = now;
        }
        store.stats.completions += 1;
        return { kind: 'complete', nextEarlySkipStreak: 0, shouldPivotTaste: false };
    }

    const isEarlySkip = evt.reason === 'manual-skip'
        && listened < EARLY_SKIP_THRESHOLD_SEC
        && (dur === 0 || dur >= EARLY_SKIP_MIN_DURATION_SEC);

    if (isEarlySkip) {
        const art = ensureArtistEntry(store, sig.artist, now);
        if (art) {
            art.score = Math.max(-30, art.score - 1.5);
            art.updatedAt = now;
        }
        store.stats.earlySkips += 1;
        const nextStreak = curStreak + 1;
        return {
            kind: 'early-skip',
            nextEarlySkipStreak: nextStreak,
            shouldPivotTaste: nextStreak >= EARLY_SKIP_PIVOT_STREAK,
        };
    }

    return { kind: 'neutral', nextEarlySkipStreak: 0, shouldPivotTaste: false };
}

/**
 * 确定性伪随机扰动，避免同分候选永久死序；单测可传自定义 random()。
 * @param {() => number} [rng]
 * @returns {number}
 */
function safeRand(rng) {
    return typeof rng === 'function' ? rng() : Math.random();
}

/**
 * 对来自多平台与本地种子的候选池做去重、反厌恶过滤、口味评分与艺人打散。
 * @param {RoamingCandidate[]} rawCandidates
 * @param {{
 *   channelId?: string,
 *   exploreLevel?: 'conservative'|'balanced'|'adventurous',
 *   feedbackStore?: RoamingFeedbackStore,
 *   existingQueue?: any[],
 *   sessionFailedKeys?: Set<string>|string[],
 *   sessionDislikedArtists?: Set<string>|string[],
 *   pivotTasteBoost?: boolean,
 *   limit?: number,
 *   now?: number,
 *   rng?: () => number,
 * }} [ctx]
 * @returns {any[]}
 */
export function rankRoamingCandidates(rawCandidates, ctx = {}) {
    if (!Array.isArray(rawCandidates) || rawCandidates.length === 0) return [];
    const now = ctx.now ?? Date.now();
    const channel = getRoamingChannel(ctx.channelId);
    const store = ctx.feedbackStore || createEmptyFeedbackStore();
    const failed = ctx.sessionFailedKeys instanceof Set
        ? ctx.sessionFailedKeys
        : new Set(Array.isArray(ctx.sessionFailedKeys) ? ctx.sessionFailedKeys : []);
    const sessionMutedArtists = ctx.sessionDislikedArtists instanceof Set
        ? ctx.sessionDislikedArtists
        : new Set(Array.isArray(ctx.sessionDislikedArtists) ? ctx.sessionDislikedArtists : []);
    const limit = Math.max(1, Math.floor(ctx.limit || ROAMING_WINDOW.targetBuffer));
    const exploreMul = ctx.exploreLevel === 'conservative'
        ? 0.55
        : (ctx.exploreLevel === 'adventurous' ? 1.45 : 1.0);
    const pivotExtra = ctx.pivotTasteBoost ? 0.35 : 0;
    const effectiveExplore = Math.min(0.95, channel.exploreRatio * exploreMul + pivotExtra);

    /** @type {Set<string>} */
    const blockedKeys = new Set(Object.keys(store.dislikedSongs));
    const cutoff = now - RECENT_TTL_MS;
    for (const r of store.recentPlayed) {
        if (r && r.ts >= cutoff && r.key) blockedKeys.add(r.key);
    }

    const existing = Array.isArray(ctx.existingQueue) ? ctx.existingQueue : [];
    for (const ex of existing) {
        const s = roamTrackSignature(ex);
        if (s.identityKey) blockedKeys.add(s.identityKey);
        if (s.semanticKey) blockedKeys.add(s.semanticKey);
    }

    /** @type {Array<{ track: any, sig: ReturnType<typeof roamTrackSignature>, score: number, mutedArtist: boolean }>} */
    const scored = [];
    /** @type {Set<string>} */
    const batchSeen = new Set();

    for (let i = 0; i < rawCandidates.length; i++) {
        const raw = rawCandidates[i];
        const track = toRoamingQueueTrack(raw, channel.id);
        if (!track) continue;
        const sig = roamTrackSignature(track);
        const primaryKey = sig.identityKey || sig.semanticKey;
        if (!primaryKey) continue;
        if (failed.has(primaryKey) || (sig.semanticKey && failed.has(sig.semanticKey))) continue;
        if (blockedKeys.has(primaryKey) || (sig.semanticKey && blockedKeys.has(sig.semanticKey))) continue;
        if (batchSeen.has(primaryKey) || (sig.semanticKey && batchSeen.has(sig.semanticKey))) continue;

        batchSeen.add(primaryKey);
        if (sig.semanticKey) batchSeen.add(sig.semanticKey);

        const artEntry = sig.artist ? store.artistAffinity[sig.artist] : undefined;
        const isPersistedMute = Boolean(artEntry && artEntry.mutedUntil > now);
        const isSessionMute = Boolean(sig.artist && sessionMutedArtists.has(sig.artist));

        const base = Number.isFinite(Number(raw?.roamBaseScore)) ? Number(raw?.roamBaseScore) : 5;
        const affinity = artEntry ? artEntry.score : 0;
        const noveltyWeight = effectiveExplore * 6;
        const jitter = safeRand(ctx.rng) * (2.5 + noveltyWeight);
        const affinityWeight = affinity * (1.8 - effectiveExplore * 0.8);
        const mutePenalty = (isPersistedMute || isSessionMute) ? -50 : 0;

        scored.push({
            track,
            sig,
            score: base + affinityWeight + jitter + mutePenalty,
            mutedArtist: isPersistedMute || isSessionMute,
        });
    }

    if (!scored.length) return [];

    // 非极端空池情况下优先剔除仍在冷却期的艺人
    const unmuted = scored.filter((it) => !it.mutedArtist);
    const pool = unmuted.length > 0 ? unmuted : scored;
    pool.sort((a, b) => b.score - a.score);

    // 用尾部窗口强制同歌手 / 同核心歌名至少隔开 MIN_ARTIST_GAP 首
    const tailArtists = existing
        .slice(-MIN_ARTIST_GAP)
        .map((t) => artistKey(t))
        .filter(Boolean);
    const tailTitles = existing
        .slice(-MIN_ARTIST_GAP)
        .map((t) => coreTitle(String(t?.title || t?.song || '')))
        .filter(Boolean);

    /** @type {any[]} */
    const picked = [];
    /** @type {typeof pool} */
    const deferred = [];

    for (const item of pool) {
        if (picked.length >= limit) break;
        const recentArtists = tailArtists.slice(-MIN_ARTIST_GAP);
        const recentTitles = tailTitles.slice(-MIN_ARTIST_GAP);
        const artistClash = Boolean(item.sig.artist && recentArtists.includes(item.sig.artist));
        const titleClash = Boolean(item.sig.titleCore && recentTitles.includes(item.sig.titleCore));
        if (artistClash || titleClash) {
            deferred.push(item);
            continue;
        }
        picked.push(item.track);
        if (item.sig.artist) tailArtists.push(item.sig.artist);
        if (item.sig.titleCore) tailTitles.push(item.sig.titleCore);
    }

    // 候选歌手数量不足时放宽间距，保证不空队列
    for (const item of deferred) {
        if (picked.length >= limit) break;
        picked.push(item.track);
    }

    return picked;
}

/**
 * 裁剪滑窗队列，防止漫游数小时后播放列表膨胀。
 * @param {any[]} queue
 * @param {number} currentIndex
 * @param {number} [maxHistory=ROAMING_WINDOW.maxHistory]
 * @returns {{ queue: any[], currentIndex: number, trimmed: number }}
 */
export function trimRoamingQueueWindow(queue, currentIndex, maxHistory = ROAMING_WINDOW.maxHistory) {
    if (!Array.isArray(queue) || queue.length === 0) {
        return { queue: [], currentIndex: -1, trimmed: 0 };
    }
    const idx = Math.max(0, Math.min(queue.length - 1, Math.floor(currentIndex)));
    const excess = idx - Math.max(0, Math.floor(maxHistory));
    if (excess <= 0) {
        return { queue: queue.slice(), currentIndex: idx, trimmed: 0 };
    }
    return {
        queue: queue.slice(excess),
        currentIndex: idx - excess,
        trimmed: excess,
    };
}

/**
 * 检查当前是否触发低水位补流。
 * @param {number} queueLength
 * @param {number} currentIndex
 * @param {number} [lowWatermark=ROAMING_WINDOW.lowWatermark]
 * @returns {{ remainingAhead: number, needsRefill: boolean, neededCount: number }}
 */
export function evaluateRoamingBuffer(queueLength, currentIndex, lowWatermark = ROAMING_WINDOW.lowWatermark) {
    const len = Math.max(0, Math.floor(queueLength || 0));
    const idx = Math.max(-1, Math.floor(currentIndex ?? -1));
    const remainingAhead = idx >= 0 ? Math.max(0, len - 1 - idx) : len;
    const needsRefill = remainingAhead <= lowWatermark;
    const neededCount = Math.max(0, ROAMING_WINDOW.targetBuffer - remainingAhead);
    return { remainingAhead, needsRefill, neededCount };
}
