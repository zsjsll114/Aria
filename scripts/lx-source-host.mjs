#!/usr/bin/env node
/**
 * scripts/lx-source-host.mjs — 洛雪自定义音源（globalThis.lx）本地沙箱宿主（端口 3205，仅绑 127.0.0.1）
 *
 * 合规与安全设计：
 *  · Aria 本身不内置、不提供、不审核任何第三方洛雪自定义源脚本，脚本完全由用户自行导入。
 *  · 脚本运行在独立 Node vm 上下文中（不暴露 fs / child_process / process 写能力），
 *    提供标准 globalThis.lx 契约：EVENT_NAMES / request / on / send / utils.crypto / utils.buffer / currentScriptInfo。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = process.env.ARIA_USER_DATA_DIR
    ? path.resolve(process.env.ARIA_USER_DATA_DIR)
    : path.join(PROJECT_DIR, 'cache');
const SCRIPTS_DIR = path.join(DATA_DIR, 'lx_sources');
const META_FILE = path.join(SCRIPTS_DIR, '_meta.json');
const PORT = Number(process.env.PORT || 3205);
const HOST = process.env.ARIA_VENDOR_HOST && process.env.ARIA_VENDOR_HOST !== 'off'
    ? process.env.ARIA_VENDOR_HOST
    : '127.0.0.1';

const EVENT_NAMES = Object.freeze({
    request: 'request',
    inited: 'inited',
    updateAlert: 'updateAlert',
});

function ensureDir() {
    fs.mkdirSync(SCRIPTS_DIR, { recursive: true });
}

function readMeta() {
    try {
        const raw = JSON.parse(fs.readFileSync(META_FILE, 'utf8'));
        if (raw && typeof raw === 'object') return raw;
    } catch { /* 尚无元信息 */ }
    return { activeId: '', scripts: [] };
}

function writeMeta(meta) {
    ensureDir();
    fs.writeFileSync(META_FILE, JSON.stringify(meta, null, 2), 'utf8');
}

function parseScriptHeader(code, fallbackName) {
    const pick = (tag) => {
        const m = new RegExp(`@${tag}\\s+([^\\r\\n*]+)`, 'i').exec(code.slice(0, 4000));
        return m ? m[1].trim() : '';
    };
    return {
        name: pick('name') || fallbackName || '未命名音源脚本',
        description: pick('description') || '',
        version: pick('version') || '1.0.0',
        author: pick('author') || '',
        homepage: pick('homepage') || '',
    };
}

let activeRuntime = null;

function createLxRequest() {
    return function lxRequest(url, optionsOrCb, maybeCb) {
        let opts = {};
        let cb = null;
        if (typeof optionsOrCb === 'function') {
            cb = optionsOrCb;
        } else {
            opts = optionsOrCb || {};
            cb = typeof maybeCb === 'function' ? maybeCb : null;
        }
        const ctl = new AbortController();
        const timeoutMs = Math.max(2000, Math.min(25000, Number(opts.timeout || 15000) || 15000));
        const timer = setTimeout(() => ctl.abort(), timeoutMs);

        const fetchInit = {
            method: String(opts.method || 'GET').toUpperCase(),
            headers: { ...(opts.headers || {}) },
            signal: ctl.signal,
        };
        if (opts.body !== undefined && fetchInit.method !== 'GET' && fetchInit.method !== 'HEAD') {
            if (typeof opts.body === 'object' && !(opts.body instanceof Buffer)) {
                fetchInit.body = JSON.stringify(opts.body);
                if (!fetchInit.headers['Content-Type'] && !fetchInit.headers['content-type']) {
                    fetchInit.headers['Content-Type'] = 'application/json';
                }
            } else {
                fetchInit.body = opts.body;
            }
        } else if (opts.form && typeof opts.form === 'object') {
            fetchInit.body = new URLSearchParams(opts.form).toString();
            fetchInit.headers['Content-Type'] = 'application/x-www-form-urlencoded';
        }

        fetch(String(url), fetchInit)
            .then(async (resp) => {
                const rawBuf = Buffer.from(await resp.arrayBuffer());
                const text = rawBuf.toString('utf8');
                let parsed = text;
                try { parsed = JSON.parse(text); } catch { /* 保持文本 */ }
                const headersObj = {};
                resp.headers.forEach((v, k) => { headersObj[k] = v; });
                const respObj = {
                    statusCode: resp.status,
                    statusMessage: resp.statusText,
                    headers: headersObj,
                    raw: rawBuf,
                    body: parsed,
                };
                if (cb) cb(null, respObj, parsed);
            })
            .catch((err) => {
                if (cb) cb(err, null, null);
            })
            .finally(() => clearTimeout(timer));

        return () => ctl.abort();
    };
}

function createLxUtils() {
    return {
        crypto: {
            aesEncrypt(buffer, mode, key, iv) {
                const cipher = crypto.createCipheriv(mode, key, iv);
                return Buffer.concat([cipher.update(buffer), cipher.final()]);
            },
            rsaEncrypt(buffer, key) {
                const padded = Buffer.concat([Buffer.alloc(Math.max(0, 128 - buffer.length)), buffer]);
                return crypto.publicEncrypt({ key, padding: crypto.constants.RSA_NO_PADDING }, padded);
            },
            randomBytes(size) {
                return crypto.randomBytes(size);
            },
            md5(str) {
                return crypto.createHash('md5').update(String(str)).digest('hex');
            },
        },
        buffer: {
            from: (...args) => Buffer.from(...args),
            bufToString: (buf, format) => Buffer.from(buf).toString(format),
        },
        zlib: {
            inflate: (buf) => new Promise((resolve, reject) => zlib.inflate(buf, (e, d) => (e ? reject(e) : resolve(d)))),
            deflate: (buf) => new Promise((resolve, reject) => zlib.deflate(buf, (e, d) => (e ? reject(e) : resolve(d)))),
        },
    };
}

async function loadActiveScript(scriptId) {
    const meta = readMeta();
    const targetId = scriptId || meta.activeId;
    if (!targetId) {
        activeRuntime = null;
        return null;
    }
    const entry = (meta.scripts || []).find((s) => s.id === targetId);
    if (!entry) {
        activeRuntime = null;
        return null;
    }
    const filePath = path.join(SCRIPTS_DIR, entry.file);
    if (!fs.existsSync(filePath)) {
        activeRuntime = null;
        return null;
    }
    const code = fs.readFileSync(filePath, 'utf8');
    let requestHandler = null;
    let initResolve = null;
    const initPromise = new Promise((resolve) => { initResolve = resolve; });
    let initedData = null;

    const lxApi = {
        EVENT_NAMES,
        version: '2.0.0',
        env: 'desktop',
        currentScriptInfo: {
            name: entry.name,
            description: entry.description,
            version: entry.version,
            author: entry.author,
            homepage: entry.homepage,
            rawScript: code,
        },
        request: createLxRequest(),
        utils: createLxUtils(),
        on(eventName, handler) {
            if (eventName === EVENT_NAMES.request && typeof handler === 'function') {
                requestHandler = handler;
            }
        },
        send(eventName, data) {
            if (eventName === EVENT_NAMES.inited) {
                initedData = data || {};
                if (initResolve) initResolve(initedData);
            }
            return Promise.resolve();
        },
    };

    const sandbox = {
        lx: lxApi,
        console: {
            log: (...a) => console.log(`[lx:${entry.name}]`, ...a),
            warn: (...a) => console.warn(`[lx:${entry.name}]`, ...a),
            error: (...a) => console.error(`[lx:${entry.name}]`, ...a),
        },
        Buffer,
        URL,
        URLSearchParams,
        TextEncoder,
        TextDecoder,
        setTimeout,
        clearTimeout,
        atob: globalThis.atob,
        btoa: globalThis.btoa,
    };
    sandbox.globalThis = sandbox;
    sandbox.window = sandbox;

    const ctx = vm.createContext(sandbox);
    const script = new vm.Script(code, { filename: entry.file });
    script.runInContext(ctx, { timeout: 6000 });

    await Promise.race([
        initPromise,
        new Promise((r) => setTimeout(r, 3500)),
    ]);

    activeRuntime = {
        id: entry.id,
        entry,
        inited: Boolean(initedData),
        sources: (initedData && initedData.sources) || {},
        handler: requestHandler,
    };
    return activeRuntime;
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
        if (total > 2 * 1024 * 1024) break;
        chunks.push(ch);
    }
    if (!chunks.length) return {};
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return {}; }
}

await loadActiveScript().catch((e) => console.warn('[lx-host] 初始脚本加载失败:', e && e.message));

const server = http.createServer(async (req, res) => {
    const u = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
    const p = u.pathname;

    try {
        if (p === '/' || p === '/health') {
            const meta = readMeta();
            return sendJson(res, 200, {
                ok: true,
                platform: 'lx',
                loggedIn: Boolean(activeRuntime && activeRuntime.inited),
                activeId: meta.activeId || '',
                activeName: (activeRuntime && activeRuntime.entry && activeRuntime.entry.name) || '',
                scriptCount: (meta.scripts || []).length,
                sources: (activeRuntime && activeRuntime.sources) || {},
                scripts: meta.scripts || [],
            });
        }

        if (p === '/scripts' && req.method === 'GET') {
            const meta = readMeta();
            return sendJson(res, 200, {
                ok: true,
                activeId: meta.activeId || '',
                scripts: meta.scripts || [],
                sources: (activeRuntime && activeRuntime.sources) || {},
            });
        }

        if (p === '/scripts/import' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const code = String(body.code || '');
            const fileName = String(body.fileName || 'custom-source.js').trim();
            if (!code.trim()) return sendJson(res, 400, { ok: false, err: '脚本内容为空' });
            ensureDir();
            const id = `lx_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
            const safeFile = `${id}.js`;
            fs.writeFileSync(path.join(SCRIPTS_DIR, safeFile), code, 'utf8');
            const info = parseScriptHeader(code, fileName.replace(/\.js$/i, ''));
            const meta = readMeta();
            const rec = { id, file: safeFile, ...info, addedAt: Date.now() };
            meta.scripts = [rec, ...(meta.scripts || [])];
            meta.activeId = id;
            writeMeta(meta);
            await loadActiveScript(id);
            return sendJson(res, 200, {
                ok: true,
                script: rec,
                inited: Boolean(activeRuntime && activeRuntime.inited),
                sources: (activeRuntime && activeRuntime.sources) || {},
            });
        }

        if (p === '/scripts/activate' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const id = String(body.id || '').trim();
            const meta = readMeta();
            if (id && !(meta.scripts || []).some((s) => s.id === id)) {
                return sendJson(res, 404, { ok: false, err: '未找到指定脚本' });
            }
            meta.activeId = id;
            writeMeta(meta);
            await loadActiveScript(id);
            return sendJson(res, 200, {
                ok: true,
                activeId: id,
                inited: Boolean(activeRuntime && activeRuntime.inited),
                sources: (activeRuntime && activeRuntime.sources) || {},
            });
        }

        if (p === '/scripts/delete' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const id = String(body.id || '').trim();
            const meta = readMeta();
            const target = (meta.scripts || []).find((s) => s.id === id);
            meta.scripts = (meta.scripts || []).filter((s) => s.id !== id);
            if (target) {
                try { fs.unlinkSync(path.join(SCRIPTS_DIR, target.file)); } catch { /* ignore */ }
            }
            if (meta.activeId === id) {
                meta.activeId = (meta.scripts[0] && meta.scripts[0].id) || '';
            }
            writeMeta(meta);
            await loadActiveScript(meta.activeId);
            return sendJson(res, 200, { ok: true, activeId: meta.activeId });
        }

        if (p === '/resolve') {
            if (!activeRuntime || typeof activeRuntime.handler !== 'function') {
                return sendJson(res, 200, { ok: false, err: '请先在 设置 → 音源 中导入并启用洛雪自定义源脚本' });
            }
            const srcKey = String(u.searchParams.get('src') || u.searchParams.get('source') || 'tx').trim();
            const rawQ = String(u.searchParams.get('quality') || '320k').trim().toLowerCase();
            const quality = (rawQ === 'standard' || rawQ === '128' || rawQ === '128k')
                ? '128k'
                : (rawQ === 'hires' || rawQ === 'flac24bit')
                    ? 'flac24bit'
                    : (rawQ === 'lossless' || rawQ === 'flac')
                        ? 'flac'
                        : '320k';
            const musicInfo = {
                id: u.searchParams.get('id') || '',
                songmid: u.searchParams.get('mid') || u.searchParams.get('id') || '',
                hash: u.searchParams.get('hash') || '',
                name: u.searchParams.get('title') || '',
                singer: u.searchParams.get('artist') || '',
                source: srcKey,
            };
            const url = await activeRuntime.handler({
                source: srcKey,
                action: 'musicUrl',
                info: { type: quality, musicInfo },
            });
            if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
                return sendJson(res, 200, { ok: true, url, quality });
            }
            return sendJson(res, 200, { ok: false, err: '脚本未返回有效播放链接' });
        }

        if (p === '/search') {
            if (!activeRuntime || typeof activeRuntime.handler !== 'function') {
                return sendJson(res, 200, { ok: false, list: [], err: '尚未导入洛雪自定义源脚本' });
            }
            const q = (u.searchParams.get('q') || '').trim();
            const page = Math.max(1, Number(u.searchParams.get('page') || 1) || 1);
            const limit = Math.max(1, Math.min(50, Number(u.searchParams.get('limit') || 30) || 30));
            const supported = Object.entries(activeRuntime.sources || {})
                .find(([, cfg]) => Array.isArray(cfg && cfg.actions) && cfg.actions.includes('search'));
            if (!supported) {
                return sendJson(res, 200, {
                    ok: false,
                    list: [],
                    err: '当前导入的洛雪脚本仅支持解析播放链接（musicUrl），不支持独立搜索',
                });
            }
            const [srcKey] = supported;
            const resData = await activeRuntime.handler({
                source: srcKey,
                action: 'search',
                info: { keyword: q, page, limit },
            });
            const rawList = Array.isArray(resData && resData.list) ? resData.list : [];
            const list = rawList.map((it) => ({
                source: 'lx',
                lxSource: srcKey,
                id: String(it.id ?? it.songmid ?? it.hash ?? ''),
                mid: String(it.songmid ?? ''),
                hash: String(it.hash ?? ''),
                song: String(it.name ?? it.title ?? ''),
                singer: String(it.singer ?? it.artist ?? ''),
                title: String(it.name ?? it.title ?? ''),
                artist: String(it.singer ?? it.artist ?? ''),
                album: String(it.album ?? it.albumName ?? ''),
                cover: String(it.img ?? it.cover ?? ''),
                interval: Number(it.interval || 0) || 0,
            })).filter((it) => it.id && it.song);
            return sendJson(res, 200, { ok: true, list, hasMore: false });
        }

        return sendJson(res, 404, { ok: false, err: 'not found' });
    } catch (e) {
        return sendJson(res, 500, { ok: false, err: (e && e.message) || String(e) });
    }
});

server.listen(PORT, HOST, () => {
    console.log(`[lx-source-host] listening on http://${HOST}:${PORT}`);
});
