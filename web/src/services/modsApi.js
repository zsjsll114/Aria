/* ============================================================
 * services/modsApi.js — 零服务器模组市场与本地模组管理 HTTP 客户端
 *
 * 与后端 mods_manager.py (/api/mods/*) 对接：
 *  · 拉取本地已装/内置模组清单与激活载荷
 *  · 拉取零服务器 GitHub Pages / jsDelivr 多镜像目录
 *  · 启停模组、保存模组参数、本地拖入/远程 GitHub 安装、卸载与一键安全重置
 * ============================================================ */
import { logCatch } from './log.js';

const TAG = 'modsApi';

/**
 * @typedef {Object} ModSchemaField
 * @property {string} key
 * @property {string} label
 * @property {'range'|'toggle'|'select'|'color'} type
 * @property {any} [default]
 * @property {number} [min]
 * @property {number} [max]
 * @property {number} [step]
 * @property {string} [unit]
 * @property {Array<{ value: string, label: string }>} [options]
 */

/**
 * @typedef {Object} ModSummary
 * @property {string} id
 * @property {string} name
 * @property {string} version
 * @property {string} author
 * @property {string} description
 * @property {'appearance'|'visualizer'|'recipe'|'bundle'|string} kind
 * @property {string} tier
 * @property {string[]} tags
 * @property {string} [homepage]
 * @property {string} [preview]
 * @property {string} [previewGradient]
 * @property {'bundled'|'installed'} [sourceScope]
 * @property {boolean} [removable]
 * @property {boolean} [enabled]
 * @property {boolean} [installed]
 * @property {boolean} [bundled]
 * @property {string} [downloadUrl]
 * @property {string[]} [mirrors]
 * @property {string} [sha256]
 * @property {number} [stars]
 * @property {string[]} [permissions]
 * @property {string[]} [cssErrors]
 * @property {Record<string, any>} [settings]
 * @property {{ modeId: string, title: string, desc?: string, settingsSchema?: ModSchemaField[] } | null} [visualizer]
 */

/**
 * @typedef {Object} ActiveModBundle
 * @property {boolean} ok
 * @property {boolean} [safeMode]
 * @property {Array<{ id: string, name: string, tokens: Record<string, string>, window: Record<string, any>, css: string }>} appearanceMods
 * @property {Array<{ id: string, name: string, author: string, modeId: string, title: string, desc: string, previewGradient: string, entryHtml: string, settingsSchema: ModSchemaField[], settings: Record<string, any> }>} visualizers
 * @property {Array<{ id: string, name: string, author: string, modeId: string, builtinMode: string, title: string, desc: string, enabled: boolean }>} [builtinVisualizers]
 * @property {Array<{ id: string, name: string, rawThemeMod: Record<string, any> }>} recipes
 */

/**
 * @param {string} url
 * @param {{ method?: string, body?: unknown, timeoutMs?: number }} [opts]
 * @returns {Promise<Record<string, any>>}
 */
async function apiJson(url, opts = {}) {
    if (typeof fetch !== 'function') return { ok: false, err: '当前环境不支持网络请求' };
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), opts.timeoutMs || 16000);
    try {
        /** @type {RequestInit} */
        const init = {
            method: opts.method || 'GET',
            signal: ctl.signal,
        };
        if (opts.body !== undefined) {
            init.headers = { 'Content-Type': 'application/json' };
            init.body = JSON.stringify(opts.body);
        }
        const res = await fetch(url, init);
        const data = await res.json().catch(() => null);
        if (data && typeof data === 'object') return /** @type {Record<string, any>} */ (data);
        return { ok: false, err: `HTTP ${res.status}` };
    } catch (e) {
        logCatch(TAG, e);
        return { ok: false, err: '本地模组服务请求失败或超时' };
    } finally {
        clearTimeout(timer);
    }
}

/** @param {ActiveModBundle | null} [bundle] */
function emitModsChanged(bundle = null) {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        try {
            window.dispatchEvent(new CustomEvent('aria-mods-changed', { detail: { bundle } }));
        } catch (e) { logCatch(TAG, e); }
    }
}

/** @returns {Promise<{ ok: boolean, safeMode: boolean, mods: ModSummary[], err?: string }>} */
export async function fetchModList() {
    const r = await apiJson('/api/mods/list');
    return {
        ok: Boolean(r.ok),
        safeMode: Boolean(r.safeMode),
        mods: Array.isArray(r.mods) ? /** @type {ModSummary[]} */ (r.mods) : [],
        err: String(r.err || ''),
    };
}

/** @returns {Promise<ActiveModBundle>} */
export async function fetchActiveModBundle() {
    const r = await apiJson('/api/mods/active-bundle');
    return {
        ok: Boolean(r.ok),
        safeMode: Boolean(r.safeMode),
        appearanceMods: Array.isArray(r.appearanceMods) ? r.appearanceMods : [],
        visualizers: Array.isArray(r.visualizers) ? r.visualizers : [],
        builtinVisualizers: Array.isArray(r.builtinVisualizers) ? r.builtinVisualizers : [],
        recipes: Array.isArray(r.recipes) ? r.recipes : [],
    };
}

/** @param {boolean} [force] */
export async function fetchModCatalog(force = false) {
    const qs = force ? '?refresh=1' : '';
    const r = await apiJson(`/api/mods/catalog${qs}`, { timeoutMs: 18000 });
    return {
        ok: Boolean(r.ok),
        mods: Array.isArray(r.mods) ? /** @type {ModSummary[]} */ (r.mods) : [],
        awesome: Array.isArray(r.awesome) ? r.awesome : [],
        registries: Array.isArray(r.registries) ? r.registries : [],
        err: String(r.err || ''),
    };
}

/** @param {string} id @param {boolean} enabled */
export async function toggleModEnabled(id, enabled) {
    const r = await apiJson('/api/mods/toggle', {
        method: 'POST',
        body: { id, enabled: Boolean(enabled) },
    });
    if (r.ok) emitModsChanged(r.bundle || null);
    return r;
}

/** @param {string} id @param {Record<string, any>} settings */
export async function saveModSettings(id, settings) {
    const r = await apiJson('/api/mods/settings', {
        method: 'POST',
        body: { id, settings },
    });
    if (r.ok) emitModsChanged(r.bundle || null);
    return r;
}

/**
 * 将本地 File 编码为 Base64 并安装到用户模组目录（支持 .aria-mod.zip / .zip / .aria-theme.json）。
 * @param {string} fileName
 * @param {ArrayBuffer | Uint8Array} buffer
 */
export async function installLocalModBytes(fileName, buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    const contentBase64 = typeof btoa === 'function' ? btoa(bin) : '';
    const r = await apiJson('/api/mods/install-local', {
        method: 'POST',
        body: { fileName, contentBase64 },
        timeoutMs: 25000,
    });
    if (r.ok) emitModsChanged(null);
    return r;
}

/** @param {{ url: string, mirrors?: string[], sha256?: string }} spec */
export async function installRemoteModUrl(spec) {
    const r = await apiJson('/api/mods/install-remote', {
        method: 'POST',
        body: {
            url: spec.url,
            mirrors: Array.isArray(spec.mirrors) ? spec.mirrors : [],
            sha256: spec.sha256 || '',
        },
        timeoutMs: 30000,
    });
    if (r.ok) emitModsChanged(null);
    return r;
}

/** @param {string} id */
export async function uninstallModById(id) {
    const r = await apiJson('/api/mods/uninstall', {
        method: 'POST',
        body: { id },
    });
    if (r.ok) emitModsChanged(r.bundle || null);
    return r;
}

export async function safeResetAllMods() {
    const r = await apiJson('/api/mods/safe-reset', { method: 'POST', body: {} });
    if (r.ok) emitModsChanged(r.bundle || null);
    return r;
}

export async function fetchModRegistries() {
    const r = await apiJson('/api/mods/registries');
    return {
        ok: Boolean(r.ok),
        registries: Array.isArray(r.registries) ? r.registries : [],
    };
}

/** @param {'add'|'remove'|'toggle'} action @param {Record<string, any>} payload */
export async function updateModRegistry(action, payload) {
    return apiJson('/api/mods/registries', {
        method: 'POST',
        body: { action, ...payload },
    });
}
