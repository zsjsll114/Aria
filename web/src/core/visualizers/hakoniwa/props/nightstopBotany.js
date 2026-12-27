/* Autumn roadside planting. A single indexed understorey replaces six
 * independent tufts, keeping the seed heads attached when density changes. */
import { THREE } from '../threeRef.js';

const v = (x, y, z) => new THREE.Vector3(x, y, z);

/** Alpha-cut each individual leaflet instead of drawing solid card edges.
 * A narrow central rib survives mip reduction at the wide camera distance. */
export function cedarNeedles() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 384;
    const ctx = c.getContext('2d');
    const stroke = (ink, width, x, y, dx, dy) => {
        ctx.strokeStyle = ink;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + dx, y + dy);
        ctx.stroke();
    };
    ctx.lineCap = 'round';
    stroke('#9b967c', 10, 128, 384, 0, -382);
    for (let i = 0; i < 16; i++) {
        for (const s of [-1, 1]) {
            const y = 382 - i * 22.3 + s * 4;
            const dx = s * 103 * (0.89 + 0.18 * Math.cos(i + s));
            const dy = -74 + 19 * Math.sin(i * 5);
            stroke('#b1bc9f', 7, 128, y, dx, dy);
            for (let k = 0; k < 11; k++) {
                const r = k * 0.086;
                const h = 35 - 17 * r;
                const x = 128 + dx * r, yy = y + dy * r;
                stroke('#deebcc', 4.8, x, yy, s * h * 0.52, -h);
                stroke('#b8c9bc', 4.1, x, yy, s * h, -h * 0.21);
            }
        }
    }
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 2;
    return map;
}

function grass(b, x, y, z, h, seed, ultra) {
    const quality = ultra ? 23 : 14;
    for (let i = 0; i < quality; i++) {
        const a = i * 2.39996 + seed;
        const width = h * (0.014 + (i % 3) * 0.003);
        const height = h * (0.36 + 0.19 * Math.sin(a * 0.92));
        const dx = Math.cos(a), dz = Math.sin(a);
        const r = h * (0.13 + 0.24 * (0.5 + 0.5 * Math.sin(i * 4.17)));
        const tint = [0xa39d5c, 0x5e834c, 0x708255, 0x7e8855][i % 4];
        let last;
        const steps = ultra ? 5 : 3;
        for (let j = 0; j <= steps; j++) {
            const u = j / steps;
            const d = 0.033 + r * (0.4 + 0.6 * u) * u;
            const w = (1.01 - u) * width;
            const yy = y + height * (1.72 * u - 0.97 * u * u * u);
            const left = b.vertex(v(x + dx * d - dz * w, yy, z + dz * d + dx * w), tint, 0.33 + 0.76 * u);
            const right = b.vertex(v(x + dx * d + dz * w, yy, z + dz * d - dx * w), tint, 0.24 + 0.64 * u);
            if (last) b.quad(last[0], last[1], right, left);
            last = [left, right];
        }
    }
    for (let i = 0; i < (ultra ? 6 : 4); i++) {
        const a = 2.4 * i + seed;
        const dx = Math.cos(a), dz = Math.sin(a);
        const reach = h * (0.106 + 0.07 * Math.cos(a + i));
        const height = h * (0.62 + 0.08 * (i % 3));
        const tip = v(x + dx * reach, y + height, z + dz * reach);
        b.rod(0x9f9468, 0.005, [x, y, z], tip.toArray());
        for (const d of [-1, 1]) {
            const head = (off, u, color) => b.vertex(v(tip.x + h * (0.105 * dx * u - dz * off),
                tip.y + u * h * 0.229, tip.z + h * (0.105 * dz * u + dx * off)), color);
            for (let k = 0; k < 5; k++) {
                const t = k / 6;
                const w = 0.021 * d * (1 - t * 0.64);
                b.quad(head(0, t, 0xa38655), head(w, t + 0.103, 0xd6c191),
                    head(w * 0.86, t + 0.32, 0xe7dcbf), head(0, t + 0.20, 0xead3a5));
            }
        }
    }
}

/** Small ochre blooms at the edge of the kerb, not a camera-facing decal. */
function waysideFlowers(b, ultra) {
    const count = ultra ? 21 : 13;
    for (let i = 0; i < count; i++) {
        const phase = 2.39996 * i;
        const x = 0.159 * Math.sin(phase);
        const z = -0.96 + i * 1.92 / (count - 1);
        const y = 0.391 + 0.077 * Math.sin(i * 1.732);
        const tone = [0xd96733, 0xe4953b, 0xecc176][i % 3];
        b.rod(0x5a6e35, 0.004, [x * 0.81, 0.071, z], [x, y, z]);
        for (let j = 0; j < 6; j++) {
            const theta = phase + j * Math.PI / 3;
            const dx = Math.cos(theta), dz = Math.sin(theta);
            const petal = (u, w, t, light) => b.vertex(v(x + u * dx - w * dz,
                y + t + 0.37 * u * dz, z + u * dz + w * dx), tone, light);
            b.quad(petal(0, 0, 0, 0.53), petal(0.026, 0.014, 0.009, 0.87),
                petal(0.049, 0, 0.011, 1.2), petal(0.029, -0.014, 0.012, 1.03));
        }
    }
}

function autumnTree(b, house) {
    // Use the actual twig tips, including the fork offsets in the house asset.
    b.local(house, () => b.local([0.06, 0, -5.38], () => {
        for (const [x, y, z] of [[0.78, 2.08, 0.18], [-0.82, 2.18, -0.18],
            [0.42, 2.52, -0.38], [-0.46, 2.56, 0.36], [-0.08, 2.74, -0.06]]) {
            for (const [sx, sy, sz] of [[0, 0, 0], [0.24, 0.36, -0.22], [-0.18, 0.32, 0.24]]) {
                const ox = x + sx, oy = y + sy, oz = z + sz;
                // Only the more exposed twigs hold a few amber leaves.
                if (oz > 0.26 || oz < -0.41 || oy > 2.919) continue;
                for (let i = 0; i < 4; i++) {
                    const a = i * 2.4 + x + y;
                    const dx = 0.18 * Math.sin(a), dy = 0.078 + 0.062 * Math.cos(i), dz = 0.069 * Math.cos(a);
                    b.rod(0x543327, 0.0046, [ox, oy, oz], [ox + dx, oy + dy, oz + dz]);
                    for (let j = 0; j < 5; j++) {
                        const t = 0.23 + j * 0.19;
                        const tint = [0x954525, 0xb96124, 0xda8939, 0xc64f2d][(j + i) % 4];
                        const x0 = ox + t * dx, y0 = oy + t * dy, z0 = oz + t * dz;
                        const leaf = (u, w) => b.vertex(v(x0 + Math.sin(a + j) * u + w * 0.4,
                            y0 - u * 0.33 + w, z0 + Math.cos(a + j) * u - w * 0.72), tint);
                        b.quad(leaf(0, 0), leaf(0.031, -0.021), leaf(0.098, 0), leaf(0.036, 0.023));
                    }
                }
            }
        }
    }));
}

export function roadsidePlanting(b, anchors, ultra) {
    // Stone borders form a gapped pocket in the pavement at the foot of the shrine.
    b.local([-1.8, 0.14, 3.506, -0.84], bed => {
        bed.box(0x4c4935, 0, 0.037, 0, 0.559, 0.078, 2.25);
        waysideFlowers(bed, ultra);
        for (const s of [-1, 1]) {
            bed.box(0x645e51, 0, 0.062, s * 1.108, 0.54, 0.117, 0.064);
            for (let i = 0; i < 6; i++) bed.box(i % 2 ? 0x777268 : 0x635c52, s * 0.28, 0.058, i * 0.37 - 0.923,
                0.079, 0.12 + i % 2 * 0.018, 0.361);
        }
        for (let i = 0; i < 3; i++) grass(b, 0, 0.079, 0.748 * (i - 1), 0.731 + i * 0.126, 4 + i, ultra);
    });
    for (const [i, z] of [3.9, -0.65, 1.55].entries()) {
        grass(b, 4.65 + 0.022 * i, 0.024, z, 0.76 + 0.137 * i, i, ultra);
    }
    autumnTree(b, anchors.house);
    if (!ultra) return;
    // Ivy follows the sloping wall down, with a few trailing leaf pairs.
    for (let i = 0; i < 16; i++) {
        const z = -5.33 + i * 0.707;
        const count = 4 + (7 * i % 9);
        let start = [5.269, 1.443, z];
        for (let j = 0; j < count; j++) {
            const y = 1.436 - j * 0.05;
            const x = j < 3 ? 5.001 : 4.724 + y * 0.25;
            const zz = z + 0.086 * Math.sin(j * 0.7 + i);
            const color = (i + j) % 7 === 0 ? 0xad7737 : 0x617242;
            const l = j % 2 === 0 ? 1 : -1;
            b.rod(0x495135, 0.005, start, [x, y, zz]);
            b.quad(b.vertex(v(x, y, zz), color, 0.7),
                b.vertex(v(x - 0.035, y + 0.021, zz + 0.052 * l), color, 0.77),
                b.vertex(v(x - 0.078, y - 0.076, zz + 0.105 * l), color, 1.12),
                b.vertex(v(x - 0.034, y - 0.079, zz + 0.025 * l), color, 0.98));
            start = [x, y, zz];
        }
    }
}
