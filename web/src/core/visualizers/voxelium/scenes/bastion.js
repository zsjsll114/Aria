// 黑石堡垒的熔岩池、宝藏岛和桥沿南侧剖开。后墙使用城垣蓝图并开出悬灯壁龛。
import { THREE } from '../../hakoniwa/threeRef.js';
import { VoxelWorld, getCachedCompiledWorld, buildVoxelGroup } from '../voxelMesher.js';
import { NBT_BLUEPRINTS } from '../nbtBlueprints.js';
import { VOXELIUM_SCENE_META } from '../sceneResolver.js';
import { createPiglinActor } from '../mobActors.js';

export function buildBastionWorld() {
    const w = new VoxelWorld(24, 22, 24);

    // 1. 底层黑石基盘（Y=0 严密承托整个官方熔岩宝库底盆）
    w.fill(0, 0, 0, 23, 0, 23, 'blackstone');

    // 2. 1:1 官方 Mojang `bastion/treasure/bases/lava_basin.nbt`（24×11×24）
    //    仅保留底层完整熔岩海与黑石底盆 (wy<=5)，剔除原文件顶部悬空的独立天花板残片 (local y=7..10)，杜绝任何悬空块！
    w.stampNBT(NBT_BLUEPRINTS.bastion_lava_basin, 0, 1, 0, 0, {
        extendFoundation: false,
        filter: (_wx, wy, _wz) => wy <= 5,
    });

    // 2b. 连续围合的官方黑石宝库盆壁：北西高承重堡垒壁 (Y=1..8) + 东南低矮剖面围堰 (Y=1..4)，100% 锁住沸腾熔岩海！
    const bastionWallBlock = (x, y, z) => {
        const h = (x * 13 + y * 29 + z * 17) % 19;
        if (h === 0 && y >= 4 && y <= 7) return 'gilded_blackstone';
        if (h < 4) return 'cracked_polished_blackstone_bricks';
        if (h < 8) return 'blackstone';
        return 'polished_blackstone_bricks';
    };
    for (let x = 0; x < 24; x++) {
        for (let y = 1; y <= 8; y++) {
            w.set(x, y, 0, bastionWallBlock(x, y, 0));
            w.set(x, y, 1, bastionWallBlock(x, y, 1));
        }
        for (let y = 1; y <= 4; y++) {
            w.set(x, y, 23, bastionWallBlock(x, y, 23));
        }
    }
    for (let z = 0; z < 24; z++) {
        for (let y = 1; y <= 8; y++) {
            w.set(0, y, z, bastionWallBlock(0, y, z));
            w.set(1, y, z, bastionWallBlock(1, y, z));
        }
        for (let y = 1; y <= 4; y++) {
            w.set(23, y, z, bastionWallBlock(23, y, z));
        }
    }

    // 3. 后左 L 型剖切贴印官方 `bastion/units/ramparts/ramparts_2.nbt`（16×12×16）
    //    精准落座于 oy=5 并向下延伸实心黑石基脚至 Y=1，从熔岩海拔地而起零悬空！
    w.stampNBT(NBT_BLUEPRINTS.bastion_ramparts_2, 0, 5, 0, 0, {
        supportBlock: 'polished_blackstone_bricks',
        extendFoundation: true,
        filter: (wx, _wy, wz) => wx <= 6 || wz <= 6,
    });

    // 4. 1:1 官方 Mojang `bastion/treasure/bases/centers/center_0.nbt`（7×6×8）
    //    精准落于熔岩海正中 (8, 2, 8)，完整保留 19 块原版金块、镶金黑石、宝箱与黑石矮墙！
    w.stampNBT(NBT_BLUEPRINTS.bastion_treasure_center, 8, 2, 8, 0, {
        supportBlock: 'polished_blackstone_bricks',
        extendFoundation: true,
    });
    // 桥墩止于岛缘以下，不能盖掉 y=5 的金块和箱子。
    w.fill(9, 1, 15, 14, 3, 15, 'polished_blackstone_bricks');

    // 前岸两对桥墩承接黑石桥，猪灵的巡逻区与宝箱错开。
    w.stampNBT(NBT_BLUEPRINTS.bastion_large_bridge, 10, 4, 15, 0, {
        extendFoundation: false,
    });
    for (const [px, pz] of [[10, 16], [13, 16], [10, 19], [13, 19]]) {
        w.fill(px, 1, pz, px, 4, pz, 'polished_blackstone_bricks');
    }
    w.fill(9, 1, 20, 14, 5, 22, 'polished_blackstone_bricks');
    w.set(10, 5, 21, 'gilded_blackstone');
    w.set(13, 5, 21, 'gilded_blackstone');

    // 城垣的断面沿两翼逐级降低。拱下刻出深窗，背后留一层墙封住熔岩。
    w.set(14, 14, 0, null);
    for (const west of [true, false]) {
        const put = (u, y, v, id, props) => w.set(west ? v : u, y, west ? u : v, id, props);
        for (let u = 7; u <= 22; u++) {
            const height = u < 16 ? 10 : 8 - Math.floor((u - 16) / 2);
            const v = u < 16 ? 6 : 1;
            if (u > 15) {
                for (let y = height + 1; y <= 8; y++) {
                    put(u, y, 0, null);
                    put(u, y, 1, null);
                }
            }
            if ([7, 11, 15, 19].includes(u)) {
                for (let y = 2; y <= height + 2; y++) {
                    put(u, y, v + 1, y === height ? 'gilded_blackstone' : 'polished_basalt', { axis: 'y' });
                }
                put(u, height + 3, v + 1, 'polished_blackstone_brick_slab');
            } else if (u < 16) {
                const top = u % 4 === 1 ? 11 : 10;
                for (let y = 5; y <= top; y++) {
                    put(u, y, 6, null);
                    put(u, y, 5, y === 5 ? 'magma' : 'blackstone');
                }
                put(u, top + 1, 6, 'polished_blackstone_bricks');
                if (u % 4 === 1) {
                    put(u, 10, 6, 'chain');
                    put(u, 9, 6, 'lantern', { hanging: true });
                    put(u, 11, 6, 'chain');
                }
            }
        }
        // 外沿露出几道熔岩裂口和黑石扶壁。
        for (const u of [3, 7, 16, 20]) {
            for (let y = 1; y <= 4; y++) put(u, y, 23, y === 3 ? 'gilded_blackstone' : 'polished_basalt');
            put(u, 5, 23, 'polished_blackstone_brick_slab');
        }
        for (const u of [4, 5, 17, 18]) put(u, 3, 23, 'magma');
    }
    w.fill(11, 13, 5, 11, 13, 10, 'polished_blackstone_bricks');
    w.fill(11, 11, 10, 11, 12, 10, 'chain');
    w.set(11, 10, 10, 'spawner');

    for (const x of [9, 14]) {
        w.fill(x, 1, 17, x, 5, 17, 'polished_blackstone_bricks');
        w.set(x, 6, 17, 'netherrack');
        w.set(x, 7, 17, 'fire');
    }

    return w;
}

export async function buildBastionScene(atlases, buildOpts = {}) {
    const compiled = getCachedCompiledWorld('bastion', buildBastionWorld, { underground: true });
    const voxelScale = 4.32 / 24; // 0.18
    const cx = compiled.world.sizeX * 0.5;
    const cz = compiled.world.sizeZ * 0.5;
    const root = new THREE.Group();
    root.name = 'scene_bastion';

    const meshGroup = buildVoxelGroup(THREE, compiled, atlases, {
        voxelScale,
        enablePom: buildOpts.enablePom !== false,
        emissiveIntensity: 1.54,
        cutoutEmissive: 1.92,
    });
    root.add(meshGroup);

    const toWorld = (bx, by, bz) => [(bx - cx) * voxelScale, by * voxelScale, (bz - cz) * voxelScale];
    const lights = [];
    const addLight = (bx, by, bz, color, intensity, distance, flicker = 0.06) => {
        const pt = new THREE.PointLight(color, intensity, distance, 1.75);
        pt.position.set(...toWorld(bx, by, bz));
        root.add(pt);
        lights.push({ light: pt, baseIntensity: intensity, flicker, audioGain: 0.22 });
    };
    addLight(13.5, 8.5, 12.5, 0xffdb90, 1.02, 4.6, 0.05);
    addLight(12.0, 7.5, 19.5, 0xff853c, 1.14, 4.0, 0.08);
    addLight(8.5, 9.5, 14.0, 0xff9c4b, 1.64, 4.4, 0.06);
    addLight(14.0, 9.5, 8.5, 0xffaf61, 1.72, 4.2, 0.05);
    addLight(8.0, 15.8, 8.0, 0xb795d6, 1.1, 4.6, 0.03);

    const actors = [];
    const piglinPeers = [];
    const p1 = await createPiglinActor({
        world: compiled.world,
        voxelScale,
        bx: 11.8,
        by: 6.0,
        bz: 18.0,
        bounds: { minX: 10.4, maxX: 13.4, minZ: 15.6, maxZ: 21.8 },
        allowStep: 0,
        walkSpeed: 0.92,
        peers: piglinPeers,
        seed: 51,
    });
    p1.mesh.scale.setScalar(voxelScale * 1.12);
    root.add(p1.mesh);
    actors.push(p1);

    const p2 = await createPiglinActor({
        world: compiled.world,
        voxelScale,
        bx: 12.6,
        by: 6.0,
        bz: 20.8,
        bounds: { minX: 10.4, maxX: 13.6, minZ: 18.2, maxZ: 22.4 },
        allowStep: 0,
        walkSpeed: 0.85,
        peers: piglinPeers,
        seed: 89,
    });
    p2.mesh.scale.setScalar(voxelScale * 1.12);
    root.add(p2.mesh);
    actors.push(p2);

    return {
        group: root,
        lights,
        actors,
        meta: VOXELIUM_SCENE_META.bastion,
        cameras: [
            { pos: [8.4, 8.45, 11.3], look: [-0.92, 1.54, 0.84] },
            { pos: [7.3, 8.3, 10.5], look: [-0.88, 1.58, 0.80] },
            { pos: [5.8, 7.35, 9.5], look: [-0.80, 1.64, 0.72] },
        ],
    };
}
