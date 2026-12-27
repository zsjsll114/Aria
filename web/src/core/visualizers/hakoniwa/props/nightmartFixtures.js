/* 凌晨便利店 · 钣金、木作与灯箱共用的局部工艺。所有尺寸按米；
 * 材质分批，不给每瓶饮料、每一根格栅条分配独立 Mesh。 */
import { THREE } from '../threeRef.js';
import { DetailBatch } from './miniatureDetails.js';

export class MartBatch extends DetailBatch {
    // 水平圆角矩形拉伸，上下沿压一道倒角。窄边零件不用高段数圆角。
    soft(tint, x, y, z, w, h, d, r, steps = 3) {
        const a = w / 2 - r, b = d / 2 - r;
        const bevel = Math.min(r * 0.42, h * 0.27);
        const ring = [];
        for (let k = 0; k < 4; k++) {
            for (let j = 0; j <= steps; j++) {
                const angle = (k + j / steps) * Math.PI / 2;
                ring.push([x + (k < 2 ? a : -a), z + (k === 0 || k === 3 ? b : -b),
                    Math.sin(angle), Math.cos(angle)]);
            }
        }
        const point = new THREE.Vector3();
        let last;
        for (const [dy, radius] of [[-h / 2, r - bevel], [-h / 2 + bevel, r],
            [h / 2 - bevel, r], [h / 2, r - bevel]]) {
            const band = ring.map(([cx, cz, sx, sz]) => this.vertex(point.set(cx + sx * radius, y + dy, cz + sz * radius), tint));
            if (last) {
                for (let i = 0; i < band.length; i++) {
                    const j = (i + 1) % band.length;
                    this.quad(last[i], last[j], band[j], band[i]);
                }
            }
            if (radius < r) {
                const center = this.vertex(point.set(x, y + dy, z), tint);
                for (let i = 0; i < band.length; i++) {
                    const j = (i + 1) % band.length;
                    if (dy > 0) this.indices.push(center, band[i], band[j]);
                    else this.indices.push(center, band[j], band[i]);
                }
            }
            last = band;
        }
    }

    oval(tint, x, y, z, rx, ry, rz) {
        this.sphere ??= new THREE.SphereGeometry(1, 12, 8);
        this.add(this.sphere, tint, x, y, z, rx, ry, rz);
    }

    rod(tint, from, to, radius, sides = 10) {
        const start = new THREE.Vector3(...from), end = new THREE.Vector3(...to);
        const length = start.distanceTo(end);
        const center = start.clone().lerp(end, 0.5);
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.sub(start).normalize());
        const shape = new THREE.CylinderGeometry(radius, radius, length, sides).applyQuaternion(q);
        this.add(shape, tint, center.x, center.y, center.z);
    }

    rim(tint, x, y, z, radius, wire, sides = 22) {
        this.add(new THREE.TorusGeometry(radius, wire, 6, sides).rotateX(Math.PI / 2), tint, x, y, z);
    }
}

export function installFixtures(root, build) {
    const parts = {
        shell: { roughness: 0.56 },
        wood: { roughness: 0.45 },
        goods: { roughness: 0.42 },
        enamel: { roughness: 0.32, metalness: 0.12 },
        steel: { roughness: 0.29, metalness: 0.63 },
        lights: { emissive: 0xffead0, emissiveIntensity: 2.08, roughness: 0.39 },
        glass: { transparent: true, opacity: 0.086, metalness: 0.11, roughness: 0.32,
            depthWrite: false, side: THREE.DoubleSide },
    };
    const buckets = {};
    for (const name of Object.keys(parts)) buckets[name] = new MartBatch();
    build(buckets);
    for (const [name, options] of Object.entries(parts)) {
        const mesh = buckets[name].mesh('nightmart_' + name, options);
        if (name === 'shell' || name === 'wood') mesh.userData.noMerge = mesh.userData.noOutline = false;
        mesh.castShadow = name !== 'lights' && name !== 'glass';
        if (name === 'glass') mesh.material.forceSinglePass = true;
        root.add(mesh);
    }
}
