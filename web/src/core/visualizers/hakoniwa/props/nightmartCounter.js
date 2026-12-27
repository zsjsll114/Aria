/* 热柜使用带分格的水浴槽，不是把几样食物摆在盒子顶上。 */
import { THREE } from '../threeRef.js';
import { makeSurface } from '../assets/nightmartPrint.js';
import { CounterInlay, swatch } from '../assets/nightmartCounterArt.js';
import { tiltDisplay } from './nightmartJoinery.js';
import { buildOden } from './nightmartOden.js';

const DARK = 0x18292e, TEAL = 0x17645e, CHROME = 0xd3d0bd, WALNUT = 0x744732;

function serviceWall({ wood, enamel, steel, glass, lights }, ultra) {
    wood.box(WALNUT, 2.461, 0.451, -2.104, 1.831, 0.895, 0.653);
    wood.soft(0xd8ac78, 2.461, 0.923, -2.104, 1.862, 0.075, 0.702, 0.028);
    for (let i = 0; i < 3; i++) {
        const x = 1.861 + i * 0.598;
        enamel.box(0xede2ce, x, 0.475, -1.758, 0.57, 0.759, 0.048);
        steel.box(0x8b897d, x, 0.768, -1.721, 0.258, 0.026, 0.026);
    }
    // 对流加热柜、冲煮头、外带杯、接水格栅。
    enamel.soft(0x24353a, 1.97, 1.223, -2.112, 0.762, 0.518, 0.542, 0.044);
    enamel.box(0x79503d, 1.877, 1.232, -1.835, 0.5, 0.409, 0.028);
    for (let i = 0; i < 2; i++) {
        steel.box(CHROME, 1.878, 1.106 + i * 0.167, -1.779, 0.469, 0.027, 0.084);
        for (const d of [-1, 1]) {
            const x = 1.879 + d * 0.11, y = 1.161 + i * 0.167;
            enamel.oval(0xc7813f, x, y, -1.774, 0.098, 0.047, 0.057);
            if (ultra) for (let m = -1; m <= 1; m++) {
                enamel.pipe(0xf4c27b, 0.004, [[x + 0.033 * m - 0.009, y + 0.01, -1.72],
                    [x + 0.033 * m, y + 0.039, -1.746],
                    [x + 0.033 * m + 0.012, y + 0.047, -1.78]], 4);
            }
        }
    }
    glass.box(0xffda85, 1.88, 1.23, -1.71, 0.485, 0.391, 0.008);
    for (const y of [1.176, 1.305]) {
        steel.rod(CHROME, [2.219, y, -1.85], [2.219, y, -1.798], 0.04);
        enamel.rod(0x303a39, [2.219, y, -1.8], [2.219, y, -1.785], 0.031);
        enamel.box(0xd2ad5c, 2.219, y + 0.012, -1.784, 0.007, 0.024, 0.004);
    }
    for (const d of [-1, 1]) {
        steel.box(0x7e827e, 1.878 + d * 0.243, 1.23, -1.708, 0.012, 0.416, 0.019);
        steel.box(0x8f9991, 1.878, 1.23 + d * 0.197, -1.706, 0.473, 0.015, 0.019);
    }
    steel.rod(0x657877, [1.713, 1.388, -1.681], [2.041, 1.388, -1.681], 0.013, 9);
    for (const d of [-1, 1]) steel.box(CHROME, 1.87 + d * 0.143, 1.388, -1.695, 0.017, 0.02, 0.031);
    lights.box(0xffd3a5, 1.875, 1.435, -1.763, 0.451, 0.014, 0.091);
    enamel.soft(TEAL, 2.828, 1.313, -2.198, 0.56, 0.699, 0.348, 0.047);
    enamel.soft(DARK, 2.828, 1.525, -1.989, 0.566, 0.268, 0.344, 0.044);
    steel.rod(CHROME, [2.809, 1.394, -1.928], [2.809, 1.334, -1.928], 0.046);
    for (let j = 0; j < 4; j++) {
        enamel.rod(j === 2 ? 0xec9e44 : CHROME, [2.661 + j * 0.111, 1.535, -1.823],
            [2.661 + j * 0.111, 1.535, -1.796], 0.03);
    }
    steel.box(0x747c77, 2.827, 1.469, -1.815, 0.465, 0.009, 0.016);
    enamel.turned(2.809, 1.042, -1.928, [[0, 0.061, 0x6e3930], [0.157, 0.084, 0xe9dbbe],
        [0.166, 0.087, 0xedd5c0], [0.163, 0.081, 0xbc9e7e], [0.14, 0.079, 0x593b2b]], 15);
    enamel.rod(0x472517, [2.809, 1.18, -1.928], [2.809, 1.187, -1.928], 0.078, 15);
    enamel.soft(DARK, 2.828, 0.995, -1.947, 0.56, 0.071, 0.32, 0.038);
    for (let i = -5; i <= 5; i++) steel.box(CHROME, 2.828 + i * 0.04, 1.036, -1.94, 0.012, 0.012, 0.212);
    for (let i = 0; i < (ultra ? 7 : 4); i++) {
        enamel.turned(3.206, 0.964 + i * 0.023, -1.919,
            [[0, 0.054, 0xefe3cd], [0.15, 0.069, 0xefe3cd], [0.16, 0.073, DARK]], 14);
    }
}

function register({ steel, enamel, lights }, inlay, ultra) {
    const x = 1.028;
    // 抽屉与上盖分开压边：抽屉内嵌拉手、锁孔、滚轮脚、底缝。
    enamel.soft(0x253637, x, 1.013, -0.11, 0.672, 0.109, 0.454, 0.024, 2);
    enamel.soft(0x414d51, x, 1.073, -0.114, 0.675, 0.024, 0.461, 0.019, 2);
    for (const side of [-1, 1]) {
        enamel.box(0x171e1c, x + side * 0.249, 0.955, -0.11, 0.062, 0.012, 0.393);
        steel.box(0x768581, x + side * 0.311, 1.013, 0.119, 0.012, 0.073, 0.004);
    }
    enamel.box(0x101815, x, 1.013, 0.117, 0.601, 0.091, 0.007);
    enamel.box(0x405052, x, 1.013, 0.121, 0.591, 0.077, 0.006);
    enamel.box(0x1b2323, x, 1.024, 0.126, 0.207, 0.033, 0.01);
    steel.box(0x9faaa8, x, 1.036, 0.132, 0.211, 0.01, 0.018);
    steel.rod(CHROME, [1.264, 1.011, 0.122], [1.264, 1.011, 0.133], 0.017, 11);
    enamel.box(DARK, 1.264, 1.011, 0.134, 0.004, 0.018, 0.003);
    // 客显带底座、走线槽及背部枢轴。屏幕外侧有细密封边和独立状态灯。
    enamel.soft(DARK, 1.049, 1.099, -0.222, 0.253, 0.028, 0.154, 0.023, 2);
    steel.box(0x8c9691, 1.049, 1.203, -0.217, 0.107, 0.18, 0.081);
    enamel.box(DARK, 1.049, 1.197, -0.171, 0.064, 0.167, 0.014);
    steel.rod(0x546466, [0.958, 1.314, -0.206], [1.14, 1.314, -0.206], 0.036, 9);
    tiltDisplay({ steel, enamel, lights }, inlay, () => {
        enamel.soft(0x233034, 1.049, 1.382, -0.154, 0.539, 0.279, 0.111, 0.022);
        enamel.box(0x0c171a, 1.049, 1.39, -0.099, 0.49, 0.231, 0.008);
        inlay.face(swatch.display, 1.049, 1.39, -0.094, 0.472, 0.215, 0, 1.73);
        for (let i = 0; i < 4; i++) enamel.box(0x677779, 0.842 + i * 0.032, 1.262, -0.096, 0.021, 0.008, 0.008);
        lights.box(CHROME, 1.246, 1.261, -0.096, 0.019, 0.006, 0.007);
        if (ultra) {
            for (let i = 0; i < 9; i++) enamel.box(0x151f1d, 1.32, 1.36 + 0.012 * i, -0.148, 0.003, 0.006, 0.048);
            steel.pipe(0x202324, 0.007, [[1.071, 1.343, -0.211], [1.107, 1.216, -0.229],
                [1.09, 1.117, -0.273], [1.041, 1.08, -0.303]], 7);
        }
    });
    // 桌面收款器配实体键帽、独立显示条和读卡槽，表面与键帽 UV 对齐。
    const cx = 0.862;
    enamel.soft(0x222427, cx, 1.107, -0.032, 0.187, 0.044, 0.262, 0.022, 2);
    enamel.box(0x566060, cx, 1.129, -0.041, 0.154, 0.008, 0.221);
    inlay.face([0, 744, 300, 56], cx, 1.134, -0.117, 0.144, 0.05, Math.PI / 2);
    for (let i = 0; i < 12; i++) {
        const col = i % 3, row = Math.floor(i / 3);
        const px = cx + (col - 1) * 0.049, pz = -0.064 + row * 0.037;
        enamel.box(i === 9 ? 0x9e3c2b : i === 11 ? TEAL : 0xb7c3bc, px, 1.136, pz, 0.042, 0.012, 0.032);
        inlay.face([9 + col * 96, 806 + row * 45, 88, 39], px, 1.143, pz, 0.041, 0.031, Math.PI / 2);
    }
    enamel.box(0x111413, cx, 1.11, 0.101, 0.148, 0.009, 0.004);
    steel.pipe(DARK, 0.006, [[cx, 1.104, -0.16], [0.839, 1.105, -0.244],
        [0.892, 1.094, -0.293], [1.049, 1.097, -0.268]], 9);
    // 另一半台面是扫码窗；腕垫后沿有分色扫描线和胶圈。
    enamel.soft(0x192629, 1.182, 1.095, -0.013, 0.242, 0.02, 0.209, 0.02, 2);
    steel.box(0x819291, 1.182, 1.106, -0.013, 0.223, 0.005, 0.172);
    enamel.box(0x183e41, 1.182, 1.11, -0.013, 0.206, 0.004, 0.159);
    enamel.box(0xe95640, 1.182, 1.113, -0.013, 0.179, 0.002, 0.004);
    for (const side of [-1, 1]) for (const d of [-1, 1]) {
        steel.box(CHROME, 1.182 + 0.079 * side, 1.113, -0.013 + 0.061 * d, 0.022, 0.002, 0.004);
        steel.box(CHROME, 1.182 + 0.089 * side, 1.113, -0.013 + 0.051 * d, 0.004, 0.002, 0.024);
    }
}

function printer({ enamel, steel, lights }, inlay) {
    const x = 1.548;
    enamel.soft(0x343e43, x, 1.028, -0.095, 0.253, 0.156, 0.332, 0.033, 2);
    enamel.soft(0x596368, x, 1.128, -0.095, 0.25, 0.046, 0.326, 0.024, 2);
    enamel.box(0x1b2626, x, 1.15, -0.101, 0.208, 0.021, 0.034);
    steel.box(0x8f998d, x, 1.161, -0.087, 0.191, 0.007, 0.006);
    enamel.box(0x1b2929, x, 1.04, 0.072, 0.183, 0.053, 0.008);
    enamel.box(TEAL, x + 0.053, 1.04, 0.077, 0.055, 0.026, 0.007);
    lights.box(0x85d4b2, x - 0.065, 1.045, 0.078, 0.012, 0.007, 0.006);
    for (let i = 0; i < 5; i++) enamel.box(0x172123, 1.674, 0.993 + i * 0.014, -0.083, 0.004, 0.006, 0.131);
    // 热敏纸越过切刀后自然卷曲。左右边沿轻微错位，防止纸片与切刀重叠。
    let previous;
    for (let k = 0; k <= 9; k++) {
        const t = k / 9;
        const line = [-1, 1].map(d => inlay.vertex([x + 0.073 * d, 1.156 + t * 0.197 + 0.007 * t * d,
            -0.103 - 0.042 * Math.sin(t * 3.17) + 0.011 * t * d], swatch.receipt, (d + 1) / 2, 1 - t, 0xffffff, 1 + t * t));
        if (previous) inlay.band(previous, line);
        previous = line;
    }
}

export function buildCounter(buckets, ink, ultra, root) {
    const { wood, steel, enamel } = buckets;
    serviceWall(buckets, ultra);
    wood.box(0x72412b, 1.967, 0.419, -0.155, 2.706, 0.838, 0.695);
    enamel.soft(TEAL, 1.967, 0.473, -0.155, 2.755, 0.722, 0.745, 0.042);
    for (let i = 0; i < 31; i++) {
        wood.box(i % 2 ? 0x338374 : 0x2f786a, 0.68 + i * 0.0858, 0.459, 0.229, 0.057, 0.674, 0.034);
    }
    for (const y of [0.121, 0.785]) steel.box(0xd89d55, 1.969, y, 0.245, 2.716, 0.023, 0.016);
    wood.soft(0xad6e42, 1.967, 0.862, -0.155, 2.846, 0.085, 0.842, 0.065);
    wood.soft(0xedd1a3, 1.967, 0.925, -0.155, 2.87, 0.05, 0.881, 0.067);
    steel.box(0xc4ac80, 1.967, 0.883, 0.267, 2.72, 0.008, 0.009);
    enamel.box(DARK, 1.967, 0.067, 0.197, 2.69, 0.07, 0.05);
    const inlay = new CounterInlay();
    inlay.face(swatch.ash, 1.967, 0.951, -0.155, 2.79, 0.841, Math.PI / 2);
    register(buckets, inlay, ultra);
    printer(buckets, inlay);
    buildOden(buckets, ink, inlay, ultra);
    if (root) inlay.mount(root, ultra);
    else {
        // 仅构造批次的调用方也须保留食物与纸卷的几何，不分配纹理。
        const batch = buckets.goods;
        const offset = batch.positions.length / 3;
        batch.positions.push(...inlay.positions);
        batch.colors.push(...inlay.colors);
        for (const i of inlay.indices) batch.indices.push(offset + i);
    }
}

// 统一使用相对播放时间驱动；静态导出/减少动态效果时保留一层很淡的热雾。
export function steamTrails(root, count) {
    const map = makeSurface(128, 256, ctx => {
        for (let strand = 0; strand < 3; strand++) {
            for (let n = 0; n < 80; n++) {
                const u = n / 80, r = 3.6 + 15 * u + 1.5 * strand;
                const x = 50 + strand * 14 + Math.sin(u * 8 + strand * 1.7) * (8 + 19 * u);
                const y = 251 - 231 * u;
                const g = ctx.createRadialGradient(x, y, 0, x, y, r);
                const strength = 0.125 * (1 - u) ** 1.22 * Math.min(1, u * 12);
                g.addColorStop(0, 'rgba(255, 249, 224, ' + strength + ')');
                g.addColorStop(1, 'rgba(255, 250, 244, 0)');
                ctx.fillStyle = g;
                ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
            }
        }
    });
    const wisps = [];
    const geometry = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < count; i++) {
        const material = new THREE.MeshBasicMaterial({ map, transparent: true, blending: THREE.AdditiveBlending,
            depthWrite: false, side: THREE.DoubleSide, opacity: 0.44 });
        material.forceSinglePass = true;
        const wisp = new THREE.Mesh(geometry, material);
        wisp.visible = Boolean(map);
        wisp.name = 'nightmart_steam_' + i;
        root.add(wisp);
        wisps.push(wisp);
    }
    return t => {
        for (let i = 0; i < wisps.length; i++) {
            const wisp = wisps[i];
            const cup = i === 0;
            const phase = t * (1.34 + 0.11 * i) + 4.16 * i;
            const height = (cup ? 0.37 : 0.322 + 0.034 * (i % 3)) + 0.078 * Math.cos(phase);
            const x = cup ? -3.121 : 2.177 + (i - 1) * 0.655 / Math.max(1, count - 2);
            const z = cup ? -0.344 : -0.021 + Math.sin(phase) * 0.054;
            wisp.position.set(x + Math.sin(phase) * 0.025, (cup ? 1.111 : 1.225) + 0.5 * height, z);
            wisp.scale.set(height * (cup ? 0.67 : 0.52), height, 1);
            wisp.rotation.set(0, (cup ? 1.57 : 0.751) + 0.5 * Math.cos(phase * 0.8), 0.11 * Math.sin(phase));
            wisp.material.opacity = (cup ? 0.68 : 0.35) + 0.12 * Math.sin(phase * 1.2);
        }
    };
}
