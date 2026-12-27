/* 石窟水钟 · 唐式莲花漏壶与星盘。分成铸件、座架、钟面以及三件动态总成；
 * 星盘刻线、莲瓣、铜钉、镶嵌和管线都在建场时入批。 */
import { THREE } from '../threeRef.js';
import {
    WaterclockParts, TAU, gold, brass, copper, bronze, oxide, jade, ink, lacquer, point,
} from '../assets/waterclockCraft.js';
import { VESSELS, PINION, PITCH } from './waterclockFlow.js';

const dialX = 0.29, dialY = 4.79;
const gearZ = 0.55, rackX = dialX - PINION - 0.06;
const metal = { roughness: 0.35, metalness: 0.46 };
const pale = 0xffe8b5;

function calendar(root, ultra) {
    const disk = new WaterclockParts();
    const n = ultra ? 96 : 60;
    // Cast case, vitreous enamel, turned bezel and an inner constellation.
    disk.round(bronze, dialX, dialY, -0.84, 1.94, 0.42, n);
    disk.round(oxide, dialX, dialY, -0.57, 1.88, 0.18, n);
    disk.round(ink, dialX, dialY, -0.456, 1.66, 0.074, n);
    disk.round(0x153f49, dialX, dialY, -0.404, 1.21, 0.04, n);
    for (const [r, wire, tint, z] of [
        [1.925, 0.05, brass, -0.66], [1.85, 0.053, gold, -0.48],
        [1.71, 0.017, brass, -0.47], [1.65, 0.037, gold, -0.42],
        [1.275, 0.014, copper, -0.412], [1.208, 0.032, brass, -0.386],
        [1.04, 0.009, jade, -0.384], [0.72, 0.019, oxide, -0.384],
        [0.48, 0.013, gold, -0.384],
    ]) disk.hoop(tint, dialX, dialY, z, r, wire, n, true);
    for (let i = 0; i < 40; i++) {
        const a = i * TAU / 40, c = Math.cos(a), s = Math.sin(a);
        const major = i % 5 === 0;
        disk.inlay(major ? gold : pale, dialX, dialY, -0.407, a, major ? 1.30 : 1.43,
            1.595, major ? 0.014 : 0.011, major ? 0.067 : 0.02);
        if (major) {
            disk.inlay(jade, dialX, dialY, -0.399, a, 1.41, 1.565, 0.008, 0.034);
            disk.inlay(brass, dialX, dialY, -0.368, a, 0.42, 1.146, 0.084, 0.005);
            disk.inlay(gold, dialX, dialY, -0.358, a, 0.48, 0.92, 0.038, 0.003);
        } else if (ultra) {
            disk.inlay(copper, dialX, dialY, -0.378, a, 0.52, 0.652, 0.018, 0.003);
        }
        if (i % 2 === 0) {
            disk.stud(i % 10 ? brass : pale, dialX + 1.777 * s, dialY + 1.777 * c, -0.459,
                i % 10 ? 0.038 : 0.072, 0.064, 'z');
        }
        if (ultra) {
            disk.inlay(copper, dialX, dialY, -0.414, a + TAU / 80, 1.527, 1.594, 0.009, 0.009);
            disk.inlay(bronze, dialX, dialY, -0.473, a + TAU / 40, 1.72, 1.834, 0.016, 0.059);
            disk.inlay(gold, dialX, dialY, -0.472, a + TAU / 40, 1.746, 1.822, 0.006, 0.036);
        }
    }
    // Uneven little stars on the enamel, grouped by constellation rather
    // than scattered over the face. The spokes remain unbroken.
    for (let i = 0; i < 8; i++) {
        const a = TAU * (i + 0.5) / 8;
        let prev;
        for (let j = 0; j < (ultra ? 5 : 3); j++) {
            const angle = a + (j - 2) * 0.087;
            const r = 0.87 + 0.095 * Math.cos(i * 3.71 + j * 4.12);
            const p = [dialX + r * Math.sin(angle), dialY + r * Math.cos(angle), -0.364];
            disk.stud(j === 2 ? pale : gold, ...p, j === 2 ? 0.04 : 0.017, 0.036, 'z');
            if (prev) disk.rod(0xbc9056, 0.0065, prev, p);
            prev = p;
        }
    }
    const shell = disk.finish(root, 'orrery', { roughness: 0.43, metalness: 0.35 });
    shell.userData.noOutline = shell.userData.noMerge = false;

    const needle = new WaterclockParts();
    needle.round(brass, 0, 0, 0, 0.336, 0.095, 36);
    needle.round(ink, 0, 0, 0.05, 0.283, 0.038, 32);
    needle.rod(copper, 0.047, [0, -0.785, 0], [0, 1.40, 0]);
    needle.inlay(gold, 0, 0, 0.048, 0, 0.17, 1.30, 0.119, 0.052);
    needle.inlay(pale, 0, 0, 0.05, 0, 1.22, 1.56, 0.12, 0.007);
    needle.inlay(lacquer, 0, 0, 0.058, 0, 0.23, 1.291, 0.073, 0.024);
    needle.inlay(0xff6328, 0, 0, 0.06, 0, 1.24, 1.49, 0.071, 0.004);
    needle.round(lacquer, 0, -0.772, 0, 0.126, 0.073, 20);
    needle.hoop(gold, 0, -0.772, 0.042, 0.119, 0.023, 20, true);
    const hand = needle.finish(root, 'hand', metal);
    hand.position.set(dialX, dialY, -0.257);
    return hand;
}

function gearbox(root, frame) {
    const b = new WaterclockParts();
    b.round(bronze, 0, 0, -0.34, 0.091, 0.819, 20);
    b.round(brass, 0, 0, 0, PINION - 0.019, 0.124, 40);
    b.round(ink, 0, 0, 0.065, 0.206, 0.026, 32);
    b.hoop(gold, 0, 0, 0.078, 0.199, 0.014, 32, true);
    b.round(copper, 0, 0, 0.103, 0.124, 0.073, 16);
    b.round(gold, 0, 0, 0.15, 0.076, 0.037, 6);
    b.round(jade, 0, 0, 0.175, 0.051, 0.019, 10);
    for (let i = 0; i < 20; i++) {
        const a = TAU * i / 20;
        const tooth = new THREE.BoxGeometry(0.044, 0.031, 0.12).rotateZ(a);
        b.add(tooth, gold, PINION * Math.cos(a), PINION * Math.sin(a), 0);
        if (i % 4 === 0) b.inlay(gold, 0, 0, 0.088, a, 0.111, 0.19, 0.036, 0.015);
    }
    const pinion = b.finish(root, 'pinion', metal);
    pinion.position.set(dialX, dialY, gearZ);

    // The float rides on the surface. Pitch and pinion radius come from
    // the same arc length as the hand, so the teeth never slide apart.
    const f = new WaterclockParts();
    f.turned(rackX, 0, gearZ, [
        [-0.164, 0.041, bronze], [-0.112, 0.216, copper], [-0.024, 0.303, brass],
        [0.037, 0.305, gold], [0.068, 0.293, copper], [0.085, 0.264, lacquer],
        [0.122, 0.223, brass], [0.173, 0.165, gold], [0.193, 0.114, copper],
        [0.261, 0.091, brass], [0.281, 0.064, gold], [0.284, 0.035, bronze],
    ], 36);
    f.hoop(gold, rackX, 0.029, gearZ, 0.303, 0.018, 36);
    f.stud(gold, rackX, 0.87, gearZ, 0.046, 1.18);
    f.box(oxide, rackX, 2.038, gearZ, 0.075, 1.354, 0.122);
    f.box(brass, rackX, 2.038, gearZ + 0.062, 0.041, 1.355, 0.016);
    for (let i = -11; i <= 3; i++) {
        f.box(brass, rackX + 0.056, dialY - 2.38 + (2 * i + 1) * PITCH, gearZ, 0.042, 0.038, 0.10);
    }
    f.stud(gold, rackX, 2.74, gearZ, 0.078, 0.086);
    const rack = f.finish(root, 'rack', metal);

    // Cantilever the guides from the bezel, not the face: the hand's
    // entire 1.56 m sweep stays behind the bridge without clipping it.
    const lugX = -0.615, lugY = 3.181;
    frame.stud(oxide, lugX, lugY, -0.439, 0.122, 0.17, 'z');
    frame.rod(bronze, 0.055, [lugX, lugY, -0.417], [lugX, lugY, gearZ]);
    frame.stud(brass, lugX, lugY, gearZ, 0.086, 0.163, 'z');
    frame.stud(gold, lugX, lugY, gearZ + 0.083, 0.045, 0.041, 'z');
    for (const y of [3.28, 3.56]) {
        frame.rod(copper, 0.037, [lugX, lugY, gearZ], [rackX - 0.077, y, gearZ]);
        frame.hoop(brass, rackX, y, gearZ, 0.092, 0.033, 20);
    }
    frame.rod(copper, 0.034, [rackX - 0.092, 3.28, gearZ], [rackX - 0.092, 3.56, gearZ]);
    return { pinion, rack };
}

// Separate the raised, double-lipped edge from its foot. The clepsydra
// itself has open bronze ribs: the blue band between them is actual water.
function reservoir(b, { x, z, r, rim }, clear, ultra) {
    const n = ultra ? 64 : 36;
    const base = rim - (clear ? 1.05 : 0.82);
    const h = rim - base;
    b.turned(x, base, z, [
        [-0.10, r * 0.54, bronze], [-0.079, r * 0.59, brass], [-0.026, r * 0.59, gold],
        [0.018, r * 0.52, copper], [0.066, r * 0.55, bronze], [0.148, r * 0.82, oxide],
        [0.265, r + 0.036, jade], [0.305, r + 0.055, copper], [0.361, r + 0.057, gold],
        [0.386, r + 0.014, brass], [0.386, r - 0.026, bronze],
    ], n);
    if (!clear) {
        b.turned(x, base, z, [[0.33, r + 0.006, bronze], [0.47, r + 0.023, copper],
            [0.612, r + 0.024, oxide], [h - 0.012, r + 0.001, jade]], n);
    }
    b.turned(x, rim, z, [
        [-0.112, r + 0.008, bronze], [-0.08, r + 0.066, copper], [-0.02, r + 0.095, brass],
        [0.015, r + 0.084, gold], [0.025, r - 0.006, gold], [-0.013, r - 0.012, bronze],
        [-0.132, r - 0.012, oxide],
    ], n);
    const ribs = clear ? 16 : 12;
    for (let i = 0; i < ribs; i++) {
        const a = (i + 0.5) * TAU / ribs;
        const s = Math.sin(a), c = Math.cos(a);
        const cx = x + s * (r + 0.018), cz = z + c * (r + 0.018);
        b.stud(brass, cx, base + h * 0.61, cz, 0.042, h - 0.414);
        b.stud(gold, cx, rim - 0.143, cz, 0.066, 0.056);
        // Faceted lotus petals under the lower band, with a gilded ridge.
        const petal = (angle, y, rad, shade) => b.vertex(
            point(x + Math.sin(angle) * rad, base + y, z + Math.cos(angle) * rad), shade);
        const p = petal(a, 0.051, r * 0.54, brass);
        petal(a - 2.73 / ribs, 0.181, r * 0.907, oxide);
        petal(a, 0.187, r * 0.966, gold);
        petal(a + 2.73 / ribs, 0.181, r * 0.907, jade);
        petal(a, 0.306, r + 0.076, brass);
        b.indices.push(p, p + 2, p + 1, p + 2, p + 4, p + 1, p, p + 3, p + 2, p + 3, p + 4, p + 2);
        if (ultra) b.stud(copper, cx, rim - 0.001, cz, 0.026, 0.084);
    }
    if (clear) {
        // Jointed brass measuring rule, anchored between both rolled lips.
        b.slab(bronze, x, 2.518, z + r + 0.046, 0.172, 0.619, 0.056, 0.012);
        for (let i = 0; i <= 10; i++) {
            b.box(gold, x - (i % 5 ? 0.022 : 0), 2.38 + PITCH * i, z + r + 0.076,
                i % 5 ? 0.081 : 0.133, 0.01, 0.012);
        }
    }
    // Each bowl has a continuous flared pedestal, not a floating rim.
    b.turned(x, 0, z, [
        [-0.17, r * 0.72, bronze], [0.115, r * 0.72, oxide], [0.19, r * 0.54, brass],
        [0.216, r * 0.48, copper], [base - 0.14, r * 0.39, oxide], [base - 0.08, r * 0.48, brass],
        [base - 0.026, r * 0.56, gold],
    ], n / 2);
}

function column(b, ultra) {
    const { x, z } = VESSELS[1];
    for (let i = 0; i < 12; i++) {
        const a = (i + 0.5) * TAU / 12;
        b.local([x, 0, z, a], part => {
            part.rod(oxide, 0.066, [0, 0.268, 0.668], [0, 1.662, 0.566]);
            part.rod(brass, 0.023, [0, 0.308, 0.731], [0, 1.633, 0.631]);
            part.stud(copper, 0, 0.277, 0.667, 0.085, 0.147);
            part.stud(gold, 0, 1.603, 0.572, 0.086, 0.121);
            if (!ultra) return;
            for (const s of [-1, 1]) {
                part.rod(copper, 0.031, [0, 1.41, 0.629], [0.141 * s, 1.216, 0.635]);
                part.rod(gold, 0.024, [0.141 * s, 1.216, 0.635], [0, 0.951, 0.667]);
            }
        });
    }
    for (const [y, r, w, tint] of [
        [0.138, 0.938, 0.037, gold], [0.259, 0.721, 0.052, bronze], [0.431, 0.695, 0.039, brass],
        [0.833, 0.649, 0.044, copper], [1.504, 0.628, 0.03, brass], [1.683, 0.626, 0.051, bronze],
    ]) b.hoop(tint, x, y, z, r, w, 32);
    // Recess a tablet between the two front ribs.
    b.slab(brass, x, 1.181, z + 0.721, 1.298, 0.564, 0.124, 0.063);
    b.slab(ink, x, 1.181, z + 0.783, 1.232, 0.508, 0.038, 0.027);
    for (const k of [-1, 1]) {
        b.rod(bronze, 0.048, [x + k * 0.392, 1.187, z + 0.34], [x + k * 0.543, 1.178, z + 0.76]);
        for (const y of [1.033, 1.324]) b.stud(gold, x + k * 0.558, y, z + 0.799, 0.027, 0.024, 'z');
    }
}

// Only the tablet carries track data. Changing play/pause or reusing
// metadata must not allocate a texture, invalidate geometry or redraw ink.
function tablet(root) {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 192;
    const pen = canvas.getContext('2d');
    if (!pen) return null;
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.046, 0.392),
        new THREE.MeshBasicMaterial({ map }));
    plate.position.set(VESSELS[1].x, 1.181, VESSELS[1].z + 0.806);
    plate.name = 'waterclock_tablet';
    plate.userData.noMerge = plate.userData.noOutline = true;
    root.add(plate);
    let lastTitle, lastArtist;
    function update(meta) {
        const title = meta?.diegeticEnabled && meta.title ? String(meta.title).trim().slice(0, 128) : '';
        const artist = title && meta.artist ? String(meta.artist).trim().slice(0, 128) : '';
        if (title === lastTitle && artist === lastArtist) return;
        lastTitle = title;
        lastArtist = artist;
        pen.fillStyle = '#112128';
        pen.fillRect(0, 0, 512, 192);
        pen.strokeStyle = '#bb9053';
        pen.lineWidth = 4;
        pen.strokeRect(6, 6, 500, 180);
        if (title) {
            pen.textAlign = 'center';
            pen.textBaseline = 'middle';
            pen.fillStyle = '#ffdd98';
            pen.font = 'bold 66px serif';
            pen.fillText(title, 256, artist ? 69 : 96, 466);
            pen.font = '42px serif';
            pen.fillStyle = '#90c8c1';
            pen.fillText(artist, 256, 139, 470);
        } else {
            for (let i = -3; i <= 3; i++) {
                const x = 256 + i * 61, h = 64 - Math.abs(i) * 13;
                pen.beginPath();
                pen.moveTo(x - 21, 96);
                pen.lineTo(x, 96 - h);
                pen.lineTo(x + 21, 96);
                pen.lineTo(x, 96 + h);
                pen.closePath();
                pen.stroke();
            }
        }
        map.needsUpdate = true;
    }
    update();
    return update;
}

function outlet(b, from, [x, y, z], ultra) {
    const cx = from.x, cz = from.z;
    const r = from.r, span = Math.hypot(x - cx, z - cz);
    const nx = (x - cx) / span, nz = (z - cz) / span;
    const line = (dist, level) => [cx + nx * dist, level, cz + nz * dist];
    const path = [line(r * 0.88, y + 0.251), line(span - 0.34, y + 0.174),
        line(span - 0.12, y + 0.146), [x, y + 0.073, z], [x, y, z]];
    const tube = new THREE.CatmullRomCurve3(path.map(p => point(...p)));
    b.add(new THREE.TubeGeometry(tube, 15, 0.106, ultra ? 12 : 8), copper, 0, 0, 0);
    b.rod(oxide, 0.176, line(r - 0.042, y + 0.246), line(r + 0.085, y + 0.233));
    b.rod(brass, 0.187, line(r + 0.081, y + 0.233), line(r + 0.128, y + 0.226));
    b.hoop(gold, x, y + 0.134, z, 0.149, 0.019, 18);
    if (ultra) {
        b.rod(brass, 0.024, line(r * 0.91, y + 0.352), line(span - 0.078, y + 0.248));
        for (const f of [0, 0.54, 0.92]) {
            const d = r + 0.037 + f * (span - r - 0.21), h = y + 0.25 - f * 0.092;
            b.rod(gold, 0.132, line(d, h), line(d + 0.036, h - 0.004));
        }
    }
    b.stud(oxide, x, y + 0.078, z, 0.152, 0.157);
    b.stud(gold, x, y + 0.027, z, 0.167, 0.051);
    b.stud(ink, x, y + 0.002, z, 0.083, 0.017);
}

// A long-snouted bronze beast is worked into the spring's mouth.
function fountain(b, ultra) {
    const [x, y, z] = VESSELS[0].tip;
    b.stud(oxide, x, y + 0.39, z - 1.22, 0.216, 1.804, 'z');
    for (let i = 0; i < 5; i++) b.stud(brass, x, y + 0.39, z - 0.67 - i * 0.33, 0.261, 0.062, 'z');
    b.slab(oxide, x, y + 0.409, z - 0.385, 0.71, 0.611, 0.689, 0.132);
    b.slab(copper, x, y + 0.259, z - 0.048, 0.53, 0.331, 0.64, 0.091);
    b.slab(gold, x, y + 0.11, z - 0.039, 0.55, 0.079, 0.583, 0.026);
    b.stud(bronze, x, y + 0.04, z, 0.119, 0.08);
    b.hoop(brass, x, y + 0.013, z, 0.119, 0.026, 16);
    for (const s of [-1, 1]) {
        b.stud(gold, x + 0.256 * s, y + 0.469, z - 0.053, 0.099, 0.069, 'z');
        b.stud(ink, x + 0.251 * s, y + 0.473, z - 0.009, 0.048, 0.053, 'z');
        b.stud(bronze, x + 0.131 * s, y + 0.273, z + 0.258, 0.065, 0.047, 'z');
        b.pipe(brass, 0.052, [[x + 0.21 * s, y + 0.61, z - 0.404],
            [x + 0.39 * s, y + 0.806, z - 0.584], [x + 0.425 * s, y + 0.869, z - 0.905]], 11);
        b.pipe(gold, 0.041, [[x + 0.092 * s, y + 0.522, z - 0.031], [x + 0.29 * s, y + 0.62, z],
            [x + 0.434 * s, y + 0.584, z - 0.25]], 10);
        if (ultra) b.pipe(copper, 0.023, [[x + 0.178 * s, y + 0.236, z + 0.201],
            [x + 0.52 * s, y + 0.106, z + 0.072], [x + 0.66 * s, y + 0.342, z - 0.287],
            [x + 0.461 * s, y + 0.391, z - 0.52]], 20);
    }
}

function trestle(b, ultra) {
    for (const side of [-1, 1]) {
        const x = dialX + side * 1.345;
        b.slab(ink, x, 3.185, -1.113, 0.266, 6.54, 0.286, 0.035);
        b.box(copper, x, 3.24, -0.97, 0.067, 6.43, 0.037);
        for (const y of [0.473, 1.858, 2.405, 3.402, 5.936, 6.35]) {
            b.slab(y === 6.35 ? gold : brass, x, y, -1.113, 0.36, 0.111, 0.39, 0.024);
        }
        b.rod(bronze, 0.097, [x, 1.84, -1.113], [dialX, 2.91, -1.113]);
        b.rod(brass, 0.057, [x, 3.45, -1.113], [x + side * 0.416, 4.47, -0.932]);
        for (const y of [1.32, 3.867, 6.221]) {
            b.rod(oxide, 0.086, [x, y, -1.113], [x, y, -2.873]);
        }
        // The tall inlet vessel is held by two diagonal bronze stays.
        b.rod(brass, 0.068, [3.42 + side * 0.33, 2.376, 0.18], [3.42 + side * 0.68, 4.221, 0.18]);
        b.rod(copper, 0.083, [3.42, 3.55, 0.18], [3.42 + side * 0.55, 4.039, 0.18]);
    }
    for (const y of [1.89, 2.44, 6.25]) b.slab(bronze, dialX, y, -1.141, 3.353, 0.192, 0.24, 0.022);
    for (const y of [0.38, 0.74, 2.34, 3.01, 3.626]) {
        b.hoop(y < 1 ? copper : gold, 3.42, y, 0.18, 0.44 - y * 0.023, 0.043, 24);
    }
    if (ultra) {
        for (let i = 0; i < 10; i++) {
            const a = TAU * i / 10, c = Math.cos(a), s = Math.sin(a);
            b.rod(copper, 0.028, [3.42 + 0.41 * s, 0.633, 0.18 + 0.41 * c],
                [3.42 + 0.368 * s, 3.65, 0.18 + 0.368 * c]);
        }
    }
}

export function buildTimepiece(root, ultra, isPreview) {
    const hand = calendar(root, ultra);
    const frame = new WaterclockParts(), bowls = new WaterclockParts();
    const { rack, pinion } = gearbox(root, frame);
    for (let i = 0; i < 3; i++) {
        reservoir(bowls, VESSELS[i], i === 1, ultra);
        outlet(bowls, VESSELS[i], VESSELS[i + 1].tip, ultra);
    }
    fountain(bowls, ultra);
    column(bowls, ultra);
    trestle(frame, ultra);
    bowls.finish(root, 'castings', metal);
    const support = frame.finish(root, 'scaffold', { roughness: 0.42, metalness: 0.29 });
    support.userData.noMerge = support.userData.noOutline = false;
    return { rack, pinion, hand, updatePlate: isPreview ? null : tablet(root) };
}
