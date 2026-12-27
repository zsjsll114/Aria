/* 冷柜逐层陈列。前排按内容做铝罐、玻璃瓶、塑料瓶和屋顶纸盒，后排仅保留轮廓。
 * 接近一百五十件商品只进一次静态批次。 */
import { THREE } from '../threeRef.js';
import { price, printArea, wrapper } from '../assets/nightmartPrint.js';
import { district } from '../assets/nightmartLocalPrint.js';
import { drinkLabel, paperGoods, shelfTag, snackLabel, wrap } from '../assets/nightmartPackaging.js';

const GASKET = 0x193239, LINER = 0xd0e2dc, EDGE = 0x7c9b9f, TEAL = 0x146660;
const MILK = 0xfff0cd, BRIGHT = 0xdde5e1, ALLOY = 0x8fa4a7;
const juices = [0xffad35, 0x8f792b, 0xf59b85, 0x87bfd4, MILK, 0x452820, 0xb8ded9, 0xdc9354];
const caps = [0x417643, 0x144d44, 0xa33634, 0x2861a6, 0xffe9ca, 0xa08b5d, 0xb5dad5, MILK];

// 不用同一段瓶颈给所有 SKU 改色。肩线、足圈、瓶口/封罐压边一起车制。
function bottle(goods, retail, x, y, z, i, facing, ultra) {
    const liquid = juices[i], cap = caps[i], base = wrapper(i);
    const can = i === 5 || i === 6;
    const water = i === 3, peach = i === 2;
    const tall = i === 1 || water;
    const h = can ? (i === 5 ? 0.202 : 0.238) : tall ? 0.317 : peach ? 0.253 : 0.28;
    const r = can ? 0.059 : tall ? 0.055 : 0.062;
    const band = can ? [0.019, h - 0.023] : [0.041, h * 0.638];
    const neck = water ? 0.025 : 0.031;
    // 白桃玻璃瓶是圆肩压口，矿泉水瓶有模压筋；不能只给同一种外形换色。
    const shoulder = peach ? [
        [h * 0.672, r, 0xffc7a9], [h * 0.711, r * 0.95, liquid],
        [h * 0.765, 0.044, 0xe18a7f],
    ] : water ? [[h * 0.65, r * 0.95, 0xc5e2de], [h * 0.676, r, liquid]] :
        [[h * 0.7, r * 0.98, liquid]];
    const rows = can ? [
        [0, r - 0.009, ALLOY], [0.008, r - 0.006, BRIGHT], [0.019, r, base],
        [h - 0.023, r, base], [h - 0.012, r - 0.006, ALLOY], [h - 0.006, r - 0.004, BRIGHT],
        [h, r - 0.004, BRIGHT], [h - 0.004, r - 0.012, ALLOY], [h - 0.004, 0.002, ALLOY],
    ] : [
        [0, r * 0.79, cap], [0.014, r, liquid], [0.039, r, liquid],
        [band[1], r, liquid], ...shoulder,
        [h - 0.055, neck, liquid], [h - 0.037, neck, liquid],
        [h - 0.033, neck + 0.005, cap], [h - 0.027, neck + 0.004, MILK],
        [h - 0.023, neck + 0.005, cap], [h, neck + 0.005, cap], [h + 0.001, 0.001, cap],
    ];
    goods.turned(x, y, z, rows, ultra ? 9 : 7);
    retail.place(drinkLabel(i), x, y + (band[0] + band[1]) / 2, z,
        r * 2.65, band[1] - band[0], facing, r + 0.0018);
}

function carton(goods, retail, x, y, z, i) {
    const h = (i === 4 ? 0.218 : 0.187);
    const side = i === 4 ? 0x597bb2 : 0xb46737;
    goods.box(side, x, y + h / 2, z, 0.122, h, 0.121);
    retail.place(drinkLabel(i), x, y + h * 0.5, z + 0.0615, 0.121, h * 0.92);
    // 山形折口的两片斜顶和两端的回折三角。
    for (const d of [-1, 1]) {
        const e = x + 0.061 * d, near = z + 0.0605 * d, far = z - 0.0605 * d;
        const edge = y + h;
        const a = goods.vertex({ x: e, y: edge, z: near }, MILK);
        const b = goods.vertex({ x: e, y: edge, z: far }, MILK);
        const c = goods.vertex({ x: e - d * 0.018, y: edge + 0.026, z }, side);
        const t = goods.vertex({ x: e, y: edge + 0.049, z }, MILK);
        goods.indices.push(a, b, c, b, t, c, t, a, c);
        goods.quad(goods.vertex({ x: 2 * x - e, y: edge, z: near }, side), a, t,
            goods.vertex({ x: 2 * x - e, y: edge + 0.049, z }, MILK));
    }
    goods.box(side, x, y + h + 0.054, z, 0.122, 0.012, 0.009);
}

function backStock(goods, retail, x, y, z, i, exposed) {
    const color = wrapper(i);
    if (i === 4 || i === 7) {
        goods.box(color, x, y + 0.107, z, 0.119, 0.214, 0.119);
        goods.box(MILK, x, y + 0.232, z, 0.118, 0.036, 0.061);
        retail.place(drinkLabel(i), x, y + 0.101, z + 0.061, 0.111, 0.174);
    } else {
        if (exposed) {
            bottle(goods, retail, x, y, z, i, 0.18, false);
            return;
        }
        const can = i === 5 || i === 6;
        const h = can ? 0.197 : 0.261;
        const neck = can ? 0.051 : 0.03;
        goods.turned(x, y, z, [[0, 0.058, color], [h - 0.062, 0.058, color],
            [h - 0.017, neck, juices[i]], [h, neck, caps[i]], [h, 0.001, caps[i]]], 5);
        // 斜着看时能透过前排看到后排两片瓶面。标签顶点与五棱瓶身的棱线重合。
        wrap(retail, drinkLabel(i), 2, f => {
            const a = (2 * f - 1) * 2 * Math.PI / 5;
            const px = x + 0.059 * Math.sin(a), pz = z + 0.059 * Math.cos(a);
            return [[px, y + 0.018, pz], [px, y + h - 0.064, pz]];
        });
    }
}

function coolers({ enamel, steel, goods, lights, glass }, ink, ultra, retail) {
    for (let door = 0; door < 3; door++) {
        const x = -1.145 + door * 1.033;
        enamel.soft(EDGE, x, 1.249, -2.075, 1.027, 2.498, 0.696, 0.046);
        enamel.box(GASKET, x, 1.236, -1.719, 1.01, 2.019, 0.031);
        enamel.box(0xa4c8c9, x, 1.223, -1.692, 0.944, 1.943, 0.033);
        // 视线深处的冷藏柜压缩了内胆纵深，玻璃门与把手在所有瓶身之前。
        for (const d of [-1, 1]) {
            steel.box(EDGE, x + d * 0.478, 1.226, -1.493, 0.054, 1.986, 0.424);
            lights.box(LINER, x + d * 0.442, 1.237, -1.366, 0.017, 1.933, 0.028);
            enamel.box(GASKET, x + d * 0.467, 1.237, -1.286, 0.049, 1.977, 0.066);
            enamel.box(GASKET, x, 1.232 + d * 0.974, -1.289, 0.964, 0.054, 0.066);
        }
        enamel.box(TEAL, x, 2.356, -1.5, 1.01, 0.252, 0.456);
        ink.place(door === 1 ? printArea.clock : printArea.cold, x, 2.361, -1.266, door === 1 ? 0.42 : 0.627, 0.182);
        enamel.box(EDGE, x, 0.129, -1.51, 1.001, 0.25, 0.461);
        for (let l = 0; l < 6; l++) {
            steel.box(GASKET, x, 0.053 + 0.027 * l, -1.275, 0.876, 0.013, 0.012);
        }
        glass.box(0x8bdfef, x, 1.224, -1.271, 0.907, 1.922, 0.012);
        const handle = x + (door === 0 ? 0.384 : -0.384);
        steel.pipe(0xe8e2cf, 0.021, [[handle, 0.897, -1.267], [handle, 0.929, -1.179],
            [handle, 1.667, -1.179], [handle, 1.709, -1.267]], 11);
        for (let row = 0; row < 5; row++) {
            const y = 0.323 + row * 0.37;
            steel.box(LINER, x, y - 0.021, -1.503, 0.905, 0.039, 0.334);
            enamel.box(EDGE, x, y - 0.013, -1.329, 0.9, 0.044, 0.019);
            // 分体价签槽压住隔板前沿，铝压条夹住价签，留出真实厚度。
            steel.box(0xc3c9bf, x, y + 0.009, -1.316, 0.9, 0.007, 0.018);
            enamel.box(0x39565c, x, y - 0.036, -1.316, 0.9, 0.007, 0.017);
            for (let col = 0; col < 5; col++) {
                const cx = x + (col - 2) * 0.158;
                const i = (door * 3 + row + (col >= 3 ? 1 : 0)) % 8;
                const facing = 0.32 + 0.09 * Math.sin(21 * row + 5 * col + door);
                if (col === 0 || col === 3) {
                    retail.place(shelfTag(i), cx + (col ? 0.061 : 0.082), y - 0.013, -1.307, 0.144, 0.039);
                }
                // 售空槽位能看到分隔线与后排，不能漏出代理方块。
                const recessed = (col === 1 && door === 1 && row === 4) || (door === 2 && row === 2 && col >= 3);
                // The back liner and door gasket mask the rear of a full facing.
                // Preserve stock at gaps, the top row and oblique sight lines only.
                if (ultra && (recessed || row === 4 || col === 1 || col === 3)) backStock(goods, retail, cx, y, -1.593, i, recessed);
                if (recessed) continue;
                const cz = -1.429 - ((door + row + col) % 4 === 2 ? 0.023 : 0);
                if (i === 4 || i === 7) carton(goods, retail, cx, y, cz, i);
                else bottle(goods, retail, cx, y, cz, i, facing, ultra);
            }
        }
    }
}

// 膨起的零食袋封边压扁，侧面折线和顶缝不是简单立方体。
function pouch(goods, retail, x, y, z, i, ultra) {
    const tint = wrapper(i);
    const p = new THREE.Vector3();
    let previous;
    for (const [height, width, depth] of [[0, 0.066, 0.034], [0.031, 0.069, 0.055],
        [0.154, 0.07, 0.053], [0.199, 0.075, 0.009], [0.211, 0.076, 0.009]]) {
        const corners = [[-1, 0.5], [-0.84, 1], [0.84, 1], [1, 0.5], [1, -0.5], [0.84, -1], [-0.84, -1], [-1, -0.5]];
        const row = corners.map(([dx, dz]) => goods.vertex(p.set(x + width * dx, y + height, z + depth * dz),
            tint, height > 0.21 ? 1.34 : 0.92));
        if (previous) {
            for (let j = 0; j < row.length; j++) {
                const k = (j + 1) % row.length;
                goods.quad(previous[j], previous[k], row[k], row[j]);
            }
        }
        previous = row;
    }
    goods.box(tint, x, y + 0.212, z, 0.151, 0.006, 0.021);
    if (ultra) goods.box(0xffd890, x, y + 0.205, z + 0.01, 0.138, 0.0026, 0.0025);
    retail.place(snackLabel(i), x, y + 0.091, z + 0.0556, 0.11, 0.119);
}

function island({ wood, steel, enamel, goods }, ink, ultra, retail) {
    const x = 0.579, z = 1.434;
    wood.soft(0x463b33, x, 0.072, z, 1.931, 0.144, 0.637, 0.052);
    wood.box(0xb18c63, x, 0.584, z, 1.875, 1.013, 0.054);
    for (const d of [-1, 1]) {
        const end = x + d * 0.938;
        wood.soft(0xd9b27e, end, 0.541, z, 0.069, 1.024, 0.675, 0.026);
        enamel.box(TEAL, end + d * 0.038, 0.633, z, 0.015, 0.322, 0.604);
        ink.place(printArea.door, end + d * 0.048, 0.633, z, 0.56, 0.297, d * Math.PI / 2);
        for (const sign of [-1, 1]) {
            steel.box(0xb78d60, end + sign * 0.023, 0.533, z + d * 0.328, 0.021, 0.961, 0.021);
        }
    }
    for (let row = 0; row < 4; row++) {
        const y = 0.157 + 0.301 * row;
        steel.box(0xead9b5, x, y - 0.027, z, 1.932, 0.052, 0.694);
        for (const d of [-1, 1]) {
            enamel.box(TEAL, x, y - 0.018, z + d * 0.352, 1.931, 0.053, 0.02);
            for (let col = 0; col < 10; col++) {
                const cx = x + (col - 4.5) * 0.179;
                const i = (7 + row * 3 + Math.floor(col / 3)) % 8;
                if (col % 3 === 1) {
                    ink.place(price(i), cx, y - 0.016, z + d * 0.364, 0.107, 0.051, d === 1 ? 0 : Math.PI);
                }
                // 保留几段售空的槽位，特别是顶层右端。
                if ((row === 3 && (col > 5 || col === 1)) || (row === 2 && col < 2) || (row === 1 && col === 7)) continue;
                if (d === 1 && (row === 3 || row === 1)) {
                    pouch(goods, retail, cx, y, z + 0.246, i, ultra);
                } else {
                    const h = 0.192 + (i % 3) * 0.011;
                    goods.box(wrapper(i), cx, y + h / 2, z + d * 0.227, 0.148, h, 0.146);
                    goods.box(LINER, cx, y + h - 0.012, z + d * 0.227, 0.148, 0.019, 0.149);
                    retail.place(snackLabel(i), cx, y + 0.084, z + d * 0.302, 0.136, 0.154, d === 1 ? 0 : Math.PI);
                }
                if (ultra && (row < 3 || col === 4)) goods.box(wrapper(i), cx, y + 0.081, z + d * 0.096, 0.128, 0.162, 0.114);
            }
        }
    }
}

function riceParcel(goods, labelInk, x, y, z, rotation) {
    const points = [[-0.091, 0], [0.097, 0], [0.061, 0.075], [0.011, 0.158], [-0.012, 0.155], [-0.066, 0.073]];
    const vector = new THREE.Vector3(), rows = [];
    const rotate = (a, b, c) => vector.set(x + Math.cos(rotation) * a + Math.sin(rotation) * c, y + b,
        z - Math.sin(rotation) * a + Math.cos(rotation) * c);
    for (const d of [-1, 1]) {
        const ring = points.map(([px, py]) => goods.vertex(rotate(px, py, 0.048 * d), d === 1 ? 0xeed5a6 : 0xc5ba9e));
        for (let j = 1; j < ring.length - 1; j++) {
            if (d > 0) goods.indices.push(ring[0], ring[j], ring[j + 1]);
            else goods.indices.push(ring[0], ring[j + 1], ring[j]);
        }
        rows.push(ring);
    }
    for (let j = 0; j < points.length; j++) {
        const next = (j + 1) % points.length;
        goods.quad(rows[0][j], rows[0][next], rows[1][next], rows[1][j]);
    }
    labelInk.place(district.wings, x + 0.049 * Math.sin(rotation), y + 0.066,
        z + 0.049 * Math.cos(rotation), 0.117, 0.081, rotation);
}

function windowDeli({ wood, steel, enamel, goods }, ink, signs, ultra, retail) {
    const x = 2.194, z = 1.843;
    steel.soft(GASKET, x, 0.058, z, 1.317, 0.116, 0.514, 0.025);
    wood.soft(0x936b4a, x, 0.478, z - 0.202, 1.29, 0.914, 0.093, 0.025);
    for (const endpoint of [-1, 1]) {
        steel.box(EDGE, x + 0.635 * endpoint, 0.473, z, 0.043, 0.905, 0.49);
        steel.box(TEAL, x + 0.622 * endpoint, 0.449, z + 0.214, 0.061, 0.864, 0.057);
    }
    for (let row = 0; row < 3; row++) {
        const y = 0.149 + row * 0.298;
        wood.box(0xc29a68, x, y, z, 1.282, 0.032, 0.489);
        enamel.box(0x38625b, x, y + 0.026, z + 0.241, 1.284, 0.046, 0.029);
        for (let k = 0; k < 5; k++) {
            const px = x + (k - 2) * 0.225;
            if (row === 2 || (row === 1 && k < 3)) {
                if (k === 1 && row === 2) continue;
                riceParcel(goods, signs, px, y + 0.017, z + 0.148, k % 2 ? -0.063 : 0.055);
                if (ultra && row === 2) riceParcel(goods, signs, px, y + 0.017, z + 0.006, 0.07);
            } else {
                const a = k % 2 ? 0xb25936 : 0x56715b;
                goods.turned(px, y + 0.016, z + 0.143, [[0, 0.069, a], [0.13, 0.076, a],
                    [0.137, 0.082, 0xe7d3a4], [0.158, 0.088, 0xffdfa2], [0.162, 0.002, 0xffdfab]], 13);
                // 杯盖的铜版圆贴，用圆盘内接的方形底色。
                wrap(retail, paperGoods.sealed, 1, f => [
                    [px + (f - 0.5) * 0.108, y + 0.179, z + 0.197],
                    [px + (f - 0.5) * 0.108, y + 0.179, z + 0.089],
                ]);
                signs.place(district.noodles, px, y + 0.079, z + 0.143, 0.111, 0.071, 0, 0.079);
            }
            if (k % 2 === 0) ink.place(price((k + row * 3) % 8), px, y + 0.029, z + 0.257, 0.094, 0.037);
        }
    }
}

export function stockMart(buckets, ink, signs, ultra, retail) {
    coolers(buckets, ink, ultra, retail);
    island(buckets, ink, ultra, retail);
    windowDeli(buckets, ink, signs, ultra, retail);
}
