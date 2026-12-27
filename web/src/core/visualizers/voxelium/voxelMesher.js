/* ============================================================
 * voxelium/voxelMesher.js — 「方庭 · Voxelium」体素世界编译器
 *
 * 纯数学/几何管线（零 DOM/WebGL 依赖，可在 Node 单测中直接验证）：
 *   1. 支持 12 类原版非立方体方块几何（立方体 / 半砖 / 内外转角楼梯 / 自动连通栅栏与栅栏门 /
 *      玻璃板与铁栏杆 / 门与活板门 / 交叉植物与按法线生长的 4 阶紫水晶晶簇 /
 *      竖插与斜插壁火把 / 吊链灯笼 / 铁轨 / 篝火 / 漏斗 / 梯子 / 床 / 阶梯水面）；
 *   2. 邻居隐藏面剔除（Face Culling）将 3,000+ 方块压缩为 ~8,000 面、4 个核心合批 DrawCall；
 *   3. 真 Minecraft 4 角平滑顶点环境光遮蔽（Per-Vertex Voxel AO + 各向异性对角翻转）；
 *   4. 3D 广度优先（BFS）双色体素光照传播（暖橙火把/灯笼光 + 冷紫紫晶/发光浆果光）烘焙进顶点色；
 *   5. 完整 `.nbt` 村庄结构贴图器（0/90/180/270° 旋转、朝向/轴向换算、自动地基下延防浮空）与结构合法性检验。
 * ============================================================ */
import { createWaterMaterial, storeWaterCell } from './water.js';
import { collectLeafPaths, createLeafDrift } from './fallingLeaves.js';
import { ATLAS_W, ATLAS_H, ATLAS_CELL, ATLAS_TILE, ATLAS_TILES } from './atlasMeta.js';

function clamp(v, a, b) {
    return Math.min(b, Math.max(a, v));
}

function getTileRect(tileName) {
    const slot = ATLAS_TILES[tileName] || ATLAS_TILES.stone || [0, 0];
    const pad = 1.05;
    const x0 = slot[0] * ATLAS_CELL + pad;
    const x1 = slot[0] * ATLAS_CELL + 1 + ATLAS_TILE - 0.05;
    const yTop = slot[1] * ATLAS_CELL + pad;
    const yBot = slot[1] * ATLAS_CELL + 1 + ATLAS_TILE - 0.05;
    return {
        u0: x0 / ATLAS_W,
        u1: x1 / ATLAS_W,
        v1: 1.0 - yTop / ATLAS_H,
        v0: 1.0 - yBot / ATLAS_H,
    };
}

function tileAll(t) { return { top: t, bottom: t, north: t, south: t, east: t, west: t }; }
const WHITE_WOOL = tileAll('white_wool');

function tileTopBotSide(top, bottom, side) {
    return { top, bottom, north: side, south: side, east: side, west: side };
}
function tileFront(top, bottom, front, side) {
    return { top, bottom, north: front, south: side, east: side, west: side };
}

/**
 * 原版方块定义表
 * - group: 'opaque' | 'cutout' | 'translucent'
 * - solid: 是否阻挡邻居完整面（参与隐藏面剔除与 4 角 AO）
 * - shape: 几何原型
 * - light: [level 0..15, r, g, b] 体素自发光传播源
 */
export const BLOCK_DEFS = Object.freeze({
    // —— 地形与地质 ——
    grass_block: { group: 'opaque', solid: true, shape: 'cube', tiles: tileTopBotSide('grass_top_plains', 'dirt', 'grass_side_plains') },
    taiga_grass_block: { group: 'opaque', solid: true, shape: 'cube', tiles: tileTopBotSide('grass_top_taiga', 'dirt', 'grass_side_taiga') },
    snowy_grass_block: { group: 'opaque', solid: true, shape: 'cube', tiles: tileTopBotSide('snow', 'dirt', 'grass_side_snow') },
    dirt: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('dirt') },
    coarse_dirt: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('coarse_dirt') },
    podzol: { group: 'opaque', solid: true, shape: 'cube', tiles: tileTopBotSide('podzol_top', 'dirt', 'podzol_side') },
    dirt_path: { group: 'opaque', solid: false, shape: 'path', tiles: tileTopBotSide('dirt_path_top', 'dirt', 'dirt_path_side') },
    farmland: { group: 'opaque', solid: false, shape: 'path', tiles: tileTopBotSide('farmland_moist', 'dirt', 'dirt') },
    snow_block: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('snow') },
    stone: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('stone') },
    cobblestone: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('cobblestone') },
    mossy_cobblestone: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('mossy_cobblestone') },
    andesite: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('andesite') },
    gravel: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('gravel') },
    sand: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('sand') },
    clay: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('clay') },
    deepslate: { group: 'opaque', solid: true, shape: 'cube', tiles: tileTopBotSide('deepslate_top', 'deepslate_top', 'deepslate') },
    cobbled_deepslate: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('cobbled_deepslate') },
    tuff: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('tuff') },
    bedrock: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('bedrock') },

    // —— 紫水晶洞与繁茂洞穴（遵循原版：紫水晶块与母岩不自发光，靠深紫矿物切面与软晶簇微光显出层次） ——
    smooth_basalt: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('smooth_basalt') },
    calcite: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('calcite') },
    amethyst_block: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('amethyst_block') },
    budding_amethyst: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('budding_amethyst') },
    small_amethyst_bud: { group: 'cutout', solid: false, shape: 'crystal', tiles: tileAll('small_amethyst_bud'), light: [3, 0.84, 0.74, 0.96] },
    medium_amethyst_bud: { group: 'cutout', solid: false, shape: 'crystal', tiles: tileAll('medium_amethyst_bud'), light: [4, 0.86, 0.76, 0.98] },
    large_amethyst_bud: { group: 'cutout', solid: false, shape: 'crystal', tiles: tileAll('large_amethyst_bud'), light: [6, 0.88, 0.78, 1.0] },
    amethyst_cluster: { group: 'cutout', solid: false, shape: 'crystal', tiles: tileAll('amethyst_cluster'), light: [8, 0.90, 0.80, 1.0] },
    moss_block: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('moss_block') },
    cave_vines: { group: 'cutout', solid: false, shape: 'cross', tiles: tileAll('cave_vines') },
    cave_vines_lit: { group: 'cutout', solid: false, shape: 'cross', tiles: tileAll('cave_vines_lit'), light: [12, 1.0, 0.82, 0.45] },
    cave_vines_plant: { group: 'cutout', solid: false, shape: 'cross', tiles: tileAll('cave_vines_plant') },
    cave_vines_plant_lit: { group: 'cutout', solid: false, shape: 'cross', tiles: tileAll('cave_vines_plant_lit'), light: [12, 1.0, 0.82, 0.45] },
    dripstone_tip: { group: 'cutout', solid: false, shape: 'cross', tiles: tileAll('dripstone_tip') },
    dripstone_base: { group: 'cutout', solid: false, shape: 'cross', tiles: tileAll('dripstone_base') },

    // —— 矿脉 ——
    coal_ore: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('coal_ore') },
    iron_ore: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('iron_ore') },
    copper_ore: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('copper_ore') },
    deepslate_gold_ore: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('deepslate_gold_ore') },
    deepslate_redstone_ore: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('deepslate_redstone_ore'), light: [6, 1.0, 0.28, 0.22] },
    deepslate_lapis_ore: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('deepslate_lapis_ore') },
    deepslate_diamond_ore: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('deepslate_diamond_ore'), light: [5, 0.42, 0.94, 0.96] },

    // —— 木材与树叶 ——
    oak_log: { group: 'opaque', solid: true, shape: 'cube', tiles: tileTopBotSide('oak_log_top', 'oak_log_top', 'oak_log'), rotatableAxis: true },
    stripped_oak_log: { group: 'opaque', solid: true, shape: 'cube', tiles: tileTopBotSide('stripped_oak_log_top', 'stripped_oak_log_top', 'stripped_oak_log'), rotatableAxis: true },
    oak_planks: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('oak_planks') },
    oak_leaves: { group: 'cutout', solid: false, aoOpaque: true, shape: 'cube', tiles: tileAll('oak_leaves') },
    spruce_log: { group: 'opaque', solid: true, shape: 'cube', tiles: tileTopBotSide('spruce_log_top', 'spruce_log_top', 'spruce_log'), rotatableAxis: true },
    spruce_planks: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('spruce_planks') },
    spruce_leaves: { group: 'cutout', solid: false, aoOpaque: true, shape: 'cube', tiles: tileAll('spruce_leaves') },
    birch_log: { group: 'opaque', solid: true, shape: 'cube', tiles: tileTopBotSide('birch_log_top', 'birch_log_top', 'birch_log'), rotatableAxis: true },
    birch_planks: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('birch_planks') },
    birch_leaves: { group: 'cutout', solid: false, aoOpaque: true, shape: 'cube', tiles: tileAll('birch_leaves') },
    cherry_log: { group: 'opaque', solid: true, shape: 'cube', tiles: tileTopBotSide('cherry_log_top', 'cherry_log_top', 'cherry_log'), rotatableAxis: true },
    cherry_planks: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('cherry_planks') },
    cherry_leaves: { group: 'cutout', solid: false, aoOpaque: true, shape: 'cube', tiles: tileAll('cherry_leaves') },

    // —— 建筑砌块、楼梯与半砖 ——
    bricks: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('bricks') },
    stone_bricks: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('stone_bricks') },
    mossy_stone_bricks: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('mossy_stone_bricks') },
    cracked_stone_bricks: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('cracked_stone_bricks') },
    chiseled_stone_bricks: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('chiseled_stone_bricks') },
    smooth_stone: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('smooth_stone') },
    white_terracotta: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('white_terracotta') },
    oak_stairs: { group: 'opaque', solid: false, aoOpaque: true, shape: 'stairs', tiles: tileAll('oak_planks') },
    spruce_stairs: { group: 'opaque', solid: false, aoOpaque: true, shape: 'stairs', tiles: tileAll('spruce_planks') },
    cobblestone_stairs: { group: 'opaque', solid: false, aoOpaque: true, shape: 'stairs', tiles: tileAll('cobblestone') },
    stone_brick_stairs: { group: 'opaque', solid: false, aoOpaque: true, shape: 'stairs', tiles: tileAll('stone_bricks') },
    brick_stairs: { group: 'opaque', solid: false, aoOpaque: true, shape: 'stairs', tiles: tileAll('bricks') },
    oak_slab: { group: 'opaque', solid: false, shape: 'slab', tiles: tileAll('oak_planks') },
    spruce_slab: { group: 'opaque', solid: false, shape: 'slab', tiles: tileAll('spruce_planks') },
    smooth_stone_slab: { group: 'opaque', solid: false, shape: 'slab', tiles: tileAll('smooth_stone') },
    cobblestone_slab: { group: 'opaque', solid: false, shape: 'slab', tiles: tileAll('cobblestone') },
    stone_brick_slab: { group: 'opaque', solid: false, shape: 'slab', tiles: tileAll('stone_bricks') },
    brick_slab: { group: 'opaque', solid: false, shape: 'slab', tiles: tileAll('bricks') },
    stone_brick_wall: { group: 'opaque', solid: false, shape: 'wall', tiles: tileAll('stone_bricks') },
    chest: { group: 'opaque', solid: false, shape: 'chest', tiles: tileFront('chest_top', 'chest_top', 'chest_front', 'chest_side') },
    bell: { group: 'opaque', solid: false, shape: 'bell', tiles: tileTopBotSide('bell_top', 'bell_bottom', 'bell_side') },
    black_wool: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('black_wool') },

    // —— 下界 / 传送门 / 猪灵堡垒 / 幽魂森林 ——
    obsidian: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('obsidian') },
    crying_obsidian: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('crying_obsidian'), light: [10, 0.72, 0.34, 1.0] },
    netherrack: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('netherrack') },
    magma: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('magma'), light: [6, 1.0, 0.42, 0.14] },
    gold_block: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('gold_block') },
    nether_bricks: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('nether_bricks') },
    nether_brick_stairs: { group: 'opaque', solid: false, aoOpaque: true, shape: 'stairs', tiles: tileAll('nether_bricks') },
    nether_brick_fence: { group: 'opaque', solid: false, shape: 'fence', tiles: tileAll('nether_bricks') },
    blackstone: { group: 'opaque', solid: true, shape: 'cube', tiles: tileTopBotSide('blackstone_top', 'blackstone_top', 'blackstone') },
    polished_blackstone: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('polished_blackstone') },
    polished_blackstone_bricks: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('polished_blackstone_bricks') },
    cracked_polished_blackstone_bricks: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('cracked_polished_blackstone_bricks') },
    chiseled_polished_blackstone: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('chiseled_polished_blackstone') },
    gilded_blackstone: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('gilded_blackstone') },
    polished_blackstone_brick_stairs: { group: 'opaque', solid: false, aoOpaque: true, shape: 'stairs', tiles: tileAll('polished_blackstone_bricks') },
    polished_blackstone_brick_slab: { group: 'opaque', solid: false, shape: 'slab', tiles: tileAll('polished_blackstone_bricks') },
    polished_blackstone_brick_wall: { group: 'opaque', solid: false, shape: 'wall', tiles: tileAll('polished_blackstone_bricks') },
    basalt: { group: 'opaque', solid: true, shape: 'cube', tiles: tileTopBotSide('basalt_top', 'basalt_top', 'basalt_side'), rotatableAxis: true },
    polished_basalt: { group: 'opaque', solid: true, shape: 'cube', tiles: tileTopBotSide('polished_basalt_top', 'polished_basalt_top', 'polished_basalt_side'), rotatableAxis: true },
    soul_sand: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('soul_sand') },
    soul_soil: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('soul_soil') },
    soul_lantern: { group: 'cutout', solid: false, shape: 'lantern', tiles: tileAll('soul_lantern'), light: [11, 0.36, 0.90, 1.0] },
    soul_torch: { group: 'cutout', solid: false, shape: 'torch', tiles: tileAll('soul_torch'), light: [10, 0.36, 0.90, 1.0] },
    soul_wall_torch: { group: 'cutout', solid: false, shape: 'wall_torch', tiles: tileAll('soul_torch'), light: [10, 0.36, 0.90, 1.0] },
    fire: { group: 'cutout', solid: false, shape: 'fire', tiles: tileAll('fire_0'), light: [15, 1.0, 0.62, 0.24] },
    soul_fire: { group: 'cutout', solid: false, shape: 'fire', tiles: tileAll('soul_fire_0'), light: [10, 0.34, 0.90, 1.0] },
    soul_campfire: { group: 'cutout', solid: false, shape: 'campfire', tiles: tileTopBotSide('soul_campfire_log_lit', 'campfire_log', 'campfire_log'), litLogTile: 'soul_campfire_log_lit', flameTile: 'soul_campfire_fire', light: [11, 0.34, 0.90, 1.0] },
    nether_wart_block: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('nether_wart_block') },
    warped_wart_block: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('warped_wart_block') },
    shroomlight: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('shroomlight'), light: [15, 1.0, 0.78, 0.42] },
    warped_nylium: { group: 'opaque', solid: true, shape: 'cube', tiles: tileTopBotSide('warped_nylium', 'netherrack', 'warped_nylium_side') },
    warped_stem: { group: 'opaque', solid: true, shape: 'cube', tiles: tileTopBotSide('warped_stem_top', 'warped_stem_top', 'warped_stem'), rotatableAxis: true },
    warped_planks: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('warped_planks') },
    warped_fungus: { group: 'cutout', solid: false, shape: 'cross', tiles: tileAll('warped_fungus') },
    warped_roots: { group: 'cutout', solid: false, shape: 'cross', tiles: tileAll('warped_roots') },
    twisting_vines: { group: 'cutout', solid: false, shape: 'cross', tiles: tileAll('twisting_vines') },
    twisting_vines_plant: { group: 'cutout', solid: false, shape: 'cross', tiles: tileAll('twisting_vines_plant') },
    crimson_nylium: { group: 'opaque', solid: true, shape: 'cube', tiles: tileTopBotSide('crimson_nylium', 'netherrack', 'crimson_nylium_side') },
    crimson_stem: { group: 'opaque', solid: true, shape: 'cube', tiles: tileTopBotSide('crimson_stem_top', 'crimson_stem_top', 'crimson_stem'), rotatableAxis: true },
    crimson_planks: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('crimson_planks') },
    crimson_fungus: { group: 'cutout', solid: false, shape: 'cross', tiles: tileAll('crimson_fungus') },
    crimson_roots: { group: 'cutout', solid: false, shape: 'cross', tiles: tileAll('crimson_roots') },
    bone_block: { group: 'opaque', solid: true, shape: 'cube', tiles: tileTopBotSide('bone_block_top', 'bone_block_top', 'bone_block_side'), rotatableAxis: true },

    // —— 末地主岛 / 末地城与末地船 / 末地要塞 ——
    spawner: { group: 'cutout', solid: false, shape: 'cube', tiles: tileAll('spawner'), light: [6, 1.0, 0.56, 0.24] },
    end_portal_frame: { group: 'opaque', solid: false, aoOpaque: true, shape: 'end_portal_frame', tiles: tileTopBotSide('end_portal_frame_top', 'end_stone', 'end_portal_frame_side'), light: [4, 0.35, 0.88, 0.78] },
    end_stone: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('end_stone') },
    end_stone_bricks: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('end_stone_bricks') },
    end_stone_brick_stairs: { group: 'opaque', solid: false, aoOpaque: true, shape: 'stairs', tiles: tileAll('end_stone_bricks') },
    end_stone_brick_slab: { group: 'opaque', solid: false, shape: 'slab', tiles: tileAll('end_stone_bricks') },
    end_stone_brick_wall: { group: 'opaque', solid: false, shape: 'wall', tiles: tileAll('end_stone_bricks') },
    purpur_block: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('purpur_block') },
    purpur_pillar: { group: 'opaque', solid: true, shape: 'cube', tiles: tileTopBotSide('purpur_pillar_top', 'purpur_pillar_top', 'purpur_pillar'), rotatableAxis: true },
    purpur_stairs: { group: 'opaque', solid: false, aoOpaque: true, shape: 'stairs', tiles: tileAll('purpur_block') },
    purpur_slab: { group: 'opaque', solid: false, shape: 'slab', tiles: tileAll('purpur_block') },
    end_rod: { group: 'cutout', solid: false, shape: 'end_rod', tiles: tileAll('end_rod'), light: [14, 1.0, 0.94, 0.88] },
    magenta_stained_glass: { group: 'translucent', solid: false, shape: 'cube', tiles: tileAll('magenta_stained_glass') },
    chorus_plant: { group: 'opaque', solid: false, shape: 'chorus', tiles: tileAll('chorus_plant') },
    chorus_flower: { group: 'opaque', solid: false, shape: 'cube', tiles: tileAll('chorus_flower'), light: [5, 0.88, 0.72, 1.0] },
    chorus_flower_dead: { group: 'opaque', solid: false, shape: 'cube', tiles: tileAll('chorus_flower_dead') },
    dragon_egg: { group: 'opaque', solid: false, shape: 'dragon_egg', tiles: tileAll('dragon_egg'), light: [6, 0.72, 0.36, 1.0] },

    // —— 栅栏、玻璃、门窗与内饰 ——
    oak_fence: { group: 'opaque', solid: false, shape: 'fence', tiles: tileAll('oak_planks') },
    spruce_fence: { group: 'opaque', solid: false, shape: 'fence', tiles: tileAll('spruce_planks') },
    oak_fence_gate: { group: 'opaque', solid: false, shape: 'fence_gate', tiles: tileAll('oak_planks') },
    cobblestone_wall: { group: 'opaque', solid: false, shape: 'wall', tiles: tileAll('cobblestone') },
    glass: { group: 'translucent', solid: false, shape: 'cube', tiles: tileAll('glass') },
    glass_pane: { group: 'translucent', solid: false, shape: 'pane', tiles: tileTopBotSide('glass_pane_top', 'glass_pane_top', 'glass') },
    iron_bars: { group: 'cutout', solid: false, shape: 'pane', tiles: tileAll('iron_bars') },
    oak_door: { group: 'cutout', solid: false, shape: 'door', tiles: tileTopBotSide('oak_planks', 'oak_planks', 'oak_door_bottom'), topTile: 'oak_door_top' },
    spruce_door: { group: 'cutout', solid: false, shape: 'door', tiles: tileTopBotSide('spruce_planks', 'spruce_planks', 'spruce_door_bottom'), topTile: 'spruce_door_top' },
    oak_trapdoor: { group: 'cutout', solid: false, shape: 'trapdoor', tiles: tileAll('oak_trapdoor') },
    spruce_trapdoor: { group: 'cutout', solid: false, shape: 'trapdoor', tiles: tileAll('spruce_trapdoor') },
    crafting_table: { group: 'opaque', solid: true, shape: 'cube', tiles: tileFront('crafting_table_top', 'oak_planks', 'crafting_table_front', 'crafting_table_side') },
    furnace: { group: 'opaque', solid: true, shape: 'cube', tiles: tileFront('furnace_top', 'furnace_top', 'furnace_front', 'furnace_side') },
    furnace_lit: { group: 'opaque', solid: true, shape: 'cube', tiles: tileFront('furnace_top', 'furnace_top', 'furnace_front_on', 'furnace_side'), light: [13, 1.0, 0.68, 0.34] },
    bookshelf: { group: 'opaque', solid: true, shape: 'cube', tiles: tileTopBotSide('oak_planks', 'oak_planks', 'bookshelf') },
    barrel: { group: 'opaque', solid: true, shape: 'cube', tiles: tileTopBotSide('barrel_top', 'barrel_bottom', 'barrel_side') },
    hay_block: { group: 'opaque', solid: true, shape: 'cube', tiles: tileTopBotSide('hay_block_top', 'hay_block_top', 'hay_block_side'), rotatableAxis: true },
    hopper: { group: 'opaque', solid: false, shape: 'hopper', tiles: tileTopBotSide('hopper_top', 'hopper_outside', 'hopper_outside') },
    composter: { group: 'opaque', solid: false, aoOpaque: true, shape: 'composter', tiles: tileTopBotSide('composter_compost', 'composter_bottom', 'composter_side') },
    bee_nest: { group: 'opaque', solid: true, shape: 'cube', tiles: tileFront('bee_nest_top', 'bee_nest_top', 'bee_nest_front', 'bee_nest_side') },
    yellow_bed: { group: 'opaque', solid: false, shape: 'bed', tiles: tileTopBotSide('yellow_wool', 'oak_planks', 'yellow_wool') },
    white_bed: { group: 'opaque', solid: false, shape: 'bed', tiles: tileTopBotSide('white_wool', 'oak_planks', 'white_wool') },
    red_bed: { group: 'opaque', solid: false, shape: 'bed', tiles: tileTopBotSide('red_wool', 'oak_planks', 'red_wool') },
    white_wool: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('white_wool') },
    red_wool: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('red_wool') },
    yellow_wool: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('yellow_wool') },
    oak_pressure_plate: { group: 'opaque', solid: false, shape: 'plate', tiles: tileAll('oak_planks') },

    // —— 照明、矿井轨道与篝火 ——
    torch: { group: 'cutout', solid: false, shape: 'torch', tiles: tileAll('torch'), light: [14, 1.0, 0.78, 0.44] },
    wall_torch: { group: 'cutout', solid: false, shape: 'wall_torch', tiles: tileAll('torch'), light: [14, 1.0, 0.78, 0.44] },
    lantern: { group: 'cutout', solid: false, shape: 'lantern', tiles: tileAll('lantern'), light: [15, 1.0, 0.80, 0.46] },
    chain: { group: 'cutout', solid: false, shape: 'chain', tiles: tileAll('chain') },
    rail: { group: 'cutout', solid: false, shape: 'rail', tiles: tileAll('rail') },
    rail_corner: { group: 'cutout', solid: false, shape: 'rail', tiles: tileAll('rail_corner') },
    cobweb: { group: 'cutout', solid: false, shape: 'cross', tiles: tileAll('cobweb') },
    campfire: { group: 'cutout', solid: false, shape: 'campfire', tiles: tileTopBotSide('campfire_log_lit', 'campfire_log', 'campfire_log'), litLogTile: 'campfire_log_lit', flameTile: 'campfire_fire', light: [15, 1.0, 0.66, 0.30] },
    glowstone: { group: 'opaque', solid: true, shape: 'cube', tiles: tileAll('glowstone'), light: [15, 1.0, 0.90, 0.66] },
    ladder: { group: 'cutout', solid: false, shape: 'ladder', tiles: tileAll('ladder') },

    // —— 植被、作物与流体 ——
    sweet_berry_bush: { group: 'cutout', solid: false, shape: 'berry', tiles: tileAll('oak_leaves') },
    pink_petals: { group: 'cutout', solid: false, shape: 'ground_cover', tiles: tileAll('pink_petals') },
    leaf_litter: { group: 'cutout', solid: false, shape: 'ground_cover', tiles: tileAll('leaf_litter') },
    wildflowers: { group: 'cutout', solid: false, shape: 'ground_cover', tiles: tileAll('wildflowers') },
    big_dripleaf: { group: 'opaque', solid: false, shape: 'dripleaf', tiles: tileAll('moss_block') },
    wheat: { group: 'cutout', solid: false, shape: 'crop', tiles: tileAll('wheat_stage7') },
    short_grass: { group: 'cutout', solid: false, shape: 'cross', tiles: tileAll('short_grass') },
    tall_grass: { group: 'cutout', solid: false, shape: 'tall_cross', tiles: tileTopBotSide('tall_grass_top', 'tall_grass_bottom', 'tall_grass_bottom') },
    fern: { group: 'cutout', solid: false, shape: 'cross', tiles: tileAll('fern') },
    large_fern: { group: 'cutout', solid: false, shape: 'tall_cross', tiles: tileTopBotSide('large_fern_top', 'large_fern_bottom', 'large_fern_bottom') },
    poppy: { group: 'cutout', solid: false, shape: 'cross', tiles: tileAll('poppy') },
    dandelion: { group: 'cutout', solid: false, shape: 'cross', tiles: tileAll('dandelion') },
    cornflower: { group: 'cutout', solid: false, shape: 'cross', tiles: tileAll('cornflower') },
    oxeye_daisy: { group: 'cutout', solid: false, shape: 'cross', tiles: tileAll('oxeye_daisy') },
    red_mushroom: { group: 'cutout', solid: false, shape: 'cross', tiles: tileAll('red_mushroom') },
    brown_mushroom: { group: 'cutout', solid: false, shape: 'cross', tiles: tileAll('brown_mushroom') },
    sugar_cane: { group: 'cutout', solid: false, shape: 'cross', tiles: tileAll('sugar_cane') },
    lily_pad: { group: 'cutout', solid: false, shape: 'lily_pad', tiles: tileAll('lily_pad') },
    water: { group: 'water', solid: false, shape: 'water', tiles: tileAll('water_still') },
    lava: { group: 'opaque', solid: false, shape: 'water', tiles: tileAll('lava_still'), light: [15, 1.0, 0.45, 0.14] },
    azalea_leaves: { group: 'cutout', solid: false, aoOpaque: true, shape: 'cube', tiles: tileAll('azalea_leaves') },
});

const ROT_FACING_CW = { north: 'east', east: 'south', south: 'west', west: 'north' };

function rotateFacing(facing, steps) {
    let f = facing;
    for (let i = 0; i < (steps & 3); i++) {
        f = ROT_FACING_CW[f] || f;
    }
    return f;
}

function rotateAxis(axis, steps) {
    if ((steps & 1) === 0) return axis;
    if (axis === 'x') return 'z';
    if (axis === 'z') return 'x';
    return axis;
}

/**
 * 确定性微缩体素世界容器（默认 18×18×18 区块切片）
 */
export class VoxelWorld {
    constructor(sizeX = 18, sizeY = 18, sizeZ = 18) {
        this.sizeX = sizeX;
        this.sizeY = sizeY;
        this.sizeZ = sizeZ;
        this.cells = new Array(sizeX * sizeY * sizeZ).fill(null);
    }

    inBounds(x, y, z) {
        return x >= 0 && y >= 0 && z >= 0 && x < this.sizeX && y < this.sizeY && z < this.sizeZ;
    }

    _idx(x, y, z) {
        return (y * this.sizeZ + z) * this.sizeX + x;
    }

    get(x, y, z) {
        if (!this.inBounds(x, y, z)) return null;
        return this.cells[this._idx(x, y, z)];
    }

    set(x, y, z, id, props = null) {
        const ix = Math.round(x);
        const iy = Math.round(y);
        const iz = Math.round(z);
        if (!this.inBounds(ix, iy, iz)) return;
        if (!id || id === 'air') {
            this.cells[this._idx(ix, iy, iz)] = null;
            return;
        }
        this.cells[this._idx(ix, iy, iz)] = props ? { id, p: { ...props } } : { id, p: null };
    }

    fill(x0, y0, z0, x1, y1, z1, id, props = null) {
        const ax = Math.min(x0, x1); const bx = Math.max(x0, x1);
        const ay = Math.min(y0, y1); const by = Math.max(y0, y1);
        const az = Math.min(z0, z1); const bz = Math.max(z0, z1);
        for (let y = ay; y <= by; y++) {
            for (let z = az; z <= bz; z++) {
                for (let x = ax; x <= bx; x++) {
                    this.set(x, y, z, id, props);
                }
            }
        }
    }

    isSolid(x, y, z) {
        const c = this.get(x, y, z);
        if (!c) return false;
        const d = BLOCK_DEFS[c.id];
        return Boolean(d && d.solid);
    }

    isAoOpaque(x, y, z) {
        const c = this.get(x, y, z);
        if (!c) return false;
        const d = BLOCK_DEFS[c.id];
        return Boolean(d && (d.solid || d.aoOpaque));
    }

    /**
     * 放置编译自原版 `.nbt` 的结构蓝图，自动执行 0/90/180/270° 旋转、朝向换算与地基落地加固
     */
    stampNBT(blueprint, ox, oy, oz, rotY = 0, opts = {}) {
        if (!blueprint || !Array.isArray(blueprint.blocks)) return;
        const [sx, _sy, sz] = blueprint.size;
        const steps = ((rotY % 4) + 4) % 4;
        const palette = blueprint.palette;
        const supportId = opts.supportBlock || 'cobblestone';
        const skipIds = new Set(opts.skipIds || []);

        const footprint = new Map();

        for (let i = 0; i < blueprint.blocks.length; i++) {
            const [bx, by, bz, stateIdx] = blueprint.blocks[i];
            const entry = palette[stateIdx];
            if (!entry || skipIds.has(entry.id) || !BLOCK_DEFS[entry.id]) continue;

            let rx = bx;
            let rz = bz;
            if (steps === 1) { rx = sz - 1 - bz; rz = bx; }
            else if (steps === 2) { rx = sx - 1 - bx; rz = sz - 1 - bz; }
            else if (steps === 3) { rx = bz; rz = sx - 1 - bx; }

            const wx = ox + rx;
            const wy = oy + by;
            const wz = oz + rz;

            const props = entry.p ? { ...entry.p } : null;
            if (props) {
                if (props.facing) props.facing = rotateFacing(props.facing, steps);
                if (props.axis) props.axis = rotateAxis(props.axis, steps);
                if (props.open !== undefined) props.open = props.open === true || props.open === 'true';
                if (props.hanging !== undefined) props.hanging = props.hanging === true || props.hanging === 'true';
                if (props.level !== undefined) {
                    const lv = Number(props.level);
                    if (Number.isFinite(lv)) {
                        if (lv >= 8) {
                            props.falling = true;
                            props.level = lv - 8;
                        } else {
                            props.level = lv;
                        }
                    }
                }
                if (props.age !== undefined && entry.id === 'wheat') {
                    props.stage = Math.max(1, Math.min(7, Number(props.age) || 7));
                }
            }
            if (typeof opts.filter === 'function' && !opts.filter(wx, wy, wz, entry.id, props)) continue;
            this.set(wx, wy, wz, entry.id, props);

            if (by === 0 && BLOCK_DEFS[entry.id].solid) {
                footprint.set(`${wx},${wz}`, wy);
            }
        }

        // 地基自动向下延伸直至触及实心岩土层，彻底杜绝建筑浮空
        if (opts.extendFoundation !== false) {
            for (const [k, baseY] of footprint.entries()) {
                const [fx, fz] = k.split(',').map(Number);
                for (let y = baseY - 1; y >= 1; y--) {
                    if (this.isSolid(fx, y, fz)) break;
                    this.set(fx, y, fz, supportId);
                }
            }
        }
    }

    /**
     * 按原版树型结构比例放置微缩橡树 / 云杉 / 白桦 / 樱花树
     */
    placeTree(kind, x, y, z, opts = {}) {
        const logId = kind === 'spruce' ? 'spruce_log'
            : kind === 'birch' ? 'birch_log'
                : kind === 'cherry' ? 'cherry_log' : 'oak_log';
        const leafId = kind === 'spruce' ? 'spruce_leaves'
            : kind === 'birch' ? 'birch_leaves'
                : kind === 'cherry' ? 'cherry_leaves' : 'oak_leaves';

        const trunkH = opts.height || (kind === 'spruce' ? 6 : 4);
        // 树干落地校验：脚下换泥土（原版树干下方必为泥土而非草）
        if (this.inBounds(x, y - 1, z)) this.set(x, y - 1, z, 'dirt');
        for (let ty = 0; ty < trunkH; ty++) {
            this.set(x, y + ty, z, logId, { axis: 'y' });
        }

        const top = y + trunkH;
        // 各层连着主干或侧枝。空格才落叶，避免相邻树冠穿进建筑。
        const crown = (cx, cy, cz, radius, tint) => {
            for (let dx = -radius; dx <= radius; dx++) {
                for (let dz = -radius; dz <= radius; dz++) {
                    const dist = Math.hypot(dx, dz);
                    if (dist > radius + 0.32 || this.get(cx + dx, cy, cz + dz)) continue;
                    this.set(cx + dx, cy, cz + dz, leafId, { tint });
                }
            }
        };

        if (kind === 'spruce') {
            // 老云杉保留下垂的宽裙枝，松形变种高干窄冠。
            const layers = opts.pine ? [1, 2, 1, 0, 0] : [2, 1, 2, 1, 1, 0];
            const firstY = Math.max(y + 1, top + 2 - layers.length);
            for (let i = 0; i < layers.length; i++) {
                const tint = opts.pine ? [0.92, 1.62, 1.96] : [0.68, 1.13, 1.54];
                crown(x, firstY + i, z, layers[i], tint);
            }
            if (!opts.pine) {
                for (const [dx, dz] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) {
                    crown(x + dx, firstY - 1, z + dz, 0, [0.51, 0.80, 1.08]);
                }
            }
        } else if (kind === 'cherry') {
            // 花枝先横向伸展再上挑，分成高低错落的伞冠。
            const dir = opts.lean || 1;
            const fork = top - 3;
            for (const [dx, dz, rise] of [[2 * dir, 0, 1], [0, 2, 0]]) {
                const bx = x + dx;
                const bz = z + dz;
                this.fill(x, fork, z, bx, fork, bz, logId, { axis: dx ? 'x' : 'z' });
                this.fill(bx, fork, bz, bx, fork + rise + 1, bz, logId);
                crown(bx, fork + rise + 1, bz, 2, [1.0, 0.54, 0.75]);
                crown(bx, fork + rise + 2, bz, 1, [1.0, 0.8, 0.94]);
                crown(bx + dir, fork + rise, bz + 1, 0, [0.97, 0.44, 0.7]);
            }
            crown(x, top - 1, z, 2, [1, 0.71, 0.82]);
            crown(x, top, z, dir < 0 ? 1 : 2, [1, 0.91, 1]);
        } else if (kind === 'birch') {
            crown(x, top - 3, z, 1, [0.86, 0.94, 0.78]);
            crown(x, top - 2, z, 2, [0.98, 1.08, 0.88]);
            crown(x, top - 1, z, 1, [1.13, 1.18, 0.92]);
            crown(x, top, z, 1, [1.22, 1.25, 1.02]);
            crown(x, top + 1, z, 0, [1.22, 1.25, 1.02]);
        } else {
            const tint = opts.tint || [1, 1, 1];
            crown(x, top - 2, z, 2, tint);
            crown(x, top - 1, z, 2, tint);
            crown(x, top, z, 1, tint);
            crown(x + 1, top - 1, z + 1, 1, tint);
        }

        if (opts.beeNest) {
            const dir = opts.beeNestFacing || 'south';
            const bx = x + (dir === 'east' ? 1 : dir === 'west' ? -1 : 0);
            const bz = z + (dir === 'south' ? 1 : dir === 'north' ? -1 : 0);
            this.set(bx, top - 3, bz, 'bee_nest', { facing: dir });
        }
    }

    /**
     * 结构与生态合法性校验器（用于开发期和单元测试自动抓出悬空火把/悬空花草/未知方块）
     */
    validate() {
        const issues = [];
        let blockCount = 0;
        let lightSources = 0;
        for (let y = 0; y < this.sizeY; y++) {
            for (let z = 0; z < this.sizeZ; z++) {
                for (let x = 0; x < this.sizeX; x++) {
                    const c = this.get(x, y, z);
                    if (!c) continue;
                    blockCount++;
                    const def = BLOCK_DEFS[c.id];
                    if (!def) {
                        issues.push(`Unknown block "${c.id}" at (${x},${y},${z})`);
                        continue;
                    }
                    if (def.light) lightSources++;
                    if (c.id === 'torch' || c.id === 'soul_torch') {
                        const below = this.get(x, y - 1, z);
                        if (!below || (!BLOCK_DEFS[below.id]?.solid && BLOCK_DEFS[below.id]?.shape !== 'fence' && BLOCK_DEFS[below.id]?.shape !== 'wall')) {
                            issues.push(`Floating ${c.id} at (${x},${y},${z})`);
                        }
                    } else if (c.id === 'wall_torch' || c.id === 'soul_wall_torch') {
                        const f = c.p?.facing || 'north';
                        const ax = x + (f === 'east' ? -1 : f === 'west' ? 1 : 0);
                        const az = z + (f === 'south' ? -1 : f === 'north' ? 1 : 0);
                        if (!this.isSolid(ax, y, az)) {
                            issues.push(`Floating ${c.id} (${f}) at (${x},${y},${z})`);
                        }
                    } else if (c.id === 'poppy' || c.id === 'dandelion' || c.id === 'cornflower' || c.id === 'oxeye_daisy' || c.id === 'short_grass') {
                        const below = this.get(x, y - 1, z);
                        const okSoil = below && (below.id === 'grass_block' || below.id === 'taiga_grass_block' || below.id === 'dirt' || below.id === 'coarse_dirt' || below.id === 'podzol' || below.id === 'moss_block');
                        if (!okSoil) {
                            issues.push(`Invalid soil for ${c.id} at (${x},${y},${z})`);
                        }
                    } else if (c.id === 'water' && !c.p?.falling && !(c.p?.level >= 1)) {
                        // 水体蔓延合法性校验：静水源方块不得紧邻内部平地空气而不蔓延（玻璃切面外缘与瀑布落水口除外）
                        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                            const nx = x + dx;
                            const nz = z + dz;
                            if (!this.inBounds(nx, y, nz)) continue;
                            const nb = this.get(nx, y, nz);
                            if (nb) continue;
                            // 若空位正下方是实心平地（而非坠落瀑布口），则静水在原版中必然向此蔓延！
                            if (this.isSolid(nx, y - 1, nz)) {
                                issues.push(`Uncontained water source at (${x},${y},${z}) next to open floor (${nx},${y},${nz})`);
                                break;
                            }
                        }
                    } else if (c.id === 'wheat') {
                        const below = this.get(x, y - 1, z);
                        if (!below || below.id !== 'farmland') {
                            issues.push(`Wheat not on farmland at (${x},${y},${z})`);
                        }
                    } else if (c.id === 'rail' || c.id === 'rail_corner') {
                        if (!this.isSolid(x, y - 1, z)) {
                            issues.push(`Floating rail at (${x},${y},${z})`);
                        }
                    } else if (c.id === 'cobweb') {
                        // 蛛网至少应贴靠 2 个实心方块/栅栏/木梁，杜绝凭空悬浮
                        let anchors = 0;
                        for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
                            const nb = this.get(x + dx, y + dy, z + dz);
                            if (nb && (BLOCK_DEFS[nb.id]?.solid || BLOCK_DEFS[nb.id]?.shape === 'fence' || BLOCK_DEFS[nb.id]?.shape === 'wall')) {
                                anchors++;
                            }
                        }
                        if (anchors < 2) {
                            issues.push(`Floating cobweb at (${x},${y},${z}) (anchors=${anchors})`);
                        }
                    }
                }
            }
        }
        return { ok: issues.length === 0, issues, stats: { blockCount, lightSources } };
    }
}

/* ============================================================
 * 3D BFS 真 RGB 多色体素光照场与间接混色传播
 * （暖橙炉火/灯笼 + 青蓝钻石矿 + 绯红红石 + 紫晶漫反射 + 清泉青绿焦散混色）
 * ============================================================ */
function computeVoxelLightField(world, undergroundMode) {
    const { sizeX, sizeY, sizeZ } = world;
    const total = sizeX * sizeY * sizeZ;
    const lightR = new Float32Array(total);
    const lightG = new Float32Array(total);
    const lightB = new Float32Array(total);
    const skyL = new Float32Array(total);

    // 1. 垂直天光投射（地表场景中让阴影背光面泛起清透天蓝色，与阳光/暖灯自然混色！）
    if (!undergroundMode) {
        for (let z = 0; z < sizeZ; z++) {
            for (let x = 0; x < sizeX; x++) {
                let sky = 1.0;
                for (let y = sizeY - 1; y >= 0; y--) {
                    const c = world.get(x, y, z);
                    const idx = world._idx(x, y, z);
                    if (c && BLOCK_DEFS[c.id]?.solid) {
                        sky *= 0.12;
                    } else if (c && BLOCK_DEFS[c.id]?.aoOpaque) {
                        sky *= 0.72;
                    }
                    skyL[idx] = sky;
                }
            }
        }
    }

    // 2. 多色体素光源 + 柔和生态漫反射色溢（水面青碧光斑、草地柔绿反光）
    const queue = [];
    const inQueue = new Uint8Array(total);
    const seed = (x, y, z, r, g, b) => {
        if (!world.inBounds(x, y, z)) return;
        const idx = world._idx(x, y, z);
        // 先对齐光场的存储精度，避免把写回后没有变化的值反复入队。
        r = Math.fround(r);
        g = Math.fround(g);
        b = Math.fround(b);
        let changed = false;
        if (r > lightR[idx]) { lightR[idx] = r; changed = true; }
        if (g > lightG[idx]) { lightG[idx] = g; changed = true; }
        if (b > lightB[idx]) { lightB[idx] = b; changed = true; }
        if (changed && !inQueue[idx]) {
            inQueue[idx] = 1;
            queue.push(x, y, z);
        }
    };

    for (let y = 0; y < sizeY; y++) {
        for (let z = 0; z < sizeZ; z++) {
            for (let x = 0; x < sizeX; x++) {
                const c = world.get(x, y, z);
                if (!c) continue;
                const def = BLOCK_DEFS[c.id];
                if (def && def.light) {
                    const [lvl, r, g, b] = def.light;
                    const s = lvl / 15;
                    seed(x, y, z, s * r, s * g, s * b);
                } else if (c.id === 'water') {
                    // 碧水向紧邻河岸/水底投射淡淡的青绿水光混色
                    seed(x, y, z, 0.06, 0.24, 0.28);
                } else if (!undergroundMode && (c.id === 'grass_block' || c.id === 'taiga_grass_block' || c.id === 'moss_block') && !world.isSolid(x, y + 1, z)) {
                    // 清新草地向上方邻近建筑底座溢出极轻的青翠漫反射
                    seed(x, y + 1, z, 0.05, 0.14, 0.07);
                }
            }
        }
    }

    // 3. 3D 6 邻域 RGB 多色衰减传播（暖光与冷光自然叠加混色）
    const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    let head = 0;
    while (head < queue.length) {
        const x = queue[head++];
        const y = queue[head++];
        const z = queue[head++];
        const idx = world._idx(x, y, z);
        inQueue[idx] = 0;
        const nr = lightR[idx] * 0.78 - 0.03;
        const ng = lightG[idx] * 0.78 - 0.03;
        const nb = lightB[idx] * 0.78 - 0.03;
        if (nr <= 0.01 && ng <= 0.01 && nb <= 0.01) continue;

        for (let d = 0; d < 6; d++) {
            const nx = x + dirs[d][0];
            const ny = y + dirs[d][1];
            const nz = z + dirs[d][2];
            if (!world.inBounds(nx, ny, nz)) continue;
            const nc = world.get(nx, ny, nz);
            if (nc && BLOCK_DEFS[nc.id]?.solid) continue;
            seed(nx, ny, nz, Math.max(0, nr), Math.max(0, ng), Math.max(0, nb));
        }
    }

    return { lightR, lightG, lightB, skyL };
}

/* ============================================================
 * 分桶几何构建器（自动完成 4 角平滑 AO + 各向异性翻转 + RGB 混色烘焙）
 * ============================================================ */
function createBucket() {
    return { pos: [], norm: [], uv: [], col: [], idx: [] };
}

const AO_CURVE = [1.0, 0.82, 0.65, 0.48];

function sampleAO(world, x, y, z, nx, ny, nz, ux, uy, uz, vx, vy, vz) {
    const s1 = world.isAoOpaque(x + nx + ux, y + ny + uy, z + nz + uz) ? 1 : 0;
    const s2 = world.isAoOpaque(x + nx + vx, y + ny + vy, z + nz + vz) ? 1 : 0;
    if (s1 && s2) return AO_CURVE[3];
    const cr = world.isAoOpaque(x + nx + ux + vx, y + ny + uy + vy, z + nz + uz + vz) ? 1 : 0;
    return AO_CURVE[s1 + s2 + cr];
}

function sampleBlockLightRGB(world, lightField, x, y, z, undergroundMode) {
    let lr, lg, lb, sky;

    if (world.inBounds(x, y, z)) {
        const idx = world._idx(x, y, z);
        lr = lightField.lightR[idx];
        lg = lightField.lightG[idx];
        lb = lightField.lightB[idx];
        sky = lightField.skyL[idx];
    } else if (!undergroundMode) {
        return [0.98, 1.00, 1.02];
    } else {
        // 地下区块外切面：取邻近区块内多色光照并保留通透冷靛蓝岩层基底
        const cx = clamp(x, 0, world.sizeX - 1);
        const cy = clamp(y, 0, world.sizeY - 1);
        const cz = clamp(z, 0, world.sizeZ - 1);
        const idx = world._idx(cx, cy, cz);
        lr = lightField.lightR[idx] * 0.52;
        lg = lightField.lightG[idx] * 0.52;
        lb = lightField.lightB[idx] * 0.52;
        return [
            clamp(0.62 + lr * 0.52, 0.52, 1.15),
            clamp(0.64 + lg * 0.52, 0.54, 1.15),
            clamp(0.72 + lb * 0.56, 0.58, 1.18),
        ];
    }

    if (undergroundMode) {
        // 地底清透蓝紫底色 + 真实 RGB 暖橙/青钻/紫晶/绯红混色叠加
        return [
            clamp(0.38 + Math.pow(lr, 0.92) * 0.88, 0.30, 1.26),
            clamp(0.41 + Math.pow(lg, 0.92) * 0.84, 0.32, 1.22),
            clamp(0.52 + Math.pow(lb, 0.92) * 0.90, 0.38, 1.28),
        ];
    }

    // 地表清新双色温混色：受天光面明朗清透、背阴凹角泛清澈冷蓝、近灯/近炉面温柔融出暖橙杏金！
    const ambR = 0.76 + sky * 0.22;
    const ambG = 0.84 + sky * 0.16;
    const ambB = 0.94 + sky * 0.08;
    return [
        clamp(ambR + lr * 0.44, 0.64, 1.24),
        clamp(ambG + lg * 0.36, 0.70, 1.20),
        clamp(ambB + lb * 0.34, 0.74, 1.24),
    ];
}

// 6 个标准面的方向微明暗系数（模仿 Minecraft 经典立体对比）
const FACE_SHADE = {
    top: 1.00,
    bottom: 0.62,
    north: 0.84,
    south: 0.88,
    east: 0.78,
    west: 0.80,
};

function pushQuad(bucket, v0, v1, v2, v3, n, uvs, cols, flipDiag = false) {
    const base = bucket.pos.length / 3;
    const verts = [v0, v1, v2, v3];
    for (let i = 0; i < 4; i++) {
        bucket.pos.push(verts[i][0], verts[i][1], verts[i][2]);
        bucket.norm.push(n[0], n[1], n[2]);
        bucket.uv.push(uvs[i][0], uvs[i][1]);
        bucket.col.push(cols[i][0], cols[i][1], cols[i][2]);
    }
    if (flipDiag) {
        bucket.idx.push(base, base + 1, base + 3, base + 1, base + 2, base + 3);
    } else {
        bucket.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
}

function subUV(rect, a0, a1, b0, b1) {
    const du = rect.u1 - rect.u0;
    const dv = rect.v1 - rect.v0;
    const u0 = rect.u0 + du * a0;
    const u1 = rect.u0 + du * a1;
    const v0 = rect.v0 + dv * b0;
    const v1 = rect.v0 + dv * b1;
    return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
}

function resolveCubeTiles(def, props) {
    const t = def.tiles;
    if (def.rotatableAxis && props?.axis && props.axis !== 'y') {
        if (props.axis === 'x') {
            return { top: t.north, bottom: t.north, north: t.north, south: t.north, east: t.top, west: t.top };
        }
        return { top: t.north, bottom: t.north, north: t.top, south: t.top, east: t.north, west: t.north };
    }
    if (props?.facing && t.north !== t.south) {
        const front = t.north;
        const side = t.south;
        const out = { top: t.top, bottom: t.bottom, north: side, south: side, east: side, west: side };
        if (out[props.facing] !== undefined) out[props.facing] = front;
        return out;
    }
    return t;
}

/**
 * 通用子盒发射器（供半砖、楼梯、栅栏、门、火把、灯笼、篝火等非立方体共享）
 * 盒坐标范围在局部 [0..1]³，自动按比例裁剪像素 UV，零拉伸！
 */
function emitBox(bucket, wx, wy, wz, x0, y0, z0, x1, y1, z1, tiles, lightRgb, aoFactor = 1.0, skipFaces = null, topTurns = 0) {
    const px0 = wx + x0; const px1 = wx + x1;
    const py0 = wy + y0; const py1 = wy + y1;
    const pz0 = wz + z0; const pz1 = wz + z1;

    const mkCol = (face) => {
        const s = FACE_SHADE[face] * aoFactor;
        const c = [lightRgb[0] * s, lightRgb[1] * s, lightRgb[2] * s];
        return [c, c, c, c];
    };

    if (!skipFaces?.top) {
        const r = getTileRect(tiles.top);
        const uv = subUV(r, x0, x1, 1 - z1, 1 - z0);
        if (topTurns) uv.push(...uv.splice(0, topTurns));
        pushQuad(bucket, [px0, py1, pz1], [px1, py1, pz1], [px1, py1, pz0], [px0, py1, pz0], [0, 1, 0], uv, mkCol('top'));
    }
    if (!skipFaces?.bottom) {
        const r = getTileRect(tiles.bottom);
        pushQuad(bucket, [px0, py0, pz0], [px1, py0, pz0], [px1, py0, pz1], [px0, py0, pz1], [0, -1, 0], subUV(r, x0, x1, z0, z1), mkCol('bottom'));
    }
    if (!skipFaces?.south) {
        const r = getTileRect(tiles.south);
        pushQuad(bucket, [px0, py0, pz1], [px1, py0, pz1], [px1, py1, pz1], [px0, py1, pz1], [0, 0, 1], subUV(r, x0, x1, y0, y1), mkCol('south'));
    }
    if (!skipFaces?.north) {
        const r = getTileRect(tiles.north);
        pushQuad(bucket, [px1, py0, pz0], [px0, py0, pz0], [px0, py1, pz0], [px1, py1, pz0], [0, 0, -1], subUV(r, 1 - x1, 1 - x0, y0, y1), mkCol('north'));
    }
    if (!skipFaces?.east) {
        const r = getTileRect(tiles.east);
        pushQuad(bucket, [px1, py0, pz1], [px1, py0, pz0], [px1, py1, pz0], [px1, py1, pz1], [1, 0, 0], subUV(r, 1 - z1, 1 - z0, y0, y1), mkCol('east'));
    }
    if (!skipFaces?.west) {
        const r = getTileRect(tiles.west);
        pushQuad(bucket, [px0, py0, pz0], [px0, py0, pz1], [px0, py1, pz1], [px0, py1, pz0], [-1, 0, 0], subUV(r, z0, z1, y0, y1), mkCol('west'));
    }
}

/** 交叉双面片（花草/藤蔓/蛛网/篝火火焰/紫水晶晶簇），支持 6 朝向生长 */
function emitCross(bucket, wx, wy, wz, tileName, lightRgb, facing = 'up', scale = 1.0) {
    const r = getTileRect(tileName);
    const uvs = [[r.u0, r.v0], [r.u1, r.v0], [r.u1, r.v1], [r.u0, r.v1]];
    const c = [lightRgb[0] * 0.94, lightRgb[1] * 0.94, lightRgb[2] * 0.94];
    const cols = [c, c, c, c];
    const m = 0.5 - 0.38 * scale;
    const M = 0.5 + 0.38 * scale;
    const h = 1.0 * scale;

    // 根据朝向旋转局部坐标（让紫水晶簇垂直于任意洞壁生长！）
    const xform = (lx, ly, lz) => {
        const cx = lx - 0.5;
        const cz = lz - 0.5;
        if (facing === 'down') return [wx + 0.5 + cx, wy + 1.0 - ly, wz + 0.5 - cz];
        if (facing === 'north') return [wx + 0.5 + cx, wz ? wy + 0.5 + cz : wy + 0.5 + cz, wz + 1.0 - ly];
        if (facing === 'south') return [wx + 0.5 - cx, wy + 0.5 + cz, wz + ly];
        if (facing === 'east') return [wx + ly, wy + 0.5 + cz, wz + 0.5 + cx];
        if (facing === 'west') return [wx + 1.0 - ly, wy + 0.5 + cz, wz + 0.5 - cx];
        return [wx + lx, wy + ly, wz + lz];
    };

    const planes = [
        [[m, 0, m], [M, 0, M], [M, h, M], [m, h, m], [0.707, 0.2, -0.707]],
        [[M, 0, m], [m, 0, M], [m, h, M], [M, h, m], [0.707, 0.2, 0.707]],
    ];
    for (const [p0, p1, p2, p3, n] of planes) {
        const v0 = xform(p0[0], p0[1], p0[2]);
        const v1 = xform(p1[0], p1[1], p1[2]);
        const v2 = xform(p2[0], p2[1], p2[2]);
        const v3 = xform(p3[0], p3[1], p3[2]);
        // voxel_cutout 材质本身为 DoubleSide：单面即可双向可见，避免同平面双面重合产生 Z-fighting 闪烁
        pushQuad(bucket, v0, v1, v2, v3, n, uvs, cols);
    }
}

/** 完整立方体（含严格邻格剔除 + 4 角平滑 AO + 各向异性翻转） */
function emitCubeWithAO(bucket, world, lightField, x, y, z, def, props, undergroundMode) {
    const tiles = resolveCubeTiles(def, props);
    const selfId = world.get(x, y, z)?.id;
    const isLeaf = def.group === 'cutout' && def.aoOpaque;
    const isGlass = selfId === 'glass';

    const shouldCull = (nx, ny, nz) => {
        const nb = world.get(nx, ny, nz);
        if (!nb) return false;
        const nd = BLOCK_DEFS[nb.id];
        if (!nd) return false;
        if (isGlass && nb.id === 'glass') return true;
        if (isLeaf) return nd.solid;
        return nd.solid;
    };

    const faces = [
        {
            key: 'top', n: [0, 1, 0],
            v: [[x, y + 1, z + 1], [x + 1, y + 1, z + 1], [x + 1, y + 1, z], [x, y + 1, z]],
            u: [[-1, 0, 0], [1, 0, 0], [1, 0, 0], [-1, 0, 0]],
            w: [[0, 0, 1], [0, 0, 1], [0, 0, -1], [0, 0, -1]],
        },
        {
            key: 'bottom', n: [0, -1, 0],
            v: [[x, y, z], [x + 1, y, z], [x + 1, y, z + 1], [x, y, z + 1]],
            u: [[-1, 0, 0], [1, 0, 0], [1, 0, 0], [-1, 0, 0]],
            w: [[0, 0, -1], [0, 0, -1], [0, 0, 1], [0, 0, 1]],
        },
        {
            key: 'south', n: [0, 0, 1],
            v: [[x, y, z + 1], [x + 1, y, z + 1], [x + 1, y + 1, z + 1], [x, y + 1, z + 1]],
            u: [[-1, 0, 0], [1, 0, 0], [1, 0, 0], [-1, 0, 0]],
            w: [[0, -1, 0], [0, -1, 0], [0, 1, 0], [0, 1, 0]],
        },
        {
            key: 'north', n: [0, 0, -1],
            v: [[x + 1, y, z], [x, y, z], [x, y + 1, z], [x + 1, y + 1, z]],
            u: [[1, 0, 0], [-1, 0, 0], [-1, 0, 0], [1, 0, 0]],
            w: [[0, -1, 0], [0, -1, 0], [0, 1, 0], [0, 1, 0]],
        },
        {
            key: 'east', n: [1, 0, 0],
            v: [[x + 1, y, z + 1], [x + 1, y, z], [x + 1, y + 1, z], [x + 1, y + 1, z + 1]],
            u: [[0, 0, 1], [0, 0, -1], [0, 0, -1], [0, 0, 1]],
            w: [[0, -1, 0], [0, -1, 0], [0, 1, 0], [0, 1, 0]],
        },
        {
            key: 'west', n: [-1, 0, 0],
            v: [[x, y, z], [x, y, z + 1], [x, y + 1, z + 1], [x, y + 1, z]],
            u: [[0, 0, -1], [0, 0, 1], [0, 0, 1], [0, 0, -1]],
            w: [[0, -1, 0], [0, -1, 0], [0, 1, 0], [0, 1, 0]],
        },
    ];

    for (let fi = 0; fi < faces.length; fi++) {
        const f = faces[fi];
        const nx = x + f.n[0];
        const ny = y + f.n[1];
        const nz = z + f.n[2];
        if (shouldCull(nx, ny, nz)) continue;

        const rect = getTileRect(tiles[f.key]);
        const uvs = [[rect.u0, rect.v0], [rect.u1, rect.v0], [rect.u1, rect.v1], [rect.u0, rect.v1]];
        const lr = sampleBlockLightRGB(world, lightField, nx, ny, nz, undergroundMode);
        if (props?.tint) {
            for (let i = 0; i < 3; i++) lr[i] *= props.tint[i];
        }
        const shade = FACE_SHADE[f.key];
        const aos = [0, 0, 0, 0];
        const cols = [];
        for (let ci = 0; ci < 4; ci++) {
            const ao = sampleAO(world, x, y, z, f.n[0], f.n[1], f.n[2], f.u[ci][0], f.u[ci][1], f.u[ci][2], f.w[ci][0], f.w[ci][1], f.w[ci][2]);
            aos[ci] = ao;
            const m = shade * ao;
            cols.push([lr[0] * m, lr[1] * m, lr[2] * m]);
        }
        const flip = (aos[0] + aos[2]) < (aos[1] + aos[3]);
        pushQuad(bucket, f.v[0], f.v[1], f.v[2], f.v[3], f.n, uvs, cols, flip);
    }
}

// 林下植物和岩缝菌丛沿用方块批次，局部坐标按 16 像素网格摆放。
function emitUnderstory(bucket, x, y, z, def, props, light) {
    const box = (cx, bottom, cz, width, height, depth, tiles, tint) => {
        const color = light.map((v, i) => v * tint[i]);
        emitBox(bucket, x, y, z,
            (cx - width / 2) / 16, bottom / 16, (cz - depth / 2) / 16,
            (cx + width / 2) / 16, (bottom + height) / 16, (cz + depth / 2) / 16,
            tiles, color);
    };
    const flip = props?.flip;
    if (def.shape === 'berry') {
        const height = flip ? 11 : 14;
        box(8, 0, 8, 14, height, 14, def.tiles, [0.84, 1.18, 1.5]);
        for (const [cx, cz] of [[15, 6], [5, 15], [12, 15], [1, 10]]) {
            box(cx, height - 3 - cx % 4, cz, 2, 3, 2, WHITE_WOOL, [1.8, 0.032, 0.055]);
        }
    } else if (def.shape === 'petals') {
        for (const [cx, cz, size] of [[4, 5, 4], [12, 10, 5], [5, 13, 3]]) {
            box(flip ? 16 - cx : cx, 0, cz, size, 0.45, size, WHITE_WOOL, [1.45, 0.44, 0.75]);
        }
    } else if (def.shape === 'dripleaf') {
        const h = flip ? 9 : 15;
        box(8, 0, 8, 2, h, 2, def.tiles, [0.58, 1.9, 1.35]);
        box(8, h - 1, 8, 14, 2, 10, def.tiles, [0.62, 2.6, 1.8]);
        box(flip ? 5 : 11, h - 1, 14, 6, 2, 2, def.tiles, [0.75, 2.3, 1.8]);
    }
}

function emitStairs(bucket, x, y, z, def, props, lightRgb) {
    const facing = props?.facing || 'north';
    const isTop = props?.half === 'top';
    const shape = props?.shape || 'straight';
    const t = def.tiles;

    // 底层（或倒置顶层）整块半砖
    if (isTop) emitBox(bucket, x, y, z, 0, 0.5, 0, 1, 1, 1, t, lightRgb, 0.94);
    else emitBox(bucket, x, y, z, 0, 0, 0, 1, 0.5, 1, t, lightRgb, 0.94);

    // 阶梯凸起块（y 范围）
    const sy0 = isTop ? 0 : 0.5;
    const sy1 = isTop ? 0.5 : 1.0;

    // 4 个象限网格（[0]=NW, [1]=NE, [2]=SW, [3]=SE），按 facing + inner/outer shape 精准拼出无缝内外转角！
    const quads = [
        [0, 0, 0.5, 0.5],     // NW (x0,z0,x1,z1)
        [0.5, 0, 1, 0.5],     // NE
        [0, 0.5, 0.5, 1],     // SW
        [0.5, 0.5, 1, 1],     // SE
    ];
    const active = [false, false, false, false];
    if (facing === 'north') { active[0] = true; active[1] = true; }
    else if (facing === 'south') { active[2] = true; active[3] = true; }
    else if (facing === 'east') { active[1] = true; active[3] = true; }
    else if (facing === 'west') { active[0] = true; active[2] = true; }

    if (shape === 'outer_left') {
        if (facing === 'north') active[1] = false;
        else if (facing === 'south') active[2] = false;
        else if (facing === 'east') active[3] = false;
        else if (facing === 'west') active[0] = false;
    } else if (shape === 'outer_right') {
        if (facing === 'north') active[0] = false;
        else if (facing === 'south') active[3] = false;
        else if (facing === 'east') active[1] = false;
        else if (facing === 'west') active[2] = false;
    } else if (shape === 'inner_left') {
        if (facing === 'north') active[2] = true;
        else if (facing === 'south') active[1] = true;
        else if (facing === 'east') active[0] = true;
        else if (facing === 'west') active[3] = true;
    } else if (shape === 'inner_right') {
        if (facing === 'north') active[3] = true;
        else if (facing === 'south') active[0] = true;
        else if (facing === 'east') active[2] = true;
        else if (facing === 'west') active[1] = true;
    }

    for (let qi = 0; qi < 4; qi++) {
        if (!active[qi]) continue;
        const [qx0, qz0, qx1, qz1] = quads[qi];
        emitBox(bucket, x, y, z, qx0, sy0, qz0, qx1, sy1, qz1, t, lightRgb, 0.96);
    }
}

function canFenceConnect(world, x, y, z) {
    const c = world.get(x, y, z);
    if (!c) return false;
    const d = BLOCK_DEFS[c.id];
    if (!d) return false;
    return d.solid || d.shape === 'fence' || d.shape === 'fence_gate' || d.shape === 'wall';
}

function canPaneConnect(world, x, y, z) {
    const c = world.get(x, y, z);
    if (!c) return false;
    const d = BLOCK_DEFS[c.id];
    if (!d) return false;
    return d.solid || d.shape === 'pane';
}

function emitTorch(bucket, x, y, z, def, props, isWall) {
    // 火把自带满暖亮，绝不被周边阴暗压黑
    const lit = [1.22, 1.16, 1.02];
    const r = getTileRect(def.tiles.north);
    const uvs = [[r.u0 + (r.u1 - r.u0) * (7 / 16), r.v0], [r.u0 + (r.u1 - r.u0) * (9 / 16), r.v0], [r.u0 + (r.u1 - r.u0) * (9 / 16), r.v0 + (r.v1 - r.v0) * (10 / 16)], [r.u0 + (r.u1 - r.u0) * (7 / 16), r.v0 + (r.v1 - r.v0) * (10 / 16)]];
    if (!isWall) {
        emitBox(bucket, x, y, z, 7 / 16, 0, 7 / 16, 9 / 16, 10 / 16, 9 / 16, def.tiles, lit, 1.0);
        return;
    }
    // 壁挂斜插火把（按 facing 朝外倾斜 22°）
    const f = props?.facing || 'north';
    const ox = f === 'east' ? -0.24 : f === 'west' ? 0.24 : 0;
    const oz = f === 'south' ? -0.24 : f === 'north' ? 0.24 : 0;
    const tx = f === 'east' ? 0.20 : f === 'west' ? -0.20 : 0;
    const tz = f === 'south' ? 0.20 : f === 'north' ? -0.20 : 0;
    const bx = x + 0.5 + ox;
    const bz = z + 0.5 + oz;
    const by = y + 0.22;
    const ty = y + 0.78;
    const hw = 1 / 16;
    const c = [lit[0], lit[1], lit[2]];
    const cols = [c, c, c, c];
    // 4 侧面斜柱
    pushQuad(bucket, [bx - hw, by, bz + hw], [bx + hw, by, bz + hw], [bx + tx + hw, ty, bz + tz + hw], [bx + tx - hw, ty, bz + tz + hw], [0, 0.3, 1], uvs, cols);
    pushQuad(bucket, [bx + hw, by, bz - hw], [bx - hw, by, bz - hw], [bx + tx - hw, ty, bz + tz - hw], [bx + tx + hw, ty, bz + tz - hw], [0, 0.3, -1], uvs, cols);
    pushQuad(bucket, [bx + hw, by, bz + hw], [bx + hw, by, bz - hw], [bx + tx + hw, ty, bz + tz - hw], [bx + tx + hw, ty, bz + tz + hw], [1, 0.3, 0], uvs, cols);
    pushQuad(bucket, [bx - hw, by, bz - hw], [bx - hw, by, bz + hw], [bx + tx - hw, ty, bz + tz + hw], [bx + tx - hw, ty, bz + tz - hw], [-1, 0.3, 0], uvs, cols);
    // 火焰顶面
    const topUv = subUV(r, 7 / 16, 9 / 16, 8 / 16, 10 / 16);
    pushQuad(bucket, [bx + tx - hw, ty, bz + tz + hw], [bx + tx + hw, ty, bz + tz + hw], [bx + tx + hw, ty, bz + tz - hw], [bx + tx - hw, ty, bz + tz - hw], [0, 1, 0], topUv, cols);
}

/**
 * 将整个 VoxelWorld 编译为 3 个分桶原始几何缓冲（opaque / cutout / translucent）
 * 并将世界水平居中至 X/Z = 0（Y 从 0 向上生长），方便玻璃龛底座对齐。
 */
export function compileVoxelWorldBuffers(world, opts = {}) {
    const undergroundMode = Boolean(opts.underground);
    const lightField = computeVoxelLightField(world, undergroundMode);
    const buckets = {
        opaque: createBucket(),
        cutout: createBucket(),
        translucent: createBucket(),
        water: createBucket(),
        flame: createBucket(),
    };

    // 真实原版 8 帧像素动画火焰（篝火/灵魂篝火/普通火/灵魂火均走独立动态着色器，彻底告别静态贴图！）
    const emitAnimatedFlame = (x, y, z, kindIdx, col, hScale = 1.0) => {
        const fb = buckets.flame;
        const pad = 0.08;
        const x0 = x + pad; const x1 = x + 1 - pad;
        const z0 = z + pad; const z1 = z + 1 - pad;
        const y0 = y; const y1 = y + hScale;
        const phase = (((x * 37 + y * 17 + z * 53) & 255) / 255);
        const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
        const cols = [col, col, col, col];
        pushQuad(fb, [x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0], [kindIdx, phase, 1], uvs, cols);
        pushQuad(fb, [x0, y0, z1], [x1, y0, z0], [x1, y1, z0], [x0, y1, z1], [kindIdx, phase, -1], uvs, cols);
    };

    const { sizeX, sizeY, sizeZ } = world;
    const waterCells = new Uint8Array(sizeX * sizeY * sizeZ * 4);
    for (let y = 0; y < sizeY; y++) {
        for (let z = 0; z < sizeZ; z++) {
            for (let x = 0; x < sizeX; x++) {
                const cell = world.get(x, y, z);
                if (!cell) continue;
                const def = BLOCK_DEFS[cell.id];
                if (!def) continue;
                const b = buckets[def.group] || buckets.opaque;
                const p = cell.p;
                const lr = sampleBlockLightRGB(world, lightField, x, y, z, undergroundMode);

                storeWaterCell(waterCells, world, x, y, z, def, lr);
                switch (def.shape) {
                    case 'cube':
                        emitCubeWithAO(b, world, lightField, x, y, z, def, p, undergroundMode);
                        break;
                    case 'path':
                        emitBox(b, x, y, z, 0, 0, 0, 1, 15 / 16, 1, def.tiles, lr, 0.94);
                        break;
                    case 'slab': {
                        const top = p?.half === 'top';
                        emitBox(b, x, y, z, 0, top ? 0.5 : 0, 0, 1, top ? 1 : 0.5, 1, def.tiles, lr, 0.94);
                        break;
                    }
                    case 'stairs':
                        emitStairs(b, x, y, z, def, p, lr);
                        break;
                    case 'fence': {
                        emitBox(b, x, y, z, 6 / 16, 0, 6 / 16, 10 / 16, 1, 10 / 16, def.tiles, lr, 0.94);
                        if (canFenceConnect(world, x, y, z - 1)) {
                            emitBox(b, x, y, z, 7 / 16, 12 / 16, 0, 9 / 16, 15 / 16, 6 / 16, def.tiles, lr, 0.92);
                            emitBox(b, x, y, z, 7 / 16, 6 / 16, 0, 9 / 16, 9 / 16, 6 / 16, def.tiles, lr, 0.92);
                        }
                        if (canFenceConnect(world, x, y, z + 1)) {
                            emitBox(b, x, y, z, 7 / 16, 12 / 16, 10 / 16, 9 / 16, 15 / 16, 1, def.tiles, lr, 0.92);
                            emitBox(b, x, y, z, 7 / 16, 6 / 16, 10 / 16, 9 / 16, 9 / 16, 1, def.tiles, lr, 0.92);
                        }
                        if (canFenceConnect(world, x - 1, y, z)) {
                            emitBox(b, x, y, z, 0, 12 / 16, 7 / 16, 6 / 16, 15 / 16, 9 / 16, def.tiles, lr, 0.92);
                            emitBox(b, x, y, z, 0, 6 / 16, 7 / 16, 6 / 16, 9 / 16, 9 / 16, def.tiles, lr, 0.92);
                        }
                        if (canFenceConnect(world, x + 1, y, z)) {
                            emitBox(b, x, y, z, 10 / 16, 12 / 16, 7 / 16, 1, 15 / 16, 9 / 16, def.tiles, lr, 0.92);
                            emitBox(b, x, y, z, 10 / 16, 6 / 16, 7 / 16, 1, 9 / 16, 9 / 16, def.tiles, lr, 0.92);
                        }
                        break;
                    }
                    case 'fence_gate': {
                        const ns = p?.facing === 'east' || p?.facing === 'west';
                        if (ns) {
                            emitBox(b, x, y, z, 7 / 16, 5 / 16, 0, 9 / 16, 16 / 16, 2 / 16, def.tiles, lr, 0.94);
                            emitBox(b, x, y, z, 7 / 16, 5 / 16, 14 / 16, 9 / 16, 16 / 16, 1, def.tiles, lr, 0.94);
                            emitBox(b, x, y, z, 7 / 16, 6 / 16, 2 / 16, 9 / 16, 15 / 16, 14 / 16, def.tiles, lr, 0.94);
                        } else {
                            emitBox(b, x, y, z, 0, 5 / 16, 7 / 16, 2 / 16, 16 / 16, 9 / 16, def.tiles, lr, 0.94);
                            emitBox(b, x, y, z, 14 / 16, 5 / 16, 7 / 16, 1, 16 / 16, 9 / 16, def.tiles, lr, 0.94);
                            emitBox(b, x, y, z, 2 / 16, 6 / 16, 7 / 16, 14 / 16, 15 / 16, 9 / 16, def.tiles, lr, 0.94);
                        }
                        break;
                    }
                    case 'wall': {
                        emitBox(b, x, y, z, 4 / 16, 0, 4 / 16, 12 / 16, 1, 12 / 16, def.tiles, lr, 0.92);
                        if (canFenceConnect(world, x, y, z - 1)) emitBox(b, x, y, z, 5 / 16, 0, 0, 11 / 16, 14 / 16, 4 / 16, def.tiles, lr, 0.9);
                        if (canFenceConnect(world, x, y, z + 1)) emitBox(b, x, y, z, 5 / 16, 0, 12 / 16, 11 / 16, 14 / 16, 1, def.tiles, lr, 0.9);
                        if (canFenceConnect(world, x - 1, y, z)) emitBox(b, x, y, z, 0, 0, 5 / 16, 4 / 16, 14 / 16, 11 / 16, def.tiles, lr, 0.9);
                        if (canFenceConnect(world, x + 1, y, z)) emitBox(b, x, y, z, 12 / 16, 0, 5 / 16, 1, 14 / 16, 11 / 16, def.tiles, lr, 0.9);
                        break;
                    }
                    case 'pane': {
                        if (cell.id === 'iron_bars') {
                            // 原版铁栏杆采用 0 厚度单面十字片（同 Mojang iron_bars_side.json），彻底杜绝 2px 双壁透明测试锯齿噪点！
                            const r = getTileRect('iron_bars');
                            const cN = canPaneConnect(world, x, y, z - 1);
                            const cS = canPaneConnect(world, x, y, z + 1);
                            const cW = canPaneConnect(world, x - 1, y, z);
                            const cE = canPaneConnect(world, x + 1, y, z);
                            const ic = [lr[0] * 0.90, lr[1] * 0.90, lr[2] * 0.92];
                            const icols = [ic, ic, ic, ic];
                            const uHalfL = [[r.u0, r.v0], [(r.u0 + r.u1) * 0.5, r.v0], [(r.u0 + r.u1) * 0.5, r.v1], [r.u0, r.v1]];
                            const uHalfR = [[(r.u0 + r.u1) * 0.5, r.v0], [r.u1, r.v0], [r.u1, r.v1], [(r.u0 + r.u1) * 0.5, r.v1]];
                            const uFull = [[r.u0, r.v0], [r.u1, r.v0], [r.u1, r.v1], [r.u0, r.v1]];
                            const anyConn = cN || cS || cW || cE;
                            if (!anyConn) {
                                pushQuad(b, [x + 7 / 16, y, z + 0.5], [x + 9 / 16, y, z + 0.5], [x + 9 / 16, y + 1, z + 0.5], [x + 7 / 16, y + 1, z + 0.5], [0, 0, 1], subUV(r, 7 / 16, 9 / 16, 0, 1), icols);
                                pushQuad(b, [x + 0.5, y, z + 7 / 16], [x + 0.5, y, z + 9 / 16], [x + 0.5, y + 1, z + 9 / 16], [x + 0.5, y + 1, z + 7 / 16], [1, 0, 0], subUV(r, 7 / 16, 9 / 16, 0, 1), icols);
                            } else {
                                if (cW && cE) {
                                    pushQuad(b, [x, y, z + 0.5], [x + 1, y, z + 0.5], [x + 1, y + 1, z + 0.5], [x, y + 1, z + 0.5], [0, 0, 1], uFull, icols);
                                } else {
                                    if (cW) pushQuad(b, [x, y, z + 0.5], [x + 0.5, y, z + 0.5], [x + 0.5, y + 1, z + 0.5], [x, y + 1, z + 0.5], [0, 0, 1], uHalfL, icols);
                                    if (cE) pushQuad(b, [x + 0.5, y, z + 0.5], [x + 1, y, z + 0.5], [x + 1, y + 1, z + 0.5], [x + 0.5, y + 1, z + 0.5], [0, 0, 1], uHalfR, icols);
                                }
                                if (cN && cS) {
                                    pushQuad(b, [x + 0.5, y, z], [x + 0.5, y, z + 1], [x + 0.5, y + 1, z + 1], [x + 0.5, y + 1, z], [1, 0, 0], uFull, icols);
                                } else {
                                    if (cN) pushQuad(b, [x + 0.5, y, z], [x + 0.5, y, z + 0.5], [x + 0.5, y + 1, z + 0.5], [x + 0.5, y + 1, z], [1, 0, 0], uHalfL, icols);
                                    if (cS) pushQuad(b, [x + 0.5, y, z + 0.5], [x + 0.5, y, z + 1], [x + 0.5, y + 1, z + 1], [x + 0.5, y + 1, z + 0.5], [1, 0, 0], uHalfR, icols);
                                }
                            }
                            break;
                        }
                        emitBox(b, x, y, z, 7 / 16, 0, 7 / 16, 9 / 16, 1, 9 / 16, def.tiles, lr, 0.95);
                        if (canPaneConnect(world, x, y, z - 1)) emitBox(b, x, y, z, 7 / 16, 0, 0, 9 / 16, 1, 7 / 16, def.tiles, lr, 0.95);
                        if (canPaneConnect(world, x, y, z + 1)) emitBox(b, x, y, z, 7 / 16, 0, 9 / 16, 9 / 16, 1, 1, def.tiles, lr, 0.95);
                        if (canPaneConnect(world, x - 1, y, z)) emitBox(b, x, y, z, 0, 0, 7 / 16, 7 / 16, 1, 9 / 16, def.tiles, lr, 0.95);
                        if (canPaneConnect(world, x + 1, y, z)) emitBox(b, x, y, z, 9 / 16, 0, 7 / 16, 1, 1, 9 / 16, def.tiles, lr, 0.95);
                        break;
                    }
                    case 'door': {
                        const f = p?.facing || 'north';
                        const isUpper = p?.half === 'upper';
                        const sideTile = isUpper && def.topTile ? def.topTile : def.tiles.north;
                        const dt = tileTopBotSide(def.tiles.top, def.tiles.bottom, sideTile);
                        if (f === 'north') emitBox(b, x, y, z, 0, 0, 13 / 16, 1, 1, 1, dt, lr, 0.94);
                        else if (f === 'south') emitBox(b, x, y, z, 0, 0, 0, 1, 1, 3 / 16, dt, lr, 0.94);
                        else if (f === 'east') emitBox(b, x, y, z, 0, 0, 0, 3 / 16, 1, 1, dt, lr, 0.94);
                        else emitBox(b, x, y, z, 13 / 16, 0, 0, 1, 1, 1, dt, lr, 0.94);
                        break;
                    }
                    case 'trapdoor': {
                        if (p?.open) {
                            const f = p?.facing || 'north';
                            if (f === 'north') emitBox(b, x, y, z, 0, 0, 13 / 16, 1, 1, 1, def.tiles, lr, 0.94);
                            else if (f === 'south') emitBox(b, x, y, z, 0, 0, 0, 1, 1, 3 / 16, def.tiles, lr, 0.94);
                            else if (f === 'east') emitBox(b, x, y, z, 0, 0, 0, 3 / 16, 1, 1, def.tiles, lr, 0.94);
                            else emitBox(b, x, y, z, 13 / 16, 0, 0, 1, 1, 1, def.tiles, lr, 0.94);
                        } else {
                            const top = p?.half === 'top';
                            emitBox(b, x, y, z, 0, top ? 13 / 16 : 0, 0, 1, top ? 1 : 3 / 16, 1, def.tiles, lr, 0.94);
                        }
                        break;
                    }
                    case 'torch':
                        emitTorch(b, x, y, z, def, p, false);
                        break;
                    case 'wall_torch':
                        emitTorch(b, x, y, z, def, p, true);
                        break;
                    case 'lantern': {
                        const hang = Boolean(p?.hanging);
                        const yOff = hang ? 2 / 16 : 0;
                        const isSoul = cell.id === 'soul_lantern';
                        const lit = isSoul ? [0.95, 1.18, 1.26] : [1.22, 1.15, 1.0];
                        const r = getTileRect(def.tiles.north);
                        // 精确映射原版 lantern.png 像素区：
                        //   主体侧面 [0..6, 2..9] -> v=[7/16..14/16]
                        //   主体顶/底暗铁 [0..6, 9..15] -> v=[1/16..7/16]
                        //   顶部锻铁小帽 [1..5, 0..2] -> v=[14/16..16/16]
                        //   站立灯顶部挂环 [11..14, 1..5] -> v=[11/16..15/16]
                        const sideUv = subUV(r, 0, 6 / 16, 7 / 16, 14 / 16);
                        const topUv = subUV(r, 0, 6 / 16, 1 / 16, 7 / 16);
                        const capSideUv = subUV(r, 1 / 16, 5 / 16, 14 / 16, 1.0);
                        const capTopUv = subUV(r, 1 / 16, 5 / 16, 2 / 16, 6 / 16);
                        const x0 = x + 5 / 16; const x1 = x + 11 / 16;
                        const z0 = z + 5 / 16; const z1 = z + 11 / 16;
                        const y0 = y + yOff; const y1 = y + yOff + 7 / 16;
                        const c = [lit[0], lit[1], lit[2]];
                        const cols = [c, c, c, c];
                        pushQuad(b, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], sideUv, cols);
                        pushQuad(b, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], sideUv, cols);
                        pushQuad(b, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], sideUv, cols);
                        pushQuad(b, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], sideUv, cols);
                        pushQuad(b, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], topUv, cols);
                        pushQuad(b, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], topUv, cols);

                        // 顶部锻铁帽（使用原版 lantern.png 顶盖暗铁，杜绝误用 iron_bars 与发黄光环！）
                        const cx0 = x + 6 / 16; const cx1 = x + 10 / 16;
                        const cz0 = z + 6 / 16; const cz1 = z + 10 / 16;
                        const cy0 = y + yOff + 7 / 16; const cy1 = y + yOff + 9 / 16;
                        const ic = [0.78, 0.80, 0.84];
                        const icols = [ic, ic, ic, ic];
                        pushQuad(b, [cx0, cy0, cz1], [cx1, cy0, cz1], [cx1, cy1, cz1], [cx0, cy1, cz1], [0, 0, 1], capSideUv, icols);
                        pushQuad(b, [cx1, cy0, cz0], [cx0, cy0, cz0], [cx0, cy1, cz0], [cx1, cy1, cz0], [0, 0, -1], capSideUv, icols);
                        pushQuad(b, [cx1, cy0, cz1], [cx1, cy0, cz0], [cx1, cy1, cz0], [cx1, cy1, cz1], [1, 0, 0], capSideUv, icols);
                        pushQuad(b, [cx0, cy0, cz0], [cx0, cy0, cz1], [cx0, cy1, cz1], [cx0, cy1, cz0], [-1, 0, 0], capSideUv, icols);
                        pushQuad(b, [cx0, cy1, cz1], [cx1, cy1, cz1], [cx1, cy1, cz0], [cx0, cy1, cz0], [0, 1, 0], capTopUv, icols);

                        const mx = x + 0.5; const mz = z + 0.5;
                        const halfW = 1.5 / 16;
                        const diag = halfW * 0.7071;
                        if (hang) {
                            // 悬挂灯笼上方使用原版 chain.png 双交叉 3px 锁链条带（u=[0..3/16] 与 [3/16..6/16]）
                            const cr = getTileRect('chain');
                            const cY0 = cy1;
                            const cY1 = y + 1.0;
                            const vSpan = clamp((cY1 - cY0), 0.1, 1.0);
                            const chUvA = subUV(cr, 0, 3 / 16, 1 - vSpan, 1);
                            const chUvB = subUV(cr, 3 / 16, 6 / 16, 1 - vSpan, 1);
                            pushQuad(b, [mx - diag, cY0, mz - diag], [mx + diag, cY0, mz + diag], [mx + diag, cY1, mz + diag], [mx - diag, cY1, mz - diag], [0.7, 0, -0.7], chUvA, icols);
                            pushQuad(b, [mx - diag, cY0, mz + diag], [mx + diag, cY0, mz - diag], [mx + diag, cY1, mz - diag], [mx - diag, cY1, mz + diag], [0.7, 0, 0.7], chUvB, icols);
                        } else {
                            // 站立灯笼顶部使用原版 lantern.png 3×4 锻铁提环（无发光！）
                            const ringUv = subUV(r, 11 / 16, 14 / 16, 11 / 16, 15 / 16);
                            const rY0 = cy1;
                            const rY1 = cy1 + 2.6 / 16;
                            pushQuad(b, [mx - diag, rY0, mz - diag], [mx + diag, rY0, mz + diag], [mx + diag, rY1, mz + diag], [mx - diag, rY1, mz - diag], [0.7, 0, -0.7], ringUv, icols);
                            pushQuad(b, [mx - diag, rY0, mz + diag], [mx + diag, rY0, mz - diag], [mx + diag, rY1, mz - diag], [mx - diag, rY1, mz + diag], [0.7, 0, 0.7], ringUv, icols);
                        }
                        break;
                    }
                    case 'chain': {
                        // 原版铁链模型：两条正交 3px 竖直条带精确裁剪 chain.png 的 [0..3] 与 [3..6] 像素列
                        const cr = getTileRect('chain');
                        const chUvA = subUV(cr, 0, 3 / 16, 0, 1);
                        const chUvB = subUV(cr, 3 / 16, 6 / 16, 0, 1);
                        const mx = x + 0.5; const mz = z + 0.5;
                        const diag = (1.5 / 16) * 0.7071;
                        const cc = [lr[0] * 0.92, lr[1] * 0.92, lr[2] * 0.94];
                        const ccols = [cc, cc, cc, cc];
                        pushQuad(b, [mx - diag, y, mz - diag], [mx + diag, y, mz + diag], [mx + diag, y + 1, mz + diag], [mx - diag, y + 1, mz - diag], [0.7, 0, -0.7], chUvA, ccols);
                        pushQuad(b, [mx - diag, y, mz + diag], [mx + diag, y, mz - diag], [mx + diag, y + 1, mz - diag], [mx - diag, y + 1, mz + diag], [0.7, 0, 0.7], chUvB, ccols);
                        break;
                    }
                    case 'composter': {
                        // 原版 3D 中空木桶堆肥桶：四面 2px 木框顶边 + 凹陷内壁 + 内部有机堆肥层（彻底消除顶部白边！）
                        const sideTiles = tileTopBotSide('oak_planks', 'composter_bottom', 'composter_side');
                        emitBox(b, x, y, z, 0, 0, 0, 1, 1, 2 / 16, sideTiles, lr, 0.94);
                        emitBox(b, x, y, z, 0, 0, 14 / 16, 1, 1, 1, sideTiles, lr, 0.94);
                        emitBox(b, x, y, z, 0, 0, 2 / 16, 2 / 16, 1, 14 / 16, sideTiles, lr, 0.94);
                        emitBox(b, x, y, z, 14 / 16, 0, 2 / 16, 1, 1, 14 / 16, sideTiles, lr, 0.94);
                        // 内部沉降堆肥块（高 12/16，顶部精确采样 composter_compost 中心 12×12 区域）
                        const cr = getTileRect('composter_compost');
                        const compUv = subUV(cr, 2 / 16, 14 / 16, 2 / 16, 14 / 16);
                        const cc = [lr[0] * 0.96, lr[1] * 0.96, lr[2] * 0.96];
                        pushQuad(b, [x + 2 / 16, y + 12 / 16, z + 14 / 16], [x + 14 / 16, y + 12 / 16, z + 14 / 16], [x + 14 / 16, y + 12 / 16, z + 2 / 16], [x + 2 / 16, y + 12 / 16, z + 2 / 16], [0, 1, 0], compUv, [cc, cc, cc, cc]);
                        emitBox(b, x, y, z, 2 / 16, 0, 2 / 16, 14 / 16, 2 / 16, 14 / 16, tileAll('composter_bottom'), lr, 0.9);
                        break;
                    }
                    case 'rail': {
                        const rect = getTileRect(def.tiles.top);
                        const rot = p?.facing === 'east' || p?.facing === 'west';
                        const uvs = rot
                            ? [[rect.u1, rect.v0], [rect.u1, rect.v1], [rect.u0, rect.v1], [rect.u0, rect.v0]]
                            : [[rect.u0, rect.v0], [rect.u1, rect.v0], [rect.u1, rect.v1], [rect.u0, rect.v1]];
                        const c = [lr[0] * 0.96, lr[1] * 0.96, lr[2] * 0.96];
                        pushQuad(b, [x, y + 0.06, z + 1], [x + 1, y + 0.06, z + 1], [x + 1, y + 0.06, z], [x, y + 0.06, z], [0, 1, 0], uvs, [c, c, c, c]);
                        break;
                    }
                    case 'campfire': {
                        // 严格复刻 Mojang template_campfire.json 5 盒原木/炭床 + 45° 双交叉火焰（彻底修复原木侧全红炭贴图 bug！）
                        const logR = getTileRect('campfire_log');
                        const litR = getTileRect(def.litLogTile || 'campfire_log_lit');
                        const logEndUv = subUV(logR, 0, 4 / 16, 8 / 16, 12 / 16);
                        const logSideUv = subUV(logR, 0, 1, 12 / 16, 1);
                        const logSideFlipUv = subUV(logR, 1, 0, 12 / 16, 1);
                        const logTopRotUv = [[logR.u0, logR.v1], [logR.u0, logR.v0 + (logR.v1 - logR.v0) * 12 / 16], [logR.u1, logR.v0 + (logR.v1 - logR.v0) * 12 / 16], [logR.u1, logR.v1]];
                        const litSideUv = subUV(litR, 0, 1, 12 / 16, 1);
                        const litInnerUv = subUV(litR, 0, 1, 11 / 16, 15 / 16);
                        const emberTopUv = subUV(litR, 0, 1, 2 / 16, 8 / 16);
                        const lc = [lr[0] * 0.96, lr[1] * 0.94, lr[2] * 0.92];
                        const lcols = [lc, lc, lc, lc];
                        const ec = cell.id === 'soul_campfire' ? [0.85, 1.18, 1.24] : [1.18, 1.06, 0.94];
                        const ecols = [ec, ec, ec, ec];
                        const drawLogBox = (x0, y0, z0, x1, y1, z1, faceUvs) => {
                            const px0 = x + x0; const px1 = x + x1;
                            const py0 = y + y0; const py1 = y + y1;
                            const pz0 = z + z0; const pz1 = z + z1;
                            if (faceUvs.top) pushQuad(b, [px0, py1, pz1], [px1, py1, pz1], [px1, py1, pz0], [px0, py1, pz0], [0, 1, 0], faceUvs.top[0], faceUvs.top[1]);
                            if (faceUvs.bottom) pushQuad(b, [px0, py0, pz0], [px1, py0, pz0], [px1, py0, pz1], [px0, py0, pz1], [0, -1, 0], faceUvs.bottom[0], faceUvs.bottom[1]);
                            if (faceUvs.south) pushQuad(b, [px0, py0, pz1], [px1, py0, pz1], [px1, py1, pz1], [px0, py1, pz1], [0, 0, 1], faceUvs.south[0], faceUvs.south[1]);
                            if (faceUvs.north) pushQuad(b, [px1, py0, pz0], [px0, py0, pz0], [px0, py1, pz0], [px1, py1, pz0], [0, 0, -1], faceUvs.north[0], faceUvs.north[1]);
                            if (faceUvs.east) pushQuad(b, [px1, py0, pz1], [px1, py0, pz0], [px1, py1, pz0], [px1, py1, pz1], [1, 0, 0], faceUvs.east[0], faceUvs.east[1]);
                            if (faceUvs.west) pushQuad(b, [px0, py0, pz0], [px0, py0, pz1], [px0, py1, pz1], [px0, py1, pz0], [-1, 0, 0], faceUvs.west[0], faceUvs.west[1]);
                        };
                        // 底层南北向 2 根原木（x=1..5 和 x=11..15，外侧树皮 + 内侧红炭）
                        drawLogBox(1 / 16, 0, 0, 5 / 16, 4 / 16, 1, {
                            north: [logEndUv, lcols], south: [logEndUv, lcols], west: [logSideFlipUv, lcols],
                            east: [litInnerUv, ecols], top: [logTopRotUv, lcols], bottom: [logTopRotUv, lcols],
                        });
                        drawLogBox(11 / 16, 0, 0, 15 / 16, 4 / 16, 1, {
                            north: [logEndUv, lcols], south: [logEndUv, lcols], east: [logSideUv, lcols],
                            west: [litInnerUv, ecols], top: [logTopRotUv, lcols], bottom: [logTopRotUv, lcols],
                        });
                        // 上层东西向 2 根原木（z=1..5 和 z=11..15，顶面树皮 + 端面木纹 + 侧面微炭）
                        drawLogBox(0, 3 / 16, 1 / 16, 1, 7 / 16, 5 / 16, {
                            east: [logEndUv, lcols], west: [logEndUv, lcols], north: [litSideUv, ecols],
                            south: [litSideUv, ecols], top: [logSideUv, lcols], bottom: [litSideUv, ecols],
                        });
                        drawLogBox(0, 3 / 16, 11 / 16, 1, 7 / 16, 15 / 16, {
                            east: [logEndUv, lcols], west: [logEndUv, lcols], north: [litSideUv, ecols],
                            south: [litSideUv, ecols], top: [logSideUv, lcols], bottom: [litSideUv, ecols],
                        });
                        // 中央底部红炭灰烬层（x=5..11, y=0..1, z=0..16）
                        pushQuad(b, [x + 5 / 16, y + 1 / 16, z + 1], [x + 11 / 16, y + 1 / 16, z + 1], [x + 11 / 16, y + 1 / 16, z], [x + 5 / 16, y + 1 / 16, z], [0, 1, 0], emberTopUv, ecols);
                        // 45° 双交叉动态 8 帧原版篝火火焰（精确落于炭床上 y+1/16，逐帧跳动 + 微幅摇曳！）
                        emitAnimatedFlame(x, y + 1 / 16, z, cell.id === 'soul_campfire' ? 1 : 0, cell.id === 'soul_campfire' ? [0.95, 1.24, 1.32] : [1.26, 1.15, 0.96], 1.0);
                        break;
                    }
                    case 'fire': {
                        const fc = cell.id === 'soul_fire' ? [0.92, 1.24, 1.32] : [1.26, 1.14, 0.94];
                        emitAnimatedFlame(x, y, z, cell.id === 'soul_fire' ? 3 : 2, fc, 1.0);
                        break;
                    }
                    case 'chest': {
                        emitBox(b, x, y, z, 1 / 16, 0, 1 / 16, 15 / 16, 14 / 16, 15 / 16, resolveCubeTiles(def, p), lr, 0.96);
                        break;
                    }
                    case 'bell': {
                        // 原版金色村庄摇钟：深木顶梁 + 倒梯形金钟体 + 钟口底座
                        emitBox(b, x, y, z, 0, 13 / 16, 7 / 16, 1, 15 / 16, 9 / 16, tileAll('stripped_oak_log'), lr, 0.92);
                        emitBox(b, x, y, z, 5 / 16, 5 / 16, 5 / 16, 11 / 16, 13 / 16, 11 / 16, def.tiles, [lr[0] * 1.08, lr[1] * 1.04, lr[2] * 0.92], 1.0);
                        emitBox(b, x, y, z, 4 / 16, 3 / 16, 4 / 16, 12 / 16, 5 / 16, 12 / 16, def.tiles, [lr[0] * 1.08, lr[1] * 1.04, lr[2] * 0.92], 0.96);
                        break;
                    }
                    case 'end_portal_frame': {
                        // 原版 13/16 高度末地传送门框架 + 可选顶部 3D 末影之眼
                        const turns = { north: 0, east: 1, south: 2, west: 3 }[p?.facing] || 0;
                        emitBox(b, x, y, z, 0, 0, 0, 1, 13 / 16, 1, def.tiles, lr, 0.96, null, turns);
                        if (p?.eye !== false) {
                            const eyeTiles = tileAll('end_portal_frame_eye');
                            emitBox(b, x, y, z, 4 / 16, 13 / 16, 4 / 16, 12 / 16, 1, 12 / 16, eyeTiles, [0.9, 0.97, 0.93], 1.0, { bottom: true }, turns);
                        }
                        break;
                    }
                    case 'end_rod': {
                        const f = p?.facing || 'up';
                        const baseTiles = tileAll('purpur_block');
                        const rodColor = [1.24, 1.20, 1.16];
                        if (f === 'down') {
                            emitBox(b, x, y, z, 6 / 16, 15 / 16, 6 / 16, 10 / 16, 1, 10 / 16, baseTiles, lr, 0.94);
                            emitBox(b, x, y, z, 7 / 16, 0, 7 / 16, 9 / 16, 15 / 16, 9 / 16, def.tiles, rodColor, 1.0);
                        } else if (f === 'north') {
                            emitBox(b, x, y, z, 6 / 16, 6 / 16, 15 / 16, 10 / 16, 10 / 16, 1, baseTiles, lr, 0.94);
                            emitBox(b, x, y, z, 7 / 16, 7 / 16, 0, 9 / 16, 9 / 16, 15 / 16, def.tiles, rodColor, 1.0);
                        } else if (f === 'south') {
                            emitBox(b, x, y, z, 6 / 16, 6 / 16, 0, 10 / 16, 10 / 16, 1 / 16, baseTiles, lr, 0.94);
                            emitBox(b, x, y, z, 7 / 16, 7 / 16, 1 / 16, 9 / 16, 9 / 16, 1, def.tiles, rodColor, 1.0);
                        } else if (f === 'east') {
                            emitBox(b, x, y, z, 0, 6 / 16, 6 / 16, 1 / 16, 10 / 16, 10 / 16, baseTiles, lr, 0.94);
                            emitBox(b, x, y, z, 1 / 16, 7 / 16, 7 / 16, 1, 9 / 16, 9 / 16, def.tiles, rodColor, 1.0);
                        } else if (f === 'west') {
                            emitBox(b, x, y, z, 15 / 16, 6 / 16, 6 / 16, 1, 10 / 16, 10 / 16, baseTiles, lr, 0.94);
                            emitBox(b, x, y, z, 0, 7 / 16, 7 / 16, 15 / 16, 9 / 16, 9 / 16, def.tiles, rodColor, 1.0);
                        } else {
                            emitBox(b, x, y, z, 6 / 16, 0, 6 / 16, 10 / 16, 1 / 16, 10 / 16, baseTiles, lr, 0.94);
                            emitBox(b, x, y, z, 7 / 16, 1 / 16, 7 / 16, 9 / 16, 1, 9 / 16, def.tiles, rodColor, 1.0);
                        }
                        break;
                    }
                    case 'chorus': {
                        emitBox(b, x, y, z, 4 / 16, 4 / 16, 4 / 16, 12 / 16, 12 / 16, 12 / 16, def.tiles, lr, 0.95);
                        const isCh = (nx, ny, nz) => {
                            const nb = world.get(nx, ny, nz);
                            return Boolean(nb && (nb.id === 'chorus_plant' || nb.id === 'chorus_flower' || nb.id === 'chorus_flower_dead' || nb.id === 'end_stone'));
                        };
                        if (isCh(x, y - 1, z)) emitBox(b, x, y, z, 4 / 16, 0, 4 / 16, 12 / 16, 4 / 16, 12 / 16, def.tiles, lr, 0.92);
                        if (isCh(x, y + 1, z)) emitBox(b, x, y, z, 4 / 16, 12 / 16, 4 / 16, 12 / 16, 1, 12 / 16, def.tiles, lr, 0.95);
                        if (isCh(x - 1, y, z)) emitBox(b, x, y, z, 0, 4 / 16, 4 / 16, 4 / 16, 12 / 16, 12 / 16, def.tiles, lr, 0.92);
                        if (isCh(x + 1, y, z)) emitBox(b, x, y, z, 12 / 16, 4 / 16, 4 / 16, 1, 12 / 16, 12 / 16, def.tiles, lr, 0.92);
                        if (isCh(x, y, z - 1)) emitBox(b, x, y, z, 4 / 16, 4 / 16, 0, 12 / 16, 12 / 16, 4 / 16, def.tiles, lr, 0.92);
                        if (isCh(x, y, z + 1)) emitBox(b, x, y, z, 4 / 16, 4 / 16, 12 / 16, 12 / 16, 12 / 16, 1, def.tiles, lr, 0.92);
                        break;
                    }
                    case 'dragon_egg': {
                        // 原版经典阶梯像素龙蛋几何（5 层同心收敛卵形）
                        const ec = [1.05, 0.94, 1.15];
                        emitBox(b, x, y, z, 3 / 16, 0, 3 / 16, 13 / 16, 3 / 16, 13 / 16, def.tiles, ec, 0.92);
                        emitBox(b, x, y, z, 2 / 16, 3 / 16, 2 / 16, 14 / 16, 8 / 16, 14 / 16, def.tiles, ec, 0.98);
                        emitBox(b, x, y, z, 3 / 16, 8 / 16, 3 / 16, 13 / 16, 11 / 16, 13 / 16, def.tiles, ec, 1.0);
                        emitBox(b, x, y, z, 4 / 16, 11 / 16, 4 / 16, 12 / 16, 14 / 16, 12 / 16, def.tiles, ec, 1.0);
                        emitBox(b, x, y, z, 5 / 16, 14 / 16, 5 / 16, 11 / 16, 16 / 16, 11 / 16, def.tiles, ec, 1.02);
                        break;
                    }
                    case 'bed':
                        emitBox(b, x, y, z, 0, 3 / 16, 0, 1, 9 / 16, 1, def.tiles, lr, 0.95);
                        emitBox(b, x, y, z, 0, 0, 0, 3 / 16, 3 / 16, 3 / 16, tileAll('oak_planks'), lr, 0.85);
                        emitBox(b, x, y, z, 13 / 16, 0, 13 / 16, 1, 3 / 16, 1, tileAll('oak_planks'), lr, 0.85);
                        break;
                    case 'plate':
                        emitBox(b, x, y, z, 1 / 16, 0, 1 / 16, 15 / 16, 1 / 16, 15 / 16, def.tiles, lr, 0.96);
                        break;
                    case 'lily_pad': {
                        // 荷叶紧贴下方水面高度（原版静水高 8/9≈0.889，波峰 +0.023；置于 y_water + 0.916 贴水零穿波！）
                        const below = world.get(x, y - 1, z);
                        const wy = below && below.id === 'water' ? y - 0.084 : y + 0.028;
                        const rect = getTileRect('lily_pad');
                        const rot = ((x * 7 + z * 13) & 3);
                        const corners = [[rect.u0, rect.v0], [rect.u1, rect.v0], [rect.u1, rect.v1], [rect.u0, rect.v1]];
                        const uvs = [corners[rot], corners[(rot + 1) & 3], corners[(rot + 2) & 3], corners[(rot + 3) & 3]];
                        const c = [lr[0] * 0.98, lr[1] * 1.02, lr[2] * 0.96];
                        pushQuad(b, [x, wy, z + 1], [x + 1, wy, z + 1], [x + 1, wy, z], [x, wy, z], [0, 1, 0], uvs, [c, c, c, c]);
                        break;
                    }
                    case 'ground_cover': {
                        // 原版 1 像素高地表薄层（樱花落英 / 针叶林枯叶 / 野花）：单面 DoubleSide 抬离地表 0.032，彻底消除微距离双面深度冲突闪烁
                        const below = world.get(x, y - 1, z);
                        const baseOff = below && below.id === 'dirt_path' ? -1 / 16 : 0;
                        const wy = y + baseOff + 0.032;
                        const rect = getTileRect(def.tiles.top);
                        const rot = ((x * 11 + z * 17 + (p?.flip ? 2 : 0)) & 3);
                        const corners = [[rect.u0, rect.v0], [rect.u1, rect.v0], [rect.u1, rect.v1], [rect.u0, rect.v1]];
                        const uvs = [corners[rot], corners[(rot + 1) & 3], corners[(rot + 2) & 3], corners[(rot + 3) & 3]];
                        const c = p?.tint ? lr.map((v, i) => v * p.tint[i]) : [lr[0] * 1.02, lr[1] * 1.02, lr[2] * 1.02];
                        pushQuad(b, [x, wy, z + 1], [x + 1, wy, z + 1], [x + 1, wy, z], [x, wy, z], [0, 1, 0], uvs, [c, c, c, c]);
                        break;
                    }
                    case 'hopper':
                        emitBox(b, x, y, z, 0, 10 / 16, 0, 1, 1, 1, def.tiles, lr, 0.92);
                        emitBox(b, x, y, z, 4 / 16, 4 / 16, 4 / 16, 12 / 16, 10 / 16, 12 / 16, def.tiles, lr, 0.88);
                        emitBox(b, x, y, z, 6 / 16, 0, 6 / 16, 10 / 16, 4 / 16, 10 / 16, def.tiles, lr, 0.85);
                        break;
                    case 'ladder': {
                        const f = p?.facing || 'north';
                        if (f === 'north') emitBox(b, x, y, z, 0, 0, 15 / 16, 1, 1, 1, def.tiles, lr, 0.94);
                        else if (f === 'south') emitBox(b, x, y, z, 0, 0, 0, 1, 1, 1 / 16, def.tiles, lr, 0.94);
                        else if (f === 'east') emitBox(b, x, y, z, 0, 0, 0, 1 / 16, 1, 1, def.tiles, lr, 0.94);
                        else emitBox(b, x, y, z, 15 / 16, 0, 0, 1, 1, 1, def.tiles, lr, 0.94);
                        break;
                    }
                    case 'crop': {
                        // 麦田原版井字四片排布（支持 stage 1/2/4/5/6/7 不同生长阶段与自然高低层次）
                        const stageMap = {
                            1: ['wheat_stage1', 0.42],
                            2: ['wheat_stage2', 0.54],
                            3: ['wheat_stage2', 0.60],
                            4: ['wheat_stage4', 0.70],
                            5: ['wheat_stage5', 0.78],
                            6: ['wheat_stage6', 0.86],
                            7: ['wheat_stage7', 0.94],
                        };
                        const [tileName, cropH] = stageMap[p?.stage] || [def.tiles.north, 0.94];
                        const r = getTileRect(tileName);
                        const uvs = [[r.u0, r.v0], [r.u1, r.v0], [r.u1, r.v1], [r.u0, r.v1]];
                        const c = [lr[0] * 0.96, lr[1] * 0.96, lr[2] * 0.96];
                        const cols = [c, c, c, c];
                        for (const off of [0.25, 0.75]) {
                            // voxel_cutout 已启用 DoubleSide：每排仅发射单面，杜绝麦穗同平面深度冲突闪烁
                            pushQuad(b, [x, y, z + off], [x + 1, y, z + off], [x + 1, y + cropH, z + off], [x, y + cropH, z + off], [0, 0, 1], uvs, cols);
                            pushQuad(b, [x + off, y, z], [x + off, y, z + 1], [x + off, y + cropH, z + 1], [x + off, y + cropH, z], [1, 0, 0], uvs, cols);
                        }
                        break;
                    }
                    case 'crystal': {
                        const boost = [clamp(lr[0] * 1.12, 0.55, 1.3), clamp(lr[1] * 0.96, 0.45, 1.2), clamp(lr[2] * 1.18, 0.65, 1.35)];
                        emitCross(b, x, y, z, def.tiles.north, boost, p?.facing || 'up', 1.0);
                        break;
                    }
                    case 'tall_cross': {
                        const tileName = p?.half === 'upper' ? def.tiles.top : def.tiles.bottom;
                        const scale = p?.scale ?? 1;
                        const dx = p?.dx ?? 0;
                        const dz = p?.dz ?? 0;
                        const color = p?.tint ? lr.map((c, i) => c * p.tint[i]) : lr;
                        emitCross(b, x + dx, y, z + dz, tileName, color, 'up', scale);
                        break;
                    }
                    case 'cross': {
                        const scale = p?.scale ?? 1;
                        const dx = p?.dx ?? 0;
                        const dz = p?.dz ?? 0;
                        const color = p?.tint ? lr.map((c, i) => c * p.tint[i]) : lr;
                        emitCross(b, x + dx, y, z + dz, def.tiles.north, color, p?.facing || 'up', scale);
                        break;
                    }
                    case 'berry':
                    case 'petals':
                    case 'dripleaf':
                        emitUnderstory(b, x, y, z, def, p, lr);
                        break;
                    case 'water': {
                        // 真 Minecraft LiquidBlockRenderer 四角液面高度插值 + 瀑布与水面无缝斜面焊接 + 侧壁同步波浪防分离！
                        const fluidId = cell.id;
                        const isLava = fluidId === 'lava';
                        const isBankContain = (nb) => {
                            if (!nb) return false;
                            const nd = BLOCK_DEFS[nb.id];
                            if (!nd) return false;
                            return Boolean(nd.solid || nd.shape === 'path' || nd.shape === 'stairs' || nd.shape === 'slab' || nd.shape === 'composter');
                        };
                        const cornerH = (vx, vz) => {
                            let sum = 0;
                            let wt = 0;
                            for (let dz = -1; dz <= 0; dz++) {
                                for (let dx = -1; dx <= 0; dx++) {
                                    const cx = vx + dx;
                                    const cz = vz + dz;
                                    if (!world.inBounds(cx, y, cz)) continue;
                                    const abv = world.get(cx, y + 1, cz);
                                    if (abv && abv.id === fluidId) return 1.0;
                                    const cur = world.get(cx, y, cz);
                                    if (cur && cur.id === fluidId) {
                                        // 只有上层水体才需要满高，露天落水口仍参与四角水位插值。
                                        const level = Number.isFinite(cur.p?.level) ? clamp(cur.p.level, 0, 7) : 0;
                                        const lvl = cur.p?.falling ? Math.max(1, level) : level;
                                        const fh = (8 - lvl) / 9;
                                        if (lvl === 0) {
                                            sum += fh * 10;
                                            wt += 10;
                                        } else {
                                            sum += fh;
                                            wt += 1;
                                        }
                                    } else if (!isBankContain(cur)) {
                                        wt += 1;
                                    }
                                }
                            }
                            return wt > 0 ? clamp(sum / wt, 0.10, 1.0) : 8 / 9;
                        };

                        const above = world.get(x, y + 1, z);
                        const hasAbove = Boolean(above && above.id === fluidId);
                        const h00 = hasAbove ? 1.0 : cornerH(x, z);
                        const h10 = hasAbove ? 1.0 : cornerH(x + 1, z);
                        const h01 = hasAbove ? 1.0 : cornerH(x, z + 1);
                        const h11 = hasAbove ? 1.0 : cornerH(x + 1, z + 1);

                        if (isLava) {
                            const maxH = Math.max(h00, h10, h01, h11);
                            const skip = {
                                top: Boolean(above && (above.id === fluidId || BLOCK_DEFS[above.id]?.solid)),
                                bottom: Boolean(world.get(x, y - 1, z) && (world.get(x, y - 1, z).id === fluidId || world.isSolid(x, y - 1, z))),
                                north: Boolean(world.get(x, y, z - 1) && (world.get(x, y, z - 1).id === fluidId || world.isSolid(x, y, z - 1))),
                                south: Boolean(world.get(x, y, z + 1) && (world.get(x, y, z + 1).id === fluidId || world.isSolid(x, y, z + 1))),
                                east: Boolean(world.get(x + 1, y, z) && (world.get(x + 1, y, z).id === fluidId || world.isSolid(x + 1, y, z))),
                                west: Boolean(world.get(x - 1, y, z) && (world.get(x - 1, y, z).id === fluidId || world.isSolid(x - 1, y, z))),
                            };
                            emitBox(b, x, y, z, 0, 0, 0, 1, maxH, 1, def.tiles, [1.22, 1.12, 1.0], 1.0, skip);
                            break;
                        }

                        const cornerWave = (vx, vz, hVal) => {
                            if (hVal >= 0.96 || hVal <= 0.84) return 0.0;
                            for (let dz = -1; dz <= 0; dz++) {
                                for (let dx = -1; dx <= 0; dx++) {
                                    const cx = vx + dx;
                                    const cz = vz + dz;
                                    if (!world.inBounds(cx, y, cz)) continue;
                                    const abv = world.get(cx, y + 1, cz);
                                    if (abv && abv.id === fluidId) return 0.0;
                                    const cur = world.get(cx, y, cz);
                                    if (cur && cur.id === fluidId && (cur.p?.falling || (cur.p?.level ?? 0) >= 1)) return 0.0;
                                }
                            }
                            return 1.0;
                        };
                        const w00 = hasAbove ? 0.0 : cornerWave(x, z, h00);
                        const w10 = hasAbove ? 0.0 : cornerWave(x + 1, z, h10);
                        const w01 = hasAbove ? 0.0 : cornerWave(x, z + 1, h01);
                        const w11 = hasAbove ? 0.0 : cornerWave(x + 1, z + 1, h11);

                        const interpH = (fx, fz) => (1 - fz) * ((1 - fx) * h00 + fx * h10) + fz * ((1 - fx) * h01 + fx * h11);
                        const interpW = (fx, fz) => (1 - fz) * ((1 - fx) * w00 + fx * w10) + fz * ((1 - fx) * w01 + fx * w11);

                        const skipTop = Boolean(above && (above.id === fluidId || BLOCK_DEFS[above.id]?.solid));
                        const topCol = [lr[0], lr[1], lr[2]];
                        const cols4 = [topCol, topCol, topCol, topCol];
                        const N = 4;
                        const step = 1 / N;
                        const flowFlag = p?.falling ? -1 : 0;

                        // 1. 顶面 4×4 细分网格（带真实斜面法线与四角连续焊接高度 + 波浪权重）
                        if (!skipTop) {
                            const dhx = ((h10 + h11) - (h00 + h01)) * 0.5;
                            const dhz = ((h01 + h11) - (h00 + h10)) * 0.5;
                            const nLen = Math.hypot(dhx, 1, dhz);
                            const topN = [-dhx / nLen, 1 / nLen, -dhz / nLen];
                            for (let gz = 0; gz < N; gz++) {
                                for (let gx = 0; gx < N; gx++) {
                                    const fx0 = gx * step; const fx1 = fx0 + step;
                                    const fz0 = gz * step; const fz1 = fz0 + step;
                                    const ha = interpH(fx0, fz1);
                                    const hb = interpH(fx1, fz1);
                                    const hc = interpH(fx1, fz0);
                                    const hd = interpH(fx0, fz0);
                                    const uvs = [
                                        [flowFlag, interpW(fx0, fz1)],
                                        [flowFlag, interpW(fx1, fz1)],
                                        [flowFlag, interpW(fx1, fz0)],
                                        [flowFlag, interpW(fx0, fz0)],
                                    ];
                                    pushQuad(
                                        b,
                                        [x + fx0, y + ha, z + fz1],
                                        [x + fx1, y + hb, z + fz1],
                                        [x + fx1, y + hc, z + fz0],
                                        [x + fx0, y + hd, z + fz0],
                                        topN,
                                        uvs,
                                        cols4
                                    );
                                }
                            }
                        }

                        // 2. 四向侧壁 4 细分焊接网格（仅真正 falling:true 的瀑布渲染飞沫条纹；区块边缘平静深河剖面一律保持通透静水！）
                        const belowW = world.get(x, y - 1, z);
                        // uv.x 的 -2 只标记水帘接触静水的底边，连续落水格之间不产生白线。
                        const hitsPool = p?.falling && belowW?.id === 'water'
                            && (!belowW.p?.falling || world.isSolid(x, y - 2, z));
                        const footFlag = hitsPool ? -2 : flowFlag;
                        const emitWaterSide = (nx, nz, norm, edgeFn) => {
                            const nb = world.get(nx, y, nz);
                            if (nb && (nb.id === fluidId || BLOCK_DEFS[nb.id]?.solid)) return;
                            for (let s = 0; s < N; s++) {
                                const t0 = s * step;
                                const t1 = t0 + step;
                                const [fx0, fz0, fx1, fz1] = edgeFn(t0, t1);
                                const ht0 = interpH(fx0, fz0);
                                const ht1 = interpH(fx1, fz1);
                                const uvs = [[footFlag, 0], [footFlag, 0], [flowFlag, interpW(fx1, fz1)], [flowFlag, interpW(fx0, fz0)]];
                                pushQuad(
                                    b,
                                    [x + fx0, y, z + fz0],
                                    [x + fx1, y, z + fz1],
                                    [x + fx1, y + ht1, z + fz1],
                                    [x + fx0, y + ht0, z + fz0],
                                    norm,
                                    uvs,
                                    cols4
                                );
                            }
                        };
                        emitWaterSide(x, z + 1, [0, 0, 1], (t0, t1) => [t0, 1, t1, 1]);
                        emitWaterSide(x, z - 1, [0, 0, -1], (t0, t1) => [1 - t0, 0, 1 - t1, 0]);
                        emitWaterSide(x + 1, z, [1, 0, 0], (t0, t1) => [1, 1 - t0, 1, 1 - t1]);
                        emitWaterSide(x - 1, z, [-1, 0, 0], (t0, t1) => [0, t0, 0, t1]);

                        // 底部（仅当下方既非水也非实心块时发射）
                        if (!(belowW && (belowW.id === fluidId || world.isSolid(x, y - 1, z)))) {
                            pushQuad(
                                b,
                                [x, y, z], [x + 1, y, z], [x + 1, y, z + 1], [x, y, z + 1],
                                [0, -1, 0],
                                [[0, 0], [0, 0], [0, 0], [0, 0]],
                                cols4
                            );
                        }
                        break;
                    }
                    default:
                        emitCubeWithAO(b, world, lightField, x, y, z, def, p, undergroundMode);
                        break;
                }
            }
        }
    }

    // 水平居中偏移（让整个区块中心恰好落在 X=0, Z=0，底部落在 Y=0）
    const cx = sizeX * 0.5;
    const cz = sizeZ * 0.5;
    const finalize = (raw) => {
        const positions = new Float32Array(raw.pos.length);
        for (let i = 0; i < raw.pos.length; i += 3) {
            positions[i] = raw.pos[i] - cx;
            positions[i + 1] = raw.pos[i + 1];
            positions[i + 2] = raw.pos[i + 2] - cz;
        }
        return {
            positions,
            normals: new Float32Array(raw.norm),
            uvs: new Float32Array(raw.uv),
            colors: new Float32Array(raw.col),
            indices: raw.pos.length / 3 > 65535 ? new Uint32Array(raw.idx) : new Uint16Array(raw.idx),
            vertexCount: raw.pos.length / 3,
            triangleCount: raw.idx.length / 3,
        };
    };

    return {
        opaque: finalize(buckets.opaque),
        cutout: finalize(buckets.cutout),
        translucent: finalize(buckets.translucent),
        water: finalize(buckets.water),
        flame: finalize(buckets.flame),
        waterCells,
        leafPaths: collectLeafPaths(world),
        size: [sizeX, sizeY, sizeZ],
        world,
    };
}

const _compiledWorldCache = new Map();

/**
 * 缓存已编译的纯体素几何缓冲：首次构建约 ~40ms，后续切换场景直接零计算命中（<1ms），彻底消灭切景卡顿！
 */
export function getCachedCompiledWorld(cacheKey, buildWorldFn, opts = {}) {
    if (cacheKey && _compiledWorldCache.has(cacheKey)) {
        return _compiledWorldCache.get(cacheKey);
    }
    const world = buildWorldFn();
    const compiled = compileVoxelWorldBuffers(world, opts);
    if (cacheKey) {
        _compiledWorldCache.set(cacheKey, compiled);
    }
    return compiled;
}

/**
 * 将编译后的纯缓冲包装为 Three.js Group：
 *   - 真 10 步图集锁区视差贴图（POM）+ 视差微自阴影（砖缝/木板缝/矿石真实 3D 凹凸，零噪声！）
 *   - 3D 细分波浪水面 + 天空/流云/太阳/紫晶真实镜面反射 + 水下焦散
 */
export function buildVoxelGroup(THREE, compiled, atlases, opts = {}) {
    const group = new THREE.Group();
    const scale = opts.voxelScale ?? 0.24;
    group.scale.setScalar(scale);

    const pbrMaterials = [];
    const pomUniforms = {
        uHeightMap: { value: atlases.height || null },
        uPomDepth: { value: opts.pomDepth ?? 0.078 },
        uPomSunDirView: { value: new THREE.Vector3(0.45, 0.72, 0.52).normalize() },
    };

    const makeGeo = (b) => {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(b.positions, 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(b.normals, 3));
        geo.setAttribute('uv', new THREE.BufferAttribute(b.uvs, 2));
        geo.setAttribute('color', new THREE.BufferAttribute(b.colors, 3));
        geo.setIndex(new THREE.BufferAttribute(b.indices, 1));
        geo.computeBoundingSphere();
        return geo;
    };

    const hasPbr = Boolean(atlases.normal && atlases.orm);
    const usePom = Boolean(hasPbr && atlases.height && opts.enablePom !== false);

    if (compiled.opaque.triangleCount > 0) {
        const mat = new THREE.MeshStandardMaterial({
            map: atlases.diffuse,
            normalMap: hasPbr ? atlases.normal : null,
            normalScale: new THREE.Vector2(1.32, 1.32),
            roughnessMap: hasPbr ? atlases.orm : null,
            metalnessMap: hasPbr ? atlases.orm : null,
            roughness: hasPbr ? 1.0 : 0.86,
            metalness: hasPbr ? 1.0 : 0.04,
            envMapIntensity: 0.88,
            emissiveMap: atlases.emissive,
            emissive: new THREE.Color(0xffffff),
            emissiveIntensity: opts.emissiveIntensity ?? 1.48,
            vertexColors: true,
        });

        // 注入 10 步陡峭视差贴图（POM）+ 3 步视差微自阴影（严格锁定 16×16 瓦片单格内，零渗色！）
        if (usePom) {
            mat.customProgramCacheKey = () => 'voxelium_pom_v3';
            mat.onBeforeCompile = (shader) => {
                shader.uniforms.uHeightMap = pomUniforms.uHeightMap;
                shader.uniforms.uPomDepth = pomUniforms.uPomDepth;
                shader.uniforms.uPomSunDirView = pomUniforms.uPomSunDirView;

                shader.fragmentShader = shader.fragmentShader
                    .replace(
                        '#include <normalmap_pars_fragment>',
                        `#include <normalmap_pars_fragment>
uniform sampler2D uHeightMap;
uniform float uPomDepth;
uniform vec3 uPomSunDirView;

vec3 computeVoxelAtlasPOM( vec2 baseUv, vec3 eyePos, vec3 viewDirN, vec3 geomN ) {
    vec2 grid = vec2( ${ATLAS_W / ATLAS_CELL}.0, ${ATLAS_H / ATLAS_CELL}.0 );
    vec2 cell = floor( baseUv * grid );
    vec2 cellSize = 1.0 / grid;
    vec2 tileMin = ( cell + vec2( 1.06 / 18.0 ) ) * cellSize;
    vec2 tileMax = ( cell + vec2( 16.94 / 18.0 ) ) * cellSize;
    vec2 tileSpan = tileMax - tileMin;

    mat3 tbn = getTangentFrame( eyePos, geomN, baseUv );
    vec3 vTS = normalize( transpose( tbn ) * viewDirN );
    float vz = max( abs( vTS.z ), 0.42 );
    vec2 maxShift = -( vTS.xy / vz ) * uPomDepth * tileSpan;

    const float STEPS = 10.0;
    float layerStep = 1.0 / STEPS;
    float curLayer = 0.0;
    vec2 dUv = maxShift / STEPS;
    vec2 curUv = baseUv;
    float curH = texture2D( uHeightMap, clamp( curUv, tileMin, tileMax ) ).r;

    for ( int i = 0; i < 10; i++ ) {
        if ( curLayer >= 1.0 - curH ) break;
        curUv += dUv;
        curLayer += layerStep;
        curH = texture2D( uHeightMap, clamp( curUv, tileMin, tileMax ) ).r;
    }

    vec2 prevUv = curUv - dUv;
    float prevH = texture2D( uHeightMap, clamp( prevUv, tileMin, tileMax ) ).r;
    float afterD = ( 1.0 - curH ) - curLayer;
    float beforeD = ( 1.0 - prevH ) - ( curLayer - layerStep );
    float w = clamp( -afterD / max( beforeD - afterD, 0.0001 ), 0.0, 1.0 );
    vec2 finalUv = clamp( mix( curUv, prevUv, w ), tileMin, tileMax );

    // 3 步视差微自阴影（凹陷砖缝与凸起矿石颗粒产生真实微观阴影层次）
    vec3 sTS = normalize( transpose( tbn ) * normalize( uPomSunDirView ) );
    float occ = 0.0;
    if ( sTS.z > 0.10 ) {
        float baseH = texture2D( uHeightMap, finalUv ).r;
        vec2 sStep = ( sTS.xy / max( sTS.z, 0.48 ) ) * ( uPomDepth * 0.65 ) * tileSpan / 3.0;
        for ( int s = 1; s <= 3; s++ ) {
            float sf = float( s ) / 3.0;
            float sh = texture2D( uHeightMap, clamp( finalUv + sStep * float( s ), tileMin, tileMax ) ).r;
            occ = max( occ, ( sh - baseH - sf * 0.22 ) * 1.45 );
        }
    }
    return vec3( finalUv, 1.0 - clamp( occ, 0.0, 0.36 ) );
}`
                    )
                    .replace(
                        '#include <map_fragment>',
                        `vec3 voxGeomN = normalize( vNormal ) * ( float( gl_FrontFacing ) * 2.0 - 1.0 );
vec3 voxPomRes = computeVoxelAtlasPOM( vMapUv, -vViewPosition, normalize( vViewPosition ), voxGeomN );
vec2 voxPomUv = voxPomRes.xy;
float voxPomShadow = voxPomRes.z;
#ifdef USE_MAP
    vec4 sampledDiffuseColor = texture2D( map, voxPomUv );
    diffuseColor *= sampledDiffuseColor;
    diffuseColor.rgb *= voxPomShadow;
#endif`
                    )
                    .replace(
                        '#include <roughnessmap_fragment>',
                        `float roughnessFactor = roughness;
#ifdef USE_ROUGHNESSMAP
    vec4 texelRoughness = texture2D( roughnessMap, voxPomUv );
    roughnessFactor *= texelRoughness.g;
    diffuseColor.rgb *= mix(0.38, 1.0, smoothstep(0.53, 0.98, texelRoughness.r));
#endif`
                    )
                    .replace(
                        '#include <metalnessmap_fragment>',
                        `float metalnessFactor = metalness;
#ifdef USE_METALNESSMAP
    vec4 texelMetalness = texture2D( metalnessMap, voxPomUv );
    metalnessFactor *= texelMetalness.b;
#endif`
                    )
                    .replace(
                        '#include <normal_fragment_maps>',
                        `#ifdef USE_NORMALMAP_TANGENTSPACE
    vec3 mapN = texture2D( normalMap, voxPomUv ).xyz * 2.0 - 1.0;
    mapN.xy *= normalScale;
    normal = normalize( tbn * mapN );
#endif`
                    )
                    .replace(
                        '#include <emissivemap_fragment>',
                        `#ifdef USE_EMISSIVEMAP
    vec4 emissiveColor = texture2D( emissiveMap, voxPomUv );
    totalEmissiveRadiance *= emissiveColor.rgb;
#endif`
                    );
            };
        }

        mat.userData.baseRoughness = mat.roughness;
        mat.userData.baseEnvIntensity = mat.envMapIntensity;
        pbrMaterials.push(mat);
        const mesh = new THREE.Mesh(makeGeo(compiled.opaque), mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.name = 'voxel_opaque';
        group.add(mesh);
    }

    if (compiled.cutout.triangleCount > 0) {
        const mat = new THREE.MeshStandardMaterial({
            map: atlases.diffuse,
            normalMap: hasPbr ? atlases.normal : null,
            normalScale: new THREE.Vector2(0.82, 0.82),
            roughnessMap: hasPbr ? atlases.orm : null,
            metalnessMap: hasPbr ? atlases.orm : null,
            roughness: hasPbr ? 1.0 : 0.80,
            metalness: hasPbr ? 1.0 : 0.04,
            envMapIntensity: 1.15,
            emissiveMap: atlases.emissive,
            emissive: new THREE.Color(0xffffff),
            emissiveIntensity: opts.cutoutEmissive ?? 1.85,
            vertexColors: true,
            alphaTest: 0.42,
            side: THREE.DoubleSide,
        });
        mat.userData.baseRoughness = mat.roughness;
        mat.userData.baseEnvIntensity = mat.envMapIntensity;
        pbrMaterials.push(mat);
        const mesh = new THREE.Mesh(makeGeo(compiled.cutout), mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.name = 'voxel_cutout';
        group.add(mesh);
    }

    if (compiled.translucent.triangleCount > 0) {
        const mat = new THREE.MeshStandardMaterial({
            map: atlases.diffuse,
            normalMap: hasPbr ? atlases.normal : null,
            normalScale: new THREE.Vector2(0.28, 0.28),
            vertexColors: true,
            transparent: true,
            opacity: 0.62,
            roughness: 0.06,
            metalness: 0.16,
            envMapIntensity: 1.65,
            depthWrite: false,
            side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(makeGeo(compiled.translucent), mat);
        mesh.receiveShadow = true;
        mesh.renderOrder = 2;
        mesh.name = 'voxel_translucent';
        group.add(mesh);
    }

    if (compiled.water && compiled.water.triangleCount > 0) {
        // 用静态方块网格追踪水面反射和折射，光照由引擎逐帧同步。
        const waterUniforms = {
            uTime: { value: 0 },
            uSunDir: { value: new THREE.Vector3(0.58, 0.68, 0.45).normalize() },
            uSkyTop: { value: new THREE.Color(0x52a8f2) },
            uSkyHorizon: { value: new THREE.Color(0xeef6ff) },
            uSunColor: { value: new THREE.Color(0xfff4d6) },
            uCloudColor: { value: new THREE.Color(0xffffff) },
            uCloudStrength: { value: 0.55 },
            uShallowColor: { value: new THREE.Color(0x28b8c4) },
            uDeepColor: { value: new THREE.Color(0x104c72) },
            uBounceColor: { value: new THREE.Color(0xffb86c) },
            uSpecGain: { value: 0.72 },
        };
        const waterMat = createWaterMaterial(THREE, compiled, atlases, waterUniforms, opts.enablePom !== false);
        const waterMesh = new THREE.Mesh(makeGeo(compiled.water), waterMat);
        waterMesh.renderOrder = 3;
        waterMesh.name = 'voxel_water';
        group.add(waterMesh);
        group.userData.waterUniforms = waterUniforms;
    }

    if (compiled.flame && compiled.flame.triangleCount > 0 && atlases.fireAnim) {
        const flameUniforms = {
            uTime: { value: 0 },
            uFireTex: { value: atlases.fireAnim },
        };
        const flameMat = new THREE.ShaderMaterial({
            uniforms: flameUniforms,
            side: THREE.DoubleSide,
            transparent: false,
            depthWrite: true,
            vertexShader: /* glsl */ `
                uniform float uTime;
                attribute vec3 color;
                varying vec2 vUv;
                varying vec3 vColor;
                varying vec3 vMeta;
                void main() {
                    vUv = uv;
                    vColor = color;
                    vMeta = normal;
                    vec3 pos = position;
                    float tip = uv.y * uv.y;
                    float ph = normal.y * 6.2831853;
                    float dir = normal.z;
                    // 焰根紧贴炭床，焰尖随热流做轻盈原版味摇曳与微幅呼吸起伏
                    pos.x += tip * 0.036 * sin(uTime * 7.6 + ph) * dir;
                    pos.z += tip * 0.030 * cos(uTime * 6.4 + ph * 1.3) * dir;
                    pos.y += uv.y * 0.032 * sin(uTime * 10.2 + ph * 1.7);
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
                }
            `,
            fragmentShader: /* glsl */ `
                uniform float uTime;
                uniform sampler2D uFireTex;
                varying vec2 vUv;
                varying vec3 vColor;
                varying vec3 vMeta;
                void main() {
                    float kind = floor(vMeta.x + 0.5);
                    float phase = vMeta.y;
                    float fps = kind >= 1.5 ? 14.0 : 10.5;
                    float fIdx = mod(floor(uTime * fps + phase * 8.0), 8.0);
                    float u = (kind + clamp(vUv.x, 0.02, 0.98)) * 0.25;
                    float v = ((7.0 - fIdx) + clamp(vUv.y, 0.02, 0.98)) / 8.0;
                    vec4 tex = texture2D(uFireTex, vec2(u, v));
                    if (tex.a < 0.42) discard;
                    float pulse = 1.38 + 0.14 * sin(uTime * 8.8 + phase * 6.2831853);
                    gl_FragColor = vec4(tex.rgb * vColor * pulse, 1.0);
                    #include <colorspace_fragment>
                }
            `,
        });
        const flameMesh = new THREE.Mesh(makeGeo(compiled.flame), flameMat);
        flameMesh.name = 'voxel_flame';
        group.add(flameMesh);
        group.userData.flameUniforms = flameUniforms;
    }

    if (compiled.leafPaths?.length) {
        const leaves = createLeafDrift(THREE, compiled.leafPaths, atlases.particlesLeaves || null);
        group.add(leaves);
        group.userData.leaves = leaves;
    }
    group.userData.pbrMaterials = pbrMaterials;
    group.userData.pomUniforms = usePom ? pomUniforms : null;
    return group;
}
