/* ============================================================
 * voxelium/scenes/river.js — 「石桥溪渡 · RIVER CROSSING」
 *
 * 宽阔明净的主世界溪谷渡口（极致展示实时 3D 体素光线追踪水面反射与焦散）：
 *   - 5~6 格宽对角碧水河道，深槽与浅滩砾沙分明，清晰映出石拱桥、暖灯与两岸花木倒影
 *   - 石砖拱桥（阶梯起拱 + 橡木板桥面 + 栅栏护栏 + 双悬灯门架）横跨主河道
 *   - 南岸木质渡口栈桥（原木桥桩入水、货物木桶、岸边篝火与工作台）
 *   - 系泊波面轻晃的 128×64 原版橡木双桨小船 + 巡游渡口岸边的平原村民 + 2 只溪畔蜜蜂
 * ============================================================ */
import { scatter } from './landscape.js';
import { THREE } from '../../hakoniwa/threeRef.js';
import { VoxelWorld, getCachedCompiledWorld, buildVoxelGroup } from '../voxelMesher.js';
import { VOXELIUM_SCENE_META } from '../sceneResolver.js';
import { createBoatActor, createVillagerActor, createBeeActor } from '../mobActors.js';
import { createCampfireSmoke } from '../campfireSmoke.js';

export function buildRiverWorld() {
    const w = new VoxelWorld(18, 18, 18);

    // 1. 河谷两岸地形与宽阔对角主河道（从西北 X=4, Z=0 流向东南 X=12, Z=17）
    const riverCenter = (z) => 4.2 + z * 0.48 + Math.sin(z * 0.38) * 1.15;

    for (let z = 0; z < 18; z++) {
        const rc = riverCenter(z);
        for (let x = 0; x < 18; x++) {
            const grain = scatter(x, z);
            const wave = Math.sin(x * 0.56 + z * 0.34) + Math.cos(z * 0.72 - x * 0.25);
            const dist = Math.abs(x - rc);
            const edge = Math.min(x, z, 17 - x, 17 - z);

            w.set(x, 0, z, wave < -0.65 ? 'smooth_basalt' : 'deepslate');
            w.set(x, 1, z, wave > 0.65 ? 'deepslate' : 'tuff');

            if (dist < 2.85) {
                // 主河道三级水深剖面（中心深槽 Y=1..3 满三格深水 → 中槽 Y=2..3 → 浅滩 Y=3 铺沙砾，尽显潭清幽碧层次！）
                const deepCore = dist < 1.45;
                const midShelf = dist < 2.25;
                if (deepCore) {
                    w.set(x, 0, z, grain > 0.45 ? 'gravel' : 'clay');
                    w.set(x, 1, z, 'water');
                    w.set(x, 2, z, 'water');
                    w.set(x, 3, z, 'water');
                } else if (midShelf) {
                    w.set(x, 1, z, grain > 0.45 ? 'gravel' : 'clay');
                    w.set(x, 2, z, 'water');
                    w.set(x, 3, z, 'water');
                } else {
                    w.set(x, 1, z, 'tuff');
                    w.set(x, 2, z, grain > 0.50 ? 'sand' : 'gravel');
                    w.set(x, 3, z, 'water');
                }
            } else {
                // 两岸阶梯绿岸（东北坡微高 1 格至 Y=5，河岸紧邻水面处点缀沙岸与苔石护坡）
                const neHill = x > rc + 4.4 && z <= 9;
                const bankY = neHill ? 5 : 4;
                w.set(x, 2, z, wave < -0.35 ? 'coarse_dirt' : 'andesite');
                for (let y = 3; y < bankY; y++) {
                    w.set(x, y, z, dist < 3.7 ? 'mossy_cobblestone' : 'dirt');
                }
                if (dist < 3.55 && grain > 0.58 && bankY === 4) {
                    w.set(x, 4, z, 'sand');
                } else {
                    w.set(x, bankY, z, 'grass_block', { tint: [1.24 + wave * 0.12, 1.18, 0.70] });
                }

                if (edge === 0 && grain > 0.45) {
                    w.set(x, bankY - 1, z, 'moss_block');
                    if (grain > 0.76) w.set(x, bankY - 2, z, 'mossy_cobblestone');
                }
            }
        }
    }

    // 边缘露出斜向铜矿脉增添微缩切片细节
    for (let i = 0; i < 4; i++) {
        w.set(0, 1 + (i % 2), 11 + i, 'copper_ore');
    }

    // 2. 宽敞石砖木梁拱桥（沿 Z=5..9 共 5 格宽：两侧护栏 Z=5/9 + 3 格宽畅行桥面 Z=6..8 + 3 格以上净高绝不挡人，桥下 Y=4..5 通航！）
    for (const bx of [4, 12]) {
        for (const bz of [5, 9]) {
            w.fill(bx, 1, bz, bx, 4, bz, 'mossy_stone_bricks');
        }
        w.fill(bx, 4, 6, bx, 4, 8, 'stone_bricks');
    }
    // 桥坡缓步起拱（X=5, 11 过渡阶梯 → X=6..10 高拱主桥面 Y=6，3 格净宽可并肩通行！）
    for (let z = 5; z <= 9; z++) {
        w.set(5, 5, z, 'cobblestone_stairs', { facing: 'east', half: 'bottom' });
        w.set(11, 5, z, 'cobblestone_stairs', { facing: 'west', half: 'bottom' });
        w.set(6, 5, z, 'stone_bricks');
        w.set(10, 5, z, 'stone_bricks');
        // 拱腹倒置楼梯营造优雅石拱曲线
        w.set(7, 5, z, 'cobblestone_stairs', { facing: 'west', half: 'top' });
        w.set(9, 5, z, 'cobblestone_stairs', { facing: 'east', half: 'top' });
        // 顶部宽敞橡木桥面（中间 3 格 Z=6..8 平整橡木板，外沿 Z=5/9 云杉镶边）
        const isDeck = z >= 6 && z <= 8;
        w.fill(6, 6, z, 10, 6, z, isDeck ? 'oak_planks' : 'spruce_planks');
    }
    // 桥身两侧护栏与双侧立柱暖灯（绝不在桥面正中挂低灯挡人！）
    for (const bz of [5, 9]) {
        w.set(4, 5, bz, 'cobblestone_wall');
        w.set(5, 6, bz, 'oak_fence');
        w.set(6, 7, bz, 'oak_fence');
        w.set(7, 7, bz, 'oak_fence');
        w.set(8, 7, bz, 'oak_log', { axis: 'y' });
        w.set(8, 8, bz, 'oak_fence');
        w.set(8, 9, bz, 'lantern');
        w.set(9, 7, bz, 'oak_fence');
        w.set(10, 7, bz, 'oak_fence');
        w.set(11, 6, bz, 'oak_fence');
        w.set(12, 5, bz, 'cobblestone_wall');
    }
    w.set(4, 6, 5, 'lantern');
    w.set(12, 6, 9, 'lantern');

    // 3. 南岸木质渡口栈桥与停船码头（X=4..7, Z=12..14，木桩直抵河床，右侧 X=8..13 开阔河面清晰系泊橡木双桨小船！）
    for (const [px, pz] of [[6, 12], [7, 12], [6, 14], [7, 14]]) {
        w.fill(px, 1, pz, px, 4, pz, 'oak_log', { axis: 'y' });
    }
    w.fill(4, 4, 12, 7, 4, 14, 'oak_planks');
    // 码头拴船木桩与暖灯、货物木桶退至左后（为船夫村民与水面小船留出清晰负空间！）
    w.set(7, 5, 12, 'oak_fence');
    w.set(7, 6, 12, 'lantern');
    w.set(7, 5, 14, 'oak_fence');
    w.set(4, 5, 11, 'barrel');
    w.set(4, 6, 11, 'barrel');
    w.set(4, 5, 12, 'crafting_table');

    // 两岸石径/草径连通桥头与渡口
    const pathCoords = [
        [2, 7], [3, 7], [3, 8], [3, 9], [4, 9], [4, 10], [4, 11], [4, 12], [4, 13], [5, 13], [5, 14],
        [3, 13], [3, 14], [4, 14], [4, 15], [5, 15],
        [13, 7], [14, 7], [14, 8], [14, 9], [15, 9], [15, 10],
    ];
    for (const [px, pz] of pathCoords) {
        if (w.get(px, 4, pz)?.id === 'grass_block' || w.get(px, 4, pz)?.id === 'sand') {
            w.set(px, 4, pz, 'dirt_path');
        }
    }
    // 渡口休息小篝火与倒木凳
    w.set(3, 4, 15, 'cobblestone');
    w.set(3, 5, 15, 'campfire');
    w.fill(2, 5, 13, 2, 5, 14, 'spruce_log', { axis: 'z' });

    // 4. 岸畔水生植被与倒影花木（移走遮挡石桥拱的东南前树，敞开完整桥拱与小船视野！）
    w.placeTree('birch', 14, 6, 3, { height: 6 });
    w.placeTree('oak', 16, 6, 5, { height: 5, tint: [1.35, 1.18, 0.64] });
    w.placeTree('cherry', 2, 5, 10, { height: 6, lean: 1 });
    w.placeTree('oak', 1, 5, 3, { height: 5, tint: [1.26, 1.22, 0.66] });

    // 河面睡莲与岸畔甘蔗、滴水叶（避开主水域小船系泊区 X=8..12, Z=11..16！）
    w.set(5, 4, 2, 'lily_pad');
    w.set(7, 4, 4, 'lily_pad');
    w.set(13, 4, 10, 'lily_pad');
    w.fill(11, 5, 4, 11, 6, 4, 'sugar_cane');
    w.fill(15, 5, 12, 15, 6, 12, 'sugar_cane');
    w.fill(5, 5, 15, 5, 6, 15, 'sugar_cane');
    w.set(13, 5, 11, 'big_dripleaf');
    w.set(3, 5, 4, 'big_dripleaf', { flip: true });

    // 两岸明快野花与草丛（为南岸村民留出顺畅步行通道）
    for (let z = 0; z < 18; z++) {
        for (let x = 0; x < 18; x++) {
            const topY = w.get(x, 5, z)?.id === 'grass_block' ? 6 : 5;
            if (w.get(x, topY - 1, z)?.id !== 'grass_block' || w.get(x, topY, z)) continue;
            if (x >= 3 && x <= 7 && z >= 10 && z <= 15) continue;
            const s = scatter(x + 17, z + 5);
            const tuft = { dx: (scatter(z, x) - 0.5) * 0.22, dz: (scatter(x, z) - 0.5) * 0.22 };
            if (Math.hypot(x - 2, z - 10) < 3.4 && s > 0.38) {
                w.set(x, topY, z, 'pink_petals', { flip: s > 0.65 });
            } else if (s > 0.86) {
                w.set(x, topY, z, 'wildflowers', { flip: s > 0.92 });
            } else if (s > 0.70) {
                const fl = s > 0.80 ? 'cornflower' : s > 0.75 ? 'poppy' : 'dandelion';
                w.set(x, topY, z, fl, tuft);
            } else if (s > 0.52 && !w.get(x, topY + 1, z)) {
                w.set(x, topY, z, 'tall_grass', { half: 'lower', ...tuft, tint: [1.32, 1.24, 0.68] });
                w.set(x, topY + 1, z, 'tall_grass', { half: 'upper', ...tuft, tint: [1.32, 1.24, 0.68] });
            } else if (s > 0.28) {
                w.set(x, topY, z, 'short_grass', { ...tuft, tint: [1.34, 1.24, 0.68], scale: 0.72 + s * 0.38 });
            }
        }
    }

    return w;
}

export async function buildRiverScene(atlases, buildOpts = {}) {
    const compiled = getCachedCompiledWorld('river', buildRiverWorld, { underground: false });
    const voxelScale = 0.24;
    const root = new THREE.Group();
    root.name = 'scene_river';

    const meshGroup = buildVoxelGroup(THREE, compiled, atlases, {
        voxelScale,
        enablePom: buildOpts.enablePom !== false,
        emissiveIntensity: 1.50,
        cutoutEmissive: 1.88,
    });
    root.add(meshGroup);

    const toWorld = (bx, by, bz) => [(bx - 9) * voxelScale, by * voxelScale, (bz - 9) * voxelScale];
    const lights = [];
    const addLight = (bx, by, bz, color, intensity, distance, flicker = 0.10) => {
        const pt = new THREE.PointLight(color, intensity, distance, 1.75);
        pt.position.set(...toWorld(bx, by, bz));
        root.add(pt);
        lights.push({ light: pt, baseIntensity: intensity, flicker, audioGain: 0.30 });
    };
    addLight(8.5, 9.3, 5.5, 0xffbe68, 1.65, 5.0, 0.08);  // 石拱桥北侧主灯柱
    addLight(8.5, 9.3, 9.5, 0xffbe68, 1.65, 5.0, 0.08);  // 石拱桥南侧主灯柱
    addLight(7.5, 6.4, 12.5, 0xffb45c, 1.65, 4.2, 0.08); // 渡口码头栓船暖灯
    addLight(3.5, 5.8, 15.5, 0xff8c3c, 1.80, 4.0, 0.14); // 南岸篝火暖光
    addLight(12.5, 6.4, 9.5, 0xffba64, 1.20, 3.2, 0.06); // 东桥头路灯

    // 渡口篝火原版像素炊烟（big_smoke_0..11）
    const smoke = await createCampfireSmoke(toWorld(3.5, 5.7, 15.5), {
        count: 5,
        rise: 0.72,
        speed: 0.21,
        scale: 0.23,
        opacity: 0.70,
    });
    root.add(smoke.group);

    // 活体与载具：清晰浮于开阔河面中央的 128×64 原版橡木双桨小船（距码头/两岸留足净空！）+ 渡口船夫村民 + 2 只溪畔蜜蜂
    const actors = [];
    const boat = await createBoatActor({
        voxelScale,
        bx: 10.1,
        by: 3.82,
        bz: 13.6,
        rotY: -0.62,
        driftRadius: 0.18,
    });
    boat.mesh.scale.setScalar(voxelScale * 1.04);
    root.add(boat.mesh);
    actors.push(boat);

    const villager = await createVillagerActor({
        world: compiled.world,
        voxelScale,
        bx: 6.2,
        by: 5.0,
        bz: 13.3,
        bounds: { minX: 3.4, maxX: 6.8, minZ: 9.2, maxZ: 14.8 },
        allowedPred: (bx, bz) => {
            if (Math.hypot(bx - 3.5, bz - 15.5) < 1.1) return false; // 绕开篝火
            return true;
        },
        allowStep: 0,
        walkSpeed: 0.84,
    });
    villager.mesh.scale.setScalar(voxelScale * 0.94);
    root.add(villager.mesh);
    actors.push(villager);

    const beePois = [
        [5.4, 6.2, 2.6],   // 上游睡莲与河面
        [8.4, 7.6, 5.6],   // 石拱桥北侧花木
        [13.4, 6.2, 10.6], // 东岸睡莲与矢车菊
        [4.2, 7.2, 10.8],  // 西岸樱花枝畔
        [11.2, 5.8, 14.8], // 小船与河口上空
    ];
    const bee1 = await createBeeActor({
        world: compiled.world,
        voxelScale,
        bx: 12.2,
        by: 6.4,
        bz: 10.8,
        bounds: { minX: 4.0, maxX: 15.6, minY: 5.4, maxY: 9.2, minZ: 2.4, maxZ: 15.6 },
        pois: beePois,
        clearance: 0.56,
        cruiseSpeed: 1.18,
    });
    bee1.mesh.scale.setScalar(voxelScale * 0.92);
    root.add(bee1.mesh);
    actors.push(bee1);

    const bee2 = await createBeeActor({
        world: compiled.world,
        voxelScale,
        bx: 6.2,
        by: 7.0,
        bz: 4.8,
        bounds: { minX: 2.6, maxX: 14.5, minY: 5.6, maxY: 9.4, minZ: 2.2, maxZ: 13.6 },
        pois: beePois,
        clearance: 0.56,
        cruiseSpeed: 1.08,
    });
    bee2.mesh.scale.setScalar(voxelScale * 0.88);
    root.add(bee2.mesh);
    actors.push(bee2);

    return {
        group: root,
        lights,
        actors,
        meta: VOXELIUM_SCENE_META.river,
        update(t) {
            smoke.update(t);
        },
        cameras: [
            { pos: [9.4, 6.2, 10.9], look: [-0.94, 1.38, 0.86] },
            { pos: [8.8, 5.7, 10.2], look: [-0.90, 1.40, 0.82] },
            { pos: [7.8, 4.9, 9.0], look: [-0.82, 1.42, 0.76] },
        ],
    };
}
