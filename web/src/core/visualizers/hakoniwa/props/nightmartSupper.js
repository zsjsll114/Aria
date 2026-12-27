/* 桂叶路的靠窗夜宵。尺寸为米，杯沿与茶瓶、票据共用真实桌面标高。
 * 局部细节随场景静态合批，没有计时器、透明贴片排序或额外的层叠光源。 */
import { drinkLabel, paperGoods, wrap } from '../assets/nightmartPackaging.js';

const TABLE = 0.9495, FOREST = 0x1d5249, IVORY = 0xfbe5b6, EDGE = 0xa8773e;
const RED = 0xac3223, AMBER = 0x985b25;

function foldingTissue({ goods, enamel, wood }, print) {
    const x = -3.293, z = 0.573;
    // 抽纸从金属衬口折起，前后不是平行平板；压克力底脚、木盒和搪瓷压盖分开。
    wood.soft(0x553927, x, TABLE + 0.005, z, 0.168, 0.01, 0.281, 0.017);
    wood.soft(0xad6944, x, TABLE + 0.06, z, 0.185, 0.105, 0.293, 0.025);
    enamel.soft(0x543626, x, TABLE + 0.11, z, 0.185, 0.006, 0.294, 0.024);
    enamel.soft(0xe7c083, x, TABLE + 0.12, z, 0.187, 0.017, 0.295, 0.025);
    enamel.soft(0x724d34, x, TABLE + 0.129, z, 0.054, 0.004, 0.211, 0.021);
    enamel.soft(0x382b27, x, TABLE + 0.131, z, 0.042, 0.003, 0.196, 0.018);
    print.place(paperGoods.tissue, x + 0.0935, TABLE + 0.061, z, 0.192, 0.074, Math.PI / 2);
    for (const side of [-1, 1]) {
        const edge = x + 0.095;
        enamel.box(0xdbac70, edge, TABLE + 0.067, z + side * 0.114, 0.005, 0.073, 0.004);
    }
    // 朝向相反的两张纸，折角用连续曲面的脊线接回纸巾盒。
    for (const side of [-1, 1]) for (const face of [-1, 1]) {
        // 两面分开建顶点，不能把反向三角形复用在同一顶点上（法线会抵消）。
        let previous;
        for (let j = 0; j <= 16; j++) {
            const u = j / 16, t = 2 * u - 1;
            const crease = Math.cos(6 * Math.PI * u + side);
            const height = 0.069 + 0.043 * Math.exp(-((t - 0.26 * side) ** 2) * 5) +
                0.015 * Math.sin(4 * Math.PI * u) - 0.024 * t * t;
            const row = [0, 0.4, 0.75, 1].map(f => goods.vertex({
                x: x + side * (0.004 + 0.028 * f ** 2 + crease * f * 0.012),
                y: TABLE + 0.13 + height * f,
                z: z + 0.086 * t + f * f * side * 0.009,
            }, side === 1 ? 0xfff9ed : 0xf6e2bc, 1 + 0.35 * f + 0.1 * crease));
            if (previous) {
                for (let k = 1; k < row.length; k++) {
                    if (face > 0) goods.quad(previous[k - 1], previous[k], row[k], row[k - 1]);
                    else goods.quad(previous[k - 1], row[k - 1], row[k], previous[k]);
                }
            }
            previous = row;
        }
    }
}

function teaBottle({ enamel, goods }, print, ultra) {
    const x = -3.269, z = 0.045;
    // 琥珀色茶液、模压杯底、两道握槽、浅绿色瓶颈、瓶口防拆环与窄盖。
    const light = 0xd3b052, honey = 0xa87324, seal = 0x1e5846;
    const sides = ultra ? 26 : 18;
    goods.turned(x, TABLE, z, [
        [0, 0.051, 0x4b3722], [0.003, 0.060, 0x644120], [0.01, 0.064, honey],
        [0.017, 0.064, 0x8a561a], [0.024, 0.061, light], [0.032, 0.064, AMBER],
        [0.04, 0.064, light], [0.043, 0.061, honey], [0.048, 0.062, honey],
        [0.173, 0.062, honey], [0.178, 0.064, light], [0.182, 0.061, honey],
        [0.188, 0.064, light], [0.197, 0.064, honey], [0.201, 0.061, honey],
        [0.206, 0.064, light], [0.218, 0.063, honey], [0.229, 0.058, 0xe9b234],
        [0.246, 0.036, honey], [0.253, 0.031, light], [0.261, 0.031, 0xbcc9a2],
        [0.266, 0.03, 0x756443], [0.267, 0.001, light],
    ], sides);
    enamel.turned(x, TABLE, z, [[0.258, 0.032, seal], [0.261, 0.035, seal], [0.266, 0.035, seal],
        [0.268, 0.031, IVORY], [0.27, 0.035, seal], [0.292, 0.035, seal],
        [0.296, 0.031, 0x54855e], [0.296, 0.001, seal]], sides);
    for (let i = 0; i < (ultra ? 15 : 8); i++) {
        const a = 0.12 + 2.55 * i / (ultra ? 14 : 7);
        enamel.box(0x53785c, x + 0.035 * Math.sin(a), TABLE + 0.281,
            z + 0.035 * Math.cos(a), 0.002, 0.018, 0.002);
    }
    print.place(drinkLabel(1), x, TABLE + 0.109, z, 0.177, 0.132, 1.387, 0.064);
}

function receipt(goods, print) {
    // 顶端轻轻卷起来，背面也要有纸，镜头从过道看过去不会穿透。
    const x = -3.068, z = 0.134;
    const bend = (u, side) => {
        const dx = 0.118 - 0.236 * u;
        return [x + dx - side * 0.016, TABLE + 0.0009 + 0.015 * (1 - u) ** 7 + 0.01 * u ** 9,
            z + side * 0.052 + dx * 0.49];
    };
    // 收据的长边对应纸面纵向；逐排生成 UV，避免价钱被镜像。
    const [px, py, w, h] = paperGoods.receipt;
    let previous;
    for (let j = 0; j <= 8; j++) {
        const u = j / 8;
        const row = [1, -1].map(d => {
            const p = bend(u, d);
            const k = print.vertices.length / 3;
            print.vertices.push(...p);
            print.uv.push((px + (d === 1 ? 2 : w - 2)) / 1024, 1 - (py + h - 2 - u * (h - 4)) / 1024);
            const under = goods.vertex({ x: p[0], y: p[1] - 0.0005, z: p[2] }, IVORY);
            return { k, under };
        });
        if (previous) {
            const [a, b] = previous, [c, d] = row;
            print.indices.push(a.k, b.k, c.k, c.k, b.k, d.k);
            goods.quad(a.under, c.under, d.under, b.under);
        }
        previous = row;
    }
}

function foil(steel, goods, x, y, z) {
    // 保留粘在杯口后的半圆与掀起的另一半，而非从直径端点展开的三角扇。
    for (const face of [-1, 1]) {
        let prev;
        for (let j = 0; j <= 26; j++) {
            const t = 0.997 * (j / 13 - 1);
            const reach = Math.sqrt(1 - t * t);
            const fold = Math.cos(j * 1.7);
            const row = [0, 0.23, 0.64, 0.91, 0.965, 1].map(f => {
                const curl = f * f * reach;
                return steel.vertex({
                    x: x - 0.005 - 0.055 * Math.sin(f * 2.33) * reach + 0.004 * fold * curl,
                    y: y + reach * f * 0.104 + 0.0015 * fold * f,
                    z: z + t * 0.112,
                }, f >= 0.965 ? EDGE : face > 0 ? 0xe4d9bf : RED, 0.92 + 0.11 * fold);
            });
            if (prev) for (let n = 1; n < row.length; n++) {
                if (face > 0) steel.quad(prev[n - 1], prev[n], row[n], row[n - 1]);
                else steel.quad(prev[n - 1], row[n - 1], row[n], prev[n]);
            }
            prev = row;
        }
    }
    const origin = goods.vertex({ x: x - 0.005, y: y - 0.0005, z }, 0xc97e38);
    let last;
    for (let i = 0; i <= 16; i++) {
        const a = i * Math.PI / 16;
        const edge = goods.vertex({ x: x - 0.005 - 0.106 * Math.sin(a), y: y - 0.0005, z: z + 0.112 * Math.cos(a) }, RED);
        if (i) goods.indices.push(origin, edge, last);
        last = edge;
    }
    // 拨片做成弯起的小卷边。
    goods.soft(0xc88a4c, x - 0.039, y + 0.107, z + 0.007, 0.018, 0.013, 0.039, 0.005);
}

function cupMeal({ goods, steel, wood }, print, ultra) {
    const x = -3.121, z = -0.344, base = TABLE + 0.026;
    const red = 0xc54329, cream = 0xffeac2;
    goods.turned(x, base, z, [
        [0, 0.085, 0x603922], [0.004, 0.091, 0x7c4d2d], [0.012, 0.093, cream],
        [0.017, 0.095, cream], [0.025, 0.096, red], [0.14, 0.113, RED],
        [0.145, 0.115, 0xeaa358], [0.151, 0.116, cream], [0.154, 0.121, 0xffd183],
        [0.161, 0.121, cream], [0.165, 0.116, cream], [0.162, 0.109, 0xf5c581],
        [0.15, 0.107, 0xd06b20], [0.15, 0.001, 0xa34b16],
    ], ultra ? 36 : 24);
    wrap(print, paperGoods.cup, 18, f => {
        const a = 1.28 + (f - 0.5) * 3.32;
        const point = (y, r) => [x + r * Math.sin(a), base + y, z + r * Math.cos(a)];
        return [point(0.021, 0.097), point(0.143, 0.115)];
    });
    const top = base + 0.166;
    foil(steel, goods, x, top, z);
    // 绕着蛋黄和葱段浮起的面条。只有一半汤面可见，背面留给揭开的铝箔。
    for (let i = 0; i < (ultra ? 6 : 4); i++) {
        const u = x + 0.009 + i * 0.012;
        const reach = 0.083 - 0.003 * i;
        const points = [];
        for (let k = 0; k < 8; k++) {
            points.push([u + Math.sin(i + k * 2.5) * 0.009, top - 0.003 + 0.013 * Math.sin(i + 1.84 * k),
                z + (2 * k / 7 - 1) * reach]);
        }
        goods.pipe(i % 2 ? 0xffce65 : 0xf9b33f, 0.004, points, 13);
    }
    goods.turned(x + 0.039, top - 0.009, z - 0.045, [
        [0, 0.027, cream], [0.012, 0.029, 0xffe8a4], [0.017, 0.022, cream],
        [0.017, 0.014, 0xffaa1e], [0.022, 0.009, 0xff931d], [0.023, 0.001, 0xfb8125],
    ], 13);
    for (let k = 0; k < (ultra ? 13 : 6); k++) {
        goods.box([0x408643, 0xf69739, 0x91bd42][k % 3],
            x + 0.043 + Math.sin(k * 2.1) * 0.033, top + (k % 3) * 0.003,
            z + Math.cos(k * 1.5) * 0.058, 0.009, 0.008, 0.011);
    }
    // 竹箸收尖到汤里，尾端包两道红漆，按真实的杯口高度交搭。
    for (const d of [-1, 1]) {
        const point = t => [x + 0.025 + t * 0.069, top - 0.051 + t * (0.155 + 0.007 * d),
            z + d * 0.005 + (0.235 + d * 0.014) * t];
        wood.rod(0xe8b069, point(0), point(0.45), 0.0042, 7);
        wood.rod(0xd7a264, point(0.445), point(1), 0.0056, 8);
        for (const t of [0.8, 0.85]) wood.rod(RED, point(t), point(t + 0.018), 0.0059, 8);
    }
}

function trayLip(wood, x, z) {
    // 外沿、顶面和内沿连成一圈，四角沿底盘同一圆心倒圆，接缝不透光。
    let last;
    for (const [height, radius, tint] of [[0.021, 0.032, 0x74301c], [0.034, 0.034, 0x9a311b],
        [0.038, 0.032, 0xc96734], [0.038, 0.024, 0xe2a069], [0.025, 0.018, 0x80311e]]) {
        const row = [];
        for (let k = 0; k < 4; k++) {
            for (let j = 0; j <= 4; j++) {
                const a = (k + j / 4) * Math.PI / 2;
                row.push(wood.vertex({
                    x: x + (k < 2 ? 0.182 : -0.182) + radius * Math.sin(a),
                    y: TABLE + height,
                    z: z + (k === 0 || k === 3 ? 0.244 : -0.244) + radius * Math.cos(a),
                }, tint));
            }
        }
        if (last) for (let j = 0; j < row.length; j++) {
            const next = (j + 1) % row.length;
            wood.quad(last[j], last[next], row[next], row[j]);
        }
        last = row;
    }
}

export function midnightSupper(buckets, print, ultra) {
    const { wood, goods, enamel } = buckets;
    const x = -3.121, z = -0.344;
    wood.soft(0x633426, x, TABLE + 0.009, z, 0.424, 0.018, 0.548, 0.031);
    wood.soft(0xac4b29, x, TABLE + 0.019, z, 0.432, 0.013, 0.556, 0.034);
    wood.soft(0xdaa572, x, TABLE + 0.023, z, 0.401, 0.005, 0.527, 0.028);
    // 浅木内衬和托盘压边，小票与筷套刻意分离。
    wrap(print, paperGoods.mat, 1, f => [
        [x + 0.178, TABLE + 0.026, z + (0.5 - f) * 0.481],
        [x - 0.178, TABLE + 0.026, z + (0.5 - f) * 0.481],
    ]);
    trayLip(wood, x, z);
    goods.box(IVORY, x + 0.145, TABLE + 0.027, z + 0.007, 0.039, 0.002, 0.297);
    wrap(print, paperGoods.sleeve, 7, f => [
        [x + 0.165, TABLE + 0.0287 + 0.01 * (1 - f) ** 9, z + 0.149 - f * 0.29],
        [x + 0.126, TABLE + 0.0287 + 0.002 * (1 - f) ** 9, z + 0.154 - f * 0.295],
    ]);
    cupMeal(buckets, print, ultra);
    teaBottle(buckets, print, ultra);
    receipt(goods, print);
    foldingTissue(buckets, print);
    // 木箸筒：卷边、底圈与深色内衬。用几何间隔而不是直接插在盒盖上。
    enamel.soft(FOREST, -3.286, TABLE + 0.07, -1.524, 0.174, 0.14, 0.143, 0.023);
    enamel.soft(EDGE, -3.286, TABLE + 0.137, -1.524, 0.179, 0.011, 0.148, 0.023);
    enamel.soft(0x352e24, -3.286, TABLE + 0.142, -1.524, 0.155, 0.006, 0.127, 0.02);
    print.place(paperGoods.chopsticks, -3.197, TABLE + 0.071, -1.524, 0.075, 0.105, Math.PI / 2);
    for (let i = 0; i < (ultra ? 12 : 7); i++) {
        const u = i % 6, z0 = -1.57 + u * 0.018;
        const key = -3.308 + 0.025 * (i % 4);
        wood.rod(i % 2 ? 0xd7a865 : 0xe2c68b, [key, TABLE + 0.137, z0],
            [key - 0.027 + 0.013 * (i % 3), 1.224 + 0.022 * (i % 3), z0 + 0.008 * (u - 2)], 0.0055, 6);
    }
}
