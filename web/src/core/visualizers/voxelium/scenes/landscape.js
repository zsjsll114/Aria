// 方庭的地层与植被共用同一组空间采样，切换镜头、导出海报时保持地貌一致。
function field(x, z) {
    return Math.sin(x * 0.69 + z * 0.32) + Math.cos(z * 0.83 - x * 0.25);
}

export function scatter(x, z) {
    const value = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
    return value - Math.floor(value);
}

// 林间小屋的前坡嵌入木梁储藏窖，坡顶仍承托麦田。
function buildCellar(w) {
    w.fill(2, 0, 15, 7, 0, 17, 'stone_bricks');
    w.fill(2, 1, 15, 7, 2, 17, null);
    w.fill(2, 1, 14, 7, 2, 14, 'mossy_stone_bricks');
    w.fill(1, 3, 17, 8, 3, 17, 'spruce_log', { axis: 'x' });
    for (const x of [2, 7]) {
        w.fill(x, 1, 17, x, 2, 17, 'oak_log');
        w.set(x, 1, 15, 'barrel');
    }
    w.set(3, 1, 16, 'barrel');
    w.set(4, 1, 15, 'hay_block');
    w.set(6, 2, 16, 'lantern', { hanging: true });
}

// 牧场右侧的泉眼在岩层里逐渐收窄。
function carveSpring(w) {
    for (let z = 2; z <= 8; z++) {
        for (let x = 15; x <= 17; x++) {
            const radius = Math.hypot(z - 5, (17 - x) * 1.25);
            if (radius > 3.3) continue;
            w.set(x, 4, z, 'grass_block');
            w.set(x, 0, z, 'cobbled_deepslate');
            w.set(x, 1, z, radius < 2.4 ? 'water' : 'mossy_cobblestone');
            w.set(x, 2, z, radius < 2.8 ? null : 'tuff');
            w.set(x, 3, z, radius < 1.8 ? null : 'moss_block');
        }
    }
    w.set(15, 2, 5, 'glowstone');
    w.set(17, 2, 3, 'cave_vines_lit');
}

export function buildMeadow(w, orchard) {
    for (let z = 0; z < 18; z++) {
        for (let x = 0; x < 18; x++) {
            const hill = field(x + (orchard ? 5 : 0), z);
            const edge = Math.min(x, z, 17 - x, 17 - z);
            const grain = scatter(x, z);
            w.set(x, 0, z, hill < -0.8 ? 'smooth_basalt' : 'deepslate');
            w.set(x, 1, z, hill > 0.7 ? 'deepslate' : 'tuff');
            w.set(x, 2, z, hill < -0.5 ? 'coarse_dirt' : 'andesite');
            w.set(x, 3, z, hill > 0.6 ? 'mossy_cobblestone' : 'dirt');
            w.set(x, 4, z, 'grass_block');
            // 浅根、碎石和垂下的草毯打断整齐的水平分界。
            if (edge === 0 && grain > 0.4) {
                w.set(x, 3, z, 'moss_block');
                if (grain > 0.71) w.set(x, 2, z, 'mossy_cobblestone');
            }
            if (edge === 0 && hill < -0.6) {
                w.set(x, 4, z, null);
                w.set(x, 3, z, 'grass_block');
            }
            if (edge === 0 && hill > 0.7) {
                w.set(x, 2, z, 'cave_vines');
                w.set(x, 1, z, grain > 0.45 ? null : 'mossy_cobblestone');
            }
        }
    }
    // 另一面露出斜向矿脉与被侵蚀的岩阶。
    for (let i = 0; i < 6; i++) {
        const x = orchard ? 10 + i : 17;
        const z = orchard ? 17 : 7 + i;
        const y = 1 + Math.floor(i / 3);
        w.set(x, y, z, i === 3 ? 'andesite' : 'copper_ore');
        if (i <= 2) {
            w.set(x, 2, z, null);
            w.set(x, 3, z, 'cave_vines');
            w.set(x, 4, z, 'grass_block');
        }
    }
    if (orchard) carveSpring(w);
    else buildCellar(w);
}

// 仅采样地表以上的空格。林下、开阔地和水边分别成片种植。
export function plantMeadow(w, biome) {
    const taiga = biome === 'taiga';
    for (let z = 0; z < w.sizeZ; z++) {
        for (let x = 0; x < w.sizeX; x++) {
            let y = w.get(x, 4, z) ? 5 : 4;
            if (w.get(x, y, z)?.id === 'grass_block') y++;
            if (w.get(x, y - 1, z)?.id !== 'grass_block') continue;
            const patch = field(x + (taiga ? 0 : 8), z);
            const seed = scatter(x + 6, z);
            const underTrees = x <= 2 || z <= 3 || (x >= 14 && z <= 7);
            if (taiga) {
                const litter = underTrees && patch + seed > 0.6;
                w.set(x, y - 1, z, litter ? 'podzol' : 'taiga_grass_block');
            } else {
                w.set(x, y - 1, z, 'grass_block', { tint: [1.35 + patch * 0.17, 1.12, 0.64] });
            }
            if (w.get(x, y, z)) continue;
            if (!taiga && x > 2 && x < 12 && z > 5 && z < 14) continue;
            if (taiga && x >= 9 && x <= 11 && z >= 9 && z <= 11) continue;

            // 高度和偏移取决于位置，重建场景或抓取海报时不会重新随机。
            const tuft = {
                dx: (scatter(z, x) - 0.5) * 0.24,
                dz: (scatter(x, z + 2) - 0.5) * 0.24,
                scale: 0.68 + scatter(x + 4, z) * 0.46,
            };
            if (taiga) {
                if (underTrees && seed > 0.80) {
                    w.set(x, y, z, 'brown_mushroom', tuft);
                } else if (underTrees && seed > 0.44) {
                    // 针叶林树荫下铺设原版枯叶层（取代空中针叶飘落）
                    w.set(x, y, z, 'leaf_litter', { flip: seed > 0.62 });
                } else if ((underTrees || patch > 1.28) && seed > 0.64) {
                    w.set(x, y, z, 'sweet_berry_bush', { flip: seed > 0.81 });
                } else if (seed > 0.42 && !w.get(x, y + 1, z) && !underTrees) {
                    const tall = patch > -0.3 ? 'large_fern' : 'tall_grass';
                    w.set(x, y, z, tall, { half: 'lower', ...tuft, tint: [0.58, 1.24, 1.64] });
                    w.set(x, y + 1, z, tall, { half: 'upper', ...tuft, tint: [0.58, 1.24, 1.64] });
                } else if (seed > 0.14) {
                    const id = patch > -0.5 || underTrees ? 'fern' : 'short_grass';
                    w.set(x, y, z, id, { ...tuft, tint: [0.58, 1.24, 1.64] });
                }
                continue;
            }

            const blossomShade = Math.hypot(x - 2, z - 11) < 4 || Math.hypot(x - 10, z - 2) < 4;
            if (blossomShade && seed > 0.32) {
                w.set(x, y, z, 'pink_petals', { flip: seed > 0.62 });
            } else if (seed + patch * 0.12 > 0.48) {
                const flower = patch > 0.85 ? 'poppy' : patch > -0.2 ? 'dandelion' : 'cornflower';
                w.set(x, y, z, flower, { ...tuft, scale: Math.min(1.22, tuft.scale + 0.2) });
            } else if (seed > 0.34 && !w.get(x, y + 1, z)) {
                w.set(x, y, z, 'tall_grass', { half: 'lower', ...tuft, tint: [1.50, 1.24, 0.68] });
                w.set(x, y + 1, z, 'tall_grass', { half: 'upper', ...tuft, tint: [1.50, 1.24, 0.68] });
            } else if (seed > 0.18) {
                w.set(x, y, z, 'short_grass', { ...tuft, tint: [1.55, 1.26, 0.68] });
            }
        }
    }
}

// 从实际存在的岩檐向下生长，碰到岩石或已有道具即停止。
export function hangVine(w, x, y, z, length) {
    if (!w.get(x, y, z)) return;
    for (let i = 1; i <= length; i++) {
        if (w.get(x, y - i, z)) break;
        const tip = i === length || w.get(x, y - i - 1, z);
        w.set(x, y - i, z, tip ? 'cave_vines_lit' : 'cave_vines_plant');
    }
}
