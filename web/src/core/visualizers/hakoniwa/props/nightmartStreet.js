/* 一段真实连通的街口：店门与人行道齐平，路缘转入背街，门口的电单车和排水件标出尺度。
 * 外景保留路灯、人行道与街角，远处只留夜色。 */
import {THREE} from '../threeRef.js';
import {district} from '../assets/nightmartLocalPrint.js';
import {seededMart} from '../assets/nightmartMasonry.js';

import {roadsideTree} from './nightmartGreenery.js';
import {drinkLabel} from '../assets/nightmartPackaging.js';

const CURB = 0x858680,
    IRON = 0x536368,
    DARK = 0x283e48,
    RIDGE = 0x666e6c;
const INDIGO = 0x395663,
    DENIM = 0x476658,
    STRAW = 0xbb9e6b;

function sidewalk({shell, steel, enamel, wood}, m, ultra) {
    // 街段的断面留在夜色里，不描金边，也没有独立展品台。
    shell.soft(0x3d4b56, -0.18, -0.381, 0.369, 14.59, 0.413, 12.08, 0.25, 6);
    const streetY = -0.161;
    m.street.plate(-0.18, streetY, 0.368, 14.494, 12.006, 0, true, 1.6, 1.4);
    // 墙面退进的修理铺也要接到人行道，台阶落在实铺砖面上。
    shell.box(0x666a65, 1.051, -0.083, 3.005, 10.67, 0.155, 1.646);
    shell.box(0x666a65, 5.034, -0.083, 1.823, 2.697, 0.155, 0.718);
    m.curb.plate(5.034, -0.004, 1.824, 2.697, 0.716, 0, true, 0.688, 0.19);
    // 人行道绕到侧窗，树池和路灯都坐落在路缘内侧。
    shell.box(0x686f72, -5.994, -0.08, 0.205, 2.166, 0.157, 7.236);
    m.curb.plate(-5.994, 0.001, 0.205, 2.165, 7.236, 0, true, 0.542, 1.72);
    for (let i = 0; i < 4; i++) shell.box(CURB, -6.801 + i * 0.525, -0.088, 3.885, 0.518, 0.145, 0.196);
    shell.box(0x666a65, -4.248, -0.079, 0.449, 1.327, 0.16, 6.33);
    shell.box(0x666a65, 0.644, -0.08, -3.035, 11.116, 0.159, 0.763);
    m.curb.plate(1.047, -0.004, 3.004, 10.652, 1.629, 0, true, 2.7, 0.43);
    m.curb.plate(-4.249, 0.003, 0.443, 1.314, 6.326, 0, true, 0.42, 1.42);
    m.curb.plate(0.637, 0.001, -3.034, 11.094, 0.747, 0, true, 2.8, 0.23);
    for (let i = 0; i < 19; i++) {
        const x = -4.697 + i * 0.6;
        shell.soft(i % 4 === 3 ? 0x797d79 : CURB, x, -0.09, 3.882, 0.584, 0.15, 0.209, 0.03, 1);
        shell.box(i % 3 ? 0xc3b17f : 0xad9d6b, x, -0.002, 3.554, 0.565, 0.008, 0.252);
        if (!ultra) continue;
        for (let j = 0; j < 4; j++) {
            enamel.box(0xc5a963, x, 0.007, 3.47 + j * 0.055, 0.527, 0.017, 0.022);
        }
    }
    for (let i = 0; i < 11; i++) {
        shell.soft(i % 3 ? CURB : RIDGE, -7.084, -0.084, 3.478 - i * 0.641, 0.187, 0.151, 0.634, 0.025, 1);
    }
    // 居民区划线不是反光雪白；局部缺角和暗道均匀分布，不画全屏噪纹。
    const r = seededMart(140813);
    for (let i = 0; i < 6; i++) {
        const x = -6.721 + i * 0.524;
        const w = 0.268 + r() * 0.043;
        wood.box(0xa9aba0, x, -0.157, 4.88, w, 0.003, 1.27);
        for (let j = 0; j < (ultra ? 7 : 2); j++) {
            const z = 4.298 + r() * 1.15;
            wood.box(
                0x3b4b54,
                x + (r() - 0.5) * 0.11,
                -0.154,
                z,
                0.024 + r() * 0.109,
                0.002,
                0.019 + r() * 0.047
            );
        }
    }
    for (let i = 0; i < 4; i++) wood.box(0xb4a17a, -1.41 + 2.173 * i, -0.157, 6.085, 1.338, 0.004, 0.037);
    steel.turned(
        -1.768,
        -0.167,
        5.139,
        [
            [0, 0.296, RIDGE],
            [0.015, 0.297, IRON],
            [0.023, 0.261, DARK],
            [0.023, 0.001, 0x687171],
        ],
        26
    );
    steel.rim(0x838577, -1.768, -0.141, 5.139, 0.232, 0.006, 24);
    for (let i = -5; i <= 5; i++) {
        const dx = i * 0.031;
        steel.box(0x404f56, -1.768 + dx, -0.136, 5.139, 0.012, 0.005, 2 * Math.sqrt(0.041 - dx * dx));
    }
    for (const [x, z] of [
        [3.223, 3.963],
        [-3.963, 3.969],
        [-7.115, -0.87],
    ]) {
        steel.box(IRON, x, -0.158, z, 0.444, 0.022, 0.103);
        for (let i = -5; i <= 5; i++) steel.box(0x283438, x + i * 0.035, -0.145, z, 0.013, 0.006, 0.079);
    }
}

function deliveryBike({steel, enamel, wood, glass}, ultra) {
    const x = -4.24,
        z = -0.77,
        axle = 0.313;
    const wheel = new THREE.TorusGeometry(0.278, 0.032, 6, ultra ? 27 : 16);
    const spokeRim = new THREE.TorusGeometry(0.231, 0.009, 5, ultra ? 25 : 16);
    for (const d of [-1, 1]) {
        const q = z + d * 0.586;
        steel.add(wheel.clone().rotateY(Math.PI / 2), 0x293135, x, axle, q);
        steel.add(spokeRim.clone().rotateY(Math.PI / 2), IRON, x, axle, q);
        steel.rod(0xaaa89d, [x - 0.064, axle, q], [x + 0.064, axle, q], 0.039);
        for (let i = 0; i < (ultra ? 15 : 8); i++) {
            const a = (i * Math.PI * 2) / (ultra ? 15 : 8);
            steel.rod(
                0x8e9590,
                [x, axle, q],
                [x, axle + Math.cos(a) * 0.228, q + Math.sin(a) * 0.228],
                0.004,
                5
            );
        }
        for (const side of [-1, 1]) {
            const p = [];
            for (let i = 0; i <= 10; i++) {
                const a = -0.99 + i * 0.195;
                p.push([x + 0.034 * side, axle + Math.cos(a) * 0.31, q + Math.sin(a) * 0.31]);
            }
            enamel.pipe(0x4c6965, 0.022, p, 18);
        }
    }
    const frame = [
        [0.02, 0.312, -0.586],
        [0.001, 0.408, -0.094],
        [0.003, 0.435, 0.236],
        [0.02, 0.77, 0.442],
    ];
    for (const side of [-1, 1]) {
        enamel.pipe(
            DENIM,
            0.034,
            frame.map(([a, b, c]) => [x + a + side * 0.069, b, z + c]),
            15
        );
        steel.rod(IRON, [x + 0.058 * side, 0.334, z + 0.586], [x + 0.057 * side, 0.806, z + 0.445], 0.022);
    }
    wood.soft(0x6b6558, x, 0.506, z - 0.013, 0.213, 0.155, 0.386, 0.037);
    steel.rod(IRON, [x, 0.482, z - 0.343], [x, 0.812, z - 0.356], 0.018);
    wood.soft(0x443b37, x, 0.841, z - 0.352, 0.225, 0.08, 0.288, 0.038);
    steel.rod(IRON, [x, 0.731, z + 0.43], [x, 1.041, z + 0.381], 0.018);
    steel.pipe(
        IRON,
        0.018,
        [
            [x - 0.246, 1.041, z + 0.362],
            [x - 0.08, 1.033, z + 0.405],
            [x + 0.08, 1.033, z + 0.405],
            [x + 0.24, 1.05, z + 0.362],
        ],
        11
    );
    for (const d of [-1, 1])
        enamel.rod(0x363a38, [x + 0.167 * d, 1.051, z + 0.365], [x + 0.261 * d, 1.049, z + 0.358], 0.029);
    enamel.soft(0x284345, x, 0.759, z + 0.579, 0.18, 0.136, 0.172, 0.04);
    glass.box(0xffe3a3, x, 0.765, z + 0.672, 0.143, 0.084, 0.018);
    enamel.box(0xa44832, x, 0.634, z - 0.729, 0.181, 0.064, 0.035);
    // 送货箱盖和绑带稍有松垂，后架与脚撑都有连接点。
    steel.box(0x565b54, x, 0.642, z - 0.621, 0.339, 0.041, 0.511);
    wood.soft(0x906d49, x, 0.805, z - 0.603, 0.349, 0.289, 0.469, 0.045);
    wood.soft(0xb38a55, x, 0.973, z - 0.603, 0.368, 0.053, 0.481, 0.024);
    for (const d of [-1, 1]) {
        enamel.box(0x344642, x + 0.101 * d, 0.996, z - 0.602, 0.033, 0.013, 0.473);
        enamel.box(0x344642, x + 0.101 * d, 0.817, z - 0.849, 0.033, 0.355, 0.01);
    }
    steel.rod(IRON, [x - 0.057, 0.456, z - 0.11], [x - 0.209, 0.013, z - 0.388], 0.017);
    steel.box(IRON, x - 0.211, 0.014, z - 0.388, 0.111, 0.022, 0.057);
}

function alleyHardware({steel, enamel, wood, lights}, signs, ultra) {
    const p = [-6.133, 2.13];
    const [x, z] = p;
    steel.turned(
        x,
        0.001,
        z,
        [
            [0, 0.155, DARK],
            [0.08, 0.155, IRON],
            [0.135, 0.111, IRON],
            [0.541, 0.083, IRON],
            [0.601, 0.071, DARK],
            [4.07, 0.052, IRON],
        ],
        13
    );
    steel.pipe(
        IRON,
        0.052,
        [
            [x, 3.99, z],
            [x + 0.103, 4.228, z],
            [x + 0.501, 4.347, z],
            [x + 0.831, 4.312, z + 0.009],
        ],
        17
    );
    enamel.soft(INDIGO, x + 0.865, 4.291, z, 0.537, 0.127, 0.239, 0.063);
    lights.soft(0xd3d6bd, x + 0.932, 4.217, z + 0.001, 0.339, 0.018, 0.198, 0.029);
    steel.box(DARK, x, 2.134, z, 0.173, 0.064, 0.173);
    steel.box(0x3a5055, x - 0.321, 2.219, z + 0.04, 0.619, 0.257, 0.064);
    signs.place(district.lane, x - 0.309, 2.22, z + 0.075, 0.575, 0.219);
    for (const [px, pz] of [
        [-6.77, 3.026],
        [-4.142, 3.043],
        [6.22, 3.104],
    ]) {
        steel.turned(
            px,
            -0.142,
            pz,
            [
                [0, 0.131, DARK],
                [0.08, 0.131, IRON],
                [0.095, 0.07, IRON],
                [0.609, 0.046, IRON],
                [0.621, 0.046, STRAW],
                [0.655, 0.045, STRAW],
                [0.671, 0.039, DARK],
                [0.685, 0.009, DARK],
            ],
            12
        );
    }
    // 两只同尺寸木条箱依靠四角立柱叠放。箱侧与卷闸之间留出检修缝。
    const cx = 3.841,
        cz = 2.881;
    for (let level = 0; level < 2; level++) {
        const base = level * 0.297 - 0.004;
        for (const d of [-1, 1]) {
            for (const s of [-1, 1])
                wood.box(0x93522b, cx + d * 0.285, base + 0.1485, cz + s * 0.203, 0.049, 0.297, 0.05);
            for (let j = 0; j < 3; j++) {
                const y = base + 0.051 + j * 0.091;
                wood.box(j === 1 ? 0xa56339 : 0xb87946, cx, y, cz + d * 0.232, 0.641, 0.076, 0.018);
                wood.box(0x915331, cx + d * 0.319, y, cz, 0.017, 0.076, 0.456);
                if (ultra && d === 1)
                    for (const s of [-1, 1])
                        steel.box(IRON, cx + s * 0.285, y, cz + 0.243, 0.013, 0.013, 0.007);
            }
        }
        wood.box(0x452f25, cx, base + 0.027, cz, 0.56, 0.035, 0.396);
    }
    // 上层只铺薄垫，猫的前爪落在箱口内侧。
    wood.soft(0x315964, cx, 0.596, cz, 0.667, 0.045, 0.519, 0.041, 2);
}
// 自动售货机的样罐沿用冷柜的包装。按键、取货口、投币面板各自有实际进深。
function vendingMachine({steel, enamel, wood, lights, glass}, retail, ultra) {
    const x = 5.704,
        z = 2.427,
        red = 0xb3362b,
        trim = 0xf3daa9,
        dark = 0x1d3340;
    // 脚座落在门槛外的整砖上，背侧留出散热和接线空间。
    steel.box(dark, x, 0.087, z - 0.399, 0.942, 0.081, 0.706);
    for (const s of [-1, 1]) {
        for (const dz of [-0.685, -0.129]) steel.box(IRON, x + s * 0.398, 0.023, z + dz, 0.104, 0.054, 0.103);
        enamel.box(0x88201f, x + s * 0.522, 1.063, z - 0.185, 0.017, 1.805, 0.039);
        steel.box(0xd9b68c, x + s * 0.433, 1.345, z + 0.024, 0.018, 1.045, 0.018);
        if (ultra)
            for (let i = 0; i < 8; i++)
                steel.box(0x581f20, x + s * 0.521, 0.353 + i * 0.042, z - 0.488, 0.012, 0.017, 0.259);
    }
    steel.pipe(
        DARK,
        0.018,
        [
            [x - 0.24, 0.306, z - 0.762],
            [x - 0.31, 0.211, 1.563],
            [x - 0.31, 0.844, 1.53],
        ],
        9
    );
    enamel.soft(red, x, 1.064, z - 0.448, 1.042, 1.904, 0.665, 0.049, 2);
    for (const dx of [-0.47, 0.47]) enamel.box(red, x + dx, 1.06, z - 0.058, 0.1, 1.857, 0.15);
    enamel.box(red, x, 0.486, z - 0.063, 0.86, 0.708, 0.15);
    enamel.box(red, x, 1.931, z - 0.064, 0.849, 0.161, 0.139);
    enamel.box(0xd24b38, x, 1.994, z - 0.061, 1.028, 0.044, 0.234);
    lights.box(trim, x, 1.339, z - 0.114, 0.865, 1.035, 0.014);
    glass.box(0xb2e0ef, x, 1.357, z + 0.009, 0.85, 0.99, 0.01);
    for (let row = 0; row < 3; row++) {
        const y = 0.818 + row * 0.331;
        steel.box(dark, x, y + 0.037, z - 0.045, 0.861, 0.074, 0.14);
        enamel.box(trim, x, y + 0.061, z + 0.029, 0.839, 0.017, 0.011);
        for (let i = 0; i < 6; i++) {
            const px = x + (i - 2.5) * 0.137,
                flavor = (i + row * 3) % 8;
            const h = 0.166 + ((i + row) % 2) * 0.04;
            wood.rod(0xdbc8a7, [px, y + 0.075, z - 0.05], [px, y + 0.075 + h, z - 0.05], 0.052, 8);
            retail.place(drinkLabel(flavor), px, y + 0.075 + h * 0.5, z - 0.05, 0.146, h - 0.017, 0, 0.055);
            enamel.box(0x77a9b8, px, y + 0.03, z + 0.029, 0.089, 0.027, 0.016);
            if (ultra) lights.box(trim, px, y + 0.032, z + 0.04, 0.042, 0.008, 0.009);
        }
    }
    enamel.box(trim, x, 1.873, z + 0.008, 0.84, 0.021, 0.02);
    steel.box(dark, x, 0.354, z + 0.019, 0.695, 0.211, 0.042);
    steel.box(0xc6bda2, x, 0.244, z + 0.036, 0.695, 0.025, 0.064);
    for (const sign of [-1, 1]) steel.box(0x848e92, x + sign * 0.331, 0.347, z + 0.051, 0.021, 0.191, 0.027);
    for (let row = 0; row < 3; row++) {
        const y = 0.844 + row * 0.331;
        for (const dx of [-0.39, 0.39]) steel.box(0x5f7274, x + dx, y, z + 0.044, 0.022, 0.024, 0.016);
    }
    enamel.box(0x536771, x, 0.386, z + 0.048, 0.611, 0.109, 0.02);
    steel.box(0xd4c9a0, x + 0.257, 0.647, z + 0.025, 0.178, 0.22, 0.038);
    steel.rod(dark, [x + 0.256, 0.69, z + 0.04], [x + 0.256, 0.69, z + 0.061], 0.055, 12);
    enamel.box(trim, x + 0.256, 0.69, z + 0.064, 0.009, 0.071, 0.01);
    steel.box(dark, x + 0.257, 0.59, z + 0.046, 0.111, 0.039, 0.023);
    enamel.box(0x263b43, x + 0.039, 0.68, z + 0.02, 0.177, 0.093, 0.04);
    lights.box(trim, x + 0.046, 0.682, z + 0.041, 0.121, 0.026, 0.011);
    for (let i = 0; i < 4; i++) steel.box(0x883123, x, 0.151 + i * 0.017, z + 0.019, 0.613, 0.009, 0.018);
}

// 在门外货箱上蜷睡的橘猫。爪、耳与尾巴共用陈设批次。
function sleepingTabby({wood, goods}, ultra) {
    const ginger = 0xe39343,
        cream = 0xffdfad,
        chestnut = 0xa85129;
    const x = 3.832,
        z = 2.867,
        y = 0.619;
    goods.oval(ginger, x + 0.078, y + 0.142, z, 0.296, 0.17, 0.196);
    for (const d of [-1, 1])
        goods.oval(cream, x - 0.151 + d * 0.082, y + 0.039, z + 0.136, 0.092, 0.048, 0.078);
    goods.oval(ginger, x - 0.152, y + 0.184, z + 0.087, 0.16, 0.149, 0.15);
    const ear = (p, color) => wood.vertex({x: p[0], y: p[1], z: p[2]}, color);
    for (const d of [-1, 1]) {
        const mid = x - 0.152 + d * 0.099;
        const a = ear([mid - 0.052, y + 0.26, z + 0.16], ginger),
            b = ear([mid + 0.052, y + 0.26, z + 0.16], ginger);
        const back = ear([mid, y + 0.22, z + 0.041], chestnut),
            tip = ear([mid + d * 0.04, y + 0.395, z + 0.097], ginger);
        wood.indices.push(a, b, tip, b, back, tip, back, a, tip);
        const inset = (dx, dy, dz) => ear([mid + dx, y + dy, z + dz], 0xb96542);
        wood.indices.push(
            inset(-0.031, 0.29, 0.152),
            inset(0.031, 0.29, 0.152),
            inset(0.032 * d, 0.371, 0.116)
        );
        if (ultra)
            for (let k = 0; k < 3; k++) {
                const sx = x - 0.152 + d * 0.059,
                    sy = y + 0.131 + 0.011 * k;
                wood.rod(
                    0xf7d39d,
                    [sx, sy, z + 0.243],
                    [sx + d * 0.096, sy + (k - 1) * 0.022, z + 0.262],
                    0.0024,
                    4
                );
            }
        goods.oval(cream, x - 0.152 + d * 0.035, y + 0.137, z + 0.216, 0.052, 0.043, 0.028);
        wood.pipe(
            0x382119,
            0.011,
            [
                [mid - d * 0.067, y + 0.209, z + 0.242],
                [mid - d * 0.036, y + 0.195, z + 0.232],
                [mid - 0.012 * d, y + 0.214, z + 0.216],
            ],
            4
        );
    }
    for (const d of [-1, 0, 1])
        wood.rod(
            chestnut,
            [x - 0.152 + 0.036 * d, y + 0.309, z + 0.161],
            [x - 0.152 + 0.034 * d, y + 0.265, z + 0.218],
            0.009,
            5
        );
    wood.rod(0x744339, [x - 0.152, y + 0.149, z + 0.238], [x - 0.152, y + 0.149, z + 0.251], 0.017, 5);
    goods.pipe(
        chestnut,
        0.052,
        [
            [x + 0.31, y + 0.122, z],
            [x + 0.313, y + 0.081, z + 0.158],
            [x + 0.14, y + 0.062, z + 0.221],
            [x - 0.042, y + 0.053, z + 0.199],
        ],
        12
    );
    goods.oval(cream, x - 0.048, y + 0.052, z + 0.201, 0.063, 0.049, 0.049);
    // 条纹贴合椭球面，随背部弧度收尖。
    if (ultra)
        for (const q of [-0.36, -0.1, 0.171, 0.421, 0.625]) {
            let previous;
            for (let j = 0; j <= 10; j++) {
                const t = -0.87 + j * 0.197;
                const pair = [-1, 1].map((d) => {
                    const u = q + 0.034 * d * (0.21 + Math.sin((j * Math.PI) / 10)) + 0.042 * Math.sin(t * 4),
                        v = Math.sqrt(1 - u * u);
                    return goods.vertex(
                        {
                            x: x + 0.078 + 0.296 * u,
                            y: y + 0.142 + 0.172 * v * Math.cos(t),
                            z: z + 0.199 * v * Math.sin(t),
                        },
                        chestnut
                    );
                });
                if (previous) goods.quad(previous[0], pair[0], pair[1], previous[1]);
                previous = pair;
            }
        }
}
export function buildStreet(root, b, m, signs, ultra, retail) {
    sidewalk(b, m, ultra);
    deliveryBike(b, ultra);
    alleyHardware(b, signs, ultra);
    sleepingTabby(b, ultra);
    roadsideTree(root, b, ultra);
    vendingMachine(b, retail, ultra);
}
