/* ============================================================
 * voxelium/scenes/valley.js — 「雪松樱谷 · ALPINE VALLEY」
 *
 * 雪峰针叶林与地热樱泉峡谷的极致对比切片：
 *   - 北侧高耸积雪花岗岩峭壁与针叶云杉林，中台坐落原版 `taiga_small_house_1.nbt` 针叶木屋
 *   - 融雪双叠瀑布从高岩直泻碧蓝冰川深潭（water.js 实时瀑布飞沫 + 3D 倒影折射）
 *   - 西南地热暖坡盛开倾枝樱花树，铺满落樱花瓣与飘雪交织的诗意画面
 *   - 自主巡视木屋与樱崖的雪地灰狼 + 在碧泉与樱枝间轻盈游弋的发光悦灵
 * ============================================================ */
import { scatter } from './landscape.js';
import { THREE } from '../../hakoniwa/threeRef.js';
import { VoxelWorld, getCachedCompiledWorld, buildVoxelGroup } from '../voxelMesher.js';
import { NBT_BLUEPRINTS } from '../nbtBlueprints.js';
import { VOXELIUM_SCENE_META } from '../sceneResolver.js';
import { createWolfActor, createAllayActor } from '../mobActors.js';

export function buildValleyWorld() {
    const w = new VoxelWorld(18, 18, 18);

    // 1. V 字陡峭高山峡谷地貌：东北与北壁雪崖高耸（Y=8..10），西北中台承托木屋（Y=4），东南谷底深潭（Y=2..3）
    for (let z = 0; z < 18; z++) {
        for (let x = 0; x < 18; x++) {
            const grain = scatter(x, z);
            const wave = Math.sin(x * 0.55 + z * 0.42) + Math.cos(z * 0.68 - x * 0.36);

            // 分区计算高程：东北雪崖 > 西北木屋平台 > 西南樱泉暖坡 > 东南深潭谷底
            let h;
            if (z <= 5 && x >= 8) {
                h = Math.round(9 - Math.max(0, z - 2) * 0.9 - Math.max(0, x - 14) * 0.5 + wave * 0.6);
            } else if (x >= 14 && z <= 11) {
                h = Math.round(6.5 - (z - 5) * 0.45 + wave * 0.45);
            } else if (x <= 7 && z <= 9) {
                h = 4; // 原版针叶木屋平坦石基平台
            } else if (x <= 8 && z >= 10) {
                h = Math.round(4 + (x <= 4 && z <= 14 ? 1 : 0)); // 樱花暖泉观景坡
            } else {
                h = 3; // 谷底溪潭盆地
            }
            h = Math.max(2, Math.min(10, h));

            w.set(x, 0, z, 'smooth_basalt');
            for (let y = 1; y < h; y++) {
                let rock = y <= 2 ? 'deepslate' : y <= 4 ? 'tuff' : (grain > 0.55 ? 'andesite' : 'stone');
                if (y === 2 && x <= 4 && z >= 15 && grain > 0.65) rock = 'deepslate_lapis_ore';
                else if (y === 3 && x >= 15 && z <= 6 && grain > 0.72) rock = 'iron_ore';
                w.set(x, y, z, rock);
            }

            // 地表覆层：高海拔覆雪草/雪块，中台针叶草/灰化土，地热樱坡为苔藓与暖草
            if (h >= 7) {
                w.set(x, h, z, grain > 0.48 ? 'snow_block' : 'snowy_grass_block');
            } else if (h >= 5 && x <= 5 && z >= 10) {
                w.set(x, h, z, grain > 0.42 ? 'moss_block' : 'grass_block', { tint: [1.14, 1.18, 0.86] });
            } else if (x <= 8 && z >= 10) {
                w.set(x, h, z, grain > 0.55 ? 'moss_block' : 'taiga_grass_block');
            } else {
                w.set(x, h, z, grain > 0.62 ? 'snowy_grass_block' : 'taiga_grass_block');
            }
        }
    }

    // 2. 前西侧自然高山溶洞小剖面（青金石矿脉 + 滴水石锥 + 发光浆果藤，零下界萤石穿帮！）
    w.fill(1, 1, 15, 4, 2, 17, null);
    w.fill(1, 0, 15, 4, 0, 17, 'cobbled_deepslate');
    w.set(2, 1, 14, 'deepslate_lapis_ore');
    w.set(3, 2, 14, 'deepslate_lapis_ore');
    w.set(2, 2, 15, 'cave_vines_lit');
    w.set(3, 2, 16, 'dripstone_tip');
    w.set(3, 3, 16, 'stone');

    // 3. 东北融雪岩隙瀑布与碧蓝冰川深潭（X=9..15, Z=0..17，崖顶泉道双壁围合 + 真斜面分级流瀑直连深潭零缝隙！）
    for (let z = 0; z <= 4; z++) {
        for (let x = 10; x <= 13; x++) {
            const isChannel = x === 11 || x === 12;
            if (isChannel) {
                w.set(x, 8, z, 'mossy_cobblestone');
                // Z=0..2 静水源(level 0) → Z=3 一级斜面(level 1) → Z=4 崖唇二级斜面(level 2) 顺势折入 Z=5 瀑布！
                const lvl = z <= 2 ? 0 : (z === 3 ? 1 : 2);
                w.set(x, 9, z, 'water', lvl > 0 ? { level: lvl } : null);
                w.set(x, 10, z, null);
            } else {
                w.set(x, 8, z, 'stone');
                w.set(x, 9, z, z <= 3 ? 'snow_block' : 'mossy_cobblestone');
            }
        }
    }
    // 垂直飞泻瀑布水帘（Y=4..9, Z=5，与上方崖唇斜面和下方深潭顶角 100% 严密焊接！）
    w.fill(11, 4, 5, 12, 8, 5, 'water', { falling: true });
    w.fill(11, 9, 5, 12, 9, 5, 'water', { falling: true, level: 3 });
    w.fill(11, 3, 4, 12, 8, 4, 'mossy_cobblestone');

    // 谷底深邃冰川水潭 + 东南流出水口
    for (let z = 5; z <= 17; z++) {
        for (let x = 8; x <= 16; x++) {
            const d = Math.hypot((x - 12.2) * 0.92, (z - 10.8) * 0.72);
            const isOutlet = z >= 14 && x >= 11 && x <= 14;
            if (d > 4.2 && !isOutlet) continue;
            if (x === 16 && z <= 13) continue;
            const deepCore = d < 2.15;
            const midBasin = d < 3.15;
            w.fill(x, 4, z, x, 7, z, null);
            if (z === 5 && (x === 11 || x === 12)) {
                w.fill(x, 4, z, x, 8, z, 'water', { falling: true });
            }
            w.set(x, 3, z, 'water');
            if (deepCore) {
                w.set(x, 2, z, 'water');
                w.set(x, 1, z, 'water');
                w.set(x, 0, z, 'cobbled_deepslate');
            } else if (midBasin) {
                w.set(x, 2, z, 'water');
                w.set(x, 1, z, 'cobbled_deepslate');
            } else {
                w.set(x, 2, z, z % 2 === 0 ? 'gravel' : 'clay');
            }
        }
    }
    // 潭畔岩石与贴水睡莲（远离湖心避免细茎被倒影吞噬像悬空叶）
    w.set(9, 4, 8, 'mossy_cobblestone');
    w.set(14, 4, 13, 'lily_pad');
    w.set(11, 4, 15, 'lily_pad');
    w.set(10, 4, 11, 'lily_pad');
    w.set(8, 4, 13, 'big_dripleaf');

    // 4. 西北石台原版针叶木屋（taiga_small_house_1: 7×8×9，rotY=2 使正门朝南俯瞰樱泉与瀑布！）
    w.fill(1, 4, 1, 7, 4, 9, 'cobblestone');
    w.stampNBT(NBT_BLUEPRINTS.taiga_small_house_1, 1, 4, 1, 2, {
        supportBlock: 'cobblestone',
        extendFoundation: true,
        skipIds: ['wall_torch', 'purple_bed', 'spruce_wall_sign'],
    });
    // 室内暖炉朝东映透湖侧窗格（让冷冽冰川湖面映出一缕暖金窗光！）+ 书架与室内悬灯
    w.set(5, 6, 5, 'furnace_lit', { facing: 'east' });
    w.set(6, 7, 5, 'glass_pane');
    w.set(5, 7, 5, 'lantern', { hanging: true });
    w.set(3, 6, 4, 'bookshelf');
    w.set(4, 6, 4, 'barrel');
    // 门前石梯接入观景步径
    w.set(4, 4, 9, 'dirt_path');
    w.set(4, 4, 10, 'dirt_path');
    w.set(5, 4, 10, 'dirt_path');
    w.set(6, 4, 10, 'dirt_path');
    w.set(7, 4, 10, 'dirt_path');
    w.set(6, 4, 11, 'dirt_path');
    w.set(7, 4, 11, 'dirt_path');
    w.set(6, 4, 12, 'dirt_path');
    w.set(7, 4, 12, 'dirt_path');
    w.set(6, 4, 13, 'dirt_path');
    w.set(7, 4, 13, 'dirt_path');

    // 观景崖边云杉围栏与暖灯柱（俯瞰瀑布水潭）
    w.set(8, 5, 11, 'spruce_fence');
    w.set(8, 5, 12, 'spruce_fence');
    w.set(8, 5, 13, 'spruce_fence');
    w.set(8, 6, 13, 'lantern');

    // 5. 高崖针叶雪松（留足顶盖玻璃余量）+ 暖泉倾枝樱花（自动产生漫天粉樱花瓣飘落入雪潭！）
    w.placeTree('spruce', 15, 9, 2, { height: 4, pine: true });
    w.placeTree('spruce', 9, 9, 1, { height: 4, pine: true });
    w.placeTree('spruce', 16, 6, 8, { height: 5, pine: true });
    // 西南暖坡倾枝樱花树（向东伸展垂于碧潭上空！）
    w.placeTree('cherry', 3, 6, 13, { height: 6, lean: 1 });

    // 樱树下的落樱花瓣、甜浆果与冷翠蕨草
    for (const [px, pz] of [[2, 11], [3, 11], [4, 12], [5, 13], [4, 14], [5, 14], [6, 14], [7, 14], [5, 15]]) {
        const py = w.get(px, 5, pz) ? 6 : 5;
        if (!w.get(px, py, pz) && w.isSolid(px, py - 1, pz)) {
            w.set(px, py, pz, 'pink_petals', { flip: (px + pz) % 2 === 0 });
        }
    }
    w.set(2, 6, 12, 'sweet_berry_bush');
    w.set(7, 5, 15, 'sweet_berry_bush', { flip: true });
    for (const [fx, fz] of [[1, 10], [2, 10], [3, 10], [8, 14], [15, 10], [16, 12]]) {
        const fy = w.get(fx, 5, fz) ? 6 : 5;
        const g = w.get(fx, fy - 1, fz);
        if (!w.get(fx, fy, fz) && g && ['grass_block', 'taiga_grass_block', 'moss_block'].includes(g.id)) {
            if ((fx + fz) % 2 === 0 && !w.get(fx, fy + 1, fz)) {
                w.set(fx, fy, fz, 'large_fern', { half: 'lower', tint: [0.64, 1.30, 1.54] });
                w.set(fx, fy + 1, fz, 'large_fern', { half: 'upper', tint: [0.64, 1.30, 1.54] });
            } else {
                w.set(fx, fy, fz, 'fern', { tint: [0.64, 1.30, 1.54] });
            }
        }
    }
    // 针叶云杉林下铺设原版枯叶层
    for (const [lx, lz] of [[15, 7], [15, 9], [16, 10], [16, 11], [1, 12], [2, 14], [6, 15]]) {
        const ly = w.get(lx, 5, lz) ? 6 : 5;
        if (!w.get(lx, ly, lz) && w.isSolid(lx, ly - 1, lz)) {
            w.set(lx, ly, lz, 'leaf_litter', { flip: (lx + lz) % 2 === 0 });
        }
    }

    return w;
}

export async function buildValleyScene(atlases, buildOpts = {}) {
    const compiled = getCachedCompiledWorld('valley', buildValleyWorld, { underground: false });
    const voxelScale = 0.24;
    const root = new THREE.Group();
    root.name = 'scene_valley';

    const meshGroup = buildVoxelGroup(THREE, compiled, atlases, {
        voxelScale,
        enablePom: buildOpts.enablePom !== false,
        emissiveIntensity: 1.48,
        cutoutEmissive: 1.90,
    });
    root.add(meshGroup);

    const toWorld = (bx, by, bz) => [(bx - 9) * voxelScale, by * voxelScale, (bz - 9) * voxelScale];
    const lights = [];
    const addLight = (bx, by, bz, color, intensity, distance, flicker = 0.10) => {
        const pt = new THREE.PointLight(color, intensity, distance, 1.75);
        pt.position.set(...toWorld(bx, by, bz));
        root.add(pt);
        lights.push({ light: pt, baseIntensity: intensity, flicker, audioGain: 0.30 });
    };
    addLight(8.5, 6.4, 13.5, 0xffba66, 1.75, 4.4, 0.10);  // 观景崖边悬灯
    addLight(6.4, 7.2, 5.5, 0xffa44e, 2.05, 4.4, 0.10);   // 木屋朝湖暖光窗映照冰川水面
    addLight(12.2, 5.2, 10.6, 0x6ce0f6, 1.10, 3.8, 0.05); // 冰川瀑布与深潭冷光
    addLight(2.6, 2.0, 16.0, 0x8ad6ff, 0.78, 2.0, 0.04);  // 岩洞剖面冰蓝微辉

    // 雪地巡逻灰狼（沿木屋门前平台与观景樱坪自在漫步、嗅樱瓣、坐观瀑布）+ 碧潭发光悦灵
    const actors = [];
    const wolf = await createWolfActor({
        world: compiled.world,
        voxelScale,
        bx: 6.2,
        by: 5.0,
        bz: 12.4,
        bounds: { minX: 4.2, maxX: 7.8, minZ: 9.4, maxZ: 15.2 },
        allowStep: 0,
        walkSpeed: 0.96,
    });
    wolf.mesh.scale.setScalar(voxelScale * 1.12);
    root.add(wolf.mesh);
    actors.push(wolf);

    const allay = await createAllayActor({
        world: compiled.world,
        voxelScale,
        bx: 12.6,
        by: 6.8,
        bz: 11.4,
        bounds: { minX: 9.6, maxX: 15.2, minY: 5.2, maxY: 9.2, minZ: 7.4, maxZ: 15.2 },
        pois: [
            [12.4, 6.6, 10.8], // 瀑布前空域（保持安全距离不穿水帘）
            [13.6, 5.8, 13.4], // 潭面睡莲上空
            [10.2, 7.6, 12.2], // 樱花悬枝畔
            [13.8, 7.2, 8.6],  // 东侧峭壁前
        ],
        clearance: 0.65,
        cruiseSpeed: 0.95,
    });
    allay.mesh.scale.setScalar(voxelScale * 1.42);
    root.add(allay.mesh);
    actors.push(allay);

    return {
        group: root,
        lights,
        actors,
        meta: VOXELIUM_SCENE_META.valley,
        cameras: [
            { pos: [9.5, 6.3, 11.0], look: [-0.94, 1.44, 0.86] },
            { pos: [8.9, 5.8, 10.2], look: [-0.90, 1.44, 0.82] },
            { pos: [7.9, 5.0, 9.2], look: [-0.82, 1.46, 0.76] },
        ],
    };
}
