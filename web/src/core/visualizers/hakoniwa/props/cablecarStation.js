/* 雪山缆车站 · 上站钟楼和山脚候车台。两座站台直接读取索道的停靠标高。
 * 站牌由内存画布绘制，只在曲名/艺人变化时更新一张贴图。 */
import { THREE } from '../threeRef.js';
import { DaylightCraft } from './daylightCraft.js';
import { cableTerminal } from './cablecarRopeway.js';
import { snowLevel } from './cablecarSnowfield.js';

const wood = 0x82472f, bark = 0x542f26, amber = 0xc9814f, pale = 0xedbd83;
const iron = 0x263d49, cap = 0x49677a, slate = 0x3e636c, zinc = 0xc2cfd2;
const cream = 0xffeed1, orange = 0xe75c2c, ochre = 0xffbb47, snow = 0xf4fafc;
const TAU = Math.PI * 2;

// 只用显示的两个字段做缓存键。禁用场景联动时，上一首的标题立即被站名替换。
function departureBoard(root, x, y, z, isPreview) {
    if (typeof document === 'undefined') return () => {};
    const canvas = document.createElement('canvas');
    const w = isPreview ? 384 : 768, h = w / 4;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return () => {};
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.30, 0.575),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.44 }));
    board.name = 'cablecar_departures';
    board.position.set(x, y, z);
    root.add(board);
    let lastTitle, lastArtist;
    function repaint(meta) {
        const title = meta?.diegeticEnabled && meta.title ? String(meta.title) : 'ALPEN  07';
        const artist = meta?.diegeticEnabled && meta.artist ? String(meta.artist) : 'SUMMIT   /   2640 m';
        if (title === lastTitle && artist === lastArtist) return;
        lastTitle = title;
        lastArtist = artist;
        ctx.setTransform(w / 768, 0, 0, w / 768, 0, 0);
        ctx.fillStyle = '#102936';
        ctx.fillRect(0, 0, 768, 192);
        ctx.fillStyle = '#e35522';
        ctx.fillRect(8, 8, 148, 176);
        ctx.fillStyle = '#fff1d3';
        ctx.textAlign = 'center';
        ctx.font = 'bold 56px Arial, sans-serif';
        ctx.fillText('07', 82, 159);
        ctx.beginPath();
        ctx.moveTo(22, 89);
        ctx.lineTo(71, 25);
        ctx.lineTo(96, 61);
        ctx.lineTo(114, 48);
        ctx.lineTo(145, 89);
        ctx.fill();
        ctx.fillStyle = '#466675';
        ctx.fillRect(180, 116, 555, 3);
        ctx.textAlign = 'left';
        const print = (text, size, py, ink) => {
            ctx.font = 'bold ' + size + 'px "Segoe UI", "Microsoft YaHei", sans-serif';
            const words = [...text.slice(0, 160)];
            let label = words.join('');
            while (words.length && ctx.measureText(label).width > 570) {
                words.pop();
                label = words.join('') + '…';
            }
            ctx.fillStyle = ink;
            ctx.fillText(label, 182, py);
        };
        print(title, 79, 91, '#ffdf96');
        print(artist, 47, 172, '#ecf9fb');
        tex.needsUpdate = true;
    }
    repaint();
    return repaint;
}

// 站台挑空，下层设排架、拉条、混凝土墩。上站采用深色层砌挡墙。
function platform(b, side, ultra) {
    const { deck: y, dockX } = cableTerminal(side);
    const left = side > 0 ? 2.014 : -6.325, right = side > 0 ? 6.408 : -2.884;
    const front = 1.098, rear = side > 0 ? -3.47 : -1.343;
    const w = right - left, d = front - rear;
    const x = (left + right) / 2, z = (front + rear) / 2;
    b.box(bark, x, y - 0.16, z, w, 0.20, d);
    for (const tx of [left + 0.22, x, right - 0.22]) {
        b.box(iron, tx, y - 0.284, z, 0.136, 0.16, d - 0.06);
        for (const tz of [rear + 0.18, front - 0.257]) {
            const low = snowLevel(tx, tz) - 0.12;
            b.box(0x99a7aa, tx, low + 0.171, tz, 0.401, 0.342, 0.401);
            b.box(cap, tx, low + 0.358, tz, 0.344, 0.033, 0.344);
            b.box(wood, tx, (y + low) / 2, tz, 0.205, y - low - 0.60, 0.205);
            for (const dir of [-1, 1]) {
                if (tx + dir * 0.57 <= left || tx + dir * 0.57 >= right) continue;
                b.rod(iron, [tx, y - 0.64, tz], [tx + dir * 0.57, y - 0.215, tz], 0.053, 5, true);
            }
        }
    }
    if (side > 0) {
        const tones = [0x6e7c82, 0x869296, 0x77939d, 0x7b8987, 0x96a2a2];
        b.box(0x41596a, x, (y - 0.3) / 2, z - 0.176, w - 0.42, y - 0.3, d - 1.22);
        for (let j = 0; j < 8; j++) for (let i = 0; i < 7; i++) {
            const cx = left + 0.48 + i * 0.549 + 0.13 * (j % 2);
            const cy = y - 0.434 - j * 0.24;
            if (cy < snowLevel(cx, 0.37) - 0.1) continue;
            b.box(tones[(i * 4 + 3 * j) % 5], cx, cy, 0.33, 0.533, 0.226, 0.119);
        }
    }
    const boards = Math.round(w / 0.182);
    for (let i = 0; i < boards; i++) {
        const px = left + w * (i + 0.5) / boards;
        b.box([amber, 0xbb7241, 0xb26a41][i % 3], px, y - 0.031, z, w / boards - 0.009, 0.062, d);
        if (ultra) {
            b.rod(iron, [px, y - 0.021, front - 0.158], [px, y + 0.005, front - 0.158], 0.011);
        }
    }
    b.box(iron, x, y - 0.156, front + 0.013, w, 0.176, 0.046);
    b.box(ochre, dockX, y + 0.007, front - 0.046, 1.31, 0.018, 0.098);
    for (let i = -4; i <= 4; i++) {
        b.box(i % 2 === 0 ? ochre : iron, dockX + 0.136 * i, y - 0.157, front + 0.04, 0.133, 0.113, 0.015);
    }
    // 两道横杆与安全桩只设在上客口两侧。
    const gate = (a, c) => {
        for (const px of [a, c]) {
            b.box(iron, px, y + 0.369, front - 0.158, 0.051, 0.738, 0.066);
            b.box(ochre, px, y + 0.754, front - 0.158, 0.065, 0.044, 0.08);
        }
        for (const h of [0.376, 0.691]) b.rod(zinc, [a, y + h, front - 0.158], [c, y + h, front - 0.158], 0.022);
    };
    if (side > 0) gate(left + 0.087, dockX - 0.785);
    else gate(dockX + 0.775, right - 0.069);
    for (const px of [left + 0.052, right - 0.052]) {
        for (const tz of [rear + 0.068, front - 0.51]) {
            b.box(wood, px, y + 0.399, tz, 0.117, 0.798, 0.117);
            b.box(snow, px, y + 0.817, tz, 0.13, 0.044, 0.13);
        }
        for (const h of [0.363, 0.719]) b.box(wood, px, y + h, z - 0.216, 0.081, 0.093, d - 0.526);
    }
}

function clock(b) {
    b.rod(iron, [0, 2.46, 0.064], [0, 2.46, 0.161], 0.314, 32);
    b.rod(ochre, [0, 2.46, 0.159], [0, 2.46, 0.183], 0.283, 32);
    b.rod(cream, [0, 2.46, 0.182], [0, 2.46, 0.194], 0.258, 32);
    for (let i = 0; i < 12; i++) {
        b.local([0, 2.46, 0.20], [0, 0, TAU * i / 12], () => {
            b.box(iron, 0, 0.212, 0, i % 3 ? 0.015 : 0.025, i % 3 ? 0.036 : 0.057, 0.015);
        });
    }
    b.rod(iron, [0, 2.46, 0.215], [-0.105, 2.528, 0.215], 0.018);
    b.rod(iron, [0, 2.46, 0.215], [0.154, 2.549, 0.215], 0.013);
    b.rod(orange, [0, 2.46, 0.222], [0, 2.46, 0.241], 0.029, 10);
}

// 门窗和分段百叶都是实几何。前后山墙、两侧廊窗分开做，背视不留空面。
function windows(b, lit, x, y, z, w, h, ultra) {
    b.box(bark, x, y, z, w, h, 0.056);
    for (const s of [-1, 1]) {
        lit.on({ matrixWorld: b.frame }, () => {
            lit.box(0xeeb56c, x + s * 0.234 * w, y, z + 0.036, 0.43 * w, h - 0.089, 0.018);
        });
        b.box(wood, x + s * (w / 2 - 0.026), y, z + 0.055, 0.048, h, 0.058);
        b.box(pale, x, y + s * (h / 2 - 0.018), z + 0.054, w + 0.079, 0.058, 0.081);
        if (ultra) {
            for (let j = 0; j < 5; j++) {
                b.box(0xc1804a, x + s * 0.236 * w, y + (0.391 - j * 0.056) * h, z + 0.047, 0.424 * w, 0.018, 0.012);
            }
        }
    }
    b.box(wood, x, y, z + 0.064, 0.029, h - 0.039, 0.041);
    b.box(wood, x, y + 0.039, z + 0.068, w - 0.032, 0.039, 0.047);
    b.box(snow, x, y - h / 2 + 0.064, z + 0.119, w + 0.066, 0.037, 0.084);
}

function chalet(b, lit, ultra) {
    b.box(wood, 0, 1.02, -1.37, 3.402, 2.04, 2.74);
    for (const d of [-1, 1]) {
        // 三角山墙用不等长的宽竖板拼接，屋脊方向为 Z。
        b.local([0, 0, d > 0 ? 0 : -2.74], [0, d > 0 ? 0 : Math.PI, 0], () => {
            for (let i = -11; i <= 11; i++) {
                const h = 3.018 - Math.abs(i) * 0.086;
                b.box([wood, 0x975338, 0x8f4b31][(i + 12) % 3], i * 0.148, h / 2, 0.002, 0.145, h, 0.065);
            }
            for (const dy of [0.18, 1.19, 2.053]) b.box(bark, 0, dy, 0.055, 3.517, 0.084, 0.082);
            for (const u of [-1, 1]) {
                b.box(bark, 1.656 * u, 1.017, 0.061, 0.128, 2.034, 0.112);
                b.rod(bark, [0, 3.012, 0.064], [u * 1.714, 2.011, 0.064], 0.068, 5);
                b.rod(bark, [0.849 * u, 2.051, 0.067], [0.371 * u, 2.768, 0.067], 0.041, 5);
                windows(b, lit, u * 1.044, 0.693, 0.059, 0.913, 0.819, ultra);
            }
            b.box(iron, 0, 0.586, 0.083, 0.868, 1.172, 0.097);
            b.box(slate, 0, 0.554, 0.14, 0.733, 1.108, 0.035);
            windows(b, lit, 0, 0.762, 0.164, 0.606, 0.547, ultra);
            b.rod(ochre, [0.284, 0.469, 0.154], [0.284, 0.469, 0.234], 0.029);
            b.box(wood, 0, 1.586, 0.074, 2.529, 0.728, 0.11);
            b.box(iron, 0, 1.586, 0.135, 2.409, 0.651, 0.053);
            if (d > 0) clock(b);
            else {
                b.box(cream, 0, 1.61, 0.178, 2.256, 0.491, 0.04);
                for (const u of [-1, 0, 1]) {
                    b.rod(orange, [0.46 * u - 0.274, 1.436, 0.216], [0.46 * u, 1.771, 0.216], 0.039);
                    b.rod(orange, [0.46 * u + 0.274, 1.436, 0.216], [0.46 * u, 1.771, 0.216], 0.039);
                }
            }
        });
        b.local([d * 1.703, 0, -1.37], [0, d * Math.PI / 2, 0], () => {
            for (let j = 0; j < 16; j++) {
                b.box([wood, 0x955835, 0xa35e3e][j % 3], 0, 0.065 + 0.128 * j, 0, 2.72, 0.123, 0.046);
            }
            for (const dx of [-1.29, 0, 1.29]) b.box(bark, dx, 0.994, 0.037, 0.097, 1.988, 0.108);
            for (const dx of [-0.644, 0.644]) windows(b, lit, dx, 0.94, 0.045, 1.05, 1.01, ultra);
        });
        // 双层木檐、可见的檩条端木、站立锁边金属屋面和翻卷雪檐。
        b.local([0, 3.068, -1.37], [0, 0, -d * Math.atan(0.573)], () => {
            b.box(bark, d * 1.159, -0.042, 0, 2.346, 0.115, 3.471);
            b.box(slate, d * 1.168, 0.046, 0, 2.367, 0.086, 3.552);
            b.box(snow, d * 1.142, 0.161, 0, 2.303, 0.148, 3.46);
            for (let j = -6; j <= 6; j++) {
                const depth = j * 0.269;
                b.box(iron, d * 2.216, 0.087, depth, 0.263, 0.047, 0.026);
                b.oval(j % 3 ? snow : 0xe3f2f6, d * 2.212, 0.156, depth, 0.149, 0.101, 0.191, ultra);
                if (j % 2 === 0) b.box(wood, d * 2.025, -0.139, depth, 0.48, 0.097, 0.114);
            }
            for (const end of [-1, 1]) {
                b.box(amber, d * 1.149, -0.035, 1.744 * end, 2.312, 0.113, 0.045);
                b.box(slate, d * 1.177, 0.055, 1.789 * end, 2.35, 0.087, 0.049);
                for (let j = 0; j < 7; j++) {
                    b.box(wood, d * (0.134 + j * 0.337), -0.147, 1.538 * end, 0.115, 0.119, 0.414);
                }
                if (ultra) {
                    for (let j = 0; j < 10; j++) {
                        b.oval(snow, d * (0.136 + 0.22 * j), 0.159, 1.715 * end, 0.144, 0.072, 0.112, true);
                    }
                }
            }
        });
    }
    b.rod(snow, [0, 3.264, -3.096], [0, 3.264, 0.356], 0.108, 12);
    // 片石烟道、锌皮泛水和排气帽。
    b.box(slate, 0.83, 2.846, -2.12, 0.51, 0.26, 0.52);
    for (let j = 0; j < 7; j++) b.box(j % 2 ? wood : amber, 0.83, 2.782 + 0.115 * j, -2.12, 0.366, 0.109, 0.367);
    b.box(iron, 0.83, 3.545, -2.12, 0.425, 0.062, 0.425);
    b.rod(zinc, [0.83, 3.54, -2.12], [0.83, 3.808, -2.12], 0.123, 12);
    b.rod(iron, [0.83, 3.782, -2.12], [0.83, 3.84, -2.12], 0.197, 12);
    b.oval(snow, 0.83, 3.84, -2.12, 0.223, 0.073, 0.223, true);
}

function valleyStop(b, lit, ultra) {
    // 风挡背板、三块接合候车凳、雪板架与带弧度的板头。
    for (const x of [-5.921, -4.615, -3.306]) {
        b.box(wood, x, 0.854, -1.095, 0.121, 1.708, 0.113);
        b.box(iron, x, 0.116, -1.095, 0.142, 0.232, 0.146);
        if (x !== -4.615) b.rod(wood, [x, 1.246, -1.102], [x, 1.729, -0.477], 0.058, 5);
    }
    for (let i = 0; i < 11; i++) {
        b.box([wood, amber, 0xa86a43][i % 3], -4.61, 0.163 + i * 0.129, -1.158, 2.808, 0.121, 0.063);
    }
    b.local([-4.61, 1.694, -0.824], [-0.173, 0, 0], () => {
        b.box(iron, 0, 0, 0, 3.131, 0.102, 1.204);
        b.box(snow, 0, 0.106, 0, 3.122, 0.112, 1.177);
        b.box(orange, 0, 0.018, 0.605, 3.14, 0.079, 0.037);
        lit.on({ matrixWorld: b.frame }, () => lit.box(cream, 0, -0.064, 0.374, 1.992, 0.043, 0.091));
    });
    for (const x of [-5.472, -4.067]) {
        b.box(iron, x, 0.166, -0.744, 0.095, 0.332, 0.353);
        b.rod(iron, [x, 0.254, -0.866], [x, 0.791, -0.932], 0.038);
    }
    for (let i = 0; i < 3; i++) {
        b.box(amber, -4.775, 0.354, -0.883 + 0.141 * i, 1.859, 0.066, 0.132);
        b.box(amber, -4.775, 0.493 + 0.138 * i, -0.854, 1.859, 0.124, 0.052);
    }
    // 下站导览图：两站并非同一标高，斜线和点位与实际索道方向一致。
    b.local([-4.936, 1.166, -1.075], [0, 0, 0], () => {
        b.box(iron, 0, 0, 0, 1.49, 0.56, 0.093);
        b.box(cream, 0, 0, 0.046, 1.442, 0.514, 0.034);
        b.box(orange, -0.437, 0.168, 0.066, 0.447, 0.069, 0.012);
        b.box(cap, 0.432, -0.17, 0.066, 0.457, 0.026, 0.012);
        const route = [[-0.56, -0.117], [-0.339, -0.117], [0.33, 0.125], [0.557, 0.125]];
        for (let i = 1; i < route.length; i++) {
            b.rod(iron, [...route[i - 1], 0.068], [...route[i], 0.068], 0.023);
        }
        for (const [x, y] of [route[0], route[3]]) {
            b.rod(orange, [x, y, 0.063], [x, y, 0.093], 0.074, 12);
            b.rod(cream, [x, y, 0.093], [x, y, 0.098], 0.031, 10);
        }
    });
    b.box(iron, -3.434, 0.834, -0.358, 0.404, 0.049, 0.147);
    b.box(iron, -3.563, 0.415, -0.358, 0.051, 0.83, 0.114);
    for (const d of [-1, 1]) {
        const x = -3.403 + 0.073 * d;
        b.local([x, 0, -0.264], [-0.047, 0, 0.085], () => {
            b.box(orange, 0, 0.666, 0, 0.119, 1.332, 0.041);
            b.pipe(orange, 0.051, [[0, 1.306, 0], [0, 1.399, 0.037], [0, 1.44, 0.108]], 8);
            b.box(cream, 0, 1.165, 0.023, 0.048, 0.31, 0.009);
            b.box(iron, 0, 0.535, 0.047, 0.11, 0.144, 0.062);
            if (ultra) b.box(ochre, 0, 0.603, 0.088, 0.109, 0.042, 0.027);
        });
    }
}

export function buildAlpineStation(root, ultra, isPreview) {
    const b = new DaylightCraft(), lit = new DaylightCraft();
    platform(b, -1, ultra);
    platform(b, 1, ultra);
    const x = 4.144, y = cableTerminal(1).deck, z = -0.374;
    b.local([x, y, z], [0, 0, 0], () => chalet(b, lit, ultra));
    const low = [0, cableTerminal(-1).deck, 0];
    b.local(low, [0, 0, 0], () => valleyStop(b, lit, ultra));
    b.finish(root, 'cablecar_station', { roughness: 0.75 });
    lit.finish(root, 'cablecar_windows', { roughness: 0.34, emissive: 0xf69a32, emissiveIntensity: 0.69 });
    return departureBoard(root, x, y + 1.586, z + 0.166, isPreview);
}
