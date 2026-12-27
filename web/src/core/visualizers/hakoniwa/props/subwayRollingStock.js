/* Midnight Express • a stainless-steel consist with inlaid enamel coach bands.
 * Build along each carriage's local axes once. There are just two drawables
 * for the entire train, both clipped to the rails along with the rolling stock.
 */
import { THREE } from '../threeRef.js';
import { CraftBatch, PrintSheet, RIGHT, pressedBox } from './nightstopSubwayCraft.js';

const NAVY = 0x183451, BLUE = 0x295783, INK = 0x1e2935, GOLD = 0xffbd37;
const BRIGHT = 0xdbe2e4, INOX = 0x98a6b4, GREY = 0x657687;

/** The two sides of the leaf share the printing on the actual metal.
 * Nothing is applied over the window or in the narrow sliding pocket. */
export function makeSubwayDoorFinish(steel, clippingPlanes) {
    const c = document.createElement('canvas');
    c.width = 192;
    c.height = 640;
    const ctx = c.getContext('2d');
    const band = (h, width, ink) => {
        ctx.fillStyle = ink;
        ctx.fillRect(0, Math.round((1.74 - h - width / 2) * c.height / 1.74),
            c.width, Math.round(width * c.height / 1.74));
    };
    ctx.drawImage(steel.map.image, 0, 0, c.width, c.height);
    band(0.069, 0.084, '#838e9a');
    band(0.115, 0.009, '#aebdc7');
    band(0.751, 0.143, '#244e7b');
    band(0.833, 0.015, '#ffba31');
    band(0.691, 0.011, '#4881ae');
    ctx.strokeStyle = '#7e8990';
    ctx.lineWidth = 2;
    ctx.strokeRect(12, 403, 168, 156);
    ctx.strokeStyle = '#eef4f7';
    ctx.strokeRect(12, 406, 168, 156);
    for (const x of [21, 171]) {
        for (const y of [416, 549, 607]) {
            ctx.fillStyle = '#53616c';
            ctx.beginPath();
            ctx.arc(x, y, 2.8, 0, 2 * Math.PI);
            ctx.fill();
        }
    }
    // Bilaterally symmetric warning pictogram works on both faces of each leaf.
    ctx.strokeStyle = '#fff6dd';
    ctx.lineWidth = 4;
    for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(96 + s * 19, 350);
        ctx.lineTo(96 + s * 8, 363);
        ctx.lineTo(96 + s * 19, 376);
        ctx.stroke();
    }
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    return new THREE.MeshStandardMaterial({
        map, roughnessMap: steel.roughnessMap, metalness: 0.43, roughness: 0.47,
        side: THREE.DoubleSide, clippingPlanes,
    });
}

function trainPrints() {
    const p = new PrintSheet();
    for (let i = 0; i < 3; i++) {
        p.design(i, '#0c2034', c => {
            c.strokeStyle = '#91acc3';
            c.lineWidth = 8;
            c.strokeRect(10, 12, 236, 232);
            c.fillStyle = '#edf3fa';
            c.font = 'bold 83px Arial';
            c.scale(1, 2.1);
            c.fillText(String(7118 + i), 128, 62);
        });
    }
    p.design(3, '#173954', c => {
        c.fillStyle = '#ffbd37';
        c.beginPath();
        c.arc(128, 128, 107, 0, 2 * Math.PI);
        c.fill();
        c.fillStyle = '#14293b';
        c.font = 'bold 172px Arial';
        c.fillText('Q', 128, 136);
    });
    p.design(4, '#ede9dd', c => {
        c.fillStyle = '#234359';
        c.fillRect(0, 0, 256, 54);
        c.fillStyle = '#fff8df';
        c.font = 'bold 27px Arial';
        c.fillText('BROADWAY', 128, 31);
        for (const [col, x, yy] of [['#d59a23', 41, 105], ['#287387', 109, 168], ['#bd5039', 165, 125]]) {
            c.strokeStyle = col;
            c.lineWidth = 9;
            c.beginPath();
            c.moveTo(x, 60);
            c.lineTo(x, yy);
            c.lineTo(x + 36, yy + 36);
            c.lineTo(x + 36, 232);
            c.stroke();
            for (const [cx, cy] of [[x, 82], [x + 36, yy + 36], [x + 36, 219]]) {
                c.fillStyle = '#193540';
                c.beginPath();
                c.arc(cx, cy, 7, 0, 2 * Math.PI);
                c.fill();
                c.fillRect(cx + 10, cy - 2, 23, 4);
            }
        }
    });
    p.design(5, '#f3ead4', c => {
        c.fillStyle = '#b72d29';
        c.fillRect(0, 0, 256, 72);
        c.fillStyle = '#fff8ef';
        c.font = 'bold 31px Arial';
        c.fillText('CAUTION', 128, 40);
        c.fillStyle = '#273442';
        c.font = 'bold 34px Arial';
        c.fillText('WATCH', 128, 120);
        c.fillText('THE GAP', 128, 166);
        c.fillRect(34, 212, 188, 12);
    });
    return p;
}

function roof(b, hvacX, ultra) {
    const hx = hvacX > 0 ? -1.28 : 1.38;
    // Dark rubber isolation mat and a pressed, flanged inspection cover.
    b.add(pressedBox(1.36, 0.064, 0.86, 0.024), GREY, hx, 3.56, 0);
    b.add(pressedBox(1.31, 0.09, 0.82, 0.034), INOX, hx, 3.592, 0);
    b.box(INK, hx, 3.638, 0, 0.026, 0.008, 0.74);
    for (const side of [-1, 1]) {
        const z = side * 0.327;
        b.box(BRIGHT, hx, 3.639, z, 1.212, 0.012, 0.022);
        b.box(GREY, hx + side * 0.304, 3.638, 0, 0.42, 0.012, 0.51);
        for (let j = -3; j <= 3; j++) {
            b.box(INOX, hx + side * 0.304, 3.65, j * 0.069, 0.405, 0.02, 0.042);
        }
        b.box(INK, hvacX, 3.519, side * 0.68, 1.09, 0.044, 0.026);
        for (const x of [hx - 0.564, hx + 0.564]) {
            b.stud(INK, x, 3.65, z, 0.027, 0.018);
            b.stud(BRIGHT, x, 3.659, z, 0.017, 0.013);
        }
        // Rolled gutters sit below the crown, not on a flat tangent plane.
        b.box(GREY, 0, 3.223, side * 1.36, 5.51, 0.031, 0.038);
        b.box(BRIGHT, 0, 3.243, side * 1.365, 5.48, 0.012, 0.032);
    }
    if (!ultra) return;
    const point = (x, z) => new THREE.Vector3(x,
        3.253 + 0.34 * Math.max(0, Math.cos(z / 1.36 * RIGHT)) ** 0.68, z);
    for (const x of [-2.57, 2.57, (hx + hvacX) / 2]) {
        for (let i = -12; i < 12; i++) {
            const a = i * 0.111, d = a + 0.111;
            b.quad(b.vertex(point(x - 0.015, a), GREY), b.vertex(point(x - 0.015, d), GREY),
                b.vertex(point(x + 0.015, d), INOX), b.vertex(point(x + 0.015, a), INOX));
        }
    }
    for (const s of [-1, 1]) {
        b.pipe(GREY, 0.019, [
            [hx, 3.575, s * 0.366], [hx, 3.534, s * 0.6],
            [hx + Math.sign(hvacX) * 0.39, 3.501, s * 0.79],
            [hvacX - Math.sign(hvacX) * 0.31, 3.501, s * 0.79], [hvacX, 3.543, s * 0.621],
        ], 14);
        for (const x of [hx * 0.54, 0, hvacX * 0.64]) {
            b.box(BRIGHT, x, 3.479, s * 0.79, 0.045, 0.088, 0.086);
        }
    }
}

function coach(b, p, car, index, ultra) {
    for (const s of [-1, 1]) {
        const yaw = s === 1 ? 0 : 2 * RIGHT;
        for (const [x, w] of [[-2.285, 0.90], [0, 1.36], [2.285, 0.90]]) {
            b.box(BLUE, x, 1.931, s * 1.362, w, 0.143, 0.012);
            b.box(GOLD, x, 2.013, s * 1.362, w, 0.015, 0.013);
            b.box(NAVY, x, 1.871, s * 1.368, w, 0.012, 0.007);
            b.box(INOX, x, 2.055, s * 1.371, w - 0.112, 0.024, 0.038);
            b.box(GREY, x, 2.894, s * 1.368, w - 0.08, 0.026, 0.036);
            if (x !== 0) {
                b.box(BRIGHT, x, 3.068, s * 1.365, 0.391, 0.17, 0.024);
                p.place(index, car, x, 3.068, s * 1.38, 0.36, 0.143, yaw);
                b.box(GREY, x + Math.sign(x) * 0.405, 2.179, s * 1.364, 0.024, 1.98, 0.017);
            } else {
                p.place(3, car, x, 1.931, s * 1.376, 0.132, 0.132, yaw);
            }
        }
        b.box(INK, 0, 1.119, s * 1.315, 5.46, 0.084, 0.05);
        b.box(INOX, 0, 1.161, s * 1.325, 5.44, 0.024, 0.061);
        for (const dx of [-1.26, 1.26]) {
            b.box(GREY, dx, 3.18, s * 1.368, 1.26, 0.021, 0.023);
            if (ultra) {
                for (const near of [-1, 1]) {
                    const x = dx + near * 0.44;
                    for (const h of [3.066, 3.102, 3.138]) b.box(INK, x, h, s * 1.363, 0.185, 0.012, 0.01);
                }
            }
        }
        // Pressed vinyl coves, seat creases, heater ventilation and strap posts.
        for (const [x, w] of [[-2.145, 0.55], [0, 1.26], [2.145, 0.55]]) {
            if (index === 0 && x > 0) continue;
            b.box(0x82b5c8, x, 1.57, s * 0.782, w - 0.026, 0.014, 0.011);
            for (let row = 0; row < 4; row++) {
                b.box(INK, x, 1.272 + 0.031 * row, s * 0.88, w - 0.15, 0.012, 0.009);
            }
        }
        for (const x of [-2.08, -0.62, 0.62, 1.77]) {
            b.stud(BRIGHT, x, 3.04, s * 0.54, 0.016, 0.52);
            b.stud(GREY, x, 3.278, s * 0.54, 0.038, 0.044);
        }
        if (ultra) {
            for (const x of [-1.26, 1.26]) {
                for (let k = 0; k < 3; k++) b.box(INOX, x, 1.195, s * (1.12 + k * 0.041), 1.07, 0.006, 0.017);
            }
            b.box(INK, 0.65, 0.788, s * 0.934, 0.402, 0.266, 0.042);
            for (const y of [0.68, 0.783, 0.89]) b.box(GREY, 0.65, y, s * 0.96, 0.37, 0.02, 0.028);
            b.pipe(0xb27644, 0.019, [[-0.83, 0.889, s * 0.93], [-0.87, 0.863, s * 1.115],
                [-0.67, 0.846, s * 1.136], [0.62, 0.846, s * 1.136], [0.88, 0.909, s * 1.01]], 12);
            for (const x of [-0.69, -0.3, 0.14, 0.61]) b.box(INOX, x, 0.912, s * 1.136, 0.04, 0.18, 0.058);
            for (const x of [-1.76, 1.76]) {
                b.box(GREY, x, 0.912, s * 1.093, 0.58, 0.076, 0.062);
                for (const o of [-0.197, 0.197]) b.stud(INK, x + o, 0.909, s * 1.128, 0.022, 0.028, 'z');
            }
        }
    }
    for (const end of [-1, 1]) {
        const ex = end === 1 && index === 0 ? 2.004 : 2.664;
        const yaw = -end * RIGHT;
        const mapY = end < 0 ? 2.23 : 2.369;
        b.local([ex * end, 0, 0, yaw], b => {
            b.rim(INOX, 0.74, mapY, 0.013, 0.49, 0.64, 0.018, 0.034);
            b.box(GREY, -0.74, 2.214, 0.014, 0.47, 0.055, 0.029);
            for (let j = 0; j < 4; j++) b.box(INK, -0.74, 1.528 + j * 0.049, 0.013, 0.414, 0.032, 0.028);
        });
        p.place(4, car, (ex - 0.03) * end, mapY, end * 0.74, 0.455, 0.605, yaw);
        p.place(5, car, (ex - 0.033) * end, 2.385, -end * 0.74, 0.27, 0.243, yaw);
    }
}

function cab(b, p, car) {
    // Long enamel cheeks and a low half-apron under the coupler.
    for (const s of [-1, 1]) {
        b.add(pressedBox(0.062, 0.145, 0.837, 0.021), BLUE, 2.863, 1.93, 0.855 * s);
        b.box(GOLD, 2.875, 2.013, 0.855 * s, 0.034, 0.02, 0.837);
        b.add(pressedBox(0.168, 0.303, 0.751, 0.029), INK, 2.783, 0.892, s * 0.83);
        b.box(GREY, 2.873, 0.815, s * 0.83, 0.022, 0.056, 0.717);
        b.box(BRIGHT, 2.88, 0.879, s * 0.83, 0.034, 0.019, 0.73);
        b.stud(GREY, 2.904, 0.945, s * 0.857, 0.061, 0.089, 'x');
        b.stud(INK, 2.956, 0.945, s * 0.857, 0.042, 0.028, 'x');
        b.box(NAVY, 2.846, 1.681, s * 0.788, 0.024, 0.1, 0.586);
        for (let i = -3; i <= 3; i++) b.box(GREY, 2.86, 1.68, s * 0.788 + i * 0.078, 0.012, 0.077, 0.014);
        for (const y of [1.701, 2.619]) b.stud(INOX, 2.862, y, s * 0.32, 0.024, 0.059, 'x');
        for (const z of [0.55, 1.07]) b.stud(BRIGHT, 2.887, 1.937, z * s, 0.014, 0.021, 'x');
    }
    p.place(0, car, 2.848, 3.08, -0.78, 0.42, 0.158, RIGHT);
    b.box(INK, 2.84, 3.08, -0.78, 0.014, 0.181, 0.45);
    b.box(INK, 3.237, 0.843, 0, 0.022, 0.154, 0.232);
    for (const z of [-0.064, 0.064]) b.stud(INOX, 3.255, 0.84, z, 0.042, 0.034, 'x');
    for (let i = -2; i <= 2; i++) b.box(INK, 3.216, 0.698, i * 0.044, 0.016, 0.04, 0.022);
    b.local([2.865, 1.667, 0, RIGHT], b => b.rim(GREY, 0, 0, 0, 0.424, 0.376, 0.018, 0.015));
    p.place(3, car, 2.873, 1.667, 0, 0.212, 0.212, RIGHT);
}

export function addSubwayCoachFinish(train, cars, clippingPlanes, ultra) {
    const b = new CraftBatch();
    const p = trainPrints();
    cars.forEach((car, i) => b.local(car, () => {
        coach(b, p, car, i, ultra);
        roof(b, car.userData.hvacX, ultra);
        if (i === 0) cab(b, p, car);
    }));
    const panels = b.surface('subway_coach_steel_and_enamel', {
        roughness: 0.4, metalness: 0.33, clippingPlanes,
    });
    const prints = p.mesh('subway_car_numbers_and_maps', 0.32, clippingPlanes);
    train.add(panels, prints);
}
