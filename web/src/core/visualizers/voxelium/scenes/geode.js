/* ============================================================
 * voxelium/scenes/geode.js — 「紫晶秘窟 · AMETHYST GEODE」
 *
 * 100% 遵循 MC 1.17+ 原版三层紫水晶晶洞地质构造：
 *   - 外层：光滑玄武岩（smooth_basalt）
 *   - 中层：纯白方解石（calcite）
 *   - 内壁：紫水晶块（amethyst_block）+ 母岩（budding_amethyst）
 *   - 空腔：4 阶紫水晶晶簇严格沿内壁法线朝洞心生长 + 洞口繁茂苔藓、发光浆果垂藤与暗潭清泉
 *   - 活体精灵：两只发光悦灵（Allay）在晶洞中心优雅盘旋
 * ============================================================ */
import { hangVine, scatter } from './landscape.js';
import { THREE } from '../../hakoniwa/threeRef.js';
import { VoxelWorld, getCachedCompiledWorld, buildVoxelGroup } from '../voxelMesher.js';
import { VOXELIUM_SCENE_META } from '../sceneResolver.js';
import { createAllayActor } from '../mobActors.js';

function inwardFacing(dx, dy, dz) {
    const ax = Math.abs(dx);
    const ay = Math.abs(dy);
    const az = Math.abs(dz);
    if (ay >= ax && ay >= az) return dy > 0 ? 'down' : 'up';
    if (ax >= az) return dx > 0 ? 'west' : 'east';
    return dz > 0 ? 'north' : 'south';
}

export function buildGeodeWorld() {
    const w = new VoxelWorld(18, 18, 18);

    // 岩体两翼包住晶洞，粗砾斜坡汇入发光水潭。
    for (let z = 0; z < 18; z++) {
        for (let x = 0; x < 18; x++) {
            const seed = scatter(x, z);
            const shore = Math.hypot(x - 13, z - 13) + seed;
            const ridge = Math.max(0, 9 - Math.hypot(x - 4, z - 4) * 0.7);
            const height = Math.floor(2 + ridge + 1.55 * seed);
            w.set(x, 0, z, 'smooth_basalt');
            if (shore < 5.25 && x < 17 && z < 17) {
                w.set(x, 1, z, shore < 3 ? 'water' : 'clay');
                w.set(x, 2, z, 'water');
                continue;
            }
            for (let y = 1; y <= height; y++) {
                const seam = Math.sin(x * 0.5 + z * 0.8 + y * 0.7);
                const rock = seam > 0.65 ? 'tuff' : 'cobbled_deepslate';
                w.set(x, y, z, y === height && seed > 0.28 ? 'moss_block' : rock);
            }
        }
    }

    // 2. 精确三层同心球壳紫水晶晶洞（圆心 (8.5, 8.2, 8.2)，朝前右自然破壁剖开）
    const cx = 8.2;
    const cy = 8.2;
    const cz = 8.0;

    for (let y = 2; y <= 15; y++) {
        for (let z = 1; z <= 16; z++) {
            for (let x = 1; x <= 16; x++) {
                const dx = x - cx;
                const dy = (y - cy) * 1.06;
                const dz = z - cz;
                const dist = Math.hypot(dx, dy, dz);

                // 让主晶腔穿透山体，保留从晶床通往水潭的低矮台阶。
                if (dist <= 3.65) w.set(x, y, z, null);
                const ripple = Math.sin(y * 0.75 + z * 0.5) * 0.65;
                if (dx > 0.6 + ripple && dz > 0.4 - ripple && y >= 3 && y <= 14) continue;
                if (dx + dz > 3.6 + ripple && y >= 4 && y <= 13) continue;

                const hash = (x * 37 + y * 59 + z * 13) % 23;
                if (dist <= 6.85 && dist > 5.75) {
                    w.set(x, y, z, 'smooth_basalt');
                } else if (dist <= 5.75 && dist > 4.75) {
                    w.set(x, y, z, 'calcite');
                } else if (dist <= 4.75 && dist > 3.65) {
                    w.set(x, y, z, hash % 4 === 0 ? 'budding_amethyst' : 'amethyst_block');
                }
            }
        }
    }

    // 3. 在晶洞内壁紫水晶母岩上按内法线方向生长 4 阶紫水晶晶簇
    const crystalStages = ['amethyst_cluster', 'large_amethyst_bud', 'medium_amethyst_bud', 'small_amethyst_bud'];
    for (let y = 3; y <= 13; y++) {
        for (let z = 2; z <= 14; z++) {
            for (let x = 2; x <= 14; x++) {
                if (w.get(x, y, z)) continue;
                const dx = x - cx;
                const dy = (y - cy) * 1.06;
                const dz = z - cz;
                const dist = Math.hypot(dx, dy, dz);
                if (dist < 2.2 || dist > 3.95) continue;

                // 仅在紧贴紫水晶/母岩处生长晶簇（100% 符合原版附着规则）
                const f = inwardFacing(dx, dy, dz);
                const sx = x + (f === 'west' ? 1 : f === 'east' ? -1 : 0);
                const sy = y + (f === 'down' ? 1 : f === 'up' ? -1 : 0);
                const sz = z + (f === 'north' ? 1 : f === 'south' ? -1 : 0);
                const host = w.get(sx, sy, sz);
                if (!host || (host.id !== 'budding_amethyst' && host.id !== 'amethyst_block')) continue;

                const h = (x * 41 + y * 19 + z * 67) % 19;
                if (host.id === 'budding_amethyst' || h < 5) {
                    const stage = crystalStages[h % crystalStages.length];
                    w.set(x, y, z, stage, { facing: f });
                }
            }
        }
    }

    // 晶壳上的绿苔向两侧蔓延，中央保留通往水面的视线。
    for (let x = 0; x < 18; x++) {
        for (let z = 0; z < 18; z++) {
            let y = 15;
            while (y > 2 && !w.get(x, y, z)) y--;
            const top = w.get(x, y, z)?.id;
            if (!['smooth_basalt', 'moss_block', 'tuff', 'cobbled_deepslate'].includes(top)) continue;
            const seed = scatter(z, x);
            const waterside = Math.hypot(x - 13, z - 13) < 6.4;
            if (!waterside && seed < 0.2) continue;
            w.set(x, y, z, 'moss_block', { tint: [0.58, 1.36, 1.4] });
            if (waterside && seed > 0.31) {
                w.set(x, y + 1, z, 'big_dripleaf', { flip: seed < 0.65 });
            } else if (seed > 0.68) {
                w.set(x, y + 1, z, 'azalea_leaves', { tint: [0.88, 1.56, 1.34] });
            } else if (seed > 0.38) {
                w.set(x, y + 1, z, 'fern', { tint: [0.48, 1.62, 1.58], scale: 0.8 + seed * 0.45 });
            }
        }
    }
    for (const [x, z, length] of [[5, 14, 4], [6, 14, 3], [7, 13, 5], [8, 12, 2], [9, 11, 3], [10, 11, 2], [11, 10, 3], [12, 9, 3], [13, 8, 5], [13, 7, 5], [14, 6, 4]]) {
        for (let y = 14; y >= 7; y--) {
            if (!w.get(x, y, z) || w.get(x, y - 1, z)) continue;
            hangVine(w, x, y, z, length);
            break;
        }
    }
    for (const [x, z] of [[5, 15], [6, 15], [7, 16], [15, 7], [16, 7], [16, 8], [10, 16]]) {
        let y = 2;
        while (w.isSolid(x, y + 1, z)) y++;
        w.set(x, y, z, 'budding_amethyst');
        w.set(x, y + 1, z, 'amethyst_cluster');
    }
    // 合乎 MC 流体物理的繁茂洞穴岩隙涌泉：从东北侧带岩壁围合的苔藓石缝流出，紧贴岩壁直泻入潭（杜绝晶台上凭空竖立悬空水柱！）
    w.fill(13, 4, 6, 15, 6, 6, 'cobbled_deepslate');
    w.set(13, 5, 7, 'mossy_cobblestone');
    w.set(15, 5, 7, 'mossy_cobblestone');
    w.set(13, 4, 7, 'mossy_cobblestone');
    w.set(15, 4, 7, 'mossy_cobblestone');
    w.set(14, 4, 7, 'mossy_cobblestone');
    w.set(14, 5, 7, 'water'); // 有三面岩壁围合的泉眼源格（level 0）
    w.set(13, 3, 8, 'mossy_cobblestone');
    w.set(15, 3, 8, 'mossy_cobblestone');
    w.set(14, 3, 7, 'mossy_cobblestone');
    w.set(14, 5, 8, 'water', { level: 1, falling: true }); // 崖唇顺势折落，与下方瀑布及水潭严丝合缝
    w.fill(14, 3, 8, 14, 4, 8, 'water', { falling: true }); // 贴壁垂落水帘直汇下方池面
    w.set(14, 2, 8, 'water');
    w.set(14, 1, 8, 'clay');
    w.set(14, 2, 9, 'water');
    w.set(14, 1, 9, 'water');
    // 晶洞出口低阶干爽自然过渡，不堆悬空水块
    w.set(10, 2, 11, 'mossy_cobblestone');
    w.set(10, 2, 12, 'water');
    w.set(12, 3, 14, 'lily_pad');
    w.set(15, 3, 13, 'lily_pad');

    return w;
}

export async function buildGeodeScene(atlases, buildOpts = {}) {
    const compiled = getCachedCompiledWorld('geode', buildGeodeWorld, { underground: true });
    const voxelScale = 0.24;
    const root = new THREE.Group();
    root.name = 'scene_geode';

    const meshGroup = buildVoxelGroup(THREE, compiled, atlases, {
        voxelScale,
        enablePom: buildOpts.enablePom !== false,
        emissiveIntensity: 0.62,
        cutoutEmissive: 1.15,
    });
    root.add(meshGroup);

    const toWorld = (bx, by, bz) => [(bx - 9) * voxelScale, by * voxelScale, (bz - 9) * voxelScale];
    const lights = [];
    const addLight = (bx, by, bz, color, intensity, distance, flicker = 0.10) => {
        const pt = new THREE.PointLight(color, intensity, distance, 1.65);
        pt.position.set(...toWorld(bx, by, bz));
        root.add(pt);
        lights.push({ light: pt, baseIntensity: intensity, flicker, audioGain: 0.40 });
    };
    // 克制的冷月晶辉 + 暖金发光浆果对比光，凸显深紫晶岩切面与纯白方解石壳层，彻底摆脱「传送门」满屏紫光感
    addLight(8.2, 8.2, 8.2, 0xa892e6, 0.86, 4.8, 0.10);   // 晶腔柔和冷紫微辉
    addLight(10.2, 10.6, 10.8, 0xffca6b, 1.15, 4.4, 0.10); // 洞口发光浆果暖金主对比光
    addLight(13.0, 3.8, 13.0, 0x5eead4, 1.05, 3.6, 0.06); // 繁茂岩潭清澈冷青水辉
    addLight(14.5, 6.2, 9.2, 0x94dff5, 0.85, 3.2, 0.04);  // 东北岩隙涌泉微光
    addLight(7.5, 7.6, 14.3, 0xffbd64, 0.92, 3.0, 0.04);  // 前缘暖藤补光

    // 两只发光悦灵以自主三维避障 AI 在晶腔与清泉上空灵动滑翔（严格避开晶壁、垂藤与瀑布口）
    const actors = [];
    const allay1 = await createAllayActor({
        world: compiled.world,
        voxelScale,
        bx: 8.0,
        by: 8.6,
        bz: 8.6,
        bounds: { minX: 6.2, maxX: 11.4, minY: 6.6, maxY: 10.6, minZ: 6.2, maxZ: 11.2 },
        pois: [
            [7.6, 8.8, 8.2],
            [8.8, 9.2, 8.0],
            [8.2, 7.6, 9.4],
            [9.6, 8.5, 9.2],
        ],
        clearance: 0.62,
        cruiseSpeed: 0.96,
    });
    allay1.mesh.scale.setScalar(voxelScale * 1.48);
    root.add(allay1.mesh);
    actors.push(allay1);

    const allay2 = await createAllayActor({
        world: compiled.world,
        voxelScale,
        bx: 13.4,
        by: 6.4,
        bz: 13.0,
        bounds: { minX: 11.5, maxX: 15.6, minY: 5.0, maxY: 8.6, minZ: 11.4, maxZ: 15.6 },
        pois: [
            [13.4, 6.2, 13.2],
            [14.6, 5.8, 12.6],
            [12.4, 5.6, 14.4],
            [14.2, 7.4, 14.2],
        ],
        clearance: 0.62,
        cruiseSpeed: 0.88,
    });
    allay2.mesh.scale.setScalar(voxelScale * 1.38);
    root.add(allay2.mesh);
    actors.push(allay2);

    return {
        group: root,
        lights,
        actors,
        meta: VOXELIUM_SCENE_META.geode,
        cameras: [
            { pos: [9.4, 6.1, 10.9], look: [-0.92, 1.44, 0.84] }, // 0: 三层晶洞外壳全剖面
            { pos: [8.9, 5.6, 10.2], look: [-0.88, 1.44, 0.80] }, // 1: 晶洞入口与水潭中景
            { pos: [8.5, 5.2, 9.8], look: [-0.84, 1.42, 0.78] },  // 2: 副歌拉近紫水晶晶洞（完整保留清泉、底座与留白）
        ],
    };
}
