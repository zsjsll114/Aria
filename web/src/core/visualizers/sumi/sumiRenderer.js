/* ============================================================
 * sumiRenderer.js — 「浮墨 · Sumi」极简宋画水墨山水 × 生宣毛细渗墨渲染器
 *
 * 克制、空灵、计白当黑：
 *   1. Pass A (Sim): 双缓冲 Ping-Pong 生宣毛细渗墨流场（轻透晕染，永不压脏字迹）；
 *   2. Pass B (Display):
 *      - 手工生宣抄纸纤维与冷暖装裱柔晕，上方留出 62%+ 极净留白天空承托书法歌词；
 *      - 远天极淡晓日/孤月微晕（暗夜于江面映出轻柔波光）；
 *      - 五层空灵宋画「斧劈皴」叠嶂远山 + 层间流动白岚云海 + 底部平镜江水倒影（绝无生硬亭台贴纸）；
 *      - 轻柔毛细渗墨云气与稀疏洒金微尘。
 * ============================================================ */
import { logCatch } from '../../../services/log.js';

const QUAD_VS = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
    vec2 p = POS[gl_VertexID];
    vUv = p * 0.5 + 0.5;
    gl_Position = vec4(p, 0.0, 1.0);
}
`;

const SIM_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outState;

uniform sampler2D uPrev;
uniform vec2 uTexel;
uniform float uTime;
uniform float uDt;
uniform float uBleed;
uniform float uAudio;
uniform vec4 uDropA;
uniform vec4 uDropB;
uniform float uDropPigment;

float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
        mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
        f.y
    );
}

void main() {
    float dt = clamp(uDt, 0.004, 0.05);

    vec2 flowUv = vUv * vec2(3.6, 2.5) + vec2(uTime * 0.042, -uTime * 0.022);
    float n1 = vnoise(flowUv);
    float n2 = vnoise(flowUv + vec2(5.2, 1.3));
    // 旋度微流：墨韵在宣纸纤维间轻柔卷舒飘散，不僵直下坠
    vec2 vel = (vec2(n1 - 0.46, n2 - 0.42) * (0.48 + uAudio * 0.65)) * uTexel * (4.4 + uBleed * 10.5);

    vec4 center = texture(uPrev, vUv - vel * dt * 22.0);
    float wet = center.g;

    float fibX = 0.70 + 0.60 * vnoise(vUv * vec2(150.0, 32.0));
    float fibY = 0.70 + 0.60 * vnoise(vUv * vec2(32.0, 150.0));
    vec4 sL = texture(uPrev, vUv - vec2(uTexel.x, 0.0));
    vec4 sR = texture(uPrev, vUv + vec2(uTexel.x, 0.0));
    vec4 sD = texture(uPrev, vUv - vec2(0.0, uTexel.y));
    vec4 sU = texture(uPrev, vUv + vec2(0.0, uTexel.y));

    float wSum = fibX * 2.0 + fibY * 2.0;
    vec4 avg = (fibX * (sL + sR) + fibY * (sD + sU)) / max(wSum, 0.001);

    float diffRate = clamp(wet * (0.16 + uBleed * 0.46) * dt * 30.0, 0.0, 0.48);
    float ink = mix(center.r, avg.r, diffRate);
    float pig = mix(center.b, avg.b, diffRate * 0.88);
    float nextWet = mix(wet, avg.g, diffRate * 0.76);

    float grad = abs(sR.r - sL.r) + abs(sU.r - sD.r);
    float edgeAccum = center.a * (1.0 - dt * 0.14) + smoothstep(0.025, 0.20, grad) * wet * dt * 1.95;

    nextWet = max(0.0, nextWet - dt * (0.24 - uBleed * 0.07));
    float fade = mix(0.24, 0.09, smoothstep(0.0, 0.36, nextWet));
    ink = max(0.0, ink - dt * fade * (0.36 + ink * 0.84));
    pig = max(0.0, pig - dt * 0.12);

    float aspect = uTexel.y / max(uTexel.x, 1e-6);
    if (uDropA.w > 0.001) {
        vec2 dA = (vUv - uDropA.xy) * vec2(aspect, 1.0);
        float jitter = 0.72 + 0.54 * vnoise(vUv * 36.0 + uTime * 1.6);
        float rA = length(dA) / max(uDropA.z * jitter, 0.005);
        float blobA = exp(-rA * rA * 2.15) * uDropA.w;
        ink = min(1.18, ink + blobA * 0.82);
        nextWet = min(1.0, nextWet + blobA * 1.12);
        pig = min(1.0, pig + blobA * uDropPigment);
    }
    if (uDropB.w > 0.001) {
        vec2 dB = (vUv - uDropB.xy) * vec2(aspect, 1.0);
        float jitter = 0.72 + 0.54 * vnoise(vUv * 46.0 - uTime * 1.3);
        float rB = length(dB) / max(uDropB.z * jitter, 0.005);
        float blobB = exp(-rB * rB * 2.35) * uDropB.w;
        ink = min(1.18, ink + blobB * 0.66);
        nextWet = min(1.0, nextWet + blobB * 0.96);
        pig = min(1.0, pig + blobB * 0.58);
    }

    outState = vec4(clamp(ink, 0.0, 1.15), clamp(nextWet, 0.0, 1.0), clamp(pig, 0.0, 1.0), clamp(edgeAccum, 0.0, 1.0));
}
`;

const DISPLAY_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSim;
uniform vec2 uResolution;
uniform float uTime;
uniform float uAudio;
uniform float uGold;
uniform float uLandscape;
uniform float uIsLight;
uniform float uScrollPan;
uniform vec2 uPointer;
uniform vec3 uPaper;
uniform vec3 uPaperEdge;
uniform vec3 uInkDeep;
uniform vec3 uInkMid;
uniform vec3 uPigment;
uniform vec3 uMountain;
uniform vec3 uGoldCol;

float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
}

float vnoise(vec2 p) {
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
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 4; i++) {
        v += a * vnoise(p);
        p = rot * p * 2.04 + vec2(11.7, 7.3);
        a *= 0.5;
    }
    return v;
}

float monumentalPeak(float x, float seed, float freq, float layerIdx) {
    float h = 0.0;
    float amp = 0.56;
    float f = freq;
    for (int i = 0; i < 5; i++) {
        float n = vnoise(vec2(x * f + seed, seed * 0.43 + float(i) * 3.7));
        float ridge = 1.0 - abs(n * 2.0 - 1.0);
        ridge = pow(ridge, i == 0 ? 1.75 : 2.15);
        h += ridge * amp;
        f *= 2.14;
        amp *= 0.46;
    }
    float macroWave = 0.56 + 0.44 * smoothstep(0.10, 0.88, vnoise(vec2(x * 0.34 + seed * 0.7, layerIdx * 2.1)));
    float spire = exp(-pow(fract(x * 0.24 + seed * 0.13) - 0.5, 2.0) * 32.0) * 0.30;
    return h * macroWave + spire * (1.0 - layerIdx * 0.18);
}

vec3 sampleShanShui(vec2 uv, float aspect, float pan, float px) {
    vec3 col = mix(uPaper, uPaperEdge, smoothstep(0.18, 1.28, length((uv - 0.5) * vec2(aspect * 0.72, 0.96))));

    // 远天极轻淡孤月 / 晓日微晕（随乐声极轻柔呼吸，与左岸题诗遥相呼应）
    vec2 moonPos = vec2(0.79 - px * 0.16, 0.79);
    float dMoon = length((uv - moonPos) * vec2(aspect, 1.0));
    float moonBreath = 1.0 + uAudio * 0.16 + sin(uTime * 0.45) * 0.04;
    float moonDisc = smoothstep(0.050, 0.038, dMoon);
    float moonHalo = exp(-dMoon * 6.2) * (uIsLight > 0.5 ? 0.13 : 0.30) * moonBreath;
    float moonCloud = 0.84 + 0.16 * fbm(uv * vec2(5.6, 8.0) + vec2(uTime * 0.022, 0.0));
    vec3 celestialCol = uIsLight > 0.5
        ? mix(uPaper, vec3(0.84, 0.39, 0.27), 0.25)
        : mix(uGoldCol, vec3(0.95, 0.97, 1.0), 0.74);
    col = mix(col, celestialCol, clamp((moonDisc * (uIsLight > 0.5 ? 0.22 : 0.56) + moonHalo) * moonCloud, 0.0, 0.74));

    // 高空极淡游岚，保留大面积清净留白
    float skyMist = fbm(vec2(uv.x * 2.1 - uTime * 0.018 + pan * 0.05, uv.y * 5.2));
    float skyMask = smoothstep(0.42, 0.90, uv.y) * smoothstep(0.42, 0.82, skyMist);
    col = mix(col, mix(uPaper, vec3(1.0), uIsLight > 0.5 ? 0.28 : 0.05), skyMask * (0.14 + uAudio * 0.06));

    // 五层纯净宋画叠嶂远山（适度沉于画面下三分之一，令中上方 62% 留白彻底舒展）
    for (int layer = 0; layer < 5; layer++) {
        float fl = float(layer);
        float drift = pan * (0.10 + fl * 0.08) + uTime * (0.0036 + fl * 0.0022) + px * (0.20 + fl * 0.26);
        float baseH = 0.258 - fl * 0.022;
        float ampH = 0.205 - fl * 0.024;
        float sx = uv.x * aspect + drift;
        float rH = baseH + monumentalPeak(sx, 1.9 + fl * 6.3, 0.62 + fl * 0.30, fl) * ampH;

        // 画面中央自然形成开阔江谷气口
        float centerOpen = 1.0 - 0.26 * exp(-pow((uv.x - 0.50) * 3.0, 2.0));
        rH = 0.185 + (rH - 0.185) * centerOpen;

        float mask = 1.0 - smoothstep(rH - 0.006, rH + 0.0025, uv.y);
        if (mask > 0.001) {
            float depthFromTop = clamp((rH - uv.y) / max(0.05, ampH * 0.88), 0.0, 1.0);
            float ridgeCrest = exp(-depthFromTop * 4.2);
            float fogFade = smoothstep(0.185, rH - 0.008, uv.y);

            // 宋画斧劈皴斜向山石肌理
            float cun = fbm(vec2(sx * 8.0 + uv.y * 5.4, uv.y * 26.0 + fl * 4.5));
            float rockShade = mix(0.76, 1.16, smoothstep(0.28, 0.78, cun));

            vec3 farTint = mix(uPaper, uPigment, 0.24 + fl * 0.11);
            vec3 nearTint = mix(uPigment, uMountain, 0.32 + fl * 0.18);
            vec3 mtCol = mix(farTint, nearTint, ridgeCrest * 0.84 + fl * 0.07) * rockShade;

            float cloudBand = fbm(vec2(uv.x * 2.8 + uTime * (0.016 + fl * 0.005) + fl * 2.1, uv.y * 7.8));
            float mistCut = mix(0.18, 1.0, fogFade * smoothstep(0.22, 0.74, cloudBand + 0.28));
            float layerAlpha = mask * mistCut * (0.18 + fl * 0.145) * uLandscape;
            col = mix(col, mtCol, clamp(layerAlpha, 0.0, 0.84));
        }

        if (layer == 1 || layer == 3) {
            float yBand = 0.245 - fl * 0.016;
            float fogWave = fbm(vec2(uv.x * 2.4 - uTime * (0.024 + fl * 0.008) - pan * 0.06, uv.y * 8.5 + fl * 3.1));
            float bandMask = exp(-pow((uv.y - yBand) * 15.5, 2.0)) * smoothstep(0.28, 0.74, fogWave);
            col = mix(col, mix(uPaper, vec3(1.0), uIsLight > 0.5 ? 0.40 : 0.07), bandMask * (0.44 + uAudio * 0.12) * uLandscape);
        }
    }
    return col;
}

void main() {
    vec2 uv = vUv;
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 pCentered = (uv - 0.5) * vec2(aspect, 1.0);
    float rad = length(pCentered * vec2(0.74, 0.96));
    float px = uPointer.x * 0.045;

    // 1. 宣纸底色 + 宋画叠嶂远山 + 底部平镜江水倒影
    vec3 col;
    float waterLine = 0.192;
    if (uLandscape > 0.01) {
        if (uv.y >= waterLine) {
            col = sampleShanShui(uv, aspect, uScrollPan, px);
        } else {
            float dist = waterLine - uv.y;
            float waveAmp = 0.0028 + uAudio * 0.0016;
            float ripple = sin(uv.x * 40.0 + uTime * 1.3) * waveAmp + sin(dist * 100.0 - uTime * 2.0) * waveAmp * 0.8;
            vec2 reflUv = vec2(uv.x + ripple * 2.0, waterLine + dist * 1.15 + ripple);
            vec3 refl = sampleShanShui(reflUv, aspect, uScrollPan, px);
            float sheen = smoothstep(0.46, 0.86, vnoise(vec2(uv.x * 16.0 - uTime * 0.12, dist * 48.0)));
            vec3 waterBase = mix(uPaper, uPaperEdge, 0.34);
            col = mix(waterBase, refl, 0.58 * smoothstep(0.19, 0.006, dist));
            col = mix(col, uPaper, sheen * 0.15);

            if (uIsLight < 0.5) {
                float moonX = 0.79 - px * 0.16;
                float dx = abs(uv.x - moonX + sin(dist * 62.0 + uTime * 2.4) * (0.012 + uAudio * 0.005));
                float shimmer = exp(-dx * 15.5) * smoothstep(0.19, 0.01, dist) * (0.55 + 0.45 * sin(dist * 135.0 - uTime * 3.6));
                col += mix(uGoldCol, vec3(0.95, 0.97, 1.0), 0.55) * shimmer * (0.26 + uAudio * 0.16);
            }

            float shoreGlow = exp(-dist * 88.0);
            col = mix(col, mix(uPaper, uGoldCol, 0.12), shoreGlow * 0.38);
        }
    } else {
        col = mix(uPaper, uPaperEdge, smoothstep(0.18, 1.15, rad));
    }

    // 2. 生宣纵横手工抄纸细纤维质感
    float fiberH = vnoise(uv * vec2(260.0, 34.0)) - 0.5;
    float fiberV = vnoise(uv * vec2(38.0, 220.0)) - 0.5;
    float cloudGrain = fbm(uv * vec2(5.2, 4.0)) - 0.5;
    col += ((fiberH * 0.55 + fiberV * 0.45) * 0.024 + cloudGrain * 0.024) * (uIsLight > 0.5 ? 1.0 : 0.40);

    // 3. 轻透生宣毛细渗墨云气（极克制通透，烘托文字而不压脏纸面）
    vec4 sim = texture(uSim, uv);
    float ink = sim.r;
    float wet = sim.g;
    float pig = sim.b;
    float edge = sim.a;

    float paperMod = 0.84 + 0.32 * fbm(uv * vec2(18.0, 14.0));
    float wash = smoothstep(0.03, 0.92, ink * paperMod);
    float core = smoothstep(0.36, 1.08, ink * paperMod);
    vec3 inkCol = mix(uInkMid, uPigment, clamp(pig * 0.88, 0.0, 1.0));
    inkCol = mix(inkCol, uInkDeep, core * 0.44);
    // 生宣墨边水线（咖啡环式毛细晕边）
    float ringTone = edge * (1.0 - core * 0.62) * 0.28;
    float maxInkAlpha = uIsLight > 0.5 ? 0.30 : 0.44;
    float inkAlpha = clamp(wash * (uIsLight > 0.5 ? 0.25 : 0.36) + ringTone, 0.0, maxInkAlpha);
    col = mix(col, inkCol, inkAlpha);

    // 4. 极稀疏洒金宣纸微尘（随山风缓慢斜飘、随声韵轻闪烁，绝不杂乱）
    if (uGold > 0.01) {
        vec2 gScale = vec2(24.0, 15.0);
        vec2 gUv = uv * gScale + vec2(uTime * 0.055 + uScrollPan * 0.12, -uTime * 0.105);
        vec2 gid = floor(gUv);
        vec2 gf = fract(gUv) - 0.5;
        float rnd = hash21(gid + 19.3);
        float goldAccum = 0.0;
        if (rnd > 0.952) {
            vec2 off = vec2(hash21(gid + 3.1) - 0.5, hash21(gid + 7.7) - 0.5) * 0.55;
            float d = length(gf - off);
            float twinkle = 0.45 + 0.55 * sin(uTime * (1.8 + rnd * 3.2) + rnd * 25.0);
            goldAccum = smoothstep(0.088, 0.014, d) * twinkle * (1.0 + uAudio * 0.32);
        }
        float kintsugiEdge = edge * wet * 0.24 * (0.55 + uAudio * 0.65);
        float gMask = clamp((goldAccum * 0.56 + kintsugiEdge) * uGold, 0.0, 0.68);
        col = mix(col, uGoldCol, gMask);
    }

    // 5. 温润卷轴四周轻暗角
    float vig = smoothstep(0.95, 0.18, rad);
    col *= mix(0.90, 1.0, vig);

    fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        const info = gl.getShaderInfoLog(sh) || 'unknown';
        logCatch('sumi', new Error(`GLSL compile failed: ${info}`));
        gl.deleteShader(sh);
        return null;
    }
    return sh;
}

function createProgram(gl, vsSrc, fsSrc) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) {
        if (vs) gl.deleteShader(vs);
        if (fs) gl.deleteShader(fs);
        return null;
    }
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        gl.deleteProgram(prog);
        return null;
    }
    return prog;
}

function createSimTarget(gl, w, h) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    if (!ok) {
        gl.deleteFramebuffer(fbo);
        gl.deleteTexture(tex);
        return null;
    }
    return { tex, fbo, w, h };
}

export class SumiFluidRenderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.gl = null;
        this.isWebGL = false;
        this.ctx2d = null;
        this._vao = null;
        this._simProg = null;
        this._dispProg = null;
        this._uSim = {};
        this._uDisp = {};
        this._targets = [null, null];
        this._ping = 0;
        this._simW = 288;
        this._simH = 162;
        this._pendingDrops = [];
        this._fallbackDrops = [];
        this._width = 800;
        this._height = 600;
        this._dpr = 1;
        this._contextLost = false;
        this._onLost = null;
        this._onRestored = null;
    }

    init(isPreview = false) {
        if (!this.canvas) return false;
        this._simW = isPreview ? 160 : 288;
        this._simH = isPreview ? 96 : 162;
        const isSw = Boolean(
            (typeof window !== 'undefined' && window.__isSoftwareRenderer)
            || (typeof document !== 'undefined' && document.documentElement && document.documentElement.classList.contains('is-software-renderer'))
        );
        /* ★ 虚拟机 / 纯 CPU 软件渲染：跳过双 pass WebGL2 FBO 流体模拟，走预烘焙宣纸远山高速 2D 引擎稳 60fps+ */
        const ok = isSw ? false : this._initWebGL();
        if (!ok) {
            this.isWebGL = false;
            try {
                this.ctx2d = this.canvas.getContext('2d', { alpha: false });
            } catch (e) {
                logCatch('sumi', e);
            }
        }
        return ok;
    }

    _initWebGL() {
        try {
            const gl = this.canvas.getContext('webgl2', {
                alpha: false,
                antialias: false,
                depth: false,
                stencil: false,
                powerPreference: 'high-performance',
                preserveDrawingBuffer: false,
            });
            if (!gl) return false;

            const simProg = createProgram(gl, QUAD_VS, SIM_FS);
            const dispProg = createProgram(gl, QUAD_VS, DISPLAY_FS);
            if (!simProg || !dispProg) {
                if (simProg) gl.deleteProgram(simProg);
                if (dispProg) gl.deleteProgram(dispProg);
                return false;
            }
            const t0 = createSimTarget(gl, this._simW, this._simH);
            const t1 = createSimTarget(gl, this._simW, this._simH);
            if (!t0 || !t1) {
                if (t0) { gl.deleteFramebuffer(t0.fbo); gl.deleteTexture(t0.tex); }
                if (t1) { gl.deleteFramebuffer(t1.fbo); gl.deleteTexture(t1.tex); }
                gl.deleteProgram(simProg);
                gl.deleteProgram(dispProg);
                return false;
            }

            this.gl = gl;
            this.isWebGL = true;
            this._simProg = simProg;
            this._dispProg = dispProg;
            this._targets = [t0, t1];
            this._vao = gl.createVertexArray();
            this._ping = 0;

            for (const name of ['uPrev', 'uTexel', 'uTime', 'uDt', 'uBleed', 'uAudio', 'uDropA', 'uDropB', 'uDropPigment']) {
                this._uSim[name] = gl.getUniformLocation(simProg, name);
            }
            for (const name of [
                'uSim', 'uResolution', 'uTime', 'uAudio', 'uGold', 'uLandscape',
                'uIsLight', 'uScrollPan', 'uPointer',
                'uPaper', 'uPaperEdge', 'uInkDeep', 'uInkMid',
                'uPigment', 'uMountain', 'uGoldCol',
            ]) {
                this._uDisp[name] = gl.getUniformLocation(dispProg, name);
            }

            for (const t of this._targets) {
                gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
                gl.viewport(0, 0, t.w, t.h);
                gl.clearColor(0, 0, 0, 0);
                gl.clear(gl.COLOR_BUFFER_BIT);
            }
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);

            if (!this._onLost) {
                this._onLost = (ev) => { ev.preventDefault(); this._contextLost = true; };
                this._onRestored = () => { this._contextLost = false; this._initWebGL(); };
                this.canvas.addEventListener('webglcontextlost', this._onLost);
                this.canvas.addEventListener('webglcontextrestored', this._onRestored);
            }
            return true;
        } catch (e) {
            logCatch('sumi', e);
            return false;
        }
    }

    resize(w, h, maxDpr = 1.5) {
        if (!this.canvas) return;
        const isSw = Boolean(
            (typeof window !== 'undefined' && window.__isSoftwareRenderer)
            || (typeof document !== 'undefined' && document.documentElement && document.documentElement.classList.contains('is-software-renderer'))
        );
        const cap = isSw ? Math.min(maxDpr, 0.65) : maxDpr;
        const dpr = Math.min(window.devicePixelRatio || 1, cap);
        this._width = Math.max(1, Math.round(w));
        this._height = Math.max(1, Math.round(h));
        this._dpr = dpr;
        const pw = Math.max(1, Math.round(this._width * dpr));
        const ph = Math.max(1, Math.round(this._height * dpr));
        if (this.canvas.width !== pw || this.canvas.height !== ph) {
            this.canvas.width = pw;
            this.canvas.height = ph;
        }
    }

    injectDrop(nx, ny, radius = 0.055, amount = 0.72, pigment = 0.35) {
        const clampedX = Math.max(0.04, Math.min(0.96, nx));
        const clampedY = Math.max(0.06, Math.min(0.94, ny));
        if (this._pendingDrops.length < 6) {
            this._pendingDrops.push({ x: clampedX, y: 1.0 - clampedY, r: radius, a: amount, p: pigment });
        }
        this._fallbackDrops.push({
            x: clampedX,
            y: clampedY,
            r: radius * 0.45,
            maxR: radius * 2.4,
            alpha: Math.min(0.32, amount * 0.30),
            pigment,
        });
        if (this._fallbackDrops.length > 20) this._fallbackDrops.shift();
    }

    clearInk() {
        this._pendingDrops.length = 0;
        this._fallbackDrops.length = 0;
        if (this.isWebGL && this.gl && !this._contextLost) {
            const gl = this.gl;
            for (const t of this._targets) {
                if (!t) continue;
                gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
                gl.viewport(0, 0, t.w, t.h);
                gl.clearColor(0, 0, 0, 0);
                gl.clear(gl.COLOR_BUFFER_BIT);
            }
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        }
    }

    render(params) {
        if (!this.canvas || !params?.palette) return;
        if (this.isWebGL && this.gl && !this._contextLost) {
            this._renderWebGL(params);
        } else if (this.ctx2d) {
            this._renderFallback2d(params);
        }
    }

    _renderWebGL({ time, dt, audio, bleed, gold, landscape, palette, pointerX, pointerY, scrollPan = 0 }) {
        const gl = this.gl;
        const src = this._targets[this._ping];
        const dst = this._targets[1 - this._ping];
        if (!src || !dst) return;

        const dA = this._pendingDrops.shift() || null;
        const dB = this._pendingDrops.shift() || null;

        gl.bindVertexArray(this._vao);

        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
        gl.viewport(0, 0, dst.w, dst.h);
        gl.useProgram(this._simProg);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, src.tex);
        gl.uniform1i(this._uSim.uPrev, 0);
        gl.uniform2f(this._uSim.uTexel, 1 / dst.w, 1 / dst.h);
        gl.uniform1f(this._uSim.uTime, time);
        gl.uniform1f(this._uSim.uDt, dt);
        gl.uniform1f(this._uSim.uBleed, bleed);
        gl.uniform1f(this._uSim.uAudio, audio);
        gl.uniform4f(this._uSim.uDropA, dA ? dA.x : 0, dA ? dA.y : 0, dA ? dA.r : 0.05, dA ? dA.a : 0);
        gl.uniform4f(this._uSim.uDropB, dB ? dB.x : 0, dB ? dB.y : 0, dB ? dB.r : 0.05, dB ? dB.a : 0);
        gl.uniform1f(this._uSim.uDropPigment, dA ? dA.p : 0.35);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        this._ping = 1 - this._ping;

        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, this.canvas.width, this.canvas.height);
        gl.useProgram(this._dispProg);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, dst.tex);
        gl.uniform1i(this._uDisp.uSim, 0);
        gl.uniform2f(this._uDisp.uResolution, this.canvas.width, this.canvas.height);
        gl.uniform1f(this._uDisp.uTime, time);
        gl.uniform1f(this._uDisp.uAudio, audio);
        gl.uniform1f(this._uDisp.uGold, gold);
        gl.uniform1f(this._uDisp.uLandscape, landscape ? 1.0 : 0.0);
        gl.uniform1f(this._uDisp.uIsLight, palette.isLight ? 1.0 : 0.0);
        gl.uniform1f(this._uDisp.uScrollPan, scrollPan);
        gl.uniform2f(this._uDisp.uPointer, pointerX, pointerY);
        gl.uniform3fv(this._uDisp.uPaper, palette.paper);
        gl.uniform3fv(this._uDisp.uPaperEdge, palette.paperEdge);
        gl.uniform3fv(this._uDisp.uInkDeep, palette.inkDeep);
        gl.uniform3fv(this._uDisp.uInkMid, palette.inkMid);
        gl.uniform3fv(this._uDisp.uPigment, palette.pigment);
        gl.uniform3fv(this._uDisp.uMountain, palette.mountain);
        gl.uniform3fv(this._uDisp.uGoldCol, palette.gold);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.bindVertexArray(null);
    }

    _renderFallback2d({ time, dt, gold, landscape, palette }) {
        const ctx = this.ctx2d;
        const w = this.canvas.width;
        const h = this.canvas.height;
        const rgb = (arr, a = 1) => `rgba(${Math.round(arr[0] * 255)}, ${Math.round(arr[1] * 255)}, ${Math.round(arr[2] * 255)}, ${a})`;
        /* ★ 宣纸+远山离屏预烘焙：消除每帧全屏 createRadialGradient 与 3 层山脉多边形重绘，
           每帧仅 1 次 drawImage 贴底 + 轻量墨滴/金箔，CPU 软渲染 < 1ms/帧稳 60fps+ */
        const bgKey = `${w}x${h}|${palette.id || palette.name || ''}|${landscape ? 1 : 0}`;
        if (!this._paper2d || this._paper2dKey !== bgKey) {
            const off = (typeof document !== 'undefined') ? document.createElement('canvas') : null;
            if (off) {
                off.width = Math.max(2, w);
                off.height = Math.max(2, h);
                const octx = off.getContext('2d', { alpha: false });
                if (octx) {
                    const bg = octx.createRadialGradient(w * 0.5, h * 0.45, w * 0.08, w * 0.5, h * 0.5, w * 0.72);
                    bg.addColorStop(0, rgb(palette.paper));
                    bg.addColorStop(1, rgb(palette.paperEdge));
                    octx.fillStyle = bg;
                    octx.fillRect(0, 0, w, h);
                    if (landscape) {
                        for (let l = 0; l < 3; l++) {
                            octx.beginPath();
                            octx.moveTo(0, h);
                            const base = h * (0.76 + l * 0.045);
                            const stepX = Math.max(16, w / 36);
                            for (let x = 0; x <= w; x += stepX) {
                                const t = x / w;
                                const y = base - Math.sin(t * (3.2 + l * 1.4) + l * 2.1) * h * (0.07 - l * 0.015);
                                octx.lineTo(x, y);
                            }
                            octx.lineTo(w, h);
                            octx.closePath();
                            octx.fillStyle = rgb(palette.mountain, 0.14 + l * 0.09);
                            octx.fill();
                        }
                    }
                    this._paper2d = off;
                    this._paper2dKey = bgKey;
                }
            }
        }
        if (this._paper2d) {
            ctx.drawImage(this._paper2d, 0, 0);
        } else {
            ctx.fillStyle = rgb(palette.paper);
            ctx.fillRect(0, 0, w, h);
        }

        for (let i = this._fallbackDrops.length - 1; i >= 0; i--) {
            const d = this._fallbackDrops[i];
            d.r = Math.min(d.maxR, d.r + dt * 0.055);
            d.alpha -= dt * 0.045;
            if (d.alpha <= 0.005) { this._fallbackDrops.splice(i, 1); continue; }
            const rr = d.r * Math.min(w, h);
            ctx.beginPath();
            ctx.arc(d.x * w, d.y * h, rr, 0, Math.PI * 2);
            ctx.fillStyle = rgb(palette.inkMid, d.alpha * 0.28);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(d.x * w, d.y * h, rr * 0.52, 0, Math.PI * 2);
            ctx.fillStyle = rgb(palette.inkMid, d.alpha * 0.36);
            ctx.fill();
        }
        if (gold > 0.05) {
            ctx.fillStyle = rgb(palette.gold, 0.38 * gold);
            const sz = Math.max(1.5, 2.0 * this._dpr);
            for (let i = 0; i < 10; i++) {
                ctx.fillRect((Math.sin(i * 19.7 + time * 0.12) * 0.5 + 0.5) * w, ((i * 0.081 + time * 0.014) % 1) * h, sz, sz);
            }
        }
    }

    destroy() {
        if (this.canvas && this._onLost) {
            this.canvas.removeEventListener('webglcontextlost', this._onLost);
            this.canvas.removeEventListener('webglcontextrestored', this._onRestored);
        }
        if (this.gl) {
            const gl = this.gl;
            for (const t of this._targets) {
                if (t) { gl.deleteFramebuffer(t.fbo); gl.deleteTexture(t.tex); }
            }
            if (this._vao) gl.deleteVertexArray(this._vao);
            if (this._simProg) gl.deleteProgram(this._simProg);
            if (this._dispProg) gl.deleteProgram(this._dispProg);
            try {
                const ext = gl.getExtension('WEBGL_lose_context');
                if (ext) ext.loseContext();
            } catch (_e) { /* ignore */ }
        }
        if (this.canvas) {
            this.canvas.width = 0;
            this.canvas.height = 0;
        }
        this.gl = null;
        this.ctx2d = null;
        this.isWebGL = false;
        this._targets = [null, null];
        this._pendingDrops.length = 0;
        this._fallbackDrops.length = 0;
    }
}
