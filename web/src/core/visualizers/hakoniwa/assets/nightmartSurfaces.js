/* 只在建场时绘制一次。把砖缝、窗边冷光与脚下接触阴影烘在一块地坪上，
 * 避免远景的数百条几何窄缝隔像素闪烁，低档关闭实时阴影后也能读出落脚点。 */
import { THREE } from '../threeRef.js';
import { makeSurface } from './nightmartPrint.js';

function horizontal(root, name, map, x, y, z, width, depth, roughness, color) {
    const material = new THREE.MeshStandardMaterial({ map, roughness, color: map ? 0xffffff : color });
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), material);
    panel.name = 'nightmart_' + name;
    panel.rotation.x = -Math.PI / 2;
    panel.position.set(x, y, z);
    panel.receiveShadow = true;
    root.add(panel);
}

function floor(ctx, w, h) {
    ctx.scale(w / 1024, h / 720);
    const swatches = ['#d5ceb5', '#ddd4ba', '#cdc8b4', '#d6d0ba', '#cec6ae'];
    ctx.fillStyle = '#ada795';
    ctx.fillRect(0, 0, 1024, 720);
    for (let i = 0; i < 14; i++) {
        for (let j = 0; j < 10; j++) {
            ctx.fillStyle = swatches[(i + 3 * j + i * j) % 5];
            ctx.fillRect(i * 1024 / 14, j * 72, 1024 / 14 - 1.15, 70.85);
        }
    }
    const strip = ctx.createLinearGradient(0, 0, 1024, 0);
    strip.addColorStop(0, '#214e64ad');
    strip.addColorStop(0.15, '#71b9c547');
    strip.addColorStop(0.51, '#ffedd91e');
    strip.addColorStop(0.86, '#ffd2913a');
    strip.addColorStop(1, '#4145495c');
    ctx.fillStyle = strip;
    ctx.fillRect(0, 0, 1024, 720);
    const foot = (x, z, rx, rz) => {
        ctx.save();
        ctx.translate((x + 3.542) * 1024 / 7.084, (z + 2.595) * 720 / 4.9);
        ctx.scale(rx * 145, rz * 147);
        const g = ctx.createRadialGradient(0, 0, 0.2, 0, 0, 1);
        g.addColorStop(0, '#283139ba');
        g.addColorStop(0.66, '#40434b37');
        g.addColorStop(1, '#20282f00');
        ctx.fillStyle = g;
        ctx.fillRect(-1, -1, 2, 2);
        ctx.restore();
    };
    foot(-0.1, -1.86, 2.51, 1.21);
    foot(1.953, -0.093, 2.02, 0.761);
    foot(0.578, 1.44, 1.661, 0.78);
    foot(2.84, 1.954, 0.771, 0.513);
    for (const z of [-1.286, -0.344, 1.109]) foot(z === -0.344 ? -2.233 : -2.449, z, 0.445, 0.415);
}

export function laySurfaces(root, ultra) {
    const tiles = makeSurface(ultra ? 1024 : 512, ultra ? 720 : 360, floor);
    horizontal(root, 'terrazzo', tiles, 0, 0, -0.145, 7.084, 4.9, 0.37, 0xcdc7b1);
}
