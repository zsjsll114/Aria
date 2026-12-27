/* Small architectural parts shared only by the night stop and the subway.
 * Build in an asset's local space, bake to the scene once, draw by finish rather
 * than by fastener. No per-frame traversal or globally retained geometry. */
import { THREE } from '../threeRef.js';
import { DetailBatch } from './miniatureDetails.js';

const UP = new THREE.Vector3(0, 1, 0);
export const RIGHT = Math.PI / 2;

/** Round only the perimeter. A 3×3 grid leaves the large faces perfectly flat.
 * Keep the original face groups, texture scale and overall dimensions. */
export function pressedBox(w, h, d, radius) {
    const half = [w * 0.5, h * 0.5, d * 0.5];
    const r = Math.min(radius, ...half.map(v => v * 0.85));
    const g = new THREE.BoxGeometry(w, h, d, 3, 3, 3);
    const { position: p, normal: n, uv } = g.attributes;
    const core = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const rescale = (t, extent) => t < 0.1 || t > 0.9 ? t : (t < 0.5 ? r / extent : 1 - r / extent);
    for (let i = 0; i < p.count; i++) {
        dir.fromBufferAttribute(p, i);
        for (let k = 0; k < 3; k++) {
            const value = dir.getComponent(k);
            const sign = Math.sign(value);
            core.setComponent(k, sign * (half[k] - r));
            dir.setComponent(k, Math.abs(value) > half[k] * 0.8 ? sign : 0);
        }
        dir.normalize();
        core.addScaledVector(dir, r);
        const face = Math.floor(i / 32);
        uv.setXY(i, rescale(uv.getX(i), face === 0 ? d : w), rescale(uv.getY(i), face === 1 ? d : h));
        p.setXYZ(i, core.x, core.y, core.z);
        n.setXYZ(i, dir.x, dir.y, dir.z);
    }
    return g;
}

export class CraftBatch extends DetailBatch {
    /** Transform just the range added by the callback, supporting nested subassemblies. */
    local(origin, draw) {
        const first = this.positions.length;
        draw(this);
        const matrix = new THREE.Matrix4();
        if (origin.isObject3D) {
            origin.updateMatrix();
            matrix.copy(origin.matrix);
        } else {
            const [x, y, z, yaw = 0] = origin;
            matrix.makeRotationY(yaw).setPosition(x, y, z);
        }
        const v = new THREE.Vector3();
        for (let i = first; i < this.positions.length; i += 3) {
            v.fromArray(this.positions, i).applyMatrix4(matrix).toArray(this.positions, i);
        }
    }

    /** Shared radial profiles for short collars, rivets, ferrules and rods. */
    stud(color, x, y, z, radius, height, axis = 'y') {
        this.pins ??= {
            x: new THREE.CylinderGeometry(1, 1, 1, 8).rotateZ(RIGHT),
            y: new THREE.CylinderGeometry(1, 1, 1, 8),
            z: new THREE.CylinderGeometry(1, 1, 1, 8).rotateX(RIGHT),
        };
        this.add(this.pins[axis], color, x, y, z, axis === 'x' ? height : radius,
            axis === 'y' ? height : radius, axis === 'z' ? height : radius);
    }

    rod(color, radius, from, to) {
        const a = new THREE.Vector3(...from);
        const axis = new THREE.Vector3(...to).sub(a);
        const length = axis.length();
        if (length < 0.00001) return;
        a.addScaledVector(axis, 0.5);
        const rot = new THREE.Quaternion().setFromUnitVectors(UP, axis.normalize());
        const p = new THREE.Vector3();
        this.rodGeo ??= new THREE.CylinderGeometry(1, 1, 1, 6);
        const start = this.positions.length / 3;
        const { position } = this.rodGeo.attributes;
        for (let i = 0; i < position.count; i++) {
            p.fromBufferAttribute(position, i);
            p.set(p.x * radius, p.y * length, p.z * radius).applyQuaternion(rot).add(a);
            this.vertex(p, color);
        }
        for (const i of this.rodGeo.index.array) this.indices.push(start + i);
    }

    /** Face a rectangular surround along local +Z. */
    rim(color, x, y, z, width, height, lip, depth) {
        for (const side of [-1, 1]) {
            this.box(color, x + side * (width - lip) * 0.5, y, z, lip, height, depth);
            this.box(color, x, y + side * (height - lip) * 0.5, z, width - 2 * lip, lip, depth);
        }
    }

    surface(name, options = {}) {
        const mesh = this.mesh(name, { roughness: 0.54, metalness: 0.19, side: THREE.DoubleSide, ...options });
        mesh.castShadow = true;
        return mesh;
    }
}

/** Small original prints share one texture and one draw. Every tile has
 * independent padding; emissive detail is restricted to the inked surface. */
export class PrintSheet {
    constructor() {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1024;
        this.canvas = canvas;
        this.ink = canvas.getContext('2d');
        this.coords = [];
        this.uv = [];
        this.indices = [];
    }

    design(tile, background, paint) {
        const ctx = this.ink;
        ctx.save();
        ctx.translate((tile % 4) * 256, Math.floor(tile / 4) * 256);
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, 256, 256);
        ctx.beginPath();
        ctx.rect(4, 4, 248, 248);
        ctx.clip();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        paint(ctx);
        ctx.restore();
    }

    place(tile, parent, x, y, z, width, height, yaw = 0) {
        const offset = this.coords.length / 3;
        const v = new THREE.Vector3();
        if (parent) parent.updateMatrix();
        for (const [h, k] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            v.set(x + h * width * 0.5 * Math.cos(yaw), y + k * height * 0.5, z - h * width * 0.5 * Math.sin(yaw));
            if (parent) v.applyMatrix4(parent.matrix);
            this.coords.push(v.x, v.y, v.z);
            this.uv.push(((tile % 4) * 256 + 128 + h * 123) / 1024, 1 - (Math.floor(tile / 4) * 256 + 128 - k * 123) / 1024);
        }
        this.indices.push(offset, offset + 1, offset + 2, offset, offset + 2, offset + 3);
    }

    mesh(name, emissiveIntensity = 0.15, clippingPlanes = null) {
        const map = new THREE.CanvasTexture(this.canvas);
        map.colorSpace = THREE.SRGBColorSpace;
        map.anisotropy = 4;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(this.coords, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
        g.setIndex(this.indices);
        g.computeVertexNormals();
        const m = new THREE.MeshStandardMaterial({
            map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity,
            roughness: 0.52, clippingPlanes,
        });
        const mesh = new THREE.Mesh(g, m);
        mesh.name = name;
        mesh.userData.noOutline = true;
        mesh.userData.noMerge = true;
        return mesh;
    }
}
