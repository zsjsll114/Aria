/* ============================================================
 * hakoniwa/assets/nightstopAssets.js — 「雨夜旧站 · 深夜山道公车站」Cycles 级写实做旧资产包
 *
 * 严格对照参考视频 frame_011 / 013 / 014 / 015 / 016 精雕重构（真厚度 3D 几何 + 零穿模 + HDR 光源）：
 *   1. createCurvedMountainRoadAsset()  — S 弯湿润暗沥青山道（水洼反光/裂缝/30 标线/落叶）+
 *                                         3D 路缘石 + 铸铁排水明沟格栅 + 路缝杂草 + 3D 波形 W-Beam 左拐角护栏
 *   2. createStoneEmbankmentAsset()     — 倾斜砌石石垣护坡（石垣）+ 混凝土笠木压顶 + 3D W-Beam 右侧护栏 +
 *                                         路边微型朱红鸟居小地藏龛 + 菱形弯道警告牌 + 野生银芒草丛
 *   3. createShowaBusShelterAsset()     — 「旧道入口」做旧浅绿钢架公车候车亭：真 3D 22 峰波浪镀锌铁皮屋顶
 *                                         （湿润反光 + 锈渍 + 屋顶散落 3D 湿红叶！）+ 做旧顶牌 + 雨痕透明侧玻 +
 *                                         剥落时刻表壁画 + 真木长椅 + 柔软紫坐垫 + 透明塑料伞 + 立式烟灰缸 +
 *                                         铁丝废纸篓 + 工业反射罩 HDR 日光灯管
 *   4. createBusStopSignAsset()         — 经典日式双面圆搪瓷站牌（バス / のりば）+ 横向做旧站名副牌 + 时刻表箱
 *   5. createGreenPhoneBoothAsset()     — 昭和绿框公用电话亭（HDR 发光「公衆電話」顶楣 + 雨痕玻璃 +
 *                                         翠绿按键公用电话机 + 黑听筒 + 螺旋听筒线 + 不锈钢台面 + 电话簿 + 薄荷内照）
 *   6. createMountainShopHouseAsset()   — 「山田商店」二层昭和木造老宅 + 瓦楞铁皮 1F 雨棚 + 褪色木匾 + HDR 2F 琥珀障子窗 +
 *                                         相连一层木偏屋（白格高窗 + 1F 发光障子窗 + 枯枝秋树 + 复古自行车 + 砖墙）
 *   7. createRoadsideShrineAsset()      — 路边弯檐暗红立边金属顶山神小祠堂（お地蔵堂）+ 赛钱箱 + HDR 摇曳石灯笼
 *   8. createConvexMirrorPostAsset()    — 独立橙杆山道拐角凸面反光镜 + 底部小辅牌
 * ============================================================ */
import { THREE } from '../threeRef.js';
import { pressedBox } from '../props/nightstopSubwayCraft.js';
import { mountRainGlaze } from '../props/nightstopRain.js';
import { buildShelterKeepsakes, foldedUmbrellaGeometry } from '../props/miniatureDetails.js';
import {
    createAsphaltTextures,
    createStoneWallTextures,
    createWoodPlankTextures,
    createKawaraRoofTextures,
    createBusShelterFasciaTexture,
    drawBusShelterFasciaCanvas,
    createBusStopSignTexture,
    drawBusStopSignCanvas,
    createBusStopSubPlateTexture,
    drawBusStopSubPlateCanvas,
    createBusTimetableTexture,
    createPhoneBoothHeaderTexture,
    createPayphoneFrontTexture,
    createShelterBackWallTexture,
    createWireMeshTexture,
    createCurbWeedTexture,
    createCurbConcreteTexture,
    createShowaStoreSignTexture,
    createTrafficSignTexture,
    createSoftGlowTexture,
    createVendingDrinkLabelTexture,
    createVendingBackdropTexture,
    createVendingRailTexture,
    createVendingLowerPanelTexture,
    createVendingCoinPanelTexture,
    createVendingGlassTexture,
} from '../textures/signAtlas.js';
import {
    createWeatheredSteelTextures,
    createCorrugatedGalvanizedTextures,
    createWeatheredConcretePadTextures,
    createWarmWoodGrainTextures,
    createDirtyRainGlassTexture,
    createJapaneseStuccoTextures,
    buildContactShadow,
} from '../textures/materialLibrary.js';
import { buildRecessedWindow, buildACUnit } from '../props/streetProps.js';

export function mountainRoadCenterX(z) {
    return 2.05 + Math.sin(z * 0.24) * 0.72;
}

/**
 * 构建真实 3D 波形公路钢护栏截面（W-Beam Profile，沿 +Z 挤出指定长度）
 * 彻底替代廉价平板 BoxGeometry，在深夜路灯掠射下呈现逼真双峰金属高光与槽影！
 */
function createWBeamRailGeometry(length) {
    const t = 0.014;
    const h = 0.27;
    const d = 0.068;
    const pts = [
        [0, -h * 0.50],
        [d, -h * 0.34],
        [d, -h * 0.14],
        [d * 0.18, -h * 0.04],
        [d * 0.18, h * 0.04],
        [d, h * 0.14],
        [d, h * 0.34],
        [0, h * 0.50],
    ];
    const shape = new THREE.Shape();
    shape.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
    for (let i = pts.length - 1; i >= 0; i--) shape.lineTo(pts[i][0] - t, pts[i][1]);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false, steps: 1 });
    geo.translate(0, 0, -length * 0.5);
    geo.computeVertexNormals();
    return geo;
}

/**
 * 构建真 3D 22 峰波浪镀锌瓦楞铁皮屋顶（带光滑解析法线与规范化 [0,1] UV，
 * 复刻 frame_014 深夜路灯映照在湿润波浪铁皮上的真实金属高光与波谷暗影！）
 */
function createCorrugatedRoofSheetGeometry(widthX, lengthZ, waves = 22, ampY = 0.022, thick = 0.014) {
    const segsZ = waves * 6;
    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];

    const yAt = (z) => Math.sin(((z + lengthZ * 0.5) / lengthZ) * waves * Math.PI * 2) * ampY;
    const dyDz = (z) => Math.cos(((z + lengthZ * 0.5) / lengthZ) * waves * Math.PI * 2)
        * ampY * (waves * Math.PI * 2 / lengthZ);

    // 顶面 + 底面光滑连续波浪曲面（解析法线零棱角！）
    for (const face of [1, -1]) {
        const baseIdx = positions.length / 3;
        const yOff = face > 0 ? thick * 0.5 : -thick * 0.5;
        for (let ix = 0; ix <= 1; ix++) {
            const u = ix;
            const x = -widthX * 0.5 + widthX * u;
            for (let iz = 0; iz <= segsZ; iz++) {
                const v = iz / segsZ;
                const z = -lengthZ * 0.5 + lengthZ * v;
                const y = yAt(z) + yOff;
                const slope = dyDz(z);
                const invLen = 1 / Math.hypot(1, slope);
                const ny = face * invLen;
                const nz = -face * slope * invLen;
                positions.push(x, y, z);
                normals.push(0, ny, nz);
                uvs.push(u, v);
            }
        }
        const stride = segsZ + 1;
        for (let iz = 0; iz < segsZ; iz++) {
            const a = baseIdx + iz;
            const b = baseIdx + stride + iz;
            const c = a + 1;
            const d = b + 1;
            if (face > 0) {
                indices.push(a, c, b, b, c, d);
            } else {
                indices.push(a, b, c, b, d, c);
            }
        }
    }

    // 前后波浪断面封口（+X 迎街檐口与 -X 后沿都能看到真实波浪厚度！）
    for (const sideX of [-1, 1]) {
        const x = sideX * widthX * 0.5;
        const baseIdx = positions.length / 3;
        for (let iz = 0; iz <= segsZ; iz++) {
            const v = iz / segsZ;
            const z = -lengthZ * 0.5 + lengthZ * v;
            const yc = yAt(z);
            positions.push(x, yc + thick * 0.5, z, x, yc - thick * 0.5, z);
            normals.push(sideX, 0, 0, sideX, 0, 0);
            uvs.push(0, v, 0.04, v);
            if (iz < segsZ) {
                const r0 = baseIdx + iz * 2;
                const r1 = r0 + 2;
                if (sideX > 0) {
                    indices.push(r0, r0 + 1, r1, r1, r0 + 1, r1 + 1);
                } else {
                    indices.push(r0, r1, r0 + 1, r1, r1 + 1, r0 + 1);
                }
            }
        }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
}

/**
 * 构建真 3D 日式陶土和瓦（桟瓦）坡面几何体：
 * 沿屋脊方向（Z）呈真实半圆隆起瓦垅波形、沿下坡方向（+X）呈真实瓦片叠压锯齿阶梯，
 * 附完整底面檐板与四边封口，彻底告别廉价平面薄板屋顶！
 */
function createKawaraTileSlopeGeometry(slopeX, lengthZ, colsZ = 22, rowsX = 10, waveAmp = 0.024, stepAmp = 0.015, thick = 0.068) {
    const segsZ = colsZ * 4;
    const segsX = rowsX * 2;
    // Sample the lip itself rather than the midpoint: the last 9% is the
    // overlapped return of each course, while the broad face sheds water.
    const rowU = ix => (Math.floor(ix / 2) + (ix % 2) * 0.91) / rowsX;
    const positions = [];
    const uvs = [];
    const indices = [];

    const topY = (u, v) => {
        const wave = Math.pow(0.5 + 0.5 * Math.cos(v * colsZ * Math.PI * 2), 1.35) * (waveAmp * 2) - waveAmp * 0.4;
        const coursePos = u * rowsX;
        const step = (coursePos % 1 > 0.5 ? 1 : 0) * stepAmp;
        return thick * 0.5 + wave + step;
    };

    // 1) 顶面 3D 瓦片网格
    const topBase = 0;
    for (let ix = 0; ix <= segsX; ix++) {
        const u = rowU(ix);
        const x = -slopeX * 0.5 + slopeX * u;
        for (let iz = 0; iz <= segsZ; iz++) {
            const v = iz / segsZ;
            const z = -lengthZ * 0.5 + lengthZ * v;
            positions.push(x, topY(u, v), z);
            // The atlas has twelve rolled tiles across and fourteen rows.
            uvs.push((v * colsZ + 0.5) / 12, 1 - u * rowsX / 14);
        }
    }
    const stride = segsZ + 1;
    for (let ix = 0; ix < segsX; ix++) {
        for (let iz = 0; iz < segsZ; iz++) {
            const a = topBase + ix * stride + iz;
            const b = a + stride;
            const c = a + 1;
            const d = b + 1;
            indices.push(a, c, b, b, c, d);
        }
    }

    // 2) 实心底面木檐 soffit（仰视绝不透空）
    const botBase = positions.length / 3;
    const bx0 = -slopeX * 0.5;
    const bx1 = slopeX * 0.5;
    const bz0 = -lengthZ * 0.5;
    const bz1 = lengthZ * 0.5;
    const by = -thick * 0.5;
    positions.push(bx0, by, bz0, bx1, by, bz0, bx0, by, bz1, bx1, by, bz1);
    uvs.push(0, 0, 1, 0, 0, 1, 1, 1);
    indices.push(botBase, botBase + 1, botBase + 2, botBase + 1, botBase + 3, botBase + 2);

    // 3) 屋脊端 (-X) 与檐口瓦当端 (+X) 波浪封口
    for (const endX of [0, 1]) {
        const x = endX === 0 ? bx0 : bx1;
        const u = endX;
        const base = positions.length / 3;
        for (let iz = 0; iz <= segsZ; iz++) {
            const v = iz / segsZ;
            const z = -lengthZ * 0.5 + lengthZ * v;
            positions.push(x, topY(u, v), z, x, by, z);
            uvs.push(v * 3.0, 1, v * 3.0, 0);
            if (iz < segsZ) {
                const r0 = base + iz * 2;
                const r1 = r0 + 2;
                if (endX === 0) indices.push(r0, r0 + 1, r1, r1, r0 + 1, r1 + 1);
                else indices.push(r0, r1, r0 + 1, r1, r1 + 1, r0 + 1);
            }
        }
    }
    // 4) 山墙两侧 (-Z / +Z) 厚度封边
    for (const endZ of [0, 1]) {
        const z = endZ === 0 ? bz0 : bz1;
        const v = endZ;
        const base = positions.length / 3;
        for (let ix = 0; ix <= segsX; ix++) {
            const u = rowU(ix);
            const x = -slopeX * 0.5 + slopeX * u;
            positions.push(x, topY(u, v), z, x, by, z);
            uvs.push(u * 2.4, 1, u * 2.4, 0);
            if (ix < segsX) {
                const r0 = base + ix * 2;
                const r1 = r0 + 2;
                if (endZ === 1) indices.push(r0, r0 + 1, r1, r1, r0 + 1, r1 + 1);
                else indices.push(r0, r1, r0 + 1, r1, r1 + 1, r0 + 1);
            }
        }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
}

/**
 * 构建贴靠主屋背墙的 3 坡实体寄栋（Hipped）日式陶瓦屋顶：
 * z=0 严密贴靠 2F 主屋背墙，z=-depthZ 为后檐坡，±widthX/2 为左右坡，
 * 自动形成 45° 斜脊交线与 3D 瓦垅凹凸，且底部全封闭零空缝！
 */
function createHippedKawaraRoofGeometry(widthX, depthZ, peakH, ridgeLenZ) {
    const halfW = widthX * 0.5;
    const hipLen = depthZ - ridgeLenZ;
    const positions = [];
    const uvs = [];
    const indices = [];
    const bottom = -0.09;
    const vertex = (x, y, z, u, v) => {
        uvs.push(u, v);
        return positions.push(x, y, z) / 3 - 1;
    };
    const panel = (a, b, c, d) => indices.push(a, b, c, b, d, c);
    // Each pitch is unwrapped along the eaves. Clip each physical roll at its
    // hip instead of stretching a rectangular grid and projecting through it.
    // Keep a common height on both sides of a hip so no light gets through.
    const slope = (axis, courses, rolls) => {
        const rear = axis === 0;
        const span = rear ? widthX : depthZ;
        const rows = courses * 2;
        let last;
        const start = rear ? -1 : vertex(0, bottom, 0, 0, 0);
        for (let i = 0; i <= rows; i++) {
            const t = (Math.floor(i / 2) + (i % 2) * 0.91) / courses;
            const len = rear ? t * halfW : ridgeLenZ + t * hipLen;
            const left = rear ? halfW - len : 0;
            const right = rear ? halfW + len : len;
            const row = [];
            const add = along => {
                const roll = rolls * along / span;
                const amp = Math.min(1, (right - along) * 12, rear ? (along - left) * 12 : 1);
                const wave = Math.pow(0.5 + Math.cos(roll * 2 * Math.PI) * 0.5, 1.35);
                const y = peakH * (1 - t) + (wave * 0.044 + (i % 2) * 0.024) * amp;
                const x = rear ? along - halfW : axis * halfW * t;
                const z = rear ? -ridgeLenZ - hipLen * t : -along;
                const idx = vertex(x, y, z, (roll + 0.5) / 12, 1 - t * courses / 14);
                row.push({ along, idx });
            };
            add(left);
            for (let j = 1; j < 4 * rolls; j++) {
                const a = j * span / (4 * rolls);
                if (a > left + 0.0001 && a < right - 0.0001) add(a);
            }
            if (right > left) add(right);
            if (last) {
                // Zip unequal rows in roll order; the rear starts with a
                // single apex vertex rather than a strip of zero-area faces.
                let a = 0, b = 0;
                while (a < last.length - 1 || b < row.length - 1) {
                    const i0 = last[a].idx, i1 = row[b].idx;
                    const up = b === row.length - 1 ||
                        (a < last.length - 1 && last[a + 1].along < row[b + 1].along);
                    const next = up ? last[++a].idx : row[++b].idx;
                    if (axis > 0) indices.push(i0, i1, next);
                    else indices.push(i0, next, i1);
                }
                if (!rear) {
                    if (axis > 0) indices.push(last[0].idx, start, row[0].idx);
                    else indices.push(last[0].idx, row[0].idx, start);
                    if (i === rows) {
                        const end = vertex(axis * halfW, bottom, 0, 1, 0);
                        if (axis > 0) indices.push(row[0].idx, start, end);
                        else indices.push(row[0].idx, end, start);
                    }
                }
            }
            last = row;
        }
        let prev;
        for (const { idx, along } of last) {
            const [x, y, z] = positions.slice(3 * idx, 3 * idx + 3);
            const top = vertex(x, y, z, along / span, 1);
            const low = vertex(x, bottom, z, along / span, 0);
            if (prev) {
                if (axis > 0) panel(prev.top, prev.low, top, low);
                else panel(prev.top, top, prev.low, low);
            }
            prev = { top, low };
        }
    };
    slope(-1, 8, 18);
    slope(1, 8, 18);
    slope(0, 7, 17);
    panel(vertex(-halfW, bottom, 0, 0, 0), vertex(-halfW, bottom, -depthZ, 0, 1),
        vertex(halfW, bottom, 0, 1, 0), vertex(halfW, bottom, -depthZ, 1, 1));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
}

/** 构造精致 3D 散落湿润秋叶 InstancedMesh（贴附于屋顶波浪/站台地面/人行道，复刻 frame_013/014！） */
function buildFallenLeavesInstanced(specs) {
    const leafShape = new THREE.Shape();
    leafShape.moveTo(0, -0.055);
    leafShape.quadraticCurveTo(0.038, -0.015, 0.032, 0.035);
    leafShape.quadraticCurveTo(0, 0.068, 0, 0.068);
    leafShape.quadraticCurveTo(-0.032, 0.035, -0.038, -0.015);
    leafShape.closePath();
    const leafGeo = new THREE.ShapeGeometry(leafShape, 5);
    leafGeo.rotateX(-Math.PI / 2);

    const leafMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.36,
        metalness: 0.05,
        side: THREE.DoubleSide,
    });
    const inst = new THREE.InstancedMesh(leafGeo, leafMat, specs.length);
    const dummy = new THREE.Object3D();
    // 写实雨湿深暗枯红/深褐秋叶（彻底告别刺眼橘红彩纸屑！）
    const cols = [0x4c2017, 0x59281b, 0x3d2217, 0x52301a, 0x452418];
    specs.forEach((sp, i) => {
        dummy.position.set(sp.x, sp.y, sp.z);
        dummy.rotation.set(sp.rx || 0, sp.ry || (i * 1.9), sp.rz || 0);
        dummy.scale.setScalar(sp.s || (0.80 + (i % 4) * 0.18));
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        inst.setColorAt(i, new THREE.Color(cols[i % cols.length]));
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.userData.noOutline = true;
    return inst;
}

/** 1. 真实 S 弯湿润暗沥青山道曲面 + 路缘石/排水明沟/杂草 + 左前拐角 3D W-Beam 公路护栏 */
export function createCurvedMountainRoadAsset() {
    const g = new THREE.Group();
    g.name = 'asset_curved_mountain_road';
    const segs = 44;
    const zMin = -5.75;
    const zMax = 5.75;
    const halfW = 2.38;

    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];

    for (let i = 0; i <= segs; i++) {
        const v = i / segs;
        const z = zMin + (zMax - zMin) * v;
        const cx = mountainRoadCenterX(z);
        positions.push(cx - halfW, 0.012, z, cx + halfW, 0.012, z);
        normals.push(0, 1, 0, 0, 1, 0);
        uvs.push(0, v, 1, v);
        if (i < segs) {
            const r0 = i * 2;
            const r1 = r0 + 2;
            indices.push(r0, r1, r0 + 1, r0 + 1, r1, r1 + 1);
        }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);

    const roadTex = createAsphaltTextures({
        dark: true,
        wet: true,
        cracks: true,
        autumnLeaves: true,
        puddles: 14,
        edgeLines: true,
        centerDashed: true,
        roadText: '30',
        textX: 0.68,
        textY: 0.36,
        textScale: 0.11,
        seed: 9012,
    });
    const roadMat = new THREE.MeshStandardMaterial({
        map: roadTex.map,
        roughnessMap: roadTex.roughnessMap,
        bumpMap: roadTex.bumpMap,
        bumpScale: 0.022,
        roughness: 0.96,
        metalness: 0.16,
        envMapIntensity: 1.45,
    });
    const mesh = new THREE.Mesh(geo, roadMat);
    mesh.userData.noMerge = true;
    g.userData.vanPose = new THREE.Vector4(0, 0, 0, 0);
    g.userData.rainTime = mountRainGlaze(mesh, g.userData.vanPose);
    mesh.receiveShadow = true;
    mesh.userData.noOutline = true;
    g.add(mesh);

    // ★ 连续贴合 S 弯的无缝混凝土路缘石（彻底消除方块断缝！）+ 凹入混凝土排水侧沟 + 铸铁篦子 + 透明多叶路缝野草丛（告别绿圆锥！）
    const buildCurvedStrip = (xOffsetInner, xOffsetOuter, yBot, yTop) => {
        const sSegs = 44;
        const pos = [];
        const nor = [];
        const uv = [];
        const idx = [];
        const pushQuad = (a, b, c, d, n, u0, u1) => {
            const k = pos.length / 3;
            pos.push(...a, ...b, ...c, ...d);
            nor.push(...n, ...n, ...n, ...n);
            uv.push(u0, 0, u1, 0, u1, 1, u0, 1);
            idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
        };
        for (let i = 0; i < sSegs; i++) {
            const v0 = i / sSegs;
            const v1 = (i + 1) / sSegs;
            const z0 = zMin + (zMax - zMin) * v0;
            const z1 = zMin + (zMax - zMin) * v1;
            const x0i = mountainRoadCenterX(z0) - halfW + xOffsetInner;
            const x0o = mountainRoadCenterX(z0) - halfW + xOffsetOuter;
            const x1i = mountainRoadCenterX(z1) - halfW + xOffsetInner;
            const x1o = mountainRoadCenterX(z1) - halfW + xOffsetOuter;
            // 顶面
            pushQuad([x0i, yTop, z0], [x1i, yTop, z1], [x1o, yTop, z1], [x0o, yTop, z0], [0, 1, 0], v0, v1);
            // 面向道路的立面 (+X)
            pushQuad([x0o, yBot, z0], [x1o, yBot, z1], [x1o, yTop, z1], [x0o, yTop, z0], [1, 0, 0], v0, v1);
        }
        const gStrip = new THREE.BufferGeometry();
        gStrip.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        gStrip.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        gStrip.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        gStrip.setIndex(idx);
        return gStrip;
    };

    const curbMat = new THREE.MeshStandardMaterial({
        map: createCurbConcreteTexture(),
        roughness: 0.78,
        metalness: 0.05,
    });
    const curbRibbon = new THREE.Mesh(buildCurvedStrip(-0.18, 0.0, 0.0, 0.155), curbMat);
    curbRibbon.receiveShadow = true;
    curbRibbon.castShadow = true;
    curbRibbon.userData.noOutline = true;

    // 紧贴路缘石外侧的湿润混凝土排水侧沟（側溝）
    const gutterMat = new THREE.MeshStandardMaterial({ color: 0x393d44, roughness: 0.42, metalness: 0.14 });
    const gutterRibbon = new THREE.Mesh(buildCurvedStrip(0.0, 0.22, 0.008, 0.020), gutterMat);
    gutterRibbon.receiveShadow = true;
    gutterRibbon.userData.noOutline = true;
    g.add(curbRibbon, gutterRibbon);

    const grateMat = new THREE.MeshStandardMaterial({ color: 0x262a30, roughness: 0.52, metalness: 0.56 });
    const grateGeo = pressedBox(0.18, 0.018, 0.44, 0.004);
    const grates = new THREE.InstancedMesh(grateGeo, grateMat, 6);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 6; i++) {
        const z = -4.3 + i * 1.82;
        const cx = mountainRoadCenterX(z);
        const dx = mountainRoadCenterX(z + 0.12) - cx;
        dummy.position.set(cx - halfW + 0.11, 0.022, z);
        dummy.rotation.set(0, Math.atan2(dx, 0.12), 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        grates.setMatrixAt(i, dummy.matrix);
    }
    grates.instanceMatrix.needsUpdate = true;
    grates.receiveShadow = true;
    g.add(grates);

    // 交叉透明多叶路缝野草丛（真实复刻 frame_013/014 路缘石缝野草，彻底告别绿色小圆锥！）
    const weedMat = new THREE.MeshStandardMaterial({
        map: createCurbWeedTexture(),
        alphaTest: 0.28,
        roughness: 0.88,
        side: THREE.DoubleSide,
    });
    const weedCardGeo = new THREE.PlaneGeometry(0.18, 0.15);
    weedCardGeo.translate(0, 0.075, 0);
    const weeds = new THREE.InstancedMesh(weedCardGeo, weedMat, 76);
    for (let i = 0; i < 38; i++) {
        const z = -5.2 + i * 0.275;
        const cx = mountainRoadCenterX(z);
        const wx = cx - halfW + 0.01 + ((i * 19) % 5 - 2) * 0.012;
        const sc = 0.68 + (i % 4) * 0.22;
        for (let p = 0; p < 2; p++) {
            dummy.position.set(wx, 0.016, z);
            dummy.rotation.set(0, i * 0.9 + p * Math.PI * 0.5, 0);
            dummy.scale.setScalar(sc);
            dummy.updateMatrix();
            weeds.setMatrixAt(i * 2 + p, dummy.matrix);
        }
    }
    weeds.instanceMatrix.needsUpdate = true;
    weeds.userData.noOutline = true;
    g.add(weeds);

    // 左前拐角 3D W-Beam 公路白色钢护栏 + 橙白反光路锥（100% 复刻 frame_013/014 左侧弯道！）
    const railWhiteMat = new THREE.MeshStandardMaterial({
        color: 0xc8ced4,
        roughness: 0.42,
        metalness: 0.46,
        envMapIntensity: 1.3,
    });
    const postMat = new THREE.MeshStandardMaterial({ color: 0x5c626a, roughness: 0.62, metalness: 0.52 });
    const leftPts = [2.42, 3.38, 4.34, 5.26];
    for (let i = 0; i < leftPts.length; i++) {
        const z = leftPts[i];
        const x = mountainRoadCenterX(z) - halfW - 0.16;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.046, 0.78, 10), postMat);
        post.position.set(x, 0.52, z);
        post.castShadow = true;
        g.add(post);
        if (i < leftPts.length - 1) {
            const z2 = leftPts[i + 1];
            const x2 = mountainRoadCenterX(z2) - halfW - 0.16;
            const dx = x2 - x;
            const dz = z2 - z;
            const segLen = Math.hypot(dx, dz) + 0.10;
            const beam = new THREE.Mesh(createWBeamRailGeometry(segLen), railWhiteMat);
            beam.position.set((x + x2) * 0.5 + 0.03, 0.68, (z + z2) * 0.5);
            beam.rotation.y = Math.atan2(dx, dz);
            beam.castShadow = true;
            beam.receiveShadow = true;
            g.add(beam);
        }
    }
    // 护栏端部圆弧端头（袖ビーム）
    const endCap = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.27, 10), railWhiteMat);
    endCap.position.set(mountainRoadCenterX(2.42) - halfW - 0.12, 0.68, 2.38);
    g.add(endCap);

    // 护栏下小橙锥（复刻 frame_013/014 左下路锥！）
    const coneMat = new THREE.MeshStandardMaterial({ color: 0xc94226, roughness: 0.48 });
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.11, 0.414, 15), coneMat);
    cone.position.set(mountainRoadCenterX(3.35) - halfW - 0.34, 0.38, 3.35);
    cone.castShadow = true;
    const coneBase = new THREE.Mesh(pressedBox(0.28, 0.035, 0.28, 0.012), new THREE.MeshStandardMaterial({ color: 0x26282e, roughness: 0.85 }));
    coneBase.position.set(mountainRoadCenterX(3.35) - halfW - 0.34, 0.158, 3.35);
    g.add(cone, coneBase);

    // 贴附人行道与路沿的 3D 散落湿润秋红叶（复刻 frame_013/014！）
    const leafSpecs = [];
    for (let i = 0; i < 34; i++) {
        const z = -4.2 + i * 0.24;
        const cx = mountainRoadCenterX(z);
        const onSidewalk = i % 3 !== 0;
        const lx = onSidewalk
            ? (cx - halfW - 0.28 - ((i * 29) % 10) * 0.085)
            : (cx - halfW + 0.16 + ((i * 17) % 6) * 0.09);
        leafSpecs.push({ x: lx, y: onSidewalk ? 0.146 : 0.018, z, ry: i * 1.7, s: 0.85 + (i % 4) * 0.25 });
    }
    g.add(buildFallenLeavesInstanced(leafSpecs));

    g.userData.assetMeta = { id: 'curved_mountain_road', category: 'terrain' };
    return g;
}

/** 2. 倾斜石垣砌石山坡挡土墙 + 混凝土笠木 + 3D W-Beam 右护栏 + 微型朱红鸟居地藏龛 + 警告牌 + 银芒草 */
export function createStoneEmbankmentAsset() {
    const g = new THREE.Group();
    g.name = 'asset_stone_embankment';
    const stoneTex = createStoneWallTextures({ repeat: [3.6, 1.3], seed: 8112 });
    const stoneMat = new THREE.MeshStandardMaterial({
        map: stoneTex.map,
        bumpMap: stoneTex.bumpMap,
        bumpScale: 0.052,
        roughness: 0.90,
        metalness: 0.04,
    });
    const copingMat = new THREE.MeshStandardMaterial({ color: 0x5c6066, roughness: 0.84 });

    // 15° 收分梯形真石垣剖面（复刻 frame_015/016 真实日本山道石垣斜墙，非积木方块！）
    const wallShape = new THREE.Shape();
    wallShape.moveTo(4.78, 0.0);
    wallShape.lineTo(6.68, 0.0);
    wallShape.lineTo(6.68, 1.34);
    wallShape.lineTo(5.12, 1.34);
    wallShape.closePath();
    const wallGeo = new THREE.ExtrudeGeometry(wallShape, { depth: 11.46, bevelEnabled: false });
    wallGeo.translate(0, 0, -5.73);
    // 归一化 UV，令砌石纹理沿墙面清晰无拉伸
    const wPos = wallGeo.attributes.position;
    const wUv = wallGeo.attributes.uv;
    for (let i = 0; i < wPos.count; i++) {
        const cap = Math.abs(wallGeo.attributes.normal.getZ(i)) > 0.95;
        const u = cap ? (wPos.getX(i) - 4.78) / 11.46 : (wPos.getZ(i) + 5.73) / 11.46;
        wUv.setXY(i, u, wPos.getY(i) / 1.34);
    }
    wallGeo.computeVertexNormals();
    const stoneWall = new THREE.Mesh(wallGeo, stoneMat);
    stoneWall.receiveShadow = true;
    stoneWall.castShadow = true;

    // 顶部混凝土笠木压顶条 + 苔藓林地表层
    const coping = new THREE.Mesh(pressedBox(0.24, 0.10, 11.48, 0.015), copingMat);
    coping.position.set(5.14, 1.39, 0);
    coping.receiveShadow = true;
    coping.castShadow = true;
    const mossCap = new THREE.Mesh(
        new THREE.BoxGeometry(1.52, 0.14, 11.46),
        new THREE.MeshStandardMaterial({ color: 0x203022, roughness: 0.96 })
    );
    mossCap.position.set(5.92, 1.36, 0);
    mossCap.receiveShadow = true;
    g.add(stoneWall, coping, mossCap);

    // 路边右侧连续 3D W-Beam 白色公路钢护栏 + 反光柱标
    const railMat = new THREE.MeshStandardMaterial({
        color: 0xc2c8ce,
        roughness: 0.44,
        metalness: 0.46,
        envMapIntensity: 1.3,
    });
    const postMat = new THREE.MeshStandardMaterial({ color: 0x5c626a, roughness: 0.64, metalness: 0.52 });
    const reflMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.0, 1.15, 0.25), toneMapped: false });
    for (let i = 0; i < 8; i++) {
        const z = -4.6 + i * 1.32;
        const x = Math.min(4.70, mountainRoadCenterX(z) + 2.46);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.044, 0.76, 8), postMat);
        post.position.set(x, 0.38, z);
        post.castShadow = true;
        g.add(post);
        if (i % 2 === 1) {
            const refl = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.07, 0.05), reflMat);
            refl.position.set(x - 0.04, 0.64, z);
            refl.userData.noOutline = true;
            g.add(refl);
        }
        if (i < 7 && i !== 1) {
            const z2 = z + 1.32;
            const x2 = Math.min(4.70, mountainRoadCenterX(z2) + 2.46);
            const dx = x2 - x;
            const dz = z2 - z;
            const len = Math.hypot(dx, dz) + 0.08;
            const seg = new THREE.Mesh(createWBeamRailGeometry(len), railMat);
            // 翻转波峰朝向道路 (-X)
            seg.scale.x = -1;
            seg.position.set((x + x2) * 0.5 - 0.03, 0.56, (z + z2) * 0.5);
            seg.rotation.y = Math.atan2(dx, dz);
            seg.castShadow = true;
            seg.receiveShadow = true;
            g.add(seg);
        }
    }

    // 复刻 frame_015 路边右侧山壁小朱红鸟居 + 供奉石地藏小龛！
    const niche = new THREE.Group();
    niche.position.set(4.56, 0.02, -2.55);
    niche.rotation.y = -Math.PI / 2;
    const toriiRed = new THREE.MeshStandardMaterial({ color: 0x8c281e, roughness: 0.72 });
    for (const sx of [-0.30, 0.30]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.92, 8), toriiRed);
        col.position.set(sx, 0.46, 0.16);
        col.castShadow = true;
        niche.add(col);
    }
    const kasagi = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.07, 0.11), toriiRed);
    kasagi.position.set(0, 0.93, 0.16);
    const nuki = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.045, 0.06), toriiRed);
    nuki.position.set(0, 0.76, 0.16);
    const jizoStone = new THREE.MeshStandardMaterial({ color: 0x6c7074, roughness: 0.92 });
    const jizoBase = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.28), jizoStone);
    jizoBase.position.set(0, 0.07, -0.06);
    const jizoBody = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.34, 8), jizoStone);
    jizoBody.position.set(0, 0.31, -0.06);
    const jizoHead = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), jizoStone);
    jizoHead.position.set(0, 0.52, -0.06);
    const bib = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.11, 6), toriiRed);
    bib.position.set(0, 0.41, -0.03);
    const votive = new THREE.Mesh(
        new THREE.BoxGeometry(0.055, 0.08, 0.055),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.55, 0.58), toneMapped: false })
    );
    votive.position.set(0.16, 0.18, 0.04);
    votive.userData.noOutline = true;
    const nicheGlow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: createSoftGlowTexture('rgba(255,190,108,0.82)', 'rgba(255,140,60,0)'),
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
    }));
    nicheGlow.position.set(0.16, 0.22, 0.10);
    nicheGlow.scale.set(0.75, 0.75, 1);
    niche.add(kasagi, nuki, jizoBase, jizoBody, jizoHead, bib, votive, nicheGlow);
    g.add(niche);

    // 弯道菱形黄色警示牌（3D 有厚度铝板 + 抱杆卡箍，复刻 frame_016 右上！）
    const warnPole = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.034, 2.55, 8), postMat);
    warnPole.position.set(4.56, 1.275, -3.75);
    warnPole.castShadow = true;
    const warnBack = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.42, 0.018),
        new THREE.MeshStandardMaterial({ color: 0x868c92, roughness: 0.52, metalness: 0.48 })
    );
    warnBack.position.set(4.56, 2.34, -3.72);
    warnBack.rotation.z = Math.PI / 4;
    const warnFace = new THREE.Mesh(
        new THREE.PlaneGeometry(0.58, 0.58),
        new THREE.MeshStandardMaterial({ map: createTrafficSignTexture('warning'), transparent: true, side: THREE.DoubleSide, roughness: 0.36 })
    );
    warnFace.position.set(4.56, 2.34, -3.705);
    warnFace.userData.noOutline = true;
    g.add(warnPole, warnBack, warnFace);

    // 石垣脚野生摇曳银芒草丛
    // The sloped verge and clumps share the scene vegetation draw.
    g.userData.assetMeta = { id: 'stone_embankment', category: 'terrain' };
    return g;
}

/** 3. 「旧道入口」做旧锈蚀浅绿钢架公车候车亭（真 3D 22峰波浪镀锌铁皮顶 + 屋顶红叶 + 雨痕玻璃 + 工业荧光灯罩 + 全套故事道具！） */
export function createShowaBusShelterAsset(isUltra = false) {
    const g = new THREE.Group();
    g.name = 'asset_showa_bus_shelter';

    const steelTex = createWeatheredSteelTextures({ base: '#3d5148', rust: 0.44, seed: 4412 });
    const mossGreenSteel = new THREE.MeshStandardMaterial({
        map: steelTex.map,
        roughnessMap: steelTex.roughnessMap,
        roughness: 0.82,
        metalness: 0.36,
    });
    const rustMat = new THREE.MeshStandardMaterial({ color: 0x3d322b, roughness: 0.86, metalness: 0.34 });
    // 雨湿沧桑深灰褐老旧腐木长椅（彻底告别亮橘色松木感！复刻 frame_013！）
    const woodTex = createWarmWoodGrainTextures({ base: '#3f3832', planks: 4, seed: 4415 });
    const woodBenchMat = new THREE.MeshStandardMaterial({ map: woodTex.map, bumpMap: woodTex.bumpMap, bumpScale: 0.020, roughness: 0.86 });
    const padTex = createWeatheredConcretePadTextures({ seed: 8892 });
    const rainGlassTexL = createDirtyRainGlassTexture({ seed: 7078, cracked: false });
    const rainGlassTexR = createDirtyRainGlassTexture({ seed: 7079, cracked: true });
    // 复刻 frame_014 湿润镀锌银灰瓦楞铁皮（精准还原路灯掠射下的清亮银暖金属波纹高光！）
    const galvTex = createCorrugatedGalvanizedTextures({ base: '#4a535c', rust: 0.14, repeat: [1.5, 2.2], seed: 4429 });

    // 湿润积水带落红叶的混凝土站亭地台
    const pad = new THREE.Mesh(
        pressedBox(1.80, 0.08, 3.36, 0.014),
        new THREE.MeshStandardMaterial({
            map: padTex.map,
            roughnessMap: padTex.roughnessMap,
            roughness: 0.92,
            metalness: 0.06,
            envMapIntensity: 1.25,
        })
    );
    pad.position.set(0.14, 0.04, 0);
    pad.receiveShadow = true;
    pad.castShadow = true;
    g.add(pad, buildContactShadow(2.18, 3.68, 0.58));

    // 做旧钢架立柱 + 柱脚地脚法兰板 + 顶纵梁 + 前角撑斜铁（复刻 frame_013！）
    for (const sz of [-1.52, 0, 1.52]) {
        const postB = new THREE.Mesh(new THREE.BoxGeometry(0.082, 2.50, 0.082), mossGreenSteel);
        postB.position.set(-0.62, 1.25, sz);
        postB.castShadow = true;
        postB.receiveShadow = true;
        const footB = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.026, 0.14), rustMat);
        footB.position.set(-0.62, 0.093, sz);
        g.add(postB, footB);
    }
    for (const sz of [-1.52, 1.52]) {
        const postF = new THREE.Mesh(new THREE.BoxGeometry(0.078, 2.28, 0.078), mossGreenSteel);
        postF.position.set(0.92, 1.14, sz);
        postF.castShadow = true;
        postF.receiveShadow = true;
        const footF = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.026, 0.135), rustMat);
        footF.position.set(0.92, 0.093, sz);
        // 双角撑斜铁（前侧与侧面）
        const brace = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.042, 0.042), mossGreenSteel);
        brace.position.set(0.75, 2.04, sz);
        brace.rotation.z = 0.72;
        const braceZ = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.042, 0.36), mossGreenSteel);
        braceZ.position.set(0.92, 2.06, sz - Math.sign(sz) * 0.16);
        braceZ.rotation.x = Math.sign(sz) * 0.72;
        g.add(postF, footF, brace, braceZ);
    }
    // 屋顶钢檩条框架（从下仰视真实结构完整，零悬浮！）
    for (const [rx, ry] of [[-0.60, 2.46], [0.16, 2.36], [0.90, 2.26]]) {
        const purlin = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, 3.16), mossGreenSteel);
        purlin.position.set(rx, ry, 0);
        purlin.castShadow = true;
        g.add(purlin);
    }
    for (const sz of [-1.52, 0, 1.52]) {
        const rafter = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.052, 0.052), mossGreenSteel);
        rafter.position.set(0.16, 2.36, sz);
        rafter.rotation.z = -0.135;
        g.add(rafter);
    }
    // 后沿雨槽与落水细管
    const backGutter = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.065, 3.38), rustMat);
    backGutter.position.set(-0.74, 2.48, 0);
    const drainPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 2.42, 8), rustMat);
    drainPipe.position.set(-0.70, 1.24, -1.56);
    g.add(backGutter, drainPipe);

    // 贴满旧时刻表与路线图的波形背墙 + 2 根 3D 竖向结构钢分格立柱（复刻 frame_013 三跨背墙立体结构！）
    const backWall = new THREE.Mesh(
        new THREE.BoxGeometry(0.062, 2.24, 3.04),
        new THREE.MeshStandardMaterial({ map: createShelterBackWallTexture(), roughness: 0.80, metalness: 0.14 })
    );
    backWall.position.set(-0.58, 1.20, 0);
    backWall.receiveShadow = true;
    backWall.castShadow = true;
    g.add(backWall);
    for (const mz of [-0.52, 0.52]) {
        const backMullion = new THREE.Mesh(new THREE.BoxGeometry(0.048, 2.24, 0.048), mossGreenSteel);
        backMullion.position.set(-0.54, 1.20, mz);
        backMullion.castShadow = true;
        g.add(backMullion);
    }

    // 带雨痕、清晰反光带与右侧放射裂纹的湿玻璃挡风侧墙（100% 复刻 frame_013/014！）
    const makeShelterGlass = (tex) => new THREE.MeshPhysicalMaterial({
        map: tex,
        color: 0xdceae4,
        transparent: true,
        opacity: 0.48,
        roughness: 0.10,
        metalness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        envMapIntensity: 1.85,
        side: THREE.DoubleSide,
        depthWrite: false,
    });
    const rainGlassL = makeShelterGlass(rainGlassTexL);
    const rainGlassR = makeShelterGlass(rainGlassTexR);
    for (const sz of [-1.52, 1.52]) {
        const lowerPanel = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.86, 0.044), mossGreenSteel);
        lowerPanel.position.set(0.15, 0.50, sz);
        lowerPanel.castShadow = true;
        lowerPanel.receiveShadow = true;
        const midRail = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.052, 0.068), mossGreenSteel);
        midRail.position.set(0.15, 0.94, sz);
        const topRail = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.055, 0.068), mossGreenSteel);
        topRail.position.set(0.15, 2.28, sz);
        topRail.rotation.z = -0.135;
        const midMullion = new THREE.Mesh(new THREE.BoxGeometry(0.036, 1.30, 0.048), mossGreenSteel);
        midMullion.position.set(0.15, 1.60, sz);
        const upperPane = new THREE.Mesh(new THREE.PlaneGeometry(1.44, 1.26), sz < 0 ? rainGlassR : rainGlassL);
        upperPane.position.set(0.15, 1.58, sz);
        upperPane.userData.noOutline = true;
        g.add(lowerPanel, midRail, topRail, midMullion, upperPane);
    }

    // ★ 核心升级：真 3D 22 峰波浪湿润镀锌铁皮屋顶 + 两侧 L 型包边泛水铁（ケラバ）+ 屋面横向檩条铆钉压条（零毛边、零穿模！复刻 frame_014！）
    const roofGeo = createCorrugatedRoofSheetGeometry(1.78, 3.42, 22, 0.022, 0.015);
    const roofMat = new THREE.MeshStandardMaterial({
        map: galvTex.map,
        roughnessMap: galvTex.roughnessMap,
        bumpMap: galvTex.bumpMap,
        bumpScale: 0.014,
        roughness: 0.54,
        metalness: 0.78,
        envMapIntensity: 2.2,
    });
    const roof = new THREE.Mesh(roofGeo, roofMat);
    roof.position.set(0.12, 2.44, 0);
    roof.rotation.z = -0.135;
    roof.castShadow = true;
    roof.receiveShadow = true;
    roof.userData.noOutline = true;
    g.add(roof);
    // 左右两侧屋檐金属包边泛水条（封住瓦楞铁皮裸露薄边，建筑结构更工整！）
    for (const sz of [-1.72, 1.72]) {
        const flashing = new THREE.Mesh(new THREE.BoxGeometry(1.80, 0.056, 0.032), mossGreenSteel);
        flashing.position.set(0.12, 2.425, sz);
        flashing.rotation.z = -0.135;
        flashing.castShadow = true;
        g.add(flashing);
    }

    // 屋顶克制点缀 4 片湿暗枯叶（绝不过度堆叠橘色亮叶，保留 frame_014 干净金属波浪质感！）
    const roofLeafSpecs = [
        [-0.26, -0.78], [0.22, -0.18], [-0.12, 0.84], [0.36, -1.10],
    ].map(([lx, lz], i) => ({
        x: 0.12 + lx,
        y: 2.475 - lx * Math.sin(0.135),
        z: lz,
        rz: -0.135,
        ry: i * 1.65,
        s: 0.78 + (i % 2) * 0.22,
    }));
    g.add(buildFallenLeavesInstanced(roofLeafSpecs));

    // 活体联动纤薄做旧顶牌：「山間町営バス · 旧道入口 · のりば →」（高度 0.28m 更利落修长，复刻 frame_013！）
    const fasciaTex = createBusShelterFasciaTexture('旧道入口');
    // Keep strokes near square at 3.46 m × 0.28 m instead of stretching
    // a 6.4:1 source over a 12.36:1 panel. Redraw live titles at the same size.
    fasciaTex.image.width = 1740;
    drawBusShelterFasciaCanvas(fasciaTex.image, '旧道入口');
    fasciaTex.anisotropy = 4;
    const fasciaMat = new THREE.MeshStandardMaterial({
        map: fasciaTex,
        emissiveMap: fasciaTex,
        emissive: new THREE.Color(0xffe4be),
        emissiveIntensity: 0.12,
        roughness: 0.68,
        metalness: 0.16,
    });
    const fascia = new THREE.Mesh(
        new THREE.BoxGeometry(0.056, 0.28, 3.46),
        [fasciaMat, mossGreenSteel]
    );
    fascia.geometry.clearGroups();
    fascia.geometry.addGroup(0, 6, 0);
    fascia.geometry.addGroup(6, 30, 1);
    fascia.position.set(1.06, 2.30, 0);
    fascia.castShadow = true;
    fascia.userData.noMerge = true;
    g.add(fascia);

    // 真实木纹长椅（4 条独立倒角坐板 + 2 条靠背板 + 锈铁支架脚）
    for (let s = 0; s < 3; s++) {
        const seatSlat = new THREE.Mesh(pressedBox(0.125, 0.042, 2.28, 0.008), woodBenchMat);
        seatSlat.position.set(-0.36 + s * 0.142, 0.455, 0);
        seatSlat.castShadow = true;
        seatSlat.receiveShadow = true;
        g.add(seatSlat);
    }
    for (const sy of [0.74, 0.91]) {
        const backSlat = new THREE.Mesh(pressedBox(0.036, 0.115, 2.28, 0.007), woodBenchMat);
        backSlat.position.set(-0.44, sy, 0);
        backSlat.rotation.z = 0.08;
        backSlat.castShadow = true;
        g.add(backSlat);
    }
    for (const sz of [-0.95, 0, 0.95]) {
        const legF = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.38, 0.044), rustMat);
        legF.position.set(-0.06, 0.27, sz);
        const legB = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.88, 0.044), rustMat);
        legB.position.set(-0.43, 0.52, sz);
        const cross = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.038, 0.042), rustMat);
        cross.position.set(-0.24, 0.42, sz);
        g.add(legF, legB, cross);
    }
    const benchShadow = buildContactShadow(0.92, 2.59, 0.71);
    benchShadow.position.set(-0.22, 0.086, 0);
    g.add(benchShadow);

    // 柔软微皱烟紫色方形布艺遗落坐垫（自然方形微鼓布垫，彻底告别圆飞碟塑料感！复刻 frame_013！）
    const cushionMat = new THREE.MeshStandardMaterial({ color: 0x52466a, roughness: 0.96, metalness: 0.0 });
    const cushionGeo = new THREE.BoxGeometry(0.36, 0.054, 0.42, 4, 2, 4);
    const cPos = cushionGeo.attributes.position;
    for (let i = 0; i < cPos.count; i++) {
        const cx = cPos.getX(i) / 0.18;
        const cz = cPos.getZ(i) / 0.21;
        const cy = cPos.getY(i);
        const edge = Math.max(Math.abs(cx), Math.abs(cz));
        const puff = Math.max(0, 1 - (cx * cx * 0.55 + cz * cz * 0.55));
        if (cy > 0) cPos.setY(i, cy * (0.55 + puff * 0.72) - edge * 0.008);
    }
    cushionGeo.computeVertexNormals();
    const cushion = new THREE.Mesh(cushionGeo, cushionMat);
    cushion.position.set(-0.20, 0.502, -0.78);
    cushion.rotation.y = 0.12;
    cushion.castShadow = true;
    g.add(cushion);
    if (isUltra) g.add(buildShelterKeepsakes());

    // 伞尖落在地台顶面，折膜倚着坐板前沿。沿椅长略倾，让特写看得出支点。
    const umbGroup = new THREE.Group();
    umbGroup.position.set(0.079, 0.08, -0.46);
    umbGroup.rotation.set(0.18, 0.28, 0.16);
    const tipShadow = buildContactShadow(0.15, 0.12, 0.7);
    tipShadow.position.copy(umbGroup.position);
    tipShadow.position.y += 0.002;
    g.add(tipShadow);
    const umbBody = new THREE.Mesh(
        isUltra ? foldedUmbrellaGeometry() : new THREE.CylinderGeometry(0.052, 0.009, 0.74, 10),
        new THREE.MeshPhysicalMaterial({ color: 0xf2f8fc, transparent: true, opacity: 0.66, roughness: 0.14, clearcoat: 0.9 })
    );
    if (isUltra) {
        umbBody.userData.noOutline = true;
        const tie = new THREE.Mesh(
            new THREE.CylinderGeometry(0.034, 0.034, 0.032, 12),
            new THREE.MeshStandardMaterial({ color: 0x99bfc6, roughness: 0.38 })
        );
        tie.position.y = 0.639;
        umbGroup.add(tie);
    } else {
        umbBody.position.y = 0.41;
    }
    const umbTip = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.90, 6), new THREE.MeshStandardMaterial({ color: 0xc2c8d0, metalness: 0.6 }));
    umbTip.position.y = 0.45;
    const umbHandle = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.013, 6, 12, Math.PI), new THREE.MeshStandardMaterial({ color: 0xebeae6, roughness: 0.32 }));
    umbHandle.position.set(0.045, 0.86, 0);
    umbGroup.add(umbBody, umbTip, umbHandle);
    g.add(umbGroup);

    // 立式镀锌圆柱烟灰缸（含加厚圆底盘 + 凹槽灰碟，复刻 frame_013/014 前左柱旁！）
    const ashMetal = new THREE.MeshStandardMaterial({ color: 0x727982, roughness: 0.46, metalness: 0.62 });
    const ashBase = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.15, 0.036, 14), rustMat);
    ashBase.position.set(0.76, 0.098, 1.24);
    const ashtray = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.118, 0.56, 14), ashMetal);
    ashtray.position.set(0.76, 0.39, 1.24);
    ashtray.castShadow = true;
    const ashRim = new THREE.Mesh(new THREE.TorusGeometry(0.096, 0.018, 6, 14), ashMetal);
    ashRim.rotation.x = Math.PI / 2;
    ashRim.position.set(0.76, 0.67, 1.24);
    const ashHole = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.082, 0.02, 12), new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.95 }));
    ashHole.position.set(0.76, 0.665, 1.24);
    g.add(ashBase, ashtray, ashRim, ashHole);

    // 右前柱旁真镂空铁丝网废纸篓（透明斜纹铁丝网 + 篓内揉皱废纸团，100% 复刻 frame_013！）
    const wireDark = new THREE.MeshStandardMaterial({ color: 0x454c54, roughness: 0.58, metalness: 0.55 });
    const basket = new THREE.Mesh(
        new THREE.CylinderGeometry(0.155, 0.122, 0.42, 16, 1, true),
        new THREE.MeshStandardMaterial({
            map: createWireMeshTexture(),
            alphaTest: 0.38,
            roughness: 0.60,
            metalness: 0.52,
            side: THREE.DoubleSide,
        })
    );
    basket.position.set(0.68, 0.29, -1.32);
    basket.castShadow = true;
    const bTopRing = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.009, 6, 16), wireDark);
    bTopRing.rotation.x = Math.PI / 2;
    bTopRing.position.set(0.68, 0.50, -1.32);
    const bBotDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.122, 0.122, 0.016, 14), wireDark);
    bBotDisc.position.set(0.68, 0.088, -1.32);
    const paperMat = new THREE.MeshStandardMaterial({ color: 0xbcb6a6, roughness: 0.94 });
    const scrap1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.048, 0), paperMat);
    scrap1.position.set(0.66, 0.14, -1.30);
    const scrap2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.040, 0), paperMat);
    scrap2.position.set(0.71, 0.13, -1.35);
    g.add(basket, bTopRing, bBotDisc, scrap1, scrap2);

    // 亭顶工业 V 型反光灯罩 + HDR 微暖荧光灯管（驱动真实光学 Bloom + 定时电压轻闪！）
    const hoodMat = new THREE.MeshStandardMaterial({ color: 0x5c6460, roughness: 0.62, metalness: 0.42 });
    const fixtureHood = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.048, 1.56), hoodMat);
    fixtureHood.position.set(0.18, 2.28, 0);
    const fluoTubeMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(2.45, 2.30, 1.90),
        toneMapped: false,
    });
    const fluoTube = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.46, 10), fluoTubeMat);
    fluoTube.rotation.x = Math.PI / 2;
    fluoTube.position.set(0.18, 2.23, 0);
    fluoTube.userData.noOutline = true;
    fluoTube.userData.noMerge = true;

    const shelterLight = new THREE.PointLight(0xffefc8, 5.1, 8.2, 1.85);
    shelterLight.position.set(0.46, 2.143, 0.074);
    g.add(fixtureHood, fluoTube, shelterLight);

    g.userData.fasciaTex = fasciaTex;
    g.userData.shelterLight = shelterLight;
    g.userData.fluoTubeMat = fluoTubeMat;
    g.userData.updateFascia = (title) => {
        drawBusShelterFasciaCanvas(fasciaTex.image, title);
        fasciaTex.needsUpdate = true;
    };
    g.userData.assetMeta = { id: 'showa_bus_shelter', category: 'architecture', size: [2.0, 2.55, 3.45] };
    return g;
}

/** 3b. 独立精工日式巴士站牌资产（厚实混凝土底座 + 双面 3D 搪瓷圆牌「バス のりば」+ 横向「旧道入口」副牌 + 时刻表盒，复刻 frame_013/014！） */
export function createBusStopSignAsset() {
    const g = new THREE.Group();
    g.name = 'asset_bus_stop_sign';

    const concMat = new THREE.MeshStandardMaterial({ color: 0x686c72, roughness: 0.90 });
    const rustSteel = new THREE.MeshStandardMaterial({ color: 0x3b4440, roughness: 0.62, metalness: 0.48 });

    // 阶梯混凝土底座块 + 铁杆（精确止于圆盘下沿 y=1.93，绝不竖穿遮挡字面！）
    const baseLow = new THREE.Mesh(pressedBox(0.36, 0.10, 0.36, 0.019), concMat);
    baseLow.position.y = 0.05;
    baseLow.castShadow = true;
    baseLow.receiveShadow = true;
    const baseTop = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 0.08, 12), concMat);
    baseTop.position.y = 0.14;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.030, 1.80, 10), rustSteel);
    stem.position.y = 1.04;
    stem.castShadow = true;
    const neckClamp = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.06, 10), rustSteel);
    neckClamp.position.y = 1.93;
    g.add(baseLow, baseTop, stem, neckClamp, buildContactShadow(0.48, 0.48, 0.48));

    // 有厚度的双面 3D 搪瓷圆盘 + 暗绿钢外箍（稳坐于杆顶 y=2.18，两面字迹 100% 完整无遮！）
    const stopSignTex = createBusStopSignTexture('旧道入口', '#234f36');
    const discRim = new THREE.Mesh(new THREE.CylinderGeometry(0.255, 0.255, 0.028, 40), rustSteel);
    discRim.rotation.z = Math.PI / 2;
    discRim.position.set(0, 2.18, 0);
    discRim.castShadow = true;
    const faceMat = new THREE.MeshStandardMaterial({
        map: stopSignTex,
        emissiveMap: stopSignTex,
        emissive: new THREE.Color(0xfff0d6),
        emissiveIntensity: 0.22,
        transparent: true,
        roughness: 0.38,
        metalness: 0.12,
    });
    const faceF = new THREE.Mesh(new THREE.CircleGeometry(0.248, 40), faceMat);
    faceF.rotation.y = Math.PI / 2;
    faceF.position.set(0.016, 2.18, 0);
    faceF.userData.noOutline = true;
    const faceB = new THREE.Mesh(new THREE.CircleGeometry(0.248, 40), faceMat);
    faceB.rotation.y = -Math.PI / 2;
    faceB.position.set(-0.016, 2.18, 0);
    faceB.userData.noOutline = true;

    // 圆盘正下方横向做旧站名副牌（偏置装于杆身前侧 x=+0.038 配金属抱箍，彻底不穿模遮字！复刻 frame_014！）
    const subTex = createBusStopSubPlateTexture('旧道入口');
    const subFaceMat = new THREE.MeshStandardMaterial({
        map: subTex,
        emissiveMap: subTex,
        emissive: new THREE.Color(0xffe8c6),
        emissiveIntensity: 0.16,
        roughness: 0.56,
    });
    const subPlate = new THREE.Mesh(
        new THREE.BoxGeometry(0.022, 0.145, 0.44),
        [subFaceMat, rustSteel]
    );
    // A metal shell with a single printed material on both broad faces.
    // BoxGeometry's six default groups used to submit the rim four times.
    subPlate.geometry.clearGroups();
    subPlate.geometry.addGroup(0, 12, 0);
    subPlate.geometry.addGroup(12, 24, 1);
    subPlate.position.set(0.038, 1.78, 0);
    subPlate.castShadow = true;
    const subClamp = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.04, 10), rustSteel);
    subClamp.position.set(0, 1.78, 0);

    // 柱身中部金属时刻表框（前偏 x=+0.052 + 真实印刷时刻表贴图，彻底告别空白米色牌！）
    const ttMat = new THREE.MeshStandardMaterial({
        map: createBusTimetableTexture(),
        emissiveMap: createBusTimetableTexture(),
        emissive: new THREE.Color(0xffe6ba),
        emissiveIntensity: 0.16,
        roughness: 0.34,
    });
    const scheduleCase = new THREE.Mesh(
        pressedBox(0.058, 0.40, 0.28, 0.009),
        [ttMat, rustSteel]
    );
    const idx = scheduleCase.geometry.groups[0].count;
    scheduleCase.geometry.clearGroups();
    scheduleCase.geometry.addGroup(0, idx, 0);
    scheduleCase.geometry.addGroup(idx, scheduleCase.geometry.index.count - idx, 1);
    scheduleCase.position.set(0.052, 1.24, 0);
    scheduleCase.castShadow = true;
    const schedClamp = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.04, 10), rustSteel);
    schedClamp.position.set(0, 1.24, 0);

    g.add(discRim, faceF, faceB, subPlate, subClamp, scheduleCase, schedClamp);
    g.userData.noMerge = true;
    g.userData.updateStation = (title, accentHex) => {
        drawBusStopSignCanvas(stopSignTex.image, title, accentHex);
        stopSignTex.needsUpdate = true;
        drawBusStopSubPlateCanvas(subTex.image, title);
        subTex.needsUpdate = true;
    };
    g.userData.assetMeta = { id: 'bus_stop_sign', category: 'street_prop' };
    return g;
}

/** 4. 昭和木造「山田商店」二层老宅 + 瓦楞铁皮 1F 雨棚 + 一层木偏屋（白格高窗 + 1F 暖窗 + 枯枝秋树 + 复古自行车！） */
export function createMountainShopHouseAsset() {
    const house = new THREE.Group();
    house.name = 'asset_mountain_shop_house';
    const woodTex = createWoodPlankTextures({ base: '#46362a', battens: true, repeat: [2, 2], seed: 616 });
    const clapMat = new THREE.MeshStandardMaterial({ map: woodTex.map, bumpMap: woodTex.bumpMap, bumpScale: 0.036, roughness: 0.88 });
    const stuccoTex = createJapaneseStuccoTextures({ base: '#9e9788', seed: 619 });
    const plasterMat = new THREE.MeshStandardMaterial({ map: stuccoTex.map, bumpMap: stuccoTex.bumpMap, bumpScale: 0.018, roughness: 0.90 });
    const kawara = createKawaraRoofTextures({ base: '#33414d', repeat: [1, 1], seed: 617 });
    const roofMat = new THREE.MeshStandardMaterial({
        map: kawara.map,
        bumpMap: kawara.bumpMap,
        bumpScale: 0.014,
        roughness: 0.35,
        metalness: 0.16,
        envMapIntensity: 1.58,
    });
    const ridgeTileMat = new THREE.MeshStandardMaterial({
        color: 0x262c36,
        roughness: 0.42,
        metalness: 0.26,
        envMapIntensity: 1.5,
    });
    const trimDark = new THREE.MeshStandardMaterial({ color: 0x2a221b, roughness: 0.86 });
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0x454b52, roughness: 0.52, metalness: 0.48 });

    // 主屋主体 (3.50m × 4.95m × 3.80m) + 上下分色漆喰中腰带（复刻 frame_013/014 山田商店招牌后的米灰墙带！）
    const body = new THREE.Mesh(pressedBox(3.50, 4.95, 3.80, 0.017), clapMat);
    body.position.y = 2.475;
    body.castShadow = true;
    body.receiveShadow = true;
    house.add(body);

    const plasterBand = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.02, 3.74), plasterMat);
    plasterBand.position.set(1.76, 2.86, 0);
    plasterBand.receiveShadow = true;
    house.add(plasterBand);

    // 1F 门店推拉木格门 + 暖帘 + 精准限宽 3D 瓦楞生锈铁皮雨棚（仅覆于山田商店门面与贩卖机上方，严密止于候车亭前零穿模！复刻 frame_013！）
    const shopDoor = buildRecessedWindow({
        width: 1.56,
        height: 1.85,
        frameColor: 0x38281c,
        sashColor: 0x56402d,
        mullionH: true,
        lit: true,
        litColor: 0xffc672,
        litIntensity: 0.55,
    });
    shopDoor.rotation.y = Math.PI / 2;
    shopDoor.position.set(1.76, 1.02, 0.78);
    house.add(shopDoor);

    const rustyTinTex = createCorrugatedGalvanizedTextures({ base: '#5f493c', rust: 0.68, repeat: [1, 1.4], seed: 625 });
    const awning1F = new THREE.Mesh(
        createCorrugatedRoofSheetGeometry(0.98, 1.72, 11, 0.015, 0.012),
        new THREE.MeshStandardMaterial({
            map: rustyTinTex.map,
            roughnessMap: rustyTinTex.roughnessMap,
            bumpMap: rustyTinTex.bumpMap,
            bumpScale: 0.016,
            roughness: 0.72,
            metalness: 0.54,
        })
    );
    awning1F.position.set(2.22, 2.34, 1.10);
    awning1F.rotation.z = -0.22;
    awning1F.castShadow = true;
    awning1F.receiveShadow = true;
    awning1F.userData.noOutline = true;
    // 雨棚下方木梁与斜撑托架（真建筑支撑结构，绝不凭空悬挑！）
    const awningBeam = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 1.72), trimDark);
    awningBeam.position.set(2.60, 2.18, 1.10);
    for (const sz of [0.34, 1.10, 1.86]) {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.055, 0.055), trimDark);
        strut.position.set(2.04, 2.04, sz);
        strut.rotation.z = 0.56;
        house.add(strut);
    }
    house.add(awning1F, awningBeam);

    const norenMat = new THREE.MeshStandardMaterial({ color: 0x6e2722, roughness: 0.92 });
    for (let k = 0; k < 3; k++) {
        const cloth = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.42, 0.34), norenMat);
        cloth.position.set(2.14, 1.98, 0.42 + k * 0.38);
        house.add(cloth);
    }

    // 2F 琥珀暖光障子窗（HDR 自发光面板 + 深木格子 + 暖光外溢照亮「山田商店」木匾与雨棚！）
    const warmWin = buildRecessedWindow({
        width: 1.38,
        height: 1.02,
        frameColor: 0x35271c,
        sashColor: 0x483526,
        mullionH: true,
        lit: true,
        litColor: 0xffd278,
        litIntensity: 2.8,
    });
    warmWin.rotation.y = Math.PI / 2;
    warmWin.position.set(1.77, 3.84, 0.78);
    // HDR 暖心内片驱动光学 Bloom（不遮挡外层窗格）
    const hdrWinCore = new THREE.Mesh(
        new THREE.PlaneGeometry(1.22, 0.86),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(1.68, 0.86, 0.32), toneMapped: false })
    );
    hdrWinCore.rotation.y = Math.PI / 2;
    hdrWinCore.position.set(1.759, 3.84, 0.78);
    hdrWinCore.userData.noOutline = true;
    const winSpillLight = new THREE.PointLight(0xffb85c, 5.2, 7.2, 1.95);
    winSpillLight.position.set(2.35, 3.68, 0.78);

    // 褪色带木框「山田商店」招牌（正对镜头，位于 2F 暖窗正下方！）
    const storeSign = new THREE.Mesh(
        new THREE.BoxGeometry(0.085, 0.58, 1.62),
        [
            new THREE.MeshStandardMaterial({ map: createShowaStoreSignTexture('山田商店'), roughness: 0.76 }),
            trimDark, trimDark, trimDark, trimDark, trimDark,
        ]
    );
    storeSign.position.set(1.81, 2.92, 0.80);
    storeSign.castShadow = true;

    // 左侧面（+Z 朝祠堂面）2F 小窗与角部落水管（复刻 frame_013/016！）
    const darkWin = buildRecessedWindow({ width: 0.72, height: 0.62, frameColor: 0x3b3530, lit: false });
    darkWin.position.set(0.25, 3.55, 1.91);
    const downspout = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 4.95, 8), pipeMat);
    downspout.position.set(1.80, 2.48, -1.82);
    house.add(warmWin, hdrWinCore, winSpillLight, storeSign, darkWin, downspout);

    // ★ 主屋精雕日式切妻和瓦屋顶：全封闭木质三角山墙（妻壁，彻底消灭屋顶镂空露顶盖！）+ 真 3D 22 垅叠压陶瓦坡面 + 破风板 + 檐下垂木 + 叠层大栋/鬼瓦 + 雨樋！
    const roofTheta = 0.58; // ~33.2° 传统日式 5.5 寸急勾配瓦顶
    const ridgeBaseY = 4.92 + 1.75 * Math.tan(roofTheta); // 6.067m
    const gableShape = new THREE.Shape();
    gableShape.moveTo(-1.75, 4.90);
    gableShape.lineTo(0, ridgeBaseY + 0.03);
    gableShape.lineTo(1.75, 4.90);
    gableShape.closePath();
    const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 3.80, bevelEnabled: false });
    gableGeo.translate(0, 0, -1.90);
    gableGeo.computeVertexNormals();
    const gableWall = new THREE.Mesh(gableGeo, clapMat);
    gableWall.castShadow = true;
    gableWall.receiveShadow = true;
    house.add(gableWall);

    // 前后山墙阁楼木百叶透气窗（妻換気口）
    for (const sz of [-1.915, 1.915]) {
        const ventFrame = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.24, 0.04), trimDark);
        ventFrame.position.set(0, 5.44, sz);
        house.add(ventFrame);
    }

    // 2 片真 3D 雕塑日式陶土和瓦坡面（+X 与 -X 对称，均由屋脊向下叠压！）
    const mainSlopeLen = 2.74;
    const mainRoofLenZ = 4.56;
    const mainKawaraGeo = createKawaraTileSlopeGeometry(mainSlopeLen, mainRoofLenZ, 22, 10, 0.024, 0.015, 0.072);
    const halfSpanX = (mainSlopeLen * 0.5) * Math.cos(roofTheta);
    const halfDropY = (mainSlopeLen * 0.5) * Math.sin(roofTheta);
    for (const s of [-1, 1]) {
        const rf = new THREE.Mesh(mainKawaraGeo, roofMat);
        rf.position.set(s * halfSpanX, (ridgeBaseY + 0.06) - halfDropY, 0);
        if (s > 0) {
            rf.rotation.z = -roofTheta;
        } else {
            rf.rotation.y = Math.PI;
            rf.rotation.z = -roofTheta;
        }
        rf.castShadow = true;
        rf.receiveShadow = true;
        rf.userData.noOutline = true;
        house.add(rf);

        // 山墙前后木质厚破风板（破風板）
        for (const sz of [-mainRoofLenZ * 0.5 - 0.01, mainRoofLenZ * 0.5 + 0.01]) {
            const barge = new THREE.Mesh(new THREE.BoxGeometry(mainSlopeLen + 0.06, 0.14, 0.052), trimDark);
            barge.position.set(s * halfSpanX, (ridgeBaseY + 0.01) - halfDropY, sz);
            barge.rotation.z = -s * roofTheta;
            barge.castShadow = true;
            house.add(barge);
        }

        // 屋檐底部金属半圆落水槽（雨樋）+ 檐口木垂木头（垂木）
        const eaveX = s * (mainSlopeLen * Math.cos(roofTheta));
        const eaveY = (ridgeBaseY + 0.04) - mainSlopeLen * Math.sin(roofTheta);
        const gutter = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.065, mainRoofLenZ + 0.04), pipeMat);
        gutter.position.set(eaveX + s * 0.03, eaveY - 0.03, 0);
        house.add(gutter);
        for (let rz = -1.95; rz <= 1.96; rz += 0.44) {
            const rafterTail = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.065, 0.052), trimDark);
            rafterTail.position.set(s * 1.98, eaveY + 0.16, rz);
            rafterTail.rotation.z = -s * roofTheta;
            house.add(rafterTail);
        }
    }

    // 叠层日式大栋脊瓦（熨斗瓦 + 冠瓦）+ 雕塑感两端鬼瓦（鬼瓦）
    const rBase = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, mainRoofLenZ + 0.06), ridgeTileMat);
    rBase.position.y = ridgeBaseY + 0.11;
    const rTop = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.12, mainRoofLenZ + 0.10), ridgeTileMat);
    rTop.position.y = ridgeBaseY + 0.22;
    rTop.castShadow = true;
    house.add(rBase, rTop);
    for (const sz of [-mainRoofLenZ * 0.5 - 0.02, mainRoofLenZ * 0.5 + 0.02]) {
        const onigawara = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.34, 0.12), ridgeTileMat);
        onigawara.position.set(0, ridgeBaseY + 0.25, sz);
        onigawara.castShadow = true;
        house.add(onigawara);
    }

    const antMat = new THREE.MeshStandardMaterial({ color: 0x707782, metalness: 0.72, roughness: 0.4 });
    const antMast = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 1.38, 6), antMat);
    antMast.position.set(0, ridgeBaseY + 0.92, -0.8);
    const antBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.22, 6), antMat);
    antBoom.rotation.z = Math.PI / 2;
    antBoom.position.set(0, ridgeBaseY + 1.44, -0.8);
    house.add(antMast, antBoom);
    for (let i = -2; i <= 2; i++) {
        const elem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.72 - Math.abs(i) * 0.09, 5), antMat);
        elem.rotation.x = Math.PI / 2;
        elem.position.set(i * 0.22, ridgeBaseY + 1.44, -0.8);
        house.add(elem);
    }

    // 2F 背面空调室外机（抬高至偏屋屋脊之上留出净空，复刻 frame_015 背面构图！）
    const ac = buildACUnit({ wallMount: true, color: 0x9aa0a6 });
    ac.rotation.y = Math.PI;
    ac.position.set(0.65, 4.30, -2.06);
    house.add(ac);

    // ★ 相连一层木造偏屋（3D 竖向实木压条押縁 + 全封闭 3 坡日式寄栋真 3D 陶瓦屋顶 + 斜脊大栋/下り棟 + 1F 后窗小庇，彻底告别悬浮平板与空缝！复刻 frame_015！）
    const annexWoodTex = createWoodPlankTextures({ base: '#3d3127', battens: true, repeat: [2.2, 1.8], seed: 622 });
    const annexMat = new THREE.MeshStandardMaterial({ map: annexWoodTex.map, bumpMap: annexWoodTex.bumpMap, bumpScale: 0.042, roughness: 0.88 });
    const annex = new THREE.Mesh(pressedBox(2.74, 3.06, 3.20, 0.015), annexMat);
    annex.position.set(0.38, 1.53, -3.48);
    annex.castShadow = true;
    annex.receiveShadow = true;
    // 迎街面 3D 真实木竖压条（押縁，在路灯掠射下刻出真实立体木槽阴影！复刻 frame_013 右上！）
    const battenMat = new THREE.MeshStandardMaterial({ color: 0x2d241c, roughness: 0.90 });
    for (let bz = -4.95; bz <= -2.02; bz += 0.42) {
        const batten = new THREE.Mesh(new THREE.BoxGeometry(0.032, 3.02, 0.036), battenMat);
        batten.position.set(1.76, 1.53, bz);
        batten.castShadow = true;
        house.add(batten);
    }
    // 3 坡实体寄栋真 3D 陶瓦屋顶（严密坐于墙顶 y=3.04，与 2F 主屋背墙 z=-1.88 无缝咬合，零空缝！）
    const annexW = 3.46;
    const annexD = 3.58;
    const annexPeakH = 0.88;
    const annexRidgeLen = 2.16;
    const annexRoofGeo = createHippedKawaraRoofGeometry(annexW, annexD, annexPeakH, annexRidgeLen);
    const annexRoof = new THREE.Mesh(annexRoofGeo, roofMat);
    annexRoof.position.set(0.38, 3.06, -1.88);
    annexRoof.castShadow = true;
    annexRoof.receiveShadow = true;
    annexRoof.userData.noOutline = true;

    // 偏屋正脊大栋 + 2 条 45° 斜脊下り棟 + 鬼瓦 + 三边木檐板与落水槽
    const annexRidge = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, annexRidgeLen + 0.14), ridgeTileMat);
    annexRidge.position.set(0.38, 3.06 + annexPeakH + 0.04, -1.88 - annexRidgeLen * 0.5);
    annexRidge.castShadow = true;
    const annexHipTip = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.20, 0.14), ridgeTileMat);
    annexHipTip.position.set(0.38, 3.06 + annexPeakH + 0.08, -1.88 - annexRidgeLen);
    house.add(annex, annexRoof, annexRidge, annexHipTip);

    // 两条斜脊（下り棟）从脊端精准斜连至后檐左右角
    const hipTop = new THREE.Vector3(0.38, 3.06 + annexPeakH + 0.03, -1.88 - annexRidgeLen);
    for (const sx of [-1, 1]) {
        const hipEnd = new THREE.Vector3(0.38 + sx * (annexW * 0.5), 3.06 + 0.02, -1.88 - annexD);
        const dir = new THREE.Vector3().subVectors(hipEnd, hipTop);
        const len = dir.length();
        const hipBar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, len), ridgeTileMat);
        hipBar.position.copy(hipTop).addScaledVector(dir, 0.5);
        hipBar.lookAt(hipEnd);
        hipBar.castShadow = true;
        house.add(hipBar);
    }
    // 偏屋三边深木檐板（鼻隠し）与金属雨槽
    const annexFasciaRear = new THREE.Mesh(new THREE.BoxGeometry(annexW + 0.04, 0.12, 0.05), trimDark);
    annexFasciaRear.position.set(0.38, 3.02, -1.88 - annexD - 0.01);
    const annexGutterFront = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.06, annexD + 0.04), pipeMat);
    annexGutterFront.position.set(0.38 + annexW * 0.5 + 0.03, 2.98, -1.88 - annexD * 0.5);
    const annexGutterRear = new THREE.Mesh(new THREE.BoxGeometry(annexW + 0.06, 0.06, 0.07), pipeMat);
    annexGutterRear.position.set(0.38, 2.98, -1.88 - annexD - 0.04);
    house.add(annexFasciaRear, annexGutterFront, annexGutterRear);

    // 后院 1F 暖窗上方传统木托小庇雨檐（复刻 frame_015 窗檐层次！）
    const backWinEave = new THREE.Mesh(
        createCorrugatedRoofSheetGeometry(0.54, 1.56, 10, 0.011, 0.010),
        ridgeTileMat
    );
    backWinEave.rotation.set(0, Math.PI / 2, -0.24);
    backWinEave.position.set(0.35, 2.02, -5.32);
    backWinEave.castShadow = true;
    backWinEave.userData.noOutline = true;
    for (const bx of [-0.26, 0.96]) {
        const brk = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.42), trimDark);
        brk.position.set(bx, 1.90, -5.24);
        brk.rotation.x = -0.42;
        house.add(brk);
    }
    house.add(backWinEave);

    // 偏屋迎街面白框多格高窗（从 frame_013/014 公车亭瓦楞铁皮上方清晰露出！）
    const transomWin = buildRecessedWindow({
        width: 0.96,
        height: 0.52,
        frameColor: 0xd8d5cc,
        sashColor: 0xe6e4dc,
        mullionH: true,
        lit: false,
    });
    transomWin.rotation.y = Math.PI / 2;
    transomWin.position.set(1.76, 2.66, -2.76);
    house.add(transomWin);

    // 偏屋后侧（-Z 面）1F 温暖发光障子窗（100% 复刻 frame_015 右下夜景焦点！）
    const backWarmWin = buildRecessedWindow({
        width: 1.24,
        height: 1.06,
        frameColor: 0x35261c,
        sashColor: 0x4a3828,
        mullionH: true,
        lit: true,
        litColor: 0xffd682,
        litIntensity: 2.8,
    });
    backWarmWin.rotation.y = Math.PI;
    backWarmWin.position.set(0.35, 1.34, -5.09);
    const backHdrCore = new THREE.Mesh(
        new THREE.PlaneGeometry(1.08, 0.90),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(1.88, 0.97, 0.42), toneMapped: false })
    );
    backHdrCore.rotation.y = Math.PI;
    backHdrCore.position.set(0.35, 1.34, -5.085);
    backHdrCore.userData.noOutline = true;
    const backGlow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: createSoftGlowTexture('rgba(255,212,132,0.58)', 'rgba(255,172,88,0)'),
        transparent: true,
        opacity: 0.46,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
    }));
    backGlow.position.set(0.35, 1.34, -5.22);
    backGlow.scale.set(2.2, 1.8, 1);
    house.add(backWarmWin, backHdrCore, backGlow);

    // 后院低矮空心砖围墙 + 多级分叉纤细枯枝秋树（剪影优雅覆于 1F 暖窗前！复刻 frame_015！）
    const blockWall = new THREE.Mesh(
        pressedBox(2.65, 0.72, 0.14, 0.011),
        new THREE.MeshStandardMaterial({ color: 0x5c6066, roughness: 0.92 })
    );
    blockWall.position.set(0.45, 0.36, -5.68);
    blockWall.castShadow = true;
    blockWall.receiveShadow = true;
    house.add(blockWall);

    const barkMat = new THREE.MeshStandardMaterial({ color: 0x261e18, roughness: 0.94 });
    const bareTree = new THREE.Group();
    bareTree.position.set(0.06, 0, -5.38);
    const trunkPts = [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.04, 0.65, -0.02),
        new THREE.Vector3(-0.02, 1.25, 0.02),
        new THREE.Vector3(0.02, 1.78, 0),
    ];
    const bTrunk = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(trunkPts), 10, 0.046, 7, false), barkMat);
    bTrunk.castShadow = true;
    bareTree.add(bTrunk);
    const addTwig = (pts, rad) => {
        const bm = new THREE.Mesh(
            new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]))), 8, rad, 5, false),
            barkMat
        );
        bm.userData.noOutline = true;
        bareTree.add(bm);
    };
    const primaryBranches = [
        [[0.01, 1.08, 0.01], [0.36, 1.56, 0.12], [0.78, 2.08, 0.18]],
        [[-0.01, 1.20, 0.01], [-0.42, 1.66, -0.10], [-0.82, 2.18, -0.18]],
        [[0.02, 1.44, 0.0], [0.22, 1.98, -0.26], [0.42, 2.52, -0.38]],
        [[-0.01, 1.48, 0.01], [-0.26, 2.04, 0.24], [-0.46, 2.56, 0.36]],
        [[0.02, 1.72, 0.0], [0.06, 2.26, 0.05], [-0.08, 2.74, -0.06]],
    ];
    for (const pb of primaryBranches) {
        addTwig(pb, 0.017);
        const mid = pb[1];
        const tip = pb[2];
        // 每根一级枝再分出 2 根纤细二级小枝（真实冬树剪影！）
        addTwig([mid, [mid[0] * 1.35 + 0.18, mid[1] + 0.42, mid[2] - 0.14], [tip[0] + 0.24, tip[1] + 0.36, tip[2] - 0.22]], 0.0085);
        addTwig([mid, [mid[0] * 1.15 - 0.16, mid[1] + 0.46, mid[2] + 0.16], [tip[0] - 0.18, tip[1] + 0.32, tip[2] + 0.24]], 0.0075);
    }
    house.add(bareTree);

    // 停放在后院墙边的复古昭和自行车（双轮 + 三角车架 + 车把 + 后货架）
    const bike = new THREE.Group();
    bike.position.set(1.12, 0, -5.38);
    bike.rotation.y = 0.22;
    const bikeFrameMat = new THREE.MeshStandardMaterial({ color: 0x3b5848, roughness: 0.42, metalness: 0.56 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.85 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xadb4bc, roughness: 0.28, metalness: 0.78 });
    for (const wx of [-0.38, 0.38]) {
        const tire = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.022, 6, 28), tireMat);
        tire.position.set(wx, 0.25, 0);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.010, 5, 28), chromeMat);
        rim.position.set(wx, 0.25, 0);
        rim.userData.noOutline = true;
        bike.add(tire, rim);
    }
    const downTube = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.534, 8), bikeFrameMat);
    downTube.position.set(0.099, 0.43, 0);
    downTube.rotation.z = -0.753;
    const seatPost = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.50, 6), bikeFrameMat);
    seatPost.position.set(-0.14, 0.48, 0);
    seatPost.rotation.z = 0.22;
    const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.56, 6), bikeFrameMat);
    fork.position.set(0.32, 0.50, 0);
    fork.rotation.z = 0.24;
    const handleBar = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.38, 6), chromeMat);
    handleBar.rotation.x = Math.PI / 2;
    handleBar.position.set(0.26, 0.76, 0);
    const saddle = new THREE.Mesh(pressedBox(0.16, 0.045, 0.11, 0.021), tireMat);
    saddle.position.set(-0.20, 0.73, 0);
    bike.add(downTube, seatPost, fork, handleBar, saddle);
    house.add(bike);

    house.userData.winSpillLight = winSpillLight;
    house.userData.assetMeta = { id: 'mountain_shop_house', category: 'architecture' };
    return house;
}

/** 5. 路边暗红弯檐立边金属顶山神小祠堂（お地蔵堂 + 格子木门 + 赛钱箱 + HDR 摇曳石灯笼 + 野芒草，复刻 frame_016！） */
export function createRoadsideShrineAsset() {
    const g = new THREE.Group();
    g.name = 'asset_roadside_shrine';
    const woodTex = createWoodPlankTextures({ base: '#34251d', battens: true, repeat: [1.5, 1.2], seed: 660 });
    const darkWood = new THREE.MeshStandardMaterial({ map: woodTex.map, bumpMap: woodTex.bumpMap, bumpScale: 0.028, roughness: 0.90 });
    const roofRedTex = createCorrugatedGalvanizedTextures({ base: '#642018', rust: 0.44, repeat: [2, 1], seed: 664 });
    const roofRed = new THREE.MeshStandardMaterial({
        map: roofRedTex.map,
        roughnessMap: roofRedTex.roughnessMap,
        roughness: 0.50,
        metalness: 0.44,
        envMapIntensity: 1.5,
    });
    const bargeDarkMat = new THREE.MeshStandardMaterial({ color: 0x3b1a14, roughness: 0.72, metalness: 0.24 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x5c6066, roughness: 0.92 });

    // 石砌台基 + 暗木祠堂本体 + 正面木格推门（隐约透出极微暖香火光！）
    const plinth = new THREE.Mesh(pressedBox(1.82, 0.16, 1.66, 0.021), stoneMat);
    plinth.position.y = 0.08;
    plinth.receiveShadow = true;
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.62, 1.38, 1.46), darkWood);
    body.position.y = 0.85;
    body.castShadow = true;
    body.receiveShadow = true;
    // 格子木门与内部微弱烛火
    const innerGlow = new THREE.Mesh(
        new THREE.PlaneGeometry(0.68, 0.88),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 0.78, 0.32), toneMapped: false })
    );
    innerGlow.position.set(0, 0.80, 0.735);
    innerGlow.userData.noOutline = true;
    for (let k = -2; k <= 2; k++) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.92, 0.04), darkWood);
        bar.position.set(k * 0.14, 0.80, 0.75);
        g.add(bar);
    }
    const altar = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.36, 0.30), darkWood);
    altar.position.set(0, 0.34, 0.90);
    altar.castShadow = true;
    g.add(plinth, body, innerGlow, altar, buildContactShadow(2.35, 2.25, 0.66));

    // 全封闭深木三角山墙（妻壁，彻底堵死祠堂屋顶下方黑洞！）
    const shrineGableShape = new THREE.Shape();
    shrineGableShape.moveTo(-0.82, 1.44);
    shrineGableShape.quadraticCurveTo(-0.42, 1.62, 0, 2.30);
    shrineGableShape.quadraticCurveTo(0.42, 1.62, 0.82, 1.44);
    shrineGableShape.closePath();
    const shrineGableGeo = new THREE.ExtrudeGeometry(shrineGableShape, { depth: 1.46, bevelEnabled: false });
    shrineGableGeo.translate(0, 0, -0.73);
    shrineGableGeo.computeVertexNormals();
    const shrineGable = new THREE.Mesh(shrineGableGeo, darkWood);
    shrineGable.castShadow = true;
    shrineGable.receiveShadow = true;
    g.add(shrineGable);

    // 真实凹弧弯檐日式切妻金属屋顶（平滑二次曲线 + 同曲率零穿模立边咬口肋条 + 前后破风板！复刻 frame_016！）
    const roofShape = new THREE.Shape();
    roofShape.moveTo(-1.26, 1.42);
    roofShape.quadraticCurveTo(-0.52, 1.66, 0, 2.42);
    roofShape.quadraticCurveTo(0.52, 1.66, 1.26, 1.42);
    roofShape.lineTo(1.22, 1.32);
    roofShape.quadraticCurveTo(0.46, 1.54, 0, 2.26);
    roofShape.quadraticCurveTo(-0.46, 1.54, -1.22, 1.32);
    roofShape.closePath();
    const curvedRoofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: 2.08, bevelEnabled: false, curveSegments: 16 });
    curvedRoofGeo.translate(0, 0, -1.04);
    curvedRoofGeo.computeVertexNormals();
    const curvedRoof = new THREE.Mesh(curvedRoofGeo, roofRed);
    curvedRoof.castShadow = true;
    curvedRoof.receiveShadow = true;

    // 沿完全相同的二次曲线挤出贴合立边咬口肋条（彻底消灭直棒穿出曲面的锯齿穿模！）
    const seamRibShape = new THREE.Shape();
    seamRibShape.moveTo(-1.25, 1.455);
    seamRibShape.quadraticCurveTo(-0.52, 1.695, 0, 2.455);
    seamRibShape.quadraticCurveTo(0.52, 1.695, 1.25, 1.455);
    seamRibShape.lineTo(1.24, 1.415);
    seamRibShape.quadraticCurveTo(0.52, 1.655, 0, 2.415);
    seamRibShape.quadraticCurveTo(-0.52, 1.655, -1.24, 1.415);
    seamRibShape.closePath();
    const seamRibGeo = new THREE.ExtrudeGeometry(seamRibShape, { depth: 0.024, bevelEnabled: false, curveSegments: 14 });
    seamRibGeo.translate(0, 0, -0.012);
    seamRibGeo.computeVertexNormals();

    // 屋脊大栋 + 两端翘角鬼饰 + 前后曲线破风板与悬鱼饰件
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.20, 2.18), roofRed);
    ridge.position.y = 2.48;
    ridge.castShadow = true;
    g.add(curvedRoof, ridge);
    for (const sz of [-1.07, 1.07]) {
        const finial = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.10), bargeDarkMat);
        finial.position.set(0, 2.54, sz);
        const bargeCurved = new THREE.Mesh(seamRibGeo, bargeDarkMat);
        bargeCurved.scale.set(1.01, 1.0, 2.2);
        bargeCurved.position.set(0, -0.02, sz * 0.985);
        const gegyo = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.04), bargeDarkMat);
        gegyo.position.set(0, 2.18, sz * 0.97);
        g.add(finial, bargeCurved, gegyo);
    }
    for (let rz = -0.84; rz <= 0.85; rz += 0.28) {
        const seam = new THREE.Mesh(seamRibGeo, roofRed);
        seam.position.set(0, 0, rz);
        seam.userData.noOutline = true;
        g.add(seam);
    }

    // 石灯笼（HDR 摇曳暖烛芯 + 柔和暖点光）
    const lantern = new THREE.Group();
    lantern.position.set(1.24, 0, 0.88);
    const lBase = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 0.56, 6), stoneMat);
    lBase.position.y = 0.28;
    lBase.castShadow = true;
    const lBox = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.22, 0.18),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 1.5, 0.55), toneMapped: false })
    );
    lBox.position.y = 0.66;
    lBox.userData.noOutline = true;
    const lCap = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.17, 6), stoneMat);
    lCap.position.y = 0.86;
    const lGlow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: createSoftGlowTexture('rgba(255,190,104,0.88)', 'rgba(255,136,56,0)'),
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
    }));
    lGlow.position.y = 0.68;
    lGlow.scale.set(1.25, 1.25, 1);
    lantern.add(lBase, lBox, lCap, lGlow);
    g.add(lantern);

    // The planter at the shrine entrance shares the scene vegetation draw.
    g.userData.lanternGlow = lGlow;
    g.userData.assetMeta = { id: 'roadside_shrine', category: 'architecture' };
    return g;
}

/** 6. 昭和复古绿框公用电话亭（HDR「公衆電話」发光顶楣 + 雾湿透明玻璃 + 3D 翠绿按键电话机与螺旋听筒线！） */
export function createGreenPhoneBoothAsset() {
    const g = new THREE.Group();
    g.name = 'asset_green_phone_booth';
    const steelTex = createWeatheredSteelTextures({ base: '#21473a', rust: 0.34, seed: 4418 });
    const frameMat = new THREE.MeshStandardMaterial({
        map: steelTex.map,
        roughnessMap: steelTex.roughnessMap,
        roughness: 0.56,
        metalness: 0.42,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
        map: createDirtyRainGlassTexture({ seed: 7080 }),
        color: 0xd8f4ec,
        transparent: true,
        opacity: 0.34,
        roughness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.65,
        side: THREE.DoubleSide,
        depthWrite: false,
    });

    // 底部防潮底座 + 写实昭和低矮微斜平顶雨帽（告别生硬尖金字塔，100% 复刻 frame_014 电话亭湿润平顶！）
    const base = new THREE.Mesh(pressedBox(0.98, 0.14, 0.98, 0.015), frameMat);
    base.position.y = 0.07;
    base.castShadow = true;
    base.receiveShadow = true;
    const roofRim = new THREE.Mesh(pressedBox(1.08, 0.065, 1.08, 0.012), frameMat);
    roofRim.position.y = 2.345;
    roofRim.castShadow = true;
    const roofCap = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.75, 0.068, 4), frameMat);
    roofCap.rotation.y = Math.PI / 4;
    roofCap.position.y = 2.41;
    roofCap.castShadow = true;
    const roofTopDeck = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.018, 0.88), frameMat);
    roofTopDeck.position.y = 2.446;
    g.add(base, roofRim, roofCap, roofTopDeck, buildContactShadow(1.26, 1.26, 0.58));

    // HDR 发光白底翠绿「公衆電話」四面顶楣灯箱（100% 复刻 frame_014 清晰字样！）
    const headerTex = createPhoneBoothHeaderTexture();
    const headerMat = new THREE.MeshStandardMaterial({
        map: headerTex,
        emissiveMap: headerTex,
        emissive: new THREE.Color(0xdcfef2),
        emissiveIntensity: 1.48,
        roughness: 0.24,
    });
    const headerSign = new THREE.Mesh(
        new THREE.BoxGeometry(1.02, 0.20, 1.02),
        [headerMat, frameMat]
    );
    headerSign.geometry.clearGroups();
    headerSign.geometry.addGroup(0, 12, 0);
    headerSign.geometry.addGroup(12, 12, 1);
    headerSign.geometry.addGroup(24, 12, 0);
    headerSign.position.y = 2.21;
    g.add(headerSign);

    // 四角深绿铝型材立柱 + 镂空四边中横压条/防踢裙板（亭内 100% 镂空通透，告别实心板横贯内部！）+ 靠边门拉手
    for (const sx of [-0.45, 0.45]) {
        for (const sz of [-0.45, 0.45]) {
            const p = new THREE.Mesh(new THREE.BoxGeometry(0.068, 2.02, 0.068), frameMat);
            p.position.set(sx, 1.12, sz);
            p.castShadow = true;
            g.add(p);
        }
    }
    const addPerimeterRails = (y, h, t) => {
        for (const sz of [-0.45, 0.45]) {
            const bar = new THREE.Mesh(new THREE.BoxGeometry(0.92, h, t), frameMat);
            bar.position.set(0, y, sz);
            g.add(bar);
        }
        for (const sx of [-0.45, 0.45]) {
            const bar = new THREE.Mesh(new THREE.BoxGeometry(t, h, 0.92), frameMat);
            bar.position.set(sx, y, 0);
            g.add(bar);
        }
    };
    addPerimeterRails(0.24, 0.24, 0.048);
    addPerimeterRails(0.96, 0.048, 0.048);

    const handleBar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.012, 0.012, 0.34, 8),
        new THREE.MeshStandardMaterial({ color: 0xc2c8ce, metalness: 0.78, roughness: 0.26 })
    );
    handleBar.position.set(0.49, 1.14, 0.36);
    g.add(handleBar);

    // 4 面独立竖向雨痕玻璃窗（告别实心 BoxGeometry 造成的底部假发光横板！）
    const paneGeo = new THREE.PlaneGeometry(0.84, 1.72);
    const paneTransforms = [
        [0.44, 1.24, 0, Math.PI / 2],
        [-0.44, 1.24, 0, -Math.PI / 2],
        [0, 1.24, 0.44, 0],
        [0, 1.24, -0.44, Math.PI],
    ];
    for (const [px, py, pz, ry] of paneTransforms) {
        const pane = new THREE.Mesh(paneGeo, glassMat);
        pane.position.set(px, py, pz);
        pane.rotation.y = ry;
        pane.userData.noOutline = true;
        g.add(pane);
    }

    // 亭内精工细节：背部安装立板 + 不锈钢书写台 + 台下电话簿架 + 昭和 NTT 翠绿按键公用电话机（实装落台零悬浮！）
    const shelfMat = new THREE.MeshStandardMaterial({ color: 0x9aa2aa, metalness: 0.62, roughness: 0.36 });
    const backMount = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.24, 0.56), frameMat);
    backMount.position.set(-0.40, 1.32, 0);
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.036, 0.56), shelfMat);
    shelf.position.set(-0.22, 1.00, 0);
    const bookTray = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.022, 0.46), shelfMat);
    bookTray.position.set(-0.26, 0.78, 0);
    const dirBook = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.055, 0.18),
        new THREE.MeshStandardMaterial({ color: 0xbda042, roughness: 0.84 })
    );
    dirBook.position.set(-0.25, 0.82, 0.10);
    const phoneGreen = new THREE.MeshStandardMaterial({ color: 0x16643a, roughness: 0.38, metalness: 0.22 });
    const phoneFaceMat = new THREE.MeshStandardMaterial({
        map: createPayphoneFrontTexture(),
        roughness: 0.36,
        metalness: 0.18,
    });
    const phoneBody = new THREE.Mesh(
        pressedBox(0.22, 0.36, 0.24, 0.019),
        [phoneFaceMat, phoneGreen, phoneGreen, phoneGreen, phoneGreen, phoneGreen]
    );
    // 稳坐于不锈钢书写台 y=1.018 之上，背部紧贴 backMount，彻底零悬浮！
    phoneBody.position.set(-0.27, 1.20, 0.02);
    const cradleHook = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.04), shelfMat);
    cradleHook.position.set(-0.25, 1.34, -0.11);
    const handsetMat = new THREE.MeshStandardMaterial({ color: 0x181a1e, roughness: 0.34 });
    const handset = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.19, 4, 8), handsetMat);
    handset.position.set(-0.23, 1.24, -0.14);
    handset.rotation.x = 0.12;
    const cordPts = [];
    for (let i = 0; i <= 14; i++) {
        const u = i / 14;
        cordPts.push(new THREE.Vector3(
            -0.23 + Math.sin(u * Math.PI * 5) * 0.012,
            1.13 - u * 0.12 + Math.sin(u * Math.PI) * -0.028,
            -0.14 + u * 0.10
        ));
    }
    const cord = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cordPts), 16, 0.006, 5, false), handsetMat);
    cord.userData.noOutline = true;

    // 亭内顶部 HDR 薄荷白荧光灯 + 溢出湿人行道的清冷绿白光晕（柔光 Sprite 取代独立 PointLight 降编译耗时！）
    const bulb = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.045, 0.14),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.75, 2.50), toneMapped: false })
    );
    bulb.position.y = 2.08;
    bulb.userData.noOutline = true;
    const boothGlow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: createSoftGlowTexture('rgba(186,248,228,0.68)', 'rgba(130,224,198,0)'),
        transparent: true,
        opacity: 0.56,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
    }));
    boothGlow.position.set(0, 1.65, 0);
    boothGlow.scale.set(1.55, 2.1, 1);

    g.add(backMount, shelf, bookTray, dirBook, phoneBody, cradleHook, handset, cord, bulb, boothGlow);
    g.userData.assetMeta = { id: 'green_phone_booth', category: 'street_prop' };
    return g;
}

/** 7. 独立橙色立杆道路凸面镜 + 镜下窄辅牌（复刻 frame_013/014 左侧路边反光镜！） */
export function createConvexMirrorPostAsset() {
    const g = new THREE.Group();
    g.name = 'asset_convex_mirror_post';
    const orangeMat = new THREE.MeshStandardMaterial({ color: 0xc95a22, roughness: 0.44, metalness: 0.22 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 2.48, 10), orangeMat);
    pole.position.y = 1.24;
    pole.castShadow = true;

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.30, 0.032, 8, 36), orangeMat);
    rim.position.set(0, 2.52, 0.06);
    const hood = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.32, 0.12, 20, 1, true, Math.PI * 0.05, Math.PI * 0.90),
        new THREE.MeshStandardMaterial({ color: 0xc95a22, roughness: 0.44, side: THREE.DoubleSide })
    );
    hood.rotation.z = Math.PI / 2;
    hood.rotation.y = Math.PI / 2;
    hood.position.set(0, 2.53, 0.08);
    const mirror = new THREE.Mesh(
        new THREE.SphereGeometry(0.58, 32, 9, 0, Math.PI * 2, 0, Math.PI * 0.167),
        new THREE.MeshStandardMaterial({ color: 0xbcd0e4, roughness: 0.04, metalness: 0.94, envMapIntensity: 2.2 })
    );
    mirror.rotation.x = Math.PI / 2;
    mirror.position.set(0, 2.52, -0.437);
    mirror.userData.noOutline = true;

    // 镜盘正下方经典白底小横牌（「注意」，复刻 frame_013/014！）
    const subSign = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.09, 0.018),
        new THREE.MeshStandardMaterial({ color: 0xd4d2ca, roughness: 0.62 })
    );
    subSign.position.set(0, 2.08, 0.05);

    g.add(pole, rim, hood, mirror, subSign, buildContactShadow(0.34, 0.34, 0.42));
    g.userData.assetMeta = { id: 'convex_mirror_post', category: 'street_prop' };
    return g;
}

/** 8. 雨夜旧站专属写实内凹橱窗热饮贩卖机（真正内凹白漆反光腔 + 4 种 Lathe 精雕 3D 瓶罐/空气层瓶颈/热饮橙盖 + 12 款高饱和日文标签 + 铬钢防倒护栏 + 高清投币操作台 + 无眩光防雾玻璃，复刻 frame_013！） */
export function createNightVendingMachineAsset() {
    const g = new THREE.Group();
    g.name = 'asset_vending_machine';
    const w = 1.02;
    const h = 1.84;
    const d = 0.62;

    // 褪色暗红做旧烤漆铁皮外壳
    const redSteel = createWeatheredSteelTextures({ base: '#8c2628', rust: 0.28, seed: 5510 });
    const bodyMat = new THREE.MeshStandardMaterial({
        map: redSteel.map,
        roughnessMap: redSteel.roughnessMap,
        roughness: 0.60,
        metalness: 0.22,
    });
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1d2127, roughness: 0.54, metalness: 0.46 });
    const cavityDarkMat = new THREE.MeshStandardMaterial({ color: 0x0a0c10, roughness: 0.88, metalness: 0.18 });
    const innerLinerMat = new THREE.MeshBasicMaterial({ color: 0xc2ceda });

    // 主机身：后半实心 + 下半机身 + 顶部红眉框，留出真正 0.14m 深的内凹立体橱窗！
    const rearShell = new THREE.Mesh(pressedBox(w, h, d - 0.14, 0.027), bodyMat);
    rearShell.position.set(0, h * 0.5, -0.07);
    rearShell.castShadow = true;
    rearShell.receiveShadow = true;

    const lowerFront = new THREE.Mesh(pressedBox(w, 0.80, 0.12, 0.015), bodyMat);
    lowerFront.position.set(0, 0.40, d * 0.5 - 0.08);
    lowerFront.castShadow = true;
    lowerFront.receiveShadow = true;

    // 下半正面做旧金属板 + 标志性蓝白「おいしい水・茶」横幅（克制亮度融入雨夜）
    const lowerPanelFace = new THREE.Mesh(
        new THREE.PlaneGeometry(w - 0.02, 0.78),
        new THREE.MeshStandardMaterial({
            map: createVendingLowerPanelTexture(),
            roughness: 0.56,
            metalness: 0.14,
        })
    );
    lowerPanelFace.position.set(0, 0.40, d * 0.5 - 0.018);

    const topHeader = new THREE.Mesh(pressedBox(w, 0.16, 0.14, 0.013), bodyMat);
    topHeader.position.set(0, h - 0.08, d * 0.5 - 0.07);
    topHeader.castShadow = true;
    // 左右橱窗立柱框 + 内凹白漆侧壁反光衬板 + 底部不锈钢托沿
    for (const sx of [-1, 1]) {
        const sideStile = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.88, 0.14), bodyMat);
        sideStile.position.set(sx * (w * 0.5 - 0.0275), 1.245, d * 0.5 - 0.07);
        const sideLiner = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.86, 0.134), innerLinerMat);
        sideLiner.position.set(sx * (w * 0.5 - 0.056), 1.248, d * 0.5 - 0.071);
        sideLiner.userData.noOutline = true;
        g.add(sideStile, sideLiner);
    }
    const ceilLiner = new THREE.Mesh(new THREE.BoxGeometry(w - 0.11, 0.005, 0.134), innerLinerMat);
    ceilLiner.position.set(0, 1.676, d * 0.5 - 0.071);
    ceilLiner.userData.noOutline = true;

    const sillBar = new THREE.Mesh(new THREE.BoxGeometry(w - 0.08, 0.026, 0.145), darkMetal);
    sillBar.position.set(0, 0.805, d * 0.5 - 0.07);
    g.add(rearShell, lowerFront, lowerPanelFace, topHeader, ceilLiner, sillBar, buildContactShadow(1.24, 0.84, 0.56));

    // 内凹橱窗柔光背板（烘焙货架投影 + 瓶后接触 AO + 日式 NEW/HOT 小贴纸，衬出前景 3D 饮品高饱和色彩！）
    const backLit = new THREE.Mesh(
        new THREE.PlaneGeometry(w - 0.11, 0.865),
        new THREE.MeshBasicMaterial({ map: createVendingBackdropTexture() })
    );
    backLit.position.set(0, 1.248, d * 0.5 - 0.136);
    backLit.userData.noOutline = true;
    g.add(backLit);

    // 藏于橱窗顶棚内侧的细长 HDR 日光灯管（柔和顶部光晕，绝不冲白瓶盖与中层饮品！）
    const canopyTube = new THREE.Mesh(
        new THREE.BoxGeometry(w - 0.16, 0.016, 0.026),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(1.48, 1.58, 1.72), toneMapped: false })
    );
    canopyTube.position.set(0, 1.668, d * 0.5 - 0.068);
    canopyTube.userData.noOutline = true;
    g.add(canopyTube);

    // ==================== 4 种写实 LatheGeometry 3D 饮品轮廓（含透明空气层瓶颈 + 瓶口环 + 易拉罐收肩拉环！） ====================
    // 1A) 500ml 修长直肩 PET 瓶（绿茶/天然水/运动水：液面止于肩部，上方衔接通透透明塑料瓶肩与瓶颈！）
    const petTallLiquidGeo = new THREE.LatheGeometry([
        new THREE.Vector2(0.001, 0.000),
        new THREE.Vector2(0.026, 0.000),
        new THREE.Vector2(0.029, 0.014),
        new THREE.Vector2(0.0285, 0.056),
        new THREE.Vector2(0.027, 0.078),
        new THREE.Vector2(0.029, 0.106),
        new THREE.Vector2(0.028, 0.138),
        new THREE.Vector2(0.022, 0.150),
    ], 14);
    const petTallClearNeckGeo = new THREE.LatheGeometry([
        new THREE.Vector2(0.0225, 0.148),
        new THREE.Vector2(0.017, 0.162),
        new THREE.Vector2(0.0115, 0.172),
        new THREE.Vector2(0.0135, 0.175),
        new THREE.Vector2(0.0115, 0.178),
        new THREE.Vector2(0.0115, 0.186),
    ], 14);
    const petTallLabelGeo = new THREE.CylinderGeometry(0.0296, 0.0292, 0.094, 14, 1, true);

    // 1B) 500ml 收腰弧线碳酸 PET 瓶（可乐/汽水/果汁/维C：经典沙漏收腰曲线！）
    const petCurvyLiquidGeo = new THREE.LatheGeometry([
        new THREE.Vector2(0.001, 0.000),
        new THREE.Vector2(0.027, 0.000),
        new THREE.Vector2(0.030, 0.018),
        new THREE.Vector2(0.028, 0.048),
        new THREE.Vector2(0.0245, 0.078),
        new THREE.Vector2(0.0295, 0.112),
        new THREE.Vector2(0.0265, 0.140),
        new THREE.Vector2(0.020, 0.152),
    ], 14);
    const petCurvyLabelGeo = new THREE.CylinderGeometry(0.0292, 0.0276, 0.086, 14, 1, true);
    const petCapGeo = new THREE.CylinderGeometry(0.0134, 0.0138, 0.016, 12);

    // 2) 280ml 矮胖小号 PET 瓶（中层冷饮小瓶 + 底层标志性日本橙色瓶盖热饮 PET 瓶！）
    const petMiniLiquidGeo = new THREE.LatheGeometry([
        new THREE.Vector2(0.001, 0.000),
        new THREE.Vector2(0.027, 0.000),
        new THREE.Vector2(0.030, 0.014),
        new THREE.Vector2(0.029, 0.094),
        new THREE.Vector2(0.023, 0.110),
    ], 14);
    const petMiniClearNeckGeo = new THREE.LatheGeometry([
        new THREE.Vector2(0.0235, 0.108),
        new THREE.Vector2(0.016, 0.122),
        new THREE.Vector2(0.0125, 0.130),
        new THREE.Vector2(0.0145, 0.133),
        new THREE.Vector2(0.0125, 0.136),
    ], 14);
    const petMiniLabelGeo = new THREE.CylinderGeometry(0.0304, 0.0302, 0.074, 14, 1, true);

    // 3) 350ml 高易拉罐 + 190ml 矮热饮钢罐（金属斜肩 + 银色卷边环 + 罐底唇边）
    const can350LabelGeo = new THREE.CylinderGeometry(0.0268, 0.0268, 0.116, 14, 1, true);
    const can190LabelGeo = new THREE.CylinderGeometry(0.0238, 0.0238, 0.088, 14, 1, true);
    const canShoulderGeo = new THREE.CylinderGeometry(0.0212, 0.0268, 0.014, 14);
    const canRimGeo = new THREE.TorusGeometry(0.0208, 0.0021, 6, 14);
    canRimGeo.rotateX(Math.PI / 2);

    // 质感精细调校：避开 roughness<0.2 避免点光源爆白斑，同时保留真实铝罐与 PET 塑料高光！
    const aluMat = new THREE.MeshStandardMaterial({ color: 0xcfd6de, roughness: 0.28, metalness: 0.82 });
    const chromeWireMat = new THREE.MeshStandardMaterial({ color: 0xd8dfe8, roughness: 0.26, metalness: 0.86 });
    const shelfMat = new THREE.MeshStandardMaterial({ color: 0x323840, roughness: 0.46, metalness: 0.58 });
    const buttonMat = new THREE.MeshStandardMaterial({ color: 0x747e8a, roughness: 0.48, metalness: 0.24 });
    const clearPetShoulderMat = new THREE.MeshStandardMaterial({ color: 0xd6e4f0, roughness: 0.24, metalness: 0.08 });
    const hotOrangeCapMat = new THREE.MeshStandardMaterial({ color: 0xe85610, roughness: 0.36, metalness: 0.06 });

    // 12 款高饱和液体本体与瓶盖颜色（与 signAtlas.js 12 款饮品标签一一精准对应）
    const capColors = [
        0x146c2c, 0xc2121a, 0x1260bc, 0x422614, 0xdf640a, 0xd49a24,
        0x181c22, 0x1678d0, 0xe8f2fa, 0x7a1c2e, 0xdcb012, 0x64182a,
    ];
    const capMats = capColors.map((col) => new THREE.MeshStandardMaterial({ color: col, roughness: 0.36, metalness: 0.06 }));
    const petLiquidColors = [
        0x1e4c1a, 0x260c08, 0xbad6ec, 0x2a140a, 0xd86c0c, 0xc49430,
        0x141010, 0xc4e2f6, 0xd4eaf8, 0x8a5230, 0xdcb418, 0x4a1622,
    ];
    const petBodyMats = petLiquidColors.map((col) => new THREE.MeshStandardMaterial({ color: col, roughness: 0.24, metalness: 0.06 }));

    // 12 款高饱和印刷标签材质（柔和自亮 0.16：夜色下色彩浓烈清晰，绝不被白光冲淡发灰！）
    const labelMats = Array.from({ length: 12 }, (_, i) => {
        const tex = createVendingDrinkLabelTexture(i);
        return new THREE.MeshStandardMaterial({
            map: tex,
            emissive: new THREE.Color(0xffffff),
            emissiveMap: tex,
            emissiveIntensity: 0.16,
            roughness: 0.34,
            metalness: 0.10,
        });
    });

    const coldRailMat = new THREE.MeshBasicMaterial({ map: createVendingRailTexture(false) });
    const hotRailMat = new THREE.MeshBasicMaterial({ map: createVendingRailTexture(true) });

    // 3 层真金属陈列架 × 每层 8 款错落有致的真实日式饮品（共 24 瓶：不同高度、曲直瓶身、易拉罐与橙盖热饮瓶混排！）
    const rowSpecs = [
        // Row 0（底层热饮「あったか〜い」）：6 罐 190ml 热咖啡/玉米汤/红豆汤 + 2 瓶日本标志性橙盖热饮 PET 绿茶/奶茶！
        {
            sy: 0.885,
            isHot: true,
            items: [
                { kind: 'can190', v: 3 },
                { kind: 'can190', v: 6 },
                { kind: 'can190', v: 5 },
                { kind: 'can190', v: 3 },
                { kind: 'can190', v: 11 },
                { kind: 'can190', v: 6 },
                { kind: 'petHot', v: 0 },
                { kind: 'petHot', v: 9 },
            ],
        },
        // Row 1（中层冷饮「つめた〜い」）：350ml 易拉罐与 280ml 小号 PET 瓶错落混排，彻底告别机械克隆感！
        {
            sy: 1.155,
            isHot: false,
            items: [
                { kind: 'can350', v: 1 },
                { kind: 'can350', v: 7 },
                { kind: 'petMini', v: 10 },
                { kind: 'petMini', v: 4 },
                { kind: 'can350', v: 2 },
                { kind: 'petMini', v: 8 },
                { kind: 'petMini', v: 9 },
                { kind: 'can350', v: 0 },
            ],
        },
        // Row 2（顶层冷饮「つめた〜い」）：修长直肩与沙漏收腰 500ml PET 瓶 + 透明空气层瓶肩 + 彩色螺旋盖！
        {
            sy: 1.408,
            isHot: false,
            items: [
                { kind: 'petTall', v: 0 },
                { kind: 'petTall', v: 0 },
                { kind: 'petTall', v: 8 },
                { kind: 'petTall', v: 2 },
                { kind: 'petCurvy', v: 1 },
                { kind: 'petCurvy', v: 4 },
                { kind: 'petCurvy', v: 7 },
                { kind: 'petCurvy', v: 10 },
            ],
        },
    ];

    const wireBarGeo = new THREE.CylinderGeometry(0.0020, 0.0020, w - 0.15, 6);
    wireBarGeo.rotateZ(Math.PI / 2);
    const btnGeo = new THREE.BoxGeometry(0.044, 0.011, 0.008);

    const drinkGroup = new THREE.Group();
    for (const row of rowSpecs) {
        // 金属隔板（缩进 7mm 绝不遮挡前沿「つめた〜い / あったか〜い」冷热灯带！）+ 前沿冷热价签条 + 铬钢防倒横杆
        const shelf = new THREE.Mesh(new THREE.BoxGeometry(w - 0.11, 0.014, 0.106), shelfMat);
        shelf.position.set(0, row.sy - 0.007, d * 0.5 - 0.078);
        const rail = new THREE.Mesh(
            new THREE.PlaneGeometry(w - 0.12, 0.068),
            row.isHot ? hotRailMat : coldRailMat
        );
        rail.position.set(0, row.sy - 0.030, d * 0.5 - 0.016);
        rail.userData.noOutline = true;

        const wireBar = new THREE.Mesh(wireBarGeo, chromeWireMat);
        wireBar.position.set(0, row.sy + 0.028, d * 0.5 - 0.042);
        wireBar.userData.noOutline = true;
        g.add(shelf, rail, wireBar);

        for (let c = 0; c < 8; c++) {
            const cx = -0.372 + c * 0.106;
            const item = row.items[c];
            const vIdx = item.v;
            const cz = d * 0.5 - 0.076;
            const baseY = row.sy;

            // 实体 3D 暗银选物按压键（精准对准价签条下缘凹槽，完全露出上方绿/红販売売切指示灯！）
            const btn = new THREE.Mesh(btnGeo, buttonMat);
            btn.position.set(cx, row.sy - 0.051, d * 0.5 - 0.011);
            btn.userData.noOutline = true;
            drinkGroup.add(btn);

            if (item.kind === 'petTall' || item.kind === 'petCurvy') {
                const isCurvy = item.kind === 'petCurvy';
                const body = new THREE.Mesh(isCurvy ? petCurvyLiquidGeo : petTallLiquidGeo, petBodyMats[vIdx]);
                body.position.set(cx, baseY, cz);
                const clearNeck = new THREE.Mesh(petTallClearNeckGeo, clearPetShoulderMat);
                clearNeck.position.set(cx, baseY, cz);
                const lbl = new THREE.Mesh(isCurvy ? petCurvyLabelGeo : petTallLabelGeo, labelMats[vIdx]);
                lbl.position.set(cx, baseY + (isCurvy ? 0.076 : 0.072), cz);
                lbl.rotation.y = Math.PI * 0.5;
                const cap = new THREE.Mesh(petCapGeo, capMats[vIdx]);
                cap.position.set(cx, baseY + 0.193, cz);
                body.userData.noOutline = true;
                clearNeck.userData.noOutline = true;
                lbl.userData.noOutline = true;
                cap.userData.noOutline = true;
                drinkGroup.add(body, clearNeck, lbl, cap);
            } else if (item.kind === 'petMini' || item.kind === 'petHot') {
                const body = new THREE.Mesh(petMiniLiquidGeo, petBodyMats[vIdx]);
                body.position.set(cx, baseY, cz);
                const clearNeck = new THREE.Mesh(petMiniClearNeckGeo, clearPetShoulderMat);
                clearNeck.position.set(cx, baseY, cz);
                const lbl = new THREE.Mesh(petMiniLabelGeo, labelMats[vIdx]);
                lbl.position.set(cx, baseY + 0.056, cz);
                lbl.rotation.y = Math.PI * 0.5;
                // 日本热饮 PET 瓶统一使用标志性亮橙色瓶盖！
                const cap = new THREE.Mesh(petCapGeo, item.kind === 'petHot' ? hotOrangeCapMat : capMats[vIdx]);
                cap.position.set(cx, baseY + 0.143, cz);
                body.userData.noOutline = true;
                clearNeck.userData.noOutline = true;
                lbl.userData.noOutline = true;
                cap.userData.noOutline = true;
                drinkGroup.add(body, clearNeck, lbl, cap);
            } else {
                const isTall = item.kind === 'can350';
                const canH = isTall ? 0.116 : 0.088;
                const sScale = isTall ? 1.0 : 0.89;
                const body = new THREE.Mesh(isTall ? can350LabelGeo : can190LabelGeo, labelMats[vIdx]);
                body.position.set(cx, baseY + canH * 0.5 + 0.004, cz);
                body.rotation.y = Math.PI * 0.5;
                const topShoulder = new THREE.Mesh(canShoulderGeo, aluMat);
                topShoulder.scale.set(sScale, 1, sScale);
                topShoulder.position.set(cx, baseY + canH + 0.010, cz);
                const topRim = new THREE.Mesh(canRimGeo, aluMat);
                topRim.scale.set(sScale, 1, sScale);
                topRim.position.set(cx, baseY + canH + 0.017, cz);
                const botLip = new THREE.Mesh(canShoulderGeo, aluMat);
                botLip.scale.set(sScale, -0.48, sScale);
                botLip.position.set(cx, baseY + 0.004, cz);
                body.userData.noOutline = true;
                topShoulder.userData.noOutline = true;
                topRim.userData.noOutline = true;
                botLip.userData.noOutline = true;
                drinkGroup.add(body, topShoulder, topRim, botLip);
            }
        }
    }
    g.add(drinkGroup);

    // 无眩光防雾橱窗前玻璃（仅四角淡冷斜向反光与边缘雨珠，中心完全通透且绝不被点光源打出爆白光斑！）
    const glass = new THREE.Mesh(
        new THREE.PlaneGeometry(w - 0.11, 0.865),
        new THREE.MeshBasicMaterial({
            map: createVendingGlassTexture(),
            transparent: true,
            opacity: 0.78,
            depthWrite: false,
        })
    );
    glass.position.set(0, 1.248, d * 0.5 - 0.004);
    glass.userData.noOutline = true;

    // 下部真实 3D 凸出投币操作台（高清贴图呈现 1000円 纸币口/硬币口/清晰红字「130」/返却/おつり + 3D 立体投币盘与纸币檐！）
    const coinFrame = new THREE.Mesh(pressedBox(0.29, 0.27, 0.022, 0.006), darkMetal);
    coinFrame.position.set(0.315, 0.625, d * 0.5 - 0.010);
    const coinTex = createVendingCoinPanelTexture();
    const coinFace = new THREE.Mesh(
        new THREE.PlaneGeometry(0.284, 0.264),
        new THREE.MeshStandardMaterial({
            map: coinTex,
            emissive: new THREE.Color(0xffffff),
            emissiveMap: coinTex,
            emissiveIntensity: 0.22,
            roughness: 0.42,
            metalness: 0.24,
        })
    );
    coinFace.position.set(0.315, 0.625, d * 0.5 + 0.002);
    coinFace.userData.noOutline = true;
    // 3D 立体纸币插口防雨檐 + 不锈钢投币圆盘 + 找零拨杆
    const billHood = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.012, 0.014), darkMetal);
    billHood.position.set(0.265, 0.718, d * 0.5 + 0.007);
    const coinDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.009, 14), aluMat);
    coinDisc.rotation.x = Math.PI / 2;
    coinDisc.position.set(0.388, 0.684, d * 0.5 + 0.006);
    const returnLever = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.016, 0.012), aluMat);
    returnLever.position.set(0.388, 0.620, d * 0.5 + 0.007);
    billHood.userData.noOutline = true;
    coinDisc.userData.noOutline = true;
    returnLever.userData.noOutline = true;

    const pickupCavity = new THREE.Mesh(new THREE.BoxGeometry(w - 0.16, 0.24, 0.045), cavityDarkMat);
    pickupCavity.position.set(0, 0.28, d * 0.5 - 0.012);
    const pickupBezelTop = new THREE.Mesh(new THREE.BoxGeometry(w - 0.14, 0.022, 0.056), darkMetal);
    pickupBezelTop.position.set(0, 0.405, d * 0.5 - 0.008);
    const pickupFlap = new THREE.Mesh(
        new THREE.BoxGeometry(w - 0.20, 0.19, 0.010),
        new THREE.MeshStandardMaterial({ color: 0x222830, roughness: 0.34, metalness: 0.32 })
    );
    pickupFlap.position.set(0, 0.29, d * 0.5 + 0.004);
    pickupFlap.rotation.x = 0.14;

    // 克制冷白柔和溢光点光源（照亮前方湿方砖与电线杆下沿，同时绝不把瓶身与下半面板冲白！）
    const glowLight = new THREE.PointLight(0xd6e6f6, 3.4, 6.2, 1.85);
    glowLight.position.set(0, 1.50, d * 0.5 + 0.56);

    g.add(
        glass, coinFrame, coinFace, billHood, coinDisc, returnLever,
        pickupCavity, pickupBezelTop, pickupFlap, glowLight
    );
    g.userData.glowLight = glowLight;
    g.userData.assetMeta = { id: 'night_vending_machine', category: 'street_prop' };
    return g;
}
