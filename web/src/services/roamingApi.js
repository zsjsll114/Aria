/* ============================================================
 * services/roamingApi.js — 听歌漫游多源推荐与 AI DJ 适配层
 *
 * 职责边界：
 *  1. 封装网易云 / 酷狗 / QQ 三家自建服务的 FM、场景电台、青年推荐卡、相似推荐与反馈回传；
 *     遵循自建优先、公网榜单与搜索兜底、零登录（本地种子 + 匿名接口 / AI DJ）同样可用的策略。
 *  2. 归一化三平台差异较大的返回格式，输出供 core/roamingEngine.js 重排的标准候选数组。
 *  3. 不直接 import app/* 分片，仅经 fetch('/api/...')、localStorage 与 services/core 公共能力协作，
 *     并在 strict tsc (--noEmit) 下保持 0 错误。
 * ============================================================ */
import { buildAIRequest, extractAIResponseText } from '../core/aiAnalyzer.js';
import { getRoamingChannel } from '../core/roamingEngine.js';
import { artistKey, coreTitle } from '../core/scatterPick.js';
import { searchCrossSourceCandidates } from './musicApi.js';
import { platformKeyOf } from './playSource.js';
import { logCatch, logInfo, logWarn } from './log.js';
import { cleanKugouSongMeta } from '../utils/formatters.js';

const TAG = 'roamingApi';
const SELFHOST_PREFS_KEY = 'selfhost_prefs';
const AI_PROXY_NOTICE_KEY = 'aria_ai_proxy_notice';
const STATUS_CACHE_TTL_MS = 5000;
const DEFAULT_FETCH_TIMEOUT_MS = 7000;

/** @type {Record<string, any>|null} */
let _statusCache = null;
let _statusCachedAt = 0;
let _qqFmUnsupported500003 = false;
/** @type {any[]|null} */
let _neteaseStyleTags = null;
/** @type {any[]|null} */
let _kugouFmClasses = null;

/**
 * 读取自建服务开关与平台参数（只读，与 selfhost-runtime.js 共享同一存储键）。
 * @returns {{ enabled: Record<string, boolean>, options: Record<string, any> }}
 */
function readSelfhostPrefs() {
    try {
        if (typeof localStorage === 'undefined') return { enabled: {}, options: {} };
        const raw = localStorage.getItem(SELFHOST_PREFS_KEY);
        const obj = raw ? JSON.parse(raw) : null;
        if (obj && typeof obj === 'object') {
            return {
                enabled: (obj.enabled && typeof obj.enabled === 'object') ? obj.enabled : {},
                options: (obj.options && typeof obj.options === 'object') ? obj.options : {},
            };
        }
    } catch (e) { logCatch(TAG, e); }
    return { enabled: {}, options: {} };
}

/**
 * 查询三平台自建服务在线/登录态（5s 短缓存，避免每次切歌打爆 /status）。
 * @returns {Promise<Record<string, { alive?: boolean, loggedIn?: boolean }>>}
 */
export async function getSelfhostStatusCached() {
    const now = Date.now();
    if (_statusCache && now - _statusCachedAt < STATUS_CACHE_TTL_MS) {
        return _statusCache;
    }
    try {
        const res = await fetchWithTimeout('/api/selfhost/status', {}, 5000);
        if (res && res.ok) {
            const data = await res.json();
            if (data && typeof data === 'object') {
                _statusCache = data;
                _statusCachedAt = now;
                return data;
            }
        }
    } catch (e) { logCatch(TAG, e); }
    return _statusCache || {};
}

/**
 * 带超时与 AbortSignal 组合的 fetch 封装。
 * @param {string} url
 * @param {RequestInit} [init]
 * @param {number} [timeoutMs=DEFAULT_FETCH_TIMEOUT_MS]
 * @returns {Promise<Response|null>}
 */
async function fetchWithTimeout(url, init = {}, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    const parentSignal = init.signal || null;
    const onParentAbort = () => ctl.abort();
    if (parentSignal) {
        if (parentSignal.aborted) {
            clearTimeout(timer);
            return null;
        }
        parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
    try {
        return await fetch(url, { ...init, signal: ctl.signal });
    } catch (e) {
        logCatch(TAG, e);
        return null;
    } finally {
        clearTimeout(timer);
        if (parentSignal) parentSignal.removeEventListener('abort', onParentAbort);
    }
}

/**
 * 调用 /api/selfhost/{platform}/proxy（GET 自动带 _t 绕过 apicache）。
 * @param {'netease'|'kugou'|'qq'} platform
 * @param {string} path
 * @param {AbortSignal|null} [signal]
 * @returns {Promise<any|null>}
 */
async function selfhostProxyGet(platform, path, signal = null) {
    let fullPath = path;
    if (platform === 'netease') {
        const opts = readSelfhostPrefs().options?.netease || {};
        const extra = [];
        if (opts.realIP && String(opts.realIP).trim()) extra.push('realIP=' + encodeURIComponent(String(opts.realIP).trim()));
        if (opts.proxy && String(opts.proxy).trim()) extra.push('proxy=' + encodeURIComponent(String(opts.proxy).trim()));
        if (extra.length) fullPath += (fullPath.includes('?') ? '&' : '?') + extra.join('&');
    }
    const sep = fullPath.includes('?') ? '&' : '?';
    const withTs = `${fullPath}${sep}_t=${Date.now()}`;
    const res = await fetchWithTimeout(
        `/api/selfhost/${platform}/proxy?path=${encodeURIComponent(withTs)}`,
        signal ? { signal } : {},
        DEFAULT_FETCH_TIMEOUT_MS,
    );
    if (!res || !res.ok) return null;
    try {
        return await res.json();
    } catch (e) {
        logCatch(TAG, e);
        return null;
    }
}

/** @param {any} url @returns {string} */
function fillCoverSize(url) {
    return url ? String(url).replace(/\{size\}/g, '500') : '';
}

/** @param {any} artists @returns {string} */
function joinArtistNames(artists) {
    if (Array.isArray(artists)) {
        return artists
            .map((a) => (typeof a === 'string' ? a : (a && (a.name || a.author_name || a.title || (a.base && a.base.author_name)))))
            .filter(Boolean)
            .join(' / ');
    }
    return typeof artists === 'string' ? artists : '';
}

/* ==================== 一、网易云候选取样与归一化 ==================== */

/**
 * 归一化单条网易云原始歌曲（兼容 personal_fm / style / aidj / simi_song / newsong 多种结构）。
 * @param {any} raw
 * @param {string} channelId
 * @param {string} fallbackReason
 * @param {number} [baseScore=6]
 * @returns {any|null}
 */
function normalizeNeteaseItem(raw, channelId, fallbackReason, baseScore = 6) {
    if (!raw || typeof raw !== 'object') return null;
    const s = raw.songData || raw.song || raw;
    if (!s || typeof s !== 'object') return null;
    const id = s.id != null ? String(s.id) : '';
    const name = String(s.name || raw.name || '').trim();
    if (!id || !name) return null;
    const singer = joinArtistNames(s.artists || s.ar) || String(s.artistName || '').trim();
    const albumObj = s.album || s.al || {};
    const rawCover = String(albumObj.picUrl || raw.picUrl || s.picUrl || '').trim();
    const cover = rawCover ? rawCover.replace(/^http:\/\//i, 'https://') : '';
    const rawDur = Number(s.duration || s.dt || 0);
    // 播放器全链路（175 / server / selfhost-runtime）均按秒校验 interval/duration；
    // 网易原始 dt/duration 为毫秒，直接传毫秒会把整曲当成数十小时并在防试听检测中全灭。
    const durSec = Number.isFinite(rawDur) && rawDur > 0
        ? (rawDur > 10000 ? Math.round(rawDur / 1000) : Math.round(rawDur))
        : 0;
    const priv = (raw.privilege && typeof raw.privilege === 'object')
        ? raw.privilege
        : ((s.privilege && typeof s.privilege === 'object') ? s.privilege : null);
    const fee = s.fee != null ? Number(s.fee) : (priv && priv.fee != null ? Number(priv.fee) : null);
    let playableAdj = 0;
    if (priv && priv.pl != null && Number(priv.pl) === 0) {
        playableAdj = -2.2;
    } else if ((priv && Number(priv.pl) > 0) || fee === 0 || fee === 8) {
        playableAdj = 1.4;
    } else if (fee === 1) {
        playableAdj = -1.6;
    }
    const reason = String(raw.fmRecReason || s.fmRecReason || fallbackReason || '').trim();
    return {
        id,
        title: name,
        song: name,
        artist: singer || '未知歌手',
        singer: singer || '未知歌手',
        album: String(albumObj.name || '').trim(),
        cover,
        source: 'netease',
        interval: durSec,
        duration: durSec,
        roamChannelId: channelId,
        roamReason: reason,
        roamBaseScore: baseScore + playableAdj,
    };
}

/**
 * 拉取网易云漫游候选池（已启用且在线即用；未登录时走匿名/曲风兜底）。
 * @param {string} channelId
 * @param {{ seedTrack?: any, loggedIn?: boolean, signal?: AbortSignal|null }} opts
 * @returns {Promise<any[]>}
 */
async function fetchNeteaseRoaming(channelId, opts) {
    const ch = getRoamingChannel(channelId);
    const sig = opts.signal || null;
    /** @type {any[]} */
    const out = [];
    /** @param {any} arr @param {string} reason @param {number} [score] */
    const pushList = (arr, reason, score = 6.5) => {
        if (!Array.isArray(arr)) return;
        for (const it of arr) {
            const norm = normalizeNeteaseItem(it, channelId, reason, score);
            if (norm) out.push(norm);
        }
    };

    try {
        if (channelId === 'seed' && opts.seedTrack) {
            const sid = opts.seedTrack.source === 'netease' ? String(opts.seedTrack.id || '') : '';
            if (sid && /^\d+$/.test(sid)) {
                const simi = await selfhostProxyGet('netease', `/simi/song?id=${encodeURIComponent(sid)}&limit=20`, sig);
                pushList(simi && simi.songs, `与《${opts.seedTrack.title || opts.seedTrack.song || '当前歌曲'}》相似`, 7.5);
            }
        } else if (channelId === 'aidj') {
            const aidj = await selfhostProxyGet('netease', '/aidj/content/rcmd', sig);
            const res = (aidj && aidj.data && Array.isArray(aidj.data.aiDjResources)) ? aidj.data.aiDjResources : [];
            const songs = res
                .filter((/** @type {any} */ x) => x && x.type === 'song' && x.value && x.value.songData)
                .map((/** @type {any} */ x) => x.value.songData);
            pushList(songs, ch.defaultReason, 7.2);
            if (out.length < 4) {
                const fm = await selfhostProxyGet('netease', '/personal/fm/mode?mode=aidj&limit=6', sig);
                pushList(fm && fm.data, ch.defaultReason, 6.8);
            }
        } else if (channelId === 'explore') {
            const fm = await selfhostProxyGet('netease', '/personal/fm/mode?mode=EXPLORE&limit=6', sig);
            pushList(fm && fm.data, ch.defaultReason, 7);
            if (!_neteaseStyleTags) {
                const sl = await selfhostProxyGet('netease', '/style/list', sig);
                if (sl && Array.isArray(sl.data)) _neteaseStyleTags = sl.data;
            }
            if (Array.isArray(_neteaseStyleTags) && _neteaseStyleTags.length) {
                const pickTag = _neteaseStyleTags[Math.floor(Math.random() * _neteaseStyleTags.length)];
                if (pickTag && pickTag.tagId) {
                    const cursor = Math.floor(Math.random() * 4) * 20;
                    const ss = await selfhostProxyGet('netease', `/style/song?tagId=${encodeURIComponent(pickTag.tagId)}&cursor=${cursor}&size=15&sort=0`, sig);
                    const songs = (ss && ss.data && Array.isArray(ss.data.songs)) ? ss.data.songs : [];
                    pushList(songs, `曲风漫游 · ${pickTag.tagName || '小众精选'}`, 6.4);
                }
            }
        } else {
            const modeMap = /** @type {Record<string, string>} */ ({
                free: 'mode=DEFAULT&limit=6',
                familiar: 'mode=FAMILIAR&limit=6',
                night: 'mode=SCENE_RCMD&submode=NIGHT_EMO&limit=6',
                focus: 'mode=SCENE_RCMD&submode=FOCUS&limit=6',
                workout: 'mode=SCENE_RCMD&submode=EXERCISE&limit=6',
            });
            const query = modeMap[channelId] || 'mode=DEFAULT&limit=6';
            const fmMode = await selfhostProxyGet('netease', `/personal/fm/mode?${query}`, sig);
            pushList(fmMode && fmMode.data, ch.defaultReason, 7.2);
            if (out.length < 5) {
                const fmBase = await selfhostProxyGet('netease', '/personal_fm', sig);
                pushList(fmBase && fmBase.data, '网易云私人漫游', 6.8);
            }
        }

        if (out.length < 4 && !opts.loggedIn) {
            const ns = await selfhostProxyGet('netease', '/personalized/newsong?limit=15', sig);
            pushList(ns && ns.result, '网易云新歌发现', 5.5);
        }
    } catch (e) { logCatch(TAG, e); }

    return out;
}

/* ==================== 二、酷狗候选取样与归一化 ==================== */

/**
 * 归一化单条酷狗原始歌曲（兼容 personal/fm、top/card/youth、fm/class、audio/related 四种已探测结构）。
 * @param {any} raw
 * @param {string} channelId
 * @param {string} fallbackReason
 * @param {number} [baseScore=6]
 * @returns {any|null}
 */
function normalizeKugouItem(raw, channelId, fallbackReason, baseScore = 6) {
    if (!raw || typeof raw !== 'object') return null;
    /** @param {number} ms */
    const msToSec = (ms) => (Number.isFinite(ms) && ms > 0 ? Math.round(ms / 1000) : 0);

    // 结构 A: /audio/related -> { base, audio_info, authors, copyright }
    if (raw.base && raw.audio_info) {
        const b = raw.base;
        const ai = raw.audio_info;
        const hash = String(ai.hash_320 || ai.hash || '').trim();
        const title = String(b.songname || '').trim();
        if (!hash || !title) return null;
        const artist = String(b.author_name || joinArtistNames(raw.authors) || '').trim() || '未知歌手';
        const tp = (raw.copyright && raw.copyright.trans_param) || {};
        const cover = fillCoverSize(tp.union_cover || (raw.authors && raw.authors[0] && raw.authors[0].base && raw.authors[0].base.avatar) || '');
        const durSec = msToSec(Number(ai.timelength || 0));
        const payType = Number((raw.copyright && raw.copyright.pay_type) ?? raw.pay_type ?? -1);
        const priv = Number(raw.privilege ?? ai.privilege ?? -1);
        const playableAdj = (payType >= 3 || priv === 10) ? -1.6 : (payType === 0 || priv === 0 ? 1.0 : 0);
        return {
            id: hash,
            hash,
            albumAudioId: b.album_audio_id ? String(b.album_audio_id) : '',
            title,
            song: title,
            artist,
            singer: artist,
            album: String(b.album_name || '').trim(),
            cover,
            source: 'kugou',
            interval: durSec,
            duration: durSec,
            roamChannelId: channelId,
            roamReason: fallbackReason,
            roamBaseScore: baseScore + playableAdj,
        };
    }

    // 结构 B: /top/card/youth -> { ori_audio_name, audio_info, album_info, author_name, cover_pic }
    if (raw.ori_audio_name || (raw.audio_info && raw.cover_pic !== undefined)) {
        const ai = raw.audio_info || {};
        const hash = String(ai.hash_320 || ai.hash || ai.hash_128 || raw.hash || '').trim();
        const suffix = raw.suffix_audio_name ? ` ${String(raw.suffix_audio_name).trim()}` : '';
        const title = `${String(raw.ori_audio_name || raw.songname || raw.name || '').trim()}${suffix}`.trim();
        if (!hash || !title) return null;
        const artist = String(raw.author_name || joinArtistNames(raw.authors) || '').trim() || '未知歌手';
        const tp = ai.trans_param || {};
        const al = raw.album_info || {};
        const cover = fillCoverSize(raw.cover_pic || al.sizable_cover || tp.union_cover || '');
        const durSec = msToSec(Number(ai.timelength || ai.timelength_128 || 0));
        const payType = Number(raw.pay_type ?? ai.pay_type ?? -1);
        const priv = Number(ai.privilege ?? raw.privilege ?? -1);
        const playableAdj = (payType >= 3 || priv === 10) ? -1.6 : (payType === 0 || priv === 0 ? 1.0 : 0);
        return {
            id: hash,
            hash,
            albumAudioId: raw.album_audio_id ? String(raw.album_audio_id) : '',
            title,
            song: title,
            artist,
            singer: artist,
            album: String(al.album_name || '').trim(),
            cover,
            source: 'kugou',
            interval: durSec,
            duration: durSec,
            roamChannelId: channelId,
            roamReason: String(raw.channel_name || fallbackReason || '').trim() || fallbackReason,
            roamBaseScore: baseScore + playableAdj,
        };
    }

    // 结构 C/D: /personal/fm (song_list) 与 /fm/class /fm/songs (name="Singer - Title", hash)
    const hash = String(raw['320hash'] || raw.hash || raw.hash_320 || raw.hash_128 || '').trim();
    if (!hash) return null;
    const rawSinger = String(raw.author_name || raw.singername || joinArtistNames(raw.singerinfo) || '').trim();
    const cleanedKg = cleanKugouSongMeta({
        song: raw.songname || '',
        oriSongName: raw.ori_audio_name || raw.OriSongName || '',
        suffix: raw.suffix_audio_name || raw.Suffix || '',
        fileName: raw.filename || raw.name || '',
        singer: rawSinger,
    });
    const title = cleanedKg.song;
    const artist = cleanedKg.singer;
    if (!title) return null;
    const tp = raw.trans_param || {};
    const cover = fillCoverSize(raw.sizable_cover || raw.cover || raw.img || tp.union_cover || '');
    const durSec = raw.time_length
        ? Math.max(0, Math.round(Number(raw.time_length) || 0))
        : (raw.time ? msToSec(Number(raw.time)) : 0);
    const pay128 = Number(raw.pay_type_128 ?? raw.pay_type ?? -1);
    const priv = Number(raw.privilege ?? -1);
    const playableAdj = (pay128 >= 3 || priv === 10) ? -1.6 : (pay128 === 0 || priv === 0 ? 1.0 : 0);
    return {
        id: hash,
        hash,
        albumAudioId: raw.album_audio_id ? String(raw.album_audio_id) : '',
        title,
        song: title,
        artist: artist || '未知歌手',
        singer: artist || '未知歌手',
        album: String(raw.album_name || raw.albumname || '').trim(),
        cover,
        source: 'kugou',
        interval: durSec,
        duration: durSec,
        roamChannelId: channelId,
        roamReason: fallbackReason,
        roamBaseScore: baseScore + playableAdj,
    };
}

/**
 * 拉取酷狗漫游候选池。
 * @param {string} channelId
 * @param {{ seedTrack?: any, signal?: AbortSignal|null }} opts
 * @returns {Promise<any[]>}
 */
async function fetchKugouRoaming(channelId, opts) {
    const ch = getRoamingChannel(channelId);
    const sig = opts.signal || null;
    /** @type {any[]} */
    const out = [];
    /** @param {any} arr @param {string} reason @param {number} [score] */
    const pushList = (arr, reason, score = 6.2) => {
        if (!Array.isArray(arr)) return;
        for (const it of arr) {
            const norm = normalizeKugouItem(it, channelId, reason, score);
            if (norm) out.push(norm);
        }
    };

    try {
        if (channelId === 'seed' && opts.seedTrack) {
            const aid = opts.seedTrack.albumAudioId;
            if (aid) {
                const rel = await selfhostProxyGet('kugou', `/audio/related?album_audio_id=${encodeURIComponent(aid)}&pagesize=20`, sig);
                pushList(rel && rel.data, `与《${opts.seedTrack.title || opts.seedTrack.song || '当前歌曲'}》同气质`, 7.1);
            }
            const card3014 = await selfhostProxyGet('kugou', '/top/card/youth?card_id=3014&pagesize=15', sig);
            pushList(card3014 && card3014.data && card3014.data.song_list, '喜欢这类歌的听友也喜欢', 6.1);
            return out;
        }

        if (channelId === 'free') {
            const fm = await selfhostProxyGet('kugou', '/personal/fm', sig);
            pushList(fm && fm.data && fm.data.song_list, '酷狗私人漫游', 6.8);
            const card3001 = await selfhostProxyGet('kugou', '/top/card/youth?card_id=3001&pagesize=15', sig);
            pushList(card3001 && card3001.data && card3001.data.song_list, '私人专属好歌', 6.3);
        } else if (channelId === 'familiar') {
            const card3001 = await selfhostProxyGet('kugou', '/top/card/youth?card_id=3001&pagesize=20', sig);
            pushList(card3001 && card3001.data && card3001.data.song_list, '私人专属好歌', 6.9);
        } else if (channelId === 'explore') {
            const c1 = await selfhostProxyGet('kugou', '/top/card/youth?card_id=3004&pagesize=18', sig);
            pushList(c1 && c1.data && c1.data.song_list, '小众宝藏佳作', 7.0);
            const c2 = await selfhostProxyGet('kugou', '/top/card/youth?card_id=3005&pagesize=12', sig);
            pushList(c2 && c2.data && c2.data.song_list, '潮流尝鲜', 6.5);
        } else {
            if (!_kugouFmClasses) {
                const cls = await selfhostProxyGet('kugou', '/fm/class', sig);
                const list = cls && cls.data && Array.isArray(cls.data.class_list) ? cls.data.class_list : [];
                if (list.length) _kugouFmClasses = list;
            }
            if (Array.isArray(_kugouFmClasses) && _kugouFmClasses.length) {
                /** @type {any[]} */
                const matchedStations = [];
                for (const c of _kugouFmClasses) {
                    const clsName = String(c && c.classname || '');
                    const stations = Array.isArray(c && c.fmlist) ? c.fmlist : [];
                    for (const st of stations) {
                        const txt = `${clsName} ${String(st && st.fmname || '')}`;
                        if (ch.kugouKeywords.some((kw) => txt.includes(kw))) {
                            matchedStations.push(st);
                        }
                    }
                }
                const pickedPool = matchedStations.length > 0
                    ? matchedStations
                    : (_kugouFmClasses[0] && Array.isArray(_kugouFmClasses[0].fmlist) ? _kugouFmClasses[0].fmlist : []);
                if (pickedPool.length > 0) {
                    const stPick = pickedPool[Math.floor(Math.random() * pickedPool.length)];
                    if (stPick) {
                        pushList(stPick.songlist, `${ch.shortLabel}电台 · ${stPick.fmname || '精选'}`, 6.5);
                        if (stPick.fmid && out.length < 8) {
                            const fms = await selfhostProxyGet(
                                'kugou',
                                `/fm/songs?fmid=${encodeURIComponent(stPick.fmid)}&fmtype=${encodeURIComponent(stPick.fmtype || 2)}&size=12`,
                                sig,
                            );
                            const arr = Array.isArray(fms && fms.data) ? fms.data : [];
                            for (const stationItem of arr) {
                                pushList(stationItem && stationItem.songlist, `${ch.shortLabel}电台 · ${stPick.fmname || '精选'}`, 6.5);
                            }
                        }
                    }
                }
            }
        }
    } catch (e) { logCatch(TAG, e); }

    return out;
}

/* ==================== 三、QQ 音乐候选取样与归一化 ==================== */

/**
 * 归一化单条 QQ 歌曲。
 * @param {any} raw
 * @param {string} channelId
 * @param {string} fallbackReason
 * @param {number} [baseScore=6]
 * @returns {any|null}
 */
function normalizeQQItem(raw, channelId, fallbackReason, baseScore = 6) {
    if (!raw || typeof raw !== 'object') return null;
    const song = raw.song && typeof raw.song === 'object' ? raw.song : raw;
    const mid = String(song.mid || song.songmid || song.songMid || song.strMediaMid || '').trim();
    const rawId = song.songid != null ? song.songid : song.id;
    const id = rawId != null ? String(rawId) : mid;
    const title = String(song.title || song.name || song.songname || '').trim();
    if ((!mid && !id) || !title) return null;
    const singer = joinArtistNames(song.singer || song.singers) || String(song.singerName || song.singername || '').trim() || '未知歌手';
    const al = song.album && typeof song.album === 'object' ? song.album : {};
    const alMid = String(al.pmid || al.mid || song.albummid || '').trim();
    const cover = alMid ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${alMid}.jpg` : String(song.cover || '');
    const intervalSec = Math.max(0, parseInt(String(song.interval ?? 0), 10) || 0);
    const pay = (song.pay && typeof song.pay === 'object') ? song.pay : null;
    const payPlay = pay && pay.pay_play != null ? Number(pay.pay_play) : -1;
    const playableAdj = payPlay === 0 ? 1.5 : (payPlay > 0 ? -1.4 : 0);
    return {
        id: id || mid,
        mid,
        title,
        song: title,
        artist: singer,
        singer,
        album: String(al.name || song.albumname || '').trim(),
        cover,
        source: 'qq',
        interval: intervalSec,
        duration: intervalSec,
        roamChannelId: channelId,
        roamReason: fallbackReason,
        roamBaseScore: baseScore + playableAdj,
    };
}

/**
 * 拉取 QQ 音乐漫游候选池（自动规避微信联合账号下的 web_srf_svr 500003）。
 * @param {string} channelId
 * @param {{ seedTrack?: any, loggedIn?: boolean, signal?: AbortSignal|null }} opts
 * @returns {Promise<any[]>}
 */
async function fetchQQRoaming(channelId, opts) {
    const ch = getRoamingChannel(channelId);
    const sig = opts.signal || null;
    /** @type {any[]} */
    const out = [];
    /** @param {any} arr @param {string} reason @param {number} [score] */
    const pushArr = (arr, reason, score = 6.0) => {
        if (!Array.isArray(arr)) return;
        for (const it of arr) {
            const norm = normalizeQQItem(it, channelId, reason, score);
            if (norm) out.push(norm);
        }
    };

    try {
        if (!_qqFmUnsupported500003 && opts.loggedIn && (channelId === 'free' || channelId === 'familiar')) {
            const pfm = await selfhostProxyGet('qq', '/getPrivateFM', sig);
            const resp = (pfm && pfm.response) || pfm || {};
            if (resp.fm && Number(resp.fm.code) === 500003) {
                _qqFmUnsupported500003 = true;
            } else {
                const tracks = (resp.fm && (resp.fm.data && (resp.fm.data.tracks || resp.fm.data.list))) || resp.data || [];
                pushArr(tracks, 'QQ 私人漫游', 6.7);
            }
        }

        if (channelId === 'seed' && opts.seedTrack && opts.seedTrack.source === 'qq' && /^\d+$/.test(String(opts.seedTrack.id || ''))) {
            const rp = await selfhostProxyGet('qq', `/getRelatedPlaylists?songid=${encodeURIComponent(opts.seedTrack.id)}&sin=0`, sig);
            const vec = (((rp && rp.response && rp.response.gedan && rp.response.gedan.data) || {}).vec_gedan) || [];
            const pick = Array.isArray(vec) && vec.length ? vec[Math.floor(Math.random() * Math.min(3, vec.length))] : null;
            const dissId = pick && (pick.tid || pick.dissid || pick.id);
            if (dissId) {
                const detail = await selfhostProxyGet('qq', `/getSongListDetail?disstid=${encodeURIComponent(dissId)}`, sig);
                const cd = ((detail && detail.response && detail.response.cdlist) || [])[0];
                pushArr(cd && cd.songlist, `关联歌单 · ${pick.dissname || '相似发现'}`, 6.4);
            }
        }

        if (out.length < 4 && (channelId === 'explore' || channelId === 'free' || channelId === 'workout')) {
            const areaIds = channelId === 'explore' ? [5, 3, 4] : [5, 1, 2];
            const areaId = areaIds[Math.floor(Math.random() * areaIds.length)] ?? 5;
            const ns = await selfhostProxyGet('qq', `/getNewSongs?areaId=${areaId}&limit=20`, sig);
            const sl = (((ns && ns.response && ns.response.new_song && ns.response.new_song.data) || {}).songlist) || [];
            pushArr(sl, ch.id === 'explore' ? 'QQ 新歌尝鲜' : ch.defaultReason, 5.8);
        }
    } catch (e) { logCatch(TAG, e); }

    return out;
}

/* ==================== 四、公网榜单 & 跨平台种子检索兜底 ==================== */

/**
 * 统一规范搜索返回的歌曲时长（秒）与平台标签，确保与 175 播放链口径一致。
 * @param {any} item
 * @param {string} fallbackSource
 * @returns {number}
 */
function normalizeSearchSec(item, fallbackSource) {
    void fallbackSource;
    const iv = parseInt(String(item && item.interval != null ? item.interval : 0), 10) || 0;
    if (iv > 0) return iv;
    const rawDur = Number((item && item.duration) || 0);
    if (!Number.isFinite(rawDur) || rawDur <= 0) return 0;
    return rawDur > 10000 ? Math.round(rawDur / 1000) : Math.round(rawDur);
}

/**
 * 根据歌手名或频道关键词经自建优先搜索 + 公网兜底补全可播候选。
 * @param {string} keyword
 * @param {string} channelId
 * @param {string} reason
 * @param {number} [cap=8]
 * @returns {Promise<any[]>}
 */
async function searchPublicCandidates(keyword, channelId, reason, cap = 8) {
    const q = String(keyword || '').trim();
    if (!q) return [];
    /** @type {any[]} */
    const out = [];
    try {
        const [qqList, kgList, neList] = await Promise.all([
            searchCrossSourceCandidates('tencent', q).catch((/** @type {any} */ e) => { logCatch(TAG, e); return /** @type {any[]} */ ([]); }),
            searchCrossSourceCandidates('kugou', q).catch((/** @type {any} */ e) => { logCatch(TAG, e); return /** @type {any[]} */ ([]); }),
            searchCrossSourceCandidates('netease', q).catch((/** @type {any} */ e) => { logCatch(TAG, e); return /** @type {any[]} */ ([]); }),
        ]);
        for (const item of qqList.slice(0, cap)) {
            if (!item || (!item.id && !item.mid)) continue;
            const sec = normalizeSearchSec(item, 'tencent');
            out.push({
                ...item,
                title: item.song || item.title || item.name || '',
                artist: item.singer || item.artist || '未知歌手',
                source: item.source || 'tencent',
                interval: sec,
                duration: sec,
                roamChannelId: channelId,
                roamReason: reason,
                roamBaseScore: 6.4,
            });
        }
        for (const item of neList.slice(0, Math.max(2, Math.floor(cap * 0.75)))) {
            if (!item || !item.id) continue;
            const sec = normalizeSearchSec(item, 'netease');
            out.push({
                ...item,
                title: item.song || item.title || item.name || '',
                artist: item.singer || item.artist || '未知歌手',
                source: 'netease',
                interval: sec,
                duration: sec,
                roamChannelId: channelId,
                roamReason: reason,
                roamBaseScore: 6.0,
            });
        }
        for (const item of kgList.slice(0, cap)) {
            if (!item || !item.hash) continue;
            const sec = normalizeSearchSec(item, 'kugou');
            out.push({
                ...item,
                id: item.hash,
                title: item.song || item.title || item.name || '',
                artist: item.singer || item.artist || '未知歌手',
                source: 'kugou',
                interval: sec,
                duration: sec,
                roamChannelId: channelId,
                roamReason: reason,
                roamBaseScore: 5.5,
            });
        }
    } catch (e) { logCatch(TAG, e); }
    return out;
}

/**
 * 公网榜单兜底池（当自建服务未开启或全离线时确保任何频道均可开播）。
 * @param {string} channelId
 * @param {AbortSignal|null} [signal]
 * @returns {Promise<any[]>}
 */
async function fetchPublicChartFallback(channelId, signal = null) {
    const ch = getRoamingChannel(channelId);
    /** @type {any[]} */
    const out = [];
    try {
        const res = await fetchWithTimeout('/api/rank/ncm', signal ? { signal } : {}, 7000);
        const j = res && res.ok ? await res.json() : null;
        const raw = (j && j.code === 0 && Array.isArray(j.data))
            ? j.data
            : ((j && j.code === 0 && j.data && Array.isArray(j.data.data)) ? j.data.data : []);
        if (raw.length) {
            const pick = raw.find((/** @type {any} */ b) => channelId === 'explore' ? /新歌|原创|欧美|电音/.test(String(b.name || '')) : /热歌|飙升/.test(String(b.name || ''))) || raw[0];
            if (pick && pick.id) {
                const detailRes = await fetchWithTimeout(`/api/rank/ncm?id=${encodeURIComponent(pick.id)}`, signal ? { signal } : {}, 7000);
                const dj = detailRes && detailRes.ok ? await detailRes.json() : null;
                const songs = (dj && dj.code === 0 && Array.isArray(dj.data)) ? dj.data : [];
                for (const s of songs.slice(0, 35)) {
                    const norm = normalizeNeteaseItem(s, channelId, `${ch.shortLabel} · ${pick.name || '榜单发现'}`, 4.8);
                    if (norm) out.push(norm);
                }
            }
        }
    } catch (e) { logCatch(TAG, e); }

    if (out.length < 8) {
        try {
            const qRes = await fetchWithTimeout('/api/rank/qq', signal ? { signal } : {}, 7000);
            const qj = qRes && qRes.ok ? await qRes.json() : null;
            const groups = (qj && qj.code === 0 && qj.data && Array.isArray(qj.data.group)) ? qj.data.group : [];
            /** @type {any[]} */
            const boards = [];
            for (const g of groups) {
                if (g && Array.isArray(g.toplist)) boards.push(...g.toplist);
            }
            const pick = boards.find((b) => /热歌|飙升|流行/.test(String(b.title || ''))) || boards[0];
            if (pick && pick.topId) {
                const dRes = await fetchWithTimeout(`/api/rank/qq?id=${encodeURIComponent(pick.topId)}`, signal ? { signal } : {}, 7000);
                const dj = dRes && dRes.ok ? await dRes.json() : null;
                const songs = (dj && dj.code === 0 && Array.isArray(dj.data)) ? dj.data : [];
                for (const s of songs.slice(0, 30)) {
                    if (!s || (!s.id && !s.mid)) continue;
                    out.push({
                        id: s.id != null ? String(s.id) : String(s.mid),
                        mid: s.mid ? String(s.mid) : '',
                        title: String(s.song || s.title || s.name || '').trim(),
                        song: String(s.song || s.title || s.name || '').trim(),
                        artist: String(s.singer || s.artist || '未知歌手').trim(),
                        singer: String(s.singer || s.artist || '未知歌手').trim(),
                        cover: String(s.cover || ''),
                        source: 'qq',
                        roamChannelId: channelId,
                        roamReason: `${ch.shortLabel} · ${pick.title || '热门精选'}`,
                        roamBaseScore: 4.8,
                    });
                }
            }
        } catch (e) { logCatch(TAG, e); }
    }

    return out;
}

/* ==================== 五、AI DJ 策展通道（全供应商兼容 + 隐私门控） ==================== */

/**
 * 检查当前是否可执行 AI 请求；绝不在后台补流 path 偷弹隐私弹窗。
 * @param {any} aiCfg
 * @param {boolean} interactive
 * @returns {Promise<boolean>}
 */
async function canRunAiCurator(aiCfg, interactive) {
    if (!aiCfg || typeof aiCfg !== 'object') return false;
    const key = String(aiCfg.apiKey || '').trim();
    if (key.length < 8) return false;
    const provider = String(aiCfg.provider || 'gemini');
    const usesGeminiProxy = provider === 'gemini' && aiCfg.useProxy !== false;
    if (!usesGeminiProxy) return true;

    try {
        const consented = typeof localStorage !== 'undefined' && Boolean(localStorage.getItem(AI_PROXY_NOTICE_KEY));
        if (consented) return true;
    } catch (e) { logCatch(TAG, e); }

    const ua = typeof navigator !== 'undefined' ? navigator.userActivation : null;
    const active = ua ? Boolean(ua.hasBeenActive) : true;
    if (!interactive || !active) {
        return false;
    }

    const askFn = typeof window !== 'undefined' ? /** @type {any} */ (window).showGlassConfirm : null;
    if (typeof askFn === 'function') {
        const ok = await askFn({
            title: 'AI 电台使用代理转发',
            desc: '当前使用默认代理中转，仅发送歌手与曲风偏好用于选曲，不上传账号信息。是否继续启用 AI DJ？',
        });
        if (ok) {
            try { localStorage.setItem(AI_PROXY_NOTICE_KEY, '1'); } catch (e) { logCatch(TAG, e); }
            return true;
        }
        return false;
    }
    return false;
}

/**
 * 从 AI 回复中提取 JSON 选曲列表（容忍 markdown 围栏与部分格式漂移）。
 * @param {string} replyText
 * @returns {Array<{ title: string, artist: string, reason: string }>}
 */
export function parseAiDjCurations(replyText) {
    const raw = String(replyText || '').trim();
    if (!raw) return [];
    const stripped = raw
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim();
    const startIdx = stripped.indexOf('[');
    const endIdx = stripped.lastIndexOf(']');
    if (startIdx < 0 || endIdx <= startIdx) return [];
    try {
        const parsed = JSON.parse(stripped.slice(startIdx, endIdx + 1));
        if (!Array.isArray(parsed)) return [];
        /** @type {Array<{ title: string, artist: string, reason: string }>} */
        const out = [];
        for (const it of parsed) {
            if (!it || typeof it !== 'object') continue;
            const title = String(it.title || it.song || it.name || '').trim();
            const artist = String(it.artist || it.singer || '').trim();
            const reason = String(it.reason || 'AI DJ 为你精选').trim().slice(0, 28);
            if (!title) continue;
            out.push({ title, artist, reason });
            if (out.length >= 16) break;
        }
        return out;
    } catch (e) {
        logCatch(TAG, e);
        return [];
    }
}

/**
 * 请求 AI DJ 生成选曲单并并发搜索匹配到可播条目。
 * @param {{
 *   channelId: string,
 *   aiSettings?: any,
 *   likedArtists?: string[],
 *   dislikedArtists?: string[],
 *   recentTitles?: string[],
 *   seedTrack?: any,
 *   interactive?: boolean,
 *   signal?: AbortSignal|null,
 * }} opts
 * @returns {Promise<any[]>}
 */
async function fetchAiDjCandidates(opts) {
    const ai = opts.aiSettings;
    if (!(await canRunAiCurator(ai, Boolean(opts.interactive)))) {
        return [];
    }
    const ch = getRoamingChannel(opts.channelId);
    const likedStr = Array.isArray(opts.likedArtists) && opts.likedArtists.length
        ? opts.likedArtists.slice(0, 10).join('、')
        : '华语流行、独立摇滚、R&B';
    const avoidStr = Array.isArray(opts.dislikedArtists) && opts.dislikedArtists.length
        ? opts.dislikedArtists.slice(0, 10).join('、')
        : '无';
    const recentStr = Array.isArray(opts.recentTitles) && opts.recentTitles.length
        ? opts.recentTitles.slice(0, 12).join('；')
        : '无';
    const seedLine = opts.seedTrack
        ? `当前锚点歌曲：《${opts.seedTrack.title || opts.seedTrack.song}》 - ${opts.seedTrack.artist || opts.seedTrack.singer}\n`
        : '';

    const sysPrompt = '你是专业音乐电台 DJ。请只输出严格的 JSON 数组，不要输出任何额外解释或 markdown 之外的文字。每项格式：{"title":"歌名","artist":"歌手名","reason":"15字以内简短中文推荐语"}，共 12 首真实存在的歌曲。';
    const userPrompt = `目标氛围：${ch.label}（${ch.desc}）\n${seedLine}听众常听/偏爱艺人：${likedStr}\n近期避开艺人：${avoidStr}\n近24小时已播勿重复：${recentStr}\n请挑选 12 首兼顾连贯听感与适当新鲜感的真实歌曲，返回 JSON 数组。`;

    try {
        const provider = String(ai.provider || 'gemini');
        const reqSpec = buildAIRequest(
            provider,
            String(ai.apiKey || '').trim(),
            String(ai.apiBase || ''),
            String(ai.model || ''),
            sysPrompt,
            userPrompt,
            false,
            Boolean(ai.isReasoningModel),
            ai.useProxy !== false,
        );
        const res = await fetchWithTimeout(
            reqSpec.url,
            { method: 'POST', headers: reqSpec.headers, body: reqSpec.body, signal: opts.signal || null },
            15000,
        );
        if (!res || !res.ok) return [];
        const data = await res.json().catch(() => null);
        if (!data) return [];
        const replyText = extractAIResponseText(provider, data);
        const picks = parseAiDjCurations(replyText);
        if (!picks.length) return [];

        /** @type {any[]} */
        const resolved = [];
        // 控制 3 路并发检索匹配真实可播曲目，避免瞬间打满上游搜歌
        const batchSize = 3;
        for (let i = 0; i < picks.length; i += batchSize) {
            if (opts.signal && opts.signal.aborted) break;
            const slice = picks.slice(i, i + batchSize);
            const settled = await Promise.all(slice.map(async (p) => {
                const kw = `${p.title} ${p.artist}`.trim();
                let arr = await searchCrossSourceCandidates('tencent', kw).catch((/** @type {any} */ e) => { logCatch(TAG, e); return /** @type {any[]} */ ([]); });
                if (!arr.length) {
                    arr = await searchCrossSourceCandidates('netease', kw).catch((/** @type {any} */ e) => { logCatch(TAG, e); return /** @type {any[]} */ ([]); });
                }
                if (!arr.length) {
                    arr = await searchCrossSourceCandidates('kugou', kw).catch((/** @type {any} */ e) => { logCatch(TAG, e); return /** @type {any[]} */ ([]); });
                }
                const wantTitle = coreTitle(p.title);
                const wantArt = p.artist.toLowerCase();
                let best = arr.find((c) => {
                    const ct = coreTitle(String(c?.song || c?.title || ''));
                    const ca = artistKey(c);
                    return ct && wantTitle && (ct.includes(wantTitle) || wantTitle.includes(ct))
                        && (!wantArt || ca.includes(wantArt) || wantArt.includes(ca));
                });
                if (!best) best = arr[0];
                if (!best || (!best.id && !best.mid && !best.hash)) return null;
                const sec = normalizeSearchSec(best, best.source || 'tencent');
                return {
                    ...best,
                    id: best.id || best.hash || best.mid,
                    title: best.song || best.title || p.title,
                    artist: best.singer || best.artist || p.artist,
                    source: best.source || 'tencent',
                    interval: sec,
                    duration: sec,
                    roamChannelId: opts.channelId,
                    roamReason: p.reason,
                    roamBaseScore: 8.0,
                };
            }));
            for (const r of settled) {
                if (r) resolved.push(r);
            }
        }
        return resolved;
    } catch (e) {
        logCatch(TAG, e);
        return [];
    }
}

/* ==================== 六、总聚合调度（自建 + AI DJ + 本地种子 + 公网兜底） ==================== */

/**
 * 综合拉取一批未重排的漫游候选歌曲。
 * 优先级：启用中的自建服务（三端并行） + AI DJ（在 aidj 频道） + 本地口味种子检索扩展 + 公网榜单兜底。
 * @param {{
 *   channelId: string,
 *   seedTrack?: any,
 *   localSeeds?: any[],
 *   likedArtists?: string[],
 *   dislikedArtists?: string[],
 *   recentTitles?: string[],
 *   aiSettings?: any,
 *   interactive?: boolean,
 *   signal?: AbortSignal|null,
 * }} opts
 * @returns {Promise<{ candidates: any[], sourcesUsed: string[] }>}
 */
export async function fetchRoamingCandidatesBatch(opts) {
    const channelId = getRoamingChannel(opts.channelId).id;
    const ch = getRoamingChannel(channelId);
    const sig = opts.signal || null;
    const prefs = readSelfhostPrefs();
    const st = await getSelfhostStatusCached();
    /** @type {string[]} */
    const sourcesUsed = [];
    /** @type {Array<Promise<any[]>>} */
    const tasks = [];

    const neAlive = Boolean(prefs.enabled.netease && st.netease && st.netease.alive);
    const kgAlive = Boolean(prefs.enabled.kugou && st.kugou && st.kugou.alive);
    const qqAlive = Boolean(prefs.enabled.qq && st.qq && st.qq.alive);

    if (neAlive) {
        sourcesUsed.push('netease');
        tasks.push(fetchNeteaseRoaming(channelId, {
            seedTrack: opts.seedTrack,
            loggedIn: Boolean(st.netease && st.netease.loggedIn),
            signal: sig,
        }));
    }
    if (kgAlive) {
        sourcesUsed.push('kugou');
        tasks.push(fetchKugouRoaming(channelId, {
            seedTrack: opts.seedTrack,
            signal: sig,
        }));
    }
    if (qqAlive) {
        sourcesUsed.push('qq');
        tasks.push(fetchQQRoaming(channelId, {
            seedTrack: opts.seedTrack,
            loggedIn: Boolean(st.qq && st.qq.loggedIn),
            signal: sig,
        }));
    }

    if (channelId === 'aidj') {
        sourcesUsed.push('aidj');
        tasks.push(fetchAiDjCandidates({
            channelId,
            aiSettings: opts.aiSettings,
            likedArtists: Array.isArray(opts.likedArtists) ? opts.likedArtists : [],
            dislikedArtists: Array.isArray(opts.dislikedArtists) ? opts.dislikedArtists : [],
            recentTitles: Array.isArray(opts.recentTitles) ? opts.recentTitles : [],
            seedTrack: opts.seedTrack,
            interactive: Boolean(opts.interactive),
            signal: sig,
        }));
    }

    // 围绕种子歌手 / 偏好艺人补召回，尤其服务零登录、seed 模式或 VIP 命中率偏低时的兜底
    const seedArtist = opts.seedTrack ? String(opts.seedTrack.artist || opts.seedTrack.singer || '').split(/[/、,&]/)[0] : '';
    const likedList = Array.isArray(opts.likedArtists) ? opts.likedArtists : [];
    const pickArtist = seedArtist || (likedList.length ? likedList[Math.floor(Math.random() * likedList.length)] : '');
    if (channelId === 'seed' || (!neAlive && !kgAlive) || channelId === 'familiar' || channelId === 'free') {
        if (pickArtist && pickArtist !== '未知歌手') {
            sourcesUsed.push('seed-search');
            const reason = channelId === 'seed' && opts.seedTrack
                ? `与《${opts.seedTrack.title || opts.seedTrack.song || '当前歌曲'}》同系延伸`
                : `常听歌手扩展 · ${pickArtist}`;
            tasks.push(searchPublicCandidates(pickArtist, channelId, reason, 8));
        }
    }

    // 零登录 / 场景频道关键词补充搜索
    if ((!neAlive && !kgAlive && !qqAlive) && ch.kugouKeywords.length > 0 && channelId !== 'free') {
        const kw = ch.kugouKeywords[Math.floor(Math.random() * ch.kugouKeywords.length)] || ch.shortLabel;
        sourcesUsed.push('scene-search');
        tasks.push(searchPublicCandidates(kw, channelId, ch.defaultReason, 10));
    }

    /** @type {any[]} */
    const merged = [];
    const settled = await Promise.all(tasks);
    for (const part of settled) {
        if (Array.isArray(part) && part.length) merged.push(...part);
    }

    // 纳入本地歌单/收藏种子（经过重排器时只保留符合频道特征与去重的条目）
    if (Array.isArray(opts.localSeeds) && opts.localSeeds.length > 0) {
        const isSceneFiltered = ch.localKeywords.length > 0;
        const localSubset = opts.localSeeds.filter((s) => {
            if (!s || (!s.url && !s.audioUrl && !s.id && !s.mid && !s.hash)) return false;
            if (!isSceneFiltered) return channelId === 'free' || channelId === 'familiar';
            const hay = `${String(s.title || s.song || '')} ${String(s.artist || s.singer || '')} ${String(s.album || '')}`.toLowerCase();
            return ch.localKeywords.some((kw) => hay.includes(kw));
        });
        if (localSubset.length) {
            sourcesUsed.push('local-library');
            for (const s of localSubset.slice(0, 15)) {
                merged.push({
                    ...s,
                    roamChannelId: channelId,
                    roamReason: channelId === 'familiar' ? '来自你的收藏曲库' : `${ch.shortLabel} · 曲库私藏`,
                    roamBaseScore: channelId === 'familiar' ? 6.6 : 5.1,
                });
            }
        }
    }

    // 当所有在线候选仍不足 6 首时，拉一次公网榜单热曲作为绝对不冷场兜底
    if (merged.length < 6) {
        sourcesUsed.push('public-charts');
        const chartTracks = await fetchPublicChartFallback(channelId, sig);
        if (chartTracks.length) merged.push(...chartTracks);
    }

    logInfo(TAG, `[Batch] channel=${channelId}, sources=${sourcesUsed.join(',') || 'none'}, rawCount=${merged.length}`);
    return { candidates: merged, sourcesUsed };
}

/* ==================== 七、可选平台反馈回传（红心 / 垃圾桶 / 听歌打卡） ==================== */

/**
 * 将漫游期间的正负向反馈异步回传至对应自建平台（仅已启用 + 已登录 + 开启同步时）。
 * @param {'like'|'dislike'|'complete'} kind
 * @param {any} track
 * @param {{ listenedSec?: number }} [meta]
 * @returns {Promise<void>}
 */
export async function syncRoamingFeedbackToPlatform(kind, track, meta = {}) {
    if (!track || typeof track !== 'object') return;
    const rawSource = String(track.source || '');
    const src = platformKeyOf(rawSource) === 'tencent' ? 'qq' : rawSource;
    if (src !== 'netease' && src !== 'kugou') return;

    const prefs = readSelfhostPrefs();
    if (!prefs.enabled[src]) return;
    const st = await getSelfhostStatusCached();
    const s = st && st[src];
    if (!s || !s.alive || !s.loggedIn) return;

    const id = String(track.id || track.hash || '').trim();
    if (!id) return;
    const sec = Math.max(0, Math.round(Number(meta.listenedSec) || 0));

    try {
        if (src === 'netease') {
            if (kind === 'dislike') {
                await selfhostProxyGet('netease', `/fm_trash?id=${encodeURIComponent(id)}&time=${Math.max(1, sec)}`);
            } else if (kind === 'like') {
                await selfhostProxyGet('netease', `/like?id=${encodeURIComponent(id)}&like=true`);
            } else if (kind === 'complete' && sec >= 20) {
                await selfhostProxyGet('netease', `/scrobble?id=${encodeURIComponent(id)}&sourceid=0&time=${sec}`);
            }
        } else if (src === 'kugou') {
            const hash = String(track.hash || id);
            if (kind === 'dislike') {
                await selfhostProxyGet('kugou', `/personal/fm?action=garbage&hash=${encodeURIComponent(hash)}&playtime=${sec * 1000}`);
            } else if (kind === 'complete' && sec >= 20) {
                await selfhostProxyGet('kugou', `/personal/fm?action=play&hash=${encodeURIComponent(hash)}&playtime=${sec * 1000}&is_overplay=1`);
            }
        }
    } catch (/** @type {any} */ e) {
        logWarn(TAG, `[SyncFeedback] ${kind} ${src}:${id} 失败: ${(e && e.message) || e}`);
    }
}
