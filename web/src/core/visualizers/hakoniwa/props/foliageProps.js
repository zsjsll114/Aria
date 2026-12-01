/* ============================================================
 * hakoniwa/props/foliageProps.js — Blender 级物理严谨植物科属工厂（零浮空 · 真叶柄连接 · 重力垂弯）
 *
 * 每一株植物均严格遵守植物解剖结构与物理重力规律：
 *   - 统一定向 helper `orientLeafOutward()`：严格沿极角 (cos a, 0, sin a) 向外舒展，
 *     曲面拱弯沿局部 +Z，俯仰后呈真实自然重力下垂（绝不反向翘起或向盆心倒插）；
 *   - 每一片叶片/花球均由真实木茎/弧形叶柄/花梗直接连入盆土（y = potH - 0.03）或树干分叉节点，
 *     杜绝一切悬空花团、脱离叶柄或悬空藤蔓！
 *   - 共享材质调色板与单场景纹理缓存，确保 20+ 种高精植物合批后仅占极少 DrawCall。
 * ============================================================ */
import { THREE } from '../threeRef.js';
import {
    getFiddleLeafTexture,
    getMonsteraLeafTexture,
    getCalatheaLeafTexture,
    getPeaceLilyLeafTexture,
    getHydrangeaLeafTexture,
    getFernFrondTexture,
    getIvyTrailTexture,
    getHydrangeaClusterTexture,
    getLavenderSpikeTexture,
    getCamphorClusterTexture,
    getSunflowerDiscTexture,
    getCoirBasketTexture,
    getTerracottaPotTexture,
} from '../textures/botanicalAtlas.js';

const UP_VEC = new THREE.Vector3(0, 1, 0);

/**
 * 将局部 +Y 生长、+Z 下垂的叶片/花序严格按极角 ang 向外径向展开：
 *   Ry(PI/2 - ang) * Rx(pitch) * Rz(roll)
 *   - 局部 (0, 1, 0) → (cos(ang)*sin(pitch), cos(pitch), sin(ang)*sin(pitch))
 *   - 局部 (0, 0, +d) → (cos(ang)*cos(pitch)*d, -sin(pitch)*d, sin(ang)*cos(pitch)*d)（真实重力下垂！）
 */
function orientLeafOutward(obj, ang, pitch, roll = 0) {
    obj.rotation.order = 'YXZ';
    obj.rotation.set(pitch, Math.PI * 0.5 - ang, roll);
}

/**
 * 构建带真实生物曲面的细分叶片网格（锚点在叶柄基部/心形叶窦 (0,0,0)，向上延伸 +Y，重力垂弯朝 +Z）
 * 包含：① 沿叶脉方向的重力下垂弧度 ② 横跨中脉的向上 V 型槽折 ③ 叶缘自然波浪起伏
 */
function createSculptedLeafCard(width, length, opts = {}) {
    const segX = opts.segX || 4;
    const segY = opts.segY || 6;
    const droop = opts.droop !== undefined ? opts.droop : 0.28;
    const vFold = opts.vFold !== undefined ? opts.vFold : 0.08;
    const ruffle = opts.ruffle || 0;
    // baseOffset 用于龟背竹心形叶窦：负值让心形底耳自然包在叶柄顶端后方，叶窦精准落于 (0,0,0)
    const baseOffset = opts.baseOffset || 0;

    const geo = new THREE.PlaneGeometry(width, length, segX, segY);
    geo.translate(0, length * (0.5 + baseOffset), 0);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const u = x / (width * 0.5); // -1 .. +1
        const v = Math.max(0, y / (length * (1 + baseOffset))); // 0 .. 1 从叶窦到叶尖
        const backV = y < 0 ? (-y / (length * Math.abs(baseOffset || 1))) : 0;
        // +Z 方向拱弯 → 经 Rx(+pitch) 外展后呈真实重力向下弯垂！
        const archZ = (v * v * droop + backV * backV * droop * 0.35) * length;
        // -Z 方向 V 折 → 外展后呈微向上承托的立体中脉槽！
        const foldZ = -Math.abs(u) * width * vFold * Math.sin(Math.min(1, v) * Math.PI);
        const waveZ = ruffle ? Math.sin(v * Math.PI * 5.0) * Math.abs(u) * ruffle : 0;
        pos.setZ(i, archZ + foldZ + waveZ);
    }
    geo.computeVertexNormals();
    return geo;
}

/** 交叉多面立体花团几何（4 片错角微弧花簇交织成饱满蓬松球团，绝无塑料球体穿帮！） */
function createCrossedBloomGeo(radius = 0.155, opts = {}) {
    const planes = [];
    const nPlanes = opts.bottomAnchor ? 3 : 4;
    for (let k = 0; k < nPlanes; k++) {
        const p = new THREE.PlaneGeometry(radius * 2, radius * 2, 2, 2);
        if (opts.bottomAnchor) {
            p.translate(0, radius, 0);
        }
        const pos = p.attributes.position;
        for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i);
            const y = opts.bottomAnchor ? (pos.getY(i) - radius) : pos.getY(i);
            pos.setZ(i, -(x * x + y * y) * 0.32);
        }
        if (opts.bottomAnchor) {
            p.rotateY((k / 3) * Math.PI);
        } else if (k < 3) {
            p.rotateY((k / 3) * Math.PI);
            p.rotateX((k - 1) * 0.24);
        } else {
            // 第 4 片顶部水平微穹盖帽（俯视花桶时花球彻底丰满无十字缝隙！）
            p.rotateX(-Math.PI * 0.42);
            p.translate(0, radius * 0.18, 0);
        }
        p.computeVertexNormals();
        planes.push(p);
    }
    let total = 0;
    const nonIdx = planes.map((g) => {
        const ng = g.toNonIndexed();
        g.dispose();
        total += ng.attributes.position.count;
        return ng;
    });
    const outP = new Float32Array(total * 3);
    const outN = new Float32Array(total * 3);
    const outU = new Float32Array(total * 2);
    let off = 0;
    for (const ng of nonIdx) {
        outP.set(ng.attributes.position.array, off * 3);
        outN.set(ng.attributes.normal.array, off * 3);
        outU.set(ng.attributes.uv.array, off * 2);
        off += ng.attributes.position.count;
        ng.dispose();
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(outP, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(outN, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(outU, 2));
    return merged;
}

/** 构造白掌洁白水滴勺状佛焰苞 3D 曲面几何（告别白色矩形纸片！） */
function createSpatheHoodGeo(w = 0.062, h = 0.20) {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.bezierCurveTo(w, h * 0.22, w * 0.92, h * 0.68, 0, h);
    s.bezierCurveTo(-w * 0.92, h * 0.68, -w, h * 0.22, 0, 0);
    const geo = new THREE.ShapeGeometry(s, 8);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const t = y / h;
        // 边缘向 +Z 前抱呈杯状护住金色肉穗，尖端微向后外翻
        const cup = (Math.abs(x) / w) * (Math.abs(x) / w) * 0.036 * Math.sin(t * Math.PI);
        const tipFlip = -t * t * 0.022;
        pos.setZ(i, cup + tipFlip);
    }
    geo.computeVertexNormals();
    return geo;
}

function makeCurvedLeafGeometry(shape, bendAlongY = 0.24, cupX = 0.08, curveSegments = 7) {
    const geo = new THREE.ShapeGeometry(shape, curveSegments);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        // +Z 下垂，-Z 向上卷杯（与 orientLeafOutward 符号严格一致）
        pos.setZ(i, y * y * bendAlongY - Math.abs(x) * cupX);
    }
    geo.computeVertexNormals();
    return geo;
}

function createLanceLeafGeo(w = 0.065, len = 0.42, bend = 0.44, cup = 0.10) {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.bezierCurveTo(w, len * 0.28, w * 0.9, len * 0.72, 0, len);
    s.bezierCurveTo(-w * 0.9, len * 0.72, -w, len * 0.28, 0, 0);
    return makeCurvedLeafGeometry(s, bend, cup, 6);
}

/** 构造两点间精确衔接的实心直茎（绝无偏位或浮空！） */
function createCylinderSegment(p0, p1, rBot, rTop, mat, segs = 6) {
    const dir = new THREE.Vector3().subVectors(p1, p0);
    const len = dir.length();
    if (len < 1e-4) return null;
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, len, segs), mat);
    mesh.position.addVectors(p0, p1).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(UP_VEC, dir.normalize());
    mesh.userData.noOutline = true;
    return mesh;
}

/** 构造两点间自然微弧的实心弯茎（起点深埋盆土/枝节点，终点直达花心/叶基！） */
function createCurvedStem(p0, p1, r, mat, bendOut = 0.04, segs = 7) {
    const mid = new THREE.Vector3().lerpVectors(p0, p1, 0.52);
    const horiz = new THREE.Vector3(p1.x - p0.x, 0, p1.z - p0.z);
    if (horiz.lengthSq() > 1e-5) {
        horiz.normalize();
        mid.addScaledVector(horiz, bendOut);
    }
    mid.y += Math.abs(p1.y - p0.y) * 0.08;
    const curve = new THREE.CatmullRomCurve3([p0, mid, p1]);
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, segs, r, 5, false), mat);
    mesh.userData.noOutline = true;
    return mesh;
}

/** 1. 园艺花盆 / 镀锌鲜花铁桶（带卷边盆口、托盘、深色湿润土壤、精确贴合双耳与价签牌） */
export function buildPlantPot(opts = {}) {
    const rTop = opts.rTop || 0.19;
    const rBot = opts.rBot || rTop * 0.72;
    const h = opts.height || 0.30;
    const g = new THREE.Group();
    g.name = 'asset_plant_pot';

    const isTerra = !opts.ceramic && !opts.zinc && opts.terracotta !== false && opts.color === undefined;
    const potMat = isTerra
        ? new THREE.MeshStandardMaterial({ map: getTerracottaPotTexture(), roughness: 0.80, metalness: 0.02 })
        : new THREE.MeshStandardMaterial({
            color: opts.color !== undefined ? opts.color : 0xb86d4b,
            map: (!opts.ceramic && !opts.zinc) ? getTerracottaPotTexture() : null,
            roughness: opts.ceramic ? 0.28 : (opts.zinc ? 0.34 : 0.80),
            metalness: opts.zinc ? 0.56 : 0.04,
        });
    const soilMat = new THREE.MeshStandardMaterial({ color: 0x332419, roughness: 0.96 });

    const body = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, 14), potMat);
    body.position.y = h * 0.5;
    body.castShadow = Boolean(opts.castShadow !== false && h >= 0.24);
    body.receiveShadow = true;

    const rim = new THREE.Mesh(new THREE.CylinderGeometry(rTop * 1.09, rTop * 1.04, h * 0.15, 14), potMat);
    rim.position.y = h - h * 0.075;
    const lipRing = new THREE.Mesh(new THREE.TorusGeometry(rTop * 1.05, Math.min(0.014, rTop * 0.07), 6, 16), potMat);
    lipRing.rotation.x = Math.PI / 2;
    lipRing.position.y = h - 0.004;
    lipRing.userData.noOutline = true;

    const saucer = new THREE.Mesh(new THREE.CylinderGeometry(rBot * 1.15, rBot * 1.05, 0.024, 14), potMat);
    saucer.position.y = 0.012;

    const soil = new THREE.Mesh(new THREE.CylinderGeometry(rTop * 0.94, rTop * 0.90, 0.036, 12), soilMat);
    soil.position.y = h - 0.024;
    soil.userData.noOutline = true;
    g.add(body, rim, lipRing, saucer, soil);

    if (opts.zinc) {
        const wireMat = new THREE.MeshStandardMaterial({ color: 0x363a42, metalness: 0.72, roughness: 0.36 });
        // 双道压筋箍严格按圆台母线插值半径贴合桶壁，零穿模零悬浮！
        for (const frac of [0.38, 0.74]) {
            const rHoop = rBot + (rTop - rBot) * frac + 0.004;
            const hoop = new THREE.Mesh(new THREE.TorusGeometry(rHoop, 0.005, 5, 16), wireMat);
            hoop.rotation.x = Math.PI / 2;
            hoop.position.y = h * frac;
            hoop.userData.noOutline = true;
            g.add(hoop);
        }
        const rTag = rBot + (rTop - rBot) * 0.56 + 0.009;
        const tag = new THREE.Mesh(
            new THREE.BoxGeometry(0.105, 0.068, 0.009),
            new THREE.MeshStandardMaterial({ color: 0x20242a, roughness: 0.72 })
        );
        tag.position.set(0, h * 0.56, rTag);
        tag.rotation.x = -Math.atan2(rTop - rBot, h);
        tag.userData.noOutline = true;
        g.add(tag);
        for (const sx of [-1, 1]) {
            const rEar = rBot + (rTop - rBot) * 0.86;
            const ear = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.005, 5, 10, Math.PI), wireMat);
            ear.position.set(sx * (rEar + 0.003), h * 0.86, 0);
            ear.rotation.z = -sx * Math.PI * 0.5;
            ear.userData.noOutline = true;
            g.add(ear);
        }
    }
    return g;
}

/** 2. 主角级宽叶琴叶榕（Fiddle-Leaf Fig，真实分叉木干 + 逐叶四元数对齐实心叶柄 + 伞状重力垂叶！） */
export function buildFiddleLeafFig(opts = {}) {
    const g = new THREE.Group();
    g.name = 'asset_fiddle_leaf_fig';
    const scale = opts.scale || 1.0;
    const potH = 0.40;
    g.add(buildPlantPot({ rTop: 0.23, rBot: 0.205, height: potH, color: opts.potColor || 0xf0e9dc, ceramic: true }));

    // 盆土里稳稳插入的小木头价签牌（y = potH - 0.03 深插土壤！）
    const tagMat = new THREE.MeshStandardMaterial({ color: 0xd9be94, roughness: 0.8 });
    const stake = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.16, 0.008), tagMat);
    stake.position.set(0.11, potH + 0.04, 0.10);
    const labelCard = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.062, 0.008), tagMat);
    labelCard.position.set(0.11, potH + 0.115, 0.105);
    g.add(stake, labelCard);

    // 连续微曲主干 + 3 条直接从主干节点分叉长出的实心木枝（严禁断离！）
    const stemMat = new THREE.MeshStandardMaterial({ color: 0x6a5039, roughness: 0.86 });
    const trunkCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, potH - 0.04, 0),
        new THREE.Vector3(0.03, potH + 0.38, -0.02),
        new THREE.Vector3(-0.02, potH + 0.78, 0.02),
        new THREE.Vector3(0.01, potH + 1.18, 0.0),
    ]);
    const trunk = new THREE.Mesh(new THREE.TubeGeometry(trunkCurve, 12, 0.022, 7, false), stemMat);
    trunk.castShadow = true;
    g.add(trunk);

    const b1Start = trunkCurve.getPoint(0.46);
    const b1Curve = new THREE.CatmullRomCurve3([
        b1Start,
        b1Start.clone().add(new THREE.Vector3(0.14, 0.18, 0.08)),
        b1Start.clone().add(new THREE.Vector3(0.24, 0.36, 0.14)),
    ]);
    const b2Start = trunkCurve.getPoint(0.58);
    const b2Curve = new THREE.CatmullRomCurve3([
        b2Start,
        b2Start.clone().add(new THREE.Vector3(-0.15, 0.16, -0.09)),
        b2Start.clone().add(new THREE.Vector3(-0.24, 0.32, -0.14)),
    ]);
    const b3Start = trunkCurve.getPoint(0.70);
    const b3Curve = new THREE.CatmullRomCurve3([
        b3Start,
        b3Start.clone().add(new THREE.Vector3(-0.04, 0.16, 0.15)),
        b3Start.clone().add(new THREE.Vector3(-0.08, 0.30, 0.24)),
    ]);
    for (const bc of [b1Curve, b2Curve, b3Curve]) {
        const bm = new THREE.Mesh(new THREE.TubeGeometry(bc, 8, 0.012, 6, false), stemMat);
        bm.userData.noOutline = true;
        g.add(bm);
    }

    // 24 片提琴大叶：每片均从真实主干/侧枝采样点出发，通过四元数精准对齐的实心叶柄直连叶基！
    const leafGeo = createSculptedLeafCard(0.40, 0.52, { segX: 4, segY: 6, droop: 0.28, vFold: 0.09, ruffle: 0.018 });
    const leafMat = new THREE.MeshStandardMaterial({
        map: getFiddleLeafTexture(),
        alphaTest: 0.45,
        roughness: 0.36,
        metalness: 0.04,
        side: THREE.DoubleSide,
    });

    const nodeSpecs = [
        // 主干中上段螺旋叶
        { curve: trunkCurve, t: 0.36, ang: 0.3, pitch: 1.18, sc: 0.86 },
        { curve: trunkCurve, t: 0.44, ang: 2.6, pitch: 1.12, sc: 0.96 },
        { curve: trunkCurve, t: 0.52, ang: 4.8, pitch: 1.08, sc: 1.02 },
        { curve: trunkCurve, t: 0.62, ang: 1.4, pitch: 1.02, sc: 1.04 },
        { curve: trunkCurve, t: 0.72, ang: 3.7, pitch: 0.96, sc: 1.00 },
        { curve: trunkCurve, t: 0.82, ang: 5.8, pitch: 0.88, sc: 0.94 },
        { curve: trunkCurve, t: 0.90, ang: 2.1, pitch: 0.78, sc: 0.84 },
        { curve: trunkCurve, t: 0.96, ang: 4.4, pitch: 0.66, sc: 0.74 },
        { curve: trunkCurve, t: 1.00, ang: 0.6, pitch: 0.56, sc: 0.68 },
        // 侧枝 1（右前）
        { curve: b1Curve, t: 0.42, ang: 0.0, pitch: 1.14, sc: 0.94 },
        { curve: b1Curve, t: 0.68, ang: 1.0, pitch: 1.04, sc: 0.98 },
        { curve: b1Curve, t: 0.88, ang: 5.5, pitch: 0.96, sc: 0.88 },
        { curve: b1Curve, t: 1.00, ang: 0.5, pitch: 0.82, sc: 0.82 },
        { curve: b1Curve, t: 0.55, ang: 1.7, pitch: 1.06, sc: 0.90 },
        // 侧枝 2（左后）
        { curve: b2Curve, t: 0.42, ang: 3.1, pitch: 1.14, sc: 0.96 },
        { curve: b2Curve, t: 0.66, ang: 4.1, pitch: 1.04, sc: 0.98 },
        { curve: b2Curve, t: 0.88, ang: 2.5, pitch: 0.94, sc: 0.90 },
        { curve: b2Curve, t: 1.00, ang: 3.5, pitch: 0.80, sc: 0.80 },
        { curve: b2Curve, t: 0.55, ang: 4.9, pitch: 1.06, sc: 0.92 },
        // 侧枝 3（正前偏左）
        { curve: b3Curve, t: 0.40, ang: 1.9, pitch: 1.15, sc: 0.94 },
        { curve: b3Curve, t: 0.66, ang: 1.1, pitch: 1.02, sc: 0.96 },
        { curve: b3Curve, t: 0.86, ang: 2.7, pitch: 0.92, sc: 0.88 },
        { curve: b3Curve, t: 1.00, ang: 1.8, pitch: 0.78, sc: 0.80 },
        { curve: b3Curve, t: 0.78, ang: 0.4, pitch: 0.96, sc: 0.86 },
    ];

    const count = nodeSpecs.length;
    const inst = new THREE.InstancedMesh(leafGeo, leafMat, count);
    inst.castShadow = true;
    const petioleGeo = new THREE.CylinderGeometry(0.005, 0.0075, 1.0, 5);
    const petioles = new THREE.InstancedMesh(petioleGeo, stemMat, count);
    const dummy = new THREE.Object3D();
    const pDir = new THREE.Vector3();

    for (let i = 0; i < count; i++) {
        const sp = nodeSpecs[i];
        const nodePos = sp.curve.getPoint(sp.t);
        const petLen = 0.085 + (i % 3) * 0.015;
        pDir.set(Math.cos(sp.ang) * 0.92, 0.40, Math.sin(sp.ang) * 0.92).normalize();
        const leafBase = nodePos.clone().addScaledVector(pDir, petLen);

        // 四元数精确连接 nodePos → leafBase（零缝隙！）
        dummy.position.addVectors(nodePos, leafBase).multiplyScalar(0.5);
        dummy.quaternion.setFromUnitVectors(UP_VEC, pDir);
        dummy.scale.set(1, petLen, 1);
        dummy.updateMatrix();
        petioles.setMatrixAt(i, dummy.matrix);

        // 叶片基部严格锚定于 leafBase，沿 ang 径向舒展并自然下垂
        dummy.position.copy(leafBase);
        orientLeafOutward(dummy, sp.ang, sp.pitch, Math.sin(i * 1.9) * 0.14);
        dummy.scale.setScalar(sp.sc);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        inst.setColorAt(i, new THREE.Color(0xffffff).offsetHSL((i % 3 - 1) * 0.008, 0, (sp.t - 0.5) * 0.06));
    }
    petioles.instanceMatrix.needsUpdate = true;
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    g.add(petioles, inst);
    g.scale.setScalar(scale);
    g.userData.assetMeta = { id: 'fiddle_leaf_fig', category: 'botanical', size: [1.05 * scale, 1.75 * scale, 1.05 * scale] };
    return g;
}

/** 3. 主角级真叶脉穿孔龟背竹（Monstera：粗茎基 + 气生根入土 + 心形叶窦严丝合缝挂于弧形叶柄！） */
export function buildMonsteraPot(opts = {}) {
    const g = new THREE.Group();
    g.name = 'asset_monstera';
    const potH = 0.36;
    g.add(buildPlantPot({ rTop: 0.25, rBot: 0.195, height: potH, color: opts.potColor || 0xc2714d }));

    const petioleMat = new THREE.MeshStandardMaterial({ color: 0x478246, roughness: 0.56 });
    const rootMat = new THREE.MeshStandardMaterial({ color: 0x7a634b, roughness: 0.88 });

    // 盆心绿茎基座 + 3 条弯入土壤的气生根
    const rhizome = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.044, 0.16, 8), petioleMat);
    rhizome.position.y = potH + 0.04;
    rhizome.userData.noOutline = true;
    g.add(rhizome);
    for (let r = 0; r < 3; r++) {
        const ra = r * 2.1 + 0.5;
        const rCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(Math.cos(ra) * 0.03, potH + 0.09, Math.sin(ra) * 0.03),
            new THREE.Vector3(Math.cos(ra) * 0.11, potH + 0.06, Math.sin(ra) * 0.11),
            new THREE.Vector3(Math.cos(ra) * 0.15, potH - 0.03, Math.sin(ra) * 0.15),
        ]);
        const rMesh = new THREE.Mesh(new THREE.TubeGeometry(rCurve, 6, 0.006, 4, false), rootMat);
        rMesh.userData.noOutline = true;
        g.add(rMesh);
    }

    // baseOffset = -0.15 让心形叶窦精准对准 (0,0,0)，弧形叶柄直插叶脉交汇点，叶片柔垂外展！
    const leafGeo = createSculptedLeafCard(0.60, 0.64, { segX: 4, segY: 6, droop: 0.32, vFold: 0.08, baseOffset: -0.15 });
    const matureMat = new THREE.MeshStandardMaterial({
        map: getMonsteraLeafTexture({ young: false }),
        alphaTest: 0.48,
        roughness: 0.34,
        metalness: 0.04,
        side: THREE.DoubleSide,
    });
    const youngMat = new THREE.MeshStandardMaterial({
        map: getMonsteraLeafTexture({ young: true }),
        alphaTest: 0.48,
        roughness: 0.34,
        side: THREE.DoubleSide,
    });

    const count = 11;
    const inst = new THREE.InstancedMesh(leafGeo, matureMat, count);
    inst.castShadow = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + 0.18;
        const reach = 0.22 + (i % 3) * 0.12;
        const h = 0.30 + (i % 4) * 0.14;
        const p0 = new THREE.Vector3(Math.cos(ang) * 0.025, potH + 0.01, Math.sin(ang) * 0.025);
        const tip = new THREE.Vector3(Math.cos(ang) * reach, potH + h, Math.sin(ang) * reach);
        const pMid = new THREE.Vector3(Math.cos(ang) * reach * 0.48, potH + h * 0.72, Math.sin(ang) * reach * 0.48);
        const stem = new THREE.Mesh(
            new THREE.TubeGeometry(new THREE.CatmullRomCurve3([p0, pMid, tip]), 7, 0.012, 5, false),
            petioleMat
        );
        stem.userData.noOutline = true;
        g.add(stem);

        dummy.position.copy(tip);
        orientLeafOutward(dummy, ang, 1.06 + (i % 3) * 0.14, (i % 3 - 1) * 0.12);
        dummy.scale.setScalar(0.80 + (i % 3) * 0.16);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        inst.setColorAt(i, new THREE.Color(0xffffff).offsetHSL(0, 0, (i % 3 - 1) * 0.04));
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    g.add(inst);

    // 标志性顶心向阳发光的嫩黄绿心形新叶（复刻 frame_007 右上！）
    const yTip = new THREE.Vector3(-0.07, potH + 0.80, 0.05);
    const yCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, potH + 0.02, 0),
        new THREE.Vector3(-0.03, potH + 0.44, 0.02),
        yTip,
    ]);
    const yStem = new THREE.Mesh(new THREE.TubeGeometry(yCurve, 7, 0.010, 5, false), petioleMat);
    yStem.userData.noOutline = true;
    const youngLeaf = new THREE.Mesh(
        createSculptedLeafCard(0.36, 0.38, { droop: 0.22, vFold: 0.07, baseOffset: -0.15 }),
        youngMat
    );
    youngLeaf.position.copy(yTip);
    orientLeafOutward(youngLeaf, 1.9, 0.92, 0);
    youngLeaf.userData.noOutline = true;
    g.add(yStem, youngLeaf);

    if (opts.scale) g.scale.setScalar(opts.scale);
    g.userData.assetMeta = { id: 'monstera', category: 'botanical' };
    return g;
}

/** 4. 斑马孔雀竹芋（Calathea，细长绿柄入土 + 羽纹阔叶径向舒展柔垂！） */
export function buildCalatheaPot(opts = {}) {
    const g = new THREE.Group();
    g.name = 'asset_calathea';
    const potH = 0.26;
    g.add(buildPlantPot({ rTop: 0.17, height: potH, color: opts.potColor || 0x8ea0b5, ceramic: true }));

    const stemMat = new THREE.MeshStandardMaterial({ color: 0x3b6e3c, roughness: 0.62 });
    const leafGeo = createSculptedLeafCard(0.24, 0.36, { droop: 0.34, vFold: 0.08 });
    const leafMat = new THREE.MeshStandardMaterial({
        map: getCalatheaLeafTexture(),
        alphaTest: 0.46,
        roughness: 0.40,
        side: THREE.DoubleSide,
    });
    const count = 13;
    const inst = new THREE.InstancedMesh(leafGeo, leafMat, count);
    const petGeo = new THREE.CylinderGeometry(0.004, 0.0055, 1.0, 4);
    const pets = new THREE.InstancedMesh(petGeo, stemMat, count);
    const dummy = new THREE.Object3D();
    const pDir = new THREE.Vector3();

    for (let i = 0; i < count; i++) {
        const ang = i * 2.39996;
        const ring = i / count;
        const p0 = new THREE.Vector3(Math.cos(ang) * 0.025, potH - 0.02, Math.sin(ang) * 0.025);
        const tip = new THREE.Vector3(
            Math.cos(ang) * (0.055 + ring * 0.06),
            potH + 0.09 + (1 - ring) * 0.09,
            Math.sin(ang) * (0.055 + ring * 0.06)
        );
        pDir.subVectors(tip, p0);
        const len = pDir.length();
        dummy.position.addVectors(p0, tip).multiplyScalar(0.5);
        dummy.quaternion.setFromUnitVectors(UP_VEC, pDir.normalize());
        dummy.scale.set(1, len, 1);
        dummy.updateMatrix();
        pets.setMatrixAt(i, dummy.matrix);

        dummy.position.copy(tip);
        orientLeafOutward(dummy, ang, 0.56 + ring * 0.68, 0);
        dummy.scale.setScalar(0.76 + (1 - ring) * 0.32);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
    }
    pets.instanceMatrix.needsUpdate = true;
    inst.instanceMatrix.needsUpdate = true;
    g.add(pets, inst);
    if (opts.scale) g.scale.setScalar(opts.scale);
    return g;
}

/** 5. 白掌 / 散尾葵（真实重力垂弧叶丛 + 弧形花梗托起 3D 勺状白色佛焰苞与金黄肉穗！） */
export function buildPeaceLilyOrPalm(opts = {}) {
    const g = new THREE.Group();
    const isPalm = Boolean(opts.palm);
    g.name = isPalm ? 'asset_areca_palm' : 'asset_peace_lily';
    const potH = opts.potH || 0.25;
    g.add(buildPlantPot({ rTop: 0.175, height: potH, color: opts.potColor || 0xe2ded6, ceramic: true }));

    const leafGeo = isPalm
        ? createSculptedLeafCard(0.28, 0.86, { droop: 0.54, vFold: 0.06 })
        : createSculptedLeafCard(0.17, 0.46, { droop: 0.46, vFold: 0.09 });
    const leafMat = new THREE.MeshStandardMaterial({
        map: isPalm ? getFernFrondTexture() : getPeaceLilyLeafTexture(),
        alphaTest: 0.45,
        roughness: 0.38,
        side: THREE.DoubleSide,
    });
    const count = isPalm ? 14 : 16;
    const inst = new THREE.InstancedMesh(leafGeo, leafMat, count);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
        const ang = i * 2.39996;
        const ring = i / count;
        dummy.position.set(Math.cos(ang) * (0.02 + ring * 0.04), potH - 0.015, Math.sin(ang) * (0.02 + ring * 0.04));
        orientLeafOutward(dummy, ang, (isPalm ? 0.44 : 0.52) + ring * 0.72, 0);
        dummy.scale.setScalar(0.76 + (1 - ring) * 0.38);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    g.add(inst);

    if (!isPalm) {
        // 弧形花梗深插盆土，精准接托水滴勺状洁白佛焰苞（真 3D 轮廓绝非方片！）与金黄肉穗
        const spatheGeo = createSpatheHoodGeo(0.058, 0.195);
        const spatheMat = new THREE.MeshStandardMaterial({ color: 0xfefcf6, roughness: 0.34, side: THREE.DoubleSide });
        const spadixMat = new THREE.MeshStandardMaterial({ color: 0xebd068, roughness: 0.62 });
        const stemMat = new THREE.MeshStandardMaterial({ color: 0x458044, roughness: 0.56 });
        const flowerPos = [
            [0.02, 0.46, 0.04, 1.3],
            [-0.07, 0.40, -0.04, 3.8],
            [0.09, 0.37, -0.05, 5.4],
            [-0.03, 0.43, 0.07, 2.0],
        ];
        for (const [fx, fy, fz, ang] of flowerPos) {
            const p0 = new THREE.Vector3(fx * 0.25, potH - 0.03, fz * 0.25);
            const tip = new THREE.Vector3(fx, potH + fy, fz);
            g.add(createCurvedStem(p0, tip, 0.0055, stemMat, 0.02));

            const head = new THREE.Group();
            head.position.copy(tip);
            orientLeafOutward(head, ang, 0.16, 0);
            const fl = new THREE.Mesh(spatheGeo, spatheMat);
            fl.userData.noOutline = true;
            const core = new THREE.Mesh(new THREE.CapsuleGeometry(0.010, 0.052, 4, 6), spadixMat);
            core.position.set(0, 0.068, 0.022);
            core.userData.noOutline = true;
            head.add(fl, core);
            g.add(head);
        }
    }
    if (opts.scale) g.scale.setScalar(opts.scale);
    return g;
}

/** 6. 晴日花房专属：带弧形真花梗 + 绿色花萼托杯 + 斐波那契花蕊盘的向日葵镀锌花桶 */
export function buildSunflowerBucket(opts = {}) {
    const g = new THREE.Group();
    g.name = 'asset_sunflower_bucket';
    const potH = 0.28;
    g.add(buildPlantPot({ rTop: 0.145, height: potH, color: opts.potColor || 0xd6dce2, zinc: true }));

    const stemMat = new THREE.MeshStandardMaterial({ color: 0x46793e, roughness: 0.62 });
    const discMat = new THREE.MeshStandardMaterial({ map: getSunflowerDiscTexture(), roughness: 0.88 });
    const petalMat = new THREE.MeshStandardMaterial({ color: 0xf7c630, roughness: 0.42, side: THREE.DoubleSide });
    const petalGeo = createLanceLeafGeo(0.023, 0.092, 0.18, 0.06);
    const leafGeo = createSculptedLeafCard(0.14, 0.20, { droop: 0.36, vFold: 0.08 });
    const leafMat = new THREE.MeshStandardMaterial({
        map: getHydrangeaLeafTexture(),
        alphaTest: 0.45,
        roughness: 0.50,
        side: THREE.DoubleSide,
    });

    // 8 片阔叶沿桶口向外舒展垂覆（严格 orientLeafOutward！）
    const baseLeaves = new THREE.InstancedMesh(leafGeo, leafMat, 8);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.25;
        dummy.position.set(Math.cos(a) * 0.05, potH - 0.01, Math.sin(a) * 0.05);
        orientLeafOutward(dummy, a, 0.88 + (i % 2) * 0.24, 0);
        dummy.scale.setScalar(0.95);
        dummy.updateMatrix();
        baseLeaves.setMatrixAt(i, dummy.matrix);
    }
    baseLeaves.instanceMatrix.needsUpdate = true;
    g.add(baseLeaves);

    // 3 朵向日葵：每根花茎曲线从盆土精准接到花盘背部绿色花萼托杯中心！
    const heads = [
        [0.0, 0.44, 0.02, 0.14],
        [-0.075, 0.38, -0.035, -0.32],
        [0.080, 0.36, 0.025, 0.38],
    ];
    for (const [hx, hy, hz, yaw] of heads) {
        const p0 = new THREE.Vector3(hx * 0.22, potH - 0.03, hz * 0.22);
        const headCenter = new THREE.Vector3(hx, potH + hy, hz);
        const backOffset = new THREE.Vector3(Math.sin(yaw) * -0.02, -0.01, Math.cos(yaw) * -0.02);
        g.add(createCurvedStem(p0, headCenter.clone().add(backOffset), 0.0095, stemMat, 0.025));

        const head = new THREE.Group();
        head.position.copy(headCenter);
        head.rotation.set(0.28, yaw, 0);

        // 绿色锥形花萼杯（衔接花茎与花盘背面，绝不漏空断层！）
        const calyx = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.015, 0.042, 10), stemMat);
        calyx.rotation.x = Math.PI / 2;
        calyx.position.z = -0.022;
        calyx.userData.noOutline = true;

        const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.060, 0.054, 0.022, 14), discMat);
        disc.rotation.x = Math.PI / 2;
        head.add(calyx, disc);

        const petals = new THREE.InstancedMesh(petalGeo, petalMat, 18);
        for (let i = 0; i < 18; i++) {
            const a = (i / 18) * Math.PI * 2;
            dummy.position.set(Math.cos(a) * 0.046, Math.sin(a) * 0.046, (i % 2) * 0.006);
            dummy.rotation.order = 'XYZ';
            dummy.rotation.set(-0.14, 0, a - Math.PI / 2);
            dummy.scale.setScalar(i % 2 === 0 ? 1.0 : 0.88);
            dummy.updateMatrix();
            petals.setMatrixAt(i, dummy.matrix);
        }
        petals.instanceMatrix.needsUpdate = true;
        head.add(petals);
        g.add(head);
    }
    if (opts.scale) g.scale.setScalar(opts.scale);
    return g;
}

/** 7. 丰满零悬空鲜花束桶（每球绣球均有真绿茎深插盆土 + 10 片宽大锯齿绣球阔叶领圈托底 + 薰衣草直茎入土！） */
export function buildFlowerBucket(opts = {}) {
    const g = new THREE.Group();
    const potH = 0.25;
    g.add(buildPlantPot({
        rTop: 0.145,
        height: potH,
        color: opts.potColor || 0xd8dce0,
        zinc: Boolean(opts.zinc),
        ceramic: !opts.zinc,
    }));

    const stemMat = new THREE.MeshStandardMaterial({ color: 0x3f723c, roughness: 0.66 });
    const leafGeo = opts.lavender
        ? createSculptedLeafCard(0.075, 0.22, { droop: 0.36, vFold: 0.06 })
        : createSculptedLeafCard(0.15, 0.21, { droop: 0.38, vFold: 0.08 });
    const leafMat = new THREE.MeshStandardMaterial({
        map: opts.lavender ? getPeaceLilyLeafTexture() : getHydrangeaLeafTexture(),
        alphaTest: 0.45,
        roughness: 0.48,
        side: THREE.DoubleSide,
    });

    // 10 片阔叶严格向外径向覆盖桶沿，构成饱满绿叶托座！
    const leafCount = 10;
    const leaves = new THREE.InstancedMesh(leafGeo, leafMat, leafCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < leafCount; i++) {
        const a = (i / leafCount) * Math.PI * 2 + (i % 2) * 0.14;
        dummy.position.set(Math.cos(a) * 0.055, potH - 0.015, Math.sin(a) * 0.055);
        orientLeafOutward(dummy, a, 0.92 + (i % 2) * 0.28, (i % 3 - 1) * 0.10);
        dummy.scale.setScalar(0.92 + (i % 2) * 0.16);
        dummy.updateMatrix();
        leaves.setMatrixAt(i, dummy.matrix);
    }
    leaves.instanceMatrix.needsUpdate = true;
    g.add(leaves);

    if (opts.lavender) {
        // 7 根实体绿茎深埋土壤 + 底部严格扎入土壤的交叉薰衣草花穗（彻底零浮空！）
        for (let s = 0; s < 7; s++) {
            const a = (s / 7) * Math.PI * 2;
            const rTopS = 0.04 + (s % 2) * 0.04;
            const p0 = new THREE.Vector3(Math.cos(a) * 0.02, potH - 0.03, Math.sin(a) * 0.02);
            const p1 = new THREE.Vector3(Math.cos(a) * rTopS, potH + 0.32 + (s % 3) * 0.05, Math.sin(a) * rTopS);
            const seg = createCylinderSegment(p0, p1, 0.005, 0.004, stemMat, 4);
            if (seg) g.add(seg);
        }
        const lavGeo = createCrossedBloomGeo(0.18, { bottomAnchor: true });
        const lavMat = new THREE.MeshStandardMaterial({
            map: getLavenderSpikeTexture(),
            alphaTest: 0.42,
            roughness: 0.56,
            side: THREE.DoubleSide,
        });
        const lav = new THREE.Mesh(lavGeo, lavMat);
        lav.position.y = potH - 0.02;
        lav.scale.set(0.92, 1.38, 0.92);
        lav.userData.noOutline = true;
        g.add(lav);
        return g;
    }

    // 绣球三阶配色 + 柔暗立体花球内核 + 每球深插盆土的真实花梗！
    const cHex = typeof opts.bloomColor === 'number'
        ? `#${opts.bloomColor.toString(16).padStart(6, '0')}`
        : (opts.bloomColor || '#9e82e0');
    const cObj = new THREE.Color(cHex);
    const lightHex = `#${cObj.clone().lerp(new THREE.Color(0xffffff), 0.42).getHexString()}`;
    const darkHex = `#${cObj.clone().multiplyScalar(0.68).getHexString()}`;

    const hydTex = getHydrangeaClusterTexture(cHex, lightHex, darkHex);
    const hydMat = new THREE.MeshStandardMaterial({
        map: hydTex,
        alphaTest: 0.42,
        roughness: 0.52,
        side: THREE.DoubleSide,
    });
    const puffGeo = createCrossedBloomGeo(0.15);

    // 花球下沉稳坐于绿叶领圈之上，4 面交织蓬松花簇（彻底告别塑料蛋穿帮！）+ 每朵深插盆土的真花梗！
    const puffs = opts.tall
        ? [
            [0.0, potH + 0.25, 0.0, 1.06],
            [-0.085, potH + 0.175, 0.055, 0.88],
            [0.085, potH + 0.185, -0.05, 0.90],
            [0.01, potH + 0.165, -0.085, 0.82],
        ]
        : [
            [0.0, potH + 0.185, 0.0, 1.04],
            [-0.082, potH + 0.135, 0.052, 0.84],
            [0.082, potH + 0.140, -0.048, 0.86],
        ];
    for (const [px, py, pz, sc] of puffs) {
        const p0 = new THREE.Vector3(px * 0.28, potH - 0.03, pz * 0.28);
        const p1 = new THREE.Vector3(px, py - 0.01, pz);
        const stem = createCylinderSegment(p0, p1, 0.008, 0.006, stemMat, 5);
        if (stem) g.add(stem);

        const m = new THREE.Mesh(puffGeo, hydMat);
        m.position.set(px, py, pz);
        m.scale.setScalar(sc);
        m.rotation.y = px * 15;
        m.userData.noOutline = true;
        g.add(m);
    }
    return g;
}

/** 8. 园艺多肉莲座（Echeveria，严格径向外展并微向上合抱，牢牢扎根于盆土！） */
export function buildSucculentPot(opts = {}) {
    const g = new THREE.Group();
    g.name = 'asset_echeveria_succulent';
    const potH = 0.14;
    g.add(buildPlantPot({ rTop: 0.095, height: potH, color: opts.potColor, castShadow: false }));

    // 肉质向上微卷勺形叶瓣（bend = -0.22 向上合抱！）
    const leafGeo = createLanceLeafGeo(0.027, 0.068, -0.22, 0.12);
    const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, side: THREE.DoubleSide });
    const inst = new THREE.InstancedMesh(leafGeo, leafMat, 21);
    const dummy = new THREE.Object3D();
    let idx = 0;
    const rings = [
        { n: 5, tilt: 0.36, y: -0.005, sc: 0.64, col: 0x90c88e },
        { n: 7, tilt: 0.78, y: -0.010, sc: 0.88, col: 0x70a884 },
        { n: 9, tilt: 1.18, y: -0.014, sc: 1.06, col: 0x5c9076 },
    ];
    for (const ring of rings) {
        for (let i = 0; i < ring.n; i++) {
            const a = (i / ring.n) * Math.PI * 2 + ring.tilt;
            dummy.position.set(Math.cos(a) * 0.010, potH + ring.y, Math.sin(a) * 0.010);
            orientLeafOutward(dummy, a, ring.tilt, 0);
            dummy.scale.setScalar(ring.sc);
            dummy.updateMatrix();
            inst.setMatrixAt(idx, dummy.matrix);
            inst.setColorAt(idx++, new THREE.Color(ring.col));
        }
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    g.add(inst);
    if (opts.scale) g.scale.setScalar(opts.scale);
    return g;
}

/** 8b. 日式民宅玄关修剪圆冠小树盆栽（玉仕立て，木干深插土中托起立体叠叶圆冠！） */
export function buildTopiaryPot(opts = {}) {
    const g = new THREE.Group();
    g.name = 'asset_topiary_pot';
    const potH = 0.24;
    g.add(buildPlantPot({ rTop: 0.145, rBot: 0.115, height: potH, color: opts.potColor || 0x45494f, ceramic: true }));

    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c432e, roughness: 0.90 });
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.022, 0.34, 7), trunkMat);
    trunk.position.y = potH + 0.14;
    trunk.userData.noOutline = true;
    g.add(trunk);

    const crownCore = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.095, 1),
        new THREE.MeshStandardMaterial({ color: 0x224b22, roughness: 0.90 })
    );
    crownCore.position.y = potH + 0.34;
    crownCore.userData.noOutline = true;
    g.add(crownCore);

    const leafMat = new THREE.MeshStandardMaterial({
        map: getCamphorClusterTexture(),
        alphaTest: 0.42,
        roughness: 0.64,
        side: THREE.DoubleSide,
    });
    const puffGeo = createCrossedBloomGeo(0.18);
    const puffs = new THREE.InstancedMesh(puffGeo, leafMat, 8);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        dummy.position.set(Math.cos(a) * 0.075, potH + 0.34 + (i % 2 - 0.5) * 0.07, Math.sin(a) * 0.075);
        dummy.rotation.set(0.25 * (i % 3 - 1), a, 0);
        dummy.scale.setScalar(0.92);
        dummy.updateMatrix();
        puffs.setMatrixAt(i, dummy.matrix);
    }
    puffs.instanceMatrix.needsUpdate = true;
    g.add(puffs);
    if (opts.scale) g.scale.setScalar(opts.scale);
    return g;
}

/** 黑色 12 格园艺育苗托盘（带外框槽壁、深色穴盘营养土、网格隔筋与精准扎根幼苗，零悬浮！） */
export function buildSeedlingTray() {
    const g = new THREE.Group();
    g.name = 'asset_seedling_tray';
    const trayMat = new THREE.MeshStandardMaterial({ color: 0x202328, roughness: 0.72 });
    const soilMat = new THREE.MeshStandardMaterial({ color: 0x332419, roughness: 0.96 });

    // 托盘底板 + 四周挡边 + 内嵌深色育苗土
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.044, 0.24), trayMat);
    base.position.y = 0.022;
    const soilBed = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.012, 0.22), soilMat);
    soilBed.position.y = 0.046;
    soilBed.userData.noOutline = true;
    g.add(base, soilBed);

    // 4×3 育苗格细隔条
    for (let c = 0; c <= 4; c++) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.016, 0.24), trayMat);
        rib.position.set(-0.176 + c * 0.088, 0.048, 0);
        rib.userData.noOutline = true;
        g.add(rib);
    }
    for (let r = 0; r <= 3; r++) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.016, 0.008), trayMat);
        rib.position.set(0, 0.048, -0.116 + r * 0.077);
        rib.userData.noOutline = true;
        g.add(rib);
    }

    // 12 株小莲座幼苗直接从土壤 y=0.046 长出（零悬空！）
    const sproutGeo = createCrossedBloomGeo(0.036, { bottomAnchor: true });
    const sproutMat = new THREE.MeshStandardMaterial({
        map: getCamphorClusterTexture(),
        alphaTest: 0.42,
        roughness: 0.54,
        side: THREE.DoubleSide,
    });
    const inst = new THREE.InstancedMesh(sproutGeo, sproutMat, 12);
    const dummy = new THREE.Object3D();
    let k = 0;
    for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 4; c++) {
            dummy.position.set(-0.132 + c * 0.088, 0.044, -0.077 + r * 0.077);
            dummy.rotation.y = k * 1.1;
            dummy.scale.setScalar(0.84 + (k % 3) * 0.14);
            dummy.updateMatrix();
            inst.setMatrixAt(k++, dummy.matrix);
        }
    }
    inst.instanceMatrix.needsUpdate = true;
    g.add(inst);
    return g;
}

/** 9. 晴日花房专属：带钢梁抱箍挂钩的椰棕铁丝吊篮 + 重力垂瀑波士顿蕨 + 长垂常春藤帘 */
export function buildHangingBasket(opts = {}) {
    const g = new THREE.Group();
    g.name = 'asset_hanging_basket';
    const wireLen = opts.chainLength || 0.72;
    const basketMat = new THREE.MeshStandardMaterial({ map: getCoirBasketTexture(), roughness: 0.88 });
    const wireMat = new THREE.MeshStandardMaterial({ color: 0x2e333a, roughness: 0.44, metalness: 0.68 });
    const soilMat = new THREE.MeshStandardMaterial({ color: 0x332419, roughness: 0.96 });

    // 顶部抱梁 S 钩与吊环（精准扣在花房白钢檩条/拉杆上！）
    const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.052, 0.044), wireMat);
    clamp.position.y = 0.0;
    const topRing = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.006, 5, 10), wireMat);
    topRing.position.y = -0.032;
    topRing.userData.noOutline = true;
    g.add(clamp, topRing);

    const cup = new THREE.Mesh(
        new THREE.SphereGeometry(0.19, 14, 9, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
        basketMat
    );
    cup.position.y = -wireLen;
    const rimRing = new THREE.Mesh(new THREE.TorusGeometry(0.195, 0.008, 5, 16), wireMat);
    rimRing.rotation.x = Math.PI / 2;
    rimRing.position.y = -wireLen;
    rimRing.userData.noOutline = true;
    const soilCap = new THREE.Mesh(new THREE.CylinderGeometry(0.178, 0.145, 0.045, 12), soilMat);
    soilCap.position.y = -wireLen - 0.015;
    soilCap.userData.noOutline = true;
    g.add(cup, rimRing, soilCap);

    for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const p0 = new THREE.Vector3(0, -0.04, 0);
        const p1 = new THREE.Vector3(Math.cos(a) * 0.185, -wireLen, Math.sin(a) * 0.185);
        const chain = createCylinderSegment(p0, p1, 0.005, 0.005, wireMat, 4);
        if (chain) g.add(chain);
    }

    // 16 支严格向外喷泉式垂拱的羽状波士顿蕨叶（彻底消除向上倒竖刺！）
    const fernGeo = createSculptedLeafCard(0.22, 0.46, { droop: 0.56, vFold: 0.05 });
    const fernMat = new THREE.MeshStandardMaterial({
        map: getFernFrondTexture(),
        alphaTest: 0.42,
        roughness: 0.46,
        side: THREE.DoubleSide,
    });
    const fronds = new THREE.InstancedMesh(fernGeo, fernMat, 16);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 + (i % 2) * 0.16;
        const inner = i % 3 === 0;
        dummy.position.set(
            Math.cos(a) * (inner ? 0.045 : 0.115),
            -wireLen - 0.005,
            Math.sin(a) * (inner ? 0.045 : 0.115)
        );
        orientLeafOutward(dummy, a, inner ? 0.72 : 1.24, 0);
        dummy.scale.setScalar(inner ? 0.78 : 1.02);
        dummy.updateMatrix();
        fronds.setMatrixAt(i, dummy.matrix);
    }
    fronds.instanceMatrix.needsUpdate = true;
    g.add(fronds);

    // 7 条沿篮缘自然下垂的心形常春藤长蔓
    const vineGeo = createSculptedLeafCard(0.18, 0.54, { droop: -0.10, vFold: 0.02 });
    const vineMat = new THREE.MeshStandardMaterial({
        map: getIvyTrailTexture(),
        alphaTest: 0.42,
        roughness: 0.48,
        side: THREE.DoubleSide,
    });
    const vines = new THREE.InstancedMesh(vineGeo, vineMat, 7);
    for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + 0.35;
        dummy.position.set(Math.cos(a) * 0.17, -wireLen - 0.015, Math.sin(a) * 0.17);
        orientLeafOutward(dummy, a, Math.PI - 0.14, 0);
        dummy.scale.setScalar(0.84 + (i % 3) * 0.22);
        dummy.updateMatrix();
        vines.setMatrixAt(i, dummy.matrix);
    }
    vines.instanceMatrix.needsUpdate = true;
    g.add(vines);
    return g;
}

/** 10. 晴日花房专属：底部带落地红陶花盆（y=0 绝不悬空！）的螺旋攀援常春藤藤蔓 */
export function buildClimbingIvy(height = 2.6, opts = {}) {
    const g = new THREE.Group();
    g.name = 'asset_climbing_ivy';
    const withPot = opts.withPot !== false;
    const baseY = withPot ? 0.15 : 0.0;
    const radius = opts.radius || 0.068;

    if (withPot) {
        const pot = buildPlantPot({ rTop: 0.115, rBot: 0.088, height: 0.18, castShadow: false });
        g.add(pot);
    }

    const vinePts = [];
    const usableH = Math.max(0.6, height - baseY);
    for (let i = 0; i <= 14; i++) {
        const t = i / 14;
        const ang = t * Math.PI * 4.8;
        const r = t === 0 ? 0.02 : radius;
        vinePts.push(new THREE.Vector3(Math.cos(ang) * r, baseY + t * usableH, Math.sin(ang) * r));
    }
    const vine = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(vinePts), 22, 0.009, 5, false),
        new THREE.MeshStandardMaterial({ color: 0x3b6636, roughness: 0.75 })
    );
    vine.userData.noOutline = true;
    g.add(vine);

    const cardGeo = createSculptedLeafCard(0.22, 0.42, { droop: 0.14, vFold: 0.04 });
    const cardMat = new THREE.MeshStandardMaterial({
        map: getIvyTrailTexture(),
        alphaTest: 0.42,
        roughness: 0.48,
        side: THREE.DoubleSide,
    });
    const cards = new THREE.InstancedMesh(cardGeo, cardMat, 12);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 12; i++) {
        const t = (i + 0.3) / 12;
        const ang = t * Math.PI * 4.8;
        dummy.position.set(Math.cos(ang) * (radius + 0.015), baseY + t * (usableH - 0.28), Math.sin(ang) * (radius + 0.015));
        orientLeafOutward(dummy, ang, 0.24, 0);
        dummy.scale.setScalar(0.82 + (i % 3) * 0.14);
        dummy.updateMatrix();
        cards.setMatrixAt(i, dummy.matrix);
    }
    cards.instanceMatrix.needsUpdate = true;
    g.add(cards);
    return g;
}

/** 程序化日本杉（スギ）羽状针叶枝丛透明贴图（彻底告别折纸尖刺三角片，呈现真实柔密针叶轮廓！） */
function createCedarBoughTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const g = c.getContext('2d');
    let s = 481927;
    const rng = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };

    // 中心深褐主小枝
    g.strokeStyle = '#382a1e';
    g.lineWidth = 6;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(128, 250);
    g.quadraticCurveTo(124, 140, 128, 26);
    g.stroke();

    // 密集分叉羽状针叶簇（真实中等明度深松绿，避免被实例底色二次乘暗变成黑褐色！）
    const tones = ['#385842', '#46684f', '#2e4a37', '#507258', '#274030'];
    for (let i = 0; i < 42; i++) {
        const t = i / 42;
        const cy = 236 - t * 204;
        const spread = (1.0 - t * 0.72) * 86 + 18;
        for (const side of [-1, 1]) {
            const bx = 128 + side * (12 + rng() * spread);
            const by = cy - 10 - rng() * 24;
            g.strokeStyle = '#383026';
            g.lineWidth = 2.2;
            g.beginPath();
            g.moveTo(128, cy);
            g.lineTo(bx, by);
            g.stroke();
            for (let k = 0; k < 7; k++) {
                const u = 0.22 + (k / 7) * 0.78;
                const nx = 128 + (bx - 128) * u + (rng() - 0.5) * 10;
                const ny = cy + (by - cy) * u + (rng() - 0.5) * 10;
                g.fillStyle = tones[Math.floor(rng() * tones.length)];
                g.beginPath();
                g.ellipse(nx, ny, 7 + rng() * 10, 3.2 + rng() * 4.2, side * (0.4 + rng() * 0.8), 0, Math.PI * 2);
                g.fill();
            }
        }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
}

/** 程序化野生银芒草（ススキ）柔羽状花穗透明贴图（彻底消除矩形方牌感，呈现蓬松柔和秋穗！） */
function createPampasPlumeTexture() {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 256;
    const g = c.getContext('2d');
    let s = 337191;
    const rng = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };

    g.strokeStyle = '#9a9078';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(64, 250);
    g.quadraticCurveTo(60, 140, 68, 22);
    g.stroke();

    for (let i = 0; i < 68; i++) {
        const t = i / 68;
        const cy = 228 - t * 198;
        const env = Math.sin(t * Math.PI) * (1.05 - t * 0.28);
        const side = i % 2 === 0 ? 1 : -1;
        const len = 10 + env * 44 * (0.7 + rng() * 0.5);
        const ex = 64 + side * len * 0.72 + (rng() - 0.5) * 6;
        const ey = cy - len * 0.65;
        g.strokeStyle = rng() > 0.4 ? 'rgba(222,214,194,0.84)' : 'rgba(182,172,150,0.72)';
        g.lineWidth = 1.6 + rng() * 1.4;
        g.beginPath();
        g.moveTo(64 + (rng() - 0.5) * 4, cy);
        g.quadraticCurveTo(64 + side * len * 0.35, cy - len * 0.45, ex, ey);
        g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
}

/** 11. 雨夜旧站专属：路边风中摇曳的修长野生银芒草丛（ススキ，细长垂弧草叶 + 透明羽毛状银白穗头！） */
export function buildPampasGrassClump(count = 18) {
    const g = new THREE.Group();
    g.name = 'asset_pampas_grass';
    const bladeGeo = createLanceLeafGeo(0.013, 0.92, 0.56, 0.04);
    const bladeMat = new THREE.MeshStandardMaterial({ color: 0x3b4a33, roughness: 0.84, side: THREE.DoubleSide });
    const plumeGeo = createCrossedBloomGeo(0.14, { bottomAnchor: true });
    const plumeMat = new THREE.MeshStandardMaterial({
        map: createPampasPlumeTexture(),
        alphaTest: 0.24,
        color: 0xffffff,
        roughness: 0.92,
        side: THREE.DoubleSide,
    });
    const stalkMat = new THREE.MeshStandardMaterial({ color: 0x62624a, roughness: 0.88 });

    const blades = new THREE.InstancedMesh(bladeGeo, bladeMat, count + 6);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count + 6; i++) {
        const a = (i / (count + 6)) * Math.PI * 2 + (i % 3) * 0.25;
        const rx = Math.cos(a) * (0.04 + (i % 4) * 0.045);
        const rz = Math.sin(a) * (0.04 + (i % 4) * 0.045);
        dummy.position.set(rx, 0, rz);
        orientLeafOutward(dummy, a, 0.42 + (i % 4) * 0.16, 0);
        dummy.scale.set(0.85, 0.78 + (i % 4) * 0.18, 0.85);
        dummy.updateMatrix();
        blades.setMatrixAt(i, dummy.matrix);
    }
    blades.instanceMatrix.needsUpdate = true;
    g.add(blades);

    const plumeCount = Math.max(4, Math.floor(count * 0.42));
    for (let p = 0; p < plumeCount; p++) {
        const a = (p / plumeCount) * Math.PI * 2 + 0.4;
        const h = 0.86 + (p % 3) * 0.18;
        const lean = 0.16 + (p % 3) * 0.06;
        const p0 = new THREE.Vector3(Math.cos(a) * 0.04, 0, Math.sin(a) * 0.04);
        const p1 = new THREE.Vector3(Math.cos(a) * lean, h, Math.sin(a) * lean);
        const stalk = createCylinderSegment(p0, p1, 0.005, 0.003, stalkMat, 4);
        if (stalk) g.add(stalk);
        const pl = new THREE.Mesh(plumeGeo, plumeMat);
        pl.position.copy(p1);
        orientLeafOutward(pl, a, 0.36 + (p % 2) * 0.18, 0);
        pl.scale.set(0.45, 1.45, 0.45);
        pl.userData.noOutline = true;
        g.add(pl);
    }
    return g;
}

/** 12. 深夜修长高耸日本杉（真羽状针叶 + 纤细疏朗圆锥冠，树干间自然透出湿润公路与雾色，复刻 frame_011/015/016！） */
export function buildJapaneseCedar(opts = {}) {
    const g = new THREE.Group();
    g.name = 'asset_japanese_cedar';
    const h = opts.height || 5.8;
    const seed = opts.seed || 1;
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x2e241d, roughness: 0.94 });
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.125, h * 0.94, 8), trunkMat);
    trunk.position.y = h * 0.47;
    trunk.castShadow = true;
    g.add(trunk);

    const boughGeo = createSculptedLeafCard(0.58, 0.84, { segX: 3, segY: 5, droop: 0.42, vFold: 0.08 });
    const frondMat = new THREE.MeshStandardMaterial({
        map: createCedarBoughTexture(),
        alphaTest: 0.30,
        color: 0xffffff,
        roughness: 0.88,
        side: THREE.DoubleSide,
    });

    const tiers = 17;
    const perTier = 7;
    const total = tiers * perTier;
    const inst = new THREE.InstancedMesh(boughGeo, frondMat, total);
    inst.castShadow = true;
    inst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    let idx = 0;
    const baseCol = new THREE.Color(opts.color || 0x8cb496);
    for (let t = 0; t < tiers; t++) {
        const frac = t / (tiers - 1);
        // 下段 24% 留出清爽林下树干空间，透出公路、石垣与雾色（彻底告别厚重黑绿坨遮挡公路！）
        const y = h * (0.24 + frac * 0.74);
        const coneEnvelope = Math.pow(1.0 - frac * 0.84, 0.90);
        const tierScale = coneEnvelope * 0.78 * (0.80 + ((t * 17 + seed * 11) % 5) * 0.09);
        for (let k = 0; k < perTier; k++) {
            const ang = (k / perTier) * Math.PI * 2 + t * 1.13 + seed * 0.9;
            const jitter = ((k * 13 + t * 7 + seed) % 5 - 2) * 0.08;
            dummy.position.set(Math.cos(ang) * 0.03, y + jitter * 0.32, Math.sin(ang) * 0.03);
            orientLeafOutward(dummy, ang, 1.30 - frac * 0.58 + jitter * 0.28, jitter * 0.4);
            dummy.scale.set(tierScale * (0.88 + (k % 3) * 0.12), tierScale * 1.05, tierScale);
            dummy.updateMatrix();
            inst.setMatrixAt(idx, dummy.matrix);
            inst.setColorAt(idx, baseCol.clone().offsetHSL(0, 0, (frac - 0.4) * 0.06 + jitter * 0.05));
            idx++;
        }
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    g.add(inst);
    g.userData.foliage = inst;
    return g;
}

/** 13. 吉卜力日系手绘风后院大樟树（三级真实树枝骨架直伸每一团树冠心 + 内核体积云团 + 紧密叠叶，零浮叶！） */
export function buildBackyardTree(opts = {}) {
    const g = new THREE.Group();
    g.name = 'asset_camphor_tree';
    const barkMat = new THREE.MeshStandardMaterial({ color: 0x574131, roughness: 0.92 });

    // 微曲主干与树根板根（牢牢扎入树池深土 y=0）
    const trunkCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.05, 0.95, 0.03),
        new THREE.Vector3(-0.04, 1.85, -0.02),
        new THREE.Vector3(0.0, 2.55, 0.0),
    ]);
    const trunk = new THREE.Mesh(new THREE.TubeGeometry(trunkCurve, 10, 0.21, 9, false), barkMat);
    trunk.castShadow = true;
    const rootFlare = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.34, 0.42, 9), barkMat);
    rootFlare.position.y = 0.21;
    g.add(trunk, rootFlare);

    // 7 个主冠云团中心：每个云团均由真实一级大枝直接伸入其中心，绝不悬空！
    const domes = [
        { c: new THREE.Vector3(0.0, 3.65, 0.0), r: 1.05, forkT: 0.96 },
        { c: new THREE.Vector3(-0.88, 3.18, 0.48), r: 0.86, forkT: 0.72 },
        { c: new THREE.Vector3(0.92, 3.28, -0.42), r: 0.92, forkT: 0.76 },
        { c: new THREE.Vector3(0.54, 2.95, 0.76), r: 0.82, forkT: 0.68 },
        { c: new THREE.Vector3(-0.62, 3.36, -0.68), r: 0.88, forkT: 0.80 },
        { c: new THREE.Vector3(0.10, 4.30, -0.14), r: 0.86, forkT: 1.00 },
        { c: new THREE.Vector3(-0.18, 3.10, 0.82), r: 0.76, forkT: 0.70 },
    ];

    const foliageGroup = new THREE.Group();
    const coreMat = new THREE.MeshStandardMaterial({ color: 0x214820, roughness: 0.92 });
    const coreGeo = new THREE.IcosahedronGeometry(1.0, 1);

    for (const d of domes) {
        const start = trunkCurve.getPoint(d.forkT);
        const mid = start.clone().lerp(d.c, 0.55);
        mid.y += 0.16;
        const limb = new THREE.Mesh(
            new THREE.TubeGeometry(new THREE.CatmullRomCurve3([start, mid, d.c]), 7, 0.082, 6, false),
            barkMat
        );
        limb.castShadow = true;
        limb.userData.noOutline = true;
        g.add(limb);

        for (const sgn of [-1, 1]) {
            const twigTip = d.c.clone().add(new THREE.Vector3(sgn * d.r * 0.46, d.r * 0.22, -sgn * d.r * 0.34));
            const twig = createCylinderSegment(mid, twigTip, 0.052, 0.024, barkMat, 5);
            if (twig) g.add(twig);
        }

        // 深暗藏内阴影核（仅占 0.42 半径，绝不露出塑料球壳，仅做内部暗部遮蔽！）
        const inner = new THREE.Mesh(coreGeo, coreMat);
        inner.position.copy(d.c);
        inner.scale.set(d.r * 0.42, d.r * 0.36, d.r * 0.42);
        inner.userData.noOutline = true;
        foliageGroup.add(inner);
    }

    // 84 簇浓郁吉卜力手绘叠叶枝团紧密包裹枝端外廓（外层全为自然松软手绘树叶！）
    const clusterGeo = createCrossedBloomGeo(0.60);
    const clusterMat = new THREE.MeshStandardMaterial({
        map: getCamphorClusterTexture(),
        alphaTest: 0.40,
        roughness: 0.66,
        side: THREE.DoubleSide,
    });
    const count = 84;
    const inst = new THREE.InstancedMesh(clusterGeo, clusterMat, count);
    inst.castShadow = true;
    const dummy = new THREE.Object3D();

    for (let i = 0; i < count; i++) {
        const d = domes[i % domes.length];
        const a1 = i * 2.39996;
        const a2 = ((i * 7) % 13) / 13 * Math.PI - Math.PI * 0.38;
        const r = d.r * (0.30 + ((i * 5) % 8) * 0.062);
        dummy.position.set(
            d.c.x + Math.cos(a1) * Math.cos(a2) * r,
            d.c.y + Math.sin(a2) * r * 0.72,
            d.c.z + Math.sin(a1) * Math.cos(a2) * r
        );
        dummy.rotation.set((i % 5 - 2) * 0.25, a1, (i % 3 - 1) * 0.22);
        dummy.scale.setScalar(0.88 + (i % 4) * 0.14);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        const shade = 0.84 + Math.min(0.28, Math.max(0, (dummy.position.y - 2.6) * 0.14));
        inst.setColorAt(i, new THREE.Color(shade * 0.96, shade * 1.03, shade * 0.93));
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    foliageGroup.add(inst);
    g.add(foliageGroup);
    g.userData.foliage = foliageGroup;
    if (opts.scale) g.scale.setScalar(opts.scale);
    return g;
}
