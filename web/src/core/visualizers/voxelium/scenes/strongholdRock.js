// 两间要塞共用围岩切面。完整地板以下是断续矿层，远端露出巷道断口。
export function cutStrongholdRock(w, width, depth, ceiling) {
    for (let x = 0; x < w.sizeX; x++) {
        for (let z = 0; z < w.sizeZ; z++) {
            const wave = Math.sin(x * 0.63 + z * 0.41) + Math.cos(z * 0.81 - x * 0.28);
            const seam = Math.sin(x * 0.92 - z * 0.58);
            w.set(x, 0, z, 'deepslate');
            w.set(x, 1, z, wave < -0.4 ? 'deepslate' : seam > 0.45 ? 'tuff' : 'andesite');
            w.set(x, 2, z, wave < -1.15 ? 'tuff' : seam > 0.91 ? 'iron_ore' : 'stone');
            if (x < 2 || z < 2) {
                const overhang = Math.max(x - width, z - depth, 0);
                const top = Math.max(3, ceiling - 1 - Math.floor(1.1 + wave * 0.82) - 3 * overhang);
                for (let y = 3; y <= top; y++) {
                    const band = wave + 0.5 * Math.sin(y + x * 0.12);
                    w.set(x, y, z, band < -1.2 ? 'tuff' : band > 1.6 ? 'andesite' : 'stone');
                }
            } else if (x > width || z > depth) {
                const edge = Math.max(x - width, z - depth);
                if (wave < -0.62 && edge > 1) w.set(x, 2, z, null);
                if (edge === 1 && wave > -0.36) w.set(x, 3, z, wave > 1.15 ? 'cobblestone' : 'stone');
                if (edge === 1 && wave > 1.3) w.set(x, 4, z, 'cobblestone_slab');
            }
        }
    }
}
