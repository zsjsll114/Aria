/**
 * web/src/core/visualizers/vitrail/vitrailScenes.js
 * 「琉璃龛 · Vitrail」—— 8 种高辨识度立体建筑空间原型装配器
 *
 * 彻底打破单一矩形走廊模板同质化：
 *   1. cathedral   — 哥特圣光尖拱大殿（窄高主殿、群柱飞扶肋、烛台长廊、巨大玫瑰窗 + 摆动铜香炉）
 *   2. observatory — 星穹浑天观象台（八角干石铜罗盘地板、赤道仪望远镜、双星宿圆窗、三环浑仪直面星空穹顶）
 *   3. cloister    — 安藤青石水院（宽阔平镜庭院 + 木缘侧平台 + 飞石步汀 + 偏心圆窗「圆悟」与障子风铃）
 *   4. pavilion    — 折光晶体棱阁（锯齿斜切玄武岩平台 + 折纸V形人字桁架 + 菱形折射坛窗 + 八面晶棱）
 *   5. rotunda     — 星穹万神坛（十一柱真半圆弧墙 + 放射穹顶肋 + 天顶开放日轮穹眼 + 圆形水池与青铜圣火鼎）
 *   6. arcade      — 威尼斯水上拱廊（阔水泻湖 + 反曲摩尔尖瓣拱 + 远景石拱桥 + 系泊木桩六角船灯）
 *   7. scriptorium — 秘阁穹廊（干石棋盘读经主步道 + 展开羊皮纸读经台 + 暖光双层藏书阁 + 悬吊星仪）
 *   8. atrium      — 曦光植物水晶花房（曲线园林步道 + 阶梯花坛棕榈铜叶簇 + 通透全玻拱顶 + 三环露珠仪）
 *
 * 严格遵循中央歌词阅读通道无遮挡约束 (|x| < 3.0, y in [1.2, 3.8], z in [-5.0, 2.2])。
 */

import {
    MAT_STONE,
    MAT_TRIM,
    MAT_METAL,
    MAT_GLASS,
    MAT_CRYSTAL,
    MAT_WATER,
    MAT_SHAFT,
    MeshBuilder,
    addChamferedBox,
} from './vitrailMeshCore.js';
import {
    addLathe,
    addSweptProfile,
    addSculptedColumn,
    addMultiOrderArch,
    addTraceryRoseWindow,
    addRoseApertureSurround,
    addRecessedWindowBay,
    addTurnedBalustrade,
    addEnclosureWallBay,
    addGroinVaultBay,
    buildOrnateGimbalRing,
    buildOrnateLanternMesh,
    addFacetedChevronTruss,
    addDiamondPrismWindow,
    addCircularMoonAperture,
    addVenetianOgeeArchBay,
    addBotanicalPalmFrondCluster,
    addTelescopePedestal,
    addPantheonTripodBrazier,
    addLecternFolioStand,
    buildZenShojiWindChimeMesh,
    buildFacetedCrystalPrismMesh,
    buildVenetianHexLanternMesh,
    buildBotanicalDewOrbMesh,
    buildGothicCoronaChandelierMesh,
    addGothicReredosScreen,
    addOrnateCandelabraTorchere,
    addGothicFloorCandelabrum,
    addLibraryGalleryLantern,
    addGothicCrocketedPinnacle,
    addCarvedDentilCorniceArc,
    addVenetianQuatrefoilLoggia,
    addWoodRollingLadder,
    addCrystalClusterSpire,
    addZenSteppingStone,
    addJapaneseTaikoBridge,
    addVenetianCanalBridge,
    addVenetianLampPost,
} from './vitrailPrimitives.js';

export function addLightShaftQuad(mb, t0, t1, b1, b0) {
    const i0 = mb.addVertex(t0[0], t0[1], t0[2], 0, 0, 1, 0, 1, MAT_SHAFT);
    const i1 = mb.addVertex(t1[0], t1[1], t1[2], 0, 0, 1, 1, 1, MAT_SHAFT);
    const i2 = mb.addVertex(b1[0], b1[1], b1[2], 0, 0, 1, 1, 0, MAT_SHAFT);
    const i3 = mb.addVertex(b0[0], b0[1], b0[2], 0, 0, 1, 0, 0, MAT_SHAFT);
    mb.addQuad(i0, i1, i2, i3);
}

function addFullWaterPlane(waterBuilder, halfW = 5.8, zFront = 9.5, zBack = -14.8) {
    waterBuilder.addFlatQuad(
        [-halfW, 0, zFront],
        [halfW, 0, zFront],
        [halfW, 0, zBack],
        [-halfW, 0, zBack],
        0, 0, 1, 1, MAT_WATER,
    );
}

function addSideTerraceDecks(mb, courtHalfW = 4.35, deckH = 0.22, withCurbMetal = true) {
    addChamferedBox(mb, { cx: -(courtHalfW + 6.0), cy: -0.37 + deckH, cz: -4.2, sx: 12.0, sy: 0.74, sz: 29.0, bevel: 0.055, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: (courtHalfW + 6.0), cy: -0.37 + deckH, cz: -4.2, sx: 12.0, sy: 0.74, sz: 29.0, bevel: 0.055, matId: MAT_STONE, matBevelId: MAT_TRIM });
    if (withCurbMetal) {
        addChamferedBox(mb, { cx: -courtHalfW, cy: deckH * 0.5, cz: -4.2, sx: 0.44, sy: deckH, sz: 26.2, bevel: 0.03, matId: MAT_TRIM, matBevelId: MAT_STONE });
        addChamferedBox(mb, { cx: courtHalfW, cy: deckH * 0.5, cz: -4.2, sx: 0.44, sy: deckH, sz: 26.2, bevel: 0.03, matId: MAT_TRIM, matBevelId: MAT_STONE });
        addChamferedBox(mb, { cx: -courtHalfW - 0.12, cy: deckH + 0.01, cz: -4.2, sx: 0.04, sy: 0.022, sz: 25.4, bevel: 0.004, matId: MAT_METAL });
        addChamferedBox(mb, { cx: courtHalfW + 0.12, cy: deckH + 0.01, cz: -4.2, sx: 0.04, sy: 0.022, sz: 25.4, bevel: 0.004, matId: MAT_METAL });
    }
    addChamferedBox(mb, { cx: 0, cy: 0.12, cz: -14.8, sx: courtHalfW * 2 + 1.2, sy: 0.24, sz: 0.72, bevel: 0.04, matId: MAT_TRIM, matBevelId: MAT_STONE });
}

function addGothicReliquaryTabernacle(mb, x, y, z) {
    // 哥特圣龛尖塔华盖（阶梯石座 -> 四柱尖拱玻璃龛 -> 车削尖塔尖顶，严格置于圣坛双侧 |x|>=3.5, z<-12）
    addChamferedBox(mb, { cx: x, cy: y + 0.32, cz: z, sx: 0.96, sy: 0.64, sz: 0.96, bevel: 0.04, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: x, cy: y + 0.72, cz: z, sx: 0.78, sy: 0.16, sz: 0.78, bevel: 0.025, matId: MAT_TRIM, matBevelId: MAT_STONE });
    for (const dx of [-0.28, 0.28]) {
        for (const dz of [-0.28, 0.28]) {
            addLathe(mb, {
                cx: x + dx, cy: y + 0.80, cz: z + dz,
                segs: 10,
                matId: MAT_TRIM,
                profile: [
                    [0.068, 0.00, true, MAT_TRIM],
                    [0.046, 0.10, true, MAT_STONE],
                    [0.042, 1.38, false, MAT_STONE],
                    [0.068, 1.50, true, MAT_TRIM],
                ],
            });
        }
    }
    // 龛内精工哥特鎏金圣物显供龛（纤细 4 肋铜笼 + 双道腰环 + 内嵌温润发光晶芯 + 顶部尖拱眉楣）
    addLathe(mb, {
        cx: x, cy: y + 0.96, cz: z,
        segs: 12,
        matId: MAT_CRYSTAL,
        profile: [
            [0.09, 0.00, true, MAT_METAL],
            [0.045, 0.14, true, MAT_METAL],
            [0.105, 0.24, true, MAT_METAL],
            [0.095, 0.30, false, MAT_CRYSTAL],
            [0.115, 0.62, false, MAT_CRYSTAL],
            [0.090, 0.94, false, MAT_CRYSTAL],
            [0.105, 1.00, true, MAT_METAL],
            [0.055, 1.12, false, MAT_METAL],
            [0.014, 1.24, true, MAT_METAL],
        ],
    });
    for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + Math.PI * 0.25;
        addChamferedBox(mb, {
            cx: x + Math.cos(a) * 0.132, cy: y + 1.58, cz: z + Math.sin(a) * 0.132,
            sx: 0.020, sy: 0.78, sz: 0.020, bevel: 0.004, matId: MAT_METAL,
        });
    }
    const relRingPts = [];
    for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        relRingPts.push([x + Math.cos(a) * 0.135, y + 1.58, z + Math.sin(a) * 0.135]);
    }
    addSweptProfile(mb, {
        points: relRingPts,
        section: [[-0.015, 0.022], [0.015, 0.022], [0.015, -0.022], [-0.015, -0.022]],
        closedPath: true,
        matId: MAT_METAL,
        planeNormal: [0, 1, 0],
    });
    addChamferedBox(mb, { cx: x, cy: y + 2.38, cz: z, sx: 0.82, sy: 0.16, sz: 0.82, bevel: 0.03, matId: MAT_TRIM, matBevelId: MAT_STONE });
    // 八角哥特石雕尖塔顶冠与铜尖饰
    addLathe(mb, {
        cx: x, cy: y + 2.46, cz: z,
        segs: 8,
        matId: MAT_TRIM,
        profile: [
            [0.42, 0.00, true, MAT_TRIM],
            [0.34, 0.26, true, MAT_STONE],
            [0.24, 0.68, false, MAT_TRIM],
            [0.14, 1.24, false, MAT_STONE],
            [0.055, 1.72, true, MAT_TRIM],
            [0.085, 1.82, false, MAT_METAL],
            [0.015, 2.04, true, MAT_METAL],
        ],
    });
}

function addZenStoneLanternToro(mb, x, y, z) {
    // 传统春日型六角雕石灯笼 (Kasuga Stone Toro: 六角基坛 -> 束腰石柱 -> 莲瓣中台 -> 六柱镂空火袋 -> 飞翘曲檐伞盖 -> 宝珠顶)
    addLathe(mb, {
        cx: x, cy: y, cz: z,
        segs: 6,
        matId: MAT_STONE,
        profile: [
            [0.44, 0.00, true, MAT_STONE],
            [0.38, 0.14, true, MAT_TRIM],
            [0.24, 0.22, true, MAT_TRIM],
            [0.14, 0.30, true, MAT_STONE],
            [0.13, 0.62, false, MAT_STONE],
            [0.17, 0.66, true, MAT_TRIM],
            [0.13, 0.70, false, MAT_STONE],
            [0.14, 0.96, true, MAT_STONE],
            [0.24, 1.04, false, MAT_TRIM],
            [0.38, 1.14, true, MAT_TRIM],
            [0.34, 1.20, true, MAT_TRIM],
        ],
    });
    // 内部柔和和纸发光火芯 + 六根细雕石火袋角柱
    addLathe(mb, {
        cx: x, cy: y + 1.22, cz: z,
        segs: 6,
        matId: MAT_CRYSTAL,
        profile: [
            [0.14, 0.00, true, MAT_CRYSTAL],
            [0.15, 0.36, true, MAT_CRYSTAL],
        ],
    });
    for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        addChamferedBox(mb, {
            cx: x + Math.cos(a) * 0.22, cy: y + 1.41, cz: z + Math.sin(a) * 0.22,
            sx: 0.052, sy: 0.42, sz: 0.052, bevel: 0.008, ry: -a, matId: MAT_TRIM,
        });
    }
    // 飞翘六角曲坡伞盖 (Upturned Curved Kasa Roof) + 莲台宝珠顶 (Hoju Jewel Finial)
    addLathe(mb, {
        cx: x, cy: y + 1.60, cz: z,
        segs: 6,
        matId: MAT_TRIM,
        profile: [
            [0.58, 0.04, true, MAT_TRIM],
            [0.50, 0.01, false, MAT_TRIM],
            [0.34, 0.14, false, MAT_STONE],
            [0.18, 0.28, true, MAT_TRIM],
            [0.14, 0.34, false, MAT_TRIM],
            [0.08, 0.40, false, MAT_METAL],
            [0.105, 0.46, false, MAT_METAL],
            [0.014, 0.58, true, MAT_METAL],
        ],
    });
}

function addCraneBracketArm(mb, xWall, xHook, yHook, zPos) {
    const dir = xHook > xWall ? 1 : -1;
    const span = Math.abs(xHook - xWall);
    addChamferedBox(mb, {
        cx: (xWall + xHook) * 0.5, cy: yHook, cz: zPos,
        sx: span + 0.14, sy: 0.08, sz: 0.09, bevel: 0.014, matId: MAT_METAL,
    });
    addSweptProfile(mb, {
        points: [
            [xWall + dir * 0.04, yHook - 0.65, zPos],
            [xWall + dir * span * 0.46, yHook - 0.24, zPos],
            [xHook - dir * 0.06, yHook - 0.02, zPos],
        ],
        section: [[-0.026, 0.026], [0.026, 0.026], [0.026, -0.026], [-0.026, -0.026]],
        matId: MAT_METAL,
        capEnds: true,
    });
    addLathe(mb, {
        cx: xHook, cy: yHook - 0.06, cz: zPos,
        segs: 16,
        matId: MAT_METAL,
        profile: [
            [0.065, -0.06, true, MAT_METAL],
            [0.095, 0.02, true, MAT_TRIM],
            [0.055, 0.10, true, MAT_METAL],
        ],
    });
}

function buildAstrolabeGlobeMesh(outerR = 1.05, suspensionLen = 0) {
    const mb = new MeshBuilder();
    const ringOuter = buildOrnateGimbalRing({ radius: outerR, width: 0.065, thick: 0.11, segments: 56, matId: MAT_METAL });
    const appendBuf = (buf, rx = 0, ry = 0, rz = 0) => {
        const base = mb.positions.length / 3;
        const cx = Math.cos(rx), sx = Math.sin(rx);
        const cy = Math.cos(ry), sy = Math.sin(ry);
        const cz = Math.cos(rz), sz = Math.sin(rz);
        const rot = (x, y, z) => {
            const y1 = y * cx - z * sx, z1 = y * sx + z * cx;
            const x2 = x * cy + z1 * sy, z2 = -x * sy + z1 * cy;
            return [x2 * cz - y1 * sz, x2 * sz + y1 * cz, z2];
        };
        for (let i = 0; i < buf.vertexCount; i++) {
            const p = rot(buf.positions[i * 3], buf.positions[i * 3 + 1], buf.positions[i * 3 + 2]);
            const n = rot(buf.normals[i * 3], buf.normals[i * 3 + 1], buf.normals[i * 3 + 2]);
            mb.addVertex(p[0], p[1], p[2], n[0], n[1], n[2], buf.uvs[i * 2], buf.uvs[i * 2 + 1], buf.matIds[i]);
        }
        for (let i = 0; i < buf.indices.length; i++) {
            mb.indices.push(base + buf.indices[i]);
        }
    };
    appendBuf(ringOuter, 0, 0, 0);
    const ringInner = buildOrnateGimbalRing({ radius: outerR * 0.78, width: 0.055, thick: 0.09, segments: 48, matId: MAT_METAL });
    appendBuf(ringInner, Math.PI * 0.42, 0.35, 0);
    const lanternCore = buildOrnateLanternMesh(outerR * 0.28, outerR * 0.48, 0);
    appendBuf(lanternCore, 0, 0, 0);
    if (suspensionLen > 0.05) {
        addLathe(mb, {
            cx: 0, cy: outerR + 0.06, cz: 0,
            segs: 12,
            matId: MAT_METAL,
            profile: [
                [0.045, 0.0, true, MAT_METAL],
                [0.022, 0.08, false, MAT_METAL],
                [0.020, suspensionLen, true, MAT_METAL],
            ],
        });
    }
    return mb.toBuffers();
}

function buildCathedralScene(mb, shaftBuilder, waterBuilder, dynamicParts) {
    // 1. 哥特圣光尖拱大殿：深邃矩形圣水长廊 + 阶梯圣坛 + 巨型玫瑰窗 + 双对青铜长烛台
    addSideTerraceDecks(mb, 4.25, 0.22, true);
    addFullWaterPlane(waterBuilder, 4.30);
    addChamferedBox(mb, { cx: 0, cy: 0.17, cz: -12.6, sx: 7.4, sy: 0.34, sz: 4.3, bevel: 0.04, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: 0, cy: 0.43, cz: -12.9, sx: 5.4, sy: 0.24, sz: 2.9, bevel: 0.035, matId: MAT_TRIM, matBevelId: MAT_STONE });
    addChamferedBox(mb, { cx: 0, cy: 0.64, cz: -13.15, sx: 3.6, sy: 0.20, sz: 1.85, bevel: 0.03, matId: MAT_STONE, matBevelId: MAT_TRIM });

    const zBays = [-12.2, -8.2, -4.2, -0.2, 3.6];
    for (let idx = 0; idx < zBays.length; idx++) {
        const zBay = zBays[idx];
        addSculptedColumn(mb, { x: -4.55, baseY: 0.1, z: zBay, radius: 0.44, height: 7.05, flutes: 16, style: 'gothic_cluster' });
        addSculptedColumn(mb, { x: 4.55, baseY: 0.1, z: zBay, radius: 0.44, height: 7.05, flutes: 16, style: 'gothic_cluster' });
        // 柱头之上哥特高耸带卷叶八角扶壁小尖塔 (Gothic Pier Pinnacles, y = 7.35..9.00)
        addGothicCrocketedPinnacle(mb, { x: -4.64, y: 7.34, z: zBay, height: 1.68 });
        addGothicCrocketedPinnacle(mb, { x: 4.64, y: 7.34, z: zBay, height: 1.68 });
        addMultiOrderArch(mb, {
            span: 9.1, springY: 7.05, apexY: 11.15, z: zBay,
            ribWidth: 0.50, ribDepth: 0.58, pointed: true, withSpandrel: true, withPendant: true,
        });
        if (idx < zBays.length - 1) {
            const zMid = (zBay + zBays[idx + 1]) * 0.5;
            const dBay = Math.abs(zBays[idx + 1] - zBay);
            addGroinVaultBay(mb, {
                spanX: 9.1, zCenter: zMid,
                bayDepth: dBay, springY: 7.12, apexY: 11.15, withWebbing: true, starVault: true,
            });
            // 高位三叶连拱高窗盲廊 (Triforium Blind Arcade Gallery, y = 5.55..6.86，远离阅读走廊)
            for (const sgn of [-1, 1]) {
                const tx = sgn * 4.62;
                addChamferedBox(mb, { cx: tx, cy: 5.58, cz: zMid, sx: 0.44, sy: 0.16, sz: dBay - 0.85, bevel: 0.025, matId: MAT_TRIM, matBevelId: MAT_STONE });
                for (let k = -1; k <= 1; k++) {
                    const subZ = zMid + k * 0.82;
                    addLathe(mb, {
                        cx: tx, cy: 5.66, cz: subZ,
                        segs: 10,
                        matId: MAT_TRIM,
                        profile: [
                            [0.095, 0.00, true, MAT_TRIM],
                            [0.068, 0.12, true, MAT_STONE],
                            [0.062, 0.86, false, MAT_STONE],
                            [0.105, 1.00, true, MAT_TRIM],
                        ],
                    });
                }
                for (const subMid of [-0.41, 0.41]) {
                    const triPts = [];
                    for (let j = 0; j <= 8; j++) {
                        const a = (j / 8) * Math.PI;
                        triPts.push([tx, 6.62 + Math.pow(Math.sin(a), 0.78) * 0.34, zMid + subMid - 0.39 * Math.cos(a)]);
                    }
                    addSweptProfile(mb, {
                        points: triPts,
                        section: [[-0.048, 0.08], [0.048, 0.08], [0.042, -0.08], [-0.042, -0.08]],
                        matId: MAT_TRIM,
                        planeNormal: [sgn, 0, 0],
                        capEnds: true,
                    });
                }
                // 高位三层立面天窗：真正发光的哥特双联高侧彩绘花窗 (Clerestory Stained-Glass Lancets, y = 7.3..9.5)
                addRecessedWindowBay(mb, {
                    cx: sgn * 5.05, cy: 8.45, cz: zMid,
                    width: 2.15, height: 2.15, depth: 0.42,
                    ry: sgn > 0 ? -Math.PI * 0.5 : Math.PI * 0.5,
                    cols: 2, rows: 3, headType: 'pointed', frameMat: MAT_TRIM,
                });
            }
        }
    }
    addChamferedBox(mb, { cx: 0, cy: 11.20, cz: -4.2, sx: 0.42, sy: 0.34, sz: 17.6, bevel: 0.04, matId: MAT_TRIM, matBevelId: MAT_STONE });
    addChamferedBox(mb, { cx: -4.55, cy: 7.10, cz: -4.2, sx: 0.56, sy: 0.48, sz: 17.6, bevel: 0.045, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: 4.55, cy: 7.10, cz: -4.2, sx: 0.56, sy: 0.48, sz: 17.6, bevel: 0.045, matId: MAT_STONE, matBevelId: MAT_TRIM });

    addTurnedBalustrade(mb, { x0: -4.15, z0: -11.15, x1: -1.45, z1: -11.15, y: 0.28, height: 0.88, spacing: 0.42, style: 'gothic_tracery' });
    addTurnedBalustrade(mb, { x0: 1.45, z0: -11.15, x1: 4.15, z1: -11.15, y: 0.28, height: 0.88, spacing: 0.42, style: 'gothic_tracery' });
    // 两侧外廊哥特镂空尖拱唱诗班护栏 (Gothic Tracery Choir Stall Balustrades, |x| = 5.55 远离中央视廊)
    addTurnedBalustrade(mb, { x0: -5.55, z0: -10.8, x1: -5.55, z1: 2.2, y: 0.22, height: 0.92, spacing: 0.48, newelInterval: 3.6, style: 'gothic_tracery' });
    addTurnedBalustrade(mb, { x0: 5.55, z0: -10.8, x1: 5.55, z1: 2.2, y: 0.22, height: 0.92, spacing: 0.48, newelInterval: 3.6, style: 'gothic_tracery' });

    // 圣坛中央五联盲拱精雕石祭台 (Carved Gothic Arcaded High Altar Frontal) + 五联哥特尖塔山形祭坛屏风 (z = -13.72)
    addChamferedBox(mb, { cx: 0, cy: 1.06, cz: -13.35, sx: 2.38, sy: 0.64, sz: 1.02, bevel: 0.035, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: 0, cy: 1.44, cz: -13.35, sx: 2.64, sy: 0.14, sz: 1.20, bevel: 0.032, matId: MAT_TRIM, matBevelId: MAT_STONE });
    for (let ab = 0; ab < 5; ab++) {
        const ax = -0.92 + ab * 0.46;
        addChamferedBox(mb, { cx: ax, cy: 1.05, cz: -12.82, sx: 0.36, sy: 0.44, sz: 0.06, bevel: 0.012, matId: MAT_STONE, matBevelId: MAT_TRIM });
        const frPts = [];
        for (let k = 0; k <= 8; k++) {
            const a = (k / 8) * Math.PI;
            frPts.push([ax - 0.16 * Math.cos(a), 1.12 + Math.pow(Math.sin(a), 0.78) * 0.16, -12.78]);
        }
        addSweptProfile(mb, {
            points: frPts,
            section: [[-0.018, 0.030], [0.018, 0.030], [0.015, -0.030], [-0.015, -0.030]],
            matId: MAT_TRIM,
            planeNormal: [0, 0, 1],
            capEnds: true,
        });
    }
    addGothicReredosScreen(mb, { cx: 0, y: 1.48, cz: -13.72, width: 3.30, height: 2.08, bays: 5 });
    // 圣坛两侧高耸雕石哥特圣龛尖塔华盖 (Reliquary Tabernacle Canopies)
    addGothicReliquaryTabernacle(mb, -3.72, 0.22, -12.68);
    addGothicReliquaryTabernacle(mb, 3.72, 0.22, -12.68);

    // 4 座三叉卷草落地火炬烛台 + 2 座前景博物馆级三足哥特圣烛台 (|x| >= 3.55 或 z < -12)
    addOrnateCandelabraTorchere(mb, { x: -2.35, y: 0.55, z: -12.55 });
    addOrnateCandelabraTorchere(mb, { x: 2.35, y: 0.55, z: -12.55 });
    addOrnateCandelabraTorchere(mb, { x: -3.58, y: 0.22, z: -8.2 });
    addOrnateCandelabraTorchere(mb, { x: 3.58, y: 0.22, z: -8.2 });
    addGothicFloorCandelabrum(mb, { x: -3.65, y: 0.22, z: -0.2 });
    addGothicFloorCandelabrum(mb, { x: 3.65, y: 0.22, z: -0.2 });

    addChamferedBox(mb, { cx: -5.5, cy: 5.2, cz: -14.6, sx: 3.6, sy: 10.8, sz: 0.95, bevel: 0.05, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: 5.5, cy: 5.2, cz: -14.6, sx: 3.6, sy: 10.8, sz: 0.95, bevel: 0.05, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: 0, cy: 1.04, cz: -14.55, sx: 7.5, sy: 0.76, sz: 0.88, bevel: 0.04, matId: MAT_TRIM, matBevelId: MAT_STONE });
    addChamferedBox(mb, { cx: 0, cy: 2.02, cz: -14.48, sx: 7.7, sy: 0.19, sz: 0.96, bevel: 0.035, matId: MAT_TRIM, matBevelId: MAT_STONE });
    for (const pxSill of [-2.55, -0.85, 0.85, 2.55]) {
        addSculptedColumn(mb, { x: pxSill, baseY: 1.25, z: -14.44, radius: 0.12, height: 0.85, flutes: 10, style: 'classical' });
    }
    addChamferedBox(mb, { cx: 0, cy: 9.85, cz: -14.6, sx: 14.6, sy: 2.2, sz: 0.95, bevel: 0.05, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addRoseApertureSurround(mb, { cx: 0, cy: 5.55, cz: -14.32, innerRadius: 3.30, halfW: 4.0, halfBot: 3.55, halfTop: 4.1, thickness: 0.72 });
    addTraceryRoseWindow(mb, { cx: 0, cy: 5.55, cz: -14.2, radius: 3.3, spokes: 12 });
    addChamferedBox(mb, { cx: -7.55, cy: 4.8, cz: -12.2, sx: 0.9, sy: 9.8, sz: 1.1, bevel: 0.04, ry: 0.32, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: 7.55, cy: 4.8, cz: -12.2, sx: 0.9, sy: 9.8, sz: 1.1, bevel: 0.04, ry: -0.32, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addRecessedWindowBay(mb, { cx: -6.35, cy: 4.65, cz: -13.15, width: 1.9, height: 6.5, depth: 0.62, ry: 0.32, cols: 2, rows: 5, headType: 'pointed' });
    addRecessedWindowBay(mb, { cx: 6.35, cy: 4.65, cz: -13.15, width: 1.9, height: 6.5, depth: 0.62, ry: -0.32, cols: 2, rows: 5, headType: 'pointed' });

    for (const zOuter of [-10.2, -6.2, -2.2, 1.8]) {
        addSculptedColumn(mb, { x: -7.35, baseY: 0.1, z: zOuter, radius: 0.34, height: 6.5, flutes: 16, style: 'classical' });
        addSculptedColumn(mb, { x: 7.35, baseY: 0.1, z: zOuter, radius: 0.34, height: 6.5, flutes: 16, style: 'classical' });
        addEnclosureWallBay(mb, { cx: -8.5, cy: 4.3, cz: zOuter, width: 3.9, height: 8.6, ry: Math.PI * 0.5 });
        addEnclosureWallBay(mb, { cx: 8.5, cy: 4.3, cz: zOuter, width: 3.9, height: 8.6, ry: -Math.PI * 0.5 });
    }

    addLightShaftQuad(shaftBuilder, [-2.2, 7.6, -13.4], [0.8, 7.6, -13.4], [3.2, 0.02, -4.5], [-0.4, 0.02, -4.5]);
    addLightShaftQuad(shaftBuilder, [-0.8, 7.6, -13.4], [2.2, 7.6, -13.4], [0.4, 0.02, -3.5], [-3.2, 0.02, -3.5]);

    dynamicParts.push({
        id: 'cathedral-halo-ring',
        pivot: [0, 5.55, -13.20],
        baseRot: [0, 0, 0],
        spinRate: [0, 0, 0.055],
        mesh: buildOrnateGimbalRing({ radius: 2.35, width: 0.085, thick: 0.13, segments: 56, matId: MAT_METAL }),
    });
    addCraneBracketArm(mb, -4.55, -3.72, 6.72, -10.2);
    addCraneBracketArm(mb, 4.55, 3.72, 6.72, -10.2);
    const coronaMesh = buildGothicCoronaChandelierMesh(0.50, 0.62);
    dynamicParts.push({ id: 'cathedral-censer-l', pivot: [-3.72, 5.26, -10.2], baseRot: [0, 0.2, 0], spinRate: [0, 0.08, 0], bobAmp: 0.06, mesh: coronaMesh });
    dynamicParts.push({ id: 'cathedral-censer-r', pivot: [3.72, 5.26, -10.2], baseRot: [0, -0.2, 0], spinRate: [0, -0.08, 0], bobAmp: 0.06, mesh: coronaMesh });
}

function buildObservatoryScene(mb, shaftBuilder, waterBuilder, dynamicParts) {
    // 2. 星穹浑天观象台：实石黄铜天文罗盘甲板 + 嵌圆星池 + 双赤道望远镜 + 开放星空夜穹（无中央玫瑰墙挡住夜空！）
    addSideTerraceDecks(mb, 4.55, 0.18, false);
    addFullWaterPlane(waterBuilder, 5.0);
    // 前景实体天文长桥与两侧嵌黄铜刻度干石地板（保留 -9.9 圆形映星水池及前台矩形星镜）
    addChamferedBox(mb, { cx: 0, cy: 0.09, cz: 3.2, sx: 9.2, sy: 0.18, sz: 5.4, bevel: 0.03, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: 0, cy: 0.09, cz: -4.2, sx: 9.2, sy: 0.18, sz: 3.2, bevel: 0.03, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: 0, cy: 0.09, cz: -14.2, sx: 11.4, sy: 0.22, sz: 2.2, bevel: 0.04, matId: MAT_STONE, matBevelId: MAT_TRIM });
    // 同心嵌铜地板经纬刻度圈 + 24 向放射黄铜方位刻度针围绕 z = -9.9 星池外缘
    for (const rComp of [2.9, 3.65, 4.45]) {
        const ringPts = [];
        for (let k = 0; k < 48; k++) {
            const a = (k / 48) * Math.PI * 2;
            ringPts.push([Math.cos(a) * rComp, 0.18, -9.9 + Math.sin(a) * rComp]);
        }
        addSweptProfile(mb, {
            points: ringPts,
            section: [[-0.08, 0.04], [0.08, 0.04], [0.08, -0.04], [-0.08, -0.04]],
            closedPath: true,
            matId: MAT_METAL,
            planeNormal: [0, 1, 0],
        });
    }
    for (let k = 0; k < 36; k++) {
        const a = (k / 36) * Math.PI * 2;
        const isMajor = k % 3 === 0;
        const rMid = isMajor ? 3.68 : 4.08;
        const lenTick = isMajor ? 1.46 : 0.66;
        addChamferedBox(mb, {
            cx: Math.cos(a) * rMid,
            cy: 0.19,
            cz: -9.9 + Math.sin(a) * rMid,
            sx: lenTick,
            sy: 0.036,
            sz: isMajor ? 0.088 : 0.042,
            bevel: 0.008,
            ry: -a,
            matId: isMajor ? MAT_METAL : MAT_TRIM,
        });
    }
    // 星空天穹 8 肋石雕子午穹骨 + 天顶观星穹眼环 + 2 圈高空黄道纬圈 (Celestial Dome Meridian Ribs & Zenith Oculus)
    const obsOculusR = 2.18;
    const obsOculusY = 10.65;
    const obsDrumR = 5.65;
    const obsDomeZ = -9.9;
    const meridianSec = [[-0.095, 0.11], [0.095, 0.11], [0.085, -0.11], [-0.085, -0.11]];
    for (let m = 0; m < 8; m++) {
        const ang = (m / 8) * Math.PI * 2 + Math.PI * 0.125;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const ribPts = [];
        for (let s = 0; s <= 12; s++) {
            const tt = s / 12;
            const rCur = obsDrumR + (obsOculusR - obsDrumR) * tt;
            const yCur = 6.85 + Math.sin(tt * Math.PI * 0.5) * (obsOculusY - 6.85);
            ribPts.push([ca * rCur, yCur, obsDomeZ + sa * rCur]);
        }
        addSweptProfile(mb, { points: ribPts, section: meridianSec, matId: MAT_TRIM, capEnds: true });
    }
    for (const [yLat, rLat, wLat] of [[8.45, 4.65, 0.085], [9.82, 3.35, 0.075], [obsOculusY, obsOculusR, 0.11]]) {
        const latPts = [];
        for (let k = 0; k < 44; k++) {
            const a = (k / 44) * Math.PI * 2;
            latPts.push([Math.cos(a) * rLat, yLat, obsDomeZ + Math.sin(a) * rLat]);
        }
        addSweptProfile(mb, {
            points: latPts,
            section: [[-wLat, wLat * 1.15], [wLat, wLat * 1.15], [wLat, -wLat * 1.15], [-wLat, -wLat * 1.15]],
            closedPath: true,
            matId: MAT_TRIM,
            planeNormal: [0, 1, 0],
        });
    }

    const obsBays = [-12.8, -7.0, -2.0, 3.0];
    for (let idx = 0; idx < obsBays.length; idx++) {
        const zObs = obsBays[idx];
        addSculptedColumn(mb, { x: -5.45, baseY: 0.1, z: zObs, radius: 0.36, height: 6.65, flutes: 20, style: 'classical' });
        addSculptedColumn(mb, { x: 5.45, baseY: 0.1, z: zObs, radius: 0.36, height: 6.65, flutes: 20, style: 'classical' });
        addMultiOrderArch(mb, {
            span: 10.9, springY: 6.7, apexY: 11.0, z: zObs,
            ribWidth: 0.38, ribDepth: 0.46, pointed: false, withSpandrel: false, withPendant: false, matTrim: MAT_METAL,
        });
    }
    addChamferedBox(mb, { cx: -5.45, cy: 6.72, cz: -4.9, sx: 0.48, sy: 0.36, sz: 17.4, bevel: 0.04, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: 5.45, cy: 6.72, cz: -4.9, sx: 0.48, sy: 0.36, sz: 17.4, bevel: 0.04, matId: MAT_STONE, matBevelId: MAT_TRIM });

    // 外墙嵌星空天体仪高窗 + 双侧赤道望远镜台座
    for (const zWall of [-9.9, -4.5, 0.5]) {
        addEnclosureWallBay(mb, { cx: -7.85, cy: 4.3, cz: zWall, width: 4.8, height: 8.6, ry: Math.PI * 0.5 });
        addEnclosureWallBay(mb, { cx: 7.85, cy: 4.3, cz: zWall, width: 4.8, height: 8.6, ry: -Math.PI * 0.5 });
        if (zWall < 0) {
            addRecessedWindowBay(mb, { cx: -7.45, cy: 4.5, cz: zWall, width: 2.0, height: 5.6, depth: 0.52, ry: Math.PI * 0.5, cols: 2, rows: 4, headType: 'arched', frameMat: MAT_METAL });
            addRecessedWindowBay(mb, { cx: 7.45, cy: 4.5, cz: zWall, width: 2.0, height: 5.6, depth: 0.52, ry: -Math.PI * 0.5, cols: 2, rows: 4, headType: 'arched', frameMat: MAT_METAL });
        }
    }
    addTelescopePedestal(mb, { x: -4.45, baseY: 0.18, z: -5.2, aimInwardSign: 1 });
    addTelescopePedestal(mb, { x: 4.45, baseY: 0.18, z: -5.2, aimInwardSign: -1 });
    addTelescopePedestal(mb, { x: -4.45, baseY: 0.18, z: -10.8, aimInwardSign: 1 });
    addTelescopePedestal(mb, { x: 4.45, baseY: 0.18, z: -10.8, aimInwardSign: -1 });

    // 后部开放观星半圆古典镂空石栏矮围墙 (y = 0..2.45)，精致层次同时完整让位给繁星银河夜空！
    const drumPts = [];
    const railTopPts = [];
    for (let i = 0; i <= 22; i++) {
        const a = -Math.PI * 0.42 + (i / 22) * Math.PI * 0.84;
        const sx = Math.sin(a) * 6.2;
        const sz = -8.5 - Math.cos(a) * 6.1;
        drumPts.push([sx, 1.48, sz]);
        railTopPts.push([sx, 2.38, sz]);
    }
    addSweptProfile(mb, {
        points: drumPts,
        section: [[-0.26, 0.14], [0.26, 0.14], [0.28, -1.48], [-0.28, -1.48]],
        matId: MAT_STONE,
        planeNormal: [0, 1, 0],
        capEnds: true,
    });
    addSweptProfile(mb, {
        points: railTopPts,
        section: [[-0.22, 0.10], [0.22, 0.10], [0.18, -0.09], [-0.18, -0.09]],
        matId: MAT_TRIM,
        planeNormal: [0, 1, 0],
        capEnds: true,
    });
    for (let i = 0; i <= 18; i++) {
        const a = -Math.PI * 0.40 + (i / 18) * Math.PI * 0.80;
        const bx = Math.sin(a) * 6.2;
        const bz = -8.5 - Math.cos(a) * 6.1;
        const isPier = i % 6 === 0;
        if (isPier) {
            addChamferedBox(mb, { cx: bx, cy: 1.94, cz: bz, sx: 0.34, sy: 0.82, sz: 0.34, bevel: 0.03, ry: -a, matId: MAT_TRIM, matBevelId: MAT_STONE });
        } else {
            addLathe(mb, {
                cx: bx, cy: 1.56, cz: bz,
                segs: 12,
                matId: MAT_TRIM,
                profile: [
                    [0.095, 0.00, true, MAT_TRIM],
                    [0.052, 0.14, false, MAT_STONE],
                    [0.108, 0.36, false, MAT_STONE],
                    [0.048, 0.62, false, MAT_STONE],
                    [0.092, 0.76, true, MAT_TRIM],
                ],
            });
        }
    }
    // 左右各一扇小型黄道星图圆窗 (保留中央浑天仪背后的澄澈星空！)
    addRoseApertureSurround(mb, { cx: -4.45, cy: 5.5, cz: -13.65, innerRadius: 1.38, halfW: 2.0, halfBot: 3.1, halfTop: 2.6, thickness: 0.6 });
    addTraceryRoseWindow(mb, { cx: -4.45, cy: 5.5, cz: -13.55, radius: 1.38, spokes: 10 });
    addRoseApertureSurround(mb, { cx: 4.45, cy: 5.5, cz: -13.65, innerRadius: 1.38, halfW: 2.0, halfBot: 3.1, halfTop: 2.6, thickness: 0.6 });
    addTraceryRoseWindow(mb, { cx: 4.45, cy: 5.5, cz: -13.55, radius: 1.38, spokes: 10 });

    // z = -9.9 圆形水池中央矗立古典车削浑仪雕石基坛 + 四向古典涡卷扶腿 + 双阶弧形子午托架 + 发光天体晶芯
    addLathe(mb, {
        cx: 0, cy: 0.18, cz: -9.9,
        segs: 40,
        matId: MAT_TRIM,
        profile: [
            [2.12, 0.00, true, MAT_STONE],
            [1.98, 0.16, true, MAT_TRIM],
            [1.72, 0.24, true, MAT_STONE],
            [1.46, 0.34, true, MAT_TRIM],
            [0.62, 0.44, true, MAT_STONE],
        ],
    });
    // 凹槽古典石柱浑仪立柱（取代粗糙方块柱！）
    addLathe(mb, {
        cx: 0, cy: 0.56, cz: -9.9,
        segs: 24,
        flutes: 12,
        fluteAmp: 0.055,
        matId: MAT_TRIM,
        profile: [
            [0.54, 0.00, true, MAT_TRIM],
            [0.44, 0.22, true, MAT_STONE],
            [0.32, 0.42, false, MAT_TRIM],
            [0.28, 1.88, false, MAT_TRIM],
            [0.36, 2.06, true, MAT_METAL],
            [0.48, 2.28, false, MAT_TRIM],
            [0.54, 2.42, true, MAT_TRIM],
        ],
    });
    // 四向优雅 S 形古典涡卷扶腿支撑浑仪立柱
    for (let k = 0; k < 4; k++) {
        const ang = (k / 4) * Math.PI * 2 + Math.PI * 0.25;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const legPts = [];
        for (let s = 0; s <= 10; s++) {
            const tt = s / 10;
            const r = 1.48 - tt * 1.06 + Math.sin(tt * Math.PI * 2) * 0.10;
            const y = 0.52 + tt * 2.15;
            legPts.push([ca * r, y, -9.9 + sa * r]);
        }
        addSweptProfile(mb, {
            points: legPts,
            section: [[-0.068, 0.095], [0.068, 0.095], [0.068, -0.095], [-0.068, -0.095]],
            matId: MAT_TRIM,
            capEnds: true,
        });
    }
    const cradlePts = [];
    for (let i = 0; i <= 28; i++) {
        const ang = -Math.PI + (i / 28) * Math.PI;
        cradlePts.push([Math.cos(ang) * 2.68, 5.65 + Math.sin(ang) * 2.68, -9.9]);
    }
    addSweptProfile(mb, {
        points: cradlePts,
        section: [[-0.09, 0.11], [0.09, 0.11], [0.09, -0.11], [-0.09, -0.11]],
        matId: MAT_TRIM,
        planeNormal: [0, 0, 1],
        capEnds: true,
    });
    // 浑天仪核心悬浮雕面晶阳太阳球核
    addLathe(mb, {
        cx: 0, cy: 5.33, cz: -9.9,
        segs: 16,
        matId: MAT_CRYSTAL,
        profile: [
            [0.015, 0.00, true, MAT_METAL],
            [0.24, 0.12, false, MAT_CRYSTAL],
            [0.34, 0.32, false, MAT_CRYSTAL],
            [0.24, 0.52, false, MAT_CRYSTAL],
            [0.015, 0.64, true, MAT_METAL],
        ],
    });

    dynamicParts.push({
        id: 'gimbal-outer',
        pivot: [0, 5.65, -9.9],
        baseRot: [0.35, 0.25, 0],
        spinRate: [0.05, 0.14, 0.04],
        mesh: buildOrnateGimbalRing({ radius: 2.34, width: 0.11, thick: 0.18, segments: 64, matId: MAT_METAL }),
    });
    dynamicParts.push({
        id: 'gimbal-mid',
        pivot: [0, 5.65, -9.9],
        baseRot: [-0.45, 0.65, 0.3],
        spinRate: [-0.11, 0.08, -0.07],
        mesh: buildOrnateGimbalRing({ radius: 1.78, width: 0.09, thick: 0.15, segments: 56, matId: MAT_METAL }),
    });
    dynamicParts.push({
        id: 'gimbal-inner',
        pivot: [0, 5.65, -9.9],
        baseRot: [0.85, -0.35, 0.2],
        spinRate: [0.16, -0.13, 0.09],
        mesh: buildOrnateGimbalRing({ radius: 1.22, width: 0.075, thick: 0.12, segments: 48, matId: MAT_METAL }),
    });

    addLightShaftQuad(shaftBuilder, [-2.2, 9.6, -11.5], [2.2, 9.6, -11.5], [3.2, 0.02, -3.5], [-3.2, 0.02, -3.5]);
}

function buildCloisterScene(mb, shaftBuilder, waterBuilder, dynamicParts) {
    // 3. 安藤青石水院：开阔全水庭 + 日式真木构缘侧廊道 + 天然多面飞石步汀 + 曲木太鼓桥 + 偏心竹影圆悟月窗 + 床之间壁龛 + 铜吊灯笼
    addFullWaterPlane(waterBuilder, 5.5);
    // 两侧低矮日式木缘侧走廊 + 细密桧木缘侧铺板条纹与临水缘框木（零欧式栏杆！）
    addChamferedBox(mb, { cx: -7.8, cy: 0.12, cz: -4.2, sx: 6.4, sy: 0.24, sz: 28.0, bevel: 0.025, matId: MAT_TRIM, matBevelId: MAT_STONE });
    addChamferedBox(mb, { cx: 7.8, cy: 0.12, cz: -4.2, sx: 6.4, sy: 0.24, sz: 28.0, bevel: 0.025, matId: MAT_TRIM, matBevelId: MAT_STONE });
    for (const sgn of [-1, 1]) {
        addChamferedBox(mb, { cx: sgn * 4.66, cy: 0.25, cz: -4.2, sx: 0.22, sy: 0.05, sz: 24.0, bevel: 0.010, matId: MAT_STONE, matBevelId: MAT_TRIM });
        for (let zPlank = -13.2; zPlank <= 4.4; zPlank += 0.85) {
            addChamferedBox(mb, { cx: sgn * 5.75, cy: 0.245, cz: zPlank, sx: 1.95, sy: 0.028, sz: 0.045, bevel: 0.005, matId: MAT_STONE });
        }
    }
    // 水面错落天然多边青石步汀「飞石 / Tobi-ishi」（取代尖锐方砖！）+ 右偏枯山水主座石台
    for (const [sx, sz, rx, rz, ry, seed] of [
        [-0.85, 2.2, 0.86, 0.54, 0.18, 1.3],
        [0.75, 0.2, 0.96, 0.60, -0.22, 2.7],
        [-0.65, -2.0, 0.88, 0.52, 0.26, 4.1],
        [0.95, -4.4, 1.00, 0.62, -0.15, 5.6],
        [-0.35, -7.0, 0.90, 0.56, 0.12, 7.2],
        [0.85, -9.4, 1.02, 0.64, -0.20, 8.9],
    ]) {
        addZenSteppingStone(mb, { cx: sx, cz: sz, rx, rz, height: 0.13, ry, seed });
    }
    addChamferedBox(mb, { cx: 1.45, cy: 0.14, cz: -12.0, sx: 5.2, sy: 0.28, sz: 2.6, bevel: 0.03, matId: MAT_STONE, matBevelId: MAT_TRIM });

    const cloBays = [-12.6, -10.2, -7.8, -5.4, -3.0, -0.6, 1.8, 4.2];
    const kaeSec = [[-0.045, 0.055], [0.045, 0.055], [0.045, -0.055], [-0.045, -0.055]];
    for (const zBay of cloBays) {
        addSculptedColumn(mb, { x: -4.95, baseY: 0.1, z: zBay, radius: 0.34, height: 6.75, style: 'timber_stone' });
        addSculptedColumn(mb, { x: 4.95, baseY: 0.1, z: zBay, radius: 0.34, height: 6.75, style: 'timber_stone' });
        // 双层日式过梁与传统真曲面镂雕「蛙股 / Kaerumata」承重斗拱木饰
        addChamferedBox(mb, { cx: 0, cy: 7.22, cz: zBay, sx: 11.4, sy: 0.24, sz: 0.30, bevel: 0.025, matId: MAT_TRIM, matBevelId: MAT_STONE });
        addChamferedBox(mb, { cx: 0, cy: 7.82, cz: zBay, sx: 11.8, sy: 0.16, sz: 0.24, bevel: 0.020, matId: MAT_STONE, matBevelId: MAT_TRIM });
        for (const kx of [-2.4, 0.0, 2.4]) {
            const kaePts = [];
            for (let s = 0; s <= 10; s++) {
                const u = -1 + (s / 10) * 2;
                const bell = Math.cos(u * Math.PI * 0.5);
                kaePts.push([kx + u * 0.44, 7.34 + bell * bell * 0.40, zBay]);
            }
            addSweptProfile(mb, { points: kaePts, section: kaeSec, matId: MAT_TRIM, planeNormal: [0, 0, 1], capEnds: true });
            addLathe(mb, {
                cx: kx, cy: 7.35, cz: zBay,
                segs: 10, matId: MAT_STONE,
                profile: [[0.14, 0.0, true, MAT_STONE], [0.07, 0.14, false, MAT_TRIM], [0.11, 0.26, true, MAT_TRIM]],
            });
        }
    }
    // 后池真木构拱形「太鼓桥 / Taiko-bashi」（19 阶木板 + 双层镂空高栏 + 铜拟宝珠柱头，顶高 <= 1.12）
    addJapaneseTaikoBridge(mb, { z: -10.55, halfSpan: 4.38, width: 1.06, rise: 0.44 });

    // 挑深木檐 + 檐底高密度暴露垂木「椽 / Taruki」阵列（中央留出天顶露空天光！）
    addChamferedBox(mb, { cx: -5.65, cy: 6.84, cz: -4.2, sx: 2.0, sy: 0.38, sz: 19.6, bevel: 0.035, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: 5.65, cy: 6.84, cz: -4.2, sx: 2.0, sy: 0.38, sz: 19.6, bevel: 0.035, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: -5.95, cy: 7.56, cz: -4.2, sx: 2.8, sy: 0.14, sz: 19.8, bevel: 0.025, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: 5.95, cy: 7.56, cz: -4.2, sx: 2.8, sy: 0.14, sz: 19.8, bevel: 0.025, matId: MAT_STONE, matBevelId: MAT_TRIM });
    for (let zRaf = -13.0; zRaf <= 4.4; zRaf += 0.62) {
        for (const sgn of [-1, 1]) {
            addChamferedBox(mb, {
                cx: sgn * 5.60, cy: 7.36, cz: zRaf,
                sx: 2.65, sy: 0.095, sz: 0.085, bevel: 0.012, rz: sgn * 0.10, matId: MAT_TRIM, matBevelId: MAT_STONE,
            });
        }
    }

    // 京都禅院「真壁造 / Shinkabe」端墙：左偏竹影「圆悟」月窗 + 中右凹入「床之间 / Tokonoma」茶室壁龛 + 右侧细格障子 + 上方全宽栏间透格！
    addRoseApertureSurround(mb, { cx: -2.05, cy: 4.35, cz: -14.2, innerRadius: 1.92, halfW: 3.15, halfBot: 4.35, halfTop: 3.7, thickness: 0.72 });
    addCircularMoonAperture(mb, { cx: -2.05, cy: 4.35, cz: -14.12, radius: 1.92 });
    addChamferedBox(mb, { cx: 2.15, cy: 4.1, cz: -14.34, sx: 2.45, sy: 8.2, sz: 0.56, bevel: 0.04, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addRecessedWindowBay(mb, { cx: 4.15, cy: 4.2, cz: -14.18, width: 1.55, height: 6.4, depth: 0.56, cols: 3, rows: 7, headType: 'flat', frameMat: MAT_TRIM });
    addChamferedBox(mb, { cx: 6.1, cy: 4.1, cz: -14.25, sx: 2.5, sy: 8.2, sz: 0.72, bevel: 0.04, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: 4.15, cy: 0.50, cz: -14.2, sx: 1.8, sy: 1.0, sz: 0.72, bevel: 0.03, matId: MAT_STONE });
    addChamferedBox(mb, { cx: 4.15, cy: 7.80, cz: -14.2, sx: 1.8, sy: 0.9, sz: 0.72, bevel: 0.03, matId: MAT_STONE });

    // 端墙真壁造木构露柱、长押横枋 (Nageshi) 与全宽镂空栏间 (Ranma Frieze)
    for (const xPost of [-5.10, 0.96, 3.30, 5.02]) {
        addChamferedBox(mb, { cx: xPost, cy: 4.15, cz: -13.84, sx: 0.16, sy: 8.1, sz: 0.16, bevel: 0.018, matId: MAT_TRIM, matBevelId: MAT_STONE });
    }
    for (const yBeam of [0.96, 6.52, 7.66]) {
        addChamferedBox(mb, { cx: 0.0, cy: yBeam, cz: -13.82, sx: 10.6, sy: 0.14, sz: 0.16, bevel: 0.016, matId: MAT_TRIM, matBevelId: MAT_STONE });
    }
    for (let xRan = -4.85; xRan <= 4.85; xRan += 0.42) {
        addChamferedBox(mb, { cx: xRan, cy: 7.09, cz: -13.84, sx: 0.045, sy: 0.98, sz: 0.055, bevel: 0.006, matId: MAT_TRIM });
    }
    // 中右凹入「床之间 / Tokonoma」：原木床柱 + 床板地台 + 落挂横木 + 挂轴卷轴与花道瓷瓶！
    addChamferedBox(mb, { cx: 2.13, cy: 0.44, cz: -13.78, sx: 2.26, sy: 0.34, sz: 0.62, bevel: 0.025, matId: MAT_TRIM, matBevelId: MAT_STONE });
    addChamferedBox(mb, { cx: 2.13, cy: 5.56, cz: -13.78, sx: 2.26, sy: 0.18, sz: 0.34, bevel: 0.020, matId: MAT_TRIM, matBevelId: MAT_STONE });
    addLathe(mb, {
        cx: 1.06, cy: 0.60, cz: -13.68,
        segs: 14, matId: MAT_TRIM,
        profile: [[0.088, 0.0, true, MAT_TRIM], [0.082, 2.5, false, MAT_TRIM], [0.086, 4.92, true, MAT_TRIM]],
    });
    // 壁龛挂轴 (Kakemono Scroll: 上下木轴杆 + 织锦裱边 + 绢本画心)
    addChamferedBox(mb, { cx: 1.88, cy: 3.55, cz: -14.01, sx: 0.92, sy: 2.25, sz: 0.04, bevel: 0.008, matId: MAT_TRIM, matBevelId: MAT_STONE });
    addChamferedBox(mb, { cx: 1.88, cy: 3.60, cz: -13.98, sx: 0.68, sy: 1.65, sz: 0.03, bevel: 0.005, matId: MAT_STONE });
    for (const yRod of [2.42, 4.68]) {
        addLathe(mb, {
            cx: 1.88, cy: yRod, cz: -13.96,
            rz: Math.PI * 0.5, segs: 12, matId: MAT_METAL,
            profile: [[0.034, -0.54, true, MAT_METAL], [0.026, -0.48, false, MAT_TRIM], [0.026, 0.48, false, MAT_TRIM], [0.034, 0.54, true, MAT_METAL]],
        });
    }
    // 壁龛陶制花道瓶 (Ikebana Vessel + Curved Silhouette Branch)
    addLathe(mb, {
        cx: 2.66, cy: 0.61, cz: -13.78,
        segs: 18, matId: MAT_TRIM,
        profile: [
            [0.14, 0.00, true, MAT_STONE],
            [0.24, 0.24, false, MAT_TRIM],
            [0.19, 0.50, false, MAT_TRIM],
            [0.09, 0.68, false, MAT_TRIM],
            [0.12, 0.78, true, MAT_METAL],
        ],
    });
    addSweptProfile(mb, {
        points: [[2.66, 1.36, -13.78], [2.56, 1.82, -13.76], [2.32, 2.28, -13.75], [2.10, 2.52, -13.74]],
        section: [[-0.018, 0.018], [0.018, 0.018], [0.018, -0.018], [-0.018, -0.018]],
        matId: MAT_TRIM, capEnds: true,
    });

    for (const zWall of [-11.4, -9.0, -6.6, -4.2, -1.8, 0.6, 3.0]) {
        addEnclosureWallBay(mb, { cx: -7.15, cy: 4.1, cz: zWall, width: 2.45, height: 8.2, ry: Math.PI * 0.5 });
        addEnclosureWallBay(mb, { cx: 7.15, cy: 4.1, cz: zWall, width: 2.45, height: 8.2, ry: -Math.PI * 0.5 });
        if (zWall === -9.0 || zWall === -4.2) {
            addRecessedWindowBay(mb, { cx: -6.78, cy: 3.7, cz: zWall, width: 1.95, height: 5.6, depth: 0.48, ry: Math.PI * 0.5, cols: 3, rows: 6, headType: 'flat' });
            addRecessedWindowBay(mb, { cx: 6.78, cy: 3.7, cz: zWall, width: 1.95, height: 5.6, depth: 0.48, ry: -Math.PI * 0.5, cols: 3, rows: 6, headType: 'flat' });
        }
    }

    addZenStoneLanternToro(mb, -4.35, 0.14, -11.4);
    addZenStoneLanternToro(mb, 4.35, 0.14, -11.4);
    addZenStoneLanternToro(mb, -4.35, 0.14, -1.8);
    addZenStoneLanternToro(mb, 4.35, 0.14, -1.8);

    for (let i = -2; i <= 2; i++) {
        const zS = -9.5 + i * 2.3;
        addLightShaftQuad(shaftBuilder, [-2.8, 7.1, zS - 0.5], [2.8, 7.1, zS - 0.5], [2.8, 0.02, zS + 1.1], [-2.8, 0.02, zS + 1.1]);
    }

    // 悬于庭院纵向木檐桁架正下方的六角铜制京都吊灯笼 + 檐下细密日式栏间木格 (Ranma) 与枯山水蹲踞水钵 (Tsukubai)
    addChamferedBox(mb, { cx: -3.92, cy: 7.12, cz: -5.4, sx: 0.16, sy: 0.22, sz: 14.5, bevel: 0.02, matId: MAT_TRIM });
    addChamferedBox(mb, { cx: 3.92, cy: 7.12, cz: -5.4, sx: 0.16, sy: 0.22, sz: 14.5, bevel: 0.02, matId: MAT_TRIM });
    for (const sx of [-4.95, 4.95]) {
        addChamferedBox(mb, { cx: sx, cy: 6.32, cz: -4.2, sx: 0.12, sy: 0.10, sz: 17.0, bevel: 0.015, matId: MAT_TRIM });
        for (let zBar = -12.0; zBar <= 3.6; zBar += 0.60) {
            addChamferedBox(mb, { cx: sx, cy: 6.58, cz: zBar, sx: 0.052, sy: 0.44, sz: 0.052, bevel: 0.008, matId: MAT_TRIM });
        }
    }
    // 禅院水钵蹲踞 (Tsukubai) 与竹节添水 (Shishi-odoshi) 立于右偏青石座台
    addLathe(mb, {
        cx: 2.65, cy: 0.28, cz: -11.95,
        segs: 16,
        matId: MAT_STONE,
        profile: [
            [0.44, 0.00, true, MAT_STONE],
            [0.52, 0.24, false, MAT_STONE],
            [0.48, 0.56, true, MAT_TRIM],
            [0.34, 0.60, true, MAT_STONE],
            [0.30, 0.46, true, MAT_CRYSTAL],
        ],
    });
    addLathe(mb, {
        cx: 3.22, cy: 0.28, cz: -12.15,
        segs: 10,
        matId: MAT_TRIM,
        profile: [
            [0.055, 0.00, true, MAT_TRIM],
            [0.050, 0.88, true, MAT_TRIM],
        ],
    });
    addChamferedBox(mb, { cx: 2.94, cy: 1.04, cz: -12.05, sx: 0.62, sy: 0.075, sz: 0.075, bevel: 0.015, rz: 0.18, ry: 0.34, matId: MAT_TRIM });
    for (const sx of [-3.92, 3.92]) {
        addChamferedBox(mb, { cx: sx, cy: 6.45, cz: -9.0, sx: 0.032, sy: 1.32, sz: 0.032, bevel: 0.005, matId: MAT_METAL });
    }
    const shojiChime = buildZenShojiWindChimeMesh(0.26, 0.90, 0.42);
    dynamicParts.push({ id: 'cloister-chime-l', pivot: [-3.92, 5.05, -9.0], baseRot: [0, 0.15, 0], spinRate: [0, 0.06, 0], bobAmp: 0.08, mesh: shojiChime });
    dynamicParts.push({ id: 'cloister-chime-r', pivot: [3.92, 5.05, -9.0], baseRot: [0, -0.15, 0], spinRate: [0, -0.06, 0], bobAmp: 0.08, mesh: shojiChime });
}

function buildPavilionScene(mb, shaftBuilder, waterBuilder, dynamicParts) {
    // 4. 折光晶体棱阁：锯齿折叠人字斜梁 + 斜角玄武岩浮台 + 菱形折射坛窗 + 八面晶棱（零圆弧/零古典柱！）
    addFullWaterPlane(waterBuilder, 5.4);
    // 两侧倾斜折纸边缘石座 & 锐角挑出观景棱台（无标准矩框路沿）
    addChamferedBox(mb, { cx: -7.8, cy: -0.15, cz: -4.2, sx: 6.2, sy: 0.58, sz: 28.0, bevel: 0.04, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: 7.8, cy: -0.15, cz: -4.2, sx: 6.2, sy: 0.58, sz: 28.0, bevel: 0.04, matId: MAT_STONE, matBevelId: MAT_TRIM });
    // 后殿三阶八角折面晶体圣坛底座 (取代单薄平面旋转方板)
    addLathe(mb, {
        cx: 0, cy: 0.0, cz: -12.1,
        segs: 8, matId: MAT_STONE,
        profile: [
            [2.85, 0.00, true, MAT_STONE],
            [2.68, 0.22, true, MAT_TRIM],
            [2.10, 0.24, true, MAT_STONE],
            [1.96, 0.46, true, MAT_TRIM],
            [1.38, 0.48, true, MAT_STONE],
            [1.26, 0.68, true, MAT_METAL],
        ],
    });
    for (const [cx, cz, ry, sx, sz] of [
        [-3.45, 0.2, 0.36, 2.8, 3.2],
        [3.45, -1.8, -0.36, 2.8, 3.2],
        [-3.35, -6.2, -0.32, 2.6, 3.0],
        [3.35, -8.2, 0.32, 2.6, 3.0],
    ]) {
        addChamferedBox(mb, { cx, cy: 0.16, cz, sx, sy: 0.32, sz, bevel: 0.05, ry, matId: MAT_STONE, matBevelId: MAT_TRIM });
        addChamferedBox(mb, { cx, cy: 0.34, cz, sx: sx * 0.82, sy: 0.06, sz: sz * 0.82, bevel: 0.015, ry, matId: MAT_TRIM });
    }

    const tiers = [-12.2, -8.6, -5.0, -1.4, 2.2];
    const diagSec = [[-0.068, 0.085], [0.068, 0.085], [0.068, -0.085], [-0.068, -0.085]];
    for (let i = 0; i < tiers.length; i++) {
        const zPos = tiers[i];
        const spread = 4.95;
        // 多阶六角折纸玄武岩立柱（阶梯柱座 + 束腰棱柱身 + 3 道几何束环 + 折面展翼柱头）
        for (const sgn of [-1, 1]) {
            addLathe(mb, {
                cx: sgn * spread, cy: 0.0, cz: zPos,
                segs: 6, matId: MAT_STONE,
                profile: [
                    [0.92, 0.00, true, MAT_STONE],
                    [0.82, 0.48, true, MAT_TRIM],
                    [0.64, 1.02, true, MAT_TRIM],
                    [0.38, 1.24, true, MAT_STONE],
                    [0.34, 2.60, false, MAT_STONE],
                    [0.44, 2.74, true, MAT_TRIM],
                    [0.33, 2.88, false, MAT_STONE],
                    [0.32, 4.42, false, MAT_STONE],
                    [0.44, 4.56, true, MAT_TRIM],
                    [0.33, 4.70, false, MAT_STONE],
                    [0.38, 5.75, false, MAT_TRIM],
                    [0.62, 6.24, true, MAT_TRIM],
                ],
            });
        }
        addFacetedChevronTruss(mb, { span: spread * 2, baseY: 1.05, springY: 6.2, apexY: 10.65, z: zPos, ribWidth: 0.32, ribDepth: 0.42 });

        if (i < tiers.length - 1) {
            const zNext = tiers[i + 1];
            const zMid = (zPos + zNext) * 0.5;
            const dBay = Math.abs(zNext - zPos);
            // 人字坡面透明棱晶天棚 + 交叉斜格折纸网格肋 (Diagrid Glass Roof Lattice)
            for (const sgn of [-1, 1]) {
                const p0 = [0, 10.55, zPos];
                const p1 = [sgn * 4.45, 6.25, zPos];
                const p2 = [sgn * 4.45, 6.25, zNext];
                const p3 = [0, 10.55, zNext];
                if (sgn > 0) {
                    mb.addFlatQuad(p0, p1, p2, p3, 0, 0, 1, 1, MAT_GLASS);
                    mb.addFlatQuad([p0[0], p0[1] + 0.06, p0[2]], [p3[0], p3[1] + 0.06, p3[2]], [p2[0], p2[1] + 0.06, p2[2]], [p1[0], p1[1] + 0.06, p1[2]], 0, 0, 1, 1, MAT_GLASS);
                } else {
                    mb.addFlatQuad(p1, p0, p3, p2, 0, 0, 1, 1, MAT_GLASS);
                    mb.addFlatQuad([p1[0], p1[1] + 0.06, p1[2]], [p2[0], p2[1] + 0.06, p2[2]], [p3[0], p3[1] + 0.06, p3[2]], [p0[0], p0[1] + 0.06, p0[2]], 0, 0, 1, 1, MAT_GLASS);
                }
                // 两道斜向 X 交叉折纸玻璃屋盖肋与中腰横檩
                const mSlope = [sgn * 2.225, 8.40, zMid];
                for (const pair of [[p0, mSlope], [mSlope, p2], [p1, mSlope], [mSlope, p3]]) {
                    addSweptProfile(mb, { points: pair, section: diagSec, matId: MAT_TRIM, capEnds: true });
                }
                for (const frac of [0.33, 0.67]) {
                    const rx = sgn * 4.45 * frac;
                    const ry = 10.55 + (6.25 - 10.55) * frac;
                    addSweptProfile(mb, { points: [[rx, ry, zPos], [rx, ry, zNext]], section: diagSec, matId: MAT_TRIM, capEnds: true });
                }
            }
            const yawTilt = (i % 2 === 0 ? 0.22 : -0.22);
            addChamferedBox(mb, { cx: -5.35, cy: 0.55, cz: zMid, sx: 0.85, sy: 1.1, sz: dBay * 0.72, bevel: 0.04, ry: yawTilt, matId: MAT_STONE, matBevelId: MAT_TRIM });
            addChamferedBox(mb, { cx: 5.35, cy: 0.55, cz: zMid, sx: 0.85, sy: 1.1, sz: dBay * 0.72, bevel: 0.04, ry: -yawTilt, matId: MAT_STONE, matBevelId: MAT_TRIM });
            // 锯齿状折纸建筑遮阳立翼片 (Faceted Origami Fins framing side windows)
            for (const fOff of [-0.95, 0.95]) {
                addChamferedBox(mb, { cx: -4.95, cy: 3.9, cz: zMid + fOff, sx: 0.34, sy: 5.5, sz: 0.14, bevel: 0.025, ry: yawTilt * 1.4, matId: MAT_TRIM, matBevelId: MAT_STONE });
                addChamferedBox(mb, { cx: 4.95, cy: 3.9, cz: zMid + fOff, sx: 0.34, sy: 5.5, sz: 0.14, bevel: 0.025, ry: -yawTilt * 1.4, matId: MAT_TRIM, matBevelId: MAT_STONE });
            }
            addRecessedWindowBay(mb, { cx: -5.25, cy: 3.9, cz: zMid, width: 2.35, height: 5.6, depth: 0.42, ry: Math.PI * 0.5 + yawTilt, cols: 2, rows: 5, headType: 'flat', frameMat: MAT_TRIM });
            addRecessedWindowBay(mb, { cx: 5.25, cy: 3.9, cz: zMid, width: 2.35, height: 5.6, depth: 0.42, ry: -Math.PI * 0.5 - yawTilt, cols: 2, rows: 5, headType: 'flat', frameMat: MAT_TRIM });
        }
        addEnclosureWallBay(mb, { cx: -7.55, cy: 4.2, cz: zPos, width: 3.55, height: 8.4, ry: Math.PI * 0.5 });
        addEnclosureWallBay(mb, { cx: 7.55, cy: 4.2, cz: zPos, width: 3.55, height: 8.4, ry: -Math.PI * 0.5 });
    }
    addChamferedBox(mb, { cx: 0, cy: 10.68, cz: -5.0, sx: 0.28, sy: 0.28, sz: 15.2, bevel: 0.04, rz: 0.785, matId: MAT_TRIM, matBevelId: MAT_METAL });

    // 后殿巨型 45° 菱形折射晶体曼陀罗主窗 + 两侧倾斜三角光隙墙面
    addChamferedBox(mb, { cx: -5.6, cy: 4.8, cz: -14.45, sx: 3.6, sy: 9.6, sz: 0.85, bevel: 0.05, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: 5.6, cy: 4.8, cz: -14.45, sx: 3.6, sy: 9.6, sz: 0.85, bevel: 0.05, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: 0, cy: 0.65, cz: -14.3, sx: 8.2, sy: 1.3, sz: 0.85, bevel: 0.04, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: 0, cy: 9.85, cz: -14.35, sx: 9.2, sy: 1.7, sz: 0.85, bevel: 0.04, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addDiamondPrismWindow(mb, { cx: 0, cy: 5.25, cz: -14.08, rx: 3.2, ry: 3.95, thickness: 0.55 });
    addDiamondPrismWindow(mb, { cx: -4.45, cy: 4.65, cz: -13.92, rx: 1.15, ry: 2.35, thickness: 0.42 });
    addDiamondPrismWindow(mb, { cx: 4.45, cy: 4.65, cz: -13.92, rx: 1.15, ry: 2.35, thickness: 0.42 });
    // 棱阁祭坛与侧翼多棱簇生玄武岩晶簇尖塔群 (Faceted Basalt & Quartz Geode Crystal Clusters)
    addCrystalClusterSpire(mb, { x: -3.85, y: 0.20, z: -12.15, scale: 1.02 });
    addCrystalClusterSpire(mb, { x: 3.85, y: 0.20, z: -12.15, scale: 1.02 });
    addCrystalClusterSpire(mb, { x: -4.05, y: 0.20, z: -6.8, scale: 0.72 });
    addCrystalClusterSpire(mb, { x: 4.05, y: 0.20, z: -6.8, scale: 0.72 });

    // 折光天棚斜梁纵向钢檩 + 垂直张拉吊杆悬垂八面晶棱（无教堂悬臂支架）
    addChamferedBox(mb, { cx: -3.76, cy: 7.12, cz: -5.0, sx: 0.16, sy: 0.22, sz: 15.2, bevel: 0.02, matId: MAT_METAL });
    addChamferedBox(mb, { cx: 3.76, cy: 7.12, cz: -5.0, sx: 0.16, sy: 0.22, sz: 15.2, bevel: 0.02, matId: MAT_METAL });
    for (const [sx, pyDrop, pz] of [[-3.76, 6.42, -6.8], [3.76, 6.42, -6.8], [-3.76, 6.32, -10.4], [3.76, 6.32, -10.4]]) {
        addChamferedBox(mb, { cx: sx, cy: pyDrop, cz: pz, sx: 0.032, sy: 1.48, sz: 0.032, bevel: 0.005, matId: MAT_METAL });
    }
    const shardMesh = buildFacetedCrystalPrismMesh(0.35, 1.02, 0.44);
    dynamicParts.push({ id: 'pavilion-shard-l1', pivot: [-3.76, 4.82, -6.8], baseRot: [0, 0.35, 0], spinRate: [0, 0.24, 0], bobAmp: 0.09, mesh: shardMesh });
    dynamicParts.push({ id: 'pavilion-shard-r1', pivot: [3.76, 4.82, -6.8], baseRot: [0, -0.35, 0], spinRate: [0, -0.24, 0], bobAmp: 0.09, mesh: shardMesh });
    dynamicParts.push({ id: 'pavilion-shard-l2', pivot: [-3.76, 4.62, -10.4], baseRot: [0, -0.2, 0], spinRate: [0, -0.18, 0], bobAmp: 0.09, mesh: shardMesh });
    dynamicParts.push({ id: 'pavilion-shard-r2', pivot: [3.76, 4.62, -10.4], baseRot: [0, 0.2, 0], spinRate: [0, 0.18, 0], bobAmp: 0.09, mesh: shardMesh });

    addLightShaftQuad(shaftBuilder, [-2.4, 8.2, -13.6], [0.2, 8.2, -13.6], [2.4, 0.02, -3.5], [-1.0, 0.02, -3.5]);
    addLightShaftQuad(shaftBuilder, [-0.2, 8.2, -13.6], [2.4, 8.2, -13.6], [1.0, 0.02, -3.5], [-2.4, 0.02, -3.5]);
}

function buildRotundaScene(mb, shaftBuilder, waterBuilder, dynamicParts) {
    // 5. 星穹万神坛：真正半圆形弧状科林斯柱鼓壁 + 穹顶放射藻井肋 + 顶部开放日轮天窗 + 四座青铜圣火鼎
    addFullWaterPlane(waterBuilder, 6.2);
    // 环形同心台阶大理石围台围绕 (0, -8.8) 中心大镜池（彻底告别两条直线方坎！）
    addChamferedBox(mb, { cx: -7.8, cy: -0.24, cz: -4.2, sx: 6.0, sy: 0.68, sz: 28.0, bevel: 0.05, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: 7.8, cy: -0.24, cz: -4.2, sx: 6.0, sy: 0.68, sz: 28.0, bevel: 0.05, matId: MAT_STONE, matBevelId: MAT_TRIM });
    for (const [rIn, rOut, h] of [[4.2, 5.2, 0.26], [5.1, 6.8, 0.52]]) {
        const arcPts = [];
        for (let k = 0; k <= 26; k++) {
            const a = -Math.PI * 0.78 + (k / 26) * Math.PI * 1.56;
            const rm = (rIn + rOut) * 0.5;
            arcPts.push([Math.sin(a) * rm, h * 0.5, -8.8 - Math.cos(a) * rm]);
        }
        const halfW = (rOut - rIn) * 0.5;
        addSweptProfile(mb, {
            points: arcPts,
            section: [[-halfW, h * 0.5], [halfW, h * 0.5], [halfW, -h * 0.5], [-halfW, -h * 0.5]],
            matId: MAT_STONE,
            planeNormal: [0, 1, 0],
            capEnds: true,
        });
    }

    // 前殿两道古典连拱门廊 + 两翼前厅完整古典三段式檐部与齿饰（无缝衔接半圆万神鼓壁，消除边角裸露穹边）
    for (const zR of [2.6, -2.2]) {
        addSculptedColumn(mb, { x: -5.45, baseY: 0.1, z: zR, radius: 0.42, height: 6.8, flutes: 20, style: 'classical' });
        addSculptedColumn(mb, { x: 5.45, baseY: 0.1, z: zR, radius: 0.42, height: 6.8, flutes: 20, style: 'classical' });
        addMultiOrderArch(mb, { span: 10.9, springY: 6.85, apexY: 11.0, z: zR, ribWidth: 0.44, ribDepth: 0.52, pointed: false, withSpandrel: true, withPendant: false });
    }
    for (const sgn of [-1, 1]) {
        // 阶梯状前厅古典檐部（底饰过梁 -> 檐壁带 -> 齿饰阵列 -> 外挑冠檐）
        addChamferedBox(mb, { cx: sgn * 5.75, cy: 6.94, cz: -1.4, sx: 1.28, sy: 0.36, sz: 10.4, bevel: 0.032, matId: MAT_TRIM, matBevelId: MAT_STONE });
        addChamferedBox(mb, { cx: sgn * 5.88, cy: 7.46, cz: -1.4, sx: 1.50, sy: 0.62, sz: 10.4, bevel: 0.036, matId: MAT_STONE, matBevelId: MAT_TRIM });
        addChamferedBox(mb, { cx: sgn * 5.64, cy: 7.90, cz: -1.4, sx: 1.72, sy: 0.28, sz: 10.6, bevel: 0.038, matId: MAT_TRIM, matBevelId: MAT_STONE });
        for (let zDent = -6.0; zDent <= 3.2; zDent += 0.42) {
            addChamferedBox(mb, { cx: sgn * 4.98, cy: 7.68, cz: zDent, sx: 0.22, sy: 0.16, sz: 0.14, bevel: 0.014, matId: MAT_TRIM });
        }
        addChamferedBox(mb, { cx: sgn * 6.85, cy: 4.10, cz: -1.4, sx: 0.95, sy: 7.4, sz: 10.2, bevel: 0.04, matId: MAT_STONE, matBevelId: MAT_TRIM });
    }

    // 11 柱真半圆形潘神鼓座墙体 + 放射汇聚至天顶穹眼的古典石拱肋！
    const drumR = 6.75;
    const domeCenterZ = -8.6;
    const oculusR = 2.95;
    const drumCount = 10;
    const ribSec = [[-0.18, 0.22], [0.18, 0.22], [0.22, -0.22], [-0.22, -0.22]];
    for (let i = 0; i <= drumCount; i++) {
        const theta = -Math.PI * 0.42 + (i / drumCount) * Math.PI * 0.84;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const px = sinT * drumR;
        const pz = domeCenterZ - cosT * drumR;
        addSculptedColumn(mb, { x: px, baseY: 0.35, z: pz, radius: 0.34, height: 6.45, flutes: 20, style: 'classical' });

        // 放射穹顶藻井肋从柱头弯拱向天顶穹眼环
        const archPts = [];
        for (let s = 0; s <= 10; s++) {
            const tt = s / 10;
            const rCur = drumR + (oculusR - drumR) * tt;
            const yCur = 6.85 + Math.sin(tt * Math.PI * 0.5) * 3.45;
            archPts.push([sinT * rCur, yCur, domeCenterZ - cosT * rCur]);
        }
        addSweptProfile(mb, { points: archPts, section: ribSec, matId: MAT_TRIM, capEnds: true });

        if (i < drumCount) {
            const thetaMid = -Math.PI * 0.42 + ((i + 0.5) / drumCount) * Math.PI * 0.84;
            const wx = Math.sin(thetaMid) * (drumR + 0.45);
            const wz = domeCenterZ - Math.cos(thetaMid) * (drumR + 0.45);
            addChamferedBox(mb, { cx: wx, cy: 1.5, cz: wz, sx: 2.35, sy: 2.8, sz: 0.65, bevel: 0.04, ry: -thetaMid, matId: MAT_STONE, matBevelId: MAT_TRIM });
            addRecessedWindowBay(mb, {
                cx: Math.sin(thetaMid) * (drumR + 0.32),
                cy: 4.85,
                cz: domeCenterZ - Math.cos(thetaMid) * (drumR + 0.32),
                width: 1.65,
                height: 3.4,
                depth: 0.45,
                ry: -thetaMid,
                cols: 2,
                rows: 4,
                headType: 'arched',
            });
            addChamferedBox(mb, { cx: wx, cy: 7.4, cz: wz, sx: 2.45, sy: 1.4, sz: 0.72, bevel: 0.04, ry: -thetaMid, matId: MAT_TRIM, matBevelId: MAT_STONE });
        }
    }

    // 万神殿四层同心深嵌雕石藻井横环 + 连续石穹壳罩（仅保留天顶日轮穹眼通天！）+ 44 枚古罗马檐口齿饰块
    addCarvedDentilCorniceArc(mb, { cx: 0, cz: domeCenterZ, y: 6.56, radius: drumR - 0.14, startAng: -Math.PI * 0.44, endAng: Math.PI * 0.44, count: 44 });
    for (let ringIdx = 0; ringIdx < 4; ringIdx++) {
        const t0 = ringIdx * 0.25;
        const t1 = (ringIdx + 1) * 0.25;
        const r0 = drumR + (oculusR - drumR) * t0;
        const r1 = drumR + (oculusR - drumR) * t1;
        const y0 = 6.96 + Math.sin(t0 * Math.PI * 0.5) * 3.45;
        const y1 = 6.96 + Math.sin(t1 * Math.PI * 0.5) * 3.45;
        for (let i = 0; i < drumCount; i++) {
            const a0 = -Math.PI * 0.42 + (i / drumCount) * Math.PI * 0.84;
            const a1 = -Math.PI * 0.42 + ((i + 1) / drumCount) * Math.PI * 0.84;
            const p00 = [Math.sin(a0) * r0, y0, domeCenterZ - Math.cos(a0) * r0];
            const p10 = [Math.sin(a1) * r0, y0, domeCenterZ - Math.cos(a1) * r0];
            const p11 = [Math.sin(a1) * r1, y1, domeCenterZ - Math.cos(a1) * r1];
            const p01 = [Math.sin(a0) * r1, y1, domeCenterZ - Math.cos(a0) * r1];
            mb.addFlatQuad(p00, p10, p11, p01, i / drumCount, t0, (i + 1) / drumCount, t1, MAT_STONE);
            mb.addFlatQuad([p00[0], p00[1] + 0.16, p00[2]], [p01[0], p01[1] + 0.16, p01[2]], [p11[0], p11[1] + 0.16, p11[2]], [p10[0], p10[1] + 0.16, p10[2]], i / drumCount, t0, (i + 1) / drumCount, t1, MAT_STONE);
        }
    }
    for (const [tt, thickW, thickH] of [[0.22, 0.21, 0.24], [0.46, 0.19, 0.22], [0.68, 0.17, 0.20], [0.86, 0.15, 0.18]]) {
        const rCur = drumR + (oculusR - drumR) * tt;
        const yCur = 6.85 + Math.sin(tt * Math.PI * 0.5) * 3.45;
        const cofPts = [];
        for (let k = 0; k <= 32; k++) {
            const theta = -Math.PI * 0.42 + (k / 32) * Math.PI * 0.84;
            cofPts.push([Math.sin(theta) * rCur, yCur, domeCenterZ - Math.cos(theta) * rCur]);
        }
        addSweptProfile(mb, {
            points: cofPts,
            section: [
                [-thickW, thickH],
                [thickW, thickH],
                [thickW * 0.72, -thickH],
                [-thickW * 0.72, -thickH],
            ],
            matId: MAT_TRIM,
            planeNormal: [0, 1, 0],
            capEnds: true,
        });
        // 每层真双阶内退藻井格框 + 中央鎏金雕石花结 (Stepped Recessed Pantheon Coffers + 30 Carved Rosettes)
        if (tt < 0.78) {
            const tCenter = tt + 0.11;
            const rMid = drumR + (oculusR - drumR) * tCenter;
            const yMid = 6.85 + Math.sin(tCenter * Math.PI * 0.5) * 3.45;
            const stepRad = (drumR - oculusR) * 0.075;
            for (let i = 0; i < drumCount; i++) {
                const thetaMid = -Math.PI * 0.42 + ((i + 0.5) / drumCount) * Math.PI * 0.84;
                const dTheta = (0.84 * Math.PI / drumCount) * 0.34;
                const bx = Math.sin(thetaMid) * rMid;
                const bz = domeCenterZ - Math.cos(thetaMid) * rMid;
                // 内嵌一阶阶梯石框 (Inner Stepped Coffer Frame)
                const c0 = [Math.sin(thetaMid - dTheta) * (rMid + stepRad), yMid - 0.14, domeCenterZ - Math.cos(thetaMid - dTheta) * (rMid + stepRad)];
                const c1 = [Math.sin(thetaMid + dTheta) * (rMid + stepRad), yMid - 0.14, domeCenterZ - Math.cos(thetaMid + dTheta) * (rMid + stepRad)];
                const c2 = [Math.sin(thetaMid + dTheta) * (rMid - stepRad), yMid + 0.12, domeCenterZ - Math.cos(thetaMid + dTheta) * (rMid - stepRad)];
                const c3 = [Math.sin(thetaMid - dTheta) * (rMid - stepRad), yMid + 0.12, domeCenterZ - Math.cos(thetaMid - dTheta) * (rMid - stepRad)];
                addSweptProfile(mb, {
                    points: [c0, c1, c2, c3],
                    section: [[-0.075, 0.085], [0.075, 0.085], [0.065, -0.085], [-0.065, -0.085]],
                    closedPath: true,
                    matId: MAT_TRIM,
                });
                addLathe(mb, {
                    cx: bx, cy: yMid - 0.06, cz: bz,
                    segs: 16,
                    matId: MAT_TRIM,
                    profile: [
                        [0.02, -0.10, true, MAT_METAL],
                        [0.14, 0.00, false, MAT_TRIM],
                        [0.24, 0.10, true, MAT_STONE],
                    ],
                });
            }
        }
    }

    // 万神殿天顶圆形开放穹眼外环 (Centered at (0, 10.3, -8.6))
    const oculusRingPts = [];
    for (let i = 0; i < 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        oculusRingPts.push([Math.cos(a) * oculusR, 10.3, domeCenterZ + Math.sin(a) * oculusR]);
    }
    addSweptProfile(mb, {
        points: oculusRingPts,
        section: [[-0.26, 0.26], [0.26, 0.26], [0.30, -0.26], [-0.30, -0.26]],
        closedPath: true,
        matId: MAT_TRIM,
        planeNormal: [0, 1, 0],
    });
    // 环形挑檐线脚圈 (y = 6.85 连续包裹半圆鼓墙顶部)
    const cornicePts = [];
    for (let i = 0; i <= 32; i++) {
        const theta = -Math.PI * 0.45 + (i / 32) * Math.PI * 0.90;
        cornicePts.push([Math.sin(theta) * (drumR + 0.15), 6.85, domeCenterZ - Math.cos(theta) * (drumR + 0.15)]);
    }
    addSweptProfile(mb, {
        points: cornicePts,
        section: [[-0.45, 0.24], [0.45, 0.24], [0.45, -0.24], [-0.45, -0.24]],
        matId: MAT_TRIM,
        planeNormal: [0, 1, 0],
        capEnds: true,
    });

    // 4 座三足青铜圣火鼎立于弧墙阶前
    addPantheonTripodBrazier(mb, { x: -4.25, baseY: 0.26, z: -4.6 });
    addPantheonTripodBrazier(mb, { x: 4.25, baseY: 0.26, z: -4.6 });
    addPantheonTripodBrazier(mb, { x: -4.75, baseY: 0.26, z: -10.8 });
    addPantheonTripodBrazier(mb, { x: 4.75, baseY: 0.26, z: -10.8 });

    // 高悬天顶日轮穹眼旋转青铜环 + 双侧精密纬度黄铜悬环（彻底取代欧式灯笼！）
    dynamicParts.push({
        id: 'rotunda-oculus-crown',
        pivot: [0, 8.45, -8.6],
        baseRot: [1.34, 0.0, 0.0],
        spinRate: [0, 0, 0.14],
        mesh: buildOrnateGimbalRing({ radius: 1.98, width: 0.12, thick: 0.20, segments: 64, matId: MAT_METAL }),
    });
    const ringSide = buildOrnateGimbalRing({ radius: 0.68, width: 0.055, thick: 0.09, segments: 56, matId: MAT_METAL });
    dynamicParts.push({ id: 'rotunda-pendulum-l', pivot: [-4.15, 5.45, -8.6], baseRot: [0.35, 0.45, 0], spinRate: [0, 0.22, 0.06], bobAmp: 0.07, mesh: ringSide });
    dynamicParts.push({ id: 'rotunda-pendulum-r', pivot: [4.15, 5.45, -8.6], baseRot: [-0.35, -0.45, 0], spinRate: [0, -0.22, -0.06], bobAmp: 0.07, mesh: ringSide });

    addLightShaftQuad(shaftBuilder, [-2.0, 10.1, -9.8], [2.0, 10.1, -9.8], [2.8, 0.02, -5.2], [-2.8, 0.02, -5.2]);
}

function buildArcadeScene(mb, shaftBuilder, waterBuilder, dynamicParts) {
    // 6. 威尼斯水上拱廊：最阔泻湖水道 + 反曲摩尔尖瓣双联列柱 + 完整水滨镂空花瓶大理石栏杆 + 雕石运河拱桥 + 铸铁六角圣马可水岸路灯！
    addSideTerraceDecks(mb, 5.35, 0.18, true);
    addFullWaterPlane(waterBuilder, 5.55);

    const bays = [-12.6, -9.4, -6.2, -3.0, 0.2, 3.4];
    for (let idx = 0; idx < bays.length; idx++) {
        const zPos = bays[idx];
        // 双联柱共用伊斯特拉雕石水墩台座 + 纤细威尼斯双联列柱
        for (const sgn of [-1, 1]) {
            addChamferedBox(mb, { cx: sgn * 4.95, cy: 0.14, cz: zPos, sx: 0.78, sy: 0.28, sz: 0.96, bevel: 0.032, matId: MAT_STONE, matBevelId: MAT_TRIM });
            addSculptedColumn(mb, { x: sgn * 4.95, baseY: 0.24, z: zPos - 0.19, radius: 0.20, height: 5.76, flutes: 14, style: 'classical' });
            addSculptedColumn(mb, { x: sgn * 4.95, baseY: 0.24, z: zPos + 0.19, radius: 0.20, height: 5.76, flutes: 14, style: 'classical' });
        }
        addVenetianOgeeArchBay(mb, { span: 9.9, springY: 6.0, apexY: 9.85, z: zPos, ribWidth: 0.34, ribDepth: 0.42 });
        if (idx < bays.length - 1) {
            addGroinVaultBay(mb, {
                spanX: 9.9, zCenter: (zPos + bays[idx + 1]) * 0.5,
                bayDepth: Math.abs(bays[idx + 1] - zPos), springY: 6.1, apexY: 9.85, withWebbing: false,
            });
        }
    }
    addChamferedBox(mb, { cx: -4.95, cy: 6.05, cz: -4.6, sx: 0.48, sy: 0.34, sz: 17.2, bevel: 0.035, matId: MAT_TRIM, matBevelId: MAT_STONE });
    addChamferedBox(mb, { cx: 4.95, cy: 6.05, cz: -4.6, sx: 0.48, sy: 0.34, sz: 17.2, bevel: 0.035, matId: MAT_TRIM, matBevelId: MAT_STONE });
    // 威尼斯总督宫风格上层镂空四叶连拱眉廊 (Doge's Palace Venetian Pierced Quatrefoil Loggia) + 净露无遮挡水滨大理石花瓶栏杆
    addVenetianQuatrefoilLoggia(mb, { x: -4.95, y: 6.56, z0: -12.4, z1: 3.2, count: 16 });
    addVenetianQuatrefoilLoggia(mb, { x: 4.95, y: 6.56, z0: -12.4, z1: 3.2, count: 16 });
    addTurnedBalustrade(mb, { x0: -5.35, z0: -12.2, x1: -5.35, z1: 3.0, y: 0.18, height: 0.80, spacing: 0.48, newelInterval: 3.2 });
    addTurnedBalustrade(mb, { x0: 5.35, z0: -12.2, x1: 5.35, z1: 3.0, y: 0.18, height: 0.80, spacing: 0.48, newelInterval: 3.2 });

    // 外廊宽阔开敞水滨：已彻底移除吞没花瓶栏杆的实心矮墙块，改为外墙实体壁柱承托威尼斯拱窗！
    for (const zWin of [-11.0, -7.8, -4.6, -1.4, 1.8]) {
        addEnclosureWallBay(mb, { cx: -7.55, cy: 4.15, cz: zWin, width: 3.2, height: 8.3, ry: Math.PI * 0.5 });
        addEnclosureWallBay(mb, { cx: 7.55, cy: 4.15, cz: zWin, width: 3.2, height: 8.3, ry: -Math.PI * 0.5 });
        addRecessedWindowBay(mb, { cx: -7.12, cy: 4.25, cz: zWin, width: 2.35, height: 5.5, depth: 0.44, ry: Math.PI * 0.5, cols: 3, rows: 5, headType: 'arched', frameMat: MAT_TRIM });
        addRecessedWindowBay(mb, { cx: 7.12, cy: 4.25, cz: zWin, width: 2.35, height: 5.5, depth: 0.44, ry: -Math.PI * 0.5, cols: 3, rows: 5, headType: 'arched', frameMat: MAT_TRIM });
    }

    // 远端跨越水道的里亚托风格雕石运河拱桥（15 枚放射拱石楔块 + 拱心石 + 阶梯踏步 + 双侧花瓶石栏，apexY <= 1.15 < 1.2！）
    addVenetianCanalBridge(mb, { z: -12.3, halfSpan: 4.75, width: 1.32, rise: 0.48 });

    // 后殿威尼斯总督宫凯旋水门立面（彻底删除旧版半空悬浮窗盒！下方净空直通月夜泻湖，上方贯通石檐与 13 枚威尼斯云纹雉堞花冠！）
    addChamferedBox(mb, { cx: -4.45, cy: 4.85, cz: -14.2, sx: 2.5, sy: 9.7, sz: 0.88, bevel: 0.05, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: 4.45, cy: 4.85, cz: -14.2, sx: 2.5, sy: 9.7, sz: 0.88, bevel: 0.05, matId: MAT_STONE, matBevelId: MAT_TRIM });
    // 两侧凯旋门石墩各嵌一扇收框威尼斯窄尖拱亮窗
    addRecessedWindowBay(mb, { cx: -4.45, cy: 5.05, cz: -13.98, width: 1.35, height: 4.2, depth: 0.42, cols: 2, rows: 4, headType: 'pointed', frameMat: MAT_TRIM });
    addRecessedWindowBay(mb, { cx: 4.45, cy: 5.05, cz: -13.98, width: 1.35, height: 4.2, depth: 0.42, cols: 2, rows: 4, headType: 'pointed', frameMat: MAT_TRIM });
    addSculptedColumn(mb, { x: -2.55, baseY: 0.1, z: -14.1, radius: 0.30, height: 6.0, flutes: 16, style: 'classical' });
    addSculptedColumn(mb, { x: 2.55, baseY: 0.1, z: -14.1, radius: 0.30, height: 6.0, flutes: 16, style: 'classical' });
    addVenetianOgeeArchBay(mb, { span: 5.1, springY: 6.0, apexY: 9.6, z: -14.1, ribWidth: 0.36, ribDepth: 0.44 });
    // 水门顶部威尼斯雕石檐口 + 13 枚大理石尖冠女墙雉堞 (Palazzo Ducale Merli Battlements)
    addChamferedBox(mb, { cx: 0, cy: 9.96, cz: -14.12, sx: 11.4, sy: 0.34, sz: 0.94, bevel: 0.04, matId: MAT_TRIM, matBevelId: MAT_STONE });
    for (let m = -6; m <= 6; m++) {
        const mx = m * 0.86;
        const isCenter = m === 0;
        addLathe(mb, {
            cx: mx, cy: 10.12, cz: -14.08,
            segs: 8, matId: MAT_TRIM,
            profile: [
                [isCenter ? 0.24 : 0.16, 0.00, true, MAT_TRIM],
                [isCenter ? 0.18 : 0.12, 0.26, false, MAT_STONE],
                [isCenter ? 0.22 : 0.14, 0.42, true, MAT_TRIM],
                [0.018, isCenter ? 0.78 : 0.58, true, MAT_METAL],
            ],
        });
    }

    // 四座圣马可广场风格凹槽铸铁石墩水岸路灯（取代光杆木桩！顶部坐落精致锻铁六角宫廷路灯）
    const hexLanternMesh = buildVenetianHexLanternMesh(0.28, 0.90);
    for (const [lid, lx, lz, dir] of [
        ['arcade-lantern-1', -4.05, -11.0, 1],
        ['arcade-lantern-2', 4.05, -11.0, -1],
        ['arcade-lantern-3', -4.05, -4.6, -1],
        ['arcade-lantern-4', 4.05, -4.6, 1],
    ]) {
        addVenetianLampPost(mb, { x: lx, y: 0.0, z: lz });
        dynamicParts.push({
            id: lid,
            pivot: [lx, 3.04, lz],
            baseRot: [0, 0.25 * dir, 0],
            spinRate: [0, 0.14 * dir, 0],
            bobAmp: 0,
            mesh: hexLanternMesh,
        });
    }

    addLightShaftQuad(shaftBuilder, [-2.0, 8.2, -13.4], [2.0, 8.2, -13.4], [2.8, 0.02, -3.5], [-2.8, 0.02, -3.5]);
}

function buildScriptoriumScene(mb, shaftBuilder, waterBuilder, dynamicParts) {
    // 7. 秘阁藏经馆：干石读经主道 + 古典木石筒形藻井格子穹顶 + 后殿二层挑台连廊 + 帕拉第奥大型弧窗 + 读经台双烛台 + 悬垂天体仪
    addSideTerraceDecks(mb, 4.35, 0.22, true);
    addFullWaterPlane(waterBuilder, 4.4);
    // 实心修道院中轴棋盘石道 + 后殿展开古卷读经讲坛与双黄铜立灯柱
    addChamferedBox(mb, { cx: 0, cy: 0.08, cz: -3.2, sx: 3.9, sy: 0.16, sz: 22.0, bevel: 0.03, matId: MAT_STONE, matBevelId: MAT_TRIM });
    for (let zT = 2.4; zT >= -12.0; zT -= 2.4) {
        addChamferedBox(mb, { cx: 0, cy: 0.17, cz: zT, sx: 3.2, sy: 0.04, sz: 0.24, bevel: 0.008, matId: MAT_TRIM, matBevelId: MAT_METAL });
    }
    addChamferedBox(mb, { cx: 0, cy: 0.20, cz: -11.4, sx: 5.2, sy: 0.24, sz: 2.5, bevel: 0.03, matId: MAT_TRIM, matBevelId: MAT_STONE });
    addLecternFolioStand(mb, { cx: 0, y: 0.32, cz: -11.4 });
    for (const lx of [-1.75, 1.75]) {
        addGothicFloorCandelabrum(mb, { x: lx, y: 0.32, z: -11.35 });
    }

    const sBays = [-12.4, -8.8, -5.2, -1.6, 2.0];
    for (let idx = 0; idx < sBays.length; idx++) {
        const zPos = sBays[idx];
        addChamferedBox(mb, { cx: -5.85, cy: 4.2, cz: zPos, sx: 0.82, sy: 8.4, sz: 0.95, bevel: 0.04, matId: MAT_STONE, matBevelId: MAT_TRIM });
        addChamferedBox(mb, { cx: 5.85, cy: 4.2, cz: zPos, sx: 0.82, sy: 8.4, sz: 0.95, bevel: 0.04, matId: MAT_STONE, matBevelId: MAT_TRIM });
        addSculptedColumn(mb, { x: -4.75, baseY: 0.1, z: zPos, radius: 0.30, height: 6.75, flutes: 18, style: 'classical' });
        addSculptedColumn(mb, { x: 4.75, baseY: 0.1, z: zPos, radius: 0.30, height: 6.75, flutes: 18, style: 'classical' });
        // 古典圆弧筒顶书馆横梁 (告别与哥特大教堂同构的尖拱玫瑰窗)
        addMultiOrderArch(mb, { span: 9.5, springY: 6.85, apexY: 10.65, z: zPos, ribWidth: 0.48, ribDepth: 0.56, pointed: false, withSpandrel: true, withPendant: false });
        if (idx < sBays.length - 1) {
            addGroinVaultBay(mb, {
                spanX: 9.5, zCenter: (zPos + sBays[idx + 1]) * 0.5,
                bayDepth: Math.abs(sBays[idx + 1] - zPos), springY: 6.95, apexY: 10.65, withWebbing: false,
            });
            addTurnedBalustrade(mb, { x0: -4.78, z0: zPos + 0.42, x1: -4.78, z1: sBays[idx + 1] - 0.42, y: 3.74, height: 0.78, spacing: 0.44, newelInterval: 4.0, style: 'gothic_tracery' });
            addTurnedBalustrade(mb, { x0: 4.78, z0: zPos + 0.42, x1: 4.78, z1: sBays[idx + 1] - 0.42, y: 3.74, height: 0.78, spacing: 0.44, newelInterval: 4.0, style: 'gothic_tracery' });
        }
    }
    // 纵向木石藻井纵桁梁 + 20 枚鎏金筒顶藻井圆花饰 (Coffered Abbey Library Vault Rosettes)
    for (const [bx, by] of [[-3.75, 8.2], [-1.95, 9.75], [0, 10.45], [1.95, 9.75], [3.75, 8.2]]) {
        addChamferedBox(mb, { cx: bx, cy: by, cz: -5.2, sx: 0.24, sy: 0.28, sz: 15.6, bevel: 0.025, matId: MAT_TRIM, matBevelId: MAT_METAL });
    }
    for (const zRos of [-10.6, -7.0, -3.4, 0.2]) {
        for (const [rx, ry] of [[-2.85, 9.05], [-0.95, 10.18], [0.95, 10.18], [2.85, 9.05]]) {
            addLathe(mb, {
                cx: rx, cy: ry - 0.06, cz: zRos,
                segs: 12,
                matId: MAT_TRIM,
                profile: [
                    [0.018, -0.10, true, MAT_METAL],
                    [0.13, 0.00, false, MAT_TRIM],
                    [0.24, 0.08, true, MAT_TRIM],
                ],
            });
        }
    }
    // 4 架皇家书阁斜靠橡木滚轮长梯 + 顶部滑轨 (|x| = 5.24 紧贴书架，绝不碰触视廊)
    addWoodRollingLadder(mb, { x: -5.24, baseY: 0.22, topY: 3.55, z: -10.6, facingSign: 1 });
    addWoodRollingLadder(mb, { x: 5.24, baseY: 0.22, topY: 3.55, z: -10.6, facingSign: -1 });
    addWoodRollingLadder(mb, { x: -5.24, baseY: 0.22, topY: 3.55, z: -3.4, facingSign: 1 });
    addWoodRollingLadder(mb, { x: 5.24, baseY: 0.22, topY: 3.55, z: -3.4, facingSign: -1 });

    for (const zNiche of [-10.6, -7.0, -3.4, 0.2]) {
        addEnclosureWallBay(mb, { cx: -5.85, cy: 1.80, cz: zNiche, width: 3.3, height: 3.60, ry: Math.PI * 0.5, bookshelf: true });
        addEnclosureWallBay(mb, { cx: 5.85, cy: 1.80, cz: zNiche, width: 3.3, height: 3.60, ry: -Math.PI * 0.5, bookshelf: true });
        addChamferedBox(mb, { cx: -6.35, cy: 6.1, cz: zNiche, sx: 0.36, sy: 4.8, sz: 3.45, bevel: 0.03, matId: MAT_STONE, matBevelId: MAT_TRIM });
        addChamferedBox(mb, { cx: 6.35, cy: 6.1, cz: zNiche, sx: 0.36, sy: 4.8, sz: 3.45, bevel: 0.03, matId: MAT_STONE, matBevelId: MAT_TRIM });
        addRecessedWindowBay(mb, { cx: -5.98, cy: 5.95, cz: zNiche, width: 2.25, height: 3.85, depth: 0.48, ry: Math.PI * 0.5, cols: 3, rows: 4, headType: 'arched' });
        addRecessedWindowBay(mb, { cx: 5.98, cy: 5.95, cz: zNiche, width: 2.25, height: 3.85, depth: 0.48, ry: -Math.PI * 0.5, cols: 3, rows: 4, headType: 'arched' });
    }
    addChamferedBox(mb, { cx: -5.58, cy: 3.62, cz: -5.2, sx: 1.15, sy: 0.28, sz: 16.4, bevel: 0.035, matId: MAT_TRIM, matBevelId: MAT_STONE });
    addChamferedBox(mb, { cx: 5.58, cy: 3.62, cz: -5.2, sx: 1.15, sy: 0.28, sz: 16.4, bevel: 0.035, matId: MAT_TRIM, matBevelId: MAT_STONE });
    // 二层挑廊下方雕木托梁牛腿 + 扶手上精工四肋镂空黄铜宫灯柱 (Pierced Brass Gallery Lanterns)
    for (const zLamp of [-10.6, -7.0, -3.4]) {
        for (const sgn of [-1, 1]) {
            addChamferedBox(mb, { cx: sgn * 5.25, cy: 3.30, cz: zLamp, sx: 0.62, sy: 0.34, sz: 0.22, bevel: 0.025, matId: MAT_TRIM, matBevelId: MAT_STONE });
            addLibraryGalleryLantern(mb, { x: sgn * 4.78, y: 4.54, z: zLamp });
        }
    }

    // 后殿双层图书馆跨堂夹层走道桥 + 两侧藏书龛 + 中央古卷圣龛 + 巨型帕拉第奥弧顶花窗（无玫瑰窗！）
    addChamferedBox(mb, { cx: -5.4, cy: 5.2, cz: -14.6, sx: 3.8, sy: 10.6, sz: 0.95, bevel: 0.05, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: 5.4, cy: 5.2, cz: -14.6, sx: 3.8, sy: 10.6, sz: 0.95, bevel: 0.05, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: 0, cy: 0.55, cz: -14.4, sx: 8.6, sy: 1.10, sz: 0.88, bevel: 0.04, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addEnclosureWallBay(mb, { cx: -2.75, cy: 2.35, cz: -14.25, width: 2.4, height: 3.2, ry: 0, bookshelf: true });
    addEnclosureWallBay(mb, { cx: 2.75, cy: 2.35, cz: -14.25, width: 2.4, height: 3.2, ry: 0, bookshelf: true });
    addRecessedWindowBay(mb, { cx: 0, cy: 2.35, cz: -14.2, width: 2.45, height: 3.35, depth: 0.52, cols: 3, rows: 4, headType: 'arched', frameMat: MAT_TRIM });

    // 贯穿后壁的二层书库挑廊哥特镂空护栏台 (y = 4.22)
    addChamferedBox(mb, { cx: 0, cy: 4.18, cz: -13.68, sx: 9.8, sy: 0.30, sz: 1.35, bevel: 0.035, matId: MAT_TRIM, matBevelId: MAT_METAL });
    addTurnedBalustrade(mb, { x0: -4.65, z0: -13.08, x1: 4.65, z1: -13.08, y: 4.32, height: 0.80, spacing: 0.44, newelInterval: 3.1, style: 'gothic_tracery' });

    // 二层大型帕拉第奥图书馆宽阔弧窗 (取代玫瑰窗 + 三联教堂窄窗)
    addChamferedBox(mb, { cx: -3.5, cy: 7.2, cz: -14.4, sx: 1.4, sy: 5.8, sz: 0.85, bevel: 0.04, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: 3.5, cy: 7.2, cz: -14.4, sx: 1.4, sy: 5.8, sz: 0.85, bevel: 0.04, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: 0, cy: 10.05, cz: -14.5, sx: 13.8, sy: 1.9, sz: 0.95, bevel: 0.04, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addRecessedWindowBay(mb, { cx: 0, cy: 6.95, cz: -14.22, width: 5.55, height: 4.85, depth: 0.56, cols: 6, rows: 5, headType: 'arched', frameMat: MAT_TRIM });

    addCraneBracketArm(mb, -4.75, -3.72, 6.72, -10.6);
    addCraneBracketArm(mb, 4.75, 3.72, 6.72, -10.6);
    const astrolabeMesh = buildAstrolabeGlobeMesh(0.54, 0.94);
    dynamicParts.push({ id: 'scriptorium-folio-l', pivot: [-3.72, 5.20, -10.6], baseRot: [0.2, 0.45, 0], spinRate: [0.06, 0.12, -0.04], mesh: astrolabeMesh });
    dynamicParts.push({ id: 'scriptorium-folio-r', pivot: [3.72, 5.20, -10.6], baseRot: [-0.2, -0.45, 0], spinRate: [-0.06, -0.12, 0.04], mesh: astrolabeMesh });

    addLightShaftQuad(shaftBuilder, [-2.2, 8.8, -13.4], [2.2, 8.8, -13.4], [2.6, 0.02, -4.0], [-2.6, 0.02, -4.0]);
}

function buildAtriumScene(mb, shaftBuilder, waterBuilder, dynamicParts) {
    // 8. 曦光植物水晶花房：维多利亚双弦镂空铁艺玻璃拱顶 + 曲线天然石板园林小径 + 花坛低矮铸铁拱边与羽状真棕榈簇 + 三环露珠生态仪！
    addFullWaterPlane(waterBuilder, 5.2);
    // 曲线天然砂岩多边步径穿行水镜之中 + 两侧台阶植物种植花床与精巧维多利亚铁艺矮花坛围栏 (y <= 1.02 < 1.2)
    let stoneSeed = 1;
    for (let zWalk = 4.2; zWalk >= -12.6; zWalk -= 1.8) {
        const xWeave = Math.sin(zWalk * 0.28) * 0.55;
        addZenSteppingStone(mb, { cx: xWeave, cz: zWalk, rx: 1.18, rz: 0.78, height: 0.14, ry: Math.cos(zWalk * 0.28) * 0.12, seed: stoneSeed++ * 1.9 });
    }
    addChamferedBox(mb, { cx: -6.8, cy: 0.34, cz: -4.2, sx: 6.8, sy: 0.68, sz: 27.0, bevel: 0.045, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: 6.8, cy: 0.34, cz: -4.2, sx: 6.8, sy: 0.68, sz: 27.0, bevel: 0.045, matId: MAT_STONE, matBevelId: MAT_TRIM });
    addChamferedBox(mb, { cx: -4.45, cy: 0.42, cz: -4.2, sx: 1.5, sy: 0.54, sz: 22.0, bevel: 0.04, matId: MAT_TRIM, matBevelId: MAT_STONE });
    addChamferedBox(mb, { cx: 4.45, cy: 0.42, cz: -4.2, sx: 1.5, sy: 0.54, sz: 22.0, bevel: 0.04, matId: MAT_TRIM, matBevelId: MAT_STONE });
    // 花坛前缘维多利亚圆弧交叠铸铁花坛矮护边 (Low Arched Victorian Cast-Iron Garden Edging Hoops, max y = 1.00 < 1.2)
    const hoopSec = [[-0.018, 0.018], [0.018, 0.018], [0.018, -0.018], [-0.018, -0.018]];
    for (const sgn of [-1, 1]) {
        const hx = sgn * 3.74;
        addChamferedBox(mb, { cx: hx, cy: 0.71, cz: -4.2, sx: 0.08, sy: 0.045, sz: 20.6, bevel: 0.01, matId: MAT_TRIM });
        for (let zH = -13.2; zH <= 4.4; zH += 0.64) {
            const hoopPts = [];
            for (let k = 0; k <= 8; k++) {
                const a = (k / 8) * Math.PI;
                hoopPts.push([hx, 0.72 + Math.sin(a) * 0.28, zH + Math.cos(a) * 0.36]);
            }
            addSweptProfile(mb, { points: hoopPts, section: hoopSec, matId: MAT_METAL, planeNormal: [1, 0, 0], capEnds: true });
        }
    }

    const aBays = [-12.2, -8.4, -4.6, -0.8, 3.0];
    const trussWebSec = [[-0.026, 0.036], [0.026, 0.036], [0.026, -0.036], [-0.026, -0.036]];
    for (let idx = 0; idx < aBays.length; idx++) {
        const zPos = aBays[idx];
        addSculptedColumn(mb, { x: -5.15, baseY: 0.65, z: zPos, radius: 0.22, height: 6.25, style: 'cast_iron' });
        addSculptedColumn(mb, { x: 5.15, baseY: 0.65, z: zPos, radius: 0.22, height: 6.25, style: 'cast_iron' });
        // 皇家植物园双弦镂空铸铁玻璃穹肋 (Twin-Chord Pierced Victorian Cast-Iron Barrel Truss with Circular Filigree!)
        addMultiOrderArch(mb, { span: 10.3, springY: 6.85, apexY: 11.1, z: zPos, ribWidth: 0.24, ribDepth: 0.30, pointed: false, matId: MAT_METAL, matTrim: MAT_TRIM, withPendant: false });
        const innerChordPts = [];
        for (let k = 0; k <= 24; k++) {
            const ang = Math.PI - (k / 24) * Math.PI;
            innerChordPts.push([Math.cos(ang) * 4.58, 6.72 + Math.sin(ang) * 3.74, zPos]);
        }
        addSweptProfile(mb, {
            points: innerChordPts,
            section: [[-0.055, 0.08], [0.055, 0.08], [0.055, -0.08], [-0.055, -0.08]],
            matId: MAT_METAL, planeNormal: [0, 0, 1], capEnds: true,
        });
        for (let k = 1; k < 12; k++) {
            const ang = Math.PI - (k / 12) * Math.PI;
            const ca = Math.cos(ang), sa = Math.sin(ang);
            const pOut = [ca * 5.15, 6.85 + sa * 4.25, zPos];
            const pIn = [ca * 4.58, 6.72 + sa * 3.74, zPos];
            addSweptProfile(mb, { points: [pIn, pOut], section: trussWebSec, matId: MAT_METAL, planeNormal: [0, 0, 1], capEnds: true });
            const angMid = Math.PI - ((k - 0.5) / 12) * Math.PI;
            const cxRing = Math.cos(angMid) * 4.86;
            const cyRing = 6.78 + Math.sin(angMid) * 4.00;
            const ringPts = [];
            for (let m = 0; m < 12; m++) {
                const a = (m / 12) * Math.PI * 2;
                ringPts.push([cxRing + Math.cos(a) * 0.22, cyRing + Math.sin(a) * 0.22, zPos]);
            }
            addSweptProfile(mb, { points: ringPts, section: hoopSec, closedPath: true, matId: MAT_TRIM, planeNormal: [0, 0, 1] });
        }
        if (idx < aBays.length - 1) {
            addGroinVaultBay(mb, {
                spanX: 10.3, zCenter: (zPos + aBays[idx + 1]) * 0.5,
                bayDepth: Math.abs(aBays[idx + 1] - zPos), springY: 6.9, apexY: 11.1, conservatoryGlass: true,
            });
        }
    }
    addChamferedBox(mb, { cx: -5.15, cy: 6.92, cz: -4.6, sx: 0.28, sy: 0.24, sz: 16.0, bevel: 0.02, matId: MAT_METAL });
    addChamferedBox(mb, { cx: 5.15, cy: 6.92, cz: -4.6, sx: 0.28, sy: 0.24, sz: 16.0, bevel: 0.02, matId: MAT_METAL });
    // 维多利亚温室双层铁艺起拱卷花圆环 + 屋脊铸铁镂花冠饰 (Victorian Cast-Iron Spandrel Filigree & Ridge Cresting)
    for (const zFil of [-12.2, -8.4, -4.6, -0.8, 3.0]) {
        for (const sgn of [-1, 1]) {
            for (const [offX, offY, rFil] of [[4.62, 6.46, 0.34], [4.18, 7.12, 0.22]]) {
                const filPts = [];
                for (let k = 0; k < 18; k++) {
                    const a = (k / 18) * Math.PI * 2;
                    filPts.push([sgn * offX + Math.cos(a) * rFil, offY + Math.sin(a) * rFil, zFil]);
                }
                addSweptProfile(mb, {
                    points: filPts,
                    section: [[-0.026, 0.036], [0.026, 0.036], [0.026, -0.036], [-0.026, -0.036]],
                    closedPath: true,
                    matId: MAT_METAL,
                    planeNormal: [0, 0, 1],
                });
            }
        }
    }
    for (const [px, py] of [[-3.45, 9.78], [-2.05, 10.62], [0, 11.12], [2.05, 10.62], [3.45, 9.78]]) {
        addChamferedBox(mb, { cx: px, cy: py, cz: -4.6, sx: 0.12, sy: 0.14, sz: 16.0, bevel: 0.014, matId: MAT_METAL });
    }
    for (let zCr = -12.0; zCr <= 2.8; zCr += 0.82) {
        addLathe(mb, {
            cx: 0, cy: 11.18, cz: zCr,
            segs: 8,
            matId: MAT_METAL,
            profile: [
                [0.06, 0.00, true, MAT_METAL],
                [0.03, 0.16, false, MAT_METAL],
                [0.055, 0.24, false, MAT_TRIM],
                [0.014, 0.38, true, MAT_METAL],
            ],
        });
    }

    // 通透连续花房玻璃侧幕墙 + 半圆形多叶全玻端殿穹顶与扇形铁艺收穹肋！
    for (const zWall of [-10.3, -6.5, -2.7, 1.1]) {
        addRecessedWindowBay(mb, { cx: -5.45, cy: 4.15, cz: zWall, width: 3.55, height: 6.4, depth: 0.38, ry: Math.PI * 0.5, cols: 4, rows: 7, headType: 'arched', frameMat: MAT_METAL });
        addRecessedWindowBay(mb, { cx: 5.45, cy: 4.15, cz: zWall, width: 3.55, height: 6.4, depth: 0.38, ry: -Math.PI * 0.5, cols: 4, rows: 7, headType: 'arched', frameMat: MAT_METAL });
    }
    // 端景弧排落地花房幕墙 (5 段柔和内抱) + 6 道扇形半穹玻璃铁肋汇向后拱顶脊
    addChamferedBox(mb, { cx: 0, cy: 0.55, cz: -14.2, sx: 11.4, sy: 1.1, sz: 0.65, bevel: 0.04, matId: MAT_TRIM, matBevelId: MAT_STONE });
    for (const [gx, gz, gw, ry] of [
        [-4.2, -13.15, 2.35, 0.44],
        [-2.15, -13.95, 2.25, 0.20],
        [0.0, -14.25, 2.45, 0.0],
        [2.15, -13.95, 2.25, -0.20],
        [4.2, -13.15, 2.35, -0.44],
    ]) {
        addRecessedWindowBay(mb, { cx: gx, cy: 4.85, cz: gz, width: gw, height: 7.7, depth: 0.36, ry, cols: 3, rows: 7, headType: 'arched', frameMat: MAT_METAL });
    }
    for (let f = 0; f <= 5; f++) {
        const ang = -Math.PI * 0.42 + (f / 5) * Math.PI * 0.84;
        const ribPts = [];
        for (let s = 0; s <= 10; s++) {
            const tt = s / 10;
            const rCur = 5.15 * (1 - tt);
            const yCur = 8.45 + Math.sin(tt * Math.PI * 0.5) * 2.65;
            ribPts.push([Math.sin(ang) * rCur, yCur, -12.2 - Math.cos(ang) * rCur * 0.42]);
        }
        addSweptProfile(mb, { points: ribPts, section: [[-0.055, 0.065], [0.055, 0.065], [0.055, -0.065], [-0.055, -0.065]], matId: MAT_METAL, capEnds: true });
    }

    // 侧翼花坛上扇展的青铜棕榈叶簇 (|x| >= 3.7，绝不碰触阅读廊道)
    for (const zP of [-10.5, -6.6, -2.6]) {
        addBotanicalPalmFrondCluster(mb, { x: -4.45, baseY: 0.68, z: zP, scale: 0.96, inwardSign: 1 });
        addBotanicalPalmFrondCluster(mb, { x: 4.45, baseY: 0.68, z: zP, scale: 0.96, inwardSign: -1 });
    }

    // 温室弧拱纵向锻铁桁檩 + 垂直玻璃穹顶吊杆悬垂露珠仪（告别角落悬臂支架）
    addChamferedBox(mb, { cx: -3.82, cy: 9.70, cz: -4.6, sx: 0.14, sy: 0.16, sz: 16.0, bevel: 0.015, matId: MAT_METAL });
    addChamferedBox(mb, { cx: 3.82, cy: 9.70, cz: -4.6, sx: 0.14, sy: 0.16, sz: 16.0, bevel: 0.015, matId: MAT_METAL });
    const dewOrbMesh = buildBotanicalDewOrbMesh(0.32, 0.48);
    for (const [cid, cxPos, cyPos, czPos, dir] of [
        ['atrium-crystal-l1', -3.82, 5.10, -10.3, 1],
        ['atrium-crystal-r1', 3.82, 5.10, -10.3, -1],
        ['atrium-crystal-l2', -3.82, 4.75, -2.7, -1],
        ['atrium-crystal-r2', 3.82, 4.75, -2.7, 1],
    ]) {
        const rodTop = 9.70;
        const rodBot = cyPos + 0.72;
        addChamferedBox(mb, {
            cx: cxPos,
            cy: (rodTop + rodBot) * 0.5,
            cz: czPos,
            sx: 0.026,
            sy: Math.max(0.4, rodTop - rodBot),
            sz: 0.026,
            bevel: 0.004,
            matId: MAT_METAL,
        });
        dynamicParts.push({
            id: cid,
            pivot: [cxPos, cyPos, czPos],
            baseRot: [0, 0.35 * dir, 0],
            spinRate: [0, 0.18 * dir, 0],
            bobAmp: 0.08,
            mesh: dewOrbMesh,
        });
    }

    addLightShaftQuad(shaftBuilder, [-2.8, 9.0, -13.4], [0.4, 9.0, -13.4], [2.6, 0.02, -3.0], [-1.0, 0.02, -3.0]);
    addLightShaftQuad(shaftBuilder, [-0.4, 9.0, -13.4], [2.8, 9.0, -13.4], [1.0, 0.02, -3.0], [-2.6, 0.02, -3.0]);
}

const ARCHETYPE_BUILDERS = {
    cathedral: buildCathedralScene,
    observatory: buildObservatoryScene,
    cloister: buildCloisterScene,
    pavilion: buildPavilionScene,
    rotunda: buildRotundaScene,
    arcade: buildArcadeScene,
    scriptorium: buildScriptoriumScene,
    atrium: buildAtriumScene,
};

export function composeVitrailArchitecture(archetype = 'cathedral') {
    const mb = new MeshBuilder();
    const shaftBuilder = new MeshBuilder();
    const waterBuilder = new MeshBuilder();
    const dynamicParts = [];

    const builder = ARCHETYPE_BUILDERS[archetype] || buildPavilionScene;
    builder(mb, shaftBuilder, waterBuilder, dynamicParts);

    return {
        archetype,
        staticMesh: mb.toBuffers(),
        waterMesh: waterBuilder.toBuffers(),
        shaftMesh: shaftBuilder.toBuffers(),
        dynamicParts,
    };
}
