/* 石窟水钟 · 斜切山体、露台、苔痕与检修栈阶。叠岩每一层的崩口由固定
 * 种子切出，预览与正式舞台共用地形骨架；极致档另铺钟乳石、叶组与矿脉。 */
import {
    WaterclockParts, TAU, gold, brass, copper, bronze, oxide, jade, ink, point, randomSource,
} from '../assets/waterclockCraft.js';

const limestone = [0x3a4856, 0x354452, 0x324052, 0x58646b, 0x495361, 0x40495a];
const shale = [0x374753, 0x455862, 0x60727a, 0x3f5459, 0x32435a];
const moss = [0x41604a, 0x647450, 0x31554a, 0x4d7960];

// Construct each ledge as an irregular, cleaved extrusion with an undercut
// lip, a bright chipped edge and sloping cap. Keep a separate normal at
// each fracture; the larger strata must read without screen-space AO.
function stone(b, random, x, y, z, rx, h, rz, tint, n = 7) {
    const phi = random(), slope = 0.046 + 0.127 * (random() - 0.55);
    const corners = [];
    for (let i = 0; i < n; i++) {
        const a = phi + TAU * (i + random() * 0.4) / n;
        const s = Math.sin(a) * (0.865 + 0.289 * random()) * rx;
        const c = Math.cos(a) * (0.873 + 0.287 * random()) * rz;
        const dy = s * slope + h * (random() - 0.5) * 0.235;
        corners.push([
            point(x + s * 0.72 - h * 0.07, y + dy, z + c * 0.84),
            point(x + s, y + h * (0.079 + 0.344 * random()) + dy, z + c),
            point(x + s * 0.95 + h * 0.127, y + h * (0.567 + 0.372 * random()) + dy, z + c * 1.06),
            point(x + s * 0.77 + h * 0.16, y + h + dy, z + c * 0.834),
        ]);
    }
    const top = point(x, y + h * 1.015, z), bottom = point(x, y - h * 0.014, z);
    for (let i = 0; i < n; i++) {
        const l = corners[i], r = corners[(i + 1) % n];
        const shade = 0.82 + random() * 0.29;
        const a = b.vertex(l[0], tint, 0.36);
        b.vertex(r[0], tint, 0.36);
        b.vertex(l[1], tint, shade * 0.81);
        b.vertex(r[1], tint, shade * 0.81);
        b.vertex(l[2], tint, shade);
        b.vertex(r[2], tint, shade);
        b.vertex(l[3], tint, shade * 1.23);
        b.vertex(r[3], tint, shade * 1.23);
        b.vertex(top, tint, 1.17);
        b.vertex(bottom, tint, 0.46);
        for (let j = a; j < a + 6; j += 2) b.quad(j, j + 1, j + 3, j + 2);
        b.indices.push(a + 6, a + 7, a + 8, a, a + 9, a + 1);
    }
}

function plinth(root, ultra) {
    const b = new WaterclockParts();
    const n = ultra ? 96 : 64;
    const yRatio = 4.06 / 6.14;
    b.turned(0, 0, 0, [
        [-0.85, 0.07, ink], [-0.85, 5.78, ink], [-0.77, 5.94, brass],
        [-0.69, 5.94, bronze], [-0.657, 6.12, copper], [-0.59, 6.195, gold],
        [-0.556, 6.195, brass], [-0.516, 6.16, ink], [-0.29, 6.16, ink],
        [-0.277, 6.196, brass], [-0.246, 6.196, gold], [-0.212, 6.15, copper],
        [-0.178, 6.22, oxide], [-0.104, 6.254, jade], [-0.032, 6.254, bronze],
        [0.004, 6.22, brass], [0.009, 6.116, gold], [-0.042, 6.101, bronze],
        [-0.19, 6.101, oxide], [-0.19, 0.07, ink],
    ], n);
    // A continuous border of stamped rhombi scales with the oval base.
    for (let i = 0; i < n; i++) {
        const a = TAU * i / n, r = 6.169;
        b.local([r * Math.sin(a), -0.407, r * Math.cos(a), a], p => {
            p.inlay(i % 4 ? copper : gold, 0, 0, 0, 0, 0, 0.099, 0.143, 0.003);
            p.inlay(i % 4 ? copper : gold, 0, 0, 0, Math.PI, 0, 0.099, 0.143, 0.003);
            if (!(i % 4)) p.stud(jade, 0, 0, 0.013, 0.053, 0.031, 'z');
        });
    }
    for (let i = 2; i < b.positions.length; i += 3) b.positions[i] *= yRatio;
    b.finish(root, 'plinth', { metalness: 0.42, roughness: 0.34 });
}

function cliff(b, green, ultra) {
    const rnd = randomSource(301), garden = randomSource(509);
    // Irregular shoulder, arch and overhang. The dry western wall stays
    // lower, leaving unbroken sky above the steps for the main lyric.
    const wall = [
        [-5.102, 0.012, 0.856, 0.945, 2.31], [-4.751, -1.116, 0.902, 1.076, 3.91],
        [-3.86, -2.011, 1.206, 1.015, 4.119], [-2.87, -2.51, 1.19, 1.038, 5.94],
        [-1.91, -2.87, 1.23, 1.14, 6.03], [-0.774, -3.01, 1.27, 1.23, 7.45],
        [0.722, -2.88, 1.49, 1.199, 7.95], [1.98, -2.62, 1.19, 1.33, 8.47],
        [3.076, -2.423, 1.295, 1.049, 7.845], [4.262, -1.863, 0.955, 0.867, 7.371],
        [5.018, -0.564, 0.648, 1.085, 6.47], [5.12, 0.733, 0.664, 1.043, 4.954],
        [4.803, 1.39, 0.818, 0.927, 2.412], [4.31, 2.006, 0.711, 0.77, 1.465],
    ];
    for (const [x, z, rx, rz, top] of wall) {
        let y = -0.38;
        const count = Math.ceil(top / (1.39 + rnd() * 0.72));
        for (let i = 0; i < count; i++) {
            const h = (top - y) / (count - i) * (i === count - 1 ? 1 : 0.73 + 0.48 * rnd());
            const size = 1.21 - 0.29 * (y / top) + 0.183 * rnd();
            const shift = Math.sign(x) * (0.169 - 0.328 * rnd());
            stone(b, rnd, x + shift, y, z, rx * size, h + 0.174, rz * size,
                limestone[Math.floor(rnd() * limestone.length)], 8);
            if (i && rnd() > 0.31) {
                stone(b, rnd, x - 0.117, y - 0.027, z, rx * (size + 0.13),
                    0.17 + 0.11 * rnd(), rz * (size + 0.13), 0x54646a, 9);
            }
            y += h;
        }
        // Uneven moss islands follow the fractures instead of a cap per block.
        if (garden() < 0.86) {
            for (let i = 0; i < (ultra ? 11 : 3); i++) {
                const dx = (garden() - 0.5) * 0.99 * rx;
                const dz = (garden() - 0.5) * 0.88 * rz + 0.17;
                const r = 0.11 + garden() * 0.298;
                stone(green, garden, x + dx, top + 0.018, z + dz, r, r * 0.76, r * 0.811, moss[i % 4], 5);
            }
        }
    }

    // The protruding dripstone cornice is continuous above the spring.
    stone(b, rnd, 1.72, 7.14, -1.695, 2.02, 0.837, 1.224, 0x404f61, 9);
    stone(b, rnd, 3.319, 6.999, -1.26, 1.132, 0.63, 1.243, 0x394355, 8);
    for (const [x, z, y, spread, len] of [
        [2.007, -0.835, 7.545, 0.862, 0.835], [3.881, -0.595, 7.22, 0.424, 0.926],
        [-2.395, -1.78, 4.911, 0.39, 1.136], [4.553, 0.819, 5.068, 0.312, 0.868],
    ]) {
        for (let i = 0; i < (ultra ? 11 : 5); i++) {
            const dx = (garden() - 0.5) * 2 * spread, dy = len * (0.61 + 0.59 * garden());
            const size = 0.098 + 0.089 * garden();
            b.turned(x + dx, y, z - 0.12 * garden(), [
                [-dy, 0.009, 0x9bb5bc], [-dy * 0.435, size * 0.49, 0x677e84],
                [-dy * 0.331, size * 0.77, 0x647c86], [0.062, size, 0x425769],
            ], 6);
        }
    }

    // The lower piers shelter the stairs; the right shelf breaks up the
    // shore so the dark water continues beneath the measuring basin.
    for (const [x, y, z, w, h, d] of [
        [-5.037, -0.235, 1.173, 0.587, 1.08, 0.641], [-4.009, -0.233, 2.274, 0.932, 0.339, 0.635],
        [-2.69, -0.256, -1.109, 1.171, 1.925, 0.827], [-1.233, -0.266, -0.819, 1.118, 1.507, 0.888],
        [1.382, -0.2, -1.058, 1.153, 0.872, 1.037], [2.91, -0.235, -0.89, 0.917, 1.688, 0.916],
        [3.427, -0.241, 1.217, 0.91, 0.907, 1.099], [2.831, -0.326, 2.291, 1.166, 0.728, 0.737],
        [3.672, 0.136, 2.107, 0.914, 0.761, 0.764], [1.985, -0.143, 2.812, 0.763, 0.424, 0.508],
    ]) {
        stone(b, rnd, x, y, z, w, h, d, shale[Math.floor(rnd() * shale.length)], 8);
        stone(green, garden, x, y + h - 0.091, z, w * 0.76, 0.151, d * 0.694, moss[Math.floor(garden() * 4)]);
    }
}

// Split shoulders in front of the main arch. A run of tapered fins
// bridges the big rock faces; thin pale layers are exposed on the cuts.
function veins(b, green, ultra) {
    const rnd = randomSource(7127), vine = randomSource(614);
    for (const [x, y, z, h, width, lean] of [
        [-4.783, 0.245, -0.04, 2.68, 0.554, -0.529], [-4.227, 1.98, -1.202, 1.78, 0.697, 0.38],
        [-3.332, 2.19, -1.347, 2.289, 0.65, 0.65], [-2.546, 3.191, -1.558, 2.375, 0.514, -0.34],
        [-1.654, 4.864, -1.824, 1.854, 0.637, 0.552], [0.21, 6.552, -2.181, 1.36, 0.677, 0.873],
        [3.941, 5.818, -1.373, 1.547, 0.622, 0.629], [4.883, 3.318, 0.015, 2.487, 0.371, 0.162],
        [4.75, 1.48, 1.174, 2.31, 0.519, 0.275], [4.162, 0.265, 2.027, 1.79, 0.543, 0.316],
        [3.299, 0.248, 1.775, 0.816, 0.477, 0.335],
    ]) {
        for (let i = 0; i < (ultra ? 7 : 4); i++) {
            const s = 0.51 + rnd() * 0.55;
            const r = (0.19 + rnd() * 0.35) * width;
            const dx = x + (rnd() - 0.5) * width * 1.16;
            const dz = z + rnd() * 0.324;
            const tint = shale[Math.floor(rnd() * shale.length)];
            const n = 5;
            const points = [];
            for (let j = 0; j < n; j++) {
                const a = TAU * (j + 0.17) / n;
                const u = r * Math.sin(a), v = r * Math.cos(a);
                const p = (f, size) => point(dx + f * s * lean + u * size, y + f * s * h, dz + v * size - 0.069 * f);
                const end = 0.93 + rnd() * 0.127;
                points.push([p(-0.132, 0.71), p(0.14, 1.036), p(0.651 + 0.188 * rnd(), 0.77),
                    p(end, 0.566), p(end + 0.037, 0.048)]);
            }
            for (let j = 0; j < n; j++) {
                const a = points[j], c = points[(j + 1) % n];
                const start = b.vertex(a[0], tint, 0.415);
                b.vertex(c[0], tint, 0.415);
                for (let k = 1; k <= 4; k++) {
                    b.vertex(a[k], tint, 0.63 + k * 0.207);
                    b.vertex(c[k], tint, 0.63 + k * 0.207);
                    const v = start + k * 2;
                    b.quad(v - 2, v - 1, v + 1, v);
                }
            }
        }
    }
    // Cascading maidenhair along real ledges. The stems start inside the
    // rock so a change in camera azimuth cannot detach the foliage.
    for (const [x, y, z, reach, length, lean] of [
        [-4.802, 3.94, -1.173, 1.011, 1.31, 0.46], [-2.863, 5.995, -2.251, 1.12, 1.718, 0.05],
        [-1.611, 6.023, -2.706, 1.18, 1.207, -0.49], [1.459, 7.831, -1.529, 1.029, 0.813, 0.214],
        [4.295, 7.353, -1.767, 1.02, 1.34, 0.193], [5.085, 5.008, 0.674, 1.156, 1.892, -0.388],
        [4.744, 2.482, 1.502, 0.946, 1.39, -0.05], [-5.027, 2.396, 0.148, 0.8, 1.127, 0.239],
    ]) {
        for (let k = 0; k < (ultra ? 6 : 3); k++) {
            const base = x + (vine() - 0.5) * 0.653, l = length * (0.454 + vine() * 0.719);
            const end = z + reach + 0.154 * vine();
            const path = [[base, y - 0.133, z], [base + lean, y + 0.123, end - 0.31], [base + lean, y, end]];
            const steps = ultra ? 12 : 7;
            for (let i = 1; i <= steps; i++) {
                const t = i / steps;
                const px = base + lean + 0.047 * Math.sin(11 * t + k);
                const pz = end + 0.084 * Math.sin(5 * t);
                const py = y - l * t;
                path.push([px, py, pz]);
                const w = (0.09 + 0.111 * vine()) * (1 - 0.71 * t) * (i % 2 ? 1 : -1);
                const q = green.vertex(point(px, py, pz), 0x385544);
                green.vertex(point(px + 0.481 * w, py - 0.011, pz + 0.079), 0x88ac69);
                green.vertex(point(px + w, py - Math.abs(w), pz + 0.101), 0x65965a);
                green.vertex(point(px + 0.17 * w, py - 0.62 * Math.abs(w), pz + 0.016), 0x32654c);
                green.quad(q, q + 1, q + 2, q + 3);
            }
            green.pipe(0x4a6943, 0.009, path, steps + 4);
        }
    }
}

function plant(b, x, y, z, count, size, random) {
    // Curved, folded leaves; the midrib opens toward the pool.
    for (let i = 0; i < count; i++) {
        const a = i * 2.4 + random() * 0.27, s = Math.sin(a), c = Math.cos(a);
        const h = size * (0.39 + random() * 0.63), spread = size * (0.34 + random() * 0.44);
        const stem = (f, dy, u) => point(x + s * f * spread + c * u, y + dy * h, z + c * f * spread - s * u);
        const tint = i % 3 ? 0x629565 : 0x95ad6b;
        const j = b.vertex(stem(0, 0, 0), 0x284d3b);
        b.vertex(stem(0.49, 0.79, h * 0.092), tint, 0.71);
        b.vertex(stem(0.5, 0.838, 0), tint);
        b.vertex(stem(0.49, 0.79, -h * 0.092), tint, 0.68);
        b.vertex(stem(1, 0.571 + 0.43 * random(), 0), tint, 1.55);
        b.indices.push(j, j + 1, j + 2, j + 1, j + 4, j + 2, j, j + 2, j + 3, j + 2, j + 4, j + 3);
    }
}

function smallWorld(b, green, ultra) {
    const rnd = randomSource(250);
    for (const [x, y, z, h] of [
        [-5.161, 0.853, 1.061, 0.485], [-4.965, 2.47, 0.36, 0.475], [-2.849, 6.086, -2.329, 0.54],
        [-1.866, 6.164, -2.87, 0.34], [1.942, 8.694, -2.52, 0.475], [3.36, 7.93, -2.23, 0.29],
        [4.318, 7.516, -1.685, 0.42], [5.011, 5.092, 0.725, 0.49], [4.71, 2.548, 1.433, 0.711],
        [3.756, 0.927, 2.142, 0.58], [3.012, 0.431, 2.253, 0.57], [2.019, 0.26, 2.818, 0.512],
    ]) {
        plant(green, x, y, z, ultra ? 42 : 17, h, rnd);
        if (!ultra) continue;
        for (let j = 0; j < 6; j++) {
            plant(green, x + (rnd() - 0.5) * 0.75, y - 0.051, z + (rnd() - 0.5) * 0.55, 17, h * 0.55, rnd);
        }
    }
    for (let j = 0; j < (ultra ? 54 : 19); j++) {
        const a = rnd() * TAU;
        const x = Math.sin(a) * (4.81 + rnd() * 0.663);
        const z = Math.cos(a) * (3.23 + rnd() * 0.46);
        if (z < 1.88 || (x < -1 && x > -2.4)) continue;
        const r = 0.081 + rnd() * 0.286;
        stone(b, rnd, x, -0.093, z, r, 0.089 + r * 0.48, r * 0.71, shale[j % shale.length], 5);
    }
}

function lantern(b, lamps, x, y, z, large) {
    const w = large ? 0.275 : 0.18;
    const h = 1.73 * w;
    b.stud(ink, x, y + 0.167, z, 0.074, 0.334);
    b.stud(brass, x, y + 0.039, z, w * 0.71, 0.101);
    b.stud(copper, x, y + 0.301, z, w * 1.036, 0.061);
    lamps.turned(x, y + 0.31, z, [[0, w * 0.65, 0xee7c29], [0.07, w * 0.81, 0xffb444],
        [h - 0.084, w * 0.81, 0xffbe50], [h, w * 0.66, 0xff7421]], 8);
    for (let i = 0; i < 8; i++) {
        const a = i * TAU / 8;
        b.stud(bronze, x + Math.sin(a) * w * 0.82, y + 0.31 + h / 2,
            z + Math.cos(a) * w * 0.82, 0.016, h);
    }
    b.turned(x, y + 0.31 + h, z, [
        [-0.046, w, copper], [0, w, brass], [0.04, w * 1.325, gold],
        [0.091, w * 1.09, oxide], [0.185, w * 0.28, jade], [0.22, w * 0.11, brass],
    ], 8);
    b.stud(gold, x, y + h + 0.562, z, 0.042, 0.105);
}

// The cutaway has a reverse side, too. Ease the heel of the cliff back
// inside the oval lip instead of clipping triangles at the waterline.
function seatOnPlinth(batch) {
    const p = batch.positions;
    for (let i = 0; i < p.length; i += 3) {
        const x = p[i], y = p[i + 1];
        if (p[i + 2] < -3.2) p[i + 2] = -3.2 - 0.73 * (1 - Math.exp((p[i + 2] + 3.2) / 0.73));
        if (y > 1.63) continue;
        const r = Math.hypot(x / 6.14, p[i + 2] / 4.06);
        if (r < 0.88) continue;
        const base = 0.88 + 0.103 * (1 - Math.exp(-(r - 0.88) / 0.103));
        const factor = Math.min(1, Math.max(0, (y - 0.3) / 1.33));
        const f = base / r * (1 - factor) + factor;
        p[i] *= f;
        p[i + 2] *= f;
    }
}

// The return riser can be inspected by orbiting behind the mountain. Its
// horizontal elbow meets the bronze beast at [3.36, 6.33] inside the rock.
function serviceGallery(b, lamps, ultra) {
    const x = 0.774, z = -4.109;
    b.pipe(copper, 0.158, [[x, 0.79, -3.23], [x, 0.79, -3.876],
        [x, 0.883, -4.046], [x, 1.135, z], [x, 5.931, z], [x + 0.13, 6.224, z],
        [x + 0.411, 6.33, z], [3.019, 6.33, z], [3.27, 6.33, -4.022],
        [3.36, 6.33, -3.725], [3.36, 6.33, -1.747]], ultra ? 72 : 41);
    for (const y of [1.28, 1.876, 2.489, 4.313, 5.167, 5.831]) {
        b.stud(oxide, x, y, z, 0.209, 0.141);
        b.stud(gold, x, y + 0.036, z, 0.216, 0.035);
        b.stud(bronze, x, y, -3.773, 0.084, 0.678, 'z');
    }
    for (const cx of [1.309, 2.003, 2.846]) {
        b.stud(brass, cx, 6.33, z, 0.191, 0.113, 'x');
        b.stud(ink, cx, 6.33, -3.659, 0.064, 0.937, 'z');
    }
    b.stud(gold, 3.36, 6.33, -3.597, 0.193, 0.129, 'z');

    const y = 3.407;
    b.round(oxide, x, y, -3.909, 0.759, 0.929, 36);
    b.round(bronze, x, y, -4.378, 0.728, 0.096, 36);
    b.round(ink, x, y, -4.431, 0.622, 0.047, 36);
    b.hoop(brass, x, y, -4.398, 0.741, 0.048, 36, true);
    b.hoop(copper, x, y, -4.478, 0.537, 0.048, 36, true);
    b.hoop(brass, x, y, -4.631, 0.398, 0.044, 36, true);
    for (let i = 0; i < 12; i++) {
        const a = TAU * i / 12, s = Math.sin(a), c = Math.cos(a);
        b.stud(gold, x + 0.662 * s, y + 0.662 * c, -4.437, 0.044, 0.043, 'z');
        if (i % 2 === 0) b.rod(copper, 0.037, [x, y, -4.631], [x + 0.398 * s, y + 0.398 * c, -4.631]);
    }
    b.stud(copper, x, y, -4.573, 0.13, 0.316, 'z');
    b.stud(gold, x, y, -4.732, 0.088, 0.066, 'z');

    // Cantilevered grating, through-bolted ladder and corner lamp.
    for (let j = 0; j < 18; j++) b.box(j % 2 ? bronze : 0x89553c, -2.418 + j * 0.239, 2.08, -4.121, 0.221, 0.099, 1.117);
    for (const cx of [-2.361, -0.63, 1.548]) {
        b.rod(ink, 0.078, [cx, 1.23, -3.404], [cx, 2.018, -4.563]);
        b.box(ink, cx, 1.984, -4.016, 0.109, 0.108, 1.288);
        b.stud(bronze, cx, 2.478, -4.595, 0.047, 0.817);
        b.stud(brass, cx, 2.901, -4.595, 0.075, 0.081);
    }
    b.stud(brass, -0.412, 2.831, -4.595, 0.037, 3.915, 'x');
    for (const cx of [-1.964, -1.295]) {
        b.stud(oxide, cx, 4.068, -4.014, 0.043, 4.122);
        for (const level of [2.198, 3.567, 4.942, 6.037]) {
            b.stud(bronze, cx, level, -3.719, 0.052, 0.722, 'z');
            b.stud(gold, cx, level, -4.087, 0.066, 0.034, 'z');
        }
    }
    for (let i = 0; i < 12; i++) b.stud(brass, -1.629, 2.453 + 0.304 * i, -4.014, 0.033, 0.682, 'x');
    lantern(b, lamps, -2.222, 2.116, -4.183, false);
}

function staircase(root, ultra) {
    const b = new WaterclockParts(), lamps = new WaterclockParts();
    const count = 13, dx = 0.118, dz = -0.216, dy = 0.16;
    const x0 = -4.059, z0 = 2.344, yaw = Math.atan2(-dx, -dz);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const top = count * dy + 0.213;
    b.slab(0x625e54, -2.489, top - 0.197, -0.895, 2.16, 0.394, 1.387, 0.072);
    b.slab(0x716f62, -2.489, top - 0.039, -0.895, 2.253, 0.082, 1.439, 0.033);
    for (let i = 0; i < count; i++) {
        const x = x0 + i * dx, y = 0.213 + i * dy, z = z0 + i * dz;
        b.local([x, y, z, yaw], m => {
            m.slab(i % 2 ? 0x777267 : 0x625e59, 0, -0.101, 0, 1.096, 0.202, 0.312, 0.031);
            m.box(copper, 0, -0.038, 0.156, 0.91, 0.027, 0.011);
            for (const k of [-1, 1]) {
                if (i % 3 === 0) {
                    m.stud(bronze, k * 0.477, 0.246, 0, 0.047, 0.516);
                    m.stud(oxide, k * 0.477, 0.084, 0, 0.072, 0.175);
                    m.stud(gold, k * 0.477, 0.512, 0, 0.063, 0.068);
                }
                if (ultra) m.stud(brass, k * 0.361, 0.006, 0.092, 0.022, 0.018);
            }
        });
    }
    for (const side of [-1, 1]) {
        const post = (i, h) => [x0 + dx * i + side * c * 0.477, 0.213 + i * dy + h, z0 + dz * i - side * s * 0.477];
        b.rod(0x694230, 0.089, post(0, -0.197), post(12, -0.197));
        b.rod(brass, 0.038, post(0, 0.472), post(12, 0.472));
        b.rod(bronze, 0.019, post(0, 0.286), post(12, 0.286));
        for (const i of [2, 5, 8, 11]) {
            const p = post(i, -0.196);
            b.stud(ink, p[0], p[1] / 2 - 0.116, p[2], 0.106, p[1] + 0.232);
        }
    }
    lantern(b, lamps, -2.036, top, -0.573, true);
    lantern(b, lamps, -4.847, 0.801, 1.321, false);
    lantern(b, lamps, 3.387, 0.931, 2.164, false);
    serviceGallery(b, lamps, ultra);
    const masonry = b.finish(root, 'masonry', { metalness: 0.14, roughness: 0.56 });
    masonry.userData.noMerge = masonry.userData.noOutline = false;
    lamps.finish(root, 'lamps', { emissive: 0xff9128, emissiveIntensity: 2.33 }, false);
}

export function buildGrotto(root, ultra) {
    plinth(root, ultra);
    const rock = new WaterclockParts(), green = new WaterclockParts();
    cliff(rock, green, ultra);
    smallWorld(rock, green, ultra);
    veins(rock, green, ultra);
    seatOnPlinth(rock);
    seatOnPlinth(green);
    rock.finish(root, 'karst', { roughness: 0.83, metalness: 0.04, flatShading: true });
    green.finish(root, 'moss', { roughness: 0.91, metalness: 0.023 }, false);
    staircase(root, ultra);
}
