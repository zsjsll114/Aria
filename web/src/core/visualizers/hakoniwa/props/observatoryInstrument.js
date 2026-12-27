/* The optical tube, saddle, shafts and setting circles share an orthogonal
 * frame. Distances along the optical axis are measured from the saddle. */
import { THREE } from '../threeRef.js';
import { layers, TAU } from './fieldCraft.js';

const gold = 0xe4ae57,
    brass = 0xbb7939,
    ink = 0x192737,
    green = 0x22565a,
    ivory = 0xf1e6bf;
const { sin, cos } = Math;
const P = (t, r = 0, h = 0) => [r - 0.43, 0.82 + 0.6 * t + 0.8 * h, -0.34 + 0.8 * t - 0.6 * h];

export function instrument(root, ultra) {
    const pivot = new THREE.Group();
    pivot.name = 'observatory_equatorial';
    pivot.position.set(0.46, 2.57, -0.55);
    root.add(pivot);
    const [b, flush] = layers(pivot, 'scope', {
        metal: { roughness: 0.31, metalness: 0.56 },
        enamel: { roughness: 0.38, metalness: 0.12 },
        optic: { roughness: 0.135, metalness: 0.38, emissive: 0x072438 },
        leather: { roughness: 0.85 },
    });
    const { metal, enamel, optic, leather } = b;
    const n = ultra ? 40 : 24;
    const tube = (batch, col, start, end, r, x = 0, h = 0, sides = n) =>
        batch.rod(col, P(start, x, h), P(end, x, h), r, sides);
    const polar = (t, r, a) => P(t, r * cos(a), r * sin(a));

    // Raised brass cells over a dark baffled bore. A continuous curved
    // meniscus gives a moving reflection as the camera passes the objective.
    tube(enamel, ivory, -1.03, 1.095, 0.263);
    for (const t of [-1, 0.96, 1.045]) tube(metal, gold, t - 0.014, t + 0.014, 0.272);
    tube(enamel, green, 1.07, 1.19, 0.3);
    const shell = [
        [1.12, 0.305, brass],
        [1.18, 0.351, gold],
        [1.22, 0.354, ivory],
        [1.64, 0.354, green],
        [1.68, 0.362, brass],
        [1.71, 0.363, gold],
        [1.728, 0.35, gold],
        [1.728, 0.324, ink],
        [1.67, 0.317, ink],
        [1.66, 0.303, 0x465464],
        [1.647, 0.303, ink],
        [1.64, 0.317, ink],
        [1.47, 0.317, brass],
        [1.47, 0.296, ink],
        [1.42, 0.296],
    ];
    for (let j = 1; j < shell.length; j++) {
        const [t, r, col] = shell[j - 1],
            [u, s] = shell[j];
        for (let i = 0; i < n; i++) {
            const a = (i * TAU) / n,
                c = ((i + 1) * TAU) / n;
            enamel.face(col, polar(t, r, a), polar(t, r, c), polar(u, s, c), polar(u, s, a));
        }
    }
    const center = optic.vertex(new THREE.Vector3(...P(1.506)), 0x0c234d);
    let prev;
    for (let j = 1; j <= 5; j++) {
        const ring = [];
        for (let i = 0; i < n; i++) {
            const a = (i * TAU) / n,
                v = j / 5;
            const pos = polar(1.506 - 0.079 * v * v, 0.297 * v, a);
            const tint = [0x122f64, 0x1a5480, 0x29869b, 0x55c5ba, 0x19375b][j - 1];
            ring.push(optic.vertex(new THREE.Vector3(...pos), tint, 0.7 + 0.45 * sin(a + 0.5)));
        }
        for (let i = 0; i < n; i++) {
            const k = (i + 1) % n;
            if (prev) optic.quad(prev[i], ring[i], ring[k], prev[k]);
            else optic.indices.push(center, ring[i], ring[k]);
        }
        prev = ring;
    }
    // Focusing drawtube, paired wheels and a piggyback finder.
    for (const [t, u, r, col] of [
        [-1.13, -1.02, 0.236, green],
        [-1.175, -1.13, 0.202, gold],
        [-1.29, -1.175, 0.15, ink],
        [-1.45, -1.29, 0.104, brass],
        [-1.52, -1.45, 0.129, green],
        [-1.55, -1.52, 0.128, gold],
        [-1.62, -1.55, 0.095, ink],
    ]) {
        tube(metal, col, t, u, r, 0, 0, 18);
    }
    for (const sign of [-1, 1]) {
        const axis = (r) => P(-1.215, sign * r);
        metal.rod(gold, axis(0.12), axis(0.267), 0.025, 8);
        leather.rod(ink, axis(0.217), axis(0.263), 0.091, 16);
        metal.rod(brass, axis(0.263), axis(0.275), 0.066, 12);
        if (ultra)
            for (let j = 0; j < 12; j++) {
                const a = (TAU * j) / 12;
                const pin = (r) => P(-1.215 + 0.09 * cos(a), sign * r, 0.09 * sin(a));
                metal.rod(gold, pin(0.222), pin(0.258), 0.006, 4);
            }
    }
    for (const t of [-0.61, 0.31]) {
        tube(enamel, green, t - 0.067, t + 0.067, 0.291);
        for (const d of [-1, 1]) tube(metal, gold, t + d * 0.061 - 0.009, t + d * 0.061 + 0.009, 0.296);
        enamel.beam(green, P(t, 0, -0.24), P(t, 0, -0.417), 0.18, 0.128);
        metal.beam(brass, P(t, 0.09, 0.233), P(t, 0.09, 0.42), 0.055);
        tube(metal, brass, t - 0.035, t + 0.035, 0.101, 0.09, 0.436, 14);
        for (const sign of [-1, 1]) {
            const r = sign * 0.297;
            metal.rod(gold, P(t, r * 0.88), P(t, r), 0.044, 8);
            enamel.rod(ink, P(t, r), P(t, r * 1.05), 0.025, 6);
        }
    }
    tube(enamel, green, -0.8, 0.43, 0.076, 0.09, 0.436, 18);
    for (const [t, u, r, col] of [
        [-0.94, -0.8, 0.056, ink],
        [-0.83, -0.78, 0.086, gold],
        [0.4, 0.57, 0.098, gold],
        [0.57, 0.59, 0.09, ink],
    ]) {
        tube(metal, col, t, u, r, 0.09, 0.436, 16);
    }
    tube(optic, 0x58bdb9, 0.59, 0.593, 0.074, 0.09, 0.436, 14);
    enamel.beam(green, P(-0.73, 0, -0.412), P(0.42, 0, -0.412), 0.18, 0.106);
    metal.beam(brass, P(-0.71, 0.093, -0.412), P(0.4, 0.093, -0.412), 0.021, 0.043);

    // The declination shaft passes through the polar head. Keep the weights
    // on the opposite end to the tube, clear of the drive handwheel.
    const pole = (h) => P(0, 0.43, h),
        shaft = (x) => P(0, x, -0.418);
    enamel.rod(green, [0, -0.23, 0], [0, 0.085, 0], 0.281, 24);
    metal.rod(gold, [0, -0.118, 0], [0, -0.07, 0], 0.304, 24);
    enamel.rod(green, pole(-1.15), pole(-0.36), 0.203, 24);
    for (const h of [-1.08, -0.782, -0.646, -0.43])
        metal.rod(gold, pole(h - 0.023), pole(h + 0.023), 0.225, 24);
    enamel.rod(ink, pole(-0.76), pole(-0.67), 0.263, 32);
    for (let i = 0; i < (ultra ? 64 : 32); i++) {
        const a = (i * TAU) / (ultra ? 64 : 32);
        const tick = (h) => P(0.264 * cos(a), 0.43 + 0.264 * sin(a), h);
        metal.beam(i % 4 ? ivory : gold, tick(-0.758), tick(i % 4 ? -0.722 : -0.688), 0.009, 0.006);
    }
    enamel.rod(green, shaft(-0.09), shaft(0.68), 0.204, 24);
    metal.rod(gold, shaft(0.64), shaft(0.706), 0.221, 28);
    metal.rod(0xc9d4db, shaft(0.703), shaft(1.53), 0.046, 12);
    for (const x of [1.09, 1.307]) {
        enamel.rod(ink, shaft(x - 0.088), shaft(x + 0.088), 0.234, 24);
        for (const d of [-1, 1])
            metal.rod(brass, shaft(x + 0.07 * d - 0.011), shaft(x + 0.07 * d + 0.011), 0.239, 24);
        metal.rod(gold, shaft(x + 0.088), shaft(x + 0.099), 0.114, 16);
        metal.rod(brass, P(0.202, x, -0.418), P(0.268, x, -0.418), 0.035, 8);
    }
    metal.rod(gold, shaft(1.51), shaft(1.55), 0.078, 10);
    const W = (a, r = 0.213, z = 0.543) => [r * cos(a), 0.184 + r * sin(a), z];
    enamel.rod(green, W(0, 0, 0.018), W(0, 0, 0.45), 0.094, 16);
    metal.rod(brass, W(0, 0, 0.441), W(0, 0, 0.584), 0.061, 16);
    metal.pipe(
        gold,
        0.018,
        Array.from({ length: 33 }, (_, i) => W((TAU * i) / 32)),
        32
    );
    for (let i = 0; i < 6; i++) metal.rod(brass, W(0, 0), W((TAU * i) / 6), 0.014, 6);
    leather.rod(ink, W(0.52), W(0.52, 0.213, 0.68), 0.03, 10);
    metal.rod(gold, W(0.52, 0.213, 0.68), W(0.52, 0.213, 0.7), 0.032, 10);
    flush();
    return (t) => {
        pivot.rotation.y = -0.009 + 0.044 * sin(t * 0.035);
    };
}
