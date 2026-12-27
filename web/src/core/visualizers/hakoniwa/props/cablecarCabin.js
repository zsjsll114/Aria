/* 雪山缆车站 · 07 号吊厢。以抱索器转轴为原点，抱索器随局部索线倾斜，
 * 双叉吊杆和乘员舱保持铅垂。玻璃有独立透光批次，窗内是完整的对坐车厢。 */
import { THREE } from '../threeRef.js';
import { DaylightCraft } from './daylightCraft.js';

const red = 0xe13b24, oxblood = 0x942918, vermilion = 0xff552c;
const enamel = 0xffedd0, gasket = 0x172837, rail = 0xb5d5da, metal = 0x47616c;
const yellow = 0xffba42, white = 0xfff8e9, soot = 0x0d1c27;
const v = (x, y, z) => new THREE.Vector3(x, y, z);

// 四分圆分角放样；每行 [高度, 半宽, 半深, 圆角半径, 漆色]。屋顶和底板在
// 边线上另起平面法线，玻璃环则没有顶底面，在阳光下可以透视到另一边的树。
function loft(b, rows, n, closed = true) {
    let last;
    for (const [y, w, d, r, tint] of rows) {
        const pts = [], ring = [];
        for (let j = 0; j < 4; j++) {
            const cx = (j === 0 || j === 3 ? 1 : -1) * (w - r);
            const cz = (j < 2 ? 1 : -1) * (d - r);
            for (let i = 0; i <= n; i++) {
                const a = Math.PI / 2 * (j + i / n);
                const p = v(cx + r * Math.cos(a), y, cz + r * Math.sin(a));
                pts.push(p);
                ring.push(b.vertex(p, tint));
            }
        }
        if (last) {
            for (let i = 0; i < ring.length; i++) {
                const j = (i + 1) % ring.length;
                b.quad(last[i], ring[i], ring[j], last[j]);
            }
        }
        if (closed && (!last || y === rows[rows.length - 1][0])) {
            const flat = pts.map(p => b.vertex(p, tint));
            const centre = b.vertex(v(0, y, 0), tint);
            for (let i = 0; i < flat.length; i++) {
                const j = (i + 1) % flat.length;
                if (last) b.indices.push(centre, flat[j], flat[i]);
                else b.indices.push(centre, flat[i], flat[j]);
            }
        }
        last = ring;
    }
}

// 复用窗框的圆角折弯轨迹。+Z 为当前窗的外侧，内缘胶条从亮边退后 6mm。
function windowRim(b, x, z, w, h, r, tint, thickness, ultra) {
    let last, first;
    const n = ultra ? 5 : 3;
    for (let j = 0; j < 4; j++) {
        const cx = x + (j === 0 || j === 3 ? 1 : -1) * (w / 2 - r);
        const cy = -1.419 + (j < 2 ? 1 : -1) * (h / 2 - r);
        for (let i = 0; i <= n; i++) {
            const a = (j + i / n) * Math.PI / 2;
            const p = [cx + r * Math.cos(a), cy + r * Math.sin(a), z];
            if (last) b.rod(tint, last, p, thickness, 6, true);
            else first = p;
            last = p;
        }
    }
    b.rod(tint, last, first, thickness, 6, true);
}

function saloon(b, ultra) {
    b.box(0x394652, 0, -2.235, 0, 1.64, 0.025, 1.19);
    for (const side of [-1, 1]) {
        // 对坐式山毛榉底架、焦糖色软包和深绿靠背
        const x = side * 0.614;
        for (const dz of [-0.39, 0.39]) {
            b.rod(metal, [x, -2.25, dz], [x, -1.959, dz], 0.035, 6, true);
            b.rod(rail, [side * 0.813, -1.98, dz], [side * 0.815, -1.536, dz], 0.023);
            b.pipe(rail, 0.017, [[side * 0.43, -1.94, dz * 1.21], [side * 0.47, -1.78, dz * 1.21],
                [side * 0.73, -1.78, dz * 1.21], [side * 0.76, -1.94, dz * 1.21]], 10);
        }
        b.box(0x8b523c, x, -1.978, 0, 0.401, 0.059, 1.022);
        b.box(0xc46c2d, x, -1.918, 0, 0.406, 0.079, 1.004);
        b.box(0x215052, side * 0.779, -1.693, 0, 0.094, 0.365, 1.01);
        for (let j = -3; j <= 3; j++) {
            b.oval(0xe89338, x, -1.883, j * 0.14, 0.209, 0.036, 0.087, ultra);
            b.oval(0x397576, side * 0.738, -1.687, j * 0.14, 0.034, 0.187, 0.081, ultra);
        }
        b.rod(rail, [side * 0.78, -1.493, -0.47], [side * 0.78, -1.493, 0.47], 0.018);
        // 窗内扶手和吊环；U 形两端收进固定座，不接触玻璃。
        b.rod(rail, [-0.752, -1.063, side * 0.357], [0.752, -1.063, side * 0.357], 0.018, 8);
        for (const dx of [-0.65, 0.65]) {
            b.rod(metal, [dx, -1.063, side * 0.357], [dx, -0.898, side * 0.357], 0.017);
        }
        for (const dx of [-0.294, 0.294]) {
            b.box(0x863e28, dx, -1.115, side * 0.357, 0.03, 0.127, 0.022);
            b.pipe(yellow, 0.014, [[dx, -1.162, side * 0.357], [dx - 0.068, -1.263, side * 0.357],
                [dx + 0.068, -1.263, side * 0.357], [dx, -1.162, side * 0.357]], 15);
        }
    }
}

function coachwork(b, glass, gleam, ultra) {
    const n = ultra ? 8 : 5;
    loft(b, [
        [-2.397, 0.746, 0.521, 0.155, soot], [-2.365, 0.844, 0.591, 0.171, gasket],
        [-2.318, 0.89, 0.643, 0.181, metal], [-2.286, 0.903, 0.65, 0.188, oxblood],
        [-2.238, 0.921, 0.665, 0.201, red], [-2.018, 0.939, 0.677, 0.211, vermilion],
        [-1.991, 0.942, 0.68, 0.212, red], [-1.988, 0.942, 0.68, 0.212, enamel],
        [-1.947, 0.942, 0.68, 0.212, enamel], [-1.944, 0.942, 0.68, 0.212, red],
        [-1.902, 0.934, 0.677, 0.209, vermilion], [-1.878, 0.925, 0.668, 0.20, gasket],
        [-1.878, 0.878, 0.618, 0.174, gasket], [-2.25, 0.878, 0.618, 0.174, metal],
    ], n);
    loft(b, [
        [-0.971, 0.922, 0.668, 0.208, gasket], [-0.951, 0.94, 0.686, 0.223, red],
        [-0.89, 0.951, 0.694, 0.235, vermilion], [-0.878, 0.959, 0.697, 0.236, enamel],
        [-0.831, 0.956, 0.696, 0.232, enamel], [-0.795, 0.916, 0.668, 0.221, white],
        [-0.77, 0.787, 0.534, 0.18, 0xf5f4eb],
    ], n);
    loft(glass, [
        [-1.897, 0.911, 0.648, 0.193, 0x113648], [-1.623, 0.911, 0.648, 0.193, 0x357794],
        [-1.135, 0.911, 0.648, 0.193, 0x94c5d3], [-0.941, 0.911, 0.648, 0.193, 0x205171],
    ], n, false);

    const highlight = (...points) => gleam.on({ matrixWorld: b.frame }, () => gleam.patch(...points));
    for (let j = 0; j < 4; j++) {
        const doors = (j % 2 === 0);
        const z = doors ? 0.668 : 0.932;
        b.local([0, 0, 0], [0, j * Math.PI / 2, 0], () => {
            for (const d of [-1, 1]) {
                const x = d * (doors ? 0.633 : 0.456);
                b.box(red, x, -1.425, z, doors ? 0.084 : 0.066, 0.933, 0.051);
                b.box(oxblood, x, -1.425, z + 0.027, 0.026, 0.918, 0.008);
                if (ultra) for (const y of [-1.0, -1.831]) {
                    b.rod(rail, [x, y, z + 0.028], [x, y, z + 0.039], 0.012);
                }
                const ax = d * (doors ? 0.708 : 0.388);
                b.rod(gasket, [ax, -2.116, z - 0.038], [ax, -2.116, z + 0.022], 0.052, 12);
                b.rod(yellow, [ax, -2.116, z + 0.022], [ax, -2.116, z + 0.039], 0.038, 12);
            }
            if (doors) {
                b.box(gasket, 0, -1.618, z + 0.016, 0.03, 1.354, 0.044);
                b.box(metal, 0, -2.295, z + 0.010, 1.292, 0.043, 0.080);
                b.box(rail, 0, -2.269, z + 0.023, 1.22, 0.014, 0.064);
                for (const d of [-1, 1]) {
                    b.box(red, d * 0.039, -1.43, z + 0.006, 0.046, 0.934, 0.039);
                    b.box(oxblood, d * 0.594, -2.084, z + 0.01, 0.018, 0.38, 0.026);
                    windowRim(b, d * 0.323, z + 0.016, 0.518, 0.866, 0.06, gasket, 0.021, ultra);
                    if (ultra) windowRim(b, d * 0.323, z + 0.031, 0.542, 0.889, 0.07, rail, 0.006, true);
                    b.box(gasket, d * 0.133, -2.075, z + 0.013, 0.122, 0.038, 0.027);
                    b.rod(rail, [d * 0.082, -2.068, z + 0.032], [d * 0.177, -2.068, z + 0.032], 0.009);
                    for (const delta of [-0.07, 0.048]) {
                        const u = d * 0.308 + delta;
                        highlight([u - 0.18, -1.509, z - 0.012], [u - 0.12, -1.509, z - 0.012],
                            [u + 0.128, -1.073, z - 0.012], [u + 0.068, -1.073, z - 0.012], 0x93c1d0, 0xffffff);
                    }
                }
                // 雪线色带与行李警示标
                for (const d of [-1, 1]) {
                    b.box(enamel, d * 0.372, -2.17, z + 0.013, 0.305, 0.026, 0.018);
                    for (let i = 0; i < 3; i++) {
                        const x = d * (0.275 + 0.078 * i);
                        b.rod(enamel, [x - 0.056, -2.158, z + 0.021], [x, -2.05, z + 0.021], 0.012, 5);
                        b.rod(enamel, [x + 0.056, -2.158, z + 0.021], [x, -2.05, z + 0.021], 0.012, 5);
                    }
                }
            } else {
                windowRim(b, 0, z, 0.839, 0.87, 0.11, gasket, 0.027, ultra);
                if (ultra) windowRim(b, 0, z + 0.019, 0.862, 0.893, 0.122, rail, 0.008, true);
                b.rod(metal, [-0.42, -1.198, z + 0.009], [0.42, -1.198, z + 0.009], 0.014);
                b.box(gasket, 0, -2.117, z - 0.001, 0.324, 0.175, 0.037);
                // 「07」手绘线号牌，不依赖字体或外部图集。
                for (const sx of [-0.112, -0.031]) b.box(white, sx, -2.115, z + 0.02, 0.018, 0.109, 0.009);
                for (const sy of [-2.17, -2.06]) b.box(white, -0.071, sy, z + 0.02, 0.095, 0.016, 0.009);
                b.box(white, 0.069, -2.06, z + 0.02, 0.1, 0.016, 0.009);
                b.rod(white, [0.108, -2.06, z + 0.023], [0.043, -2.174, z + 0.023], 0.011, 6);
                highlight([-0.37, -1.729, z - 0.013], [-0.241, -1.729, z - 0.013],
                    [0.176, -1.063, z - 0.013], [0.047, -1.063, z - 0.013], 0x86acc0, white);
            }
        });
    }
}

function suspension(b, ultra) {
    b.box(metal, 0, -0.744, 0, 1.205, 0.065, 0.342);
    b.box(gasket, 0, -0.69, 0, 0.366, 0.077, 0.342);
    for (const side of [-1, 1]) {
        b.box(metal, side * 0.492, -0.707, 0, 0.149, 0.098, 0.683);
        b.box(enamel, side * 0.492, -0.652, 0, 0.115, 0.025, 0.67);
        b.box(gasket, side * 0.492, -0.755, 0, 0.21, 0.04, 0.67);
        for (const dz of [-0.088, 0.088]) {
            b.rod(metal, [0, -0.064, dz], [side * 0.427, -0.698, dz], 0.045, 8, true);
            b.rod(rail, [0, -0.096, dz * 1.29], [side * 0.423, -0.696, dz * 1.29], 0.021, 6, true);
        }
        if (ultra) {
            for (const z of [-0.26, 0.26]) {
                b.rod(gasket, [side * 0.492, -0.65, z], [side * 0.492, -0.619, z], 0.019);
            }
            b.box(gasket, side * 0.667, -0.741, 0, 0.146, 0.074, 0.546);
            for (let i = -4; i <= 4; i++) b.box(rail, side * 0.667, -0.702, 0.056 * i, 0.128, 0.012, 0.025);
        }
    }
    b.rod(gasket, [0, -0.062, -0.14], [0, -0.062, 0.14], 0.085, 14);
    b.rod(yellow, [0, -0.062, 0.138], [0, -0.062, 0.159], 0.051, 6);
    b.rod(metal, [0, -0.505, -0.112], [0, -0.505, 0.112], 0.033);
    for (const z of [-0.088, 0.088]) b.rod(metal, [-0.289, -0.499, z], [0.289, -0.499, z], 0.025, 6, true);
}

export function buildGondola(root, ultra) {
    const car = new THREE.Group();
    car.name = 'cablecar_car';
    car.userData.noMerge = true;
    const shell = new DaylightCraft(), glass = new DaylightCraft(), gleam = new DaylightCraft();
    coachwork(shell, glass, gleam, ultra);
    saloon(shell, ultra);
    suspension(shell, ultra);
    shell.finish(car, 'cablecar_coachwork', { metalness: 0.13, roughness: 0.34 });
    car.add(glass.mesh('cablecar_glass', {
        transparent: true, depthWrite: false, opacity: 0.41,
        metalness: 0.31, roughness: 0.12, side: THREE.DoubleSide,
    }));
    const reflections = gleam.mesh('cablecar_reflections', {
        transparent: true, depthWrite: false, opacity: 0.19,
        roughness: 0.25, side: THREE.DoubleSide,
    });
    reflections.renderOrder = 1;
    car.add(reflections);

    const b = new DaylightCraft();
    b.rod(gasket, [-0.225, 0, 0], [0.225, 0, 0], 0.049, 12);
    b.box(metal, 0, 0.012, 0, 0.244, 0.095, 0.134);
    for (const d of [-1, 1]) {
        b.rod(yellow, [d * 0.131, 0, 0], [d * 0.19, 0, 0], 0.055, 10);
        b.rod(rail, [d * 0.079, 0.026, -0.072], [d * 0.079, 0.026, 0.073], 0.021);
    }
    const grip = b.finish(car, 'cablecar_grip', { metalness: 0.43 });
    root.add(car);
    return { car, grip };
}
