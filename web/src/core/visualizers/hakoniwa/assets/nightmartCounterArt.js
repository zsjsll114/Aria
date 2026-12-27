/* 夜泊便利 · 当夜现煮。用一张建场时生成的色图承载汤面的油花、切面、
 * 烤痕与本单的小票。UV 的计量单位是图集像素，材质照明仍来自店内灯。 */
import { THREE } from '../threeRef.js';
import { makeSurface } from './nightmartPrint.js';

const tau = 2 * Math.PI;
export const swatch = {
    broth: [0, 0, 768, 272], ash: [0, 280, 768, 120], receipt: [776, 0, 244, 384],
    grilled: [0, 410, 232, 144], meatball: [240, 410, 192, 144], egg: [440, 410, 192, 144],
    tofu: [640, 410, 168, 144], roll: [816, 410, 200, 144],
    radish: [0, 564, 172, 172], swirl: [180, 564, 172, 172], half: [360, 564, 172, 172],
    ticket: [540, 564, 480, 172], keys: [0, 744, 300, 240],
    display: [308, 744, 504, 244], tags: [820, 744, 200, 240],
};

function paint(ctx, size) {
    ctx.scale(size / 1024, size / 1024);
    let state = 523843;
    const next = () => (state = state * 16807 % 2147483647) / 2147483647;
    const fill = (color, x, y, w, h) => {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, w, h);
    };
    function stroke(color, width, x, y, r, a = 0, b = tau) {
        ctx.beginPath();
        ctx.arc(x, y, r, a, b);
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        ctx.stroke();
    }
    function oval(color, x, y, rx, ry = rx, rotation = 0) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, rotation, 0, tau);
        ctx.fill();
    }
    function type(text, x, y, size, color, max, align = 'center') {
        ctx.textAlign = align;
        ctx.textBaseline = 'middle';
        ctx.font = 'bold ' + size + 'px "Consolas", "Microsoft YaHei", sans-serif';
        ctx.fillStyle = color;
        ctx.fillText(text, x, y, max);
    }
    function tile(key, color, draw) {
        const [x, y, w, h] = swatch[key];
        ctx.save();
        ctx.translate(x, y);
        fill(color, -2, -2, w + 4, h + 4);
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.clip();
        draw(w, h);
        ctx.restore();
    }
    function pores(w, h, n, radius, palette) {
        for (let i = 0; i < n; i++) {
            const r = (0.12 + next()) * radius;
            oval(palette[i % palette.length], next() * w, next() * h, r, r * (0.36 + next()), next() * tau);
        }
    }

    // 每格沿壁色沉，油珠有细暗边及半边高光。两排烤物各压出不同的接触阴影。
    tile('broth', '#4c2512', (width, height) => {
        ctx.scale(width / 768, height / 400);
        for (let n = 0; n < 6; n++) {
            ctx.save();
            ctx.translate(n % 3 * 256, n > 2 ? 200 : 0);
            const amber = ctx.createRadialGradient(108, 82, 8, 128, 100, 144);
            amber.addColorStop(0, '#995422');
            amber.addColorStop(0.64, '#713211');
            amber.addColorStop(1, '#442010');
            fill(amber, 0, 0, 256, 200);
            const rings = n === 1 ? [[71, 65], [184, 65], [123, 148]] :
                n === 2 || n === 4 ? [[73, 55], [184, 55], [73, 144], [184, 144]] :
                    [[57, 100], [128, 100], [199, 100]];
            for (const [x, y] of rings) {
                const tall = n === 3 || n === 5;
                const rx = tall ? 36 : 43, ry = tall ? 76 : 42;
                oval('#32190bb8', x, y, rx + 3, ry + 4);
                ctx.save();
                ctx.translate(x, y);
                ctx.scale(1, ry / rx);
                stroke('#e7a34f9b', 1.8, 0, 0, rx + 4, 0.7, 3);
                stroke('#fed57a91', 1.4, 0, 0, rx + 7, 4.1, 5.9);
                ctx.restore();
            }
            for (let i = 0; i < 100; i++) {
                const x = 8 + next() * 239, y = 8 + next() * 183, r = 1.2 + 5 * next() ** 4;
                oval('#e290384c', x, y, r);
                stroke('#50201482', 1.1, x, y, r);
                stroke('#ffda85ae', 1.5, x, y, r, 3.3, 5.7);
            }
            for (let i = 0; i < 42; i++) {
                const x = 8 + next() * 237, y = 10 + next() * 180;
                if (i % 4 === 0) stroke('#86a64d', 3.1, x, y, next() * 3 + 4, 0, 5.88);
                else oval(i % 2 ? '#ecac65' : '#8da34b', x, y, 4.2, 1.2, next() * tau);
            }
            ctx.restore();
        }
    });
    // 微缩复合木台面，烘入设备在暖灯下的窄接触影。
    tile('ash', '#c4a379', (w, h) => {
        for (let i = 0; i < 136; i++) {
            const y = i * 0.9, shift = next() * 5;
            ctx.beginPath();
            for (let j = 0; j < 40; j++) {
                const x = j * 20;
                ctx.lineTo(x, y + shift + Math.sin(x * 0.039 + y * 0.13) * (1.2 + next()));
            }
            ctx.lineWidth = 0.3 + next();
            ctx.strokeStyle = i % 2 ? '#704b302c' : '#fff1c62f';
            ctx.stroke();
        }
        for (const [x, z, a, b] of [[1.028, -0.11, 0.672, 0.454], [1.548, -0.095, 0.253, 0.332],
            [1.768, 0.015, 0.139, 0.397], [2.479, -0.156, 1.21, 0.706], [3.21, -0.16, 0.182, 0.542]]) {
            for (let j = 1; j <= 12; j++) {
                const u = j * 0.004;
                fill('#33201429', w * (0.5 + (x - a / 2 - u - 1.967) / 2.79),
                    h * (0.5 + (z - b / 2 - u + 0.155) / 0.841), (a + 2 * u) * w / 2.79, (b + 2 * u) * h / 0.841);
            }
        }
    });
    tile('grilled', '#e2b774', (w, h) => {
        for (let j = 0; j < 4; j++) {
            const v = j * 30 + 24;
            for (let i = 0; i < 65; i++) {
                const x = next() * w;
                oval(i % 3 ? '#9944176b' : '#75351099', x, v + 5 * Math.sin(0.18 * x + j) + next() * 9,
                    3 + next() * 13, 3 + next() * 8, next() - 0.5);
            }
        }
        pores(w, h, 380, 2.8, ['#53240f88', '#fff0af5e', '#79350872']);
        for (const v of [0, h - 10]) fill('#fae9bacc', 0, v, w, 10);
    });
    tile('meatball', '#c37b46', (w, h) => {
        pores(w, h, 520, 5.5, ['#7a321782', '#ffdab955', '#7330175b', '#faae7255']);
        pores(w, h, 190, 2.6, ['#4b260fd9', '#fff0acbd', '#522612aa']);
        for (let i = 0; i < 34; i++) oval(i % 3 ? '#f9ce86' : '#718140', next() * w, next() * h, 4, 1.6, next() * tau);
    });
    tile('egg', '#b98050', (w, h) => {
        for (let j = 0; j < 32; j++) {
            const x = next() * w, y = next() * h;
            ctx.beginPath();
            ctx.moveTo(x, y);
            for (let k = 0; k < 6; k++) ctx.lineTo(x + next() * 11 - 5 + k * 6, y + next() * 7 + 9 * Math.sin(k + j));
            ctx.lineWidth = j % 2 ? 1.4 : 2.9;
            ctx.strokeStyle = j % 3 ? '#632c1988' : '#eac58687';
            ctx.stroke();
        }
        pores(w, h, 300, 1.9, ['#632c1944', '#eac58677']);
    });
    tile('tofu', '#cb8731', (w, h) => {
        pores(w, h, 540, 5.6, ['#77401a7c', '#ffe09985', '#e3982874']);
        pores(w, h, 690, 2.3, ['#75391982', '#ffde99a5']);
    });
    tile('roll', '#e2c592', (w, h) => {
        const dip = ctx.createLinearGradient(0, 0, 0, h);
        dip.addColorStop(0, '#faf2d9');
        dip.addColorStop(0.56, '#edcf98');
        dip.addColorStop(1, '#99623a');
        fill(dip, 0, 0, w, h);
        for (let i = 0; i < 47; i++) fill(i % 2 ? '#7b431421' : '#faf3ce42', next() * w, 0, 1, h);
        pores(w, h, 530, 2.1, ['#86411666', '#fffbd744']);
    });
    tile('radish', '#deca8a', () => {
        stroke('#dbb166', 5, 86, 86, 79);
        stroke('#c197526b', 3, 86, 86, 63);
        for (let i = 0; i < 42; i++) {
            const a = i / 42 * tau;
            oval('#faf3c466', 86 + Math.sin(a) * 54, 86 + Math.cos(a) * 54, 17 + next() * 9, 1.4, Math.PI / 2 - a);
        }
        ctx.translate(86, 86);
        ctx.rotate(0.41);
        for (let i = 0; i < 2; i++) {
            oval('#986030dd', 0, 0, 58, 3);
            oval('#fff6cabb', 0, 3, 59, 1.6);
            ctx.rotate(Math.PI / 2);
        }
    });
    tile('swirl', '#f3ddb1', () => {
        ctx.beginPath();
        for (let i = 0; i < 130; i++) {
            const a = i * 0.102;
            ctx.lineTo(86 + (4 + 4.9 * a) * Math.cos(a), 86 + (4 + 4.9 * a) * Math.sin(a));
        }
        ctx.strokeStyle = '#c84453';
        ctx.lineWidth = 13;
        ctx.lineCap = 'round';
        ctx.stroke();
        pores(172, 172, 320, 2, ['#ba786c44', '#fffeee60']);
    });
    tile('half', '#ecd5ab', () => {
        oval('#a9672b', 84, 88, 47, 54);
        oval('#c16d1f', 84, 86, 45, 51);
        oval('#ed9625', 85, 86, 38, 44);
        pores(172, 172, 270, 2.6, ['#7a4a2066', '#fffcae77']);
    });
    // 显示屏、热敏纸与格牌为同一笔交易。色块与条纹都是本地绘制的道具。
    const total = [['竹轮串', '4.00'], ['热汤福袋', '5.00'], ['茶叶蛋', '3.50']];
    tile('receipt', '#efebd7', (w) => {
        const k = '#303633';
        type('夜 泊 便 利', 122, 28, 26, k, 214);
        type('桂叶路 17 号     03:17', 122, 56, 15, k, 208);
        fill(k, 13, 76, 216, 3);
        total.forEach(([name, price], i) => {
            type(name, 18, 98 + i * 26, 17, k, 122, 'left');
            type(price, w - 17, 98 + i * 26, 19, k, 81, 'right');
        });
        fill(k, 13, 172, 216, 2);
        type('合计    ¥ 12.50', 122, 204, 26, k, 216);
        for (let i = 0; i < 51; i++) fill(k, 20 + i * 4, 235, 1 + Math.floor(next() * 3), 37);
        type('NIGHT  /  017', 122, 289, 18, k, 200);
        type('谢谢惠顾', 122, 327, 22, k, 204);
    });
    tile('ticket', '#bda171', (w) => {
        fill('#a8371e', 4, 4, w - 8, 164);
        fill('#dfc39c', 8, 8, w - 16, 156);
        type('关东煮', 136, 71, 73, '#761d12', 215);
        type('O D E N', 355, 64, 33, '#4a241c', 190);
        type('慢炖鲜汤', 355, 110, 23, '#a7402b', 183);
        type('夜 泊  ·  桂 叶 路 店', 137, 132, 16, '#654232', 219);
        fill('#b3603c', 253, 34, 2, 104);
    });
    tile('keys', '#1c2829', (w) => {
        fill('#296957', 7, 7, w - 14, 47);
        type('¥ 12.50', 145, 32, 42, '#f0e9b6', 218);
        const keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3', 'C', '0', '✓'];
        for (let i = 0; i < 12; i++) {
            const x = 9 + (i % 3) * 96, y = 62 + Math.floor(i / 3) * 45;
            fill(i === 9 ? '#b34429' : i === 11 ? '#478966' : '#cad4c8', x, y, 88, 39);
            type(keys[i], x + 44, y + 19, 36, i === 9 || i === 11 ? '#fff6c1' : '#142224', 60);
        }
    });
    tile('display', '#112a30', (w, h) => {
        fill('#265651', 0, 0, w, 48);
        type('夜泊便利   /   17', 22, 24, 27, '#e4efd8', 262, 'left');
        type('03:17', w - 22, 24, 27, '#ffdd8c', 117, 'right');
        type('关东煮     × 3', 21, 89, 32, '#bcdbcd', 264, 'left');
        type('12.50', w - 22, 89, 32, '#c6e0d3', 140, 'right');
        fill('#60948d', 22, 121, w - 44, 2);
        type('合计', 22, 182, 37, '#c7e9cf', 126, 'left');
        type('¥ 12.50', w - 17, 181, 76, '#ecf9a4', 310, 'right');
        for (let i = 0; i < h; i += 5) fill('#10212e1f', 0, i, w, 1);
    });
    tile('tags', '#efe4c7', (_w) => {
        const tags = [['竹轮串', '4.0'], ['白萝卜', '2.5'], ['福袋', '5.0']];
        tags.forEach(([name, price], i) => {
            const y = i * 80;
            fill('#942b1c', 0, y + 4, 13, 72);
            type(name, 24, y + 40, 29, '#452d24', 99, 'left');
            type(price, 190, y + 40, 40, '#9d2618', 69, 'right');
        });
    });
}

// 单批材质，几何各用自己的 UV；无 DOM 的测试环境保留真实几何、退回顶点颜色。
export class CounterInlay {
    positions = [];
    colors = [];
    indices = [];
    uv = [];
    point = new THREE.Color();

    vertex([x, y, z], area, u, v, tint = 0xffffff, value = 1) {
        const [a, b, w, h] = area;
        this.uv.push((a + 2 + (w - 4) * u) / 1024, 1 - (b + 2 + (h - 4) * v) / 1024);
        this.point.set(tint).multiplyScalar(value);
        this.colors.push(this.point.r, this.point.g, this.point.b);
        return this.positions.push(x, y, z) / 3 - 1;
    }

    band(a, b) {
        for (let i = 1; i < a.length; i++) this.indices.push(a[i - 1], a[i], b[i - 1], b[i - 1], a[i], b[i]);
    }

    face(area, x, y, z, width, height, tilt = 0, value = 1) {
        const edge = t => [-1, 1].map(side => this.vertex(
            [x + side * width / 2, y + t * height / 2 * Math.cos(tilt), z - t * height / 2 * Math.sin(tilt)],
            area, (side + 1) / 2, (1 - t) / 2, 0xffffff, value));
        this.band(edge(-1), edge(1));
    }

    mount(root, ultra) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
        geometry.setIndex(this.indices);
        geometry.computeVertexNormals();
        const size = ultra ? 1024 : 512;
        const map = makeSurface(size, size, paint);
        const panel = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
            map, vertexColors: true, roughness: 0.36, metalness: 0, side: THREE.DoubleSide,
        }));
        panel.name = 'nightmart_oden_inlay';
        panel.userData.noMerge = panel.userData.noOutline = true;
        panel.receiveShadow = panel.castShadow = true;
        root.add(panel);
    }
}
