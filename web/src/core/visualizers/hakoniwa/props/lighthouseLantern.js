/* 圆锥铆接铁塔。以塔脚石台为原点，窗框、竖缝、铆钉共用同一母线；
 * 玻璃室内只有光学转盘转动，廊栏、透光窗和接地针都留在外壳上。 */
import { THREE } from '../threeRef.js';
import { MarineParts, TAU, brass, cream, iron, red, verdigris, sequence } from '../assets/lighthouseCraft.js';

const radiusAt = y => 1.052 - 0.107 * y;
const lampY = 4.913;
const stripeLo = 1.47, stripeHi = 2.59;

// Procedural enamel, capillary rust under each steel collar and salt pits.
// The same relief is shared by the base colour and the shallow normal perturbation.
function enamel(ultra) {
    const size = ultra ? 512 : 256;
    const pixels = new Uint8Array(size * size * 4);
    const random = sequence(390);
    const streaks = Array.from({ length: size }, () => random());
    for (let row = 0; row < size; row++) {
        const y = 0.16 + (row + 0.5) * 3.56 / size;
        const stripe = y >= stripeLo && y <= stripeHi;
        const seam = (y < stripeLo ? stripeLo : y < stripeHi ? stripeHi : 3.72) - y;
        for (let x = 0; x < size; x++) {
            const i = (row * size + x) * 4;
            const grain = random(), drip = streaks[x];
            const c = stripe ? [210, 58, 35] : [243, 230, 202];
            const rust = Math.max(0, 1 - seam / (0.08 + 0.36 * drip ** 8)) * (0.4 + drip * 0.6);
            const salt = grain > 0.984 ? 48 * drip : 0;
            const patina = 0.92 + grain * 0.065 + drip * 0.028 - rust * 0.26;
            pixels[i] = Math.min(255, c[0] * patina + salt);
            pixels[i + 1] = Math.min(255, c[1] * patina * (1 - 0.24 * rust) + salt);
            pixels[i + 2] = Math.min(255, c[2] * patina * (1 - 0.34 * rust) + salt);
            pixels[i + 3] = 255;
        }
    }
    const map = new THREE.DataTexture(pixels, size, size);
    map.colorSpace = THREE.SRGBColorSpace;
    map.generateMipmaps = true;
    map.magFilter = THREE.LinearFilter;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.wrapS = THREE.RepeatWrapping;
    map.anisotropy = 2;
    map.needsUpdate = true;
    return map;
}

function shell(root, b, metal, windows, ultra) {
    const sides = ultra ? 64 : 40;
    const map = enamel(ultra);
    const g = new THREE.CylinderGeometry(radiusAt(3.72), radiusAt(0.16), 3.56, sides, 1, true);
    const wall = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map, bumpMap: map,
        bumpScale: 0.011, color: 0xffffff, roughness: 0.64, metalness: 0.09 }));
    wall.position.y = 1.94;
    wall.name = 'lighthouse_salt_enamel';
    wall.castShadow = wall.receiveShadow = true;
    root.add(wall);
    const footing = [
        [-0.025, 1.134, 0x373740], [0.082, 1.134, 0x6a6a6b], [0.112, 1.098, 0x95816e],
        [0.195, 1.098, 0x635c59], [0.21, 1.056, 0xc6a375], [0.24, 1.039, 0x988872],
    ];
    b.turned(0, 0, 0, footing, sides);
    const rivet = new THREE.IcosahedronGeometry(1);
    for (const y of [0.29, stripeLo, stripeHi, 3.56]) {
        const r = radiusAt(y);
        const tint = y === 0.29 ? iron : y === 3.56 ? cream : 0xa6372b;
        metal.turned(0, y, 0, [[-0.041, r, tint], [-0.034, r + 0.022, tint],
            [0.013, r + 0.016, tint], [0.022, r - 0.004, tint]], sides);
        const n = ultra ? 52 : 28;
        for (let i = 0; i < n; i++) {
            const a = TAU * i / n;
            metal.add(rivet, 0xb89262, (r + 0.019) * Math.sin(a), y - 0.012, (r + 0.019) * Math.cos(a),
                0.016, 0.016, 0.016);
        }
    }
    for (let i = 0; i < 10; i++) {
        const yaw = (i + 0.5) * TAU / 10;
        metal.local([0, 0, 0, yaw], m => {
            for (const [low, high, tint] of [[0.25, stripeLo, 0xe6cdab], [stripeLo, stripeHi, 0xa5311d],
                [stripeHi, 3.53, 0xe6cdab]]) {
                m.rod(tint, 0.009, [0, low, radiusAt(low)], [0, high, radiusAt(high)]);
                if (ultra) {
                    for (let y = low + 0.125; y < high - 0.07; y += 0.18) {
                        m.add(rivet, 0xa99070, 0, y, radiusAt(y) + 0.009, 0.014, 0.014, 0.014);
                    }
                }
            }
        });
    }
    // Oil house door and the lantern stair's staggered scuttles.
    b.slab(iron, 0, 0.642, 1.009, 0.564, 1.129, 0.164);
    b.rim(cream, 0, 0.665, 1.1, 0.526, 1.07, 0.038, 0.046);
    b.box(verdigris, 0, 0.645, 1.106, 0.431, 0.992, 0.025);
    for (const y of [0.385, 0.694]) b.rim(0x205156, 0, y, 1.131, 0.35, 0.242, 0.02, 0.025);
    metal.stud(brass, 0.16, 0.59, 1.15, 0.022, 0.057, 'z');
    for (const y of [0.27, 0.89]) metal.box(iron, -0.199, y, 1.134, 0.113, 0.026, 0.02);
    metal.hoop(brass, 0, 0.98, 1.132, 0.105, 0.016, 18, true);
    windows.stud(0xffb853, 0, 0.98, 1.127, 0.102, 0.011, 'z');
    b.slab(0x565568, 0, 0.071, 1.175, 0.63, 0.149, 0.24);
    b.slab(0x858178, 0, 0.036, 1.366, 0.696, 0.077, 0.17);
    for (const [a, y] of [[-1.8, 0.82], [-0.56, 1.96], [0.41, 2.995], [1.8, 1.93], [3.16, 2.974]]) {
        const r = radiusAt(y);
        metal.local([0, 0, 0, a], m => {
            m.stud(iron, 0, y, r, 0.189, 0.084, 'z');
            m.hoop(brass, 0, y, r + 0.056, 0.153, 0.024, 20, true);
            m.rod(iron, 0.012, [-0.144, y, r + 0.072], [0.144, y, r + 0.072]);
            m.rod(iron, 0.012, [0, y - 0.14, r + 0.072], [0, y + 0.14, r + 0.072]);
        });
        windows.local([0, 0, 0, a], m => m.stud(0xffb14f, 0, y, r + 0.048, 0.144, 0.012, 'z'));
    }
}

function gallery(b, metal, ultra) {
    // Drain lips, faceted cast brackets and the two outside pipe rails.
    b.turned(0, 0, 0, [[3.54, 0.662, iron], [3.58, 0.73, 0x87999e],
        [3.632, 0.75, cream], [3.698, 0.748, 0x304451], [3.873, 1.092, iron],
        [3.884, 1.206, 0x1e2a35], [3.928, 1.24, 0x475863], [3.963, 1.24, brass],
        [4.016, 1.24, iron], [4.029, 1.17, 0x627179], [4.029, 0.013, 0x52636c]], 48);
    for (let i = 0; i < 16; i++) {
        const a = i * TAU / 16;
        metal.local([0, 0, 0, a], m => {
            m.rod(iron, 0.037, [0, 3.34, 0.688], [0, 3.91, 1.156]);
            m.rod(iron, 0.017, [0, 3.62, 0.712], [0, 3.686, 0.972]);
            m.box(iron, 0, 3.37, 0.697, 0.088, 0.144, 0.045);
            m.stud(iron, 0, 4.245, 1.185, 0.019, 0.446);
            m.stud(0x536573, 0, 4.067, 1.185, 0.039, 0.099);
            m.stud(brass, 0, 4.457, 1.185, 0.028, 0.061);
            if (ultra) {
                m.stud(brass, 0, 3.946, 1.237, 0.022, 0.024, 'z');
                m.stud(iron, 0, 4.243, 1.185, 0.026, 0.045);
            }
        });
    }
    metal.hoop(iron, 0, 4.243, 0, 1.185, 0.011, 48);
    metal.hoop(0x56616a, 0, 4.456, 0, 1.185, 0.021, 48);
    metal.hoop(0xc6a667, 0, 4.469, 0, 1.185, 0.011, 48);
    b.turned(0, 0, 0, [[4, 0.877, iron], [4.074, 0.878, 0x521e1d], [4.101, 0.854, red],
        [4.291, 0.854, red], [4.332, 0.865, 0x752123], [4.354, 0.888, brass],
        [4.381, 0.879, iron], [4.385, 0.014, 0x322716]], 36);
    // Vertical flutes between the deep-red cast kickboards.
    for (let i = 0; i < 24; i++) {
        const a = i * TAU / 24;
        metal.local([0, 0, 0, a], m => {
            m.box(0xac3124, 0, 4.19, 0.855, 0.018, 0.201, 0.017);
            if (ultra) m.stud(brass, 0, 4.275, 0.867, 0.013, 0.012, 'z');
        });
    }
}

function lanternRoom(root, b, metal, ultra) {
    const panes = new MarineParts();
    const sheen = new MarineParts();
    const count = 12, outer = 0.839;
    const apothem = outer * Math.cos(Math.PI / count), half = outer * Math.sin(Math.PI / count);
    for (let i = 0; i < count; i++) {
        const a = i * TAU / count;
        const frame = [0, 0, 0, a];
        metal.local(frame, m => {
            m.box(iron, -half, lampY, apothem, 0.037, 1.086, 0.037);
            m.box(0x95704d, -half + 0.02, lampY, apothem + 0.004, 0.008, 1.066, 0.017);
            for (const y of [4.428, 5.379]) {
                m.box(iron, 0, y, apothem, half * 2, 0.026, 0.035);
                m.box(brass, -half, y, apothem + 0.008, 0.054, 0.064, 0.049);
            }
            if (ultra) {
                m.stud(brass, -half, lampY, apothem, 0.031, 0.047);
                // Alternating braces on the back half only: the view of the central
                // bull's-eye remains unobstructed from both narrative cameras.
                if (i >= 4 && i <= 8) {
                    m.rod(iron, 0.013, [-half, 4.445, apothem], [half, 5.37, apothem]);
                }
            }
        });
        panes.local(frame, m => m.face(0x9bd4e2, [-half, 4.39, apothem], [half, 4.39, apothem],
            [half, 5.427, apothem], [-half, 5.427, apothem]));
        // Narrow refraction at a bevel, not a bright decal across the full pane.
        sheen.local(frame, m => {
            const x = half - 0.04, z = apothem + 0.004;
            m.face(0xb2d4e4, [x - 0.013, 4.46, z], [x, 4.46, z], [x, 5.36, z], [x - 0.013, 5.36, z]);
            if (ultra) m.face(0xa7ccdd, [-0.181, 5.22, z], [-0.181, 5.209, z], [0.158, 5.34, z], [0.124, 5.34, z]);
        });
    }
    const glass = panes.finish(root, 'storm_glass', { transparent: true, depthWrite: false,
        side: THREE.FrontSide, opacity: 0.135, roughness: 0.085, metalness: 0.16 }, false);
    glass.renderOrder = 3;
    const edges = sheen.finish(root, 'cut_glass', { transparent: true, depthWrite: false, side: THREE.FrontSide,
        opacity: 0.27, roughness: 0.1, metalness: 0.09 }, false);
    edges.renderOrder = 4;

    b.turned(0, 0, 0, [[5.422, 0.004, 0x7e522e], [5.422, 0.858, 0x58371e],
        [5.441, 0.89, brass], [5.495, 0.901, 0x6c2a20], [5.51, 0.923, red],
        [5.556, 0.941, 0x622520], [5.589, 0.979, iron]], 48);
    const crown = [[5.575, 0.974, 0x18424a], [5.602, 0.988, 0x519492], [5.638, 0.94, 0x34726e],
        [5.681, 0.845, verdigris], [5.807, 0.72, 0x367575], [5.935, 0.495, 0x478680],
        [6.006, 0.271, 0x4d9284], [6.047, 0.113, 0x246866]];
    metal.turned(0, 0, 0, crown, 48);
    for (let i = 0; i < 16; i++) {
        const a = TAU * i / 16;
        const path = crown.slice(1).map(([y, r]) => [(r + 0.004) * Math.sin(a), y + 0.004, (r + 0.004) * Math.cos(a)]);
        metal.pipe(i % 4 ? 0x285250 : 0x529684, 0.014, path, 11);
        metal.local([0, 0, 0, a], m => {
            m.box(0x382e21, 0, 5.489, 0.904, 0.15, 0.047, 0.015);
            if (ultra) m.box(brass, 0, 5.491, 0.914, 0.159, 0.009, 0.012);
        });
    }
    metal.turned(0, 6.018, 0, [[0, 0.152, iron], [0.037, 0.152, brass],
        [0.06, 0.094, brass], [0.137, 0.09, 0x775338], [0.171, 0.074, brass], [0.19, 0.026, brass]], 18);
    metal.stud(iron, 0, 6.425, 0, 0.017, 0.54);
    metal.add(new THREE.SphereGeometry(0.064, 12, 7), brass, 0, 6.51, 0);
    metal.rod(0xc7b286, 0.012, [-0.356, 6.359, 0], [0.35, 6.359, 0]);
    metal.face(brass, [-0.367, 6.261, 0], [-0.184, 6.313, 0], [-0.184, 6.405, 0], [-0.367, 6.449, 0]);
    metal.face(0xe7bf71, [0.248, 6.287, 0], [0.424, 6.354, 0], [0.424, 6.364, 0], [0.248, 6.432, 0]);
}

function optics(root, ultra) {
    const carrier = new THREE.Group();
    carrier.name = 'lighthouse_fresnel_carriage';
    carrier.position.y = lampY;
    root.add(carrier);
    const mount = new MarineParts(), flame = new MarineParts(), lens = new MarineParts();
    mount.turned(0, -0.531, 0, [
        [0, 0.36, iron], [0.047, 0.371, brass], [0.084, 0.328, 0x694427],
        [0.111, 0.216, brass], [0.17, 0.229, brass], [0.2, 0.323, 0x765639],
    ], 32);
    for (const s of [-1, 1]) {
        mount.hoop(brass, 0, 0.369 * s, 0, 0.383, 0.023, 36);
        mount.hoop(0x794721, 0, 0.34 * s, 0, 0.37, 0.011, 36);
        for (let i = 0; i < 5; i++) {
            const y = s * (0.208 + i * 0.029), r = 0.36 - i * 0.016;
            flame.turned(0, y, 0, [[-0.013, r - 0.018, 0xd34e16], [0, r, 0xffd065], [0.012, r, 0xe8771c]], 28);
        }
    }
    flame.turned(0, 0, 0, [[-0.25, 0.168, 0xe75810], [-0.12, 0.212, 0xff9e34],
        [0, 0.227, 0xffefaa], [0.12, 0.212, 0xffaf38], [0.25, 0.168, 0xe75c15]], 24);
    for (let i = 0; i < 4; i++) {
        const frame = [0, 0, 0, TAU * i / 4];
        mount.local(frame, m => {
            m.stud(brass, -0.27, 0, 0.27, 0.017, 0.774);
            m.hoop(0xb27335, 0, 0, 0.312, 0.25, 0.021, 32, true);
            for (const s of [-1, 1]) m.box(brass, 0, 0.3 * s, 0.312, 0.033, 0.108, 0.024);
        });
        // Stepped annular prisms and plano-convex central eye. The translucent
        // crowns stand proud of their own luminous grooves, including in profile.
        const grooves = ultra ? 7 : 4;
        for (let j = 0; j < grooves; j++) {
            const step = j / (grooves - 1);
            const r = 0.062 + step * 0.162;
            const z = 0.367 - 0.052 * step ** 2;
            lens.local(frame, m => m.hoop(0xffd481, 0, 0, z, r, 0.012, ultra ? 24 : 18, true));
            flame.local(frame, m => m.hoop(j % 2 ? 0xffb934 : 0xffe389, 0, 0, z - 0.01, r - 0.009, 0.007, 20, true));
        }
    }
    mount.finish(carrier, 'lens_cage', { roughness: 0.3, metalness: 0.64 });
    flame.lit(carrier, 'prism_core', 3.25);
    const glass = lens.finish(carrier, 'annular_prisms', { transparent: true, depthWrite: false, opacity: 0.42,
        roughness: 0.09, metalness: 0.14, side: THREE.FrontSide }, false);
    glass.renderOrder = 2;
    return carrier;
}

// The shaft points out to sea, never describes a full circle. A second guard
// in screen space protects the lyrics even if the player turns the model round.
function beam(carrier) {
    const g = new THREE.CylinderGeometry(0.82, 0.158, 5.937, 24, 1, true);
    g.rotateZ(-Math.PI / 2).translate(3.307, 0, 0);
    const m = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { uCentered: { value: 0 } },
        vertexShader: /* glsl */ `
            varying vec4 clip;
            varying vec3 cone;
            varying float rim;
            void main() {
                vec4 p = modelViewMatrix * vec4(position, 1.);
                cone = position;
                rim = max(0., dot(normalize(normalMatrix * normal), normalize(-p.xyz)));
                clip = projectionMatrix * p;
                gl_Position = clip;
            }
        `,
        fragmentShader: /* glsl */ `
            varying vec4 clip;
            varying vec3 cone;
            varying float rim;
            uniform float uCentered;
            void main() {
                vec2 screen = .5 + .5 * clip.xy / clip.w;
                float edge = smoothstep(.46, .575, screen.x);
                float mask = mix(edge, 1. - smoothstep(.48, .58, screen.y), uCentered);
                float falloff = 1. - smoothstep(.68, 6.22, cone.x);
                float radius = .158 + .1115 * (cone.x - .3385);
                float streak = .72 + .28 * pow(max(.0, 1. - abs(cone.y / radius)), 3.);
                float fade = mask * falloff * falloff * rim * rim * streak;
                gl_FragColor = vec4(1.0, .524, .136, .278 * fade);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }
        `,
    });
    const shaft = new THREE.Mesh(g, m);
    shaft.name = 'lighthouse_sheltered_beam';
    shaft.userData.noOutline = shaft.userData.noMerge = true;
    shaft.renderOrder = 6;
    shaft.onBeforeRender = (_renderer, _scene, camera) => {
        const view = camera.view;
        m.uniforms.uCentered.value = view?.enabled && view.offsetY < 0 && view.offsetX === 0 ? 1 : 0;
    };
    carrier.add(shaft);
}

export function buildLantern(root, ultra) {
    const tower = new THREE.Group();
    tower.name = 'lighthouse_tower';
    tower.position.set(1.45, 2, -0.72);
    root.add(tower);
    const b = new MarineParts(), metal = new MarineParts(), windows = new MarineParts();
    shell(tower, b, metal, windows, ultra);
    gallery(b, metal, ultra);
    lanternRoom(tower, b, metal, ultra);
    b.finish(tower, 'gallery', { roughness: 0.55, metalness: 0.22 });
    metal.finish(tower, 'seams_copper_and_rails', { roughness: 0.39, metalness: 0.53 });
    windows.lit(tower, 'scuttles', 1.73);
    const carrier = optics(tower, ultra);
    beam(carrier);
    const beacon = new THREE.PointLight(0xffad56, 1.93, 3.7, 1.76);
    beacon.position.set(0.07, lampY, 0.03);
    tower.add(beacon);
    return { carrier, beacon };
}
