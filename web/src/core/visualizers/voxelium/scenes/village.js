// 平原村庄的铁匠铺、市集、农田和喷泉沿两条草径展开。
import { scatter } from './landscape.js';
import { THREE } from '../../hakoniwa/threeRef.js';
import { VoxelWorld, getCachedCompiledWorld, buildVoxelGroup } from '../voxelMesher.js';
import { NBT_BLUEPRINTS } from '../nbtBlueprints.js';
import { VOXELIUM_SCENE_META } from '../sceneResolver.js';
import { createVillagerActor, createCatActor } from '../mobActors.js';

export function buildVillageWorld() {
    const w = new VoxelWorld(24, 20, 24);

    // 1. 真实主世界平原地层（自然深板岩 → 岩石/零星煤矿 → 泥土 → 平原草方块，绝无虚构地下空室）
    for (let z = 0; z < 24; z++) {
        for (let x = 0; x < 24; x++) {
            const grain = scatter(x, z);
            const wave = Math.sin(x * 0.42 + z * 0.34) + Math.cos(z * 0.52 - x * 0.28);
            w.set(x, 0, z, 'deepslate');
            w.set(x, 1, z, wave > 1.35 ? 'deepslate' : grain > 0.89 ? 'coal_ore' : wave < -0.42 ? 'tuff' : 'stone');
            w.set(x, 2, z, wave < -1.05 ? 'dirt' : grain > 0.80 ? 'gravel' : wave > 0.48 ? 'andesite' : 'stone');
            w.set(x, 3, z, wave > 1.28 ? 'andesite' : 'dirt');
            w.set(x, 4, z, 'grass_block', { tint: [1.32 + wave * 0.08, 1.18, 0.68] });
        }
    }

    // 2. 连贯原版村庄 3 格宽草径主干道（按原版村庄 Jigsaw 道路逻辑无缝替换草地；北端 Z<=3 留给背景橡树林荫！）
    for (let z = 4; z <= 22; z++) {
        for (let x = 10; x <= 12; x++) {
            w.set(x, 4, z, 'dirt_path');
        }
    }
    for (let x = 1; x <= 22; x++) {
        for (let z = 11; z <= 13; z++) {
            w.set(x, 4, z, 'dirt_path');
        }
    }

    // 3. 官方 Mojang `plains_weaponsmith_1.nbt`（9×8×11，rotY=2 将经典敞开圆石锻炉门廊、熔岩槽、双熔炉与铁栏杆正面朝南面向广场与镜头！）
    w.stampNBT(NBT_BLUEPRINTS.plains_weaponsmith_1, 1, 4, 1, 2, {
        supportBlock: 'cobblestone',
        extendFoundation: true,
    });

    // 4. 官方 Mojang `plains_meeting_point_5.nbt`（10×6×11，原版平原黄白羊毛雨棚集市摊位 + 橡木半砖顶 + 悬钟！）
    w.stampNBT(NBT_BLUEPRINTS.plains_meeting_point_5, 13, 4, 1, 0, {
        supportBlock: 'dirt',
        extendFoundation: false,
    });

    // 5. 官方 Mojang `plains_fountain_01.nbt`（9×4×9，原版圆石村庄喷泉 + 顶柱落水 + 金钟 + 四角火把 + 草径！）
    w.stampNBT(NBT_BLUEPRINTS.plains_fountain_01, 11, 4, 12, 0, {
        supportBlock: 'cobblestone',
        extendFoundation: false,
    });
    // 石柱正上方为泉眼，四臂向外降低后折入水帘。
    for (let y = 6; y <= 7; y++) {
        for (let z = 14; z <= 18; z++) {
            for (let x = 13; x <= 17; x++) {
                const c = w.get(x, y, z);
                if (c?.id === 'water') {
                    const source = y === 7 && x === 15 && z === 16;
                    w.set(x, y, z, 'water', source ? { level: 0 } : { falling: true, level: 1 });
                }
            }
        }
    }

    // 6. 官方 Mojang `plains_small_farm_1.nbt`（7×6×9，原版橡木原木围框麦田 + 灌溉水渠 + 堆肥桶！）
    w.stampNBT(NBT_BLUEPRINTS.plains_small_farm_1, 2, 4, 14, 0, {
        supportBlock: 'dirt',
        extendFoundation: false,
    });
    // 赋予麦田自然错落的生长阶段（避免所有麦穗整齐同高）
    const stages = [7, 5, 2, 6, 4, 7, 1, 6, 5, 7, 3, 2, 7, 6, 4, 7, 5, 3];
    let wi = 0;
    for (let z = 14; z <= 22; z++) {
        for (let x = 2; x <= 8; x++) {
            const c = w.get(x, 5, z);
            if (c && c.id === 'wheat') {
                w.set(x, 5, z, 'wheat', { stage: stages[wi++ % stages.length] });
            }
        }
    }

    // 7. 官方 Mojang `plains_lamp_1.nbt`（原版村庄黑羊毛四火把木柱路灯）
    w.stampNBT(NBT_BLUEPRINTS.plains_lamp_1, 9, 4, 20, 0, {
        extendFoundation: false,
    });

    // 市集后方的林冠、麦田边的草垛和东边草径围出开阔的喷泉广场。
    w.placeTree('oak', 11, 5, 3, { height: 7, tint: [1.22, 1.11, 0.70] });
    w.placeTree('birch', 19, 5, 1, { height: 7 });
    w.placeTree('oak', 2, 5, 12, { height: 6, tint: [1.30, 1.16, 0.76] });
    w.placeTree('oak', 14, 5, 2, { height: 5, tint: [1.09, 1.19, 0.68] });
    for (const [x, z] of [[21, 15], [22, 15], [22, 14], [21, 16], [13, 2], [12, 3]]) {
        if (!w.get(x, 5, z)) w.set(x, 5, z, 'oak_leaves');
    }
    w.fill(3, 5, 13, 5, 5, 13, 'hay_block', { axis: 'x' });
    w.set(4, 6, 13, 'hay_block');
    w.set(6, 5, 13, 'barrel');
    w.fill(2, 5, 16, 2, 5, 20, 'oak_fence');
    w.fill(3, 5, 22, 5, 5, 22, 'oak_fence');
    w.set(2, 6, 20, 'torch');
    for (let z = 12; z <= 21; z++) {
        const x = z < 16 ? 19 : z < 19 ? 18 : 17;
        w.fill(x, 4, z, x + 1, 4, z, 'dirt_path');
    }
    w.fill(12, 4, 20, 18, 4, 20, 'dirt_path');
    // 路灯底部第一层为空，柱脚落在整块草地上。
    w.set(10, 4, 21, 'grass_block');
    for (let z = 0; z < 24; z++) {
        for (let x = 0; x < 24; x++) {
            if (w.get(x, 4, z)?.id !== 'grass_block' || w.get(x, 5, z)) continue;
            if (x >= 9 && x <= 19 && z >= 10 && z <= 20) continue;
            const s = scatter(x + 11, z + 3);
            const tuft = { dx: (scatter(z, x) - 0.5) * 0.20, dz: (scatter(x, z) - 0.5) * 0.20 };
            if (s > 0.84) {
                const fl = s > 0.94 ? 'oxeye_daisy' : s > 0.89 ? 'poppy' : 'dandelion';
                w.set(x, 5, z, fl, tuft);
            } else if (s > 0.68 && !w.get(x, 6, z) && (x >= 20 || z >= 21 || x <= 1)) {
                w.set(x, 5, z, 'tall_grass', { half: 'lower', ...tuft, tint: [1.34, 1.18, 0.68] });
                w.set(x, 6, z, 'tall_grass', { half: 'upper', ...tuft, tint: [1.34, 1.18, 0.68] });
            } else if (s > 0.40) {
                w.set(x, 5, z, 'short_grass', { ...tuft, tint: [1.36, 1.18, 0.68], scale: 0.72 + s * 0.34 });
            }
        }
    }

    return w;
}

export async function buildVillageScene(atlases, buildOpts = {}) {
    const compiled = getCachedCompiledWorld('village', buildVillageWorld, { underground: false });
    const voxelScale = 4.32 / 24; // 0.18，精准贴合底座玻璃罩
    const cx = compiled.world.sizeX * 0.5;
    const cz = compiled.world.sizeZ * 0.5;
    const root = new THREE.Group();
    root.name = 'scene_village';

    const meshGroup = buildVoxelGroup(THREE, compiled, atlases, {
        voxelScale,
        enablePom: buildOpts.enablePom !== false,
        emissiveIntensity: 1.48,
        cutoutEmissive: 1.85,
    });
    root.add(meshGroup);

    const toWorld = (bx, by, bz) => [(bx - cx) * voxelScale, by * voxelScale, (bz - cz) * voxelScale];
    const lights = [];
    const addLight = (bx, by, bz, color, intensity, distance, flicker = 0.06) => {
        const pt = new THREE.PointLight(color, intensity, distance, 1.75);
        pt.position.set(...toWorld(bx, by, bz));
        root.add(pt);
        lights.push({ light: pt, baseIntensity: intensity, flicker, audioGain: 0.20 });
    };
    addLight(15.5, 8.2, 16.5, 0xffdfb8, 0.60, 4.4, 0.05); // 喷泉四角火把
    addLight(17.5, 8.2, 7.5, 0xffbe64, 0.78, 4.4, 0.05);  // 集市雨棚火把
    addLight(3.5, 6.4, 9.8, 0xff7830, 1.55, 3.8, 0.08);   // 铁匠铺朝南敞开熔岩锻炉火光
    addLight(10.5, 7.5, 21.5, 0xffb858, 0.76, 4.0, 0.05); // 村口原版路灯

    const actors = [];
    const villagerPeers = [];
    const streetBounds = { minX: 8.5, maxX: 21.5, minZ: 10.5, maxZ: 22.0 };
    const streetAllowed = (bx, bz) => {
        if (bx > 12.2 && bx < 19.2 && bz > 13.2 && bz < 20.2) return false; // 绕开圆石喷泉
        if (bx > 8.4 && bx < 11.6 && bz > 19.4 && bz < 22.6) return false;  // 绕开路灯柱
        return true;
    };

    const villager1 = await createVillagerActor({
        world: compiled.world,
        voxelScale,
        bx: 11.2,
        by: 5.0,
        bz: 15.8,
        bounds: streetBounds,
        allowedPred: streetAllowed,
        allowStep: 0,
        walkSpeed: 0.94,
        peers: villagerPeers,
    });
    villager1.mesh.scale.setScalar(voxelScale * 1.05);
    root.add(villager1.mesh);
    actors.push(villager1);

    const villager2 = await createVillagerActor({
        world: compiled.world,
        voxelScale,
        bx: 16.5,
        by: 5.0,
        bz: 11.8,
        bounds: { minX: 11.0, maxX: 21.5, minZ: 10.5, maxZ: 13.5 },
        allowedPred: streetAllowed,
        allowStep: 0,
        walkSpeed: 0.88,
        peers: villagerPeers,
    });
    villager2.mesh.scale.setScalar(voxelScale * 1.04);
    root.add(villager2.mesh);
    actors.push(villager2);

    const cat = await createCatActor({
        world: compiled.world,
        bx: 19.8,
        by: 5.0,
        bz: 11.4,
        voxelScale,
        rotY: -0.75,
    });
    cat.mesh.scale.setScalar(voxelScale * 1.24);
    root.add(cat.mesh);
    actors.push(cat);

    return {
        group: root,
        lights,
        actors,
        meta: VOXELIUM_SCENE_META.village,
        cameras: [
            { pos: [8.2, 7.45, 11.25], look: [-0.94, 1.38, 0.84] },
            { pos: [7.3, 7.2, 10.6], look: [-0.90, 1.42, 0.80] },
            { pos: [6.2, 5.7, 9.2], look: [-0.82, 1.46, 0.72] },
        ],
    };
}
