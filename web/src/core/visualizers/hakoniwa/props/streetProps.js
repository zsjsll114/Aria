/* ============================================================
 * hakoniwa/props/streetProps.js — 四级精细市政、建筑与街景微构件库
 *
 * 所有构件均按真实建筑尺度（1 unit = 1m）基于锚点精确落地，严禁单个 BoxGeometry
 * 敷衍复杂设备；重复小零件一律采用 InstancedMesh 控制 DrawCall。
 * ============================================================ */
import { THREE } from '../threeRef.js';
import {
    createVendingFrontTexture,
    createTrafficSignTexture,
    createTrafficSubSignTexture,
    createLightConeTexture,
    createSoftGlowTexture,
    createPoleTownPlateTexture,
    createHazardStripeTexture as createWeatheredHazardTex,
    toTexture,
} from '../textures/signAtlas.js';
import { buildContactShadow } from '../textures/materialLibrary.js';

/** 程序化真实混凝土电线杆表面肌理贴图（水泥骨料颗粒 + 雨痕 + 底座潮湿暗圈 + 模具环缝！） */
function createConcretePoleTexture(baseHex = '#a6aab0') {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 512;
    const g = c.getContext('2d');
    g.fillStyle = baseHex;
    g.fillRect(0, 0, 256, 512);
    // 竖向雨水流挂微痕
    let s = 314159;
    const rng = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < 60; i++) {
        const x = rng() * 256;
        const y = rng() * 240;
        const len = 80 + rng() * 260;
        const gr = g.createLinearGradient(0, y, 0, y + len);
        gr.addColorStop(0, 'rgba(34,38,44,0.16)');
        gr.addColorStop(1, 'rgba(34,38,44,0)');
        g.fillStyle = gr;
        g.fillRect(x, y, 2 + rng() * 4, len);
    }
    // 水泥砂浆细颗粒
    for (let i = 0; i < 2200; i++) {
        const lum = rng() > 0.5 ? 240 : 28;
        g.fillStyle = `rgba(${lum},${lum},${lum},0.065)`;
        g.fillRect(rng() * 256, rng() * 512, 2, 2);
    }
    // 预制水泥管节横环暗线
    g.fillStyle = 'rgba(32,36,42,0.20)';
    for (let y = 96; y < 512; y += 108) {
        g.fillRect(0, y, 256, 3);
    }
    // 杆脚潮湿泥渍渐变
    const bot = g.createLinearGradient(0, 420, 0, 512);
    bot.addColorStop(0, 'rgba(26,30,36,0)');
    bot.addColorStop(1, 'rgba(26,30,36,0.34)');
    g.fillStyle = bot;
    g.fillRect(0, 420, 256, 92);
    return toTexture(c, { srgb: true });
}

/** 程序化电线杆斜纹黄黑警示反光带贴图 */
function createHazardStripeTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#e5be28';
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#1b1d22';
    for (let i = -256; i < 512; i += 48) {
        g.beginPath();
        g.moveTo(i, 0);
        g.lineTo(i + 24, 0);
        g.lineTo(i + 24 + 256, 256);
        g.lineTo(i + 256, 256);
        g.closePath();
        g.fill();
    }
    return toTexture(c, { srgb: true });
}

/** 程序化街角电线杆商户广告抱箍贴图（如「しずく花店」） */
function createPoleAdWrapTexture(label = 'しずく花店') {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 384;
    const g = c.getContext('2d');
    g.fillStyle = '#f4f0e8';
    g.fillRect(0, 0, 256, 384);
    g.fillStyle = '#5c8a66';
    g.fillRect(0, 0, 256, 62);
    g.fillStyle = '#d46a64';
    g.fillRect(0, 344, 256, 40);
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '800 28px "Noto Sans SC", sans-serif';
    g.fillText('FLOWER', 128, 32);
    g.fillStyle = '#2c3d32';
    g.font = '800 38px "Noto Sans SC", "Yu Gothic", serif';
    const chars = Array.from(label);
    const startY = 104;
    const step = Math.min(46, 224 / Math.max(1, chars.length));
    chars.forEach((ch, idx) => g.fillText(ch, 128, startY + idx * step));
    return toTexture(c, { srgb: true });
}

/** 程序化昭和丸型红邮筒正面徽记贴图（〒 邮徽 + POST + 取集时刻表） */
function createPostboxFrontTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 384;
    const g = c.getContext('2d');
    g.fillStyle = '#c42927';
    g.fillRect(0, 0, 256, 384);
    // 柔和金属烤漆竖向明暗
    const grad = g.createLinearGradient(0, 0, 256, 0);
    grad.addColorStop(0, 'rgba(30,6,6,0.22)');
    grad.addColorStop(0.5, 'rgba(255,210,200,0.08)');
    grad.addColorStop(1, 'rgba(30,6,6,0.22)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 384);
    // 顶部白色 〒 徽记与 POST
    g.fillStyle = '#f8f4ee';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '900 72px "Noto Sans SC", sans-serif';
    g.fillText('〒', 128, 126);
    g.font = '800 26px Georgia, serif';
    g.fillText('POST', 128, 180);
    // 下部嵌框白色时刻表牌
    g.fillStyle = '#f2eee6';
    g.fillRect(66, 222, 124, 112);
    g.strokeStyle = '#383a40';
    g.lineWidth = 4;
    g.strokeRect(66, 222, 124, 112);
    g.fillStyle = '#c42927';
    g.fillRect(68, 224, 120, 24);
    g.fillStyle = '#ffffff';
    g.font = '700 14px sans-serif';
    g.fillText('COLLECTION', 128, 236);
    g.fillStyle = '#2d3138';
    g.font = '600 15px monospace';
    g.fillText('10:30  14:20', 128, 274);
    g.fillText('17:45  --', 128, 304);
    return toTexture(c, { srgb: true });
}

/** 1. 微缩切块底座（含混凝土/土层厚度剖面、倒角边沿与井盖） */
export function buildDioramaBase(opts = {}) {
    const w = opts.width || 12;
    const d = opts.depth || 11;
    const h = opts.thickness || 0.72;
    const group = new THREE.Group();

    // 底部厚切面（混凝土或深色岩土剖面）
    const topMat = new THREE.MeshStandardMaterial({
        color: opts.topColor !== undefined ? opts.topColor : 0x5c616a,
        roughness: 0.88,
        metalness: 0.04,
    });
    const sideMat = new THREE.MeshStandardMaterial({
        color: opts.sideColor !== undefined ? opts.sideColor : 0x45484f,
        roughness: 0.92,
        metalness: 0.02,
    });
    const trimMat = new THREE.MeshStandardMaterial({
        color: opts.trimColor !== undefined ? opts.trimColor : 0x2f3238,
        roughness: 0.94,
    });

    const core = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        [sideMat, sideMat, topMat, trimMat, sideMat, sideMat]
    );
    core.position.y = -h * 0.5;
    core.receiveShadow = true;
    group.add(core);

    // 底座下沿收口倒角层（强化手办底座精致感）
    const plinth = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.12, 0.14, d + 0.12),
        trimMat
    );
    plinth.position.y = -h - 0.07;
    group.add(plinth);

    return group;
}

/** 2. 真实工字钢 H-Beam（独立上下翼缘 + 中央腹板 + 端头螺栓法兰） */
export function buildHBeam(length, opts = {}) {
    const width = opts.width || 0.24;
    const depth = opts.depth || 0.28;
    const flangeT = opts.flangeT || 0.036;
    const webT = opts.webT || 0.028;
    const mat = opts.material || new THREE.MeshStandardMaterial({
        color: opts.color !== undefined ? opts.color : 0x24272c,
        roughness: 0.48,
        metalness: 0.72,
    });

    const g = new THREE.Group();
    const topF = new THREE.Mesh(new THREE.BoxGeometry(length, flangeT, width), mat);
    topF.position.y = depth * 0.5 - flangeT * 0.5;
    topF.castShadow = true;
    topF.receiveShadow = true;

    const botF = new THREE.Mesh(new THREE.BoxGeometry(length, flangeT, width), mat);
    botF.position.y = -depth * 0.5 + flangeT * 0.5;
    botF.castShadow = true;
    botF.receiveShadow = true;

    const web = new THREE.Mesh(new THREE.BoxGeometry(length, depth - flangeT * 2, webT), mat);
    web.castShadow = true;
    web.receiveShadow = true;

    g.add(topF, botF, web);

    // 加强筋肋板
    if (opts.stiffeners) {
        const count = Math.max(2, Math.floor(length / 1.8));
        const stGeo = new THREE.BoxGeometry(0.022, depth - flangeT * 2, width * 0.88);
        for (let i = 1; i < count; i++) {
            const st = new THREE.Mesh(stGeo, mat);
            st.position.x = -length * 0.5 + (length / count) * i;
            g.add(st);
        }
    }
    return g;
}

/** 3. 真实内凹双轨推拉门窗组件（外框 + 双轨错层推拉扇 + 窗帘/内景纵深 + 金属窗台滴水沿） */
export function buildRecessedWindow(opts = {}) {
    const w = opts.width || 1.25;
    const h = opts.height || 1.05;
    const d = opts.depth || 0.16;
    const g = new THREE.Group();

    const frameMat = new THREE.MeshStandardMaterial({
        color: opts.frameColor !== undefined ? opts.frameColor : 0x454b54,
        roughness: 0.48,
        metalness: 0.32,
    });
    const sashMat = new THREE.MeshStandardMaterial({
        color: opts.sashColor !== undefined ? opts.sashColor : 0xcbd0d6,
        roughness: 0.36,
        metalness: 0.52,
    });
    const ft = 0.055;

    // 四周立体外框 + 外挑窗台滴水沿
    const top = new THREE.Mesh(new THREE.BoxGeometry(w, ft, d), frameMat);
    top.position.set(0, h * 0.5 - ft * 0.5, 0);
    const bot = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, ft * 1.22, d + 0.07), frameMat);
    bot.position.set(0, -h * 0.5 + ft * 0.5, 0.025);
    const left = new THREE.Mesh(new THREE.BoxGeometry(ft, h, d), frameMat);
    left.position.set(-w * 0.5 + ft * 0.5, 0, 0);
    const right = new THREE.Mesh(new THREE.BoxGeometry(ft, h, d), frameMat);
    right.position.set(w * 0.5 - ft * 0.5, 0, 0);
    g.add(top, bot, left, right);

    // 双轨错层日式推拉铝窗扇（左扇略靠前，右扇略靠后，真实重叠中梃！）
    const innerW = w - ft * 2;
    const innerH = h - ft * 2;
    const st = 0.026;
    if (w >= 0.85) {
        const sashW = innerW * 0.52;
        for (const side of [-1, 1]) {
            const sz = side < 0 ? 0.018 : -0.012;
            const sx = side * (innerW * 0.24);
            const sTop = new THREE.Mesh(new THREE.BoxGeometry(sashW, st, 0.022), sashMat);
            sTop.position.set(sx, innerH * 0.5 - st * 0.5, sz);
            const sBot = new THREE.Mesh(new THREE.BoxGeometry(sashW, st, 0.022), sashMat);
            sBot.position.set(sx, -innerH * 0.5 + st * 0.5, sz);
            const sL = new THREE.Mesh(new THREE.BoxGeometry(st, innerH, 0.022), sashMat);
            sL.position.set(sx - sashW * 0.5 + st * 0.5, 0, sz);
            const sR = new THREE.Mesh(new THREE.BoxGeometry(st, innerH, 0.022), sashMat);
            sR.position.set(sx + sashW * 0.5 - st * 0.5, 0, sz);
            sTop.userData.noOutline = true;
            sBot.userData.noOutline = true;
            sL.userData.noOutline = true;
            sR.userData.noOutline = true;
            g.add(sTop, sBot, sL, sR);
        }
    } else {
        const mullion = new THREE.Mesh(new THREE.BoxGeometry(ft * 0.55, innerH, d * 0.5), sashMat);
        mullion.position.set(0, 0, -0.006);
        g.add(mullion);
    }

    if (opts.mullionH) {
        const mh = new THREE.Mesh(new THREE.BoxGeometry(innerW, ft * 0.5, d * 0.5), frameMat);
        mh.position.set(0, 0, -0.008);
        g.add(mh);
    }

    // 退入的室内暖光/冷灰背板 + 柔白半透窗帘褶皱（curtains / lit 时呈现真实室内层次！）
    const lit = Boolean(opts.lit);
    const backMat = new THREE.MeshStandardMaterial({
        color: lit ? (opts.litColor || 0xffe4b0) : 0x262e39,
        emissive: lit ? (opts.litColor || 0xffbe68) : 0x000000,
        emissiveIntensity: lit ? (opts.litIntensity || 1.2) : 0,
        roughness: 0.85,
    });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(w - ft * 1.4, h - ft * 1.4), backMat);
    back.position.z = -d * 0.42;
    back.userData.noOutline = true;
    g.add(back);

    if (opts.curtains || (lit && w >= 0.95)) {
        const curtMat = new THREE.MeshStandardMaterial({
            color: 0xf7f1e3,
            emissive: lit ? 0xffe0aa : 0x000000,
            emissiveIntensity: lit ? 0.25 : 0,
            roughness: 0.92,
        });
        const cw = innerW * 0.24;
        for (const side of [-1, 1]) {
            const panel = new THREE.Mesh(new THREE.BoxGeometry(cw, innerH * 0.96, 0.018), curtMat);
            panel.position.set(side * (innerW * 0.5 - cw * 0.46), 0, -d * 0.28);
            panel.userData.noOutline = true;
            g.add(panel);
        }
    }

    // 退入的高反光玻璃面板（暖光窗降低玻璃不透明度，让温暖室内与窗帘清晰透出！）
    const glassMat = new THREE.MeshPhysicalMaterial({
        color: lit ? 0xfff2d8 : 0xa6c4dc,
        transparent: true,
        opacity: lit ? 0.14 : 0.36,
        roughness: 0.06,
        metalness: 0.12,
        reflectivity: 0.92,
        depthWrite: false,
    });
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(w - ft * 1.3, h - ft * 1.3), glassMat);
    glass.position.z = 0.008;
    glass.userData.noOutline = true;
    g.add(glass);

    return g;
}

/** 4. 精工空调室外机（水泥架台垫块 + 橡胶减震脚 + 同心铁丝风网 + 三叶风扇 + 进气格栅 + 穿墙包扎冷媒管） */
export function buildACUnit(opts = {}) {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
        color: opts.color !== undefined ? opts.color : 0xe4e2dc,
        roughness: 0.54,
        metalness: 0.16,
    });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x22262d, roughness: 0.72, metalness: 0.35 });
    const wireMat = new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.42, metalness: 0.65 });
    const concMat = new THREE.MeshStandardMaterial({ color: 0xa2a4a8, roughness: 0.92 });
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0xc2b8a8, roughness: 0.68, metalness: 0.12 });

    // 主机身 (0.76m × 0.50m × 0.30m)，中心 y = 0.02，底面 y = -0.23
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.50, 0.30), bodyMat);
    body.position.y = 0.02;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    // 顶盖微突压边
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.785, 0.032, 0.322), bodyMat);
    lid.position.y = 0.278;
    g.add(lid);

    // 左侧圆形深凹风扇腔 + 3 片宽弦旋叶 + 同心圆铁丝防护网（告别厚黑横条！）
    const cavity = new THREE.Mesh(new THREE.CylinderGeometry(0.186, 0.186, 0.04, 20), darkMat);
    cavity.rotation.x = Math.PI / 2;
    cavity.position.set(-0.14, 0.02, 0.142);
    cavity.userData.noOutline = true;
    const shroudRim = new THREE.Mesh(new THREE.TorusGeometry(0.188, 0.011, 6, 20), bodyMat);
    shroudRim.position.set(-0.14, 0.02, 0.155);
    shroudRim.userData.noOutline = true;
    g.add(cavity, shroudRim);

    const fanHub = new THREE.Group();
    fanHub.position.set(-0.14, 0.02, 0.152);
    const hubCap = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.038, 0.016, 10), wireMat);
    hubCap.rotation.x = Math.PI / 2;
    hubCap.userData.noOutline = true;
    fanHub.add(hubCap);
    const bladeGeo = new THREE.BoxGeometry(0.062, 0.145, 0.008);
    const bladeMat = new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.55 });
    for (let i = 0; i < 3; i++) {
        const b = new THREE.Mesh(bladeGeo, bladeMat);
        const ang = (i / 3) * Math.PI * 2;
        b.position.set(Math.cos(ang) * 0.082, Math.sin(ang) * 0.082, 0);
        b.rotation.z = ang + 0.38;
        b.userData.noOutline = true;
        fanHub.add(b);
    }
    g.add(fanHub);

    // 同心铁丝防护罩（3 圈细环 + 2 条十字拉丝）
    for (const r of [0.068, 0.122, 0.172]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.0045, 5, 20), wireMat);
        ring.position.set(-0.14, 0.02, 0.166);
        ring.userData.noOutline = true;
        g.add(ring);
    }
    for (const rotZ of [0, Math.PI / 2]) {
        const cross = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.007, 0.007), wireMat);
        cross.position.set(-0.14, 0.02, 0.167);
        cross.rotation.z = rotZ;
        cross.userData.noOutline = true;
        g.add(cross);
    }

    // 右侧压筋面板、品牌蓝白小铭牌 & 侧边阀门检修盒
    const badge = new THREE.Mesh(
        new THREE.BoxGeometry(0.13, 0.032, 0.01),
        new THREE.MeshStandardMaterial({ color: 0x2e648c, roughness: 0.4 })
    );
    badge.position.set(0.21, 0.15, 0.153);
    const valveBox = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.16, 0.12), bodyMat);
    valveBox.position.set(0.39, -0.09, -0.02);
    g.add(badge, valveBox);

    // L 型墙架 或 双水泥块垫台+橡胶脚（精确落底 y = -0.30，放入 y=0.30 处 100% 严丝贴地！）
    if (opts.wallMount) {
        const brkMat = new THREE.MeshStandardMaterial({ color: 0x565c66, roughness: 0.6, metalness: 0.55 });
        for (const sx of [-0.26, 0.26]) {
            const hBar = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.03, 0.34), brkMat);
            hBar.position.set(sx, -0.245, -0.02);
            const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.38, 0.03), brkMat);
            vBar.position.set(sx, -0.08, -0.175);
            g.add(hBar, vBar);
        }
    } else {
        for (const sx of [-0.26, 0.26]) {
            const rubber = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.024, 0.28), darkMat);
            rubber.position.set(sx, -0.242, 0);
            const block = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.048, 0.34), concMat);
            block.position.set(sx, -0.276, 0);
            block.receiveShadow = true;
            g.add(rubber, block);
        }
    }

    // 侧面包扎制冷铜管束 + 穿墙圆盖（精准拐入后方墙面 z = -0.24！）
    const pipeCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.40, -0.10, -0.02),
        new THREE.Vector3(0.48, -0.13, -0.06),
        new THREE.Vector3(0.49, 0.04, -0.14),
        new THREE.Vector3(0.46, 0.26, -0.22),
    ]);
    const pipe = new THREE.Mesh(new THREE.TubeGeometry(pipeCurve, 14, 0.022, 7, false), pipeMat);
    pipe.userData.noOutline = true;
    const wallCap = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.024, 10), bodyMat);
    wallCap.rotation.x = Math.PI / 2;
    wallCap.position.set(0.46, 0.26, -0.23);
    wallCap.userData.noOutline = true;
    g.add(pipe, wallCap);

    g.userData.fanHub = fanHub;
    return g;
}

/** 5. 精工日式混凝土电线杆（水泥做旧杆身 + 地脚护圈 + 装柱钢箍 + 叠片瓷瓶 + 16翅片柱上变压器+高压套管跳线 + 流线型鹅颈路灯 + 支线拉索！） */
export function buildUtilityPole(opts = {}) {
    const height = opts.height || 6.4;
    const g = new THREE.Group();
    g.name = 'asset_utility_pole';

    const baseHex = opts.poleColor !== undefined
        ? `#${opts.poleColor.toString(16).padStart(6, '0')}`
        : '#a6aab0';
    const poleMat = new THREE.MeshStandardMaterial({
        map: createConcretePoleTexture(baseHex),
        roughness: 0.88,
        metalness: 0.04,
    });
    const steelMat = new THREE.MeshStandardMaterial({
        color: 0x4b515c,
        roughness: 0.48,
        metalness: 0.68,
    });
    const alumMat = new THREE.MeshStandardMaterial({
        color: 0xc8ced6,
        roughness: 0.34,
        metalness: 0.72,
    });
    const ceramicMat = new THREE.MeshStandardMaterial({
        color: 0xf0eee8,
        roughness: 0.20,
        metalness: 0.08,
    });
    const cableMat = new THREE.MeshStandardMaterial({
        color: 0x1c2026,
        roughness: 0.72,
    });

    const rTop = 0.082;
    const rBot = 0.138;
    const rAt = (y) => rBot + (rTop - rBot) * Math.max(0, Math.min(1, y / height));

    // 锥形预制水泥杆身（24 边光滑圆柱，夹角 15° < 25° 描边阈值，彻底告别棱柱竖条纹！）
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, height, 24), poleMat);
    pole.position.y = height * 0.5;
    pole.castShadow = true;
    pole.receiveShadow = true;
    const baseCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.172, 0.065, 24), poleMat);
    baseCollar.position.y = 0.032;
    const topCap = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.086, 0.055, 20), steelMat);
    topCap.position.y = height + 0.025;
    const conduitCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-(rAt(0.08) + 0.018), 0.08, -0.02),
        new THREE.Vector3(-(rAt(height * 0.86) + 0.018), height * 0.86, -0.02),
    ]);
    const riserConduit = new THREE.Mesh(new THREE.TubeGeometry(conduitCurve, 6, 0.014, 6, false), steelMat);
    riserConduit.userData.noOutline = true;
    const jBox = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 0.11), steelMat);
    jBox.position.set(-(rAt(3.18) + 0.068), 3.18, -0.02);
    const numTag = new THREE.Mesh(
        new THREE.BoxGeometry(0.062, 0.18, 0.014),
        new THREE.MeshStandardMaterial({ color: 0xe8e4d4, roughness: 0.52 })
    );
    numTag.position.set(0, 2.02, rAt(2.02) + 0.008);
    numTag.userData.noOutline = true;
    g.add(pole, baseCollar, topCap, riserConduit, jBox, numTag, buildContactShadow(0.55, 0.55, 0.46));

    // 底部斜纹黄黑反光警示缠带 + 上下不锈钢卡箍（严格按锥度外扩 +0.005m/+0.009m，彻底零 Z-fighting！）
    if (opts.hazardWrap !== false) {
        const hazH = opts.hazardHeight || 0.86;
        const hazTop = 0.03 + hazH;
        const hazTex = opts.weatheredHazard ? createWeatheredHazardTex() : createHazardStripeTexture();
        if (opts.hazardHeight && opts.hazardHeight > 1.05) {
            hazTex.wrapS = THREE.RepeatWrapping;
            hazTex.wrapT = THREE.RepeatWrapping;
            hazTex.repeat.set(1, Math.round(hazH / 0.65));
        }
        const hazardMat = new THREE.MeshStandardMaterial({ map: hazTex, roughness: opts.weatheredHazard ? 0.62 : 0.48 });
        const hazardSleeve = new THREE.Mesh(
            new THREE.CylinderGeometry(rAt(hazTop) + 0.005, rAt(0.03) + 0.005, hazH, 24, 1, true),
            hazardMat
        );
        hazardSleeve.position.y = 0.03 + hazH * 0.5;
        hazardSleeve.userData.noOutline = true;
        g.add(hazardSleeve);
        for (const by of [0.05, hazTop]) {
            const rb = rAt(by) + 0.009;
            const band = new THREE.Mesh(new THREE.CylinderGeometry(rb, rb, 0.024, 24), alumMat);
            band.position.y = by;
            band.userData.noOutline = true;
            g.add(band);
        }
    }

    // 雨夜旧站电线杆抱柱竖向地址铁牌（「熊野町 300m」：160° 弧形搪瓷铁片紧贴柱身正面，u=0.5 严格朝向 +Z 再按 townPlateRotY 对准道路/镜头！）
    if (opts.townPlate) {
        const tpBot = opts.townPlateY !== undefined ? opts.townPlateY : 1.44;
        const tpH = 0.80;
        const tpTop = tpBot + tpH;
        const tpMat = new THREE.MeshStandardMaterial({
            map: createPoleTownPlateTexture(),
            roughness: 0.56,
            metalness: 0.16,
            side: THREE.DoubleSide,
        });
        const tpSleeve = new THREE.Mesh(
            new THREE.CylinderGeometry(rAt(tpTop) + 0.008, rAt(tpBot) + 0.008, tpH, 16, 1, true, -1.25, 2.50),
            tpMat
        );
        tpSleeve.position.y = tpBot + tpH * 0.5;
        tpSleeve.rotation.y = opts.townPlateRotY !== undefined ? opts.townPlateRotY : 1.15;
        tpSleeve.userData.noOutline = true;
        g.add(tpSleeve);
        for (const by of [tpBot + 0.02, tpTop - 0.02]) {
            const rb = rAt(by) + 0.011;
            const band = new THREE.Mesh(new THREE.CylinderGeometry(rb, rb, 0.024, 24), steelMat);
            band.position.y = by;
            band.userData.noOutline = true;
            g.add(band);
        }
    }

    // 商户竖向广告包箍（带上下不锈钢抱箍，严格按锥度贴合零 Z-fighting！）
    if (opts.shopWrap) {
        const adMat = new THREE.MeshStandardMaterial({ map: createPoleAdWrapTexture(opts.shopWrap), roughness: 0.44 });
        const adSleeve = new THREE.Mesh(
            new THREE.CylinderGeometry(rAt(1.85) + 0.005, rAt(1.11) + 0.005, 0.74, 24, 1, true),
            adMat
        );
        adSleeve.position.y = 1.48;
        adSleeve.rotation.y = opts.shopWrapRotY !== undefined ? opts.shopWrapRotY : 0.45;
        adSleeve.userData.noOutline = true;
        g.add(adSleeve);
        for (const by of [1.11, 1.85]) {
            const rb = rAt(by) + 0.009;
            const band = new THREE.Mesh(new THREE.CylinderGeometry(rb, rb, 0.024, 24), alumMat);
            band.position.y = by;
            band.userData.noOutline = true;
            g.add(band);
        }
    }

    // 左侧斜向防风拉索 + 底部黄黑支线保护管（支線ガード，复刻 frame_005 左电线杆！）
    if (opts.guyWire) {
        const gwDir = opts.guyWireDir || [-1.05, 0, -0.35];
        const pTop = new THREE.Vector3(0, height - 1.45, 0);
        const pBot = new THREE.Vector3(gwDir[0], 0, gwDir[2]);
        const pMid = pBot.clone().lerp(pTop, 0.24);
        const wireCurve = new THREE.CatmullRomCurve3([pTop, pMid, pBot]);
        const gwMesh = new THREE.Mesh(new THREE.TubeGeometry(wireCurve, 10, 0.009, 5, false), steelMat);
        gwMesh.userData.noOutline = true;
        const guardCurve = new THREE.CatmullRomCurve3([pMid, pBot]);
        const guardMesh = new THREE.Mesh(
            new THREE.TubeGeometry(guardCurve, 8, 0.026, 8, false),
            new THREE.MeshStandardMaterial({ map: createHazardStripeTexture(), roughness: 0.52 })
        );
        guardMesh.userData.noOutline = true;
        g.add(gwMesh, guardMesh);
    }

    // 电线杆攀爬足场螺栓（交错铁脚钉）
    for (let si = 0; si < 7; si++) {
        const sy = 2.15 + si * 0.48;
        const side = si % 2 === 0 ? 1 : -1;
        const bolt = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.015, 0.015), steelMat);
        bolt.position.set(side * 0.115, sy, 0);
        bolt.userData.noOutline = true;
        g.add(bolt);
    }

    // 顶部双层金属横担 + 抱杆钢箍 + V 型斜撑 + 双层叠片瓷瓶绝缘子（ピンがいし）
    const wireAnchors = [];
    const armLevels = [height - 0.35, height - 1.12];
    const armRotY = opts.armRotY || 0;
    for (let li = 0; li < armLevels.length; li++) {
        const y = armLevels[li];
        const armW = li === 0 ? 1.48 : 1.14;
        const armGroup = new THREE.Group();
        armGroup.position.y = y;
        armGroup.rotation.y = armRotY;

        const rArm = rAt(y) + 0.010;
        const armBand = new THREE.Mesh(new THREE.CylinderGeometry(rArm, rArm, 0.075, 20), steelMat);
        armBand.userData.noOutline = true;
        const bar = new THREE.Mesh(new THREE.BoxGeometry(armW, 0.056, 0.058), steelMat);
        bar.position.z = 0.06;
        armGroup.add(armBand, bar);

        for (const s of [-1, 1]) {
            const strut = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.024, 0.024), steelMat);
            strut.position.set(s * 0.24, -0.18, 0.04);
            strut.rotation.z = s * 0.68;
            armGroup.add(strut);
        }
        const rStrut = rAt(y - 0.35) + 0.010;
        const strutBand = new THREE.Mesh(new THREE.CylinderGeometry(rStrut, rStrut, 0.045, 20), steelMat);
        strutBand.position.y = -0.35;
        strutBand.userData.noOutline = true;
        armGroup.add(strutBand);

        const pins = li === 0 ? [-0.62, -0.24, 0.24, 0.62] : [-0.46, 0.46];
        for (const px of pins) {
            const pinStem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.11, 6), steelMat);
            pinStem.position.set(px, 0.06, 0.06);
            // 双层叠片瓷瓶伞裙
            const skirtBot = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.048, 0.034, 10), ceramicMat);
            skirtBot.position.set(px, 0.075, 0.06);
            const skirtTop = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.042, 0.034, 10), ceramicMat);
            skirtTop.position.set(px, 0.108, 0.06);
            pinStem.userData.noOutline = true;
            skirtBot.userData.noOutline = true;
            skirtTop.userData.noOutline = true;
            armGroup.add(pinStem, skirtBot, skirtTop);

            const localPt = new THREE.Vector3(px, 0.125, 0.06).applyAxisAngle(new THREE.Vector3(0, 1, 0), armRotY);
            localPt.y += y;
            wireAnchors.push(localPt);
        }
        g.add(armGroup);
    }

    // 精工日式柱上变压器（24 边光滑主桶 + 14 道立体镀锌散热翅片 + 双斜角高压瓷套管 + 弯曲跳线电缆 + 精准抱杆钢箍！）
    if (opts.transformer) {
        const trY = height - 1.65;
        const trGroup = new THREE.Group();
        trGroup.position.set(0.32, trY, 0.04);
        const trMat = new THREE.MeshStandardMaterial({ color: 0x8d96a2, roughness: 0.46, metalness: 0.46 });
        const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.66, 24), trMat);
        drum.castShadow = true;
        trGroup.add(drum);
        for (let fi = 0; fi < 14; fi++) {
            const a = (fi / 14) * Math.PI * 2;
            const fin = new THREE.Mesh(new THREE.BoxGeometry(0.013, 0.56, 0.042), alumMat);
            fin.position.set(Math.cos(a) * 0.215, 0, Math.sin(a) * 0.215);
            fin.rotation.y = -a + Math.PI / 2;
            fin.userData.noOutline = true;
            trGroup.add(fin);
        }
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.242, 0.238, 0.048, 24), steelMat);
        cap.position.y = 0.345;
        const botRim = new THREE.Mesh(new THREE.CylinderGeometry(0.232, 0.232, 0.032, 24), steelMat);
        botRim.position.y = -0.335;
        trGroup.add(cap, botRim);

        // 顶部 2 枚斜伸白瓷高压套管（がいしブッシング）+ 弯曲黑色高压跳线直连横担！
        for (const bx of [-0.07, 0.07]) {
            const bush = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.026, 0.15, 10), ceramicMat);
            bush.position.set(bx, 0.42, -0.02);
            bush.rotation.z = -bx * 2.2;
            bush.userData.noOutline = true;
            const jCurve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(bx * 1.3, 0.48, -0.02),
                new THREE.Vector3(bx * 1.8 - 0.14, 0.64, -0.10),
                new THREE.Vector3(-0.30, 0.55, -0.04),
            ]);
            const jWire = new THREE.Mesh(new THREE.TubeGeometry(jCurve, 10, 0.009, 5, false), cableMat);
            jWire.userData.noOutline = true;
            trGroup.add(bush, jWire);
        }

        // 双抱杆钢箍固定架（半径随电线杆锥度精确计算，零 Z-fighting！）
        for (const my of [0.16, -0.18]) {
            const mount = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.048, 0.10), steelMat);
            mount.position.set(-0.18, my, 0);
            const rBand = rAt(trY + my) + 0.010;
            const pBand = new THREE.Mesh(new THREE.CylinderGeometry(rBand, rBand, 0.055, 20), steelMat);
            pBand.position.set(-0.32, my, -0.04);
            pBand.userData.noOutline = true;
            trGroup.add(mount, pBand);
        }
        g.add(trGroup);
    }

    // 道路凸面反光镜（カーブミラー：钢箍抱杆 + 顶部正上方橙色弧形防雨遮阳罩 + 天空街景高反光球面镜！）
    if (opts.convexMirror) {
        const mirDir = opts.mirrorAngle || 0.6;
        const mGroup = new THREE.Group();
        mGroup.position.y = 2.68;
        mGroup.rotation.y = mirDir;
        const rClamp = rAt(2.68) + 0.010;
        const clamp = new THREE.Mesh(new THREE.CylinderGeometry(rClamp, rClamp, 0.09, 20), steelMat);
        clamp.userData.noOutline = true;
        const mArm = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.44, 10), steelMat);
        mArm.rotation.z = Math.PI / 2;
        mArm.position.x = 0.22;
        const orangeMat = new THREE.MeshStandardMaterial({ color: 0xdd6b24, roughness: 0.42, metalness: 0.16 });
        const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.285, 0.285, 0.065, 24), orangeMat);
        rim.rotation.z = Math.PI / 2;
        rim.position.set(0.42, 0, 0);
        // 顶部正上方半圆橙色防雨遮檐（theta=PI/2 绕 Z 转 +90° 后严格指向 +Y 正上方！）
        const hood = new THREE.Mesh(
            new THREE.CylinderGeometry(0.298, 0.298, 0.145, 20, 1, true, Math.PI * 0.05, Math.PI * 0.90),
            orangeMat
        );
        hood.rotation.z = Math.PI / 2;
        hood.position.set(0.46, 0, 0);
        hood.material.side = THREE.DoubleSide;
        hood.userData.noOutline = true;
        // 高光球面凸镜
        const cMir = document.createElement('canvas');
        cMir.width = 128;
        cMir.height = 128;
        const gMir = cMir.getContext('2d');
        const grMir = gMir.createLinearGradient(0, 0, 0, 128);
        grMir.addColorStop(0, '#b8d8f2');
        grMir.addColorStop(0.48, '#e8f4ff');
        grMir.addColorStop(0.55, '#6e7682');
        grMir.addColorStop(1, '#3d434e');
        gMir.fillStyle = grMir;
        gMir.fillRect(0, 0, 128, 128);
        gMir.fillStyle = 'rgba(255,255,255,0.65)';
        gMir.beginPath(); gMir.ellipse(42, 34, 22, 11, -0.45, 0, Math.PI * 2); gMir.fill();
        const mirrorFace = new THREE.Mesh(
            new THREE.SphereGeometry(0.258, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.40),
            new THREE.MeshStandardMaterial({
                map: toTexture(cMir, { srgb: true }),
                roughness: 0.05,
                metalness: 0.78,
                envMapIntensity: 1.8,
            })
        );
        mirrorFace.rotation.z = -Math.PI / 2;
        mirrorFace.position.set(0.415, 0, 0);
        mirrorFace.userData.noOutline = true;
        mGroup.add(clamp, mArm, rim, hood, mirrorFace);
        g.add(mGroup);
    }

    // 实体 3D 交通标志牌（按锥度外扩抱箍零 Z-fighting + 悬臂支架 + 有厚度的铝板背壳 + 正面规制标牌 + 下方 ZONE 30 辅助牌！）
    if (opts.signKind) {
        const sGroup = new THREE.Group();
        sGroup.position.set(0, 2.38, 0);
        sGroup.rotation.y = opts.signRotY || 0;

        for (const cy of [0.10, -0.10, -0.34]) {
            const rb = rAt(2.38 + cy) + 0.010;
            const band = new THREE.Mesh(new THREE.CylinderGeometry(rb, rb, 0.028, 20), steelMat);
            band.position.y = cy;
            band.userData.noOutline = true;
            sGroup.add(band);
        }
        const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.036, 0.036), steelMat);
        bracket.position.set(0.18, 0, 0.06);
        const backRail = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.42, 0.028), steelMat);
        backRail.position.set(0.30, -0.12, 0.08);
        sGroup.add(bracket, backRail);

        const sTex = createTrafficSignTexture(opts.signKind);
        if (opts.signKind === 'speed30') {
            const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.022, 28), alumMat);
            disc.rotation.x = Math.PI / 2;
            disc.position.set(0.30, 0, 0.105);
            disc.castShadow = true;
            const face = new THREE.Mesh(
                new THREE.CircleGeometry(0.236, 28),
                new THREE.MeshStandardMaterial({ map: sTex, roughness: 0.34, metalness: 0.14 })
            );
            face.position.set(0.30, 0, 0.118);
            face.userData.noOutline = true;

            const subPlate = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.145, 0.018), [
                alumMat, alumMat, alumMat, alumMat,
                new THREE.MeshStandardMaterial({ map: createTrafficSubSignTexture(), roughness: 0.38 }),
                alumMat,
            ]);
            subPlate.position.set(0.30, -0.34, 0.105);
            const subBrk = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.028, 0.028), steelMat);
            subBrk.position.set(0.16, -0.34, 0.06);
            sGroup.add(disc, face, subPlate, subBrk);
        } else {
            const plate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.022), alumMat);
            plate.position.set(0.30, 0, 0.105);
            const face = new THREE.Mesh(
                new THREE.PlaneGeometry(0.45, 0.45),
                new THREE.MeshStandardMaterial({ map: sTex, transparent: true, roughness: 0.36 })
            );
            face.position.set(0.30, 0, 0.118);
            face.userData.noOutline = true;
            sGroup.add(plate, face);
        }
        g.add(sGroup);
    }

    // 悬臂日式流线型防犯路灯（精准抱箍 + 银铝鹅颈臂 + 中银灰流线型水滴灯罩 + 乳白半圆亚克力灯面，在浅蓝天光下清晰立体！）
    let lampLight = null;
    if (opts.streetLamp) {
        const lampDir = opts.lampAngle || 0;
        const lampY = height - 2.35;
        const lGroup = new THREE.Group();
        lGroup.position.y = lampY;
        lGroup.rotation.y = lampDir;

        const rLamp = rAt(lampY) + 0.010;
        const lBand = new THREE.Mesh(new THREE.CylinderGeometry(rLamp, rLamp, 0.07, 20), steelMat);
        lBand.userData.noOutline = true;
        const armCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(rLamp - 0.02, 0, 0),
            new THREE.Vector3(0.48, 0.24, 0),
            new THREE.Vector3(1.06, 0.34, 0),
        ]);
        const armMesh = new THREE.Mesh(new THREE.TubeGeometry(armCurve, 14, 0.022, 8, false), steelMat);
        armMesh.userData.noOutline = true;
        const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.12, 10), steelMat);
        collar.rotation.z = Math.PI / 2;
        collar.position.set(1.00, 0.34, 0);
        lGroup.add(lBand, armMesh, collar);

        const hoodMat = new THREE.MeshStandardMaterial({ color: 0x7c8694, roughness: 0.34, metalness: 0.48 });
        const hood = new THREE.Mesh(new THREE.SphereGeometry(0.145, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.52), hoodMat);
        hood.scale.set(1.60, 0.56, 0.76);
        hood.position.set(1.18, 0.33, 0);
        lGroup.add(hood);

        const bulbColor = opts.lampColor || 0xffcc78;
        const bulbMat = opts.lampLit && opts.hdrLamp
            ? new THREE.MeshBasicMaterial({
                color: new THREE.Color(bulbColor).multiplyScalar(opts.hdrLampScale || 3.4),
                toneMapped: false,
            })
            : new THREE.MeshBasicMaterial({ color: opts.lampLit ? bulbColor : 0xf4f7fb });
        const bulb = new THREE.Mesh(
            new THREE.SphereGeometry(0.115, 12, 8, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
            bulbMat
        );
        bulb.scale.set(1.45, 0.46, 0.64);
        bulb.position.set(1.18, 0.33, 0);
        bulb.userData.noOutline = true;
        lGroup.add(bulb);

        if (opts.lampLit) {
            if (!opts.noPointLight) {
                lampLight = new THREE.PointLight(bulbColor, opts.lampIntensity || 11.5, opts.lampDistance || 10.5, opts.lampDecay || 1.85);
                lampLight.position.set(1.18, 0.15, 0);
                lGroup.add(lampLight);
            }

            // HDR 管线模式下由真实光学 Bloom 生成丝滑灯晕，降低叠加假光锥透明度避免糊雾！
            const glowScale = opts.hdrLamp ? 0.82 : 1.35;
            const glowSp = new THREE.Sprite(new THREE.SpriteMaterial({
                map: createSoftGlowTexture('rgba(255,222,158,0.88)', 'rgba(255,172,82,0)'),
                transparent: true,
                opacity: opts.hdrLamp ? 0.55 : 0.92,
                blending: THREE.AdditiveBlending,
                depthWrite: false,
            }));
            glowSp.position.set(1.18, 0.26, 0);
            glowSp.scale.set(glowScale, glowScale, 1);
            lGroup.add(glowSp);

            const coneOpacity = opts.coneOpacity !== undefined ? opts.coneOpacity : (opts.hdrLamp ? 0.20 : 0.42);
            if (coneOpacity > 0.01) {
                const coneSp = new THREE.Sprite(new THREE.SpriteMaterial({
                    map: createLightConeTexture(opts.coneRgb || '255, 206, 132'),
                    transparent: true,
                    opacity: coneOpacity,
                    blending: THREE.AdditiveBlending,
                    depthWrite: false,
                }));
                coneSp.position.set(1.18, -1.35, 0);
                coneSp.scale.set(2.8, 3.1, 1);
                lGroup.add(coneSp);
            }
        }
        g.add(lGroup);
    }

    g.userData.wireAnchors = wireAnchors;
    g.userData.lampLight = lampLight;
    return g;
}

/** 6. 悬链线架空电线组（真实重力自然下垂，返回可微风轻晃的网格列表） */
export function buildCatenaryWires(pairs, opts = {}) {
    const g = new THREE.Group();
    const radius = opts.radius || 0.012;
    const mat = new THREE.MeshBasicMaterial({
        color: opts.color !== undefined ? opts.color : 0x1a1d22,
    });
    const animated = [];

    for (const pair of pairs) {
        const a = pair.a;
        const b = pair.b;
        const sag = pair.sag !== undefined ? pair.sag : 0.42;
        const mid1 = new THREE.Vector3().lerpVectors(a, b, 0.25);
        const mid2 = new THREE.Vector3().lerpVectors(a, b, 0.5);
        const mid3 = new THREE.Vector3().lerpVectors(a, b, 0.75);
        mid1.y -= sag * 0.72;
        mid2.y -= sag;
        mid3.y -= sag * 0.72;
        const curve = new THREE.CatmullRomCurve3([a, mid1, mid2, mid3, b]);
        const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, radius, 4, false), mat);
        mesh.userData.noOutline = true;
        g.add(mesh);
        animated.push(mesh);
    }
    g.userData.wires = animated;
    return g;
}

/** 7. 精工发光自动贩卖机（带真实内凹玻璃橱窗 + 实例化立体饮料瓶罐阵列） */
export function buildVendingMachine(opts = {}) {
    const g = new THREE.Group();
    const w = opts.width || 1.02;
    const h = opts.height || 1.84;
    const d = opts.depth || 0.62;
    const lit = Boolean(opts.lit);

    const sideMat = new THREE.MeshStandardMaterial({
        color: opts.sideColor !== undefined ? opts.sideColor : (opts.accentColor || 0xd63434),
        roughness: 0.48,
        metalness: 0.22,
    });
    const frontTex = createVendingFrontTexture({
        pixel: opts.pixel,
        lit,
        bodyColor: opts.bodyColor || '#f2f3f5',
        accentColor: opts.accentHex || '#d63434',
        banner: opts.banner || '110円 DRINKS',
    });
    const frontMat = new THREE.MeshStandardMaterial({
        map: frontTex,
        emissiveMap: lit ? frontTex : null,
        emissive: lit ? new THREE.Color(opts.hdrGlow ? 0xf5f8ff : 0xfff1dc) : new THREE.Color(0x000000),
        emissiveIntensity: lit ? (opts.emissiveIntensity || (opts.hdrGlow ? 1.55 : 0.92)) : 0,
        roughness: 0.32,
        metalness: 0.12,
    });

    // 主机身
    const body = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        [sideMat, sideMat, sideMat, sideMat, frontMat, sideMat]
    );
    body.position.y = h * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    // 立体凸出橱窗框与玻璃
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x2a2e35, roughness: 0.5, metalness: 0.45 });
    const winFrame = new THREE.Mesh(new THREE.BoxGeometry(w * 0.90, h * 0.44, 0.045), rimMat);
    winFrame.position.set(0, h * 0.65, d * 0.5 + 0.01);
    g.add(winFrame);

    // 橱窗内的立体 InstancedMesh 饮料罐阵列
    const canGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.11, 8);
    const canMat = new THREE.MeshStandardMaterial({
        roughness: 0.28,
        metalness: 0.35,
        emissive: lit ? new THREE.Color(0x282018) : new THREE.Color(0x000000),
    });
    const cans = new THREE.InstancedMesh(canGeo, canMat, 18);
    const dummy = new THREE.Object3D();
    const canCols = [0xe04238, 0x3686d8, 0x4ca858, 0xf2ba32, 0xe87b36, 0x805ec0];
    let idx = 0;
    for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 6; c++) {
            dummy.position.set(
                -w * 0.34 + c * (w * 0.136),
                h * 0.49 + r * (h * 0.145),
                d * 0.5 + 0.018
            );
            dummy.updateMatrix();
            cans.setMatrixAt(idx, dummy.matrix);
            cans.setColorAt(idx, new THREE.Color(canCols[(r * 4 + c) % canCols.length]));
            idx++;
        }
    }
    cans.instanceMatrix.needsUpdate = true;
    if (cans.instanceColor) cans.instanceColor.needsUpdate = true;
    g.add(cans);

    const glass = new THREE.Mesh(
        new THREE.PlaneGeometry(w * 0.84, h * 0.40),
        new THREE.MeshPhysicalMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.22,
            roughness: 0.06,
            metalness: 0.08,
            depthWrite: false,
        })
    );
    glass.position.set(0, h * 0.65, d * 0.5 + 0.042);
    glass.userData.noOutline = true;
    g.add(glass);

    // 夜晚贩卖机真实外溢点光源
    let glowLight = null;
    if (lit && opts.withLight) {
        glowLight = new THREE.PointLight(0xffead6, opts.lightIntensity || 6.5, 6.2, 1.8);
        glowLight.position.set(0, h * 0.62, d * 0.5 + 0.45);
        g.add(glowLight);
    }

    g.userData.glowLight = glowLight;
    g.userData.frontMat = frontMat;
    return g;
}

/** 8. 日式经典昭和丸型红邮筒（丸型ポスト：阶梯铸铁底座 + 〒 徽记与取集时刻表 + 遮雨投递口 + 圆穹顶纽） */
export function buildPostbox() {
    const g = new THREE.Group();
    g.name = 'asset_showa_postbox';
    const redMat = new THREE.MeshStandardMaterial({ color: 0xc42927, roughness: 0.34, metalness: 0.30 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x2a2d34, roughness: 0.62, metalness: 0.42 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x7a7e84, roughness: 0.90 });

    // 阶梯水泥底座 + 铸铁裙座 + 缩腰柱脚 + 法兰盘
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.23, 0.07, 12), stoneMat);
    plinth.position.y = 0.035;
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.185, 0.10, 12), darkMat);
    skirt.position.y = 0.12;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.098, 0.38, 12), darkMat);
    stem.position.y = 0.36;
    const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.17, 0.055, 16), redMat);
    flange.position.y = 0.565;

    // 铸铁红邮筒主身 + 装饰铸环 + 贴合弧面的 〒 与时刻表牌
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.192, 0.192, 0.65, 18), redMat);
    body.position.y = 0.915;
    body.castShadow = true;
    for (const ry of [0.62, 1.18]) {
        const mold = new THREE.Mesh(new THREE.TorusGeometry(0.195, 0.012, 6, 18), redMat);
        mold.rotation.x = Math.PI / 2;
        mold.position.y = ry;
        mold.userData.noOutline = true;
        g.add(mold);
    }

    const frontDecal = new THREE.Mesh(
        new THREE.CylinderGeometry(0.197, 0.197, 0.46, 14, 1, true, -0.68, 1.36),
        new THREE.MeshStandardMaterial({ map: createPostboxFrontTexture(), roughness: 0.36, metalness: 0.18 })
    );
    frontDecal.position.y = 0.86;
    frontDecal.userData.noOutline = true;

    // 阶梯檐口 + 铸铁圆穹顶 + 顶部小球纽
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.228, 0.048, 18), redMat);
    rim.position.y = 1.255;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.205, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.48), redMat);
    dome.position.y = 1.265;
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), redMat);
    finial.position.y = 1.47;
    finial.userData.noOutline = true;

    // 弧形防雨投递口遮檐 + 深凹黑投信口
    const slotHood = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.068, 0.088), redMat);
    slotHood.position.set(0, 1.12, 0.195);
    const slotVisor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.018, 0.098), redMat);
    slotVisor.position.set(0, 1.158, 0.205);
    slotVisor.rotation.x = 0.24;
    const slotHole = new THREE.Mesh(new THREE.BoxGeometry(0.175, 0.026, 0.022), darkMat);
    slotHole.position.set(0, 1.106, 0.232);
    slotHole.userData.noOutline = true;

    g.add(plinth, skirt, stem, flange, body, frontDecal, rim, dome, finial, slotHood, slotVisor, slotHole, buildContactShadow(0.62, 0.62, 0.46));
    return g;
}

/** 9. 红白人行道护栏与反光锥组件 */
export function buildTrafficCone() {
    const g = new THREE.Group();
    const orangeMat = new THREE.MeshStandardMaterial({ color: 0xe64d36, roughness: 0.45 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f5f7, roughness: 0.35 });
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x2a2d34, roughness: 0.78 });

    const base = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.045, 0.34), baseMat);
    base.position.y = 0.022;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.125, 0.60, 10), orangeMat);
    cone.position.y = 0.34;
    cone.castShadow = true;
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.085, 0.13, 10), whiteMat);
    stripe.position.y = 0.38;
    stripe.userData.noOutline = true;

    g.add(base, cone, stripe);
    return g;
}

export function buildPedestrianRail(length = 1.8, opts = {}) {
    const g = new THREE.Group();
    const h = opts.height || 0.82;
    const mat = new THREE.MeshStandardMaterial({
        color: opts.color !== undefined ? opts.color : 0xebeef2,
        roughness: 0.42,
        metalness: 0.38,
    });
    const accentMat = new THREE.MeshStandardMaterial({
        color: opts.accentColor !== undefined ? opts.accentColor : 0xd43b35,
        roughness: 0.45,
    });

    const half = length * 0.5;
    const rBend = Math.min(0.11, h * 0.25);

    // 若为日式弧弯 U 型街边护栏（圆角弯管过渡 + 地脚法兰盘 + 黄色反光小牌，复刻 frame_005！）
    if (opts.rounded && length >= 1.0) {
        const pipePts = [
            new THREE.Vector3(-half, 0, 0),
            new THREE.Vector3(-half, h - rBend, 0),
            new THREE.Vector3(-half + rBend * 0.30, h - rBend * 0.26, 0),
            new THREE.Vector3(-half + rBend, h, 0),
            new THREE.Vector3(half - rBend, h, 0),
            new THREE.Vector3(half - rBend * 0.30, h - rBend * 0.26, 0),
            new THREE.Vector3(half, h - rBend, 0),
            new THREE.Vector3(half, 0, 0),
        ];
        const topU = new THREE.Mesh(
            new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pipePts, false, 'catmullrom', 0.18), 28, 0.024, 8, false),
            opts.redWhite ? accentMat : mat
        );
        topU.castShadow = true;
        g.add(topU);

        const midPostCount = Math.max(1, Math.round(length / 0.95) - 1);
        for (let i = 1; i <= midPostCount; i++) {
            const px = -half + (length / (midPostCount + 1)) * i;
            const post = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, h, 8), mat);
            post.position.set(px, h * 0.5, 0);
            post.castShadow = true;
            const baseFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.048, 0.022, 8), mat);
            baseFlange.position.set(px, 0.011, 0);
            baseFlange.userData.noOutline = true;
            g.add(post, baseFlange);
        }
        for (const sx of [-half, half]) {
            const baseFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.050, 0.024, 8), mat);
            baseFlange.position.set(sx, 0.012, 0);
            baseFlange.userData.noOutline = true;
            g.add(baseFlange);
        }
        const midRail = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, length, 8), mat);
        midRail.rotation.z = Math.PI / 2;
        midRail.position.y = h * 0.54;
        g.add(midRail);

        if (opts.reflector) {
            const plaque = new THREE.Mesh(
                new THREE.BoxGeometry(0.18, 0.085, 0.026),
                new THREE.MeshStandardMaterial({ color: 0xe6be2e, roughness: 0.42 })
            );
            plaque.position.set(-half * 0.38, h * 0.54, 0.02);
            g.add(plaque);
        }
        return g;
    }

    const postCount = Math.max(2, Math.round(length / 0.85) + 1);
    const postGeo = new THREE.CylinderGeometry(0.024, 0.024, h, 8);
    for (let i = 0; i < postCount; i++) {
        const px = -half + (length / (postCount - 1)) * i;
        const post = new THREE.Mesh(postGeo, mat);
        post.position.set(px, h * 0.5, 0);
        post.castShadow = true;
        g.add(post);
    }

    const topRail = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, length, 8), opts.redWhite ? accentMat : mat);
    topRail.rotation.z = Math.PI / 2;
    topRail.position.y = h - 0.04;
    const midRail = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, length, 8), mat);
    midRail.rotation.z = Math.PI / 2;
    midRail.position.y = h * 0.52;
    g.add(topRail, midRail);

    return g;
}

/** 10. 道路圆形铸铁排水井盖 */
export function buildManhole(radius = 0.38) {
    const g = new THREE.Group();
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.62, metalness: 0.58 });
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 1.04, 0.026, 18), ironMat);
    disc.position.y = 0.013;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.72, 0.018, 6, 18), ironMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.028;
    g.add(disc, ring);
    return g;
}
