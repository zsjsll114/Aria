// 要塞双层图书馆的剖面，橡木夹层、书架与吊灯共用中央通道。
import { cutStrongholdRock } from './strongholdRock.js';
import { THREE } from '../../hakoniwa/threeRef.js';
import { VoxelWorld, getCachedCompiledWorld, buildVoxelGroup } from '../voxelMesher.js';
import { VOXELIUM_SCENE_META } from '../sceneResolver.js';
import { createSilverfishActor } from '../mobActors.js';

function strongholdBrick(x, y, z) {
    const h = (x * 13 + y * 29 + z * 19) % 10;
    if (h < 2) return 'cracked_stone_bricks';
    if (h < 5) return 'mossy_stone_bricks';
    return 'stone_bricks';
}

export function buildStrongholdWorld() {
    const w = new VoxelWorld(20, 16, 20);

    cutStrongholdRock(w, 16, 17, 14);

    // 2. 原版 `Library.java`（14×11×15：X=2..16, Z=2..17, Y=3..13）石砖外墙 + 纯净橡木地板
    for (let z = 2; z <= 17; z++) {
        for (let x = 2; x <= 16; x++) {
            const wall = x === 2 || z === 2 || x === 16 || z === 17;
            w.set(x, 3, z, wall ? strongholdBrick(x, 3, z) : 'oak_planks');
        }
    }
    // 北墙 (Z=2) 与西墙 (X=2) 石砖壁 + 顶部残缺石砖穹顶沿（前右敞开以便观景）
    for (let y = 4; y <= 13; y++) {
        for (let x = 2; x <= 16; x++) {
            w.set(x, y, 2, strongholdBrick(x, y, 2));
        }
        for (let z = 2; z <= 17; z++) {
            w.set(2, y, z, strongholdBrick(2, y, z));
        }
    }
    for (let x = 2; x <= 16; x++) {
        w.set(x, 14, 2, strongholdBrick(x, 14, 2));
        w.set(x, 14, 3, strongholdBrick(x, 14, 3));
    }
    for (let z = 2; z <= 17; z++) {
        w.set(2, 14, z, strongholdBrick(2, 14, z));
        w.set(3, 14, z, strongholdBrick(3, 14, z));
    }
    // 顶部双锚定 L 型石砖承重梁（西墙 X=2..10 与北墙 Z=2..9 双端锚固交汇于 (10,14,9) 悬挂大吊灯，零悬臂断头！）
    for (let x = 2; x <= 10; x++) {
        w.set(x, 14, 9, strongholdBrick(x, 14, 9));
    }
    for (let z = 2; z <= 9; z++) {
        w.set(10, 14, z, strongholdBrick(10, 14, z));
    }

    // 3. 原版一层书架矩阵（Y=4..6）：沿北西两墙 + 大厅内两列经典双面书架隔断 + 橡木柱收口！
    for (let x = 3; x <= 15; x++) {
        if (x === 6 || x === 12) {
            w.fill(x, 4, 3, x, 7, 3, 'oak_planks');
        } else {
            w.fill(x, 4, 3, x, 6, 3, 'bookshelf');
        }
    }
    for (let z = 4; z <= 16; z++) {
        if (z === 7 || z === 13) {
            w.fill(3, 4, z, 3, 7, z, 'oak_planks');
        } else {
            w.fill(3, 4, z, 3, 6, z, 'bookshelf');
        }
    }
    // 大厅内经典原版独立双面书架（两列 X=6..7 与 X=12..13，高 3 格 Y=4..6，两端立橡木板柱）
    for (const bx of [6, 12]) {
        for (let z = 6; z <= 8; z++) {
            w.fill(bx, 4, z, bx + 1, 6, z, 'bookshelf');
        }
        w.fill(bx, 7, 6, bx + 1, 7, 8, 'oak_planks');
        if (bx === 12) continue;
        for (let z = 12; z <= 14; z++) {
            w.fill(bx, 4, z, bx + 1, 6, z, 'bookshelf');
        }
        w.fill(bx, 7, 12, bx + 1, 7, 14, 'oak_planks');
    }

    // 打开前排书架，露出下层中央通道。端头、回廊和横梁采用同一组橡木立柱。
    w.fill(12, 4, 14, 14, 5, 14, 'bookshelf');
    w.fill(12, 6, 14, 14, 6, 14, 'oak_slab');
    for (const [x, z] of [[6, 3], [12, 3], [3, 7], [3, 13], [15, 6], [6, 16]]) {
        w.fill(x, 4, z, x, 7, z, 'oak_log', { axis: 'y' });
        if (x === 3 || z === 3) w.fill(x, 9, z, x, 13, z, 'oak_log', { axis: 'y' });
    }

    // 4. 原版二层橡木板环廊（Y=8）+ 橡木栅栏护栏（Y=9）+ 二层贴墙书架（Y=9..11）+ 角落橡木爬梯！
    w.fill(3, 8, 3, 15, 8, 6, 'oak_planks');
    w.fill(3, 8, 6, 6, 8, 16, 'oak_planks');
    for (let x = 6; x <= 15; x++) {
        if (x === 10) continue; // 爬梯登口
        w.set(x, 9, 6, 'oak_fence');
    }
    for (let z = 7; z <= 16; z++) {
        w.set(6, 9, z, 'oak_fence');
    }
    // 二层贴墙 3 格高书架
    for (let x = 3; x <= 15; x++) {
        if (x === 6 || x === 12) {
            w.fill(x, 9, 3, x, 12, 3, 'oak_planks');
        } else {
            w.fill(x, 9, 3, x, 11, 3, 'bookshelf');
        }
    }
    for (let z = 4; z <= 16; z++) {
        if (z === 7 || z === 13) {
            w.fill(3, 9, z, 3, 12, z, 'oak_planks');
        } else {
            w.fill(3, 9, z, 3, 11, z, 'bookshelf');
        }
    }
    // 沿两侧书墙做连续檐口，楼板下的横梁与柱头相接。
    w.fill(3, 7, 6, 15, 7, 6, 'oak_log', { axis: 'x' });
    w.fill(6, 7, 7, 6, 7, 16, 'oak_log', { axis: 'z' });
    w.fill(3, 13, 3, 15, 13, 3, 'oak_log', { axis: 'x' });
    w.fill(3, 13, 4, 3, 13, 16, 'oak_log', { axis: 'z' });
    for (const [x, z] of [[6, 6], [15, 6], [6, 16]]) {
        w.set(x, 10, z, 'torch');
    }

    // 原版贴柱橡木爬梯直通二层夹层
    w.fill(10, 4, 5, 10, 8, 5, 'oak_planks');
    for (let y = 4; y <= 8; y++) {
        w.set(10, y, 6, 'ladder', { facing: 'south' });
    }
    // 原版图书馆双藏宝木箱（一层角落 + 二层回廊角落）
    w.set(4, 4, 15, 'chest', { facing: 'east' });
    w.set(14, 9, 4, 'chest', { facing: 'south' });

    // 5. 原版 `Library.java` 标志性中央 5×5 十字橡木栅栏火把大吊灯（悬于石砖梁下 X=10, Z=9, Y=10..13！）
    w.fill(10, 10, 9, 10, 13, 9, 'oak_fence');
    for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-2, 0], [2, 0], [0, -2], [0, 2]]) {
        w.set(10 + dx, 10, 9 + dz, 'oak_fence');
    }
    for (const [dx, dz] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) {
        w.set(10 + dx, 11, 9 + dz, 'torch');
    }

    // 6. 原版图书馆标志性上层书架蛛网（全部锚定 >=2 个实心方块/栅栏！）与壁挂火把
    for (const [cx, cy, cz] of [
        [4, 12, 3], [5, 12, 3], [7, 12, 3], [11, 12, 3], [13, 12, 3],
        [3, 12, 6], [3, 12, 8], [3, 12, 12], [3, 7, 6], [4, 7, 3],
        [7, 9, 7], [12, 7, 9],
    ]) {
        if (!w.get(cx, cy, cz)) {
            let anchors = 0;
            for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
                const nb = w.get(cx + dx, cy + dy, cz + dz);
                if (nb && (nb.id === 'bookshelf' || nb.id === 'oak_planks' || nb.id === 'stone_bricks' || nb.id === 'mossy_stone_bricks' || nb.id === 'cracked_stone_bricks' || nb.id === 'oak_fence')) {
                    anchors++;
                }
            }
            if (anchors >= 2) w.set(cx, cy, cz, 'cobweb');
        }
    }
    w.set(6, 6, 4, 'wall_torch', { facing: 'south' });
    w.set(12, 6, 4, 'wall_torch', { facing: 'south' });
    w.set(4, 6, 7, 'wall_torch', { facing: 'east' });
    w.set(4, 6, 13, 'wall_torch', { facing: 'east' });
    w.set(6, 11, 4, 'wall_torch', { facing: 'south' });
    w.set(12, 11, 4, 'wall_torch', { facing: 'south' });

    return w;
}

export async function buildStrongholdScene(atlases, buildOpts = {}) {
    const compiled = getCachedCompiledWorld('stronghold', buildStrongholdWorld, { underground: true });
    const voxelScale = 4.32 / 20; // 0.216
    const cx = compiled.world.sizeX * 0.5;
    const cz = compiled.world.sizeZ * 0.5;
    const root = new THREE.Group();
    root.name = 'scene_stronghold';

    const meshGroup = buildVoxelGroup(THREE, compiled, atlases, {
        voxelScale,
        enablePom: buildOpts.enablePom !== false,
        emissiveIntensity: 1.52,
        cutoutEmissive: 1.90,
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
    addLight(10.5, 11.4, 9.5, 0xffcc89, 1.22, 6.2, 0.06); // 中央 5×5 橡木火把大吊灯主光
    addLight(9.5, 6.2, 11.5, 0xffbd68, 1.45, 4.8, 0.05);  // 一层纯橡木阅览廊道暖光
    addLight(6.5, 6.8, 4.5, 0xffae52, 1.35, 4.0, 0.06);   // 一层北廊火把
    addLight(4.5, 11.6, 8.5, 0xffb65e, 1.40, 4.2, 0.06);  // 二层西廊火把

    addLight(14.8, 7.2, 15.4, 0xffd69e, 1.36, 4.2, 0.03);
    addLight(6.4, 11.2, 15.5, 0xffc072, 1.04, 3.4, 0.05);
    const actors = [];
    for (const [bx, bz, seed] of [[9.8, 10.6, 41], [9.6, 15.2, 83]]) {
        const sf = await createSilverfishActor({
            world: compiled.world,
            voxelScale,
            bx,
            by: 4.0,
            bz,
            bounds: { minX: 8.2, maxX: 11.6, minZ: 7.4, maxZ: 16.2 },
            seed,
        });
        sf.mesh.scale.setScalar(voxelScale * 1.55);
        root.add(sf.mesh);
        actors.push(sf);
    }

    return {
        group: root,
        lights,
        actors,
        meta: VOXELIUM_SCENE_META.stronghold,
        cameras: [
            { pos: [10.1, 7.3, 10.0], look: [-0.92, 1.56, 0.84] },
            { pos: [9.6, 6.7, 9.5], look: [-0.88, 1.60, 0.80] },
            { pos: [8.0, 5.6, 8.2], look: [-0.80, 1.66, 0.72] },
        ],
    };
}
