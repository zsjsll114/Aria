/* 夜泊夜班的自制包装版：一张本地色版装下饮料、折盒、货签和窗边细节。
 * 曲面标签和折纸共用一个静态批次，切歌或移动相机不重新上传。 */
import { PrintSheet } from './nightmartPrint.js';

const PAPER = '#fff4d8';
const FOREST = '#1e4a41';
const drinks = [
    ['金 橙', 'CITRUS', '#e48326', '#ffe767', '#9c3820', '蜜橘汁'],
    ['青 茶', 'SENCHA', '#1a644f', '#9cae50', '#dfc884', '桂叶绿茶'],
    ['白 桃', 'PEACH', '#e7a39f', '#e66967', '#942e46', '桃子苏打'],
    ['山 泉', 'SPRING', '#297695', '#b5e0eb', '#225474', '天然泉水'],
    ['鲜 乳', 'MILK', '#395786', '#fdf4d6', '#69adbf', '全脂鲜乳'],
    ['夜 珈', 'DARK ROAST', '#4c3029', '#dcad74', '#9f5937', '黑咖啡'],
    ['潮 汐', 'SODA', '#21645e', '#e4f0ca', '#60bfc7', '青柠气泡'],
    ['栗 子', 'CHESTNUT', '#96472f', '#f3bd6a', '#6c3428', '板栗豆乳'],
];
export const drinkLabel = i => [(i % 4) * 256, Math.floor(i / 4) * 176, 256, 176];
export const shelfTag = i => [(i % 4) * 256, 352 + Math.floor(i / 4) * 68, 256, 68];
export const snackLabel = i => [128 * i, 488, 128, 164];
export const paperGoods = {
    cup: [0, 652, 416, 200], tissue: [416, 652, 304, 128], sleeve: [416, 780, 304, 72],
    receipt: [720, 652, 134, 372], chopsticks: [854, 652, 170, 200], sealed: [854, 852, 170, 172],
    mat: [0, 852, 720, 172],
};

function text(ctx, value, x, y, size, fill, width, weight = 700) {
    ctx.font = weight + ' ' + size + 'px "Microsoft YaHei", "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = fill;
    ctx.fillText(value, x, y, width);
}

function panel(ctx, [x, y, w, h], color, paint) {
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, w, h);
    paint(w, h);
    ctx.restore();
}

function ellipse(ctx, x, y, w, h, color, angle = 0) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, w, h, angle, 0, Math.PI * 2);
    ctx.fill();
}

function stripe(ctx, x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
}

function stockPrint(ctx, i) {
    const [name, en, base, accent, key, full] = drinks[i];
    const pale = i === 2 || i === 4 || i === 6;
    panel(ctx, drinkLabel(i), pale ? accent : base, (w, h) => {
        const ink = pale ? (i === 2 ? key : base) : PAPER;
        if (i === 2) stripe(ctx, 0, 0, w, h, '#ffdec4');
        stripe(ctx, 0, 7, w, 5, i === 4 ? base : key);
        stripe(ctx, 0, 164, w, 4, key);
        if (i === 0 || i === 2) {
            // 切开的柑橘、两瓣白桃，避开中央检索字。
            for (const x of [33, 218]) {
                if (i === 0) {
                    ellipse(ctx, x, 76, 36, 36, PAPER);
                    ellipse(ctx, x, 76, 30, 30, accent);
                    for (let j = 0; j < 8; j++) {
                        ctx.save();
                        ctx.translate(x, 76);
                        ctx.rotate(j * Math.PI / 4);
                        stripe(ctx, 0, -1, 32, 2, PAPER);
                        ctx.restore();
                    }
                } else {
                    ellipse(ctx, x - 10, 93, 25, 29, base, -0.43);
                    ellipse(ctx, x + 8, 91, 22, 28, accent, 0.38);
                    ellipse(ctx, x + 14, 57, 16, 7, FOREST, -0.65);
                }
            }
        } else if (i === 1 || i === 7) {
            for (const d of [-1, 1]) for (let j = 0; j < 4; j++) {
                const x = 128 + d * (82 + (j % 2) * 22);
                ellipse(ctx, x, 48 + j * 24, 23, 8, j % 2 ? accent : key, d * (j % 2 ? -0.8 : 0.7));
            }
            ellipse(ctx, 127, 23, 7, 7, key);
        } else if (i === 5) {
            for (const x of [37, 220]) {
                ellipse(ctx, x, 85, 26, 38, accent, -0.38);
                ellipse(ctx, x + 1, 84, 17, 27, key, -0.38);
                ellipse(ctx, x - 1, 84, 3, 24, base, -0.38);
            }
        } else if (i === 4) {
            stripe(ctx, 0, 133, w, 46, base);
            for (let j = 0; j < 8; j++) ellipse(ctx, 35 * j, 132 + 6 * Math.sin(j), 24, 9, base);
            for (const x of [28, 227]) ellipse(ctx, x, 68, 13, 19, key, 0.44);
        } else {
            for (let j = 0; j < 7; j++) {
                const tint = j % 2 ? key : accent;
                ellipse(ctx, 25 + 9 * (j % 3), 23 + j * 23, 7 + j, 7 + j, tint);
                ellipse(ctx, 223 - 7 * (j % 3), 40 + j * 18, 7 + j, 7 + j, tint);
            }
        }
        text(ctx, name, 128, 75, 48, ink, 118, 900);
        text(ctx, en, 128, 115, 18, ink, 125);
        text(ctx, '夜 泊  /  ' + (i + 1), 128, 148, 13, i === 4 ? PAPER : ink, 120);
        // 侧缝的冷光与背光，避免自发光式平贴标签。
        const curve = ctx.createLinearGradient(0, 0, w, 0);
        curve.addColorStop(0, '#08181996');
        curve.addColorStop(0.24, '#08181923');
        curve.addColorStop(0.48, '#fffcdb05');
        curve.addColorStop(0.68, '#fffcdb14');
        curve.addColorStop(0.8, '#fffcdb36');
        curve.addColorStop(1, '#131a1844');
        stripe(ctx, 0, 0, w, h, curve);
    });
    panel(ctx, shelfTag(i), PAPER, () => {
        stripe(ctx, 0, 0, 12, 68, '#c24929');
        text(ctx, full, 67, 25, 19, FOREST, 92);
        stripe(ctx, 24, 43, 88, 3, '#83684c');
        text(ctx, '¥' + (3 + i) + '.50', 180, 35, 40, '#332721', 125, 900);
    });
    panel(ctx, snackLabel(i), base, () => {
        stripe(ctx, 0, 8, 128, 5, accent);
        stripe(ctx, 0, 142, 128, 16, accent);
        const x = 64;
        ellipse(ctx, x - 11, 101, 33, 26, key, 0.7);
        ellipse(ctx, x + 16, 98, 24, 26, accent, 0.6);
        ellipse(ctx, x + 8, 93, 11, 4, PAPER, 0.9);
        text(ctx, ['香橙酥', '抹茶卷', '蜜桃糖', '苏打饼', '奶香派', '可可豆', '海苔脆', '栗子糕'][i],
            64, 44, 34, PAPER, 104, 900);
    });
}

function paintRetail(ctx) {
    for (let i = 0; i < 8; i++) stockPrint(ctx, i);
    panel(ctx, paperGoods.cup, '#a62f1c', (w, h) => {
        for (let i = 0; i < 13; i++) {
            for (const y of [26, 37, 48]) {
                ctx.strokeStyle = '#e57532';
                ctx.lineWidth = 3;
                ctx.beginPath();
                ctx.arc(i * 33, y, 18, Math.PI, Math.PI * 2);
                ctx.stroke();
            }
        }
        stripe(ctx, 0, 5, w, 7, '#e5ad56');
        stripe(ctx, 0, h - 23, w, 14, '#edb667');
        ellipse(ctx, 75, 100, 32, 45, '#e6ae63', 0.3);
        ellipse(ctx, 77, 99, 25, 36, '#84291f', 0.3);
        text(ctx, '夜 食', 207, 91, 74, PAPER, 177, 900);
        text(ctx, '鲜 汤 面', 208, 148, 24, '#ffdd89', 132);
        text(ctx, '03', 338, 87, 35, PAPER, 65);
        text(ctx, 'MIN', 338, 118, 17, '#ffce70', 55);
        for (const [x, dx] of [[0, 135], [w, -128]]) {
            const shade = ctx.createLinearGradient(x, 0, x + dx, 0);
            shade.addColorStop(0, '#401916ae');
            shade.addColorStop(1, '#40191600');
            stripe(ctx, x, 0, dx, h, shade);
        }
    });
    panel(ctx, paperGoods.tissue, '#204c47', () => {
        stripe(ctx, 7, 7, 290, 114, '#dcbf8c');
        stripe(ctx, 10, 10, 284, 108, '#204c47');
        ellipse(ctx, 64, 60, 31, 31, PAPER);
        ellipse(ctx, 74, 49, 25, 25, '#204c47');
        ellipse(ctx, 82, 51, 11, 11, '#f99b40');
        text(ctx, '夜 泊 便 利', 191, 51, 30, PAPER, 167);
        text(ctx, 'N I G H T    M A R T', 191, 85, 12, '#e7c09a', 155);
    });
    panel(ctx, paperGoods.chopsticks, '#215347', () => {
        stripe(ctx, 13, 9, 144, 178, '#dcbf8c');
        stripe(ctx, 16, 12, 138, 172, '#215347');
        text(ctx, '取', 85, 55, 54, PAPER, 101);
        text(ctx, '筷', 85, 133, 56, PAPER, 101);
    });
    panel(ctx, paperGoods.sleeve, PAPER, () => {
        stripe(ctx, 0, 0, 48, 72, '#9d321e');
        stripe(ctx, 56, 0, 7, 72, '#9d321e');
        text(ctx, '夜泊 · 竹箸', 178, 38, 34, '#9d321e', 191);
    });
    panel(ctx, paperGoods.mat, '#d6a879', (w, h) => {
        for (let i = 1; i <= 54; i++) {
            stripe(ctx, 0, i * 3 + Math.sin(i * 1.65), w, i % 2 ? 1 : 2,
                i % 4 ? '#9f70484f' : '#fff0c74a');
        }
        stripe(ctx, 0, 8, w, 3, '#795336');
        stripe(ctx, 0, h - 10, w, 3, '#795336');
        // 杯底接触影和弧形水印沿托盘的实际长宽比展开。
        for (let k = 1; k <= 12; k++) {
            ellipse(ctx, w / 2 + k, h / 2 - k, 126 + 4.8 * k, 41 + 1.5 * k, '#43170822');
        }
        ctx.beginPath();
        ctx.ellipse(w * 0.46, h * 0.47, 142, 48, 0, 1.15, 4.38);
        ctx.strokeStyle = '#93421b7a';
        ctx.lineWidth = 2;
        ctx.stroke();
    });
    panel(ctx, paperGoods.sealed, '#d0492c', () => {
        ellipse(ctx, 85, 84, 72, 72, '#edce8a');
        ellipse(ctx, 85, 84, 68, 68, '#b5301b');
        text(ctx, '夜 食', 85, 84, 43, PAPER, 119);
    });
    panel(ctx, paperGoods.receipt, '#fdf1df', (w, h) => {
        const color = '#483832';
        text(ctx, '夜 泊 便 利', 67, 28, 19, color, 119);
        text(ctx, '03:17   #017', 67, 52, 13, color, 115);
        for (let i = 0; i < 6; i++) {
            stripe(ctx, 11, 88 + i * 20, 34 + i % 3 * 9, 5, color);
            stripe(ctx, 84, 88 + i * 20, 38, 5, color);
        }
        stripe(ctx, 9, 213, 115, 3, color);
        text(ctx, 'TOTAL  ¥12.50', 67, 238, 14, color, 117);
        for (let k = 0; k < 26; k++) stripe(ctx, 13 + k * 4, 265, k % 3 ? 2 : 3, 55, color);
        text(ctx, '谢谢光临', w / 2, h - 27, 16, color, 100);
    });
}

export function makeRetailPrint() {
    const sheet = new PrintSheet();
    return { sheet, finish: root => {
        if (sheet.indices.length) sheet.finish(root, paintRetail, 'retail_print');
    } };
}

// 贴上既有物件表面：横向的上下边可以分别落在不同半径上，纸片也可折曲。
export function wrap(sheet, [u, v, w, h], cols, sample) {
    const start = sheet.vertices.length / 3;
    for (let j = 0; j <= cols; j++) {
        const f = j / cols, s = (u + 2 + (w - 4) * f) / 1024;
        const [foot, head] = sample(f);
        sheet.vertices.push(...foot, ...head);
        sheet.uv.push(s, 1 - (v + h - 2) / 1024, s, 1 - (v + 2) / 1024);
        if (j) {
            const k = start + j * 2;
            sheet.indices.push(k - 2, k, k + 1, k - 2, k + 1, k - 1);
        }
    }
}
