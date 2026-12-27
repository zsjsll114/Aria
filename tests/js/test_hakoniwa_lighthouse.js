/* Pure-CPU lighthouse contracts. Real glass, shore and beam shader captures
 * are reviewed with the engine in an isolated browser, not from the user library. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { THREE } from '../../web/src/core/visualizers/hakoniwa/threeRef.js';
import { disposeObject3D } from '../../web/src/core/visualizers/hakoniwa/engine.js';
import { buildLighthouseScene } from '../../web/src/core/visualizers/hakoniwa/scenes/lighthouse.js';

function checkGeometry(scene) {
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    let triangles = 0, batches = 0;
    scene.root.updateMatrixWorld(true);
    scene.root.traverse(o => {
        assert.ok(o.matrixWorld.elements.every(Number.isFinite), o.name);
        if (!o.isMesh) return;
        batches++;
        const { attributes, index } = o.geometry;
        const p = attributes.position;
        for (const attr of Object.values(attributes)) {
            assert.equal(attr.count, p.count, o.name);
            assert.ok(attr.array.every(Number.isFinite), o.name);
        }
        assert.ok(index && index.count > 0 && index.count % 3 === 0);
        for (let i = 0; i < index.count; i += 3) {
            a.fromBufferAttribute(p, index.getX(i));
            b.fromBufferAttribute(p, index.getX(i + 1));
            c.fromBufferAttribute(p, index.getX(i + 2));
            assert.ok(b.sub(a).cross(c.sub(a)).lengthSq() > 1e-20, o.name + ': degenerate face ' + i / 3);
        }
        triangles += index.count / 3;
    });
    assert.ok(batches <= 30, 'submit by finish, not by fastener');
    return triangles;
}

test('箱庭 · 海崖灯塔：标准与极致均无退化面，预览不构造极致灯室', () => {
    const standard = buildLighthouseScene({ density: 'standard' });
    const ultra = buildLighthouseScene({ density: 'ultra' });
    const preview = buildLighthouseScene({ density: 'ultra', isPreview: true });
    try {
        const normal = checkGeometry(standard);
        const full = checkGeometry(ultra);
        assert.ok(normal < 73000 && normal < full && full < 107000);
        assert.equal(checkGeometry(preview), normal);
        assert.equal(preview.root.getObjectByName('lighthouse_jointed_basalt').material.bumpMap, null);
        assert.equal(ultra.root.getObjectByName('lighthouse_salt_enamel').material.map.image.width, 512);
        assert.notEqual(ultra.root.getObjectByName('lighthouse_breakers').material,
            preview.root.getObjectByName('lighthouse_breakers').material);
    } finally {
        for (const scene of [standard, ultra, preview]) scene.dispose();
    }
});

test('箱庭 · 海崖灯塔：四个机位的叙事主体落在歌词区右侧，灯束不转入前方', () => {
    const scene = buildLighthouseScene({ density: 'standard' });
    try {
        assert.equal(scene.id, 'lighthouse');
        assert.equal(scene.isLight, false);
        assert.equal(scene.shots.length, 4);
        const camera = new THREE.PerspectiveCamera(scene.fov, 16 / 9, 0.15, 160);
        camera.setViewOffset(1280, 720, -96, -32, 1280, 720);
        const focus = [[1.45, 6.913, -0.72], [0.445, 0.36, 3.752],
            [1.45, 6.913, -0.72], [-1.47, 2.81, 0.85]];
        for (const [i, shot] of scene.shots.entries()) {
            camera.position.fromArray(shot.pos);
            camera.lookAt(...shot.target);
            camera.updateMatrixWorld(true);
            const p = new THREE.Vector3(...focus[i]).project(camera);
            assert.ok(p.x > 0 && p.x < 0.94 && Math.abs(p.y) < 0.968, 'camera ' + i);
        }
        const shaft = scene.root.getObjectByName('lighthouse_sheltered_beam');
        const axis = new THREE.Vector3();
        assert.equal(shaft.material.depthWrite, false);
        for (let i = 0; i <= 64; i++) {
            scene.update({ time: i / 2, audioBass: 1 });
            shaft.updateWorldMatrix(true, false);
            axis.set(1, 0, 0).transformDirection(shaft.matrixWorld);
            assert.ok(axis.x > 0.78 && Math.abs(axis.y) < 1e-7);
        }
    } finally {
        scene.dispose();
    }
});

test('箱庭 · 海崖灯塔：跳播可逆、静帧一致且不反复分配海水或几何', () => {
    const scene = buildLighthouseScene();
    try {
        const water = scene.root.getObjectByName('lighthouse_breakers').material;
        const texture = water.uniforms.uShore.value;
        const boat = scene.root.getObjectByName('lighthouse_tender');
        const lens = scene.root.getObjectByName('lighthouse_fresnel_carriage');
        const old = boat.geometry;
        const snap = t => {
            scene.update({ time: t, audioBass: 0.28 });
            return [water.uniforms.uTime.value, lens.rotation.y, boat.position.y, boat.rotation.z, boat.rotation.x];
        };
        const ref = snap(19.5);
        assert.notDeepEqual(snap(0), ref);
        for (let i = 0; i < 500; i++) scene.update({ time: 0.1 * i, audioBass: 0.27 });
        assert.deepEqual(snap(19.5), ref);
        assert.deepEqual(snap(NaN), snap(0));
        assert.equal(water.uniforms.uShore.value, texture);
        assert.equal(boat.geometry, old);
    } finally {
        scene.dispose();
    }
});

test('箱庭 · 海崖灯塔：两次卸载也只回收一次纹理、几何、材质和阴影', () => {
    const scene = buildLighthouseScene();
    const counts = new Map();
    const watch = obj => {
        if (!obj || counts.has(obj)) return;
        counts.set(obj, 0);
        obj.addEventListener('dispose', () => counts.set(obj, counts.get(obj) + 1));
    };
    scene.root.traverse(o => {
        if (o.castShadow && o.shadow) {
            o.shadow.map = new THREE.WebGLRenderTarget(8, 8);
            watch(o.shadow.map);
        }
        if (!o.isMesh) return;
        watch(o.geometry);
        watch(o.material);
        watch(o.material.map);
        watch(o.material.bumpMap);
        watch(o.material.uniforms?.uShore?.value);
    });
    scene.dispose();
    disposeObject3D(scene.root);
    scene.dispose();
    scene.update({ time: 3 });
    assert.equal(scene.root.children.length, 0);
    assert.ok(counts.size > 30);
    for (const [obj, n] of counts) assert.equal(n, 1, obj.name || obj.type);
});
