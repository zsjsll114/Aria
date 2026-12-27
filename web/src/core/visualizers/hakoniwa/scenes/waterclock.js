/* 石窟水钟 · 山腹开半扇，铜漏定长夜。四个镜位依次读出岩涧全貌、
 * 接水浮子、三层漏壶与单向计时盘。预览和减弱动态模式固定在同一成景时刻。 */
import { THREE } from '../threeRef.js';
import { disposeObject3D } from '../engine.js';
import { finishWaterclock } from '../assets/waterclockCraft.js';
import { buildGrotto } from '../props/waterclockGrotto.js';
import { buildTimepiece } from '../props/waterclockMechanism.js';
import { buildWatercourse } from '../props/waterclockFlow.js';

export function buildWaterclockScene({ density = 'ultra', isPreview = false } = {}) {
    const ultra = !isPreview && density === 'ultra';
    const root = new THREE.Group();
    root.name = 'scene_hakoniwa_waterclock';
    buildGrotto(root, ultra);
    const mechanism = buildTimepiece(root, ultra, isPreview);
    const flow = buildWatercourse(root, mechanism, ultra);
    if (!isPreview) finishWaterclock(root, ultra);

    const key = new THREE.DirectionalLight(0xffecd7, isPreview ? 2.57 : 1.68);
    key.position.set(-5.9, 10.4, 7.18);
    key.castShadow = !isPreview;
    Object.assign(key.shadow.camera, { left: -7.3, right: 7.3, top: 9.9, bottom: -4.8, near: 0.5, far: 33 });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.bias = -0.00028;
    key.shadow.normalBias = 0.012;
    const rim = new THREE.DirectionalLight(0x5acde9, 1.56);
    rim.position.set(6, 9.3, -8);
    root.add(key, rim, new THREE.HemisphereLight(0x9ed9ed, 0x426075, isPreview ? 1.31 : 0.88));
    const lamp = new THREE.PointLight(0xff9b3a, 2.46, 3.3);
    lamp.position.set(-2.044, 2.88, -0.31);
    const pool = new THREE.PointLight(0x52e8e0, 2.38, 4.1);
    pool.position.set(0.86, 3.08, 1.09);
    root.add(lamp, pool);
    if (!isPreview) {
        const spring = new THREE.PointLight(0x5ee5fa, 2.22, 3.3);
        spring.position.set(3.31, 5.21, 0.29);
        const hollow = new THREE.PointLight(0x48e0de, 3.32, 4.9);
        hollow.position.set(-0.572, 0.698, 2.872);
        root.add(spring, hollow);
    }

    const motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    let disposed = false;
    function update(frame = {}) {
        if (disposed) return;
        const still = isPreview || frame.reducedMotion || motion?.matches;
        const t = still || !Number.isFinite(frame.time) ? 0 : Math.max(0, frame.time);
        const bass = still || !Number.isFinite(frame.audioBass) ? 0 : Math.min(1, Math.max(0, frame.audioBass));
        flow(t);
        pool.intensity = 2.38 + 0.29 * bass;
    }
    update();
    const bg = 0x0a1821;
    return {
        id: 'waterclock', root, isLight: false,
        bgColor: bg, fog: new THREE.Fog(bg, 29, 63), envMood: 'night', exposure: 1.09,
        defaultOutline: false, outlineOpts: { color: 0x101b20, opacity: 0.27, threshold: 38 },
        postFx: {
            aoStrength: 0.72, aoRadius: 0.41, aoBias: 0.015,
            bloomThreshold: 1.09, bloomStrength: 0.29, vignette: 0.39, warmth: 0.23,
        },
        fov: 26.3, orbitDist: 26.99, orbitHeight: 13.04, initialOrbitAngle: 1.89,
        shots: [
            { pos: [-8.77, 13.04, 25.81], target: isPreview ? [0.077, 3.52, 0.087] : [-0.906, 3.022, 0.087] },
            { pos: [4.708, 5.439, 6.069], target: [-0.305, 3.137, 1.024], macro: true },
            { pos: [2.18, 10.903, 18.842], target: [-0.347, 3.131, 0.812] },
            { pos: [2.558, 6.293, 8.846], target: [-0.773, 4.845, -0.336], macro: true },
        ],
        update,
        updateDiegetic(meta) {
            if (!disposed) mechanism.updatePlate?.(meta);
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            disposeObject3D(root);
            root.clear();
        },
    };
}
