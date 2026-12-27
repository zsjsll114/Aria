/* 机械诗 · 刻度乐章。纸张、刻度和齿轮烘焙在各自的离屏画布上。 */
const TWO_PI = Math.PI * 2;

// CSS 图框和机芯共享同一个坐标系，不能用窗口 vh 猜缩略预览的尺寸。
export function plateBounds(w, h, preview = false) {
    const compact = h < 440 || preview;
    const top = preview ? 10 : Math.min(Math.max(110, Math.round(h * 0.132)), Math.round(h * 0.30));
    const bottom = preview ? 10 : Math.min(Math.max(118, Math.round(h * 0.165)), Math.round(h * 0.32));
    const left = preview ? 10 : Math.min(Math.max(68, Math.round(w * 0.05)), Math.round(w * 0.19));
    const right = preview ? 10 : Math.min(Math.max(72, Math.round(w * 0.055)), Math.round(w * 0.19));
    const fieldHeight = Math.max(1, h - top - bottom - (compact ? 0 : 62));
    const stacked = w - left - right < 620 && fieldHeight > 280;
    const watchHeight = stacked ? Math.round(Math.min(fieldHeight * 0.34, (w - left - right) * 0.58)) : 0;
    return { top, bottom, left, right, compact, stacked, watchHeight, fieldHeight };
}

function circle(ctx, r, color, width = 1, x = 0, y = 0) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TWO_PI);
    if (width) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke();
    } else {
        ctx.fillStyle = color;
        ctx.fill();
    }
}

function jewel(ctx, x, y, r, theme) {
    circle(ctx, r, theme.paperA, 0, x, y);
    circle(ctx, r, theme.inkMuted, 1, x, y);
    circle(ctx, r * 0.74, theme.accentSoft, 0, x, y);
    circle(ctx, r * 0.48, theme.accent, 0, x, y);
    circle(ctx, r * 0.16, theme.emotionInk, 0, x - r * 0.15, y - r * 0.16);
}

export class HorologyCanvasRenderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = null;
        this.w = 800;
        this.h = 600;
        this.dpr = 1;
        this._phase = 0;
        this.box = plateBounds(this.w, this.h);
        this._plateCanvas = null;
        this._plateKey = '';
        this._grainPat = null;
        this._grainKey = '';
        this._wheelCache = new Map();
    }

    init() {
        if (!this.canvas) return false;
        this.ctx = this.canvas.getContext('2d', { alpha: false });
        return Boolean(this.ctx);
    }

    resize(w, h, maxDpr = 1.5, preview = false) {
        if (!this.canvas) return;
        this.dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
        this.w = Math.max(1, Math.round(w));
        this.h = Math.max(1, Math.round(h));
        this.box = plateBounds(this.w, this.h, preview);
        const pw = Math.round(this.w * this.dpr);
        const ph = Math.round(this.h * this.dpr);
        if (this.canvas.width !== pw || this.canvas.height !== ph) {
            this.canvas.width = pw;
            this.canvas.height = ph;
            this._plateKey = '';
            this._wheelCache.clear();
        }
        return this.box;
    }

    _ensureGrain(octx, theme) {
        if (typeof document === 'undefined') return null;
        const key = `${theme.isLight ? 'L' : 'D'}|${theme.grainAlpha}`;
        if (this._grainPat && this._grainKey === key) return this._grainPat;
        const sz = 128;
        const c = document.createElement('canvas');
        c.width = sz;
        c.height = sz;
        const gctx = c.getContext('2d');
        if (!gctx) return null;
        const img = gctx.createImageData(sz, sz);
        const d = img.data;
        let s = 202612;
        const aMax = Math.round(255 * (theme.grainAlpha || 0.04));
        for (let i = 0; i < d.length; i += 4) {
            s = (s * 1664525 + 1013904223) >>> 0;
            const v = (s >>> 24) & 255;
            const tone = theme.isLight ? (v > 128 ? 255 : 28) : (v > 128 ? 245 : 0);
            d[i] = tone; d[i + 1] = tone; d[i + 2] = tone;
            d[i + 3] = Math.round(((s >>> 16) & 255) / 255 * aMax);
        }
        gctx.putImageData(img, 0, 0);
        this._grainPat = octx.createPattern(c, 'repeat');
        this._grainKey = key;
        return this._grainPat;
    }

    /* 离屏预烘焙：博物馆档案制图纸底面 + 精细工程比例尺边框 + 尼尔/瑞士印刷对位十字 */
    _ensurePaperPlate(theme) {
        const key = `${this.w}x${this.h}|${this.box.top}|${theme.key}|${this.dpr.toFixed(2)}`;
        if (this._plateCanvas && this._plateKey === key) return this._plateCanvas;
        if (typeof document === 'undefined') return null;

        const off = this._plateCanvas || document.createElement('canvas');
        off.width = Math.max(2, Math.round(this.w * this.dpr));
        off.height = Math.max(2, Math.round(this.h * this.dpr));
        const octx = off.getContext('2d', { alpha: false });
        if (!octx) return null;

        const w = this.w;
        const h = this.h;
        octx.save();
        octx.scale(this.dpr, this.dpr);

        // 1. 档案纸张/阳极板微暖柔和光照
        const bg = octx.createRadialGradient(w * 0.42, h * 0.36, Math.min(w, h) * 0.08, w * 0.5, h * 0.5, Math.max(w, h) * 0.82);
        bg.addColorStop(0, theme.paperA);
        bg.addColorStop(1, theme.paperB);
        octx.fillStyle = bg;
        octx.fillRect(0, 0, w, h);

        const pat = this._ensureGrain(octx, theme);
        if (pat) {
            octx.fillStyle = pat;
            octx.fillRect(0, 0, w, h);
        }

        // 2. 精密制图外图框（Engineering Drawing Border）+ 黄金辅助虚线（避让右上按钮与右侧 0.0s 偏移胶囊）
        const { left: mL, right: mR, top: mTop, bottom, compact } = this.box;
        const mBot = h - bottom;
        const bw = w - mL - mR;
        const bh = mBot - mTop;

        octx.strokeStyle = theme.draftLine;
        octx.lineWidth = 1;
        octx.strokeRect(mL + 0.5, mTop + 0.5, bw, bh);

        if (!compact) {
            // 图签与底栏。轮廓避开正文，不让斜线和粗分隔线穿过字。
            octx.beginPath();
            octx.moveTo(mL, mTop + 34); octx.lineTo(w - mR, mTop + 34);
            octx.moveTo(mL, mBot - 28); octx.lineTo(w - mR, mBot - 28);
            octx.stroke();
            octx.beginPath();
            for (let i = 0; i <= 40; i++) {
                const y = mTop + 34 + (i / 40) * (bh - 62);
                const len = i % 5 === 0 ? 10 : 4;
                octx.moveTo(mL, y); octx.lineTo(mL + len, y);
                octx.moveTo(w - mR, y); octx.lineTo(w - mR - len, y);
            }
            octx.stroke();
            octx.beginPath();
            for (let x = w - mR - bw * 0.25; x < w - mR - 25; x += 7) {
                octx.moveTo(x, mBot - 4);
                octx.lineTo(x + 20, mBot - 24);
            }
            octx.strokeStyle = theme.hatchLine;
            octx.stroke();
        }

        // 四角印刷级裁切对位十字 + 实心角标
        octx.strokeStyle = theme.draftStrong;
        octx.lineWidth = 1.1;
        octx.beginPath();
        const pts = [[mL, mTop], [w - mR, mTop], [mL, mBot], [w - mR, mBot]];
        for (const [cx, cy] of pts) {
            octx.moveTo(cx - 7, cy); octx.lineTo(cx + 7, cy);
            octx.moveTo(cx, cy - 7); octx.lineTo(cx, cy + 7);
        }
        octx.stroke();

        octx.restore();
        this._plateCanvas = off;
        this._plateKey = key;
        return off;
    }

    /* 离屏预烘焙：专利制表图纸风技术齿圈（单色精绘齿廓 + 虚线分度圆 + 45° 剖面斜线，绝非卡通金属球） */
    _ensureBlueprintWheel(teeth, pitchR, spokes, theme, withHatch = true) {
        if (typeof document === 'undefined') return null;
        const rQ = Math.max(8, Math.round(pitchR));
        const key = `${teeth}|${rQ}|${spokes}|${withHatch ? 1 : 0}|${theme.key}|${this.dpr.toFixed(2)}`;
        let entry = this._wheelCache.get(key);
        if (entry) return entry;
        if (this._wheelCache.size > 12) this._wheelCache.clear();

        const mod = (rQ * 2) / teeth;
        const rOut = rQ + mod * 0.78;
        const rRoot = rQ - mod * 0.96;
        const rInner = rRoot * 0.84;
        const rHub = rRoot * 0.24;
        const half = Math.ceil(rOut + 22);
        const size = half * 2;

        const off = document.createElement('canvas');
        off.width = Math.max(2, Math.ceil(size * this.dpr));
        off.height = Math.max(2, Math.ceil(size * this.dpr));
        const sctx = off.getContext('2d');
        if (!sctx) return null;

        sctx.save();
        sctx.scale(this.dpr, this.dpr);
        sctx.translate(half, half);

        // 1. 构建精确渐开线齿廓 + 镂空轮辐（evenodd）
        sctx.beginPath();
        const step = TWO_PI / teeth;
        for (let i = 0; i < teeth; i++) {
            const a0 = i * step;
            const a1 = a0 + step * 0.18;
            const a2 = a0 + step * 0.30;
            const a3 = a0 + step * 0.56;
            const a4 = a0 + step * 0.68;
            const x0 = Math.cos(a0) * rRoot;
            const y0 = Math.sin(a0) * rRoot;
            if (i === 0) sctx.moveTo(x0, y0);
            else sctx.lineTo(x0, y0);
            sctx.lineTo(Math.cos(a1) * rRoot, Math.sin(a1) * rRoot);
            sctx.lineTo(Math.cos(a2) * rOut, Math.sin(a2) * rOut);
            sctx.lineTo(Math.cos(a3) * rOut, Math.sin(a3) * rOut);
            sctx.lineTo(Math.cos(a4) * rRoot, Math.sin(a4) * rRoot);
        }
        sctx.closePath();

        if (rInner > rHub + 10) {
            const spA = TWO_PI / spokes;
            const gapH = spA * 0.41;
            for (let s = 0; s < spokes; s++) {
                const cA = s * spA;
                const aS = cA - gapH;
                const aE = cA + gapH;
                sctx.moveTo(Math.cos(aS) * rInner, Math.sin(aS) * rInner);
                sctx.arc(0, 0, rInner, aS, aE, false);
                sctx.lineTo(Math.cos(aE) * (rHub * 1.32), Math.sin(aE) * (rHub * 1.32));
                sctx.arc(0, 0, rHub * 1.32, aE, aS, true);
                sctx.closePath();
            }
        }

        // 极淡档案图纸底色填充 + 锐利制图针管笔轮廓线（必须在 withHatch beginPath 前描边！）
        sctx.fillStyle = theme.paperA;
        sctx.fill('evenodd');
        const metal = sctx.createLinearGradient(-rQ, -rQ, rQ, rQ);
        metal.addColorStop(0, theme.draftStrong);
        metal.addColorStop(0.22, theme.accentSoft);
        metal.addColorStop(0.42, theme.draftFill);
        metal.addColorStop(0.59, theme.draftStrong);
        metal.addColorStop(0.84, theme.draftFill);
        metal.addColorStop(1, theme.inkDim);
        sctx.fillStyle = metal;
        sctx.fill('evenodd');
        sctx.strokeStyle = theme.inkMuted;
        sctx.lineWidth = 1.15;
        sctx.stroke();

        // 45° 专利工程剖面平行斜线（严密裁剪在齿环与轮辐内部）
        if (withHatch) {
            sctx.save();
            sctx.clip('evenodd');
            sctx.beginPath();
            for (let x = -rOut * 2.4; x <= rOut * 1.2; x += 5) {
                sctx.moveTo(x, -rOut * 1.1);
                sctx.lineTo(x + rOut * 1.3, rOut * 1.1);
            }
            sctx.strokeStyle = theme.hatchLine;
            sctx.lineWidth = 0.85;
            sctx.stroke();
            sctx.restore();
        }

        // 2. 虚线分度圆（Pitch Circle — 真实机械制图灵魂！）
        sctx.save();
        sctx.setLineDash([5, 5]);
        sctx.beginPath();
        sctx.arc(0, 0, rQ, 0, TWO_PI);
        sctx.strokeStyle = theme.draftLine;
        sctx.lineWidth = 0.9;
        sctx.stroke();
        sctx.restore();

        // 凹刻双线与轮辐铆钉。只烘焙一次，不在每帧重描齿廓。
        circle(sctx, rRoot * 0.98, theme.draftStrong);
        circle(sctx, rInner * 1.04, theme.draftStrong);
        circle(sctx, rHub * 1.15, theme.inkMuted);
        if (rQ > 48) {
            for (let i = 0; i < spokes; i++) {
                const theta = TWO_PI * (i + 0.5) / spokes;
                const x = Math.cos(theta) * rRoot * 0.91;
                const y = Math.sin(theta) * rRoot * 0.91;
                circle(sctx, rQ * 0.024, theme.paperB, 0, x, y);
                circle(sctx, rQ * 0.024, theme.inkMuted, 1, x, y);
            }
        }
        jewel(sctx, 0, 0, rHub * 0.68, theme);

        sctx.restore();
        entry = { canvas: off, half, size };
        this._wheelCache.set(key, entry);
        return entry;
    }

    _chapterRing(r, theme, low) {
        const key = ['chapter', theme.key, r, this.dpr, low].join('|');
        if (this._wheelCache.has(key)) return this._wheelCache.get(key);
        if (this._wheelCache.size > 12) this._wheelCache.clear();
        const off = document.createElement('canvas');
        const half = r + 6;
        off.width = off.height = Math.ceil(half * 2 * this.dpr);
        const ctx = off.getContext('2d');
        if (!ctx) return null;
        ctx.scale(this.dpr, this.dpr);
        ctx.translate(half, half);
        circle(ctx, r * 0.99, theme.draftFill, 0);
        circle(ctx, r, theme.draftStrong);
        circle(ctx, r * 0.975, theme.draftLine);
        circle(ctx, r * 0.842, theme.draftStrong);
        circle(ctx, r * 0.825, theme.draftLine);
        // 同心章环：12 个楔形时标，60 个分标，外圈细分刻度。
        const fine = !low && r > 104;
        const n = fine ? 240 : 60;
        for (let i = 0; i < n; i++) {
            const major = i % (n / 12) === 0;
            const minute = i % (n / 60) === 0;
            const tick = major ? 0.10 : (minute ? 0.05 : 0.023);
            ctx.fillStyle = major ? theme.inkMuted : (minute ? theme.draftStrong : theme.draftLine);
            const width = major ? Math.max(1.7, r * 0.018) : 1;
            ctx.fillRect(-width / 2, -r * 0.96, width, r * tick);
            ctx.rotate(TWO_PI / n);
        }
        if (fine) {
            // 交织车花纹位于最深层。所有主题共用几何，墨色取自当前机芯涂装。
            ctx.beginPath();
            for (let j = 0; j < 16; j++) {
                const a = j * TWO_PI / 16;
                ctx.moveTo(Math.cos(a) * r * 0.80, Math.sin(a) * r * 0.80);
                ctx.ellipse(0, 0, r * 0.80, r * 0.61, a, 0, TWO_PI);
            }
            ctx.strokeStyle = theme.hatchLine;
            ctx.lineWidth = 0.64;
            ctx.stroke();
        }
        const plate = { canvas: off, half, size: half * 2 };
        this._wheelCache.set(key, plate);
        return plate;
    }

    _wheel(teeth, r, spokes, theme, hatch, x, y, angle) {
        const wheel = this._ensureBlueprintWheel(teeth, r, spokes, theme, hatch);
        if (!wheel) return;
        const ctx = this.ctx;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.drawImage(wheel.canvas, -wheel.half, -wheel.half, wheel.size, wheel.size);
        ctx.restore();
    }

    _bridge(x1, y1, x2, y2, width, theme) {
        const ctx = this.ctx;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        for (const [size, ink] of [[width + 2, theme.inkMuted], [width, theme.paperA], [width * 0.7, theme.accentSoft], [1, theme.draftStrong]]) {
            ctx.lineWidth = size;
            ctx.strokeStyle = ink;
            ctx.stroke();
        }
        jewel(ctx, x1, y1, width * 0.65, theme);
        jewel(ctx, x2, y2, width * 0.65, theme);
        ctx.restore();
    }

    _drawMovement(x, y, radius, state, mirror = 1) {
        const { theme, complexity, low, time, audioBass, impulse, wordProgress, movement } = state;
        const r = Math.floor(radius);
        if (r < 20) return;
        const ctx = this.ctx;
        ctx.save();
        ctx.translate(x, y);
        const ring = this._chapterRing(r, theme, low);
        if (ring) ctx.drawImage(ring.canvas, -ring.half, -ring.half, ring.size, ring.size);
        const swing = Math.sin(time * 3.3) * (0.31 + 0.065 * audioBass + impulse * 0.035);
        const angle = this._phase * 0.48 * mirror;
        const detailed = complexity >= 0.7 && r >= 76;
        const width = Math.max(3, r * 0.055);
        if (movement === 'pendulum') {
            // 间奏与收束：悬摆只在留白侧摆动，轴上的小轮缓转。
            this._wheel(36, r * 0.37, 5, theme, !low, 0, -r * 0.35, angle);
            ctx.save();
            ctx.translate(0, -r * 0.35);
            ctx.rotate(swing);
            this._bridge(0, 0, 0, r * 0.86, width, theme);
            circle(ctx, r * 0.23, theme.paperA, 0, 0, r * 0.86);
            this._wheel(28, r * 0.225, 6, theme, false, 0, r * 0.86, -angle);
            ctx.restore();
        } else {
            // 双轮用同一模数。阶梯句转为纵向擒纵，主歌采用斜向开芯。
            const upright = movement === 'escapement';
            const tilt = upright ? Math.PI / 2 : (mirror === 1 ? 2.30 : Math.PI - 2.30);
            const main = r * (complexity < 0.35 ? 0.65 : 0.478);
            const small = main * 24 / 44;
            const ax = -Math.cos(tilt) * (complexity < 0.35 ? 0 : r * 0.20);
            const ay = -Math.sin(tilt) * (complexity < 0.35 ? 0 : r * 0.20);
            const bx = ax + Math.cos(tilt) * (main + small);
            const by = ay + Math.sin(tilt) * (main + small);
            if (complexity >= 0.95 && !low && r > 100) {
                // 透过桥板能看到的第三枚轮，偏置在相反一侧。
                const q = upright ? 2.63 : tilt + 1.49;
                this._wheel(18, main * 18 / 44, 4, theme, false,
                    ax + Math.cos(q) * main * 62 / 44, ay + Math.sin(q) * main * 62 / 44, -angle * 44 / 18);
            }
            this._wheel(44, main, upright ? 8 : 6, theme, !low, ax, ay, angle);
            if (complexity >= 0.35) {
                // 齿顶相位以啮合线为基准，接触点保持相反的切向运动。
                const pinion = tilt + Math.PI + (tilt - angle) * 44 / 24 - TWO_PI * 0.36 / 24;
                this._wheel(24, small, 5, theme, false, bx, by, pinion);
                if (detailed) {
                    ctx.beginPath();
                    for (let i = 0; i <= 112; i++) {
                        const t = i / 112;
                        const a = t * 4 * TWO_PI + swing;
                        const sr = small * (0.13 + t * (0.52 + swing * 0.12));
                        const sx = bx + Math.cos(a) * sr, sy = by + Math.sin(a) * sr;
                        if (i) ctx.lineTo(sx, sy);
                        else ctx.moveTo(sx, sy);
                    }
                    ctx.strokeStyle = theme.accent;
                    ctx.lineWidth = 1.1;
                    ctx.stroke();
                    this._bridge(ax, ay, upright ? -r * 0.64 : r * 0.62, upright ? -r * 0.52 : r * 0.46, width, theme);
                    if (complexity >= 1.18 && !low) this._bridge(bx, by, -r * 0.62, -r * 0.48, width * 0.72, theme);
                }
            }
        }

        // 每句走完一周，句尾停针。表针和刻度读取同一个歌词时钟，不靠动画帧计时。
        if (detailed && !low) {
            let last = -1;
            for (const marker of state.markers || []) {
                if (!marker.strong && marker.at - last < 0.018) continue;
                last = marker.at;
                const theta = marker.at * TWO_PI;
                const color = marker.at <= wordProgress ? theme.accent : theme.inkMuted;
                circle(ctx, marker.strong ? 3.2 : 1.65, color, 0,
                    Math.sin(theta) * r * 0.884, -Math.cos(theta) * r * 0.884);
            }
        }
        const sweep = wordProgress * TWO_PI;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.985, -Math.PI / 2, -Math.PI / 2 + sweep);
        ctx.lineWidth = Math.max(1.65, r * 0.014);
        ctx.strokeStyle = theme.accent;
        ctx.stroke();
        ctx.rotate(sweep);
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.97);
        ctx.lineTo(width * 0.22, 0);
        ctx.lineTo(0, r * 0.23);
        ctx.lineTo(-width * 0.22, 0);
        ctx.closePath();
        ctx.fillStyle = theme.accent;
        ctx.fill();
        circle(ctx, width * 0.46, theme.accent, 1.7, 0, r * 0.22);
        jewel(ctx, 0, 0, width * 0.83, theme);
        ctx.restore();
    }

    render(state) {
        const { dt, theme, complexity, audioBass, impulse, progress, side } = state;
        const ctx = this.ctx;
        if (!ctx || !theme) return;
        const { left, right, top, bottom, fieldHeight, watchHeight, compact, stacked } = this.box;
        const bw = this.w - left - right;
        const y0 = top + (compact ? 0 : 34);
        this._phase += dt * (0.18 + audioBass * 0.44 + impulse * 0.82);
        ctx.save();
        ctx.scale(this.dpr, this.dpr);
        const plate = this._ensurePaperPlate(theme);
        if (plate) ctx.drawImage(plate, 0, 0, this.w, this.h);
        else {
            ctx.fillStyle = theme.paperA;
            ctx.fillRect(0, 0, this.w, this.h);
        }
        if (complexity > 0.06) {
            const cy = y0 + fieldHeight / 2;
            // 换侧不从歌词上横穿；所有机芯都被约束在排版留出的区域。
            if (stacked) {
                this._drawMovement(left + bw / 2, y0 + watchHeight / 2, watchHeight * 0.44, state);
            } else if (side === 0) {
                const radius = Math.min(bw * 0.17, fieldHeight * 0.44);
                ctx.save();
                ctx.beginPath();
                ctx.rect(left, y0, bw, fieldHeight);
                ctx.clip();
                this._drawMovement(left, cy, radius, state, -1);
                ctx.translate(left * 2 + bw, 0);
                ctx.scale(-1, 1);
                this._drawMovement(left, cy, radius, state, -1);
                ctx.restore();
            } else {
                const cx = left + bw * (0.5 + side * 0.295);
                this._drawMovement(cx, cy, Math.min(bw * 0.171, fieldHeight * 0.448), state, side);
            }
        }
        if (!compact) {
            const y = this.h - bottom - 28;
            const x = left + bw * progress;
            ctx.fillStyle = theme.accent;
            ctx.fillRect(left, y - 1, x - left, 2);
            ctx.fillRect(x - 1, y - 4, 2, 8);
        }
        ctx.restore();
    }

    destroy() {
        this.ctx = null;
        if (this._plateCanvas) {
            this._plateCanvas.width = 0;
            this._plateCanvas.height = 0;
            this._plateCanvas = null;
        }
        for (const e of this._wheelCache.values()) {
            if (e?.canvas) { e.canvas.width = 0; e.canvas.height = 0; }
        }
        this._wheelCache.clear();
        this._plateKey = '';
        this._grainPat = null;
    }
}
