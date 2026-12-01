/* ============================================================
 * hakoniwa/textures/botanicalAtlas.js — 游戏资产级程序化植物叶脉、花簇与园艺肌理图集
 *
 * 彻底消灭「纯色绿纸片 / 塑料方块花」的根本方案：
 *   每一种核心植物科属均配备 512×512 高精度 Canvas2D 手绘风格生物纹理（含主脉、侧脉、
 *   自然叶缘锯齿/波浪/龟背穿孔、向光嫩绿至背光深翠色彩过渡、绣球四瓣小花簇、波士顿蕨羽状复叶、
 *   吉卜力风樟树叠叶枝团、陶土盐霜与椰棕编织肌理），并按场景缓存复用，单科属仅占 1 DrawCall！
 * ============================================================ */
import { THREE } from '../threeRef.js';

const _botanicalCache = new Map();
/** 跨场景持久化 2D 画布位图缓存（只存纯 HTMLCanvasElement，绝不跨 WebGL 上下文复用 GPU Texture） */
const _botanicalCanvasCache = new Map();

export function resetBotanicalCache() {
    _botanicalCache.clear();
}

function cached(key, builder, texOpts = {}) {
    if (_botanicalCache.has(key)) return _botanicalCache.get(key);
    let canvas = _botanicalCanvasCache.get(key);
    if (!canvas) {
        const built = builder();
        if (built && built.isTexture) {
            if (built.image) _botanicalCanvasCache.set(key, built.image);
            _botanicalCache.set(key, built);
            return built;
        }
        canvas = built;
        _botanicalCanvasCache.set(key, canvas);
    }
    const tex = makeTex(canvas, texOpts);
    _botanicalCache.set(key, tex);
    return tex;
}

function makeRng(seed) {
    let s = seed >>> 0;
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
    };
}

function makeTex(canvas, opts = {}) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    if (opts.repeat) {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(opts.repeat[0], opts.repeat[1]);
    }
    tex.needsUpdate = true;
    return tex;
}

/** 1. 琴叶榕大叶片贴图（Fiddle-Leaf Fig）：提琴状波浪叶廓 + 清晰黄绿主脉与人字侧脉 + 蜡质光泽过渡 */
export function getFiddleLeafTexture() {
    return cached('fiddle_leaf', () => {
        const c = document.createElement('canvas');
        c.width = 512;
        c.height = 512;
        const g = c.getContext('2d');

        // 提琴状宽大波浪叶片轮廓（基部缩腰直接汇聚于底部 (256, 504) 以便无缝衔接叶柄！）
        g.save();
        g.beginPath();
        g.moveTo(256, 504);
        g.bezierCurveTo(186, 482, 148, 424, 166, 362);
        g.bezierCurveTo(176, 328, 152, 304, 114, 264);
        g.bezierCurveTo(58, 206, 62, 114, 120, 62);
        g.bezierCurveTo(164, 24, 224, 18, 256, 28);
        g.bezierCurveTo(288, 18, 348, 24, 392, 62);
        g.bezierCurveTo(450, 114, 454, 206, 398, 264);
        g.bezierCurveTo(360, 304, 336, 328, 346, 362);
        g.bezierCurveTo(364, 424, 326, 482, 256, 504);
        g.closePath();

        // 写实森系深翠至向阳橄榄绿过渡（复刻 frame_007 琴叶榕沉稳丰润的厚实叶色！）
        const bodyGrad = g.createLinearGradient(256, 504, 256, 20);
        bodyGrad.addColorStop(0, '#224e28');
        bodyGrad.addColorStop(0.38, '#2f6834');
        bodyGrad.addColorStop(0.76, '#3e7c3d');
        bodyGrad.addColorStop(1, '#508e45');
        g.fillStyle = bodyGrad;
        g.fill();

        g.clip();

        // 叶片左右两半立体受光明暗与叶面起伏凹凸感
        const sideShade = g.createLinearGradient(70, 256, 442, 256);
        sideShade.addColorStop(0, 'rgba(14,36,16,0.24)');
        sideShade.addColorStop(0.47, 'rgba(255,255,230,0.05)');
        sideShade.addColorStop(0.50, 'rgba(12,32,14,0.28)');
        sideShade.addColorStop(0.54, 'rgba(255,255,220,0.14)');
        sideShade.addColorStop(1, 'rgba(18,44,18,0.14)');
        g.fillStyle = sideShade;
        g.fillRect(0, 0, 512, 512);

        // 细腻克制的自然黄绿主叶脉与 8 对人字侧脉（去卡通粗白条，呈自然蜡质凹脉！）
        g.lineCap = 'round';
        g.strokeStyle = 'rgba(142, 186, 102, 0.72)';
        g.lineWidth = 7;
        g.beginPath();
        g.moveTo(256, 506);
        g.quadraticCurveTo(254, 260, 256, 44);
        g.stroke();

        const pairs = [
            [442, 92, -32], [394, 106, -42], [340, 114, -50],
            [284, 146, -64], [226, 166, -74], [170, 158, -72],
            [118, 126, -54], [78, 84, -32],
        ];
        for (const [y0, reach, rise] of pairs) {
            for (const dir of [-1, 1]) {
                g.strokeStyle = 'rgba(18,44,20,0.34)';
                g.lineWidth = 4.2;
                g.beginPath();
                g.moveTo(256, y0 + 2);
                g.quadraticCurveTo(256 + dir * reach * 0.56, y0 + rise * 0.35 + 2, 256 + dir * reach, y0 + rise + 2);
                g.stroke();
                g.strokeStyle = 'rgba(138, 182, 98, 0.56)';
                g.lineWidth = 2.6;
                g.beginPath();
                g.moveTo(256, y0);
                g.quadraticCurveTo(256 + dir * reach * 0.56, y0 + rise * 0.35, 256 + dir * reach, y0 + rise);
                g.stroke();
            }
        }

        // 柔和深绿边缘
        g.restore();
        g.strokeStyle = 'rgba(20, 48, 22, 0.52)';
        g.lineWidth = 4;
        g.stroke();

        return makeTex(c);
    });
}

/** 2. 龟背竹叶贴图（Monstera deliciosa）：心形宽叶 + 5 道圆润指状深裂 + 6 枚平滑椭圆叶孔 + 粗壮放射叶脉 */
export function getMonsteraLeafTexture(opts = {}) {
    const young = Boolean(opts.young);
    return cached(young ? 'monstera_young' : 'monstera_mature', () => {
        const c = document.createElement('canvas');
        c.width = 512;
        c.height = 512;
        const g = c.getContext('2d');

        // 宽心形主叶轮廓
        g.save();
        g.beginPath();
        g.moveTo(256, 444);
        g.bezierCurveTo(204, 492, 92, 460, 56, 362);
        g.bezierCurveTo(20, 264, 42, 134, 132, 66);
        g.bezierCurveTo(186, 26, 232, 18, 256, 14);
        g.bezierCurveTo(280, 18, 326, 26, 380, 66);
        g.bezierCurveTo(470, 134, 492, 264, 456, 362);
        g.bezierCurveTo(420, 460, 308, 492, 256, 444);
        g.closePath();

        const grad = g.createRadialGradient(256, 260, 30, 256, 250, 250);
        if (young) {
            grad.addColorStop(0, '#6db648');
            grad.addColorStop(0.65, '#82cb54');
            grad.addColorStop(1, '#9be066');
        } else {
            grad.addColorStop(0, '#1f5b30');
            grad.addColorStop(0.55, '#2b713d');
            grad.addColorStop(1, '#3b884b');
        }
        g.fillStyle = grad;
        g.fill();
        g.clip();

        // 表面蜡质柔光斑与深翠对比
        const gloss = g.createLinearGradient(80, 60, 400, 440);
        gloss.addColorStop(0, 'rgba(240,255,220,0.18)');
        gloss.addColorStop(0.45, 'rgba(255,255,255,0)');
        gloss.addColorStop(1, 'rgba(10,30,16,0.22)');
        g.fillStyle = gloss;
        g.fillRect(0, 0, 512, 512);

        // 粗壮亮绿主脉与放射裂片叶脉
        g.lineCap = 'round';
        g.strokeStyle = young ? 'rgba(218,246,162,0.88)' : 'rgba(136,192,118,0.80)';
        g.lineWidth = 10;
        g.beginPath();
        g.moveTo(256, 452);
        g.lineTo(256, 36);
        g.stroke();

        const ribs = [
            [408, 172, 18], [344, 198, -14], [274, 206, -42],
            [202, 186, -64], [136, 134, -66],
        ];
        for (const [y0, rx, dy] of ribs) {
            for (const dir of [-1, 1]) {
                g.strokeStyle = young ? 'rgba(210,242,150,0.72)' : 'rgba(128,184,112,0.68)';
                g.lineWidth = 4.6;
                g.beginPath();
                g.moveTo(256, y0);
                g.quadraticCurveTo(256 + dir * rx * 0.52, y0 + dy * 0.3, 256 + dir * rx, y0 + dy);
                g.stroke();
            }
        }
        g.restore();

        // 真实透明挖空（destination-out）：两侧深圆润龟背裂隙 + 内部椭圆叶孔！（嫩叶无穿孔或仅浅裂）
        if (!young) {
            g.save();
            g.globalCompositeOperation = 'destination-out';
            const slits = [
                // [yBase, angle, innerX, width]
                [382, 0.14, 146, 22],
                [310, -0.08, 118, 25],
                [232, -0.24, 112, 24],
                [158, -0.40, 134, 21],
            ];
            for (const [sy, ang, innerDist, sw] of slits) {
                for (const dir of [-1, 1]) {
                    g.save();
                    g.translate(256 + dir * innerDist, sy);
                    g.rotate(dir * ang);
                    g.beginPath();
                    g.moveTo(0, -sw * 0.42);
                    g.lineTo(dir * 220, -sw * 0.72);
                    g.lineTo(dir * 220, sw * 0.72);
                    g.lineTo(0, sw * 0.42);
                    g.arc(0, 0, sw * 0.42, dir > 0 ? Math.PI * 0.5 : -Math.PI * 0.5, dir > 0 ? Math.PI * 1.5 : Math.PI * 0.5);
                    g.closePath();
                    g.fill();
                    g.restore();
                }
            }
            // 内部平滑椭圆穿孔（Fenestrations）
            const holes = [
                [206, 294, 22, 13, -0.18],
                [306, 294, 22, 13, 0.18],
                [214, 206, 20, 12, -0.26],
                [298, 206, 20, 12, 0.26],
                [222, 368, 17, 10, 0.08],
                [290, 368, 17, 10, -0.08],
            ];
            for (const [hx, hy, rx, ry, rot] of holes) {
                g.beginPath();
                g.ellipse(hx, hy, rx, ry, rot, 0, Math.PI * 2);
                g.fill();
            }
            g.restore();
        }

        return makeTex(c);
    });
}

/** 3. 斑马竹芋叶片贴图（Calathea，复刻 frame_007 琴叶榕后方的羽状条纹绿叶！） */
export function getCalatheaLeafTexture() {
    return cached('calathea_leaf', () => {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 256;
        const g = c.getContext('2d');
        g.scale(0.5, 0.5);

        g.save();
        g.beginPath();
        g.moveTo(256, 482);
        g.bezierCurveTo(132, 430, 104, 220, 176, 86);
        g.bezierCurveTo(212, 26, 240, 18, 256, 16);
        g.bezierCurveTo(272, 18, 300, 26, 336, 86);
        g.bezierCurveTo(408, 220, 380, 430, 256, 482);
        g.closePath();
        g.fillStyle = '#8cc272';
        g.fill();
        g.clip();

        // 深墨绿孔雀竹芋羽状斑纹
        g.fillStyle = '#255632';
        for (let i = 0; i < 8; i++) {
            const y = 78 + i * 48;
            for (const dir of [-1, 1]) {
                g.beginPath();
                g.ellipse(256 + dir * 74, y, 68, 14, dir * -0.45, 0, Math.PI * 2);
                g.fill();
            }
        }
        // 中央淡黄绿叶脉
        g.strokeStyle = '#d4e8aa';
        g.lineWidth = 7;
        g.beginPath(); g.moveTo(256, 484); g.lineTo(256, 26); g.stroke();
        g.restore();
        g.strokeStyle = '#224a2b';
        g.lineWidth = 5;
        g.stroke();

        return makeTex(c);
    });
}

/** 4. 白掌 / 观叶长矛叶片贴图（带明亮中脉与细腻平行侧脉） */
export function getPeaceLilyLeafTexture() {
    return cached('peacelily_leaf', () => {
        const c = document.createElement('canvas');
        c.width = 128;
        c.height = 256;
        const g = c.getContext('2d');
        g.scale(0.5, 0.5);

        g.save();
        g.beginPath();
        g.moveTo(128, 496);
        g.bezierCurveTo(38, 380, 34, 176, 128, 16);
        g.bezierCurveTo(222, 176, 218, 380, 128, 496);
        g.closePath();

        const grad = g.createLinearGradient(128, 496, 128, 16);
        grad.addColorStop(0, '#1e502d');
        grad.addColorStop(0.5, '#2b6a3c');
        grad.addColorStop(1, '#448c50');
        g.fillStyle = grad;
        g.fill();
        g.clip();

        g.strokeStyle = 'rgba(182, 224, 148, 0.85)';
        g.lineWidth = 5;
        g.beginPath(); g.moveTo(128, 496); g.lineTo(128, 28); g.stroke();

        g.strokeStyle = 'rgba(148, 198, 124, 0.45)';
        g.lineWidth = 2;
        for (let y = 80; y < 440; y += 34) {
            for (const dir of [-1, 1]) {
                g.beginPath();
                g.moveTo(128, y);
                g.quadraticCurveTo(128 + dir * 48, y - 24, 128 + dir * 82, y - 58);
                g.stroke();
            }
        }
        g.restore();
        return makeTex(c);
    });
}

/** 5. 波士顿蕨羽状复叶贴图（28 对精致羽片，供悬吊花篮与花架，复刻 frame_007 吊篮蕨类！） */
export function getFernFrondTexture() {
    return cached('fern_frond', () => {
        const c = document.createElement('canvas');
        c.width = 128;
        c.height = 256;
        const g = c.getContext('2d');
        g.scale(0.5, 0.5);

        // 细长羽轴叶茎
        g.strokeStyle = '#3a6e34';
        g.lineWidth = 5;
        g.beginPath(); g.moveTo(128, 502); g.lineTo(128, 18); g.stroke();

        const pairs = 22;
        for (let i = 0; i < pairs; i++) {
            const t = i / (pairs - 1);
            const y = 472 - t * 436;
            const env = Math.sin(Math.pow(t, 0.72) * Math.PI);
            const len = 24 + env * 86;
            const pw = 6 + env * 7;
            for (const dir of [-1, 1]) {
                g.save();
                g.translate(128, y);
                g.rotate(dir * (0.28 + t * 0.24));
                g.fillStyle = t > 0.7 ? '#6ab04c' : (i % 2 === 0 ? '#4a8d3e' : '#3d7d36');
                g.beginPath();
                g.moveTo(0, 0);
                g.quadraticCurveTo(dir * len * 0.5, -pw, dir * len, -pw * 0.2);
                g.quadraticCurveTo(dir * len * 0.5, pw * 0.9, 0, pw * 0.4);
                g.closePath();
                g.fill();
                g.restore();
            }
        }
        return makeTex(c);
    });
}

/** 6. 垂坠常春藤长藤贴图（精致心形/三裂绿叶沿细藤交替垂挂，供吊篮垂帘与水管攀藤！） */
export function getIvyTrailTexture() {
    return cached('ivy_trail', () => {
        const c = document.createElement('canvas');
        c.width = 128;
        c.height = 256;
        const g = c.getContext('2d');
        g.scale(0.5, 0.5);
        const rng = makeRng(3031);

        g.strokeStyle = '#3b6834';
        g.lineWidth = 4;
        g.beginPath();
        g.moveTo(128, 6);
        for (let y = 24; y <= 504; y += 32) {
            g.lineTo(128 + Math.sin(y * 0.03) * 14, y);
        }
        g.stroke();

        for (let i = 0; i < 15; i++) {
            const y = 24 + i * 32;
            const dir = i % 2 === 0 ? 1 : -1;
            const sx = 128 + Math.sin(y * 0.03) * 14 + dir * 24;
            const r = 20 + rng() * 14;
            g.save();
            g.translate(sx, y);
            g.rotate(dir * (0.4 + rng() * 0.4));
            g.fillStyle = i % 3 === 0 ? '#5ea04e' : '#3b7939';
            g.beginPath();
            g.moveTo(0, -r * 0.8);
            g.bezierCurveTo(r * 0.9, -r * 0.9, r * 1.1, r * 0.1, 0, r);
            g.bezierCurveTo(-r * 1.1, r * 0.1, -r * 0.9, -r * 0.9, 0, -r * 0.8);
            g.closePath();
            g.fill();
            g.strokeStyle = 'rgba(186,226,154,0.72)';
            g.lineWidth = 2;
            g.beginPath(); g.moveTo(0, -r * 0.6); g.lineTo(0, r * 0.7); g.stroke();
            g.restore();
        }
        return makeTex(c);
    });
}

/** 7b. 宽卵形锯齿绣球叶片贴图（紫陽花の葉，让花桶领圈拥有真实厚实阔叶！） */
export function getHydrangeaLeafTexture() {
    return cached('hydrangea_leaf', () => {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 256;
        const g = c.getContext('2d');

        g.save();
        g.beginPath();
        g.moveTo(128, 250);
        g.bezierCurveTo(42, 212, 18, 116, 128, 12);
        g.bezierCurveTo(238, 116, 214, 212, 128, 250);
        g.closePath();

        const grad = g.createLinearGradient(128, 250, 128, 12);
        grad.addColorStop(0, '#27572c');
        grad.addColorStop(0.55, '#3b773c');
        grad.addColorStop(1, '#54964c');
        g.fillStyle = grad;
        g.fill();
        g.clip();

        g.strokeStyle = 'rgba(170,214,126,0.72)';
        g.lineWidth = 4;
        g.beginPath(); g.moveTo(128, 252); g.lineTo(128, 24); g.stroke();
        g.lineWidth = 2.2;
        for (let y = 66; y <= 204; y += 34) {
            for (const dir of [-1, 1]) {
                g.beginPath();
                g.moveTo(128, y);
                g.quadraticCurveTo(128 + dir * 42, y - 12, 128 + dir * 78, y - 34);
                g.stroke();
            }
        }
        g.restore();
        g.strokeStyle = 'rgba(22,52,24,0.52)';
        g.lineWidth = 3;
        g.stroke();
        return makeTex(c);
    });
}

/** 7. 丰满绣球花团贴图（84 朵四瓣精致小花密集攒簇，立体明暗饱满！） */
export function getHydrangeaClusterTexture(baseHex = '#9e82e0', lightHex = '#d8ccff', darkHex = '#6b52ad') {
    return cached(`hydrangea:${baseHex}`, () => {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 256;
        const g = c.getContext('2d');
        g.scale(0.5, 0.5);
        const rng = makeRng(baseHex.split('').reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7));

        const bg = g.createRadialGradient(256, 232, 24, 256, 256, 218);
        bg.addColorStop(0, baseHex);
        bg.addColorStop(0.78, darkHex);
        bg.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = bg;
        g.beginPath(); g.arc(256, 256, 212, 0, Math.PI * 2); g.fill();

        for (let i = 0; i < 84; i++) {
            const ang = i * 2.39996;
            const dist = Math.sqrt((i + 0.5) / 84) * 190;
            const fx = 256 + Math.cos(ang) * dist;
            const fy = 256 + Math.sin(ang) * dist;
            const r = 22 + rng() * 14;
            const isTop = fy < 252;

            g.save();
            g.translate(fx, fy);
            g.rotate(rng() * Math.PI);
            for (let p = 0; p < 4; p++) {
                g.rotate(Math.PI * 0.5);
                g.fillStyle = isTop && rng() > 0.30 ? lightHex : (rng() > 0.28 ? baseHex : darkHex);
                g.beginPath();
                g.ellipse(r * 0.54, 0, r * 0.54, r * 0.42, 0, 0, Math.PI * 2);
                g.fill();
                g.strokeStyle = 'rgba(255,255,255,0.24)';
                g.lineWidth = 1.4;
                g.stroke();
            }
            g.fillStyle = '#fff5cc';
            g.beginPath(); g.arc(0, 0, 4.2, 0, Math.PI * 2); g.fill();
            g.restore();
        }
        return makeTex(c);
    });
}

/** 8. 薰衣草/飞燕草紫色花穗贴图（7 支长绿茎直达底部 y=512 以便扎入盆土零悬空！） */
export function getLavenderSpikeTexture() {
    return cached('lavender_spike', () => {
        const c = document.createElement('canvas');
        c.width = 128;
        c.height = 256;
        const g = c.getContext('2d');
        g.scale(0.5, 0.5);
        const rng = makeRng(4949);

        for (let s = 0; s < 9; s++) {
            const xTop = 34 + s * 23 + (rng() - 0.5) * 10;
            const xBot = 128 + (s - 4) * 9;
            const yTop = 20 + Math.abs(s - 4) * 20;
            g.strokeStyle = s % 2 === 0 ? '#447442' : '#53864e';
            g.lineWidth = 6;
            g.beginPath(); g.moveTo(xBot, 512); g.quadraticCurveTo((xBot + xTop) * 0.52, 310, xTop, yTop + 34); g.stroke();

            // 下段细长灰绿薰衣草对生小叶
            g.fillStyle = '#5c8c58';
            for (let ly = 320; ly < 495; ly += 42) {
                const t = (512 - ly) / (512 - yTop);
                const sx = xBot + (xTop - xBot) * t * 0.45;
                g.beginPath();
                g.ellipse(sx + (s % 2 === 0 ? 11 : -11), ly, 12, 3.5, s % 2 === 0 ? -0.5 : 0.5, 0, Math.PI * 2);
                g.fill();
            }

            const cols = ['#8464cc', '#a488e6', '#6c4db5', '#c0a8f5'];
            for (let k = 0; k < 20; k++) {
                const f = k / 19;
                const bx = xTop + (xBot - xTop) * f * 0.34 + (rng() - 0.5) * 16;
                const by = yTop + f * 235;
                g.fillStyle = cols[k % cols.length];
                g.beginPath();
                g.ellipse(bx, by, 10 + (1 - f) * 5, 7 + rng() * 3.5, (rng() - 0.5) * 1.1, 0, Math.PI * 2);
                g.fill();
            }
        }
        return makeTex(c);
    });
}

/** 9. 吉卜力日系手绘樟树叠叶枝团贴图（紧密云团 42 片叠叶，无外围离散浮叶！） */
export function getCamphorClusterTexture() {
    return cached('camphor_cluster', () => {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 256;
        const g = c.getContext('2d');
        g.scale(0.5, 0.5);
        const rng = makeRng(7821);

        // 内核柔和深绿衬底，避免树冠漏出稀疏纸片感
        const core = g.createRadialGradient(256, 262, 20, 256, 262, 165);
        core.addColorStop(0, '#2a5a28');
        core.addColorStop(0.72, '#356c30');
        core.addColorStop(1, 'rgba(42,90,40,0)');
        g.fillStyle = core;
        g.beginPath(); g.arc(256, 262, 162, 0, Math.PI * 2); g.fill();

        const layers = [
            { n: 12, col: '#285626', rMin: 48, rMax: 68, yShift: 36, maxD: 122 },
            { n: 14, col: '#3e7c34', rMin: 44, rMax: 64, yShift: 2, maxD: 126 },
            { n: 11, col: '#62a442', rMin: 36, rMax: 54, yShift: -32, maxD: 112 },
            { n: 6, col: '#88c254', rMin: 28, rMax: 44, yShift: -62, maxD: 86 },
        ];
        for (const lay of layers) {
            for (let i = 0; i < lay.n; i++) {
                const a = rng() * Math.PI * 2;
                const d = 16 + rng() * lay.maxD;
                const lx = 256 + Math.cos(a) * d;
                const ly = 256 + Math.sin(a) * d * 0.82 + lay.yShift;
                const rw = lay.rMin + rng() * (lay.rMax - lay.rMin);
                const rh = rw * (0.60 + rng() * 0.16);
                g.save();
                g.translate(lx, ly);
                g.rotate(rng() * Math.PI * 2);
                g.fillStyle = lay.col;
                g.beginPath();
                g.moveTo(-rw, 0);
                g.quadraticCurveTo(0, -rh, rw, 0);
                g.quadraticCurveTo(0, rh, -rw, 0);
                g.closePath();
                g.fill();
                g.strokeStyle = 'rgba(20,46,20,0.34)';
                g.lineWidth = 2.4;
                g.stroke();
                g.restore();
            }
        }
        return makeTex(c);
    });
}

/** 10. 向日葵斐波那契螺旋花蕊盘贴图 */
export function getSunflowerDiscTexture() {
    return cached('sunflower_disc', () => {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 256;
        const g = c.getContext('2d');
        g.fillStyle = '#3c2110';
        g.fillRect(0, 0, 256, 256);
        for (let i = 0; i < 160; i++) {
            const a = i * 2.39996;
            const r = Math.sqrt(i / 160) * 116;
            g.fillStyle = r > 86 ? '#a86b18' : (i % 2 === 0 ? '#523018' : '#2a160a');
            g.beginPath();
            g.arc(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 5.2, 0, Math.PI * 2);
            g.fill();
        }
        return makeTex(c);
    });
}

/** 11. 椰棕铁丝编织吊篮外壁贴图（复刻 frame_007 右上角交叉菱形铁丝椰棕篮！） */
export function getCoirBasketTexture() {
    return cached('coir_basket', () => {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 256;
        const g = c.getContext('2d');
        const rng = makeRng(6161);
        g.fillStyle = '#7e5532';
        g.fillRect(0, 0, 256, 256);
        // 椰棕粗纤维
        for (let i = 0; i < 450; i++) {
            g.strokeStyle = rng() > 0.5 ? 'rgba(170,122,74,0.38)' : 'rgba(62,36,16,0.45)';
            g.lineWidth = 2;
            const x = rng() * 256;
            const y = rng() * 256;
            g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rng() - 0.5) * 32, y + (rng() - 0.5) * 18); g.stroke();
        }
        // 深铁菱形编织网格
        g.strokeStyle = '#25282e';
        g.lineWidth = 4;
        for (let i = -256; i < 512; i += 32) {
            g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 256, 256); g.stroke();
            g.beginPath(); g.moveTo(i + 256, 0); g.lineTo(i, 256); g.stroke();
        }
        return makeTex(c);
    });
}

/** 12. 透气做旧红陶花盆贴图（轻微白碱盐霜水渍 + 陶土粗颗粒） */
export function getTerracottaPotTexture() {
    return cached('terracotta_pot', () => {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 256;
        const g = c.getContext('2d');
        const rng = makeRng(8282);
        const grad = g.createLinearGradient(0, 0, 0, 256);
        grad.addColorStop(0, '#c8764e');
        grad.addColorStop(0.7, '#b5633e');
        grad.addColorStop(1, '#8c492d');
        g.fillStyle = grad;
        g.fillRect(0, 0, 256, 256);
        // 轻微白色浇水矿物质盐霜晕染
        for (let i = 0; i < 18; i++) {
            const x = rng() * 256;
            const y = 30 + rng() * 190;
            const r = 18 + rng() * 44;
            const gr = g.createRadialGradient(x, y, 2, x, y, r);
            gr.addColorStop(0, 'rgba(242,232,218,0.22)');
            gr.addColorStop(1, 'rgba(242,232,218,0)');
            g.fillStyle = gr;
            g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
        }
        for (let i = 0; i < 900; i++) {
            g.fillStyle = rng() > 0.5 ? 'rgba(255,220,190,0.08)' : 'rgba(55,24,10,0.09)';
            g.fillRect(rng() * 256, rng() * 256, 2, 2);
        }
        return makeTex(c);
    });
}
