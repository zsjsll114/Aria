/* 雨夜入口。收伞后把水留在凹槽里；立式木牌有背撑与铰链，给切开的外缘明确尺度。 */
import { printArea } from '../assets/nightmartPrint.js';

const BRASS = 0xba8050, STEEL = 0xa2b7bc, INK = 0x243f46, SHELL = 0xe8d09b;

function umbrellaStand({ steel, enamel }, ultra) {
    const x = -2.825, z = 2.822;
    steel.soft(INK, x, 0.012, z, 0.946, 0.081, 0.343, 0.043);
    steel.soft(0x6e8791, x, 0.054, z, 0.889, 0.018, 0.291, 0.032);
    for (const d of [-1, 1]) {
        for (const k of [-1, 1]) {
            const px = x + d * 0.433, pz = z + k * 0.132;
            steel.rod(STEEL, [px, 0.039, pz], [px, 0.519, pz], 0.013);
        }
        steel.box(STEEL, x, 0.499, z + d * 0.132, 0.888, 0.034, 0.017);
    }
    for (let i = -2; i <= 2; i++) steel.box(STEEL, x + i * 0.2165, 0.498, z, 0.02, 0.037, 0.279);
    for (const [offset, color, grip, size] of [
        [-0.328, 0x26655d, 0xb57f50, 1], [-0.104, 0xd36a32, 0xffb277, 0.935], [0.327, 0x5783a1, 0x233d48, 1.071],
    ]) {
        const cx = x + offset;
        steel.rod(INK, [cx, 0.056, z], [cx, 0.858 * size, z], 0.009);
        enamel.turned(cx, 0, z, [[0.128, 0.019, INK], [0.145, 0.022, color],
            [0.511 * size, 0.065, color], [0.587 * size, 0.062, color],
            [0.594 * size, 0.065, INK], [0.63 * size, 0.064, INK],
            [0.643 * size, 0.058, color], [0.756 * size, 0.084, color],
            [0.747 * size, 0.012, color]], 10);
        for (let i = 0; i < (ultra ? 8 : 4); i++) {
            const a = i * Math.PI / (ultra ? 4 : 2), dx = Math.cos(a), dz = Math.sin(a);
            enamel.rod(color, [cx + dx * 0.026, 0.21, z + dz * 0.026],
                [cx + dx * 0.059, 0.586 * size, z + dz * 0.059], 0.0065, 5);
            enamel.rod(color, [cx + dx * 0.052, 0.633 * size, z + dz * 0.052],
                [cx + dx * 0.082, 0.725 * size, z + dz * 0.082], 0.009, 5);
        }
        const y = 0.84 * size;
        enamel.pipe(grip, 0.017, [[cx, y - 0.014, z], [cx, y + 0.076, z], [cx + 0.052, y + 0.115, z],
            [cx + 0.104, y + 0.07, z], [cx + 0.104, y + 0.023, z]], 14);
        enamel.oval(grip, cx + 0.104, y + 0.023, z, 0.017, 0.016, 0.017);
    }
}

function easel({ wood, steel, goods, enamel }, ink) {
    const x = 2.455, z = 3.09;
    wood.soft(0xa26640, x, 0.623, z, 0.722, 0.923, 0.077, 0.024);
    enamel.box(0x1c4d49, x, 0.614, z + 0.044, 0.636, 0.813, 0.016);
    for (const d of [-1, 1]) {
        const cx = x + d * 0.343;
        wood.box(BRASS, cx, 0.525, z, 0.062, 1.056, 0.077);
        wood.rod(BRASS, [cx, 0.013, z - 0.419], [cx, 1.019, z - 0.042], 0.035, 8);
        steel.rod(INK, [cx, 0.017, z - 0.417], [cx, 0.051, z - 0.401], 0.04, 8);
        steel.box(INK, cx, 0.024, z, 0.071, 0.048, 0.088);
        steel.rod(STEEL, [cx, 0.322, z - 0.302], [cx, 0.322, z], 0.007);
        steel.rod(STEEL, [cx, 1.001, z + 0.035], [cx, 1.001, z + 0.052], 0.016);
    }
    ink.place(printArea.soup, x, 0.886, z + 0.053, 0.574, 0.171);
    // 浮雕汤碗：珐琅碗、笋签与暖雾，不用字体符号作图标。
    const face = z + 0.055;
    goods.oval(0xffd081, x, 0.52, face, 0.22, 0.057, 0.029);
    goods.oval(0xd56138, x, 0.489, face, 0.208, 0.129, 0.027);
    goods.box(SHELL, x, 0.532, face + 0.026, 0.451, 0.017, 0.01);
    goods.box(0xdb703b, x, 0.361, face, 0.153, 0.03, 0.021);
    goods.rod(SHELL, [x + 0.033, 0.54, face + 0.016], [x + 0.188, 0.767, face + 0.016], 0.007);
    for (let i = 0; i < 3; i++) {
        goods.oval(i % 2 ? 0xffb465 : 0xffda91, x + 0.049 + i * 0.043,
            0.565 + i * 0.061, face + 0.025, 0.039, 0.04, 0.012);
    }
    for (const dx of [-0.103, -0.042]) {
        goods.pipe(SHELL, 0.008, [[x + dx, 0.602, face], [x + dx + 0.017, 0.645, face],
            [x + dx - 0.008, 0.69, face], [x + dx, 0.737, face]], 12);
    }
}

function radio({ wood, enamel, steel, lights }, ultra) {
    // 掩藏接线槽，留出曲牌正下方的调谐刻度、栅孔与双扬声器。
    const x = -2.583;
    wood.soft(0x6e4b35, x, 1.619, -1.610, 1.694, 0.455, 0.274, 0.041);
    enamel.box(0x1b403c, x, 1.62, -1.462, 1.608, 0.397, 0.023);
    for (const d of [-1, 1]) {
        const dx = x + d * 0.56;
        steel.rod(BRASS, [dx, 1.612, -1.464], [dx, 1.612, -1.437], 0.151, 24);
        steel.rod(INK, [dx, 1.612, -1.440], [dx, 1.612, -1.426], 0.133, 24);
        for (let n = -5; n <= 5; n++) steel.box(STEEL, dx, 1.612 + n * 0.022, -1.422,
            2 * Math.sqrt(0.0169 - (0.022 * n) ** 2), 0.005, 0.005);
        steel.rod(BRASS, [x + d * 0.201, 1.529, -1.454], [x + d * 0.201, 1.529, -1.393], 0.046);
        wood.box(0x805131, x + d * 0.649, 1.366, -1.609, 0.077, 0.073, 0.31);
    }
    enamel.box(0xa96a37, x, 1.694, -1.443, 0.559, 0.074, 0.018);
    lights.box(SHELL, x + 0.056, 1.694, -1.428, 0.006, 0.065, 0.013);
    if (ultra) for (let i = -12; i <= 12; i++) steel.box(STEEL, x + i * 0.021, 1.709,
        -1.431, 0.003, i % 4 ? 0.021 : 0.042, 0.006);
}

export function furnishEntry(buckets, ink, ultra) {
    umbrellaStand(buckets, ultra);
    easel(buckets, ink);
    radio(buckets, ultra);
}
