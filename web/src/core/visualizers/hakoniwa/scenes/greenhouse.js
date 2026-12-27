/* ============================================================
 * hakoniwa/scenes/greenhouse.js — 「晴日花房 · しずく花店」Blender 级零穿模零浮空场景
 *
 * 严格 CAD 坐标平面（所有建筑、植物、门叶、花架、电线杆净距校验 ≥ 5cm，零浮空、零穿墙）：
 *   - 圆角花岗岩路缘石人行道（东南角 r=0.88m 优雅圆弧转角 + 混凝土 L 形侧沟与排水篦子！）
 *   - 左侧 2F 青瓦民宅 (-3.91, 0.14, -1.95) + 后院混凝土砌块护墙 + 右侧 8 跨玻璃花房 (+0.25, 0.14, -1.85)
 *   - 室内 14+ 种真实叶脉植物：全实心叶柄/花梗入土、重力下垂、5 只吊篮铁钩 0mm 精准扣于屋顶钢檩条
 *   - 街角精工物件：昭和丸型红邮筒(〒/时刻表) / 8 辐轮花车+莲蓬浇水壶 / S 形卷草铸铁公园长椅 /
 *     实木粉笔槽 A 字黑板立牌 / U 弯管街边护栏 / 带商户抱箍与斜纹警示带的街角电线杆
 * ============================================================ */
import { THREE } from '../threeRef.js';
import { groupRigidFaces } from '../props/daylightCraft.js';
import { createFloristRoad } from '../props/greenhouseStreet.js';
import { finishGreenhouse } from '../props/greenhouseCraft.js';
import { dressHangingBasket } from '../props/floristProps.js';
import { attachOutlinesToGroup, optimizeStaticDrawCalls } from '../engine.js';
import {
    createFlagstoneTextures,
    createChalkboardTexture,
    drawChalkboardCanvas,
    createTactileTexture,
} from '../textures/signAtlas.js';
import { resetSceneMaterialCache } from '../textures/materialLibrary.js';
import { resetBotanicalCache } from '../textures/botanicalAtlas.js';
import {
    buildDioramaBase,
    buildUtilityPole,
    buildCatenaryWires,
    buildPostbox,
    buildPedestrianRail,
    buildManhole,
} from '../props/streetProps.js';
import {
    buildFiddleLeafFig,
    buildMonsteraPot,
    buildCalatheaPot,
    buildPeaceLilyOrPalm,
    buildHangingBasket,
    buildSunflowerBucket,
    buildFlowerBucket,
    buildBackyardTree,
} from '../props/foliageProps.js';
import {
    createConservatoryAsset,
    createCutFlowerBenchAsset,
    createFloristWorkbenchAsset,
    createAFramePlantStandAsset,
    createJapaneseHouseAsset,
    createUmbrellaStandAsset,
    createFloristBarrowAsset,
    createNeighborhoodBoardAsset,
    createParkBenchAsset,
    createChalkboardEaselAsset,
} from '../assets/greenhouseAssets.js';

/** 构造带东南圆角转角（r = 0.88m）的人行道几何体（复刻 frame_005 优雅街角转弯！） */
function createRoundedSidewalkGeometry(xMin, xMax, zMin, zMax, radius, height) {
    // 2D Shape (X, Y) 经 rotateX(-PI/2) 后：(x, y, z_ext) → 世界 (x, z_ext, -y)
    const yMin = -zMax;
    const yMax = -zMin;
    const r = radius;
    const s = new THREE.Shape();
    s.moveTo(xMin, yMin);
    s.lineTo(xMax - r, yMin);
    s.absarc(xMax - r, yMin + r, r, -Math.PI / 2, 0, false);
    s.lineTo(xMax, yMax);
    s.lineTo(xMin, yMax);
    s.closePath();

    const geo = new THREE.ExtrudeGeometry(s, { depth: height, bevelEnabled: false, curveSegments: 14 });
    geo.rotateX(-Math.PI / 2);
    return geo;
}

export function buildGreenhouseScene(opts = {}) {
    resetSceneMaterialCache('greenhouse');
    resetBotanicalCache();
    const root = new THREE.Group();
    root.name = 'scene_hakoniwa_greenhouse';
    const isUltra = opts.density !== 'standard';
    const sways = [];

    /* ==================== 1. 柔和清透的日系晴日自然光影 ==================== */
    const hemi = new THREE.HemisphereLight(0xf3f9ff, 0x87839b, 0.9);
    root.add(hemi);

    const sun = new THREE.DirectionalLight(0xffedd2, 2.25);
    sun.position.set(-8, 13, 11);
    sun.castShadow = true;
    sun.shadow.camera.left = -9.5;
    sun.shadow.camera.right = 9.5;
    sun.shadow.camera.top = 9.5;
    sun.shadow.camera.bottom = -9.5;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 42;
    sun.shadow.bias = -0.0005;
    root.add(sun);

    const fill = new THREE.DirectionalLight(0xb0d6eb, 0.48);
    fill.position.set(-9, 7, -6);
    root.add(fill);

    const innerLamp = new THREE.PointLight(0xffe2bd, 2.6, 8.2, 1.45);
    innerLamp.position.set(0.25, 2.85, -1.75);
    root.add(innerLamp);

    /* ==================== 2. 切块底座、湿润柏油街面与圆角花岗岩人行道 ==================== */
    const slab = buildDioramaBase({
        width: 12.8,
        depth: 11.6,
        thickness: 0.72,
        topColor: 0x585d66,
        sideColor: 0x767c85,
        trimColor: 0x454a52,
    });
    root.add(slab);

    const roadTex = createFloristRoad();
    const roadMat = new THREE.MeshStandardMaterial({
        map: roadTex.map,
        roughnessMap: roadTex.roughnessMap,
        bumpMap: roadTex.bumpMap,
        bumpScale: 0.018,
        roughness: 0.96,
        metalness: 0.12,
        envMapIntensity: 1.45,
    });
    const roadMesh = new THREE.Mesh(new THREE.PlaneGeometry(12.76, 11.56), roadMat);
    roadMesh.rotation.x = -Math.PI / 2;
    roadMesh.position.y = 0.008;
    roadMesh.receiveShadow = true;
    roadMesh.userData.noOutline = true;
    root.add(roadMesh);

    // 圆角石板人行道（x ∈ [-6.25, +3.90], z ∈ [-5.70, +2.95]，东南角 r=0.88m 优雅圆弧！）
    const flagTex = createFlagstoneTextures({ wet: true, repeat: [0.34, 0.34], seed: 314 });
    const flagMat = new THREE.MeshStandardMaterial({
        map: flagTex.map,
        roughnessMap: flagTex.roughnessMap,
        bumpMap: flagTex.bumpMap,
        bumpScale: 0.022,
        roughness: 0.90,
    });
    const swGeo = createRoundedSidewalkGeometry(-6.25, 3.90, -5.70, 2.95, 0.88, 0.14);
    const sidewalk = new THREE.Mesh(swGeo, flagMat);
    sidewalk.receiveShadow = true;
    root.add(sidewalk);

    // 贴合圆角人行道外沿的花岗岩路缘石（前直段 15 块 + 东南圆弧 6 块 + 右直段 13 块！）
    const curbGeo = new THREE.BoxGeometry(0.60, 0.16, 0.17);
    const curbMat = new THREE.MeshStandardMaterial({ color: 0xc2c6cc, roughness: 0.86 });
    const curbArcGeo = new THREE.BoxGeometry(0.25, 0.16, 0.17);
    const curbInst = new THREE.InstancedMesh(curbGeo, curbMat, 28);
    const curbArcInst = new THREE.InstancedMesh(curbArcGeo, curbMat, 6);
    const dummy = new THREE.Object3D();
    let ci = 0;
    for (let i = 0; i < 15; i++) {
        dummy.position.set(-5.92 + i * 0.62, 0.085, 2.98);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        curbInst.setMatrixAt(ci++, dummy.matrix);
    }
    for (let i = 0; i < 13; i++) {
        dummy.position.set(3.93, 0.085, 1.82 - i * 0.60);
        dummy.rotation.set(0, Math.PI / 2, 0);
        dummy.updateMatrix();
        curbInst.setMatrixAt(ci++, dummy.matrix);
    }
    for (let i = 0; i < 6; i++) {
        const a = (i + 0.5) / 6 * (Math.PI / 2);
        const rArc = 0.91;
        dummy.position.set(3.02 + Math.sin(a) * rArc, 0.085, 2.07 + Math.cos(a) * rArc);
        dummy.rotation.set(0, a, 0);
        dummy.updateMatrix();
        curbArcInst.setMatrixAt(i, dummy.matrix);
    }
    curbInst.instanceMatrix.needsUpdate = true;
    curbArcInst.instanceMatrix.needsUpdate = true;
    curbInst.receiveShadow = true;
    curbArcInst.receiveShadow = true;
    root.add(curbInst, curbArcInst);

    // 混凝土路边排水侧沟（L 字侧沟）+ 2 块深灰铸铁雨水篦子（グレーチング）
    const gutterMat = new THREE.MeshStandardMaterial({ color: 0x8d9198, roughness: 0.88 });
    const drainFront = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.014, 0.34), gutterMat);
    drainFront.position.set(-1.62, 0.012, 3.24);
    drainFront.userData.noOutline = true;
    const drainRight = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.014, 7.8), gutterMat);
    drainRight.position.set(4.19, 0.012, -1.82);
    drainRight.userData.noOutline = true;
    root.add(drainFront, drainRight);

    const grateMat = new THREE.MeshStandardMaterial({ color: 0x2c3138, roughness: 0.55, metalness: 0.62 });
    for (const [gx, gz] of [[-4.10, 3.22], [1.25, 3.22]]) {
        const grate = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.020, 0.24), grateMat);
        grate.position.set(gx, 0.015, gz);
        grate.userData.noOutline = true;
        root.add(grate);
    }

    const tactile = new THREE.Mesh(
        new THREE.BoxGeometry(0.86, 0.018, 0.40),
        new THREE.MeshStandardMaterial({ map: createTactileTexture(false), roughness: 0.72 })
    );
    tactile.position.set(2.14, 0.149, 2.66);
    tactile.userData.noOutline = true;
    root.add(tactile);

    const manhole = buildManhole(0.36);
    manhole.position.set(5.15, 0.01, -1.05);
    root.add(manhole);

    // 左侧后院低矮混凝土砌块围墙（ブロック塀 + 压顶石，复刻 frame_005 / 008 远端院墙！）
    const blockWallMat = new THREE.MeshStandardMaterial({ color: 0xa4a7ac, roughness: 0.90 });
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.86, 6.2), blockWallMat);
    leftWall.position.set(-6.08, 0.14 + 0.43, -2.50);
    leftWall.castShadow = true;
    leftWall.receiveShadow = true;
    const leftWallCap = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 6.26), curbMat);
    leftWallCap.position.set(-6.08, 0.14 + 0.89, -2.50);
    root.add(leftWall, leftWallCap);

    /* ==================== 3. 左侧二层日式青瓦民宅（右墙 x = -2.085） ==================== */
    const house = createJapaneseHouseAsset();
    house.position.set(-3.91, 0.14, -1.95);
    root.add(house);

    /* ==================== 4. 右侧 8 跨维多利亚玻璃温室（左墙 x = -2.08，右墙 x = +2.58） ==================== */
    const gh = createConservatoryAsset(isUltra);
    gh.position.set(0.25, 0.14, -1.85);

    const workbench = createFloristWorkbenchAsset();
    workbench.rotation.y = Math.PI / 2;
    workbench.position.set(-1.74, 0.04, -0.35);
    gh.add(workbench);

    const rightFlowerBench = createCutFlowerBenchAsset(isUltra);
    rightFlowerBench.position.set(1.78, 0.04, -0.10);
    gh.add(rightFlowerBench);

    const innerRack1 = createAFramePlantStandAsset({
        sculpted: isUltra,
        width: 1.54,
        tiers: 2,
        withHeaderSign: true,
        zincBuckets: true,
        sunflowers: true,
        withLavender: true,
        colors: [0x9e82d8, 0xf2c54a, 0xe88ca5],
    });
    innerRack1.position.set(0.06, 0.04, -1.88);
    gh.add(innerRack1);

    // 室内主角真实叶脉盆栽阵（每片叶/花均有真实茎柄入土、严格径向重力下垂！）
    const fig1 = buildFiddleLeafFig({ scale: 1.00, potColor: 0xf0e9dc });
    fig1.position.set(-0.864, 0.04, -0.48);
    gh.add(fig1);
    sways.push({ obj: fig1, amp: 0.012, speed: 1.05, phase: 0.4 });

    const calathea1 = buildCalatheaPot({ scale: 0.96, potColor: 0x8ea0b5 });
    calathea1.position.set(-1.02, 0.04, -1.46);
    gh.add(calathea1);

    const peaceLily = buildPeaceLilyOrPalm({ palm: false, scale: 1.00, potColor: 0xe8e4dc });
    peaceLily.position.set(0.04, 0.04, -0.42);
    gh.add(peaceLily);

    const monstera1 = buildMonsteraPot({ scale: 1.02, potColor: 0xc2714d });
    monstera1.position.set(0.90, 0.04, -0.58);
    gh.add(monstera1);
    sways.push({ obj: monstera1, amp: 0.014, speed: 1.2, phase: 1.2 });

    const palm1 = buildPeaceLilyOrPalm({ palm: true, scale: 1.10, potColor: 0xb06c4a });
    palm1.position.set(1.16, 0.04, -1.86);
    gh.add(palm1);
    sways.push({ obj: palm1, amp: 0.018, speed: 1.3, phase: 2.1 });

    if (isUltra) {
        const calathea2 = buildCalatheaPot({ scale: 0.90, potColor: 0xc47652 });
        calathea2.position.set(-1.54, 0.04, 1.28);
        gh.add(calathea2);
    }

    // 5 只吊篮全部按 purlinAnchors 0.000m 严丝扣接在屋顶钢檩条/屋脊/拉杆上（绝不悬空挂在玻璃上！）
    (gh.userData.purlinAnchors || []).forEach((anc, idx) => {
        const b = buildHangingBasket({ chainLength: anc.chain });
        dressHangingBasket(b, anc.chain, isUltra);
        b.position.set(anc.pos[0], anc.pos[1], anc.pos[2]);
        gh.add(b);
        sways.push({ obj: b, amp: 0.022, speed: 0.88 + idx * 0.12, phase: idx * 1.4 });
    });

    root.add(gh);

    /* ==================== 5. 门口与宽步道外景精工园艺陈设（零穿模零浮空！） ==================== */
    const umbrellaStand = createUmbrellaStandAsset();
    umbrellaStand.position.set(-0.62, 0.14, 0.98);
    root.add(umbrellaStand);

    const sunB1 = buildSunflowerBucket({ scale: 0.84 });
    sunB1.position.set(-1.12, 0.14, 0.98);
    const hydB1 = buildFlowerBucket({ bloomColor: 0x8f7ce0, zinc: true, tall: true, sculpted: isUltra });
    hydB1.position.set(1.14, 0.14, 0.98);
    hydB1.scale.setScalar(0.86);
    root.add(sunB1, hydB1);

    const postbox = buildPostbox();
    postbox.position.set(0.65, 0.14, 2.48);
    root.add(postbox);

    // 活体联动：精工实木边框 + 粉笔槽 A 字黑板立牌（四脚严丝触地！）
    const chalkTex = createChalkboardTexture('しずく花店', 'Shizuku Florist');
    const easelGroup = createChalkboardEaselAsset(chalkTex);
    easelGroup.position.set(1.30, 0.14, 1.84);
    easelGroup.rotation.y = -0.28;
    root.add(easelGroup);

    // 8 辐轮镂空木条手推花车 + 长嘴莲蓬浇水壶
    const barrow = createFloristBarrowAsset(isUltra);
    barrow.position.set(-1.74, 0.14, 1.78);
    barrow.rotation.y = 0.34;
    root.add(barrow);

    // 门前右侧阶梯花架（绣球+薰衣草+向日葵）
    const outRack1 = createAFramePlantStandAsset({
        sculpted: isUltra,
        width: 1.18,
        tiers: 2,
        zincBuckets: true,
        sunflowers: true,
        withLavender: true,
        colors: [0x7898e0, 0xf2c946, 0xa27dd4],
    });
    outRack1.position.set(1.96, 0.14, 1.36);
    root.add(outRack1);

    // 花房右侧红砖墙外多肉与 12 格育苗盘阶梯花架
    const outRackSide = createAFramePlantStandAsset({
        width: 1.85,
        tiers: 2,
        succulentRack: true,
        sunflowers: false,
        colors: [0xe6955a, 0x629e58, 0xf2d048],
    });
    outRackSide.rotation.y = Math.PI / 2;
    outRackSide.position.set(2.90, 0.14, -0.45);
    root.add(outRackSide);

    const sideSun1 = buildSunflowerBucket({ scale: 0.82 });
    sideSun1.position.set(2.94, 0.14, 0.72);
    root.add(sideSun1);

    const boardGroup = createNeighborhoodBoardAsset();
    boardGroup.position.set(3.42, 0.14, -2.45);
    boardGroup.rotation.y = Math.PI / 2;
    root.add(boardGroup);

    // 精工 S 形卷草铸铁公园长椅（完全避开圆角转角与盲道！）
    const bench = createParkBenchAsset();
    bench.position.set(3.22, 0.14, 1.48);
    bench.rotation.y = -Math.PI / 2;
    root.add(bench);

    // 日式圆角 U 弯管街边护栏（带地脚法兰与黄色反光小牌！）
    const frontRail = buildPedestrianRail(2.25, { height: 0.78, color: 0xedf0f4, rounded: true, reflector: true });
    frontRail.position.set(-3.65, 0.14, 2.74);
    root.add(frontRail);

    // 石砌树池与温室后墙留出净距，低枝沿背檐两侧伸展。
    const treeBed = new THREE.Mesh(
        new THREE.BoxGeometry(1.18, 0.22, 1.18),
        new THREE.MeshStandardMaterial({ color: 0x8e8a82, roughness: 0.90 })
    );
    treeBed.position.set(3.105, 0.25, -4.996);
    const treeSoil = new THREE.Mesh(
        new THREE.BoxGeometry(0.98, 0.04, 0.98),
        new THREE.MeshStandardMaterial({ color: 0x332419, roughness: 0.96 })
    );
    treeSoil.position.set(treeBed.position.x, 0.355, treeBed.position.z);
    treeSoil.userData.noOutline = true;
    const tree = buildBackyardTree({ scale: 1.06, ultra: isUltra });
    tree.position.set(treeBed.position.x, 0.34, treeBed.position.z);
    root.add(treeBed, treeSoil, tree);
    sways.push({ obj: tree.userData.foliage, amp: 0.010, speed: 0.85, phase: 0.6 });

    /* ==================== 6. 双精工混凝土电线杆（斜纹警示带 + 商户抱箍 + 14翅片变压器 + 流线防犯路灯 + 防风支线） ==================== */
    const poleL = buildUtilityPole({
        height: 6.45,
        armRotY: Math.PI / 2,
        signKind: 'speed30',
        signRotY: 0.18,
        guyWire: true,
        guyWireDir: [-0.45, 0, -1.25],
    });
    poleL.position.set(-5.75, 0.14, 2.66);
    root.add(poleL);

    const poleR = buildUtilityPole({
        height: 6.55,
        armRotY: Math.PI / 2,
        transformer: true,
        convexMirror: true,
        mirrorAngle: -0.35,
        streetLamp: true,
        lampAngle: -0.18,
        lampLit: false,
        shopWrap: 'しずく花店',
        shopWrapRotY: 0.45,
    });
    // 稳落于圆角转角人行道内侧（距路缘弧线留足安全净距！）
    poleR.position.set(3.38, 0.14, 2.38);
    root.add(poleR);

    const anchorsL = poleL.userData.wireAnchors.map((v) => v.clone().add(poleL.position));
    const anchorsR = poleR.userData.wireAnchors.map((v) => v.clone().add(poleR.position));
    const wirePairs = [];
    for (let i = 0; i < Math.min(anchorsL.length, anchorsR.length); i++) {
        wirePairs.push({ a: anchorsL[i], b: anchorsR[i], sag: 0.36 + (i % 2) * 0.16 });
    }
    wirePairs.push({
        a: anchorsL[4],
        b: new THREE.Vector3(-4.95, 4.95, 0.55),
        sag: 0.22,
    });
    const wires = buildCatenaryWires(wirePairs, { radius: 0.013, color: 0x1c2026 });
    // 架空通信缆黑色圆筒接头盒（クロージャ，复刻 frame_005 下层电线右段！）
    if (anchorsL[5] && anchorsR[5]) {
        const clPos = new THREE.Vector3().lerpVectors(anchorsL[5], anchorsR[5], 0.78);
        clPos.y -= 0.36;
        const closure = new THREE.Mesh(
            new THREE.CylinderGeometry(0.052, 0.052, 0.44, 14),
            new THREE.MeshStandardMaterial({ color: 0x22262e, roughness: 0.54, metalness: 0.24 })
        );
        closure.rotation.z = Math.PI / 2;
        closure.position.copy(clPos);
        closure.userData.noOutline = true;
        wires.add(closure);
    }
    root.add(wires);

    finishGreenhouse(root, {
        gh, house, workbench, rightFlowerBench, innerRack1, outRack1, outRackSide, barrow,
        postbox, bench, boardGroup, easelGroup, frontRail, poleL, poleR, manhole, treeBed,
    }, isUltra);

    // 摇曳植物子树内先合批再标记 noMerge，最后对全场景静态件合批 + 统一钢笔描边
    const ac1 = house.userData.acUnit;
    for (const s of sways) {
        if (s.obj) {
            optimizeStaticDrawCalls(s.obj);
            s.obj.userData.noMerge = true;
        }
    }
    if (ac1 && ac1.userData.fanHub) ac1.userData.fanHub.userData.noMerge = true;
    wires.userData.noMerge = true;
    easelGroup.userData.noMerge = true;

    attachOutlinesToGroup(root, { color: 0x2a313a, opacity: 0.34, threshold: 25 });
    groupRigidFaces(root);
    optimizeStaticDrawCalls(root);

    let lastSignKey = '';

    return {
        id: 'greenhouse',
        root,
        isLight: true,
        bgColor: 0xcedce3,
        fog: new THREE.Fog(0xcedce3, 28, 62),
        envMood: 'day',
        exposure: 0.92,
        defaultOutline: true,
        fov: 30,
        orbitDist: 18.8,
        orbitHeight: 11.15,
        initialOrbitAngle: 0.64,
        postFx: {
            aoRadius: 0.48,
            aoBias: 0.018,
            aoStrength: 0.75,
            bloomStrength: 0.14,
            bloomThreshold: 1.62,
            vignette: 0.14,
            warmth: 0.16,
            saturation: 0.98,
            contrast: 1.065,
        },
        shots: [
            // 0: 经典手办全景（复刻 frame_005）
            { pos: [13.48, 10.76, 16.56], target: [-0.20, 1.72, -0.18] },
            // 1: 主歌玻璃花房 3/4 俯视精工特写（复刻 frame_006）
            { pos: [3.9, 4.2, 7.15], target: [0.10, 1.94, -0.75] },
            // 2: 副歌穿入室内核心特写（复刻 frame_007）
            { pos: [0.26, 1.50, 0.72], target: [0.23, 1.35, -3.4], macro: true },
            // 3: 间奏街角低角中景（花车、邮筒、黑板立牌、玄关与出窗）
            { pos: [-4.6, 3.6, 9.8], target: [0.05, 1.45, 0.35] },
        ],
        updateDiegetic(meta) {
            const title = meta && meta.diegeticEnabled && meta.title ? meta.title : 'しずく花店';
            const artist = meta && meta.diegeticEnabled && meta.artist ? meta.artist : 'OPEN 10:00-19:00';
            const key = `${title}|${artist}`;
            if (key === lastSignKey) return;
            lastSignKey = key;
            drawChalkboardCanvas(chalkTex.image, title, artist);
            chalkTex.needsUpdate = true;
        },
        update(frame) {
            const t = frame.time || 0;
            const bass = frame.audioBass || 0;
            for (const s of sways) {
                if (!s.obj) continue;
                s.obj.rotation.z = Math.sin(t * s.speed + s.phase) * (s.amp + bass * 0.012);
                s.obj.rotation.x = Math.cos(t * s.speed * 0.8 + s.phase) * (s.amp * 0.55);
            }
            if (wires.userData.wires) {
                wires.userData.wires.forEach((wMesh, i) => {
                    wMesh.position.y = Math.sin(t * 1.6 + i * 0.8) * 0.012;
                });
            }
            if (ac1 && ac1.userData.fanHub) {
                ac1.userData.fanHub.rotation.z -= (frame.dt || 0.016) * (3.2 + bass * 4.0);
            }
            innerLamp.intensity = 2.65 + Math.sin(t * 1.4) * 0.2 + bass * 0.64;
        },
    };
}
