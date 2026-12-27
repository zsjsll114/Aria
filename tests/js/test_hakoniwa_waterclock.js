/* 石窟水钟 · 无 DOM、无用户媒体。直接验证装配与实际时序，而不是检查源码字符串。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { THREE } from '../../web/src/core/visualizers/hakoniwa/threeRef.js';
import { disposeObject3D } from '../../web/src/core/visualizers/hakoniwa/engine.js';
import { VESSELS } from '../../web/src/core/visualizers/hakoniwa/props/waterclockFlow.js';
import { buildWaterclockScene } from '../../web/src/core/visualizers/hakoniwa/scenes/waterclock.js';

const part = (s, name) => s.root.getObjectByName('waterclock_' + name);
const close = (a, b, tolerance = 1e-6) => {
    assert.ok(Number.isFinite(a) && Math.abs(a - b) <= tolerance, a + ' != ' + b);
};

function checkMeshes(scene) {
    const p = new THREE.Vector3(), u = p.clone(), v = p.clone();
    let meshes = 0, faces = 0;
    scene.root.updateMatrixWorld(true);
    scene.root.traverse(o => {
        assert.ok(o.matrixWorld.elements.every(Number.isFinite), o.name);
        if (!o.isMesh) return;
        meshes++;
        const { attributes, index } = o.geometry;
        const points = attributes.position;
        for (const value of Object.values(attributes)) {
            assert.equal(value.count, points.count, o.name);
            assert.ok(value.array.every(Number.isFinite), o.name);
        }
        assert.ok(index.count > 0 && index.count % 3 === 0);
        for (let i = 0; i < index.count; i += 3) {
            p.fromBufferAttribute(points, index.getX(i));
            u.fromBufferAttribute(points, index.getX(i + 1));
            v.fromBufferAttribute(points, index.getX(i + 2));
            const cross = u.sub(p).cross(v.sub(p));
            assert.ok(cross.lengthSq() > 1e-20, o.name + ': invalid face ' + i / 3);
            faces++;
        }
    });
    assert.ok(meshes <= 27, 'the drip chambers must be batched by finish');
    return faces;
}

test('箱庭水钟：低档与预览保留三层壶、钟面和水面，几何完整、纹理各自拥有', () => {
    const full = buildWaterclockScene();
    const standard = buildWaterclockScene({ density: 'standard' });
    const preview = buildWaterclockScene({ isPreview: true });
    try {
        const high = checkMeshes(full), low = checkMeshes(standard);
        assert.ok(low < 66000 && low < high && high < 110000);
        assert.equal(checkMeshes(preview), low);
        for (const name of ['karst', 'orrery', 'castings', 'masonry']) {
            const map = part(full, name).material.map;
            assert.ok(map && map.image.width > part(standard, name).material.map.image.width);
            assert.equal(part(preview, name).material.map, null);
        }
        assert.notEqual(part(standard, 'water_1').material, part(preview, 'water_1').material);
        assert.equal(part(standard, 'drop_1').geometry, part(standard, 'drop_3').geometry);
        assert.ok(!preview.root.children.some(o => o.isLight && o.castShadow));
    } finally {
        for (const s of [full, standard, preview]) s.dispose();
    }
});

test('箱庭水钟：每滴抬升齿条，虹吸时浮子下行、齿轮反转而指针止逆', () => {
    const s = buildWaterclockScene({ density: 'standard' });
    try {
        const rack = part(s, 'rack'), water = part(s, 'water_1'), pinion = part(s, 'pinion');
        const hand = part(s, 'hand'), siphon = part(s, 'siphon'), lower = part(s, 'water_2');
        // A drop hits at phase 0. The first regular impact follows the
        // fully composed initial frame by 0.23 periods.
        const seek = beat => s.update({ time: (beat - 3.77) * 1.08 });
        seek(3.998);
        const before = rack.position.y;
        const angle = hand.rotation.z;
        const bead = part(s, 'drop_1');
        close(bead.position.y, water.position.y, 0.033);
        seek(4.105);
        assert.ok(part(s, 'splash_1').visible);
        assert.ok(rack.position.y > before && rack.position.y < before + 0.042);
        seek(4.42);
        close(rack.position.y, before + 0.042);
        close(hand.rotation.z, angle - Math.PI / 20);
        seek(9.7);
        close(water.position.y, 2.8);
        close(pinion.rotation.z, -Math.PI / 2);
        assert.equal(siphon.visible, false);
        const full = hand.rotation.z;
        seek(10.87);
        assert.ok(siphon.visible);
        assert.ok(lower.position.y > 1.15);
        close(siphon.position.y - siphon.scale.y, lower.position.y);
        assert.ok(pinion.rotation.z > -Math.PI / 2 && pinion.rotation.z < 0);
        close(hand.rotation.z, full);
        seek(11.94);
        close(water.position.y, 2.38);
        close(hand.rotation.z, full);
        for (let i = 0; i <= 700; i++) {
            seek(12 + i / 50);
            close(rack.position.y, water.position.y);
            close(water.position.y - water.scale.y, 2.2);
            assert.ok(water.position.y >= 2.379 && water.position.y <= 2.801);
        }
    } finally {
        s.dispose();
    }
});

test('箱庭水钟：四个铜口的水滴逐渐挂满、收颈、加速，并以下缘触水', () => {
    const s = buildWaterclockScene({ density: 'standard' });
    try {
        for (const [i, { tip, delay }] of VESSELS.entries()) {
            const drop = part(s, 'drop_' + i), water = part(s, 'water_' + i);
            const splash = part(s, 'splash_' + i), weights = drop.material.uniforms.weights.value;
            const { strike, phase, approach } = water.material.uniforms;
            const seek = at => s.update({ time: (5 + delay + at - 3.77) * 1.08 });
            seek(0.09);
            const size = drop.scale.x;
            seek(0.36);
            assert.ok(drop.visible && drop.scale.x > size);
            close(drop.position.y + drop.scale.y, tip[1]);
            close(drop.position.x, water.position.x + strike.value.x);
            close(drop.position.z, water.position.z + strike.value.y);
            let pinched = false, rounded = false, old = drop.position.y;
            for (let tick = 37; tick <= 99; tick++) {
                seek(tick / 100);
                assert.ok(drop.visible && !splash.visible);
                assert.ok(drop.position.y <= old + 1e-7 && drop.position.y > water.position.y);
                assert.ok(drop.position.y + drop.scale.y <= tip[1] + 1e-6);
                close(weights.x + weights.y + weights.z, 1);
                if (weights.z > 0.9) pinched = true;
                if (pinched && weights.x > 0.78) rounded = true;
                old = drop.position.y;
            }
            assert.ok(pinched && rounded);
            seek(0.8);
            const a = drop.position.y;
            seek(0.89);
            const b = drop.position.y;
            seek(0.98);
            assert.ok(b - drop.position.y > a - b, 'must accelerate after release');
            seek(0.999999);
            close(drop.position.y, water.position.y, 0.00001);
            close(approach.value, 1);
            seek(1.012);
            assert.ok(drop.position.y < water.position.y && drop.position.y + drop.scale.y > water.position.y);
            assert.ok(splash.visible && drop.visible);
            seek(1.115);
            close(splash.position.y, water.position.y);
            close(splash.position.x, tip[0]);
            close(splash.position.z, tip[2]);
            close(phase.value, splash.material.uniforms.phase.value);
            assert.equal(drop.material.uniforms.weights.value, weights);
            assert.equal(part(s, 'splash_0').geometry, splash.geometry);
        }
    } finally {
        s.dispose();
    }
});

test('箱庭水钟：排水时不叠加假水珠，落点和水滴外缘都没有穿过铜件或山石', () => {
    const s = buildWaterclockScene({ density: 'standard' });
    try {
        const seek = beat => s.update({ time: (beat - 3.77) * 1.08 });
        for (const beat of [10.36, 10.48, 10.94, 11.43]) {
            seek(beat);
            assert.ok(part(s, 'siphon').visible);
            assert.equal(part(s, 'drop_2').visible, false);
            assert.equal(part(s, 'splash_2').visible, false);
            close(part(s, 'water_2').material.uniforms.approach.value, 0);
        }
        seek(12.12);
        s.root.updateMatrixWorld(true);
        const solids = s.root.children.filter(o => o.isMesh && !/_(?:water_|drop_|splash_|siphon)/.test(o.name));
        const down = new THREE.Vector3(0, -1, 0);
        for (const [i, { tip }] of VESSELS.entries()) {
            const level = part(s, 'water_' + i).position.y;
            for (let k = 0; k < 9; k++) {
                const r = k ? 0.09 : 0, a = k * Math.PI / 4;
                const origin = new THREE.Vector3(tip[0] + r * Math.cos(a), tip[1] - 0.01, tip[2] + r * Math.sin(a));
                const ray = new THREE.Raycaster(origin, down, 0, origin.y - level);
                assert.equal(ray.intersectObjects(solids, false).length, 0, 'blocked outlet ' + i);
            }
        }
    } finally {
        s.dispose();
    }
});

test('箱庭水钟：回跳、无效时间、预览与减少动态均可重复得到同一帧', () => {
    const s = buildWaterclockScene({ density: 'standard' });
    const preview = buildWaterclockScene({ isPreview: true });
    try {
        function pose(h, time, reducedMotion = false) {
            h.update({ time, reducedMotion, audioBass: 0.5 });
            h.root.updateMatrixWorld(true);
            return h.root.children.map(o => [o.visible, ...o.matrixWorld.elements,
                o.material?.uniforms?.time?.value, o.material?.uniforms?.phase?.value,
                o.material?.uniforms?.surge?.value, o.material?.uniforms?.approach?.value,
                o.material?.uniforms?.weights?.value.toArray(), o.isLight && o.intensity]);
        }
        const geo = part(s, 'drop_0').geometry;
        const material = part(s, 'water_1').material;
        const snapshot = pose(s, 7.705);
        assert.notDeepEqual(snapshot, pose(s, 83.5));
        assert.deepEqual(snapshot, pose(s, 7.705));
        assert.deepEqual(pose(s, Number.NaN), pose(s, 0));
        assert.deepEqual(pose(s, -3), pose(s, 0));
        assert.deepEqual(pose(s, 6, true), pose(s, 81, true));
        assert.deepEqual(pose(preview, 0), pose(preview, 93.61));
        assert.equal(part(s, 'drop_0').geometry, geo);
        assert.equal(part(s, 'water_1').material, material);
    } finally {
        s.dispose();
        preview.dispose();
    }
});

test('箱庭水钟：四机位的主体在歌词右方，三级落水与台阶未被山体穿模', () => {
    for (const density of ['standard', 'ultra']) {
        const s = buildWaterclockScene({ density });
        try {
            assert.equal(s.id, 'waterclock');
            assert.equal(s.isLight, false);
            assert.equal(s.shots.length, 4);
            s.root.updateMatrixWorld(true);
            const camera = new THREE.PerspectiveCamera(s.fov, 16 / 9, 0.15, 160);
            camera.setViewOffset(1280, 720, -96, -32, 1280, 720);
            const subjects = [[0.29, 4.79, -0.31], [-0.037, 2.63, 0.55], [0.66, 2.71, 1.19], [0.29, 4.79, 0.55]];
            for (const [i, shot] of s.shots.entries()) {
                camera.position.fromArray(shot.pos);
                camera.lookAt(...shot.target);
                camera.updateMatrixWorld(true);
                const q = new THREE.Vector3(...subjects[i]).project(camera);
                assert.ok(q.x > 0 && q.x < 0.95 && Math.abs(q.y) < 0.87, 'shot ' + i);
            }
            const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0);
            const solids = [part(s, 'karst'), part(s, 'moss')];
            // Orbiting behind the cutaway must not show rock through the
            // copper trim, or bury the valve under the back of the cliff.
            for (const surface of solids) {
                const p = surface.geometry.attributes.position;
                for (let i = 0; i < p.count; i++) {
                    if (p.getY(i) > 0.02) continue;
                    const r = Math.hypot(p.getX(i) / 6.14, p.getZ(i) / 4.06);
                    assert.ok(r < 0.99, surface.name + ': outside plinth');
                }
            }
            ray.set(new THREE.Vector3(0.774, 3.407, -8), new THREE.Vector3(0, 0, 1));
            const gallery = part(s, 'masonry');
            assert.equal(ray.intersectObjects([...solids, gallery])[0]?.object?.name, gallery.name);
            for (let i = 0; i < 4; i++) {
                const water = part(s, 'water_' + i);
                const { x, z } = part(s, 'drop_' + i).position;
                ray.set(new THREE.Vector3(x, water.position.y + 0.42, z), down);
                assert.equal(ray.intersectObjects([...solids, water])[0]?.object?.name, water.name);
            }
            for (let i = 0; i < 13; i++) {
                ray.set(new THREE.Vector3(-4.059 + i * 0.118, 0.523 + i * 0.16, 2.344 - i * 0.216), down);
                const hit = ray.intersectObjects(solids)[0];
                assert.ok(!hit || hit.distance > 0.31, density + ': blocked tread ' + i);
            }
        } finally {
            s.dispose();
        }
    }
});

test('箱庭水钟：重复卸载与过期更新只释放一次水滴共享资源和阴影', () => {
    const s = buildWaterclockScene();
    const releases = new Map();
    function watch(item) {
        if (!item || releases.has(item)) return;
        releases.set(item, 0);
        item.addEventListener('dispose', () => releases.set(item, releases.get(item) + 1));
    }
    s.root.traverse(o => {
        if (o.isLight && o.castShadow) {
            o.shadow.map = new THREE.WebGLRenderTarget(8, 8);
            watch(o.shadow.map);
        }
        watch(o.geometry);
        watch(o.material);
        watch(o.material?.map);
        watch(o.material?.bumpMap);
    });
    const rack = part(s, 'rack'), start = rack.position.y;
    s.dispose();
    s.update({ time: 4 });
    s.updateDiegetic({ title: 'After disposal', diegeticEnabled: true });
    s.dispose();
    disposeObject3D(s.root);
    assert.equal(rack.position.y, start);
    assert.equal(s.root.children.length, 0);
    assert.ok(releases.size >= 35);
    for (const [o, count] of releases) assert.equal(count, 1, o.name || o.type);
});
