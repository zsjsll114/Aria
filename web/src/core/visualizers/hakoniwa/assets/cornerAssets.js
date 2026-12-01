/* ============================================================
 * hakoniwa/assets/cornerAssets.js — 「街角杂货 · 山田酒店」像素手办游戏级资产包
 *
 * 对照 frame_001.jpg 精雕升级：
 *   - 昭和方盒黄色「ことり」出租车：真实斜风挡 ExtrudeGeometry 侧廓车身 + 清晰「TAXI」顶灯贴图 +
 *     绿底白字「品川500 12-34」像素车牌 + 镀铬横格栅 + 轮拱黑眉 + 贴地柔和接触阴影；
 *   - 完整 3×2 六联彩色扭蛋机阵列（54 颗 3D 彩色扭蛋球 + 趴睡黑猫 + 粉兔玩偶 + 紫布包）；
 *   - 全落地街景道具配备接触阴影（Contact AO Decal）+ 路沿排水铁箅子。
 * ============================================================ */
import { THREE } from '../threeRef.js';
import {
    createVendingFrontTexture,
    createVendingSideTexture,
    createRecyclingBinTexture,
    createGachaponTexture,
    createTaxiDoorTexture,
    createTaxiPlateTexture,
    createTaxiLanternTexture,
    createTrafficSignTexture,
    createVerticalSignTexture,
    createFloralManholeTexture,
} from '../textures/signAtlas.js';
import { buildContactShadow } from '../textures/materialLibrary.js';
import { buildACUnit } from '../props/streetProps.js';
import { buildPeaceLilyOrPalm } from '../props/foliageProps.js';

/** 1. 昭和方盒黄色出租车（ことり）：真实斜风挡车身轮廓 + TAXI 贴图顶灯 + 12-34 绿牌 + 接触阴影 */
export function createShowaTaxiAsset() {
    const g = new THREE.Group();
    g.name = 'asset_showa_taxi';

    const yellowMat = new THREE.MeshStandardMaterial({ color: 0xe6be38, roughness: 0.36, metalness: 0.14 });
    const doorTex = createTaxiDoorTexture();
    const doorMat = new THREE.MeshStandardMaterial({ map: doorTex, roughness: 0.38, metalness: 0.12 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x323640, roughness: 0.65, metalness: 0.35 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x262f44, roughness: 0.14, metalness: 0.50 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xdce2ea, roughness: 0.22, metalness: 0.82 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x1b1d24, roughness: 0.90 });

    // 下车身（左右车门带ことり徽章涂装）
    const lower = new THREE.Mesh(
        new THREE.BoxGeometry(1.66, 0.60, 3.68),
        [doorMat, doorMat, yellowMat, trimMat, yellowMat, yellowMat]
    );
    lower.position.y = 0.56;
    lower.castShadow = true;
    lower.receiveShadow = true;
    g.add(lower, buildContactShadow(2.05, 4.15, 0.62));

    // 真实倾斜风挡与后窗的昭和三厢梯形乘员舱（ExtrudeGeometry 侧影！）
    const cabShape = new THREE.Shape();
    cabShape.moveTo(-1.16, 0.85);
    cabShape.lineTo(0.86, 0.85);
    cabShape.lineTo(0.56, 1.52);
    cabShape.lineTo(-0.96, 1.52);
    cabShape.closePath();
    const cabGeo = new THREE.ExtrudeGeometry(cabShape, { depth: 1.48, bevelEnabled: false });
    cabGeo.translate(0, 0, -0.74);
    cabGeo.rotateY(-Math.PI / 2); // 将原 X(长) 转向 +Z(车头方向)，原 Z(宽) 转向 X
    const cabin = new THREE.Mesh(cabGeo, yellowMat);
    cabin.castShadow = true;
    const hoodLine = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.04, 1.05), yellowMat);
    hoodLine.position.set(0, 0.87, 1.28);
    g.add(cabin, hoodLine);

    // 贴合倾斜前风挡与后窗的深色玻璃 + 左右车窗 + B 柱
    const fWin = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.56, 0.05), glassMat);
    fWin.position.set(0, 1.18, 0.72);
    fWin.rotation.x = -0.42;
    const rWin = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.52, 0.05), glassMat);
    rWin.position.set(0, 1.18, -1.07);
    rWin.rotation.x = 0.28;
    const sWin = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.44, 1.52), glassMat);
    sWin.position.set(0, 1.19, -0.18);
    const bPillar = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.48, 0.09), yellowMat);
    bPillar.position.set(0, 1.19, -0.16);
    g.add(fWin, rWin, sWin, bPillar);

    // 双雨刷 + 左右外后视镜
    for (const sx of [-0.32, 0.24]) {
        const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.022, 0.022), trimMat);
        wiper.position.set(sx, 0.94, 0.86);
        wiper.rotation.z = 0.16;
        g.add(wiper);
    }
    for (const sx of [-0.84, 0.84]) {
        const mirrorArm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 0.03), trimMat);
        mirrorArm.position.set(sx, 0.96, 0.64);
        const mirrorHead = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.11, 0.12), trimMat);
        mirrorHead.position.set(sx + (sx > 0 ? 0.06 : -0.06), 0.98, 0.64);
        g.add(mirrorArm, mirrorHead);
    }

    // 挡风玻璃内发光红牌「空車」+ 带 TAXI 印刷图的发光顶灯 + 鞭状天线
    const vacant = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.10, 0.04), new THREE.MeshBasicMaterial({ color: 0xe84038 }));
    vacant.position.set(-0.36, 0.99, 0.82);
    vacant.userData.noOutline = true;

    const lanternTex = createTaxiLanternTexture();
    const lanternFace = new THREE.MeshStandardMaterial({
        map: lanternTex,
        emissiveMap: lanternTex,
        emissive: new THREE.Color(0xffe4a0),
        emissiveIntensity: 0.45,
        roughness: 0.35,
    });
    const lanternPlain = new THREE.MeshStandardMaterial({ color: 0xfbf7ea, roughness: 0.4 });
    const lantern = new THREE.Mesh(
        new THREE.BoxGeometry(0.56, 0.19, 0.24),
        [lanternPlain, lanternPlain, lanternPlain, lanternPlain, lanternFace, lanternFace]
    );
    lantern.position.set(0, 1.61, 0.04);
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.014, 0.56, 5), trimMat);
    antenna.position.set(0.66, 1.76, 0.38);
    g.add(vacant, lantern, antenna);

    // 保险杠、镀铬横格栅、大灯、转向灯与清晰「品川500 12-34」绿车牌
    const fBumper = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.18, 0.24), trimMat);
    fBumper.position.set(0, 0.34, 1.85);
    const rBumper = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.18, 0.22), trimMat);
    rBumper.position.set(0, 0.34, -1.85);
    const grilleBg = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.24, 0.05), trimMat);
    grilleBg.position.set(0, 0.58, 1.84);
    for (let i = -2; i <= 2; i++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(0.80, 0.018, 0.07), chromeMat);
        slat.position.set(0, 0.58 + i * 0.044, 1.85);
        g.add(slat);
    }
    const plateMat = new THREE.MeshStandardMaterial({ map: createTaxiPlateTexture(), roughness: 0.42 });
    const plate = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.19, 0.04),
        [trimMat, trimMat, trimMat, trimMat, plateMat, plateMat]
    );
    plate.position.set(0, 0.34, 1.98);
    g.add(fBumper, rBumper, grilleBg, plate);

    const hlMat = new THREE.MeshStandardMaterial({ color: 0xfff8e2, emissive: 0xffe6a6, emissiveIntensity: 0.54 });
    const blinkMat = new THREE.MeshStandardMaterial({ color: 0xf29628, emissive: 0xd67418, emissiveIntensity: 0.38 });
    const tlMat = new THREE.MeshStandardMaterial({ color: 0xd93830, emissive: 0xb82420, emissiveIntensity: 0.40 });
    for (const sx of [-0.58, 0.58]) {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.06), hlMat);
        hl.position.set(sx, 0.58, 1.84);
        const turn = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.07, 0.06), blinkMat);
        turn.position.set(sx * 1.15, 0.36, 1.96);
        const tl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.06), tlMat);
        tl.position.set(sx, 0.58, -1.84);
        g.add(hl, turn, tl);
    }

    for (const sx of [-0.82, 0.82]) {
        for (const sz of [-1.14, 1.14]) {
            const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 16), tireMat);
            tire.rotation.z = Math.PI / 2;
            tire.position.set(sx, 0.32, sz);
            tire.castShadow = true;
            const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.24, 14), chromeMat);
            hub.rotation.z = Math.PI / 2;
            hub.position.set(sx, 0.32, sz);
            g.add(tire, hub);
        }
    }

    g.userData.assetMeta = { id: 'showa_taxi', category: 'vehicle', size: [1.76, 1.85, 3.9] };
    return g;
}

/** 2. 完整 3×2 六联彩色叠放扭蛋机阵列 + 54 颗 3D 扭蛋球 + 趴睡黑猫/粉兔/紫小包！（复刻 frame_001.jpg） */
export function createGachaponBankAsset() {
    const g = new THREE.Group();
    g.name = 'asset_gachapon_bank';
    const specs = [
        { col: '#52a8e8', price: '200円', x: 0, y: 0.0, z: 0.46 },
        { col: '#ec7ca4', price: '300円', x: 0, y: 0.84, z: 0.46 },
        { col: '#58b874', price: '200円', x: 0, y: 0.0, z: 0.0 },
        { col: '#f2c444', price: '100円', x: 0, y: 0.84, z: 0.0 },
        { col: '#4cc4cc', price: '200円', x: 0, y: 0.0, z: -0.46 },
        { col: '#f08268', price: '300円', x: 0, y: 0.84, z: -0.46 },
    ];
    const capsuleGeo = new THREE.SphereGeometry(0.042, 8, 6);
    const capsuleMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.24, metalness: 0.06 });
    const capsules = new THREE.InstancedMesh(capsuleGeo, capsuleMat, 54);
    const dummy = new THREE.Object3D();
    const capCols = [0xef5858, 0xf5c842, 0x4ca8ec, 0x62c472, 0xd878de, 0xf28c42];
    let ci = 0;

    for (const s of specs) {
        const tex = createGachaponTexture(s.col, s.price);
        const sideM = new THREE.MeshStandardMaterial({ color: s.col, roughness: 0.46 });
        const frontM = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.40 });
        const unit = new THREE.Mesh(
            new THREE.BoxGeometry(0.52, 0.82, 0.44),
            [frontM, sideM, sideM, sideM, sideM, sideM]
        );
        unit.position.set(s.x, s.y + 0.41, s.z);
        unit.castShadow = true;
        g.add(unit);

        const knob = new THREE.Mesh(
            new THREE.CylinderGeometry(0.052, 0.052, 0.04, 10),
            new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 })
        );
        knob.rotation.z = Math.PI / 2;
        knob.position.set(s.x + 0.27, s.y + 0.24, s.z);
        g.add(knob);

        for (let k = 0; k < 9; k++) {
            dummy.position.set(
                s.x + 0.19 + (k % 2) * 0.03,
                s.y + 0.43 + Math.floor(k / 3) * 0.092,
                s.z - 0.10 + (k % 3) * 0.10
            );
            dummy.updateMatrix();
            capsules.setMatrixAt(ci, dummy.matrix);
            capsules.setColorAt(ci, new THREE.Color(capCols[(ci + k) % capCols.length]));
            ci++;
        }
    }
    capsules.instanceMatrix.needsUpdate = true;
    if (capsules.instanceColor) capsules.instanceColor.needsUpdate = true;
    g.add(capsules, buildContactShadow(0.75, 1.56, 0.50));

    // 趴在顶上的小黑猫 + 粉兔玩偶 + 淡紫小靠枕
    const cat = new THREE.Group();
    cat.name = 'asset_sleeping_cat';
    cat.position.set(0.04, 1.66, -0.34);
    const furMat = new THREE.MeshStandardMaterial({ color: 0x212028, roughness: 0.85 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.34), furMat);
    body.position.y = 0.07;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.15, 0.18), furMat);
    head.position.set(0.08, 0.14, 0.14);
    for (const ez of [-0.06, 0.06]) {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.08, 4), furMat);
        ear.position.set(0.08, 0.24, 0.14 + ez);
        cat.add(ear);
    }
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.24), furMat);
    tail.position.set(-0.08, 0.06, -0.20);
    tail.rotation.y = 0.42;
    cat.add(body, head, tail);
    g.add(cat);

    const plush = new THREE.Group();
    plush.position.set(0.06, 1.66, 0.14);
    const pinkMat = new THREE.MeshStandardMaterial({ color: 0xf4c8d8, roughness: 0.82 });
    const pHead = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.15, 0.16), pinkMat);
    pHead.position.y = 0.08;
    for (const ez of [-0.045, 0.045]) {
        const ear = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.14, 0.04), pinkMat);
        ear.position.set(0, 0.21, ez);
        plush.add(ear);
    }
    plush.add(pHead);
    const pillow = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.14, 0.28),
        new THREE.MeshStandardMaterial({ color: 0x8e72b8, roughness: 0.88 })
    );
    pillow.position.set(0.0, 1.73, 0.44);
    pillow.rotation.y = 0.24;
    g.add(plush, pillow);

    g.userData.catTail = tail;
    g.userData.assetMeta = { id: 'gachapon_bank', category: 'commercial', size: [0.62, 1.98, 1.42] };
    return g;
}

/** 3. 街角像素专属贩卖机（「アオ/お茶/NEW」+ 柑橘纸箱 + 黄色酒瓶箱 + 接触阴影） */
export function createCornerVendingAsset() {
    const g = new THREE.Group();
    g.name = 'asset_corner_vending';
    const w = 1.02;
    const h = 1.84;
    const d = 0.62;

    const frontTex = createVendingFrontTexture({ pixel: true, lit: true, accentHex: '#d83630', banner: '110円' });
    const sideTex = createVendingSideTexture();
    const frontMat = new THREE.MeshStandardMaterial({
        map: frontTex,
        emissiveMap: frontTex,
        emissive: new THREE.Color(0xfff5e4),
        emissiveIntensity: 0.45,
        roughness: 0.34,
    });
    const sideMat = new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.48 });
    const plainMat = new THREE.MeshStandardMaterial({ color: 0xeae8ee, roughness: 0.52 });

    const body = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        [sideMat, sideMat, plainMat, plainMat, frontMat, plainMat]
    );
    body.position.y = h * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body, buildContactShadow(w + 0.26, d + 0.26, 0.52));

    const cardMat = new THREE.MeshStandardMaterial({ color: 0xc9a46c, roughness: 0.92 });
    const mikanBox = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.36, 0.42), cardMat);
    mikanBox.position.set(-0.22, h + 0.18, 0.04);
    mikanBox.rotation.y = 0.12;
    mikanBox.castShadow = true;
    for (const sx of [-0.24, 0.24]) {
        const flap = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.02, 0.40), cardMat);
        flap.position.set(-0.22 + sx * 1.15, h + 0.39, 0.04);
        flap.rotation.z = sx > 0 ? 0.48 : -0.48;
        g.add(flap);
    }
    const yelCrate = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 0.22, 0.32),
        new THREE.MeshStandardMaterial({ color: 0xdcb438, roughness: 0.62 })
    );
    yelCrate.position.set(0.24, h + 0.11, -0.02);
    const botGeo = new THREE.CylinderGeometry(0.018, 0.026, 0.22, 6);
    const botMat = new THREE.MeshStandardMaterial({ color: 0x6e4a22, roughness: 0.25 });
    const bots = new THREE.InstancedMesh(botGeo, botMat, 9);
    const dummy = new THREE.Object3D();
    let bi = 0;
    for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
            dummy.position.set(0.14 + c * 0.10, h + 0.24, -0.10 + r * 0.09);
            dummy.updateMatrix();
            bots.setMatrixAt(bi++, dummy.matrix);
        }
    }
    bots.instanceMatrix.needsUpdate = true;
    g.add(mikanBox, yelCrate, bots);

    g.userData.assetMeta = { id: 'corner_vending', category: 'commercial', size: [1.05, 2.26, 0.66] };
    return g;
}

/** 4. 双孔分类回收箱 + 散落空绿瓶 + 接触阴影 */
export function createRecyclingBinAsset() {
    const g = new THREE.Group();
    g.name = 'asset_recycling_bin';
    const frontMat = new THREE.MeshStandardMaterial({ map: createRecyclingBinTexture(), roughness: 0.52 });
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xb0b6d0, roughness: 0.56 });
    const bin = new THREE.Mesh(
        new THREE.BoxGeometry(0.56, 0.88, 0.46),
        [bodyMat, bodyMat, bodyMat, bodyMat, frontMat, bodyMat]
    );
    bin.position.y = 0.44;
    bin.castShadow = true;
    const hood = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.14, 0.48), bodyMat);
    hood.position.y = 0.92;
    const strayBottle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.018, 0.032, 0.24, 7),
        new THREE.MeshStandardMaterial({ color: 0x458042, roughness: 0.20, metalness: 0.1 })
    );
    strayBottle.position.set(0.36, 0.12, 0.14);
    g.add(bin, hood, strayBottle, buildContactShadow(0.76, 0.66, 0.48));
    g.userData.assetMeta = { id: 'recycling_bin', category: 'street_prop', size: [0.76, 1.0, 0.48] };
    return g;
}

/** 5. 店门前啤酒箱堆头 + 立式不锈钢红箍烟灰桶 + 灭火器 + 纸箱 + 盆栽 + 接触阴影 */
export function createSakeCratesAndClutterAsset() {
    const g = new THREE.Group();
    g.name = 'asset_shopfront_clutter';

    const makeCrate = (hex, x, y, z) => {
        const c = new THREE.Group();
        c.position.set(x, y, z);
        const box = new THREE.Mesh(
            new THREE.BoxGeometry(0.50, 0.30, 0.38),
            new THREE.MeshStandardMaterial({ color: hex, roughness: 0.56 })
        );
        box.position.y = 0.15;
        box.castShadow = true;
        c.add(box);
        const bGeo = new THREE.CylinderGeometry(0.020, 0.030, 0.26, 6);
        const bMat = new THREE.MeshStandardMaterial({ color: 0x5c3e1e, roughness: 0.22 });
        const inst = new THREE.InstancedMesh(bGeo, bMat, 12);
        const dummy = new THREE.Object3D();
        let i = 0;
        for (let r = 0; r < 3; r++) {
            for (let col = 0; col < 4; col++) {
                dummy.position.set(-0.15 + col * 0.10, 0.26, -0.10 + r * 0.10);
                dummy.updateMatrix();
                inst.setMatrixAt(i++, dummy.matrix);
            }
        }
        inst.instanceMatrix.needsUpdate = true;
        c.add(inst);
        g.add(c);
    };

    makeCrate(0xd8b236, -0.82, 0, 0.05);
    makeCrate(0xc83434, -0.84, 0.30, 0.04);
    makeCrate(0x3a6cc2, -0.26, 0, 0.12);

    const sakeMat = new THREE.MeshStandardMaterial({ color: 0x3f6e3c, roughness: 0.22 });
    for (const [bx, bz] of [[-0.58, 0.34], [-0.48, 0.38], [-1.14, 0.26]]) {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.038, 0.34, 7), sakeMat);
        b.position.set(bx, 0.17, bz);
        g.add(b);
    }

    const plant = buildPeaceLilyOrPalm({ palm: false, scale: 0.90, potColor: 0x456da4 });
    plant.position.set(0.28, 0, 0.06);
    g.add(plant);

    const cardMat = new THREE.MeshStandardMaterial({ color: 0xc6a06e, roughness: 0.90 });
    const box1 = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.32, 0.34), cardMat);
    box1.position.set(0.76, 0.16, 0.05);
    const box2 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 0.26), cardMat);
    box2.position.set(0.74, 0.43, 0.02);
    box2.rotation.y = 0.28;

    const extBody = new THREE.Mesh(
        new THREE.CylinderGeometry(0.082, 0.082, 0.48, 10),
        new THREE.MeshStandardMaterial({ color: 0xd02e2a, roughness: 0.34 })
    );
    extBody.position.set(-1.42, 0.24, 0.02);
    const extHead = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.09, 8), new THREE.MeshStandardMaterial({ color: 0x22252b }));
    extHead.position.set(-1.42, 0.52, 0.02);

    const ashPole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.13, 0.64, 12),
        new THREE.MeshStandardMaterial({ color: 0x9ca4b0, roughness: 0.35, metalness: 0.55 })
    );
    ashPole.position.set(1.24, 0.32, 0.16);
    const ashBand = new THREE.Mesh(
        new THREE.CylinderGeometry(0.116, 0.116, 0.08, 12),
        new THREE.MeshStandardMaterial({ color: 0xc63230, roughness: 0.45 })
    );
    ashBand.position.set(1.24, 0.48, 0.16);
    const ashTop = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.13, 0.09, 12), new THREE.MeshStandardMaterial({ color: 0x3b404a, roughness: 0.5 }));
    ashTop.position.set(1.24, 0.66, 0.16);

    const clutterShadow = buildContactShadow(3.05, 0.85, 0.46);
    clutterShadow.position.set(-0.08, 0.008, 0.10);

    g.add(box1, box2, extBody, extHead, ashPole, ashBand, ashTop, clutterShadow);
    g.userData.assetMeta = { id: 'shopfront_clutter', category: 'prop_cluster' };
    return g;
}

/** 6. 带遮光罩、小黄按钮盒与「押ボタン式」牌的街角行人信号灯柱 */
export function createPedestrianSignalAsset() {
    const g = new THREE.Group();
    g.name = 'asset_pedestrian_signal';
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xb2b8c2, roughness: 0.46, metalness: 0.45 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x262a34, roughness: 0.52 });

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.075, 4.10, 10), poleMat);
    shaft.position.y = 2.05;
    shaft.castShadow = true;

    const pushPlate = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.62, 0.045),
        new THREE.MeshStandardMaterial({ map: createTrafficSignTexture('pushbutton'), roughness: 0.45 })
    );
    pushPlate.position.set(0, 1.88, 0.10);

    const btnBox = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.34, 0.14),
        new THREE.MeshStandardMaterial({ color: 0xe6be32, roughness: 0.45 })
    );
    btnBox.position.set(0, 1.24, 0.12);
    const btnCircle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, 0.04, 10),
        new THREE.MeshStandardMaterial({ color: 0xe4e8ee, metalness: 0.65, roughness: 0.25 })
    );
    btnCircle.rotation.x = Math.PI / 2;
    btnCircle.position.set(0, 1.24, 0.19);

    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.88, 0.28), darkMat);
    housing.position.set(0.16, 3.25, 0.06);
    for (const ly of [3.56, 3.26, 2.98]) {
        const visor = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.03, 0.14), darkMat);
        visor.position.set(0.16, ly + 0.11, 0.24);
        g.add(visor);
    }

    const redLampMat = new THREE.MeshBasicMaterial({ color: 0xff3b30 });
    const ambLampMat = new THREE.MeshBasicMaterial({ color: 0x3b3014 });
    const grnLampMat = new THREE.MeshBasicMaterial({ color: 0x163b22 });
    const lRed = new THREE.Mesh(new THREE.CircleGeometry(0.095, 12), redLampMat);
    lRed.position.set(0.16, 3.56, 0.205);
    lRed.userData.noOutline = true;
    const lAmb = new THREE.Mesh(new THREE.CircleGeometry(0.095, 12), ambLampMat);
    lAmb.position.set(0.16, 3.26, 0.205);
    lAmb.userData.noOutline = true;
    const lGrn = new THREE.Mesh(new THREE.CircleGeometry(0.095, 12), grnLampMat);
    lGrn.position.set(0.16, 2.98, 0.205);
    lGrn.userData.noOutline = true;

    g.add(shaft, pushPlate, btnBox, btnCircle, housing, lRed, lAmb, lGrn);
    g.userData.lamps = { redLampMat, ambLampMat, grnLampMat };
    g.userData.assetMeta = { id: 'pedestrian_signal', category: 'street_prop', size: [0.55, 4.1, 0.45] };
    return g;
}

/** 7. 顶楼精密设备组：支架蓄水箱 + 双空调主机 + 绿洒水壶 + 屋顶小乌鸦 */
export function createRooftopEquipmentAsset() {
    const g = new THREE.Group();
    g.name = 'asset_rooftop_equipment';
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x4b5260, roughness: 0.48, metalness: 0.58 });
    const tankMat = new THREE.MeshStandardMaterial({ color: 0xc2ccd6, roughness: 0.46, metalness: 0.24 });

    const tank = new THREE.Group();
    tank.position.set(-0.92, 0, -0.78);
    for (const sx of [-0.34, 0.34]) {
        for (const sz of [-0.34, 0.34]) {
            const leg = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.56, 0.055), steelMat);
            leg.position.set(sx, 0.28, sz);
            tank.add(leg);
        }
    }
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.92, 14), tankMat);
    drum.position.y = 0.98;
    drum.castShadow = true;
    const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.46, 0.18, 14), tankMat);
    dome.position.y = 1.52;
    const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.22, 8), steelMat);
    vent.position.set(0.20, 1.58, 0);
    tank.add(drum, dome, vent);
    g.add(tank);

    const ac1 = buildACUnit({ wallMount: false });
    ac1.position.set(0.84, 0.30, -0.82);
    ac1.rotation.y = Math.PI * 0.5;
    const ac2 = buildACUnit({ wallMount: false });
    ac2.position.set(0.84, 0.30, 0.14);
    ac2.rotation.y = Math.PI * 0.5;
    g.add(ac1, ac2);

    const can = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.12, 0.22, 10),
        new THREE.MeshStandardMaterial({ color: 0x4ca85a, roughness: 0.45 })
    );
    can.position.set(-0.22, 0.11, 0.85);
    g.add(can);

    const crow = new THREE.Group();
    crow.name = 'asset_rooftop_crow';
    crow.position.set(1.42, 0.42, 1.66);
    crow.rotation.y = 0.45;
    const crowMat = new THREE.MeshStandardMaterial({ color: 0x1d2028, roughness: 0.72 });
    const beakMat = new THREE.MeshStandardMaterial({ color: 0x3c404a, roughness: 0.5 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.28), crowMat);
    body.position.y = 0.18;
    body.rotation.x = -0.25;
    const head = new THREE.Group();
    head.position.set(0, 0.27, 0.11);
    head.add(new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.12), crowMat));
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.09, 5), beakMat);
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, -0.01, 0.09);
    head.add(beak);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.03, 0.16), crowMat);
    tail.position.set(0, 0.14, -0.18);
    tail.rotation.x = -0.35;
    crow.add(body, head, tail);
    g.add(crow);

    g.userData.crow = crow;
    g.userData.crowHead = head;
    g.userData.fans = [ac1.userData.fanHub, ac2.userData.fanHub].filter(Boolean);
    g.userData.assetMeta = { id: 'rooftop_equipment', category: 'rooftop' };
    return g;
}

/** 8. 侧巷诊所招牌电线杆（黄黑警示带 + 「みどり歯科」绿牌 + 「青葉町」蓝牌 + 电表箱） */
export function createCornerAlleyPoleAsset() {
    const g = new THREE.Group();
    g.name = 'asset_corner_alley_pole';
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x9ea4ae, roughness: 0.80 });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.112, 6.25, 10), poleMat);
    shaft.position.y = 3.125;
    shaft.castShadow = true;
    g.add(shaft);

    const yel = new THREE.MeshStandardMaterial({ color: 0xe6be2e, roughness: 0.55 });
    const blk = new THREE.MeshStandardMaterial({ color: 0x1c1e24, roughness: 0.65 });
    for (let i = 0; i < 8; i++) {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.116, 0.118, 0.16, 10), i % 2 === 0 ? yel : blk);
        b.position.y = 0.24 + i * 0.16;
        b.userData.noOutline = true;
        g.add(b);
    }

    const clinicSign = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, 1.72, 0.42),
        new THREE.MeshStandardMaterial({
            map: createVerticalSignTexture({ text: 'みどり歯科', headerBg: '#3c8a50', badgeText: '歯', bg: '#f6faf6', fg: '#235e33', pixel: true }),
            roughness: 0.48,
        })
    );
    clinicSign.position.set(0, 3.65, 0.24);

    const addrSign = new THREE.Mesh(
        new THREE.BoxGeometry(0.07, 1.15, 0.30),
        new THREE.MeshStandardMaterial({
            map: createVerticalSignTexture({ text: '青葉町', bg: '#2f65a8', fg: '#ffffff', border: '#ffffff', pixel: true }),
            roughness: 0.48,
        })
    );
    addrSign.position.set(0.15, 5.25, 0);

    const meterBox = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 1.24, 0.34),
        new THREE.MeshStandardMaterial({ color: 0xd0d4dc, roughness: 0.52, metalness: 0.25 })
    );
    meterBox.position.set(-0.46, 0.62, -0.04);
    meterBox.castShadow = true;

    g.add(clinicSign, addrSign, meterBox);
    g.userData.assetMeta = { id: 'corner_alley_pole', category: 'street_prop' };
    return g;
}

/** 9. 东京彩绘花卉井盖 */
export function createFloralManholeAsset() {
    const g = new THREE.Group();
    g.name = 'asset_floral_manhole';
    const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.40, 0.42, 0.028, 18),
        new THREE.MeshStandardMaterial({ map: createFloralManholeTexture(), roughness: 0.56, metalness: 0.35 })
    );
    disc.position.y = 0.014;
    disc.userData.noOutline = true;
    g.add(disc);
    return g;
}
