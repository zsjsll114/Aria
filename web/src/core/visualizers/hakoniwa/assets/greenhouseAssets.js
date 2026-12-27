/* ============================================================
 * hakoniwa/assets/greenhouseAssets.js — 「晴日花房 · しずく花店」Blender 级零穿模精工资产包
 *
 * 严格遵循真实建筑尺度与毫米级净距（所有资产锚点 y=0 落地，含接触 AO 阴影与 assetMeta）：
 *   1. createConservatoryAsset()       — 8 跨奶白烤漆钢构玻璃温室（陶砖地板 + 7辐半圆拱花窗 +
 *                                        山墙玻璃与垂梃 + 3扇真正中空玻璃通风天窗与撑杆 +
 *                                        雨槽弯管攀藤落水管 + 锻铁卷草玻璃雨棚 + 双开格子薄荷门）
 *   2. createCutFlowerBenchAsset()     — 室内沿右玻璃墙 7 桶镀锌鲜花陈列长凳（全真茎零悬空！）
 *   3. createFloristWorkbenchAsset()   — 木纹花艺工坊工作台（抽屉铜拉手 + 洞洞板实体剪刀/花铲/麻绳 + 圆凳）
 *   4. createAFramePlantStandAsset()   — 木纹阶梯花架（支持「観葉植物」木匾 + 多肉/12格育苗盘/绣球/向日葵）
 *   5. createJapaneseHouseAsset()      — 左侧二层日式青瓦民宅（抹灰质感墙 + 轩天/破风板/雨樋/鬼瓦 +
 *                                        2F 双轨拉窗与卷草花栏 + 侧墙双窗 + 1F 玄关雨棚/信箱/壁灯/圆冠树 + 出窗格子）
 *   6. createUmbrellaStandAsset()      — 蓝白条纹陶瓷伞桶 + 实杆卷布弯柄长雨伞
 *   7. createFloristBarrowAsset()      — 8辐真轮木条手推花车 + 复古长嘴莲蓬头镀锌浇水壶
 *   8. createNeighborhoodBoardAsset()  — 水泥柱脚 + 托架斜顶 + 玻璃橱窗町内会布告栏
 *   9. createParkBenchAsset()          — S 型卷草铸铁侧架 + 6 条倒角实木公园长椅
 *  10. createChalkboardEaselAsset()    — 实木斜接边框 + 顶部黄铜合页 + 侧链 + 粉笔槽 A 字黑板立牌
 * ============================================================ */
import { THREE } from '../threeRef.js';
import { buildWisteria, foldedUmbrellaGeometry } from '../props/miniatureDetails.js';
import {
    createBrickTextures,
    createKawaraRoofTextures,
    createConservatoryGlassTextures,
    createPegboardTexture,
    createGreenhouseSignTexture,
    createVerticalSignTexture,
    createBulletinBoardTexture,
    createKanyoPlantSignTexture,
    toTexture,
} from '../textures/signAtlas.js';
import {
    createWarmWoodGrainTextures,
    createJapaneseStuccoTextures,
    createTerracottaTileFloorTextures,
    createPaintedEnamelTextures,
    buildContactShadow,
} from '../textures/materialLibrary.js';
import { buildRecessedWindow, buildACUnit } from '../props/streetProps.js';
import {
    buildFlowerBucket,
    buildSunflowerBucket,
    buildSucculentPot,
    buildSeedlingTray,
    buildClimbingIvy,
    buildPlantPot,
    buildTopiaryPot,
} from '../props/foliageProps.js';

/** 程序化手绘水彩花卉挂画贴图 */
function createWatercolorPrintTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 320;
    const g = c.getContext('2d');
    g.fillStyle = '#f6f1e6';
    g.fillRect(0, 0, 256, 320);
    g.strokeStyle = '#c8bca6';
    g.lineWidth = 10;
    g.strokeRect(10, 10, 236, 300);
    g.fillStyle = 'rgba(138, 124, 210, 0.55)';
    g.beginPath(); g.arc(128, 134, 54, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(182, 166, 236, 0.65)';
    g.beginPath(); g.arc(114, 118, 34, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#4c7a48';
    g.lineWidth = 6;
    g.beginPath(); g.moveTo(128, 186); g.quadraticCurveTo(122, 235, 134, 276); g.stroke();
    g.fillStyle = '#5a8e52';
    g.beginPath(); g.ellipse(98, 224, 26, 12, -0.5, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(156, 236, 24, 11, 0.5, 0, Math.PI * 2); g.fill();
    return toTexture(c);
}

/** 门口悬挂小木牌「OPEN · 10:00 - 19:00」贴图（暖木涂漆微肌理 + 细枝叶分隔线！） */
function createOpenHangTexture() {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, '#f6eedc');
    gr.addColorStop(1, '#e7dabf');
    g.fillStyle = gr;
    g.fillRect(0, 0, 512, 256);
    g.strokeStyle = '#5c4228';
    g.lineWidth = 10;
    g.strokeRect(12, 12, 488, 232);
    g.strokeStyle = 'rgba(92,66,40,0.38)';
    g.lineWidth = 3;
    g.strokeRect(24, 24, 464, 208);
    g.fillStyle = '#254230';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '800 84px Georgia, serif';
    g.fillText('OPEN', 256, 102);
    // 细枝条分隔线与小绿叶
    g.strokeStyle = '#6c8c68';
    g.lineWidth = 3;
    g.beginPath(); g.moveTo(106, 152); g.lineTo(406, 152); g.stroke();
    g.fillStyle = '#5c8a5e';
    g.beginPath(); g.ellipse(256, 152, 14, 7, 0, 0, Math.PI * 2); g.fill();
    g.font = '700 36px "Noto Sans SC", sans-serif';
    g.fillStyle = '#4e3c28';
    g.fillText('10:00  -  19:00', 256, 198);
    return toTexture(c);
}

/** 门口椰棕 WELCOME 地垫贴图 */
function createDoormatTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#a47d50';
    g.fillRect(0, 0, 256, 128);
    g.strokeStyle = '#6c4d2b';
    g.lineWidth = 8;
    g.strokeRect(10, 10, 236, 108);
    g.fillStyle = '#4b331b';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '800 32px Georgia, serif';
    g.fillText('WELCOME', 128, 66);
    return toTexture(c);
}

/** 1. 维多利亚-日式 8 跨加密白钢构玻璃温室主体资产（CAD 尺度 4.66m × 5.10m） */
export function createConservatoryAsset(isUltra = false) {
    const gh = new THREE.Group();
    gh.name = 'asset_shizuku_conservatory';
    const ghW = 4.66;
    const ghD = 5.10;
    const wallH = 0.68;
    const eaveH = 3.16;
    const ridgeH = 4.62;

    // 室内暖陶土 30cm 方砖地板（带窑变色差、勾缝凹凸与微湿反光！）
    const tileTex = createTerracottaTileFloorTextures({ repeat: [3.2, 3.5] });
    const floorMat = new THREE.MeshStandardMaterial({
        map: tileTex.map,
        roughnessMap: tileTex.roughnessMap,
        bumpMap: tileTex.bumpMap,
        bumpScale: 0.015,
        roughness: 0.90,
    });
    const floor = new THREE.Mesh(new THREE.BoxGeometry(ghW - 0.14, 0.04, ghD - 0.14), floorMat);
    floor.position.y = 0.02;
    floor.receiveShadow = true;
    gh.add(floor);

    // 红砖矮墙 + 阶梯倒角奶白石材压顶（前墙留出 1.54m 双开门洞）
    const brickTex = createBrickTextures({ repeat: [3, 1], seed: 882 });
    const brickMat = new THREE.MeshStandardMaterial({ map: brickTex.map, bumpMap: brickTex.bumpMap, bumpScale: 0.028, roughness: 0.88 });
    const stoneCapMat = new THREE.MeshStandardMaterial({ color: 0xe6dfd2, roughness: 0.68 });

    const addWallSeg = (w, d, x, z) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, wallH, d), brickMat);
        m.position.set(x, wallH * 0.5, z);
        m.castShadow = true;
        m.receiveShadow = true;
        const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.055, 0.052, d + 0.055), stoneCapMat);
        cap.position.set(x, wallH + 0.026, z);
        cap.receiveShadow = true;
        const subCap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.024, 0.028, d + 0.024), stoneCapMat);
        subCap.position.set(x, wallH - 0.012, z);
        subCap.userData.noOutline = true;
        gh.add(m, cap, subCap);
    };
    addWallSeg(ghW, 0.18, 0, -ghD * 0.5 + 0.09);
    addWallSeg(0.18, ghD, ghW * 0.5 - 0.09, 0);
    addWallSeg(0.18, ghD, -ghW * 0.5 + 0.09, 0);
    addWallSeg(1.56, 0.18, -ghW * 0.5 + 0.78, ghD * 0.5 - 0.09);
    addWallSeg(1.56, 0.18, ghW * 0.5 - 0.78, ghD * 0.5 - 0.09);

    // 室内左后墙连接民宅的复古木框格子玻璃门（含木门框、格栅、黄铜门把）+ 装裱水彩画
    const backRoomDoor = new THREE.Group();
    backRoomDoor.position.set(-ghW * 0.5 + 0.20, 0.04, -1.78);
    backRoomDoor.rotation.y = Math.PI / 2;
    const dWood = new THREE.MeshStandardMaterial({ color: 0x825b37, roughness: 0.75 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd0ad64, metalness: 0.72, roughness: 0.28 });
    const dFrame = new THREE.Mesh(new THREE.BoxGeometry(0.90, 2.12, 0.075), dWood);
    dFrame.position.y = 1.06;
    const dGlass = new THREE.Mesh(
        new THREE.PlaneGeometry(0.64, 1.04),
        new THREE.MeshStandardMaterial({ color: 0xfff2d6, emissive: 0xffd996, emissiveIntensity: 0.42 })
    );
    dGlass.position.set(0, 1.44, 0.04);
    dGlass.userData.noOutline = true;
    const dMuntV = new THREE.Mesh(new THREE.BoxGeometry(0.022, 1.04, 0.018), dWood);
    dMuntV.position.set(0, 1.44, 0.044);
    const dMuntH = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.022, 0.018), dWood);
    dMuntH.position.set(0, 1.44, 0.044);
    const dKnob = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 6), brassMat);
    dKnob.position.set(0.32, 0.98, 0.058);
    dKnob.userData.noOutline = true;
    backRoomDoor.add(dFrame, dGlass, dMuntV, dMuntH, dKnob);
    gh.add(backRoomDoor);

    const artFrame = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 0.026), dWood);
    artFrame.rotation.y = Math.PI / 2;
    artFrame.position.set(-ghW * 0.5 + 0.20, 1.72, -1.24);
    const artPrint = new THREE.Mesh(
        new THREE.PlaneGeometry(0.36, 0.46),
        new THREE.MeshStandardMaterial({ map: createWatercolorPrintTexture(), roughness: 0.7 })
    );
    artPrint.rotation.y = Math.PI / 2;
    artPrint.position.set(-ghW * 0.5 + 0.218, 1.72, -1.24);
    artPrint.userData.noOutline = true;
    gh.add(artFrame, artPrint);

    // 8 跨铜绿烤漆钢结构柱网 + 柱脚法兰 + 斜撑 + 屋顶桁架
    const steelEnamel = new THREE.MeshStandardMaterial({
        map: createPaintedEnamelTextures({ base: '#518078' }),
        roughness: 0.38,
        metalness: 0.14,
    });
    const postCountZ = 8;
    const rafterLen = Math.hypot(ghW * 0.5, ridgeH - eaveH);
    const slopeAng = Math.atan2(ridgeH - eaveH, ghW * 0.5);

    for (let i = 0; i < postCountZ; i++) {
        const z = -ghD * 0.5 + 0.09 + (ghD - 0.18) * (i / (postCountZ - 1));
        const isMajor = i === 0 || i === 2 || i === 5 || i === postCountZ - 1;
        const tPost = isMajor ? 0.082 : 0.042;
        for (const sx of [-1, 1]) {
            const x = sx * (ghW * 0.5 - 0.09);
            const post = new THREE.Mesh(new THREE.BoxGeometry(tPost, eaveH - wallH, tPost), steelEnamel);
            post.position.set(x, wallH + (eaveH - wallH) * 0.5, z);
            post.castShadow = isMajor;
            gh.add(post);

            if (isMajor) {
                const collar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.075, 0.14), steelEnamel);
                collar.position.set(x, wallH + 0.088, z);
                const gusset = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.042, 0.042), steelEnamel);
                gusset.position.set(x - sx * 0.17, eaveH - 0.17, z);
                gusset.rotation.z = sx * 0.78;
                gh.add(collar, gusset);
            }

            const rafter = new THREE.Mesh(
                new THREE.BoxGeometry(rafterLen, isMajor ? 0.068 : 0.034, isMajor ? 0.056 : 0.034),
                steelEnamel
            );
            rafter.position.set(sx * ghW * 0.25, (eaveH + ridgeH) * 0.5, z);
            rafter.rotation.z = -sx * slopeAng;
            gh.add(rafter);
        }
        if (isMajor) {
            const tie = new THREE.Mesh(new THREE.BoxGeometry(ghW - 0.18, 0.052, 0.052), steelEnamel);
            tie.position.set(0, eaveH, z);
            const kingPost = new THREE.Mesh(new THREE.BoxGeometry(0.046, ridgeH - eaveH, 0.046), steelEnamel);
            kingPost.position.set(0, (eaveH + ridgeH) * 0.5, z);
            gh.add(tie, kingPost);
        }
    }

    // 屋脊梁 + 维多利亚屋脊装饰花冠 + 阶梯檐口线脚 + 屋顶檩条 + 落水管弯头抱箍攀藤
    const ridgeBeam = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.15, ghD + 0.16), steelEnamel);
    ridgeBeam.position.set(0, ridgeH, 0);
    gh.add(ridgeBeam);

    const crestGeo = new THREE.ConeGeometry(0.028, 0.115, 4);
    const crests = new THREE.InstancedMesh(crestGeo, steelEnamel, 19);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 19; i++) {
        dummy.position.set(0, ridgeH + 0.115, -ghD * 0.46 + (ghD * 0.92) * (i / 18));
        dummy.updateMatrix();
        crests.setMatrixAt(i, dummy.matrix);
    }
    crests.instanceMatrix.needsUpdate = true;
    gh.add(crests);

    const purlinY34 = ridgeH - (ridgeH - eaveH) * 0.34;
    const purlinY68 = ridgeH - (ridgeH - eaveH) * 0.68;
    const purlinX34 = ghW * 0.5 * 0.34;
    const purlinX68 = ghW * 0.5 * 0.68;

    for (const sx of [-1, 1]) {
        const eave = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.11, ghD + 0.14), steelEnamel);
        eave.position.set(sx * (ghW * 0.5 - 0.075), eaveH, 0);
        const cornice = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.045, ghD + 0.18), steelEnamel);
        cornice.position.set(sx * (ghW * 0.5 - 0.055), eaveH + 0.068, 0);
        const gutter = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.072, ghD + 0.18), steelEnamel);
        gutter.position.set(sx * (ghW * 0.5 + 0.04), eaveH - 0.03, 0);
        for (const my of [1.54, 2.38]) {
            const rail = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.042, ghD - 0.16), steelEnamel);
            rail.position.set(sx * (ghW * 0.5 - 0.09), my, 0);
            gh.add(rail);
        }
        for (const [px, py] of [[purlinX34, purlinY34], [purlinX68, purlinY68]]) {
            const purlin = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.044, ghD), steelEnamel);
            purlin.position.set(sx * px, py, 0);
            gh.add(purlin);
        }
        gh.add(eave, cornice, gutter);
    }

    // 前右转角落水管（含顶鹅颈弯头 + 3 道墙面固定管卡 + 底部排水弯鞋 + 落地盆栽常春藤，彻底零浮空！）
    const dsX = ghW * 0.5 + 0.045;
    const dsZ = ghD * 0.5 - 0.12;
    const downspout = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, eaveH - 0.08, 8), steelEnamel);
    downspout.position.set(dsX, (eaveH - 0.08) * 0.5 + 0.04, dsZ);
    const dsElbowTop = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.12, 8), steelEnamel);
    dsElbowTop.position.set(dsX, eaveH - 0.06, dsZ);
    const dsShoe = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 0.12, 8), steelEnamel);
    dsShoe.position.set(dsX + 0.025, 0.055, dsZ);
    dsShoe.rotation.z = 0.55;
    gh.add(downspout, dsElbowTop, dsShoe);
    for (const cy of [0.85, 1.75, 2.65]) {
        const strap = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.026, 0.095), steelEnamel);
        strap.position.set(dsX - 0.02, cy, dsZ);
        strap.userData.noOutline = true;
        gh.add(strap);
    }
    const ivy = buildClimbingIvy(2.58, { withPot: true, radius: 0.064 });
    ivy.position.set(dsX + 0.02, 0, dsZ + 0.06);
    gh.add(ivy);

    // 前山墙 7 辐放射半圆拱花窗（Sunburst Fanlight）+ 两侧山墙垂梃补齐（告别山墙三角大空洞！）
    const fanGroup = new THREE.Group();
    fanGroup.position.set(0, eaveH + 0.04, ghD * 0.5 - 0.09);
    const outerArch = new THREE.Mesh(new THREE.TorusGeometry(0.96, 0.038, 6, 24, Math.PI), steelEnamel);
    const innerArch = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.026, 6, 16, Math.PI), steelEnamel);
    fanGroup.add(outerArch, innerArch);
    for (let k = 1; k < 7; k++) {
        const ang = (k / 7) * Math.PI;
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.024, 0.03), steelEnamel);
        spoke.position.set(Math.cos(ang) * 0.68, Math.sin(ang) * 0.68, 0);
        spoke.rotation.z = ang;
        fanGroup.add(spoke);
    }
    for (const sx of [-1, 1]) {
        for (const mx of [1.26, 1.66, 2.02]) {
            const topY = ridgeH - (ridgeH - eaveH) * (mx / (ghW * 0.5));
            const hBar = Math.max(0.10, topY - eaveH);
            const bar = new THREE.Mesh(new THREE.BoxGeometry(0.036, hBar, 0.036), steelEnamel);
            bar.position.set(sx * mx, hBar * 0.5, 0);
            fanGroup.add(bar);
        }
    }
    gh.add(fanGroup);

    // 6 套独立种子全幅有机温室玻璃 PBR 材质（东坡顶/西坡顶/右侧立面/后院树影面/前山墙天窗/法式双开门各不重复！）
    const makeGlassMat = (pack, optsMat = {}) => new THREE.MeshPhysicalMaterial({
        map: pack.map,
        roughnessMap: pack.roughnessMap,
        color: 0xddfbf4,
        transparent: true,
        opacity: optsMat.opacity ?? 0.94,
        roughness: 1.0,
        metalness: optsMat.metalness ?? 0.14,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        envMapIntensity: optsMat.env ?? 1.95,
        reflectivity: 1.0,
        side: THREE.DoubleSide,
        depthWrite: false,
    });
    const ghRightWallMat = makeGlassMat(
        createConservatoryGlassTextures({ variant: 'wall', cols: 8, rows: 2, floraBounce: true, seed: 7301 }),
        { opacity: 0.76, env: 1.4 }
    );
    const ghBackWallMat = makeGlassMat(
        createConservatoryGlassTextures({ variant: 'wall', cols: 6, rows: 2, canopyTint: true, seed: 7331 }),
        { opacity: 0.80, env: 1.38 }
    );
    const ghFrontGableMat = makeGlassMat(
        createConservatoryGlassTextures({ variant: 'gable', cols: 4, rows: 2, floraBounce: true, seed: 7373 }),
        { opacity: 0.69, env: 1.6 }
    );
    const ghRoofEastMat = makeGlassMat(
        createConservatoryGlassTextures({ variant: 'roof', cols: 3, rows: 7, slopeAxis: 'u', skyTint: 'morning', seed: 7309 }),
        { opacity: 0.93, metalness: 0.20, env: 1.85 }
    );
    const ghRoofWestMat = makeGlassMat(
        createConservatoryGlassTextures({ variant: 'roof', cols: 3, rows: 7, slopeAxis: 'u', skyTint: 'houseShadow', seed: 7357 }),
        { opacity: 0.90, metalness: 0.18, env: 1.7 }
    );
    const ghDoorGlassMat = makeGlassMat(
        createConservatoryGlassTextures({ variant: 'door', cols: 2, rows: 2, floraBounce: true, seed: 7317 }),
        { opacity: 0.67, metalness: 0.12, env: 1.38 }
    );
    const ghAwningGlassMat = makeGlassMat(
        createConservatoryGlassTextures({ variant: 'roof', cols: 3, rows: 1, skyTint: 'morning', seed: 7391 }),
        { opacity: 0.95, metalness: 0.20, env: 2.25 }
    );
    // 左前/右前门旁小面玻璃使用前立面专属贴图，与侧墙/背墙自然错落！
    for (const sx of [-1, 1]) {
        const fSideGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.48, eaveH - wallH), ghFrontGableMat);
        fSideGlass.position.set(sx * (ghW * 0.5 - 0.80), wallH + (eaveH - wallH) * 0.5, ghD * 0.5 - 0.08);
        fSideGlass.userData.noOutline = true;
        gh.add(fSideGlass);
    }
    const rGlass = new THREE.Mesh(new THREE.PlaneGeometry(ghD - 0.14, eaveH - wallH), ghRightWallMat);
    rGlass.rotation.y = Math.PI / 2;
    rGlass.position.set(ghW * 0.5 - 0.08, wallH + (eaveH - wallH) * 0.5, 0);
    rGlass.userData.noOutline = true;
    const bGlass = new THREE.Mesh(new THREE.PlaneGeometry(ghW - 0.14, eaveH - wallH), ghBackWallMat);
    bGlass.position.set(0, wallH + (eaveH - wallH) * 0.5, -ghD * 0.5 + 0.08);
    bGlass.userData.noOutline = true;
    gh.add(rGlass, bGlass);

    // 前/后山墙透明三角玻璃（带规范化 UV，前山墙用晨光贴图、后山墙用树影贴图！）
    const gableGlassShape = new THREE.Shape();
    gableGlassShape.moveTo(-ghW * 0.5 + 0.10, eaveH);
    gableGlassShape.lineTo(ghW * 0.5 - 0.10, eaveH);
    gableGlassShape.lineTo(0, ridgeH - 0.04);
    gableGlassShape.closePath();
    const gableGlassGeo = new THREE.ShapeGeometry(gableGlassShape);
    const gPos = gableGlassGeo.attributes.position;
    const gUv = gableGlassGeo.attributes.uv;
    for (let i = 0; i < gPos.count; i++) {
        gUv.setXY(i, (gPos.getX(i) + ghW * 0.5) / ghW, (gPos.getY(i) - eaveH) / (ridgeH - eaveH));
    }
    for (const [gz, gMat] of [[ghD * 0.5 - 0.08, ghFrontGableMat], [-ghD * 0.5 + 0.08, ghBackWallMat]]) {
        const gg = new THREE.Mesh(gableGlassGeo, gMat);
        gg.position.z = gz;
        gg.userData.noOutline = true;
        gh.add(gg);
    }

    for (const sx of [-1, 1]) {
        const rg = new THREE.Mesh(new THREE.PlaneGeometry(rafterLen, ghD), sx > 0 ? ghRoofEastMat : ghRoofWestMat);
        rg.rotation.x = -Math.PI / 2;
        rg.rotation.y = sx * slopeAng;
        rg.position.set(sx * ghW * 0.25, (eaveH + ridgeH) * 0.5 + 0.02, 0);
        rg.userData.noOutline = true;
        gh.add(rg);
    }

    // 3 扇真正中空四边框+透明玻璃+双撑杆的开启屋顶通风天窗（彻底替代实心大白板！）
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x262c34, roughness: 0.44, metalness: 0.68 });
    const ventLen = 0.94;
    const ventW = 0.84;
    const barT = 0.036;
    const openDelta = 0.24;
    for (const vz of [-1.42, 0.0, 1.42]) {
        const ventFrame = new THREE.Group();
        ventFrame.position.set(0.11, ridgeH - 0.04, vz);
        ventFrame.rotation.z = -slopeAng + openDelta;

        const vTop = new THREE.Mesh(new THREE.BoxGeometry(barT, barT, ventW), steelEnamel);
        vTop.position.set(barT * 0.5, 0, 0);
        const vBot = new THREE.Mesh(new THREE.BoxGeometry(barT, barT, ventW), steelEnamel);
        vBot.position.set(ventLen - barT * 0.5, 0, 0);
        const vL = new THREE.Mesh(new THREE.BoxGeometry(ventLen, barT, barT), steelEnamel);
        vL.position.set(ventLen * 0.5, 0, -ventW * 0.5 + barT * 0.5);
        const vR = new THREE.Mesh(new THREE.BoxGeometry(ventLen, barT, barT), steelEnamel);
        vR.position.set(ventLen * 0.5, 0, ventW * 0.5 - barT * 0.5);
        const vMid = new THREE.Mesh(new THREE.BoxGeometry(ventLen - barT, barT * 0.65, barT * 0.65), steelEnamel);
        vMid.position.set(ventLen * 0.5, 0, 0);
        const vPane = new THREE.Mesh(new THREE.PlaneGeometry(ventLen - barT * 1.5, ventW - barT * 1.5), ghFrontGableMat);
        vPane.rotation.x = -Math.PI / 2;
        vPane.position.set(ventLen * 0.5, 0.005, 0);
        vPane.userData.noOutline = true;
        ventFrame.add(vTop, vBot, vL, vR, vMid, vPane);

        // 双根细铁艺支撑杆（精准连接掀开的天窗前缘到屋面檩条！）
        const stayLen = ventLen * Math.sin(openDelta);
        for (const sz of [-0.30, 0.30]) {
            const stay = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, stayLen, 5), ironMat);
            stay.position.set(ventLen - 0.06, -stayLen * 0.5, sz);
            stay.rotation.z = -openDelta * 0.5;
            stay.userData.noOutline = true;
            ventFrame.add(stay);
        }
        gh.add(ventFrame);
    }

    // 薄荷绿法式双开玻璃门（下截立体框心腰板 + 上截 2×2 细木分格玻璃窗 + 黄铜执手 + 金属门槛！）
    const mintDoorMat = new THREE.MeshStandardMaterial({
        map: createPaintedEnamelTextures({ base: '#5f9885' }),
        roughness: 0.46,
    });
    const mintRecessMat = new THREE.MeshStandardMaterial({ color: 0x457964, roughness: 0.54 });
    const sillStrip = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.024, 0.14), ironMat);
    sillStrip.position.set(0, 0.012, ghD * 0.5 - 0.09);
    gh.add(sillStrip);

    for (const side of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(side * 0.74, 0.02, ghD * 0.5 - 0.09);
        const leaf = new THREE.Group();
        leaf.position.x = -side * 0.36;
        const botPanel = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.72, 0.054), mintDoorMat);
        botPanel.position.y = 0.36;
        // 立体凹凸框心腰板（前后双面嵌板）
        const insetPanel = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.48, 0.062), mintRecessMat);
        insetPanel.position.y = 0.38;
        const stL = new THREE.Mesh(new THREE.BoxGeometry(0.078, 2.28, 0.054), mintDoorMat);
        stL.position.set(-0.30, 1.14, 0);
        const stR = new THREE.Mesh(new THREE.BoxGeometry(0.078, 2.28, 0.054), mintDoorMat);
        stR.position.set(0.30, 1.14, 0);
        const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.11, 0.054), mintDoorMat);
        topBar.position.y = 2.23;
        // 玻璃 2×2 精致分格棂条
        const mV = new THREE.Mesh(new THREE.BoxGeometry(0.022, 1.44, 0.026), mintDoorMat);
        mV.position.set(0, 1.46, 0);
        const mH = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.022, 0.026), mintDoorMat);
        mH.position.set(0, 1.46, 0);
        const pane = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 1.44), ghDoorGlassMat);
        pane.position.set(0, 1.46, 0);
        pane.userData.noOutline = true;
        // 黄铜背板 + 门执手
        const backPlate = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.20, 0.012), brassMat);
        backPlate.position.set(-side * 0.23, 1.03, 0.032);
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.14, 0.048), brassMat);
        handle.position.set(-side * 0.23, 1.03, 0.052);
        leaf.add(botPanel, insetPanel, stL, stR, topBar, mV, mH, pane, backPlate, handle);
        pivot.add(leaf);
        leaf.name = `florist_door_${side}`;
        pivot.rotation.y = side * 0.65;
        gh.add(pivot);
    }

    // 门口椰棕 WELCOME 地垫（紧贴门外人行道 y=0.011）
    const welcomeMat = new THREE.Mesh(
        new THREE.BoxGeometry(1.12, 0.022, 0.56),
        new THREE.MeshStandardMaterial({ map: createDoormatTexture(), roughness: 0.94 })
    );
    welcomeMat.position.set(0, 0.011, ghD * 0.5 + 0.36);
    gh.add(welcomeMat);

    // 精工实木雕框「しずく花店」主店招（3D 四周木线脚外框 + 顶防水檐条 + 铁艺吊架 + 双盏鹅颈招牌射灯！）
    const signGroup = new THREE.Group();
    signGroup.name = 'asset_main_shop_sign';
    signGroup.position.set(0, 2.98, ghD * 0.5 + 0.085);
    const signEdgeMat = new THREE.MeshStandardMaterial({ color: 0x4b2b16, roughness: 0.72 });
    const signFaceMat = new THREE.MeshStandardMaterial({ map: createGreenhouseSignTexture('しずく花店'), roughness: 0.48 });
    const signBody = new THREE.Mesh(
        new THREE.BoxGeometry(2.14, 0.56, 0.072),
        [signEdgeMat, signEdgeMat, signEdgeMat, signEdgeMat, signFaceMat, signEdgeMat]
    );
    signBody.castShadow = true;
    // 立体四周木雕框边与顶部微挑挡雨金属压条
    const sTopTrim = new THREE.Mesh(new THREE.BoxGeometry(2.22, 0.044, 0.11), signEdgeMat);
    sTopTrim.position.set(0, 0.295, 0.01);
    const sBotTrim = new THREE.Mesh(new THREE.BoxGeometry(2.20, 0.036, 0.095), signEdgeMat);
    sBotTrim.position.set(0, -0.292, 0.006);
    for (const sx of [-1.09, 1.09]) {
        const sSide = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.62, 0.095), signEdgeMat);
        sSide.position.set(sx, 0, 0.006);
        signGroup.add(sSide);
    }
    // 看板顶双盏复古弯管鹅颈射灯（隐藏式背挂底座 + 优雅弧弯灯臂 + 内嵌暖光灯泡，不再有突兀黑柱！）
    const signBulbMat = new THREE.MeshStandardMaterial({ color: 0xfff6dc, emissive: 0xffd680, emissiveIntensity: 1.35 });
    for (const lx of [-0.62, 0.62]) {
        const backMount = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.11, 0.055), ironMat);
        backMount.position.set(lx, 0.25, -0.055);
        const neckCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(lx, 0.28, -0.03),
            new THREE.Vector3(lx, 0.40, 0.09),
            new THREE.Vector3(lx, 0.36, 0.26),
        ]);
        const neck = new THREE.Mesh(new THREE.TubeGeometry(neckCurve, 12, 0.009, 6, false), ironMat);
        neck.userData.noOutline = true;
        const lampHead = new THREE.Mesh(new THREE.ConeGeometry(0.064, 0.068, 16), ironMat);
        lampHead.position.set(lx, 0.33, 0.27);
        lampHead.rotation.x = -0.45;
        const lampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 6), signBulbMat);
        lampBulb.position.set(lx, 0.30, 0.26);
        lampBulb.userData.noOutline = true;
        signGroup.add(backMount, neck, lampHead, lampBulb);
    }
    signGroup.add(signBody, sTopTrim, sBotTrim);
    gh.add(signGroup);

    const zWall = ghD * 0.5 - 0.04;
    const entryAwning = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.028, 0.94), ghAwningGlassMat);
    entryAwning.position.set(0, 2.52, zWall + 0.48);
    entryAwning.rotation.x = 0.16;
    entryAwning.userData.noOutline = true;
    const awningBackBar = new THREE.Mesh(new THREE.BoxGeometry(2.00, 0.052, 0.052), ironMat);
    awningBackBar.position.set(0, 2.60, zWall + 0.02);
    const awningFrontBar = new THREE.Mesh(new THREE.BoxGeometry(2.00, 0.046, 0.046), ironMat);
    awningFrontBar.position.set(0, 2.45, zWall + 0.94);
    for (const sx of [-0.90, 0.90]) {
        const wallPlate = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.46, 0.048), ironMat);
        wallPlate.position.set(sx, 2.40, zWall + 0.02);
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.038, 0.96), ironMat);
        strut.position.set(sx, 2.525, zWall + 0.48);
        strut.rotation.x = 0.16;
        const brace = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.026, 0.54), ironMat);
        brace.position.set(sx, 2.38, zWall + 0.25);
        brace.rotation.x = -0.62;
        const scroll = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.013, 5, 14, Math.PI * 1.65), ironMat);
        scroll.rotation.y = Math.PI / 2;
        scroll.position.set(sx, 2.43, zWall + 0.14);
        gh.add(wallPlate, strut, brace, scroll);
    }

    // 精工橡木四边框 + 黄铜吊环 + 双细链悬挂「OPEN 10:00 - 19:00」双面牌！
    const openGroup = new THREE.Group();
    openGroup.position.set(-0.66, 2.22, zWall + 0.66);
    const openHangMat = new THREE.MeshStandardMaterial({ map: createOpenHangTexture(), roughness: 0.62 });
    const openSideMat = new THREE.MeshStandardMaterial({ color: 0x5c3e24, roughness: 0.74 });
    const openCore = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.23, 0.022),
        [openSideMat, openSideMat, openSideMat, openSideMat, openHangMat, openHangMat]
    );
    const oTop = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.022, 0.032), openSideMat);
    oTop.position.y = 0.12;
    const oBot = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.022, 0.032), openSideMat);
    oBot.position.y = -0.12;
    for (const ox of [-0.235, 0.235]) {
        const oSide = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.26, 0.032), openSideMat);
        oSide.position.x = ox;
        openGroup.add(oSide);
    }
    for (const cx of [-0.15, 0.15]) {
        const eye = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.004, 5, 10), brassMat);
        eye.position.set(cx, 0.138, 0);
        eye.userData.noOutline = true;
        const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.16, 5), ironMat);
        chain.position.set(cx, 0.22, 0);
        chain.userData.noOutline = true;
        openGroup.add(eye, chain);
    }
    openGroup.add(openCore, oTop, oBot);
    gh.add(entryAwning, awningBackBar, awningFrontBar, openGroup);
    if (isUltra) {
        const wisteria = buildWisteria();
        wisteria.position.copy(awningFrontBar.position);
        gh.add(wisteria);
    }

    // 双面 3D 立体日式电饰发光灯箱「花 しずく」（深绿烤漆金属箱体 + 阶梯顶底防水帽 + 法兰壁装支架 + 内透亚克力微暖发光面！）
    const bladeGroup = new THREE.Group();
    bladeGroup.name = 'asset_vertical_blade_sign';
    bladeGroup.position.set(-ghW * 0.5 + 0.02, 3.68, ghD * 0.5 + 0.25);
    const bladeFrameMat = new THREE.MeshStandardMaterial({ color: 0x263f31, roughness: 0.42, metalness: 0.42 });
    const bladeTex = createVerticalSignTexture({ text: 'しずく', badgeText: '花', headerBg: '#4c7e58', bg: '#f6f0e2', fg: '#1e3327' });
    const bladeFaceMat = new THREE.MeshPhysicalMaterial({
        map: bladeTex,
        emissiveMap: bladeTex,
        emissive: new THREE.Color(0xfff4d6),
        emissiveIntensity: 0.48,
        roughness: 0.14,
        metalness: 0.04,
        clearcoat: 0.90,
        clearcoatRoughness: 0.10,
    });
    const bladeBezelMat = new THREE.MeshStandardMaterial({ color: 0xbec5cc, roughness: 0.34, metalness: 0.68 });
    // 深箱体 + 左右拉丝铝压框 + 内透暖光亚克力面板（立体日式电饰袖看板，窄边绝不拉字！）
    const bladeHousing = new THREE.Mesh(new THREE.BoxGeometry(0.115, 1.58, 0.46), bladeFrameMat);
    bladeHousing.castShadow = true;
    const faceR = new THREE.Mesh(new THREE.PlaneGeometry(0.41, 1.50), bladeFaceMat);
    faceR.rotation.y = Math.PI / 2;
    faceR.position.x = 0.060;
    faceR.userData.noOutline = true;
    const faceL = new THREE.Mesh(new THREE.PlaneGeometry(0.41, 1.50), bladeFaceMat);
    faceL.rotation.y = -Math.PI / 2;
    faceL.position.x = -0.060;
    faceL.userData.noOutline = true;
    for (const fx of [-0.060, 0.060]) {
        for (const by of [-0.755, 0.755]) {
            const bH = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.016, 0.425), bladeBezelMat);
            bH.position.set(fx, by, 0);
            bH.userData.noOutline = true;
            bladeGroup.add(bH);
        }
        for (const bz of [-0.21, 0.21]) {
            const bV = new THREE.Mesh(new THREE.BoxGeometry(0.008, 1.52, 0.016), bladeBezelMat);
            bV.position.set(fx, 0, bz);
            bV.userData.noOutline = true;
            bladeGroup.add(bV);
        }
    }

    const bTopCap = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.055, 0.51), bladeFrameMat);
    bTopCap.position.y = 0.815;
    const bBotCap = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.046, 0.49), bladeFrameMat);
    bBotCap.position.y = -0.81;
    const powerPipe = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
            new THREE.Vector3(0, 0.84, -0.10),
            new THREE.Vector3(0, 0.92, -0.22),
            new THREE.Vector3(0, 0.88, -0.34),
        ]), 8, 0.010, 6, false),
        ironMat
    );
    powerPipe.userData.noOutline = true;
    bladeGroup.add(bladeHousing, faceR, faceL, bTopCap, bBotCap, powerPipe);

    // 双道贴墙钢法兰挂臂 + 卷草铁托 + 顶部小电源穿线弯管
    for (const sy of [-0.52, 0.52]) {
        const wallPlate = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.18, 0.028), ironMat);
        wallPlate.position.set(0, sy, -0.34);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.044, 0.22), ironMat);
        arm.position.set(0, sy, -0.24);
        const scroll = new THREE.Mesh(new THREE.TorusGeometry(0.064, 0.011, 5, 12, Math.PI * 1.35), ironMat);
        scroll.rotation.y = Math.PI / 2;
        scroll.position.set(0, sy - 0.065, -0.26);
        bladeGroup.add(wallPlate, arm, scroll);
    }
    gh.add(bladeGroup);

    // 室内双盏法式搪瓷吊灯（含灯座、柔光灯罩与内嵌暖光灯泡球！）
    const bulbMat = new THREE.MeshStandardMaterial({ color: 0xfff5dc, emissive: 0xffd27a, emissiveIntensity: 1.4 });
    const shadeMat = new THREE.MeshStandardMaterial({ color: 0xf4ead2, emissive: 0xffd68a, emissiveIntensity: 0.55, roughness: 0.35 });
    for (const lz of [-0.95, 0.85]) {
        const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 1.02, 5), ironMat);
        cord.position.set(0, ridgeH - 0.51, lz);
        cord.userData.noOutline = true;
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.046, 0.06, 10), brassMat);
        cap.position.set(0, ridgeH - 0.98, lz);
        const shade = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.13, 16, 1, true), shadeMat);
        shade.material.side = THREE.DoubleSide;
        shade.position.set(0, ridgeH - 1.05, lz);
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8), bulbMat);
        bulb.position.set(0, ridgeH - 1.08, lz);
        bulb.userData.noOutline = true;
        gh.add(cord, cap, shade, bulb);
    }

    // 导出真实屋顶钢梁/檩条精确挂点（供吊篮铁钩 0.000m 严丝扣接，彻底杜绝玻璃上悬空吊篮！）
    gh.userData.purlinAnchors = [
        { pos: [-purlinX34, purlinY34, -0.35], chain: 0.72 },
        { pos: [purlinX34, purlinY34, -0.75], chain: 0.72 },
        { pos: [0.0, ridgeH - 0.07, -1.55], chain: 0.84 },
        { pos: [purlinX68, purlinY68, 0.42], chain: 0.56 },
        { pos: [-0.85, eaveH, 1.054], chain: 0.44 },
    ];
    gh.userData.assetMeta = { id: 'shizuku_conservatory', category: 'architecture', size: [ghW, ridgeH, ghD] };
    return gh;
}

/** 2. 室内沿右玻璃墙 7 桶镀锌鲜花陈列长凳（全真茎零悬空！） */
export function createCutFlowerBenchAsset(sculpted = false) {
    const g = new THREE.Group();
    g.name = 'asset_cut_flower_bench';
    const woodTex = createWarmWoodGrainTextures({ base: '#a87d50', planks: 5, seed: 2219 });
    const woodMat = new THREE.MeshStandardMaterial({ map: woodTex.map, bumpMap: woodTex.bumpMap, bumpScale: 0.012, roughness: 0.78 });

    const len = 3.24;
    const h = 0.18;
    const d = 0.44;
    for (const sx of [-0.14, 0, 0.14]) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.028, len), woodMat);
        slat.position.set(sx, h, 0);
        slat.receiveShadow = true;
        g.add(slat);
    }
    for (const sz of [-1.42, -0.48, 0.48, 1.42]) {
        const cross = new THREE.Mesh(new THREE.BoxGeometry(d, 0.04, 0.05), woodMat);
        cross.position.set(0, h - 0.03, sz);
        for (const sx of [-0.17, 0.17]) {
            const leg = new THREE.Mesh(new THREE.BoxGeometry(0.045, h - 0.03, 0.045), woodMat);
            leg.position.set(sx, (h - 0.03) * 0.5, sz);
            g.add(leg);
        }
        g.add(cross);
    }

    const specs = [
        { kind: 'lavender' },
        { kind: 'hydrangea', col: 0x9b80e0, tall: true },
        { kind: 'hydrangea', col: 0xe68ca6, tall: false },
        { kind: 'sunflower' },
        { kind: 'hydrangea', col: 0x7cb2e8, tall: true },
        { kind: 'lavender' },
        { kind: 'hydrangea', col: 0xf0c954, tall: false },
    ];
    specs.forEach((sp, i) => {
        const bz = -1.32 + i * 0.44;
        const b = sp.kind === 'sunflower'
            ? buildSunflowerBucket({ scale: 0.90 })
            : buildFlowerBucket({
                zinc: true,
                sculpted,
                lavender: sp.kind === 'lavender',
                bloomColor: sp.col,
                tall: sp.tall,
            });
        b.position.set(0, h + 0.014, bz);
        b.rotation.y = -Math.PI * 0.5 + (i % 3 - 1) * 0.18;
        g.add(b);
    });
    g.add(buildContactShadow(0.68, len + 0.25, 0.46));
    g.userData.assetMeta = { id: 'cut_flower_bench', category: 'florist_prop', size: [d, 1.05, len] };
    return g;
}

/** 3. 真实木纹花艺工坊工作台（抽屉镶框铜杯拉手 + 洞洞板实体剪刀/花铲/麻绳卷 + 喷壶 + 八字脚圆凳！） */
export function createFloristWorkbenchAsset() {
    const g = new THREE.Group();
    g.name = 'asset_florist_workbench';
    const woodTex = createWarmWoodGrainTextures({ base: '#a87d50', planks: 5, seed: 2219 });
    const woodMat = new THREE.MeshStandardMaterial({ map: woodTex.map, bumpMap: woodTex.bumpMap, bumpScale: 0.015, roughness: 0.74 });
    const darkWood = new THREE.MeshStandardMaterial({ map: woodTex.map, color: 0xb89678, roughness: 0.82 });
    const pegMat = new THREE.MeshStandardMaterial({ map: createPegboardTexture(), roughness: 0.86 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x666e7c, roughness: 0.30, metalness: 0.78 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd0ad64, roughness: 0.32, metalness: 0.72 });
    const redHandle = new THREE.MeshStandardMaterial({ color: 0xcf4236, roughness: 0.44 });

    const top = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.058, 0.74), woodMat);
    top.position.set(0, 0.84, 0);
    top.castShadow = true;
    top.receiveShadow = true;
    const apron = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.15, 0.62), darkWood);
    apron.position.set(0, 0.735, 0);
    g.add(top, apron);

    // 2 个凸出斜面木抽屉面板 + 弧形黄铜杯状拉手
    for (const sx of [-0.43, 0.43]) {
        const dFace = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.118, 0.022), woodMat);
        dFace.position.set(sx, 0.735, 0.316);
        const pull = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.008, 6, 10, Math.PI), brassMat);
        pull.rotation.z = Math.PI;
        pull.position.set(sx, 0.745, 0.335);
        pull.userData.noOutline = true;
        g.add(dFace, pull);
    }

    for (const sx of [-0.88, 0.88]) {
        for (const sz of [-0.29, 0.29]) {
            const leg = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.82, 0.064), darkWood);
            leg.position.set(sx, 0.41, sz);
            g.add(leg);
        }
        const sideStretcher = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.56), darkWood);
        sideStretcher.position.set(sx, 0.22, 0);
        g.add(sideStretcher);
    }
    // 桌底板条置物架
    for (const sz of [-0.20, -0.07, 0.07, 0.20]) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.026, 0.105), woodMat);
        slat.position.set(0, 0.22, sz);
        g.add(slat);
    }

    // 桌下左侧平盘木篮 + 右侧双镀锌桶插满 5 卷牛皮与米白花艺包装纸
    const underTray = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.065, 14), darkWood);
    underTray.position.set(-0.46, 0.265, 0.02);
    g.add(underTray);
    for (const bx of [0.22, 0.58]) {
        const wrapBucket = buildPlantPot({ rTop: 0.125, height: 0.26, color: 0xd0d7df, zinc: true, castShadow: false });
        wrapBucket.position.set(bx, 0.233, 0.02);
        g.add(wrapBucket);
    }
    const kraftMat = new THREE.MeshStandardMaterial({ color: 0xd8be96, roughness: 0.88 });
    const creamPaperMat = new THREE.MeshStandardMaterial({ color: 0xf4efe4, roughness: 0.88 });
    for (let i = 0; i < 4; i++) {
        const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.44, 8), i % 2 === 0 ? kraftMat : creamPaperMat);
        roll.position.set(0.52 + i * 0.036, 0.49, 0.01 + (i % 2) * 0.03);
        roll.rotation.z = (i - 1.5) * 0.09;
        roll.userData.noOutline = true;
        g.add(roll);
    }

    // 冲孔洞洞板 + 顶架瓷罐/陶盆/多肉
    const pegFrame = new THREE.Mesh(new THREE.BoxGeometry(1.80, 0.92, 0.042), darkWood);
    pegFrame.position.set(0, 1.48, -0.32);
    const pegBoard = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.82, 0.024), pegMat);
    pegBoard.position.set(0, 1.48, -0.298);
    const topLedge = new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.04, 0.22), woodMat);
    topLedge.position.set(0, 1.95, -0.23);
    g.add(pegFrame, pegBoard, topLedge);

    const mug1 = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.05, 0.11, 10), new THREE.MeshStandardMaterial({ color: 0xf4efe4, roughness: 0.25 }));
    mug1.position.set(-0.48, 2.025, -0.22);
    const mug2 = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.045, 0.14, 10), new THREE.MeshStandardMaterial({ color: 0xc27652, roughness: 0.65 }));
    mug2.position.set(0.32, 2.04, -0.22);
    const miniSuc = buildSucculentPot({ scale: 0.65 });
    miniSuc.position.set(-0.08, 1.97, -0.22);
    g.add(mug1, mug2, miniSuc);

    // 精工园艺剪（双指环红柄 + 交叉双钢刃！）、木柄园艺小铲、挂轴麻绳卷、倒吊干薰衣草束、直尺
    const ruler = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.036, 0.012), darkWood);
    ruler.position.set(-0.66, 1.66, -0.275);
    ruler.rotation.z = -0.62;
    const shearGroup = new THREE.Group();
    shearGroup.position.set(-0.32, 1.52, -0.272);
    for (const s of [-1, 1]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.007, 5, 10), redHandle);
        ring.position.set(s * 0.026, -0.10, 0);
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.16, 0.008), metalMat);
        blade.position.set(s * 0.008, 0.02, 0);
        blade.rotation.z = -s * 0.12;
        shearGroup.add(ring, blade);
    }
    const trowelBlade = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.016, 0.13, 8), metalMat);
    trowelBlade.position.set(-0.06, 1.40, -0.272);
    const trowelGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.013, 0.12, 8), darkWood);
    trowelGrip.position.set(-0.06, 1.52, -0.272);
    const twine = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.16, 12), new THREE.MeshStandardMaterial({ color: 0xcab082, roughness: 0.92 }));
    twine.rotation.z = Math.PI / 2;
    twine.position.set(0.28, 1.58, -0.26);
    const driedLav = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.24, 7), new THREE.MeshStandardMaterial({ color: 0x8d72b8, roughness: 0.85 }));
    driedLav.position.set(0.58, 1.44, -0.26);

    // 桌面复古黄铜喷水壶（壶身 + 顶泵 + 扳机喷嘴！）
    const sprayBody = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.065, 0.16, 10), new THREE.MeshStandardMaterial({ color: 0x628c74, roughness: 0.34, metalness: 0.35 }));
    sprayBody.position.set(0.58, 0.95, 0.08);
    const sprayHead = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.04, 0.032), brassMat);
    sprayHead.position.set(0.60, 1.05, 0.08);
    g.add(ruler, shearGroup, trowelBlade, trowelGrip, twine, driedLav, sprayBody, sprayHead);

    // 桌前八字外撇四腿 + 环形脚踏圈园艺圆凳（复刻 frame_007 左下！）
    const stool = new THREE.Group();
    stool.position.set(-0.56, 0, 0.58);
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.185, 0.042, 14), woodMat);
    seat.position.y = 0.50;
    const footRing = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.012, 6, 14), darkWood);
    footRing.rotation.x = Math.PI / 2;
    footRing.position.y = 0.16;
    stool.add(seat, footRing);
    for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4;
        const sl = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.022, 0.51, 6), darkWood);
        sl.position.set(Math.cos(a) * 0.125, 0.25, Math.sin(a) * 0.125);
        sl.rotation.z = -Math.cos(a) * 0.10;
        sl.rotation.x = Math.sin(a) * 0.10;
        stool.add(sl);
    }
    g.add(stool, buildContactShadow(2.2, 1.0, 0.46));

    g.userData.assetMeta = { id: 'florist_workbench', category: 'interior_furniture', size: [1.96, 2.12, 1.05] };
    return g;
}

/** 4. 多层 A 字木纹杉木花架（支持「観葉植物」顶牌 + 绣球/薰衣草/向日葵/莲座多肉/12 格育苗盘） */
export function createAFramePlantStandAsset(opts = {}) {
    const g = new THREE.Group();
    g.name = 'asset_aframe_plant_stand';
    const w = opts.width || 1.60;
    const tiers = opts.tiers || 2;
    const colors = opts.colors || [0x9278d4, 0xf2c240, 0xd97892];
    const woodTex = createWarmWoodGrainTextures({ base: '#a87d50', planks: 5, seed: 2219 });
    const woodMat = new THREE.MeshStandardMaterial({ map: woodTex.map, bumpMap: woodTex.bumpMap, bumpScale: 0.012, roughness: 0.78 });
    const h = tiers === 2 ? 0.90 : 1.32;
    const d = 0.46;

    for (const sx of [-w * 0.46, w * 0.46]) {
        for (const sz of [-d * 0.42, d * 0.42]) {
            const leg = new THREE.Mesh(new THREE.BoxGeometry(0.044, h, 0.044), woodMat);
            leg.position.set(sx, h * 0.5, sz);
            leg.rotation.x = sz > 0 ? -0.10 : 0.10;
            leg.castShadow = true;
            g.add(leg);
        }
        // 侧面横档连接 A 字腿架
        const sideCross = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.036, d * 0.82), woodMat);
        sideCross.position.set(sx, 0.24, 0);
        g.add(sideCross);
    }

    if (opts.withHeaderSign) {
        const signFace = new THREE.MeshStandardMaterial({ map: createKanyoPlantSignTexture(), roughness: 0.68 });
        const sign = new THREE.Mesh(
            new THREE.BoxGeometry(w * 0.66, 0.19, 0.032),
            [woodMat, woodMat, woodMat, woodMat, signFace, woodMat]
        );
        // 顶板高于绣球花冠，支柱移到花架后缘，不穿过花盆。
        sign.position.set(0, h + 0.35, -0.16);
        g.add(sign);
        for (const sx of [-w * 0.30, w * 0.30]) {
            const post = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.66, 0.036), woodMat);
            post.position.set(sx, h + 0.09, -0.19);
            g.add(post);
        }
    }

    for (let t = 0; t < tiers; t++) {
        const y = 0.24 + t * 0.44;
        const tw = w - t * 0.06;
        for (let sl = -1; sl <= 1; sl++) {
            const slat = new THREE.Mesh(new THREE.BoxGeometry(tw, 0.024, 0.11), woodMat);
            slat.position.set(0, y, sl * 0.13);
            slat.receiveShadow = true;
            g.add(slat);
        }
        const pots = Math.max(3, Math.floor(tw / 0.38));
        for (let p = 0; p < pots; p++) {
            const px = -tw * 0.36 + (tw * 0.72) * (p / Math.max(1, pots - 1));
            let item;
            if (opts.succulentRack && t === 1 && p === 0) {
                item = buildSeedlingTray();
            } else if (opts.succulentRack && (p + t) % 2 === 1) {
                item = buildSucculentPot({ scale: 1.05 });
            } else if (p === pots - 1 && t === 0 && opts.sunflowers !== false) {
                // Leave a small gap under the upper tier, including the petal tips.
                item = buildSunflowerBucket({ scale: 0.46 });
            } else {
                item = buildFlowerBucket({
                    sculpted: opts.sculpted,
                    bloomColor: colors[(t * 3 + p) % colors.length],
                    potColor: (p + t) % 2 === 0 ? 0xc2704e : 0xe4e0d8,
                    zinc: Boolean(opts.zincBuckets),
                    lavender: opts.withLavender && p === 0 && t === 0,
                    tall: t === tiers - 1 && !opts.withHeaderSign,
                });
                item.scale.setScalar(0.74);
            }
            item.position.set(px, y + 0.012, (p % 2 - 0.5) * 0.04);
            g.add(item);
        }
    }
    g.add(buildContactShadow(w + 0.24, d + 0.26, 0.46));
    g.userData.assetMeta = { id: 'aframe_plant_stand', category: 'florist_prop', size: [w, h, d] };
    return g;
}

/** 5. 左侧二层日式青瓦民宅（抹灰外墙 + 轩天/破风板/鬼瓦/雨樋 + 2F 卷草花栏与侧墙双窗 + 1F 玄关壁灯信箱圆冠树 + 木格出窗！） */
export function createJapaneseHouseAsset() {
    const house = new THREE.Group();
    house.name = 'asset_japanese_house';

    const frontStucco = createJapaneseStuccoTextures({ base: '#d9d2c5', seed: 601 });
    const sideStucco = createJapaneseStuccoTextures({ base: '#e9ddc2', seed: 602 });
    const stuccoFront = new THREE.MeshStandardMaterial({ map: frontStucco.map, bumpMap: frontStucco.bumpMap, bumpScale: 0.014, roughness: 0.88 });
    const stuccoSide = new THREE.MeshStandardMaterial({ map: sideStucco.map, bumpMap: sideStucco.bumpMap, bumpScale: 0.014, roughness: 0.88 });

    const kawara = createKawaraRoofTextures({ base: '#495b68', repeat: [3, 2], seed: 901 });
    const roofTileMat = new THREE.MeshStandardMaterial({ map: kawara.map, bumpMap: kawara.bumpMap, bumpScale: 0.032, roughness: 0.70, metalness: 0.14 });
    const darkSlateMat = new THREE.MeshStandardMaterial({ color: 0x3b4854, roughness: 0.65, metalness: 0.22 });
    const soffitMat = new THREE.MeshStandardMaterial({ color: 0xeae4d6, roughness: 0.82 });
    const woodTex = createWarmWoodGrainTextures({ base: '#785030', planks: 6, seed: 3102 });
    const woodTrimMat = new THREE.MeshStandardMaterial({ map: woodTex.map, roughness: 0.76 });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x262c34, roughness: 0.44, metalness: 0.68 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd0ad64, roughness: 0.30, metalness: 0.74 });
    const plinthMat = new THREE.MeshStandardMaterial({ color: 0x92918d, roughness: 0.90 });

    const houseBody = new THREE.Mesh(
        new THREE.BoxGeometry(3.65, 5.0, 4.9),
        [stuccoSide, stuccoSide, stuccoFront, stuccoFront, stuccoFront, stuccoFront]
    );
    houseBody.position.y = 2.5;
    houseBody.castShadow = true;
    houseBody.receiveShadow = true;
    house.add(houseBody);

    // 混凝土基础勒脚 + 2 枚通风铁网（床下換気口）+ 层间木腰线
    const housePlinth = new THREE.Mesh(new THREE.BoxGeometry(3.71, 0.32, 4.96), plinthMat);
    housePlinth.position.y = 0.16;
    for (const vx of [-0.08, 1.32]) {
        const vent = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.03), ironMat);
        vent.position.set(vx, 0.16, 2.48);
        house.add(vent);
    }
    const houseBelt = new THREE.Mesh(new THREE.BoxGeometry(3.73, 0.095, 4.98), woodTrimMat);
    houseBelt.position.y = 2.66;
    house.add(housePlinth, houseBelt);

    // 山墙三角形 + 带 5 片百叶条的阁楼通风百叶窗（妻換気口）
    const gableShape = new THREE.Shape();
    gableShape.moveTo(-1.825, 0);
    gableShape.lineTo(1.825, 0);
    gableShape.lineTo(0, 1.54);
    gableShape.closePath();
    const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 4.9, bevelEnabled: false });
    gableGeo.translate(0, 5.0, -2.45);
    const gableMesh = new THREE.Mesh(gableGeo, stuccoFront);
    gableMesh.castShadow = true;
    house.add(gableMesh);

    const atticBox = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.28, 0.055), darkSlateMat);
    atticBox.position.set(0, 5.82, 2.46);
    house.add(atticBox);
    for (let li = -2; li <= 2; li++) {
        const lv = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.022, 0.035), soffitMat);
        lv.position.set(0, 5.82 + li * 0.044, 2.485);
        lv.rotation.x = 0.35;
        lv.userData.noOutline = true;
        house.add(lv);
    }

    // 精工日式青瓦坡屋顶（瓦坡 + 白色轩天底板 + 前后深青破风板 + 圆筒栋瓦 + 鬼瓦 + 左檐雨樋与落水管！）
    const roofAng = 0.695;
    for (const side of [-1, 1]) {
        const slope = new THREE.Mesh(new THREE.BoxGeometry(2.68, 0.13, 5.52), roofTileMat);
        slope.position.set(side * 1.05, 5.75, 0);
        slope.rotation.z = -side * roofAng;
        slope.castShadow = true;
        slope.receiveShadow = true;
        const soffit = new THREE.Mesh(new THREE.BoxGeometry(2.58, 0.04, 5.44), soffitMat);
        soffit.position.set(side * 1.04, 5.66, 0);
        soffit.rotation.z = -side * roofAng;
        house.add(slope, soffit);

        // 前后两道深色斜向破风板（破風板）
        for (const bz of [-2.73, 2.73]) {
            const barge = new THREE.Mesh(new THREE.BoxGeometry(2.70, 0.16, 0.055), darkSlateMat);
            barge.position.set(side * 1.05, 5.73, bz);
            barge.rotation.z = -side * roofAng;
            house.add(barge);
        }
    }
    // 脊瓦圆筒（棟瓦）+ 前后鬼瓦端头
    const ridgeBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 5.56, 10), darkSlateMat);
    ridgeBarrel.rotation.x = Math.PI / 2;
    ridgeBarrel.position.set(0, 6.62, 0);
    house.add(ridgeBarrel);
    for (const oz of [-2.78, 2.78]) {
        const onigawara = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.32, 0.12), darkSlateMat);
        onigawara.position.set(0, 6.66, oz);
        house.add(onigawara);
    }

    // 左侧屋檐半圆雨槽（軒樋）+ 贴墙拐角落水管（直落地面 y=0！）
    const houseGutter = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 5.54, 8), darkSlateMat);
    houseGutter.rotation.x = Math.PI / 2;
    houseGutter.position.set(-2.07, 4.92, 0);
    const houseDownpipe = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 4.92, 8), darkSlateMat);
    houseDownpipe.position.set(-1.86, 2.46, 2.48);
    const houseElbow = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.055, 0.055), darkSlateMat);
    houseElbow.position.set(-1.96, 4.88, 2.48);
    house.add(houseGutter, houseDownpipe, houseElbow);

    // 二层双轨暖光拉窗（z=2.525 使背板 z=2.458 严格露出灰泥墙面 2.450，呈现真实暖光室内与窗帘！）
    const win2F = buildRecessedWindow({ width: 1.54, height: 1.18, lit: true, curtains: true, litColor: 0xffe0a0, litIntensity: 0.92 });
    win2F.position.set(-0.35, 3.82, 2.525);
    const canopy2F = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.06, 0.48), darkSlateMat);
    canopy2F.position.set(-0.35, 4.50, 2.66);
    canopy2F.rotation.x = 0.22;
    for (const bx of [-1.14, 0.44]) {
        const brk = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.16, 0.34), ironMat);
        brk.position.set(bx, 4.40, 2.62);
        house.add(brk);
    }
    const flowerBox = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.18, 0.24), woodTrimMat);
    flowerBox.position.set(-0.35, 3.16, 2.62);
    const gerColors = [0xdc6278, 0xe8a846, 0xc95a72];
    for (let fi = 0; fi < 3; fi++) {
        const gPot = buildFlowerBucket({ bloomColor: gerColors[fi], potColor: 0x6b472b });
        gPot.position.set(-0.78 + fi * 0.43, 3.16, 2.62);
        gPot.scale.setScalar(0.54);
        house.add(gPot);
    }
    // 精工锻铁花槽护栏（双横杆 + 11 根细竖栏 + 底部墙面卷草托架）
    const railGroup = new THREE.Group();
    railGroup.position.set(-0.35, 3.08, 2.74);
    for (const ry of [0.02, 0.40]) {
        const hBar = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.024, 0.024), ironMat);
        hBar.position.y = ry;
        railGroup.add(hBar);
    }
    for (let bi = 0; bi < 11; bi++) {
        const bx = -0.76 + (1.52 / 10) * bi;
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.40, 0.016), ironMat);
        bar.position.set(bx, 0.21, 0);
        railGroup.add(bar);
    }
    for (const sx of [-0.74, 0.74]) {
        const sideBar = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.28), ironMat);
        sideBar.position.set(sx, 0.40, -0.14);
        const scrollBrk = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.012, 5, 12, Math.PI * 1.4), ironMat);
        scrollBrk.rotation.y = Math.PI / 2;
        scrollBrk.position.set(sx, -0.06, -0.14);
        railGroup.add(sideBar, scrollBrk);
    }
    const winSmall = buildRecessedWindow({ width: 0.54, height: 0.70, lit: false });
    winSmall.position.set(1.12, 3.92, 2.525);
    house.add(win2F, canopy2F, flowerBox, railGroup, winSmall);

    // 二层右侧山墙双窗（面对花房屋顶，x=1.895 使背板 1.828 严格露出侧墙 1.825！）
    for (const [wz, ww, wh] of [[0.92, 0.86, 0.92], [-0.58, 0.68, 0.84]]) {
        const sWin = buildRecessedWindow({ width: ww, height: wh, lit: false });
        sWin.rotation.y = Math.PI / 2;
        sWin.position.set(1.895, 4.18, wz);
        const sHood = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.05, ww + 0.16), darkSlateMat);
        sHood.position.set(2.04, 4.18 + wh * 0.5 + 0.06, wz);
        sHood.rotation.z = -0.22;
        house.add(sWin, sHood);
    }

    // 一层精工日式玄关（中空三边门套绝不遮挡门扇！+ 杉木凹凸框心门 + 透亮暖光玻璃格 + 黄铜执手 + 信箱/对讲/壁灯！）
    const entryStep = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.06, 0.58), plinthMat);
    entryStep.position.set(-0.85, 0.03, 2.72);
    entryStep.receiveShadow = true;
    // 真正中空三边木门框（左立挺 + 右立挺 + 顶门楣，绝不把门扇与玻璃埋在实心盒子里！）
    const jambL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.12, 0.16), woodTrimMat);
    jambL.position.set(-1.35, 1.12, 2.48);
    const jambR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.12, 0.16), woodTrimMat);
    jambR.position.set(-0.35, 1.12, 2.48);
    const jambTop = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.09, 0.16), woodTrimMat);
    jambTop.position.set(-0.85, 2.14, 2.48);
    const doorLeaf = new THREE.Mesh(
        new THREE.BoxGeometry(0.92, 2.02, 0.06),
        new THREE.MeshStandardMaterial({ map: woodTex.map, color: 0xc8956a, roughness: 0.62 })
    );
    doorLeaf.position.set(-0.85, 1.07, 2.47);
    // 清晰可见的竖长暖光磨砂玻璃格（凸出木框与横档清晰可见，复刻 frame_005 左下玄关门！）
    const glassFrame = new THREE.Mesh(new THREE.BoxGeometry(0.30, 1.44, 0.03), woodTrimMat);
    glassFrame.position.set(-1.04, 1.24, 2.505);
    const doorGlass = new THREE.Mesh(
        new THREE.PlaneGeometry(0.23, 1.36),
        new THREE.MeshStandardMaterial({ color: 0xfff3d8, emissive: 0xffd282, emissiveIntensity: 0.82 })
    );
    doorGlass.position.set(-1.04, 1.24, 2.523);
    doorGlass.userData.noOutline = true;
    for (const gy of [0.92, 1.24, 1.56]) {
        const gBar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.022, 0.016), woodTrimMat);
        gBar.position.set(-1.04, gy, 2.528);
        house.add(gBar);
    }
    const doorPanelDeco = new THREE.Mesh(new THREE.BoxGeometry(0.34, 1.40, 0.018), woodTrimMat);
    doorPanelDeco.position.set(-0.64, 1.24, 2.505);
    const doorHandle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.024, 0.056), brassMat);
    doorHandle.position.set(-0.50, 1.04, 2.525);
    // 玄关右侧壁挂信箱 + 对讲机 + 暖光罩玄关壁灯
    const mailBox = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 0.11), darkSlateMat);
    mailBox.position.set(-0.14, 1.16, 2.50);
    const intercom = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.14, 0.035), new THREE.MeshStandardMaterial({ color: 0xe6e4de, roughness: 0.5 }));
    intercom.position.set(-0.14, 1.46, 2.47);
    const sconceHood = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.075, 10), ironMat);
    sconceHood.position.set(-0.18, 1.98, 2.56);
    const sconceBulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.042, 8, 6),
        new THREE.MeshStandardMaterial({ color: 0xfff4d8, emissive: 0xffcf78, emissiveIntensity: 1.2 })
    );
    sconceBulb.position.set(-0.18, 1.94, 2.56);
    sconceBulb.userData.noOutline = true;

    const doorCanopy = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.085, 0.82), roofTileMat);
    doorCanopy.position.set(-0.85, 2.38, 2.82);
    doorCanopy.rotation.x = 0.20;
    doorCanopy.castShadow = true;
    for (const sx of [-1.46, -0.24]) {
        const knee = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, 0.56), woodTrimMat);
        knee.position.set(sx, 2.18, 2.66);
        knee.rotation.x = -0.68;
        house.add(knee);
    }
    const doorMat = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.022, 0.44), new THREE.MeshStandardMaterial({ color: 0x9b7a52, roughness: 0.95 }));
    doorMat.position.set(-0.85, 0.071, 2.76);

    // 贴紧左墙角雨水管攀援的落地常春藤 + 落地修剪圆冠小树盆栽（复刻 frame_005 左下！）
    const doorIvy = buildClimbingIvy(2.24, { withPot: true, radius: 0.062 });
    doorIvy.position.set(-1.76, 0, 2.54);
    const doorTopiary = buildTopiaryPot({ scale: 0.94, potColor: 0x45494f });
    doorTopiary.position.set(-1.56, 0, 2.92);
    house.add(entryStep, jambL, jambR, jambTop, doorLeaf, glassFrame, doorGlass, doorPanelDeco, doorHandle, mailBox, intercom, sconceHood, sconceBulb, doorCanopy, doorMat, doorIvy, doorTopiary);

    // 一层右侧中空木格出窗（四边中空窗箱 + 清晰暖光内窗 + 7 根纤细通透竖格栅 + 完整外挑窗台花槽三盆盛放花草！）
    const bayTop = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.055, 0.26), woodTrimMat);
    bayTop.position.set(0.68, 2.04, 2.56);
    const bayBot = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.06, 0.28), woodTrimMat);
    bayBot.position.set(0.68, 1.10, 2.57);
    const baySideL = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.96, 0.24), woodTrimMat);
    baySideL.position.set(0.17, 1.57, 2.56);
    const baySideR = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.96, 0.24), woodTrimMat);
    baySideR.position.set(1.19, 1.57, 2.56);
    const latticeWin = buildRecessedWindow({ width: 0.94, height: 0.88, lit: true, litColor: 0xffe4b0, litIntensity: 0.72, frameColor: 0x6b472b });
    latticeWin.position.set(0.68, 1.57, 2.525);
    const bayRoof = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.065, 0.38), darkSlateMat);
    bayRoof.position.set(0.68, 2.10, 2.63);
    bayRoof.rotation.x = 0.26;

    // 窗台下方托架木花槽（清晰位于格栅正前方 z=2.70，三盆花草舒展盛开零遮挡！）
    const winPlanter = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.16, 0.24), woodTrimMat);
    winPlanter.position.set(0.68, 0.98, 2.70);
    for (const bx of [0.30, 1.06]) {
        const corbel = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.14, 0.24), woodTrimMat);
        corbel.position.set(bx, 0.84, 2.64);
        house.add(corbel);
    }
    for (let pi = 0; pi < 3; pi++) {
        const mp = pi === 1
            ? buildFlowerBucket({ bloomColor: 0xe67c92, potColor: 0x7c5032 })
            : buildSucculentPot({ scale: 0.94 });
        mp.position.set(0.38 + pi * 0.30, 1.06, 2.71);
        if (pi === 1) mp.scale.setScalar(0.56);
        house.add(mp);
    }
    const ac1 = buildACUnit({ wallMount: false });
    ac1.position.set(0.68, 0.30, 2.70);
    house.add(bayTop, bayBot, baySideL, baySideR, latticeWin, bayRoof, winPlanter, ac1);
    for (let li = -3; li <= 3; li++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.90, 0.024), woodTrimMat);
        slat.position.set(0.68 + li * 0.14, 1.57, 2.64);
        house.add(slat);
    }

    house.userData.acUnit = ac1;
    house.userData.assetMeta = { id: 'japanese_house', category: 'architecture', size: [3.65, 6.7, 5.5] };
    return house;
}

/** 6. 蓝白条纹陶瓷伞桶 + 2 把实心卷布弯柄长雨伞 */
export function createUmbrellaStandAsset() {
    const g = new THREE.Group();
    g.name = 'asset_umbrella_stand';
    const whiteCer = new THREE.MeshStandardMaterial({ color: 0xf0f2f6, roughness: 0.24 });
    const navyCer = new THREE.MeshStandardMaterial({ color: 0x2c4a7a, roughness: 0.26 });

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.115, 0.48, 14), whiteCer);
    body.position.y = 0.24;
    body.castShadow = true;
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.126, 0.014, 6, 16), navyCer);
    lip.rotation.x = Math.PI / 2;
    lip.position.y = 0.48;
    const baseBand = new THREE.Mesh(new THREE.CylinderGeometry(0.120, 0.120, 0.06, 14), navyCer);
    baseBand.position.y = 0.04;
    const darkHole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.01, 12), new THREE.MeshStandardMaterial({ color: 0x1b2028 }));
    darkHole.position.y = 0.483;
    darkHole.userData.noOutline = true;
    g.add(body, lip, baseBand, darkHole, buildContactShadow(0.40, 0.40, 0.46));

    const umbSpecs = [
        { col: 0x385885, x: -0.010, z: 0.012, tilt: 0.125 },
        { col: 0xc75058, x: 0.012, z: -0.012, tilt: -0.119 },
    ];
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x7a4e28, roughness: 0.72 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x8a929c, roughness: 0.35, metalness: 0.72 });
    const cloth = foldedUmbrellaGeometry().scale(0.72, 0.68, 0.72);
    for (const u of umbSpecs) {
        const ug = new THREE.Group();
        ug.position.set(u.x, 0.12, u.z);
        ug.rotation.z = u.tilt;
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.62, 6), steelMat);
        shaft.position.y = 0.31;
        const wrap = new THREE.Mesh(cloth, new THREE.MeshStandardMaterial({ color: u.col, roughness: 0.64, side: THREE.DoubleSide }));
        wrap.position.y = 0.036;
        const tie = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.018, 12), navyCer);
        tie.position.y = 0.47;
        const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.026, 8), steelMat);
        ferrule.position.y = 0.595;
        ug.add(tie, ferrule);
        const hook = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.011, 6, 12, Math.PI), woodMat);
        hook.position.set(-0.042 * Math.sign(u.tilt), 0.62, 0);
        ug.add(shaft, wrap, hook);
        g.add(ug);
    }
    g.userData.assetMeta = { id: 'umbrella_stand', category: 'florist_prop' };
    return g;
}

/** 7. 精工 8 辐轮镂空木条手推花车 + 复古长嘴莲蓬头镀锌浇水壶（零悬空、实心轮辐与车轴！） */
export function createFloristBarrowAsset(sculpted = false) {
    const g = new THREE.Group();
    g.name = 'asset_florist_barrow';
    const woodTex = createWarmWoodGrainTextures({ base: '#a87d50', planks: 5, seed: 2219 });
    const woodMat = new THREE.MeshStandardMaterial({ map: woodTex.map, bumpMap: woodTex.bumpMap, bumpScale: 0.012, roughness: 0.80 });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x2a2e36, roughness: 0.46, metalness: 0.68 });

    // 底部载物木板车厢 + 4 根角柱 + 双层镂空侧护栏板条 + 黑铁护角！
    const deckY = 0.36;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.036, 0.54), woodMat);
    deck.position.y = deckY;
    deck.castShadow = true;
    deck.receiveShadow = true;
    g.add(deck, buildContactShadow(1.38, 0.86, 0.46));

    for (const sx of [-0.41, 0.41]) {
        for (const sz of [-0.25, 0.25]) {
            const post = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.22, 0.036), woodMat);
            post.position.set(sx, deckY + 0.11, sz);
            g.add(post);
        }
    }
    for (const ry of [deckY + 0.08, deckY + 0.18]) {
        for (const sz of [-0.255, 0.255]) {
            const rail = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.044, 0.020), woodMat);
            rail.position.set(0, ry, sz);
            g.add(rail);
        }
        for (const sx of [-0.415, 0.415]) {
            const endRail = new THREE.Mesh(new THREE.BoxGeometry(0.020, 0.044, 0.52), woodMat);
            endRail.position.set(sx, ry, 0);
            g.add(endRail);
        }
    }

    // 底部车架纵梁 + 钢车轴 + 两只真正带 8 根径向辐条的复古铁轮（轮底精准触地 y=0！）
    const wheelR = 0.19;
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.66, 8), ironMat);
    axle.rotation.x = Math.PI / 2;
    axle.position.set(-0.22, wheelR, 0);
    g.add(axle);

    for (const sz of [-0.30, 0.30]) {
        const wheelGroup = new THREE.Group();
        wheelGroup.position.set(-0.22, wheelR, sz);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(wheelR - 0.018, 0.018, 6, 18), ironMat);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.046, 10), ironMat);
        hub.rotation.x = Math.PI / 2;
        wheelGroup.add(rim, hub);
        for (let sp = 0; sp < 4; sp++) {
            const spoke = new THREE.Mesh(new THREE.BoxGeometry((wheelR - 0.02) * 1.9, 0.012, 0.012), ironMat);
            spoke.rotation.z = (sp / 4) * Math.PI;
            spoke.userData.noOutline = true;
            wheelGroup.add(spoke);
        }
        g.add(wheelGroup);

        // 车架底部支腿（精准落地 y=0！）与双侧延伸推把
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.040, deckY, 0.040), woodMat);
        leg.position.set(0.32, deckY * 0.5, sz * 0.78);
        const handleArm = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.032, 0.032), woodMat);
        handleArm.position.set(0.54, deckY + 0.14, sz * 0.76);
        handleArm.rotation.z = 0.34;
        g.add(leg, handleArm);
    }
    const handleBar = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.50, 8), woodMat);
    handleBar.rotation.x = Math.PI / 2;
    handleBar.position.set(0.73, deckY + 0.22, 0);
    g.add(handleBar);

    // 车厢内稳放三桶零悬空鲜花（精确落于车板顶面 y = deckY + 0.018！）
    const floorY = deckY + 0.018;
    const b1 = buildFlowerBucket({ bloomColor: 0x947cd8, zinc: true, sculpted });
    b1.position.set(-0.264, floorY, -0.058);
    b1.scale.setScalar(0.68);
    const b2 = buildFlowerBucket({ bloomColor: 0xe688a6, zinc: true, sculpted });
    b2.position.set(-0.012, floorY, 0.067);
    b2.scale.setScalar(0.68);
    const sf = buildSunflowerBucket({ scale: 0.72 });
    sf.position.set(0.245, floorY, -0.048);
    g.add(b1, b2, sf);

    // 车旁地面复古长嘴莲蓬头镀锌浇水壶（严丝落地 y=0，含顶提手 + 后把手 + 长锥嘴 + 黄铜喷淋莲蓬头！）
    const canMat = new THREE.MeshStandardMaterial({ color: 0xb8c2cc, roughness: 0.30, metalness: 0.72 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd0ad64, roughness: 0.30, metalness: 0.74 });
    const can = new THREE.Group();
    can.position.set(-0.56, 0, 0.26);
    const canBody = new THREE.Mesh(new THREE.CylinderGeometry(0.090, 0.108, 0.22, 12), canMat);
    canBody.position.y = 0.11;
    canBody.castShadow = true;
    const canTopRing = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.008, 5, 14), canMat);
    canTopRing.rotation.x = Math.PI / 2;
    canTopRing.position.y = 0.215;
    const topArch = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.010, 5, 12, Math.PI), canMat);
    topArch.position.set(0, 0.22, 0);
    const rearLoop = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.010, 5, 12, Math.PI), canMat);
    rearLoop.rotation.z = Math.PI * 0.5;
    rearLoop.position.set(-0.095, 0.125, 0);
    const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.026, 0.25, 7), canMat);
    spout.position.set(0.145, 0.165, 0);
    spout.rotation.z = -0.78;
    const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.014, 0.036, 10), brassMat);
    rose.position.set(0.24, 0.26, 0);
    rose.rotation.z = -0.78;
    can.add(canBody, canTopRing, topArch, rearLoop, spout, rose);
    g.add(can);

    g.userData.assetMeta = { id: 'florist_barrow', category: 'florist_prop' };
    return g;
}

/** 8. 町内会社区绿色斜顶玻璃橱窗布告栏（带水泥柱脚、斜撑托架与反光玻璃门！） */
export function createNeighborhoodBoardAsset() {
    const g = new THREE.Group();
    g.name = 'asset_neighborhood_board';
    const greenMetal = new THREE.MeshStandardMaterial({
        map: createPaintedEnamelTextures({ base: '#335945' }),
        roughness: 0.52,
        metalness: 0.18,
    });
    const concMat = new THREE.MeshStandardMaterial({ color: 0x9c9ea4, roughness: 0.90 });

    for (const sx of [-0.55, 0.55]) {
        const footing = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.09, 0.13), concMat);
        footing.position.set(sx, 0.045, 0);
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.056, 1.72, 0.056), greenMetal);
        leg.position.set(sx, 0.86, 0);
        leg.castShadow = true;
        // 顶部屋檐斜撑木托架
        const corbel = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.26), greenMetal);
        corbel.position.set(sx, 1.76, 0.09);
        corbel.rotation.x = -0.58;
        g.add(footing, leg, corbel);
    }
    const bCase = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.90, 0.10), greenMetal);
    bCase.position.set(0, 1.38, 0);
    const bFace = new THREE.Mesh(
        new THREE.PlaneGeometry(1.14, 0.78),
        new THREE.MeshStandardMaterial({ map: createBulletinBoardTexture(), roughness: 0.62 })
    );
    bFace.position.set(0, 1.38, 0.052);
    bFace.userData.noOutline = true;
    const bGlass = new THREE.Mesh(
        new THREE.PlaneGeometry(1.18, 0.82),
        new THREE.MeshPhysicalMaterial({ color: 0xeef8ff, transparent: true, opacity: 0.18, roughness: 0.06, depthWrite: false })
    );
    bGlass.position.set(0, 1.38, 0.062);
    bGlass.userData.noOutline = true;

    const bRoof = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.075, 0.48), greenMetal);
    bRoof.position.set(0, 1.90, 0.04);
    bRoof.rotation.x = 0.22;
    bRoof.castShadow = true;
    g.add(bCase, bFace, bGlass, bRoof, buildContactShadow(1.45, 0.55, 0.46));
    g.userData.assetMeta = { id: 'neighborhood_board', category: 'street_prop' };
    return g;
}

/** 9. 精工 S 型卷草铸铁公园长椅（ExtrudeGeometry 优雅雕花铸铁侧架 + 6 条倒角实木座背板！） */
export function createParkBenchAsset() {
    const g = new THREE.Group();
    g.name = 'asset_park_bench';
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x262c34, roughness: 0.44, metalness: 0.68 });
    const woodTex = createWarmWoodGrainTextures({ base: '#966b42', planks: 5, seed: 2219 });
    const woodMat = new THREE.MeshStandardMaterial({ map: woodTex.map, bumpMap: woodTex.bumpMap, bumpScale: 0.012, roughness: 0.76 });

    // 真实 S 形曲线铸铁侧架轮廓（X 为前后纵深 z，Y 为高度，脚底严格 y = 0！）
    const legShape = new THREE.Shape();
    legShape.moveTo(-0.22, 0);
    legShape.lineTo(-0.17, 0);
    legShape.quadraticCurveTo(-0.14, 0.22, -0.15, 0.39);
    legShape.lineTo(0.16, 0.39);
    legShape.quadraticCurveTo(0.18, 0.20, 0.22, 0);
    legShape.lineTo(0.27, 0);
    legShape.quadraticCurveTo(0.22, 0.24, 0.21, 0.42);
    legShape.lineTo(0.20, 0.56);
    legShape.quadraticCurveTo(0.18, 0.60, 0.12, 0.59);
    legShape.lineTo(-0.14, 0.55);
    legShape.lineTo(-0.22, 0.82);
    legShape.lineTo(-0.26, 0.81);
    legShape.lineTo(-0.18, 0.44);
    legShape.quadraticCurveTo(-0.20, 0.20, -0.22, 0);
    legShape.closePath();

    const legGeo = new THREE.ExtrudeGeometry(legShape, { depth: 0.032, bevelEnabled: false });
    legGeo.translate(0, 0, -0.016);
    legGeo.rotateY(-Math.PI / 2); // 轮廓横轴沿局部 +Z（前）/-Z（后）！

    for (const sx of [-0.48, 0.48]) {
        const frame = new THREE.Mesh(legGeo, ironMat);
        frame.position.x = sx;
        frame.castShadow = true;
        // 扶手内卷花装饰圈
        const scroll = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.010, 5, 12), ironMat);
        scroll.rotation.y = Math.PI / 2;
        scroll.position.set(sx, 0.49, 0.04);
        scroll.userData.noOutline = true;
        g.add(frame, scroll);
    }
    // 座下铁艺交叉拉撑
    const tieBar = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.96, 6), ironMat);
    tieBar.rotation.z = Math.PI / 2;
    tieBar.position.set(0, 0.28, -0.02);
    g.add(tieBar);

    // 3 条微弧贴合座面实木板 + 3 条靠背实木板
    const seatSpecs = [
        [0.415, 0.14, 0.05],
        [0.405, 0.02, 0.0],
        [0.408, -0.10, -0.06],
    ];
    for (const [sy, sz, rx] of seatSpecs) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.028, 0.092), woodMat);
        slat.position.set(0, sy, sz);
        slat.rotation.x = rx;
        slat.castShadow = true;
        g.add(slat);
    }
    const backSpecs = [
        [0.56, -0.175],
        [0.67, -0.205],
        [0.78, -0.235],
    ];
    for (const [by, bz] of backSpecs) {
        const bSlat = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.082, 0.026), woodMat);
        bSlat.position.set(0, by, bz);
        bSlat.rotation.x = -0.24;
        bSlat.castShadow = true;
        g.add(bSlat);
    }
    g.add(buildContactShadow(1.30, 0.62, 0.46));
    g.userData.assetMeta = { id: 'park_bench', category: 'street_prop', size: [1.16, 0.84, 0.56] };
    return g;
}

/** 10. 实木边框 + 顶部黄铜合页 + 侧链 + 粉笔槽 A 字活体手写黑板立牌（四脚严丝触地 y=0！） */
export function createChalkboardEaselAsset(chalkTex) {
    const g = new THREE.Group();
    g.name = 'asset_diegetic_chalkboard';
    const woodTex = createWarmWoodGrainTextures({ base: '#7d5432', planks: 4, seed: 2219 });
    const frameMat = new THREE.MeshStandardMaterial({ map: woodTex.map, roughness: 0.78 });
    const slateMat = new THREE.MeshStandardMaterial({ map: chalkTex, roughness: 0.80 });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x2a2e36, roughness: 0.45, metalness: 0.70 });

    const tilt = 0.20;
    const legH = 0.90;
    const cosT = Math.cos(tilt);
    const sinT = Math.sin(tilt);
    const topY = legH * cosT; // 顶点精确高度 ≈ 0.882

    // 前后双 A 字木框（底端精确落在 y = 0.000！）
    for (const s of [1, -1]) {
        const panel = new THREE.Group();
        panel.position.set(0, topY, 0);
        panel.rotation.x = -s * tilt;

        for (const sx of [-0.26, 0.26]) {
            const stile = new THREE.Mesh(new THREE.BoxGeometry(0.042, legH, 0.032), frameMat);
            stile.position.set(sx, -legH * 0.5, 0);
            stile.castShadow = true;
            panel.add(stile);
        }
        const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.044, 0.034), frameMat);
        topRail.position.set(0, -0.022, 0);
        const botRail = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.044, 0.034), frameMat);
        botRail.position.set(0, -0.74, 0);
        panel.add(topRail, botRail);

        if (s === 1) {
            const board = new THREE.Mesh(new THREE.PlaneGeometry(0.49, 0.68), slateMat);
            board.position.set(0, -0.38, 0.017);
            board.userData.noOutline = true;
            // 粉笔槽与三支彩色粉笔
            const ledge = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.022, 0.056), frameMat);
            ledge.position.set(0, -0.73, 0.038);
            const chalkCols = [0xf6f4ee, 0xf2b6c2, 0xf5df88];
            chalkCols.forEach((cc, ci) => {
                const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.052, 6), new THREE.MeshStandardMaterial({ color: cc }));
                stick.rotation.z = Math.PI / 2;
                stick.position.set(-0.12 + ci * 0.11, -0.712, 0.045);
                stick.userData.noOutline = true;
                panel.add(stick);
            });
            panel.add(board, ledge);
        } else {
            const backPanel = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.68, 0.014), frameMat);
            backPanel.position.set(0, -0.38, 0);
            panel.add(backPanel);
        }
        g.add(panel);
    }
    // 两侧防滑金属撑链
    const spanZ = 2 * 0.64 * sinT;
    for (const sx of [-0.26, 0.26]) {
        const chain = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.010, spanZ), ironMat);
        chain.position.set(sx, topY - 0.64 * cosT, 0);
        chain.userData.noOutline = true;
        g.add(chain);
    }
    g.add(buildContactShadow(0.68, 0.50, 0.46));
    g.userData.assetMeta = { id: 'diegetic_chalkboard', category: 'florist_prop' };
    return g;
}
