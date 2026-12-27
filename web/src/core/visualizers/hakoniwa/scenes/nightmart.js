/* 凌晨便利店 · 03:17
 * 从檐外的雨丝透过玻璃望向店内；在同一空间里依次看向门、窗边夜宵、关东煮与冷柜。
 * 全部陈设、店招和包装都是本地生成的几何与图案。 */
import {THREE} from '../threeRef.js';
import {disposeObject3D} from '../engine.js';
import {PrintSheet} from '../assets/nightmartPrint.js';
import {makeDistrictPrint} from '../assets/nightmartLocalPrint.js';
import {makeRetailPrint} from '../assets/nightmartPackaging.js';
import {martSurfaces} from '../assets/nightmartMasonry.js';
import {eveningLight} from '../assets/nightmartLight.js';
import {rainAtDoor} from '../assets/nightmartRain.js';
import {installFixtures} from '../props/nightmartFixtures.js';
import {buildShop, readingLamp} from '../props/nightmartShell.js';
import {buildBlock} from '../props/nightmartBlock.js';
import {buildStreet} from '../props/nightmartStreet.js';
import {buildWindowBar} from '../props/nightmartWindow.js';
import {stockMart} from '../props/nightmartStock.js';
import {buildCounter, steamTrails} from '../props/nightmartCounter.js';

function shopLights(root, preview) {
    const key = new THREE.DirectionalLight(0x89b6fc, preview ? 1.29 : 0.66);
    key.position.set(-5.2, 11, 8.4);
    key.castShadow = !preview;
    Object.assign(key.shadow.camera, {left: -8.03, right: 8.03, top: 8.65, bottom: -5.66, near: 1, far: 31});
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.bias = -0.00033;
    key.shadow.normalBias = 0.01;
    const rim = new THREE.DirectionalLight(0x779adb, 0.67);
    rim.position.set(-8.1, 5.88, -2.67);
    root.add(key, rim, new THREE.HemisphereLight(0xa3bad6, 0x425366, preview ? 1.08 : 0.53));
    for (const [x, y, z, color, power, distance] of [
        [2.155, 2.256, 0.22, 0xffd2a4, 5.92, 4.4],
        [readingLamp.x, readingLamp.y - 0.028, readingLamp.z, 0xffdc98, 0.69, 1.37],
        [-2.548, 2.13, -0.804, 0xffdeae, 3.41, 3.04],
        [-5.201, 4.047, 2.13, 0xffcc72, 10.4, 6.59],
        [5.691, 1.128, 2.96, 0x9edbff, 0.65, 1.39],
        [0.28, 2.663, 3.254, 0xffbd6c, 6.81, 5.72],
    ]) {
        const lamp = new THREE.PointLight(color, power, distance);
        lamp.position.set(x, y, z);
        root.add(lamp);
    }
}

export function buildNightmartScene({density = 'ultra', isPreview = false} = {}) {
    const ultra = !isPreview && density === 'ultra';
    const root = new THREE.Group();
    root.name = 'scene_hakoniwa_nightmart';
    const ink = new PrintSheet();
    const signage = makeDistrictPrint();
    const retail = makeRetailPrint();
    const surfaces = martSurfaces(root, ultra);
    let updateRadio;
    installFixtures(root, (buckets) => {
        updateRadio = buildShop(root, buckets, ink, signage.sheet, ultra);
        buildBlock(buckets, surfaces.masonry, signage.sheet, ultra);
        buildStreet(root,buckets, surfaces, signage.sheet, ultra, retail.sheet);
        stockMart(buckets, ink, signage.sheet, ultra, retail.sheet);
        buildCounter(buckets, ink, ultra, root);
        buildWindowBar(buckets, ink, ultra, retail.sheet);
    });
    ink.finish(root);
    signage.finish(root);
    retail.finish(root);
    surfaces.finish();
    shopLights(root, isPreview);
    eveningLight(root,ultra);
    const rain = rainAtDoor(root, ultra, isPreview);
    const steam = steamTrails(root, ultra ? 6 : 3);
    const motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    let disposed = false;
    function update(frame = {}) {
        if (disposed) return;
        const still = isPreview || motion?.matches || frame.reducedMotion;
        const t = still || !Number.isFinite(frame.time) ? 0 : Math.max(0, frame.time);
        steam(t);
        rain?.(t, still);
    }
    update();
    const bg = 0x17253a;
    return {
        id: 'nightmart',
        root,
        isLight: false,
        bgColor: bg,
        fog: new THREE.Fog(bg, 22, 53),
        envMood: 'night',
        exposure: isPreview ? 1.13 : 1.06,
        defaultOutline: false,
        outlineOpts: {color: 0x081526, opacity: 0.21, threshold: 38},
        postFx: {
            aoStrength: 0.78,
            aoRadius: 0.36,
            aoBias: 0.012,
            saturation: 1.04,
            bloomThreshold: 1.29,
            bloomStrength: 0.31,
            vignette: 0.36,
            warmth: 0.19,
        },
        framingAspect: 1.59,
        fov: 29.5,
        orbitDist: 26.5,
        orbitHeight: 8.7,
        initialOrbitAngle: 1.94,
        shots: [
            // 主舞台会向右偏移给歌词让位，兼顾 4:3；小预览单独构图。
            isPreview
                ? {pos: [-8.58, 7.63, 26.09], target: [-0.394, 3.258, 0.889]}
                : {pos: [-8.36, 7.22, 26.36], target: [-0.186, 2.932, 0.82]},
            {pos: [-0.74, 1.905, 0.78], target: [-3.11, 1.288, -0.304], macro: true},
            // 保留前窗厚度和慢移镜头的最大前移量。
            {pos: [3.117, 2.348, 2.231], target: [2.078, 1.435, -0.19], macro: true},
            {pos: [-5.314, 2.933, 15.698], target: [0.062, 1.913, 1.882], macro: true},
        ],
        update,
        updateDiegetic(meta) {
            if (!disposed) updateRadio?.(meta);
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            disposeObject3D(root);
            root.clear();
        },
    };
}
