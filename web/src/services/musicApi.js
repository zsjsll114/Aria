/**
 * services/musicApi.js — 音乐搜索 & 播放链接获取
 * 封装 vkeys / ygking / moeyao / byfuns / oiapi / kugou 多源 API
 */
import { API_BASE, OIAPI_LYRIC_BASE } from '../config/constants.js';
import { decryptKrc, parseKrc } from './krcParser.js';
import { parseLrc } from '../parsers/lrcParser.js';
import { hasRealWordTiming } from '../parsers/wordTiming.js';
import { lyricMatchRate } from '../parsers/lyricMatch.js';
import { toSimplified } from './vendor/han-convert/index.mjs';
import { cleanKugouSongMeta } from '../utils/formatters.js';
import { logCatch, logWarn, logInfo, logError } from './log.js';
import { selfhostKeyOf } from './playSource.js';
import { getSelfhostPlayHooks } from './selfhostPlayHooks.js';
import { isProviderInCooldown, recordProviderFailure, recordProviderSuccess } from '../core/resolveCache.js';

/**
 * 通过服务端轻接口根据数字 songId 补全 QQ 音乐 songMid（用于补齐自建直链路径）。
 * @param {string|number} songId
 * @returns {Promise<string>}
 */
export async function fetchQQSongMid(songId) {
    const sid = String(songId ?? '').trim();
    if (!sid || !/^\d+$/.test(sid)) return '';
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 2500);
    try {
        const res = await fetch(`/api/qq/mid?id=${encodeURIComponent(sid)}`, { signal: ctl.signal });
        if (!res || !res.ok) return '';
        const data = await res.json().catch(() => null);
        if (data && data.ok && data.mid) {
            return String(data.mid).trim();
        }
        return '';
    } catch (/** @type {any} */ e) {
        logWarn('musicApi', `[QQMid] id=${sid} 补全失败:`, (e && e.message) || e);
        return '';
    } finally {
        clearTimeout(timer);
    }
}

/**
 * 串行尝试 byfuns 音质阶梯，并结合连续传输/限流失败冷却防止卡顿。
 * 注意：HTTP 200 返回的业务错误文本（如 sign_error / error）证明上游可达，不计入冷却计数。
 * @param {string|number} songId
 * @param {string[]} levels
 * @param {string} [logPrefix='']
 * @returns {Promise<{ url: string, level: string } | null>}
 */
async function _fetchByfunsPlayUrl(songId, levels, logPrefix = '') {
    if (!songId || !Array.isArray(levels) || levels.length === 0) return null;
    if (isProviderInCooldown('byfuns')) {
        logInfo('musicApi', `${logPrefix}byfuns 处于冷却期，跳过并直落兜底`);
        return null;
    }
    for (const level of levels) {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 2500);
        try {
            const resp = await fetch(`https://api.byfuns.top/1/?id=${songId}&level=${level}`, { signal: ctl.signal });
            if (typeof resp.status === 'number' && (resp.status === 401 || resp.status === 403 || resp.status === 429 || resp.status >= 500)) {
                const tripped = recordProviderFailure('byfuns', `HTTP ${resp.status}`);
                if (tripped) break;
                continue;
            }
            const text = (await resp.text()).trim();
            recordProviderSuccess('byfuns');
            if (text.startsWith('http')) {
                return { url: text, level };
            }
        } catch (/** @type {any} */ e) {
            const tripped = recordProviderFailure('byfuns', (e && e.message) || 'network');
            if (tripped || isProviderInCooldown('byfuns')) break;
        } finally {
            clearTimeout(timer);
        }
    }
    return null;
}
/**
 * 浏览器端 JSONP 跨域请求
 * 绕过一切浏览器 CORS 限制与 Mixed Content 限制（纯原生 <script> 注入）
 */
/**
 * @param {string} url
 * @param {string} [paramName]
 * @param {number} [timeout]
 * @returns {Promise<any>}
 */
function jsonp(url, paramName = 'callback', timeout = 8000) {
    return new Promise((resolve, reject) => {
        if (typeof document === 'undefined') {
            return reject(new Error('JSONP 仅在浏览器环境下可用'));
        }
        const cbName = '__kg_cb_' + Date.now() + '_' + Math.floor(Math.random() * 1000000);
        const script = document.createElement('script');
        /** @type {any} */
let timer = null;

        const cleanup = () => {
            if (timer) { clearTimeout(timer); timer = null; }
            if (script.parentNode) script.parentNode.removeChild(script);
            try { delete /** @type {any} */ (window)[cbName]; } catch (/** @type {any} */ e) { /** @type {any} */ (window)[cbName] = undefined; }
        };

        timer = setTimeout(() => {
            cleanup();
            reject(new Error('JSONP 请求超时'));
        }, timeout);

        /** @type {any} */ (window)[cbName] = /** @type {(data: any) => void} */ ((data) => {
            cleanup();
            resolve(data);
        });

        script.onerror = () => {
            cleanup();
            reject(new Error('JSONP 脚本加载失败'));
        };

        const sep = url.includes('?') ? '&' : '?';
        script.src = `${url}${sep}${paramName}=${cbName}`;
        document.head.appendChild(script);
    });
}

/**
 * 智能多端点代理请求
 * 依次尝试：
 * 1. 同源相对路径 /proxy?url= (server.py / app.py 本地服务器)
 * 2. 本地端口代理 http://127.0.0.1:8001/proxy?url= 或 http://127.0.0.1:18089/proxy?url=
 * 3. 直连 fetch (若目标支持跨域)
 */
/**
 * @param {string} targetUrl
 * @param {{timeout?:number, headers?:any, [k:string]:any}} [options]
 * @returns {Promise<any>}
 */
export async function proxyFetch(targetUrl, options = {}) {
    const timeoutMs = options.timeout || 8000;
    const endpoints = [];

    if (typeof window !== 'undefined' && window.location && window.location.protocol.startsWith('http')) {
        endpoints.push(`/proxy?url=${encodeURIComponent(targetUrl)}`);
    } else {
        endpoints.push(`http://127.0.0.1:8001/proxy?url=${encodeURIComponent(targetUrl)}`);
        endpoints.push(`http://127.0.0.1:18089/proxy?url=${encodeURIComponent(targetUrl)}`);
    }
    endpoints.push(targetUrl);

    for (const ep of endpoints) {
        try {
            const controller = new AbortController();
            const tid = setTimeout(() => controller.abort(), timeoutMs);
            const res = await fetch(ep, {
                headers: options.headers || {},
                signal: controller.signal
            });
            clearTimeout(tid);
            if (res.ok) {
                return res;
            }
        } catch (/** @type {any} */ e) {
            // 继续尝试下一个候选端点
        }
    }
    throw new Error(`无法获取请求: ${targetUrl}`);
}

/**
 * 搜索酷狗音乐
 * 优先采用官方 songsearch JSONP 接口，100% 免 CORS 免代理运行于浏览器
 */
/**
 * @param {string} keyword
 * @param {number} [page]
 * @param {number} [pagesize]
 * @returns {Promise<any>}
 */
export async function searchKugouSongs(keyword, page = 1, pagesize = 40) {
    if (!keyword) return { success: false, message: '请输入关键词' };
    const cleanWord = keyword.trim();

    // 1. 优先使用 JSONP 搜索
    try {
        const jsonpUrl = `https://songsearch.kugou.com/song_search_v2?keyword=${encodeURIComponent(cleanWord)}&page=${page}&pagesize=${pagesize}&platform=WebFilter`;
        const data = await jsonp(jsonpUrl, 'callback', 6000);
        const lists = (data && data.data && data.data.lists) || [];
        if (lists.length > 0) {
            const list = /** @type {any[]} */ (lists).map(item => {
                const cleaned = cleanKugouSongMeta({
                    song: item.SongName,
                    oriSongName: item.OriSongName,
                    suffix: item.Suffix,
                    fileName: item.FileName,
                    singer: item.SingerName,
                });
                const song = cleaned.song || '未知歌曲';
                const singer = cleaned.singer || '未知歌手';
                const hash = item.FileHash || item.HQFileHash || item.SQFileHash || item.ResFileHash || '';
                const album = (item.AlbumName || '').replace(/<\/?em>/g, '') || '';
                const cover = (item.Image || (item.trans_param && item.trans_param.union_cover) || '').replace('{size}', '400');
                return {
                    id: hash,
                    mid: hash,
                    hash: hash,
                    song: song,
                    singer: singer,
                    /* ★ 酷狗 JSONP 上游 item.Singers = [{name, id}]，此前整条丢弃 →
                       点歌手名无从跳转。id 就是歌手页所需的 AuthorId（实测与
                       /search?type=author 的 AuthorId 一致）。 */
                    artists: Array.isArray(item.Singers)
                        ? /** @type {any[]} */ (item.Singers).map(s => ({ id: String((s && s.id) || ''), mid: '', name: (s && s.name) || '' })).filter(a => a.name)
                        : [],
                    album: album,
                    duration: item.Duration || item.HQDuration || 0,
                    cover: cover,
                    source: 'kugou'
                };
            }).filter(item => item.hash);
            if (list.length > 0) {
                return { success: true, list };
            }
        }
    } catch (/** @type {any} */ jsonpErr) {
        logWarn('musicApi', '[KuGou Search] JSONP 搜索异常，尝试代理回退:', jsonpErr.message);
    }

    // 2. 代理回退方案
    try {
        const mobileUrl = `http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=${encodeURIComponent(cleanWord)}&page=${page}&pagesize=${pagesize}`;
        const res = await proxyFetch(mobileUrl, { timeout: 6000 });
        const json = await res.json();
        const info = (json && json.data && json.data.info) || [];
        const list = /** @type {any[]} */ (info).map(item => {
            const cleaned = cleanKugouSongMeta({
                song: item.songname,
                oriSongName: item.ori_songname || item.OriSongName,
                suffix: item.suffix || item.Suffix,
                fileName: item.filename || item.FileName,
                singer: item.singername,
            });
            const songName = cleaned.song || '未知歌曲';
            const singerName = cleaned.singer || '未知歌手';
            const hash = item.hash || item['320hash'] || item.sqhash || '';
            const cover = (item.album_img || item.img || '').replace('{size}', '400') || '';
            return {
                id: hash,
                mid: hash,
                hash: hash,
                song: songName,
                singer: singerName,
                /* ★ mobilecdn 只有 singername 字符串、没有 SingerId。仍然拆出 artists
                   条目（id/mid 留空），让卡片能渲染出可点的歌手名 —— 打开歌手页时由
                   artistApi.fetchArtist 走「名字 → id」解析补上（见 resolveArtistByName）。
                   以前这里直接不写 artists，卡片退化成纯文本，点不动，
                   表现就是「不能获取酷狗的歌手页」。 */
                artists: String(singerName).split(/[/、,&;]+/).map(n => n.trim())
                    .filter(Boolean).map(n => ({ id: '', mid: '', name: n })),
                album: item.album_name || '',
                duration: item.duration || 0,
                cover: cover,
                source: 'kugou'
            };
        }).filter(item => item.hash);
        if (list.length > 0) return { success: true, list };
    } catch (/** @type {any} */ err) {
        logWarn('musicApi', '[KuGou Search] mobilecdn 异常，尝试自建兜底:', err && err.message);
    }

    // 3. 本机自建 KuGouMusicApi 兜底
    const vList = await fetchKugouVendorSearch(cleanWord, page, pagesize);
    if (vList && vList.length > 0) {
        return { success: true, list: vList };
    }
    return { success: true, list: [] };
}

/**
 * 本机自建 KuGouMusicApi 歌曲搜索（与 JSONP / mobilecdn 同形输出，失败返回 null）
 * @param {string} keyword
 * @param {number} [page]
 * @param {number} [pagesize]
 * @returns {Promise<any[]|null>}
 */
export async function fetchKugouVendorSearch(keyword, page = 1, pagesize = 40) {
    const cleanWord = String(keyword || '').trim();
    if (!cleanWord) return null;
    try {
        const path = `/search?keywords=${encodeURIComponent(cleanWord)}&type=song&page=${page}&pagesize=${pagesize}`;
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 5000);
        let res;
        try {
            res = await fetch(`/api/selfhost/kugou/proxy?path=${encodeURIComponent(path)}`, { signal: ctl.signal });
        } finally {
            clearTimeout(timer);
        }
        if (!res.ok) return null;
        const json = await res.json();
        const lists = (json && json.data && (json.data.lists || json.data.info)) || [];
        if (!Array.isArray(lists) || !lists.length) return null;
        const out = lists.map(item => {
            const cleaned = cleanKugouSongMeta({
                song: item.SongName || item.songname,
                oriSongName: item.OriSongName || item.ori_audio_name,
                suffix: item.Suffix || item.suffix_audio_name,
                fileName: item.FileName || item.filename,
                singer: item.SingerName || item.singername,
            });
            const song = cleaned.song || '未知歌曲';
            const singer = cleaned.singer || '未知歌手';
            const hash = item.FileHash || item.HQFileHash || item.SQFileHash || item.ResFileHash || item.hash || '';
            const album = String(item.AlbumName || item.album_name || '').replace(/<\/?em>/g, '') || '';
            const cover = String(item.Image || (item.trans_param && item.trans_param.union_cover) || item.album_img || '').replace('{size}', '400');
            const artists = Array.isArray(item.Singers) && item.Singers.length
                ? item.Singers.map((/** @type {any} */ s) => ({ id: String((s && s.id) || ''), mid: '', name: (s && s.name) || '' })).filter((/** @type {any} */ a) => a.name)
                : String(singer).split(/[/、,&;]+/).map(n => n.trim()).filter(Boolean).map(n => ({ id: '', mid: '', name: n }));
            return {
                id: hash,
                mid: hash,
                hash,
                song,
                singer,
                artists,
                album,
                duration: item.Duration || item.HQDuration || item.duration || 0,
                cover,
                source: 'kugou',
            };
        }).filter(item => item.hash);
        return out.length ? out : null;
    } catch (/** @type {any} */ e) {
        logWarn('musicApi', '[KuGou Vendor Search] 自建搜索不可用:', e && e.message);
        return null;
    }
}

/**
 * 时长归一化：vkeys 的 interval 为中文格式（"4分29秒"），酷狗等为秒数
 */
/** @param {any} s @returns {number} */
export function intervalToSec(s) {
    if (typeof s === 'number') return s > 0 ? s : 0;
    const str = String(s || '');
    if (!str) return 0;
    const h = str.match(/(\d+)\s*(?:小时|时|h)/);
    const m = str.match(/(\d+)\s*(?:分钟|分|m)/);
    const sec = str.match(/(\d+)\s*(?:秒|s|sec)/);
    if (!h && !m && !sec) {
        const n = parseInt(str, 10);
        return isNaN(n) ? 0 : n;
    }
    return (h ? +(/** @type {string} */ (h[1])) * 3600 : 0) + (m ? +(/** @type {string} */ (m[1])) * 60 : 0) + (sec ? +(/** @type {string} */ (sec[1])) : 0);
}

/**
 * QQ 解析池完整结果：除直链外带回 provider / quality / ext / cached / tried[]。
 * tried[] 是服务端逐 provider 记下的「每一级为什么失败」，取链详情面板（todos #15）
 * 直接用它，比翻控制台或猜 URL 前缀都准。
 * @returns {Promise<{url:string,provider:string,quality:string,ext:string,cached:boolean,tried:Array<any>,duration:number}|null>}
 */
/**
 * @param {string} mid
/**
 * @param {string} mid
 * @param {number} [dur]
 * @param {string} [quality]
 * @param {{ onTrial?: (url: string, channel: string) => void }} [opts]
 * @returns {Promise<any>}
 */
export async function qqResolveInfo(mid, dur, quality, opts) {
    if (!mid) return null;
    try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 5200);
        const params = new URLSearchParams({ mid });
        if (dur && dur > 30) params.set('dur', String(Math.round(dur)));
        if (quality) params.set('q', String(quality));
        let data;
        try {
            data = await fetch(`/api/qq/resolve?${params.toString()}`, { signal: ctl.signal }).then(r => r.json());
        } finally { clearTimeout(timer); }
        if (data && data.ok && data.url && data.url.startsWith('http')) {
            logInfo('musicApi', `[QQResolve] ${data.provider} 命中 (${data.quality}/${data.ext}${data.cached ? ', 缓存' : ''})`);
            return {
                url: data.url,
                provider: data.provider || '',
                quality: data.quality || '',
                ext: data.ext || '',
                cached: !!data.cached,
                tried: Array.isArray(data.tried) ? data.tried : [],
                duration: data.duration || 0,
            };
        }
        if (data && data.trial_url && typeof data.trial_url === 'string' && data.trial_url.startsWith('http')
            && opts && typeof opts.onTrial === 'function') {
            opts.onTrial(data.trial_url, 'qqResolve');
        }
        logWarn('musicApi', '[QQResolve] 解析池未命中，落回前端原链:', data && data.err);
    } catch (/** @type {any} */ e) {
        logWarn('musicApi', '[QQResolve] 本地解析池不可用，落回前端原链:', e.message);
    }
    return null;
}

/**
 * 本地解析池优先的 QQ 取链（服务端多API竞速 + VIP母带 + 防试听校验 + 15min缓存）
 * 本地服务器不在线或全源失败时返回 null，调用方落回前端原链
 * @returns {Promise<string|null>}
 */
/**
 * @param {string} mid
 * @param {number} [dur]
 * @param {string} [quality]
 * @returns {Promise<any>}
 */
export async function qqResolveUrl(mid, dur, quality) {
    const info = await qqResolveInfo(mid, dur, quality);
    return info ? info.url : null;
}

/**
 * 聚合跨源兜底（服务端 gdstudio 多源：酷我→网易），仅在前三源全失败时被调用
 * @returns {Promise<{url:string, cover:string}|null>}
 */
/**
 * @param {string} songTitle
 * @param {string} [singer]
 * @param {{ expSec?: number }} [opts]
 * @returns {Promise<any>}
 */
export async function fetchAggSameSongUrl(songTitle, singer = '', opts = {}) {
    if (!songTitle) return null;
    try {
        const params = new URLSearchParams({ title: songTitle });
        if (singer) params.set('artist', singer);
        const expSec = Number(opts && opts.expSec) || 0;
        if (expSec > 30) params.set('dur', String(Math.round(expSec)));
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 45000);
        let data;
        try {
            data = await fetch(`/api/agg/resolve?${params.toString()}`, { signal: ctl.signal }).then(r => r.json());
        } finally { clearTimeout(timer); }
        if (data && data.ok && data.url && data.url.startsWith('http')) {
            logInfo('musicApi', `[AggResolve] ${data.provider} 命中 (${data.quality}): ${data.song || ''}${data.artist_mismatch ? ' [歌手不符]' : ''}`);
            return { url: data.url, cover: '' };
        }
        logWarn('musicApi', '[AggResolve] 聚合兜底未命中:', data && data.err);
    } catch (/** @type {any} */ e) {
        logWarn('musicApi', '[AggResolve] 聚合兜底不可用:', e.message);
    }
    return null;
}

/* ---------- 酷我独立源（搜索界面第四源，走本地服务端 gdstudio 代理） ---------- */

/* 酷我搜索：返回与 vkeys 条目同构的列表 [{song,singer,id,source:'kuwo',interval,cover}]
   page 为真实后端翻页（gdstudio pages），单页上限实测 99 */
/**
 * @param {string} word
 * @param {number} [num]
 * @param {number} [page]
 * @returns {Promise<any>}
 */
export async function fetchKuwoSearch(word, num = 99, page = 1) {
    if (!word) return [];
    try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 5500);
        let data;
        try {
            data = await fetch(`/api/kuwo/search?word=${encodeURIComponent(word)}&num=${num}&page=${page}`, { signal: ctl.signal })
                .then(r => r.json());
        } finally { clearTimeout(timer); }
        if (data && data.ok && Array.isArray(data.list)) return data.list;
        logWarn('musicApi', '[Kuwo] 搜索失败:', data && data.err);
    } catch (/** @type {any} */ e) {
        logWarn('musicApi', '[Kuwo] 搜索不可用:', e.message);
    }
    return [];
}

/* 酷我取链：按用户播放音质走服务端阶梯校验与 bugpk 接口。成功返回直链字符串，失败 null */
/**
 * @param {any} songId
 * @param {string} [quality]
 * @returns {Promise<any>}
 */
export async function fetchKuwoUrl(songId, quality) {
    if (!songId) return null;
    // 1. 优先尝试本地后端 /api/kuwo/url（内置 bugpk 与 gdstudio 校验兜底）
    try {
        const params = new URLSearchParams({ id: String(songId) });
        if (quality) params.set('q', String(quality));
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 5500);
        let data;
        try {
            data = await fetch(`/api/kuwo/url?${params.toString()}`, { signal: ctl.signal }).then(r => r.json());
        } finally { clearTimeout(timer); }
        if (data && data.ok && data.url && data.url.startsWith('http')) {
            logInfo('musicApi', `[Kuwo] 取链命中 br=${data.quality}${data.cached ? ' (缓存)' : ''}`);
            return data.url;
        }
    } catch (/** @type {any} */ e) {
        logWarn('musicApi', '[Kuwo] 本地取链接口异常，尝试前端直连备用:', e.message);
    }

    // 2. 备用：前端直接/代理请求 bugpk 酷我接口
    try {
        const bpUrl = `https://api.bugpk.com/api/kuwo?url=https://www.kuwo.cn/play_detail/${encodeURIComponent(String(songId))}`;
        const res = await proxyFetch(bpUrl, { timeout: 8000 });
        const json = await res.json();
        const mUrl = (json && json.data && json.data.music_url) || '';
        if (mUrl && mUrl.startsWith('http')) {
            logInfo('musicApi', '[Kuwo] bugpk 直链获取成功');
            return mUrl;
        }
    } catch (/** @type {any} */ e) { logWarn('musicApi', e); }

    return null;
}

/**
 * 酷我音乐一站式获取：单次调用同时获取播放直链、高清封面、官方歌词
 * 若酷我因 VIP/付费版权返回限制（如周杰伦等），自动平滑回退到 QQ音乐/酷狗 原唱直链与逐字歌词
 */
/**
 * @param {any} songId
/**
 * @param {any} songId
 * @param {string} [songTitle]
 * @param {string} [singer]
 * @param {{ directOnly?: boolean }} [opts]
 * @returns {Promise<any>}
 */
export async function getKuwoPlayInfo(songId, songTitle = '', singer = '', opts = {}) {
    const sid = songId ? String(songId).trim() : '';
    const cleanTitle = (songTitle || '').replace(/<\/?em>/g, '').trim();
    const cleanSinger = (singer || '').replace(/<\/?em>/g, '').trim();
    const directOnly = !!(opts && opts.directOnly);

    // 1. 优先尝试本地后端 /api/kuwo/detail (内置 bugpk 接口与 15min 缓存)
    if (sid) {
        const ctl = new AbortController();
        const tid = setTimeout(() => ctl.abort(), 3800);
        try {
            const data = await fetch(`/api/kuwo/detail?id=${encodeURIComponent(sid)}`, { signal: ctl.signal }).then(r => r.json());
            if (data && data.ok && data.url) {
                /** @type {any[]} */
    let parsedList = [];
                if (data.lrc && data.lrc.includes('[')) {
                    parsedList = parseLrc(data.lrc).map((item, index, arr) => ({
                        start: item.time,
                        end: index < arr.length - 1 ? arr[index + 1].time : item.time + 5000,
                        original: item.text,
                        words: []
                    }));
                }
                logInfo('musicApi', `[Kuwo] 官方直链获取成功: ${cleanTitle || sid}`);
                return {
                    url: data.url,
                    cover: data.cover || '',
                    lrc: data.lrc || '',
                    parsedList: parsedList,
                    title: data.title || cleanTitle,
                    artist: data.artist || cleanSinger,
                    provider: 'kuwo'
                };
            }
        } catch (/** @type {any} */ e) { logWarn('musicApi', e); } finally { clearTimeout(tid); }

        if (directOnly) return null;

        // 2. 备用：直连/代理请求 bugpk 酷我接口
        try {
            const bpUrl = `https://api.bugpk.com/api/kuwo?url=https://www.kuwo.cn/play_detail/${encodeURIComponent(sid)}`;
            const res = await proxyFetch(bpUrl, { timeout: 3500 });
            const json = await res.json();
            if (json && json.data && json.data.music_url) {
                const d = json.data;
                /** @type {any[]} */
    let parsedList = [];
                if (d.lyrics_url && d.lyrics_url.includes('[')) {
                    parsedList = parseLrc(d.lyrics_url).map((item, index, arr) => ({
                        start: item.time,
                        end: index < arr.length - 1 ? arr[index + 1].time : item.time + 5000,
                        original: item.text,
                        words: []
                    }));
                }
                logInfo('musicApi', `[Kuwo] bugpk 直链获取成功: ${cleanTitle || sid}`);
                return {
                    url: d.music_url,
                    cover: d.pic || d.albumpic || d.pic120 || '',
                    lrc: d.lyrics_url || '',
                    parsedList: parsedList,
                    title: d.title || cleanTitle,
                    artist: d.artist || cleanSinger,
                    provider: 'kuwo'
                };
            }
        } catch (/** @type {any} */ e) { logWarn('musicApi', e); }
    }

    // 3. 酷我 VIP / 付费限制歌曲平滑跨源回退（周杰伦等巨星原唱版权主要在 QQ 音乐）
    const searchWord = `${cleanTitle} ${cleanSinger}`.trim();
    if (searchWord) {
        logWarn('musicApi', `[Kuwo] 该歌曲在酷我为VIP付费歌曲，自动平滑启用原唱高音质解析: ${searchWord}`);
        try {
            const rawCandidates = await _crossSearchQQ(searchWord);
            const matchedQQ = rankCrossSourceCandidates(rawCandidates, cleanTitle, cleanSinger);
            for (const bestSong of matchedQQ.slice(0, 2)) {
                if (!bestSong || (!bestSong.mid && !bestSong.id)) continue;
                const qqHit = await _resolveQQCandidateUrl(bestSong);
                if (qqHit && qqHit.url) {
                    /** @type {any} */
                    let lyricObj = {};
                    try {
                        lyricObj = await fetchLyricWithFallback(String(bestSong.mid || bestSong.id), 'tencent') || {};
                    } catch (/** @type {any} */ e) { logWarn('musicApi', e); }
                    return {
                        url: qqHit.url,
                        cover: qqHit.cover || bestSong.cover || '',
                        lrc: lyricObj.yrc || lyricObj.lrc || '',
                        parsedList: lyricObj.parsedList || [],
                        lyricObj: lyricObj,
                        title: bestSong.song || cleanTitle,
                        artist: bestSong.singer || cleanSinger,
                        provider: qqHit.provider || 'qqResolve',
                    };
                }
            }
        } catch (/** @type {any} */ e) {
            logWarn('musicApi', '[Kuwo Fallback] QQ原唱回退异常:', e.message);
        }
    }

    return null;
}

/* 酷我封面：优先从本地 /api/kuwo/pic 或 bugpk 获取 500x500 高清封面。失败返回 '' */
/** @param {any} songId @returns {Promise<any>} */
export async function fetchKuwoPic(songId) {
    if (!songId) return '';
    try {
        const data = await fetch(`/api/kuwo/pic?id=${encodeURIComponent(String(songId))}`).then(r => r.json());
        if (data && data.ok && data.url) return data.url;
    } catch (/** @type {any} */ e) { /* 静默 */ }
    try {
        const bpUrl = `https://api.bugpk.com/api/kuwo?url=https://www.kuwo.cn/play_detail/${encodeURIComponent(String(songId))}`;
        const res = await proxyFetch(bpUrl, { timeout: 6000 });
        const json = await res.json();
        const pic = (json && json.data && (json.data.pic || json.data.albumpic || json.data.pic120)) || '';
        if (pic && pic.startsWith('http')) return pic;
    } catch (/** @type {any} */ e) { logWarn('musicApi', e); }
    return '';
}

/**
 * 酷我歌词获取：通过本地 /api/kuwo/lyric 或 bugpk 获取官方 LRC 歌词，失败回退全网原唱歌词
 */
/**
 * @param {any} songInfo
 * @returns {Promise<any>}
 */
/** @param {any} songInfo @param {{allowCrossFallback?:boolean}} [opts] @returns {Promise<any>} */
export async function fetchKuwoLyric(songInfo, opts = {}) {
    let songId = typeof songInfo === 'object' ? songInfo.id : songInfo;
    const title = typeof songInfo === 'object' ? (songInfo.song || songInfo.name || songInfo.title || '') : '';
    const singer = typeof songInfo === 'object' ? (songInfo.singer || songInfo.artist || '') : '';
    /** @type {{title?:string, artist?:string, album?:string, duration?:number}} */
    let matchedMeta = {
        title: typeof songInfo === 'object' && songId ? title : '',
        artist: typeof songInfo === 'object' && songId ? singer : '',
        album: typeof songInfo === 'object' ? (songInfo.album || '') : '',
        duration: typeof songInfo === 'object' ? (Number(songInfo.duration) || 0) : 0,
    };

    // 1. 如果没有有效 ID（例如从其他源切到酷我歌词），先通过酷我搜索匹配最接近的歌曲获取 ID 与真实元数据
    if (!songId && title) {
        try {
            const list = await fetchKuwoSearch(`${title} ${singer}`.trim(), 8, 1);
            if (list && list.length > 0) {
                const wantTitle = toSimplified(title).toLowerCase().replace(/[([（【][^)\]）】]*[)\]）】]/g, '').replace(/\s+/g, '');
                const wantSinger = toSimplified(singer).toLowerCase();
                const origJunk = JUNK_SONG_PATTERN.test(title) || INSTRUMENTAL_TAG.test(title);
                const scored = list.map((/** @type {any} */ it, /** @type {number} */ idx) => {
                    const gotTitle = toSimplified(it.song || '').toLowerCase().replace(/[([（【][^)\]）】]*[)\]）】]/g, '').replace(/\s+/g, '');
                    const gotSinger = toSimplified(it.singer || '').toLowerCase();
                    let sc = 0;
                    if (gotTitle && gotTitle === wantTitle) sc += 50;
                    else if (gotTitle && wantTitle && (gotTitle.includes(wantTitle) || wantTitle.includes(gotTitle))) sc += 25;
                    if (wantSinger && gotSinger && (gotSinger.includes(wantSinger) || wantSinger.includes(gotSinger))) sc += 25;
                    if (!origJunk && (JUNK_SONG_PATTERN.test(it.song || '') || INSTRUMENTAL_TAG.test(it.song || ''))) sc -= 40;
                    return { it, sc, idx };
                }).sort((/** @type {any} */ a, /** @type {any} */ b) => (b.sc - a.sc) || (a.idx - b.idx));
                const best = (scored[0] && scored[0].it) || list[0];
                songId = best.id;
                matchedMeta = {
                    title: best.song || '',
                    artist: best.singer || '',
                    album: best.album || '',
                    duration: Number(best.duration) || 0,
                };
            }
        } catch (/** @type {any} */ e) { logWarn('musicApi', e); }
    }

    // 2. 尝试本地后端 /api/kuwo/lyric（带超时，防挂起导致歌词永久空）
    if (songId) {
        try {
            const data = await fetchJsonWithTimeout(`/api/kuwo/lyric?id=${encodeURIComponent(String(songId))}`, 8000);
            if (data && data.ok && data.lrc && data.lrc.includes('[')) {
                const parsedList = parseLrc(data.lrc).map((item, index, arr) => ({
                    start: item.time,
                    end: index < arr.length - 1 ? arr[index + 1].time : item.time + 5000,
                    original: item.text,
                    words: []
                }));
                if (parsedList.length > 0) {
                    logInfo('musicApi', `[Kuwo Lyric] 本地接口获取成功 (${parsedList.length} 行)`);
                    return { parsedList, lrc: data.lrc, source: 'kuwo', ...matchedMeta };
                }
            }
        } catch (/** @type {any} */ e) { logWarn('musicApi', e); }

        // 3. 备用：直接/代理调用 bugpk 接口
        try {
            const bpUrl = `https://api.bugpk.com/api/kuwo?url=https://www.kuwo.cn/play_detail/${encodeURIComponent(String(songId))}`;
            const res = await proxyFetch(bpUrl, { timeout: 8000 });
            const json = await res.json();
            const lrcText = (json && json.data && json.data.lyrics_url) || '';
            if (lrcText && lrcText.includes('[')) {
                const parsedList = parseLrc(lrcText).map((item, index, arr) => ({
                    start: item.time,
                    end: index < arr.length - 1 ? arr[index + 1].time : item.time + 5000,
                    original: item.text,
                    words: []
                }));
                if (parsedList.length > 0) {
                    logInfo('musicApi', `[Kuwo Lyric] bugpk 获取成功 (${parsedList.length} 行)`);
                    return { parsedList, lrc: lrcText, source: 'kuwo', ...matchedMeta };
                }
            }
        } catch (/** @type {any} */ e) { logWarn('musicApi', e); }
    }

    // 4. 酷我因 VIP/版权未返回歌词时：按允许开关决定是否回退 QQ音乐
    if (opts && opts.allowCrossFallback === false) return {};
    const searchWord = `${title} ${singer}`.trim();
    if (searchWord) {
        try {
            const qRes = await fetch(`${API_BASE}/tencent?word=${encodeURIComponent(searchWord)}&num=3`).then(r => r.json()).catch(() => ({}));
            if (qRes.code === 200 && qRes.data && qRes.data.length > 0) {
                const best = Array.isArray(qRes.data) ? qRes.data[0] : qRes.data;
                if (best && (best.mid || best.id)) {
                    const lyricData = await fetchLyricWithFallback(String(best.mid || best.id), 'tencent');
                    if (lyricData && (lyricData.yrc || lyricData.lrc)) {
                        return lyricData;
                    }
                }
            }
        } catch (/** @type {any} */ e) { logWarn('musicApi', e); }
    }

    return {};
}

/**
 * 获取酷狗音乐播放链接与歌曲大图
 * 若酷狗官方因版权/VIP返回空，优先通过 QQ音乐(ygking) 检索原唱高音质音频流
 */
/* ★ 跨源兜底的「歌名可信度」判据（2026-10-03）。
   用户实测：「同一首歌下一曲后竟然从网易云取链，并且显示是纯音乐（上一首刚刚
   还有歌词）」。起因就是下面两条跨源分支**只看歌手名**：网易/QQ 搜索里同名同歌手的
   「纯音乐 / 伴奏 / 钢琴版」会直接过关，于是拿一段没有歌词的伴奏当原曲播。
   判据两段：① 归一化歌名要对得上（去括号补充说明后相等或互相包含）；
   ② 原始标题里不能带纯音乐/伴奏这类换皮标记。 */
const INSTRUMENTAL_TAG = /纯音乐|伴奏|instrumental|off\s*vocal|karaoke|无人声|钢琴版|吉他版|试听|官方伴奏|伴唱|消音|和声|铃声|有声书|朗诵/i;
const JUNK_SONG_PATTERN = /[(（[【](?:DJ版|剪辑版|片段|抖音版|翻唱|Cover|伴奏|Instrumental|短版|Short|减速版|加速版|Live)[)）\]】]|(?:DJ版|剪辑版|片段|伴奏|伴唱)/i;
const VERSION_JUNK_TAG = /[(（[【].*?(?:DJ版?|Remix|翻唱|Cover|加速版?|减速版?|0\.\d+x|1\.\d+x|Sped\s*Up|Slowed|Nightcore|剪辑版|短版|Short|片段|戏腔).*?[）)\]】]|(?:\bDJ版?\b|\bCover\b|\bRemix\b|翻唱|剪辑版|加速版?|减速版?|片段)/i;
const LIVE_VERSION_TAG = /[(（[【].*?(?:Live|现场|演唱会).*?[）)\]】]|\bLive\b/i;
const UNKNOWN_SINGER_RE = /^(?:未知歌手|未知|unknown|various\s*artists?|群星)$/i;

/** 归一化比较字符串（简体转换 + NFKC + 去括号 + 去标点空白 + 小写） */
/** @param {any} s @returns {string} */
function _normCmpCore(s) {
    return toSimplified(String(s == null ? '' : s))
        .normalize('NFKC')
        .replace(/<[^>]*>/g, '')
        .replace(/[（(【[][^）)】\]]*[）)】\]]/g, '')
        .replace(/[\p{P}\p{S}\s\u3000]/gu, '')
        .toLowerCase()
        .trim();
}

/** 仅剥除括号与 HTML，保留副标题分隔符以便识别 "歌名 - 副标题" */
/** @param {any} s @returns {string} */
function _stripCrossBrackets(s) {
    return toSimplified(String(s == null ? '' : s))
        .normalize('NFKC')
        .replace(/<[^>]*>/g, '')
        .replace(/[（(【[][^）)】\]]*[）)】\]]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * 判别归一化歌名是否等价：允许括号补充消去后相等、简繁等价、以及分隔符引出的副标题，
 * 禁止无分隔符的任意子串误匹配（如 "十年" 误中 "十年人间"、"爱" 误中 "爱在西元前"）。
 * @param {string} rawCand
 * @param {string} rawTarget
 * @returns {'exact' | 'subtitle' | null}
 */
function _classifyCrossTitleMatch(rawCand, rawTarget) {
    const cCore = _normCmpCore(rawCand);
    const tCore = _normCmpCore(rawTarget);
    if (!cCore || !tCore) return null;
    if (cCore === tCore) return 'exact';

    const cMain = _normCmpCore((_stripCrossBrackets(rawCand).split(/\s[-—]\s|[：:]/)[0]) || '');
    const tMain = _normCmpCore((_stripCrossBrackets(rawTarget).split(/\s[-—]\s|[：:]/)[0]) || '');
    if (cMain && cMain === tCore) return 'subtitle';
    if (tMain && tMain === cCore) return 'subtitle';
    if (cMain && tMain && cMain === tMain) return 'subtitle';
    return null;
}

/** 从歌手字符串提取可比较的多token列表（兼容 "A / B"、"A、B"、"G.E.M. 邓紫棋"） */
/** @param {any} s @returns {string[]} */
function _splitCrossArtistTokens(s) {
    const cleaned = toSimplified(String(s == null ? '' : s))
        .normalize('NFKC')
        .replace(/<\/?em>/gi, '')
        .replace(/<[^>]*>/g, '')
        .trim();
    if (!cleaned || UNKNOWN_SINGER_RE.test(cleaned)) return [];
    const pieces = cleaned.split(/[/、,&;+×·]+/);
    /** @type {Set<string>} */
    const out = new Set();
    for (const p of pieces) {
        const piece = p.trim();
        if (!piece || UNKNOWN_SINGER_RE.test(piece)) continue;
        const full = _normCmpCore(piece);
        if (full) out.add(full);
        const noBr = _normCmpCore(piece.replace(/[（(][^)）]*[)）]/g, ''));
        if (noBr) out.add(noBr);
        for (const run of piece.toLowerCase().match(/[\p{Script=Han}]+|[a-z0-9]+/gu) || []) {
            if (run.length >= 2) out.add(run);
        }
    }
    return Array.from(out);
}

/** 评估两位歌手是否有实质性交集 */
/** @param {any} candSinger @param {any} wantSinger @returns {{ hasConstraint: boolean, matched: boolean, overlap: number }} */
function _matchCrossArtist(candSinger, wantSinger) {
    const wantToks = _splitCrossArtistTokens(wantSinger);
    if (!wantToks.length) return { hasConstraint: false, matched: true, overlap: 0 };
    const candToks = _splitCrossArtistTokens(candSinger);
    if (!candToks.length) return { hasConstraint: true, matched: false, overlap: 0 };
    let overlap = 0;
    for (const wt of wantToks) {
        const hit = candToks.some(ct =>
            ct === wt || (Math.min(ct.length, wt.length) >= 4 && (ct.includes(wt) || wt.includes(ct)))
        );
        if (hit) overlap++;
    }
    return { hasConstraint: true, matched: overlap > 0, overlap };
}

/** 归一化歌名：去 (Live)/（伴奏）/【…】 这类括号补充、去 HTML 标记、去空白、小写
 *  （导出仅为可测：tests/js/test_music_api_fallback.js 钉住跨源候选的可信度判据） */
/** @param {any} s @returns {string} */
export function normSongName(s) {
    return String(s == null ? '' : s)
        .replace(/[（(【].*?[）)】]/g, '')
        .replace(/\[.*?\]/g, '')
        .replace(/<[^>]*>/g, '')
        .replace(/\s+/g, '')
        .toLowerCase();
}
/** 跨源候选是否可信：歌名精确或副标题等价，且不是纯音乐/伴奏/DJ/翻唱等换皮版本。
 *  （导出仅为可测，见 normSongName 注释） */
/** @param {any} cand @param {string} cleanTitle @returns {boolean} */
export function isTrustworthyCrossMatch(cand, cleanTitle) {
    if (!cand) return false;
    const rawSong = String(cand.song || cand.name || cand.title || '');
    const rawSinger = String(cand.singer || cand.artist || '');
    const raw = `${rawSong} ${rawSinger}`;
    if (INSTRUMENTAL_TAG.test(raw)) return false;
    if (!VERSION_JUNK_TAG.test(String(cleanTitle || '')) && VERSION_JUNK_TAG.test(rawSong)) return false;
    const ct = normSongName(rawSong);
    const nt = normSongName(cleanTitle);
    if (!ct || !nt) return true;   /* 歌名缺失时不额外否决，仍由调用方的歌手判定兜底 */
    return _classifyCrossTitleMatch(rawSong, cleanTitle) !== null;
}

/**
 * 统一跨源候选筛选与打分重排：同时约束歌名等价、歌手匹配、换皮过滤与时长接近度。
 * 任一必需维度不通过即淘汰（绝不盲目回落 candidates[0]）。
 * @param {any[]} list
 * @param {string} title
 * @param {string} [singer]
 * @param {{ expSec?: number }} [opts]
 * @returns {any[]}
 */
export function rankCrossSourceCandidates(list, title, singer = '', opts = {}) {
    if (!Array.isArray(list) || list.length === 0) return [];
    const wantTitle = stripEm(title);
    const wantSinger = stripEm(singer);
    if (!wantTitle) return [];
    const wantLive = LIVE_VERSION_TAG.test(wantTitle);
    const rawExp = Number(opts && opts.expSec) || 0;
    const expSec = rawExp > 10000 ? Math.round(rawExp / 1000) : rawExp;

    /** @type {Array<{ item: any, score: number, idx: number }>} */
    const scored = [];
    for (let idx = 0; idx < list.length; idx++) {
        const item = list[idx];
        if (!item) continue;
        const rawSong = String(item.song || item.name || item.title || '').trim();
        if (!rawSong) continue;
        if (!isTrustworthyCrossMatch(item, wantTitle)) continue;

        const titleKind = _classifyCrossTitleMatch(rawSong, wantTitle);
        if (!titleKind) continue;

        const candSinger = String(item.singer || item.artist || '').trim();
        const artRes = _matchCrossArtist(candSinger, wantSinger);
        if (artRes.hasConstraint && !artRes.matched) continue;

        let candSec = intervalToSec(item.interval) || Number(item.duration) || 0;
        if (candSec > 10000) candSec = Math.round(candSec / 1000);
        let durScore = 0;
        if (expSec > 30 && candSec > 0) {
            const diff = Math.abs(candSec - expSec);
            if (diff > Math.max(30, expSec * 0.30)) continue;
            if (diff <= 6) durScore = 25;
            else if (diff <= 15) durScore = 10;
            else durScore = -15;
        }

        const candLive = LIVE_VERSION_TAG.test(rawSong);
        let score = titleKind === 'exact' ? 100 : 72;
        if (wantLive === candLive) score += 15;
        score += artRes.overlap * 20 + durScore;
        if (toSimplified(rawSong).toLowerCase() === toSimplified(wantTitle).toLowerCase()) score += 8;
        scored.push({ item, score, idx });
    }
    scored.sort((a, b) => (b.score - a.score) || (a.idx - b.idx));
    return scored.map(x => x.item);
}

/** 解析单个 QQ 候选曲目的直链与来源通道（自建优先，未命中立刻走本地解析池 → vkeys） */
/** @param {any} cand @returns {Promise<{ url: string, cover: string, id: string, mid: string, provider: string } | null>} */
async function _resolveQQCandidateUrl(cand) {
    if (!cand || (!cand.mid && !cand.id)) return null;
    const userQ = (globalThis.appSettings && globalThis.appSettings.quality && globalThis.appSettings.quality.qqPlayback) || '320';
    const shHooks = getSelfhostPlayHooks();
    if (cand.mid && shHooks && typeof shHooks.qq === 'function') {
        try {
            const shUrl = await shHooks.qq(cand.mid, userQ, cand.mediaMid || '');
            if (shUrl) {
                return { url: shUrl, cover: cand.cover || '', id: String(cand.id || cand.mid), mid: cand.mid, provider: 'selfhostQQ' };
            }
        } catch (/** @type {any} */ e) { logWarn('musicApi', '[QQ] 自建取链异常:', e && e.message); }
    }
    if (cand.mid) {
        const durSec = intervalToSec(cand.interval) || Number(cand.duration) || 0;
        const resolved = await qqResolveUrl(cand.mid, durSec, userQ);
        if (resolved) {
            return { url: resolved, cover: cand.cover || '', id: String(cand.id || cand.mid), mid: cand.mid, provider: 'qqResolve' };
        }
    }
    if (cand.id) {
        const vkCtl = new AbortController();
        const vkTimer = setTimeout(() => vkCtl.abort(), 3200);
        try {
            const vkRes = await fetch(`${API_BASE}/tencent?id=${cand.id}`, { signal: vkCtl.signal }).then(r => r.json()).catch(() => ({}));
            if (vkRes && vkRes.code === 200 && vkRes.data && vkRes.data.url) {
                return { url: vkRes.data.url, cover: cand.cover || '', id: String(cand.id), mid: cand.mid || '', provider: 'vkeysPrefetch' };
            }
        } catch (/** @type {any} */ e) { logCatch('musicApi', e); } finally { clearTimeout(vkTimer); }
    }
    return null;
}

/** 解析单个网易云候选曲目的直链与来源通道（自建 → byfuns → 官方外链） */
/** @param {any} cand @param {string[]} levels @param {boolean} [allowOuter=true] @param {number} [expSec=0] @returns {Promise<{ url: string, cover: string, id: string, provider: string } | null>} */
async function _resolveNeteaseCandidateUrl(cand, levels, allowOuter = true, expSec = 0) {
    if (!cand || !cand.id) return null;
    const shHooks = getSelfhostPlayHooks();
    const userLevel = (globalThis.appSettings && globalThis.appSettings.quality && globalThis.appSettings.quality.neteasePlayback) || 'exhigh';
    if (shHooks && typeof shHooks.netease === 'function') {
        try {
            const shUrl = await shHooks.netease(cand.id, userLevel, null, expSec ? { expSec } : {});
            if (shUrl) {
                return { url: shUrl, cover: cand.cover || '', id: String(cand.id), provider: 'selfhostNetease' };
            }
        } catch (/** @type {any} */ e) { logWarn('musicApi', '[Netease] 自建取链异常:', e && e.message); }
    }
    const byHit = await _fetchByfunsPlayUrl(cand.id, levels, '[跨源] ');
    if (byHit) {
        return { url: byHit.url, cover: cand.cover || '', id: String(cand.id), provider: 'byfuns' };
    }
    if (allowOuter) {
        return { url: `https://music.163.com/song/media/outer/url?id=${cand.id}`, cover: cand.cover || '', id: String(cand.id), provider: 'neteaseOuter' };
    }
    return null;
}

/**
 * @param {string} hash
 * @param {string} [songTitle]
 * @param {string} [singer]
 * @param {string} [quality]
 * @param {{ directOnly?: boolean }} [opts]
 * @returns {Promise<any>}
 */
export async function getKugouPlayInfo(hash, songTitle = '', singer = '', quality = '320', opts = {}) {
    // 1. 尝试酷狗官方 playInfo
    if (hash) {
        try {
            const qParam = quality ? `&quality=${encodeURIComponent(quality)}` : '';
            const url = `https://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=${hash}${qParam}`;
            const res = await proxyFetch(url, { timeout: 2800 });
            const json = await res.json();
            let playUrl = json.url || json.backup_url;
            if (Array.isArray(playUrl)) playUrl = playUrl[0];
            const img = (json.imgUrl || json.album_img || '').replace('{size}', '500');
            if (typeof playUrl === 'string' && playUrl.startsWith('http')) {
                return { url: playUrl, cover: img || '', provider: 'kugou', mvHash: String(json.mvhash || '') };
            }
        } catch (/** @type {any} */ e) {
            logWarn('musicApi', '[KuGou Play] playInfo 获取失败:', e.message);
        }
    }
    if (opts && opts.directOnly) return null;

    // 2. 跨源原唱音频流回退（严格匹配歌名+歌手）
    const cleanTitle = stripEm(songTitle);
    const cleanSinger = stripEm(singer);
    const searchWord = `${cleanTitle} ${cleanSinger}`.trim();

    if (searchWord && cleanTitle) {
        // ① 优先检索 QQ 音乐（自建 QQ vendor 优先 → 解析池 → 公网 vkeys 兜底）
        try {
            const rawQQ = await _crossSearchQQ(searchWord);
            const matchedQQ = rankCrossSourceCandidates(rawQQ, cleanTitle, cleanSinger);
            for (const bestSong of matchedQQ.slice(0, 2)) {
                const hit = await _resolveQQCandidateUrl(bestSong);
                if (hit && hit.url) return { url: hit.url, cover: hit.cover, provider: hit.provider };
            }
        } catch (/** @type {any} */ e) {
            logWarn('musicApi', '[KuGou Play] QQ 音乐音频流调度异常:', e.message);
        }

        // ② 次选检索网易云音乐（自建 Netease vendor 优先 → 公网 byfuns/外链 兜底）
        try {
            const rawNcm = await _crossSearchNetease(searchWord);
            const matchedNcm = rankCrossSourceCandidates(rawNcm, cleanTitle, cleanSinger);
            for (const validSong of matchedNcm.slice(0, 2)) {
                const hit = await _resolveNeteaseCandidateUrl(validSong, ['exhigh', 'lossless', 'higher', 'standard', 'hires']);
                if (hit && hit.url) return { url: hit.url, cover: hit.cover, provider: hit.provider };
            }
        } catch (/** @type {any} */ e) {
            logCatch('musicApi', e);
        }
    }

    return null;
}

/**
 * 搜索歌曲
 * @param {string} source - 'tencent' | 'netease' | 'kugou'
 * @param {string} keyword - 搜索关键词
 * @returns {Promise<{success: boolean, list?: Array<any>, message?: string}>}
 */
export async function apiSearchSongs(source, keyword) {
    if (!keyword) return { success: false, message: '请输入关键词' };
    if (source === 'kugou') {
        return await searchKugouSongs(keyword);
    }
    try {
        const url = `${API_BASE}/${source}?word=${encodeURIComponent(keyword)}&num=60`;
        /* ★ 走本地代理（proxyFetch 依次 /proxy?url= → 127.0.0.1:8001/proxy → 直连），
           避免浏览器直连 api.vkeys.cn 因跨域(CORS)被拦而返回空、被上层误判回退酷我 */
        const res = await proxyFetch(url);
        const json = await res.json().catch(() => ({}));
        if (json.code !== 200 || !json.data) {
            return { success: false, message: json.message || '搜索失败' };
        }
        const list = Array.isArray(json.data) ? json.data : [json.data];
        return { success: true, list };
    } catch (/** @type {any} */ err) {
        logError('musicApi', '搜索出错:', err);
        return { success: false, message: '搜索失败，请检查网络' };
    }
}

/**
 * 酷狗官方 playInfo 直链（免费歌有效；VIP/付费歌返回空 url，status=0）
 * 独立于 getKugouPlayInfo：不绕行 QQ 中间链，避免拿到失效试听地址
 */
/** @param {string} hash @returns {Promise<any>} */
export async function getKugouDirectUrl(hash) {
    if (!hash) return null;
    const url = `https://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=${hash}`;
    const res = await proxyFetch(url, { timeout: 5000 });
    const json = await res.json();
    let playUrl = json.url;
    if (!playUrl && json.backup_url) {
        playUrl = Array.isArray(json.backup_url) ? json.backup_url[0] : json.backup_url;
    }
    if (typeof playUrl === 'string' && playUrl.startsWith('http')) return playUrl;
    /* ★ 留痕：付费/VIP 曲目在这里固定是 status=0 + error='需要付费'（实测连 128k 都拒）。
       以前直接 return null，现象是「酷狗源取不到，但不知道为什么」。
       酷狗自建链路目前也**未接线**（vendor `/song/url` 可以取到链接，但会被风控挑战
       `ssa-code`，需先过一次第三方授权验证，见 selfhost-runtime.js 顶部说明），
       所以付费曲只能靠跨源（网易云/酷我）兜底。 */
    logWarn('musicApi', `[酷狗] 公网接口未给直链（status=${json.status} error=${json.error || ''}），需跨源兜底`);
    return null;
}

/** 清洗跨源搜索关键词：去 emoji/特殊符号/控制符、压缩多余空白 */
/** @param {any} s @returns {string} */
function stripEm(s) {
    return String(s == null ? '' : s)
        .replace(/[\p{So}\p{Cf}\u200D]/gu, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * 读取本地自建设置里的网易可选参数（realIP / proxy），未设置或无存储安全返回空串。
 * @returns {string}
 */
function _readNeteaseSelfhostExtras() {
    try {
        if (typeof localStorage === 'undefined') return '';
        const raw = localStorage.getItem('selfhost_prefs');
        const parsed = raw ? JSON.parse(raw) : null;
        const neOpts = (parsed && parsed.options && parsed.options.netease) || {};
        const extras = [];
        if (neOpts.realIP && String(neOpts.realIP).trim()) {
            extras.push(`realIP=${encodeURIComponent(String(neOpts.realIP).trim())}`);
        }
        if (neOpts.proxy && String(neOpts.proxy).trim()) {
            extras.push(`proxy=${encodeURIComponent(String(neOpts.proxy).trim())}`);
        }
        return extras.length ? '&' + extras.join('&') : '';
    } catch (/** @type {any} */ e) {
        logCatch('musicApi', e);
        return '';
    }
}

/**
 * 跨源搜索 QQ 候选（本机自建 /getSearchByKey 优先 → 公网 vkeys 兜底）。
 * @param {string} searchWord
 * @returns {Promise<any[]>}
 */
async function _crossSearchQQ(searchWord) {
    const q = String(searchWord || '').trim();
    if (!q) return [];
    const shCtl = new AbortController();
    const shTimer = setTimeout(() => shCtl.abort(), 3800);
    try {
        const inner = `/getSearchByKey?key=${encodeURIComponent(q)}&limit=5&page=1&_t=${Date.now()}`;
        const res = await fetch(`/api/selfhost/qq/proxy?path=${encodeURIComponent(inner)}`, { signal: shCtl.signal });
        if (res && res.ok) {
            const j = await res.json().catch(() => null);
            /** @type {any[]} */
            const raw = (j && j.response && j.response.data && j.response.data.song && j.response.data.song.list) || [];
            if (Array.isArray(raw) && raw.length > 0) {
                return raw.map((/** @type {any} */ it) => ({
                    id: String(it.songid || it.songmid || ''),
                    mid: String(it.songmid || ''),
                    mediaMid: String(it.strMediaMid || (it.file && it.file.media_mid) || ''),
                    song: String(it.songname || ''),
                    singer: Array.isArray(it.singer) ? it.singer.map((/** @type {any} */ s) => s && s.name).filter(Boolean).join('/') : String(it.singer || ''),
                    album: String(it.albumname || ''),
                    cover: it.albummid ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${it.albummid}.jpg` : '',
                    interval: parseInt(String(it.interval ?? 0), 10) || 0,
                    duration: parseInt(String(it.interval ?? 0), 10) || 0,
                    source: 'tencent',
                })).filter((it) => it.id || it.mid);
            }
        }
    } catch (/** @type {any} */ e) {
        logCatch('musicApi', e);
    } finally {
        clearTimeout(shTimer);
    }

    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 2800);
    try {
        const qqRes = await fetch(`${API_BASE}/tencent?word=${encodeURIComponent(q)}&num=5`, { signal: ctl.signal }).then(r => r.json()).catch(() => ({}));
        if (qqRes && qqRes.code === 200 && qqRes.data) {
            return Array.isArray(qqRes.data) ? qqRes.data : [qqRes.data];
        }
    } catch (/** @type {any} */ e) {
        logCatch('musicApi', e);
    } finally {
        clearTimeout(timer);
    }
    return [];
}

/**
 * 跨源搜索网易云候选（本机自建 /cloudsearch 优先 → 公网 vkeys 兜底）。
 * @param {string} searchWord
 * @returns {Promise<any[]>}
 */
async function _crossSearchNetease(searchWord) {
    const q = String(searchWord || '').trim();
    if (!q) return [];
    const shCtl = new AbortController();
    const shTimer = setTimeout(() => shCtl.abort(), 3200);
    try {
        const extras = _readNeteaseSelfhostExtras();
        const inner = `/cloudsearch?keywords=${encodeURIComponent(q)}&limit=5&type=1${extras}&_t=${Date.now()}`;
        const res = await fetch(`/api/selfhost/netease/proxy?path=${encodeURIComponent(inner)}`, { signal: shCtl.signal });
        if (res && res.ok) {
            const j = await res.json().catch(() => null);
            /** @type {any[]} */
            const raw = (j && j.result && Array.isArray(j.result.songs)) ? j.result.songs : [];
            if (raw.length > 0) {
                return raw.map((/** @type {any} */ it) => {
                    const al = it.al || it.album || {};
                    const pic = String(al.picUrl || '');
                    const ars = Array.isArray(it.ar) ? it.ar : (Array.isArray(it.artists) ? it.artists : []);
                    const sec = Math.round(Number(it.dt || it.duration || 0) / 1000);
                    return {
                        id: String(it.id || ''),
                        song: String(it.name || ''),
                        singer: ars.map((/** @type {any} */ a) => a && a.name).filter(Boolean).join('/'),
                        album: String(al.name || ''),
                        cover: pic ? pic.replace(/^http:\/\//i, 'https://') : '',
                        interval: sec,
                        duration: sec,
                        source: 'netease',
                    };
                }).filter((/** @type {any} */ it) => it.id);
            }
        }
    } catch (/** @type {any} */ e) {
        logCatch('musicApi', e);
    } finally {
        clearTimeout(shTimer);
    }

    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 2800);
    try {
        const res = await fetch(`${API_BASE}/netease?word=${encodeURIComponent(q)}&num=5`, { signal: ctl.signal }).then(r => r.json()).catch(() => ({}));
        if (res && res.code === 200 && res.data) {
            return Array.isArray(res.data) ? res.data : [res.data];
        }
    } catch (/** @type {any} */ e) {
        logCatch('musicApi', e);
    } finally {
        clearTimeout(timer);
    }
    return [];
}

/**
 * 统一的跨源搜索入口（自建 vendor 优先 → 公网兜底），供漫游召回与播放失败切换备用源复用。
 * @param {'tencent'|'qq'|'netease'|'kugou'|string} source
 * @param {string} keyword
 * @returns {Promise<any[]>}
 */
export async function searchCrossSourceCandidates(source, keyword) {
    const k = String(source || '').toLowerCase();
    const q = stripEm(keyword);
    if (!q) return [];
    if (k === 'tencent' || k === 'qq') return await _crossSearchQQ(q);
    if (k === 'netease' || k === '163' || k === 'wangyiyun') return await _crossSearchNetease(q);
    if (k === 'kugou' || k === 'kg') {
        const res = await searchKugouSongs(q, 1, 15).catch((/** @type {any} */ e) => { logCatch('musicApi', e); return null; });
        return (res && res.success && Array.isArray(res.list)) ? res.list : [];
    }
    return [];
}

/**
 * @param {string} source
 * @param {string} title
 * @param {string} [singer]
 * @param {{ expSec?: number }} [opts]
 * @returns {Promise<any>}
 */
export async function fetchSameSongUrlFrom(source, title, singer = '', opts = {}) {
    const cleanTitle = stripEm(title);
    const cleanSinger = stripEm(singer);
    const searchWord = `${cleanTitle} ${cleanSinger}`.trim();
    const expSec = Number(opts && opts.expSec) || 0;
    if (!cleanTitle) return null;

    if (source === 'tencent' || source === 'qq') {
        try {
            const rawCandidates = await _crossSearchQQ(searchWord);
            const matched = rankCrossSourceCandidates(rawCandidates, cleanTitle, cleanSinger, { expSec });
            for (const valid of matched.slice(0, 3)) {
                const hit = await _resolveQQCandidateUrl(valid);
                if (hit && hit.url) {
                    logInfo('musicApi', `[跨源] QQ (${hit.provider}) 同名歌成功: ${valid.song} - ${valid.singer}`);
                    return hit;
                }
            }
        } catch (/** @type {any} */ e) {
            logWarn('musicApi', '[跨源] QQ 同名歌检索异常:', e.message);
        }
        return null;
    }

    if (source === 'kugou') {
        try {
            const kgRes = await searchKugouSongs(searchWord);
            if (kgRes && kgRes.success && Array.isArray(kgRes.list) && kgRes.list.length > 0) {
                const matched = rankCrossSourceCandidates(kgRes.list, cleanTitle, cleanSinger, { expSec });
                for (const best of matched.slice(0, 3)) {
                    if (!best || !best.hash) continue;
                    try {
                        const url = await getKugouDirectUrl(best.hash);
                        if (url) {
                            logInfo('musicApi', `[跨源] 酷狗同名歌成功: ${best.song} - ${best.singer}`);
                            return { url, cover: best.cover || '' };
                        }
                        logWarn('musicApi', `[跨源] 酷狗 playInfo 无直链(疑似VIP): ${best.song}`);
                    } catch (/** @type {any} */ e) { logCatch('musicApi', e); }
                }
            }
        } catch (/** @type {any} */ e) {
            logWarn('musicApi', '[跨源] 酷狗同名歌检索异常:', e.message);
        }
        return null;
    }

    if (source === 'netease') {
        try {
            const rawCandidates = await _crossSearchNetease(searchWord);
            const matched = rankCrossSourceCandidates(rawCandidates, cleanTitle, cleanSinger, { expSec });
            for (const valid of matched.slice(0, 3)) {
                const hit = await _resolveNeteaseCandidateUrl(valid, ['exhigh', 'lossless', 'higher', 'standard'], true, expSec);
                if (hit && hit.url) {
                    logInfo('musicApi', `[跨源] 网易云 (${hit.provider}) 同名歌成功: ${valid.song} - ${valid.singer}`);
                    return hit;
                }
            }
        } catch (/** @type {any} */ e) {
            logWarn('musicApi', '[跨源] 网易云同名歌检索异常:', e.message);
        }
        return null;
    }

    return null;
}

/**
 * 在线音频播放性校验：服务端读目标URL首2KB即断（本地已有完整缓存时秒回 ok）
 * 解决"取链成功≠可播"缺口：试听链/失效链/防盗链在提交给 <audio> 前即被拦截
 * @returns {Promise<boolean>} true=可播
 */
/**
 * @param {string} url
 * @param {any} [songId]
 * @param {string} [referer]
 * @param {number} [expectedSec]
 * @returns {Promise<boolean>}
 */
/**
 * 详情版音频播放性校验：区分「可播整曲(ok)」与「可播试听片段(preview)」以及「完全不可播」
 * @param {string} url
 * @param {any} [songId]
 * @param {string} [referer]
 * @param {number} [expectedSec]
 * @returns {Promise<{ok:boolean, preview:boolean, status:number, total:number}>}
 */
export async function checkAudioUrlPlayableDetail(url, songId, referer, expectedSec) {
    if (!url || !url.startsWith('http')) return { ok: false, preview: false, status: 0, total: 0 };
    try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 3200);
        const params = new URLSearchParams({ url });
        if (songId) params.set('songId', String(songId));
        /* 与流代理回源条件保持一致：QQ系CDN需 y.qq.com Referer，否则探测误判 */
        if (referer) params.set('referer', referer);
        /* 期望整曲时长（秒）：服务端按探测到的总字节粗判是否"试听预览"，预览视为不可播 */
        if (expectedSec && expectedSec > 0) params.set('expectedSec', String(Math.round(expectedSec)));
        let data;
        try {
            data = await fetch(`/api/audio/check?${params.toString()}`, { signal: ctl.signal }).then(r => r.json());
        } finally { clearTimeout(timer); }
        const ok = !!(data && data.ok);
        const preview = !!(data && data.preview);
        if (!ok) {
            /* ★ 失败原因落日志（2026-09-29）：此前只返回 bool，「自建探测不可播」
               无从区分是 30s 试听、上游 403 还是网络异常，排查全靠猜 */
            const why = preview
                ? `试听预览（total=${data.total}B < 期望 ${Math.round(expectedSec || 0)}s 整曲）`
                : data && data.err
                    ? `err=${data.err}`
                    : `HTTP ${data && data.status || '?'} total=${data && data.total || 0}`;
            logWarn('musicApi', `[AudioCheck] 不可播: ${why} | ${(url || '').slice(0, 90)}`);
        }
        return {
            ok,
            preview,
            status: Number(data && data.status) || 0,
            total: Number(data && data.total) || 0,
        };
    } catch (/** @type {any} */ e) {
        logWarn('musicApi', '[AudioCheck] 校验异常(按不可播处理):', e.message);
        return { ok: false, preview: false, status: 0, total: 0 };
    }
}

/**
 * @param {string} url
 * @param {string|number} [songId]
 * @param {string} [referer]
 * @param {number} [expectedSec]
 * @returns {Promise<boolean>}
 */
export async function checkAudioUrlPlayable(url, songId, referer, expectedSec) {
    const res = await checkAudioUrlPlayableDetail(url, songId, referer, expectedSec);
    return res.ok;
}

/**
 * 咪咕同名歌取链（官方 H5 接口，后端已内置探测校验与免登录兜底）
 * 链路: /api/migu/search 搜索 → 歌名/歌手双匹配选歌 → /api/migu/url 取HQ直链
 * @returns {Promise<{url:string, id?:string}|null>}
 */
/**
 * @param {string} title
 * @param {string} [singer]
 * @param {{ expSec?: number }} [opts]
 * @returns {Promise<any>}
 */
export async function fetchMiguSameSongUrl(title, singer = '', opts = {}) {
    const cleanTitle = stripEm(title);
    const cleanSinger = stripEm(singer);
    const searchWord = `${cleanTitle} ${cleanSinger}`.trim();
    const expSec = Number(opts && opts.expSec) || 0;
    if (!cleanTitle) return null;
    try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 5500);
        let res;
        try {
            res = await fetch(`/api/migu/search?keyword=${encodeURIComponent(searchWord)}`, { signal: ctl.signal }).then(r => r.json());
        } finally { clearTimeout(timer); }
        if (!(res && res.ok && Array.isArray(res.songs) && res.songs.length)) return null;
        const matched = rankCrossSourceCandidates(res.songs, cleanTitle, cleanSinger, { expSec });
        const best = matched[0];
        if (!best || !best.contentId) return null;
        const q = new URLSearchParams({ contentId: best.contentId, copyrightId: best.copyrightId });
        const d2 = await fetch(`/api/migu/url?${q.toString()}`).then(r => r.json());
        if (d2 && d2.ok && d2.url) {
            logInfo('musicApi', `[跨源] 咪咕同名歌成功: ${best.name} - ${best.singer} (音质:${d2.quality})`);
            return { url: d2.url, id: `migu_${best.contentId}` };
        }
        return null;
    } catch (/** @type {any} */ e) {
        logWarn('musicApi', '[跨源] 咪咕同名歌检索异常:', e.message);
        return null;
    }
}

/**
 * 获取播放链接
 */
/**
 * @param {any} songInfo
 * @param {string} [source]
 * @returns {Promise<any>}
 */
export async function getPlayUrl(songInfo, source) {
    if (songInfo.url) return songInfo.url;
    const songId = songInfo.id;
    const songMid = songInfo.mid;

    if (source === 'kugou' || songInfo.source === 'kugou') {
        const hash = songInfo.hash || songMid || songId;
        const kgInfo = await getKugouPlayInfo(hash, songInfo.song || songInfo.name, songInfo.singer || songInfo.artist);
        if (kgInfo && kgInfo.url) {
            if (kgInfo.cover && !songInfo.cover) songInfo.cover = kgInfo.cover;
            return kgInfo.url;
        }
    } else if (source === 'tencent') {
        // 0. 优先走本地解析池：多API竞速 + 分层降级 + 防试听校验（按用户播放音质裁剪阶梯）
        const userQ = (globalThis.appSettings && globalThis.appSettings.quality && globalThis.appSettings.quality.qqPlayback) || '320';
        const resolved = await qqResolveUrl(songMid || songId, intervalToSec(songInfo.interval) || songInfo.duration, userQ);
        if (resolved) return resolved;

        /* ★ 2026-09-29：ygking 五档音质循环已移除（上游死亡，每次白等 ~3s×5）。
           解析池未命中直接走 moeyao meting → vkeys 原链。 */

        if (songMid) {
            try {
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), 8000);
                const resp = await fetch(`https://api.moeyao.cn/meting/?server=tencent&type=url&id=${songMid}`, { signal: controller.signal });
                clearTimeout(timeout);
                const text = await resp.text();
                if (text && text.startsWith('http')) {
                    logInfo('musicApi', `moeyao meting 获取成功: ${songInfo.song}`);
                    return text.trim();
                }
            } catch (/** @type {any} */ e) {
                logWarn('musicApi', 'moeyao meting 获取失败:', e.message);
            }
        }

        try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 10000);
            const urlJson = await fetch(`${API_BASE}/tencent?id=${songId}`, { signal: controller.signal }).then(r => r.json());
            clearTimeout(timeout);
            if (urlJson.code === 200 && urlJson.data && urlJson.data.url) {
                logInfo('musicApi', `vkeys 获取成功: ${songInfo.song}`);
                return urlJson.data.url;
            }
        } catch (/** @type {any} */ e) {
            logWarn('musicApi', 'QQ音乐 vkeys 请求失败:', e);
        }

    } else if (source === 'netease') {
        const QUALITY_LEVELS = ['hires', 'lossless', 'exhigh', 'higher', 'standard'];
        for (const level of QUALITY_LEVELS) {
            try {
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), 8000);
                const resp = await fetch(`https://api.byfuns.top/1/?id=${songId}&level=${level}`, { signal: controller.signal });
                clearTimeout(timeout);
                const text = await resp.text();
                if (text && text.startsWith('http')) {
                    logInfo('musicApi', `byfuns API 获取成功 (音质: ${level}): ${songInfo.song}`);
                    return text.trim();
                }
            } catch (/** @type {any} */ e) {
                logWarn('musicApi', `byfuns API ${level} 获取失败:`, e.message);
            }
        }

        logWarn('musicApi', 'byfuns API 全部音质失败，回退到网易云外链');
        return `https://music.163.com/song/media/outer/url?id=${songId}`;

    } else {
        try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 10000);
            const urlJson = await fetch(`${API_BASE}/${source || 'tencent'}?id=${songId}`, { signal: controller.signal }).then(r => r.json());
            clearTimeout(timeout);
            if (urlJson.code === 200 && urlJson.data && urlJson.data.url) {
                return urlJson.data.url;
            }
        } catch (/** @type {any} */ e) {
            logWarn('musicApi', 'vkeys 请求失败:', e);
        }
    }

    return null;
}

/**
 * oiapi.net 备用歌词获取（仅用于 QQ 音乐歌曲，返回 {yrc} 或 {lrc}）
 */
/** @param {any} songId @returns {Promise<any>} */
export async function fetchLyricFromOiapi(songId) {
    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 8000);
        const resp = await fetch(`${OIAPI_LYRIC_BASE}?id=${songId}&format=qrc`, { signal: controller.signal });
        clearTimeout(timeout);
        const json = await resp.json();
        if (json.code === 1 && json.data && json.data.content) {
            logInfo('musicApi', 'oiapi.net QRC 歌词获取成功');
            return { yrc: json.data.content };
        }
    } catch (/** @type {any} */ e) {
        logWarn('musicApi', 'oiapi.net QRC 歌词获取失败:', e.message);
    }
    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 8000);
        const resp = await fetch(`${OIAPI_LYRIC_BASE}?id=${songId}&format=lrc`, { signal: controller.signal });
        clearTimeout(timeout);
        const json = await resp.json();
        if (json.code === 1 && json.data && json.data.content) {
            logInfo('musicApi', 'oiapi.net LRC 歌词获取成功');
            return { lrc: json.data.content };
        }
    } catch (/** @type {any} */ e) {
        logWarn('musicApi', 'oiapi.net LRC 歌词获取失败:', e.message);
    }
    return {};
}

/**
 * 获取酷狗 KRC 逐字歌词
 * 支持 2 步智能检索：当无 hash 时自动先搜索同名歌曲获取最优 hash 与 KRC
 */
/** @param {any} songInfo @param {{referenceLines?:any[], requireWordTiming?:boolean}} [opts] @returns {Promise<any>} */
export async function fetchKugouLyric(songInfo, opts = {}) {
    const title = songInfo.song || songInfo.title || songInfo.name || '';
    const singer = songInfo.singer || songInfo.artist || '';
    const cleanBaseTitle = String(title).replace(/[([（【][^)\]）】]*[)\]）】]/g, '').replace(/\s+/g, ' ').trim();
    const primarySinger = (String(singer).split(/[/、,&]/)[0] || '').trim();
    let hash = songInfo.hash || (songInfo.source === 'kugou' && songInfo.id ? songInfo.id : '') || '';
    const rawDur = Number(songInfo.duration);
    let durMs = Number.isFinite(rawDur) && rawDur > 0
        ? Math.round(rawDur > 10800 ? rawDur : rawDur * 1000)
        : 0;
    /** @type {{title?:string, artist?:string, album?:string, duration?:number}} */
    let matchedMeta = {
        title: (songInfo.source === 'kugou' && title) ? title : '',
        artist: (songInfo.source === 'kugou' && singer) ? singer : '',
        album: songInfo.album || '',
        duration: durMs ? Math.round(durMs / 1000) : 0,
    };

    const normTitle = (/** @type {any} */ t) => toSimplified(String(t || '')).toLowerCase()
        .replace(/[([（【][^)\]）】]*[)\]）】]/g, '')
        .replace(/[\p{P}\p{S}\s\u3000]/gu, '')
        .trim();
    const wantNorm = normTitle(title);
    const wantSinger = toSimplified(String(singer || '')).toLowerCase();
    const origHasJunk = JUNK_SONG_PATTERN.test(title) || INSTRUMENTAL_TAG.test(title);

    // 1. 如果没有有效 32 字符 hash，先搜索酷狗按歌名+歌手+时长+非翻唱伴奏排名挑选最佳歌曲 hash
    if (!hash || hash.length < 16) {
        try {
            const qStr = `${cleanBaseTitle || title} ${primarySinger || singer}`.trim();
            let sRes = await searchKugouSongs(qStr);
            if ((!sRes.list || sRes.list.length === 0) && wantSinger) {
                sRes = await searchKugouSongs(cleanBaseTitle || title);
            }
            if (sRes.success && sRes.list && sRes.list.length > 0) {
                const scored = /** @type {any[]} */ (sRes.list).map((it, idx) => {
                    const gotNorm = normTitle(it.song);
                    const gotSinger = toSimplified(String(it.singer || '')).toLowerCase();
                    let sc = 0;
                    if (gotNorm && wantNorm && gotNorm === wantNorm) sc += 55;
                    else if (gotNorm && wantNorm && (gotNorm.includes(wantNorm) || wantNorm.includes(gotNorm))) sc += 28;
                    if (wantSinger && gotSinger && (gotSinger.includes(wantSinger) || wantSinger.includes(gotSinger) ||
                        (primarySinger && gotSinger.includes(toSimplified(primarySinger).toLowerCase())))) {
                        sc += 30;
                    }
                    const itDur = Number(it.duration) || 0;
                    if (durMs > 0 && itDur > 0) {
                        const diffSec = Math.abs(durMs / 1000 - itDur);
                        if (diffSec <= 5) sc += 15;
                        else if (diffSec > 20) sc -= 35;
                    }
                    if (!origHasJunk && (JUNK_SONG_PATTERN.test(it.song || '') || INSTRUMENTAL_TAG.test(it.song || ''))) {
                        sc -= 45;
                    }
                    return { it, sc, idx };
                }).sort((a, b) => (b.sc - a.sc) || (a.idx - b.idx));
                const top = scored[0];
                if (top && top.sc >= 20) {
                    const best = top.it;
                    hash = best.hash;
                    if (!durMs && best.duration) durMs = Math.round(Number(best.duration) * 1000);
                    matchedMeta = {
                        title: best.song || '',
                        artist: best.singer || '',
                        album: best.album || '',
                        duration: Number(best.duration) || (durMs ? Math.round(durMs / 1000) : 0),
                    };
                }
            }
        } catch (/** @type {any} */ e) {
            logWarn('musicApi', '[KuGou Lyric] 搜索匹配歌曲异常:', e);
        }
    }

    if (!hash && !title) return {};

    const searchKeyword = cleanBaseTitle || title;
    const refLines = (opts && Array.isArray(opts.referenceLines) && opts.referenceLines.length >= 4) ? opts.referenceLines : null;
    const acceptKrcPack = (/** @type {any} */ pack) => {
        if (!pack || !Array.isArray(pack.parsedList) || pack.parsedList.length === 0) return false;
        if (!hasRealWordTiming(pack.parsedList)) return false;
        if (!refLines) return true;
        const lm = lyricMatchRate(refLines, pack.parsedList);
        return lm.coverage >= 0.85 && (lm.revCoverage >= 0.72 || lm.rate >= 0.45);
    };
    const buildCandPack = (/** @type {any} */ cand, /** @type {any} */ parsedLyrics, /** @type {any} */ rawText) => ({
        parsedList: parsedLyrics,
        krcText: rawText,
        source: 'kugou',
        title: (cand && (cand.song || cand.songname)) || matchedMeta.title || '',
        artist: (cand && (cand.singer || cand.singername)) || matchedMeta.artist || '',
        album: matchedMeta.album || '',
        duration: (cand && cand.duration) ? Math.round(Number(cand.duration) / 1000) : (matchedMeta.duration || 0),
    });

    // 2. 检索 KRC 候选列表并下载（依次尝试 lyrics.kugou.com 和 krcs.kugou.com）
    const searchEndpoints = [
        `http://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=${encodeURIComponent(searchKeyword)}&duration=${durMs}&hash=${hash}`,
        `http://krcs.kugou.com/search?ver=1&man=yes&client=mobi&keyword=${encodeURIComponent(searchKeyword)}&duration=${durMs}&hash=${hash}`
    ];

    let lineFallback = null;
    let bestPartialWord = null;
    for (const searchUrl of searchEndpoints) {
        try {
            const res = await proxyFetch(searchUrl, { timeout: 5000 });
            const json = await res.json();
            const candidates = json.candidates || [];

            for (const cand of candidates.slice(0, 4)) {
                try {
                    const downloadUrl = `http://lyrics.kugou.com/download?ver=1&client=pc&id=${cand.id}&accesskey=${cand.accesskey}&fmt=krc&charset=utf8`;
                    const dlRes = await proxyFetch(downloadUrl, { timeout: 5000 });
                    const krcJson = await dlRes.json();

                    if (krcJson && krcJson.content) {
                        const decryptedText = await decryptKrc(krcJson.content);
                        const parsedLyrics = parseKrc(decryptedText);
                        if (parsedLyrics.length > 0) {
                            const pack = buildCandPack(cand, parsedLyrics, decryptedText);
                            if (acceptKrcPack(pack)) {
                                logInfo('musicApi', `[KuGou Lyric] KRC 逐字歌词解析成功: ${parsedLyrics.length} 行`);
                                return pack;
                            }
                            if (hasRealWordTiming(parsedLyrics) && !bestPartialWord) bestPartialWord = pack;
                            if (!lineFallback) lineFallback = pack;
                        }
                    }
                } catch (eCand) {
                    logCatch('musicApi', eCand);
                }
            }
        } catch (/** @type {any} */ e) {
            logWarn('musicApi', '[KuGou Lyric] KRC 候选接口异常:', e.message);
        }
    }

    // 2.5 本机自建 KuGouMusicApi KRC 逐字歌词兜底（公网受限或超时时无缝接管）
    try {
        const kw = `${searchKeyword} ${primarySinger || singer}`.trim();
        const sPath = `/search/lyric?keywords=${encodeURIComponent(kw)}&hash=${encodeURIComponent(hash)}&duration=${durMs}`;
        const ctl1 = new AbortController();
        const t1 = setTimeout(() => ctl1.abort(), 4500);
        let sRes;
        try {
            sRes = await fetch(`/api/selfhost/kugou/proxy?path=${encodeURIComponent(sPath)}`, { signal: ctl1.signal });
        } finally {
            clearTimeout(t1);
        }
        if (sRes && sRes.ok) {
            const sJson = await sRes.json();
            const candidates = (sJson && sJson.candidates) || (sJson && sJson.data && sJson.data.candidates) || [];
            if (Array.isArray(candidates) && candidates.length > 0) {
                for (const cand of candidates.slice(0, 4)) {
                    try {
                        const dlPath = `/lyric?id=${encodeURIComponent(String(cand.id))}&accesskey=${encodeURIComponent(String(cand.accesskey))}&fmt=krc&decode=true`;
                        const ctl2 = new AbortController();
                        const t2 = setTimeout(() => ctl2.abort(), 4500);
                        let dlRes;
                        try {
                            dlRes = await fetch(`/api/selfhost/kugou/proxy?path=${encodeURIComponent(dlPath)}`, { signal: ctl2.signal });
                        } finally {
                            clearTimeout(t2);
                        }
                        if (dlRes && dlRes.ok) {
                            const dlJson = await dlRes.json();
                            const rawKrc = (dlJson && dlJson.decodeContent) || (dlJson && dlJson.content ? await decryptKrc(dlJson.content) : '');
                            const parsedLyrics = rawKrc ? parseKrc(rawKrc) : [];
                            if (parsedLyrics.length > 0) {
                                const pack = buildCandPack(cand, parsedLyrics, rawKrc);
                                if (acceptKrcPack(pack)) {
                                    logInfo('musicApi', `[KuGou Lyric] 自建 KRC 逐字歌词成功: ${parsedLyrics.length} 行`);
                                    return pack;
                                }
                                if (hasRealWordTiming(parsedLyrics) && !bestPartialWord) bestPartialWord = pack;
                                if (!lineFallback) lineFallback = pack;
                            }
                        }
                    } catch (eCand) {
                        logCatch('musicApi', eCand);
                    }
                }
            }
        }
    } catch (/** @type {any} */ e) {
        logWarn('musicApi', '[KuGou Lyric] 自建 KRC 接口异常:', e && e.message);
    }

    if (bestPartialWord) return bestPartialWord;
    if (lineFallback) return lineFallback;

    // 3. LRC 回退方案（使用 Meting API 获取酷狗 LRC）
    if (hash) {
        const metingUrls = [
            `https://api.moeyao.cn/meting/?server=kugou&type=lrc&id=${hash}`,
            `https://api.injahow.cn/meting/?server=kugou&type=lrc&id=${hash}`
        ];
        for (const metingUrl of metingUrls) {
            try {
                const res = await fetch(metingUrl);
                const lrcText = await res.text();
                if (lrcText && lrcText.trim() && lrcText.includes('[')) {
                    const parsedLrc = parseLrc(lrcText).map((item, index, arr) => ({
                        start: item.time,
                        end: index < arr.length - 1 ? arr[index + 1].time : item.time + 5000,
                        original: item.text,
                        words: []
                    }));
                    if (parsedLrc.length > 0) {
                        return {
                            parsedList: parsedLrc,
                            lrc: lrcText,
                            source: 'kugou',
                            ...matchedMeta
                        };
                    }
                }
            } catch (/** @type {any} */ e) { /* 尝试下一个 meting 源 */ }
        }
    }

    return {};
}

/** 带超时的 JSON fetch：兜底链路的每一环都必须 bounded，
   否则某个外部接口挂起会让 lyricPromise 永不落地 → 歌词永久为空（切歌场景已复现） */
/**
 * @param {string} url
 * @param {number} [timeoutMs]
 * @returns {Promise<any>}
 */
async function fetchJsonWithTimeout(url, timeoutMs = 8000) {
    const ctl = new AbortController();
    const tid = setTimeout(() => ctl.abort(), timeoutMs);
    try {
        const res = await fetch(url, { signal: ctl.signal });
        return await res.json();
    } catch (/** @type {any} */ e) {
        return {};
    } finally {
        clearTimeout(tid);
    }
}

/* ============================================================
 * ★ 自建 vendor 歌词（2026-09-22）：「vendor 优先、公网兜底」全链路原则。
 *   vkeys.cn 公网失联时 QQ/网易歌词全挂（有音无词）；本机 vendor 毫秒级回包：
 *   - QQ     /getLyric?songmid=  → {response:{lyric:"[ti:...]"}}
 *   - 网易   /lyric?id=          → {lrc:{lyric}, tlyric:{lyric}}（自带翻译行）
 *   统一规范化为 {lrc, trans}（与 vkeys 形状一致，lyricMerger 直接消费）。
 *   失败/未在线返回 null，由调用方回落公网 vkeys。
 * ============================================================ */
/**
 * @param {string} plat
 * @returns {Record<string, any>}
 */
function _readSelfhostOpts(plat) {
    try {
        if (typeof localStorage === 'undefined') return {};
        const p = JSON.parse(localStorage.getItem('selfhost_prefs') || '{}');
        return (p && p.options && p.options[plat]) || {};
    } catch {
        return {};
    }
}

/**
 * @param {string} source
 * @param {any} songId
 * @returns {Promise<any>}
 */
export async function fetchVendorLyric(source, songId) {
    try {
        if (!songId) return null;
        const shKey = selfhostKeyOf(source);
        if (!shKey) return null;

        /** @param {string} path @returns {Promise<any>} */
        const callProxy = async (path) => {
            const ctl = new AbortController();
            const timer = setTimeout(() => ctl.abort(), 4000);
            try {
                const res = await fetch(`/api/selfhost/${shKey}/proxy?path=${encodeURIComponent(path)}`, { signal: ctl.signal });
                if (!res.ok) return null;
                return await res.json();
            } finally {
                clearTimeout(timer);
            }
        };

        if (source === 'tencent') {
            let sid = String(songId).trim();
            if (/^\d+$/.test(sid)) {
                const resolvedMid = await fetchQQSongMid(sid);
                if (resolvedMid) sid = resolvedMid;
            }
            const qqOpts = _readSelfhostOpts('qq');
            const fmt = qqOpts.lyricFormat === false ? '&isFormat=false' : '&isFormat=true';
            const j = await callProxy(`/getLyric?songmid=${encodeURIComponent(sid)}${fmt}`);
            const resp = (j && j.response) || {};
            const lrc = resp.lyric || '';
            const trans = resp.trans || '';
            const roma = resp.roma || '';
            if (!lrc || !lrc.includes('[')) return null;
            return { lrc, ...(trans ? { trans } : {}), ...(roma ? { roma } : {}) };
        }

        if (source === 'netease') {
            const neOpts = _readSelfhostOpts('netease');
            const extras = [];
            if (neOpts.realIP) extras.push(`realIP=${encodeURIComponent(String(neOpts.realIP).trim())}`);
            if (neOpts.proxy) extras.push(`proxy=${encodeURIComponent(String(neOpts.proxy).trim())}`);
            const suffix = extras.length ? '&' + extras.join('&') : '';
            const idEnc = encodeURIComponent(String(songId));

            /** ★ 优先调用 /lyric/new?id= 获取网易云真逐字 YRC，未命中时再回落 /lyric?id=
             * @param {any} j @returns {any} */
            const parseNePayload = (j) => {
                if (!j || typeof j !== 'object') return null;
                const yrc = ((j.yrc || {}).lyric) || '';
                const lrc = ((j.lrc || {}).lyric) || '';
                const trans = ((j.tlyric || {}).lyric) || '';
                const roma = ((j.romalrc || {}).lyric) || '';
                const hasYrc = Boolean(yrc && yrc.includes('['));
                const hasLrc = Boolean(lrc && lrc.includes('['));
                if (!hasYrc && !hasLrc) return null;
                return {
                    ...(hasYrc ? { yrc } : {}),
                    ...(hasLrc ? { lrc } : {}),
                    ...(trans ? { trans } : {}),
                    ...(roma ? { roma } : {})
                };
            };

            const jNew = await callProxy(`/lyric/new?id=${idEnc}${suffix}`);
            const parsedNew = parseNePayload(jNew);
            if (parsedNew && parsedNew.yrc) return parsedNew;

            const jOld = await callProxy(`/lyric?id=${idEnc}${suffix}`);
            return parseNePayload(jOld) || parsedNew;
        }
        return null;
    } catch (/** @type {any} */ e) {
        return null;  /* vendor 未在线/超时 → 静默回退公网 */
    }
}

/* ★ QQ 逐字歌词（QRC）+ 翻译 + 罗马音（2026-10-03）：走本地服务 /api/qq/lyric。
 *   QQ 的逐字只在 lyric_download.fcg?lrctype=4 里，且是「QQ 私有 3DES 变体 + zlib」
 *   加密的密文 —— 浏览器端解不了，必须由 server.py（qq_qrc.py）解密后回吐明文。
 *   vendor 的 /getLyric 只有普通 LRC（trans 恒空），这就是「以前有翻译/逐字、现在没有」
 *   的根因。
 *   返回 { yrc, trans, roma } 形状 —— 与 detectAndParseLyrics 的 qq_yrc 分支一一对应
 *   （yrc=逐字、trans=内容翻译 LRC、roma=罗马音），无需新增合并逻辑。
 *   失败返回 null，由调用方回落 vendor LRC / vkeys。 */
/** @param {any} songId @returns {Promise<any>} */
export async function fetchQQQrcLyric(songId) {
    try {
        if (!songId) return null;
        /* 纯数字 → 直接当 songid 传（省掉后端一次 song_detail 解析）；否则当 songmid。 */
        const idStr = String(songId);
        const q = /^\d+$/.test(idStr)
            ? `songid=${encodeURIComponent(idStr)}`
            : `mid=${encodeURIComponent(idStr)}`;
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 6000);
        let res;
        try {
            res = await fetch(`/api/qq/lyric?${q}`, { signal: ctl.signal });
        } finally {
            clearTimeout(timer);
        }
        if (!res.ok) return null;
        const j = await res.json();
        if (!j || !j.ok || !j.qrc) return null;
        return { yrc: j.qrc, trans: j.trans || '', roma: j.roma || '' };
    } catch (/** @type {any} */ e) {
        return null;  /* 服务端未就绪/超时 → 静默回落 */
    }
}

/**
 * 带多源备用的歌词获取：先 vkeys（失败自动重试一次），再 oiapi / 酷狗同名 / 网易云同名 / 腾讯同名，
 * 保证冷启动开头几首歌也能稳定拿到歌词（外网接口慢/超时不再直接空窗）
 */
/**
 * @param {any} songInfo
 * @param {string} [source]
 * @returns {Promise<any>}
 */
export async function fetchLyricWithFallback(songInfo, source) {
    const songId = typeof songInfo === 'object' ? (songInfo.id || songInfo.mid) : songInfo;
    const songMid = typeof songInfo === 'object' ? (songInfo.mid || songInfo.songmid || '') : '';
    const effSource = (typeof songInfo === 'object' && songInfo.source) || source;
    const songName = typeof songInfo === 'object' ? (songInfo.song || songInfo.name || songInfo.title || '') : '';
    /** @param {any} d */
    const hasContent = (d) => !!d && (d.yrc || d.lrc || d.krc || d.parsedList || d.lrcList || d.lrclist);

    /* ★ QQ 逐字优先（2026-10-03）：QRC 是唯一同时带「逐字 + 翻译 + 罗马音」的
       格式，而 vendor /getLyric 只有逐行 LRC 且翻译恒空。放在 vendor 之前——否则
       逐行 LRC 先命中就直接 return 了，逐字永远拿不到（这正是用户看到的
       「变成逐行歌词」）。QRC 未命中（老歌/无逐字资源）再落 vendor LRC。 */
    if (effSource === 'tencent') {
        const qrc = await fetchQQQrcLyric(songId || songMid);
        if (hasContent(qrc)) {
            logInfo('musicApi', '[Lyric] QQ 逐字歌词（QRC）命中');
            return qrc;
        }
    }

    /* ★ vendor 优先（2026-09-22）：本机自建服务毫秒级回包，命中即跳过整个
       vkeys 重试循环（公网失联时原链要白等 7s×2 次重试才进兜底）。 */
    if (effSource === 'tencent' || effSource === 'netease') {
        const vendorLyric = await fetchVendorLyric(effSource, effSource === 'tencent' ? (songMid || songId) : songId);
        if (hasContent(vendorLyric)) {
            logInfo('musicApi', `[Lyric] ${effSource} 歌词走自建服务命中`);
            return vendorLyric;
        }
    }

    /* ★ 同名歌兜底：官方源全部失败时，按"歌名+歌手"相似度匹配候选再取词，
       依次尝试 酷狗(KRC高精度) → 网易云(自带双语 trans) → 腾讯QQ ，
       ★ 必须做名称/歌手契合度校验：防止拿酷我/酷狗的 id 去别的源查到完全不同的歌
       （实测发生过取到《Voyage 滨崎步》之类的错误歌词，最终渲染 0 行）。 */
    /**
     * @param {any[]} list
     * @param {string} word
     * @param {string} [singer]
     */
    const _pickBest = (list, word, singer) => {
        if (!Array.isArray(list) || list.length === 0) return null;
        const w = String(word || '').toLowerCase().trim();
        const s = String(singer || '').toLowerCase().trim();
        /** @param {any} t */
    const cap = (t) => String(t || '').toLowerCase().replace(/\(.*?\)/g, '').replace(/\[.*?\]/g, '').trim();
        /** @type {any} */
let hit = null;
        for (const it of list) {
            const t = it.song || it.name || it.title || '';
            const a = it.singer || it.artist || '';
            // 优先：歌名完全相等（可含空格差异）+ 歌手包含
            if (cap(t) === w && s && cap(a).includes(s)) { hit = it; break; }
        }
        if (!hit) {
            // 其次：歌名相等即可（单侧匹配）
            hit = list.find(it => cap(it.song || it.name || it.title || '') === w);
        }
        if (!hit) {
            /* ★ 不再盲目取第一条。原先 `hit = list[0]` 在「歌名完全不匹配」时会把
               搜索里的**另一首歌**当成结果 → 表现为「歌词对不上 / 有时候不准」。
               现在只在歌名存在包含关系时才接受第一条，否则放弃（交上层继续兜底，
               宁可暂时没词，也不显示另一首歌的词）。 */
            const first = list[0];
            const ft = cap(first.song || first.name || first.title || '');
            if (ft && w && (ft.includes(w) || w.includes(ft))) hit = first;
        }
        return hit;
    };

    const fetchSameNameLyric = async () => {
        const word = `${songName} ${typeof songInfo === 'object' ? (songInfo.singer || songInfo.artist || '') : ''}`.trim();
        const singer = typeof songInfo === 'object' ? (songInfo.singer || songInfo.artist || '') : '';
        if (!songName || !word) return {};
        /* ★★ 三段兜底并行竞速（Promise.any 先到先用）：
           酷狗 → 网易云 → 腾讯QQ 同时发起，谁先拿到有内容的歌词就赢，
           避免串行 30s+ 的漫长等待（此前实测切歌后歌词要 ~30s 才填充）。 */
        const kugouP = (async () => {
            try {
                const kg = await fetchKugouLyric(typeof songInfo === 'object' ? songInfo : { song: songName });
                return (kg && hasContent(kg)) ? kg : null;
            } catch (/** @type {any} */ e) { return null; }
        })();
        const neteaseP = (async () => {
            try {
                const nRes = await fetchJsonWithTimeout(`${API_BASE}/netease?word=${encodeURIComponent(word)}&num=10`);
                const nList = (nRes.code === 200 && Array.isArray(nRes.data)) ? nRes.data : null;
                const nItem = nList ? _pickBest(nList, songName, singer) : null;
                if (nItem && nItem.id) {
                    const vendorLyr = await fetchVendorLyric('netease', nItem.id);
                    if (hasContent(vendorLyr) && vendorLyr.yrc) return vendorLyr;
                    const lyr = await fetchJsonWithTimeout(`${API_BASE}/netease/lyric?id=${nItem.id}`);
                    if (lyr.code === 200 && lyr.data && (lyr.data.yrc || lyr.data.lrc)) return lyr.data;
                    if (hasContent(vendorLyr)) return vendorLyr;
                }
            } catch (/** @type {any} */ e) { logWarn('musicApi', e); }
            return null;
        })();
        const tencentP = (async () => {
            try {
                const tRes = await fetchJsonWithTimeout(`${API_BASE}/tencent?word=${encodeURIComponent(word)}&num=10`);
                const tList = (tRes.code === 200 && Array.isArray(tRes.data)) ? tRes.data : null;
                const tItem = tList ? _pickBest(tList, songName, singer) : null;
                if (tItem && (tItem.mid || tItem.id)) {
                    /* 先试逐字 QRC（本地解密链路），未命中再落 vendor LRC / vkeys */
                    const qrc = await fetchQQQrcLyric(tItem.id || tItem.mid);
                    if (hasContent(qrc)) return qrc;
                    const vendorLyr = await fetchVendorLyric('tencent', tItem.mid || tItem.id);
                    if (hasContent(vendorLyr)) return vendorLyr;
                    const lyr = await fetchJsonWithTimeout(`${API_BASE}/tencent/lyric?id=${tItem.id}`);
                    if (lyr.code === 200 && lyr.data && (lyr.data.yrc || lyr.data.lrc)) return lyr.data;
                }
            } catch (/** @type {any} */ e) { logWarn('musicApi', e); }
            return null;
        })();
        /* 竞速取第一个"有内容"的结果；全部失败时返回 {}。总预算 20s 兜底。 */
        const budget = new Promise(resolve => setTimeout(() => resolve(null), 20000));
        const winner = await Promise.race([
            Promise.any([kugouP, neteaseP, tencentP]).catch(() => null),
            budget
        ]);
        return winner || {};
    };

    if (effSource === 'kugou') {
        const kgRes = await fetchKugouLyric(typeof songInfo === 'object' ? songInfo : { song: songName });
        if (hasContent(kgRes)) return kgRes;
        logWarn('musicApi', '酷狗官方歌词无结果，尝试同名歌曲兜底');
        return fetchSameNameLyric();
    }

    if (effSource === 'kuwo') {
        const kwRes = await fetchKuwoLyric(typeof songInfo === 'object' ? songInfo : { song: songName });
        if (hasContent(kwRes)) return kwRes;
        logWarn('musicApi', '酷我官方歌词无结果，尝试同名歌曲兜底');
        return fetchSameNameLyric();
    }

    // ★ 歌词主链路必须带超时：loadOnlineSong 会先 await 歌词再开始播放，
    //   若此请求挂起会同时卡住"歌词显示 + 歌曲播放"，只有刷新才能恢复。
    //   冷启动/网络抖动时首次易超时：失败后自动重试一次，再走备用源。
    /** @type {any} */
    let lyricData = {};
    for (let attempt = 0; attempt < 2; attempt++) {
        const lyController = new AbortController();
        const lyTimer = setTimeout(() => lyController.abort(), 7000);
        /** @type {any} */
        let lyricRes = {};
        try {
            lyricRes = await fetch(`${API_BASE}/${effSource}/lyric?id=${songId}`, { signal: lyController.signal })
                .then(r => r.json());
        } catch (/** @type {any} */ e) { /* 超时/网络错误，进入重试或备用源 */ }
        clearTimeout(lyTimer);
        if (lyricRes.code === 200 && lyricRes.data && (lyricRes.data.yrc || lyricRes.data.lrc)) {
            lyricData = lyricRes.data;
            break;
        }
        if (attempt === 0) {
            logWarn('musicApi', `[Lyric] vkeys ${effSource} 歌词为空，稍候重试一次`);
            await new Promise(r => setTimeout(r, 900));
        }
    }
    if (hasContent(lyricData)) return lyricData;
    logWarn('musicApi', 'vkeys 歌词获取失败或为空，尝试备用歌词源');
    if (effSource === 'tencent') {
        const oi = await fetchLyricFromOiapi(songId);
        if (hasContent(oi)) return oi;
    }
    /* 最终兜底：同名歌搜索（酷狗→网易云），网易云顺带提供双语翻译 */
    const same = await fetchSameNameLyric();
    if (hasContent(same)) return same;
    return {};
}

/**
 * 获取随机歌曲
 */
export async function fetchRandomSong(source = 'tencent') {
    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000);
        const res = await fetch(`${API_BASE}/random?source=${source}`, { signal: controller.signal });
        clearTimeout(timeout);
        const json = await res.json();
        if (json.code === 200 && json.data) {
            return json.data;
        }
    } catch (/** @type {any} */ e) {
        logWarn('musicApi', '随机歌曲获取失败:', e);
    }
    return null;
}

export { apiSearchSongs as searchSongs };
