/* 店上方是老居民楼，不是空壳橱窗：有实际厚度的墙体、楼板、凹窗、回廊和外置管线。 */
import {district} from '../assets/nightmartLocalPrint.js';

import {planter} from './nightmartGreenery.js';

const IRON = 0x53636b,
    BLACK = 0x252f32,
    CEMENT = 0x939188,
    BRICK = 0x827061;
const DAMP = 0x626a65,
    MOSS = 0x3e534f,
    OCHRE = 0xcd955b;

function lintel({shell, steel}, x, y, z, w) {
    shell.soft(CEMENT, x, y, z + 0.088, w + 0.237, 0.127, 0.258, 0.034);
    steel.box(DAMP, x, y - 0.058, z + 0.231, w + 0.181, 0.024, 0.029);
}

function upstairsWindows(b, x, y, z, w, type, ultra) {
    const {shell, steel, wood, enamel, lights} = b;
    const h = 1.174;
    shell.box(DAMP, x, y, z + 0.005, w + 0.111, h + 0.073, 0.024);
    steel.box(BLACK, x, y, z + 0.035, w, h, 0.049);
    enamel.box(type === 1 ? 0x9a734e : 0x344d56, x, y, z + 0.065, w - 0.13, h - 0.107, 0.03);
    if (type === 1) {
        for (const d of [-1, 1]) {
            lights.box(0xe0b677, x + d * 0.216, y - 0.049, z + 0.083, 0.379, 0.943, 0.007);
            for (let i = 0; i < 9; i++) {
                wood.box(
                    i % 3 ? 0xa77a55 : 0xc89767,
                    x + d * (0.353 + i * 0.033),
                    y - 0.126,
                    z + 0.096,
                    0.033,
                    0.958,
                    0.018
                );
            }
        }
    } else if (type === 2) {
        // 一扇合拢的百叶，不给每户都点灯。
        for (let i = 0; i < 19; i++)
            steel.box(
                i % 4 === 2 ? 0x657274 : 0x4a5e64,
                x,
                y - 0.489 + 0.0547 * i,
                z + 0.086,
                w - 0.125,
                0.042,
                0.024
            );
    } else {
        for (let i = 0; i < 9; i++)
            wood.box(0x4b5656, x + (i - 4) * w * 0.091, y + 0.011, z + 0.082, 0.016, h - 0.18, 0.016);
        enamel.box(0x233945, x, y + 0.418, z + 0.102, w - 0.136, 0.111, 0.042);
    }
    if (type === 1) {
        // 窗前的小台灯与帘布在背光下形成剪影。
        wood.box(0x624233, x - 0.206, y - 0.39, z + 0.094, 0.023, 0.268, 0.022);
        wood.turned(
            x - 0.206,
            y - 0.284,
            z + 0.091,
            [
                [0, 0.121, 0x9f552c],
                [0.14, 0.069, 0xd98950],
                [0.143, 0.002, 0x9f552c],
            ],
            12
        );
    }
    for (const yEdge of [-h / 2, h / 2, 0.18]) steel.box(IRON, x, y + yEdge, z + 0.113, w, 0.033, 0.044);
    for (const xEdge of [-w / 2, w / 2, w * 0.047]) steel.box(IRON, x + xEdge, y, z + 0.113, 0.04, h, 0.044);
    lintel(b, x, y - 0.645, z, w);
    lintel(b, x, y + 0.663, z, w);
    if (type === 0 || type === 1) {
        const balcony = y - 0.746;
        shell.soft(0x8b8478, x, balcony, z + 0.299, w + 0.286, 0.121, 0.609, 0.024);
        for (let i = 0; i < (ultra ? 10 : 6); i++) {
            const t = i / (ultra ? 9 : 5);
            steel.box(0x444847, x + (t - 0.5) * (w + 0.21), balcony + 0.281, z + 0.589, 0.018, 0.499, 0.026);
        }
        steel.box(0x454e4d, x, balcony + 0.523, z + 0.59, w + 0.267, 0.028, 0.048);
        for (const d of [-1, 1]) {
            steel.box(0x454e4d, x + (d * (w + 0.21)) / 2, balcony + 0.523, z + 0.364, 0.045, 0.027, 0.462);
        }
        if (type === 0) planter(b, x - 0.118, balcony + 0.061, z + 0.397, 1.143, ultra);
        else planter(b, x + 0.411, balcony + 0.061, z + 0.397, 0.48, ultra);
    }
}

function serviceLines({steel, enamel}, ultra) {
    steel.pipe(
        0x767e78,
        0.041,
        [
            [-3.646, -0.014, -1.898],
            [-3.696, 0.131, -1.903],
            [-3.692, 3.19, -1.928],
            [-3.692, 3.65, -1.927],
            [-3.737, 6.576, -1.944],
        ],
        27
    );
    steel.pipe(
        0x697077,
        0.027,
        [
            [-3.616, 2.958, 2.073],
            [-3.627, 2.952, -2.092],
            [-3.685, 3.08, -2.281],
            [-3.697, 4.74, -2.281],
        ],
        24
    );
    for (const y of [0.404, 1.492, 2.581, 3.684, 4.429, 5.793, 6.31]) {
        steel.box(DAMP, -3.648, y, -1.94, 0.096, 0.053, 0.152);
    }
    enamel.soft(0x666b60, -3.642, 1.329, -1.657, 0.211, 0.584, 0.374, 0.03);
    steel.box(0x757a6f, -3.753, 1.327, -1.658, 0.044, 0.531, 0.336);
    steel.box(OCHRE, -3.779, 1.335, -1.66, 0.01, 0.108, 0.132);
    if (ultra)
        for (const y of [-0.174, 0.173]) {
            steel.rod(IRON, [-3.779, 1.327 + y, -1.72], [-3.784, 1.327 + y, -1.72], 0.012);
        }
}

// 水箱架、上人梯、避雷支架与旧电视天线。细管直接并入屋面金属批次。
function roofHardware({steel, shell, enamel}, ultra) {
    const x = 2.335,
        z = -1.523;
    const pipe = 0xabb4b3;
    for (const dx of [-0.414, 0.414]) {
        for (const dz of [-0.406, 0.406]) {
            steel.box(IRON, x + dx, 6.984, z + dz, 0.062, 0.75, 0.062);
            steel.rod(DAMP, [x + dx, 6.64, z + dz], [x - dx, 7.314, z + dz], 0.016, 6);
        }
    }
    steel.box(0x69787c, x, 7.339, z, 1.151, 0.078, 1.128);
    steel.turned(
        x,
        7.378,
        z,
        [
            [0, 0.439, IRON],
            [0.056, 0.478, pipe],
            [0.91, 0.478, 0x879ba3],
            [1.012, 0.434, pipe],
            [1.132, 0.137, pipe],
            [1.144, 0.012, pipe],
        ],
        24
    );
    for (let i = 0; i < 5; i++) steel.rim(IRON, x, 7.468 + i * 0.201, z, 0.482, 0.018, 16);
    steel.rod(IRON, [x, 8.507, z], [x, 8.586, z], 0.151, 16);
    steel.pipe(
        pipe,
        0.036,
        [
            [x + 0.454, 7.72, z],
            [x + 0.626, 7.613, z],
            [x + 0.651, 6.81, z],
            [x + 0.508, 6.69, z + 0.764],
        ],
        15
    );
    for (const d of [-1, 1]) {
        steel.pipe(
            pipe,
            0.019,
            [
                [x + 0.187 * d, 6.62, z + 0.683],
                [x + 0.187 * d, 7.5, z + 0.683],
                [x + 0.187 * d, 7.577, z + 0.493],
            ],
            10
        );
    }
    for (let j = 0; j < 5; j++) steel.box(0xbe9862, x, 6.769 + j * 0.156, z + 0.683, 0.374, 0.026, 0.031);
    const a = -2.755;
    shell.box(CEMENT, a, 6.734, 0.236, 0.34, 0.245, 0.34);
    steel.rod(pipe, [a, 6.84, 0.236], [a, 8.505, 0.236], 0.026, 8);
    for (const d of [-1, 1]) steel.rod(IRON, [a, 7.62, 0.236], [a + d * 0.529, 6.629, 0.14], 0.014, 6);
    steel.rod(pipe, [a - 0.703, 8.361, 0.055], [a + 0.904, 8.361, 0.468], 0.018, 7);
    for (let i = 0; i < 8; i++) {
        const r = 0.596 - 0.046 * i,
            u = a - 0.651 + i * 0.208,
            v = 0.068 + 0.053 * i;
        steel.rod(pipe, [u - 0.245 * r, 8.38, v + r], [u + 0.245 * r, 8.38, v - r], 0.013, 5);
    }
    // 低屋面的防护栏，花槽靠内，避开天沟。
    for (let i = 0; i < 6; i++) steel.box(IRON, 3.757 + i * 0.463, 5.804, 1.226, 0.042, 0.732, 0.042);
    for (const y of [5.72, 6.169]) steel.box(pipe, 4.915, y, 1.226, 2.394, 0.048, 0.046);
    shell.box(0x697475, 4.89, 5.495, 0.779, 1.97, 0.068, 0.723);
    planter({wood: shell, enamel}, 4.897, 5.529, 0.837, 1.768, ultra);
    if (ultra) {
        for (let i = 0; i < 4; i++) steel.box(IRON, -2.68 + i * 1.835, 6.927, 1.257, 0.04, 0.403, 0.04);
        steel.box(pipe, 0.073, 7.134, 1.257, 5.55, 0.041, 0.046);
        steel.pipe(
            IRON,
            0.019,
            [
                [a, 8.353, 0.263],
                [a + 0.117, 7.221, 0.359],
                [a + 0.881, 6.703, 0.378],
                [-0.15, 6.69, -1.53],
            ],
            21
        );
    }
}
function shopCanopy({wood, steel, lights}, ultra) {
    const x = 4.94,
        w = 2.246,
        n = 13;
    for (let i = 0; i < n; i++) {
        const left = x - w / 2 + (i * w) / n,
            right = left + w / n;
        const shade = i % 3 === 0 ? 0xebbd85 : 0xb5553a;
        const vertex = (u, y, z) => wood.vertex({x: left + (right - left) * u, y, z}, shade);
        for (let j = 0; j < 3; j++) {
            const at = (u, t) =>
                vertex(u, 3.535 - 0.239 * t - 0.053 * Math.sin(Math.PI * t), 1.501 + 1.765 * t);
            const a = at(0, j / 3),
                b = at(0, (j + 1) / 3),
                c = at(1, (j + 1) / 3),
                d = at(1, j / 3);
            wood.quad(a, b, c, d);
            const below = (k) =>
                wood.vertex(
                    {
                        x: wood.positions[k * 3],
                        y: wood.positions[k * 3 + 1] - 0.014,
                        z: wood.positions[k * 3 + 2],
                    },
                    shade,
                    0.61
                );
            wood.quad(below(d), below(c), below(b), below(a));
        }
        for (let j = 0; j < 4; j++) {
            const u = j / 4,
                v = (j + 1) / 4,
                hem = (t) => vertex(t, 3.23 - 0.053 * Math.sin(t * Math.PI), 3.266);
            wood.quad(hem(u), hem(v), vertex(v, 3.296, 3.266), vertex(u, 3.296, 3.266));
        }
    }
    steel.box(IRON, x, 3.259, 3.231, w + 0.045, 0.062, 0.065);
    for (const s of [-1, 1]) {
        const px = x + s * 1.046;
        steel.rod(IRON, [px, 3.506, 1.48], [px, 3.262, 3.234], 0.029, 7);
        if (ultra) steel.rod(IRON, [px, 2.997, 1.68], [px, 3.259, 3.234], 0.02, 6);
    }
    steel.box(IRON, x, 3.275, 2.554, w - 0.078, 0.079, 0.127);
    lights.box(0xffbf86, x, 3.227, 2.554, 1.796, 0.024, 0.072);
    // 前梁由斜撑承重，后轴固定在砖墙上。
    steel.rod(IRON, [x - w * 0.52, 3.528, 1.493], [x + w * 0.52, 3.528, 1.493], 0.061, 10);
    for (const d of [-1, 1]) {
        const px = x + d * 1.046;
        steel.box(IRON, px, 3.264, 1.532, 0.087, 0.607, 0.138);
        steel.rod(IRON, [px, 2.994, 1.551], [px, 2.997, 1.687], 0.026, 7);
    }
}

// 后巷的住户入口与店铺收货门分开。两扇门各对着平台，门扇向内开。
function alley({steel, wood, enamel, shell, lights}, m, signs, ultra) {
    m.plate(4.858, 2.675, -2.382, 2.516, 5.317, Math.PI, false, 0.87, 1.77);
    // 住户门面比主楼后墙内退约 28 厘米，平台从后巷铺砖延伸到门槛下。
    shell.box(CEMENT, 4.863, -0.079, -2.516, 1.392, 0.158, 0.296);
    for (const [x, z, w, home] of [
        [4.863, -2.393, 1.069, true],
        [1.735, -2.688, 1.412, false],
    ]) {
        shell.box(BLACK, x, 1.132, z, w + 0.154, 2.262, 0.094);
        enamel.box(home ? 0x688780 : 0x45616a, x, 1.107, z - 0.062, w, 2.145, 0.056);
        for (const d of [-1, 1]) {
            steel.box(IRON, x + d * w * 0.5, 1.112, z - 0.099, 0.053, 2.206, 0.065);
            steel.box(IRON, x + 0.399 * w, 1.032 + d * 0.074, z - 0.156, 0.029, 0.035, 0.106);
        }
        steel.box(0xd5b47b, x + 0.399 * w, 1.032, z - 0.212, 0.028, 0.211, 0.032);
        steel.box(IRON, x, 0.162, z - 0.101, w - 0.062, 0.228, 0.029);
        steel.box(DAMP, x, 0.017, z - 0.167, w + 0.187, 0.042, 0.376);
        steel.box(0x42515a, x, 2.355, z - 0.277, w + 0.356, 0.076, 0.583);
        lights.box(0xffcb84, x, 2.294, z - 0.363, 0.544, 0.054, 0.123);
        if (home) {
            enamel.box(0x152936, x, 1.625, z - 0.102, 0.747, 0.723, 0.044);
            for (let j = -2; j <= 2; j++)
                steel.box(0x87958d, x + 0.146 * j, 1.625, z - 0.139, 0.017, 0.737, 0.026);
            steel.box(0x916949, x, 1.687, z - 0.162, 0.643, 0.226, 0.051);
            signs.place(district.gate, x, 1.687, z - 0.193, 0.623, 0.206, Math.PI);
            steel.box(0x68665f, x - 0.703, 1.317, z - 0.058, 0.18, 0.341, 0.105);
            for (let j = 0; j < 4; j++)
                steel.box(0xc5af8f, x - 0.703, 1.21 + j * 0.053, z - 0.118, 0.112, 0.026, 0.025);
        } else {
            steel.box(IRON, x, 1.134, z - 0.112, 0.045, 2.155, 0.045);
            signs.place(district.curb, x + 0.336, 1.572, z - 0.097, 0.459, 0.251, Math.PI);
        }
    }
    // 窗台、穿墙管及外墙支架。
    for (const x of [0.52, 2.42]) {
        shell.box(CEMENT, x, 4.541, -2.906, 1.434, 0.111, 0.237);
        steel.box(IRON, x, 5.168, -2.846, 1.264, 1.163, 0.084);
        enamel.box(0x314658, x, 5.168, -2.903, 1.164, 1.06, 0.039);
        for (const y of [4.661, 5.426, 5.671]) steel.box(IRON, x, y, -2.941, 1.19, 0.029, 0.042);
        steel.box(IRON, x, 5.166, -2.943, 0.047, 1.053, 0.039);
    }
    for (const x of [-3.241, 3.271]) {
        steel.rod(0x889697, [x, 0.118, -2.942], [x, 6.404, -2.942], 0.062, 8);
        if (ultra)
            for (const y of [0.447, 2.321, 3.939, 5.88]) steel.box(IRON, x, y, -2.851, 0.153, 0.055, 0.367);
    }
    // 两只壁托固定外机，冷凝水管顺墙接入落水管。
    const x = 1.795;
    for (const d of [-1, 1]) {
        steel.box(IRON, x + d * 0.332, 3.806, 1.469, 0.055, 0.057, 0.421);
        steel.rod(IRON, [x + d * 0.332, 3.614, 1.265], [x + d * 0.332, 3.792, 1.615], 0.019, 6);
    }
    enamel.soft(0xb3b6a4, x, 4.082, 1.467, 1.012, 0.505, 0.346, 0.032, 2);
    steel.rod(BLACK, [x - 0.184, 4.083, 1.636], [x - 0.184, 4.083, 1.662], 0.206, 20);
    for (let j = -5; j <= 5; j++) {
        const chord = 2 * Math.sqrt(0.043 - (0.036 * j) ** 2);
        steel.box(0xbdbb9e, x - 0.184, 4.083 + 0.036 * j, 1.672, chord, 0.011, 0.018);
        steel.box(IRON, x + 0.274, 4.083 + 0.032 * j, 1.648, 0.298, 0.016, 0.012);
    }
    wood.box(0x8c5441, x + 0.276, 4.29, 1.647, 0.213, 0.04, 0.018);
    steel.pipe(
        CEMENT,
        0.029,
        [
            [x + 0.495, 4.088, 1.465],
            [2.441, 4, 1.43],
            [2.521, 3.796, 1.415],
            [3.018, 3.728, 1.409],
        ],
        14
    );
}

function apartment(b, m, signs, ultra) {
    const {shell, steel, wood, enamel} = b;
    // 外墙与楼板托着真实屋顶，俯视也不会上方漏空。
    shell.box(0xafa496, 0, 3.322, -0.116, 7.381, 0.321, 5.329);
    shell.box(BRICK, 0, 4.922, -0.776, 7.29, 2.994, 4.062);
    shell.box(0xaaa59a, 0, 6.418, -0.788, 7.604, 0.173, 4.362);
    shell.box(0x515b63, 0, 6.554, -0.784, 7.483, 0.116, 4.295);
    shell.box(0x64666a, 0, 6.681, 1.283, 7.606, 0.168, 0.195);
    shell.box(0x64666a, 0, 6.681, -2.879, 7.606, 0.168, 0.195);
    for (const d of [-1, 1]) {
        shell.box(0x747471, d * 3.739, 6.682, -0.797, 0.15, 0.174, 4.062);
        shell.box(CEMENT, d * 3.572, 4.921, 1.27, 0.196, 2.995, 0.109);
        m.plate(d * 3.653, 4.918, -0.784, 4.021, 2.992, (d * Math.PI) / 2, false, 1, 1);
    }
    m.plate(0, 4.924, 1.261, 7.102, 2.986, 0, false, 1.74, 1);
    m.plate(0, 4.923, -2.811, 7.25, 2.993, Math.PI, false, 1.74, 1);
    shell.box(CEMENT, 0, 3.831, 1.275, 7.238, 0.13, 0.189);
    for (const [x, kind, span] of [
        [-2.414, 0, 1.32],
        [-0.402, 1, 1.46],
        [1.671, 2, 1.359],
    ]) {
        upstairsWindows(b, x, 5.193, 1.275, span, kind, ultra);
    }
    // 背面楼窗与横走明管；侧面不允许露出剖面缝。
    steel.box(0x4c555c, -1.972, 5.163, -2.858, 1.472, 1.281, 0.068);
    steel.box(0x324650, -1.972, 5.163, -2.901, 1.341, 1.138, 0.022);
    steel.box(IRON, -1.972, 5.163, -2.922, 0.07, 1.253, 0.03);
    steel.box(CEMENT, -1.972, 4.482, -2.937, 1.729, 0.13, 0.234);
    for (const [z, h, size] of [
        [0.51, 0.84, 1.11],
        [-0.94, 1.23, 1.28],
    ]) {
        steel.box(0x2a373e, -3.669, 5.284, z, 0.069, h, size);
        enamel.box(0x566e77, -3.708, 5.284, z, 0.018, h - 0.128, size - 0.125);
        for (let i = 0; i < (ultra ? 13 : 8); i++)
            steel.box(
                0x4e5a60,
                -3.724,
                5.284,
                z - size * 0.39 + (size * 0.8 * i) / (ultra ? 12 : 7),
                0.016,
                h * 0.875,
                0.029
            );
        shell.box(CEMENT, -3.76, 5.284 - h * 0.552, z, 0.332, 0.098, size + 0.247);
    }
    // 隔壁住户屋顶放空调外机、排气管与水箱，不与店招抢光。
    for (const x of [-1.71, 0.078]) {
        shell.soft(0x747b77, x, 6.974, -1.821, 1.229, 0.645, 0.82, 0.04);
        for (let i = 0; i < 9; i++) steel.box(BLACK, x, 6.758 + 0.052 * i, -1.4, 1.045, 0.022, 0.015);
        steel.rod(BLACK, [x, 7.286, -1.82], [x, 7.301, -1.82], 0.337, 19);
        steel.rim(IRON, x, 7.31, -1.82, 0.282, 0.012);
    }
    roofHardware(b, ultra);

    shell.box(0x6d6e68, -3.501, 1.586, -1.99, 0.219, 3.17, 1.229);
    m.plate(-3.614, 1.565, -1.986, 1.22, 3.124, -Math.PI / 2, false, 0.49, 1);
    shell.box(0x716b5f, -3.511, 0.354, -0.078, 0.179, 0.71, 4.339);
    m.plate(-3.606, 0.351, -0.07, 4.326, 0.668, -Math.PI / 2, false, 1.28, 0.24);
    shell.box(CEMENT, -3.531, 0.725, -0.045, 0.266, 0.075, 4.299);
    shell.box(0x8c8474, -3.373, 1.619, 2.373, 0.391, 3.241, 0.395);
    m.plate(-3.383, 1.618, 2.581, 0.384, 3.24, 0, false, 0.16, 1);
    shell.box(0x81766a, 3.423, 1.619, 2.375, 0.505, 3.24, 0.418);
    m.plate(3.44, 1.618, 2.59, 0.489, 3.211, 0, false, 0.2, 1);
    // 收银台后的壁挂菜单，避开正面的橱窗告示。
    for (const [z, area] of [
        [0.263, district.noodles],
        [1.186, district.wings],
    ]) {
        wood.box(0x754732, 3.41, 1.971, z, 0.065, 0.595, 0.862);
        signs.place(area, 3.372, 1.971, z, 0.809, 0.55, -Math.PI / 2);
    }
    // 两栋建筑交界的整面防雨墙，封住收银台右侧与修理铺退线之间的缺口。
    shell.box(0x9baba4, 3.508, 1.575, 0.841, 0.156, 3.159, 2.72);
    m.plate(3.594, 1.589, 1.829, 0.734, 3.153, Math.PI / 2, false, 0.296, 1);
    wood.box(0x386055, 3.421, 0.448, 0.836, 0.022, 0.899, 2.672);
    wood.box(0x946644, 3.402, 0.914, 0.836, 0.049, 0.05, 2.672);
    serviceLines(b, ultra);
    // 檐沟向右侧落水管收口，管卡紧贴砖墙。
    steel.box(IRON, 0.03, 6.398, 1.438, 7.469, 0.098, 0.107);
    steel.pipe(
        0x8c9992,
        0.057,
        [
            [3.158, 6.411, 1.413],
            [3.159, 6.157, 1.446],
            [3.023, 5.949, 1.422],
            [3.023, 3.756, 1.42],
            [3.11, 3.433, 1.453],
        ],
        19
    );
    for (const y of [3.908, 4.864, 5.883]) steel.box(0xb89165, 3.023, y, 1.409, 0.156, 0.044, 0.17);

    steel.box(0x49575a, -3.644, 2.502, 1.662, 0.023, 0.391, 0.975);
    signs.place(district.lane, -3.658, 2.501, 1.661, 0.926, 0.345, -Math.PI / 2);
    wood.box(0xab9d84, 3.689, 0.09, -1.593, 0.284, 0.178, 2.33);
}

function shutterRoom(b, m, signs, ultra) {
    const {shell, steel, enamel, lights} = b;
    const x = 4.851,
        z = 1.378;
    shell.box(0x6e736d, x, 2.682, -0.451, 2.563, 5.364, 3.851);
    shell.box(0x777c7a, x, 5.392, -0.428, 2.753, 0.143, 4.019);
    shell.box(0x505d69, x, 5.499, -0.725, 2.563, 0.108, 3.373);
    m.plate(x, 4.076, 1.479, 2.526, 2.619, 0, false, 0.83, 0.84);
    m.plate(6.14, 2.67, -0.451, 3.848, 5.335, Math.PI / 2, false, 1.28, 1.7);
    // 修理铺单扇卷帘净宽 0.93 米，右边是售货机专用墙，左侧是周转箱。
    const mid = 4.676;
    m.plate(x, 1.262, 1.481, 2.522, 2.51, 0, false, 0.84, 0.84);
    shell.box(DAMP, mid, 0.045, 1.789, 1.035, 0.099, 0.631);
    steel.box(0xbcb399, mid, 0.099, 2.05, 0.947, 0.017, 0.093);
    shell.box(BLACK, mid, 1.312, 1.52, 1.102, 2.452, 0.079);
    steel.box(0x424e58, mid, 1.23, 1.566, 0.961, 2.306, 0.06);
    const count = ultra ? 33 : 22;
    for (let i = 0; i < count; i++) {
        const h = 2.191 / count;
        steel.box(i % 3 ? 0x849694 : 0x7a8786, mid, 0.193 + (i + 0.5) * h, 1.604, 0.936, h * 0.82, 0.026);
    }
    for (const s of [-1, 1]) {
        steel.box(0x576e73, mid + s * 0.492, 1.288, 1.577, 0.063, 2.437, 0.177);
        enamel.box(0xbd9868, mid + s * 0.479, 1.293, 1.671, 0.016, 2.372, 0.014);
    }
    steel.box(MOSS, mid, 0.154, 1.626, 0.931, 0.112, 0.074);
    steel.box(IRON, mid, 0.366, 1.63, 0.291, 0.113, 0.029);
    steel.pipe(
        0xa09c86,
        0.016,
        [
            [mid - 0.115, 0.361, 1.634],
            [mid - 0.106, 0.331, 1.709],
            [mid + 0.106, 0.331, 1.709],
            [mid + 0.115, 0.361, 1.634],
        ],
        9
    );
    steel.box(0x384950, mid, 2.415, 1.616, 1.043, 0.175, 0.209);
    // 便利店隔壁的修理铺。牌匾的上沿嵌入雨棚前梁，伸出主店檐口的遮挡区。
    shell.box(0x7b6c62, 4.94, 2.919, 3.192, 2.16, 0.633, 0.103);
    signs.place(district.shutter, 4.94, 2.914, 3.251, 2.092, 0.552);
    steel.box(0x504d45, x, 3.146, z + 0.24, 2.428, 0.079, 0.516);
    enamel.box(0x3c4b4a, x, 3.109, z + 0.293, 0.788, 0.051, 0.179);
    lights.box(0xc4a476, x, 3.083, z + 0.289, 0.743, 0.012, 0.067);
    upstairsWindows(b, x - 0.153, 4.434, 1.483, 1.29, 2, ultra);
    alley(b, m, signs, ultra);
}

export function buildBlock(buckets, masonry, signs, ultra) {
    apartment(buckets, masonry, signs, ultra);
    shutterRoom(buckets, masonry, signs, ultra);
    shopCanopy(buckets, ultra);
}
