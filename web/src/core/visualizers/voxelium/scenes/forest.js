/* ============================================================
 * voxelium/scenes/forest.js — 「桦林秘径 · BIRCH GROVE」
 *
 * 暮色微风下的白桦与金橡秘林营地微缩切片：
 *   - 阶梯状苔藓坡地与裸露树根地穴剖面（发光浆果垂藤 + 蘑菇小洞）
 *   - 蜿蜒穿林溪流（3D 实时反射金白桦倒影）+ 苔石涉水汀步
 *   - 探索者林间露营地：白黄条纹三角账篷、石圈篝火与炊烟、倒木长椅与悬灯路标
 *   - 自主巡林嗅地/营火畔坐下摇尾的林间灰狼 + 穿林采蜜的蜜蜂 + 满林飘落桦叶
 * ============================================================ */
import { hangVine, scatter } from './landscape.js';
import { THREE } from '../../hakoniwa/threeRef.js';
import { VoxelWorld, getCachedCompiledWorld, buildVoxelGroup } from '../voxelMesher.js';
import { VOXELIUM_SCENE_META } from '../sceneResolver.js';
import { createWolfActor, createBeeActor } from '../mobActors.js';
import { createCampfireSmoke } from '../campfireSmoke.js';

export function buildForestWorld() {
    const w = new VoxelWorld(18, 18, 18);

    // 1. 缓阶苔藓林地切面（西北后坡高 1 格至 Y=5，主营地与溪岸平缓落于 Y=4）
    for (let z = 0; z < 18; z++) {
        for (let x = 0; x < 18; x++) {
            const grain = scatter(x, z);
            const wave = Math.sin(x * 0.58 + z * 0.42) + Math.cos(z * 0.76 - x * 0.32);
            const edge = Math.min(x, z, 17 - x, 17 - z);
            const highTerrace = (x + z * 1.15 < 9.5 + Math.sin(x * 0.7) * 1.1) && x <= 8 && z <= 6;
            const topY = highTerrace ? 5 : 4;

            w.set(x, 0, z, wave < -0.6 ? 'smooth_basalt' : 'deepslate');
            w.set(x, 1, z, wave > 0.65 ? 'deepslate' : 'tuff');
            w.set(x, 2, z, wave < -0.35 ? 'coarse_dirt' : 'andesite');
            for (let y = 3; y < topY; y++) {
                w.set(x, y, z, wave > 0.5 ? 'mossy_cobblestone' : 'dirt');
            }
            const isPodzol = (x <= 5 && z <= 7 && grain > 0.42) || (x >= 13 && z <= 7 && grain > 0.48);
            const isMoss = wave > 0.75 && grain > 0.46;
            w.set(
                x,
                topY,
                z,
                isMoss ? 'moss_block' : isPodzol ? 'podzol' : 'grass_block',
                isMoss || isPodzol ? null : { tint: [1.18 + wave * 0.14, 1.18, 0.68] }
            );

            // 区块四边自然苔藓垂边与碎石
            if (edge === 0 && grain > 0.42) {
                w.set(x, topY - 1, z, 'moss_block');
                if (grain > 0.74) w.set(x, topY - 2, z, 'mossy_cobblestone');
            }
            if (edge === 0 && wave > 0.78 && topY === 4) {
                w.set(x, 2, z, 'cave_vines');
                w.set(x, 1, z, grain > 0.5 ? null : 'mossy_cobblestone');
            }
        }
    }

    // 2. 前西侧树根发光蘑菇洞剖面（X=1..5, Y=1..2, Z=15..17，地下浅泉用实心苔石完整围合防不蔓延浮水！）
    w.fill(1, 0, 15, 5, 0, 17, 'cobbled_deepslate');
    w.fill(1, 1, 15, 5, 2, 17, null);
    w.fill(1, 1, 14, 5, 2, 14, 'mossy_cobblestone');
    w.fill(2, 1, 15, 2, 1, 17, 'moss_block');
    w.fill(5, 1, 15, 5, 1, 17, 'mossy_cobblestone');
    w.set(2, 2, 15, 'red_mushroom');
    w.fill(3, 1, 15, 4, 1, 17, 'water'); // 左右后全为实心苔石/苔藓壁围合！
    w.set(4, 2, 15, 'cave_vines_lit');
    w.set(1, 3, 17, 'oak_log', { axis: 'x' });
    w.set(2, 3, 17, 'moss_block');
    w.set(3, 3, 17, 'oak_log', { axis: 'x' });
    w.set(5, 3, 17, 'moss_block');
    hangVine(w, 3, 3, 17, 2);

    // 3. 蜿蜒穿林小溪（从北中 X=9..10, Z=0 流向东南 X=14..16, Z=17，深浅交错映出金桦倒影）
    for (let z = 0; z < 18; z++) {
        const cx = Math.round(9.4 + z * 0.28 + Math.sin(z * 0.48) * 1.15);
        for (let dx = -1; dx <= 1; dx++) {
            const x = cx + dx;
            if (x < 1 || x > 16) continue;
            if (dx === -1 && z % 3 === 0) continue;
            const deep = dx === 0 && z >= 2 && z <= 16;
            w.set(x, 5, z, null);
            w.set(x, 4, z, 'water');
            w.set(x, 3, z, deep ? 'water' : (z % 2 === 0 ? 'gravel' : 'clay'));
            if (deep) {
                w.set(x, 2, z, 'water');
                w.set(x, 1, z, 'gravel');
            }
        }
    }
    // 苔石涉水汀步（连通营地与东岸桦林，Z=10..11）
    w.set(11, 4, 10, 'mossy_cobblestone');
    w.set(12, 4, 10, 'cobblestone_slab', { half: 'top' });
    w.set(13, 4, 11, 'mossy_cobblestone');
    w.set(14, 4, 11, 'cobblestone_slab', { half: 'top' });
    // 水边睡莲、滴水叶与甘蔗
    w.set(12, 5, 7, 'lily_pad');
    w.set(14, 5, 14, 'lily_pad');
    w.set(10, 5, 6, 'big_dripleaf');
    w.set(11, 5, 13, 'big_dripleaf', { flip: true });
    w.fill(15, 5, 9, 15, 6, 9, 'sugar_cane');
    w.fill(13, 5, 16, 13, 6, 16, 'sugar_cane');

    // 4. 探索者林间露营地（X=2..9, Z=7..14）
    // 踩实草径与碎石营火坪
    for (const [px, pz] of [
        [6, 10], [7, 10], [8, 10], [9, 10], [10, 10],
        [5, 11], [6, 11], [7, 11], [8, 11], [9, 11],
        [6, 12], [7, 12], [8, 12], [7, 13], [8, 13], [8, 14], [9, 14], [9, 15],
    ]) {
        w.set(px, 4, pz, (px + pz) % 3 === 0 ? 'coarse_dirt' : 'dirt_path');
    }
    // 营地中心石圈篝火
    w.set(7, 4, 11, 'cobblestone');
    w.set(7, 5, 11, 'campfire');

    // 白黄条纹 A 字帆布露营帐篷（X=2..5, Z=7..10，开口面向东南篝火）
    w.fill(2, 4, 7, 5, 4, 10, 'coarse_dirt');
    // 帐篷木杆脊柱与两侧斜顶帆布
    w.set(3, 5, 7, 'oak_fence');
    w.set(3, 6, 7, 'oak_fence');
    w.set(3, 5, 10, 'oak_fence');
    w.set(3, 6, 10, 'oak_fence');
    for (let z = 7; z <= 10; z++) {
        const stripe = z % 2 === 0 ? 'yellow_wool' : 'white_wool';
        w.set(2, 5, z, stripe);
        w.set(2, 6, z, stripe);
        w.set(4, 5, z, z === 10 ? null : stripe);
        w.set(4, 6, z, stripe);
        w.set(3, 7, z, stripe);
    }
    // 后山墙封口 + 帐内睡袋与行囊桶
    w.set(3, 5, 7, 'white_wool');
    w.set(3, 6, 7, 'yellow_wool');
    w.set(3, 5, 8, 'red_bed', { facing: 'south', part: 'head' });
    w.set(3, 5, 9, 'red_bed', { facing: 'south', part: 'foot' });
    w.set(5, 5, 8, 'barrel');
    w.set(5, 5, 7, 'crafting_table');

    // 倒木长椅 + 林间悬灯路标
    w.fill(6, 5, 13, 8, 5, 13, 'birch_log', { axis: 'x' });
    w.set(9, 5, 9, 'oak_fence');
    w.set(9, 6, 9, 'oak_fence');
    w.set(9, 7, 9, 'oak_fence');
    w.set(9, 8, 9, 'oak_slab', { half: 'bottom' });
    w.set(10, 8, 9, 'oak_slab', { half: 'bottom' });
    w.set(10, 7, 9, 'lantern', { hanging: true });

    // 东岸风化倒木 + 蘑菇丛
    w.fill(14, 5, 5, 16, 5, 5, 'oak_log', { axis: 'x' });
    w.set(15, 6, 5, 'red_mushroom');
    w.set(16, 6, 5, 'brown_mushroom');

    // 5. 错落白桦与暖金橡树林冠（控制树尖高度留足玻璃罩顶余量，并把前中桦树移至西南侧敞开营地与灰狼视野！）
    w.placeTree('birch', 2, 6, 2, { height: 6 });
    w.placeTree('birch', 6, 6, 2, { height: 6 });
    w.placeTree('oak', 13, 5, 2, { height: 6, tint: [1.52, 1.14, 0.56] });
    w.placeTree('birch', 16, 5, 4, { height: 6 });
    w.placeTree('birch', 16, 5, 12, { height: 6 });
    w.placeTree('oak', 1, 5, 12, { height: 5, tint: [1.36, 1.18, 0.58] });
    w.placeTree('birch', 2, 5, 15, { height: 5 });

    // 杜鹃丛与林下甜浆果
    w.set(5, 5, 5, 'azalea_leaves', { tint: [1.05, 1.38, 0.92] });
    w.set(12, 5, 3, 'azalea_leaves', { tint: [1.08, 1.42, 0.95] });
    for (const [bx, bz] of [[2, 14], [11, 15], [15, 7], [6, 6]]) {
        const gy = w.get(bx, 5, bz)?.id === 'grass_block' ? 6 : 5;
        if (!w.get(bx, gy, bz)) w.set(bx, gy, bz, 'sweet_berry_bush', { flip: bx % 2 === 0 });
    }

    // 6. 丰茂林下植被（蕨类、短草、野花与菌菇，为灰狼保留宽敞的营地漫步空地）
    for (let z = 0; z < 18; z++) {
        for (let x = 0; x < 18; x++) {
            const topY = w.get(x, 5, z) ? 6 : 5;
            const ground = w.get(x, topY - 1, z);
            if (!ground || !['grass_block', 'podzol', 'moss_block'].includes(ground.id)) continue;
            if (w.get(x, topY, z)) continue;
            if (x >= 5 && x <= 10 && z >= 9 && z <= 14) continue; // 留出营地核心空地
            const s = scatter(x + 7, z + 19);
            const tuft = {
                dx: (scatter(z, x) - 0.5) * 0.24,
                dz: (scatter(x, z + 5) - 0.5) * 0.24,
                scale: 0.72 + s * 0.42,
            };
            if (ground.id === 'podzol' && s > 0.78) {
                w.set(x, topY, z, s > 0.89 ? 'red_mushroom' : 'brown_mushroom', tuft);
            } else if ((ground.id === 'podzol' || s > 0.84) && s > 0.48) {
                w.set(x, topY, z, 'leaf_litter', { flip: s > 0.66 });
            } else if (s > 0.74) {
                const fl = s > 0.88 ? 'dandelion' : s > 0.81 ? 'cornflower' : 'poppy';
                w.set(x, topY, z, fl, tuft);
            } else if (s > 0.56 && !w.get(x, topY + 1, z)) {
                const tall = s > 0.65 ? 'large_fern' : 'tall_grass';
                w.set(x, topY, z, tall, { half: 'lower', ...tuft, tint: [1.05, 1.30, 0.78] });
                w.set(x, topY + 1, z, tall, { half: 'upper', ...tuft, tint: [1.05, 1.30, 0.78] });
            } else if (s > 0.24) {
                const plant = s > 0.42 ? 'fern' : 'short_grass';
                w.set(x, topY, z, plant, { ...tuft, tint: [1.05, 1.32, 0.78] });
            }
        }
    }

    return w;
}

export async function buildForestScene(atlases, buildOpts = {}) {
    const compiled = getCachedCompiledWorld('forest', buildForestWorld, { underground: false });
    const voxelScale = 0.24;
    const root = new THREE.Group();
    root.name = 'scene_forest';

    const meshGroup = buildVoxelGroup(THREE, compiled, atlases, {
        voxelScale,
        enablePom: buildOpts.enablePom !== false,
        emissiveIntensity: 1.50,
        cutoutEmissive: 1.92,
    });
    root.add(meshGroup);

    const toWorld = (bx, by, bz) => [(bx - 9) * voxelScale, by * voxelScale, (bz - 9) * voxelScale];
    const lights = [];
    const addLight = (bx, by, bz, color, intensity, distance, flicker = 0.14) => {
        const pt = new THREE.PointLight(color, intensity, distance, 1.75);
        pt.position.set(...toWorld(bx, by, bz));
        root.add(pt);
        lights.push({ light: pt, baseIntensity: intensity, flicker, audioGain: 0.36 });
    };
    addLight(7.5, 5.8, 11.5, 0xff8c3c, 2.45, 5.0, 0.20); // 营地篝火主暖光
    addLight(10.5, 7.2, 9.5, 0xffb862, 1.55, 4.0, 0.10); // 林间路标悬灯（倒映溪面）
    addLight(3.5, 2.2, 16.0, 0xf2c968, 0.85, 2.2, 0.06); // 前西树根发光洞穴

    // 营地篝火原版像素炊烟（big_smoke_0..11）
    const smoke = await createCampfireSmoke(toWorld(7.5, 5.7, 11.5), {
        count: 6,
        rise: 0.92,
        speed: 0.22,
        scale: 0.25,
        opacity: 0.72,
    });
    root.add(smoke.group);

    // 自主巡林、嗅地并在开阔营地篝火与倒木长椅旁清晰可见的灰狼 + 2 只溪畔蜜蜂
    const actors = [];
    const wolf = await createWolfActor({
        world: compiled.world,
        voxelScale,
        bx: 9.4,
        by: 5.0,
        bz: 12.6,
        yaw: 0.48,
        bounds: { minX: 6.0, maxX: 11.4, minZ: 9.2, maxZ: 15.4 },
        allowedPred: (bx, bz) => {
            if (Math.hypot(bx - 7.5, bz - 11.5) < 1.15) return false; // 绕开燃烧的篝火
            if (bx < 6.2 && bz < 10.6) return false; // 避开帐篷与木桶
            return true;
        },
        allowStep: 0,
        walkSpeed: 0.98,
    });
    wolf.mesh.scale.setScalar(voxelScale * 1.24);
    root.add(wolf.mesh);
    actors.push(wolf);

    const beePois = [
        [12.5, 6.9, 7.6],  // 溪面睡莲
        [14.0, 6.9, 13.8], // 下游睡莲与野花
        [10.8, 7.6, 10.4], // 路标悬灯旁
        [8.8, 7.2, 14.8],  // 营地南缘草坪
    ];
    const bee = await createBeeActor({
        world: compiled.world,
        voxelScale,
        bx: 12.6,
        by: 7.2,
        bz: 12.8,
        bounds: { minX: 7.2, maxX: 15.6, minY: 6.8, maxY: 9.8, minZ: 6.4, maxZ: 15.8 },
        pois: beePois,
        clearance: 0.56,
        cruiseSpeed: 1.16,
    });
    bee.mesh.scale.setScalar(voxelScale * 0.96);
    root.add(bee.mesh);
    actors.push(bee);

    return {
        group: root,
        lights,
        actors,
        meta: VOXELIUM_SCENE_META.forest,
        update(t) {
            smoke.update(t);
        },
        cameras: [
            { pos: [9.4, 6.2, 10.9], look: [-0.94, 1.40, 0.86] },
            { pos: [8.8, 5.7, 10.2], look: [-0.90, 1.42, 0.82] },
            { pos: [7.8, 4.9, 9.0], look: [-0.82, 1.44, 0.76] },
        ],
    };
}
