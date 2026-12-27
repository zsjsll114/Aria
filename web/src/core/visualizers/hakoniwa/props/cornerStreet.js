/* Street furniture for the corner block. Light face, lettering and wiring
 * remain under the existing scene controllers; only the fittings are baked. */
import { THREE } from '../threeRef.js';
import { deliveryCycle } from './cornerCycle.js';

const ink = 0x282438, steel = 0x606275, zinc = 0xb7b8c5;
const red = 0xbf332e, orange = 0xe6a22e, chalk = 0xeee9e0;
const tau = Math.PI * 2;

function pedestrian(m) {
    m.turned(0, 0, 0, [[0.048, 0.12, ink], [0.078, 0.117, zinc], [0.094, 0.102, steel],
        [0.098, 0.092, ink], [0.153, 0.079, steel]], 14);
    for (const y of [0.318, 1.081, 1.36, 1.663, 2.102, 2.816, 3.31, 3.871]) {
        const r = 0.077 - 0.003 * y;
        m.turned(0, y, 0, [[-0.015, r, ink], [0.014, r + 0.005, zinc], [0.021, r, ink]], 12);
    }
    m.rod(ink, [0, 3.883, 0], [0, 3.93, 0], 0.071, 14);
    m.rod(zinc, [0, 3.93, 0], [0, 3.957, 0], 0.062, 14);
    m.box(steel, 0.146, 3.401, 0.074, 0.395, 0.04, 0.266);
    for (const s of [-1, 1]) {
        for (const y of [3.054, 3.384]) {
            m.patch([0.14 + s * 0.149, y, 0.186], [0.14 + s * 0.149, y, 0.315],
                [0.14 + s * 0.149, y - 0.046, 0.315], [0.14 + s * 0.149, y - 0.138, 0.186], ink);
        }
        for (const y of [2.798, 3.331]) {
            m.box(steel, 0.14 + s * 0.18, y, 0.028, 0.014, 0.069, 0.089);
            m.oval(zinc, 0.14 + s * 0.19, y, 0.032, 0.009, 0.013, 0.013);
        }
        m.box(ink, s * 0.107, 1.24, 0.186, 0.012, 0.251, 0.027);
        m.oval(zinc, s * 0.082, 1.107, 0.194, 0.009);
        for (const y of [1.601, 2.162]) m.oval(zinc, s * 0.093, y, 0.122, 0.009);
    }
    m.box(ink, 0, 1.299, 0.199, 0.101, 0.031, 0.014);
    m.box(0xffac34, 0, 1.299, 0.21, 0.061, 0.012, 0.008);
    m.box(steel, 0, 1.391, 0.135, 0.237, 0.023, 0.19);
    m.pipe(ink, 0.012, [[0.032, 1.21, 0.066], [0.093, 1.417, 0], [0.053, 1.89, -0.047],
        [0.059, 2.524, -0.047], [0.145, 2.697, -0.008], [0.124, 2.772, 0.022]], 21);
}

function streetPole(m) {
    m.rod(steel, [0, 0, 0], [0, 0.072, 0], 0.159, 16);
    m.rod(ink, [0, 5.738, 0], [0, 5.775, 0], 0.091, 14);
    for (const y of [0.138, 1.635, 2.69, 3.82, 4.451, 5.225]) {
        const r = 0.128 - 0.005 * y;
        m.turned(0, y, 0, [[-0.02, r, ink], [0.017, r, zinc], [0.024, r - 0.01, steel]], 12);
    }
    for (const s of [-1, 1]) {
        m.rod(ink, [0, 4.922, 0], [0, 5.204, s * 0.379], 0.014);
        m.rod(ink, [0, 4.212, 0], [0, 4.462, s * 0.256], 0.013);
        m.box(steel, -0.48, 0.643, -0.020 + s * 0.178, 0.429, 1.154, 0.012);
        m.box(steel, -0.25, 0.628, -0.021 + s * 0.146, 0.031, 1.167, 0.019);
        m.box(ink, 0.054, 3.28, 0.26 + s * 0.202, 0.018, 1.671, 0.016);
        for (const y of [2.489, 4.069]) m.oval(zinc, 0.056, y, 0.261 + s * 0.169, 0.012);
        for (const y of [4.292, 5.274]) m.oval(zinc, 0.18, y, s * 0.108, 0.009);
    }
    for (let i = 0; i < 9; i++) m.box(ink, -0.48, 0.142 + i * 0.066, 0.169, 0.26, 0.018, 0.012);
    m.box(ink, -0.48, 0.047, -0.02, 0.44, 0.091, 0.379);
    m.box(zinc, -0.48, 1.251, -0.02, 0.451, 0.036, 0.387);
    m.box(steel, -0.47, 0.859, 0.166, 0.287, 0.215, 0.013);
    m.box(ink, -0.47, 0.902, 0.176, 0.238, 0.079, 0.012);
    m.box(0x69a991, -0.495, 0.902, 0.184, 0.148, 0.035, 0.008);
    m.rod(red, [0.176, 1.392, -0.004], [0.176, 1.572, 0.166], 0.013);
    m.turned(-0.22, 4.389, -0.06, [[0, 0.163, steel], [0.026, 0.173, ink], [0.038, 0.163, zinc],
        [0.052, 0.159, steel]], 16);
    for (let i = 0; i < 11; i++) {
        const a = tau * i / 11;
        m.box(steel, -0.22 + 0.161 * Math.sin(a), 4.631, -0.06 + 0.161 * Math.cos(a), 0.021, 0.318, 0.021);
    }
    for (const s of [-1, 1]) {
        m.pipe(ink, 0.012, [[-0.237, 4.878, s * 0.054], [-0.205, 5.011, s * 0.122],
            [-0.169, 5.052, s * 0.311], [0, 5.302, s * 0.36]], 11);
    }
    m.pipe(ink, 0.016, [[-0.224, 4.392, -0.09], [-0.134, 4.156, -0.091],
        [-0.115, 3.293, -0.078], [-0.127, 1.606, -0.064], [-0.337, 1.253, -0.042]], 20);
}

function guardrail(m, span, height) {
    for (const x of [-span / 2 + 0.06, 0, span / 2 - 0.06]) {
        for (const y of [0.046, 0.48 * height, height - 0.05]) {
            m.rod(steel, [x, y - 0.014, 0], [x, y + 0.014, 0], 0.037, 8);
        }
        m.oval(zinc, x, height - 0.048, 0.029, 0.011);
    }
    m.box(ink, 0.273, 0.49 * height, 0.022, 0.132, 0.073, 0.023);
    m.box(orange, 0.273, 0.49 * height, 0.038, 0.119, 0.058, 0.014);
}

export function dressStreet(b, m, a, ultra) {
    deliveryCycle(m, ultra);
    m.on(a.alleyPole, () => streetPole(m));
    m.on(a.pedSignal, () => pedestrian(m));
    m.on(a.frontBarrier, () => guardrail(m, 1.88, 0.66));
    if (a.rightBarrier) m.on(a.rightBarrier, () => guardrail(m, 1.44, 0.68));
    m.on(a.coneBarSet, () => {
        for (const x of [-0.83, 0.83]) {
            m.turned(x, 0.046, 0, [[0, 0.148, ink], [0.02, 0.149, red], [0.032, 0.128, red]], 14);
            m.turned(x, 0.609, 0, [[0, 0.028, red], [0.035, 0.026, red], [0.041, 0.017, ink]], 12);
            m.rod(ink, [x, 0.644, 0], [x, 0.65, 0], 0.018, 10);
            m.rod(ink, [x * 0.935, 0.511, 0], [x * 0.887, 0.511, 0], 0.032, 8);
        }
    });
    for (const x of [0.12, 0.68]) {
        m.turned(x, 0.18, 1.90, [[0, 0.076, steel], [0.043, 0.073, ink], [0.065, 0.058, ink]], 14);
        m.rod(chalk, [x, 0.788, 1.90], [x, 0.812, 1.90], 0.054, 14);
        for (const s of [-1, 1]) for (const f of [-1, 1]) m.oval(zinc, x + s * 0.069, 0.184, 1.9 + f * 0.069, 0.009);
    }
    for (const [x, z, angle] of [[-0.52, 2.34, 0], [1.76, 0.62, Math.PI / 2]]) {
        m.local([x, 0.029, z], [0, angle, 0], () => {
            for (const s of [-1, 1]) m.box(steel, 0, 0, s * 0.106, 0.564, 0.014, 0.014);
            for (let j = -7; j <= 7; j++) m.box(ink, j * 0.038, 0, 0, 0.014, 0.011, 0.197);
        });
    }
    m.on(a.manhole, () => {
        m.add(new THREE.TorusGeometry(0.394, 0.008, 4, 24).rotateX(Math.PI / 2), ink, 0, 0.031, 0);
        for (let j = 0; j < 12; j++) m.local([0, 0.031, 0], [0, tau * j / 12, 0],
            () => m.box(steel, 0, 0, 0.349, 0.083, 0.01, 0.018));
    });
    for (const x of [-3.55, -3.13]) {
        for (const z of [3.163, 3.397]) m.oval(ink, x, 0.029, z, 0.011, 0.005, 0.011);
    }
    if (!ultra) return;
    // Folded flyers, a crimped drinks can and the neck of the fallen bottle.
    b.rod(red, [0.38, 0.161, 1.88], [0.38, 0.196, 1.88], 0.027, 11);
    b.rod(steel, [0.38, 0.221, 1.88], [0.38, 0.224, 1.88], 0.024, 11);
    b.on(a.rolledBottle, () => {
        b.turned(0, 0.101, 0, [[0, 0.025, 0x5f3522], [0.041, 0.014, 0x693923],
            [0.092, 0.014, 0x542e16], [0.097, 0.017, 0x79452a]], 10);
        b.rod(chalk, [0, -0.082, 0], [0, -0.024, 0], 0.032, 12);
    });
    for (const [x, y, z, ry] of [[0.88, 0.155, 0.58, 0.4], [1.74, 0.016, 0.08, -0.5]]) {
        b.local([x, y, z], [-Math.PI / 2, 0, ry], () => {
            b.box(red, 0.002, 0.027, 0.003, 0.099, 0.016, 0.002);
            for (const dy of [-0.024, -0.008]) b.box(ink, 0, dy, 0.003, 0.084, 0.005, 0.002);
        });
    }
}
