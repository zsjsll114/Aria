/* 行道树与花箱。每片叶簇共用同一批顶点色，树冠沿分枝生长，避开店招。 */
import {THREE} from '../threeRef.js';
import {seededMart} from '../assets/nightmartMasonry.js';

import {makeSurface} from '../assets/nightmartPrint.js';
const {sin, cos} = Math;
const leafTones = [0x185155, 0x307061, 0x497d60, 0x6c9658, 0x437651];

export function planter({wood, enamel}, x, y, z, width, ultra) {
    const random = seededMart(149 + Math.round(20 * width));
    wood.box(0xb46542, x, y + 0.093, z, width, 0.186, 0.228);
    enamel.box(0xe29c66, x, y + 0.17, z, width + 0.037, 0.05, 0.259);
    wood.box(0x422e26, x, y + 0.199, z, width - 0.028, 0.009, 0.205);
    const count = Math.ceil(width * (ultra ? 18 : 12));
    for (let i = 0; i < count; i++) {
        const a = i * 2.4,
            h = 0.17 + random() * 0.36;
        const start = x + (random() - 0.5) * (width - 0.07),
            end = z + 0.09 * (random() - 0.5);
        const tint = leafTones[i % 5],
            reach = 0.14 + random() * 0.15;
        const v = (t, lift, side) =>
            wood.vertex(
                {
                    x: start + reach * t * cos(a) - side * sin(a),
                    y: y + 0.195 + lift * h,
                    z: end + reach * t * sin(a) + side * cos(a),
                },
                tint,
                0.48 + lift * 0.84
            );
        // 正背面分开建点，避免计算顶点法线时互相抵消。
        for (const d of [-1, 1]) {
            const base = v(0, 0, 0),
                left = v(0.46, 0.62, 0.063 * d),
                right = v(0.46, 0.62, -0.063 * d);
            const tip = v(1, i % 3 ? 0.99 : 0.21, 0);
            wood.indices.push(base, left, tip, base, tip, right);
        }
    }
}

// 同一株树的主干、根颈和二级枝条都由逐渐收细的截面连成，粗枝从主干中心发出。
function branch(batch, path, sides) {
    const ring = [];
    const dir = new THREE.Vector3(),
        across = dir.clone(),
        up = dir.clone(),
        p = dir.clone();
    for (let j = 0; j < path.length; j++) {
        const [x, y, z, r] = path[j];
        dir.fromArray(path[Math.min(j + 1, path.length - 1)])
            .sub(p.fromArray(path[Math.max(0, j - 1)]))
            .normalize();
        if (j === 0) up.set(0, 0, 1);
        across.crossVectors(dir, up).normalize();
        up.crossVectors(across, dir).normalize();
        const row = [];
        for (let i = 0; i < sides; i++) {
            const t = (2 * Math.PI * i) / sides;
            p.set(x, y, z)
                .addScaledVector(across, sin(t) * r)
                .addScaledVector(up, cos(t) * r);
            row.push(batch.vertex(p, 0x77503a, i % 3 === 0 ? 0.64 : 1));
        }
        if (j)
            for (let i = 0; i < sides; i++) {
                const k = (i + 1) % sides;
                batch.quad(ring[i], ring[k], row[k], row[i]);
            }
        ring.splice(0, sides, ...row);
    }
}

// 两种叶序、两种叶色。细枝和叶脉一次画入色版，整树共用一个材质。
function sprigAtlas(c, w, h) {
    const rng = seededMart(816);
    c.scale(w / 512, h / 512);
    for (let tile = 0; tile < 4; tile++) {
        c.save();
        c.translate((tile % 2) * 256, Math.floor(tile / 2) * 256);
        c.beginPath();
        c.rect(3, 3, 250, 250);
        c.clip();
        const stem = (x, y, endX, endY, size) => {
            c.beginPath();
            c.moveTo(x, y);
            c.lineTo(endX, endY);
            c.strokeStyle = '#645739';
            c.lineWidth = size;
            c.stroke();
        };
        const leaf = (x, y, t, len) => {
            c.save();
            c.translate(x, y);
            c.rotate(t);
            const l = len * (0.75 + rng() * 0.5);
            c.beginPath();
            c.moveTo(0, 0);
            c.quadraticCurveTo(-0.55 * l, -0.49 * l, 0, -l);
            c.quadraticCurveTo(0.51 * l, -0.36 * l, 0, 0);
            c.fillStyle = (
                tile < 2
                    ? ['#609667', '#3b815c', '#77aa6c', '#306e51']
                    : ['#84af6a', '#acd075', '#618c42', '#558860']
            )[Math.floor(rng() * 4)];
            c.fill();
            c.beginPath();
            c.moveTo(0, 0);
            c.lineTo(0, -l * 0.73);
            c.strokeStyle = '#dce69c88';
            c.lineWidth = 1.2;
            c.stroke();
            c.restore();
        };
        const lean = tile % 2 ? 27 : -14;
        stem(128, 254, 128 + lean, 41, 5);
        for (let i = 0; i < 13; i++) {
            const d = i % 2 ? 1 : -1,
                t = i / 14;
            const sx = 128 + lean * t,
                sy = 254 - 213 * t;
            const dx = d * (73 + rng() * 19) * (1 - t * 0.65),
                dy = -48 - rng() * 26;
            stem(sx, sy, sx + dx, sy + dy, 2.6);
            for (let j = 1; j <= 6; j++) {
                leaf(
                    sx + (dx * j) / 6,
                    sy + (dy * j) / 6,
                    d * (j % 2 ? 1.41 : 0.21) + rng() * 0.43,
                    28 + rng() * 16
                );
            }
        }
        c.restore();
    }
}

export function roadsideTree(root, b, ultra) {
    const {wood, shell} = b;
    const x = -6.29,
        z = -0.91,
        rng = seededMart(927);
    // 树池有外框、内侧土面和对缝压顶。
    shell.box(0x525e60, x, 0.09, z, 1.244, 0.188, 2.16);
    wood.box(0x342b25, x, 0.19, z, 1.142, 0.019, 2.046);
    for (const d of [-1, 1]) {
        shell.box(0x929994, x + d * 0.582, 0.203, z, 0.113, 0.064, 2.19);
        shell.box(0x93978d, x, 0.203, z + d * 1.043, 1.054, 0.064, 0.104);
    }
    const verts = [],
        uv = [],
        colors = [],
        index = [];
    function sprig(origin, a, tilt, len, lit) {
        const id = verts.length / 3;
        const tile = Math.floor(rng() * 2) + (lit ? 2 : 0);
        const roll = (rng() - 0.5) * 2.54;
        const axis = new THREE.Vector3(cos(a) * cos(tilt), sin(tilt), sin(a) * cos(tilt));
        const span = new THREE.Vector3(-sin(a), 0, cos(a)).applyAxisAngle(axis, roll);
        const p = new THREE.Vector3();
        for (const [v, bend, light] of [
            [0, 0, 0.38],
            [0.51, 0.071, 0.87],
            [1, -0.042, 1.2],
        ]) {
            for (const d of [-1, 1]) {
                p.fromArray(origin)
                    .addScaledVector(axis, v * len)
                    .addScaledVector(span, d * len * 0.49);
                verts.push(p.x, p.y + bend * len, p.z);
                uv.push(((tile % 2) + (d + 1) / 2) / 2, 1 - (Math.floor(tile / 2) + 1 - v) / 2);
                colors.push(light * 0.85, light, light * 0.94);
            }
        }
        for (let j = id; j < id + 4; j += 2) index.push(j, j + 1, j + 2, j + 2, j + 1, j + 3);
    }
    const trunk = [
        [x, 0.187, z, 0.248],
        [x + 0.067, 0.49, z, 0.16],
        [x + 0.137, 1.56, z + 0.067, 0.128],
        [x + 0.06, 2.28, z + 0.035, 0.111],
        [x - 0.11, 3.06, z, 0.086],
        [x + 0.075, 4.03, z + 0.1, 0.066],
        [x - 0.12, 4.82, z - 0.16, 0.038],
        [x, 5.37, z, 0.017],
    ];
    branch(wood, trunk, 10);
    for (let i = 0; i < 14; i++) {
        const a = i * 2.4,
            r = i < 8 ? 1.02 : 0.83;
        const stem = trunk[2 + Math.floor(i / 3)];
        const end = [x + r * 0.76 * cos(a), 2.93 + i * 0.168, z + r * 1.25 * sin(a), 0.019];
        const fork = [
            (stem[0] + end[0]) * 0.5 + 0.08 * sin(a),
            end[1] - 0.6,
            (stem[2] + end[2]) * 0.5,
            0.038,
        ];
        branch(wood, [stem.slice(0, 3).concat(0.056), fork, end], 6);
        for (let j = 0; j < 4; j++) {
            const t = a + j * 1.64;
            const tip = [end[0] + 0.41 * cos(t), end[1] + 0.19 + j * 0.119, end[2] + 0.52 * sin(t), 0.008];
            branch(wood, [j === 0 ? fork : end, tip], 4);
            for (let k = 0; k < (ultra ? 7 : 4); k++) {
                sprig(tip, t + 2.4 * k, -0.76 + 1.98 * rng(), 0.56 + 0.436 * rng(), rng() < 0.36);
            }
        }
    }
    for (let j = 0; j < 88; j++) {
        const dx = (rng() - 0.5) * 0.89,
            dz = (rng() - 0.5) * 1.79;
        sprig([x + dx, 0.198, z + dz], j * 2.4, 0.45 + rng(), 0.22 + 0.276 * rng(), j % 3);
    }
    // 同批种植阳台的垂枝与低屋面灌木。
    for (const [cx, cy, cz, w] of [
        [-2.532, 4.704, 1.672, 1.143],
        [0.009, 4.704, 1.672, 0.48],
        [4.897, 5.724, 0.837, 1.768],
    ]) {
        for (let i = 0; i < w * 39; i++) {
            sprig(
                [cx + (rng() - 0.5) * w, cy, cz],
                rng() * Math.PI,
                0.33 + rng(),
                0.23 + rng() * 0.43,
                i % 3 === 0
            );
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(index);
    geo.computeVertexNormals();
    const size = ultra ? 512 : 256;
    const foliage = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({
            map: makeSurface(size, size, sprigAtlas),
            alphaTest: 0.39,
            vertexColors: true,
            side: THREE.DoubleSide,
            roughness: 0.88,
            emissive: 0x051611,
        })
    );
    foliage.name = 'nightmart_foliage';
    foliage.castShadow = ultra;
    foliage.receiveShadow = true;
    foliage.userData.noMerge = foliage.userData.noOutline = true;
    root.add(foliage);
}
