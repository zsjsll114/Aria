/* ============================================================
 * hakoniwa/textures/materialLibrary.js — 博物馆/游戏级程序化 PBR 材质与接触阴影库
 *
 * 消除「纯色塑料积木感」的核心模块：
 *   1. 拉丝不锈钢车体贴图（纵向接缝 + 水平拉丝纹 + 车裙尘垢做旧，供地铁车厢/闸机）
 *   2. 地铁抛光混凝土站台大板（接缝 + 湿润反光差异 + 墙脚污渍）
 *   3. 建筑清水混凝土剖面墙（模板缝 + 骨料微颗粒 + 切面质感）
 *   4. 做旧漆面钢构贴图（雨痕流挂 + 底部锈蚀剥落，供雨夜旧站候车亭与钢柱）
 *   5. 雨夜混凝土站亭地台（积水暗斑 + 散落红叶 + 柱脚铁锈印）
 *   6. 温暖自然木纹板条贴图（木纤维纹理 + 拼缝 + 钉孔，供花艺台/花架/长椅）
 *   7. 雨痕污渍半透明玻璃（水珠垂痕 + 雾气划痕，供旧站候车亭/电话亭）
 *   8. 通用柔和接触阴影贴片（Contact AO Decal，彻底消灭道具悬浮感）
 * ============================================================ */
import { THREE } from '../threeRef.js';
import { toTexture, resetSignAtlasCache } from './signAtlas.js';

function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a |= 0;
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
}

/** 高速 128×128 平铺微粒噪声印章：用单次 createPattern + fillRect 取代 3000~8500 次散点 fillRect 循环（速度提升 20×） */
function stampNoiseTile(ctx, w, h, seed, opts = {}) {
    const tileSz = 128;
    const tile = makeCanvas(tileSz, tileSz);
    const tg = tile.getContext('2d');
    const rng = mulberry32(seed);
    const count = opts.count || 360;
    const isBump = Boolean(opts.bump);
    const sz = opts.size || 2;
    for (let i = 0; i < count; i++) {
        const px = Math.floor(rng() * tileSz);
        const py = Math.floor(rng() * tileSz);
        if (isBump) {
            const bv = (opts.bumpMin ?? 104) + Math.floor(rng() * (opts.bumpSpan ?? 48));
            tg.fillStyle = `rgb(${bv},${bv},${bv})`;
        } else {
            const bright = rng() > (opts.brightRatio ?? 0.5);
            tg.fillStyle = bright
                ? (opts.lightColor || 'rgba(220,220,220,0.055)')
                : (opts.darkColor || 'rgba(26,26,26,0.055)');
        }
        tg.fillRect(px, py, sz, sz);
    }
    const pat = ctx.createPattern(tile, 'repeat');
    if (pat) {
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, w, h);
    }
}

const _sceneTexCache = new Map();
/** 跨场景持久化 2D 位图缓存（只存纯 HTMLCanvasElement + 纹理元信息，切场景/重载 0ms 复原且绝不跨 WebGL 上下文共享 GPU Texture） */
const _canvasPackCache = new Map();

function _snapshotTex(tex) {
    if (!tex || !tex.isTexture || !tex.image) return null;
    return {
        canvas: tex.image,
        srgb: tex.colorSpace === THREE.SRGBColorSpace,
        repeat: tex.wrapS === THREE.RepeatWrapping ? [tex.repeat.x, tex.repeat.y] : null,
        pixel: tex.magFilter === THREE.NearestFilter,
    };
}

function _hydrateTex(snap) {
    return toTexture(snap.canvas, {
        srgb: snap.srgb,
        repeat: snap.repeat || undefined,
        pixel: snap.pixel,
    });
}

function cachedTex(key, builder) {
    if (_sceneTexCache.has(key)) return _sceneTexCache.get(key);
    const cached = _canvasPackCache.get(key);
    if (cached) {
        let hydrated;
        if (cached.kind === 'single') {
            hydrated = _hydrateTex(cached.snap);
        } else {
            hydrated = {};
            for (const [prop, snap] of cached.entries) {
                hydrated[prop] = _hydrateTex(snap);
            }
        }
        _sceneTexCache.set(key, hydrated);
        return hydrated;
    }
    const val = builder();
    if (val && val.isTexture) {
        const snap = _snapshotTex(val);
        if (snap) _canvasPackCache.set(key, { kind: 'single', snap });
    } else if (val && typeof val === 'object') {
        const entries = [];
        for (const [prop, v] of Object.entries(val)) {
            const snap = _snapshotTex(v);
            if (snap) entries.push([prop, snap]);
        }
        if (entries.length > 0) _canvasPackCache.set(key, { kind: 'pack', entries });
    }
    _sceneTexCache.set(key, val);
    return val;
}

/** 1. 拉丝不锈钢车体/闸机 PBR 贴图（支持 corrugated 车裙压筋与 smooth 纯净拉丝两种规格，单场景缓存自动合批！） */
export function createBrushedStainlessTextures(opts = {}) {
    const repeat = opts.repeat || [2, 1];
    const corrugated = opts.corrugated !== false;
    const key = `stainless:${repeat.join(',')}:${corrugated ? 'c' : 's'}`;
    return cachedTex(key, () => _buildBrushedStainlessTextures({ ...opts, corrugated }));
}

function _buildBrushedStainlessTextures(opts = {}) {
    const w = 512;
    const h = 512;
    const rng = mulberry32(opts.seed || 5151);
    const corrugated = opts.corrugated !== false;
    const cA = makeCanvas(w, h);
    const cR = makeCanvas(w, h);
    const cB = makeCanvas(w, h);
    const gA = cA.getContext('2d');
    const gR = cR.getContext('2d');
    const gB = cB.getContext('2d');

    // 真实纽约 MTA R160 暖中性拉丝不锈钢质感（温润银灰金属底，彻底告别数码冷蓝塑料感！）
    const baseGrad = gA.createLinearGradient(0, 0, 0, h);
    baseGrad.addColorStop(0, '#dad8d4');
    baseGrad.addColorStop(0.50, '#c8c6c2');
    baseGrad.addColorStop(0.84, '#b2b0ac');
    baseGrad.addColorStop(1, '#989692');
    gA.fillStyle = baseGrad;
    gA.fillRect(0, 0, w, h);

    gR.fillStyle = 'rgb(76,76,76)';
    gR.fillRect(0, 0, w, h);
    gB.fillStyle = 'rgb(128,128,128)';
    gB.fillRect(0, 0, w, h);

    // 极细腻各向异性水平拉丝微丝纹（光滑金属感，无粗糙条码伪影！）
    for (let y = 0; y < h; y += 2) {
        const lum = rng() > 0.5 ? 255 : 96;
        gA.fillStyle = `rgba(${lum},${lum},${lum},${0.014 + rng() * 0.022})`;
        gA.fillRect(0, y, w, 1);
        const rv = 64 + Math.floor(rng() * 32);
        gR.fillStyle = `rgb(${rv},${rv},${rv})`;
        gR.fillRect(0, y, w, 2);
    }

    // 仅车体下方保留极克制的细压筋微凹凸（闸机/车头中门使用 corrugated:false 纯净拉丝不锈钢！）
    if (corrugated) {
        for (let y = Math.floor(h * 0.72); y < h * 0.94; y += 16) {
            gA.fillStyle = 'rgba(255,255,255,0.06)';
            gA.fillRect(0, y, w, 3);
            gA.fillStyle = 'rgba(26,32,40,0.08)';
            gA.fillRect(0, y + 4, w, 3);
            gB.fillStyle = 'rgb(176,176,176)';
            gB.fillRect(0, y, w, 4);
            gB.fillStyle = 'rgb(96,96,96)';
            gB.fillRect(0, y + 4, w, 4);
        }
        // 极克制垂直蒙皮拼缝
        for (let x = 128; x < w; x += 256) {
            gA.fillStyle = 'rgba(24,30,38,0.14)';
            gA.fillRect(x, 0, 2, h);
            gA.fillStyle = 'rgba(255,255,255,0.12)';
            gA.fillRect(x + 2, 0, 1, h);
            gB.fillStyle = 'rgb(84,84,84)';
            gB.fillRect(x, 0, 2, h);
        }
    }

    const repeat = opts.repeat || [2, 1];
    return {
        map: toTexture(cA, { srgb: true, repeat }),
        roughnessMap: toTexture(cR, { srgb: false, repeat }),
        bumpMap: toTexture(cB, { srgb: false, repeat }),
    };
}

/** 2. 博物馆级整幅浇筑工业混凝土站台地坪（无重复网格 + 烘焙真实楼梯/墙脚/闸机 GI-AO + EXIT 暖光地面溢出 + 缎面踩踏镜光！） */
export function createSubwayPlatformTextures(opts = {}) {
    const repeat = opts.repeat || [1, 1];
    const key = `subway_platform:${opts.seed || 7201}:${repeat.join(',')}`;
    return cachedTex(key, () => _buildSubwayPlatformTextures({ ...opts, repeat }));
}

function _buildSubwayPlatformTextures(opts = {}) {
    const w = 1024;
    const h = 1024;
    const rng = mulberry32(opts.seed || 7201);
    const cA = makeCanvas(w, h);
    const cR = makeCanvas(512, 512);
    const cB = makeCanvas(512, 512);
    const gA = cA.getContext('2d');
    const gR = cR.getContext('2d');
    const gB = cB.getContext('2d');
    gR.scale(0.5, 0.5);
    gB.scale(0.5, 0.5);

    // 纪实建筑暖中性现浇混凝土基调（精确对齐 frame_018 温润深暖石色混凝土，告别冷蓝灰！）
    gA.fillStyle = '#5a5753';
    gA.fillRect(0, 0, w, h);
    gR.fillStyle = 'rgb(116,116,116)';
    gR.fillRect(0, 0, w, h);
    gB.fillStyle = 'rgb(134,134,134)';
    gB.fillRect(0, 0, w, h);

    // 大尺度柔和水泥抹光云斑与湿润/人流踩踏反射光泽差异
    for (let m = 0; m < 95; m++) {
        const mx = rng() * w;
        const my = rng() * h;
        const mr = 52 + rng() * 170;
        const dark = rng() > 0.48;
        const gr = gA.createRadialGradient(mx, my, 8, mx, my, mr);
        gr.addColorStop(0, dark ? 'rgba(14,15,18,0.20)' : 'rgba(176,178,182,0.11)');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        gA.fillStyle = gr;
        gA.beginPath(); gA.arc(mx, my, mr, 0, Math.PI * 2); gA.fill();

        const grR = gR.createRadialGradient(mx, my, 8, mx, my, mr);
        grR.addColorStop(0, dark ? 'rgba(202,202,202,0.72)' : 'rgba(38,38,38,0.78)');
        grR.addColorStop(1, 'rgba(122,122,122,0)');
        gR.fillStyle = grR;
        gR.beginPath(); gR.arc(mx, my, mr, 0, Math.PI * 2); gR.fill();
    }

    // 沿站台主通行走廊的缎面踩踏反光带（令顶灯与 EXIT 光晕在混凝土地面上拉出高级镜面柔影！）
    const walkGrad = gR.createLinearGradient(0, h * 0.24, 0, h * 0.88);
    walkGrad.addColorStop(0, 'rgba(122,122,122,0)');
    walkGrad.addColorStop(0.5, 'rgba(42,42,42,0.72)');
    walkGrad.addColorStop(1, 'rgba(122,122,122,0)');
    gR.fillStyle = walkGrad;
    gR.fillRect(0, h * 0.24, w, h * 0.64);

    // 极克制 4×2 现浇混凝土锯切伸缩缝（建筑微缩模型真尺度！）
    gA.strokeStyle = 'rgba(20,22,26,0.32)';
    gA.lineWidth = 2;
    gB.strokeStyle = 'rgb(64,64,64)';
    gB.lineWidth = 3;
    for (let cx = 256; cx < w; cx += 256) {
        gA.beginPath(); gA.moveTo(cx, 0); gA.lineTo(cx, h); gA.stroke();
        gB.beginPath(); gB.moveTo(cx, 0); gB.lineTo(cx, h); gB.stroke();
    }
    for (let cy = 512; cy < h; cy += 512) {
        gA.beginPath(); gA.moveTo(0, cy); gA.lineTo(w, cy); gA.stroke();
        gB.beginPath(); gB.moveTo(0, cy); gB.lineTo(w, cy); gB.stroke();
    }

    // 细腻水磨骨料微噪点（高速 128×128 平铺微粒印章取代 8500 次散点循环）
    stampNoiseTile(gA, w, h, (opts.seed || 7201) + 17, {
        count: 340,
        size: 2,
        lightColor: 'rgba(205,205,205,0.042)',
        darkColor: 'rgba(26,26,26,0.042)',
    });
    stampNoiseTile(gB, w, h, (opts.seed || 7201) + 31, {
        count: 340,
        size: 2,
        bump: true,
        bumpMin: 120,
        bumpSpan: 28,
    });

    // 烘焙 Cycles 级真实建筑环境光遮蔽（AO）与光池对比：
    // 1) 后瓷砖墙脚 / 左隧道墙脚 / 前盲道交界暗边
    const backAo = gA.createLinearGradient(0, 0, 0, h * 0.20);
    backAo.addColorStop(0, 'rgba(8,10,14,0.58)');
    backAo.addColorStop(0.55, 'rgba(10,12,16,0.18)');
    backAo.addColorStop(1, 'rgba(10,12,16,0)');
    gA.fillStyle = backAo;
    gA.fillRect(0, 0, w, h * 0.20);

    const leftAo = gA.createLinearGradient(0, 0, w * 0.11, 0);
    leftAo.addColorStop(0, 'rgba(8,10,14,0.54)');
    leftAo.addColorStop(1, 'rgba(8,10,14,0)');
    gA.fillStyle = leftAo;
    gA.fillRect(0, 0, w * 0.11, h);

    const frontAo = gA.createLinearGradient(0, h * 0.86, 0, h);
    frontAo.addColorStop(0, 'rgba(12,14,18,0)');
    frontAo.addColorStop(1, 'rgba(12,14,18,0.28)');
    gA.fillStyle = frontAo;
    gA.fillRect(0, h * 0.86, w, h * 0.14);

    // 2) 双跑折返钢楼梯正下方真实大面积柔和投影暗区（复刻 frame_018 楼梯下深邃层次！）
    const stairAo = gA.createRadialGradient(w * 0.38, h * 0.22, 18, w * 0.38, h * 0.24, w * 0.20);
    stairAo.addColorStop(0, 'rgba(6,8,12,0.52)');
    stairAo.addColorStop(0.62, 'rgba(8,10,14,0.24)');
    stairAo.addColorStop(1, 'rgba(8,10,14,0)');
    gA.fillStyle = stairAo;
    gA.fillRect(0, 0, w, h);

    // 3) 闸机列 + 铁笼 + 售票机群下方柔和地坪压暗（消除物件飘浮假光！）
    const gateAo = gA.createRadialGradient(w * 0.82, h * 0.52, 22, w * 0.82, h * 0.52, w * 0.18);
    gateAo.addColorStop(0, 'rgba(8,10,14,0.34)');
    gateAo.addColorStop(1, 'rgba(8,10,14,0)');
    gA.fillStyle = gateAo;
    gA.fillRect(0, 0, w, h);

    // 4) 中部荧光灯下柔光池与 EXIT 门口微暖外溢光斑（打造 frame_018 宝石盒明暗韵律！）
    for (const [lx, ly, rad] of [[0.34, 0.62, 0.24], [0.68, 0.60, 0.22]]) {
        const pool = gA.createRadialGradient(w * lx, h * ly, 16, w * lx, h * ly, w * rad);
        pool.addColorStop(0, 'rgba(224,234,246,0.12)');
        pool.addColorStop(1, 'rgba(224,234,246,0)');
        gA.fillStyle = pool;
        gA.fillRect(0, 0, w, h);
    }
    const exitSpill = gA.createRadialGradient(w * 0.91, h * 0.14, 12, w * 0.90, h * 0.20, w * 0.17);
    exitSpill.addColorStop(0, 'rgba(255,224,174,0.22)');
    exitSpill.addColorStop(0.55, 'rgba(255,216,162,0.08)');
    exitSpill.addColorStop(1, 'rgba(255,216,162,0)');
    gA.fillStyle = exitSpill;
    gA.fillRect(0, 0, w, h);

    const repeat = opts.repeat || [1, 1];
    return {
        map: toTexture(cA, { srgb: true, repeat }),
        roughnessMap: toTexture(cR, { srgb: false, repeat }),
        bumpMap: toTexture(cB, { srgb: false, repeat }),
    };
}

/** 2b. 纪实暗调地下铁混凝土整体道床贴图（干净深炭混凝土 + 微细骨料 + 油渍水痕反光带，彻底告别糊状彩色像素点！） */
export function createSubwayTrackBedTextures(opts = {}) {
    const repeat = opts.repeat || [3, 1];
    const key = `subway_trackbed:${opts.seed || 7419}:${repeat.join(',')}`;
    return cachedTex(key, () => {
        const w = 512;
        const h = 512;
        const cA = makeCanvas(w, h);
        const cR = makeCanvas(w, h);
        const cB = makeCanvas(w, h);
        const gA = cA.getContext('2d');
        const gR = cR.getContext('2d');
        const gB = cB.getContext('2d');

        gA.fillStyle = '#181a1e';
        gA.fillRect(0, 0, w, h);
        gR.fillStyle = 'rgb(186,186,186)';
        gR.fillRect(0, 0, w, h);
        gB.fillStyle = 'rgb(124,124,124)';
        gB.fillRect(0, 0, w, h);

        // 细腻单色暗灰/极微铁锈骨料颗粒（高速平铺微粒印章取代 6500 次循环）
        stampNoiseTile(gA, w, h, (opts.seed || 7419) + 11, {
            count: 420,
            size: 2,
            lightColor: 'rgba(46,42,38,0.42)',
            darkColor: 'rgba(22,22,20,0.42)',
        });
        stampNoiseTile(gB, w, h, (opts.seed || 7419) + 29, {
            count: 420,
            size: 2,
            bump: true,
            bumpMin: 92,
            bumpSpan: 72,
        });

        // 轨道下方润滑油迹与中央湿润排水明沟反光带
        const centerWet = gA.createLinearGradient(0, h * 0.36, 0, h * 0.64);
        centerWet.addColorStop(0, 'rgba(8,10,14,0)');
        centerWet.addColorStop(0.5, 'rgba(6,8,12,0.82)');
        centerWet.addColorStop(1, 'rgba(8,10,14,0)');
        gA.fillStyle = centerWet;
        gA.fillRect(0, h * 0.36, w, h * 0.28);

        const wetR = gR.createLinearGradient(0, h * 0.36, 0, h * 0.64);
        wetR.addColorStop(0, 'rgba(186,186,186,0)');
        wetR.addColorStop(0.5, 'rgba(26,26,26,0.92)');
        wetR.addColorStop(1, 'rgba(186,186,186,0)');
        gR.fillStyle = wetR;
        gR.fillRect(0, h * 0.36, w, h * 0.28);

        return {
            map: toTexture(cA, { srgb: true, repeat }),
            roughnessMap: toTexture(cR, { srgb: false, repeat }),
            bumpMap: toTexture(cB, { srgb: false, repeat }),
        };
    });
}

/** 2c. 地铁车厢内部磨石防滑地板贴图（细碎花斑 + 两侧车门口亮黄安全踏板带！） */
export function createSubwayCarFloorTexture() {
    return cachedTex('subway_car_floor', () => {
        const w = 512;
        const h = 256;
        const c = makeCanvas(w, h);
        const g = c.getContext('2d');
        g.fillStyle = '#5c626c';
        g.fillRect(0, 0, w, h);
        stampNoiseTile(g, w, h, 6108, {
            count: 340,
            size: 3,
            lightColor: 'rgba(220,226,236,0.24)',
            darkColor: 'rgba(38,44,54,0.28)',
        });
        // 两侧车门口黄色防滑提醒区
        for (const dy of [0, h - 24]) {
            g.fillStyle = '#d8b032';
            g.fillRect(68, dy, 108, 24);
            g.fillRect(336, dy, 108, 24);
            g.fillStyle = 'rgba(24,26,30,0.35)';
            for (let sx = 72; sx < 176; sx += 12) g.fillRect(sx, dy, 3, 24);
            for (let sx = 340; sx < 444; sx += 12) g.fillRect(sx, dy, 3, 24);
        }
        return toTexture(c, { srgb: true });
    });
}

/** 3. 博物馆剖面清水混凝土贴图（模板拼缝 + 对拉螺栓孔 + 骨料肌理） */
export function createCutawayConcreteTextures(opts = {}) {
    const repeat = opts.repeat || [2, 1];
    const key = `cutaway_concrete:${opts.base || '#5c5953'}:${opts.seed || 3319}:${repeat.join(',')}`;
    return cachedTex(key, () => {
        const w = 512;
        const h = 512;
        const rng = mulberry32(opts.seed || 3319);
        const cA = makeCanvas(w, h);
        const cB = makeCanvas(w, h);
        const gA = cA.getContext('2d');
        const gB = cB.getContext('2d');

        gA.fillStyle = opts.base || '#5c5953';
        gA.fillRect(0, 0, w, h);
        gB.fillStyle = 'rgb(130,130,130)';
        gB.fillRect(0, 0, w, h);

        // 柔和斑驳混凝土水痕
        for (let i = 0; i < 45; i++) {
            const cx = rng() * w;
            const cy = rng() * h;
            const r = 24 + rng() * 72;
            const gr = gA.createRadialGradient(cx, cy, 4, cx, cy, r);
            gr.addColorStop(0, rng() > 0.5 ? 'rgba(20,18,16,0.14)' : 'rgba(220,215,205,0.09)');
            gr.addColorStop(1, 'rgba(0,0,0,0)');
            gA.fillStyle = gr;
            gA.beginPath(); gA.arc(cx, cy, r, 0, Math.PI * 2); gA.fill();
        }

        // 清水混凝土模板线与圆孔
        gA.strokeStyle = 'rgba(24,22,20,0.22)';
        gA.lineWidth = 2;
        for (let y = 128; y < h; y += 128) {
            gA.beginPath(); gA.moveTo(0, y); gA.lineTo(w, y); gA.stroke();
            gB.fillStyle = 'rgb(70,70,70)';
            gB.fillRect(0, y, w, 2);
        }
        stampNoiseTile(gA, w, h, (opts.seed || 3319) + 19, {
            count: 260,
            size: 2,
            lightColor: 'rgba(220,220,220,0.06)',
            darkColor: 'rgba(30,30,30,0.06)',
        });
        stampNoiseTile(gB, w, h, (opts.seed || 3319) + 37, {
            count: 260,
            size: 2,
            bump: true,
            bumpMin: 104,
            bumpSpan: 52,
        });

        return {
            map: toTexture(cA, { srgb: true, repeat }),
            bumpMap: toTexture(cB, { srgb: false, repeat }),
        };
    });
}

/** 4. 做旧漆面钢构贴图（单场景按基色缓存复用，提升合批率） */
export function createWeatheredSteelTextures(opts = {}) {
    const key = `steel:${opts.base || '#3b584d'}:${opts.rust ?? 0.48}`;
    return cachedTex(key, () => _buildWeatheredSteelTextures(opts));
}

function _buildWeatheredSteelTextures(opts = {}) {
    const w = 512;
    const h = 512;
    const rng = mulberry32(opts.seed || 4409);
    const cA = makeCanvas(w, h);
    const cR = makeCanvas(w, h);
    const gA = cA.getContext('2d');
    const gR = cR.getContext('2d');

    gA.fillStyle = opts.base || '#3b584d';
    gA.fillRect(0, 0, w, h);
    gR.fillStyle = 'rgb(142,142,142)';
    gR.fillRect(0, 0, w, h);

    // 垂直雨水流挂污渍
    for (let i = 0; i < 90; i++) {
        const x = rng() * w;
        const y = rng() * h * 0.4;
        const len = 80 + rng() * 340;
        const gr = gA.createLinearGradient(0, y, 0, y + len);
        gr.addColorStop(0, 'rgba(18,22,20,0.28)');
        gr.addColorStop(1, 'rgba(18,22,20,0)');
        gA.fillStyle = gr;
        gA.fillRect(x, y, 2 + rng() * 5, len);
    }

    // 底部与角落红褐色铁锈斑块
    const rustStrength = opts.rust !== undefined ? opts.rust : 0.48;
    const rustCount = Math.round(45 * rustStrength);
    for (let i = 0; i < rustCount; i++) {
        const rx = rng() * w;
        const ry = h * (0.52 + rng() * 0.48);
        const rad = 10 + rng() * 36;
        const gr = gA.createRadialGradient(rx, ry, 2, rx, ry, rad);
        gr.addColorStop(0, 'rgba(98,52,28,0.72)');
        gr.addColorStop(0.6, 'rgba(72,40,22,0.36)');
        gr.addColorStop(1, 'rgba(72,40,22,0)');
        gA.fillStyle = gr;
        gA.beginPath(); gA.arc(rx, ry, rad, 0, Math.PI * 2); gA.fill();

        gR.fillStyle = 'rgba(235,235,235,0.75)';
        gR.beginPath(); gR.arc(rx, ry, rad * 0.8, 0, Math.PI * 2); gR.fill();
    }

    // 细微漆面剥落亮斑
    for (let i = 0; i < 180; i++) {
        const px = rng() * w;
        const py = rng() * h;
        gA.fillStyle = rng() > 0.5 ? 'rgba(220,230,222,0.08)' : 'rgba(15,18,16,0.14)';
        gA.fillRect(px, py, 2 + rng() * 6, 2 + rng() * 4);
    }

    return {
        map: toTexture(cA, { srgb: true }),
        roughnessMap: toTexture(cR, { srgb: false }),
    };
}

/** 4b. 雨夜湿润做旧镀锌瓦楞铁皮 PBR 贴图（金属氧化斑 + 接缝铁锈流挂 + 湿润镜面水膜，配合 3D 真波浪屋顶复刻 frame_014！） */
export function createCorrugatedGalvanizedTextures(opts = {}) {
    const key = `galv:${opts.base || '#565d63'}:${opts.rust ?? 0.45}`;
    return cachedTex(key, () => {
        const w = 512;
        const h = 512;
        const rng = mulberry32(opts.seed || 4429);
        const cA = makeCanvas(w, h);
        const cR = makeCanvas(w, h);
        const cB = makeCanvas(w, h);
        const gA = cA.getContext('2d');
        const gR = cR.getContext('2d');
        const gB = cB.getContext('2d');

        gA.fillStyle = opts.base || '#565d63';
        gA.fillRect(0, 0, w, h);
        // 湿润雨夜镀锌铁皮：低粗糙度镜面水膜为主，氧化与锈斑区高粗糙哑光！
        gR.fillStyle = 'rgb(62,62,62)';
        gR.fillRect(0, 0, w, h);
        gB.fillStyle = 'rgb(128,128,128)';
        gB.fillRect(0, 0, w, h);

        // 氧化锌花斑块与湿润反射差异
        for (let i = 0; i < 70; i++) {
            const px = rng() * w;
            const py = rng() * h;
            const rad = 22 + rng() * 68;
            const dark = rng() > 0.45;
            const rg = gA.createRadialGradient(px, py, 3, px, py, rad);
            rg.addColorStop(0, dark ? 'rgba(24,28,32,0.28)' : 'rgba(182,192,198,0.16)');
            rg.addColorStop(1, 'rgba(0,0,0,0)');
            gA.fillStyle = rg;
            gA.beginPath(); gA.arc(px, py, rad, 0, Math.PI * 2); gA.fill();

            const grR = gR.createRadialGradient(px, py, 3, px, py, rad);
            grR.addColorStop(0, dark ? 'rgba(128,128,128,0.75)' : 'rgba(28,28,28,0.82)');
            grR.addColorStop(1, 'rgba(62,62,62,0)');
            gR.fillStyle = grR;
            gR.beginPath(); gR.arc(px, py, rad, 0, Math.PI * 2); gR.fill();
        }

        // 铁皮搭接缝与螺栓锈痕
        gA.fillStyle = 'rgba(18,20,22,0.34)';
        gA.fillRect(0, h * 0.48, w, 4);
        gB.fillStyle = 'rgb(64,64,64)';
        gB.fillRect(0, h * 0.48, w, 5);

        const rustAmt = opts.rust !== undefined ? opts.rust : 0.45;
        for (let i = 0; i < Math.round(52 * rustAmt); i++) {
            const rx = rng() * w;
            const ry = rng() * h;
            const rad = 8 + rng() * 30;
            const gr = gA.createRadialGradient(rx, ry, 2, rx, ry, rad);
            gr.addColorStop(0, 'rgba(96,48,24,0.68)');
            gr.addColorStop(0.6, 'rgba(72,38,20,0.32)');
            gr.addColorStop(1, 'rgba(72,38,20,0)');
            gA.fillStyle = gr;
            gA.beginPath(); gA.arc(rx, ry, rad, 0, Math.PI * 2); gA.fill();

            gR.fillStyle = 'rgba(222,222,222,0.78)';
            gR.beginPath(); gR.arc(rx, ry, rad * 0.85, 0, Math.PI * 2); gR.fill();
        }

        // 细微雨水拉丝与颗粒（高速平铺微粒印章取代 1800 次循环）
        stampNoiseTile(gA, w, h, (opts.seed || 4429) + 13, {
            count: 200,
            size: 2,
            lightColor: 'rgba(210,210,210,0.05)',
            darkColor: 'rgba(32,32,32,0.05)',
        });
        stampNoiseTile(gB, w, h, (opts.seed || 4429) + 29, {
            count: 200,
            size: 2,
            bump: true,
            bumpMin: 108,
            bumpSpan: 40,
        });

        const repeat = opts.repeat || [2, 1];
        return {
            map: toTexture(cA, { srgb: true, repeat }),
            roughnessMap: toTexture(cR, { srgb: false, repeat }),
            bumpMap: toTexture(cB, { srgb: false, repeat }),
        };
    });
}

/** 5. 雨夜公车亭湿润混凝土站台地台（有机湿斑 + 细腻骨料 + 柱脚暗垢 + 散落枯叶，彻底消除圆点反射！） */
export function createWeatheredConcretePadTextures(opts = {}) {
    const key = `concrete_pad:${opts.seed || 8891}`;
    return cachedTex(key, () => _buildWeatheredConcretePadTextures(opts));
}

function _buildWeatheredConcretePadTextures(opts = {}) {
    const w = 512;
    const h = 512;
    const rng = mulberry32(opts.seed || 8891);
    const cA = makeCanvas(w, h);
    const cR = makeCanvas(w, h);
    const gA = cA.getContext('2d');
    const gR = cR.getContext('2d');

    gA.fillStyle = '#606468';
    gA.fillRect(0, 0, w, h);
    gR.fillStyle = 'rgb(186,186,186)';
    gR.fillRect(0, 0, w, h);

    // 细腻混凝土骨料与抹光斑驳（高速平铺微粒印章取代 4200 次循环）
    stampNoiseTile(gA, w, h, (opts.seed || 8891) + 7, {
        count: 340,
        size: 2,
        lightColor: 'rgba(190,190,190,0.055)',
        darkColor: 'rgba(28,28,28,0.055)',
    });

    // 边缘暗化接触脏污（四周 AO 感）
    const edgeGrad = gA.createRadialGradient(w * 0.5, h * 0.5, w * 0.24, w * 0.5, h * 0.5, w * 0.68);
    edgeGrad.addColorStop(0, 'rgba(0,0,0,0)');
    edgeGrad.addColorStop(1, 'rgba(12,15,18,0.56)');
    gA.fillStyle = edgeGrad;
    gA.fillRect(0, 0, w, h);

    // 大尺度自然潮湿暗斑（克制粗糙度范围 92~190，绝不形成镜面圆盘反射！）
    for (let i = 0; i < 12; i++) {
        const px = w * (0.08 + rng() * 0.84);
        const py = h * (0.08 + rng() * 0.84);
        const rx = 38 + rng() * 84;
        const ry = 26 + rng() * 64;
        gA.save();
        gA.translate(px, py);
        gA.rotate(rng() * Math.PI);
        gA.scale(1, ry / rx);
        const gr = gA.createRadialGradient(0, 0, 4, 0, 0, rx);
        gr.addColorStop(0, 'rgba(18,22,26,0.34)');
        gr.addColorStop(1, 'rgba(18,22,26,0)');
        gA.fillStyle = gr;
        gA.beginPath(); gA.arc(0, 0, rx, 0, Math.PI * 2); gA.fill();
        gA.restore();

        gR.save();
        gR.translate(px, py);
        gR.rotate(rng() * Math.PI);
        gR.scale(1, ry / rx);
        const grR = gR.createRadialGradient(0, 0, 4, 0, 0, rx);
        grR.addColorStop(0, 'rgba(98,98,98,0.65)');
        grR.addColorStop(1, 'rgba(186,186,186,0)');
        gR.fillStyle = grR;
        gR.beginPath(); gR.arc(0, 0, rx, 0, Math.PI * 2); gR.fill();
        gR.restore();
    }

    // 地面微细龟裂纹
    gA.strokeStyle = 'rgba(18,20,24,0.38)';
    gA.lineWidth = 1.4;
    for (let k = 0; k < 5; k++) {
        let cx = rng() * w;
        let cy = rng() * h;
        gA.beginPath();
        gA.moveTo(cx, cy);
        for (let s = 0; s < 5; s++) {
            cx += (rng() - 0.5) * 56;
            cy += (rng() - 0.5) * 56;
            gA.lineTo(cx, cy);
        }
        gA.stroke();
    }

    // 散落亭内的湿润枯叶与落红叶
    const leafCols = ['#6e2b20', '#853c24', '#563922', '#7a4b28'];
    for (let i = 0; i < 32; i++) {
        const lx = 24 + rng() * (w - 48);
        const ly = 24 + rng() * (h - 48);
        gA.save();
        gA.translate(lx, ly);
        gA.rotate(rng() * Math.PI * 2);
        gA.fillStyle = leafCols[Math.floor(rng() * leafCols.length)];
        gA.beginPath();
        gA.ellipse(0, 0, 5 + rng() * 5, 2.2 + rng() * 2.4, 0, 0, Math.PI * 2);
        gA.fill();
        gA.restore();
    }

    return {
        map: toTexture(cA, { srgb: true }),
        roughnessMap: toTexture(cR, { srgb: false }),
    };
}

/** 6. 温暖自然木纹板条贴图（单场景按基色缓存复用，使花架/工作台/花车共享纹理合批！） */
export function createWarmWoodGrainTextures(opts = {}) {
    const key = `wood:${opts.base || '#aa7f52'}:${opts.planks || 6}`;
    return cachedTex(key, () => _buildWarmWoodGrainTextures(opts));
}

function _buildWarmWoodGrainTextures(opts = {}) {
    const w = 512;
    const h = 512;
    const rng = mulberry32(opts.seed || 2218);
    const cA = makeCanvas(w, h);
    const cB = makeCanvas(w, h);
    const gA = cA.getContext('2d');
    const gB = cB.getContext('2d');

    gA.fillStyle = opts.base || '#aa7f52';
    gA.fillRect(0, 0, w, h);
    gB.fillStyle = 'rgb(132,132,132)';
    gB.fillRect(0, 0, w, h);

    const planks = opts.planks || 6;
    const ph = h / planks;
    for (let p = 0; p < planks; p++) {
        const y0 = p * ph;
        const delta = Math.floor((rng() - 0.5) * 16);
        gA.fillStyle = `rgba(${delta > 0 ? 255 : 30},${delta > 0 ? 240 : 18},${delta > 0 ? 210 : 10},${Math.abs(delta) / 140})`;
        gA.fillRect(0, y0, w, ph);

        // 波浪形真实木纹年轮纤维
        for (let f = 0; f < 18; f++) {
            const fy = y0 + (f / 18) * ph;
            gA.strokeStyle = f % 2 === 0 ? 'rgba(58,34,16,0.16)' : 'rgba(245,215,175,0.09)';
            gA.lineWidth = 1.2 + rng() * 1.4;
            gA.beginPath();
            gA.moveTo(0, fy);
            const amp = 1.5 + rng() * 3.5;
            const freq = 0.01 + rng() * 0.015;
            for (let x = 0; x <= w; x += 24) {
                gA.lineTo(x, fy + Math.sin(x * freq + p * 2.1 + f) * amp);
            }
            gA.stroke();
        }

        // 木板拼缝深线
        gA.fillStyle = 'rgba(42,24,12,0.45)';
        gA.fillRect(0, y0, w, 2);
        gB.fillStyle = 'rgb(52,52,52)';
        gB.fillRect(0, y0, w, 2);
    }

    return {
        map: toTexture(cA, { srgb: true }),
        bumpMap: toTexture(cB, { srgb: false }),
    };
}

/** 7. 电影级写实雨夜凝露薄雾玻璃贴图（细腻水汽雾斑 + 极细 1px 微珠与斜向街灯折射，彻底告别粗白卡通雨条！） */
export function createDirtyRainGlassTexture(opts = {}) {
    const key = `rain_glass:${opts.seed || 7077}:${opts.cracked ? 1 : 0}`;
    return cachedTex(key, () => _buildDirtyRainGlassTexture(opts));
}

function _buildDirtyRainGlassTexture(opts = {}) {
    const w = 512;
    const h = 512;
    const rng = mulberry32(opts.seed || 7077);
    const c = makeCanvas(w, h);
    const g = c.getContext('2d');

    // 上清下雾的真实玻璃水汽与边缘轻垢
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, 'rgba(130,152,148,0.12)');
    bg.addColorStop(0.68, 'rgba(146,168,162,0.18)');
    bg.addColorStop(1, 'rgba(72,88,82,0.40)');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);

    // 柔和不规则水汽雾斑（模拟雨夜玻璃内外温差凝露）
    for (let i = 0; i < 24; i++) {
        const cx = rng() * w;
        const cy = rng() * h;
        const rad = 32 + rng() * 92;
        const cg = g.createRadialGradient(cx, cy, 4, cx, cy, rad);
        cg.addColorStop(0, `rgba(210,228,224,${(0.05 + rng() * 0.09).toFixed(3)})`);
        cg.addColorStop(1, 'rgba(210,228,224,0)');
        g.fillStyle = cg;
        g.beginPath(); g.arc(cx, cy, rad, 0, Math.PI * 2); g.fill();
    }

    // 极细腻 1px 半透明微雨丝与晶莹细小雨滴（绝非粗白竖棍！）
    for (let i = 0; i < 110; i++) {
        const x = rng() * w;
        const y = rng() * h;
        const dr = 0.8 + rng() * 1.9;
        g.fillStyle = `rgba(232,248,244,${(0.16 + rng() * 0.24).toFixed(2)})`;
        g.beginPath(); g.arc(x, y, dr, 0, Math.PI * 2); g.fill();
        if (rng() > 0.72) {
            const len = 14 + rng() * 48;
            const rg = g.createLinearGradient(x, y - len, x, y);
            rg.addColorStop(0, 'rgba(220,240,236,0)');
            rg.addColorStop(1, 'rgba(220,240,236,0.16)');
            g.strokeStyle = rg;
            g.lineWidth = 1.0;
            g.beginPath(); g.moveTo(x, y - len); g.lineTo(x, y); g.stroke();
        }
    }

    // 锐利斜向街灯与贩卖机高光玻璃反射带（复刻 frame_013/014 侧玻璃清晰通透反光！）
    const glare = g.createLinearGradient(0, 0, w * 0.78, h * 0.78);
    glare.addColorStop(0, 'rgba(255,246,228,0)');
    glare.addColorStop(0.26, 'rgba(255,250,240,0.22)');
    glare.addColorStop(0.34, 'rgba(255,252,246,0.06)');
    glare.addColorStop(0.56, 'rgba(220,238,246,0.18)');
    glare.addColorStop(0.68, 'rgba(255,244,218,0)');
    g.fillStyle = glare;
    g.fillRect(0, 0, w, h);

    // 复刻 frame_014 右侧候车亭挡风玻璃的真实放射裂纹细节！
    if (opts.cracked) {
        const cx = w * 0.62;
        const cy = h * 0.60;
        g.strokeStyle = 'rgba(240,248,246,0.52)';
        g.lineWidth = 1.4;
        const rays = [[-130, -90], [-110, 40], [95, -110], [118, 65], [22, -135], [-45, 118]];
        for (const [dx, dy] of rays) {
            g.beginPath();
            g.moveTo(cx, cy);
            g.lineTo(cx + dx * 0.45 + 8, cy + dy * 0.45 - 6);
            g.lineTo(cx + dx, cy + dy);
            g.stroke();
        }
        g.strokeStyle = 'rgba(240,248,246,0.34)';
        g.lineWidth = 1.0;
        for (const r of [16, 36, 62]) {
            g.beginPath(); g.arc(cx, cy, r, 0.3, 4.8); g.stroke();
        }
    }

    // 四周压条微暗污渍边框
    g.strokeStyle = 'rgba(24,34,30,0.34)';
    g.lineWidth = 10;
    g.strokeRect(5, 5, w - 10, h - 10);

    return toTexture(c, { srgb: true });
}

/** 9. 日式灰泥涂墙（漆喰/モルタル）PBR 贴图：微颗粒抹灰肌理 + 屋檐柔影 + 墙脚轻微水渍 */
export function createJapaneseStuccoTextures(opts = {}) {
    const base = opts.base || '#d6cec0';
    const key = `stucco:${base}:${opts.seed || 601}`;
    return cachedTex(key, () => {
        const w = 512;
        const h = 512;
        const rng = mulberry32(opts.seed || 601);
        const cA = makeCanvas(w, h);
        const cB = makeCanvas(w, h);
        const gA = cA.getContext('2d');
        const gB = cB.getContext('2d');

        gA.fillStyle = base;
        gA.fillRect(0, 0, w, h);
        gB.fillStyle = 'rgb(128,128,128)';
        gB.fillRect(0, 0, w, h);

        // 柔和抹灰云纹色差
        for (let i = 0; i < 42; i++) {
            const cx = rng() * w;
            const cy = rng() * h;
            const rad = 32 + rng() * 90;
            const gr = gA.createRadialGradient(cx, cy, 4, cx, cy, rad);
            gr.addColorStop(0, rng() > 0.48 ? 'rgba(255,250,240,0.08)' : 'rgba(56,48,38,0.07)');
            gr.addColorStop(1, 'rgba(0,0,0,0)');
            gA.fillStyle = gr;
            gA.beginPath(); gA.arc(cx, cy, rad, 0, Math.PI * 2); gA.fill();
        }

        // 细密砂浆微粒凹凸（高速平铺微粒印章取代 3600 次循环）
        stampNoiseTile(gA, w, h, (opts.seed || 601) + 13, {
            count: 320,
            size: 2,
            lightColor: 'rgba(255,252,245,0.045)',
            darkColor: 'rgba(42,36,30,0.05)',
        });
        stampNoiseTile(gB, w, h, (opts.seed || 601) + 29, {
            count: 320,
            size: 2,
            bump: true,
            bumpMin: 104,
            bumpSpan: 48,
        });

        // 顶部屋檐轻微落影与窗台雨水微痕
        const topAo = gA.createLinearGradient(0, 0, 0, h * 0.20);
        topAo.addColorStop(0, 'rgba(38,34,28,0.22)');
        topAo.addColorStop(1, 'rgba(38,34,28,0)');
        gA.fillStyle = topAo;
        gA.fillRect(0, 0, w, h * 0.20);

        const botAo = gA.createLinearGradient(0, h * 0.80, 0, h);
        botAo.addColorStop(0, 'rgba(42,38,32,0)');
        botAo.addColorStop(1, 'rgba(42,38,32,0.24)');
        gA.fillStyle = botAo;
        gA.fillRect(0, h * 0.80, w, h * 0.20);

        return {
            map: toTexture(cA, { srgb: true }),
            bumpMap: toTexture(cB, { srgb: false }),
        };
    });
}

/** 10. 花房室内暖陶土方砖地板 PBR 贴图（30cm 方砖拼缝 + 温润色差 + 墙边微暗） */
export function createTerracottaTileFloorTextures(opts = {}) {
    const repeat = opts.repeat || [3, 3.2];
    const key = `terracotta_floor:${repeat.join(',')}`;
    return cachedTex(key, () => {
        const w = 512;
        const h = 512;
        const rng = mulberry32(opts.seed || 7411);
        const cA = makeCanvas(w, h);
        const cR = makeCanvas(w, h);
        const cB = makeCanvas(w, h);
        const gA = cA.getContext('2d');
        const gR = cR.getContext('2d');
        const gB = cB.getContext('2d');

        // 暖灰白勾缝
        gA.fillStyle = '#9a8675';
        gA.fillRect(0, 0, w, h);
        gR.fillStyle = 'rgb(218,218,218)';
        gR.fillRect(0, 0, w, h);
        gB.fillStyle = 'rgb(54,54,54)';
        gB.fillRect(0, 0, w, h);

        const grid = 4;
        const cell = w / grid;
        const tones = ['#cfa184', '#c79678', '#d4a88c', '#c29072', '#cb9c7e', '#d6ae92'];
        for (let gy = 0; gy < grid; gy++) {
            for (let gx = 0; gx < grid; gx++) {
                const x = gx * cell + 3;
                const y = gy * cell + 3;
                const sz = cell - 6;
                gA.fillStyle = tones[Math.floor(rng() * tones.length)];
                gA.fillRect(x, y, sz, sz);

                // 陶砖内部温润窑变云纹
                const gr = gA.createRadialGradient(x + sz * 0.45, y + sz * 0.42, 6, x + sz * 0.5, y + sz * 0.5, sz * 0.7);
                gr.addColorStop(0, 'rgba(255,232,210,0.14)');
                gr.addColorStop(1, 'rgba(92,48,28,0.12)');
                gA.fillStyle = gr;
                gA.fillRect(x, y, sz, sz);

                const rv = 152 + Math.floor(rng() * 38);
                gR.fillStyle = `rgb(${rv},${rv},${rv})`;
                gR.fillRect(x, y, sz, sz);
                const bv = 196 + Math.floor(rng() * 28);
                gB.fillStyle = `rgb(${bv},${bv},${bv})`;
                gB.fillRect(x, y, sz, sz);
            }
        }
        // 轻微浇水潮湿水痕
        for (let i = 0; i < 4; i++) {
            const wx = rng() * w;
            const wy = rng() * h;
            const wr = 32 + rng() * 58;
            const gWater = gR.createRadialGradient(wx, wy, 4, wx, wy, wr);
            gWater.addColorStop(0, 'rgba(65,65,65,0.65)');
            gWater.addColorStop(1, 'rgba(170,170,170,0)');
            gR.fillStyle = gWater;
            gR.beginPath(); gR.arc(wx, wy, wr, 0, Math.PI * 2); gR.fill();
        }
        return {
            map: toTexture(cA, { srgb: true, repeat }),
            roughnessMap: toTexture(cR, { srgb: false, repeat }),
            bumpMap: toTexture(cB, { srgb: false, repeat }),
        };
    });
}

/** 11. 温润奶白/深绿漆面金属与木构贴图（消除纯色无纹理塑料感，单场景复用合批！） */
export function createPaintedEnamelTextures(opts = {}) {
    const base = opts.base || '#efeae0';
    const key = `enamel:${base}`;
    return cachedTex(key, () => {
        const w = 256;
        const h = 256;
        const rng = mulberry32(opts.seed || 931);
        const cA = makeCanvas(w, h);
        const gA = cA.getContext('2d');
        gA.fillStyle = base;
        gA.fillRect(0, 0, w, h);
        // 细微手工漆刷纹与边角极轻做旧
        for (let y = 0; y < h; y += 3) {
            gA.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(60,52,42,0.035)';
            gA.fillRect(0, y, w, 2);
        }
        for (let i = 0; i < 18; i++) {
            const px = rng() * w;
            const py = rng() * h;
            const r = 14 + rng() * 34;
            const gr = gA.createRadialGradient(px, py, 2, px, py, r);
            gr.addColorStop(0, 'rgba(78,68,54,0.055)');
            gr.addColorStop(1, 'rgba(78,68,54,0)');
            gA.fillStyle = gr;
            gA.beginPath(); gA.arc(px, py, r, 0, Math.PI * 2); gA.fill();
        }
        return toTexture(cA, { srgb: true });
    });
}

/** 8. 柔和接触阴影贴片（Contact Ambient Occlusion Decal）— 彻底告别道具飘浮感！
 * 注意：不跨场景缓存静态纹理（防止切换场景 disposeObject3D 销毁后被下一个场景复用成黑块），
 * 而是由调用场景生命周期统一释放，并在单场景内按材质属性自动合批。 */
function createContactShadowTexture() {
    return cachedTex('contact_shadow_128', () => {
        const c = makeCanvas(128, 128);
        const g = c.getContext('2d');
        const gr = g.createRadialGradient(64, 64, 14, 64, 64, 62);
        gr.addColorStop(0, 'rgba(10,12,20,0.68)');
        gr.addColorStop(0.55, 'rgba(12,14,24,0.34)');
        gr.addColorStop(1, 'rgba(12,14,24,0)');
        g.fillStyle = gr;
        g.fillRect(0, 0, 128, 128);
        return toTexture(c, { srgb: true });
    });
}

let _sceneContactTex = null;
let _sceneContactSceneTag = null;

/** 重置单场景共享材质缓存（在每个场景开始构建时调用：清掉 GPU Texture 映射、保留纯 2D 位图缓存，保证 0 跨场景 dispose 冲突且重载秒开！） */
export function resetSceneMaterialCache(tag) {
    _sceneContactTex = null;
    _sceneContactSceneTag = tag || null;
    _sceneTexCache.clear();
    resetSignAtlasCache();
}

/**
 * 为任意落地道具创建贴地接触阴影面片（放在道具组 y=0.008 处即可）
 * @param {number} width
 * @param {number} depth
 * @param {number} [opacity=0.52]
 */
export function buildContactShadow(width, depth, opacity = 0.52) {
    if (!_sceneContactTex) _sceneContactTex = createContactShadowTexture();
    const mat = new THREE.MeshBasicMaterial({
        map: _sceneContactTex,
        transparent: true,
        opacity,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.008;
    m.userData.noOutline = true;
    m.userData.sceneTag = _sceneContactSceneTag;
    return m;
}
