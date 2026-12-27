/* 门口是一整扇可开启的滑门。拆去前右两面墙，留下窄窄的地轨与收边，
 * 后墙和靠窗吧台围出这个角落；从背面绕看时仍是有布线和冷凝机的店。 */
import {THREE} from '../threeRef.js';
import {makeSurface, printArea, radioPlate} from '../assets/nightmartPrint.js';
import {paintEveningStreet} from '../assets/nightmartVista.js';
import {laySurfaces} from '../assets/nightmartSurfaces.js';
import {buildFacade} from './nightmartFacade.js';
import {furnishEntry} from './nightmartEntry.js';

const DARK = 0x193744,
    GREEN = 0x12635d,
    MINT = 0x5db9a7,
    TRIM = 0xabc3c7;
const WHITE = 0xe8ddc2,
    COPPER = 0xce9255;

function flooring({shell, steel, wood}) {
    shell.box(0xb1b19e, 0, -0.0495, -0.1, 7.22, 0.096, 5.03);
    for (const x of [-3.53, 3.53]) steel.box(DARK, x, 0.018, -0.11, 0.106, 0.063, 5.035);
    steel.box(DARK, 0, -0.007, 2.37, 7.19, 0.033, 0.094);
    for (const z of [2.34, 2.398]) steel.box(TRIM, 0, 0.013, z, 7.13, 0.01, 0.012);
    // 门前吸水垫；让开推门轨道，踏入后再上架。
    wood.soft(0x18383c, -1.36, 0.009, 1.7, 1.29, 0.018, 1.04, 0.046);
    for (let n = 0; n < 19; n++) {
        wood.box(0x3c6364, -1.36, 0.021, 1.24 + 0.051 * n, 1.22, 0.008, 0.021);
    }
    for (const side of [-1, 1]) wood.box(COPPER, -1.36 + 0.588 * side, 0.026, 1.7, 0.013, 0.007, 0.943);
}

// 会透过的窗雾，冷凝水只聚在边缘；中间与上方故意留暗、不画文字。
function paneCondensation(root, ultra) {
    const map = makeSurface(ultra ? 1536 : 768, ultra ? 896 : 448, (ctx, w, h) => {
        ctx.scale(w / 1024, h / 512);
        let state = 9827;
        const rand = () => (state = (state * 16807) % 2147483647) / 2147483647;
        const wash = ctx.createLinearGradient(0, 0, 0, 512);
        wash.addColorStop(0, '#66778925');
        wash.addColorStop(0.38, '#6888960a');
        wash.addColorStop(0.66, '#5269741b');
        wash.addColorStop(0.84, '#94a7aa40');
        wash.addColorStop(1, '#9ba7a46b');
        ctx.fillStyle = wash;
        ctx.fillRect(0, 0, 1024, 512);
        for (let i = 0; i < (ultra ? 2450 : 800); i++) {
            const x = rand() * 1024,
                y = rand() * 512,
                r = 0.32 + rand() ** 5 * 2.25;
            if (i % 38 === 0) {
                const len = 26 + rand() * 77;
                const trail = ctx.createLinearGradient(x, y - len, x, y);
                trail.addColorStop(0, '#c1dfed00');
                trail.addColorStop(1, '#aec8cd58');
                ctx.strokeStyle = trail;
                ctx.lineWidth = 0.43 + rand() * 0.83;
                ctx.beginPath();
                ctx.moveTo(x + 3, y - len);
                ctx.bezierCurveTo(x - 4, y - len * 0.7, x + 1.5, y - len * 0.24, x, y);
                ctx.stroke();
            }
            ctx.fillStyle = '#09192285';
            ctx.beginPath();
            ctx.ellipse(x, y, r, r * (1.06 + rand() * 0.32), 0.09, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#dcf6ffc6';
            ctx.beginPath();
            ctx.ellipse(x - r * 0.14, y + r * 0.63, r * 0.57, r * 0.33, 0, 0, Math.PI * 2);
            ctx.fill();
            if (r > 1.9) {
                ctx.beginPath();
                ctx.arc(x + r * 0.38, y - r * 0.68, r * 0.236, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        ctx.transform(1, 0, -0.52, 1, 0, 0);
        for (const x of [367, 403, 814]) {
            ctx.fillStyle = '#b5d0da13';
            ctx.fillRect(x, 0, x === 403 ? 9 : 31, 512);
        }
    });
    if (!map) return;
    const mat = new THREE.MeshBasicMaterial({
        map,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
    });
    mat.forceSinglePass = true;
    const night = makeSurface(ultra ? 1024 : 512, ultra ? 512 : 256, paintEveningStreet);
    // 只从吧台透过玻璃看见远处的灯影，街面看进去仍是店内陈设。
    if (night) {
        const reflections = new THREE.Mesh(
            new THREE.PlaneGeometry(4.83, 2.915),
            new THREE.MeshBasicMaterial({map: night, transparent: true, depthWrite: false, opacity: 0.94})
        );
        reflections.rotation.y = Math.PI / 2;
        reflections.position.set(-3.507, 1.586, -0.089);
        reflections.name = 'nightmart_window_lights';
        // 视差只移远处街景，近处的雨滴和窗框锁在一起。侧面绕看时留出取样边界。
        night.repeat.set(0.89, 0.9);
        reflections.userData.noMerge = true;
        reflections.onBeforeRender = (_renderer, _scene, camera) => {
            const eye = camera.position;
            night.offset.set(0.055 + THREE.MathUtils.clamp((eye.z - 0.5) * 0.13, -0.054, 0.054),
                0.05 + THREE.MathUtils.clamp((1.71 - eye.y) * 0.17, -0.049, 0.049));
        };
        root.add(reflections);
    }
    const side = new THREE.Mesh(new THREE.PlaneGeometry(4.83, 2.915), mat);
    side.position.set(-3.497, 1.586, -0.089);
    side.rotation.y = Math.PI / 2;
    side.name = 'nightmart_condensation';
    const front = new THREE.Mesh(new THREE.PlaneGeometry(1.48, 2.895), mat);
    front.position.set(-2.76, 1.579, 2.327);
    front.name = 'nightmart_sliding_door';
    root.add(side, front);
}

function shopWindow({steel, enamel, glass, lights}, ink) {
    for (const z of [-2.535, -0.977, 0.75, 2.36]) {
        steel.box(DARK, -3.515, 1.606, z, 0.131, 3.213, 0.092);
        steel.box(TRIM, -3.446, 1.604, z, 0.015, 3.184, 0.04);
    }
    for (const y of [0.091, 0.865, 3.092]) {
        steel.box(DARK, -3.51, y, -0.09, 0.108, 0.114, 4.896);
        steel.box(TRIM, -3.447, y, -0.09, 0.018, 0.018, 4.87);
    }
    glass.box(0x89a7b0, -3.514, 1.588, -0.09, 0.012, 2.93, 4.855);
    enamel.box(GREEN, -3.51, 3.205, -0.09, 0.183, 0.169, 5.033);
    for (const x of [-3.428, -2.038]) {
        steel.box(DARK, x, 1.555, 2.348, 0.077, 3.018, 0.081);
        steel.box(TRIM, x, 1.555, 2.392, 0.039, 2.994, 0.012);
    }
    glass.box(0x589daf, -2.739, 1.568, 2.353, 1.369, 2.88, 0.012);
    enamel.box(GREEN, -2.744, 0.61, 2.385, 1.375, 0.138, 0.016);
    enamel.box(COPPER, -2.744, 0.516, 2.385, 1.375, 0.027, 0.016);
    steel.box(DARK, -2.734, 1.61, 2.397, 0.593, 0.346, 0.024);
    ink.place(printArea.door, -2.734, 1.61, 2.411, 0.567, 0.32);
    steel.pipe(
        TRIM,
        0.023,
        [
            [-2.1, 0.96, 2.37],
            [-2.1, 0.99, 2.504],
            [-2.1, 1.469, 2.504],
            [-2.1, 1.5, 2.37],
        ],
        13
    );
    steel.box(DARK, -2.764, 3.144, 2.346, 1.689, 0.178, 0.178);
    enamel.box(GREEN, -2.747, 3.178, 2.443, 1.658, 0.108, 0.03);
    lights.box(WHITE, -2.73, 3.042, 2.344, 1.369, 0.019, 0.061);
}

// 灯罩、光源和盆栽共用同一根垂线。
export const readingLamp = {x: -3.242, y: 1.648, z: 0.309};
function readingNook({wood, steel, enamel, lights}, ultra) {
    const {x, z} = readingLamp, y = 0.9495;
    const sides = ultra ? 20 : 12;
    steel.box(DARK, -3.421, 1.974, 0.75, 0.046, 0.158, 0.075);
    steel.rod(COPPER, [-3.418, 2.013, 0.75], [x, 2.013, z], 0.012, 8);
    steel.rod(DARK, [x, 2.025, z], [x, 1.867, z], 0.011, 8);
    enamel.turned(x, 1.676, z, [
        [0, 0.148, 0xfbd492], [0.008, 0.157, COPPER], [0.016, 0.155, GREEN],
        [0.036, 0.131, GREEN], [0.115, 0.095, 0x358275], [0.152, 0.043, GREEN],
        [0.159, 0.038, COPPER], [0.191, 0.032, COPPER], [0.191, 0.003, DARK],
    ], sides);
    lights.turned(x, readingLamp.y, z, [
        [0, 0.002, WHITE], [0.006, 0.082, WHITE], [0.03, 0.149, 0xffc885],
    ], sides);
    // 陶盆、釉边和土面。叶片两面各自沿中脉折起，尖端往盆沿外侧垂。
    enamel.turned(x, y, z, [
        [0, 0.073, 0x5a3828], [0.009, 0.086, 0x96543b], [0.019, 0.084, 0xffd597],
        [0.019, 0.073, 0x764430], [0.013, 0.059, 0x69341d], [0.019, 0.061, 0xb7663e],
        [0.084, 0.074, 0xdf8150], [0.091, 0.076, 0xffce8d], [0.103, 0.079, 0xc27146],
        [0.104, 0.086, 0xffce8d], [0.124, 0.087, 0xca6540], [0.128, 0.075, 0xd99156],
        [0.116, 0.071, 0x462e1d],
    ], sides);
    wood.turned(x, y, z, [[0.118, 0.072, 0x342215], [0.121, 0.001, 0x3c281a]], sides);
    for (let i = 0; i < (ultra ? 19 : 12); i++) {
        const a = i * 2.4, h = 0.124 + i % 5 * 0.031, r = 0.223 - h * 0.51;
        const tint = [0x40784c, 0x78a94e, 0x22785a, 0x659b46][i % 4];
        const v = (t, rise, d, lit) => wood.vertex({
            x: x + t * r * Math.cos(a) - d * Math.sin(a),
            z: z + t * r * Math.sin(a) + d * Math.cos(a),
            y: y + 0.115 + h * rise,
        }, tint, lit);
        const width = 0.021 + i % 4 * 0.004;
        for (const d of [width, -width]) {
            const base = v(0.1, 0, 0, 0.46), tip = v(1, 0.1 + (i % 5) * 0.18, 0, 1.2);
            const left = v(0.5, 0.624, d, 1), ridge = v(0.47, 0.71, 0, 1.42);
            const right = v(0.5, 0.624, -d, 0.71);
            const end = v(0.79, 0.59 + i % 5 * .08, 0, 1.28);
            const leftTip = v(0.78, 0.523 + i % 5 * .08, d * .68, 1.06);
            const rightTip = v(0.78, 0.523 + i % 5 * .08, -d * .68, .73);
            wood.indices.push(base, left, ridge, base, ridge, right,
                left, leftTip, end, left, end, ridge, ridge, end, rightTip, ridge, rightTip, right,
                leftTip, tip, end, end, tip, rightTip);
        }
    }
}

function backWall({shell, steel, enamel, wood, lights}, ink, ultra) {
    shell.box(0x22515a, 0, 1.62, -2.564, 7.188, 3.25, 0.168);
    shell.box(0xcee0cb, 0.9, 1.4, -2.459, 5.284, 2.792, 0.043);
    shell.box(0x31545d, 3.488, 1.612, -1.49, 0.17, 3.223, 2.013);
    wood.box(0xdbb77f, 3.39, 1.346, -1.505, 0.044, 2.679, 1.979);
    for (let i = 0; i < 17; i++) {
        wood.box(0x956a48, 3.357, 1.35, -2.428 + 0.117 * i, 0.034, 2.625, 0.029);
    }
    for (const [y, h, color] of [
        [2.74, 0.123, MINT],
        [2.92, 0.173, GREEN],
        [3.102, 0.036, COPPER],
        [3.22, 0.089, DARK],
    ]) {
        enamel.box(color, 0, y, -2.452, 7.19, h, 0.17);
        enamel.box(color, 3.39, y, -1.52, 0.179, h, 2.036);
    }
    steel.box(DARK, -0.085, 2.907, -2.298, 2.814, 0.59, 0.16);
    for (const y of [2.621, 3.196]) {
        lights.box(WHITE, -0.085, y, -2.194, 2.748, 0.015, 0.034);
    }
    steel.box(DARK, 2.524, 2.127, -2.368, 1.568, 0.678, 0.168);
    ink.place(printArea.menu, 2.524, 2.127, -2.281, 1.488, 0.587);
    wood.box(0x79482c, 2.512, 1.766, -2.315, 1.639, 0.046, 0.236);
    steel.box(0xb87b47, 2.512, 1.771, -2.191, 1.647, 0.027, 0.014);
    lights.box(0xffdb90, 2.512, 1.735, -2.267, 1.488, 0.018, 0.072);
    // 外带碗叠在加热柜顶部，避开背墙灯条。
    for (let i = 0; i < 2; i++) {
        const x = 1.767 + i * 0.298;
        enamel.turned(x, 1.482, -2.035, [
            [0, 0.071, 0x9c6638], [0.076, 0.107, 0xefc483], [0.082, 0.111, WHITE],
            [0.091, 0.107, 0xa4754e], [0.101, 0.112, WHITE], [0.111, 0.107, 0xa4754e],
            [0.12, 0.112, WHITE], [0.13, 0.107, 0xa4754e], [0.14, 0.112, WHITE],
            [0.143, 0.104, WHITE], [0.071, 0.076, 0xb28553], [0.071, 0.001, 0xb28553],
        ], ultra ? 16 : 10);
    }
    wood.soft(0x4d372f, -2.583, 1.813, -2.043, 1.725, 0.886, 0.805, 0.036);
    steel.box(0x224143, -2.583, 2.025, -1.527, 1.723, 0.342, 0.233);
    // 顶灯由后墙钢臂承重，没有悬空的细线。
    for (const x of [-2.555, 2.41]) {
        for (const d of [-1, 1]) {
            steel.box(DARK, x + 0.657 * d, 3.164, -1.682, 0.038, 0.042, 1.586);
            steel.box(TRIM, x + 0.657 * d, 2.992, -0.999, 0.017, 0.326, 0.017);
        }
        enamel.soft(GREEN, x, 2.82, -1.001, 1.687, 0.122, 0.232, 0.047);
        enamel.box(TRIM, x, 2.767, -1.001, 1.701, 0.052, 0.256);
        for (const z of [-0.948, -1.054])
            lights.rod(WHITE, [x - 0.811, 2.723, z], [x + 0.811, 2.723, z], 0.036);
    }
    // 背街立面：上下压条、雨槽、双冷凝机、百叶与保温管束。
    for (let i = 0; i < 16; i++) steel.box(0x2d6068, -3.341 + i * 0.445, 1.581, -2.654, 0.036, 3.181, 0.045);
    steel.box(DARK, 0, 3.224, -2.64, 7.183, 0.107, 0.16);
    for (const x of [-1.79, -0.54]) {
        enamel.soft(0x9baca7, x, 1.155, -2.832, 1.08, 0.698, 0.355, 0.046);
        steel.rod(DARK, [x - 0.16, 1.15, -2.997], [x - 0.16, 1.15, -3.019], 0.283, 24);
        steel.rod(TRIM, [x - 0.16, 1.15, -3.019], [x - 0.16, 1.15, -3.041], 0.066);
        for (let i = -6; i <= 6; i++) {
            steel.box(
                TRIM,
                x - 0.16,
                1.15 + i * 0.043,
                -3.038,
                2 * Math.sqrt(0.081 - (i * 0.043) ** 2),
                0.012,
                0.011
            );
            if (ultra) steel.box(DARK, x + 0.318, 1.15 + i * 0.036, -3.014, 0.238, 0.012, 0.012);
        }
        for (const d of [-1, 1]) steel.box(DARK, x + d * 0.342, 0.785, -2.824, 0.063, 0.057, 0.365);
        steel.pipe(
            0x9bafb7,
            0.034,
            [
                [x, 1.442, -2.828],
                [x, 1.8, -2.734],
                [x + 0.2, 2.019, -2.724],
                [x + 0.265, 2.444, -2.61],
            ],
            17
        );
    }
    steel.box(DARK, 1.748, 2.797, -2.722, 2.48, 0.565, 0.124);
    ink.place(printArea.sign, 1.748, 2.797, -2.787, 2.396, 0.48, Math.PI);
    // 外墙有覆板接缝、排水管与两枚通风格栅。
    for (let i = 0; i < 10; i++) steel.box(0x3d6670, 3.581, 1.61, -2.493 + 0.214 * i, 0.019, 3.163, 0.029);
    steel.box(DARK, 3.599, 0.17, -1.512, 0.033, 0.263, 2.118);
    steel.box(DARK, 3.599, 3.151, -1.512, 0.033, 0.134, 2.118);
    for (const z of [-1.077, -1.74]) {
        steel.box(0x193239, 3.617, 0.845, z, 0.061, 0.541, 0.496);
        for (let i = 0; i < 8; i++) steel.box(0x607f85, 3.655, 0.63 + i * 0.061, z, 0.026, 0.023, 0.427);
    }
    steel.rod(0x3d6873, [3.634, 0.021, -2.399], [3.634, 3.17, -2.399], 0.043);
    for (const y of [0.303, 1.688, 3.108]) steel.box(TRIM, 3.629, y, -2.401, 0.139, 0.046, 0.12);
    steel.box(DARK, 3.617, 2.067, -1.397, 0.061, 0.697, 1.186);
    ink.place(printArea.door, 3.651, 2.067, -1.397, 1.134, 0.639, Math.PI / 2);
    // 剖面右侧的转角立柱。
    steel.box(DARK, 3.454, 1.613, -0.5, 0.253, 3.234, 0.224);
}

export function buildShop(root, buckets, ink, signs, ultra) {
    flooring(buckets);
    laySurfaces(root, ultra);
    shopWindow(buckets, ink);
    readingNook(buckets, ultra);
    backWall(buckets, ink, ultra);
    furnishEntry(buckets, ink, ultra);
    buildFacade(root, buckets, ink, signs, ultra);
    paneCondensation(root, ultra);
    return radioPlate(root, -2.583, 2.025, -1.403);
}
