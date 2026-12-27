/* 晴日花房 · 这套陈设使用模型自己的局部坐标。造型和可见的大面积色块在
 * 标准密度也保留，极致增加瓦片接缝、植物编织和小五金。尺寸以米为单位。 */
import { THREE } from '../threeRef.js';
import { DaylightCraft } from './daylightCraft.js';
import { dressFlorist } from './floristProps.js';
import { finishFloristStreet } from './greenhouseStreet.js';

const TAU = Math.PI * 2;
const ink = 0x293840, bronze = 0xa26537, brass = 0xe2ad58, bottle = 0x28554e, mint = 0x4c8275;
const ivory = 0xf5e7c6, teak = 0x815032, cedar = 0xb67a45, umber = 0x573927;
const flowers = [0xffc852, 0xe75750, 0xd577ab, 0xffeae1, 0xf09360];

// Each tile has a concave pan and a convex roll. Lower ends overlap the next
// course; dark turned-under lips remain visible at low angles and in PBR.
function tileRoof(b, ultra) {
    const courses = ultra ? 11 : 9, tiles = ultra ? 22 : 18;
    const profile = [0.017, 0.004, 0.018, 0.050, 0.048, 0.017];
    const palette = [0x456379, 0x42586a, 0x4a6476, 0x506d7e, 0x435f73, 0x3a5669];
    const pitch = 2.68 / courses, width = 5.52 / tiles;
    for (const side of [-1, 1]) {
        b.local([side * 1.05, 5.75, 0], [0, 0, -side * 0.695], () => {
            for (let i = 0; i < courses; i++) {
                const hi = side * (i * pitch - 1.34);
                const lo = hi + side * (pitch + 0.012);
                for (let j = 0; j < tiles; j++) {
                    const dark = 0x293d50, rim = 0x557486;
                    const z = -2.76 + width * j;
                    const tone = palette[(7 * i + 5 * j + i * j) % palette.length];
                    const edge = (p, x, y) => [x, y + profile[p], z + [0, 0.33, 0.63, 0.75, 0.89, 1][p] * width];
                    for (let k = 0; k < profile.length - 1; k++) {
                        b.patch(edge(k, hi, 0.065), edge(k + 1, hi, 0.065),
                            edge(k + 1, lo, 0.087), edge(k, lo, 0.087), tone, k === 3 ? rim : tone);
                        b.patch(edge(k, lo, 0.087), edge(k + 1, lo, 0.087),
                            edge(k + 1, lo, 0.062), edge(k, lo, 0.062), dark);
                    }
                    if (i === courses - 1) {
                        const capZ = z + width * 0.81;
                        b.rod(dark, [lo, 0.09, capZ], [lo + side * 0.018, 0.09, capZ], 0.045, 9);
                        b.rod(rim, [lo + side * 0.018, 0.09, capZ], [lo + side * 0.023, 0.09, capZ], 0.029, 8);
                    }
                }
                if (ultra) {
                    for (const z of [-2.77, 2.77]) {
                        b.patch([hi, 0.08, z], [lo, 0.10, z], [lo, 0.049, z], [hi, 0.049, z], 0x4d6071, 0x293d50);
                    }
                }
            }
        });
    }
    b.rod(0x294357, [0, 6.711, -2.79], [0, 6.711, 2.79], 0.105, 12);
    for (let k = -9; k <= 9; k++) {
        b.rod(0x486882, [0, 6.711, k * 0.296 - 0.01], [0, 6.711, k * 0.296 + 0.01], 0.113, 12);
    }
    for (const side of [-1, 1]) {
        const z = side * 2.82;
        b.rod(ink, [0, 6.69, z - side * 0.04], [0, 6.69, z + side * 0.05], 0.152, 16);
        for (let k = 0; k < 5; k++) {
            b.oval(0x788c95, Math.sin(k * TAU / 5) * 0.073, 6.69 + Math.cos(k * TAU / 5) * 0.073,
                z + side * 0.05, 0.048, 0.048, 0.019);
        }
        b.oval(brass, 0, 6.69, z + side * 0.06, 0.04, 0.04, 0.022);
        for (let i = -8; i <= 8; i++) {
            b.box(umber, 1.916 * side, 4.91, i * 0.306, 0.204, 0.076, 0.07);
        }
    }
}

// Sash, shoji grid, overhanging head flashing and two layers of depth. The
// back plate sits just in front of the opaque wall even when viewed in orbit.
function timberWindow(b, w, h, lit) {
    b.box(umber, 0, 0, 0.024, w, h, 0.06);
    b.box(lit ? 0xf3c590 : 0x3e5961, 0, 0, 0.058, w - 0.095, h - 0.095, 0.014);
    for (let x = -2; x <= 2; x++) b.box(x === 0 ? teak : 0xa16d46, w * x / 6, 0, 0.076, x === 0 ? 0.036 : 0.016, h, 0.028);
    for (let y = -1; y <= 1; y++) b.box(teak, 0, y * h / 4, 0.075, w, 0.012, 0.018);
    b.box(ink, 0, -h / 2, 0.085, w + 0.15, 0.052, 0.17);
    b.local([0, h / 2 + 0.050, 0.122], [0.26, 0, 0], () => {
        b.box(0x4c6875, 0, 0, 0, w + 0.18, 0.045, 0.29);
        b.box(ink, 0, -0.017, 0.137, w + 0.19, 0.045, 0.032);
    });
}

function dressHouse(b, ultra) {
    tileRoof(b, ultra);
    for (const face of [-1, 1]) {
        // Cedar wainscot, sill and timber joinery wrap the previously empty rear.
        b.local([0, 0, 2.451 * face], [0, face < 0 ? Math.PI : 0, 0], () => {
            for (const x of [-1.767, 1.767]) b.box(0x76482f, x, 2.64, 0.019, 0.096, 4.72, 0.056);
            b.box(teak, 0, 4.887, 0.033, 3.65, 0.15, 0.076);
            b.box(umber, 0, 4.775, 0.055, 3.66, 0.048, 0.102);
            b.box(cedar, 0, 2.576, 0.035, 3.65, 0.032, 0.074);
            for (const x of [-1.36, -0.88, -0.4, 0.4, 0.88, 1.36]) {
                const h = 1.654 - Math.abs(x) * 0.834;
                b.box(teak, x, 4.91 + h / 2, 0.015, 0.043, h, 0.047);
            }
            for (let i = -7; i <= 7; i++) b.box(0x5a3c2b, i * 0.230, 4.91, 0.163, 0.08, 0.105, 0.34);
        });
    }
    b.local([0, 0, -2.455], [0, Math.PI, 0], () => {
        for (const y of [1.63, 3.80]) {
            for (const x of [-0.85, 0.85]) b.local([x, y, 0], [0, 0, 0], () => timberWindow(b, 1.13, 0.96, x > 0));
        }
        b.box(umber, 0, 0.66, 0.018, 3.6, 0.68, 0.035);
        for (let i = -13; i <= 13; i++) b.box([0x7d5440, 0x906246, 0x885739][(i + 13) % 3], i * 0.131, 0.66, 0.043, 0.121, 0.655, 0.026);
        b.box(teak, 0, 1.01, 0.04, 3.6, 0.056, 0.10);
        b.rod(0x69797e, [1.58, 0, 0.085], [1.58, 4.94, 0.085], 0.039, 8);
    });
    b.local([-1.829, 0, 0], [0, -Math.PI / 2, 0], () => {
        for (const x of [-1.52, -0.07, 1.42]) {
            for (const y of [1.72, 3.65]) b.local([x, y, 0], [0, 0, 0], () => timberWindow(b, 0.93, 0.84, x < 0));
        }
        for (const x of [-2.35, -0.8, 0.68, 2.35]) b.box(teak, x, 2.64, 0.02, 0.075, 4.70, 0.05);
        for (let j = 0; j < 8; j++) b.box(0x805338, 0, 0.33 + j * 0.088, 0.025, 4.84, 0.082, 0.049);
        b.box(0x4f392d, 0, 4.73, 0.026, 4.9, 0.10, 0.085);
        b.box(0x465659, 1.05, 1.42, 0.087, 0.23, 0.34, 0.18);
        b.box(0x88acaa, 1.05, 1.49, 0.183, 0.155, 0.075, 0.022);
        b.rod(ink, [1.05, 0, 0.126], [1.05, 1.32, 0.126], 0.024);
    });

    // Small front shop house: paired wooden louvres around the warm shoji.
    for (const s of [-1, 1]) {
        const x = -0.35 + 0.976 * s;
        b.box(0x284f4c, x, 3.82, 2.49, 0.33, 1.20, 0.066);
        for (let j = 0; j < 14; j++) {
            b.local([x, 3.31 + j * 0.078, 2.533], [0.30, 0, 0], () =>
                b.box(j % 3 === 0 ? 0x4c7c72 : 0x416b66, 0, 0, 0, 0.268, 0.064, 0.028));
        }
        b.box(umber, -0.35 + 0.85 * s, 4.46, 2.72, 0.058, 0.067, 0.38);
        for (let i = 0; i < 4; i++) b.box(0x825b38, -0.35 + s * (0.16 + i * 0.127), 3.82, 2.545, 0.018, 1.04, 0.012);
    }
    for (const y of [3.69, 4.00, 4.22]) b.box(teak, -0.35, y, 2.55, 1.41, 0.018, 0.014);
    for (let j = -5; j <= 5; j++) {
        const x = -0.35 + j * 0.129;
        const c = flowers[(j + 5) % 5];
        b.garland([[x, 3.24, 2.63], [x - 0.034, 3.33, 2.76], [x + 0.037, 3.20, 2.83],
            [x + 0.041, 3.05 - 0.15 * Math.cos(j * 2), 2.815]], ultra ? 12 : 7, 0.108, j + 5, c);
    }
    for (const x of [0.27, 0.55, 0.84, 1.13]) {
        b.garland([[x, 1.064, 2.73], [x + 0.05, 1.134, 2.84], [x, 0.90, 2.86]], 8, 0.069, 2, 0xf59680);
    }
    // Drip edges, door latch, panel beading, mail slot and bell.
    b.box(ink, -0.85, 2.312, 3.222, 1.58, 0.058, 0.046);
    for (let i = 0; i < 9; i++) {
        b.local([-1.58 + i * 0.182, 2.433, 2.824], [0.20, 0, 0], () => b.box(0x44667a, 0, 0, 0, 0.028, 0.024, 0.81));
    }
    for (const x of [-0.795, -0.493]) b.box(0xc4864c, x, 1.3, 2.52, 0.014, 1.21, 0.013);
    b.box(0x483a38, -0.14, 1.212, 2.563, 0.172, 0.022, 0.019);
    b.box(0xb15435, -0.14, 1.299, 2.53, 0.26, 0.036, 0.135);
    b.box(ivory, -0.14, 1.123, 2.561, 0.132, 0.052, 0.01);
    b.rod(ink, [-0.14, 1.47, 2.485], [-0.14, 1.47, 2.502], 0.028, 9);
    b.box(0x356355, -0.845, 0.276, 2.512, 0.78, 0.18, 0.025);
    for (let i = 0; i < 8; i++) b.box(0x738f88, -1.168 + i * 0.092, 0.278, 2.535, 0.052, 0.105, 0.019);
    for (const x of [-0.08, 1.32]) {
        for (let j = 0; j < 5; j++) b.box(0x677478, x, 0.11 + j * 0.024, 2.499, 0.288, 0.011, 0.012);
    }
    for (let j = 0; j < 7; j++) b.box(0x8e9993, 0.893, 0.198 + j * 0.03, 2.854, 0.191, 0.016, 0.012);
    for (const z of [0.92, -0.58]) {
        b.box(ink, 1.996, 3.704, z, 0.216, 0.045, 0.855);
        for (const y of [4.04, 4.3]) b.box(0x7f9298, 1.923, y, z, 0.028, 0.016, 0.59);
    }
}

function conservatory(b, metal, ultra, gh) {
    // The roof ridge and three raised windows used to vanish into the sky.
    // Folded patinated flashing has a warm cut edge and individual hinge pins.
    metal.box(bottle, 0, 4.675, 0, 0.149, 0.064, 5.42);
    for (const z of [-2.565, 2.565]) {
        metal.turned(0, 4.654, z, [
            [0, 0.091, bottle], [0.058, 0.091, bottle], [0.070, 0.105, brass],
            [0.086, 0.105, brass], [0.102, 0.046, bronze], [0.17, 0.076, bronze],
            [0.24, 0.026, brass], [0.334, 0.005, brass],
        ], 10);
        metal.oval(brass, 0, 4.995, z, 0.024);
    }
    for (const vz of [-1.42, 0, 1.42]) {
        metal.local([0.11, 4.58, vz], [0, 0, 0.24 - Math.atan2(1.46, 2.33)], () => {
            metal.box(bottle, 0.916, 0.004, 0, 0.044, 0.051, 0.899);
            for (const s of [-1, 1]) {
                metal.box(mint, 0.47, 0.023, 0.403 * s, 0.94, 0.016, 0.033);
                metal.rod(brass, [-0.029, 0.015, s * 0.22], [-0.029, 0.015, s * 0.36], 0.042, 8);
            }
        });
    }
    for (const s of [-1, 1]) {
        metal.box(bottle, s * 2.369, 3.117, 0, 0.109, 0.088, 5.32);
        metal.box(brass, s * 2.419, 3.162, 0, 0.026, 0.027, 5.324);
        for (let j = 0; j < 8; j++) {
            const z = -2.46 + 4.92 * j / 7;
            metal.rod(bottle, [0.012 * s, 4.667, z], [2.333 * s, 3.216, z], 0.024, 6);
            metal.box(bronze, s * 2.376, 3.115, z, 0.115, 0.116, 0.043);
            metal.box(mint, s * 2.264, 1.90, z, 0.035, 2.408, 0.024);
            if (j === 0 || j === 2 || j === 5 || j === 7) {
                metal.box(bottle, s * 2.241, 0.795, z, 0.148, 0.132, 0.148);
                metal.box(brass, s * 2.241, 0.87, z, 0.133, 0.022, 0.133);
                metal.box(bottle, s * 2.25, 3.016, z, 0.106, 0.196, 0.104);
                metal.box(bronze, s * 2.25, 2.92, z, 0.123, 0.036, 0.123);
            }
        }
        for (const z of [-2.485, 2.485]) {
            if (s > 0) metal.box(bottle, 0, 3.152, z, 4.61, 0.080, 0.096);
            metal.rod(mint, [0, 4.637, z], [s * 2.335, 3.18, z], 0.051);
            metal.rod(brass, [0, 4.581, z + Math.sign(z) * 0.041], [s * 2.31, 3.125, z + Math.sign(z) * 0.041], 0.012);
            for (const x of [0.753, 1.48]) {
                metal.box(bottle, s * x, 1.94, z, 0.061, 2.395, 0.076);
                metal.box(mint, s * x, 0.823, z, 0.10, 0.174, 0.089);
                metal.box(brass, s * x, 0.907, z, 0.104, 0.021, 0.092);
            }
            for (const y of [1.46, 2.34]) metal.box(mint, 1.5 * s, y, z, 1.48, 0.038, 0.040);
            if (z > 0) {
                metal.box(bottle, s * 0.752, 1.146, z, 0.068, 2.292, 0.102);
                for (const y of [0.36, 1.26, 2.08]) metal.rod(brass, [0.741 * s, y - 0.086, 2.544], [0.741 * s, y + 0.086, 2.544], 0.024);
            }
        }
        metal.box(0x946a42, 0.95 * s, 2.528, 2.96, 0.068, 0.051, 0.09);
        b.garland([[s * 0.99, 2.46, 3.399], [s * 1.026, 2.336, 3.23], [s * 0.985, 2.22, 2.79],
            [s * 1.08, 1.75, 2.624], [s * 0.97, 1.47, 2.62]], ultra ? 40 : 21, 0.133, s + 3, 0xf89c78);
        // Plaster jamb bevel and a real bronze-silled threshold at the entrance.
        b.box(0xb5714a, s * 0.802, 0.31, 2.557, 0.067, 0.59, 0.046);
        for (let i = 0; i < 4; i++) b.box(0xeecca1, s * 0.813, i * 0.144 + 0.08, 2.576, 0.088, 0.012, 0.021);
        if (s > 0) for (const y of [0.85, 1.75, 2.65]) metal.rod(bronze, [2.375, y - 0.023, 2.43], [2.375, y + 0.023, 2.43], 0.047, 10);
    }

    // Two physical arcs and seven sunburst panes of amber/peacock glass above
    // the sign. Each pane is triangulated to follow the circular tracery.
    for (const r of [0.42, 0.964]) {
        const arch = new THREE.TorusGeometry(r, 0.026, 6, 34, Math.PI);
        metal.add(arch, r > 0.5 ? bottle : brass, 0, 3.20, 2.520);
    }
    for (let k = 0; k < 7; k++) {
        const a0 = Math.PI * (k + 0.08) / 7, a1 = Math.PI * (k + 0.92) / 7;
        const p = (a, r) => [Math.cos(a) * r, 3.2 + Math.sin(a) * r, 2.512];
        const tone = [0x4a877e, 0x7fb5a4, 0xe2a558, 0xf6dc98, 0xe2a558, 0x7fb5a4, 0x4a877e][k];
        b.patch(p(a0, 0.46), p(a1, 0.46), p(a1, 0.615), p(a0, 0.615), tone);
        b.patch(p(a0, 0.884), p(a1, 0.884), p(a1, 0.955), p(a0, 0.955), tone);
        const a = (a0 + a1) / 2;
        b.patch(p(a, 0.592), p(a - 0.074, 0.745), p(a, 0.924), p(a + 0.074, 0.745), tone);
        if (k) metal.rod(bronze, p(k * Math.PI / 7, 0.409), p(k * Math.PI / 7, 0.969), 0.012);
    }
    // Exposed brackets, bronze glazing ribs and a sun-shaped centre.
    for (const sx of [-1, 1]) {
        metal.box(bronze, sx * 0.723, 3.18, 2.56, 0.081, 0.23, 0.17);
        for (const x of [0.329, 0.982]) {
            metal.rod(bottle, [sx * x, 2.614, 2.54], [sx * x, 2.462, 3.453], 0.015);
            metal.rod(brass, [sx * x, 2.626, 2.54], [sx * x, 2.474, 3.453], 0.008);
        }
    }
    metal.rod(bronze, [0, 3.283, 2.472], [0, 3.283, 2.527], 0.118, 22);
    metal.rod(brass, [0, 3.283, 2.528], [0, 3.283, 2.543], 0.102, 22);
    for (let j = -3; j <= 3; j++) {
        const a = j * 0.397;
        metal.rod(brass, [Math.sin(a) * 0.143, 3.283 + Math.cos(a) * 0.143, 2.525],
            [Math.sin(a) * 0.321, 3.283 + Math.cos(a) * 0.321, 2.521], 0.011);
    }
    // Bronze medallions, entry hand pulls and moulded door panels. Local
    // pivot placement matches the open door leaves, including the underside.
    for (const side of [-1, 1]) {
        metal.on(gh.getObjectByName(`florist_door_${side}`), () => {
            const x = 0;
            metal.box(bottle, x, 0.071, 0.032, 0.665, 0.058, 0.024);
            metal.box(brass, x, 0.087, 0.048, 0.61, 0.015, 0.009);
            for (const s of [-1, 1]) {
                metal.box(0x3a6d5d, x, 0.384 + s * 0.233, 0.037, 0.477, 0.027, 0.025);
                metal.box(0x3a6d5d, x + 0.23 * s, 0.384, 0.037, 0.028, 0.477, 0.025);
                metal.box(0xf2d794, x - side * 0.23, 1.03 + s * 0.083, 0.054, 0.038, 0.024, 0.055);
            }
            metal.rod(bronze, [x - side * 0.23, 0.948, 0.076], [x - side * 0.23, 1.112, 0.076], 0.014, 8);
            metal.rod(mint, [x, 0.39, 0.032], [x, 0.39, 0.043], 0.104, 12);
            metal.oval(brass, x, 0.39, 0.051, 0.024, 0.024, 0.009);
            for (let k = 0; k < 6; k++) metal.oval(brass, x + 0.052 * Math.sin(k * TAU / 6),
                0.39 + 0.052 * Math.cos(k * TAU / 6), 0.052, 0.018, 0.018, 0.008);
        });
    }
    // Brass registration pins hold the blade sign's painted enamel panels.
    for (const y of [2.962, 4.40]) for (const z of [2.625, 2.975]) {
        metal.oval(brass, -2.24, y, z, 0.014, 0.016, 0.016);
    }
    for (const x of [-0.586, 0.586]) b.box(0x925528, x, 0.014, 2.91, 0.016, 0.026, 0.554);
    for (const z of [2.643, 3.178]) b.box(umber, 0, 0.014, z, 1.16, 0.024, 0.014);
}

// One bake after placement, before the scene-wide opaque mesh optimizer. Anchoring
// to real world matrices also keeps the door hardware and rotated racks aligned.
export function finishGreenhouse(root, assets, ultra) {
    root.updateMatrixWorld(true);
    const wood = new DaylightCraft();
    const metal = new DaylightCraft();
    const { house, gh } = assets;
    wood.on(house, () => dressHouse(wood, ultra));
    wood.on(gh, () => metal.on(gh, () => conservatory(wood, metal, ultra, gh)));
    dressFlorist(wood, metal, assets, ultra);
    finishFloristStreet(wood, metal, ultra);
    wood.finish(root, 'florist_ceramic_and_timber', { roughness: 0.76 });
    metal.finish(root, 'florist_metalwork', { roughness: 0.37, metalness: 0.38 });
}
