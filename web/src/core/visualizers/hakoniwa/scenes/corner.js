/* ============================================================
 * hakoniwa/scenes/corner.js — 「街角杂货 · 山田酒店」等距像素手办微缩盒
 *
 * 视觉路线：等距微距低 FOV + NearestFilter 锐利像素图文贴图 + 清晰统一钢笔描边
 * 游戏资产级组装（全部核心建筑/车辆/道具均由 assets/cornerAssets.js 独立提供）：
 *   - 街角两层「山田酒店」：红白斜撑雨棚（酒・たばこ）、卷帘门、活体翻牌「営業中 / 休業中」、
 *     高密度侧巷张贴墙（防犯カメラ/危険/黒い猫/禁煙）+ 3D 壁挂监控 + 雨水管 + 空调顶小盆栽
 *   - 顶楼精密设备：支架蓄水箱 + 双空调外机 + 绿浇水壶 + 随节拍点头张望的小乌鸦
 *   - 侧巷微缩集群：「アオ/お茶」贩卖机(顶堆柑橘箱与酒瓶黄箱) + 双孔回收箱与散落绿瓶 +
 *     2×2 扭蛋机阵列(内置36颗3D扭蛋球+趴睡摇尾黑猫+粉兔玩偶) + 「みどり歯科」黄黑警示电线杆
 *   - 店门前生活堆头：SAKURA 红黄蓝酒箱阵列 + 一升清酒瓶 + 立式红箍烟灰桶 + 灭火器 + 纸箱
 *   - 街道主角：东京彩绘花卉井盖 + 「押ボタン式」带遮光罩节拍红绿灯 + 昭和黄色「ことり」方盒出租车
 * ============================================================ */
import { THREE } from '../threeRef.js';
import { attachOutlinesToGroup, optimizeStaticDrawCalls } from '../engine.js';
import {
    createAsphaltTextures,
    createSidewalkTextures,
    createTactileTexture,
    createShopFasciaTexture,
    drawShopFasciaCanvas,
    createAwningTexture,
    createShutterTexture,
    createOpenPlaqueTexture,
    drawOpenPlaqueCanvas,
    createVerticalSignTexture,
    createCornerAlleyWallTexture,
    createTabacoSignTexture,
} from '../textures/signAtlas.js';
import {
    buildDioramaBase,
    buildACUnit,
    buildRecessedWindow,
    buildTrafficCone,
    buildPedestrianRail,
    buildCatenaryWires,
} from '../props/streetProps.js';
import { resetSceneMaterialCache } from '../textures/materialLibrary.js';
import {
    createShowaTaxiAsset,
    createGachaponBankAsset,
    createCornerVendingAsset,
    createRecyclingBinAsset,
    createSakeCratesAndClutterAsset,
    createPedestrianSignalAsset,
    createRooftopEquipmentAsset,
    createCornerAlleyPoleAsset,
    createFloralManholeAsset,
} from '../assets/cornerAssets.js';

export function buildCornerScene(opts = {}) {
    resetSceneMaterialCache('corner');
    const root = new THREE.Group();
    root.name = 'scene_hakoniwa_corner';
    const isUltra = opts.density !== 'standard';

    /* ==================== 1. 轻盈高明度像素插画风日光布光（微薰衣草柔紫暗部！） ==================== */
    const hemi = new THREE.HemisphereLight(0xf8f8ff, 0x9e97ba, 1.56);
    root.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff9f0, 2.05);
    sun.position.set(9.5, 16, 11.5);
    sun.castShadow = true;
    sun.shadow.camera.left = -8.5;
    sun.shadow.camera.right = 8.5;
    sun.shadow.camera.top = 8.5;
    sun.shadow.camera.bottom = -8.5;
    sun.shadow.bias = -0.0005;
    root.add(sun);

    const rim = new THREE.DirectionalLight(0xd2def6, 0.68);
    rim.position.set(-10, 8, -8);
    root.add(rim);

    /* ==================== 2. 紧凑 9.8×9.8m 街角底座 + 斑马线 + 盲道 + 彩绘井盖 ==================== */
    const slab = buildDioramaBase({
        width: 9.8,
        depth: 9.8,
        thickness: 0.66,
        topColor: 0x767884,
        sideColor: 0x8d8d98,
        trimColor: 0x5c5d68,
    });
    root.add(slab);

    const roadTex = createAsphaltTextures({
        pixel: true,
        wet: false,
        crosswalk: true,
        roadText: '止まれ',
        textX: 0.36,
        textY: 0.89,
        textScale: 0.08,
        seed: 7744,
    });
    const roadMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(9.74, 9.74),
        new THREE.MeshStandardMaterial({ map: roadTex.map, roughness: 0.88 })
    );
    roadMesh.rotation.x = -Math.PI / 2;
    roadMesh.position.y = 0.008;
    roadMesh.receiveShadow = true;
    roadMesh.userData.noOutline = true;
    root.add(roadMesh);

    const swTex = createSidewalkTextures({ base: '#d9d8df', pixel: true, grid: 8, repeat: [2, 2], seed: 108 });
    const sidewalk = new THREE.Mesh(
        new THREE.BoxGeometry(6.05, 0.14, 6.45),
        new THREE.MeshStandardMaterial({ map: swTex.map, roughness: 0.84 })
    );
    sidewalk.position.set(-1.62, 0.07, -1.32);
    sidewalk.receiveShadow = true;
    root.add(sidewalk);

    // 亮黄色盲道长带（人行道右缘与拐角点砖）
    const tactileMat = new THREE.MeshStandardMaterial({ map: createTactileTexture(true), roughness: 0.68 });
    const tactileStrip = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.018, 5.45), tactileMat);
    tactileStrip.position.set(1.06, 0.148, -1.25);
    tactileStrip.userData.noOutline = true;
    const tactileCorner = new THREE.Mesh(new THREE.BoxGeometry(1.10, 0.018, 0.42), tactileMat);
    tactileCorner.position.set(0.32, 0.148, 1.56);
    tactileCorner.userData.noOutline = true;
    root.add(tactileStrip, tactileCorner);

    // 东京彩绘花卉井盖资产
    const manhole = createFloralManholeAsset();
    manhole.position.set(-1.65, 0.01, 3.05);
    root.add(manhole);

    /* ==================== 3. 街角两层主角建筑：「山田酒店」 ==================== */
    const shop = new THREE.Group();
    shop.name = 'asset_yamada_saketen';
    shop.position.set(-1.92, 0.14, -1.78);
    const shopW = 3.75;
    const shopH = 4.95;
    const shopD = 3.85;

    const wallMat = new THREE.MeshStandardMaterial({ color: 0xe6e3dc, roughness: 0.82 });
    const alleyWallMat = new THREE.MeshStandardMaterial({ map: createCornerAlleyWallTexture(), roughness: 0.84 });
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0xc8c7ce, roughness: 0.86 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x454b58, roughness: 0.5, metalness: 0.6 });

    // +X 侧巷面采用高密度海报/涂鸦/警示牌像素壁画纹理！
    const building = new THREE.Mesh(
        new THREE.BoxGeometry(shopW, shopH, shopD),
        [alleyWallMat, wallMat, wallMat, wallMat, wallMat, wallMat]
    );
    building.position.y = shopH * 0.5;
    building.castShadow = true;
    building.receiveShadow = true;
    shop.add(building);

    // 墙面楼层腰线压条 + 侧巷垂直白雨水管 + 3D 挂墙安防监控摄像头
    const beltTrim = new THREE.Mesh(new THREE.BoxGeometry(shopW + 0.06, 0.10, shopD + 0.06), concreteMat);
    beltTrim.position.y = 3.12;
    const drainPipe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.042, 0.042, shopH - 0.12, 8),
        new THREE.MeshStandardMaterial({ color: 0xd8dce2, roughness: 0.52 })
    );
    drainPipe.position.set(shopW * 0.5 + 0.055, shopH * 0.5, -shopD * 0.5 + 0.24);
    const cctvBody = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.11, 0.12),
        new THREE.MeshStandardMaterial({ color: 0xe2e6ee, roughness: 0.36 })
    );
    cctvBody.position.set(shopW * 0.5 + 0.15, 4.35, 1.38);
    cctvBody.rotation.set(0.18, -0.35, -0.24);
    const cctvLens = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.06, 8), new THREE.MeshStandardMaterial({ color: 0x1a1d24 }));
    cctvLens.rotation.z = Math.PI / 2;
    cctvLens.position.set(shopW * 0.5 + 0.28, 4.32, 1.42);
    shop.add(beltTrim, drainPipe, cctvBody, cctvLens);

    // 左侧面二楼内凹磨砂拉窗（增加非正面观赏完整度）
    const leftWin = buildRecessedWindow({ width: 1.24, height: 0.96, lit: true, litColor: 0xfff0cc, litIntensity: 0.35 });
    leftWin.rotation.y = -Math.PI / 2;
    leftWin.position.set(-shopW * 0.5 - 0.02, 4.02, 0.18);
    shop.add(leftWin);

    // 女儿墙围边 + 屋顶平台底面 + 压顶线脚
    const roofFloor = new THREE.Mesh(new THREE.BoxGeometry(shopW - 0.24, 0.06, shopD - 0.24), concreteMat);
    roofFloor.position.y = shopH + 0.03;
    shop.add(roofFloor);
    const paraH = 0.42;
    const pFront = new THREE.Mesh(new THREE.BoxGeometry(shopW, paraH, 0.16), wallMat);
    pFront.position.set(0, shopH + paraH * 0.5, shopD * 0.5 - 0.08);
    const pBack = new THREE.Mesh(new THREE.BoxGeometry(shopW, paraH, 0.16), wallMat);
    pBack.position.set(0, shopH + paraH * 0.5, -shopD * 0.5 + 0.08);
    const pLeft = new THREE.Mesh(new THREE.BoxGeometry(0.16, paraH, shopD), wallMat);
    pLeft.position.set(-shopW * 0.5 + 0.08, shopH + paraH * 0.5, 0);
    const pRight = new THREE.Mesh(new THREE.BoxGeometry(0.16, paraH, shopD), wallMat);
    pRight.position.set(shopW * 0.5 - 0.08, shopH + paraH * 0.5, 0);
    shop.add(pFront, pBack, pLeft, pRight);

    // 前立面（+Z）：像素店招「山田酒店」+ 红白斜撑雨棚 + 铁卷帘门 + 活体联动翻牌「営業中 / 休業中」
    const fasciaTex = createShopFasciaTexture('山田酒店', 'EST. 1953 · SAKE & TOBACCO');
    const fascia = new THREE.Mesh(
        new THREE.BoxGeometry(3.32, 0.78, 0.15),
        new THREE.MeshStandardMaterial({ map: fasciaTex, roughness: 0.55 })
    );
    fascia.position.set(0, 4.02, shopD * 0.5 + 0.08);
    fascia.castShadow = true;
    shop.add(fascia);

    // 标志性酒红色斜撑遮阳雨棚（酒・たばこ）+ 棚沿挡水边
    const awningTex = createAwningTexture('酒・たばこ', 'YAMADA SAKETEN · TEL 3785-0815');
    const awningSlope = new THREE.Mesh(
        new THREE.BoxGeometry(3.42, 0.09, 1.40),
        new THREE.MeshStandardMaterial({ map: awningTex, roughness: 0.64 })
    );
    awningSlope.position.set(0, 3.16, shopD * 0.5 + 0.62);
    awningSlope.rotation.x = 0.42;
    awningSlope.castShadow = true;
    shop.add(awningSlope);
    for (const sx of [-1.52, 0, 1.52]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.048, 1.25), steelMat);
        arm.position.set(sx, 2.86, shopD * 0.5 + 0.55);
        arm.rotation.x = -0.35;
        shop.add(arm);
    }

    // 凹入式铁卷帘门 + 顶部卷帘盒 + 门口红色「たばこ」立式小灯箱
    const shutterBox = new THREE.Mesh(new THREE.BoxGeometry(2.78, 0.28, 0.24), concreteMat);
    shutterBox.position.set(0, 2.78, shopD * 0.5 + 0.06);
    const shutter = new THREE.Mesh(
        new THREE.BoxGeometry(2.64, 2.66, 0.08),
        new THREE.MeshStandardMaterial({ map: createShutterTexture(), roughness: 0.62, metalness: 0.25 })
    );
    shutter.position.set(0, 1.33, shopD * 0.5 - 0.02);
    shop.add(shutterBox, shutter);

    // 右侧竖招「酒 やまだ」
    const sideBlade = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 1.95, 0.48),
        new THREE.MeshStandardMaterial({
            map: createVerticalSignTexture({ text: 'やまだ', badgeText: '酒', headerBg: '#a62a2a', bg: '#f5f1e6', fg: '#2b2f3a', pixel: true }),
            roughness: 0.54,
        })
    );
    sideBlade.position.set(shopW * 0.5 + 0.08, 3.08, shopD * 0.5 - 0.22);
    shop.add(sideBlade);

    // 活体联动木牌：「営業中 / 休業中」+ 卷帘门右侧红底小牌「たばこ」（复刻 frame_001.jpg！）
    const plaqueTex = createOpenPlaqueTexture(true);
    const openPlaque = new THREE.Mesh(
        new THREE.BoxGeometry(0.34, 0.88, 0.045),
        new THREE.MeshStandardMaterial({ map: plaqueTex, roughness: 0.60 })
    );
    openPlaque.position.set(-1.55, 1.48, shopD * 0.5 + 0.06);
    const tabacoSign = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.78, 0.04),
        new THREE.MeshStandardMaterial({ map: createTabacoSignTexture(), roughness: 0.52 })
    );
    tabacoSign.position.set(1.56, 1.38, shopD * 0.5 + 0.06);
    shop.add(openPlaque, tabacoSign);

    /* ==================== 4. 顶楼精密设备资产（蓄水箱 + 双空调 + 浇水壶 + 小乌鸦） ==================== */
    const roofEq = createRooftopEquipmentAsset();
    roofEq.position.set(0, shopH + 0.02, 0);
    shop.add(roofEq);

    /* ==================== 5. 侧巷（+X）：壁挂空调(顶放小盆栽) + 贩卖机 + 扭蛋机黑猫 + 回收箱 ==================== */
    const wallAc = buildACUnit({ wallMount: true });
    wallAc.rotation.y = Math.PI / 2;
    wallAc.position.set(shopW * 0.5 + 0.18, 3.55, -0.58);
    shop.add(wallAc);

    // 空调外机顶上坐着一盆微型多肉小盆栽
    const miniPot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.085, 0.065, 0.12, 8),
        new THREE.MeshStandardMaterial({ color: 0xc26e48, roughness: 0.80 })
    );
    miniPot.position.set(shopW * 0.5 + 0.22, 3.91, -0.58);
    const miniSucculent = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.085, 0),
        new THREE.MeshStandardMaterial({ color: 0x4f9456, roughness: 0.72 })
    );
    miniSucculent.position.set(shopW * 0.5 + 0.22, 4.01, -0.58);
    shop.add(miniPot, miniSucculent);

    // 街角像素专属贩卖机（「アオ/お茶」+ 顶堆柑橘箱与酒瓶黄箱）
    const cornerVend = createCornerVendingAsset();
    cornerVend.rotation.y = Math.PI / 2;
    cornerVend.position.set(shopW * 0.5 + 0.34, 0, 0.68);
    shop.add(cornerVend);

    // 双孔分类回收箱 + 散落空绿瓶
    const recycleBin = createRecyclingBinAsset();
    recycleBin.rotation.y = Math.PI / 2;
    recycleBin.position.set(shopW * 0.5 + 0.28, 0, 1.54);
    shop.add(recycleBin);

    // 3×2 六联扭蛋机阵列 + 54 颗 3D 扭蛋球 + 趴睡黑猫与兔耳玩偶！
    const gachaBank = createGachaponBankAsset();
    gachaBank.position.set(shopW * 0.5 + 0.30, 0, -0.78);
    shop.add(gachaBank);

    /* ==================== 6. 店门前生活堆头资产 + 红白护栏 + 交通锥 ==================== */
    const clutter = createSakeCratesAndClutterAsset();
    clutter.position.set(0, 0, shopD * 0.5 + 0.42);
    shop.add(clutter);

    const frontBarrier = buildPedestrianRail(1.92, { height: 0.72, redWhite: true });
    frontBarrier.position.set(-0.68, 0, shopD * 0.5 + 1.24);
    shop.add(frontBarrier);

    root.add(shop);

    const cone1 = buildTrafficCone();
    cone1.position.set(-3.18, 0.01, 2.38);
    const cone2 = buildTrafficCone();
    cone2.position.set(-1.45, 0.01, 2.38);
    const coneBar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.024, 0.024, 1.78, 6),
        new THREE.MeshStandardMaterial({ color: 0xe6be2e, roughness: 0.5 })
    );
    coneBar.rotation.z = Math.PI / 2;
    coneBar.position.set(-2.32, 0.45, 2.38);
    root.add(cone1, cone2, coneBar);

    /* ==================== 7. 行人信号灯资产 + 黄黑警示电线杆资产 + 黄色「ことり」出租车 ==================== */
    const pedSignal = createPedestrianSignalAsset();
    pedSignal.position.set(0.95, 0.14, 1.68);
    root.add(pedSignal);

    // 街角两枚黄黑防撞桩
    for (const bx of [-0.08, 0.52]) {
        const bollard = new THREE.Mesh(
            new THREE.CylinderGeometry(0.055, 0.065, 0.72, 8),
            new THREE.MeshStandardMaterial({ color: 0xe6bf2e, roughness: 0.5 })
        );
        bollard.position.set(bx, 0.14 + 0.36, 1.65);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.18, 8), new THREE.MeshStandardMaterial({ color: 0x202228 }));
        cap.position.set(bx, 0.14 + 0.54, 1.65);
        root.add(bollard, cap);
    }

    // 路缘石边两块铸铁排水沟铁箅子（复刻 frame_001.jpg 路边微缩细节！）
    const grateMat = new THREE.MeshStandardMaterial({ color: 0x383c44, roughness: 0.72, metalness: 0.45 });
    for (const [gx, gz, rotY] of [[-0.52, 2.12, 0], [1.62, 0.55, Math.PI / 2]]) {
        const grate = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.02, 0.24), grateMat);
        grate.position.set(gx, 0.012, gz);
        grate.rotation.y = rotY;
        root.add(grate);
    }

    // 侧巷黄黑警示电线杆（みどり歯科 + 青葉町 + 配电柜）
    const alleyPole = createCornerAlleyPoleAsset();
    alleyPole.position.set(1.18, 0.14, -3.72);
    root.add(alleyPole);

    const cornerWires = buildCatenaryWires([
        { a: new THREE.Vector3(1.18, 5.95, -3.72), b: new THREE.Vector3(-0.06, 5.05, 0.12), sag: 0.30 },
        { a: new THREE.Vector3(1.18, 5.65, -3.72), b: new THREE.Vector3(-0.06, 4.78, -0.45), sag: 0.25 },
        { a: new THREE.Vector3(1.18, 5.38, -3.72), b: new THREE.Vector3(-0.06, 4.52, -1.20), sag: 0.20 },
    ], { radius: 0.011, color: 0x262832 });
    root.add(cornerWires);

    // 昭和方盒黄色「ことり」出租车资产
    const taxi = createShowaTaxiAsset();
    taxi.position.set(3.12, 0.01, -0.15);
    root.add(taxi);

    if (isUltra) {
        const rightBarrier = buildPedestrianRail(1.55, { height: 0.72, redWhite: true });
        rightBarrier.rotation.y = Math.PI / 2;
        rightBarrier.position.set(1.26, 0.14, -1.05);
        root.add(rightBarrier);
    }

    // 标记所有活体动画与动态贴图节点跳过静态合批
    const crow = roofEq.userData.crow;
    const crowHead = roofEq.userData.crowHead;
    const catTail = gachaBank.userData.catTail;
    const fans = [...(roofEq.userData.fans || [])];
    if (wallAc.userData.fanHub) fans.push(wallAc.userData.fanHub);

    if (crow) crow.userData.noMerge = true;
    if (catTail) catTail.userData.noMerge = true;
    for (const f of fans) f.userData.noMerge = true;
    pedSignal.userData.noMerge = true;
    openPlaque.userData.noMerge = true;
    fascia.userData.noMerge = true;

    // 清晰统一插画风钢笔描边 + 静态合批控制 DrawCall (< 110)
    attachOutlinesToGroup(root, { color: 0x262838, opacity: 0.50, threshold: 22 });
    optimizeStaticDrawCalls(root);

    const { redLampMat, ambLampMat, grnLampMat } = pedSignal.userData.lamps;
    let lastShopKey = '';
    let lastPlaying = true;
    let lightPhase = 0;

    return {
        id: 'corner',
        root,
        isLight: true,
        bgColor: 0xdcdbe5,
        fog: new THREE.Fog(0xdcdbe5, 28, 60),
        envMood: 'pastel',
        exposure: 1.04,
        defaultOutline: true,
        fov: 26, // 近似等距微缩像素插画视角
        orbitDist: 17.5,
        orbitHeight: 11.8,
        initialOrbitAngle: 0.74,
        shots: [
            // 0: 经典等距像素手办全景（完整展示切块底座、山田酒店、侧巷贩卖机扭蛋机黑猫与黄色ことり出租车）
            { pos: [12.4, 11.4, 13.4], target: [-0.15, 2.15, -0.15] },
            // 1: 主歌街角店头中景（红白雨棚 + SAKURA 啤酒箱 + 立式烟灰桶 + 翻牌 + 彩绘井盖）
            { pos: [-5.4, 5.1, 12.6], target: [-1.45, 2.05, -0.35] },
            // 2: 副歌微距特写（侧巷贩卖机柑橘箱、扭蛋机趴睡黑猫、红绿灯与ことり出租车！）
            { pos: [6.4, 3.4, 5.2], target: [0.42, 1.55, -0.75], macro: true },
            // 3: 间奏屋顶俯角（蓄水箱 + 双空调 + 浇水壶 + 屋顶小乌鸦！）
            { pos: [7.2, 9.6, 7.6], target: [-1.45, 4.45, -1.25] },
        ],
        updateDiegetic(meta) {
            const isPlaying = meta ? meta.isPlaying !== false : true;
            if (isPlaying !== lastPlaying) {
                lastPlaying = isPlaying;
                drawOpenPlaqueCanvas(plaqueTex.image, isPlaying);
                plaqueTex.needsUpdate = true;
            }
            const sub = meta && meta.diegeticEnabled && meta.title
                ? `♪ ${meta.title}`
                : 'EST. 1953 · SAKE & TOBACCO';
            if (sub !== lastShopKey) {
                lastShopKey = sub;
                drawShopFasciaCanvas(fasciaTex.image, '山田酒店', sub);
                fasciaTex.needsUpdate = true;
            }
        },
        update(frame) {
            const t = frame.time || 0;
            const bass = frame.audioBass || 0;
            const dt = frame.dt || 0.016;

            // 1. 按音乐节拍每 ~4.5 秒切换行人红绿灯（红 → 绿 → 黄）
            lightPhase += dt * (0.22 + bass * 0.25);
            const st = Math.floor(lightPhase) % 3;
            redLampMat.color.setHex(st === 0 ? 0xff3b30 : 0x3b1614);
            grnLampMat.color.setHex(st === 1 ? 0x38e878 : 0x163b22);
            ambLampMat.color.setHex(st === 2 ? 0xffc436 : 0x3b3014);

            // 2. 屋顶小乌鸦随节拍歪头张望与轻跳
            if (crowHead) {
                crowHead.rotation.y = Math.sin(t * 2.2) * 0.42;
                crowHead.rotation.x = Math.sin(t * 4.4) * 0.14 - bass * 0.22;
            }
            if (crow) {
                crow.position.y = 0.42 + Math.max(0, Math.sin(t * 5.2)) * (0.02 + bass * 0.08);
            }

            // 3. 扭蛋机顶趴睡黑猫尾巴悠闲轻甩
            if (catTail) {
                catTail.rotation.y = 0.42 + Math.sin(t * 1.9) * 0.26;
            }

            // 4. 顶楼与侧墙空调风扇旋转
            for (const f of fans) {
                f.rotation.z -= dt * (3.6 + bass * 4.0);
            }
        },
    };
}
