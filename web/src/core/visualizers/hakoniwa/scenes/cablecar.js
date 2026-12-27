/* 箱庭 · 雪山缆车站。不加载外部模型、纹理、字体或用户媒体。
 * 独立物件按材质在建场时合批。所有 GPU 资源都挂在 root 下，统一由
 * HakoniwaEngine.unmountScene → disposeObject3D 回收。 */
import { THREE } from '../threeRef.js';
import { attachOutline } from '../engine.js';
import { buildAlpineStation } from '../props/cablecarStation.js';
import { buildSnowfield } from '../props/cablecarSnowfield.js';
import { buildCableway, placeCablecar } from '../props/cablecarRopeway.js';
import { buildGondola } from '../props/cablecarCabin.js';

// 细雪只掠过上站前方的低雪坡；不做全屏粒子层，不遮住左上方的歌词。
function spindrift(root) {
    const geometry = new THREE.BufferGeometry();
    const positions = new THREE.BufferAttribute(new Float32Array(54 * 3), 3);
    positions.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', positions);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(3.74, 2.25, 3.09), 2.95);
    const flakes = new THREE.Points(geometry, new THREE.PointsMaterial({
        color: 0xffffff, transparent: true, opacity: 0.76, depthWrite: false, size: 0.041,
    }));
    flakes.name = 'cablecar_spindrift';
    root.add(flakes);
    return t => {
        flakes.visible = t !== null;
        if (!flakes.visible) return;
        for (let i = 0; i < positions.count; i++) {
            const phase = (0.61803 * i + t * (0.132 + i % 5 * 0.013)) % 1;
            positions.setXYZ(i, 1.615 + 4.09 * ((i * 0.4142) % 1) + 0.147 * Math.sin(7 * i + phase * 5),
                3.52 - phase * 2.65, 2.884 + 0.326 * ((i * 0.1371) % 1));
        }
        positions.needsUpdate = true;
    };
}

export function buildCablecarScene({ density = 'ultra', isPreview = false } = {}) {
    const ultra = !isPreview && density === 'ultra';
    const root = new THREE.Group();
    root.name = 'scene_hakoniwa_cablecar';
    const sky = 0xa3d5f1;
    const sun = new THREE.DirectionalLight(0xffe5c2, 2.11);
    sun.position.set(-8, 14, 10);
    sun.castShadow = !isPreview;
    Object.assign(sun.shadow.camera, { left: -10, right: 10, bottom: -10, top: 10, near: 2, far: 42 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -0.00035;
    sun.shadow.normalBias = 0.013;
    const rim = new THREE.DirectionalLight(0xb6dbf6, 0.45);
    rim.position.set(9, 7, -6);
    root.add(sun, rim, new THREE.HemisphereLight(0xeaf8ff, 0x9bb3cb, 0.94));

    buildSnowfield(root, ultra);
    const updateDiegetic = buildAlpineStation(root, ultra, isPreview);
    const wheels = buildCableway(root, ultra);
    const { car, grip } = buildGondola(root, ultra);
    const drift = ultra ? spindrift(root) : null;

    // 只勾勒硬质构件，不在松枝、白雪、玻璃或轮缘上堆叠黑线。
    if (!isPreview) {
        for (const part of ['station', 'coachwork']) {
            attachOutline(root.getObjectByName('craft_cablecar_' + part), {
                color: 0x293d50, opacity: 0.24, threshold: 43,
            });
        }
    }
    const shots = [
        { pos: [-7.87, 11.38, 24.45], target: [0.32, 1.82, 0.01] }, // 全景：山脊与谷底双轨
        { pos: [-6.37, 7.16, 12.57], target: [1.39, 3.53, 0.52] }, // 顺索望向有灯光的钟楼
        { pos: [0, 0, 5.92], target: [0, 0, 1.90], macro: true }, // 随车：窗框、座椅与车外掠景
        { pos: [3.45, 9.10, 7.10], target: [4.68, 6.08, 1.12], macro: true }, // 回站：主动轮和站牌
    ];
    const motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    function update(frame) {
        const still = isPreview || motion?.matches || frame.reducedMotion;
        const t = still || !Number.isFinite(frame.time) ? 0 : Math.max(0, frame.time);
        placeCablecar(t, car, grip, wheels, shots[2]);
        if (drift) drift(still ? null : t);
    }
    update({ time: 0 });
    return {
        id: 'cablecar', root, shots, update, updateDiegetic,
        isLight: true, bgColor: sky, fog: new THREE.Fog(sky, 24, 49),
        envMood: 'day', exposure: 0.91, defaultOutline: true,
        fov: 30, orbitDist: 23.8, orbitHeight: 10.55, initialOrbitAngle: 1.924,
        postFx: {
            aoRadius: 0.42, aoBias: 0.016, aoStrength: 0.71, bloomStrength: 0.09,
            bloomThreshold: 1.61, vignette: 0.105, warmth: 0.08, saturation: 1.01, contrast: 1.06,
        },
    };
}
