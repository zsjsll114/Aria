/* ============================================================
 * hakoniwa/assets/cornerAssets.js — 「街角杂货 · 山田酒店」等距像素手办精工资产包
 *
 * 1:1 精雕复刻参考视频 frame_001..004 每一个微缩质感细节：
 *   1. createPixelACUnitAsset()         — 像素精密空调外机（同心铁丝风网+内扇叶+蓝标贴图，彻底告别纯黑圆洞！）
 *   2. createShowaTaxiAsset()           — 沉稳东京芥末金黄「ことり」昭和方盒出租车（梯形斜角 TAXI 顶灯、
 *                                         像素同心钢圈轮毂、紫蓝反光玻璃+红字「空車」、复古翼子板后视镜、镀铬腰线）
 *   3. createGachaponBankAsset()        — 2×2 四联复古粉彩扭蛋机（48 颗饱满 3D 彩蛋 + 像素角色卡头）+
 *                                         精致蜷睡环尾小黑猫 + 白兔 POP 立牌 + 紫色靠枕
 *   4. createCornerVendingAsset()       — 真内凹柔灰 AO 橱窗「110円 / アオ / お茶」贩卖机（21 瓶印刷日文标签 3D 瓶罐 +
 *                                         像素 ¥110 按钮价签条 + 顶部中空开盖「みかん」橘子箱实装 6 颗橙子 + 9 瓶黄酒箱）
 *   5. createRecyclingBinAsset()        — 斜顶真双孔分类回收箱 + 顶红罐 + 旁立绿玻璃瓶
 *   6. createSakeCratesAndClutterAsset() — 格栅「SAKURA」红黄蓝啤酒箱 + 雕塑清酒瓶 + 真弧面尖叶橡皮树盆栽 +
 *                                         胶带纸箱 + 带软管灭火器 + 光滑 16 面红箍烟灰桶
 *   7. createPedestrianSignalAsset()    — 日本 2 灯像素行人红绿灯（红站立/绿行走小人 + 背面三角牌 + 押ボタン式 + 按钮盒）
 *   8. createRooftopEquipmentAsset()    — 交叉钢架水箱（含爬梯）+ 双精密像素空调 + 屋顶检修口 + 绿长嘴洒水壶 + 小乌鸦
 *   9. createCornerAlleyPoleAsset()     — 14 面光滑黄黑斜纹电线杆 + 「みどり歯科 / 青葉町」6 面竖招 + 禁停圆牌 + 512 电箱
 *  10. createFloralManholeAsset()       — 东京高饱和六瓣彩绘花卉圆形井盖
 * ============================================================ */
import { THREE } from '../threeRef.js';
import {
    createVendingSideTexture,
    createCornerVendingHeaderTexture,
    createCornerVendingLowerTexture,
    createCornerCoinConsoleTexture,
    createCornerVendingBackdropTexture,
    createCornerVendingRailTexture,
    createVendingDrinkLabelTexture,
    createMikanBoxTexture,
    createShippingCartonTexture,
    createMiniSaleSignTexture,
    createSakeCrateTexture,
    createRecyclingBinTexture,
    createGachaponDisplayCardTexture,
    createCornerPosterTexture,
    createPixelACFrontTexture,
    createTaxiDoorTexture,
    createTaxiGlassTexture,
    createTaxiWheelTexture,
    createTaxiPlateTexture,
    createTaxiLanternTexture,
    createTaxiVacantTexture,
    createPedestrianSignalFaceTexture,
    createTrafficSignTexture,
    createVerticalSignTexture,
    createFloralManholeTexture,
    createHazardStripeTexture,
} from '../textures/signAtlas.js';
import { buildContactShadow } from '../textures/materialLibrary.js';

/** 辅助：构建真实有瓶肩与细瓶颈的 3D 微缩玻璃/PET 瓶几何体 */
function createMiniBottleGeometry(radius = 0.030, height = 0.24) {
    const pts = [
        new THREE.Vector2(0.001, 0),
        new THREE.Vector2(radius, 0),
        new THREE.Vector2(radius, height * 0.56),
        new THREE.Vector2(radius * 0.48, height * 0.76),
        new THREE.Vector2(radius * 0.42, height * 0.96),
        new THREE.Vector2(radius * 0.48, height),
        new THREE.Vector2(0.001, height),
    ];
    return new THREE.LatheGeometry(pts, 12);
}

/** 0. 街角像素专属精密空调室外机（同心铁丝风网+扇叶+品牌蓝标贴图 + 钢托架/水泥垫块 + 侧面阀门盒，彻底告别纯黑圆窟窿！） */
export function createPixelACUnitAsset(opts = {}) {
    const g = new THREE.Group();
    const frontMat = new THREE.MeshStandardMaterial({ map: createPixelACFrontTexture(), roughness: 0.52 });
    const sideMat = new THREE.MeshStandardMaterial({ color: 0xd4d0dc, roughness: 0.56 });
    const topMat = new THREE.MeshStandardMaterial({ color: 0xe0dce6, roughness: 0.52 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x3b3e4c, roughness: 0.54, metalness: 0.48 });
    const concMat = new THREE.MeshStandardMaterial({ color: 0x9490a2, roughness: 0.88 });

    // 主机箱 (0.76 × 0.50 × 0.30)，正面 +Z 为精密风网贴图
    const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.76, 0.50, 0.30),
        [sideMat, sideMat, topMat, sideMat, frontMat, sideMat]
    );
    body.position.y = 0.02;
    body.castShadow = true;
    body.receiveShadow = true;
    // 顶部微挑防雨盖板 + 右侧冷媒管阀门护罩
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.79, 0.03, 0.32), topMat);
    lid.position.y = 0.28;
    const valveCover = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.12), sideMat);
    valveCover.position.set(0.40, -0.10, -0.02);
    g.add(body, lid, valveCover);

    if (opts.wallMount) {
        for (const sx of [-0.26, 0.26]) {
            const vArm = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.34, 0.035), steelMat);
            vArm.position.set(sx, -0.26, -0.15);
            const hArm = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.035, 0.32), steelMat);
            hArm.position.set(sx, -0.24, 0.0);
            g.add(vArm, hArm);
        }
    } else {
        for (const sx of [-0.24, 0.24]) {
            const sleeper = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.36), concMat);
            sleeper.position.set(sx, -0.27, 0);
            sleeper.castShadow = true;
            g.add(sleeper);
        }
    }
    return g;
}

/** 1. 昭和方盒芥末金黄出租车（ことり）：沉稳复古黄漆 + 梯形 TAXI 顶灯 + 像素钢圈轮毂 + 红字「空車」+ 翼子板复古后视镜 */
export function createShowaTaxiAsset() {
    const g = new THREE.Group();
    g.name = 'asset_showa_taxi';

    // 复刻 frame_001/004 沉稳温暖的昭和复古芥末金黄（告别刺眼嫩柠檬黄！）
    const yellowMat = new THREE.MeshStandardMaterial({ color: 0xd2a02c, roughness: 0.44, metalness: 0.10 });
    const doorTex = createTaxiDoorTexture();
    const doorMat = new THREE.MeshStandardMaterial({ map: doorTex, roughness: 0.46, metalness: 0.08 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x2c2836, roughness: 0.72, metalness: 0.24 });
    const glassTex = createTaxiGlassTexture();
    const glassMat = new THREE.MeshStandardMaterial({ map: glassTex, roughness: 0.22, metalness: 0.28 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xc8ceda, roughness: 0.32, metalness: 0.72 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x24222c, roughness: 0.90 });
    const wheelFaceMat = new THREE.MeshStandardMaterial({ map: createTaxiWheelTexture(), roughness: 0.56, metalness: 0.22 });

    // 下车身（左右车门带ことり徽章、门缝与防擦条）
    const lower = new THREE.Mesh(
        new THREE.BoxGeometry(1.68, 0.58, 3.64),
        [doorMat, doorMat, yellowMat, trimMat, yellowMat, yellowMat]
    );
    lower.position.y = 0.57;
    lower.castShadow = true;
    lower.receiveShadow = true;
    g.add(lower, buildContactShadow(2.08, 4.18, 0.58));

    // 轮拱黑色包边眉饰 + 深凹黑色轮窝暗腔 + 车轮后橡胶挡泥板（彻底告别车轮直贴平面盒子的积木感！）
    const wellMat = new THREE.MeshStandardMaterial({ color: 0x16141e, roughness: 0.96 });
    for (const sx of [-0.845, 0.845]) {
        for (const sz of [-1.14, 1.14]) {
            const arch = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.14, 0.78), trimMat);
            arch.position.set(sx, 0.56, sz);
            const well = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.38, 0.72), wellMat);
            well.position.set(sx * 0.985, 0.36, sz);
            well.userData.noOutline = true;
            const mudflap = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.03), trimMat);
            mudflap.position.set(sx * 0.90, 0.19, sz - 0.38);
            g.add(arch, well, mudflap);
        }
        // 车侧琥珀色转向示宽小灯
        const sideMarker = new THREE.Mesh(
            new THREE.BoxGeometry(0.03, 0.05, 0.11),
            new THREE.MeshStandardMaterial({ color: 0xec8e1c, emissive: 0xb85e08, emissiveIntensity: 0.22 })
        );
        sideMarker.position.set(sx, 0.62, 1.48);
        g.add(sideMarker);
    }
    const cowlVent = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.02, 0.14), trimMat);
    cowlVent.position.set(0, 0.865, 0.94);
    const hoodCrest = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.10), chromeMat);
    hoodCrest.position.set(0, 0.88, 1.72);
    g.add(cowlVent, hoodCrest);

    // 复刻 frame_001/004 经典方盒昭和出租车比例：略高挺的乘员舱 + 稍直立风挡 + 饱满车轮！
    const cabShape = new THREE.Shape();
    cabShape.moveTo(-1.14, 0.85);
    cabShape.lineTo(0.88, 0.85);
    cabShape.lineTo(0.62, 1.58);
    cabShape.lineTo(-0.96, 1.58);
    cabShape.closePath();
    const cabGeo = new THREE.ExtrudeGeometry(cabShape, { depth: 1.52, bevelEnabled: false });
    cabGeo.translate(0, 0, -0.76);
    cabGeo.rotateY(-Math.PI / 2);
    const cabin = new THREE.Mesh(cabGeo, yellowMat);
    cabin.castShadow = true;
    cabin.receiveShadow = true;
    const hoodRidge = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.035, 0.78), yellowMat);
    hoodRidge.position.set(0, 0.87, 1.38);
    g.add(cabin, hoodRidge);

    // 紫蓝反光风挡（内含隐约白色蕾丝头枕与方向盘剪影，绝不透黄车身！）+ 后窗、侧窗与黄色 B 柱
    const fWin = new THREE.Mesh(new THREE.PlaneGeometry(1.38, 0.66), glassMat);
    fWin.position.set(0, 1.22, 0.76);
    fWin.rotation.x = -0.345;
    fWin.userData.noOutline = true;
    const rWin = new THREE.Mesh(new THREE.PlaneGeometry(1.36, 0.60), glassMat);
    rWin.position.set(0, 1.21, -1.07);
    rWin.rotation.y = Math.PI;
    rWin.rotation.x = -0.245;
    rWin.userData.noOutline = true;
    const sWin = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.52, 1.52), glassMat);
    sWin.position.set(0, 1.23, -0.17);
    const bPillar = new THREE.Mesh(new THREE.BoxGeometry(1.57, 0.56, 0.095), yellowMat);
    bPillar.position.set(0, 1.23, -0.14);
    g.add(fWin, rWin, sWin, bPillar);

    // 双雨刷 + 经典昭和前翼子板复古后视镜（フェンダーミラー）
    for (const sx of [-0.30, 0.24]) {
        const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.024, 0.024), trimMat);
        wiper.position.set(sx, 0.93, 0.86);
        wiper.rotation.z = 0.14;
        g.add(wiper);
    }
    for (const sx of [-0.74, 0.74]) {
        const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.14, 10), trimMat);
        stalk.position.set(sx, 0.92, 1.30);
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.06), trimMat);
        head.position.set(sx, 1.00, 1.30);
        g.add(stalk, head);
    }

    // 挡风玻璃内侧发光像素红字牌「空車」+ 梯形斜角「TAXI」顶灯（复刻 frame_001 经典斜棱顶灯！）+ 鞭状天线
    const vacantMat = new THREE.MeshBasicMaterial({ map: createTaxiVacantTexture() });
    const vacant = new THREE.Mesh(
        new THREE.BoxGeometry(0.30, 0.11, 0.03),
        [trimMat, trimMat, trimMat, trimMat, vacantMat, trimMat]
    );
    vacant.position.set(-0.38, 1.01, 0.80);
    vacant.userData.noOutline = true;

    const lanternTex = createTaxiLanternTexture();
    const lanternFace = new THREE.MeshStandardMaterial({
        map: lanternTex,
        emissiveMap: lanternTex,
        emissive: new THREE.Color(0xffe6a8),
        emissiveIntensity: 0.28,
        roughness: 0.38,
    });
    const lanternPlain = new THREE.MeshStandardMaterial({ color: 0xf4eee0, roughness: 0.44 });
    // 梯形斜切顶灯外壳（前后略倾更显精致，正面贴 TAXI 像素牌）
    const lanternShape = new THREE.Shape();
    lanternShape.moveTo(-0.30, 0);
    lanternShape.lineTo(0.30, 0);
    lanternShape.lineTo(0.22, 0.19);
    lanternShape.lineTo(-0.22, 0.19);
    lanternShape.closePath();
    const lanternBodyGeo = new THREE.ExtrudeGeometry(lanternShape, { depth: 0.22, bevelEnabled: false });
    lanternBodyGeo.translate(0, 0, -0.11);
    const lanternBody = new THREE.Mesh(lanternBodyGeo, lanternPlain);
    lanternBody.position.set(0, 1.59, 0.04);
    const lanternFront = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.15), lanternFace);
    lanternFront.position.set(0, 1.685, 0.154);
    lanternFront.userData.noOutline = true;
    const lanternBack = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.15), lanternFace);
    lanternBack.rotation.y = Math.PI;
    lanternBack.position.set(0, 1.685, -0.074);
    lanternBack.userData.noOutline = true;
    const lanternBase = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.036, 0.26), trimMat);
    lanternBase.position.set(0, 1.585, 0.04);
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.014, 0.56, 8), trimMat);
    antenna.position.set(0.66, 1.82, 0.36);
    g.add(vacant, lanternBody, lanternFront, lanternBack, lanternBase, antenna);

    // 阶梯式防撞黑灰保险杠、精密镀铬横格栅、矩形大灯与绿底白字「品川500 12-34」车牌
    const fBumper = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.20, 0.24), trimMat);
    fBumper.position.set(0, 0.34, 1.84);
    const rBumper = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.20, 0.22), trimMat);
    rBumper.position.set(0, 0.34, -1.84);
    const grilleBg = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.24, 0.05), trimMat);
    grilleBg.position.set(0, 0.59, 1.825);
    for (let i = -2; i <= 2; i++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(0.80, 0.018, 0.065), chromeMat);
        slat.position.set(0, 0.59 + i * 0.042, 1.835);
        g.add(slat);
    }
    const grilleBadge = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.075), yellowMat);
    grilleBadge.position.set(0, 0.59, 1.84);

    const plateMat = new THREE.MeshStandardMaterial({ map: createTaxiPlateTexture(), roughness: 0.44 });
    const plate = new THREE.Mesh(
        new THREE.BoxGeometry(0.44, 0.20, 0.04),
        [trimMat, trimMat, trimMat, trimMat, plateMat, plateMat]
    );
    plate.position.set(0, 0.34, 1.97);
    const rearPlate = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.19, 0.04),
        [trimMat, trimMat, trimMat, trimMat, plateMat, plateMat]
    );
    rearPlate.position.set(0, 0.56, -1.84);
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.28, 10), chromeMat);
    exhaust.rotation.x = Math.PI / 2;
    exhaust.position.set(-0.56, 0.22, -1.88);
    // 保险杠两端亮银防撞包角
    for (const sx of [-0.84, 0.84]) {
        const capF = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.18, 0.26), chromeMat);
        capF.position.set(sx, 0.34, 1.84);
        const capR = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.18, 0.24), chromeMat);
        capR.position.set(sx, 0.34, -1.84);
        g.add(capF, capR);
    }
    g.add(fBumper, rBumper, grilleBg, grilleBadge, plate, rearPlate, exhaust);

    const hlMat = new THREE.MeshStandardMaterial({ color: 0xfef8e4, emissive: 0xffe4a0, emissiveIntensity: 0.34, roughness: 0.22 });
    const blinkMat = new THREE.MeshStandardMaterial({ color: 0xe6881a, emissive: 0xc2640c, emissiveIntensity: 0.24 });
    const tlMat = new THREE.MeshStandardMaterial({ color: 0xc42824, emissive: 0x981816, emissiveIntensity: 0.28 });
    for (const sx of [-0.60, 0.60]) {
        const hlBezel = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.04), chromeMat);
        hlBezel.position.set(sx, 0.59, 1.82);
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.16, 0.06), hlMat);
        hl.position.set(sx, 0.59, 1.83);
        const turn = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.06), blinkMat);
        turn.position.set(sx * 1.16, 0.36, 1.95);
        const tl = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.17, 0.06), tlMat);
        tl.position.set(sx, 0.58, -1.83);
        g.add(hlBezel, hl, turn, tl);
    }

    // 四只厚胎 + 像素立体同心钢圈轮毂贴图（告别纯白大圆片！）
    const wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.24, 16);
    for (const sx of [-0.82, 0.82]) {
        for (const sz of [-1.14, 1.14]) {
            const tire = new THREE.Mesh(wheelGeo, [tireMat, wheelFaceMat, wheelFaceMat]);
            tire.rotation.z = Math.PI / 2;
            tire.position.set(sx, 0.35, sz);
            tire.castShadow = true;
            g.add(tire);
        }
    }

    g.userData.assetMeta = { id: 'showa_taxi', category: 'vehicle', size: [1.76, 1.85, 3.9] };
    return g;
}

/** 2. 2×2 四联复古粉彩扭蛋机（48 颗饱满 3D 彩蛋 + 像素角色卡头）+ 精致蜷睡环尾小黑猫 + 白兔 POP 立牌 + 紫色靠枕！ */
export function createGachaponBankAsset() {
    const g = new THREE.Group();
    g.name = 'asset_gachapon_bank';
    // 复刻 frame_001/004 柔和复古的低荧光粉彩配色（不刺眼更耐看！）
    const specs = [
        { col: 0x5c9ed0, lid: 0x3c7cb4, price: '200円', card: 2, y: 0.00, z: 0.26 },
        { col: 0x62ae78, lid: 0x428858, price: '100円', card: 3, y: 0.00, z: -0.26 },
        { col: 0x68aad8, lid: 0xdc769a, price: '200円', card: 0, y: 0.80, z: 0.26 },
        { col: 0xdcc052, lid: 0xdc769a, price: '300円', card: 1, y: 0.80, z: -0.26 },
    ];

    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xeeeaf2, roughness: 0.46 });
    const darkChuteMat = new THREE.MeshStandardMaterial({ color: 0x221f2c, roughness: 0.84 });
    const clearPaneMat = new THREE.MeshStandardMaterial({
        color: 0xdcecf8,
        transparent: true,
        opacity: 0.18,
        roughness: 0.14,
        depthWrite: false,
    });
    const capsuleGeo = new THREE.SphereGeometry(0.040, 8, 6);
    const capsuleMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.30, metalness: 0.05 });
    const capsules = new THREE.InstancedMesh(capsuleGeo, capsuleMat, 48);
    const dummy = new THREE.Object3D();
    const capCols = [0xe25054, 0xebc036, 0x4a9ee0, 0x56b66c, 0xc872d0, 0xe88038];
    let ci = 0;

    for (const s of specs) {
        const bodyMat = new THREE.MeshStandardMaterial({ color: s.col, roughness: 0.50 });
        const lidMat = new THREE.MeshStandardMaterial({ color: s.lid, roughness: 0.46 });

        const lowerBase = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.34, 0.48), bodyMat);
        lowerBase.position.set(0, s.y + 0.17, s.z);
        lowerBase.castShadow = true;
        lowerBase.receiveShadow = true;

        const backBox = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.42, 0.48), bodyMat);
        backBox.position.set(-0.11, s.y + 0.55, s.z);
        backBox.castShadow = true;

        const topLid = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.06, 0.50), lidMat);
        topLid.position.set(0, s.y + 0.77, s.z);
        topLid.castShadow = true;
        for (const sz of [-0.22, 0.22]) {
            const stile = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.40, 0.04), bodyMat);
            stile.position.set(0.14, s.y + 0.54, s.z + sz);
            g.add(stile);
        }

        const cardTex = createGachaponDisplayCardTexture(s.card, s.price);
        const cardPlane = new THREE.Mesh(
            new THREE.PlaneGeometry(0.38, 0.38),
            new THREE.MeshStandardMaterial({ map: cardTex, roughness: 0.48 })
        );
        cardPlane.rotation.y = Math.PI / 2;
        cardPlane.position.set(0.036, s.y + 0.55, s.z);
        cardPlane.userData.noOutline = true;

        const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.40, 0.38), clearPaneMat);
        frontGlass.rotation.y = Math.PI / 2;
        frontGlass.position.set(0.246, s.y + 0.54, s.z);
        frontGlass.userData.noOutline = true;

        const panelFront = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.28, 0.40), whiteMat);
        panelFront.position.set(0.252, s.y + 0.17, s.z);
        const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.036, 12), whiteMat);
        knob.rotation.z = Math.PI / 2;
        knob.position.set(0.272, s.y + 0.22, s.z);
        const knobBar = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.022, 0.10), darkChuteMat);
        knobBar.position.set(0.288, s.y + 0.22, s.z);
        // 3D 投币缝 + 银色退币小钮（微距级精工感！）
        const coinSlot = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.052, 0.022), darkChuteMat);
        coinSlot.position.set(0.264, s.y + 0.25, s.z + 0.125);
        const retBtn = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.024, 0.024), new THREE.MeshStandardMaterial({ color: 0xbac2d0, roughness: 0.36, metalness: 0.55 }));
        retBtn.position.set(0.266, s.y + 0.19, s.z + 0.125);
        const chute = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.09, 0.16), darkChuteMat);
        chute.position.set(0.255, s.y + 0.08, s.z);

        g.add(lowerBase, backBox, topLid, cardPlane, frontGlass, panelFront, knob, knobBar, coinSlot, retBtn, chute);

        // 12 颗紧密堆叠在展示仓下半部的 3D 彩色扭蛋球（不遮住上方卡通角色头像！）
        for (let k = 0; k < 12; k++) {
            const col = k % 4;
            const layer = Math.floor(k / 4);
            dummy.position.set(
                0.10 + ((k + layer) % 2) * 0.072,
                s.y + 0.38 + layer * 0.060 + ((k % 3) * 0.008),
                s.z - 0.135 + col * 0.090 + (layer % 2) * 0.015
            );
            dummy.updateMatrix();
            capsules.setMatrixAt(ci, dummy.matrix);
            capsules.setColorAt(ci, new THREE.Color(capCols[(ci + k) % capCols.length]));
            ci++;
        }
    }
    capsules.instanceMatrix.needsUpdate = true;
    if (capsules.instanceColor) capsules.instanceColor.needsUpdate = true;
    g.add(capsules, buildContactShadow(0.76, 1.24, 0.50));

    // ★ 顶部精致叙事焦点：蜷睡环尾小黑猫（面朝等距主镜头微笑眯眼，粉耳心+暖黄睡眼+环绕尾一目了然！）+ 白兔 POP 立牌 + 紫色靠枕！
    const cat = new THREE.Group();
    cat.name = 'asset_sleeping_cat';
    cat.position.set(0.02, 1.60, -0.24);
    cat.rotation.y = -0.38;
    const furMat = new THREE.MeshStandardMaterial({ color: 0x262432, roughness: 0.78 });
    const furDarkMat = new THREE.MeshStandardMaterial({ color: 0x1b1924, roughness: 0.84 });
    const pinkInnerMat = new THREE.MeshStandardMaterial({ color: 0xe89ab0, roughness: 0.78 });
    const eyeLineMat = new THREE.MeshBasicMaterial({ color: 0xf4dc78 });

    // 圆润略压扁的猫团躯干 + 微微隆起的背脊与缩起前爪
    const catBody = new THREE.Mesh(new THREE.SphereGeometry(0.145, 14, 10), furMat);
    catBody.scale.set(1.06, 0.64, 1.25);
    catBody.position.set(-0.02, 0.09, -0.02);
    catBody.castShadow = true;
    catBody.userData.noOutline = true;
    for (const pz of [-0.045, 0.045]) {
        const paw = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 6), furDarkMat);
        paw.scale.set(1.3, 0.65, 0.9);
        paw.position.set(0.11, 0.026, 0.06 + pz);
        paw.userData.noOutline = true;
        cat.add(paw);
    }
    // 略微侧歪的猫头 + 立体粉耳心双耳 + 暖黄弧形睡眼 + 小粉鼻
    const catHead = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 10), furMat);
    catHead.scale.set(1.02, 0.90, 1.05);
    catHead.position.set(0.09, 0.14, 0.11);
    catHead.castShadow = true;
    catHead.userData.noOutline = true;
    for (const ez of [-0.062, 0.062]) {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.040, 0.088, 4), furMat);
        ear.position.set(0.09, 0.23, 0.11 + ez);
        ear.rotation.z = -0.14;
        ear.rotation.x = ez > 0 ? 0.16 : -0.16;
        const innerEar = new THREE.Mesh(new THREE.ConeGeometry(0.020, 0.050, 4), pinkInnerMat);
        innerEar.position.set(0.108, 0.222, 0.11 + ez);
        innerEar.rotation.x = ez > 0 ? 0.16 : -0.16;
        cat.add(ear, innerEar);
    }
    for (const ez of [-0.038, 0.038]) {
        const eye = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.014, 0.030), eyeLineMat);
        eye.position.set(0.195, 0.148, 0.11 + ez);
        eye.userData.noOutline = true;
        cat.add(eye);
    }
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.012, 0.016), pinkInnerMat);
    nose.position.set(0.198, 0.128, 0.11);
    nose.userData.noOutline = true;
    // 红丝带项圈 + 亮金小铃铛 + 精致纤细小白猫须 + 身下条纹柔垫（瞬间点亮微缩萌系灵魂！）
    const collar = new THREE.Mesh(
        new THREE.TorusGeometry(0.072, 0.014, 6, 12),
        new THREE.MeshStandardMaterial({ color: 0xc8262a, roughness: 0.48 })
    );
    collar.position.set(0.072, 0.098, 0.088);
    collar.rotation.set(0.32, 0.42, 0.22);
    const bell = new THREE.Mesh(
        new THREE.SphereGeometry(0.022, 8, 6),
        new THREE.MeshStandardMaterial({ color: 0xf4c636, roughness: 0.28, metalness: 0.65 })
    );
    bell.position.set(0.145, 0.082, 0.135);
    bell.userData.noOutline = true;
    const whiskMat = new THREE.MeshBasicMaterial({ color: 0xf4f0ea });
    for (const side of [-1, 1]) {
        for (const wy of [-0.012, 0.008]) {
            const wMesh = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.006, 0.068), whiskMat);
            wMesh.position.set(0.184, 0.128 + wy, 0.11 + side * 0.088);
            wMesh.rotation.x = side * (wy > 0 ? -0.14 : 0.14);
            wMesh.userData.noOutline = true;
            cat.add(wMesh);
        }
    }
    const catMatPad = new THREE.Mesh(
        new THREE.BoxGeometry(0.34, 0.024, 0.36),
        new THREE.MeshStandardMaterial({ color: 0xeee2cc, roughness: 0.90 })
    );
    catMatPad.position.set(0.02, 0.008, -0.02);
    cat.add(collar, bell, catMatPad);
    // 柔和弯曲环绕身侧的黑猫尾（自然摇摆！）
    const tailPivot = new THREE.Group();
    tailPivot.position.set(-0.04, 0.06, -0.16);
    const tailCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.06, 0.02, -0.09),
        new THREE.Vector3(0.14, 0.04, -0.04),
    ]);
    const tailMesh = new THREE.Mesh(new THREE.TubeGeometry(tailCurve, 10, 0.025, 7, false), furDarkMat);
    tailMesh.userData.noOutline = true;
    tailPivot.add(tailMesh);
    cat.add(catBody, catHead, nose, tailPivot);
    g.add(cat);

    // 前排机器顶部可爱的粉耳白兔 POP 玩偶（加粉红小腮红与迷你红蝴蝶结！）+ 紫色软布包
    const bunny = new THREE.Group();
    bunny.position.set(0.10, 1.60, 0.24);
    const whitePlush = new THREE.MeshStandardMaterial({ color: 0xf6f0f4, roughness: 0.78 });
    const bBody = new THREE.Mesh(new THREE.SphereGeometry(0.096, 12, 8), whitePlush);
    bBody.scale.set(0.95, 1.02, 1.0);
    bBody.position.y = 0.096;
    bBody.userData.noOutline = true;
    for (const ez of [-0.042, 0.042]) {
        const bEar = new THREE.Mesh(new THREE.CapsuleGeometry(0.024, 0.11, 4, 8), whitePlush);
        bEar.position.set(0, 0.22, ez);
        const bEarPink = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.08, 0.018), pinkInnerMat);
        bEarPink.position.set(0.02, 0.22, ez);
        bunny.add(bEar, bEarPink);
    }
    for (const ez of [-0.032, 0.032]) {
        const bEye = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.022, 0.022), furDarkMat);
        bEye.position.set(0.092, 0.115, ez);
        const bCheek = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.016, 0.024), pinkInnerMat);
        bCheek.position.set(0.090, 0.094, ez * 1.45);
        bCheek.userData.noOutline = true;
        bunny.add(bEye, bCheek);
    }
    const bBow = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.024, 0.068), new THREE.MeshStandardMaterial({ color: 0xd43848, roughness: 0.56 }));
    bBow.position.set(0.088, 0.056, 0);
    bunny.add(bBody, bBow);

    const pillow = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.14, 0.28),
        new THREE.MeshStandardMaterial({ color: 0x8466b4, roughness: 0.86 })
    );
    pillow.position.set(-0.08, 1.67, 0.30);
    pillow.rotation.y = 0.22;
    g.add(bunny, pillow);

    g.userData.catTail = tailPivot;
    g.userData.assetMeta = { id: 'gachapon_bank', category: 'commercial', size: [0.62, 1.92, 1.08] };
    return g;
}

/** 3. 街角像素专属真内凹柔灰 AO 橱窗贩卖机（21 瓶日文印刷标签 3D 瓶罐 + 像素 ¥110 按钮条 + 中空开盖「みかん」橘子箱实装 6 颗橘子 + 黄酒箱！） */
export function createCornerVendingAsset() {
    const g = new THREE.Group();
    g.name = 'asset_corner_vending';
    const w = 1.02;
    const h = 1.84;
    const d = 0.62;

    const sideTex = createVendingSideTexture();
    const sideMat = new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.52 });
    const whiteBodyMat = new THREE.MeshStandardMaterial({ color: 0xe6e4ec, roughness: 0.50 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xc22a2a, roughness: 0.48 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x201e2c, roughness: 0.72 });
    const shelfMat = new THREE.MeshStandardMaterial({ color: 0x424656, roughness: 0.46, metalness: 0.38 });
    const aluMat = new THREE.MeshStandardMaterial({ color: 0xc8ced8, roughness: 0.32, metalness: 0.72 });

    // 主机身：后实心 + 印刷下半面 + 110円 小熊红顶牌 + 左右立柱框
    const rearShell = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d - 0.12),
        [sideMat, sideMat, whiteBodyMat, whiteBodyMat, whiteBodyMat, whiteBodyMat]
    );
    rearShell.position.set(0, h * 0.5, -0.06);
    rearShell.castShadow = true;
    rearShell.receiveShadow = true;

    const lowerFrontMat = new THREE.MeshStandardMaterial({ map: createCornerVendingLowerTexture(), roughness: 0.50 });
    const lowerFront = new THREE.Mesh(
        new THREE.BoxGeometry(w, 0.68, 0.12),
        [whiteBodyMat, whiteBodyMat, whiteBodyMat, whiteBodyMat, lowerFrontMat, whiteBodyMat]
    );
    lowerFront.position.set(0, 0.34, d * 0.5 - 0.06);
    lowerFront.castShadow = true;

    const headerFaceMat = new THREE.MeshStandardMaterial({ map: createCornerVendingHeaderTexture(), roughness: 0.48 });
    const topBanner = new THREE.Mesh(
        new THREE.BoxGeometry(w, 0.22, 0.12),
        [redMat, redMat, redMat, redMat, headerFaceMat, redMat]
    );
    topBanner.position.set(0, h - 0.11, d * 0.5 - 0.06);
    topBanner.castShadow = true;

    for (const sx of [-1, 1]) {
        const stile = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.94, 0.12), whiteBodyMat);
        stile.position.set(sx * (w * 0.5 - 0.0275), 1.15, d * 0.5 - 0.06);
        g.add(stile);
    }

    // 柔灰烘焙 AO 背板（带三层货架暗影与瓶后接触影，绝不发死白塑料感！）
    const backLit = new THREE.Mesh(
        new THREE.PlaneGeometry(w - 0.11, 0.92),
        new THREE.MeshBasicMaterial({ map: createCornerVendingBackdropTexture() })
    );
    backLit.position.set(0, 1.15, d * 0.5 - 0.116);
    backLit.userData.noOutline = true;
    g.add(rearShell, lowerFront, topBanner, backLit, buildContactShadow(w + 0.26, d + 0.26, 0.50));

    // 21 瓶高清印刷日文标签 3D 迷你饮品（PET 瓶配彩盖 + 铝罐配亮银肩环 + 像素 ¥110 按钮价签条！）
    const petGeo = createMiniBottleGeometry(0.028, 0.172);
    const petLblGeo = new THREE.CylinderGeometry(0.0288, 0.0286, 0.082, 12, 1, true);
    const canGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.118, 12, 1, true);
    const shortCanGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.090, 12, 1, true);
    const canCapGeo = new THREE.CylinderGeometry(0.022, 0.026, 0.014, 12);
    const petCapGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.016, 10);

    const capColors = [0x146c2c, 0xc2121a, 0x1260bc, 0x422614, 0xdf640a, 0xd49a24, 0x181c22, 0x1678d0, 0xe8f2fa, 0x7a1c2e, 0xdcb012, 0x64182a];
    const liquidColors = [0x1e4c1a, 0x260c08, 0xb8d4ea, 0x2a140a, 0xd86c0c, 0xc49430, 0x141010, 0xc4e2f6, 0xd4eaf8, 0x8a5230, 0xdcb418, 0x4a1622];
    const capMats = capColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.36 }));
    const liqMats = liquidColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.26 }));
    const lblMats = Array.from({ length: 12 }, (_, i) => new THREE.MeshStandardMaterial({
        map: createVendingDrinkLabelTexture(i),
        roughness: 0.38,
    }));
    const coldRailMat = new THREE.MeshBasicMaterial({ map: createCornerVendingRailTexture(false) });
    const hotRailMat = new THREE.MeshBasicMaterial({ map: createCornerVendingRailTexture(true) });

    const rows = [
        { sy: 0.745, hot: true, kind: 'short', cols: [3, 6, 5, 3, 11, 6, 9] },
        { sy: 1.045, hot: false, kind: 'can', cols: [1, 7, 10, 4, 2, 0, 1] },
        { sy: 1.335, hot: false, kind: 'pet', cols: [0, 0, 8, 2, 1, 4, 10] },
    ];
    for (const r of rows) {
        const shelf = new THREE.Mesh(new THREE.BoxGeometry(w - 0.12, 0.014, 0.094), shelfMat);
        shelf.position.set(0, r.sy - 0.007, d * 0.5 - 0.072);
        const rail = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.12, 0.056), r.hot ? hotRailMat : coldRailMat);
        rail.position.set(0, r.sy - 0.026, d * 0.5 - 0.016);
        rail.userData.noOutline = true;
        g.add(shelf, rail);

        for (let c = 0; c < 7; c++) {
            const cx = -0.348 + c * 0.116;
            const cz = d * 0.5 - 0.068;
            const vi = r.cols[c];
            if (r.kind === 'pet') {
                const b = new THREE.Mesh(petGeo, liqMats[vi]);
                b.position.set(cx, r.sy, cz);
                b.userData.noOutline = true;
                const lbl = new THREE.Mesh(petLblGeo, lblMats[vi]);
                lbl.position.set(cx, r.sy + 0.064, cz);
                lbl.rotation.y = Math.PI * 0.5;
                lbl.userData.noOutline = true;
                const cap = new THREE.Mesh(petCapGeo, capMats[vi]);
                cap.position.set(cx, r.sy + 0.178, cz);
                cap.userData.noOutline = true;
                g.add(b, lbl, cap);
            } else {
                const isShort = r.kind === 'short';
                const ch = isShort ? 0.090 : 0.118;
                const sScale = isShort ? 0.92 : 1.0;
                const body = new THREE.Mesh(isShort ? shortCanGeo : canGeo, lblMats[vi]);
                body.position.set(cx, r.sy + ch * 0.5, cz);
                body.rotation.y = Math.PI * 0.5;
                body.userData.noOutline = true;
                const topCap = new THREE.Mesh(canCapGeo, aluMat);
                topCap.scale.set(sScale, 1, sScale);
                topCap.position.set(cx, r.sy + ch + 0.006, cz);
                topCap.userData.noOutline = true;
                g.add(body, topCap);
            }
        }
    }

    const glass = new THREE.Mesh(
        new THREE.PlaneGeometry(w - 0.11, 0.92),
        new THREE.MeshBasicMaterial({ color: 0xdcecf8, transparent: true, opacity: 0.08, depthWrite: false })
    );
    glass.position.set(0, 1.15, d * 0.5 - 0.004);
    glass.userData.noOutline = true;
    const pickupHood = new THREE.Mesh(new THREE.BoxGeometry(w - 0.16, 0.024, 0.036), darkMat);
    pickupHood.position.set(0, 0.33, d * 0.5 + 0.012);
    // 3D 凸起投币操作台（正面带高清红字 110 / 银投币口 / 纸币口贴图！）+ 斜推式金属取物口活门
    const coinFaceMat = new THREE.MeshStandardMaterial({ map: createCornerCoinConsoleTexture(), roughness: 0.48 });
    const coinConsole = new THREE.Mesh(
        new THREE.BoxGeometry(0.35, 0.25, 0.028),
        [darkMat, darkMat, darkMat, darkMat, coinFaceMat, darkMat]
    );
    coinConsole.position.set(0.27, 0.50, d * 0.5 + 0.012);
    const pickupFlap = new THREE.Mesh(new THREE.BoxGeometry(w - 0.22, 0.14, 0.018), aluMat);
    pickupFlap.position.set(0, 0.22, d * 0.5 + 0.008);
    pickupFlap.rotation.x = 0.18;
    g.add(glass, pickupHood, coinConsole, pickupFlap);

    // 顶部经典堆头：真 4 壁中空开盖「みかん」橘子纸箱（6 颗饱满橙子带嫩绿柑橘叶实坐箱内！）+ 9 瓶金属盖黄酒箱！
    const cardMat = new THREE.MeshStandardMaterial({ color: 0xc2985e, roughness: 0.90 });
    const cardInMat = new THREE.MeshStandardMaterial({ color: 0x8a6434, roughness: 0.94 });
    const mikanFaceMat = new THREE.MeshStandardMaterial({ map: createMikanBoxTexture(), roughness: 0.88 });
    const mikanGroup = new THREE.Group();
    mikanGroup.position.set(-0.22, h, 0.04);
    mikanGroup.rotation.y = 0.14;
    const mkW = 0.46;
    const mkH = 0.34;
    const mkD = 0.40;
    const wallT = 0.018;
    const mkBottom = new THREE.Mesh(new THREE.BoxGeometry(mkW - 0.02, 0.18, mkD - 0.02), cardInMat);
    mkBottom.position.y = 0.09;
    const mkFront = new THREE.Mesh(
        new THREE.BoxGeometry(mkW, mkH, wallT),
        [cardMat, cardMat, cardMat, cardMat, mikanFaceMat, cardInMat]
    );
    mkFront.position.set(0, mkH * 0.5, mkD * 0.5 - wallT * 0.5);
    mkFront.castShadow = true;
    const mkBack = new THREE.Mesh(new THREE.BoxGeometry(mkW, mkH, wallT), cardMat);
    mkBack.position.set(0, mkH * 0.5, -mkD * 0.5 + wallT * 0.5);
    const mkLeft = new THREE.Mesh(new THREE.BoxGeometry(wallT, mkH, mkD - wallT * 2), cardMat);
    mkLeft.position.set(-mkW * 0.5 + wallT * 0.5, mkH * 0.5, 0);
    const mkRight = new THREE.Mesh(new THREE.BoxGeometry(wallT, mkH, mkD - wallT * 2), cardMat);
    mkRight.position.set(mkW * 0.5 - wallT * 0.5, mkH * 0.5, 0);
    mikanGroup.add(mkBottom, mkFront, mkBack, mkLeft, mkRight);
    // 敞口箱内实坐的 6 颗饱满橙红柑橘（其中 2 颗带翠绿小果蒂叶！）
    const orangeMat = new THREE.MeshStandardMaterial({ color: 0xe87c16, roughness: 0.54 });
    const citrusLeafMat = new THREE.MeshStandardMaterial({ color: 0x388c3e, roughness: 0.58 });
    const fruitCoords = [[-0.12, -0.08, 0.315], [0, -0.09, 0.328], [0.12, -0.07, 0.312], [-0.10, 0.07, 0.326], [0.02, 0.08, 0.336], [0.13, 0.06, 0.318]];
    fruitCoords.forEach(([ox, oz, oy], idx) => {
        const fruit = new THREE.Mesh(new THREE.SphereGeometry(0.060, 10, 8), orangeMat);
        fruit.scale.set(1.0, 0.84, 1.0);
        fruit.position.set(ox, oy, oz);
        fruit.userData.noOutline = true;
        mikanGroup.add(fruit);
        if (idx === 1 || idx === 4) {
            const cLeaf = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.010, 0.022), citrusLeafMat);
            cLeaf.position.set(ox + 0.02, oy + 0.052, oz);
            cLeaf.rotation.z = 0.28;
            cLeaf.userData.noOutline = true;
            mikanGroup.add(cLeaf);
        }
    });
    for (const sx of [-1, 1]) {
        const flap = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.018, 0.39), cardMat);
        flap.position.set(sx * 0.27, 0.37, 0);
        flap.rotation.z = sx > 0 ? 0.54 : -0.54;
        mikanGroup.add(flap);
    }
    g.add(mikanGroup);

    const yelCrateTex = createSakeCrateTexture('#d6aa28', '');
    const yelCrateMat = new THREE.MeshStandardMaterial({ map: yelCrateTex, roughness: 0.58 });
    const yelCrate = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.22, 0.34), yelCrateMat);
    yelCrate.position.set(0.25, h + 0.11, -0.02);
    yelCrate.castShadow = true;
    const botGeo = createMiniBottleGeometry(0.026, 0.24);
    const botMat = new THREE.MeshStandardMaterial({ color: 0x5c3614, roughness: 0.24, metalness: 0.08 });
    const bots = new THREE.InstancedMesh(botGeo, botMat, 9);
    const botCaps = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.014, 0.014, 0.016, 8), aluMat, 9);
    const dummy = new THREE.Object3D();
    let bi = 0;
    for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
            dummy.position.set(0.15 + c * 0.10, h + 0.12, -0.11 + r * 0.095);
            dummy.updateMatrix();
            bots.setMatrixAt(bi, dummy.matrix);
            dummy.position.set(0.15 + c * 0.10, h + 0.362, -0.11 + r * 0.095);
            dummy.updateMatrix();
            botCaps.setMatrixAt(bi, dummy.matrix);
            bi++;
        }
    }
    bots.instanceMatrix.needsUpdate = true;
    botCaps.instanceMatrix.needsUpdate = true;
    g.add(yelCrate, bots, botCaps);

    g.userData.assetMeta = { id: 'corner_vending', category: 'commercial', size: [1.05, 2.26, 0.66] };
    return g;
}

/** 4. 斜顶真双孔分类回收箱（顶放红易拉罐 + 旁立绿玻璃空瓶） */
export function createRecyclingBinAsset() {
    const g = new THREE.Group();
    g.name = 'asset_recycling_bin';
    const frontMat = new THREE.MeshStandardMaterial({ map: createRecyclingBinTexture(), roughness: 0.54 });
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xaeaec8, roughness: 0.58 });
    const holeMat = new THREE.MeshStandardMaterial({ color: 0x1e1c28, roughness: 0.88 });

    const bin = new THREE.Mesh(
        new THREE.BoxGeometry(0.54, 0.72, 0.44),
        [bodyMat, bodyMat, bodyMat, bodyMat, frontMat, bodyMat]
    );
    bin.position.y = 0.36;
    bin.castShadow = true;
    bin.receiveShadow = true;

    const hoodShape = new THREE.Shape();
    hoodShape.moveTo(-0.23, 0);
    hoodShape.lineTo(0.23, 0);
    hoodShape.lineTo(0.23, 0.10);
    hoodShape.lineTo(-0.08, 0.24);
    hoodShape.lineTo(-0.23, 0.24);
    hoodShape.closePath();
    const hoodGeo = new THREE.ExtrudeGeometry(hoodShape, { depth: 0.56, bevelEnabled: false });
    hoodGeo.translate(0, 0, -0.28);
    hoodGeo.rotateY(-Math.PI / 2);
    const hood = new THREE.Mesh(hoodGeo, bodyMat);
    hood.position.y = 0.72;
    hood.castShadow = true;

    const rimRingMat = new THREE.MeshStandardMaterial({ color: 0x363448, roughness: 0.62 });
    for (const hx of [-0.13, 0.13]) {
        const rimRing = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.014, 6, 14), rimRingMat);
        rimRing.position.set(hx, 0.892, 0.088);
        rimRing.rotation.x = Math.PI * 0.5 + 0.43;
        rimRing.userData.noOutline = true;
        const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.03, 14), holeMat);
        hole.position.set(hx, 0.885, 0.08);
        hole.rotation.x = 0.43;
        hole.userData.noOutline = true;
        g.add(rimRing, hole);
    }

    const topCan = new THREE.Mesh(
        new THREE.CylinderGeometry(0.028, 0.028, 0.095, 12),
        new THREE.MeshStandardMaterial({ color: 0xc82e2a, roughness: 0.34 })
    );
    topCan.position.set(0.08, 1.005, -0.14);
    const strayBottle = new THREE.Mesh(
        createMiniBottleGeometry(0.030, 0.26),
        new THREE.MeshStandardMaterial({ color: 0x367234, roughness: 0.22, metalness: 0.08 })
    );
    strayBottle.position.set(0.36, 0, 0.16);
    strayBottle.userData.noOutline = true;

    g.add(bin, hood, topCan, strayBottle, buildContactShadow(0.76, 0.66, 0.48));
    g.userData.assetMeta = { id: 'recycling_bin', category: 'street_prop', size: [0.76, 1.04, 0.48] };
    return g;
}

/** 5. 店门前生活堆头：SAKURA 红黄蓝格栅啤酒箱 + 雕塑清酒瓶 + 真弧面尖叶橡皮树盆栽 + 胶带纸箱 + 灭火器 + 16 面光滑烟灰桶 */
export function createSakeCratesAndClutterAsset() {
    const g = new THREE.Group();
    g.name = 'asset_shopfront_clutter';

    const botGeo = createMiniBottleGeometry(0.028, 0.28);
    const amberBotMat = new THREE.MeshStandardMaterial({ color: 0x5c3614, roughness: 0.22, metalness: 0.08 });
    const greenBotMat = new THREE.MeshStandardMaterial({ color: 0x32682e, roughness: 0.22, metalness: 0.08 });

    const makeCrate = (hex, label, x, y, z, botCount = 12, useGreen = false) => {
        const c = new THREE.Group();
        c.position.set(x, y, z);
        const crateMat = new THREE.MeshStandardMaterial({ map: createSakeCrateTexture(hex, label), roughness: 0.56 });
        const innerMat = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.62 });
        const box = new THREE.Mesh(
            new THREE.BoxGeometry(0.52, 0.30, 0.40),
            [crateMat, crateMat, innerMat, innerMat, crateMat, crateMat]
        );
        box.position.y = 0.15;
        box.castShadow = true;
        box.receiveShadow = true;
        c.add(box);
        const inst = new THREE.InstancedMesh(botGeo, useGreen ? greenBotMat : amberBotMat, botCount);
        const dummy = new THREE.Object3D();
        let i = 0;
        const rows = botCount === 12 ? 3 : 2;
        const cols = 4;
        for (let r = 0; r < rows && i < botCount; r++) {
            for (let col = 0; col < cols && i < botCount; col++) {
                dummy.position.set(-0.15 + col * 0.10, 0.14, -0.10 + r * 0.10);
                dummy.updateMatrix();
                inst.setMatrixAt(i++, dummy.matrix);
            }
        }
        inst.instanceMatrix.needsUpdate = true;
        c.add(inst);
        g.add(c);
    };

    // 啤酒箱下方垫放日式防潮原木条地台（すのこ）+ 迷你木制「特売 / 地酒 ¥380」A 字立牌 + 倚墙竹扫帚！
    const woodMat = new THREE.MeshStandardMaterial({ color: 0xb68a58, roughness: 0.86 });
    const woodDarkMat = new THREE.MeshStandardMaterial({ color: 0x7a5632, roughness: 0.90 });
    for (let s = 0; s < 4; s++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.024, 0.085), woodMat);
        slat.position.set(-0.54, 0.026, -0.09 + s * 0.115);
        g.add(slat);
    }
    for (const bx of [-0.98, -0.10]) {
        const bearer = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.016, 0.44), woodDarkMat);
        bearer.position.set(bx, 0.008, 0.08);
        g.add(bearer);
    }

    makeCrate('#d6aa2a', '', -0.82, 0.038, 0.05, 8, false);
    makeCrate('#bc262a', 'SAKURA', -0.84, 0.338, 0.04, 12, false);
    makeCrate('#3664b8', '', -0.26, 0.038, 0.10, 8, true);

    // 迷你 A 字「特売 / 地酒 ¥380」木制小看板（放在红陶小盆前右侧，点亮店头烟火气！）
    const saleFace = new THREE.MeshStandardMaterial({ map: createMiniSaleSignTexture(), roughness: 0.64 });
    const saleBoard = new THREE.Group();
    saleBoard.position.set(0.56, 0, 0.40);
    saleBoard.rotation.y = -0.22;
    const sbFront = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.38, 0.022),
        [woodDarkMat, woodDarkMat, woodDarkMat, woodDarkMat, saleFace, woodDarkMat]
    );
    sbFront.position.set(0, 0.19, 0.055);
    sbFront.rotation.x = -0.20;
    sbFront.castShadow = true;
    const sbBack = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.38, 0.022), woodDarkMat);
    sbBack.position.set(0, 0.19, -0.055);
    sbBack.rotation.x = 0.20;
    saleBoard.add(sbFront, sbBack);
    g.add(saleBoard);

    // 倚靠在左侧卷帘门边的老店竹扫帚（细节叙事！）
    const broom = new THREE.Group();
    broom.position.set(-1.26, 0, -0.10);
    broom.rotation.set(-0.14, 0.24, 0.12);
    const bStick = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.015, 0.94, 8), woodMat);
    bStick.position.y = 0.56;
    const bBind = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.06, 0.035), new THREE.MeshStandardMaterial({ color: 0xb82e2a, roughness: 0.72 }));
    bBind.position.y = 0.18;
    const bBristle = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.22, 6), new THREE.MeshStandardMaterial({ color: 0xc29e58, roughness: 0.94 }));
    bBristle.position.y = 0.10;
    bBristle.scale.set(1.0, 1.0, 0.45);
    bBristle.userData.noOutline = true;
    broom.add(bStick, bBind, bBristle);
    g.add(broom);

    // 立于箱旁的 3 只大号一升清酒瓶（加白色酒标颈环更精致！）
    const tallSakeGeo = createMiniBottleGeometry(0.036, 0.38);
    const labelRingGeo = new THREE.CylinderGeometry(0.0368, 0.0368, 0.095, 12, 1, true);
    const whiteLblMat = new THREE.MeshStandardMaterial({ color: 0xf4eee0, roughness: 0.60 });
    for (const [bx, bz, isAmber] of [[-0.56, 0.36, true], [-0.46, 0.39, false], [-1.14, 0.24, false]]) {
        const b = new THREE.Mesh(tallSakeGeo, isAmber ? amberBotMat : greenBotMat);
        b.position.set(bx, 0, bz);
        b.userData.noOutline = true;
        const lbl = new THREE.Mesh(labelRingGeo, whiteLblMat);
        lbl.position.set(bx, 0.12, bz);
        lbl.userData.noOutline = true;
        g.add(b, lbl);
    }

    // ★ 丰茂层次 18 叶橡皮树蓝釉盆栽 + 伴生红陶草本小花盆（复刻 frame_001 门口盎然绿意！）
    const plant = new THREE.Group();
    plant.position.set(0.24, 0, 0.08);
    const potBlue = new THREE.MeshStandardMaterial({ color: 0x3c629a, roughness: 0.48 });
    const potTerra = new THREE.MeshStandardMaterial({ color: 0xb86642, roughness: 0.78 });
    const soilMat = new THREE.MeshStandardMaterial({ color: 0x38281c, roughness: 0.94 });
    const stemMat = new THREE.MeshStandardMaterial({ color: 0x523c24, roughness: 0.88 });
    const leafMat1 = new THREE.MeshStandardMaterial({ color: 0x266230, roughness: 0.54, side: THREE.DoubleSide });
    const leafMat2 = new THREE.MeshStandardMaterial({ color: 0x3a843e, roughness: 0.50, side: THREE.DoubleSide });
    const leafMat3 = new THREE.MeshStandardMaterial({ color: 0x56a44e, roughness: 0.48, side: THREE.DoubleSide });
    const leafMats = [leafMat1, leafMat2, leafMat3];

    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.122, 0.27, 14), potBlue);
    pot.position.y = 0.135;
    pot.castShadow = true;
    const potRim = new THREE.Mesh(new THREE.CylinderGeometry(0.172, 0.165, 0.044, 14), potBlue);
    potRim.position.y = 0.265;
    const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.146, 0.146, 0.02, 12), soilMat);
    soil.position.y = 0.275;
    plant.add(pot, potRim, soil);

    for (const [sx, sz, sh, rx, rz] of [[0, 0, 0.48, 0.05, -0.04], [0.03, 0.03, 0.36, 0.24, -0.18], [-0.03, -0.02, 0.34, -0.18, 0.24]]) {
        const st = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, sh, 8), stemMat);
        st.position.set(sx, 0.26 + sh * 0.5, sz);
        st.rotation.set(rx, 0, rz);
        st.userData.noOutline = true;
        plant.add(st);
    }

    const leafShape = new THREE.Shape();
    leafShape.moveTo(0, 0);
    leafShape.bezierCurveTo(0.074, 0.048, 0.078, 0.155, 0, 0.225);
    leafShape.bezierCurveTo(-0.078, 0.155, -0.074, 0.048, 0, 0);
    const leafGeo = new THREE.ShapeGeometry(leafShape, 6);
    leafGeo.rotateX(Math.PI * 0.36);

    const leafSpecs = [
        [0.01, 0.35, 0.02, 0.2, 0.34, 1.12], [-0.02, 0.36, 0.03, 1.3, 0.32, 1.06],
        [0.02, 0.37, -0.02, 2.4, 0.30, 1.08], [-0.01, 0.39, -0.01, 3.6, 0.28, 1.04],
        [0.01, 0.40, 0.01, 4.8, 0.32, 1.06], [-0.02, 0.42, 0.02, 5.8, 0.26, 1.00],
        [0.02, 0.47, 0.02, 0.8, 0.14, 0.96], [-0.02, 0.49, 0.01, 1.9, 0.18, 0.94],
        [0.01, 0.51, -0.02, 3.0, 0.12, 0.94], [-0.01, 0.53, 0.02, 4.2, 0.16, 0.92],
        [0.02, 0.55, -0.01, 5.3, 0.10, 0.90], [0.00, 0.57, 0.01, 0.3, -0.06, 0.88],
        [-0.01, 0.61, 0.01, 1.5, -0.18, 0.82], [0.01, 0.63, -0.01, 2.8, -0.22, 0.80],
        [-0.01, 0.65, 0.00, 4.0, -0.24, 0.78], [0.01, 0.68, 0.00, 5.2, -0.30, 0.74],
        [0.00, 0.71, 0.00, 0.9, -0.38, 0.66], [0.00, 0.72, 0.00, 3.8, -0.36, 0.64],
    ];
    leafSpecs.forEach(([lx, ly, lz, ry, pitch, sc], idx) => {
        const lf = new THREE.Mesh(leafGeo, leafMats[idx % leafMats.length]);
        lf.position.set(lx, ly, lz);
        lf.rotation.order = 'YXZ';
        lf.rotation.y = ry;
        lf.rotation.x = pitch;
        lf.scale.setScalar(sc);
        lf.castShadow = true;
        lf.userData.noOutline = true;
        plant.add(lf);
    });

    // 伴生小巧红陶绿植盆（紧靠蓝盆右前侧，增添街角园艺生机）
    const smallPot = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.075, 0.16, 12), potTerra);
    smallPot.position.set(0.24, 0.08, 0.18);
    smallPot.castShadow = true;
    plant.add(smallPot);
    for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2;
        const slf = new THREE.Mesh(leafGeo, leafMats[(k + 1) % 3]);
        slf.position.set(0.24, 0.17 + (k % 2) * 0.04, 0.18);
        slf.rotation.order = 'YXZ';
        slf.rotation.y = a;
        slf.rotation.x = k < 4 ? 0.22 : -0.16;
        slf.scale.setScalar(0.54);
        slf.userData.noOutline = true;
        plant.add(slf);
    }
    g.add(plant);

    // 印刷「取扱注意 / 清酒 24本入」瓦楞送货纸箱叠放（告别无字纯色方块！）
    const cartonFaceMat = new THREE.MeshStandardMaterial({ map: createShippingCartonTexture(), roughness: 0.88 });
    const cardTopMat = new THREE.MeshStandardMaterial({ color: 0xc89e64, roughness: 0.90 });
    const tapeMat = new THREE.MeshStandardMaterial({ color: 0xa67a42, roughness: 0.74 });
    const box1 = new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 0.30, 0.32),
        [cartonFaceMat, cartonFaceMat, cardTopMat, cardTopMat, cartonFaceMat, cartonFaceMat]
    );
    box1.position.set(0.78, 0.15, 0.06);
    box1.castShadow = true;
    const box2 = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.22, 0.26),
        [cartonFaceMat, cartonFaceMat, cardTopMat, cardTopMat, cartonFaceMat, cartonFaceMat]
    );
    box2.position.set(0.76, 0.41, 0.03);
    box2.rotation.y = 0.24;
    box2.castShadow = true;
    const tape2 = new THREE.Mesh(new THREE.BoxGeometry(0.285, 0.01, 0.05), tapeMat);
    tape2.position.set(0.76, 0.522, 0.03);
    tape2.rotation.y = 0.24;

    // 写实红罐消防灭火器（14 面光滑圆柱零竖黑条 + 白说明标 + 黑喷射软管 + 顶压把！）
    const redExt = new THREE.MeshStandardMaterial({ color: 0xc42422, roughness: 0.36 });
    const darkExt = new THREE.MeshStandardMaterial({ color: 0x201e2a, roughness: 0.64 });
    const extBody = new THREE.Mesh(new THREE.CylinderGeometry(0.080, 0.082, 0.46, 14), redExt);
    extBody.position.set(-1.42, 0.23, 0.02);
    extBody.castShadow = true;
    const extDome = new THREE.Mesh(new THREE.SphereGeometry(0.080, 12, 6), redExt);
    extDome.position.set(-1.42, 0.46, 0.02);
    extDome.userData.noOutline = true;
    const extLabel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0825, 0.0825, 0.18, 14, 1, true),
        new THREE.MeshStandardMaterial({ color: 0xf4eee2, roughness: 0.52 })
    );
    extLabel.position.set(-1.42, 0.27, 0.02);
    extLabel.userData.noOutline = true;
    const extHead = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.036, 0.09, 10), darkExt);
    extHead.position.set(-1.42, 0.56, 0.02);
    const extLever = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.022, 0.026), darkExt);
    extLever.position.set(-1.38, 0.60, 0.02);
    extLever.rotation.z = 0.28;
    const extHose = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.36, 8), darkExt);
    extHose.position.set(-1.33, 0.36, 0.05);
    extHose.rotation.z = -0.14;
    extHose.userData.noOutline = true;

    // 门口右侧 16 面光滑红箍不锈钢立式烟灰桶（零竖向描边条纹！）
    const ashPole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.112, 0.128, 0.64, 16),
        new THREE.MeshStandardMaterial({ color: 0x9aa0ae, roughness: 0.40, metalness: 0.48 })
    );
    ashPole.position.set(1.24, 0.32, 0.16);
    ashPole.castShadow = true;
    const ashBase = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.155, 0.04, 16), darkExt);
    ashBase.position.set(1.24, 0.02, 0.16);
    const ashBand = new THREE.Mesh(
        new THREE.CylinderGeometry(0.118, 0.118, 0.085, 16),
        new THREE.MeshStandardMaterial({ color: 0xc02828, roughness: 0.46 })
    );
    ashBand.position.set(1.24, 0.48, 0.16);
    const ashTop = new THREE.Mesh(new THREE.CylinderGeometry(0.148, 0.128, 0.095, 16), darkExt);
    ashTop.position.set(1.24, 0.66, 0.16);

    const clutterShadow = buildContactShadow(3.05, 0.88, 0.48);
    clutterShadow.position.set(-0.08, 0.008, 0.10);

    g.add(
        box1, box2, tape2, extBody, extDome, extLabel, extHead, extLever, extHose,
        ashPole, ashBase, ashBand, ashTop, clutterShadow
    );
    g.userData.assetMeta = { id: 'shopfront_clutter', category: 'prop_cluster' };
    return g;
}

/** 6. 日本 2 灯像素行人红绿灯柱（14 面光滑立柱 + 红站立/绿行走小人 + 背面三角牌 + 蓝「押ボタン式」牌 + 黄按钮盒） */
export function createPedestrianSignalAsset() {
    const g = new THREE.Group();
    g.name = 'asset_pedestrian_signal';
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xb2b6c4, roughness: 0.50, metalness: 0.38 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x262432, roughness: 0.56 });
    const backSignMat = new THREE.MeshStandardMaterial({ color: 0xbac0cc, roughness: 0.56, metalness: 0.22 });

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.060, 0.072, 3.88, 14), poleMat);
    shaft.position.y = 1.94;
    shaft.castShadow = true;
    const baseFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.12, 0.08, 14), poleMat);
    baseFlange.position.y = 0.04;

    const pushTex = createTrafficSignTexture('pushbutton');
    const pushFaceMat = new THREE.MeshStandardMaterial({ map: pushTex, roughness: 0.46 });
    const pushFrameMat = new THREE.MeshStandardMaterial({ color: 0x224c8a, roughness: 0.54 });
    const pushPlate = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.64, 0.042),
        [pushFrameMat, pushFrameMat, pushFrameMat, pushFrameMat, pushFaceMat, pushFrameMat]
    );
    pushPlate.position.set(0, 1.88, 0.095);

    const btnBox = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.34, 0.14),
        new THREE.MeshStandardMaterial({ color: 0xdfb226, roughness: 0.48 })
    );
    btnBox.position.set(0, 1.22, 0.12);
    const btnCircle = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.04, 14), darkMat);
    btnCircle.rotation.x = Math.PI / 2;
    btnCircle.position.set(0, 1.20, 0.195);
    const btnCenter = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.032, 0.045, 14),
        new THREE.MeshStandardMaterial({ color: 0xe6eaf2, roughness: 0.34 })
    );
    btnCenter.rotation.x = Math.PI / 2;
    btnCenter.position.set(0, 1.20, 0.198);

    const redFaceTex = createPedestrianSignalFaceTexture(false);
    const grnFaceTex = createPedestrianSignalFaceTexture(true);
    const faceMat = new THREE.MeshBasicMaterial({ map: redFaceTex });

    const housing = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 0.68, 0.24),
        [darkMat, darkMat, darkMat, darkMat, faceMat, darkMat]
    );
    housing.position.set(0.14, 3.06, 0.06);
    housing.castShadow = true;
    for (const vy of [3.36, 3.04]) {
        const visorTop = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.025, 0.15), darkMat);
        visorTop.position.set(0.14, vy, 0.24);
        g.add(visorTop);
    }

    const triShape = new THREE.Shape();
    triShape.moveTo(-0.34, 0.22);
    triShape.lineTo(0.34, 0.22);
    triShape.lineTo(0, -0.34);
    triShape.closePath();
    const triGeo = new THREE.ExtrudeGeometry(triShape, { depth: 0.022, bevelEnabled: false });
    const rearTri = new THREE.Mesh(triGeo, backSignMat);
    rearTri.position.set(0.14, 3.02, -0.09);
    rearTri.rotation.y = Math.PI;
    g.add(shaft, baseFlange, pushPlate, btnBox, btnCircle, btnCenter, housing, rearTri);

    g.userData.signal = { faceMat, redFaceTex, grnFaceTex };
    g.userData.assetMeta = { id: 'pedestrian_signal', category: 'street_prop', size: [0.68, 3.92, 0.45] };
    return g;
}

/** 7. 顶楼精密设备组：交叉钢架水箱 + 钢检修梯 + 双像素精密空调外机 + 屋顶检修口 + 绿长嘴洒水壶 + 压顶小乌鸦 */
export function createRooftopEquipmentAsset() {
    const g = new THREE.Group();
    g.name = 'asset_rooftop_equipment';
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x454a58, roughness: 0.52, metalness: 0.54 });
    const tankMat = new THREE.MeshStandardMaterial({ color: 0xbcc4d2, roughness: 0.48, metalness: 0.22 });
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0xc8ccd8, roughness: 0.54 });

    // 敦实可爱的高位支架蓄水箱（混凝土基座垫台 + 16 面光滑储水筒 + 交叉钢腿 + 侧面爬梯 + 液位计 + 红色截止阀手轮！）
    const tank = new THREE.Group();
    tank.position.set(-0.84, 0, -0.66);
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.08, 0.92), new THREE.MeshStandardMaterial({ color: 0x9894a6, roughness: 0.88 }));
    plinth.position.y = 0.04;
    plinth.receiveShadow = true;
    tank.add(plinth);
    for (const sx of [-0.34, 0.34]) {
        for (const sz of [-0.34, 0.34]) {
            const leg = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.42, 0.055), steelMat);
            leg.position.set(sx, 0.26, sz);
            leg.castShadow = true;
            tank.add(leg);
        }
    }
    for (const sz of [-0.34, 0.34]) {
        const brace = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.036, 0.036), steelMat);
        brace.position.set(0, 0.24, sz);
        tank.add(brace);
    }
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.47, 0.47, 0.68, 16), tankMat);
    drum.position.y = 0.77;
    drum.castShadow = true;
    const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.47, 0.14, 16), tankMat);
    dome.position.y = 1.18;
    const hatch = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.06, 14), steelMat);
    hatch.position.set(0, 1.27, 0);
    const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.18, 12), steelMat);
    vent.position.set(0.22, 1.25, 0);
    const downPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.68, 12), pipeMat);
    downPipe.position.set(0.47, 0.39, 0.16);
    // 红色供水闸阀手轮 + 侧面金属液位刻度管
    const valveWheel = new THREE.Mesh(
        new THREE.TorusGeometry(0.062, 0.014, 6, 12),
        new THREE.MeshStandardMaterial({ color: 0xc82a26, roughness: 0.42 })
    );
    valveWheel.position.set(0.52, 0.34, 0.16);
    valveWheel.rotation.y = Math.PI / 2;
    const levelGauge = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.56, 8), steelMat);
    levelGauge.position.set(0.18, 0.78, 0.48);
    for (const lz of [-0.10, 0.10]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.92, 0.025), steelMat);
        rail.position.set(0.49, 0.61, lz);
        tank.add(rail);
    }
    for (let r = 0; r < 4; r++) {
        const rung = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.022, 0.20), steelMat);
        rung.position.set(0.49, 0.27 + r * 0.22, 0);
        tank.add(rung);
    }
    tank.add(drum, dome, hatch, vent, downPipe, valveWheel, levelGauge);
    g.add(tank);

    // 经典昭和屋顶八木电视天线（八木アンテナ，紧扣左侧女儿墙清晰落入主画面左上天际线！）
    const yagi = new THREE.Group();
    yagi.position.set(-1.68, 0.36, -0.04);
    const aluAntMat = new THREE.MeshStandardMaterial({ color: 0xd0d6e2, roughness: 0.36, metalness: 0.68 });
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.024, 1.48, 10), steelMat);
    mast.position.y = 0.74;
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.88, 8), aluAntMat);
    boom.rotation.z = Math.PI / 2;
    boom.rotation.y = 0.45;
    boom.position.set(0.12, 1.38, 0.08);
    yagi.add(mast, boom);
    const elemLens = [0.64, 0.52, 0.44, 0.38, 0.32];
    elemLens.forEach((len, idx) => {
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, len, 6), aluAntMat);
        rod.rotation.x = Math.PI / 2;
        rod.rotation.z = 0.45;
        const off = -0.26 + idx * 0.16;
        rod.position.set(0.12 + Math.cos(0.45) * off, 1.38, 0.08 - Math.sin(0.45) * off);
        rod.userData.noOutline = true;
        yagi.add(rod);
    });
    g.add(yagi);

    // 屋顶金属检修盖口（屋上点検口）+ 旁放小巧镀锌铁皮水桶
    const roofHatch = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.18, 0.68), steelMat);
    roofHatch.position.set(-0.88, 0.12, 0.64);
    roofHatch.castShadow = true;
    const roofHatchLid = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.05, 0.74), tankMat);
    roofHatchLid.position.set(-0.88, 0.22, 0.64);
    const mopBucket = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.085, 0.19, 12), tankMat);
    mopBucket.position.set(-1.38, 0.13, 0.96);
    mopBucket.castShadow = true;
    g.add(roofHatch, roofHatchLid, mopBucket);

    // 2 台像素精密同心风网空调主机 + 屋面横向管路 + 配管穿墙防雨罩
    const ac1 = createPixelACUnitAsset({ wallMount: false });
    ac1.scale.setScalar(1.10);
    ac1.position.set(0.78, 0.34, -0.74);
    ac1.rotation.y = Math.PI * 0.5;
    const ac2 = createPixelACUnitAsset({ wallMount: false });
    ac2.scale.setScalar(1.06);
    ac2.position.set(0.78, 0.33, 0.20);
    ac2.rotation.y = Math.PI * 0.5;
    const roofConduit = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.80, 12), pipeMat);
    roofConduit.rotation.x = Math.PI / 2;
    roofConduit.position.set(1.42, 0.12, -0.26);
    g.add(ac1, ac2, roofConduit);

    // 真长嘴绿色塑料洒水壶（じょうろ）+ 旁置 2 盆盛开小红花的天台红陶盆栽（让洒水壶拥有完整生活叙事！）
    const canGroup = new THREE.Group();
    canGroup.position.set(-0.08, 0.04, 0.88);
    canGroup.rotation.y = 0.58;
    const greenCanMat = new THREE.MeshStandardMaterial({ color: 0x3b9a4e, roughness: 0.46 });
    const canBody = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.115, 0.20, 14), greenCanMat);
    canBody.position.y = 0.10;
    canBody.castShadow = true;
    const canSpout = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.026, 0.28, 12), greenCanMat);
    canSpout.position.set(0.16, 0.16, 0);
    canSpout.rotation.z = -0.95;
    const canRose = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.018, 0.04, 12), greenCanMat);
    canRose.position.set(0.28, 0.24, 0);
    canRose.rotation.z = -0.95;
    const canHandle = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.014, 6, 14, Math.PI * 1.2), greenCanMat);
    canHandle.position.set(-0.11, 0.13, 0);
    canHandle.rotation.z = Math.PI * 0.4;
    canGroup.add(canBody, canSpout, canRose, canHandle);
    g.add(canGroup);

    const roofTerraMat = new THREE.MeshStandardMaterial({ color: 0xc26e46, roughness: 0.80 });
    const roofBushMat = new THREE.MeshStandardMaterial({ color: 0x347c3c, roughness: 0.66 });
    const redBloomMat = new THREE.MeshStandardMaterial({ color: 0xde4448, roughness: 0.56 });
    const yelBloomMat = new THREE.MeshStandardMaterial({ color: 0xf0be32, roughness: 0.56 });
    for (const [px, pz, isRed] of [[0.42, 1.08, true], [0.76, 1.14, false]]) {
        const rp = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.088, 0.18, 12), roofTerraMat);
        rp.position.set(px, 0.13, pz);
        rp.castShadow = true;
        const rb = new THREE.Mesh(new THREE.DodecahedronGeometry(0.13, 0), roofBushMat);
        rb.scale.set(1.1, 0.85, 1.1);
        rb.position.set(px, 0.27, pz);
        rb.userData.noOutline = true;
        g.add(rp, rb);
        for (const [bx, by, bz] of [[-0.05, 0.36, 0.03], [0.05, 0.35, -0.02], [0.0, 0.38, -0.04]]) {
            const fl = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 5), isRed ? redBloomMat : yelBloomMat);
            fl.position.set(px + bx, by, pz + bz);
            fl.userData.noOutline = true;
            g.add(fl);
        }
    }

    // 女儿墙水泥压顶上双脚稳立的小乌鸦（带深灰折翼与灵动亮眼，一眼辨认！）
    const crow = new THREE.Group();
    crow.name = 'asset_rooftop_crow';
    crow.position.set(1.10, 0.41, 1.79);
    crow.rotation.y = 0.48;
    const crowMat = new THREE.MeshStandardMaterial({ color: 0x1e1d28, roughness: 0.66 });
    const crowWingMat = new THREE.MeshStandardMaterial({ color: 0x343348, roughness: 0.62 });
    const beakMat = new THREE.MeshStandardMaterial({ color: 0x424656, roughness: 0.48 });
    const eyeGlintMat = new THREE.MeshBasicMaterial({ color: 0xf4f0e0 });
    for (const lx of [-0.034, 0.034]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.11, 8), beakMat);
        leg.position.set(lx, 0.055, 0);
        crow.add(leg);
    }
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.112, 12, 8), crowMat);
    body.scale.set(0.85, 0.82, 1.38);
    body.position.y = 0.16;
    body.rotation.x = -0.25;
    body.userData.noOutline = true;
    for (const wx of [-0.088, 0.088]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.085, 0.18), crowWingMat);
        wing.position.set(wx, 0.17, -0.02);
        wing.rotation.x = -0.24;
        crow.add(wing);
    }
    const head = new THREE.Group();
    head.position.set(0, 0.25, 0.11);
    const hMesh = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), crowMat);
    hMesh.userData.noOutline = true;
    for (const ex of [-0.054, 0.054]) {
        const eye = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.016, 0.016), eyeGlintMat);
        eye.position.set(ex, 0.014, 0.034);
        eye.userData.noOutline = true;
        head.add(eye);
    }
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.095, 5), beakMat);
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, -0.008, 0.085);
    head.add(hMesh, beak);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.025, 0.17), crowWingMat);
    tail.position.set(0, 0.13, -0.18);
    tail.rotation.x = -0.35;
    crow.add(body, head, tail);
    g.add(crow);

    g.userData.crow = crow;
    g.userData.crowHead = head;
    g.userData.fans = [];
    g.userData.assetMeta = { id: 'rooftop_equipment', category: 'rooftop' };
    return g;
}

/** 8. 侧巷诊所招牌电线杆（14 面光滑混凝土柱 + 黄黑斜纹带 + 「みどり歯科 / 青葉町」干净 6 面竖招 + 禁停圆牌 + 「512」电箱） */
export function createCornerAlleyPoleAsset() {
    const g = new THREE.Group();
    g.name = 'asset_corner_alley_pole';
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x9fa2b0, roughness: 0.78 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x3b3e4c, roughness: 0.56, metalness: 0.52 });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.112, 5.75, 14), poleMat);
    shaft.position.y = 2.875;
    shaft.castShadow = true;
    g.add(shaft);

    const hazMat = new THREE.MeshStandardMaterial({ map: createHazardStripeTexture(false), roughness: 0.54 });
    const hazSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.116, 0.120, 1.48, 14), hazMat);
    hazSleeve.position.y = 0.88;
    hazSleeve.userData.noOutline = true;
    g.add(hazSleeve);

    const crossArm = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.96), steelMat);
    crossArm.position.set(0, 5.20, 0);
    const lowerArm = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, 0.62), steelMat);
    lowerArm.position.set(0, 4.46, 0);
    // 经典日本电线杆柱上圆筒变压器（柱上変圧器）与抱箍支架
    const xfmr = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.46, 14), poleMat);
    xfmr.position.set(-0.22, 4.62, -0.06);
    xfmr.castShadow = true;
    const xfmrCap = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.175, 0.05, 14), steelMat);
    xfmrCap.position.set(-0.22, 4.86, -0.06);
    g.add(crossArm, lowerArm, xfmr, xfmrCap);
    const insMat = new THREE.MeshStandardMaterial({ color: 0xeae6f0, roughness: 0.34 });
    for (const iz of [-0.36, 0.36]) {
        const ins = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.044, 0.08, 12), insMat);
        ins.position.set(0, 5.27, iz);
        g.add(ins);
    }
    // 招牌抱箍钢支架，杜绝竖招悬空感
    for (const cy of [2.66, 3.86]) {
        const strap = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.045, 0.24), steelMat);
        strap.position.set(0, cy, 0.10);
        g.add(strap);
    }
    for (const ay of [4.36, 4.98]) {
        const aStrap = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.05), steelMat);
        aStrap.position.set(0.06, ay, 0);
        g.add(aStrap);
    }

    const clinicFace = new THREE.MeshStandardMaterial({
        map: createVerticalSignTexture({ text: 'みどり歯科', headerBg: '#368446', badgeText: '歯', bg: '#f2f8f2', fg: '#1e562c', pixel: true }),
        roughness: 0.50,
    });
    const clinicEdge = new THREE.MeshStandardMaterial({ color: 0x2c6a3a, roughness: 0.54 });
    const clinicSign = new THREE.Mesh(
        new THREE.BoxGeometry(0.085, 1.66, 0.42),
        [clinicFace, clinicFace, clinicEdge, clinicEdge, clinicEdge, clinicEdge]
    );
    clinicSign.position.set(0, 3.28, 0.26);
    clinicSign.castShadow = true;

    const addrFace = new THREE.MeshStandardMaterial({
        map: createVerticalSignTexture({ text: '青葉町', bg: '#2b5ca0', fg: '#ffffff', border: '#ffffff', pixel: true }),
        roughness: 0.50,
    });
    const addrEdge = new THREE.MeshStandardMaterial({ color: 0x20467c, roughness: 0.54 });
    const addrSign = new THREE.Mesh(
        new THREE.BoxGeometry(0.065, 1.08, 0.30),
        [addrFace, addrFace, addrEdge, addrEdge, addrEdge, addrEdge]
    );
    addrSign.position.set(0.14, 4.78, 0);

    const miniSignDisc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.15, 0.025, 16),
        new THREE.MeshStandardMaterial({ color: 0xc22a2a, roughness: 0.46 })
    );
    miniSignDisc.rotation.z = Math.PI / 2;
    miniSignDisc.position.set(0.16, 1.48, 0.08);
    const miniSignIn = new THREE.Mesh(
        new THREE.CylinderGeometry(0.105, 0.105, 0.028, 16),
        new THREE.MeshStandardMaterial({ color: 0x285ca4, roughness: 0.46 })
    );
    miniSignIn.rotation.z = Math.PI / 2;
    miniSignIn.position.set(0.16, 1.48, 0.08);
    miniSignIn.userData.noOutline = true;

    const meterFace = new THREE.MeshStandardMaterial({ map: createCornerPosterTexture('meter_box'), roughness: 0.54, metalness: 0.22 });
    const meterSide = new THREE.MeshStandardMaterial({ color: 0xc2c6d2, roughness: 0.56, metalness: 0.22 });
    const meterBox = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 1.24, 0.36),
        [meterFace, meterSide, meterSide, meterSide, meterSide, meterSide]
    );
    meterBox.position.set(-0.48, 0.62, -0.02);
    meterBox.castShadow = true;
    meterBox.receiveShadow = true;

    g.add(clinicSign, addrSign, miniSignDisc, miniSignIn, meterBox);
    g.userData.assetMeta = { id: 'corner_alley_pole', category: 'street_prop' };
    return g;
}

/** 9. 东京彩绘花卉圆形井盖 */
export function createFloralManholeAsset() {
    const g = new THREE.Group();
    g.name = 'asset_floral_manhole';
    const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.40, 0.42, 0.028, 18),
        new THREE.MeshStandardMaterial({ map: createFloralManholeTexture(), roughness: 0.56, metalness: 0.30 })
    );
    disc.position.y = 0.014;
    disc.userData.noOutline = true;
    g.add(disc);
    return g;
}

/** 10. 复古日本红白钢管街头人行护栏（厚实螺栓圆底盘 + 红白分段套环 + 精致双横杆 U 形圆弧端弯，复刻 frame_001！） */
export function createJapaneseGuardrailAsset(length = 1.84, height = 0.66) {
    const g = new THREE.Group();
    g.name = 'asset_japanese_guardrail';
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xeeeaf2, roughness: 0.42, metalness: 0.18 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xc2282a, roughness: 0.44, metalness: 0.14 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x424454, roughness: 0.56, metalness: 0.48 });

    const half = length * 0.5;
    const posts = [-half + 0.06, 0, half - 0.06];
    for (const px of posts) {
        const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.074, 0.026, 12), steelMat);
        flange.position.set(px, 0.013, 0);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.030, height, 12), whiteMat);
        post.position.set(px, height * 0.5, 0);
        post.castShadow = true;
        // 经典红白反光分段箍环
        for (const ry of [0.22, 0.48]) {
            const band = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.031, 0.10, 12), redMat);
            band.position.set(px, ry, 0);
            band.userData.noOutline = true;
            g.add(band);
        }
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.030, 10, 6), redMat);
        cap.position.set(px, height, 0);
        cap.userData.noOutline = true;
        g.add(flange, post, cap);
    }

    // 粗实上下双道横管 + 红白警戒段
    for (const [ry, rad] of [[height - 0.05, 0.026], [height * 0.48, 0.020]]) {
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, length - 0.10, 12), whiteMat);
        rail.rotation.z = Math.PI / 2;
        rail.position.set(0, ry, 0);
        rail.castShadow = true;
        g.add(rail);
        for (const sx of [-half * 0.52, half * 0.52]) {
            const seg = new THREE.Mesh(new THREE.CylinderGeometry(rad + 0.002, rad + 0.002, 0.24, 12), redMat);
            seg.rotation.z = Math.PI / 2;
            seg.position.set(sx, ry, 0);
            seg.userData.noOutline = true;
            g.add(seg);
        }
    }
    return g;
}

/** 11. 重型双反光环交通锥 + 真橡胶套环黄黑警示横杆（套环严密扣于锥顶，绝不生穿锥体，复刻 frame_001 左下角！） */
export function createTrafficConeBarAsset(span = 1.66) {
    const g = new THREE.Group();
    g.name = 'asset_traffic_cone_bar';
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x262432, roughness: 0.88 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xd83a28, roughness: 0.42 });
    const whiteRefMat = new THREE.MeshStandardMaterial({ color: 0xf4f2ee, roughness: 0.34 });
    const hazMat = new THREE.MeshStandardMaterial({ map: createHazardStripeTexture(false), roughness: 0.52 });

    const half = span * 0.5;
    for (const sx of [-half, half]) {
        const base = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.048, 0.34), baseMat);
        base.position.set(sx, 0.024, 0);
        base.castShadow = true;
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.135, 0.62, 14), redMat);
        cone.position.set(sx, 0.35, 0);
        cone.castShadow = true;
        // 双道雪白反光套环
        const band1 = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.088, 0.095, 14), whiteRefMat);
        band1.position.set(sx, 0.42, 0);
        band1.userData.noOutline = true;
        const band2 = new THREE.Mesh(new THREE.CylinderGeometry(0.100, 0.116, 0.065, 14), whiteRefMat);
        band2.position.set(sx, 0.25, 0);
        band2.userData.noOutline = true;
        // 警示横杆两端真实黑色橡胶套环，套挂在交通锥上段！
        const loopRing = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.016, 6, 12), baseMat);
        loopRing.rotation.x = Math.PI / 2;
        loopRing.position.set(sx, 0.51, 0);
        g.add(base, cone, band1, band2, loopRing);
    }

    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, span - 0.10, 12), hazMat);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, 0.51, 0);
    bar.castShadow = true;
    bar.userData.noOutline = true;
    g.add(bar);
    return g;
}
