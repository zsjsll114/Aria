import test from 'node:test';
import assert from 'node:assert/strict';
import { THREE } from '../../web/src/core/visualizers/hakoniwa/threeRef.js';
import { buildObservatoryScene } from '../../web/src/core/visualizers/hakoniwa/scenes/observatory.js';

test('箱庭观星台在歌词偏移下保留岩坡全景，转动的镜组不出框、不挡星图', () => {
    for (const density of ['standard', 'ultra']) {
        const scene = buildObservatoryScene({ density });
        const mount = scene.root.getObjectByName('observatory_equatorial');
        const camera = new THREE.PerspectiveCamera(scene.fov, 16 / 9, 0.15, 160);
        const point = new THREE.Vector3();
        function checkFrame(subject, shot) {
            camera.position.fromArray(shot.pos);
            camera.lookAt(...shot.target);
            camera.updateMatrixWorld(true);
            subject.traverse(mesh => {
                if (!mesh.isMesh) return;
                const pos = mesh.geometry.attributes.position;
                for (let i = 0; i < pos.count; i++) {
                    point.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).project(camera);
                    if (Math.max(Math.abs(point.x), Math.abs(point.y), Math.abs(point.z)) > 1) {
                        assert.fail(mesh.name + ' out of frame at ' + point.toArray());
                    }
                }
            });
        }
        try {
            for (const time of [0, 45, 135]) {
                scene.update({ time });
                scene.root.updateMatrixWorld(true);
                for (const [dx, dy] of [[0, 0], [-96, -32], [0, -47]]) {
                    camera.setViewOffset(1280, 720, dx, dy, 1280, 720);
                    if (!time) checkFrame(scene.root, scene.shots[0]);
                    checkFrame(mount, scene.shots[2]);
                }

                // The atlas is a browser-only canvas. Probe the printed disk in its tilted frame.
                const eye = new THREE.Vector3(...scene.shots[3].pos);
                const ray = new THREE.Raycaster();
                for (const x of [-0.32, 0, 0.32]) {
                    for (const y of [-0.32, 0, 0.32]) {
                        const dir = point.set(-0.86 + x, 2.31 + y, -1.65 - 0.1 * y).sub(eye);
                        ray.far = dir.length();
                        ray.set(eye, dir.normalize());
                        assert.equal(ray.intersectObject(mount).length, 0);
                    }
                }
            }
        } finally {
            scene.dispose();
        }
    }
});
