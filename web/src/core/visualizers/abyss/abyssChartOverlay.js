/* ============================================================
 * abyssChartOverlay.js — 「星渊 · Abyss」天文轨道星图 × 深空测绘光学叠层
 *
 * 叠加于 WebGL2 体积光线步进深空/深海之上：
 *   1. 随天体主焦同步偏移的双环精密星图轨道、倾角刻度与实时音频频谱脉冲环；
 *   2. 连接轨道焦点与歌词视区的细微激光星座引导线与坐标十字准星；
 *   3. 逐词点亮与情感词爆发时激射的光子/深海生物荧光星屑火花。
 * ============================================================ */

function rgba(arr, a = 1) {
    return `rgba(${Math.round(arr[0] * 255)}, ${Math.round(arr[1] * 255)}, ${Math.round(arr[2] * 255)}, ${a})`;
}

export class AbyssChartOverlay {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = null;
        this.w = 800;
        this.h = 600;
        this.dpr = 1;
        this._sparks = [];
        this._rings = [];
    }

    init() {
        if (!this.canvas) return false;
        this.ctx = this.canvas.getContext('2d');
        return Boolean(this.ctx);
    }

    resize(w, h, maxDpr = 1.5) {
        if (!this.canvas) return;
        this.dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
        this.w = Math.max(1, Math.round(w));
        this.h = Math.max(1, Math.round(h));
        const pw = Math.round(this.w * this.dpr);
        const ph = Math.round(this.h * this.dpr);
        if (this.canvas.width !== pw || this.canvas.height !== ph) {
            this.canvas.width = pw;
            this.canvas.height = ph;
        }
    }

    emitBurst(nx, ny, isEmotion = false) {
        const cx = nx * this.w;
        const cy = ny * this.h;
        const count = isEmotion ? 18 : 8;
        for (let i = 0; i < count; i++) {
            const a = Math.random() * Math.PI * 2;
            const spd = 40 + Math.random() * (isEmotion ? 210 : 120);
            this._sparks.push({
                x: cx,
                y: cy,
                vx: Math.cos(a) * spd,
                vy: Math.sin(a) * spd,
                r: isEmotion ? (1.8 + Math.random() * 2.8) : (1.1 + Math.random() * 1.9),
                life: 1.0,
                decay: 0.75 + Math.random() * 0.65,
                isEmotion,
            });
        }
        if (isEmotion) {
            this._rings.push({ x: cx, y: cy, r: 16, maxR: Math.min(this.w, this.h) * 0.34, life: 1.0 });
        }
        if (this._sparks.length > 90) this._sparks.splice(0, this._sparks.length - 90);
        if (this._rings.length > 6) this._rings.shift();
    }

    render({ dt, time, world, camX, camY, bass, freqBins, particles }) {
        const ctx = this.ctx;
        if (!ctx || !world) return;

        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        ctx.scale(this.dpr, this.dpr);

        const w = this.w;
        const h = this.h;
        const minDim = Math.min(w, h);
        // 天体视觉中心（与 shader 的 uCamOffset 方向对齐）
        const fx = w * (0.5 - camX * 0.24);
        const fy = h * (0.48 + camY * 0.16);
        const rMain = minDim * (0.285 + bass * 0.018);

        // 1. 精密天文双轨道环与旋转方位游标弧
        ctx.save();
        ctx.translate(fx, fy);

        ctx.beginPath();
        ctx.arc(0, 0, rMain, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(world.primary, 0.20);
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 8]);
        ctx.stroke();
        ctx.setLineDash([]);

        // 倾斜 3D 椭圆轨道投影
        ctx.save();
        ctx.rotate(-0.22 + Math.sin(time * 0.18) * 0.06);
        ctx.scale(1.42, 0.42);
        ctx.beginPath();
        ctx.arc(0, 0, rMain * 1.12, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(world.secondary, 0.28);
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();

        // 72 向微细音频频谱等离子刻度环（合批为 2 次 stroke，替代每帧 72 次独立 stroke 消除 CPU 开销）
        const binsLen = freqBins ? freqBins.length : 0;
        const stepCount = this.dpr <= 0.75 ? 36 : 72;
        ctx.beginPath();
        for (let i = 0; i < stepCount; i++) {
            if (i % 9 === 0) continue;
            const a = (i / stepCount) * Math.PI * 2 + time * 0.08;
            const binV = binsLen > 0 ? (freqBins[i % binsLen] || 0) / 255 : (0.12 + 0.08 * Math.sin(i * 0.4 + time * 2));
            const r0 = rMain * 1.06;
            const r1 = r0 + 4 + binV * 18;
            const ca = Math.cos(a), sa = Math.sin(a);
            ctx.moveTo(ca * r0, sa * r0);
            ctx.lineTo(ca * r1, sa * r1);
        }
        ctx.strokeStyle = rgba(world.primary, 0.34);
        ctx.lineWidth = 1.0;
        ctx.stroke();

        ctx.beginPath();
        for (let i = 0; i < stepCount; i += 9) {
            const a = (i / stepCount) * Math.PI * 2 + time * 0.08;
            const binV = binsLen > 0 ? (freqBins[i % binsLen] || 0) / 255 : (0.12 + 0.08 * Math.sin(i * 0.4 + time * 2));
            const r0 = rMain * 1.06;
            const r1 = r0 + 10 + binV * 18;
            const ca = Math.cos(a), sa = Math.sin(a);
            ctx.moveTo(ca * r0, sa * r0);
            ctx.lineTo(ca * r1, sa * r1);
        }
        ctx.strokeStyle = rgba(world.primary, 0.58);
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // 3 颗轨道卫星光点沿外环缓慢公转
        for (let s = 0; s < 3; s++) {
            const sa = time * (0.28 + s * 0.14) + s * 2.1;
            const sr = rMain * (1.0 + s * 0.12);
            const sx = Math.cos(sa) * sr;
            const sy = Math.sin(sa) * sr;
            ctx.beginPath();
            ctx.arc(sx, sy, 2.8, 0, Math.PI * 2);
            ctx.fillStyle = rgba(world.primary, 0.85);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(sx, sy, 8, 0, Math.PI * 2);
            ctx.strokeStyle = rgba(world.primary, 0.32);
            ctx.lineWidth = 1;
            ctx.stroke();
        }
        ctx.restore();

        // 2. 扩张冲击波光环（情感词爆发）
        for (let i = this._rings.length - 1; i >= 0; i--) {
            const rg = this._rings[i];
            rg.life -= dt * 1.1;
            if (rg.life <= 0) {
                this._rings.splice(i, 1);
                continue;
            }
            const t = 1 - rg.life;
            const curR = rg.r + (rg.maxR - rg.r) * (1 - Math.pow(1 - t, 3));
            ctx.beginPath();
            ctx.arc(rg.x, rg.y, curR, 0, Math.PI * 2);
            ctx.strokeStyle = rgba(world.primary, rg.life * 0.52);
            ctx.lineWidth = 2.0 * rg.life;
            ctx.stroke();
        }

        // 3. 光子/荧光星屑火花（去除每粒子 shadowBlur=10 CPU 高斯模糊，改用轻量双圆柔晕）
        if (particles) {
            const useGlow = this.dpr > 0.75;
            for (let i = this._sparks.length - 1; i >= 0; i--) {
                const sp = this._sparks[i];
                sp.x += sp.vx * dt;
                sp.y += sp.vy * dt;
                sp.vx *= Math.pow(0.28, dt);
                sp.vy *= Math.pow(0.28, dt);
                sp.life -= sp.decay * dt;
                if (sp.life <= 0) {
                    this._sparks.splice(i, 1);
                    continue;
                }
                const rad = sp.r * sp.life;
                if (useGlow) {
                    ctx.beginPath();
                    ctx.arc(sp.x, sp.y, rad * 2.2, 0, Math.PI * 2);
                    ctx.fillStyle = rgba(world.primary, sp.life * 0.22);
                    ctx.fill();
                }
                ctx.beginPath();
                ctx.arc(sp.x, sp.y, rad, 0, Math.PI * 2);
                ctx.fillStyle = sp.isEmotion ? '#fff8e8' : rgba(world.primary, sp.life * 0.9);
                ctx.fill();
            }
        }

        ctx.restore();
    }

    destroy() {
        this.ctx = null;
        this._sparks.length = 0;
        this._rings.length = 0;
    }
}
