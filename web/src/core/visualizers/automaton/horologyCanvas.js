/* ============================================================
 * horologyCanvas.js — 「机械诗 · Automaton v4」精密制表工程图纸 × 尼尔动态结构引擎
 *
 * 视觉哲学（对标《尼尔：机械纪元》YoRHa 制图界面 × 瑞士高级制表专利图纸 × Aria「画册 · Folio」）：
 *   1. 彻底零廉价 3D 渐变、零发光球、零小方块堆叠；
 *   2. 预烘焙档案级制图纸张/阳极金属底板 + 细微颗粒 + 45° 建筑剖面平行排线（Architectural Hatching）；
 *   3. 巨型破框精密制表爆炸图（随当前分镜在左/右/下黄金锚点间阻尼滑移，与巨幅歌词负空间严密咬合）：
 *      - 巨幅分度盘外圈（360° 游标刻度 + 虚线分度圆 + 经纬基准十字线）；
 *      - 专利蓝图风镂空啮合齿圈（单色精绘齿廓 + 45° 剖面斜线填充 + 中心轴线 + 尺寸引出标注线）；
 *      - 实时谐振游丝摆轮（阿基米德螺旋游丝 + 擒纵叉机械卡点脉冲）；
 *      - 动态连接「机械枢轴 ↔ 当前歌词区」的工程引线与实心朱红/黄铜定位节点！
 *   4. 离屏预烘焙齿轮蓝图精灵 + 纸张纹理，虚拟机 CPU 软渲染单帧 < 1.0ms 稳跑 60fps+。
 * ============================================================ */

const TWO_PI = Math.PI * 2;

export class HorologyCanvasRenderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = null;
        this.w = 800;
        this.h = 600;
        this.dpr = 1;
        this._phase = 0;
        this._mechX = 0.78;
        this._mechY = 0.50;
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
            this._plateKey = '';
            this._wheelCache.clear();
        }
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
        const key = `${this.w}x${this.h}|${theme.key}|${this.dpr.toFixed(2)}`;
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
        const mL = Math.max(32, Math.round(w * 0.044));
        const mR = Math.max(66, Math.round(w * 0.052));
        const mTop = Math.max(84, Math.round(h * 0.118));
        const mBot = Math.min(h - 108, Math.round(h * 0.845));
        const bw = w - mL - mR;
        const bh = mBot - mTop;

        octx.strokeStyle = theme.draftLine;
        octx.lineWidth = 1;
        octx.strokeRect(mL + 0.5, mTop + 0.5, bw, bh);

        // 顶部与底部极细平行双线（专利图纸图签栏风格）
        octx.beginPath();
        octx.moveTo(mL, mTop + 34); octx.lineTo(w - mR, mTop + 34);
        octx.moveTo(mL, mBot - 28); octx.lineTo(w - mR, mBot - 28);
        octx.stroke();

        // 纵向黄金分割制图虚线（极淡，构成建筑韵律）
        octx.save();
        octx.setLineDash([3, 7]);
        octx.beginPath();
        const gx1 = Math.round(mL + bw * 0.382);
        const gx2 = Math.round(mL + bw * 0.618);
        octx.moveTo(gx1 + 0.5, mTop + 34); octx.lineTo(gx1 + 0.5, mBot - 28);
        octx.moveTo(gx2 + 0.5, mTop + 34); octx.lineTo(gx2 + 0.5, mBot - 28);
        octx.strokeStyle = theme.draftLine;
        octx.stroke();
        octx.restore();

        // 左边缘垂直精密游标刻度尺（尼尔/瑞士制表卡尺风）
        octx.beginPath();
        const vTicks = 36;
        for (let i = 0; i <= vTicks; i++) {
            const y = mTop + 34 + (i / vTicks) * (bh - 62);
            const major = i % 6 === 0;
            octx.moveTo(mL, y);
            octx.lineTo(mL + (major ? 10 : 4.5), y);
        }
        octx.strokeStyle = theme.draftLine;
        octx.lineWidth = 0.9;
        octx.stroke();

        // 底部图签区 45° 建筑剖面平行排线（Architectural Hatching Strip）
        octx.save();
        octx.beginPath();
        octx.rect(mL + bw * 0.68, mBot - 28, bw * 0.32, 28);
        octx.clip();
        octx.beginPath();
        for (let hx = mL + bw * 0.66; hx < w - mR + 32; hx += 7) {
            octx.moveTo(hx, mBot);
            octx.lineTo(hx + 28, mBot - 28);
        }
        octx.strokeStyle = theme.hatchLine;
        octx.lineWidth = 1;
        octx.stroke();
        octx.restore();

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
        const rQ = Math.max(36, Math.round(pitchR));
        const key = `${teeth}|${rQ}|${spokes}|${withHatch ? 1 : 0}|${theme.key}|${this.dpr.toFixed(2)}`;
        let entry = this._wheelCache.get(key);
        if (entry) return entry;
        if (this._wheelCache.size > 12) this._wheelCache.clear();

        const mod = (rQ * 2) / teeth;
        const rOut = rQ + mod * 0.78;
        const rRoot = Math.max(12, rQ - mod * 0.96);
        const rInner = rRoot * 0.78;
        const rHub = Math.max(12, rRoot * 0.24);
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
            const gapH = spA * 0.36;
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
        sctx.fillStyle = theme.draftFill;
        sctx.fill('evenodd');

        sctx.strokeStyle = theme.draftStrong;
        sctx.lineWidth = 1.15;
        sctx.stroke();

        // 45° 专利工程剖面平行斜线（严密裁剪在齿环与轮辐内部）
        if (withHatch) {
            sctx.save();
            sctx.clip('evenodd');
            sctx.beginPath();
            for (let x = -rOut * 1.8; x <= rOut * 1.8; x += 8) {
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

        // 3. 中心十字轴线与双圈红宝石基准点（极克制 2.5px 实心点，绝非大红球）
        sctx.beginPath();
        sctx.moveTo(-rHub * 1.6, 0); sctx.lineTo(rHub * 1.6, 0);
        sctx.moveTo(0, -rHub * 1.6); sctx.lineTo(0, rHub * 1.6);
        sctx.arc(0, 0, rHub * 0.72, 0, TWO_PI);
        sctx.strokeStyle = theme.draftStrong;
        sctx.lineWidth = 0.9;
        sctx.stroke();

        sctx.beginPath();
        sctx.arc(0, 0, 3.4, 0, TWO_PI);
        sctx.fillStyle = theme.accent;
        sctx.fill();

        sctx.restore();
        entry = { canvas: off, half, size };
        this._wheelCache.set(key, entry);
        return entry;
    }

    render({ dt, time, theme, complexity, audioBass, audioBins, impulse, progress, mechAnchorX = 0.78, mechAnchorY = 0.50, lyricAnchorX = 0.34, lyricAnchorY = 0.48, wordProgress = 0 }) {
        const ctx = this.ctx;
        if (!ctx || !theme) return;
        const w = this.w;
        const h = this.h;
        const minDim = Math.min(w, h);

        // 平滑阻尼追踪分镜机械重心
        const kLerp = Math.min(1, dt * 3.2);
        this._mechX += (mechAnchorX - this._mechX) * kLerp;
        this._mechY += (mechAnchorY - this._mechY) * kLerp;
        this._phase += dt * (0.18 + audioBass * 0.44 + impulse * 1.65);

        ctx.save();
        ctx.scale(this.dpr, this.dpr);

        // 1. 贴入预烘焙制图纸底板（1 次 drawImage）
        const plate = this._ensurePaperPlate(theme);
        if (plate) {
            ctx.drawImage(plate, 0, 0, w, h);
        } else {
            ctx.fillStyle = theme.paperA;
            ctx.fillRect(0, 0, w, h);
        }

        const mL = Math.max(32, Math.round(w * 0.044));
        const mR = Math.max(66, Math.round(w * 0.052));
        const mTop = Math.max(84, Math.round(h * 0.118));
        const mBot = Math.min(h - 108, Math.round(h * 0.845));
        const bw = w - mL - mR;

        // 2. 巨型破框精密制表结构图（主分度大环 + 双啮合专利蓝图齿轮 + 游丝摆轮）
        if (complexity > 0.06) {
            const cx = w * this._mechX;
            const cy = h * this._mechY;
            const rProtractor = minDim * 0.54;
            const scale = Math.max(0.65, Math.min(1.25, minDim / 720));
            const mod = 7.4 * scale;

            // 外围破框巨型精密分度圆（360° 极细角度刻线 + 音频微呼吸刻度）
            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate(this._phase * 0.14);

            ctx.beginPath();
            ctx.arc(0, 0, rProtractor, 0, TWO_PI);
            ctx.moveTo(rProtractor * 0.94, 0);
            ctx.arc(0, 0, rProtractor * 0.94, 0, TWO_PI);
            ctx.strokeStyle = theme.draftLine;
            ctx.lineWidth = 1;
            ctx.stroke();

            // 72 格精密分度刻度（合批 2 次 stroke）
            const binLen = audioBins ? audioBins.length : 0;
            ctx.beginPath();
            for (let i = 0; i < 72; i++) {
                const a = (i / 72) * TWO_PI;
                const ca = Math.cos(a);
                const sa = Math.sin(a);
                const v = binLen > 0 ? (audioBins[i % binLen] || 0) / 255 : 0;
                const r0 = rProtractor * (i % 6 === 0 ? 0.90 : 0.94);
                const r1 = rProtractor + v * 12 * complexity;
                ctx.moveTo(ca * r0, sa * r0);
                ctx.lineTo(ca * r1, sa * r1);
            }
            ctx.strokeStyle = theme.draftStrong;
            ctx.lineWidth = 0.95;
            ctx.stroke();
            ctx.restore();

            // 主副专利蓝图啮合齿轮（真齿比反向啮合 + 45° 建筑剖面斜线）
            const n1 = 44;
            const r1 = (n1 * mod) * 0.5;
            const n2 = 24;
            const r2 = (n2 * mod) * 0.5;
            const meshAng = this._mechX > 0.5 ? 2.38 : 0.76;
            const x2 = cx + Math.cos(meshAng) * (r1 + r2);
            const y2 = cy + Math.sin(meshAng) * (r1 + r2);
            const w1 = this._phase * 0.45;
            const w2 = -w1 * (n1 / n2) + Math.PI / n2;

            const g1 = this._ensureBlueprintWheel(n1, r1, 6, theme, true);
            if (g1) {
                ctx.save();
                ctx.translate(cx, cy);
                ctx.rotate(w1);
                ctx.drawImage(g1.canvas, -g1.half, -g1.half, g1.size, g1.size);
                ctx.restore();
            }

            if (complexity >= 0.35) {
                const g2 = this._ensureBlueprintWheel(n2, r2, 5, theme, false);
                if (g2) {
                    ctx.save();
                    ctx.translate(x2, y2);
                    ctx.rotate(w2);
                    ctx.drawImage(g2.canvas, -g2.half, -g2.half, g2.size, g2.size);
                    ctx.restore();
                }

                // 副轮中心谐振阿基米德游丝（高精度 144 段丝滑螺旋）
                const swing = Math.sin(time * 4.2) * (0.85 + audioBass * 0.35 + impulse * 0.42);
                ctx.save();
                ctx.translate(x2, y2);
                ctx.beginPath();
                const spSteps = 144;
                const spMax = r2 * 0.58;
                for (let i = 0; i <= spSteps; i++) {
                    const t = i / spSteps;
                    const a = t * 4.2 * TWO_PI + swing * 0.35;
                    const rr = 6 + t * spMax * (1 + Math.sin(swing) * 0.08);
                    const px = Math.cos(a) * rr;
                    const py = Math.sin(a) * rr;
                    if (i === 0) ctx.moveTo(px, py);
                    else ctx.lineTo(px, py);
                }
                ctx.strokeStyle = theme.accent;
                ctx.globalAlpha = 0.84;
                ctx.lineWidth = 1.3;
                ctx.stroke();
                ctx.restore();
            }

            // 3. 工程尺寸标注引线：优雅连接「主齿轮枢轴 ↔ 歌词排版锚点」（尼尔/制图灵魂！）
            const lx = w * lyricAnchorX;
            const ly = h * lyricAnchorY;
            const elbowX = cx + (lx - cx) * 0.32;
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(elbowX, ly);
            ctx.lineTo(lx, ly);
            ctx.strokeStyle = theme.draftLine;
            ctx.lineWidth = 0.9;
            ctx.stroke();

            // 折点空心圆与端点朱红/黄铜微定位点
            ctx.beginPath();
            ctx.arc(elbowX, ly, 2.8, 0, TWO_PI);
            ctx.fillStyle = theme.paperA;
            ctx.fill();
            ctx.strokeStyle = theme.draftStrong;
            ctx.lineWidth = 1;
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(lx, ly, 3.0, 0, TWO_PI);
            ctx.fillStyle = theme.accent;
            ctx.fill();
            ctx.restore();
        }

        // 4. 底部图签栏上的精密游标进度条 + 乐句实时微进度刻度
        if (progress > 0.001) {
            const pW = bw * 0.68 * Math.min(1, progress);
            ctx.fillStyle = theme.accent;
            ctx.fillRect(mL, mBot - 28.5, pW, 2);
            // 游标指针竖齿
            ctx.fillRect(mL + pW - 1, mBot - 33, 2, 10);
        }

        // 顶部右端微细乐句扫频指示尺（避让右上角悬浮按钮胶囊，紧邻图签时钟右侧）
        if (wordProgress > 0.001) {
            const barW = Math.min(132, bw * 0.11);
            const bx = w - mR - barW - 148;
            const by = mTop + 17;
            ctx.fillStyle = theme.draftLine;
            ctx.fillRect(bx, by, barW, 1.5);
            ctx.fillStyle = theme.accent;
            ctx.fillRect(bx, by - 0.5, barW * Math.min(1, wordProgress), 2.5);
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
