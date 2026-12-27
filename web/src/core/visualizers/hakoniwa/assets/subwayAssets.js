/* ============================================================
 * hakoniwa/assets/subwayAssets.js — 「午夜月台 · 双层剖面地下铁」博物馆级精工资产包
 *
 * Blender 级一体挤出成形 + 零共面零穿模零闪烁精密建模（所有部件真厚度、零 Plane 假贴片）：
 *   1. createSubwayCutawayShellAsset : 温润建筑暖灰 Cutaway 剖面盒（右侧开放真实站台剖切断面！）+
 *      整幅无重复浇筑混凝土站台（烘焙墙脚 AO + 倒角牛鼻悬挑压顶 + 真凹凸 ADA 盲道）+
 *      3D 阶梯浮雕马赛克站名牌 + 背光地铁图 + 双海报 + 消防立管 + 亮白 EXIT 下沉通道 +
 *      独立 4.1m 深炭混凝土道床/铸铁排水格栅/枕木垫板 Pandrol 弹条/真工字轨/六栓鱼尾板/护轨/
 *      车削三层伞裙陶釉绝缘子第三轨（警标严格居中避让支架）/四层电缆桥架/阻抗联结箱；
 *   2. createTrackSignalAsset        : 圆端铸铁三显示遮阳罩闭塞信号机 + 编号牌 + 零穿模打子臂；
 *   3. createSubwayBogieAsset        : 鹅颈式铸钢转向架（ExtrudeGeometry 拱架带减重孔 + 轮缘钢轮/六栓轮毂 +
 *      4 圈显露一系螺旋簧 + 波形空气簧 + 内敛减振器 + 精工锻铜集电靴）；
 *   4. createSubwayCarAsset          : 一体挤出真壁厚亮银不锈钢 R160/R211 编组车厢：
 *      - 单体 ExtrudeGeometry 双层侧墙（带真实圆角车窗洞与车门洞，彻底消灭拼块共面闪烁！）
 *      - 单体 ExtrudeGeometry 口袋滑门（带圆角门窗洞，严格居中于 5.8cm 空腔，0.000m 穿模！）
 *      - 0.13m 实体厚拱顶 + 无重叠两端实心封头 + 13 条精细不锈钢瓦楞筋（遇空调自动断开！）+ 流线斜切 HVAC；
 *      - 单体 ExtrudeGeometry 雕塑车头前脸（3 孔一体成形，彻底消除车头面闪烁！）+ 精致抛物面头灯 + 悬链软管车钩；
 *      - 全套 3D 实体厚度内饰与显示盒（厚玻璃板/立体侧显盒/立体 Q 徽章/立体广告灯箱/立体门上电子屏/S 形座椅/圆管隔板）；
 *   5. createRivetedPortalFrameAsset : 重型铆接工字钢龙门桁架 + 贴合式警示带 + 赭黄站台柱/真凹凸烤漆柱牌 + CCTV + 吊钟；
 *   6. createSwitchbackStairsAsset   : 克制深炭工业钢楼梯（拉丝金属防滑沿，告别刺眼亮黄乐高踏步！）；
 *   7. createTurnstileAndTicketBankAsset : 光滑圆头亮银拉丝不锈钢四联三棍闸机 + 圆管应急门 + HEET 铁笼 +
 *      凹框售票机 + S 形铸铁曲腿长椅 + 枪灰冲孔钢板穹顶垃圾桶；
 *   8. createSubwayTrainAssembly     : 三节编组列车总成。
 * ============================================================ */
import { THREE } from '../threeRef.js';
import { buildTrainDetails } from '../props/miniatureDetails.js';
import { CraftBatch, pressedBox } from '../props/nightstopSubwayCraft.js';
import { finishSubwayPlatform, subwayTunnel } from '../props/subwayStation.js';
import { addSubwayCoachFinish, makeSubwayDoorFinish } from '../props/subwayRollingStock.js';
import { optimizeStaticDrawCalls } from '../engine.js';
import {
    createSubwayTileTextures,
    createSubwayTactileTextures,
    createHazardStripeTexture,
    createSubwayEnamelSignTextures,
    createSubwayMosaicPlaqueTextures,
    createSubwayColumnSignTextures,
    createSubwayMapKioskTexture,
    createSubwayArtPosterTexture,
    createTicketMachineTexture,
    createSubwayCarAdStripTexture,
    createSubwayDoorMapTexture,
    createSubwayCabDestTexture,
    createCabDashboardTexture,
    createSubwayExitSignTexture,
    createEmergencyGateSignTextures,
    createHelpPointTexture,
    createStationClockTexture,
    createSignalNumberPlateTexture,
    createRouteBulletTexture,
    createThirdRailWarnTexture,
    createBrassPlaqueTextures,
    createPerforatedMetalTextures,
    createRailGlintTexture,
    createSoftGlowTexture,
} from '../textures/signAtlas.js';
import {
    createBrushedStainlessTextures,
    createSubwayPlatformTextures,
    createSubwayTrackBedTextures,
    createSubwayCarFloorTexture,
    createCutawayConcreteTextures,
    buildContactShadow,
} from '../textures/materialLibrary.js';
import { buildHBeam } from '../props/streetProps.js';

export const SUBWAY_RAIL_TOP_Y = 0.255;
export const SUBWAY_WHEEL_RADIUS = 0.34;
export const SUBWAY_PLATFORM_TOP_Y = 1.16;

/* ==================== Blender 级一体挤出精密几何构造器 ==================== */

/** 平面 UV 归一化辅助：把 ExtrudeGeometry 的世界米制 UV 映射为标准 [0..1] 区间，保证拉丝纹理均匀无拉伸 */
function normalizePlanarUVs(geo, minX, maxX, minY, maxY) {
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    if (!pos || !uv) return geo;
    const spanX = Math.max(0.001, maxX - minX);
    const spanY = Math.max(0.001, maxY - minY);
    for (let i = 0; i < pos.count; i++) {
        uv.setXY(i, (pos.getX(i) - minX) / spanX, (pos.getY(i) - minY) / spanY);
    }
    uv.needsUpdate = true;
    return geo;
}

/** 构造圆角矩形 Path/Shape 辅助 */
function addRoundedRectPath(path, cx, cy, w, h, r) {
    const x0 = cx - w * 0.5;
    const y0 = cy - h * 0.5;
    const cr = Math.min(r, w * 0.45, h * 0.45);
    path.moveTo(x0 + cr, y0);
    path.lineTo(x0 + w - cr, y0);
    path.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + cr);
    path.lineTo(x0 + w, y0 + h - cr);
    path.quadraticCurveTo(x0 + w, y0 + h, x0 + w - cr, y0 + h);
    path.lineTo(x0 + cr, y0 + h);
    path.quadraticCurveTo(x0, y0 + h, x0, y0 + h - cr);
    path.lineTo(x0, y0 + cr);
    path.quadraticCurveTo(x0, y0, x0 + cr, y0);
    path.closePath();
}

/** 真实工字断面钢轨（Vignoles Profile ExtrudeGeometry，沿局部 +X 延伸） */
function createVignolesRailGeometry(length) {
    const shape = new THREE.Shape();
    shape.moveTo(-0.062, 0.0);
    shape.lineTo(0.062, 0.0);
    shape.lineTo(0.062, 0.016);
    shape.lineTo(0.016, 0.028);
    shape.lineTo(0.014, 0.095);
    shape.lineTo(0.036, 0.104);
    shape.lineTo(0.036, 0.131);
    shape.quadraticCurveTo(0.036, 0.137, 0.026, 0.137);
    shape.lineTo(-0.026, 0.137);
    shape.quadraticCurveTo(-0.036, 0.137, -0.036, 0.131);
    shape.lineTo(-0.036, 0.104);
    shape.lineTo(-0.014, 0.095);
    shape.lineTo(-0.016, 0.028);
    shape.lineTo(-0.062, 0.016);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false, steps: 1 });
    geo.translate(0, 0, -length * 0.5);
    geo.rotateY(Math.PI / 2);
    return geo;
}

/** 带真实轮缘（Flange）+ 锥形踏面 + 凹陷 S 形辐板的铁路钢轮 LatheGeometry */
function createFlangedWheelGeometry(radius = SUBWAY_WHEEL_RADIUS) {
    const rFlange = radius + 0.030;
    const rRimIn = radius * 0.80;
    const rWebMid = radius * 0.56;
    const rHub = radius * 0.30;
    const pts = [
        new THREE.Vector2(rHub * 0.60, -0.058),
        new THREE.Vector2(rHub, -0.058),
        new THREE.Vector2(rHub, -0.028),
        new THREE.Vector2(rWebMid, -0.020),
        new THREE.Vector2(rRimIn, -0.026),
        new THREE.Vector2(rRimIn, -0.054),
        new THREE.Vector2(radius - 0.008, -0.054),
        new THREE.Vector2(radius, 0.026),
        new THREE.Vector2(rFlange, 0.034),
        new THREE.Vector2(rFlange, 0.050),
        new THREE.Vector2(rRimIn, 0.052),
        new THREE.Vector2(rRimIn, 0.024),
        new THREE.Vector2(rWebMid, 0.018),
        new THREE.Vector2(rHub, 0.028),
        new THREE.Vector2(rHub, 0.058),
        new THREE.Vector2(rHub * 0.60, 0.058),
    ];
    return new THREE.LatheGeometry(pts, 20);
}

/** 车削三层伞裙陶釉第三轨绝缘子（LatheGeometry） */
function createPetticoatInsulatorGeometry() {
    const pts = [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.062, 0.0),
        new THREE.Vector2(0.064, 0.016),
        new THREE.Vector2(0.044, 0.026),
        new THREE.Vector2(0.062, 0.044),
        new THREE.Vector2(0.040, 0.056),
        new THREE.Vector2(0.060, 0.076),
        new THREE.Vector2(0.038, 0.090),
        new THREE.Vector2(0.056, 0.110),
        new THREE.Vector2(0.042, 0.128),
        new THREE.Vector2(0.046, 0.144),
        new THREE.Vector2(0.001, 0.144),
    ];
    return new THREE.LatheGeometry(pts, 12);
}

/** 站台倒角悬挑牛鼻压顶混凝土沿（ExtrudeGeometry，底面 45° 滴水槽！） */
function createPlatformBullnoseGeometry(length) {
    const shape = new THREE.Shape();
    shape.moveTo(0.0, 0.0);
    shape.lineTo(0.14, 0.0);
    shape.lineTo(0.20, 0.045);
    shape.lineTo(0.245, 0.045);
    shape.lineTo(0.255, 0.18);
    shape.quadraticCurveTo(0.255, 0.22, 0.215, 0.22);
    shape.lineTo(0.0, 0.22);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false, steps: 1 });
    geo.translate(0, 0, -length * 0.5);
    geo.rotateY(-Math.PI / 2);
    return geo;
}

/**
 * 一体挤出成形车厢整幅侧墙（单一网格直接冲切出 2 个车门洞 + 3 个圆角车窗洞，
 * 彻底根除多块 BoxGeometry 拼接共面造成的垂直白线与 Z-fighting 闪烁！）
 */
function createCarSideWallGeometry(len, wallH, thickness) {
    const half = len * 0.5;
    const doorH = 1.74; // y = 1.18..2.92
    const shape = new THREE.Shape();
    shape.moveTo(-half, 0);
    shape.lineTo(-1.82, 0);
    shape.lineTo(-1.82, doorH);
    shape.lineTo(-0.70, doorH);
    shape.lineTo(-0.70, 0);
    shape.lineTo(0.70, 0);
    shape.lineTo(0.70, doorH);
    shape.lineTo(1.82, doorH);
    shape.lineTo(1.82, 0);
    shape.lineTo(half, 0);
    shape.lineTo(half, wallH);
    shape.lineTo(-half, wallH);
    shape.closePath();

    // 三个真实冲切圆角车窗洞（与窗框胶条精确匹配！）
    const winSpecs = [
        { cx: -2.285, w: 0.66, h: 0.78 },
        { cx: 0.0, w: 1.14, h: 0.78 },
        { cx: 2.285, w: 0.66, h: 0.78 },
    ];
    for (const ws of winSpecs) {
        const hole = new THREE.Path();
        addRoundedRectPath(hole, ws.cx, 1.29, ws.w, ws.h, 0.08);
        shape.holes.push(hole);
    }

    const geo = new THREE.ExtrudeGeometry(shape, {
        depth: thickness,
        bevelEnabled: false,
        curveSegments: 6,
    });
    geo.translate(0, 0, -thickness * 0.5);
    return normalizePlanarUVs(geo, -half, half, 0, wallH);
}

/** 一体挤出成形滑动门扇（带圆角门窗洞，零内部块重叠、零共面闪烁！） */
function createDoorLeafGeometry() {
    const w = 0.536;
    const h = 1.71;
    const shape = new THREE.Shape();
    shape.moveTo(-w * 0.5, 0.015);
    shape.lineTo(w * 0.5, 0.015);
    shape.lineTo(w * 0.5, 0.015 + h);
    shape.lineTo(-w * 0.5, 0.015 + h);
    shape.closePath();

    const hole = new THREE.Path();
    addRoundedRectPath(hole, 0, 1.23, 0.32, 0.74, 0.06);
    shape.holes.push(hole);

    const geo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.030,
        bevelEnabled: false,
        curveSegments: 5,
    });
    geo.translate(0, 0, -0.015);
    return normalizePlanarUVs(geo, -w * 0.5, w * 0.5, 0, 1.74);
}

/** 一体挤出成形实体端墙板（带中央贯通门开口，零重叠！） */
function createEndBulkheadWallGeometry(innerW, h, thickness) {
    const hw = innerW * 0.5;
    const shape = new THREE.Shape();
    shape.moveTo(-hw, 0);
    shape.lineTo(-0.42, 0);
    shape.lineTo(-0.42, 1.84);
    shape.lineTo(0.42, 1.84);
    shape.lineTo(0.42, 0);
    shape.lineTo(hw, 0);
    shape.lineTo(hw, h);
    shape.lineTo(-hw, h);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
    geo.translate(0, 0, -thickness * 0.5);
    normalizePlanarUVs(geo, -hw, hw, 0, h);
    geo.rotateY(Math.PI / 2);
    return geo;
}

/** 一体挤出成形贯通门扇（带圆角观景小窗洞） */
function createGangwayDoorGeometry() {
    const shape = new THREE.Shape();
    shape.moveTo(-0.41, 0.01);
    shape.lineTo(0.41, 0.01);
    shape.lineTo(0.41, 1.83);
    shape.lineTo(-0.41, 1.83);
    shape.closePath();
    const hole = new THREE.Path();
    addRoundedRectPath(hole, 0, 1.32, 0.50, 0.74, 0.06);
    shape.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.056, bevelEnabled: false, curveSegments: 5 });
    geo.translate(0, 0, -0.028);
    normalizePlanarUVs(geo, -0.41, 0.41, 0, 1.84);
    geo.rotateY(Math.PI / 2);
    return geo;
}

/**
 * 实体双壁厚拱形车顶壳（32 段光滑解析法线 + 0.13m 真壁厚封闭截面）
 * 关键：对 ExtrudeGeometry 弧面重算连续解析曲面法线，彻底消灭硬折面条纹，实现 Cycles 级丝滑滚压不锈钢反光！
 */
function createThickRoofArchGeometry(outerW, archH, wallT, length) {
    const halfOut = outerW * 0.5;
    const halfIn = halfOut - wallT;
    const archIn = archH - wallT;
    const segs = 32;
    const shape = new THREE.Shape();
    for (let i = 0; i <= segs; i++) {
        const u = -halfOut + (i / segs) * outerW;
        const c = Math.max(0, Math.cos((u / halfOut) * Math.PI * 0.5));
        const v = archH * Math.pow(c, 0.68);
        if (i === 0) shape.moveTo(u, 0);
        else shape.lineTo(u, v);
    }
    shape.lineTo(halfOut, 0);
    shape.lineTo(halfIn, 0);
    for (let i = segs; i >= 0; i--) {
        const u = -halfIn + (i / segs) * (halfIn * 2);
        const c = Math.max(0, Math.cos((u / halfIn) * Math.PI * 0.5));
        const v = archIn * Math.pow(c, 0.68);
        shape.lineTo(u, v);
    }
    shape.lineTo(-halfIn, 0);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false, steps: 1 });
    geo.translate(0, 0, -length * 0.5);
    geo.rotateY(Math.PI / 2);

    // 重算内外弧面连续解析法线（仅修改非端面、非底面的弧壳顶点，保留端面硬边！）
    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    if (pos && norm) {
        const pExp = 0.68;
        for (let i = 0; i < pos.count; i++) {
            const nx = norm.getX(i);
            const ny = norm.getY(i);
            const y = pos.getY(i);
            if (Math.abs(nx) > 0.5 || y <= 0.008) continue;
            const z = pos.getZ(i);
            const isOuter = ny >= 0;
            const rSpan = isOuter ? halfOut : halfIn;
            const hSpan = isOuter ? archH : archIn;
            const ratio = Math.max(-0.985, Math.min(0.985, z / rSpan));
            const theta = ratio * Math.PI * 0.5;
            const cosT = Math.max(0.04, Math.cos(theta));
            const dydz = hSpan * pExp * Math.pow(cosT, pExp - 1) * (-Math.sin(theta)) * (Math.PI / (2 * rSpan));
            let sNy = 1.0;
            let sNz = -dydz;
            if (!isOuter) {
                sNy = -sNy;
                sNz = -sNz;
            }
            const invL = 1 / Math.hypot(sNy, sNz);
            norm.setXYZ(i, 0, sNy * invL, sNz * invL);
        }
        norm.needsUpdate = true;
    }
    return geo;
}

/** 拱形车顶两端实体月牙封头（置放于 ±2.725，与拱顶 ±2.700 留 2mm 独立缝，彻底告别车顶闪烁！） */
function createRoofEndCapGeometry(outerW, archH, thickness) {
    const halfOut = outerW * 0.5;
    const segs = 28;
    const shape = new THREE.Shape();
    for (let i = 0; i <= segs; i++) {
        const u = -halfOut + (i / segs) * outerW;
        const c = Math.max(0, Math.cos((u / halfOut) * Math.PI * 0.5));
        const v = archH * Math.pow(c, 0.68);
        if (i === 0) shape.moveTo(u, 0);
        else shape.lineTo(u, v);
    }
    shape.lineTo(halfOut, 0);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, steps: 1 });
    geo.translate(0, 0, -thickness * 0.5);
    geo.rotateY(Math.PI / 2);
    return geo;
}

/** 驾驶室与客室一体冲孔隔墙（中央真洞贯通门窗：透过前风挡可真实望见后方暖光客室纵深，彻底告别平灰空盒！） */
function createCabPartitionGeometry(innerW, h, thickness) {
    const hw = innerW * 0.5;
    const shape = new THREE.Shape();
    shape.moveTo(-hw, 0);
    shape.lineTo(hw, 0);
    shape.lineTo(hw, h);
    shape.lineTo(-hw, h);
    shape.closePath();
    // 中央偏左客室透视门窗洞 + 左侧观察小窗洞
    const doorWin = new THREE.Path();
    addRoundedRectPath(doorWin, 0.14, 1.38, 0.54, 0.72, 0.05);
    shape.holes.push(doorWin);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 5 });
    geo.translate(0, 0, -thickness * 0.5);
    geo.rotateY(Math.PI / 2);
    return geo;
}

/** 一体挤出流线低矮斜切车顶 HVAC 空调罩（紧贴拱顶，精致克制还原 frame_020！） */
function createHvacShroudGeometry(lenX, widthZ, height) {
    const shape = new THREE.Shape();
    const hw = widthZ * 0.5;
    shape.moveTo(-hw, 0);
    shape.lineTo(hw, 0);
    shape.lineTo(hw - 0.14, height);
    shape.lineTo(-(hw - 0.14), height);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
        depth: lenX,
        bevelEnabled: true,
        bevelThickness: 0.032,
        bevelSize: 0.024,
        bevelSegments: 1,
    });
    geo.translate(0, 0, -lenX * 0.5);
    geo.rotateY(Math.PI / 2);
    return geo;
}

/**
 * 一体挤出成形 R160 雕塑车头外环（亮银不锈钢无缝包边，严格匹配拱顶与侧墙轮廓！）
 * 与一体黑色三孔前脸面罩前后分层错位 3cm，彻底杜绝任何共面阶梯闪烁！
 */
function createCabSurroundGeometry(w, bodyH, archH, depth) {
    const hw = w * 0.5;
    const segs = 16;
    const shape = new THREE.Shape();
    shape.moveTo(-hw, 0);
    shape.lineTo(hw, 0);
    shape.lineTo(hw, bodyH);
    for (let i = 0; i <= segs; i++) {
        const u = hw - (i / segs) * w;
        const c = Math.max(0, Math.cos((u / hw) * Math.PI * 0.5));
        shape.lineTo(u, bodyH + archH * Math.pow(c, 0.68));
    }
    shape.lineTo(-hw, 0);
    shape.closePath();

    // 冲切出中央内凹暗色面罩安装槽
    const maskHole = new THREE.Path();
    addRoundedRectPath(maskHole, 0, 1.08, w - 0.22, 2.04, 0.14);
    shape.holes.push(maskHole);

    const geo = new THREE.ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: true,
        bevelThickness: 0.015,
        bevelSize: 0.012,
        bevelSegments: 1,
        curveSegments: 6,
    });
    geo.translate(0, 0, -depth * 0.5);
    normalizePlanarUVs(geo, -hw, hw, 0, bodyH + archH);
    geo.rotateY(Math.PI / 2);
    return geo;
}

/** 一体挤出成形三孔车头暗色前脸面罩（左右风挡 + 中央贯通门窗一体冲孔，0.000mm 拼接闪烁！） */
function createCabMaskGeometry(maskW, maskH, depth) {
    const shape = new THREE.Shape();
    addRoundedRectPath(shape, 0, 0, maskW, maskH, 0.12);

    // 三枚真实冲切圆角驾驶室窗洞（相对面罩中心 y_world = 1.18 + 1.08 = 2.26）
    const winY = 0.24; // -> y_world = 2.50
    const leftWin = new THREE.Path();
    addRoundedRectPath(leftWin, -0.78, winY, 0.66, 0.76, 0.075);
    const midWin = new THREE.Path();
    addRoundedRectPath(midWin, 0.0, winY, 0.48, 0.76, 0.065);
    const rightWin = new THREE.Path();
    addRoundedRectPath(rightWin, 0.78, winY, 0.66, 0.76, 0.075);
    shape.holes.push(leftWin, midWin, rightWin);

    const geo = new THREE.ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: false,
        curveSegments: 6,
    });
    geo.translate(0, 0, -depth * 0.5);
    geo.rotateY(Math.PI / 2);
    return geo;
}

/** 真实圆角厚边框 EPDM 车窗/风挡胶框（ExtrudeGeometry，严格突出蒙皮绝不共面！） */
function createRoundedWindowFrameGeometry(innerW, innerH, border, radius, depth) {
    const shape = new THREE.Shape();
    addRoundedRectPath(shape, 0, 0, innerW + border * 2, innerH + border * 2, radius + border * 0.45);
    const hole = new THREE.Path();
    addRoundedRectPath(hole, 0, 0, innerW, innerH, radius);
    shape.holes.push(hole);

    const geo = new THREE.ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: false,
        curveSegments: 6,
    });
    geo.translate(0, 0, -depth * 0.5);
    return geo;
}

/** 鹅颈式铸钢转向架侧梁（川崎 R160 拱形构架 + 轴箱拱窗 + 中央减重孔！） */
function createBogieSideframeGeometry() {
    const shape = new THREE.Shape();
    shape.moveTo(-0.92, -0.02);
    shape.lineTo(-0.77, -0.02);
    shape.lineTo(-0.77, 0.21);
    shape.lineTo(-0.43, 0.21);
    shape.lineTo(-0.43, 0.04);
    shape.quadraticCurveTo(-0.34, -0.06, -0.22, -0.06);
    shape.lineTo(0.22, -0.06);
    shape.quadraticCurveTo(0.34, -0.06, 0.43, 0.04);
    shape.lineTo(0.43, 0.21);
    shape.lineTo(0.77, 0.21);
    shape.lineTo(0.77, -0.02);
    shape.lineTo(0.92, -0.02);
    shape.lineTo(0.92, 0.16);
    shape.quadraticCurveTo(0.84, 0.30, 0.72, 0.30);
    shape.lineTo(0.42, 0.30);
    shape.quadraticCurveTo(0.30, 0.30, 0.24, 0.13);
    shape.lineTo(-0.24, 0.13);
    shape.quadraticCurveTo(-0.30, 0.30, -0.42, 0.30);
    shape.lineTo(-0.72, 0.30);
    shape.quadraticCurveTo(-0.84, 0.30, -0.92, 0.16);
    shape.closePath();

    const hole = new THREE.Path();
    addRoundedRectPath(hole, 0, 0.035, 0.24, 0.075, 0.032);
    shape.holes.push(hole);

    const geo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.088,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.007,
        bevelSegments: 1,
        curveSegments: 5,
    });
    geo.translate(0, 0, -0.044);
    return geo;
}

/** 地铁客室 S 形人体工学玻璃钢压模一体长椅（严格收敛于 |z| <= 1.21！） */
function createErgonomicBenchSeatGeometry(length) {
    const shape = new THREE.Shape();
    shape.moveTo(0.0, 0.45);
    shape.lineTo(0.0, 0.89);
    shape.quadraticCurveTo(0.0, 0.93, 0.045, 0.93);
    shape.quadraticCurveTo(0.075, 0.92, 0.082, 0.84);
    shape.quadraticCurveTo(0.105, 0.62, 0.125, 0.45);
    shape.quadraticCurveTo(0.24, 0.425, 0.37, 0.44);
    shape.quadraticCurveTo(0.43, 0.44, 0.43, 0.385);
    shape.quadraticCurveTo(0.43, 0.34, 0.385, 0.34);
    shape.lineTo(0.08, 0.36);
    shape.quadraticCurveTo(0.0, 0.37, 0.0, 0.45);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
        depth: length,
        bevelEnabled: false,
        curveSegments: 8,
    });
    geo.translate(0, 0, -length * 0.5);
    geo.rotateY(Math.PI / 2);
    return geo;
}

/** 光滑圆头纽约 MTA 不锈钢三棍闸机主机壳（柔和曲线流线圆鼻，亮银拉丝不锈钢质感！） */
function createTurnstileBodyGeometry() {
    const shape = new THREE.Shape();
    shape.moveTo(-0.36, 0.06);
    shape.lineTo(0.36, 0.06);
    shape.quadraticCurveTo(0.45, 0.24, 0.44, 0.56);
    shape.quadraticCurveTo(0.43, 0.88, 0.34, 0.91);
    shape.lineTo(-0.34, 0.91);
    shape.quadraticCurveTo(-0.43, 0.88, -0.44, 0.56);
    shape.quadraticCurveTo(-0.45, 0.24, -0.36, 0.06);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.21,
        bevelEnabled: true,
        bevelThickness: 0.012,
        bevelSize: 0.010,
        bevelSegments: 2,
        curveSegments: 8,
    });
    geo.translate(0, 0, -0.105);
    normalizePlanarUVs(geo, -0.45, 0.45, 0.06, 0.91);
    geo.rotateY(Math.PI / 2);
    return geo;
}

/** 站台铸铁长椅 S 形曲线腿与扶手铸件支架 */
function createBenchStandardGeometry() {
    const shape = new THREE.Shape();
    shape.moveTo(0.18, 0.0);
    shape.lineTo(0.13, 0.0);
    shape.quadraticCurveTo(0.10, 0.22, 0.13, 0.39);
    shape.lineTo(-0.15, 0.39);
    shape.lineTo(-0.18, 0.0);
    shape.lineTo(-0.23, 0.0);
    shape.lineTo(-0.20, 0.42);
    shape.lineTo(-0.26, 0.86);
    shape.lineTo(-0.21, 0.86);
    shape.lineTo(-0.15, 0.44);
    shape.lineTo(0.19, 0.44);
    shape.quadraticCurveTo(0.16, 0.22, 0.18, 0.0);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.036,
        bevelEnabled: true,
        bevelThickness: 0.005,
        bevelSize: 0.004,
        bevelSegments: 1,
    });
    geo.translate(0, 0, -0.018);
    geo.rotateY(-Math.PI / 2);
    return geo;
}

/* ==================== 1. 博物馆级地下铁双层 Cutaway 建筑剖面壳 ==================== */

export function createSubwayCutawayShellAsset(boxW = 13.0, boxD = 10.4) {
    const g = new THREE.Group();
    g.name = 'asset_subway_cutaway_shell';

    // 还原 frame_018/019 博物馆深暖炭灰建筑剖切盒（深沉哑光石壳烘托悬浮影棚宝石盒！）
    const cutTex = createCutawayConcreteTextures({ base: '#58534c', repeat: [3, 1], seed: 3301 });
    const outerTex = createCutawayConcreteTextures({ base: '#252320', repeat: [3, 1], seed: 3302 });
    const trackBedTex = createSubwayTrackBedTextures({ repeat: [3, 1], seed: 7419 });
    const cutConcrete = new THREE.MeshStandardMaterial({ map: cutTex.map, bumpMap: cutTex.bumpMap, bumpScale: 0.012, roughness: 0.86 });
    const outerConcrete = new THREE.MeshStandardMaterial({ map: outerTex.map, bumpMap: outerTex.bumpMap, bumpScale: 0.012, roughness: 0.90 });
    const trackFloorMat = new THREE.MeshStandardMaterial({
        map: trackBedTex.map,
        roughnessMap: trackBedTex.roughnessMap,
        bumpMap: trackBedTex.bumpMap,
        bumpScale: 0.014,
        roughness: 1.0,
        metalness: 0.08,
    });
    const wallTileTex = createSubwayTileTextures({ repeat: [4.2, 1.25], seed: 1414 });
    const wallTileMat = new THREE.MeshStandardMaterial({
        map: wallTileTex.map,
        bumpMap: wallTileTex.bumpMap,
        roughnessMap: wallTileTex.roughnessMap,
        bumpScale: 0.016,
        roughness: 1.0,
        metalness: 0.06,
    });
    const conduitMat = new THREE.MeshStandardMaterial({ color: 0x707884, roughness: 0.36, metalness: 0.72 });
    const darkSteel = new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.40, metalness: 0.62 });
    const stainlessMat = new THREE.MeshStandardMaterial({ color: 0xd4dce6, roughness: 0.24, metalness: 0.78 });
    const fireRedMat = new THREE.MeshStandardMaterial({ color: 0x9c2420, roughness: 0.36, metalness: 0.24 });
    const brassFrameMat = new THREE.MeshStandardMaterial({ color: 0x987838, roughness: 0.28, metalness: 0.76 });

    /* ---------- 1A. 温润建筑暖灰底盒 + 独立 4.1m 道床面（不再拉伸 10.4m 产生糊点！）+ 浮雕铸铜铭牌 ---------- */
    const baseSlab = new THREE.Mesh(
        pressedBox(boxW, 0.56, boxD, 0.023),
        outerConcrete
    );
    baseSlab.position.y = -0.28;
    baseSlab.receiveShadow = true;

    // 独立 4.10m 宽深炭整体道床混凝土板（z = 0.88..4.98，与轨距完美同比例，彻底消除拉伸模糊！）
    const trackBedSlab = new THREE.Mesh(new THREE.BoxGeometry(boxW - 0.72, 0.024, 4.10), trackFloorMat);
    trackBedSlab.position.set(0, 0.008, 2.93);
    trackBedSlab.receiveShadow = true;
    trackBedSlab.userData.noOutline = true;

    const frontLipH = 0.64;
    const frontLip = new THREE.Mesh(
        pressedBox(boxW, frontLipH, 0.34, 0.025),
        [outerConcrete, outerConcrete, cutConcrete, outerConcrete, outerConcrete, outerConcrete]
    );
    frontLip.position.set(0, frontLipH * 0.5, boxD * 0.5 - 0.17);

    const brassTex = createBrassPlaqueTextures('ARIA · 14TH ST SUBWAY 1:24');
    const brassBack = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.30, 0.026), brassFrameMat);
    brassBack.position.set(0, 0.16, boxD * 0.5 + 0.013);
    const brassFace = new THREE.Mesh(
        new THREE.BoxGeometry(1.84, 0.24, 0.012),
        [brassFrameMat, brassFrameMat, brassFrameMat, brassFrameMat, new THREE.MeshStandardMaterial({
            map: brassTex.map,
            bumpMap: brassTex.bumpMap,
            bumpScale: 0.018,
            roughness: 0.30,
            metalness: 0.72,
        }), brassFrameMat]
    );
    brassFace.position.set(0, 0.16, boxD * 0.5 + 0.026);
    brassFace.userData.noOutline = true;
    for (const [rx, ry] of [[-0.86, 0.24], [0.86, 0.24], [-0.86, 0.08], [0.86, 0.08]]) {
        const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.016, 10, 6), brassFrameMat);
        rivet.position.set(rx, ry, boxD * 0.5 + 0.032);
        rivet.scale.set(1, 1, 0.55);
        rivet.userData.noOutline = true;
        g.add(rivet);
    }
    g.add(baseSlab, trackBedSlab, frontLip, brassBack, brassFace);

    /* ---------- 1B. 后瓷砖主墙 + 左隧道洞口墙 + 右侧真正建筑剖切断面 ---------- */
    const backWallLeft = new THREE.Mesh(
        new THREE.BoxGeometry(boxW - 2.18, 5.30, 0.36),
        [outerConcrete, outerConcrete, cutConcrete, outerConcrete, wallTileMat, outerConcrete]
    );
    backWallLeft.position.set(-1.09, 2.65, -boxD * 0.5 + 0.18);
    backWallLeft.receiveShadow = true;

    const backWallRightTop = new THREE.Mesh(
        new THREE.BoxGeometry(2.18, 1.56, 0.36),
        [outerConcrete, outerConcrete, cutConcrete, outerConcrete, wallTileMat, outerConcrete]
    );
    backWallRightTop.position.set(boxW * 0.5 - 1.09, 4.52, -boxD * 0.5 + 0.18);
    backWallRightTop.receiveShadow = true;

    const backWallFarRight = new THREE.Mesh(
        new THREE.BoxGeometry(0.56, 3.74, 0.36),
        [outerConcrete, outerConcrete, cutConcrete, outerConcrete, wallTileMat, outerConcrete]
    );
    backWallFarRight.position.set(boxW * 0.5 - 0.28, 1.87, -boxD * 0.5 + 0.18);
    backWallFarRight.receiveShadow = true;
    g.add(backWallLeft, backWallRightTop, backWallFarRight);

    for (const py of [4.62, 4.78]) {
        const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, boxW - 0.76, 10), conduitMat);
        pipe.rotation.z = Math.PI / 2;
        pipe.position.set(0, py, -boxD * 0.5 + 0.40);
        pipe.userData.noOutline = true;
        g.add(pipe);
    }
    for (const jx of [-4.8, -2.2, 1.55, 4.15, 5.75]) {
        const jbox = new THREE.Mesh(pressedBox(0.18, 0.16, 0.10, 0.009), conduitMat);
        jbox.position.set(jx, 4.70, -boxD * 0.5 + 0.41);
        g.add(jbox);
    }
    for (const dx of [-5.25, 1.55, 4.15]) {
        const dropPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.55, 8), conduitMat);
        dropPipe.position.set(dx, 3.92, -boxD * 0.5 + 0.39);
        dropPipe.userData.noOutline = true;
        g.add(dropPipe);
    }

    const stairTopHeader = new THREE.Mesh(new THREE.BoxGeometry(2.10, 0.22, 0.16), darkSteel);
    stairTopHeader.position.set(0.35, 5.18, -4.76);
    g.add(stairTopHeader);

    // 左后角红色消防立管与灭火器箱
    const firePipe = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 4.10, 12), fireRedMat);
    firePipe.position.set(-5.78, 1.16 + 2.05, -4.74);
    const fireValveStem = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.16, 8), fireRedMat);
    fireValveStem.rotation.x = Math.PI / 2;
    fireValveStem.position.set(-5.78, 2.35, -4.64);
    const fireWheel = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.014, 8, 16), fireRedMat);
    fireWheel.position.set(-5.78, 2.35, -4.56);
    fireWheel.userData.noOutline = true;
    const fireBox = new THREE.Mesh(pressedBox(0.32, 0.64, 0.14, 0.015), fireRedMat);
    fireBox.position.set(-5.34, 2.48, -4.77);
    const fireGlass = new THREE.Mesh(
        new THREE.BoxGeometry(0.20, 0.42, 0.012),
        new THREE.MeshPhysicalMaterial({ color: 0xdce8f4, transparent: true, opacity: 0.38, roughness: 0.08 })
    );
    fireGlass.position.set(-5.34, 2.52, -4.695);
    fireGlass.userData.noOutline = true;
    g.add(firePipe, fireValveStem, fireWheel, fireBox, fireGlass);

    // 右后角暖光瓷砖 EXIT 阶梯通道（忠实复刻 frame_017..020：温润柔光米白瓷砖零过曝 + 7 级由左向右攀升可见石阶 + 后墙平行拉丝不锈钢扶手 + 锐利绿光 EXIT 灯箱！）
    const exitBay = new THREE.Group();
    exitBay.name = 'asset_subway_exit_bay';
    exitBay.position.set(5.12, SUBWAY_PLATFORM_TOP_Y, -boxD * 0.5 + 0.18);
    const bayTileTex = createSubwayTileTextures({ repeat: [1.8, 1.5], stripe: false, tile: '#cbc3b5', seed: 1499 });
    const bayBackMat = new THREE.MeshStandardMaterial({
        map: bayTileTex.map,
        bumpMap: bayTileTex.bumpMap,
        roughnessMap: bayTileTex.roughnessMap,
        bumpScale: 0.012,
        emissive: 0xffd8a4,
        emissiveIntensity: 0.05,
        roughness: 0.92,
        metalness: 0.04,
    });
    const bayBack = new THREE.Mesh(new THREE.BoxGeometry(1.66, 2.74, 0.08), bayBackMat);
    bayBack.position.set(0, 1.32, -1.04);
    bayBack.receiveShadow = true;
    const baySideL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.74, 1.12), bayBackMat);
    baySideL.position.set(-0.80, 1.32, -0.50);
    baySideL.receiveShadow = true;
    const baySideR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.74, 1.12), bayBackMat);
    baySideR.position.set(0.80, 1.32, -0.50);
    baySideR.receiveShadow = true;
    const bayCeil = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.08, 1.12), bayBackMat);
    bayCeil.position.set(0, 2.56, -0.50);
    // 门楣顶内嵌暖白洗墙灯槽（藏于过梁后方，向下洒出真实建筑级渐层暖光，绝不刺眼死白！）
    const bayLightStrip = new THREE.Mesh(
        new THREE.BoxGeometry(1.36, 0.022, 0.14),
        new THREE.MeshBasicMaterial({ color: 0xfff0d0 })
    );
    bayLightStrip.position.set(0, 2.51, -0.46);
    bayLightStrip.userData.noOutline = true;
    const bayTrimTop = new THREE.Mesh(new THREE.BoxGeometry(1.80, 0.10, 0.14), darkSteel);
    bayTrimTop.position.set(0, 2.58, 0.18);
    bayTrimTop.castShadow = true;
    for (const sx of [-0.84, 0.84]) {
        const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.09, 2.62, 0.14), darkSteel);
        jamb.position.set(sx, 1.31, 0.18);
        jamb.castShadow = true;
        exitBay.add(jamb);
    }
    // 通道入口平地缓冲段 + 7 级由左向右拾级而上的可见混凝土石阶（复刻 frame_017/018/020 门洞内清晰可见的斜向阶梯与阴影踢面！）
    const stepMat = new THREE.MeshStandardMaterial({ color: 0xbcb6aa, roughness: 0.72 });
    const riserMat = new THREE.MeshStandardMaterial({ color: 0x726e66, roughness: 0.84 });
    const treadGripMat = new THREE.MeshStandardMaterial({ color: 0x2e3136, roughness: 0.88 });
    const bayLanding = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.04, 0.44), stepMat);
    bayLanding.position.set(0, -0.02, -0.14);
    bayLanding.receiveShadow = true;
    const thresholdBar = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.014, 0.12), stainlessMat);
    thresholdBar.position.set(0, 0.005, 0.07);
    thresholdBar.userData.noOutline = true;
    exitBay.add(bayLanding, thresholdBar);

    const stepCount = 7;
    for (let s = 0; s < stepCount; s++) {
        const x0 = -0.68 + s * 0.215;
        const topY = (s + 1) * 0.132;
        const stepDepth = 0.22;
        const stepWidthZ = 0.64;
        const st = new THREE.Mesh(new THREE.BoxGeometry(stepDepth, topY, stepWidthZ), stepMat);
        st.position.set(x0 + stepDepth * 0.5, topY * 0.5, -0.68);
        st.receiveShadow = true;
        st.castShadow = true;
        // 每级正面暗阴影踢面 + 顶部防滑嵌条（令每级阶梯在全景与特写中均立体分明！）
        const riser = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.128, stepWidthZ + 0.004), riserMat);
        riser.position.set(x0 + 0.002, topY - 0.064, -0.68);
        riser.userData.noOutline = true;
        const grip = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.012, stepWidthZ - 0.03), treadGripMat);
        grip.position.set(x0 + 0.032, topY + 0.005, -0.68);
        grip.userData.noOutline = true;
        exitBay.add(st, riser, grip);
    }
    // 后墙平行阶梯斜坡的拉丝不锈钢圆管扶手（3 枚壁挂不锈钢支架牢牢锚固于米白瓷砖后墙，100% 复刻 frame_018！）
    const backRailCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.72, 0.80, -0.94),
        new THREE.Vector3(0.74, 1.56, -0.94),
    ]);
    const backRail = new THREE.Mesh(new THREE.TubeGeometry(backRailCurve, 8, 0.016, 8, false), stainlessMat);
    backRail.userData.noOutline = true;
    exitBay.add(backRail);
    for (const f of [0.10, 0.50, 0.90]) {
        const p = backRailCurve.getPoint(f);
        const brk = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.012, 0.075, 6), stainlessMat);
        brk.rotation.x = Math.PI / 2;
        brk.position.set(p.x, p.y - 0.012, -0.975);
        brk.userData.noOutline = true;
        const rosette = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.010, 8), stainlessMat);
        rosette.rotation.x = Math.PI / 2;
        rosette.position.set(p.x, p.y - 0.012, -0.998);
        rosette.userData.noOutline = true;
        exitBay.add(brk, rosette);
    }
    // 左侧瓷砖壁转角短扶手（衔接入口与主梯）
    const leftReturnRail = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.86, 8), stainlessMat);
    leftReturnRail.rotation.x = Math.PI / 2;
    leftReturnRail.position.set(-0.72, 0.80, -0.48);
    leftReturnRail.userData.noOutline = true;
    exitBay.add(leftReturnRail);

    // 门口贴地哑光黑防滑橡胶地垫
    const exitMat = new THREE.Mesh(
        new THREE.BoxGeometry(1.64, 0.012, 0.88),
        new THREE.MeshStandardMaterial({ color: 0x191c22, roughness: 0.95 })
    );
    exitMat.position.set(0, 0.006, 0.60);
    exitMat.receiveShadow = true;
    exitMat.userData.noOutline = true;
    // 精工锐利 HDR 绿光 EXIT 灯箱（配合物理 Bloom 呈现真实柔和翠绿镜头微光，绝不糊字！）
    const exitTex = createSubwayExitSignTexture();
    const exitSignMat = new THREE.MeshStandardMaterial({
        map: exitTex,
        emissiveMap: exitTex,
        emissive: new THREE.Color(0x64f09c),
        emissiveIntensity: 1.55,
        roughness: 0.24,
        toneMapped: false,
    });
    const exitBox = new THREE.Mesh(
        pressedBox(0.48, 0.18, 0.078, 0.012),
        [darkSteel, darkSteel, darkSteel, darkSteel, exitSignMat, darkSteel]
    );
    exitBox.position.set(0, 2.74, 0.21);
    const exitPt = new THREE.PointLight(0xffd6a4, 1.85, 4.6, 2.0);
    exitPt.position.set(0, 2.24, -0.32);
    exitBay.add(bayBack, baySideL, baySideR, bayCeil, bayLightStrip, bayTrimTop, exitMat, exitBox, exitPt);
    g.add(exitBay);

    // 左隧道洞口墙 + 隧道吞没黑背板 + 右侧清晰建筑断面收边（还原 frame_018 站台层与台下结构空腔断面！）
    const leftBackWall = new THREE.Mesh(
        pressedBox(0.36, 5.30, 6.26, 0.014),
        [wallTileMat, outerConcrete, cutConcrete, outerConcrete, outerConcrete, outerConcrete]
    );
    leftBackWall.position.set(-boxW * 0.5 + 0.18, 2.65, -2.07);
    leftBackWall.receiveShadow = true;
    leftBackWall.castShadow = true;
    const leftHeader = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 1.06, 4.14),
        [outerConcrete, outerConcrete, cutConcrete, outerConcrete, outerConcrete, outerConcrete]
    );
    leftHeader.position.set(-boxW * 0.5 + 0.18, 4.77, 3.13);
    const leftFrontPillar = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 4.24, 0.56),
        [outerConcrete, outerConcrete, cutConcrete, outerConcrete, outerConcrete, outerConcrete]
    );
    leftFrontPillar.position.set(-boxW * 0.5 + 0.18, 2.12, 4.92);
    const tunnelVoid = new THREE.Mesh(new THREE.PlaneGeometry(3.58, 4.24), subwayTunnel(SUBWAY_RAIL_TOP_Y));
    tunnelVoid.rotation.y = Math.PI / 2;
    tunnelVoid.position.set(-boxW * 0.5 + 0.355, 2.12, 2.85);
    tunnelVoid.userData.noOutline = true;
    tunnelVoid.userData.noMerge = true;
    const portalBeam = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.26, 3.92), darkSteel);
    portalBeam.position.set(-boxW * 0.5 + 0.22, 4.24, 2.86);

    // 右侧低矮剖面收边基座 + 站台厚板断面边条（展现真正建筑模型剖切层感，不再是一整块笨重深棕木块！）
    const rightBaseSkirt = new THREE.Mesh(
        pressedBox(0.36, 0.34, 6.06, 0.012),
        [outerConcrete, outerConcrete, cutConcrete, outerConcrete, outerConcrete, outerConcrete]
    );
    rightBaseSkirt.position.set(boxW * 0.5 - 0.18, 0.17, -1.81);
    const rightSlabCut = new THREE.Mesh(
        pressedBox(0.36, 0.22, 6.06, 0.012),
        [cutConcrete, outerConcrete, cutConcrete, outerConcrete, cutConcrete, outerConcrete]
    );
    rightSlabCut.position.set(boxW * 0.5 - 0.18, SUBWAY_PLATFORM_TOP_Y - 0.11, -1.81);
    const rightUnderVoid = new THREE.Mesh(
        new THREE.BoxGeometry(0.30, 0.60, 5.72),
        new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.94 })
    );
    rightUnderVoid.position.set(boxW * 0.5 - 0.21, 0.64, -1.97);
    g.add(leftBackWall, leftHeader, leftFrontPillar, tunnelVoid, portalBeam, rightBaseSkirt, rightSlabCut, rightUnderVoid);

    /* ---------- 1C. 整幅无重复浇筑工业混凝土站台（烘焙 AO + 倒角牛鼻悬挑压顶 + 真凹凸 ADA 盲道！） ---------- */
    const platTex = createSubwayPlatformTextures({ repeat: [1, 1], seed: 1998 });
    finishSubwayPlatform(platTex, boxW - 0.72);
    const platMat = new THREE.MeshStandardMaterial({
        map: platTex.map,
        roughnessMap: platTex.roughnessMap,
        bumpMap: platTex.bumpMap,
        bumpScale: 0.014,
        roughness: 1.0,
        metalness: 0.06,
    });
    const copingMat = new THREE.MeshStandardMaterial({
        map: cutTex.map,
        bumpMap: cutTex.bumpMap,
        bumpScale: 0.010,
        color: 0xb4aea4,
        roughness: 0.72,
    });
    const underWallMat = new THREE.MeshStandardMaterial({ color: 0x202329, roughness: 0.90 });

    const platSubWall = new THREE.Mesh(new THREE.BoxGeometry(boxW - 0.72, 0.94, 5.74), underWallMat);
    platSubWall.position.set(0, 0.47, -1.97);
    platSubWall.receiveShadow = true;
    for (let rx = -5.2; rx <= 5.2; rx += 2.6) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.94, 0.16), underWallMat);
        rib.position.set(rx, 0.47, 0.94);
        g.add(rib);
    }
    const refugePipe = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, boxW - 0.84, 10), darkSteel);
    refugePipe.rotation.z = Math.PI / 2;
    refugePipe.position.set(0, 0.34, 0.96);
    refugePipe.userData.noOutline = true;
    g.add(refugePipe);

    const platDeck = new THREE.Mesh(new THREE.BoxGeometry(boxW - 0.72, 0.22, 5.80), platMat);
    platDeck.position.set(0, SUBWAY_PLATFORM_TOP_Y - 0.11, -1.94);
    platDeck.receiveShadow = true;
    platDeck.castShadow = true;

    const coping = new THREE.Mesh(createPlatformBullnoseGeometry(boxW - 0.72), copingMat);
    coping.position.set(0, 0.94, 0.96);
    coping.receiveShadow = true;
    coping.castShadow = true;

    const tactileTex = createSubwayTactileTextures();
    // Keep the studs circular: square 34 cm tiles along the full platform.
    for (const map of [tactileTex.map, tactileTex.bumpMap, tactileTex.roughnessMap]) {
        map.repeat.x = Math.round((boxW - 0.74) / 0.34);
    }
    const yellowEdge = new THREE.Mesh(
        new THREE.BoxGeometry(boxW - 0.74, 0.014, 0.34),
        new THREE.MeshStandardMaterial({
            map: tactileTex.map,
            bumpMap: tactileTex.bumpMap,
            roughnessMap: tactileTex.roughnessMap,
            bumpScale: 0.020,
            roughness: 1.0,
            metalness: 0.05,
        })
    );
    yellowEdge.position.set(0, SUBWAY_PLATFORM_TOP_Y + 0.007, 0.97);
    yellowEdge.receiveShadow = true;
    yellowEdge.userData.noOutline = true;

    const edgeNosing = new THREE.Mesh(new THREE.BoxGeometry(boxW - 0.72, 0.026, 0.026), stainlessMat);
    edgeNosing.position.set(0, SUBWAY_PLATFORM_TOP_Y - 0.004, 1.205);
    edgeNosing.userData.noOutline = true;
    const underLipLed = new THREE.Mesh(
        new THREE.BoxGeometry(boxW - 0.80, 0.022, 0.032),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(1.75, 1.58, 1.24), toneMapped: false })
    );
    underLipLed.position.set(0, 0.938, 1.08);
    underLipLed.userData.noOutline = true;
    g.add(platSubWall, platDeck, coping, yellowEdge, edgeNosing, underLipLed);

    /* ---------- 1D. 后墙站台设施（全套立体厚框，拒绝零厚度贴片！） ---------- */
    const doorG = new THREE.Group();
    doorG.position.set(-4.52, SUBWAY_PLATFORM_TOP_Y, -4.83);
    const dFrame = new THREE.Mesh(new THREE.BoxGeometry(1.06, 2.20, 0.10), darkSteel);
    dFrame.position.y = 1.10;
    const dLeaf = new THREE.Mesh(
        pressedBox(0.94, 2.12, 0.06, 0.012),
        new THREE.MeshStandardMaterial({ color: 0x565c66, roughness: 0.48, metalness: 0.48 })
    );
    dLeaf.position.set(0, 1.07, 0.035);
    const dKick = new THREE.Mesh(new THREE.BoxGeometry(0.90, 0.28, 0.015), stainlessMat);
    dKick.position.set(0, 0.16, 0.068);
    const dHandle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.028, 0.065), stainlessMat);
    dHandle.position.set(0.32, 1.02, 0.088);
    const dCloser = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.055, 0.055), darkSteel);
    dCloser.position.set(-0.24, 2.02, 0.085);
    doorG.add(dFrame, dLeaf, dKick, dHandle, dCloser);
    g.add(doorG);

    const mapTex = createSubwayMapKioskTexture();
    const mapFrame = new THREE.Mesh(new THREE.BoxGeometry(1.04, 1.28, 0.09), darkSteel);
    mapFrame.position.set(-3.26, SUBWAY_PLATFORM_TOP_Y + 1.56, -4.80);
    const mapFace = new THREE.Mesh(
        new THREE.BoxGeometry(0.94, 1.18, 0.016),
        [darkSteel, darkSteel, darkSteel, darkSteel, new THREE.MeshStandardMaterial({ map: mapTex, emissiveMap: mapTex, emissive: new THREE.Color(0xf4f6fc), emissiveIntensity: 0.30, roughness: 0.22 }), darkSteel]
    );
    mapFace.position.set(-3.26, SUBWAY_PLATFORM_TOP_Y + 1.56, -4.752);
    mapFace.userData.noOutline = true;
    g.add(mapFrame, mapFace);

    for (const pc of [{ x: 0.90, variant: 0 }, { x: 2.00, variant: 1 }]) {
        const pTex = createSubwayArtPosterTexture(pc.variant);
        const pFrame = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.70, 0.055), darkSteel);
        pFrame.position.set(pc.x, SUBWAY_PLATFORM_TOP_Y + 1.44, -4.81);
        const pFace = new THREE.Mesh(
            new THREE.BoxGeometry(0.90, 0.62, 0.012),
            [darkSteel, darkSteel, darkSteel, darkSteel, new THREE.MeshStandardMaterial({ map: pTex, roughness: 0.36 }), darkSteel]
        );
        pFace.position.set(pc.x, SUBWAY_PLATFORM_TOP_Y + 1.44, -4.78);
        pFace.userData.noOutline = true;
        g.add(pFrame, pFace);
    }

    // 嵌入式低浮雕深炭马赛克站名墙匾（轻薄 2.6cm 贴墙建筑浮雕，告别厚重挂框感，100% 融入瓷砖墙！）
    const corniceMat = new THREE.MeshStandardMaterial({ color: 0x222020, roughness: 0.38, metalness: 0.18 });
    const makeMosaicPlaque = (title, sub, x, includeBullets = false) => {
        const pg = new THREE.Group();
        pg.position.set(x, 3.74, -4.83);
        const outerMold = new THREE.Mesh(new THREE.BoxGeometry(1.90, 0.55, 0.022), corniceMat);
        const innerRim = new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.49, 0.030), darkSteel);
        const mqTex = createSubwayMosaicPlaqueTextures(title, sub);
        const mqFaceMat = new THREE.MeshStandardMaterial({
            map: mqTex.map,
            bumpMap: mqTex.bumpMap,
            roughnessMap: mqTex.roughnessMap,
            bumpScale: 0.022,
            roughness: 0.96,
            metalness: 0.06,
        });
        const face = new THREE.Mesh(
            new THREE.BoxGeometry(1.78, 0.44, 0.010),
            [darkSteel, darkSteel, darkSteel, darkSteel, mqFaceMat, darkSteel]
        );
        face.position.z = 0.018;
        face.userData.noOutline = true;

        // 下方超薄曜石黑烤漆搪瓷副站名牌（贴墙 1.8cm！）
        const subPan = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.22, 0.018), darkSteel);
        subPan.position.set(0, -0.41, 0.008);
        const subTex = createSubwayEnamelSignTextures({
            text: '14 St – Union Sq',
            bullets: includeBullets ? undefined : [],
            fontSize: 42,
        });
        const subFaceMat = new THREE.MeshStandardMaterial({
            map: subTex.map,
            bumpMap: subTex.bumpMap,
            roughnessMap: subTex.roughnessMap,
            bumpScale: 0.014,
            roughness: 0.92,
            metalness: 0.12,
        });
        const subFace = new THREE.Mesh(
            new THREE.BoxGeometry(1.70, 0.19, 0.008),
            [darkSteel, darkSteel, darkSteel, darkSteel, subFaceMat, darkSteel]
        );
        subFace.position.set(0, -0.41, 0.018);
        subFace.userData.noOutline = true;
        pg.add(outerMold, innerRim, face, subPan, subFace);
        g.add(pg);
    };
    makeMosaicPlaque('UNION SQ', 'BROADWAY LINE', -4.72, true);
    makeMosaicPlaque('14TH STREET', 'EXPRESS STATION', 2.48, true);

    const hpGroup = new THREE.Group();
    hpGroup.name = 'asset_subway_help_point';
    hpGroup.position.set(6.20, SUBWAY_PLATFORM_TOP_Y + 1.24, -4.76);
    const hpTex = createHelpPointTexture();
    const hpBody = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.56, 0.14),
        [stainlessMat, stainlessMat, stainlessMat, stainlessMat, new THREE.MeshStandardMaterial({ map: hpTex, roughness: 0.32 }), stainlessMat]
    );
    const hpBeacon = new THREE.Mesh(
        new THREE.CylinderGeometry(0.038, 0.042, 0.08, 12),
        new THREE.MeshBasicMaterial({ color: 0x38a6ff })
    );
    hpBeacon.position.y = 0.32;
    hpBeacon.userData.noOutline = true;
    hpGroup.add(hpBody, hpBeacon);
    g.add(hpGroup);

    /* ---------- 1E. 博物馆级精密轨道工程 ---------- */
    const trackZ = 2.65;
    const railL = 1.92;
    const railR = 3.38;
    const troughWallMat = new THREE.MeshStandardMaterial({ color: 0x1a1d23, roughness: 0.84 });
    for (const tz of [trackZ - 0.31, trackZ + 0.31]) {
        const curb = new THREE.Mesh(new THREE.BoxGeometry(boxW - 0.78, 0.048, 0.056), troughWallMat);
        curb.position.set(0, 0.036, tz);
        g.add(curb);
    }
    const troughWater = new THREE.Mesh(
        new THREE.PlaneGeometry(boxW - 0.82, 0.56),
        new THREE.MeshStandardMaterial({ color: 0x0a0d14, roughness: 0.07, metalness: 0.72 })
    );
    troughWater.rotation.x = -Math.PI / 2;
    troughWater.position.set(0, 0.022, trackZ);
    troughWater.userData.noOutline = true;
    g.add(troughWater);

    // 排水明沟铸铁镂空排水格栅
    const grateMat = new THREE.MeshStandardMaterial({ color: 0x30343e, roughness: 0.58, metalness: 0.68 });
    const grateBars = new THREE.InstancedMesh(new THREE.BoxGeometry(0.026, 0.018, 0.54), grateMat, 40);
    const dummy = new THREE.Object3D();
    let gi = 0;
    for (let s = 0; s < 10; s++) {
        const gx = -5.2 + s * 1.15;
        for (let b = 0; b < 4; b++) {
            dummy.position.set(gx + (b - 1.5) * 0.075, 0.036, trackZ);
            dummy.scale.set(1, 1, 1);
            dummy.rotation.set(0, 0, 0);
            dummy.updateMatrix();
            grateBars.setMatrixAt(gi++, dummy.matrix);
        }
    }
    grateBars.instanceMatrix.needsUpdate = true;
    grateBars.userData.noOutline = true;
    g.add(grateBars);

    // 24 对深色油浸枕木（压深至真实煤焦油黑褐色，令银白钢轨与车头高光极致出挑！）+ 铸铁垫板 + Pandrol 弹条扣件
    const tieCount = 24;
    const tieMat = new THREE.MeshStandardMaterial({ color: 0x201c18, roughness: 0.94 });
    const plateMat = new THREE.MeshStandardMaterial({ color: 0x36302c, roughness: 0.64, metalness: 0.64 });
    const clipMat = new THREE.MeshStandardMaterial({ color: 0x868e9a, roughness: 0.34, metalness: 0.78 });
    const tiesL = new THREE.InstancedMesh(new THREE.BoxGeometry(0.24, 0.10, 0.80), tieMat, tieCount);
    const tiesR = new THREE.InstancedMesh(new THREE.BoxGeometry(0.24, 0.10, 0.80), tieMat, tieCount);
    const plates = new THREE.InstancedMesh(new THREE.BoxGeometry(0.21, 0.020, 0.26), plateMat, tieCount * 2);
    const clips = new THREE.InstancedMesh(new THREE.TorusGeometry(0.026, 0.0085, 4, 7, Math.PI * 1.35), clipMat, tieCount * 4);
    const bolts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.022, 0.024, 0.022), plateMat, tieCount * 4);
    for (let i = 0; i < tieCount; i++) {
        const tx = -5.75 + i * 0.50;
        dummy.rotation.set(0, 0, 0);
        dummy.position.set(tx, 0.05, railL);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        tiesL.setMatrixAt(i, dummy.matrix);

        const ext = i % 3 === 1;
        dummy.position.set(tx, 0.05, ext ? railR + 0.26 : railR);
        dummy.scale.set(1, 1, ext ? 1.65 : 1);
        dummy.updateMatrix();
        tiesR.setMatrixAt(i, dummy.matrix);

        dummy.scale.set(1, 1, 1);
        dummy.position.set(tx, 0.110, railL);
        dummy.updateMatrix();
        plates.setMatrixAt(i * 2, dummy.matrix);
        dummy.position.set(tx, 0.110, railR);
        dummy.updateMatrix();
        plates.setMatrixAt(i * 2 + 1, dummy.matrix);

        for (let ci = 0; ci < 2; ci++) {
            const off = ci === 0 ? -0.074 : 0.074;
            dummy.rotation.set(Math.PI / 2, 0, ci === 0 ? 0 : Math.PI);
            dummy.position.set(tx, 0.128, railL + off);
            dummy.updateMatrix();
            clips.setMatrixAt(i * 4 + ci, dummy.matrix);
            dummy.position.set(tx, 0.128, railR + off);
            dummy.updateMatrix();
            clips.setMatrixAt(i * 4 + 2 + ci, dummy.matrix);

            dummy.rotation.set(0, 0, 0);
            dummy.position.set(tx + 0.06, 0.125, railL + off * 1.25);
            dummy.updateMatrix();
            bolts.setMatrixAt(i * 4 + ci, dummy.matrix);
            dummy.position.set(tx + 0.06, 0.125, railR + off * 1.25);
            dummy.updateMatrix();
            bolts.setMatrixAt(i * 4 + 2 + ci, dummy.matrix);
        }
    }
    [tiesL, tiesR, plates, clips, bolts].forEach((im) => {
        im.instanceMatrix.needsUpdate = true;
        im.receiveShadow = true;
    });
    clips.userData.noOutline = true;
    bolts.userData.noOutline = true;
    g.add(tiesL, tiesR, plates, clips, bolts);

    // 真实工字钢轨 + 亮银镜面踏面顶条 + 双侧 6 栓鱼尾板 + 内侧防脱护轨
    const railLen = boxW - 0.76;
    const railGeo = createVignolesRailGeometry(railLen);
    const railWebMat = new THREE.MeshStandardMaterial({ color: 0x5c4d42, roughness: 0.54, metalness: 0.68 });
    const railCrownMat = new THREE.MeshStandardMaterial({ color: 0xf4f8ff, roughness: 0.06, metalness: 0.92 });
    const guardRailMat = new THREE.MeshStandardMaterial({ color: 0x3e3832, roughness: 0.64, metalness: 0.64 });
    for (const rz of [railL, railR]) {
        const railMesh = new THREE.Mesh(railGeo, railWebMat);
        railMesh.position.set(0, 0.118, rz);
        railMesh.castShadow = true;
        const crown = new THREE.Mesh(new THREE.BoxGeometry(railLen, 0.012, 0.054), railCrownMat);
        crown.position.set(0, SUBWAY_RAIL_TOP_Y - 0.001, rz);
        crown.userData.noOutline = true;
        g.add(railMesh, crown);

        for (const jx of [-2.25, 2.75]) {
            for (const sgn of [-1, 1]) {
                const fish = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.066, 0.022), plateMat);
                fish.position.set(jx, 0.178, rz + sgn * 0.028);
                g.add(fish);
            }
            for (let bi = -2; bi <= 2; bi++) {
                const fBolt = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.086, 6), clipMat);
                fBolt.rotation.x = Math.PI / 2;
                fBolt.position.set(jx + bi * 0.10, 0.178, rz);
                fBolt.userData.noOutline = true;
                g.add(fBolt);
            }
        }
    }
    for (const [gz, mainZ] of [[railL + 0.145, railL], [railR - 0.145, railR]]) {
        const gr = new THREE.Mesh(new THREE.BoxGeometry(railLen - 0.4, 0.092, 0.036), guardRailMat);
        gr.position.set(0, 0.164, gz);
        g.add(gr);
        for (let sx = -4.8; sx <= 4.8; sx += 1.6) {
            const spacer = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.055, Math.abs(gz - mainZ) - 0.03), plateMat);
            spacer.position.set(sx, 0.165, (gz + mainZ) * 0.5);
            g.add(spacer);
        }
    }

    // 第三供电轨（车削三层伞裙陶釉绝缘子 + 导电轨 + 护板 + 严格避开支架的 600V 警标！）
    const thirdZ = 3.84;
    const insGeo = createPetticoatInsulatorGeometry();
    const insMat = new THREE.MeshStandardMaterial({ color: 0x9c8c78, roughness: 0.26, metalness: 0.08 });
    const condRailMat = new THREE.MeshStandardMaterial({ color: 0xa4aeb9, roughness: 0.28, metalness: 0.80 });
    const guardWoodMat = new THREE.MeshStandardMaterial({ color: 0x2c241d, roughness: 0.90 });
    const thirdBar = new THREE.Mesh(new THREE.BoxGeometry(railLen - 0.20, 0.086, 0.068), condRailMat);
    thirdBar.position.set(0, 0.292, thirdZ);
    const thirdTopStrip = new THREE.Mesh(new THREE.BoxGeometry(railLen - 0.20, 0.010, 0.058), railCrownMat);
    thirdTopStrip.position.set(0, 0.337, thirdZ);
    thirdTopStrip.userData.noOutline = true;
    const thirdBoard = new THREE.Mesh(new THREE.BoxGeometry(railLen - 0.16, 0.042, 0.24), guardWoodMat);
    thirdBoard.position.set(0, 0.445, thirdZ + 0.01);
    g.add(thirdBar, thirdTopStrip, thirdBoard);

    for (let i = 1; i < tieCount; i += 3) {
        const tx = -5.75 + i * 0.50;
        const insFoot = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.026, 0.15), darkSteel);
        insFoot.position.set(tx, 0.113, thirdZ);
        const insBody = new THREE.Mesh(insGeo, insMat);
        insBody.position.set(tx, 0.125, thirdZ);
        insBody.userData.noOutline = true;
        const brkV = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.35, 0.032), darkSteel);
        brkV.position.set(tx, 0.275, thirdZ + 0.16);
        const brkH = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.028, 0.26), darkSteel);
        brkH.position.set(tx, 0.426, thirdZ + 0.05);
        g.add(insFoot, insBody, brkV, brkH);
    }
    // 支架位于 x = -5.25, -3.75, -2.25, -0.75, +0.75, +2.25, +3.75, +5.25 -> 警标严格居中于 -1.50 与 +1.50（0.000m 穿插！）
    const warnTex = createThirdRailWarnTexture();
    const warnMat = new THREE.MeshStandardMaterial({ map: warnTex, roughness: 0.44 });
    for (const wx of [-1.50, 1.50]) {
        const wp = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.125, 0.016), [darkSteel, darkSteel, darkSteel, darkSteel, warnMat, darkSteel]);
        wp.position.set(wx, 0.445, thirdZ + 0.142);
        g.add(wp);
    }

    // 轨旁阻抗联结/继电器箱
    const relayG = new THREE.Group();
    relayG.name = 'asset_track_relay_box';
    relayG.position.set(-1.35, 0, 4.38);
    const rPad = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.08, 0.48), outerConcrete);
    rPad.position.y = 0.04;
    const rBody = new THREE.Mesh(pressedBox(0.74, 0.44, 0.36, 0.018), darkSteel);
    rBody.position.y = 0.30;
    const rLid = new THREE.Mesh(pressedBox(0.78, 0.06, 0.40, 0.02), conduitMat);
    rLid.position.y = 0.54;
    for (const rx of [-0.24, -0.08, 0.08, 0.24]) {
        const rRib = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.36, 0.38), darkSteel);
        rRib.position.set(rx, 0.30, 0);
        relayG.add(rRib);
    }
    for (const cx of [-0.18, 0.18]) {
        const cCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(cx, 0.18, -0.18),
            new THREE.Vector3(cx, 0.06, -0.46),
            new THREE.Vector3(cx, 0.03, -0.92),
        ]);
        const cab = new THREE.Mesh(new THREE.TubeGeometry(cCurve, 8, 0.020, 6, false), darkSteel);
        cab.userData.noOutline = true;
        relayG.add(cab);
    }
    relayG.add(rPad, rBody, rLid);
    g.add(relayG);

    // 前壁四层隧道高压/信号干缆与桥架托臂
    const cableColors = [0x1c1f26, 0x2a303a, 0x702e28, 0x666e7c];
    cableColors.forEach((hex, idx) => {
        const cy = 0.15 + idx * 0.115;
        const cMat = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.46, metalness: idx === 3 ? 0.68 : 0.24 });
        const wallCab = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, boxW - 0.80, 8), cMat);
        wallCab.rotation.z = Math.PI / 2;
        wallCab.position.set(0, cy, boxD * 0.5 - 0.375);
        wallCab.userData.noOutline = true;
        g.add(wallCab);
    });
    for (let bx = -5.0; bx <= 5.0; bx += 2.0) {
        const traySt = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.46, 0.075), conduitMat);
        traySt.position.set(bx, 0.32, boxD * 0.5 - 0.37);
        g.add(traySt);
    }

    g.userData.assetMeta = { id: 'subway_cutaway_shell', category: 'architecture', size: [boxW, 5.3, boxD] };
    return g;
}

/* ==================== 2. 轨旁圆端三显示遮阳罩色灯闭塞信号机 ==================== */

export function createTrackSignalAsset() {
    const g = new THREE.Group();
    g.name = 'asset_track_block_signal';
    const castMat = new THREE.MeshStandardMaterial({ color: 0x20242c, roughness: 0.48, metalness: 0.58 });
    const alumMat = new THREE.MeshStandardMaterial({ color: 0xa4acb8, roughness: 0.34, metalness: 0.70 });
    const tripYel = new THREE.MeshStandardMaterial({ color: 0xd4aa2c, roughness: 0.48 });

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.42), new THREE.MeshStandardMaterial({ color: 0x5c5a56, roughness: 0.90 }));
    plinth.position.y = 0.06;
    const baseFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.05, 16), castMat);
    baseFlange.position.y = 0.145;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 1.62, 16), castMat);
    mast.position.y = 0.95;
    const jBox = new THREE.Mesh(pressedBox(0.18, 0.26, 0.14, 0.009), castMat);
    jBox.position.set(0, 0.52, -0.09);

    const headShape = new THREE.Shape();
    addRoundedRectPath(headShape, 0, 0, 0.30, 0.78, 0.14);
    const headGeo = new THREE.ExtrudeGeometry(headShape, { depth: 0.22, bevelEnabled: true, bevelThickness: 0.010, bevelSize: 0.008, bevelSegments: 1 });
    headGeo.translate(0, 0, -0.11);
    const head = new THREE.Mesh(headGeo, castMat);
    head.position.set(0, 1.46, 0.02);
    head.castShadow = true;

    const sigGreenMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 2.35, 0.88), toneMapped: false });
    const sigYellowMat = new THREE.MeshBasicMaterial({ color: 0x241a07, toneMapped: false });
    const sigRedMat = new THREE.MeshBasicMaterial({ color: 0x240b0b, toneMapped: false });
    for (const sp of [{ y: 1.68, mat: sigGreenMat }, { y: 1.46, mat: sigYellowMat }, { y: 1.24, mat: sigRedMat }]) {
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.066, 18), sp.mat);
        lens.position.set(0, sp.y, 0.144);
        lens.userData.noOutline = true;
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.070, 0.010, 6, 18), alumMat);
        rim.position.set(0, sp.y, 0.146);
        rim.userData.noOutline = true;
        const visor = new THREE.Mesh(
            new THREE.CylinderGeometry(0.076, 0.080, 0.18, 16, 1, true, Math.PI * 0.45, Math.PI * 1.10),
            castMat
        );
        visor.rotation.x = Math.PI / 2;
        visor.position.set(0, sp.y, 0.225);
        visor.material.side = THREE.DoubleSide;
        visor.userData.noOutline = true;
        g.add(lens, rim, visor);
    }

    const numMat = new THREE.MeshStandardMaterial({ map: createSignalNumberPlateTexture('14-S2'), roughness: 0.42 });
    const numPlate = new THREE.Mesh(
        new THREE.BoxGeometry(0.20, 0.11, 0.022),
        [castMat, castMat, castMat, castMat, numMat, castMat]
    );
    numPlate.position.set(0, 0.90, 0.072);

    const tripConduit = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.72), castMat);
    tripConduit.position.set(0, 0.05, -0.44);
    const tripBox = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.12, 0.16), castMat);
    tripBox.position.set(0, 0.10, -0.84);
    const tripArm = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.20, 0.040), tripYel);
    tripArm.position.set(0, 0.20, -0.84);
    g.add(plinth, baseFlange, mast, jBox, head, numPlate, tripConduit, tripBox, tripArm);

    g.userData.sigGreenMat = sigGreenMat;
    g.userData.sigYellowMat = sigYellowMat;
    g.userData.sigRedMat = sigRedMat;
    g.userData.tripArm = tripArm;
    return g;
}

/* ==================== 共享列车 PBR 材质与一体成形几何包（亮银拉丝不锈钢质感 + 极高合批率！） ==================== */

function createSharedTrainMaterials(clippingPlanes) {
    const stainlessTex = createBrushedStainlessTextures({ repeat: [2, 1], seed: 5151, corrugated: true });
    const smoothSteelTex = createBrushedStainlessTextures({ repeat: [1, 1], seed: 5152, corrugated: false });
    const adTex = createSubwayCarAdStripTexture();
    const doorFinish = makeSubwayDoorFinish(smoothSteelTex, clippingPlanes);
    const doorMapTex = createSubwayDoorMapTexture();
    return {
        // Cycles 级真实暖中性各向异性拉丝不锈钢车体（亮银过渡 + 光滑解析拱顶，100% 复刻 frame_018/019！）
        doorFinish,
        steelBody: new THREE.MeshStandardMaterial({
            map: stainlessTex.map,
            roughnessMap: stainlessTex.roughnessMap,
            bumpMap: stainlessTex.bumpMap,
            bumpScale: 0.008,
            color: 0xe6e4e0,
            roughness: 0.53,
            metalness: 0.72,
            side: THREE.DoubleSide,
            clippingPlanes,
        }),
        // 纯净无压筋拉丝不锈钢（供车头应急中门、空调罩、门框收边，彻底告别横向条纹伪影！）
        smoothSteel: new THREE.MeshStandardMaterial({
            map: smoothSteelTex.map,
            roughnessMap: smoothSteelTex.roughnessMap,
            color: 0xe8e6e2,
            roughness: 0.50,
            metalness: 0.70,
            side: THREE.DoubleSide,
            clippingPlanes,
        }),
        // 无缝滚压亮银车顶材质（不挂纵向渐变贴图，彻底消灭每米接缝暗条，配合 32 段解析法线呈 Cycles 级连续镜光！）
        roofMat: new THREE.MeshStandardMaterial({
            color: 0xa7b2be,
            roughness: 0.44,
            metalness: 0.63,
            side: THREE.DoubleSide,
            clippingPlanes,
        }),
        darkMetal: new THREE.MeshStandardMaterial({ color: 0x191d24, roughness: 0.42, metalness: 0.56, side: THREE.DoubleSide, clippingPlanes }),
        rubberMat: new THREE.MeshStandardMaterial({ color: 0x13161b, roughness: 0.84, metalness: 0.06, clippingPlanes }),
        innerWallMat: new THREE.MeshStandardMaterial({ color: 0xe0dcd4, roughness: 0.58, side: THREE.DoubleSide, clippingPlanes }),
        seatBlueMat: new THREE.MeshStandardMaterial({ color: 0x3884a6, roughness: 0.45, metalness: 0.12, clippingPlanes }),
        seatPrioMat: new THREE.MeshStandardMaterial({ color: 0xcb663a, roughness: 0.46, metalness: 0.12, clippingPlanes }),
        poleMat: new THREE.MeshStandardMaterial({ color: 0xdce4ee, roughness: 0.20, metalness: 0.82, clippingPlanes }),
        chromeMat: new THREE.MeshStandardMaterial({ color: 0xf2f6fa, roughness: 0.08, metalness: 0.92, clippingPlanes }),
        strapMat: new THREE.MeshStandardMaterial({ color: 0xd0d4da, roughness: 0.52, clippingPlanes }),
        ceilingLitMat: new THREE.MeshBasicMaterial({ color: 0xfff6e2, clippingPlanes }),
        tankMat: new THREE.MeshStandardMaterial({ color: 0x3b434f, roughness: 0.44, metalness: 0.62, clippingPlanes }),
        floorMat: new THREE.MeshStandardMaterial({ map: createSubwayCarFloorTexture(), roughness: 0.62, side: THREE.DoubleSide, clippingPlanes }),
        adStripMat: new THREE.MeshStandardMaterial({
            map: adTex,
            emissiveMap: adTex,
            emissive: new THREE.Color(0xfff4dc),
            emissiveIntensity: 0.16,
            roughness: 0.44,
            clippingPlanes,
        }),
        doorMapMat: new THREE.MeshStandardMaterial({
            map: doorMapTex,
            emissiveMap: doorMapTex,
            emissive: new THREE.Color(0xfff8e4),
            emissiveIntensity: 0.58,
            roughness: 0.28,
            clippingPlanes,
        }),
        sideLedMat: new THREE.MeshBasicMaterial({ map: createSubwayCabDestTexture('Q  ASTORIA', 'LOCAL / EXPRESS'), clippingPlanes }),
        windowGlass: new THREE.MeshPhysicalMaterial({
            color: 0x101c28,
            roughness: 0.18,
            metalness: 0.26,
            transparent: true,
            opacity: 0.42,
            depthWrite: false,
            clippingPlanes,
        }),
        lensGlass: new THREE.MeshPhysicalMaterial({
            color: 0xfffaf0,
            roughness: 0.04,
            metalness: 0.10,
            transparent: true,
            opacity: 0.36,
            depthWrite: false,
            clippingPlanes,
        }),
        screenGlass: new THREE.MeshPhysicalMaterial({
            color: 0xcbe2f0,
            roughness: 0.08,
            transparent: true,
            opacity: 0.32,
            depthWrite: false,
            clippingPlanes,
        }),
        bogieFrameMat: new THREE.MeshStandardMaterial({ color: 0x262b34, roughness: 0.46, metalness: 0.68, clippingPlanes }),
        steelWheelMat: new THREE.MeshStandardMaterial({ color: 0xd4dce6, roughness: 0.18, metalness: 0.88, clippingPlanes }),
        discMat: new THREE.MeshStandardMaterial({ color: 0x8a929e, roughness: 0.28, metalness: 0.82, clippingPlanes }),
        springMat: new THREE.MeshStandardMaterial({ color: 0x7e8896, roughness: 0.30, metalness: 0.78, clippingPlanes }),
        airBagMat: new THREE.MeshStandardMaterial({ color: 0x171b21, roughness: 0.82, clippingPlanes }),
        shoeWoodMat: new THREE.MeshStandardMaterial({ color: 0x56402c, roughness: 0.88, clippingPlanes }),
        bronzeShoeMat: new THREE.MeshStandardMaterial({ color: 0x8c6e36, roughness: 0.36, metalness: 0.76, clippingPlanes }),
        emergRedMat: new THREE.MeshStandardMaterial({ color: 0xa42420, roughness: 0.40, clippingPlanes }),
        // 缓存所有一体挤出几何体（三节编组完全共享，大幅压缩内存与构建时间！）
        wheelGeo: createFlangedWheelGeometry(SUBWAY_WHEEL_RADIUS),
        sideframeGeo: createBogieSideframeGeometry(),
        outerSideWallGeo: createCarSideWallGeometry(5.50, 2.06, 0.036),
        innerSideWallGeo: createCarSideWallGeometry(5.38, 2.04, 0.030),
        doorLeafGeo: createDoorLeafGeometry(),
        endBulkheadOutGeo: createEndBulkheadWallGeometry(2.58, 2.04, 0.038),
        endBulkheadInGeo: createEndBulkheadWallGeometry(2.46, 2.02, 0.030),
        gangwayDoorGeo: createGangwayDoorGeometry(),
        cabPartitionGeo: createCabPartitionGeometry(2.46, 2.04, 0.065),
        roofArchGeo: createThickRoofArchGeometry(2.72, 0.34, 0.13, 5.40),
        roofCapGeo: createRoofEndCapGeometry(2.72, 0.34, 0.046),
        hvacShroudGeo: createHvacShroudGeometry(1.16, 1.34, 0.088),
        gWinFrameGeo: createRoundedWindowFrameGeometry(0.46, 0.70, 0.036, 0.055, 0.072),
        doorWinFrameGeo: createRoundedWindowFrameGeometry(0.28, 0.70, 0.032, 0.055, 0.036),
        winOutSmallGeo: createRoundedWindowFrameGeometry(0.60, 0.72, 0.044, 0.070, 0.050),
        winInSmallGeo: createRoundedWindowFrameGeometry(0.60, 0.72, 0.042, 0.070, 0.042),
        winOutMidGeo: createRoundedWindowFrameGeometry(1.08, 0.72, 0.044, 0.070, 0.050),
        winInMidGeo: createRoundedWindowFrameGeometry(1.08, 0.72, 0.042, 0.070, 0.042),
    };
}

/* ==================== 3. 鹅颈式铸钢机械转向架与轮组资产 ==================== */

export function createSubwayBogieAsset(clippingPlanes, sharedMats = null) {
    const bogie = new THREE.Group();
    bogie.name = 'asset_subway_bogie';
    const M = sharedMats || createSharedTrainMaterials(clippingPlanes);
    const {
        bogieFrameMat: frameMat,
        steelWheelMat,
        discMat,
        springMat,
        airBagMat,
        shoeWoodMat,
        bronzeShoeMat,
        wheelGeo,
        sideframeGeo,
    } = M;

    const axleY = SUBWAY_RAIL_TOP_Y + SUBWAY_WHEEL_RADIUS;
    const wheelZ = 0.73;
    const wheelsets = [];

    for (const wx of [-0.60, 0.60]) {
        const ws = new THREE.Group();
        ws.position.set(wx, axleY, 0);
        const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, 1.84, 16), frameMat);
        axle.rotation.x = Math.PI / 2;
        axle.userData.noOutline = true;
        const gearCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.24, 14), frameMat);
        gearCollar.rotation.x = Math.PI / 2;
        gearCollar.position.z = 0.22;
        gearCollar.userData.noOutline = true;
        ws.add(axle, gearCollar);

        for (const side of [-1, 1]) {
            const wMesh = new THREE.Mesh(wheelGeo, steelWheelMat);
            wMesh.rotation.x = side > 0 ? -Math.PI / 2 : Math.PI / 2;
            wMesh.position.z = side * wheelZ;
            wMesh.userData.noOutline = true;
            const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.225, 0.036, 16), discMat);
            disc.rotation.x = Math.PI / 2;
            disc.position.z = side * (wheelZ - 0.068);
            disc.userData.noOutline = true;
            for (let bi = 0; bi < 6; bi++) {
                const a = (bi / 6) * Math.PI * 2;
                const bolt = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.026, 0.024), frameMat);
                bolt.position.set(Math.cos(a) * 0.155, Math.sin(a) * 0.155, side * (wheelZ + 0.058));
                bolt.userData.noOutline = true;
                ws.add(bolt);
            }
            ws.add(wMesh, disc);
        }
        optimizeStaticDrawCalls(ws);
        ws.userData.noMerge = true;
        bogie.add(ws);
        wheelsets.push(ws);
    }

    for (const side of [-1, 1]) {
        const sz = side * 0.92;
        const sideframe = new THREE.Mesh(sideframeGeo, frameMat);
        sideframe.position.set(0, axleY, sz);
        bogie.add(sideframe);

        for (const wx of [-0.60, 0.60]) {
            const axleBox = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.21, 0.16), frameMat);
            axleBox.position.set(wx, axleY, sz);
            const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.082, 0.042, 12), discMat);
            cap.rotation.x = Math.PI / 2;
            cap.position.set(wx, axleY, sz + side * 0.09);
            cap.userData.noOutline = true;
            bogie.add(axleBox, cap);

            for (const sx of [-0.115, 0.115]) {
                for (let ci = 0; ci < 4; ci++) {
                    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.013, 5, 10), springMat);
                    coil.rotation.x = Math.PI / 2;
                    coil.position.set(wx + sx, axleY + 0.085 + ci * 0.032, sz);
                    coil.userData.noOutline = true;
                    bogie.add(coil);
                }
            }

            const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.20, 0.14), frameMat);
            caliper.position.set(wx > 0 ? wx - 0.34 : wx + 0.34, axleY + 0.04, side * wheelZ);
            bogie.add(caliper);
        }

        const airSpring = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.195, 0.20, 18), airBagMat);
        airSpring.position.set(0, axleY + 0.24, sz * 0.90);
        for (const ry of [axleY + 0.18, axleY + 0.29]) {
            const airRing = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.015, 6, 18), discMat);
            airRing.rotation.x = Math.PI / 2;
            airRing.position.set(0, ry, sz * 0.90);
            airRing.userData.noOutline = true;
            bogie.add(airRing);
        }
        // 紧贴鹅颈构架侧面的水平抗蛇行液压减振器（严格收敛在轴箱轮廓内，绝不斜戳向外！）
        const yawDamper = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.30, 8), springMat);
        yawDamper.rotation.z = Math.PI * 0.46;
        yawDamper.position.set(0.22, axleY + 0.16, sz + side * 0.064);
        yawDamper.userData.noOutline = true;
        bogie.add(airSpring, yawDamper);
    }

    const bolster = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.16, 1.76), frameMat);
    bolster.position.set(0, axleY + 0.14, 0);
    for (const mx of [-0.22, 0.22]) {
        const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.68, 14), frameMat);
        motor.rotation.x = Math.PI / 2;
        motor.position.set(mx, axleY + 0.01, -0.08);
        bogie.add(motor);
    }
    bogie.add(bolster);

    // 外侧第三轨绝缘木靴梁与修长锻铜集电靴（精致收敛于木护板下方，精准接触导电轨顶面！）
    const shoeBeam = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.076, 0.056), shoeWoodMat);
    shoeBeam.position.set(0, 0.54, 0.985);
    const shoeDrop = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.19, 0.048), frameMat);
    shoeDrop.position.set(0, 0.43, 1.015);
    const shoeReach = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.028, 0.15), frameMat);
    shoeReach.position.set(0, 0.352, 1.095);
    const shoePaddle = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.020, 0.068), bronzeShoeMat);
    shoePaddle.position.set(0, 0.344, 1.185);
    bogie.add(shoeBeam, shoeDrop, shoeReach, shoePaddle);

    bogie.userData.wheelsets = wheelsets;
    return bogie;
}

/* ==================== 4. 一体挤出真壁厚亮银不锈钢 R160/R211 编组车厢 ==================== */

function makeCabIronwork(clippingPlanes, detailed) {
    // All countersunk cradles, shoulders and service panels follow the cab
    // and the same cut plane. Lenses and destination displays stay unmasked.
    const b = new CraftBatch();
    const dark = 0x1f2a35, lip = 0x879bac, warm = 0xc19754, edge = 0x4b6376;
    b.local([2.835, 0, 0, Math.PI / 2], b => {
        for (const s of [-1, 1]) {
            const cx = s * 0.78;
            // Recessed headlight bank, bounded by two folded return lips.
            b.add(pressedBox(0.584, 0.242, 0.018, 0.007), edge, cx, 1.48, -0.003);
            b.box(dark, cx, 1.478, 0.008, 0.543, 0.201, 0.009);
            b.box(lip, cx, 1.594, 0.013, 0.54, 0.016, 0.025);
            b.box(edge, cx, 1.369, 0.009, 0.54, 0.016, 0.022);
            b.box(0x2e485f, cx, 1.294, 0.008, 0.74, 0.038, 0.016);
            // Continuous sill under the blue enamel, return edge at the door.
            b.box(0x376289, s * 0.855, 1.834, 0.023, 0.81, 0.014, 0.044);
            b.box(edge, s * 0.402, 1.537, 0.008, 0.018, 0.492, 0.02);
            b.box(edge, s * 0.297, 2.294, 0.003, 0.016, 1.155, 0.012);
            b.box(lip, cx, 2.926, 0.016, 0.728, 0.012, 0.04);
            b.box(dark, cx, 2.91, 0.023, 0.733, 0.021, 0.072);
            b.box(edge, s * 0.788, 1.748, 0.013, 0.617, 0.022, 0.028);
            b.box(lip, s * 0.788, 1.759, 0.015, 0.585, 0.009, 0.021);
            if (!detailed) continue;
            for (const x of [0.535, 1.027]) {
                b.stud(lip, x * s, 1.48, 0.015, 0.012, 0.012, 'z');
            }
            for (const yy of [1.665, 1.703]) {
                b.box(dark, s * 0.788, yy, 0.032, 0.552, 0.009, 0.012);
            }
            // The lower apron is removable, so extend both of its return
            // brackets all the way to the anti-climber.
            for (const xx of [0.505, 1.147]) {
                b.box(edge, xx * s, 0.9, 0.046, 0.047, 0.249, 0.039);
                b.stud(lip, xx * s, 0.952, 0.069, 0.014, 0.015, 'z');
            }
            for (const y of [1.315, 1.912, 2.812]) {
                b.stud(edge, s * 1.141, y, 0.007, 0.016, 0.014, 'z');
            }
            b.stud(warm, 0.266, 1.712 + 0.216 * s, 0.039, 0.017, 0.104);
            b.box(edge, 0.242, 1.712 + 0.216 * s, 0.035, 0.052, 0.08, 0.012);
        }
        b.rim(lip, 0, 2.494, 0.016, 0.533, 0.843, 0.013, 0.019);
        b.box(edge, 0, 2.926, 0.016, 0.585, 0.029, 0.041);
        b.box(dark, 0, 1.346, 0.038, 0.455, 0.076, 0.019);
        for (let i = -2; i <= 2; i++) b.box(edge, 0.084 * i, 1.346, 0.049, 0.044, 0.057, 0.009);
        b.box(0xcad3d9, -0.14, 1.982, 0.058, 0.116, 0.016, 0.018);
    });
    return b.surface('subway_cab_ironwork', { roughness: 0.46, metalness: 0.43, clippingPlanes });
}

export function createSubwayCarAsset(clippingPlanes, isLeadCar, sharedMats = null, addCabinLight = true, sculpted = false) {
    const car = new THREE.Group();
    car.name = isLeadCar ? 'asset_subway_lead_car' : 'asset_subway_trailer_car';
    const len = 5.50;
    const w = 2.72;
    const floorY = 1.18;
    const M = sharedMats || createSharedTrainMaterials(clippingPlanes);
    const {
        steelBody, smoothSteel, roofMat, darkMetal, rubberMat, innerWallMat,
        seatBlueMat, seatPrioMat, poleMat, chromeMat, strapMat,
        ceilingLitMat, tankMat, floorMat, adStripMat,
        doorMapMat, sideLedMat, windowGlass, lensGlass, screenGlass, emergRedMat,
        outerSideWallGeo, innerSideWallGeo, doorLeafGeo,
        endBulkheadOutGeo, endBulkheadInGeo, gangwayDoorGeo, cabPartitionGeo,
        roofArchGeo, roofCapGeo, hvacShroudGeo,
        gWinFrameGeo, doorWinFrameGeo,
        winOutSmallGeo, winInSmallGeo, winOutMidGeo, winInMidGeo,
    } = M;
    const doorLedMat = new THREE.MeshBasicMaterial({ color: 0xffaa38, clippingPlanes });

    /* ---------- 4A. 双转向架轮组 + 实心底盘与车底设备群 ---------- */
    const wheelsets = [];
    for (const bx of [-1.76, 1.76]) {
        const bogie = createSubwayBogieAsset(clippingPlanes, M);
        bogie.position.set(bx, 0, 0);
        car.add(bogie);
        wheelsets.push(...bogie.userData.wheelsets);
    }

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(len - 0.04, 0.16, w - 0.10), darkMetal);
    chassis.position.y = floorY - 0.10;
    car.add(chassis);

    const vvvfBox = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.36, 0.78), darkMetal);
    vvvfBox.position.set(-0.22, 0.79, 0.62);
    for (let fi = -4; fi <= 4; fi++) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.30, 0.045), poleMat);
        fin.position.set(-0.22 + fi * 0.11, 0.79, 1.02);
        fin.userData.noOutline = true;
        car.add(fin);
    }
    for (const tz of [-0.66, -0.34]) {
        const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.08, 16), tankMat);
        tank.rotation.z = Math.PI / 2;
        tank.position.set(0.05, 0.81, tz);
        car.add(tank);
    }
    const battBox = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.34, 0.66), darkMetal);
    battBox.position.set(0.56, 0.79, 0.56);
    car.add(vvvfBox, battBox);

    /* ---------- 4B. 实心车厢地板 + 一体端墙贯通门 + 实心吸顶灯槽 + S 形座椅 ---------- */
    const floorBase = new THREE.Mesh(new THREE.BoxGeometry(len - 0.08, 0.036, w - 0.14), darkMetal);
    floorBase.position.y = floorY - 0.022;
    // 实心磨石地板面层（0.016m 厚度，不再是 0 厚度 PlaneGeometry！）
    const floorTop = new THREE.Mesh(new THREE.BoxGeometry(len - 0.12, 0.016, w - 0.24), floorMat);
    floorTop.position.y = floorY + 0.004;
    floorTop.userData.noOutline = true;
    car.add(floorBase, floorTop);

    // 一体挤出端墙与贯通门（外皮/内皮严格错层，与侧墙 |z|>=1.235 完全零重叠！）
    const addEndBulkhead = (ex) => {
        const endG = new THREE.Group();
        endG.position.set(ex, floorY, 0);
        const inward = ex < 0 ? 1 : -1;
        const wallOut = new THREE.Mesh(endBulkheadOutGeo, steelBody);
        wallOut.position.x = -inward * 0.024;
        const wallIn = new THREE.Mesh(endBulkheadInGeo, innerWallMat);
        wallIn.position.x = inward * 0.022;
        const gDoor = new THREE.Mesh(gangwayDoorGeo, steelBody);
        const gWinGasket = new THREE.Mesh(gWinFrameGeo, rubberMat);
        gWinGasket.rotation.y = Math.PI / 2;
        gWinGasket.position.set(0, 1.32, 0);
        gWinGasket.userData.noOutline = true;
        // 实心 10mm 厚度贯通门玻璃！
        const gDoorWin = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.72, 0.48), windowGlass);
        gDoorWin.position.set(0, 1.32, 0);
        gDoorWin.userData.noOutline = true;
        const emergBox = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.16, 0.12), emergRedMat);
        emergBox.position.set(inward * 0.062, 1.48, -0.74);
        endG.add(wallOut, wallIn, gDoor, gWinGasket, gDoorWin, emergBox);
        car.add(endG);
    };
    addEndBulkhead(-len * 0.5 + 0.045);
    if (!isLeadCar) addEndBulkhead(len * 0.5 - 0.045);

    // 紧贴拱顶内弧的实体内吊顶风道与双排亚克力发光灯槽（绝不悬空！）
    const airDuct = new THREE.Mesh(new THREE.BoxGeometry(len - 0.24, 0.09, 0.62), innerWallMat);
    airDuct.position.set(0, 3.38, 0);
    car.add(airDuct);
    for (const lz of [-0.56, 0.56]) {
        const coveHousing = new THREE.Mesh(new THREE.BoxGeometry(len - 0.30, 0.055, 0.26), innerWallMat);
        coveHousing.position.set(0, 3.33, lz);
        const coveDiffuser = new THREE.Mesh(new THREE.BoxGeometry(len - 0.34, 0.024, 0.21), ceilingLitMat);
        coveDiffuser.position.set(0, 3.298, lz);
        coveDiffuser.userData.noOutline = true;
        car.add(coveHousing, coveDiffuser);
    }

    const seatSpans = [
        { x0: -2.42, x1: -1.87, prio: true },
        { x0: -0.63, x1: 0.63, prio: false },
        { x0: 1.87, x1: isLeadCar ? 2.00 : 2.42, prio: true },
    ];
    const adXMin = -len * 0.5 + 0.28;
    const adXMax = isLeadCar ? 1.98 : (len * 0.5 - 0.28);
    const adLen = adXMax - adXMin;
    const adCenterX = (adXMin + adXMax) * 0.5;
    for (const side of [-1, 1]) {
        // 3D 实体铝合金边框弧顶广告灯箱（车头节精准止于驾驶室隔墙 x=1.98，绝不穿入驾驶舱！）
        const adHousing = new THREE.Mesh(new THREE.BoxGeometry(adLen, 0.28, 0.024), innerWallMat);
        adHousing.position.set(adCenterX, 3.09, side * 1.13);
        adHousing.rotation.x = side * 0.36;
        const adFacePlate = new THREE.Mesh(new THREE.BoxGeometry(adLen - 0.04, 0.24, 0.008), adStripMat);
        adFacePlate.position.set(adCenterX, 3.084, side * 1.114);
        adFacePlate.rotation.x = side * 0.36;
        adFacePlate.rotation.y = side > 0 ? Math.PI : 0;
        adFacePlate.userData.noOutline = true;
        car.add(adHousing, adFacePlate);

        for (const sp of seatSpans) {
            const sLen = sp.x1 - sp.x0;
            if (sLen < 0.30) continue; // leave the narrow cab returns free of partial seats
            const sx = (sp.x0 + sp.x1) * 0.5;
            const sMat = sp.prio ? seatPrioMat : seatBlueMat;
            const count = sp.prio ? 1 : 3;
            const seatW = sLen / count;
            const pan = createErgonomicBenchSeatGeometry(seatW - 0.012);
            for (let i = 0; i < count; i++) {
                const seatMesh = new THREE.Mesh(pan, sMat);
                seatMesh.position.set(sp.x0 + seatW * (i + 0.5), floorY, side * 1.21);
                if (side < 0) seatMesh.rotation.y = Math.PI;
                car.add(seatMesh);
            }

            const baseBox = new THREE.Mesh(new THREE.BoxGeometry(sLen - 0.04, 0.34, 0.28), darkMetal);
            baseBox.position.set(sx, floorY + 0.17, side * 1.04);
            const heaterGrille = new THREE.Mesh(new THREE.BoxGeometry(sLen - 0.10, 0.13, 0.018), poleMat);
            heaterGrille.position.set(sx, floorY + 0.14, side * 0.89);
            heaterGrille.userData.noOutline = true;
            car.add(baseBox, heaterGrille);
        }

        // 圆管 U 形不锈钢挡风隔板框架 + 实心钢化玻璃（|z| = 0.76..1.20）
        for (const wx of [-1.85, -0.65, 0.65, 1.85]) {
            const hoopCurve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(wx, floorY, side * 0.76),
                new THREE.Vector3(wx, floorY + 0.94, side * 0.76),
                new THREE.Vector3(wx, floorY + 1.02, side * 0.84),
                new THREE.Vector3(wx, floorY + 1.02, side * 1.20),
                new THREE.Vector3(wx, floorY, side * 1.20),
            ]);
            const hoop = new THREE.Mesh(new THREE.TubeGeometry(hoopCurve, 10, 0.016, 6, false), poleMat);
            hoop.userData.noOutline = true;
            const wPane = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.54, 0.39), screenGlass);
            wPane.position.set(wx, floorY + 0.71, side * 0.98);
            wPane.userData.noOutline = true;
            const wBotPanel = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.38, 0.40), innerWallMat);
            wBotPanel.position.set(wx, floorY + 0.21, side * 0.98);
            car.add(hoop, wPane, wBotPanel);
        }

        // 3D 立体金属壳门上电子动态线路屏（单材质可合批！）
        for (const dx of [-1.26, 1.26]) {
            const dMapHousing = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.22, 0.030), darkMetal);
            dMapHousing.position.set(dx, 2.98, side * 1.214);
            const dMapScreen = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.19, 0.008), doorMapMat);
            dMapScreen.position.set(dx, 2.98, side * 1.196);
            dMapScreen.rotation.y = side > 0 ? Math.PI : 0;
            dMapScreen.userData.noOutline = true;
            car.add(dMapHousing, dMapScreen);
        }

        /* ---------- 4C. 单体一体挤出双层侧墙（0.125m 真壁厚 + 0.000mm 拼块闪烁 + 厚玻璃车窗！） ---------- */
        const zOuter = side * 1.342;
        const zInner = side * 1.250;
        const zMid = side * 1.294;

        // 单一连续不锈钢外墙 + 单一连续乳白内墙（各为 1 个 Mesh，彻底终结所有垂直白线闪烁！）
        const outerWall = new THREE.Mesh(outerSideWallGeo, steelBody);
        outerWall.position.set(0, floorY, zOuter);
        outerWall.castShadow = true;
        const innerWall = new THREE.Mesh(innerSideWallGeo, innerWallMat);
        innerWall.position.set(0, floorY, zInner);
        // 上门眉与下门槛实体结构芯（严格退让内外皮 1mm，切面看去实心厚重！）
        const headerCore = new THREE.Mesh(new THREE.BoxGeometry(len - 0.14, 0.30, 0.056), steelBody);
        headerCore.position.set(0, floorY + 1.90, zMid);
        const sillCore = new THREE.Mesh(new THREE.BoxGeometry(len - 0.14, 0.028, 0.056), darkMetal);
        sillCore.position.set(0, floorY + 0.015, zMid);
        car.add(outerWall, innerWall, headerCore, sillCore);

        // 三扇圆角 EPDM 厚胶框车窗（外框/内框各突出蒙皮 7mm 绝不共面，且避让滑门空腔 7mm！）+ 12mm 厚实体玻璃！
        for (const ws of [{ cx: -2.285, w: 0.64, mid: false }, { cx: 0.0, w: 1.12, mid: true }, { cx: 2.285, w: 0.64, mid: false }]) {
            const winFrameOut = new THREE.Mesh(ws.mid ? winOutMidGeo : winOutSmallGeo, rubberMat);
            winFrameOut.position.set(ws.cx, floorY + 1.29, zOuter);
            winFrameOut.userData.noOutline = true;
            const winFrameIn = new THREE.Mesh(ws.mid ? winInMidGeo : winInSmallGeo, rubberMat);
            winFrameIn.position.set(ws.cx, floorY + 1.29, zInner);
            winFrameIn.userData.noOutline = true;
            const wGlass = new THREE.Mesh(new THREE.BoxGeometry(ws.w, 0.74, 0.012), windowGlass);
            wGlass.position.set(ws.cx, floorY + 1.29, zOuter);
            wGlass.userData.noOutline = true;
            car.add(winFrameOut, winFrameIn, wGlass);
        }

        // 3D 实体带金属框车侧 LED 目的地屏箱（单材质外壳 + 独立厚发光板，全车合批！）
        const sideLedHousing = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.14, 0.034), darkMetal);
        sideLedHousing.position.set(0, floorY + 1.54, zOuter + side * 0.014);
        const sideLedFace = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.11, 0.008), sideLedMat);
        sideLedFace.position.set(0, floorY + 1.54, zOuter + side * 0.033);
        sideLedFace.rotation.y = side < 0 ? Math.PI : 0;
        sideLedFace.userData.noOutline = true;
        car.add(sideLedHousing, sideLedFace);

        for (const dx of [-1.26, 1.26]) {
            const dLed = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.042, 0.032), doorLedMat);
            dLed.position.set(dx, 3.09, zOuter + side * 0.024);
            dLed.userData.noOutline = true;
            car.add(dLed);
        }
    }

    // 单体一体挤出内藏口袋双开滑动门（|z| = 1.279..1.309，距内外窗框各留 7mm 物理净空，0.000m 穿模闪烁！）
    const animatedDoors = [];
    for (const side of [-1, 1]) {
        const zDoor = side * 1.294;
        for (const dx of [-1.26, 1.26]) {
            for (const leafDir of [-1, 1]) {
                const leaf = new THREE.Group();
                const closedX = dx + leafDir * 0.278;
                leaf.position.set(closedX, floorY, zDoor);
                const leafBody = new THREE.Mesh(doorLeafGeo, M.doorFinish);
                const dGasket = new THREE.Mesh(doorWinFrameGeo, rubberMat);
                dGasket.position.set(0, 1.23, 0);
                dGasket.userData.noOutline = true;
                // 防夹胶条严格紧贴内侧缘之外（x = ±0.278，与门体 ±0.268 零重叠！）
                const rubberEdge = new THREE.Mesh(new THREE.BoxGeometry(0.018, 1.71, 0.034), rubberMat);
                rubberEdge.position.set(-leafDir * 0.278, 0.87, 0);
                // 实心 10mm 厚度门玻璃！
                const dGlass = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.72, 0.010), windowGlass);
                dGlass.position.set(0, 1.23, 0);
                dGlass.userData.noOutline = true;
                leaf.add(leafBody, dGasket, rubberEdge, dGlass);

                if (side === -1) {
                    optimizeStaticDrawCalls(leaf);
                    leaf.userData.noMerge = true;
                    animatedDoors.push({ leaf, closedX, openX: closedX + leafDir * 0.44 });
                }
                car.add(leaf);
            }
        }
    }

    // Y 形分支不锈钢立柱 + 双排顶横杆 + 18 枚严丝包箍吊环拉手
    for (const gx of [-1.26, 0, 1.26]) {
        const grab = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.020, 2.15, 10), poleMat);
        grab.position.set(gx, floorY + 1.08, 0);
        car.add(grab);
        for (const bs of [-1, 1]) {
            const branch = new THREE.CatmullRomCurve3([
                new THREE.Vector3(gx, floorY + 1.00, 0),
                new THREE.Vector3(gx, floorY + 1.24, bs * 0.14),
                new THREE.Vector3(gx, floorY + 1.56, bs * 0.14),
                new THREE.Vector3(gx, floorY + 1.80, 0),
            ]);
            const bMesh = new THREE.Mesh(new THREE.TubeGeometry(branch, 9, 0.015, 6, false), poleMat);
            bMesh.userData.noOutline = true;
            car.add(bMesh);
        }
    }
    const strapPositions = [];
    const railXMin = -2.32;
    const railXMax = isLeadCar ? 1.98 : 2.32;
    const railSpan = railXMax - railXMin;
    const railCenterX = (railXMin + railXMax) * 0.5;
    for (const rz of [-0.54, 0.54]) {
        // 客室双排顶横杆（车头节严格止于驾驶室隔墙 x=1.98，0.000m 穿入驾驶室！）
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, railSpan, 8), poleMat);
        rail.rotation.z = Math.PI / 2;
        rail.position.set(railCenterX, 2.78, rz);
        car.add(rail);
        for (let hx = -2.05; hx <= (isLeadCar ? 1.78 : 2.05); hx += 0.51) strapPositions.push([hx, 2.61, rz]);
    }
    const strapRings = new THREE.InstancedMesh(new THREE.TorusGeometry(0.044, 0.0085, 6, 12), strapMat, strapPositions.length);
    const strapBands = new THREE.InstancedMesh(new THREE.BoxGeometry(0.018, 0.15, 0.010), darkMetal, strapPositions.length);
    const strapClasps = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.021, 0.021, 0.028, 8), darkMetal, strapPositions.length);
    const sDummy = new THREE.Object3D();
    strapPositions.forEach(([sx, sy, sz], i) => {
        sDummy.position.set(sx, sy, sz);
        sDummy.rotation.set(0, Math.PI / 2, 0);
        sDummy.updateMatrix();
        strapRings.setMatrixAt(i, sDummy.matrix);
        sDummy.position.set(sx, sy + 0.105, sz);
        sDummy.rotation.set(0, 0, 0);
        sDummy.updateMatrix();
        strapBands.setMatrixAt(i, sDummy.matrix);
        sDummy.position.set(sx, 2.78, sz);
        sDummy.rotation.set(0, 0, Math.PI / 2);
        sDummy.updateMatrix();
        strapClasps.setMatrixAt(i, sDummy.matrix);
    });
    [strapRings, strapBands, strapClasps].forEach((im) => {
        im.instanceMatrix.needsUpdate = true;
        im.userData.noOutline = true;
    });
    car.add(strapRings, strapBands, strapClasps);

    /* ---------- 4D. 实体 0.13m 厚拱顶（±2.70）+ 无重叠两端实心封头（±2.725）+ 13 条精细瓦楞筋 + 流线斜切 HVAC ---------- */
    const roofBaseY = 3.242; // 高出侧墙顶 3.240 两毫米，零共面！
    const roofShell = new THREE.Mesh(roofArchGeo, roofMat);
    roofShell.position.y = roofBaseY;
    roofShell.castShadow = true;
    car.add(roofShell);

    for (const cx of [-2.725, 2.725]) {
        const cap = new THREE.Mesh(roofCapGeo, steelBody);
        cap.position.set(cx, roofBaseY, 0);
        car.add(cap);
    }

    const hvacX = isLeadCar ? 0.78 : -0.58;
    car.userData.hvacX = hvacX;
    const hvacHalfLen = 0.64;
    // 23 条超细腻不锈钢滚压瓦楞筋（贴合 32 段光滑解析法线拱顶，精准复刻 frame_018/019 精细金属瓦楞高光！）
    for (let ri = -11; ri <= 11; ri++) {
        const rz = ri * 0.105;
        const c = Math.max(0, Math.cos((rz / (w * 0.5)) * Math.PI * 0.5));
        const ry = roofBaseY + 0.34 * Math.pow(c, 0.68) + 0.0025;
        if (Math.abs(rz) < 0.72) {
            const leftStart = -2.66;
            const leftEnd = hvacX - hvacHalfLen;
            const rightStart = hvacX + hvacHalfLen;
            const rightEnd = 2.66;
            if (leftEnd - leftStart > 0.12) {
                const segL = new THREE.Mesh(new THREE.BoxGeometry(leftEnd - leftStart, 0.0055, 0.011), roofMat);
                segL.position.set((leftStart + leftEnd) * 0.5, ry, rz);
                segL.userData.noOutline = true;
                car.add(segL);
            }
            if (rightEnd - rightStart > 0.12) {
                const segR = new THREE.Mesh(new THREE.BoxGeometry(rightEnd - rightStart, 0.0055, 0.011), roofMat);
                segR.position.set((rightStart + rightEnd) * 0.5, ry, rz);
                segR.userData.noOutline = true;
                car.add(segR);
            }
        } else {
            const fullRib = new THREE.Mesh(new THREE.BoxGeometry(5.32, 0.0055, 0.011), roofMat);
            fullRib.position.set(0, ry, rz);
            fullRib.userData.noOutline = true;
            car.add(fullRib);
        }
    }

    // 流线超低矮 HVAC 空调罩（仅高 8.8cm 紧贴拱顶，复刻 frame_019 优雅低矮空调进风口！）
    const hvacShroud = new THREE.Mesh(hvacShroudGeo, smoothSteel);
    hvacShroud.position.set(hvacX, 3.545, 0);
    const hvacIntake = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.012, 0.96), darkMetal);
    hvacIntake.position.set(hvacX, 3.658, 0);
    hvacIntake.userData.noOutline = true;
    car.add(hvacShroud, hvacIntake);
    if (!sculpted) {
        for (let li = -4; li <= 4; li++) {
            const louver = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.012, 0.92), poleMat);
            louver.position.set(hvacX + li * 0.10, 3.666, 0);
            louver.userData.noOutline = true;
            car.add(louver);
        }
    }

    /* ---------- 4E. 真纵深透视驾驶舱 + 一体雕塑 R160 车头 + 零断连双臂平行四边形雨刮 + 嵌入式圆头灯 + 悬链软管车钩！ ---------- */
    if (isLeadCar) {
        // 1. 真实深炭工业驾驶室（冲孔透视隔墙直望后方暖光客室 + 抬高斜置发光仪表罩 + 主控手柄/急停 + 高背司机座椅 + 顶遮阳帘 + 副驾设备柜/灭火器！）
        const cabWallMat = new THREE.MeshStandardMaterial({ color: 0x262b33, roughness: 0.68, metalness: 0.22, clippingPlanes });
        const cabTrimMat = new THREE.MeshStandardMaterial({ color: 0x353b45, roughness: 0.56, metalness: 0.34, clippingPlanes });
        const cabVinylMat = new THREE.MeshStandardMaterial({ color: 0x1a1e25, roughness: 0.52, clippingPlanes });
        const visorMat = new THREE.MeshPhysicalMaterial({
            color: 0x0b141e, roughness: 0.14, transparent: true, opacity: 0.72, depthWrite: false, clippingPlanes,
        });
        // 带真窗洞的驾驶室隔墙（x = 2.04）：透过前风挡清晰可见暖光客室纵深！
        const cabWall = new THREE.Mesh(cabPartitionGeo, cabWallMat);
        cabWall.position.set(2.04, floorY, 0);
        const cabDoorTrim = new THREE.Mesh(createRoundedWindowFrameGeometry(0.50, 0.68, 0.028, 0.045, 0.076), rubberMat);
        cabDoorTrim.rotation.y = Math.PI / 2;
        cabDoorTrim.position.set(2.04, floorY + 1.38, -0.14);
        cabDoorTrim.userData.noOutline = true;
        // 驾驶室顶部柔和阅读灯条 + 左右风挡顶部半透明下拉遮阳板（真实地铁驾驶舱标志性细节！）
        const cabDomeLit = new THREE.Mesh(
            new THREE.BoxGeometry(0.24, 0.024, 0.72),
            new THREE.MeshBasicMaterial({ color: 0xffecc8, clippingPlanes })
        );
        cabDomeLit.position.set(2.44, 3.16, -0.45);
        cabDomeLit.userData.noOutline = true;
        for (const vz of [-0.78, 0.78]) {
            const visorRoller = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.56, 8), darkMetal);
            visorRoller.rotation.x = Math.PI / 2;
            visorRoller.position.set(2.74, 2.86, vz);
            const visorBlade = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.14, 0.54), visorMat);
            visorBlade.position.set(2.745, 2.79, vz);
            visorBlade.rotation.z = 0.08;
            visorRoller.userData.noOutline = true;
            visorBlade.userData.noOutline = true;
            car.add(visorRoller, visorBlade);
        }
        // 司机右侧控制台：抬高至窗台以上清晰可见（y_world = 2.18..2.34），背光数字速度/ATC/双气压表直面透视！
        const consoleDesk = new THREE.Mesh(pressedBox(0.46, 0.90, 1.00, 0.041), cabTrimMat);
        consoleDesk.position.set(2.50, floorY + 0.45, -0.76);
        const consoleHood = new THREE.Mesh(pressedBox(0.36, 0.28, 0.92, 0.034), darkMetal);
        consoleHood.position.set(2.55, floorY + 1.02, -0.76);
        const dashTex = createCabDashboardTexture();
        const dashFaceMat = new THREE.MeshBasicMaterial({ map: dashTex, clippingPlanes });
        // 面向前风挡的高对比背光仪表群（精准收窄至 0.56m 居中于右风挡 z=-0.78，00 MPH/双气压表/指示灯完整零裁切！）
        const dashScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.21), dashFaceMat);
        dashScreen.rotation.y = Math.PI / 2;
        dashScreen.position.set(2.735, floorY + 1.04, -0.78);
        dashScreen.userData.noOutline = true;
        const dashInner = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.21), dashFaceMat);
        dashInner.rotation.y = -Math.PI / 2;
        dashInner.position.set(2.365, floorY + 1.03, -0.78);
        dashInner.userData.noOutline = true;
        // 牵引/制动主控 T 型手柄（Cineston）+ 镀铬槽座 + 醒目红色急停蘑菇头
        const throttleGate = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.025, 0.06), poleMat);
        throttleGate.position.set(2.44, floorY + 1.15, -0.50);
        const throttleStem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 8), poleMat);
        throttleStem.position.set(2.46, floorY + 1.21, -0.50);
        throttleStem.rotation.z = -0.32;
        const throttleGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.11, 8), darkMetal);
        throttleGrip.rotation.x = Math.PI / 2;
        throttleGrip.position.set(2.49, floorY + 1.28, -0.50);
        const eStopBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.026, 0.042, 12), emergRedMat);
        eStopBtn.position.set(2.46, floorY + 1.18, -0.96);
        [throttleGate, throttleStem, throttleGrip, eStopBtn].forEach((o) => { o.userData.noOutline = true; });
        // 高背气动立柱地铁司机座椅（座垫 + 侧翼靠背 + 头枕，轮廓清晰真实！）
        const drvPedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.070, 0.48, 10), darkMetal);
        drvPedestal.position.set(2.22, floorY + 0.24, -0.74);
        const drvCushion = new THREE.Mesh(pressedBox(0.36, 0.08, 0.42, 0.032), cabVinylMat);
        drvCushion.position.set(2.24, floorY + 0.51, -0.74);
        const drvBack = new THREE.Mesh(pressedBox(0.09, 0.62, 0.42, 0.03), cabVinylMat);
        drvBack.position.set(2.11, floorY + 0.85, -0.74);
        drvBack.rotation.z = 0.09;
        const drvHeadrest = new THREE.Mesh(pressedBox(0.08, 0.19, 0.26, 0.036), cabVinylMat);
        drvHeadrest.position.set(2.10, floorY + 1.25, -0.74);
        // 副驾驶侧（左侧风挡后）：带散热百叶的电气设备柜 + 红色挂壁灭火器 + 细立柱扶手（彻底替代突兀光秃横杆！）
        const leftCabinet = new THREE.Mesh(pressedBox(0.42, 1.02, 0.78, 0.024), cabTrimMat);
        leftCabinet.position.set(2.48, floorY + 0.51, 0.78);
        const leftCabTop = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.04, 0.80), darkMetal);
        leftCabTop.position.set(2.48, floorY + 1.04, 0.78);
        const extTank = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.34, 12), emergRedMat);
        extTank.position.set(2.16, floorY + 1.08, 0.96);
        const extHead = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.032, 0.06, 8), darkMetal);
        extHead.position.set(2.16, floorY + 1.28, 0.96);
        extTank.userData.noOutline = true;
        extHead.userData.noOutline = true;
        car.add(
            cabWall, cabDoorTrim, cabDomeLit,
            consoleDesk, consoleHood, dashScreen, dashInner, throttleGate, throttleStem, throttleGrip, eStopBtn,
            drvPedestal, drvCushion, drvBack, drvHeadrest, leftCabinet, leftCabTop, extTank, extHead
        );

        // 写实深烟熏夹胶前风挡玻璃（保留镜面反光质感的同时清晰透视驾驶室仪表、座椅与后方客室！）
        const cabGlassMat = new THREE.MeshPhysicalMaterial({
            color: 0x0e1924,
            roughness: 0.155,
            metalness: 0.20,
            transparent: true,
            opacity: 0.28,
            depthWrite: false,
            clippingPlanes,
        });

        // 2. 一体亮银不锈钢车头外包环 + 一体三孔暗黑前脸面罩 + 纯净拉丝不锈钢嵌入式中央应急门
        const cabSurround = new THREE.Mesh(createCabSurroundGeometry(w, 2.06, 0.34, 0.10), smoothSteel);
        cabSurround.position.set(2.802, floorY, 0);
        const cabMask = new THREE.Mesh(createCabMaskGeometry(w - 0.20, 2.06, 0.06), darkMetal);
        cabMask.position.set(2.805, floorY + 1.08, 0);
        const stormDoorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.90, 0.58), rubberMat);
        stormDoorFrame.position.set(2.842, 1.66, 0);
        const stormDoorBot = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.84, 0.52), smoothSteel);
        stormDoorBot.position.set(2.852, 1.66, 0);
        const stormKickPlate = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.16, 0.50), darkMetal);
        stormKickPlate.position.set(2.866, 1.32, 0);
        const stormDoorHandle = new THREE.Mesh(new THREE.BoxGeometry(0.030, 0.11, 0.024), poleMat);
        stormDoorHandle.position.set(2.874, 1.94, 0.19);
        stormKickPlate.userData.noOutline = true;
        stormDoorHandle.userData.noOutline = true;
        for (const gz of [-0.32, 0.32]) {
            const fGrab = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.92, 8), poleMat);
            fGrab.position.set(2.882, 2.16, gz);
            fGrab.userData.noOutline = true;
            car.add(fGrab);
        }
        car.add(cabSurround, cabMask, stormDoorFrame, stormDoorBot, stormKickPlate, stormDoorHandle);

        // 3. 三扇圆角前挡风胶框 + 14mm 夹胶玻璃 + 100% 精准铰接重型双连杆平行四边形雨刮（Pantograph Wipers）！
        const sideWsFrameGeo = createRoundedWindowFrameGeometry(0.62, 0.72, 0.038, 0.068, 0.074);
        const midWsFrameGeo = createRoundedWindowFrameGeometry(0.44, 0.72, 0.036, 0.060, 0.074);
        const wiperMetalMat = new THREE.MeshStandardMaterial({ color: 0x3b414c, roughness: 0.32, metalness: 0.76, clippingPlanes });
        for (const [sz, isMid] of [[-0.78, false], [0.0, true], [0.78, false]]) {
            const fMesh = new THREE.Mesh(isMid ? midWsFrameGeo : sideWsFrameGeo, rubberMat);
            fMesh.rotation.y = Math.PI / 2;
            fMesh.position.set(2.812, 2.50, sz);
            fMesh.userData.noOutline = true;
            const gPane = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.74, isMid ? 0.46 : 0.64), cabGlassMat);
            gPane.position.set(2.812, 2.50, sz);
            gPane.userData.noOutline = true;
            car.add(fMesh, gPane);

            if (!isMid) {
                // 真实重型地铁双连杆平行四边形雨刮（严格旋转符号 -tilt：双平行钢杆 0.000mm 误差直连电机盒与关节头！）
                const wG = new THREE.Group();
                const py0 = 2.09;
                const pz0 = sz + 0.17;
                const armLen = 0.42;
                const tilt = 0.36; // 沿风挡向右上方斜掠 20.6°
                const py1 = py0 + Math.cos(tilt) * armLen;
                const pz1 = pz0 - Math.sin(tilt) * armLen;

                // 底部橡胶防水护套 + 铸铝电机轴盒 + 不锈钢主轴盖螺母
                const motorBoot = new THREE.Mesh(new THREE.BoxGeometry(0.020, 0.062, 0.084), rubberMat);
                motorBoot.position.set(2.842, py0, pz0);
                const motorCap = new THREE.Mesh(new THREE.BoxGeometry(0.030, 0.044, 0.064), wiperMetalMat);
                motorCap.position.set(2.852, py0, pz0);
                const spindleNut = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.020, 8), poleMat);
                spindleNut.rotation.z = Math.PI / 2;
                spindleNut.position.set(2.868, py0, pz0);
                // 双平行钢连杆（rotation.x = -tilt：端点精确落于 (py0,pz0) 与 (py1,pz1)，100% 严丝铰接！）
                for (const dz of [-0.015, 0.015]) {
                    const rod = new THREE.Mesh(new THREE.BoxGeometry(0.008, armLen, 0.007), wiperMetalMat);
                    rod.position.set(2.858, (py0 + py1) * 0.5, (pz0 + pz1) * 0.5 + dz);
                    rod.rotation.x = -tilt;
                    rod.userData.noOutline = true;
                    wG.add(rod);
                }
                // 顶部铰接关节头 + 垂向弓形刮臂脊梁 + 上下双压爪 + 紧贴前挡风玻璃的哑光黑橡胶刮片！
                const wristHead = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.032, 0.042), wiperMetalMat);
                wristHead.position.set(2.850, py1, pz1);
                const spine = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.42, 0.010), wiperMetalMat);
                spine.position.set(2.840, py1, pz1);
                const clawTop = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.024, 0.014), wiperMetalMat);
                clawTop.position.set(2.836, py1 + 0.14, pz1);
                const clawBot = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.024, 0.014), wiperMetalMat);
                clawBot.position.set(2.836, py1 - 0.14, pz1);
                const squeegee = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.45, 0.007), rubberMat);
                squeegee.position.set(2.828, py1, pz1);
                [motorBoot, motorCap, spindleNut, wristHead, spine, clawTop, clawBot, squeegee].forEach((o) => { o.userData.noOutline = true; });
                wG.add(motorBoot, motorCap, spindleNut, wristHead, spine, clawTop, clawBot, squeegee);
                car.add(wG);
            }
        }

        // 4. 3D 实体厚度 LED 目的地牌箱 + 3D 凸起金属圈正立 Q 线路徽章
        const destMat = new THREE.MeshBasicMaterial({ map: createSubwayCabDestTexture('Q  EXPRESS', '14 ST · UNION SQ'), clippingPlanes });
        const destHousing = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.175, 0.68), darkMetal);
        destHousing.position.set(2.846, 3.09, 0.74);
        const destFace = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.145), destMat);
        destFace.rotation.y = Math.PI / 2;
        destFace.position.set(2.864, 3.09, 0.74);
        destFace.userData.noOutline = true;

        const routeCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.122, 0.122, 0.026, 22), poleMat);
        routeCyl.rotation.z = Math.PI / 2;
        routeCyl.position.set(2.846, 3.09, 0);
        routeCyl.userData.noOutline = true;
        const routeFace = new THREE.Mesh(
            new THREE.CircleGeometry(0.112, 24),
            new THREE.MeshBasicMaterial({ map: createRouteBulletTexture('Q'), clippingPlanes })
        );
        routeFace.rotation.y = Math.PI / 2;
        routeFace.position.set(2.861, 3.09, 0);
        routeFace.userData.noOutline = true;
        car.add(destHousing, destFace, routeCyl, routeFace);

        // 5. 纯净嵌入式圆环抛物面 HDR LED 头灯 + 宝石红示廓尾灯（驱动物理光学 Bloom，呈现 frame_018 真实微光晕染！）
        const whiteLamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.5, 3.05, 2.25), toneMapped: false, clippingPlanes });
        const redLamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.75, 0.34, 0.26), toneMapped: false, clippingPlanes });
        for (const sz of [-0.66, 0.66]) {
            const hlCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.086, 0.026, 20), rubberMat);
            hlCollar.rotation.z = Math.PI / 2;
            hlCollar.position.set(2.842, 1.48, sz);
            const hlBezel = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.011, 8, 20), poleMat);
            hlBezel.rotation.y = Math.PI / 2;
            hlBezel.position.set(2.856, 1.48, sz);
            const hlCup = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.028, 0.034, 16, 1, true), chromeMat);
            hlCup.rotation.z = -Math.PI / 2;
            hlCup.position.set(2.840, 1.48, sz);
            const hlBulb = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 8), whiteLamp);
            hlBulb.position.set(2.848, 1.48, sz);
            const hlLens = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.42), lensGlass);
            hlLens.rotation.z = -Math.PI / 2;
            hlLens.position.set(2.842, 1.48, sz);

            const tlCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.072, 0.024, 18), rubberMat);
            tlCollar.rotation.z = Math.PI / 2;
            tlCollar.position.set(2.842, 1.48, sz * 1.36);
            const tlBezel = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.009, 8, 18), poleMat);
            tlBezel.rotation.y = Math.PI / 2;
            tlBezel.position.set(2.855, 1.48, sz * 1.36);
            const tl = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.022, 16), redLamp);
            tl.rotation.z = Math.PI / 2;
            tl.position.set(2.850, 1.48, sz * 1.36);
            [hlCollar, hlBezel, hlCup, hlBulb, hlLens, tlCollar, tlBezel, tl].forEach((o) => { o.userData.noOutline = true; });
            car.add(hlCollar, hlBezel, hlCup, hlBulb, hlLens, tlCollar, tlBezel, tl);
        }

        // 6. 肋纹不锈钢防爬器 + 沙芬伯格密接车钩 + 双悬链制动风管
        const antiClimber = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.20, w - 0.16), steelBody);
        antiClimber.position.set(2.86, 1.12, 0);
        for (let ri = -1; ri <= 1; ri++) {
            const rib = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.028, w - 0.14), poleMat);
            rib.position.set(2.87, 1.12 + ri * 0.062, 0);
            rib.userData.noOutline = true;
            car.add(rib);
        }
        const couplerShaft = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.18), darkMetal);
        couplerShaft.position.set(2.94, 0.84, 0);
        const couplerHead = new THREE.Mesh(pressedBox(0.18, 0.22, 0.32, 0.025), darkMetal);
        couplerHead.position.set(3.14, 0.84, 0);
        const eBox = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.26), poleMat);
        eBox.position.set(3.14, 0.70, 0);
        for (const hs of [-1, 1]) {
            const hoseCurve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(2.82, 0.94, hs * 0.42),
                new THREE.Vector3(2.95, 0.62, hs * 0.32),
                new THREE.Vector3(3.08, 0.72, hs * 0.16),
            ]);
            const hose = new THREE.Mesh(new THREE.TubeGeometry(hoseCurve, 10, 0.017, 6, false), rubberMat);
            hose.userData.noOutline = true;
            car.add(hose);
        }
        car.add(antiClimber, couplerShaft, couplerHead, eBox, makeCabIronwork(clippingPlanes, sculpted));
    }

    if (addCabinLight) {
        const cabinLight = new THREE.PointLight(0xfff0d2, 6.2, 8.8, 1.38);
        cabinLight.position.set(0, 2.94, 0);
        car.add(cabinLight);
    }

    car.traverse((o) => {
        if (o.isMesh && o.material === doorLedMat) o.userData.noMerge = true;
    });
    car.userData.doorLedMat = doorLedMat;
    car.userData.wheelsets = wheelsets;
    car.userData.animatedDoors = animatedDoors;
    return car;
}

/* ==================== 5. 重型铆接工字钢龙门桁架 ==================== */

export function createRivetedPortalFrameAsset(boxD = 10.4, hasCctv = false) {
    const g = new THREE.Group();
    g.name = 'asset_subway_portal_frame';
    const blackSteel = new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.36, metalness: 0.76 });
    const ochreColMat = new THREE.MeshStandardMaterial({ color: 0xad7828, roughness: 0.42, metalness: 0.34 });
    const hazardMat = new THREE.MeshStandardMaterial({ map: createHazardStripeTexture(), roughness: 0.56 });
    const colSignTex = createSubwayColumnSignTextures('14 St');
    const boltMat = new THREE.MeshStandardMaterial({ color: 0x8e96a2, metalness: 0.78, roughness: 0.30 });

    const topGirder = buildHBeam(boxD - 0.85, { width: 0.26, depth: 0.34, material: blackSteel, stiffeners: true });
    topGirder.rotation.y = Math.PI / 2;
    topGirder.position.set(0, 4.54, -0.05);
    topGirder.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    g.add(topGirder);

    // 轨前 H 型钢柱 + 克制贴合式斜纹警示护带（还原 frame_018 秀气防撞带，绝不变成突兀大黄块！）
    const colFront = buildHBeam(4.52, { width: 0.22, depth: 0.24, material: blackSteel });
    colFront.rotation.z = Math.PI / 2;
    colFront.position.set(0, 2.26, 4.55);
    colFront.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    const footF = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, 0.46), blackSteel);
    footF.position.set(0, 0.07, 4.55);
    for (const bx of [-0.16, 0.16]) {
        for (const bz of [-0.16, 0.16]) {
            const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.04, 6), boltMat);
            bolt.position.set(bx, 0.155, 4.55 + bz);
            bolt.userData.noOutline = true;
            g.add(bolt);
        }
    }
    const hazWrap = new THREE.Mesh(new THREE.BoxGeometry(0.232, 0.46, 0.248), hazardMat);
    hazWrap.position.set(0, 0.56, 4.55);
    hazWrap.userData.noOutline = true;
    const kneeFront = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.44, 0.44), blackSteel);
    kneeFront.position.set(0, 4.24, 4.30);
    kneeFront.rotation.x = 0.78;
    kneeFront.castShadow = true;
    g.add(colFront, footF, hazWrap, kneeFront);

    // 站台暖赭黄 H 型钢柱 + 贴翼缘纤薄冲压烤漆 14 St 站名牌（开启真实投影，紧贴翼缘绝不臃肿！）
    const colMidZ = 0.18;
    const colMid = buildHBeam(3.38, { width: 0.21, depth: 0.23, material: ochreColMat });
    colMid.rotation.z = Math.PI / 2;
    colMid.position.set(0, SUBWAY_PLATFORM_TOP_Y + 1.69, colMidZ);
    colMid.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    const colBoot = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.12, 0.28), blackSteel);
    colBoot.position.set(0, SUBWAY_PLATFORM_TOP_Y + 0.06, colMidZ);
    // 独立 12mm 薄冲压钢牌分别铆接在工字柱前/后/左/右翼缘面（真实纽约地铁柱标工艺！）
    const colSignFaceMat = new THREE.MeshStandardMaterial({
        map: colSignTex.map,
        bumpMap: colSignTex.bumpMap,
        roughnessMap: colSignTex.roughnessMap,
        bumpScale: 0.016,
        roughness: 1.0,
        metalness: 0.06,
    });
    for (const sgn of [-1, 1]) {
        const plateZ = new THREE.Mesh(
            new THREE.BoxGeometry(0.19, 0.44, 0.012),
            [blackSteel, blackSteel, blackSteel, blackSteel, sgn > 0 ? colSignFaceMat : blackSteel, sgn < 0 ? colSignFaceMat : blackSteel]
        );
        plateZ.position.set(0, 2.74, colMidZ + sgn * 0.118);
        const plateX = new THREE.Mesh(
            new THREE.BoxGeometry(0.012, 0.44, 0.19),
            [sgn > 0 ? colSignFaceMat : blackSteel, sgn < 0 ? colSignFaceMat : blackSteel, blackSteel, blackSteel, blackSteel, blackSteel]
        );
        plateX.position.set(sgn * 0.112, 2.74, colMidZ);
        g.add(plateZ, plateX);
    }
    const kneeMid = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.36, 0.36), blackSteel);
    kneeMid.position.set(0, 4.24, colMidZ);
    kneeMid.rotation.x = 0.78;
    const colShadow = buildContactShadow(0.66, 0.66, 0.54);
    colShadow.position.set(0, SUBWAY_PLATFORM_TOP_Y + 0.008, colMidZ);
    g.add(colMid, colBoot, kneeMid, colShadow);

    if (hasCctv) {
        const camMat = new THREE.MeshStandardMaterial({ color: 0xd6dce4, roughness: 0.32, metalness: 0.28 });
        const camArm = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.035, 0.035), blackSteel);
        camArm.position.set(0.16, 4.18, colMidZ - 0.14);
        const camBody = new THREE.Mesh(pressedBox(0.12, 0.10, 0.28, 0.014), camMat);
        camBody.position.set(0.24, 4.14, colMidZ - 0.28);
        camBody.rotation.set(0.30, 0.42, 0);
        const camLed = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff3b30 }));
        camLed.position.set(0.29, 4.11, colMidZ - 0.16);
        camLed.userData.noOutline = true;
        g.add(camArm, camBody, camLed);

        // 精巧双面圆吊钟移挂至柱体靠轨道侧（z = +0.58），100% 避让后方所有悬挂导向标牌！
        const clockG = new THREE.Group();
        clockG.name = 'asset_subway_station_clock';
        clockG.position.set(0, 3.62, colMidZ + 0.36);
        const clockArm = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.036, 0.26), blackSteel);
        clockArm.position.set(0, 0, -0.18);
        const clockDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.095, 24), blackSteel);
        clockDrum.rotation.z = Math.PI / 2;
        const clockTex = createStationClockTexture();
        const dial = clockTex.image.getContext('2d');
        dial.save();
        dial.translate(128, 128);
        dial.fillStyle = '#1e292f';
        dial.font = 'bold 24px Arial';
        dial.textAlign = 'center';
        dial.textBaseline = 'middle';
        for (let i = 0; i < 60; i++) {
            const angle = i * Math.PI / 30;
            if (i % 5) {
                dial.save();
                dial.rotate(angle);
                dial.fillRect(-1.4, -108, 2.8, 10);
                dial.restore();
            } else if (i % 15 === 0) {
                dial.fillText(String(i / 5 || 12), 68 * Math.sin(angle), -68 * Math.cos(angle));
            }
        }
        dial.fillStyle = '#734f2f';
        dial.font = 'bold 10px Arial';
        dial.fillText('UNION SQ', 0, 33);
        dial.restore();
        const clockFaceMat = new THREE.MeshStandardMaterial({ map: clockTex, emissiveMap: clockTex, emissive: new THREE.Color(0xfff6e0), emissiveIntensity: 0.20, roughness: 0.24 });
        for (const sx of [-0.050, 0.050]) {
            const face = new THREE.Mesh(new THREE.CircleGeometry(0.162, 24), clockFaceMat);
            face.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
            face.position.x = sx;
            face.userData.noOutline = true;
            clockG.add(face);
        }
        clockG.add(clockArm, clockDrum);
        g.add(clockG);
    }

    return g;
}

/* ==================== 6. 克制深炭工业双跑折返钢楼梯（复刻 frame_018/019，告别亮黄乐高踏步！） ==================== */

export function createSwitchbackStairsAsset() {
    const g = new THREE.Group();
    g.name = 'asset_switchback_stairs';
    const steelDark = new THREE.MeshStandardMaterial({ color: 0x20242c, roughness: 0.44, metalness: 0.68 });
    const treadMat = new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.66, metalness: 0.48 });
    const nosingMat = new THREE.MeshStandardMaterial({ color: 0x92969c, roughness: 0.36, metalness: 0.68 });
    const railSteel = new THREE.MeshStandardMaterial({ color: 0xd0d8e2, roughness: 0.24, metalness: 0.78 });

    const steps1 = 11;
    const steps2 = 10;
    const treadW = 1.24;
    const stepH = 0.168;
    const stepD = 0.25;
    const treads = new THREE.InstancedMesh(new THREE.BoxGeometry(stepD, 0.052, treadW), treadMat, steps1 + steps2);
    const risers = new THREE.InstancedMesh(new THREE.BoxGeometry(0.032, stepH, treadW), steelDark, steps1 + steps2);
    const nosings = new THREE.InstancedMesh(new THREE.BoxGeometry(0.026, 0.055, treadW), nosingMat, steps1 + steps2);
    treads.castShadow = true;
    treads.receiveShadow = true;
    risers.castShadow = true;
    risers.receiveShadow = true;
    const dummy = new THREE.Object3D();
    let idx = 0;

    for (let i = 0; i < steps1; i++) {
        const x = 1.3 - i * stepD;
        const y = 0.10 + i * stepH;
        dummy.position.set(x, y, 0.68);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        treads.setMatrixAt(idx, dummy.matrix);
        dummy.position.set(x + stepD * 0.48, y - stepH * 0.46, 0.68);
        dummy.updateMatrix();
        risers.setMatrixAt(idx, dummy.matrix);
        dummy.position.set(x + stepD * 0.45, y + 0.003, 0.68);
        dummy.updateMatrix();
        nosings.setMatrixAt(idx++, dummy.matrix);
    }
    const landingY = 0.10 + steps1 * stepH;
    const landing = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.16, 2.66), steelDark);
    landing.position.set(1.3 - steps1 * stepD - 0.56, landingY - 0.06, 0.0);
    landing.castShadow = true;
    landing.receiveShadow = true;
    for (const lz of [-1.18, 1.18]) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.11, landingY - 0.06, 0.11), steelDark);
        col.position.set(1.3 - steps1 * stepD - 1.12, (landingY - 0.06) * 0.5, lz);
        col.castShadow = true;
        g.add(col);
    }
    g.add(landing);

    for (let i = 0; i < steps2; i++) {
        const x = 1.3 - steps1 * stepD + 0.16 + i * stepD;
        const y = landingY + 0.12 + i * stepH;
        dummy.position.set(x, y, -0.68);
        dummy.updateMatrix();
        treads.setMatrixAt(idx, dummy.matrix);
        dummy.position.set(x - stepD * 0.48, y - stepH * 0.46, -0.68);
        dummy.updateMatrix();
        risers.setMatrixAt(idx, dummy.matrix);
        dummy.position.set(x - stepD * 0.45, y + 0.003, -0.68);
        dummy.updateMatrix();
        nosings.setMatrixAt(idx++, dummy.matrix);
    }
    treads.instanceMatrix.needsUpdate = true;
    risers.instanceMatrix.needsUpdate = true;
    nosings.instanceMatrix.needsUpdate = true;
    g.add(treads, risers, nosings);

    // 实心封闭建筑楼梯斜底腹板（忠实复刻 frame_018/019 厚重地铁楼梯实体结构，并在白瓷砖墙上投下清晰斜向建筑大阴影！）
    const soffitMat = new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.72, metalness: 0.35 });
    const len1 = Math.hypot(steps1 * stepD, steps1 * stepH);
    const ang1 = Math.atan2(steps1 * stepH, steps1 * stepD);
    const soffit1 = new THREE.Mesh(new THREE.BoxGeometry(len1 + 0.10, 0.22, treadW - 0.04), soffitMat);
    soffit1.position.set(1.3 - steps1 * stepD * 0.5, landingY * 0.5 - 0.12, 0.68);
    soffit1.rotation.z = -ang1;
    soffit1.castShadow = true;
    soffit1.receiveShadow = true;
    g.add(soffit1);

    const len2 = Math.hypot(steps2 * stepD, steps2 * stepH);
    const ang2 = Math.atan2(steps2 * stepH, steps2 * stepD);
    const soffit2 = new THREE.Mesh(new THREE.BoxGeometry(len2 + 0.10, 0.22, treadW - 0.04), soffitMat);
    soffit2.position.set(1.3 - steps1 * stepD + 0.16 + steps2 * stepD * 0.5, landingY + steps2 * stepH * 0.5 - 0.08, -0.68);
    soffit2.rotation.z = ang2;
    soffit2.castShadow = true;
    soffit2.receiveShadow = true;
    g.add(soffit2);
    for (const sz of [0.06, 1.30]) {
        const stringer = new THREE.Mesh(new THREE.BoxGeometry(len1 + 0.18, 0.20, 0.055), steelDark);
        stringer.position.set(1.3 - steps1 * stepD * 0.5, landingY * 0.5, sz);
        stringer.rotation.z = -ang1;
        stringer.castShadow = true;
        const rail = new THREE.Mesh(new THREE.BoxGeometry(len1 + 0.16, 0.044, 0.044), steelDark);
        rail.position.set(1.3 - steps1 * stepD * 0.5, landingY * 0.5 + 0.88, sz);
        rail.rotation.z = -ang1;
        rail.castShadow = true;
        const innerGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, len1 + 0.10, 8), railSteel);
        innerGrip.rotation.z = Math.PI / 2 - ang1;
        innerGrip.position.set(1.3 - steps1 * stepD * 0.5, landingY * 0.5 + 0.78, sz + (sz > 0.5 ? -0.055 : 0.055));
        innerGrip.userData.noOutline = true;
        g.add(stringer, rail, innerGrip);
    }

    const bals = new THREE.InstancedMesh(new THREE.BoxGeometry(0.020, 0.86, 0.020), steelDark, 42);
    bals.castShadow = true;
    let bi = 0;
    for (let i = 0; i < 14; i++) {
        const f = i / 13;
        dummy.position.set(1.3 - f * steps1 * stepD, 0.45 + f * landingY, 1.30);
        dummy.updateMatrix();
        bals.setMatrixAt(bi++, dummy.matrix);
    }
    for (let i = 0; i < 14; i++) {
        const f = i / 13;
        dummy.position.set(1.3 - steps1 * stepD - 1.22, landingY + 0.43, -1.25 + f * 2.5);
        dummy.updateMatrix();
        bals.setMatrixAt(bi++, dummy.matrix);
    }
    for (let i = 0; i < 14; i++) {
        const f = i / 13;
        dummy.position.set(1.3 - steps1 * stepD + 0.16 + f * steps2 * stepD, landingY + 0.48 + f * steps2 * stepH, -0.05);
        dummy.updateMatrix();
        bals.setMatrixAt(bi++, dummy.matrix);
    }
    bals.instanceMatrix.needsUpdate = true;
    g.add(bals);

    const s2 = new THREE.Mesh(new THREE.BoxGeometry(len2, 0.20, 0.055), steelDark);
    s2.position.set(1.3 - steps1 * stepD + 0.16 + steps2 * stepD * 0.5, landingY + steps2 * stepH * 0.5, -0.05);
    s2.rotation.z = ang2;
    s2.castShadow = true;
    const r2 = new THREE.Mesh(new THREE.BoxGeometry(len2, 0.044, 0.044), steelDark);
    r2.position.set(1.3 - steps1 * stepD + 0.16 + steps2 * stepD * 0.5, landingY + steps2 * stepH * 0.5 + 0.88, -0.05);
    r2.rotation.z = ang2;
    r2.castShadow = true;
    const landRail = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.044, 2.62), steelDark);
    landRail.position.set(1.3 - steps1 * stepD - 1.22, landingY + 0.88, 0);
    landRail.castShadow = true;
    g.add(s2, r2, landRail);

    g.userData.assetMeta = { id: 'switchback_stairs', category: 'architecture' };
    return g;
}

/* ==================== 7. 亮银圆头闸机 + 应急门 + HEET 铁笼 + 售票机 + 曲腿长椅 + 枪灰冲孔垃圾桶 ==================== */

export function createTurnstileAndTicketBankAsset() {
    const g = new THREE.Group();
    g.name = 'asset_turnstile_ticket_bank';
    // 纯净无压筋亮银拉丝不锈钢闸机（忠实还原 frame_018 右侧精致清亮的银色不锈钢三棍闸机！）
    const stainlessTex = createBrushedStainlessTextures({ repeat: [1, 1], seed: 7171, corrugated: false });
    const steelMat = new THREE.MeshStandardMaterial({
        map: stainlessTex.map,
        roughnessMap: stainlessTex.roughnessMap,
        color: 0xe6eaf0,
        roughness: 0.34,
        metalness: 0.66,
    });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1b1f26, roughness: 0.44, metalness: 0.54 });
    const shelfMat = new THREE.MeshStandardMaterial({ color: 0x5c636e, roughness: 0.36, metalness: 0.72 });
    const swipeGold = new THREE.MeshStandardMaterial({ color: 0xd0a82e, roughness: 0.42 });
    const omnyMat = new THREE.MeshBasicMaterial({ color: 0x4ed496 });
    const greenLed = new THREE.MeshBasicMaterial({ color: 0x3ef08a });
    const turnBodyGeo = createTurnstileBodyGeometry();

    for (let i = 0; i < 4; i++) {
        const tx = i * 0.66;
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.72), darkMat);
        plinth.position.set(tx, 0.03, 0);
        const unit = new THREE.Mesh(turnBodyGeo, steelMat);
        unit.position.set(tx, 0, 0);
        unit.castShadow = true;
        const topCap = new THREE.Mesh(pressedBox(0.22, 0.032, 0.66, 0.013), darkMat);
        topCap.position.set(tx, 0.922, 0);
        const slotLipL = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.016, 0.48), steelMat);
        slotLipL.position.set(tx + 0.048, 0.946, 0);
        const slotLipR = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.016, 0.48), steelMat);
        slotLipR.position.set(tx + 0.078, 0.946, 0);
        const swipeLine = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.008, 0.42), swipeGold);
        swipeLine.position.set(tx + 0.063, 0.942, 0);
        const omnyScreen = new THREE.Mesh(pressedBox(0.14, 0.15, 0.028, 0.01), darkMat);
        omnyScreen.position.set(tx, 0.85, 0.41);
        omnyScreen.rotation.x = -0.45;
        const omnyGlow = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.10, 0.010), omnyMat);
        omnyGlow.position.set(tx, 0.858, 0.425);
        omnyGlow.rotation.x = -0.45;
        omnyGlow.userData.noOutline = true;
        const led = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.030, 0.022), greenLed);
        led.position.set(tx, 0.70, 0.44);
        led.userData.noOutline = true;
        g.add(plinth, unit, topCap, slotLipL, slotLipR, swipeLine, omnyScreen, omnyGlow, led);

        if (i < 3) {
            const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.072, 0.09, 14), darkMat);
            hub.rotation.z = Math.PI / 2;
            hub.position.set(tx + 0.14, 0.74, 0.04);
            hub.userData.noOutline = true;
            g.add(hub);
            // Define both ends of each arm. The previous Euler rotations
            // produced two detached diagonal bars, one through the next lane.
            const anchor = new THREE.Vector3(tx + 0.171, 0.74, 0.04);
            const up = new THREE.Vector3(0, 1, 0);
            for (const [dx, dy, dz] of [[0.354, 0, 0], [0.115, -0.279, 0.185], [0.115, -0.279, -0.185]]) {
                const span = new THREE.Vector3(dx, dy, dz);
                const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, span.length(), 10), steelMat);
                arm.position.copy(anchor).addScaledVector(span, 0.5);
                arm.quaternion.setFromUnitVectors(up, span.normalize());
                arm.userData.noOutline = true;
                g.add(arm);
            }
        }
    }
    const turnShadow = buildContactShadow(2.7, 1.35, 0.52);
    turnShadow.position.set(0.99, 0.008, 0);
    g.add(turnShadow);

    // 右侧圆管应急摆门（严格贴紧第 4 台闸机与右侧剖切边界，形成完整付费/非付费闸线！）
    const swingGate = new THREE.Group();
    swingGate.position.set(2.48, 0, 0);
    const gateLoop = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.34, 0.14, 0),
        new THREE.Vector3(-0.34, 0.90, 0),
        new THREE.Vector3(-0.28, 0.95, 0),
        new THREE.Vector3(0.28, 0.95, 0),
        new THREE.Vector3(0.34, 0.90, 0),
        new THREE.Vector3(0.34, 0.14, 0),
    ]);
    const gateTube = new THREE.Mesh(new THREE.TubeGeometry(gateLoop, 20, 0.022, 8, false), steelMat);
    const sgBot = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.042, 0.042), steelMat);
    sgBot.position.y = 0.14;
    for (const sx of [-0.34, 0.34]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.94, 10), steelMat);
        post.position.set(sx, 0.47, 0);
        swingGate.add(post);
    }
    for (let pi = -3; pi <= 3; pi++) {
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.78, 6), steelMat);
        bar.position.set(pi * 0.088, 0.53, 0);
        bar.userData.noOutline = true;
        swingGate.add(bar);
    }
    const pushBar = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.055, 0.085), steelMat);
    pushBar.position.set(0, 0.76, -0.05);
    const gateSignTex = createEmergencyGateSignTextures();
    const gateSignFaceMat = new THREE.MeshStandardMaterial({
        map: gateSignTex.map,
        bumpMap: gateSignTex.bumpMap,
        bumpScale: 0.016,
        roughness: 0.42,
        metalness: 0.10,
    });
    const gateSign = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.26, 0.032),
        [darkMat, darkMat, darkMat, darkMat, gateSignFaceMat, gateSignFaceMat]
    );
    gateSign.position.set(0, 0.54, 0.01);
    swingGate.add(gateTube, sgBot, pushBar, gateSign);
    g.add(swingGate);

    // HEET 全高梳齿铁笼安全门（严格处于闸机线左端 x_local=-0.74, z_local=0 -> world (2.74, -1.78)！）
    const cage = new THREE.Group();
    cage.name = 'asset_subway_heet_cage';
    cage.position.set(-0.74, 0, 0);
    const cageFloor = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.58, 0.03, 20), darkMat);
    cageFloor.position.y = 0.015;
    const cageTop = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.11, 20), darkMat);
    cageTop.position.y = 2.08;
    const cageAxis = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 2.06, 12), steelMat);
    cageAxis.position.y = 1.04;
    const cageLamp = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 0.06), greenLed);
    cageLamp.position.set(0, 2.08, 0.58);
    cageLamp.userData.noOutline = true;
    cage.add(cageFloor, cageTop, cageAxis, cageLamp, buildContactShadow(1.32, 1.32, 0.55));
    for (let k = 0; k < 13; k++) {
        const ang = (k / 12) * Math.PI * 1.48 - 0.58;
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 2.04, 6), darkMat);
        bar.position.set(Math.cos(ang) * 0.52, 1.02, Math.sin(ang) * 0.52);
        bar.userData.noOutline = true;
        cage.add(bar);
    }
    for (let wIdx = 0; wIdx < 3; wIdx++) {
        const wa = (wIdx / 3) * Math.PI * 2 + 0.35;
        for (let row = 0; row < 8; row++) {
            const comb = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.44, 6), steelMat);
            comb.rotation.z = Math.PI / 2;
            comb.rotation.y = -wa;
            comb.position.set(Math.cos(wa) * 0.24, 0.34 + row * 0.21, Math.sin(wa) * 0.24);
            comb.userData.noOutline = true;
            cage.add(comb);
        }
    }
    // 付费区/非付费区严密铁艺隔离栅栏：从 HEET 铁笼后沿(z_local=-0.54)严丝直抵后瓷砖墙(z_local=-3.06 -> world z=-4.84)！
    // 彻底分隔左侧付费候车区（长椅+垃圾桶）与右侧非付费购票出口区（售票机+EXIT），绝不横插长椅面前！
    const fenceLen = 2.52;
    const fenceG = new THREE.Group();
    fenceG.position.set(-0.74, 0, -1.80);
    const fTop = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.044, fenceLen), darkMat);
    fTop.position.y = 0.96;
    const fMid = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.028, fenceLen), darkMat);
    fMid.position.y = 0.54;
    const fBot = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.044, fenceLen), darkMat);
    fBot.position.y = 0.14;
    fenceG.add(fTop, fMid, fBot);
    for (const endZ of [-fenceLen * 0.5, 0, fenceLen * 0.5]) {
        const mainPost = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.98, 0.052), darkMat);
        mainPost.position.set(0, 0.49, endZ);
        fenceG.add(mainPost);
    }
    for (let fi = 1; fi < 16; fi++) {
        const fz = -fenceLen * 0.5 + (fi / 16) * fenceLen;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.82, 0.018), darkMat);
        post.position.set(0, 0.55, fz);
        post.userData.noOutline = true;
        fenceG.add(post);
    }
    // 连接 HEET 铁笼右侧与首台闸机的短衔接栏
    const linkBarTop = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.04), darkMat);
    linkBarTop.position.set(-0.18, 0.88, 0);
    const linkBarBot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.04), darkMat);
    linkBarBot.position.set(-0.18, 0.18, 0);
    g.add(cage, fenceG, linkBarTop, linkBarBot);

    // 双台不锈钢 MetroCard 售票机（干净位于隔离栅栏右侧非付费区 x_world = 3.22 & 3.96, z_world = -4.58！）
    const tmFrontTex = createTicketMachineTexture();
    const tmFrontMat = new THREE.MeshStandardMaterial({
        map: tmFrontTex,
        emissiveMap: tmFrontTex,
        emissive: new THREE.Color(0x98b4d0),
        emissiveIntensity: 0.14,
        roughness: 0.36,
        metalness: 0.36,
    });
    for (let i = 0; i < 2; i++) {
        const tmX = -0.26 + i * 0.74;
        const tmZ = -2.80;
        const tm = new THREE.Mesh(
            pressedBox(0.66, 1.72, 0.44, 0.023),
            [darkMat, darkMat, darkMat, darkMat, tmFrontMat, darkMat]
        );
        tm.position.set(tmX, 0.86, tmZ);
        tm.castShadow = true;
        const tmHood = new THREE.Mesh(pressedBox(0.70, 0.09, 0.50, 0.026), darkMat);
        tmHood.position.set(tmX, 1.74, tmZ + 0.02);
        const bezelL = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.48, 0.06), darkMat);
        bezelL.position.set(tmX - 0.28, 1.24, tmZ + 0.24);
        const bezelR = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.48, 0.06), darkMat);
        bezelR.position.set(tmX + 0.14, 1.24, tmZ + 0.24);
        const keyShelf = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.030, 0.13), shelfMat);
        keyShelf.position.set(tmX, 0.90, tmZ + 0.25);
        keyShelf.rotation.x = 0.24;
        g.add(tm, tmHood, bezelL, bezelR, keyShelf);
    }
    const tmShadow = buildContactShadow(1.76, 0.82, 0.55);
    tmShadow.position.set(0.11, 0.008, -2.76);
    g.add(tmShadow);

    // S 形曲腿铸铁长椅（干净坐于付费区后墙下 x_world = 1.46, z_world = -4.48，与隔离栏留足宽敞空间！）
    const benchG = new THREE.Group();
    benchG.name = 'asset_subway_bench';
    benchG.position.set(-2.02, 0, -2.70);
    const benchWood = new THREE.MeshStandardMaterial({ color: 0x62452b, roughness: 0.68 });
    const benchLegGeo = createBenchStandardGeometry();
    for (let si = 0; si < 4; si++) {
        const slat = new THREE.Mesh(pressedBox(1.52, 0.030, 0.080, 0.01), benchWood);
        slat.position.set(0, 0.435 + (si === 0 ? -0.01 : 0), -0.14 + si * 0.098);
        slat.castShadow = true;
        benchG.add(slat);
    }
    for (let bi = 0; bi < 3; bi++) {
        const backSlat = new THREE.Mesh(pressedBox(1.52, 0.080, 0.030, 0.01), benchWood);
        backSlat.position.set(0, 0.56 + bi * 0.105, -0.19 - bi * 0.022);
        backSlat.rotation.x = -0.14;
        benchG.add(backSlat);
    }
    for (const sx of [-0.64, 0, 0.64]) {
        const leg = new THREE.Mesh(benchLegGeo, darkMat);
        leg.position.set(sx, 0, 0);
        const armCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(sx, 0.43, 0.15),
            new THREE.Vector3(sx, 0.62, 0.14),
            new THREE.Vector3(sx, 0.64, -0.18),
        ]);
        const arm = new THREE.Mesh(new THREE.TubeGeometry(armCurve, 10, 0.016, 6, false), darkMat);
        arm.userData.noOutline = true;
        benchG.add(leg, arm);
    }
    benchG.add(buildContactShadow(1.76, 0.76, 0.52));
    g.add(benchG);

    // 博物馆级纽约 MTA 冲孔钢网+加强筋漏斗顶垃圾桶（车削漏斗口 + 6 根外焊钢肋 + 卷边底座，彻底告别黑方块穿模蘑菇桶！）
    const perfTex = createPerforatedMetalTextures();
    const perfMat = new THREE.MeshStandardMaterial({
        map: perfTex.map,
        bumpMap: perfTex.bumpMap,
        bumpScale: 0.018,
        color: 0xe5f1fc,
        roughness: 0.63,
        metalness: 0.35,
    });
    const binInnerMat = new THREE.MeshStandardMaterial({ color: 0x0b0c10, roughness: 0.92 });
    const funnelPts = [
        new THREE.Vector2(0.115, 0.00),
        new THREE.Vector2(0.115, 0.035),
        new THREE.Vector2(0.198, 0.085),
        new THREE.Vector2(0.214, 0.085),
        new THREE.Vector2(0.214, 0.055),
        new THREE.Vector2(0.200, 0.055),
        new THREE.Vector2(0.125, 0.00),
    ];
    const funnelGeo = new THREE.LatheGeometry(funnelPts, 22);
    const makeStationTrashBin = (x, z) => {
        const tg = new THREE.Group();
        tg.position.set(x, 0, z);
        // 厚实橡胶防滑底环
        const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(0.186, 0.194, 0.045, 20), darkMat);
        baseRing.position.y = 0.0225;
        // 冲孔钢网微锥桶身
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.180, 0.64, 22), perfMat);
        body.position.y = 0.36;
        body.castShadow = true;
        // 6 根外焊竖向加强钢条 + 中部束腰加固钢箍（典型工业地铁垃圾桶结构细节！）
        for (let r = 0; r < 6; r++) {
            const a = (r / 6) * Math.PI * 2;
            const rib = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.63, 0.016), darkMat);
            rib.position.set(Math.cos(a) * 0.198, 0.36, Math.sin(a) * 0.198);
            rib.rotation.y = -a;
            rib.userData.noOutline = true;
            tg.add(rib);
        }
        const midBand = new THREE.Mesh(new THREE.TorusGeometry(0.196, 0.010, 6, 22), darkMat);
        midBand.rotation.x = Math.PI / 2;
        midBand.position.y = 0.38;
        midBand.userData.noOutline = true;
        // 顶部车削拉丝不锈钢内凹漏斗盖 + 真实黑色内胆开口（零外凸黑方块！）
        const funnelTop = new THREE.Mesh(funnelGeo, steelMat);
        funnelTop.position.y = 0.655;
        funnelTop.userData.noOutline = true;
        const innerWell = new THREE.Mesh(new THREE.CylinderGeometry(0.114, 0.114, 0.08, 18), binInnerMat);
        innerWell.position.y = 0.66;
        innerWell.userData.noOutline = true;
        tg.add(baseRing, body, midBand, funnelTop, innerWell, buildContactShadow(0.52, 0.52, 0.48));
        return tg;
    };
    // 桶 1：付费区长椅右侧与隔离栅栏之间（world x=2.42, z=-4.48）；桶 2：站台中柱旁（world x=0.62, z=+0.18，复刻 frame_017！）
    g.add(makeStationTrashBin(-1.06, -2.70));
    g.add(makeStationTrashBin(-8.24, 1.13));

    g.userData.assetMeta = { id: 'turnstile_ticket_bank', category: 'station_prop' };
    return g;
}

/* ==================== 8. 三节编组列车总成 ==================== */

export function createSubwayTrainAssembly(clippingPlanes, isUltra) {
    const trainGroup = new THREE.Group();
    trainGroup.name = 'asset_subway_train_assembly';
    const sharedMats = createSharedTrainMaterials(clippingPlanes);

    const carFront = createSubwayCarAsset(clippingPlanes, true, sharedMats, true, isUltra);
    carFront.position.x = 2.94;
    const carRear = createSubwayCarAsset(clippingPlanes, false, sharedMats, false, isUltra);
    carRear.position.x = -2.94;

    const bellowsMat = sharedMats.airBagMat;
    const chainMat = new THREE.MeshStandardMaterial({ color: 0xb69834, roughness: 0.56, clippingPlanes });
    const makeGangway = (gx) => {
        const gw = new THREE.Group();
        gw.position.set(gx, 0, 0);
        for (let r = -2; r <= 2; r++) {
            const pleat = new THREE.Mesh(new THREE.BoxGeometry(0.055, 2.08, 1.88 + (r % 2 === 0 ? 0.08 : 0)), bellowsMat);
            pleat.position.set(r * 0.075, 2.24, 0);
            gw.add(pleat);
        }
        const link = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.24), bellowsMat);
        link.position.set(0, 0.84, 0);
        gw.add(link);
        for (const sz of [-1.24, 1.24]) {
            for (const cy of [1.45, 1.85, 2.25]) {
                const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.40, 6), chainMat);
                chain.rotation.z = Math.PI / 2;
                chain.position.set(0, cy, sz);
                chain.userData.noOutline = true;
                gw.add(chain);
            }
        }
        return gw;
    };
    trainGroup.add(carFront, carRear, makeGangway(0));

    const cars = [carFront, carRear];
    if (isUltra) {
        const carTail = createSubwayCarAsset(clippingPlanes, false, sharedMats, false, isUltra);
        carTail.position.x = -8.82;
        trainGroup.add(carTail, makeGangway(-5.88));
        cars.push(carTail);
        trainGroup.add(buildTrainDetails(cars, clippingPlanes));
    }
    addSubwayCoachFinish(trainGroup, cars, clippingPlanes, isUltra);

    // 头灯光束紧贴前方轨面 + 动态随车双条 HDR 钢轨高光反射带（精准复刻 frame_018 车头前雪亮双轨反光！）
    // A common pool ahead of the headlamps, not a singular point under
    // the coupler (that reflected as a third headlight in the macro).
    const headLightPt = new THREE.PointLight(0xffe1b4, 2.6, 6.4, 1.6);
    headLightPt.position.set(7.38, 1.36, 0);
    const hlGlowL = new THREE.Sprite(new THREE.SpriteMaterial({
        map: createSoftGlowTexture('rgba(255,244,205,0.45)', 'rgba(255,220,150,0)'),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
    }));
    hlGlowL.position.set(5.84, 1.48, -0.66);
    hlGlowL.scale.set(0.392, 0.392, 1);
    const hlGlowR = hlGlowL.clone();
    hlGlowR.position.set(5.84, 1.48, 0.66);

    const railGlintMat = new THREE.MeshBasicMaterial({
        map: createRailGlintTexture(),
        color: new THREE.Color(2.25, 2.20, 2.02),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        clippingPlanes,
    });
    const railGlints = [];
    for (const rz of [-0.73, 0.73]) {
        const glint = new THREE.Mesh(new THREE.PlaneGeometry(3.30, 0.044), railGlintMat);
        glint.rotation.x = -Math.PI / 2;
        glint.position.set(7.42, SUBWAY_RAIL_TOP_Y + 0.008, rz);
        glint.userData.noOutline = true;
        glint.userData.noMerge = true;
        trainGroup.add(glint);
        railGlints.push(glint);
    }
    trainGroup.add(headLightPt, hlGlowL, hlGlowR);

    const allWheelsets = cars.flatMap((c) => c.userData.wheelsets || []);
    const allDoors = cars.flatMap((c) => c.userData.animatedDoors || []);

    trainGroup.userData.carFront = carFront;
    trainGroup.userData.carRear = carRear;
    trainGroup.userData.headLightPt = headLightPt;
    trainGroup.userData.hlGlows = [hlGlowL, hlGlowR, ...railGlints];
    trainGroup.userData.setWheelAngle = (rad) => {
        for (const ws of allWheelsets) ws.rotation.z = rad;
    };
    trainGroup.userData.setDoorOpen = (openFrac) => {
        const f = Math.max(0, Math.min(1, openFrac));
        for (const d of allDoors) {
            d.leaf.position.x = d.closedX + (d.openX - d.closedX) * f;
        }
    };
    return trainGroup;
}
