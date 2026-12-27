/* ============================================================
 * voxelium/scenes/coop.js — 「田园鸡舍 · CHICKEN COOP」
 *
 * 阳光明媚的草地农场微缩切片：
 *   - 闭合橡木栅栏围场 + 正南栅栏门 + 踩踏斑驳的粗泥/灰化土地面
 *   - 云杉斜坡雨棚鸡舍（正确楼梯檐口与半砖屋脊）、干草块窝垛、木桶与漏斗食槽、檐下挂灯
 *   - 围栏外带蜂巢的原版橡树、野花草丛与石板牧场小径
 *   - 3 只原版 Box-UV 活体小鸡（白羽/暖黄羽）在围栏内啄食拍翅 + 2 只蜜蜂穿梭蜂巢与花丛
 * ============================================================ */
import { buildMeadow, plantMeadow, scatter } from './landscape.js';
import { THREE } from '../../hakoniwa/threeRef.js';
import { VoxelWorld, getCachedCompiledWorld, buildVoxelGroup } from '../voxelMesher.js';
import { VOXELIUM_SCENE_META } from '../sceneResolver.js';
import { createChickenActor, createBeeActor } from '../mobActors.js';

export function buildCoopWorld() {
    const w = new VoxelWorld(18, 18, 18);

    buildMeadow(w, true);

    // 2. 鸡舍围栏内部踩踏地面（X=3..11, Z=6..13 混铺粗泥、灰化土与草地）
    for (let z = 6; z <= 13; z++) {
        for (let x = 3; x <= 11; x++) {
            const h = Math.floor(scatter(x, z) * 7);
            if (h <= 2) w.set(x, 4, z, 'coarse_dirt');
            else if (h === 3) w.set(x, 4, z, 'podzol');
        }
    }

    // 3. 完整闭合橡木栅栏围场（X=2..12, Z=5..14，南侧中段开橡木栅栏门）
    for (let x = 2; x <= 12; x++) {
        w.set(x, 5, 5, 'oak_fence');
        w.set(x, 5, 14, 'oak_fence');
    }
    for (let z = 5; z <= 14; z++) {
        w.set(2, 5, z, 'oak_fence');
        w.set(12, 5, z, 'oak_fence');
    }
    w.set(7, 5, 14, 'oak_fence_gate', { facing: 'south' });
    // 门侧立柱与小灯笼
    w.set(6, 6, 14, 'oak_fence');
    w.set(6, 7, 14, 'lantern', { hanging: false });

    // 4. 鸡舍木屋棚（位于围场西北角 X=2..7, Z=3..7，高 4 格，前敞口 + 云杉楼梯人字坡顶）
    // 实心地基与后/侧橡木板围墙
    w.fill(2, 4, 3, 7, 4, 7, 'cobblestone');
    for (let y = 5; y <= 7; y++) {
        w.set(2, y, 3, 'oak_log', { axis: 'y' });
        w.set(7, y, 3, 'oak_log', { axis: 'y' });
        w.set(2, y, 7, 'oak_log', { axis: 'y' });
        w.set(7, y, 7, 'oak_log', { axis: 'y' });
    }
    // 后墙与东西侧半封闭木板墙 + 透气窗
    w.fill(3, 5, 3, 6, 7, 3, 'oak_planks');
    w.fill(2, 5, 4, 2, 7, 6, 'oak_planks');
    w.set(2, 6, 5, 'oak_fence'); // 侧窗格
    w.fill(7, 5, 4, 7, 7, 6, 'oak_planks');
    w.set(7, 6, 5, 'oak_fence');
    // 前额枋
    w.fill(3, 7, 7, 6, 7, 7, 'oak_planks');

    // 陶瓦双坡屋面与深色山墙封边。
    for (let x = 1; x <= 8; x++) {
        const trim = x === 1 || x === 8;
        const stair = trim ? 'spruce_stairs' : 'brick_stairs';
        for (let i = 0; i < 3; i++) {
            w.set(x, 8 + i, 2 + i, stair, { facing: 'south' });
            w.set(x, 8 + i, 8 - i, stair, { facing: 'north' });
        }
        w.set(x, 10, 5, 'spruce_planks');
        w.set(x, 11, 5, trim ? 'spruce_slab' : 'brick_slab');
    }
    // 两侧山墙封顶三角
    for (const sx of [2, 7]) {
        w.fill(sx, 8, 3, sx, 8, 7, 'oak_planks');
        w.fill(sx, 9, 4, sx, 9, 6, 'oak_planks');
    }

    // 鸡舍内暖窝与实用装置：干草窝、喂食漏斗、储蛋木桶、檐下暖灯
    w.set(3, 5, 4, 'hay_block', { axis: 'y' });
    w.set(4, 5, 4, 'hay_block', { axis: 'x' });
    w.set(5, 5, 4, 'hay_block', { axis: 'y' });
    w.set(6, 5, 4, 'barrel');
    w.set(6, 5, 5, 'hopper');
    w.set(4, 5, 6, 'oak_trapdoor', { half: 'bottom', open: false });
    w.set(5, 7, 8, 'lantern', { hanging: true });

    // 5. 围场内小饮水槽（1 格水源 + 周围木活板门挡板）+ 干草垛
    w.set(10, 4, 10, 'water');
    w.set(10, 5, 7, 'hay_block', { axis: 'y' });
    w.set(11, 5, 7, 'hay_block', { axis: 'z' });
    w.set(10, 6, 7, 'hay_block', { axis: 'x' });

    // 6. 围栏外：草径小路、堆肥桶、带蜂巢的原版橡树与明快野花丛
    for (let z = 15; z <= 17; z++) {
        w.set(7, 4, z, 'dirt_path');
        w.set(8, 4, z, 'dirt_path');
    }
    w.set(9, 4, 15, 'dirt_path');
    w.set(10, 4, 15, 'dirt_path');
    w.set(11, 4, 15, 'dirt_path');
    w.set(14, 5, 14, 'composter');
    w.set(15, 5, 14, 'barrel');

    w.fill(7, 3, 17, 8, 3, 17, 'dirt');
    w.set(7, 8, 5, 'spruce_fence');
    w.set(7, 9, 5, 'spruce_fence');
    w.placeTree('oak', 14, 5, 5, {
        height: 5, beeNest: true, beeNestFacing: 'south', tint: [1.65, 1.1, 0.56],
    });
    w.placeTree('cherry', 10, 5, 2, { height: 8 });
    w.placeTree('birch', 15, 5, 1, { height: 7 });
    w.placeTree('cherry', 1, 5, 10, { height: 6 });
    w.placeTree('cherry', 5, 5, 1, { height: 10, lean: -1 });

    // 花树下的麦垄（错落生长阶段：嫩苗/抽穗/半熟/金黄成熟）与岸边完整围合的满盈小池
    const wheatStages = [2, 4, 6, 7, 5, 7, 6, 2, 4, 7];
    let wi = 0;
    for (let z = 15; z <= 16; z++) {
        for (let x = 1; x <= 5; x++) {
            w.set(x, 4, z, 'farmland');
            w.set(x, 5, z, 'wheat', { stage: wheatStages[wi++ % wheatStages.length] });
        }
    }
    // 先把池周东缘岸坡（X=12..17, Z=7..14）完整回填为实心 Y=4 草地，彻底消除边缘侵蚀导致的池水半缺/侧壁长草！
    for (let z = 7; z <= 14; z++) {
        for (let x = 12; x <= 17; x++) {
            if (!w.isSolid(x, 3, z)) w.set(x, 3, z, 'dirt');
            if (!w.get(x, 4, z)) w.set(x, 4, z, 'grass_block');
        }
    }
    // 完整闭合椭圆小池（X=13..15, Z=8..13，四周全为 Y=4 实心草岸，水面满溢齐岸！）
    for (let z = 8; z <= 13; z++) {
        for (let x = 13; x <= 15; x++) {
            if (Math.hypot((x - 14.2) * 1.05, (z - 10.5) * 0.62) > 1.78) continue;
            w.set(x, 3, z, (x + z) % 2 === 0 ? 'clay' : 'gravel');
            w.set(x, 4, z, 'water');
            w.set(x, 5, z, null);
        }
    }
    w.set(14, 5, 11, 'lily_pad');
    w.fill(16, 5, 9, 16, 6, 9, 'sugar_cane');
    for (const [x, z] of [[1, 14], [3, 14], [5, 14], [6, 15], [6, 16], [4, 17], [5, 17]]) {
        const y = w.get(x, 4, z) ? 5 : 4;
        if (!w.get(x, y, z)) w.set(x, y, z, 'pink_petals', { flip: x % 2 === 0 });
    }
    plantMeadow(w, 'cherry_grove');

    return w;
}

export async function buildCoopScene(atlases, buildOpts = {}) {
    const compiled = getCachedCompiledWorld('coop', buildCoopWorld, { underground: false });
    const voxelScale = 0.24;
    const root = new THREE.Group();
    root.name = 'scene_coop';

    const meshGroup = buildVoxelGroup(THREE, compiled, atlases, {
        voxelScale,
        enablePom: buildOpts.enablePom !== false,
        emissiveIntensity: 1.4,
        cutoutEmissive: 1.7,
    });
    root.add(meshGroup);

    const toWorld = (bx, by, bz) => [(bx - 9) * voxelScale, by * voxelScale, (bz - 9) * voxelScale];
    const lights = [];
    const addLight = (bx, by, bz, color, intensity, distance, flicker = 0.08) => {
        const pt = new THREE.PointLight(color, intensity, distance, 1.8);
        pt.position.set(...toWorld(bx, by, bz));
        root.add(pt);
        lights.push({ light: pt, baseIntensity: intensity, flicker, audioGain: 0.25 });
    };
    addLight(5.5, 7.2, 8.2, 0xffb85c, 1.8, 4.2, 0.10);
    addLight(6.5, 7.2, 14.5, 0xffb85c, 1.4, 3.6, 0.08);

    // 3 只活体小鸡（体素避障 + 同伴退让 + 非循环随机停立啄食/小跳 AI，严守围栏内空地）+ 2 只自主采蜜蜂
    const actors = [];
    const chickenPeers = [];
    const penBounds = { minX: 3.3, maxX: 11.4, minZ: 7.4, maxZ: 13.4 };
    const penAllowed = (bx, bz) => {
        if (bx < 7.8 && bz < 8.1) return false; // 避开鸡舍木屋墙角
        if (bx > 9.4 && bz > 9.3 && bz < 11.6) return false; // 避开饮水槽
        if (bx > 9.3 && bz < 8.5) return false; // 避开东北角干草垛
        return true;
    };
    const chickSpecs = [
        ['temperate', 5.6, 5.0, 10.6, 0.88],
        ['warm', 8.3, 5.0, 11.8, 0.80],
        ['temperate', 7.4, 5.0, 9.2, 0.94],
    ];
    for (const [variant, bx, by, bz, spd] of chickSpecs) {
        const ch = await createChickenActor(variant, {
            world: compiled.world,
            voxelScale,
            bx,
            by,
            bz,
            bounds: penBounds,
            allowedPred: penAllowed,
            walkSpeed: spd,
            peers: chickenPeers,
        });
        ch.mesh.scale.setScalar(voxelScale * 1.20);
        root.add(ch.mesh);
        actors.push(ch);
    }

    // 两只蜜蜂严格活动于围栏外花丛/蜂巢/清池上空（高度 Y=7.5..9.8，绝不低飞入鸡圈撞鸡或贴脸干草块！）
    const beePois = [
        [14.5, 8.2, 7.2],  // 橡树蜂巢南口高空
        [14.4, 7.7, 11.2], // 东侧清池睡莲上空
        [13.6, 7.6, 15.0], // 围栏外野花草径上空
        [10.2, 7.8, 15.6], // 门前阳光花坪高空
        [15.2, 8.4, 13.4], // 池畔日光花丛
    ];
    const bee1 = await createBeeActor({
        world: compiled.world,
        voxelScale,
        bx: 14.4,
        by: 8.2,
        bz: 10.6,
        bounds: { minX: 12.6, maxX: 16.0, minY: 7.5, maxY: 9.8, minZ: 6.8, maxZ: 15.6 },
        pois: beePois,
        clearance: 0.60,
        cruiseSpeed: 1.18,
    });
    bee1.mesh.scale.setScalar(voxelScale * 0.96);
    root.add(bee1.mesh);
    actors.push(bee1);

    const bee2 = await createBeeActor({
        world: compiled.world,
        voxelScale,
        bx: 11.4,
        by: 7.7,
        bz: 15.4,
        bounds: { minX: 8.6, maxX: 15.6, minY: 7.4, maxY: 9.6, minZ: 14.4, maxZ: 16.4 },
        pois: beePois,
        clearance: 0.60,
        cruiseSpeed: 1.08,
    });
    bee2.mesh.scale.setScalar(voxelScale * 0.90);
    root.add(bee2.mesh);
    actors.push(bee2);

    return {
        group: root,
        lights,
        actors,
        meta: VOXELIUM_SCENE_META.coop,
        cameras: [
            { pos: [9.4, 6.2, 10.9], look: [-0.96, 1.38, 0.88] }, // 0: 晴日田园鸡舍全景
            { pos: [8.9, 5.8, 10.3], look: [-0.92, 1.40, 0.84] }, // 1: 鸡舍围栏与橡树蜂巢中景
            { pos: [7.8, 4.9, 9.1], look: [-0.84, 1.44, 0.78] },  // 2: 副歌拉近围栏小鸡与雨棚特写
        ],
    };
}
