/* ============================================================
 * horologyCanvas.js — 「机械诗 · Automaton」立体金属着色精密钟表机芯引擎
 *
 * 真正立体金属着色与双层纵深机械运动学（彻底告别扁平细线框）：
 *   1. 日内瓦放射太阳纹表盘（Sunburst Guilloché）+ 动态金属扫光；
 *   2. 双层深浅景深金属渐开线齿轮系：实心金属渐变齿体、倒角高光、投影阴影、
 *      烤蓝一字螺丝与红宝石轴眼，且严守真实齿比反向啮合；
 *   3. 实时驱动的曲柄连杆活塞（Crank-Slider Linkage）+ 模拟指针 VU 能量副表盘；
 *   4. 顶部中央瑞士游丝摆轮（阿基米德游丝 + 12 枚配重螺钉）+ 切行机械微火花。
 * ============================================================ */

const TWO_PI = Math.PI * 2;

function drawShadedGear(ctx, { x, y, teeth, pitchR, angle, theme, spokes = 5, detailed = true, depth = 1 }) {
    const mod = (pitchR * 2) / teeth;
    const addendum = mod * 0.85;
    const dedendum = mod * 1.05;
    const rOut = pitchR + addendum;
    const rRoot = Math.max(8, pitchR - dedendum);
    const rInner = rRoot * 0.76;
    const rHub = Math.max(8, rRoot * 0.27);
    const isLight = theme.isLight;

    ctx.save();
    ctx.translate(x, y);

    // 立体景深投影（前景齿轮投下真实微影）
    if (depth >= 1) {
        ctx.shadowColor = isLight ? 'rgba(24, 28, 36, 0.16)' : 'rgba(0, 0, 0, 0.56)';
        ctx.shadowBlur = 16;
        ctx.shadowOffsetX = 4;
        ctx.shadowOffsetY = 8;
    }

    ctx.rotate(angle);

    // 1. 构建完整渐开线齿轮闭合路径并用金属渐变着色填充
    ctx.beginPath();
    const step = TWO_PI / teeth;
    for (let i = 0; i < teeth; i++) {
        const a0 = i * step;
        const a1 = a0 + step * 0.18;
        const a2 = a0 + step * 0.30;
        const a3 = a0 + step * 0.56;
        const a4 = a0 + step * 0.68;
        const p0x = Math.cos(a0) * rRoot, p0y = Math.sin(a0) * rRoot;
        if (i === 0) ctx.moveTo(p0x, p0y);
        else ctx.lineTo(p0x, p0y);
        ctx.lineTo(Math.cos(a1) * rRoot, Math.sin(a1) * rRoot);
        ctx.lineTo(Math.cos(a2) * rOut, Math.sin(a2) * rOut);
        ctx.lineTo(Math.cos(a3) * rOut, Math.sin(a3) * rOut);
        ctx.lineTo(Math.cos(a4) * rRoot, Math.sin(a4) * rRoot);
    }
    ctx.closePath();

    // 镂空内环减切（利用 evenodd 规则在齿轮实体内部雕出镂空扇窗！）
    if (detailed && rInner > rHub + 10) {
        const spokeAng = TWO_PI / spokes;
        const gapHalf = spokeAng * 0.33;
        for (let s = 0; s < spokes; s++) {
            const cA = s * spokeAng;
            const aS = cA - gapHalf;
            const aE = cA + gapHalf;
            ctx.moveTo(Math.cos(aS) * rInner, Math.sin(aS) * rInner);
            ctx.arc(0, 0, rInner, aS, aE, false);
            ctx.lineTo(Math.cos(aE) * (rHub * 1.24), Math.sin(aE) * (rHub * 1.24));
            ctx.arc(0, 0, rHub * 1.24, aE, aS, true);
            ctx.closePath();
        }
    }

    const metalGrad = ctx.createLinearGradient(-rOut, -rOut, rOut, rOut);
    if (depth < 1) {
        metalGrad.addColorStop(0, theme.gearSecondary);
        metalGrad.addColorStop(0.5, theme.gearPrimary);
        metalGrad.addColorStop(1, theme.gearSecondary);
    } else if (isLight) {
        metalGrad.addColorStop(0, 'rgba(205, 208, 214, 0.72)');
        metalGrad.addColorStop(0.45, 'rgba(138, 144, 156, 0.56)');
        metalGrad.addColorStop(1, 'rgba(72, 76, 86, 0.68)');
    } else {
        metalGrad.addColorStop(0, theme.gearAccent);
        metalGrad.addColorStop(0.48, theme.gearPrimary);
        metalGrad.addColorStop(1, theme.gearSecondary);
    }

    ctx.fillStyle = metalGrad;
    ctx.fill('evenodd');

    // 取消投影后勾勒锐利金属倒角高光棱线
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.strokeStyle = depth >= 1 ? theme.gearAccent : theme.gearPrimary;
    ctx.lineWidth = Math.max(0.9, mod * 0.20);
    ctx.stroke();

    // 2. 机加工同心倒角装饰环与烤蓝一字微螺丝
    if (detailed && rInner > rHub + 10) {
        ctx.beginPath();
        ctx.arc(0, 0, (rRoot + rInner) * 0.5, 0, TWO_PI);
        ctx.strokeStyle = isLight ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.16)';
        ctx.lineWidth = 0.85;
        ctx.stroke();

        // 烤蓝钢微螺丝点缀于辐条根部
        if (depth >= 1) {
            for (let s = 0; s < spokes; s++) {
                const sa = (s + 0.5) * (TWO_PI / spokes);
                const bx = Math.cos(sa) * ((rHub + rInner) * 0.54);
                const by = Math.sin(sa) * ((rHub + rInner) * 0.54);
                ctx.beginPath();
                ctx.arc(bx, by, Math.max(2.1, mod * 0.42), 0, TWO_PI);
                ctx.fillStyle = isLight ? '#2d4b7a' : '#4a7ec7';
                ctx.fill();
            }
        }
    }

    // 3. 中心黄铜/铑银套圈与光泽红宝石轴眼 (Ruby Jewel Bearing)
    ctx.beginPath();
    ctx.arc(0, 0, rHub * 0.84, 0, TWO_PI);
    ctx.fillStyle = isLight ? 'rgba(42, 46, 54, 0.72)' : 'rgba(8, 10, 14, 0.85)';
    ctx.fill();
    ctx.strokeStyle = theme.gearAccent;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    const rubyR = Math.max(3.4, rHub * 0.46);
    const rubyG = ctx.createRadialGradient(-rubyR * 0.3, -rubyR * 0.3, rubyR * 0.1, 0, 0, rubyR);
    rubyG.addColorStop(0, '#ff8aa8');
    rubyG.addColorStop(0.55, theme.ruby);
    rubyG.addColorStop(1, '#4a0c18');
    ctx.beginPath();
    ctx.arc(0, 0, rubyR, 0, TWO_PI);
    ctx.fillStyle = rubyG;
    ctx.fill();

    ctx.restore();
}

function drawBalanceWheel(ctx, { x, y, radius, swingAngle, theme }) {
    ctx.save();
    ctx.translate(x, y);

    // 陀飞轮金桥横梁 (Tourbillon Bridge Cock)
    ctx.beginPath();
    ctx.moveTo(-radius * 1.48, 0);
    ctx.lineTo(radius * 1.48, 0);
    ctx.strokeStyle = theme.gearPrimary;
    ctx.lineWidth = 5.5;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.strokeStyle = theme.gearAccent;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // 阿基米德游丝弹簧 (Hairspring)
    ctx.beginPath();
    const turns = 4.6;
    const steps = 80;
    const breathe = 1 + Math.sin(swingAngle) * 0.09;
    for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const a = t * turns * TWO_PI + swingAngle * 0.35;
        const r = (radius * 0.14) + t * (radius * 0.50) * breathe;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = theme.gearAccent;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.rotate(swingAngle);
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, TWO_PI);
    ctx.strokeStyle = theme.gearAccent;
    ctx.lineWidth = 3.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.84, 0, TWO_PI);
    ctx.strokeStyle = theme.gearPrimary;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    for (let s = 0; s < 3; s++) {
        const a = (s / 3) * TWO_PI;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * radius * 0.86, Math.sin(a) * radius * 0.86);
        ctx.strokeStyle = theme.gearAccent;
        ctx.lineWidth = 2.4;
        ctx.stroke();
    }
    for (let k = 0; k < 12; k++) {
        const a = (k / 12) * TWO_PI;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * radius, Math.sin(a) * radius);
        ctx.lineTo(Math.cos(a) * (radius + 6.5), Math.sin(a) * (radius + 6.5));
        ctx.strokeStyle = theme.gearAccent;
        ctx.lineWidth = 2.0;
        ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(0, 0, 6.2, 0, TWO_PI);
    ctx.fillStyle = theme.ruby;
    ctx.fill();
    ctx.restore();
}

function drawAnalogGauge(ctx, { x, y, radius, level, label, theme }) {
    ctx.save();
    ctx.translate(x, y);

    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, TWO_PI);
    ctx.fillStyle = theme.isLight ? 'rgba(244, 240, 232, 0.82)' : 'rgba(10, 12, 18, 0.65)';
    ctx.fill();
    ctx.strokeStyle = theme.gearAccent;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    for (let i = 0; i <= 12; i++) {
        const a = Math.PI * 0.78 + (i / 12) * Math.PI * 1.44;
        const major = i % 3 === 0;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (radius * 0.72), Math.sin(a) * (radius * 0.72));
        ctx.lineTo(Math.cos(a) * (radius * (major ? 0.90 : 0.83)), Math.sin(a) * (radius * (major ? 0.90 : 0.83)));
        ctx.strokeStyle = i >= 10 ? theme.ruby : theme.gearAccent;
        ctx.lineWidth = major ? 1.5 : 0.9;
        ctx.stroke();
    }

    // 实时音能指针
    const needleA = Math.PI * 0.78 + Math.min(1, Math.max(0, level)) * Math.PI * 1.44;
    ctx.beginPath();
    ctx.moveTo(-Math.cos(needleA) * radius * 0.22, -Math.sin(needleA) * radius * 0.22);
    ctx.lineTo(Math.cos(needleA) * radius * 0.76, Math.sin(needleA) * radius * 0.76);
    ctx.strokeStyle = theme.ruby;
    ctx.lineWidth = 2.0;
    ctx.lineCap = 'round';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, 3.6, 0, TWO_PI);
    ctx.fillStyle = theme.gearAccent;
    ctx.fill();

    ctx.fillStyle = theme.hudInk;
    ctx.font = '600 8px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, 0, radius * 0.56);
    ctx.restore();
}

export class HorologyCanvasRenderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = null;
        this.w = 800;
        this.h = 600;
        this.dpr = 1;
        this._phase = 0;
        this._sparks = [];
        this._gearCache = new Map();
        this._gaugeCache = new Map();
        this._bgGrad = null;
        this._bgGradKey = '';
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
            this._bgGrad = null;
            this._bgGradKey = '';
            this._gearCache.clear();
            this._gaugeCache.clear();
        }
    }

    /* ★ 2026-11-29 离屏预烘焙模拟 VU 表盘底图：消灭每帧 26 次刻度 stroke + fillText 文本光栅化 */
    _drawCachedGauge(ctx, { x, y, radius, level, label, theme }) {
        if (typeof document === 'undefined') {
            drawAnalogGauge(ctx, { x, y, radius, level, label, theme });
            return;
        }
        const rQ = Math.max(16, Math.round(radius));
        const key = `${rQ}|${label}|${theme.label || ''}|${theme.gearAccent}|${this.dpr.toFixed(2)}`;
        let entry = this._gaugeCache.get(key);
        if (!entry) {
            if (this._gaugeCache.size > 12) this._gaugeCache.clear();
            const half = rQ + 6;
            const size = half * 2;
            const spr = document.createElement('canvas');
            spr.width = Math.max(2, Math.ceil(size * this.dpr));
            spr.height = Math.max(2, Math.ceil(size * this.dpr));
            const sctx = spr.getContext('2d');
            if (sctx) {
                sctx.scale(this.dpr, this.dpr);
                sctx.translate(half, half);
                sctx.beginPath();
                sctx.arc(0, 0, rQ, 0, TWO_PI);
                sctx.fillStyle = theme.isLight ? 'rgba(244, 240, 232, 0.82)' : 'rgba(10, 12, 18, 0.65)';
                sctx.fill();
                sctx.strokeStyle = theme.gearAccent;
                sctx.lineWidth = 1.6;
                sctx.stroke();
                for (let i = 0; i <= 12; i++) {
                    const a = Math.PI * 0.78 + (i / 12) * Math.PI * 1.44;
                    const major = i % 3 === 0;
                    sctx.beginPath();
                    sctx.moveTo(Math.cos(a) * (rQ * 0.72), Math.sin(a) * (rQ * 0.72));
                    sctx.lineTo(Math.cos(a) * (rQ * (major ? 0.90 : 0.83)), Math.sin(a) * (rQ * (major ? 0.90 : 0.83)));
                    sctx.strokeStyle = i >= 10 ? theme.ruby : theme.gearAccent;
                    sctx.lineWidth = major ? 1.5 : 0.9;
                    sctx.stroke();
                }
                sctx.fillStyle = theme.hudInk;
                sctx.font = '600 8px sans-serif';
                sctx.textAlign = 'center';
                sctx.fillText(label, 0, rQ * 0.56);
                entry = { canvas: spr, half, size };
                this._gaugeCache.set(key, entry);
            } else {
                drawAnalogGauge(ctx, { x, y, radius, level, label, theme });
                return;
            }
        }
        ctx.save();
        ctx.translate(x, y);
        ctx.drawImage(entry.canvas, -entry.half, -entry.half, entry.size, entry.size);
        const needleA = Math.PI * 0.78 + Math.min(1, Math.max(0, level)) * Math.PI * 1.44;
        ctx.beginPath();
        ctx.moveTo(-Math.cos(needleA) * rQ * 0.22, -Math.sin(needleA) * rQ * 0.22);
        ctx.lineTo(Math.cos(needleA) * rQ * 0.76, Math.sin(needleA) * rQ * 0.76);
        ctx.strokeStyle = theme.ruby;
        ctx.lineWidth = 2.0;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, 3.6, 0, TWO_PI);
        ctx.fillStyle = theme.gearAccent;
        ctx.fill();
        ctx.restore();
    }

    /* ★ 2026-11-29 离屏预烘焙金属齿轮贴图：彻底消除每帧 8 枚渐开线齿轮路径重建与 shadowBlur=16 实时模糊 */
    _drawCachedGear(ctx, opts) {
        if (typeof document === 'undefined') {
            drawShadedGear(ctx, opts);
            return;
        }
        const { x, y, teeth, pitchR, angle, theme, spokes = 5, detailed = true, depth = 1 } = opts;
        const rQuant = Math.max(12, Math.round(pitchR * 2) / 2);
        const key = `${teeth}|${rQuant}|${spokes}|${detailed ? 1 : 0}|${depth}|${theme.label || ''}|${theme.gearPrimary}|${this.dpr.toFixed(2)}`;
        let entry = this._gearCache.get(key);
        if (!entry) {
            if (this._gearCache.size > 24) this._gearCache.clear();
            const mod = (rQuant * 2) / teeth;
            const rOut = rQuant + mod * 0.85;
            const pad = depth >= 1 ? 28 : 8;
            const halfCss = Math.ceil(rOut + pad);
            const sizeCss = halfCss * 2;
            const spr = document.createElement('canvas');
            spr.width = Math.max(2, Math.ceil(sizeCss * this.dpr));
            spr.height = Math.max(2, Math.ceil(sizeCss * this.dpr));
            const sctx = spr.getContext('2d');
            if (sctx) {
                sctx.scale(this.dpr, this.dpr);
                drawShadedGear(sctx, { x: halfCss, y: halfCss, teeth, pitchR: rQuant, angle: 0, theme, spokes, detailed, depth });
                entry = { canvas: spr, half: halfCss, size: sizeCss };
                this._gearCache.set(key, entry);
            } else {
                drawShadedGear(ctx, opts);
                return;
            }
        }
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.drawImage(entry.canvas, -entry.half, -entry.half, entry.size, entry.size);
        ctx.restore();
    }

    emitMechanicalSparks(count = 10) {
        const cx = this.w * (Math.random() < 0.5 ? 0.16 : 0.84);
        const cy = this.h * (0.36 + Math.random() * 0.24);
        for (let i = 0; i < count; i++) {
            const a = Math.random() * TWO_PI;
            const spd = 45 + Math.random() * 140;
            this._sparks.push({
                x: cx,
                y: cy,
                vx: Math.cos(a) * spd,
                vy: Math.sin(a) * spd - 30,
                life: 1.0,
                decay: 1.3 + Math.random() * 0.9,
            });
        }
        if (this._sparks.length > 56) this._sparks.splice(0, this._sparks.length - 56);
    }

    render({ dt, time, theme, complexity, audioBass, audioBins, impulse, progress, pointerX, pointerY }) {
        const ctx = this.ctx;
        if (!ctx || !theme) return;
        const w = this.w;
        const h = this.h;
        const minDim = Math.min(w, h);

        const speed = 0.36 + audioBass * 0.62 + impulse * 2.6;
        this._phase += dt * speed;

        ctx.save();
        ctx.scale(this.dpr, this.dpr);

        // 1. 日内瓦放射太阳纹表盘底面（渐变缓存复用）
        const bgKey = `${w}x${h}|${theme.bgA}|${theme.bgB}`;
        if (!this._bgGrad || this._bgGradKey !== bgKey) {
            const bg = ctx.createRadialGradient(w * 0.5, h * 0.45, minDim * 0.04, w * 0.5, h * 0.5, Math.max(w, h) * 0.74);
            bg.addColorStop(0, theme.bgA);
            bg.addColorStop(1, theme.bgB);
            this._bgGrad = bg;
            this._bgGradKey = bgKey;
        }
        ctx.fillStyle = this._bgGrad;
        ctx.fillRect(0, 0, w, h);

        const px = pointerX * 12;
        const py = pointerY * 8;
        const cx = w * 0.5 + px * 0.32;
        const cy = h * 0.48 + py * 0.32;

        // 细密日内瓦机加工太阳放射纹（合并单次 beginPath/stroke，减少 60× Canvas 状态开销）
        ctx.save();
        ctx.translate(cx, cy);
        ctx.strokeStyle = theme.dialLine;
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        const rInnerSun = minDim * 0.16;
        const rOuterSun = minDim * 0.68;
        for (let i = 0; i < 60; i++) {
            const a = (i / 60) * TWO_PI + time * 0.008;
            const ca = Math.cos(a), sa = Math.sin(a);
            ctx.moveTo(ca * rInnerSun, sa * rInnerSun);
            ctx.lineTo(ca * rOuterSun, sa * rOuterSun);
        }
        ctx.stroke();
        ctx.restore();

        // 2. 深层底板慢转巨轮（离屏精灵图高速贴图）
        const scale = Math.max(0.55, Math.min(1.2, minDim / 760));
        const baseMod = 5.4 * scale;
        if (complexity > 0.35) {
            this._drawCachedGear(ctx, { x: w * 0.24 + px * 0.25, y: h * 0.78 + py * 0.25, teeth: 48, pitchR: 48 * baseMod * 0.48, angle: -this._phase * 0.32, theme, spokes: 8, detailed: true, depth: 0 });
            this._drawCachedGear(ctx, { x: w * 0.76 - px * 0.25, y: h * 0.22 - py * 0.25, teeth: 44, pitchR: 44 * baseMod * 0.48, angle: this._phase * 0.35, theme, spokes: 7, detailed: true, depth: 0 });
        }

        // 3. 精密主表盘外环 + 120 格音频脉冲测速刻度（合批为 2 次 stroke）+ 曲目进度弧
        const dialR = minDim * 0.445;
        ctx.strokeStyle = theme.dialLine;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(cx, cy, dialR, 0, TWO_PI);
        ctx.moveTo(cx + dialR * 0.935, cy);
        ctx.arc(cx, cy, dialR * 0.935, 0, TWO_PI);
        ctx.stroke();

        const r0 = dialR * 0.935;
        const binLen = Math.max(1, audioBins.length);
        ctx.beginPath();
        for (let i = 0; i < 120; i++) {
            if (i % 10 === 0) continue;
            const a = (i / 120) * TWO_PI - Math.PI * 0.5;
            const binVal = (audioBins[i % binLen] || 0) / 255;
            const r1 = r0 + 6 + binVal * 15 * complexity;
            const ca = Math.cos(a), sa = Math.sin(a);
            ctx.moveTo(cx + ca * r0, cy + sa * r0);
            ctx.lineTo(cx + ca * r1, cy + sa * r1);
        }
        ctx.strokeStyle = theme.dialLine;
        ctx.lineWidth = 0.9;
        ctx.stroke();

        ctx.beginPath();
        for (let i = 0; i < 120; i += 10) {
            const a = (i / 120) * TWO_PI - Math.PI * 0.5;
            const binVal = (audioBins[i % binLen] || 0) / 255;
            const r1 = r0 + 14 + binVal * 15 * complexity;
            const ca = Math.cos(a), sa = Math.sin(a);
            ctx.moveTo(cx + ca * r0, cy + sa * r0);
            ctx.lineTo(cx + ca * r1, cy + sa * r1);
        }
        ctx.strokeStyle = theme.gearAccent;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        if (progress > 0.002) {
            ctx.beginPath();
            ctx.arc(cx, cy, dialR, -Math.PI * 0.5, -Math.PI * 0.5 + TWO_PI * Math.min(1, progress));
            ctx.strokeStyle = theme.gearAccent;
            ctx.lineWidth = 2.8;
            ctx.stroke();
        }

        // 4. 左右前景实心金属渐变啮合齿轮系 + 曲柄连杆机械臂
        if (complexity > 0.08) {
            const detailed = complexity >= 0.45;
            const nL1 = 36, rL1 = (nL1 * baseMod) * 0.5;
            const nL2 = 22, rL2 = (nL2 * baseMod) * 0.5;
            const nL3 = 16, rL3 = (nL3 * baseMod) * 0.5;
            const lx1 = w * 0.085 + px * 0.65;
            const ly1 = h * 0.34 + py * 0.65;
            const ang12 = 0.62;
            const lx2 = lx1 + Math.cos(ang12) * (rL1 + rL2);
            const ly2 = ly1 + Math.sin(ang12) * (rL1 + rL2);
            const ang23 = 2.15;
            const lx3 = lx2 + Math.cos(ang23) * (rL2 + rL3);
            const ly3 = ly2 + Math.sin(ang23) * (rL2 + rL3);

            const w1 = this._phase;
            const w2 = -w1 * (nL1 / nL2) + Math.PI / nL2;
            const w3 = w1 * (nL1 / nL3);

            this._drawCachedGear(ctx, { x: lx1, y: ly1, teeth: nL1, pitchR: rL1, angle: w1, theme, spokes: 6, detailed, depth: 1 });
            this._drawCachedGear(ctx, { x: lx2, y: ly2, teeth: nL2, pitchR: rL2, angle: w2, theme, spokes: 5, detailed, depth: 1 });
            if (complexity >= 0.65) {
                this._drawCachedGear(ctx, { x: lx3, y: ly3, teeth: nL3, pitchR: rL3, angle: w3, theme, spokes: 4, detailed, depth: 1 });
            }

            // 机械曲柄连杆（由左翼主齿轮驱动往复运动！）
            const crankPinX = lx1 + Math.cos(w1) * (rL1 * 0.55);
            const crankPinY = ly1 + Math.sin(w1) * (rL1 * 0.55);
            const guideX = lx1 + rL1 * 0.45;
            const guideY = ly1 + rL1 * 1.52 + Math.sin(w1) * 18;
            ctx.beginPath();
            ctx.moveTo(crankPinX, crankPinY);
            ctx.lineTo(guideX, guideY);
            ctx.strokeStyle = theme.gearAccent;
            ctx.lineWidth = 3.2;
            ctx.lineCap = 'round';
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(crankPinX, crankPinY, 4.2, 0, TWO_PI);
            ctx.fillStyle = theme.ruby;
            ctx.fill();

            // 右翼主啮合齿轮系
            const nR1 = 42, rR1 = (nR1 * baseMod) * 0.5;
            const nR2 = 24, rR2 = (nR2 * baseMod) * 0.5;
            const nR3 = 14, rR3 = (nR3 * baseMod) * 0.5;
            const rx1 = w * 0.915 - px * 0.65;
            const ry1 = h * 0.58 - py * 0.65;
            const angR12 = -2.32;
            const rx2 = rx1 + Math.cos(angR12) * (rR1 + rR2);
            const ry2 = ry1 + Math.sin(angR12) * (rR1 + rR2);
            const angR23 = -0.92;
            const rx3 = rx2 + Math.cos(angR23) * (rR2 + rR3);
            const ry3 = ry2 + Math.sin(angR23) * (rR2 + rR3);

            const wr1 = -this._phase * 0.85;
            const wr2 = -wr1 * (nR1 / nR2) + Math.PI / nR2;
            const wr3 = wr1 * (nR1 / nR3);

            this._drawCachedGear(ctx, { x: rx1, y: ry1, teeth: nR1, pitchR: rR1, angle: wr1, theme, spokes: 6, detailed, depth: 1 });
            this._drawCachedGear(ctx, { x: rx2, y: ry2, teeth: nR2, pitchR: rR2, angle: wr2, theme, spokes: 5, detailed, depth: 1 });
            if (complexity >= 0.65) {
                this._drawCachedGear(ctx, { x: rx3, y: ry3, teeth: nR3, pitchR: rR3, angle: wr3, theme, spokes: 4, detailed, depth: 1 });
            }

            // 5. 顶部瑞士陀飞轮游丝摆轮（避开顶部遥测胶囊）+ 两侧精密模拟 VU 副表盘
            const swing = Math.sin(time * 4.4) * (0.95 + audioBass * 0.35 + impulse * 0.45);
            drawBalanceWheel(ctx, {
                x: w * 0.5 + px * 0.45,
                y: h * 0.22 + py * 0.45,
                radius: Math.max(26, 42 * scale),
                swingAngle: swing,
                theme,
            });

            if (complexity >= 0.55) {
                const gaugeR = Math.max(24, 34 * scale);
                this._drawCachedGauge(ctx, {
                    x: w * 0.28 + px * 0.4,
                    y: h * 0.23 + py * 0.4,
                    radius: gaugeR,
                    level: 0.22 + audioBass * 0.72 + impulse * 0.24,
                    label: 'AMP',
                    theme,
                });
                this._drawCachedGauge(ctx, {
                    x: w * 0.72 - px * 0.4,
                    y: h * 0.23 - py * 0.4,
                    radius: gaugeR,
                    level: progress,
                    label: 'PROG',
                    theme,
                });
            }
        }

        // 6. 切行棘轮微火花
        for (let i = this._sparks.length - 1; i >= 0; i--) {
            const sp = this._sparks[i];
            sp.x += sp.vx * dt;
            sp.y += sp.vy * dt;
            sp.vy += 180 * dt;
            sp.life -= sp.decay * dt;
            if (sp.life <= 0) {
                this._sparks.splice(i, 1);
                continue;
            }
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, 2.2 * sp.life, 0, TWO_PI);
            ctx.fillStyle = theme.accent;
            ctx.globalAlpha = sp.life;
            ctx.fill();
            ctx.globalAlpha = 1;
        }

        ctx.restore();
    }

    destroy() {
        this.ctx = null;
        this._sparks.length = 0;
        for (const entry of this._gearCache.values()) {
            if (entry?.canvas) { entry.canvas.width = 0; entry.canvas.height = 0; }
        }
        this._gearCache.clear();
        for (const entry of this._gaugeCache.values()) {
            if (entry?.canvas) { entry.canvas.width = 0; entry.canvas.height = 0; }
        }
        this._gaugeCache.clear();
        this._bgGrad = null;
    }
}
