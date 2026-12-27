/* CPU-only regressions for the rainy stop and midnight cutaway. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { THREE } from '../../web/src/core/visualizers/hakoniwa/threeRef.js';
import { disposeObject3D } from '../../web/src/core/visualizers/hakoniwa/engine.js';
import { CraftBatch, PrintSheet, pressedBox } from '../../web/src/core/visualizers/hakoniwa/props/nightstopSubwayCraft.js';
import { mountRainGlaze } from '../../web/src/core/visualizers/hakoniwa/props/nightstopRain.js';
import { roadsidePlanting } from '../../web/src/core/visualizers/hakoniwa/props/nightstopBotany.js';
import { addSubwayCoachFinish } from '../../web/src/core/visualizers/hakoniwa/props/subwayRollingStock.js';

function checkTriangles(g, budget) {
    const { position } = g.attributes;
    for (const attr of Object.values(g.attributes)) assert.ok(attr.array.every(Number.isFinite));
    assert.ok(g.index.count > 0 && g.index.count <= 3 * budget, '三角面超预算或没有表面');
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let i = 0; i < g.index.count; i += 3) {
        a.fromBufferAttribute(position, g.index.getX(i));
        b.fromBufferAttribute(position, g.index.getX(i + 1));
        c.fromBufferAttribute(position, g.index.getX(i + 2));
        assert.ok(b.sub(a).cross(c.sub(a)).lengthSq() > 1e-20, '三角面退化');
    }
}

test('箱庭 · 倒角保留窄板的外轮廓、独立材质组和连续单位法线', () => {
    const g = pressedBox(1.36, 0.064, 0.86, 0.024);
    checkTriangles(g, 108);
    g.computeBoundingBox();
    const dims = g.boundingBox.getSize(new THREE.Vector3()).toArray();
    for (const [i, value] of [1.36, 0.064, 0.86].entries()) assert.ok(Math.abs(dims[i] - value) < 1e-6);
    assert.deepEqual(g.groups.map(x => x.materialIndex), [0, 1, 2, 3, 4, 5]);
    assert.ok(g.attributes.uv.array.every(x => x >= 0 && x <= 1));
    const n = new THREE.Vector3();
    for (let i = 0; i < g.attributes.normal.count; i++) {
        n.fromBufferAttribute(g.attributes.normal, i);
        assert.ok(Math.abs(n.length() - 1) < 1e-6);
    }
});

test('箱庭 · 夜站花坛、秋梢和石垣常春藤合成一批，普通和超高均无退化面', () => {
    const house = new THREE.Group();
    house.position.set(-3, 0.14, 1);
    house.rotation.y = Math.PI / 2;
    for (const ultra of [false, true]) {
        const b = new CraftBatch();
        roadsidePlanting(b, { house }, ultra);
        const plants = b.surface('plants');
        checkTriangles(plants.geometry, ultra ? 12000 : 5500);
        assert.equal(plants.geometry.attributes.color.count, plants.geometry.attributes.position.count);
        disposeObject3D(plants);
    }
});

test('箱庭 · 换景回收方向光和聚光灯阴影，湿地贴图在预览与常规下均只释放一次', () => {
    for (const preview of [false, true]) {
        const wet = new THREE.Texture();
        let releases = 0;
        wet.addEventListener('dispose', () => releases++);
        const road = new THREE.Mesh(new THREE.PlaneGeometry(4, 10),
            new THREE.MeshStandardMaterial({ roughnessMap: wet }));
        const clock = mountRainGlaze(road);
        clock.value = 8.25;
        assert.equal(road.children[0].material.uniforms.uTime.value, 8.25);
        assert.equal(road.children[0].material.uniforms.uWet.value, wet);
        if (preview) {
            // The preview path replaces standard materials; Lambert omits roughnessMap.
            road.material.dispose();
            road.material = new THREE.MeshLambertMaterial();
        }
        const lights = [new THREE.DirectionalLight(), new THREE.SpotLight()];
        const counts = [0, 0];
        lights.forEach((light, i) => {
            light.shadow.map = new THREE.WebGLRenderTarget(16, 16);
            light.shadow.map.addEventListener('dispose', () => counts[i]++);
            road.add(light);
        });
        disposeObject3D(road);
        assert.equal(releases, 1);
        assert.deepEqual(counts, [1, 1]);
    }
});

test('箱庭 · 车厢压制件及车号限两次绘制，所有车门滑轨留空并共用切面', t => {
    // Only atlas painting needs a drawing context. Exercise the real baked UVs
    // and geometry in Node without a browser, fonts, or generated image files.
    t.mock.method(PrintSheet.prototype, 'design', () => {});
    const old = Object.getOwnPropertyDescriptor(globalThis, 'document');
    try {
        globalThis.document = { createElement: () => ({ getContext: () => null }) };
        for (const ultra of [false, true]) {
            const train = new THREE.Group();
            const cars = [2.94, -2.94, -8.82].slice(0, ultra ? 3 : 2).map((x, i) => {
                const car = new THREE.Group();
                car.position.x = x;
                car.userData.hvacX = i === 0 ? 0.78 : -0.58;
                train.add(car);
                return car;
            });
            const planes = [new THREE.Plane(new THREE.Vector3(1, 0, 0), 6.34),
                new THREE.Plane(new THREE.Vector3(-1, 0, 0), 6.34)];
            addSubwayCoachFinish(train, cars, planes, ultra);
            const meshes = train.children.filter(x => x.isMesh);
            assert.equal(meshes.length, 2);
            for (const mesh of meshes) {
                assert.equal(mesh.material.clippingPlanes, planes);
                checkTriangles(mesh.geometry, ultra ? 14000 : 6500);
                const p = mesh.geometry.attributes.position;
                for (let i = 0; i < p.count; i++) {
                    const y = p.getY(i), z = Math.abs(p.getZ(i));
                    if (y <= 1.18 || y >= 2.921 || z <= 1.276 || z >= 1.313) continue;
                    for (const car of cars) {
                        const dx = Math.abs(p.getX(i) - car.position.x);
                        assert.ok(Math.abs(dx - 1.26) >= 1, '车身压制件进入了滑门运动范围');
                    }
                }
            }
            const prints = train.getObjectByName('subway_car_numbers_and_maps');
            assert.ok(prints.geometry.attributes.uv.array.every(x => x > 0 && x < 1));
            disposeObject3D(train);
        }
    } finally {
        if (old) Object.defineProperty(globalThis, 'document', old);
        else delete globalThis.document;
    }
});
