/* Midnight station: parallax tunnel depth, ironwork, ceramic bands and furniture.
 * All dimensions in metres. One surface batch + one sheet of original prints.
 */
import { THREE } from '../threeRef.js';
import { CraftBatch, PrintSheet, RIGHT, pressedBox } from './nightstopSubwayCraft.js';

const BLACK = 0x18222f, IRON = 0x394959, INOX = 0x9aaaba, WHITE = 0xd4d9d3;
const GREY_TILE = 0x938f81, GOLD = 0xd89a34, GLAZE = 0x235366, TILE = 0xc1b294;

/** The platform box uses the same 12.28 × 5.80 m plan as the furniture.
 * Work on our own canvas, never the cached source. Seams, inlaid brass and
 * scuffed glazed tiles share the existing albedo/height/roughness samplers. */
export function finishSubwayPlatform(textures, width) {
    if (textures.map.userData.stationInlay) return;
    for (const key of ['map', 'bumpMap', 'roughnessMap']) {
        const texture = textures[key];
        const source = texture.image;
        const canvas = document.createElement('canvas');
        canvas.width = source.width;
        canvas.height = source.height;
        const c = canvas.getContext('2d');
        c.drawImage(source, 0, 0);
        const sx = canvas.width / width, sz = canvas.height / 5.8;
        c.setTransform(sx, 0, 0, sz, canvas.width / 2, sz * 4.84);
        const color = key === 'map', relief = key === 'bumpMap';
        const paint = (ink, height, grain) => { c.fillStyle = color ? ink : relief ? height : grain; };
        const w = width / 16, h = 5.8 / 8, left = -width / 2;
        // A four-by-two pour is saw-cut into smaller aggregate flags.
        for (let row = 0; row < 8; row++) {
            for (let col = 0; col < 16; col++) {
                const seed = (row * 71 + col * 13 + row * col * 19) % 23;
                const x = left + col * w, z = -4.84 + row * h;
                c.globalAlpha = 0.015 + (seed % 6) * 0.011;
                paint(seed < 13 ? '#20303c' : '#d6c39c', '#878787', seed < 10 ? '#cccccc' : '#444444');
                c.fillRect(x, z, w, h);
                c.globalAlpha = 0.44;
                paint('#1e2427', '#4c4c4c', '#aaaaaa');
                if (col % 4) c.fillRect(x - 0.006, z, 0.012, h);
                if (row % 4) c.fillRect(x, z - 0.005, w, 0.01);
                c.globalAlpha = 0.19;
                paint('#e4dbca', '#9d9d9d', '#646464');
                c.fillRect(x + 0.007, z + 0.007, w - 0.019, 0.007);
                c.fillRect(x + 0.007, z + 0.007, 0.008, h - 0.02);
            }
        }
        // Two bands of glazed mosaic correspond to the wall skirting. The
        // safety edge and the wayfinding glyphs remain completely separate.
        for (const z of [0.348, -3.89]) {
            c.globalAlpha = 0.88;
            paint('#182d36', '#626262', '#969696');
            c.fillRect(left, z - 0.058, width, 0.116);
            for (let j = 0; j < 96; j++) {
                const x = left + j * width / 96;
                paint(j % 6 ? '#285566' : '#ad9058', '#898989', '#555555');
                c.fillRect(x, z - 0.032, width / 96 - 0.01, 0.064);
            }
            paint('#b59c72', '#969696', '#525252');
            for (const side of [-1, 1]) c.fillRect(left, z + side * 0.047 - 0.005, width, 0.01);
        }
        c.globalAlpha = 1;
        if (color) {
            // Short-range ambient contact persists when dynamic shadows are
            // disabled. Map coordinates correspond to the foot centres.
            const contact = (x, z, rx, rz) => {
                c.save();
                c.translate(x, z);
                c.scale(rx, rz);
                const shade = c.createRadialGradient(0, 0, 0.2, 0, 0, 1);
                shade.addColorStop(0, 'rgba(9,14,19,0.72)');
                shade.addColorStop(0.6, 'rgba(21,20,17,0.32)');
                shade.addColorStop(1, 'rgba(21,20,17,0)');
                c.fillStyle = shade;
                c.fillRect(-1, -1, 2, 2);
                c.restore();
            };
            for (const x of [-4.2, 0.2]) contact(x, 0.18, 0.51, 0.46);
            for (let i = 0; i < 4; i++) contact(3.48 + i * 0.66, -1.78, 0.298, 0.701);
            for (const x of [5.62, 6.30]) contact(x, -1.78, 0.16, 0.15);
            for (const z of [-4.70, -2.34]) contact(-3.715, z, 0.38, 0.35);
            contact(2.74, -1.78, 0.91, 0.91);
            contact(-4.76, -0.65, 0.41, 0.41);
            contact(2.42, -4.48, 0.41, 0.41);
            contact(3.59, -4.58, 1.33, 0.67);
        }
        texture.image = canvas;
        texture.needsUpdate = true;
    }
    textures.map.userData.stationInlay = true;
}

/** A box with five steel faces and one print otherwise costs six draws per
 * pass. Preserve the UVs, winding and real face materials. Only concatenate
 * triangle lists for non-shared, opaque boxes before they reach the renderer. */
function compactStationFaces(root) {
    const owners = new Map();
    root.traverse(mesh => {
        if (!mesh.isMesh || !mesh.geometry.index || mesh.geometry.groups.length !== 6) return;
        owners.set(mesh.geometry, owners.has(mesh.geometry) ? null : mesh);
    });
    for (const [geometry, mesh] of owners) {
        if (!mesh || !Array.isArray(mesh.material) || mesh.material.some(m => m.transparent)) continue;
        const faces = new Map();
        const indices = geometry.index.array;
        for (const { start, count, materialIndex } of geometry.groups) {
            const material = mesh.material[materialIndex];
            if (!faces.has(material)) faces.set(material, []);
            faces.get(material).push(...indices.subarray(start, start + count));
        }
        if (faces.size === 6) continue;
        geometry.clearGroups();
        mesh.material = [];
        let offset = 0;
        for (const [material, list] of faces) {
            indices.set(list, offset);
            geometry.addGroup(offset, list.length, mesh.material.length);
            mesh.material.push(material);
            offset += list.length;
        }
        if (faces.size === 1) mesh.material = mesh.material[0];
    }
}

/** Continue only rays entering the tunnel aperture. Intersect the vault in
 * metres, not in texture space: the rail heads, sleepers and utility lines
 * align as the player orbits, without rendering anything beyond the case. */
export function subwayTunnel(railTop) {
    return new THREE.ShaderMaterial({
        uniforms: { uRail: { value: railTop } },
        vertexShader: /* glsl */ `
            varying vec3 mouth;
            void main() {
                vec4 p = modelMatrix * vec4(position, 1.0);
                mouth = p.xyz;
                gl_Position = projectionMatrix * viewMatrix * p;
            }
        `,
        fragmentShader: /* glsl */ `
            varying vec3 mouth;
            uniform float uRail;
            float stripe(float delta, float width) {
                float a = max(0.0005, fwidth(delta) * 0.57);
                return 1.0 - smoothstep(width - a, width + a, abs(delta));
            }
            void main() {
                vec3 ray = normalize(mouth - cameraPosition);
                // Distances to the four interior walls of the bore.
                float ty = (ray.y > 0.0 ? 4.24 - mouth.y : mouth.y) / max(0.00001, abs(ray.y));
                float tz = (ray.z > 0.0 ? 4.64 - mouth.z : mouth.z - 1.06) / max(0.00001, abs(ray.z));
                vec3 p = mouth + ray * min(ty, tz);
                float depth = max(0.0, mouth.x - p.x);
                float fade = exp(-0.126 * depth);
                float phase = abs(mod(depth + 1.15, 2.3) - 1.15);
                float rib = stripe(phase, 0.086);
                float tray = stripe(p.y - 0.53, 0.06) + stripe(p.y - 0.74, 0.033);
                float joint = stripe(abs(mod(depth, 0.5) - 0.25), 0.112);
                float wall = step(tz, ty);
                float floorMask = (1.0 - wall) * step(ray.y, 0.0);
                vec3 steel = vec3(0.027, 0.046, 0.081);
                vec3 color = steel * (0.15 + 0.21 * rib + wall * tray * 0.68);
                color = mix(color, vec3(0.026, 0.026, 0.031) * (0.11 + 0.55 * joint), floorMask);
                // Secondary intersection at rail-head height. No line escapes
                // through the sidewall or jumps above the horizon.
                float tr = (mouth.y - uRail) / max(0.00001, -ray.y);
                vec3 q = mouth + ray * tr;
                float visible = step(tr, tz) * step(0.0, tr) * step(ray.y, -0.00001);
                float gap = abs(abs(q.z - 2.65) - 0.73);
                float tread = stripe(gap, 0.029);
                color += visible * vec3(0.15, 0.184, 0.22) * tread;
                // Pool of light beside each bay, with subtle warm/cool falloff.
                vec2 lamp = vec2(mod(depth, 2.3) - 1.15, p.y - 3.22);
                float pool = exp(-1.32 * length(lamp * vec2(1.18, 0.85)));
                float fixture = stripe(lamp.x, 0.222) * stripe(lamp.y, 0.091);
                float diffuser = stripe(lamp.x, 0.184) * stripe(lamp.y, 0.041);
                float ties = stripe(abs(lamp.x) - 0.117, 0.008);
                // Blue steel webs, ceramic courses and a pair of high-level
                // service pipes in the lamp pools. Soften subpixel detail as
                // it recedes to avoid a strobing grate when the lens moves.
                float nearField = 1.0 - smoothstep(2.5, 11.0, depth);
                float seam = stripe(mod(p.y, 0.31) - 0.155, 0.009);
                float sleeve = stripe(phase - 0.079, 0.018);
                float pipes = stripe(abs(p.y - 2.49) - 0.074, 0.031);
                float pipeLip = stripe(abs(p.y - 2.501) - 0.074, 0.009);
                color += wall * vec3(0.064, 0.084, 0.105) * (0.16 + 0.48 * sleeve - 0.10 * seam * nearField);
                color += wall * vec3(1.0, 0.63, 0.29) * (0.129 * pool + 0.10 * fixture + 0.91 * diffuser * (1.0 - 0.83 * ties * nearField));
                color = mix(color, vec3(0.13, 0.069, 0.04) * (0.4 + pool + pipeLip), wall * pipes * (1.0 - rib) * nearField);
                color += wall * vec3(0.31, 0.023, 0.009) * stripe(p.y - 1.84, 0.04) * rib;
                gl_FragColor = vec4(color * fade + vec3(0.0004, 0.0009, 0.0021), 1.0);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }
        `,
    });
}

function stationPrints() {
    const ink = new PrintSheet();
    const letter = (c, str, y, font, color) => {
        c.fillStyle = color;
        c.font = 'bold ' + font + 'px Arial';
        c.fillText(str, 128, y, 216);
    };
    // Three matching screenprints for the end wall. No external images or fonts.
    for (let n = 0; n < 3; n++) {
        ink.design(n, ['#133c54', '#c45938', '#257e86'][n], c => {
            const stock = '#f2dcae';
            c.fillStyle = stock;
            c.beginPath();
            c.arc(78 + n * 44, 109 - n * 23, 67 - n * 9, 0, 2 * Math.PI);
            c.fill();
            c.fillStyle = '#152c3e';
            if (!n) {
                for (let i = 0; i < 12; i++) {
                    const h = 39 + 19 * i % 81;
                    c.fillRect(i * 22, 202 - h, 23, h);
                    if (i % 3 === 0) c.fillRect(i * 22 + 8, 182 - h, 4, 26);
                    c.fillStyle = '#e1ad52';
                    for (let j = 0; j < 4; j++) c.fillRect(8 + i * 22, 211 - h + j * 10, 5, 4);
                    c.fillStyle = '#152c3e';
                }
            } else if (n === 1) {
                // Art-deco express entering the light, not a second skyline.
                c.beginPath();
                c.moveTo(-8, 186);
                c.lineTo(107, 109);
                c.lineTo(154, 109);
                c.lineTo(266, 184);
                c.lineTo(266, 209);
                c.lineTo(-8, 209);
                c.fill();
                c.fillRect(81, 103, 94, 68);
                c.beginPath();
                c.ellipse(128, 103, 47, 20, 0, 0, Math.PI * 2);
                c.fill();
                c.fillStyle = stock;
                for (const side of [-1, 1]) {
                    c.fillRect(114 + side * 19, 105, 29, 24);
                    c.beginPath();
                    c.arc(128 + side * 30, 147, 7, 0, Math.PI * 2);
                    c.fill();
                    c.beginPath();
                    c.moveTo(128 + side * 29, 160);
                    c.lineTo(128 + side * 80, 192);
                    c.lineTo(128 + side * 54, 192);
                    c.fill();
                    for (let j = 0; j < 3; j++) {
                        c.fillRect(122 + side * (64 + j * 19), 134 + j * 13, 11, 16);
                    }
                }
                c.fillStyle = '#152c3e';
            } else {
                // A steel span in silhouette, with a rippled river below.
                for (const x of [45, 178]) {
                    c.fillRect(x, 53, 11, 121);
                    c.fillRect(x + 22, 53, 11, 121);
                    c.fillRect(x - 4, 64, 41, 11);
                    c.fillRect(x, 90, 32, 8);
                }
                c.strokeStyle = c.fillStyle;
                c.lineWidth = 5;
                c.beginPath();
                c.moveTo(0, 109);
                c.lineTo(49, 61);
                c.quadraticCurveTo(123, 180, 205, 61);
                c.lineTo(256, 96);
                c.stroke();
                c.fillRect(0, 138, 256, 13);
                for (let j = 0; j < 16; j++) {
                    c.fillRect(53 * j % 227, 164 + 11 * j % 39, 27 + 5 * j % 22, 4);
                }
            }
            c.fillRect(0, 195, 256, 64);
            letter(c, ['BROADWAY', 'MIDNIGHT', 'UNION SQ'][n], 221, 31, stock);
        });
    }
    ink.design(3, '#1d3643', c => {
        c.strokeStyle = '#c7bd98';
        c.lineWidth = 7;
        c.strokeRect(15, 15, 226, 226);
        letter(c, '14', 120, 157, '#eddba6');
        letter(c, 'STREET', 211, 26, '#f6e6bf');
    });
    ink.design(4, '#16232e', c => {
        letter(c, 'EMPLOYEES', 77, 39, '#f2eee5');
        letter(c, 'ONLY', 170, 68, '#f2eee5');
    });
    ink.design(5, '#b2362c', c => {
        letter(c, 'FIRE', 128, 85, '#fff5ea');
    });
    ink.design(6, '#0c433e', c => {
        letter(c, 'EXIT', 127, 78, '#edfff7');
        c.fillStyle = '#edfff7';
        c.fillRect(47, 193, 161, 9);
    });
    ink.design(7, '#242f40', c => {
        letter(c, 'LITTER', 103, 48, '#f1ecdb');
        letter(c, 'ONLY', 167, 49, '#f1ecdb');
    });
    ink.design(8, '#244855', c => {
        c.fillStyle = '#f5c14c';
        c.beginPath();
        c.arc(128, 128, 106, 0, 2 * Math.PI);
        c.fill();
        letter(c, 'Q', 136, 167, '#202b38');
    });
    ink.design(9, '#232f39', c => {
        c.fillStyle = '#e7edf3';
        c.fillRect(111, 83, 34, 132);
        c.beginPath();
        c.moveTo(128, 31);
        c.lineTo(216, 115);
        c.lineTo(40, 115);
        c.fill();
    });
    // Brass inspection plates fit between the flanges of the uprights.
    for (let n = 0; n < 2; n++) {
        ink.design(10 + n, '#1f3441', c => {
            c.strokeStyle = '#dfbc72';
            c.lineWidth = 6;
            c.strokeRect(13, 14, 230, 228);
            letter(c, '14 ST', 52, 38, '#ffe9bc');
            letter(c, n ? 'B2' : 'B1', 127, 96, '#f5d290');
            letter(c, 'UNION SQ', 204, 30, '#ffdfac');
        });
    }
    ink.design(12, '#123c43', c => {
        c.lineCap = 'round';
        c.strokeStyle = '#85ffce';
        c.lineWidth = 15;
        for (const r of [39, 82, 125]) {
            c.beginPath();
            c.arc(69, 128, r, -0.76, 0.76);
            c.stroke();
        }
        c.fillStyle = '#85ffce';
        c.beginPath();
        c.arc(68, 128, 12, 0, Math.PI * 2);
        c.fill();
    });
    ink.design(13, '#2f3d49', c => {
        c.fillStyle = '#dda645';
        c.fillRect(0, 4, 256, 44);
        letter(c, 'TRANSIT', 86, 42, '#f2ecda');
        letter(c, 'SERVICE', 141, 43, '#f2ecda');
        letter(c, '14 / Q', 204, 39, '#f2ecda');
    });
    ink.design(14, '#e1d3ad', c => {
        c.fillStyle = '#983628';
        c.fillRect(0, 0, 256, 89);
        letter(c, 'CAUTION', 48, 41, '#fff9e7');
        letter(c, 'STAIRS', 124, 48, '#283643');
        letter(c, 'USE RAIL', 194, 41, '#283643');
    });
    ink.design(15, '#223e51', c => {
        c.strokeStyle = '#e4b85b';
        c.lineWidth = 8;
        c.strokeRect(15, 15, 226, 226);
        letter(c, '14 ST', 82, 65, '#f6ecd7');
        letter(c, 'NORTH', 175, 55, '#f6ecd7');
    });
    return ink;
}

function endWall(b, p, ultra) {
    for (const [y, h, c] of [[1.247, 0.17, GLAZE], [1.36, 0.024, TILE], [4.246, 0.086, GLAZE],
        [4.306, 0.026, GOLD], [5.03, 0.068, IRON], [5.22, 0.044, TILE]]) {
        b.box(c, -6.124, y, -1.893, 0.044, h, 5.86);
        const low = y < 4;
        b.box(c, low ? -0.956 : 0.15, y, -4.826, low ? 10.32 : 12.54, h, 0.039);
    }
    b.local([-6.109, 0, -1.34, RIGHT], b => {
        b.box(GREY_TILE, 0, 2.462, 0, 3.33, 1.46, 0.054);
        b.rim(IRON, 0, 2.462, 0.039, 3.42, 1.53, 0.045, 0.088);
        for (const x of [-1.09, 0, 1.09]) {
            b.rim(BLACK, x, 2.46, 0.068, 1.058, 1.368, 0.028, 0.06);
            b.box(WHITE, x, 3.197, 0.088, 0.952, 0.022, 0.03);
        }
    });
    for (let n = 0; n < 3; n++) p.place(n, null, -6.041, 2.46, -0.25 - 1.09 * n, 1.009, 1.319, RIGHT);
    b.box(IRON, -6.101, 2.539, -3.819, 0.093, 0.918, 0.918);
    p.place(3, null, -6.052, 2.539, -3.819, 0.851, 0.851, RIGHT);
    // Windowed back wall / ticket hall and fire service fixtures.
    for (const x of [-4.72, 2.48]) {
        b.rim(TILE, x, 3.74, -4.795, 1.926, 0.589, 0.023, 0.047);
        for (const s of [-1, 1]) b.box(GLAZE, x + 0.947 * s, 3.74, -4.769, 0.039, 0.222, 0.026);
    }
    for (const x of [0.9, 2]) {
        b.rim(INOX, x, 2.6, -4.764, 0.948, 0.662, 0.021, 0.038);
        b.box(BLACK, x, 2.234, -4.757, 0.98, 0.032, 0.081);
    }
    b.rim(INOX, -3.26, 2.72, -4.739, 0.992, 1.246, 0.024, 0.034);
    b.box(BLACK, -3.26, 3.417, -4.702, 1.1, 0.071, 0.198);
    b.box(WHITE, -3.26, 3.387, -4.678, 0.964, 0.019, 0.113);
    b.rim(IRON, -4.52, 2.23, -4.744, 0.946, 2.155, 0.028, 0.084);
    b.rim(INOX, -4.52, 2.696, -4.742, 0.518, 0.234, 0.014, 0.023);
    p.place(4, null, -4.52, 2.696, -4.741, 0.499, 0.213);
    for (let i = 0; i < 6; i++) b.box(BLACK, -4.52, 1.676 + i * 0.044, -4.752, 0.54, 0.021, 0.039);
    for (const y of [1.528, 2.242, 2.983]) b.stud(INOX, -4.96, y, -4.712, 0.026, 0.116);
    b.stud(INOX, -4.20, 2.128, -4.745, 0.034, 0.057, 'z');
    p.place(5, null, -5.34, 2.745, -4.678, 0.244, 0.086);
    for (const y of [1.42, 2.08, 3.045, 4.58]) {
        b.stud(0x862c26, -5.78, y, -4.74, 0.083, 0.077);
        b.box(IRON, -5.78, y, -4.814, 0.23, 0.054, 0.084);
    }
    b.rim(IRON, 6.2, 2.4, -4.693, 0.312, 0.582, 0.02, 0.038);
    b.stud(INOX, 6.2, 2.691, -4.76, 0.056, 0.022);
    for (const x of [4.29, 5.95]) {
        b.box(GOLD, x, 2.437, -4.758, 0.023, 2.51, 0.039);
        for (const y of [1.493, 3.50]) b.stud(INOX, x, y, -4.726, 0.023, 0.024, 'z');
    }
    b.box(IRON, 5.12, 4.383, -4.729, 2.32, 0.067, 0.228);
    b.box(GREY_TILE, 5.12, 4.344, -4.758, 2.32, 0.032, 0.095);
    for (let i = -3; i <= 3; i++) b.box(IRON, 5.12, 1.174, -4.42 + i * 0.086, 1.47, 0.008, 0.019);
    // Backing closes the underside when the box is seen from the opposite end.
    b.box(BLACK, -6.316, 2.12, 2.85, 0.288, 4.238, 3.58);
    for (const z of [1.28, 2.36, 3.44, 4.52]) b.box(IRON, -6.475, 2.12, z, 0.045, 4.12, 0.059);
    // Tunnel jambs stay outside the train envelope (Z 1.24–4.06).
    for (const z of [1.10, 4.57]) {
        b.box(IRON, -6.06, 2.045, z, 0.184, 4.092, 0.159);
        b.box(BLACK, -5.955, 2.045, z, 0.049, 4.082, 0.194);
        for (let i = 0; i < 6; i++) b.box(INOX, -5.931, 0.335 + 0.666 * i, z, 0.026, 0.046, 0.16);
    }
    if (ultra) {
        for (const x of [-4.8, -2.2, 1.55, 4.15, 5.75]) {
            b.rim(IRON, x, 4.7, -4.731, 0.17, 0.142, 0.015, 0.034);
            b.stud(INOX, x, 4.7, -4.707, 0.018, 0.02, 'z');
        }
        for (const z of [-3.55, -0.784]) {
            b.box(IRON, -6.108, 3.835, z, 0.054, 0.45, 0.43);
            for (let i = -3; i <= 3; i++) b.box(INOX, -6.072, 3.835 + 0.049 * i, z, 0.037, 0.028, 0.382);
        }
    }
}

function columnBoot(b, p, x, bay, ultra) {
    // A flared, socketed casting over the post foot. Rib tops tuck inside
    // the first cover band; their toes sit on the plate, not the pavement.
    const ochre = 0xc1893e, shadow = 0x844e1c;
    const rib = new THREE.Shape();
    rib.moveTo(0.113, 1.249);
    rib.lineTo(0.179, 1.249);
    rib.lineTo(0.179, 1.285);
    rib.lineTo(0.123, 1.48);
    rib.lineTo(0.113, 1.48);
    rib.closePath();
    const gusset = new THREE.ExtrudeGeometry(rib, { depth: 0.022, bevelEnabled: false });
    b.add(pressedBox(0.395, 0.091, 0.392, 0.019), IRON, x, 1.205, 0.18);
    b.box(BLACK, x, 1.277, 0.18, 0.314, 0.067, 0.329);
    b.box(0x805929, x, 1.397, 0.18, 0.25, 0.042, 0.258);
    b.box(ochre, x, 1.438, 0.18, 0.236, 0.032, 0.235);
    for (const yaw of [0, RIGHT, Math.PI, -RIGHT]) {
        b.local([x, 0, 0.18, yaw], b => {
            b.add(gusset, IRON, 0, 0, -0.011);
            b.box(shadow, 0, 1.673, 0.113, 0.197, 0.422, 0.011);
            b.box(ochre, 0, 1.667, 0.12, 0.165, 0.385, 0.013);
            b.box(shadow, 0, 3.549, 0.113, 0.189, 0.899, 0.012);
            b.box(ochre, 0, 3.545, 0.119, 0.166, 0.869, 0.015);
            if (ultra) {
                b.stud(INOX, 0.158, 1.255, 0.155, 0.019, 0.028);
                for (const y of [1.535, 1.792, 3.173, 3.906]) b.stud(0x825122, 0, y, 0.13, 0.017, 0.019, 'z');
                for (const s of [-1, 1]) b.box(0xddaa53, 0.089 * s, 2.113, 0.115, 0.014, 0.525, 0.02);
            }
        });
    }
    for (const s of [-1, 1]) {
        b.box(IRON, x + 0.116 * s, 2.144, 0.18, 0.026, 0.218, 0.158);
        p.place(10 + bay, null, x + 0.131 * s, 2.144, 0.18, 0.143, 0.202, RIGHT * s);
    }
    if (!ultra) return;
    // Cable tray runs up the blind face, clipped to the carrying girder.
    b.rod(IRON, 0.014, [x - 0.13, 1.371, 0.04], [x - 0.13, 4.415, 0.04]);
    for (const y of [1.561, 2.019, 2.547, 3.435, 3.952]) b.box(BLACK, x - 0.115, y, 0.066, 0.062, 0.036, 0.084);
}

function ironwork(b, p, beamXs, lights, signs, ultra) {
    // Real cross-carriers under the exposed rafters catch all four fixtures
    // and the sign hangers. Keep the stairwell side and the track well clear.
    for (const z of [-1.98, 0.42]) {
        const end = z > 0 ? 3.68 : 5.55;
        const w = end - beamXs[0];
        b.box(IRON, end - w / 2, 4.568, z, w, 0.067, 0.074);
        b.box(INOX, end - w / 2, 4.602, z, w, 0.014, 0.092);
        for (const x of beamXs) b.box(BLACK, x, 4.565, z, 0.387, 0.089, 0.125);
    }
    for (const [x, z] of [[3.58, 0.42], [5.48, -1.98]]) {
        const len = 4.81 + z;
        b.box(IRON, x, 4.575, z - len / 2, 0.075, 0.084, len + 0.079);
        b.box(BLACK, x, 4.524, -4.758, 0.28, 0.38, 0.118);
        b.rod(IRON, 0.028, [x, 4.163, -4.791], [x, 4.547, -3.968]);
        b.rod(GREY_TILE, 0.013, [x, 5.158, -4.811], [x, 4.603, z - 0.04]);
    }
    for (const [x, y, z] of lights) {
        b.box(IRON, x, y + 0.055, z, 3.403, 0.056, 0.123);
        b.box(WHITE, x, y + 0.025, z, 3.373, 0.018, 0.146);
        for (const s of [-1, 1]) {
            b.box(IRON, x + s * 1.687, y + 0.018, z, 0.055, 0.11, 0.142);
            b.stud(INOX, x + s * 1.25, y + 0.092, z, 0.029, 0.041);
            b.stud(BLACK, x + s * 1.25, 4.53, z, 0.031, 0.041);
        }
    }
    for (const { sg, w, h } of signs) {
        const { x, y, z } = sg.position;
        const dz = (z < 0 ? -1.98 : 0.42) - z;
        for (const side of [-1, 1]) {
            const rx = x + side * 0.36 * w;
            b.box(IRON, rx, 4.55, z + dz / 2, 0.048, 0.047, Math.abs(dz) + 0.072);
            b.stud(INOX, rx, y + h * 0.5 + 0.045, z, 0.029, 0.041);
            b.stud(IRON, rx, 4.502, z, 0.019, 0.073);
            if (h > 0.5) {
                for (let i = -2; i <= 2; i++) b.box(INOX, x + side * (w / 2 + 0.023), y + i * 0.053, z, 0.014, 0.014, 0.088);
            }
        }
    }
    const brassRing = new THREE.TorusGeometry(0.171, 0.009, 5, 28).rotateY(RIGHT);
    for (const x of beamXs) {
        for (const z of [0.18, 4.55]) {
            const finish = z < 1 ? GOLD : IRON;
            for (const y of (z < 1 ? [1.331, 2.434, 3.033, 4.023] : [0.874, 2.568, 3.934])) {
                b.box(finish, x, y, z, 0.256, 0.053, 0.274);
                if (ultra) {
                    for (const s of [-1, 1]) {
                        b.stud(BLACK, x + 0.076 * s, y, z - 0.14, 0.015, 0.021, 'z');
                        b.stud(BLACK, x + 0.128, y, z + 0.079 * s, 0.015, 0.019, 'x');
                    }
                }
            }
        }
        b.box(0x435363, x, 1.342, 0.18, 0.276, 0.075, 0.286);
        columnBoot(b, p, x, beamXs.indexOf(x), ultra);
        if (x === beamXs[1]) {
            for (const s of [-1, 1]) b.add(brassRing, GOLD, x + s * 0.053, 3.62, 0.54);
            b.box(GOLD, x, 3.794, 0.54, 0.072, 0.044, 0.044);
        }
        if (!ultra) continue;
        for (const z of [-3.73, -0.88, 2.61, 4.298]) {
            b.box(IRON, x, 4.716, z, 0.293, 0.028, 0.265);
            for (const dx of [-0.084, 0.084]) b.stud(INOX, x + dx, 4.741, z, 0.025, 0.027);
        }
    }
    // Lens housing follows the same pan/tilt as the bracket on the second beam.
    const cam = new THREE.Object3D();
    cam.position.set(beamXs[1] + 0.24, 4.14, -0.1);
    cam.rotation.set(0.3, 0.42, 0);
    b.local(cam, b => {
        b.stud(IRON, 0, 0, 0.154, 0.041, 0.053, 'z');
        b.stud(BLACK, 0, 0, 0.184, 0.032, 0.012, 'z');
        b.box(WHITE, 0, 0.053, 0.072, 0.138, 0.018, 0.268);
    });
}

function stairFinish(b, p, stairs, ultra) {
    b.local(stairs, b => {
        // Cast anti-slip strips terminate at the inner edges of the stringers.
        for (let run = 0; run < 2; run++) {
            const count = run ? 10 : 11;
            const dir = run ? 1 : -1;
            const initial = run ? -1.29 : 1.30;
            const z = run ? -0.68 : 0.68;
            const h = run ? 2.068 : 0.10;
            for (let i = 0; i < count; i++) {
                const x = initial + dir * i * 0.25;
                const y = h + i * 0.168 + 0.03;
                b.box(i === 0 || i === count - 1 ? GOLD : IRON, x - dir * 0.065, y, z, 0.043, 0.011, 1.151);
                if (ultra) {
                    for (const s of [-1, 1]) b.box(GOLD, x, y, z + 0.531 * s, 0.11, 0.011, 0.037);
                }
            }
        }
        // Back and mid handrails terminate into the landing posts. The
        // central balustrade used to hang in space with no return rail.
        b.box(IRON, -2.66, 2.82, 0, 0.047, 0.044, 2.58);
        b.box(IRON, -2.012, 2.82, -1.248, 1.33, 0.045, 0.042);
        b.box(IRON, -2.008, 2.85, 1.276, 1.359, 0.024, 0.066);
        for (let i = 0; i < 6; i++) b.box(BLACK, -2.61 + i * 0.236, 2.4, -1.248, 0.022, 0.855, 0.023);
        for (let i = 0; i < 12; i++) {
            const f = i / 11;
            b.box(BLACK, 1.27 - 2.661 * f, 0.503 + 1.79 * f, 0.06, 0.021, 0.845, 0.024);
        }
        b.box(IRON, 1.272, 0.073, 1.287, 0.196, 0.14, 0.129);
        b.box(IRON, 1.272, 0.073, 0.06, 0.196, 0.14, 0.129);
        b.box(BLACK, -2.01, 1.83, 1.326, 1.472, 0.115, 0.05);
        b.box(BLACK, -2.01, 1.832, 0, 1.398, 0.13, 0.089);
        b.box(GLAZE, -2.027, 2.574, 1.313, 0.601, 0.375, 0.053);
        p.place(15, stairs, -2.027, 2.574, 1.342, 0.572, 0.354);
        b.box(IRON, 1.302, 0.597, 1.299, 0.043, 0.196, 0.219);
        p.place(14, stairs, 1.326, 0.597, 1.299, 0.204, 0.173, RIGHT);
        if (ultra) {
            for (const z of [0.06, 1.3]) {
                b.rod(INOX, 0.014, [1.331, 0.07, z + 0.022], [-1.425, 1.922, z + 0.022]);
                for (let i = 0; i < 6; i++) b.stud(INOX, 1.249 - i * 0.51, 0.122 + i * 0.343, z + 0.03, 0.017, 0.014, 'z');
                const postZ = z > 1 ? 1.18 : -1.18;
                b.rod(IRON, 0.026, [-2.552, 1.424, postZ], [-1.456, 1.828, postZ]);
            }
            for (const z of [-1.18, 1.18]) b.box(IRON, -2.04, 1.81, z, 1.328, 0.074, 0.14);
        }
        // Terminate the upper run in a cut mezzanine above the cross beam.
        b.add(pressedBox(1.423, 0.096, 1.226, 0.014), IRON, 1.805, 3.585, -0.68);
        b.box(GOLD, 1.802, 3.644, -0.102, 1.38, 0.023, 0.041);
        for (let i = 0; i < 7; i++) b.box(BLACK, 1.253 + 0.207 * i, 4.036, -0.05, 0.024, 0.885, 0.024);
        b.box(BLACK, 1.844, 4.477, -0.05, 1.322, 0.044, 0.044);
        b.box(IRON, 1.84, 3.516, -1.305, 1.374, 0.19, 0.084);
        b.rod(IRON, 0.031, [2.344, 3.528, -0.125], [2.344, 3.047, -1.286]);
        const y = 1.974;
        for (const s of [-1, 1]) {
            b.box(BLACK, -2.57, 0.057, s * 1.18, 0.252, 0.109, 0.255);
            b.box(IRON, -2.57, 1.745, s * 1.18, 0.212, 0.142, 0.209);
            b.rod(IRON, 0.034, [-2.57, 1.347, s * 1.18], [-2.08, 1.822, s * 1.18]);
            b.box(GOLD, -2.018, y, s * 1.256, 1.28, 0.016, 0.036);
        }
        b.box(GREY_TILE, -2.012, y - 0.004, 0, 1.222, 0.011, 2.438);
        b.box(BLACK, -2.005, 2.828, 1.278, 1.34, 0.042, 0.043);
        for (let i = 0; i < 6; i++) b.box(BLACK, -2.57 + i * 0.207, 2.4, 1.278, 0.023, 0.845, 0.023);
        b.rod(INOX, 0.021, [-1.44, 2.685, -1.19], [1.17, 4.446, -1.19]);
        for (let i = 0; i < 4; i++) {
            b.rod(INOX, 0.016, [-1.23 + i * 0.724, 2.821 + i * 0.49, -1.19],
                [-1.23 + i * 0.724, 2.821 + i * 0.49, -1.324]);
        }
    });
}

function fareBank(b, p, parent, ultra) {
    b.local(parent, b => {
        for (let i = 0; i < 4; i++) {
            const x = i * 0.66;
            b.box(BLACK, x, 0.54, 0.437, 0.185, 0.194, 0.022);
            b.box(GLAZE, x, 0.54, 0.453, 0.149, 0.153, 0.015);
            b.stud(INOX, x, 0.347, 0.429, 0.025, 0.026, 'z');
            b.box(GOLD, x - 0.031, 0.942, 0.246, 0.11, 0.012, 0.078);
            b.box(IRON, x, 0.116, 0.381, 0.209, 0.045, 0.039);
            p.place(9, parent, x, 0.54, 0.463, 0.125, 0.13);
            const reader = new THREE.Object3D();
            reader.position.set(x, 0.858, 0.425);
            reader.rotation.x = -0.45;
            parent.updateMatrix();
            reader.applyMatrix4(parent.matrix);
            p.place(12, reader, 0, 0, 0.006, 0.09, 0.09);
            b.box(GLAZE, x - 0.034, 0.941, -0.023, 0.106, 0.011, 0.412);
            for (const dx of [-0.065, 0.065]) b.box(INOX, x + dx, 0.113, 0.382, 0.026, 0.063, 0.04);
            b.local([x, 0, 0, RIGHT], b => {
                b.rim(IRON, 0, 0.365, 0.119, 0.61, 0.414, 0.013, 0.012);
                b.box(0x405869, 0, 0.486, 0.122, 0.583, 0.102, 0.011);
                b.box(GOLD, 0, 0.418, 0.124, 0.582, 0.013, 0.011);
                b.stud(BLACK, 0.238, 0.354, 0.127, 0.026, 0.024, 'z');
                b.stud(INOX, 0.238, 0.354, 0.142, 0.019, 0.009, 'z');
                for (let row = 0; row < 4; row++) b.box(BLACK, -0.035, 0.222 + row * 0.041, 0.124, 0.343, 0.016, 0.011);
                for (const y of [0.236, 0.478]) b.stud(INOX, -0.293, y, 0.13, 0.014, 0.072);
                if (i < 3) {
                    b.stud(IRON, -0.04, 0.74, 0.127, 0.113, 0.019, 'z');
                    b.stud(INOX, -0.04, 0.74, 0.14, 0.095, 0.013, 'z');
                }
            });
            if (!ultra) continue;
            b.box(BLACK, x - 0.031, 0.948, 0.242, 0.071, 0.006, 0.013);
            for (const z of [-0.143, 0, 0.12]) b.box(INOX, x - 0.034, 0.948, z, 0.068, 0.004, 0.012);
            if (i < 3) b.stud(INOX, x + 0.189, 0.74, 0.04, 0.044, 0.034, 'x');
        }
        for (const x of [2.14, 2.82]) {
            b.stud(IRON, x, 0.035, 0, 0.071, 0.063);
            for (const y of [0.171, 0.737]) b.stud(IRON, x, y, 0, 0.043, 0.096);
        }
        b.box(0xb24328, 2.48, 0.76, -0.096, 0.37, 0.048, 0.02);
        for (const z of [-0.54, -1.8, -3.06]) {
            b.box(IRON, -0.74, 0.054, z, 0.119, 0.106, 0.112);
            b.stud(GOLD, -0.74, 0.997, z, 0.042, 0.052);
        }
        // Machined crown of the full-height gate and the four support feet.
        b.turned(-0.74, 2.135, 0, [[0, 0.578, BLACK], [0.019, 0.56, INOX], [0.019, 0.522, IRON],
            [0.03, 0.512, IRON], [0.032, 0.095, IRON], [0.049, 0.086, BLACK], [0.049, 0.004, BLACK]], 32);
        for (let i = 0; i < 8; i++) {
            const a = i * Math.PI / 4;
            b.stud(INOX, -0.74 + 0.456 * Math.cos(a), 2.174, 0.456 * Math.sin(a), 0.022, 0.018);
        }
        for (const s of [-1, 1]) {
            for (const d of [-1, 1]) b.stud(IRON, -0.74 + 0.368 * s, 0.049, 0.37 * d, 0.053, 0.056);
        }
        for (const x of [-0.26, 0.48]) {
            b.rim(IRON, x - 0.07, 1.236, -2.537, 0.412, 0.47, 0.019, 0.052);
            b.box(BLACK, x + 0.229, 1.245, -2.558, 0.103, 0.227, 0.063);
            b.stud(GOLD, x + 0.229, 1.299, -2.512, 0.027, 0.027, 'z');
            b.box(INOX, x + 0.229, 1.203, -2.518, 0.074, 0.02, 0.026);
            b.box(BLACK, x, 0.628, -2.567, 0.399, 0.119, 0.051);
            b.box(INOX, x, 0.591, -2.522, 0.401, 0.03, 0.057);
            b.box(GOLD, x, 0.682, -2.531, 0.277, 0.017, 0.026);
            b.box(IRON, x, 0.079, -2.814, 0.702, 0.158, 0.486);
            b.box(GLAZE, x, 1.718, -2.505, 0.637, 0.025, 0.011);
            b.box(IRON, x + 0.336, 0.933, -2.822, 0.021, 0.527, 0.304);
            b.box(BLACK, x + 0.349, 0.929, -2.822, 0.012, 0.443, 0.245);
            p.place(13, parent, x + 0.357, 1.035, -2.822, 0.175, 0.157, RIGHT);
            for (let i = 0; i < 3; i++) b.box(INOX, x + 0.358, 0.766 + i * 0.055, -2.822, 0.013, 0.022, 0.188);
            if (!ultra) continue;
            for (let j = 0; j < 6; j++) {
                b.box(BLACK, x + 0.332, 0.333 + j * 0.047, -2.802, 0.024, 0.018, 0.264);
            }
        }
        for (const x of [-2.66, -2.02, -1.38]) {
            b.box(IRON, x, 0.036, -2.713, 0.108, 0.058, 0.396);
            b.rod(0x935530, 0.023, [x, 0.64, -2.811], [x, 0.64, -2.64]);
            if (!ultra) continue;
            for (let i = 0; i < 3; i++) b.stud(GOLD, x + 0.033, 0.56 + i * 0.105, -2.874 - i * 0.022, 0.011, 0.009, 'z');
        }
        for (const [x, z] of [[-1.06, -2.70], [-8.24, 1.13]]) {
            b.turned(x, 0, z, [[0.563, 0.205, IRON], [0.567, 0.211, INOX], [0.65, 0.211, INOX],
                [0.659, 0.204, IRON]], 24);
            b.box(IRON, x, 0.484, z + 0.2, 0.213, 0.128, 0.029);
            p.place(7, parent, x, 0.484, z + 0.218, 0.192, 0.107);
            b.box(IRON, x + 0.202, 0.484, z, 0.032, 0.127, 0.206);
            p.place(7, parent, x + 0.22, 0.484, z, 0.192, 0.107, RIGHT);
            b.turned(x, 0, z, [[0.039, 0.188, IRON], [0.054, 0.197, INOX],
                [0.076, 0.197, IRON], [0.088, 0.184, IRON]], 20);
            if (ultra) {
                for (let j = 0; j < 8; j++) {
                    const a = j * Math.PI / 4;
                    b.stud(0xc1b8a4, x + 0.208 * Math.cos(a), 0.607, z + 0.208 * Math.sin(a), 0.012, 0.014);
                }
            }
        }
    });
}

function foundation(b, p, signal, ultra) {
    // The service duct is recessed into the cutaway, behind the deck lip.
    for (let i = 0; i < 3; i++) {
        const z = -1.956, y = 0.498 + i * 0.137;
        b.rod([IRON, 0x923e28, INOX][i], 0.032, [6.464, y, z - 2.748], [6.464, y, z + 2.748]);
    }
    for (const z of [-4.608, -3.28, -1.952, -0.624, 0.704]) {
        b.box(IRON, 6.481, 0.63, z, 0.069, 0.58, 0.074);
        for (const y of [0.403, 0.872]) b.stud(INOX, 6.52, y, z, 0.02, 0.024, 'x');
    }
    for (const [y, h, c] of [[-0.439, 0.17, BLACK], [-0.311, 0.024, GOLD]]) {
        b.box(c, 0, y, 5.209, 13.013, h, 0.034);
        b.box(c, 0, y, -5.209, 13.013, h, 0.034);
        for (const s of [-1, 1]) b.box(c, 6.506 * s, y, 0, 0.032, h, 10.414);
    }
    b.box(BLACK, 0, 0.591, 5.208, 12.938, 0.065, 0.034);
    b.box(GOLD, 0, 0.555, 5.221, 12.938, 0.019, 0.024);
    b.box(IRON, 0, 0.025, 4.466, 12.05, 0.031, 0.096);
    b.box(IRON, 0, 0.576, 0.925, 12.014, 0.037, 0.04);
    for (const x of [-5.76, -3.23, -0.65, 1.95, 4.58, 5.81]) {
        b.box(BLACK, x, 0.811, 0.944, 0.454, 0.167, 0.089);
        b.box(GOLD, x, 0.809, 0.995, 0.389, 0.058, 0.019);
    }
    for (const x of [-4.8, -2.55, 2.55, 4.8]) {
        b.box(IRON, x, 0.275, 5.219, 0.128, 0.448, 0.041);
        for (const y of [0.107, 0.445]) b.stud(INOX, x, y, 5.251, 0.021, 0.037, 'z');
    }
    const floor = new THREE.Object3D();
    floor.position.y = 1.167;
    floor.rotation.x = -RIGHT;
    for (const x of [3.81, 4.47, 5.13, 5.96]) {
        p.place(9, floor, x, 1.061, 0, 0.209, 0.209);
    }
    for (const x of [-5.746, -3.225, 0.13, 2.65]) {
        // Paired edging marks follow actual door centres, not the sleepers.
        for (const s of [-1, 1]) {
            const dx = x + s * 0.52;
            b.box(GLAZE, dx, 1.165, 0.614, 0.098, 0.008, 0.314);
            b.box(GLAZE, dx + 0.061 * s, 1.165, 0.712, 0.198, 0.009, 0.098);
        }
    }
    for (const x of [-3.225, 2.65]) p.place(8, floor, x, -0.579, 0, 0.263, 0.263);
    p.place(6, floor, 5.12, 3.794, 0, 0.701, 0.331);
    b.local(signal, b => {
        for (const s of [-1, 1]) {
            for (const z of [-0.133, 0.133]) b.stud(INOX, 0.13 * s, 0.135, z, 0.022, 0.026);
            b.stud(IRON, 0.158 * s, 1.432, 0.011, 0.042, 0.045, 'x');
        }
        b.rim(INOX, 0, 0.517, -0.169, 0.154, 0.231, 0.014, 0.022);
        b.stud(INOX, 0, 1.049, 0, 0.072, 0.072);
        b.pipe(0x121922, 0.017, [[-0.017, 1.36, -0.09], [-0.048, 1.018, -0.106],
            [-0.124, 0.727, -0.115], [-0.076, 0.545, -0.126]], 9);
    });
    if (ultra) {
        for (let i = 0; i < 10; i++) {
            const x = -5.2 + i * 1.15;
            for (const s of [-1, 1]) b.box(IRON, x + s * 0.169, 0.041, 2.65, 0.031, 0.026, 0.582);
        }
        for (const s of [-1, 1]) {
            for (const z of [4.226, 4.533]) b.stud(BLACK, -1.35 + 0.299 * s, 0.583, z, 0.031, 0.033);
            b.box(IRON, -1.35 + 0.385 * s, 0.319, 4.385, 0.03, 0.17, 0.141);
        }
        for (const x of [-5.21, -2.61, 0, 2.61, 5.21]) {
            b.stud(INOX, x, 0.337, 0.962, 0.073, 0.06, 'x');
            b.box(IRON, x, 0.894, 0.973, 0.269, 0.061, 0.184);
        }
    }
}

export function addSubwayStationFinish(root, { beamXs, lightPositions, signs, stairs, turnstiles, signal, ultra }) {
    compactStationFaces(root);
    const b = new CraftBatch();
    const p = stationPrints();
    endWall(b, p, ultra);
    ironwork(b, p, beamXs, lightPositions, signs, ultra);
    stairFinish(b, p, stairs, ultra);
    fareBank(b, p, turnstiles, ultra);
    foundation(b, p, signal, ultra);
    root.add(b.surface('subway_station_architecture', { roughness: 0.55, metalness: 0.24 }),
        p.mesh('subway_station_prints', 0.18));
}
