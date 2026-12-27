/* 原创街区表面。老城区是哑光小面砖、预制混凝土、碎石沥青和覆着潮气的金属；
 * 纹理均在本地一次合成，不加载第三方图像。 */
import { THREE } from '../threeRef.js';
import { makeSurface } from './nightmartPrint.js';

export function seededMart(seed) {
    return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}

function bricks(ctx, w, h) {
    ctx.scale(w / 1024, h / 768);
    const random = seededMart(92076);
    const shades = ['#655d55', '#745e50', '#756655', '#77675c', '#7c6f61', '#796357', '#6e5b52', '#806a5e'];
    ctx.fillStyle = '#464c4b';
    ctx.fillRect(0, 0, 1024, 768);
    for (let row = 0; row < 22; row++) {
        for (let col = -1; col < 12; col++) {
            const y = row * 35;
            const x = col * 90 + (row % 2) * 45;
            const g = ctx.createLinearGradient(x, y, x, y + 34);
            g.addColorStop(0, '#8a796a');
            g.addColorStop(0.16, shades[Math.floor(random() * shades.length)]);
            g.addColorStop(0.86, shades[Math.floor(random() * shades.length)]);
            g.addColorStop(1, '#4e4340');
            ctx.fillStyle = g;
            ctx.fillRect(x + 1.4, y + 1.7, 86.8, 31.5);
        }
    }
    for (let i = 0; i < 2580; i++) {
        ctx.fillStyle = i % 2 ? 'rgba(200,187,157,.086)' : 'rgba(39,36,31,.103)';
        ctx.fillRect(random() * 1024, random() * 768, 0.6 + 6 * random() ** 2, 0.38 + random() ** 4 * 2);
    }
    for (let i = 0; i < 31; i++) {
        const x = random() * 1024, drift = 4 + random() * 19;
        const g = ctx.createLinearGradient(x, 0, x + drift, 0);
        g.addColorStop(0, '#303b3e00');
        g.addColorStop(0.51, '#303b3e3d');
        g.addColorStop(1, '#303b3e00');
        ctx.fillStyle = g;
        ctx.fillRect(x, random() * 183, drift, random() * h * 0.8 + 46);
    }
}

function asphalt(ctx, w, h) {
    const random = seededMart(953137);
    ctx.scale(w / 1024, h / 768);
    ctx.fillStyle = '#2a383e';
    ctx.fillRect(0, 0, 1024, 768);
    for (let i = 0; i < 1852; i++) {
        const x = random() * 1024, y = random() * 768;
        ctx.fillStyle = i % 3 ? '#6268692e' : '#0e202b58';
        ctx.fillRect(x, y, 0.5 + 5.8 * random() ** 2, 0.6 + 2.6 * random() ** 2);
    }
    for (const [x, y, rx, ry] of [[140, 180, 110, 74], [342, 400, 120, 129], [917, 239, 135, 94],
        [694, 593, 176, 103], [237, 571, 145, 78], [841, 27, 192, 136]]) {
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(rx, ry);
        const g = ctx.createRadialGradient(0, 0, 0.2, 0, 0, 1);
        g.addColorStop(0, '#0b2531ae');
        g.addColorStop(0.73, '#20323c36');
        g.addColorStop(1, '#20323c00');
        ctx.fillStyle = g;
        ctx.fillRect(-1, -1, 2, 2);
        ctx.restore();
    }
}

function sidewalks(ctx, w, h) {
    const random = seededMart(97011);
    const colors = ['#79776b', '#726f61', '#686963', '#777773', '#696b64', '#7d786c'];
    ctx.scale(w / 1024, h / 768);
    ctx.fillStyle = '#53595a';
    ctx.fillRect(0, 0, 1024, 768);
    for (let j = 0; j < 12; j++) {
        for (let i = -1; i <= 11; i++) {
            ctx.fillStyle = colors[Math.floor(random() * colors.length)];
            ctx.fillRect(i * 98 + (j % 2) * 49 + 1.1, j * 64 + 1.5, 96.3, 61.2);
        }
    }
    for (let i = 0; i < 984; i++) {
        ctx.fillStyle = i % 2 ? '#28363c24' : '#9e9b7e47';
        ctx.fillRect(random() * 1024, random() * 768, 0.4 + 7 * random() ** 2, 1.4);
    }
}

class Surfaces {
    constructor() {
        this.positions = []; this.uv = []; this.indices = [];
    }

    plate(x, y, z, w, h, turn = 0, flat = false, repeatX = 1, repeatY = 1) {
        const k = this.positions.length / 3, c = Math.cos(turn), s = Math.sin(turn);
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            this.positions.push(x + a * w * 0.5 * c + (flat ? b * h * 0.5 * s : 0),
                y + (flat ? 0 : b * h * 0.5), z - a * w * 0.5 * s - (flat ? b * h * 0.5 * c : 0));
            this.uv.push((a + 1) / 2 * repeatX, (b + 1) / 2 * repeatY);
        }
        this.indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }

    attach(root, name, painter, size, color, roughness) {
        if (!this.indices.length) return;
        const map = makeSurface(size, Math.round(size * 0.75), painter);
        if (map) {
            map.wrapS = map.wrapT = THREE.RepeatWrapping;
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
        geometry.setIndex(this.indices);
        geometry.computeVertexNormals();
        const material = new THREE.MeshStandardMaterial({ map, color: map ? 0xffffff : color, roughness });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = 'nightmart_' + name;
        mesh.userData.noMerge = mesh.userData.noOutline = true;
        mesh.receiveShadow = true;
        root.add(mesh);
    }
}

export function martSurfaces(root, ultra) {
    const masonry = new Surfaces(), curb = new Surfaces(), street = new Surfaces();
    return {
        masonry, curb, street,
        finish() {
            masonry.attach(root, 'glazed_bricks', bricks, ultra ? 1024 : 512, 0x786555, 0.66);
            curb.attach(root, 'paving_slabs', sidewalks, ultra ? 768 : 384, 0x777367, 0.73);
            street.attach(root, 'wet_asphalt', asphalt, ultra ? 768 : 384, 0x263945, 0.52);
        },
    };
}
