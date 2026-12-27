/* 玄武岩海蚀台、树脂海水剖面和潮间带。一次记录岩脚轮廓，着色器沿
 * 轮廓退潮；泡沫不会绕着某个假想的圆岛打转，也不逐帧重画 Canvas。 */
import { THREE } from '../threeRef.js';
import { MarineParts, TAU, point, brass, iron, sequence } from '../assets/lighthouseCraft.js';

const RX = 7.1, RZ = 5.05;
const headland = [
    [-3.06, 0.88], [-2.66, 1.41], [-1.86, 1.57], [-1.31, 1.82],
    [-0.48, 1.66], [0.08, 1.78], [0.84, 1.78], [1.35, 1.35], [2.04, 1.19],
    [2.71, 1.39], [3.09, 0.94], [3.64, 0.39], [3.48, -0.24], [3.56, -1.02],
    [3.02, -1.36], [2.93, -2.18], [2.2, -2.59], [1.27, -2.61], [0.7, -2.91],
    [-0.37, -2.51], [-0.96, -2.73], [-1.56, -2.36], [-2.16, -1.98],
    [-2.71, -2.02], [-2.95, -1.32], [-3.38, -0.79], [-2.96, -0.21], [-3.25, 0.28],
];

function plinth(root) {
    const edge = new MarineParts();
    const rows = [
        [-0.74, 0.002, iron], [-0.74, 0.952, iron], [-0.71, 0.966, 0x526174],
        [-0.68, 0.979, 0x1a2531], [-0.63, 0.979, 0x162033], [-0.62, 0.978, brass],
        [-0.595, 0.98, brass], [-0.584, 0.979, iron], [-0.56, 0.976, 0x273a4b],
        [-0.49, 0.976, 0x0a1421], [-0.48, 0.992, 0x213344], [-0.456, 1, 0x867557],
        [-0.44, 1, 0xd6ad68], [-0.425, 1, 0x132338], [-0.395, 1, 0x09203a],
        [-0.13, 1, 0x12526b], [-0.035, 1, 0x397980], [-0.01, 1, 0x72aead],
        [0, 0.9995, 0x265870],
    ];
    edge.turned(0, 0, 0, rows, 96);
    const base = edge.finish(root, 'navy_plinth', { roughness: 0.3, metalness: 0.32 }, false);
    base.scale.set(RX, 1, RZ);

    const marks = new MarineParts();
    for (let i = 0; i < 144; i++) {
        const a = i * TAU / 144;
        const x = RX * Math.sin(a), z = RZ * Math.cos(a);
        const height = i % 6 ? 0.046 : 0.103;
        const yaw = Math.atan2(x / (RX * RX), z / (RZ * RZ));
        marks.local([x * 1.0003, -0.39 + height / 2, z * 1.0003, yaw], b => {
            b.box(i % 6 ? 0x55a7af : 0xeadcb5, 0, 0, 0, 0.014, height, 0.009);
        });
    }
    marks.finish(root, 'tide_scale', { roughness: 0.4 }, false);
}

// For a convex stack and the main irregular cliff, one footprint per actual
// waterline edge is enough. The dark interiors are covered by the rock meshes.
function waveAtlas(size, shores) {
    const random = sequence(721);
    const pixels = new Uint8Array(size * size * 4);
    for (let i = 0; i < pixels.length; i += 4) {
        pixels[i] = random() * 256;
        pixels[i + 1] = 255;
        pixels[i + 2] = random() * 256;
        pixels[i + 3] = 255;
    }
    const sx = size / (2 * RX), sz = size / (2 * RZ);
    const reach = 1.25;
    for (const shore of shores) {
        for (let j = 0; j < shore.length; j++) {
            const [ax, az] = shore[j], [bx, bz] = shore[(j + 1) % shore.length];
            const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach + RX) * sx));
            const x1 = Math.min(size, Math.ceil((Math.max(ax, bx) + reach + RX) * sx));
            const z0 = Math.max(0, Math.floor((Math.min(az, bz) - reach + RZ) * sz));
            const z1 = Math.min(size, Math.ceil((Math.max(az, bz) + reach + RZ) * sz));
            const dx = bx - ax, dz = bz - az;
            const inv = 1 / Math.max(dx * dx + dz * dz, 1e-8);
            for (let z = z0; z < z1; z++) {
                const vz = (z + 0.5) / sz - RZ - az;
                for (let x = x0; x < x1; x++) {
                    const vx = (x + 0.5) / sx - RX - ax;
                    const t = Math.max(0, Math.min(1, (vx * dx + vz * dz) * inv));
                    const rx = vx - dx * t, rz = vz - dz * t;
                    const i = (z * size + x) * 4 + 1;
                    pixels[i] = Math.min(pixels[i], Math.sqrt(rx * rx + rz * rz) * 255 / reach);
                }
            }
        }
    }
    const map = new THREE.DataTexture(pixels, size, size);
    map.minFilter = map.magFilter = THREE.LinearFilter;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.needsUpdate = true;
    return map;
}

function sea(root, shores, ultra) {
    const map = waveAtlas(ultra ? 320 : 192, shores);
    const tide = new THREE.ShaderMaterial({
        uniforms: { uShore: { value: map }, uTime: { value: 0 }, uSize: { value: new THREE.Vector2(RX, RZ) } },
        vertexShader: /* glsl */ `
            varying vec2 sea;
            void main() {
                sea = position.xz;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
            }
        `,
        fragmentShader: /* glsl */ `
            varying vec2 sea;
            uniform sampler2D uShore;
            uniform vec2 uSize;
            uniform float uTime;
            void main() {
                vec2 uv = sea / uSize;
                float t = uTime;
                float coast = texture2D(uShore, .5 + .5 * uv).g;
                float n = texture2D(uShore, sea * vec2(.019, .039) + vec2(.006, -.013) * t).r;
                float ripple = texture2D(uShore, sea * vec2(.041, .153) + vec2(-.008, .014) * t).b;
                float glint = texture2D(uShore, sea * vec2(.083, .31) - vec2(.009, .023) * t).r;
                float chop = n * .56 + ripple * .27 + glint * .17;
                float swell = sin(dot(sea, vec2(-2.1, 6.4)) + t * 1.58 + 3.5 * n);
                float fan = sin(11.0 * coast + t * 1.52 + 4. * chop);
                float reach = coast + .18 * (chop - .5) + .065 * swell;
                float wash = 1. - smoothstep(.0, .64, reach);
                float foam = (1. - smoothstep(.035, .16, abs(reach - .21 - .098 * fan))) * (.3 + .7 * ripple);
                foam += (1. - smoothstep(.0, .07, abs(reach - .49 - .08 * fan))) * smoothstep(.38, .75, chop);
                foam += wash * smoothstep(.31, .56, chop) * (.75 + .23 * fan);
                float streak = smoothstep(.75, .92, .73 * chop + .27 * glint + .10 * swell);
                float depth = .24 + .40 * chop + .11 * swell + .37 * wash;
                vec3 color = mix(vec3(.003, .016, .047), vec3(.015, .13, .17), depth * depth);
                color += vec3(.11, .29, .32) * streak;
                color += vec3(.24, .48, .46) * min(1., foam);
                // A broken reflection follows the eye rather than the lens rotation.
                vec2 d = sea - vec2(1.45, -.72);
                vec2 ray = normalize(cameraPosition.xz - vec2(1.45, -.72) + vec2(.0001));
                float r = dot(d, vec2(ray.y, -ray.x)) + (n - .5) * .89;
                float shine = exp(-r * r * 3.) * smoothstep(.53, .74, chop + .17 * swell);
                color += vec3(.51, .235, .056) * shine * smoothstep(.2, 2., dot(d, ray));
                color += vec3(.04, .09, .1) * smoothstep(.96, 1., dot(uv, uv));
                gl_FragColor = vec4(color, 1.);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }
        `,
    });
    // disposeObject3D owns directly referenced textures, not arbitrary uniforms.
    tide.shoreTexture = map;
    const g = new THREE.CircleGeometry(1, 96).rotateX(-Math.PI / 2).scale(RX, 1, RZ);
    const mesh = new THREE.Mesh(g, tide);
    mesh.name = 'lighthouse_breakers';
    mesh.userData.noOutline = mesh.userData.noMerge = true;
    root.add(mesh);
    return tide.uniforms.uTime;
}

const slate = [0x445269, 0x555565, 0x576777, 0x756961, 0x79747a, 0x3c4d5e];
const turf = [0x778043, 0x798555, 0x68754d, 0x8b834e, 0x849662];

// Each stratum has its own face normals and a small fault along the grain.
// The top fans use level vertices so the foundations stay seated.
function basalt(b, ring, levels, random, shores, grassy = false) {
    let previous;
    const n = ring.length;
    const cx = ring.reduce((s, p) => s + p[0], 0) / n;
    const cz = ring.reduce((s, p) => s + p[1], 0) / n;
    const lean = grassy && n > 10 ? 0 : random() * 0.26 - 0.119;
    const tones = ring.map(() => 0.67 + random() * 0.39);
    for (const [y, width, tone, fault] of levels) {
        const row = ring.map(([x, z]) => {
            const widthHere = width + (random() - 0.5) * fault * 0.75;
            return point(cx + (x - cx) * widthHere + y * lean, y + (random() - 0.5) * fault,
                cz + (z - cz) * widthHere);
        });
        if (y === 0) shores.push(row.map(p => [p.x, p.z]));
        if (previous) {
            for (let i = 0; i < n; i++) {
                const j = (i + 1) % n;
                const a = b.vertex(previous[i], tone, tones[i] * 0.63);
                b.vertex(previous[j], tone, tones[i] * 0.86);
                b.vertex(row[j], tone, tones[i]);
                b.vertex(row[i], tone, tones[i] * 0.89);
                b.quad(a, a + 1, a + 2, a + 3);
            }
        }
        previous = row;
    }
    const top = previous.reduce((sum, p) => sum + p.y, 0) / n;
    for (let i = 0; i < n; i++) {
        const tint = grassy ? turf[i % turf.length] : slate[(i + 2) % slate.length];
        const a = b.vertex(previous[i], tint);
        b.vertex(previous[(i + 1) % n], tint);
        b.vertex(point(cx + top * lean, top, cz), tint, 0.76);
        b.indices.push(a, a + 1, a + 2);
    }
}

function cliffs(root, ultra) {
    const rock = new MarineParts();
    const random = sequence(502);
    const shores = [];
    basalt(rock, headland, [
        [-0.05, 1.125, 0x162b39, 0], [0, 1.115, 0x162b39, 0],
        [0.16, 1.092, 0x244557, 0.1], [0.66, 1.045, 0x454359, 0.18],
        [0.82, 1.08, 0x776c61, 0.12], [1.41, 1.01, 0x465364, 0.21],
        [1.51, 0.982, 0x998873, 0.12], [1.83, 1.015, 0x72655c, 0.13],
        [1.94, 1, 0x624f3d, 0.069], [2, 1, 0x8c934d, 0],
    ], random, shores, true);
    function stack(x, z, w, d, h, moss = false) {
        const n = 5 + Math.floor(random() * 3);
        const ring = Array.from({ length: n }, (_, i) => {
            const a = (i + random() * 0.35) * TAU / n;
            return [x + w * Math.sin(a), z + d * Math.cos(a)];
        });
        const tint = slate[Math.floor(random() * slate.length)];
        const vein = 0x645d59;
        const profile = [
            [-0.04, 1.062, iron, 0], [0, 1, 0x273447, 0],
            [h * 0.18, 0.971, 0x263c49, h * 0.085],
            [h * 0.28, 0.916, 0x47606a, h * 0.087],
        ];
        if (h > 0.49 && Math.sin(12 * x + 3 * z) > 0.15) {
            const line = 0.361 + 0.22 * random();
            profile.push([h * (line - 0.039), 0.914, tint, h * 0.045],
                [h * line, 0.856, vein, h * 0.025],
                [h * (line + 0.051), 0.904, 0x39373b, h * 0.04]);
        }
        profile.push([h * 0.723, 0.785, tint, h * 0.087],
            [h * 0.84, 0.728, moss ? 0x5b5e38 : tint, h * 0.115],
            [h, 0.48 + random() * 0.172, moss ? 0x727643 : 0x6f757a, h * 0.209]);
        basalt(rock, ring, profile, random, shores, moss);
    }
    for (let i = 0; i < headland.length; i++) {
        const [x, z] = headland[i];
        if (z > 1.6 && x > -0.5 && x < 1.25) continue; // descent to the pier
        stack(1.068 * x, 1.085 * z, 0.42 + random() * 0.37, 0.44 + random() * 0.26,
            0.63 + 1.225 * random(), i % 4 === 1);
        if (ultra) stack(1.18 * x, 1.3 * z, 0.32, 0.36, random() * 0.52 + 0.15);
    }
    const stacks = [
        [-5.35, -0.26, 0.76, 0.74, 1.22], [-4.73, 0.27, 0.55, 0.46, 0.69],
        [-5.57, 0.56, 0.4, 0.5, 0.51], [-4.72, -0.65, 0.39, 0.36, 0.34],
        [-3.78, 2.32, 0.64, 0.38, 0.59], [-4.05, 2.64, 0.38, 0.31, 0.26],
        [4.69, -1.5, 0.48, 0.48, 1.13], [5.12, -1.32, 0.52, 0.38, 0.59],
        [5.34, -0.92, 0.32, 0.32, 0.36], [3.4, 2.32, 0.52, 0.47, 0.29],
        [3.91, 2.13, 0.34, 0.32, 0.46], [2.96, 2.73, 0.47, 0.29, 0.18],
        [-2.57, -3.46, 0.55, 0.54, 0.5], [0.34, -3.6, 0.58, 0.38, 0.46],
    ];
    for (const [x, z, w, d, h] of stacks) stack(x, z, w, d, h);

    // A finer talus apron breaks the repeated silhouette of the columns.
    const grit = new THREE.IcosahedronGeometry(1);
    const count = ultra ? 128 : 47;
    for (let i = 0; i < count; i++) {
        const a = TAU * (i + 0.6 * random()) / count;
        const x = 4.14 * Math.sin(a) + (random() - 0.5) * 0.59;
        const z = 2.69 * Math.cos(a) - 0.37 + (random() - 0.5) * 0.67;
        if (Math.abs(x - 0.45) < 0.68 && z > 0) continue;
        const w = 0.064 + 0.218 * random();
        rock.add(grit, slate[i % slate.length], x, 0.084 * random() - 0.025, z,
            w * (0.78 + random()), w * (0.29 + 0.78 * random()), w);
    }
    rock.finish(root, 'jointed_basalt', { roughness: 0.79, metalness: 0.05 });
    return shores;
}

function coastalGarden(root, ultra) {
    const leaves = new MarineParts(), fence = new MarineParts();
    const random = sequence(3017);
    const bud = new THREE.IcosahedronGeometry(1);
    const shingle = new THREE.DodecahedronGeometry(1);
    const tufts = ultra ? 21 : 11;
    for (let i = 0; i < headland.length; i++) {
        const [x1, z1] = headland[i];
        const [x2, z2] = headland[(i + 1) % headland.length];
        if (i === 5) continue;
        for (let j = 0; j < tufts; j++) {
            const u = random();
            const margin = 0.78 + 0.165 * random();
            const x = (x1 + u * (x2 - x1)) * margin;
            const z = (z1 + u * (z2 - z1)) * margin;
            if ((z > 0.82 && x > -0.7 && x < 1.83) ||
                (x > -2.47 && x < 0.21 && z > -0.98 && z < 0.98)) continue;
            const height = 0.14 * random() + 0.078;
            for (let blade = 0; blade < 5; blade++) {
                const a = TAU * random(), dx = Math.sin(a), dz = Math.cos(a);
                const w = 0.008 + random() * 0.014, h = height * (0.45 + 0.6 * random());
                const tint = turf[(j + blade) % turf.length];
                const k = leaves.vertex(point(x - w * dx, 1.986, z + w * dz), tint, 0.39);
                leaves.vertex(point(x + w * dx, 1.986, z - w * dz), tint, 0.57);
                leaves.vertex(point(x + h * dz * 0.6 + 0.045, 2 + h, z + h * dx * 0.6), 0xd0c070);
                leaves.indices.push(k, k + 1, k + 2);
            }
            if (j % 6 === 0) {
                leaves.rod(0x70803b, 0.006, [x, 1.995, z], [x + 0.064, 2.04 + height, z]);
                const flower = j % 4 ? 0xe58b87 : 0xffdaa4;
                leaves.add(bud, flower, x + 0.064, 2.04 + height, z, 0.038, 0.035, 0.038);
                if (ultra) {
                    for (let k = 0; k < 5; k++) {
                        const a = k * TAU / 5;
                        leaves.add(bud, k % 2 ? 0xffceb2 : flower, x + 0.064 + Math.sin(a) * 0.031,
                            2.054 + height, z + Math.cos(a) * 0.031, 0.019, 0.018, 0.019);
                    }
                }
            }
            if (j % 7 === 1) leaves.add(shingle, slate[i % slate.length], x, 1.992, z, 0.13, 0.063, 0.08);
        }
    }
    for (const [first, last] of [[0, 4], [7, 13], [17, 26]]) {
        let prev;
        for (let i = first; i <= last; i++) {
            const x = headland[i][0] * 0.942, z = headland[i][1] * 0.91;
            fence.box(0x443838, x, 2.189, z, 0.053, 0.393, 0.053);
            fence.box(0xbfa66b, x, 2.386, z, 0.064, 0.022, 0.064);
            if (prev) {
                for (const h of [2.17, 2.33]) {
                    fence.pipe(0xb6a07d, 0.011, [[prev.x, h, prev.z],
                        [(prev.x + x) / 2, h - 0.065, (prev.z + z) / 2], [x, h, z]], 5);
                }
            }
            prev = { x, z };
        }
    }
    leaves.finish(root, 'sea_thrift', { metalness: 0, roughness: 0.85 }, false);
    fence.finish(root, 'rope_fence', { roughness: 0.65 });
}

export function buildHeadland(root, ultra) {
    plinth(root);
    const shores = cliffs(root, ultra);
    coastalGarden(root, ultra);
    return sea(root, shores, ultra);
}
