/**
 * DimensionBackground.js
 * 穿行 · Dimension 2026 电影级体积光与建筑地平线画布引擎
 *
 * 摒弃旧版 CSS blur(36px) 糊化方案（此前同时毁掉颗粒与频谱并浪费全屏高斯开销）：
 *   1. 深邃夜空基底 + 专辑主题色自然扩散的体积雾幕（原生多段径向软光，零额外模糊）；
 *   2. 2~3 束随低频/中频呼吸的斜向电影体积光柱（Volumetric God Rays）；
 *   3. 精密 1px 透视建筑地平线与消失点深景标尺，建立真实 3D 空间纵深感；
 *   4. 柔和音频频谱地平线光波；
 *   5. 缓存复用 128×128 胶片微粒纹理（零每帧 createPattern 分配），彻底消除暗部色带。
 */

export class DimensionBackground {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas ? canvas.getContext('2d') : null;
        this.width = 0;
        this.height = 0;
        this.time = 0;
        this.speed = 0.72;

        // 深邃电影夜幕色阶（RGB 数组）
        this.theme = {
            base: [6, 9, 17],
            silkLight: [168, 210, 248],
            silkMid: [34, 62, 96],
            silkDark: [12, 20, 34],
            accent: [126, 200, 255],
        };

        this.targetTheme = JSON.parse(JSON.stringify(this.theme));
        this.noiseCanvas = null;
        this._noisePattern = null;
        this.initNoisePattern();
    }

    initNoisePattern() {
        if (typeof document === 'undefined') return;
        const nc = document.createElement('canvas');
        nc.width = 128;
        nc.height = 128;
        const nctx = nc.getContext('2d');
        const imgData = nctx.createImageData(128, 128);
        let seed = 1337;
        for (let i = 0; i < imgData.data.length; i += 4) {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            const v = (seed >>> 24) & 255;
            imgData.data[i] = v;
            imgData.data[i + 1] = v;
            imgData.data[i + 2] = v;
            imgData.data[i + 3] = 28;
        }
        nctx.putImageData(imgData, 0, 0);
        this.noiseCanvas = nc;
        this._noisePattern = null;
    }

    resize(w, h) {
        this.width = w;
        this.height = h;
        if (this.canvas) {
            this.canvas.width = w;
            this.canvas.height = h;
            this._noisePattern = null;
        }
    }

    setTheme(colorHex, _aiTheme = {}) {
        if (!colorHex) return;
        const rgb = this.hexToRgb(colorHex);
        if (rgb) {
            this.targetTheme.accent = rgb;
            this.targetTheme.base = [
                Math.round(5 + rgb[0] * 0.035),
                Math.round(7 + rgb[1] * 0.04),
                Math.round(14 + rgb[2] * 0.055),
            ];
            this.targetTheme.silkLight = [
                Math.min(255, Math.round(rgb[0] * 0.72 + 78)),
                Math.min(255, Math.round(rgb[1] * 0.72 + 78)),
                Math.min(255, Math.round(rgb[2] * 0.72 + 86)),
            ];
            this.targetTheme.silkMid = [
                Math.round(rgb[0] * 0.34 + 10),
                Math.round(rgb[1] * 0.34 + 14),
                Math.round(rgb[2] * 0.38 + 22),
            ];
            this.targetTheme.silkDark = [
                Math.round(rgb[0] * 0.14 + 6),
                Math.round(rgb[1] * 0.14 + 8),
                Math.round(rgb[2] * 0.18 + 14),
            ];
        }
    }

    hexToRgb(hex) {
        if (!hex || typeof hex !== 'string') return null;
        const clean = hex.replace('#', '');
        if (clean.length === 3) {
            return [
                parseInt(clean[0] + clean[0], 16),
                parseInt(clean[1] + clean[1], 16),
                parseInt(clean[2] + clean[2], 16),
            ];
        }
        if (clean.length === 6) {
            return [
                parseInt(clean.substring(0, 2), 16),
                parseInt(clean.substring(2, 4), 16),
                parseInt(clean.substring(4, 6), 16),
            ];
        }
        return null;
    }

    /**
     * 每帧渲染深空体积雾幕、体积光柱、建筑透视地平线与细腻颗粒
     * @param {number} dt 时间增量
     * @param {object} audioData 音频能量数据
     */
    render(dt, audioData = {}) {
        if (!this.ctx || !this.width || !this.height) return;
        const ctx = this.ctx;
        const w = this.width;
        const h = this.height;

        const bass = audioData.bass || 0;
        const mid = audioData.mid || 0;
        const treble = audioData.treble || 0;
        const overall = audioData.overall || 0;
        this.time += dt * this.speed * (1.0 + bass * 0.55 + mid * 0.12);

        for (const k of ['base', 'silkLight', 'silkMid', 'silkDark', 'accent']) {
            for (let c = 0; c < 3; c++) {
                this.theme[k][c] += (this.targetTheme[k][c] - this.theme[k][c]) * 0.045;
            }
        }

        const t = this.time;
        const br = Math.round(this.theme.base[0]);
        const bg = Math.round(this.theme.base[1]);
        const bb = Math.round(this.theme.base[2]);
        const slr = Math.round(this.theme.silkLight[0]);
        const slg = Math.round(this.theme.silkLight[1]);
        const slb = Math.round(this.theme.silkLight[2]);
        const smr = Math.round(this.theme.silkMid[0]);
        const smg = Math.round(this.theme.silkMid[1]);
        const smb = Math.round(this.theme.silkMid[2]);
        const sdr = Math.round(this.theme.silkDark[0]);
        const sdg = Math.round(this.theme.silkDark[1]);
        const sdb = Math.round(this.theme.silkDark[2]);
        const ar = Math.round(this.theme.accent[0]);
        const ag = Math.round(this.theme.accent[1]);
        const ab = Math.round(this.theme.accent[2]);

        // 1. 深空纵向渐变基底
        const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
        skyGrad.addColorStop(0, `rgb(${br}, ${bg}, ${bb})`);
        skyGrad.addColorStop(0.54, `rgb(${sdr}, ${sdg}, ${sdb})`);
        skyGrad.addColorStop(1, `rgb(${Math.max(3, br - 2)}, ${Math.max(4, bg - 2)}, ${Math.max(8, bb - 3)})`);
        ctx.fillStyle = skyGrad;
        ctx.fillRect(0, 0, w, h);

        // 2. 柔化大气光云（3 团大半径自然扩散光晕，取代硬边丝带 + 36px 模糊）
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const minDim = Math.min(w, h);
        const clouds = [
            {
                x: w * (0.28 + Math.sin(t * 0.24) * 0.08),
                y: h * (0.34 + Math.cos(t * 0.19) * 0.06),
                r: minDim * (0.68 + bass * 0.12),
                c0: `rgba(${smr}, ${smg}, ${smb}, ${(0.34 + bass * 0.10).toFixed(3)})`,
                c1: `rgba(${sdr}, ${sdg}, ${sdb}, 0.08)`,
            },
            {
                x: w * (0.72 + Math.cos(t * 0.21) * 0.09),
                y: h * (0.58 + Math.sin(t * 0.17) * 0.07),
                r: minDim * (0.62 + mid * 0.10),
                c0: `rgba(${ar}, ${ag}, ${ab}, ${(0.18 + mid * 0.09).toFixed(3)})`,
                c1: `rgba(${smr}, ${smg}, ${smb}, 0.05)`,
            },
            {
                x: w * 0.5,
                y: h * (0.46 + Math.sin(t * 0.15) * 0.03),
                r: minDim * (0.48 + overall * 0.09),
                c0: `rgba(${slr}, ${slg}, ${slb}, ${(0.12 + bass * 0.07).toFixed(3)})`,
                c1: 'rgba(0, 0, 0, 0)',
            },
        ];
        for (let i = 0; i < clouds.length; i++) {
            const cl = clouds[i];
            const g = ctx.createRadialGradient(cl.x, cl.y, 0, cl.x, cl.y, Math.max(10, cl.r));
            g.addColorStop(0, cl.c0);
            g.addColorStop(0.52, cl.c1);
            g.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, w, h);
        }

        // 3. 斜向电影体积光柱（2 束缓慢呼吸扫掠光束，构建空间空气感）
        for (let i = 0; i < 2; i++) {
            const sx = w * (i === 0 ? 0.26 : 0.74) + Math.sin(t * (0.18 + i * 0.07) + i * 2.1) * w * 0.06;
            const spread = w * (0.16 + i * 0.04);
            const tilt = (i === 0 ? 1 : -1) * w * 0.14;
            const beamGrad = ctx.createLinearGradient(sx, 0, sx + tilt, h * 0.92);
            const peak = (0.048 + bass * 0.036 + (i === 1 ? treble * 0.02 : 0)).toFixed(3);
            beamGrad.addColorStop(0, `rgba(${slr}, ${slg}, ${slb}, ${peak})`);
            beamGrad.addColorStop(0.55, `rgba(${ar}, ${ag}, ${ab}, ${(parseFloat(peak) * 0.45).toFixed(3)})`);
            beamGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = beamGrad;
            ctx.beginPath();
            ctx.moveTo(sx - spread * 0.35, 0);
            ctx.lineTo(sx + spread * 0.35, 0);
            ctx.lineTo(sx + tilt + spread * 1.15, h);
            ctx.lineTo(sx + tilt - spread * 0.85, h);
            ctx.closePath();
            ctx.fill();
        }
        ctx.restore();

        // 4. 精密建筑透视地平线（1px 消失点深景标尺，强化真实 3D 走廊纵深）
        const vpX = w * 0.5;
        const vpY = h * 0.47;
        ctx.save();
        ctx.lineWidth = 1;
        // 远景地平线发丝线
        const hGrad = ctx.createLinearGradient(0, vpY, w, vpY);
        hGrad.addColorStop(0, 'rgba(210, 232, 255, 0)');
        hGrad.addColorStop(0.22, `rgba(${slr}, ${slg}, ${slb}, 0.08)`);
        hGrad.addColorStop(0.5, `rgba(${slr}, ${slg}, ${slb}, 0.15)`);
        hGrad.addColorStop(0.78, `rgba(${slr}, ${slg}, ${slb}, 0.08)`);
        hGrad.addColorStop(1, 'rgba(210, 232, 255, 0)');
        ctx.strokeStyle = hGrad;
        ctx.beginPath();
        ctx.moveTo(0, vpY + 0.5);
        ctx.lineTo(w, vpY + 0.5);
        ctx.stroke();

        // 下方地板透视射线（7 根收敛至消失点）
        const floorGrad = ctx.createLinearGradient(0, vpY, 0, h);
        floorGrad.addColorStop(0, 'rgba(210, 232, 255, 0)');
        floorGrad.addColorStop(0.25, `rgba(${slr}, ${slg}, ${slb}, 0.055)`);
        floorGrad.addColorStop(1, `rgba(${slr}, ${slg}, ${slb}, 0.11)`);
        ctx.strokeStyle = floorGrad;
        ctx.beginPath();
        const raySpread = [-2.2, -1.35, -0.72, -0.24, 0.24, 0.72, 1.35, 2.2];
        for (let i = 0; i < raySpread.length; i++) {
            const bx = vpX + raySpread[i] * w * 0.42;
            ctx.moveTo(vpX + raySpread[i] * 26, vpY + 14);
            ctx.lineTo(bx, h);
        }
        ctx.stroke();

        // 动态向前滑移的 5 条透视深度横线（营造 3D 穿行流速）
        const scrollPhase = (t * 0.26) % 1;
        for (let i = 0; i < 5; i++) {
            const u = ((i + scrollPhase) / 5);
            const depthY = vpY + 16 + Math.pow(u, 2.15) * (h - vpY - 16);
            const a = (Math.sin(u * Math.PI) * 0.075).toFixed(3);
            ctx.strokeStyle = `rgba(${slr}, ${slg}, ${slb}, ${a})`;
            ctx.beginPath();
            ctx.moveTo(0, Math.round(depthY) + 0.5);
            ctx.lineTo(w, Math.round(depthY) + 0.5);
            ctx.stroke();
        }
        ctx.restore();

        // 5. 细腻音频频谱光弧（沿中下地平线轻盈起伏）
        const freq = audioData.freqData;
        if (freq && freq.length > 0) {
            ctx.save();
            ctx.globalCompositeOperation = 'screen';
            const points = 40;
            const baseY = h * 0.73;
            ctx.beginPath();
            for (let i = 0; i <= points; i++) {
                const idx = Math.min(freq.length - 1, Math.floor((i / points) * (freq.length - 1)));
                const v = (freq[idx] || 0) / 255;
                const env = Math.sin((i / points) * Math.PI);
                const x = (i / points) * w;
                const y = baseY - (v * h * 0.085 * env) - Math.sin(i * 0.45 + t * 1.1) * 5 * env;
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = `rgba(${slr}, ${slg}, ${slb}, ${(0.08 + overall * 0.14).toFixed(3)})`;
            ctx.lineWidth = 1.15;
            ctx.stroke();
            ctx.restore();
        }

        // 6. 柔和电影暗角
        const vigGrad = ctx.createRadialGradient(
            w * 0.5, h * 0.48, minDim * 0.28,
            w * 0.5, h * 0.5, Math.max(w, h) * 0.78
        );
        vigGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
        vigGrad.addColorStop(0.68, 'rgba(0, 0, 0, 0.28)');
        vigGrad.addColorStop(1, 'rgba(0, 0, 0, 0.78)');
        ctx.fillStyle = vigGrad;
        ctx.fillRect(0, 0, w, h);

        // 7. 胶片微粒质感（缓存 pattern 零每帧分配，根治暗部色带）
        if (this.noiseCanvas) {
            if (!this._noisePattern) {
                this._noisePattern = ctx.createPattern(this.noiseCanvas, 'repeat');
            }
            if (this._noisePattern) {
                ctx.save();
                ctx.globalAlpha = 0.26;
                ctx.fillStyle = this._noisePattern;
                ctx.fillRect(0, 0, w, h);
                ctx.restore();
            }
        }
    }
}
