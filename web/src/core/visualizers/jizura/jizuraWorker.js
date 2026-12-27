/* ============================================================
 * jizuraWorker.js — 「字面 · Jizura」离屏 Worker 渲染线程
 *
 * 在独立 Worker 线程内运行 unmodified `vendor/jizura/engine/` 的
 * `buildJizuraPlan` + `renderer.frame()`，以 ImageBitmap 零拷贝回传
 * 主线程 `ctx.drawImage(bmp, 0, 0)`（<0.1 ms），主线程零渲染卡顿，
 * 像素输出与主线程 100% 一致，且不改动 `vendor/jizura/engine/` 一字节。
 * ============================================================ */
import { applyJizuraFontOverride, buildJizuraPlan, computeWordSyncOverrides } from './jizuraBridge.js';

let J = null;
let renderer = null;
let offCv = null;
let offCtx = null;
let plan = null;
let fontStack = '';
let invCache = new WeakMap();
let paperSet = new WeakSet();
let rendering = false;
let pendingFrame = null;

function ensureDomShim(lang) {
    if (typeof globalThis.document === 'undefined') {
        /* eslint-disable-next-line no-restricted-syntax -- 独立 Worker 线程内为未改动 vendor/jizura 注入 OffscreenCanvas document 垫片 */
        globalThis.document = {
            createElement(tag) {
                if (tag === 'canvas' && typeof OffscreenCanvas !== 'undefined') {
                    return new OffscreenCanvas(2, 2);
                }
                return { style: {}, setAttribute() {}, remove() {}, click() {} };
            },
            fonts: globalThis.fonts || null,
            hidden: false,
            documentElement: { lang: lang || 'zh' },
            head: null,
            body: null,
        };
    } else if (globalThis.document.documentElement) {
        globalThis.document.documentElement.lang = lang || 'zh';
    }
    if (typeof globalThis.window === 'undefined') {
        /* eslint-disable-next-line no-restricted-syntax -- 独立 Worker 线程 window 别名垫片 */
        globalThis.window = globalThis;
    }
}

function installPaperInvertCache(r) {
    if (!r || r._ariaInvPaperWrapped) return;
    const origPaper = typeof r.paper === 'function' ? r.paper.bind(r) : null;
    const origFrame = typeof r.frame === 'function' ? r.frame.bind(r) : null;
    if (!origPaper || !origFrame) return;
    r.paper = function ariaCachedPaper(W, H) {
        const p = origPaper(W, H);
        if (p && typeof p === 'object') paperSet.add(p);
        return p;
    };
    r.frame = function ariaCachedFrame(ctx, p, t, opt) {
        if (!ctx || typeof ctx.drawImage !== 'function' || !r.filterOK || (opt && opt.fast)) {
            return origFrame(ctx, p, t, opt);
        }
        const origDrawImage = ctx.drawImage;
        ctx.drawImage = function ariaInvDraw(src, ...rest) {
            if (src && paperSet.has(src) && ctx.filter === 'invert(1)') {
                let inv = invCache.get(src);
                if (!inv) {
                    inv = new OffscreenCanvas(src.width, src.height);
                    const ix = inv.getContext('2d');
                    ix.filter = 'invert(1)';
                    ix.drawImage(src, 0, 0);
                    ix.filter = 'none';
                    invCache.set(src, inv);
                }
                ctx.filter = 'none';
                try {
                    return origDrawImage.call(this, inv, ...rest);
                } finally {
                    ctx.filter = 'invert(1)';
                }
            }
            return origDrawImage.call(this, src, ...rest);
        };
        try {
            return origFrame(ctx, p, t, opt);
        } finally {
            ctx.drawImage = origDrawImage;
        }
    };
    r._ariaInvPaperWrapped = true;
}

async function ensureEngine(lang) {
    ensureDomShim(lang);
    if (!J) {
        const mod = await import('../../../vendor/jizura/engine/bootstrap.js');
        J = mod.createJizuraEngine();
        renderer = new J.Renderer();
        installPaperInvertCache(renderer);
        if (fontStack) applyJizuraFontOverride(J, fontStack);
    }
    return J;
}

async function runFrame(msg) {
    if (!renderer || !plan) return;
    const { pxW, pxH, t, opts, seq } = msg;
    if (!offCv || offCv.width !== pxW || offCv.height !== pxH) {
        offCv = new OffscreenCanvas(Math.max(2, pxW), Math.max(2, pxH));
        offCtx = offCv.getContext('2d', { alpha: true });
    }
    const t0 = performance.now();
    if (opts && opts.transparent) offCtx.clearRect(0, 0, offCv.width, offCv.height);
    renderer.frame(offCtx, plan, t, opts || {});
    const ms = performance.now() - t0;
    const bitmap = offCv.transferToImageBitmap();
    self.postMessage({ type: 'frame', seq, bitmap, ms, pxW, pxH }, [bitmap]);
}

self.onmessage = async (ev) => {
    const msg = ev.data || {};
    try {
        if (msg.type === 'init') {
            await ensureEngine(msg.lang);
            if (msg.fontStack !== undefined) {
                fontStack = msg.fontStack || '';
                applyJizuraFontOverride(J, fontStack);
            }
            self.postMessage({ type: 'ready' });
            return;
        }
        if (msg.type === 'fonts') {
            fontStack = msg.fontStack || '';
            if (J) applyJizuraFontOverride(J, fontStack);
            return;
        }
        if (msg.type === 'plan') {
            await ensureEngine(msg.lang);
            const { lines, opts, wordSync } = msg;
            let nextPlan = buildJizuraPlan(J, lines, opts);
            if (nextPlan && wordSync && wordSync !== 'off') {
                const stats = { synced: 0, reduced: 0, skipped: 0 };
                const ov = computeWordSyncOverrides(lines, { mode: wordSync, plan: nextPlan, stats });
                if (ov && Object.keys(ov).length > 0) {
                    const synced = buildJizuraPlan(J, lines, Object.assign({}, opts, { overrides: ov }));
                    if (synced) nextPlan = synced;
                }
            }
            plan = nextPlan;
            self.postMessage({
                type: 'planReady',
                key: msg.key,
                W: plan ? plan.W : 0,
                H: plan ? plan.H : 0,
                fps: plan ? plan.fps : 24,
                koma: (plan && plan.fx && plan.fx.koma != null) ? Number(plan.fx.koma) : 0,
            });
            return;
        }
        if (msg.type === 'frame') {
            if (rendering) {
                pendingFrame = msg;
                return;
            }
            rendering = true;
            try {
                await runFrame(msg);
                while (pendingFrame) {
                    const next = pendingFrame;
                    pendingFrame = null;
                    await runFrame(next);
                }
            } finally {
                rendering = false;
            }
            return;
        }
        if (msg.type === 'destroy') {
            if (renderer && renderer.paperCache && typeof renderer.paperCache.clear === 'function') {
                renderer.paperCache.clear();
            }
            renderer = null;
            plan = null;
            offCv = null;
            offCtx = null;
            invCache = new WeakMap();
            paperSet = new WeakSet();
            self.close();
        }
    } catch (err) {
        self.postMessage({ type: 'error', err: String(err && err.message || err) });
    }
};
