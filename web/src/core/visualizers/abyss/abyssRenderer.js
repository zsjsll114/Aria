/* ============================================================
 * abyssRenderer.js — 「星渊 · Abyss」WebGL2 实时体积光线步进深空与深海光学引擎
 *
 * 四套完全独立的真实光学/物理着色彩世界（单遍全屏高速 WebGL2 着色器 + 2D 兜底）：
 *   0. horizon — 施瓦西引力透镜弯曲星场 + 倾斜相对论多普勒吸积盘 + 光子环脉冲
 *   1. pelagic — 深海丁达尔光束 + 3D 折射焦散 + 半透明生物荧光水母光带与浮游微粒
 *   2. aurora  — 16 层高度步进 3D 体积极光帷幕 + 极地镜海倒影 + 高空星穹
 *   3. nebula  — 多层体积发射星云柱 + 内部年轻星团辉光 + 视差深空星场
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

const ABYSS_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTime;
uniform int uWorld;
uniform float uIntensity;
uniform float uBass;
uniform float uMid;
uniform float uTreble;
uniform float uPulse;
uniform float uParticles;
uniform vec2 uPointer;
uniform vec2 uCamOffset;
uniform vec3 uPrimary;
uniform vec3 uSecondary;
uniform vec3 uDeep;

const float PI = 3.14159265;

mat2 rot2(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
}

float hash31(vec3 p) {
    p = fract(p * vec3(443.897, 441.423, 437.195));
    p += dot(p, p.yzx + 19.19);
    return fract((p.x + p.y) * p.z);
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
    mat2 m = mat2(0.8, -0.6, 0.6, 0.8);
    for (int i = 0; i < 5; i++) {
        v += a * vnoise(p);
        p = m * p * 2.03 + vec2(9.1, 4.7);
        a *= 0.5;
    }
    return v;
}

vec3 starField(vec3 rd, float density) {
    vec3 col = vec3(0.0);
    for (int layer = 0; layer < 2; layer++) {
        float scale = layer == 0 ? 52.0 : 96.0;
        vec3 p = rd * scale;
        vec3 id = floor(p);
        vec3 f = fract(p) - 0.5;
        float r = hash31(id + float(layer) * 17.3);
        if (r > (1.0 - 0.045 * density)) {
            vec3 off = (vec3(hash31(id + 1.1), hash31(id + 2.3), hash31(id + 3.7)) - 0.5) * 0.62;
            float d = length(f - off);
            float tw = 0.65 + 0.35 * sin(uTime * (1.8 + r * 4.0) + r * 40.0);
            float br = smoothstep(0.14, 0.012, d) * tw * (layer == 0 ? 1.0 : 0.65);
            vec3 starTint = mix(vec3(0.76, 0.86, 1.0), vec3(1.0, 0.88, 0.72), hash31(id + 8.9));
            col += starTint * br;
        }
    }
    return col;
}

// ==================== World 0: 施瓦西黑洞视界与引力透镜吸积盘 ====================
vec3 renderHorizon(vec2 uv) {
    vec3 ro = vec3(uPointer.x * 0.65, 0.55 + uPointer.y * 0.42, -5.6);
    vec3 ta = vec3(0.0, 0.02, 0.0);
    vec3 ww = normalize(ta - ro);
    vec3 uu = normalize(cross(vec3(0.0, 1.0, 0.0), ww));
    vec3 vv = cross(ww, uu);
    vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.55 * ww);

    vec3 pos = ro;
    vec3 vel = rd;
    vec3 accum = vec3(0.0);
    float minR = 100.0;
    bool trapped = false;

    float bhRadius = 1.04 + uBass * 0.05;
    float spinT = uTime * 0.55;
    // 像素级微抖动消除离散步进同心环伪影
    float dither = hash31(vec3(uv * 240.0, fract(uTime * 0.37))) * 0.08;
    pos += vel * dither;

    for (int i = 0; i < 56; i++) {
        float r = length(pos);
        minR = min(minR, r);
        if (r < bhRadius) {
            trapped = true;
            break;
        }
        if (r > 13.0) break;

        // 真实广义相对论近似引力光线偏折加速度
        vec3 grav = -pos * (1.72 / (r * r * r + 0.08));
        float stepLen = clamp(r * 0.105, 0.048, 0.34);
        vec3 nextPos = pos + vel * stepLen;

        // 仅在精确穿过倾斜吸积盘赤道面 (微倾 12°) 时采样，彻底消灭阶梯同心环
        float y0 = pos.y - pos.x * 0.16;
        float y1 = nextPos.y - nextPos.x * 0.16;
        if (y0 * y1 <= 0.0) {
            float frac = clamp(abs(y0) / (abs(y0) + abs(y1) + 1e-4), 0.0, 1.0);
            vec3 hit = mix(pos, nextPos, frac);
            float hr = length(hit.xz);
            if (hr > bhRadius * 1.24 && hr < 4.85) {
                float ang = atan(hit.z, hit.x);
                float swirl = ang + 3.6 / (hr + 0.25) - spinT * (1.55 / sqrt(hr));
                float spiral = fbm(vec2(hr * 2.4 - uTime * 0.15, swirl * 2.0));
                float fine = fbm(vec2(hr * 6.5, swirl * 4.5 + 3.1));
                float radial = smoothstep(bhRadius * 1.24, bhRadius * 1.72, hr) * smoothstep(4.85, 2.05, hr);
                float band = pow(clamp(spiral * 0.72 + fine * 0.42, 0.0, 1.0), 1.35) * radial;

                // 相对论多普勒聚束：左旋迎面侧更炽白，背离侧红移紫暗
                float doppler = clamp(0.5 + 0.5 * (-hit.x / max(hr, 0.01)), 0.0, 1.0);
                vec3 hotCol = mix(uSecondary, uPrimary, smoothstep(0.15, 0.85, doppler));
                hotCol = mix(hotCol, vec3(1.0, 0.96, 0.88), pow(doppler, 2.2) * 0.72);

                accum += hotCol * band * (0.95 + uBass * 0.45 + uPulse * 0.38) * uIntensity;
            }
        }

        vel = normalize(vel + grav * stepLen);
        pos = nextPos;
    }

    vec3 bg = uDeep * 0.85;
    if (!trapped) {
        if (uParticles > 0.05) {
            bg += starField(vel, uParticles) * 0.88;
        }
        // 背景微弱深空尘雾经引力透镜拉丝
        float mw = fbm(vel.xy * 3.2 + vec2(uTime * 0.02, 0.0));
        bg += mix(uSecondary, uPrimary, mw) * smoothstep(0.42, 0.9, mw) * 0.12 * uIntensity;
    }

    // 紧贴视界边缘的锐利光子球环 (Photon Ring) 与歌词切行引力波涟漪
    float photonRing = exp(-abs(minR - bhRadius * 1.16) * 18.0) * (1.1 + uBass * 0.85 + uPulse * 0.9);
    vec3 ringCol = mix(uPrimary, vec3(1.0, 0.95, 0.86), 0.52);
    vec3 col = bg + accum + ringCol * photonRing * 0.68 * uIntensity;

    // 切行引力涟漪光波
    if (uPulse > 0.01) {
        float waveR = (1.0 - uPulse) * 1.45;
        float wave = exp(-abs(length(uv) - waveR) * 24.0) * uPulse * 0.35;
        col += uPrimary * wave;
    }
    return col;
}

// ==================== World 1: 沧溟深海生物荧光与海床焦散 ====================
vec3 renderPelagic(vec2 uv) {
    vec2 p = uv + uPointer * 0.08;
    float gradY = clamp(vUv.y, 0.0, 1.0);
    vec3 col = mix(uDeep * 0.75, uDeep * 2.4 + uSecondary * 0.16, pow(gradY, 1.6));

    // 1. 顶部穿透海面的丁达尔水下光柱 (Volumetric God Rays)
    float rayAngle = atan(p.x * 0.85, 1.35 - p.y);
    float rays = 0.0;
    for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float n = vnoise(vec2(rayAngle * (6.5 + fi * 4.2) + uTime * (0.14 - fi * 0.03), fi * 3.7 + uTime * 0.08));
        rays += pow(n, 2.2) * (0.55 - fi * 0.14);
    }
    float rayMask = smoothstep(-0.35, 0.95, p.y) * smoothstep(1.4, 0.1, abs(p.x));
    col += mix(uSecondary, uPrimary, 0.62) * rays * rayMask * (0.52 + uMid * 0.35) * uIntensity;

    // 2. 深海折射水波焦散网纹 (Interference Caustics)
    vec2 cUv = p * 3.6;
    float c1 = sin(cUv.x * 2.3 + sin(cUv.y * 2.1 + uTime * 0.75));
    float c2 = cos(cUv.y * 2.7 + sin(cUv.x * 1.9 - uTime * 0.62));
    float caustic = pow(clamp(1.0 - abs(c1 + c2) * 0.55, 0.0, 1.0), 4.0);
    col += uPrimary * caustic * (0.20 + uTreble * 0.25) * smoothstep(-0.7, 0.6, p.y) * uIntensity;

    // 3. 三条优雅游弋的半透明生物荧光深海水母/栉水母光带 (Bioluminescent Jellyfish Ribbons)
    for (int j = 0; j < 3; j++) {
        float fj = float(j);
        float speed = 0.28 + fj * 0.08;
        float xPos = sin(uTime * speed + fj * 2.35) * (0.58 - fj * 0.10) + (fj - 1.0) * 0.32;
        float yPos = -0.05 + cos(uTime * speed * 0.72 + fj * 1.8) * 0.24 + (j == 1 ? 0.10 : -0.06);
        vec2 q = p - vec2(xPos, yPos);
        q = rot2(sin(uTime * 0.45 + fj) * 0.24) * q;

        // 伞帽钟形轮廓
        float pulseBell = 1.0 + 0.10 * sin(uTime * 2.1 + fj * 2.0 + uBass * 2.5);
        vec2 bellP = vec2(q.x / (0.24 * pulseBell), (q.y - 0.04) / (0.14 / pulseBell));
        float bellR = length(bellP);
        float dome = smoothstep(1.08, 0.78, bellR) * smoothstep(-0.08, 0.12, bellP.y);
        float rimGlow = exp(-abs(bellR - 0.92) * 14.0) * smoothstep(-0.05, 0.2, bellP.y);

        // 垂坠流体触须光丝
        float tent = 0.0;
        if (q.y < 0.06 && q.y > -0.68) {
            float down = clamp((0.06 - q.y) / 0.74, 0.0, 1.0);
            for (int t = -2; t <= 2; t++) {
                float ft = float(t);
                float waveX = ft * 0.042 + sin(q.y * 12.0 - uTime * 2.6 + ft * 1.3 + fj) * (0.022 + down * 0.048);
                float dT = abs(q.x - waveX);
                tent += exp(-dT * 88.0) * (1.0 - down) * (0.65 + 0.35 * sin(q.y * 24.0 + uTime * 3.5));
            }
        }
        vec3 bioCol = mix(uPrimary, uSecondary, 0.30 + fj * 0.26);
        float depthFade = 1.0 - fj * 0.18;
        col += bioCol * (dome * 0.24 + rimGlow * 0.58 + tent * 0.36) * depthFade * (0.85 + uBass * 0.45 + uPulse * 0.35) * uIntensity;
    }

    // 4. 缓缓上升的深海荧光浮游孢子微粒
    if (uParticles > 0.05) {
        for (int s = 0; s < 2; s++) {
            float fs = float(s);
            vec2 gUv = (p + vec2(sin(uTime * 0.18 + fs) * 0.06, -uTime * (0.055 + fs * 0.03))) * (12.0 + fs * 9.0);
            vec2 gid = floor(gUv);
            vec2 gf = fract(gUv) - 0.5;
            float rnd = hash21(gid + fs * 29.1);
            if (rnd > 0.84) {
                vec2 off = (vec2(hash21(gid + 2.3), hash21(gid + 7.1)) - 0.5) * 0.6;
                float d = length(gf - off);
                float glow = smoothstep(0.16, 0.015, d) * (0.55 + 0.45 * sin(uTime * 3.0 + rnd * 20.0));
                col += mix(uPrimary, vec3(0.92, 1.0, 1.0), 0.4) * glow * 0.55 * uParticles;
            }
        }
    }
    return col;
}

// ==================== World 2: 3D 体积极光帷幕与极海镜面 ====================
vec3 renderAurora(vec2 uv) {
    float horizonY = -0.24 + uPointer.y * 0.04;
    bool isWater = uv.y < horizonY;
    vec2 rayUv = uv;
    if (isWater) {
        float dist = horizonY - uv.y;
        float ripple = sin(uv.x * 26.0 + uTime * 2.1) * 0.008 + sin(dist * 70.0 - uTime * 3.0) * 0.006;
        rayUv.y = horizonY + dist + ripple;
        rayUv.x += ripple * 1.4;
    }

    vec3 rd = normalize(vec3(rayUv.x + uPointer.x * 0.12, rayUv.y + 0.24, 1.35));
    vec3 col = mix(uDeep, uDeep * 2.1 + vec3(0.01, 0.04, 0.08), clamp(rayUv.y + 0.5, 0.0, 1.0));

    if (uParticles > 0.05) {
        col += starField(rd, uParticles * 0.9) * smoothstep(horizonY - 0.02, horizonY + 0.35, rayUv.y);
    }

    // 14 层高度步进 3D 体积极光磁力帷幕
    vec3 aurAccum = vec3(0.0);
    if (rd.y > 0.015) {
        for (int i = 0; i < 14; i++) {
            float fi = float(i) / 13.0;
            float alt = 1.65 + fi * 2.4;
            vec2 sp = rd.xz * (alt / max(rd.y, 0.045));
            sp.y += uTime * 0.18;
            float wave = sin(sp.x * 0.52 + uTime * 0.28 + sin(sp.y * 0.32)) * 0.9;
            float ribbon = exp(-abs(sp.y * 0.38 - wave - 1.5) * (2.6 + fi * 1.2));
            float curtain = fbm(vec2(sp.x * 0.72, sp.y * 0.24 - uTime * 0.14));
            float verticalFade = smoothstep(0.0, 0.22, fi) * smoothstep(1.0, 0.28, fi);
            float dens = ribbon * smoothstep(0.32, 0.78, curtain) * verticalFade;
            vec3 tint = mix(uPrimary, uSecondary, pow(fi, 1.15));
            tint = mix(tint, vec3(0.85, 1.0, 0.95), smoothstep(0.7, 1.0, curtain) * 0.35);
            aurAccum += tint * dens * (0.20 + uBass * 0.16 + uPulse * 0.14) * uIntensity;
        }
    }
    col += aurAccum;

    if (isWater) {
        // 极地黑镜海面菲涅尔压暗与冰波反光
        float fresnel = mix(0.44, 0.78, smoothstep(0.55, 0.0, horizonY - uv.y));
        col *= fresnel;
        col += mix(uPrimary, uSecondary, 0.4) * exp(-(horizonY - uv.y) * 32.0) * 0.22;
    } else {
        // 远景极地冰川剪影山脊
        float iceH = horizonY + 0.035 + 0.048 * vnoise(vec2(uv.x * 5.2 + 2.1, 1.3));
        float mountain = smoothstep(iceH + 0.008, iceH - 0.004, uv.y);
        col = mix(col, uDeep * 0.42, mountain * 0.92);
    }
    return col;
}

// ==================== World 3: 创生星云体积星尘柱 ====================
vec3 renderNebula(vec2 uv) {
    vec2 p = uv + uPointer * 0.10;
    vec3 rd = normalize(vec3(p, 1.25));
    vec3 col = uDeep;

    if (uParticles > 0.05) {
        col += starField(rd, uParticles * 1.15) * 0.95;
    }

    // 4 层视差发射星云气体与暗尘云带
    vec3 neb = vec3(0.0);
    for (int i = 0; i < 4; i++) {
        float fi = float(i);
        vec2 q = rot2(fi * 0.42 + uTime * (0.015 + fi * 0.006)) * (p * (1.35 + fi * 0.55));
        q += vec2(uTime * 0.03 * (fi - 1.5), -uTime * 0.02);
        float w1 = fbm(q + vec2(fbm(q * 1.4 + uTime * 0.05), fbm(q * 1.4 - uTime * 0.04)));
        float dust = smoothstep(0.30, 0.82, w1);
        float core = exp(-length(p + vec2(sin(fi * 2.1) * 0.28, cos(fi * 1.7) * 0.18)) * (1.85 + fi * 0.35));
        vec3 tint = mix(uPrimary, uSecondary, fi / 3.0);
        neb += tint * dust * (0.28 + core * 0.85) * (0.45 + uMid * 0.30 + uPulse * 0.22);
    }
    col += neb * 0.55 * uIntensity;

    // 中心星团温暖内散射亮核
    float starCore = exp(-length(p) * (2.6 - uBass * 0.45));
    col += mix(uPrimary, vec3(1.0, 0.96, 0.92), 0.55) * starCore * 0.34 * uIntensity;
    return col;
}

void main() {
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 uv = (vUv - 0.5) * vec2(aspect, 1.0) + uCamOffset * vec2(0.42, 0.22);

    vec3 col;
    if (uWorld == 0) col = renderHorizon(uv);
    else if (uWorld == 1) col = renderPelagic(uv);
    else if (uWorld == 2) col = renderAurora(uv);
    else col = renderNebula(uv);

    // 提亮并柔和 ACES 色调映射 + 边缘护字暗角
    col *= 1.38;
    col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
    float vig = smoothstep(1.52, 0.25, length((vUv - 0.5) * vec2(aspect, 1.0)));
    col *= mix(0.68, 1.0, vig);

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
        logCatch('abyss', new Error(`GLSL compile failed: ${info}`));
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

export class AbyssWebGLRenderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.gl = null;
        this.isWebGL = false;
        this.ctx2d = null;
        this._prog = null;
        this._vao = null;
        this._u = {};
        this._contextLost = false;
        this._onLost = null;
        this._onRestored = null;
    }

    init(opts = {}) {
        if (!this.canvas) return false;
        const isSw = Boolean(
            opts.force2d
            || (typeof window !== 'undefined' && window.__isSoftwareRenderer)
            || (typeof document !== 'undefined' && document.documentElement && document.documentElement.classList.contains('is-software-renderer'))
        );
        /* ★ 虚拟机 / 纯 CPU 软件渲染（SwiftShader / WARP / llvmpipe）：
           绕过全屏 WebGL2 光线步进片段着色器，直走离屏预烘焙高速 2D 渲染以稳住 60fps+ */
        const ok = isSw ? false : this._initWebGL();
        if (!ok) {
            this.isWebGL = false;
            try {
                this.ctx2d = this.canvas.getContext('2d', { alpha: false });
            } catch (e) {
                logCatch('abyss', e);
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
            });
            if (!gl) return false;
            const prog = createProgram(gl, QUAD_VS, ABYSS_FS);
            if (!prog) return false;

            this.gl = gl;
            this.isWebGL = true;
            this._prog = prog;
            this._vao = gl.createVertexArray();
            for (const name of [
                'uResolution', 'uTime', 'uWorld', 'uIntensity',
                'uBass', 'uMid', 'uTreble', 'uPulse', 'uParticles',
                'uPointer', 'uCamOffset', 'uPrimary', 'uSecondary', 'uDeep',
            ]) {
                this._u[name] = gl.getUniformLocation(prog, name);
            }
            if (!this._onLost) {
                this._onLost = (ev) => { ev.preventDefault(); this._contextLost = true; };
                this._onRestored = () => { this._contextLost = false; this._initWebGL(); };
                this.canvas.addEventListener('webglcontextlost', this._onLost);
                this.canvas.addEventListener('webglcontextrestored', this._onRestored);
            }
            return true;
        } catch (e) {
            logCatch('abyss', e);
            return false;
        }
    }

    resize(w, h, maxDpr = 1.25) {
        if (!this.canvas) return;
        const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
        const pw = Math.max(1, Math.round(w * dpr));
        const ph = Math.max(1, Math.round(h * dpr));
        if (this.canvas.width !== pw || this.canvas.height !== ph) {
            this.canvas.width = pw;
            this.canvas.height = ph;
        }
    }

    render({ time, world, intensity, bass, mid, treble, pulse, particles, pointerX, pointerY, camX = 0, camY = 0 }) {
        if (!this.canvas || !world) return;
        if (this.isWebGL && this.gl && !this._contextLost) {
            const gl = this.gl;
            gl.viewport(0, 0, this.canvas.width, this.canvas.height);
            gl.useProgram(this._prog);
            gl.bindVertexArray(this._vao);
            gl.uniform2f(this._u.uResolution, this.canvas.width, this.canvas.height);
            gl.uniform1f(this._u.uTime, time);
            gl.uniform1i(this._u.uWorld, world.id);
            gl.uniform1f(this._u.uIntensity, intensity);
            gl.uniform1f(this._u.uBass, bass);
            gl.uniform1f(this._u.uMid, mid);
            gl.uniform1f(this._u.uTreble, treble);
            gl.uniform1f(this._u.uPulse, pulse);
            gl.uniform1f(this._u.uParticles, particles ? 1.0 : 0.0);
            gl.uniform2f(this._u.uPointer, pointerX, pointerY);
            gl.uniform2f(this._u.uCamOffset, camX, camY);
            gl.uniform3fv(this._u.uPrimary, world.primary);
            gl.uniform3fv(this._u.uSecondary, world.secondary);
            gl.uniform3fv(this._u.uDeep, world.deep);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            gl.bindVertexArray(null);
        } else if (this.ctx2d) {
            this._renderFallback2d({ time, world, intensity, bass, camX, camY });
        }
    }

    _renderFallback2d({ time, world, intensity, bass, camX = 0, camY = 0 }) {
        const ctx = this.ctx2d;
        const w = this.canvas.width;
        const h = this.canvas.height;
        const rgb = (arr, a = 1) => `rgba(${Math.round(arr[0] * 255)}, ${Math.round(arr[1] * 255)}, ${Math.round(arr[2] * 255)}, ${a})`;
        /* ★ 预烘焙星云/深空氛围底图：仅在尺寸或世界切换时生成一次 createRadialGradient，
           每帧只需 1 次 drawImage + 轻量矢量环，CPU 软渲染单帧 < 1.5ms 稳 60fps+ */
        const bgKey = `${w}x${h}|${world.id}|${Math.round(intensity * 10)}`;
        if (!this._bg2d || this._bg2dKey !== bgKey) {
            const off = (typeof document !== 'undefined') ? document.createElement('canvas') : null;
            if (off) {
                off.width = Math.max(2, w);
                off.height = Math.max(2, h);
                const octx = off.getContext('2d', { alpha: false });
                if (octx) {
                    octx.fillStyle = rgb(world.deep);
                    octx.fillRect(0, 0, w, h);
                    const cx0 = w * 0.5;
                    const cy0 = h * 0.48;
                    const r0 = Math.min(w, h) * 0.30;
                    const halo = octx.createRadialGradient(cx0, cy0, r0 * 0.25, cx0, cy0, r0 * 2.2);
                    halo.addColorStop(0, rgb(world.primary, Math.min(0.65, 0.48 * intensity)));
                    halo.addColorStop(0.45, rgb(world.secondary, Math.min(0.42, 0.24 * intensity)));
                    halo.addColorStop(1, rgb(world.deep, 0));
                    octx.fillStyle = halo;
                    octx.fillRect(0, 0, w, h);
                    octx.fillStyle = 'rgba(255,255,255,0.45)';
                    for (let i = 0; i < 64; i++) {
                        const sx = ((Math.sin(i * 127.1 + world.id * 19.3) * 43758.5453) % 1 + 1) % 1;
                        const sy = ((Math.sin(i * 269.5 + world.id * 37.7) * 43758.5453) % 1 + 1) % 1;
                        const sr = (i % 7 === 0) ? 2 : 1.2;
                        octx.fillRect(sx * w, sy * h, sr, sr);
                    }
                    this._bg2d = off;
                    this._bg2dKey = bgKey;
                }
            }
        }
        if (this._bg2d) {
            ctx.drawImage(this._bg2d, 0, 0);
        } else {
            ctx.fillStyle = rgb(world.deep);
            ctx.fillRect(0, 0, w, h);
        }

        const cx = w * (0.5 - camX * 0.24);
        const cy = h * (0.48 + camY * 0.16);
        const r = Math.min(w, h) * (0.26 + bass * 0.035);

        if (world.id === 0) {
            ctx.beginPath();
            ctx.arc(cx, cy, r * 0.44, 0, Math.PI * 2);
            ctx.fillStyle = '#030306';
            ctx.fill();
            ctx.strokeStyle = rgb(world.primary, 0.85);
            ctx.lineWidth = Math.max(2, r * 0.025);
            ctx.stroke();
            ctx.beginPath();
            ctx.ellipse(cx, cy, r * 0.92, r * 0.26, -0.18 + Math.sin(time * 0.35) * 0.05, 0, Math.PI * 2);
            ctx.strokeStyle = rgb(world.secondary, 0.45);
            ctx.lineWidth = Math.max(1.5, r * 0.015);
            ctx.stroke();
        } else {
            ctx.strokeStyle = rgb(world.primary, 0.36);
            ctx.lineWidth = 2;
            const stepX = Math.max(24, Math.round(w / 28));
            for (let i = 0; i < 3; i++) {
                ctx.beginPath();
                for (let x = 0; x <= w; x += stepX) {
                    const y = cy + Math.sin(x * 0.008 + time + i * 1.2) * h * 0.09 + (i - 1) * 28;
                    if (x === 0) ctx.moveTo(x, y);
                    else ctx.lineTo(x, y);
                }
                ctx.stroke();
            }
        }
    }

    destroy() {
        if (this.canvas && this._onLost) {
            this.canvas.removeEventListener('webglcontextlost', this._onLost);
            this.canvas.removeEventListener('webglcontextrestored', this._onRestored);
        }
        if (this.gl) {
            if (this._vao) this.gl.deleteVertexArray(this._vao);
            if (this._prog) this.gl.deleteProgram(this._prog);
            try {
                const ext = this.gl.getExtension('WEBGL_lose_context');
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
    }
}
