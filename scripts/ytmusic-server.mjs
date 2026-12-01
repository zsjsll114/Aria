#!/usr/bin/env node
/**
 * scripts/ytmusic-server.mjs — YouTube Music 本地按需 HTTP 适配服务（端口 3204，仅绑 127.0.0.1）
 * 底层依赖 GitHub 稳定仓库 LuanRT/YouTube.js (youtubei.js)，支持 HTTP 代理、Cookie 登录与 Range 音频流。
 */
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_DIR = path.resolve(__dirname, '..');
const VENDOR_DIR = path.join(PROJECT_DIR, '_eval', 'ytmusic-api');
const PORT = Number(process.env.PORT || 3204);
const HOST = process.env.ARIA_VENDOR_HOST && process.env.ARIA_VENDOR_HOST !== 'off'
    ? process.env.ARIA_VENDOR_HOST
    : '127.0.0.1';

const require = createRequire(path.join(VENDOR_DIR, 'package.json'));
const ytEntry = pathToFileURL(require.resolve('youtubei.js')).href;
const { Innertube } = await import(ytEntry);

let undiciMod = null;
try {
    const uEntry = pathToFileURL(require.resolve('undici')).href;
    undiciMod = await import(uEntry);
} catch { /* undici 缺失时退回默认 fetch */ }

let runtimeConfig = {
    cookie: process.env.YTMUSIC_COOKIE || '',
    proxy: process.env.YTMUSIC_PROXY || '',
    systemProxy: process.env.ARIA_SYSTEM_PROXY || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || '',
    lang: process.env.YTMUSIC_LANG || 'zh-CN',
    location: process.env.YTMUSIC_LOCATION || 'US',
};

let ytInstance = null;
let ytInitPromise = null;
let useSystemProxyFallback = false;
/** @type {Map<string, { url: string, mime: string, quality: string, at: number }>} */
const streamUrlCache = new Map();

function activeProxyUrl() {
    const explicit = String(runtimeConfig.proxy || '').trim();
    if (explicit) return explicit;
    if (useSystemProxyFallback) return String(runtimeConfig.systemProxy || '').trim();
    return '';
}

function buildCustomFetch(proxyOverride) {
    const proxyUrl = proxyOverride !== undefined ? String(proxyOverride || '').trim() : activeProxyUrl();
    if (!proxyUrl || !undiciMod || !undiciMod.ProxyAgent || !undiciMod.fetch) {
        return undefined;
    }
    const dispatcher = new undiciMod.ProxyAgent(proxyUrl);
    return (input, init) => undiciMod.fetch(input, { ...(init || {}), dispatcher });
}

function withTimeout(promise, ms, label) {
    let timer = null;
    const timeoutP = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(label || 'YouTube Music 请求超时，请检查网络或代理设置')), ms);
    });
    return Promise.race([promise, timeoutP]).finally(() => {
        if (timer) clearTimeout(timer);
    });
}

async function createYoutubeInstance(proxyOverride) {
    const customFetch = buildCustomFetch(proxyOverride);
    const opts = {
        lang: runtimeConfig.lang || 'zh-CN',
        location: runtimeConfig.location || 'US',
        retrieve_player: true,
    };
    if (runtimeConfig.cookie) opts.cookie = runtimeConfig.cookie;
    if (customFetch) opts.fetch = customFetch;
    return withTimeout(
        Innertube.create(opts),
        11000,
        'YouTube Music 初始化超时，请在「设置 → 音源 → YouTube Music」中配置代理地址'
    );
}

async function getYoutube() {
    if (ytInstance) return ytInstance;
    if (ytInitPromise) return ytInitPromise;
    ytInitPromise = (async () => {
        try {
            ytInstance = await createYoutubeInstance();
            return ytInstance;
        } catch (firstErr) {
            const sysProxy = String(runtimeConfig.systemProxy || '').trim();
            if (!runtimeConfig.proxy && sysProxy && !useSystemProxyFallback) {
                useSystemProxyFallback = true;
                try {
                    ytInstance = await createYoutubeInstance(sysProxy);
                    return ytInstance;
                } catch {
                    useSystemProxyFallback = false;
                }
            }
            throw firstErr;
        }
    })();
    try {
        return await ytInitPromise;
    } finally {
        ytInitPromise = null;
    }
}

function resetYoutube() {
    ytInstance = null;
    ytInitPromise = null;
    useSystemProxyFallback = false;
    streamUrlCache.clear();
}

function sendJson(res, status, payload) {
    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': String(body.length),
        'Cache-Control': 'no-store',
    });
    res.end(body);
}

async function readJsonBody(req) {
    const chunks = [];
    let total = 0;
    for await (const ch of req) {
        total += ch.length;
        if (total > 1024 * 1024) break;
        chunks.push(ch);
    }
    if (!chunks.length) return {};
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return {}; }
}

function pickBestThumb(thumbs) {
    if (!Array.isArray(thumbs) || !thumbs.length) return '';
    const last = thumbs[thumbs.length - 1];
    return String((last && last.url) || (thumbs[0] && thumbs[0].url) || '').trim();
}

function normalizeMusicItem(it) {
    if (!it || typeof it !== 'object') return null;
    const id = String(it.id || it.video_id || '').trim();
    const title = String((it.title && (it.title.text || it.title)) || it.name || '').trim();
    if (!id || !title) return null;
    const artistsArr = Array.isArray(it.artists) ? it.artists : (Array.isArray(it.authors) ? it.authors : []);
    const singer = artistsArr.map((a) => String((a && a.name) || '')).filter(Boolean).join(' / ')
        || String((it.author && it.author.name) || '').trim()
        || 'YouTube Music';
    const album = String((it.album && it.album.name) || '').trim();
    const dur = Number((it.duration && it.duration.seconds) ?? it.duration_seconds ?? 0) || 0;
    const cover = pickBestThumb(it.thumbnail && (it.thumbnail.contents || it.thumbnail))
        || pickBestThumb(it.thumbnails)
        || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
    return {
        source: 'ytmusic',
        id,
        song: title,
        singer,
        title,
        artist: singer,
        album,
        cover,
        interval: Math.round(dur),
    };
}

function normalizeQualityTier(raw) {
    const s = String(raw || 'high').trim().toLowerCase();
    if (s === 'standard' || s === '128' || s === '128k' || s === 'low' || s === 'efficiency') return 'standard';
    if (s === 'lossless' || s === 'flac' || s === 'hires' || s === 'best') return 'lossless';
    return 'high';
}

function pickAudioFormat(info, tier) {
    if (!info) return null;
    const formats = Array.isArray(info?.streaming_data?.adaptive_formats)
        ? info.streaming_data.adaptive_formats.filter((f) => f && f.has_audio && !f.has_video)
        : [];
    if (formats.length) {
        const sorted = formats.slice().sort((a, b) => (Number(a.bitrate) || 0) - (Number(b.bitrate) || 0));
        if (tier === 'standard') {
            const mid = sorted.find((f) => (Number(f.bitrate) || 0) >= 96000 && (Number(f.bitrate) || 0) <= 165000);
            return mid || sorted[0];
        }
        return sorted[sorted.length - 1];
    }
    return info.chooseFormat({ type: 'audio', quality: tier === 'standard' ? 'bestefficiency' : 'best' });
}

async function resolveAudioStream(videoId, rawQuality = 'high') {
    const tier = normalizeQualityTier(rawQuality);
    const cacheKey = `${videoId}:${tier}`;
    const hit = streamUrlCache.get(cacheKey);
    if (hit && Date.now() - hit.at < 15 * 60 * 1000) return hit;
    const yt = await getYoutube();
    let format = null;
    try {
        const info = await yt.music.getInfo(videoId);
        format = pickAudioFormat(info, tier);
    } catch { /* 回退标准 getBasicInfo/getInfo */ }
    if (!format) {
        const info2 = await yt.getInfo(videoId);
        format = pickAudioFormat(info2, tier);
    }
    if (!format) throw new Error('未找到可用音频流');
    const url = await format.decipher(yt.session.player);
    if (!url) throw new Error('音频流解密失败');
    const mime = String(format.mime_type || 'audio/mp4').split(';')[0].trim() || 'audio/mp4';
    const kbps = Number(format.bitrate) ? `${Math.round(Number(format.bitrate) / 1000)}kbps` : tier;
    const rec = { url, mime, quality: kbps, at: Date.now() };
    streamUrlCache.set(cacheKey, rec);
    return rec;
}

const server = http.createServer(async (req, res) => {
    const u = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
    const p = u.pathname;

    try {
        if (p === '/' || p === '/health') {
            return sendJson(res, 200, {
                ok: true,
                platform: 'ytmusic',
                loggedIn: Boolean(runtimeConfig.cookie),
                hasProxy: Boolean(runtimeConfig.proxy),
            });
        }

        if (p === '/auth/config' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if ('cookie' in body) runtimeConfig.cookie = String(body.cookie || '').trim();
            if ('proxy' in body) runtimeConfig.proxy = String(body.proxy || '').trim();
            if ('lang' in body && body.lang) runtimeConfig.lang = String(body.lang).trim();
            if ('location' in body && body.location) runtimeConfig.location = String(body.location).trim();
            resetYoutube();
            return sendJson(res, 200, { ok: true, loggedIn: Boolean(runtimeConfig.cookie) });
        }

        if (p === '/auth/logout' && req.method === 'POST') {
            runtimeConfig.cookie = '';
            resetYoutube();
            return sendJson(res, 200, { ok: true });
        }

        if (p === '/search') {
            const q = (u.searchParams.get('q') || '').trim();
            const limit = Math.max(1, Math.min(40, Number(u.searchParams.get('limit') || 25) || 25));
            if (!q) return sendJson(res, 200, { ok: true, list: [], hasMore: false });
            const yt = await getYoutube();
            const out = [];
            try {
                const mr = await withTimeout(
                    yt.music.search(q, { type: 'song' }),
                    11000,
                    'YouTube Music 搜索超时，请检查网络或代理设置'
                );
                const shelves = (mr && mr.contents) || [];
                for (const shelf of shelves) {
                    const items = (shelf && shelf.contents) || [];
                    for (const it of items) {
                        const norm = normalizeMusicItem(it);
                        if (norm) out.push(norm);
                        if (out.length >= limit) break;
                    }
                    if (out.length >= limit) break;
                }
            } catch { /* music.search 失败时回退通用视频搜索 */ }
            if (!out.length) {
                const sr = await withTimeout(
                    yt.search(q, { type: 'video' }),
                    11000,
                    'YouTube Music 搜索超时，请检查网络或代理设置'
                );
                for (const v of (sr && sr.videos) || []) {
                    const norm = normalizeMusicItem(v);
                    if (norm) out.push(norm);
                    if (out.length >= limit) break;
                }
            }
            return sendJson(res, 200, { ok: true, list: out, hasMore: false });
        }

        if (p === '/resolve') {
            const id = (u.searchParams.get('id') || '').trim();
            const quality = normalizeQualityTier(u.searchParams.get('quality') || 'high');
            if (!id) return sendJson(res, 400, { ok: false, err: '缺少 videoId' });
            const rec = await resolveAudioStream(id, quality);
            return sendJson(res, 200, {
                ok: true,
                url: `/api/sources/ytmusic/stream?id=${encodeURIComponent(id)}&quality=${encodeURIComponent(quality)}`,
                directUrl: rec.url,
                mime: rec.mime,
                quality: rec.quality || quality,
            });
        }

        if (p === '/stream') {
            const id = (u.searchParams.get('id') || '').trim();
            const quality = normalizeQualityTier(u.searchParams.get('quality') || 'high');
            if (!id) { res.writeHead(400); res.end('missing id'); return; }
            const rec = await resolveAudioStream(id, quality);
            const fetcher = buildCustomFetch() || fetch;
            const fwdHeaders = {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            };
            if (req.headers.range) fwdHeaders.Range = req.headers.range;
            const upstream = await fetcher(rec.url, { headers: fwdHeaders });
            const respHeaders = {
                'Content-Type': upstream.headers.get('content-type') || rec.mime || 'audio/mp4',
                'Accept-Ranges': 'bytes',
                'Cache-Control': 'no-cache',
            };
            const cl = upstream.headers.get('content-length');
            const cr = upstream.headers.get('content-range');
            if (cl) respHeaders['Content-Length'] = cl;
            if (cr) respHeaders['Content-Range'] = cr;
            res.writeHead(upstream.status, respHeaders);
            if (!upstream.body) { res.end(); return; }
            const reader = upstream.body.getReader();
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (!res.writableEnded) res.write(Buffer.from(value));
            }
            if (!res.writableEnded) res.end();
            return;
        }

        if (p === '/lyric') {
            const id = (u.searchParams.get('id') || '').trim();
            if (!id) return sendJson(res, 400, { ok: false, lrc: '' });
            const yt = await getYoutube();
            const lyr = await yt.music.getLyrics(id);
            const text = String((lyr && lyr.description && lyr.description.text) || '').trim();
            return sendJson(res, 200, { ok: Boolean(text), lrc: text });
        }

        if (p === '/playlists') {
            const yt = await getYoutube();
            const out = [];
            try {
                const feed = await yt.music.getHomeFeed();
                const sections = (feed && feed.sections) || [];
                for (const sec of sections) {
                    const items = (sec && sec.contents) || [];
                    for (const it of items) {
                        const pid = String(it.id || it.playlist_id || '').trim();
                        const title = String((it.title && (it.title.text || it.title)) || '').trim();
                        if (!pid || !title) continue;
                        if (pid.length === 11 && !pid.startsWith('PL') && !pid.startsWith('RD') && !pid.startsWith('VL')) continue;
                        out.push({
                            source: 'ytmusic',
                            id: pid.replace(/^VL/, ''),
                            title,
                            cover: pickBestThumb(it.thumbnail && (it.thumbnail.contents || it.thumbnail)) || pickBestThumb(it.thumbnails),
                            creator: String((it.subtitle && it.subtitle.text) || 'YouTube Music').trim(),
                            trackCount: 0,
                            playCount: 0,
                        });
                        if (out.length >= 24) break;
                    }
                    if (out.length >= 24) break;
                }
            } catch { /* 无登录或网络受限时返回空列表 */ }
            return sendJson(res, 200, { ok: true, list: out });
        }

        if (p === '/playlist/tracks') {
            const id = (u.searchParams.get('id') || '').trim();
            if (!id) return sendJson(res, 400, { ok: false, list: [] });
            const yt = await getYoutube();
            const pl = await yt.music.getPlaylist(id);
            const items = (pl && (pl.items || pl.contents)) || [];
            return sendJson(res, 200, { ok: true, list: items.map(normalizeMusicItem).filter(Boolean) });
        }

        return sendJson(res, 404, { ok: false, err: 'not found' });
    } catch (e) {
        return sendJson(res, 500, { ok: false, err: (e && e.message) || String(e) });
    }
});

server.listen(PORT, HOST, () => {
    console.log(`[ytmusic-server] listening on http://${HOST}:${PORT}`);
});
