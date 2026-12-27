/* 箱庭·雪山缆车站 — 双端往复式小索道。米制坐标，+Z 朝观众。
 * 只有两只轮盘、抱索器和吊厢运动；钢缆、井架和端轴在建场时合批。 */
import { THREE } from '../threeRef.js';
import { DaylightCraft } from './daylightCraft.js';

const TAU = 2 * Math.PI;
const HALF = 5.55, Z = 1.90, Y = 4.84, ANGLE = 0.216;
const C = Math.cos(ANGLE), S = Math.sin(ANGLE);
const R = 0.54, TRAVEL = 4.24;
const steel = 0x426076, deep = 0x23394a, zinc = 0xb2c7cd, enamel = 0xe86b2d;
const cream = 0xffedcb, brass = 0xffbe5a, rubber = 0x1e2934;

// 相对两轮轴心连线建模。直线段的垂度用抛物线近似；两端导数 ±m，
// 所以切点不是轮子的正下/上方。两根线刚好落在同一槽底的上下两侧。
function span(side, m) {
    const offset = side * R / Math.hypot(1, m);
    const end = HALF - m * offset;
    const k = m / end;
    return {
        end, slope: k, tangent: Math.atan(m),
        at: u => offset + k * (u * u - end * end) / 2,
    };
}
const lower = span(-1, 0.031), upper = span(1, 0.042);

export function cableTerminal(side) {
    // 站台低于门槛 15 mm。站台前沿与门槛保持净距。
    return {
        x: side * C * HALF, y: Y + side * S * HALF, z: Z,
        deck: Y + side * S * TRAVEL + C * lower.at(TRAVEL) - 2.265,
        dockX: side * C * TRAVEL - S * lower.at(TRAVEL),
    };
}

// 算的是自弧中点出发的有向弧长而非水平投影；因而两端减速、反向、倒拖时
// 滑轮角度与抱索器沿绳位移一一对应，不积累 dt，也不会在暂停后突然补转。
export function placeCablecar(t, car, grip, wheels, shot) {
    const u = TRAVEL * Math.sin(t * TAU / 36);
    const v = lower.at(u), d = lower.slope * u;
    const length = (u * Math.hypot(1, d) + Math.asinh(d) / lower.slope) / 2;
    const x = C * u - S * v, y = Y + S * u + C * v;
    car.position.set(x, y, Z);
    grip.rotation.z = ANGLE + Math.atan(d);
    for (const wheel of wheels) wheel.rotation.z = length / R;

    // 机位 2 与车厢一起运动，永远从山谷侧拍；不让镜头追到车厢背后的站台里。
    shot.pos[0] = x + 6.15;
    shot.pos[1] = y - 0.28;
    shot.target[0] = x - 2.07;
    shot.target[1] = y - 1.42;
}

// 连续钢索使用沿切向放样的圆截面，环端闭合，不在轮缘出现折线或接头。
function cable(root, ultra) {
    const path = [];
    const straight = ultra ? 60 : 32, bend = ultra ? 40 : 24;
    for (const side of [1, -1]) {
        const run = side > 0 ? lower : upper;
        for (let i = 0; i < straight; i++) {
            const u = side * run.end * (2 * i / straight - 1);
            path.push([u, run.at(u), Math.atan(run.slope * u) + (side > 0 ? 0 : Math.PI)]);
        }
        const lo = side > 0 ? lower.tangent : Math.PI - upper.tangent;
        const hi = side > 0 ? Math.PI + upper.tangent : TAU - lower.tangent;
        for (let i = 0; i < bend; i++) {
            const a = lo + (hi - lo) * i / bend;
            path.push([side * HALF + R * Math.sin(a), -R * Math.cos(a), a]);
        }
    }
    const b = new DaylightCraft(), sides = ultra ? 10 : 7;
    for (let i = 0; i < path.length; i++) {
        const [u, v, a] = path[i];
        for (let j = 0; j < sides; j++) {
            const w = j * TAU / sides;
            const r = 0.024 * Math.cos(w);
            const h = u - r * Math.sin(a), k = v + r * Math.cos(a);
            b.vertex(new THREE.Vector3(C * h - S * k, Y + S * h + C * k, Z + 0.024 * Math.sin(w)),
                j === 2 ? 0x596a74 : 0x24333e);
            const p = i * sides, q = ((i + 1) % path.length) * sides, next = (j + 1) % sides;
            b.quad(p + j, p + next, q + next, q + j);
        }
    }
    b.finish(root, 'cablecar_rope', { roughness: 0.46, metalness: 0.38 });
}

// 滑轮独立转动，前端盖在固定轴上。车削轮槽中留出 48mm 钢索的位置。
function sheave(ultra) {
    const b = new DaylightCraft();
    b.local([0, 0, 0], [Math.PI / 2, 0, 0], () => {
        b.turned(0, 0, 0, [
            [-0.086, 0.408, deep], [-0.085, 0.445, enamel], [-0.084, 0.55, enamel],
            [-0.075, 0.574, brass], [-0.041, 0.574, steel], [-0.025, 0.537, deep],
            [-0.015, 0.516, rubber], [0.015, 0.516, rubber], [0.025, 0.537, deep],
            [0.041, 0.574, steel], [0.075, 0.574, zinc], [0.085, 0.558, brass],
            [0.085, 0.442, enamel], [0.073, 0.408, enamel], [-0.086, 0.408, deep],
        ], ultra ? 64 : 40);
    });
    b.rod(steel, [0, 0, -0.087], [0, 0, 0.087], 0.164, 24);
    b.rod(brass, [0, 0, 0.087], [0, 0, 0.101], 0.139, 24);
    for (let i = 0; i < 8; i++) {
        b.local([0, 0, 0], [0, 0, i * TAU / 8], () => {
            b.box(enamel, 0, 0.286, 0, 0.072, 0.28, 0.116);
            b.box(brass, 0, 0.286, 0.060, 0.030, 0.275, 0.012);
            b.rod(deep, [0, 0.121, 0.10], [0, 0.121, 0.118], 0.014, 6);
            b.rod(i === 0 ? cream : deep, [0, 0.476, 0.084], [0, 0.476, 0.095], 0.019, 6);
            if (ultra) {
                b.rod(zinc, [0, 0.476, 0.095], [0, 0.476, 0.104], 0.012, 6);
                b.box(i === 0 ? cream : 0xab462b, 0, 0.524, 0.087, 0.087, 0.024, 0.006);
                for (const side of [-1, 1]) {
                    b.rod(enamel, [0, 0.322, 0], [side * 0.085, 0.416, 0], 0.026, 5, true);
                }
            }
        });
    }
    const mesh = b.mesh('cablecar_sheave', { metalness: 0.22, roughness: 0.45, side: THREE.DoubleSide });
    mesh.castShadow = true;
    return mesh;
}

// 角钢格构柱，顶部轴承座挑到站台外。井架在厢体扫掠区之外，粗短的轴头
// 与轮盘共轴；近看可见轴承压环、油杯、后部齿轮箱和检修梯。
function tower(b, terminal, side, ultra) {
    const { x, y, z, deck } = terminal;
    const h = y - deck;
    b.local([x, deck, 0.655], [0, 0, 0], () => {
        const spread = t => 0.36 - 0.15 * t;
        const ring = (a, d, t) => [spread(t) * a, 0.13 + (h - 0.38) * t, spread(t) * d];
        b.box(0x8da3ac, 0, 0.058, 0, 0.89, 0.116, 0.89);
        b.box(deep, 0, 0.13, 0, 0.84, 0.042, 0.84);
        for (const a of [-1, 1]) for (const d of [-1, 1]) {
            b.rod(steel, ring(a, d, 0), ring(a, d, 1), 0.065, 6, true);
            b.box(steel, a * 0.35, 0.21, d * 0.35, 0.123, 0.13, 0.123);
            b.rod(zinc, [0.252 * a, 0.15, d * 0.31], [0.252 * a, 0.2, d * 0.31], 0.033);
        }
        for (let i = 0; i < 4; i++) {
            const lo = i / 4, hi = (i + 1) / 4;
            for (const d of [-1, 1]) {
                b.rod(steel, ring(-1, d, hi), ring(1, d, hi), 0.033, 5, true);
                b.rod(steel, ring(d, -1, hi), ring(d, 1, hi), 0.033, 5, true);
                for (const a of [-1, 1]) {
                    b.rod(zinc, ring(a, d, lo), ring(-a, d, hi), 0.022, 5, true);
                    b.rod(steel, ring(d, a, lo), ring(d, -a, hi), 0.021, 5, true);
                    if (ultra) {
                        const [rx, ry, rz] = ring(a, d, hi);
                        b.box(deep, rx, ry, rz, 0.122, 0.119, 0.12);
                        b.rod(zinc, [rx, ry, rz], [rx, ry, rz + d * 0.079], 0.016);
                    }
                }
            }
        }
        // 站外侧的黄扶梯与锚固踏步
        for (const d of [-1, 1]) {
            b.rod(brass, [0.494 * side, 0, d * 0.15], [0.494 * side, h + 0.29, d * 0.15], 0.022);
            for (const t of [0.25, 0.62, 0.91]) {
                b.rod(steel, [side * 0.494, h * t, d * 0.15], [side * spread(t), h * t, d * 0.25], 0.016, 5, true);
            }
        }
        for (let i = 1; i < 12; i++) {
            b.rod(brass, [side * 0.494, h * i / 12, -0.15], [side * 0.494, h * i / 12, 0.15], 0.014, 6, true);
        }
        b.box(deep, 0, h - 0.19, 0.38, 0.72, 0.12, 1.43);
        b.box(zinc, 0, h - 0.13, 0.38, 0.74, 0.036, 1.44);
        for (const d of [-1, 1]) {
            b.rod(steel, ring(d, 1, 0.65), [d * 0.24, h - 0.22, 1.04], 0.054, 6, true);
            b.rod(steel, [d * 0.255, h - 0.09, 0.04], [d * 0.255, h - 0.09, 1.07], 0.031, 6);
            if (ultra) {
                for (let i = 0; i < 7; i++) {
                    b.box(i % 2 ? brass : deep, d * 0.363, h - 0.189, 0.065 + i * 0.155, 0.008, 0.101, 0.154);
                }
            }
        }
        b.box(steel, 0, h + 0.01, 0, 0.51, 0.25, 0.59);
        b.rod(deep, [0, h, -0.32], [0, h, 0.40], 0.215, 16);
        b.rod(steel, [0, h, 0.34], [0, h, 1.05], 0.15, 18);
        for (let i = 0; i < 7; i++) {
            b.rod(i === 6 ? brass : zinc, [0, h, 0.43 + i * 0.085], [0, h, 0.47 + i * 0.085], 0.173, 14);
        }
        b.rod(deep, [0, h, 0.97], [0, h, 1.105], 0.196, 18);
        b.rod(brass, [0, h + 0.17, 1.01], [0, h + 0.257, 1.01], 0.032);
    });
    b.rod(deep, [x, y, z - 0.19], [x, y, z + 0.119], 0.089, 20);
    b.rod(zinc, [x, y, z + 0.119], [x, y, z + 0.149], 0.093, 20);
    b.rod(deep, [x, y, z + 0.149], [x, y, z + 0.187], 0.059, 6);
    b.rod(brass, [x, y, z + 0.187], [x, y, z + 0.193], 0.029, 10);
}

export function buildCableway(root, ultra) {
    cable(root, ultra);
    const pair = sheave(ultra);
    const wheels = [pair, pair.clone()];
    const frame = new DaylightCraft();
    for (const [i, side] of [-1, 1].entries()) {
        const terminal = cableTerminal(side);
        const { x, y, z } = terminal;
        tower(frame, terminal, side, ultra);
        wheels[i].position.set(x, y, z);
        root.add(wheels[i]);
    }
    frame.finish(root, 'cablecar_towers', { metalness: 0.28, roughness: 0.51 });
    return wheels;
}
