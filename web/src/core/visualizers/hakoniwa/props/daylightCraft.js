/* Daylight dioramas: bake small handmade parts into one indexed mesh per finish.
 * All coordinates are metres in the owning asset's space. Moving parts remain
 * on their own pivots; no allocations or vertex updates at playback time. */
import { THREE } from '../threeRef.js';
import { DetailBatch } from './miniatureDetails.js';

const UP = new THREE.Vector3(0, 1, 0);
const unit = new THREE.Vector3(1, 1, 1);
const point = ([x, y, z]) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;

// Keep the scene's baked outlines. The shared static batcher skips material
// arrays, so group their indices by finish first, retaining back/side labels
// and winding. Do not touch live signage, moving props or transparent panes.
export function groupRigidFaces(root) {
    const shapes = [];
    root.traverse(o => {
        if (!o.isMesh || !Array.isArray(o.material) || o.isInstancedMesh || o.children.length) return;
        if (o.material.some(mat => !mat || mat.transparent)) return;
        if (!o.geometry.index || o.geometry.groups.length < 2 || o.isSkinnedMesh || o.morphTargetInfluences) return;
        if (o.geometry.drawRange.start || Number.isFinite(o.geometry.drawRange.count)) return;
        for (let p = o; p; p = p.parent) if (p.userData.noMerge) return;
        shapes.push(o);
    });
    for (const mesh of shapes) {
        const byMaterial = new Map();
        const source = mesh.geometry;
        for (const { start, count, materialIndex } of source.groups) {
            const mat = mesh.material[materialIndex];
            if (!byMaterial.has(mat)) byMaterial.set(mat, []);
            const indices = byMaterial.get(mat);
            for (let j = start; j < start + count; j++) indices.push(source.index.getX(j));
        }
        for (const [material, indices] of byMaterial) {
            const geo = new THREE.BufferGeometry();
            // All split surfaces are rigid; share storage until the static bake.
            for (const [key, attr] of Object.entries(source.attributes)) geo.setAttribute(key, attr);
            geo.setIndex(indices);
            const piece = mesh.clone(false);
            piece.geometry = geo;
            piece.material = material;
            mesh.parent.add(piece);
        }
        mesh.removeFromParent();
    }
}

// CPU-only source shapes. Each rod uses four fewer triangles than a pair
// of centre fans with the same silhouette. Keep cap vertices separate so
// flat ends do not round over. Open ends are for buried joins only.
const rods = new Map();
function rodProfile(sides, open) {
    const key = open ? -sides : sides;
    if (rods.has(key)) return rods.get(key);
    const pos = [], indices = [], stride = open ? 2 : 4;
    for (let i = 0; i < sides; i++) {
        const a = i * TAU / sides;
        const x = Math.sin(a), z = Math.cos(a);
        const p = stride * i, q = stride * ((i + 1) % sides);
        pos.push(x, -0.5, z, x, 0.5, z);
        indices.push(p, q, p + 1, p + 1, q, q + 1);
        if (open) continue;
        pos.push(x, -0.5, z, x, 0.5, z);
        if (i > 0 && i + 1 < sides) indices.push(2, q + 2, p + 2, 3, p + 3, q + 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geometry.setIndex(indices);
    rods.set(key, geometry);
    return geometry;
}

// The lathed knobs and curved upholstery are untextured. Weld the UV seams
// before the batch calculates normals; 240 vertices become 42 at detail 1.
function roundProfile(detail) {
    const source = new THREE.IcosahedronGeometry(1, detail);
    const p = source.attributes.position;
    const positions = [], indices = [], seen = new Map();
    for (let i = 0; i < p.count; i++) {
        const xyz = [p.getX(i), p.getY(i), p.getZ(i)];
        const key = xyz.map(n => Math.round(n * 1e6)).join(',');
        if (!seen.has(key)) {
            seen.set(key, positions.length / 3);
            positions.push(...xyz);
        }
        indices.push(seen.get(key));
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    return geometry;
}
const bead = roundProfile(0), beadFine = roundProfile(1);

export class DaylightCraft extends DetailBatch {
    frame = new THREE.Matrix4();
    transformed = new THREE.Vector3();

    vertex(p, tint, shade = 1) {
        return super.vertex(this.transformed.copy(p).applyMatrix4(this.frame), tint, shade);
    }

    // Transform the actual vertices, not a child mesh for every tile or screw.
    on(asset, draw) {
        const before = this.frame;
        this.frame = asset.matrixWorld;
        draw();
        this.frame = before;
    }

    local(pos, euler, draw) {
        const before = this.frame;
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...euler));
        this.frame = before.clone().multiply(new THREE.Matrix4().compose(point(pos), q, unit));
        draw();
        this.frame = before;
    }

    oval(tint, x, y, z, rx, ry = rx, rz = rx, fine = false) {
        this.add(fine ? beadFine : bead, tint, x, y, z, rx, ry, rz);
    }

    rod(tint, a, b, radius, sides = 6, open = false) {
        const start = point(a);
        const end = point(b);
        const axis = end.clone().sub(start);
        const h = axis.length();
        if (h < 1e-6) return;
        const mid = start.lerp(end, 0.5);
        const q = new THREE.Quaternion().setFromUnitVectors(UP, axis.normalize());
        const prev = this.frame;
        this.frame = prev.clone().multiply(new THREE.Matrix4().compose(mid, q, unit));
        this.add(rodProfile(sides, open), tint, 0, 0, 0, radius, h, radius);
        this.frame = prev;
    }

    // Fabric folds, folded leaves and scalloped eaves are two-sided.
    patch(a, b, c, d, color, endColor = color) {
        this.quad(this.vertex(point(a), color), this.vertex(point(b), color),
            this.vertex(point(c), endColor), this.vertex(point(d), endColor));
    }

    leaf(origin, tip, width, color, lift = width * 0.3) {
        const start = point(origin), end = point(tip);
        const d = end.clone().sub(start);
        const side = new THREE.Vector3(-d.z, 0, d.x);
        if (side.lengthSq() < 1e-8) side.set(1, 0, 0);
        side.setLength(width);
        const mid = start.clone().lerp(end, 0.54);
        mid.y += lift;
        const ridge = mid.clone();
        ridge.y -= width * 0.42;
        // Rounded blade shoulders keep the vines from reading as diamonds.
        const a = this.vertex(start, color, 0.52);
        const b = this.vertex(mid.clone().sub(side), color, 0.95);
        const c = this.vertex(ridge, color, 0.64);
        const d1 = this.vertex(mid.clone().add(side), color, 1.11);
        const e = this.vertex(end, color, 1.28);
        const shoulder = start.clone().lerp(mid, 0.48);
        const l = this.vertex(shoulder.clone().addScaledVector(side, -0.68), color, 0.79);
        const r = this.vertex(shoulder.addScaledVector(side, 0.68), color, 0.86);
        this.indices.push(a, l, c, l, b, c, b, e, c, c, e, d1, c, d1, r, a, c, r);
    }

    // A single blossom is a cup of separately folded petals with a pollen centre.
    bloom(x, y, z, r, tint, angle = 0, petals = 6) {
        const centre = this.vertex(new THREE.Vector3(x, y, z), tint, 0.48);
        for (let i = 0; i < petals; i++) {
            const a = angle + TAU * i / petals;
            const u = Math.cos(a), v = Math.sin(a);
            const edge = (out, across, up, shade) => this.vertex(new THREE.Vector3(
                x + (out * u - across * v) * r,
                y + (up + v * (0.44 - out * 0.84)) * r,
                z + (out * v + across * u) * r * 0.67
            ), tint, shade);
            const left = edge(0.63, -0.33, 0.25, 0.87);
            const middle = edge(0.60, 0, 0.13, 0.75);
            const right = edge(0.63, 0.33, 0.30, 1.12);
            const top = edge(1, 0.10, 0.39, 1.44);
            this.indices.push(centre, left, middle, middle, left, top, middle, top, right, centre, middle, right);
        }
        this.oval(0xf0ae38, x, y + 0.12 * r, z + 0.05 * r, 0.24 * r);
    }

    garland(path, n, size, seed = 0, flower) {
        const spline = new THREE.CatmullRomCurve3(path.map(point));
        this.pipe(0x415632, size * 0.052, path, Math.max(5, path.length * 2));
        const greens = [0x386951, 0x62833d, 0x448257, 0x9fb854, 0x639963];
        for (let i = 0; i < n; i++) {
            const p = spline.getPointAt((i + 0.5) / n);
            const a = i * 2.39996 + seed, span = size * (0.75 + 0.30 * Math.sin(i * 13.7));
            const tip = [p.x + span * Math.cos(a), p.y - span * (0.64 + 0.29 * Math.cos(3 * a)), p.z + span * Math.sin(a)];
            this.leaf(p.toArray(), tip, span * 0.39, greens[i % greens.length], span * 0.32);
            if (flower && (i + seed) % 5 === 0) this.bloom(...tip, size * 0.54, flower, a);
        }
    }

    finish(root, name, options = {}) {
        const mesh = this.mesh('craft_' + name, { side: THREE.DoubleSide, ...options });
        mesh.castShadow = true;
        root.add(mesh);
        return mesh;
    }
}
