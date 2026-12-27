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
uniform float uStageAspect;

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

    float aspect = max(0.2, uStageAspect);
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

// 让山脊从画面两端向江心退隐，不让窄屏上的山也退化成一条水平线。
float peak(float x, float center, float width) {
    float side = (x - center) / width;
    return 1.0 - smoothstep(0.0, 1.0, abs(side) * (side > 0.0 ? 1.36 : 0.82));
}

float ridgeDetail(float x, float layer) {
    float result = 0.0;
    float amp = 0.46;
    vec2 p = vec2(x * (4.2 + layer), 3.1 * layer);
    for (int i = 0; i < 5; i++) {
        float ridge = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
        result += amp * ridge * ridge;
        p = p * 2.22 + vec2(16.7, 1.3);
        amp *= 0.58;
    }
    return result;
}

float moonX(float aspect, float px) {
    return mix(0.875, 0.795, smoothstep(0.65, 1.42, aspect)) - px * 0.12;
}

vec3 sampleShanShui(vec2 uv, float aspect, float pan, float px) {
    vec3 col = mix(uPaper, uPaperEdge, smoothstep(0.18, 1.28, length((uv - 0.5) * vec2(aspect * 0.72, 0.96))));
    bool light = uIsLight > 0.5;
    float sky = fbm(vec2(uv.x * 3.8 - uTime * 0.014 + pan * 0.025, uv.y * 17.0));
    float veil = smoothstep(0.41, 0.83, sky);
    col = mix(col, mix(uPaper, uPigment, light ? 0.08 : 0.10), veil * 0.52);

    // 朱色晓日 / 银月：纸纹透出，水平云气稍稍擦过亮部。
    if (uv.y > 0.45 && uv.x > 0.40) {
        vec2 pos = vec2(moonX(aspect, px), 0.765);
        float d = length((uv - pos) * vec2(aspect, 1.0));
        float radius = clamp(aspect * 0.067, 0.028, 0.047);
        float disc = 1.0 - smoothstep(radius - 0.0018, radius + 0.0012, d);
        float halo = exp(-d * 11.5) * (light ? 0.13 : 0.32) * (1.0 + uAudio * 0.16);
        float cloud = fbm(vec2(uv.x * 6.0 - uTime * 0.020, uv.y * 78.0));
        float hide = smoothstep(0.53, 0.77, cloud) * 0.36;
        vec3 daylight = mix(uPaper, vec3(0.80, 0.32, 0.20), 0.87);
        vec3 silver = mix(uGoldCol, vec3(0.95, 0.97, 1.0), 0.74);
        float alpha = (disc * (light ? 0.59 : 0.87) + halo) * (1.0 - hide - veil * 0.12);
        col = mix(col, light ? daylight : silver, min(0.94, alpha));
    }
    if (uv.y > 0.54) return col;

    // 五道山骨：大形受画幅约束，皴纹与山脊共用 sx，展卷时不会在岩壁上滑动。
    float sideWeight = smoothstep(0.12, 0.41, abs(uv.x - 0.435));
    for (int layer = 0; layer < 5; layer++) {
        float fl = float(layer);
        float drift = (pan + uTime * 0.012) * (0.024 + fl * 0.010) + px * (0.20 + fl * 0.24);
        float sx = uv.x * max(1.0, aspect) + drift;
        float land = ridgeDetail(sx, fl);
        float x = uv.x + 0.024 * sin(fl * 3.7 + drift * 3.0) + (land - 0.5) * 0.035;
        float right = max(peak(x, 0.806 + fl * 0.027, 0.116), 0.76 * peak(x, 0.934, 0.136));
        float left = 0.53 * peak(x, 0.114 - 0.027 * fl, 0.175);
        float form = max(left, right) * (0.65 + land * 0.53);
        float h = 0.266 - fl * 0.013 + (0.158 - 0.012 * fl) * form;
        h += (land - 0.23) * mix(0.035, 0.132, sideWeight);
        float mask = 1.0 - smoothstep(h - 0.0026, h + 0.0009, uv.y);
        if (mask < 0.001) continue;

        float depth = max(0.0, h - uv.y);
        float crest = exp(-depth * 28.0);
        float rock = fbm(vec2(sx * 26.0 + uv.y * 11.5, uv.y * 13.0 + 5.7 * fl));
        float brush = vnoise(vec2(sx * 175.0 + uv.y * 50.0, uv.y * 34.0));
        float cun = smoothstep(0.20, 0.83, rock * 0.80 + brush * 0.20);
        float mist = fbm(vec2(uv.x * 4.2 + uTime * (0.018 + fl * 0.002), uv.y * 25.0 + 2.1 * fl));
        float fog = smoothstep(0.33, 0.73, mist) * (1.0 - crest) * 0.82;
        vec3 pigment = mix(uPigment, uMountain, 0.18 + fl * 0.18);
        float tone = clamp(0.43 + cun * 0.31 + crest * 0.26, 0.0, 1.0);
        vec3 mt = mix(uPaper, pigment, tone);
        if (!light) {
            mt = mix(mt, uInkDeep, (0.04 + crest * 0.18) * (1.0 - fl * 0.17));
            mt *= 0.88 + 0.27 * cun;
        }
        float opacity = (0.23 + fl * 0.125) * (1.0 - fog) * mask;
        col = mix(col, mt, opacity);
        col = mix(col, uPaper, fog * 0.18 * mask);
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
    float waterLine = 0.215;
    if (uLandscape > 0.01) {
        if (uv.y >= waterLine) {
            col = sampleShanShui(uv, aspect, uScrollPan, px);
        } else {
            float dist = waterLine - uv.y;
            // 水面折断倒影，疏密不同的横向细笔留出月下行舟的江口。
            float glint = vnoise(vec2(uv.x * 23.0 + uTime * 0.14, floor(dist * 390.0)));
            float ripple = (glint - 0.5) * (0.008 + 0.056 * dist) + sin(uv.x * 70.0 + uTime * 0.9) * 0.0018;
            vec2 reflUv = vec2(uv.x + ripple, waterLine + dist * 1.08 + ripple * 0.72);
            vec3 refl = sampleShanShui(reflUv, aspect, uScrollPan, px);
            float fade = 1.0 - smoothstep(0.0, waterLine, dist);
            col = mix(mix(uPaper, uPaperEdge, 0.34), refl, 0.57 * fade);
            float stroke = smoothstep(0.54, 0.86, glint) * fade;
            float dx = abs(uv.x - moonX(aspect, px) + 0.6 * ripple);
            float shimmer = exp(-dx * 25.0) * (0.07 + stroke * 0.86) * fade;
            col = mix(col, uInkDeep, stroke * (uIsLight > 0.5 ? 0.066 : 0.040));
            col = mix(col, mix(uGoldCol, vec3(1.0), 0.48), shimmer * (0.58 + uAudio * 0.25));
            float shoreGlow = exp(-dist * 74.0);
            col = mix(col, mix(uPaper, uGoldCol, 0.12), shoreGlow * 0.72);
        }
    } else {
        col = mix(uPaper, uPaperEdge, smoothstep(0.18, 1.15, rad));
    }

    // 2. 生宣纵横手工抄纸细纤维质感
    vec2 cell = gl_FragCoord.xy;
    float grain = hash21(floor(cell)) - 0.5;
    float fiberH = vnoise(cell * vec2(0.073, 0.68)) - 0.5;
    float fiberV = vnoise(cell * vec2(0.68, 0.10)) - 0.5;
    float cloudGrain = fbm(uv * vec2(5.2, 4.0)) - 0.5;
    col += (grain * 0.043 + (fiberH + fiberV) * 0.022 + cloudGrain * 0.028) * (uIsLight > 0.5 ? 1.0 : 0.44);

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
        vec2 gScale = vec2(16.0 * aspect, 16.0);
        vec2 gUv = uv * gScale + vec2(uTime * 0.055 + uScrollPan * 0.12, -uTime * 0.105);
        vec2 gid = floor(gUv);
        vec2 gf = fract(gUv) - 0.5;
        float rnd = hash21(gid + 19.3);
        float goldAccum = 0.0;
        if (rnd > 0.952) {
            vec2 off = vec2(hash21(gid + 3.1) - 0.5, hash21(gid + 7.7) - 0.5) * 0.55;
            float d = length((gf - off) * vec2(1.28, 0.82));
            float twinkle = 0.45 + 0.55 * sin(uTime * (1.8 + rnd * 3.2) + rnd * 25.0);
            goldAccum = (1.0 - smoothstep(0.007, 0.044, d)) * twinkle * (1.0 + uAudio * 0.32);
        }
        float kintsugiEdge = edge * wet * 0.24 * (0.55 + uAudio * 0.65);
        float gMask = clamp((goldAccum * 0.56 + kintsugiEdge) * uGold, 0.0, 0.68);
        col = mix(col, uGoldCol, gMask);
    }

    // 5. 温润卷轴四周轻暗角
    float vig = 1.0 - smoothstep(0.18, 0.95, rad);
    col *= mix(0.90, 1.0, vig);

    fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

function compileShader(gl, type, src, deferCheck = false) {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!deferCheck && !gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        const info = gl.getShaderInfoLog(sh) || 'unknown';
        logCatch('sumi', new Error(`GLSL compile failed: ${info}`));
        gl.deleteShader(sh);
        return null;
    }
    return sh;
}

function createProgram(gl, vsSrc, fsSrc, deferCheck = false) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc, deferCheck);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc, deferCheck);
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
    if (!deferCheck && !gl.getProgramParameter(prog, gl.LINK_STATUS)) {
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

function rgba(color, alpha = 1) {
    return `rgba(${Math.round(color[0] * 255)}, ${Math.round(color[1] * 255)}, ${Math.round(color[2] * 255)}, ${alpha})`;
}

/** 无 WebGL 时只在尺寸/色板/山水开关变化时烘焙。与着色器共用日月、江口和两岸的构图。 */
function paintPaper(ctx, w, h, palette, landscape) {
    const bg = ctx.createRadialGradient(w * 0.45, h * 0.44, 0, w * 0.45, h * 0.44, Math.hypot(w, h) * 0.6);
    bg.addColorStop(0, rgba(palette.paper));
    bg.addColorStop(1, rgba(palette.paperEdge));
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    if (!landscape) return;

    const aspect = w / Math.max(1, h);
    const horizon = Math.round(h * 0.785);
    const light = palette.isLight;
    const sunX = w * (0.875 - 0.08 * Math.min(1, Math.max(0, (aspect - 0.65) / 0.77)));
    const sunY = h * 0.235;
    const radius = h * Math.min(0.047, Math.max(0.028, aspect * 0.067));
    const sun = light ? [0.80, 0.32, 0.20] : [0.97, 0.94, 0.87];
    const halo = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, radius * 3.6);
    halo.addColorStop(0, rgba(sun, light ? 0.10 : 0.22));
    halo.addColorStop(1, rgba(sun, 0));
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, horizon);
    ctx.beginPath();
    ctx.arc(sunX, sunY, radius, 0, 2 * Math.PI);
    ctx.fillStyle = rgba(sun, light ? 0.52 : 0.86);
    ctx.fill();

    // 固定种子的多尺度折线，不随切歌重掷山形，不在最右边留下未绘制的三角缺口。
    let seed = 1729;
    const jitter = () => {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        return seed / 4294967296;
    };
    const peak = (x, center, span) => Math.max(0, 1 - Math.abs(x - center) / span);
    const segments = Math.min(800, Math.max(50, Math.ceil(w / 2)));
    for (let i = 0; i < 5; i++) {
        const ridge = ctx.createLinearGradient(0, h * (0.54 + i * 0.033), 0, horizon);
        ridge.addColorStop(0, rgba(light ? palette.mountain : palette.inkDeep, 0.22 + i * 0.035));
        ridge.addColorStop(0.56, rgba(palette.pigment, 0.22 + i * 0.069));
        ridge.addColorStop(1, rgba(palette.mountain, 0.12 + i * 0.090));
        ctx.beginPath();
        ctx.moveTo(0, horizon);
        for (let j = 0; j <= segments; j++) {
            const x = j / segments;
            const u = x + Math.sin(i * 3.7) * 0.026;
            const form = Math.max(peak(u, 0.81 + i * 0.022, 0.136),
                0.85 * peak(u, 0.948, 0.105), 0.58 * peak(u, 0.125 - i * 0.023, 0.216));
            const t = u * 50 + i * 1.72;
            const rock = 0.32 * Math.sin(t) + 0.24 * Math.sin(2.8 * t) + 0.14 * Math.cos(6.8 * t) + jitter() * 0.3;
            const y = 0.724 + i * 0.013 - form * (0.16 - 0.013 * i) - (0.014 + form * 0.057) * rock;
            ctx.lineTo(x * w, Math.min(horizon, h * y));
        }
        ctx.lineTo(w, horizon);
        ctx.closePath();
        ctx.fillStyle = ridge;
        ctx.fill();
    }

    ctx.save();
    ctx.translate(0, horizon * 2);
    ctx.scale(1, -1);
    ctx.globalAlpha = 0.34;
    ctx.drawImage(ctx.canvas, 0, 0);
    ctx.restore();
    for (let i = 0; i < Math.min(380, w / 2); i++) {
        const dy = jitter() * (h - horizon);
        const glint = i % 5 === 0;
        const x = glint ? sunX + (jitter() - 0.5) * w * 0.075 : jitter() * w;
        ctx.fillStyle = rgba(glint ? sun : palette.paper, (glint ? 0.40 : 0.30) * (1 - dy / (h - horizon)));
        ctx.fillRect(x, horizon + dy, (jitter() - 0.5) * w * 0.11, 0.85);
    }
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

            const psc = gl.getExtension('KHR_parallel_shader_compile');
            const defer = Boolean(psc);
            const simProg = createProgram(gl, QUAD_VS, SIM_FS, defer);
            const dispProg = createProgram(gl, QUAD_VS, DISPLAY_FS, defer);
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
            this._psc = psc;
            this._programsReady = !defer;
            this._simProg = simProg;
            this._dispProg = dispProg;
            this._targets = [t0, t1];
            this._vao = gl.createVertexArray();
            this._ping = 0;

            if (!defer) {
                this._bindUniformLocations();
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

    _bindUniformLocations() {
        const gl = this.gl;
        if (!gl || !this._simProg || !this._dispProg) return;
        for (const name of ['uPrev', 'uTexel', 'uTime', 'uDt', 'uBleed', 'uAudio', 'uDropA', 'uDropB', 'uDropPigment', 'uStageAspect']) {
            this._uSim[name] = gl.getUniformLocation(this._simProg, name);
        }
        for (const name of [
            'uSim', 'uResolution', 'uTime', 'uAudio', 'uGold', 'uLandscape',
            'uIsLight', 'uScrollPan', 'uPointer',
            'uPaper', 'uPaperEdge', 'uInkDeep', 'uInkMid',
            'uPigment', 'uMountain', 'uGoldCol',
        ]) {
            this._uDisp[name] = gl.getUniformLocation(this._dispProg, name);
        }
    }

    _pollPrograms() {
        if (this._programsReady) return true;
        const gl = this.gl;
        const psc = this._psc;
        if (!gl || !psc || !this._simProg || !this._dispProg) return false;
        if (!gl.getProgramParameter(this._simProg, psc.COMPLETION_STATUS_KHR)
            || !gl.getProgramParameter(this._dispProg, psc.COMPLETION_STATUS_KHR)) {
            return false;
        }
        if (!gl.getProgramParameter(this._simProg, gl.LINK_STATUS)
            || !gl.getProgramParameter(this._dispProg, gl.LINK_STATUS)) {
            logCatch('sumi', new Error('GLSL parallel link failed'));
            this.isWebGL = false;
            this._programsReady = false;
            return false;
        }
        this._bindUniformLocations();
        this._programsReady = true;
        return true;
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
        if (this.isWebGL) {
            if (this._pendingDrops.length < 6) {
                this._pendingDrops.push({ x: clampedX, y: 1.0 - clampedY, r: radius, a: amount, p: pigment });
            }
            return;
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
            if (this._pollPrograms()) {
                this._renderWebGL(params);
            } else {
                // 并行编译期间跳过同步阻塞，等待 GPU 线程链接完成（通常 100~300ms 后自动切入真 WebGL2 流体）
            }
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
        gl.uniform1f(this._uSim.uStageAspect, this.canvas.width / Math.max(1, this.canvas.height));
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
        const bgKey = `${w}x${h}|${palette.key}|${landscape ? 1 : 0}`;
        if (!this._paper2d || this._paper2dKey !== bgKey) {
            const off = (typeof document !== 'undefined') ? document.createElement('canvas') : null;
            if (off) {
                off.width = Math.max(2, w);
                off.height = Math.max(2, h);
                const octx = off.getContext('2d', { alpha: false });
                if (octx) {
                    paintPaper(octx, w, h, palette, landscape);
                    this._paper2d = off;
                    this._paper2dKey = bgKey;
                    // 只烘焙一次软边墨晕，再按每一滴的半径贴图，避免两圈硬边圆斑。
                    const wash = document.createElement('canvas');
                    wash.width = wash.height = 96;
                    const ink = wash.getContext('2d');
                    if (ink) {
                        const stain = ink.createRadialGradient(48, 48, 0, 48, 48, 48);
                        stain.addColorStop(0, rgba(palette.inkMid, 0.68));
                        stain.addColorStop(0.48, rgba(palette.inkMid, 0.35));
                        stain.addColorStop(1, rgba(palette.inkMid, 0));
                        ink.fillStyle = stain;
                        ink.fillRect(0, 0, 96, 96);
                        this._ink2d = wash;
                    }
                }
            }
        }
        if (this._paper2d) {
            ctx.drawImage(this._paper2d, 0, 0);
        } else {
            ctx.fillStyle = rgba(palette.paper);
            ctx.fillRect(0, 0, w, h);
        }

        for (let i = this._fallbackDrops.length - 1; i >= 0; i--) {
            const d = this._fallbackDrops[i];
            d.r = Math.min(d.maxR, d.r + dt * 0.055);
            d.alpha -= dt * 0.045;
            if (d.alpha <= 0.005) { this._fallbackDrops.splice(i, 1); continue; }
            const rr = d.r * Math.min(w, h);
            if (this._ink2d) {
                ctx.globalAlpha = d.alpha;
                ctx.drawImage(this._ink2d, d.x * w - rr, d.y * h - rr, rr * 2, rr * 2);
            }
        }
        ctx.globalAlpha = 1;
        if (gold > 0.05) {
            ctx.fillStyle = rgba(palette.gold, 0.38 * gold);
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
        this._paper2d = this._ink2d = null;
        this._paper2dKey = null;
        this.isWebGL = false;
        this._targets = [null, null];
        this._pendingDrops.length = 0;
        this._fallbackDrops.length = 0;
    }
}
