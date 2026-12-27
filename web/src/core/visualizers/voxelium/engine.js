/* ============================================================
 * voxelium/engine.js — 「方庭 · Voxelium」玻璃生态龛 Three.js 光影、天气与过场引擎
 *
 * 核心能力：
 *   1. 复用箱庭 WebGL2 电影级四通道 HDR 后处理管线（SSAO + 双尺度 Optical Bloom + AgX）；
 *   2. 三形态微缩装帧：
 *        - glass（默认 · 玻璃生态龛）：胡桃木底座、黄铜浮雕铭牌与一体玻璃罩；
 *        - floating（悬浮区块）：纯粹悬浮在大气微光中的经典 MC 区块切面；
 *        - open（开放展台）：保留实木底座与铭牌，无玻璃罩；
 *   3. 动态天气粒子池（clear 浮尘 / rain 细雨 / snow 轻雪 / fireflies 萤火孢子 / embers 火星）
 *      与四套昼夜光影方案（day / sunset / night / underground）平滑插值；
 *   4. 三段式落龛过场动画（旧玻璃罩提起 → 区块微旋收束并扬起像素光尘 → 新区块弹性落龛封罩）；
 *   5. 360° 鼠标拖拽把玩 + 滚轮微距 + 乐段叙事运镜（全景 / 环绕 / 特写）。
 * ============================================================ */
import { BASE_HEIGHT, createGlassCover, createPlinth, scanGeometry, updateInscription } from './displayCase.js';
import { THREE } from '../hakoniwa/threeRef.js';
import { HakoniwaPostPipeline } from '../hakoniwa/postPipeline.js';
import { logCatch } from '../../../services/log.js';

const ENV_MAP_SPECS = {
    day: {
        top: 0x7bc2f8, horizon: 0xffeacc, ground: 0x6b6048,
        sunCol: 0xfff5d6, sunPos: [10, 12, 6], sunScale: 3.6,
        accentCol: 0xb6e2ff, accentPos: [-10, 7, 8],
    },
    sunset: {
        top: 0x302248, horizon: 0xff9b54, ground: 0x3b2620,
        sunCol: 0xffb866, sunPos: [12, 6.5, 5], sunScale: 4.0,
        accentCol: 0x869ce8, accentPos: [-10, 8, 8],
    },
    night: {
        top: 0x101c38, horizon: 0x2d4872, ground: 0x161b26,
        sunCol: 0xc2ddff, sunPos: [8, 12, 6], sunScale: 3.0,
        accentCol: 0xffa652, accentPos: [-6, 3.5, 7],
    },
    underground: {
        top: 0x1c1830, horizon: 0x362a52, ground: 0x1c1724,
        sunCol: 0xffbd6e, sunPos: [8, 9, 8], sunScale: 3.4,
        accentCol: 0xc882ff, accentPos: [-8, 6, 8],
    },
    nether: {
        top: 0x2b0b0e, horizon: 0x6e2318, ground: 0x260c0a,
        sunCol: 0xff8a3c, sunPos: [10, 8, 6], sunScale: 4.0,
        accentCol: 0x48d8e8, accentPos: [-8, 5, 8],
    },
    end: {
        top: 0x0b0518, horizon: 0x241340, ground: 0x120a24,
        sunCol: 0xffd28c, sunPos: [-10, 7, -8], sunScale: 4.2,
        accentCol: 0xc494ff, accentPos: [8, 7, 8],
    },
};

function _buildSingleEnvMap(pmrem, sp) {
    const envScene = new THREE.Scene();
    const domeMat = new THREE.ShaderMaterial({
        side: THREE.BackSide,
        uniforms: {
            uTop: { value: new THREE.Color(sp.top) },
            uHor: { value: new THREE.Color(sp.horizon) },
            uGnd: { value: new THREE.Color(sp.ground) },
        },
        vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: 'uniform vec3 uTop; uniform vec3 uHor; uniform vec3 uGnd; varying vec3 vD; void main(){ vec3 c = vD.y >= 0.0 ? mix(uHor, uTop, pow(vD.y, 0.55)) : mix(uHor, uGnd, pow(-vD.y, 0.6)); gl_FragColor = vec4(c, 1.0); }',
    });
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(20, 16, 12), domeMat));
    const sunDisk = new THREE.Mesh(
        new THREE.SphereGeometry(sp.sunScale, 12, 8),
        new THREE.MeshBasicMaterial({ color: sp.sunCol })
    );
    sunDisk.position.set(...sp.sunPos);
    envScene.add(sunDisk);
    const accDisk = new THREE.Mesh(
        new THREE.SphereGeometry(3.2, 10, 8),
        new THREE.MeshBasicMaterial({ color: sp.accentCol })
    );
    accDisk.position.set(...sp.accentPos);
    envScene.add(accDisk);
    const rt = pmrem.fromScene(envScene, 0.04);
    disposeObjectTree(envScene);
    return rt;
}

function clamp(v, a, b) {
    return Math.min(b, Math.max(a, v));
}

function lerp(a, b, t) {
    return a + (b - a) * t;
}

function easeOutCubic(t) {
    const u = 1 - clamp(t, 0, 1);
    return 1 - u * u * u;
}

function disposeObjectTree(root) {
    if (!root) return;
    root.traverse((obj) => {
        if (obj.geometry && typeof obj.geometry.dispose === 'function') {
            obj.geometry.dispose();
        }
        const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
        for (let i = 0; i < mats.length; i++) {
            const m = mats[i];
            if (!m) continue;
            // 不销毁共享的 blocks_atlas 纹理（由 atlasLoader 全局复用），仅释放场景独有 CanvasTexture
            if (m.userData?.ownMap && m.map?.dispose) m.map.dispose();
            if (typeof m.dispose === 'function') m.dispose();
        }
    });
}

function easeOutBack(t) {
    const x = clamp(t, 0, 1) - 1;
    const c1 = 1.15;
    const c3 = c1 + 1;
    return 1 + c3 * x * x * x + c1 * x * x;
}

function easeInCubic(t) {
    const x = clamp(t, 0, 1);
    return x * x * x;
}

const LIGHTING_PRESETS = Object.freeze({
    day: {
        bg: 0x8ad0f4,
        skyTop: 0x5caee8,
        skyHorizon: 0xf4ecd8,
        cloudColor: 0xffffff,
        cloudStrength: 0.52,
        fog: 0xd8ecf8,
        fogDensity: 0.0055,
        sunColor: 0xfff3d1,
        sunIntensity: 3.15,
        sunPos: [10.5, 11.5, 5.5],
        hemiSky: 0xdcf2ff,
        hemiGround: 0x646252,
        hemiIntensity: 0.72,
        fillColor: 0x82c6ff,
        fillIntensity: 0.78,
        fillPos: [-7.5, 6.2, 8.2],
        pointBoost: 0.52,
        bloomStrength: 0.16,
        aoStrength: 0.50,
        exposure: 1.06,
        isLight: true,
    },
    sunset: {
        bg: 0x262944,
        skyTop: 0x2a456b,
        skyHorizon: 0xe6967c,
        cloudColor: 0xffd8be,
        cloudStrength: 0.34,
        fog: 0x3b334c,
        fogDensity: 0.009,
        sunColor: 0xffc684,
        sunIntensity: 2.38,
        sunPos: [11.5, 6.8, 6.2],
        hemiSky: 0xd8a8c6,
        hemiGround: 0x423846,
        hemiIntensity: 0.76,
        fillColor: 0x8ecaff,
        fillIntensity: 1.02,
        fillPos: [-7.5, 5.8, 8.8],
        pointBoost: 1.12,
        bloomStrength: 0.28,
        aoStrength: 0.52,
        exposure: 1.06,
        isLight: false,
    },
    night: {
        bg: 0x0d182d,
        skyTop: 0x091326,
        skyHorizon: 0x1e3556,
        cloudColor: 0x7ea2d4,
        cloudStrength: 0.22,
        fog: 0x12213a,
        fogDensity: 0.010,
        sunColor: 0xadd2ff,
        sunIntensity: 1.48,
        sunPos: [8.5, 10.5, 6.5],
        hemiSky: 0x5c84be,
        hemiGround: 0x262e40,
        hemiIntensity: 0.68,
        fillColor: 0x82b2ec,
        fillIntensity: 0.74,
        fillPos: [-6.5, 6.5, 9.2],
        pointBoost: 1.42,
        bloomStrength: 0.30,
        aoStrength: 0.54,
        exposure: 1.06,
        isLight: false,
    },
    underground: {
        bg: 0x0f1320,
        skyTop: 0x162f46,
        skyHorizon: 0x1b1a30,
        cloudColor: 0x6278a4,
        cloudStrength: 0.0,
        fog: 0x121524,
        fogDensity: 0.0095,
        sunColor: 0xc4e4ff,
        sunIntensity: 1.58,
        sunPos: [7.5, 11.5, 8.5],
        hemiSky: 0x7c8cc0,
        hemiGround: 0x2e2842,
        hemiIntensity: 0.70,
        fillColor: 0xa496e6,
        fillIntensity: 0.88,
        fillPos: [-6.5, 6.0, 9.0],
        pointBoost: 1.24,
        bloomStrength: 0.26,
        aoStrength: 0.54,
        exposure: 1.07,
        isLight: false,
    },
    nether: {
        bg: 0x1e090c,
        skyTop: 0x24090d,
        skyHorizon: 0x5c1c16,
        cloudColor: 0xb84024,
        cloudStrength: 0.16,
        fog: 0x2c0e10,
        fogDensity: 0.011,
        sunColor: 0xff8c52,
        sunIntensity: 1.55,
        sunPos: [9.5, 9.5, 6.5],
        hemiSky: 0x9e4b3c,
        hemiGround: 0x321210,
        hemiIntensity: 0.76,
        fillColor: 0x7a96c8,
        fillIntensity: 0.62,
        fillPos: [-7.0, 5.5, 8.5],
        pointBoost: 1.38,
        bloomStrength: 0.34,
        aoStrength: 0.54,
        exposure: 1.08,
        isLight: false,
    },
    end: {
        bg: 0x05030d,
        skyTop: 0x05020e,
        skyHorizon: 0x140a24,
        cloudColor: 0x805ad5,
        cloudStrength: 0.0,
        fog: 0x080412,
        fogDensity: 0.0042,
        sunColor: 0xffe4be,
        sunIntensity: 1.92,
        sunPos: [-9.5, 8.5, -8.5],
        hemiSky: 0x9682c8,
        hemiGround: 0x221636,
        hemiIntensity: 0.72,
        fillColor: 0xb290f8,
        fillIntensity: 0.96,
        fillPos: [7.5, 6.8, 8.8],
        pointBoost: 1.32,
        bloomStrength: 0.36,
        aoStrength: 0.48,
        exposure: 1.08,
        isLight: false,
    },
});

export class VoxeliumEngine {
    constructor(canvas, opts = {}) {
        this.canvas = canvas;
        this.isPreview = Boolean(opts.isPreview);
        this.qualityTier = this.isPreview ? 'medium' : (opts.qualityTier || 'high');
        this.frameMode = opts.frameMode || 'glass';
        this.cameraMode = opts.cameraMode || 'narrative';
        this.lyricPosition = 'top-left';
        this.transitionStyle = opts.transitionStyle || 'lift';
        this.reducedMotion = Boolean(opts.reducedMotion);
        this.transparentBg = Boolean(opts.transparentBg);

        this.renderer = null;
        this.scene = null;
        this.camera = null;
        this.post = null;

        this._plinthGroup = null;
        this._glassGroup = null;
        this._skyDome = null;
        this._skyDomeMat = null;
        this._godRaysGroup = null;
        this._godRayMats = [];
        this._scanRing = null;
        this._scanRingMat = null;
        this._pmrem = null;
        this._envMaps = {};
        this._activeEnvKey = '';
        this._wetnessCur = 0;
        this._plaqueCanvas = null;
        this._plaqueCtx = null;
        this._inscriptionKey = null;

        this._dioramaRoot = null;
        this._activeSceneObj = null; // { group, lights, actors, cameras, meta, update }
        this._pendingSceneObj = null;

        // 过场动画状态机（'idle' | 'out' | 'in'）
        this._transition = {
            phase: 'idle',
            t: 0,
            outDur: 0.28,
            inDur: 0.48,
            expMul: 1.0,
            zoomBoost: 1.0,
            onSwap: null,
        };
        this._transSparks = null;

        // 动态光照与天气
        this._sunLight = null;
        this._hemiLight = null;
        this._fillLight = null;
        this._curLightState = null;
        this._targetLightKey = 'sunset';
        this._curBgColor = new THREE.Color(0x1c1524);
        this._weatherMode = 'clear';
        this._weatherPoints = null;
        this._rainLines = null;
        this._rainData = null;
        this._weatherVel = null;
        this._weatherSeed = null;
        this._moteTex = null;

        // 零每帧 GC 复用的临时向量/色彩 + 按需阴影刷新计数
        this._tmpColor = new THREE.Color();
        this._tmpVec3 = new THREE.Vector3();
        this._tmpVec3B = new THREE.Vector3();
        this._tmpSunView = new THREE.Vector3();
        this._shadowsDirty = true;

        // 运镜与拖拽
        this._shotIndex = 0;
        this._orbitYaw = 0;
        this._orbitPitch = 0;
        this._zoomFactor = 1.0;
        this._dragging = false;
        this._camPosCur = new THREE.Vector3(9.3, 6.2, 10.9);
        this._camLookCur = new THREE.Vector3(-0.92, 1.38, 0.84);
        this._elapsed = 0;
        this._disposed = false;
    }

    init(width, height) {
        const w = Math.max(1, Math.round(width || 1280));
        const h = Math.max(1, Math.round(height || 720));

        this.renderer = new THREE.WebGLRenderer({
            canvas: this.canvas,
            antialias: this.isPreview || this.transparentBg || this.qualityTier !== 'high',
            alpha: true,
            powerPreference: 'high-performance',
            preserveDrawingBuffer: true,
        });
        const maxDpr = this._getMaxDpr();
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
        this.renderer.setSize(w, h, false);
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.05;
        this.renderer.shadowMap.enabled = this.qualityTier !== 'low';
        this.renderer.shadowMap.type = THREE.PCFShadowMap;
        // 静态体素架构阴影按需烘焙（切景/昼夜变化时单次更新），彻底避免每 6 帧 10Hz 阴影频闪与 GPU 浪费
        this.renderer.shadowMap.autoUpdate = false;
        // 与箱庭保持一致：关闭运行期同步 getProgramInfoLog 阻塞（消除切入方庭 2.8s 主线程冻结）
        this.renderer.debug.checkShaderErrors = false;

        this.scene = new THREE.Scene();
        this.scene.fog = new THREE.FogExp2(0x1c1524, 0.014);

        this._stageWidth = w;
        this.camera = new THREE.PerspectiveCamera(34, w / h, 0.2, 80);
        this.camera.position.copy(this._camPosCur);
        this.camera.lookAt(this._camLookCur);
        if (this._skyDome) {
            this._skyDome.position.copy(this.camera.position);
        }

        this._buildBaseLighting();
        this._buildEnvMaps();
        this._buildSkyDome();
        this._buildTerrariumFrame();
        this._buildScanRing();
        if (!this.isPreview) this._buildGodRays();
        this._buildWeatherPool();
        this._buildTransitionSparks();

        this._dioramaRoot = new THREE.Group();
        this._dioramaRoot.name = 'voxelium_diorama_root';
        this.scene.add(this._dioramaRoot);

        // 主舞台启用四通道 HDR 后处理管线（SSAO + 双尺度 Bloom + FXAA 3.11 + AgX）；
        // 保持 samples=0（与箱庭一致，靠内置 FXAA 抗锯齿），彻底规避 Windows D3D11 WebGL2
        // 下 HalfFloat + DepthTexture + MSAA resolve 导致的画面持续闪烁！
        if (!this.isPreview && this.qualityTier !== 'low') {
            try {
                this.post = new HakoniwaPostPipeline(this.renderer, 0);
            } catch (e) {
                logCatch('voxelium.post', e);
                this.post = null;
            }
        }

        this.applyLighting('sunset', true);
        this.setFrameMode(this.frameMode);
        this.setTransparentBg(this.transparentBg);
    }

    markShadowsDirty() {
        this._shadowsDirty = true;
    }

    _buildBaseLighting() {
        this._hemiLight = new THREE.HemisphereLight(0xdff1ff, 0x3b2c2a, 0.85);
        this.scene.add(this._hemiLight);

        this._sunLight = new THREE.DirectionalLight(0xffa65c, 2.25);
        this._sunLight.position.set(11.5, 6.2, 6.8);
        this._sunLight.castShadow = this.qualityTier !== 'low';
        const shadowSize = this.qualityTier === 'high' ? 2048 : 1024;
        this._sunLight.shadow.mapSize.set(shadowSize, shadowSize);
        this._sunLight.shadow.camera.near = 1;
        this._sunLight.shadow.camera.far = 34;
        const d = 4.4;
        this._sunLight.shadow.camera.left = -d;
        this._sunLight.shadow.camera.right = d;
        this._sunLight.shadow.camera.top = d;
        this._sunLight.shadow.camera.bottom = -d;
        this._sunLight.shadow.bias = -0.00045;
        this._sunLight.shadow.normalBias = 0.025;
        this.scene.add(this._sunLight);

        this._fillLight = new THREE.DirectionalLight(0x8ea4df, 0.58);
        this._fillLight.position.set(-7.5, 6.2, 8.6);
        this.scene.add(this._fillLight);
    }

    /**
     * 程序化烘焙高光影 IBL 环境反射立方体贴图（PMREMGenerator，按照明方案懒烘焙）：
     */
    _buildEnvMaps() {
        try {
            this._pmrem = new THREE.PMREMGenerator(this.renderer);
            this._pmrem.compileEquirectangularShader();
            this._ensureEnvMap(this._targetLightKey || 'sunset');
        } catch (e) {
            logCatch('voxelium.ibl', e);
            this._envMaps = {};
        }
    }

    _ensureEnvMap(key) {
        if (!this._pmrem) return null;
        const specKey = ENV_MAP_SPECS[key] ? key : 'sunset';
        if (this._envMaps[specKey]) return this._envMaps[specKey];
        try {
            const rt = _buildSingleEnvMap(this._pmrem, ENV_MAP_SPECS[specKey]);
            this._envMaps[specKey] = rt;
            return rt;
        } catch (e) {
            logCatch('voxelium.ibl', e);
            return null;
        }
    }

    /** 柔和体积丁达尔光束（BSL/Complementary 风格晴日晨光/暮霞斜光束，严格约束在生态龛内） */
    _buildGodRays() {
        if (this.qualityTier === 'low') return;
        this._godRaysGroup = new THREE.Group();
        this._godRaysGroup.name = 'voxelium_god_rays';

        const configs = [
            { pos: [-0.35, 2.35, -0.25], w: 1.45, h: 3.25, rotZ: -0.44, rotY: 0.42, phase: 0.0 },
            { pos: [0.65, 2.25, 0.25], w: 1.25, h: 3.10, rotZ: -0.42, rotY: 0.48, phase: 1.9 },
            { pos: [-0.85, 2.10, 0.55], w: 1.05, h: 2.85, rotZ: -0.46, rotY: 0.36, phase: 3.6 },
        ];

        for (const cfg of configs) {
            const mat = new THREE.ShaderMaterial({
                transparent: true,
                depthWrite: false,
                side: THREE.DoubleSide,
                blending: THREE.AdditiveBlending,
                uniforms: {
                    uColor: { value: new THREE.Color(0xffe0a0) },
                    uOpacity: { value: 0.075 },
                },
                vertexShader: /* glsl */ `
                    varying vec2 vUv;
                    void main() {
                        vUv = uv;
                        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                    }
                `,
                fragmentShader: /* glsl */ `
                    uniform vec3 uColor;
                    uniform float uOpacity;
                    varying vec2 vUv;
                    void main() {
                        float horiz = sin(vUv.x * 3.14159265);
                        horiz = horiz * horiz;
                        float vert = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.12, vUv.y);
                        float a = horiz * vert * uOpacity;
                        gl_FragColor = vec4(uColor, a);
                    }
                `,
            });
            const plane = new THREE.Mesh(new THREE.PlaneGeometry(cfg.w, cfg.h), mat);
            plane.position.set(...cfg.pos);
            plane.rotation.set(0, cfg.rotY, cfg.rotZ);
            plane.renderOrder = 7;
            this._godRaysGroup.add(plane);
            this._godRayMats.push({ mat, phase: cfg.phase, baseX: cfg.pos[0], mesh: plane });
        }

        this.scene.add(this._godRaysGroup);
    }

    /** 清新大气渐变 + 柔软流云天幕 + 末地主岛专属广义相对论引力透镜黑洞背景（真实吸积盘/光子环/爱因斯坦弯折光晕） */
    _buildSkyDome() {
        this._skyDomeMat = new THREE.ShaderMaterial({
            side: THREE.BackSide,
            depthWrite: false,
            fog: false,
            uniforms: {
                uTop: { value: new THREE.Color(0x2a456b) },
                uHorizon: { value: new THREE.Color(0xe6967c) },
                uCloudColor: { value: new THREE.Color(0xffffff) },
                uCloudStrength: { value: 0.42 },
                uTime: { value: 0 },
                uBlackHole: { value: 0.0 },
                uEndStars: { value: 0.0 },
                uBhSky: { value: new THREE.Vector4(0, 0, -1, 1) },
            },
            vertexShader: /* glsl */ `
                varying vec3 vLocalDir;
                varying vec3 vWorldPos;
                void main() {
                    vLocalDir = normalize(position);
                    vec4 wp = modelMatrix * vec4(position, 1.0);
                    vWorldPos = wp.xyz;
                    gl_Position = projectionMatrix * viewMatrix * wp;
                }
            `,
            fragmentShader: /* glsl */ `
                uniform vec3 uTop;
                uniform vec3 uHorizon;
                uniform vec3 uCloudColor;
                uniform float uCloudStrength;
                uniform float uTime;
                uniform float uBlackHole;
                uniform float uEndStars;
                uniform vec4 uBhSky;
                varying vec3 vLocalDir;
                varying vec3 vWorldPos;

                float hash21(vec2 p) {
                    p = fract(p * vec2(127.1, 311.7));
                    p += dot(p, p + 34.5);
                    return fract(p.x * p.y);
                }
                float noise2(vec2 p) {
                    vec2 i = floor(p);
                    vec2 f = fract(p);
                    f = f * f * (3.0 - 2.0 * f);
                    return mix(
                        mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
                        mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
                        f.y
                    );
                }
                float fbm(vec2 p) {
                    float a = 0.55;
                    float s = 0.0;
                    for (int i = 0; i < 4; i++) {
                        s += a * noise2(p);
                        p = p * 2.08 + vec2(13.7, 7.9);
                        a *= 0.48;
                    }
                    return s;
                }
                // 非周期的整型散列。旧浮点散列的小数乘数在整数网格上每十格重复。
                vec3 starSeed(ivec2 cell, uint salt) {
                    uvec3 h = uvec3(cell, salt) * 1664525u + 1013904223u;
                    h += h.yzx * h.zxy;
                    h ^= h >> 16u;
                    h += h.yzx * h.zxy;
                    return vec3(h) * (1.0 / 4294967296.0);
                }
                vec3 starLayer(vec2 sky, float count, float chance, float radius, uint salt) {
                    vec2 p = sky * count;
                    ivec2 cell = ivec2(floor(p));
                    cell.x = int(mod(float(cell.x), count));
                    vec3 seed = starSeed(cell, salt);
                    if (seed.z > chance) return vec3(0.0);
                    float power = 1.0 - seed.z / chance;
                    float d = length(fract(p) - (0.18 + seed.xy * 0.64));
                    float r = radius * (0.45 + 0.55 * power);
                    float core = 1.0 - smoothstep(0.0, r, d);
                    float halo = 1.0 - smoothstep(0.0, 0.18, d);
                    vec3 tint = mix(vec3(0.55, 0.71, 1.0), vec3(1.0, 0.84, 0.64), seed.y);
                    return tint * (core + 0.10 * halo * halo) * power * power;
                }
                vec3 sampleCosmicStars(vec3 rd) {
                    vec3 n = normalize(rd);
                    vec2 sky = vec2(atan(n.z, n.x), asin(clamp(n.y, -1.0, 1.0))) / 6.2831853;
                    vec2 cloud = vec2(n.x - 0.68 * n.z, n.y + 0.34 * n.z);
                    float neb = fbm(cloud * 3.9 + vec2(0.0, 1.4));
                    float neb2 = fbm(cloud * 8.7 - vec2(2.3, 0.9));
                    float band = n.y * 2.2 + n.x * 0.55 - 0.15;
                    float dust = clamp(neb * neb2 * 1.55, 0.0, 1.0) * exp(-band * band);
                    vec3 nebCol = mix(vec3(0.016, 0.006, 0.041), vec3(0.11, 0.042, 0.20), dust);
                    vec3 stars = starLayer(sky, 390.0, 0.055, 0.105, 173u) * 1.65;
                    stars += starLayer(sky, 935.0, 0.046 + dust * 0.12, 0.138, 311u) * 0.82;
                    stars += starLayer(sky, 2143.0, 0.02 + dust * 0.18, 0.17, 587u) * 0.39;
                    return vec3(0.008, 0.004, 0.018) + nebCol + stars;
                }

                // 将固定天球方向投到当前相机，转到背面时不再绘制吸积盘。
                vec3 renderBlackHoleSky(vec3 rayDir) {
                    vec3 cameraRay = mat3(viewMatrix) * rayDir;
                    vec3 center = mat3(viewMatrix) * uBhSky.xyz;
                    if (center.z >= -0.1) return sampleCosmicStars(rayDir);
                    vec2 xy = (cameraRay.xy / -cameraRay.z - center.xy / -center.z) * uBhSky.w;
                    float fieldW = 1.0 - smoothstep(0.59, 0.93, length(xy));
                    if (fieldW <= 0.0) return sampleCosmicStars(rayDir);
                    vec3 rd = normalize(vec3(xy, 1.0));

                    // 略低于盘面观察，让前盘横贯视界，远侧盘面经偏折在上下方形成弧线。
                    vec3 diskN = normalize(vec3(-0.13, 0.99, -0.095));
                    vec3 diskT = normalize(cross(diskN, vec3(0.0, 0.0, 1.0)));
                    vec3 diskB = cross(diskN, diskT);

                    vec3 pos = vec3(0.0, 0.0, -29.0);
                    vec3 vel = rd;
                    vec3 hVec = cross(pos, vel);
                    float h2 = dot(hVec, hVec);

                    vec3 accCol = vec3(0.0);
                    float captured = 0.0;
                    float minR = 100.0;

                    for (int i = 0; i < 52; i++) {
                        float r2 = dot(pos, pos);
                        float r = sqrt(r2);
                        minR = min(minR, r);
                        if (r < 1.01) {
                            captured = 1.0;
                            break;
                        }
                        if (r > 38.0 && dot(pos, vel) > 0.0) break;

                        // 从 29 个半径外出发。旧上限 0.54 在 52 步内甚至无法抵达近心点。
                        float dt = clamp(0.135 * r, 0.046, 2.5);
                        vec3 prevPos = pos;
                        vec3 accel = -1.5 * h2 * pos / max(r2 * r2 * r, 0.001);
                        vel = normalize(vel + accel * dt);
                        pos += vel * dt;

                        // 检测光线穿越吸积盘赤道面（前盘直达 + 后盘经引力弯折形成的上下爱因斯坦双拱！）
                        float d0 = dot(prevPos, diskN);
                        float d1 = dot(pos, diskN);
                        if (d0 * d1 <= 0.0) {
                            float f = abs(d0) / max(abs(d0 - d1), 1e-5);
                            vec3 hit = mix(prevPos, pos, f);
                            float rad = length(hit);
                            if (rad > 1.65 && rad < 14.0) {
                                vec2 plane = vec2(dot(hit, diskT), dot(hit, diskB)) / rad;
                                // 内圈转动更快。用周期坐标驱动湍流，避免极角接缝。
                                float spin = uTime * 1.8 / pow(rad, 1.35) + 4.5 / rad;
                                vec2 flow = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * plane;
                                float eddy = fbm(flow * 3.2 + vec2(rad * 1.7, 0.0));
                                float stream = noise2(flow * 6.0 + vec2(0.0, rad * 5.0 + 1.5 * eddy));
                                float filament = 0.5 + 0.5 * sin(9.3 * rad + 7.0 * eddy + 0.9 * stream);
                                float density = (0.15 + 0.58 * stream + 0.48 * filament * filament) *
                                    smoothstep(1.65, 2.25, rad) * (1.0 - smoothstep(7.0, 14.0, rad));

                                vec3 tangentDir = normalize(cross(diskN, hit));
                                float doppler = dot(tangentDir, rd);
                                float beam = pow(1.0 + 0.38 * doppler, 1.8);
                                vec3 hot = vec3(1.84, 1.36, 0.78);
                                vec3 amber = vec3(1.4, 0.49, 0.115);
                                vec3 diskCol = mix(hot, amber, smoothstep(2.2, 8.8, rad));
                                diskCol = mix(diskCol, vec3(0.72, 0.105, 0.026), smoothstep(8.8, 14.0, rad));
                                // 前盘和引力弯折后的盘像叠加时，保留亮暗相间的气流。
                                float transmission = 1.0 / (1.0 + 1.4 * accCol.r);
                                accCol += diskCol * density * beam * transmission * 0.84;
                            }
                        }
                    }

                    // 极细发丝级临界光子环（严格限制在未落入视界的光线上，宽度缩至 1/3、杜绝泛白溢出染灰黑洞中心！）
                    float notCap = 1.0 - captured;
                    float razorRing = exp(-pow(abs(minR - 1.505) * 38.0, 2.0)) * notCap;
                    accCol += vec3(1.58, 1.24, 0.82) * razorRing * 0.88;

                    // 极克制远场暖紫散射（严格仅存在于 minR > 2.2 的外部，视界内部绝对 #000000 纯黑！）
                    float outerHalo = exp(-max(minR - 2.3, 0.0) * 0.65) * smoothstep(1.65, 2.5, minR) * 0.045 * fieldW * notCap;
                    accCol += vec3(0.42, 0.20, 0.56) * outerHalo;

                    vec3 bend = (vel - rd) * vec3(1.0, 1.0, -1.0);
                    vec3 smoothWorld = normalize(rayDir + fieldW * (bend * mat3(viewMatrix)));
                    vec3 bg = sampleCosmicStars(smoothWorld) * notCap;
                    return bg + accCol * fieldW;
                }

                void main() {
                    if (uBlackHole > 0.01) {
                        vec3 rayDir = normalize(vWorldPos - cameraPosition);
                        vec3 bhSky = renderBlackHoleSky(rayDir);
                        if (uBlackHole >= 0.99) {
                            gl_FragColor = vec4(bhSky, 1.0);
                            #include <colorspace_fragment>
                            return;
                        }
                        vec3 endSky = sampleCosmicStars(rayDir);
                        gl_FragColor = vec4(mix(endSky, bhSky, uBlackHole), 1.0);
                        #include <colorspace_fragment>
                        return;
                    }
                    if (uEndStars > 0.01) {
                        vec3 rayDir = normalize(vWorldPos - cameraPosition);
                        vec3 st = sampleCosmicStars(rayDir);
                        vec3 d = normalize(vLocalDir);
                        float h = smoothstep(-0.48, 0.28, d.y);
                        vec3 base = mix(uHorizon, uTop, pow(h, 0.72));
                        gl_FragColor = vec4(mix(base, st, uEndStars), 1.0);
                        #include <colorspace_fragment>
                        return;
                    }
                    vec3 d = normalize(vLocalDir);
                    float h = smoothstep(-0.48, 0.28, d.y);
                    float curve = pow(h, 0.72);
                    vec3 col = mix(uHorizon, uTop, curve);
                    if (uCloudStrength > 0.01 && d.y > 0.02) {
                        vec2 cuv = (d.xz / (d.y + 0.34)) * 1.1 + vec2(uTime * 0.014, uTime * 0.005);
                        float n = noise2(cuv * 1.9) * 0.62 + noise2(cuv * 4.1 + 7.3) * 0.38;
                        float mask = smoothstep(0.54, 0.78, n) * smoothstep(0.02, 0.24, d.y) * smoothstep(0.92, 0.35, d.y);
                        col = mix(col, uCloudColor, mask * uCloudStrength);
                    }
                    gl_FragColor = vec4(col, 1.0);
                    #include <colorspace_fragment>
                }
            `,
        });
        this._skyDome = new THREE.Mesh(new THREE.SphereGeometry(42, 32, 20), this._skyDomeMat);
        this._skyDome.name = 'voxelium_sky_dome';
        this._skyDome.renderOrder = -10;
        this.scene.add(this._skyDome);
    }

    /** 切景专属「光幕扫龛」呼吸光环（紧贴生态龛轮廓上下轻盈掠过，告别笨拙块体旋转！） */
    _buildScanRing() {
        const geo = scanGeometry(0.56);
        this._scanRingMat = new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending,
            uniforms: {
                uColor: { value: new THREE.Color(0x9ce6ff) },
                uOpacity: { value: 0 },
            },
            vertexShader: /* glsl */ `
                varying vec2 vUv;
                varying vec3 vN;
                void main() {
                    vUv = uv;
                    vN = normal;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }
            `,
            fragmentShader: /* glsl */ `
                uniform vec3 uColor;
                uniform float uOpacity;
                varying vec2 vUv;
                varying vec3 vN;
                void main() {
                    if (abs(vN.y) > 0.5) discard;
                    float band = exp(-28.0 * pow(vUv.y - 0.5, 2.0));
                    float soft = sin(vUv.y * 3.14159265) * 0.32;
                    float a = (band + soft) * uOpacity;
                    gl_FragColor = vec4(uColor, a);
                }
            `,
        });
        this._scanRing = new THREE.Mesh(geo, this._scanRingMat);
        this._scanRing.visible = false;
        this._scanRing.renderOrder = 11;
        this.scene.add(this._scanRing);
    }

    _buildTerrariumFrame() {
        this._plaqueCanvas = document.createElement('canvas');
        this._plaqueCanvas.width = 2048;
        this._plaqueCanvas.height = 308;
        this._plaqueCtx = this._plaqueCanvas.getContext('2d', { willReadFrequently: true });
        this._plinthGroup = createPlinth();

        // 接触阴影沿展台四周衰减，避免方向光把整片阴影投到远景。
        const shadow = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            vertexShader: `
                varying vec2 vUv;
                void main() {
                    vUv = uv;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
                }
            `,
            fragmentShader: `
                varying vec2 vUv;
                void main() {
                    vec2 d = max(abs(vUv - 0.5) - 0.30, 0.0);
                    gl_FragColor = vec4(0.012, 0.007, 0.02, 0.58 * exp(-140.0 * dot(d, d)));
                }
            `,
        }));
        shadow.rotation.x = -Math.PI / 2;
        shadow.position.y = -BASE_HEIGHT - 0.091;
        this._plinthGroup.add(shadow);
        this.scene.add(this._plinthGroup);

        this._glassGroup = createGlassCover();
        this.scene.add(this._glassGroup);
    }

    updatePlaque(sceneMeta, trackMeta, showDiegetic = true) {
        if (!this._plaqueCtx || !this._plinthGroup) return;
        const key = JSON.stringify([showDiegetic && trackMeta?.title, showDiegetic && trackMeta?.artist, sceneMeta?.zh]);
        if (key === this._inscriptionKey) return;
        const ctx = this._plaqueCtx;
        const { width, height } = this._plaqueCanvas;
        ctx.clearRect(0, 0, width, height);
        ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = '#fff';
        ctx.letterSpacing = '9px';
        const song = showDiegetic && trackMeta?.title;
        let title = song || sceneMeta?.zh || 'VOXELIUM';
        const artist = song && trackMeta.artist;
        const family = 'Georgia, "STZhongsong", "Songti SC", SimSun, serif';
        const titleFont = 'bold 155px ' + family;
        const artistFont = 'bold 139px ' + family;
        ctx.font = titleFont;
        const available = width - 340;
        if (ctx.measureText(title).width > available) {
            const chars = Array.from(title).slice(0, 48);
            while (chars.length && ctx.measureText(chars.join('') + '…').width > available) chars.pop();
            title = chars.join('') + '…';
        }
        const titleWidth = ctx.measureText(title).width;
        ctx.font = artistFont;
        const artistWidth = artist ? ctx.measureText(artist).width : 0;
        const showArtist = artistWidth > 0 && titleWidth + 132 + artistWidth <= available;
        const lineWidth = titleWidth + (showArtist ? 132 + artistWidth : 0);
        // 默认视角斜看铭牌，给短标题留足笔画间距，长标题仍受螺钉间距限制。
        const stretch = Math.min(1.14, available / lineWidth);
        const start = (width / stretch - lineWidth) / 2;
        ctx.save();
        ctx.scale(stretch, 1);
        const mid = height / 2;
        const drawCentered = (text, x) => {
            const metrics = ctx.measureText(text);
            ctx.fillText(text, x, mid + (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2);
        };
        if (showArtist) {
            ctx.beginPath();
            ctx.arc(start + titleWidth + 62, mid, 12, 0, Math.PI * 2);
            ctx.fill();
            drawCentered(artist, start + titleWidth + 132);
        }
        ctx.font = titleFont;
        drawCentered(title, start);
        ctx.restore();
        updateInscription(this._plinthGroup, ctx.getImageData(0, 0, width, height));
        this._inscriptionKey = key;
    }

    _buildWeatherPool() {
        // 柔和径向光晕粒子贴图（告别生硬大块方块颗粒）
        const c = document.createElement('canvas');
        c.width = 32;
        c.height = 32;
        const g = c.getContext('2d');
        const gr = g.createRadialGradient(16, 16, 1, 16, 16, 15);
        gr.addColorStop(0, 'rgba(255,255,255,1)');
        gr.addColorStop(0.42, 'rgba(255,255,255,0.72)');
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr;
        g.fillRect(0, 0, 32, 32);
        this._moteTex = new THREE.CanvasTexture(c);

        // 1. 浮尘 / 萤火 / 火星 / 轻雪粒子池（严格约束于玻璃生态龛内部！）
        const count = this.qualityTier === 'high' ? 140 : this.qualityTier === 'medium' ? 85 : 40;
        const pos = new Float32Array(count * 3);
        this._weatherVel = new Float32Array(count * 3);
        this._weatherSeed = new Float32Array(count);

        for (let i = 0; i < count; i++) {
            pos[i * 3 + 0] = (Math.random() - 0.5) * 3.85;
            pos[i * 3 + 1] = 0.4 + Math.random() * 3.1;
            pos[i * 3 + 2] = (Math.random() - 0.5) * 3.85;
            this._weatherSeed[i] = Math.random() * Math.PI * 2;
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        const mat = new THREE.PointsMaterial({
            color: 0xffe4a8,
            map: this._moteTex,
            size: 0.085,
            transparent: true,
            opacity: 0.72,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        });
        this._weatherPoints = new THREE.Points(geo, mat);
        this._weatherPoints.renderOrder = 8;
        this.scene.add(this._weatherPoints);

        // 2. 独立斜落柔雾细雨丝池（顶亮底淡顶点渐变色，温柔真实不刺眼）
        const rainCount = this.qualityTier === 'high' ? 150 : this.qualityTier === 'medium' ? 96 : 46;
        const rPos = new Float32Array(rainCount * 6);
        const rCol = new Float32Array(rainCount * 6);
        this._rainData = [];
        for (let i = 0; i < rainCount; i++) {
            const rx = (Math.random() - 0.5) * 3.85;
            const ry = 0.4 + Math.random() * 3.25;
            const rz = (Math.random() - 0.5) * 3.85;
            const len = 0.19 + Math.random() * 0.11;
            const spd = 4.4 + Math.random() * 1.6;
            this._rainData.push({ x: rx, y: ry, z: rz, len, spd });
            rPos[i * 6 + 0] = rx;
            rPos[i * 6 + 1] = ry;
            rPos[i * 6 + 2] = rz;
            rPos[i * 6 + 3] = rx + len * 0.14;
            rPos[i * 6 + 4] = ry + len;
            rPos[i * 6 + 5] = rz + len * 0.04;
            // 雨丝下端偏柔和浅雾，上端微亮，避免霓虹硬线条感
            rCol[i * 6 + 0] = 0.30; rCol[i * 6 + 1] = 0.44; rCol[i * 6 + 2] = 0.62;
            rCol[i * 6 + 3] = 0.62; rCol[i * 6 + 4] = 0.78; rCol[i * 6 + 5] = 0.94;
        }
        const rGeo = new THREE.BufferGeometry();
        rGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
        rGeo.setAttribute('color', new THREE.BufferAttribute(rCol, 3));
        const rMat = new THREE.LineBasicMaterial({
            vertexColors: true,
            transparent: true,
            opacity: 0.34,
            depthWrite: false,
        });
        this._rainLines = new THREE.LineSegments(rGeo, rMat);
        this._rainLines.visible = false;
        this._rainLines.renderOrder = 9;
        this.scene.add(this._rainLines);
    }

    _buildTransitionSparks() {
        const count = 90;
        const pos = new Float32Array(count * 3);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        const mat = new THREE.PointsMaterial({
            color: 0xffebb8,
            size: 0.12,
            transparent: true,
            opacity: 0,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        });
        this._transSparks = new THREE.Points(geo, mat);
        this._transSparks.visible = false;
        this.scene.add(this._transSparks);
    }

    setFrameMode(mode) {
        this.frameMode = mode || 'glass';
        if (this._plinthGroup) {
            this._plinthGroup.visible = this.frameMode !== 'floating';
        }
        if (this._glassGroup) {
            this._glassGroup.visible = this.frameMode === 'glass';
        }
    }

    setCameraMode(mode) {
        this.cameraMode = mode || 'narrative';
    }

    setTransitionStyle(style) {
        this.transitionStyle = style || 'lift';
    }

    setWeather(mode, sceneId = '') {
        this._weatherMode = mode || 'clear';
        if (this._rainLines) {
            this._rainLines.visible = this._weatherMode === 'rain';
        }
        if (!this._weatherPoints) return;
        this._weatherPoints.visible = this._weatherMode !== 'rain';
        const mat = this._weatherPoints.material;
        if (mode === 'snow') {
            mat.color.setHex(0xffffff);
            mat.size = 0.118;
            mat.opacity = 0.94;
            mat.blending = THREE.NormalBlending;
        } else if (mode === 'fireflies') {
            const ffColor = sceneId === 'geode' ? 0xd8a8ff
                : (sceneId === 'ghost_forest' || sceneId === 'end_portal') ? 0x5ef0ff
                : (sceneId === 'end_island' || sceneId === 'end_city') ? 0xc896ff
                : 0xffe47a;
            mat.color.setHex(ffColor);
            mat.size = 0.072;
            mat.opacity = 0.86;
            mat.blending = THREE.AdditiveBlending;
        } else if (mode === 'embers') {
            mat.color.setHex(0xff9c4a);
            mat.size = 0.068;
            mat.opacity = 0.84;
            mat.blending = THREE.AdditiveBlending;
        } else {
            mat.color.setHex(0xfff1c4);
            mat.size = 0.056;
            mat.opacity = 0.42;
            mat.blending = THREE.AdditiveBlending;
        }
        mat.needsUpdate = true;
    }

    _resolveTargetLightPreset() {
        const base = LIGHTING_PRESETS[this._targetLightKey] || LIGHTING_PRESETS.sunset;
        const id = this._activeSceneObj?.meta?.id;
        if (this._targetLightKey === 'nether' && id === 'nether_portal') {
            // 主世界一侧仍有暮光，避免火光把草木和桦树染成暗红。
            return {
                ...base, skyTop: 0x2a2241, skyHorizon: 0x914d42, cloudColor: 0xbd7964,
                sunColor: 0xffcf91, sunIntensity: 2.0, hemiSky: 0xada3de, hemiIntensity: 0.95,
                fillColor: 0x9ab4f4, fillIntensity: 0.92, pointBoost: 1.06, bloomStrength: 0.23,
            };
        }
        if (this._targetLightKey === 'nether' && id === 'bastion') {
            return {
                ...base, skyTop: 0x1f101e, skyHorizon: 0x622d28, hemiSky: 0x997c9e,
                fillColor: 0xad9ddf, fillIntensity: 1.04, bloomStrength: 0.22,
            };
        }
        // 幽魂森林（灵魂沙谷 × 诡异森林）在默认下界光照下采用原版灵魂沙谷冷青雾光，保留象牙骨块本色而不染炽橘！
        if (this._targetLightKey === 'nether' && id === 'ghost_forest') {
            return {
                ...base,
                bg: 0x07151d,
                skyTop: 0x06131c,
                skyHorizon: 0x163946,
                cloudColor: 0x3b8698,
                cloudStrength: 0.14,
                fog: 0x0d232e,
                fogDensity: 0.010,
                sunColor: 0xc2ecfa,
                sunIntensity: 1.52,
                hemiSky: 0x4d8898,
                hemiGround: 0x18252d,
                hemiIntensity: 0.80,
                fillColor: 0x70c6e8,
                fillIntensity: 0.68,
            };
        }
        return base;
    }

    applyLighting(presetKey, immediate = false) {
        this._targetLightKey = LIGHTING_PRESETS[presetKey] ? presetKey : 'sunset';
        const p = this._resolveTargetLightPreset();
        if (!this._curLightState || immediate) {
            this._curLightState = {
                bg: new THREE.Color(p.bg),
                skyTop: new THREE.Color(p.skyTop ?? p.bg),
                skyHorizon: new THREE.Color(p.skyHorizon ?? p.fog),
                cloudColor: new THREE.Color(p.cloudColor ?? 0xffffff),
                cloudStrength: p.cloudStrength ?? 0,
                fog: new THREE.Color(p.fog),
                fogDensity: p.fogDensity,
                sunColor: new THREE.Color(p.sunColor),
                sunIntensity: p.sunIntensity,
                sunPos: new THREE.Vector3(...p.sunPos),
                hemiSky: new THREE.Color(p.hemiSky),
                hemiGround: new THREE.Color(p.hemiGround),
                hemiIntensity: p.hemiIntensity,
                fillColor: new THREE.Color(p.fillColor),
                fillIntensity: p.fillIntensity,
                fillPos: new THREE.Vector3(...(p.fillPos || [-7.5, 6.2, 8.6])),
                pointBoost: p.pointBoost,
                bloomStrength: p.bloomStrength,
                aoStrength: p.aoStrength,
                exposure: p.exposure,
                isLight: Boolean(p.isLight),
            };
            this._flushLightingToScene();
            this._shadowsDirty = true;
        }
    }

    _flushLightingToScene() {
        const s = this._curLightState;
        if (!s || !this.scene) return;
        this._curBgColor.copy(s.bg);
        if (!this.transparentBg) {
            this.scene.background = this._curBgColor;
            if (this._skyDome) {
                this._skyDome.visible = true;
                this._skyDomeMat.uniforms.uTop.value.copy(s.skyTop);
                this._skyDomeMat.uniforms.uHorizon.value.copy(s.skyHorizon);
                if (s.cloudColor) this._skyDomeMat.uniforms.uCloudColor.value.copy(s.cloudColor);
                this._skyDomeMat.uniforms.uCloudStrength.value = s.cloudStrength ?? 0;
            }
        } else {
            this.scene.background = null;
            if (this._skyDome) this._skyDome.visible = false;
        }
        if (this._glassGroup) {
            this._glassGroup.material.uniforms.uTint.value.setHex(s.isLight ? 0x416476 : 0xb4dbe1);
        }
        if (this._envMaps && this._activeEnvKey !== this._targetLightKey) {
            const envRt = this._ensureEnvMap(this._targetLightKey);
            if (envRt) {
                this._activeEnvKey = this._targetLightKey;
                this.scene.environment = envRt.texture;
            }
        }
        if (this.scene.fog) {
            this.scene.fog.color.copy(s.fog);
            this.scene.fog.density = this.transparentBg ? 0 : s.fogDensity;
        }
        this._sunLight.color.copy(s.sunColor);
        this._sunLight.intensity = s.sunIntensity;
        this._sunLight.position.copy(s.sunPos);
        this._hemiLight.color.copy(s.hemiSky);
        this._hemiLight.groundColor.copy(s.hemiGround);
        this._hemiLight.intensity = s.hemiIntensity;
        this._fillLight.color.copy(s.fillColor);
        this._fillLight.intensity = s.fillIntensity;
        if (s.fillPos) this._fillLight.position.copy(s.fillPos);
        this.renderer.toneMappingExposure = s.exposure;
    }

    setTransparentBg(flag) {
        this.transparentBg = Boolean(flag);
        if (this.renderer) {
            this.renderer.setClearAlpha(this.transparentBg ? 0 : 1);
        }
        if (this._curLightState) this._flushLightingToScene();
    }

    /**
     * 挂载或带三段式过场切换新微缩场景
     * @param {object} sceneObj 由各 scenes/*.js 构建返回 { group, lights, actors, cameras, meta, update }
     * @param {{ animate?: boolean, lighting?: string, weather?: string, onSwapped?: Function }} [opts]
     */
    mountScene(sceneObj, opts = {}) {
        const updateBase = () => {
            const id = sceneObj.meta?.id;
            this._plinthGroup.userData.voidSurface.value = id === 'end_city' || id === 'end_island';
        };
        const animate = Boolean(opts.animate) && Boolean(this._activeSceneObj) && !this.reducedMotion && this.transitionStyle !== 'cut' && !this.isPreview;
        const doSwap = () => {
            if (this._activeSceneObj?.group) {
                this._dioramaRoot.remove(this._activeSceneObj.group);
                disposeObjectTree(this._activeSceneObj.group);
            }
            this._activeSceneObj = sceneObj;
            updateBase();
            this._dioramaRoot.add(sceneObj.group);
            this._shadowsDirty = true;
            if (this._skyDomeMat) {
                const sid = sceneObj?.meta?.id || '';
                this._placeBlackHole();
                this._skyDomeMat.uniforms.uBlackHole.value = sid === 'end_island' ? 1.0 : 0.0;
                this._skyDomeMat.uniforms.uEndStars.value = sid === 'end_city' ? 0.92 : (sid === 'end_island' ? 1.0 : 0.0);
            }
            if (opts.lighting) this.applyLighting(opts.lighting, !animate);
            if (opts.weather) this.setWeather(opts.weather, sceneObj.meta?.id);
            if (typeof opts.onSwapped === 'function') opts.onSwapped(sceneObj);
            // ★ 非阻塞并行编译（消除切入方庭 1.64s getProgramParameter 主线程阻塞，画质 100% 保持原样）
            this._compileGen = (this._compileGen || 0) + 1;
            const gen = this._compileGen;
            if (!this.isPreview && typeof this.renderer?.compileAsync === 'function' && this.renderer.extensions?.has?.('KHR_parallel_shader_compile')) {
                this._sceneCompiled = false;
                const usePost = Boolean(!this.transparentBg && this.qualityTier !== 'low' && this.post?.supported);
                let pPost = Promise.resolve();
                let pScene;
                if (usePost) {
                    if (!this._tmpSize2) this._tmpSize2 = new THREE.Vector2();
                    this.renderer.getDrawingBufferSize(this._tmpSize2);
                    this.post.ensureSize(this._tmpSize2.x, this._tmpSize2.y);
                    const prevRT = this.renderer.getRenderTarget();
                    const prevTone = this.renderer.toneMapping;
                    this.renderer.toneMapping = THREE.NoToneMapping;
                    if (this.post._sceneRT) this.renderer.setRenderTarget(this.post._sceneRT);
                    try {
                        pScene = this.renderer.compileAsync(this.scene, this.camera);
                    } finally {
                        this.renderer.setRenderTarget(prevRT);
                        this.renderer.toneMapping = prevTone;
                    }
                    pPost = this.post.warmUpAsync();
                } else {
                    pScene = this.renderer.compileAsync(this.scene, this.camera);
                }
                Promise.all([pScene, pPost]).then(() => {
                    if (this._disposed || this._compileGen !== gen) return;
                    this._sceneCompiled = true;
                }).catch((e) => {
                    logCatch('voxelium.compile', e);
                    if (this._compileGen === gen) this._sceneCompiled = true;
                });
            } else {
                this._sceneCompiled = true;
            }
        };

        if (!animate) {
            if (this._pendingSceneObj?.group) {
                disposeObjectTree(this._pendingSceneObj.group);
                this._pendingSceneObj = null;
            }
            this._transition.phase = 'idle';
            this._transition.expMul = 1.0;
            this._transition.zoomBoost = 1.0;
            this._dioramaRoot.position.set(0, 0, 0);
            this._dioramaRoot.rotation.set(0, 0, 0);
            this._dioramaRoot.scale.setScalar(1);
            this._glassGroup.material.uniforms.uOpacity.value = 1;
            if (this._scanRing) this._scanRing.visible = false;
            if (this._transSparks) this._transSparks.visible = false;
            doSwap();
            const camSpec = this._getDesiredCameraSpec();
            this._camPosCur.copy(camSpec.pos);
            this._camLookCur.copy(camSpec.look);
            return;
        }

        if (this._pendingSceneObj?.group) {
            disposeObjectTree(this._pendingSceneObj.group);
        }
        this._pendingSceneObj = sceneObj;
        const accentHex = sceneObj?.meta?.accent ? Number.parseInt(String(sceneObj.meta.accent).replace('#', ''), 16) : 0x9ce6ff;
        if (this._scanRingMat && Number.isFinite(accentHex)) {
            this._scanRingMat.uniforms.uColor.value.setHex(accentHex);
        }
        this._transition = {
            phase: 'out',
            t: 0,
            outDur: this.transitionStyle === 'dissolve' ? 0.22 : 0.28,
            inDur: this.transitionStyle === 'dissolve' ? 0.34 : 0.48,
            expMul: 1.0,
            zoomBoost: 1.0,
            onSwap: () => {
                const next = this._pendingSceneObj;
                this._pendingSceneObj = null;
                if (next) {
                    if (this._activeSceneObj?.group) {
                        this._dioramaRoot.remove(this._activeSceneObj.group);
                        disposeObjectTree(this._activeSceneObj.group);
                    }
                    this._activeSceneObj = next;
                    updateBase();
                    this._dioramaRoot.add(next.group);
                    this._shadowsDirty = true;
                    if (opts.lighting) this.applyLighting(opts.lighting, false);
                    if (opts.weather) this.setWeather(opts.weather, next.meta?.id);
                    if (typeof opts.onSwapped === 'function') opts.onSwapped(next);
                }
            },
        };
    }

    setNarrativeShot(idx) {
        this._shotIndex = clamp(Number(idx) || 0, 0, 2);
    }

    applyDragDelta(dx, dy) {
        this._dragging = true;
        this._orbitYaw -= dx * 0.0068;
        this._orbitPitch = clamp(this._orbitPitch + dy * 0.0046, -0.34, 0.42);
    }

    endDrag() {
        this._dragging = false;
    }

    applyZoomDelta(deltaY) {
        this._zoomFactor = clamp(this._zoomFactor * (1 + Math.sign(deltaY) * 0.07), 0.62, 1.45);
    }

    _placeBlackHole() {
        const scene = this._activeSceneObj;
        if (scene?.meta?.id !== 'end_island') return;
        // 只在换景和窗口变化时按初始机位取方向，后续运镜、拖拽不移动天体。
        const base = scene.cameras[0];
        const basis = new THREE.Matrix4().lookAt(
            new THREE.Vector3(...base.pos), new THREE.Vector3(...base.look), this.camera.up
        );
        const aspect = this.camera.aspect;
        const size = clamp(aspect / 1.7, 0.52, 1.0);
        const tanHalf = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
        const dir = new THREE.Vector3((aspect - 0.63 * size) * tanHalf, 0.54 * tanHalf, -1)
            .transformDirection(basis);
        this._skyDomeMat.uniforms.uBhSky.value.set(dir.x, dir.y, dir.z, 3.29 / size);
    }

    _getDesiredCameraSpec() {
        const cams = this._activeSceneObj?.cameras;
        const base = cams && cams[this._shotIndex] ? cams[this._shotIndex] : {
            pos: [7.6, 5.5, 7.8],
            look: [0, 1.65, 0],
        };
        const look = this._tmpVec3B.set(base.look[0], base.look[1], base.look[2]);
        const rawOffset = this._tmpVec3.set(base.pos[0], base.pos[1], base.pos[2]).sub(look);
        // 与 voxelium.css 的分栏断点保持一致，居中字幕和窄窗给上下留白。
        const aspect = this.camera.aspect;
        const split = this.lyricPosition === 'top-left' && aspect >= 1.2 && this._stageWidth >= 760;
        const shortStage = !this.isPreview && this._stageWidth / aspect < 750;
        const minDistance = split ? 15.3 : 19.8;
        const distance = Math.max(rawOffset.length() * 1.05, minDistance + (shortStage ? 1 : 0), (split ? 21.6 : 12) / aspect);
        const radius = distance * this._zoomFactor * (this._transition.zoomBoost || 1.0);
        const baseYaw = Math.atan2(rawOffset.x, rawOffset.z);
        const basePitch = Math.asin(clamp(rawOffset.y / Math.max(0.001, rawOffset.length()), -0.88, 0.88));

        let autoYaw = 0;
        let autoPitch = 0;
        if (!this.reducedMotion) {
            if (this.cameraMode === 'orbit') {
                autoYaw = this._elapsed * 0.16;
            } else if (this.cameraMode === 'narrative') {
                const sweep = this._activeSceneObj?.meta?.id === 'end_island' ? 0.055 : 0.24;
                autoYaw = Math.sin(this._elapsed * 0.14) * sweep;
                autoPitch = Math.sin(this._elapsed * 0.10) * 0.035;
            }
        }

        const yaw = baseYaw + autoYaw + this._orbitYaw;
        const pitch = clamp(basePitch + autoPitch + this._orbitPitch, 0.14, 1.05);
        // 沿相机右轴偏移，跟随环绕与拖拽转向，避免转过半圈时展台跑到歌词下方。
        const halfHeight = radius * Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
        const shift = split ? halfHeight * Math.min(0.43, aspect * 0.235) : 0;
        look.x = -Math.cos(yaw) * shift;
        look.z = Math.sin(yaw) * shift;
        look.y += split ? -0.53 : this.lyricPosition === 'minimal' ? -1.66 : 0.46;
        const pos = new THREE.Vector3(
            look.x + Math.sin(yaw) * Math.cos(pitch) * radius,
            look.y + Math.sin(pitch) * radius,
            look.z + Math.cos(yaw) * Math.cos(pitch) * radius
        );
        return { pos, look };
    }

    _updateTransition(dt) {
        const tr = this._transition;
        if (tr.phase === 'idle') return;
        tr.t += dt;

        const setGlassAlpha = (a) => {
            this._glassGroup.material.uniforms.uOpacity.value = clamp(a, 0, 1);
        };

        if (tr.phase === 'out') {
            const p = clamp(tr.t / tr.outDur, 0, 1);
            const e = easeInCubic(p);
            if (this.transitionStyle === 'lift') {
                // 电影级「光幕扫龛」退场：玻璃罩保持稳重锚定，光环沿龛壁上扫、微缩景致轻盈微沉呼吸
                this._dioramaRoot.position.y = -e * 0.22;
                this._dioramaRoot.scale.setScalar(1 - e * 0.065);
                tr.zoomBoost = 1.0 + e * 0.055;
                tr.expMul = 1.0 - e * 0.28;
                setGlassAlpha(1.0 - e * 0.22);
                if (this._scanRing && this._scanRingMat) {
                    this._scanRing.visible = true;
                    this._scanRing.position.y = 0.25 + e * 3.55;
                    this._scanRingMat.uniforms.uOpacity.value = Math.sin(p * Math.PI) * 0.62;
                }
            } else {
                this._dioramaRoot.scale.setScalar(1 - e * 0.035);
                tr.zoomBoost = 1.0 + e * 0.035;
                tr.expMul = 1.0 - e * 0.30;
                setGlassAlpha(1.0 - e * 0.35);
            }
            this._updateTransitionSparks(p * 0.85, true);
            if (p >= 1) {
                if (typeof tr.onSwap === 'function') tr.onSwap();
                tr.phase = 'in';
                tr.t = 0;
            }
        } else if (tr.phase === 'in') {
            const p = clamp(tr.t / tr.inDur, 0, 1);
            const e = easeOutCubic(p);
            const eSpring = easeOutBack(p);
            if (this.transitionStyle === 'lift') {
                // 新生态龛以微弹性缓震优雅落位，光幕自上而下拂亮新世界！
                this._dioramaRoot.position.y = (1 - eSpring) * 0.26;
                this._dioramaRoot.scale.setScalar(0.94 + eSpring * 0.06);
                tr.zoomBoost = 1.055 - e * 0.055;
                tr.expMul = 0.72 + e * 0.28;
                setGlassAlpha(0.78 + e * 0.22);
                if (this._scanRing && this._scanRingMat) {
                    this._scanRing.visible = p < 0.96;
                    this._scanRing.position.y = 3.75 - e * 3.55;
                    this._scanRingMat.uniforms.uOpacity.value = Math.sin(p * Math.PI) * 0.56;
                }
            } else {
                this._dioramaRoot.scale.setScalar(0.965 + e * 0.035);
                tr.zoomBoost = 1.035 - e * 0.035;
                tr.expMul = 0.70 + e * 0.30;
                setGlassAlpha(0.65 + e * 0.35);
            }
            this._updateTransitionSparks((1 - p) * 0.85, false);
            if (p >= 1) {
                tr.phase = 'idle';
                tr.expMul = 1.0;
                tr.zoomBoost = 1.0;
                this._dioramaRoot.position.set(0, 0, 0);
                this._dioramaRoot.rotation.set(0, 0, 0);
                this._dioramaRoot.scale.setScalar(1);
                setGlassAlpha(1);
                if (this._scanRing) this._scanRing.visible = false;
                if (this._transSparks) this._transSparks.visible = false;
            }
        }
    }

    _updateTransitionSparks(intensity, rising) {
        if (!this._transSparks) return;
        this._transSparks.visible = intensity > 0.02;
        this._transSparks.material.opacity = clamp(intensity * 0.92, 0, 0.92);
        const pos = this._transSparks.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
            const ang = (i / pos.count) * Math.PI * 2 + this._elapsed * 1.6;
            const rad = 2.1 + (i % 7) * 0.18 + (rising ? intensity * 0.65 : (1 - intensity) * 0.4);
            const y = ((i * 0.37 + this._elapsed * 1.9) % 4.2);
            pos.setXYZ(i, Math.cos(ang) * rad, y, Math.sin(ang) * rad);
        }
        pos.needsUpdate = true;
    }

    _updateWeather(dt, audio) {
        if (this.reducedMotion) return;
        const mode = this._weatherMode;
        const t = this._elapsed;
        const energy = audio?.mid || 0;
        const halfSpan = 1.94;
        const maxY = 3.68;

        if (mode === 'rain' && this._rainLines && this._rainData) {
            const pos = this._rainLines.geometry.attributes.position;
            for (let i = 0; i < this._rainData.length; i++) {
                const d = this._rainData[i];
                d.y -= dt * d.spd;
                d.x -= dt * 0.58;
                if (d.y < 0.35 || d.x < -halfSpan) {
                    d.y = maxY - Math.random() * 0.35;
                    d.x = (Math.random() - 0.5) * (halfSpan * 2);
                    d.z = (Math.random() - 0.5) * (halfSpan * 2);
                }
                pos.setXYZ(i * 2, d.x, d.y, d.z);
                pos.setXYZ(i * 2 + 1, clamp(d.x + d.len * 0.14, -halfSpan, halfSpan), Math.min(maxY, d.y + d.len), d.z + d.len * 0.04);
            }
            pos.needsUpdate = true;
            return;
        }

        if (!this._weatherPoints) return;
        const pos = this._weatherPoints.geometry.attributes.position;

        for (let i = 0; i < pos.count; i++) {
            let x = pos.getX(i);
            let y = pos.getY(i);
            let z = pos.getZ(i);
            const seed = this._weatherSeed[i];

            if (mode === 'snow') {
                y -= dt * (0.78 + (i % 4) * 0.12);
                x += Math.sin(t * 1.4 + seed) * dt * 0.32;
                z += Math.cos(t * 1.1 + seed) * dt * 0.25;
                if (y < 0.35) {
                    y = maxY;
                    x = (Math.random() - 0.5) * (halfSpan * 2);
                    z = (Math.random() - 0.5) * (halfSpan * 2);
                }
            } else if (mode === 'embers') {
                y += dt * (0.48 + (i % 5) * 0.10 + energy * 0.28);
                x += Math.sin(t * 2.1 + seed) * dt * 0.18;
                z += Math.cos(t * 1.8 + seed) * dt * 0.18;
                if (y > maxY) {
                    y = 0.45 + Math.random() * 1.1;
                    x = (Math.random() - 0.5) * 3.2;
                    z = (Math.random() - 0.5) * 3.2;
                }
            } else if (mode === 'fireflies') {
                x += Math.sin(t * 0.85 + seed) * dt * 0.26;
                y += Math.cos(t * 1.25 + seed * 1.3) * dt * 0.18;
                z += Math.sin(t * 0.72 + seed * 2.1) * dt * 0.26;
                if (y < 0.45) y = 0.5;
                if (y > maxY - 0.2) y = maxY - 0.25;
            } else {
                y += Math.sin(t * 0.6 + seed) * dt * 0.10;
                x += Math.cos(t * 0.45 + seed) * dt * 0.12;
                if (y < 0.4) y = maxY - 0.3;
                if (y > maxY) y = 0.5;
            }

            x = clamp(x, -halfSpan, halfSpan);
            z = clamp(z, -halfSpan, halfSpan);
            pos.setXYZ(i, x, y, z);
        }
        pos.needsUpdate = true;

        if (mode === 'fireflies') {
            this._weatherPoints.material.opacity = 0.60 + Math.sin(t * 2.6) * 0.18 + energy * 0.20;
        }
    }

    _updateLightingSmooth(dt) {
        const target = this._resolveTargetLightPreset();
        const s = this._curLightState;
        if (!target || !s) return;
        const k = clamp(dt * 3.4, 0, 1);
        const tc = this._tmpColor;
        const tv = this._tmpVec3;
        s.bg.lerp(tc.setHex(target.bg), k);
        if (s.skyTop) s.skyTop.lerp(tc.setHex(target.skyTop ?? target.bg), k);
        if (s.skyHorizon) s.skyHorizon.lerp(tc.setHex(target.skyHorizon ?? target.fog), k);
        if (s.cloudColor) s.cloudColor.lerp(tc.setHex(target.cloudColor ?? 0xffffff), k);
        s.cloudStrength = lerp(s.cloudStrength ?? 0, target.cloudStrength ?? 0, k);
        s.isLight = Boolean(target.isLight);
        s.fog.lerp(tc.setHex(target.fog), k);
        s.fogDensity = lerp(s.fogDensity, target.fogDensity, k);
        s.sunColor.lerp(tc.setHex(target.sunColor), k);
        s.sunIntensity = lerp(s.sunIntensity, target.sunIntensity, k);
        const sunMoved = s.sunPos.distanceToSquared(tv.set(target.sunPos[0], target.sunPos[1], target.sunPos[2])) > 0.002;
        if (sunMoved) {
            s.sunPos.lerp(tv, k);
            this._shadowsDirty = true;
        }
        s.hemiSky.lerp(tc.setHex(target.hemiSky), k);
        s.hemiGround.lerp(tc.setHex(target.hemiGround), k);
        s.hemiIntensity = lerp(s.hemiIntensity, target.hemiIntensity, k);
        s.fillColor.lerp(tc.setHex(target.fillColor), k);
        s.fillIntensity = lerp(s.fillIntensity, target.fillIntensity, k);
        if (target.fillPos && s.fillPos) {
            s.fillPos.lerp(tv.set(target.fillPos[0], target.fillPos[1], target.fillPos[2]), k);
        }
        s.pointBoost = lerp(s.pointBoost, target.pointBoost, k);
        s.bloomStrength = lerp(s.bloomStrength, target.bloomStrength, k);
        s.aoStrength = lerp(s.aoStrength, target.aoStrength, k);
        s.exposure = lerp(s.exposure, target.exposure, k);
        this._flushLightingToScene();
    }

    _getMaxDpr() {
        return this.isPreview ? 1 : (this.qualityTier === 'high' ? 1.5 : this.qualityTier === 'medium' ? 1.25 : 1);
    }

    resize(width, height) {
        if (!this.renderer || !this.camera) return;
        const w = Math.max(1, Math.round(width));
        const h = Math.max(1, Math.round(height));
        const maxDpr = this._getMaxDpr();
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
        this.renderer.setSize(w, h, false);
        this._stageWidth = w;
        this.camera.aspect = w / h;
        this._placeBlackHole();
        this.camera.updateProjectionMatrix();
        if (this.post && typeof this.post.ensureSize === 'function') {
            if (!this._tmpSize2) this._tmpSize2 = new THREE.Vector2();
            this.renderer.getDrawingBufferSize(this._tmpSize2);
            this.post.ensureSize(this._tmpSize2.x, this._tmpSize2.y);
        }
    }

    update(dt, audio = { bass: 0, mid: 0 }) {
        if (this._disposed || !this.renderer || !this.scene || !this.camera) return;
        const step = Math.min(0.06, Math.max(0, dt || 0.016));
        this._elapsed += step;

        this._updateTransition(step);
        this._updateLightingSmooth(step);
        this._updateWeather(step, audio);

        // 拖拽松手后平稳回归用户视角（轻微阻尼回中）
        if (!this._dragging && !this.reducedMotion && this.cameraMode === 'narrative') {
            const ret = clamp(step * 0.45, 0, 1);
            this._orbitYaw = lerp(this._orbitYaw, 0, ret);
            this._orbitPitch = lerp(this._orbitPitch, 0, ret);
        }

        // 镜头平滑阻尼跟随
        const spec = this._getDesiredCameraSpec();
        const damp = this._dragging ? clamp(step * 12, 0, 1) : clamp(step * 3.2, 0, 1);
        this._camPosCur.lerp(spec.pos, damp);
        this._camLookCur.lerp(spec.look, damp);
        this.camera.position.copy(this._camPosCur);
        this.camera.lookAt(this._camLookCur);
        if (this._skyDome) {
            this._skyDome.position.copy(this.camera.position);
        }

        // 场景活体生物与火把/紫晶点光律动
        const active = this._activeSceneObj;
        if (active) {
            if (!this.reducedMotion && Array.isArray(active.actors)) {
                for (let i = 0; i < active.actors.length; i++) {
                    active.actors[i].update(this._elapsed, audio, step);
                }
            }
            if (Array.isArray(active.lights)) {
                const boost = this._curLightState?.pointBoost ?? 1.0;
                for (let i = 0; i < active.lights.length; i++) {
                    const l = active.lights[i];
                    // 温和烛火微呼吸（避免高频/重低音驱动造成画面明暗频闪）
                    const flick = this.reducedMotion ? 0 : Math.sin(this._elapsed * (2.4 + i * 0.65) + i * 2.1) * Math.min(0.08, (l.flicker || 0.06) * 0.55);
                    const audioLift = (audio?.bass || 0) * Math.min(0.14, (l.audioGain || 0.2) * 0.35);
                    l.light.intensity = Math.max(0.1, (l.baseIntensity + flick + audioLift) * boost);
                }
            }
            if (typeof active.update === 'function') {
                active.update(this.reducedMotion ? 0 : this._elapsed, this.reducedMotion ? 0 : step, audio);
            }
            this._syncShaderpackFx(step, audio, active);
        }

        if (this._skyDomeMat) {
            this._skyDomeMat.uniforms.uTime.value = this.reducedMotion ? 0 : this._elapsed;
            const sid = active?.meta?.id || '';
            const targetBh = sid === 'end_island' ? 1.0 : 0.0;
            const targetStars = sid === 'end_city' ? 0.92 : (sid === 'end_island' ? 1.0 : 0.0);
            this._skyDomeMat.uniforms.uBlackHole.value = lerp(this._skyDomeMat.uniforms.uBlackHole.value, targetBh, clamp(step * 4.5, 0, 1));
            this._skyDomeMat.uniforms.uEndStars.value = lerp(this._skyDomeMat.uniforms.uEndStars.value, targetStars, clamp(step * 4.5, 0, 1));
        }

        if (this._shadowsDirty && this.renderer.shadowMap.enabled && this._sceneCompiled === false) {
            return;
        }
        if (this._sceneCompiled === false) {
            return;
        }
        // 仅在场景切换或昼夜太阳位移时刷新静态阴影贴图（零 10Hz 周期重绘闪烁，活体自带 60fps 贴地柔和接触阴影）
        if (this.renderer.shadowMap.enabled && this._shadowsDirty) {
            this.renderer.shadowMap.needsUpdate = true;
            this._shadowsDirty = false;
        }

        // 渲染（开启透明 MV 背景或小预览窗直出；常规主舞台走四通道 HDR 后处理）
        const expMul = this._transition.expMul ?? 1.0;
        if (this.post && this.post.supported && !this.transparentBg && this.qualityTier !== 'low') {
            const ls = this._curLightState;
            const k = this._targetLightKey;
            this.post.render(this.scene, this.camera, {
                exposure: (ls?.exposure ?? 1.06) * expMul,
                aoStrength: this.qualityTier === 'high' ? (ls?.aoStrength ?? 0.54) : 0.0,
                aoRadius: 0.42,
                aoBias: 0.018,
                bloomStrength: ls?.bloomStrength ?? 0.28,
                bloomThreshold: k === 'day' ? 1.14 : 1.08,
                vignette: k === 'day' ? 0.18 : 0.30,
                warmth: k === 'sunset' ? 1.08 : k === 'day' ? 1.05 : 1.0,
                saturation: k === 'day' ? 1.10 : 1.12,
                contrast: 1.05,
            });
        } else {
            this.renderer.toneMappingExposure = (this._curLightState?.exposure ?? 1.05) * expMul;
            this.renderer.render(this.scene, this.camera);
        }
    }

    /** 驱动高光影专属动态效果：POM 太阳视空间向量、3D 波浪反射水体、雨天湿润 PBR 反光、体积丁达尔光束 */
    _syncShaderpackFx(dt, audio, active) {
        const key = this._targetLightKey;
        const sceneId = active?.meta?.id || '';

        // 1. 雨天湿润地面 PBR 镜面效果 + 视差贴图太阳向量同步
        const targetWet = this._weatherMode === 'rain' ? 1.0 : 0.0;
        this._wetnessCur = lerp(this._wetnessCur, targetWet, clamp(dt * 2.5, 0, 1));
        const meshGroup = active?.group?.children?.[0];
        const leaves = meshGroup?.userData?.leaves;
        if (leaves) {
            leaves.visible = !this.reducedMotion;
            leaves.material.uniforms.uTime.value = this._elapsed;
        }
        const fu = meshGroup?.userData?.flameUniforms;
        if (fu) {
            fu.uTime.value = this.reducedMotion ? 0 : this._elapsed;
        }
        const pbrMats = meshGroup?.userData?.pbrMaterials;
        if (Array.isArray(pbrMats)) {
            const roughMul = lerp(1.0, 0.56, this._wetnessCur);
            const envBoost = lerp(1.0, 1.52, this._wetnessCur) * (key === 'day' ? 1.10 : key === 'sunset' ? 1.04 : 0.90);
            for (let i = 0; i < pbrMats.length; i++) {
                const m = pbrMats[i];
                m.roughness = (m.userData.baseRoughness ?? 1.0) * roughMul;
                m.envMapIntensity = (m.userData.baseEnvIntensity ?? 1.2) * envBoost;
            }
        }
        const pomU = meshGroup?.userData?.pomUniforms;
        if (pomU && this._curLightState?.sunPos && this.camera) {
            this._tmpSunView.copy(this._curLightState.sunPos).normalize().transformDirection(this.camera.matrixWorldInverse).normalize();
            pomU.uPomSunDirView.value.copy(this._tmpSunView);
        }

        // 2. 光影 3D 波浪 + 镜面反射水体着色器联动昼夜天色、流云与太阳角度
        const wu = meshGroup?.userData?.waterUniforms;
        if (wu) {
            wu.uTime.value = this.reducedMotion ? 0 : this._elapsed;
            if (this._curLightState?.sunPos) {
                wu.uSunDir.value.copy(this._curLightState.sunPos).normalize();
            }
            wu.uSkyTop.value.copy(this._curLightState.skyTop);
            wu.uSkyHorizon.value.copy(this._curLightState.skyHorizon);
            if (this._curLightState.cloudColor) wu.uCloudColor.value.copy(this._curLightState.cloudColor);
            wu.uCloudStrength.value = this._curLightState.cloudStrength ?? 0;
            wu.uBounceColor.value.setHex(sceneId === 'geode' ? 0x6cd8cc : key === 'day' ? 0x86e0e8 : 0xffb46c);
            if (key === 'day') {
                wu.uSunColor.value.setHex(0xfff6dc);
                wu.uShallowColor.value.setHex(0x1ea4b8);
                wu.uDeepColor.value.setHex(0x062a4c);
                wu.uSpecGain.value = 0.84;
            } else if (key === 'sunset') {
                wu.uSunColor.value.setHex(0xffcf88);
                wu.uShallowColor.value.setHex(0x1e6c88);
                wu.uDeepColor.value.setHex(0x071c3a);
                wu.uSpecGain.value = 0.74;
            } else if (key === 'night') {
                wu.uSunColor.value.setHex(0xc4e0ff);
                wu.uShallowColor.value.setHex(0x13466a);
                wu.uDeepColor.value.setHex(0x051126);
                wu.uSpecGain.value = 0.58;
            } else {
                const isGeode = sceneId === 'geode';
                wu.uSkyTop.value.setHex(isGeode ? 0x5a688c : 0x5c84b2);
                wu.uSkyHorizon.value.setHex(isGeode ? 0x262842 : 0x223850);
                wu.uSunColor.value.setHex(isGeode ? 0xd6d0f4 : 0xffc478);
                wu.uShallowColor.value.setHex(isGeode ? 0x1d8094 : 0x154d68);
                wu.uDeepColor.value.setHex(isGeode ? 0x061934 : 0x051226);
                wu.uSpecGain.value = 0.60;
            }
        }

        // 3. 体积丁达尔光束呼吸
        if (this._godRaysGroup) {
            const showRays = !this.transparentBg && this._weatherMode !== 'rain' && (key === 'day' || key === 'sunset');
            this._godRaysGroup.visible = showRays;
            if (showRays) {
                const rayColor = key === 'day' ? 0xfff0c4 : 0xffb46e;
                const baseOp = key === 'day' ? 0.088 : 0.076;
                const audioLift = (audio?.mid || 0) * 0.025;
                for (let i = 0; i < this._godRayMats.length; i++) {
                    const r = this._godRayMats[i];
                    r.mat.uniforms.uColor.value.setHex(rayColor);
                    r.mat.uniforms.uOpacity.value = baseOp + Math.sin(this._elapsed * 0.65 + r.phase) * 0.018 + audioLift;
                    if (!this.reducedMotion) {
                        r.mesh.position.x = r.baseX + Math.sin(this._elapsed * 0.32 + r.phase) * 0.08;
                    }
                }
            }
        }
    }

    dispose() {
        this._disposed = true;
        if (this._activeSceneObj?.group) {
            disposeObjectTree(this._activeSceneObj.group);
            this._activeSceneObj = null;
        }
        if (this._pendingSceneObj?.group) {
            disposeObjectTree(this._pendingSceneObj.group);
            this._pendingSceneObj = null;
        }
        if (this._plinthGroup) disposeObjectTree(this._plinthGroup);
        if (this._glassGroup) disposeObjectTree(this._glassGroup);
        if (this._skyDome) disposeObjectTree(this._skyDome);
        if (this._scanRing) disposeObjectTree(this._scanRing);
        if (this._godRaysGroup) disposeObjectTree(this._godRaysGroup);
        if (this._envMaps) {
            for (const rt of Object.values(this._envMaps)) {
                rt?.dispose?.();
            }
            this._envMaps = {};
        }
        if (this._pmrem) {
            this._pmrem.dispose();
            this._pmrem = null;
        }
        if (this._weatherPoints) disposeObjectTree(this._weatherPoints);
        if (this._rainLines) disposeObjectTree(this._rainLines);
        if (this._moteTex) this._moteTex.dispose();
        if (this._transSparks) disposeObjectTree(this._transSparks);
        if (this.post && typeof this.post.dispose === 'function') {
            this.post.dispose();
            this.post = null;
        }
        if (this.renderer) {
            this.renderer.dispose();
            this.renderer = null;
        }
    }
}
