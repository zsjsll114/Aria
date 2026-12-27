/* 山田酒店 · 店里的配达车。车辆原点在轮胎接地面正中，车头向 -X。
 * 轮圈、轮辐、挡泥板和脚架均是有尺寸的网格；与街道五金一次合批。
 * The whole bike lives on the 65 cm strip between the rail and kerb. */
import { THREE } from '../threeRef.js';

const tau = 2 * Math.PI;
const ink = 0x262539, steel = 0x797c8c, chrome = 0xd1d0cb;
const jade = 0x21877d, enamel = 0x0e5b55, mint = 0x70c8ac;
const ivory = 0xffedc8, leather = 0x75402c, honey = 0xe59f40;
const front = -0.54, rear = 0.53, axle = 0.331;

// One lathed section per wheel. Shared rings have smooth radial normals and
// preserve a thin cream sidewall even in a low-resolution settings preview.
function wheel(m, x, ultra) {
    const steps = ultra ? 36 : 28;
    const point = (a, r, z) => [x + Math.cos(a) * r, axle + Math.sin(a) * r, z];
    const shell = (profile, start, end, n) => {
        let prev;
        for (let i = 0; i <= n; i++) {
            const a = start + (end - start) * i / n;
            const ring = profile.map(([r, z, color]) => m.vertex(new THREE.Vector3(...point(a, r, z)), color));
            if (prev) for (let j = 0; j < ring.length - 1; j++) m.quad(prev[j], ring[j], ring[j + 1], prev[j + 1]);
            prev = ring;
        }
    };
    shell([[0.279, -0.014, steel], [0.305, -0.023, ink], [0.327, -0.014, ink],
        [0.331, 0, ink], [0.326, 0.015, ink], [0.309, 0.023, ink], [0.301, 0.022, ivory],
        [0.296, 0.021, ivory], [0.292, 0.02, ink], [0.279, 0.014, chrome], [0.279, -0.014, steel]], 0, tau, steps);
    const ahead = x < 0;
    shell([[0.343, -0.031, enamel], [0.361, -0.016, mint],
        [0.361, 0.016, jade], [0.343, 0.031, enamel]], ahead ? 0.09 : -0.29, ahead ? 2.51 : 3.0, steps / 2);
    const spokes = ultra ? 28 : 20;
    for (let i = 0; i < spokes; i++) {
        const a = i * tau / spokes, side = i % 2 ? 1 : -1;
        const h = a + side * 0.72;
        m.patch(point(h - 0.083, 0.019, side * 0.027), point(h + 0.083, 0.019, side * 0.027),
            point(a + 0.006, 0.281, 0), point(a - 0.006, 0.281, 0), side > 0 ? ink : steel, steel);
    }
    m.rod(steel, [x, axle, -0.059], [x, axle, 0.059], 0.03, 10);
    m.rod(chrome, [x, axle, 0.059], [x, axle, 0.068], 0.018, 6);
    m.box(honey, x + 0.193, 0.24, 0, 0.059, 0.022, 0.011);
    for (const s of [-1, 1]) {
        const z = s * 0.038;
        const stay = ahead ? 0.28 : 0;
        m.rod(steel, [x, axle, z], point(stay, 0.355, s * 0.022), 0.005, 4);
    }
}

function frame(m, ultra) {
    // Low step-through frame, double curved fork, rear triangle and cables.
    m.rod(jade, [-0.405, 0.659, 0], [-0.342, 0.856, 0], 0.034, 8);
    m.rod(chrome, [-0.342, 0.848, 0], [-0.296, 0.993, 0], 0.016, 8);
    m.pipe(jade, 0.023, [[-0.368, 0.791, 0], [-0.126, 0.532, 0], [-0.026, 0.43, 0], [0.137, 0.411, 0]], 10);
    m.pipe(enamel, 0.016, [[-0.383, 0.732, 0], [-0.244, 0.604, 0], [-0.126, 0.423, 0], [-0.027, 0.343, 0], [0.105, 0.279, 0]], 9);
    m.rod(jade, [0.104, 0.274, 0], [0.204, 0.696, 0], 0.024, 7);
    m.rod(chrome, [0.204, 0.679, 0], [0.229, 0.802, 0], 0.016);
    m.rod(ivory, [0.19, 0.637, 0], [0.20, 0.674, 0], 0.026, 7);
    m.rod(ink, [-0.35, 0.826, 0], [-0.342, 0.853, 0], 0.036, 8);
    for (const s of [-1, 1]) {
        const back = [rear, axle, s * 0.046];
        m.rod(enamel, [0.192, 0.648, 0.009 * s], [0.227, 0.619, 0.054 * s], 0.012, 5, true);
        m.rod(enamel, [0.227, 0.619, 0.054 * s], back, 0.011, 5);
        m.rod(enamel, [0.1, 0.278, s * 0.044], back, 0.014, 6, true);
        m.pipe(jade, 0.015, [[front, axle, s * 0.043], [-0.486, 0.381, s * 0.042],
            [-0.415, 0.624, s * 0.036], [-0.401, 0.679, 0]], 7);
        m.pipe(chrome, 0.012, [[-0.296, 0.986, 0], [-0.364, 1.026, s * 0.072],
            [-0.35, 1.08, s * 0.19], [-0.287, 1.074, s * 0.218]], 7);
        m.rod(leather, [-0.289, 1.074, 0.219 * s], [-0.166, 1.053, 0.238 * s], 0.02, 8);
        m.rod(steel, [-0.301, 1.075, 0.212 * s], [-0.197, 1.013, 0.222 * s], 0.006, 4);
        if (ultra) m.pipe(ink, 0.004, [[-0.295, 1.067, 0.202 * s], [-0.38, 0.908, 0.106 * s],
            [-0.346, 0.802, 0.047 * s], [-0.41, 0.67, 0.013 * s]], 9);
        // Upright, two-foot delivery stand. Rubber pads contact the tiles.
        m.rod(ink, [rear, axle, 0.069 * s], [0.591, 0.013, 0.115 * s], 0.011);
        m.box(ink, 0.591, 0.007, 0.115 * s, 0.078, 0.014, 0.026);
        m.rod(steel, [0.346, 0.721, s * 0.086], [rear, axle, s * 0.056], 0.008, 5, true);
        m.rod(steel, [0.712, 0.721, s * 0.086], [rear, axle, s * 0.056], 0.009, 5, true);
        m.rod(chrome, [0.20, 0.691, 0], [0.338, 0.716, s * 0.086], 0.009, 5, true);
        m.rod(steel, [0.338, 0.716, s * 0.086], [0.748, 0.716, s * 0.086], 0.011, 6);
    }
    m.box(ink, 0.591, 0.022, 0, 0.019, 0.02, 0.228);
    m.oval(honey, -0.342, 1.093, 0.163, 0.032, 0.025, 0.033);
    // Leather saddle with a curled cantle.
    m.oval(ink, 0.203, 0.795, 0, 0.142, 0.036, 0.089, true);
    m.oval(leather, 0.217, 0.814, 0, 0.125, 0.034, 0.095, true);
    m.oval(leather, 0.111, 0.807, 0, 0.074, 0.022, 0.038);
    for (const s of [-1, 1]) m.oval(honey, 0.246, 0.813, s * 0.089, 0.008);
}

function drive(m) {
    // Stamped chain guard follows both sprockets. Opposed crank arms leave
    // enough room for each pedal to clear the pavement and front wheel.
    m.rod(enamel, [0.107, 0.278, 0.041], [0.107, 0.278, 0.076], 0.099, 18);
    m.patch([0.106, 0.376, 0.068], [rear, 0.378, 0.068],
        [rear, 0.284, 0.068], [0.106, 0.18, 0.068], jade, enamel);
    m.rod(jade, [rear, axle, 0.044], [rear, axle, 0.069], 0.048, 12);
    m.patch([0.106, 0.376, 0.068], [rear, 0.378, 0.068],
        [rear, 0.378, 0.049], [0.106, 0.376, 0.049], mint, jade);
    m.patch([0.106, 0.18, 0.068], [rear, 0.284, 0.068],
        [rear, 0.284, 0.049], [0.106, 0.18, 0.049], enamel, ink);
    m.rod(ivory, [0.107, 0.352, 0.075], [0.535, 0.357, 0.072], 0.006, 4);
    m.rod(ink, [0.107, 0.278, -0.087], [0.107, 0.278, 0.089], 0.031, 10);
    for (const s of [-1, 1]) {
        const x = 0.107 - s * 0.095, y = 0.278 - s * 0.129;
        m.rod(chrome, [0.107, 0.278, s * 0.087], [x, y, s * 0.087], 0.012, 5);
        m.box(ink, x, y, s * 0.124, 0.068, 0.025, 0.088);
        m.box(honey, x, y, s * 0.168, 0.046, 0.014, 0.007);
    }
}

function basket(m, ultra) {
    // Tapered, open wire basket with a stamped rim, fork stays and headlamp.
    m.box(enamel, -0.605, 0.748, 0, 0.287, 0.018, 0.307);
    for (const s of [-1, 1]) {
        m.rod(steel, [front, axle, s * 0.051], [-0.676, 0.746, s * 0.128], 0.009, 5);
        m.rod(ink, [-0.365, 0.812, 0.027 * s], [-0.469, 0.761, 0.06 * s], 0.013);
        for (const t of [0.46, 1]) {
            const w = 0.143 + t * 0.03, d = 0.154 + t * 0.03, y = 0.754 + 0.24 * t;
            m.box(t === 1 ? enamel : steel, -0.605, y, s * d, w * 2, t === 1 ? 0.013 : 0.006, 0.009);
            m.box(t === 1 ? enamel : steel, -0.605 + s * w, y, 0, 0.009, t === 1 ? 0.013 : 0.006, d * 2);
        }
        const n = ultra ? 8 : 5;
        for (let j = 0; j <= n; j++) {
            const u = j * 2 / n - 1;
            m.rod(steel, [-0.605 + u * 0.143, 0.753, 0.154 * s], [-0.605 + u * 0.173, 0.994, 0.184 * s], 0.004, 3, true);
            if (j && j < n) m.rod(steel, [-0.605 + 0.143 * s, 0.753, 0.154 * u],
                [-0.605 + 0.173 * s, 0.994, 0.184 * u], 0.004, 3, true);
        }
    }
    m.box(ink, -0.739, 0.767, 0, 0.043, 0.068, 0.062);
    m.rod(steel, [-0.738, 0.764, 0], [-0.806, 0.764, 0], 0.049, 12);
    m.rod(ivory, [-0.806, 0.764, 0], [-0.814, 0.764, 0], 0.039, 12);
    m.box(ink, 0.826, 0.535, 0, 0.049, 0.078, 0.054);
    m.box(0xc93336, 0.853, 0.534, 0, 0.022, 0.054, 0.043);
}

export function deliveryCycle(m, ultra) {
    m.local([-2.798, 0.142, 1.802], [0, 0.026, 0], () => {
        for (const x of [front, rear]) wheel(m, x, ultra);
        frame(m, ultra);
        drive(m);
        basket(m, ultra);
        // Ash carrier boards and a tied canvas parcel.
        for (let i = -2; i <= 2; i++) m.box(i % 2 ? leather : 0xaa7047,
            0.539 + 0.086 * i, 0.729, 0, 0.081, 0.022, 0.228);
        m.box(0x534869, 0.552, 0.806, 0, 0.309, 0.132, 0.216);
        if (ultra) {
            m.box(ivory, 0.543, 0.815, 0.11, 0.082, 0.041, 0.009);
            m.box(enamel, 0.544, 0.814, 0.115, 0.059, 0.008, 0.004);
            for (const x of [0.466, 0.633]) m.box(honey, x, 0.811, 0.123, 0.026, 0.025, 0.008);
        }
        m.box(0x655a7d, 0.552, 0.849, 0, 0.316, 0.031, 0.222);
        for (const x of [0.466, 0.633]) {
            m.box(ivory, x, 0.874, 0, 0.013, 0.009, 0.23);
            for (const side of [-1, 1]) m.box(ivory, x, 0.801, 0.115 * side, 0.013, 0.163, 0.009);
        }
    });
}
