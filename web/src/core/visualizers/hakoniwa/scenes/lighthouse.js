/* 海崖灯塔 · Cape 07
 * 同一座模型的四个镜位：外海、栈桥、菲涅耳灯室、值班屋。
 * 静态几何按材质一次成批；所有运动都由时间直接求值，允许倒带和静帧导出。 */
import { THREE } from '../threeRef.js';
import { disposeObject3D } from '../engine.js';
import { finishSaltwork } from '../assets/lighthouseCraft.js';
import { buildHeadland } from '../props/lighthouseTide.js';
import { buildLantern } from '../props/lighthouseLantern.js';
import { buildKeeper } from '../props/lighthouseKeeper.js';

export function buildLighthouseScene({ density = 'ultra', isPreview = false } = {}) {
    const ultra = !isPreview && density !== 'standard';
    const root = new THREE.Group();
    root.name = 'scene_hakoniwa_lighthouse';
    const tide = buildHeadland(root, ultra);
    const { carrier, beacon } = buildLantern(root, ultra);
    const { boat, updatePlate } = buildKeeper(root, ultra);
    if (!isPreview) finishSaltwork(root, ultra);
    const moon = new THREE.DirectionalLight(isPreview ? 0xbbe0ff : 0xa7d2ff, isPreview ? 2.65 : 1.79);
    moon.position.set(-6.2, 10.6, 5.17);
    moon.castShadow = !isPreview;
    Object.assign(moon.shadow.camera, { left: -6.5, right: 6.5, top: 8.21, bottom: -4.65, near: 0.5, far: 30 });
    moon.shadow.camera.updateProjectionMatrix();
    moon.shadow.bias = -0.00026;
    moon.shadow.normalBias = 0.014;
    const rim = new THREE.DirectionalLight(0x6cbbf3, 1.67);
    rim.position.set(4.8, 5.4, -9.19);
    root.add(moon, rim, new THREE.HemisphereLight(0x9cc6ff, 0x476787, isPreview ? 1.28 : 0.74));

    // Ink mode should draw the architectural edges but not every blade of
    // grass, prism or rivet. The dynamic pieces never enter an outline batch.
    for (const name of ['keeper_cottage', 'gallery', 'jointed_basalt']) {
        const part = root.getObjectByName('lighthouse_' + name);
        part.userData.noMerge = part.userData.noOutline = false;
    }

    let disposed = false;
    function update(frame = {}) {
        if (disposed) return;
        const t = Number.isFinite(frame.time) ? frame.time : 0;
        const bass = Number.isFinite(frame.audioBass) ? Math.min(1, Math.max(0, frame.audioBass)) : 0;
        tide.value = t;
        carrier.rotation.y = 0.196 + 0.451 * Math.sin(t * 0.219);
        beacon.intensity = 1.93 + 0.12 * bass;
        boat.position.y = 0.011 + 0.027 * Math.sin(t * 1.58);
        boat.rotation.x = 0.067 * Math.sin(t * 1.17);
        boat.rotation.z = 0.033 * Math.sin(t * 1.58 + 0.98);
    }
    update();

    return {
        id: 'lighthouse', root, isLight: false,
        bgColor: 0x0e2036, fog: new THREE.Fog(0x0e2036, 34, 76), envMood: 'night',
        exposure: 1.12, defaultOutline: false,
        outlineOpts: { color: 0x09121c, opacity: 0.21, threshold: 34 },
        postFx: {
            aoStrength: 0.64, aoRadius: 0.43, aoBias: 0.014,
            bloomThreshold: 1.03, bloomStrength: 0.42, vignette: 0.46, warmth: 0.55,
        },
        fov: 25.7, orbitDist: 27.69, orbitHeight: 12.38, initialOrbitAngle: 1.19,
        shots: [
            { pos: [10.642, 14.813, 25.83], target: [-0.45, 2.495, 0.12] },
            { pos: [5.11, 3.571, 11.422], target: [-2.052, 1.131, 1.724] },
            { pos: [5.425, 8.837, 4.052], target: [0.89, 7.255, -0.376], macro: true },
            { pos: [-6.02, 5.065, 6.685], target: [-2.424, 3.056, 0.097], macro: true },
        ],
        updateDiegetic(meta) {
            if (!disposed) updatePlate?.(meta);
        },
        update,
        dispose() {
            // Also support a scene built but superseded before mount. Clearing
            // the root leaves the engine's normal second traversal a no-op.
            if (disposed) return;
            disposed = true;
            disposeObject3D(root);
            root.clear();
        },
    };
}
