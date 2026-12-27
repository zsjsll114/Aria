/* ============================================================
 * flyinBackdropCanvas.js — 飞白模式零 DOM 动画环境舞台画布
 *
 * 将 #view-flyin-wireframes 内原本触发 137 个并发 CSS/SVG 动画
 * （22 个 path stroke-dashoffset + 18 个 dust + 6 个图标呼吸/漂移 +
 *   2 个光晕 + 取景框 + 胶片噪点，S=457ms）的装饰层合并至单张 Canvas2D，
 * 像素级复刻全部视觉与动效（光晕呼吸、细弧旋转、图标描边淡入/漂移/呼吸、
 * 18 枚星尘浮升、胶片噪点），主线程 RecalcStyle 趋近于 0。
 * ============================================================ */
import { buildFlyinStageSpec, getFlyinIconSvg } from './shapeField.js';
import { logCatch } from '../services/log.js';

const _iconBmpCache = new Map();
let _grainCanvas = null;
let _grainUrl = '';
let _grainLoading = false;

function _ensureGrainDataUrl() {
    if (_grainUrl) return _grainUrl;
    if (_grainCanvas) {
        try {
            _grainUrl = _grainCanvas.toDataURL('image/png');
            return _grainUrl;
        } catch (e) {
            logCatch('flyinBackdrop.grainUrl', e);
        }
    }
    if (!_grainLoading && typeof document !== 'undefined') {
        _grainLoading = true;
        const svg = "<svg xmlns='http://www.w3.org/2000/svg' width='140' height='140'><filter id='g'><feTurbulence type='fractalNoise' baseFrequency='0.88' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23g)'/></svg>";
        const img = new Image();
        img.onload = () => {
            try {
                const cv = document.createElement('canvas');
                cv.width = 140;
                cv.height = 140;
                cv.getContext('2d').drawImage(img, 0, 0);
                _grainCanvas = cv;
                _grainUrl = cv.toDataURL('image/png');
            } catch (e) {
                logCatch('flyinBackdrop.grain', e);
            }
        };
        img.onerror = () => { _grainLoading = false; };
        img.src = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
    }
    return '';
}

function _getIconBitmap(key, color) {
    const cacheKey = `${key}|${color}`;
    const hit = _iconBmpCache.get(cacheKey);
    if (hit) return hit;
    const rawSvg = getFlyinIconSvg(key);
    if (!rawSvg || typeof Image === 'undefined') return null;
    const svgText = (rawSvg.includes('</svg>') ? rawSvg : `${rawSvg}</svg>`)
        .replace(/currentColor/g, color)
        .replace('stroke-width="2"', 'stroke-width="1.15"');
    const rec = { img: null, ready: false };
    if (_iconBmpCache.size > 64) _iconBmpCache.clear();
    _iconBmpCache.set(cacheKey, rec);
    const img = new Image();
    img.onload = () => { rec.img = img; rec.ready = true; };
    img.onerror = () => { rec.ready = false; };
    img.src = `data:image/svg+xml;utf8,${encodeURIComponent(svgText)}`;
    return rec;
}

function _parseCssColor(str, fallback = 'rgba(236, 242, 255, 0.85)') {
    const s = String(str || '').trim();
    return s || fallback;
}

export class FlyinBackdropController {
    constructor(hostEl, seed) {
        this.host = hostEl;
        this.spec = buildFlyinStageSpec(seed);
        this.canvas = document.createElement('canvas');
        this.canvas.className = 'flyin-backdrop-canvas';
        this.canvas.setAttribute('aria-hidden', 'true');
        this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:block;';
        this.ctx = this.canvas.getContext('2d');
        hostEl.appendChild(this.canvas);
        /* 静态胶片噪点移至独立合成器层（零每帧全屏 fillRect 重画） */
        this._grainEl = document.createElement('div');
        this._grainEl.setAttribute('aria-hidden', 'true');
        this._grainEl.style.cssText = 'position:absolute;inset:0;pointer-events:none;opacity:0.045;';
        hostEl.appendChild(this._grainEl);
        this._grainApplied = false;
        this._ringCache = null;

        this._w = 1280;
        this._h = 720;
        this._dpr = 1;
        this._startTs = performance.now();
        this._rafId = 0;
        this._destroyed = false;
        this._paletteAt = 0;
        this._isLight = false;
        this._accent = 'rgba(118,54,194,1)';
        this._primary = 'rgba(118,54,194,0.28)';
        this._secondary = 'rgba(118,54,194,0.24)';
        this._strokeCol = 'rgba(236,242,255,0.85)';
        this._dustCol = 'rgba(240,245,255,0.88)';
        this._lastDrawTs = 0;

        this._resize();
        this._refreshColors(true);
        if (typeof ResizeObserver !== 'undefined') {
            this._ro = new ResizeObserver(() => this._resize());
            this._ro.observe(hostEl);
        }
        this._tick = this._tick.bind(this);
        this._rafId = requestAnimationFrame(this._tick);
    }

    _resize() {
        if (!this.host || this._destroyed) return;
        const w = Math.max(1, this.host.clientWidth || window.innerWidth || 1280);
        const h = Math.max(1, this.host.clientHeight || window.innerHeight || 720);
        const dpr = Math.min(1.5, Math.max(1, window.devicePixelRatio || 1));
        if (w === this._w && h === this._h && dpr === this._dpr && this.canvas.width > 0) return;
        this._w = w;
        this._h = h;
        this._dpr = dpr;
        this.canvas.width = Math.round(w * dpr);
        this.canvas.height = Math.round(h * dpr);
        this._orbACache = null;
        this._orbBCache = null;
    }

    _refreshColors(force = false) {
        const now = performance.now();
        if (!force && now - this._paletteAt < 1000) return;
        this._paletteAt = now;
        const root = document.documentElement;
        const isLight = root.getAttribute('data-aria-mod-mode') === 'light';
        const rs = getComputedStyle(root);
        const rgbStr = (rs.getPropertyValue('--aria-accent-rgb') || '110, 145, 255').trim();
        const stroke = isLight
            ? `rgba(42, 34, 64, 0.34)`
            : `rgba(236, 242, 255, 0.68)`;
        const dust = isLight
            ? 'rgba(34, 26, 56, 0.55)'
            : 'rgba(240, 245, 255, 0.88)';
        const pCol = (rs.getPropertyValue('--cover-primary') || '').trim();
        const sCol = (rs.getPropertyValue('--cover-secondary') || '').trim();
        const key = `${isLight}|${rgbStr}|${pCol}|${sCol}`;
        if (key !== this._colorKey) {
            this._colorKey = key;
            this._isLight = isLight;
            this._strokeCol = stroke;
            this._dustCol = dust;
            this._orbRgbA = pCol || `rgb(${rgbStr})`;
            this._orbRgbB = sCol || `rgb(${rgbStr})`;
            this._orbACache = null;
            this._orbBCache = null;
            this._ringCache = null;
            for (let i = 0; i < this.spec.shapes.length; i++) {
                const sh = this.spec.shapes[i];
                if (sh.kind === 'icon') _getIconBitmap(sh.key, stroke);
            }
        }
    }

    _buildOrb(color, alpha) {
        const cv = document.createElement('canvas');
        cv.width = 192;
        cv.height = 192;
        const c = cv.getContext('2d');
        c.fillStyle = _parseCssColor(color);
        c.globalAlpha = alpha;
        const g = c.createRadialGradient(96, 96, 0, 96, 96, 96);
        g.addColorStop(0, _parseCssColor(color));
        g.addColorStop(1, 'rgba(0,0,0,0)');
        c.clearRect(0, 0, 192, 192);
        c.fillStyle = g;
        c.fillRect(0, 0, 192, 192);
        return cv;
    }

    _tick(now) {
        if (this._destroyed || !this.host?.isConnected) {
            this.destroy();
            return;
        }
        if (document.hidden || document.body.classList.contains('aria-hub-open')) {
            this._rafId = requestAnimationFrame(this._tick);
            return;
        }
        /* 环境层本身为 16s–96s 极慢漂移呼吸，30fps（~33ms）视觉与 300fps 完全无差，大幅释放 CPU/GPU */
        if (now - this._lastDrawTs >= 32) {
            this._lastDrawTs = now;
            this._draw(now);
        }
        this._rafId = requestAnimationFrame(this._tick);
    }

    _draw(now) {
        const ctx = this.ctx;
        if (!ctx) return;
        this._refreshColors(false);
        const w = this._w;
        const h = this._h;
        const dpr = this._dpr;
        const t = (now - this._startTs) * 0.001;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);

        /* 1. 双团慢呼吸光晕 */
        if (!this._orbACache) this._orbACache = this._buildOrb(this._orbRgbA, this._isLight ? 0.16 : 0.28);
        if (!this._orbBCache) this._orbBCache = this._buildOrb(this._orbRgbB, this._isLight ? 0.13 : 0.24);
        const orbSize = Math.max(320, Math.min(680, w * 0.46));
        const pA = 0.5 - 0.5 * Math.cos((t / 18) * Math.PI);
        const sA = 0.94 + pA * 0.14;
        ctx.globalAlpha = 0.62 + pA * 0.30;
        const ax = (this.spec.orbA.x * 0.01 + pA * 0.06) * w;
        const ay = (this.spec.orbA.y * 0.01 - pA * 0.04) * h;
        ctx.drawImage(this._orbACache, ax - orbSize * sA * 0.5, ay - orbSize * sA * 0.5, orbSize * sA, orbSize * sA);

        const pB = 0.5 + 0.5 * Math.cos(((t + 7) / 23) * Math.PI);
        const sB = 0.94 + pB * 0.14;
        ctx.globalAlpha = 0.62 + pB * 0.30;
        const bx = (this.spec.orbB.x * 0.01 + pB * 0.06) * w;
        const by = (this.spec.orbB.y * 0.01 - pB * 0.04) * h;
        ctx.drawImage(this._orbBCache, bx - orbSize * sB * 0.5, by - orbSize * sB * 0.5, orbSize * sB, orbSize * sB);

        /* 2. 建筑取景框 + 慢旋精密天文细弧 */
        const sx = w / 1600;
        const sy = h / 900;
        const frameScale = Math.max(sx, sy);
        const ox = (w - 1600 * frameScale) * 0.5;
        const oy = (h - 900 * frameScale) * 0.5;
        ctx.save();
        ctx.translate(ox, oy);
        ctx.scale(frameScale, frameScale);
        ctx.strokeStyle = this._strokeCol;
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.22;
        ctx.beginPath();
        ctx.moveTo(72, 96); ctx.lineTo(72, 72); ctx.lineTo(96, 72);
        ctx.moveTo(1528, 96); ctx.lineTo(1528, 72); ctx.lineTo(1504, 72);
        ctx.moveTo(72, 804); ctx.lineTo(72, 828); ctx.lineTo(96, 828);
        ctx.moveTo(1528, 804); ctx.lineTo(1528, 828); ctx.lineTo(1504, 828);
        ctx.stroke();
        ctx.globalAlpha = 0.055;
        ctx.beginPath();
        ctx.moveTo(120, 72); ctx.lineTo(1480, 72);
        ctx.moveTo(120, 828); ctx.lineTo(1480, 828);
        ctx.stroke();
        if (!this._ringCache) {
            const rc = document.createElement('canvas');
            rc.width = 760;
            rc.height = 760;
            const rctx = rc.getContext('2d');
            if (rctx) {
                rctx.translate(380, 380);
                rctx.strokeStyle = this._strokeCol;
                rctx.lineWidth = 0.7;
                rctx.setLineDash([210, 110, 38, 110]);
                rctx.beginPath();
                rctx.arc(0, 0, 365, 0, Math.PI * 2);
                rctx.stroke();
            }
            this._ringCache = rc;
        }
        ctx.save();
        ctx.translate(800, 450);
        ctx.rotate(((this.spec.rotA + (t / 64) * 360) * Math.PI) / 180);
        ctx.globalAlpha = 0.11;
        ctx.drawImage(this._ringCache, -380, -380);
        ctx.restore();
        ctx.restore();

        /* 3. 15 枚漂浮图标 + 几何线框 */
        const baseAlphaMul = this._isLight ? 0.44 : 1;
        ctx.strokeStyle = this._strokeCol;
        ctx.fillStyle = this._strokeCol;
        ctx.lineWidth = 1.15;
        for (let i = 0; i < this.spec.shapes.length; i++) {
            const sh = this.spec.shapes[i];
            const grow = Math.max(0, Math.min(1, (t - sh.inkDelay) / sh.growDur));
            if (grow <= 0.01) continue;
            const orbitPhase = ((t + sh.delay) / sh.dur) % 1;
            const sway = Math.sin(orbitPhase * Math.PI * 2);
            const px = (sh.x * 0.01) * w + sh.dx * sway;
            const py = (sh.y * 0.01) * h + sh.dy * sway;
            const rot = ((sh.rot + orbitPhase * 360) * Math.PI) / 180;
            const breathe = sh.kind === 'icon' ? (0.76 + 0.24 * Math.sin(((t + sh.delay) / sh.breathe) * Math.PI * 2)) : 1;
            ctx.globalAlpha = sh.op * grow * breathe * baseAlphaMul;
            ctx.save();
            ctx.translate(px, py);
            ctx.rotate(rot);
            const hs = sh.size * 0.5;
            if (sh.kind === 'icon') {
                const rec = _getIconBitmap(sh.key, this._strokeCol);
                if (rec && rec.ready && rec.img) {
                    ctx.drawImage(rec.img, -hs, -hs, sh.size, sh.size);
                }
            } else if (sh.kind === 'circle') {
                ctx.beginPath();
                ctx.arc(0, 0, hs * 0.85, 0, Math.PI * 2);
                if (sh.filled) ctx.fill(); else ctx.stroke();
            } else if (sh.kind === 'square') {
                if (sh.filled) ctx.fillRect(-hs * 0.72, -hs * 0.72, sh.size * 0.72, sh.size * 0.72);
                else ctx.strokeRect(-hs * 0.72, -hs * 0.72, sh.size * 0.72, sh.size * 0.72);
            } else if (sh.kind === 'triangle') {
                ctx.beginPath();
                ctx.moveTo(0, -hs * 0.8);
                ctx.lineTo(hs * 0.75, hs * 0.65);
                ctx.lineTo(-hs * 0.75, hs * 0.65);
                ctx.closePath();
                if (sh.filled) ctx.fill(); else ctx.stroke();
            } else {
                const arm = hs * 0.65;
                ctx.beginPath();
                ctx.moveTo(-arm, 0); ctx.lineTo(arm, 0);
                ctx.moveTo(0, -arm); ctx.lineTo(0, arm);
                ctx.stroke();
            }
            ctx.restore();
        }

        /* 4. 18 枚漂浮星尘 */
        ctx.fillStyle = this._dustCol;
        for (let i = 0; i < this.spec.dust.length; i++) {
            const d = this.spec.dust[i];
            const phase = ((t + d.delay) / d.dur) % 2;
            const u = phase <= 1 ? phase : 2 - phase;
            const dx = 10 * u;
            const dy = -24 * u;
            const op = d.op * (0.55 + 0.45 * Math.sin(u * Math.PI));
            ctx.globalAlpha = op * baseAlphaMul;
            ctx.beginPath();
            ctx.arc((d.x * 0.01) * w + dx, (d.y * 0.01) * h + dy, d.size * 0.5, 0, Math.PI * 2);
            ctx.fill();
        }

        /* 5. 预烘焙静态胶片颗粒挂到独立静态层（只写入一次） */
        if (!this._grainApplied && this._grainEl) {
            const gUrl = _ensureGrainDataUrl();
            if (gUrl) {
                this._grainEl.style.backgroundImage = `url("${gUrl}")`;
                this._grainApplied = true;
            }
        }
        ctx.globalAlpha = 1;
    }

    destroy() {
        this._destroyed = true;
        if (this._rafId) {
            cancelAnimationFrame(this._rafId);
            this._rafId = 0;
        }
        if (this._ro) {
            try { this._ro.disconnect(); } catch (_e) { /* 断开忽略 */ }
            this._ro = null;
        }
        if (this._grainEl) {
            this._grainEl.remove();
            this._grainEl = null;
        }
        if (this.canvas) {
            this.canvas.width = 0;
            this.canvas.height = 0;
            this.canvas.remove();
            this.canvas = null;
        }
    }
}
