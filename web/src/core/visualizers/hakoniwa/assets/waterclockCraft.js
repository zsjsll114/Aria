/* 石窟水钟 · 石工与铜作。以米为单位，在每一组构件的局部坐标里加工，
 * 再按饰面合批；光泽、锈迹和岩层来自这里生成的纹理，不依赖外部素材。 */
import { THREE } from '../threeRef.js';
import { CraftBatch, pressedBox } from '../props/nightstopSubwayCraft.js';

export const TAU = Math.PI * 2;
export const gold = 0xf5c87e;
export const brass = 0xd58a45;
export const copper = 0xb46134;
export const bronze = 0x673a27;
export const oxide = 0x267572;
export const jade = 0x49b3a3;
export const ink = 0x172630;
export const lacquer = 0x923424;
export const point = (x, y, z) => new THREE.Vector3(x, y, z);

export function randomSource(seed) {
    return () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    };
}

export class WaterclockParts extends CraftBatch {
    slab(color, x, y, z, w, h, d, edge) {
        this.add(pressedBox(w, h, d, edge), color, x, y, z);
    }

    hoop(color, x, y, z, r, wire, n, vertical = false) {
        const g = new THREE.TorusGeometry(r, wire, 6, n);
        if (!vertical) g.rotateX(Math.PI / 2);
        this.add(g, color, x, y, z);
    }

    // XY 面上的径向嵌片，外端和内端可分别收尖，正面朝向 +Z。
    inlay(color, x, y, z, a, r1, r2, w1, w2) {
        const s = Math.sin(a), c = Math.cos(a);
        const edge = (r, w) => point(x + r * s + w * c, y + r * c - w * s, z);
        const i = this.vertex(edge(r1, -w1), color);
        this.vertex(edge(r1, w1), color);
        this.vertex(edge(r2, w2), color);
        this.vertex(edge(r2, -w2), color);
        this.quad(i, i + 1, i + 2, i + 3);
    }

    round(color, x, y, z, r, depth, n) {
        const g = new THREE.CylinderGeometry(r, r, depth, n).rotateX(Math.PI / 2);
        this.add(g, color, x, y, z);
    }

    finish(parent, name, options = {}, cast = true) {
        const mesh = this.surface('waterclock_' + name, options);
        mesh.castShadow = cast;
        parent.add(mesh);
        return mesh;
    }
}

// Periodic noise: broad mineral seams and fine pitting are baked once per
// scene, not sampled per fragment. The same map supplies pigment and relief.
function grain(stone, size) {
    const random = randomSource(stone ? 711 : 352);
    const cells = Float32Array.from({ length: 64 * 64 }, random);
    function noise(x, y, scale) {
        x = ((x + 4) * scale) % scale;
        y = ((y + 4) * scale) % scale;
        const i = Math.floor(x), j = Math.floor(y);
        const a = j * 64, b = ((j + 1) % scale) * 64, k = (i + 1) % scale;
        const u = (x - i) ** 2 * (3 - 2 * (x - i));
        const v = (y - j) ** 2 * (3 - 2 * (y - j));
        return (cells[a + i] * (1 - u) + cells[a + k] * u) * (1 - v) +
            (cells[b + i] * (1 - u) + cells[b + k] * u) * v;
    }
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const u = x / size, v = y / size;
            const field = noise(u, v, 5) * 0.65 + noise(u, v, 15) * 0.35;
            const grit = noise(u, v, 64) * 0.63 + random() * 0.37;
            const line = Math.abs(Math.sin(TAU * (v * 3 + 0.45 * field + 0.056 * grit)));
            const seam = Math.max(0, 1 - line * 6);
            const patina = Math.max(0, 1 - field * 2.37) * 0.78;
            const value = stone ? 0.48 + 0.39 * field + 0.29 * grit + 0.13 * seam
                : 0.71 + 0.19 * field + 0.21 * grit;
            const i = 4 * (y * size + x);
            data[i] = Math.min(255, 255 * (value - (stone ? 0 : patina)));
            data[i + 1] = Math.min(255, value * 255);
            data[i + 2] = Math.min(255, 255 * (value + (stone ? 0 : patina)));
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

export function finishWaterclock(root, ultra) {
    const slate = grain(true, ultra ? 256 : 128);
    const alloy = grain(false, ultra ? 256 : 128);
    for (const [name, map, scale, depth] of [
        ['karst', slate, 0.51, 0.055], ['masonry', slate, 0.74, 0.023],
        ['plinth', alloy, 0.73, 0.012], ['castings', alloy, 1.37, 0.014],
        ['orrery', alloy, 1.23, 0.008], ['scaffold', alloy, 1.24, 0.012],
    ]) {
        const { material, geometry } = root.getObjectByName('waterclock_' + name);
        const p = geometry.attributes.position;
        const uv = new Float32Array(p.count * 2);
        for (let i = 0; i < p.count; i++) {
            const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
            uv[i * 2] = (x + 0.79 * z) * scale;
            uv[i * 2 + 1] = (y + 0.32 * z - 0.071 * x) * scale;
        }
        geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        material.map = material.bumpMap = map;
        material.bumpScale = depth;
    }
}
