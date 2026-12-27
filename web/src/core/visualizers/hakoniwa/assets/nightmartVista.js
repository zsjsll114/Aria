/* 吧台窗外的街对面。虚焦只烘在远景，玻璃上的水痕单独保留锐度。 */
import {seededMart} from './nightmartMasonry.js';

export function paintEveningStreet(ctx, width, height) {
    const rand = seededMart(715);
    const plate = document.createElement('canvas');
    plate.width = width;
    plate.height = height;
    const c = plate.getContext('2d');
    if (!c) return;
    c.scale(width / 1024, height / 512);
    const box = (x, y, w, h, ink) => {
        c.fillStyle = ink;
        c.fillRect(x, y, w, h);
    };
    function light(x, y, radius, tint, alpha) {
        const g = c.createRadialGradient(x, y, 0, x, y, radius);
        g.addColorStop(0, tint + 'ff');
        g.addColorStop(0.18, tint + '88');
        g.addColorStop(0.55, tint + '25');
        g.addColorStop(1, tint + '00');
        c.globalAlpha = alpha;
        c.globalCompositeOperation = 'lighter';
        box(x - radius, y - radius, radius * 2, radius * 2, g);
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
    }
    const sky = c.createLinearGradient(0, 92, 0, 303);
    sky.addColorStop(0, '#112137');
    sky.addColorStop(0.68, '#405879');
    sky.addColorStop(1, '#bb8180');
    box(0, 0, 1024, 512, sky);
    // 两排公寓之间的薄雾和天台上的障碍灯。
    for (let layer = 0; layer < 2; layer++) {
        for (let x = -15; x < 1024;) {
            const w = 28 + Math.floor(rand() * 36);
            const y = 112 + rand() * 94 + layer * 47;
            const wall = layer ? '#19304b' : '#263a59';
            box(x, y, w, 300 - y, wall);
            box(x + w * 0.3, y - 9, w * 0.42, 10, wall);
            if (rand() < 0.46) {
                box(x + 8, y - 18, 1.4, 19, wall);
                light(x + 8, y - 18, 6, '#ff4625', 0.96);
            }
            for (let row = y + 6; row < 270; row += 10) {
                box(x + 2, row + 4, w - 4, 1.7, '#50637578');
                for (let i = 5; i < w - 5; i += 8) {
                    if (rand() > 0.42) continue;
                    const tint = rand() > 0.47 ? '#ffb46c' : '#86dafa';
                    box(x + i, row, 4.5, 4, tint + (rand() > 0.65 ? 'dd' : '63'));
                    if (rand() < 0.23) light(x + i + 2, row, 10, tint, 0.58);
                }
            }
            x += w + rand() * 12;
        }
        box(0, 0, 1024, 302, layer ? '#31709f24' : '#6584aa48');
    }
    box(0, 278, 1024, 240, '#101f35');
    function reflection(x, tint, length) {
        for (let j = 0; j < 48; j++) {
            const y = rand() * length;
            const w = 2 + rand() * (10 + y * 0.23);
            c.globalAlpha = (1 - y / length) * rand() * 0.92;
            box(x - w / 2 + (rand() - 0.5) * 14, 281 + y, w, 0.6 + rand() * 2, tint);
        }
        c.globalAlpha = 1;
    }
    // 店铺的檐口、暖帘、橱窗和落进积水的招牌灯。
    for (const [x, w, h, tint] of [
        [8, 123, 64, '#53c9e4'], [138, 90, 41, '#ff8242'], [278, 114, 57, '#ff9962'],
        [397, 91, 83, '#fa7948'], [522, 63, 44, '#76e9ee'], [590, 112, 66, '#ffac5c'],
        [705, 51, 81, '#ff734c'], [820, 95, 63, '#ff9951'], [920, 88, 45, '#77d6ff'],
    ]) {
        const top = 279 - h;
        box(x, top, w, h, '#111f31');
        box(x - 2, top, w + 4, 4, '#0c1c2e');
        for (let j = x + 6; j < x + w - 11; j += 14) {
            box(j, top + 9, 10, 13, rand() > 0.61 ? '#c49261' : '#304861');
            box(j + 5, top + 9, 1, 13, '#1e3040');
            box(j, 254, 12, 22, tint + (rand() < 0.5 ? 'bc' : '61'));
            box(j, 267, 13, 2, '#312b2b93');
            for (let k = 0; k < 5; k++)
                box(j + rand() * 10, 260 + rand() * 15, 2.4, 4.5, '#3020318c');
            if (rand() > 0.36) {
                light(j + 5, 260, 16, tint, 0.65);
                reflection(j + 5, tint, 22 + rand() * 46);
            }
        }
        box(x - 3, 248, w + 6, 7, '#0b1826');
        box(x, 249, w, 2, tint);
        const sign = x + w - 6;
        box(sign - 1, top + 8, 13, 32, '#132138');
        box(sign + 1, top + 10, 9, 28, tint);
        for (let k = 0; k < 3; k++) box(sign + 3, top + 12 + 8 * k, 5, 5, '#fff2c9');
        light(sign + 6, top + 25, 27, tint, 0.74);
        for (let j = x + 9; j < x + w - 5; j += 19) {
            light(j, 255, 15, tint, 1);
            box(j - 2, 253, 4, 5, '#fff5cc');
        }
    }
    // 路口和错层的电线，随距离缩短的车灯倒影。
    for (const [x, y] of [[222, 192], [464, 173], [773, 181], [932, 191]]) {
        box(x, y, 4, 280 - y, '#0b1b28');
        for (let i = 0; i < 2; i++) box(x - 10, y + i * 11, 23, 2.4, '#0b1b28');
        box(x - 21, 213, 24, 2, '#0b1b28');
        box(x - 24, 215, 11, 3, '#fff3b6');
        light(x - 20, 218, 30, '#ffa452', 0.96);
        reflection(x - 20, '#ffb066', 60);
    }
    for (let j = 0; j < 5; j++) {
        c.beginPath();
        c.moveTo(-40, 183 + 4 * j);
        c.quadraticCurveTo(124, 229, 222, 192 + 4 * j);
        c.quadraticCurveTo(362, 232 - 3 * j, 464, 173 + 4 * j);
        c.quadraticCurveTo(608, 212 + 11 * j, 773, 181 + 4 * j);
        c.quadraticCurveTo(870, 210 + 4 * j, 932, 191 + 4 * j);
        c.strokeStyle = '#091828';
        c.lineWidth = j === 3 ? 2 : 0.9;
        c.stroke();
    }
    for (const [x, tint] of [[263, '#ff5548'], [499, '#ffeab5'], [783, '#fe4432']]) {
        box(x - 4, 266, 35, 13, '#0b1724');
        for (const dx of [0, 25]) {
            light(x + dx, 275, 13, tint, 1);
            box(x + dx, 273, 4, 4, tint);
            reflection(x + dx, tint, 28);
        }
    }
    ctx.filter = 'blur(' + width * 0.00165 + 'px)';
    ctx.drawImage(plate, 0, 0);
    ctx.filter = 'none';
}
