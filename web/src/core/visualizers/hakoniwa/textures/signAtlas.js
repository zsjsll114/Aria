/* ============================================================
 * hakoniwa/textures/signAtlas.js — 博物馆/游戏素材级程序化 Canvas2D 纹理工坊
 *
 * 四大场景各自拥有完全独立的材质与平面印刷体系（杜绝跨场景雷同）：
 *   1. corner（像素山田酒店）：NearestFilter 锐利像素墙砖、防犯海报、黑猫贴纸、街头涂鸦、
 *      双孔分类回收箱、柑橘纸箱、彩绘花卉井盖、青叶町门牌、ことり出租车门标；
 *   2. greenhouse（しずく玻璃花房）：不规则多边形湿润石板路、动漫玻璃斜向高光反射纹、
 *      真实冲孔洞洞板纹理、手绘黑板立牌、町内会 6 张插画海报；
 *   3. nightstop（雨夜旧道公车站）：落叶水渍裂纹旧沥青、石垣砌块护坡、旧道入口做旧门楣、
 *      剥落车次时刻表海报、山田商店褪色木匾、雨痕亚克力玻璃；
 *   4. subway（午夜地下铁剖面）：马赛克釉面站名嵌带、现代主义地铁艺术海报、售票机触屏界面、
 *      黄铜博物馆模型铭牌、黑底红白导向灯箱与实时 LED 曲名显示屏。
 * ============================================================ */
import { THREE } from '../threeRef.js';

function makeRng(seed) {
    let s = seed >>> 0;
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
    };
}

function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return { canvas: c, ctx: c.getContext('2d') };
}

export function toTexture(canvas, opts = {}) {
    const tex = new THREE.CanvasTexture(canvas);
    if (opts.srgb !== false) tex.colorSpace = THREE.SRGBColorSpace;
    if (opts.repeat) {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(opts.repeat[0], opts.repeat[1]);
    }
    if (opts.pixel) {
        tex.magFilter = THREE.NearestFilter;
        tex.minFilter = THREE.NearestFilter;
        tex.generateMipmaps = false;
    } else {
        tex.anisotropy = 4;
    }
    tex.needsUpdate = true;
    return tex;
}

const _signSceneTexCache = new Map();
/** 跨场景持久化 2D 画布位图缓存（仅保存纯 HTMLCanvasElement 与参数，重入/切换场景 0ms 复用且 0 跨上下文 GPU Texture 冲突） */
const _signCanvasCache = new Map();

export function resetSignAtlasCache() {
    _signSceneTexCache.clear();
}

function _snapSignTex(tex) {
    if (!tex || !tex.isTexture || !tex.image) return null;
    return {
        canvas: tex.image,
        srgb: tex.colorSpace === THREE.SRGBColorSpace,
        repeat: tex.wrapS === THREE.RepeatWrapping ? [tex.repeat.x, tex.repeat.y] : null,
        pixel: tex.magFilter === THREE.NearestFilter,
    };
}

function cachedSign(key, builder) {
    if (_signSceneTexCache.has(key)) return _signSceneTexCache.get(key);
    const snap = _signCanvasCache.get(key);
    if (snap) {
        let out;
        if (snap.kind === 'single') {
            out = toTexture(snap.entry.canvas, {
                srgb: snap.entry.srgb,
                repeat: snap.entry.repeat || undefined,
                pixel: snap.entry.pixel,
            });
        } else {
            out = {};
            for (const [prop, e] of snap.entries) {
                out[prop] = toTexture(e.canvas, {
                    srgb: e.srgb,
                    repeat: e.repeat || undefined,
                    pixel: e.pixel,
                });
            }
        }
        _signSceneTexCache.set(key, out);
        return out;
    }
    const val = builder();
    if (val && val.isTexture) {
        const entry = _snapSignTex(val);
        if (entry) _signCanvasCache.set(key, { kind: 'single', entry });
    } else if (val && typeof val === 'object') {
        const entries = [];
        for (const [prop, v] of Object.entries(val)) {
            const entry = _snapSignTex(v);
            if (entry) entries.push([prop, entry]);
        }
        if (entries.length > 0) _signCanvasCache.set(key, { kind: 'pack', entries });
    }
    _signSceneTexCache.set(key, val);
    return val;
}

/** 高速 128×128 平铺微粒噪声印章，取代 1600~7500 次散点 fillRect 循环 */
function stampFastGrain(ctx, w, h, seed, opts = {}) {
    const tileSz = 128;
    const { canvas: tile, ctx: tg } = makeCanvas(tileSz, tileSz);
    const rng = makeRng(seed);
    const count = opts.count || 320;
    const sz = opts.size || 2;
    for (let i = 0; i < count; i++) {
        const x = Math.floor(rng() * tileSz);
        const y = Math.floor(rng() * tileSz);
        if (opts.bump) {
            const bv = (opts.bumpMin ?? 104) + Math.floor(rng() * (opts.bumpSpan ?? 48));
            tg.fillStyle = `rgb(${bv},${bv},${bv})`;
        } else if (opts.singleColor) {
            tg.fillStyle = opts.singleColor;
        } else {
            const bright = rng() > 0.5;
            tg.fillStyle = bright
                ? (opts.lightColor || 'rgba(245,245,245,0.055)')
                : (opts.darkColor || 'rgba(18,18,18,0.055)');
        }
        tg.fillRect(x, y, sz, sz);
    }
    const pat = ctx.createPattern(tile, 'repeat');
    if (pat) {
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, w, h);
    }
}

/* ==================== 通用基础 PBR 地面/墙体贴图 ==================== */

/** 绘制自然不规则有机水洼路径（多谐波边界，彻底告别生硬圆圈与黑煤球晕染！） */
function traceOrganicPuddle(ctx, cx, cy, rx, ry, seed) {
    const rng = makeRng(seed);
    const p1 = rng() * Math.PI * 2;
    const p2 = rng() * Math.PI * 2;
    const p3 = rng() * Math.PI * 2;
    const steps = 40;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const wobble = 1.0
            + 0.19 * Math.sin(a * 2 + p1)
            + 0.13 * Math.cos(a * 3 + p2)
            + 0.07 * Math.sin(a * 5 + p3);
        const px = cx + Math.cos(a) * rx * wobble;
        const py = cy + Math.sin(a) * ry * wobble;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
    }
    ctx.closePath();
}

/** 在水洼内绘制真实雨水反光与柔和毛细湿润暗边（夜雨沥青采用柔羽化径向湿润梯度，彻底消除硬边贴片水洼！） */
function paintRealisticPuddle(gA, gR, gB, cx, cy, rx, ry, seed, isDark) {
    if (isDark) {
        // 深夜湿润沥青：纯柔羽化径向渐变湿区（无硬边界多边形！让真实路灯与环境光顺滑拉出油亮雨夜路面质感！）
        const rng = makeRng(seed);
        const angle = rng() * Math.PI;
        const maxR = Math.max(rx, ry) * 1.45;
        gA.save();
        gA.translate(cx, cy);
        gA.rotate(angle);
        gA.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry));
        const gDark = gA.createRadialGradient(0, 0, maxR * 0.06, 0, 0, maxR);
        gDark.addColorStop(0, 'rgba(4,6,10,0.44)');
        gDark.addColorStop(0.50, 'rgba(6,8,12,0.22)');
        gDark.addColorStop(1, 'rgba(6,8,12,0)');
        gA.fillStyle = gDark;
        gA.beginPath(); gA.arc(0, 0, maxR, 0, Math.PI * 2); gA.fill();
        gA.restore();

        gR.save();
        gR.translate(cx, cy);
        gR.rotate(angle);
        gR.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry));
        const gRough = gR.createRadialGradient(0, 0, maxR * 0.08, 0, 0, maxR * 1.05);
        gRough.addColorStop(0, 'rgba(32,32,32,0.92)');
        gRough.addColorStop(0.42, 'rgba(54,54,54,0.68)');
        gRough.addColorStop(0.76, 'rgba(92,92,92,0.28)');
        gRough.addColorStop(1, 'rgba(130,130,130,0)');
        gR.fillStyle = gRough;
        gR.beginPath(); gR.arc(0, 0, maxR * 1.05, 0, Math.PI * 2); gR.fill();
        gR.restore();

        if (gB) {
            gB.save();
            gB.translate(cx, cy);
            gB.rotate(angle);
            gB.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry));
            const gFlat = gB.createRadialGradient(0, 0, maxR * 0.1, 0, 0, maxR * 0.85);
            gFlat.addColorStop(0, 'rgba(128,128,128,0.85)');
            gFlat.addColorStop(1, 'rgba(128,128,128,0)');
            gB.fillStyle = gFlat;
            gB.beginPath(); gB.arc(0, 0, maxR * 0.85, 0, Math.PI * 2); gB.fill();
            gB.restore();
        }
        return;
    }

    // 日间晴空水洼（供晴日花房等白昼场景使用）
    for (const [scaleMul, alpha] of [[1.20, 0.14], [1.11, 0.22], [1.04, 0.26]]) {
        gA.save();
        traceOrganicPuddle(gA, cx, cy, rx * scaleMul, ry * scaleMul, seed);
        gA.fillStyle = `rgba(30,36,44,${alpha})`;
        gA.fill();
        gA.restore();
    }

    gR.save();
    traceOrganicPuddle(gR, cx, cy, rx * 1.15, ry * 1.15, seed);
    gR.fillStyle = 'rgb(92,92,92)';
    gR.fill();
    gR.restore();

    gA.save();
    traceOrganicPuddle(gA, cx, cy, rx, ry, seed);
    const waterGrad = gA.createLinearGradient(cx - rx, cy - ry, cx + rx, cy + ry);
    waterGrad.addColorStop(0, 'rgba(98,130,162,0.42)');
    waterGrad.addColorStop(0.45, 'rgba(148,180,208,0.48)');
    waterGrad.addColorStop(0.72, 'rgba(176,202,224,0.44)');
    waterGrad.addColorStop(1, 'rgba(84,112,142,0.38)');
    gA.fillStyle = waterGrad;
    gA.fill();

    gA.clip();
    const sheen = gA.createLinearGradient(cx - rx * 0.8, cy - ry * 0.6, cx + rx * 0.5, cy + ry * 0.5);
    sheen.addColorStop(0, 'rgba(235,246,255,0)');
    sheen.addColorStop(0.46, 'rgba(238,248,255,0.28)');
    sheen.addColorStop(0.58, 'rgba(235,246,255,0)');
    gA.fillStyle = sheen;
    gA.fillRect(cx - rx * 1.3, cy - ry * 1.3, rx * 2.6, ry * 2.6);
    gA.restore();

    gA.save();
    traceOrganicPuddle(gA, cx, cy, rx, ry, seed);
    gA.strokeStyle = 'rgba(46,58,72,0.28)';
    gA.lineWidth = 1.5;
    gA.stroke();
    gA.restore();

    gR.save();
    traceOrganicPuddle(gR, cx, cy, rx, ry, seed);
    gR.fillStyle = 'rgb(10,10,10)';
    gR.fill();
    gR.restore();

    if (gB) {
        gB.save();
        traceOrganicPuddle(gB, cx, cy, rx, ry, seed);
        gB.fillStyle = 'rgb(128,128,128)';
        gB.fill();
        gB.restore();
    }
}

export function createAsphaltTextures(opts = {}) {
    const key = `asphalt:${JSON.stringify(opts)}`;
    return cachedSign(key, () => _buildAsphaltTextures(opts));
}

function _buildAsphaltTextures(opts = {}) {
    const w = opts.pixel ? 256 : 1024;
    const h = opts.pixel ? 256 : 1024;
    const physW = opts.pixel ? 256 : 512;
    const physH = opts.pixel ? 256 : 512;
    const { canvas: cA, ctx: gA } = makeCanvas(physW, physH);
    const { canvas: cR, ctx: gR } = makeCanvas(physW, physH);
    const { canvas: cB, ctx: gB } = makeCanvas(physW, physH);
    if (!opts.pixel) {
        gA.scale(0.5, 0.5);
        gR.scale(0.5, 0.5);
        gB.scale(0.5, 0.5);
    }
    const rng = makeRng(opts.seed || 4201);

    gA.fillStyle = opts.dark ? '#1c2026' : '#565c66';
    gA.fillRect(0, 0, w, h);
    gR.fillStyle = opts.wet ? (opts.dark ? 'rgb(124,124,124)' : 'rgb(186,186,186)') : 'rgb(226,226,226)';
    gR.fillRect(0, 0, w, h);
    gB.fillStyle = 'rgb(128,128,128)';
    gB.fillRect(0, 0, w, h);

    // 沥青骨料 + 柔和胎痕暗带 + 细微补丁接缝
    if (!opts.pixel) {
        gA.fillStyle = 'rgba(12,15,20,0.09)';
        gA.fillRect(w * 0.24, 0, w * 0.14, h);
        gA.fillRect(w * 0.62, 0, w * 0.14, h);
    }

    const grainSeed = (opts.seed || 4201) + 77;
    stampFastGrain(gA, w, h, grainSeed, {
        count: opts.pixel ? 260 : 380,
        size: opts.pixel ? 2 : 3,
        lightColor: 'rgba(245,245,245,0.055)',
        darkColor: 'rgba(18,18,18,0.055)',
    });
    stampFastGrain(gB, w, h, grainSeed + 19, {
        count: opts.pixel ? 240 : 360,
        size: opts.pixel ? 2 : 3,
        bump: true,
        bumpMin: 104,
        bumpSpan: 48,
    });

    // 细微沥青龟裂纹
    if (opts.cracks) {
        gA.strokeStyle = 'rgba(8,10,14,0.48)';
        gA.lineWidth = 2;
        for (let k = 0; k < 10; k++) {
            let cx = rng() * w;
            let cy = rng() * h;
            gA.beginPath();
            gA.moveTo(cx, cy);
            for (let s = 0; s < 8; s++) {
                cx += (rng() - 0.5) * 90;
                cy += (rng() - 0.5) * 90;
                gA.lineTo(cx, cy);
            }
            gA.stroke();
        }
    }

    // 路边飘落暗湿枯红叶（写实深褐酒红湿叶，绝非鲜橙彩纸屑！）
    if (opts.autumnLeaves) {
        const leafCols = opts.dark
            ? ['#4d2219', '#5a2b1d', '#3e2318', '#52311b']
            : ['#8a3022', '#a84226', '#6e281d', '#9e5c2c'];
        for (let i = 0; i < 48; i++) {
            const side = rng() > 0.35 ? rng() * 0.20 : 0.82 + rng() * 0.16;
            const lx = side * w;
            const ly = rng() * h;
            gA.save();
            gA.translate(lx, ly);
            gA.rotate(rng() * Math.PI * 2);
            gA.fillStyle = leafCols[Math.floor(rng() * leafCols.length)];
            gA.beginPath();
            gA.ellipse(0, 0, 5 + rng() * 5, 2.2 + rng() * 2.4, 0, 0, Math.PI * 2);
            gA.fill();
            gA.restore();
        }
    }

    // 交通标线先画于沥青上，再叠加路面颗粒磨损与真实水洼（夜雨山道旧标线克制褪色，绝不崭新刺眼！）
    const paintColor = opts.dark ? 'rgba(196,200,206,0.52)' : 'rgba(242,245,248,0.92)';
    gA.fillStyle = paintColor;
    if (opts.edgeLines) {
        const lw = Math.round(w * 0.020);
        gA.fillRect(Math.round(w * 0.07), 0, lw, h);
        gA.fillRect(Math.round(w * 0.91), 0, lw, h);
    }
    if (opts.centerDashed) {
        const lw = Math.round(w * 0.016);
        const cx = Math.round(w * 0.49);
        for (let y = 24; y < h; y += Math.round(h * 0.14)) {
            gA.fillRect(cx, y, lw, Math.round(h * 0.075));
        }
    }
    if (opts.crosswalk) {
        const stripeW = Math.round(w * 0.056);
        const stripeH = Math.round(h * 0.17);
        for (let i = 0; i < 5; i++) {
            gA.fillRect(Math.round(w * 0.56 + i * w * 0.085), Math.round(h * 0.72), stripeW, stripeH);
        }
        gA.fillRect(Math.round(w * 0.54), Math.round(h * 0.65), Math.round(w * 0.44), Math.round(h * 0.026));
        gA.fillRect(Math.round(w * 0.04), Math.round(h * 0.73), Math.round(w * 0.42), Math.round(h * 0.022));
    }

    // 晴日花房街角专属：贴合圆角路缘的流畅白色外側線 + 停止線（彻底复刻 frame_005！）
    if (opts.cornerRoadMarkings) {
        const worldW = opts.worldW || 12.76;
        const worldD = opts.worldD || 11.56;
        const toCx = (wx) => ((wx + worldW * 0.5) / worldW) * w;
        const toCy = (wz) => ((wz + worldD * 0.5) / worldD) * h;

        gA.save();
        gA.strokeStyle = paintColor;
        gA.lineWidth = Math.round(w * 0.014);
        gA.lineCap = 'butt';
        // 连续圆弧白色路边外侧线（前路 z=3.48 → 圆角过渡 → 右路 x=4.42）
        gA.beginPath();
        gA.moveTo(0, toCy(3.48));
        gA.lineTo(toCx(3.02), toCy(3.48));
        gA.quadraticCurveTo(toCx(4.42), toCy(3.48), toCx(4.42), toCy(2.07));
        gA.lineTo(toCx(4.42), 0);
        gA.stroke();

        // 右侧车道横向白色停止线（位于「止まれ」正前方，与外侧线精准衔接！）
        gA.fillStyle = paintColor;
        gA.fillRect(toCx(4.42), toCy(opts.stopLineZ !== undefined ? opts.stopLineZ : 1.75), toCx(6.32) - toCx(4.42), Math.round(h * 0.022));
        gA.restore();
    }

    if (opts.roadText) {
        gA.save();
        gA.translate(w * (opts.textX || 0.5), h * (opts.textY || 0.42));
        if (opts.textRot) gA.rotate(opts.textRot);
        gA.textAlign = 'center';
        gA.textBaseline = 'middle';
        // 日式道路标准纵向拉长粗黑体漆字（复刻 frame_005 右下角利落「止まれ」！）
        gA.scale(opts.textStretchX || 1.0, opts.textStretchY || 1.38);
        const fSize = Math.round(w * (opts.textScale || 0.072));
        gA.font = `900 ${fSize}px "Yu Gothic", "Meiryo", "Noto Sans SC", sans-serif`;
        gA.fillStyle = opts.dark ? 'rgba(190,196,204,0.48)' : 'rgba(244,246,250,0.92)';
        const chars = Array.from(opts.roadText);
        if (opts.verticalText) {
            const stepY = fSize * 1.04;
            const y0 = -((chars.length - 1) * stepY) * 0.5;
            chars.forEach((ch, idx) => gA.fillText(ch, 0, y0 + idx * stepY));
        } else {
            const stepX = fSize * 1.08;
            const x0 = -((chars.length - 1) * stepX) * 0.5;
            chars.forEach((ch, idx) => gA.fillText(ch, x0 + idx * stepX, 0));
        }
        gA.restore();
    }

    if (opts.hydrant) {
        // 精准比例日式路面黄色「消火栓」标识框（左侧铸铁黄盖 + 右侧工整竖/横字 + 细微颗粒磨损！）
        const hx = w * (opts.hydrantX !== undefined ? opts.hydrantX : 0.16);
        const hy = h * (opts.hydrantY !== undefined ? opts.hydrantY : 0.82);
        const hw = w * 0.145;
        const hh = h * 0.088;
        gA.save();
        gA.strokeStyle = '#dfb530';
        gA.lineWidth = Math.round(w * 0.0085);
        gA.strokeRect(hx, hy, hw, hh);
        // 左侧带内嵌铁框的消火栓井盖
        gA.fillStyle = '#d8ae2c';
        gA.fillRect(hx + hw * 0.10, hy + hh * 0.18, hw * 0.34, hh * 0.64);
        gA.strokeStyle = '#4a4220';
        gA.lineWidth = 2.5;
        gA.strokeRect(hx + hw * 0.10, hy + hh * 0.18, hw * 0.34, hh * 0.64);
        // 右侧清晰规整的「消火栓」交通字样
        gA.fillStyle = '#e2ba34';
        gA.textAlign = 'center';
        gA.textBaseline = 'middle';
        gA.font = `900 ${Math.round(w * 0.024)}px "Yu Gothic", "Noto Sans SC", sans-serif`;
        gA.fillText('消火栓', hx + hw * 0.72, hy + hh * 0.52);
        gA.restore();
    }

    // 路面油漆微磨损颗粒（高速平铺印章取代 2200 次散点循环）
    if (!opts.pixel) {
        stampFastGrain(gA, w, h, (opts.seed || 4201) + 511, {
            count: 240,
            size: 3,
            singleColor: opts.dark ? 'rgba(26,30,36,0.22)' : 'rgba(76,82,92,0.28)',
        });
    }

    // 真实清晰有机水洼（带毛细深湿边 + 镜面天空蓝反射，精准避开字样核心！）
    if (opts.wet) {
        const customPuddles = Array.isArray(opts.customPuddles) ? opts.customPuddles : null;
        if (customPuddles) {
            customPuddles.forEach(([ux, uy, urx, ury], idx) => {
                paintRealisticPuddle(gA, gR, gB, ux * w, uy * h, urx * w, ury * h, (opts.seed || 2026) + idx * 97, Boolean(opts.dark));
            });
        } else {
            const puddles = opts.puddles || 8;
            for (let i = 0; i < puddles; i++) {
                const px = w * (0.14 + rng() * 0.72);
                const py = h * (0.10 + rng() * 0.80);
                const rx = w * (0.045 + rng() * 0.075);
                const ry = h * (0.035 + rng() * 0.065);
                paintRealisticPuddle(gA, gR, gB, px, py, rx, ry, (opts.seed || 4201) + i * 131, Boolean(opts.dark));
            }
        }
    }

    return {
        map: toTexture(cA, { pixel: opts.pixel, repeat: opts.repeat }),
        roughnessMap: toTexture(cR, { srgb: false, pixel: opts.pixel, repeat: opts.repeat }),
        bumpMap: toTexture(cB, { srgb: false, pixel: opts.pixel, repeat: opts.repeat }),
    };
}

/** 晴日花房专属：不规则多边形湿润石板铺地（绝非呆板网格！） */
export function createFlagstoneTextures(opts = {}) {
    return cachedSign(`flagstone:${JSON.stringify(opts)}`, () => _buildFlagstoneTextures(opts));
}

function _buildFlagstoneTextures(opts = {}) {
    const w = 1024;
    const h = 1024;
    const { canvas: cA, ctx: gA } = makeCanvas(512, 512);
    const { canvas: cR, ctx: gR } = makeCanvas(512, 512);
    const { canvas: cB, ctx: gB } = makeCanvas(512, 512);
    gA.scale(0.5, 0.5);
    gR.scale(0.5, 0.5);
    gB.scale(0.5, 0.5);
    const rng = makeRng(opts.seed || 5051);

    // 灰缝底色（贴近 frame_005 沉稳湿润石板灰度，避免泛白过曝！）
    gA.fillStyle = '#5e646d';
    gA.fillRect(0, 0, w, h);
    gR.fillStyle = 'rgb(210,210,210)';
    gR.fillRect(0, 0, w, h);
    gB.fillStyle = 'rgb(48,48,48)';
    gB.fillRect(0, 0, w, h);

    // 生成错缝乱形石板（自然建筑铺装）
    const rows = 12;
    const rh = h / rows;
    const stonePalette = ['#9aa0aa', '#a4aab3', '#8f96a0', '#aeb2b8', '#9599a2', '#a29f99'];
    for (let r = 0; r < rows; r++) {
        let x = -20;
        const y0 = r * rh;
        while (x < w + 20) {
            const sw = 72 + rng() * 110;
            const sh = rh - 6;
            const col = stonePalette[Math.floor(rng() * stonePalette.length)];
            const pts = [
                [x + 4 + (rng() - 0.5) * 6, y0 + 3],
                [x + sw - 4 + (rng() - 0.5) * 6, y0 + 3 + (rng() - 0.5) * 5],
                [x + sw - 3 + (rng() - 0.5) * 8, y0 + sh - 3],
                [x + 3 + (rng() - 0.5) * 8, y0 + sh - 3 + (rng() - 0.5) * 5],
            ];
            const drawPoly = (ctx, fill) => {
                ctx.fillStyle = fill;
                ctx.beginPath();
                ctx.moveTo(pts[0][0], pts[0][1]);
                for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
                ctx.closePath();
                ctx.fill();
            };
            drawPoly(gA, col);
            const bv = 192 + Math.floor(rng() * 38);
            drawPoly(gB, `rgb(${bv},${bv},${bv})`);
            const rv = 152 + Math.floor(rng() * 52);
            drawPoly(gR, `rgb(${rv},${rv},${rv})`);
            x += sw;
        }
    }

    // 雨后晴天石板清晰有机水洼（带深色湿石毛细边 + 明亮天空倒影，复刻 frame_005/009！）
    for (let i = 0; i < 4; i++) {
        const px = 170 + rng() * 680;
        const py = 170 + rng() * 680;
        const rx = 70 + rng() * 88;
        const ry = 55 + rng() * 72;
        paintRealisticPuddle(gA, gR, gB, px, py, rx, ry, (opts.seed || 5051) + i * 71, false);
    }

    const repeat = opts.repeat || [2, 2];
    return {
        map: toTexture(cA, { repeat }),
        roughnessMap: toTexture(cR, { srgb: false, repeat }),
        bumpMap: toTexture(cB, { srgb: false, repeat }),
    };
}

/** 晴日花房专属：全幅多格有机温室玻璃 PBR 贴图组（map + roughnessMap：每面墙/每坡顶独立冷暖天光云影、深青镜面反射对比、水汽凝结、沿坡雨痕，彻底告别单一重复贴图！） */
export function createConservatoryGlassTextures(opts = {}) {
    return cachedSign(`conservatory_glass:${JSON.stringify(opts)}`, () => _buildConservatoryGlassTextures(opts));
}

function _buildConservatoryGlassTextures(opts = {}) {
    const variant = opts.variant || 'wall'; // 'roof' | 'wall' | 'door' | 'gable'
    const isDoor = variant === 'door';
    const isRoof = variant === 'roof';
    const slopeAlongU = opts.slopeAxis === 'u';
    const w = isDoor ? 512 : 1024;
    const h = isRoof ? 1024 : 512;
    const { canvas: cA, ctx } = makeCanvas(w >> 1, h >> 1);
    const { canvas: cR, ctx: gR } = makeCanvas(w >> 1, h >> 1);
    ctx.scale(0.5, 0.5);
    gR.scale(0.5, 0.5);
    const rng = makeRng(opts.seed || (isRoof ? 7309 : (isDoor ? 7317 : 7301)));

    // 1. 真实建筑温室玻璃基膜（带通透微绿/天青基底与深浅镜面对比，在晴空下清晰立体且不遮挡室内花植！）
    const baseGrad = slopeAlongU
        ? ctx.createLinearGradient(0, 0, w, 0)
        : ctx.createLinearGradient(0, 0, 0, h);
    if (isRoof) {
        if (opts.skyTint === 'houseShadow') {
            baseGrad.addColorStop(0, 'rgba(92, 118, 138, 0.34)');
            baseGrad.addColorStop(0.48, 'rgba(170, 198, 218, 0.16)');
            baseGrad.addColorStop(1, 'rgba(78, 104, 118, 0.38)');
        } else {
            baseGrad.addColorStop(0, 'rgba(116, 152, 178, 0.32)');
            baseGrad.addColorStop(0.50, 'rgba(196, 222, 240, 0.16)');
            baseGrad.addColorStop(1, 'rgba(96, 128, 142, 0.36)');
        }
    } else if (opts.canopyTint) {
        baseGrad.addColorStop(0, 'rgba(94, 138, 134, 0.30)');
        baseGrad.addColorStop(0.58, 'rgba(176, 210, 206, 0.14)');
        baseGrad.addColorStop(1, 'rgba(84, 124, 116, 0.34)');
    } else {
        baseGrad.addColorStop(0, 'rgba(118, 158, 186, 0.25)');
        baseGrad.addColorStop(0.58, 'rgba(198, 224, 242, 0.12)');
        baseGrad.addColorStop(1, 'rgba(114, 144, 152, 0.29)');
    }
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, w, h);

    gR.fillStyle = 'rgb(14,14,14)';
    gR.fillRect(0, 0, w, h);

    // 2. 分格独立光学性格（每块玻璃拥有不同倾角的深空反射 / 亮云高光 / 室内花卉暖反光 / 樟树冷影，复刻 frame_006 丰富晶莹玻璃！）
    const cols = opts.cols || (isDoor ? 2 : 8);
    const rows = opts.rows || (isRoof ? 7 : 2);
    const cw = w / cols;
    const ch = h / rows;
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const x0 = c * cw;
            const y0 = r * ch;
            const roll = rng();
            const ang = (rng() - 0.5) * 1.2;
            const gPane = ctx.createLinearGradient(
                x0 + (ang > 0 ? 0 : cw * 0.35), y0,
                x0 + cw * (0.55 + Math.cos(ang) * 0.45), y0 + ch * (0.7 + rng() * 0.35)
            );
            if (roll > 0.66) {
                // 映出亮白云块与深天蓝对比的通透格
                gPane.addColorStop(0, `rgba(252, 255, 255, ${(0.36 + rng() * 0.20).toFixed(3)})`);
                gPane.addColorStop(0.46, 'rgba(210, 232, 246, 0.05)');
                gPane.addColorStop(1, 'rgba(66, 94, 118, 0.24)');
            } else if (roll < 0.22 && opts.floraBounce) {
                // 侧窗映出室内绣球/红陶盆的温暖折射反光
                gPane.addColorStop(0, 'rgba(92, 126, 154, 0.18)');
                gPane.addColorStop(0.54, 'rgba(246, 212, 198, 0.17)');
                gPane.addColorStop(1, 'rgba(176, 158, 198, 0.22)');
            } else if (roll < 0.44) {
                // 映出周围大樟树与屋檐阴影的深青绿反射格
                gPane.addColorStop(0, 'rgba(58, 96, 90, 0.28)');
                gPane.addColorStop(0.52, 'rgba(164, 198, 200, 0.06)');
                gPane.addColorStop(1, 'rgba(244, 252, 255, 0.26)');
            } else {
                // 洁净微蓝透明格
                gPane.addColorStop(0, 'rgba(84, 118, 146, 0.18)');
                gPane.addColorStop(0.55, 'rgba(220, 238, 250, 0.04)');
                gPane.addColorStop(1, 'rgba(250, 254, 255, 0.30)');
            }
            ctx.fillStyle = gPane;
            ctx.fillRect(x0 + 2, y0 + 2, cw - 4, ch - 4);

            // 玻璃四周边缘微暗油灰压条 + 玻璃截面青绿折射边（立刻赋予每格玻璃实体存在感！）
            ctx.strokeStyle = 'rgba(58, 76, 82, 0.34)';
            ctx.lineWidth = 3;
            ctx.strokeRect(x0 + 1.5, y0 + 1.5, cw - 3, ch - 3);
            ctx.strokeStyle = 'rgba(248, 254, 255, 0.42)';
            ctx.lineWidth = 2;
            ctx.strokeRect(x0 + 5, y0 + 5, cw - 10, ch - 10);

            // 下沿差异化温室水汽、轻尘与苔痕（同步写入 roughnessMap 形成真实雾面/镜面质感差异！）
            const mistStr = 0.14 + rng() * 0.24;
            if (slopeAlongU) {
                const mistW = cw * (0.20 + rng() * 0.28);
                const sillMist = ctx.createLinearGradient(x0 + cw - mistW, 0, x0 + cw, 0);
                sillMist.addColorStop(0, 'rgba(140, 162, 158, 0)');
                sillMist.addColorStop(1, `rgba(118, 140, 134, ${mistStr.toFixed(3)})`);
                ctx.fillStyle = sillMist;
                ctx.fillRect(x0 + cw - mistW, y0 + 3, mistW - 3, ch - 6);

                const rMist = gR.createLinearGradient(x0 + cw - mistW, 0, x0 + cw, 0);
                rMist.addColorStop(0, 'rgba(14,14,14,0)');
                rMist.addColorStop(1, `rgba(165,165,165,${(0.45 + rng() * 0.45).toFixed(2)})`);
                gR.fillStyle = rMist;
                gR.fillRect(x0 + cw - mistW, y0 + 3, mistW - 3, ch - 6);
            } else {
                const mistH = ch * (0.20 + rng() * 0.26);
                const sillMist = ctx.createLinearGradient(0, y0 + ch - mistH, 0, y0 + ch);
                sillMist.addColorStop(0, 'rgba(182, 202, 200, 0)');
                sillMist.addColorStop(1, `rgba(144, 166, 162, ${mistStr.toFixed(3)})`);
                ctx.fillStyle = sillMist;
                ctx.fillRect(x0 + 3, y0 + ch - mistH, cw - 6, mistH - 3);

                const rMist = gR.createLinearGradient(0, y0 + ch - mistH, 0, y0 + ch);
                rMist.addColorStop(0, 'rgba(14,14,14,0)');
                rMist.addColorStop(1, `rgba(158,158,158,${(0.42 + rng() * 0.45).toFixed(2)})`);
                gR.fillStyle = rMist;
                gR.fillRect(x0 + 3, y0 + ch - mistH, cw - 6, mistH - 3);
            }

            // 屋顶玻璃特有：严格沿坡面向下流淌的雨水矿物干渍与轻微尘迹（复刻 frame_006 沧桑写实感！）
            if (isRoof && rng() > 0.25) {
                const dripCount = 2 + Math.floor(rng() * 4);
                for (let d = 0; d < dripCount; d++) {
                    if (slopeAlongU) {
                        const dy = y0 + 8 + rng() * (ch - 16);
                        const dLen = cw * (0.35 + rng() * 0.58);
                        const dg = ctx.createLinearGradient(x0, dy, x0 + dLen, dy);
                        dg.addColorStop(0, 'rgba(98, 114, 110, 0.30)');
                        dg.addColorStop(0.65, 'rgba(230, 240, 242, 0.16)');
                        dg.addColorStop(1, 'rgba(230, 240, 242, 0)');
                        ctx.fillStyle = dg;
                        ctx.fillRect(x0 + 2, dy, dLen, 2.5 + rng() * 5.5);
                        gR.fillStyle = 'rgba(148,148,148,0.55)';
                        gR.fillRect(x0 + 2, dy, dLen, 3 + rng() * 5.5);
                    } else {
                        const dx = x0 + 8 + rng() * (cw - 16);
                        const dLen = ch * (0.35 + rng() * 0.58);
                        const dg = ctx.createLinearGradient(dx, y0, dx, y0 + dLen);
                        dg.addColorStop(0, 'rgba(98, 114, 110, 0.30)');
                        dg.addColorStop(0.65, 'rgba(230, 240, 242, 0.16)');
                        dg.addColorStop(1, 'rgba(230, 240, 242, 0)');
                        ctx.fillStyle = dg;
                        ctx.fillRect(dx, y0 + 2, 2.5 + rng() * 5.5, dLen);
                        gR.fillStyle = 'rgba(148,148,148,0.55)';
                        gR.fillRect(dx, y0 + 2, 3 + rng() * 5.5, dLen);
                    }
                }
            }
        }
    }

    // 3. 跨格不规则蓬松白云与晴空深浅倒影（每面墙/每坡顶云形独一无二，高对比呈现真实玻璃质感！）
    const cloudCount = isRoof ? 26 : (isDoor ? 6 : 14);
    for (let i = 0; i < cloudCount; i++) {
        const cx = rng() * w;
        const cy = rng() * h;
        const rx = (isRoof ? 72 : 52) + rng() * 175;
        const ry = 22 + rng() * 76;
        const isDarkReflect = rng() < 0.34;
        const op = (isRoof ? 0.24 : 0.16) + rng() * 0.24;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(-0.35 + (rng() - 0.5) * 1.05);
        const cg = ctx.createRadialGradient(0, 0, 5, 0, 0, rx);
        if (isDarkReflect) {
            cg.addColorStop(0, `rgba(48, 72, 92, ${(op * 0.85).toFixed(3)})`);
            cg.addColorStop(0.55, `rgba(68, 96, 118, ${(op * 0.38).toFixed(3)})`);
            cg.addColorStop(1, 'rgba(68, 96, 118, 0)');
        } else {
            cg.addColorStop(0, `rgba(255, 255, 255, ${op.toFixed(3)})`);
            cg.addColorStop(0.52, `rgba(234, 247, 255, ${(op * 0.50).toFixed(3)})`);
            cg.addColorStop(1, 'rgba(234, 247, 255, 0)');
        }
        ctx.scale(1, ry / rx);
        ctx.fillStyle = cg;
        ctx.beginPath(); ctx.arc(0, 0, rx, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    }

    // 4. 1~2 道随机偏角柔和掠射天光高光带（角度、位置、宽度随面变化，绝非复制贴图）
    const glintCount = isDoor ? 1 : 2;
    for (let k = 0; k < glintCount; k++) {
        ctx.save();
        ctx.translate(w * (0.18 + rng() * 0.64), h * (0.20 + rng() * 0.60));
        ctx.rotate(-0.28 - rng() * 0.58);
        const gw = 44 + rng() * 110;
        const op = (isRoof ? 0.26 : 0.19) + rng() * 0.14;
        const gg = ctx.createLinearGradient(-gw * 0.5, 0, gw * 0.5, 0);
        gg.addColorStop(0, 'rgba(255,255,255,0)');
        gg.addColorStop(0.42, `rgba(255,255,255,${op.toFixed(3)})`);
        gg.addColorStop(0.74, `rgba(238,249,255,${(op * 0.68).toFixed(3)})`);
        gg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = gg;
        ctx.fillRect(-gw * 0.5, -Math.max(w, h), gw, Math.max(w, h) * 2);
        ctx.restore();
    }

    // 5. 雨后温室玻璃细微水珠、凝露与干涸水环
    const dropCount = isDoor ? 34 : (isRoof ? 160 : 84);
    for (let i = 0; i < dropCount; i++) {
        const dx = 12 + rng() * (w - 24);
        const dy = 12 + rng() * (h - 24);
        const dr = 1.4 + rng() * 3.2;
        ctx.fillStyle = `rgba(68, 102, 122, ${(0.24 + rng() * 0.22).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(dx, dy + 0.9, dr, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.52 + rng() * 0.36).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(dx - dr * 0.25, dy - dr * 0.25, dr * 0.52, 0, Math.PI * 2); ctx.fill();
        if (rng() > 0.70) {
            const trail = 18 + rng() * 64;
            const tg = slopeAlongU
                ? ctx.createLinearGradient(dx - trail, dy, dx, dy)
                : ctx.createLinearGradient(dx, dy - trail, dx, dy);
            tg.addColorStop(0, 'rgba(238,248,255,0)');
            tg.addColorStop(1, 'rgba(242,250,255,0.32)');
            ctx.strokeStyle = tg;
            ctx.lineWidth = Math.max(1, dr * 0.52);
            ctx.beginPath();
            if (slopeAlongU) { ctx.moveTo(dx - trail, dy); ctx.lineTo(dx, dy); }
            else { ctx.moveTo(dx, dy - trail); ctx.lineTo(dx, dy); }
            ctx.stroke();
        }
    }

    const repeat = opts.repeat || [1, 1];
    return {
        map: toTexture(cA, { repeat }),
        roughnessMap: toTexture(cR, { srgb: false, repeat }),
    };
}

/** 晴日花房玻璃单贴图兼容导出 */
export function createAnimeGlassTexture(opts = {}) {
    return createConservatoryGlassTextures(opts).map;
}

/** 晴日花房专属：真实冲孔洞洞板纹理（Pegboard） */
export function createPegboardTexture() {
    return cachedSign('pegboard', () => _buildPegboardTexture());
}

function _buildPegboardTexture() {
    const { canvas, ctx } = makeCanvas(512, 256);
    ctx.fillStyle = '#ebe4d4';
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = '#4e463e';
    for (let y = 16; y < 248; y += 18) {
        for (let x = 16; x < 504; x += 18) {
            ctx.beginPath();
            ctx.arc(x, y, 3.2, 0, Math.PI * 2);
            ctx.fill();
        }
    }
    return toTexture(canvas);
}

/** 晴日花房专属：日式瓦片屋顶贴图（Kawara 瓦） */
export function createKawaraRoofTextures(opts = {}) {
    return cachedSign(`kawara:${JSON.stringify(opts)}`, () => _buildKawaraRoofTextures(opts));
}

function _buildKawaraRoofTextures(opts = {}) {
    const w = 512;
    const h = 512;
    const { canvas: cA, ctx: gA } = makeCanvas(w, h);
    const { canvas: cB, ctx: gB } = makeCanvas(w, h);
    const rng = makeRng(opts.seed || 722);

    gA.fillStyle = opts.base || '#4d5d69';
    gA.fillRect(0, 0, w, h);
    gB.fillStyle = 'rgb(120,120,120)';
    gB.fillRect(0, 0, w, h);

    const rows = 14;
    const cols = 12;
    const rh = h / rows;
    const cw = w / cols;
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const x = c * cw;
            const y = r * rh;
            const g = gA.createLinearGradient(x, y, x + cw, y);
            const dv = Math.floor((rng() - 0.5) * 18);
            g.addColorStop(0, `rgba(20,25,32,0.34)`);
            g.addColorStop(0.45, `rgba(255,255,255,${0.09 + dv * 0.002})`);
            g.addColorStop(1, `rgba(12,16,22,0.42)`);
            gA.fillStyle = g;
            gA.fillRect(x, y, cw, rh - 2);
            gA.fillStyle = 'rgba(10,12,16,0.45)';
            gA.fillRect(x, y + rh - 3, cw, 3);

            const bg = gB.createLinearGradient(x, y, x + cw, y);
            bg.addColorStop(0, 'rgb(60,60,60)');
            bg.addColorStop(0.5, 'rgb(225,225,225)');
            bg.addColorStop(1, 'rgb(60,60,60)');
            gB.fillStyle = bg;
            gB.fillRect(x, y, cw, rh - 3);
        }
    }
    const repeat = opts.repeat || [2, 2];
    return {
        map: toTexture(cA, { repeat }),
        bumpMap: toTexture(cB, { srgb: false, repeat }),
    };
}

/** 雨夜旧站专属：山坡砌石石垣护坡贴图（石垣 Ishigaki） */
export function createStoneWallTextures(opts = {}) {
    return cachedSign(`stone_wall:${JSON.stringify(opts)}`, () => _buildStoneWallTextures(opts));
}

function _buildStoneWallTextures(opts = {}) {
    const w = 512;
    const h = 512;
    const { canvas: cA, ctx: gA } = makeCanvas(w, h);
    const { canvas: cB, ctx: gB } = makeCanvas(w, h);
    const rng = makeRng(opts.seed || 8112);

    gA.fillStyle = '#1e221e';
    gA.fillRect(0, 0, w, h);
    gB.fillStyle = 'rgb(36,36,36)';
    gB.fillRect(0, 0, w, h);

    const rows = 10;
    const rh = h / rows;
    const tones = ['#4f5350', '#444845', '#585a53', '#3b403c', '#53514a'];
    for (let r = 0; r < rows; r++) {
        let x = (r % 2) * -28;
        while (x < w) {
            const sw = 54 + rng() * 58;
            gA.fillStyle = tones[Math.floor(rng() * tones.length)];
            gA.fillRect(x + 3, r * rh + 3, sw - 6, rh - 6);
            // 石缝苔藓绿意
            if (rng() > 0.52) {
                gA.fillStyle = 'rgba(46,74,42,0.52)';
                gA.fillRect(x + 2, r * rh + rh - 9, sw - 4, 8);
            }
            const bv = 178 + Math.floor(rng() * 56);
            gB.fillStyle = `rgb(${bv},${bv},${bv})`;
            gB.fillRect(x + 4, r * rh + 4, sw - 8, rh - 8);
            x += sw;
        }
    }
    const repeat = opts.repeat || [3, 1];
    return {
        map: toTexture(cA, { repeat }),
        bumpMap: toTexture(cB, { srgb: false, repeat }),
    };
}

/** 红砖矮墙贴图 */
export function createBrickTextures(opts = {}) {
    return cachedSign(`brick:${JSON.stringify(opts)}`, () => _buildBrickTextures(opts));
}

function _buildBrickTextures(opts = {}) {
    const w = 512;
    const h = 512;
    const { canvas: cA, ctx: gA } = makeCanvas(w, h);
    const { canvas: cB, ctx: gB } = makeCanvas(w, h);
    const rng = makeRng(opts.seed || 711);

    gA.fillStyle = opts.mortar || '#cdc4b7';
    gA.fillRect(0, 0, w, h);
    gB.fillStyle = 'rgb(60,60,60)';
    gB.fillRect(0, 0, w, h);

    const rows = 12;
    const cols = 6;
    const rh = h / rows;
    const cw = w / cols;
    const gap = 4;
    const palette = opts.palette || ['#a8634a', '#98553e', '#b67157', '#8b4d39', '#b06d52'];

    for (let r = 0; r < rows; r++) {
        const shift = (r % 2) * (cw * 0.5);
        for (let c = -1; c <= cols; c++) {
            const x = c * cw + shift + gap * 0.5;
            const y = r * rh + gap * 0.5;
            const bw = cw - gap;
            const bh = rh - gap;
            gA.fillStyle = palette[Math.floor(rng() * palette.length)];
            gA.fillRect(x, y, bw, bh);
            gA.fillStyle = `rgba(255,245,230,${(rng() * 0.09).toFixed(3)})`;
            gA.fillRect(x, y, bw, bh * 0.4);
            gA.fillStyle = `rgba(30,15,10,${(rng() * 0.14).toFixed(3)})`;
            gA.fillRect(x, y + bh * 0.7, bw, bh * 0.3);

            const bv = 190 + Math.floor(rng() * 45);
            gB.fillStyle = `rgb(${bv},${bv},${bv})`;
            gB.fillRect(x, y, bw, bh);
        }
    }
    const dirt = gA.createLinearGradient(0, h * 0.72, 0, h);
    dirt.addColorStop(0, 'rgba(30,26,20,0)');
    dirt.addColorStop(1, 'rgba(30,26,20,0.24)');
    gA.fillStyle = dirt;
    gA.fillRect(0, h * 0.72, w, h * 0.28);

    const repeat = opts.repeat || [2, 1];
    return {
        map: toTexture(cA, { repeat }),
        bumpMap: toTexture(cB, { srgb: false, repeat }),
    };
}

/** 人行道铺砖 / 站台混凝土方砖贴图 */
export function createSidewalkTextures(opts = {}) {
    return cachedSign(`sidewalk:${JSON.stringify(opts)}`, () => _buildSidewalkTextures(opts));
}

function _buildSidewalkTextures(opts = {}) {
    const w = opts.pixel ? 256 : 512;
    const h = opts.pixel ? 256 : 512;
    const { canvas: cA, ctx: gA } = makeCanvas(w, h);
    const { canvas: cR, ctx: gR } = makeCanvas(w, h);
    const { canvas: cB, ctx: gB } = makeCanvas(w, h);
    const rng = makeRng(opts.seed || 992);

    gA.fillStyle = opts.base || '#c8cbd0';
    gA.fillRect(0, 0, w, h);
    gR.fillStyle = opts.wet ? 'rgb(148,148,148)' : 'rgb(215,215,215)';
    gR.fillRect(0, 0, w, h);
    gB.fillStyle = 'rgb(200,200,200)';
    gB.fillRect(0, 0, w, h);

    const grid = opts.grid || 8;
    const cell = w / grid;
    for (let gx = 0; gx < grid; gx++) {
        for (let gy = 0; gy < grid; gy++) {
            const tint = (rng() - 0.5) * 18;
            gA.fillStyle = tint > 0
                ? `rgba(255,255,255,${(tint / 210).toFixed(3)})`
                : `rgba(20,24,32,${(-tint / 195).toFixed(3)})`;
            gA.fillRect(gx * cell + 2, gy * cell + 2, cell - 4, cell - 4);
        }
    }
    gA.strokeStyle = opts.grout || 'rgba(65,70,80,0.44)';
    gA.lineWidth = opts.pixel ? 2 : 3;
    gB.strokeStyle = 'rgb(52,52,52)';
    gB.lineWidth = opts.pixel ? 2 : 4;
    for (let i = 0; i <= grid; i++) {
        const p = Math.round(i * cell);
        gA.beginPath(); gA.moveTo(p, 0); gA.lineTo(p, h); gA.stroke();
        gA.beginPath(); gA.moveTo(0, p); gA.lineTo(w, p); gA.stroke();
        gB.beginPath(); gB.moveTo(p, 0); gB.lineTo(p, h); gB.stroke();
        gB.beginPath(); gB.moveTo(0, p); gB.lineTo(w, p); gB.stroke();
    }

    if (opts.autumnLeaves) {
        const cols = ['#4d221a', '#42281c', '#582a1e', '#3a2218'];
        for (let i = 0; i < 26; i++) {
            gA.fillStyle = cols[i % cols.length];
            gA.beginPath();
            gA.ellipse(rng() * w, rng() * h, 5, 2.4, rng() * Math.PI, 0, Math.PI * 2);
            gA.fill();
        }
    }

    if (opts.wet) {
        for (let i = 0; i < 7; i++) {
            const px = rng() * w;
            const py = rng() * h;
            const r = w * (0.14 + rng() * 0.20);
            const gWetA = gA.createRadialGradient(px, py, 6, px, py, r);
            gWetA.addColorStop(0, 'rgba(12,16,20,0.30)');
            gWetA.addColorStop(1, 'rgba(12,16,20,0)');
            gA.fillStyle = gWetA;
            gA.beginPath(); gA.arc(px, py, r, 0, Math.PI * 2); gA.fill();

            const gr = gR.createRadialGradient(px, py, 6, px, py, r);
            gr.addColorStop(0, 'rgb(28,28,28)');
            gr.addColorStop(1, 'rgba(148,148,148,0)');
            gR.fillStyle = gr;
            gR.beginPath(); gR.arc(px, py, r, 0, Math.PI * 2); gR.fill();
        }
    }

    const repeat = opts.repeat || [3, 3];
    return {
        map: toTexture(cA, { repeat, pixel: opts.pixel }),
        roughnessMap: toTexture(cR, { srgb: false, repeat, pixel: opts.pixel }),
        bumpMap: toTexture(cB, { srgb: false, repeat, pixel: opts.pixel }),
    };
}

/** 昭和木板壁（下見板）贴图 */
export function createWoodPlankTextures(opts = {}) {
    return cachedSign(`wood_plank:${JSON.stringify(opts)}`, () => _buildWoodPlankTextures(opts));
}

function _buildWoodPlankTextures(opts = {}) {
    const w = 512;
    const h = 512;
    const { canvas: cA, ctx: gA } = makeCanvas(w, h);
    const { canvas: cB, ctx: gB } = makeCanvas(w, h);
    const rng = makeRng(opts.seed || 303);

    gA.fillStyle = opts.base || '#503d2e';
    gA.fillRect(0, 0, w, h);
    gB.fillStyle = 'rgb(165,165,165)';
    gB.fillRect(0, 0, w, h);

    const planks = opts.planks || 14;
    const step = (opts.vertical ? w : h) / planks;
    for (let i = 0; i < planks; i++) {
        const shade = (rng() - 0.5) * 30;
        gA.fillStyle = shade > 0
            ? `rgba(255,235,205,${(shade / 250).toFixed(3)})`
            : `rgba(10,6,3,${(-shade / 190).toFixed(3)})`;
        if (opts.vertical) {
            gA.fillRect(i * step, 0, step - 2, h);
            gA.fillStyle = 'rgba(10,7,4,0.58)';
            gA.fillRect(i * step + step - 2, 0, 2, h);
            gB.fillStyle = 'rgb(40,40,40)';
            gB.fillRect(i * step + step - 3, 0, 3, h);
        } else {
            gA.fillRect(0, i * step, w, step - 2);
            gA.fillStyle = 'rgba(10,7,4,0.58)';
            gA.fillRect(0, i * step + step - 2, w, 2);
            gB.fillStyle = 'rgb(40,40,40)';
            gB.fillRect(0, i * step + step - 3, w, 3);
        }
    }
    // 竖向木压条（昭和下見板特征）
    if (!opts.vertical && opts.battens) {
        for (let bx = 64; bx < w; bx += 128) {
            gA.fillStyle = 'rgba(24,18,12,0.42)';
            gA.fillRect(bx, 0, 12, h);
            gB.fillStyle = 'rgb(235,235,235)';
            gB.fillRect(bx, 0, 12, h);
        }
    }

    const repeat = opts.repeat || [1, 1];
    return {
        map: toTexture(cA, { repeat }),
        bumpMap: toTexture(cB, { srgb: false, repeat }),
    };
}

/** 地铁釉面瓷砖墙（还原 frame_018 极简高级白瓷砖 + 纤细暗绛红建筑陶线 + 真实浅灰勾缝与墙顶/墙脚柔影！） */
export function createSubwayTileTextures(opts = {}) {
    return cachedSign(`subway_tile:${JSON.stringify(opts)}`, () => _buildSubwayTileTextures(opts));
}

function _buildSubwayTileTextures(opts = {}) {
    const w = 512;
    const h = 512;
    const { canvas: cA, ctx: gA } = makeCanvas(w, h);
    const { canvas: cB, ctx: gB } = makeCanvas(w, h);
    const { canvas: cR, ctx: gR } = makeCanvas(w, h);
    const rng = makeRng(opts.seed || 515);

    gA.fillStyle = opts.tile || '#d1cabf';
    gA.fillRect(0, 0, w, h);
    gB.fillStyle = 'rgb(220,220,220)';
    gB.fillRect(0, 0, w, h);
    gR.fillStyle = 'rgb(48,48,48)'; // 釉面陶砖润泽反光，灰缝哑光
    gR.fillRect(0, 0, w, h);

    const rows = 24;
    const cols = 8;
    const rh = h / rows;
    const cw = w / cols;
    for (let r = 0; r < rows; r++) {
        const offset = (r % 2) * (cw * 0.5);
        for (let c = -1; c <= cols; c++) {
            const tx = c * cw + offset;
            const ty = r * rh;
            const v = (rng() - 0.5) * 14;
            gA.fillStyle = v > 0
                ? `rgba(255,252,246,${(v / 190).toFixed(3)})`
                : `rgba(34,32,28,${(-v / 175).toFixed(3)})`;
            gA.fillRect(tx + 1.5, ty + 1.5, cw - 3, rh - 3);
            gA.fillStyle = 'rgba(255,255,255,0.12)';
            gA.fillRect(tx + 1.5, ty + 1.5, cw - 3, 1.5);
            gA.fillStyle = 'rgba(28,26,22,0.08)';
            gA.fillRect(tx + 1.5, ty + rh - 3, cw - 3, 1.5);
        }
    }
    // 顶部温和暗影渐变 + 极轻微建筑年代肌理（消除平面死白墙感）
    const topShade = gA.createLinearGradient(0, 0, 0, h * 0.16);
    topShade.addColorStop(0, 'rgba(18,18,22,0.34)');
    topShade.addColorStop(1, 'rgba(18,18,22,0)');
    gA.fillStyle = topShade;
    gA.fillRect(0, 0, w, h * 0.16);

    for (let i = 0; i < 12; i++) {
        const sx = rng() * w;
        const slen = 36 + rng() * 110;
        const sg = gA.createLinearGradient(0, 0, 0, slen);
        sg.addColorStop(0, 'rgba(30,26,22,0.12)');
        sg.addColorStop(1, 'rgba(30,26,22,0)');
        gA.fillStyle = sg;
        gA.fillRect(sx, 0, 4 + rng() * 8, slen);
    }

    if (opts.stripe !== false) {
        // 复刻 frame_018 纤细优雅的暗绛红单道陶瓷腰线（彻底摒弃花哨粗重像素方格条！）
        const yBand = Math.round(rh * 4.4);
        const hBand = Math.max(10, Math.round(rh * 0.62));
        gA.fillStyle = '#1f1d1f';
        gA.fillRect(0, yBand - 2, w, hBand + 4);
        gA.fillStyle = opts.stripeColor || '#441a1d';
        gA.fillRect(0, yBand, w, hBand);
        gA.fillStyle = 'rgba(255,236,224,0.10)';
        gA.fillRect(0, yBand + 1, w, 2);
        gB.fillStyle = 'rgb(236,236,236)';
        gB.fillRect(0, yBand, w, hBand);

        // 墙脚深炭砖踢脚线 + 底部微暗接触影
        gA.fillStyle = '#202226';
        gA.fillRect(0, Math.round(rh * 22.3), w, h - Math.round(rh * 22.3));
        const dirt = gA.createLinearGradient(0, Math.round(rh * 18.0), 0, h);
        dirt.addColorStop(0, 'rgba(16,16,20,0)');
        dirt.addColorStop(1, 'rgba(12,12,16,0.42)');
        gA.fillStyle = dirt;
        gA.fillRect(0, Math.round(rh * 18.0), w, h - Math.round(rh * 18.0));
        gR.fillStyle = 'rgba(185,185,185,0.58)';
        gR.fillRect(0, Math.round(rh * 20.0), w, h - Math.round(rh * 20.0));
    }

    // 细腻浅灰勾缝（真实瓷砖缝宽，不再画成粗黑卡通格子！）
    gA.strokeStyle = 'rgba(56,54,50,0.36)';
    gA.lineWidth = 1.4;
    gB.strokeStyle = 'rgb(52,52,52)';
    gB.lineWidth = 2.2;
    gR.strokeStyle = 'rgb(218,218,218)';
    gR.lineWidth = 2.2;
    for (let r = 0; r <= rows; r++) {
        const y = r * rh;
        gA.beginPath(); gA.moveTo(0, y); gA.lineTo(w, y); gA.stroke();
        gB.beginPath(); gB.moveTo(0, y); gB.lineTo(w, y); gB.stroke();
        gR.beginPath(); gR.moveTo(0, y); gR.lineTo(w, y); gR.stroke();
        if (r < rows) {
            const offset = (r % 2) * (cw * 0.5);
            for (let c = 0; c <= cols; c++) {
                const vx = (c * cw + offset) % w;
                gA.beginPath(); gA.moveTo(vx, y); gA.lineTo(vx, y + rh); gA.stroke();
                gB.beginPath(); gB.moveTo(vx, y); gB.lineTo(vx, y + rh); gB.stroke();
                gR.beginPath(); gR.moveTo(vx, y); gR.lineTo(vx, y + rh); gR.stroke();
            }
        }
    }

    const repeat = opts.repeat || [3, 1];
    return {
        map: toTexture(cA, { repeat }),
        bumpMap: toTexture(cB, { srgb: false, repeat }),
        roughnessMap: toTexture(cR, { srgb: false, repeat }),
    };
}

export function createCorrugatedBumpTexture(lines = 36) {
    const { canvas, ctx } = makeCanvas(256, 256);
    for (let y = 0; y < 256; y++) {
        const v = Math.round(128 + Math.sin((y / 256) * lines * Math.PI * 2) * 112);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(0, y, 256, 1);
    }
    return toTexture(canvas, { srgb: false, repeat: [1, 1] });
}

export function createTactileTexture(pixel = false) {
    const sz = pixel ? 64 : 256;
    const { canvas, ctx } = makeCanvas(sz, sz);
    ctx.fillStyle = '#e8c437';
    ctx.fillRect(0, 0, sz, sz);
    ctx.strokeStyle = '#c29e1f';
    ctx.lineWidth = pixel ? 2 : 5;
    ctx.strokeRect(2, 2, sz - 4, sz - 4);
    ctx.fillStyle = '#f8db5a';
    const step = sz / 4;
    for (let i = 0; i < 4; i++) {
        ctx.fillRect(Math.round(i * step + step * 0.28), Math.round(sz * 0.08), Math.round(step * 0.44), Math.round(sz * 0.84));
    }
    return toTexture(canvas, { repeat: [1, 1], pixel });
}

/* ==================== 街角山田酒店专属像素图文贴图（严格复刻 frame_001..004！） ==================== */

/** 街角建筑 4 种专属微缩像素墙砖与天台贴图（front 暖米陶砖 / alley 侧巷方块釉砖+涂鸦 / side 后侧瓷砖 / rooftop 混凝土天台） */
export function createCornerTileWallTexture(variant = 'alley') {
    return cachedSign(`corner_wall_v2:${variant}`, () => {
        const w = 384;
        const h = variant === 'rooftop' ? 384 : 512;
        const { canvas, ctx } = makeCanvas(w, h);
        const rng = makeRng(variant === 'front' ? 1101 : (variant === 'alley' ? 1102 : (variant === 'rooftop' ? 1104 : 1103)));

        if (variant === 'rooftop') {
            ctx.fillStyle = '#c4c0ce';
            ctx.fillRect(0, 0, w, h);
            // 混凝土屋顶防水分格缝、微细像素颗粒与深浅积水旧斑
            ctx.strokeStyle = 'rgba(56,50,78,0.44)';
            ctx.lineWidth = 3;
            for (let x = 0; x <= w; x += 96) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
            for (let y = 0; y <= h; y += 96) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
            for (let i = 0; i < 620; i++) {
                ctx.fillStyle = rng() > 0.5 ? 'rgba(255,250,244,0.16)' : 'rgba(54,48,74,0.14)';
                ctx.fillRect(Math.floor(rng() * 96) * 4, Math.floor(rng() * 96) * 4, 4, 4);
            }
            // 女儿墙脚青苔水渍 + 角落圆形排水漏斗
            ctx.strokeStyle = 'rgba(66,70,84,0.32)';
            ctx.lineWidth = 24;
            ctx.strokeRect(12, 12, w - 24, h - 24);
            ctx.fillStyle = 'rgba(54,50,70,0.34)';
            ctx.beginPath(); ctx.arc(62, h - 62, 28, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#302e3c';
            ctx.beginPath(); ctx.arc(62, h - 62, 11, 0, Math.PI * 2); ctx.fill();
            return toTexture(canvas, { pixel: true });
        }

        const isFront = variant === 'front';
        const isAlley = variant === 'alley';
        // 复刻 frame_001 暖奶油象牙日照前墙 × 清爽浅薰衣草灰侧巷瓷砖（让阳光面明亮通透、背光面呈现优雅冷紫！）
        const baseHex = isFront ? '#e4dbd0' : (isAlley ? '#dad6e4' : '#d2cee0');
        ctx.fillStyle = baseHex;
        ctx.fillRect(0, 0, w, h);

        // 错缝/正缝手工像素砖块（含细腻明暗色调波动 + 每块砖像素高光边与暗底边！）
        const cw = isFront ? 32 : 24;
        const ch = isFront ? 16 : 24;
        for (let row = 0; row * ch < h; row++) {
            const shift = isFront ? (row % 2) * (cw * 0.5) : 0;
            for (let col = -1; col * cw < w + cw; col++) {
                const tx = col * cw + shift;
                const ty = row * ch;
                const d = (rng() - 0.48) * 26;
                ctx.fillStyle = d > 0
                    ? `rgba(255,252,244,${(d / 135).toFixed(3)})`
                    : `rgba(60,50,86,${(-d / 128).toFixed(3)})`;
                ctx.fillRect(tx + 1, ty + 1, cw - 2, ch - 2);
                // 砖块顶微亮高光线，呈现微缩陶瓷立体感
                ctx.fillStyle = 'rgba(255,254,248,0.24)';
                ctx.fillRect(tx + 2, ty + 2, cw - 4, 2);
            }
        }
        ctx.strokeStyle = isFront ? 'rgba(92,76,66,0.44)' : 'rgba(84,76,112,0.44)';
        ctx.lineWidth = 2;
        for (let y = 0; y <= h; y += ch) {
            ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
        }
        for (let row = 0; row * ch < h; row++) {
            const shift = isFront ? (row % 2) * (cw * 0.5) : 0;
            for (let x = shift; x <= w; x += cw) {
                ctx.beginPath(); ctx.moveTo(x, row * ch); ctx.lineTo(x, (row + 1) * ch); ctx.stroke();
            }
        }

        // 顶部女儿墙檐下自然暗影与雨水挂痕（瞬间赋予老街建筑岁月温度！）
        const topAo = ctx.createLinearGradient(0, 0, 0, 62);
        topAo.addColorStop(0, 'rgba(54,44,82,0.38)');
        topAo.addColorStop(1, 'rgba(54,44,82,0)');
        ctx.fillStyle = topAo;
        ctx.fillRect(0, 0, w, 62);
        for (let i = 0; i < 20; i++) {
            const rx = Math.floor(rng() * 48) * 8;
            const rLen = 30 + Math.floor(rng() * 76);
            const dg = ctx.createLinearGradient(0, 0, 0, rLen);
            dg.addColorStop(0, 'rgba(58,48,84,0.24)');
            dg.addColorStop(1, 'rgba(58,48,84,0)');
            ctx.fillStyle = dg;
            ctx.fillRect(rx, 0, 4, rLen);
        }

        // 正立面：上部招牌后灰泥压框 + 雨棚下方柔和暗带
        if (isFront) {
            ctx.fillStyle = 'rgba(242,236,232,0.40)';
            ctx.fillRect(0, 0, w, 118);
            ctx.fillStyle = 'rgba(62,52,82,0.30)';
            ctx.fillRect(0, 116, w, 6);
        }

        // 侧巷面（+X）：右上角醒目黑色街头喷漆涂鸦 + 墙面复古小贴纸与岁月水渍（填满上部留白，复刻 frame_001/003！）
        if (isAlley) {
            ctx.save();
            ctx.strokeStyle = '#1e1a2a';
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.lineWidth = 8;
            ctx.beginPath();
            ctx.moveTo(212, 84);
            ctx.bezierCurveTo(234, 24, 256, 94, 280, 40);
            ctx.bezierCurveTo(302, 12, 318, 86, 344, 34);
            ctx.bezierCurveTo(356, 20, 366, 62, 376, 40);
            ctx.stroke();
            ctx.lineWidth = 4.5;
            ctx.beginPath();
            ctx.moveTo(226, 96);
            ctx.bezierCurveTo(278, 86, 320, 68, 368, 62);
            ctx.stroke();
            // 涂鸦滴漆与星形点缀
            ctx.fillStyle = '#1e1a2a';
            for (const [gx, gy, gh] of [[236, 98, 18], [274, 78, 14], [312, 82, 22], [344, 62, 16], [364, 58, 12]]) {
                ctx.fillRect(gx, gy, 4, gh);
            }
            // 左上墙面小型电工检定贴纸与旧胶带痕
            ctx.fillStyle = '#d84c44';
            ctx.fillRect(46, 56, 24, 16);
            ctx.fillStyle = '#f8f2e4';
            ctx.fillRect(50, 60, 16, 8);
            ctx.fillStyle = '#2c64b0';
            ctx.fillRect(82, 62, 32, 14);
            ctx.fillStyle = '#e8c436';
            ctx.fillRect(142, 48, 22, 22);
            ctx.fillStyle = '#201c2c';
            ctx.fillRect(148, 54, 10, 10);
            ctx.restore();
        }

        // 墙脚深灰水泥踢脚线与地面反溅潮湿暗痕
        ctx.fillStyle = '#7c788a';
        ctx.fillRect(0, h - 30, w, 30);
        ctx.fillStyle = 'rgba(38,32,54,0.42)';
        ctx.fillRect(0, h - 32, w, 3);
        const dirt = ctx.createLinearGradient(0, h - 104, 0, h - 30);
        dirt.addColorStop(0, 'rgba(54,46,76,0)');
        dirt.addColorStop(1, 'rgba(54,46,76,0.28)');
        ctx.fillStyle = dirt;
        ctx.fillRect(0, h - 104, w, 74);

        return toTexture(canvas, { pixel: true });
    });
}

/** 兼容旧调用 */
export function createCornerAlleyWallTexture() {
    return createCornerTileWallTexture('alley');
}

/** 街角实体 3D 挂墙小海报与标牌贴图包（防犯カメラ / 危険 / 黒い猫 クロ / ねこ / 禁煙 / 复古啤酒画 / 酒徽 / 512电箱） */
export function createCornerPosterTexture(kind = 'cctv') {
    return cachedSign(`corner_poster_v1:${kind}`, () => {
        if (kind === 'cctv') {
            const { canvas, ctx } = makeCanvas(96, 192);
            ctx.fillStyle = '#e8ba28';
            ctx.fillRect(0, 0, 96, 192);
            ctx.strokeStyle = '#221e2c';
            ctx.lineWidth = 6;
            ctx.strokeRect(3, 3, 90, 186);
            ctx.fillStyle = '#221e2c';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.font = '900 26px "Noto Sans SC", sans-serif';
            ['防', '犯', 'カ', 'メ', 'ラ'].forEach((ch, i) => ctx.fillText(ch, 62, 26 + i * 32));
            ctx.fillStyle = '#b42220';
            ctx.font = '900 22px "Noto Sans SC", sans-serif';
            ['作', '動', '中'].forEach((ch, i) => ctx.fillText(ch, 26, 46 + i * 36));
            ctx.fillStyle = '#221e2c';
            ctx.fillRect(14, 152, 24, 16);
            ctx.fillStyle = '#e82820';
            ctx.fillRect(18, 156, 6, 6);
            return toTexture(canvas, { pixel: true });
        }
        if (kind === 'danger') {
            const { canvas, ctx } = makeCanvas(64, 144);
            ctx.fillStyle = '#e4b626';
            ctx.fillRect(0, 0, 64, 144);
            ctx.fillStyle = '#221e2c';
            for (let x = -16; x < 80; x += 16) {
                ctx.fillRect(x, 0, 8, 14);
                ctx.fillRect(x, 130, 8, 14);
            }
            ctx.strokeStyle = '#221e2c';
            ctx.lineWidth = 4;
            ctx.strokeRect(2, 2, 60, 140);
            ctx.fillStyle = '#221e2c';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.font = '900 32px "Noto Sans SC", sans-serif';
            ctx.fillText('危', 32, 52);
            ctx.fillText('険', 32, 98);
            return toTexture(canvas, { pixel: true });
        }
        if (kind === 'blackcat') {
            const { canvas, ctx } = makeCanvas(128, 144);
            ctx.fillStyle = '#f4eee0';
            ctx.fillRect(0, 0, 128, 144);
            ctx.strokeStyle = '#2c2638';
            ctx.lineWidth = 4;
            ctx.strokeRect(2, 2, 124, 140);
            ctx.fillStyle = '#c42e28';
            ctx.fillRect(6, 6, 116, 28);
            ctx.fillStyle = '#ffffff';
            ctx.font = '900 18px "Noto Sans SC", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('黒い猫', 64, 21);
            // 像素黑猫剪影 + 亮黄圆眼
            ctx.fillStyle = '#1e1c26';
            ctx.beginPath(); ctx.arc(54, 88, 26, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.moveTo(32, 72); ctx.lineTo(38, 48); ctx.lineTo(54, 66); ctx.fill();
            ctx.beginPath(); ctx.moveTo(54, 66); ctx.lineTo(68, 48); ctx.lineTo(76, 72); ctx.fill();
            ctx.fillStyle = '#f2cc38';
            ctx.fillRect(42, 82, 8, 8);
            ctx.fillRect(60, 82, 8, 8);
            ctx.fillStyle = '#242030';
            ctx.font = '900 22px "Noto Sans SC", sans-serif';
            ctx.fillText('ク', 102, 66);
            ctx.fillText('ロ', 102, 94);
            ctx.fillStyle = '#6c6678';
            ctx.fillRect(14, 124, 100, 6);
            return toTexture(canvas, { pixel: true });
        }
        if (kind === 'neko') {
            const { canvas, ctx } = makeCanvas(96, 112);
            ctx.fillStyle = '#f6f0e4';
            ctx.fillRect(0, 0, 96, 112);
            ctx.strokeStyle = '#484258';
            ctx.lineWidth = 3;
            ctx.strokeRect(2, 2, 92, 108);
            ctx.fillStyle = '#d48642';
            ctx.beginPath(); ctx.arc(48, 46, 20, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.moveTo(30, 36); ctx.lineTo(34, 20); ctx.lineTo(46, 30); ctx.fill();
            ctx.beginPath(); ctx.moveTo(50, 30); ctx.lineTo(62, 20); ctx.lineTo(66, 36); ctx.fill();
            ctx.fillStyle = '#242030';
            ctx.fillRect(39, 44, 5, 5);
            ctx.fillRect(52, 44, 5, 5);
            ctx.font = '900 18px "Noto Sans SC", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('ねこ', 48, 84);
            // 底部虚线撕条
            for (let x = 10; x < 86; x += 14) {
                ctx.fillStyle = '#8c8698';
                ctx.fillRect(x, 96, 2, 12);
            }
            return toTexture(canvas, { pixel: true });
        }
        if (kind === 'nosmoking') {
            const { canvas, ctx } = makeCanvas(96, 112);
            ctx.fillStyle = '#f4f2ec';
            ctx.fillRect(0, 0, 96, 112);
            ctx.strokeStyle = '#2c2638';
            ctx.lineWidth = 4;
            ctx.strokeRect(2, 2, 92, 108);
            // 香烟图标
            ctx.fillStyle = '#d69442';
            ctx.fillRect(24, 42, 14, 10);
            ctx.fillStyle = '#dcdad6';
            ctx.fillRect(38, 42, 34, 10);
            ctx.strokeStyle = '#cf2a26';
            ctx.lineWidth = 7;
            ctx.beginPath(); ctx.arc(48, 47, 26, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(30, 29); ctx.lineTo(66, 65); ctx.stroke();
            ctx.fillStyle = '#b82420';
            ctx.font = '900 22px "Noto Sans SC", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('禁煙', 48, 96);
            return toTexture(canvas, { pixel: true });
        }
        if (kind === 'beer_poster') {
            const { canvas, ctx } = makeCanvas(96, 128);
            ctx.fillStyle = '#f2e0a2';
            ctx.fillRect(0, 0, 96, 128);
            ctx.fillStyle = '#c42e28';
            for (let a = 0; a < 8; a++) {
                ctx.beginPath();
                ctx.moveTo(48, 56);
                ctx.arc(48, 56, 70, a * Math.PI / 4, a * Math.PI / 4 + 0.24);
                ctx.closePath();
                ctx.fill();
            }
            // 复古生啤杯
            ctx.fillStyle = '#e0981c';
            ctx.fillRect(28, 44, 40, 52);
            ctx.fillStyle = '#fffaf0';
            ctx.fillRect(26, 30, 44, 18);
            ctx.strokeStyle = '#2c2432';
            ctx.lineWidth = 4;
            ctx.strokeRect(2, 2, 92, 124);
            ctx.fillStyle = '#241c18';
            ctx.font = '900 16px "Noto Sans SC", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('生ビール', 48, 114);
            return toTexture(canvas, { pixel: true });
        }
        if (kind === 'sake_crest') {
            const { canvas, ctx } = makeCanvas(96, 96);
            ctx.fillStyle = '#9e2224';
            ctx.fillRect(0, 0, 96, 96);
            ctx.strokeStyle = '#f2e6ce';
            ctx.lineWidth = 5;
            ctx.strokeRect(5, 5, 86, 86);
            ctx.fillStyle = '#f8f0dc';
            ctx.beginPath(); ctx.arc(48, 48, 28, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#9e2224';
            ctx.font = '900 32px "Noto Serif SC", serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('酒', 48, 50);
            return toTexture(canvas, { pixel: true });
        }
        // 'meter_box': 侧巷 512 电力配电柜面板
        const { canvas, ctx } = makeCanvas(128, 256);
        ctx.fillStyle = '#d2d4dc';
        ctx.fillRect(0, 0, 128, 256);
        ctx.strokeStyle = '#484c5c';
        ctx.lineWidth = 5;
        ctx.strokeRect(3, 3, 122, 250);
        ctx.strokeStyle = '#7c8294';
        ctx.lineWidth = 3;
        ctx.strokeRect(12, 12, 104, 232);
        // 散热百叶缝
        ctx.fillStyle = '#5a6070';
        for (let y = 26; y < 74; y += 10) ctx.fillRect(24, y, 80, 4);
        // 黄色高压警示三角
        ctx.fillStyle = '#eab824';
        ctx.beginPath(); ctx.moveTo(64, 98); ctx.lineTo(44, 134); ctx.lineTo(84, 134); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#24222c';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = '#24222c';
        ctx.font = '900 18px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('⚡', 64, 128);
        ctx.font = '900 22px monospace';
        ctx.fillStyle = '#464a58';
        ctx.fillText('512', 64, 174);
        // 柜门把手
        ctx.fillStyle = '#3a3e4c';
        ctx.fillRect(94, 132, 10, 32);
        return toTexture(canvas, { pixel: true });
    });
}

/** 街角贩卖机侧面日系饮品广告涂装（NEW お茶 + 大号红字「アオ」+ 蓝白底部，复刻 frame_001/004！） */
export function createVendingSideTexture() {
    return cachedSign('corner_vend_side_v2', () => {
        const { canvas, ctx } = makeCanvas(160, 320);
        ctx.fillStyle = '#f2f0ec';
        ctx.fillRect(0, 0, 160, 320);
        ctx.strokeStyle = '#322e42';
        ctx.lineWidth = 4;
        ctx.strokeRect(2, 2, 156, 316);
        // 左半绿茶标 + 红顶 NEW
        ctx.fillStyle = '#c82628';
        ctx.fillRect(14, 16, 56, 26);
        ctx.fillStyle = '#308040';
        ctx.fillRect(14, 46, 56, 140);
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 16px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('NEW', 42, 34);
        ctx.font = '900 34px "Noto Sans SC", sans-serif';
        ctx.fillText('お', 42, 92);
        ctx.fillText('茶', 42, 144);

        // 右半大号朱红「アオ」
        ctx.fillStyle = '#c82628';
        ctx.font = '900 56px "Noto Sans SC", sans-serif';
        ctx.fillText('ア', 116, 104);
        ctx.fillText('オ', 116, 168);

        // 下部清爽深蓝 + 红「HOT」标贴
        ctx.fillStyle = '#22468a';
        ctx.fillRect(14, 204, 132, 96);
        ctx.fillStyle = '#c82628';
        ctx.fillRect(24, 214, 48, 22);
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 12px sans-serif';
        ctx.fillText('HOT', 48, 229);
        ctx.fillStyle = '#f8f6f0';
        ctx.font = '900 26px "Noto Sans SC", sans-serif';
        ctx.fillText('110円', 80, 274);
        return toTexture(canvas, { pixel: true });
    });
}

/** 街角贩卖机顶堆柑橘纸箱正面像素贴图（「みかん」+ 橙子绿叶徽标，复刻 frame_001/003！） */
export function createMikanBoxTexture() {
    return cachedSign('corner_mikan_box_v1', () => {
        const { canvas, ctx } = makeCanvas(160, 128);
        ctx.fillStyle = '#c89e64';
        ctx.fillRect(0, 0, 160, 128);
        ctx.strokeStyle = '#6c4e28';
        ctx.lineWidth = 4;
        ctx.strokeRect(2, 2, 156, 124);
        // 纸箱中缝胶带
        ctx.fillStyle = '#b4884e';
        ctx.fillRect(0, 0, 160, 14);
        // 右侧鲜橙柑橘与两片绿叶
        ctx.fillStyle = '#e67818';
        ctx.beginPath(); ctx.arc(106, 68, 26, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#f8a638';
        ctx.beginPath(); ctx.arc(98, 60, 8, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#2d7a36';
        ctx.beginPath(); ctx.ellipse(112, 38, 14, 6, -0.4, 0, Math.PI * 2); ctx.fill();
        // 左侧竖/横「みかん」印刷绿字
        ctx.fillStyle = '#2b6a32';
        ctx.font = '900 22px "Noto Sans SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('みかん', 44, 66);
        ctx.fillStyle = '#70441c';
        ctx.font = '800 12px monospace';
        ctx.fillText('特選 5kg', 44, 94);
        return toTexture(canvas, { pixel: true });
    });
}

/** 街角像素啤酒箱格栅侧面贴图（SAKURA 红箱 / 黄箱 / 蓝箱，复刻 frame_001/004！） */
export function createSakeCrateTexture(bg = '#c22a2e', label = 'SAKURA') {
    return cachedSign(`corner_crate_v1:${bg}:${label}`, () => {
        const { canvas, ctx } = makeCanvas(160, 96);
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, 160, 96);
        // 上下加厚塑胶加强筋
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        ctx.fillRect(0, 0, 160, 14);
        ctx.fillStyle = 'rgba(24,14,20,0.28)';
        ctx.fillRect(0, 82, 160, 14);
        // 中部镂空槽格暗示 + 提手孔
        ctx.fillStyle = 'rgba(26,16,20,0.42)';
        ctx.fillRect(54, 18, 52, 16);
        for (let x = 10; x < 150; x += 24) {
            ctx.fillRect(x, 66, 14, 12);
        }
        if (label) {
            ctx.fillStyle = '#f8f2e4';
            ctx.font = '900 22px "Arial Black", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, 80, 50);
        }
        ctx.strokeStyle = 'rgba(24,14,20,0.52)';
        ctx.lineWidth = 4;
        ctx.strokeRect(2, 2, 156, 92);
        return toTexture(canvas, { pixel: true });
    });
}

/** 街角双孔饮料瓶回收箱正面（RECYCLE / ペットボトル / かん・びん，孔洞做在 3D 斜顶盖上，正面清爽分色！） */
export function createRecyclingBinTexture() {
    return cachedSign('corner_recycle_bin_v2', () => {
        const { canvas, ctx } = makeCanvas(160, 224);
        ctx.fillStyle = '#b4b8d0';
        ctx.fillRect(0, 0, 160, 224);
        ctx.strokeStyle = '#322e42';
        ctx.lineWidth = 5;
        ctx.strokeRect(2, 2, 156, 220);

        // 顶部提示带
        ctx.fillStyle = '#8b92b2';
        ctx.fillRect(6, 6, 148, 28);
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 13px "Noto Sans SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('あきかん・ペット', 80, 24);

        // 左侧绿色 RECYCLE 标签 + 三角回收徽标
        ctx.fillStyle = '#348c4c';
        ctx.fillRect(14, 46, 58, 154);
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 28px sans-serif';
        ctx.fillText('♻', 43, 98);
        ctx.font = '800 11px sans-serif';
        ctx.fillText('RECYCLE', 43, 142);

        // 右侧蓝橙分区（ペットボトル / かん・びん）
        ctx.fillStyle = '#2e6ec0';
        ctx.fillRect(82, 46, 64, 72);
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 14px "Noto Sans SC", sans-serif';
        ctx.fillText('ペット', 114, 74);
        ctx.fillText('ボトル', 114, 96);

        ctx.fillStyle = '#d86e24';
        ctx.fillRect(82, 128, 64, 72);
        ctx.fillStyle = '#ffffff';
        ctx.fillText('かん', 114, 156);
        ctx.fillText('びん', 114, 178);

        return toTexture(canvas, { pixel: true });
    });
}

/** 东京彩绘花卉圆形井盖贴图（高饱和鲜艳彩釉，复刻 frame_001 左下角彩绘井盖！） */
export function createFloralManholeTexture() {
    return cachedSign('corner_floral_manhole_v2', () => {
        const { canvas, ctx } = makeCanvas(160, 160);
        ctx.fillStyle = '#3a384a';
        ctx.beginPath(); ctx.arc(80, 80, 76, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#201c2c';
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.strokeStyle = '#70748a';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(80, 80, 62, 0, Math.PI * 2); ctx.stroke();

        const cols = ['#e65c84', '#4fa8e6', '#f0c63a', '#5ec072', '#e87846', '#9e76dc'];
        for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2;
            ctx.fillStyle = cols[i % cols.length];
            ctx.beginPath();
            ctx.arc(80 + Math.cos(a) * 33, 80 + Math.sin(a) * 33, 17, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#242030';
            ctx.lineWidth = 2;
            ctx.stroke();
        }
        ctx.fillStyle = '#f8dc62';
        ctx.beginPath(); ctx.arc(80, 80, 17, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#242030';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        return toTexture(canvas, { pixel: true });
    });
}

/** 昭和出租车门贴图（沉稳东京芥末金黄漆面 + 精细车门缝与腰线装饰条 + 红圆白鸟徽章 + 粗体「ことり」，复刻 frame_001/004！） */
export function createTaxiDoorTexture() {
    return cachedSign('corner_taxi_door_v3', () => {
        const { canvas, ctx } = makeCanvas(256, 96);
        const g = ctx.createLinearGradient(0, 0, 0, 96);
        g.addColorStop(0, '#dcb036');
        g.addColorStop(0.55, '#d09e28');
        g.addColorStop(1, '#b6841c');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 256, 96);
        // 车门下防擦黑条 + 昭和复古东京出租车朱红×象牙白双道腰线 + 前后车门分隔缝
        ctx.fillStyle = '#302c3c';
        ctx.fillRect(0, 74, 256, 9);
        ctx.fillStyle = '#b82a26';
        ctx.fillRect(0, 62, 256, 7);
        ctx.fillStyle = '#fbf3de';
        ctx.fillRect(0, 69, 256, 4);
        ctx.fillStyle = 'rgba(255,248,224,0.45)';
        ctx.fillRect(0, 12, 256, 3);
        ctx.strokeStyle = '#2d2312';
        ctx.lineWidth = 3;
        ctx.strokeRect(4, 4, 248, 86);
        ctx.beginPath(); ctx.moveTo(128, 4); ctx.lineTo(128, 90); ctx.stroke();
        // 镀铬车门拉手
        ctx.fillStyle = '#2c2618';
        ctx.fillRect(92, 18, 24, 8);
        ctx.fillRect(214, 18, 24, 8);
        ctx.fillStyle = '#e0e4ec';
        ctx.fillRect(94, 19, 20, 5);
        ctx.fillRect(216, 19, 20, 5);
        // 经典「ことり」红圆小鸟徽章 + 粗体车企名
        ctx.fillStyle = '#be2a26';
        ctx.beginPath(); ctx.arc(62, 46, 19, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#3a2810';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#fff6e0';
        ctx.beginPath(); ctx.arc(62, 46, 9, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#281e0c';
        ctx.font = '900 33px "Noto Sans SC", "Yu Gothic", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText('ことり', 138, 48);
        return toTexture(canvas, { pixel: true });
    });
}

/** 街角像素出租车立体钢圈轮毂贴图（深凹轮胎壁 + 同心镀铬钢圈 + 五颗螺栓孔，彻底告别纯白圆盘！） */
export function createTaxiWheelTexture() {
    return cachedSign('corner_taxi_wheel_v1', () => {
        const { canvas, ctx } = makeCanvas(128, 128);
        ctx.fillStyle = '#24222c';
        ctx.fillRect(0, 0, 128, 128);
        ctx.strokeStyle = '#383644';
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(64, 64, 54, 0, Math.PI * 2); ctx.stroke();
        // 哑光银灰钢圈外盘
        ctx.fillStyle = '#a8aebc';
        ctx.beginPath(); ctx.arc(64, 64, 38, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#262432';
        ctx.lineWidth = 4;
        ctx.stroke();
        // 内部深凹通风孔环
        ctx.fillStyle = '#484c5c';
        for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2;
            ctx.beginPath();
            ctx.arc(64 + Math.cos(a) * 25, 64 + Math.sin(a) * 25, 4.5, 0, Math.PI * 2);
            ctx.fill();
        }
        // 中央圆弧镀铬盖帽 + 高光点
        ctx.fillStyle = '#cfd4e0';
        ctx.beginPath(); ctx.arc(64, 64, 15, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#363846';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = '#eef2fa';
        ctx.beginPath(); ctx.arc(59, 59, 4, 0, Math.PI * 2); ctx.fill();
        return toTexture(canvas, { pixel: true });
    });
}

/** 街角像素空调外机精密正面格栅贴图（同心金属防护网 + 内部三叶扇影 + 品牌蓝标 + 面板拼缝，彻底告别纯黑大窟窿！） */
export function createPixelACFrontTexture() {
    return cachedSign('corner_pixel_ac_front_v1', () => {
        const { canvas, ctx } = makeCanvas(192, 128);
        const bg = ctx.createLinearGradient(0, 0, 0, 128);
        bg.addColorStop(0, '#e0dde6');
        bg.addColorStop(1, '#c8c4d2');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, 192, 128);
        ctx.strokeStyle = '#383448';
        ctx.lineWidth = 4;
        ctx.strokeRect(2, 2, 188, 124);

        // 右侧维修盖板拼缝 + 散热百叶 + 蓝色品牌小铭牌
        ctx.strokeStyle = 'rgba(60,56,78,0.45)';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(132, 8); ctx.lineTo(132, 120); ctx.stroke();
        ctx.fillStyle = '#3268b8';
        ctx.fillRect(142, 18, 34, 10);
        ctx.fillStyle = '#5a586a';
        for (let y = 44; y < 108; y += 8) ctx.fillRect(144, y, 32, 3);

        // 左侧深凹风机腔 + 内部三片风叶 + 精密同心铁丝防护网与十字支架
        const cx = 68;
        const cy = 64;
        ctx.fillStyle = '#242230';
        ctx.beginPath(); ctx.arc(cx, cy, 46, 0, Math.PI * 2); ctx.fill();
        // 内部微亮三叶扇剪影
        ctx.fillStyle = '#3c3a4c';
        for (let k = 0; k < 3; k++) {
            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate(k * (Math.PI * 2 / 3) + 0.4);
            ctx.beginPath(); ctx.ellipse(18, 0, 19, 10, 0.25, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
        }
        ctx.fillStyle = '#585668';
        ctx.beginPath(); ctx.arc(cx, cy, 10, 0, Math.PI * 2); ctx.fill();

        // 清晰银灰同心铁丝网环 + 十字加强丝
        ctx.strokeStyle = '#9ca0b0';
        ctx.lineWidth = 2;
        for (const r of [16, 26, 36, 45]) {
            ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(cx - 46, cy); ctx.lineTo(cx + 46, cy);
        ctx.moveTo(cx, cy - 46); ctx.lineTo(cx, cy + 46);
        ctx.stroke();

        // 底部轻微雨水旧痕
        const grime = ctx.createLinearGradient(0, 96, 0, 128);
        grime.addColorStop(0, 'rgba(48,42,68,0)');
        grime.addColorStop(1, 'rgba(48,42,68,0.24)');
        ctx.fillStyle = grime;
        ctx.fillRect(0, 96, 192, 32);
        return toTexture(canvas, { pixel: true });
    });
}

/** 街角像素贩卖机橱窗柔灰烘焙 AO 背板 + 价签按钮条（彻底告别惨白塑料背板与空色条！） */
export function createCornerVendingBackdropTexture() {
    return cachedSign('corner_vend_backdrop_v1', () => {
        const { canvas, ctx } = makeCanvas(256, 256);
        const bg = ctx.createLinearGradient(0, 0, 0, 256);
        bg.addColorStop(0, '#dde0ec');
        bg.addColorStop(0.5, '#c8ccd8');
        bg.addColorStop(1, '#aeb2c4');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, 256, 256);
        // 3 层货架投下暗影 + 7 列瓶后柔和接触阴影柱
        for (const ry of [0, 86, 172]) {
            const sh = ctx.createLinearGradient(0, ry, 0, ry + 26);
            sh.addColorStop(0, 'rgba(46,40,68,0.34)');
            sh.addColorStop(1, 'rgba(46,40,68,0)');
            ctx.fillStyle = sh;
            ctx.fillRect(0, ry, 256, 26);
        }
        const cw = 256 / 7;
        for (let c = 0; c < 7; c++) {
            ctx.fillStyle = 'rgba(48,44,70,0.12)';
            ctx.fillRect(c * cw + 6, 10, cw - 12, 236);
        }
        ctx.strokeStyle = 'rgba(72,68,94,0.22)';
        ctx.lineWidth = 2;
        for (let c = 1; c < 7; c++) {
            ctx.beginPath(); ctx.moveTo(c * cw, 0); ctx.lineTo(c * cw, 256); ctx.stroke();
        }
        return toTexture(canvas, { pixel: true });
    });
}

export function createCornerVendingRailTexture(isHot = false) {
    return cachedSign(`corner_vend_rail_v1:${isHot ? 'hot' : 'cold'}`, () => {
        const { canvas, ctx } = makeCanvas(256, 36);
        ctx.fillStyle = '#242230';
        ctx.fillRect(0, 0, 256, 36);
        ctx.fillStyle = isHot ? '#cc2c28' : '#226cc4';
        ctx.fillRect(2, 2, 252, 16);
        const cw = 252 / 7;
        for (let i = 0; i < 7; i++) {
            const x = 2 + i * cw;
            ctx.fillStyle = '#f8f4e8';
            ctx.fillRect(x + 5, 5, cw - 10, 10);
            ctx.fillStyle = '#221e2c';
            ctx.font = '900 9px monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('110', x + cw * 0.5, 10.5);
            // 下方选物小按钮与绿/红灯点
            ctx.fillStyle = '#d4d6e0';
            ctx.fillRect(x + 6, 22, cw - 12, 10);
            ctx.fillStyle = (isHot && i === 4) ? '#ff3a30' : '#2ce076';
            ctx.fillRect(x + cw * 0.5 - 3, 25, 6, 4);
        }
        return toTexture(canvas, { pixel: true });
    });
}

/** 街角像素盲道转角圆点提示砖（点字ブロック，与直条导引砖区分开！） */
export function createTactileDotTexture() {
    return cachedSign('corner_tactile_dot_v1', () => {
        const sz = 64;
        const { canvas, ctx } = makeCanvas(sz, sz);
        ctx.fillStyle = '#deb830';
        ctx.fillRect(0, 0, sz, sz);
        ctx.strokeStyle = '#a88418';
        ctx.lineWidth = 2;
        ctx.strokeRect(1, 1, sz - 2, sz - 2);
        for (let r = 0; r < 4; r++) {
            for (let c = 0; c < 4; c++) {
                const cx = 10 + c * 14.5;
                const cy = 10 + r * 14.5;
                ctx.fillStyle = '#b48e1a';
                ctx.beginPath(); ctx.arc(cx + 1, cy + 1.5, 4.2, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = '#f6d854';
                ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fill();
            }
        }
        return toTexture(canvas, { repeat: [1, 1], pixel: true });
    });
}

/** 街角山田酒店专属精工像素沥青路面贴图（精准对齐 7.90×8.10 紧凑底座：清爽薰衣草石板灰沥青 + 排水边沟 + 白色外側線 + 斑马线 + 止まれ！） */
export function createCornerRoadTexture() {
    return cachedSign('corner_road_v1', () => {
        const w = 512;
        const h = 512;
        const { canvas, ctx } = makeCanvas(w, h);
        const rng = makeRng(7748);
        // 复刻 frame_001 清爽柔雅的晴日石板紫灰沥青（绝不沉闷发黑！）
        ctx.fillStyle = '#7c7a8d';
        ctx.fillRect(0, 0, w, h);

        // 细腻像素级沥青骨料颗粒与柔和胎迹
        for (let i = 0; i < 1400; i++) {
            const x = Math.floor(rng() * 128) * 4;
            const y = Math.floor(rng() * 128) * 4;
            ctx.fillStyle = rng() > 0.5 ? 'rgba(235,232,248,0.08)' : 'rgba(34,30,52,0.09)';
            ctx.fillRect(x, y, 4, 4);
        }

        // 坐标系映射：world X ∈ [-3.95, +3.95] (7.90m), world Z ∈ [-4.05, +4.05] (8.10m)
        const toX = (wx) => ((wx + 3.95) / 7.90) * w;
        const toY = (wz) => ((wz + 4.05) / 8.10) * h;

        // 紧贴圆角人行道路缘石外侧的排水浅灰混凝土侧沟（側溝）与细暗拼缝
        ctx.fillStyle = '#9492a6';
        ctx.beginPath();
        ctx.moveTo(0, toY(2.22));
        ctx.lineTo(toX(1.06), toY(2.22));
        ctx.quadraticCurveTo(toX(1.64), toY(2.22), toX(1.64), toY(1.64));
        ctx.lineTo(toX(1.64), 0);
        ctx.lineTo(toX(1.88), 0);
        ctx.lineTo(toX(1.88), toY(1.74));
        ctx.quadraticCurveTo(toX(1.88), toY(2.46), toX(1.14), toY(2.46));
        ctx.lineTo(0, toY(2.46));
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(42,36,64,0.52)';
        ctx.lineWidth = 2;
        ctx.stroke();
        for (let wx = -3.6; wx <= 1.05; wx += 0.65) {
            ctx.beginPath(); ctx.moveTo(toX(wx), toY(2.22)); ctx.lineTo(toX(wx), toY(2.46)); ctx.stroke();
        }
        for (let wz = -3.8; wz <= 1.65; wz += 0.65) {
            ctx.beginPath(); ctx.moveTo(toX(1.64), toY(wz)); ctx.lineTo(toX(1.88), toY(wz)); ctx.stroke();
        }

        // 清晰干练的白色道路外側線（顺着圆角街角丝滑弯转！）
        ctx.strokeStyle = 'rgba(248,246,250,0.94)';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(0, toY(2.50));
        ctx.lineTo(toX(1.22), toY(2.50));
        ctx.quadraticCurveTo(toX(1.92), toY(2.50), toX(1.92), toY(1.80));
        ctx.lineTo(toX(1.92), 0);
        ctx.stroke();

        // 右侧车道横向白色停止线（位于出租车正前方！）
        ctx.fillStyle = 'rgba(246,244,248,0.94)';
        ctx.fillRect(toX(1.92), toY(2.14), toX(3.86) - toX(1.92), 11);

        // 右前路口 5 道工整斑马线
        for (let i = 0; i < 5; i++) {
            const sx = toX(2.02 + i * 0.39);
            ctx.fillRect(sx, toY(2.58), 14, toY(3.74) - toY(2.58));
        }

        // 前侧车道停止线 + 醒目白色日式道路漆字「止まれ」（清晰坐落于底前路缘，绝不被遮挡！）
        ctx.fillRect(toX(1.42), toY(2.54), 10, toY(3.92) - toY(2.54));
        ctx.save();
        ctx.translate(toX(-0.18), toY(3.26));
        ctx.scale(1.06, 1.24);
        ctx.fillStyle = 'rgba(246,245,250,0.94)';
        ctx.font = '900 32px "Yu Gothic", "Meiryo", "Noto Sans SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ['止', 'ま', 'れ'].forEach((ch, idx) => ctx.fillText(ch, (idx - 1) * 34, 0));
        ctx.restore();

        // 路面微妙像素磨损斑点，让白漆自然融进沥青
        for (let i = 0; i < 360; i++) {
            ctx.fillStyle = 'rgba(116,114,134,0.34)';
            ctx.fillRect(Math.floor(rng() * 128) * 4, Math.floor(rng() * 128) * 4, 4, 4);
        }
        return toTexture(canvas, { pixel: true });
    });
}

/** 街角门店前瓦楞送货纸箱贴图（牛皮纸箱 + 封箱胶带 + 红标「取扱注意 / ↑↑」+「山田酒販 24本」，零纯色白板箱！） */
export function createShippingCartonTexture() {
    return cachedSign('corner_shipping_carton_v1', () => {
        const { canvas, ctx } = makeCanvas(128, 96);
        ctx.fillStyle = '#c69a62';
        ctx.fillRect(0, 0, 128, 96);
        ctx.strokeStyle = '#5c4020';
        ctx.lineWidth = 4;
        ctx.strokeRect(2, 2, 124, 92);
        // 顶部牛皮封箱胶带
        ctx.fillStyle = '#a87c44';
        ctx.fillRect(4, 4, 120, 14);
        // 左侧红框「取扱注意」与向上双箭头
        ctx.fillStyle = '#b82c26';
        ctx.fillRect(10, 26, 48, 22);
        ctx.fillStyle = '#fff4e4';
        ctx.font = '900 11px "Noto Sans SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('取扱注意', 34, 37);
        ctx.fillStyle = '#3c2a18';
        ctx.font = '900 16px sans-serif';
        ctx.fillText('↑↑', 102, 36);
        // 中下货运印刷字 + 条形码
        ctx.textAlign = 'left';
        ctx.font = '900 13px "Noto Sans SC", sans-serif';
        ctx.fillText('清酒 24本入', 12, 66);
        ctx.fillStyle = '#f2eadc';
        ctx.fillRect(82, 56, 36, 26);
        ctx.fillStyle = '#241c18';
        for (let bx = 86; bx < 114; bx += 4) ctx.fillRect(bx, 60, bx % 8 === 0 ? 2 : 1, 18);
        return toTexture(canvas, { pixel: true });
    });
}

/** 街角微缩底座建筑剖面侧壁贴图（沥青表层 + 浅灰碎石混凝土基层 + 地下排水管截面 + 深靛底框，赋予手工建筑模型级截面精度！） */
export function createCornerPedestalSideTexture() {
    return cachedSign('corner_pedestal_side_v1', () => {
        const w = 512;
        const h = 64;
        const { canvas, ctx } = makeCanvas(w, h);
        const rng = makeRng(8831);
        // 顶层 10px 沥青薄层剖面
        ctx.fillStyle = '#5c5a6c';
        ctx.fillRect(0, 0, w, 10);
        ctx.fillStyle = '#2d2640';
        ctx.fillRect(0, 10, w, 2);
        // 中层浅石混凝土路基剖面（带细微骨料颗粒与伸缩缝）
        const g = ctx.createLinearGradient(0, 12, 0, 56);
        g.addColorStop(0, '#9c98ac');
        g.addColorStop(1, '#848096');
        ctx.fillStyle = g;
        ctx.fillRect(0, 12, w, 44);
        for (let i = 0; i < 240; i++) {
            ctx.fillStyle = rng() > 0.5 ? 'rgba(248,245,255,0.14)' : 'rgba(38,32,58,0.16)';
            ctx.fillRect(Math.floor(rng() * 128) * 4, 14 + Math.floor(rng() * 10) * 4, 4, 4);
        }
        ctx.strokeStyle = 'rgba(46,40,68,0.34)';
        ctx.lineWidth = 2;
        for (let x = 64; x < w; x += 128) {
            ctx.beginPath(); ctx.moveTo(x, 12); ctx.lineTo(x, 56); ctx.stroke();
        }
        // 两处剖开的地下市政排水管圆形断面（画龙点睛的模型彩蛋！）
        for (const px of [146, 388]) {
            ctx.fillStyle = '#625e74';
            ctx.beginPath(); ctx.arc(px, 34, 11, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#262034';
            ctx.beginPath(); ctx.arc(px, 34, 7, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#c4c0d4';
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(px, 34, 11, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
        }
        // 底部深靛压边底座
        ctx.fillStyle = '#48445c';
        ctx.fillRect(0, 56, w, 8);
        return toTexture(canvas, { pixel: true });
    });
}

/** 街角像素黄色铸铁「消火栓」路面阀门盖贴图（告别纯黄方块！） */
export function createCornerHydrantPlateTexture() {
    return cachedSign('corner_hydrant_plate_v1', () => {
        const { canvas, ctx } = makeCanvas(128, 80);
        ctx.fillStyle = '#dfb42c';
        ctx.fillRect(0, 0, 128, 80);
        ctx.strokeStyle = '#3a2c14';
        ctx.lineWidth = 5;
        ctx.strokeRect(3, 3, 122, 74);
        ctx.strokeStyle = '#9c7818';
        ctx.lineWidth = 3;
        ctx.strokeRect(10, 10, 108, 60);
        ctx.fillStyle = '#2e2412';
        ctx.font = '900 22px "Noto Sans SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('消火栓', 64, 41);
        return toTexture(canvas, { pixel: true });
    });
}

/** 街角像素铸铁镂空下水格栅贴图（细腻真实防滑条槽！） */
export function createStormGrateTexture() {
    return cachedSign('corner_storm_grate_v1', () => {
        const { canvas, ctx } = makeCanvas(128, 64);
        ctx.fillStyle = '#4c4e60';
        ctx.fillRect(0, 0, 128, 64);
        ctx.strokeStyle = '#22202e';
        ctx.lineWidth = 4;
        ctx.strokeRect(2, 2, 124, 60);
        ctx.fillStyle = '#181622';
        for (let x = 10; x < 118; x += 12) {
            ctx.fillRect(x, 8, 6, 20);
            ctx.fillRect(x, 36, 6, 20);
        }
        return toTexture(canvas, { pixel: true });
    });
}

/** 街角店头迷你木制立式特卖小看板贴图（「本日特売 / 地酒 · 生ビール」） */
export function createMiniSaleSignTexture() {
    return cachedSign('corner_mini_sale_v1', () => {
        const { canvas, ctx } = makeCanvas(96, 128);
        ctx.fillStyle = '#f4ecd8';
        ctx.fillRect(0, 0, 96, 128);
        ctx.strokeStyle = '#6c482a';
        ctx.lineWidth = 6;
        ctx.strokeRect(3, 3, 90, 122);
        ctx.fillStyle = '#bc2624';
        ctx.fillRect(10, 10, 76, 30);
        ctx.fillStyle = '#fff6e0';
        ctx.font = '900 18px "Noto Sans SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('特売', 48, 26);
        ctx.fillStyle = '#282230';
        ctx.font = '900 16px "Noto Serif SC", serif';
        ctx.fillText('地酒', 48, 62);
        ctx.fillStyle = '#a42422';
        ctx.font = '900 18px monospace';
        ctx.fillText('¥380', 48, 94);
        return toTexture(canvas, { pixel: true });
    });
}

/** 街角像素出租车风挡/侧窗斜向反光紫蓝玻璃贴图（带东京出租车标志性隐约白色蕾丝头枕套与反光高光，复刻 frame_001/004！） */
export function createTaxiGlassTexture() {
    return cachedSign('corner_taxi_glass_v2', () => {
        const { canvas, ctx } = makeCanvas(160, 128);
        const g = ctx.createLinearGradient(0, 0, 0, 128);
        g.addColorStop(0, '#323254');
        g.addColorStop(0.55, '#44446a');
        g.addColorStop(1, '#24243e');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 160, 128);
        // 玻璃内隐约可见的深色座椅与东京出租车白色蕾丝头枕剪影（绝不透黄车身！）
        ctx.fillStyle = 'rgba(26,24,42,0.55)';
        ctx.fillRect(24, 68, 42, 54);
        ctx.fillRect(94, 68, 42, 54);
        ctx.fillStyle = 'rgba(232,228,242,0.34)';
        ctx.fillRect(30, 56, 30, 20);
        ctx.fillRect(100, 56, 30, 20);
        // 方向盘隐约圆弧
        ctx.strokeStyle = 'rgba(22,20,36,0.65)';
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(46, 98, 16, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
        // 两条利落的像素风斜向白紫反光带
        ctx.fillStyle = 'rgba(228,230,255,0.26)';
        ctx.beginPath();
        ctx.moveTo(22, 0); ctx.lineTo(54, 0); ctx.lineTo(14, 128); ctx.lineTo(-10, 128); ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(228,230,255,0.16)';
        ctx.beginPath();
        ctx.moveTo(64, 0); ctx.lineTo(78, 0); ctx.lineTo(38, 128); ctx.lineTo(24, 128); ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#1e1c2a';
        ctx.lineWidth = 6;
        ctx.strokeRect(3, 3, 154, 122);
        return toTexture(canvas, { pixel: true });
    });
}

/** 街角像素贩卖机 3D 凸起投币控制台正面贴图（清晰红字 110 + 银圆投币口 + 1000円纸币口，告别纯黑盖块！） */
export function createCornerCoinConsoleTexture() {
    return cachedSign('corner_coin_console_v1', () => {
        const { canvas, ctx } = makeCanvas(96, 72);
        ctx.fillStyle = '#242230';
        ctx.fillRect(0, 0, 96, 72);
        ctx.strokeStyle = '#48465c';
        ctx.lineWidth = 3;
        ctx.strokeRect(2, 2, 92, 68);
        // 红色 LED 金额窗「110」
        ctx.fillStyle = '#0e090c';
        ctx.fillRect(8, 8, 46, 24);
        ctx.fillStyle = '#ff4234';
        ctx.font = '900 18px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('110', 31, 21);
        // 右侧银色圆投币口
        ctx.fillStyle = '#9aa2b2';
        ctx.beginPath(); ctx.arc(74, 22, 11, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#16141e';
        ctx.fillRect(72, 15, 4, 14);
        // 左下纸币口 + 绿指示灯 + 退币口
        ctx.fillStyle = '#14141e';
        ctx.fillRect(8, 42, 46, 18);
        ctx.fillStyle = '#2ce076';
        ctx.fillRect(12, 45, 8, 4);
        ctx.fillStyle = '#0a0a10';
        ctx.fillRect(12, 52, 38, 4);
        ctx.fillStyle = '#101018';
        ctx.fillRect(62, 42, 24, 20);
        return toTexture(canvas, { pixel: true });
    });
}

/** 街角日本 2 灯像素行人红绿灯面板贴图（红站立小人 / 绿行走小人，复刻 frame_001..004！） */
export function createPedestrianSignalFaceTexture(isGreen = false) {
    return cachedSign(`corner_ped_signal_v1:${isGreen ? 'grn' : 'red'}`, () => {
        const { canvas, ctx } = makeCanvas(96, 176);
        ctx.fillStyle = '#282634';
        ctx.fillRect(0, 0, 96, 176);
        ctx.strokeStyle = '#161420';
        ctx.lineWidth = 5;
        ctx.strokeRect(2.5, 2.5, 91, 171);

        // 上灯框（红站立小人）
        ctx.fillStyle = '#12101a';
        ctx.fillRect(14, 14, 68, 68);
        ctx.fillStyle = isGreen ? '#381c20' : '#ff3a32';
        ctx.beginPath(); ctx.arc(48, 28, 7, 0, Math.PI * 2); ctx.fill();
        ctx.fillRect(42, 37, 12, 20);
        ctx.fillRect(36, 39, 5, 16);
        ctx.fillRect(55, 39, 5, 16);
        ctx.fillRect(42, 57, 5, 18);
        ctx.fillRect(49, 57, 5, 18);

        // 下灯框（绿行走小人）
        ctx.fillStyle = '#12101a';
        ctx.fillRect(14, 94, 68, 68);
        ctx.fillStyle = isGreen ? '#28ec84' : '#183428';
        ctx.beginPath(); ctx.arc(48, 108, 7, 0, Math.PI * 2); ctx.fill();
        ctx.fillRect(42, 117, 12, 18);
        // 摆臂与迈步双腿
        ctx.save();
        ctx.strokeStyle = isGreen ? '#28ec84' : '#183428';
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(48, 122); ctx.lineTo(34, 134);
        ctx.moveTo(48, 122); ctx.lineTo(62, 132);
        ctx.moveTo(46, 135); ctx.lineTo(34, 154);
        ctx.moveTo(50, 135); ctx.lineTo(62, 154);
        ctx.stroke();
        ctx.restore();

        return toTexture(canvas, { pixel: true });
    });
}

/** 街角酒红雨棚正面独立垂边贴图（YAMADA SAKETEN · TEL 3785-0815，不再挤压进斜面！） */
export function createAwningValanceTexture(sub = 'YAMADA SAKETEN · TEL 3785-0815') {
    return cachedSign(`corner_awning_valance:${sub}`, () => {
        const { canvas, ctx } = makeCanvas(384, 56);
        ctx.fillStyle = '#7e181c';
        ctx.fillRect(0, 0, 384, 56);
        ctx.fillStyle = '#f2e6d0';
        ctx.fillRect(0, 0, 384, 4);
        ctx.fillStyle = '#5a1014';
        ctx.fillRect(0, 48, 384, 8);
        ctx.fillStyle = '#fbf4e4';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '800 18px monospace';
        ctx.fillText(sub, 192, 28);
        return toTexture(canvas, { pixel: true });
    });
}

/** 街角 2×2 扭蛋机卡头插画贴图（4 款不同像素卡通主题 + 200円/300円/100円 醒目价签，复刻 frame_001/003！） */
export function createGachaponDisplayCardTexture(variant = 0, price = '200円') {
    return cachedSign(`corner_gacha_card_v1:${variant}:${price}`, () => {
        const { canvas, ctx } = makeCanvas(128, 128);
        const themes = [
            { bg: '#fff3d4', head: '#e45e38', mascot: '#d88836', title: 'しばいぬ' },
            { bg: '#ffe8f0', head: '#d84c82', mascot: '#f4f0ea', title: 'うさぎ' },
            { bg: '#e4f8ea', head: '#349452', mascot: '#60b858', title: 'かえる' },
            { bg: '#e4f2ff', head: '#2b6ec0', mascot: '#e8b62c', title: 'ロボ' },
        ];
        const th = themes[variant % themes.length];
        ctx.fillStyle = th.bg;
        ctx.fillRect(0, 0, 128, 128);
        ctx.fillStyle = th.head;
        ctx.fillRect(0, 0, 128, 30);
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 18px "Noto Sans SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(th.title, 64, 16);

        // 中央可爱像素角色圆头像
        ctx.fillStyle = th.mascot;
        ctx.beginPath(); ctx.arc(64, 68, 26, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#282234';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = '#242030';
        ctx.fillRect(52, 62, 6, 6);
        ctx.fillRect(70, 62, 6, 6);
        ctx.fillStyle = '#e86878';
        ctx.fillRect(46, 70, 6, 4);
        ctx.fillRect(76, 70, 6, 4);

        // 右下醒目价格徽章
        ctx.fillStyle = '#f6d438';
        ctx.fillRect(58, 96, 64, 26);
        ctx.strokeStyle = '#282234';
        ctx.lineWidth = 3;
        ctx.strokeRect(58, 96, 64, 26);
        ctx.fillStyle = '#b41c1c';
        ctx.font = '900 16px "Noto Sans SC", sans-serif';
        ctx.fillText(price, 90, 110);

        ctx.strokeStyle = '#282234';
        ctx.lineWidth = 4;
        ctx.strokeRect(2, 2, 124, 124);
        return toTexture(canvas, { pixel: true });
    });
}

/** 街角贩卖机顶部红色「110円」横幅贴图（复刻 frame_001/003 醒目像素 110円 与小熊徽标！） */
export function createCornerVendingHeaderTexture() {
    return cachedSign('corner_vend_header_v1', () => {
        const { canvas, ctx } = makeCanvas(256, 64);
        ctx.fillStyle = '#cc2c28';
        ctx.fillRect(0, 0, 256, 64);
        ctx.strokeStyle = '#281c24';
        ctx.lineWidth = 4;
        ctx.strokeRect(2, 2, 252, 60);
        // 左侧超大暖黄白字「110円」
        ctx.fillStyle = '#fff3b8';
        ctx.font = '900 42px "Noto Sans SC", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText('110円', 16, 34);
        // 右侧可爱小棕熊/猫吉祥物圆标
        ctx.fillStyle = '#f8e6c4';
        ctx.beginPath(); ctx.arc(216, 32, 21, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#b46834';
        ctx.beginPath(); ctx.arc(216, 34, 14, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(204, 22, 6, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(228, 22, 6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#1e1818';
        ctx.fillRect(210, 31, 4, 4);
        ctx.fillRect(220, 31, 4, 4);
        return toTexture(canvas, { pixel: true });
    });
}

/** 街角贩卖机下半正面贴图（COLD / HOT 双色标 + 投币口 110 + 取出口文字，复刻 frame_001/003！） */
export function createCornerVendingLowerTexture() {
    return cachedSign('corner_vend_lower_v1', () => {
        const { canvas, ctx } = makeCanvas(256, 176);
        ctx.fillStyle = '#eceaf2';
        ctx.fillRect(0, 0, 256, 176);
        ctx.strokeStyle = '#322c42';
        ctx.lineWidth = 4;
        ctx.strokeRect(2, 2, 252, 172);

        // 左上蓝色 COLD + 红色 HOT 徽章
        ctx.fillStyle = '#226ac4';
        ctx.fillRect(14, 14, 118, 30);
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 18px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('COLD', 73, 30);

        ctx.fillStyle = '#cc2a28';
        ctx.fillRect(14, 48, 118, 30);
        ctx.fillStyle = '#fff4d8';
        ctx.fillText('HOT', 73, 64);

        // 右上深炭投币面板 + 红字「110」
        ctx.fillStyle = '#22202c';
        ctx.fillRect(148, 14, 92, 64);
        ctx.fillStyle = '#0c080a';
        ctx.fillRect(156, 22, 46, 22);
        ctx.fillStyle = '#ff4032';
        ctx.font = '900 18px monospace';
        ctx.fillText('110', 179, 34);
        ctx.fillStyle = '#8c94a2';
        ctx.beginPath(); ctx.arc(222, 34, 10, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#14141c';
        ctx.fillRect(156, 52, 42, 16);
        ctx.fillRect(212, 52, 20, 18);

        // 下部深黑取出口框 + 白字「取出口」
        ctx.fillStyle = '#1d1b26';
        ctx.fillRect(16, 92, 224, 68);
        ctx.strokeStyle = '#5c5a6e';
        ctx.lineWidth = 4;
        ctx.strokeRect(16, 92, 224, 68);
        ctx.fillStyle = '#c8cad6';
        ctx.font = '800 20px "Noto Sans SC", sans-serif';
        ctx.fillText('取 出 口', 128, 128);
        return toTexture(canvas, { pixel: true });
    });
}

/** 街角像素出租车挡风玻璃内「空車」红字灯牌贴图 */
export function createTaxiVacantTexture() {
    return cachedSign('corner_taxi_vacant_v1', () => {
        const { canvas, ctx } = makeCanvas(96, 40);
        ctx.fillStyle = '#1a1216';
        ctx.fillRect(0, 0, 96, 40);
        ctx.strokeStyle = '#48343a';
        ctx.lineWidth = 4;
        ctx.strokeRect(2, 2, 92, 36);
        ctx.fillStyle = '#ff3b32';
        ctx.font = '900 26px "Noto Sans SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('空車', 48, 21);
        return toTexture(canvas, { pixel: true });
    });
}

/* ==================== 雨夜旧站专属做旧看板与海报 ==================== */

/** 活体联动：雨夜旧站候车亭长条做旧顶牌（复刻 frame_013/014 锈蚀米黄旧铁皮：山間町営バス · 旧道入口 · のりば →） */
export function drawBusShelterFasciaCanvas(canvas, title = '旧道入口') {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const rng = makeRng(4410);
    const gr = ctx.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#a8a086');
    gr.addColorStop(0.55, '#999177');
    gr.addColorStop(1, '#7f7860');
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, w, h);

    // 斑驳褪色漆面云纹
    for (let i = 0; i < 36; i++) {
        const px = rng() * w;
        const py = rng() * h;
        const rad = 18 + rng() * 58;
        const rg = ctx.createRadialGradient(px, py, 2, px, py, rad);
        rg.addColorStop(0, rng() > 0.5 ? 'rgba(66,46,24,0.18)' : 'rgba(232,222,196,0.12)');
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.arc(px, py, rad, 0, Math.PI * 2); ctx.fill();
    }

    // 顶部檐口雨水铁锈流挂（高度写实复刻 frame_013 顶部螺栓锈痕！）
    for (let x = 14; x < w; x += 26) {
        const len = 18 + rng() * 82;
        const dg = ctx.createLinearGradient(0, 0, 0, len);
        dg.addColorStop(0, `rgba(74,40,20,${(0.22 + rng() * 0.24).toFixed(2)})`);
        dg.addColorStop(1, 'rgba(74,40,20,0)');
        ctx.fillStyle = dg;
        ctx.fillRect(x, 0, 3 + rng() * 8, len);
    }

    // 上下暗锈压边与角部剥漆
    ctx.fillStyle = 'rgba(42,32,20,0.42)';
    ctx.fillRect(0, 0, w, 9);
    ctx.fillRect(0, h - 9, w, 9);
    ctx.strokeStyle = '#384238';
    ctx.lineWidth = 4;
    ctx.strokeRect(10, 12, w - 20, h - 24);

    // 左侧复古巴士小图标 + 「山間町営バス」
    ctx.fillStyle = '#253129';
    ctx.fillRect(28, h * 0.34, 44, 34);
    ctx.fillStyle = '#beb18c';
    ctx.fillRect(34, h * 0.39, 14, 14);
    ctx.fillRect(52, h * 0.39, 14, 14);
    ctx.fillStyle = '#1e2822';
    ctx.beginPath(); ctx.arc(38, h * 0.34 + 36, 6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(62, h * 0.34 + 36, 6, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = '#242e27';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '800 34px "Noto Serif SC", "Yu Mincho", serif';
    ctx.fillText('山間町営バス', 84, h * 0.54);

    const safe = String(title || '旧道入口').trim().slice(0, 14);
    ctx.textAlign = 'center';
    ctx.font = `900 ${safe.length > 8 ? 50 : 66}px "Noto Serif SC", "Yu Mincho", serif`;
    ctx.fillStyle = '#181e1a';
    ctx.fillText(safe, w * 0.54, h * 0.54, w * 0.42);

    ctx.textAlign = 'right';
    ctx.font = '800 38px "Noto Sans SC", "Yu Gothic", sans-serif';
    ctx.fillStyle = '#243028';
    ctx.fillText('のりば →', w - 34, h * 0.54);

    // 岁月划痕与细噪点（让文字完全融入老铁牌，毫无贴纸味！）
    for (let i = 0; i < 480; i++) {
        ctx.fillStyle = rng() > 0.5 ? 'rgba(180,168,132,0.16)' : 'rgba(28,22,16,0.14)';
        ctx.fillRect(rng() * w, rng() * h, 2 + rng() * 5, 1 + rng() * 3);
    }
}

export function createBusShelterFasciaTexture(title) {
    const { canvas } = makeCanvas(1024, 160);
    drawBusShelterFasciaCanvas(canvas, title);
    return toTexture(canvas);
}

/** 昭和老店木匾「山田商店」（复刻 frame_013 褪色米灰木牌 + 檐下水痕 + 沉稳木框！） */
export function createShowaStoreSignTexture(text = '山田商店') {
    const { canvas, ctx } = makeCanvas(512, 160);
    const rng = makeRng(6119);
    const gr = ctx.createLinearGradient(0, 0, 0, 160);
    gr.addColorStop(0, '#afa388');
    gr.addColorStop(0.5, '#bfb396');
    gr.addColorStop(1, '#9c9076');
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, 512, 160);

    // 细腻木纹横丝与雨水竖痕
    for (let y = 0; y < 160; y += 3) {
        ctx.fillStyle = rng() > 0.5 ? 'rgba(255,248,232,0.05)' : 'rgba(42,32,20,0.06)';
        ctx.fillRect(0, y, 512, 2);
    }
    for (let i = 0; i < 18; i++) {
        const dx = rng() * 512;
        const dg = ctx.createLinearGradient(0, 0, 0, 38 + rng() * 72);
        dg.addColorStop(0, 'rgba(42,30,18,0.28)');
        dg.addColorStop(1, 'rgba(42,30,18,0)');
        ctx.fillStyle = dg;
        ctx.fillRect(dx, 0, 3 + rng() * 8, 95);
    }
    ctx.strokeStyle = '#473624';
    ctx.lineWidth = 12;
    ctx.strokeRect(6, 6, 500, 148);
    ctx.strokeStyle = 'rgba(24,18,12,0.35)';
    ctx.lineWidth = 3;
    ctx.strokeRect(14, 14, 484, 132);

    ctx.fillStyle = '#241e18';
    ctx.font = '900 76px "Noto Serif SC", "Yu Mincho", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 256, 86);

    for (let i = 0; i < 240; i++) {
        ctx.fillStyle = 'rgba(186,174,148,0.16)';
        ctx.fillRect(rng() * 512, rng() * 160, 2 + rng() * 4, 2);
    }
    return toTexture(canvas);
}

/** 雨夜候车亭内壁做旧时刻表与剥落路线图贴图（复刻 frame_013 沧桑灰绿铁皮 + 真实路线分支图/网格时刻表/褪色告示 + 锈污！） */
export function createShelterBackWallTexture() {
    return cachedSign('shelter_back_wall', () => _buildShelterBackWallTexture());
}

function _buildShelterBackWallTexture() {
    const { canvas, ctx } = makeCanvas(1024, 512);
    const rng = makeRng(4492);
    ctx.fillStyle = '#3d4c46';
    ctx.fillRect(0, 0, 1024, 512);

    // 竖向钢板拼缝与柔和斑驳褪色漆
    for (let x = 0; x < 1024; x += 26) {
        ctx.fillStyle = 'rgba(0,0,0,0.16)';
        ctx.fillRect(x, 0, 5, 512);
        ctx.fillStyle = 'rgba(200,216,208,0.035)';
        ctx.fillRect(x + 5, 0, 3, 512);
    }
    for (let i = 0; i < 48; i++) {
        const px = rng() * 1024;
        const py = rng() * 512;
        const rad = 28 + rng() * 82;
        const rg = ctx.createRadialGradient(px, py, 4, px, py, rad);
        rg.addColorStop(0, rng() > 0.45 ? 'rgba(16,22,19,0.28)' : 'rgba(116,132,124,0.12)');
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.arc(px, py, rad, 0, Math.PI * 2); ctx.fill();
    }

    // 1) 左：褪色泛黄旧时刻表（真实格线 + 密排时刻小字 + 玻璃反光）
    const drawWeatheredFrame = (x, y, w, h, rot, drawInner) => {
        ctx.save();
        ctx.translate(x + w / 2, y + h / 2);
        ctx.rotate(rot);
        ctx.translate(-w / 2, -h / 2);
        ctx.fillStyle = 'rgba(8,12,10,0.42)';
        ctx.fillRect(6, 6, w, h);
        ctx.fillStyle = '#8b877a';
        ctx.fillRect(0, 0, w, h);
        drawInner(w, h);
        // 顶部水渍流挂与泛黄做旧罩层
        const stain = ctx.createLinearGradient(0, 0, 0, h);
        stain.addColorStop(0, 'rgba(42,34,22,0.34)');
        stain.addColorStop(0.55, 'rgba(42,34,22,0.08)');
        stain.addColorStop(1, 'rgba(26,22,16,0.42)');
        ctx.fillStyle = stain;
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(30,36,32,0.68)';
        ctx.lineWidth = 4;
        ctx.strokeRect(2, 2, w - 4, h - 4);
        ctx.restore();
    };

    drawWeatheredFrame(84, 72, 198, 228, -0.02, (w, _h) => {
        ctx.fillStyle = '#293e35';
        ctx.fillRect(4, 4, w - 8, 30);
        ctx.fillStyle = '#cdc7b8';
        ctx.font = '800 18px "Noto Sans SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('時刻表 · 旧道線', w / 2, 24);
        ctx.strokeStyle = 'rgba(34,38,34,0.34)';
        ctx.lineWidth = 1.5;
        for (let r = 0; r < 8; r++) {
            const ry = 46 + r * 21;
            ctx.beginPath(); ctx.moveTo(10, ry); ctx.lineTo(w - 10, ry); ctx.stroke();
            ctx.fillStyle = '#2c322e';
            ctx.font = '700 11px monospace';
            ctx.textAlign = 'left';
            ctx.fillText(`${String(6 + r * 2).padStart(2, '0')} | 12  38  55`, 14, ry + 14);
        }
    });

    // 2) 中：做旧山间巴士路线图（真实曲线路线 + 站点圆点 + 山峦图标）
    drawWeatheredFrame(366, 86, 214, 196, 0.015, (w, h) => {
        ctx.fillStyle = '#928e80';
        ctx.fillRect(4, 4, w - 8, h - 8);
        ctx.fillStyle = '#4e332a';
        ctx.fillRect(4, 4, w - 8, 26);
        ctx.fillStyle = '#d4cec0';
        ctx.font = '800 16px "Noto Sans SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('山間町営バス 路線図', w / 2, 22);
        // 路线拓扑折线与站点圆点
        ctx.strokeStyle = '#2d4d3e';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(24, 152);
        ctx.lineTo(72, 120);
        ctx.lineTo(126, 108);
        ctx.lineTo(186, 62);
        ctx.stroke();
        ctx.strokeStyle = '#6c342b';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(72, 120);
        ctx.lineTo(118, 154);
        ctx.lineTo(182, 146);
        ctx.stroke();
        for (const [sx, sy, cur] of [[24, 152, false], [72, 120, false], [126, 108, true], [186, 62, false], [118, 154, false]]) {
            ctx.fillStyle = cur ? '#9e3226' : '#d8d2c2';
            ctx.beginPath(); ctx.arc(sx, sy, cur ? 7 : 5, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#242a26';
            ctx.lineWidth = 2;
            ctx.stroke();
        }
    });

    // 3) 右：略微倾斜泛黄旧海报（复刻 frame_013 右侧淡蓝/灰白旧宣传画！）
    drawWeatheredFrame(708, 66, 178, 214, -0.025, (w, h) => {
        const pg = ctx.createLinearGradient(0, 0, 0, h * 0.65);
        pg.addColorStop(0, '#5a6c76');
        pg.addColorStop(1, '#8c938c');
        ctx.fillStyle = pg;
        ctx.fillRect(6, 6, w - 12, h * 0.62);
        // 远山剪影
        ctx.fillStyle = '#364642';
        ctx.beginPath();
        ctx.moveTo(6, h * 0.64);
        ctx.lineTo(58, h * 0.36);
        ctx.lineTo(114, h * 0.52);
        ctx.lineTo(w - 6, h * 0.28);
        ctx.lineTo(w - 6, h * 0.64);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#2b312d';
        ctx.font = '800 18px "Noto Serif SC", serif';
        ctx.textAlign = 'center';
        ctx.fillText('熊野渓谷', w / 2, h * 0.78);
        ctx.font = '600 12px "Noto Sans SC", sans-serif';
        ctx.fillText('自然を大切に', w / 2, h * 0.90);
    });

    // 墙脚潮湿深暗锈污与铁皮剥落
    const g = ctx.createLinearGradient(0, 300, 0, 512);
    g.addColorStop(0, 'rgba(14,18,16,0)');
    g.addColorStop(0.55, 'rgba(24,20,16,0.42)');
    g.addColorStop(1, 'rgba(10,12,11,0.78)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 300, 1024, 212);
    return toTexture(canvas);
}

/** 镂空铁丝网格贴图（供候车亭铁丝废纸篓使用，alphaTest 透明镂空复刻 frame_013！） */
export function createWireMeshTexture() {
    return cachedSign('wire_mesh', () => _buildWireMeshTexture());
}

function _buildWireMeshTexture() {
    const { canvas, ctx } = makeCanvas(256, 256);
    ctx.clearRect(0, 0, 256, 256);
    ctx.strokeStyle = '#484e54';
    ctx.lineWidth = 4;
    for (let i = -256; i < 512; i += 22) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 256, 256); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(i, 256); ctx.lineTo(i + 256, 0); ctx.stroke();
    }
    ctx.fillStyle = '#383d42';
    ctx.fillRect(0, 0, 256, 12);
    ctx.fillRect(0, 244, 256, 12);
    return toTexture(canvas, { repeat: [2, 1] });
}

/** 路缝野草多叶透明丛贴图（替代塑料绿圆锥，真实复刻 frame_013/014 路缘砖缝野草！） */
export function createCurbWeedTexture() {
    return cachedSign('curb_weed', () => _buildCurbWeedTexture());
}

function _buildCurbWeedTexture() {
    const { canvas, ctx } = makeCanvas(128, 128);
    ctx.clearRect(0, 0, 128, 128);
    const blades = [
        [64, 124, 22, 42, '#34422a', 5],
        [64, 124, 38, 24, '#415032', 4],
        [64, 124, 58, 16, '#38462c', 5],
        [64, 124, 78, 22, '#485636', 4],
        [64, 124, 98, 38, '#323f28', 5],
        [64, 124, 110, 62, '#3d4a2e', 4],
        [64, 124, 18, 68, '#2d3924', 4],
        [64, 124, 50, 48, '#4c593a', 4],
        [64, 124, 86, 52, '#39462c', 4],
    ];
    ctx.lineCap = 'round';
    for (const [x0, y0, x1, y1, col, lw] of blades) {
        ctx.strokeStyle = col;
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo((x0 + x1) * 0.5, y0 - (y0 - y1) * 0.65, x1, y1);
        ctx.stroke();
    }
    return toTexture(canvas);
}

/** 连续混凝土路缘石贴图（精准 60cm 细灰缝 + 底部潮湿苔垢，彻底消除独立方块三角形断缝！） */
export function createCurbConcreteTexture() {
    return cachedSign('curb_concrete', () => _buildCurbConcreteTexture());
}

function _buildCurbConcreteTexture() {
    const { canvas, ctx } = makeCanvas(512, 128);
    ctx.fillStyle = '#5c6066';
    ctx.fillRect(0, 0, 512, 128);
    stampFastGrain(ctx, 512, 128, 4488, {
        count: 260,
        size: 2,
        lightColor: 'rgba(190,190,190,0.06)',
        darkColor: 'rgba(28,28,28,0.06)',
    });
    // 紧密细接缝（4 段 / 图块）
    ctx.fillStyle = 'rgba(14,16,20,0.72)';
    for (let x = 0; x < 512; x += 128) ctx.fillRect(x, 0, 4, 128);
    // 顶部微亮磨损倒角 + 底部潮湿苔渍
    ctx.fillStyle = 'rgba(200,206,214,0.14)';
    ctx.fillRect(0, 0, 512, 16);
    const grime = ctx.createLinearGradient(0, 72, 0, 128);
    grime.addColorStop(0, 'rgba(22,28,20,0)');
    grime.addColorStop(1, 'rgba(16,22,16,0.58)');
    ctx.fillStyle = grime;
    ctx.fillRect(0, 72, 512, 56);
    return toTexture(canvas, { repeat: [5, 1] });
}

/** 昭和绿框公用电话亭发光顶楣贴图（复刻 frame_014 白底翠绿听筒图标 + 「公衆電話」！） */
export function createPhoneBoothHeaderTexture() {
    return cachedSign('phone_booth_header', () => _buildPhoneBoothHeaderTexture());
}

function _buildPhoneBoothHeaderTexture() {
    const { canvas, ctx } = makeCanvas(512, 112);
    const rng = makeRng(7122);
    ctx.fillStyle = '#eff7f2';
    ctx.fillRect(0, 0, 512, 112);
    ctx.strokeStyle = '#1e523a';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 504, 104);

    // 左侧绿色昭和复古电话听筒图标
    ctx.save();
    ctx.translate(76, 58);
    ctx.fillStyle = '#1e6e48';
    ctx.beginPath();
    ctx.arc(0, 0, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f2faf6';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 8, 22, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
    ctx.fillStyle = '#f2faf6';
    ctx.fillRect(-24, -4, 12, 12);
    ctx.fillRect(12, -4, 12, 12);
    ctx.restore();

    ctx.fillStyle = '#144c32';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '900 58px "Noto Sans SC", "Yu Gothic", sans-serif';
    ctx.fillText('公衆電話', 132, 60);

    // 边角轻微雨渍做旧
    for (let i = 0; i < 40; i++) {
        ctx.fillStyle = 'rgba(30,48,38,0.08)';
        ctx.fillRect(rng() * 512, rng() * 18, 4 + rng() * 14, 10 + rng() * 24);
    }
    return toTexture(canvas);
}

/** 活体联动：圆形巴士站牌下方横向站名副牌（「旧道入口」/ 当前曲名，复刻 frame_013/014！） */
export function drawBusStopSubPlateCanvas(canvas, title = '旧道入口') {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const rng = makeRng(4466);
    ctx.fillStyle = '#d4d0c2';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#2b3e33';
    ctx.lineWidth = 10;
    ctx.strokeRect(6, 6, w - 12, h - 12);
    const safe = String(title || '旧道入口').trim().slice(0, 12);
    ctx.fillStyle = '#1c2420';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${safe.length > 6 ? 48 : 64}px "Noto Serif SC", "Yu Mincho", serif`;
    ctx.fillText(safe, w / 2, h * 0.54, w - 44);
    // 顶部微暗雨痕
    const grime = ctx.createLinearGradient(0, 0, 0, h * 0.35);
    grime.addColorStop(0, 'rgba(38,34,26,0.28)');
    grime.addColorStop(1, 'rgba(38,34,26,0)');
    ctx.fillStyle = grime;
    ctx.fillRect(0, 0, w, h * 0.35);
    for (let i = 0; i < 90; i++) {
        ctx.fillStyle = 'rgba(42,36,28,0.12)';
        ctx.fillRect(rng() * w, rng() * h, 2 + rng() * 4, 2);
    }
}

export function createBusStopSubPlateTexture(title = '旧道入口') {
    const { canvas } = makeCanvas(384, 128);
    drawBusStopSubPlateCanvas(canvas, title);
    return toTexture(canvas);
}

/** 巴士站牌杆身金属时刻表箱正面真实印刷贴图（彻底告别空白米色方块！） */
export function createBusTimetableTexture() {
    return cachedSign('bus_timetable', () => _buildBusTimetableTexture());
}

function _buildBusTimetableTexture() {
    const { canvas, ctx } = makeCanvas(256, 360);
    ctx.fillStyle = '#d6d0be';
    ctx.fillRect(0, 0, 256, 360);
    ctx.fillStyle = '#224c36';
    ctx.fillRect(0, 0, 256, 54);
    ctx.fillStyle = '#f0ece0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 24px "Noto Sans SC", sans-serif';
    ctx.fillText('時 刻 表', 128, 28);
    // 平日 / 土日 栏头
    ctx.fillStyle = '#38463e';
    ctx.fillRect(14, 66, 228, 24);
    ctx.fillStyle = '#ece6d8';
    ctx.font = '700 14px monospace';
    ctx.fillText('時   平 日    土 日', 128, 79);
    const hours = ['06', '07', '08', '10', '12', '15', '18', '20', '22'];
    const mins = ['15  45', '10  38', '05  42', '20', '15  50', '30', '12  48', '25', '10 終'];
    ctx.textAlign = 'left';
    hours.forEach((hr, i) => {
        const y = 104 + i * 26;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(30,36,32,0.08)' : 'rgba(255,255,255,0.12)';
        ctx.fillRect(14, y - 10, 228, 22);
        ctx.fillStyle = '#1c2420';
        ctx.font = '800 15px monospace';
        ctx.fillText(hr, 24, y + 2);
        ctx.font = '600 14px monospace';
        ctx.fillStyle = i === hours.length - 1 ? '#8c2820' : '#2a322e';
        ctx.fillText(mins[i], 76, y + 2);
    });
    ctx.strokeStyle = '#3b423e';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 252, 356);
    return toTexture(canvas);
}

/** 昭和 NTT 经典翠绿按键公用电话机正面贴图（投币口 + 电话卡槽 + 3×4 金属按键 + 费用屏 + 退币口！） */
export function createPayphoneFrontTexture() {
    return cachedSign('payphone_front', () => _buildPayphoneFrontTexture());
}

function _buildPayphoneFrontTexture() {
    const { canvas, ctx } = makeCanvas(256, 384);
    // 深翠绿烤漆机身
    const bg = ctx.createLinearGradient(0, 0, 256, 384);
    bg.addColorStop(0, '#1e7848');
    bg.addColorStop(0.5, '#16643a');
    bg.addColorStop(1, '#104e2c');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 256, 384);

    // 顶部金属指令牌 + 10円/100円 投币槽
    ctx.fillStyle = '#d4d8dc';
    ctx.fillRect(18, 16, 220, 68);
    ctx.fillStyle = '#1d2226';
    ctx.fillRect(148, 26, 12, 44);
    ctx.fillRect(184, 26, 12, 44);
    ctx.fillStyle = '#1b5a38';
    ctx.font = '800 18px "Noto Sans SC", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('NTT', 28, 42);
    ctx.fillStyle = '#2d3438';
    ctx.font = '700 13px sans-serif';
    ctx.fillText('10円 · 100円', 28, 66);

    // 中部绿色电话卡插槽 + 红色数字显示窗
    ctx.fillStyle = '#181e1c';
    ctx.fillRect(24, 102, 92, 30);
    ctx.fillStyle = '#e04832';
    ctx.font = '800 20px monospace';
    ctx.fillText('010', 46, 124);
    ctx.fillStyle = '#123a24';
    ctx.fillRect(132, 104, 100, 14);
    ctx.fillStyle = '#e4e8ec';
    ctx.font = '700 11px sans-serif';
    ctx.fillText('TELEPHONE CARD', 132, 134);

    // 经典银灰底 3×4 金属按键区
    ctx.fillStyle = '#aeb6bc';
    ctx.fillRect(36, 152, 184, 138);
    ctx.strokeStyle = '#323a3e';
    ctx.lineWidth = 3;
    ctx.strokeRect(36, 152, 184, 138);
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    keys.forEach((k, idx) => {
        const r = Math.floor(idx / 3);
        const c = idx % 3;
        const kx = 54 + c * 54;
        const ky = 166 + r * 30;
        ctx.fillStyle = '#242a2e';
        ctx.fillRect(kx, ky, 38, 22);
        ctx.fillStyle = '#edf2f4';
        ctx.font = '800 15px monospace';
        ctx.fillText(k, kx + 19, ky + 12);
    });

    // 底部深凹退币口与紧急红钮
    ctx.fillStyle = '#b42c24';
    ctx.fillRect(28, 314, 42, 34);
    ctx.fillStyle = '#14181a';
    ctx.fillRect(128, 306, 94, 52);
    ctx.strokeStyle = '#7c868e';
    ctx.lineWidth = 4;
    ctx.strokeRect(128, 306, 94, 52);
    return toTexture(canvas);
}

/* ==================== 午夜月台专属写实建筑与轨交标识贴图（拒绝廉价 AI 霓虹感！） ==================== */

/** 工业级做旧斜纹黄黑防撞警示带贴图（供地铁立柱/轨旁护板/警示件复用，带混凝土灰尘磨损！） */
export function createHazardStripeTexture() {
    const { canvas, ctx } = makeCanvas(256, 256);
    const rng = makeRng(9041);
    ctx.fillStyle = '#bfa034';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#181a1f';
    for (let i = -256; i < 512; i += 44) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + 22, 0);
        ctx.lineTo(i + 22 + 256, 256);
        ctx.lineTo(i + 256, 256);
        ctx.closePath();
        ctx.fill();
    }
    // 真实地铁隧道煤灰擦痕与底部积尘做旧
    for (let i = 0; i < 360; i++) {
        ctx.fillStyle = rng() > 0.5 ? 'rgba(20,20,24,0.16)' : 'rgba(220,212,192,0.08)';
        ctx.fillRect(rng() * 256, rng() * 256, 2 + rng() * 6, 1 + rng() * 3);
    }
    const grime = ctx.createLinearGradient(0, 140, 0, 256);
    grime.addColorStop(0, 'rgba(14,14,16,0)');
    grime.addColorStop(1, 'rgba(14,14,16,0.45)');
    ctx.fillStyle = grime;
    ctx.fillRect(0, 140, 256, 116);
    return toTexture(canvas);
}

/** 地铁站台写实纸质印刷艺术/摄影展海报（克制真实平面排版 + 纸张纹理与玻璃反射暗角，零 AI 霓虹块！） */
export function createSubwayArtPosterTexture(variant = 0) {
    return cachedSign(`subway_poster:${variant}`, () => _buildSubwayArtPosterTexture(variant));
}

function _buildSubwayArtPosterTexture(variant = 0) {
    const { canvas, ctx } = makeCanvas(512, 340);
    const rng = makeRng(variant === 1 ? 8421 : 8420);
    if (variant === 1) {
        // 款式 2：大都会博物馆建筑摄影展印刷海报（克制黑白灰 + 暖金细线）
        ctx.fillStyle = '#1c1d21';
        ctx.fillRect(0, 0, 512, 340);
        // 左侧黑白建筑拱廊摄影构图
        const gPhoto = ctx.createLinearGradient(24, 24, 260, 316);
        gPhoto.addColorStop(0, '#444850');
        gPhoto.addColorStop(0.55, '#2b2e34');
        gPhoto.addColorStop(1, '#141619');
        ctx.fillStyle = gPhoto;
        ctx.fillRect(24, 24, 236, 292);
        // 建筑透视光影柱列
        for (let i = 0; i < 5; i++) {
            const x = 40 + i * 44;
            ctx.fillStyle = `rgba(218,214,204,${0.12 + i * 0.05})`;
            ctx.fillRect(x, 42 + i * 14, 18 - i * 2, 248 - i * 16);
        }
        ctx.fillStyle = '#d8d2c6';
        ctx.textAlign = 'left';
        ctx.font = '700 28px Georgia, serif';
        ctx.fillText('NEW YORK', 284, 92);
        ctx.fillText('IN SHADOW', 284, 128);
        ctx.fillStyle = '#9c865a';
        ctx.fillRect(284, 146, 110, 2);
        ctx.fillStyle = '#a8a49c';
        ctx.font = '500 14px "Helvetica Neue", sans-serif';
        ctx.fillText('ARCHIVAL PHOTOGRAPHY', 284, 176);
        ctx.fillText('1952 – 1984', 284, 198);
        ctx.fillStyle = '#787b82';
        ctx.font = '600 12px monospace';
        ctx.fillText('THE MET · FIFTH AVENUE', 284, 274);
        ctx.fillText('THROUGH NOVEMBER 30', 284, 294);
    } else {
        // 款式 1：经典瑞士网格平面设计展海报（克制米白纸底 + 炭黑/暗红/灰蓝几何印刷，复刻 frame_017/018 站台画！）
        ctx.fillStyle = '#e4dfd4';
        ctx.fillRect(0, 0, 512, 340);
        ctx.fillStyle = '#202226';
        ctx.fillRect(24, 24, 126, 292);
        ctx.fillStyle = '#9e342d';
        ctx.beginPath(); ctx.arc(266, 172, 84, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#c8a246';
        ctx.fillRect(256, 24, 232, 86);
        ctx.fillStyle = '#2e4a66';
        ctx.fillRect(350, 158, 138, 158);
        ctx.fillStyle = '#dcd7cc';
        ctx.font = '700 19px "Helvetica Neue", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('KUNST', 38, 76);
        ctx.fillText('HALLE', 38, 100);
        ctx.fillStyle = '#949088';
        ctx.font = '600 12px monospace';
        ctx.fillText('SWISS GRAPHIC', 38, 276);
        ctx.fillText('WORKS 1968', 38, 294);
    }
    // 细微纸纹与微弱老化暗角
    for (let i = 0; i < 650; i++) {
        ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.035)';
        ctx.fillRect(rng() * 512, rng() * 340, 2, 2);
    }
    ctx.strokeStyle = '#181a1e';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 502, 330);
    return toTexture(canvas);
}

/** 写实纽约 MTA MetroCard / OMNY 不锈钢自动售票机面板（克制拉丝金属 + 小面积真实深蓝液晶屏，拒绝彩虹大平板！） */
export function createTicketMachineTexture() {
    return cachedSign('subway_ticket_machine', () => _buildTicketMachineTexture());
}

function _buildTicketMachineTexture() {
    const { canvas, ctx } = makeCanvas(512, 1024);
    const rng = makeRng(4412);
    // 真实拉丝冷灰不锈钢前面板（上下分区接缝 + 微磨损）
    const bg = ctx.createLinearGradient(0, 0, 512, 0);
    bg.addColorStop(0, '#5a6069');
    bg.addColorStop(0.5, '#6d747f');
    bg.addColorStop(1, '#525860');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 1024);
    for (let y = 0; y < 1024; y += 3) {
        ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.035)';
        ctx.fillRect(0, y, 512, 1);
    }
    ctx.strokeStyle = '#252930';
    ctx.lineWidth = 10;
    ctx.strokeRect(6, 6, 500, 1012);

    // 顶部经典 MTA 深海蓝金属标题铭条（克制高对比白字）
    ctx.fillStyle = '#133a6b';
    ctx.fillRect(22, 24, 468, 92);
    ctx.fillStyle = '#eef2f6';
    ctx.font = '800 34px "Helvetica Neue", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('MetroCard', 44, 60);
    ctx.fillStyle = '#d8b442';
    ctx.fillRect(44, 84, 152, 6);
    ctx.fillStyle = '#b4c8df';
    ctx.textAlign = 'right';
    ctx.font = '600 17px "Helvetica Neue", sans-serif';
    ctx.fillText('VENDING MACHINE', 468, 66);

    // 内凹深黑液晶屏框 + 写实克制深蓝底白字购票界面（不发刺眼荧光蓝！）
    ctx.fillStyle = '#14171d';
    ctx.fillRect(36, 146, 302, 246);
    ctx.fillStyle = '#193556';
    ctx.fillRect(50, 160, 274, 218);
    ctx.fillStyle = '#0e223b';
    ctx.fillRect(50, 160, 274, 42);
    ctx.fillStyle = '#e8eef5';
    ctx.textAlign = 'center';
    ctx.font = '700 17px "Helvetica Neue", sans-serif';
    ctx.fillText('SELECT TRANSACTION', 187, 182);
    const items = ['SingleRide  $2.90', 'Refill Card', 'New MetroCard', 'Check Balance'];
    items.forEach((txt, idx) => {
        const by = 214 + idx * 38;
        ctx.fillStyle = idx === 0 ? '#2b5d94' : '#1f446e';
        ctx.fillRect(64, by, 246, 30);
        ctx.strokeStyle = '#4e7eb2';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(64, by, 246, 30);
        ctx.fillStyle = '#dce6f2';
        ctx.font = '600 15px "Helvetica Neue", sans-serif';
        ctx.fillText(txt, 187, by + 16);
    });

    // 右侧竖排卡槽、纸币口、硬币口与小说明牌（经典 MVM 布局）
    ctx.fillStyle = '#22262e';
    ctx.fillRect(356, 146, 126, 246);
    ctx.fillStyle = '#c8ced6';
    ctx.font = '700 13px monospace';
    ctx.fillText('CARDS', 419, 174);
    ctx.fillStyle = '#0c0e12';
    ctx.fillRect(376, 190, 86, 18);
    ctx.fillStyle = '#4a9e68';
    ctx.fillRect(386, 196, 66, 5);
    ctx.fillStyle = '#c8ced6';
    ctx.fillText('BILLS', 419, 246);
    ctx.fillStyle = '#0c0e12';
    ctx.fillRect(372, 262, 94, 22);
    ctx.fillStyle = '#c8ced6';
    ctx.fillText('COINS', 419, 318);
    ctx.fillStyle = '#8e96a2';
    ctx.beginPath(); ctx.arc(419, 352, 18, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#111418';
    ctx.fillRect(416, 340, 6, 24);

    // 中段不锈钢分隔缝 + 盲文金属数字键盘 + 取消/确认键
    ctx.fillStyle = '#1c2026';
    ctx.fillRect(24, 422, 464, 8);
    ctx.fillStyle = '#2a2f38';
    ctx.fillRect(46, 456, 224, 184);
    ctx.fillStyle = '#9aa2ae';
    for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 3; c++) {
            ctx.fillRect(68 + c * 36, 474 + r * 36, 26, 26);
        }
    }
    // 红色 CANCEL / 黄色 CLEAR / 绿色 ENTER 物理小键
    ctx.fillStyle = '#9c302c'; ctx.fillRect(194, 474, 54, 28);
    ctx.fillStyle = '#b4922c'; ctx.fillRect(194, 512, 54, 28);
    ctx.fillStyle = '#2a7848'; ctx.fillRect(194, 550, 54, 28);

    // 底部深凹取票与找零槽（带不锈钢护口与磨损痕）
    ctx.fillStyle = '#181b20';
    ctx.fillRect(58, 718, 396, 196);
    ctx.strokeStyle = '#3c424c';
    ctx.lineWidth = 6;
    ctx.strokeRect(58, 718, 396, 196);
    ctx.fillStyle = '#8b929e';
    ctx.font = '700 17px monospace';
    ctx.fillText('CHANGE / RECEIPT / CARD', 256, 756);
    ctx.fillStyle = '#0d0f13';
    ctx.fillRect(92, 792, 328, 92);

    // 底部检修门接缝与踢脚灰尘
    const dust = ctx.createLinearGradient(0, 880, 0, 1024);
    dust.addColorStop(0, 'rgba(12,14,18,0)');
    dust.addColorStop(1, 'rgba(12,14,18,0.42)');
    ctx.fillStyle = dust;
    ctx.fillRect(0, 880, 512, 144);
    return toTexture(canvas);
}

/** 经典纽约地铁真凹凸深炭釉面马赛克站名墙匾（克制暗石板炭底 + 古典铜红细镶边 + 浮雕象牙衬线站名字，还原 frame_018！） */
export function createSubwayMosaicPlaqueTextures(text = '14TH STREET', sub = 'UNION SQUARE') {
    return cachedSign(`subway_mosaic:${text}:${sub}`, () => _buildSubwayMosaicPlaqueTextures(text, sub));
}

function _buildSubwayMosaicPlaqueTextures(text = '14TH STREET', sub = 'UNION SQUARE') {
    const w = 1024;
    const h = 288;
    const rng = makeRng(text.length * 733 + 1904);
    const { canvas: cA, ctx: gA } = makeCanvas(w, h);
    const { canvas: cB, ctx: gB } = makeCanvas(w, h);
    const { canvas: cR, ctx: gR } = makeCanvas(w, h);

    gA.fillStyle = '#141518';
    gA.fillRect(0, 0, w, h);
    gB.fillStyle = 'rgb(38,38,38)';
    gB.fillRect(0, 0, w, h);
    gR.fillStyle = 'rgb(220,220,220)';
    gR.fillRect(0, 0, w, h);

    const ts = 16;
    const cols = Math.floor(w / ts);
    const rows = Math.floor(h / ts);
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const x = c * ts;
            const y = r * ts;
            const isOuter = r === 0 || r === rows - 1 || c === 0 || c === cols - 1;
            const isFrieze = r === 1 || r === rows - 2 || c === 1 || c === cols - 2;
            let colHex = '#1e2024';
            let bumpVal = 200;
            if (isOuter) {
                colHex = '#8c8376';
                bumpVal = 232;
            } else if (isFrieze) {
                colHex = (r + c) % 2 === 0 ? '#4e2221' : '#6c5c3e';
                bumpVal = 222;
            }
            const jitter = Math.floor((rng() - 0.5) * 10);
            gA.fillStyle = colHex;
            gA.fillRect(x + 1.5, y + 1.5, ts - 3, ts - 3);
            if (jitter !== 0) {
                gA.fillStyle = jitter > 0 ? `rgba(255,250,238,${jitter / 240})` : `rgba(6,6,8,${-jitter / 180})`;
                gA.fillRect(x + 1.5, y + 1.5, ts - 3, ts - 3);
            }
            const bv = Math.max(170, Math.min(246, bumpVal + jitter));
            gB.fillStyle = `rgb(${bv},${bv},${bv})`;
            gB.fillRect(x + 1.8, y + 1.8, ts - 3.6, ts - 3.6);
            gR.fillStyle = 'rgb(74,74,74)';
            gR.fillRect(x + 1.8, y + 1.8, ts - 3.6, ts - 3.6);
        }
    }

    const drawCarvedText = (str, cx, cy, font, fillCol, maxW) => {
        gA.textAlign = 'center';
        gA.textBaseline = 'middle';
        gA.font = font;
        gA.fillStyle = 'rgba(0,0,0,0.72)';
        gA.fillText(str, cx, cy + 3, maxW);
        gA.fillStyle = fillCol;
        gA.fillText(str, cx, cy, maxW);

        gB.textAlign = 'center';
        gB.textBaseline = 'middle';
        gB.font = font;
        gB.fillStyle = 'rgb(255,255,255)';
        gB.fillText(str, cx, cy, maxW);
        gR.textAlign = 'center';
        gR.textBaseline = 'middle';
        gR.font = font;
        gR.fillStyle = 'rgb(48,48,48)';
        gR.fillText(str, cx, cy, maxW);
    };
    drawCarvedText(text, w / 2, sub ? 126 : 146, '800 84px Georgia, "Times New Roman", serif', '#ebe4d6', 820);
    if (sub) {
        drawCarvedText(sub, w / 2, 206, '700 24px "Helvetica Neue", Arial, sans-serif', '#b8a57a', 760);
    }

    return {
        map: toTexture(cA),
        bumpMap: toTexture(cB, { srgb: false }),
        roughnessMap: toTexture(cR, { srgb: false }),
    };
}

export function createSubwayMosaicPlaqueTexture(text = '14TH STREET', sub = 'UNION SQUARE') {
    return createSubwayMosaicPlaqueTextures(text, sub).map;
}

/** 绘制真实矢量瑞士网格地铁箭头（拒绝廉价系统字体 Unicode ↑ 符号！） */
function drawSwissArrow(ctx, cx, cy, size, dir = 'up', color = '#eceff4') {
    ctx.save();
    ctx.translate(cx, cy);
    if (dir === 'right') ctx.rotate(Math.PI / 2);
    else if (dir === 'left') ctx.rotate(-Math.PI / 2);
    else if (dir === 'down') ctx.rotate(Math.PI);
    const s = size;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.52);
    ctx.lineTo(s * 0.44, -s * 0.06);
    ctx.lineTo(s * 0.44, s * 0.14);
    ctx.lineTo(s * 0.13, -s * 0.16);
    ctx.lineTo(s * 0.13, s * 0.52);
    ctx.lineTo(-s * 0.13, s * 0.52);
    ctx.lineTo(-s * 0.13, -s * 0.16);
    ctx.lineTo(-s * 0.44, s * 0.14);
    ctx.lineTo(-s * 0.44, -s * 0.06);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

/** 站台赭黄工字柱真凹凸烤漆珐琅站名牌（配套 map + bumpMap + roughnessMap + 四角金属铆钉与冲压折边！） */
export function createSubwayColumnSignTextures(station = '14 St', bullets = null) {
    return cachedSign(`subway_col_sign:${station}:${JSON.stringify(bullets)}`, () => _buildSubwayColumnSignTextures(station, bullets));
}

function _buildSubwayColumnSignTextures(station = '14 St', bullets = null) {
    const w = 320;
    const h = 640;
    const { canvas: cA, ctx: gA } = makeCanvas(w, h);
    const { canvas: cB, ctx: gB } = makeCanvas(w, h);
    const { canvas: cR, ctx: gR } = makeCanvas(w, h);

    // 丝绒深黑烤漆柱面牌（高粗糙度防泛白反光！）
    gA.fillStyle = '#0d0f13';
    gA.fillRect(0, 0, w, h);
    gB.fillStyle = 'rgb(108,108,108)';
    gB.fillRect(0, 0, w, h);
    gR.fillStyle = 'rgb(168,168,168)';
    gR.fillRect(0, 0, w, h);

    // 冲压外翻卷边高光与阴影
    gA.strokeStyle = '#383e48';
    gA.lineWidth = 10;
    gA.strokeRect(5, 5, w - 10, h - 10);
    gB.strokeStyle = 'rgb(218,218,218)';
    gB.lineWidth = 12;
    gB.strokeRect(6, 6, w - 12, h - 12);

    // 顶部经典白横线 + 冲压浮雕粗体站名
    gA.fillStyle = '#e8ecf2';
    gA.fillRect(26, 40, w - 52, 7);
    gB.fillStyle = 'rgb(210,210,210)';
    gB.fillRect(26, 40, w - 52, 7);

    const drawEmbossed = (txt, x, y, font, fill, maxW) => {
        gA.textAlign = 'center'; gA.textBaseline = 'middle'; gA.font = font;
        gA.fillStyle = 'rgba(0,0,0,0.55)'; gA.fillText(txt, x, y + 2, maxW);
        gA.fillStyle = fill; gA.fillText(txt, x, y, maxW);
        gB.textAlign = 'center'; gB.textBaseline = 'middle'; gB.font = font;
        gB.fillStyle = 'rgb(232,232,232)'; gB.fillText(txt, x, y, maxW);
        gR.textAlign = 'center'; gR.textBaseline = 'middle'; gR.font = font;
        gR.fillStyle = 'rgb(44,44,44)'; gR.fillText(txt, x, y, maxW);
    };
    drawEmbossed(station, w / 2, 122, '700 84px "Helvetica Neue", Arial, sans-serif', '#eceff4', 260);
    drawEmbossed('Union Sq', w / 2, 192, '600 28px "Helvetica Neue", Arial, sans-serif', '#bcc4d0', 250);

    const list = bullets || [
        { ch: 'N', bg: '#d6ac28', fg: '#111114' },
        { ch: 'Q', bg: '#d6ac28', fg: '#111114' },
        { ch: 'R', bg: '#d6ac28', fg: '#111114' },
        { ch: 'W', bg: '#d6ac28', fg: '#111114' },
        { ch: '4', bg: '#207840', fg: '#f4f6f8' },
        { ch: 'L', bg: '#747a84', fg: '#f4f6f8' },
    ];
    list.forEach((b, i) => {
        const col = i % 2;
        const row = Math.floor(i / 2);
        const cx = 98 + col * 124;
        const cy = 304 + row * 112;
        gA.fillStyle = 'rgba(0,0,0,0.45)';
        gA.beginPath(); gA.arc(cx, cy + 3, 42, 0, Math.PI * 2); gA.fill();
        gA.fillStyle = b.bg;
        gA.beginPath(); gA.arc(cx, cy, 42, 0, Math.PI * 2); gA.fill();
        gB.fillStyle = 'rgb(208,208,208)';
        gB.beginPath(); gB.arc(cx, cy, 42, 0, Math.PI * 2); gB.fill();
        gA.fillStyle = b.fg;
        gA.textAlign = 'center'; gA.textBaseline = 'middle';
        gA.font = '800 50px "Helvetica Neue", Arial, sans-serif';
        gA.fillText(b.ch, cx, cy + 2);
        gB.fillStyle = 'rgb(245,245,245)';
        gB.textAlign = 'center'; gB.textBaseline = 'middle';
        gB.font = '800 50px "Helvetica Neue", Arial, sans-serif';
        gB.fillText(b.ch, cx, cy + 2);
    });

    // 四角真实金属安装沉头螺钉
    for (const [rx, ry] of [[24, 24], [w - 24, 24], [24, h - 24], [w - 24, h - 24]]) {
        gA.fillStyle = '#5c636e';
        gA.beginPath(); gA.arc(rx, ry, 7, 0, Math.PI * 2); gA.fill();
        gA.strokeStyle = '#181a1e'; gA.lineWidth = 2;
        gA.beginPath(); gA.moveTo(rx - 4, ry - 2); gA.lineTo(rx + 4, ry + 2); gA.stroke();
        gB.fillStyle = 'rgb(248,248,248)';
        gB.beginPath(); gB.arc(rx, ry, 7, 0, Math.PI * 2); gB.fill();
    }

    return {
        map: toTexture(cA),
        bumpMap: toTexture(cB, { srgb: false }),
        roughnessMap: toTexture(cR, { srgb: false }),
    };
}

export function createSubwayColumnSignTexture(station = '14 St', bullets = null) {
    return createSubwayColumnSignTextures(station, bullets).map;
}

/** 站台背光地铁全网线路图橱窗贴图（写实微泛黄纸面地图 + 曼哈顿水系 + 真实线路配色与站点！） */
export function createSubwayMapKioskTexture() {
    const { canvas, ctx } = makeCanvas(512, 640);
    ctx.fillStyle = '#e8e4da';
    ctx.fillRect(0, 0, 512, 640);
    ctx.fillStyle = '#14171c';
    ctx.fillRect(0, 0, 512, 64);
    ctx.fillStyle = '#f0f2f6';
    ctx.font = '800 26px "Helvetica Neue", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('SUBWAY MAP', 24, 34);
    ctx.fillStyle = '#a4acb8';
    ctx.textAlign = 'right';
    ctx.font = '600 14px "Helvetica Neue", sans-serif';
    ctx.fillText('MANHATTAN · BROOKLYN', 488, 34);

    // 淡灰蓝水系底块（写实制图灰度）
    ctx.fillStyle = '#c4d4e0';
    ctx.beginPath();
    ctx.moveTo(0, 64); ctx.lineTo(106, 64); ctx.lineTo(86, 566); ctx.lineTo(0, 566); ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(356, 64); ctx.lineTo(420, 64); ctx.lineTo(392, 566); ctx.lineTo(324, 566); ctx.closePath();
    ctx.fill();
    // 街道淡灰经纬网格
    ctx.strokeStyle = 'rgba(40,46,54,0.08)';
    ctx.lineWidth = 1;
    for (let y = 96; y < 560; y += 28) {
        ctx.beginPath(); ctx.moveTo(100, y); ctx.lineTo(360, y); ctx.stroke();
    }

    const routes = [
        { col: '#d8a620', pts: [[188, 86], [188, 310], [238, 372], [238, 538]] },
        { col: '#1f7a42', pts: [[262, 86], [262, 340], [286, 412], [286, 542]] },
        { col: '#bc302c', pts: [[148, 86], [148, 390], [182, 468], [182, 544]] },
        { col: '#2258a4', pts: [[124, 86], [124, 330], [164, 410], [312, 474], [468, 474]] },
        { col: '#707680', pts: [[94, 340], [240, 340], [362, 340], [478, 392]] },
        { col: '#cf6820', pts: [[220, 86], [220, 290], [262, 340], [344, 428], [468, 428]] },
    ];
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const r of routes) {
        ctx.strokeStyle = r.col;
        ctx.lineWidth = 9;
        ctx.beginPath();
        r.pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.stroke();
    }
    const hubs = [[188, 178], [262, 178], [148, 256], [220, 256], [188, 340], [262, 340], [238, 444], [344, 428]];
    for (const [hx, hy] of hubs) {
        ctx.fillStyle = '#f8f6f0';
        ctx.beginPath(); ctx.arc(hx, hy, 7, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#181a20';
        ctx.lineWidth = 2.5;
        ctx.stroke();
    }
    ctx.strokeStyle = '#c42c28';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(224, 340, 17, 0, Math.PI * 2); ctx.stroke();

    ctx.fillStyle = '#1a1d24';
    ctx.fillRect(0, 568, 512, 72);
    ctx.fillStyle = '#e2e6ec';
    ctx.textAlign = 'left';
    ctx.font = '700 17px "Helvetica Neue", sans-serif';
    ctx.fillText('YOU ARE HERE · 14 ST – UNION SQ', 24, 594);
    ctx.fillStyle = '#929ca8';
    ctx.font = '600 13px monospace';
    ctx.fillText('N Q R W · 4 5 6 · L   SERVICE 24 HOURS', 24, 618);
    return toTexture(canvas);
}

/** 地铁车厢内部上方弧形广告与安全须知卡（写实克制印刷色，零 AI 假品牌！） */
export function createSubwayCarAdStripTexture() {
    const { canvas, ctx } = makeCanvas(1024, 160);
    ctx.fillStyle = '#dedad0';
    ctx.fillRect(0, 0, 1024, 160);
    const cards = [
        { x: 14, w: 230, bg: '#20324a', fg: '#eceae4', acc: '#c8a038', t1: 'METROPOLITAN MUSEUM', t2: 'OPEN FRI & SAT UNTIL 9 PM' },
        { x: 262, w: 240, bg: '#ebe6dc', fg: '#1e2228', acc: '#8c2c28', t1: 'IF YOU SEE SOMETHING', t2: 'SAY SOMETHING · CALL 511' },
        { x: 520, w: 232, bg: '#274238', fg: '#e8e4da', acc: '#94b89e', t1: 'PUBLIC LIBRARY', t2: 'NEW EXHIBITION · 42 ST' },
        { x: 770, w: 240, bg: '#22242a', fg: '#eae8e2', acc: '#c8a038', t1: 'COURTESY COUNTS', t2: 'OFFER SEAT TO SENIORS' },
    ];
    for (const c of cards) {
        ctx.fillStyle = c.bg;
        ctx.fillRect(c.x, 14, c.w, 132);
        ctx.fillStyle = c.acc;
        ctx.fillRect(c.x, 14, c.w, 12);
        ctx.fillStyle = c.fg;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '700 17px "Helvetica Neue", sans-serif';
        ctx.fillText(c.t1, c.x + c.w / 2, 74, c.w - 20);
        ctx.font = '600 12px monospace';
        ctx.fillText(c.t2, c.x + c.w / 2, 112, c.w - 20);
        ctx.strokeStyle = '#8b929c';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(c.x, 14, c.w, 132);
    }
    return toTexture(canvas);
}

/** 地铁车门上方写实动态电子线路条（R160 FIND 风格深灰面板 + 琥珀/柔绿点阵灯！） */
export function createSubwayDoorMapTexture() {
    const { canvas, ctx } = makeCanvas(512, 112);
    ctx.fillStyle = '#14171d';
    ctx.fillRect(0, 0, 512, 112);
    ctx.strokeStyle = '#48505c';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 504, 104);
    ctx.fillStyle = '#c89e2a';
    ctx.fillRect(28, 56, 456, 6);
    const stops = ['Canal', '8 St', '14 St', '23 St', '34 St', '42 St'];
    stops.forEach((st, i) => {
        const sx = 46 + i * 84;
        const active = i === 2;
        ctx.fillStyle = active ? '#48d47a' : (i < 2 ? '#4d5460' : '#ebd9a2');
        ctx.beginPath(); ctx.arc(sx, 59, active ? 9 : 6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = active ? '#f0d27a' : '#b8c0cc';
        ctx.textAlign = 'center';
        ctx.font = `${active ? '800 17px' : '600 13px'} "Helvetica Neue", sans-serif`;
        ctx.fillText(st, sx, 30);
    });
    ctx.fillStyle = '#a8c8b4';
    ctx.textAlign = 'center';
    ctx.font = '600 13px monospace';
    ctx.fillText('14 ST – UNION SQ  ·  NEXT STOP 23 ST', 256, 92);
    return toTexture(canvas);
}

/** 车头与车侧写实琥珀 LED 目的地牌贴图（克制点阵像素感） */
export function createSubwayCabDestTexture(line1 = 'Q  EXPRESS', line2 = '14 ST · UNION SQ') {
    const { canvas, ctx } = makeCanvas(512, 128);
    ctx.fillStyle = '#08090b';
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = '#e5a838';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 42px monospace';
    ctx.fillText(line1, 256, 44, 480);
    ctx.fillStyle = '#d6a84c';
    ctx.font = '700 26px monospace';
    ctx.fillText(line2, 256, 94, 480);
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    for (let y = 0; y < 128; y += 4) ctx.fillRect(0, y, 512, 1);
    return toTexture(canvas);
}

/** 写实纽约地铁绿光安全出口灯箱贴图（深翠绿哑光框 + 柔和内透发光扩散 + 锐利纯白 EXIT 字体，绝不过曝发糊！） */
export function createSubwayExitSignTexture() {
    const { canvas, ctx } = makeCanvas(384, 144);
    const g = ctx.createRadialGradient(192, 72, 12, 192, 72, 205);
    g.addColorStop(0, '#27b060');
    g.addColorStop(0.62, '#177d42');
    g.addColorStop(1, '#0d4a26');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 384, 144);
    ctx.strokeStyle = 'rgba(205,248,220,0.68)';
    ctx.lineWidth = 4;
    ctx.strokeRect(10, 10, 364, 124);
    ctx.fillStyle = '#f4fff8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 72px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText('EXIT', 192, 76);
    return toTexture(canvas);
}

/** 地铁驾驶室司机操纵台背光仪表盘贴图（数字速度表 + ATC 信号灯柱 + 双气压圆表 + 车门闭锁指示灯！） */
export function createCabDashboardTexture() {
    const { canvas, ctx } = makeCanvas(512, 192);
    ctx.fillStyle = '#11151b';
    ctx.fillRect(0, 0, 512, 192);
    ctx.strokeStyle = '#2e3642';
    ctx.lineWidth = 5;
    ctx.strokeRect(5, 5, 502, 182);

    // 左侧：高对比数字速度与 ATC 限速监视屏
    ctx.fillStyle = '#071016';
    ctx.fillRect(20, 20, 174, 152);
    ctx.strokeStyle = '#34526c';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(20, 20, 174, 152);
    ctx.fillStyle = '#48f08c';
    ctx.font = '800 58px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('00', 107, 74);
    ctx.fillStyle = '#7cd0f2';
    ctx.font = '700 16px monospace';
    ctx.fillText('MPH  ·  ATC', 107, 118);
    const bars = ['#3ce87e', '#3ce87e', '#3ce87e', '#f2ba38', '#2a323c'];
    bars.forEach((c, i) => {
        ctx.fillStyle = c;
        ctx.fillRect(34 + i * 29, 142, 23, 14);
    });

    // 中部：双发光背光模拟风压圆表（主风缸 / 制动缸）
    for (const [cx, lbl, ang] of [[254, 'MAIN PSI', -0.9], [352, 'BRAKE', 0.5]]) {
        ctx.fillStyle = '#0a0f15';
        ctx.beginPath(); ctx.arc(cx, 82, 40, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#748294';
        ctx.lineWidth = 3.5;
        ctx.stroke();
        ctx.strokeStyle = '#a4d4ff';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(cx, 82, 31, Math.PI * 0.78, Math.PI * 2.22); ctx.stroke();
        ctx.strokeStyle = '#ff6a3e';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(cx, 82);
        ctx.lineTo(cx + Math.cos(ang) * 28, 82 + Math.sin(ang) * 28);
        ctx.stroke();
        ctx.fillStyle = '#dce6f2';
        ctx.beginPath(); ctx.arc(cx, 82, 4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#a6b4c6';
        ctx.font = '700 12px monospace';
        ctx.fillText(lbl, cx, 144);
    }

    // 右侧：车门闭锁与牵引状态 LED 矩阵
    ctx.fillStyle = '#181d25';
    ctx.fillRect(410, 20, 84, 152);
    const leds = ['#3ef084', '#3ef084', '#f4bc38', '#ee4638', '#4ab0ff', '#3ef084'];
    leds.forEach((col, i) => {
        const lx = 434 + (i % 2) * 36;
        const ly = 48 + Math.floor(i / 2) * 44;
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(lx, ly, 9.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.beginPath(); ctx.arc(lx - 2.5, ly - 2.5, 3, 0, Math.PI * 2); ctx.fill();
    });
    return toTexture(canvas);
}

/** 应急单向摆门暗红珐琅警标（EMERGENCY EXIT ONLY · ALARM WILL SOUND） */
export function createEmergencyGateSignTexture() {
    const { canvas, ctx } = makeCanvas(256, 160);
    ctx.fillStyle = '#8e2420';
    ctx.fillRect(0, 0, 256, 160);
    ctx.strokeStyle = '#e2ddd4';
    ctx.lineWidth = 5;
    ctx.strokeRect(8, 8, 240, 144);
    ctx.fillStyle = '#f2efe8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 26px "Helvetica Neue", sans-serif';
    ctx.fillText('EMERGENCY', 128, 46);
    ctx.fillText('EXIT ONLY', 128, 82);
    ctx.fillStyle = '#e2c878';
    ctx.font = '700 15px monospace';
    ctx.fillText('ALARM WILL SOUND', 128, 124);
    return toTexture(canvas);
}

/** 站台应急求助对讲箱不锈钢面板贴图 */
export function createHelpPointTexture() {
    const { canvas, ctx } = makeCanvas(192, 384);
    ctx.fillStyle = '#aeb5be';
    ctx.fillRect(0, 0, 192, 384);
    ctx.fillStyle = '#183f72';
    ctx.fillRect(10, 14, 172, 60);
    ctx.fillStyle = '#eef2f6';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 22px "Helvetica Neue", sans-serif';
    ctx.fillText('HELP POINT', 96, 44);
    ctx.fillStyle = '#252a32';
    for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 7; c++) {
            ctx.beginPath();
            ctx.arc(36 + c * 20, 108 + r * 16, 4, 0, Math.PI * 2);
            ctx.fill();
        }
    }
    ctx.fillStyle = '#a82824';
    ctx.beginPath(); ctx.arc(96, 234, 26, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f4f4f4';
    ctx.font = '800 13px sans-serif';
    ctx.fillText('SOS', 96, 236);
    ctx.fillStyle = '#247644';
    ctx.beginPath(); ctx.arc(96, 314, 22, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f4f4f4';
    ctx.fillText('INFO', 96, 316);
    return toTexture(canvas);
}

/** 经典站台双面圆吊钟表盘贴图 */
export function createStationClockTexture() {
    const { canvas, ctx } = makeCanvas(256, 256);
    ctx.fillStyle = '#ebe7dc';
    ctx.beginPath(); ctx.arc(128, 128, 120, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#181a20';
    ctx.lineWidth = 10;
    ctx.stroke();
    for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const major = i % 3 === 0;
        ctx.strokeStyle = '#181a20';
        ctx.lineWidth = major ? 7 : 4;
        ctx.beginPath();
        ctx.moveTo(128 + Math.cos(a) * (major ? 84 : 92), 128 + Math.sin(a) * (major ? 84 : 92));
        ctx.lineTo(128 + Math.cos(a) * 108, 128 + Math.sin(a) * 108);
        ctx.stroke();
    }
    ctx.strokeStyle = '#14161b';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(128, 128); ctx.lineTo(108, 72); ctx.stroke();
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(128, 128); ctx.lineTo(66, 164); ctx.stroke();
    ctx.strokeStyle = '#a82a24';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(128, 128); ctx.lineTo(192, 92); ctx.stroke();
    ctx.fillStyle = '#a82a24';
    ctx.beginPath(); ctx.arc(128, 128, 7, 0, Math.PI * 2); ctx.fill();
    return toTexture(canvas);
}

/** 轨旁闭塞信号机钢质编号牌贴图（14-S2） */
export function createSignalNumberPlateTexture(code = '14-S2') {
    const { canvas, ctx } = makeCanvas(192, 96);
    ctx.fillStyle = '#dedcd4';
    ctx.fillRect(0, 0, 192, 96);
    ctx.strokeStyle = '#1c1f24';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 184, 88);
    ctx.fillStyle = '#16181c';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 44px "Helvetica Neue", monospace';
    ctx.fillText(code, 96, 50);
    return toTexture(canvas);
}

/** 车头黄色圆形线路标贴图（实心暖黄圆底 + 黑粗体 Q！） */
export function createRouteBulletTexture(letter = 'Q', bg = '#dfb42c', fg = '#111114') {
    const { canvas, ctx } = makeCanvas(192, 192);
    ctx.fillStyle = '#0e1014';
    ctx.fillRect(0, 0, 192, 192);
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(96, 96, 86, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 120px "Helvetica Neue", sans-serif';
    ctx.fillText(letter, 96, 102);
    return toTexture(canvas);
}

/** 第三供电轨做旧喷涂高压标牌（克制暗黄黑旧铁牌，不抢画面！） */
export function createThirdRailWarnTexture() {
    const { canvas, ctx } = makeCanvas(384, 96);
    ctx.fillStyle = '#b49838';
    ctx.fillRect(0, 0, 384, 96);
    ctx.strokeStyle = '#1c1d20';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 376, 88);
    ctx.fillStyle = '#8c2420';
    ctx.fillRect(14, 14, 118, 68);
    ctx.fillStyle = '#ece8de';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 24px sans-serif';
    ctx.fillText('DANGER', 73, 49);
    ctx.fillStyle = '#1a1b1e';
    ctx.font = '800 26px monospace';
    ctx.fillText('600V THIRD RAIL', 256, 49);
    // 隧道油灰做旧罩层
    ctx.fillStyle = 'rgba(20,18,16,0.22)';
    ctx.fillRect(0, 0, 384, 96);
    return toTexture(canvas);
}

/** 真凹凸搪瓷地铁导向标牌贴图包（配套 map + bumpMap + roughnessMap：矢量瑞士箭头 + 浮雕丝印字 + 烤漆反光 + 四角安装铆钉！） */
export function createSubwayEnamelSignTextures(opts = {}) {
    return cachedSign(`subway_enamel:${JSON.stringify(opts)}`, () => _buildSubwayEnamelSignTextures(opts));
}

function _buildSubwayEnamelSignTextures(opts = {}) {
    const w = opts.width || 1024;
    const h = opts.height || 240;
    const { canvas: cA, ctx: gA } = makeCanvas(w, h);
    const { canvas: cB, ctx: gB } = makeCanvas(w, h);
    const { canvas: cR, ctx: gR } = makeCanvas(w, h);

    // 曜石黑釉面烤漆搪瓷底（深邃真黑 + 细腻釉面微光，丝印凸字清晰立体，忠实还原纽约 MTA 经典黑牌质感！）
    gA.fillStyle = '#080a0d';
    gA.fillRect(0, 0, w, h);
    gB.fillStyle = 'rgb(106,106,106)';
    gB.fillRect(0, 0, w, h);
    gR.fillStyle = 'rgb(118,118,118)';
    gR.fillRect(0, 0, w, h);

    // 极柔和顶部反射渐层（赋予真实烤漆金属牌微质感而不泛白）
    const sheen = gA.createLinearGradient(0, 0, 0, h);
    sheen.addColorStop(0, 'rgba(255,255,255,0.035)');
    sheen.addColorStop(0.35, 'rgba(255,255,255,0)');
    sheen.addColorStop(1, 'rgba(0,0,0,0.16)');
    gA.fillStyle = sheen;
    gA.fillRect(0, 0, w, h);

    // 外周细微冲压折边压筋（留足安全内边距，绝不裁切文字或箭头！）
    gA.strokeStyle = '#1f242c';
    gA.lineWidth = 4;
    gA.strokeRect(4, 4, w - 8, h - 8);
    gB.strokeStyle = 'rgb(196,196,196)';
    gB.lineWidth = 8;
    gB.strokeRect(5, 5, w - 10, h - 10);

    // 瑞士网格经典顶部细白横线
    gA.fillStyle = '#eceff4';
    gA.fillRect(46, 26, w - 92, 5);
    gB.fillStyle = 'rgb(220,220,220)';
    gB.fillRect(46, 26, w - 92, 5);

    const bullets = opts.bullets !== undefined ? opts.bullets : [
        { ch: 'N', bg: '#dfb424', fg: '#0e1014' },
        { ch: 'Q', bg: '#dfb424', fg: '#0e1014' },
        { ch: 'R', bg: '#dfb424', fg: '#0e1014' },
        { ch: 'W', bg: '#dfb424', fg: '#0e1014' },
    ];
    const bulletBlockW = bullets.length > 0 ? bullets.length * 70 + 62 : 46;

    // 左侧留足 64px 宽裕安全边距，彻底杜绝金属边框切掉瑞士箭头！
    let x = 64;
    if (opts.arrow) {
        drawSwissArrow(gA, x + 26, h * 0.58, 56, 'up', '#f2f5fa');
        drawSwissArrow(gB, x + 26, h * 0.58, 56, 'up', 'rgb(242,242,242)');
        drawSwissArrow(gR, x + 26, h * 0.58, 56, 'up', 'rgb(92,92,92)');
        x += 78;
    }
    if (opts.exitRed) {
        gA.fillStyle = '#b42b25';
        gA.fillRect(x, h * 0.30, 146, h * 0.54);
        gB.fillStyle = 'rgb(192,192,192)';
        gB.fillRect(x, h * 0.30, 146, h * 0.54);
        gA.fillStyle = '#f6f8fb';
        gA.font = '700 54px "Helvetica Neue", Arial, sans-serif';
        gA.textAlign = 'center'; gA.textBaseline = 'middle';
        gA.fillText('Exit', x + 73, h * 0.58);
        gB.fillStyle = 'rgb(248,248,248)';
        gB.font = '700 54px "Helvetica Neue", Arial, sans-serif';
        gB.textAlign = 'center'; gB.textBaseline = 'middle';
        gB.fillText('Exit', x + 73, h * 0.58);
        x += 174;
    }

    const maxTextW = Math.max(160, w - x - bulletBlockW - 20);
    const fSize = Math.round((opts.fontSize || 44) * 1.24);
    gA.textAlign = 'left'; gA.textBaseline = 'middle';
    gA.font = `700 ${fSize}px "Helvetica Neue", Arial, sans-serif`;
    gA.fillStyle = '#f2f5fa';
    gA.fillText(opts.text || '14TH STREET', x, opts.subText ? h * 0.48 : h * 0.58, maxTextW);

    gB.textAlign = 'left'; gB.textBaseline = 'middle';
    gB.font = `700 ${fSize}px "Helvetica Neue", Arial, sans-serif`;
    gB.fillStyle = 'rgb(244,244,244)';
    gB.fillText(opts.text || '14TH STREET', x, opts.subText ? h * 0.48 : h * 0.58, maxTextW);
    gR.textAlign = 'left'; gR.textBaseline = 'middle';
    gR.font = `700 ${fSize}px "Helvetica Neue", Arial, sans-serif`;
    gR.fillStyle = 'rgb(96,96,96)';
    gR.fillText(opts.text || '14TH STREET', x, opts.subText ? h * 0.48 : h * 0.58, maxTextW);

    if (opts.subText) {
        gA.fillStyle = '#b4bcc8';
        gA.font = '500 28px "Helvetica Neue", Arial, sans-serif';
        gA.fillText(opts.subText, x, h * 0.78, maxTextW);
        gB.fillStyle = 'rgb(198,198,198)';
        gB.font = '500 28px "Helvetica Neue", Arial, sans-serif';
        gB.fillText(opts.subText, x, h * 0.78, maxTextW);
    }

    let bx = w - 76 - (bullets.length - 1) * 70;
    for (const b of bullets) {
        gA.fillStyle = b.bg;
        gA.beginPath(); gA.arc(bx, h * 0.58, 28, 0, Math.PI * 2); gA.fill();
        gB.fillStyle = 'rgb(212,212,212)';
        gB.beginPath(); gB.arc(bx, h * 0.58, 28, 0, Math.PI * 2); gB.fill();

        gA.fillStyle = b.fg;
        gA.textAlign = 'center'; gA.textBaseline = 'middle';
        gA.font = '800 35px "Helvetica Neue", Arial, sans-serif';
        gA.fillText(b.ch, bx, h * 0.595);
        gB.fillStyle = 'rgb(248,248,248)';
        gB.textAlign = 'center'; gB.textBaseline = 'middle';
        gB.font = '800 35px "Helvetica Neue", Arial, sans-serif';
        gB.fillText(b.ch, bx, h * 0.595);
        bx += 70;
    }

    // 四角细微沉头安装螺钉
    for (const [rx, ry] of [[24, 24], [w - 24, 24], [24, h - 24], [w - 24, h - 24]]) {
        gA.fillStyle = '#4e5560';
        gA.beginPath(); gA.arc(rx, ry, 5, 0, Math.PI * 2); gA.fill();
        gB.fillStyle = 'rgb(248,248,248)';
        gB.beginPath(); gB.arc(rx, ry, 5, 0, Math.PI * 2); gB.fill();
    }

    return {
        map: toTexture(cA),
        bumpMap: toTexture(cB, { srgb: false }),
        roughnessMap: toTexture(cR, { srgb: false }),
    };
}

/** 应急单向摆门真凹凸红底珐琅警标（带冲压折边、四角铆钉与 bumpMap 浮雕！） */
export function createEmergencyGateSignTextures() {
    const w = 320;
    const h = 200;
    const { canvas: cA, ctx: gA } = makeCanvas(w, h);
    const { canvas: cB, ctx: gB } = makeCanvas(w, h);
    gA.fillStyle = '#84231f';
    gA.fillRect(0, 0, w, h);
    gB.fillStyle = 'rgb(116,116,116)';
    gB.fillRect(0, 0, w, h);
    gA.strokeStyle = '#dfd9cf';
    gA.lineWidth = 7;
    gA.strokeRect(10, 10, w - 20, h - 20);
    gB.strokeStyle = 'rgb(228,228,228)';
    gB.lineWidth = 8;
    gB.strokeRect(10, 10, w - 20, h - 20);

    const put = (t, y, font, fill) => {
        gA.textAlign = 'center'; gA.textBaseline = 'middle'; gA.font = font;
        gA.fillStyle = 'rgba(0,0,0,0.45)'; gA.fillText(t, w / 2, y + 2);
        gA.fillStyle = fill; gA.fillText(t, w / 2, y);
        gB.textAlign = 'center'; gB.textBaseline = 'middle'; gB.font = font;
        gB.fillStyle = 'rgb(245,245,245)'; gB.fillText(t, w / 2, y);
    };
    put('EMERGENCY', 58, '800 32px "Helvetica Neue", Arial, sans-serif', '#f2efe8');
    put('EXIT ONLY', 102, '800 32px "Helvetica Neue", Arial, sans-serif', '#f2efe8');
    put('ALARM WILL SOUND', 154, '700 18px monospace', '#dec476');

    for (const [rx, ry] of [[22, 22], [w - 22, 22], [22, h - 22], [w - 22, h - 22]]) {
        gA.fillStyle = '#a8aeb8'; gA.beginPath(); gA.arc(rx, ry, 5, 0, Math.PI * 2); gA.fill();
        gB.fillStyle = 'rgb(252,252,252)'; gB.beginPath(); gB.arc(rx, ry, 5, 0, Math.PI * 2); gB.fill();
    }
    return { map: toTexture(cA), bumpMap: toTexture(cB, { srgb: false }) };
}

/** ADA 站台凸点黄盲道真凹凸贴图包（3D 截顶圆台颗粒 bumpMap + roughnessMap！） */
export function createSubwayTactileTextures() {
    return cachedSign('subway_tactile', () => _buildSubwayTactileTextures());
}

function _buildSubwayTactileTextures() {
    const sz = 256;
    const { canvas: cA, ctx: gA } = makeCanvas(sz, sz);
    const { canvas: cB, ctx: gB } = makeCanvas(sz, sz);
    const { canvas: cR, ctx: gR } = makeCanvas(sz, sz);
    const rng = makeRng(3112);

    // 克制纪实安全黄盲道（复刻 frame_018 沉稳暖琥珀黄，告别刺眼柠檬黄塑料感！）
    gA.fillStyle = '#b49438';
    gA.fillRect(0, 0, sz, sz);
    gB.fillStyle = 'rgb(76,76,76)';
    gB.fillRect(0, 0, sz, sz);
    gR.fillStyle = 'rgb(168,168,168)';
    gR.fillRect(0, 0, sz, sz);

    // 拼接缝
    gA.strokeStyle = 'rgba(42,36,16,0.42)';
    gA.lineWidth = 4;
    gA.strokeRect(2, 2, sz - 4, sz - 4);
    gB.strokeStyle = 'rgb(20,20,20)';
    gB.lineWidth = 5;
    gB.strokeRect(2, 2, sz - 4, sz - 4);

    // 8×8 截顶圆台盲道凸粒（径向渐变 bumpMap 产生逼真 3D 半球光影！）
    for (let y = 16; y < sz; y += 32) {
        for (let x = 16; x < sz; x += 32) {
            const gDome = gB.createRadialGradient(x, y, 2, x, y, 10.5);
            gDome.addColorStop(0, 'rgb(248,248,248)');
            gDome.addColorStop(0.65, 'rgb(200,200,200)');
            gDome.addColorStop(1, 'rgb(76,76,76)');
            gB.fillStyle = gDome;
            gB.beginPath(); gB.arc(x, y, 10.5, 0, Math.PI * 2); gB.fill();

            gA.fillStyle = 'rgba(28,22,8,0.28)';
            gA.beginPath(); gA.arc(x + 1.5, y + 2, 9.5, 0, Math.PI * 2); gA.fill();
            gA.fillStyle = '#c4a442';
            gA.beginPath(); gA.arc(x, y, 9, 0, Math.PI * 2); gA.fill();
            gA.fillStyle = 'rgba(255,244,205,0.38)';
            gA.beginPath(); gA.arc(x - 2, y - 2, 4, 0, Math.PI * 2); gA.fill();
            gR.fillStyle = 'rgb(108,108,108)';
            gR.beginPath(); gR.arc(x, y, 8, 0, Math.PI * 2); gR.fill();
        }
    }
    // 踩踏磨损黑灰痕迹
    for (let i = 0; i < 180; i++) {
        gA.fillStyle = `rgba(26,24,20,${(0.04 + rng() * 0.08).toFixed(3)})`;
        gA.fillRect(rng() * sz, rng() * sz, 6 + rng() * 14, 3 + rng() * 8);
    }
    return {
        map: toTexture(cA, { repeat: [14, 1] }),
        bumpMap: toTexture(cB, { srgb: false, repeat: [14, 1] }),
        roughnessMap: toTexture(cR, { srgb: false, repeat: [14, 1] }),
    };
}

/** 冲孔钢板纹理（供站台穿孔钢质垃圾桶使用，真实蜂窝微孔 + bumpMap！） */
export function createPerforatedMetalTextures() {
    const sz = 256;
    const { canvas: cA, ctx: gA } = makeCanvas(sz, sz);
    const { canvas: cB, ctx: gB } = makeCanvas(sz, sz);
    gA.fillStyle = '#262a32';
    gA.fillRect(0, 0, sz, sz);
    gB.fillStyle = 'rgb(205,205,205)';
    gB.fillRect(0, 0, sz, sz);
    for (let row = 0; row < 20; row++) {
        const y = row * 12.8 + 6;
        const off = (row % 2) * 6.4;
        for (let col = 0; col < 20; col++) {
            const x = col * 12.8 + off + 4;
            gA.fillStyle = '#090a0d';
            gA.beginPath(); gA.arc(x, y, 3.2, 0, Math.PI * 2); gA.fill();
            gB.fillStyle = 'rgb(24,24,24)';
            gB.beginPath(); gB.arc(x, y, 3.5, 0, Math.PI * 2); gB.fill();
        }
    }
    return {
        map: toTexture(cA, { repeat: [3, 2] }),
        bumpMap: toTexture(cB, { srgb: false, repeat: [3, 2] }),
    };
}

/** 浮雕铸铜铭牌贴图包（真阴刻凹槽 bumpMap + 拉丝古铜金属光泽 + 四角铜铆钉！） */
export function createBrassPlaqueTextures(text = '14TH ST · UNION SQ') {
    const w = 640;
    const h = 112;
    const { canvas: cA, ctx: gA } = makeCanvas(w, h);
    const { canvas: cB, ctx: gB } = makeCanvas(w, h);
    const g = gA.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#785e2e');
    g.addColorStop(0.5, '#b08e48');
    g.addColorStop(1, '#685024');
    gA.fillStyle = g;
    gA.fillRect(0, 0, w, h);
    gB.fillStyle = 'rgb(170,170,170)';
    gB.fillRect(0, 0, w, h);

    gA.strokeStyle = '#3c2c10';
    gA.lineWidth = 6;
    gA.strokeRect(8, 8, w - 16, h - 16);
    gB.strokeStyle = 'rgb(245,245,245)';
    gB.lineWidth = 8;
    gB.strokeRect(6, 6, w - 12, h - 12);

    gA.font = '700 32px Georgia, serif';
    gA.textAlign = 'center'; gA.textBaseline = 'middle';
    gA.fillStyle = 'rgba(255,236,180,0.42)'; gA.fillText(text, w / 2, h / 2 + 2);
    gA.fillStyle = '#241806'; gA.fillText(text, w / 2, h / 2);
    gB.font = '700 32px Georgia, serif';
    gB.textAlign = 'center'; gB.textBaseline = 'middle';
    gB.fillStyle = 'rgb(42,42,42)'; gB.fillText(text, w / 2, h / 2);

    for (const [rx, ry] of [[24, 24], [w - 24, 24], [24, h - 24], [w - 24, h - 24]]) {
        gA.fillStyle = '#c8a65a'; gA.beginPath(); gA.arc(rx, ry, 6, 0, Math.PI * 2); gA.fill();
        gB.fillStyle = 'rgb(252,252,252)'; gB.beginPath(); gB.arc(rx, ry, 6, 0, Math.PI * 2); gB.fill();
    }
    return { map: toTexture(cA), bumpMap: toTexture(cB, { srgb: false }) };
}

export function createBrassPlaqueTexture(text = 'ARIA · SUBWAY CUTAWAY 1:24') {
    const { canvas, ctx } = makeCanvas(512, 96);
    const g = ctx.createLinearGradient(0, 0, 512, 96);
    g.addColorStop(0, '#967638');
    g.addColorStop(0.5, '#c7a456');
    g.addColorStop(1, '#84652c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 96);
    ctx.strokeStyle = '#4e3a16';
    ctx.lineWidth = 5;
    ctx.strokeRect(6, 6, 500, 84);
    ctx.fillStyle = '#2c1f0a';
    ctx.font = '700 28px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 256, 49);
    return toTexture(canvas);
}

/* ==================== 原有高清招牌/活体联动贴图函数（保持兼容并精修） ==================== */

export function createGreenhouseSignTexture(title = 'しずく花店') {
    const { canvas, ctx } = makeCanvas(1024, 288);
    const rng = makeRng(4519);
    // 1. 手工胡桃木多板拼接底纹（自然深浅木纹 + 拼板细缝 + 暖漆光泽）
    const gr = ctx.createLinearGradient(0, 0, 0, 288);
    gr.addColorStop(0, '#6e4326');
    gr.addColorStop(0.45, '#5b341b');
    gr.addColorStop(1, '#442512');
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, 1024, 288);

    // 3 条实木拼板接缝与波浪年轮木纹
    for (let y = 96; y < 288; y += 96) {
        ctx.fillStyle = 'rgba(22,10,4,0.42)';
        ctx.fillRect(0, y, 1024, 3);
        ctx.fillStyle = 'rgba(255,220,175,0.08)';
        ctx.fillRect(0, y + 3, 1024, 2);
    }
    for (let i = 0; i < 42; i++) {
        const wy = rng() * 288;
        ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,216,170,0.06)' : 'rgba(26,12,4,0.14)';
        ctx.lineWidth = 1.6 + rng() * 2.0;
        ctx.beginPath();
        ctx.moveTo(0, wy);
        for (let x = 0; x <= 1024; x += 64) {
            ctx.lineTo(x, wy + Math.sin(x * 0.008 + i) * 4);
        }
        ctx.stroke();
    }

    // 2. 典雅双线描金内框与四角菱形花饰
    ctx.strokeStyle = 'rgba(222,190,138,0.82)';
    ctx.lineWidth = 5;
    ctx.strokeRect(20, 20, 984, 248);
    ctx.strokeStyle = 'rgba(222,190,138,0.38)';
    ctx.lineWidth = 2;
    ctx.strokeRect(30, 30, 964, 228);
    for (const [cx, cy] of [[42, 42], [982, 42], [42, 246], [982, 246]]) {
        ctx.fillStyle = '#dec08a';
        ctx.beginPath();
        ctx.moveTo(cx, cy - 8); ctx.lineTo(cx + 8, cy); ctx.lineTo(cx, cy + 8); ctx.lineTo(cx - 8, cy);
        ctx.closePath();
        ctx.fill();
    }

    // 3. 精致水滴「しずく」园艺徽标（尖顶水滴 + 内部嫩叶轮廓 + 柔和反光，告别生硬蓝圆点！）
    ctx.save();
    ctx.translate(148, 144);
    ctx.fillStyle = '#6daed6';
    ctx.beginPath();
    ctx.moveTo(0, -60);
    ctx.bezierCurveTo(38, -14, 52, 18, 42, 44);
    ctx.bezierCurveTo(32, 66, -32, 66, -42, 44);
    ctx.bezierCurveTo(-52, 18, -38, -14, 0, -60);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#eaf6ff';
    ctx.lineWidth = 3.5;
    ctx.stroke();
    // 水滴内细叶芽与弧形水光
    ctx.fillStyle = '#92d4a6';
    ctx.beginPath();
    ctx.moveTo(0, 38);
    ctx.quadraticCurveTo(22, 18, 12, -4);
    ctx.quadraticCurveTo(-8, 6, 0, 38);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.82)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(-12, 8, 22, Math.PI * 1.05, Math.PI * 1.48);
    ctx.stroke();
    ctx.restore();

    // 4. 主店名暖象牙雕刻体 + 下方细楷副标
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(24,10,4,0.48)';
    ctx.font = '700 104px "Noto Serif SC", "Yu Mincho", Georgia, serif';
    ctx.fillText(title, 562, 124);
    ctx.fillStyle = '#fbf3e4';
    ctx.fillText(title, 558, 120);

    ctx.fillStyle = 'rgba(232,208,166,0.88)';
    ctx.font = '600 24px Georgia, serif';
    ctx.fillText('—  FLOWER  &  BOTANICAL  STUDIO  —', 558, 212);
    return toTexture(canvas);
}

export function createVerticalSignTexture(opts = {}) {
    const w = opts.pixel ? 96 : 256;
    const h = opts.pixel ? 320 : 768;
    const { canvas, ctx } = makeCanvas(w, h);
    // 1. 内透奶白亚克力灯箱底面（中心柔和荧光管微亮、四边铝框压槽轻微内阴影，一眼看出真实电饰灯箱！）
    if (opts.pixel) {
        ctx.fillStyle = opts.bg || '#f4efe3';
        ctx.fillRect(0, 0, w, h);
    } else {
        const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.1, w * 0.5, h * 0.5, h * 0.58);
        bgGrad.addColorStop(0, '#fffcf2');
        bgGrad.addColorStop(0.68, opts.bg || '#f3ede0');
        bgGrad.addColorStop(1, '#ddd4c2');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, w, h);

        // 内框压槽柔影
        ctx.strokeStyle = 'rgba(28,40,34,0.22)';
        ctx.lineWidth = 14;
        ctx.strokeRect(7, 7, w - 14, h - 14);
    }

    ctx.strokeStyle = opts.border || '#2e4d3b';
    ctx.lineWidth = opts.pixel ? 4 : 8;
    ctx.strokeRect(14, 14, w - 28, h - 28);
    if (!opts.pixel) {
        ctx.strokeStyle = 'rgba(46,77,59,0.34)';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(24, 24, w - 48, h - 48);
    }
    if (opts.headerBg) {
        if (opts.pixel) {
            ctx.fillStyle = opts.headerBg;
            ctx.fillRect(8, 8, w - 16, Math.round(h * 0.22));
        } else {
            // 顶部圆形园艺印章徽标（双环白金边 + 森绿底「花」）
            ctx.fillStyle = opts.headerBg;
            ctx.beginPath();
            ctx.arc(w / 2, h * 0.148, w * 0.30, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#faf5e8';
            ctx.lineWidth = 4;
            ctx.stroke();
            ctx.strokeStyle = opts.headerBg;
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(w / 2, h * 0.148, w * 0.34, 0, Math.PI * 2);
            ctx.stroke();
        }
    }
    const chars = Array.from(opts.text || '花しずく');
    const startY = opts.headerBg ? h * 0.28 : h * 0.14;
    const usable = h - startY - h * 0.11;
    const step = usable / Math.max(1, chars.length);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (opts.badgeText) {
        ctx.fillStyle = '#fbf8f0';
        ctx.font = `800 ${Math.round(w * 0.35)}px "Noto Serif SC", "Yu Mincho", serif`;
        ctx.fillText(opts.badgeText, w / 2, opts.pixel ? h * 0.12 : h * 0.152);
    }
    ctx.fillStyle = opts.fg || '#1f3328';
    ctx.font = `800 ${Math.round(Math.min(w * 0.50, step * 0.72))}px "Noto Serif SC", "Yu Mincho", serif`;
    chars.forEach((ch, i) => {
        ctx.fillText(ch, w / 2, startY + step * (i + 0.5));
    });
    if (!opts.pixel) {
        ctx.fillStyle = 'rgba(46,77,59,0.72)';
        ctx.font = '700 20px Georgia, serif';
        ctx.fillText('FLORIST', w / 2, h * 0.935);
    }
    return toTexture(canvas, { pixel: opts.pixel });
}

export function drawChalkboardCanvas(canvas, title = 'しずく花店', artist = 'OPEN 10:00-19:00') {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#202b27';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    for (let i = 0; i < 8; i++) ctx.fillRect(24, 34 + i * 54, w - 48, 22);
    ctx.strokeStyle = 'rgba(238,244,234,0.48)';
    ctx.lineWidth = 4;
    ctx.strokeRect(18, 18, w - 36, h - 36);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#a8ddb5';
    ctx.font = '700 28px "Noto Sans SC", sans-serif';
    ctx.fillText('♪ NOW PLAYING', w / 2, 72);
    ctx.strokeStyle = '#f2d388';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(68, 98); ctx.lineTo(w - 68, 98); ctx.stroke();
    const safeTitle = String(title || 'しずく花店').trim().slice(0, 18);
    const safeArtist = String(artist || 'Shizuku Florist').trim().slice(0, 22);
    ctx.fillStyle = '#f6f5ee';
    ctx.font = `700 ${safeTitle.length > 10 ? 34 : 44}px "Noto Serif SC", "PingFang SC", serif`;
    ctx.fillText(safeTitle, w / 2, 182, w - 64);
    ctx.fillStyle = '#e7c98e';
    ctx.font = '500 28px "Noto Sans SC", sans-serif';
    ctx.fillText(safeArtist, w / 2, 248, w - 72);
    ctx.strokeStyle = '#92c99b';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(w / 2, 410); ctx.lineTo(w / 2, 330); ctx.stroke();
    ctx.fillStyle = '#f4b6c2';
    for (let a = 0; a < 5; a++) {
        const ang = (a / 5) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(w / 2 + Math.cos(ang) * 18, 318 + Math.sin(ang) * 18, 11, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.fillStyle = '#f5dc78';
    ctx.beginPath(); ctx.arc(w / 2, 318, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(235,240,234,0.72)';
    ctx.font = '600 22px "Noto Sans SC", sans-serif';
    ctx.fillText('本日の花束 · Welcome', w / 2, 458);
}

export function createChalkboardTexture(title, artist) {
    const { canvas } = makeCanvas(384, 512);
    drawChalkboardCanvas(canvas, title, artist);
    return toTexture(canvas);
}

export function createBulletinBoardTexture() {
    const { canvas, ctx } = makeCanvas(512, 384);
    ctx.fillStyle = '#c7aa82';
    ctx.fillRect(0, 0, 512, 384);
    const posters = [
        { x: 22, y: 24, w: 140, h: 168, bg: '#f8f5ec', head: '#d9534f', t1: '町内会', t2: '花まつり' },
        { x: 184, y: 20, w: 146, h: 184, bg: '#eef6f8', head: '#3d85a8', t1: '音楽会', t2: '日曜 14:00' },
        { x: 350, y: 28, w: 138, h: 156, bg: '#fdf7e3', head: '#5c9b64', t1: '園芸教室', t2: '参加者募集' },
        { x: 34, y: 212, w: 196, h: 144, bg: '#ffffff', head: '#505664', t1: 'お知らせ', t2: 'ゴミ分別' },
        { x: 256, y: 220, w: 224, h: 138, bg: '#fff3f0', head: '#c45b42', t1: '防犯案内', t2: '交通安全' },
    ];
    for (const p of posters) {
        ctx.fillStyle = 'rgba(0,0,0,0.16)';
        ctx.fillRect(p.x + 4, p.y + 4, p.w, p.h);
        ctx.fillStyle = p.bg;
        ctx.fillRect(p.x, p.y, p.w, p.h);
        ctx.fillStyle = p.head;
        ctx.fillRect(p.x, p.y, p.w, 30);
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 18px "Noto Sans SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(p.t1, p.x + p.w / 2, p.y + 21);
        ctx.fillStyle = '#2d3138';
        ctx.font = '600 16px "Noto Sans SC", sans-serif';
        ctx.fillText(p.t2, p.x + p.w / 2, p.y + 68);
        ctx.fillStyle = 'rgba(60,65,75,0.28)';
        for (let l = 0; l < 4; l++) ctx.fillRect(p.x + 14, p.y + 88 + l * 14, p.w - 28, 6);
        ctx.fillStyle = '#d9483b';
        ctx.beginPath(); ctx.arc(p.x + p.w / 2, p.y + 8, 5, 0, Math.PI * 2); ctx.fill();
    }
    return toTexture(canvas);
}

export function createVendingFrontTexture(opts = {}) {
    const w = opts.pixel ? 256 : 512;
    const h = opts.pixel ? 384 : 768;
    const { canvas, ctx } = makeCanvas(w, h);
    const s = w / 512;
    ctx.fillStyle = opts.bodyColor || '#f2f3f5';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = opts.accentColor || '#d63434';
    ctx.fillRect(0, 0, w, Math.round(78 * s));
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.round(42 * s)}px "Noto Sans SC", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(opts.banner || '110円 DRINKS', w / 2, Math.round(52 * s));

    const winX = Math.round(32 * s);
    const winY = Math.round(98 * s);
    const winW = w - winX * 2;
    const winH = Math.round(340 * s);
    ctx.fillStyle = opts.lit ? '#fffcf2' : '#eceff4';
    ctx.fillRect(winX, winY, winW, winH);
    ctx.strokeStyle = '#333a44';
    ctx.lineWidth = Math.max(2, Math.round(5 * s));
    ctx.strokeRect(winX, winY, winW, winH);

    const canColors = ['#e04338', '#3588d8', '#48a856', '#f2b830', '#e87836', '#7456b8', '#2eb4b0', '#f4f0e4'];
    const rowH = winH / 3;
    for (let r = 0; r < 3; r++) {
        const ry = winY + r * rowH;
        ctx.fillStyle = '#d3d9e2';
        ctx.fillRect(winX + 4, ry + rowH - Math.round(28 * s), winW - 8, Math.round(24 * s));
        for (let c = 0; c < 7; c++) {
            const cx = winX + Math.round((20 + c * 62) * s);
            const cw = Math.round(40 * s);
            const ch = Math.round((r === 0 ? 64 : 58) * s);
            const cy = ry + rowH - Math.round(30 * s) - ch;
            ctx.fillStyle = canColors[(r * 5 + c) % canColors.length];
            ctx.fillRect(cx, cy, cw, ch);
            ctx.fillStyle = 'rgba(255,255,255,0.45)';
            ctx.fillRect(cx + Math.round(6 * s), cy + Math.round(8 * s), Math.round(8 * s), ch - Math.round(16 * s));
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(cx + 2, cy + Math.round(ch * 0.42), cw - 4, Math.round(12 * s));
            ctx.fillStyle = (r === 2 && c >= 4) ? '#d93d34' : '#2678d0';
            ctx.fillRect(cx + Math.round(4 * s), ry + rowH - Math.round(20 * s), cw - Math.round(8 * s), Math.round(12 * s));
        }
    }
    const midY = Math.round(466 * s);
    ctx.fillStyle = opts.accentColor || '#d63434';
    ctx.fillRect(winX, midY, Math.round(220 * s), Math.round(86 * s));
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.round(28 * s)}px "Noto Sans SC", sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText('COLD / HOT', winX + Math.round(18 * s), midY + Math.round(52 * s));
    ctx.fillStyle = '#252a32';
    ctx.fillRect(Math.round(310 * s), midY + Math.round(10 * s), Math.round(160 * s), Math.round(70 * s));
    ctx.fillStyle = '#ff5436';
    ctx.font = `700 ${Math.round(26 * s)}px monospace`;
    ctx.fillText('110', Math.round(330 * s), midY + Math.round(46 * s));
    const botY = Math.round(585 * s);
    ctx.fillStyle = '#1b1e24';
    ctx.fillRect(winX, botY, winW, Math.round(126 * s));
    ctx.strokeStyle = '#6c7482';
    ctx.lineWidth = Math.max(2, Math.round(4 * s));
    ctx.strokeRect(winX + 4, botY + 4, winW - 8, Math.round(118 * s));
    return toTexture(canvas, { pixel: opts.pixel });
}

export function drawBusStopSignCanvas(canvas, stationName = '旧道入口', accentHex = '#234f36') {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const rng = makeRng(4478);
    ctx.clearRect(0, 0, w, h);

    // 复刻 frame_013/014 真实日式乡村巴士圆牌（米白旧搪瓷底 + 深翠绿中带 + 顶部「バス」+ 底部「のりば」+ 做旧雨痕！）
    ctx.fillStyle = '#dcd7c8';
    ctx.beginPath(); ctx.arc(w / 2, h / 2, w * 0.465, 0, Math.PI * 2); ctx.fill();

    ctx.save();
    ctx.beginPath(); ctx.arc(w / 2, h / 2, w * 0.445, 0, Math.PI * 2); ctx.clip();

    const bandCol = accentHex || '#234f36';
    ctx.fillStyle = bandCol;
    ctx.fillRect(0, h * 0.35, w, h * 0.30);

    // 顶部微暗锈蚀过渡
    const topShade = ctx.createLinearGradient(0, 0, 0, h * 0.25);
    topShade.addColorStop(0, 'rgba(34,30,22,0.28)');
    topShade.addColorStop(1, 'rgba(34,30,22,0)');
    ctx.fillStyle = topShade;
    ctx.fillRect(0, 0, w, h * 0.25);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#1b241f';
    ctx.font = '900 58px "Noto Sans SC", "Yu Gothic", sans-serif';
    ctx.fillText('バス', w / 2, h * 0.22);

    const safeName = String(stationName || '旧道入口').trim().slice(0, 10);
    ctx.fillStyle = '#f2eee2';
    ctx.font = `800 ${safeName.length > 6 ? 34 : 44}px "Noto Serif SC", serif`;
    ctx.fillText(safeName, w / 2, h * 0.505, w * 0.78);

    ctx.fillStyle = '#1c2620';
    ctx.font = '900 50px "Noto Sans SC", "Yu Gothic", sans-serif';
    ctx.fillText('のりば', w / 2, h * 0.78);

    // 细微锈点与雨滴流挂
    for (let i = 0; i < 120; i++) {
        ctx.fillStyle = 'rgba(54,36,20,0.14)';
        ctx.fillRect(rng() * w, rng() * h, 2 + rng() * 5, 2 + rng() * 4);
    }
    ctx.restore();

    ctx.strokeStyle = '#24342b';
    ctx.lineWidth = 14;
    ctx.beginPath(); ctx.arc(w / 2, h / 2, w * 0.455, 0, Math.PI * 2); ctx.stroke();
}

export function createBusStopSignTexture(stationName, accentHex) {
    const { canvas } = makeCanvas(384, 384);
    drawBusStopSignCanvas(canvas, stationName, accentHex);
    return toTexture(canvas);
}

export function drawSubwaySignCanvas(canvas, opts = {}) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#0e1014';
    ctx.fillRect(0, 0, w, h);
    // 顶部瑞士网格经典白细线（Vignelli MTA 风格！）
    ctx.fillStyle = '#f2f4f8';
    ctx.fillRect(22, 20, w - 44, 5);
    if (opts.isLed) {
        ctx.fillStyle = '#07090d';
        ctx.fillRect(20, 36, w - 40, h - 54);
        ctx.strokeStyle = '#2d3442';
        ctx.lineWidth = 3;
        ctx.strokeRect(20, 36, w - 40, h - 54);
        const nowTitle = String(opts.title || 'MIDNIGHT EXPRESS').trim().slice(0, 22);
        const nextTitle = String(opts.nextTitle || 'ARIA CENTRAL').trim().slice(0, 22);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        // 第一行：当前列车/曲目（黄圈标 + 琥珀 LED 点阵字 + 右侧 0 min 到站）
        ctx.fillStyle = '#f2c12e';
        ctx.beginPath(); ctx.arc(54, 82, 18, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#111111';
        ctx.textAlign = 'center';
        ctx.font = '900 22px sans-serif';
        ctx.fillText('Q', 54, 83);
        ctx.textAlign = 'left';
        ctx.fillStyle = '#5ee887';
        ctx.font = '800 22px monospace';
        ctx.fillText('NOW', 84, 82);
        ctx.fillStyle = '#ffcf5c';
        ctx.font = '800 34px "Noto Sans SC", monospace';
        ctx.fillText(nowTitle, 146, 83, w - 270);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#5ee887';
        ctx.font = '800 26px monospace';
        ctx.fillText('0 min', w - 34, 83);

        // 水平暗隔线
        ctx.fillStyle = '#1c222c';
        ctx.fillRect(32, 114, w - 64, 2);

        // 第二行：下一首（绿圈标 + 蓝白字 + 3 min）
        ctx.fillStyle = '#28964e';
        ctx.beginPath(); ctx.arc(54, 144, 16, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.font = '900 20px sans-serif';
        ctx.fillText('4', 54, 145);
        ctx.textAlign = 'left';
        ctx.fillStyle = '#7bb8f0';
        ctx.font = '700 20px monospace';
        ctx.fillText('NEXT', 84, 144);
        ctx.fillStyle = '#d4e2f2';
        ctx.font = '600 28px "Noto Sans SC", monospace';
        ctx.fillText(nextTitle, 146, 145, w - 270);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#8fa4bc';
        ctx.font = '700 24px monospace';
        ctx.fillText('3 min', w - 34, 145);

        // LED 点阵微扫描纹
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        for (let y = 38; y < h - 18; y += 5) ctx.fillRect(22, y, w - 44, 1);
        return;
    }

    const bullets = opts.bullets !== undefined ? opts.bullets : [
        { ch: 'N', bg: '#f2c12e', fg: '#111111' },
        { ch: 'Q', bg: '#f2c12e', fg: '#111111' },
        { ch: 'R', bg: '#f2c12e', fg: '#111111' },
        { ch: 'W', bg: '#f2c12e', fg: '#111111' },
    ];
    const bulletBlockW = bullets.length > 0 ? bullets.length * 56 + 34 : 24;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    let x = 34;
    if (opts.arrow) {
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 58px "Helvetica Neue", sans-serif';
        ctx.fillText(opts.arrow, x, h * 0.57);
        x += 64;
    }
    if (opts.exitRed) {
        ctx.fillStyle = '#c8342d';
        ctx.fillRect(x, h * 0.30, 126, h * 0.50);
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 44px "Helvetica Neue", "Noto Sans SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Exit', x + 63, h * 0.56);
        ctx.textAlign = 'left';
        x += 148;
    }
    const maxTextW = Math.max(120, w - x - bulletBlockW - 16);
    ctx.fillStyle = '#f5f7fa';
    ctx.font = `800 ${opts.fontSize || 46}px "Helvetica Neue", "Noto Sans SC", sans-serif`;
    ctx.fillText(opts.text || '14TH STREET', x, opts.subText ? h * 0.48 : h * 0.57, maxTextW);
    if (opts.subText) {
        ctx.fillStyle = '#a8b2c0';
        ctx.font = '600 24px "Helvetica Neue", sans-serif';
        ctx.fillText(opts.subText, x, h * 0.78, maxTextW);
    }

    let bx = w - 44 - (bullets.length - 1) * 56;
    for (const b of bullets) {
        ctx.fillStyle = b.bg;
        ctx.beginPath(); ctx.arc(bx, h * 0.57, 23, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = b.fg;
        ctx.textAlign = 'center';
        ctx.font = '900 29px "Helvetica Neue", sans-serif';
        ctx.fillText(b.ch, bx, h * 0.59);
        bx += 56;
    }
}

export function createSubwaySignTexture(opts = {}) {
    const { canvas } = makeCanvas(opts.width || 768, opts.height || 192);
    drawSubwaySignCanvas(canvas, opts);
    return toTexture(canvas);
}

export function drawShopFasciaCanvas(canvas, shopName = '山田酒店', subText = 'EST. 1953') {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#f5f0e5';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#8b2424';
    ctx.lineWidth = 6;
    ctx.strokeRect(5, 5, w - 10, h - 10);
    ctx.fillStyle = '#b92e2e';
    ctx.beginPath(); ctx.arc(46, h / 2, 24, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f8f2e6';
    ctx.font = '900 24px "Noto Serif SC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('山', 46, h / 2 + 1);
    ctx.fillStyle = '#6f1d1d';
    ctx.font = '900 44px "Noto Sans SC", "Yu Gothic", sans-serif';
    ctx.fillText(shopName, w * 0.50, h * 0.44, w - 150);
    ctx.fillStyle = '#314266';
    ctx.fillRect(w - 66, 18, 52, 74);
    ctx.fillStyle = '#f8f6ee';
    ctx.font = '800 13px monospace';
    ctx.fillText('EST', w - 40, 42);
    ctx.fillText('1953', w - 40, 68);
    ctx.fillStyle = '#384152';
    ctx.font = '700 15px monospace';
    ctx.fillText(String(subText || '').slice(0, 22), w * 0.50, h * 0.82, w - 140);
}

export function createShopFasciaTexture(shopName, subText) {
    const { canvas } = makeCanvas(384, 112);
    drawShopFasciaCanvas(canvas, shopName, subText);
    return toTexture(canvas, { pixel: true });
}

export function createAwningTexture(mainText = '酒・たばこ') {
    return cachedSign(`corner_awning_top_v3:${mainText}`, () => {
        const { canvas, ctx } = makeCanvas(384, 160);
        // 丝绒复古深酒红帆布底色（压住强日照不泛亮粉，带真实帆布压缝明暗与精致白缝边！）
        const gr = ctx.createLinearGradient(0, 0, 0, 160);
        gr.addColorStop(0, '#781418');
        gr.addColorStop(0.50, '#921e22');
        gr.addColorStop(1, '#7a161a');
        ctx.fillStyle = gr;
        ctx.fillRect(0, 0, 384, 160);
        // 纵向帆布拼幅高光与凹缝阴影
        for (let x = 0; x < 384; x += 32) {
            ctx.fillStyle = 'rgba(255,238,224,0.08)';
            ctx.fillRect(x + 2, 0, 10, 160);
            ctx.fillStyle = 'rgba(24,4,8,0.22)';
            ctx.fillRect(x, 0, 2, 160);
        }
        // 上下精致双道米白缝线滚边
        ctx.fillStyle = '#f2e6d0';
        ctx.fillRect(0, 6, 384, 3);
        ctx.fillRect(0, 148, 384, 5);
        ctx.fillStyle = '#fbf4e4';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '900 54px "Noto Serif SC", serif';
        ctx.fillText(mainText, 192, 82);
        return toTexture(canvas, { pixel: true });
    });
}

export function createShutterTexture() {
    return cachedSign('corner_shutter_v3', () => {
        const { canvas, ctx } = makeCanvas(320, 384);
        ctx.fillStyle = '#b8b4c4';
        ctx.fillRect(0, 0, 320, 384);
        for (let y = 0; y < 384; y += 12) {
            ctx.fillStyle = 'rgba(46,40,68,0.42)';
            ctx.fillRect(0, y, 320, 3);
            ctx.fillStyle = 'rgba(255,252,248,0.34)';
            ctx.fillRect(0, y + 3, 320, 2);
        }
        // 顶部柔和雨棚投下深薰衣草暗带（强化卷帘门内凹纵深感！）
        const topSh = ctx.createLinearGradient(0, 0, 0, 82);
        topSh.addColorStop(0, 'rgba(42,34,68,0.44)');
        topSh.addColorStop(1, 'rgba(42,34,68,0)');
        ctx.fillStyle = topSh;
        ctx.fillRect(0, 0, 320, 82);

        ctx.fillStyle = '#f2eef4';
        ctx.fillRect(20, 28, 280, 66);
        ctx.strokeStyle = '#242038';
        ctx.lineWidth = 4;
        ctx.strokeRect(20, 28, 280, 66);
        ctx.fillStyle = '#b42628';
        ctx.beginPath(); ctx.arc(52, 61, 19, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff8ec';
        ctx.font = '900 18px "Noto Serif SC", serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('山', 52, 62);

        ctx.fillStyle = '#242a40';
        ctx.font = '900 34px "Noto Sans SC", sans-serif';
        ctx.fillText('山田酒店', 180, 62);
        ctx.textAlign = 'left';
        ctx.fillStyle = '#282e44';
        ctx.font = '900 28px "Noto Sans SC", sans-serif';
        ctx.fillText('営業時間', 28, 138);
        ctx.font = '800 21px monospace';
        ctx.fillText('AM 9:00 - PM 9:00', 28, 174);
        ctx.font = '900 32px "Noto Sans SC", sans-serif';
        ctx.fillText('定休日', 28, 228);
        ctx.fillStyle = '#bc2826';
        ctx.fillText('日曜', 142, 228);
        ctx.strokeStyle = '#bc2826';
        ctx.lineWidth = 4;
        ctx.strokeRect(28, 260, 158, 38);
        ctx.font = '900 23px "Noto Sans SC", sans-serif';
        ctx.fillText('駐車禁止', 54, 280);
        // 卷帘门底边深色金属横锁梁与拉手槽
        ctx.fillStyle = '#5c5a6c';
        ctx.fillRect(0, 364, 320, 20);
        ctx.fillStyle = '#262434';
        ctx.fillRect(124, 344, 72, 12);
        return toTexture(canvas, { pixel: true });
    });
}

export function drawOpenPlaqueCanvas(canvas, isPlaying = true) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = isPlaying ? '#e6c58a' : '#cfd4dc';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = isPlaying ? '#70441f' : '#4a5466';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    const chars = isPlaying ? ['営', '業', '中'] : ['休', '業', '中'];
    ctx.fillStyle = isPlaying ? '#962620' : '#354054';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 44px "Noto Serif SC", serif';
    chars.forEach((ch, idx) => ctx.fillText(ch, w / 2, 54 + idx * 64));
}

export function createOpenPlaqueTexture(isPlaying = true) {
    const { canvas } = makeCanvas(96, 240);
    drawOpenPlaqueCanvas(canvas, isPlaying);
    return toTexture(canvas, { pixel: true });
}

export function createGachaponTexture(accent = '#e86842', price = '200円') {
    const { canvas, ctx } = makeCanvas(128, 192);
    ctx.fillStyle = '#f4f2ec';
    ctx.fillRect(0, 0, 128, 192);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, 128, 28);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 16px "Noto Sans SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(price, 64, 20);
    ctx.fillStyle = '#dde7ef';
    ctx.fillRect(10, 34, 108, 86);
    const cols = ['#ef5b5b', '#f5c542', '#4ca6e8', '#68c272', '#d278d8'];
    for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 4; c++) {
            ctx.fillStyle = cols[(r * 3 + c) % cols.length];
            ctx.beginPath();
            ctx.arc(26 + c * 25, 50 + r * 25, 11, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(255,255,255,0.68)';
            ctx.beginPath();
            ctx.arc(23 + c * 25, 47 + r * 25, 3.5, 0, Math.PI * 2);
            ctx.fill();
        }
    }
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(64, 146, 16, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillRect(50, 143, 28, 6);
    ctx.fillStyle = '#252930';
    ctx.fillRect(42, 168, 44, 18);
    return toTexture(canvas, { pixel: true });
}

export function createTrafficSignTexture(kind = 'speed30') {
    const { canvas, ctx } = makeCanvas(512, 512);
    ctx.clearRect(0, 0, 512, 512);
    if (kind === 'speed30') {
        // 标准日本道路规制标识「最高速度 30」（白边 + 朱红环 + 蓝黑高对比道路专用粗体 + 柔和反光金属微光！）
        ctx.fillStyle = '#eceef2';
        ctx.beginPath(); ctx.arc(256, 256, 246, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#9aa0a8';
        ctx.lineWidth = 6;
        ctx.stroke();

        ctx.fillStyle = '#c82b27';
        ctx.beginPath(); ctx.arc(256, 256, 232, 0, Math.PI * 2); ctx.fill();

        ctx.fillStyle = '#f5f7fa';
        ctx.beginPath(); ctx.arc(256, 256, 174, 0, Math.PI * 2); ctx.fill();

        ctx.save();
        ctx.translate(256, 266);
        ctx.scale(0.92, 1.08);
        ctx.fillStyle = '#143366';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '900 206px "Arial Narrow", "Helvetica Neue", sans-serif';
        ctx.fillText('30', 0, 0);
        ctx.restore();

        // 柔和反光膜斜向光泽
        const sheen = ctx.createLinearGradient(80, 60, 420, 420);
        sheen.addColorStop(0, 'rgba(255,255,255,0.22)');
        sheen.addColorStop(0.45, 'rgba(255,255,255,0)');
        sheen.addColorStop(1, 'rgba(20,30,45,0.10)');
        ctx.save();
        ctx.beginPath(); ctx.arc(256, 256, 242, 0, Math.PI * 2); ctx.clip();
        ctx.fillStyle = sheen;
        ctx.fillRect(0, 0, 512, 512);
        ctx.restore();
    } else if (kind === 'warning') {
        ctx.save();
        ctx.translate(256, 256);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = '#e8b024';
        ctx.fillRect(-168, -168, 336, 336);
        ctx.strokeStyle = '#1b1d22';
        ctx.lineWidth = 22;
        ctx.strokeRect(-152, -152, 304, 304);
        ctx.restore();
        ctx.fillStyle = '#1b1d22';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '900 192px sans-serif';
        ctx.fillText('!', 256, 268);
    } else {
        ctx.fillStyle = '#255da8';
        ctx.fillRect(32, 16, 448, 480);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 14;
        ctx.strokeRect(48, 32, 416, 448);
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.font = '800 88px "Noto Sans SC", sans-serif';
        ['押', 'ボ', 'タ', 'ン'].forEach((c, i) => ctx.fillText(c, 256, 124 + i * 100));
    }
    return toTexture(canvas);
}

/** 日式交通辅助标牌贴图（挂于 30 限速牌下方的小白铁牌「ZONE 30」/ 箭头） */
export function createTrafficSubSignTexture() {
    const { canvas, ctx } = makeCanvas(256, 112);
    ctx.fillStyle = '#f2f4f7';
    ctx.fillRect(0, 0, 256, 112);
    ctx.strokeStyle = '#263858';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 240, 96);
    ctx.fillStyle = '#173668';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 38px "Arial Narrow", sans-serif';
    ctx.fillText('ZONE  30', 128, 56);
    return toTexture(canvas);
}

/** 钢轨头灯反射长光带渐变贴图（紧贴钢轨顶面随列车同步滑动，配合 HDR Bloom 复刻 frame_018 雪亮双轨高光！） */
export function createRailGlintTexture() {
    const { canvas, ctx } = makeCanvas(256, 32);
    const g = ctx.createLinearGradient(0, 0, 256, 0);
    g.addColorStop(0, 'rgba(255,248,230,0)');
    g.addColorStop(0.08, 'rgba(255,250,236,0.95)');
    g.addColorStop(0.42, 'rgba(255,248,228,0.62)');
    g.addColorStop(0.78, 'rgba(255,242,216,0.18)');
    g.addColorStop(1, 'rgba(255,240,210,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 4, 256, 24);
    return toTexture(canvas);
}

export function createSoftGlowTexture(innerRgba = 'rgba(255,222,158,0.92)', outerRgba = 'rgba(255,180,96,0)') {
    return cachedSign(`soft_glow:${innerRgba}:${outerRgba}`, () => {
        const { canvas, ctx } = makeCanvas(128, 128);
        ctx.scale(0.5, 0.5);
        const setAlpha = (rgba, a) => rgba.replace(/[\d.]+\)$/, `${a})`);
        // 物理高斯四阶柔和衰减曲线（彻底消除 Sprite 圆边缘硬圈，令路灯与车灯光晕丝滑融入雾夜！）
        const g = ctx.createRadialGradient(128, 128, 2, 128, 128, 126);
        g.addColorStop(0.00, innerRgba);
        g.addColorStop(0.18, setAlpha(innerRgba, 0.52));
        g.addColorStop(0.40, setAlpha(innerRgba, 0.16));
        g.addColorStop(0.66, setAlpha(innerRgba, 0.04));
        g.addColorStop(0.86, setAlpha(innerRgba, 0.008));
        g.addColorStop(1.00, outerRgba);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 256, 256);
        return toTexture(canvas);
    });
}

export function createLightConeTexture(colorRgb = '255, 212, 138') {
    const { canvas, ctx } = makeCanvas(256, 256);
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, `rgba(${colorRgb}, 0.55)`);
    g.addColorStop(0.45, `rgba(${colorRgb}, 0.16)`);
    g.addColorStop(1, `rgba(${colorRgb}, 0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(106, 0);
    ctx.lineTo(150, 0);
    ctx.lineTo(252, 256);
    ctx.lineTo(4, 256);
    ctx.closePath();
    ctx.fill();
    return toTexture(canvas);
}

export function createMistTexture() {
    return cachedSign('mist_billow', () => _buildMistTexture());
}

function _buildMistTexture() {
    const { canvas, ctx } = makeCanvas(128, 128);
    ctx.scale(0.5, 0.5);
    const rng = makeRng(8088);
    // 严格约束羽化范围于圆心半径 118px 内，绝不撞触贴图四边形成方形黑框！
    const base = ctx.createRadialGradient(128, 128, 8, 128, 128, 122);
    base.addColorStop(0.0, 'rgba(156, 166, 182, 0.22)');
    base.addColorStop(0.45, 'rgba(136, 148, 166, 0.10)');
    base.addColorStop(0.78, 'rgba(116, 128, 146, 0.025)');
    base.addColorStop(1.0, 'rgba(116, 128, 146, 0)');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 10; i++) {
        const ang = rng() * Math.PI * 2;
        const dist = rng() * 34;
        const x = 128 + Math.cos(ang) * dist;
        const y = 128 + Math.sin(ang) * dist;
        const r = 38 + rng() * 44;
        const g = ctx.createRadialGradient(x, y, 4, x, y, r);
        g.addColorStop(0, 'rgba(176, 186, 202, 0.10)');
        g.addColorStop(0.6, 'rgba(148, 158, 176, 0.03)');
        g.addColorStop(1, 'rgba(148, 158, 176, 0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    return toTexture(canvas);
}

/** 晴日花房室内木架顶牌：「観葉植物」（天然杉木纹理 + 雕印沉稳墨色字体） */
export function createKanyoPlantSignTexture() {
    const { canvas, ctx } = makeCanvas(512, 144);
    const gr = ctx.createLinearGradient(0, 0, 0, 144);
    gr.addColorStop(0, '#cfa674');
    gr.addColorStop(1, '#b68a58');
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, 512, 144);
    for (let y = 18; y < 144; y += 22) {
        ctx.fillStyle = 'rgba(72,42,16,0.08)';
        ctx.fillRect(0, y, 512, 2);
    }
    ctx.strokeStyle = '#6c4724';
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, 500, 132);
    ctx.strokeStyle = 'rgba(255,240,215,0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(15, 15, 482, 114);
    ctx.fillStyle = '#362210';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 58px "Noto Serif SC", "Yu Mincho", serif';
    ctx.fillText('観 葉 植 物', 256, 74);
    return toTexture(canvas);
}

/** 街角像素出租车：绿底白字「12-34」营业车牌贴图 */
export function createTaxiPlateTexture() {
    const { canvas, ctx } = makeCanvas(256, 128);
    ctx.fillStyle = '#1f6e44';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#f4f8f4';
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, 240, 112);
    ctx.fillStyle = '#f8fbf8';
    ctx.textAlign = 'center';
    ctx.font = '700 26px monospace';
    ctx.fillText('品川 500', 128, 42);
    ctx.font = '900 56px monospace';
    ctx.fillText('12-34', 128, 102);
    return toTexture(canvas, { pixel: true });
}

/** 街角像素出租车：车顶「TAXI」发光灯箱贴图 */
export function createTaxiLanternTexture() {
    const { canvas, ctx } = makeCanvas(256, 96);
    ctx.fillStyle = '#fdf8eb';
    ctx.fillRect(0, 0, 256, 96);
    ctx.strokeStyle = '#3b3c44';
    ctx.lineWidth = 5;
    ctx.strokeRect(3, 3, 250, 90);
    ctx.fillStyle = '#d63630';
    ctx.beginPath(); ctx.arc(44, 48, 22, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#252730';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 48px monospace';
    ctx.fillText('TAXI', 154, 52);
    return toTexture(canvas, { pixel: true });
}

/** 街角卷帘门旁竖向红底小烟草灯牌「たばこ」 */
export function createTabacoSignTexture() {
    const { canvas, ctx } = makeCanvas(128, 384);
    ctx.fillStyle = '#b42c28';
    ctx.fillRect(0, 0, 128, 384);
    ctx.strokeStyle = '#f7efe2';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 112, 368);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = '900 72px "Noto Sans SC", sans-serif';
    ['た', 'ば', 'こ'].forEach((ch, idx) => ctx.fillText(ch, 64, 114 + idx * 104));
    return toTexture(canvas, { pixel: true });
}

/** 雨夜旧站电线杆做旧包柱竖牌「熊野町 300m」（复刻 frame_013/014 电线杆白漆旧牌 + 抱箍锈迹！） */
export function createPoleTownPlateTexture() {
    const { canvas, ctx } = makeCanvas(256, 512);
    const rng = makeRng(4499);
    ctx.fillStyle = '#d4cfc0';
    ctx.fillRect(0, 0, 256, 512);
    // 顶部绿漆徽带与上下抱箍锈垢
    ctx.fillStyle = '#334d3d';
    ctx.fillRect(0, 0, 256, 46);
    ctx.fillStyle = '#2d3330';
    ctx.fillRect(0, 444, 256, 68);
    for (let x = 8; x < 256; x += 18) {
        const len = 24 + rng() * 110;
        const dg = ctx.createLinearGradient(0, 44, 0, 44 + len);
        dg.addColorStop(0, 'rgba(66,44,24,0.34)');
        dg.addColorStop(1, 'rgba(66,44,24,0)');
        ctx.fillStyle = dg;
        ctx.fillRect(x, 44, 3 + rng() * 6, len);
    }
    ctx.strokeStyle = '#3e3a32';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, 248, 504);

    // 居中竖排「熊野町」+ 「300m」（环贴圆柱面时正对镜头完全清晰！）
    ctx.fillStyle = '#1f1d18';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 72px "Noto Serif SC", "Yu Mincho", serif';
    ['熊', '野', '町'].forEach((ch, i) => ctx.fillText(ch, 128, 124 + i * 86));
    ctx.fillStyle = '#2b2822';
    ctx.font = '900 44px "Arial Narrow", monospace';
    ctx.fillText('300m', 128, 396);
    ctx.fillStyle = '#dcd6c4';
    ctx.font = '700 22px "Noto Sans SC", sans-serif';
    ctx.fillText('旧道本線', 128, 478);

    for (let i = 0; i < 180; i++) {
        ctx.fillStyle = 'rgba(42,36,28,0.14)';
        ctx.fillRect(rng() * 256, rng() * 512, 2 + rng() * 5, 2 + rng() * 3);
    }
    return toTexture(canvas);
}

/** 写实日式贩卖机 12 款经典饮料瓶罐环绕标签贴图（高饱和实体印刷色彩 + 竖排汉字/波浪标/徽标/金属边，彻底告别泛白假感） */
export function createVendingDrinkLabelTexture(variant = 0) {
    return cachedSign(`vending_drink_label_v2:${variant}`, () => {
        const w = 256;
        const h = 128;
        const { canvas, ctx } = makeCanvas(w, h);
        const styles = [
            // 0: 濃緑茶（深翠绿底 + 暖米白竖签 + 金边与抹茶叶点）
            { bg1: '#0e4c20', bg2: '#1d6e34', band: '#efe5c8', accent: '#c89e2e', text: '緑茶', sub: '濃い茶', ink: '#0d3418', vertical: true },
            // 1: コーラ（经典深红 + 动感白飘带 + 复古白字）
            { bg1: '#8e0a10', bg2: '#c2121a', band: '#f4f2ee', accent: '#1a1416', text: 'COLA', sub: 'CLASSIC', ink: '#9a0c12', wave: true },
            // 2: スポーツ水（深钴蓝 + 清爽白波浪）
            { bg1: '#0c489c', bg2: '#1a6ed0', band: '#f2f8ff', accent: '#48a4ee', text: 'AQUA', sub: 'ION WATER', ink: '#0a3c84', wave: true },
            // 3: 焙煎珈琲（深烘浓缩棕 + 香槟金徽章）
            { bg1: '#261208', bg2: '#482412', band: '#dfc07c', accent: '#c48a28', text: '珈琲', sub: 'ROAST BLEND', ink: '#221006', emblem: true },
            // 4: 柑橘果汁（高饱和蜜橘橙 + 翠绿果叶徽）
            { bg1: '#c64c06', bg2: '#ea8410', band: '#fff4d8', accent: '#20782a', text: '果汁', sub: 'ORANGE 100%', ink: '#a43406', emblem: true },
            // 5: コーンスープ（热饮暖金玉米汤 + 暗红横标）
            { bg1: '#b27a18', bg2: '#d8a436', band: '#fff6e0', accent: '#98201a', text: 'スープ', sub: 'CORN SOUP', ink: '#581e0c', emblem: true },
            // 6: 無糖ブラック（曜石黑哑光罐 + 香槟金细框 + 银白字）
            { bg1: '#0e1014', bg2: '#22262e', band: '#d6dce4', accent: '#c69a3c', text: 'BLACK', sub: '無糖 BOSS', ink: '#101216', stripe: true },
            // 7: サイダー（三ツ矢钴蓝渐变 + 冰爽白斜带 + 气泡点）
            { bg1: '#0e4c9a', bg2: '#1c72c8', band: '#f2f8ff', accent: '#62bef8', text: 'CIDER', sub: 'SPARKLING', ink: '#0c428a', dots: true, wave: true },
            // 8: 天然水（雪山冰白 + 湛蓝山峰剪影 + 竖排天然水）
            { bg1: '#dceef8', bg2: '#b8dcf2', band: '#ffffff', accent: '#1256a4', text: '天然', sub: '自然水', ink: '#0e4484', mountain: true },
            // 9: 紅茶ミルクティー（皇家酒红 + 复古金框 + 奶油中签）
            { bg1: '#641424', bg2: '#8a1e34', band: '#f4e8ce', accent: '#cfa444', text: '紅茶', sub: 'MILK TEA', ink: '#4e0e1c', emblem: true },
            // 10: ビタミンレモン（明快柠檬黄 + 深绿/深蓝双色饰条）
            { bg1: '#cc9c0a', bg2: '#ecc41a', band: '#123e24', accent: '#e85a12', text: 'LEMON', sub: 'VITAMIN C', ink: '#fff4b8', stripe: true },
            // 11: おしるこ（冬日热饮红豆汤：深豆沙紫红 + 传统金圆徽）
            { bg1: '#521020', bg2: '#7a1c34', band: '#f5e4c4', accent: '#d8a638', text: 'しるこ', sub: 'あったか小豆', ink: '#420814', vertical: true },
        ];
        const st = styles[variant % styles.length];

        const gr = ctx.createLinearGradient(0, 0, 0, h);
        gr.addColorStop(0, st.bg1);
        gr.addColorStop(0.5, st.bg2);
        gr.addColorStop(1, st.bg1);
        ctx.fillStyle = gr;
        ctx.fillRect(0, 0, w, h);

        // 上下金属/印刷镶边 + 细高光线
        ctx.fillStyle = st.accent;
        ctx.fillRect(0, 0, w, 10);
        ctx.fillRect(0, h - 10, w, 10);
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.fillRect(0, 10, w, 2);
        ctx.fillStyle = 'rgba(0,0,0,0.24)';
        ctx.fillRect(0, h - 12, w, 2);

        if (st.dots) {
            ctx.fillStyle = 'rgba(220,244,255,0.24)';
            for (let y = 18; y < h - 14; y += 20) {
                for (let x = 10; x < w; x += 26) {
                    ctx.beginPath();
                    ctx.arc(x + ((y / 20) % 2) * 13, y, 5.5, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
        }

        // 左右接缝处迷你条形码/营养成分表暗纹（侧视瓶身时也像真实商品！）
        ctx.fillStyle = 'rgba(255,255,255,0.72)';
        ctx.fillRect(w * 0.5 - 10, 32, 20, 62);
        ctx.fillStyle = '#181c20';
        for (let by = 36; by < 90; by += 4) {
            ctx.fillRect(w * 0.5 - 7, by, 14, (by % 8 === 0) ? 2 : 1);
        }

        // 前后双面主印刷区（让圆柱正反两侧都居中可读）
        for (const cx of [w * 0.25, w * 0.75]) {
            ctx.save();
            ctx.translate(cx, h * 0.5);
            if (st.vertical) {
                ctx.fillStyle = st.band;
                ctx.fillRect(-32, -46, 64, 92);
                ctx.strokeStyle = st.accent;
                ctx.lineWidth = 3;
                ctx.strokeRect(-28, -42, 56, 84);
                ctx.fillStyle = st.ink;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                if (st.text.length <= 2) {
                    ctx.font = '900 30px "Noto Serif SC", "Yu Mincho", serif';
                    ctx.fillText(st.text[0], 0, -17);
                    ctx.fillText(st.text[1], 0, 17);
                } else {
                    ctx.font = '900 22px "Noto Sans SC", "Yu Gothic", sans-serif';
                    ctx.fillText(st.text[0], 0, -24);
                    ctx.fillText(st.text[1], 0, 0);
                    ctx.fillText(st.text[2], 0, 24);
                }
            } else if (st.mountain) {
                // 清爽蓝白雪山天然水标签
                ctx.fillStyle = '#1458a8';
                ctx.beginPath();
                ctx.moveTo(-58, 22);
                ctx.lineTo(-22, -24);
                ctx.lineTo(4, 4);
                ctx.lineTo(28, -18);
                ctx.lineTo(58, 22);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = '#ffffff';
                ctx.beginPath();
                ctx.moveTo(-31, -12);
                ctx.lineTo(-22, -24);
                ctx.lineTo(-12, -12);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = st.band;
                ctx.fillRect(-52, 12, 104, 28);
                ctx.fillStyle = st.ink;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.font = '900 22px "Noto Sans SC", sans-serif';
                ctx.fillText('天然水', 0, 26);
            } else if (st.wave) {
                ctx.fillStyle = st.band;
                ctx.beginPath();
                ctx.moveTo(-60, -18);
                ctx.quadraticCurveTo(0, -34, 60, -12);
                ctx.lineTo(60, 22);
                ctx.quadraticCurveTo(0, 6, -60, 24);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = st.ink;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.font = '900 26px "Arial Black", "Helvetica Neue", sans-serif';
                ctx.fillText(st.text, 0, 2);
                ctx.fillStyle = '#ffffff';
                ctx.font = '700 10px sans-serif';
                ctx.fillText(st.sub, 0, 36);
            } else if (st.emblem) {
                ctx.fillStyle = st.band;
                ctx.fillRect(-56, -28, 112, 56);
                ctx.strokeStyle = st.accent;
                ctx.lineWidth = 2.5;
                ctx.strokeRect(-54, -26, 108, 52);
                ctx.fillStyle = st.accent;
                ctx.beginPath();
                ctx.arc(-33, 0, 15, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = st.ink;
                ctx.textAlign = 'left';
                ctx.textBaseline = 'middle';
                ctx.font = '900 24px "Noto Sans SC", sans-serif';
                ctx.fillText(st.text, -13, -5);
                ctx.font = '700 10px sans-serif';
                ctx.fillText(st.sub, -13, 17);
            } else if (st.stripe) {
                ctx.fillStyle = st.accent;
                ctx.fillRect(-60, -28, 120, 6);
                ctx.fillStyle = st.band;
                ctx.fillRect(-60, -18, 120, 36);
                ctx.fillStyle = st.accent;
                ctx.fillRect(-60, 22, 120, 4);
                ctx.fillStyle = st.ink;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.font = '900 23px "Arial Black", sans-serif';
                ctx.fillText(st.text, 0, 1);
                ctx.fillStyle = '#f2e0a2';
                ctx.font = '800 11px "Noto Sans SC", sans-serif';
                ctx.fillText(st.sub, 0, 38);
            }
            ctx.restore();
        }
        return toTexture(canvas);
    });
}

/** 写实日式贩卖机内凹橱窗柔光背板贴图（顶部柔光漫射 + 三层货架深暗部与瓶后接触影 AO + 日式小 POP 贴纸，衬出前景 3D 饮料立体感！） */
export function createVendingBackdropTexture() {
    return cachedSign('vending_backdrop_v2', () => {
        const w = 512;
        const h = 512;
        const { canvas, ctx } = makeCanvas(w, h);
        // 偏克制的中亮冷灰白内衬（避免把前方彩色饮品衬成过曝剪影！）
        const bg = ctx.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, '#dbe6f2');
        bg.addColorStop(0.08, '#c8d4e0');
        bg.addColorStop(0.50, '#aebac8');
        bg.addColorStop(1, '#8592a2');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);

        // 顶部柔和灯箱漫射条 + 左右立柱内暗角 AO
        const leftAo = ctx.createLinearGradient(0, 0, 36, 0);
        leftAo.addColorStop(0, 'rgba(18,26,38,0.42)');
        leftAo.addColorStop(1, 'rgba(18,26,38,0)');
        ctx.fillStyle = leftAo;
        ctx.fillRect(0, 0, 36, h);
        const rightAo = ctx.createLinearGradient(w - 36, 0, w, 0);
        rightAo.addColorStop(0, 'rgba(18,26,38,0)');
        rightAo.addColorStop(1, 'rgba(18,26,38,0.42)');
        ctx.fillStyle = rightAo;
        ctx.fillRect(w - 36, 0, 36, h);

        // 三层陈列架下方真实遮蔽阴影 + 每个瓶位背后柔和接触阴影柱（假装光线从上前方照入后的烘焙 AO！）
        const shelfTops = [22, 186, 350];
        const cw = (w - 36) / 8;
        for (let r = 0; r < shelfTops.length; r++) {
            const ry = shelfTops[r];
            const sh = ctx.createLinearGradient(0, ry, 0, ry + 58);
            sh.addColorStop(0, 'rgba(20,30,44,0.44)');
            sh.addColorStop(0.45, 'rgba(20,30,44,0.16)');
            sh.addColorStop(1, 'rgba(20,30,44,0)');
            ctx.fillStyle = sh;
            ctx.fillRect(0, ry, w, 58);

            // 8 瓶后方的柔和竖影，极大增强瓶身离壁纵深感
            for (let c = 0; c < 8; c++) {
                const bx = 18 + (c + 0.5) * cw;
                const bh = r === 0 ? 124 : (r === 1 ? 96 : 82);
                const by = ry + 146 - bh;
                const sg = ctx.createRadialGradient(bx, by + bh * 0.55, 4, bx, by + bh * 0.55, 24);
                sg.addColorStop(0, 'rgba(22,32,46,0.26)');
                sg.addColorStop(1, 'rgba(22,32,46,0)');
                ctx.fillStyle = sg;
                ctx.fillRect(bx - 24, by, 48, bh);
            }
        }

        // 细微货架后导轨竖线
        ctx.strokeStyle = 'rgba(54,68,84,0.16)';
        ctx.lineWidth = 1.5;
        for (let c = 1; c < 8; c++) {
            const x = 18 + c * cw;
            ctx.beginPath(); ctx.moveTo(x, 22); ctx.lineTo(x, h); ctx.stroke();
        }

        // 顶部克制小标条 + 2 枚真实日式贩卖机 POP 小圆贴（NEW / あったか）
        ctx.fillStyle = 'rgba(18,62,116,0.88)';
        ctx.fillRect(14, 5, 118, 20);
        ctx.fillStyle = '#eef6ff';
        ctx.font = '800 12px "Noto Sans SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('COLD · HOT', 73, 15);
        ctx.fillStyle = '#283648';
        ctx.textAlign = 'right';
        ctx.font = '700 11px "Noto Sans SC", sans-serif';
        ctx.fillText('お飲み物 · DRINKS', w - 16, 15);

        // 右上角迷你黄色 NEW 促销贴纸
        ctx.fillStyle = '#e8b61a';
        ctx.beginPath(); ctx.arc(w - 34, 48, 16, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#9c1c18';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#8c1410';
        ctx.textAlign = 'center';
        ctx.font = '900 10px sans-serif';
        ctx.fillText('NEW', w - 34, 49);

        // 下层热饮红圈「おすすめ」小贴纸
        ctx.fillStyle = '#b8221c';
        ctx.beginPath(); ctx.arc(36, 376, 15, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff6e4';
        ctx.font = '800 9px "Noto Sans SC", sans-serif';
        ctx.fillText('HOT', 36, 377);

        return toTexture(canvas);
    });
}

/** 写实日式贩卖机隔板前沿冷热条贴图（高清 512×96：蓝「つめた〜い」/ 红「あったか〜い」+ 8 个独立价签 + 清晰绿/红売切 LED + 按钮凹框！） */
export function createVendingRailTexture(isHot = false) {
    return cachedSign(`vending_rail_v2:${isHot ? 'hot' : 'cold'}`, () => {
        const w = 512;
        const h = 96;
        const { canvas, ctx } = makeCanvas(w, h);
        // 深炭灰拉丝金属托条底色
        ctx.fillStyle = '#20252c';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#38404a';
        ctx.fillRect(0, 0, w, 3);

        // 上半：高饱和冷蓝 / 热红渐变条
        const stripG = ctx.createLinearGradient(0, 6, 0, 44);
        if (isHot) {
            stripG.addColorStop(0, '#d62c22');
            stripG.addColorStop(1, '#8e1410');
        } else {
            stripG.addColorStop(0, '#1676d0');
            stripG.addColorStop(1, '#0e4890');
        }
        ctx.fillStyle = stripG;
        ctx.fillRect(4, 6, w - 8, 38);

        const cols = 8;
        const cw = (w - 8) / cols;
        const prices = isHot
            ? ['130', '130', '140', '130', '140', '130', '150', '150']
            : ['160', '160', '130', '160', '150', '160', '150', '140'];
        for (let i = 0; i < cols; i++) {
            const x0 = 4 + i * cw;
            if (i > 0) {
                ctx.fillStyle = 'rgba(255,255,255,0.20)';
                ctx.fillRect(x0, 6, 1.5, 38);
            }
            // 冷/热日文小字
            ctx.fillStyle = '#ffffff';
            ctx.font = '800 9.5px "Noto Sans SC", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(isHot ? 'あったか〜い' : 'つめた〜い', x0 + cw * 0.5, 16);

            // 白色价签小牌
            ctx.fillStyle = '#f2f0e8';
            ctx.fillRect(x0 + 8, 25, cw - 16, 15);
            ctx.fillStyle = '#181c22';
            ctx.font = '900 11px monospace';
            ctx.fillText(`¥${prices[i]}`, x0 + cw * 0.5, 33);

            // 中部：高清晰状态指示灯行（独立于下方实体按钮之上，绝不被 3D 按钮遮挡！）
            const soldOut = isHot && i === 5;
            ctx.fillStyle = '#12151a';
            ctx.fillRect(x0 + 10, 50, cw - 20, 12);
            ctx.fillStyle = soldOut ? '#ff3428' : '#24d86e';
            ctx.beginPath();
            ctx.arc(x0 + 18, 56, 3.6, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = soldOut ? '#ff7c74' : '#96b4a2';
            ctx.font = '800 8px "Noto Sans SC", sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText(soldOut ? '売切' : '販売', x0 + 25, 56.5);

            // 下部：实体按钮深凹槽底框（与 3D 暗银按钮严丝合缝）
            ctx.fillStyle = '#14181e';
            ctx.fillRect(x0 + 8, 68, cw - 16, 20);
            ctx.strokeStyle = '#48505c';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(x0 + 8, 68, cw - 16, 20);
        }
        return toTexture(canvas);
    });
}

/** 写实日式贩卖机下半机身做旧金属印刷面板（克制灰白漆面 + 标志性蓝白「おいしい水・茶」宣传带 + 底部暗红雨渍裙板，复刻 frame_013！） */
export function createVendingLowerPanelTexture() {
    return cachedSign('vending_lower_panel_v2', () => {
        const w = 512;
        const h = 384;
        const { canvas, ctx } = makeCanvas(w, h);
        const rng = makeRng(5590);

        // 做旧暖灰白烤漆金属面（克制亮度，绝不发雪白塑料感！）
        const baseG = ctx.createLinearGradient(0, 0, 0, h);
        baseG.addColorStop(0, '#a6a8a2');
        baseG.addColorStop(0.55, '#969890');
        baseG.addColorStop(1, '#7a7c76');
        ctx.fillStyle = baseG;
        ctx.fillRect(0, 0, w, h);

        // 左侧标志性蓝白饮品宣传横幅
        const blueBand = ctx.createLinearGradient(0, 14, 330, 128);
        blueBand.addColorStop(0, '#124a8e');
        blueBand.addColorStop(0.65, '#1e6cb8');
        blueBand.addColorStop(1, '#3c8cd4');
        ctx.fillStyle = blueBand;
        ctx.fillRect(14, 16, 314, 114);
        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.lineWidth = 2;
        ctx.strokeRect(14, 16, 314, 114);

        // 白色清爽弧浪与日文标语
        ctx.fillStyle = 'rgba(255,255,255,0.20)';
        ctx.beginPath();
        ctx.moveTo(14, 102);
        ctx.quadraticCurveTo(165, 56, 328, 96);
        ctx.lineTo(328, 130);
        ctx.lineTo(14, 130);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#eef6fc';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = '900 28px "Noto Sans SC", sans-serif';
        ctx.fillText('おいしい水・茶', 30, 56);
        ctx.font = '700 13px "Helvetica Neue", sans-serif';
        ctx.fillStyle = '#c8e4fa';
        ctx.fillText('REFRESHING DRINKS 24H', 32, 94);

        // 右侧投币面板背影暗框（真正细节由 3D coinFrame 贴图呈现）
        ctx.fillStyle = '#181c22';
        ctx.fillRect(342, 16, 154, 134);

        // 中下部做旧暗红机身裙板
        ctx.fillStyle = '#741e20';
        ctx.fillRect(0, 294, w, 90);
        ctx.fillStyle = 'rgba(0,0,0,0.30)';
        ctx.fillRect(0, 292, w, 4);

        // 顶部檐沿暗影 + 底部雨水泥点渐暗
        const topSh = ctx.createLinearGradient(0, 0, 0, 18);
        topSh.addColorStop(0, 'rgba(14,16,20,0.34)');
        topSh.addColorStop(1, 'rgba(14,16,20,0)');
        ctx.fillStyle = topSh;
        ctx.fillRect(0, 0, w, 18);
        const grime = ctx.createLinearGradient(0, 220, 0, h);
        grime.addColorStop(0, 'rgba(16,18,20,0)');
        grime.addColorStop(1, 'rgba(12,14,16,0.52)');
        ctx.fillStyle = grime;
        ctx.fillRect(0, 220, w, h - 220);
        for (let i = 0; i < 200; i++) {
            ctx.fillStyle = i % 5 === 0 ? 'rgba(92,48,30,0.14)' : 'rgba(22,24,28,0.11)';
            ctx.fillRect(rng() * w, rng() * h, 2 + rng() * 5, 2 + rng() * 4);
        }
        return toTexture(canvas);
    });
}

/** 写实日式贩卖机 3D 投币操作台正面贴图（1000円纸币口 + 硬币投入口 + 清晰红色「130」数码管 + 找零退币口，告别平淡红块！） */
export function createVendingCoinPanelTexture() {
    return cachedSign('vending_coin_panel_v1', () => {
        const w = 256;
        const h = 256;
        const { canvas, ctx } = makeCanvas(w, h);
        // 拉丝枪灰黑塑料操作面板
        const bg = ctx.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, '#2a2f38');
        bg.addColorStop(1, '#181b21');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#565f6c';
        ctx.lineWidth = 6;
        ctx.strokeRect(3, 3, w - 6, h - 6);

        // 左上：1000円 纸币插口
        ctx.fillStyle = '#aeb8c4';
        ctx.font = '800 14px "Noto Sans SC", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText('1000円', 20, 28);
        ctx.fillStyle = '#24d86e';
        ctx.beginPath(); ctx.arc(82, 27, 4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#0c0e12';
        ctx.fillRect(18, 42, 118, 28);
        ctx.strokeStyle = '#6c7684';
        ctx.lineWidth = 2;
        ctx.strokeRect(18, 42, 118, 28);
        ctx.fillStyle = '#050608';
        ctx.fillRect(26, 53, 102, 6);

        // 右上：不锈钢圆形投币口 + 币种提示
        ctx.fillStyle = '#9aa4b2';
        ctx.font = '700 10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('10·50·100·500', 194, 26);
        const coinG = ctx.createRadialGradient(188, 66, 4, 194, 72, 28);
        coinG.addColorStop(0, '#b8c2ce');
        coinG.addColorStop(0.7, '#646d78');
        coinG.addColorStop(1, '#323840');
        ctx.fillStyle = coinG;
        ctx.beginPath(); ctx.arc(194, 72, 27, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#0e1014';
        ctx.fillRect(190, 56, 8, 32);

        // 左中：深黑亚克力数码管窗口 + 锐利红字「130」
        ctx.fillStyle = '#0a0606';
        ctx.fillRect(18, 92, 122, 52);
        ctx.strokeStyle = '#484e58';
        ctx.lineWidth = 2;
        ctx.strokeRect(18, 92, 122, 52);
        ctx.fillStyle = '#ff3b28';
        ctx.font = '900 36px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('130', 79, 120);
        ctx.fillStyle = '#7c8490';
        ctx.font = '700 10px "Noto Sans SC", sans-serif';
        ctx.fillText('投入金額 · YEN', 79, 156);

        // 右中：返却旋钮
        ctx.fillStyle = '#6a737e';
        ctx.fillRect(168, 118, 52, 26);
        ctx.strokeStyle = '#9ca6b2';
        ctx.lineWidth = 2;
        ctx.strokeRect(168, 118, 52, 26);
        ctx.fillStyle = '#14181e';
        ctx.font = '800 12px "Noto Sans SC", sans-serif';
        ctx.fillText('返却', 194, 132);

        // 下部：找零退币暗槽 + 警示小贴纸
        ctx.fillStyle = '#0d0f13';
        ctx.fillRect(156, 166, 78, 72);
        ctx.strokeStyle = '#424a54';
        ctx.lineWidth = 2;
        ctx.strokeRect(156, 166, 78, 72);
        ctx.fillStyle = '#8e98a6';
        ctx.font = '700 11px "Noto Sans SC", sans-serif';
        ctx.fillText('おつり', 195, 184);
        ctx.fillStyle = '#c89b28';
        ctx.fillRect(20, 178, 116, 48);
        ctx.fillStyle = '#181a1e';
        ctx.font = '800 12px "Noto Sans SC", sans-serif';
        ctx.fillText('つり銭切れ注意', 78, 196);
        ctx.font = '700 10px sans-serif';
        ctx.fillText('COINS & 1000¥ ONLY', 78, 214);

        return toTexture(canvas);
    });
}

/** 写实贩卖机防眩光微斜反光橱窗玻璃贴图（中心完全通透、仅四角淡冷斜向反光与边缘雨珠，彻底杜绝点光源爆白光斑！） */
export function createVendingGlassTexture() {
    return cachedSign('vending_glass_v1', () => {
        const w = 256;
        const h = 256;
        const { canvas, ctx } = makeCanvas(w, h);
        const rng = makeRng(5599);
        ctx.clearRect(0, 0, w, h);

        // 极淡玻璃边缘反光与左上到右下斜向高光带
        const streak = ctx.createLinearGradient(0, 0, w, h);
        streak.addColorStop(0, 'rgba(200,224,248,0.16)');
        streak.addColorStop(0.22, 'rgba(200,224,248,0.03)');
        streak.addColorStop(0.45, 'rgba(220,238,255,0.11)');
        streak.addColorStop(0.56, 'rgba(200,224,248,0.02)');
        streak.addColorStop(1, 'rgba(180,210,240,0.10)');
        ctx.fillStyle = streak;
        ctx.fillRect(0, 0, w, h);

        // 顶部与四边橡胶密封条内侧极细凝露/雨珠
        for (let i = 0; i < 42; i++) {
            const x = rng() * w;
            const y = rng() * h;
            if (x > 40 && x < w - 40 && y > 36 && y < h - 36 && rng() < 0.72) continue;
            ctx.fillStyle = `rgba(224,240,255,${0.12 + rng() * 0.22})`;
            ctx.beginPath();
            ctx.arc(x, y, 1.0 + rng() * 1.6, 0, Math.PI * 2);
            ctx.fill();
        }
        return toTexture(canvas);
    });
}
