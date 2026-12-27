/* ============================================================
 * utils/recencyWeight.js — 推荐曲目近期播放降权与新鲜度重排
 *
 * 结合 aria_recent_history、aria_boot_played_ts_v1 与 aria_play_stats 播放次数，
 * 为每一首候选曲目计算连续新鲜度权重 (0, 1]：
 *   · 2 小时内刚听过 → ×0.025（几乎沉底）
 *   · 2~6 小时       → ×0.07
 *   · 6~24 小时      → ×0.15
 *   · 24~72 小时     → ×0.30
 *   · 3~7 天         → ×0.55
 *   · 7~14 天        → ×0.80
 *   · >14 天或未听过 → ×1.00
 *   · 叠加历史播放次数衰减：× 1 / (1 + min(count, 12) * 0.16)
 *
 * 仅重排先后顺序，绝不误删曲目（歌少时仍完整保留）。
 * ============================================================ */

import { logCatch } from '../services/log.js';

const RECENT_HISTORY_KEY = 'aria_recent_history';
const BOOT_PLAYED_TS_KEY = 'aria_boot_played_ts_v1';
const PLAY_STATS_KEY = 'aria_play_stats';
const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * 归一化曲目识别键（支持跨平台同曲合并降权）
 * @param {any} track
 * @returns {string[]}
 */
export function trackRecencyKeys(track) {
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
    const rawArtist = String(track.artist || track.singer || '')
        .split(/\s*(?:\/|、|,|&|feat\.?|ft\.?|×|x\s+)\s*/i)[0] || '';
    const artist = rawArtist
        .toLowerCase()
        .replace(/[\s\-_.,!?;:'"·，。！？、/]+/g, '')
        .trim();
    if (title) keys.push(`sig:${title}|${artist}`);
    return keys;
}

/**
 * 构建当前用户的近期播放时间戳与累计次数索引
 * @param {number} [nowMs]
 */
export function buildRecencyIndex(nowMs = Date.now()) {
    /** @type {Map<string, number>} */
    const lastPlayed = new Map();
    /** @type {Map<string, number>} */
    const playCount = new Map();

    /** @param {string} k @param {number} ts */
    const putTs = (k, ts) => {
        if (!k || !Number.isFinite(ts) || ts <= 0) return;
        const ms = ts < 1e12 ? ts * 1000 : ts;
        if (ms > nowMs + DAY_MS) return;
        const prev = lastPlayed.get(k) || 0;
        if (ms > prev) lastPlayed.set(k, ms);
    };
    /** @param {string} k @param {number} n */
    const putCount = (k, n) => {
        if (!k || !Number.isFinite(n) || n <= 0) return;
        const prev = playCount.get(k) || 0;
        if (n > prev) playCount.set(k, n);
    };

    try {
        if (typeof localStorage !== 'undefined') {
            const bootRaw = JSON.parse(localStorage.getItem(BOOT_PLAYED_TS_KEY) || '{}');
            if (bootRaw && typeof bootRaw === 'object') {
                for (const [k, v] of Object.entries(bootRaw)) putTs(k, Number(v));
            }
        }
    } catch (e) { logCatch('recencyWeight', e); }

    try {
        if (typeof localStorage !== 'undefined') {
            const recRaw = JSON.parse(localStorage.getItem(RECENT_HISTORY_KEY) || '[]');
            if (Array.isArray(recRaw)) {
                for (const item of recRaw) {
                    if (!item || typeof item !== 'object') continue;
                    const ts = Number(item.playedAt || item.ts || item.time || item.timestamp || 0);
                    for (const k of trackRecencyKeys(item)) {
                        putTs(k, ts);
                        putCount(k, 1);
                    }
                }
            }
        }
    } catch (e) { logCatch('recencyWeight', e); }

    try {
        if (typeof localStorage !== 'undefined') {
            const statsRaw = JSON.parse(localStorage.getItem(PLAY_STATS_KEY) || 'null');
            const songs = statsRaw && typeof statsRaw === 'object' && statsRaw.songs && typeof statsRaw.songs === 'object'
                ? Object.values(statsRaw.songs)
                : [];
            for (const s of songs) {
                if (!s || typeof s !== 'object') continue;
                const ts = Number(s.lastAt || s.lastPlayedAt || s.ts || 0);
                const n = Number(s.n || s.count || 0);
                for (const k of trackRecencyKeys(s)) {
                    putTs(k, ts);
                    putCount(k, n);
                }
            }
        }
    } catch (e) { logCatch('recencyWeight', e); }

    return { nowMs, lastPlayed, playCount };
}

/**
 * 计算单首曲目的新鲜度权重（越高越靠前，范围 0.008 ~ 1.0）
 * @param {any} track
 * @param {{ nowMs: number, lastPlayed: Map<string, number>, playCount: Map<string, number> }} index
 * @returns {number}
 */
export function getTrackRecencyWeight(track, index) {
    const keys = trackRecencyKeys(track);
    let lastTs = 0;
    let count = 0;
    for (const k of keys) {
        const ts = index.lastPlayed.get(k) || 0;
        if (ts > lastTs) lastTs = ts;
        const c = index.playCount.get(k) || 0;
        if (c > count) count = c;
    }

    let timeWeight = 1.0;
    if (lastTs > 0) {
        const ageMs = Math.max(0, index.nowMs - lastTs);
        if (ageMs < 2 * HOUR_MS) timeWeight = 0.025;
        else if (ageMs < 6 * HOUR_MS) timeWeight = 0.07;
        else if (ageMs < DAY_MS) timeWeight = 0.15;
        else if (ageMs < 3 * DAY_MS) timeWeight = 0.30;
        else if (ageMs < 7 * DAY_MS) timeWeight = 0.55;
        else if (ageMs < 14 * DAY_MS) timeWeight = 0.80;
    }

    const repeatDecay = count > 0 ? 1 / (1 + Math.min(count, 12) * 0.16) : 1.0;
    return Math.max(0.008, timeWeight * repeatDecay);
}

/** @param {string} str */
function stableHash01(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h / 4294967296;
}

/**
 * 按近期播放降权 + 轻量随机扰动重排推荐列表
 * @template T
 * @param {T[]} items
 * @param {{ deterministic?: boolean, seed?: string }} [opts]
 * @returns {T[]}
 */
export function rerankByFreshness(items, opts = {}) {
    if (!Array.isArray(items) || items.length <= 1) return Array.isArray(items) ? items.slice() : [];
    const index = buildRecencyIndex();
    const daySalt = opts.seed || (() => {
        const d = new Date(index.nowMs);
        return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    })();
    const deterministic = Boolean(opts.deterministic);

    return items
        .map((item, i) => {
            const w = getTrackRecencyWeight(item, index);
            const keys = trackRecencyKeys(item);
            const rnd = deterministic
                ? stableHash01(`${daySalt}|${keys[0] || i}|${i}`)
                : Math.random();
            /* 新鲜曲目得分分布在 [0.45, 1.0]；刚听过的曲目压到 [0.01, 0.15]，仍保留少量变化 */
            const score = w * (0.45 + rnd * 0.55);
            return { item, score };
        })
        .sort((a, b) => b.score - a.score)
        .map((x) => x.item);
}
