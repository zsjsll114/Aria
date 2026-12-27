import { THREE } from '../threeRef.js';
import { TAU } from './fieldCraft.js';

const bronze = 0xbe8c49,
    gold = 0xffcc74,
    woodTone = 0x9b613d,
    ink = 0x203745;

// The fold-out writing desk shares its datum with the printed star map.
export function atlasDesk({ wood, metal, panel, glow }, ultra) {
    const x = -0.86;
    wood.soft(woodTone, x, 1.7, -1.48, 1.32, 0.082, 0.574, 0.04);
    wood.box(0x593423, x, 1.414, -1.498, 1.164, 0.516, 0.472);
    wood.box(woodTone, x, 1.157, -1.5, 1.22, 0.095, 0.49);
    for (const dx of [-0.286, 0.286])
        for (const y of [1.297, 1.532]) {
            wood.box(0xb98155, x + dx, y, -1.248, 0.531, 0.202, 0.043);
            wood.box(0x925334, x + dx, y, -1.22, 0.471, 0.14, 0.016);
            metal.box(bronze, x + dx, y, -1.201, 0.167, 0.061, 0.023);
            metal.rod(gold, [x + dx, y, -1.204], [x + dx, y, -1.153], 0.024, 8);
        }
    const frame = (dx, dy, dz) => [x + dx, 2.31 + 0.995 * dy + 0.1 * dz, -1.65 - 0.1 * dy + 0.995 * dz];
    wood.add(new THREE.BoxGeometry(1.165, 1.157, 0.062).rotateX(-0.1), woodTone, ...frame(0, 0, -0.044));
    for (const d of [-1, 1]) {
        metal.beam(bronze, frame(d * 0.547, -0.558, 0), frame(d * 0.547, 0.558, 0), 0.047, 0.041);
        metal.beam(bronze, frame(-0.56, d * 0.542, 0), frame(0.56, d * 0.542, 0), 0.052, 0.044);
        for (const sign of [-1, 1])
            metal.rod(
                gold,
                frame(d * 0.545, sign * 0.548, 0.017),
                frame(d * 0.545, sign * 0.548, 0.036),
                0.023,
                6
            );
    }
    // Brass picture light and a pair of swept brackets.
    for (const d of [-1, 1])
        metal.pipe(
            0x85562e,
            0.014,
            [frame(0.31 * d, 0.543, 0), frame(0.31 * d, 0.625, 0.05), frame(0.31 * d, 0.62, 0.177)],
            6
        );
    metal.rod(0x285452, frame(-0.411, 0.621, 0.175), frame(0.411, 0.621, 0.175), 0.046, 16);
    glow.rod(0xffe2a6, frame(-0.371, 0.586, 0.175), frame(0.371, 0.586, 0.175), 0.023, 10);

    const book = (cx, y, cz, color) => {
        panel.box(0xffe4ac, cx, y, cz, 0.245, 0.049, 0.193);
        panel.box(color, cx - 0.123, y, cz, 0.023, 0.068, 0.215);
        for (const d of [-1, 1]) {
            panel.box(color, cx, y + d * 0.031, cz, 0.273, 0.012, 0.216);
            if (ultra) metal.box(bronze, cx + d * 0.098, y + 0.038, cz, 0.008, 0.003, 0.209);
        }
    };
    book(-1.28, 1.778, -1.385, 0x315358);
    book(-1.253, 1.852, -1.395, 0x88392b);
    // Notebook with folded leaves and inked entries.
    for (const d of [-1, 1]) {
        const page = (u, v, h = 0) => [-0.828 + d * u, 1.771 + u * 0.153 + h, -1.38 + v];
        panel.face(0xffe5ba, page(0, -0.111), page(0.176, -0.111), page(0.176, 0.111), page(0, 0.111));
        panel.face(
            0xcfaa79,
            page(0, 0.111),
            page(0.176, 0.111),
            page(0.176, 0.111, -0.031),
            page(0, 0.111, -0.026)
        );
        if (ultra)
            for (let j = 0; j < 7; j++) {
                const v = j * 0.025 - 0.074;
                panel.face(
                    ink,
                    page(0.019, v, 0.002),
                    page(0.14, v, 0.002),
                    page(0.14, v + 0.005, 0.002),
                    page(0.019, v + 0.005, 0.002)
                );
            }
    }
    metal.rod(ink, [-0.61, 1.74, -1.51], [-0.505, 1.754, -1.242], 0.009, 6);
    metal.turned(
        -0.463,
        1.745,
        -1.483,
        [
            [0, 0.06, ink],
            [0.078, 0.06, ink],
            [0.099, 0.036, bronze],
            [0.131, 0.037, gold],
            [0.134, 0.001, ink],
        ],
        12
    );
    if (ultra) {
        const tube = (dx, dy) => [-0.333 + dx, dy, -1.434];
        metal.rod(0x905134, tube(-0.011, 1.76), tube(0.019, 1.962), 0.009, 6);
        metal.rod(bronze, tube(0.013, 1.901), tube(0.019, 1.966), 0.012, 6);
        panel.turned(
            -0.338,
            1.744,
            -1.434,
            [
                [0, 0.05, ink],
                [0.107, 0.059, 0x327477],
                [0.117, 0.059, gold],
                [0.117, 0.047, ink],
            ],
            14
        );
    }
}

export function ephemeris({ wood, metal, panel, glow }, ultra) {
    // The second bay holds a small heliocentric orrery with offset planets.
    const x = 1.846,
        z = -1.485;
    wood.turned(
        x,
        1.107,
        z,
        [
            [0, 0.295, woodTone],
            [0.084, 0.31, woodTone],
            [0.142, 0.172, bronze],
            [0.404, 0.161, woodTone],
            [0.472, 0.377, woodTone],
            [0.531, 0.383, woodTone],
            [0.538, 0.001, woodTone],
        ],
        24
    );
    metal.turned(
        x,
        1.646,
        z,
        [
            [0, 0.278, ink],
            [0.062, 0.275, bronze],
            [0.102, 0.202, gold],
            [0.11, 0.046, bronze],
            [0.562, 0.028, gold],
        ],
        20
    );
    glow.oval(0xffda83, x, 2.204, z, 0.106, 0.106, 0.106);
    const colors = [0xce854c, 0x599fbc, 0xbd4731, 0xe6b859];
    for (let i = 0; i < (ultra ? 4 : 3); i++) {
        const a = i * 2.475 + 0.32,
            r = 0.154 + 0.081 * i,
            y = 1.806 + i * 0.051;
        const px = x + r * Math.cos(a),
            pz = z + r * Math.sin(a);
        metal.rod(bronze, [x, y, z], [px, y, pz], 0.013, 7);
        metal.rod(gold, [px, y, pz], [px, 2.105, pz], 0.011, 7);
        const size = 0.035 + 0.01 * i;
        panel.oval(colors[i], px, 2.103, pz, size, size, size);
        if (ultra) {
            const path = Array.from({ length: 25 }, (_, j) => [
                x + r * Math.cos((TAU * j) / 24),
                y,
                z + r * Math.sin((TAU * j) / 24),
            ]);
            metal.pipe(bronze, 0.007, path, 24);
        }
    }
}
