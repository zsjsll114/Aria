/* 自绘的「夜泊」店招、餐牌、饮品与包装纸，集中为一张图集。不请求字体或网络图片。 */
import { THREE } from '../threeRef.js';

const PAPER = '#fff4d9', TEAL = '#0c534e', CITRUS = '#ff9949', RED = '#d94631';
const flavours = [
    ['橙', 'ORANGE', '#e77e2a', '#ffdc62'], ['茶', 'GREEN TEA', '#218978', '#b5d25d'],
    ['桃', 'PEACH', '#db665d', '#ffa782'], ['雾', 'WATER', '#247699', '#84d7de'],
    ['乳', 'DAIRY', '#6364a4', '#ffdb83'], ['焙', 'COFFEE', '#763d36', '#c18851'],
    ['盐', 'SEA SALT', '#396181', '#8ccccb'], ['栗', 'CHESTNUT', '#ab5535', '#f2ba4a'],
];
export const wrapper = i => Number.parseInt(flavours[i % flavours.length][2].slice(1), 16);

export function makeSurface(w, h, paint) {
    if (!globalThis.document?.createElement) return null;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    paint(ctx, w, h);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
}

function type(ctx, text, x, y, size, color, limit, weight = 700) {
    ctx.font = weight + ' ' + size + 'px "Segoe UI", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text, x, y, limit);
}

function disc(ctx, x, y, r, color) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
}

function moon(ctx, x, y, size, ground = TEAL) {
    disc(ctx, x, y, size, PAPER);
    disc(ctx, x + size * 0.28, y - size * 0.31, size * 0.84, ground);
    disc(ctx, x + size * 0.4, y - size * 0.19, size * 0.36, CITRUS);
}

function signage(ctx) {
    const block = (x, y, w, h, col) => {
        ctx.fillStyle = col;
        ctx.fillRect(x, y, w, h);
    };
    // 旧街面灯箱：丝印暖白底、深绿字、橙色店角条。
    block(0, 0, 1024, 1024, TEAL);
    block(0, 0, 640, 128, '#f2dcab');
    block(16, 16, 104, 96, '#194e45');
    moon(ctx, 62, 62, 32, '#194e45');
    type(ctx, '夜泊便利', 287, 57, 70, '#173f3b', 290, 900);
    block(439, 21, 3, 86, '#bb8b62');
    type(ctx, '24', 526, 52, 75, '#ab462c', 95, 900);
    type(ctx, 'HOURS', 530, 98, 22, '#184640', 92);
    type(ctx, 'N I G H T   M A R T', 286, 106, 21, '#174340', 239);
    for (let i = 0; i < 34; i++) {
        block(10 + i * 18.3, 2, 5, 4 + i % 4, i % 3 ? '#d7bf91' : '#a99c76');
    }
    block(640, 0, 384, 128, '#ebe5d1');
    type(ctx, 'C O L D', 756, 64, 43, TEAL, 190);
    type(ctx, '02°C', 940, 64, 43, '#337c89', 132);
    for (let k = 0; k < 8; k++) {
        const [name, en, color, fruit] = flavours[k];
        const x = k * 128;
        block(x, 128, 128, 192, color);
        block(x + 6, 139, 116, 3, fruit);
        disc(ctx, x + 61, 239, 49, fruit);
        disc(ctx, x + 69, 233, 45, PAPER);
        type(ctx, name, x + 68, 230, 60, color, 82, 900);
        type(ctx, en, x + 64, 163, 18, PAPER, 115);
        type(ctx, 'M A R T    /    ' + (k + 1), x + 64, 300, 13, PAPER, 106);
        block(x, 320, 128, 61, PAPER);
        block(x, 320, 9, 61, RED);
        type(ctx, '¥' + (3 + k) + '.50', x + 69, 350, 36, '#30282a', 105);
    }
    block(0, 384, 488, 192, '#283935');
    type(ctx, '今夜热食', 100, 416, 34, '#f8c485', 185);
    type(ctx, 'O D E N    /    H O T', 345, 416, 24, PAPER, 232);
    block(19, 442, 450, 2, '#91ab94');
    for (let i = 0; i < 3; i++) {
        type(ctx, ['白萝卜', '竹轮串', '茶叶蛋'][i], 94, 470 + i * 41, 24, PAPER, 148);
        type(ctx, ['DAIKON', 'CHIKUWA', 'EGG'][i], 273, 470 + i * 41, 20, '#d4c391', 162);
        type(ctx, ['2.5', '4.0', '3.5'][i], 427, 470 + i * 41, 26, PAPER, 67);
    }
    block(492, 384, 192, 192, '#f1d59d');
    block(503, 396, 169, 167, '#32574b');
    block(511, 403, 153, 151, '#efd59d');
    type(ctx, '24', 588, 449, 115, '#af4c31', 138, 900);
    type(ctx, '夜 泊', 588, 531, 36, '#32574b', 121);
    block(688, 384, 336, 192, '#112325');
    type(ctx, '03:17', 852, 465, 101, '#ffc067', 282, 600);
    type(ctx, 'N I G H T    S H I F T', 852, 538, 19, '#a8d6c1', 245);
    block(0, 580, 512, 151, PAPER);
    type(ctx, '热 汤', 117, 653, 82, RED, 195, 900);
    type(ctx, 'ODEN', 368, 640, 65, '#974327', 201, 900);
    type(ctx, '03 : 00    /    06 : 00', 365, 693, 23, '#a16a49', 216);
    block(516, 580, 508, 151, '#1e3539');
    type(ctx, 'TOTAL', 619, 649, 40, '#95ddc8', 155);
    type(ctx, '¥ 12.50', 852, 649, 65, '#b7ffbb', 275);
    block(0, 736, 512, 288, '#bb4635');
    type(ctx, '夜 食', 254, 842, 126, PAPER, 402, 900);
    type(ctx, 'N O O D L E S', 254, 966, 49, '#fed298', 406);
    block(516, 736, 508, 288, '#185b56');
    moon(ctx, 633, 875, 83, '#185b56');
    type(ctx, '24 H', 866, 846, 77, PAPER, 234, 900);
    type(ctx, 'OPEN', 866, 931, 48, '#ffb467', 209);
}

export const printArea = {
    sign: [0, 0, 640, 128], cold: [640, 0, 384, 128],
    menu: [0, 384, 488, 192], hours: [492, 384, 192, 192], clock: [688, 384, 336, 192],
    soup: [0, 580, 512, 151], total: [516, 580, 508, 151],
    cup: [0, 736, 512, 288], door: [516, 736, 508, 288],
};
export const label = i => [128 * (i % 8), 128, 128, 192];
export const price = i => [128 * (i % 8), 320, 128, 61];

export class PrintSheet {
    vertices = [];
    uv = [];
    indices = [];

    // 文字面默认朝向 +Z；圆柱包装可指定曲率半径和圆心，沿罐身展开。
    place(area, x, y, z, w, h, angle = 0, radius = 0) {
        const [u, v, width, height] = area;
        const segments = radius ? 6 : 1;
        for (let i = 0; i <= segments; i++) {
            const offset = (i / segments - 0.5) * w;
            const phi = radius ? angle + offset / radius : angle;
            const px = x + (radius ? Math.sin(phi) * radius : Math.cos(phi) * offset);
            const pz = z + (radius ? Math.cos(phi) * radius : -Math.sin(phi) * offset);
            const k = this.vertices.length / 3;
            this.vertices.push(px, y - h / 2, pz, px, y + h / 2, pz);
            const s = (u + 2 + (width - 4) * i / segments) / 1024;
            this.uv.push(s, 1 - (v + height - 2) / 1024, s, 1 - (v + 2) / 1024);
            if (i) this.indices.push(k - 2, k, k + 1, k - 2, k + 1, k - 1);
        }
    }

    finish(root, paint = signage, name = 'print') {
        const map = makeSurface(1024, 1024, paint);
        if (!map) return;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(this.vertices, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
        geo.setIndex(this.indices);
        const signs = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map, color: 0xf4e8d9 }));
        signs.name = 'nightmart_' + name;
        root.add(signs);
    }
}

// 柜台电台曲牌。只在内容真的发生变化时上传贴图；无曲名时保留夜班台识。
export function radioPlate(root, x, y, z) {
    let lastTitle, lastArtist;
    const map = makeSurface(768, 136, () => {});
    if (!map) return;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.68, 0.2975), new THREE.MeshBasicMaterial({ map }));
    sign.name = 'nightmart_radio';
    sign.position.set(x, y, z);
    root.add(sign);
    const ctx = map.image.getContext('2d');
    function update(meta) {
        const title = meta?.diegeticEnabled && meta.title ? meta.title : '夜 泊 电 台';
        const artist = meta?.diegeticEnabled && meta.artist ? meta.artist : 'NIGHT   RADIO   /   03 : 17';
        if (title === lastTitle && artist === lastArtist) return;
        lastTitle = title;
        lastArtist = artist;
        ctx.fillStyle = '#132d31';
        ctx.fillRect(0, 0, 768, 136);
        disc(ctx, 57, 66, 14, '#ffa05a');
        type(ctx, title, 394, 47, 59, '#fbe7c2', 593);
        type(ctx, artist, 394, 106, 29, '#88d3b8', 586);
        map.needsUpdate = true;
    }
    update();
    return update;
}
