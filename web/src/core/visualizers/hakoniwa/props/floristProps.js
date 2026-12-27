/* Interior and streetside set dressing for しずく花店. Furniture, ceramics,
 * timber and metal are batched by finish rather than by individual trinket. */
import { DaylightCraft } from './daylightCraft.js';

const TAU = Math.PI * 2;
const iron = 0x243638, brass = 0xdca34e, copper = 0x945938, patina = 0x35726b;
const cream = 0xf5e5be, cedar = 0xb78655, walnut = 0x71452c, charcoal = 0x4e3830;
const petals = [0xef8251, 0xecc658, 0xa889be, 0xea94a2, 0xfff5ed];

// A fluted enamel wall clock at the back of the greenhouse. Its face is a
// genuine dial, with a stepped metal bezel, a pin and separate hands.
function clock(m) {
    const disc = (r, z0, z1, color) => m.rod(color, [0, 0, z0], [0, 0, z1], r, 36);
    disc(0.316, -0.03, 0.058, iron);
    disc(0.302, 0.058, 0.067, brass);
    disc(0.29, 0.067, 0.072, patina);
    disc(0.267, 0.072, 0.076, cream);
    for (let i = 0; i < 60; i++) {
        const length = i % 5 === 0 ? 0.049 : 0.014;
        m.local([0, 0, 0.077], [0, 0, TAU * i / 60], () => {
            m.box(i % 5 ? copper : iron, 0, 0.249 - length / 2, 0, i % 5 ? 0.004 : 0.015, length, 0.003);
        });
    }
    m.rod(iron, [0.036, -0.025, 0.083], [-0.12, 0.078, 0.083], 0.012);
    m.rod(iron, [-0.022, -0.012, 0.088], [0.175, 0.093, 0.088], 0.008);
    m.rod(0xa03726, [0.012, 0.085, 0.093], [-0.036, -0.202, 0.093], 0.004);
    disc(0.021, 0.08, 0.104, brass);
}

function trellis(b, m, ultra) {
    // Greenhouse wall, set in front of the rear glazing. Half-open strips
    // preserve the view from outside without a blank white void in macro.
    b.box(walnut, 0, 0.756, -2.311, 4.39, 0.11, 0.15);
    b.box(walnut, 0, 3.027, -2.311, 4.39, 0.108, 0.15);
    for (let i = -4; i <= 4; i++) {
        b.box(i % 2 ? cedar : walnut, i * 0.52, 1.90, -2.322, 0.049, 2.23, 0.062);
    }
    for (let i = 0; i < 13; i++) {
        b.box(i % 2 ? 0x906140 : 0xb48452, 0, 0.831 + i * 0.175, -2.365, 4.28, 0.043, 0.032);
    }
    for (const s of [-1, 1]) {
        // A pair of roll-up bamboo shades with tied linen cords.
        for (let j = 0; j < 21; j++) {
            b.box(j % 2 ? 0xdfbd7c : 0xc79c60, s * 1.55, 2.91 - j * 0.058, -2.270, 0.92, 0.049, 0.019);
        }
        for (const x of [1.23, 1.87]) b.box(0x8c693a, x * s, 2.33, -2.255, 0.013, 1.30, 0.012);
        b.rod(cedar, [1.057 * s, 1.692, -2.26], [2.04 * s, 1.692, -2.26], 0.045, 10);
        for (let i = 0; i < 4; i++) {
            const x = (0.63 + 0.43 * i) * s;
            const low = 1.32 + 0.36 * (i % 3);
            b.garland([[x, 3.05, -2.23], [x + 0.09, 2.61, -2.13], [x - 0.07, 2.12, -2.127],
                [x + s * 0.124, low, -2.174]], ultra ? 38 : 23, 0.166, i, petals[i]);
        }
        b.garland([[0, 2.91, -2.26], [0.54 * s, 2.68, -2.13], [1.36 * s, 2.56, -2.126],
            [2.13 * s, 2.93, -2.18]], ultra ? 46 : 29, 0.175, 3, 0xfff3d4);
        // Flat paper seed packets clipped to a cord, individual hangers.
        for (let i = 0; i < 3; i++) {
            const x = s * (0.458 + i * 0.21);
            const y = 1.44 + i * 0.051;
            b.rod(walnut, [x, y + 0.102, -2.174], [x, 1.706, -2.369], 0.006);
            b.local([x, y, -2.164], [0.06, 0, Math.sin(i + s) * 0.14], () => {
                b.box(cream, 0, 0, 0, 0.147, 0.22, 0.01);
                b.box(petals[i], 0, 0.073, 0.007, 0.127, 0.044, 0.004);
                b.box(cedar, 0, 0.104, 0.012, 0.021, 0.053, 0.025);
                b.box(patina, 0, -0.078, 0.007, 0.088, 0.008, 0.004);
                b.local([0, -0.022, 0.011], [Math.PI / 2, 0, 0], () => b.bloom(0, 0, 0, 0.054, petals[i]));
            });
        }
    }
    m.local([0, 2.058, -2.282], [0, 0, 0], () => clock(m));
}

function floristTools(b, ultra) {
    // Glazed stoneware jars on the pegboard, real handles and hollow lips.
    for (const [x, y, r, col] of [[-0.48, 2.08, 0.055, cream], [0.32, 2.11, 0.065, 0xbb744c]]) {
        b.turned(x, y, -0.22, [[-0.01, r, col], [0.006, r + 0.004, cream], [0.006, r - 0.01, col]], 12);
        b.rod(charcoal, [x, y, -0.22], [x, y + 0.001, -0.22], r - 0.007, 12);
        b.pipe(col, 0.008, [[x + r - 0.01, y - 0.014, -0.22], [x + r + 0.038, y - 0.023, -0.22],
            [x + r + 0.026, y - 0.064, -0.22], [x + r - 0.016, y - 0.078, -0.22]], 9);
    }
    // Wrapping station: diagonally laid kraft, a bunch in progress and twine.
    b.local([-0.32, 0.876, 0.036], [0, 0.36, 0], () => {
        b.box(0xc99659, 0, 0, 0, 0.58, 0.007, 0.41);
        b.patch([-0.25, 0.005, 0.08], [0.11, 0.005, 0.172], [0.11, 0.08, 0.084], [-0.25, 0.035, 0.02], 0xe6c48b);
        for (let j = -2; j <= 2; j++) {
            const head = [0.129 + 0.063 * Math.cos(2.7 * j), 0.055 + 0.036 * Math.sin(j), 0.067 * j];
            b.rod(0x4f7335, [-0.22, 0.018, -j * 0.01], head, 0.004);
            b.bloom(...head, 0.053, petals[j + 2], j);
            b.leaf([0, 0.035, 0], [head[0] + 0.05, 0.054, head[2] - 0.04], 0.032, 0x5b853c);
        }
    });
    b.turned(0.24, 0.87, 0.18, [[0, 0.052, cedar], [0.026, 0.052, cream], [0.086, 0.052, cream],
        [0.104, 0.052, cedar], [0.104, 0.018, charcoal], [0.018, 0.018, charcoal]], 14);
    if (ultra) {
        b.pipe(cream, 0.003, [[0.245, 0.899, 0.231], [0.155, 0.874, 0.29], [0.13, 0.872, 0.354],
            [0.041, 0.852, 0.372], [0.04, 0.744, 0.373]], 10);
        for (const x of [-0.32, -0.06, 0.28, 0.58]) b.box(brass, x, 1.599, -0.257, 0.024, 0.021, 0.072);
    }
    for (const x of [-0.82, 0.82]) {
        b.rod(walnut, [x, 1.78, -0.28], [x, 1.93, -0.14], 0.02);
        b.box(walnut, x, 0.999, -0.32, 0.038, 0.252, 0.04);
    }
    b.box(iron, 0.644, 1.067, 0.08, 0.084, 0.022, 0.024);
    b.box(brass, 0.692, 1.067, 0.08, 0.014, 0.026, 0.029);
    for (let i = 0; i < 9; i++) {
        const a = TAU * i / 9;
        b.oval(brass, -0.56 + 0.14 * Math.sin(a), 0.522, 0.58 + 0.14 * Math.cos(a), 0.006);
    }
}

function plantRack(b, width, header, ultra) {
    for (const s of [-1, 1]) {
        const x = width * s * 0.46;
        b.rod(walnut, [x, 0.22, -0.21], [x, 0.72, 0.18], 0.017);
        b.rod(walnut, [x, 0.22, 0.21], [x, 0.72, -0.18], 0.017);
        for (const z of [-0.237, 0.237]) {
            b.box(iron, x, 0.034, z, 0.055, 0.067, 0.054);
            b.box(cedar, x, 0.897, z * 0.628, 0.059, 0.026, 0.06);
        }
        if (header) {
            b.box(walnut, s * width * 0.327, 1.25, -0.156, 0.022, 0.215, 0.048);
            b.oval(brass, s * width * 0.299, 1.25, -0.138, 0.012);
        }
    }
    if (header) {
        for (const y of [1.152, 1.348]) b.box(walnut, 0, y, -0.16, width * 0.666, 0.023, 0.045);
    }
    for (let tier = 0; tier < 2; tier++) {
        const y = 0.24 + 0.44 * tier;
        const w = width - 0.06 * tier;
        b.box(walnut, 0, y - 0.016, 0.178, w, 0.058, 0.024);
        b.box(cedar, 0, y + 0.009, 0.193, w, 0.014, 0.017);
        for (const s of [-1, 1]) b.oval(brass, s * width * 0.46, y - 0.004, 0.254 - tier * 0.044, 0.011);
        const n = Math.max(3, Math.floor(w / 0.38));
        for (let k = 0; k < n; k++) {
            const x = -w * 0.36 + 0.72 * w * k / (n - 1);
            b.local([x, y - 0.009, 0.197], [-0.14, 0, 0], () => {
                b.box(cream, 0, 0, 0, 0.115, 0.062, 0.005);
                b.box(patina, 0, 0.011, 0.003, 0.069, 0.007, 0.003);
                b.box(petals[(tier + k) % 5], -0.047, 0, 0.004, 0.014, 0.045, 0.003);
                if (ultra) b.box(charcoal, -0.003, -0.011, 0.004, 0.05, 0.006, 0.003);
            });
        }
    }
}

function flowerCart(b) {
    for (const s of [-1, 1]) {
        b.box(walnut, 0, 0.324, s * 0.175, 0.825, 0.046, 0.048);
        // Triangular bearing support connects the previously free-floating axle.
        for (const l of [-1, 1]) {
            b.rod(iron, [-0.22 + l * 0.128, 0.329, s * 0.175], [-0.22, 0.19, s * 0.179], 0.021);
            const x = l * 0.41;
            b.box(iron, x, 0.458, s * 0.265, 0.046, 0.201, 0.019);
            b.box(iron, l * 0.428, 0.458, s * 0.248, 0.016, 0.201, 0.051);
            for (const y of [0.44, 0.54]) b.oval(brass, x, y, s * 0.279, 0.009);
        }
        b.rod(brass, [-0.22, 0.19, s * 0.313], [-0.22, 0.19, s * 0.34], 0.036, 12);
        b.rod(iron, [-0.22, 0.19, s * 0.34], [-0.22, 0.19, s * 0.349], 0.021);
        b.rod(walnut, [0.73, 0.58, s * 0.098], [0.73, 0.58, s * 0.226], 0.024, 10);
        b.garland([[-0.23, 0.613, s * 0.09], [-0.149, 0.591, s * 0.264],
            [0.026, 0.486, s * 0.289], [0.07, 0.31, s * 0.288]], 18, 0.077, 2, 0xffdc79);
    }
    for (const y of [0.022, 0.162, 0.206]) {
        b.rod(0x93a7a8, [-0.56, y, 0.26], [-0.56, y + 0.008, 0.26], 0.102, 14);
    }
    b.rod(0x324952, [-0.56, 0.217, 0.26], [-0.56, 0.22, 0.26], 0.081, 14);
}

// A real swinging wire cradle is baked in the basket's own space, never
// welded to the glasshouse. The fronds, ivy and basket move as one.
export function dressHangingBasket(basket, chainLength, ultra) {
    const b = new DaylightCraft();
    const y = -chainLength;
    for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3;
        const p = (r, dy) => [r * Math.cos(a), y - dy, r * Math.sin(a)];
        b.pipe(iron, 0.004, [p(0.194, 0), p(0.178, 0.079), p(0.126, 0.149), p(0.054, 0.186), p(0, 0.193)], 8);
        if (i % 2 === 0) {
            b.garland([p(0.086, -0.014), p(0.25, -0.006), p(0.291, 0.154), p(0.279, 0.342 + i * 0.056)],
                ultra ? 19 : 11, 0.09, i, i === 2 ? 0xfbeacb : null);
        }
    }
    b.oval(brass, 0, y - 0.194, 0, 0.021, 0.03, 0.021);
    b.finish(basket, 'hanging_cradle');
}

function streetside(b, m, a, ultra) {
    m.on(a.postbox, () => {
        for (let j = 0; j < 6; j++) {
            const x = 0.19 * Math.sin(j * TAU / 6), z = 0.19 * Math.cos(j * TAU / 6);
            m.rod(iron, [x, 0.069, z], [x, 0.085, z], 0.013);
        }
        m.turned(0, 0, 0, [[0.17, 0.112, iron], [0.192, 0.112, iron], [0.21, 0.10, copper]], 14);
        m.box(0x7e211c, 0.179, 0.875, 0, 0.036, 0.41, 0.199);
        m.box(0xb32b23, 0.198, 0.875, 0, 0.012, 0.384, 0.182);
        m.rod(brass, [0.204, 0.894, 0.059], [0.212, 0.894, 0.059], 0.023, 12);
        m.box(iron, 0.213, 0.891, 0.059, 0.008, 0.02, 0.007);
        for (const y of [0.746, 0.991]) m.box(0x8f211e, 0.2, y, -0.081, 0.021, 0.047, 0.041);
        m.box(0xd26441, 0, 1.085, 0.239, 0.184, 0.007, 0.011);
        for (const x of [-0.096, 0.096]) m.oval(brass, x, 1.116, 0.242, 0.008);
    });
    b.on(a.bench, () => {
        for (const x of [-0.48, 0.48]) {
            b.rod(walnut, [x, 0.57, -0.127], [x, 0.599, 0.141], 0.026, 10);
            for (const [y, z] of [[0.56, -0.157], [0.67, -0.187], [0.78, -0.217]]) {
                b.oval(brass, x, y, z, 0.009);
            }
        }
        // A broad straw hat with a grosgrain ribbon and loose ties.
        b.turned(0.132, 0.428, 0.051, [[0.004, 0.074, cedar], [0.002, 0.16, 0xebc27a],
            [0.009, 0.179, cream], [0.018, 0.178, cedar], [0.024, 0.104, 0xe9ba71],
            [0.034, 0.101, 0x883f33], [0.057, 0.098, 0x883f33], [0.062, 0.097, 0xe6ba72],
            [0.096, 0.091, 0xd2a058], [0.113, 0.072, cream], [0.118, 0.008, 0xe1b570]], 24);
        for (const s of [-1, 1]) b.leaf([0.163, 0.49, 0.139], [0.192 + 0.04 * s, 0.441, 0.206], 0.016, 0xa63f2a);
    });
    m.on(a.boardGroup, () => {
        for (const s of [-1, 1]) {
            m.box(iron, s * 0.586, 1.38, 0.065, 0.025, 0.831, 0.023);
            m.box(patina, 0, 1.38 + s * 0.405, 0.069, 1.18, 0.024, 0.02);
            m.box(iron, s * 0.55, 0.124, 0, 0.077, 0.08, 0.077);
            m.box(copper, 0.607, 1.38 + s * 0.214, 0.063, 0.034, 0.085, 0.026);
            for (const x of [-0.524, 0.524]) m.oval(brass, x, 1.38 + s * 0.361, 0.065, 0.013);
        }
        m.box(iron, 0, 1.835, 0.278, 1.496, 0.05, 0.024);
        for (let k = -3; k <= 3; k++) {
            const x = k * 0.217;
            m.rod(patina, [x, 1.995, -0.18], [x, 1.889, 0.278], 0.013);
        }
    });
    m.on(a.easelGroup, () => {
        for (const s of [-1, 1]) {
            m.rod(brass, [s * 0.162, 0.879, 0], [s * 0.241, 0.879, 0], 0.015, 8);
            for (const z of [-0.17, 0.17]) m.box(iron, s * 0.26, 0.024, z, 0.048, 0.041, 0.041);
            m.oval(brass, s * 0.26, 0.827, 0.029, 0.008);
        }
    });
    b.on(a.frontRail, () => {
        for (const x of [-0.93, -0.42, 0.42, 0.93]) {
            b.rod(0x708488, [x, 0.421, 0], [x, 0.783, 0], 0.009);
        }
        // Timber herb trough hooked over the guardrail.
        b.box(walnut, 0.52, 0.669, -0.119, 0.79, 0.179, 0.19);
        b.box(charcoal, 0.52, 0.76, -0.119, 0.752, 0.025, 0.156);
        for (let i = 0; i < 12; i++) {
            const x = 0.16 + i * 0.065;
            b.box(i % 3 ? cedar : 0x92542d, x, 0.672, -0.017, 0.059, 0.182, 0.017);
            b.garland([[x, 0.757, -0.126], [x - 0.04, 0.861, -0.074],
                [x + 0.021, 0.842 + 0.064 * Math.sin(i), 0.028], [x, 0.755, 0.076]], ultra ? 9 : 6, 0.083,
            i, i % 2 ? 0xe85e49 : cream);
        }
        for (const x of [0.211, 0.831]) {
            b.pipe(iron, 0.009, [[x, 0.577, -0.221], [x, 0.574, -0.119], [x, 0.599, 0.026],
                [x, 0.784, 0.034], [x, 0.801, -0.034], [x, 0.76, -0.054]], 12);
        }
    });
    for (const pole of [a.poleL, a.poleR]) {
        m.on(pole, () => {
            for (const y of [1.19, 3.422, 4.41, 5.62]) {
                const r = 0.149 - 0.0085 * y;
                m.turned(0, y, 0, [[-0.018, r - 0.002, iron], [0.009, r, 0x77898e], [0.021, r, 0x384346]], 15);
                m.box(iron, r, y, 0, 0.027, 0.057, 0.08);
                m.oval(brass, r + 0.018, y, 0, 0.016);
            }
        });
    }
}

function pavements(b, m, a) {
    for (const x of [-4.10, 1.25]) {
        for (const dz of [-0.114, 0, 0.114]) m.box(0x67757a, x, 0.03, 3.22 + dz, 0.56, 0.012, 0.013);
        for (let j = -7; j <= 7; j++) m.box(0x556064, x + 0.039 * j, 0.03, 3.22, 0.015, 0.011, 0.237);
    }
    for (let j = 0; j < 9; j++) b.box(0xe8b43f, 1.792 + 0.086 * j, 0.16, 2.66, 0.029, 0.009, 0.31);
    for (let k = 0; k < 11; k++) {
        const p = (u, r) => [3.02 + Math.sin(u) * r, 0.019, 2.07 + Math.cos(u) * r];
        const lo = 1.571 * k / 11, hi = 1.571 * (k + 1) / 11;
        b.patch(p(lo, 1.0), p(hi, 1.0), p(hi, 1.34), p(lo, 1.34), 0x848789, 0xa4a8ad);
    }
    m.on(a.manhole, () => {
        for (let k = 0; k < 20; k++) {
            m.local([0, 0.03, 0], [0, TAU * k / 20, 0], () => {
                m.box(0x556168, 0, 0, 0.302, 0.051, 0.009, 0.036);
                if (k % 2) m.box(0x5f686f, 0, 0, 0.139, 0.027, 0.009, 0.132);
            });
        }
        m.rod(0x63696b, [0, 0.026, 0], [0, 0.039, 0], 0.036, 10);
    });
    b.on(a.treeBed, () => {
        for (let j = 0; j < 4; j++) b.local([0, 0.107, 0], [0, j * Math.PI / 2, 0], () => {
            for (let k = 0; k < 4; k++) {
                const x = -0.39 + k * 0.273;
                b.box(k % 2 ? 0x947c69 : 0xb8a894, x, 0.024, 0.543, 0.266, 0.068, 0.111);
                b.rod(0x5c4430, [0, 0.18, 0], [x, 0.01, 0.32], 0.047);
                for (let i = 0; i < 8; i++) {
                    const t = i * TAU / 8;
                    b.leaf([x, 0.017, 0.409], [x + 0.135 * Math.cos(t), 0.10 + 0.058 * Math.sin(3 * t),
                        0.41 + 0.13 * Math.sin(t)], 0.036, i % 3 ? 0x608444 : 0x8fa64f, 0.071);
                }
            }
        });
    });
}

export function dressFlorist(b, m, assets, ultra) {
    const { gh, workbench, rightFlowerBench, innerRack1, outRack1, outRackSide, barrow } = assets;
    b.on(gh, () => m.on(gh, () => trellis(b, m, ultra)));
    b.on(workbench, () => floristTools(b, ultra));
    for (const rack of [innerRack1, outRack1, outRackSide]) {
        b.on(rack, () => plantRack(b, rack.userData.assetMeta.size[0], rack === innerRack1, ultra));
    }
    b.on(rightFlowerBench, () => {
        for (const x of [-0.204, 0.204]) {
            b.box(walnut, x, 0.164, 0, 0.024, 0.064, 3.24);
            for (let i = -3; i <= 3; i++) {
                b.box(cream, x * 1.068, 0.158, i * 0.44, 0.009, 0.05, 0.139);
                b.box(patina, x * 1.091, 0.156, i * 0.44, 0.003, 0.015, 0.094);
            }
        }
    });
    b.on(barrow, () => flowerCart(b));
    streetside(b, m, assets, ultra);
    pavements(b, m, assets);
}
