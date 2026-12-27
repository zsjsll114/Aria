/* 铺砖、窗台、砖墙上的遮蔽和灯晕烘在同一张局部图集上。
 * 只落在接光面上，玻璃和过路的雨丝不受染色。 */
import {THREE} from '../threeRef.js';
import {makeSurface} from './nightmartPrint.js';

export function eveningLight(root, ultra) {
    const pos = [],
        uv = [],
        indices = [];
    const size = ultra ? 1024 : 512;
    const map = makeSurface(size, size, (c, w, h) => {
        c.scale(w / 1024, h / 1024);
        function rect(x, y, a, b, color) {
            c.fillStyle = color;
            c.fillRect(x, y, a, b);
        }
        function pool(x, y, rx, ry, tint, strength) {
            c.save();
            c.translate(x, y);
            c.scale(rx, ry);
            const glow = c.createRadialGradient(0, 0, 0.06, 0, 0, 1);
            glow.addColorStop(0, tint);
            glow.addColorStop(0.48, tint + '77');
            glow.addColorStop(1, tint + '00');
            c.globalAlpha = strength;
            rect(-1, -1, 2, 2, glow);
            c.restore();
        }
        const shade = (x, z, a, b, s = 0.86) => pool(x, z, a, b, '#050f1b', s);
        function surface(tile, world, depth, vertical, draw, transpose = false) {
            const [left, top, width, height] = tile;
            const [x, y, dx, dy] = world;
            const base = pos.length / 3;
            for (const [u, v] of [
                [0, 0],
                [0, 1],
                [1, 1],
                [1, 0],
            ]) {
                const a = x + dx * u,
                    b = y + dy * v;
                if (vertical) pos.push(a, b, depth);
                else pos.push(a, depth, b);
                uv.push((left + (transpose ? v : u) * width) / 1024,
                    1 - (top + (transpose ? u : v) * height) / 1024);
            }
            indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
            c.save();
            c.translate(left, top);
            if (transpose) c.transform(0, height / dx, width / dy, 0, 0, 0);
            else c.scale(width / dx, height / dy);
            c.translate(-x, -y);
            c.beginPath();
            c.rect(x, y, dx, dy);
            c.clip();
            draw();
            c.restore();
        }
        surface([2, 2, 1020, 520], [-7.068, -3.397, 13.45, 7.21], 0.006, false, () => {
            rect(-7.068, -3.397, 13.45, 7.21, '#0e254c84');
            pool(-5.23, 2.08, 2.55, 2.08, '#ffbf72', 0.46);
            pool(-1.347, 2.53, 1.79, 1.94, '#ffcb75', 0.52);
            pool(0.84, 2.65, 2.45, 1.114, '#f6c782', 0.36);
            pool(5.69, 2.46, 1.18, 1.17, '#70d9ff', 0.63);
            for (const x of [-3.199, 3.206]) pool(x, 2.886, 0.931, 1.03, '#ffb948', 0.6);
            shade(-3.58, -0.061, 0.612, 4.65);
            shade(-4.239, -0.77, 0.429, 1.217);
            for (const z of [-1.356, -0.184]) shade(-4.24, z, 0.113, 0.386);
            shade(-6.29, -0.91, 1.157, 1.817);
            shade(-6.133, 2.13, 0.368, 0.294);
            for (const x of [-6.77, -4.142, 6.22]) shade(x, 3.08, 0.31, 0.26);
            shade(1.346, 2.46, 2.83, 0.42);
            shade(-2.795, 2.49, 0.972, 0.612);
            shade(-2.825, 2.822, 0.767, 0.343);
            shade(2.455, 2.965, 0.671, 0.438);
            shade(3.841, 2.862, 0.672, 0.502);
            shade(5.704, 2.105, 0.934, 0.747);
            shade(4.66, 2.103, 0.866, 0.281);
            c.clearRect(-3.58, -2.64, 7.16, 5.004);
            c.clearRect(3.58, -2.64, 2.83, 4.107);
            c.clearRect(6.194, -3.41, 0.23, 0.823);
        });
        surface([3, 530, 654, 197], [-3.538, 3.488, 7.076, 2.822], 1.268, true, () => {
            rect(-3.54, 3.488, 7.08, 2.83, '#0b21385e');
            pool(-0.402, 5.107, 1.593, 1.28, '#ff9140', 0.5);
            pool(0.03, 3.56, 3.68, 0.763, '#ffa764', 0.43);
            for (const x of [-2.414, -0.402, 1.671]) {
                shade(x, 5.85, 1.285, 0.273);
                shade(x, 4.437, 1.502, 0.497);
                for (const d of [-1, 1]) shade(x + 0.744 * d, 5.155, 0.201, 0.91, 0.6);
            }
            shade(0, 6.344, 6.55, 0.286);
        });
        surface([666, 530, 351, 301], [3.638, 0, 2.493, 2.505], 1.488, true, () => {
            rect(3.638, 0, 2.493, 2.505, '#11223355');
            pool(4.081, 1.886, 0.782, 1.324, '#ffb269', 0.53);
            shade(5.696, 1.107, 0.934, 1.47);
        });
        // 暖光由室内渐变到窗楣，保留前方帘褶、灯罩和窗棂的遮挡。
        surface([795, 842, 210, 169], [-0.971, 4.697, 1.138, 0.96], 1.365, true, () => {
            const room = c.createLinearGradient(0, 4.697, 0, 5.657);
            room.addColorStop(0, '#d57a3b');
            room.addColorStop(0.35, '#ffbc66');
            room.addColorStop(1, '#a04f31');
            rect(-0.971, 4.697, 1.138, 0.96, room);
            pool(-0.6, 5.04, 0.38, 0.55, '#fff0cb', 0.91);
        });
        // 琉璃砖错半缝。柜机背阴，菜单下沿灯照亮靠墙的一排工作台。
        surface([4, 733, 650, 97], [1.43, 0.945, 1.933, 0.863], -2.435, true, () => {
            rect(1.43, 0.945, 1.933, 0.863, '#345756');
            for (let j = 0; j < 7; j++) {
                for (let i = 0; i < 9; i++) {
                    const x = 1.44 + i * 0.246 - (j % 2) * 0.123;
                    const y = 0.946 + j * 0.127;
                    rect(x, y, 0.239, 0.119, (i * 3 + j) % 5 ? '#799790' : '#85a299');
                    rect(x, y + 0.102, 0.239, 0.012, '#e4f4d95f');
                }
            }
            shade(1.7, 1.07, 0.88, 0.79);
            shade(2.83, 1.27, 0.51, 0.74);
            pool(2.4, 1.695, 0.96, 0.417, '#ffe0a0', 0.84);
            shade(2.53, 1.82, 1.24, 0.085, 0.75);
        });
        // 吧台沿 Z 轴展开，图集长边也沿 Z 分配。用同一组米制坐标画木纹、投影和冷色反光。
        surface([4, 839, 780, 175], [-3.426, -1.777, 0.619, 3.456], 0.94995, false, () => {
            rect(-3.43, -1.79, 0.63, 3.48, '#7e461885');
            for (let i = 0; i < 185; i++) {
                const x = -3.429 + i * 0.0034;
                c.beginPath();
                for (let k = 0; k <= 70; k++) {
                    const z = k * 0.05 - 1.79;
                    const warp = Math.sin(z * 6 + i * 0.08) * 0.009 + Math.sin(i * 5 + z * 27) * 0.0017;
                    c.lineTo(x + warp, z);
                }
                c.strokeStyle = i % 3 ? '#542c193f' : '#ffedb862';
                c.lineWidth = 0.0015 + 0.0008 * Math.cos(i * 143);
                c.stroke();
            }
            pool(-3.05, 0.215, 0.58, 1.13, '#ffce79', 0.51);
            pool(-3.36, 0.26, 0.23, 0.53, '#76b6cc', 0.39);
            shade(-3.42, -0.03, 0.142, 3.29, 0.8);
            for (const [x, z, a, b] of [
                [-3.121, -0.344, 0.212, 0.274],
                [-3.266, -1.039, 0.107, 0.188],
                [-3.286, -1.524, 0.087, 0.072],
                [-3.293, 0.573, 0.093, 0.147],
            ]) {
                for (let i = 1; i <= 9; i++) {
                    const d = i * 0.005;
                    c.beginPath();
                    c.roundRect(x - a - d * 1.6, z - b - d, 2 * (a + d), 2 * (b + d), 0.023 + d);
                    c.fillStyle = '#2d171336';
                    c.fill();
                }
            }
            shade(-3.24, 0.309, 0.123, 0.125, 1);
            shade(-3.303, 0.074, 0.153, 0.119);
            shade(-3.269, 0.045, 0.096, 0.097, 1);
            shade(-3.075, 0.133, 0.168, 0.089, 0.63);
        }, true);
    });
    if (!map) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    const material = new THREE.MeshBasicMaterial({
        map,
        side: THREE.DoubleSide,
        depthWrite: false,
        transparent: true,
    });
    material.forceSinglePass = true;
    const wash = new THREE.Mesh(geometry, material);
    wash.name = 'nightmart_light_spill';
    wash.userData.noMerge = wash.userData.noOutline = true;
    wash.renderOrder = -1;
    root.add(wash);
}
