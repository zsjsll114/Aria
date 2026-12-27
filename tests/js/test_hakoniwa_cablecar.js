/* 雪山缆车站：无 DOM、无 GPU 的索线、镜头、合批与资源生命期回归。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { THREE } from '../../web/src/core/visualizers/hakoniwa/threeRef.js';
import { disposeObject3D } from '../../web/src/core/visualizers/hakoniwa/engine.js';
import { buildCablecarScene } from '../../web/src/core/visualizers/hakoniwa/scenes/cablecar.js';
import { cableTerminal } from '../../web/src/core/visualizers/hakoniwa/props/cablecarRopeway.js';
import { snowLevel } from '../../web/src/core/visualizers/hakoniwa/props/cablecarSnowfield.js';

function motors(scene) {
    const car = scene.root.getObjectByName('cablecar_car');
    const grip = car.getObjectByName('craft_cablecar_grip');
    const wheels = scene.root.children.filter(o => o.name === 'cablecar_sheave');
    assert.equal(wheels.length, 2);
    return { car, grip, wheels };
}

test('箱庭·雪山缆车站：两档均有吊厢、车窗和机械；预览即使指定极致也不构造雪粒和硬边线', () => {
    const totals = [];
    for (const settings of [{ density: 'standard' }, { density: 'ultra' }, { density: 'ultra', isPreview: true }]) {
        const scene = buildCablecarScene(settings);
        const { car } = motors(scene);
        const glass = car.getObjectByName('cablecar_glass');
        assert.ok(glass.material.transparent && !glass.material.depthWrite);
        const detail = !settings.isPreview && settings.density === 'ultra';
        assert.equal(!!scene.root.getObjectByName('cablecar_spindrift'), detail);
        let meshes = 0, triangles = 0, outlines = 0;
        const a = new THREE.Vector3(), b = a.clone(), c = a.clone();
        scene.root.traverse(obj => {
            if (obj.userData.isHakoniwaOutline) outlines++;
            if (!obj.isMesh) return;
            const { attributes, index } = obj.geometry;
            const { position } = attributes;
            for (const attr of Object.values(attributes)) assert.ok(attr.array.every(Number.isFinite), obj.name);
            assert.equal(attributes.normal.count, position.count);
            for (let i = 0; i < index.count; i += 3) {
                a.fromBufferAttribute(position, index.getX(i));
                b.fromBufferAttribute(position, index.getX(i + 1));
                c.fromBufferAttribute(position, index.getX(i + 2));
                assert.ok(b.sub(a).cross(c.sub(a)).lengthSq() > 1e-20, '退化面：' + obj.name);
            }
            triangles += index.count / 3;
            meshes++;
        });
        assert.ok(meshes <= 18 && triangles < (detail ? 105000 : 49000), '不能为每颗螺钉单独提交');
        assert.equal(outlines > 0, !settings.isPreview);
        totals.push(triangles);
        disposeObject3D(scene.root);
    }
    assert.ok(totals[1] > totals[0]);
    assert.equal(totals[2], totals[0]);
});

test('箱庭·雪山缆车站：整趟往返抱索器贴绳，轮盘按弧长反向回转，舱底不擦雪面，门槛对齐两端站台', () => {
    const scene = buildCablecarScene({ density: 'standard' });
    const { car, grip, wheels } = motors(scene);
    const cable = scene.root.getObjectByName('craft_cablecar_rope').geometry;
    const surface = new THREE.Triangle(), nearest = new THREE.Vector3(), prev = car.position.clone();
    const cabin = car.getObjectByName('craft_cablecar_coachwork').geometry;
    const deck = scene.root.getObjectByName('craft_cablecar_station').geometry;
    cabin.computeBoundingBox();
    deck.computeBoundingBox();
    const { min, max } = cabin.boundingBox;
    assert.ok(min.z + car.position.z > deck.boundingBox.max.z + 0.015, '门槛穿过站台');
    let rotation = 0;
    for (let i = 0; i <= 144; i++) {
        scene.update({ time: i / 4 });
        const p = car.position;
        assert.equal(car.rotation.z, 0);
        assert.ok(grip.rotation.z > 0.16 && grip.rotation.z < 0.27);
        let distance = Infinity;
        // 不依赖放样段数，直接测量抱索器中心到直径 48mm 的钢索外壁。
        for (let j = 0; j < cable.index.count; j += 3) {
            surface.a.fromBufferAttribute(cable.attributes.position, cable.index.getX(j));
            surface.b.fromBufferAttribute(cable.attributes.position, cable.index.getX(j + 1));
            surface.c.fromBufferAttribute(cable.attributes.position, cable.index.getX(j + 2));
            distance = Math.min(distance, surface.closestPointToPoint(p, nearest).distanceTo(p));
        }
        assert.ok(distance > 0.021 && distance < 0.025, '抱索器离开了承重索');
        for (const x of [min.x, 0, max.x]) for (const z of [min.z, 0, max.z]) {
            assert.ok(p.y + min.y - snowLevel(p.x + x, p.z + z) > 0.52);
        }
        if (i) {
            const travel = p.distanceTo(prev);
            const rolled = 0.54 * Math.abs(wheels[0].rotation.z - rotation);
            assert.ok(Math.abs(travel - rolled) < 1e-6);
            assert.equal(wheels[0].rotation.z, wheels[1].rotation.z);
        }
        if (i === 36 || i === 108) {
            const stop = cableTerminal(i === 36 ? 1 : -1);
            assert.ok(Math.abs(p.x - stop.dockX) < 1e-8);
            assert.ok(Math.abs(p.y - 2.25 - stop.deck - 0.015) < 1e-8);
            assert.ok(Math.abs(p.x - stop.x) > max.x + 0.15);
        }
        prev.copy(p);
        rotation = wheels[0].rotation.z;
    }
    disposeObject3D(scene.root);
});

test('箱庭·雪山缆车站：倒拖与降动效不累积位移；轮盘共用的几何和材质仅释放一次', () => {
    const scene = buildCablecarScene();
    const { car, wheels, grip } = motors(scene);
    const flakes = scene.root.getObjectByName('cablecar_spindrift');
    const capture = () => [
        ...car.position.toArray(), ...scene.shots[2].target, ...scene.shots[2].pos,
        grip.rotation.z, ...wheels.map(m => m.rotation.z), ...flakes.geometry.attributes.position.array,
    ];
    const start = capture();
    scene.update({ time: 7.3, dt: 0.01 });
    const first = capture();
    assert.notDeepEqual(first, start);
    scene.update({ time: 230.5 });
    scene.update({ time: 7.3, dt: 0.049 });
    assert.deepEqual(capture(), first);
    scene.update({ time: 19, reducedMotion: true });
    const still = capture();
    scene.update({ time: 343, reducedMotion: true });
    assert.deepEqual(capture(), still);
    assert.equal(flakes.visible, false);
    scene.update({ time: NaN });
    assert.equal(flakes.visible, true);
    assert.deepEqual(capture(), start);
    const counts = new Map();
    scene.root.traverse(obj => {
        for (const item of [obj.geometry, obj.material]) {
            if (!item || counts.has(item)) continue;
            counts.set(item, 0);
            item.addEventListener('dispose', () => counts.set(item, counts.get(item) + 1));
        }
    });
    assert.equal(wheels[0].geometry, wheels[1].geometry);
    disposeObject3D(scene.root);
    for (const n of counts.values()) assert.equal(n, 1);
});

test('箱庭·雪山缆车站：四个叙事镜头可用，跟车机位和全景在 16:9 歌词偏移下不裁主体', () => {
    const scene = buildCablecarScene({ density: 'standard' });
    const { car, wheels } = motors(scene);
    assert.equal(scene.shots.length, 4);
    assert.equal(new Set(scene.shots.map(s => s.pos.join(','))).size, 4);
    const camera = new THREE.PerspectiveCamera(scene.fov, 16 / 9, 0.15, 160);
    camera.setViewOffset(1280, 720, -96, -32, 1280, 720);
    const matrix = new THREE.Matrix4(), v = new THREE.Vector3();
    for (const t of [0, 4.5, 9, 18, 21, 27, 33]) {
        scene.update({ time: t });
        scene.root.updateMatrixWorld(true);
        for (const [index, subject] of [[0, scene.root], [1, wheels[1]], [2, car], [3, wheels[1]]]) {
            const shot = scene.shots[index];
            camera.position.fromArray(shot.pos);
            camera.lookAt(...shot.target);
            camera.updateMatrixWorld(true);
            subject.traverse(mesh => {
                if (!mesh.isMesh) return;
                matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
                const p = mesh.geometry.attributes.position;
                for (let i = 0; i < p.count; i++) {
                    v.fromBufferAttribute(p, i).applyMatrix4(matrix);
                    assert.ok(Math.abs(v.x) < 0.98 && Math.abs(v.y) < 0.98 && Math.abs(v.z) < 1, mesh.name);
                }
            });
        }
    }
    disposeObject3D(scene.root);
});
