import { noise, TAU } from './fieldCraft.js';
import { lamp, X, Z } from './observatoryArchitecture.js';

const { sin, cos } = Math;
function pine({ turf, wood }, x, z, h, seed, ultra) {
    const levels = ultra ? 6 : 4,
        count = ultra ? 11 : 8;
    wood.rod(0x5a3c32, [x, 0.58, z], [x, 0.68 + h * 0.81, z], 0.037 * h, 7);
    // Stagger the boughs so the tree has a broken silhouette in orbit.
    for (let k = 0; k < levels; k++) {
        const v = k / levels,
            y = 0.72 + h * (0.148 + 0.699 * v);
        const ring = [],
            r = h * (0.241 - 0.165 * v);
        const crown = [x, y + h * (0.37 - 0.06 * v), z];
        for (let j = 0; j < count; j++) {
            const a = (TAU * j) / count + k * 0.91 + seed;
            const length = r * (0.79 + 0.39 * noise(seed + 37 * j + k));
            ring.push([x + sin(a) * length, y - h * 0.093 * noise(j * 19 + seed + k), z + cos(a) * length]);
        }
        for (let j = 0; j < count; j++) {
            const a = ring[j],
                b = ring[(j + 1) % count];
            const mid = [(a[0] + b[0]) * 0.5, y + h * 0.069, (a[2] + b[2]) * 0.5];
            const tone = [0x214e47, 0x265d58, 0x377664, 0x539177][Math.min(3, Math.floor(3 * v) + (j % 2))];
            turf.face(tone, a, mid, crown);
            turf.face(tone, mid, b, crown);
            turf.face(0x193f40, [x, y, z], b, mid, a);
        }
    }
}

function outcrop(rock, x, y, z, w, h, seed) {
    const base = [],
        shoulder = [],
        top = [];
    const cols = [0x525569, 0x41465c, 0x666777, 0x535e6b];
    for (let i = 0; i < 6; i++) {
        const a = (i * TAU) / 6 + seed;
        const r = w * (0.7 + 0.36 * noise(seed + i));
        const pt = (scale, lift) => [x + sin(a) * r * scale, y + lift * h, z + cos(a) * r * 0.79 * scale];
        base.push(pt(0.97, -0.48));
        shoulder.push(pt(1, 0.22 + noise(i + seed) * 0.45));
        top.push(pt(0.64, 0.79 + 0.23 * sin(a)));
    }
    for (let i = 0; i < 6; i++) {
        const j = (i + 1) % 6;
        rock.face(cols[(i + seed) % 4], base[i], base[j], shoulder[j], shoulder[i]);
        rock.face(cols[(seed + i + 2) % 4], shoulder[i], shoulder[j], top[j], top[i]);
    }
    rock.face(seed % 3 ? 0x80808a : 0x778268, ...top);
}

export function headland(b, ultra) {
    const { rock, turf, metal } = b;
    // Unequal concentric strata share vertices, making a continuous outcrop,
    // not a pile of intersecting low-poly boulders.
    const n = 33,
        bands = [
            [-0.53, 0.85, 0x252c43],
            [-0.3, 0.99, 0x384358],
            [-0.17, 1.02, 0x586179],
            [0.21, 0.94, 0x404864],
            [0.39, 0.9, 0x777582],
            [0.51, 0.88, 0x444f64],
            [0.65, 0.84, 0x586464],
        ];
    const R = (i, k) => {
        i %= n;
        const a = (TAU * i) / n,
            scale = bands[k][1] * (0.955 + 0.09 * noise(i + 10)) + 0.024 * noise(i + k * 40);
        return [
            scale * 5.66 * Math.sin(a),
            bands[k][0] + 0.16 * noise(i + 80) + 0.054 * Math.sin(a * 4 + k),
            scale * 4.28 * Math.cos(a),
        ];
    };
    for (let k = 0; k < bands.length; k++)
        for (let i = 0; i < n; i++) {
            const j = (i + 1) % n;
            if (k) rock.face(bands[k][2], R(i, k - 1), R(j, k - 1), R(j, k), R(i, k));
            if (k === bands.length - 1)
                rock.face(i % 4 ? 0x455e57 : 0x506258, [0, 0.74, 0], R(i, k), R(j, k));
        }
    for (let i = 0; i < (ultra ? 140 : 60); i++) {
        const a = TAU * noise(i + 209),
            r = 0.69 + 0.14 * noise(i + 2);
        const x = r * 5.41 * Math.sin(a),
            z = r * 4.18 * Math.cos(a);
        if ((x - X) ** 2 + (z - Z) ** 2 < 7.0 || (Math.abs(x + 1.1) < 1.5 && z > 1.25)) continue;
        for (let j = 0; j < 5; j++) {
            const d = a + j * 1.27,
                h = 0.11 + noise(i * 6 + j) * 0.29;
            turf.face(
                j % 2 ? 0xa59a5d : 0x47806a,
                [x - 0.025, 0.72, z - 0.018],
                [x + 0.028, 0.72, z + 0.02],
                [x + 0.13 * Math.cos(d), 0.72 + h, z + 0.14 * Math.sin(d)]
            );
        }
    }

    const grove = [
        [-3.7, -0.55, 1.94],
        [-3.23, -1.45, 2.31],
        [-2.86, -1.79, 1.19],
        [-4.02, 0.29, 1.14],
        [-3.24, 0.6, 0.9],
        [3.781, -0.87, 1.77],
        [3.54, -1.46, 1.33],
        [4.063, 0.062, 0.955],
        [-1.86, -2.58, 1.147],
    ];
    grove.forEach(([x, z, h], i) => pine(b, x, z, h, i * 21, ultra));
    for (let i = 0; i < (ultra ? 62 : 34); i++) {
        const a = i * 2.39996,
            r = 0.714 + 0.152 * noise(i + 39);
        const x = 5.43 * r * sin(a),
            z = 4.17 * r * cos(a);
        if ((x - 0.46) ** 2 + (z + 0.55) ** 2 < 8.33 || (z > 1.22 && x > -2.24 && x < 0.53)) continue;
        const size = 0.126 + noise(52 + i) * 0.32;
        outcrop(rock, x, 0.659, z, size, size * (0.65 + noise(i + 33)), i);
        if (ultra) outcrop(rock, x + size, 0.692, z + 0.12, size * 0.46, size * 0.48, i + 192);
    }
    for (let i = 0; i < 9; i++) {
        const x = -1.24 + 0.12 * i,
            z = 3.19 - i * 0.23,
            y = 0.57 + i * 0.054;
        rock.box(i % 2 ? 0xa69c91 : 0x999491, x, y, z, 1.57, 0.27, 0.41);
        metal.box(0xc79d62, x, y + 0.123, z + 0.207, 1.47, 0.019, 0.017);
    }
    for (const d of [-1, 1]) {
        const x = -1.24 + d * 0.8;
        metal.rod(0xbda082, [x, 1.25, 3.19], [x + 0.96, 1.683, 1.35], 0.042, 10);
        metal.beam(0x2c434c, [x, 0.979, 3.19], [x + 0.96, 1.411, 1.35], 0.031);
        for (let i = 0; i <= 8; i++) {
            const u = x + i * 0.12,
                v = 3.19 - i * 0.23,
                y = 0.57 + i * 0.054;
            if (i % 4 === 0) {
                metal.rod(0x686c6a, [u, y, v], [u, y + 0.67, v], 0.035, 10);
                metal.rod(0x394153, [u, y + 0.136, v], [u, y + 0.246, v], 0.066, 8);
                metal.rod(0xe9b568, [u, y + 0.62, v], [u, y + 0.69, v], 0.052, 8);
            } else if (ultra) metal.rod(0x384c50, [u, y + 0.15, v], [u, y + 0.659, v], 0.018, 6);
            if (i === 0 || i === 8) lamp(b, u, y + 0.78, v, 0.078);
        }
    }
    // The noticeboard is mounted on the same posts as the illuminated cap.
    for (const x of [2.34, 3.56]) {
        rock.box(0x656371, x, 0.81, 1.61, 0.196, 0.294, 0.19);
        metal.box(0xca9156, x, 1.143, 1.61, 0.092, 0.08, 0.102);
    }
    metal.box(0x1e3c43, 2.95, 1.793, 1.61, 1.684, 0.063, 0.206);
    b.glow.box(0xf3bd72, 2.95, 1.756, 1.679, 1.43, 0.014, 0.031);
}
