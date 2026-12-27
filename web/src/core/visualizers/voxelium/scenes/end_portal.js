// 保留完整的十二个传送门框架、刷怪笼和熔岩沟，切开面向镜头的两面墙。
import { cutStrongholdRock } from './strongholdRock.js';
import { THREE } from '../../hakoniwa/threeRef.js';
import { VoxelWorld, getCachedCompiledWorld, buildVoxelGroup } from '../voxelMesher.js';
import { VOXELIUM_SCENE_META } from '../sceneResolver.js';
import { createEndPortalMesh } from '../portalShaders.js';
import { createSilverfishActor } from '../mobActors.js';

function strongholdStone(x, y, z) {
    const h = (x * 17 + y * 31 + z * 13) % 10;
    if (h < 2) return 'cracked_stone_bricks';
    if (h < 5) return 'mossy_stone_bricks';
    return 'stone_bricks';
}

export function buildEndPortalWorld() {
    const w = new VoxelWorld(18, 16, 18);

    cutStrongholdRock(w, 14, 17, 11);

    // 2. 原版 `PortalRoom.java`（11 宽 X=2..12 × 8 高 Y=3..10 × 16 深 Z=2..17）石砖底板、北壁与西壁
    for (let z = 2; z <= 17; z++) {
        for (let x = 2; x <= 14; x++) {
            w.set(x, 3, z, strongholdStone(x, 3, z));
        }
    }
    for (let y = 4; y <= 10; y++) {
        for (let x = 2; x <= 14; x++) {
            w.set(x, y, 2, strongholdStone(x, y, 2));
        }
        for (let z = 2; z <= 17; z++) {
            w.set(2, y, z, strongholdStone(2, y, z));
        }
    }
    // 顶部残缺要塞石砖天花板（仅留北西顶沿便于从前上方清晰俯瞰 12 枚传送门框架）
    for (let x = 2; x <= 14; x++) {
        w.set(x, 11, 2, strongholdStone(x, 11, 2));
        w.set(x, 11, 3, strongholdStone(x, 11, 3));
    }
    for (let z = 2; z <= 17; z++) {
        w.set(2, 11, z, strongholdStone(2, 11, z));
        w.set(3, 11, z, strongholdStone(3, 11, z));
    }

    // 3. 原版 `PortalRoom.java` 标志性 3×3 铁栏杆壁窗（西壁 2 处 + 北壁 1 处）
    for (let dy = 5; dy <= 7; dy++) {
        for (const wz of [5, 6, 7, 11, 12, 13]) {
            w.set(2, dy, wz, 'iron_bars');
        }
        for (const wx of [7, 8, 9]) {
            w.set(wx, dy, 2, 'iron_bars');
        }
    }

    // 铁窗后凿出两格深的暗廊，窗洞上端以倒置阶梯收口。
    for (const [x, z, dx, dz] of [[2, 5, 0, 1], [2, 11, 0, 1], [7, 2, 1, 0]]) {
        for (let i = 0; i < 3; i++) {
            const u = x + i * dx, v = z + i * dz;
            w.fill(u - dz, 5, v - dx, u - dz, 7, v - dx, null);
            w.fill(u - 2 * dz, 5, v - 2 * dx, u - 2 * dz, 7, v - 2 * dx, 'deepslate');
            w.set(u + dz, 8, v + dx, i === 1 ? 'chiseled_stone_bricks' : 'stone_brick_stairs',
                { half: 'top', facing: dx ? (i ? 'east' : 'west') : (i ? 'south' : 'north') });
        }
    }
    for (const [x, z] of [[3, 3], [6, 3], [10, 3], [13, 3], [3, 9], [3, 16]]) {
        w.fill(x, 4, z, x, 10, z, 'stone_bricks');
        w.set(x, 8, z, 'chiseled_stone_bricks');
        w.set(x, 10, z, 'mossy_stone_bricks');
    }
    // 右壁保留一段断拱，镜头前的熔岩沟保持敞开。
    for (let z = 3; z <= 10; z++) {
        const h = [11, 10, 10, 8, 6, 6, 5, 4][z - 3];
        for (let y = 4; y <= h; y++) w.set(14, y, z, strongholdStone(14, y, z));
    }

    // 4. 原版左右双侧贴壁熔岩渠（沿 X=3 与 X=13，内侧由石砖池沿完整围合！）
    for (let z = 4; z <= 15; z++) {
        w.set(3, 3, z, 'lava');
        w.set(3, 2, z, 'stone_bricks');
        w.set(4, 3, z, strongholdStone(4, 3, z));
        w.set(13, 3, z, 'lava');
        w.set(13, 2, z, 'stone_bricks');
        w.set(12, 3, z, strongholdStone(12, 3, z));
        w.set(14, 3, z, strongholdStone(14, 3, z));
    }

    // 5. 原版 `PortalRoom.java` 抬升石砖祭台（X=5..11, Z=4..10, Y=4..5）+ 5 格宽三阶石砖步梯（X=6..10, Z=11..13）
    for (let y = 4; y <= 5; y++) {
        for (let z = 4; z <= 10; z++) {
            for (let x = 5; x <= 11; x++) {
                w.set(x, y, z, strongholdStone(x, y, z));
            }
        }
    }
    // 5 格宽石砖台阶（完全符合原版 3 级宽梯直通刷怪笼与传送门平台！）
    for (let x = 6; x <= 10; x++) {
        w.set(x, 4, 13, 'stone_brick_stairs', { facing: 'north', half: 'bottom' });
        w.set(x, 4, 12, strongholdStone(x, 4, 12));
        w.set(x, 5, 12, 'stone_brick_stairs', { facing: 'north', half: 'bottom' });
        w.set(x, 4, 11, strongholdStone(x, 4, 11));
        w.set(x, 5, 11, strongholdStone(x, 5, 11));
        w.set(x, 6, 11, 'stone_brick_stairs', { facing: 'north', half: 'bottom' });
    }
    // 框架立在平台上，四周低一格，露出侧面的末地石和青绿饰带。
    w.set(8, 6, 10, 'spawner');
    // 掏空中央 3×3 池腔（X=7..9, Z=6..8, Y=4..6），底铺 3×3 原版熔岩池
    w.fill(7, 4, 6, 9, 6, 8, null);
    w.fill(7, 4, 6, 9, 4, 8, 'lava');
    // 四边朝向池心，四角不补方块。
    for (const fx of [7, 8, 9]) {
        w.set(fx, 6, 5, 'end_portal_frame', { eye: true, facing: 'south' });
        w.set(fx, 6, 9, 'end_portal_frame', { eye: true, facing: 'north' });
    }
    for (const fz of [6, 7, 8]) {
        w.set(6, 6, fz, 'end_portal_frame', { eye: true, facing: 'east' });
        w.set(10, 6, fz, 'end_portal_frame', { eye: true, facing: 'west' });
    }

    // 7. 原版要塞墙壁火把（对称挂于石砖壁柱）
    w.set(5, 6, 3, 'wall_torch', { facing: 'south' });
    w.set(11, 6, 3, 'wall_torch', { facing: 'south' });
    w.set(4, 6, 9, 'wall_torch', { facing: 'east' });
    w.set(3, 6, 15, 'wall_torch', { facing: 'east' });

    for (const x of [5, 11]) {
        w.set(x, 6, 10, 'chiseled_stone_bricks');
        w.set(x, 7, 10, 'torch');
        w.set(x, 4, 11, 'mossy_stone_bricks');
        w.set(x, 5, 11, 'stone_brick_slab');
    }
    return w;
}

export async function buildEndPortalScene(atlases, buildOpts = {}) {
    const compiled = getCachedCompiledWorld('end_portal', buildEndPortalWorld, { underground: true });
    const voxelScale = 0.24;
    const root = new THREE.Group();
    root.name = 'scene_end_portal';

    const meshGroup = buildVoxelGroup(THREE, compiled, atlases, {
        voxelScale,
        enablePom: buildOpts.enablePom !== false,
        emissiveIntensity: 1.54,
        cutoutEmissive: 1.90,
    });
    root.add(meshGroup);

    const toWorld = (bx, by, bz) => [(bx - 9) * voxelScale, by * voxelScale, (bz - 9) * voxelScale];

    // 门面位于框架底部以上 12/16 格。
    const endPortal = createEndPortalMesh(3 * voxelScale, 3 * voxelScale, toWorld(8.5, 6.75, 7.5));
    root.add(endPortal.mesh);

    // 蠹虫刷怪笼内部炙热火星核（还原原版刷怪笼内跳动火焰特征！）
    const spawnerFlameMat = new THREE.MeshBasicMaterial({ color: 0xff8c2a });
    const spawnerFlame = new THREE.Mesh(new THREE.BoxGeometry(voxelScale * 0.34, voxelScale * 0.38, voxelScale * 0.34), spawnerFlameMat);
    spawnerFlame.position.set(...toWorld(8.5, 6.5, 10.5));
    root.add(spawnerFlame);

    const lights = [];
    const addLight = (bx, by, bz, color, intensity, distance, flicker = 0.06) => {
        const pt = new THREE.PointLight(color, intensity, distance, 1.75);
        pt.position.set(...toWorld(bx, by, bz));
        root.add(pt);
        lights.push({ light: pt, baseIntensity: intensity, flicker, audioGain: 0.22 });
    };
    addLight(8.5, 8.0, 7.5, 0x73b7ab, 0.45, 2.8, 0.03);
    addLight(8.5, 6.8, 10.5, 0xff7e28, 1.15, 2.4, 0.08); // 蠹虫刷怪笼内燃暖橙火光
    addLight(8.5, 5.0, 7.5, 0xff6c28, 1.75, 4.4, 0.08);  // 祭台下方熔岩池橙红反光
    addLight(5.5, 7.2, 4.0, 0xffb860, 1.45, 4.2, 0.05);  // 北墙火把
    addLight(4.0, 7.2, 14.5, 0xffb860, 1.45, 4.4, 0.05); // 西墙火把
    addLight(9.5, 7.2, 15.0, 0xffc880, 1.25, 4.4, 0.04); // 前阶明处柔光照亮蠹虫

    const actors = [];
    const sf1 = await createSilverfishActor({
        world: compiled.world,
        voxelScale,
        bx: 6.4,
        by: 4.0,
        bz: 15.0,
        bounds: { minX: 4.6, maxX: 9.8, minZ: 14.0, maxZ: 16.6 },
        seed: 71,
    });
    sf1.mesh.scale.setScalar(voxelScale * 1.45);
    root.add(sf1.mesh);
    actors.push(sf1);

    const sf2 = await createSilverfishActor({
        world: compiled.world,
        voxelScale,
        bx: 11.2,
        by: 4.0,
        bz: 14.6,
        bounds: { minX: 10.0, maxX: 12.2, minZ: 13.6, maxZ: 16.4 },
        seed: 93,
    });
    sf2.mesh.scale.setScalar(voxelScale * 1.42);
    root.add(sf2.mesh);
    actors.push(sf2);

    return {
        group: root,
        lights,
        actors,
        meta: VOXELIUM_SCENE_META.end_portal,
        update(t) {
            endPortal.update(t);
            spawnerFlame.rotation.y = t * 2.6;
            spawnerFlame.scale.setScalar(0.88 + Math.sin(t * 7.2) * 0.14);
        },
        cameras: [
            { pos: [6.5, 9.3, 12.65], look: [-1.04, 1.55, 0.48] },
            { pos: [5.45, 9.1, 11.85], look: [-1.01, 1.60, 0.46] },
            { pos: [4.65, 8.55, 11.25], look: [-1.0, 1.65, 0.36] },
        ],
    };
}
