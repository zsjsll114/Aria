/* Roadside fittings and planted edge. The same anchors are used in normal
 * and high density so switching quality never moves a vehicle or a prop. */
import { THREE } from '../threeRef.js';
import { CraftBatch, RIGHT } from './nightstopSubwayCraft.js';
import { cedarNeedles, roadsidePlanting } from './nightstopBotany.js';

const DARK = 0x253337;
const GALV = 0x87918e;
const CHROME = 0xc6c7bb;
const PAINT = 0x385f52;
const BRASS = 0xb9a173;
const RED = 0xb4452d;
const SIGNS = [-1, 1];

function furniture(b, ink, { vending, sideCabinet, busPost, mirrorPost, noticeBoard, phoneBooth }, ultra) {
    b.local(vending, p => {
        p.rim(0x752727, 0, 1.245, 0.310, 0.98, 0.919, 0.021, 0.020);
        p.rim(CHROME, 0, 1.245, 0.315, 0.938, 0.883, 0.008, 0.014);
        p.box(0x742126, 0, 1.823, 0.31, 1.025, 0.026, 0.092);
        p.box(0xde8b58, 0, 1.811, 0.354, 1.011, 0.006, 0.008);
        p.box(DARK, 0, 0.087, 0.305, 0.924, 0.095, 0.030);
        for (let i = 0; i < 4; i++) p.box(GALV, 0, 0.059 + i * 0.019, 0.325, 0.888, 0.006, 0.019);
        for (const k of SIGNS) {
            p.box(0xa04338, k * 0.503, 0.911, 0.156, 0.024, 1.722, 0.042);
            p.box(0x5c2428, k * 0.509, 0.304, -0.075, 0.021, 0.277, 0.334);
            for (const y of [0.184, 0.412, 1.561]) p.stud(GALV, k * 0.503, y, 0.166, 0.019, 0.088);
            for (let i = 0; i < 7; i++) {
                p.box(0xac4640, k * 0.522, 0.214 + i * 0.03, -0.075, 0.012, 0.012, 0.31);
            }
            p.box(0x364345, k * 0.418, 0.023, 0.22, 0.141, 0.047, 0.2);
        }
        p.rim(DARK, 0, 0.279, 0.329, 0.886, 0.242, 0.021, 0.046);
        p.box(GALV, 0, 0.303, 0.335, 0.716, 0.02, 0.023);
        p.box(0x474b4a, 0, 0.276, 0.33, 0.762, 0.133, 0.013);
        p.box(CHROME, 0, 0.237, 0.337, 0.16, 0.017, 0.009);
        p.stud(DARK, 0.389, 0.685, 0.323, 0.005, 0.012, 'z');
        if (!ultra) return;
        for (let i = 0; i < 8; i++) {
            const x = -0.372 + i * 0.106;
            for (const y of [0.834, 1.104, 1.357]) {
                p.box(0x233337, x, y, 0.313, 0.062, 0.020, 0.013);
                p.box(y < 1 ? 0xec8861 : 0x82ccc7, x, y, 0.322, 0.041, 0.009, 0.008);
            }
        }
    });
    ink.place(5, vending, 0, 1.756, 0.315, 0.557, 0.099);
    b.local(sideCabinet, p => {
        p.box(0x615e58, 0, 0.052, 0, 0.593, 0.104, 0.584);
        p.local([0.304, 0.626, 0, RIGHT], face => {
            face.rim(0xb1aa95, 0, 0, 0.002, 0.476, 1.089, 0.018, 0.022);
            face.box(0x575858, 0, -0.331, 0.01, 0.356, 0.277, 0.018);
            for (let i = 0; i < 6; i++) face.box(0xb5ad99, 0, -0.449 + i * 0.043, 0.022, 0.35, 0.023, 0.047);
            for (const side of SIGNS) face.stud(GALV, -0.228, side * 0.348, 0.018, 0.014, 0.11);
            face.box(DARK, 0.149, 0.096, 0.017, 0.065, 0.134, 0.019);
            face.stud(CHROME, 0.15, 0.102, 0.038, 0.021, 0.035, 'z');
            face.box(GALV, 0.151, 0.051, 0.056, 0.024, 0.12, 0.017);
            face.box(0xc3b299, -0.022, 0.367, 0.018, 0.181, 0.076, 0.016);
            for (let j = 0; j < 3; j++) face.box(0x5a544f, -0.034, 0.347 + j * 0.018, 0.03, 0.135, 0.009, 0.009);
        });
        for (let i = 0; i < 5; i++) p.box(0x68645e, 0, 1.02 + i * 0.035, 0.284, 0.35, 0.016, 0.024);
    });
    b.local(busPost, p => {
        p.stud(0x4d5550, 0, 0.195, 0, 0.063, 0.049);
        for (const k of SIGNS) {
            p.stud(GALV, 0, 1.24 + k * 0.151, 0, 0.036, 0.031);
            p.stud(0xb7a07a, 0, 0.534 + k * 0.085, 0, 0.032, 0.094);
            p.stud(0x4b4e42, 0.029, 1.24 + k * 0.155, 0.132, 0.012, 0.071);
            p.stud(CHROME, 0.026, 2.18, k * 0.212, 0.009, 0.017, 'x');
        }
        p.local([0.082, 1.24, 0, RIGHT], q => q.rim(0x6a7b70, 0, 0, 0, 0.298, 0.42, 0.015, 0.027));
        p.box(PAINT, 0.068, 1.457, 0, 0.14, 0.021, 0.327);
        p.add(new THREE.TorusGeometry(0.249, 0.011, 5, 36).rotateY(RIGHT), PAINT, 0.014, 2.18, 0);
    });
    b.local(mirrorPost, p => {
        p.stud(0x676359, 0, 0.047, 0, 0.107, 0.087);
        for (const y of [0.25, 0.41, 1.99, 2.151]) p.stud(y < 1 ? 0xd7d5b9 : GALV, 0, y, 0, 0.044, y < 1 ? 0.078 : 0.031);
        p.stud(0x90382c, 0, 2.52, 0.032, 0.29, 0.052, 'z');
        p.stud(GALV, 0, 2.52, -0.016, 0.084, 0.099, 'z');
        p.rod(GALV, 0.025, [0, 2.434, -0.056], [0, 2.173, 0]);
        for (const k of SIGNS) p.box(GALV, 0.085 * k, 2.52, 0.013, 0.019, 0.39, 0.041);
    });
    ink.place(6, mirrorPost, 0, 2.08, 0.062, 0.31, 0.083);
    b.local(noticeBoard, p => {
        for (const s of SIGNS) {
            p.local([s * 0.035, 1.22, 0, s * RIGHT], q => q.rim(0x8e6346, 0, 0, 0, 0.93, 0.68, 0.032, 0.036));
            for (const z of [-0.42, 0.42]) p.stud(BRASS, s * 0.053, 0.943, z, 0.018, 0.02, 'x');
        }
    });
    for (const s of SIGNS) {
        ink.place(1, noticeBoard, s * 0.039, 1.26, -0.22, 0.316, 0.397, s * RIGHT);
        ink.place(3, noticeBoard, s * 0.039, 1.20, 0.20, 0.296, 0.337, s * RIGHT);
    }
    b.local(phoneBooth, p => {
        for (let i = 0; i < 4; i++) {
            p.local([0, 0, 0, i * RIGHT], face => {
                face.box(0x7cb098, 0, 0.949, 0.481, 0.92, 0.017, 0.025);
                face.box(0x54866d, 0, 0.364, 0.476, 0.944, 0.023, 0.024);
                face.box(0x7b9987, 0, 2.356, 0.54, 1.075, 0.016, 0.017);
                face.box(0x548370, 0.45, 1.22, 0.486, 0.014, 1.73, 0.011);
                face.box(0x7f9888, 0.45, 2.209, 0.517, 0.016, 0.189, 0.016);
                face.box(0x39594e, 0, 0.172, 0.479, 0.872, 0.026, 0.024);
                for (const x of SIGNS) face.stud(CHROME, x * 0.375, 0.218, 0.481, 0.009, 0.015, 'z');
            });
        }
        p.box(0x739884, 0.44, 1.007, 0, 0.031, 1.911, 0.031);
        for (const y of [0.435, 1.93]) p.stud(BRASS, 0.483, y, -0.413, 0.015, 0.113);
        for (const y of [0.98, 1.297]) p.stud(CHROME, 0.469, y, 0.36, 0.015, 0.049, 'x');
        for (const y of [1.133, 1.359]) p.stud(0x243024, -0.208, y, -0.14, 0.042, 0.061, 'x');
        p.box(0xcc9f59, -0.243, 0.824, 0.192, 0.218, 0.018, 0.007);
        p.box(DARK, -0.158, 1.165, 0.047, 0.015, 0.18, 0.13);
        p.box(0xafb67f, -0.155, 1.306, 0.048, 0.018, 0.037, 0.123);
        p.box(DARK, -0.156, 1.345, -0.01, 0.018, 0.007, 0.059);
        for (let i = 0; i < 4; i++) p.box(0xccd9c9, 0, 2.457, -0.30 + i * 0.2, 0.78, 0.013, 0.018);
    });
    ink.place(7, phoneBooth, -0.148, 1.165, 0.047, 0.122, 0.169, RIGHT);
}

function roadside(b, center, ultra) {
    // Each longitudinal drain and its recessed slats follow the road tangent.
    for (let i = 0; i < 6; i++) {
        const z = -4.3 + i * 1.82;
        b.local([center(z) - 2.27, 0.032, z, Math.atan2(center(z + 0.12) - center(z), 0.12)], drain => {
            for (let k = -5; k <= 5; k++) drain.box(0x10191d, 0, 0, k * 0.036, 0.143, 0.003, 0.021);
            drain.box(GALV, 0, 0.002, 0, 0.012, 0.005, 0.414);
        });
    }
    for (const z of [2.42, 3.38, 4.34, 5.26]) {
        const x = center(z) - 2.54;
        b.stud(GALV, x, 0.17, z, 0.085, 0.054);
        b.stud(CHROME, x, 0.916, z, 0.05, 0.026);
        b.stud(0xe4863d, x, 0.859, z, 0.048, 0.068);
        b.stud(0x6e797c, x + 0.066, 0.68, z, 0.026, 0.025, 'x');
    }
    const coneX = center(3.35) - 2.72;
    b.turned(coneX, 0, 3.35, [[0.335, 0.076, CHROME], [0.41, 0.059, 0xffefd1]], 15);
    b.stud(RED, coneX, 0.591, 3.35, 0.023, 0.015);
    for (let i = 0; i < 8; i++) {
        const z = -4.6 + i * 1.32;
        const x = Math.min(4.70, center(z) + 2.46);
        b.stud(CHROME, x, 0.754, z, 0.05, 0.026);
        b.stud(0x565e63, x, 0.04, z, 0.079, 0.078);
        b.stud(0x898a86, x - 0.054, 0.564, z, 0.023, 0.041, 'x');
    }
    // Weep holes, coping joints and a small capped torii.
    for (let i = 0; i < 10; i++) {
        const z = -5.24 + i * 1.145;
        b.box(0x495958, 5.14, 1.439, z, 0.238, 0.008, 0.016);
        b.stud(0x726d61, 4.923, 0.64, z, 0.07, 0.058, 'x');
        b.stud(0x222728, 4.892, 0.64, z, 0.049, 0.013, 'x');
    }
    b.local([4.56, 0.02, -2.55, -RIGHT], gate => {
        gate.box(0x382725, 0, 0.987, 0.16, 1.03, 0.042, 0.157);
        gate.box(BRASS, 0, 0.844, 0.189, 0.092, 0.127, 0.026);
        for (const side of SIGNS) {
            gate.stud(0x434142, side * 0.30, 0.074, 0.16, 0.069, 0.146);
            gate.stud(BRASS, side * 0.30, 0.799, 0.16, 0.047, 0.026);
        }
    });
    b.stud(GALV, 4.56, 0.092, -3.75, 0.084, 0.172);
    for (const y of [2.23, 2.45]) b.box(GALV, 4.56, y, -3.766, 0.267, 0.027, 0.064);
    for (const [x, h, z, a] of [[-0.54, 6.75, 1.38, -0.18], [-0.18, 6.65, 4.92, -0.22], [-1.18, 6.8, -4.92, -0.28]]) {
        b.local([x, 0.14, z, a], mast => {
            mast.stud(0x655f56, 0, 0.092, 0, 0.146, 0.035);
            mast.stud(GALV, 0, h - 2.04, 0, 0.121, 0.031);
            mast.rod(DARK, 0.009, [0.09, h - 2.036, 0], [0.587, h - 2.075, 0]);
            mast.rod(DARK, 0.01, [0.125, h - 2.35, 0.032], [0.982, h - 2.057, 0.024]);
            for (const y of [2.43, 3.05, 3.23]) mast.stud(GALV, 0, y, 0, y > 3 ? 0.122 : 0.125, 0.023);
            if (ultra) mast.pipe(RUBBER_CABLE, 0.012, [[-0.129, 3.2, 0.014], [-0.29, 2.99, 0],
                [-0.223, 2.812, 0], [-0.115, 2.993, 0]], 11);
        });
    }
}
const RUBBER_CABLE = 0x282a2a;

/** Broader, layered boughs around the existing cedar trunk. One low-poly,
 * folded spray with an irregular serrated edge repeated in graduated whorls. */
function cedarForest(cedars, specs, ultra) {
    const leaf = new CraftBatch();
    const uv = [];
    const v = (x, y, z, color, shade) => {
        uv.push(0.5 + Math.sign(x) * 0.476, Math.min(1, z));
        return leaf.vertex(new THREE.Vector3(x, y, z), color, shade);
    };
    const spine = [];
    for (let i = 0; i <= 5; i++) {
        const u = i / 5;
        spine.push(v(0, 0.19 * u - 0.385 * u * u, u, 0x669079, 0.53 + 0.55 * u));
    }
    for (const side of SIGNS) for (let k = 0; k < 5; k++) {
        const u = k / 5;
        const span = (0.25 + Math.sin(2.6 * u) * 0.15) * (1 - u);
        const a = v(side * span * 0.67, -0.101 - u * 0.234, u + 0.02, 0x315e49, 1);
        const b = v(side * span, -0.169 - u * 0.205, u + 0.25, 0x6f9b77, 1);
        if (side > 0) leaf.quad(spine[k], a, b, spine[k + 1]);
        else leaf.quad(spine[k], spine[k + 1], b, a);
    }
    const proto = leaf.surface('nightstop_cedar_spray', {
        roughness: 0.94, metalness: 0, map: cedarNeedles(), alphaTest: 0.37,
    });
    proto.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const levels = ultra ? 13 : 9;
    const spokeCount = ultra ? 6 : 5;
    const count = levels * spokeCount;
    const temp = new THREE.Object3D();
    const shade = new THREE.Color();
    for (let i = 0; i < cedars.length; i++) {
        const original = cedars[i].userData.foliage;
        const height = specs[i][3];
        const seed = specs[i][4];
        // Leave the foreground sightline from the road to the shelter open.
        original.scale.set(i === 0 || i === 2 ? 1.06 : 1.30, 1, 1.30);
        // Break the regular horizontal shelving of the stock crowns. Move
        // each spray from its own root so the tips bow without displacing
        // the trunk. Avoid introducing per-frame matrix uploads.
        for (let j = 0; j < original.count; j++) {
            original.getMatrixAt(j, temp.matrix);
            temp.matrix.decompose(temp.position, temp.quaternion, temp.scale);
            const t = temp.position.y / height;
            const phase = 1.842 * j + 4.103 * seed;
            const reach = 1.0 + 0.17 * Math.sin(phase) + 0.10 * Math.cos(0.32 * j + seed);
            temp.position.y += (1.03 - t) * 0.171 * Math.cos(2.3 * phase);
            temp.scale.multiplyScalar(reach);
            temp.rotateX(0.144 * Math.sin(0.773 * phase));
            temp.rotateZ(0.185 * Math.cos(1.372 * phase));
            temp.updateMatrix();
            original.setMatrixAt(j, temp.matrix);
            original.getColorAt(j, shade);
            shade.multiplyScalar(0.83 + 0.119 * Math.sin(phase * 0.59) + 0.12 * t);
            original.setColorAt(j, shade);
        }
        original.instanceMatrix.needsUpdate = true;
        original.instanceColor.needsUpdate = true;
        const crowns = new THREE.InstancedMesh(proto.geometry, proto.material, count);
        crowns.name = 'nightstop_cedar_inner_whorls';
        crowns.castShadow = true;
        crowns.userData.noOutline = true;
        for (let k = 0; k < count; k++) {
            const u = Math.floor(k / spokeCount) / (levels - 1);
            const a = k * 2.39996 + i * 1.728;
            const asymmetry = Math.cos(a - seed * 2.71);
            const radius = (0.847 - 0.686 * u) * (1 + Math.sin(k * 1.73 + i) * 0.201 + asymmetry * 0.113);
            temp.rotation.set(-0.082 - 0.37 * u + 0.131 * Math.cos(1.2 * a), a, 0.165 * Math.sin(k + i), 'YXZ');
            temp.position.set(0, height * (0.197 + u * 0.786) + (0.183 - 0.129 * u) * Math.sin(a * 2), 0);
            temp.scale.set(radius * 1.069, radius + 0.30, radius);
            temp.updateMatrix();
            crowns.setMatrixAt(k, temp.matrix);
            crowns.setColorAt(k, shade.setScalar(0.67 + u * 0.32 + Math.cos(k + i) * 0.103));
        }
        original.add(crowns);
    }
}

/** Plant root flares, folded sedges and a mossy understory. */
function forestFloor(root, anchors, ultra) {
    const b = new CraftBatch();
    roadsidePlanting(b, anchors, ultra);
    const specs = anchors.cedarSpecs;
    for (const [x, y, z, h, seed] of specs) {
        b.turned(x, y, z, [[0.078, 0.23, 0x403a2c], [0.202, 0.149, 0x453b33], [0.423, 0.112, 0x534232]], 8);
        b.turned(x, y, z, [[h * 0.928, 0.031, 0x443a2b], [h * 0.997, 0.009, 0x435139]], 5);
        if (!ultra) continue;
        // Low folded roots and the broken ends of pruned lower branches.
        for (let i = 0; i < 5; i++) {
            const a = i * 1.257 + seed;
            const dx = Math.cos(a), dz = Math.sin(a);
            const at = (r, dy, w, tint) => b.vertex(new THREE.Vector3(x + dx * r - dz * w,
                y + dy, z + dz * r + dx * w), tint);
            const extent = 0.355 + 0.074 * Math.sin(a * 2.3);
            const top = at(0.101, 0.522, 0, 0x625442);
            const ridge = at(0.241, 0.163, 0, 0x706046);
            const tip = at(extent, 0.082, 0, 0x514b36);
            for (const d of SIGNS) {
                const edge = at(0.117, 0.129, 0.072 * d, 0x312e23);
                const outer = at(0.271, 0.082, 0.05 * d, 0x3e402f);
                if (d > 0) {
                    b.quad(top, edge, outer, ridge);
                    b.indices.push(ridge, outer, tip);
                } else {
                    b.quad(top, ridge, outer, edge);
                    b.indices.push(ridge, tip, outer);
                }
            }
            if (i < 2) {
                const y0 = y + 0.68 + i * 0.27;
                b.rod(0x4d3f31, 0.025, [x + dx * 0.064, y0, z + dz * 0.064],
                    [x + dx * 0.247, y0 + 0.08, z + dz * 0.247]);
            }
        }
    }
    const rock = new THREE.DodecahedronGeometry(1, 0);
    for (let i = 0; i < (ultra ? 54 : 29); i++) {
        const x = 5.27 + 1.184 * ((i * 17 % 61) / 60);
        const z = -5.42 + 10.82 * ((i * 13 % 59) / 58);
        const r = 0.099 + 0.153 * (0.5 + 0.5 * Math.sin(i * 3.57));
        b.add(rock, i % 4 === 0 ? 0x595a52 : 0x425a40, x, 1.393, z, r, r * 0.84, r * 1.28);
    }
    for (let i = 0; i < (ultra ? 85 : 39); i++) {
        const x = 5.285 + 1.111 * ((i * 17 % 89) / 88);
        const z = -5.39 + 10.82 * ((i * 29 % 97) / 96);
        for (let j = 0; j < 5; j++) {
            const a = j * 2.4 + i;
            const c = Math.cos(a), s = Math.sin(a);
            const h = 0.20 + Math.sin(i + j * 1.7) * 0.118;
            const p = b.vertex(new THREE.Vector3(x, 1.405, z), 0x2e4433);
            const l = b.vertex(new THREE.Vector3(x + 0.074*c - 0.042*s, 1.45 + h*0.56, z + 0.074*s + 0.042*c), 0x587950);
            const r = b.vertex(new THREE.Vector3(x + 0.074*c + 0.042*s, 1.45 + h*0.56, z + 0.074*s - 0.042*c), 0x435e54);
            const tip = b.vertex(new THREE.Vector3(x + 0.164*c, 1.433 + h, z + 0.164*s), i % 5 ? 0x90a872 : 0xb4a453);
            b.quad(p, l, tip, r);
        }
    }
    root.add(b.surface('nightstop_forest_floor', { roughness: 0.90, metalness: 0 }));
}

export function finishNightStreet(root, anchors, ink, center, ultra) {
    const b = new CraftBatch();
    furniture(b, ink, anchors, ultra);
    roadside(b, center, ultra);
    b.box(0x917044, 0, -0.394, 5.813, 2.77, 0.369, 0.038);
    b.rim(0xdba262, 0, -0.394, 5.841, 2.757, 0.364, 0.019, 0.028);
    ink.place(9, null, 0, -0.394, 5.842, 2.695, 0.316);
    for (const k of SIGNS) {
        b.box(0x705c41, 0, -0.737, k * 5.804, 13.4, 0.027, 0.036);
        b.box(0x705c41, k * 6.704, -0.737, 0, 0.036, 0.027, 11.602);
    }
    root.add(b.surface('nightstop_furniture', { roughness: 0.44, metalness: 0.33 }));
    root.add(ink.mesh('nightstop_print_sheet', 0.20));
    cedarForest(anchors.cedars, anchors.cedarSpecs, ultra);
    forestFloor(root, anchors, ultra);
}
