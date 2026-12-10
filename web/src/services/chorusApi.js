/* ============================================================
 * services/chorusApi.js — 自建服务官方高潮时间段查询服务
 *
 * 严格遵守全链路优先级：本机自建 vendor 第一优先，超时静默回退：
 *   1. 网易云曲目 → /api/selfhost/netease/proxy?path=/song/chorus&id=<id>
 *   2. 酷狗曲目   → /api/selfhost/kugou/proxy?path=/song/climax&hash=<hash>
 *   3. QQ / 本地 / 其他曲目 → 尝试通过正在运行的网易云或酷狗自建服务按歌名+歌手精确匹配并拉取官方副歌/高潮时间段
 * ============================================================ */
import { parseKugouClimax, parseNeteaseChorus } from '../core/chorusFusion.js';
import { logCatch, logInfo } from './log.js';

const TAG = 'chorusApi';
const PROXY_TIMEOUT_MS = 3200;

/**
 * 带超时拉取本机自建代理 JSON。
 * @param {string} url
 * @param {number} [timeoutMs]
 * @returns {Promise<any>}
 */
async function fetchJsonWithTimeout(url, timeoutMs = PROXY_TIMEOUT_MS) {
    if (typeof fetch !== 'function') return null;
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
        const res = await fetch(url, {
            cache: 'no-store',
            ...(ctrl ? { signal: ctrl.signal } : {}),
        });
        if (!res.ok) return null;
        return await res.json();
    } catch {
        return null;
    } finally {
        if (timer) clearTimeout(timer);
    }
}

/**
 * 规范化标题/歌手用于跨平台精确比对（避免误匹配同名翻唱/伴奏）。
 * @param {string} s
 * @returns {string}
 */
function normMeta(s) {
    return String(s || '')
        .replace(/<[^>]+>/g, '')
        .toLowerCase()
        .replace(/\(.*?\)|（.*?）|\[.*?\]|【.*?】/g, '')
        .replace(/[\s\-_.,!?;:'"·，。！？、]+/g, '')
        .trim();
}

/**
 * @param {string} targetTitle
 * @param {string} targetArtist
 * @param {string} candTitle
 * @param {string} candArtist
 * @returns {boolean}
 */
function isMetaMatch(targetTitle, targetArtist, candTitle, candArtist) {
    const nt = normMeta(targetTitle);
    const ct = normMeta(candTitle);
    if (!nt || !ct) return false;
    if (nt !== ct && !ct.includes(nt) && !nt.includes(ct)) return false;
    if (/伴奏|instrumental|dj版|翻唱|live/i.test(candTitle) && !/伴奏|instrumental|dj版|翻唱|live/i.test(targetTitle)) {
        return false;
    }
    const na = normMeta(targetArtist);
    const ca = normMeta(candArtist);
    if (!na || !ca) return true;
    return ca.includes(na) || na.includes(ca);
}

/**
 * 查询本机自建服务运行状态（轻量缓存 15s，避免每首歌重复探测）。
 * @returns {Promise<{netease:boolean, kugou:boolean}>}
 */
let _statusCache = { ts: 0, netease: false, kugou: false };
async function getRunningChorusVendors() {
    const now = Date.now();
    if (now - _statusCache.ts < 15000) {
        return { netease: _statusCache.netease, kugou: _statusCache.kugou };
    }
    const data = await fetchJsonWithTimeout('/api/selfhost/status', 1500);
    const s = (data && data.services) || data || {};
    const netease = Boolean(s.netease && (s.netease.alive || s.netease.running || s.netease.healthy || s.netease.ok));
    const kugou = Boolean(s.kugou && (s.kugou.alive || s.kugou.running || s.kugou.healthy || s.kugou.ok));
    _statusCache = { ts: now, netease, kugou };
    return { netease, kugou };
}

/**
 * 直接拉取网易云官方副歌区间。
 * @param {string|number} id
 * @param {number} durationSec
 */
async function queryNeteaseChorusById(id, durationSec) {
    if (!id) return [];
    const upstream = `/song/chorus?id=${encodeURIComponent(String(id))}&_t=${Date.now()}`;
    const url = `/api/selfhost/netease/proxy?path=${encodeURIComponent(upstream)}`;
    const raw = await fetchJsonWithTimeout(url);
    return parseNeteaseChorus(raw, durationSec);
}

/**
 * 直接拉取酷狗官方高潮区间。
 * @param {string} hash
 * @param {number} durationSec
 */
async function queryKugouClimaxByHash(hash, durationSec) {
    if (!hash) return [];
    const upstream = `/song/climax?hash=${encodeURIComponent(String(hash))}&_t=${Date.now()}`;
    const url = `/api/selfhost/kugou/proxy?path=${encodeURIComponent(upstream)}`;
    const raw = await fetchJsonWithTimeout(url);
    return parseKugouClimax(raw, durationSec);
}

/**
 * 跨平台辅助：在网易云自建检索同曲 ID → 拉取官方副歌。
 * @param {string} title
 * @param {string} artist
 * @param {number} durationSec
 */
async function crossLookupNeteaseChorus(title, artist, durationSec) {
    if (!title) return [];
    const kw = artist ? `${title} ${artist}` : title;
    const upstream = `/search?keywords=${encodeURIComponent(kw)}&limit=6&type=1&_t=${Date.now()}`;
    const url = `/api/selfhost/netease/proxy?path=${encodeURIComponent(upstream)}`;
    const raw = await fetchJsonWithTimeout(url);
    const songs = (raw && raw.result && Array.isArray(raw.result.songs))
        ? raw.result.songs
        : (raw && raw.data && raw.data.result && Array.isArray(raw.data.result.songs) ? raw.data.result.songs : []);
    for (const s of songs) {
        const sTitle = s && (s.name || s.title) || '';
        const sArtists = Array.isArray(s?.artists)
            ? s.artists.map((/** @type {any} */ a) => a.name).join(' ')
            : (Array.isArray(s?.ar) ? s.ar.map((/** @type {any} */ a) => a.name).join(' ') : '');
        if (!isMetaMatch(title, artist, sTitle, sArtists)) continue;
        /* 时长校验：若已知时长，差距 > 18s 则跳过（避免匹配到不同版本） */
        const sDur = Number(s.duration || s.dt || 0) / 1000;
        if (durationSec > 20 && sDur > 20 && Math.abs(sDur - durationSec) > 18) continue;
        const segs = await queryNeteaseChorusById(s.id, durationSec);
        if (segs.length > 0) return segs;
        break;
    }
    return [];
}

/**
 * 跨平台辅助：在酷狗自建检索同曲 hash → 拉取官方高潮。
 * @param {string} title
 * @param {string} artist
 * @param {number} durationSec
 */
async function crossLookupKugouClimax(title, artist, durationSec) {
    if (!title) return [];
    const kw = artist ? `${title} ${artist}` : title;
    const upstream = `/search?keywords=${encodeURIComponent(kw)}&pagesize=6&_t=${Date.now()}`;
    const url = `/api/selfhost/kugou/proxy?path=${encodeURIComponent(upstream)}`;
    const raw = await fetchJsonWithTimeout(url);
    const lists = (raw && raw.data && Array.isArray(raw.data.lists))
        ? raw.data.lists
        : (raw && raw.data && Array.isArray(raw.data.info) ? raw.data.info : []);
    let tried = 0;
    for (const item of lists) {
        const iTitle = item && (item.SongName || item.songname || item.FileName || '') || '';
        const iArtist = item && (item.SingerName || item.singername || '') || '';
        const hash = item && (item.FileHash || item.hash || item.SQFileHash || item.HQFileHash || '') || '';
        if (!hash || !isMetaMatch(title, artist, iTitle, iArtist)) continue;
        const iDur = Number(item.Duration || item.duration || 0);
        if (durationSec > 20 && iDur > 20 && Math.abs(iDur - durationSec) > 18) continue;
        const segs = await queryKugouClimaxByHash(hash, durationSec);
        if (segs.length > 0) return segs;
        tried++;
        if (tried >= 2) break;
    }
    return [];
}

/**
 * 统一入口：通过本机自建服务拉取当前歌曲官方高潮区间（直查优先，跨平台检索兜底）。
 * @param {any} songData
 * @param {number} [durationSec=0]
 * @returns {Promise<import('../core/chorusFusion.js').ChorusSeg[]>}
 */
export async function fetchSelfhostChorus(songData, durationSec = 0) {
    if (!songData || typeof songData !== 'object') return [];
    try {
        const running = await getRunningChorusVendors();
        if (!running.netease && !running.kugou) return [];

        const src = String(songData.source || '').toLowerCase();
        const title = String(songData.title || songData.song || songData.name || '').trim();
        const artist = String(songData.artist || songData.singer || '').trim();

        /* 1. 同平台直查（0 搜索延迟；酷狗 /song/climax 高潮区间最完整，直查优先） */
        if (src === 'kugou' && running.kugou) {
            const hash = songData.hash || songData.fileHash || songData.mid || songData.id;
            if (hash && /^[a-f0-9]{16,}$/i.test(String(hash))) {
                const segs = await queryKugouClimaxByHash(String(hash), durationSec);
                if (segs.length) {
                    logInfo(TAG, `命中酷狗官方高潮接口 (${segs.length} 段)`);
                    return segs;
                }
            }
        }
        if (src === 'netease' && running.netease && songData.id) {
            const segs = await queryNeteaseChorusById(songData.id, durationSec);
            if (segs.length) {
                logInfo(TAG, `命中网易云官方副歌接口 (${segs.length} 段)`);
                return segs;
            }
        }

        /* 2. 跨平台精确匹配辅助：优先检索酷狗官方高潮点（/song/climax），再回退网易云副歌 */
        if (title) {
            if (running.kugou) {
                const segs = await crossLookupKugouClimax(title, artist, durationSec);
                if (segs.length) {
                    logInfo(TAG, `跨平台命中酷狗官方高潮 (${title}, ${segs.length} 段)`);
                    return segs;
                }
            }
            if (running.netease && src !== 'netease') {
                const segs = await crossLookupNeteaseChorus(title, artist, durationSec);
                if (segs.length) {
                    logInfo(TAG, `跨平台命中网易云官方副歌 (${title}, ${segs.length} 段)`);
                    return segs;
                }
            }
        }
    } catch (e) {
        logCatch(TAG, e);
    }
    return [];
}
