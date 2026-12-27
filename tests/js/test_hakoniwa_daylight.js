/* 日景模型的 CPU 验收：不需要浏览器、WebGL 或用户数据。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { THREE } from '../../web/src/core/visualizers/hakoniwa/threeRef.js';
import { DaylightCraft } from '../../web/src/core/visualizers/hakoniwa/props/daylightCraft.js';
import { buildBackyardTree } from '../../web/src/core/visualizers/hakoniwa/props/foliageProps.js';
import { deliveryCycle } from '../../web/src/core/visualizers/hakoniwa/props/cornerCycle.js';

function inspect(mesh, budget) {
    const { attributes, index } = mesh.geometry;
    const { position, normal, color } = attributes;
    assert.ok(mesh.material.vertexColors && mesh.userData.noMerge);
    assert.equal(normal.count, position.count);
    assert.equal(color.count, position.count);
    assert.ok(index.count > 0 && index.count <= budget * 3);
    for (const attr of Object.values(attributes)) assert.ok(attr.array.every(Number.isFinite));
    const a = new THREE.Vector3(), b = a.clone(), c = a.clone();
    for (let i = 0; i < index.count; i += 3) {
        a.fromBufferAttribute(position, index.getX(i));
        b.fromBufferAttribute(position, index.getX(i + 1));
        c.fromBufferAttribute(position, index.getX(i + 2));
        assert.ok(b.sub(a).cross(c.sub(a)).lengthSq() > 1e-20, '退化面');
    }
    return position;
}

test('箱庭 · 香樟合并为一批，枝叶同摆；极限风幅下避开温室玻璃与屋檐', () => {
    for (const ultra of [false, true]) {
        const tree = buildBackyardTree({ scale: 1.06, ultra });
        tree.position.set(3.105, 0.34, -4.996);
        const crown = tree.userData.foliage;
        assert.deepEqual(tree.children, [crown]);
        const p = inspect(crown, ultra ? 7000 : 4900);
        const point = new THREE.Vector3();
        for (const az of [-0.022, 0, 0.022]) for (const ax of [-0.0055, 0, 0.0055]) {
            crown.rotation.set(ax, 0, az);
            tree.updateMatrixWorld(true);
            let margin = Infinity, rooted = false;
            for (let i = 0; i < p.count; i++) {
                point.fromBufferAttribute(p, i).applyMatrix4(crown.matrixWorld);
                const { x, y, z } = point;
                rooted ||= y <= 0.375;
                // Conservative expanded prism with an inclined roof.
                const roof = 4.86 - 0.63 * Math.abs(x - 0.25);
                margin = Math.min(margin, Math.max(x - 2.69, -4.53 - z, y - roof));
            }
            assert.ok(rooted && margin > 0.05, '根部悬空或枝叶侵入温室');
        }
    }
});

function cycle(ultra) {
    const batch = new DaylightCraft();
    deliveryCycle(batch, ultra);
    return batch.mesh('test_cycle', { side: THREE.DoubleSide });
}

test('箱庭 · 配达车双轮与脚撑四点着地，避开路缘、护栏和盲道', () => {
    for (const ultra of [false, true]) {
        const bike = cycle(ultra);
        const p = inspect(bike, ultra ? 4400 : 3700);
        assert.deepEqual(p.array, cycle(ultra).geometry.attributes.position.array);
        const contacts = new Set();
        for (let i = 0; i < p.count; i++) {
            const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
            assert.ok(x > -3.92 && x < -0.08 && z > 1.50 && z < 2.09);
            assert.ok(y >= 0.142 - 1e-6);
            if (y > 0.142 + 1e-6) continue;
            if (x < -3.30) contacts.add('front');
            else if (x < -2.26) contacts.add('rear');
            else contacts.add(z < 1.78 ? 'left' : 'right');
        }
        assert.equal(contacts.size, 4);
    }
});

test('箱庭 · 车架五金的闭口端盖平整，暗接管件只保留外壁', () => {
    const batch = new DaylightCraft();
    batch.rod(0x999999, [0, 0, 0], [0, 1, 0], 0.02, 8);
    batch.rod(0x999999, [1, 0, 0], [1, 1, 0], 0.02, 8, true);
    const mesh = batch.mesh('test_hardware');
    inspect(mesh, 44);
    const { position, normal } = mesh.geometry.attributes;
    let caps = 0;
    for (let i = 0; i < position.count; i++) {
        if (Math.abs(normal.getY(i)) < 1e-6) continue;
        assert.ok(position.getX(i) < 0.5);
        assert.equal(normal.getY(i), position.getY(i) ? 1 : -1);
        caps++;
    }
    assert.equal(caps, 16);
});
