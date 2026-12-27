/* 独立收银台与关东煮近景；无 DOM 也必须保留真实几何。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { THREE } from '../../web/src/core/visualizers/hakoniwa/threeRef.js';
import { disposeObject3D } from '../../web/src/core/visualizers/hakoniwa/engine.js';
import { swatch } from '../../web/src/core/visualizers/hakoniwa/assets/nightmartCounterArt.js';
import { buildCounter } from '../../web/src/core/visualizers/hakoniwa/props/nightmartCounter.js';
import { MartBatch } from '../../web/src/core/visualizers/hakoniwa/props/nightmartFixtures.js';

function counter(ultra, bare = false) {
    const root = new THREE.Group();
    const buckets = {};
    for (const name of ['wood', 'steel', 'goods', 'enamel', 'lights', 'glass']) buckets[name] = new MartBatch();
    buildCounter(buckets, { place() {} }, ultra, bare ? undefined : root);
    const mesh = root.getObjectByName('nightmart_oden_inlay');
    const indices = Object.values(buckets).reduce((sum, b) => sum + b.indices.length, 0);
    return { root, mesh, triangles: (indices + (mesh?.geometry.index.count || 0)) / 3 };
}

// 从展开后的 UV 反查每个贴图区域对应的实际三维位置，避免只检查装饰物名称。
function points(mesh, [x, y, w, h]) {
    const { position, uv } = mesh.geometry.attributes;
    const found = [];
    for (let i = 0; i < uv.count; i++) {
        const u = uv.getX(i) * 1024, v = (1 - uv.getY(i)) * 1024;
        if (u >= x && u <= x + w && v >= y && v <= y + h) {
            found.push(new THREE.Vector3().fromBufferAttribute(position, i));
        }
    }
    return found;
}

test('箱庭 · 夜泊热柜：两档同为六格独立汤面、十二枚键帽和弯曲小票，共用一批绘制', () => {
    for (const ultra of [false, true]) {
        const { root, mesh, triangles } = counter(ultra);
        try {
            assert.equal(root.children.length, 1);
            assert.ok(mesh.userData.noMerge && mesh.userData.noOutline);
            const { uv, position } = mesh.geometry.attributes;
            assert.equal(uv.count, position.count);
            assert.ok(uv.array.every(u => u >= 0 && u <= 1));
            const broth = points(mesh, swatch.broth);
            assert.equal(broth.length, 24);
            assert.equal(new Set(broth.map(p => p.x)).size, 6);
            assert.equal(new Set(broth.map(p => p.z)).size, 4);
            assert.ok(broth.every(p => Math.abs(p.y - 1.21) < 1e-5));
            const keys = points(mesh, swatch.keys);
            assert.equal(keys.length, (12 + 1) * 4);
            const paper = points(mesh, swatch.receipt);
            const bounds = new THREE.Box3().setFromPoints(paper);
            assert.ok(paper.length > 8 && bounds.max.z - bounds.min.z > 0.03);
            assert.ok(bounds.min.y < 1.161 && bounds.max.y > 1.34, '纸卷从切刀出纸，不能悬空');
            assert.ok(triangles < (ultra ? 15000 : 12000));
            assert.equal(counter(ultra, true).triangles, triangles, '只建批次也不应丢件');
        } finally {
            disposeObject3D(root);
        }
    }
});

test('箱庭 · 夜泊热柜：三根竹轮都能沿轴向穿透，偏移至白色切口即命中内外壁', () => {
    for (const ultra of [false, true]) {
        const { root, mesh } = counter(ultra);
        try {
            for (let n = -1; n <= 1; n++) {
                const direction = new THREE.Vector3(-0.056 * n, -0.081 * (n - 0.34), -1).normalize();
                const start = new THREE.Vector3(2.093 + n * 0.109, 1.239, 0.002 + 0.008 * n)
                    .addScaledVector(direction, -0.134);
                const ray = new THREE.Raycaster(start, direction, 0, 0.254);
                assert.equal(ray.intersectObject(mesh, false).length, 0);
                ray.ray.origin.x += 0.032;
                assert.ok(ray.intersectObject(mesh, false).length >= 2);
            }
        } finally {
            disposeObject3D(root);
        }
    }
});
