/* ============================================================
 * core/director/store.js — AI 导演本地记忆库与安全导入导出
 *
 * 衍生自 MIT 许可的 all-mode-director (Copyright (c) 2026 pomepii / wittyfunn)
 * 支持注入内存 storage 做无 DOM 单元测试；兼容导入 Folia 版 mod-data.json。
 * 最多记忆 600 首歌曲的简报与决策，记录口味、动态模式画像、compat 与 token 用量。
 * ============================================================ */
import { emptyTaste, normalizeTaste } from './taste.js';

export const DIRECTOR_STORAGE_KEY = 'aria_ai_director_v1';
export const MAX_SONGS = 600;
const REASON_MAX = 60;
const RECENT_MAX = 6;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const DEFAULT_DIRECTOR_CONFIG = Object.freeze({
    enabled: false,
    autoTune: true,
    controlPulse: true,
    switchInGapOnly: true,
    prefetchNext: true,
    autoProfileMods: true,
    respectManualOverride: true,
    useCustomEndpoint: false,
    customProvider: 'openai',
    customBaseUrl: '',
    customModel: '',
    customApiKey: '',
    thinkingMethod: 'auto',
});

function defaultStorage() {
    try {
        if (typeof globalThis !== 'undefined' && globalThis.localStorage) return globalThis.localStorage;
    } catch { /* 隐私模式忽略 */ }
    return null;
}

const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

function emptyData() {
    return {
        v: 1,
        config: { ...DEFAULT_DIRECTOR_CONFIG },
        songs: {},
        order: [],
        taste: emptyTaste(),
        modeProfiles: {},
        recentModes: [],
        compat: {},
        usage: { calls: 0, input: 0, output: 0, cached: 0, reasoning: 0 },
    };
}

function hydrateData(raw) {
    const base = emptyData();
    if (!isObj(raw)) return base;
    if (isObj(raw.config)) {
        for (const [k, def] of Object.entries(DEFAULT_DIRECTOR_CONFIG)) {
            if (typeof def === 'boolean' && typeof raw.config[k] === 'boolean') base.config[k] = raw.config[k];
            else if (typeof def === 'string' && typeof raw.config[k] === 'string') base.config[k] = raw.config[k];
        }
    }
    if (isObj(raw.songs)) {
        for (const [k, v] of Object.entries(raw.songs)) {
            if (FORBIDDEN_KEYS.has(k) || !isObj(v)) continue;
            base.songs[k] = v;
        }
    }
    base.order = Array.isArray(raw.order)
        ? raw.order.filter((k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(base.songs, k))
        : Object.keys(base.songs);
    base.taste = normalizeTaste(raw.taste);
    if (isObj(raw.modeProfiles)) {
        for (const [k, v] of Object.entries(raw.modeProfiles)) {
            if (!FORBIDDEN_KEYS.has(k) && isObj(v)) base.modeProfiles[k] = v;
        }
    }
    base.recentModes = Array.isArray(raw.recentModes)
        ? raw.recentModes.filter((m) => typeof m === 'string').slice(-RECENT_MAX)
        : [];
    if (isObj(raw.compat)) {
        for (const [k, v] of Object.entries(raw.compat)) {
            if (!FORBIDDEN_KEYS.has(k) && isObj(v)) base.compat[k] = v;
        }
    }
    if (isObj(raw.usage)) {
        for (const k of ['calls', 'input', 'output', 'cached', 'reasoning']) {
            base.usage[k] = Math.max(0, Number(raw.usage[k]) || 0);
        }
    }
    return base;
}

/** 解析本模组或 Folia all-mode-director / lyric-ai-director 的导出 JSON */
export function parseImportedMemory(raw) {
    if (!isObj(raw)) return null;
    /** @type {Array<{ key: string, b: any, d: any, at: number }>} */
    const songs = [];
    let legacy = 0;

    // 1. Aria 原生导出格式
    if (isObj(raw.songs)) {
        for (const [key, val] of Object.entries(raw.songs)) {
            if (FORBIDDEN_KEYS.has(key) || !isObj(val)) continue;
            if (!val.b && !val.d && !val.u) continue;
            songs.push({ key, b: isObj(val.b) ? val.b : null, d: isObj(val.d) ? val.d : null, u: isObj(val.u) ? val.u : null, at: Number(val.bAt ?? val.d?.at ?? val.u?.at) || 0 });
        }
    }

    // 2. 兼容 Folia all-mode-director (`song:*`) 与 lyric-ai-director (`decisions:*`)
    for (const [key, val] of Object.entries(raw)) {
        if (FORBIDDEN_KEYS.has(key) || !isObj(val)) continue;
        if (key.startsWith('song:')) {
            const brief = isObj(val.b) && val.b.summary ? val.b : null;
            const plan = isObj(val.d) && typeof val.d.mode === 'string'
                ? val.d
                : (isObj(val.u) && typeof val.u.mode === 'string'
                    ? { mode: val.u.mode, params: val.u.params || {}, reason: '导入的手动选择', confidence: 0, at: val.u.at }
                    : null);
            if (!brief && !plan) continue;
            songs.push({ key: key.slice(5), b: brief, d: plan, at: Number(val.bAt ?? val.d?.at ?? val.u?.at) || 0 });
        } else if (key.startsWith('decisions:') && typeof val.mode === 'string') {
            legacy += 1;
            const parts = key.slice(10).split(':');
            const normKey = parts[0] === 'online' && parts.length >= 3 ? parts.slice(1).join(':') : key.slice(10);
            songs.push({
                key: normKey,
                b: null,
                d: { mode: val.mode, params: isObj(val.params) ? val.params : {}, reason: String(val.reason || '').slice(0, REASON_MAX), confidence: 0, at: Number(val.at) || 0 },
                at: Number(val.at) || 0,
            });
        }
    }

    const taste = isObj(raw.taste) && Array.isArray(raw.taste.items) ? raw.taste : null;
    const modeProfiles = isObj(raw.modeProfiles) ? raw.modeProfiles : null;
    const recent = Array.isArray(raw.recentModes)
        ? raw.recentModes.filter((m) => typeof m === 'string')
        : (Array.isArray(raw.recent) ? raw.recent.filter((m) => typeof m === 'string') : null);
    if (!songs.length && !taste && !modeProfiles && !recent) return null;
    return { songs, taste, modeProfiles, recent, legacy };
}

/**
 * 创建导演本地仓库
 * @param {Storage | { getItem: (k:string)=>string|null, setItem: (k:string,v:string)=>void } | null} [storageOverride]
 */
export function createDirectorStore(storageOverride) {
    const st = storageOverride === undefined ? defaultStorage() : storageOverride;
    let data = emptyData();
    try {
        const raw = st?.getItem?.(DIRECTOR_STORAGE_KEY);
        if (raw) data = hydrateData(JSON.parse(raw));
    } catch { /* 存储损坏时回落空态 */ }

    const save = () => {
        try { st?.setItem?.(DIRECTOR_STORAGE_KEY, JSON.stringify(data)); } catch { /* 配额或隐私模式忽略 */ }
    };

    const touchSongOrder = (key) => {
        data.order = data.order.filter((k) => k !== key);
        data.order.push(key);
        while (data.order.length > MAX_SONGS) {
            const oldest = data.order.shift();
            if (oldest) delete data.songs[oldest];
        }
    };

    return {
        getConfig: () => ({ ...data.config }),
        setConfig(patch) {
            if (!isObj(patch)) return;
            for (const [k, def] of Object.entries(DEFAULT_DIRECTOR_CONFIG)) {
                if (typeof def === 'boolean' && typeof patch[k] === 'boolean') data.config[k] = patch[k];
                else if (typeof def === 'string' && typeof patch[k] === 'string') data.config[k] = patch[k];
            }
            save();
        },
        getSong: (key) => (key && Object.prototype.hasOwnProperty.call(data.songs, key) ? data.songs[key] : null),
        setSong(key, patch) {
            if (!key || FORBIDDEN_KEYS.has(key)) return;
            const prev = data.songs[key] || {};
            data.songs[key] = { ...prev, ...patch };
            touchSongOrder(key);
            save();
        },
        deleteSong(key) {
            if (!key || !Object.prototype.hasOwnProperty.call(data.songs, key)) return;
            delete data.songs[key];
            data.order = data.order.filter((k) => k !== key);
            save();
        },
        clearSongs() {
            data.songs = {};
            data.order = [];
            save();
        },
        songCount: () => data.order.length,
        getTaste: () => data.taste,
        setTaste(nextTaste) {
            data.taste = normalizeTaste(nextTaste);
            save();
        },
        getModeProfile: (id) => (id && Object.prototype.hasOwnProperty.call(data.modeProfiles, id) ? data.modeProfiles[id] : null),
        setModeProfile(id, profile) {
            if (!id || FORBIDDEN_KEYS.has(id) || !isObj(profile)) return;
            data.modeProfiles[id] = profile;
            save();
        },
        profileCount: () => Object.keys(data.modeProfiles).length,
        getRecentModes: () => [...data.recentModes],
        pushRecentMode(modeId) {
            if (!modeId) return;
            data.recentModes = [...data.recentModes.filter((m) => m !== modeId), modeId].slice(-RECENT_MAX);
            save();
        },
        getCompat: (key) => (key && Object.prototype.hasOwnProperty.call(data.compat, key) ? data.compat[key] : {}),
        setCompat(key, record) {
            if (!key || FORBIDDEN_KEYS.has(key) || !isObj(record)) return;
            data.compat[key] = record;
            save();
        },
        getUsage: () => ({ ...data.usage }),
        addUsage(u) {
            if (!isObj(u)) return;
            data.usage.calls += 1;
            data.usage.input += Number(u.input) || 0;
            data.usage.output += Number(u.output) || 0;
            data.usage.cached += Number(u.cached) || 0;
            data.usage.reasoning += Number(u.reasoning) || 0;
            save();
        },
        resetUsage() {
            data.usage = { calls: 0, input: 0, output: 0, cached: 0, reasoning: 0 };
            save();
        },
        /** 导出不含任何 API Key 的记忆包 */
        exportData() {
            return {
                format: 'aria-ai-director',
                version: 1,
                exportedAt: new Date().toISOString(),
                songs: data.songs,
                taste: data.taste,
                modeProfiles: data.modeProfiles,
                recentModes: data.recentModes,
            };
        },
        /** 合并导入（跳过原型污染键，返回统计） */
        importData(raw) {
            const parsed = parseImportedMemory(raw);
            if (!parsed) return { ok: false, error: '无法识别的记忆文件格式' };
            let added = 0;
            for (const s of parsed.songs) {
                if (!s.key || FORBIDDEN_KEYS.has(s.key)) continue;
                const prev = data.songs[s.key] || {};
                data.songs[s.key] = {
                    ...prev,
                    ...(s.b ? { b: s.b, bAt: s.at || Date.now() } : {}),
                    ...(s.d ? { d: s.d } : {}),
                    ...(s.u ? { u: s.u } : {}),
                };
                touchSongOrder(s.key);
                added += 1;
            }
            if (parsed.taste) {
                const merged = [...data.taste.items];
                for (const item of parsed.taste.items) {
                    if (!isObj(item) || !item.k) continue;
                    const idx = merged.findIndex((x) => x.k === item.k);
                    if (idx >= 0) merged[idx] = item;
                    else merged.push(item);
                }
                data.taste = normalizeTaste({ v: 1, items: merged.slice(-30) });
            }
            let profAdded = 0;
            if (parsed.modeProfiles) {
                for (const [k, v] of Object.entries(parsed.modeProfiles)) {
                    if (FORBIDDEN_KEYS.has(k) || !isObj(v) || !v.host) continue;
                    data.modeProfiles[k] = v;
                    profAdded += 1;
                }
            }
            if (parsed.recent?.length) {
                data.recentModes = [...new Set([...data.recentModes, ...parsed.recent])].slice(-RECENT_MAX);
            }
            save();
            return { ok: true, songs: added, profiles: profAdded, legacy: parsed.legacy };
        },
    };
}
