/* 屋上設備。Keep the roof recognisable even in the wide establishing shot:
 * a banded cistern, real pipes and braces, vented condensers and hatch. */
import { THREE } from '../threeRef.js';
import { DaylightCraft } from './daylightCraft.js';

const navy = 0x37364d, iron = 0x646376, silver = 0xceced9, light = 0xeeeced;
const copper = 0x9a5c40, brass = 0xd6a862, blue = 0x358999;
const tau = Math.PI * 2;

function condenser(m, ultra) {
    // Existing artwork is a 192 × 128 panel; the motor centre is at (68, 64).
    const x = -0.111;
    m.rod(navy, [x, 0.02, 0.151], [x, 0.02, 0.157], 0.176, 24);
    for (let k = 0; k < 3; k++) {
        m.local([x, 0.02, 0.16], [0, 0, k * tau / 3], () => {
            m.patch([0.014, -0.016, 0], [0.139, 0.004, 0.002], [0.112, 0.089, 0.004],
                [0.025, 0.038, 0], 0x262539, iron);
        });
    }
    m.rod(iron, [x, 0.02, 0.161], [x, 0.02, 0.172], 0.037, 10);
    for (const r of ultra ? [0.049, 0.092, 0.135, 0.177] : [0.087, 0.177]) {
        m.add(new THREE.TorusGeometry(r, r > 0.17 ? 0.009 : 0.004, 4, 20), r > 0.17 ? navy : silver,
            x, 0.02, 0.178);
    }
    for (let k = 0; k < 4; k++) {
        const dx = 0.18 * Math.cos(k * tau / 8), dy = 0.18 * Math.sin(k * tau / 8);
        m.rod(iron, [x + dx, 0.02 + dy, 0.181], [x - dx, 0.02 - dy, 0.181], 0.004);
    }
    m.box(iron, 0.145, 0.02, 0.154, 0.006, 0.462, 0.013);
    for (const s of [-1, 1]) {
        // Punched louvres: a dark slot and an overhanging lip instead of
        // solid bars. The original steel casing forms the back of the vent.
        for (let j = 0; j < 7; j++) {
            const y = -0.119 + j * 0.041;
            const corner = (x, dy, z) => [s * x, y + dy, z];
            m.patch(corner(0.382, -0.012, -0.04), corner(0.382, -0.012, 0.11),
                corner(0.382, 0.01, 0.11), corner(0.382, 0.01, -0.04), navy, iron);
            m.patch(corner(0.382, 0.01, -0.04), corner(0.382, 0.01, 0.11),
                corner(0.395, -0.001, 0.11), corner(0.395, -0.001, -0.04), silver, iron);
        }
        m.box(navy, s * 0.293, 0.299, 0, 0.116, 0.009, 0.045);
        m.box(silver, s * 0.293, 0.304, 0, 0.087, 0.007, 0.024);
        for (const y of [-0.195, 0.232]) m.oval(iron, 0.347 * s, y, 0.157, 0.009);
    }
    for (let j = 0; j < 8; j++) m.box(iron, 0.254, 0.089 - j * 0.03125, 0.156, 0.117, 0.012, 0.018);
    for (const z of [-0.06, 0.019]) {
        m.rod(brass, [0.418, -0.081, z], [0.449, -0.081, z], 0.02);
    }
    // A rear heat exchanger with slots and a raised service panel.
    m.box(iron, 0.053, 0.021, -0.156, 0.602, 0.367, 0.019);
    for (let j = 0; j < 12; j++) {
        const y = -0.13 + 0.028 * j;
        m.patch([-0.238, y + 0.009, -0.166], [0.35, y + 0.009, -0.166],
            [0.35, y - 0.007, -0.18], [-0.238, y - 0.007, -0.18], light, silver);
    }
}

function cistern(m, ultra) {
    // Stainless rolled bands, radial dome seams and a bolted inspection hatch.
    for (const y of [0.437, 0.637, 0.887, 1.104]) {
        m.turned(0, y, 0, [[-0.029, 0.469, iron], [-0.021, 0.483, silver], [-0.005, 0.49, light],
            [0.015, 0.49, silver], [0.021, 0.475, iron], [0.023, 0.463, iron]], ultra ? 32 : 20);
    }
    for (let k = 0; k < 12; k++) {
        const a = tau * k / 12;
        const p = (r, y) => [r * Math.sin(a), y, r * Math.cos(a)];
        m.rod(silver, p(0.476, 1.111), p(0.206, 1.26), 0.009);
        if (k % 3 === 0) m.rod(iron, p(0.467, 0.476), p(0.467, 1.107), 0.011);
        m.oval(silver, ...p(0.108, 1.303), 0.009, 0.008, 0.009);
    }
    m.rod(iron, [0, 1.296, 0], [0, 1.311, 0], 0.088, 16);
    m.pipe(navy, 0.009, [[-0.046, 1.308, 0], [-0.041, 1.342, 0], [0.041, 1.342, 0], [0.046, 1.308, 0]], 8);
    m.turned(0.22, 1.323, 0, [[0, 0.038, navy], [0.029, 0.038, iron], [0.035, 0.062, navy],
        [0.039, 0.062, silver], [0.054, 0.006, silver]], 10);
    for (const s of [-1, 1]) {
        for (const x of [-0.34, 0.34]) {
            m.rod(navy, [x, 0.103, 0.34 * s], [-x, 0.408, 0.34 * s], 0.017);
            m.rod(navy, [s * 0.34, 0.103, x], [s * 0.34, 0.408, -x], 0.017);
            m.box(navy, x, 0.091, 0.34 * s, 0.112, 0.023, 0.112);
            m.oval(silver, x + 0.039, 0.105, 0.34 * s, 0.009);
        }
        m.box(iron, 0.34 * s, 0.42, 0, 0.075, 0.058, 0.825);
        m.pipe(navy, 0.016, [[0.49, 1.027, 0.10 * s], [0.49, 1.282, 0.10 * s],
            [0.424, 1.349, 0.10 * s], [0.341, 1.33, 0.10 * s], [0.341, 1.156, 0.10 * s]], 11);
        m.box(navy, 0.421, 0.162, 0.10 * s, 0.179, 0.035, 0.039);
    }
    // A return elbow seats the valve pipe in the drum rather than ending in mid-air.
    m.pipe(silver, 0.035, [[0.47, 0.676, 0.16], [0.47, 0.735, 0.16],
        [0.447, 0.759, 0.16], [0.393, 0.759, 0.16]], 9);
    for (const y of [0.169, 0.29, 0.397, 0.665]) {
        m.rod(iron, [0.47, y, 0.16], [0.47, y + 0.016, 0.16], 0.043, 10);
    }
    m.rod(navy, [0.426, 0.34, 0.16], [0.531, 0.34, 0.16], 0.018);
    for (const a of [0, Math.PI / 3, Math.PI * 2 / 3]) {
        const dy = 0.055 * Math.cos(a), dz = 0.055 * Math.sin(a);
        m.rod(0xce302c, [0.521, 0.34 + dy, 0.16 + dz], [0.521, 0.34 - dy, 0.16 - dz], 0.008);
    }
    m.box(navy, 0.18, 0.779, 0.445, 0.072, 0.61, 0.07);
    m.box(blue, 0.18, 0.698, 0.487, 0.033, 0.363, 0.022);
    for (let j = 0; j < 10; j++) m.box(light, 0.164, 0.532 + 0.055 * j, 0.497, 0.029, 0.007, 0.009);
    m.pipe(silver, 0.034, [[0.47, 0.113, 0.16], [0.605, 0.104, 0.16], [0.735, 0.104, 0.017],
        [0.785, 0.105, -0.628], [0.785, 0.107, -1.175]], 18);
}

function crowFeathers({ crow, crowHead }) {
    const feathers = new DaylightCraft();
    const face = new DaylightCraft();
    for (const s of [-1, 1]) {
        for (let j = -1; j <= 1; j++) {
            feathers.rod(navy, [s * 0.034, 0.008, 0], [s * 0.034 + 0.018 * j, 0.001, 0.042 - 0.01 * Math.abs(j)], 0.005);
        }
        for (let j = 0; j < 4; j++) {
            feathers.oval(j % 2 ? 0x272841 : 0x363556, s * (0.105 - 0.005 * j), 0.191 - j * 0.016,
                -0.036 - j * 0.019, 0.016, 0.023, 0.104);
        }
        face.oval(0x111023, s * 0.052, 0.011, 0.042, 0.013, 0.014, 0.014, true);
        face.oval(light, s * 0.055, 0.015, 0.054, 0.006);
    }
    for (const x of [-0.027, 0, 0.027]) feathers.oval(0x2a2a46, x, 0.119, -0.216, 0.019, 0.02, 0.075);
    face.oval(0x664630, 0, -0.024, 0.092, 0.019, 0.006, 0.032);
    feathers.finish(crow, 'crow_feathers');
    face.finish(crowHead, 'crow_face');
}

export function dressRooftop(b, m, { roofEq, wallAc }, ultra) {
    m.on(wallAc, () => condenser(m, ultra));
    roofEq.traverse(o => { if (o.name === 'asset_rooftop_ac') m.on(o, () => condenser(m, ultra)); });
    m.on(roofEq, () => {
        m.local([-0.84, 0, -0.66], [0, 0, 0], () => cistern(m, ultra));
        // Condenser cable runs go around the hatch, not through the cistern.
        for (const z of [-1.136, -0.193]) {
            m.pipe(copper, 0.018, [[0.733, 0.287, z], [0.604, 0.275, z - 0.15],
                [0.599, 0.134, z - 0.16], [0.62, 0.103, z + 0.115], [1.41, 0.119, z + 0.18]], 14);
            m.box(navy, 1.42, 0.078, z + 0.25, 0.139, 0.097, 0.086);
        }
        m.box(navy, 1.424, 0.123, 0.681, 0.146, 0.16, 0.131);
        m.rod(iron, [1.42, 0.122, 0.684], [1.728, 0.122, 0.684], 0.033);
        for (let j = 0; j < 5; j++) m.box(iron, -0.88, 0.253, 0.432 + j * 0.094, 0.541, 0.018, 0.027);
        for (const x of [-1.102, -0.658]) {
            m.box(silver, x, 0.237, 0.29, 0.107, 0.034, 0.121);
            m.rod(navy, [x - 0.059, 0.252, 0.288], [x + 0.059, 0.252, 0.288], 0.013, 8);
        }
        m.pipe(navy, 0.014, [[-0.957, 0.238, 0.932], [-0.957, 0.306, 0.932],
            [-0.801, 0.306, 0.932], [-0.801, 0.238, 0.932]], 8);
        // Antenna swivel, feet, stay wires and feeder cable.
        m.box(navy, -1.68, 0.426, -0.04, 0.139, 0.078, 0.084);
        m.rod(silver, [-1.68, 1.741, -0.04], [-1.558, 1.741, 0.044], 0.016);
        m.rod(navy, [-1.68, 1.702, -0.04], [-1.68, 1.78, -0.04], 0.033);
        for (const s of [-1, 1]) {
            m.rod(iron, [-1.68, 1.499, -0.04], [-1.698, 0.425, s * 1.247], 0.006, 4, true);
            m.box(iron, -1.698, 0.42, s * 1.247, 0.073, 0.026, 0.093);
        }
        for (const z of [-1.032, -0.651, 0.25, 0.535]) {
            m.box(iron, 1.42, 0.074, z, 0.098, 0.068, 0.043);
            m.box(silver, 1.42, 0.117, z, 0.085, 0.081, 0.022);
        }
        m.pipe(navy, 0.008, [[-1.66, 1.745, 0.026], [-1.609, 1.544, -0.021],
            [-1.666, 1.243, -0.037], [-1.667, 0.445, -0.03], [-1.536, 0.075, 0.03],
            [-1.265, 0.072, 0.232]], 23);
        m.rod(navy, [-1.38, 0.225, 0.96], [-1.38, 0.227, 0.96], 0.099, 14);
        m.pipe(iron, 0.006, [[-1.487, 0.192, 0.96], [-1.446, 0.286, 0.96],
            [-1.321, 0.289, 0.96], [-1.273, 0.192, 0.96]], 11);
        m.rod(0x156349, [-0.08, 0.236, 0.88], [-0.08, 0.244, 0.88], 0.111, 14);
        m.rod(0x223942, [-0.08, 0.244, 0.88], [-0.08, 0.246, 0.88], 0.084, 14);
        m.local([-0.08, 0.04, 0.88], [0, 0.58, 0], () => {
            m.pipe(0x236349, 0.012, [[-0.096, 0.184, 0], [-0.077, 0.267, 0],
                [0.062, 0.269, 0], [0.093, 0.19, 0]], 9);
            m.rod(0xb4bd86, [0.292, 0.248, 0], [0.299, 0.253, 0], 0.035, 10);
        });
    });
    b.on(roofEq, () => {
        for (const [x, z, color] of [[0.42, 1.08, 0xe44845], [0.76, 1.14, 0xffc839]]) {
            b.turned(x, 0.041, z, [[0.142, 0.114, copper], [0.15, 0.128, 0xb96543],
                [0.18, 0.128, 0xd78143], [0.187, 0.107, 0x583526]], 12);
            for (let j = 0; j < 17; j++) {
                const a = 2.39996 * j;
                b.leaf([x, 0.243, z], [x + 0.167 * Math.sin(a), 0.32 + 0.069 * Math.sin(2 * a),
                    z + 0.167 * Math.cos(a)], 0.056, j % 2 ? 0x317b54 : 0x729648, 0.053);
                if (j % 3 === 0) b.bloom(x + 0.095 * Math.sin(a), 0.354 + 0.043 * Math.sin(2 * a),
                    z + 0.095 * Math.cos(a), 0.055, color, a);
            }
        }
    });
    crowFeathers(roofEq.userData);
}
