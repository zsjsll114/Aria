/* 雪山缆车站 · 雪线与山体。切面地台、岩层、枝上的积雪全部是原生顶点；
 * 两档共用相同的高度函数与山脊线，升级密度不会挪动站脚、树根或轨迹。 */
import { THREE } from '../threeRef.js';
import { DaylightCraft } from './daylightCraft.js';

const point = (x, y, z) => new THREE.Vector3(x, y, z);
const TAU = 2 * Math.PI;
const snow = 0xe8f6fa, ice = 0xafc9de, slate = 0x547486;
const widthAt = z => 7.52 - 0.89 * Math.max(0, Math.abs(z) - 3.95);

export function snowLevel(x, z) {
    const shelf = Math.max(0, x - 0.55) * 0.17 / (1 + Math.exp(1.65 * (z - 2.24)));
    return 0.22 + 0.051 * (x + 5.6) + shelf
        + 0.072 * Math.sin(x * 1.35 + z * 0.91) + 0.038 * Math.cos(x * 2.12 - z * 1.43);
}

function terrain(b, ultra) {
    const nx = ultra ? 72 : 40, nz = ultra ? 44 : 24;
    const edge = [];
    let prev;
    for (let j = 0; j <= nz; j++) {
        const z = -5 + 10 * j / nz;
        const row = [];
        for (let i = 0; i <= nx; i++) {
            const x = widthAt(z) * (i * 2 / nx - 1);
            const tint = z < -0.5 ? 0xc8e2ee : snow;
            row.push(b.vertex(point(x, snowLevel(x, z), z), tint, 0.979 + 0.021 * Math.sin(1.8 * z + 0.8 * x)));
            if (j && i) b.quad(prev[i - 1], row[i - 1], row[i], prev[i]);
        }
        prev = row;
    }
    for (let i = 0; i < nx; i++) edge.push([widthAt(5) * (i * 2 / nx - 1), 5]);
    for (let i = 0; i < nz; i++) {
        const z = 5 - i * 10 / nz;
        edge.push([widthAt(z), z]);
    }
    const total = edge.length;
    for (let i = 0; i < total; i++) edge.push([-edge[i][0], -edge[i][1]]);
    let last;
    // 手作木台：磨边深蓝漆底、黄铜嵌线、染色桦木、雪檐下的蓝冰层。
    for (const [scale, y, tint] of [
        [0.973, -0.72, 0x1e3242], [0.989, -0.68, 0x354c56], [0.993, -0.565, 0x243e4e],
        [0.993, -0.55, 0xf6c183], [0.993, -0.518, 0xd69448], [0.994, -0.507, 0x633829],
        [0.995, -0.463, 0x93583c], [0.995, -0.238, 0xba7950], [0.997, -0.198, 0x663323],
        [1, -0.178, slate], [1, -0.074, ice], [1.001, 'lip', 0x9cb9d5], [1, 'top', snow],
    ]) {
        const row = edge.map(([x, z]) => {
            const h = y === 'top' ? snowLevel(x, z) : y === 'lip' ? snowLevel(x, z) - 0.089 : y;
            return b.vertex(point(x * scale, h, z * scale), tint);
        });
        if (last) {
            for (let i = 0; i < row.length; i++) {
                const j = (i + 1) % row.length;
                b.quad(last[i], last[j], row[j], row[i]);
            }
        } else {
            const pivot = b.vertex(point(0, -0.72, 0), 0x1d303b);
            for (let i = 0; i < row.length; i++) b.indices.push(pivot, row[(i + 1) % row.length], row[i]);
        }
        last = row;
    }
    for (const x of [-5.69, -4.93, -0.81, 0.81, 4.93, 5.69]) {
        b.rod(0xc79654, [x, -0.354, 4.97], [x, -0.354, 4.99], 0.048, 10);
        b.rod(0x694432, [x - 0.02, -0.354, 4.992], [x + 0.02, -0.354, 4.992], 0.006);
    }
    b.box(0x264553, 0, -0.355, 4.986, 1.448, 0.243, 0.032);
    for (let i = -2; i <= 2; i++) {
        const x = i * 0.187, top = -0.274 - 0.027 * Math.abs(i);
        b.rod(0xffc878, [x - 0.123, -0.422, 5.005], [x, top, 5.005], 0.011);
        b.rod(0xffc878, [x + 0.123, -0.422, 5.005], [x, top, 5.005], 0.011);
    }
}

// 用同一条不对称锯齿刃联结数个冰斗，不使用一排正圆锥。
// 山脊向前后两侧收脚；所有层都随沟槽横向弯折，雪线随背风坡下探。
const crest = [
    [-6.58, 0.07, -3.52], [-6.41, 1.36, -3.94], [-5.94, 2.51, -3.73],
    [-5.52, 2.17, -3.39], [-4.94, 2.81, -3.25], [-4.75, 2.77, -3.18],
    [-4.16, 3.72, -3.44], [-3.76, 3.42, -3.63], [-3.43, 3.55, -3.69],
    [-3.13, 3.35, -3.68], [-2.61, 4.83, -3.47], [-2.24, 5.26, -3.18],
    [-2.09, 5.11, -3.14], [-1.91, 4.94, -3.16], [-1.76, 4.39, -3.08],
    [-1.28, 4.27, -3.15], [-1.01, 4.56, -3.43], [-0.72, 4.32, -3.57],
    [-0.12, 5.41, -3.55], [0.21, 5.63, -3.41], [0.56, 6.75, -3.04],
    [0.97, 7.14, -2.93], [1.14, 6.81, -2.87], [1.35, 6.66, -2.76],
    [1.68, 5.37, -3.13], [1.94, 5.04, -3.74], [2.43, 3.87, -3.87],
    [2.94, 3.53, -3.92], [3.38, 2.62, -3.97], [4.26, 2.78, -4.12],
    [5.13, 2.38, -4.16], [5.77, 2.61, -4.03], [6.64, 0.18, -4.05],
];

function massif(b, ultra) {
    const levels = ultra ? 14 : 8;
    const ridge = [];
    for (let i = 0; i < crest.length - 1; i++) {
        const [x, y, z] = crest[i], [x2, y2, z2] = crest[i + 1];
        const count = Math.ceil((x2 - x) * (ultra ? 8 : 4));
        for (let j = 0; j < count; j++) {
            const u = j / count;
            ridge.push([x + (x2 - x) * u, y + (y2 - y) * u + (j ? Math.cos(i + 8 * j) * 0.066 : 0), z + (z2 - z) * u]);
        }
    }
    ridge.push(crest[crest.length - 1]);
    for (const side of [-1, 1]) {
        let last;
        for (let j = 0; j <= levels; j++) {
            const row = [];
            for (let i = 0; i < ridge.length; i++) {
                const [x, y, z] = ridge[i];
                const v = j / levels;
                const bend = Math.sin(Math.PI * v);
                const u = v + Math.sin(4.6 * i + 2.17 * j) * 0.156 * bend / levels;
                const canyon = Math.sin(4.7 * x + 2.23 * u) + 0.42 * Math.sin(10.8 * x - 3.01 * u);
                const pitch = 1.12 + 0.177 * Math.sin(3.2 * x);
                const base = side < 0 ? -4.925 : x > 1.92 ? -3.609 : x < -2.82 ? -1.571 : -0.07;
                const px = x + 0.137 * Math.sin(3.02 * x + side * 3.1 * u) * bend;
                const py = 0.03 + (y - 0.03) * Math.pow(1 - u, pitch) + bend * (0.326 * canyon + 0.126 * Math.sin(2 * i + 4 * j));
                const pz = z + (base - z) * u + side * bend * 0.117 * canyon;
                row.push([px, py, pz]);
                if (!last || !i) continue;
                const line = u + 0.13 * Math.sin(5.57 * x - 7.2 * u) - 0.104 * canyon;
                const facet = Math.sin(1.92 * i + 0.81 * j);
                const dark = line > 0.31 && line < 0.72 && facet + 0.54 * canyon > -0.42;
                const rock = dark ? (facet > 0.49 ? 0x667f98 : 0x839bb1) : 0xc2dbe9;
                const lip = j === 1 || line < 0.27 ? 0xfffcf6 : dark ? 0xa0b6c7 : 0xe4f1f9;
                b.patch(last[i - 1], last[i], row[i], row[i - 1], lip, j === 1 ? snow : rock);
            }
            last = row;
        }
    }
}

function spruce(b, x, z, h, seed, ultra) {
    const y = snowLevel(x, z) - 0.059;
    b.rod(0x694938, [x, y, z], [x, y + h * 0.933, z], h * 0.021, 7, true);
    const layers = ultra ? 8 : 6;
    for (let i = 0; i < layers; i++) {
        const t = i / (layers - 1);
        const cy = y + h * (0.30 + t * 0.665);
        const reach = h * (0.214 - t * 0.158);
        const branches = Math.round((ultra ? 11 : 8) - t * 3);
        const core = point(x, cy + h * 0.035, z);
        for (let j = 0; j < branches; j++) {
            const a = j * TAU / branches + 2.4 * i + seed;
            const len = reach * (0.962 + 0.152 * Math.sin(j * 8.63 + i * 1.97 + seed));
            const dx = Math.cos(a), dz = Math.sin(a);
            const at = (u, v, height) => point(x + len * (u * dx + v * dz), cy + h * height, z + len * (u * dz - v * dx));
            const drape = 0.124 - 0.046 * t + 0.014 * Math.sin(5.13 * a + seed);
            const green = j % 3 ? 0x123d40 : 0x195453;
            const p = b.vertex(core, 0x143b3e);
            const l = b.vertex(at(0.63, -0.365, -drape * 0.68), green);
            const r = b.vertex(at(0.63, 0.365, -drape * 0.68), green);
            const d = b.vertex(at(1.075, 0, -drape), 0x29584e);
            const mid = b.vertex(at(0.64, 0, -drape * 0.44), 0x518b77);
            b.indices.push(p, l, mid, p, mid, r, mid, l, d, mid, d, r);
            if (ultra) for (const side of [-1, 1]) {
                const twig = b.vertex(at(0.957, side * 0.237, -drape * 0.842), 0x225950);
                b.indices.push(side < 0 ? l : r, mid, twig, twig, mid, d);
            }
            if ((j + 2 * seed + i) % 4 === 0 && t < 0.84) continue;
            const s = b.vertex(at(0, 0, 0.051), snow);
            const left = b.vertex(at(0.59, -0.287, -drape * 0.52), ice);
            const right = b.vertex(at(0.59, 0.287, -drape * 0.52), 0xc3dfea);
            const apex = b.vertex(at(0.62, 0, -drape * 0.18), 0xf1f9f9);
            const end = b.vertex(at(0.873, 0, -drape * 0.73), snow);
            b.indices.push(s, left, apex, s, apex, right, apex, left, end, apex, end, right);
            if (ultra) {
                const nose = b.vertex(at(0.836, 0, -drape * 0.886), ice);
                b.indices.push(end, left, nose, end, nose, right);
            }
        }
    }
}

// 谷底两条略有起伏的雪板压痕。纵横离散都按雪面的高度函数采样。
function powderTrail(b) {
    for (const d of [-1, 1]) {
        let last;
        for (let i = 0; i <= 94; i++) {
            const x = -6.34 + i * 12.68 / 94;
            const z = 3.725 + Math.sin(0.93 * x) * 0.347 + d * 0.108;
            const verts = [-0.041, 0.002, 0.035].map((u, j) => {
                const h = snowLevel(x, z + u);
                return b.vertex(point(x, h + (j === 2 ? 0.037 : 0.021), z + u), [0xb6cedd, 0x96b4ca, 0xf5f8fb][j]);
            });
            if (last) {
                b.quad(last[0], last[1], verts[1], verts[0]);
                b.quad(last[1], last[2], verts[2], verts[1]);
            }
            last = verts;
        }
    }
}

// 埋入雪地的两段雪栅：深雪侧漏风的横档、细绳与暖色反光桩。
// 坐标刻意避开轨迹中心和轿厢在两端的投影，不在歌词留白处堆砌道具。
function piste(b, ultra) {
    for (const route of [
        [[-5.014, 2.483], [-4.414, 2.584], [-3.814, 2.676], [-3.214, 2.713]],
        [[2.13, 2.933], [2.77, 2.874], [3.41, 2.767], [4.05, 2.753]],
    ]) {
        let last;
        for (const [x, z] of route) {
            const y = snowLevel(x, z);
            b.box(0x895336, x, y + 0.209, z, 0.078, 0.537, 0.083);
            b.box(0xb83b27, x, y + 0.439, z, 0.087, 0.081, 0.091);
            b.oval(snow, x, y + 0.483, z, 0.065, 0.058, 0.063);
            b.oval(0xe1f0f8, x, y + 0.027, z, 0.189, 0.093, 0.156, ultra);
            if (last) {
                const [px, py, pz] = last;
                for (const dy of [0.132, 0.321]) {
                    b.rod(0xab6f4a, [px, py + dy, pz + 0.042], [x, y + dy, z + 0.042], 0.031, 5, true);
                    if (ultra) b.rod(0xe3f0f4, [px, py + dy + 0.029, pz + 0.045], [x, y + dy + 0.029, z + 0.045], 0.013, 5, true);
                }
            }
            last = [x, y, z];
        }
    }
    // 两片红色小回转旗，红白分段杆脚和金属固定座。
    for (const [x, z] of [[-1.88, 4.184], [4.81, 4.095]]) {
        const y = snowLevel(x, z);
        b.rod(0x263844, [x, y - 0.048, z], [x, y + 0.652, z], 0.021);
        for (let j = 0; j < 3; j++) {
            b.rod(0xe3441e, [x, y + j * 0.208, z], [x, y + 0.113 + j * 0.208, z], 0.024);
        }
        b.oval(0xe3a34c, x, y + 0.653, z, 0.031);
        const a = point(x, y + 0.592, z), c = point(x, y + 0.401, z);
        const tip = point(x - 0.331, y + 0.47, z + 0.052);
        b.indices.push(b.vertex(a, 0xe73e23), b.vertex(tip, 0xff7540), b.vertex(c, 0xcd331c));
    }
}

export function buildSnowfield(root, ultra) {
    const b = new DaylightCraft();
    terrain(b, ultra);
    powderTrail(b);
    piste(b, ultra);
    b.finish(root, 'cablecar_powder', { roughness: 0.92 });
    const ranges = new DaylightCraft();
    massif(ranges, ultra);
    ranges.finish(root, 'cablecar_alps', { roughness: 0.93 });
    const forest = new DaylightCraft();
    for (const [i, tree] of [
        [-6.86, -1.98, 2.08], [-6.88, -0.37, 1.42], [-6.54, 1.91, 1.33],
        [-2.37, -0.48, 2.23], [-2.19, 0.46, 1.68], [-1.48, 0.18, 2.75],
        [-0.71, -0.24, 1.69], [-0.28, 0.47, 1.26], [0.26, -0.33, 2.97],
        [1.18, 0.31, 2.38], [1.26, -0.62, 3.35],
        [6.88, -1.58, 2.03], [6.76, 1.98, 1.68], [6.12, 2.84, 1.21],
        [-5.73, 3.09, 0.74], [4.89, 3.07, 0.62],
    ].entries()) spruce(forest, ...tree, i + 5, ultra);
    if (ultra) {
        for (const [i, tree] of [
            [-6.79, 2.55, 0.97], [-1.94, -0.71, 1.43], [-1.05, 0.66, 0.88],
            [0.63, 0.56, 0.85], [6.98, 0.76, 1.15], [5.48, 3.04, 0.81],
        ].entries()) spruce(forest, ...tree, i + 27, true);
    }
    forest.finish(root, 'cablecar_firs', { roughness: 0.92 });
}
