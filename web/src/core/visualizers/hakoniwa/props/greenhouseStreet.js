/* 晴日花房 · 阵雨过后。直接在花房专属柏油的颜色、粗糙度、凹凸图上作画。
 * 所有落点使用场景米坐标，不加透明层、反射相机或逐帧纹理更新。 */
import { createAsphaltTextures } from '../textures/signAtlas.js';

const width = 12.76, depth = 11.56;
const painted = new WeakSet();

function water(ctx, mode, x, z, length, span, angle, seed) {
    ctx.save();
    ctx.translate(x, z);
    ctx.rotate(angle);
    // A braided profile follows the gutter rather than a radial blob. Eroded
    // shoulders break up the highlight; the darker wet fringe is wider.
    const bank = new Path2D();
    const n = 62;
    for (const sign of [-1, 1]) for (let k = 0; k <= n; k++) {
        const t = sign * (1 - 2 * k / n);
        const ripple = Math.sin(t * 8.7 + seed) * 0.15 + Math.cos(t * 14.4 + seed) * 0.073;
        const erosion = Math.sin(t * 41 + seed * sign) * 0.091 + Math.sin(t * 117.1 - sign) * 0.073;
        const pool = Math.sqrt(1 - t * t) * (0.73 + 0.26 * Math.cos(4.6 * t - seed) + ripple + erosion);
        const drift = 0.21 * Math.sin(3.9 * t + seed) + 0.07 * Math.sin(t * 10 - seed);
        const v = (drift + sign * pool) * span;
        if (!k && sign < 0) bank.moveTo(t * length, v);
        else bank.lineTo(t * length, v);
    }
    bank.closePath();
    ctx.lineJoin = 'round';
    if (mode === 'map') {
        for (const [w, alpha] of [[0.134, 0.062], [0.071, 0.085], [0.033, 0.105]]) {
            ctx.strokeStyle = 'rgba(23,36,48,' + alpha + ')';
            ctx.lineWidth = w;
            ctx.stroke(bank);
        }
        const sky = ctx.createLinearGradient(0, -span, span * 0.27, span);
        sky.addColorStop(0, 'rgba(32,55,62,0.74)');
        sky.addColorStop(0.32, 'rgba(57,82,97,0.62)');
        sky.addColorStop(0.7, 'rgba(134,177,200,0.49)');
        sky.addColorStop(1, 'rgba(105,143,164,0.26)');
        ctx.fillStyle = sky;
        ctx.fill(bank);
        ctx.clip(bank);
        for (let i = 0; i < 27; i++) {
            const t = Math.sin(i * 12.34 + seed);
            const h = span * Math.cos(i * 3.79 - seed);
            ctx.fillStyle = i % 3 === 0 ? 'rgba(200,224,229,0.34)' : 'rgba(28,52,68,0.16)';
            ctx.fillRect(t * length, h, length * (0.04 + 0.08 * Math.sin(i) ** 2), 0.014);
        }
    } else {
        // Roughness varies across the broken film. Preserve the grain of
        // the asphalt on damp ground but level its bump where water collects.
        ctx.fillStyle = mode === 'bumpMap' ? 'rgba(128,128,128,0.87)' : '#5a5a5a';
        ctx.fill(bank);
        if (mode === 'roughnessMap') {
            ctx.strokeStyle = 'rgba(135,135,135,0.65)';
            ctx.lineWidth = 0.081;
            ctx.stroke(bank);
        }
    }
    ctx.restore();
}

export function createFloristRoad() {
    const road = createAsphaltTextures({
        wet: true, cracks: false, customPuddles: [], seed: 86213,
        cornerRoadMarkings: true, stopLineZ: 1.55, worldW: width, worldD: depth,
        hydrant: true, hydrantX: 0.165, hydrantY: 0.835,
        roadText: '止まれ', textX: 0.915, textY: 0.54,
        textRot: Math.PI, textScale: 0.044, textStretchY: 1.48,
    });
    // The atlas may rewrap a cached canvas in a fresh GPU texture on remount.
    // This seed is reserved for the florist. Never repaint an existing canvas.
    if (painted.has(road.map.image)) return road;
    for (const [kind, tex] of Object.entries(road)) {
        const c = tex.image, ctx = c.getContext('2d');
        ctx.save();
        ctx.setTransform(c.width / width, 0, 0, c.height / depth, c.width / 2, c.height / 2);
        if (kind === 'map') {
            // Tracks run parallel to each kerb. Faded patches and hairline
            // seams sit below the water and stay clear of the painted marks.
            for (const z of [4.09, 5.34]) {
                const wear = ctx.createLinearGradient(0, z - 0.32, 0, z + 0.29);
                wear.addColorStop(0, 'rgba(20,28,35,0)');
                wear.addColorStop(0.5, 'rgba(20,28,35,0.107)');
                wear.addColorStop(1, 'rgba(20,28,35,0)');
                ctx.fillStyle = wear;
                ctx.fillRect(-6.39, z - 0.32, 12.78, 0.61);
            }
            ctx.lineWidth = 0.018;
            ctx.strokeStyle = 'rgba(22,36,48,0.42)';
            ctx.beginPath();
            ctx.moveTo(-1.96, 5.78);
            ctx.lineTo(-1.91, 4.51);
            ctx.lineTo(-1.94, 3.63);
            ctx.moveTo(4.57, -3.87);
            ctx.lineTo(6.37, -3.84);
            ctx.stroke();
        }
        water(ctx, kind, -5.581, 3.916, 0.673, 0.173, -0.027, 2);
        water(ctx, kind, -0.411, 3.991, 1.581, 0.341, 0.067, 3.1);
        water(ctx, kind, 1.326, 4.106, 0.171, 0.046, 0.034, 5.2);
        water(ctx, kind, 2.79, 4.771, 0.574, 0.16, -0.096, 1.23);
        water(ctx, kind, 3.49, 4.728, 0.077, 0.038, 0.02, 4.45);
        water(ctx, kind, 4.81, -3.598, 1.412, 0.259, 1.52, 4.2);
        water(ctx, kind, 5.41, -2.393, 0.577, 0.209, 1.37, 1.61);
        water(ctx, kind, 5.45, -3.26, 0.18, 0.045, 1.68, 2.61);
        water(ctx, kind, 4.547, 2.976, 0.516, 0.18, -0.79, 3.94);
        ctx.restore();
        tex.needsUpdate = true;
    }
    painted.add(road.map.image);
    return road;
}

// The plinth is a cut section of the street: a dark wearing course, a
// chamfered apron, concrete expansion joints and glazed drainage sleeves.
export function finishFloristStreet(b, m, ultra) {
    for (let k = 0; k < 4; k++) {
        const half = k % 2 ? 5.8 : 6.4;
        const outward = k % 2 ? 6.4 : 5.8;
        b.local([0, 0, 0], [0, k * Math.PI / 2, 0], () => {
            const course = (y0, z0, y1, z1, c0, c1) => b.patch([-half, y0, outward + z0], [half, y0, outward + z0],
                [half, y1, outward + z1], [-half, y1, outward + z1], c0, c1);
            course(-0.004, 0.002, -0.081, 0.002, 0x565f65, 0x3c464d);
            course(-0.081, 0.002, -0.106, 0.008, 0x9a9d98, 0x7e8484);
            course(-0.106, 0.008, -0.613, 0.008, 0x858a87, 0x777d7c);
            course(-0.613, 0.008, -0.682, 0.027, 0x9ba39d, 0x606b6e);
            course(-0.682, 0.027, -0.719, 0.027, 0x475155, 0x3d494e);
            const pitch = 2 * half / 8;
            for (let j = -3; j <= 3; j++) {
                const x = j * pitch;
                b.patch([x - 0.009, -0.106, outward + 0.011], [x + 0.009, -0.106, outward + 0.011],
                    [x + 0.009, -0.612, outward + 0.011], [x - 0.009, -0.612, outward + 0.011], 0x616768, 0x59635f);
                if (ultra) for (const side of [-1, 1]) {
                    const a = x + 0.084 * side;
                    b.patch([a - 0.021, -0.191, outward + 0.012], [a + 0.021, -0.191, outward + 0.012],
                        [a + 0.021, -0.232, outward + 0.012], [a - 0.021, -0.232, outward + 0.012], 0x626969, 0x929593);
                }
            }
            for (const x of [-2.5 * pitch, 2.5 * pitch]) {
                b.local([x, -0.364, outward], [Math.PI / 2, 0, 0], () => {
                    b.turned(0, 0, 0, [[0.007, 0.137, 0x525b5e], [0.029, 0.122, 0xa2a8a8],
                        [0.035, 0.097, 0x9a8874], [0.014, 0.079, 0x3f4647], [0.012, 0.003, 0x252d30]], ultra ? 11 : 9);
                });
            }
        });
    }
    // Cast hatch sits directly inside the original painted hydrant marking.
    const x = width * (0.165 + 0.145 * 0.27 - 0.5);
    const z = depth * (0.835 + 0.088 * 0.5 - 0.5);
    m.box(0x4b5051, x, 0.012, z, 0.647, 0.012, 0.661);
    m.box(0xd9a333, x, 0.022, z, 0.593, 0.012, 0.605);
    for (let j = -3; j <= 3; j++) m.box(0xe6ba47, x + 0.071 * j, 0.03, z, 0.018, 0.011, 0.372);
    for (const s of [-1, 1]) {
        m.box(0x76562d, x, 0.029, z + 0.231 * s, 0.144, 0.008, 0.036);
        for (const dx of [-0.251, 0.251]) m.oval(0x816037, x + dx, 0.029, z + 0.256 * s, 0.019, 0.009, 0.019);
    }
}
