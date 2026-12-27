/* 海崖灯塔：局部装配后按表面批绘。所有尺寸都在同一微缩比例下；
 * 灯室、海岸、值班屋不共享可变材质，预览和播放器能同时挂载。 */
import { THREE } from '../threeRef.js';
import { CraftBatch, pressedBox } from '../props/nightstopSubwayCraft.js';

export const TAU = Math.PI * 2;
export const point = (x, y, z) => new THREE.Vector3(x, y, z);
export const iron = 0x263241;
export const brass = 0xd69a4f;
export const cream = 0xf1dcb4;
export const red = 0xd74129;
export const verdigris = 0x327577;

export function sequence(seed) {
    return () => {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        return seed / 4294967296;
    };
}

export class MarineParts extends CraftBatch {
    slab(tint, x, y, z, w, h, d, r = 0.012) {
        this.add(pressedBox(w, h, d, r), tint, x, y, z);
    }

    // R 是管芯半径而非外径，便于把相邻金属圈叠在同一母线上。
    hoop(tint, x, y, z, R, r, segments = 32, upright = false) {
        const g = new THREE.TorusGeometry(R, r, 6, segments);
        if (!upright) g.rotateX(Math.PI * 0.5);
        this.add(g, tint, x, y, z);
    }

    face(tint, a, b, c, d) {
        const first = this.vertex(point(...a), tint);
        this.vertex(point(...b), tint);
        this.vertex(point(...c), tint);
        this.vertex(point(...d), tint);
        this.quad(first, first + 1, first + 2, first + 3);
    }

    finish(parent, name, options = {}, cast = true) {
        const mesh = this.surface('lighthouse_' + name, options);
        mesh.castShadow = cast;
        if (mesh.material.transparent) mesh.material.forceSinglePass = true;
        parent.add(mesh);
        return mesh;
    }

    lit(parent, name, intensity = 1) {
        const m = this.finish(parent, name, {}, false);
        m.material.dispose();
        m.material = new THREE.MeshBasicMaterial({
            vertexColors: true, color: new THREE.Color(intensity, intensity, intensity),
            side: THREE.DoubleSide,
        });
        return m;
    }
}

// Seamless salt-fleck and cleaved slate maps. Store the relief in the same
// texture as the pigment, avoiding per-part canvases and extra sampler data.
function coastalFinish(stone, size) {
    const random = sequence(stone ? 177 : 51);
    const data = new Uint8Array(size * size * 4);
    const knots = Float32Array.from({ length: 128 * 128 }, random);
    const sample = (u, v, n) => {
        const x = u * n + n * 4, y = v * n + n * 4;
        const a = Math.floor(x), b = Math.floor(y), t = x - a, s = y - b;
        const i = a % n, j = (a + 1) % n;
        const lo = (b % n) * 128, hi = ((b + 1) % n) * 128;
        return (knots[i + lo] * (1 - t) + knots[j + lo] * t) * (1 - s) +
            (knots[i + hi] * (1 - t) + knots[j + hi] * t) * s;
    };
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const i = (x + y * size) * 4;
            const u = x / size, v = y / size;
            const grain = random();
            const fine = sample(u, v, 128);
            const flank = sample(u, v, 4) * 0.57 + sample(u, v, 13) * 0.43;
            const fleck = Math.max(0, grain - 0.932) * 3.6;
            const lode = Math.abs(Math.sin(TAU * (v * 3 - u + flank * 0.49 + fine * 0.086)));
            const strata = Math.max(0, 1 - lode * 4.7);
            const light = stone
                ? 0.29 + 0.43 * flank + 0.19 * fine + 0.16 * grain + 0.24 * strata + fleck
                : 0.68 + 0.228 * flank + 0.058 * fine + 0.092 * grain + fleck;
            const value = Math.min(255, 255 * light);
            data[i] = stone && strata > 0.3 ? Math.min(255, value + 19) : value;
            data[i + 1] = value;
            data[i + 2] = value;
            data[i + 3] = 255;
        }
    }
    const tex = new THREE.DataTexture(data, size, size);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 2;
    tex.needsUpdate = true;
    return tex;
}

export function finishSaltwork(root, ultra) {
    const grain = coastalFinish(false, ultra ? 256 : 128);
    const stone = coastalFinish(true, ultra ? 256 : 128);
    for (const [name, scale, relief] of [
        ['jointed_basalt', 0.62, 0.041],
        ['seams_copper_and_rails', 0.92, 0.013],
        ['gallery', 0.83, 0.008],
        ['keeper_cottage', 1.41, 0.012],
        ['oak_stairs_and_landing', 1.74, 0.016],
        ['tender', 1.78, 0.009],
    ]) {
        const { geometry, material } = root.getObjectByName('lighthouse_' + name);
        const p = geometry.attributes.position;
        const uv = new Float32Array(p.count * 2);
        for (let i = 0; i < p.count; i++) {
            const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
            uv[2 * i] = (0.81 * x + 0.69 * z) * scale;
            uv[2 * i + 1] = (y + 0.41 * z - 0.14 * x) * scale;
        }
        geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        material.map = material.bumpMap = name === 'jointed_basalt' ? stone : grain;
        material.bumpScale = relief;
    }
}
