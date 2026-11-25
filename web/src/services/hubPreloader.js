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
const MAX_CONCURRENT_IMAGES = 4;
const MAX_PRELOADED_URLS = 480;
const IMAGE_TIMEOUT_MS = 8000;
const DEFAULT_ROUTE_COOLDOWN_MS = 120000;

/** @type {Set<string>} */
const _attemptedUrls = new Set();
/** @type {Set<string>} */
const _inFlightUrls = new Set();
/** @type {Array<{ url: string, resolve: () => void }>} */
const _pendingQueue = [];
let _activeCount = 0;

/** @type {Map<string, (opts?: { reason?: string }) => Promise<void>>} */
const _routeWarmers = new Map();
/** @type {Map<string, Promise<void>>} */
const _routeInFlight = new Map();
/** @type {Map<string, number>} */
const _routeLastAt = new Map();

let _idleScheduled = false;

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
    return new Promise((resolve) => {
        let settled = false;
        const finish = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            _attemptedUrls.add(url);
            trimAttemptedCache();
            resolve();
        };
        const timer = setTimeout(finish, IMAGE_TIMEOUT_MS);
        try {
            const img = new Image();
            img.decoding = 'async';
            img.addEventListener('load', () => {
                if (typeof img.decode === 'function') {
                    img.decode().then(finish, finish);
                } else {
                    finish();
                }
            }, { once: true });
            img.addEventListener('error', finish, { once: true });
            img.src = url;
        } catch (e) {
            logCatch(TAG, e);
            finish();
        }
    });
}

function pumpImageQueue() {
    while (_activeCount < MAX_CONCURRENT_IMAGES && _pendingQueue.length > 0) {
        const task = _pendingQueue.shift();
        if (!task) continue;
        const { url, resolve } = task;
        if (_attemptedUrls.has(url)) {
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
 * 预加载单张封面图（去重 + 并发池限制）。
 * @param {unknown} rawUrl
 * @param {{ priority?: boolean }} [opts]
 * @returns {Promise<void>}
 */
export function preloadImage(rawUrl, opts) {
    if (typeof Image === 'undefined') return Promise.resolve();
    const url = normalizePreloadImageUrl(rawUrl);
    if (!url || _attemptedUrls.has(url) || _inFlightUrls.has(url)) return Promise.resolve();
    const highPriority = Boolean(opts && opts.priority);
    return new Promise((resolve) => {
        const entry = { url, resolve };
        if (highPriority) _pendingQueue.unshift(entry);
        else _pendingQueue.push(entry);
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
 * @param {{ force?: boolean, minIntervalMs?: number, reason?: string }} [opts]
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

    const arg = (opts && typeof opts.reason === 'string') ? { reason: opts.reason } : {};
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
        setTimeout(cb, 260);
    }
}

/**
 * 在首屏启动平稳后（>=2.4s）分批静默预热常用 Hub 分页。
 */
export function scheduleIdleHubPrewarm() {
    if (_idleScheduled || typeof window === 'undefined') return;
    _idleScheduled = true;
    const routes = ['playlists', 'roaming', 'favorites', 'recent', 'daily', 'rankings'];
    setTimeout(() => {
        let idx = 0;
        const step = () => {
            if (idx >= routes.length) return;
            const r = routes[idx++] || '';
            prewarmRoute(r, { reason: 'idle' }).finally(() => {
                setTimeout(() => runWhenIdle(step, 1800), 320);
            });
        };
        runWhenIdle(step, 1800);
    }, 2400);
}
