// 西南外岛支撑末地城和登船廊，船体独立悬浮在右侧。
import { THREE } from '../../hakoniwa/threeRef.js';
import { VoxelWorld, getCachedCompiledWorld, buildVoxelGroup } from '../voxelMesher.js';
import { NBT_BLUEPRINTS } from '../nbtBlueprints.js';
import { VOXELIUM_SCENE_META } from '../sceneResolver.js';
import { createShulkerActor } from '../mobActors.js';
import { createDragonHeadProp } from '../portalShaders.js';

export function buildEndCityWorld() {
    const w = new VoxelWorld(36, 30, 36);

    // 外岛的长轴沿城塔延伸，靠码头一侧留出种植带。
    for (let z = 13; z < 35; z++) {
        for (let x = 0; x <= 16; x++) {
            const d = Math.hypot(x - 7.3, (z - 24) * 0.78) + 0.58 * Math.sin(x * 0.7 + z * 0.46);
            if (d > 8.2) continue;
            const top = d < 7.15 ? 3 : 2;
            const bottom = d < 4 ? 0 : d < 5.9 ? 1 : 2;
            w.fill(x, bottom, z, x, top, z, 'end_stone');
        }
    }
    w.stampNBT(NBT_BLUEPRINTS.end_city_base_floor, 1, 4, 20, 0, {
        supportBlock: 'end_stone_bricks',
        extendFoundation: true,
    });
    // 下层蓝图只有四壁，塔基底部又只有梯井，补齐承重的楼板与登船廊。
    w.fill(2, 8, 21, 9, 8, 28, 'purpur_block');
    w.fill(9, 8, 23, 14, 8, 25, 'purpur_block');
    for (const z of [22, 26]) {
        w.fill(10, 8, z, 14, 8, z, 'purpur_pillar', { axis: 'x' });
        w.fill(10, 9, z, 14, 9, z, 'purpur_slab');
        w.set(10, 7, z, 'purpur_stairs', { facing: 'west', half: 'top' });
    }
    w.stampNBT(NBT_BLUEPRINTS.end_city_tower_base, 2, 8, 21, 0, { extendFoundation: false });
    w.stampNBT(NBT_BLUEPRINTS.end_city_tower_piece, 2, 15, 21, 0, { extendFoundation: false });
    w.stampNBT(NBT_BLUEPRINTS.end_city_tower_top, 1, 19, 20, 0, { extendFoundation: false });
    // 向东面向末地船探出的官方登船拱门（end_city/bridge_end.nbt，rotY=1 朝 +X！）
    w.stampNBT(NBT_BLUEPRINTS.end_city_bridge_end, 15, 7, 22, 1, { extendFoundation: false });

    // 外岛边缘的分叉紫颂树
    const placeChorus = (bx, bz, h) => {
        if (!w.isSolid(bx, 3, bz)) return;
        w.fill(bx, 4, bz, bx, 4 + h, bz, 'chorus_plant');
        w.set(bx, 5 + h, bz, 'chorus_flower');
        if (w.inBounds(bx + 1, 4 + h - 1, bz)) {
            w.set(bx + 1, 4 + h - 2, bz, 'chorus_plant');
            w.set(bx + 1, 4 + h - 1, bz, 'chorus_flower');
        }
        if (w.inBounds(bx, 4 + h - 1, bz + 1)) {
            w.set(bx, 4 + h - 3, bz + 1, 'chorus_plant');
            w.set(bx, 4 + h - 2, bz + 1, 'chorus_flower');
        }
    };
    placeChorus(4, 30, 4);
    placeChorus(10, 30, 3);
    placeChorus(12, 20, 6);
    placeChorus(6, 17, 5);

    w.stampNBT(NBT_BLUEPRINTS.end_city_ship, 21, 6, 3, 2, { extendFoundation: false });
    return w;
}

export async function buildEndCityScene(atlases, buildOpts = {}) {
    const compiled = getCachedCompiledWorld('end_city', buildEndCityWorld, { underground: false });
    const voxelScale = 4.32 / 36; // 0.12，从容容纳 1:1 官方末地船 + 深空悬峡 + 末地城主塔！
    const cx = compiled.world.sizeX * 0.5;
    const cz = compiled.world.sizeZ * 0.5;
    const root = new THREE.Group();
    root.name = 'scene_end_city';

    const meshGroup = buildVoxelGroup(THREE, compiled, atlases, {
        voxelScale,
        enablePom: buildOpts.enablePom !== false,
        emissiveIntensity: 1.56,
        cutoutEmissive: 1.98,
    });
    root.add(meshGroup);

    const toWorld = (bx, by, bz) => [(bx - cx) * voxelScale, by * voxelScale, (bz - cz) * voxelScale];
    const lights = [];
    const addLight = (bx, by, bz, color, intensity, distance, flicker = 0.05) => {
        const pt = new THREE.PointLight(color, intensity, distance, 1.75);
        pt.position.set(...toWorld(bx, by, bz));
        root.add(pt);
        lights.push({ light: pt, baseIntensity: intensity, flicker, audioGain: 0.20 });
    };
    addLight(7.0, 21.5, 27.0, 0xffefd2, 0.75, 5.6, 0.04);  // 末地城宝塔顶末地烛
    addLight(15.5, 11.5, 25.5, 0xeadbff, 0.54, 4.6, 0.04); // 登船拱门照亮潜影贝
    addLight(30.5, 17.5, 15.0, 0xffe5bd, 1.18, 6.2, 0.04); // 官方末地船主甲板与帆桅光照
    addLight(29.5, 15.2, 30.0, 0xf2d8ff, 0.56, 5.0, 0.04); // 船首官方原位 3D 末影龙首轮廓光

    const actors = [];
    // 1. 末地船主甲板明处半开探头潜影贝（原版末地船标志守卫！）
    const shulkerShip = await createShulkerActor({
        world: compiled.world,
        bx: 24.5,
        by: 14.0,
        bz: 20.5,
        voxelScale,
        seed: 31,
    });
    shulkerShip.mesh.scale.setScalar(voxelScale * 1.25);
    root.add(shulkerShip.mesh);
    actors.push(shulkerShip);

    // 2. 末地城登船拱门露台守卫潜影贝
    const shulkerTower = await createShulkerActor({
        world: compiled.world,
        bx: 12.5,
        by: 9.0,
        bz: 24.5,
        voxelScale,
        seed: 67,
    });
    shulkerTower.mesh.scale.setScalar(voxelScale * 1.25);
    root.add(shulkerTower.mesh);
    actors.push(shulkerTower);

    // 3. 精准落于官方 `ship.nbt` `dragon_wall_head` 坐标 [6,8,0] rotY=2 -> (27, 14, 31) 的 3D 末影龙首！
    const dragonHead = await createDragonHeadProp(toWorld(27.5, 13.25, 31.48), 0, voxelScale * 1.28);
    root.add(dragonHead.mesh);
    actors.push(dragonHead);

    return {
        group: root,
        lights,
        actors,
        meta: VOXELIUM_SCENE_META.end_city,
        cameras: [
            { pos: [8.6, 7.0, 11.4], look: [-0.88, 1.82, 0.78] },
            { pos: [7.2, 6.6, 11.3], look: [-0.84, 1.86, 0.74] },
            { pos: [6.2, 5.75, 10.0], look: [-0.76, 1.90, 0.68] },
        ],
    };
}
