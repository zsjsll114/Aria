/* ============================================================
 * core/modRuntime.js — L2 / L2+ 全站外观、布局重塑与交互增强模组运行时
 *
 * 职责：
 *  1. 客户端二次 CSS 静态安全校验（与后端 mods_manager.py 双重防线）；
 *  2. 按顺序挂载/卸载 <style data-aria-mod="..."> 样式表；
 *  3. 落地模组声明的 --aria-* 令牌、窗口/标题栏参数、L2+ 布局属性（导轨/底栏/舞台/密度）
 *     与用户实时可调参数（data-aria-mod-cfg-*）；
 *  4. 为 L2+ 模组提供受管脚本上下文（水波纹、动态封面取色、SVG 光学滤镜、布局增强），
 *     自动追踪全部事件监听、定时器、动态样式与注入 DOM，停用或切回「原生外观」时 100% 零残留卸载。
 * ============================================================ */
import { logCatch } from '../services/log.js';

const TAG = 'modRuntime';
const TOKEN_KEY_RE = /^--aria-[a-z0-9-]+$/;
const SAFE_ATTR_RE = /^[a-z0-9_-]{1,40}$/i;
const MAX_CSS_CHARS = 512 * 1024;
const MAX_SCRIPT_CHARS = 256 * 1024;
const SPLASH_THEME_STORAGE_KEY = 'aria_mod_splash_v1';
/** @type {Map<string, Uint8ClampedArray>} */
const _coverSampleCache = new Map();

let _splashSyncTimer = 0;

/**
 * 同步启动屏主题快照到后端 cache/splash_theme.json，供 Tauri 原生启动屏 (tauri://localhost) 读取，
 * 解决 tauri://localhost 与 http://localhost:8001 不同源导致 localStorage 读不到外观模组主题的问题。
 * @param {Record<string, any>|null} payload
 */
function syncSplashThemeToServer(payload) {
    if (typeof fetch !== 'function' || typeof window === 'undefined') return;
    if (_splashSyncTimer) clearTimeout(_splashSyncTimer);
    _splashSyncTimer = setTimeout(() => {
        _splashSyncTimer = 0;
        try {
            fetch('/api/mods/splash', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload || { modId: '' }),
                keepalive: true,
            }).catch(() => { /* 启动屏快照落盘属尽力而为，不打断主流程 */ });
        } catch (_e) { /* ignore fetch sync error */ }
    }, 120);
}

/**
 * 持久化启动屏主题快照，供 index.html / splash.html 在首字节解析阶段同步着色。
 * @param {Record<string, any>|null} snap
 */
export function persistSplashThemeSnapshot(snap) {
    try {
        if (typeof localStorage === 'undefined') return;
        if (!snap || !snap.modId) {
            localStorage.removeItem(SPLASH_THEME_STORAGE_KEY);
            syncSplashThemeToServer(null);
            return;
        }
        const safe = {
            modId: String(snap.modId || '').slice(0, 64),
            mode: snap.mode === 'light' ? 'light' : 'dark',
            bg: String(snap.bg || '').slice(0, 260),
            fg: String(snap.fg || '').slice(0, 80),
            muted: String(snap.muted || '').slice(0, 80),
            accent: String(snap.accent || '').slice(0, 80),
            glow: String(snap.glow || '').slice(0, 260),
            border: String(snap.border || '').slice(0, 80),
            surface: String(snap.surface || '').slice(0, 120),
            font: String(snap.font || '').slice(0, 180),
        };
        localStorage.setItem(SPLASH_THEME_STORAGE_KEY, JSON.stringify(safe));
        syncSplashThemeToServer(safe);
    } catch (e) { logCatch(TAG, e); }
}

/** @type {Array<{ pat: RegExp, msg: string }>} */
const FORBIDDEN_CSS_RULES = [
    { pat: /@import\b/i, msg: '禁止使用 @import 引入外部样式表' },
    { pat: /expression\s*\(/i, msg: '禁止使用 expression() 动态求值' },
    { pat: /behavior\s*:/i, msg: '禁止使用 behavior 属性' },
    { pat: /-moz-binding\s*:/i, msg: '禁止使用 -moz-binding 属性' },
    { pat: /javascript\s*:/i, msg: '禁止出现 javascript: 协议' },
    { pat: /vbscript\s*:/i, msg: '禁止出现 vbscript: 协议' },
    { pat: /data\s*:\s*text\/html/i, msg: '禁止 data:text/html 载荷' },
];

const CSS_URL_RE = /url\(\s*(['"]?)(.*?)\1\s*\)/gis;

/**
 * 校验自定义外观 CSS 安全性（静态分析，拦截外链追踪与脚本协议）。
 * @param {string} cssText
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function validateModCss(cssText) {
    if (typeof cssText !== 'string') {
        return { ok: false, errors: ['CSS 内容必须是字符串'] };
    }
    if (cssText.length > MAX_CSS_CHARS) {
        return { ok: false, errors: ['CSS 体积超出 512KB 上限'] };
    }
    const stripped = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
    /** @type {string[]} */
    const errors = [];
    for (const rule of FORBIDDEN_CSS_RULES) {
        if (rule.pat.test(stripped)) errors.push(rule.msg);
    }
    CSS_URL_RE.lastIndex = 0;
    let m = CSS_URL_RE.exec(stripped);
    while (m) {
        const ref = String(m[2] || '').trim();
        const low = ref.toLowerCase();
        if (ref && !ref.startsWith('#')) {
            if (/^(https?:|\/\/|ftp:|file:|javascript:|vbscript:)/i.test(low)) {
                errors.push(`禁止外链资源 url(${ref.slice(0, 60)})`);
            } else if (low.startsWith('data:')) {
                if (!/^data:image\/(png|jpeg|jpg|webp|svg\+xml);/i.test(low)) {
                    errors.push('仅允许图片类型的 data: URL');
                }
            } else if (ref.includes('..')) {
                errors.push('资源路径禁止包含 ..');
            }
        }
        m = CSS_URL_RE.exec(stripped);
    }
    return { ok: errors.length === 0, errors };
}

/** @type {string[]} */
let _appliedProps = [];
/** @type {string[]} */
let _appliedAttrs = [];
/** @type {string[]} */
let _mountedModIds = [];
/** @type {Array<() => void>} */
let _cleanupFns = [];

/**
 * @typedef {Object} WindowChromeConfig
 * @property {number} [titlebarHeight]
 * @property {number} [windowRadius]
 * @property {number} [railWidth]
 * @property {string} [titlebarStyle]
 * @property {string} [chromePreset]
 * @property {string} [controlsPosition]
 * @property {string} [windowBorder]
 */

/**
 * @typedef {Object} LayoutModConfig
 * @property {string} [railMode]
 * @property {string} [bottomBarStyle]
 * @property {string} [stageLayout]
 * @property {string} [headerStyle]
 * @property {string} [density]
 * @property {boolean} [dynamicColor]
 */

/**
 * @typedef {Object} ActiveAppearanceModPayload
 * @property {string} id
 * @property {string} [name]
 * @property {Record<string, string>} [tokens]
 * @property {WindowChromeConfig} [window]
 * @property {LayoutModConfig} [layout]
 * @property {Record<string, any>} [settings]
 * @property {string} [css]
 * @property {string} [script]
 */

/**
 * 清除所有由模组运行时挂载的 CSS、令牌、布局属性、注入节点与受管脚本监听。
 * @param {{ doc?: Document }} [opts]
 * @returns {{ clearedStyles: number, clearedProps: number, ranCleanups: number }}
 */
export function clearAllAppearanceMods(opts) {
    const preserveStyles = Boolean(opts && /** @type {any} */ (opts)._preserveStyles);
    const preserveRootState = Boolean(opts && /** @type {any} */ (opts)._preserveRootState);
    let ranCleanups = 0;
    const fns = _cleanupFns.slice();
    _cleanupFns = [];
    for (let i = fns.length - 1; i >= 0; i--) {
        const fn = fns[i];
        if (typeof fn !== 'function') continue;
        try {
            fn();
            ranCleanups++;
        } catch (e) { logCatch(TAG, e); }
    }

    const doc = (opts && opts.doc) || (typeof document !== 'undefined' ? document : null);
    if (!doc) return { clearedStyles: 0, clearedProps: 0, ranCleanups };

    let clearedStyles = 0;
    if (typeof doc.querySelectorAll === 'function') {
        if (!preserveStyles) {
            doc.querySelectorAll('style[data-aria-mod]').forEach((el) => {
                el.remove();
                clearedStyles++;
            });
        }
        doc.querySelectorAll('[data-aria-mod-svg], [data-aria-mod-el]').forEach((el) => {
            el.remove();
        });
    }
    _mountedModIds = [];

    let clearedProps = 0;
    const root = doc.documentElement;
    if (root && !preserveRootState) {
        for (const prop of _appliedProps) {
            try {
                root.style.removeProperty(prop);
                clearedProps++;
            } catch (e) { logCatch(TAG, e); }
        }
        for (const attr of _appliedAttrs) {
            try {
                root.removeAttribute(attr);
            } catch (e) { logCatch(TAG, e); }
        }
    }
    if (!preserveRootState) {
        _appliedProps = [];
        _appliedAttrs = [];
    }

    const body = doc.body;
    if (body && !preserveRootState) {
        body.style.removeProperty('--titlebar-height');
        body.style.removeProperty('--titlebar-top-offset');
        body.style.removeProperty('--aria-ws-rail-w');
    }

    try {
        const g = /** @type {any} */ (globalThis);
        if (!preserveRootState && typeof g.__updateBrandColor === 'function') {
            g.__updateBrandColor();
        }
    } catch (e) { logCatch(TAG, e); }

    if (!(opts && /** @type {any} */ (opts)._keepSplashSnapshot)) {
        persistSplashThemeSnapshot(null);
    }

    return { clearedStyles, clearedProps, ranCleanups };
}

/**
 * 为 L2+ 模组脚本创建受管上下文，所有副作用在切回原生外观时自动回收。
 * @param {ActiveAppearanceModPayload} mod
 * @param {Document} doc
 * @param {(prop: string, val: string) => void} setRootProp
 * @param {(attr: string, val: string) => void} setRootAttr
 */
function runModScript(mod, doc, setRootProp, setRootAttr) {
    const src = typeof mod.script === 'string' ? mod.script.trim() : '';
    if (!src || src.length > MAX_SCRIPT_CHARS) return;

    const root = doc.documentElement;
    const body = doc.body;
    const head = doc.head || root;

    /** @type {Array<() => void>} */
    const localCleanups = [];
    /** @param {() => void} fn */
    const onCleanup = (fn) => {
        if (typeof fn === 'function') localCleanups.push(fn);
    };

    /* ★ 2026-11-29 内存泄漏修复：活跃定时器走 Set 管理，触发或取消时立即删除，
       绝不再往 localCleanups 里无限 push 闭包（原实现鼠标每移动 1px 就泄漏 1 条） */
    /** @type {Set<any>} */
    const activeTimeouts = new Set();
    onCleanup(() => {
        for (const tid of activeTimeouts) {
            try { clearTimeout(tid); } catch (_e) { /* ignore */ }
        }
        activeTimeouts.clear();
    });

    const ctx = {
        modId: mod.id,
        doc,
        root,
        body,
        settings: Object.assign({}, mod.settings || {}),
        layout: Object.assign({}, mod.layout || {}),
        /** @param {string} prop @param {string} val */
        setVar(prop, val) {
            if (typeof prop !== 'string' || !prop.startsWith('--')) return;
            if (val === '' || val == null) {
                try { if (root) root.style.removeProperty(prop); } catch (e) { logCatch(TAG, e); }
                return;
            }
            setRootProp(prop, String(val));
        },
        /** @param {string} name @param {string} val */
        setAttr(name, val) {
            if (typeof name !== 'string' || !name.startsWith('data-aria-mod-')) return;
            setRootAttr(name, String(val));
        },
        /** @param {string} suffix @param {string} cssText */
        addStyle(suffix, cssText) {
            const check = validateModCss(String(cssText || ''));
            if (!check.ok || !head) return false;
            const idAttr = `${mod.id}:${String(suffix || 'dyn')}`;
            const old = typeof doc.querySelector === 'function'
                ? doc.querySelector(`style[data-aria-mod="${idAttr}"]`)
                : null;
            const st = old || doc.createElement('style');
            st.setAttribute('data-aria-mod', idAttr);
            st.textContent = cssText;
            if (!old) head.appendChild(st);
            return true;
        },
        /** @param {string} svgMarkup */
        addSvgDefs(svgMarkup) {
            if (!body || typeof doc.createElement !== 'function') return null;
            const host = doc.createElement('div');
            host.setAttribute('data-aria-mod-svg', mod.id);
            host.setAttribute('aria-hidden', 'true');
            host.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;pointer-events:none;';
            host.innerHTML = String(svgMarkup || '');
            body.appendChild(host);
            onCleanup(() => { try { host.remove(); } catch (e) { logCatch(TAG, e); } });
            return host;
        },
        /**
         * @param {EventTarget|null} target
         * @param {string} type
         * @param {EventListenerOrEventListenerObject} handler
         * @param {boolean|AddEventListenerOptions} [options]
         */
        on(target, type, handler, options) {
            if (!target || typeof target.addEventListener !== 'function') return;
            target.addEventListener(type, handler, options);
            onCleanup(() => {
                try { target.removeEventListener(type, handler, options); } catch (e) { logCatch(TAG, e); }
            });
        },
        /** @param {() => void} fn @param {number} ms */
        setInterval(fn, ms) {
            const id = setInterval(fn, Math.max(200, Number(ms) || 1000));
            onCleanup(() => clearInterval(id));
            return id;
        },
        /** @param {() => void} fn @param {number} ms */
        setTimeout(fn, ms) {
            const id = setTimeout(() => {
                activeTimeouts.delete(id);
                if (typeof fn === 'function') fn();
            }, Math.max(0, Number(ms) || 0));
            activeTimeouts.add(id);
            return id;
        },
        /** @param {any} id */
        clearTimeout(id) {
            if (!id) return;
            activeTimeouts.delete(id);
            clearTimeout(id);
        },
        onCleanup,
        /** @param {Record<string, any>} snap */
        setSplashTheme(snap) {
            if (!snap || typeof snap !== 'object') return;
            /** @type {any} */ (ctx).__splashSet = true;
            persistSplashThemeSnapshot({ modId: mod.id, ...snap });
        },
        getCurrentCoverImg() {
            if (typeof doc.querySelector !== 'function') return null;
            const c1 = /** @type {HTMLImageElement|null} */ (
                (typeof doc.getElementById === 'function' && doc.getElementById('songCover'))
                || doc.querySelector('.cover-area .song-cover-1')
                || doc.querySelector('.cover-area .song-cover:not(.song-cover-2)')
            );
            const c2 = /** @type {HTMLImageElement|null} */ (
                (typeof doc.getElementById === 'function' && doc.getElementById('songCover2'))
                || doc.querySelector('.cover-area .song-cover-2')
            );
            /** @type {HTMLImageElement[]} */
            const candidates = [];
            for (const el of [c1, c2]) {
                if (!el) continue;
                const s = (el.currentSrc || el.getAttribute('src') || el.src || '').trim();
                if (s && !s.startsWith('data:image/svg')) candidates.push(el);
            }
            if (candidates.length) {
                const visible = candidates.find((el) => el.style.opacity !== '0') || candidates[0];
                if (visible) return visible;
            }
            const fallbackStage = /** @type {HTMLImageElement|null} */ (doc.querySelector('.cover-area .song-cover'));
            if (fallbackStage && fallbackStage.src && !fallbackStage.src.startsWith('data:image/svg')) return fallbackStage;
            const barImg = /** @type {HTMLImageElement|null} */ (typeof doc.getElementById === 'function' ? doc.getElementById('ariaWsNowCover') : null);
            if (barImg && barImg.src && !barImg.src.startsWith('data:image/svg')) return barImg;
            const bottomImg = /** @type {HTMLImageElement|null} */ (typeof doc.getElementById === 'function' ? doc.getElementById('bottomSongCover') : null);
            if (bottomImg && bottomImg.src && !bottomImg.src.startsWith('data:image/svg')) return bottomImg;
            return null;
        },
        /**
         * 跨源安全采样封面像素（优先直读已完成图片，遇 CORS Taint 自动走本机同源 /proxy?url=）。
         * @param {HTMLImageElement|string|null} imgOrSrc
         * @param {number} size
         * @param {(pixels: Uint8ClampedArray|null, src: string) => void} cb
         */
        sampleCoverPixels(imgOrSrc, size, cb) {
            if (typeof cb !== 'function') return;
            const dim = Math.max(12, Math.min(48, Math.round(Number(size) || 28)));
            const isImgEl = Boolean(imgOrSrc && typeof imgOrSrc === 'object' && 'tagName' in imgOrSrc);
            const imgEl = isImgEl ? /** @type {HTMLImageElement} */ (imgOrSrc) : null;
            const src = (
                imgEl
                    ? (imgEl.currentSrc || imgEl.getAttribute('src') || imgEl.src || '')
                    : String(imgOrSrc || '')
            ).trim();
            if (!src || src.startsWith('data:image/svg')) {
                cb(null, src);
                return;
            }
            const cacheKey = `${dim}:${src}`;
            const cached = _coverSampleCache.get(cacheKey);
            if (cached) {
                cb(cached, src);
                return;
            }
            /** @param {HTMLImageElement} el */
            const drawPixels = (el) => {
                try {
                    const c = doc.createElement('canvas');
                    c.width = dim;
                    c.height = dim;
                    const g = c.getContext('2d', { willReadFrequently: true });
                    if (!g) return null;
                    g.drawImage(el, 0, 0, dim, dim);
                    const px = g.getImageData(0, 0, dim, dim).data;
                    if (px && px.length) {
                        if (_coverSampleCache.size >= 12) {
                            const firstK = _coverSampleCache.keys().next().value;
                            if (firstK) _coverSampleCache.delete(firstK);
                        }
                        _coverSampleCache.set(cacheKey, px);
                        return px;
                    }
                } catch (_cors) {
                    return null;
                }
                return null;
            };
            if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
                const directPx = drawPixels(imgEl);
                if (directPx) {
                    cb(directPx, src);
                    return;
                }
            }
            if (typeof Image !== 'function') {
                cb(null, src);
                return;
            }
            let cancelled = false;
            onCleanup(() => { cancelled = true; });
            const fetchUrl = /^https?:\/\//i.test(src)
                ? `/proxy?url=${encodeURIComponent(src)}`
                : src;
            const probe = new Image();
            probe.crossOrigin = 'anonymous';
            probe.onload = () => {
                if (cancelled) return;
                cb(drawPixels(probe), src);
            };
            probe.onerror = () => {
                if (cancelled) return;
                cb(null, src);
            };
            probe.src = fetchUrl;
        },
    };

    try {
        const runner = new Function('ctx', src);
        const maybeTeardown = runner(ctx);
        if (typeof maybeTeardown === 'function') {
            localCleanups.push(maybeTeardown);
        }
    } catch (e) {
        logCatch(TAG, e);
    }

    for (const fn of localCleanups) {
        _cleanupFns.push(fn);
    }
}

/**
 * 应用当前所有已启用的 L2 / L2+ 外观与布局模组（幂等替换，保证切模组零残留）。
 * @param {ActiveAppearanceModPayload[]} appearanceMods
 * @param {{ doc?: Document }} [opts]
 * @returns {{ mounted: string[], rejected: Array<{ id: string, errors: string[] }>, appliedProps: number }}
 */
export function applyActiveAppearanceMods(appearanceMods, opts) {
    const doc = (opts && opts.doc) || (typeof document !== 'undefined' ? document : null);
    if (!doc) return { mounted: [], rejected: [], appliedProps: 0 };

    const list = Array.isArray(appearanceMods) ? appearanceMods : [];
    const nextIds = list.map((m) => (m && m.id) || '').filter(Boolean);
    const prevIds = _mountedModIds.slice();
    const isSameModRemount = prevIds.length > 0
        && prevIds.length === nextIds.length
        && prevIds.every((id, idx) => id === nextIds[idx]);
    const prevProps = isSameModRemount ? _appliedProps.slice() : [];
    const prevAttrs = isSameModRemount ? _appliedAttrs.slice() : [];

    clearAllAppearanceMods(/** @type {any} */ ({
        doc,
        _keepSplashSnapshot: true,
        _preserveStyles: isSameModRemount,
        _preserveRootState: isSameModRemount,
    }));
    const root = doc.documentElement;
    const body = doc.body;
    const head = doc.head || root;

    /** @type {Map<string, HTMLStyleElement>} */
    const existingStyles = new Map();
    if (isSameModRemount && typeof doc.querySelectorAll === 'function') {
        doc.querySelectorAll('style[data-aria-mod]').forEach((el) => {
            const id = el.getAttribute && el.getAttribute('data-aria-mod');
            if (id) existingStyles.set(id, /** @type {HTMLStyleElement} */ (el));
        });
    }

    /** @type {string[]} */
    const mounted = [];
    /** @type {Array<{ id: string, errors: string[] }>} */
    const rejected = [];
    /** @type {Set<string>} */
    const propSet = new Set();
    /** @type {Set<string>} */
    const attrSet = new Set();

    /** @param {string} prop @param {string} val */
    const setRootProp = (prop, val) => {
        if (!root) return;
        try {
            root.style.setProperty(prop, val);
            propSet.add(prop);
        } catch (e) { logCatch(TAG, e); }
    };

    /** @param {string} attr @param {string} val */
    const setRootAttr = (attr, val) => {
        if (!root) return;
        try {
            root.setAttribute(attr, val);
            attrSet.add(attr);
        } catch (e) { logCatch(TAG, e); }
    };

    for (const mod of list) {
        if (!mod || !mod.id) continue;
        const css = typeof mod.css === 'string' ? mod.css : '';
        if (css.trim()) {
            const check = validateModCss(css);
            if (!check.ok) {
                rejected.push({ id: mod.id, errors: check.errors });
                continue;
            }
            const reused = existingStyles.get(mod.id);
            if (reused) {
                existingStyles.delete(mod.id);
                if (reused.textContent !== css) reused.textContent = css;
            } else {
                const styleEl = doc.createElement('style');
                styleEl.setAttribute('data-aria-mod', mod.id);
                styleEl.textContent = css;
                head.appendChild(styleEl);
            }
        }

        if (SAFE_ATTR_RE.test(mod.id)) {
            setRootAttr('data-aria-mod-id', mod.id);
        }

        const tokens = mod.tokens && typeof mod.tokens === 'object' ? mod.tokens : null;
        if (tokens) {
            for (const key of Object.keys(tokens)) {
                if (!TOKEN_KEY_RE.test(key)) continue;
                const val = tokens[key];
                if (typeof val !== 'string' || !val.trim()) continue;
                setRootProp(key, val.trim());
            }
        }

        const win = mod.window && typeof mod.window === 'object' ? mod.window : null;
        if (win) {
            if (typeof win.titlebarHeight === 'number' && Number.isFinite(win.titlebarHeight)) {
                const clamped = Math.max(28, Math.min(72, Math.round(win.titlebarHeight)));
                const px = `${clamped}px`;
                setRootProp('--titlebar-height', px);
                setRootProp('--titlebar-top-offset', px);
                if (body) {
                    body.style.setProperty('--titlebar-height', px);
                    body.style.setProperty('--titlebar-top-offset', px);
                }
            }
            if (typeof win.windowRadius === 'number' && Number.isFinite(win.windowRadius)) {
                const clamped = Math.max(0, Math.min(32, Math.round(win.windowRadius)));
                setRootProp('--aria-mod-win-radius', `${clamped}px`);
            }
            if (typeof win.railWidth === 'number' && Number.isFinite(win.railWidth)) {
                const clamped = Math.max(64, Math.min(280, Math.round(win.railWidth)));
                const px = `${clamped}px`;
                setRootProp('--aria-ws-rail-w', px);
                if (body) body.style.setProperty('--aria-ws-rail-w', px);
            }
            if (typeof win.windowBorder === 'string' && win.windowBorder.trim()) {
                setRootProp('--aria-mod-win-border', win.windowBorder.trim());
            }
            if (typeof win.titlebarStyle === 'string' && win.titlebarStyle && win.titlebarStyle !== 'default') {
                setRootAttr('data-aria-mod-titlebar', win.titlebarStyle);
            }
            if (typeof win.chromePreset === 'string' && win.chromePreset && win.chromePreset !== 'default') {
                setRootAttr('data-aria-mod-chrome', win.chromePreset);
            }
            if (win.controlsPosition === 'left' || win.controlsPosition === 'right') {
                setRootAttr('data-aria-mod-controls', win.controlsPosition);
            }
        }

        const layout = mod.layout && typeof mod.layout === 'object' ? mod.layout : null;
        if (layout) {
            if (layout.railMode && layout.railMode !== 'default') setRootAttr('data-aria-mod-rail', String(layout.railMode));
            if (layout.bottomBarStyle && layout.bottomBarStyle !== 'default') setRootAttr('data-aria-mod-bottombar', String(layout.bottomBarStyle));
            if (layout.stageLayout && layout.stageLayout !== 'default') setRootAttr('data-aria-mod-stage', String(layout.stageLayout));
            if (layout.headerStyle && layout.headerStyle !== 'default') setRootAttr('data-aria-mod-header', String(layout.headerStyle));
            if (layout.density && layout.density !== 'default') setRootAttr('data-aria-mod-density', String(layout.density));
            if (layout.dynamicColor) setRootAttr('data-aria-mod-dyncolor', '1');
        }

        const cfg = mod.settings && typeof mod.settings === 'object' ? mod.settings : null;
        if (cfg) {
            for (const k of Object.keys(cfg)) {
                if (!SAFE_ATTR_RE.test(k)) continue;
                const rawV = cfg[k];
                const strV = typeof rawV === 'boolean' ? (rawV ? '1' : '0') : String(rawV ?? '');
                if (SAFE_ATTR_RE.test(strV)) {
                    setRootAttr(`data-aria-mod-cfg-${k.toLowerCase()}`, strV);
                }
            }
        }

        if (typeof mod.script === 'string' && mod.script.trim()) {
            runModScript(mod, doc, setRootProp, setRootAttr);
        }

        mounted.push(mod.id);
    }

    if (isSameModRemount) {
        for (const staleStyle of existingStyles.values()) {
            try { staleStyle.remove(); } catch (e) { logCatch(TAG, e); }
        }
        if (root) {
            for (const prop of prevProps) {
                if (!propSet.has(prop)) {
                    try { root.style.removeProperty(prop); } catch (e) { logCatch(TAG, e); }
                }
            }
            for (const attr of prevAttrs) {
                if (!attrSet.has(attr)) {
                    try { root.removeAttribute(attr); } catch (e) { logCatch(TAG, e); }
                }
            }
        }
        if (body) {
            if (!propSet.has('--titlebar-height')) body.style.removeProperty('--titlebar-height');
            if (!propSet.has('--titlebar-top-offset')) body.style.removeProperty('--titlebar-top-offset');
            if (!propSet.has('--aria-ws-rail-w')) body.style.removeProperty('--aria-ws-rail-w');
        }
    }

    _appliedProps = Array.from(propSet);
    _appliedAttrs = Array.from(attrSet);
    _mountedModIds = mounted;

    if (!mounted.length) {
        persistSplashThemeSnapshot(null);
    } else if (root) {
        try {
            const curSaved = typeof localStorage !== 'undefined' ? localStorage.getItem(SPLASH_THEME_STORAGE_KEY) : null;
            let parsed = null;
            if (curSaved) {
                try { parsed = JSON.parse(curSaved); } catch (_e) { parsed = null; }
            }
            const lastMod = list[list.length - 1];
            if (lastMod && (!parsed || parsed.modId !== lastMod.id)) {
                const modeAttr = root.getAttribute('data-aria-mod-mode') === 'light' ? 'light' : 'dark';
                const accent = (lastMod.tokens && lastMod.tokens['--aria-accent']) || (modeAttr === 'light' ? '#0b57d0' : '#68C79F');
                persistSplashThemeSnapshot({
                    modId: lastMod.id,
                    mode: modeAttr,
                    bg: modeAttr === 'light' ? '#f5f6fa' : '#0e1017',
                    fg: modeAttr === 'light' ? '#1b1d24' : 'rgba(244, 248, 246, 0.94)',
                    accent,
                });
            }
        } catch (e) { logCatch(TAG, e); }
    }

    try {
        const g = /** @type {any} */ (globalThis);
        if (typeof g.__updateBrandColor === 'function') {
            g.__updateBrandColor();
        }
    } catch (e) { logCatch(TAG, e); }

    return { mounted, rejected, appliedProps: _appliedProps.length };
}

/**
 * 返回当前已挂载的 L2 / L2+ 模组 ID 列表快照。
 * @returns {string[]}
 */
export function getActiveModStyleIds() {
    return [..._mountedModIds];
}
