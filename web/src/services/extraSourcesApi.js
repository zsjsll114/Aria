/* ============================================================
 * services/extraSourcesApi.js — 全 11 平台音源注册表与按需调用客户端
 *
 * 与后端 extra_sources.py (/api/sources/*) 配套：
 *  · 管理 11 个平台的启用开关（关闭即停后台进程，避免占资源）
 *  · 所有新增平台严格走本机 GitHub 仓库侧车或用户自建服务器，不走公网第三方源
 * ============================================================ */
import { logCatch } from './log.js';

const TAG = 'extraSourcesApi';
const REGISTRY_TTL_MS = 4000;

/** @typedef {'netease'|'kugou'|'qq'|'bodian'|'ytmusic'|'spotify'|'qishui'|'apple'|'feiniu'|'lx'|'navidrome'} MusicPlatformId */
/** @typedef {'bodian'|'ytmusic'|'spotify'|'qishui'|'apple'|'feiniu'|'lx'|'navidrome'} ExtraSourceId */

/**
 * @typedef {Object} PlatformStatusItem
 * @property {MusicPlatformId} id
 * @property {string} label
 * @property {'main'|'server'} group
 * @property {string} kind
 * @property {number} port
 * @property {boolean} zeroProcess
 * @property {string} repo
 * @property {string} caps
 * @property {boolean} enabled
 * @property {boolean} installed
 * @property {boolean} alive
 * @property {boolean} starting
 * @property {boolean} loggedIn
 * @property {string} nickname
 * @property {string} error
 * @property {Record<string, any>} config
 * @property {Record<string, any>} [extra]
 */

/** @type {readonly ExtraSourceId[]} */
export const EXTRA_SOURCE_IDS = Object.freeze([
    'bodian',
    'ytmusic',
    'spotify',
    'qishui',
    'apple',
    'feiniu',
    'lx',
    'navidrome',
]);

/** @type {readonly MusicPlatformId[]} */
export const ALL_PLATFORM_IDS = Object.freeze([
    'netease',
    'kugou',
    'qq',
    'bodian',
    'ytmusic',
    'spotify',
    'qishui',
    'apple',
    'feiniu',
    'lx',
    'navidrome',
]);

/** @type {Record<string, string>} */
export const EXTRA_SOURCE_LABELS = Object.freeze({
    bodian: '波点音乐',
    ytmusic: 'YouTube Music',
    spotify: 'Spotify',
    qishui: '汽水音乐',
    apple: 'Apple Music',
    feiniu: '飞牛音乐',
    lx: '洛雪音源',
    navidrome: 'Navidrome',
});

const EXTRA_SET = new Set(EXTRA_SOURCE_IDS);

/**
 * 判断音源键是否为新增本机/自建扩展平台。
 * @param {unknown} src
 * @returns {src is ExtraSourceId}
 */
export function isExtraSource(src) {
    return typeof src === 'string' && EXTRA_SET.has(/** @type {ExtraSourceId} */ (src.trim().toLowerCase()));
}

/** @type {PlatformStatusItem[] | null} */
let _registryCache = null;
let _registryAt = 0;
/** @type {Promise<PlatformStatusItem[]> | null} */
let _registryInflight = null;

function notifySourcesChanged() {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        try {
            window.dispatchEvent(new CustomEvent('aria-sources-changed', {
                detail: { platforms: _registryCache || [] },
            }));
        } catch (e) { logCatch(TAG, e); }
    }
}

export function invalidateSourceRegistryCache() {
    _registryCache = null;
    _registryAt = 0;
}

/**
 * 同步读取最近一次缓存的平台列表（首帧渲染不阻塞）。
 * @returns {PlatformStatusItem[]}
 */
export function getCachedSourceRegistry() {
    return Array.isArray(_registryCache) ? _registryCache : [];
}

/**
 * 同步判断某平台在最近缓存中是否已启用（未知时核心三平台默认 true、其余默认 false）。
 * @param {string} id
 * @returns {boolean}
 */
export function isPlatformEnabledCached(id) {
    const key = id === 'tencent' ? 'qq' : String(id || '').trim().toLowerCase();
    if (_registryCache) {
        const hit = _registryCache.find((p) => p.id === key);
        if (hit) return Boolean(hit.enabled);
    }
    return key === 'netease' || key === 'qq' || key === 'kugou';
}

/**
 * 通用 JSON 请求封装（带超时与安全降级）。
 * @param {string} url
 * @param {{ method?: string, body?: unknown, timeoutMs?: number }} [opts]
 * @returns {Promise<Record<string, any>>}
 */
async function apiJson(url, opts = {}) {
    if (typeof fetch !== 'function') return { ok: false, err: '当前环境不支持网络请求' };
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), opts.timeoutMs || 15000);
    try {
        /** @type {RequestInit} */
        const init = {
            method: opts.method || 'GET',
            signal: ctl.signal,
        };
        if (opts.body !== undefined) {
            init.headers = { 'Content-Type': 'application/json' };
            init.body = JSON.stringify(opts.body);
        }
        const res = await fetch(url, init);
        const data = await res.json().catch(() => null);
        if (data && typeof data === 'object') return /** @type {Record<string, any>} */ (data);
        return { ok: false, err: `HTTP ${res.status}` };
    } catch (e) {
        logCatch(TAG, e);
        return { ok: false, err: '本地服务请求失败或超时' };
    } finally {
        clearTimeout(timer);
    }
}

/**
 * 拉取全部 11 个平台的实时状态与配置（带并发合并与短缓存）。
 * @param {boolean} [force]
 * @returns {Promise<PlatformStatusItem[]>}
 */
export async function fetchSourceRegistry(force = false) {
    const now = Date.now();
    if (!force && _registryCache && now - _registryAt < REGISTRY_TTL_MS) {
        return _registryCache;
    }
    if (_registryInflight) return _registryInflight;
    _registryInflight = (async () => {
        const res = await apiJson('/api/sources/registry', { timeoutMs: 12000 });
        if (res.ok && Array.isArray(res.platforms)) {
            _registryCache = /** @type {PlatformStatusItem[]} */ (res.platforms);
            _registryAt = Date.now();
            notifySourcesChanged();
            return _registryCache;
        }
        return _registryCache || [];
    })();
    try {
        return await _registryInflight;
    } finally {
        _registryInflight = null;
    }
}

/**
 * 开关指定平台（后端立即按需启动或杀进程释放资源）。
 * @param {string} id
 * @param {boolean} enabled
 * @returns {Promise<Record<string, any>>}
 */
export async function togglePlatformSource(id, enabled) {
    const res = await apiJson(`/api/sources/${encodeURIComponent(id)}/toggle`, {
        method: 'POST',
        body: { enabled: Boolean(enabled) },
        timeoutMs: 20000,
    });
    invalidateSourceRegistryCache();
    await fetchSourceRegistry(true);
    return res;
}

/**
 * 保存平台配置（服务器地址 / 代理 / Token / Cookie 等）。
 * @param {string} id
 * @param {Record<string, unknown>} patch
 * @returns {Promise<Record<string, any>>}
 */
export async function savePlatformConfig(id, patch) {
    const res = await apiJson(`/api/sources/${encodeURIComponent(id)}/config`, {
        method: 'POST',
        body: patch,
        timeoutMs: 18000,
    });
    invalidateSourceRegistryCache();
    await fetchSourceRegistry(true);
    return res;
}

/**
 * 通过本机扩展源搜索歌曲（绝不走公网第三方代理）。
 * @param {ExtraSourceId} id
 * @param {string} query
 * @param {number} [page]
 * @param {number} [limit]
 * @returns {Promise<{ ok: boolean, list: any[], hasMore: boolean, err: string }>}
 */
export async function searchExtraSource(id, query, page = 1, limit = 30) {
    const qs = new URLSearchParams({
        q: String(query || '').trim(),
        page: String(page),
        limit: String(limit),
    });
    const res = await apiJson(`/api/sources/${encodeURIComponent(id)}/search?${qs.toString()}`, { timeoutMs: 18000 });
    return {
        ok: Boolean(res.ok),
        list: Array.isArray(res.list) ? res.list : [],
        hasMore: Boolean(res.hasMore),
        err: String(res.err || ''),
    };
}

/**
 * 通过本机扩展源解析播放链接。
 * @param {ExtraSourceId} id
 * @param {Record<string, any>} songInfo
 * @param {string} [quality]
 * @returns {Promise<{ ok: boolean, url: string, quality: string, isPreview: boolean, err: string }>}
 */
export async function resolveExtraSource(id, songInfo, quality = 'high') {
    const params = new URLSearchParams({
        id: String((songInfo && (songInfo.id || songInfo.mid || songInfo.hash)) || ''),
        quality: String(quality || 'high'),
    });
    if (songInfo && songInfo.freeSign) params.set('freeSign', String(songInfo.freeSign));
    if (songInfo && songInfo.lxSource) params.set('src', String(songInfo.lxSource));
    if (songInfo && (songInfo.song || songInfo.title)) params.set('title', String(songInfo.song || songInfo.title));
    if (songInfo && (songInfo.singer || songInfo.artist)) params.set('artist', String(songInfo.singer || songInfo.artist));
    const res = await apiJson(`/api/sources/${encodeURIComponent(id)}/resolve?${params.toString()}`, { timeoutMs: 20000 });
    return {
        ok: Boolean(res.ok && res.url),
        url: String(res.url || ''),
        quality: String(res.quality || ''),
        isPreview: Boolean(res.isPreview),
        err: String(res.err || ''),
    };
}

/**
 * 获取扩展源歌词（含 LRC / 逐字 / TTML）。
 * @param {ExtraSourceId} id
 * @param {Record<string, any>} songInfo
 * @returns {Promise<{ lrc: string, trans: string, wordLrc: string, ttml: string }>}
 */
export async function fetchExtraSourceLyric(id, songInfo) {
    const params = new URLSearchParams({
        id: String((songInfo && songInfo.id) || ''),
        title: String((songInfo && (songInfo.song || songInfo.title)) || ''),
        artist: String((songInfo && (songInfo.singer || songInfo.artist)) || ''),
    });
    const res = await apiJson(`/api/sources/${encodeURIComponent(id)}/lyric?${params.toString()}`, { timeoutMs: 12000 });
    return {
        lrc: String(res.lrc || ''),
        trans: String(res.trans || ''),
        wordLrc: String(res.wordLrc || ''),
        ttml: String(res.ttml || ''),
    };
}

/**
 * 获取扩展源推荐/用户歌单列表。
 * @param {ExtraSourceId} id
 * @returns {Promise<{ ok: boolean, list: any[], err: string }>}
 */
export async function fetchExtraSourcePlaylists(id) {
    const res = await apiJson(`/api/sources/${encodeURIComponent(id)}/playlists`, { timeoutMs: 15000 });
    return {
        ok: Boolean(res.ok),
        list: Array.isArray(res.list) ? res.list : [],
        err: String(res.err || ''),
    };
}

/**
 * 获取扩展源歌单内曲目。
 * @param {ExtraSourceId} id
 * @param {string} playlistId
 * @param {number} [playlistSource]
 * @returns {Promise<{ ok: boolean, list: any[], err: string }>}
 */
export async function fetchExtraSourcePlaylistTracks(id, playlistId, playlistSource = 4) {
    const qs = new URLSearchParams({ id: String(playlistId || ''), source: String(playlistSource) });
    const res = await apiJson(`/api/sources/${encodeURIComponent(id)}/playlist/tracks?${qs.toString()}`, { timeoutMs: 15000 });
    return {
        ok: Boolean(res.ok),
        list: Array.isArray(res.list) ? res.list : [],
        err: String(res.err || ''),
    };
}

/** @param {string} id */
export function requestExtraQr(id) {
    return apiJson(`/api/sources/${encodeURIComponent(id)}/auth/qr`, { method: 'POST', body: {}, timeoutMs: 15000 });
}

/** @param {string} id @param {string} key */
export function checkExtraQr(id, key) {
    return apiJson(`/api/sources/${encodeURIComponent(id)}/auth/qr/check`, { method: 'POST', body: { key }, timeoutMs: 10000 });
}

/** @param {string} id */
export async function logoutExtraSource(id) {
    const r = await apiJson(`/api/sources/${encodeURIComponent(id)}/auth/logout`, { method: 'POST', body: {} });
    invalidateSourceRegistryCache();
    await fetchSourceRegistry(true);
    return r;
}

export function listLxScripts() {
    return apiJson('/api/sources/lx/scripts', { timeoutMs: 10000 });
}

/** @param {string} fileName @param {string} code */
export async function importLxScript(fileName, code) {
    const r = await apiJson('/api/sources/lx/scripts/import', { method: 'POST', body: { fileName, code }, timeoutMs: 15000 });
    invalidateSourceRegistryCache();
    await fetchSourceRegistry(true);
    return r;
}

/** @param {string} id */
export async function activateLxScript(id) {
    const r = await apiJson('/api/sources/lx/scripts/activate', { method: 'POST', body: { id }, timeoutMs: 12000 });
    invalidateSourceRegistryCache();
    await fetchSourceRegistry(true);
    return r;
}

/** @param {string} id */
export async function deleteLxScript(id) {
    const r = await apiJson('/api/sources/lx/scripts/delete', { method: 'POST', body: { id }, timeoutMs: 12000 });
    invalidateSourceRegistryCache();
    await fetchSourceRegistry(true);
    return r;
}
