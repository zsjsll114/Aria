/* 夜泊 · 六格什锦汤。先建各自的落点和食材剖面，再与同一张汤面相交；
 * 没有独立粒子、实时噪点或逐件贴图。单位为米。 */
import { foldedGuard } from './nightmartJoinery.js';
import { swatch } from '../assets/nightmartCounterArt.js';

const tau = Math.PI * 2;
const chrome = 0xb9bbb5, lip = 0xdeddd5, bronze = 0x73533b;
const x0 = 2.479, z0 = -0.156, level = 1.21;

// 三维车制轮廓。切面单独展开成极坐标 UV，不让鱼糕的涡卷挤到侧壁。
// 相邻剖面的切线共用顶点，只有切面和纹理经线分开。
function shape(ink, center, profile, paint, sides, {
    phase = 0, depth = 1, lean = 0, roll = 0, horizontal = false, variation = 0.024,
    flutes = 3, tint = 0xffffff, cap, square = false, closeBase = false,
} = {}) {
    const [x, y, z] = center;
    const spin = Math.sin(phase), turn = Math.cos(phase);
    const point = (a, r, h) => {
        const wobble = 1 + variation * (Math.cos(flutes * a + phase) + 0.42 * Math.sin(7 * a + h * 69 + phase));
        let px = Math.sin(a), pz = Math.cos(a);
        if (square) {
            const sx = Math.sin(a + phase), sz = Math.cos(a + phase);
            const dx = Math.sign(sx) * Math.sqrt(Math.abs(sx));
            const dz = Math.sign(sz) * Math.sqrt(Math.abs(sz));
            px = dx * turn - dz * spin;
            pz = dx * spin + dz * turn;
        }
        px *= r * wobble;
        pz *= r * wobble * depth;
        if (horizontal) return [x + px + h * lean, y - pz + h * roll, z + h];
        return [x + px + h * lean, y + h + pz * roll, z + pz];
    };
    let prev;
    for (const [h, radius, shade, v] of profile) {
        const ring = [];
        for (let i = 0; i <= sides; i++) {
            const u = i / sides;
            ring.push(ink.vertex(point(u * tau, radius, h), paint, u, v, tint, shade));
        }
        if (prev) ink.band(prev, ring);
        else if (closeBase) {
            const pole = ink.vertex(point(0, 0, h - 0.002), paint, 0.5, v, tint, shade);
            for (let j = 0; j < sides; j++) ink.indices.push(pole, ring[j + 1], ring[j]);
        }
        prev = ring;
    }
    if (!cap) return;
    const [h, radius] = profile.at(-1);
    const pivot = ink.vertex(point(0, 0, h + 0.001), cap, 0.5, 0.5, tint);
    let last;
    for (let i = 0; i <= sides; i++) {
        const a = tau * i / sides;
        const next = ink.vertex(point(a, radius, h), cap,
            0.5 + 0.49 * Math.sin(a + phase), 0.5 + 0.49 * Math.cos(a + phase), tint, 0.81);
        if (i) ink.indices.push(pivot, last, next);
        last = next;
    }
}

function skewers(ink, goods, ultra) {
    const beads = [
        [-0.043, 0.008, 0.28, 0xcaa561],
        [0.009, -0.007, 0.12, 0xffe3b6],
        [0.038, 0.011, 0.21, 0xc59a78],
    ];
    for (const [i, [flare, stagger, slope, color]] of beads.entries()) {
        const px = x0 - 0.386 + (i - 1) * 0.101;
        const along = t => [px + t * flare, level + 0.009 + t * (0.193 + 0.17 * slope), z0 - 0.038 - t * 0.269 + stagger];
        const profile = [[-0.04, 0.009, 0.3, 1], [-0.026, 0.034, 0.65, 0.76], [0.001, 0.043, 0.93, 0.5],
            [0.026, 0.034, 0.91, 0.27], [0.04, 0.013, 0.73, 0.08]];
        goods.rod(0xb78649, along(-0.09), along(1.06), 0.0045, 7);
        goods.rod(0xeccc86, along(0.82), along(1.08), 0.0065, 7);
        for (let j = 0; j < 3; j++) {
            shape(ink, along(j * 0.232 + 0.022), profile, swatch.meatball, ultra ? 11 : 8, {
                tint: j !== 1 ? color : 0xffcca0, phase: j * 0.37 + 2.1 * i, variation: 0.081,
                closeBase: j > 0, cap: swatch.meatball,
            });
        }
    }
}

function eggs(ink, sides) {
    for (const d of [-1, 1]) {
        shape(ink, [x0 + d * 0.086, level + 0.014, z0 - 0.224], [
            [-0.055, 0.031, 0.24, 1], [-0.02, 0.061, 0.63, 0.73], [0.007, 0.064, 0.86, 0.5],
            [0.032, 0.054, 1, 0.29], [0.052, 0.035, 0.97, 0.14], [0.06, 0.018, 0.91, 0.06],
        ], swatch.egg, sides, { phase: 0.48 * d, lean: 0.29 * d, depth: 1.14, variation: 0.012, cap: swatch.egg });
    }
    shape(ink, [x0 - 0.01, level + 0.013, z0 - 0.09], [
        [-0.029, 0.031, 0.55, 1], [-0.01, 0.055, 0.64, 0.78], [0.018, 0.063, 0.9, 0.3], [0.024, 0.061, 1, 0],
    ], swatch.egg, sides, { depth: 1.22, phase: 0.2, cap: swatch.half, roll: -0.235, variation: 0.01 });
}

function slices(ink, goods, ultra) {
    for (const d of [-1, 1]) for (const j of [-1, 1]) {
        const px = x0 + d * 0.083;
        const pz = z0 + 0.164 + j * 0.072;
        const s = (j + 1) + (d + 1) / 2;
        shape(ink, [px + j * 0.007, level + 0.014 + 0.003 * s, pz], [
            [-0.028, 0.047, 0.38, 1], [-0.013, 0.059, 0.54, 0.9], [0.016, 0.062, 0.9, 0.28],
            [0.023, 0.055, 1, 0],
        ], swatch.roll, ultra ? 16 : 11, { phase: s * 0.78, roll: d * 0.09, cap: swatch.radish });
        const fx = x0 + 0.385 + d * 0.078, fz = z0 - 0.163 + j * 0.073;
        shape(ink, [fx, level + 0.008 + s * 0.005, fz], [
            [-0.037, 0.056, 0.48, 1], [0.022, 0.062, 0.97, 0.17], [0.029, 0.059, 1, 0],
        ], swatch.roll, ultra ? 24 : 16, { cap: swatch.swirl, flutes: ultra ? 12 : 8, variation: 0.079,
            phase: s * 0.51, roll: j * 0.14 });
    }
    for (let k = 0; k < 3; k++) {
        const px = x0 + 0.387 + (k - 1) * 0.112;
        const pz = z0 + 0.169 + Math.sin(k * 3.97) * 0.017;
        shape(ink, [px, level + 0.016, pz], [
            [-0.031, 0.038, 0.51, 1], [-0.008, 0.047, 0.64, 0.77], [0.043, 0.045, 1, 0.27],
            [0.05, 0.038, 0.92, 0.04],
        ], swatch.tofu, ultra ? 16 : 12, { square: true, depth: 2.16, phase: 0.091 * (k - 1),
            variation: 0.062, cap: swatch.tofu, roll: 0.12 * (k - 1) });
        // 每片油豆腐上扎着一条深绿海带。
        const band = 0.018 + 0.008 * k;
        const y = level + 0.069 + band * 0.12 * (k - 1);
        goods.box(0x34502f, px, y, pz + band, 0.098, 0.008, 0.021);
        for (const d of [-1, 1]) goods.box(0x34472b, px + d * 0.046, y - 0.036, pz + band, 0.007, 0.074, 0.021);
    }
}

function grilledTubes(ink, ultra) {
    for (let i = -1; i <= 1; i++) {
        const p = [x0 - 0.386 + i * 0.109, level + 0.029, z0 + 0.158 + 0.008 * i];
        // 剖面从内壁后缘经过焦斑到前切口，最后折回筒内，孔后方确实镂空。
        shape(ink, p, [
            [-0.113, 0.018, 0.27, 0.98], [-0.117, 0.038, 0.86, 1], [-0.095, 0.043, 0.92, 0.91],
            [-0.046, 0.048, 0.82, 0.68], [0.025, 0.045, 1, 0.43], [0.081, 0.047, 0.91, 0.17],
            [0.105, 0.043, 1, 0.035], [0.11, 0.04, 1, 0.003], [0.11, 0.021, 0.87, 0.003],
            [0.105, 0.017, 0.46, 0.017], [0.085, 0.016, 0.21, 0.05], [-0.113, 0.018, 0.21, 0.98],
        ], swatch.grilled, ultra ? 16 : 11, { horizontal: true, phase: 0.93 * i, variation: 0.057, lean: 0.056 * i,
            roll: (i - 0.34) * 0.081 });
    }
}

// 冲压盘只有一圈卷边，内腔开放。上下口、内斜壁与汤面共用坐标。
function tray(steel, x, z, ultra) {
    let previous;
    const steps = ultra ? 3 : 2;
    for (const [lift, offset, color] of [[-0.022, 0,bronze], [0.022, 0, 0x7d817f],
        [0.026, 0.005,lip], [0.025, 0.01,chrome], [-0.009, 0.015,bronze]]) {
        const ring = [];
        for (let c = 0; c < 4; c++) {
            for (let j = 0; j <= steps; j++) {
                const a = (c + j / steps) * Math.PI / 2;
                ring.push(steel.vertex({
                    x: x + (c < 2 ? 0.166 : -0.166) + Math.sin(a) * (0.026 - offset),
                    y: level + lift, z: z + (c === 0 || c === 3 ? 0.139 : -0.139) + Math.cos(a) * (0.025 - offset),
                }, color));
            }
        }
        if (previous) for (let n = 0; n < ring.length; n++) {
            const j = (n + 1) % ring.length;
            steel.quad(previous[n], previous[j], ring[j], ring[n]);
        }
        previous = ring;
    }
}

function splashboard({ enamel, steel, lights, glass }, inlay) {
    const x = x0;
    for (const d of [-1, 1]) {
        const sx = x + d * 0.578;
        steel.rod(chrome, [sx, 1.183, -0.496], [sx, 1.666, -0.496], 0.014);
        steel.rod(chrome, [sx, 1.633, -0.496], [sx, 1.633, -0.303], 0.013);
        steel.rod(chrome, [sx, 1.181, -0.496], [sx, 1.236, -0.496], 0.023);
        for (const y of [1.247, 1.57]) {
            steel.box(0x777970, sx, y, -0.484, 0.045, 0.038, 0.028);
            steel.rod(lip, [sx, y, -0.476], [sx, y, -0.467], 0.009, 6);
        }
        // 侧边风挡留出操作面；与灯架用包角相连。
        glass.box(0xb0d7d6, sx, 1.422, -0.394, 0.005, 0.36, 0.185);
        steel.rod(0x829395, [sx, 1.235, -0.302], [sx, 1.638, -0.302], 0.005, 7);
    }
    glass.box(0xd8eac5, x, 1.416, -0.496, 1.143, 0.428, 0.007);
    enamel.soft(0x5b3628, x, 1.662, -0.383, 1.219, 0.062, 0.253, 0.026);
    steel.box(0xb08967, x, 1.661, -0.255, 1.165, 0.017, 0.007);
    lights.box(lip, x, 1.629, -0.391, 1.119, 0.021, 0.104);
    enamel.soft(0x933821, x, 1.737, -0.264, 0.612, 0.187, 0.027, 0.008, 2);
    inlay.face(swatch.ticket, x, 1.737, -0.247, 0.596, 0.171, 0, 0.69);
    for (const d of [-1, 1]) {
        steel.box(0x4e4f4b, x + d * 0.209, 1.648, -0.249, 0.038, 0.039, 0.024);
        steel.rod(lip, [x + d * 0.209, 1.651, -0.249], [x + d * 0.209, 1.651, -0.233], 0.008, 7);
    }
}

function casework({ enamel, steel, lights, goods }, ink, inlay, ultra) {
    const x = x0;
    enamel.soft(0x8e2d1c, x, 1.062, z0, 1.209, 0.221, 0.706, 0.036);
    steel.soft(0x4d5254, x, 1.15, z0, 1.228, 0.042, 0.727, 0.019);
    steel.soft(chrome, x, 1.178, z0, 1.236, 0.044, 0.731, 0.016);
    steel.box(0x272e2d, x, 1.196, 0.202, 1.159, 0.012, 0.009);
    steel.box(0x454b47, x, level - 0.011, z0, 1.163, 0.008, 0.661);
    for (let i = -1; i <= 1; i++) {
        const center = x + i * 0.386;
        for (const d of [-1, 1]) {
            const z = z0 + d * 0.165;
            tray(steel, center, z, ultra);
            const [u, v, width, height] = swatch.broth;
            inlay.face([u + width / 3 * (i + 1), v + (d > 0 ? height / 2 : 0), width / 3, height / 2],
                center, level, z, 0.367, 0.311, Math.PI / 2);
        }
        enamel.box(0x282b28, center, 1.166, 0.211, 0.216, 0.079, 0.014);
        inlay.face([820, 744 + (i + 1) * 80, 200, 80], center, 1.167, 0.219, 0.199, 0.065);
    }
    ink.place([0, 580, 512, 151], x, 1.041, 0.199, 0.362, 0.103);
    for (let j = 0; j < 8; j++) steel.box(0x2c2624, x - 0.508 + j * 0.033, 1.043, 0.199, 0.011, 0.083, 0.009);
    steel.rod(chrome, [x + 0.414, 1.051, 0.189], [x + 0.414, 1.051, 0.208], 0.056, 16);
    enamel.rod(0x292d2a, [x + 0.414, 1.051, 0.203], [x + 0.414, 1.051, 0.236], 0.045, 16);
    enamel.box(lip, x + 0.414, 1.079, 0.236, 0.007, 0.029, 0.005);
    lights.box(0x459e61, x + 0.307, 1.053, 0.198, 0.029, 0.016, 0.008);
    if (ultra) for (let i = 0; i < 8; i++) {
        const t = i * 0.63 - 2.21;
        steel.box(chrome, x + 0.414 + 0.067 * Math.sin(t), 1.051 + 0.067 * Math.cos(t), 0.199, 0.008, 0.005, 0.006);
    }
    utensils(steel, enamel, goods);
}

function utensils(steel, enamel, goods) {
    // 取餐夹配不锈钢弹簧弯与托碟，两臂的齿尖相对。
    steel.soft(0x858984, 1.768, 0.967, 0.015, 0.139, 0.031, 0.397, 0.029, 2);
    enamel.soft(0x353e39, 1.768, 0.98, 0.015, 0.119, 0.014, 0.373, 0.02, 2);
    steel.pipe(chrome, 0.008, [[1.744, 1.009, -0.076], [1.744, 1.01, -0.112],
        [1.768, 1.01, -0.136], [1.792, 1.01, -0.112], [1.792, 1.009, -0.076]], 9);
    for (const d of [-1, 1]) {
        const px = 1.768 + d * 0.024;
        steel.box(lip, px, 1.007, 0.02, 0.012, 0.023, 0.239);
        enamel.box(0x932d1d, px, 1.009, -0.017, 0.017, 0.028, 0.122);
        steel.box(chrome, px, 1.001, 0.146, 0.007, 0.03, 0.071);
        for (let k = 0; k < 4; k++) {
            steel.box(lip, px - d * 0.006, 1.002, 0.172 - k * 0.015, 0.013, 0.026, 0.004);
        }
    }
    // 汤勺的碗是有内壁的薄钢片，盆底坐在滴水盘上。
    steel.soft(0x848786, 3.21, 0.959, -0.16, 0.182, 0.018, 0.542, 0.041, 2);
    steel.turned(3.21, 0.966, -0.014, [[0, 0.012, 0x75756f], [0.013, 0.04,chrome],
        [0.04, 0.068,chrome], [0.049, 0.071,lip], [0.048, 0.066,lip], [0.015, 0.037, 0x61645e], [0.006, 0.002, 0x6e6961]], 15);
    steel.rod(chrome, [3.21, 1.009, -0.068], [3.21, 1.041, -0.286], 0.009);
    goods.rod(0x744732, [3.21, 1.041, -0.286], [3.21, 1.067, -0.415], 0.019);
    steel.box(0x57554c, 3.21, 1.002, -0.356, 0.064, 0.074, 0.021);
}

export function buildOden(buckets, ink, inlay, ultra) {
    casework(buckets, ink, inlay, ultra);
    splashboard(buckets, inlay);
    foldedGuard(buckets, ultra);
    skewers(inlay, buckets.goods, ultra);
    eggs(inlay, ultra ? 17 : 11);
    slices(inlay, buckets.goods, ultra);
    grilledTubes(inlay, ultra);
}
