// 诡异菌林与灵魂沙谷交界，化石蓝图的转角补齐共面连接。
import { scatter } from './landscape.js';
import { THREE } from '../../hakoniwa/threeRef.js';
import { VoxelWorld, getCachedCompiledWorld, buildVoxelGroup } from '../voxelMesher.js';
import { NBT_BLUEPRINTS } from '../nbtBlueprints.js';
import { VOXELIUM_SCENE_META } from '../sceneResolver.js';
import { createEndermanActor } from '../mobActors.js';
import { createSoulWispGroup } from '../portalShaders.js';

export function buildGhostForestWorld() {
    const w = new VoxelWorld(22, 20, 22);

    // 1. 真实下界灵魂沙谷 × 诡异森林自然生态交界（水平有机地层，零生硬条码纹！）
    for (let z = 0; z < 22; z++) {
        for (let x = 0; x < 22; x++) {
            const grain = scatter(x, z);
            const wave = Math.sin(x * 0.38 + z * 0.32) + Math.cos(z * 0.46 - x * 0.26);
            // 西北/后侧为诡异森林台地，前中东南为开阔灵魂沙谷
            const forestScore = (22 - x) * 0.48 + (22 - z) * 0.62 + wave * 1.4;
            const isWarpedForest = forestScore > 12.6;
            const highShelf = isWarpedForest && forestScore > 16.5;
            const topY = isWarpedForest ? (highShelf ? 5 : 4) : (wave < -0.65 ? 3 : 4);

            w.set(x, 0, z, 'blackstone');
            w.set(x, 1, z, wave > 0.35 ? 'basalt' : 'netherrack');
            for (let y = 2; y < topY; y++) {
                w.set(x, y, z, isWarpedForest ? 'netherrack' : 'soul_soil');
            }
            if (isWarpedForest) {
                w.set(x, topY, z, grain > 0.88 ? 'netherrack' : 'warped_nylium');
            } else {
                w.set(x, topY, z, grain > 0.46 ? 'soul_soil' : 'soul_sand');
            }
        }
    }

    // 菌盖的缺口和下垂长度由每根边柱共用的随机数决定，避免下层孤立。
    const placeHugeWarpedFungus = (tx, tz, height, radius = 2) => {
        const baseY = w.get(tx, 5, tz) ? 6 : 5;
        for (let i = 0; i < height; i++) {
            w.set(tx, baseY + i, tz, 'warped_stem', { axis: 'y' });
        }
        const top = baseY + height;
        for (let dy = -3; dy <= 1; dy++) {
            const r = dy === 1 ? Math.max(1, radius - 1) : radius;
            for (let dz = -r; dz <= r; dz++) {
                for (let dx = -r; dx <= r; dx++) {
                    const adx = Math.abs(dx);
                    const adz = Math.abs(dz);
                    const isEdge = adx === r || adz === r;
                    if (dy <= -1 && !isEdge) continue;
                    const edge = scatter(tx * 8 + dx, tz * 5 + dz);
                    if (dy === -3 && edge < 0.79) continue;
                    if (dy === -2 && edge < 0.46) continue;
                    if (dy === -1 && edge < 0.21) continue;
                    if (adx === r && adz === r && (edge < 0.62 || dy > 0)) continue;
                    const cx = tx + dx;
                    const cy = top + dy;
                    const cz = tz + dz;
                    if (!w.inBounds(cx, cy, cz) || w.get(cx, cy, cz)) continue;
                    const isShroom = dy === -1 && edge > 0.82 && (dx === r || dz === r);
                    w.set(cx, cy, cz, isShroom ? 'shroomlight' : 'warped_wart_block');
                }
            }
        }
        if (w.inBounds(tx, top + 2, tz)) w.set(tx, top + 2, tz, 'warped_wart_block');
        if (w.inBounds(tx + 1, top - 1, tz)) w.set(tx + 1, top - 1, tz, 'shroomlight');
        if (w.inBounds(tx, top - 1, tz + 1)) w.set(tx, top - 1, tz + 1, 'shroomlight');
    };

    placeHugeWarpedFungus(4, 4, 10, 3);
    placeHugeWarpedFungus(10, 2, 6, 2);
    placeHugeWarpedFungus(15, 4, 8, 3);
    placeHugeWarpedFungus(3, 10, 7, 2);
    placeHugeWarpedFungus(6, 14, 5, 2);
    placeHugeWarpedFungus(9, 6, 4, 1);

    // 3. 1:1 贴印两座官方 Mojang `nether_fossils` 骨块化石（原版灵魂沙谷最标志性的自然遗迹！）
    //    `nether_fossil_14`（7×7×6 高拱肋骨）坐落中景灵魂沙谷，`nether_fossil_6`（7×5×5）斜卧东南沙坡！
    w.stampNBT(NBT_BLUEPRINTS.nether_fossil_14, 9, 4, 9, 0, {
        supportBlock: 'soul_soil',
        extendFoundation: false,
    });
    w.stampNBT(NBT_BLUEPRINTS.nether_fossil_6, 13, 4, 15, 1, {
        supportBlock: 'soul_sand',
        extendFoundation: false,
    });

    // 原化石的弯折处只对角相接。补足肋骨转角，在玻璃侧面看也有连续的骨架。
    for (const [x, y, z] of [[9, 10, 9], [9, 9, 12], [15, 8, 12], [15, 8, 15]]) {
        w.set(x, y, z, 'bone_block', { axis: 'y' });
    }

    // 4. 原版灵魂沙谷自然玄武岩尖柱（BasaltPillarFeature — 退至右后与左下边缘，零人造灯柱！）
    const placeNaturalBasaltPillar = (px, pz, h) => {
        const gy = w.get(px, 4, pz) ? 5 : 4;
        for (let y = gy; y < gy + h; y++) {
            w.set(px, y, pz, 'basalt', { axis: 'y' });
        }
        // 自然基座散落玄武岩裙脚
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            if (scatter(px + dx * 3, pz + dz * 5) > 0.45 && w.inBounds(px + dx, gy, pz + dz) && !w.get(px + dx, gy, pz + dz)) {
                w.set(px + dx, gy, pz + dz, 'basalt', { axis: 'y' });
            }
        }
    };
    for (const [x, z, height] of [[19, 6, 8], [20, 6, 6], [19, 7, 4], [18, 8, 3],
        [5, 19, 5], [4, 19, 3], [5, 18, 4], [7, 17, 2], [20, 11, 2]]) {
        placeNaturalBasaltPillar(x, z, height);
    }

    // 5. 原版灵魂沙谷自然燃于灵魂土上的青蓝灵魂火（零人造篝火！）
    for (const [fx, fz] of [[11, 13], [8, 15], [14, 12], [11, 17], [17, 15], [9, 11], [18, 13], [10, 19], [19, 18]]) {
        const topY = w.get(fx, 4, fz) ? 5 : 4;
        const g = w.get(fx, topY - 1, fz);
        if (g && (g.id === 'soul_soil' || g.id === 'soul_sand') && !w.get(fx, topY, fz)) {
            w.set(fx, topY - 1, fz, 'soul_soil');
            w.set(fx, topY, fz, 'soul_fire');
        }
    }

    // 6. 原版诡异林植被：向上攀援缠怨藤 + 诡异菌 + 诡异菌索
    for (const [vx, vz, vh] of [[6, 7, 4], [10, 5, 3], [5, 11, 3], [16, 4, 4]]) {
        const gy = w.get(vx, 5, vz) ? 6 : 5;
        if (w.get(vx, gy - 1, vz)?.id !== 'warped_nylium') continue;
        for (let i = 0; i < vh; i++) {
            if (w.get(vx, gy + i, vz)) break;
            w.set(vx, gy + i, vz, i === vh - 1 ? 'twisting_vines' : 'twisting_vines_plant');
        }
    }
    for (let z = 0; z < 22; z++) {
        for (let x = 0; x < 22; x++) {
            const topY = w.get(x, 5, z) ? 6 : (w.get(x, 4, z) ? 5 : 4);
            const g = w.get(x, topY - 1, z);
            if (!g || g.id !== 'warped_nylium' || w.get(x, topY, z)) continue;
            const s = scatter(x + 31, z + 17);
            const tuft = { dx: (scatter(z, x) - 0.5) * 0.22, dz: (scatter(x, z) - 0.5) * 0.22 };
            if (s > 0.80) {
                w.set(x, topY, z, 'warped_fungus', tuft);
            } else if (s > 0.44) {
                w.set(x, topY, z, 'warped_roots', tuft);
            }
        }
    }

    return w;
}

export async function buildGhostForestScene(atlases, buildOpts = {}) {
    const compiled = getCachedCompiledWorld('ghost_forest', buildGhostForestWorld, { underground: false });
    const voxelScale = 4.32 / 22; // 0.196
    const cx = compiled.world.sizeX * 0.5;
    const cz = compiled.world.sizeZ * 0.5;
    const root = new THREE.Group();
    root.name = 'scene_ghost_forest';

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
    addLight(11.5, 6.2, 13.5, 0x3ee4f8, 0.72, 5.2, 0.06); // 灵魂火青蓝幽光
    addLight(12.0, 8.6, 11.5, 0x9cecf8, 0.42, 4.4, 0.04); // 柔和象牙冷白补光（突出官方骨块化石纹理不染橘！）
    addLight(4.5, 13.2, 4.5, 0xffc668, 1.35, 4.0, 0.05);  // 后左巨型诡异菌暖金菌光体
    addLight(13.5, 12.2, 3.5, 0xffc668, 1.25, 3.6, 0.05); // 后右菌光体暖金光
    addLight(16.0, 8.0, 16.5, 0x75c5f7, 0.58, 4.6, 0.04); // 前右沙谷柔光照亮末影人与副化石

    // 13 道清晰上升的原版 sculk_soul_0..10 青蓝幽魂粒子（其中 4 道高旋于巨兽肋骨化石上方）
    const wisps = await createSoulWispGroup([
        toWorld(11.5, 5.4, 13.5),
        toWorld(8.5, 5.4, 15.2),
        toWorld(14.5, 5.4, 12.4),
        toWorld(11.4, 5.4, 17.2),
        toWorld(17.2, 5.4, 15.2),
        toWorld(10.6, 7.6, 11.2),
        toWorld(13.0, 8.2, 11.8),
        toWorld(9.4, 6.2, 13.0),
        toWorld(15.2, 6.4, 16.4),
        toWorld(12.2, 8.4, 12.2),
        toWorld(11.2, 7.8, 10.6),
        toWorld(16.0, 5.8, 13.6),
        toWorld(10.6, 6.6, 15.6),
    ], { rise: 1.75, speed: 0.20, scale: 0.38 });
    root.add(wisps.group);

    // 2 位栖息于诡异林与灵魂沙谷交界的原版紫眸末影人（均位于开阔明处视野！）
    const actors = [];
    const peers = [];
    for (const [bx, bz, seed] of [[16.2, 12.4, 77], [12.4, 18.2, 149]]) {
        const em = await createEndermanActor({
            world: compiled.world,
            voxelScale,
            bx,
            by: 5.0,
            bz,
            bounds: { minX: 4.5, maxX: 19.5, minZ: 7.5, maxZ: 19.5 },
            allowStep: 1,
            walkSpeed: 0.92,
            peers,
            seed,
        });
        em.mesh.scale.setScalar(voxelScale * 1.06);
        root.add(em.mesh);
        actors.push(em);
    }

    return {
        group: root,
        lights,
        actors,
        meta: VOXELIUM_SCENE_META.ghost_forest,
        update(t) {
            wisps.update(t);
        },
        cameras: [
            { pos: [7.8, 7.8, 11.9], look: [-0.92, 1.50, 0.84] },
            { pos: [6.6, 7.25, 11.4], look: [-0.88, 1.54, 0.80] },
            { pos: [5.0, 6.1, 10.3], look: [-0.80, 1.60, 0.72] },
        ],
    };
}
