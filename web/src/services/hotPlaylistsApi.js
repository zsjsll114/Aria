/* ============================================================
 * services/hotPlaylistsApi.js — 热门歌单广场数据与归一化层
 *
 * 严格遵循「纯本机自建服务优先、不依赖公网在线源」原则：
 *  · 网易云 (/api/selfhost/netease/proxy)：/playlist/hot + /top/playlist + /playlist/track/all
 *  · QQ音乐 (/api/selfhost/qq/proxy)：/getSongListCategories + /getSongLists + /getSongListDetail
 *  · 酷狗   (/api/selfhost/kugou/proxy)：/playlist/tags + /top/playlist + /playlist/track/all
 *
 * 所有解析与归一化函数均为纯函数，便于 tests/js/test_hot_playlists.js 覆盖。
 * ============================================================ */
import { logCatch } from './log.js';

const TAG = 'hotPlaylistsApi';
const FETCH_TIMEOUT_MS = 10000;
const LIST_CACHE_TTL_MS = 180000;
const DETAIL_CACHE_TTL_MS = 300000;

/** @typedef {'netease'|'qq'|'kugou'} HotPlaylistSource */

/**
 * @typedef {Object} HotPlaylistCategory
 * @property {string} id
 * @property {string} name
 */

/**
 * @typedef {Object} HotPlaylistCard
 * @property {HotPlaylistSource} source
 * @property {string} id
 * @property {string} title
 * @property {string} cover
 * @property {string} creator
 * @property {number} playCount
 * @property {number} trackCount
 * @property {string} description
 * @property {string[]} tags
 */

/**
 * @typedef {Object} HotPlaylistTrack
 * @property {string} source
 * @property {string} id
 * @property {string} mid
 * @property {string} hash
 * @property {string} song
 * @property {string} singer
 * @property {string} title
 * @property {string} artist
 * @property {string} album
 * @property {string} cover
 * @property {number} interval
 * @property {Array<{ id: string, mid: string, name: string }>} artists
 */

/** @type {readonly HotPlaylistSource[]} */
export const HOT_PLAYLIST_SOURCES = Object.freeze(['netease', 'qq', 'kugou']);

/** @type {Record<HotPlaylistSource, string>} */
export const HOT_PLAYLIST_SOURCE_LABELS = Object.freeze({
    netease: '网易云音乐',
    qq: 'QQ音乐',
    kugou: '酷狗音乐',
});

/** @type {Record<HotPlaylistSource, readonly HotPlaylistCategory[]>} */
export const DEFAULT_HOT_CATEGORIES = Object.freeze({
    netease: Object.freeze([
        { id: '全部', name: '全部' },
        { id: '华语', name: '华语' },
        { id: '流行', name: '流行' },
        { id: '欧美', name: '欧美' },
        { id: '日语', name: '日语' },
        { id: '民谣', name: '民谣' },
        { id: '电子', name: '电子' },
        { id: '轻音乐', name: '轻音乐' },
        { id: 'ACG', name: 'ACG' },
        { id: '影视原声', name: '影视原声' },
        { id: '怀旧', name: '怀旧' },
        { id: '治愈', name: '治愈' },
    ]),
    qq: Object.freeze([
        { id: '10000000', name: '全部' },
        { id: '165', name: '华语' },
        { id: '167', name: '欧美' },
        { id: '169', name: '日语' },
        { id: '6', name: '流行' },
        { id: '15', name: '轻音乐' },
        { id: '39', name: 'ACG' },
        { id: '136', name: '民谣' },
        { id: '24', name: '电子' },
    ]),
    kugou: Object.freeze([
        { id: '0', name: '推荐' },
        { id: '11292', name: 'Hi-Res' },
    ]),
});

/** @type {Map<string, { at: number, items: HotPlaylistCategory[] }>} */
const _catCache = new Map();
/** @type {Map<string, { at: number, list: HotPlaylistCard[], hasMore: boolean }>} */
const _listCache = new Map();
/** @type {Map<string, { at: number, tracks: HotPlaylistTrack[], meta: { title: string, cover: string, description: string, creator: string } }>} */
const _detailCache = new Map();

/**
 * 清理并升级封面 URL（强制 https，替换酷狗 {size} 占位符）。
 * @param {unknown} raw
 * @param {number} [size]
 * @returns {string}
 */
export function normalizeCoverUrl(raw, size = 400) {
    if (typeof raw !== 'string') return '';
    let u = raw.trim();
    if (!u) return '';
    if (u.startsWith('//')) u = `https:${u}`;
    else if (u.startsWith('http://')) u = `https://${u.slice(7)}`;
    if (u.includes('{size}')) u = u.replace(/\{size\}/g, String(size));
    return u;
}

/**
 * 格式化播放量为紧凑可读文本（如 12.6万、1.8亿）。
 * @param {unknown} count
 * @returns {string}
 */
export function formatPlayCount(count) {
    const n = Number(count);
    if (!Number.isFinite(n) || n <= 0) return '';
    if (n >= 1e8) return `${(n / 1e8).toFixed(1).replace(/\.0$/, '')}亿`;
    if (n >= 1e4) return `${(n / 1e4).toFixed(1).replace(/\.0$/, '')}万`;
    return String(Math.round(n));
}

/**
 * 去除可能夹带 HTML 实体的歌单标题/分类名（仅做常见实体还原）。
 * @param {unknown} raw
 * @returns {string}
 */
function cleanLabel(raw) {
    return String(raw ?? '')
        .replace(/&#38;|&amp;/g, '&')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * @param {unknown} v
 * @returns {Record<string, any>}
 */
function asObj(v) {
    return v && typeof v === 'object' && !Array.isArray(v) ? /** @type {Record<string, any>} */ (v) : {};
}

/**
 * @param {unknown} v
 * @returns {any[]}
 */
function asArr(v) {
    return Array.isArray(v) ? v : [];
}

/* ==================== 分类归一化 ==================== */

/**
 * 归一化网易云 /playlist/hot 响应。
 * @param {unknown} raw
 * @returns {HotPlaylistCategory[]}
 */
export function normalizeNeteaseCategories(raw) {
    const root = asObj(raw);
    const tags = asArr(root.tags);
    /** @type {HotPlaylistCategory[]} */
    const out = [{ id: '全部', name: '全部' }];
    const seen = new Set(['全部']);
    for (const item of tags) {
        const o = asObj(item);
        const name = cleanLabel(o.name);
        if (!name || seen.has(name)) continue;
        seen.add(name);
        out.push({ id: name, name });
    }
    return out.length > 1 ? out : [...DEFAULT_HOT_CATEGORIES.netease];
}

/**
 * 归一化 QQ /getSongListCategories 响应。
 * @param {unknown} raw
 * @returns {HotPlaylistCategory[]}
 */
export function normalizeQQCategories(raw) {
    const outer = asObj(raw);
    const resp = asObj(outer.response && typeof outer.response === 'object' ? outer.response : outer);
    const data = asObj(resp.data || outer.data);
    const groups = asArr(data.categories);
    /** @type {HotPlaylistCategory[]} */
    const out = [{ id: '10000000', name: '全部' }];
    const seen = new Set(['10000000']);
    for (const grp of groups) {
        const items = asArr(asObj(grp).items);
        for (const it of items) {
            const o = asObj(it);
            const id = String(o.categoryId ?? '').trim();
            const name = cleanLabel(o.categoryName);
            if (!id || !name || seen.has(id)) continue;
            seen.add(id);
            out.push({ id, name });
            if (out.length >= 18) break;
        }
        if (out.length >= 18) break;
    }
    return out.length > 1 ? out : [...DEFAULT_HOT_CATEGORIES.qq];
}

/**
 * 归一化酷狗 /playlist/tags 响应。
 * @param {unknown} raw
 * @returns {HotPlaylistCategory[]}
 */
export function normalizeKugouCategories(raw) {
    const root = asObj(raw);
    const groups = asArr(root.data);
    /** @type {HotPlaylistCategory[]} */
    const out = [
        { id: '0', name: '推荐' },
        { id: '11292', name: 'Hi-Res' },
    ];
    const seen = new Set(['0', '11292']);
    for (const grp of groups) {
        const sons = asArr(asObj(grp).son);
        for (const it of sons) {
            const o = asObj(it);
            const id = String(o.id ?? o.tag_id ?? '').trim();
            const name = cleanLabel(o.name ?? o.tag_name);
            if (!id || !name || seen.has(id)) continue;
            seen.add(id);
            out.push({ id, name });
            if (out.length >= 16) break;
        }
        if (out.length >= 16) break;
    }
    return out;
}

/* ==================== 歌单列表归一化 ==================== */

/**
 * 归一化网易云 /top/playlist 或 /personalized 响应。
 * @param {unknown} raw
 * @returns {{ list: HotPlaylistCard[], hasMore: boolean }}
 */
export function normalizeNeteasePlaylists(raw) {
    const root = asObj(raw);
    const rows = asArr(root.playlists).length ? asArr(root.playlists) : asArr(root.result);
    /** @type {HotPlaylistCard[]} */
    const list = [];
    const seen = new Set();
    for (const item of rows) {
        const o = asObj(item);
        const id = String(o.id ?? '').trim();
        const title = cleanLabel(o.name);
        if (!id || !title || seen.has(id)) continue;
        seen.add(id);
        const creator = cleanLabel(asObj(o.creator).nickname || o.copywriter || '');
        const tags = asArr(o.tags).map((t) => cleanLabel(t)).filter(Boolean).slice(0, 3);
        list.push({
            source: 'netease',
            id,
            title,
            cover: normalizeCoverUrl(o.coverImgUrl || o.picUrl || ''),
            creator,
            playCount: Number(o.playCount || 0) || 0,
            trackCount: Number(o.trackCount || 0) || 0,
            description: cleanLabel(o.description || o.copywriter || ''),
            tags,
        });
    }
    const hasMore = root.more === true;
    return { list, hasMore };
}

/**
 * 归一化 QQ /getSongLists 响应。
 * @param {unknown} raw
 * @returns {{ list: HotPlaylistCard[], hasMore: boolean }}
 */
export function normalizeQQPlaylists(raw) {
    const outer = asObj(raw);
    const resp = asObj(outer.response && typeof outer.response === 'object' ? outer.response : outer);
    const data = asObj(resp.data || outer.data);
    const rows = asArr(data.list);
    /** @type {HotPlaylistCard[]} */
    const list = [];
    const seen = new Set();
    for (const item of rows) {
        const o = asObj(item);
        const id = String(o.dissid ?? o.tid ?? o.id ?? '').trim();
        const title = cleanLabel(o.dissname || o.title || o.name);
        if (!id || !title || seen.has(id)) continue;
        seen.add(id);
        const creator = cleanLabel(asObj(o.creator).name || o.nickname || '');
        list.push({
            source: 'qq',
            id,
            title,
            cover: normalizeCoverUrl(o.imgurl || o.cover || o.logo || ''),
            creator,
            playCount: Number(o.listennum || o.playCount || 0) || 0,
            trackCount: Number(o.song_count || o.songnum || 0) || 0,
            description: cleanLabel(o.introduction || o.desc || ''),
            tags: [],
        });
    }
    const sum = Number(data.sum || 0) || 0;
    const ein = Number(data.ein || 0) || 0;
    const hasMore = sum > 0 ? ein + 1 < sum : list.length >= 20;
    return { list, hasMore };
}

/**
 * 归一化酷狗 /top/playlist 响应。
 * @param {unknown} raw
 * @returns {{ list: HotPlaylistCard[], hasMore: boolean }}
 */
export function normalizeKugouPlaylists(raw) {
    const root = asObj(raw);
    const data = asObj(root.data);
    const rows = asArr(data.special_list).length
        ? asArr(data.special_list)
        : (asArr(data.list).length ? asArr(data.list) : asArr(data.info));
    /** @type {HotPlaylistCard[]} */
    const list = [];
    const seen = new Set();
    for (const item of rows) {
        const o = asObj(item);
        const id = String(o.global_collection_id || o.specialid || o.id || '').trim();
        const title = cleanLabel(o.specialname || o.name || o.title);
        if (!id || !title || seen.has(id)) continue;
        seen.add(id);
        const creator = cleanLabel(o.nickname || o.username || o.publish_company || '');
        const tags = asArr(o.tags)
            .map((t) => (typeof t === 'string' ? cleanLabel(t) : cleanLabel(asObj(t).tag_name || asObj(t).name)))
            .filter(Boolean)
            .slice(0, 3);
        list.push({
            source: 'kugou',
            id,
            title,
            cover: normalizeCoverUrl(o.img || o.flexible_cover || o.pic || o.cover || ''),
            creator,
            playCount: Number(o.play_count || o.playcount || 0) || 0,
            trackCount: Number(o.song_count || o.songcount || 0) || 0,
            description: cleanLabel(o.intro || o.desc || ''),
            tags,
        });
    }
    const hasMore = list.length >= 20;
    return { list, hasMore };
}

/* ==================== 歌单详情曲目归一化 ==================== */

/**
 * 归一化网易云 /playlist/track/all 或 /playlist/detail 曲目列表。
 * @param {unknown} raw
 * @returns {HotPlaylistTrack[]}
 */
export function normalizeNeteaseTracks(raw) {
    const root = asObj(raw);
    const pl = asObj(root.playlist);
    const rows = asArr(root.songs).length ? asArr(root.songs) : asArr(pl.tracks);
    /** @type {HotPlaylistTrack[]} */
    const out = [];
    for (const item of rows) {
        const s = asObj(item);
        const id = String(s.id ?? '').trim();
        const name = cleanLabel(s.name);
        if (!id || !name) continue;
        const arList = asArr(s.ar).length ? asArr(s.ar) : asArr(s.artists);
        const artists = arList
            .map((a) => {
                const ao = asObj(a);
                return { id: String(ao.id ?? ''), mid: '', name: cleanLabel(ao.name) };
            })
            .filter((a) => a.name);
        const singer = artists.map((a) => a.name).join(' / ') || '未知歌手';
        const al = asObj(s.al || s.album);
        const dt = Number(s.dt || s.duration || 0) || 0;
        out.push({
            source: 'netease',
            id,
            mid: '',
            hash: '',
            song: name,
            singer,
            title: name,
            artist: singer,
            album: cleanLabel(al.name),
            cover: normalizeCoverUrl(al.picUrl || al.blurPicUrl || ''),
            interval: dt > 1000 ? Math.round(dt / 1000) : Math.round(dt),
            artists,
        });
    }
    return out;
}

/**
 * 归一化 QQ /getSongListDetail 曲目列表。
 * @param {unknown} raw
 * @returns {{ tracks: HotPlaylistTrack[], meta: { title: string, cover: string, description: string, creator: string } }}
 */
export function normalizeQQPlaylistDetail(raw) {
    const outer = asObj(raw);
    const resp = asObj(outer.response && typeof outer.response === 'object' ? outer.response : outer);
    const cdlist = asArr(resp.cdlist);
    const cd = asObj(cdlist[0] || resp.data || outer.data);
    const rows = asArr(cd.songlist).length ? asArr(cd.songlist) : asArr(cd.list);
    /** @type {HotPlaylistTrack[]} */
    const tracks = [];
    for (const item of rows) {
        const s = asObj(item);
        const mid = String(s.songmid || s.mid || '').trim();
        const id = String(s.songid ?? s.id ?? mid).trim();
        const name = cleanLabel(s.songname || s.title || s.name);
        if ((!id && !mid) || !name) continue;
        const singers = asArr(s.singer);
        const artists = singers
            .map((a) => {
                const ao = asObj(a);
                return { id: String(ao.id ?? ''), mid: String(ao.mid ?? ''), name: cleanLabel(ao.name) };
            })
            .filter((a) => a.name);
        const singer = artists.map((a) => a.name).join(' / ') || '未知歌手';
        const albObj = asObj(s.album);
        const albumMid = String(s.albummid || albObj.mid || '').trim();
        const albumName = cleanLabel(s.albumname || albObj.name || '');
        const cover = albumMid
            ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${albumMid}.jpg`
            : normalizeCoverUrl(s.cover || '');
        tracks.push({
            source: 'tencent',
            id: id || mid,
            mid,
            hash: '',
            song: name,
            singer,
            title: name,
            artist: singer,
            album: albumName,
            cover,
            interval: Number(s.interval || 0) || 0,
            artists,
        });
    }
    return {
        tracks,
        meta: {
            title: cleanLabel(cd.dissname || cd.title || ''),
            cover: normalizeCoverUrl(cd.logo || cd.headurl || ''),
            description: cleanLabel(String(cd.desc || '').replace(/<[^>]+>/g, ' ')),
            creator: cleanLabel(cd.nickname || cd.nick || ''),
        },
    };
}

/**
 * 归一化酷狗 /playlist/track/all 曲目列表。
 * @param {unknown} raw
 * @returns {HotPlaylistTrack[]}
 */
export function normalizeKugouTracks(raw) {
    const root = asObj(raw);
    const data = asObj(root.data);
    const rows = asArr(data.songs).length
        ? asArr(data.songs)
        : (asArr(data.info).length ? asArr(data.info) : asArr(data.list));
    /** @type {HotPlaylistTrack[]} */
    const out = [];
    for (const item of rows) {
        const s = asObj(item);
        const hash = String(s.hash || asObj(s.audio_info).hash || '').trim();
        const id = hash || String(s.audio_id || s.id || '').trim();
        const rawName = cleanLabel(s.name || s.songname || s.filename || '');
        if (!id || !rawName) continue;
        let song = rawName;
        let singer = cleanLabel(s.singername || '');
        const singerInfo = asArr(s.singerinfo);
        const artists = singerInfo
            .map((a) => {
                const ao = asObj(a);
                return { id: String(ao.id ?? ''), mid: '', name: cleanLabel(ao.name) };
            })
            .filter((a) => a.name);
        if (!singer && artists.length) {
            singer = artists.map((a) => a.name).join(' / ');
        }
        if (rawName.includes(' - ')) {
            const parts = rawName.split(' - ');
            const left = cleanLabel(parts[0]);
            const right = cleanLabel(parts.slice(1).join(' - '));
            if (right) {
                song = right;
                if (!singer && left) singer = left;
            }
        }
        if (!singer) singer = '未知歌手';
        const cover = normalizeCoverUrl(s.cover || asObj(s.trans_param).union_cover || s.img || '');
        const dur = Number(s.timelen || s.duration || 0) || 0;
        out.push({
            source: 'kugou',
            id,
            mid: '',
            hash: hash || id,
            song,
            singer,
            title: song,
            artist: singer,
            album: cleanLabel(asObj(s.albuminfo).name || s.album_name || ''),
            cover,
            interval: dur > 1000 ? Math.round(dur / 1000) : Math.round(dur),
            artists: artists.length ? artists : [{ id: '', mid: '', name: singer }],
        });
    }
    return out;
}

/* ==================== 本机自建服务请求封装 ==================== */

/**
 * 调用本机自建代理 /api/selfhost/<source>/proxy?path=...
 * @param {HotPlaylistSource} source
 * @param {string} targetPath
 * @returns {Promise<{ ok: boolean, status: number, data: unknown, err: string }>}
 */
async function selfhostProxyJson(source, targetPath) {
    if (typeof fetch !== 'function') {
        return { ok: false, status: 0, data: null, err: '当前环境不支持网络请求' };
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), FETCH_TIMEOUT_MS);
    try {
        const url = `/api/selfhost/${encodeURIComponent(source)}/proxy?path=${encodeURIComponent(targetPath)}`;
        const res = await fetch(url, { signal: ctl.signal });
        let data = null;
        try {
            data = await res.json();
        } catch (e) {
            logCatch(TAG, e);
            data = null;
        }
        if (!res.ok) {
            const errMsg = cleanLabel(asObj(data).error || `HTTP ${res.status}`);
            return { ok: false, status: res.status, data, err: errMsg };
        }
        return { ok: true, status: res.status, data, err: '' };
    } catch (e) {
        logCatch(TAG, e);
        const msg = e && typeof e === 'object' && 'name' in e && e.name === 'AbortError'
            ? '请求超时'
            : '本地服务连接失败';
        return { ok: false, status: 0, data: null, err: msg };
    } finally {
        clearTimeout(timer);
    }
}

/**
 * 拉取指定平台的歌单分类标签（优先自建接口，失败兜底默认分类）。
 * @param {HotPlaylistSource} source
 * @returns {Promise<HotPlaylistCategory[]>}
 */
export async function fetchHotPlaylistCategories(source) {
    const cached = _catCache.get(source);
    if (cached && Date.now() - cached.at < LIST_CACHE_TTL_MS * 3) {
        return cached.items;
    }
    /** @type {HotPlaylistCategory[]} */
    let items = [...DEFAULT_HOT_CATEGORIES[source]];
    if (source === 'netease') {
        const res = await selfhostProxyJson('netease', '/playlist/hot');
        if (res.ok) items = normalizeNeteaseCategories(res.data);
    } else if (source === 'qq') {
        const res = await selfhostProxyJson('qq', '/getSongListCategories');
        if (res.ok) items = normalizeQQCategories(res.data);
    } else if (source === 'kugou') {
        const res = await selfhostProxyJson('kugou', '/playlist/tags');
        if (res.ok) items = normalizeKugouCategories(res.data);
    }
    _catCache.set(source, { at: Date.now(), items });
    return items;
}

const SEEN_PLAYLISTS_KEY = 'aria_hp_seen_ids_v1';
const sessionShift = Math.floor(Math.random() * 4);

/** 按日期 + 会话批次生成轮换偏移，避免「热门歌单」长期停在静态第一页 */
function getRotationSlot(seedOffset = 0) {
    const dayNum = Math.floor(Date.now() / (24 * 60 * 60 * 1000));
    return Math.abs(dayNum + sessionShift + (Number(seedOffset) || 0));
}

function readSeenPlaylistSet() {
    try {
        const raw = JSON.parse(localStorage.getItem(SEEN_PLAYLISTS_KEY) || '[]');
        return new Set(Array.isArray(raw) ? raw.map(String) : []);
    } catch { return new Set(); }
}

/** @param {HotPlaylistCard[]} cards */
function recordSeenPlaylists(cards) {
    try {
        if (!Array.isArray(cards) || !cards.length) return;
        const prev = Array.from(readSeenPlaylistSet());
        for (const c of cards.slice(0, 18)) {
            if (c && c.source && c.id) prev.push(`${c.source}:${c.id}`);
        }
        const trimmed = Array.from(new Set(prev)).slice(-120);
        localStorage.setItem(SEEN_PLAYLISTS_KEY, JSON.stringify(trimmed));
    } catch { /* ignore storage quota */ }
}

/** @param {HotPlaylistCard[]} list */
function dedupeAndRotatePlaylists(list, seedOffset = 0) {
    const seenIds = new Set();
    const unique = [];
    for (const item of (list || [])) {
        if (!item || !item.id) continue;
        const k = `${item.source || ''}:${item.id}`;
        if (seenIds.has(k)) continue;
        seenIds.add(k);
        unique.push(item);
    }
    const prevSeen = readSeenPlaylistSet();
    const fresh = [];
    const old = [];
    for (const c of unique) {
        const k = `${c.source || ''}:${c.id}`;
        if (prevSeen.has(k)) old.push(c);
        else fresh.push(c);
    }
    /* 同桶内做轻量确定性洗牌，让新鲜歌单排在前面、近期看过的自然沉底 */
    /** @param {HotPlaylistCard[]} arr @param {number} salt */
    const shuffle = (arr, salt) => {
        const a = arr.slice();
        let s = (salt + 1) * 2654435761;
        for (let i = a.length - 1; i > 0; i--) {
            s = (Math.imul(s ^ (s >>> 15), 2246822507) >>> 0);
            const j = s % (i + 1);
            const left = a[i], right = a[j];
            if (left && right) { a[i] = right; a[j] = left; }
        }
        return a;
    };
    const slot = getRotationSlot(seedOffset);
    const out = [...shuffle(fresh, slot), ...shuffle(old, slot + 7)];
    recordSeenPlaylists(out);
    return out;
}

/**
 * 拉取指定平台 + 分类下的热门歌单列表（纯本机自建通道，支持按日与换一批轮换去重）。
 * @param {HotPlaylistSource} source
 * @param {{ categoryId?: string, page?: number, limit?: number, force?: boolean, seedOffset?: number }} [opts]
 * @returns {Promise<{ ok: boolean, list: HotPlaylistCard[], hasMore: boolean, err: string }>}
 */
export async function fetchHotPlaylists(source, opts = {}) {
    const defaultCat = DEFAULT_HOT_CATEGORIES[source][0]?.id || '全部';
    const categoryId = String(opts.categoryId || defaultCat);
    const page = Math.max(1, Number(opts.page || 1) || 1);
    const limit = Math.max(12, Math.min(48, Number(opts.limit || 30) || 30));
    const seedOffset = Number(opts.seedOffset || 0) || 0;
    const slot = getRotationSlot(seedOffset);
    const key = `${source}|${categoryId}|${page}|${limit}|${seedOffset}`;

    if (!opts.force) {
        const hit = _listCache.get(key);
        if (hit && Date.now() - hit.at < LIST_CACHE_TTL_MS) {
            return { ok: true, list: hit.list, hasMore: hit.hasMore, err: '' };
        }
    }

    if (source === 'netease') {
        const basePageShift = (slot % 6);
        const effPage = page === 1 ? (1 + basePageShift) : (page + basePageShift);
        const offset = (effPage - 1) * limit;
        const order = (slot % 3 === 2) ? 'new' : 'hot';
        const path = `/top/playlist?order=${order}&cat=${encodeURIComponent(categoryId)}&limit=${limit}&offset=${offset}`;
        const tasks = [selfhostProxyJson('netease', path)];
        /* 「全部」首页混入每日个性化推荐 /personalized，确保每次打开都有鲜活歌单 */
        if (page === 1 && categoryId === '全部') {
            tasks.push(selfhostProxyJson('netease', `/personalized?limit=18`));
        }
        const [mainRes, persRes] = await Promise.all(tasks);
        if (!mainRes?.ok && !persRes?.ok) {
            return { ok: false, list: [], hasMore: false, err: mainRes?.err || '网易云本地服务未运行' };
        }
        const mainParsed = mainRes?.ok ? normalizeNeteasePlaylists(mainRes.data) : { list: [], hasMore: true };
        const persParsed = (persRes && persRes.ok) ? normalizeNeteasePlaylists(persRes.data) : { list: [], hasMore: false };
        let combined = [...persParsed.list, ...mainParsed.list];
        if (!combined.length && offset > 0) {
            const fb = await selfhostProxyJson('netease', `/top/playlist?order=hot&cat=${encodeURIComponent(categoryId)}&limit=${limit}&offset=0`);
            if (fb.ok) combined = normalizeNeteasePlaylists(fb.data).list;
        }
        const finalList = page === 1 ? dedupeAndRotatePlaylists(combined, seedOffset).slice(0, limit) : dedupeAndRotatePlaylists(combined, seedOffset);
        const hasMore = Boolean(mainParsed.hasMore || finalList.length >= Math.floor(limit * 0.6));
        if (finalList.length) {
            _listCache.set(key, { at: Date.now(), list: finalList, hasMore });
        }
        return { ok: true, list: finalList, hasMore, err: '' };
    }

    if (source === 'qq') {
        const pageShift = slot % 5;
        const qqPage = (page - 1) + pageShift;
        const sortId = (slot % 3 === 2) ? 2 : 5;
        const path = `/getSongLists?categoryId=${encodeURIComponent(categoryId)}&sortId=${sortId}&limit=${limit}&page=${qqPage}`;
        const res = await selfhostProxyJson('qq', path);
        if (!res.ok) {
            return { ok: false, list: [], hasMore: false, err: res.err || 'QQ音乐本地服务未运行' };
        }
        let parsed = normalizeQQPlaylists(res.data);
        if (!parsed.list.length && qqPage > 0) {
            const fb = await selfhostProxyJson('qq', `/getSongLists?categoryId=${encodeURIComponent(categoryId)}&sortId=5&limit=${limit}&page=0`);
            if (fb.ok) parsed = normalizeQQPlaylists(fb.data);
        }
        const finalList = dedupeAndRotatePlaylists(parsed.list, seedOffset);
        if (finalList.length) {
            _listCache.set(key, { at: Date.now(), list: finalList, hasMore: parsed.hasMore });
        }
        return { ok: true, list: finalList, hasMore: parsed.hasMore, err: '' };
    }

    const kgPage = page + (slot % 4);
    const kgPath = `/top/playlist?category_id=${encodeURIComponent(categoryId)}&page=${kgPage}&pagesize=${limit}`;
    const res = await selfhostProxyJson('kugou', kgPath);
    if (!res.ok) {
        return { ok: false, list: [], hasMore: false, err: res.err || '酷狗本地服务未运行' };
    }
    let parsed = normalizeKugouPlaylists(res.data);
    if (!parsed.list.length && kgPage > 1) {
        const fb = await selfhostProxyJson('kugou', `/top/playlist?category_id=${encodeURIComponent(categoryId)}&page=1&pagesize=${limit}`);
        if (fb.ok) parsed = normalizeKugouPlaylists(fb.data);
    }
    const finalList = dedupeAndRotatePlaylists(parsed.list, seedOffset);
    if (finalList.length) {
        _listCache.set(key, { at: Date.now(), list: finalList, hasMore: parsed.hasMore });
    }
    return { ok: true, list: finalList, hasMore: parsed.hasMore, err: '' };
}

/**
 * 拉取单个热门歌单的全部曲目。
 * @param {HotPlaylistSource} source
 * @param {string} id
 * @param {{ force?: boolean }} [opts]
 * @returns {Promise<{ ok: boolean, tracks: HotPlaylistTrack[], meta: { title: string, cover: string, description: string, creator: string }, err: string }>}
 */
export async function fetchHotPlaylistDetail(source, id, opts = {}) {
    const cleanId = String(id || '').trim();
    const emptyMeta = { title: '', cover: '', description: '', creator: '' };
    if (!cleanId) return { ok: false, tracks: [], meta: emptyMeta, err: '缺少歌单 ID' };
    const key = `${source}|${cleanId}`;
    if (!opts.force) {
        const hit = _detailCache.get(key);
        if (hit && Date.now() - hit.at < DETAIL_CACHE_TTL_MS) {
            return { ok: true, tracks: hit.tracks, meta: hit.meta, err: '' };
        }
    }

    if (source === 'netease') {
        const res = await selfhostProxyJson('netease', `/playlist/track/all?id=${encodeURIComponent(cleanId)}&limit=200`);
        if (!res.ok) {
            return { ok: false, tracks: [], meta: emptyMeta, err: res.err || '获取歌单曲目失败' };
        }
        let tracks = normalizeNeteaseTracks(res.data);
        if (!tracks.length) {
            const alt = await selfhostProxyJson('netease', `/playlist/detail?id=${encodeURIComponent(cleanId)}`);
            if (alt.ok) tracks = normalizeNeteaseTracks(alt.data);
        }
        if (tracks.length) _detailCache.set(key, { at: Date.now(), tracks, meta: emptyMeta });
        return { ok: true, tracks, meta: emptyMeta, err: '' };
    }

    if (source === 'qq') {
        const res = await selfhostProxyJson('qq', `/getSongListDetail?disstid=${encodeURIComponent(cleanId)}`);
        if (!res.ok) {
            return { ok: false, tracks: [], meta: emptyMeta, err: res.err || '获取歌单曲目失败' };
        }
        const parsed = normalizeQQPlaylistDetail(res.data);
        if (parsed.tracks.length) _detailCache.set(key, { at: Date.now(), tracks: parsed.tracks, meta: parsed.meta });
        return { ok: true, tracks: parsed.tracks, meta: parsed.meta, err: '' };
    }

    const res = await selfhostProxyJson('kugou', `/playlist/track/all?id=${encodeURIComponent(cleanId)}&page=1&pagesize=200`);
    if (!res.ok) {
        return { ok: false, tracks: [], meta: emptyMeta, err: res.err || '获取歌单曲目失败' };
    }
    const tracks = normalizeKugouTracks(res.data);
    if (tracks.length) _detailCache.set(key, { at: Date.now(), tracks, meta: emptyMeta });
    return { ok: true, tracks, meta: emptyMeta, err: '' };
}

/**
 * 清除内存缓存（自建服务重启或手动刷新时调用）。
 */
export function clearHotPlaylistsCache() {
    _catCache.clear();
    _listCache.clear();
    _detailCache.clear();
}
