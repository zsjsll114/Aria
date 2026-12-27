/* 实体店面：砖柱承托低雨檐，保留可见滑门和低窗台，不再用整圈亮玻璃作外墙。 */
import {THREE} from '../threeRef.js';
import {makeSurface, printArea} from '../assets/nightmartPrint.js';
import {district} from '../assets/nightmartLocalPrint.js';
import {windowAwning} from './nightmartJoinery.js';
import {MartBatch} from './nightmartFixtures.js';

const BRONZE = 0x3a403e,
    JADE = 0x295950,
    CHALK = 0xc8b18b,
    OCHRE = 0xad5539,
    STEEL = 0x8a8d80;

function glazedOpening(root, {wood, shell, steel, enamel}, signs, ultra) {
    for (const [x, weight] of [
        [-0.541, 0.115],
        [1.392, 0.119],
        [3.241, 0.127],
    ]) {
        steel.box(BRONZE, x, 1.522, 2.364, weight, 3.056, 0.162);
        steel.box(STEEL, x + 0.013, 1.514, 2.454, 0.031, 3.01, 0.018);
    }
    steel.box(BRONZE, -1.668, 2.673, 2.401, 3.558, 0.201, 0.215);
    enamel.soft(JADE, -1.457, 2.661, 2.525, 0.272, 0.103, 0.145, 0.034);
    enamel.box(0xbf8855, -1.456, 2.656, 2.602, 0.089, 0.015, 0.008);
    for (const y of [0.563, 2.535]) steel.box(BRONZE, 1.36, y, 2.379, 3.772, 0.074, 0.164);
    shell.box(0x635b4e, 1.36, 0.244, 2.405, 3.738, 0.489, 0.189);
    enamel.box(JADE, 1.36, 0.279, 2.513, 3.677, 0.339, 0.027);
    enamel.box(0xbb8d62, 1.359, 0.467, 2.531, 3.674, 0.025, 0.023);
    for (let i = 0; i < 32; i++) {
        wood.box(i % 3 ? 0x466e61 : 0x52796b, -0.429 + i * 0.115, 0.275, 2.537, 0.038, 0.327, 0.012);
    }
    for (const [x, y, area, width, h] of [
        [-2.313, 1.87, district.bread, 0.327, 0.47],
        [-2.306, 1.443, district.service, 0.329, 0.328],
        [2.872, 1.472, district.window, 0.565, 0.433],
    ]) {
        enamel.box(0x7b6651, x, y, 2.442, width + 0.038, h + 0.028, 0.015);
        signs.place(area, x, y, 2.451, width, h);
    }
    const map = makeSurface(ultra ? 768 : 384, 384, (ctx, w, h) => {
        ctx.scale(w / 1024, h / 512);
        const veil = ctx.createLinearGradient(0, 0, 0, 512);
        veil.addColorStop(0, '#42606e52');
        veil.addColorStop(0.23, '#4c6a7312');
        veil.addColorStop(0.66, '#1b4e650b');
        veil.addColorStop(1, '#708b9733');
        ctx.fillStyle = veil;
        ctx.fillRect(0, 0, 1024, 512);
        ctx.save();
        ctx.transform(1, 0, -0.266, 1, 0, 0);
        for (const [x, width, alpha] of [
            [317, 53, '#9ac1c713'],
            [389, 11, '#bcd2d61a'],
            [812, 19, '#a8c6cc14'],
        ]) {
            ctx.fillStyle = alpha;
            ctx.fillRect(x, 0, width, 512);
        }
        ctx.restore();
        let seed = 413;
        const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
        for (let i = 0; i < (ultra ? 773 : 226); i++) {
            const x = random() * 1024,
                y = random() ** 0.63 * 512;
            const r = 0.43 + random() ** 3 * 1.66;
            if (i % 31 === 0) {
                ctx.fillStyle = '#9fc0cf2e';
                ctx.fillRect(x - 0.5, y - 36 * random(), 0.88, 41);
            }
            ctx.fillStyle = '#23333953';
            ctx.beginPath();
            ctx.ellipse(x, y, r, r * 1.38, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ddf1f092';
            ctx.fillRect(x - r * 0.53, y + r * 0.39, r, r * 0.61);
        }
    });
    if (!map) return;
    const material = new THREE.MeshBasicMaterial({
        map,
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
    });
    material.forceSinglePass = true;
    const front = new THREE.Mesh(new THREE.PlaneGeometry(3.707, 1.972), material);
    front.name = 'nightmart_display_window';
    front.position.set(1.354, 1.546, 2.399);
    root.add(front);
}

function eave({shell, wood, steel, enamel, lights}, strip, ink, ultra) {
    shell.soft(BRONZE, 0, 3.04, 2.582, 7.674, 0.569, 1.096, 0.071, 4);
    steel.soft(0x4f5b62, 0, 3.341, 2.548, 7.715, 0.065, 1.187, 0.079, 5);
    enamel.box(JADE, 0, 2.885, 3.137, 7.574, 0.117, 0.081);
    enamel.box(OCHRE, 0, 3.223, 3.137, 7.58, 0.057, 0.083);
    enamel.box(CHALK, 0, 3.049, 3.136, 7.58, 0.271, 0.069);
    strip.box(0xf1d2a5, 0, 2.796, 3.126, 7.425, 0.028, 0.027);
    wood.box(0x7b6555, 0, 2.765, 2.601, 7.557, 0.031, 0.999);
    for (let i = 0; i < 7; i++) {
        const x = -3.237 + i * 1.076;
        steel.rod(0x847661, [x, 2.711, 2.668], [x, 2.756, 2.668], 0.092, 13);
        lights.rod(0xffd88e, [x, 2.703, 2.668], [x, 2.713, 2.668], 0.063, 11);
    }
    // 从侧街可认出店面边饰；不是漂浮的光管。
    for (const x of [-3.62, 3.62]) {
        shell.soft(0x4a5759, x, 3.061, -0.158, 0.369, 0.486, 4.575, 0.064);
        const f = x + Math.sign(x) * 0.186;
        enamel.box(OCHRE, f, 3.221, -0.108, 0.031, 0.049, 4.581);
        enamel.box(CHALK, f, 3.06, -0.108, 0.033, 0.269, 4.586);
        enamel.box(JADE, f, 2.899, -0.108, 0.034, 0.078, 4.586);
    }
    // 转角包边连接侧窗雨檐与主灯箱，光带边缘有实体压条。
    for (const d of [-1, 1]) {
        const side = d * 3.843;
        for (const [y, h, tone] of [
            [3.221, 0.053, OCHRE],
            [3.06, 0.277, CHALK],
            [2.899, 0.09, JADE],
        ]) {
            enamel.box(tone, side, y, 2.652, 0.034, h, 0.944);
        }
        steel.box(BRONZE, d * 3.788, 3.044, 3.135, 0.054, 0.458, 0.098);
        strip.box(0xf5d7a3, d * 3.145, 3.171, 3.182, 1.191, 0.043, 0.019);
        for (const y of [2.842, 3.253]) steel.box(0xa48b58, d * 3.146, y, 3.181, 1.176, 0.024, 0.025);
    }
    steel.soft(BRONZE, 0.045, 3.138, 3.171, 4.989, 1.069, 0.18, 0.055);
    enamel.box(CHALK, 0.046, 3.144, 3.27, 4.926, 0.993, 0.032);
    ink.place(printArea.sign, 0.047, 3.145, 3.295, 4.826, 0.929);
    strip.box(0xe7c68e, 0.046, 3.635, 3.268, 4.948, 0.021, 0.048);
    if (ultra) {
        for (let j = -13; j <= 13; j++) steel.box(0x686c6c, j * 0.274, 3.379, 2.754, 0.018, 0.011, 0.732);
        for (const x of [-2.334, 2.428]) {
            for (const y of [2.713, 3.58]) steel.rod(STEEL, [x, y, 3.289], [x, y, 3.306], 0.015);
        }
    }
}

// 玻璃吊灯沿窗框两端布置，帽沿、护笼和接线座连到檐底。
function pendantPair({steel, enamel, lights}, ultra) {
    for (const x of [-3.199, 3.206]) {
        const z = 2.887;
        steel.rod(BRONZE, [x, 2.482, z], [x, 2.766, z], 0.021, 8);
        steel.rod(STEEL, [x, 2.729, z], [x, 2.761, z], 0.087, 10);
        enamel.turned(
            x,
            2.421,
            z,
            [
                [0, 0.192, JADE],
                [0.034, 0.192, 0x4d8872],
                [0.094, 0.08, JADE],
                [0.129, 0.046, CHALK],
            ],
            14
        );
        lights.turned(
            x,
            2.165,
            z,
            [
                [0, 0.046, CHALK],
                [0.041, 0.127, CHALK],
                [0.206, 0.134, CHALK],
                [0.263, 0.102, CHALK],
            ],
            14
        );
        steel.rod(BRONZE, [x, 2.143, z], [x, 2.193, z], 0.11, 12);
        if (ultra) {
            for (let i = 0; i < 6; i++) {
                const a = (i * Math.PI) / 3,
                    u = x + Math.sin(a) * 0.131,
                    v = z + Math.cos(a) * 0.131;
                steel.rod(BRONZE, [u, 2.191, v], [u, 2.446, v], 0.01, 5);
            }
            steel.rim(0xac7840, x, 2.201, z, 0.137, 0.013, 14);
        }
    }
}

function blade({wood, steel, enamel}, strip, ink) {
    const x = -3.6,
        y = 3.979,
        z = 2.516;
    // 双面灯箱由外墙挑臂承重，让进街后先看见「24 小时」。
    steel.box(BRONZE, x, y, 1.347, 0.153, 0.855, 0.086);
    steel.rod(BRONZE, [-3.59, y + 0.337, 1.311], [x, y + 0.337, z], 0.034);
    steel.rod(BRONZE, [-3.59, y - 0.323, 1.311], [x, y - 0.323, z], 0.033);
    steel.rod(BRONZE, [x, y + 0.337, 1.336], [x, y - 0.321, z - 0.033], 0.025);
    steel.soft(BRONZE, x, y, z, 0.136, 0.822, 0.83, 0.054);
    for (const side of [-1, 1]) {
        enamel.box(CHALK, x + 0.078 * side, y, z, 0.022, 0.744, 0.753);
        ink.place(printArea.hours, x + 0.091 * side, y, z, 0.699, 0.71, (side * Math.PI) / 2);
    }
    strip.box(0xe8c38c, x, y + 0.401, z, 0.109, 0.013, 0.73);
    wood.box(0xb69067, x, y, z + 0.421, 0.084, 0.693, 0.037);
    steel.pipe(
        BRONZE,
        0.021,
        [
            [x, y + 0.342, z - 0.395],
            [x, y + 0.402, z - 0.497],
            [x - 0.082, y + 0.431, z - 0.732],
            [x + 0.021, y + 0.31, 1.293],
        ],
        13
    );
}

export function buildFacade(root, buckets, ink, signs, ultra) {
    const strip = new MartBatch();
    glazedOpening(root, buckets, signs, ultra);
    eave(buckets, strip, ink, ultra);
    blade(buckets, strip, ink);
    pendantPair(buckets, ultra);
    windowAwning(buckets, ultra);
    const panels = strip.mesh('nightmart_storefront_lights', {emissive: 0xf8ca8c, emissiveIntensity: 1.78});
    root.add(panels);
}
