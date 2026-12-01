#!/usr/bin/env node
/**
 * scripts/bodian-server.mjs — 波点音乐本地按需 HTTP 适配服务（端口 3202，仅绑 127.0.0.1）
 * 底层依赖 GitHub 稳定仓库 Mintcolour/bodian-music-api（位于 _eval/bodian-music-api）。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_DIR = path.resolve(__dirname, '..');
const VENDOR_ENTRY = path.join(PROJECT_DIR, '_eval', 'bodian-music-api', 'index.cjs');
const DATA_DIR = process.env.ARIA_USER_DATA_DIR
    ? path.resolve(process.env.ARIA_USER_DATA_DIR)
    : path.join(PROJECT_DIR, 'cache');
const SESSION_FILE = path.join(DATA_DIR, 'bodian_session.json');
const PORT = Number(process.env.PORT || 3202);
const HOST = process.env.ARIA_VENDOR_HOST && process.env.ARIA_VENDOR_HOST !== 'off'
    ? process.env.ARIA_VENDOR_HOST
    : '127.0.0.1';

const require = createRequire(import.meta.url);
const { createBodianApi } = require(VENDOR_ENTRY);

function loadStateFile() {
    try {
        const raw = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
        if (raw && typeof raw === 'object') return raw;
    } catch { /* 首次运行尚无会话文件 */ }
    return {};
}

function saveStateFile(obj) {
    try {
        fs.mkdirSync(path.dirname(SESSION_FILE), { recursive: true });
        fs.writeFileSync(SESSION_FILE, JSON.stringify(obj, null, 2), 'utf8');
    } catch (e) {
        console.warn('[bodian] 保存会话失败:', e && e.message);
    }
}

const persisted = loadStateFile();
const deviceId = typeof persisted.deviceId === 'string' && persisted.deviceId.length >= 16
    ? persisted.deviceId
    : crypto.randomBytes(16).toString('hex');
let currentSession = persisted.session || null;
let sessionRevision = 1;
if (!persisted.deviceId) {
    saveStateFile({ deviceId, session: currentSession });
}

const sessionStore = {
    get revision() { return sessionRevision; },
    get() { return currentSession; },
    set(next) {
        currentSession = next || null;
        sessionRevision += 1;
        saveStateFile({ deviceId, session: currentSession });
    },
    clear() {
        currentSession = null;
        sessionRevision += 1;
        saveStateFile({ deviceId, session: null });
    },
};

const api = createBodianApi({ deviceId, sessions: sessionStore });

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
    try {
        return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
        return {};
    }
}

function normalizeTrack(item) {
    if (!item || typeof item !== 'object') return null;
    const id = String(item.id ?? item.musicId ?? item.rid ?? '').trim();
    const song = String(item.name ?? item.songName ?? item.title ?? '').trim();
    if (!id || !song) return null;
    const singer = String(item.artist ?? item.artistName ?? item.singer ?? '').trim() || '未知歌手';
    const cover = String(item.pic ?? item.cover ?? item.img ?? item.albumPic ?? '').trim().replace(/^http:\/\//, 'https://');
    const album = String(item.album ?? item.albumName ?? '').trim();
    const dur = Number(item.duration ?? item.interval ?? 0) || 0;
    return {
        source: 'bodian',
        id,
        song,
        singer,
        title: song,
        artist: singer,
        album,
        cover,
        interval: dur > 1000 ? Math.round(dur / 1000) : Math.round(dur),
        freeSign: typeof item.freeSign === 'string' ? item.freeSign : '',
    };
}

function normalizePlaylist(item) {
    if (!item || typeof item !== 'object') return null;
    const id = String(item.id ?? item.playlistId ?? item.pid ?? '').trim();
    const title = String(item.name ?? item.title ?? '').trim();
    if (!id || !title) return null;
    return {
        source: 'bodian',
        id,
        title,
        cover: String(item.pic ?? item.img ?? item.cover ?? '').trim().replace(/^http:\/\//, 'https://'),
        creator: String(item.creator ?? item.uname ?? item.userName ?? '').trim(),
        trackCount: Number(item.total ?? item.musicCount ?? item.songCount ?? 0) || 0,
        playCount: Number(item.playCnt ?? item.listenCnt ?? 0) || 0,
        playlistSource: Number(item.source ?? 4) || 4,
    };
}

const server = http.createServer(async (req, res) => {
    const u = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
    const p = u.pathname;

    try {
        if (p === '/' || p === '/health') {
            const st = await api.request('login_status');
            const user = (st.ok && st.data && st.data.user) || (currentSession && currentSession.user) || null;
            return sendJson(res, 200, {
                ok: true,
                platform: 'bodian',
                loggedIn: Boolean(currentSession && currentSession.token),
                uid: (currentSession && currentSession.uid) || '',
                nickname: (user && user.nickname) || '',
            });
        }

        if (p === '/search') {
            const q = (u.searchParams.get('q') || u.searchParams.get('keyword') || '').trim();
            const page = Math.max(1, Number(u.searchParams.get('page') || 1) || 1);
            const limit = Math.max(1, Math.min(50, Number(u.searchParams.get('limit') || 30) || 30));
            const offset = (page - 1) * limit;
            if (!q) return sendJson(res, 200, { ok: true, list: [], hasMore: false });
            const r = await api.request('search', { query: q, limit, offset });
            if (!r.ok) return sendJson(res, 200, { ok: false, list: [], err: r.error.message, code: r.error.code });
            const rawList = Array.isArray(r.data && r.data.resultList) ? r.data.resultList : [];
            const list = rawList.map(normalizeTrack).filter(Boolean);
            const hasMore = Boolean(r.data && r.data.bodianPagination && r.data.bodianPagination.hasMore);
            return sendJson(res, 200, { ok: true, list, hasMore });
        }

        if (p === '/resolve') {
            const id = (u.searchParams.get('id') || '').trim();
            const rawQ = String(u.searchParams.get('quality') || 'high').trim().toLowerCase();
            const q = (rawQ === 'standard' || rawQ === '128' || rawQ === '128k')
                ? '128'
                : ((rawQ === 'lossless' || rawQ === 'flac' || rawQ === 'hires') ? 'lossless' : 'high');
            const freeSign = u.searchParams.get('freeSign') || '';
            if (!id) return sendJson(res, 400, { ok: false, err: '缺少歌曲 ID' });
            const r = await api.request('audio', { id, quality: q, freeSign });
            if (!r.ok) return sendJson(res, 200, { ok: false, err: r.error.message, code: r.error.code });
            return sendJson(res, 200, {
                ok: true,
                url: r.data.url || '',
                quality: r.data.quality || q,
                isPreview: Boolean(r.data.preview),
                preview: r.data.preview || null,
            });
        }

        if (p === '/lyric') {
            const id = (u.searchParams.get('id') || '').trim();
            if (!id) return sendJson(res, 400, { ok: false, err: '缺少歌曲 ID' });
            const r = await api.request('lyrics', { id });
            if (!r.ok) return sendJson(res, 200, { ok: false, lrc: '', err: r.error.message });
            return sendJson(res, 200, {
                ok: true,
                lrc: (r.data && r.data.mainText) || '',
                wordLrc: (r.data && r.data.wordByWordText) || '',
            });
        }

        if (p === '/playlists') {
            const out = [];
            if (currentSession && currentSession.token) {
                const up = await api.request('user_playlists', { limit: 50, offset: 0 });
                if (up.ok && up.data) {
                    const created = (up.data.created && up.data.created.playLists) || [];
                    const collected = (up.data.collected && up.data.collected.playLists) || [];
                    for (const pl of [...created, ...collected]) {
                        const n = normalizePlaylist(pl);
                        if (n) out.push(n);
                    }
                }
            }
            if (!out.length) {
                const rec = await api.request('recommendations');
                const arr = (rec.ok && Array.isArray(rec.data))
                    ? rec.data
                    : ((rec.ok && rec.data && Array.isArray(rec.data.playLists)) ? rec.data.playLists : []);
                for (const pl of arr) {
                    const n = normalizePlaylist(pl);
                    if (n) out.push(n);
                }
            }
            return sendJson(res, 200, { ok: true, list: out });
        }

        if (p === '/playlist/tracks') {
            const id = (u.searchParams.get('id') || '').trim();
            const src = Number(u.searchParams.get('source') || 4) || 4;
            if (!id) return sendJson(res, 400, { ok: false, list: [], err: '缺少歌单 ID' });
            const r = await api.request('playlist_tracks', { id, source: src, limit: 100, offset: 0 });
            if (!r.ok) return sendJson(res, 200, { ok: false, list: [], err: r.error.message });
            const rawList = Array.isArray(r.data && r.data.list) ? r.data.list : [];
            return sendJson(res, 200, { ok: true, list: rawList.map(normalizeTrack).filter(Boolean) });
        }

        if (p === '/auth/qr' && req.method === 'POST') {
            const keyRes = await api.request('login_qr_key');
            if (!keyRes.ok || !keyRes.data || !keyRes.data.key) {
                return sendJson(res, 200, { ok: false, err: (keyRes.error && keyRes.error.message) || '获取二维码 key 失败' });
            }
            const imgRes = await api.request('login_qr_create', { key: keyRes.data.key });
            if (!imgRes.ok || !imgRes.data || !imgRes.data.imageUrl) {
                return sendJson(res, 200, { ok: false, err: (imgRes.error && imgRes.error.message) || '生成二维码失败' });
            }
            return sendJson(res, 200, { ok: true, key: keyRes.data.key, qrImg: imgRes.data.imageUrl });
        }

        if (p === '/auth/qr/check' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const key = String(body.key || '').trim();
            if (!key) return sendJson(res, 400, { ok: false, err: '缺少 key' });
            const r = await api.request('login_qr_check', { key });
            if (!r.ok) return sendJson(res, 200, { ok: false, status: 'error', err: r.error.message });
            const status = (r.data && r.data.status) || 'waiting';
            const loggedIn = status === 'confirmed' || Boolean(currentSession && currentSession.token);
            return sendJson(res, 200, {
                ok: true,
                status,
                loggedIn,
                uid: (currentSession && currentSession.uid) || '',
                nickname: (currentSession && currentSession.user && currentSession.user.nickname) || '',
            });
        }

        if (p === '/auth/logout' && req.method === 'POST') {
            await api.request('logout');
            sessionStore.clear();
            return sendJson(res, 200, { ok: true });
        }

        return sendJson(res, 404, { ok: false, err: 'not found' });
    } catch (e) {
        return sendJson(res, 500, { ok: false, err: (e && e.message) || String(e) });
    }
});

server.listen(PORT, HOST, () => {
    console.log(`[bodian-server] listening on http://${HOST}:${PORT}`);
});
