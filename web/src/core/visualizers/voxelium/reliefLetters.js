import { THREE } from '../hakoniwa/threeRef.js';

// 把系统字体栅格化后的半覆盖线追成闭环。相邻像素共用边编号，孔洞也保留独立闭环。
function traceContours({ data, width, height }) {
    const edges = new Map();
    const link = (a, b) => {
        if (!edges.has(a)) edges.set(a, []);
        edges.get(a).push(b);
    };
    const alpha = i => data[4 * i + 3];
    for (let y = 0; y < height - 1; y++) {
        for (let x = 0; x < width - 1; x++) {
            const i = y * width + x;
            const a = alpha(i) > 127, b = alpha(i + 1) > 127;
            const c = alpha(i + width + 1) > 127, d = alpha(i + width) > 127;
            if (a === b && b === c && c === d) continue;
            const crossings = [];
            if (a !== b) crossings.push(i * 2);
            if (b !== c) crossings.push(i * 2 + 3);
            if (c !== d) crossings.push((i + width) * 2);
            if (d !== a) crossings.push(i * 2 + 1);
            if (crossings.length === 4 && a) crossings.push(crossings.shift());
            for (let j = 0; j < crossings.length; j += 2) {
                link(crossings[j], crossings[j + 1]);
                link(crossings[j + 1], crossings[j]);
            }
        }
    }

    const loops = [];
    for (const first of edges.keys()) {
        const loop = [];
        let id = first, prev = -1;
        do {
            const i = id >> 1;
            const vertical = id & 1;
            const t = (127.5 - alpha(i)) / (alpha(i + (vertical ? width : 1)) - alpha(i));
            loop.push(new THREE.Vector2(
                (i % width) + 0.5 + (vertical ? 0 : t) - width / 2,
                height / 2 - Math.floor(i / width) - 0.5 - (vertical ? t : 0)
            ));
            const [a, b] = edges.get(id);
            edges.delete(id);
            [prev, id] = [id, a === prev ? b : a];
        } while (id !== first);
        // 小于半个字模像素的偏差合并为直线，避免沿笔画生成密集锯齿。
        const points = [];
        loop.push(loop[0]);
        simplify(loop, 0, loop.length - 1, points);
        if (points.length >= 3) loops.push(points);
    }
    return loops;
}

function simplify(loop, start, end, result) {
    const a = loop[start], b = loop[end];
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = dx * dx + dy * dy || 1;
    let limit = 0.42 ** 2, index = -1;
    for (let i = start + 1; i < end; i++) {
        const x = loop[i].x - a.x, y = loop[i].y - a.y;
        const t = Math.min(1, Math.max(0, (x * dx + y * dy) / len));
        const d = (x - t * dx) ** 2 + (y - t * dy) ** 2;
        if (d > limit) {
            limit = d;
            index = i;
        }
    }
    if (index === -1) result.push(a);
    else {
        simplify(loop, start, index, result);
        simplify(loop, index, end, result);
    }
}

function contains(points, p) {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const a = points[i], b = points[j];
        if ((a.y > p.y) !== (b.y > p.y) && p.x < a.x + (p.y - a.y) * (b.x - a.x) / (b.y - a.y)) {
            inside = !inside;
        }
    }
    return inside;
}

// 字模仅用来取轮廓，正面、斜边、侧壁和内孔都由三角面组成。
export function reliefGeometry(image, plateWidth) {
    const rings = traceContours(image).map(points => ({
        points, area: Math.abs(THREE.ShapeUtils.area(points)), shape: null,
    })).sort((a, b) => b.area - a.area);
    const shapes = [];
    for (let i = 0; i < rings.length; i++) {
        const ring = rings[i];
        let parent = null;
        for (let j = i - 1; j >= 0; j--) {
            if (contains(rings[j].points, ring.points[0])) {
                parent = rings[j];
                break;
            }
        }
        if (parent?.shape) {
            parent.shape.holes.push(new THREE.Path(ring.points));
        } else {
            ring.shape = new THREE.Shape(ring.points);
            shapes.push(ring.shape);
        }
    }
    const geometry = new THREE.ExtrudeGeometry(shapes, {
        depth: 5.5, bevelThickness: 1.35, bevelSize: 1.28, bevelOffset: -1.12, bevelSegments: 1,
    });
    const scale = plateWidth / image.width;
    return geometry.scale(scale, scale, scale);
}
