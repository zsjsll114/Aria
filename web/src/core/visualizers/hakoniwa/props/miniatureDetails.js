/* 静态微缩件：按挂点在局部坐标中一次成型。颜色烘到顶点，避免每颗铆钉、
 * 每片花瓣单独提交，也不在播放时采样随机数或重建几何。单位为米。 */
import { THREE } from '../threeRef.js';

const TAU = Math.PI * 2;
const v = (x, y, z) => new THREE.Vector3(x, y, z);

export class DetailBatch {
    positions = [];
    colors = [];
    indices = [];
    color = new THREE.Color();

    vertex(p, tint, shade = 1) {
        this.color.set(tint).multiplyScalar(shade);
        this.colors.push(this.color.r, this.color.g, this.color.b);
        return this.positions.push(p.x, p.y, p.z) / 3 - 1;
    }

    quad(a, b, c, d) {
        this.indices.push(a, b, d, b, c, d);
    }

    // 基元只在 CPU 端读取，不创建临时 Mesh / Material。
    add(geometry, tint, x, y, z, sx = 1, sy = 1, sz = 1) {
        const offset = this.positions.length / 3;
        const p = v(0, 0, 0);
        const pos = geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
            p.set(x + pos.getX(i) * sx, y + pos.getY(i) * sy, z + pos.getZ(i) * sz);
            this.vertex(p, tint);
        }
        if (geometry.index) {
            for (const idx of geometry.index.array) this.indices.push(idx + offset);
        } else {
            for (let i = 0; i < pos.count; i++) this.indices.push(i + offset);
        }
    }

    box(tint, x, y, z, width, height, depth) {
        this.cube ??= new THREE.BoxGeometry();
        this.add(this.cube, tint, x, y, z, width, height, depth);
    }

    pipe(tint, radius, path, segments) {
        const curve = new THREE.CatmullRomCurve3(path.map(([x, y, z]) => v(x, y, z)));
        this.add(new THREE.TubeGeometry(curve, segments, radius, 5), tint, 0, 0, 0);
    }

    // 车制、冲压或折纸的旋转体。相邻环共用顶点，接缝处法线连续。
    turned(x, y, z, rows, sides = 16) {
        let prev;
        for (const [dy, radius, tint] of rows) {
            const ring = [];
            for (let i = 0; i < sides; i++) {
                const a = TAU * i / sides;
                ring.push(this.vertex(v(x + radius * Math.sin(a), y + dy, z + radius * Math.cos(a)), tint));
            }
            if (prev) {
                for (let i = 0; i < sides; i++) {
                    const j = (i + 1) % sides;
                    this.quad(prev[i], prev[j], ring[j], ring[i]);
                }
            }
            prev = ring;
        }
    }

    mesh(name, options = {}) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
        geometry.setIndex(this.indices);
        geometry.computeVertexNormals();
        geometry.computeBoundingSphere();
        const material = new THREE.MeshStandardMaterial({
            vertexColors: true, roughness: 0.65, ...options,
        });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = name;
        mesh.userData.noMerge = true; // 避免二次合批把渐变色替换为材质底色
        mesh.userData.noOutline = true;
        mesh.receiveShadow = true;
        return mesh;
    }
}

/** 酒店檐下成对的提灯：竹篾收腰、漆盖铜箍、梅钵纹章和编绳流苏。 */
export function buildShopLanterns() {
    const b = new DetailBatch();
    const lacquer = 0x30212a, brass = 0xe8ae5f, ivory = 0xffe3ae;
    const cap = new THREE.CylinderGeometry(0.102, 0.102, 0.044, 18);
    const crest = new THREE.CylinderGeometry(1, 1, 1, 16).rotateX(Math.PI / 2);
    for (const dir of [-1, 1]) {
        const x = dir * 1.53, y = 2.20, z = 2.24;
        const paper = dir > 0 ? 0xd92f25 : ivory;
        const rib = dir > 0 ? 0x9d2020 : 0xc9884c;
        const emblem = dir > 0 ? ivory : 0xb62a24;
        const rows = [];
        for (let i = -14; i <= 14; i++) {
            const r = 0.108 + 0.077 * Math.sqrt(1 - (i / 14) ** 2);
            rows.push([i * 0.019, r - (i % 2 ? 0 : 0.004), i % 2 ? paper : rib]);
        }
        b.turned(x, y, z, rows, 22);
        for (const side of [-1, 1]) {
            b.add(cap, lacquer, x, y + side * 0.281, z);
            b.add(cap, brass, x, y + side * 0.272, z, 1.045, 0.18, 1.045);
        }
        b.pipe(lacquer, 0.009, [[x - 0.08, 2.49, z], [x, 2.58, z], [x + 0.08, 2.49, z]], 10);
        b.box(lacquer, x, 2.915, z, 0.014, 0.69, 0.014);
        b.add(crest, emblem, x, y, z + 0.183, 0.092, 0.092, 0.02);
        b.add(crest, lacquer, x, y, z + 0.194, 0.081, 0.081, 0.004);
        for (let i = 0; i < 5; i++) {
            const a = i * TAU / 5;
            b.add(crest, emblem, x + 0.047 * Math.sin(a), y + 0.047 * Math.cos(a), z + 0.197, 0.025, 0.025, 0.005);
        }
        b.add(crest, brass, x, y, z + 0.197, 0.013, 0.013, 0.006);
        b.turned(x, y, z, [
            [-0.47, 0.034, rib], [-0.39, 0.017, paper], [-0.38, 0.018, brass],
            [-0.37, 0.018, brass], [-0.35, 0.024, paper], [-0.33, 0.008, rib], [-0.30, 0.008, lacquer],
        ], 10);
    }
    const pair = b.mesh('detail_shop_chochin');
    pair.castShadow = true;
    return pair;
}

/** 昭和出租车：镀铬压条顺着风挡倾角收边，双雨刮带支架、小臂和传动轴。 */
export function buildTaxiTrim() {
    const b = new DetailBatch();
    const rubber = 0x272337, steel = 0xb8bccc, chrome = 0xeee9d8;
    const bead = new THREE.CylinderGeometry(0.019, 0.021, 0.034, 10);
    const gasket = new THREE.BoxGeometry(0.029, 0.645, 0.026).rotateX(-0.345);
    const brightwork = new THREE.BoxGeometry(0.011, 0.632, 0.011).rotateX(-0.345);
    const wiper = new THREE.BoxGeometry(0.49, 0.018, 0.017).rotateZ(0.065).rotateX(-0.345);
    const hub = new THREE.CylinderGeometry(0.087, 0.092, 0.024, 12).rotateZ(Math.PI / 2);
    const bolt = new THREE.CylinderGeometry(0.013, 0.013, 0.015, 6).rotateZ(Math.PI / 2);
    for (const d of [-1, 1]) {
        b.add(gasket, rubber, d * 0.660, 1.218, 0.78);
        b.add(brightwork, chrome, d * 0.658, 1.218, 0.796);
        b.box(rubber, 0, 1.22 + d * 0.31, 0.76 - d * 0.112, 1.39, 0.022, 0.029);
        b.box(steel, 0, 1.22 + d * 0.317, 0.774 - d * 0.112, 1.39, 0.011, 0.011);
        const wx = d * 0.327;
        b.add(bead, steel, wx + 0.153, 0.886, 0.92);
        b.pipe(rubber, 0.009, [[wx + 0.153, 0.897, 0.92], [wx + 0.122, 0.928, 0.914],
            [wx - 0.008, 0.966, 0.894]], 5);
        b.add(wiper, rubber, wx, 0.966, 0.872);
        b.box(rubber, wx, 0.967, 0.885, 0.053, 0.026, 0.026);
        // Side glass follows a raked body shell, not a vertical box.
        b.pipe(rubber, 0.012, [[d * 0.803, 0.95, -0.712], [d * 0.768, 1.22, -0.712],
            [d * 0.74, 1.49, -0.712]], 3);
        for (const z of [-0.55 * d, 0.133 * d]) {
            b.box(rubber, d * 0.851, 0.662, z, 0.019, 0.048, 0.157);
            b.box(chrome, d * 0.864, 0.672, z, 0.022, 0.025, 0.139);
        }
        for (const z of [-1.14, 1.14]) {
            b.add(hub, steel, d * 0.918, 0.35, z);
            for (let i = 0; i < 5; i++) {
                const a = i * TAU / 5;
                b.add(bolt, rubber, d * 0.933, 0.35 + Math.cos(a) * 0.058, z + Math.sin(a) * 0.058);
            }
        }
    }
    b.turned(0.66, 1.58, 0.36, [
        [0, 0.044, rubber], [0.018, 0.044, rubber], [0.024, 0.036, steel], [0.043, 0.026, steel],
        [0.046, 0.021, rubber], [0.067, 0.014, rubber],
    ], 10);
    return b.mesh('detail_taxi_trim', { roughness: 0.32, metalness: 0.52 });
}

/** 绣球：按黄金角布置独立四瓣小花，每片萼片都有折脊和渐浅的外缘。 */
export function buildHydrangeaHeads(puffs, color) {
    const b = new DetailBatch();
    const core = new THREE.IcosahedronGeometry(1);
    const edge = color.clone().lerp(new THREE.Color(0xfff8ed), 0.43);
    const shadow = color.clone().multiplyScalar(0.48);
    const pollen = new THREE.OctahedronGeometry(1);
    for (const [x, y, z, scale] of puffs) {
        const r = scale * 0.093;
        // 内芯遮住花梗与花隙，底围疏一些，避免枝叶穿出萼片。
        const center = v(x, y, z);
        b.add(core, shadow, x, y, z, r * 0.83, r * 0.83, r * 0.83);
        for (let i = 0; i < 23; i++) {
            const a = 2.39996 * i + x * 12;
            const lift = 1 - 1.61 * (i + 0.5) / 23;
            const radial = Math.sqrt(1 - lift * lift);
            const n = v(Math.sin(a) * radial, lift, Math.cos(a) * radial);
            const along = v(Math.cos(a), 0, -Math.sin(a));
            const across = n.clone().cross(along);
            const stalk = center.clone().addScaledVector(n, r * (0.83 + (i % 3) * 0.036));
            const origin = b.vertex(stalk, shadow);
            const s = r * (0.39 + 0.033 * (i % 4));
            for (let k = 0; k < 4; k++) {
                const angle = a + k * TAU / 4;
                const d = along.clone().multiplyScalar(Math.cos(angle)).addScaledVector(across, Math.sin(angle));
                const w = n.clone().cross(d);
                const tip = stalk.clone().addScaledVector(d, s).addScaledVector(n, s * 0.42);
                const fold = stalk.clone().addScaledVector(d, s * 0.48).addScaledVector(n, s * 0.08);
                const rim = fold.clone().addScaledVector(d, s * 0.18).addScaledVector(n, s * 0.25);
                const l = b.vertex(rim.clone().addScaledVector(w, -s * 0.43), color);
                const m = b.vertex(fold, color, 0.73);
                const t = b.vertex(tip, edge);
                const h = b.vertex(rim.addScaledVector(w, s * 0.43), color);
                b.indices.push(origin, l, m, m, l, t, m, t, h, origin, m, h);
            }
            const size = s * 0.16;
            b.add(pollen, 0xffe78f, stalk.x, stalk.y, stalk.z, size, size, size);
        }
    }
    return b.mesh('detail_hydrangea', { side: THREE.DoubleSide, roughness: 0.76 });
}

/** 沿玻璃雨棚的前横梁缠绕藤枝，花序由肩部往下逐级收细，留出招牌及门洞。 */
export function buildWisteria() {
    const b = new DetailBatch();
    const vine = 0x564127;
    const leafColors = [0x2e714a, 0x659640, 0x97bb51, 0x41804d];
    const twig = [];
    for (let i = 0; i < 17; i++) {
        twig.push([-1.0 + i / 8, 0.035 * Math.cos(i * 1.6), 0.04 * Math.sin(i * 1.6)]);
    }
    b.pipe(vine, 0.015, twig, 48);
    for (let i = 0; i < 64; i++) {
        const x = -1 + i / 32;
        const dir = i % 2 ? 1 : -1;
        const h = Math.sin(i * 2.31) * 0.065;
        const start = v(x, 0.035 * Math.cos(i * 0.4), 0.04 * Math.sin(i * 0.4));
        const p = start.clone().add(v(dir * 0.083, h, 0.077));
        const tint = leafColors[i % 4];
        const a = b.vertex(start, tint, 0.46);
        const l = b.vertex(p.clone().add(v(0.025, 0.025, -dir * 0.041)), tint);
        const mid = b.vertex(p, tint, 0.79);
        const r = b.vertex(p.clone().add(v(-0.025, 0.025, dir * 0.041)), tint);
        const end = b.vertex(p.add(v(dir * 0.075, h - 0.061, 0.034)), tint, 1.20);
        b.indices.push(a, l, mid, l, end, mid, mid, end, r, a, mid, r);
    }
    // Drooping pea flowers: scalloped banner, two hooded wings and a pale
    // keel. Open at the shoulders, narrower towards the pendulous buds.
    const palette = [0x6b4d99, 0x9972cf, 0xac86df, 0xcaa5f1, 0xe8cdf9];
    for (const [x, len] of [
        [-0.99, 0.44], [-0.88, 0.31], [-0.75, 0.17], [-0.42, 0.20], [-0.29, 0.13],
        [0.23, 0.16], [0.55, 0.21], [0.67, 0.35], [0.81, 0.52], [0.94, 0.31],
    ]) {
        const z = 0.07 + 0.036 * Math.sin(x * 20);
        b.pipe(0x587243, 0.005, [[x, 0, 0], [x, -0.06, z], [x, -len, z]], 5);
        const count = Math.ceil(46 * len);
        for (let i = 0; i < count; i++) {
            const t = (i + 0.2) / count;
            const a = 2.39996 * i + x * 9;
            const size = (0.059 - t * 0.039) * (0.95 + Math.sin(17.7 * i + x) * 0.11);
            const tint = palette[Math.min(4, Math.floor(t * 3.4) + i % 2)];
            const point = (across, depth, drop, shade) => b.vertex(v(
                x + size * (Math.cos(a) * depth - Math.sin(a) * across),
                -t * len - size * drop,
                z + size * (Math.sin(a) * depth + Math.cos(a) * across)
            ), tint, shade);
            const root = point(0, 0, -0.38, 0.35);
            const top = point(0, 1.39, -0.20, 0.89);
            const heart = point(0, 1.46, 0.49, 1.58);
            const chin = point(0, 1.04, 1.35, 0.63);
            for (const s of [-1, 1]) {
                const lip = point(s * 0.53, 1.43, -0.08, 1.14);
                const edge = point(s * 0.84, 0.99, 0.38, 0.88);
                const wing = point(s * 0.54, 1.27, 0.97, 1.28);
                const faces = [root, top, lip, root, lip, edge, top, lip, heart,
                    lip, edge, heart, heart, edge, wing, heart, wing, chin, root, edge, chin];
                b.indices.push(...(s < 0 ? faces.reverse() : faces));
            }
        }
    }
    return b.mesh('detail_flower_awning', { side: THREE.DoubleSide });
}

/** 收拢的透明伞：尖端在下，八根伞骨之间的薄膜向内折叠，束带处收紧。 */
export function foldedUmbrellaGeometry() {
    const positions = [], indices = [];
    const rows = [[0.036, 0.009], [0.26, 0.023], [0.57, 0.046], [0.623, 0.033],
        [0.655, 0.033], [0.73, 0.058], [0.787, 0.066]];
    const segments = 32;
    rows.forEach(([y, r], row) => {
        for (let i = 0; i < segments; i++) {
            const a = TAU * i / segments + y * 0.88;
            const depth = r * [1, 0.72, 0.56, 0.82][i % 4];
            const hem = row === rows.length - 1 ? (i % 4 === 0 ? -0.028 : 0) : 0;
            positions.push(depth * Math.sin(a), y + hem, depth * Math.cos(a));
            if (row === 0) continue;
            const p = row * segments + i, q = row * segments + (i + 1) % segments;
            indices.push(p - segments, q - segments, p, p, q - segments, q);
        }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
}

/** 长椅的座面高 0.476。复古邮差包的风琴褶、翻盖、双搭扣及落到椅前的围巾。 */
export function buildShelterKeepsakes() {
    const b = new DetailBatch();
    const leather = 0xa74525, seam = 0x572419, trim = 0xe38947, brass = 0xf2b55b;
    const stud = new THREE.CylinderGeometry(0.0075, 0.0075, 0.004, 8).rotateZ(Math.PI / 2);
    // 相邻的倒圆矩形截面围合出前后皮片、内折的侧壁和鼓出的底角。
    const gusset = [];
    for (let i = 0; i < 20; i++) {
        const a = Math.floor(i / 5) * Math.PI / 2 + i % 5 * Math.PI / 8;
        gusset.push([(i < 10 ? 1 : -1) * 0.104 + 0.028 * Math.sin(a),
            (i < 5 || i >= 15 ? 1 : -1) * 0.172 + 0.028 * Math.cos(a)]);
    }
    let previous;
    const profile = [
        [-0.087, 0.96, seam], [-0.079, 1, trim], [-0.069, 0.98, leather], [-0.047, 0.91, seam],
        [-0.014, 0.99, leather], [0.006, 0.92, seam], [0.043, 0.98, leather],
        [0.054, 1, trim], [0.061, 0.97, leather],
    ];
    for (const [x, scale, tint] of profile) {
        const row = gusset.map(([y, z]) => b.vertex(v(x, y * scale, z * scale), tint));
        if (previous) {
            for (let i = 0; i < row.length; i++) {
                const j = (i + 1) % row.length;
                b.quad(previous[i], previous[j], row[j], row[i]);
            }
        }
        previous = row;
    }
    const face = b.vertex(v(0.07, 0, 0), leather);
    for (let i = 0; i < previous.length; i++) {
        b.indices.push(face, previous[(i + 1) % previous.length], previous[i]);
    }
    b.box(seam, -0.084, 0, 0, 0.012, 0.237, 0.36);
    b.box(leather, 0.073, 0.061, 0, 0.025, 0.14, 0.38);
    b.box(seam, 0.077, -0.012, 0, 0.018, 0.008, 0.373);
    b.pipe(seam, 0.014, [[-0.012, 0.122, -0.077], [-0.012, 0.17, -0.052],
        [-0.012, 0.174, 0.052], [-0.012, 0.122, 0.077]], 14);
    for (const dir of [-1, 1]) {
        const z = dir * 0.112;
        b.box(brass, -0.012, 0.133, dir * 0.077, 0.024, 0.008, 0.038);
        b.box(seam, 0.09, 0.026, z, 0.012, 0.205, 0.036);
        b.box(brass, 0.097, -0.025, z, 0.009, 0.049, 0.048);
        b.box(seam, 0.102, -0.025, z, 0.006, 0.033, 0.035);
        b.box(brass, 0.106, -0.02, z, 0.005, 0.031, 0.006);
        b.add(stud, brass, 0.097, 0.085, z);
    }
    for (let i = -11; i <= 11; i++) {
        if (Math.abs(Math.abs(i) - 7) > 1) b.box(trim, 0.086, 0.002, 0.016 * i, 0.002, 0.003, 0.009);
    }

    // 围巾横过坐板，沿圆角垂下；纬线、折痕与流苏均随同一条剖面。
    const path = [
        [-0.13, -0.126], [0.18, -0.126], [0.208, -0.132], [0.223, -0.157],
        [0.224, -0.282], [0.226, -0.304], [0.228, -0.316], [0.232, -0.342],
        [0.234, -0.352], [0.238, -0.370],
    ];
    previous = null;
    path.forEach(([x, y], i) => {
        const row = [];
        for (let k = 0; k <= 10; k++) {
            const fold = Math.cos(k * 1.52) * 0.006;
            const stripe = i === 5 || i === 8 || k === 1 || k === 9;
            row.push(b.vertex(v(x + (i > 2 ? fold : 0), y + (i < 3 ? fold : 0), -0.42 + k * 0.018),
                stripe ? 0xe9c995 : 0x347878, 1 + fold * 30));
            if (previous && k > 0) b.quad(previous[k - 1], previous[k], row[k], row[k - 1]);
            if (i === path.length - 1) b.box(0xf2d6a1, x + fold, y - 0.019, -0.42 + k * 0.018,
                0.005, 0.044 - 0.005 * (k % 2), 0.006);
        }
        previous = row;
    });
    // 木靠背上的旧铜螺钉，椅脚下的小铸铁底座。
    for (const z of [-0.95, 0, 0.95]) {
        for (const y of [0.74, 0.91]) {
            b.add(stud, 0xbe8e51, -0.419 + 0.216, y - 0.608, z - 0.26, 2, 1.5, 1.5);
        }
        for (const x of [-0.43, -0.06]) {
            b.box(0x593c32, x + 0.216, 0.09 - 0.608, z - 0.26, 0.088, 0.02, 0.088);
        }
    }
    const bag = b.mesh('detail_shelter_satchel', { side: THREE.DoubleSide });
    bag.position.set(-0.216, 0.608, 0.26);
    bag.castShadow = true;
    return bag;
}

/** 列车静态附件装到整列车的局部坐标，沿用同一组裁剪平面。
 * 门框、导轨均避开左右扇的滑道（|z| = 1.279..1.309）。 */
export function buildTrainDetails(cars, clippingPlanes) {
    const b = new DetailBatch();
    const steel = 0xa4a9ae, bright = 0xd8dbe0, rubber = 0x242a32, gold = 0xf2b842;
    const hex = new THREE.CylinderGeometry(0.014, 0.014, 0.013, 6);
    const screw = new THREE.CylinderGeometry(0.011, 0.011, 0.007, 6).rotateX(Math.PI / 2);
    const guards = [0.082, 0.131, 0.182].map((r) => new THREE.TorusGeometry(r, 0.005, 4, 20).rotateX(Math.PI / 2));
    for (const car of cars) {
        const x = car.position.x;
        const hx = x + car.userData.hvacX;
        const hy = 3.665;
        for (const d of [-1, 1]) {
            // 低矮冲压壳，两侧散热百叶与六角检修螺栓。
            b.box(steel, hx, hy, d * 0.472, 0.98, 0.034, 0.024);
            b.box(steel, hx + d * 0.472, hy, 0, 0.024, 0.034, 0.93);
            b.box(steel, hx + d * 0.223, hy, 0, 0.024, 0.034, 0.93);
            for (let j = -6; j <= 6; j++) {
                b.box(steel, hx + d * 0.348, hy + 0.008, j * 0.071, 0.22, 0.022, 0.018);
            }
            for (const dir of [-1, 1]) b.add(hex, rubber, hx + 0.473 * d, hy + 0.022, dir * 0.472);
            // 轴流叶轮有桨距；三道钢丝护圈跨在叶片上方，十字压条连接机壳。
            const fz = d * 0.228;
            for (let j = 0; j < 8; j++) {
                const a = TAU * j / 8;
                const blade = (da, r, h, tint) => b.vertex(v(hx + Math.sin(a + da) * r, hy + h,
                    fz + Math.cos(a + da) * r), tint);
                b.quad(blade(-0.27, 0.035, 0.009, rubber), blade(0.26, 0.035, 0.007, rubber),
                    blade(0.60, 0.175, 0.004, 0x465264), blade(0.16, 0.185, 0.022, steel));
            }
            for (const ring of guards) b.add(ring, steel, hx, hy + 0.030, fz);
            b.add(hex, bright, hx, hy + 0.016, fz, 3.6, 3.4, 3.6);
            b.box(bright, hx, hy + 0.038, fz, 0.46, 0.008, 0.012);
            b.box(bright, hx, hy + 0.038, fz, 0.012, 0.008, 0.46);

            // 侧墙压筋分三段收边，中心只到窗沿以下，不影响发车牌。
            for (const [cx, width] of [[-2.28, 0.74], [0, 1.22], [2.28, 0.74]]) {
                for (let i = 0; i < 5; i++) {
                    b.box(steel, x + cx, 1.33 + i * 0.105, d * 1.365, width, 0.024, 0.016);
                }
            }
            for (const dx of [-1.26, 1.26]) {
                const door = x + dx;
                b.box(rubber, door, 2.948, d * 1.37, 1.21, 0.054, 0.039);
                b.box(steel, door, 2.964, d * 1.39, 1.23, 0.021, 0.028);
                b.box(rubber, door, 3.09, d * 1.37, 0.205, 0.071, 0.02);
                b.box(bright, door, 1.20, d * 1.35, 1.14, 0.03, 0.069);
                b.box(gold, door, 1.213, d * 1.376, 1.13, 0.015, 0.018);
                for (const side of [-1, 1]) {
                    const ax = door + side * 0.585;
                    b.box(rubber, ax, 2.06, d * 1.362, 0.049, 1.725, 0.034);
                    b.box(bright, ax + side * 0.011, 2.06, d * 1.38, 0.031, 1.725, 0.014);
                    b.box(gold, ax - side * 0.014, 2.06, d * 1.38, 0.014, 1.712, 0.01);
                    for (const y of [1.265, 1.907, 2.858]) {
                        b.add(screw, rubber, ax + side * 0.011, y, d * 1.389);
                    }
                }
            }
        }
    }
    return b.mesh('detail_subway_train', {
        metalness: 0.58, roughness: 0.36, side: THREE.DoubleSide, clippingPlanes,
    });
}
