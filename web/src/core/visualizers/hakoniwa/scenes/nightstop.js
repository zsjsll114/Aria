/* ============================================================
 * hakoniwa/scenes/nightstop.js — 「雨夜旧站 · 深夜山道公车站」Cycles 级微缩盒场景
 *
 * 视觉路线：Blender Cycles 电影级雨夜微缩 PBR + WebGL2 后处理（SSAO + 双尺度 HDR Bloom + ACES Filmic）
 * 严格对照参考视频 frame_011 / 013 / 014 / 015 / 016 空间编排：
 *   - 30cm 湿润方砖弯曲人行道（水洼镜反 + 红叶 + 路缘排水明沟与杂草）+ S 弯湿润暗沥青山道（30 标线）
 *   - 3 根日式做旧水泥电线杆（前景主杆含 1.32m 磨损黄黑斜纹带 + 抱柱「熊野町 300m」铁牌 + HDR 鹅颈钠灯）
 *   - 真 3D 22 峰波浪镀锌铁皮顶「旧道入口」候车亭 + 双面圆搪瓷站牌「バス のりば」+ 绿框「公衆電話」亭
 *   - 红白发光热饮贩卖机 + 昭和木造「山田商店」老宅 + 后侧一层木偏屋（白格高窗/1F 暖窗/枯枝秋树/自行车）
 *   - 路边弯檐红金属顶小祠堂（お地蔵堂 + 石灯笼）+ 倾斜石垣挡土墙 + 3D W-Beam 护栏 + 微型朱红鸟居 + 7 棵日本杉
 *   - 实时细斜雨丝 + 低伏飘移山雾 + 沿 S 弯驶过的配送轻货车与 HDR 远雾车灯
 * ============================================================ */
import { THREE } from '../threeRef.js';
import { pressedBox } from '../props/nightstopSubwayCraft.js';
import { finishNightArchitecture } from '../props/nightstopJoinery.js';
import { finishNightStreet } from '../props/nightstopStreet.js';
import { mountNightDelivery } from '../props/nightstopRain.js';
import { optimizeStaticDrawCalls } from '../engine.js';
import {
    createSidewalkTextures,
    createMistTexture,
    createSoftGlowTexture,
} from '../textures/signAtlas.js';
import {
    buildDioramaBase,
    buildUtilityPole,
    buildCatenaryWires,
} from '../props/streetProps.js';
import { buildJapaneseCedar } from '../props/foliageProps.js';
import { resetSceneMaterialCache, buildContactShadow } from '../textures/materialLibrary.js';
import {
    mountainRoadCenterX,
    createCurvedMountainRoadAsset,
    createStoneEmbankmentAsset,
    createShowaBusShelterAsset,
    createBusStopSignAsset,
    createMountainShopHouseAsset,
    createRoadsideShrineAsset,
    createGreenPhoneBoothAsset,
    createConvexMirrorPostAsset,
    createNightVendingMachineAsset,
} from '../assets/nightstopAssets.js';

/** 构造包覆整座山道微缩盒的雾夜天穹（复刻 frame_011/015/016 幽暗银灰山雾渐隐至夜黑氛围，彻底告别死黑空洞与方块雾边！） */
function buildMistyNightDome() {
    const geo = new THREE.SphereGeometry(56, 28, 18);
    const mat = new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
            uHorizonCol: { value: new THREE.Color(0x1f242c) },
            uMidCol: { value: new THREE.Color(0x11141a) },
            uZenithCol: { value: new THREE.Color(0x07090d) },
        },
        vertexShader: /* glsl */ `
            varying vec3 vWorldDir;
            void main() {
                vWorldDir = normalize(position);
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
        fragmentShader: /* glsl */ `
            varying vec3 vWorldDir;
            uniform vec3 uHorizonCol;
            uniform vec3 uMidCol;
            uniform vec3 uZenithCol;
            void main() {
                float h = abs(vWorldDir.y);
                vec3 col = mix(uHorizonCol, uMidCol, smoothstep(0.0, 0.34, h));
                col = mix(col, uZenithCol, smoothstep(0.28, 0.85, h));
                gl_FragColor = vec4(col, 1.0);
            }
        `,
    });
    const dome = new THREE.Mesh(geo, mat);
    dome.userData.noOutline = true;
    dome.userData.noMerge = true;
    return dome;
}

/** 构建严格贴合 S 弯山道左缘的 30cm 方砖湿润人行道地台（零穿模、清晰砖缝与雨后水反光！） */
function buildCurvedLeftTerrace() {
    const segs = 40;
    const zMin = -5.75;
    const zMax = 5.75;
    const xLeft = -6.68;
    const topY = 0.14;

    const shape = new THREE.Shape();
    shape.moveTo(xLeft, zMin);
    for (let i = 0; i <= segs; i++) {
        const z = zMin + (zMax - zMin) * (i / segs);
        const xRight = mountainRoadCenterX(z) - 2.42;
        shape.lineTo(xRight, z);
    }
    shape.lineTo(xLeft, zMax);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, { depth: topY, bevelEnabled: false });
    geo.rotateX(Math.PI / 2);
    geo.translate(0, topY, 0);

    // 1 / (0.28 * 12) ≈ 0.298m 真实 30cm 日本人行道混凝土方砖（复刻 frame_013/014！）
    const swTex = createSidewalkTextures({
        base: '#545860',
        grout: 'rgba(18,22,28,0.68)',
        wet: true,
        autumnLeaves: true,
        grid: 12,
        repeat: [0.28, 0.28],
        seed: 404,
    });
    const deckMat = new THREE.MeshStandardMaterial({
        map: swTex.map,
        roughnessMap: swTex.roughnessMap,
        bumpMap: swTex.bumpMap,
        bumpScale: 0.024,
        roughness: 0.88,
        metalness: 0.08,
        envMapIntensity: 1.35,
    });
    const mesh = new THREE.Mesh(geo, deckMat);
    mesh.receiveShadow = true;
    mesh.userData.noOutline = true;
    return mesh;
}

/** 构造极细腻夜雨微丝层（严格限定于灯光笼罩的微缩盒内、柔灰低透明，绝不变成黑背景上的粗白划痕！） */
function buildFallingRainStreaks(count = 160) {
    const positions = new Float32Array(count * 2 * 3);
    const seeds = new Float32Array(count * 4);
    let s = 918273;
    const rng = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };

    for (let i = 0; i < count; i++) {
        const x = -3.8 + rng() * 8.4;
        const y = 0.2 + rng() * 4.6;
        const z = -4.6 + rng() * 9.2;
        const len = 0.16 + rng() * 0.14;
        seeds[i * 4] = x;
        seeds[i * 4 + 1] = y;
        seeds[i * 4 + 2] = z;
        seeds[i * 4 + 3] = len;

        const o = i * 6;
        positions[o] = x;
        positions[o + 1] = y;
        positions[o + 2] = z;
        positions[o + 3] = x + 0.032;
        positions[o + 4] = y - len;
        positions[o + 5] = z + 0.014;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicMaterial({
        color: 0x7a8ea4,
        transparent: true,
        opacity: 0.11,
        depthWrite: false,
    });
    const lines = new THREE.LineSegments(geo, mat);
    lines.userData.noOutline = true;
    lines.userData.noMerge = true;
    return { lines, seeds, count };
}

export function buildNightStopScene(opts = {}) {
    resetSceneMaterialCache('nightstop');
    const root = new THREE.Group();
    root.name = 'scene_hakoniwa_nightstop';
    const isUltra = opts.density !== 'standard';

    /* ==================== 1. 雾夜天穹 + 冷月光 + 主街灯真投影布光 ==================== */
    root.add(buildMistyNightDome());

    const hemi = new THREE.HemisphereLight(0x779fcf, 0x392b3b, 1.13);
    root.add(hemi);

    // 1) 冷银月光斜射主影光：清晰勾勒石垣、日本杉林与屋脊层次
    const moon = new THREE.DirectionalLight(0x92c4f5, 1.16);
    moon.position.set(-7.5, 14.5, -8.5);
    moon.castShadow = true;
    moon.shadow.camera.left = -8.5;
    moon.shadow.camera.right = 8.5;
    moon.shadow.camera.top = 8.5;
    moon.shadow.camera.bottom = -8.5;
    moon.shadow.camera.near = 2;
    moon.shadow.camera.far = 36;
    moon.shadow.bias = -0.0005;
    moon.shadow.normalBias = 0.02;
    root.add(moon);

    // 2) 主街灯真实投射聚光灯（精准置于前景主杆鹅颈钠灯处，在 30cm 湿方砖上投出电线杆与候车亭锐利斜影，复刻 frame_013/014！）
    const lampSpot = new THREE.SpotLight(0xffcb78, 26.0, 16.5, Math.PI * 0.44, 0.58, 1.42);
    lampSpot.position.set(0.58, 4.68, 1.56);
    lampSpot.target.position.set(-1.35, 0.14, -0.55);
    lampSpot.castShadow = true;
    lampSpot.shadow.camera.near = 0.8;
    lampSpot.shadow.camera.far = 16.5;
    lampSpot.shadow.bias = -0.0008;
    lampSpot.shadow.normalBias = 0.025;
    root.add(lampSpot, lampSpot.target);

    /* ==================== 2. 切块底座 + S 弯湿沥青山道 + 30cm 方砖人行道 + 石垣杉林 ==================== */
    const slab = buildDioramaBase({
        width: 13.4,
        depth: 11.6,
        thickness: 0.78,
        topColor: 0x181b21,
        sideColor: 0x1e2026,
        trimColor: 0x0f1115,
    });
    root.add(slab);

    const curvedRoad = createCurvedMountainRoadAsset();
    root.add(curvedRoad);

    const leftTerrace = buildCurvedLeftTerrace();
    root.add(leftTerrace);

    const embankment = createStoneEmbankmentAsset();
    root.add(embankment);

    // 7 棵修长疏朗深松绿日本杉林（自然错落留缝，透出湿润 S 弯公路、石垣与山雾，复刻 frame_011/015/016！）
    const cedars = [];
    const cedarSpecs = [
        [5.95, 1.34, 4.37, 5.8, 1],
        [6.02, 1.34, 2.65, 6.8, 2],
        [5.81, 1.34, 0.65, 5.4, 3],
        [6.05, 1.34, -1.35, 6.6, 4],
        [5.52, 1.34, -3.25, 5.9, 5],
        [5.96, 1.34, -4.85, 5.5, 6],
    ];
    if (isUltra) cedarSpecs.push([6.20, 1.34, 1.55, 5.0, 7]);
    for (const [cx, cy, cz, ch, seed] of cedarSpecs) {
        const c = buildJapaneseCedar({ height: ch, seed, color: 0x90b89a });
        c.position.set(cx, cy, cz);
        root.add(c);
        cedars.push(c);
    }

    /* ==================== 3. 「山田商店」老宅 + 「旧道入口」候车亭 + 写实内凹贩卖机 + 巴士站牌 + 电话亭 + 山神小祠堂 ==================== */
    const house = createMountainShopHouseAsset();
    house.position.set(-4.72, 0.14, 0.15);
    root.add(house);

    // 「旧道入口」真 3D 波浪镀锌顶公车候车亭（严密对齐人行道与贩卖机/站牌/电话亭动线！）
    const shelter = createShowaBusShelterAsset(isUltra);
    shelter.position.set(-2.12, 0.14, -1.35);
    shelter.rotation.y = 0.14;
    root.add(shelter);

    // 写实内凹发光陈列柜热饮贩卖机（27 瓶 3D 饮料罐/瓶 + 冷热发光按钮条，彻底告别纸片玩具感！复刻 frame_013！）
    const vending = createNightVendingMachineAsset();
    vending.rotation.y = Math.PI / 2 + 0.14;
    vending.position.set(-2.12, 0.14, 0.92);
    root.add(vending);

    // 贩卖机左侧做旧米白室外配电箱/旧冰柜（100% 复刻 frame_013 贩卖机旁米灰矮箱！）
    const sideCabinet = new THREE.Group();
    sideCabinet.name = 'asset_side_utility_cabinet';
    const cabMat = new THREE.MeshStandardMaterial({ color: 0x9b988e, roughness: 0.78, metalness: 0.14 });
    const cabBody = new THREE.Mesh(pressedBox(0.56, 1.24, 0.56, 0.028), cabMat);
    cabBody.position.y = 0.62;
    cabBody.castShadow = true;
    cabBody.receiveShadow = true;
    const cabDoor = new THREE.Mesh(pressedBox(0.03, 1.06, 0.44, 0.009), new THREE.MeshStandardMaterial({ color: 0x828078, roughness: 0.72 }));
    cabDoor.position.set(0.29, 0.62, 0);
    const cabCap = new THREE.Mesh(pressedBox(0.60, 0.05, 0.60, 0.015), cabMat);
    cabCap.position.y = 1.265;
    sideCabinet.add(cabBody, cabDoor, cabCap, buildContactShadow(0.74, 0.74, 0.48));
    sideCabinet.position.set(-2.22, 0.14, 1.76);
    sideCabinet.rotation.y = 0.14;
    root.add(sideCabinet);

    // 独立精工巴士站牌（圆搪瓷「バス のりば」+ 横向「旧道入口」副牌 + 时刻表盒，与候车亭右角留足清晰净距！）
    const busPost = createBusStopSignAsset();
    busPost.position.set(-1.32, 0.14, -3.38);
    busPost.rotation.y = 0.14;
    root.add(busPost);

    // 昭和绿框「公衆電話」亭 + 后方小镇木质公告栏（复刻 frame_013/014/015！）
    const phoneBooth = createGreenPhoneBoothAsset();
    phoneBooth.position.set(-2.05, 0.14, -4.32);
    phoneBooth.rotation.y = 0.14;
    root.add(phoneBooth);

    const noticeBoard = new THREE.Group();
    noticeBoard.name = 'asset_roadside_notice_board';
    const nbWood = new THREE.MeshStandardMaterial({ color: 0x3b2d22, roughness: 0.88 });
    for (const sz of [-0.42, 0.42]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.56, 0.06), nbWood);
        leg.position.set(0, 0.78, sz);
        leg.castShadow = true;
        noticeBoard.add(leg);
    }
    const nbPanel = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.68, 0.92), new THREE.MeshStandardMaterial({ color: 0x52483c, roughness: 0.90 }));
    nbPanel.position.set(0, 1.22, 0);
    const paperMat = new THREE.MeshStandardMaterial({ color: 0xbab4a4, roughness: 0.90 });
    for (const [pz, py, pw, ph] of [[-0.22, 1.26, 0.32, 0.40], [0.20, 1.20, 0.30, 0.34]]) {
        const sheetF = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), paperMat);
        sheetF.rotation.y = Math.PI / 2;
        sheetF.position.set(0.034, py, pz);
        sheetF.userData.noOutline = true;
        const sheetB = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), paperMat);
        sheetB.rotation.y = -Math.PI / 2;
        sheetB.position.set(-0.034, py, pz);
        sheetB.userData.noOutline = true;
        noticeBoard.add(sheetF, sheetB);
    }
    const nbRoof = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.05, 1.04), nbWood);
    nbRoof.position.set(0, 1.60, 0);
    nbRoof.rotation.z = -0.22;
    noticeBoard.add(nbPanel, nbRoof);
    noticeBoard.position.set(-3.45, 0.14, -5.28);
    noticeBoard.rotation.y = Math.PI / 2;
    root.add(noticeBoard);

    // 路边弯檐暗红顶山神小祠堂（お地蔵堂 + 石灯笼 + 野芒草）+ 拐角橙杆凸面镜
    const shrine = createRoadsideShrineAsset();
    shrine.position.set(-4.52, 0.14, 3.68);
    shrine.rotation.y = 0.18;
    root.add(shrine);

    const mirrorPost = createConvexMirrorPostAsset();
    mirrorPost.position.set(-0.18, 0.14, 2.32);
    mirrorPost.rotation.y = 0.56;
    root.add(mirrorPost);

    /* ==================== 4. 三根做旧混凝土电线杆 + HDR 光学绽放钠灯（零廉价假三角光锥！）+ 悬链线架空电缆 ==================== */
    // 主前景杆（站于 30cm 方砖人行道沿、贩卖机与候车亭左角正前方，带 1.32m 做旧黄黑带 + 正对镜头「熊野町 300m」弧形抱柱铁牌！）
    const poleMid = buildUtilityPole({
        height: 6.75,
        poleColor: 0x5c6066,
        armRotY: 0.08,
        hazardHeight: 1.32,
        weatheredHazard: true,
        townPlate: true,
        townPlateY: 1.44,
        townPlateRotY: 1.24,
        streetLamp: true,
        lampAngle: -0.18,
        lampLit: true,
        noPointLight: true,
        hdrLamp: true,
        hdrLampScale: 3.8,
        lampColor: 0xffc872,
        coneOpacity: 0,
    });
    poleMid.position.set(-0.54, 0.14, 1.38);
    root.add(poleMid);

    // 前拐角电线杆（复刻 frame_016 前景主杆 + HDR 光学钠灯晕照亮弯道「30」湿沥青路面！）
    const poleFront = buildUtilityPole({
        height: 6.65,
        poleColor: 0x595d64,
        armRotY: 0.14,
        hazardHeight: 1.15,
        weatheredHazard: true,
        streetLamp: true,
        lampAngle: -0.22,
        lampLit: true,
        hdrLamp: true,
        hdrLampScale: 3.6,
        lampColor: 0xffbe64,
        lampIntensity: 10.5,
        lampDistance: 11.5,
        lampDecay: 1.9,
        coneOpacity: 0,
    });
    poleFront.position.set(-0.18, 0.14, 4.92);
    root.add(poleFront);

    // 后段柱上变压器电线杆（位于电话亭后方，双横担拉起通贯全场景的架空电线，复刻 frame_011/015！）
    const poleBack = buildUtilityPole({
        height: 6.80,
        poleColor: 0x585c62,
        armRotY: -0.08,
        transformer: true,
        hazardHeight: 1.05,
        weatheredHazard: true,
        streetLamp: true,
        lampAngle: -0.28,
        lampLit: true,
        noPointLight: true,
        hdrLamp: true,
        hdrLampScale: 3.4,
        lampColor: 0xffd288,
        coneOpacity: 0,
    });
    poleBack.position.set(-1.18, 0.14, -4.92);
    root.add(poleBack);

    const aF = poleFront.userData.wireAnchors.map((v) => v.clone().add(poleFront.position));
    const aM = poleMid.userData.wireAnchors.map((v) => v.clone().add(poleMid.position));
    const aB = poleBack.userData.wireAnchors.map((v) => v.clone().add(poleBack.position));
    const wirePairs = [];
    for (let i = 0; i < Math.min(aF.length, aM.length); i++) {
        wirePairs.push({ a: aF[i], b: aM[i], sag: 0.26 + (i % 2) * 0.09 });
    }
    for (let i = 0; i < Math.min(aM.length, aB.length); i++) {
        wirePairs.push({ a: aM[i], b: aB[i], sag: 0.44 + (i % 2) * 0.12 });
    }
    // 2 根引户线自然斜挂入「山田商店」二楼檐下
    if (aM[4]) {
        wirePairs.push({ a: aM[4], b: new THREE.Vector3(-2.96, 4.72, 0.45), sag: 0.22 });
        wirePairs.push({ a: aM[5] || aM[4], b: new THREE.Vector3(-2.96, 4.48, -0.65), sag: 0.26 });
    }
    const wires = buildCatenaryWires(wirePairs, { radius: 0.011, color: 0x16191e });
    root.add(wires);

    /* ==================== 5. 活体动态：细斜夜雨丝 + 克制低伏山雾 + 沿 S 弯驶过的 HDR 双束车灯 ==================== */
    const rainRig = buildFallingRainStreaks(isUltra ? 160 : 90);
    root.add(rainRig.lines);

    // 多层柔和缭绕山雾（重点环绕弯道前后口、左凸面镜后方山坳、祠堂与杉树林脚，完美复刻 frame_011/013/015/016 雾夜孤岛氛围！）
    const mistTex = createMistTexture();
    const mistSprites = [];
    const mistSpecs = [
        // 弯道前后两端与凸面镜后方浓雾团
        [-1.8, 1.25, 5.2, 6.8, 3.2],
        [2.2, 1.05, 5.6, 7.2, 3.0],
        [1.4, 1.15, -5.6, 7.6, 3.4],
        [-2.8, 1.35, 3.8, 5.6, 2.8],
        // 公路中段低伏薄雾与杉树林脚山岚
        [2.6, 0.72, 1.6, 5.8, 2.2],
        [1.9, 0.68, -2.1, 6.0, 2.3],
        [5.2, 1.85, 2.2, 6.4, 3.2],
        [5.0, 1.95, -2.8, 6.4, 3.2],
        [-4.8, 1.45, 4.4, 6.2, 2.8],
        [-4.2, 1.65, -5.4, 6.4, 2.9],
    ];
    const mistLimit = isUltra ? mistSpecs.length : 6;
    for (let i = 0; i < mistLimit; i++) {
        const [baseX, baseY, baseZ, sw, sh] = mistSpecs[i];
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({
            map: mistTex,
            transparent: true,
            opacity: 0.24,
            depthWrite: false,
        }));
        sp.position.set(baseX, baseY, baseZ);
        sp.scale.set(sw, sh, 1);
        root.add(sp);
        mistSprites.push({ sp, baseX, baseZ, speed: 0.16 + (i % 4) * 0.06, phase: i * 1.37 });
    }

    // 远雾中沿真实 S 弯缓缓划过的柔羽化双束车灯（柔和椭圆路面反光池 + HDR 车灯核心，告别硬边三角纸片！）
    const ink = finishNightArchitecture(root, { house, shelter, shrine }, isUltra);
    finishNightStreet(root, {
        busPost, phoneBooth, mirrorPost, sideCabinet, noticeBoard, vending, cedars, cedarSpecs, house,
    }, ink, mountainRoadCenterX, isUltra);

    const carRig = new THREE.Group();
    const rollWheels = mountNightDelivery(carRig, isUltra);
    const beamLight = new THREE.PointLight(0xfff1cf, 0, 11.5, 1.65);
    beamLight.position.set(0, 0.65, 1.4);
    carRig.add(beamLight);
    const glowTex = createSoftGlowTexture('rgba(255,244,210,0.92)', 'rgba(255,215,140,0)');
    const hlSprites = [];
    for (const sx of [-0.56, 0.56]) {
        const hl = new THREE.Sprite(new THREE.SpriteMaterial({
            map: glowTex,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        }));
        hl.position.set(sx, 0.535, 0.082);
        hl.scale.set(0.86, 0.86, 1);
        carRig.add(hl);
        hlSprites.push(hl);
    }
    carRig.position.set(mountainRoadCenterX(-7.2) + 0.58, 0.05, -7.2);
    root.add(carRig);

    carRig.userData.noMerge = true;
    for (const c of cedars) {
        if (c.userData.foliage) c.userData.foliage.userData.noMerge = true;
    }
    optimizeStaticDrawCalls(root);

    const shelterLight = shelter.userData.shelterLight;
    const fluoTubeMat = shelter.userData.fluoTubeMat;
    const winSpillLight = house.userData.winSpillLight;
    const lanternGlow = shrine.userData.lanternGlow;
    let lastStopKey = '';

    return {
        id: 'nightstop',
        root,
        isLight: false,
        bgColor: 0x0c0e13,
        fog: new THREE.Fog(0x192330, 15, 52),
        envMood: 'night',
        exposure: 1.18,
        defaultOutline: false,
        outlineOpts: { color: 0x0b0e14, opacity: 0.24, threshold: 28 },
        fov: 27.25,
        orbitDist: 27.5,
        orbitHeight: 15.6,
        initialOrbitAngle: 0.72,
        postFx: {
            aoRadius: 0.56,
            aoBias: 0.020,
            aoStrength: 0.90,
            bloomStrength: 0.54,
            bloomThreshold: 1.18,
            vignette: 0.49,
            warmth: -0.25,
            saturation: 0.90,
            contrast: 1.07,
        },
        shots: [
            // 0: 长焦悬浮雾夜微缩全景（高角俯瞰浓雾山道、疏朗深绿杉林、湿润反光公路与孤岛灯火，复刻 frame_011！）
            { pos: [16.6, 17.04, 25.6], target: [-0.51, 1, -0.08] },
            // 1: 主歌路边高视（双排路灯 + 红顶小祠堂 + S 弯湿润 30 标线 + 石垣与日本杉林，复刻 frame_016！）
            { pos: [6.28, 8.72, 18.84], target: [-0.82, 2.27, -0.45] },
            // 2: 副歌近景特写（贴近「旧道入口」候车亭：真 3D 波浪镀锌顶 + 熊野町电线杆 + 写实内凹贩卖机 + 站牌 + 电话亭，复刻 frame_013/014！）
            { pos: [4.86, 2.91, 0.49], target: [-2.08, 1.41, -1.24], macro: true },
            // 3: 间奏后侧俯视（绿框公衆電話 + 1F 暖窗枯枝树 + 自行车 + 远雾双街灯 + 石垣小鸟居，复刻 frame_015！）
            { pos: [-5.31, 6.51, -17.48], target: [-1.67, 1.96, -2.61] },
        ],
        updateDiegetic(meta) {
            const title = meta && meta.diegeticEnabled && meta.title ? meta.title : '旧道入口';
            const accent = (meta && meta.accentHex) || '#234f36';
            const key = `${title}|${accent}`;
            if (key === lastStopKey) return;
            lastStopKey = key;
            if (typeof busPost.userData.updateStation === 'function') {
                busPost.userData.updateStation(title, accent);
            }
            if (typeof shelter.userData.updateFascia === 'function') {
                shelter.userData.updateFascia(title);
            }
            if (vending.userData.glowLight && meta && meta.accentHex) {
                const tint = new THREE.Color('#eef4ff').lerp(new THREE.Color(meta.accentHex), 0.14);
                vending.userData.glowLight.color.copy(tint);
            }
        },
        update(frame) {
            const t = frame.time || 0;
            const bass = frame.audioBass || 0;

            // 1. 候车亭老旧荧光灯管电压呼吸 + 偶发瞬闪，同步调制灯管 HDR 亮度与点光
            const flicker = Math.sin(t * 27.3) * Math.sin(t * 9.1) > 0.94 ? 0.42 : 1.0;
            if (shelterLight) shelterLight.intensity = (5.06 + bass * 1.08) * flicker;
            if (fluoTubeMat) fluoTubeMat.color.setRGB(2.45 * flicker, 2.30 * flicker, 1.90 * flicker);
            if (winSpillLight) winSpillLight.intensity = 5.0 + Math.sin(t * 1.1) * 0.38 + bass * 1.2;
            if (lanternGlow) lanternGlow.material.opacity = 0.66 + Math.sin(t * 6.4) * 0.08 + Math.cos(t * 11.2) * 0.05;
            if (vending.userData.glowLight) {
                vending.userData.glowLight.intensity = 3.45 + Math.sin(t * 2.2) * 0.19 + bass * 0.54;
            }

            // 2. 细斜夜雨丝持续均匀下落（平滑循环于 y ∈ [0.15, 4.8]）
            const rPos = rainRig.lines.geometry.attributes.position.array;
            const rSeeds = rainRig.seeds;
            const fallSpeed = 6.8;
            for (let i = 0; i < rainRig.count; i++) {
                const bx = rSeeds[i * 4];
                const by0 = rSeeds[i * 4 + 1];
                const bz = rSeeds[i * 4 + 2];
                const len = rSeeds[i * 4 + 3];
                const y = 4.8 - (((4.8 - by0) + t * fallSpeed) % 4.65);
                const o = i * 6;
                rPos[o] = bx;
                rPos[o + 1] = y;
                rPos[o + 2] = bz;
                rPos[o + 3] = bx + 0.032;
                rPos[o + 4] = y - len;
                rPos[o + 5] = bz + 0.014;
            }
            rainRig.lines.geometry.attributes.position.needsUpdate = true;

            // 3. 多层缭绕山雾轻缓飘移
            for (const m of mistSprites) {
                m.sp.position.x = m.baseX + Math.sin(t * m.speed + m.phase) * 1.05;
                m.sp.position.z = m.baseZ + Math.cos(t * m.speed * 0.7 + m.phase) * 0.72;
                m.sp.material.opacity = 0.22 + Math.sin(t * 0.50 + m.phase) * 0.06;
            }

            // 4. 车灯、轮胎和湿路接触随同一车身坐标推进，空场时清除投影。
            curvedRoad.userData.rainTime.value = t;
            const cycle = ((t + 4.1) * 0.045) % 1.0;
            if (cycle < 0.42) {
                const u = cycle / 0.42;
                const env = Math.sin(u * Math.PI);
                const cz = -6.64 + u * 15.74;
                carRig.visible = true;
                const cx = mountainRoadCenterX(cz) + 0.81;
                const dx = mountainRoadCenterX(cz + 0.25) - mountainRoadCenterX(cz - 0.25);
                carRig.position.set(cx, 0.05, cz);
                carRig.rotation.y = Math.atan2(dx, 0.5);
                curvedRoad.userData.vanPose.set(cx, cz, Math.sin(carRig.rotation.y), Math.cos(carRig.rotation.y));
                rollWheels(cz);
                const visible = Math.min(1, Math.max(0, (5.75 - Math.abs(cz)) * 1.6));
                beamLight.intensity = env * visible * (10.0 + bass * 3.5);
                for (const s of hlSprites) s.material.opacity = env * visible * 0.44;
            } else {
                carRig.visible = false;
                curvedRoad.userData.vanPose.set(0, 0, 0, 0);
                beamLight.intensity = 0;
                for (const s of hlSprites) s.material.opacity = 0;
            }

            // 5. 日本杉林微风轻晃
            cedars.forEach((c, i) => {
                if (c.userData.foliage) {
                    c.userData.foliage.rotation.z = Math.sin(t * 0.85 + i * 1.2) * (0.016 + bass * 0.011);
                }
            });
        },
    };
}
