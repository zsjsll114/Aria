/* ============================================================
 * harmonicSort.js — Harmonic Automix 2.0（Camelot 调性轮 + BPM 顺滑队列重排）
 *
 * 纯算法 + 轻量本地缓存模块，零 DOM 依赖，可独立单测。
 * 支持：
 *   - Camelot Wheel 调性解析与最短圆周调性距离
 *   - BPM 直接 / 倍速 / 半速平滑过渡代价
 *   - 贪心最短路径队列重排（当前播放曲目固定为起点）
 *   - 跨音源曲目调性/BPM 元数据缓存（与 AI 曲目解析、高潮检测互通）
 * ============================================================ */

const STORAGE_KEY = 'aria_harmonic_meta_v1';
const MAX_CACHE_ENTRIES = 600;

/**
 * @typedef {{ num: number, letter: 'A'|'B' }} CamelotKey
 * @typedef {{ bpm?: number, camelot?: string, keyLabel?: string, energy?: number, updatedAt?: number }} TrackHarmonicMeta
 * @typedef {{
 *   sortedPlaylist: any[],
 *   newCurrentIndex: number,
 *   analyzedCount: number,
 *   avgTransitionCost: number,
 *   smoothnessScore: number
 * }} HarmonicSortResult
 */

/**
 * 解析 Camelot 调性码（如 "8A", "12B", "1a"）。
 * @param {string|null|undefined} raw
 * @returns {CamelotKey|null}
 */
export function parseCamelotKey(raw) {
    if (!raw || typeof raw !== 'string') return null;
    const m = raw.trim().toUpperCase().match(/^(\d{1,2})\s*([AB])$/);
    if (!m) return null;
    const num = parseInt(m[1] || '0', 10);
    const letter = m[2] === 'B' ? 'B' : 'A';
    if (!Number.isInteger(num) || num < 1 || num > 12) return null;
    return { num, letter };
}

/**
 * 计算两个 Camelot 调性之间的和谐混音距离（越小越和谐）。
 * 0 = 同调，0.5 = 关系大小调（8A <-> 8B），1.0 = 相邻纯五度（8A <-> 7A/9A）。
 * @param {string|CamelotKey|null|undefined} a
 * @param {string|CamelotKey|null|undefined} b
 * @returns {number|null}
 */
export function camelotDistance(a, b) {
    const ka = typeof a === 'string' ? parseCamelotKey(a) : a;
    const kb = typeof b === 'string' ? parseCamelotKey(b) : b;
    if (!ka || !kb) return null;
    const rawDiff = Math.abs(ka.num - kb.num);
    const wheelDist = Math.min(rawDiff, 12 - rawDiff);
    if (wheelDist === 0) {
        return ka.letter === kb.letter ? 0 : 0.5;
    }
    if (ka.letter === kb.letter) {
        return wheelDist;
    }
    /* 跨大小调 + 轮位偏移：加 1.2 的调式切换代价 */
    return wheelDist + 1.2;
}

/**
 * 计算两首曲目 BPM 过渡代价（自动兼容半速/倍速 DJ 混音）。
 * 返回 0..6 之间的平滑代价值。
 * @param {number|null|undefined} bpmA
 * @param {number|null|undefined} bpmB
 * @returns {number|null}
 */
export function bpmTransitionCost(bpmA, bpmB) {
    const a = Number(bpmA);
    const b = Number(bpmB);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a < 40 || b < 40) return null;
    const candidates = [b, b * 2, b * 0.5];
    let bestPct = Infinity;
    for (const c of candidates) {
        const pct = Math.abs(c - a) / Math.max(a, 1);
        if (pct < bestPct) bestPct = pct;
    }
    /* 3% 内几乎无缝（<0.5），10% 约 1.8，>=35% 封顶 6 */
    return Math.min(6, bestPct * 18);
}

/**
 * 计算曲目 A → B 的综合和谐过渡代价。
 * @param {TrackHarmonicMeta|null|undefined} metaA
 * @param {TrackHarmonicMeta|null|undefined} metaB
 * @returns {number}
 */
export function harmonicTransitionCost(metaA, metaB) {
    const keyDist = camelotDistance(metaA?.camelot, metaB?.camelot);
    const bpmCost = bpmTransitionCost(metaA?.bpm, metaB?.bpm);
    const hasEnergy = Number.isFinite(Number(metaA?.energy)) && Number.isFinite(Number(metaB?.energy));
    const energyCost = hasEnergy ? Math.abs(Number(metaA?.energy) - Number(metaB?.energy)) * 2.0 : 0;

    if (keyDist === null && bpmCost === null) return 4.5;
    let total = 0;
    let weight = 0;
    if (keyDist !== null) {
        total += keyDist * 2.2;
        weight += 2.2;
    }
    if (bpmCost !== null) {
        total += bpmCost * 1.1;
        weight += 1.1;
    }
    if (hasEnergy) {
        total += energyCost * 0.6;
        weight += 0.6;
    }
    return weight > 0 ? total / (weight / 3.0) : 4.5;
}

/**
 * 归一化曲目键名（跨平台统一匹配歌名 + 歌手）。
 * @param {any} track
 * @returns {string}
 */
export function harmonicTrackKey(track) {
    if (!track || typeof track !== 'object') return '';
    const title = String(track.title || track.song || track.name || '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
    const artist = String(track.artist || track.singer || '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
    if (!title) return String(track.id || track.mid || track.url || '');
    return `${title}|${artist}`;
}

/**
 * 读取本地缓存的全部曲目调性/BPM 元数据表。
 * @returns {Record<string, TrackHarmonicMeta>}
 */
export function loadHarmonicMetaMap() {
    try {
        if (typeof localStorage === 'undefined') return {};
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

/**
 * 读取单首曲目的调性/BPM 缓存。
 * @param {any} track
 * @returns {TrackHarmonicMeta|null}
 */
export function getTrackHarmonicMeta(track) {
    const key = harmonicTrackKey(track);
    if (!key) return null;
    const map = loadHarmonicMetaMap();
    return map[key] || null;
}

/**
 * 写入或合并单首曲目的调性/BPM 元数据。
 * @param {any} track
 * @param {TrackHarmonicMeta} patch
 * @returns {void}
 */
export function saveTrackHarmonicMeta(track, patch) {
    const key = harmonicTrackKey(track);
    if (!key || !patch || typeof patch !== 'object') return;
    try {
        if (typeof localStorage === 'undefined') return;
        const map = loadHarmonicMetaMap();
        const prev = map[key] || {};
        /** @type {TrackHarmonicMeta} */
        const next = {
            ...prev,
            updatedAt: Date.now(),
        };
        if (Number.isFinite(Number(patch.bpm)) && Number(patch.bpm) >= 40) {
            next.bpm = Math.round(Number(patch.bpm));
        }
        if (patch.camelot && parseCamelotKey(patch.camelot)) {
            next.camelot = patch.camelot.trim().toUpperCase();
        }
        if (patch.keyLabel) {
            next.keyLabel = String(patch.keyLabel).trim();
        }
        if (Number.isFinite(Number(patch.energy))) {
            next.energy = Math.max(0, Math.min(1, Number(patch.energy)));
        }
        map[key] = next;
        const keys = Object.keys(map);
        if (keys.length > MAX_CACHE_ENTRIES) {
            keys.sort((a, b) => (map[a]?.updatedAt || 0) - (map[b]?.updatedAt || 0));
            for (let i = 0; i < keys.length - MAX_CACHE_ENTRIES; i++) {
                const k = keys[i];
                if (k) delete map[k];
            }
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
    } catch {
        /* 隐私模式或存储配额满时静默忽略 */
    }
}

/**
 * 按 Camelot 调性轮 + BPM 连续性贪心重排播放队列。
 * 当前播放曲目固定为起点（重排后置于索引 0），后续曲目依次选择和谐代价最小的下一首。
 * @param {any[]} playlist
 * @param {number} [currentIndex]
 * @param {Record<string, TrackHarmonicMeta>} [metaMap]
 * @returns {HarmonicSortResult}
 */
export function sortQueueHarmonically(playlist, currentIndex = 0, metaMap = loadHarmonicMetaMap()) {
    const list = Array.isArray(playlist) ? playlist.slice() : [];
    if (list.length <= 2) {
        return {
            sortedPlaylist: list,
            newCurrentIndex: Math.max(0, Math.min(list.length - 1, currentIndex || 0)),
            analyzedCount: 0,
            avgTransitionCost: 0,
            smoothnessScore: 100,
        };
    }

    const safeCur = Number.isInteger(currentIndex) && currentIndex >= 0 && currentIndex < list.length
        ? currentIndex
        : 0;

    /** @param {any} track @returns {TrackHarmonicMeta} */
    const metaOf = (track) => {
        const cached = metaMap[harmonicTrackKey(track)] || {};
        /** @type {TrackHarmonicMeta} */
        const out = {};
        const bpm = (track && typeof track === 'object' && Number(track.bpm)) || cached.bpm;
        if (typeof bpm === 'number' && Number.isFinite(bpm) && bpm > 0) out.bpm = bpm;
        const camelot = (track && typeof track === 'object' && typeof track.camelot === 'string' && track.camelot) || cached.camelot;
        if (typeof camelot === 'string' && camelot) out.camelot = camelot;
        const rawEnergy = (track && typeof track === 'object' && track.energy !== undefined) ? Number(track.energy) : cached.energy;
        if (typeof rawEnergy === 'number' && Number.isFinite(rawEnergy)) out.energy = rawEnergy;
        return out;
    };

    const metas = list.map((t) => metaOf(t));
    let analyzedCount = 0;
    for (const m of metas) {
        if (m.camelot || m.bpm) analyzedCount++;
    }

    const used = new Uint8Array(list.length);
    /** @type {number[]} */
    const order = [safeCur];
    used[safeCur] = 1;
    let totalCost = 0;
    let transitions = 0;

    for (let step = 1; step < list.length; step++) {
        const prevIdx = order[order.length - 1] ?? 0;
        const prevMeta = metas[prevIdx];
        let bestIdx = -1;
        let bestCost = Infinity;

        for (let i = 0; i < list.length; i++) {
            if (used[i]) continue;
            const m = metas[i];
            let cost = harmonicTransitionCost(prevMeta, m);
            /* 优先把已解析出调性/BPM 的曲目连在一起，避免未解析曲目打断顺滑链 */
            if (!m?.camelot && !m?.bpm) {
                cost += 1.5;
            }
            if (cost < bestCost) {
                bestCost = cost;
                bestIdx = i;
            }
        }
        if (bestIdx < 0) break;
        used[bestIdx] = 1;
        order.push(bestIdx);
        totalCost += bestCost;
        transitions++;
    }

    const sortedPlaylist = order.map((idx) => list[idx]);
    const avgCost = transitions > 0 ? totalCost / transitions : 0;
    const smoothnessScore = Math.max(0, Math.min(100, Math.round(100 - avgCost * 12)));

    return {
        sortedPlaylist,
        newCurrentIndex: 0,
        analyzedCount,
        avgTransitionCost: Math.round(avgCost * 100) / 100,
        smoothnessScore,
    };
}
