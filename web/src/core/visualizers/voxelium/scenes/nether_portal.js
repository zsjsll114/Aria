// 在草坡上放置废墟传送门蓝图，修复门框并保留熔岩池、金块和宝箱。
import { scatter } from './landscape.js';
import { THREE } from '../../hakoniwa/threeRef.js';
import { VoxelWorld, getCachedCompiledWorld, buildVoxelGroup } from '../voxelMesher.js';
import { NBT_BLUEPRINTS } from '../nbtBlueprints.js';
import { VOXELIUM_SCENE_META } from '../sceneResolver.js';
import { createNetherPortalMesh } from '../portalShaders.js';

export function buildNetherPortalWorld() {
    const w = new VoxelWorld(20, 18, 20);

    // 1. 自然主世界平原地形 + 原版 RuinedPortalPiece 径向下界岩/岩浆块地表替换
    for (let z = 0; z < 20; z++) {
        for (let x = 0; x < 20; x++) {
            const grain = scatter(x, z);
            const wave = Math.sin(x * 0.44 + z * 0.36) + Math.cos(z * 0.52 - x * 0.30);
            const dPortal = Math.hypot((x - 10.2) * 0.96, (z - 9.8) * 0.96) + wave * 0.95;
            const corrupted = dPortal < 5.6;

            w.set(x, 0, z, 'deepslate');
            w.set(x, 1, z, wave > 0.78 ? 'tuff' : grain > 0.85 ? 'iron_ore' : 'stone');
            const fissure = Math.abs(x - 8 - Math.sin(z * 0.66) * 1.7) + Math.max(0, z - 16) * 0.18;
            const seam = fissure - 0.64 * wave;
            w.set(x, 2, z, seam < 0.86 ? 'magma' : seam < 1.75 ? 'netherrack' : wave < -0.48 ? 'andesite' : 'stone');
            w.set(x, 3, z, corrupted || seam < 2.55 ? 'netherrack' : wave < -0.68 ? 'stone' : 'dirt');
            if (corrupted) {
                w.set(x, 4, z, grain > 0.78 ? 'magma' : 'netherrack');
            } else {
                w.set(x, 4, z, 'grass_block', { tint: [1.18 + wave * 0.08, 1.12, 0.70] });
            }
        }
    }

    // 2. 1:1 贴印官方 Mojang `ruined_portal/portal_2.nbt`（9×12×9，rotY=1 使传送门正面朝南 +Z 面向镜头！）
    //    oy=3 使 NBT 内部 y=1 的下界岩与熔岩池精准嵌入地表 Y=4，毫无浮空台阶感！
    w.stampNBT(NBT_BLUEPRINTS.ruined_portal_2, 6, 3, 5, 1, {
        supportBlock: 'netherrack',
        extendFoundation: true,
    });

    // 3. 在官方 `ruined_portal_2` 精确黑曜石门框位置（X=9..12, Y=6..11, Z=10）补齐破损下沿并点缀哭泣黑曜石，使其成为已激活的完整黑曜石门洞！
    for (let x = 9; x <= 12; x++) {
        w.set(x, 6, 10, x === 9 ? 'crying_obsidian' : 'obsidian');
        w.set(x, 11, 10, x === 12 ? 'crying_obsidian' : 'obsidian');
    }
    for (let y = 7; y <= 10; y++) {
        w.set(9, y, 10, 'obsidian');
        w.set(12, y, 10, y === 8 ? 'crying_obsidian' : 'obsidian');
        w.set(10, y, 10, null);
        w.set(11, y, 10, null);
    }
    // 在门框下留出岩浆流通的石拱。
    for (const x of [9, 12]) {
        w.set(x, 4, 10, 'obsidian');
        w.set(x, 5, 10, 'chiseled_stone_bricks');
    }
    // 保留废墟里的宝箱，把火线从熔岩池引到前景的岩浆裂隙。
    for (let z = 13; z < 20; z++) {
        const x = Math.round(8 + Math.sin(z * 0.66) * 1.7);
        for (let dx = -1; dx <= 1; dx++) {
            if (w.get(x + dx, 5, z)) continue;
            w.set(x + dx, 4, z, dx || z === 19 ? 'netherrack' : 'magma');
        }
    }
    for (const [x, z] of [[7, 14], [13, 12], [6, 9], [5, 17]]) {
        if (!w.get(x, 5, z)) {
            w.set(x, 4, z, 'netherrack');
            w.set(x, 5, z, 'fire');
        }
    }

    // 门后林坡比前景高两级，林缘被下界岩侵蚀，沿门洞正面保留视线。
    for (let x = 0; x < 20; x++) {
        for (let z = 0; z < 13; z++) {
            const d = Math.min(x + 0.18 * z, z + 0.16 * x) + scatter(x, z);
            if (d > 5 || w.get(x, 5, z) || w.get(x, 4, z)?.id !== 'grass_block') continue;
            const y = d < 3.5 ? 6 : 5;
            w.fill(x, 4, z, x, y - 1, z, 'dirt');
            w.set(x, y, z, 'grass_block');
        }
    }
    for (const [x, z, kind, height] of [[2, 3, 'oak', 7], [8, 2, 'birch', 6], [16, 3, 'oak', 7], [2, 11, 'birch', 5], [4, 7, 'oak', 5], [17, 8, 'birch', 6]]) {
        const y = w.get(x, 6, z) ? 7 : w.get(x, 5, z) ? 6 : 5;
        w.placeTree(kind, x, y, z, { height, tint: [1.12, 1.1, 0.72] });
    }
    for (let z = 0; z < 20; z++) {
        for (let x = 0; x < 20; x++) {
            let y = 5;
            while (y < 7 && w.get(x, y, z)) y++;
            if (w.get(x, y - 1, z)?.id !== 'grass_block' || w.get(x, y, z)) continue;
            const s = scatter(x + 23, z + 7);
            const tuft = { dx: (scatter(z, x) - 0.5) * 0.20, dz: (scatter(x, z) - 0.5) * 0.20 };
            if (s > 0.82) {
                w.set(x, y, z, s > 0.91 ? 'poppy' : 'dandelion', tuft);
            } else if (s > 0.66 && !w.get(x, y + 1, z)) {
                w.set(x, y, z, 'tall_grass', { half: 'lower', ...tuft, tint: [1.22, 1.12, 0.68] });
                w.set(x, y + 1, z, 'tall_grass', { half: 'upper', ...tuft, tint: [1.22, 1.12, 0.68] });
            } else if (s > 0.36) {
                w.set(x, y, z, 'short_grass', { ...tuft, tint: [1.22, 1.12, 0.68] });
            }
        }
    }

    return w;
}

export async function buildNetherPortalScene(atlases, buildOpts = {}) {
    const compiled = getCachedCompiledWorld('nether_portal', buildNetherPortalWorld, { underground: false });
    const voxelScale = 4.32 / 20; // 0.216
    const cx = compiled.world.sizeX * 0.5;
    const cz = compiled.world.sizeZ * 0.5;
    const root = new THREE.Group();
    root.name = 'scene_nether_portal';

    const meshGroup = buildVoxelGroup(THREE, compiled, atlases, {
        voxelScale,
        enablePom: buildOpts.enablePom !== false,
        emissiveIntensity: 1.54,
        cutoutEmissive: 1.92,
    });
    root.add(meshGroup);

    const toWorld = (bx, by, bz) => [(bx - cx) * voxelScale, by * voxelScale, (bz - cz) * voxelScale];

    // 精准嵌入官方 `ruined_portal_2` 2×4 黑曜石门洞内 (X=10..12, Y=7..11, Z=10.5) 的深紫漩涡传送门
    const portal = createNetherPortalMesh(2 * voxelScale, 4 * voxelScale, toWorld(11.0, 9.0, 10.5), 0);
    root.add(portal.group);

    const lights = [];
    const addLight = (bx, by, bz, color, intensity, distance, flicker = 0.06) => {
        const pt = new THREE.PointLight(color, intensity, distance, 1.75);
        pt.position.set(...toWorld(bx, by, bz));
        root.add(pt);
        lights.push({ light: pt, baseIntensity: intensity, flicker, audioGain: 0.24 });
    };
    addLight(11.0, 9.0, 11.4, 0xa848ff, 1.55, 5.2, 0.06); // 传送门深紫辉光（前侧）
    addLight(11.0, 9.0, 9.4, 0x9840f5, 1.25, 4.6, 0.06);  // 传送门背侧紫光
    addLight(10.5, 5.5, 12.8, 0xff7830, 1.65, 4.6, 0.08); // 官方熔岩池暖橙辉光
    addLight(11.5, 13.0, 13.6, 0xffd288, 0.48, 4.2, 0.03); // 轻柔轮廓补光勾勒金块金属质感（绝不炸成白灯泡！）
    addLight(4.5, 7.2, 13.0, 0xffcca0, 1.24, 4.8, 0.04);
    addLight(14.5, 8.2, 15.2, 0xff9566, 1.54, 4.4, 0.04);  // 左侧草地柔和补光防黑剪影

    return {
        group: root,
        lights,
        actors: [],
        meta: VOXELIUM_SCENE_META.nether_portal,
        update(t) {
            portal.update(t);
        },
        cameras: [
            { pos: [6.3, 6.9, 12.8], look: [-1.05, 1.48, 0.55] },
            { pos: [5.5, 6.3, 12.3], look: [-1.04, 1.54, 0.48] },
            { pos: [4.0, 5.3, 10.8], look: [-1.0, 1.62, 0.40] },
        ],
    };
}
