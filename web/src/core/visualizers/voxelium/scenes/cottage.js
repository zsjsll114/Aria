/* ============================================================
 * voxelium/scenes/cottage.js — 「暮色木屋 · OAK COTTAGE」
 *
 * 基于原版 Mojang `plains_small_house_3.nbt` 村庄农舍，补全：
 *   - 苔岩切面、地下储藏窖、林缘溪流和木栈道
 *   - 红砖壁炉烟囱 + 顶置篝火、门廊悬灯、发光熔炉/工作台/书架
 *   - 灌溉麦田与草径小路、东侧原版橡树与野花、檐下打盹三花猫
 * ============================================================ */
import { buildMeadow, plantMeadow } from './landscape.js';
import { THREE } from '../../hakoniwa/threeRef.js';
import { VoxelWorld, getCachedCompiledWorld, buildVoxelGroup } from '../voxelMesher.js';
import { NBT_BLUEPRINTS } from '../nbtBlueprints.js';
import { VOXELIUM_SCENE_META } from '../sceneResolver.js';
import { createCatActor } from '../mobActors.js';
import { createCampfireSmoke } from '../campfireSmoke.js';

/** 纯数据构建函数（零 WebGL 依赖，供单元测试校验结构与体素合法性） */
export function buildCottageWorld() {
    const w = new VoxelWorld(18, 18, 18);

    buildMeadow(w, false);

    // 后左轻微坡地起伏，让地形更有层次
    w.fill(0, 4, 0, 5, 4, 5, 'dirt');
    w.fill(0, 5, 0, 4, 5, 4, 'grass_block');
    w.set(5, 5, 0, 'grass_block');
    w.set(5, 5, 1, 'grass_block');

    // 2. 放置原版村庄木屋 NBT（plains_small_house_3: 7×7×7，rotY=3 使正门朝南正对观众、东侧玻璃窗朝向镜头）
    // 跳过原生 wall_torch（改为结构更精致的廊灯与内室暖炉）
    w.stampNBT(NBT_BLUEPRINTS.plains_small_house_3, 4, 5, 4, 3, {
        supportBlock: 'cobblestone',
        extendFoundation: true,
        skipIds: ['wall_torch'],
    });

    // 3. 建筑精修：红砖壁炉烟囱 + 篝火、室内暖炉/书架、门前石阶与不遮挡视线的左侧廊灯
    // 后西侧红砖壁炉与贯通屋顶烟囱（X=3, Z=6，顶至 Y=11 并在 Y=12 置篝火，留足玻璃盖下方炊烟空间）
    for (let y = 5; y <= 11; y++) {
        w.set(3, y, 6, 'bricks');
    }
    w.set(3, 5, 7, 'cobblestone');
    w.set(3, 6, 7, 'brick_stairs', { facing: 'north', half: 'bottom' });
    w.set(3, 12, 6, 'campfire');
    // 室内暖炉朝东（透过东侧玻璃板窗口可见温暖炉火）+ 工作台 + 书架
    w.set(6, 6, 7, 'furnace_lit', { facing: 'east' });
    w.set(6, 6, 6, 'crafting_table');
    w.set(6, 7, 6, 'bookshelf');
    // 正门前石板门阶（正门位于 X=7, Y=6..7, Z=9，确保正面视线零遮挡）
    w.set(7, 5, 10, 'cobblestone_slab', { half: 'bottom' });

    // 门廊左侧悬灯立柱（X=5..6, Z=11，装点门廊且绝不挡住从右前望向木门的视线！）
    w.set(5, 5, 11, 'oak_fence');
    w.set(5, 6, 11, 'oak_fence');
    w.set(5, 7, 11, 'oak_fence');
    w.set(5, 8, 11, 'oak_slab', { half: 'bottom' });
    w.set(6, 8, 11, 'oak_slab', { half: 'bottom' });
    w.set(6, 7, 11, 'lantern', { hanging: true });

    // 前院碎石/草径小路（连通门阶到区块南缘与东侧花径）
    const pathCoords = [
        [7, 11], [7, 12], [7, 13], [8, 13], [8, 14], [8, 15], [9, 15], [9, 16],
        [9, 13], [10, 13], [11, 13], [12, 13], [9, 17],
    ];
    for (const [px, pz] of pathCoords) {
        w.set(px, 4, pz, 'dirt_path');
    }

    // 4. 屋前小型灌溉麦田（X=1..5, Z=12..15，水渠居中、周围耕地种熟麦，外圈木活板门收边）
    w.fill(2, 4, 13, 5, 4, 15, 'farmland');
    w.set(3, 4, 14, 'water');
    w.set(4, 4, 14, 'water');
    const cottageWheatStages = [7, 6, 4, 2, 5, 7, 7, 4, 6, 1];
    let cwi = 0;
    for (let z = 13; z <= 15; z++) {
        for (let x = 2; x <= 5; x++) {
            if ((x === 3 || x === 4) && z === 14) continue;
            w.set(x, 5, z, 'wheat', { stage: cottageWheatStages[cwi++ % cottageWheatStages.length] });
        }
    }
    w.set(1, 5, 14, 'composter');
    w.set(1, 5, 15, 'barrel');
    w.set(1, 5, 13, 'hay_block', { axis: 'y' });
    w.set(1, 6, 13, 'hay_block', { axis: 'y' });
    w.set(2, 5, 12, 'oak_fence');
    w.set(3, 5, 12, 'oak_fence');
    w.set(5, 5, 12, 'oak_fence');
    w.set(5, 6, 12, 'torch');

    // 林缘从后山到右侧溪岸逐级降低，正门与猫的活动区域留空。
    w.placeTree('spruce', 2, 6, 2, { height: 8 });
    w.placeTree('spruce', 1, 5, 7, { height: 6, pine: true });
    w.placeTree('spruce', 7, 5, 1, { height: 7, pine: true });
    w.placeTree('spruce', 12, 5, 2, { height: 7 });
    w.placeTree('spruce', 15, 5, 3, { height: 6 });
    w.placeTree('birch', 2, 5, 10, { height: 5 });
    w.placeTree('spruce', 16, 5, 9, { height: 5, pine: true });

    // 溪流从林间绕到前景，中央深槽 2 格水深、浅岸砾石过渡，木栈道接上门前石径。
    for (let z = 6; z <= 17; z++) {
        const bank = Math.round(13 + 1.5 * Math.sin((z - 6) * 0.44));
        const xEnd = bank + 1 + Number(z >= 14);
        for (let x = bank; x <= xEnd; x++) {
            const deepCenter = x === bank + 1 || (x === bank && z >= 10 && z <= 15);
            if (deepCenter) {
                w.set(x, 2, z, 'gravel');
                w.set(x, 3, z, 'water');
            } else {
                w.set(x, 3, z, 'gravel');
            }
            w.set(x, 4, z, 'water');
        }
    }
    w.fill(11, 5, 13, 15, 5, 13, 'spruce_slab');
    for (const x of [11, 15]) {
        w.set(x, 4, 12, 'spruce_log');
        w.set(x, 5, 12, 'spruce_fence');
    }
    w.set(15, 6, 12, 'lantern');
    w.set(12, 5, 15, 'lily_pad');
    w.fill(16, 5, 10, 16, 6, 10, 'sugar_cane');
    w.fill(10, 5, 15, 10, 6, 15, 'sugar_cane');
    w.set(9, 3, 17, 'dirt');
    // 林间倒木旁长出一丛浆果，留出桥头的通道。
    w.fill(10, 5, 8, 12, 5, 8, 'spruce_log', { axis: 'x' });
    for (const [x, z] of [[6, 10], [9, 10], [11, 9], [12, 9], [3, 16], [15, 15]]) {
        w.set(x, 5, z, 'sweet_berry_bush', { flip: x % 2 === 0 });
    }
    plantMeadow(w, 'taiga');

    return w;
}

export async function buildCottageScene(atlases, buildOpts = {}) {
    const compiled = getCachedCompiledWorld('cottage', buildCottageWorld, { underground: false });
    const voxelScale = 0.24;
    const root = new THREE.Group();
    root.name = 'scene_cottage';

    const meshGroup = buildVoxelGroup(THREE, compiled, atlases, {
        voxelScale,
        enablePom: buildOpts.enablePom !== false,
        emissiveIntensity: 1.55,
        cutoutEmissive: 1.95,
    });
    root.add(meshGroup);

    // 局部暖光点光源（门廊灯笼 + 屋窗内暖炉 + 屋顶烟囱篝火）
    const toWorld = (bx, by, bz) => [(bx - 9) * voxelScale, by * voxelScale, (bz - 9) * voxelScale];
    const lights = [];
    const addLight = (bx, by, bz, color, intensity, distance, flicker = 0.12) => {
        const pt = new THREE.PointLight(color, intensity, distance, 1.8);
        pt.position.set(...toWorld(bx, by, bz));
        root.add(pt);
        lights.push({ light: pt, baseIntensity: intensity, flicker, audioGain: 0.35 });
    };
    addLight(6.5, 7.2, 11.4, 0xffaa4c, 1.24, 3.8, 0.12); // 门廊悬灯（照亮橡木正门与石阶）
    addLight(7.8, 7.0, 7.5, 0xff8a36, 2.4, 4.4, 0.10);  // 屋内暖炉（透过东/南窗洒出暖光）
    addLight(3.5, 12.8, 6.5, 0xff7b2e, 1.7, 4.0, 0.22); // 烟囱篝火微光
    addLight(6.4, 2.1, 16.8, 0xffab57, 0.60, 1.45, 0.04); // 储藏窖
    addLight(15.5, 6.5, 12.5, 0xffb563, 0.78, 2.0, 0.04);

    // 烟囱顶袅袅升起的原版像素篝火炊烟（big_smoke_0..11，严格在玻璃罩顶下方盘升消散）
    const smoke = await createCampfireSmoke(toWorld(3.5, 12.7, 6.5), {
        count: 6,
        rise: 0.56,
        speed: 0.23,
        scale: 0.24,
        opacity: 0.72,
    });
    root.add(smoke.group);

    // 廊檐下打盹的三花猫（完整坐姿四肢/双耳/双节摇尾 + 非循环自主猫系状态机）
    const actors = [];
    const cat = await createCatActor({
        bx: 10.3,
        by: 5.0,
        bz: 10.5,
        voxelScale,
        rotY: -0.45,
    });
    cat.mesh.scale.setScalar(voxelScale * 1.18);
    root.add(cat.mesh);
    actors.push(cat);

    return {
        group: root,
        lights,
        actors,
        meta: VOXELIUM_SCENE_META.cottage,
        update(t) {
            smoke.update(t);
        },
        cameras: [
            { pos: [9.3, 6.2, 10.9], look: [-0.94, 1.38, 0.86] }, // 0: 前奏全景生态龛（充分右移让出左上歌词）
            { pos: [8.8, 5.7, 10.2], look: [-0.90, 1.40, 0.82] }, // 1: 主歌中景环绕
            { pos: [7.7, 4.9, 9.0], look: [-0.82, 1.44, 0.76] },  // 2: 副歌门廊暖灯特写
        ],
    };
}
