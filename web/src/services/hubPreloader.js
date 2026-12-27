/* ============================================================
 * services/hubPreloader.js — Hub 分页资源与封面预加载协调器
 *
 * 职责：
 *  1. 对封面图做并发受控、去重、带 decode() 的提前拉取，切换发现/曲库分页时立即可见；
 *  2. 注册各分页（每日推荐 / 榜单 / 歌单 / 听歌漫游 / 收藏 / 最近）的静默预热器，
 *     支持首屏空闲 stagger 预热与侧栏悬停/聚焦即时预热（不阻断首屏 2s 启动与音频缓冲）。
 * ============================================================ */
import { logCatch } from './log.js';

const TAG = 'hubPreloader';
const MAX_PRELOADED_URLS = 480;
const IMAGE_TIMEOUT_MS = 7000;
const ROUTE_WARM_TIMEOUT_MS = 5500;
const DEFAULT_ROUTE_COOLDOWN_MS = 120000;

/** @type {Set<string>} */
const _attemptedUrls = new Set();
/** @type {Set<string>} */
const _inFlightUrls = new Set();
/** @type {Map<string, HTMLImageElement>} 有界 LRU 解码位图钉住池，防 Blink 提前回收导致切页重解码闪烁 */
const _pinnedImages = new Map();
/** @type {Array<{ url: string, resolve: () => void }>} */
const _pendingQueue = [];
let _activeCount = 0;

/** @type {Map<string, (opts?: { reason?: string, priority?: boolean }) => Promise<void>>} */
const _routeWarmers = new Map();
/** @type {Map<string, Promise<void>>} */
const _routeInFlight = new Map();
/** @type {Map<string, number>} */
const _routeLastAt = new Map();

let _idleScheduled = false;

/** 按设备性能与网络状况动态决定并发图片预拉取上限与位图钉住容量 */
function isConstrainedEnv() {
    if (typeof document !== 'undefined') {
        const b = document.body;
        const r = document.documentElement;
        if (b && (b.classList.contains('perf-low') || b.classList.contains('perf-minimal'))) return true;
        if (r && r.classList.contains('is-software-renderer')) return true;
    }
    try {
        const conn = typeof navigator !== 'undefined' ? /** @type {any} */ (navigator).connection : null;
        if (conn && (conn.saveData || conn.effectiveType === '2g' || conn.effectiveType === 'slow-2g')) return true;
    } catch (_e) { /* ignore */ }
    return false;
}

function getMaxConcurrentImages() {
    return isConstrainedEnv() ? 3 : 6;
}

function getMaxPinnedImages() {
    return isConstrainedEnv() ? 6 : 12;
}

/** @param {string} url @param {HTMLImageElement} img */
function pinDecodedImage(url, img) {
    if (_pinnedImages.has(url)) {
        _pinnedImages.delete(url);
    }
    _pinnedImages.set(url, img);
    const cap = getMaxPinnedImages();
    while (_pinnedImages.size > cap) {
        const oldestKey = _pinnedImages.keys().next().value;
        if (oldestKey === undefined) break;
        _pinnedImages.delete(oldestKey);
    }
}

/**
 * 判断触发来源是否应享受高优先级（悬停/按下/直开插队至队列头）
 * @param {string} reason
 * @returns {boolean}
 */
export function isPriorityWarmReason(reason) {
    return reason === 'hover' || reason === 'pointerdown' || reason === 'open' || reason === 'adjacent';
}

/**
 * 规范化待预加载的图片地址；跳过空串、data/blob URI 与未替换模板。
 * @param {unknown} raw
 * @returns {string}
 */
export function normalizePreloadImageUrl(raw) {
    if (typeof raw !== 'string') return '';
    const u = raw.trim();
    if (!u || u.length < 4) return '';
    if (/^(data|blob|javascript):/i.test(u)) return '';
    if (u.includes('{size}')) return '';
    if (u.startsWith('//')) return `https:${u}`;
    return u;
}

/**
 * 按队列长度上限裁剪已记录 URL，避免长会话集合无限膨胀。
 */
function trimAttemptedCache() {
    if (_attemptedUrls.size <= MAX_PRELOADED_URLS) return;
    const drop = Math.floor(MAX_PRELOADED_URLS / 4);
    let i = 0;
    for (const k of _attemptedUrls) {
        _attemptedUrls.delete(k);
        i++;
        if (i >= drop) break;
    }
}

/**
 * 执行单张图片预拉取并解码，避免切换到目标分页后才开始下载/解码闪烁。
 * @param {string} url
 * @returns {Promise<void>}
 */
function loadOneImage(url) {
    if (typeof Image === 'undefined') return Promise.resolve();
    if (_pinnedImages.has(url)) {
        const existing = _pinnedImages.get(url);
        if (existing) pinDecodedImage(url, existing);
        return Promise.resolve();
    }
    return new Promise((resolve) => {
        let settled = false;
        /** @param {HTMLImageElement|null} imgObj */
        const finish = (imgObj) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            _attemptedUrls.add(url);
            if (imgObj && imgObj.complete && imgObj.naturalWidth > 0) {
                pinDecodedImage(url, imgObj);
            }
            trimAttemptedCache();
            resolve();
        };
        const timer = setTimeout(() => finish(null), IMAGE_TIMEOUT_MS);
        try {
            const img = new Image();
            img.decoding = 'async';
            img.addEventListener('load', () => {
                if (typeof img.decode === 'function') {
                    img.decode().then(() => finish(img), () => finish(img));
                } else {
                    finish(img);
                }
            }, { once: true });
            img.addEventListener('error', () => finish(null), { once: true });
            /* 预加载封面压至 300px：防止网易云 3000x3000 原图单张吃掉 36MB 解码位图 */
            let fetchUrl = url;
            if (/^https?:\/\/p\d+\.music\.126\.net\/[^?]+\.(?:jpg|jpeg|png|webp)$/i.test(fetchUrl)) {
                fetchUrl += '?param=300y300';
            }
            img.src = fetchUrl;
        } catch (e) {
            logCatch(TAG, e);
            finish(null);
        }
    });
}

function pumpImageQueue() {
    const maxConc = getMaxConcurrentImages();
    while (_activeCount < maxConc && _pendingQueue.length > 0) {
        const task = _pendingQueue.shift();
        if (!task) continue;
        const { url, resolve } = task;
        if (_attemptedUrls.has(url) || _inFlightUrls.has(url)) {
            resolve();
            continue;
        }
        _activeCount++;
        _inFlightUrls.add(url);
        loadOneImage(url).finally(() => {
            _activeCount = Math.max(0, _activeCount - 1);
            _inFlightUrls.delete(url);
            resolve();
            pumpImageQueue();
        });
    }
}

/**
 * 预加载单张封面图（去重 + 动态并发池 + 高优插队）。
 * @param {unknown} rawUrl
 * @param {{ priority?: boolean }} [opts]
 * @returns {Promise<void>}
 */
export function preloadImage(rawUrl, opts) {
    if (typeof Image === 'undefined') return Promise.resolve();
    const url = normalizePreloadImageUrl(rawUrl);
    if (!url || _inFlightUrls.has(url)) return Promise.resolve();
    if (_attemptedUrls.has(url)) {
        const pinned = _pinnedImages.get(url);
        if (pinned) pinDecodedImage(url, pinned);
        return Promise.resolve();
    }
    const highPriority = Boolean(opts && opts.priority);
    return new Promise((resolve) => {
        const entry = { url, resolve };
        if (highPriority) {
            /* 若该 URL 已在队尾等待，先移除再前置到队首，确保用户悬停/点击的目标页封面优先出图 */
            const existingIdx = _pendingQueue.findIndex((it) => it.url === url);
            if (existingIdx >= 0) {
                const prev = _pendingQueue.splice(existingIdx, 1)[0];
                if (prev) prev.resolve();
            }
            _pendingQueue.unshift(entry);
        } else {
            _pendingQueue.push(entry);
        }
        pumpImageQueue();
    });
}

/**
 * 批量预加载一组封面图片地址。
 * @param {Array<unknown>} urls
 * @param {{ limit?: number, priority?: boolean }} [opts]
 * @returns {Promise<void>}
 */
export function preloadImages(urls, opts) {
    if (!Array.isArray(urls) || !urls.length || typeof Image === 'undefined') return Promise.resolve();
    const limit = (opts && typeof opts.limit === 'number' && opts.limit > 0) ? opts.limit : 18;
    const priority = Boolean(opts && opts.priority);
    /** @type {Array<Promise<void>>} */
    const tasks = [];
    for (const raw of urls) {
        if (tasks.length >= limit) break;
        const u = normalizePreloadImageUrl(raw);
        if (!u || _attemptedUrls.has(u) || _inFlightUrls.has(u)) continue;
        tasks.push(preloadImage(u, { priority }));
    }
    if (!tasks.length) return Promise.resolve();
    return Promise.all(tasks).then(() => undefined);
}

/**
 * 从歌曲、榜单或歌单对象列表里提取去重后的封面 URL。
 * @param {unknown} items
 * @param {number} [limit=16]
 * @returns {string[]}
 */
export function collectCoverUrls(items, limit = 16) {
    if (!Array.isArray(items) || !items.length) return [];
    /** @type {Set<string>} */
    const seen = new Set();
    for (const item of items) {
        if (seen.size >= limit) break;
        if (!item || typeof item !== 'object') continue;
        const rec = /** @type {Record<string, any>} */ (item);
        const firstSong = (Array.isArray(rec['songs']) && rec['songs'][0] && typeof rec['songs'][0] === 'object')
            ? /** @type {Record<string, any>} */ (rec['songs'][0])
            : null;
        const al = (rec['al'] && typeof rec['al'] === 'object')
            ? /** @type {Record<string, any>} */ (rec['al'])
            : null;
        const candidate = rec['cover']
            || rec['picUrl']
            || rec['img']
            || (al && (al['picUrl'] || al['url']))
            || (firstSong && firstSong['cover'])
            || '';
        const url = normalizePreloadImageUrl(candidate);
        if (url && !seen.has(url)) seen.add(url);
    }
    return Array.from(seen);
}

/**
 * 为指定 Hub 路由注册异步预热回调。
 * @param {string} route
 * @param {(opts?: { reason?: string }) => Promise<void>} warmerFn
 */
export function registerRoutePrewarmer(route, warmerFn) {
    if (!route || typeof warmerFn !== 'function') return;
    _routeWarmers.set(route, warmerFn);
}

/**
 * 触发指定路由的资源/封面预热（带在飞去重与冷却时间）。
 * @param {string} route
 * @param {{ force?: boolean, minIntervalMs?: number, reason?: string, priority?: boolean }} [opts]
 * @returns {Promise<void>}
 */
export function prewarmRoute(route, opts) {
    const fn = _routeWarmers.get(route);
    if (!fn) return Promise.resolve();
    const pending = _routeInFlight.get(route);
    if (pending) return pending;

    const force = Boolean(opts && opts.force);
    const minIntervalMs = (opts && typeof opts.minIntervalMs === 'number')
        ? opts.minIntervalMs
        : DEFAULT_ROUTE_COOLDOWN_MS;
    const lastAt = _routeLastAt.get(route) || 0;
    if (!force && lastAt > 0 && (Date.now() - lastAt) < minIntervalMs) {
        return Promise.resolve();
    }

    const reason = (opts && typeof opts.reason === 'string') ? opts.reason : 'idle';
    const priority = (opts && typeof opts.priority === 'boolean') ? opts.priority : isPriorityWarmReason(reason);
    const arg = { reason, priority };
    /** @type {Promise<unknown>} */
    let rawRun;
    try {
        rawRun = Promise.resolve(fn(arg));
    } catch (syncErr) {
        rawRun = Promise.reject(syncErr);
    }
    const run = rawRun
        .then(() => undefined)
        .catch((e) => logCatch(TAG, e))
        .finally(() => {
            _routeInFlight.delete(route);
            _routeLastAt.set(route, Date.now());
        });
    _routeInFlight.set(route, run);
    return run;
}

/**
 * 限制单路空闲预热的软超时，避免单个慢上游阻塞后续所有标签页预热
 * @param {string} route
 * @param {{ force?: boolean, minIntervalMs?: number, reason?: string, priority?: boolean }} [opts]
 */
function prewarmWithSoftTimeout(route, opts) {
    return Promise.race([
        prewarmRoute(route, opts),
        new Promise((resolve) => setTimeout(resolve, ROUTE_WARM_TIMEOUT_MS)),
    ]);
}

/**
 * 借助空闲时间片调度后续预热，避免抢占主线程与音频缓冲。
 * @param {() => void} cb
 * @param {number} [timeoutMs=1500]
 */
function runWhenIdle(cb, timeoutMs = 1500) {
    if (typeof window === 'undefined') return;
    const ric = /** @type {((fn: () => void, opts?: { timeout: number }) => number)|undefined} */ (
        /** @type {Record<string, any>} */ (window)['requestIdleCallback']
    );
    if (typeof ric === 'function') {
        ric(cb, { timeout: timeoutMs });
    } else {
        setTimeout(cb, 200);
    }
}

const ADJACENT_ROUTES = {
    daily: ['hotPlaylists', 'rankings'],
    hotPlaylists: ['daily', 'roaming', 'rankings'],
    roaming: ['hotPlaylists', 'rankings'],
    rankings: ['daily', 'hotPlaylists', 'mods'],
    mods: ['rankings', 'playlists'],
    playlists: ['favorites', 'recent', 'hotPlaylists'],
    favorites: ['playlists', 'recent'],
    recent: ['favorites', 'playlists'],
};

/**
 * 切换到某标签页后，待入场动画平稳再静默预热其相邻高概率目标标签
 * @param {string} route
 */
export function prewarmAdjacentRoutes(route) {
    if (typeof window === 'undefined' || (typeof document !== 'undefined' && document.hidden)) return;
    const neighbors = /** @type {Record<string, string[]>} */ (ADJACENT_ROUTES)[route];
    if (!neighbors || !neighbors.length) return;
    setTimeout(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        runWhenIdle(() => {
            for (const n of neighbors.slice(0, 2)) {
                prewarmWithSoftTimeout(n, { reason: 'adjacent', priority: false });
            }
        }, 900);
    }, 320);
}

/**
 * 在首屏启动平稳后分波并发预热常用 Hub 分页：
 *   第 1 波（本地/轻量路由并发）→ 第 2 波（网络发现路由 2 路受控并发 + 5.5s 软超时隔离，互不阻塞）。
 */
export function scheduleIdleHubPrewarm() {
    if (_idleScheduled || typeof window === 'undefined') return;
    _idleScheduled = true;
    const fastWave = ['mods', 'favorites', 'recent', 'playlists'];
    const netWave = ['daily', 'rankings', 'hotPlaylists', 'roaming'];

    /* 第 1 波延后到 1800ms：避开冷启动首屏渲染、模组水合与首曲预载高峰，悬停/点击仍走即时预热 */
    setTimeout(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        runWhenIdle(() => {
            Promise.all(fastWave.map((r) => prewarmWithSoftTimeout(r, { reason: 'idle' }))).finally(() => {
                /* 省流模式下不自动发网络预热，仅响应用户悬停/点击 */
                try {
                    const conn = typeof navigator !== 'undefined' ? /** @type {any} */ (navigator).connection : null;
                    if (conn && conn.saveData) return;
                } catch (_e) { /* ignore */ }

                /* 第 2 波（延后 2400ms）：网络发现页 2 路受控并发拉取，完全避开首屏与首曲歌词/音频缓冲高峰 */
                setTimeout(() => {
                    if (typeof document !== 'undefined' && document.hidden) return;
                    let idx = 0;
                    const conc = isConstrainedEnv() ? 1 : 2;
                    const next = () => {
                        if (idx >= netWave.length) return;
                        if (typeof document !== 'undefined' && document.hidden) return;
                        const r = netWave[idx++] || '';
                        prewarmWithSoftTimeout(r, { reason: 'idle' }).finally(() => {
                            setTimeout(() => runWhenIdle(next, 1000), 120);
                        });
                    };
                    for (let k = 0; k < conc; k++) {
                        setTimeout(() => runWhenIdle(next, 1000), k * 90);
                    }
                }, 2400);
            });
        }, 600);
    }, 1800);
}
