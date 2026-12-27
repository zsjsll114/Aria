/* ============================================================
 * hakoniwa/postPipeline.js — 零外部依赖 WebGL2 电影级后处理管线
 *
 * 缩小实时 WebGL 与 Blender Cycles 建筑微缩影调差距的四通道合成管线：
 *   1. HDR HalfFloat 场景捕获 + 硬件 DepthTexture（完整保留荧光灯管/头灯/钢轨高光 >1.0 真实辐射度）；
 *   2. 半分辨率深度-法线 SSAO（12 采样螺旋半球遮蔽 + 双向保边双边滤波，在墙角/楼梯/闸机/轨道缝隙刻出实体暗影）；
 *   3. 双尺度物理 HDR Optical Bloom（1/2 紧密光晕 + 1/4 柔和镜片晕染，仅作用于真实自发光与强高光，绝不发糊）；
 *   4. 终极电影合成通道：FXAA 抗锯齿 + 亮度遮罩 AO 叠乘 + 双尺度 Bloom 叠加 +
 *      AgX 电影色调映射 + 暖中性胶片微调色 + 棚拍暗角 + 1/255 防色带胶片微颗粒。
 * ============================================================ */
import { THREE } from './threeRef.js';
import { logCatch } from '../../../services/log.js';

const FULLSCREEN_VERT = /* glsl */ `
out vec2 vUv;
void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** 通道 A：半分辨率深度重建 SSAO（12 采样旋转半球 + 远近范围衰减，彻底锚定所有 3D 接缝！） */
const SSAO_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uDepthTex;
uniform mat4 uInvProj;
uniform mat4 uProj;
uniform vec2 uResolution;
uniform float uRadius;
uniform float uBias;

vec3 viewPosFromDepth(vec2 uv, float d) {
    vec4 clip = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
    vec4 view = uInvProj * clip;
    return view.xyz / max(view.w, 1e-5);
}

float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

void main() {
    float depth = texture(uDepthTex, vUv).r;
    if (depth >= 0.9995) {
        outColor = vec4(1.0, depth, 0.0, 1.0);
        return;
    }

    vec3 P = viewPosFromDepth(vUv, depth);
    vec2 texel = 1.0 / uResolution;
    float dR = texture(uDepthTex, vUv + vec2(texel.x, 0.0)).r;
    float dL = texture(uDepthTex, vUv - vec2(texel.x, 0.0)).r;
    float dU = texture(uDepthTex, vUv + vec2(0.0, texel.y)).r;
    float dD = texture(uDepthTex, vUv - vec2(0.0, texel.y)).r;

    vec3 pR = viewPosFromDepth(vUv + vec2(texel.x, 0.0), dR);
    vec3 pL = viewPosFromDepth(vUv - vec2(texel.x, 0.0), dL);
    vec3 pU = viewPosFromDepth(vUv + vec2(0.0, texel.y), dU);
    vec3 pD = viewPosFromDepth(vUv - vec2(0.0, texel.y), dD);

    vec3 dPdx = (abs(pR.z - P.z) < abs(P.z - pL.z)) ? (pR - P) : (P - pL);
    vec3 dPdy = (abs(pU.z - P.z) < abs(P.z - pD.z)) ? (pU - P) : (P - pD);
    vec3 N = normalize(cross(dPdx, dPdy));
    if (dot(N, -P) < 0.0) N = -N;

    // 建立正交切空间 + 像素旋转角（消除规则条纹）
    float rot = hash12(gl_FragCoord.xy) * 6.2831853;
    vec3 randVec = normalize(vec3(cos(rot), sin(rot), 0.0));
    vec3 T = normalize(randVec - N * dot(randVec, N));
    vec3 B = cross(N, T);
    mat3 TBN = mat3(T, B, N);

    // 12 点黄金角半球核
    float occ = 0.0;
    const int SAMPLES = 12;
    for (int i = 0; i < SAMPLES; i++) {
        float fi = (float(i) + 0.5) / float(SAMPLES);
        float angle = float(i) * 2.3999632 + rot;
        float r = sqrt(fi);
        float z = mix(0.18, 0.92, fract(fi * 3.713));
        vec3 k = normalize(vec3(cos(angle) * r, sin(angle) * r, z));
        float scale = mix(0.22, 1.0, fi * fi);
        vec3 samplePos = P + (TBN * k) * (uRadius * scale);

        vec4 proj = uProj * vec4(samplePos, 1.0);
        vec2 sUv = (proj.xy / max(proj.w, 1e-5)) * 0.5 + 0.5;
        if (sUv.x < 0.0 || sUv.x > 1.0 || sUv.y < 0.0 || sUv.y > 1.0) continue;

        float sDepth = texture(uDepthTex, sUv).r;
        if (sDepth >= 0.9995) continue;
        vec3 P_s = viewPosFromDepth(sUv, sDepth);

        float diff = P_s.z - samplePos.z;
        float rangeCheck = smoothstep(0.0, 1.0, uRadius / max(abs(P.z - P_s.z), 1e-4));
        if (diff > uBias) {
            occ += rangeCheck * smoothstep(uBias, uBias + 0.14, diff);
        }
    }

    float ao = clamp(1.0 - (occ / float(SAMPLES)) * 1.45, 0.12, 1.0);
    outColor = vec4(ao, depth, 0.0, 1.0);
}
`;

/** 通道 B：深度保边双边滤波（平滑 SSAO 噪点且绝不跨物体边缘渗漏！） */
const AO_BLUR_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uAoTex;
uniform vec2 uDir;

void main() {
    vec2 center = texture(uAoTex, vUv).rg;
    float sum = center.r * 0.28;
    float wSum = 0.28;
    float weights[3];
    weights[0] = 0.20;
    weights[1] = 0.11;
    weights[2] = 0.05;

    for (int i = 1; i <= 3; i++) {
        float w = weights[i - 1];
        vec2 off = uDir * float(i);
        vec2 s1 = texture(uAoTex, vUv + off).rg;
        vec2 s2 = texture(uAoTex, vUv - off).rg;
        float w1 = w * exp(-abs(s1.g - center.g) * 420.0);
        float w2 = w * exp(-abs(s2.g - center.g) * 420.0);
        sum += s1.r * w1 + s2.r * w2;
        wSum += w1 + w2;
    }
    outColor = vec4(sum / max(wSum, 1e-4), center.g, 0.0, 1.0);
}
`;

/** 通道 C：HDR 软膝阈值高亮提取（只抽真实荧光管/头灯/尾灯/EXIT/钢轨强高光，绝不糊化普通墙面！） */
const BLOOM_EXTRACT_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uSceneTex;
uniform float uThreshold;
uniform float uKnee;

void main() {
    vec3 c = texture(uSceneTex, vUv).rgb;
    float br = max(c.r, max(c.g, c.b));
    float soft = br - uThreshold + uKnee;
    soft = clamp(soft, 0.0, 2.0 * uKnee);
    soft = soft * soft / max(4.0 * uKnee, 1e-4);
    float contrib = max(soft, br - uThreshold) / max(br, 1e-4);
    outColor = vec4(max(c * contrib, vec3(0.0)), 1.0);
}
`;

/** 通道 D：13-tap 超柔滑分离高斯模糊（彻底消灭细小高光点上的方格/十字块状伪影！） */
const BLUR_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uTex;
uniform vec2 uDir;

void main() {
    vec3 c = texture(uTex, vUv).rgb * 0.196482;
    c += (texture(uTex, vUv + uDir * 1.411765).rgb + texture(uTex, vUv - uDir * 1.411765).rgb) * 0.296907;
    c += (texture(uTex, vUv + uDir * 3.294118).rgb + texture(uTex, vUv - uDir * 3.294118).rgb) * 0.094470;
    c += (texture(uTex, vUv + uDir * 5.176471).rgb + texture(uTex, vUv - uDir * 5.176471).rgb) * 0.010381;
    outColor = vec4(c, 1.0);
}
`;

/** 通道 E：终极电影合成（严格线性 ACES Filmic 色调映射 + 单次 sRGB 输出 + FXAA + 亮度遮罩 SSAO + 光学 Bloom + 暖中性影调！） */
const COMPOSITE_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uSceneTex;
uniform sampler2D uAoTex;
uniform sampler2D uBloomHalf;
uniform sampler2D uBloomQuarter;
uniform sampler2D uDepthTex;
uniform mat4 uInvProj;
uniform vec2 uTexelSize;
uniform float uExposure;
uniform float uAoStrength;
uniform float uBloomStrength;
uniform float uVignette;
uniform float uWarmth;
uniform float uSaturation;
uniform float uContrast;
uniform float uInkStrength;
uniform vec3 uInkColor;
uniform vec3 uAoTint;

// 严格线性空间 ACES Filmic 色调映射（绝不抬灰暗部！保留深邃丝绒黑影棚与丝滑高光滚落）
vec3 acesLinearToneMap(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

float lumaOf(vec3 c) {
    return dot(c, vec3(0.299, 0.587, 0.114));
}

float viewDist(vec2 uv) {
    float d = texture(uDepthTex, uv).r;
    if (d >= 0.9995) return 1e4;
    vec4 clip = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
    vec4 view = uInvProj * clip;
    return -view.z / max(view.w, 1e-5);
}

// 风格化手办插画墨线检测（仅当 uInkStrength > 0 时激活，零影响写实场景！斜率补偿彻底杜绝斜平面假线与圆柱杂纹）
float computeStylizedInk(vec2 uv) {
    float zC = viewDist(uv);
    if (zC > 900.0) return 0.0;
    vec2 s = uTexelSize * 1.15;
    float zL = viewDist(uv - vec2(s.x, 0.0));
    float zR = viewDist(uv + vec2(s.x, 0.0));
    float zD = viewDist(uv - vec2(0.0, s.y));
    float zU = viewDist(uv + vec2(0.0, s.y));
    float zNW = viewDist(uv + vec2(-s.x, s.y));
    float zNE = viewDist(uv + vec2(s.x, s.y));
    float zSW = viewDist(uv + vec2(-s.x, -s.y));
    float zSE = viewDist(uv + vec2(s.x, -s.y));

    // 1. 最外侧微缩盒与天际线轮廓（水箱/天线/电线杆/屋顶/车辆/底座丝绒墨线！）
    if (max(max(max(zL, zR), max(zU, zD)), max(max(zNW, zNE), max(zSW, zSE))) > 900.0) {
        return 1.0;
    }

    float distScale = clamp(zC / 15.0, 0.45, 1.85);
    // 2. 斜率补偿前景遮挡轮廓（仅描在前景物体内沿，绝不在斜路面/墙面起假线，完美勾勒黑猫/交通锥/轮胎/绿叶/瓶罐轮廓！）
    float jH = max(
        max(0.0, (zR - zC) - max(0.0, zC - zL) * 1.55),
        max(0.0, (zL - zC) - max(0.0, zC - zR) * 1.55)
    );
    float jV = max(
        max(0.0, (zU - zC) - max(0.0, zC - zD) * 1.55),
        max(0.0, (zD - zC) - max(0.0, zC - zU) * 1.55)
    );
    float jD1 = max(
        max(0.0, (zNE - zC) - max(0.0, zC - zSW) * 1.55),
        max(0.0, (zSW - zC) - max(0.0, zC - zNE) * 1.55)
    );
    float jD2 = max(
        max(0.0, (zNW - zC) - max(0.0, zC - zSE) * 1.55),
        max(0.0, (zSE - zC) - max(0.0, zC - zNW) * 1.55)
    );
    float silJump = max(max(jH, jV), max(jD1, jD2));
    float silInk = smoothstep(0.068 * distScale, 0.21 * distScale, silJump);

    // 3. 二阶深度拉普拉斯折角线（精准识别 90° 建筑棱角与凹槽，斜平面二阶导恒为 0！）
    float lapH = abs(zL + zR - 2.0 * zC);
    float lapV = abs(zU + zD - 2.0 * zC);
    float lap = max(lapH, lapV);
    float creaseInk = smoothstep(0.042 * distScale, 0.135 * distScale, lap) * 0.56;

    return clamp(max(silInk, creaseInk), 0.0, 1.0);
}

vec3 shadeSceneRaw(vec3 col, vec3 aoTint, float aoOcc, vec3 bloomAdd, vec3 gradeMul) {
    float lum = lumaOf(col);
    // 发光体不受 AO 压暗，仅加深建筑与道具真实缝隙阴影！
    float aoMask = 1.0 - smoothstep(0.65, 1.45, lum);
    float occ = mix(1.0, aoOcc, aoMask);
    col *= mix(aoTint, vec3(1.0), occ);
    col += bloomAdd;
    col *= gradeMul;
    return acesLinearToneMap(max(col, vec3(0.0)));
}

float filmNoise(vec2 co) {
    return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
}

void main() {
    // 每像素仅采样一次 AO 与双尺度 Bloom（均已模糊处理），避免 FXAA 5~9 次采样重复 20~36 次贴图读取
    float aoRaw = (uAoStrength > 0.001) ? texture(uAoTex, vUv).r : 1.0;
    float aoOcc = mix(1.0, aoRaw, uAoStrength);
    vec3 bloomAdd = (uBloomStrength > 0.001)
        ? (texture(uBloomHalf, vUv).rgb * 0.44 + texture(uBloomQuarter, vUv).rgb * 0.56) * uBloomStrength
        : vec3(0.0);
    vec3 gradeMul = vec3(1.0 + uWarmth * 0.045, 1.0 + uWarmth * 0.012, 1.0 - uWarmth * 0.038) * uExposure;

    // 轻量高效 FXAA 3.11（邻域用快速 sqrt 近似感知亮度做边缘检测，pow 仅在最终输出执行一次）
    vec3 rgbM = shadeSceneRaw(texture(uSceneTex, vUv).rgb, uAoTint, aoOcc, bloomAdd, gradeMul);
    vec3 rgbNW = shadeSceneRaw(texture(uSceneTex, vUv + vec2(-uTexelSize.x, -uTexelSize.y)).rgb, uAoTint, aoOcc, bloomAdd, gradeMul);
    vec3 rgbNE = shadeSceneRaw(texture(uSceneTex, vUv + vec2(uTexelSize.x, -uTexelSize.y)).rgb, uAoTint, aoOcc, bloomAdd, gradeMul);
    vec3 rgbSW = shadeSceneRaw(texture(uSceneTex, vUv + vec2(-uTexelSize.x, uTexelSize.y)).rgb, uAoTint, aoOcc, bloomAdd, gradeMul);
    vec3 rgbSE = shadeSceneRaw(texture(uSceneTex, vUv + vec2(uTexelSize.x, uTexelSize.y)).rgb, uAoTint, aoOcc, bloomAdd, gradeMul);

    float lM = lumaOf(sqrt(rgbM));
    float lNW = lumaOf(sqrt(rgbNW));
    float lNE = lumaOf(sqrt(rgbNE));
    float lSW = lumaOf(sqrt(rgbSW));
    float lSE = lumaOf(sqrt(rgbSE));
    float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
    float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));

    vec3 mapped = rgbM;
    if (lMax - lMin > max(0.032, lMax * 0.085)) {
        vec2 dir = vec2(
            -((lNW + lNE) - (lSW + lSE)),
            ((lNW + lSW) - (lNE + lSE))
        );
        float dirReduce = max((lNW + lNE + lSW + lSE) * 0.03125, 0.0078125);
        float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
        dir = clamp(dir * rcpDirMin, vec2(-4.0), vec2(4.0)) * uTexelSize;

        vec3 rgbA = 0.5 * (
            shadeSceneRaw(texture(uSceneTex, vUv + dir * (1.0 / 3.0 - 0.5)).rgb, uAoTint, aoOcc, bloomAdd, gradeMul) +
            shadeSceneRaw(texture(uSceneTex, vUv + dir * (2.0 / 3.0 - 0.5)).rgb, uAoTint, aoOcc, bloomAdd, gradeMul)
        );
        vec3 rgbB = rgbA * 0.5 + 0.25 * (
            shadeSceneRaw(texture(uSceneTex, vUv + dir * -0.5).rgb, uAoTint, aoOcc, bloomAdd, gradeMul) +
            shadeSceneRaw(texture(uSceneTex, vUv + dir * 0.5).rgb, uAoTint, aoOcc, bloomAdd, gradeMul)
        );
        float lB = lumaOf(sqrt(rgbB));
        mapped = (lB < lMin || lB > lMax) ? rgbA : rgbB;
    }

    // 反差、饱和度与唯一一次线性→sRGB 伽马编码（每像素仅执行 1 次，省去 8~16 次 pow）
    mapped = pow(max(mapped, vec3(0.0)), vec3(uContrast));
    float mappedLum = lumaOf(mapped);
    mapped = mix(vec3(mappedLum), mapped, uSaturation);
    vec3 finalRgb = pow(clamp(mapped, 0.0, 1.0), vec3(1.0 / 2.2));

    // 可选风格化像素手办深靛轮廓墨线（仅 corner 启用，赋予所有曲面/建筑/黑猫/绿叶均一丝绒手绘轮廓！）
    if (uInkStrength > 0.001) {
        float ink = computeStylizedInk(vUv);
        finalRgb = mix(finalRgb, uInkColor, clamp(ink * uInkStrength, 0.0, 0.90));
    }

    // 棚拍柔和暗角（凸显悬浮在深黑影棚中的建筑微缩宝石盒！）
    vec2 centered = vUv - 0.5;
    float vig = 1.0 - dot(centered, centered) * uVignette;
    finalRgb *= clamp(vig, 0.58, 1.0);

    // 1/255 胶片微颗粒防暗部色带
    finalRgb += filmNoise(gl_FragCoord.xy) * 0.0045;
    outColor = vec4(clamp(finalRgb, 0.0, 1.0), 1.0);
}
`;

export class HakoniwaPostPipeline {
    /**
     * @param {THREE.WebGLRenderer} renderer
     */
    constructor(renderer, samples = 0) {
        this.renderer = renderer;
        this._samples = samples;
        this.supported = Boolean(renderer && renderer.capabilities && renderer.capabilities.isWebGL2);
        this._width = 0;
        this._height = 0;
        this._sceneRT = null;
        this._aoRT = null;
        this._aoBlurRT = null;
        this._bloomH1 = null;
        this._bloomH2 = null;
        this._bloomQ1 = null;
        this._bloomQ2 = null;
        this._invProj = new THREE.Matrix4();
        this._cachedProj = new Float32Array(16);
        this._hasCachedProj = false;

        this._quadScene = new THREE.Scene();
        this._quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        this._quadGeo = new THREE.PlaneGeometry(2, 2);
        this._quadMesh = new THREE.Mesh(this._quadGeo, null);
        this._quadMesh.frustumCulled = false;
        this._quadScene.add(this._quadMesh);

        this._ssaoMat = null;
        this._aoBlurMat = null;
        this._bloomExtMat = null;
        this._blurMat = null;
        this._compMat = null;

        if (this.supported) {
            this._initMaterials();
        }
    }

    _initMaterials() {
        const baseOpts = {
            glslVersion: THREE.GLSL3,
            vertexShader: FULLSCREEN_VERT,
            depthTest: false,
            depthWrite: false,
        };
        this._ssaoMat = new THREE.ShaderMaterial({
            ...baseOpts,
            fragmentShader: SSAO_FRAG,
            uniforms: {
                uDepthTex: { value: null },
                uInvProj: { value: new THREE.Matrix4() },
                uProj: { value: new THREE.Matrix4() },
                uResolution: { value: new THREE.Vector2(1, 1) },
                uRadius: { value: 0.68 },
                uBias: { value: 0.024 },
            },
        });
        this._aoBlurMat = new THREE.ShaderMaterial({
            ...baseOpts,
            fragmentShader: AO_BLUR_FRAG,
            uniforms: {
                uAoTex: { value: null },
                uDir: { value: new THREE.Vector2(1, 0) },
            },
        });
        this._bloomExtMat = new THREE.ShaderMaterial({
            ...baseOpts,
            fragmentShader: BLOOM_EXTRACT_FRAG,
            uniforms: {
                uSceneTex: { value: null },
                uThreshold: { value: 0.96 },
                uKnee: { value: 0.36 },
            },
        });
        this._blurMat = new THREE.ShaderMaterial({
            ...baseOpts,
            fragmentShader: BLUR_FRAG,
            uniforms: {
                uTex: { value: null },
                uDir: { value: new THREE.Vector2(1, 0) },
            },
        });
        this._compMat = new THREE.ShaderMaterial({
            ...baseOpts,
            fragmentShader: COMPOSITE_FRAG,
            uniforms: {
                uSceneTex: { value: null },
                uAoTex: { value: null },
                uBloomHalf: { value: null },
                uBloomQuarter: { value: null },
                uDepthTex: { value: null },
                uInvProj: { value: new THREE.Matrix4() },
                uTexelSize: { value: new THREE.Vector2(1, 1) },
                uExposure: { value: 1.08 },
                uAoStrength: { value: 0.72 },
                uBloomStrength: { value: 0.42 },
                uVignette: { value: 0.48 },
                uWarmth: { value: 1.0 },
                uSaturation: { value: 1.0 },
                uContrast: { value: 1.06 },
                uInkStrength: { value: 0.0 },
                uInkColor: { value: new THREE.Vector3(0.145, 0.105, 0.235) },
                uAoTint: { value: new THREE.Vector3(0.0, 0.0, 0.0) },
            },
        });
    }

    _disposeTargets() {
        const list = [
            this._sceneRT, this._aoRT, this._aoBlurRT,
            this._bloomH1, this._bloomH2, this._bloomQ1, this._bloomQ2,
        ];
        for (const rt of list) {
            if (!rt) continue;
            try {
                if (rt.depthTexture) rt.depthTexture.dispose();
                rt.dispose();
            } catch (e) {
                logCatch('hakoniwa', e);
            }
        }
        this._sceneRT = null;
        this._aoRT = null;
        this._aoBlurRT = null;
        this._bloomH1 = null;
        this._bloomH2 = null;
        this._bloomQ1 = null;
        this._bloomQ2 = null;
    }

    ensureSize(width, height) {
        if (!this.supported) return false;
        const w = Math.max(64, Math.round(width));
        const h = Math.max(64, Math.round(height));
        if (this._sceneRT && this._width === w && this._height === h) return true;

        this._disposeTargets();
        this._width = w;
        this._height = h;

        const hw = Math.max(32, Math.floor(w / 2));
        const hh = Math.max(32, Math.floor(h / 2));
        const qw = Math.max(16, Math.floor(w / 4));
        const qh = Math.max(16, Math.floor(h / 4));

        const hdrOpts = {
            type: THREE.HalfFloatType,
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            depthBuffer: false,
            stencilBuffer: false,
        };
        const aoOpts = {
            type: THREE.HalfFloatType,
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            depthBuffer: false,
            stencilBuffer: false,
        };

        try {
            const depthTex = new THREE.DepthTexture(w, h);
            depthTex.type = THREE.UnsignedIntType;
            depthTex.format = THREE.DepthFormat;
            this._sceneRT = new THREE.WebGLRenderTarget(w, h, {
                // 几何细节只在首通道多重采样，后处理仍使用普通纹理。
                samples: w * h <= 4000000 ? this._samples : 0,
                type: THREE.HalfFloatType,
                minFilter: THREE.LinearFilter,
                magFilter: THREE.LinearFilter,
                depthBuffer: true,
                stencilBuffer: false,
                depthTexture: depthTex,
            });
            this._aoRT = new THREE.WebGLRenderTarget(hw, hh, aoOpts);
            this._aoBlurRT = new THREE.WebGLRenderTarget(hw, hh, aoOpts);
            this._bloomH1 = new THREE.WebGLRenderTarget(hw, hh, hdrOpts);
            this._bloomH2 = new THREE.WebGLRenderTarget(hw, hh, hdrOpts);
            this._bloomQ1 = new THREE.WebGLRenderTarget(qw, qh, hdrOpts);
            this._bloomQ2 = new THREE.WebGLRenderTarget(qw, qh, hdrOpts);
            return true;
        } catch (e) {
            logCatch('hakoniwa', e);
            this.supported = false;
            this._disposeTargets();
            return false;
        }
    }

    _runQuad(mat, target) {
        this._quadMesh.material = mat;
        this.renderer.setRenderTarget(target);
        this.renderer.render(this._quadScene, this._quadCam);
    }

    /** 异步并行预编译 5 个后处理着色器（KHR_parallel_shader_compile，零主线程阻塞） */
    warmUpAsync() {
        if (!this.supported || !this.renderer || typeof this.renderer.compileAsync !== 'function') {
            return Promise.resolve();
        }
        if (this._warmPromise) return this._warmPromise;
        const s = new THREE.Scene();
        for (const m of [this._ssaoMat, this._aoBlurMat, this._bloomExtMat, this._blurMat, this._compMat]) {
            if (m) s.add(new THREE.Mesh(this._quadGeo, m));
        }
        this._warmPromise = this.renderer.compileAsync(s, this._quadCam).catch((e) => {
            logCatch('hakoniwa.postWarm', e);
        });
        return this._warmPromise;
    }

    /**
     * 执行完整 HDR 电影级后处理渲染
     * @param {THREE.Scene} scene
     * @param {THREE.Camera} camera
     * @param {Object} cfg { exposure, aoStrength, aoRadius, bloomStrength, bloomThreshold, vignette, warmth }
     */
    render(scene, camera, cfg = {}) {
        if (!this._sizeVec) this._sizeVec = new THREE.Vector2();
        const size = this._sizeVec;
        this.renderer.getDrawingBufferSize(size);
        if (!this.ensureSize(size.x, size.y)) {
            this.renderer.render(scene, camera);
            return;
        }

        const prevTone = this.renderer.toneMapping;
        const prevExp = this.renderer.toneMappingExposure;

        try {
            // 1. 线性 HDR 场景 + 深度渲染
            this.renderer.toneMapping = THREE.NoToneMapping;
            this.renderer.setRenderTarget(this._sceneRT);
            this.renderer.clear();
            this.renderer.render(scene, camera);

            const hw = this._aoRT.width;
            const hh = this._aoRT.height;
            const qw = this._bloomQ1.width;
            const qh = this._bloomQ1.height;

            const aoStrength = cfg.aoStrength ?? cfg.aoIntensity ?? 0.72;
            const bloomStrength = cfg.bloomStrength ?? 0.42;
            const inkStrength = cfg.inkStrength ?? 0.0;
            const useAo = aoStrength > 0.001;
            const useBloom = bloomStrength > 0.001;

            // 仅在投影矩阵实际变化时重算逆矩阵（绝大多数帧直接复用）
            if (useAo || inkStrength > 0.001) {
                const pe = camera.projectionMatrix.elements;
                let dirty = !this._hasCachedProj;
                if (!dirty) {
                    for (let i = 0; i < 16; i++) {
                        if (pe[i] !== this._cachedProj[i]) { dirty = true; break; }
                    }
                }
                if (dirty) {
                    this._cachedProj.set(pe);
                    this._invProj.copy(camera.projectionMatrix).invert();
                    this._hasCachedProj = true;
                }
            }

            // 2. 半分辨率深度-法线 SSAO + 双边滤波（关闭 AO 时整段跳过，省 3 次全/半屏 Pass）
            if (useAo) {
                this._ssaoMat.uniforms.uDepthTex.value = this._sceneRT.depthTexture;
                this._ssaoMat.uniforms.uInvProj.value.copy(this._invProj);
                this._ssaoMat.uniforms.uProj.value.copy(camera.projectionMatrix);
                this._ssaoMat.uniforms.uResolution.value.set(hw, hh);
                this._ssaoMat.uniforms.uRadius.value = cfg.aoRadius ?? 0.68;
                this._ssaoMat.uniforms.uBias.value = cfg.aoBias ?? 0.024;
                this._runQuad(this._ssaoMat, this._aoRT);

                this._aoBlurMat.uniforms.uAoTex.value = this._aoRT.texture;
                this._aoBlurMat.uniforms.uDir.value.set(1.0 / hw, 0.0);
                this._runQuad(this._aoBlurMat, this._aoBlurRT);

                this._aoBlurMat.uniforms.uAoTex.value = this._aoBlurRT.texture;
                this._aoBlurMat.uniforms.uDir.value.set(0.0, 1.0 / hh);
                this._runQuad(this._aoBlurMat, this._aoRT);
            }

            // 3. HDR 软膝提取 + 双尺度光晕（关闭 Bloom 时整段跳过，省 5 次 Pass）
            if (useBloom) {
                this._bloomExtMat.uniforms.uSceneTex.value = this._sceneRT.texture;
                this._bloomExtMat.uniforms.uThreshold.value = cfg.bloomThreshold ?? 1.38;
                this._bloomExtMat.uniforms.uKnee.value = 0.32;
                this._runQuad(this._bloomExtMat, this._bloomH1);

                this._blurMat.uniforms.uTex.value = this._bloomH1.texture;
                this._blurMat.uniforms.uDir.value.set(1.1 / hw, 0.0);
                this._runQuad(this._blurMat, this._bloomH2);
                this._blurMat.uniforms.uTex.value = this._bloomH2.texture;
                this._blurMat.uniforms.uDir.value.set(0.0, 1.1 / hh);
                this._runQuad(this._blurMat, this._bloomH1);

                this._blurMat.uniforms.uTex.value = this._bloomH1.texture;
                this._blurMat.uniforms.uDir.value.set(1.65 / qw, 0.0);
                this._runQuad(this._blurMat, this._bloomQ1);
                this._blurMat.uniforms.uTex.value = this._bloomQ1.texture;
                this._blurMat.uniforms.uDir.value.set(0.0, 1.65 / qh);
                this._runQuad(this._blurMat, this._bloomQ2);
            }

            // 4. 终极电影合成输出到屏幕
            this._compMat.uniforms.uSceneTex.value = this._sceneRT.texture;
            this._compMat.uniforms.uAoTex.value = this._aoRT.texture;
            this._compMat.uniforms.uBloomHalf.value = this._bloomH1.texture;
            this._compMat.uniforms.uBloomQuarter.value = this._bloomQ2.texture;
            this._compMat.uniforms.uDepthTex.value = this._sceneRT.depthTexture;
            this._compMat.uniforms.uInvProj.value.copy(this._invProj);
            this._compMat.uniforms.uTexelSize.value.set(1.0 / this._width, 1.0 / this._height);
            this._compMat.uniforms.uExposure.value = cfg.exposure ?? prevExp ?? 1.08;
            this._compMat.uniforms.uAoStrength.value = useAo ? aoStrength : 0.0;
            this._compMat.uniforms.uBloomStrength.value = useBloom ? bloomStrength : 0.0;
            this._compMat.uniforms.uVignette.value = cfg.vignette ?? cfg.vignetteStrength ?? 0.48;
            this._compMat.uniforms.uWarmth.value = cfg.warmth ?? 1.0;
            this._compMat.uniforms.uSaturation.value = cfg.saturation ?? 1.0;
            this._compMat.uniforms.uContrast.value = cfg.contrast ?? 1.06;
            this._compMat.uniforms.uInkStrength.value = inkStrength;
            if (Array.isArray(cfg.inkColor) && cfg.inkColor.length === 3) {
                this._compMat.uniforms.uInkColor.value.set(cfg.inkColor[0], cfg.inkColor[1], cfg.inkColor[2]);
            } else {
                this._compMat.uniforms.uInkColor.value.set(0.145, 0.105, 0.235);
            }
            if (Array.isArray(cfg.aoTint) && cfg.aoTint.length === 3) {
                this._compMat.uniforms.uAoTint.value.set(cfg.aoTint[0], cfg.aoTint[1], cfg.aoTint[2]);
            } else {
                this._compMat.uniforms.uAoTint.value.set(0.0, 0.0, 0.0);
            }
            this._runQuad(this._compMat, null);
        } finally {
            this.renderer.setRenderTarget(null);
            this.renderer.toneMapping = prevTone;
            this.renderer.toneMappingExposure = prevExp;
        }
    }

    dispose() {
        this._disposeTargets();
        const mats = [this._ssaoMat, this._aoBlurMat, this._bloomExtMat, this._blurMat, this._compMat];
        for (const m of mats) {
            if (m) {
                try { m.dispose(); } catch (e) { logCatch('hakoniwa', e); }
            }
        }
        if (this._quadGeo) {
            try { this._quadGeo.dispose(); } catch (e) { logCatch('hakoniwa', e); }
        }
    }
}
