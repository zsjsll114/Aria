/* Hand-built finish of the Showa bus stop. Local coordinates are in metres;
 * the sheet, structure and details each submit once across the entire block. */
import { THREE } from '../threeRef.js';
import { CraftBatch, PrintSheet, RIGHT } from './nightstopSubwayCraft.js';

const TEAL = 0x31665e;
const COPPER = 0xba8353;
const OLD_BRASS = 0xd7ae6d;
const OAK = 0x714b35;
const WALNUT = 0x3a2523;
const RUBBER = 0x172327;
const STEEL = 0x758080;
const NICKEL = 0xc0bfb0;
const SIDES = [-1, 1];

function printAdvertisements(sheet) {
    const type = (ctx, label, color, y, size, font = 'sans-serif') => {
        ctx.fillStyle = color;
        ctx.font = 'bold ' + size + 'px ' + font;
        ctx.fillText(label, 128, y, 213);
    };
    // Two different silk-screen postcards, not an external poster or a photo.
    for (let variant = 0; variant < 2; variant++) {
        sheet.design(variant, '#e8ddc3', ctx => {
            ctx.fillStyle = variant ? '#e5955a' : '#7baba0';
            ctx.fillRect(18, 16, 220, 154);
            ctx.fillStyle = variant ? '#ffe5a5' : '#efe5b7';
            ctx.beginPath();
            ctx.arc(variant ? 77 : 162, 59, 28, 0, Math.PI * 2);
            ctx.fill();
            for (let i = 0; i < 4; i++) {
                ctx.fillStyle = (variant
                    ? ['#d36240', '#a54538', '#6b3035', '#332635']
                    : ['#48787b', '#376067', '#214a53', '#142e38'])[i];
                ctx.beginPath();
                ctx.moveTo(18, 169);
                for (let j = 0; j <= 10; j++) {
                    ctx.lineTo(18 + j * 22, 87 + i * 21 + Math.sin(j * 0.96 + i * 2.34 + variant) * (25 - i * 2));
                }
                ctx.lineTo(238, 169);
                ctx.fill();
            }
            ctx.fillStyle = '#fbdda1';
            for (let j = 0; j < 6; j++) ctx.fillRect(53 + j * 14, 155 - j * 1.2, 9, 4);
            type(ctx, variant ? '紅葉の里' : '山の湯', '#203638', 196, 38, 'serif');
            type(ctx, variant ? 'AUTUMN  •  11 / 03' : 'ONSEN  •  BUS 06', '#883d2b', 231, 16);
        });
    }
    sheet.design(2, '#19544f', ctx => {
        ctx.strokeStyle = '#ead9a3';
        ctx.lineWidth = 4;
        ctx.strokeRect(11, 11, 234, 234);
        type(ctx, '旧街道線', '#f4ddb4', 49, 38);
        type(ctx, '06', '#fff3d7', 135, 123);
        type(ctx, 'NIGHT   BUS', '#e3b983', 215, 24);
    });
    sheet.design(3, '#eae1cd', ctx => {
        ctx.fillStyle = '#a43928';
        ctx.fillRect(0, 0, 256, 63);
        type(ctx, '運行のお知らせ', '#fff3dc', 32, 26);
        for (let i = 0; i < 8; i++) {
            ctx.fillStyle = i === 3 ? '#ac4a2b' : '#504942';
            ctx.fillRect(28, 82 + i * 13, 190 - (i * 23 % 49), i === 3 ? 6 : 3);
        }
        type(ctx, '終  B U S  22 : 10', '#243637', 214, 21);
    });
    sheet.design(4, '#983433', ctx => {
        for (let i = 0; i < 4; i++) {
            ctx.fillStyle = '#f4dfb4';
            ctx.font = 'bold 49px serif';
            ctx.save();
            ctx.translate(128, 50 + i * 52);
            ctx.scale(3.2, 1);
            ctx.fillText('山田商店'[i], 0, 0);
            ctx.restore();
        }
        ctx.strokeStyle = '#d3b68a';
        ctx.lineWidth = 3;
        ctx.strokeRect(16, 10, 224, 236);
    });
    sheet.design(5, '#8c2922', ctx => {
        type(ctx, '山の便り', '#fff1ce', 131, 116, 'serif');
        ctx.fillStyle = '#efcf96';
        ctx.fillRect(28, 28, 200, 6);
        ctx.fillRect(28, 219, 200, 6);
    });
    sheet.design(6, '#e1d3ab', ctx => {
        type(ctx, '注意', '#8d2e18', 124, 162);
    });
    sheet.design(7, '#b5c6b7', ctx => {
        ctx.fillStyle = '#173f3b';
        for (let i = 0; i < 12; i++) {
            const x = 48 + (i % 3) * 80;
            const y = 32 + Math.floor(i / 3) * 63;
            ctx.fillRect(x - 32, y - 23, 64, 46);
            ctx.fillStyle = '#fffbea';
            ctx.font = 'bold 34px sans-serif';
            ctx.fillText('123456789*0#'[i], x, y);
            ctx.fillStyle = '#173f3b';
        }
    });
    sheet.design(8, '#482325', ctx => {
        type(ctx, '奉 納', '#edcf94', 129, 110, 'serif');
    });
    sheet.design(9, '#334655', ctx => {
        type(ctx, '旧道入口', '#faf0ce', 96, 74, 'serif');
        type(ctx, 'K Y U D O    /    0 6', '#ddbb82', 191, 24);
    });
}

function enamelMaps(b, ink, shelter) {
    ink.design(11, '#eadcba', c => {
        c.fillStyle = '#214737';
        c.fillRect(4, 4, 248, 44);
        c.fillStyle = '#f8efd0';
        c.font = 'bold 23px serif';
        c.fillText('時刻表   旧街道線', 128, 27);
        c.font = 'bold 16px monospace';
        const rows = ['06   12  38  55', '07   05  20  52', '08   04  43  58',
            '10   06  40  59', '12   12  45  53', '15   08  22  43',
            '17   03  25  49', '19   11  36  55', '21   07  23  44', '22   10        '];
        for (let i = 0; i < rows.length; i++) {
            c.fillStyle = i % 2 ? '#d2c7a8' : '#f2e4c4';
            c.fillRect(10, 51 + 19 * i, 236, 19);
            c.fillStyle = i === 9 ? '#a3352c' : '#2f3f35';
            c.fillText(rows[i], 126, 61 + 19 * i);
        }
        c.fillStyle = '#748270';
        c.fillRect(80, 50, 2, 191);
    });
    ink.design(12, '#cbb992', c => {
        c.fillStyle = '#66281f';
        c.fillRect(0, 0, 256, 40);
        c.fillStyle = '#fff0c9';
        c.font = 'bold 22px serif';
        c.fillText('山間町営バス 路線図', 128, 22, 229);
        c.lineJoin = 'round';
        c.lineCap = 'round';
        for (const [color, width, points] of [
            ['#a7c7c2', 14, [[-5, 88], [27, 117], [113, 117], [160, 164], [160, 262]]],
            ['#ba6942', 5, [[69, 177], [142, 177], [174, 209], [257, 209]]],
            ['#266357', 7, [[19, 220], [64, 177], [108, 177], [178, 107], [178, 73], [235, 73]]],
        ]) {
            c.strokeStyle = color;
            c.lineWidth = width;
            c.beginPath();
            for (const [x, y] of points) c.lineTo(x, y);
            c.stroke();
        }
        c.font = 'bold 14px serif';
        for (const [x, y, name] of [[31, 208, '山田'], [86, 177, '熊野町'], [137, 148, '旧道入口'],
            [178, 92, '山の湯'], [223, 73, '峠'], [202, 209, '町役場']]) {
            c.fillStyle = name === '旧道入口' ? '#b74222' : '#f9e9be';
            c.lineWidth = 3;
            c.strokeStyle = '#293d3e';
            c.beginPath();
            c.arc(x, y, name === '旧道入口' ? 9 : 5, 0, Math.PI * 2);
            c.fill();
            c.stroke();
            c.fillStyle = '#132326';
            c.fillText(name, x === 178 ? 138 : x, y + (x < 100 || x === 202 ? 21 : -19));
        }
    });
    // Stand the paper behind a shallow folded lip; rear wall ends at x=-.549.
    for (const [tile, z, w, h, y] of [[11, 0.977, 0.701, 1.041, 1.521], [12, 0.074, 0.759, 0.923, 1.537]]) {
        b.local([-0.527, y, z, RIGHT], f => {
            f.box(WALNUT, 0, 0, 0, w + 0.051, h + 0.051, 0.045);
            f.rim(0x8d7958, 0, 0, 0.028, w + 0.042, h + 0.042, 0.024, 0.027);
            for (const s of SIDES) f.stud(NICKEL, s * (w / 2 - 0.033), h / 2 - 0.031, 0.026, 0.009, 0.014, 'z');
        });
        ink.place(tile, shelter, -0.502, y, z, w, h, RIGHT);
    }
}

function shelterJoinery(b, ink, shelter, ultra) {
    enamelMaps(b, ink, shelter);
    // Brass bead and worn enamel edge on the thin, live-updating stop sign.
    for (const side of SIDES) {
        const z = side * 1.52;
        const edge = side * 1.72;
        b.box(TEAL, 1.09, 2.3, edge, 0.015, 0.30, 0.025);
        b.box(COPPER, 1.088, 2.30 + side * 0.138, 0, 0.022, 0.018, 3.46);
        b.box(0x6e8e7b, 0.957, 1.14, z, 0.014, 2.00, 0.016);
        b.box(0x405b51, 0.15, 0.135, z, 1.49, 0.086, 0.065);
        b.box(0x9f845e, 0.15, 0.965, z, 1.51, 0.015, 0.076);
        b.box(0x71938a, 0.15, 0.93, z, 1.51, 0.018, 0.075);
        for (const y of [2.20, 2.40]) {
            b.stud(OLD_BRASS, 1.099, y, edge * 0.977, 0.012, 0.012, 'x');
        }
        for (const y of [0.18, 0.94, 2.10]) {
            b.box(TEAL, 0.92, y, z, 0.093, 0.067, 0.095);
            b.stud(NICKEL, 0.971, y, z, 0.012, 0.015, 'x');
        }
        for (let i = 0; i < 9; i++) {
            const x = -0.49 + i * 0.16;
            b.box(i % 2 ? 0x254b41 : 0x486857, x, 0.52, z, 0.022, 0.70, 0.063);
        }
        for (const x of [-0.62, 0.92]) {
            for (const dz of SIDES) {
                b.stud(STEEL, x + 0.05, 0.117, z + dz * 0.046, 0.012, 0.022);
            }
        }
        // Drip edge, bracketed folded cap, tubes and supporting sockets.
        b.box(0x536e64, 0.19, 2.255, side * 0.735, 0.13, 0.09, 0.053);
        b.stud(NICKEL, 0.18, 2.23, side * 0.705, 0.031, 0.038, 'z');
        b.rod(STEEL, 0.014, [0.75, 2.26, z], [0.92, 1.98, z]);
        b.rod(0x93816b, 0.016, [1.042, 2.18, z], [0.865, 2.30, z]);
        // Mitred end standards on the wooden bench and shaped tubular armrests.
        const end = side * 1.081;
        b.pipe(0x836352, 0.018, [[-0.398, 0.78, end], [-0.32, 0.66, end], [-0.08, 0.65, end],
            [-0.046, 0.60, end], [-0.046, 0.455, end]], 9);
        b.box(0x775039, -0.20, 0.663, end, 0.22, 0.022, 0.057);
        b.box(0x916c50, -0.424, 0.88 + side * 0.085, 0, 0.010, 0.009, 2.28);
        b.stud(STEEL, 0.76, 0.20 + side * 0.023, 1.24, 0.12, 0.014);
    }
    b.stud(0x4a473e, 0.68, 0.10, -1.32, 0.127, 0.017);
    // Keep timetable and map uncovered. The lower wall and the third bay carry
    // a small service plaque and a period travel print, set in timber channels.
    const posterZ = -0.99;
    b.local([-0.529, 1.62, posterZ, RIGHT], frame => {
        frame.box(WALNUT, 0, 0, 0, 0.67, 0.89, 0.048);
        frame.rim(COPPER, 0, 0, 0.032, 0.68, 0.90, 0.019, 0.026);
        for (const k of SIDES) frame.stud(OLD_BRASS, k * 0.29, 0.40, 0.033, 0.013, 0.018, 'z');
    });
    ink.place(0, shelter, -0.501, 1.62, posterZ, 0.627, 0.844, RIGHT);
    b.box(0x18483e, -0.519, 1.12, -0.98, 0.061, 0.075, 0.59);
    b.box(0x486d65, 0.922, 1.58, 1.52, 0.095, 0.24, 0.157);
    ink.place(2, shelter, 0.973, 1.58, 1.52, 0.145, 0.224, RIGHT);
    b.box(0x264b42, -0.53, 0.944, 0.02, 0.065, 0.042, 1.75);
    for (let i = 0; i < 3; i++) {
        const x = -0.36 + i * 0.142;
        b.box(0x977458, x + 0.061, 0.467, 0, 0.006, 0.011, 2.27);
    }
    for (const z of [-0.92, 0, 0.92]) {
        b.rod(0x63514d, 0.012, [-0.073, 0.2, z], [-0.402, 0.426, z]);
        for (const x of [-0.36, -0.076]) b.stud(0x958373, x, 0.477, z, 0.009, 0.004);
    }
    b.box(0x8b8371, 1.033, 0.07, 0, 0.024, 0.026, 3.33);
    for (let k = -7; k <= 7; k++) b.box(0x454847, 1.035, 0.073, k * 0.211, 0.023, 0.021, 0.015);
    b.stud(0xb48e5f, 0.76, 0.613, 1.24, 0.102, 0.02);
    b.stud(0x4e5555, 0.76, 0.365, 1.24, 0.114, 0.109);
    // Lower legs and hinge of basket; the perforated existing shell remains visible.
    for (let j = 0; j < 6; j++) {
        const a = j * Math.PI / 3, c = Math.cos(a), s = Math.sin(a);
        b.rod(RUBBER, 0.005, [0.68 + c * 0.124, 0.088, -1.32 + s * 0.124],
            [0.68 + c * 0.154, 0.496, -1.32 + s * 0.154]);
    }
    if (!ultra) return;
    // Topstitching and piping: conform to the billowed cushion instead of floating.
    b.local([-0.20, 0.502, -0.78, 0.12], pad => {
        const path = [[-0.15, -0.206], [0.15, -0.206], [0.179, -0.18], [0.179, 0.18], [0.15, 0.207],
            [-0.15, 0.207], [-0.179, 0.18], [-0.179, -0.18], [-0.15, -0.206]];
        for (let i = 1; i < path.length; i++) {
            const [x, z] = path[i], [px, pz] = path[i - 1];
            pad.rod(0xb59ba9, 0.0045, [px, -0.002, pz], [x, -0.002, z]);
        }
        for (const x of SIDES) for (const z of SIDES) {
            pad.stud(0x8a779a, x * 0.075, 0.024, z * 0.09, 0.008, 0.008);
        }
    });
    for (let i = -10; i <= 10; i++) {
        b.stud(i % 3 ? 0x846f59 : 0xbdb5a1, 0.93, 2.366, i * 0.155, 0.012, 0.039);
    }
}

/** Warm paper is brightest just behind the lattice, never a uniformly
 * emissive rectangle. All windows and lanterns share the same unlit draw. */
function paperLights(root, house, shrine, ultra) {
    const b = new CraftBatch();
    const pane = (x, y, z, w, h, tint, strength) => {
        for (let j = 0; j <= 4; j++) {
            for (let i = 0; i <= 8; i++) {
                const u = i / 8, t = j / 4;
                const light = Math.max(0, 1 - (u - 0.37) ** 2 * 2.9 - (t - 0.54) ** 2 * 2.3);
                const index = b.vertex(new THREE.Vector3(x + w * (u - 0.5), y + h * (t - 0.5), z),
                    tint, strength * (0.33 + light * (i % 2 ? 0.8 : 0.65)));
                if (j && i) b.quad(index - 10, index - 9, index, index - 1);
            }
        }
    };
    b.local(house, () => {
        pane(-0.34, 1.44, 1.931, 1.94, 1.21, 0xffb661, 0.85);
        pane(-0.932, 3.865, 1.937, 1.074, 1.02, 0xfea456, 1.10);
        pane(0.25, 3.55, 1.908, 0.603, 0.49, 0xffab67, 0.31);
        b.local([0, 0, -1.926, Math.PI], () => pane(0.778, 4.304, 0, 1.18, 0.554, 0xffbd70, 0.50));
        if (ultra) {
            const paper = 0xff7229;
            const rows = [];
            for (let j = -6; j <= 6; j++) {
                rows.push([j * 0.033, (0.135 - 0.0014 * j * j) * (j % 2 ? 1 : 0.966),
                    j % 2 ? paper : 0xe3381a]);
            }
            b.turned(1.544, 2.484, 2.183, rows, 14);
        }
    });
    b.local(shrine, () => {
        for (const side of SIDES) {
            b.local([0.827 * side, 0.894, 0, side * RIGHT], () => pane(0, 0, 0, 0.815, 0.60, 0xffb149, 0.62));
        }
    });
    const mesh = b.mesh('nightstop_paper_diffusers');
    mesh.material.dispose();
    mesh.material = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide });
    root.add(mesh);
}

/** Sliding cedar shutters, a shallow flower balcony and the copper drip
 * course are built out from the wall, not painted over its timber grain. */
function gableFront(b, ultra) {
    const x = -0.932;
    b.rim(0x935438, x, 3.865, 1.965, 1.220, 1.159, 0.074, 0.117);
    b.box(WALNUT, x, 4.452, 2.080, 1.371, 0.074, 0.389);
    b.box(0x739586, x, 4.489, 2.080, 1.396, 0.031, 0.405);
    b.box(0x926344, x, 4.447, 2.273, 1.375, 0.054, 0.031);
    for (let i = -3; i <= 3; i++) b.box(i ? 0x633625 : OAK, x + 0.133 * i, 3.86, 1.972, i ? 0.017 : 0.036, 1.052, 0.046);
    for (const y of [3.588, 3.838, 4.102]) b.box(WALNUT, x, y, 1.959, 1.076, 0.025, 0.037);
    b.box(0x946449, -0.44, 3.223, 2.103, 2.271, 0.078, 0.485);
    b.box(0x91624b, -0.44, 3.535, 2.317, 2.283, 0.052, 0.052);
    for (const bx of [-1.52, -0.464, 0.626]) {
        b.box(0x5b3927, bx, 3.383, 2.316, 0.056, 0.309, 0.056);
        b.rod(OAK, 0.041, [bx, 3.148, 2.283], [bx, 2.862, 1.956]);
        b.box(WALNUT, bx, 3.145, 2.136, 0.069, 0.095, 0.454);
        b.box(0xcfad71, bx, 3.569, 2.316, 0.056, 0.024, 0.056);
    }
    for (let i = 0; i < 16; i++) b.box(0x744832, -1.467 + 0.136 * i, 3.369, 2.317, 0.021, 0.287, 0.025);
    for (let i = -2; i <= 2; i++) {
        const y = 2.75 + i * 0.176;
        b.box(i % 2 ? 0x623f34 : 0x74503a, -0.449, y, 1.921, 2.328, 0.162, 0.024);
    }
    for (const side of SIDES) {
        // Stacked gable boards follow the rafter line on both sides of the ridge.
        for (const z of [-2.318, 2.318]) {
            b.rod(0x9a704c, 0.027, [0, 6.083, z], [2.294 * side, 4.58, z]);
            b.rod(0x514239, 0.028, [0, 6.011, z], [2.294 * side, 4.508, z]);
            b.box(0x946445, side * 1.54, 5.022, z, 0.124, 0.146, 0.132);
        }
        b.box(0x815337, -0.444 + 1.115 * side, 3.534, 2.111, 0.055, 0.055, 0.451);
        b.box(0x92654a, -0.924 + 0.535 * side, 4.38, 2.063, 0.053, 0.069, 0.351);
    }
    if (!ultra) return;
    // Glazed pots on the sill, each leaf folded along the midrib.
    for (const [px, tint] of [[-1.305, 0x985138], [-0.35, 0x8d975e], [0.396, 0x936042]]) {
        b.turned(px, 3.262, 2.157, [[0, 0.081, tint], [0.155, 0.108, tint], [0.161, 0.116, 0xc88b62],
            [0.186, 0.116, 0xbc7953], [0.186, 0.095, 0xc88b62], [0.174, 0.094, 0x3a2721],
            [0.170, 0.006, 0x34251b]], 12);
        for (let i = 0; i < 15; i++) {
            const a = 2.39996 * i + px, c = Math.cos(a), s = Math.sin(a);
            const h = 0.194 + Math.cos(i * 1.86) * 0.128;
            const tip = i % 4 ? 0x95b665 : 0xced069;
            const v = (u, y, w, tint) => b.vertex(new THREE.Vector3(px + u * c - w * s, 3.432 + y, 2.157 + u * s + w * c), tint);
            const base = v(0, 0, 0, 0x326349);
            const left = v(0.09, h * 0.71, 0.032, 0x528250), right = v(0.09, h * 0.75, -0.032, 0x456b42);
            const ridge = v(0.111, h * 0.75, 0, 0x7c984d);
            const end = v(0.179, h, 0, tip);
            b.quad(base, left, end, ridge);
            b.quad(base, ridge, end, right);
        }
    }
    b.rod(WALNUT, 0.024, [1.544, 2.887, 1.924], [1.544, 2.887, 2.218]);
    b.stud(RUBBER, 1.544, 2.797, 2.183, 0.012, 0.175);
    for (const side of SIDES) {
        b.stud(WALNUT, 1.544, 2.484 + side * 0.215, 2.183, 0.09, 0.042);
        b.stud(OLD_BRASS, 1.544, 2.484 + side * 0.205, 2.183, 0.095, 0.012);
    }
    b.stud(0xba4b2b, 1.544, 2.183, 2.183, 0.015, 0.154);
}

/** The rear kitchen transom, header and compressor cradle are silhouetted
 * against the hip roof in the reverse view. */
function rearYard(b, ink, house, ultra) {
    b.rim(0x78543c, -0.778, 4.304, -1.958, 1.31, 0.668, 0.058, 0.083);
    b.box(0x976844, -0.778, 4.011, -2.043, 1.364, 0.072, 0.254);
    for (let i = -3; i <= 3; i++) {
        b.box(i ? 0x644832 : WALNUT, -0.778 + i * 0.147, 4.304, -1.948, i ? 0.016 : 0.034, 0.554, 0.033);
    }
    b.box(0x432f21, -0.778, 4.307, -1.949, 1.182, 0.021, 0.031);
    for (const x of [0.374, 0.941]) {
        b.box(STEEL, x, 4.042, -2.079, 0.047, 0.041, 0.417);
        b.box(0x636a6c, x, 4.282, -1.921, 0.047, 0.574, 0.079);
        b.rod(STEEL, 0.016, [x, 4.046, -2.19], [x, 4.174, -1.926]);
    }
    b.pipe(0x958169, 0.028, [[1.028, 4.213, -2.077], [1.231, 4.189, -2.073],
        [1.328, 4.268, -2.002], [1.332, 4.504, -1.928]], 8);
    for (let i = 0; i < 3; i++) {
        const y = 0.119 + i * 0.231;
        for (let j = 0; j < 7; j++) {
            const color = [0x757474, 0x777c7d, 0x6b6d71, 0x736f69][(i + 3 * j) % 4];
            const x = -0.689 + 0.38 * j;
            if (i === 2) {
                for (const s of SIDES) b.box(color, x + 0.160 * s, y, -5.759, 0.046, 0.217, 0.025);
                b.box(color, x, y + 0.065, -5.759, 0.366, 0.086, 0.025);
            } else b.box(color, x, y, -5.759, 0.366, 0.217, 0.025);
        }
    }
    if (!ultra) return;
    // Rolled hip caps and overlapping verge collars, following the actual hips.
    for (const side of SIDES) {
        const top = new THREE.Vector3(0.38, 3.97, -4.04);
        const dir = new THREE.Vector3(1.73 * side, -0.89, -1.42);
        for (let i = 0; i < 9; i++) {
            const c = top.clone().addScaledVector(dir, i / 9);
            const d = top.clone().addScaledVector(dir, (i + 1) / 9);
            b.rod(0x505960, 0.087, c.toArray(), d.toArray());
            b.rod(0x7d837e, 0.095, d.clone().addScaledVector(dir, -0.012).toArray(), d.toArray());
        }
    }
    ink.design(10, '#243d3d', c => {
        c.fillStyle = '#ffedd2';
        c.font = 'bold 42px serif';
        c.fillText('山 間 町', 128, 71, 214);
        c.fillRect(30, 108, 196, 7);
        c.font = 'bold 80px serif';
        c.fillText('3 - 8', 128, 173, 202);
    });
    b.box(STEEL, -0.617, 0.302, -5.786, 0.295, 0.179, 0.03);
    ink.place(10, house, -0.617, 0.302, -5.803, 0.274, 0.156, Math.PI);
}

function shopJoinery(b, ink, house, ultra) {
    gableFront(b, ultra);
    rearYard(b, ink, house, ultra);
    // Timber corner joints, board seams, overhanging gable ends, sill and eave clips.
    for (const side of SIDES) {
        const z = 1.915 * side;
        for (const x of [-1.69, 1.69]) b.box(OAK, x, 2.42, z, 0.104, 4.84, 0.083);
        for (const y of [0.16, 2.30, 3.19, 4.74, 4.91]) {
            b.box(y === 2.30 ? WALNUT : OAK, 0, y, z, 3.47, 0.083, 0.087);
        }
        for (let i = 0; i < 5; i++) b.box(0x694b39, 0, 5.35 + i * 0.045, side * 1.95, 0.48, 0.019, 0.03);
        for (let j = -4; j <= 4; j++) {
            const y = 5.92 - Math.abs(j) * 0.216;
            b.box(0x583828, j * 0.33, (4.95 + y) / 2, z, 0.047, y - 4.95, 0.044);
        }
        b.stud(0x8d7253, 0, 6.317, side * 2.37, 0.115, 0.045, 'z');
        b.stud(0x32404a, 0, 6.317, side * 2.398, 0.073, 0.024, 'z');
        for (let k = -5; k <= 5; k++) {
            b.box(0x6f6557, side * 2.32, 4.585, k * 0.412, 0.105, 0.089, 0.041);
        }
        b.pipe(STEEL, 0.037, [[2.32 * side, 4.575, -1.83], [2.25 * side, 4.49, -1.83],
            [1.89 * side, 4.42, -1.83], [1.8 * side, 4.32, -1.82]], 9);
    }
    for (const y of [0.61, 1.79, 3.08, 4.15]) b.stud(0x98948a, 1.80, y, -1.82, 0.051, 0.048);
    // A second, evening-lit slatted facade on the previously empty gable.
    b.rim(WALNUT, -0.34, 1.44, 1.959, 2.09, 1.38, 0.09, 0.109);
    b.box(0x906747, -0.34, 0.74, 1.98, 2.25, 0.085, 0.183);
    b.box(0x704633, -0.34, 2.15, 2.05, 2.31, 0.069, 0.32);
    for (let k = -6; k <= 6; k++) b.box(OAK, -0.34 + k * 0.148, 1.44, 1.974, 0.026, 1.23, 0.04);
    for (const y of [1.23, 1.77]) b.box(WALNUT, -0.34, y, 1.983, 1.97, 0.033, 0.031);
    b.box(0x5a3c2d, 1.18, 2.91, 1.982, 0.42, 1.82, 0.121);
    ink.place(4, house, 1.18, 2.91, 2.046, 0.366, 1.76);
    for (const side of SIDES) {
        b.box(OLD_BRASS, 1.18, 2.91 + side * 0.904, 1.99, 0.452, 0.042, 0.147);
        b.box(0x372823, 0.25 + side * 0.451, 3.55, 1.983, 0.16, 0.675, 0.055);
        for (let j = 0; j < 6; j++) {
            b.box(0x805d40, 0.25 + side * 0.451, 3.295 + j * 0.101, 2.021, 0.138, 0.025, 0.027);
        }
    }
    b.box(0x7e5b43, 1.80, 2.352, 0, 0.111, 0.098, 3.78);
    b.box(WALNUT, 1.81, 3.33, 0, 0.115, 0.073, 3.78);
    for (const z of [-1.6, -1.18, -0.75, -0.34, 1.62]) {
        b.box(0x84563a, 1.766, 3.977, z, 0.064, 1.197, 0.060);
    }
    for (let i = -4; i <= 4; i++) {
        b.box(0x563722, 1.811, 3.84, 0.78 + i * 0.145, 0.024, 0.925, 0.023);
        b.box(OAK, 1.81, 1.01, 0.78 + i * 0.167, 0.03, 1.72, 0.03);
    }
    for (const y of [3.615, 4.065]) b.box(WALNUT, 1.821, y, 0.78, 0.025, 0.024, 1.27);
    // Antique drying rail, standoff brackets and channeled timber shopfront.
    b.stud(0x8e795a, 2.017, 3.594, 0.78, 0.024, 1.67, 'z');
    for (let i = -4; i <= 4; i++) b.stud(0x665044, 2.016, 3.455, 0.78 + i * 0.189, 0.012, 0.278);
    b.box(0x624331, 1.902, 3.329, 0.78, 0.295, 0.052, 1.65);
    b.box(WALNUT, 2.18, 2.192, 0.806, 0.06, 0.05, 1.34);
    for (const z of [0.42, 0.8, 1.18]) {
        for (const y of [1.82, 1.85]) b.box(0xe1cea4, 2.168, y, z, 0.014, 0.009, 0.31);
    }
    // The rear extension has a real sill, downpipe and gated block retaining wall.
    b.box(0x74513c, 0.38, 2.80, -5.11, 2.76, 0.104, 0.066);
    for (const x of [-0.905, -0.46, 1.14, 1.657]) b.box(OAK, x, 1.48, -5.12, 0.05, 2.96, 0.075);
    b.box(0x986746, 0.35, 0.802, -5.17, 1.42, 0.07, 0.18);
    for (let i = -3; i <= 3; i++) {
        if (i !== 0) b.box(OAK, 0.35 + i * 0.146, 1.34, -5.156, 0.021, 1.024, 0.029);
    }
    for (const y of [1.093, 1.583]) b.box(OAK, 0.35, y, -5.165, 1.205, 0.018, 0.024);
    // The last five centimetres of each rafter end sit just below the rain gutter.
    for (let i = -5; i <= 5; i++) {
        b.box(0x826148, 0.38 + i * 0.296, 2.929, -5.27, 0.055, 0.088, 0.426);
    }
    b.stud(0x565c5d, 0.38, 4.01, -4.119, 0.09, 0.052, 'z');
    b.stud(0x967e54, 0.38, 4.01, -4.15, 0.047, 0.016, 'z');
    // Pale slatted compressor intake against the dark fan cavity.
    for (let i = -4; i <= 4; i++) {
        const h = i * 0.038;
        b.box(0xacb6b7, 0.79, 4.32 + h, -2.237, 2 * Math.sqrt(0.184 ** 2 - h * h), 0.008, 0.007);
    }
    for (let i = 0; i < 4; i++) b.box(0x434e55, 0.433, 4.24 + i * 0.034, -2.212, 0.135, 0.013, 0.007);
    b.box(0x77716a, 0.45, 0.744, -5.68, 2.69, 0.065, 0.192);
    for (let i = 0; i < 7; i++) {
        b.box(0x252932, -0.69 + i * 0.382, 0.542, -5.753, 0.27, 0.10, 0.012);
        b.box(0x454c50, -0.69 + i * 0.382, 0.494, -5.762, 0.27, 0.013, 0.014);
    }
    b.pipe(STEEL, 0.035, [[1.95, 2.99, -5.477], [1.91, 2.91, -5.44], [1.76, 2.80, -5.154],
        [1.75, 2.59, -5.134], [1.75, 0.22, -5.134], [1.76, 0.11, -5.27]], 12);
    if (!ultra) return;
    // Hand-shaped upper roof ridge with separate end rings.
    for (let i = 0; i < 14; i++) {
        const z = -2.143 + i * 0.33;
        b.stud(0x45525a, 0, 6.326, z, 0.089, 0.327, 'z');
        b.stud(0x767977, 0, 6.326, z + 0.15, 0.096, 0.024, 'z');
    }
    b.pipe(RUBBER, 0.012, [[0.29, 4.15, -2.04], [0.13, 4.074, -2.093],
        [0.011, 4.18, -1.98], [0.011, 4.44, -1.906]], 12);
    b.local([1.12, 0, -5.38, 0.22], bike => {
        for (const x of [-0.38, 0.38]) {
            bike.stud(STEEL, x, 0.25, 0, 0.027, 0.095, 'z');
            for (let i = 0; i < 12; i++) {
                const a = i * Math.PI / 6;
                bike.rod(NICKEL, 0.0024, [x, 0.25, 0], [x + 0.213 * Math.sin(a), 0.25 + 0.213 * Math.cos(a), 0]);
            }
        }
        bike.rod(TEAL, 0.012, [-0.38, 0.25, 0], [-0.087, 0.233, 0]);
        bike.rod(TEAL, 0.012, [-0.38, 0.25, 0], [-0.17, 0.641, 0]);
        bike.rod(TEAL, 0.012, [-0.15, 0.58, 0], [0.284, 0.64, 0]);

        bike.stud(STEEL, -0.085, 0.245, 0, 0.072, 0.046, 'z');
        bike.box(OAK, -0.39, 0.536, 0, 0.27, 0.029, 0.142);
        for (const z of SIDES) {
            bike.rod(STEEL, 0.007, [-0.38, 0.25, z * 0.035], [-0.45, 0.53, z * 0.056]);
            bike.stud(WALNUT, 0.26, 0.76, z * 0.15, 0.015, 0.088, 'z');
        }
    });
}

function shrineJoinery(b, ink, shrine) {
    // Bidirectional barge boards and joinery give the shrine a proper relief
    // silhouette even when the camera is at the street end of the diorama.
    for (const s of SIDES) {
        b.box(0x783f29, s * 0.715, 0.839, 0.756, 0.103, 1.36, 0.106);
        b.local([s * 0.835, 0.894, 0, s * RIGHT], f => {
            f.rim(0xa85b37, 0, 0, 0, 0.929, 0.722, 0.057, 0.061);
            f.rim(WALNUT, 0, 0, 0.01, 0.827, 0.619, 0.023, 0.043);
            for (let j = -3; j <= 3; j++) f.box(0x62392b, j * 0.099, 0, 0.014, 0.02, 0.574, 0.022);
            for (const y of [-0.135, 0.135]) f.box(WALNUT, 0, y, 0.015, 0.812, 0.026, 0.023);
            f.box(0x8c4e35, 0, -0.39, 0.033, 1.06, 0.083, 0.16);
            for (const side of SIDES) {
                f.box(0x8a4627, 0.651 * side, 0, 0.014, 0.088, 1.096, 0.112);
                f.box(OLD_BRASS, 0.651 * side, 0.449, 0.022, 0.112, 0.074, 0.133);
                f.box(0x83462f, 0.651 * side, 0.496, 0.082, 0.20, 0.056, 0.253);
            }
        });
        b.box(OAK, s * 0.813, 0.254, 0, 0.082, 0.18, 1.53);
        b.box(COPPER, s * 0.715, 0.277, 0.757, 0.127, 0.10, 0.122);
        b.stud(OLD_BRASS, 0, 2.54, s * 1.128, 0.086, 0.024, 'z');
        for (let i = 0; i < 7; i++) b.box(OAK, s * 0.935, 1.383, -0.875 + i * 0.29, 0.31, 0.066, 0.051);
        for (const y of [0.22, 1.34, 1.47]) {
            b.box(0x793722, 0, y, s * 0.777, 1.81, 0.081, 0.085);
        }
    }
    b.rim(0x824427, 0, 0.825, 0.767, 0.817, 0.946, 0.069, 0.071);
    for (const y of [0.575, 0.78, 1.002, 1.192]) b.box(WALNUT, 0, y, 0.769, 0.749, 0.029, 0.031);
    b.box(OAK, 0, 0.52, 0.922, 0.826, 0.055, 0.339);
    for (let k = -3; k <= 3; k++) b.box(0x39241e, k * 0.093, 0.552, 0.92, 0.03, 0.025, 0.273);
    b.rim(OLD_BRASS, 0, 0.34, 1.054, 0.693, 0.258, 0.018, 0.013);
    ink.place(8, shrine, 0, 0.34, 1.064, 0.465, 0.206);
    b.pipe(0xc5a265, 0.024, [[-0.699, 1.406, 0.879], [0, 1.273, 0.901], [0.699, 1.406, 0.879]], 13);
    for (let i = -2; i <= 2; i++) {
        const y = 1.269 + i * i * 0.019;
        b.rod(0xefe8ce, 0.02, [i * 0.256, y, 0.897], [i * 0.256 - 0.04, y - 0.087, 0.899]);
        b.rod(0xefe8ce, 0.02, [i * 0.256 - 0.04, y - 0.087, 0.899], [i * 0.256, y - 0.168, 0.899]);
    }
    for (const x of SIDES) for (const z of SIDES) b.stud(0x61554d, 1.24 + x * 0.091, 0.658, 0.88 + z * 0.091, 0.012, 0.241);
    for (const y of [0.056, 0.15, 0.527, 0.782]) b.stud(0x798082, 1.24, y, 0.88, y === 0.15 ? 0.15 : 0.184, 0.042);
    b.turned(1.24, 0.92, 0.88, [[0, 0.064, STEEL], [0.041, 0.057, 0x838a83], [0.10, 0.008, NICKEL]], 8);
}

export function finishNightArchitecture(root, { house, shelter, shrine }, ultra) {
    const b = new CraftBatch();
    const ink = new PrintSheet();
    printAdvertisements(ink);
    paperLights(root, house, shrine, ultra);
    b.local(shelter, () => shelterJoinery(b, ink, shelter, ultra));
    b.local(house, () => shopJoinery(b, ink, house, ultra));
    b.local(shrine, () => shrineJoinery(b, ink, shrine));
    root.add(b.surface('nightstop_woodwork', { metalness: 0.12, roughness: 0.67 }));
    return ink;
}
