/* しずく花店 · 香樟。树冠的留白顺着玻璃花房的背檐和东侧坡顶，
 * 不是包住球体的交叉贴片。枝干与随风摇动的叶丛共用一个带顶点色的网格。 */
import { THREE } from '../threeRef.js';
import { DaylightCraft } from './daylightCraft.js';

const tau = Math.PI * 2;
const v = (x, y, z) => new THREE.Vector3(x, y, z);

// Parallel-transported rings stay perpendicular to a bending limb. Radius
// tapers along the length, while longitudinal grooves run through the forks.
function bough(batch, path, sides, radius, end) {
    const axis = v(0, 0, 1);
    let prev;
    for (let k = 0; k < path.length; k++) {
        const p = path[k], t = k / (path.length - 1);
        const tangent = path[Math.min(k + 1, path.length - 1)].clone().sub(path[Math.max(0, k - 1)]).normalize();
        if (Math.abs(axis.dot(tangent)) > 0.98) axis.set(1, 0, 0);
        const across = v(0, 0, 0).crossVectors(tangent, axis).normalize();
        axis.crossVectors(across, tangent).normalize();
        const ring = [];
        for (let j = 0; j < sides; j++) {
            const a = tau * j / sides;
            const grain = 0.103 * Math.cos(5 * a + 2.1 * t) + 0.036 * Math.sin(3 * a - 7 * t);
            const r = (p.radius ?? radius + (end - radius) * t) * (1 + grain);
            const at = p.clone().addScaledVector(across, r * Math.sin(a)).addScaledVector(axis, r * Math.cos(a));
            ring.push(batch.vertex(at, sides > 8 ? 0x805a40 : 0x6a4933, 0.87 + grain * 2.35 - 0.21 * t));
        }
        if (prev) for (let j = 0; j < sides; j++) {
            const n = (j + 1) % sides;
            batch.quad(prev[j], prev[n], ring[n], ring[j]);
        }
        prev = ring;
    }
}

const greens = [0x235347, 0x366848, 0x468050, 0x639345, 0x7da545, 0x9aba52, 0xb8c963];

// Folded tapered blades. The underside is cool even in direct sunlight, with
// a warmer new-growth edge at the tip. Every fan starts at an actual twig.
function spray(b, origin, angle, size, tone, count) {
    const base = origin;
    for (let i = 0; i < count; i++) {
        const a = angle + 2.39996 * i, u = Math.cos(a), w = Math.sin(a);
        const length = size * (1 + 0.18 * Math.sin(i * 13.8 + angle));
        const h = length * (0.65 - i * 1.12 / count);
        const color = greens[Math.min(greens.length - 1, Math.max(0, Math.floor(tone + 0.61 * Math.cos(a * 1.37) - i / count)))];
        const start = b.vertex(base, color, 0.38);
        // Two pairs of staggered shoulders give the blade a cupped, oval
        // profile at the same triangle count as a single folded kite.
        const edge = (t, dx, dy, shade) => b.vertex(v(base.x + length * (t * u - dx * w),
            base.y + h * t + length * (dy + 0.28 * dx * Math.sin(2.06 * a)),
            base.z + length * (t * w + dx * u)), color, shade);
        const l0 = edge(0.28, -0.207, 0.114, 0.56);
        const r0 = edge(0.23, 0.166, 0.105, 0.91);
        const l1 = edge(0.63, -0.196, 0.181, 0.80);
        const r1 = edge(0.58, 0.239, 0.189, 1.18);
        const tip = edge(1, 0, 0, 1.29);
        b.indices.push(start, l0, r0, r0, l0, l1, r0, l1, r1, l1, tip, r1);
    }
}

export function buildBackyardTree({ scale = 1, ultra = true } = {}) {
    const g = new THREE.Group();
    g.name = 'asset_camphor_tree';
    g.scale.setScalar(scale);
    const wood = new DaylightCraft();
    const trunk = [
        [0, 0, 0, 0.316], [-0.014, 0.29, 0, 0.217], [0.064, 0.83, 0.031, 0.162],
        [0.025, 1.27, 0.052, 0.166], [0.14, 1.76, 0.10, 0.144], [0.026, 2.12, 0.064, 0.121],
        [0.184, 2.56, 0.10, 0.104], [0.07, 3.10, 0.17, 0.087], [0.20, 3.62, 0.17, 0.064],
        [-0.038, 4.07, 0.075, 0.039], [-0.15, 4.58, 0.09, 0.011],
    ].map(([x, y, z, radius]) => Object.assign(v(x, y, z), { radius }));
    bough(wood, trunk, ultra ? 17 : 12, 0, 0);
    for (let j = 0; j < 6; j++) {
        const a = j * tau / 6, x = Math.cos(a), z = Math.sin(a);
        bough(wood, [v(0.121 * x, 0.38, 0.121 * z), v(0.236 * x, 0.14, 0.236 * z),
            v(0.38 * x - 0.052 * z, 0.041, 0.38 * z), v(0.43 * x - 0.06 * z, 0.009, 0.43 * z)], 6, 0.082, 0.012);
    }

    // Each terminal cluster has a different spread in the X and Z axes.
    // Low western boughs grow behind the glazing, not through the eave.
    const forks = [
        [3, 0.64, 0.51, [0.31, 1.57, 0.24], [0.62, 1.74, 0.35], [0.94, 1.98, 0.53], [1.01, 2.27, 0.62]],
        [4, 0.65, 0.58, [0.44, 2.08, -0.12], [0.73, 2.18, -0.35], [1.09, 2.66, -0.50], [1.38, 2.91, -0.39]],
        [5, 0.62, 0.44, [-0.31, 2.42, -0.12], [-0.57, 2.58, -0.24], [-0.98, 2.81, -0.48], [-1.32, 3.07, -0.48]],
        [6, 0.46, 0.56, [0.35, 2.72, 0.57], [0.31, 3.07, 0.86], [0.24, 3.39, 1.18]],
        [5, 0.61, 0.54, [0.44, 2.53, 0.30], [0.75, 2.84, 0.42], [1.04, 3.17, 0.48]],
        [7, 0.56, 0.55, [-0.32, 3.49, 0.29], [-0.73, 3.66, 0.24], [-1.01, 3.94, 0.28]],
        [6, 0.67, 0.51, [0.09, 2.89, -0.23], [-0.26, 3.15, -0.35], [-0.58, 3.41, -0.56]],
        [7, 0.66, 0.53, [0.42, 3.48, -0.11], [0.78, 3.53, -0.39], [0.96, 3.81, -0.43]],
        [8, 0.58, 0.65, [0.28, 3.79, 0.48], [0.60, 4.09, 0.81]],
        [9, 0.59, 0.48, [-0.53, 4.13, -0.15], [-0.75, 4.36, -0.38]],
        [10, 0.63, 0.66],
    ];
    forks.forEach(([row, rx, rz, ...points], index) => {
        const path = [trunk[row].clone(), ...points.map(p => v(...p))];
        if (points.length) bough(wood, path, ultra ? 8 : 6, trunk[row].radius * 0.73, 0.024);
        const centre = path[path.length - 1];
        const n = ultra ? 11 : 8;
        for (let i = 0; i < n; i++) {
            const a = i * 2.39996 + 0.69 * index;
            const r = Math.sqrt((i + 0.25) / n);
            const end = v(centre.x + Math.cos(a) * r * rx, centre.y + 0.45 - 0.46 * r * r + Math.sin(3.24 * a) * 0.114,
                centre.z + Math.sin(a) * r * rz);
            const mid = centre.clone().lerp(end, 0.53);
            mid.y += 0.089;
            bough(wood, [centre, mid, end], 3, 0.019, 0.006);
            const tone = 1.73 + 0.88 * (centre.y - 2.24) + 2.23 * (end.y - centre.y) + Math.sin(5 * a) * 0.64;
            spray(wood, end, a, (ultra ? 0.331 : 0.368) * (0.93 + 0.105 * Math.cos(3.1 * a)), tone, ultra ? 9 : 8);
        }
    });
    // The planted pivot is 35 mm below soil. Even at peak bass the roots
    // remain buried and no leaf can drift away from its supporting twig.
    g.userData.foliage = wood.finish(g, 'camphor', { roughness: 0.86 });
    return g;
}
