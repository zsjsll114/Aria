/* 值班屋 + 窄栈桥。窗是带窗台、墙厚和内景的真实开洞；曲名只在
 * 收音机旁的航报牌上重排，船身、桌灯和玻璃上的高光不依赖歌名。 */
import { THREE } from '../threeRef.js';
import { MarineParts, TAU, brass, cream, iron, verdigris, sequence } from '../assets/lighthouseCraft.js';

const boards = [0x27565b, 0x356065, 0x30585b, 0x364f5b];
const timber = [0x945c3c, 0xad7750, 0x8c6244, 0x815a47, 0x6f5340];
const halfWidth = 1.25, front = 0.835;

function weatherboards(b) {
    b.slab(0x817369, 0, 0.049, 0, 2.59, 0.116, 1.76, 0.028);
    b.box(0xb4794e, 0, 0.107, 0, 2.466, 0.051, 1.67);
    b.box(0xbc8454, 0, 0.826, -0.778, 2.49, 1.45, 0.068);
    for (let i = 0; i < 16; i++) {
        const h = 0.102 + (i + 0.5) * 0.09;
        const tint = boards[i % 4];
        const plank = (lo, hi) => {
            b.box(tint, (lo + hi) / 2, h, front - 0.042, hi - lo, 0.091, 0.084);
            b.box(0x396469, (lo + hi) / 2, h - 0.037, front + 0.003, hi - lo, 0.012, 0.014);
        };
        if (i <= 3 || i >= 13) plank(-halfWidth, halfWidth);
        else {
            plank(-halfWidth, -1.073);
            plank(0.389, halfWidth);
        }
        b.box(tint, 0, h, -0.818, 2.5, 0.086, 0.056);
        for (const side of [-1, 1]) {
            const wall = (lo, hi) => b.box(tint, side * 1.211, h, (lo + hi) * 0.5, 0.078, 0.091, hi - lo);
            if (i < 5 || i >= 13) wall(-front, front);
            else {
                wall(-front, -0.355);
                wall(0.355, front);
            }
        }
    }
    for (const side of [-1, 1]) {
        const x = side * halfWidth;
        // Each plank meets the sloping eave; square ends would poke through
        // the outer roof on the side facing the keeper camera.
        for (let i = 0; i < 8; i++) {
            const lo = 1.528 + i * 0.079, hi = lo + 0.079;
            const a = (2.167 - lo) / 0.69, d = (2.167 - hi) / 0.69;
            b.face(boards[(i + 1) % 4], [x, lo, -a], [x, lo, a], [x, hi, d], [x, hi, -d]);
        }
        for (const z of [-0.83, 0.83]) b.box(cream, x, 0.818, z, 0.071, 1.472, 0.078);
        b.local([x, 0, 0, side * Math.PI / 2], m => {
            m.rim(cream, 0, 0.91, 0.007, 0.797, 0.805, 0.058, 0.11);
            m.box(cream, 0, 0.91, 0.027, 0.025, 0.716, 0.058);
            m.box(cream, 0, 0.994, 0.028, 0.714, 0.025, 0.058);
            m.box(0xacc2b7, 0, 0.504, 0.045, 0.844, 0.054, 0.16);
            m.rim(0x323d42, 0, 1.695, 0.016, 0.358, 0.18, 0.024, 0.045);
            for (let j = 0; j < 4; j++) m.box(0x678484, 0, 1.65 + j * 0.034, 0.025, 0.316, 0.021, 0.058);
        });
    }
    b.rim(cream, -0.342, 0.868, front + 0.013, 1.557, 0.919, 0.055, 0.144);
    b.box(cream, -0.342, 0.411, 0.882, 1.64, 0.054, 0.205);
    b.box(0xd4bb92, -0.342, 1.065, 0.888, 1.474, 0.025, 0.046);
    for (const x of [-0.848, 0.164]) b.box(cream, x, 0.866, 0.886, 0.029, 0.805, 0.054);
    for (const x of [-0.712, -0.342, 0.028]) b.box(0xb49774, x, 1.176, 0.89, 0.016, 0.223, 0.034);

    b.rim(0xede3be, 0.84, 0.743, 0.86, 0.662, 1.321, 0.047, 0.125);
    b.box(0x6c3529, 0.84, 0.74, 0.867, 0.592, 1.23, 0.063);
    for (let i = 0; i < 8; i++) b.box(i % 2 ? 0xa23e28 : 0xad472c, 0.592 + i * 0.071, 0.73, 0.905, 0.069, 1.215, 0.038);
    b.rim(0x792719, 0.84, 0.479, 0.928, 0.491, 0.57, 0.041, 0.03);
    b.rim(iron, 0.84, 1.051, 0.936, 0.396, 0.402, 0.039, 0.043);
    b.box(iron, 0.84, 1.051, 0.969, 0.019, 0.357, 0.021);
    b.box(iron, 0.84, 1.051, 0.969, 0.357, 0.019, 0.021);
    b.stud(brass, 1.058, 0.689, 0.953, 0.027, 0.067, 'z');
    for (const y of [0.301, 1.17]) b.box(iron, 0.622, y, 0.938, 0.147, 0.033, 0.028);
    b.slab(0x85786f, 0.84, 0.07, 1.044, 0.72, 0.128, 0.3);
}

function roof(b, fittings, ultra) {
    const colors = [0x8d3127, 0xaa4532, 0xbd5139, 0xa94333, 0x9e382c];
    const y = z => 2.181 - Math.abs(z) * 0.69;
    for (const side of [-1, 1]) {
        const end = side * 1.018;
        const drip = y(end);
        b.face(0x402e2d, [-1.408, 2.169, 0], [-1.408, drip - 0.05, end],
            [1.408, drip - 0.05, end], [1.408, 2.169, 0]);
        for (let i = 0; i < 18; i++) {
            const x = -1.404 + i * 0.156;
            b.face(colors[i % colors.length], [x, 2.181, 0], [x, drip, end], [x + 0.156, drip, end], [x + 0.156, 2.181, 0]);
            fittings.rod(0x8d382b, 0.012, [x, 2.183, 0], [x, drip, end]);
            if (ultra) {
                for (let j = 1; j < 4; j++) {
                    const z = 0.305 * j * side;
                    fittings.box(0xb98a67, x, y(z) + 0.011, z, 0.021, 0.015, 0.028);
                }
            }
        }
        for (const x of [-1.399, 1.399]) {
            b.rod(cream, 0.039, [x, 2.178, 0], [x, drip - 0.03, end]);
            b.rod(0x83583e, 0.025, [x, 2.114, 0], [x, drip - 0.091, end]);
        }
        b.box(0xb09369, 0, drip - 0.045, end, 2.84, 0.083, 0.054);
        fittings.rod(0x316267, 0.036, [-1.405, drip - 0.026, end * 1.032], [1.405, drip - 0.026, end * 1.032]);
        const dx = side * 1.235;
        fittings.pipe(verdigris, 0.029, [[dx, drip - 0.01, end * 1.032],
            [dx, 1.313, side * 0.958], [dx, 1.225, side * 0.917], [dx, 0.218, side * 0.917],
            [dx, 0.125, side * 0.988]], 14);
        for (const h of [0.35, 1.22]) fittings.box(brass, dx, h, side * 0.916, 0.076, 0.018, 0.071);
    }
    fittings.rod(0xd15f38, 0.047, [-1.442, 2.18, 0], [1.442, 2.18, 0]);
    for (let i = 0; i < 8; i++) {
        const h = 1.924 + i * 0.089;
        b.box(i % 2 ? 0x874938 : 0xb35c45, -0.841, h, -0.213, 0.313, 0.093, 0.301);
        for (const side of [-1, 1]) {
            b.box(0xceb99f, -0.84 + 0.059 * (i % 3 - 1), h, -0.213 + side * 0.152, 0.009, 0.085, 0.007);
            b.box(0x9a8270, -0.841 + side * 0.156, h, -0.213, 0.009, 0.01, 0.303);
        }
    }
    b.slab(0xb1a490, -0.841, 2.605, -0.213, 0.395, 0.068, 0.387);
    fittings.turned(-0.841, 2.63, -0.213, [[0, 0.116, iron], [0.093, 0.102, iron],
        [0.115, 0.138, brass], [0.124, 0.138, brass], [0.18, 0.016, iron]], 12);
}

function watchDesk(b, glow, fittings, ultra) {
    // A map cupboard behind a recessed writing desk. Leave an opening between
    // the curtain edges; a painting glued to the front pane would have no parallax.
    b.box(0x805635, -0.35, 0.53, 0.459, 1.452, 0.059, 0.559);
    for (const x of [-0.995, 0.278]) b.box(0x57351f, x, 0.33, 0.459, 0.082, 0.426, 0.459);
    b.box(0x7f4727, -0.24, 1.077, -0.542, 1.386, 0.055, 0.332);
    b.box(0x7f4727, -0.24, 0.739, -0.542, 1.386, 0.055, 0.332);
    for (const x of [-0.844, -0.316, 0.346]) b.box(0x734028, x, 0.901, -0.541, 0.046, 0.323, 0.313);
    for (let i = 0; i < 11; i++) {
        const h = 0.156 + 0.035 * (i % 4);
        b.box([0x5c634c, 0x884734, cream, 0x376368][i % 4], -0.756 + i * 0.081, 0.769 + h / 2, -0.5, 0.068, h, 0.193);
    }
    b.slab(0x874f34, -0.127, 0.679, 0.553, 0.373, 0.237, 0.176, 0.021);
    b.rim(brass, -0.127, 0.677, 0.646, 0.346, 0.202, 0.012, 0.011);
    b.box(iron, -0.195, 0.671, 0.65, 0.173, 0.138, 0.012);
    for (let i = 0; i < 6; i++) b.box(0x9f8761, -0.196, 0.616 + i * 0.022, 0.66, 0.166, 0.009, 0.017);
    for (const x of [-0.054, 0.014]) fittings.stud(brass, x, 0.645, 0.66, 0.021, 0.034, 'z');
    glow.box(0x8fd88b, -0.017, 0.706, 0.66, 0.089, 0.037, 0.012);
    fittings.rod(iron, 0.006, [0, 0.781, 0.52], [0.125, 1.022, 0.52]);
    fittings.stud(brass, -0.604, 0.574, 0.575, 0.113, 0.025);
    fittings.pipe(brass, 0.012, [[-0.604, 0.58, 0.575], [-0.681, 0.812, 0.575],
        [-0.574, 0.925, 0.575], [-0.494, 0.914, 0.575]], 10);
    fittings.turned(-0.497, 0.815, 0.575, [[0, 0.134, brass], [0.014, 0.13, 0x2b694c],
        [0.087, 0.069, 0x52936d], [0.108, 0.024, brass]], 18);
    glow.stud(0xffc663, -0.497, 0.805, 0.575, 0.11, 0.022);
    b.box(cream, -0.422, 0.566, 0.573, 0.221, 0.016, 0.233);
    fittings.rod(iron, 0.014, [0.838, 1.414, 0.857], [0.838, 1.414, 1.002]);
    fittings.turned(0.838, 1.34, 1.006,
        [[0, 0.081, brass], [0.014, 0.081, verdigris], [0.063, 0.022, iron], [0.086, 0.015, iron]], 14);
    glow.stud(0xffc673, 0.838, 1.305, 1.006, 0.042, 0.067);
    glow.box(0xffab46, 0.84, 1.051, 0.945, 0.346, 0.356, 0.012);
    if (ultra) {
        for (const side of [-1, 1]) {
            for (let j = 0; j < 5; j++) {
                const x = -0.342 + side * (0.545 + j * 0.037);
                const s = side * (0.613 + j * 0.027) - 0.342;
                const z = 0.745 + 0.014 * (j % 2);
                b.face(j % 2 ? 0xedbc86 : 0xf5d2a7, [x, 0.51, z], [s, 0.75, z],
                    [x, 1.299, z], [x + side * 0.054, 1.299, z]);
            }
        }
    }
}


function restingGull(b, x, y, z, yaw, scale) {
    const egg = new THREE.SphereGeometry(1, 10, 6);
    const wing = new THREE.SphereGeometry(1, 10, 5).rotateZ(-0.15);
    const beak = new THREE.ConeGeometry(0.018, 0.081, 7).rotateZ(-Math.PI / 2);
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.rotation.y = yaw;
    group.scale.setScalar(scale);
    b.local(group, m => {
        for (const side of [-1, 1]) {
            m.rod(0xe89938, 0.008, [0.006, -0.021, side * 0.044], [0, 0.121, side * 0.044]);
            m.rod(0xe89938, 0.008, [0.003, 0.009, side * 0.044], [0.059, 0.009, side * 0.049]);
            m.add(wing, 0x859bab, -0.032, 0.153, side * 0.057, 0.143, 0.057, 0.039);
            m.add(wing, 0x252e39, -0.123, 0.159, side * 0.051, 0.081, 0.037, 0.027);
            m.add(egg, 0x151924, 0.113, 0.249, side * 0.048, 0.009, 0.009, 0.009);
        }
        m.add(egg, 0xf7ecd6, 0, 0.141, 0, 0.151, 0.079, 0.081);
        m.add(egg, 0xfff7e1, 0.093, 0.227, 0, 0.065, 0.078, 0.054);
        m.add(beak, 0xf5a038, 0.181, 0.232, 0);
    });
}

function pier(root, ultra) {
    const pier = new MarineParts();
    const lamp = new MarineParts();
    const random = sequence(812);
    const x = 0.445;
    for (let i = 0; i < 11; i++) {
        const z = 1.718 + i * 0.157, y = 1.975 - i * 0.16;
        pier.box(timber[i % 5], x, y, z, 0.831, 0.064, 0.191);
        pier.box(0x976c53, x, y - 0.094, z + 0.067, 0.753, 0.135, 0.036);
        if (ultra) {
            for (const dx of [-0.31, 0.31]) pier.stud(iron, x + dx, y + 0.033, z, 0.011, 0.008);
        }
    }
    for (const side of [-1, 1]) {
        const post = x + side * 0.392;
        pier.rod(0x59392e, 0.063, [post, 1.917, 1.623], [post, 0.18, 3.335]);
        pier.rod(0xb5a372, 0.021, [post, 2.413, 1.693], [post, 0.781, 3.309]);
        for (let i = 0; i < 11; i += 2) {
            const z = 1.718 + i * 0.157, y = 1.975 - i * 0.16;
            pier.box(0x59412c, post, y + 0.119, z, 0.047, 0.63, 0.048);
            pier.box(0xc2c2a7, post, y + 0.406, z, 0.059, 0.062, 0.062);
        }
    }
    // Split the paved path around the tower footing.
    for (let i = 0; i < 4; i++) {
        const xx = -0.223 + i * 0.236;
        for (let j = 0; j < 3; j++) {
            const z = 1.216 + j * 0.171;
            if (i === 0 && j === 0) continue;
            pier.box(0xc1b092, xx + i * 0.005, 2.008, z + random() * 0.012, 0.222, 0.022, 0.157);
        }
    }
    for (let i = 0; i < 5; i++) {
        const u = i / 4;
        pier.box(i % 2 ? 0x988977 : 0xbeb1a0, 0.675 + u * 0.785, 2.009, 1.108 - u * 0.342, 0.173, 0.036, 0.172);
    }
    for (let i = 0; i < 19; i++) {
        pier.box(timber[(i * 2 + 1) % 5], -0.647 + 0.122 * i, 0.23, 3.752, 0.116, 0.066, 0.774 + random() * 0.023);
    }
    for (const z of [3.431, 4.048]) {
        pier.box(0x4f3525, x, 0.157, z, 2.353, 0.115, 0.107);
        for (const dx of [-1.094, -0.453, 0.47, 1.085]) {
            const px = x + dx;
            pier.stud(0x5b3f31, px, 0.173, z, 0.066, 0.435);
            pier.stud(0xe0d3ad, px, 0.376, z, 0.069, 0.054);
            pier.stud(iron, px, 0.32, z, 0.07, 0.025);
            if (ultra) pier.stud(0x887e6b, px, 0.407, z, 0.026, 0.017);
        }
    }
    const lx = 1.263, lz = 3.581;
    pier.stud(iron, lx, 0.678, lz, 0.024, 0.827);
    pier.stud(0x735036, lx, 0.316, lz, 0.056, 0.146);
    pier.pipe(iron, 0.021, [[lx, 1.076, lz], [lx - 0.075, 1.182, lz], [lx - 0.26, 1.16, lz],
        [lx - 0.298, 1.067, lz]], 10);
    pier.turned(lx - 0.298, 1.01, lz, [[0, 0.12, brass], [0.016, 0.118, verdigris],
        [0.071, 0.041, iron], [0.087, 0.03, iron]], 16);
    lamp.stud(0xffcc61, lx - 0.298, 0.967, lz, 0.055, 0.095);
    for (let j = 0; j < 3; j++) pier.hoop(0xbd9353, 1.309, 0.281 + 0.024 * j, 3.829, 0.116 - j * 0.008, 0.014, 18);
    pier.pipe(0xcdb87e, 0.012, [[-0.641, 0.346, 4.05], [-0.807, 0.19, 3.908], [-1.006, 0.262, 3.731]], 9);
    restingGull(pier, 1.537, 0.412, 4.048, 2.985, 0.96);
    if (ultra) {
        // A square lobster creel rests on the harbour side of the lamp.
        for (const sx of [0.763, 1.091]) {
            for (const z of [3.683, 3.933]) pier.box(0x705037, sx, 0.37, z, 0.028, 0.208, 0.027);
        }
        for (const z of [3.683, 3.933]) {
            for (let j = 0; j < 4; j++) pier.box(0xaf794d, 0.925, 0.291 + j * 0.051, z, 0.357, 0.037, 0.024);
        }
        for (let j = 0; j < 5; j++) {
            const x = 0.794 + j * 0.066;
            pier.box(0x9a734a, x, 0.476, 3.808, 0.046, 0.027, 0.277);
        }
        for (const x of [0.823, 1.031]) {
            pier.box(iron, x, 0.494, 3.808, 0.017, 0.013, 0.284);
            pier.box(iron, x, 0.381, 3.951, 0.017, 0.225, 0.013);
        }
    }
    pier.finish(root, 'oak_stairs_and_landing', { roughness: 0.72, metalness: 0.04 });
    lamp.lit(root, 'mooring_lamp', 2.2);
    const light = new THREE.PointLight(0xffb74f, 1.04, 2.6, 1.8);
    light.position.set(lx - 0.298, 0.923, lz);
    root.add(light);
}

function skiff(root) {
    const hull = new MarineParts();
    for (const side of [-1, 1]) {
        let prev;
        for (let i = 0; i <= 12; i++) {
            const u = i / 12;
            const x = -1.028 + u * 2.024;
            const w = 0.316 * (Math.sin(Math.PI * u) ** 0.67 + 0.03);
            const y = 0.229 + 0.105 * (1 - 2 * u) ** 2;
            const row = [[x, -0.054, 0], [x, 0.091, w * side * 0.809],
                [x, y - 0.039, w * side], [x, y, w * side], [x, y + 0.01, w * side * 0.91]];
            if (prev) {
                const paint = [0x9b341d, 0xe7dfbc, 0x227782, 0xad6334];
                for (let j = 0; j < 4; j++) {
                    hull.face(paint[j], prev[j], row[j], row[j + 1], prev[j + 1]);
                }
                hull.rod(0x955e35, 0.018, prev[3], row[3]);
            }
            prev = row;
        }
    }
    for (const x of [-0.537, 0, 0.538]) hull.box(0xaf734d, x, 0.155, 0, 0.144, 0.046, x ? 0.474 : 0.607);
    for (const s of [-1, 1]) {
        hull.rod(0xce945f, 0.017, [-0.73, 0.196, s * 0.124], [0.506, 0.204, s * 0.213]);
        hull.box(0xb78752, -0.665, 0.195, s * 0.127, 0.235, 0.026, 0.069);
    }
    hull.stud(brass, 0.945, 0.27, 0, 0.029, 0.116);
    const mesh = hull.finish(root, 'tender', { roughness: 0.47, metalness: 0.06 }, false);
    mesh.position.set(-1.935, 0, 3.681);
    return mesh;
}

function ringBuoy(fittings, x, y, z, yaw) {
    fittings.local([x, y, z, yaw], b => {
        b.box(iron, 0, 0.13, 0, 0.169, 0.269, 0.055);
        b.hoop(0xf8451e, 0, 0, 0.064, 0.168, 0.046, 32, true);
        for (let i = 0; i < 4; i++) {
            const arc = new THREE.TorusGeometry(0.168, 0.048, 6, 5, 0.371);
            arc.rotateZ(TAU * (i + 0.5) / 4 - 0.181);
            b.add(arc, cream, 0, 0, 0.064);
        }
        b.hoop(0xdfcaa2, 0, 0, 0.064, 0.235, 0.009, 28, true);
    });
}

function radioPlate(house) {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    canvas.width = 768;
    canvas.height = 128;
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const material = new THREE.MeshStandardMaterial({
        map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.54, roughness: 0.57,
    });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.456, 0.242), material);
    plate.name = 'lighthouse_radio_plate';
    plate.position.set(-0.342, 0.249, 0.895);
    plate.userData.noOutline = true;
    house.add(plate);
    let previousTitle, previousArtist;
    function update(meta) {
        const title = meta?.diegeticEnabled && meta.title ? String(meta.title) : 'CAPE   07';
        const artist = meta?.diegeticEnabled && meta.artist ? String(meta.artist) : 'MARINE   •   RADIO';
        if (previousTitle === title && previousArtist === artist) return;
        previousTitle = title;
        previousArtist = artist;
        ctx.fillStyle = '#102b32';
        ctx.fillRect(0, 0, 768, 128);
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#d6b06a';
        ctx.strokeRect(7, 7, 754, 114);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffe2ad';
        ctx.font = '600 53px Georgia, "Microsoft YaHei", serif';
        ctx.fillText(title, 384, 69, 701);
        ctx.fillStyle = '#edd294';
        ctx.font = '500 25px Arial, "Microsoft YaHei", sans-serif';
        ctx.fillText(artist, 384, 104, 670);
        for (const x of [25, 743]) ctx.fillRect(x - 4, 60, 8, 8);
        map.needsUpdate = true;
    }
    update();
    return update;
}

export function buildKeeper(root, ultra) {
    const house = new THREE.Group();
    house.name = 'lighthouse_watch_house';
    house.position.set(-1.128, 2, -0.008);
    root.add(house);
    const b = new MarineParts(), fittings = new MarineParts(), glow = new MarineParts();
    weatherboards(b);
    roof(b, fittings, ultra);
    watchDesk(b, glow, fittings, ultra);
    fittings.rim(brass, -0.342, 0.25, 0.865, 1.498, 0.281, 0.019, 0.058);
    ringBuoy(fittings, -1.27, 0.731, 0.601, -Math.PI / 2);
    const glass = new MarineParts();
    glass.face(0x98d9da, [-1.068, 0.445, 0.859], [0.378, 0.445, 0.859],
        [0.378, 1.286, 0.859], [-1.068, 1.286, 0.859]);
    for (const s of [-1, 1]) {
        glass.local([s * 1.252, 0.911, 0, s * Math.PI / 2], m => m.face(0x9ac7db,
            [-0.348, -0.36, 0], [0.348, -0.36, 0], [0.348, 0.36, 0], [-0.348, 0.36, 0]));
    }
    glass.finish(house, 'watch_glass', { roughness: 0.16, metalness: 0.09, transparent: true,
        opacity: 0.146, side: THREE.FrontSide, depthWrite: false }, false);
    b.finish(house, 'keeper_cottage', { roughness: 0.8, metalness: 0.035 });
    fittings.finish(house, 'flashing_and_life_buoy', { roughness: 0.42, metalness: 0.34 });
    glow.lit(house, 'valve_radio_and_desk_lamp', 1.76);
    const lamp = new THREE.PointLight(0xffb052, 1.94, 2.63, 1.7);
    lamp.position.set(-0.516, 0.863, 0.536);
    const porch = new THREE.PointLight(0xffb862, 0.74, 2.56, 1.74);
    porch.position.set(0.839, 1.286, 1.078);
    house.add(lamp, porch);
    pier(root, ultra);
    return { updatePlate: radioPlate(house), boat: skiff(root) };
}
