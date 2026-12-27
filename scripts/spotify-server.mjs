#!/usr/bin/env node
/**
 * scripts/spotify-server.mjs — Spotify 本地按需 HTTP 适配服务（端口 3206，仅绑 127.0.0.1）
 * 底层依赖官方 GitHub 仓库 spotify/spotify-web-api-ts-sdk（位于 _eval/spotify-api）。
 *
 * 支持两种鉴权方式：
 *  1) 官方应用凭证（clientId + clientSecret 或 OAuth accessToken）
 *  2) 网页端 sp_dc Cookie（换取访问令牌 + 获取 color-lyrics 同步歌词）
 * 音频说明：Spotify 全曲音频流受 DRM 保护，预览流可直接播放；完整无损/高码率播放需 Premium 配合本机 librespot/Web Playback。
 */
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_DIR = path.resolve(__dirname, '..');
const VENDOR_DIR = path.join(PROJECT_DIR, '_eval', 'spotify-api');
const PORT = Number(process.env.PORT || 3206);
const HOST = process.env.ARIA_VENDOR_HOST && process.env.ARIA_VENDOR_HOST !== 'off'
    ? process.env.ARIA_VENDOR_HOST
    : '127.0.0.1';

const require = createRequire(path.join(VENDOR_DIR, 'package.json'));
const sdkEntry = pathToFileURL(require.resolve('@spotify/web-api-ts-sdk')).href;
const { SpotifyApi } = await import(sdkEntry);

let undiciMod = null;
try {
    const ytReq = createRequire(path.join(PROJECT_DIR, '_eval', 'ytmusic-api', 'package.json'));
    const uEntry = pathToFileURL(ytReq.resolve('undici')).href;
    undiciMod = await import(uEntry);
} catch {
    try {
        const uEntry = pathToFileURL(require.resolve('undici')).href;
        undiciMod = await import(uEntry);
    } catch { /* undici 不可用时退回默认 fetch */ }
}

let cfg = {
    clientId: process.env.SPOTIFY_CLIENT_ID || '',
    clientSecret: process.env.SPOTIFY_CLIENT_SECRET || '',
    accessToken: process.env.SPOTIFY_ACCESS_TOKEN || '',
    spDc: process.env.SPOTIFY_SP_DC || '',
    market: process.env.SPOTIFY_MARKET || 'US',
    proxy: process.env.SPOTIFY_PROXY || '',
    systemProxy: process.env.ARIA_SYSTEM_PROXY || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || '',
};

let useSystemProxyFallback = false;
/** @type {Map<string, any>} */
const proxyAgentCache = new Map();

function activeProxyUrl() {
    const explicit = String(cfg.proxy || '').trim();
    if (explicit) return explicit;
    if (useSystemProxyFallback) return String(cfg.systemProxy || '').trim();
    return '';
}

function getProxyDispatcher(proxyUrl) {
    if (!proxyUrl || !undiciMod || !undiciMod.ProxyAgent) return undefined;
    let agent = proxyAgentCache.get(proxyUrl);
    if (!agent) {
        agent = new undiciMod.ProxyAgent(proxyUrl);
        proxyAgentCache.set(proxyUrl, agent);
    }
    return agent;
}

async function fetchWithProxy(input, init, proxyOverride) {
    const pUrl = proxyOverride !== undefined ? String(proxyOverride || '').trim() : activeProxyUrl();
    if (pUrl && undiciMod && undiciMod.fetch) {
        const dispatcher = getProxyDispatcher(pUrl);
        return undiciMod.fetch(input, { ...(init || {}), dispatcher });
    }
    return fetch(input, init);
}

async function spotifyFetch(input, init) {
    try {
        return await fetchWithProxy(input, init);
    } catch (firstErr) {
        const sysProxy = String(cfg.systemProxy || '').trim();
        if (!cfg.proxy && sysProxy && !useSystemProxyFallback && undiciMod && undiciMod.ProxyAgent) {
            useSystemProxyFallback = true;
            try {
                return await fetchWithProxy(input, init, sysProxy);
            } catch {
                useSystemProxyFallback = false;
            }
        }
        throw firstErr;
    }
}

let cachedToken = { token: '', expiresAt: 0, mode: '' };

async function getBearerToken() {
    const now = Date.now();
    if (cachedToken.token && now < cachedToken.expiresAt - 60000) {
        return cachedToken.token;
    }
    if (cfg.accessToken) {
        cachedToken = { token: cfg.accessToken, expiresAt: now + 30 * 60 * 1000, mode: 'token' };
        return cachedToken.token;
    }
    if (cfg.spDc) {
        const res = await spotifyFetch('https://open.spotify.com/get_access_token?reason=transport&productType=web_player', {
            headers: {
                Cookie: `sp_dc=${cfg.spDc}`,
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            },
        });
        if (res.ok) {
            const j = await res.json();
            if (j && j.accessToken) {
                cachedToken = {
                    token: j.accessToken,
                    expiresAt: Number(j.accessTokenExpirationTimestampMs || (now + 30 * 60 * 1000)),
                    mode: 'sp_dc',
                };
                return cachedToken.token;
            }
        }
    }
    if (cfg.clientId && cfg.clientSecret) {
        const basic = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64');
        const res = await spotifyFetch('https://accounts.spotify.com/api/token', {
            method: 'POST',
            headers: {
                Authorization: `Basic ${basic}`,
                'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: 'grant_type=client_credentials',
        });
        if (res.ok) {
            const j = await res.json();
            if (j && j.access_token) {
                cachedToken = {
                    token: j.access_token,
                    expiresAt: now + (Number(j.expires_in || 3600) * 1000),
                    mode: 'client_credentials',
                };
                return cachedToken.token;
            }
        }
    }
    return '';
}

async function getSdkClient() {
    const sdkOpts = { fetch: (input, init) => spotifyFetch(input, init) };
    if (cfg.clientId && cfg.clientSecret && !cfg.spDc && !cfg.accessToken) {
        return SpotifyApi.withClientCredentials(cfg.clientId, cfg.clientSecret, undefined, sdkOpts);
    }
    const token = await getBearerToken();
    if (!token) return null;
    return SpotifyApi.withAccessToken(cfg.clientId || 'aria-local', {
        access_token: token,
        token_type: 'Bearer',
        expires_in: 3600,
        refresh_token: '',
    }, sdkOpts);
}

function normalizeTrack(t) {
    if (!t || typeof t !== 'object') return null;
    const id = String(t.id || '').trim();
    const title = String(t.name || '').trim();
    if (!id || !title) return null;
    const artists = Array.isArray(t.artists) ? t.artists : [];
    const singer = artists.map((a) => String((a && a.name) || '')).filter(Boolean).join(' / ') || 'Spotify';
    const album = (t.album && t.album.name) || '';
    const imgs = (t.album && Array.isArray(t.album.images)) ? t.album.images : [];
    const cover = String((imgs[0] && imgs[0].url) || '').trim();
    return {
        source: 'spotify',
        id,
        song: title,
        singer,
        title,
        artist: singer,
        album,
        cover,
        interval: Math.round((Number(t.duration_ms || 0) || 0) / 1000),
        previewUrl: String(t.preview_url || '').trim(),
    };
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

function msToLrcTag(ms) {
    const total = Math.max(0, Number(ms) || 0);
    const mins = Math.floor(total / 60000);
    const secs = Math.floor((total % 60000) / 1000);
    const cs = Math.floor((total % 1000) / 10);
    return `[${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}]`;
}

const server = http.createServer(async (req, res) => {
    const u = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
    const p = u.pathname;

    try {
        if (p === '/' || p === '/health') {
            const hasCreds = Boolean(cfg.spDc || cfg.accessToken || (cfg.clientId && cfg.clientSecret));
            return sendJson(res, 200, {
                ok: true,
                platform: 'spotify',
                loggedIn: hasCreds,
                proxyActive: Boolean(activeProxyUrl()),
                mode: cfg.spDc ? 'sp_dc' : (cfg.accessToken ? 'token' : (cfg.clientId ? 'client_credentials' : '')),
            });
        }

        if (p === '/auth/config' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if ('clientId' in body) cfg.clientId = String(body.clientId || '').trim();
            if ('clientSecret' in body) cfg.clientSecret = String(body.clientSecret || '').trim();
            if ('accessToken' in body) cfg.accessToken = String(body.accessToken || '').trim();
            if ('spDc' in body) cfg.spDc = String(body.spDc || '').trim();
            if ('market' in body && body.market) cfg.market = String(body.market).trim().toUpperCase();
            if ('proxy' in body) {
                cfg.proxy = String(body.proxy || '').trim();
                useSystemProxyFallback = false;
            }
            cachedToken = { token: '', expiresAt: 0, mode: '' };
            const tok = await getBearerToken().catch(() => '');
            return sendJson(res, 200, { ok: Boolean(tok), loggedIn: Boolean(tok), err: tok ? '' : '凭证校验失败，请检查网络、代理或配置' });
        }

        if (p === '/auth/logout' && req.method === 'POST') {
            cfg.accessToken = '';
            cfg.spDc = '';
            cachedToken = { token: '', expiresAt: 0, mode: '' };
            return sendJson(res, 200, { ok: true });
        }

        if (p === '/search') {
            const q = (u.searchParams.get('q') || '').trim();
            const page = Math.max(1, Number(u.searchParams.get('page') || 1) || 1);
            const limit = Math.max(1, Math.min(50, Number(u.searchParams.get('limit') || 25) || 25));
            if (!q) return sendJson(res, 200, { ok: true, list: [], hasMore: false });
            const sdk = await getSdkClient();
            if (!sdk) return sendJson(res, 200, { ok: false, list: [], err: '请先在 设置 → 音源 中配置 Spotify 凭证（sp_dc 或 Client ID/Secret）' });
            const offset = (page - 1) * limit;
            const r = await sdk.search(q, ['track'], cfg.market || 'US', limit, offset);
            const items = (r && r.tracks && Array.isArray(r.tracks.items)) ? r.tracks.items : [];
            const list = items.map(normalizeTrack).filter(Boolean);
            return sendJson(res, 200, { ok: true, list, hasMore: Boolean(r && r.tracks && r.tracks.next) });
        }

        if (p === '/resolve') {
            const id = (u.searchParams.get('id') || '').trim();
            if (!id) return sendJson(res, 400, { ok: false, err: '缺少 trackId' });
            const sdk = await getSdkClient();
            if (!sdk) return sendJson(res, 200, { ok: false, err: '请先配置 Spotify 凭证' });
            const track = await sdk.tracks.get(id, cfg.market || 'US');
            if (track && track.preview_url) {
                return sendJson(res, 200, {
                    ok: true,
                    url: track.preview_url,
                    quality: 'preview',
                    isPreview: true,
                });
            }
            return sendJson(res, 200, {
                ok: false,
                drmRequired: true,
                err: 'Spotify 全曲音频受 DRM 保护，当前曲目无 30s 试听片段（完整播放需 Premium 配合 librespot）',
            });
        }

        if (p === '/lyric') {
            const id = (u.searchParams.get('id') || '').trim();
            if (!id) return sendJson(res, 400, { ok: false, lrc: '' });
            const token = await getBearerToken();
            if (!token) return sendJson(res, 200, { ok: false, lrc: '' });
            const resp = await spotifyFetch(`https://spclient.wg.spotify.com/color-lyrics/v2/track/${encodeURIComponent(id)}?format=json&market=from_token`, {
                headers: {
                    Authorization: `Bearer ${token}`,
                    'app-platform': 'WebPlayer',
                },
            });
            if (!resp.ok) return sendJson(res, 200, { ok: false, lrc: '' });
            const data = await resp.json();
            const lines = (data && data.lyrics && Array.isArray(data.lyrics.lines)) ? data.lyrics.lines : [];
            const lrc = lines
                .map((ln) => `${msToLrcTag(ln.startTimeMs)}${String(ln.words || '').trim()}`)
                .filter((s) => !s.endsWith(']'))
                .join('\n');
            return sendJson(res, 200, { ok: Boolean(lrc), lrc });
        }

        if (p === '/playlists') {
            const sdk = await getSdkClient();
            if (!sdk) return sendJson(res, 200, { ok: false, list: [], err: '请先配置 Spotify 凭证' });
            const out = [];
            try {
                const mine = await sdk.currentUser.playlists.playlists(30, 0);
                for (const pl of (mine && mine.items) || []) {
                    out.push({
                        source: 'spotify',
                        id: pl.id,
                        title: pl.name,
                        cover: (pl.images && pl.images[0] && pl.images[0].url) || '',
                        creator: (pl.owner && pl.owner.display_name) || 'Spotify',
                        trackCount: (pl.tracks && pl.tracks.total) || 0,
                        playCount: 0,
                    });
                }
            } catch { /* 非用户态令牌时走精选歌单 */ }
            if (!out.length) {
                const feat = await sdk.browse.getFeaturedPlaylists(cfg.market || 'US', undefined, undefined, 24, 0);
                for (const pl of (feat && feat.playlists && feat.playlists.items) || []) {
                    out.push({
                        source: 'spotify',
                        id: pl.id,
                        title: pl.name,
                        cover: (pl.images && pl.images[0] && pl.images[0].url) || '',
                        creator: (pl.owner && pl.owner.display_name) || 'Spotify',
                        trackCount: (pl.tracks && pl.tracks.total) || 0,
                        playCount: 0,
                    });
                }
            }
            return sendJson(res, 200, { ok: true, list: out });
        }

        if (p === '/playlist/tracks') {
            const id = (u.searchParams.get('id') || '').trim();
            if (!id) return sendJson(res, 400, { ok: false, list: [] });
            const sdk = await getSdkClient();
            if (!sdk) return sendJson(res, 200, { ok: false, list: [] });
            const items = await sdk.playlists.getPlaylistItems(id, cfg.market || 'US', undefined, 50, 0);
            const list = ((items && items.items) || [])
                .map((row) => normalizeTrack(row && row.track))
                .filter(Boolean);
            return sendJson(res, 200, { ok: true, list });
        }

        return sendJson(res, 404, { ok: false, err: 'not found' });
    } catch (e) {
        return sendJson(res, 500, { ok: false, err: (e && e.message) || String(e) });
    }
});

server.listen(PORT, HOST, () => {
    console.log(`[spotify-server] listening on http://${HOST}:${PORT}`);
});
