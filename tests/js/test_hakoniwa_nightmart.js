/* 凌晨便利店的纯 CPU 契约。纹理与真实镜位另用隔离的 WebGL 舞台验证。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { THREE } from '../../web/src/core/visualizers/hakoniwa/threeRef.js';
import { disposeObject3D } from '../../web/src/core/visualizers/hakoniwa/engine.js';
import { buildNightmartScene } from '../../web/src/core/visualizers/hakoniwa/scenes/nightmart.js';

function inspect(scene) {
    const a = new THREE.Vector3(), b = a.clone(), c = a.clone();
    let triangles = 0, meshes = 0;
    scene.root.updateMatrixWorld(true);
    scene.root.traverse(o => {
        assert.ok(o.matrixWorld.elements.every(Number.isFinite), o.name);
        if (!o.geometry) return;
        const { index, attributes } = o.geometry;
        const p = attributes.position;
        for (const attr of Object.values(attributes)) {
            assert.equal(attr.count, p.count, o.name);
            assert.ok(attr.array.every(Number.isFinite), o.name);
        }
        if (!o.isMesh) return;
        meshes++;
        assert.ok(index?.count > 0 && index.count % 3 === 0, o.name);
        for (let i = 0; i < index.count; i += 3) {
            a.fromBufferAttribute(p, index.getX(i));
            b.fromBufferAttribute(p, index.getX(i + 1));
            c.fromBufferAttribute(p, index.getX(i + 2));
            assert.ok(b.sub(a).cross(c.sub(a)).lengthSq() > 1e-20, o.name);
        }
        triangles += index.count * (o.isInstancedMesh ? o.count : 1) / 3;
    });
    assert.ok(meshes < 32, 'batch by finish, not by product');
    return triangles;
}

test('箱庭 · 凌晨便利店：极致、标准与预览共享店铺布局，逐档控制几何与气氛成本', () => {
    const full = buildNightmartScene();
    const normal = buildNightmartScene({ density: 'standard' });
    const small = buildNightmartScene({ density: 'ultra', isPreview: true });
    try {
        const rich = inspect(full), lean = inspect(normal);
        assert.ok(lean > 0 && rich > lean && rich < 94000);
        assert.equal(inspect(small), lean);
        for (const scene of [full, normal, small]) {
            assert.equal(scene.root.getObjectByName('nightmart_distant_blocks'), undefined);
        }
        assert.equal(small.root.getObjectByName('nightmart_rain'), undefined);
        assert.ok(full.root.getObjectByName('nightmart_rain').geometry.attributes.position.count >
            normal.root.getObjectByName('nightmart_rain').geometry.attributes.position.count);
        for (const scene of [full, normal, small]) {
            assert.equal(scene.id, 'nightmart');
            assert.equal(scene.isLight, false);
            assert.equal(scene.root.getObjectByName('nightmart_glass').material.depthWrite, false);
            assert.ok(scene.root.getObjectByName('nightmart_storefront_lights').material.emissiveIntensity > 0);
            const curb = scene.root.getObjectByName('nightmart_paving_slabs');
            const street = scene.root.getObjectByName('nightmart_wet_asphalt');
            assert.ok(curb.geometry.attributes.position.array[1] > street.geometry.attributes.position.array[1]);
            assert.ok(scene.root.getObjectByName('nightmart_glazed_bricks'));
        }
    } finally {
        for (const scene of [full, normal, small]) scene.dispose();
    }
});

test('箱庭 · 窗边灯口、盆栽和桌面共用一条垂线，标准与极致都不悬空', () => {
    for (const density of ['standard', 'ultra']) {
        const scene = buildNightmartScene({ density });
        try {
            const {root} = scene;
            root.updateMatrixWorld(true);
            const lamp = root.children.find(o => o.isPointLight && o.position.x < -3 && o.position.z < 1);
            assert.ok(lamp);
            // 沿花盆釉边向上检查灯罩，避开旋转面的中轴孔。
            const origin = lamp.position.clone().add(new THREE.Vector3(.073, 0, .026));
            const ray = new THREE.Raycaster(origin, new THREE.Vector3(0, 1, 0));
            const face = ray.intersectObject(root.getObjectByName('nightmart_lights'), false)[0];
            assert.ok(face && face.distance < .05);
            ray.ray.direction.y = -1;
            const plant = ray.intersectObject(root.getObjectByName('nightmart_enamel'), false);
            const wood = ray.intersectObject(root.getObjectByName('nightmart_wood'), false);
            assert.ok(plant.some(hit => hit.point.y > 1.04 && hit.point.y < 1.09));
            assert.ok(wood.some(hit => Math.abs(hit.point.y - .9495) < .001));
        } finally {
            scene.dispose();
        }
    }
});

test('箱庭 · 凌晨便利店：四镜叙事焦点在画面内且避开常规歌词位置', () => {
    const scene = buildNightmartScene({ density: 'standard' });
    try {
        const focus = [[0.047, 3.145, 3.289], [-3.121, 1.073, -0.344], [2.479, 1.226, -0.156], [-2.31, 1.58, 2.431]];
        assert.equal(scene.shots.length, focus.length);
        for (const [w, h] of [[1366, 768], [960, 540], [768, 576]]) {
            const camera = new THREE.PerspectiveCamera(scene.fov, w / h, 0.15, 160);
            camera.setViewOffset(w, h, -Math.round(w * 0.075), -Math.round(h * 0.045), w, h);
            scene.shots.forEach((shot, i) => {
                camera.position.fromArray(shot.pos);
                camera.lookAt(...shot.target);
                camera.updateMatrixWorld(true);
                const p = new THREE.Vector3(...focus[i]).project(camera);
                assert.ok(p.x > -0.94 && p.x < 0.94 && Math.abs(p.y) < 0.95 && Math.abs(p.z) < 1, '镜头 ' + i);
                assert.ok(p.x > -0.08 || p.y < 0.16, '焦点避开歌词区：' + i);
            });
        }
    } finally {
        scene.dispose();
    }
});

test('箱庭 · 凌晨便利店：全景保留屋顶和路缘，柜台镜头在橱窗内侧', () => {
    const scene = buildNightmartScene();
    try {
        const [wide, , counter] = scene.shots;
        const point = new THREE.Vector3();
        scene.root.updateMatrixWorld(true);
        for (const [w, h] of [[1280, 720], [960, 720]]) {
            const camera = new THREE.PerspectiveCamera(scene.fov, w / h, 0.15, 160);
            camera.zoom = Math.min(1, camera.aspect / scene.framingAspect);
            camera.position.fromArray(wide.pos);
            camera.lookAt(...wide.target);
            camera.updateMatrixWorld(true);
            for (const [dx, dy] of [[-0.075, -0.045], [0, -0.065], [0, 0]]) {
                camera.setViewOffset(w, h, Math.round(w * dx), Math.round(h * dy), w, h);
                for (const name of ['shell', 'wood', 'steel', 'enamel']) {
                    const mesh = scene.root.getObjectByName('nightmart_' + name);
                    const p = mesh.geometry.attributes.position;
                    for (let i = 0; i < p.count; i++) {
                        point.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld).project(camera);
                        if (Math.abs(point.x) > 1 || Math.abs(point.y) > 1) {
                            assert.fail(name + ' cropped at ' + point.toArray() + ' width ' + w);
                        }
                    }
                }
            }
        }
        // 无 DOM 环境不生成橱窗贴图，沿用 glazedOpening 的玻璃平面。
        const windowZ = 2.399;
        // 慢移最大前进 0.14 × 0.6 米，前窗内表面在 z=2.327。
        assert.ok(counter.pos[2] + .14 * .6 < 2.327 && counter.target[2] < windowZ);
    } finally {
        scene.dispose();
    }
});

test('箱庭 · 凌晨便利店：从两间店的门槛走到盲道，净空内没有货箱、立牌或设备', () => {
    // 包含肩宽与行李的通行体积。下沿避开脚垫、导轨和修理铺的单级台阶。
    const path = (left, right, front) => new THREE.Box3(
        new THREE.Vector3(left, 0.13, front), new THREE.Vector3(right, 2.08, 3.68)
    );
    const passages = [path(-1.94, -0.67, 1.68), path(4.24, 5.11, 1.82)];
    const tri = new THREE.Triangle();
    for (const density of ['standard', 'ultra']) {
        const scene = buildNightmartScene({ density });
        try {
            scene.root.updateMatrixWorld(true);
            scene.root.traverse(mesh => {
                if (!mesh.isMesh) return;
                const { index, attributes } = mesh.geometry;
                const p = attributes.position;
                for (let i = 0; i < index.count; i += 3) {
                    tri.a.fromBufferAttribute(p, index.getX(i)).applyMatrix4(mesh.matrixWorld);
                    tri.b.fromBufferAttribute(p, index.getX(i + 1)).applyMatrix4(mesh.matrixWorld);
                    tri.c.fromBufferAttribute(p, index.getX(i + 2)).applyMatrix4(mesh.matrixWorld);
                    if (tri.a.z < 1.68 && tri.b.z < 1.68 && tri.c.z < 1.68) continue;
                    for (const aisle of passages) {
                        if (aisle.intersectsTriangle(tri)) {
                            assert.fail(mesh.name + ' blocks entrance at ' + tri.a.toArray());
                        }
                    }
                }
            });
        } finally {
            scene.dispose();
        }
    }
});

test('箱庭 · 凌晨便利店：跳播、减少动态效果和预览不会累积雨丝或蒸汽', () => {
    const scene = buildNightmartScene();
    const preview = buildNightmartScene({ isPreview: true });
    try {
        const rain = scene.root.getObjectByName('nightmart_rain');
        const pos = rain.geometry.attributes.position;
        const wisp = scene.root.getObjectByName('nightmart_steam_0');
        const snap = (time, reducedMotion = false) => {
            scene.update({ time, reducedMotion });
            return [...wisp.position.toArray(), wisp.material.opacity, ...pos.array];
        };
        const reference = snap(9.75);
        assert.notDeepEqual(snap(0), reference);
        assert.deepEqual(snap(9.75), reference);
        assert.deepEqual(snap(NaN), snap(0));
        snap(1, true);
        assert.equal(rain.visible, false);
        assert.deepEqual(snap(900, true), snap(2, true));
        assert.deepEqual(snap(9.75), reference);
        assert.equal(pos, rain.geometry.attributes.position);
        assert.equal(rain.visible, true);
        const steam = preview.root.getObjectByName('nightmart_steam_0');
        const zero = steam.position.clone();
        preview.update({ time: 80 });
        assert.ok(steam.position.equals(zero));
    } finally {
        scene.dispose();
        preview.dispose();
    }
});

test('箱庭 · 凌晨便利店：取消挂载、重复卸载均只释放一次资源', () => {
    const scene = buildNightmartScene();
    const counts = new Map();
    const watch = x => {
        if (!x || counts.has(x)) return;
        counts.set(x, 0);
        x.addEventListener('dispose', () => counts.set(x, counts.get(x) + 1));
    };
    scene.root.traverse(o => {
        if (o.castShadow && o.shadow) {
            o.shadow.map = new THREE.WebGLRenderTarget(8, 8);
            watch(o.shadow.map);
        }
        if (o.isInstancedMesh) watch(o);
        watch(o.geometry);
        watch(o.material);
        watch(o.material?.map);
    });
    scene.dispose();
    scene.dispose();
    disposeObject3D(scene.root);
    scene.update({ time: 42 });
    scene.updateDiegetic({ title: '03:17', diegeticEnabled: true });
    assert.equal(scene.root.children.length, 0);
    assert.ok(counts.size > 0);
    for (const count of counts.values()) assert.equal(count, 1);
});
