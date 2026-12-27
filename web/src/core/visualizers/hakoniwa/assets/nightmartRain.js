/* 水膜里的灯影按店面各灯位预烘，光斑的横向扭动来自固定种子的波纹。
 * 不复制场景，不做逐帧镜面渲染。 */
import {THREE} from '../threeRef.js';
import {makeSurface} from './nightmartPrint.js';

function generator(seed) {
    return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}

function reflection(ctx, w, h) {
    const random = generator(73425);
    const shop = ctx.canvas.ownerDocument.createElement('canvas');
    shop.width = w;
    shop.height = h;
    const light = shop.getContext('2d');
    light.scale(w / 1024, h / 192);
    const fill = (x, width, color) => {
        const g = light.createLinearGradient(x - width, 0, x + width, 0);
        g.addColorStop(0, color + '00');
        g.addColorStop(0.5, color + 'ff');
        g.addColorStop(1, color + '00');
        light.fillStyle = g;
        light.fillRect(x - width, 0, 2 * width, 192);
    };
    light.fillStyle = '#0f2436';
    light.fillRect(0, 0, 1024, 192);
    for (const [x, spread, tint] of [
        [121, 98, '#54797b'],
        [237, 127, '#627c8a'],
        [267, 44, '#e2ae73'],
        [324, 83, '#b08762'],
        [412, 89, '#81928a'],
        [464, 33, '#e0c68d'],
        [578, 126, '#68818b'],
        [649, 72, '#dfc58c'],
        [725, 95, '#7b8272'],
        [792, 39, '#e2a26a'],
        [865, 95, '#9d785f'],
        [913, 64, '#688c85'],
    ])
        fill(x, spread, tint);
    for (let j = 0; j < 90; j++) {
        const x = random() * 890 + 59;
        light.fillStyle = j % 2 ? '#fff3d55c' : '#02111e70';
        light.fillRect(x, 0, random() * 6 + 1, 192);
    }
    // 灯箱、入口冷柜、夜宵柜和自动售货机的长倒影，亮段随水面起伏断开。
    for (const [x, width, color] of [
        [46, 54, '#ffa142'],
        [273, 52, '#55cee6'],
        [314, 24, '#a0fbff'],
        [386, 25, '#fff2a5'],
        [487, 71, '#ffe487'],
        [556, 22, '#ecaf55'],
        [627, 48, '#ffa95c'],
        [710, 35, '#cb6938'],
        [933, 78, '#6fb7dc'],
        [981, 34, '#ff8553'],
    ])
        fill(x, width, color);
    // 每行只重排几段细光带，不用 getImageData 把整张表面从 GPU 读回主线程。
    ctx.fillStyle = '#0a192e';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y++) {
        const depth = y / h;
        const drift = 0.024 * Math.sin(71 * depth) + 0.012 * Math.sin(170 * depth);
        const shaft = (0.62 + 0.38 * random()) * (1 - 0.41 * depth);
        for (let i = 0; i < 8; i++) {
            const x = (i * w) / 8;
            const du = drift + 0.017 * Math.sin(i * 3.1 + 49 * depth) + 0.019 * random();
            ctx.globalAlpha = shaft * (0.65 + random() * 0.35);
            ctx.drawImage(shop, x + w * du * (depth + 0.44), y, w / 8, 1, x, y, w / 8, 1);
        }
    }
    ctx.globalAlpha = 1;
    ctx.scale(w / 1024, h / 192);
    for (let n = 0; n < 79; n++) {
        const x = 28 + random() * 968,
            y = 16 + random() * 167;
        ctx.lineWidth = 0.7 + random() * 1.3;
        ctx.strokeStyle = n % 4 ? '#80def65c' : '#ffca8c69';
        ctx.beginPath();
        ctx.ellipse(x, y, 3 + random() * 17, 1 + random() * 8, 0, 0.37, 2.98);
        ctx.stroke();
    }
    for (let i = 0; i < 165; i++) {
        const x = 45 + random() * 935,
            y = 28 + random() * 142;
        ctx.fillStyle = x > 860 || (x > 200 && x < 358) ? '#8fdfff99' : '#ffdc8a94';
        ctx.fillRect(x, y, random() ** 2 * 23 + 0.4, 0.8 + random() * 1.6);
    }
    const darkness = ctx.createLinearGradient(0, 0, 0, 192);
    darkness.addColorStop(0, '#030d1be8');
    darkness.addColorStop(0.13, '#030d1b04');
    darkness.addColorStop(0.71, '#030d1b1a');
    darkness.addColorStop(1, '#0b182ab5');
    ctx.fillStyle = darkness;
    ctx.fillRect(0, 0, 1024, 192);
    ctx.globalCompositeOperation = 'destination-in';
    const fade = ctx.createRadialGradient(0, 0, 0.1, 0, 0, 1);
    fade.addColorStop(0, '#ffffffff');
    fade.addColorStop(0.74, '#ffffffea');
    fade.addColorStop(1, '#ffffff00');
    ctx.translate(512, 96);
    ctx.scale(510, 96);
    ctx.fillStyle = fade;
    ctx.fillRect(-1.01, -1.01, 2.02, 2.02);
}

function wetStep(root, ultra) {
    const map = makeSurface(ultra ? 768 : 384, ultra ? 144 : 72, reflection);
    const asphalt = new THREE.Mesh(
        new THREE.PlaneGeometry(11.354, 2.398),
        new THREE.MeshBasicMaterial({
            map,
            color: map ? 0xffffff : 0x30404a,
            transparent: true,
            depthWrite: false,
            opacity: map ? 0.94 : 0,
        })
    );
    asphalt.name = 'nightmart_rain_reflection';
    asphalt.rotation.x = -Math.PI / 2;
    asphalt.position.set(0.269, -0.152, 5.098);
    root.add(asphalt);
}

// 细雨只落在檐外；使用单个 LineSegments，暂停、回放与减少动态效果不积累状态。
export function rainAtDoor(root, ultra, preview) {
    wetStep(root, ultra);
    if (preview) return;
    const random = generator(70421),
        count = ultra ? 198 : 73;
    const geometry = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(new Float32Array(count * 6), 3);
    pos.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', pos);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.96, 4.469), 6.13);
    const drops = new THREE.LineSegments(
        geometry,
        new THREE.LineBasicMaterial({
            color: 0xa3cad2,
            depthWrite: false,
            transparent: true,
            opacity: 0.23,
        })
    );
    drops.name = 'nightmart_rain';
    root.add(drops);
    const field = [];
    for (let i = 0; i < count; i++) {
        field.push({
            x: (random() - 0.5) * 10.57,
            z: 3.34 + 2.263 * random(),
            phase: random(),
            speed: 0.811 + 0.372 * random(),
            length: 0.041 + 0.156 * random(),
        });
    }
    return (t, still) => {
        drops.visible = !still;
        if (still) return;
        for (let i = 0; i < field.length; i++) {
            const d = field[i];
            const y = 3.89 * (1 - ((d.phase + t * d.speed) % 1)) - 0.072;
            const x = d.x + 0.047 * y;
            pos.setXYZ(2 * i, x, y, d.z);
            pos.setXYZ(2 * i + 1, x + 0.047 * d.length, y + d.length, d.z);
        }
        pos.needsUpdate = true;
    };
}
