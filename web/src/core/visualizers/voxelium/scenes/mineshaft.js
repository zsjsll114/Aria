/* ============================================================
 * voxelium/scenes/mineshaft.js — 「深渊矿井 · ABANDONED MINESHAFT」
 *
 * 严格遵循主世界地下 Y 层地质与废弃矿井构造：
 *   - 底层基岩 → 深板岩（钻石/红石/青金石/金矿脉）→ 过渡普通岩层（煤/铁/铜矿脉）
 *   - 双层剖面矿道：3×3 原版橡木栅栏柱 + 顶梁拱架 + 跨裂谷木桥 + 铁轨与往复矿车
 *   - 侧壁合规斜插火把、吊链灯笼、蛛网、垂挂滴水石锥、上层采矿平台（熔炉/木桶/梯子）
 * ============================================================ */
import { scatter } from './landscape.js';
import { THREE } from '../../hakoniwa/threeRef.js';
import { VoxelWorld, getCachedCompiledWorld, buildVoxelGroup } from '../voxelMesher.js';
import { VOXELIUM_SCENE_META } from '../sceneResolver.js';
import { createMinecartActor } from '../mobActors.js';

export function buildMineshaftWorld() {
    const w = new VoxelWorld(18, 18, 18);

    // 天井向观众一侧打开，两翼逐级降低以露出桥面和上层工作台。
    w.fill(0, 0, 0, 17, 0, 17, 'smooth_basalt');
    for (let y = 1; y <= 14; y++) {
        for (let z = 0; z < 18; z++) {
            for (let x = 0; x < 18; x++) {
                const ridge = 15 - Math.max(0, Math.max(x, z) - 8) * 1.08;
                if (y > ridge + 1.2 * Math.sin(0.7 * x + 0.9 * z)) continue;
                const westEdge = 3.5 + Math.sin(z * 0.75 + y * 0.3);
                const northEdge = 3.8 + Math.cos(x * 0.68 - y * 0.35);
                const isFloor = y <= 2;
                const isWestCliff = x <= westEdge;
                const isNorthCliff = z <= northEdge;
                const isEastButtress = x >= 15 && z <= 8 && y <= 9 - Math.max(0, z - 5);
                const isMidLedge = y <= 7 && x <= 7 && z <= 7;
                const isCavernArch = y >= 12 && x + z < 12 + Math.sin(y);
                if (!isFloor && !isWestCliff && !isNorthCliff && !isEastButtress && !isMidLedge && !isCavernArch) continue;

                const h = (x * 29 + y * 53 + z * 17) % 37;
                if (y <= 6) {
                    // 深板岩带：底面保持干净深板岩/凝灰岩肌理，矿脉仅嵌入立面岩壁！
                    let id = h % 5 === 0 ? 'tuff' : h % 8 === 0 ? 'cobbled_deepslate' : 'deepslate';
                    if (!isFloor && (x >= 3 || z >= 3)) {
                        if (y <= 4 && h === 11) id = 'deepslate_lapis_ore';
                        else if (y <= 6 && h === 17) id = 'deepslate_gold_ore';
                    }
                    w.set(x, y, z, id);
                } else {
                    // 浅层石带：安山岩、圆石、煤/铁/铜矿脉
                    let id = h % 5 === 0 ? 'andesite' : h % 8 === 0 ? 'cobblestone' : 'stone';
                    if (h === 2) id = 'coal_ore';
                    else if (h === 7) id = 'iron_ore';
                    else if (h === 13) id = 'copper_ore';
                    w.set(x, y, z, id);
                }
            }
        }
    }

    // 断层渗水，河床在桥下加深，到前景展开成宽浅滩。
    for (let z = 5; z <= 17; z++) {
        const left = z > 12 ? Math.round(10 + Math.sin(z)) : 11;
        const right = z > 14 ? 14 : 13;
        for (let x = left; x <= right; x++) {
            // 桥下保留深槽，前景贴岸的一层浅水露出砾石和凝灰岩。
            const shallows = z >= 14 && (x === left || (x === right && z !== 16));
            w.set(x, 1, z, shallows ? (z % 2 ? 'gravel' : 'tuff') : 'water');
            w.set(x, 2, z, 'water');
        }
    }
    for (let x = 11; x <= 13; x++) {
        w.fill(x, 3, 4, x, 8, 4, 'tuff');
    }
    w.fill(12, 3, 5, 12, 8, 5, 'water', { falling: true });
    w.set(12, 8, 4, 'water');
    w.set(12, 8, 3, 'mossy_cobblestone');

    // 在错落岩壁切面上嵌入清晰成簇的特色矿脉（全部立于岩壁，绝不散落平地！）
    w.set(3, 3, 13, 'deepslate_diamond_ore');
    w.set(3, 4, 13, 'deepslate_diamond_ore');
    w.set(4, 3, 14, 'deepslate_diamond_ore');
    w.set(9, 3, 4, 'deepslate_redstone_ore');
    w.set(10, 3, 4, 'deepslate_redstone_ore');
    w.set(10, 4, 3, 'deepslate_gold_ore');
    w.set(9, 4, 3, 'deepslate_gold_ore');
    w.fill(2, 10, 9, 4, 10, 9, 'andesite');
    w.set(4, 10, 10, 'iron_ore');
    w.set(4, 11, 9, 'copper_ore');
    w.set(8, 10, 4, 'coal_ore');

    // 3. 主下层矿道（Y=3 为木板路/地面，沿 X=4..16, Z=9..12 贯通东西并真实穿入西侧山洞！）
    // 先清理矿道净空（避免岩壁起伏侵占轨距与人行空间）
    for (let x = 4; x <= 16; x++) {
        for (let z = 9; z <= 12; z++) {
            for (let y = 3; y <= 6; y++) {
                w.set(x, y, z, null);
            }
        }
    }
    // 洞口岩石顶拱收口（X=4..5, Y=7, Z=8..13）令主矿道真正从岩洞穿出
    w.fill(3, 7, 8, 5, 8, 13, 'deepslate');
    w.set(5, 7, 13, 'cobbled_deepslate');
    w.set(4, 7, 14, 'tuff');

    // 跨过暗河裂隙的橡木板栈桥
    w.fill(10, 2, 9, 14, 2, 12, 'oak_planks');
    // 桥下立橡木原木桥墩落至岩床
    for (const bx of [10, 14]) {
        for (const bz of [9, 12]) {
            w.set(bx, 1, bz, 'oak_log', { axis: 'y' });
        }
    }

    // 3 组嵌入式废弃矿井 3×3 橡木支撑门架（两侧橡木栅栏柱 + 顶部厚实橡木板横梁 + 嵌入侧壁锚梁）
    for (const ax of [5, 10, 15]) {
        for (let y = 3; y <= 5; y++) {
            w.set(ax, y, 9, 'oak_fence');
            w.set(ax, y, 12, 'oak_fence');
        }
        w.fill(ax, 6, 9, ax, 6, 12, 'oak_planks');
    }
    // 东端拱架北侧与后右岩壁刚性锚接（告别悬空亭子感）
    w.set(15, 6, 8, 'oak_planks');
    w.set(16, 6, 9, 'oak_planks');
    w.set(15, 5, 8, 'oak_log', { axis: 'y' });
    // 纵梁沿后排门架布置，轨道上方露出天光。
    w.fill(4, 6, 9, 15, 6, 9, 'spruce_log', { axis: 'x' });
    for (const x of [6, 9, 11, 14]) {
        w.set(x, 6, 12, 'oak_slab', { half: 'top' });
    }
    // 铁轨主干线（沿 Z=10, X=4..16，底部全实心！）
    for (let x = 4; x <= 16; x++) {
        if (!w.isSolid(x, 2, 10)) w.set(x, 2, 10, 'oak_planks');
        w.set(x, 3, 10, 'rail', { facing: 'east' });
    }

    // 吊链灯笼（悬于中间门架横梁下方）+ 合规插墙火把
    w.set(10, 5, 11, 'lantern', { hanging: true });
    w.set(15, 5, 11, 'lantern', { hanging: true });
    w.set(4, 4, 11, 'wall_torch', { facing: 'east' });
    w.set(7, 4, 8, 'wall_torch', { facing: 'south' });
    w.set(14, 3, 13, 'torch');

    // 矿道拱架内角蛛网点缀（每块均至少紧贴顶梁与立柱双锚点，严禁悬空！）
    w.set(5, 5, 11, 'cobweb');
    w.set(15, 5, 10, 'cobweb');
    w.set(9, 5, 9, 'cobweb');

    // 4. 上层采矿作业平台（Y=8 为橡木板平台，X=4..9, Z=4..8，经梯子上下连通！）
    for (let x = 4; x <= 9; x++) {
        for (let z = 4; z <= 8; z++) {
            for (let y = 9; y <= 11; y++) {
                w.set(x, y, z, null);
            }
        }
    }
    w.fill(4, 8, 4, 9, 8, 8, 'oak_planks');
    w.fill(4, 7, 8, 9, 7, 8, 'oak_slab', { half: 'top' });
    // 上层巷道横梁与悬灯 + 短截试采铁轨
    w.fill(4, 11, 6, 9, 11, 6, 'oak_planks');
    w.set(9, 9, 6, 'oak_fence');
    w.set(9, 10, 6, 'oak_fence');
    w.set(8, 10, 6, 'lantern', { hanging: true });
    for (let x = 5; x <= 8; x++) {
        w.set(x, 9, 7, 'rail', { facing: 'east' });
    }
    // 上层护栏
    w.set(9, 9, 5, 'oak_fence');
    w.set(9, 9, 7, 'oak_fence');
    w.set(9, 9, 8, 'oak_fence');
    w.set(8, 9, 8, 'oak_fence');
    w.set(5, 9, 8, 'oak_fence');
    // 梯子紧贴岩柱从 Y=3 爬到 Y=8
    for (let y = 3; y <= 8; y++) {
        w.set(6, y, 7, 'cobblestone');
        w.set(6, y, 8, 'ladder', { facing: 'south' });
    }
    // 上层矿工工作区（燃烧熔炉 + 工作台 + 木桶 + 火把）
    w.set(4, 9, 4, 'furnace_lit', { facing: 'east' });
    w.set(4, 9, 5, 'crafting_table');
    w.set(4, 9, 6, 'barrel');
    w.set(5, 9, 4, 'barrel');
    w.set(9, 10, 8, 'torch');

    // 岩脊上的突出块与西壁相接。
    w.set(2, 11, 12, 'andesite');

    // 滴水石洞的苔痕集中在渗水岩缝，菌群顺着暗河两岸生长。
    for (let z = 0; z < 18; z++) {
        for (let x = 0; x < 18; x++) {
            let y = 14;
            while (y > 2 && !w.get(x, y, z)) y--;
            const bank = z >= 13 && (x <= 8 || x >= 15);
            const seep = Math.hypot(x - 12, z - 5) < 3.5;
            if (!bank && !seep) continue;
            if (!['stone', 'tuff', 'deepslate', 'andesite', 'cobblestone', 'cobbled_deepslate'].includes(w.get(x, y, z)?.id)) continue;
            const seed = scatter(x, z);
            if (seed < 0.34) continue;
            w.set(x, y, z, 'moss_block', { tint: [1.16, 0.63, 0.38] });
            if (seed > 0.63) {
                w.set(x, y + 1, z, seed > 0.86 ? 'red_mushroom' : 'brown_mushroom');
            }
        }
    }
    for (const [x, y, z] of [[5, 8, 14], [4, 8, 15], [11, 10, 5], [13, 9, 5], [14, 7, 7]]) {
        w.set(x, y, z, 'tuff');
        if (!w.get(x, y - 1, z)) w.set(x, y - 1, z, 'dripstone_tip');
    }
    w.set(6, 3, 14, 'barrel');
    w.set(6, 4, 14, 'lantern');
    w.set(7, 3, 14, 'barrel');
    w.set(8, 3, 13, 'cobbled_deepslate');
    w.set(16, 3, 11, 'barrel');
    w.fill(14, 7, 6, 16, 7, 6, 'tuff');
    w.fill(15, 6, 6, 16, 6, 6, 'deepslate');
    w.fill(14, 8, 6, 16, 8, 6, 'moss_block', { tint: [1.16, 0.63, 0.38] });
    w.fill(10, 10, 4, 11, 10, 4, 'stone');
    w.fill(13, 9, 4, 14, 9, 4, 'stone');
    w.fill(4, 8, 13, 4, 8, 14, 'tuff');
    w.set(5, 12, 5, 'dripstone_tip');
    w.set(5, 13, 5, 'stone');

    return w;
}

export async function buildMineshaftScene(atlases, buildOpts = {}) {
    const compiled = getCachedCompiledWorld('mineshaft', buildMineshaftWorld, { underground: true });
    const voxelScale = 0.24;
    const root = new THREE.Group();
    root.name = 'scene_mineshaft';

    const meshGroup = buildVoxelGroup(THREE, compiled, atlases, {
        voxelScale,
        enablePom: buildOpts.enablePom !== false,
        emissiveIntensity: 1.45,
        cutoutEmissive: 1.85,
    });
    root.add(meshGroup);

    const toWorld = (bx, by, bz) => [(bx - 9) * voxelScale, by * voxelScale, (bz - 9) * voxelScale];
    const lights = [];
    const addLight = (bx, by, bz, color, intensity, distance, flicker = 0.16) => {
        const pt = new THREE.PointLight(color, intensity, distance, 1.7);
        pt.position.set(...toWorld(bx, by, bz));
        root.add(pt);
        lights.push({ light: pt, baseIntensity: intensity, flicker, audioGain: 0.42 });
    };
    addLight(10.5, 5.2, 11.2, 0xffaa44, 2.7, 5.4, 0.18); // 主矿道悬灯
    addLight(4.8, 4.4, 11.2, 0xff9438, 2.0, 4.4, 0.20);  // 隧道壁火把
    addLight(7.6, 10.2, 6.4, 0xff9a3e, 2.3, 4.8, 0.14);  // 上层采矿廊悬灯与燃炉暖光
    addLight(4.2, 3.6, 13.4, 0x4ae8f5, 0.85, 2.6, 0.05); // 钻石矿脉冷蓝微辉

    addLight(12.5, 5.5, 6.2, 0x54d7ee, 1.05, 3.2, 0.04);

    // 沿主铁轨真实加减速与随机停靠装卸的铁质矿车（全段 X=5.2..14.8，零正弦钟摆感与零离轨悬浮）
    const actors = [];
    const cart = await createMinecartActor({
        axis: 'x',
        voxelScale,
        by: 3.04,
        fixedCoord: 10.5,
        minCoord: 5.2,
        maxCoord: 14.8,
        startCoord: 9.4,
        maxSpeed: 1.48,
        accel: 1.25,
    });
    cart.mesh.scale.setScalar(voxelScale * 1.04);
    root.add(cart.mesh);
    actors.push(cart);

    return {
        group: root,
        lights,
        actors,
        meta: VOXELIUM_SCENE_META.mineshaft,
        cameras: [
            { pos: [9.3, 6.1, 10.8], look: [-0.94, 1.38, 0.86] }, // 0: 矿井双层全剖面
            { pos: [8.8, 5.6, 10.1], look: [-0.90, 1.40, 0.82] }, // 1: 铁轨与木桥中景
            { pos: [7.7, 4.8, 8.9], look: [-0.82, 1.42, 0.76] },  // 2: 矿道深处与钻石矿特写
        ],
    };
}
