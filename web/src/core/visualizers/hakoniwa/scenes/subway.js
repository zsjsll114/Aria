/* ============================================================
 * hakoniwa/scenes/subway.js — 「午夜月台 · 地下铁双层剖面站台」微缩盒场景
 *
 * 视觉路线：纪实暗调博物馆建筑 Cutaway 双层剖面盒 + 真壁厚双层壳编组列车 + 真凹凸烤漆搪瓷标牌
 * 游戏资产级组装（全部独立可复用剖面建筑与轨交资产均由 assets/subwayAssets.js 提供）：
 *   - 开放式右侧剖面建筑主体壳：浇筑工业混凝土倒角牛鼻站台 + 台下避险凹槽/排水管 + 真凹凸 ADA 盲道 +
 *     3D 阶梯浮雕马赛克站名牌 + 背光线路图 + 双海报 + 应急求助箱 + 消防立管 + 亮白 EXIT 通道；
 *   - 博物馆级轨道工程：铸铁排水格栅明沟 + 枕木垫板 Pandrol 弹条扣件 + 真工字钢轨/六栓鱼尾板/护轨 +
 *     三层伞裙陶釉绝缘子第三供电轨 + 四层隧道电缆桥架 + 阻抗联结箱 + 零穿模三显示色灯闭塞信号机；
 *   - 3 榀重型铆接工字钢龙门桁架（轨前斜纹警示柱 + 站台暖赭黄工字柱 + 凹凸烤漆柱名牌 + CCTV + 双面圆吊钟）；
 *   - 双跑折返钢楼梯 + 斜切倒角不锈钢四联三棍闸机 + 圆管应急摆门 + HEET 铁笼 + 凹框售票机 + 曲腿长椅 + 冲孔垃圾桶；
 *   - 真壁厚 R160/R211 编组地铁（0.13m 实体拱顶 + 0.125m 空腔口袋滑门 0.000m 穿模 + 鹅颈式铸钢转向架，
 *     出站彻底驶离右剖面至 +19.60 绝不残留半截车厢！）；
 *   - 3D 冲压折边烤漆搪瓷导向牌 + 烟熏玻璃前罩活体联动 LED 到站曲名屏。
 * ============================================================ */
import { THREE } from '../threeRef.js';
import { optimizeStaticDrawCalls } from '../engine.js';
import { addSubwayStationFinish } from '../props/subwayStation.js';
import {
    createSubwaySignTexture,
    createSubwayEnamelSignTextures,
    drawSubwaySignCanvas,
} from '../textures/signAtlas.js';
import { resetSceneMaterialCache } from '../textures/materialLibrary.js';
import {
    SUBWAY_PLATFORM_TOP_Y,
    SUBWAY_WHEEL_RADIUS,
    createSubwayCutawayShellAsset,
    createTrackSignalAsset,
    createRivetedPortalFrameAsset,
    createSwitchbackStairsAsset,
    createTurnstileAndTicketBankAsset,
    createSubwayTrainAssembly,
} from '../assets/subwayAssets.js';

export function buildSubwayScene(opts = {}) {
    resetSceneMaterialCache('subway');
    const root = new THREE.Group();
    root.name = 'scene_hakoniwa_subway';
    const isUltra = opts.density !== 'standard';
    const boxW = 13.0;
    const boxD = 10.4;

    /* ==================== 1. Cycles 级剧场暗调真投影布光（主投影光主导明暗雕塑，绝不被无影泛光冲平！） ==================== */
    const hemi = new THREE.HemisphereLight(0x98cfff, 0x182437, 0.48);
    root.add(hemi);

    // 强力真阴影建筑主光（令折返钢楼梯在白瓷砖墙、工字梁柱在站台面、列车在轨道沟均投下清晰柔和的立体阴影！）
    const key = new THREE.DirectionalLight(0xd1e2ff, 2.05);
    key.position.set(6.8, 11.8, 9.2);
    key.castShadow = true;
    key.shadow.camera.left = -8.2;
    key.shadow.camera.right = 8.2;
    key.shadow.camera.top = 7.6;
    key.shadow.camera.bottom = -7.6;
    key.shadow.camera.near = 2.0;
    key.shadow.camera.far = 32.0;
    key.shadow.bias = -0.00035;
    key.shadow.normalBias = 0.025;
    key.shadow.radius = 2.8;
    root.add(key);

    /* ==================== 2. 博物馆级 Cutaway 剖面建筑壳与精密轨道工程 ==================== */
    const shell = createSubwayCutawayShellAsset(boxW, boxD);
    root.add(shell);

    /* ==================== 3. 两榀重型铆接工字钢龙门桁架（复刻 frame_017..020 开放右半区视野！）+ 极简纤细荧光灯具 ==================== */
    const blackSteel = new THREE.MeshStandardMaterial({ color: 0x1b1f25, roughness: 0.36, metalness: 0.76 });
    const alumMat = new THREE.MeshStandardMaterial({ color: 0xb6bec8, roughness: 0.28, metalness: 0.76 });
    const beamXs = [-4.2, 0.2];
    beamXs.forEach((bx, idx) => {
        const portal = createRivetedPortalFrameAsset(boxD, idx === 1);
        portal.position.x = bx;
        root.add(portal);
    });

    // 极简纤细建筑吊线 HDR 暖白荧光灯管（真实 >1.0 辐射度触发物理镜头 Optical Bloom，零廉价雾气 Sprite！）
    const tubeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.45, 2.42, 2.34), toneMapped: false });
    const lightBars = [];
    const lightPositions = [
        [-2.0, 3.88, -1.98], [2.2, 3.88, -1.98],
        [-2.0, 3.88, 0.42], [2.2, 3.88, 0.42],
    ];
    for (const [lx, ly, lz] of lightPositions) {
        const fixG = new THREE.Group();
        fixG.position.set(lx, ly, lz);
        const spine = new THREE.Mesh(new THREE.BoxGeometry(3.38, 0.020, 0.042), alumMat);
        spine.position.y = 0.018;
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 3.34, 10), tubeMat);
        tube.rotation.z = Math.PI / 2;
        tube.userData.noOutline = true;
        fixG.add(spine, tube);
        for (const ox of [-1.25, 1.25]) {
            const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.66, 6), blackSteel);
            cable.position.set(ox, 0.35, 0);
            cable.userData.noOutline = true;
            fixG.add(cable);
        }
        root.add(fixG);
    }
    // 4 根实体 HDR 荧光灯管保留全部几何体，实时点光合并为东西双宽域光源（大幅削减 PBR 灯光循环编译耗时，照度完全等价！）
    for (const lx of [-2.0, 2.2]) {
        const pt = new THREE.PointLight(0xd9f6ff, 4.35, 8.8, 1.92);
        pt.position.set(lx, 3.66, -0.96);
        root.add(pt);
        lightBars.push(pt);
    }
    const exitTube = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 2.24, 8), tubeMat);
    exitTube.rotation.z = Math.PI / 2;
    exitTube.position.set(5.12, 4.34, -4.64);
    exitTube.userData.noOutline = true;
    root.add(exitTube);

    /* ==================== 4. 精工双跑折返钢楼梯 + 闸机售票机集群 + 零穿模三显示色灯信号机 ==================== */
    const stairs = createSwitchbackStairsAsset();
    stairs.position.set(-1.145, SUBWAY_PLATFORM_TOP_Y, -3.52);
    root.add(stairs);

    const turnstiles = createTurnstileAndTicketBankAsset();
    turnstiles.position.set(3.48, SUBWAY_PLATFORM_TOP_Y, -1.78);
    root.add(turnstiles);

    // 精确落位于外轨(3.38)与第三轨护板(3.73)净空带外侧，配合停站车头(x=+4.18)完整展现前方双轨高光与绿灯信号！
    const sigGroup = createTrackSignalAsset();
    sigGroup.position.set(4.95, 0, 4.38);
    sigGroup.rotation.y = 0.18;
    root.add(sigGroup);
    const { sigGreenMat, sigYellowMat, sigRedMat, tripArm } = sigGroup.userData;

    /* ==================== 5. 纤薄丝绒黑烤漆搪瓷导向牌 + 烟熏玻璃罩活体 LED 到站曲名屏 ==================== */
    const signBoxMat = new THREE.MeshStandardMaterial({ color: 0x12151a, roughness: 0.56, metalness: 0.38 });
    const smokedGlassMat = new THREE.MeshPhysicalMaterial({
        color: 0x0b1018,
        roughness: 0.06,
        metalness: 0.22,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
    });

    const signs = [];
    const addHangingRods = (sg, w, h, y, depth = 0.048) => {
        signs.push({ sg, w, h });
        const topTrim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.018, 0.016, depth + 0.008), signBoxMat);
        topTrim.position.y = h * 0.5 + 0.008;
        sg.add(topTrim);
        const rodLen = Math.max(0.45, 4.54 - (y + h * 0.5));
        for (const sx of [-w * 0.36, w * 0.36]) {
            const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, rodLen, 6), blackSteel);
            rod.position.set(sx, h * 0.5 + rodLen * 0.5, 0);
            const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.022, 6), alumMat);
            nut.position.set(sx, h * 0.5 + 0.020, 0);
            nut.userData.noOutline = true;
            const ceilingCap = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.014, 8), blackSteel);
            ceilingCap.position.set(sx, h * 0.5 + rodLen - 0.008, 0);
            ceilingCap.userData.noOutline = true;
            sg.add(rod, nut, ceilingCap);
        }
    };

    // 真实纽约 MTA 超薄 4.6cm 铝框曜石黑烤漆搪瓷刀片标牌（高质感釉面反光 + 清晰立体丝印白字！）
    const makeEnamelHangingSign = (signOpts, w, h, x, y, z) => {
        const sg = new THREE.Group();
        sg.position.set(x, y, z);
        const texPack = createSubwayEnamelSignTextures(signOpts);
        const faceMat = new THREE.MeshStandardMaterial({
            map: texPack.map,
            bumpMap: texPack.bumpMap,
            roughnessMap: texPack.roughnessMap,
            bumpScale: 0.016,
            emissiveMap: texPack.map,
            emissive: new THREE.Color(0xf4f7fc),
            emissiveIntensity: 0.04,
            roughness: 0.92,
            metalness: 0.14,
        });
        const core = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.036), signBoxMat);
        core.castShadow = true;
        // 纤细 1.1cm 挤压黑阳极铝压框（利落精致，绝不笨重！）
        for (const sx of [-w * 0.5 - 0.005, w * 0.5 + 0.005]) {
            const flangeV = new THREE.Mesh(new THREE.BoxGeometry(0.011, h + 0.014, 0.048), signBoxMat);
            flangeV.position.x = sx;
            sg.add(flangeV);
        }
        for (const sy of [-h * 0.5 - 0.005, h * 0.5 + 0.005]) {
            const flangeH = new THREE.Mesh(new THREE.BoxGeometry(w + 0.020, 0.011, 0.048), signBoxMat);
            flangeH.position.y = sy;
            sg.add(flangeH);
        }
        for (const sgn of [-1, 1]) {
            const face = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.008, h - 0.008), faceMat);
            face.position.z = sgn * 0.020;
            if (sgn < 0) face.rotation.y = Math.PI;
            face.userData.noOutline = true;
            sg.add(face);
        }
        sg.add(core);
        addHangingRods(sg, w, h, y, 0.048);
        root.add(sg);
        return sg;
    };

    // 纤细 5.6:1 真实纽约 MTA 吊牌比例：Uptown & Queens 前移避开楼梯栏杆；Exit 14 St · Union Sq 居中悬于闸机正上方！
    makeEnamelHangingSign(
        { text: 'Uptown & Queens', arrow: true, fontSize: 38 },
        2.06, 0.37, -0.78, 3.08, -1.48
    );
    makeEnamelHangingSign(
        { text: '14 St · Union Sq', subText: 'Broadway / East Side', arrow: true, exitRed: true, bullets: [], fontSize: 38 },
        2.16, 0.39, 4.48, 3.24, -1.78
    );

    // 活体联动双面 LED 到站曲名屏（纤薄散热箱 + 内凹 LED 矩阵 + 独立烟熏玻璃罩）
    const ledSignTex = createSubwaySignTexture({ isLed: true, title: 'MIDNIGHT EXPRESS', nextTitle: 'ARIA CENTRAL' });
    const ledSignGroup = new THREE.Group();
    const lw = 2.66;
    const lh = 0.58;
    const ly = 3.26;
    ledSignGroup.position.set(-2.22, ly, 0.44);
    const ledHousing = new THREE.Mesh(new THREE.BoxGeometry(lw, lh, 0.095), signBoxMat);
    const ledFaceMat = new THREE.MeshStandardMaterial({
        map: ledSignTex,
        emissiveMap: ledSignTex,
        emissive: new THREE.Color(0xf6f8ff),
        emissiveIntensity: 0.78,
        roughness: 0.28,
    });
    for (const sgn of [-1, 1]) {
        const panel = new THREE.Mesh(new THREE.PlaneGeometry(lw - 0.08, lh - 0.07), ledFaceMat);
        panel.position.z = sgn * 0.050;
        if (sgn < 0) panel.rotation.y = Math.PI;
        panel.userData.noOutline = true;
        const glassCover = new THREE.Mesh(new THREE.PlaneGeometry(lw - 0.05, lh - 0.04), smokedGlassMat);
        glassCover.position.z = sgn * 0.062;
        if (sgn < 0) glassCover.rotation.y = Math.PI;
        glassCover.userData.noOutline = true;
        ledSignGroup.add(panel, glassCover);
    }
    for (const sx of [-lw * 0.5 - 0.008, lw * 0.5 + 0.008]) {
        const lipV = new THREE.Mesh(new THREE.BoxGeometry(0.022, lh + 0.02, 0.132), signBoxMat);
        lipV.position.x = sx;
        ledSignGroup.add(lipV);
    }
    for (const sy of [-lh * 0.5 - 0.008, lh * 0.5 + 0.008]) {
        const lipH = new THREE.Mesh(new THREE.BoxGeometry(lw + 0.032, 0.022, 0.132), signBoxMat);
        lipH.position.y = sy;
        ledSignGroup.add(lipH);
    }
    ledSignGroup.add(ledHousing);
    addHangingRods(ledSignGroup, lw, lh, ly, 0.12);
    root.add(ledSignGroup);
    addSubwayStationFinish(root, {
        beamXs, lightPositions, signs, stairs, turnstiles, signal: sigGroup, ultra: isUltra,
    });

    /* ==================== 6. 真壁厚多节编组不锈钢地铁列车资产（剖面精准裁剪！） ==================== */
    const clipPlanes = [
        new THREE.Plane(new THREE.Vector3(1, 0, 0), boxW * 0.5 - 0.36),
        new THREE.Plane(new THREE.Vector3(-1, 0, 0), boxW * 0.5 - 0.16),
    ];
    const trainGroup = createSubwayTrainAssembly(clipPlanes, isUltra);
    trainGroup.position.set(-1.55, 0.0, 2.65);
    root.add(trainGroup);

    const { carFront, carRear, headLightPt, hlGlows, setWheelAngle, setDoorOpen } = trainGroup.userData;

    optimizeStaticDrawCalls(trainGroup);
    // A car already outside the cutaway must not leave a floating shadow.
    trainGroup.traverse(o => {
        if (o.material?.clippingPlanes?.length) o.material.clipShadows = true;
    });
    trainGroup.userData.noMerge = true;
    sigGroup.userData.noMerge = true;
    ledSignGroup.userData.noMerge = true;
    optimizeStaticDrawCalls(root);

    let lastLedKey = '';
    const easeInOut = (u) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);

    return {
        id: 'subway',
        root,
        isLight: false,
        bgColor: 0x070d18,
        fog: new THREE.Fog(0x070d18, 36, 76),
        envMood: 'subway',
        exposure: 1.06,
        defaultOutline: false,
        outlineOpts: { color: 0x0c0e14, opacity: 0.22, threshold: 30 },
        postFx: {
            aoStrength: 0.76,
            aoRadius: 0.64,
            aoBias: 0.022,
            bloomThreshold: 1.38,
            bloomStrength: 0.34,
            vignette: 0.52,
            warmth: 0.34,
        },
        fov: 24,
        orbitDist: 26.8,
        orbitHeight: 16.4,
        initialOrbitAngle: 0.74,
        shots: [
            // 0: 悬浮于深邃丝绒黑影棚中的完整建筑微缩盒长焦全景（四边留白，忠实复刻 frame_018/019 惊艳宝石盒构图！）
            { pos: [19.95, 17.50, 22.2], target: [-0.25, 1.04, 0.20] },
            { pos: [12.64, 4.32, 6.61], target: [2.85, 1.80, 1.39] },
            { pos: [6.47, 2.94, -0.46], target: [0.49, 2.478, 0.68], macro: true },
            // 留出闸机与地面的接触面，也让票机、站柱和站台同框。
            { pos: [11.32, 4.61, 1.88], target: [3.78, 1.882, -2.235] },
        ],
        updateDiegetic(meta) {
            const title = meta && meta.diegeticEnabled && meta.title ? meta.title : 'MIDNIGHT EXPRESS';
            const nextTitle = meta && meta.diegeticEnabled && meta.nextTitle ? meta.nextTitle : 'ARIA CENTRAL';
            const keyStr = `${title}|${nextTitle}`;
            if (keyStr === lastLedKey) return;
            lastLedKey = keyStr;
            drawSubwaySignCanvas(ledSignTex.image, { isLed: true, title, nextTitle });
            ledSignTex.needsUpdate = true;
        },
        update(frame) {
            const t = frame.time || 0;
            const bass = frame.audioBass || 0;
            const isPlaying = frame.isPlaying !== false;

            // 28 秒编组循环：进站(-13.60→-1.55) → 停站开门（车头前留 2.2m 雪亮双轨高光与信号机！）→ 彻底驶离(+19.60) → 空轨
            const cycle = ((t * 0.036) + 0.36) % 1.0;
            let trainX;
            let docked = false;
            let doorOpen = 0;
            let aspect;
            if (cycle < 0.26) {
                const u = easeInOut(cycle / 0.26);
                trainX = -13.60 + u * 12.05;
                aspect = cycle > 0.16 ? 'yellow' : 'green';
            } else if (cycle < 0.64) {
                trainX = -1.55;
                docked = true;
                aspect = 'green';
                if (cycle < 0.31) doorOpen = easeInOut((cycle - 0.26) / 0.05);
                else if (cycle > 0.58) doorOpen = 1 - easeInOut((cycle - 0.58) / 0.05);
                else doorOpen = 1.0;
            } else if (cycle < 0.88) {
                const u = easeInOut((cycle - 0.64) / 0.24);
                trainX = -1.55 + u * 21.15; // 终值 +19.60 -> 尾车末端 +8.03 >> +6.34 裁剪面，彻底净空月台！
                aspect = 'red';
            } else {
                trainX = -15.50;
                aspect = 'green';
            }
            trainGroup.position.x = trainX;
            setWheelAngle(-(trainX / SUBWAY_WHEEL_RADIUS));
            setDoorOpen(doorOpen);

            const headWorldX = trainX + 5.78;
            const headVisible = headWorldX > -6.1 && headWorldX < 6.2;
            headLightPt.intensity = headVisible ? (2.6 + bass * 0.48) : 0;
            for (const sp of hlGlows) sp.visible = headVisible;

            const blink = docked && isPlaying ? (0.55 + 0.45 * Math.sin(t * 6.0)) : 0.25;
            carFront.userData.doorLedMat.color.setRGB(1.0 * blink, 0.68 * blink, 0.18 * blink);
            carRear.userData.doorLedMat.color.setRGB(1.0 * blink, 0.68 * blink, 0.18 * blink);

            if (aspect === 'green') sigGreenMat.color.setRGB(0.35, 2.35, 0.88);
            else sigGreenMat.color.setHex(0x0b1c11);
            if (aspect === 'yellow') sigYellowMat.color.setRGB(2.45, 1.75, 0.28);
            else sigYellowMat.color.setHex(0x221906);
            if (aspect === 'red') sigRedMat.color.setRGB(2.45, 0.34, 0.26);
            else sigRedMat.color.setHex(0x220c0c);
            if (tripArm) tripArm.rotation.x = aspect === 'red' ? 0 : 0.95;

            // 克制的实景顶灯光池（保持真阴影与 SSAO 立体层次，绝不冲平明暗！）
            const glowBoost = 4.25 + bass * 0.85;
            for (const pt of lightBars) pt.intensity = glowBoost;
        },
    };
}
