/* ============================================================
 * TunnelMosaicCanvas.js — 蒙德里安色块拼画零 Layout 变形画布
 *
 * 替代 .t-m-block（9 个大尺寸 DOM 块）上的 left/top/width/height 1.2s CSS transition
 * （变形期间每帧触发整层 Layout + Paint，300Hz 下跌至 ~259 FPS / 48 low）。
 * 像素级复刻：
 *   - 精确 1.2s cubic-bezier(0.65, 0, 0.35, 1) + i * 45ms 错峰变形；
 *   - 恒定像素粗墨分隔线（clamp(4, 0.56vw, 9) / 2），零缩放拉伸；
 *   - 展厅斜光/顶射光/画布亚麻经纬（tone 4）/建筑微标尺（tone 5）/
 *     油彩高光压边（tone 1/2/3/6）以及方格/斜纹装饰层；
 *   - 变形完成后自动静止，稳态 0.00 ms CPU/GPU 开销。
 * ============================================================ */

const MORPH_MS = 1200;
const STAGGER_MS = 45;
const MAX_BLOCKS = 9;

/* 精确 cubic-bezier(0.65, 0, 0.35, 1)（牛顿迭代 5 步） */
function easeInOutCubicBezier(x) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const x1 = 0.65, y1 = 0.0, x2 = 0.35, y2 = 1.0;
    const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
    const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    let t = x;
    for (let i = 0; i < 5; i++) {
        const xt = ((ax * t + bx) * t + cx) * t - x;
        const dx = (3 * ax * t + 2 * bx) * t + cx;
        if (Math.abs(dx) < 1e-6) break;
        t -= xt / dx;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
    }
    return ((ay * t + by) * t + cy) * t;
}

function parseColorRgba(raw, fallback = [6, 6, 7, 1]) {
    const s = String(raw || '').trim();
    if (!s) return fallback;
    if (s[0] === '#') {
        const h = s.slice(1);
        if (h.length === 3) {
            return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16), 1];
        }
        if (h.length === 6) {
            return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
        }
        if (h.length === 8) {
            return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), parseInt(h.slice(6, 8), 16) / 255];
        }
    }
    const m = s.match(/rgba?\(([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\)/i);
    if (m) {
        return [parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]), m[4] !== undefined ? parseFloat(m[4]) : 1];
    }
    return fallback;
}

function lerp(a, b, t) { return a + (b - a) * t; }
function lerpRgba(a, b, t) {
    return `rgba(${Math.round(lerp(a[0], b[0], t))},${Math.round(lerp(a[1], b[1], t))},${Math.round(lerp(a[2], b[2], t))},${lerp(a[3], b[3], t).toFixed(3)})`;
}

function _makePattern(ctx, w, h, drawFn) {
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const c = cv.getContext('2d');
    if (c) drawFn(c, w, h);
    return ctx.createPattern(cv, 'repeat');
}

export class TunnelMosaicCanvas {
    constructor(hostLayer) {
        this.host = hostLayer;
        this.canvas = document.createElement('canvas');
        this.canvas.className = 't-m-mosaic-canvas';
        this.canvas.setAttribute('aria-hidden', 'true');
        this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;z-index:1;';
        this.ctx = this.canvas.getContext('2d');
        hostLayer.appendChild(this.canvas);
        this.slots = Array.from({ length: MAX_BLOCKS }, () => ({
            active: false,
            hasState: false,
            startTs: 0,
            delay: 0,
            from: null,
            cur: null,
            to: null,
            toneIdx: -1,
            isGrid: false,
            isBar: false,
            gridColor: 'rgba(255,255,255,0.5)',
            gridLineWidth: 1.5,
            gridSpacing: 22,
            barAngle: 45,
            barColor: 'rgba(255,255,255,0.3)',
            barSpacing: 16,
            decoAlpha: 1,
        }));
        this._w = 0;
        this._h = 0;
        this._dpr = 1;
        this._animating = false;
        this._dirty = true;
        this._linenPat = null;
        this._bauhausPat = null;
        this._gridPatCache = new Map();
    }

    _snapshotSlot(s) {
        return {
            x: s.cur.x, y: s.cur.y, w: s.cur.w, h: s.cur.h,
            rot: s.cur.rot, opacity: s.cur.opacity,
            bg: s.cur.bg.slice(), border: s.cur.border.slice(),
        };
    }

    setBlocks(blocks, backdrop, hexWithAlphaFn) {
        const list = Array.isArray(blocks) ? blocks : [];
        const now = performance.now();
        let anyChanged = false;
        for (let i = 0; i < MAX_BLOCKS; i++) {
            const slot = this.slots[i];
            const b = list[i];
            if (b) {
                const op = (b.opacity != null ? b.opacity : (b.isGrid ? 0.5 : 0.35)) * backdrop;
                const bgCss = hexWithAlphaFn ? hexWithAlphaFn(b.color, op) : b.color;
                const brdCss = b.ink ? (hexWithAlphaFn ? hexWithAlphaFn(b.ink, Math.min(1, backdrop)) : b.ink) : '#060607';
                const target = {
                    x: Number(b.x) || 0,
                    y: Number(b.y) || 0,
                    w: Number(b.w) || 0,
                    h: Number(b.h) || 0,
                    rot: (Number(b.rotation) || 0) * Math.PI / 180,
                    opacity: 1,
                    bg: parseColorRgba(bgCss, [24, 26, 34, op]),
                    border: parseColorRgba(brdCss, [6, 6, 7, Math.min(1, backdrop)]),
                };
                slot.active = true;
                slot.toneIdx = b.toneIdx != null ? Number(b.toneIdx) : -1;
                slot.isGrid = Boolean(b.isGrid);
                slot.isBar = Boolean(b.isBar);
                slot.gridColor = b.gridColor || 'rgba(255,255,255,0.5)';
                slot.gridLineWidth = b.gridLineWidth != null ? b.gridLineWidth : 1.5;
                slot.gridSpacing = (b.gridSpacing != null && b.gridSpacing > 0) ? b.gridSpacing : 22;
                slot.barAngle = Number(b.barAngle) || 45;
                slot.barColor = b.barColor || 'rgba(255,255,255,0.35)';
                slot.barSpacing = Math.max(4, Number(b.barSpacing) || 18);
                slot.decoAlpha = backdrop < 1 ? backdrop : 1;
                if (!slot.hasState) {
                    slot.hasState = true;
                    slot.from = { ...target, bg: target.bg.slice(), border: target.border.slice() };
                    slot.cur = { ...target, bg: target.bg.slice(), border: target.border.slice() };
                    slot.to = target;
                    slot.startTs = now - MORPH_MS;
                    slot.delay = 0;
                    anyChanged = true;
                } else {
                    slot.from = this._snapshotSlot(slot);
                    slot.to = target;
                    slot.startTs = now;
                    slot.delay = i * STAGGER_MS;
                    anyChanged = true;
                }
            } else if (slot.hasState && slot.to.opacity !== 0) {
                slot.active = false;
                slot.from = this._snapshotSlot(slot);
                slot.to = { ...slot.to, opacity: 0, bg: slot.to.bg.slice(), border: slot.to.border.slice() };
                slot.startTs = now;
                slot.delay = i * STAGGER_MS;
                anyChanged = true;
            }
        }
        if (anyChanged) {
            this._animating = true;
            this._dirty = true;
        }
    }

    _syncSize(cw, ch) {
        const w = Math.max(1, Math.round(cw || this.host.clientWidth || 1280));
        const h = Math.max(1, Math.round(ch || this.host.clientHeight || 720));
        const dpr = Math.min(1.5, Math.max(1, window.devicePixelRatio || 1));
        if (w !== this._w || h !== this._h || dpr !== this._dpr || this.canvas.width === 0) {
            this._w = w;
            this._h = h;
            this._dpr = dpr;
            this.canvas.width = Math.round(w * dpr);
            this.canvas.height = Math.round(h * dpr);
            this._dirty = true;
        }
    }

    step(now, cw, ch) {
        if (!this.ctx) return;
        this._syncSize(cw, ch);
        if (!this._animating && !this._dirty) return;

        let stillMoving = false;
        for (let i = 0; i < MAX_BLOCKS; i++) {
            const s = this.slots[i];
            if (!s.hasState) continue;
            const raw = (now - s.startTs - s.delay) / MORPH_MS;
            if (raw < 1) {
                stillMoving = true;
                const e = raw <= 0 ? 0 : easeInOutCubicBezier(raw);
                s.cur.x = lerp(s.from.x, s.to.x, e);
                s.cur.y = lerp(s.from.y, s.to.y, e);
                s.cur.w = lerp(s.from.w, s.to.w, e);
                s.cur.h = lerp(s.from.h, s.to.h, e);
                s.cur.rot = lerp(s.from.rot, s.to.rot, e);
                s.cur.opacity = lerp(s.from.opacity, s.to.opacity, e);
                for (let c = 0; c < 4; c++) {
                    s.cur.bg[c] = lerp(s.from.bg[c], s.to.bg[c], e);
                    s.cur.border[c] = lerp(s.from.border[c], s.to.border[c], e);
                }
            } else {
                s.cur.x = s.to.x; s.cur.y = s.to.y; s.cur.w = s.to.w; s.cur.h = s.to.h;
                s.cur.rot = s.to.rot; s.cur.opacity = s.to.opacity;
                for (let c = 0; c < 4; c++) {
                    s.cur.bg[c] = s.to.bg[c];
                    s.cur.border[c] = s.to.border[c];
                }
            }
        }
        this._animating = stillMoving;
        this._dirty = false;
        this._draw();
    }

    _getPatterns(ctx) {
        if (!this._linenPat) {
            this._linenPat = _makePattern(ctx, 6, 6, (c) => {
                c.fillStyle = 'rgba(255,255,255,0.018)';
                c.fillRect(0, 0, 6, 1);
                c.fillStyle = 'rgba(255,255,255,0.014)';
                c.fillRect(0, 0, 1, 6);
            });
        }
        if (!this._bauhausPat) {
            this._bauhausPat = _makePattern(ctx, 28, 28, (c) => {
                c.fillStyle = 'rgba(255,255,255,0.032)';
                c.fillRect(0, 0, 1, 28);
                c.fillRect(0, 0, 28, 1);
            });
        }
    }

    _getGridPat(ctx, color, lineW, spacing) {
        const sp = Math.max(4, Math.round(spacing));
        const key = `${color}|${lineW}|${sp}`;
        let p = this._gridPatCache.get(key);
        if (p) return p;
        if (this._gridPatCache.size > 24) this._gridPatCache.clear();
        p = _makePattern(ctx, sp, sp, (c) => {
            c.fillStyle = color;
            c.fillRect(0, 0, sp, lineW);
            c.fillRect(0, 0, lineW, sp);
        });
        this._gridPatCache.set(key, p);
        return p;
    }

    _draw() {
        const ctx = this.ctx;
        const W = this._w, H = this._h, dpr = this._dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, W, H);
        this._getPatterns(ctx);
        const lineW = Math.max(4, Math.min(9, W * 0.0056)) * 0.5;

        for (let i = 0; i < MAX_BLOCKS; i++) {
            const s = this.slots[i];
            if (!s.hasState || s.cur.opacity <= 0.005) continue;
            const bx = s.cur.x * 0.01 * W;
            const by = s.cur.y * 0.01 * H;
            const bw = s.cur.w * 0.01 * W;
            const bh = s.cur.h * 0.01 * H;
            if (bw <= 0.5 || bh <= 0.5) continue;

            ctx.save();
            ctx.globalAlpha = s.cur.opacity;
            if (Math.abs(s.cur.rot) > 0.0005) {
                ctx.translate(bx + bw * 0.5, by + bh * 0.5);
                ctx.rotate(s.cur.rot);
                ctx.translate(-bw * 0.5, -bh * 0.5);
            } else {
                ctx.translate(bx, by);
            }

            // 1. 底色填充
            ctx.fillStyle = lerpRgba(s.cur.bg, s.cur.bg, 0);
            ctx.fillRect(0, 0, bw, bh);

            // 2. 分层画布纹理（像素等价 pv-tunnel.css）
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, 0, bw, bh);
            ctx.clip();
            if (s.toneIdx === 4) {
                const rad = ctx.createRadialGradient(bw * 0.5, bh * 0.42, 0, bw * 0.5, bh * 0.42, Math.max(bw, bh) * 0.68);
                rad.addColorStop(0, 'rgba(255,252,240,0.068)');
                rad.addColorStop(0.64, 'rgba(255,252,240,0)');
                ctx.fillStyle = rad;
                ctx.fillRect(0, 0, bw, bh);
                if (this._linenPat) { ctx.fillStyle = this._linenPat; ctx.fillRect(0, 0, bw, bh); }
                const lin = ctx.createLinearGradient(0, 0, 0, bh);
                lin.addColorStop(0, 'rgba(255,255,255,0.03)');
                lin.addColorStop(1, 'rgba(0,0,0,0.22)');
                ctx.fillStyle = lin;
                ctx.fillRect(0, 0, bw, bh);
                // 柔和暗角边缘
                const sh = Math.min(bw, bh) * 0.14;
                if (sh > 2) {
                    const gL = ctx.createLinearGradient(0, 0, sh, 0);
                    gL.addColorStop(0, 'rgba(0,0,0,0.34)'); gL.addColorStop(1, 'rgba(0,0,0,0)');
                    ctx.fillStyle = gL; ctx.fillRect(0, 0, sh, bh);
                    const gR = ctx.createLinearGradient(bw, 0, bw - sh, 0);
                    gR.addColorStop(0, 'rgba(0,0,0,0.34)'); gR.addColorStop(1, 'rgba(0,0,0,0)');
                    ctx.fillStyle = gR; ctx.fillRect(bw - sh, 0, sh, bh);
                }
            } else if (s.toneIdx === 5) {
                if (this._bauhausPat) { ctx.fillStyle = this._bauhausPat; ctx.fillRect(0, 0, bw, bh); }
                const lin = ctx.createLinearGradient(0, 0, bw * 0.21, bh);
                lin.addColorStop(0, 'rgba(255,255,255,0.04)');
                lin.addColorStop(1, 'rgba(0,0,0,0.14)');
                ctx.fillStyle = lin;
                ctx.fillRect(0, 0, bw, bh);
            } else {
                const rad = ctx.createRadialGradient(bw * 0.32, bh * 0.16, 0, bw * 0.32, bh * 0.16, Math.max(bw, bh) * 0.9);
                rad.addColorStop(0, 'rgba(255,255,255,0.085)');
                rad.addColorStop(0.56, 'rgba(255,255,255,0)');
                ctx.fillStyle = rad;
                ctx.fillRect(0, 0, bw, bh);
                const lin = ctx.createLinearGradient(0, 0, bw * 0.21, bh);
                lin.addColorStop(0, 'rgba(255,255,255,0.05)');
                lin.addColorStop(0.42, 'rgba(255,255,255,0)');
                lin.addColorStop(1, 'rgba(0,0,0,0.16)');
                ctx.fillStyle = lin;
                ctx.fillRect(0, 0, bw, bh);
            }
            if (s.toneIdx === 1 || s.toneIdx === 2 || s.toneIdx === 3 || s.toneIdx === 6) {
                ctx.fillStyle = 'rgba(255,255,255,0.22)';
                ctx.fillRect(0, 0, bw, 1);
                ctx.fillStyle = 'rgba(255,255,255,0.12)';
                ctx.fillRect(0, 0, 1, bh);
            }
            // 3. 方格/条纹装饰
            if (s.isGrid) {
                ctx.globalAlpha = s.cur.opacity * s.decoAlpha;
                ctx.fillStyle = this._getGridPat(ctx, s.gridColor, s.gridLineWidth, s.gridSpacing);
                ctx.fillRect(0, 0, bw, bh);
                ctx.globalAlpha = s.cur.opacity;
            } else if (s.isBar) {
                ctx.save();
                ctx.globalAlpha = s.cur.opacity * s.decoAlpha;
                ctx.translate(bw * 0.5, bh * 0.5);
                ctx.rotate((s.barAngle * Math.PI) / 180);
                const diag = Math.hypot(bw, bh);
                ctx.fillStyle = s.barColor;
                for (let x = -diag * 0.5; x < diag * 0.5; x += s.barSpacing) {
                    ctx.fillRect(x, -diag * 0.5, 2, diag);
                }
                ctx.restore();
            }
            ctx.restore();

            // 4. 恒定像素粗墨分隔线（零缩放拉伸变形）
            ctx.strokeStyle = lerpRgba(s.cur.border, s.cur.border, 0);
            ctx.lineWidth = lineW;
            ctx.strokeRect(lineW * 0.5, lineW * 0.5, Math.max(0, bw - lineW), Math.max(0, bh - lineW));
            ctx.restore();
        }
    }

    destroy() {
        this._animating = false;
        this._gridPatCache.clear();
        if (this.canvas) {
            this.canvas.width = 0;
            this.canvas.height = 0;
            this.canvas.remove();
            this.canvas = null;
        }
    }
}
