/* Meridian Observatory. The curvature, the moving shutter and the masonry
 * share the drum centre. Parts are baked into the field material batches. */
import { TAU } from './fieldCraft.js';

export const X = 0.46,
    Z = -0.55,
    rad = 2.38;
export const P = (a, r, y) => [X + r * Math.sin(a), y, Z + r * Math.cos(a)];
const gold = 0xe0a655,
    bronze = 0x926342,
    iron = 0x263c49,
    jade = 0x2e6061;
const { sin, cos } = Math;

export function gallery({ rock, panel, metal, glow }, ultra) {
    // Real openings through both skins. The reveals join the two faces.
    const start = (15 * TAU) / 64,
        arc = (39 * TAU) / 64 / 10;
    for (let i = 0; i < 10; i++) {
        const a = start + i * arc;
        const pt = (f, y, d = 0) => P(a + arc * f, rad + d, y);
        const wall = (l, r, b, t, col) => {
            for (const d of [0, -0.104]) {
                panel.face(d ? 0x72483a : col, pt(l, b, d), pt(r, b, d), pt(r, t, d), pt(l, t, d));
            }
        };
        const main = i % 2 ? 0x86a8a0 : 0x739c99;
        const glazed = i !== 2 && i !== 3;
        for (let k = 0; k < 4; k++) {
            const u = k / 4,
                v = u + 0.25;
            if (!glazed || k === 0 || k === 3) wall(u, v, 1.035, 2.75, main);
            else {
                wall(u, v, 1.035, 1.74, main);
                wall(u, v, 2.43, 2.75, main);
                const pane = (x, y) => pt(x, y, -0.05);
                panel.face(
                    i % 3 ? 0x335369 : 0x436b7b,
                    pane(u, 1.74),
                    pane(v, 1.74),
                    pane(v, 2.43),
                    pane(u, 2.43)
                );
                for (const y of [1.74, 2.43])
                    metal.face(bronze, pt(u, y), pt(u, y, -0.104), pt(v, y, -0.104), pt(v, y));
            }
            for (const [y, d, h, col] of [
                [1.26, 0.018, 0.13, iron],
                [1.64, -0.134, 0.065, bronze],
                [2.634, -0.127, 0.074, gold],
            ]) {
                metal.beam(col, pt(u, y, d), pt(v, y, d), 0.073, h);
            }
            if (ultra)
                rock.beam(k % 2 ? 0x98928b : 0x817e80, pt(u, 1.14, 0.034), pt(v, 1.14, 0.034), 0.085, 0.16);
        }
        for (const d of [0.036, -0.15]) {
            metal.beam(jade, pt(0, 1.07, d), pt(0, 2.74, d), 0.088, 0.102);
            for (const y of [1.36, 2.55])
                metal.beam(gold, pt(0, y - 0.035, d), pt(0, y + 0.035, d), 0.115, 0.131);
        }
        if (glazed) {
            for (const f of [0.25, 0.75]) {
                metal.face(bronze, pt(f, 1.74), pt(f, 2.43), pt(f, 2.43, -0.104), pt(f, 1.74, -0.104));
                metal.beam(iron, pt(f, 1.71, -0.05), pt(f, 2.48, -0.05), 0.089, 0.16);
            }
            metal.beam(bronze, pt(0.5, 1.74, -0.048), pt(0.5, 2.43, -0.048), 0.029, 0.063);
            for (const [y, h] of [
                [1.729, 0.083],
                [2.17, 0.033],
                [2.45, 0.077],
            ]) {
                metal.beam(y === 2.17 ? gold : iron, pt(0.18, y, -0.03), pt(0.82, y, -0.03), 0.217, h);
            }
            if (ultra) metal.beam(bronze, pt(0.194, 1.783, -0.03), pt(0.806, 1.783, -0.03), 0.222, 0.021);
            // Warm light under the little weather hood.
            glow.beam(0xffdf93, pt(0.27, 2.394, -0.021), pt(0.73, 2.394, -0.021), 0.119, 0.027);
        }
        if (ultra) {
            for (const y of [1.375, 1.48, 1.585])
                panel.beam(jade, pt(0.198, y, 0.025), pt(0.802, y, 0.025), 0.094, 0.049);
        }
    }
    for (const a of [start, start + 10 * arc]) {
        const pt = (r, y) => P(a, r, y);
        metal.beam(iron, pt(2.33, 1.01), pt(2.33, 2.75), 0.152, 0.232);
        metal.beam(gold, pt(2.33, 1.16), pt(2.33, 2.67), 0.17, 0.053);
        for (const y of [1.18, 2.6])
            metal.beam(bronze, pt(2.33, y - 0.077), pt(2.33, y + 0.077), 0.194, 0.25);
        const [x, , z] = pt(2.109, 0);
        metal.beam(iron, pt(2.34, 2.48), pt(2.108, 2.48), 0.063);
        metal.rod(bronze, [x, 2.36, z], [x, 2.5, z], 0.026, 8);
        lamp({ glow, metal }, x, 2.225, z, 0.094);
    }
}

export function lamp({ glow, metal }, x, y, z, r) {
    const at = (h) => [x, y + r * h, z];
    glow.rod(0xffdf92, at(-1.02), at(1.02), r, 10);
    for (const d of [-1, 1]) metal.rod(iron, at(d * 0.97), at(d * 1.29), r * 1.24, 10);
    for (let i = 0; i < 4; i++) {
        const a = (i * TAU) / 4;
        metal.box(bronze, x + r * sin(a), y, z + r * cos(a), r * 0.172, r * 2.12, r * 0.172);
    }
}

export function parquet({ panel, metal }, ultra) {
    // Two staggered courses of radially cut boards and a compass rose.
    const count = ultra ? 56 : 36;
    const timbers = [0x955d3c, 0x975f40, 0xa36b46, 0xb17a51, 0x996546];
    for (const [r1, r2, shift] of [
        [0.59, 1.367, 0],
        [1.619, 2.177, 0.5],
    ]) {
        for (let i = 0; i < count; i++) {
            const a = ((i + shift + 0.02) * TAU) / count,
                b = ((i + shift + 0.98) * TAU) / count;
            panel.face(
                timbers[(i * 7) % 5],
                P(a, r1, 1.107),
                P(a, r2, 1.107),
                P(b, r2, 1.107),
                P(b, r1, 1.107)
            );
        }
    }
    for (let i = 0; i < 16; i++) {
        const a = (i * TAU) / 16;
        const tip = P(a, i % 2 ? 1.044 : 1.318, 1.112),
            base = P(a, 0.659, 1.112);
        for (const d of [-1, 1]) {
            metal.face(d === 1 ? gold : iron, tip, base, P(a + d * 0.121, 0.79, 1.112));
        }
    }
    // Ribbed cast iron telescope pier.
    for (let i = 0; i < 10; i++) {
        const a = (i * TAU) / 10;
        metal.beam(jade, P(a, 0.41, 1.342), P(a, 0.293, 2.154), 0.047, 0.038);
        if (ultra) metal.beam(bronze, P(a, 0.516, 1.283), P(a, 0.397, 1.485), 0.05, 0.081);
    }
    for (const [y, r] of [
        [1.361, 0.422],
        [2.097, 0.302],
    ]) {
        metal.rod(bronze, [X, y, Z], [X, y + 0.042, Z], r, 32);
    }
}

export function crown({ metal, panel, glow }, ultra) {
    const y = 5.041;
    metal.turned(
        X,
        y - 0.055,
        Z,
        [
            [0, 0.264, iron],
            [0.055, 0.254, jade],
            [0.093, 0.16, gold],
            [0.134, 0.12, bronze],
            [0.142, 0.001, gold],
        ],
        24
    );
    metal.rod(bronze, [X, y + 0.06, Z], [X, y + 0.63, Z], 0.021, 10);
    const cy = y + 0.388;
    // Small brass armillary finial, seen in silhouette from the approach.
    for (const tilt of [0.32, 1.47, -0.74]) {
        const pts = [];
        for (let i = 0; i <= 24; i++) {
            const a = (i * TAU) / 24;
            pts.push([X + 0.231 * sin(a), cy + 0.231 * cos(a) * sin(tilt), Z + 0.231 * cos(a) * cos(tilt)]);
        }
        metal.pipe(gold, 0.011, pts, 24);
    }
    glow.oval(0xffd586, X, cy, Z, 0.076, 0.076, 0.076);
    if (ultra)
        panel.turned(
            X,
            y + 0.61,
            Z,
            [
                [0, 0.018, bronze],
                [0.051, 0.047, gold],
                [0.19, 0.001, gold],
            ],
            8
        );
}
