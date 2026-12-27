// 末地石主岛、五座黑曜石柱和中央返回祭坛。天空由引擎按相机方向绘制。
import { THREE } from '../../hakoniwa/threeRef.js';
import { VoxelWorld, getCachedCompiledWorld, buildVoxelGroup } from '../voxelMesher.js';
import { VOXELIUM_SCENE_META } from '../sceneResolver.js';
import { createEndCrystalActor, createEndermanActor } from '../mobActors.js';
import { createEndPortalMesh } from '../portalShaders.js';

// 柱体、铁笼和动态水晶共用坐标，前方保留返回祭坛的视线。
const pillars = [
    [4, 10, 2, 16, true],
    [10, 4, 1, 13, false],
    [18, 6, 1, 12, true],
    [20, 14, 1, 9, false],
    [6, 18, 1, 10, false],
];

export function buildEndIslandWorld() {
    const w = new VoxelWorld(24, 22, 24);

    // 1. 纯粹原版 `end_stone` 末地主岛悬浮高原（中心 Y=4 平原，外沿呈自然倒锥陡崖悬于深空！）
    for (let z = 0; z < 24; z++) {
        for (let x = 0; x < 24; x++) {
            const dist = Math.hypot(x - 11.5, z - 11.5);
            const wave = Math.sin(x * 0.42 + z * 0.36) * 0.55 + Math.cos(z * 0.50 - x * 0.28) * 0.35;
            const rEff = dist + wave;
            if (rEff > 11.4) continue;
            // 靠外缘形成断崖和岩舌，保留内圈平地供末影人行走。
            const ridge = Math.sin(x * 0.86 - z * 0.52) + Math.cos(z * 0.83);
            const topY = rEff < 8.9 ? 4 : rEff < 10.2 + ridge * 0.6 ? 3 : 2;
            const botY = Math.min(2, Math.max(0, Math.floor((dist - 3.6 + ridge * 0.58) / 2.4)));
            for (let y = botY; y <= topY; y++) {
                w.set(x, y, z, 'end_stone');
            }
        }
    }

    // 2. 正中央 1:1 原版 7×7 八角基岩返回祭坛（中心 X=12, Z=12，基岩池壁 + 3×3 星渊面 + 4 格基岩柱 + 4 壁火把 + 龙蛋！）
    const cx = 12;
    const cz = 12;
    for (let dz = -3; dz <= 3; dz++) {
        for (let dx = -3; dx <= 3; dx++) {
            const adx = Math.abs(dx);
            const adz = Math.abs(dz);
            if (adx === 3 && adz === 3) continue;
            if (adx + adz > 4 && (adx === 3 || adz === 3)) continue; // 精确原版八角外廓
            const isRim = adx === 3 || adz === 3 || (adx === 2 && adz === 2);
            w.set(cx + dx, 4, cz + dz, 'bedrock');
            if (isRim) w.set(cx + dx, 5, cz + dz, 'bedrock');
        }
    }
    // 4 格中央基岩柱 (Y=5..8) + 第 3 格四面原版壁挂火把 + 顶置 3D 末影龙蛋 (Y=9)！
    w.fill(cx, 5, cz, cx, 8, cz, 'bedrock');
    w.set(cx + 1, 7, cz, 'wall_torch', { facing: 'east' });
    w.set(cx - 1, 7, cz, 'wall_torch', { facing: 'west' });
    w.set(cx, 7, cz + 1, 'wall_torch', { facing: 'south' });
    w.set(cx, 7, cz - 1, 'wall_torch', { facing: 'north' });
    w.set(cx, 9, cz, 'dragon_egg');

    // 3. 5 座环绕祭坛的原版圆角黑曜石巨柱（严格避开龙蛋背后默认视线轴，2 座带 3×3×3 铁栏杆防护笼！）
    const buildObsidianPillar = (px, pz, radius, topY, caged = false) => {
        for (let y = 3; y <= topY; y++) {
            for (let dz = -radius; dz <= radius; dz++) {
                for (let dx = -radius; dx <= radius; dx++) {
                    if (radius >= 1 && Math.abs(dx) === radius && Math.abs(dz) === radius) continue;
                    const blk = (y === topY && dx === 0 && dz === 0) ? 'bedrock' : 'obsidian';
                    w.set(px + dx, y, pz + dz, blk);
                }
            }
        }
        // 原版黑曜石柱顶基岩上常伴末影水晶守护火焰
        w.set(px, topY + 1, pz, 'fire');
        if (caged) {
            for (let dy = 1; dy <= 3; dy++) {
                for (let dz = -1; dz <= 1; dz++) {
                    for (let dx = -1; dx <= 1; dx++) {
                        if (dx === 0 && dz === 0 && dy < 3) continue;
                        if (dy === 3 || Math.abs(dx) === 1 || Math.abs(dz) === 1) {
                            w.set(px + dx, topY + dy, pz + dz, 'iron_bars');
                        }
                    }
                }
            }
        }
    };

    for (const [px, pz, rad, topY, caged] of pillars) {
        buildObsidianPillar(px, pz, rad, topY, caged);
    }

    return w;
}

export async function buildEndIslandScene(atlases, buildOpts = {}) {
    const compiled = getCachedCompiledWorld('end_island', buildEndIslandWorld, { underground: false });
    const voxelScale = 4.32 / 24; // 0.18
    const cx = compiled.world.sizeX * 0.5;
    const cz = compiled.world.sizeZ * 0.5;
    const root = new THREE.Group();
    root.position.y = 0.18;
    root.name = 'scene_end_island';

    const meshGroup = buildVoxelGroup(THREE, compiled, atlases, {
        voxelScale,
        enablePom: buildOpts.enablePom !== false,
        emissiveIntensity: 1.58,
        cutoutEmissive: 1.95,
    });
    root.add(meshGroup);

    const toWorld = (bx, by, bz) => [(bx - cx) * voxelScale, by * voxelScale, (bz - cz) * voxelScale];

    // 祭坛内部 5×5 星渊返回传送面（切角遮蔽在八角基岩环内！）
    const exitPortal = createEndPortalMesh(4.6 * voxelScale, 4.6 * voxelScale, toWorld(12.5, 5.26, 12.5));
    root.add(exitPortal.mesh);

    const lights = [];
    const addLight = (bx, by, bz, color, intensity, distance, flicker = 0.05) => {
        const pt = new THREE.PointLight(color, intensity, distance, 1.75);
        pt.position.set(...toWorld(bx, by, bz));
        root.add(pt);
        lights.push({ light: pt, baseIntensity: intensity, flicker, audioGain: 0.22 });
    };
    addLight(12.5, 10.2, 12.5, 0xffc674, 1.75, 5.4, 0.05); // 祭坛四火把暖光照亮龙蛋与基岩柱
    addLight(12.5, 6.4, 12.5, 0x3be0d6, 0.90, 3.0, 0.04);  // 返回传送门克制星渊青光
    const actors = [];
    const crystalCoords = pillars.map(([x, z, , top, cage], i) => {
        if (cage || i === 1) addLight(x + 0.5, top + 2, z + 0.5, 0xd870ff, 0.78, 3.6, 0.05);
        return [x + 0.5, top + 1, z + 0.5, 11 + i * 17];
    });
    for (const [bx, by, bz, seed] of crystalCoords) {
        const cr = await createEndCrystalActor({ world: compiled.world, bx, by, bz, voxelScale, seed, showBase: true });
        cr.mesh.scale.setScalar(voxelScale * 1.05);
        root.add(cr.mesh);
        actors.push(cr);
    }

    const endermanPeers = [];
    const islandAllowed = (bx, bz) => {
        if (Math.hypot(bx - 12.5, bz - 12.5) < 4.4) return false;
        for (const [px, , pz] of crystalCoords) {
            if (Math.hypot(bx - px, bz - pz) < 2.5) return false;
        }
        return Math.hypot(bx - 11.5, bz - 11.5) < 8.8;
    };
    for (const [bx, bz, seed] of [[15.8, 16.6, 101], [11.6, 18.2, 203]]) {
        const em = await createEndermanActor({
            world: compiled.world,
            voxelScale,
            bx,
            by: 5.0,
            bz,
            bounds: { minX: 3.5, maxX: 20.5, minZ: 3.5, maxZ: 20.5 },
            allowedPred: islandAllowed,
            allowStep: 0,
            walkSpeed: 0.96,
            peers: endermanPeers,
            seed,
        });
        em.mesh.scale.setScalar(voxelScale * 1.08);
        root.add(em.mesh);
        actors.push(em);
    }

    return {
        group: root,
        lights,
        actors,
        meta: VOXELIUM_SCENE_META.end_island,
        update(t) {
            exitPortal.update(t);
        },
        cameras: [
            { pos: [8.1, 7.8, 11.6], look: [-0.90, 1.56, 0.80] },
            { pos: [7.7, 7.3, 10.8], look: [-0.86, 1.62, 0.76] },
            { pos: [7.0, 6.6, 9.0], look: [-0.78, 1.68, 0.70] },
        ],
    };
}
