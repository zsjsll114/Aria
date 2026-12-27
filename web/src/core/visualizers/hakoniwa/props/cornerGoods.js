/* Vending bay and shopfront still life. Bottle dividers, shelf edges and
 * hardware all share two static draw calls with the surrounding building. */
import { THREE } from '../threeRef.js';
import { DaylightCraft } from './daylightCraft.js';

const ink = 0x2c273a, steel = 0x73788e, silver = 0xc5c6d7, cream = 0xf7eddd;
const red = 0xc52f28, ochre = 0xd69a26, aqua = 0x278987;
const tau = Math.PI * 2;

function vending(m, b, ultra) {
    for (const s of [-1, 1]) {
        const x = 0.477 * s;
        m.box(steel, x, 1.132, 0.318, 0.02, 0.965, 0.028);
        m.box(silver, x, 1.132, 0.329, 0.012, 0.966, 0.014);
        m.box(ink, s * 0.427, 0.035, 0.256, 0.081, 0.069, 0.145);
        m.box(silver, s * 0.508, 1.741, 0.256, 0.024, 0.172, 0.103);
        for (const y of [0.129, 0.617, 1.603, 1.778]) m.oval(ink, x, y, 0.319, 0.008);
    }
    m.box(ink, 0, 0.041, 0.307, 0.961, 0.078, 0.018);
    for (let k = -11; k <= 11; k++) m.box(steel, k * 0.039, 0.041, 0.319, 0.018, 0.052, 0.012);
    m.box(steel, 0, 1.614, 0.31, 1.008, 0.024, 0.034);
    m.box(cream, 0, 1.587, 0.292, 0.905, 0.025, 0.044);
    m.box(silver, 0, 1.838, 0.323, 1.006, 0.029, 0.025);
    // Profiled grooves, convex selection buttons and an LED per flavour.
    for (const y of [0.745, 1.045, 1.335]) {
        m.box(ink, 0, y - 0.065, 0.30, 0.886, 0.019, 0.052);
        for (let i = -3; i <= 3; i++) {
            const x = 0.116 * i;
            m.oval(y < 0.8 ? 0xf78248 : 0x63bed9, x, y - 0.045, 0.32, 0.026, 0.012, 0.011);
            m.box(silver, x, y + 0.004, 0.32, 0.074, 0.005, 0.011);
            if (ultra) {
                m.rod(y < 0.8 ? 0xd77252 : 0x779ab4, [x, y + 0.002, 0.243], [x, y + 0.009, 0.243], 0.032, 9);
                m.oval(cream, x + 0.021, y - 0.043, 0.327, 0.005);
            }
        }
    }
    m.box(steel, 0.256, 0.528, 0.352, 0.125, 0.05, 0.016);
    m.box(ink, 0.256, 0.532, 0.361, 0.103, 0.022, 0.014);
    m.rod(silver, [0.327, 0.482, 0.345], [0.327, 0.482, 0.37], 0.024, 10);
    m.box(red, 0.311, 0.48, 0.371, 0.053, 0.012, 0.011);
    m.box(ink, 0, 0.16, 0.33, 0.713, 0.023, 0.027);
    for (const x of [-0.288, 0.288]) m.box(silver, x, 0.316, 0.338, 0.071, 0.026, 0.028);

    // Slotted crate rim, label necks and a real folded fruit carton.
    b.box(ochre, 0.25, 2.052, 0.145, 0.36, 0.031, 0.032);
    for (const x of [0.083, 0.416]) b.box(0xc49125, x, 1.946, 0.14, 0.029, 0.197, 0.022);
    for (let k = 0; k < 3; k++) {
        b.rod(cream, [0.15 + k * 0.1, 2.11, 0.08], [0.15 + k * 0.1, 2.153, 0.08], 0.017, 9);
    }
    b.local([-0.22, 1.84, 0.04], [0, 0.14, 0], () => {
        // A crumpled kraft-paper bed supports the six mandarins.
        b.box(0xc28b4b, 0, 0.221, 0, 0.419, 0.091, 0.359);
        for (let i = 0; i < 5; i++) {
            const x = -0.165 + 0.082 * i;
            b.oval(i % 2 ? 0xd6ab72 : 0xbb864f, x, 0.262, -0.007, 0.053, 0.026, 0.157);
        }
        for (const s of [-1, 1]) {
            b.box(0x925635, s * 0.216, 0.166, 0.199, 0.008, 0.335, 0.009);
            b.box(0xefcb8c, s * 0.17, 0.281, 0.201, 0.046, 0.123, 0.004);
            b.box(0xdcb272, 0, 0.338, s * 0.191, 0.446, 0.011, 0.022);
        }
        for (const [x, y, z] of [[-0.12, 0.315, -0.08], [0, 0.328, -0.09], [0.12, 0.312, -0.07],
            [-0.10, 0.326, 0.07], [0.02, 0.336, 0.08], [0.13, 0.318, 0.06]]) {
            b.oval(0x74502e, x, y + 0.05, z, 0.009);
            b.leaf([x, y + 0.051, z], [x - 0.056, y + 0.047, z + 0.024], 0.021, 0x457745, 0.013);
        }
    });
}

function capsuleBank(m, b, bank, ultra) {
    // Two stacked cabinets. Recessed hatch rims, coin returns and folded
    // dispenser lips are independent of the printed character cards.
    for (const z of [-0.26, 0.26]) for (const y of [0, 0.8]) {
        m.box(ink, 0.257, y + 0.334, z, 0.021, 0.017, 0.434);
        m.box(silver, 0.26, y + 0.732, z, 0.014, 0.016, 0.422);
        m.box(ink, 0.228, y + 0.65, z, 0.016, 0.161, 0.397);
        m.box(silver, 0.24, y + 0.572, z, 0.019, 0.01, 0.40);
        for (const side of [-1, 1]) {
            m.box(steel, 0.251, y + 0.53, z + side * 0.209, 0.012, 0.39, 0.012);
            m.box(ink, 0.274, y + 0.22, z + side * 0.175, 0.018, 0.12, 0.007);
        }
        m.box(silver, 0.276, y + 0.128, z, 0.042, 0.022, 0.19);
        m.box(steel, 0.269, y + 0.053, z, 0.024, 0.021, 0.179);
        m.rod(steel, [0.263, y + 0.222, z], [0.28, y + 0.222, z], 0.071, 14);
        m.rod(ink, [0.29, y + 0.222, z], [0.302, y + 0.222, z], 0.025, 10);
        for (const dz of [-0.18, 0.18]) {
            m.oval(steel, 0.265, y + 0.279, z + dz, 0.006, 0.009, 0.009);
            m.oval(steel, 0.265, y + 0.068, z + dz, 0.006, 0.009, 0.009);
        }
        m.box(ink, 0.267, y + 0.243, z - 0.121, 0.015, 0.041, 0.072);
        m.box(cream, 0.277, y + 0.243, z - 0.121, 0.008, 0.014, 0.047);
    }
    if (ultra) {
        // The capsule seam follows each actual instance, not a repeated grid.
        // Match the eight meridians of the molded sphere. A rolled strip
        // replaces a torus with a hidden inner wall, saving 1,824 faces.
        const band = new THREE.CylinderGeometry(0.041, 0.041, 0.0045, 8, 1, true);
        const capsules = bank.getObjectByName('capsule_stack');
        const p = new THREE.Vector3(), mat = new THREE.Matrix4();
        for (let i = 0; i < capsules.count; i++) {
            capsules.getMatrixAt(i, mat);
            p.setFromMatrixPosition(mat);
            m.add(band, cream, p.x, p.y, p.z);
        }
    }
    // Tufted cushion piping, soft rabbit and a nap-time striped tail.
    b.local([-0.08, 1.67, 0.30], [0, 0.22, 0], () => {
        for (const z of [-0.112, 0.112]) b.oval(0xad82c0, 0, 0.004, z, 0.128, 0.071, 0.037, true);
        b.pipe(0xd592cb, 0.006, [[0.111, -0.033, -0.119], [0.121, -0.029, 0], [0.111, -0.033, 0.119]], 7);
    });
    b.on(bank.getObjectByName('shop_bunny'), () => {
        for (const s of [-1, 1]) {
            b.oval(cream, 0.066, 0.024, s * 0.047, 0.049, 0.026, 0.026, true);
            b.oval(0xd83545, 0.092, 0.054, s * 0.028, 0.012, 0.019, 0.024);
        }
        b.oval(0xbb726b, 0.098, 0.092, 0, 0.007, 0.006, 0.01);
        b.oval(red, 0.1, 0.055, 0, 0.013, 0.013, 0.014, true);
        for (const side of [-1, 1]) {
            b.oval(cream, 0.098, 0.119, side * 0.032 + 0.002, 0.0022);
            b.oval(0xe0a690, 0.109, 0.021, side * 0.048, 0.009, 0.009, 0.013);
        }
    });
    b.on(bank.getObjectByName('asset_sleeping_cat'), () => {
        for (const s of [-1, 1]) {
            b.oval(0x3b3245, 0.179, 0.114, 0.11 + s * 0.023, 0.024, 0.021, 0.033);
            b.oval(cream, 0.19, 0.127, 0.11 + s * 0.038, 0.004);
        }
        for (let j = 0; j < 3; j++) {
            const z = -0.095 + j * 0.06;
            b.pipe(0x3d364c, 0.006, [[0.052, 0.15, z], [0.005, 0.181, z + 0.013],
                [-0.045, 0.18, z], [-0.106, 0.143, z]], 6);
        }
    });
    const t = new DaylightCraft();
    t.oval(0x393448, 0.061, 0.02, -0.091, 0.022, 0.027, 0.027);
    t.oval(0x41334a, 0.115, 0.034, -0.068, 0.024, 0.026, 0.022);
    t.oval(ink, 0.14, 0.04, -0.04, 0.026);
    t.finish(bank.userData.catTail, 'kitten_tail');
}

function frontDisplay(b, ultra) {
    for (const [x, y, z, col, edge] of [[-0.82, 0.038, 0.05, 0xc48f20, 0xf0bb3d],
        [-0.84, 0.338, 0.04, 0x92282f, 0xd73734], [-0.26, 0.038, 0.10, 0x274a90, 0x3c78d3]]) {
        b.local([x, y, z], [0, 0, 0], () => {
            for (const s of [-1, 1]) {
                for (const dy of [0.029, 0.275]) {
                    b.box(edge, 0, dy, s * 0.204, 0.532, 0.034, 0.014);
                    b.box(edge, s * 0.261, dy, 0, 0.012, 0.031, 0.389);
                }
                for (const dx of [-0.243, 0.243]) b.box(col, dx, 0.153, s * 0.206, 0.023, 0.276, 0.014);
                b.box(ink, s * 0.262, 0.22, 0, 0.014, 0.037, 0.15);
            }
            if (x === -0.82) return;
            for (let k = -2; k <= 2; k++) b.box(edge, k * 0.101, 0.304, 0, 0.012, 0.018, 0.352);
            for (let k = -1; k <= 1; k++) b.box(edge, 0, 0.304, k * 0.102 + 0.05, 0.398, 0.019, 0.011);
            if (ultra) for (let j = 0; j < 4; j++) {
                for (let i = 0; i < (y > 0.2 ? 3 : 2); i++) {
                    const dx = -0.15 + 0.1 * j, dz = -0.10 + i * 0.10;
                    b.rod(i % 2 ? cream : ochre, [dx, 0.406, dz], [dx, 0.427, dz], 0.017, 8);
                }
            }
        });
    }
    for (const [x, z] of [[-0.56, 0.36], [-0.46, 0.39], [-1.14, 0.24]]) {
        b.rod(ochre, [x, 0.344, z], [x, 0.381, z], 0.019, 9);
        b.box(red, x, 0.123, z + 0.037, 0.031, 0.022, 0.006);
        b.box(ink, x, 0.096, z + 0.037, 0.039, 0.006, 0.004);
    }
    b.box(0x93683b, 0.78, 0.30, 0.06, 0.379, 0.006, 0.058);
    for (const s of [-1, 1]) {
        b.box(0xcd985d, 0.78 + s * 0.191, 0.264, 0.06, 0.004, 0.081, 0.052);
        b.box(0xf2d4a5, 0.78 + s * 0.133, 0.188, 0.222, 0.014, 0.21, 0.004);
    }
    b.local([0.56, 0, 0.40], [0, -0.22, 0], () => {
        b.rod(ochre, [-0.097, 0.374, 0], [0.097, 0.374, 0], 0.011);
        for (const s of [-1, 1]) b.rod(ink, [s * 0.096, 0.115, -0.065], [s * 0.096, 0.115, 0.065], 0.006);
    });
    // A broom's wrapped ferrule and individual bristles.
    b.local([-1.26, 0, -0.10], [-0.14, 0.24, 0.12], () => {
        for (let k = -4; k <= 4; k++) b.rod(k % 2 ? 0xd09044 : 0xcdad65,
            [0.011 * k, 0.181, 0.018], [0.019 * k, 0.01, 0.022], 0.006, 4);
        b.box(red, 0, 0.142, 0.02, 0.111, 0.019, 0.01);
    });
    // Plant pot beading and a cascade of small leaves off its side.
    b.turned(0.24, 0, 0.08, [[0.028, 0.132, ink], [0.043, 0.136, aqua], [0.052, 0.134, silver],
        [0.073, 0.135, 0x5987ac]], 14);
    for (let j = 0; j < 5; j++) {
        const x = 0.149 + j * 0.042;
        b.garland([[x, 0.295, 0.143], [x, 0.33, 0.212], [x, 0.259, 0.261],
            [x - 0.009, 0.177 + 0.044 * Math.cos(j), 0.237]], 8, 0.054, j, 0xffcf6e);
    }
    for (const y of [0.036, 0.404]) b.rod(ink, [-1.42, y, 0.02], [-1.42, y + 0.011, 0.02], 0.085, 12);
    b.rod(steel, [-1.42, 0.537, 0.054], [-1.42, 0.537, 0.082], 0.029, 10);
    b.rod(cream, [-1.42, 0.537, 0.082], [-1.42, 0.537, 0.09], 0.023, 10);
    b.pipe(ink, 0.009, [[-1.42, 0.566, 0], [-1.358, 0.603, 0.005], [-1.316, 0.532, 0.021], [-1.31, 0.475, 0.025]], 9);
    b.rod(silver, [1.24, 0.705, 0.16], [1.24, 0.714, 0.16], 0.128, 16);
    b.rod(ink, [1.24, 0.714, 0.16], [1.24, 0.719, 0.16], 0.113, 16);
    for (let i = 0; i < 6; i++) {
        const x = Math.sin(i * tau / 6) * 0.091, z = Math.cos(i * tau / 6) * 0.091;
        b.box(steel, 1.24 + x, 0.72, 0.16 + z, 0.025, 0.008, 0.023);
    }
}

export function dressShopGoods(b, m, { cornerVend, gachaBank, recycleBin, clutter }, ultra) {
    b.on(cornerVend, () => m.on(cornerVend, () => vending(m, b, ultra)));
    b.on(gachaBank, () => m.on(gachaBank, () => capsuleBank(m, b, gachaBank, ultra)));
    b.on(clutter, () => frontDisplay(b, ultra));
    m.on(recycleBin, () => {
        m.box(ink, 0, 0.039, 0, 0.548, 0.076, 0.458);
        m.box(steel, 0, 0.728, 0.224, 0.558, 0.031, 0.021);
        for (const x of [-0.246, 0.246]) {
            m.box(silver, x, 0.387, 0.225, 0.018, 0.638, 0.013);
            for (const y of [0.18, 0.606]) m.oval(ink, x, y, 0.237, 0.01);
        }
        m.rod(silver, [0.08, 1.052, -0.14], [0.08, 1.057, -0.14], 0.029, 10);
        m.rod(cream, [0.36, 0.069, 0.16], [0.36, 0.127, 0.16], 0.031, 11);
        m.rod(aqua, [0.36, 0.251, 0.16], [0.36, 0.268, 0.16], 0.017, 10);
    });
}
