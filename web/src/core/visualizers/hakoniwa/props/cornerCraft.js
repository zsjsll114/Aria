/* 街角杂货：酒红帆布、山田商店门面、后巷与路面。尺寸均为米。
 * 既有店招和日文贴纸保持原 UV；立体压痕只改变表面深度。 */
import { THREE } from '../threeRef.js';
import { DaylightCraft } from './daylightCraft.js';
import { dressRooftop } from './cornerRoof.js';
import { dressShopGoods } from './cornerGoods.js';
import { dressStreet } from './cornerStreet.js';

const ink = 0x282438, navy = 0x434359, grey = 0x808295, zinc = 0xc2bdcb;
const chalk = 0xeee9e6, brass = 0xd2a362, cherry = 0xaa2221;

export function pressedShutter() {
    // 384 px atlas, 12 px pitch. Use one folded profile per painted course;
    // a single UV island keeps every letter intact in the grooves.
    const geo = new THREE.BoxGeometry(2.64, 2.64, 0.06, 1, 32 * 4, 1);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
        if (p.getZ(i) <= 0) continue;
        const row = Math.round((1.32 - p.getY(i)) * 128 / 2.64);
        p.setZ(i, [0.022, 0.035, 0.034, 0.032][row % 4]);
    }
    geo.computeVertexNormals();
    return geo;
}

export function tensionedCanvas() {
    const geo = new THREE.BoxGeometry(3.42, 0.06, 1.32, 54, 1, 9);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
        const u = p.getX(i) / 0.76;
        const v = p.getZ(i) / 0.66;
        const sag = Math.cos(Math.PI * u) ** 2 * (1 - v ** 2);
        p.setY(i, p.getY(i) - 0.052 * sag);
    }
    geo.computeVertexNormals();
    return geo;
}

function fascia(b, m, ultra) {
    // Bronze-edged enamel fascia, bolts and three bent shade lamps.
    for (const s of [-1, 1]) {
        m.box(ink, s * 1.699, 3.764, 1.972, 0.045, 0.78, 0.184);
        m.box(brass, s * 1.672, 3.764, 2.038, 0.014, 0.728, 0.016);
        m.box(ink, 0, 3.76 + s * 0.378, 1.998, 3.46, 0.041, 0.148);
        m.box(brass, 0, 3.76 + s * 0.367, 2.061, 3.395, 0.012, 0.032);
        for (const y of [3.438, 4.081]) m.oval(zinc, s * 1.644, y, 2.042, 0.013, 0.013, 0.009);
    }
    for (const x of [-1.2, 0, 1.2]) {
        m.box(navy, x, 4.261, 1.90, 0.146, 0.183, 0.062);
        m.box(zinc, x, 4.26, 1.931, 0.102, 0.141, 0.02);
        m.pipe(ink, 0.022, [[x, 4.229, 1.924], [x, 4.291, 2.086], [x, 4.348, 2.263],
            [x, 4.31, 2.40], [x, 4.23, 2.431]], 12);
        m.local([x, 4.191, 2.42], [0.37, 0, 0], () => {
            m.turned(0, 0, 0, [[-0.072, 0.124, navy], [-0.059, 0.126, brass], [-0.053, 0.124, ink],
                [0.002, 0.07, navy], [0.029, 0.042, navy], [0.072, 0.036, brass]], 14);
            m.rod(chalk, [0, -0.07, 0], [0, -0.063, 0], 0.108, 14);
            m.oval(0xffdc89, 0, -0.076, 0, 0.044, 0.038, 0.044, true);
        });
    }
    // The fabric extends past the roller and folds under each scallop.
    m.rod(cherry, [-1.724, 2.892, 3.084], [1.724, 2.892, 3.084], 0.028, 9);
    m.rod(brass, [-1.716, 2.659, 3.099], [1.716, 2.659, 3.099], 0.012);
    const n = ultra ? 10 : 6;
    for (let panel = 0; panel < 12; panel++) {
        const edge = (t, dy, dz) => [
            -1.71 + (panel + t) * 0.285, 2.621 - 0.083 * Math.sin(Math.PI * t) + dy,
            3.094 + 0.009 * Math.sin(t * Math.PI) + dz,
        ];
        const red = panel % 2 ? 0x9d2025 : 0xb12a26;
        for (let j = 0; j < n; j++) {
            const a = j / n, d = (j + 1) / n;
            const p = t => [edge(t, 0, 0)[0], 2.658, 3.095];
            b.patch(p(a), p(d), edge(d, 0, 0), edge(a, 0, 0), red, 0x8d1921);
            b.patch(edge(a, 0, 0), edge(d, 0, 0), edge(d, -0.014, -0.007), edge(a, -0.014, -0.007), 0xf4cb91);
            b.patch(edge(a, -0.014, -0.007), edge(d, -0.014, -0.007), edge(d, -0.016, -0.03), edge(a, -0.016, -0.03), 0x621822);
        }
    }
    for (const s of [-1, 1]) {
        m.rod(navy, [s * 1.711, 3.434, 1.90], [s * 1.711, 2.876, 3.07], 0.022);
        m.rod(brass, [s * 1.715, 3.448, 1.905], [s * 1.715, 2.897, 3.061], 0.009);
        m.rod(ink, [s * 1.71, 2.885, 3.08], [s * 1.75, 2.885, 3.08], 0.048, 12);
        m.rod(brass, [s * 1.75, 2.885, 3.08], [s * 1.765, 2.885, 3.08], 0.026, 8);
        m.rod(zinc, [s * 1.742, 2.317, 1.898], [s * 1.742, 2.813, 3.061], 0.017, 8);
        m.box(navy, s * 1.36, 1.292, 2.002, 0.07, 2.56, 0.023);
        m.box(zinc, s * 1.358, 1.297, 2.01, 0.043, 2.56, 0.016);
        for (let k = 0; k < 6; k++) m.oval(ink, s * 1.36, 0.16 + k * 0.451, 2.021, 0.009);
        // Fix the awning arms outside the lanterns; leave the plaques readable.
        m.box(navy, s * 1.742, 2.33, 1.895, 0.061, 0.107, 0.049);
        m.box(navy, s * 1.719, 2.813, 3.061, 0.079, 0.051, 0.048);
        const plaqueMid = s < 0 ? 1.42 : 1.36;
        for (const dy of [-1, 1]) for (const dx of [-1, 1]) {
            m.oval(brass, s * 1.56 + dx * 0.118, plaqueMid + dy * (s < 0 ? 0.392 : 0.364), 1.937, 0.009);
        }
        if (ultra) {
            m.box(ink, s * 1.53, 2.611, 2.074, 0.061, 0.036, 0.382);
            m.rod(navy, [s * 1.53, 2.611, 2.226], [s * 1.53, 2.571, 2.238], 0.012);
        }
    }
    m.box(ink, 0, 0.099, 1.918, 2.637, 0.096, 0.037);
    m.box(zinc, 0, 0.136, 1.94, 2.613, 0.023, 0.013);
    for (const x of [-0.165, 0.165]) m.box(zinc, x, 0.235, 1.93, 0.047, 0.151, 0.026);
    m.rod(ink, [0, 0.237, 1.946], [0, 0.237, 1.966], 0.038, 10);
    m.rod(brass, [0, 0.237, 1.966], [0, 0.237, 1.972], 0.031, 10);
}

function backLane(b, m, ultra) {
    // Tile skirting, stainless drip edge and movement joints all around.
    for (let i = 0; i < 4; i++) m.local([0, 0, 0], [0, i * Math.PI / 2, 0], () => {
        const r = i % 2 ? 1.85 : 1.875;
        const w = i % 2 ? 3.747 : 3.695;
        m.box(navy, 0, 4.113, r + 0.024, w + 0.071, 0.029, 0.041);
        m.box(0x967562, 0, 4.402, r + 0.004, w, 0.032, 0.012);
        m.box(zinc, 0, 4.456, r + 0.004, w, 0.017, 0.012);
        for (let k = -4; k <= 4; k++) m.box(0x89849a, k * 0.417, 4.37, r + 0.003, 0.01, 0.369, 0.011);
        if (i !== 0) m.box(0x797487, 0, 0.124, r + 0.009, w, 0.232, 0.028);
    });
    // Rear staff door, door closer, window bars, kickplate and awning stays.
    m.local([0.62, 0, -1.875], [0, Math.PI, 0], () => {
        for (const s of [-1, 1]) {
            m.box(ink, s * 0.285, 1.46, 0.057, 0.034, 0.66, 0.043);
            m.box(ink, 0, 1.46 + s * 0.306, 0.058, 0.573, 0.038, 0.042);
            m.rod(ink, [s * 0.475, 1.746, 0.039], [s * 0.475, 2.019, 0.299], 0.018);
            m.box(chalk, s * 0.379, 0.32, 0.063, 0.015, 0.019, 0.008);
        }
        m.box(grey, 0, 0.189, 0.057, 0.812, 0.31, 0.018);
        m.box(zinc, 0, 0.016, 0.125, 1.02, 0.031, 0.23);
        m.box(navy, 0.201, 1.884, 0.068, 0.25, 0.077, 0.039);
        m.rod(ink, [0.178, 1.894, 0.085], [-0.156, 1.965, 0.117], 0.012);
        m.box(zinc, -0.298, 0.962, 0.054, 0.093, 0.222, 0.016);
        m.rod(ink, [-0.30, 0.91, 0.05], [-0.30, 0.91, 0.072], 0.021, 9);
        for (let k = -2; k <= 2; k++) m.box(grey, 0.091 * k, 1.46, 0.081, 0.014, 0.577, 0.021);
        for (let j = 0; j < 6; j++) m.box(grey, 0, 0.51 + j * 0.036, 0.053, 0.535, 0.021, 0.021);
    });

    // A service chase and rain heads turn the bare tile corner into a lane.
    for (const x of [-1.534, -1.435]) {
        m.pipe(grey, 0.024, [[x, 0.022, -1.928], [x, 2.284, -1.928], [x, 2.49, -1.935],
            [x + 0.16, 2.624, -1.933], [x + 0.86, 2.624, -1.933]], 18);
        for (const y of [0.29, 1.02, 1.974]) m.box(navy, x, y, -1.927, 0.069, 0.042, 0.089);
    }
    m.box(navy, -0.554, 2.624, -1.927, 0.312, 0.164, 0.102);
    m.box(zinc, -0.554, 2.624, -1.986, 0.289, 0.129, 0.017);
    for (const y of [0.24, 1.27, 2.44, 3.77]) m.box(navy, 1.38, y, -1.922, 0.105, 0.042, 0.112);
    m.box(navy, 1.38, 4.055, -1.93, 0.198, 0.113, 0.132);
    m.box(zinc, 1.38, 0.138, -1.983, 0.105, 0.159, 0.188);
    for (const z of [0.18, -0.78]) {
        const low = z < 0;
        m.box(navy, -1.976, low ? 1.426 : 2.731, z, 0.265, 0.046, low ? 0.858 : 1.37);
        if (!low) {
            for (let j = -4; j <= 4; j++) m.box(zinc, -1.974, 3.26, j * 0.118 + z, 0.02, 0.84, 0.015);
            for (const y of [3.02, 3.47]) m.box(navy, -1.993, y, z, 0.014, 0.023, 1.274);
        }
    }
    m.box(zinc, -1.999, 1.22, -1.36, 0.045, 0.22, 0.159);
    m.box(ink, -2.023, 1.256, -1.36, 0.018, 0.066, 0.125);
    for (let i = -2; i <= 2; i++) m.box(chalk, -2.033, 1.252, -1.36 + i * 0.021, 0.008, 0.029, 0.012);
    m.pipe(ink, 0.018, [[-1.934, 1.186, -1.338], [-1.949, 0.989, -1.287],
        [-1.948, 0.95, -1.14], [-1.948, 0.629, -1.13], [-1.94, 0.016, -1.142]], 13);
    // A connected service ladder to the roof. Keep clear of the door swing.
    m.local([0, 0, 1.637], [0, Math.PI / 2, 0], () => {
        for (const x of [0.218, 0.609]) {
            m.pipe(navy, 0.021, [[x, 0.318, -2.081], [x, 4.479, -2.081], [x, 4.816, -2.033],
                [x, 4.856, -1.847], [x, 4.608, -1.831]], 27);
            for (const y of [0.412, 1.962, 3.638, 4.327]) m.box(ink, x, y, -1.982, 0.055, 0.061, 0.247);
        }
        for (let j = 0; j < 15; j++) m.rod(grey, [0.214, 0.449 + j * 0.291, -2.081],
            [0.613, 0.449 + j * 0.291, -2.081], 0.017, 7);
    });
    // Narrow timber herb box high above the side alley.
    b.box(0x704336, -2.001, 2.622, 0.18, 0.247, 0.169, 1.118);
    for (let j = 0; j < 9; j++) {
        const z = -0.31 + j * 0.123;
        b.box(j % 2 ? 0xa77045 : 0xae8150, -2.126, 2.624, z, 0.015, 0.157, 0.111);
        b.garland([[-2.026, 2.699, z], [-2.097, 2.809, z + 0.037], [-2.196, 2.692, z + 0.027],
            [-2.17, 2.498 + 0.10 * Math.cos(3 * j), z]], ultra ? 12 : 7, 0.112, j, j % 2 ? 0xffbc64 : 0xd9494c);
    }
}

function sideLane(m, b, ultra) {
    // Deep double-sided blade light, enamel feet, rain cap and armoured cable.
    for (const z of [1.451, 1.90]) {
        m.box(ink, 2.041, 2.918, z, 0.022, 1.892, 0.027);
        for (const y of [2.014, 3.843]) m.oval(zinc, 2.055, y, z, 0.012);
    }
    m.box(cherry, 1.992, 3.871, 1.675, 0.14, 0.058, 0.502);
    m.box(navy, 1.989, 1.974, 1.675, 0.148, 0.04, 0.511);
    m.pipe(ink, 0.012, [[1.988, 3.898, 1.674], [1.985, 4.012, 1.674],
        [1.903, 4.017, 1.462], [1.901, 3.743, 1.374]], 9);
    for (const [z, y, w, h] of [[1.34, 2.84, 0.52, 1.04], [0.86, 2.98, 0.34, 0.78],
        [0.32, 3.06, 0.64, 0.74], [-0.22, 2.96, 0.4, 0.48], [-0.68, 3.38, 0.44, 0.48]]) {
        for (const s of [-1, 1]) {
            m.box(grey, 1.879, y + h * 0.5 * s, z, 0.026, 0.019, w + 0.025);
            if (ultra) for (const f of [-1, 1]) {
                m.oval(brass, 1.882, y + s * (h / 2 - 0.034), z + f * (w / 2 - 0.031), 0.008, 0.013, 0.013);
            }
        }
    }
    for (const y of [0.22, 1.42, 2.73, 3.94]) m.box(navy, 1.899, y, -1.695, 0.114, 0.042, 0.102);
    m.box(navy, 1.918, 4.022, -1.694, 0.128, 0.125, 0.18);
    m.box(grey, 1.999, 3.681, -1.436, 0.03, 0.22, 0.193);
    for (const y of [0.185, 1.361, 3.543]) {
        m.rod(grey, [1.9, y, -0.34], [1.9, y + 0.069, -0.34], 0.05, 10);
    }
    m.box(chalk, 2.142, 3.608, 1.441, 0.275, 0.022, 0.16);
    m.rod(ink, [2.16, 3.519, 1.493], [2.191, 3.507, 1.503], 0.04, 10);
    m.rod(0x9fc5df, [2.191, 3.507, 1.503], [2.2, 3.506, 1.507], 0.024, 10);
    for (let k = 0; k < 12; k++) {
        const x = 2.07 + 0.109 * Math.cos(2.4 * k), z = -1.04 + 0.109 * Math.sin(2.4 * k);
        b.leaf([2.07, 3.153, -1.04], [x, 3.208 + 0.062 * Math.sin(k), z], 0.033, k % 2 ? 0x739344 : 0x348353);
    }
}

export function finishCorner(root, a, ultra) {
    root.updateMatrixWorld(true);
    const b = new DaylightCraft();
    const m = new DaylightCraft();
    b.on(a.shop, () => m.on(a.shop, () => {
        fascia(b, m, ultra);
        backLane(b, m, ultra);
        sideLane(m, b, ultra);
    }));
    dressRooftop(b, m, a, ultra);
    dressShopGoods(b, m, a, ultra);
    dressStreet(b, m, a, ultra);
    b.finish(root, 'corner_goods_and_fabric', { roughness: 0.72 });
    m.finish(root, 'corner_enamel_and_steel', { metalness: 0.38, roughness: 0.43 });
}
