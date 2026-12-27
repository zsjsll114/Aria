/* ============================================================
 * hakoniwa/scenes/corner.js — 「街角杂货 · 山田酒店」等距像素手办微缩盒
 *
 * 视觉路线（1:1 复刻参考视频 frame_001..004 极致精致微缩感）：
 *   紧致敦实建筑比例（shopH=4.26m 零空白大白墙）+ 37° 低角午后暖奶油日光 × 浓郁薰衣草紫斜影 +
 *   干净利落深靛紫钢笔描边（threshold=48 彻底消除管柱 CAD 竖线杂纹！）+ 轻盈 SSAO
 * ============================================================ */
import { THREE } from '../threeRef.js';
import { buildShopLanterns } from '../props/miniatureDetails.js';
import { groupRigidFaces } from '../props/daylightCraft.js';
import { finishCorner, pressedShutter, tensionedCanvas } from '../props/cornerCraft.js';
import { attachOutlinesToGroup, optimizeStaticDrawCalls } from '../engine.js';
import {
    createCornerRoadTexture,
    createCornerPedestalSideTexture,
    createCornerHydrantPlateTexture,
    createStormGrateTexture,
    createSidewalkTextures,
    createTactileTexture,
    createTactileDotTexture,
    createShopFasciaTexture,
    drawShopFasciaCanvas,
    createAwningTexture,
    createAwningValanceTexture,
    createShutterTexture,
    createOpenPlaqueTexture,
    drawOpenPlaqueCanvas,
    createVerticalSignTexture,
    createCornerTileWallTexture,
    createCornerPosterTexture,
    createTabacoSignTexture,
    createHazardStripeTexture,
} from '../textures/signAtlas.js';
import {
    buildRecessedWindow,
    buildCatenaryWires,
} from '../props/streetProps.js';
import { resetSceneMaterialCache } from '../textures/materialLibrary.js';
import {
    createPixelACUnitAsset,
    createShowaTaxiAsset,
    createGachaponBankAsset,
    createCornerVendingAsset,
    createRecyclingBinAsset,
    createSakeCratesAndClutterAsset,
    createPedestrianSignalAsset,
    createRooftopEquipmentAsset,
    createCornerAlleyPoleAsset,
    createFloralManholeAsset,
    createJapaneseGuardrailAsset,
    createTrafficConeBarAsset,
} from '../assets/cornerAssets.js';

export function buildCornerScene(opts = {}) {
    resetSceneMaterialCache('corner');
    const root = new THREE.Group();
    root.name = 'scene_hakoniwa_corner';
    const isUltra = opts.density !== 'standard';

    /* ==================== 1. 晴日暖奶油日光 × 浓郁薰衣草淡紫斜影（1:1 复刻 frame_001/003 高级对比度与空气感！） ==================== */
    const hemi = new THREE.HemisphereLight(0xfff4df, 0x644aa2, 0.56);
    root.add(hemi);

    // 饱满低角午后斜阳 + 紧致阴影视锥（5.6m 半径 = 更高阴影分辨率）：阳面暖奶油透亮、背光面与投射影浓郁薰衣草紫！
    const sun = new THREE.DirectionalLight(0xfff0d4, 2.75);
    sun.position.set(-12.5, 11.2, 6.2);
    sun.castShadow = true;
    sun.shadow.camera.left = -5.6;
    sun.shadow.camera.right = 5.6;
    sun.shadow.camera.top = 5.6;
    sun.shadow.camera.bottom = -5.6;
    sun.shadow.camera.near = 3.5;
    sun.shadow.camera.far = 32;
    sun.shadow.bias = -0.00035;
    sun.shadow.normalBias = 0.016;
    root.add(sun);

    const rim = new THREE.DirectionalLight(0xa48bc8, 0.34);
    rim.position.set(10.0, 5.5, -8.0);
    root.add(rim);

    /* ==================== 2. 建筑模型级多层剖面底座 + 优雅圆角街角人行道 + 分节花岗岩路缘石 + 消火栓/彩绘井盖 ==================== */
    const pedSideMat = new THREE.MeshStandardMaterial({ map: createCornerPedestalSideTexture(), roughness: 0.84 });
    const pedTopMat = new THREE.MeshStandardMaterial({ color: 0x6c6a7c, roughness: 0.90 });
    const pedBotMat = new THREE.MeshStandardMaterial({ color: 0x423e54, roughness: 0.86 });
    const slabBody = new THREE.Mesh(
        new THREE.BoxGeometry(7.90, 0.56, 8.10),
        [pedSideMat, pedSideMat, pedTopMat, pedBotMat, pedSideMat, pedSideMat]
    );
    slabBody.position.y = -0.28;
    slabBody.receiveShadow = true;
    const slabFoot = new THREE.Mesh(new THREE.BoxGeometry(7.98, 0.08, 8.18), pedBotMat);
    slabFoot.position.y = -0.60;
    root.add(slabBody, slabFoot);

    const roadMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(7.86, 8.06),
        new THREE.MeshStandardMaterial({ map: createCornerRoadTexture(), roughness: 0.88 })
    );
    roadMesh.rotation.x = -Math.PI / 2;
    roadMesh.position.y = 0.008;
    roadMesh.receiveShadow = true;
    roadMesh.userData.noOutline = true;
    root.add(roadMesh);

    // 真实印刷铸铁「消火栓」黄色阀门铁板（告别纯黄方块！）
    const hydrantTopMat = new THREE.MeshStandardMaterial({ map: createCornerHydrantPlateTexture(), roughness: 0.56 });
    const hydrantSideMat = new THREE.MeshStandardMaterial({ color: 0x8e721e, roughness: 0.68 });
    const yelHatch = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.020, 0.28),
        [hydrantSideMat, hydrantSideMat, hydrantTopMat, hydrantSideMat, hydrantSideMat, hydrantSideMat]
    );
    yelHatch.position.set(-3.34, 0.014, 3.28);
    root.add(yelHatch);

    // ★ 真正四分之一圆弧转角日式街角人行道（ExtrudeGeometry 精准圆角 R=0.58，与道路排水侧沟严丝合缝！）
    const swShape = new THREE.Shape();
    swShape.moveTo(-3.92, -2.22);
    swShape.lineTo(1.06, -2.22);
    swShape.absarc(1.06, -1.64, 0.58, -Math.PI / 2, 0, false);
    swShape.lineTo(1.64, 4.02);
    swShape.lineTo(-3.92, 4.02);
    swShape.closePath();
    const swGeo = new THREE.ExtrudeGeometry(swShape, { depth: 0.14, bevelEnabled: false, curveSegments: 10 });
    swGeo.rotateX(-Math.PI / 2);
    const swTex = createSidewalkTextures({ base: '#e0dbe5', grout: 'rgba(66,58,96,0.48)', pixel: true, grid: 8, repeat: [1, 1], seed: 108 });
    swTex.map.repeat.set(0.35, 0.35);
    const swTopMat = new THREE.MeshStandardMaterial({ map: swTex.map, roughness: 0.84 });
    const curbMat = new THREE.MeshStandardMaterial({ color: 0xbcb8cc, roughness: 0.80 });
    const sidewalk = new THREE.Mesh(swGeo, [swTopMat, curbMat]);
    sidewalk.position.y = 0.002;
    sidewalk.receiveShadow = true;
    root.add(sidewalk);

    // 路缘石顶面分节花岗岩压条（与圆角 5 块扇形缘石严密衔接零空隙 + 无障碍斜坡段差スロープ！）
    const curbDarkMat = new THREE.MeshStandardMaterial({ color: 0xa4a0b8, roughness: 0.84 });
    for (let cx = -3.62; cx <= 0.82; cx += 0.56) {
        const blk = new THREE.Mesh(new THREE.BoxGeometry(0.53, 0.014, 0.13), curbMat);
        blk.position.set(cx, 0.147, 2.155);
        blk.receiveShadow = true;
        root.add(blk);
    }
    for (let cz = -3.72; cz <= 1.38; cz += 0.56) {
        const blk = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.014, 0.53), curbMat);
        blk.position.set(1.575, 0.147, cz);
        blk.receiveShadow = true;
        root.add(blk);
    }
    for (let k = 0; k < 5; k++) {
        const ang = (k + 0.5) * (Math.PI * 0.5 / 5);
        const rx = 1.06 + Math.sin(ang) * 0.515;
        const rz = 1.64 + Math.cos(ang) * 0.515;
        const arcBlk = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.015, 0.12), curbDarkMat);
        arcBlk.position.set(rx, 0.147, rz);
        arcBlk.rotation.y = ang;
        arcBlk.receiveShadow = true;
        root.add(arcBlk);
    }
    // 斑马线端无障碍斜坡路缘（バリアフリー段差）
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.04, 0.22), curbDarkMat);
    ramp.position.set(0.46, 0.085, 2.24);
    ramp.rotation.x = 0.36;
    ramp.receiveShadow = true;
    root.add(ramp);

    // 直行条状导引盲道 + 路口圆点警告盲道（点字ブロック）L 型严密衔接
    const tactileLineTex = createTactileTexture(true);
    tactileLineTex.repeat.set(1, 13);
    const tactileLineMat = new THREE.MeshStandardMaterial({ map: tactileLineTex, roughness: 0.66 });
    const tactileDotTex = createTactileDotTexture();
    tactileDotTex.repeat.set(3, 1);
    const tactileDotMat = new THREE.MeshStandardMaterial({ map: tactileDotTex, roughness: 0.66 });

    const tactileStrip = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.018, 5.15), tactileLineMat);
    tactileStrip.position.set(1.18, 0.148, -0.98);
    tactileStrip.receiveShadow = true;
    tactileStrip.userData.noOutline = true;
    const tactileCorner = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.018, 0.40), tactileDotMat);
    tactileCorner.position.set(0.46, 0.148, 1.79);
    tactileCorner.receiveShadow = true;
    tactileCorner.userData.noOutline = true;
    root.add(tactileStrip, tactileCorner);

    // 东京彩绘花卉井盖
    const manhole = createFloralManholeAsset();
    manhole.position.set(-2.14, 0.01, 3.24);
    root.add(manhole);

    /* ==================== 3. 紧致饱满主角建筑：「山田酒店」（shopH=4.18m 敦实手办比例 + 零空墙浪费！） ==================== */
    const shop = new THREE.Group();
    shop.name = 'asset_yamada_saketen';
    shop.position.set(-1.72, 0.14, -1.68);
    const shopW = 3.70;
    const shopH = 4.18;
    const shopD = 3.75;

    const frontWallMat = new THREE.MeshStandardMaterial({ map: createCornerTileWallTexture('front'), roughness: 0.84 });
    const alleyWallMat = new THREE.MeshStandardMaterial({ map: createCornerTileWallTexture('alley'), roughness: 0.84 });
    const sideWallMat = new THREE.MeshStandardMaterial({ map: createCornerTileWallTexture('side'), roughness: 0.86 });
    const roofDeckMat = new THREE.MeshStandardMaterial({ map: createCornerTileWallTexture('rooftop'), roughness: 0.90 });
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0xb6b2c4, roughness: 0.86 });
    const parapetWallMat = new THREE.MeshStandardMaterial({ color: 0xcac6d4, roughness: 0.84 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x383a48, roughness: 0.52, metalness: 0.54 });
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0xc8cad6, roughness: 0.54 });

    const building = new THREE.Mesh(
        new THREE.BoxGeometry(shopW, shopH, shopD),
        [alleyWallMat, sideWallMat, concreteMat, concreteMat, frontWallMat, sideWallMat]
    );
    building.position.y = shopH * 0.5;
    building.castShadow = true;
    building.receiveShadow = true;
    shop.add(building);

    // 侧巷（+X）高密度大尺幅实体 3D 挂墙海报拼贴阵列（紧密填满中上墙面，1:1 复刻 frame_001/003 东京小巷密度！）
    const mountPoster = (kind, pw, ph, x, y, z, rotY = Math.PI / 2) => {
        const face = new THREE.MeshStandardMaterial({ map: createCornerPosterTexture(kind), roughness: 0.62 });
        const edge = new THREE.MeshStandardMaterial({ color: 0x2c283a, roughness: 0.72 });
        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(pw, ph, 0.022),
            [edge, edge, edge, edge, face, edge]
        );
        mesh.position.set(x, y, z);
        mesh.rotation.y = rotY;
        mesh.castShadow = true;
        shop.add(mesh);
    };
    const alleyX = shopW * 0.5 + 0.014;
    mountPoster('cctv', 0.52, 1.04, alleyX, 2.84, 1.34);
    mountPoster('danger', 0.34, 0.78, alleyX, 2.98, 0.86);
    mountPoster('blackcat', 0.64, 0.74, alleyX, 3.06, 0.32);
    mountPoster('neko', 0.40, 0.48, alleyX, 2.96, -0.22);
    mountPoster('nosmoking', 0.44, 0.48, alleyX, 3.38, -0.68);

    // 侧巷 3D 挂墙安防监控摄像头 + 12 面光滑白雨水管 + 横向 PVC 电气配管 + 穿墙电线瓷瓶支架
    const cctvGroup = new THREE.Group();
    cctvGroup.position.set(shopW * 0.5 + 0.02, 3.60, 1.40);
    const cctvArm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.04), steelMat);
    cctvArm.position.set(0.08, 0, 0);
    const cctvBody = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.11, 0.12),
        new THREE.MeshStandardMaterial({ color: 0xdce0ea, roughness: 0.40 })
    );
    cctvBody.position.set(0.18, -0.04, 0.05);
    cctvBody.rotation.set(0.16, -0.36, -0.26);
    const cctvLens = new THREE.Mesh(
        new THREE.CylinderGeometry(0.036, 0.036, 0.05, 12),
        new THREE.MeshStandardMaterial({ color: 0x1a1824 })
    );
    cctvLens.rotation.z = Math.PI / 2;
    cctvLens.position.set(0.29, -0.08, 0.09);
    cctvGroup.add(cctvArm, cctvBody, cctvLens);

    const drainPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.040, 0.040, shopH - 0.08, 12), pipeMat);
    drainPipe.position.set(shopW * 0.5 + 0.052, (shopH - 0.08) * 0.5, -0.34);
    // 顶部镀锌集水漏斗（集水器 / ます），把天台落水口与垂直雨水管严谨咬合！
    const hopper = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.18), steelMat);
    hopper.position.set(shopW * 0.5 + 0.06, shopH - 0.02, -0.34);
    const cornerPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.030, shopH - 0.06, 12), pipeMat);
    cornerPipe.position.set(shopW * 0.5 + 0.042, shopH * 0.5, -shopD * 0.5 + 0.18);
    // 贯通侧巷上部的水平电气 PVC 线管与接线盒（精准走线于海报上方，零遮挡穿插！）
    const hConduit = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 2.86, 10), pipeMat);
    hConduit.rotation.x = Math.PI / 2;
    hConduit.position.set(shopW * 0.5 + 0.042, 3.74, -0.08);
    for (const cy of [1.1, 2.3, 3.4]) {
        const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.022, 0.09), steelMat);
        clamp.position.set(shopW * 0.5 + 0.04, cy, -0.34);
        shop.add(clamp);
    }
    // 墙面架空线引入钢支架 + 3 枚白瓷瓶绝缘子（电线精准锚入瓷瓶！）
    const wireRack = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 1.56), steelMat);
    wireRack.position.set(shopW * 0.5 + 0.06, 3.84, 0.62);
    const insMat = new THREE.MeshStandardMaterial({ color: 0xf0ecf4, roughness: 0.36 });
    for (const wz of [1.26, 0.68, 0.02]) {
        const ins = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.034, 0.065, 12), insMat);
        ins.position.set(shopW * 0.5 + 0.08, 3.89, wz);
        shop.add(ins);
    }
    const juncBox = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 0.20), concreteMat);
    juncBox.position.set(shopW * 0.5 + 0.08, 3.68, -shopD * 0.5 + 0.44);
    shop.add(cctvGroup, drainPipe, hopper, cornerPipe, hConduit, wireRack, juncBox);

    // 左侧面（-X）：2F 铝框推拉窗 + 遮雨小钢檐（庇）+ 1F 磨砂小窗与铁艺防盗栅（面格子）+ 壁挂燃气表（ガスメーター）！
    const leftWin = buildRecessedWindow({ width: 1.24, height: 0.92, lit: true, litColor: 0xfff0cc, litIntensity: 0.22 });
    leftWin.rotation.y = -Math.PI / 2;
    leftWin.position.set(-shopW * 0.5 - 0.079, 3.24, 0.18);
    const leftWinVisor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 1.38), steelMat);
    leftWinVisor.position.set(-shopW * 0.5 - 0.12, 3.74, 0.18);
    leftWinVisor.rotation.z = 0.18;
    const leftLowWin = buildRecessedWindow({ width: 0.72, height: 0.50, lit: false });
    leftLowWin.rotation.y = -Math.PI / 2;
    leftLowWin.position.set(-shopW * 0.5 - 0.079, 1.72, -0.78);
    for (let gx = -0.26; gx <= 0.27; gx += 0.13) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.52, 0.018), steelMat);
        bar.position.set(-shopW * 0.5 - 0.14, 1.72, -0.78 + gx);
        shop.add(bar);
    }
    // 左侧墙脚日式壁挂燃气表（ガスメーター）与双金属立管
    const gasMeter = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.24, 0.18),
        new THREE.MeshStandardMaterial({ color: 0xc8ccd6, roughness: 0.48, metalness: 0.26 })
    );
    gasMeter.position.set(-shopW * 0.5 - 0.08, 1.22, -1.36);
    const gasPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.24, 8), steelMat);
    gasPipe.position.set(-shopW * 0.5 - 0.08, 0.62, -1.36);
    shop.add(leftWin, leftWinVisor, leftLowWin, gasMeter, gasPipe);

    // 背面（-Z）真镂空门框铁质后门「裏口」+ 磨砂玻璃 + 滴水檐 + 2F 后窗遮雨檐 + 12 面光滑立管
    for (const dx of [-0.46, 0.46]) {
        const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.98, 0.10), steelMat);
        jamb.position.set(0.62 + dx, 0.99, -shopD * 0.5 - 0.04);
        shop.add(jamb);
    }
    const backDoorLintel = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.06, 0.10), steelMat);
    backDoorLintel.position.set(0.62, 1.98, -shopD * 0.5 - 0.04);
    const backDoorPanel = new THREE.Mesh(
        new THREE.BoxGeometry(0.86, 1.94, 0.04),
        new THREE.MeshStandardMaterial({ color: 0x9ea0b2, roughness: 0.58, metalness: 0.24 })
    );
    backDoorPanel.position.set(0.62, 0.97, -shopD * 0.5 - 0.025);
    const backDoorGlass = new THREE.Mesh(
        new THREE.PlaneGeometry(0.54, 0.58),
        new THREE.MeshStandardMaterial({ color: 0x4e5c74, roughness: 0.24, metalness: 0.34 })
    );
    backDoorGlass.rotation.y = Math.PI;
    backDoorGlass.position.set(0.62, 1.46, -shopD * 0.5 - 0.048);
    backDoorGlass.userData.noOutline = true;
    const backDoorHood = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.06, 0.34), steelMat);
    backDoorHood.position.set(0.62, 2.04, -shopD * 0.5 - 0.17);
    const backDoorHandle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.06), steelMat);
    backDoorHandle.position.set(0.92, 0.98, -shopD * 0.5 - 0.065);
    const backWin = buildRecessedWindow({ width: 1.12, height: 0.86, lit: false });
    backWin.rotation.y = Math.PI;
    backWin.position.set(-0.58, 3.24, -shopD * 0.5 - 0.079);
    const backWinVisor = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.04, 0.22), steelMat);
    backWinVisor.position.set(-0.58, 3.70, -shopD * 0.5 - 0.11);
    backWinVisor.rotation.x = -0.18;
    const backPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, shopH - 0.10, 12), pipeMat);
    backPipe.position.set(1.38, shopH * 0.5, -shopD * 0.5 - 0.05);
    shop.add(backDoorLintel, backDoorPanel, backDoorGlass, backDoorHood, backDoorHandle, backWin, backWinVisor, backPipe);

    // 屋檐四周挑出式混凝土线脚腰线（軒蛇腹）+ 天台防水板 + 女儿墙 + 水泥压顶盖板（笠木）
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(shopW + 0.10, 0.07, shopD + 0.10), concreteMat);
    cornice.position.y = shopH - 0.02;
    cornice.castShadow = true;
    shop.add(cornice);

    // 天台混凝土防水板 + 四周女儿墙 + 顶沿水泥压顶盖板（笠木）
    const roofFloor = new THREE.Mesh(new THREE.BoxGeometry(shopW - 0.24, 0.06, shopD - 0.24), roofDeckMat);
    roofFloor.position.y = shopH + 0.03;
    roofFloor.receiveShadow = true;
    shop.add(roofFloor);
    const paraH = 0.38;
    const pFront = new THREE.Mesh(new THREE.BoxGeometry(shopW, paraH, 0.16), parapetWallMat);
    pFront.position.set(0, shopH + paraH * 0.5, shopD * 0.5 - 0.08);
    const pBack = new THREE.Mesh(new THREE.BoxGeometry(shopW, paraH, 0.16), parapetWallMat);
    pBack.position.set(0, shopH + paraH * 0.5, -shopD * 0.5 + 0.08);
    const pLeft = new THREE.Mesh(new THREE.BoxGeometry(0.16, paraH, shopD), parapetWallMat);
    pLeft.position.set(-shopW * 0.5 + 0.08, shopH + paraH * 0.5, 0);
    const pRight = new THREE.Mesh(new THREE.BoxGeometry(0.16, paraH, shopD), parapetWallMat);
    pRight.position.set(shopW * 0.5 - 0.08, shopH + paraH * 0.5, 0);
    const capFront = new THREE.Mesh(new THREE.BoxGeometry(shopW + 0.04, 0.05, 0.20), concreteMat);
    capFront.position.set(0, shopH + paraH + 0.025, shopD * 0.5 - 0.08);
    const capBack = new THREE.Mesh(new THREE.BoxGeometry(shopW + 0.04, 0.05, 0.20), concreteMat);
    capBack.position.set(0, shopH + paraH + 0.025, -shopD * 0.5 + 0.08);
    const capLeft = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.05, shopD + 0.04), concreteMat);
    capLeft.position.set(-shopW * 0.5 + 0.08, shopH + paraH + 0.025, 0);
    const capRight = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.05, shopD + 0.04), concreteMat);
    capRight.position.set(shopW * 0.5 - 0.08, shopH + paraH + 0.025, 0);
    shop.add(pFront, pBack, pLeft, pRight, capFront, capBack, capLeft, capRight);

    // 前立面（+Z）：「山田酒店」招牌紧贴屋顶女儿墙下方（零大面积白墙空挡，完美复刻 frame_001/004 紧致构图！）
    const fasciaTex = createShopFasciaTexture('山田酒店', 'EST. 1953 · SAKE & TOBACCO');
    const fasciaFaceMat = new THREE.MeshStandardMaterial({ map: fasciaTex, roughness: 0.56 });
    const fasciaFrameMat = new THREE.MeshStandardMaterial({ color: 0xd4cfc8, roughness: 0.60 });
    const fascia = new THREE.Mesh(
        new THREE.BoxGeometry(3.36, 0.74, 0.16),
        [fasciaFrameMat, fasciaFrameMat, fasciaFrameMat, fasciaFrameMat, fasciaFaceMat, fasciaFrameMat]
    );
    fascia.position.set(0, 3.76, shopD * 0.5 + 0.08);
    fascia.castShadow = true;
    shop.add(fascia);

    // ★ 真 3D 标志性复古酒红遮阳雨棚（镀锌墙根压条 + 4 条 3D 帆布压骨 + 独立垂边 + 封闭侧帘 + 白色斜撑杆！）
    const awningTopMat = new THREE.MeshStandardMaterial({ map: createAwningTexture('酒・たばこ'), roughness: 0.72 });
    const awningRedSolid = new THREE.MeshStandardMaterial({ color: 0x761519, roughness: 0.74 });
    const awningRibMat = new THREE.MeshStandardMaterial({ color: 0x5c1014, roughness: 0.76 });
    const awningValanceMat = new THREE.MeshStandardMaterial({ map: createAwningValanceTexture(), roughness: 0.68 });

    const awningFlash = new THREE.Mesh(new THREE.BoxGeometry(3.46, 0.06, 0.08), steelMat);
    awningFlash.position.set(0, 3.44, shopD * 0.5 + 0.03);
    const awningSlope = new THREE.Mesh(
        tensionedCanvas(),
        [awningRedSolid, awningRedSolid, awningTopMat, awningRedSolid, awningRedSolid, awningRedSolid]
    );
    awningSlope.position.set(0, 3.16, shopD * 0.5 + 0.60);
    awningSlope.rotation.x = 0.44;
    awningSlope.castShadow = true;
    awningSlope.receiveShadow = true;
    // 4 道 3D 帆布骨架棱脊，立体光影瞬间拉满！
    for (const rx of [-1.14, -0.38, 0.38, 1.14]) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.022, 1.30), awningRibMat);
        rib.position.set(rx, 3.19, shopD * 0.5 + 0.60);
        rib.rotation.x = 0.44;
        rib.userData.noOutline = true;
        shop.add(rib);
    }

    const awningValance = new THREE.Mesh(
        new THREE.BoxGeometry(3.42, 0.24, 0.045),
        [awningRedSolid, awningRedSolid, awningRedSolid, awningRedSolid, awningValanceMat, awningRedSolid]
    );
    awningValance.position.set(0, 2.77, shopD * 0.5 + 1.20);
    awningValance.castShadow = true;

    const gussetShape = new THREE.Shape();
    gussetShape.moveTo(0, -0.23);
    gussetShape.lineTo(1.22, -0.23);
    gussetShape.lineTo(1.22, 0.01);
    gussetShape.lineTo(0, 0.58);
    gussetShape.closePath();
    const gussetGeo = new THREE.ExtrudeGeometry(gussetShape, { depth: 0.035, bevelEnabled: false });
    gussetGeo.rotateY(-Math.PI / 2);
    for (const sx of [-1.69, 1.71]) {
        const gusset = new THREE.Mesh(gussetGeo, awningRedSolid);
        gusset.position.set(sx, 2.88, shopD * 0.5 + 0.01);
        shop.add(gusset);
    }
    const whiteBraceMat = new THREE.MeshStandardMaterial({ color: 0xe2dfe8, roughness: 0.46, metalness: 0.28 });
    for (const sx of [-1.52, 1.52]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.040, 0.040, 1.12), whiteBraceMat);
        arm.position.set(sx, 2.76, shopD * 0.5 + 0.52);
        arm.rotation.x = -0.26;
        shop.add(arm);
    }
    shop.add(awningFlash, awningSlope, awningValance);
    if (isUltra) shop.add(buildShopLanterns());

    // 真 10cm 深内凹铁卷帘门门洞（加厚外挑混凝土门框 + 卷帘机箱滴水檐 + 3D 底部拉手锁鼻与不锈钢门栏！）
    const shutterBox = new THREE.Mesh(new THREE.BoxGeometry(2.90, 0.30, 0.28), concreteMat);
    shutterBox.position.set(0, 2.74, shopD * 0.5 + 0.08);
    shutterBox.castShadow = true;
    const shutterDrip = new THREE.Mesh(new THREE.BoxGeometry(2.96, 0.032, 0.32), steelMat);
    shutterDrip.position.set(0, 2.90, shopD * 0.5 + 0.09);
    for (const sx of [-1.36, 1.36]) {
        const jambOut = new THREE.Mesh(new THREE.BoxGeometry(0.10, 2.66, 0.14), concreteMat);
        jambOut.position.set(sx * 1.03, 1.33, shopD * 0.5 + 0.04);
        jambOut.castShadow = true;
        const track = new THREE.Mesh(new THREE.BoxGeometry(0.07, 2.64, 0.10), steelMat);
        track.position.set(sx, 1.32, shopD * 0.5 + 0.03);
        shop.add(jambOut, track);
    }
    const shutterFaceMat = new THREE.MeshStandardMaterial({ map: createShutterTexture(), roughness: 0.62, metalness: 0.22 });
    const shutter = new THREE.Mesh(
        pressedShutter(),
        [steelMat, steelMat, steelMat, steelMat, shutterFaceMat, steelMat]
    );
    shutter.position.set(0, 1.32, shopD * 0.5 - 0.012);
    shutter.receiveShadow = true;
    const shutterHandle = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.032, 0.055), steelMat);
    shutterHandle.position.set(0, 0.24, shopD * 0.5 + 0.03);
    const shutterThreshold = new THREE.Mesh(new THREE.BoxGeometry(2.84, 0.035, 0.18), steelMat);
    shutterThreshold.position.set(0, 0.018, shopD * 0.5 + 0.04);
    shop.add(shutterBox, shutterDrip, shutter, shutterHandle, shutterThreshold);

    // 右侧转角竖招「酒 やまだ」（干净 6 面材质 + 金属悬挑支架）
    const bladeFace = new THREE.MeshStandardMaterial({
        map: createVerticalSignTexture({ text: 'やまだ', badgeText: '酒', headerBg: '#a02022', bg: '#f3ede0', fg: '#262434', pixel: true }),
        roughness: 0.54,
    });
    const bladeEdge = new THREE.MeshStandardMaterial({ color: 0x383546, roughness: 0.56 });
    const sideBlade = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 1.88, 0.46),
        [bladeFace, bladeFace, bladeEdge, bladeEdge, bladeEdge, bladeEdge]
    );
    sideBlade.position.set(shopW * 0.5 + 0.14, 2.92, shopD * 0.5 - 0.20);
    sideBlade.castShadow = true;
    for (const by of [2.32, 3.52]) {
        const brk = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.045, 0.06), steelMat);
        brk.position.set(shopW * 0.5 + 0.05, by, shopD * 0.5 - 0.20);
        shop.add(brk);
    }
    shop.add(sideBlade);

    // 卷帘门左右立面装饰
    mountPoster('beer_poster', 0.34, 0.44, -1.56, 2.16, shopD * 0.5 + 0.02, 0);
    mountPoster('sake_crest', 0.28, 0.28, 1.56, 2.00, shopD * 0.5 + 0.02, 0);

    const plaqueTex = createOpenPlaqueTexture(true);
    const plaqueFace = new THREE.MeshStandardMaterial({ map: plaqueTex, roughness: 0.58 });
    const plaqueEdge = new THREE.MeshStandardMaterial({ color: 0x5c422c, roughness: 0.72 });
    const openPlaque = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.84, 0.042),
        [plaqueEdge, plaqueEdge, plaqueEdge, plaqueEdge, plaqueFace, plaqueEdge]
    );
    openPlaque.position.set(-1.56, 1.42, shopD * 0.5 + 0.04);

    const tabacoFace = new THREE.MeshStandardMaterial({ map: createTabacoSignTexture(), roughness: 0.52 });
    const tabacoEdge = new THREE.MeshStandardMaterial({ color: 0x881c1a, roughness: 0.58 });
    const tabacoSign = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.78, 0.042),
        [tabacoEdge, tabacoEdge, tabacoEdge, tabacoEdge, tabacoFace, tabacoEdge]
    );
    tabacoSign.position.set(1.56, 1.36, shopD * 0.5 + 0.04);
    shop.add(openPlaque, tabacoSign);

    /* ==================== 4. 顶楼精密设备资产（高位水箱 + 检修口 + 双精密空调 + 绿洒水壶 + 小乌鸦） ==================== */
    const roofEq = createRooftopEquipmentAsset();
    roofEq.position.set(0, shopH + 0.02, 0);
    shop.add(roofEq);

    /* ==================== 5. 侧巷（+X）：像素精密壁挂空调(冷媒管+多肉) + 21 瓶标签贩卖机 + 2×2扭蛋机黑猫 + 回收箱 ==================== */
    const wallAc = createPixelACUnitAsset({ wallMount: true });
    wallAc.rotation.y = Math.PI / 2;
    wallAc.position.set(shopW * 0.5 + 0.18, 2.74, -0.82);
    shop.add(wallAc);

    const acTube = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
            new THREE.Vector3(shopW * 0.5 + 0.20, 2.58, -0.48),
            new THREE.Vector3(shopW * 0.5 + 0.24, 2.42, -0.40),
            new THREE.Vector3(shopW * 0.5 + 0.06, 2.52, -0.34),
        ]), 10, 0.025, 8, false),
        pipeMat
    );
    acTube.userData.noOutline = true;
    shop.add(acTube);

    const miniPot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.080, 0.060, 0.12, 12),
        new THREE.MeshStandardMaterial({ color: 0xbc6842, roughness: 0.80 })
    );
    miniPot.position.set(shopW * 0.5 + 0.22, 3.10, -1.04);
    const miniSucculent = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.084, 0),
        new THREE.MeshStandardMaterial({ color: 0x448e4a, roughness: 0.72 })
    );
    miniSucculent.position.set(shopW * 0.5 + 0.22, 3.20, -1.04);
    miniSucculent.userData.noOutline = true;
    shop.add(miniPot, miniSucculent);

    const cornerVend = createCornerVendingAsset();
    cornerVend.rotation.y = Math.PI / 2;
    cornerVend.position.set(shopW * 0.5 + 0.34, 0, 0.72);
    shop.add(cornerVend);

    const recycleBin = createRecyclingBinAsset();
    recycleBin.rotation.y = Math.PI / 2;
    recycleBin.position.set(shopW * 0.5 + 0.28, 0, 1.56);
    shop.add(recycleBin);

    const gachaBank = createGachaponBankAsset();
    gachaBank.position.set(shopW * 0.5 + 0.28, 0, -0.60);
    shop.add(gachaBank);

    /* ==================== 6. 店门前生活堆头资产 + 红白护栏 + 黄黑横杆交通锥 ==================== */
    const clutter = createSakeCratesAndClutterAsset();
    clutter.position.set(0, 0, shopD * 0.5 + 0.42);
    shop.add(clutter);

    // 门前专属日式厚实红白钢管护栏（带圆底盘螺栓+红白分段反光环），完整露出 SAKURA 啤酒箱与茂密盆栽丛！
    const frontBarrier = createJapaneseGuardrailAsset(1.88, 0.66);
    frontBarrier.position.set(-0.68, 0, shopD * 0.5 + 1.24);
    shop.add(frontBarrier);

    root.add(shop);

    // 重型双反光环交通锥 + 真橡胶套环黄黑警示横杆！
    const coneBarSet = createTrafficConeBarAsset(1.66);
    coneBarSet.position.set(-2.09, 0.01, 2.52);
    root.add(coneBarSet);
    const hazardMat = new THREE.MeshStandardMaterial({ map: createHazardStripeTexture(false), roughness: 0.54 });

    /* ==================== 7. 日本 2 灯行人红绿灯 + 黄黑防撞桩 + 侧巷电线杆 + 金黄「ことり」出租车 ==================== */
    const pedSignal = createPedestrianSignalAsset();
    pedSignal.position.set(1.24, 0.14, 1.84);
    root.add(pedSignal);

    const bolBaseMat = new THREE.MeshStandardMaterial({ color: 0x24222c, roughness: 0.72 });
    for (const bx of [0.12, 0.68]) {
        const bolBase = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.18), bolBaseMat);
        bolBase.position.set(bx, 0.16, 1.90);
        const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 0.72, 14), hazardMat);
        bollard.position.set(bx, 0.14 + 0.36, 1.90);
        bollard.castShadow = true;
        bollard.userData.noOutline = true;
        const bolCap = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.05, 14), bolBaseMat);
        bolCap.position.set(bx, 0.14 + 0.73, 1.90);
        root.add(bolBase, bollard, bolCap);
    }

    // 街头细微生活叙事：遗弃银易拉罐 + 滚落棕酒瓶 + 飘落盲道边的小传单纸片
    const litterCan = new THREE.Mesh(
        new THREE.CylinderGeometry(0.026, 0.026, 0.085, 12),
        new THREE.MeshStandardMaterial({ color: 0xd6dee8, roughness: 0.36 })
    );
    litterCan.position.set(0.38, 0.18, 1.88);
    const rolledBottle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.024, 0.032, 0.24, 12),
        new THREE.MeshStandardMaterial({ color: 0x623a16, roughness: 0.24 })
    );
    rolledBottle.rotation.z = Math.PI / 2;
    rolledBottle.rotation.y = 0.58;
    rolledBottle.position.set(0.84, 0.17, -1.62);
    rolledBottle.userData.noOutline = true;
    const flyerMat = new THREE.MeshStandardMaterial({ color: 0xf6f2e8, roughness: 0.88 });
    for (const [fx, fz, ry] of [[0.88, 0.58, 0.4], [1.74, 0.08, -0.5]]) {
        const scrap = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.10), flyerMat);
        scrap.rotation.x = -Math.PI / 2;
        scrap.rotation.z = ry;
        scrap.position.set(fx, fx < 1.50 ? 0.155 : 0.016, fz);
        scrap.userData.noOutline = true;
        root.add(scrap);
    }
    root.add(litterCan, rolledBottle);

    // 精准嵌入排水侧沟里的真实铸铁条槽下水格栅
    const grateTopMat = new THREE.MeshStandardMaterial({ map: createStormGrateTexture(), roughness: 0.64, metalness: 0.44 });
    const grateSideMat = new THREE.MeshStandardMaterial({ color: 0x363846, roughness: 0.72, metalness: 0.44 });
    for (const [gx, gz, rotY] of [[-0.52, 2.34, 0], [1.76, 0.62, Math.PI / 2]]) {
        const grate = new THREE.Mesh(
            new THREE.BoxGeometry(0.56, 0.022, 0.21),
            [grateSideMat, grateSideMat, grateTopMat, grateSideMat, grateSideMat, grateSideMat]
        );
        grate.position.set(gx, 0.013, gz);
        grate.rotation.y = rotY;
        root.add(grate);
    }

    const alleyPole = createCornerAlleyPoleAsset();
    alleyPole.position.set(1.28, 0.14, -3.38);
    root.add(alleyPole);

    // 4 根自然垂坠悬链线电缆：精准从电线杆上下横担拉接至建筑侧墙 3 枚白瓷瓶绝缘子 + 接线盒！
    const cornerWires = buildCatenaryWires([
        { a: new THREE.Vector3(1.28, 5.41, -3.02), b: new THREE.Vector3(0.21, 4.03, -0.42), sag: 0.28 },
        { a: new THREE.Vector3(1.28, 5.41, -3.38), b: new THREE.Vector3(0.21, 4.03, -1.00), sag: 0.24 },
        { a: new THREE.Vector3(1.28, 5.41, -3.74), b: new THREE.Vector3(0.21, 4.03, -1.66), sag: 0.20 },
        { a: new THREE.Vector3(1.28, 4.60, -3.13), b: new THREE.Vector3(0.21, 3.82, -3.03), sag: 0.18 },
    ], { radius: 0.012, color: 0x201c2c });
    root.add(cornerWires);

    const taxi = createShowaTaxiAsset(isUltra);
    taxi.position.set(2.84, 0.01, -0.18);
    root.add(taxi);

    let rightBarrier;
    if (isUltra) {
        rightBarrier = createJapaneseGuardrailAsset(1.44, 0.68);
        rightBarrier.rotation.y = Math.PI / 2;
        rightBarrier.position.set(1.42, 0.14, -1.08);
        root.add(rightBarrier);
    }

    finishCorner(root, {
        shop, roofEq, wallAc, cornerVend, recycleBin, gachaBank, clutter, frontBarrier, rightBarrier,
        coneBarSet, pedSignal, manhole, alleyPole, rolledBottle,
    }, isUltra);

    const crow = roofEq.userData.crow;
    const crowHead = roofEq.userData.crowHead;
    const catTail = gachaBank.userData.catTail;
    if (crow) crow.userData.noMerge = true;
    if (catTail) catTail.userData.noMerge = true;
    pedSignal.userData.noMerge = true;
    openPlaque.userData.noMerge = true;
    fascia.userData.noMerge = true;

    // ★ 双层插画级描边体系：内折细钢笔线 (EdgesGeometry opacity 0.46) + 全屏深度斜率墨线 (PostFX inkStrength 0.80)！
    //    让黑猫、白兔、绿叶、橘子、交通锥、轮胎、水箱、天线与建筑棱角全部拥有均一丝绒日系手绘轮廓！
    attachOutlinesToGroup(root, { color: 0x221938, opacity: 0.46, threshold: 48 });
    groupRigidFaces(root);
    optimizeStaticDrawCalls(root);

    const signalCtrl = pedSignal.userData.signal;
    let lastShopKey = '';
    let lastPlaying = true;
    let lightPhase = 0;
    let lastSignalGreen = false;

    return {
        id: 'corner',
        root,
        isLight: true,
        bgColor: 0xeae3ea,
        fog: new THREE.Fog(0xeae3ea, 28, 60),
        envMood: 'pastel',
        exposure: 0.99,
        defaultOutline: true,
        fov: 25,
        orbitDist: 17.6,
        orbitHeight: 10.2,
        initialOrbitAngle: 0.74,
        // 像素插画手办后处理：全分辨率深度墨线轮廓 + 薰衣草紫画意 SSAO 缝隙暗部 + 清透棚拍白纸影调！
        postFx: {
            aoRadius: 0.44,
            aoBias: 0.011,
            aoStrength: 0.80,
            aoTint: [0.38, 0.28, 0.60],
            inkStrength: 0.80,
            inkColor: [0.145, 0.105, 0.235],
            bloomStrength: 0.02,
            bloomThreshold: 1.95,
            vignette: 0.03,
            warmth: 0.05,
            saturation: 1.08,
            contrast: 1.07,
        },
        shots: [
            // 0: 经典等距像素手办全景（天台水箱/八木天线/青葉町牌至底前「止まれ」与彩绘井盖四边充裕展柜留白！）
            { pos: [15.7, 13.45, 17.1], target: [-0.15, 1.26, -0.08] },
            // 1: 略退半步，让店头招牌和停在红白护栏外的配达车同框。
            { pos: [-4.85, 3.89, 13.18], target: [-1.49, 1.935, 0.14] },
            // 2: 副歌微距特写（柑橘箱、贩卖机与扭蛋机上的一猫一兔，保留前景车顶）
            { pos: [4.66, 3.35, 1.53], target: [0.37, 1.50, -1.57], macro: true },
            // 3: 间奏屋顶俯角（敦实高位水箱爬梯 + 双精密空调 + 检修口 + 绿洒水壶 + 折翼小乌鸦！）
            { pos: [5.68, 9.42, 5.51], target: [-1.52, 4.29, -1.21] },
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

            // 1. 按音乐节拍切换 2 灯像素行人小人（红站立 / 绿行走）
            lightPhase += dt * (0.22 + bass * 0.22);
            const isGreen = Math.floor(lightPhase) % 2 === 1;
            if (signalCtrl && isGreen !== lastSignalGreen) {
                lastSignalGreen = isGreen;
                signalCtrl.faceMat.map = isGreen ? signalCtrl.grnFaceTex : signalCtrl.redFaceTex;
                signalCtrl.faceMat.needsUpdate = true;
            }

            // 2. 屋顶小乌鸦随节拍歪头张望与轻跳
            if (crowHead) {
                crowHead.rotation.y = Math.sin(t * 2.2) * 0.42;
                crowHead.rotation.x = Math.sin(t * 4.4) * 0.14 - bass * 0.22;
            }
            if (crow) {
                crow.position.y = 0.41 + Math.max(0, Math.sin(t * 5.2)) * (0.02 + bass * 0.08);
            }

            // 3. 扭蛋机顶趴睡黑猫尾巴悠闲轻甩
            if (catTail) {
                catTail.rotation.y = Math.sin(t * 1.9) * 0.22;
            }
        },
    };
}
