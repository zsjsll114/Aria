/* Cast-metal Showa taxi. The body is lofted through transverse sections rather
 * than pierced by box wheels. Front is +Z; axle centres are ±1.14. */
import { THREE } from '../threeRef.js';
import { DaylightCraft } from './daylightCraft.js';

const TAU = Math.PI * 2;
const tyre = 0x211e2b, ink = 0x322a3c, steel = 0x868192, chrome = 0xe0ded9;
const cream = 0xefe5cc, gold = 0xd69b23, highlight = 0xf6c34e, burgundy = 0xa62525;

function loft(sections) {
    const points = sections.flat();
    const count = sections[0].length;
    const indices = [];
    for (let j = 1; j < sections.length; j++) {
        for (let i = 0; i < count; i++) {
            const a = (j - 1) * count + i;
            const b = (j - 1) * count + (i + 1) % count;
            indices.push(a, a + count, b, b, a + count, b + count);
        }
    }
    for (const end of [0, sections.length - 1]) {
        const section = sections[end];
        const centre = new THREE.Vector3();
        for (const p of section) centre.add(p);
        const c = points.push(centre.divideScalar(count)) - 1;
        for (let i = 0; i < count; i++) {
            const a = end * count + i, b = end * count + (i + 1) % count;
            if (end) indices.push(c, b, a);
            else indices.push(c, a, b);
        }
    }
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
}

function bodyShell(ultra) {
    const n = ultra ? 18 : 12;
    const stations = [-1.82, -1.796, -1.747, -1.675];
    for (const z of [-1.14, 1.14]) {
        stations.push(z - 0.40);
        for (let i = 0; i <= n; i++) stations.push(z - 0.387 * Math.cos(Math.PI * i / n));
        stations.push(z + 0.40);
    }
    stations.push(1.675, 1.747, 1.796, 1.82);
    return loft(stations.map((z) => {
        const end = Math.max(0, (Math.abs(z) - 1.675) / 0.145);
        const bevel = end * end;
        const w = 0.846 - 0.079 * bevel;
        const d = Math.abs(Math.abs(z) - 1.14);
        const arch = d <= 0.388 ? 0.35 + Math.sqrt(Math.max(0, 0.387 ** 2 - d * d)) : 0.263;
        const top = 0.863 - 0.042 * bevel - 0.026 * Math.max(0, Math.abs(z) - 0.865);
        const side = [[0.636, 0.263], [0.649, arch], [w - 0.016, arch], [w, arch + 0.012],
            [w, top - 0.089], [w - 0.005, top - 0.054], [w - 0.024, top - 0.023],
            [w - 0.061, top - 0.005], [w - 0.118, top], [0.482, top + 0.012]];
        const cross = [...side.map(([x, y]) => [-x, y]), [0, top + 0.024], ...side.reverse()];
        return cross.map(([x, y]) => new THREE.Vector3(x, y, z));
    }));
}

function cabinShell() {
    // Rolled roof corners and rain gutters. Glass has a separate raked
    // trapezoid on each face, with no windscreen protruding through the back.
    const contours = [
        [0.831, 0.80, -1.151, 0.888, 0.093], [0.89, 0.795, -1.135, 0.870, 0.077],
        [1.487, 0.719, -0.985, 0.657, 0.069], [1.525, 0.717, -0.976, 0.644, 0.073],
        [1.557, 0.699, -0.957, 0.625, 0.081], [1.579, 0.644, -0.91, 0.578, 0.079],
        [1.59, 0.487, -0.752, 0.417, 0.069],
    ];
    return loft(contours.map(([y, w, back, front, r]) => {
        const ring = [];
        for (let k = 0; k < 4; k++) {
            const x = (k === 0 || k === 3) ? w - r : -w + r;
            const z = k < 2 ? front - r : back + r;
            for (let i = 0; i <= 3; i++) {
                const a = (k + i / 3) * Math.PI / 2;
                ring.push(new THREE.Vector3(x + r * Math.cos(a), y, z + r * Math.sin(a)));
            }
        }
        return ring;
    }));
}

function panel(g, material, corners) {
    const geometry = new THREE.BufferGeometry().setFromPoints(corners.map(p => new THREE.Vector3(...p)));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    geometry.computeVertexNormals();
    const p = new THREE.Mesh(geometry, material);
    p.userData.noOutline = true;
    g.add(p);
}

// The windscreen atlas includes a steering wheel. Side and rear glazing
// instead share a cooler seat silhouette and a second strip of reflected sky.
function passengerGlass(front) {
    const canvas = document.createElement('canvas');
    canvas.width = 224;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    const sky = ctx.createLinearGradient(0, 0, 0, 96);
    sky.addColorStop(0, '#303352');
    sky.addColorStop(0.48, '#474b71');
    sky.addColorStop(1, '#242339');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 224, 96);
    ctx.fillStyle = '#29273f';
    ctx.fillRect(8, 79, 208, 17);
    for (const x of [62, 161]) {
        ctx.fillStyle = '#252339';
        ctx.fillRect(x - 27, 60, 54, 35);
        ctx.fillRect(x - 12, 49, 24, 18);
        ctx.fillStyle = '#73718a';
        ctx.fillRect(x - 14, 47, 28, 14);
        ctx.fillStyle = '#514e69';
        ctx.fillRect(x - 14, 58, 28, 3);
    }
    ctx.fillStyle = 'rgba(220,234,255,0.18)';
    ctx.transform(1, 0, -0.46, 1, 0, 0);
    for (const [x, w] of [[49, 33], [87, 7], [204, 12]]) ctx.fillRect(x, 0, w, 96);
    const material = front.clone();
    material.map = new THREE.CanvasTexture(canvas);
    material.map.colorSpace = THREE.SRGBColorSpace;
    material.map.magFilter = THREE.NearestFilter;
    return material;
}

function windows(g, glass, m, ultra) {
    const passenger = passengerGlass(glass);
    panel(g, glass, [[-0.686, 0.915, 0.873], [0.686, 0.915, 0.873], [0.648, 1.516, 0.659], [-0.648, 1.516, 0.659]]);
    panel(g, passenger, [[0.685, 0.943, -1.136], [-0.685, 0.943, -1.136], [-0.627, 1.48, -1.001], [0.627, 1.48, -1.001]]);
    for (const s of [-1, 1]) {
        const f = [s * 0.796, 0.953, 0.777], r = [s * 0.796, 0.953, -1.019];
        const t = [s * 0.73, 1.48, 0.583], q = [s * 0.73, 1.48, -0.907];
        panel(g, passenger, s > 0 ? [f, r, q, t] : [r, f, t, q]);
        for (const [a, b] of [[f, t], [r, q], [f, r], [t, q]]) {
            m.rod(ink, a, b, 0.023, 8);
            m.rod(chrome, [a[0] + s * 0.021, a[1], a[2]], [b[0] + s * 0.021, b[1], b[2]], 0.009);
        }
        m.rod(ink, [s * 0.802, 0.939, -0.112], [s * 0.731, 1.492, -0.112], 0.048);
        m.rod(gold, [s * 0.834, 0.94, -0.112], [s * 0.765, 1.492, -0.112], 0.026);
        m.rod(chrome, [s * 0.807, 0.948, 0.478], [s * 0.743, 1.47, 0.478], 0.012);
        m.rod(ink, [s * 0.686, 0.915, 0.873], [s * 0.648, 1.516, 0.659], 0.024);
        m.rod(ink, [s * 0.685, 0.943, -1.136], [s * 0.627, 1.48, -1.001], 0.022);
        m.rod(chrome, [s * 0.732, 1.518, -0.937], [s * 0.732, 1.518, 0.623], 0.013);
        if (ultra) {
            m.rod(chrome, [s * 0.757, 1.469, -0.907], [s * 0.742, 1.474, 0.576], 0.007);
        }
    }
    m.rod(ink, [-0.651, 1.516, 0.659], [0.651, 1.516, 0.659], 0.02);
    m.rod(ink, [-0.641, 1.48, -1.001], [0.641, 1.48, -1.001], 0.021);
    m.rod(ink, [-0.686, 0.943, -1.136], [0.686, 0.943, -1.136], 0.021);
    if (ultra) {
        for (let j = 1; j < 8; j++) {
            const y = 0.943 + j * 0.067, z = -1.139 + j * 0.0168;
            const w = 0.679 - 0.007 * j;
            m.rod(steel, [-w, y, z], [w, y, z], 0.002, 4);
        }
    }
}

function runningGear(g, mats, m, ultra) {
    const { tireMat, wheelFaceMat } = mats;
    const segments = ultra ? 32 : 24;
    const tyreProfile = [[0.177, -0.111], [0.282, -0.111], [0.321, -0.103],
        [0.345, -0.075], [0.35, -0.043], [0.35, 0.043], [0.345, 0.075],
        [0.321, 0.103], [0.282, 0.111], [0.177, 0.111]].map(([x, y]) => new THREE.Vector2(x, y));
    const wheel = new THREE.LatheGeometry(tyreProfile, segments).rotateZ(Math.PI / 2);
    const hub = new THREE.CircleGeometry(0.198, segments);
    const brim = new THREE.TorusGeometry(0.201, 0.016, 5, segments).rotateY(Math.PI / 2);
    for (const s of [-1, 1]) {
        for (const z of [-1.14, 1.14]) {
            const tire = new THREE.Mesh(wheel, tireMat);
            tire.position.set(s * 0.796, 0.35, z);
            tire.castShadow = true;
            tire.userData.noOutline = true;
            const cover = new THREE.Mesh(hub, wheelFaceMat);
            cover.rotation.y = s * Math.PI / 2;
            cover.position.set(s * 0.91, 0.35, z);
            cover.userData.noOutline = true;
            g.add(tire, cover);

            m.rod(tyre, [0.632 * s, 0.35, z], [0.725 * s, 0.35, z], 0.363, segments);
            m.add(brim, chrome, s * 0.911, 0.35, z);
            for (let i = 0; i < 8; i++) {
                const a = i * TAU / 8;
                const p = (r, k) => [s * (0.919 + k), 0.35 + r * Math.cos(a), z + r * Math.sin(a)];
                m.rod(steel, p(0.127, -0.012), p(0.127, 0.004), 0.035, 7);
                m.rod(ink, p(0.127, 0.003), p(0.127, 0.006), 0.026, 7);
            }
            const arch = (a, radius, x) => [x * s, 0.35 + Math.sin(a) * radius, z + Math.cos(a) * radius];
            for (let i = 0; i < segments / 2; i++) {
                const a = i * TAU / segments, b = (i + 1) * TAU / segments;
                m.patch(arch(a, 0.379, 0.856), arch(b, 0.379, 0.856),
                    arch(b, 0.43, 0.849), arch(a, 0.43, 0.849), 0x885d1b, highlight);
                m.patch(arch(a, 0.369, 0.825), arch(b, 0.369, 0.825),
                    arch(b, 0.387, 0.862), arch(a, 0.387, 0.862), ink, steel);
            }
            m.box(tyre, s * 0.76, 0.202, z - 0.394, 0.198, 0.175, 0.026);
        }
    }
}

function panelsAndMirrors(g, mats, m, ultra) {
    for (const s of [-1, 1]) {
        // Lettering is UV mapped left-to-right on *both* doors, independent
        // of which side of the model is visible while the camera orbits.
        const x = s * 0.847;
        const l = s * 0.718, r = -l;
        panel(g, mats.doorMat, [[x, 0.293, l], [x, 0.293, r], [x, 0.767, r], [x, 0.767, l]]);
        m.box(tyre, s * 0.845, 0.283, 0, 0.042, 0.055, 1.428);
        m.box(chrome, s * 0.867, 0.287, 0, 0.014, 0.015, 1.422);
        for (const z of [-1.657, 1.657]) {
            m.box(burgundy, s * 0.847, 0.445, z, 0.013, 0.046, 0.201);
            m.box(ink, s * 0.847, 0.395, z, 0.015, 0.035, 0.206);
        }
        m.rod(steel, [s * 0.836, 0.814, -1.626], [s * 0.836, 0.814, 1.657], 0.016, 8);
        m.rod(chrome, [s * 0.833, 0.825, -1.626], [s * 0.833, 0.825, 1.657], 0.012, 8);
        m.box(0xf19424, s * 0.85, 0.692, 1.573, 0.03, 0.052, 0.122);
        // Wing mirrors with a flared foot, curved swan neck and silvery back.
        m.oval(ink, s * 0.719, 0.857, 1.317, 0.046, 0.016, 0.069);
        m.pipe(ink, 0.014, [[s * 0.719, 0.854, 1.317], [s * 0.735, 0.94, 1.3],
            [s * 0.813, 0.985, 1.295]], 7);
        m.oval(tyre, s * 0.813, 1.006, 1.295, 0.087, 0.063, 0.054, true);
        m.oval(chrome, s * 0.805, 1.006, 1.26, 0.071, 0.049, 0.015, true);
        for (const z of [-1, 1]) {
            // Front/rear bumper rubber inserts and wrap-around chrome strips.
            m.box(chrome, s * 0.505, 0.432, z > 0 ? 1.962 : -1.954, 0.576, 0.017, 0.024);
            m.box(tyre, s * 0.834, 0.323, z * 1.723, 0.073, 0.153, 0.218);
            m.box(chrome, s * 0.864, 0.408, z * 1.723, 0.017, 0.024, 0.212);
        }
        m.pipe(0x93601a, 0.006, [[s * 0.599, 0.873, 0.878], [s * 0.571, 0.867, 1.364],
            [s * 0.515, 0.845, 1.703], [s * 0.504, 0.803, 1.814]], 8);
        m.pipe(highlight, 0.013, [[s * 0.562, 0.871, 0.987], [s * 0.541, 0.865, 1.366],
            [s * 0.491, 0.851, 1.672]], 6);
        // Rear lamp bezels, turn segments, rubber overriders and reflector.
        m.box(chrome, s * 0.61, 0.57, -1.833, 0.376, 0.21, 0.036);
        m.box(0xf29826, s * 0.765, 0.585, -1.856, 0.066, 0.154, 0.034);
        m.box(cream, s * 0.476, 0.613, -1.864, 0.047, 0.08, 0.013);
        m.box(chrome, s * 0.588, 0.588, -1.864, 0.232, 0.01, 0.012);
        m.box(0x6e1522, s * 0.617, 0.337, -1.95, 0.101, 0.041, 0.018);
        if (ultra) {
            m.box(ink, s * 0.446, 0.341, 1.952, 0.066, 0.241, 0.049);
            m.box(ink, s * 0.418, 0.347, -1.953, 0.059, 0.239, 0.042);
            for (const z of [-0.784, 0.78]) {
                m.rod(ink, [s * 0.853, 0.773, z], [s * 0.809, 0.956, z], 0.007);
            }
        }
    }
    m.box(ink, 0, 0.885, 0.943, 1.19, 0.022, 0.095);
    for (let i = -15; i <= 15; i++) m.box(steel, i * 0.037, 0.898, 0.944, 0.013, 0.007, 0.073);
    m.box(chrome, 0, 0.81, 1.815, 1.47, 0.027, 0.032);
    m.box(chrome, 0, 0.748, -1.824, 1.50, 0.026, 0.024);
    m.box(0x715222, 0, 0.735, -1.831, 0.162, 0.051, 0.022);
    m.box(chrome, 0, 0.714, -1.848, 0.084, 0.018, 0.024);
    m.rod(tyre, [-0.56, 0.22, -2.019], [-0.56, 0.22, -2.024], 0.027, 12);
    for (const x of [-0.35, 0.35]) m.box(tyre, x, 0.181, 1.783, 0.164, 0.067, 0.157);
}

function brightwork(g, m, ultra) {
    const glass = new THREE.MeshStandardMaterial({
        color: 0xffefc6, emissive: 0xffcb75, emissiveIntensity: 0.45, roughness: 0.21,
    });
    const lens = new THREE.SphereGeometry(1, 14, 8).scale(0.065, 0.064, 0.019);
    for (const s of [-1, 1]) {
        m.box(ink, s * 0.606, 0.592, 1.838, 0.363, 0.203, 0.054);
        m.box(chrome, s * 0.611, 0.699, 1.852, 0.383, 0.018, 0.051);
        m.box(chrome, s * 0.611, 0.487, 1.852, 0.383, 0.017, 0.051);
        for (const x of [0.521, 0.681]) {
            m.rod(chrome, [s * x, 0.591, 1.857], [s * x, 0.591, 1.878], 0.079, 16);
            m.rod(steel, [s * x, 0.591, 1.878], [s * x, 0.591, 1.886], 0.069, 16);
            const lamp = new THREE.Mesh(lens, glass);
            lamp.position.set(s * x, 0.591, 1.882);
            lamp.userData.noOutline = true;
            g.add(lamp);
            if (ultra) for (let k = -2; k <= 2; k++) {
                m.box(0xecc180, s * x + 0.018 * k, 0.591, 1.901 - 0.001 * k * k, 0.003, 0.089, 0.002);
            }
        }
        m.box(0xff9625, s * 0.786, 0.593, 1.851, 0.033, 0.154, 0.036);
    }
    // The grille sits behind the lamps, not on the bonnet.
    m.box(ink, 0, 0.592, 1.838, 0.851, 0.24, 0.052);
    for (let k = -5; k <= 5; k++) m.box(steel, k * 0.072, 0.59, 1.866, 0.011, 0.21, 0.011);
    for (let k = -3; k <= 3; k++) m.box(chrome, 0, 0.591 + k * 0.037, 1.877, 0.849, 0.011, 0.021);
    m.rod(gold, [0, 0.59, 1.875], [0, 0.59, 1.906], 0.064, 8);
    m.rod(ink, [0, 0.59, 1.906], [0, 0.59, 1.912], 0.042, 8);
    m.rod(chrome, [0, 0.59, 1.912], [0, 0.59, 1.919], 0.024, 8);
    m.box(chrome, 0, 0.865, 1.72, 0.068, 0.027, 0.107);
    m.rod(chrome, [0, 0.87, 1.719], [0, 0.934, 1.719], 0.008);
    m.add(new THREE.TorusGeometry(0.025, 0.006, 5, 12), chrome, 0, 0.927, 1.719);
    if (!ultra) {
        for (const x of [-0.30, 0.24]) m.rod(ink, [x - 0.2, 0.935, 0.881], [x + 0.2, 0.966, 0.865], 0.009);
    }
}

export function buildCoachwork(g, mats, ultra) {
    const body = new THREE.Mesh(bodyShell(ultra), mats.yellowMat);
    const cab = new THREE.Mesh(cabinShell(), mats.yellowMat);
    for (const part of [body, cab]) {
        part.castShadow = true;
        part.receiveShadow = true;
        g.add(part);
    }
    const m = new DaylightCraft();
    windows(g, mats.glassMat, m, ultra);
    runningGear(g, mats, m, ultra);
    panelsAndMirrors(g, mats, m, ultra);
    brightwork(g, m, ultra);
    m.finish(g, 'showa_coachwork', { roughness: 0.37, metalness: 0.39 });
}
