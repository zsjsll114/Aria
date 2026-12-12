/* ============================================================================
 * mods/ios26-liquid-glass/mod.js — Liquid Glass v6.0
 *   (bilalgursen/liquid-glass Optical Shader + Analytic Spring Physics Engine)
 *
 * v6.0 全面对标 https://github.com/bilalgursen/liquid-glass (MIT)：
 *   1. WebGL2 光学内核重构：
 *      · Glisse / iOS 26 弧面微倒角折射公式：pull = bevelPull * (1 - sqrt((2-x)*x))；
 *      · 7 采样平滑光谱色散（红远/绿中/蓝近平滑融合，彻底杜绝假紫边）；
 *      · 1.22px 双向棚拍微弧高光边（toLight = abs(n.x + n.y)，顶左主光 + 底右光学回声）；
 *      · 1.5× 鲜活度提纯 + 暖底焦散 + 按压内部辉光（Press Internal Glow）与指针局部光斑；
 *   2. 完整移植解析欠阻尼弹簧物理（physics.ts）：
 *      · GlassButton：X/Y 异相欠阻尼液滴悬停微颤（omega 17/12, zeta 0.42/0.34）+ 可选凝胶拖拽回弹；
 *      · GlassTabs / GlassLens：分段器切换时发射透明折射滑块透镜（SLIDE 弹簧 omega=14, zeta=0.75）；
 *      · Switch / RangeSlider：翻转与拖拽时按 PRESS 弹簧（omega=16, zeta=0.6）膨胀为清透放大水滴透镜；
 *   3. 零回流高性能与全站兼容：
 *      · 纳入新歌曲光影晶格/封面展台封面到实时折射代理；空闲零帧零功耗、软件渲染自动降级。
 * ============================================================================ */
(function () {
    const cfg = ctx.settings || {};
    const glassTone = String(cfg.glassTone || 'tahoe-dark');
    const opticsLevel = String(cfg.opticsLevel || 'standard');
    const liquidFlow = String(cfg.liquidFlow || 'medium');
    const railStyle = String(cfg.railStyle || 'floating-sidebar');
    const bottomDock = String(cfg.bottomDock || 'apple-pill');
    const enablePortal = cfg.portalLens !== false;

    const isLight = glassTone === 'apple-light' || glassTone === 'tahoe-light';
    const isBlue = glassTone === 'tahoe-dark' || glassTone === 'tahoe-light';
    const isTinted = glassTone === 'tinted-dark';

    ctx.setAttr('data-aria-mod-mode', isLight ? 'light' : 'dark');
    ctx.setAttr('data-aria-mod-tone', glassTone);
    ctx.setAttr('data-aria-mod-optics', opticsLevel);
    ctx.setAttr('data-aria-mod-rail', railStyle);
    ctx.setAttr('data-aria-mod-bottombar', bottomDock);
    ctx.setAttr('data-aria-mod-stage', 'liquid-glass');
    ctx.setAttr('data-aria-mod-fx', enablePortal ? '1' : '0');

    const railW = railStyle === 'floating-rail' ? '84px' : '232px';
    ctx.setVar('--lg-rail-w', railW);
    ctx.setVar('--aria-ws-rail-w', railW);
    /* 同步浅/深色全局语义文字令牌，避免 manifest 深色默认 --aria-text-* 覆盖浅色卡片文字 */
    ctx.setVar('--aria-text-1', isLight ? 'rgba(0, 0, 0, 0.92)' : '#ffffff');
    ctx.setVar('--aria-text-2', isLight ? 'rgba(60, 60, 67, 0.64)' : 'rgba(235, 235, 245, 0.60)');
    ctx.setVar('--aria-text-3', isLight ? 'rgba(60, 60, 67, 0.44)' : 'rgba(235, 235, 245, 0.36)');

    /* ---------- v6.0 光学档位（对标 bilalgursen/liquid-glass：晶透折边 + 1.5× 鲜活度 + 1.22px 镜面光） ---------- */
    const OPTICS_MAP = {
        subtle: {
            ior: 1.44,
            dispersion: 0.04,
            rimPx: 9.0,
            bezelPull: 11.5,
            bezelShine: isLight ? 0.56 : 0.44,
            rimOpacity: isLight ? 0.34 : 0.42,
            fresnelBoost: isLight ? 0.48 : 0.44,
            blurPx: '14px',
            bright: isLight ? '1.02' : '1.04',
        },
        standard: {
            ior: 1.52,
            dispersion: 0.12,
            rimPx: 13.0,
            bezelPull: 18.5,
            bezelShine: isLight ? 0.78 : 0.62,
            rimOpacity: isLight ? 0.44 : 0.52,
            fresnelBoost: isLight ? 0.66 : 0.62,
            blurPx: '10px',
            bright: isLight ? '1.03' : '1.05',
        },
        prism: {
            ior: 1.60,
            dispersion: 0.22,
            rimPx: 16.5,
            bezelPull: 25.0,
            bezelShine: isLight ? 0.92 : 0.78,
            rimOpacity: isLight ? 0.54 : 0.62,
            fresnelBoost: isLight ? 0.82 : 0.78,
            blurPx: '6px',
            bright: isLight ? '1.04' : '1.07',
        },
    };
    const FLOW_MAP = { calm: 0.0, medium: 0.28, vivid: 0.62 };

    const opt = OPTICS_MAP[opticsLevel] || OPTICS_MAP.standard;
    const flowAmp = FLOW_MAP[liquidFlow] !== undefined ? FLOW_MAP[liquidFlow] : 0.28;

    ctx.setVar('--lg-blur', opt.blurPx);
    ctx.setVar('--lg-bright', opt.bright);

    const reducedMotion = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
        : false;

    /* ---------- 解析欠阻尼弹簧（完整移植 bilalgursen/liquid-glass physics.ts） ---------- */
    const SPRINGS = {
        press:  { omega: 16, zeta: 0.60 },
        hoverX: { omega: 17, zeta: 0.42 },
        hoverY: { omega: 12, zeta: 0.34 },
        slide:  { omega: 14, zeta: 0.75 },
    };

    function stepSpring(s, target, omega, zeta, dt) {
        const d = s.x - target;
        if (zeta > 0.9995) {
            const b = s.v + omega * d;
            const e = Math.exp(-omega * dt);
            s.x = target + (d + b * dt) * e;
            s.v = (s.v - omega * b * dt) * e;
        } else {
            const wd = omega * Math.sqrt(1 - zeta * zeta);
            const b = (s.v + zeta * omega * d) / wd;
            const e = Math.exp(-zeta * omega * dt);
            const cos = Math.cos(wd * dt);
            const sin = Math.sin(wd * dt);
            const x = (d * cos + b * sin) * e;
            s.x = target + x;
            s.v = e * wd * (b * cos - d * sin) - zeta * omega * x;
        }
        const settled = Math.abs(s.x - target) < 5e-4 * Math.max(1, Math.abs(target)) && Math.abs(s.v) < 0.005;
        if (settled) {
            s.x = target;
            s.v = 0;
        }
        return !settled;
    }

    /* ---------- 颜色工具与封面动态色板（严格对标 Apple SwiftUI HIG System Blue / Apple Music Red） ---------- */
    let auraRgb1 = isBlue ? (isLight ? [0, 122, 255] : [10, 132, 255]) : (isLight ? [250, 35, 59] : [250, 45, 72]);
    let auraRgb2 = isBlue ? [94, 92, 230] : [99, 102, 241];
    let accentRgb = isBlue ? (isLight ? [0, 122, 255] : [10, 132, 255]) : (isLight ? [250, 35, 59] : [250, 45, 72]);

    function hslToRgb(h, s, l) {
        h = ((h % 360) + 360) % 360;
        s = Math.max(0, Math.min(1, s));
        l = Math.max(0, Math.min(1, l));
        const c = (1 - Math.abs(2 * l - 1)) * s;
        const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
        const m = l - c / 2;
        let r = 0, g = 0, b = 0;
        if (h < 60) { r = c; g = x; }
        else if (h < 120) { r = x; g = c; }
        else if (h < 180) { g = c; b = x; }
        else if (h < 240) { g = x; b = c; }
        else if (h < 300) { r = x; b = c; }
        else { r = c; b = x; }
        return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
    }

    function rgbToHex(rgb) {
        return '#' + rgb.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
    }

    function rgbToHsl(r, g, b) {
        r /= 255; g /= 255; b /= 255;
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        let h = 0, s = 0;
        const l = (max + min) / 2;
        if (max !== min) {
            const d = max - min;
            s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
            if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
            else if (max === g) h = (b - r) / d + 2;
            else h = (r - g) / d + 4;
            h *= 60;
        }
        return [h, s, l];
    }

    function extractHuesFromPixels(data) {
        if (!data || !data.length) return null;
        const buckets = new Array(36).fill(0);
        const sats = new Array(36).fill(0);
        const cnts = new Array(36).fill(0);
        for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] < 160) continue;
            const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
            if (l < 0.12 || l > 0.90 || s < 0.16) continue;
            const idx = Math.floor(((h % 360) + 360) % 360 / 10) % 36;
            buckets[idx] += Math.max(0.05, s * (1 - Math.abs(l - 0.52)));
            sats[idx] += s;
            cnts[idx] += 1;
        }
        let b1 = -1, v1 = 0;
        for (let i = 0; i < 36; i++) if (buckets[i] > v1) { v1 = buckets[i]; b1 = i; }
        if (b1 < 0 || !cnts[b1]) return null;
        let b2 = (b1 + 10) % 36, v2 = 0;
        for (let i = 0; i < 36; i++) {
            const dist = Math.min(Math.abs(i - b1), 36 - Math.abs(i - b1));
            if (dist >= 4 && buckets[i] > v2) { v2 = buckets[i]; b2 = i; }
        }
        return { h1: b1 * 10 + 5, s1: sats[b1] / cnts[b1], h2: b2 * 10 + 5 };
    }

    /* ============================================================================
     * WebGL2 Liquid Glass v5.0 光学引擎（解析法线 + 晶透细倒角折射 + 双角棚拍镜面高光）
     * ============================================================================ */
    const QUAD_VS = `#version 300 es
precision highp float;
const vec2 POS[6] = vec2[6](
    vec2(0.0, 0.0), vec2(1.0, 0.0), vec2(1.0, 1.0),
    vec2(0.0, 0.0), vec2(1.0, 1.0), vec2(0.0, 1.0)
);
out vec2 vUv;
void main() {
    vec2 p = POS[gl_VertexID];
    vUv = p;
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

    const BLIT_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSrc;
uniform vec4 uUvRect;
out vec4 fragColor;
void main() {
    vec2 uv = clamp(uUvRect.xy + vUv * uUvRect.zw, vec2(0.001), vec2(0.999));
    fragColor = texture(uSrc, uv);
}
`;

    const KAWASE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uOffset;
out vec4 fragColor;
void main() {
    vec2 o = uTexel * uOffset;
    vec4 c = texture(uSrc, vUv) * 0.20;
    c += texture(uSrc, vUv + vec2( o.x,  o.y)) * 0.20;
    c += texture(uSrc, vUv + vec2(-o.x,  o.y)) * 0.20;
    c += texture(uSrc, vUv + vec2( o.x, -o.y)) * 0.20;
    c += texture(uSrc, vUv + vec2(-o.x, -o.y)) * 0.20;
    fragColor = c;
}
`;

    const ISLAND_VS = `#version 300 es
precision highp float;
const vec2 POS[6] = vec2[6](
    vec2(0.0, 0.0), vec2(1.0, 0.0), vec2(1.0, 1.0),
    vec2(0.0, 0.0), vec2(1.0, 1.0), vec2(0.0, 1.0)
);
uniform vec2 uResolution;
uniform vec4 uRect; // x, y, w, h in CSS px (top-left origin)
out vec2 vFragPx;
out vec2 vLocalPx;
void main() {
    float pad = 1.5;
    vec2 uv = POS[gl_VertexID];
    vec2 px = uRect.xy - vec2(pad) + uv * (uRect.zw + vec2(pad * 2.0));
    vFragPx = px;
    vLocalPx = px - (uRect.xy + uRect.zw * 0.5);
    vec2 ndc = (px / max(uResolution, vec2(1.0))) * 2.0 - 1.0;
    gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
}
`;

    /* bilalgursen/liquid-glass v6.0 光学着色器（MIT 参考）：
       - 弧面微倒角折射 pull = bezelPull * (1 - sqrt((2 - x) * x)) + 7 采样平滑光谱色散
       - 1.22px 双向棚拍微弧高光边（toLight = abs(dir.x + dir.y)）
       - 1.5× 鲜活度提纯 + 暖底焦散 + 按压内部辉光（Press Internal Glow）与指针光斑
       - 双模式：bodyMode=0 仅绘微倒角折光与高光边（文字 100% 锐利零遮挡）；bodyMode=1 绘清透放大液滴透镜 */
    const ISLAND_FS = `#version 300 es
precision highp float;

in vec2 vFragPx;
in vec2 vLocalPx;

uniform sampler2D uTexSharp;
uniform sampler2D uTexMed;
uniform sampler2D uTexWide;

uniform vec2 uResolution;
uniform vec4 uRect;        // x, y, w, h (CSS px)
uniform vec4 uShape;       // x=radius, y=bezelShine, z=rimPx, w=bodyMode (0=rim chrome, 1=full lens droplet)
uniform vec4 uOptics;      // x=ior, y=dispersion, z=bezelPullPx, w=lensFrost(0..1)
uniform vec4 uVisual;      // x=isLight, y=rimOpacity, z=fresnelBoost, w=flowAmp
uniform vec4 uPointer;     // x=px, y=py, z=active(0..1), w=timeSec
uniform vec4 uPressGlow;   // x=px, y=py, z=radiusPx, w=strength(0..1)
uniform vec3 uTintColor;

out vec4 fragColor;

float dimSrgb(float k) {
    return pow(clamp(k, 0.0, 1.0), 1.0 / 2.2);
}

/* 精确圆角矩形 SDF + 解析 2D 单位外法线 */
vec3 sdGlassBoxGrad(vec2 p, vec2 halfSize, float radius) {
    float r = min(radius, min(halfSize.x, halfSize.y));
    vec2 inner = max(halfSize - vec2(r), vec2(0.0));
    vec2 s = vec2(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0);
    vec2 q = abs(p) - inner;
    vec2 pq = max(q, vec2(0.0));
    float pqLen = length(pq);
    float d = pqLen + min(max(q.x, q.y), 0.0) - r;
    vec2 g;
    if (pqLen > 1e-4) {
        g = pq / pqLen;
    } else if (q.x > q.y) {
        g = vec2(1.0, 0.0);
    } else {
        g = vec2(0.0, 1.0);
    }
    return vec3(d, s * g);
}

vec3 sampleBlurred(vec2 uv, float scatter) {
    vec2 cuv = clamp(uv, vec2(0.002), vec2(0.998));
    vec3 cSharp = texture(uTexSharp, cuv).rgb;
    vec3 cMed   = texture(uTexMed, cuv).rgb;
    if (scatter <= 0.5) {
        return mix(cSharp, cMed, scatter * 2.0);
    }
    vec3 cWide = texture(uTexWide, cuv).rgb;
    return mix(cMed, cWide, (scatter - 0.5) * 2.0);
}

void main() {
    vec2 halfSize = uRect.zw * 0.5;
    float r = uShape.x;
    float bezelShine = uShape.y;
    float rimPx = max(uShape.z, 5.0);
    float bodyMode = uShape.w;

    vec3 sdg = sdGlassBoxGrad(vLocalPx, halfSize, r);
    float d = sdg.x;
    vec2 nOut = sdg.yz; // 指向边界外的 2D 单位法线

    if (d > 0.65) discard;

    float effRim = bodyMode > 0.5 ? max(rimPx, min(halfSize.x, halfSize.y) * 0.94) : rimPx;
    float u = clamp(-d / effRim, 0.0, 1.0);

    // 非透镜容器在平坦文字区早退（仅保留微倒角折光、高光边线与按压内部微光）
    float pressStrength = uPressGlow.w;
    if (bodyMode < 0.5 && u >= 0.992 && pressStrength < 0.01) discard;

    float edgeMask = 1.0 - smoothstep(-0.75, 0.35, d);
    float isLight = uVisual.x;

    // 1. bilalgursen/liquid-glass (Glisse) 精确弧面微倒角拉引曲线
    float x = clamp(-d / effRim, 0.0, 1.0);
    float pullCurve = 1.0 - sqrt(max(0.0, (2.0 - x) * x));

    // 温和可选液态微扰
    float flowMod = 1.0;
    if (uVisual.w > 0.005) {
        float t = uPointer.w * 0.95;
        flowMod += sin(vLocalPx.x * 0.036 + t) * cos(vLocalPx.y * 0.032 - t * 0.68) * 0.10 * uVisual.w * (1.0 - u);
    }

    float lensFrost = clamp(uOptics.w, 0.0, 1.0);
    float lensClear = bodyMode > 0.5 ? (1.0 - lensFrost) : 1.0;
    float pullPx = uOptics.z * pullCurve * flowMod * (bodyMode > 0.5 ? mix(0.12, 1.25, lensClear) : 0.86);

    vec2 screenUv = vFragPx / max(uResolution, vec2(1.0));
    screenUv.y = 1.0 - screenUv.y;

    // 透镜中心轻微凸面放大效应
    vec2 magOff = vec2(0.0);
    if (bodyMode > 0.5) {
        float hDome = sqrt(max(0.0, 1.0 - (1.0 - u) * (1.0 - u)));
        magOff = (-vLocalPx * 0.065 * hDome * lensClear) / max(uResolution, vec2(1.0));
        magOff.y = -magOff.y;
    }

    vec2 pullUv = vec2(-nOut.x, nOut.y) * (pullPx / max(uResolution, vec2(1.0)));
    vec2 baseUv = screenUv + pullUv + magOff;

    float scatter = bodyMode > 0.5
        ? mix(0.04, 0.42, lensFrost)
        : mix(0.10, 0.42, smoothstep(0.05, 0.85, u));

    // 2. 7 采样平滑光谱色散（红远/绿中/蓝近平滑融合，零刺眼霓虹假紫边）
    float disp = uOptics.y * lensClear;
    vec2 spreadUv = pullUv * disp * (bodyMode > 0.5 ? 0.55 : 0.36);
    float spreadPxSq = dot(spreadUv * uResolution, spreadUv * uResolution);
    vec3 refracted;
    if (spreadPxSq >= 0.06 && disp > 0.01) {
        vec3 sa = sampleBlurred(baseUv + spreadUv, scatter);
        vec3 sb = sampleBlurred(baseUv + spreadUv * 0.6667, scatter);
        vec3 sc = sampleBlurred(baseUv + spreadUv * 0.3333, scatter);
        vec3 sd = sampleBlurred(baseUv, scatter);
        vec3 sf = sampleBlurred(baseUv - spreadUv * 0.3333, scatter);
        vec3 sg = sampleBlurred(baseUv - spreadUv * 0.6667, scatter);
        vec3 sk = sampleBlurred(baseUv - spreadUv, scatter);
        refracted = vec3(
            (sa.r + sb.r * 0.6667 + sc.r * 0.3333) * 0.5,
            (sb.g * 0.3333 + sc.g * 0.6667 + sd.g + sf.g * 0.6667 + sg.g * 0.3333) / 3.0,
            (sf.b * 0.3333 + sg.b * 0.6667 + sk.b) * 0.5
        );
    } else {
        refracted = sampleBlurred(baseUv, scatter);
    }

    // 3. GlassCard 招牌 1.5× 鲜活度提纯（避免毛玻璃发灰变脏）
    float luma = dot(refracted, vec3(0.2126, 0.7152, 0.0722));
    refracted = max(mix(vec3(luma), refracted, 1.50), 0.0);

    // 4. 材质融合：浅色为明亮白晶，深色为炭灰曜石；透镜静止态柔雾，按压/滑动时澄澈
    if (bodyMode > 0.5) {
        vec3 restColor = isLight > 0.5 ? vec3(0.976, 0.980, 0.988) : vec3(0.165, 0.173, 0.192);
        refracted = mix(refracted, restColor, lensFrost * 0.88);
    } else {
        if (isLight > 0.5) {
            refracted = mix(refracted, vec3(0.985, 0.99, 1.0), 0.32);
        } else {
            refracted = mix(refracted, vec3(0.157, 0.157, 0.157), 0.24);
        }
    }

    // 5. 内阴影深度 + 暖底焦散（bilalgursen/liquid-glass inner shading & warm caustic）
    float h = sqrt(max(0.0, 1.0 - (1.0 - u) * (1.0 - u)));
    float depth = clamp(1.0 - h, 0.0, 1.0);
    float up = clamp(-nOut.y, 0.0, 1.0);
    float down = clamp(nOut.y, 0.0, 1.0);
    float left = clamp(-nOut.x, 0.0, 1.0);
    float right = clamp(nOut.x, 0.0, 1.0);

    vec3 color = refracted;
    if (bodyMode > 0.5 && lensClear > 0.05) {
        float innerBand = smoothstep(effRim * -0.22, effRim * -0.025, d);
        color *= dimSrgb(1.0 - innerBand * (up + left * 0.55 + right * 0.28 + down * 0.15) * 0.18 * lensClear);
        // 底部暖光焦散
        color += vec3(1.0, 0.92, 0.86) * smoothstep(0.68, 0.98, depth) * down * 0.12 * lensClear;
    }

    // 6. Schlick 菲涅尔 + 指针跟随水晶流光
    float inv = 1.0 - u;
    float slope = inv / sqrt(max(0.09, 1.0 - inv * inv));
    vec3 N = normalize(vec3(nOut * (slope * (bodyMode > 0.5 ? 0.65 : 0.45)), 1.0));
    vec3 V = vec3(0.0, 0.0, 1.0);
    float ndv = clamp(dot(N, V), 0.0, 1.0);
    float f0 = pow((uOptics.x - 1.0) / (uOptics.x + 1.0), 2.0);
    float fresnel = f0 + (1.0 - f0) * pow(1.0 - ndv, 4.5);

    vec2 toPtr = uPointer.xy - vFragPx;
    float ptrFalloff = exp(-dot(toPtr, toPtr) / (145.0 * 145.0)) * uPointer.z;
    vec3 Lp = normalize(vec3(toPtr / 115.0, 0.52));
    float ptrSpec = pow(max(dot(N, normalize(Lp + V)), 0.0), 24.0) * ptrFalloff;

    color += vec3(1.0) * (fresnel * uVisual.z * 0.26 * lensClear + ptrSpec * 0.48);

    // 7. 按压内部辉光与指针白光（bilalgursen LIGHT & GLOW 物理提亮）
    float pressGlowAt = 0.0;
    if (pressStrength > 0.005) {
        float distPress = length(vFragPx - uPressGlow.xy);
        float pRad = max(uPressGlow.z, 36.0);
        float radialFall = max(1.0 - distPress / pRad, 0.0);
        pressGlowAt = radialFall * radialFall * pressStrength;
        float glassL = max(dot(color, vec3(0.2126, 0.7152, 0.0722)), 0.004);
        color *= pow(glassL, 1.0 / (1.0 + pressGlowAt * 0.9)) / glassL;
        float whitePeak = (isLight > 0.5 ? 0.30 : 0.16) * radialFall * pressStrength;
        color = mix(color, vec3(1.0), min(whitePeak, 0.38));
    }

    // 8. bilalgursen / iOS 26 招牌 1.22px 双向棚拍弧光边（toLight = abs(nOut.x + nOut.y)）
    float toLight = abs(nOut.x + nOut.y);
    float along = max(-d, 0.0) / (1.22 * sqrt(max(1.0, toLight)));
    float shineMask = 0.0;
    if (along < 1.0) {
        shineMask = bezelShine * pow(min(1.0, toLight), 1.5) * (1.0 - pow(along, 1.5));
        color = mix(color, vec3(1.0), shineMask);
    }

    // 深色 GlassCard 精确 0.95px 内白线（45%）+ 浅色零灰线纯光影轮廓
    float darkInnerRim = 0.0;
    if (isLight < 0.5 && bodyMode < 0.5) {
        darkInnerRim = (1.0 - smoothstep(0.0, 0.95, abs(d + 0.55))) * 0.42;
        color = mix(color, vec3(1.0), darkInnerRim);
    }

    float alpha;
    if (bodyMode > 0.5) {
        alpha = edgeMask * clamp(mix(0.84, 0.96, lensFrost) + fresnel * 0.12 + shineMask * 0.15, 0.0, 0.97);
    } else {
        float refractBand = (1.0 - smoothstep(0.04, 0.76, u)) * uVisual.y;
        float specLayer = max(
            max(shineMask * 0.95, darkInnerRim),
            max(ptrSpec * 0.55 * (1.0 - u * 0.7), pressGlowAt * (isLight > 0.5 ? 0.36 : 0.28))
        );
        alpha = edgeMask * clamp(max(refractBand, specLayer), 0.0, isLight > 0.5 ? 0.92 : 0.88);
    }

    color = clamp(color, 0.0, 1.2);
    fragColor = vec4(color * alpha, alpha);
}
`;

    /* ---------- WebGL2 状态与安全降级 ---------- */
    let glCanvas = null;
    let gl = null;
    let progBlit = null;
    let progKawase = null;
    let progIsland = null;
    let texLive = null;
    let texSharp = null;
    let texMed = null;
    let texWide = null;
    let fboSharp = null;
    let fboMed = null;
    let fboWide = null;
    let vaoEmpty = null;
    let backdropCanvas = null;
    let backdropCtx = null;
    let backdropDirty = true;
    let islandsDirty = true;
    let cachedIslands = [];
    let lastIslandsRefreshMs = 0;
    let loadedCoverImg = null;
    let loadedCoverKey = '';
    let glWidth = 0;
    let glHeight = 0;
    let glDpr = 1;
    let rafId = 0;
    let animUntilMs = 0;
    let startPerfMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let pointerX = -9999;
    let pointerY = -9999;
    let pointerActive = 0;
    let pointerNearIsland = false;
    let pointerStopTimer = 0;
    const pressGlowState = { active: false, held: false, x: 0, y: 0, radius: 110, startMs: 0, releaseMs: 0, peak: 0 };
    let lastLiveStageTapMs = 0;
    let lastLiveUploadMs = 0;
    let lastHubScrollMs = 0;
    let destroyed = false;

    const BG_W = 512;
    const BG_H = 320;

    function compileShader(g, type, src) {
        const sh = g.createShader(type);
        if (!sh) return null;
        g.shaderSource(sh, src);
        g.compileShader(sh);
        if (!g.getShaderParameter(sh, g.COMPILE_STATUS)) {
            g.deleteShader(sh);
            return null;
        }
        return sh;
    }

    function linkProgram(g, vsSrc, fsSrc) {
        const vs = compileShader(g, g.VERTEX_SHADER, vsSrc);
        const fs = compileShader(g, g.FRAGMENT_SHADER, fsSrc);
        if (!vs || !fs) return null;
        const p = g.createProgram();
        if (!p) { g.deleteShader(vs); g.deleteShader(fs); return null; }
        g.attachShader(p, vs);
        g.attachShader(p, fs);
        g.linkProgram(p);
        g.deleteShader(vs);
        g.deleteShader(fs);
        if (!g.getProgramParameter(p, g.LINK_STATUS)) {
            g.deleteProgram(p);
            return null;
        }
        const u = {};
        const n = g.getProgramParameter(p, g.ACTIVE_UNIFORMS);
        for (let i = 0; i < n; i++) {
            const info = g.getActiveUniform(p, i);
            if (info && info.name) u[info.name] = g.getUniformLocation(p, info.name);
        }
        return { prog: p, u };
    }

    function createTex(g, w, h) {
        const t = g.createTexture();
        g.bindTexture(g.TEXTURE_2D, t);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
        if (w > 0 && h > 0) {
            g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, w, h, 0, g.RGBA, g.UNSIGNED_BYTE, null);
        }
        return t;
    }

    function createFbo(g, tex) {
        const f = g.createFramebuffer();
        g.bindFramebuffer(g.FRAMEBUFFER, f);
        g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, tex, 0);
        g.bindFramebuffer(g.FRAMEBUFFER, null);
        return f;
    }

    function isSoftwareOrMinimal() {
        const root = ctx.doc && ctx.doc.documentElement;
        const b = ctx.body;
        if (root && root.classList && root.classList.contains('is-software-renderer')) return true;
        if (typeof window !== 'undefined' && window.__isSoftwareRenderer) return true;
        if (b && b.classList && (b.classList.contains('perf-minimal') || b.classList.contains('perf-low'))) return true;
        return false;
    }

    function isLowPerfTier() {
        const b = ctx.body;
        return Boolean(b && b.classList && (b.classList.contains('perf-low') || b.classList.contains('perf-medium')));
    }

    function initWebGL() {
        if (!ctx.doc || !ctx.body || typeof ctx.doc.createElement !== 'function') return false;
        if (isSoftwareOrMinimal()) return false;
        const canvas = ctx.doc.createElement('canvas');
        canvas.id = 'ariaLgWebglCanvas';
        canvas.setAttribute('data-aria-mod-el', 'lg-webgl-optics');
        canvas.setAttribute('aria-hidden', 'true');
        /* 层级紧贴 #ariaWsRail(10010) 之上、且严格低于均衡器(100030)/混音台(100250)/小组件(100120)/菜单(100020)，
           杜绝液态玻璃折射边线穿透浮层弹窗 */
        canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:10012;display:block;';
        ctx.body.appendChild(canvas);
        glCanvas = canvas;

        if (typeof canvas.getContext !== 'function') return false;
        let g = null;
        try {
            g = canvas.getContext('webgl2', {
                alpha: true,
                antialias: false,
                depth: false,
                stencil: false,
                premultipliedAlpha: true,
                preserveDrawingBuffer: false,
                powerPreference: 'high-performance',
            });
        } catch (_e) {
            g = null;
        }
        if (!g) return false;

        const pBlit = linkProgram(g, QUAD_VS, BLIT_FS);
        const pKawase = linkProgram(g, QUAD_VS, KAWASE_FS);
        const pIsland = linkProgram(g, ISLAND_VS, ISLAND_FS);
        if (!pBlit || !pKawase || !pIsland) {
            if (pBlit) g.deleteProgram(pBlit.prog);
            if (pKawase) g.deleteProgram(pKawase.prog);
            if (pIsland) g.deleteProgram(pIsland.prog);
            return false;
        }

        gl = g;
        progBlit = pBlit;
        progKawase = pKawase;
        progIsland = pIsland;
        vaoEmpty = g.createVertexArray();
        texLive = createTex(g, 0, 0);
        texSharp = createTex(g, BG_W, BG_H);
        texMed = createTex(g, BG_W >> 1, BG_H >> 1);
        texWide = createTex(g, BG_W >> 2, BG_H >> 2);
        fboSharp = createFbo(g, texSharp);
        fboMed = createFbo(g, texMed);
        fboWide = createFbo(g, texWide);

        backdropCanvas = ctx.doc.createElement('canvas');
        backdropCanvas.width = BG_W;
        backdropCanvas.height = BG_H;
        backdropCtx = typeof backdropCanvas.getContext === 'function' ? backdropCanvas.getContext('2d') : null;

        ctx.setAttr('data-aria-mod-engine', 'webgl2');
        ctx.setAttr('data-aria-mod-stage-tap', '1');
        return true;
    }

    function buildKawasePyramidFromSharp() {
        if (!gl || !progKawase) return;
        gl.disable(gl.BLEND);
        gl.bindVertexArray(vaoEmpty);
        gl.useProgram(progKawase.prog);
        gl.uniform1i(progKawase.u.uSrc, 0);

        gl.bindFramebuffer(gl.FRAMEBUFFER, fboMed);
        gl.viewport(0, 0, BG_W >> 1, BG_H >> 1);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texSharp);
        gl.uniform2f(progKawase.u.uTexel, 1 / BG_W, 1 / BG_H);
        gl.uniform1f(progKawase.u.uOffset, 1.55);
        gl.drawArrays(gl.TRIANGLES, 0, 6);

        gl.bindFramebuffer(gl.FRAMEBUFFER, fboWide);
        gl.viewport(0, 0, BG_W >> 2, BG_H >> 2);
        gl.bindTexture(gl.TEXTURE_2D, texMed);
        gl.uniform2f(progKawase.u.uTexel, 2 / BG_W, 2 / BG_H);
        gl.uniform1f(progKawase.u.uOffset, 2.25);
        gl.drawArrays(gl.TRIANGLES, 0, 6);

        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    function uploadLiveCanvasToWebGL(srcCanvas) {
        if (!gl || !srcCanvas || !progBlit || !texLive || !fboSharp) return false;
        const cw = srcCanvas.width | 0;
        const ch = srcCanvas.height | 0;
        if (cw < 64 || ch < 64) return false;

        try {
            gl.bindTexture(gl.TEXTURE_2D, texLive);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, srcCanvas);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
        } catch (_e) {
            return false;
        }

        gl.disable(gl.BLEND);
        gl.bindVertexArray(vaoEmpty);
        gl.useProgram(progBlit.prog);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fboSharp);
        gl.viewport(0, 0, BG_W, BG_H);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texLive);
        gl.uniform1i(progBlit.u.uSrc, 0);
        gl.uniform4f(progBlit.u.uUvRect, 0, 0, 1, 1);
        gl.drawArrays(gl.TRIANGLES, 0, 6);

        buildKawasePyramidFromSharp();
        backdropDirty = false;
        return true;
    }

    function findVisibleStage2DCanvas() {
        if (!ctx.doc || typeof ctx.doc.querySelectorAll !== 'function') return null;
        const nodes = ctx.doc.querySelectorAll('.player-container:not(.preview-player) canvas');
        for (let i = 0; i < nodes.length; i++) {
            const c = nodes[i];
            if (!c || c === glCanvas || c.width < 200 || c.height < 140) continue;
            if (typeof c.closest === 'function' && c.closest('.preview-player')) continue;
            const cs = typeof getComputedStyle === 'function' ? getComputedStyle(c) : null;
            if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.08)) continue;
            const r = c.getBoundingClientRect();
            if (r.width >= glWidth * 0.55 && r.height >= glHeight * 0.55) {
                return c;
            }
        }
        return null;
    }

    /* 浏览页实时 DOM 场景代理：仅采样顶层粗粒度大封面（不扫描数百条 .result-cover / 歌曲卡片，杜绝滚动卡顿） */
    const HUB_PROXY_SEL = [
        '.mm-card-cover', '.mm-banner', '.mm-card',
        '.pl-detail-hero-art', '.hp-detail-hero', '.rank-board-card',
        '.roam-banner', '.stats-hero',
    ].join(',');

    function paintHubDomProxy(c, vw, vh) {
        if (!ctx.doc || typeof ctx.doc.querySelectorAll !== 'function') return;
        const sx = BG_W / Math.max(1, vw);
        const sy = BG_H / Math.max(1, vh);
        const nodes = ctx.doc.querySelectorAll(HUB_PROXY_SEL);
        let drawn = 0;
        for (let i = 0; i < nodes.length && drawn < 24; i++) {
            const el = nodes[i];
            if (!el || !el.isConnected) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 28 || r.height < 18) continue;
            if (r.bottom < -12 || r.top > vh + 12 || r.right < -12 || r.left > vw + 12) continue;

            const x = r.left * sx;
            const y = r.top * sy;
            const w = r.width * sx;
            const h = r.height * sy;

            const img = el.tagName === 'IMG' ? el : (typeof el.querySelector === 'function' ? el.querySelector('img') : null);
            if (img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
                const srcStr = String(img.currentSrc || img.getAttribute('src') || '');
                const isSafeOrigin = srcStr.startsWith('data:')
                    || srcStr.startsWith('blob:')
                    || srcStr.startsWith('/')
                    || (typeof location !== 'undefined' && srcStr.startsWith(location.origin));
                if (isSafeOrigin) {
                    try {
                        const ir = img.getBoundingClientRect();
                        if (ir.width > 16 && ir.height > 16 && ir.bottom > 0 && ir.top < vh) {
                            c.drawImage(img, ir.left * sx, ir.top * sy, ir.width * sx, ir.height * sy);
                            drawn++;
                            continue;
                        }
                    } catch (_e) { /* safe fallback */ }
                } else {
                    const cardEl = typeof el.closest === 'function' ? el.closest('.pl-sleeve-card, .pl-stage-card') : null;
                    const cardRgb = (cardEl && cardEl.style && cardEl.style.getPropertyValue('--card-aura-rgb').trim()) || '';
                    if (cardRgb) {
                        const g = c.createLinearGradient(x, y, x + w, y + h);
                        g.addColorStop(0, `rgba(${cardRgb}, 0.72)`);
                        g.addColorStop(1, `rgba(${cardRgb}, 0.28)`);
                        c.fillStyle = g;
                        c.fillRect(x, y, w, h);
                        drawn++;
                        continue;
                    }
                }
            }

            if (el.classList && el.classList.contains('mm-card-cover')) {
                const inlineBg = (el.style && el.style.background) || '';
                const hexes = inlineBg.match(/#[0-9a-fA-F]{6}|rgba?\([^)]+\)/g);
                if (hexes && hexes.length >= 2) {
                    const g = c.createLinearGradient(x, y, x + w, y + h);
                    g.addColorStop(0, hexes[0]);
                    if (hexes.length >= 3) g.addColorStop(0.5, hexes[1]);
                    g.addColorStop(1, hexes[hexes.length - 1]);
                    c.fillStyle = g;
                    c.fillRect(x, y, w, h);
                    drawn++;
                    continue;
                }
            }

            c.fillStyle = isLight ? 'rgba(255, 255, 255, 0.86)' : 'rgba(255, 255, 255, 0.06)';
            c.fillRect(x, y, w, h);
            drawn++;
        }
    }

    function paintBackdropAndBuildMips() {
        if (!gl || !backdropCtx || !texSharp) return;
        backdropDirty = false;

        const inHub = Boolean(ctx.body && ctx.body.classList.contains('aria-hub-open'));
        if (!inHub) {
            const stage2d = findVisibleStage2DCanvas();
            if (stage2d && uploadLiveCanvasToWebGL(stage2d)) {
                return;
            }
        }

        const c = backdropCtx;
        const [r1, g1, b1] = auraRgb1;
        const [r2, g2, b2] = auraRgb2;

        c.globalAlpha = 1;
        c.fillStyle = isLight ? '#f2f2f7' : '#000000';
        c.fillRect(0, 0, BG_W, BG_H);

        if (loadedCoverImg && loadedCoverImg.naturalWidth > 0 && loadedCoverImg.naturalHeight > 0) {
            c.save();
            c.globalAlpha = inHub ? (isLight ? 0.08 : 0.16) : (isLight ? 0.34 : 0.72);
            const iw = loadedCoverImg.naturalWidth;
            const ih = loadedCoverImg.naturalHeight;
            const scale = Math.max(BG_W / iw, BG_H / ih) * 1.08;
            const dw = iw * scale;
            const dh = ih * scale;
            c.drawImage(loadedCoverImg, (BG_W - dw) * 0.5, (BG_H - dh) * 0.5, dw, dh);
            c.restore();
        }

        const auraAlpha = inHub ? (isLight ? 0.12 : 0.18) : (isLight ? 0.18 : 0.24);
        const grad1 = c.createRadialGradient(BG_W * 0.14, BG_H * 0.16, 8, BG_W * 0.14, BG_H * 0.16, BG_W * 0.56);
        grad1.addColorStop(0, `rgba(${r1}, ${g1}, ${b1}, ${auraAlpha})`);
        grad1.addColorStop(1, 'rgba(0, 0, 0, 0)');
        c.fillStyle = grad1;
        c.fillRect(0, 0, BG_W, BG_H);

        const grad2 = c.createRadialGradient(BG_W * 0.86, BG_H * 0.22, 8, BG_W * 0.86, BG_H * 0.22, BG_W * 0.52);
        grad2.addColorStop(0, `rgba(${r2}, ${g2}, ${b2}, ${auraAlpha * 0.88})`);
        grad2.addColorStop(1, 'rgba(0, 0, 0, 0)');
        c.fillStyle = grad2;
        c.fillRect(0, 0, BG_W, BG_H);

        if (inHub) {
            paintHubDomProxy(c, glWidth || 1280, glHeight || 800);
        }

        try {
            gl.bindTexture(gl.TEXTURE_2D, texSharp);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, backdropCanvas);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
        } catch (_e) {
            /* 若偶发跨域污染，立即重建干净离屏画布确保折射永不中断 */
            backdropCanvas = ctx.doc.createElement('canvas');
            backdropCanvas.width = BG_W;
            backdropCanvas.height = BG_H;
            backdropCtx = typeof backdropCanvas.getContext === 'function' ? backdropCanvas.getContext('2d') : null;
            return;
        }

        buildKawasePyramidFromSharp();
    }

    function syncViewportSize() {
        if (!gl || !glCanvas || typeof window === 'undefined') return false;
        /* ★ glCanvas 固定为 position:fixed; inset:0; 100vw×100vh，直接读 window.innerWidth/Height，
           绝不在每帧读取 glCanvas.clientWidth 触发同步布局回流（可消除指针扫动 60+ 次强制 Layout） */
        const w = Math.max(1, Math.round(window.innerWidth || 1280));
        const h = Math.max(1, Math.round(window.innerHeight || 800));
        const dprCap = isLowPerfTier() ? 1.0 : 1.5;
        const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
        const bw = Math.round(w * dpr);
        const bh = Math.round(h * dpr);
        if (bw !== glCanvas.width || bh !== glCanvas.height) {
            glCanvas.width = bw;
            glCanvas.height = bh;
            islandsDirty = true;
        }
        glWidth = w;
        glHeight = h;
        glDpr = dpr;
        return true;
    }

    /* ---------- 悬浮玻璃岛几何缓存与弹窗避让（大幅削减每帧强制布局回流） ---------- */
    const CHROME_ISLAND_SELECTORS = [
        '#ariaWsRail',
        '#ariaWsBottomBar',
        '.aria-tb-search',
        '.aria-tb-nav',
        '#ariaWsSubbar',
        '.top-action-buttons',
        '.lyric-offset-control',
        '.bottom-control-bar',
        '.plm-toggle',
        '.pl-stage-spotlight',
        '.player-container.view-cover:not(.preview-player) .player-controls-wrapper',
    ];
    const STAGE_ONLY_SEL = '.player-container, .top-action-buttons, #lyricOffsetControl, #playlistManagerToggle, .bottom-control-bar';
    const MODAL_BLOCKER_SEL = [
        '#viewModeOverlay.visible',
        '#selfFavOverlay.visible',
        '#sleepTimerOverlay.visible',
        '#lyricSourceOverlay.visible',
        '#playSourceOverlay.visible',
        '#colorPickerOverlay.visible',
        '#diagnosticsOverlay.visible',
        '#ariaOobeOverlay.visible',
        '#eqPanel.visible',
        '#ariaStemMixerPanel.visible',
        '#desktopWidgetsOverlay.visible',
        '#plmPanel.visible',
        '#ariaStageMoreMenu.visible',
        '#ctxMenu.visible',
        '#settingsOverlay.visible',
        '#aiModelsOverlay.visible',
        '#aiTestResultOverlay.visible',
        '#addToPlaylistOverlay.visible',
        '#importPlaylistOverlay.visible',
        '#createPlaylistModalOverlay.visible',
        '.aria-dialog-overlay.visible',
        '#welcomeOverlay:not(.hidden)',
    ].join(',');

    const activePortals = new Map();

    function refreshChromeIslandCache(nowMs) {
        const list = [];
        if (!ctx.doc || typeof ctx.doc.querySelector !== 'function') {
            cachedIslands = list;
            islandsDirty = false;
            lastIslandsRefreshMs = nowMs;
            return list;
        }

        const modalBlocking = Boolean(ctx.doc.querySelector(MODAL_BLOCKER_SEL));
        const inHub = Boolean(ctx.body && ctx.body.classList.contains('aria-hub-open'));
        const isZen = Boolean(ctx.root && ctx.root.classList.contains('is-zen'));
        const zenScopes = isZen
            ? new Set(String(ctx.root.getAttribute('data-zen-scope') || '').split(/\s+/).filter(Boolean))
            : null;

        if (!modalBlocking) {
            for (let i = 0; i < CHROME_ISLAND_SELECTORS.length; i++) {
                const el = ctx.doc.querySelector(CHROME_ISLAND_SELECTORS[i]);
                if (!el || !el.isConnected || typeof el.getBoundingClientRect !== 'function') continue;
                if (inHub && typeof el.closest === 'function' && el.closest(STAGE_ONLY_SEL)) continue;
                if (!inHub && el.id === 'ariaWsBottomBar') continue;
                if (isZen) {
                    if (el.id === 'ariaWsRail' || el.id === 'ariaWsSubbar'
                        || el.classList.contains('aria-tb-search')
                        || el.classList.contains('aria-tb-nav')) {
                        continue;
                    }
                    if (zenScopes && zenScopes.has('info') && el.classList.contains('player-controls-wrapper')) continue;
                    if (zenScopes && zenScopes.has('bottom') && el.classList.contains('bottom-control-bar')) continue;
                    if (zenScopes && zenScopes.has('queue') && el.classList.contains('plm-toggle')) continue;
                    if (zenScopes && zenScopes.has('offset') && el.classList.contains('lyric-offset-control')) continue;
                }
                const cs = typeof getComputedStyle === 'function' ? getComputedStyle(el) : null;
                if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05)) continue;
                const r = el.getBoundingClientRect();
                if (r.width < 18 || r.height < 18) continue;
                if (r.right < 0 || r.bottom < 0 || r.left > glWidth || r.top > glHeight) continue;
                const rawR = cs ? parseFloat(cs.borderTopLeftRadius) : 24;
                const minHalf = Math.min(r.width, r.height) * 0.5;
                const radius = Math.min(Number.isFinite(rawR) ? rawR : 24, minHalf);
                // 严控倒角厚度上限（<= 38% 短半轴），绝不侵入内部图标与文字区
                const rimPx = Math.min(opt.rimPx, Math.max(6.0, minHalf * 0.38));
                list.push({
                    x: r.left,
                    y: r.top,
                    w: r.width,
                    h: r.height,
                    radius,
                    bezelShine: opt.bezelShine,
                    rimPx,
                    bodyMode: 0.0,
                    frost: 0.0,
                });
            }
        }
        cachedIslands = list;
        islandsDirty = false;
        lastIslandsRefreshMs = nowMs;
        return list;
    }

    function collectRenderIslands(nowMs) {
        if (islandsDirty || (nowMs - lastIslandsRefreshMs) >= 2000) {
            refreshChromeIslandCache(nowMs);
        }
        if (activePortals.size === 0) return cachedIslands;

        const list = cachedIslands.slice();
        for (const [key, entry] of activePortals) {
            if (key && key !== ctx.body && !key.isConnected) {
                activePortals.delete(key);
                continue;
            }
            const rect = entry.rectOverride || (key && typeof key.getBoundingClientRect === 'function' ? key.getBoundingClientRect() : null);
            if (!rect || rect.width < 6 || rect.height < 6) continue;
            const sw = entry.swell || 1;
            const swY = entry.swellY || sw;
            const w = rect.width * sw;
            const h = rect.height * swY;
            const x = rect.left + (rect.width - w) * 0.5;
            const y = rect.top + (rect.height - h) * 0.5;
            const radius = Math.min(w, h) * 0.5;
            list.push({
                x,
                y,
                w,
                h,
                radius,
                bezelShine: Math.min(0.95, opt.bezelShine * 1.15),
                rimPx: entry.bodyMode === 0.0 ? Math.min(opt.rimPx, Math.max(5.0, radius * 0.42)) : Math.max(9.0, radius * 0.90),
                bodyMode: entry.bodyMode !== undefined ? entry.bodyMode : 1.0,
                frost: entry.frost !== undefined ? entry.frost : 0.0,
            });
        }
        return list;
    }

    function isPointNearAnyIsland(px, py, pad) {
        for (let i = 0; i < cachedIslands.length; i++) {
            const it = cachedIslands[i];
            if (px >= it.x - pad && px <= it.x + it.w + pad && py >= it.y - pad && py <= it.y + it.h + pad) {
                return true;
            }
        }
        return false;
    }

    function drawIslandsOnly(nowMs) {
        if (destroyed || !gl || !progIsland) return;
        syncViewportSize();

        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, glCanvas.width, glCanvas.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);

        const islands = collectRenderIslands(nowMs);
        if (!islands.length) return;

        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.bindVertexArray(vaoEmpty);
        gl.useProgram(progIsland.prog);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texSharp);
        gl.uniform1i(progIsland.u.uTexSharp, 0);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, texMed);
        gl.uniform1i(progIsland.u.uTexMed, 1);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, texWide);
        gl.uniform1i(progIsland.u.uTexWide, 2);

        const lowPerf = isLowPerfTier();
        // 按压内部辉光衰减计算（bilalgursen LIGHT: rise 0.24s / fade 0.42s）
        let pGlowStrength = 0.0;
        if (pressGlowState.active) {
            const ageSec = Math.max(0, (nowMs - pressGlowState.startMs) * 0.001);
            if (pressGlowState.held) {
                pGlowStrength = Math.min(1.0, ageSec / 0.20);
            } else {
                const fadeAge = Math.max(0, (nowMs - pressGlowState.releaseMs) * 0.001);
                pGlowStrength = pressGlowState.peak * Math.max(0, 1 - fadeAge / 0.42);
                if (pGlowStrength <= 0.004) {
                    pressGlowState.active = false;
                    pGlowStrength = 0.0;
                }
            }
        }
        gl.uniform2f(progIsland.u.uResolution, glWidth, glHeight);
        gl.uniform4f(progIsland.u.uVisual, isLight ? 1.0 : 0.0, opt.rimOpacity, opt.fresnelBoost, (reducedMotion || lowPerf) ? 0.0 : flowAmp);
        gl.uniform4f(progIsland.u.uPointer, pointerX, pointerY, enablePortal ? pointerActive : 0.0, (nowMs - startPerfMs) * 0.001);
        gl.uniform4f(progIsland.u.uPressGlow, pressGlowState.x, pressGlowState.y, pressGlowState.radius, pGlowStrength);
        gl.uniform3f(progIsland.u.uTintColor, accentRgb[0] / 255, accentRgb[1] / 255, accentRgb[2] / 255);

        for (let i = 0; i < islands.length; i++) {
            const it = islands[i];
            gl.uniform4f(progIsland.u.uRect, it.x, it.y, it.w, it.h);
            gl.uniform4f(progIsland.u.uShape, it.radius, it.bezelShine, it.rimPx, it.bodyMode);
            gl.uniform4f(progIsland.u.uOptics, opt.ior, lowPerf ? 0.0 : opt.dispersion, opt.bezelPull, it.frost || 0.0);
            gl.drawArrays(gl.TRIANGLES, 0, 6);
        }
    }

    function renderFrame(nowMs) {
        if (destroyed || !gl || !progIsland) return;
        if (isSoftwareOrMinimal()) {
            if (glCanvas && glCanvas.style.display !== 'none') glCanvas.style.display = 'none';
            return;
        }
        if (glCanvas && glCanvas.style.display === 'none') glCanvas.style.display = 'block';
        syncViewportSize();
        const liveFresh = (nowMs - lastLiveStageTapMs) < 900 && !(ctx.body && ctx.body.classList.contains('aria-hub-open'));
        if (backdropDirty && !liveFresh) {
            paintBackdropAndBuildMips();
        }
        drawIslandsOnly(nowMs);
    }

    function isBgThrottled() {
        if (!ctx.doc) return false;
        if (ctx.doc.hidden) return true;
        const root = ctx.doc.documentElement;
        if (!root || !root.classList) return false;
        if (root.classList.contains('is-window-hidden')) return true;
        /* 仅在真正失焦节流时停液态玻璃；前台打开发现/曲库玻璃层（aria-hub-open）保持正常渲染 */
        if (root.classList.contains('is-bg-throttled') && typeof ctx.doc.hasFocus === 'function' && ctx.doc.hasFocus() === false) {
            return true;
        }
        return false;
    }

    function requestRender(durationMs) {
        if (destroyed || !gl) return;
        if (isBgThrottled()) {
            if (rafId && typeof cancelAnimationFrame === 'function') {
                cancelAnimationFrame(rafId);
                rafId = 0;
            }
            return;
        }
        if (isSoftwareOrMinimal()) {
            if (glCanvas && glCanvas.style.display !== 'none') glCanvas.style.display = 'none';
            return;
        }
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        animUntilMs = Math.max(animUntilMs, now + Math.max(0, durationMs || 0));
        if (rafId || typeof requestAnimationFrame !== 'function') return;
        const tick = (ts) => {
            rafId = 0;
            if (destroyed || !gl || isBgThrottled()) return;
            if (isSoftwareOrMinimal()) {
                if (glCanvas && glCanvas.style.display !== 'none') glCanvas.style.display = 'none';
                return;
            }
            const cur = typeof ts === 'number' ? ts : (typeof performance !== 'undefined' ? performance.now() : Date.now());
            renderFrame(cur);
            if (cur < animUntilMs || activePortals.size > 0) {
                rafId = requestAnimationFrame(tick);
            }
        };
        rafId = requestAnimationFrame(tick);
    }

    function onLiveStageFrame(ev) {
        if (destroyed || !gl) return;
        if (isBgThrottled()) return;
        if (ctx.body && ctx.body.classList.contains('aria-hub-open')) return;
        const srcCanvas = ev && ev.detail;
        if (!srcCanvas) return;
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        lastLiveStageTapMs = now;
        const animating = now < animUntilMs || activePortals.size > 0;
        const lowOrMed = isLowPerfTier();
        const minInterval = lowOrMed ? (animating ? 42 : 90) : (animating ? 24 : 50);
        if (now - lastLiveUploadMs < minInterval) return;
        lastLiveUploadMs = now;
        if (uploadLiveCanvasToWebGL(srcCanvas)) {
            drawIslandsOnly(now);
        }
    }

    /* ---------- v6.0 交互弹簧引擎（bilalgursen/liquid-glass：Press / Travel / Flip / Slide） ---------- */
    if (enablePortal && !reducedMotion && ctx.doc && typeof ctx.doc.addEventListener === 'function') {
        const activeScrubs = new Map();
        const wobbleButtons = new Map();
        const GLASS_BTN_SEL = '.play-all-btn, .pl-head-pill, .pl-spot-btn, .hp-action-btn, .top-action-buttons .icon-action-btn, .plm-toggle';
        const GLASS_SEG_SEL = '.pl-gal-seg, .pl-gal-density, .setting-btn-group';
        let wobbleRafId = 0;
        let wobbleLastMs = 0;
        /** @type {{ el: HTMLElement, sx: {x:number,v:number}, sy: {x:number,v:number}, tx: {x:number,v:number}, ty: {x:number,v:number}, downX: number, downY: number, pid: number } | null} */
        let activePull = null;
        /** 记录每个分段容器上一次选中按钮的矩形，用于发射 GlassLens 弹簧折射滑块 */
        const lastSegRectMap = new WeakMap();

        function stepWobbleLoop(ts) {
            wobbleRafId = 0;
            if (destroyed || isSoftwareOrMinimal()) {
                for (const el of wobbleButtons.keys()) el.style.transform = '';
                wobbleButtons.clear();
                return;
            }
            const now = typeof ts === 'number' ? ts : (typeof performance !== 'undefined' ? performance.now() : Date.now());
            const dt = Math.min(0.05, Math.max(0.004, (now - (wobbleLastMs || now - 16)) * 0.001));
            wobbleLastMs = now;
            let anyAlive = false;
            for (const [el, st] of wobbleButtons) {
                if (!el.isConnected) {
                    wobbleButtons.delete(el);
                    continue;
                }
                const a1 = stepSpring(st.sx, st.txS, SPRINGS.hoverX.omega, SPRINGS.hoverX.zeta, dt);
                const a2 = stepSpring(st.sy, st.tyS, SPRINGS.hoverY.omega, SPRINGS.hoverY.zeta, dt);
                const a3 = stepSpring(st.px, st.tpx, SPRINGS.press.omega, SPRINGS.press.zeta, dt);
                const a4 = stepSpring(st.py, st.tpy, SPRINGS.press.omega, SPRINGS.press.zeta, dt);
                if (a1 || a2 || a3 || a4) {
                    anyAlive = true;
                    el.style.transform = `translate3d(${st.px.x.toFixed(2)}px, ${st.py.x.toFixed(2)}px, 0) scale(${st.sx.x.toFixed(4)}, ${st.sy.x.toFixed(4)})`;
                } else if (st.txS === 1 && st.tyS === 1 && st.tpx === 0 && st.tpy === 0) {
                    el.style.transform = '';
                    wobbleButtons.delete(el);
                } else {
                    el.style.transform = `translate3d(${st.px.x.toFixed(2)}px, ${st.py.x.toFixed(2)}px, 0) scale(${st.sx.x.toFixed(4)}, ${st.sy.x.toFixed(4)})`;
                }
            }
            if (anyAlive && typeof requestAnimationFrame === 'function') {
                wobbleRafId = requestAnimationFrame(stepWobbleLoop);
            }
        }

        function ensureButtonSpring(el) {
            let st = wobbleButtons.get(el);
            if (!st) {
                st = {
                    sx: { x: 1, v: 0 }, sy: { x: 1, v: 0 },
                    px: { x: 0, v: 0 }, py: { x: 0, v: 0 },
                    txS: 1, tyS: 1, tpx: 0, tpy: 0,
                };
                wobbleButtons.set(el, st);
            }
            if (!wobbleRafId && typeof requestAnimationFrame === 'function') {
                wobbleLastMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
                wobbleRafId = requestAnimationFrame(stepWobbleLoop);
            }
            return st;
        }

        function triggerPressGlow(clientX, clientY, targetEl) {
            const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
            let rad = 110;
            if (targetEl && typeof targetEl.getBoundingClientRect === 'function') {
                const r = targetEl.getBoundingClientRect();
                rad = Math.max(48, Math.min(180, Math.max(r.width, r.height) * 0.9));
            }
            pressGlowState.active = true;
            pressGlowState.held = true;
            pressGlowState.x = clientX;
            pressGlowState.y = clientY;
            pressGlowState.radius = rad;
            pressGlowState.startMs = now;
            pressGlowState.peak = 1.0;
            requestRender(320);
        }

        function releasePressGlow() {
            if (!pressGlowState.active || !pressGlowState.held) return;
            const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
            const ageSec = Math.max(0, (now - pressGlowState.startMs) * 0.001);
            pressGlowState.held = false;
            pressGlowState.releaseMs = now;
            pressGlowState.peak = Math.max(0.45, Math.min(1.0, ageSec / 0.20));
            requestRender(460);
        }

        /* 悬停异相液滴微颤（仅在 flowAmp > 0 时启用） */
        if (flowAmp > 0.05) {
            ctx.on(ctx.doc, 'pointerover', (ev) => {
                if (isSoftwareOrMinimal() || ev.pointerType === 'touch') return;
                const t = ev.target;
                if (!t || typeof t.closest !== 'function') return;
                const btn = t.closest(GLASS_BTN_SEL);
                if (!btn || (ev.relatedTarget && btn.contains(ev.relatedTarget))) return;
                const st = ensureButtonSpring(btn);
                st.txS = 1.036;
                st.tyS = 1.044;
                st.sx.v += 0.35;
                st.sy.v -= 0.18;
            }, { passive: true });

            ctx.on(ctx.doc, 'pointerout', (ev) => {
                const t = ev.target;
                if (!t || typeof t.closest !== 'function') return;
                const btn = t.closest(GLASS_BTN_SEL);
                if (!btn || (ev.relatedTarget && btn.contains(ev.relatedTarget))) return;
                const st = wobbleButtons.get(btn);
                if (st && (!activePull || activePull.el !== btn)) {
                    st.txS = 1;
                    st.tyS = 1;
                    st.tpx = 0;
                    st.tpy = 0;
                    ensureButtonSpring(btn);
                }
            }, { passive: true });
        }

        ctx.on(ctx.doc, 'pointermove', (ev) => {
            if (!gl || isSoftwareOrMinimal()) return;
            pointerX = ev.clientX;
            pointerY = ev.clientY;
            if (activePull && ev.pointerId === activePull.pid && activePull.el.isConnected) {
                const dx = ev.clientX - activePull.downX;
                const dy = ev.clientY - activePull.downY;
                const dist = Math.hypot(dx, dy);
                const reach = 8.5;
                const pullDist = reach * (1 - Math.exp(-dist * 0.032));
                const ang = Math.atan2(dy, dx);
                const st = ensureButtonSpring(activePull.el);
                st.tpx = Math.cos(ang) * pullDist;
                st.tpy = Math.sin(ang) * pullDist;
                st.txS = 1.04 + Math.abs(Math.cos(ang)) * (pullDist / reach) * 0.04;
                st.tyS = 1.04 + Math.abs(Math.sin(ang)) * (pullDist / reach) * 0.04;
            }
            const scrub = activeScrubs.get(ev.pointerId);
            if (scrub && scrub.el) {
                const entry = activePortals.get(scrub.el);
                if (entry) entry.rectOverride = scrub.makeRect(ev.clientX);
                pointerActive = 1.0;
                pointerNearIsland = true;
                requestRender(80);
                return;
            }
            const near = isPointNearAnyIsland(pointerX, pointerY, 150);
            if (!near) {
                if (pointerNearIsland) {
                    pointerNearIsland = false;
                    pointerActive = 0.0;
                    requestRender(16);
                }
                return;
            }
            pointerNearIsland = true;
            pointerActive = 1.0;
            requestRender(48);
            if (pointerStopTimer) {
                if (typeof ctx.clearTimeout === 'function') ctx.clearTimeout(pointerStopTimer);
                else clearTimeout(pointerStopTimer);
            }
            pointerStopTimer = ctx.setTimeout(() => {
                pointerActive = 0.0;
                pointerNearIsland = false;
                pointerStopTimer = 0;
                requestRender(16);
            }, 220);
        }, { passive: true });

        ctx.on(ctx.doc, 'pointerdown', (ev) => {
            if (ev.button !== 0 || isSoftwareOrMinimal()) return;
            const t = ev.target;
            if (!t || typeof t.closest !== 'function') return;

            /* 记录分段器点击前激活项的位置，供 click 发射 GlassLens 弹簧折射滑块 */
            const segGroup = t.closest(GLASS_SEG_SEL);
            if (segGroup) {
                const prevActive = segGroup.querySelector('.is-active, .active');
                if (prevActive && typeof prevActive.getBoundingClientRect === 'function') {
                    lastSegRectMap.set(segGroup, prevActive.getBoundingClientRect());
                }
            }

            /* 按压内部辉光：命任意玻璃岛或液态玻璃按钮时点亮 */
            const hitIslandOrBtn = t.closest(
                `${GLASS_BTN_SEL}, #ariaWsRail, #ariaWsBottomBar, .aria-tb-search, .aria-tb-nav, .top-action-buttons, .bottom-control-bar, .pl-stage-spotlight`
            );
            if (hitIslandOrBtn) {
                triggerPressGlow(ev.clientX, ev.clientY, hitIslandOrBtn);
            }

            /* 按钮按压液态膨胀 + vivid 模式凝胶拖拽 */
            const btn = t.closest(GLASS_BTN_SEL);
            if (btn && flowAmp > 0.05) {
                const st = ensureButtonSpring(btn);
                st.txS = 0.965;
                st.tyS = 0.965;
                if (flowAmp >= 0.5) {
                    activePull = { el: btn, downX: ev.clientX, downY: ev.clientY, pid: ev.pointerId };
                }
            }

            /* RangeSlider 水滴放大透镜（PRESS 弹簧展开至 44×24 澄澈折射镜头） */
            const scrubTrack = t.closest('.aria-ws-prog-track, .progress-bar, .setting-slider, input[type="range"]');
            if (scrubTrack && typeof scrubTrack.getBoundingClientRect === 'function') {
                const lensW = 44;
                const lensH = 24;
                const makeRect = (clientX) => {
                    const r = scrubTrack.getBoundingClientRect();
                    const cx = Math.max(r.left, Math.min(r.right, clientX));
                    const cy = r.top + r.height * 0.5;
                    return { left: cx - lensW * 0.5, top: cy - lensH * 0.5, width: lensW, height: lensH };
                };
                const entry = { rectOverride: makeRect(ev.clientX), swell: 0.85, swellY: 0.85, frost: 0.85 };
                activePortals.set(scrubTrack, entry);
                activeScrubs.set(ev.pointerId, { el: scrubTrack, makeRect });
                const sp = { x: 0, v: 0 };
                let lastMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
                const stepExpand = (ts) => {
                    if (!activePortals.has(scrubTrack) || destroyed) return;
                    const now = typeof ts === 'number' ? ts : (typeof performance !== 'undefined' ? performance.now() : Date.now());
                    const dt = Math.min(0.05, Math.max(0.004, (now - lastMs) * 0.001));
                    lastMs = now;
                    const alive = stepSpring(sp, 1, SPRINGS.press.omega, SPRINGS.press.zeta, dt);
                    const p = Math.max(0, Math.min(1.18, sp.x));
                    entry.swell = 0.82 + p * 0.28;
                    entry.swellY = 0.82 + p * 0.24;
                    entry.frost = Math.max(0, 1 - p);
                    requestRender(40);
                    if (alive && typeof requestAnimationFrame === 'function') requestAnimationFrame(stepExpand);
                };
                if (typeof requestAnimationFrame === 'function') requestAnimationFrame(stepExpand);
                requestRender(160);
            }
        }, { passive: true });

        const releasePointer = (ev) => {
            releasePressGlow();
            if (activePull && ev.pointerId === activePull.pid) {
                const st = ensureButtonSpring(activePull.el);
                st.tpx = 0;
                st.tpy = 0;
                st.txS = 1;
                st.tyS = 1;
                activePull = null;
            }
            const scrub = activeScrubs.get(ev.pointerId);
            if (scrub && scrub.el) {
                activePortals.delete(scrub.el);
                activeScrubs.delete(ev.pointerId);
                requestRender(40);
            }
        };
        ctx.on(ctx.doc, 'pointerup', releasePointer, { passive: true });
        ctx.on(ctx.doc, 'pointercancel', releasePointer, { passive: true });
        if (typeof window !== 'undefined') {
            ctx.on(window, 'blur', () => {
                releasePressGlow();
                activePull = null;
                for (const v of activeScrubs.values()) activePortals.delete(v.el);
                activeScrubs.clear();
                pointerActive = 0;
                pointerNearIsland = false;
                requestRender(32);
            }, { passive: true });
            ctx.on(window, 'aria:bg-throttle', (ev) => {
                const tier = ev && ev.detail ? ev.detail.tier : '';
                if (!tier && !destroyed && gl) {
                    islandsDirty = true;
                    requestRender(48);
                }
            });
        }

        function launchSegGlassLens(lensKey, fromRect, toRect, localSpec) {
            if (!lensKey || !fromRect || !toRect || isSoftwareOrMinimal()) return;
            const useLocal = Boolean(
                localSpec && localSpec.fromLocal && localSpec.toLocal
                && typeof lensKey.getBoundingClientRect === 'function'
            );
            const startX = useLocal ? localSpec.fromLocal.left : fromRect.left;
            const targetX = useLocal ? localSpec.toLocal.left : toRect.left;
            const startW = useLocal ? localSpec.fromLocal.width : fromRect.width;
            const targetW = useLocal ? localSpec.toLocal.width : toRect.width;
            const targetY = useLocal ? localSpec.toLocal.top : toRect.top;
            const targetH = useLocal ? localSpec.toLocal.height : toRect.height;
            if (Math.abs(targetX - startX) <= 3) return;

            const resolveRect = (curX, curW) => {
                if (useLocal && lensKey.isConnected) {
                    const gr = lensKey.getBoundingClientRect();
                    return { left: gr.left + curX, top: gr.top + targetY, width: curW, height: targetH };
                }
                return { left: curX, top: targetY, width: curW, height: targetH };
            };

            /* 分段器含文字与图标：严格使用 bodyMode: 0.0（仅绘微倒角折光与弧光边，中心 100% 透明绝不遮挡文字与图标） */
            const entry = {
                rectOverride: resolveRect(startX, startW),
                swell: 1.0,
                swellY: 1.0,
                bodyMode: 0.0,
                frost: 0.0,
            };
            activePortals.set(lensKey, entry);
            const sx = { x: startX, v: 0 };
            const swSp = { x: startW, v: 0 };
            let lastMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
            const stepLens = (ts) => {
                if (!activePortals.has(lensKey) || destroyed) return;
                const now = typeof ts === 'number' ? ts : (typeof performance !== 'undefined' ? performance.now() : Date.now());
                const dt = Math.min(0.05, Math.max(0.004, (now - lastMs) * 0.001));
                lastMs = now;
                const a1 = stepSpring(sx, targetX, SPRINGS.slide.omega, SPRINGS.slide.zeta, dt);
                const a2 = stepSpring(swSp, targetW, SPRINGS.slide.omega, SPRINGS.slide.zeta, dt);
                const speedNorm = Math.min(1, Math.abs(sx.v) / 620);
                entry.swell = 1 + speedNorm * 0.06;
                entry.swellY = 1 + speedNorm * 0.04;
                entry.rectOverride = resolveRect(sx.x, swSp.x);
                requestRender(40);
                if ((a1 || a2) && typeof requestAnimationFrame === 'function') {
                    requestAnimationFrame(stepLens);
                } else {
                    activePortals.delete(lensKey);
                    islandsDirty = true;
                    requestRender(32);
                }
            };
            if (typeof requestAnimationFrame === 'function') requestAnimationFrame(stepLens);
            else ctx.setTimeout(() => { activePortals.delete(lensKey); requestRender(32); }, 240);
            islandsDirty = true;
            requestRender(260);
        }

        /* 监听全站分段滑块事件（实时锚定 group 坐标，即使右侧密度条收起/展开导致控件位移也绝不错位） */
        ctx.on(ctx.doc, 'aria:seg-slide', (ev) => {
            const d = ev && ev.detail;
            if (!d || !d.group || !d.fromRect || !d.toRect) return;
            launchSegGlassLens(d.group, d.fromRect, d.toRect, { fromLocal: d.fromLocal, toLocal: d.toLocal });
        });

        ctx.on(ctx.doc, 'click', (ev) => {
            const t = ev.target;
            if (!t || typeof t.closest !== 'function') return;

            /* GlassTabs / GlassLens：设置页分段按钮切换时同步发射透明折射透镜 */
            const segBtn = t.closest('.setting-btn-group > .setting-btn');
            if (segBtn) {
                const group = segBtn.closest(GLASS_SEG_SEL);
                const fromRect = group ? lastSegRectMap.get(group) : null;
                if (group && fromRect && typeof segBtn.getBoundingClientRect === 'function') {
                    launchSegGlassLens(group, fromRect, segBtn.getBoundingClientRect());
                }
                return;
            }

            if (t.closest('.aria-ws-rail-item[data-ws-route], .source-btn, .artist-tab')) {
                islandsDirty = true;
                requestRender(260);
                return;
            }

            /* Switch Flip：PRESS 欠阻尼弹簧水滴透镜翻转 */
            const sw = t.closest('.toggle-switch, .mm-switch, .setting-toggle');
            if (sw && typeof sw.getBoundingClientRect === 'function') {
                const input = sw.querySelector('input[type="checkbox"]');
                const checked = input ? input.checked : sw.classList.contains('on');
                const r = sw.getBoundingClientRect();
                const knobW = 34;
                const knobH = 22;
                const startX = checked ? r.left + 2 : r.right - knobW - 2;
                const endX = checked ? r.right - knobW - 2 : r.left + 2;
                const topY = r.top + (r.height - knobH) * 0.5;
                const entry = { rectOverride: { left: startX, top: topY, width: knobW, height: knobH }, swell: 1.06, swellY: 1.06, frost: 0.12 };
                activePortals.set(sw, entry);
                const sp = { x: 0, v: 0 };
                let lastMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
                const stepKnob = (ts) => {
                    if (!activePortals.has(sw) || destroyed) return;
                    const now = typeof ts === 'number' ? ts : (typeof performance !== 'undefined' ? performance.now() : Date.now());
                    const dt = Math.min(0.05, Math.max(0.004, (now - lastMs) * 0.001));
                    lastMs = now;
                    const alive = stepSpring(sp, 1, SPRINGS.press.omega, SPRINGS.press.zeta, dt);
                    const p = Math.max(-0.1, Math.min(1.12, sp.x));
                    const mid = Math.sin(Math.max(0, Math.min(1, p)) * Math.PI);
                    entry.swell = 1 + mid * 0.22;
                    entry.swellY = 1 + mid * 0.14;
                    entry.frost = Math.max(0.04, 1 - mid * 0.95);
                    entry.rectOverride = { left: startX + (endX - startX) * p, top: topY, width: knobW, height: knobH };
                    requestRender(40);
                    if (alive && typeof requestAnimationFrame === 'function') requestAnimationFrame(stepKnob);
                    else {
                        activePortals.delete(sw);
                        requestRender(32);
                    }
                };
                if (typeof requestAnimationFrame === 'function') requestAnimationFrame(stepKnob);
                else ctx.setTimeout(() => { activePortals.delete(sw); requestRender(32); }, 240);
            }
        }, { passive: true });

        ctx.onCleanup(() => {
            if (wobbleRafId && typeof cancelAnimationFrame === 'function') {
                cancelAnimationFrame(wobbleRafId);
                wobbleRafId = 0;
            }
            for (const el of wobbleButtons.keys()) {
                if (el && el.isConnected) el.style.transform = '';
            }
            wobbleButtons.clear();
        });
    }

    /* ---------- 配色、封面取色与启动屏同步 ---------- */
    function applyPalette(hue1, sat1, hue2) {
        const h1 = ((hue1 % 360) + 360) % 360;
        const h2 = ((hue2 % 360) + 360) % 360;
        const s1 = Math.max(0.45, Math.min(0.88, sat1 || 0.78));
        auraRgb1 = hslToRgb(h1, Math.min(0.90, s1 + 0.08), isLight ? 0.62 : 0.52);
        auraRgb2 = hslToRgb(h2, Math.min(0.84, s1), isLight ? 0.66 : 0.48);
        ctx.setVar('--lg-aura-1', auraRgb1.join(', '));
        ctx.setVar('--lg-aura-2', auraRgb2.join(', '));

        if (isTinted) {
            accentRgb = hslToRgb(h1, Math.min(0.92, s1 + 0.14), 0.64);
            const hex = rgbToHex(accentRgb);
            ctx.setVar('--lg-accent', hex);
            ctx.setVar('--lg-accent-rgb', accentRgb.join(', '));
            ctx.setVar('--aria-accent', hex);
            ctx.setVar('--aria-accent-rgb', accentRgb.join(', '));
            ctx.setVar('--lg-tint-rgb', accentRgb.join(', '));
        } else if (isBlue) {
            accentRgb = isLight ? [0, 122, 255] : [10, 132, 255];
            const hex = isLight ? '#007AFF' : '#0A84FF';
            ctx.setVar('--lg-accent', hex);
            ctx.setVar('--lg-accent-rgb', accentRgb.join(', '));
            ctx.setVar('--aria-accent', hex);
            ctx.setVar('--aria-accent-rgb', accentRgb.join(', '));
        } else {
            accentRgb = isLight ? [250, 35, 59] : [250, 45, 72];
            const hex = isLight ? '#fa233b' : '#fa2d48';
            ctx.setVar('--lg-accent', hex);
            ctx.setVar('--lg-accent-rgb', accentRgb.join(', '));
            ctx.setVar('--aria-accent', hex);
            ctx.setVar('--aria-accent-rgb', accentRgb.join(', '));
        }
        backdropDirty = true;
        requestRender(80);
    }

    function publishGlassSplash(accentHex) {
        if (typeof ctx.setSplashTheme !== 'function') return;
        const accent = accentHex || (isBlue ? (isLight ? '#007AFF' : '#0A84FF') : (isLight ? '#FA233B' : '#FA2D48'));
        ctx.setSplashTheme({
            mode: isLight ? 'light' : 'dark',
            bg: isLight
                ? 'radial-gradient(66% 56% at 50% 44%, rgba(255, 255, 255, 0.96) 0%, #f2f2f7 100%)'
                : (isTinted
                    ? 'radial-gradient(66% 56% at 50% 44%, rgba(44, 54, 78, 0.50) 0%, #000000 100%)'
                    : 'radial-gradient(66% 56% at 50% 44%, rgba(28, 28, 30, 0.72) 0%, #000000 100%)'),
            fg: isLight ? '#16181d' : 'rgba(248, 250, 255, 0.95)',
            muted: isLight ? 'rgba(22, 24, 29, 0.54)' : 'rgba(235, 240, 255, 0.48)',
            accent,
            glow: isLight
                ? 'radial-gradient(circle, rgba(255, 255, 255, 0.95) 0%, rgba(10, 132, 255, 0.16) 54%, transparent 74%)'
                : `radial-gradient(circle, ${accent}48 0%, rgba(10, 132, 255, 0.18) 52%, transparent 74%)`,
            surface: isLight ? 'rgba(255, 255, 255, 0.64)' : 'rgba(255, 255, 255, 0.10)',
            border: isLight ? 'rgba(255, 255, 255, 0.90)' : 'rgba(255, 255, 255, 0.24)',
            font: '"SF Pro Display", "Segoe UI", "PingFang SC", "Microsoft YaHei UI", sans-serif',
        });
    }

    function loadCoverImageForWebGL(rawSrc) {
        if (!rawSrc || rawSrc === loadedCoverKey || rawSrc.startsWith('data:image/svg') || typeof Image === 'undefined') return;
        loadedCoverKey = rawSrc;
        let safeSrc = rawSrc.startsWith('//') ? `https:${rawSrc}` : rawSrc;
        try {
            if (/^https?:\/\//i.test(safeSrc) && typeof location !== 'undefined') {
                const u = new URL(safeSrc, location.href);
                if (u.origin !== location.origin) {
                    safeSrc = `/proxy?url=${encodeURIComponent(u.href)}`;
                }
            }
        } catch (_e) { /* keep safeSrc */ }
        const probe = new Image();
        probe.crossOrigin = 'anonymous';
        probe.onload = () => {
            if (destroyed || loadedCoverKey !== rawSrc) return;
            loadedCoverImg = probe;
            backdropDirty = true;
            requestRender(120);
        };
        probe.onerror = () => {
            if (loadedCoverKey === rawSrc) loadedCoverImg = null;
        };
        probe.src = safeSrc;
    }

    let lastCoverSrc = '';
    let pendingCoverSrc = '';
    let auraSeq = 0;
    function syncCoverAura() {
        const img = ctx.getCurrentCoverImg();
        const src = (img && (img.currentSrc || img.getAttribute('src') || img.src)) || '';
        if (!src || src.startsWith('data:image/svg') || src === lastCoverSrc || src === pendingCoverSrc) return;
        loadCoverImageForWebGL(src);
        pendingCoverSrc = src;
        const seq = ++auraSeq;
        if (typeof ctx.sampleCoverPixels === 'function') {
            ctx.sampleCoverPixels(img, 28, (pixels) => {
                if (seq !== auraSeq || destroyed) return;
                pendingCoverSrc = '';
                const hues = extractHuesFromPixels(pixels);
                if (hues) {
                    lastCoverSrc = src;
                    applyPalette(hues.h1, hues.s1, hues.h2);
                }
            });
            return;
        }
        pendingCoverSrc = '';
    }

    /* 精确区分浅色舞台与深色 3D 视觉器舞台：
       浅色模式下，经典封面/歌词/飞入/词云/版画/白昼琉璃均为浅色亮底（文字用深墨色）；
       仅真正全屏暗色画布的视觉器（pv/tunnel/abyss/neon/astrolabe/automaton/prism/focalcut/暗色 vitrail）切换亮白前景 */
    const DARK_STAGE_CLASSES = [
        'view-pv', 'view-tunnel', 'view-neon',
        'view-astrolabe', 'view-automaton', 'view-prism', 'view-focalcut',
        'view-hakoniwa', 'view-dimension', 'view-tempera', 'view-jizura',
    ];
    function syncStageLuma() {
        if (!isLight) return;
        let isDarkStage = false;
        try {
            const pc = ctx.doc && typeof ctx.doc.querySelector === 'function'
                ? ctx.doc.querySelector('.player-container:not(.preview-player)')
                : null;
            const cls = pc && pc.classList ? pc.classList : null;
            if (cls) {
                for (let i = 0; i < DARK_STAGE_CLASSES.length; i++) {
                    if (cls.contains(DARK_STAGE_CLASSES[i])) {
                        isDarkStage = true;
                        break;
                    }
                }
                if (!isDarkStage && cls.contains('view-vitrail')) {
                    const settings = typeof globalThis !== 'undefined' ? globalThis.appSettings : null;
                    const vp = settings && settings.modeSettings && settings.modeSettings.vitrail
                        ? settings.modeSettings.vitrail.vitrailPreset
                        : '';
                    isDarkStage = vp !== 'ivory_sunlit';
                }
            }
        } catch (_e) { /* ignore luma probe error */ }
        ctx.setAttr('data-aria-mod-stage-luma', isDarkStage ? 'dark' : 'light');
    }

    /* ---------- 挂载 WebGL2、实时舞台帧监听、浏览页滚动折射与侧栏平滑追踪 ---------- */
    applyPalette(isBlue ? 211 : 352, 0.86, isBlue ? 255 : 238);
    syncStageLuma();
    publishGlassSplash();
    /* 将 WebGL2 上下文初始化与首帧渲染延至下一帧，避免冷启动挂载外观模组时阻塞首屏绘制引起卡顿 */
    const bootWebGL = () => {
        if (destroyed) return;
        initWebGL();
        syncCoverAura();
        ctx.setTimeout(syncCoverAura, 480);
        requestRender(320);
    };
    if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(bootWebGL);
    } else {
        bootWebGL();
    }

    if (ctx.doc && typeof ctx.doc.addEventListener === 'function') {
        ctx.on(ctx.doc, 'aria:stage-frame', onLiveStageFrame);
        let hubScrollEndTimer = 0;
        ctx.on(ctx.doc, 'scroll', (ev) => {
            if (!gl || isSoftwareOrMinimal()) return;
            if (!ctx.body || !ctx.body.classList.contains('aria-hub-open')) return;
            /* 忽略展台底部微缩胶片条的 60fps 横向追焦滚动，避免每帧触发 FBO 重建 */
            const st = ev && ev.target;
            if (st && st.classList && st.classList.contains('pl-stage-rail')) return;
            const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
            if (hubScrollEndTimer) {
                if (typeof ctx.clearTimeout === 'function') ctx.clearTimeout(hubScrollEndTimer);
                else clearTimeout(hubScrollEndTimer);
            }
            hubScrollEndTimer = ctx.setTimeout(() => {
                hubScrollEndTimer = 0;
                if (!destroyed && ctx.body && ctx.body.classList.contains('aria-hub-open')) {
                    backdropDirty = true;
                    requestRender(16);
                }
            }, 140);
            if (now - lastHubScrollMs < 150) return;
            lastHubScrollMs = now;
            backdropDirty = true;
            requestRender(16);
        }, { passive: true, capture: true });
    }

    if (typeof window !== 'undefined') {
        ctx.on(window, 'resize', () => {
            backdropDirty = true;
            islandsDirty = true;
            requestRender(220);
        }, { passive: true });
    }

    const railEl = ctx.doc.getElementById('ariaWsRail');
    if (railEl && typeof MutationObserver !== 'undefined') {
        const getRailGeomKey = () => [
            railEl.classList.contains('aria-rail-peek') ? 'P' : '0',
            railEl.classList.contains('is-rail-closing') ? 'C' : '0',
            railEl.classList.contains('has-modal-backdrop') ? 'M' : '0',
            railEl.style.width || '',
        ].join('|');
        let lastRailKey = getRailGeomKey();
        const railMo = new MutationObserver(() => {
            if (!gl || isSoftwareOrMinimal()) return;
            const nextKey = getRailGeomKey();
            if (nextKey === lastRailKey) return;
            lastRailKey = nextKey;
            islandsDirty = true;
            requestRender(320);
        });
        railMo.observe(railEl, { attributes: true, attributeFilter: ['class', 'style'] });
        ctx.onCleanup(() => railMo.disconnect());
    }

    if (typeof MutationObserver !== 'undefined' && ctx.body) {
        const getBodyStateKey = () => {
            const b = ctx.body;
            if (!b) return '';
            const cl = b.classList;
            return [
                cl.contains('aria-hub-open') ? '1' : '0',
                cl.contains('perf-low') ? 'L' : (cl.contains('perf-minimal') ? 'M' : 'H'),
                b.getAttribute('data-view-mode') || '',
                cl.contains('aria-ws-nav-suppressed') ? 'S' : '0',
                cl.contains('zen-mode') ? 'Z' : '0',
            ].join('|');
        };
        let lastBodyKey = getBodyStateKey();
        const mo = new MutationObserver((muts) => {
            let onlyBody = true;
            for (let i = 0; i < muts.length; i++) {
                if (muts[i].target !== ctx.body) { onlyBody = false; break; }
            }
            if (onlyBody) {
                const nextKey = getBodyStateKey();
                if (nextKey === lastBodyKey) return;
                lastBodyKey = nextKey;
            }
            syncStageLuma();
            if (!gl && !isSoftwareOrMinimal()) {
                initWebGL();
            }
            backdropDirty = true;
            islandsDirty = true;
            requestRender(300);
        });
        mo.observe(ctx.body, { attributes: true, attributeFilter: ['class', 'data-view-mode'] });
        const pcEl = ctx.doc.querySelector('.player-container:not(.preview-player)');
        if (pcEl) mo.observe(pcEl, { attributes: true, attributeFilter: ['class'] });
        const ovIds = [
            'viewModeOverlay', 'selfFavOverlay', 'sleepTimerOverlay',
            'lyricSourceOverlay', 'playSourceOverlay', 'colorPickerOverlay',
            'diagnosticsOverlay', 'ariaOobeOverlay', 'ariaWsSubbar',
            'ariaGlobalSearchDrop', 'ariaStageMoreMenu', 'welcomeOverlay',
            'eqPanel', 'ariaStemMixerPanel', 'desktopWidgetsOverlay',
            'ariaMvExportOverlay', 'ariaLyricNotesOverlay', 'ariaRoomOverlay',
            'ariaShortcutGuideOverlay',
            'plmPanel', 'ctxMenu', 'settingsOverlay',
        ];
        for (let i = 0; i < ovIds.length; i++) {
            const ov = ctx.doc.getElementById(ovIds[i]);
            if (ov) mo.observe(ov, { attributes: true, attributeFilter: ['class'] });
        }
        ctx.onCleanup(() => mo.disconnect());
    }

    if (typeof MutationObserver !== 'undefined' && ctx.root) {
        const getZenKey = () => (ctx.root.classList.contains('is-zen') ? '1' : '0')
            + '|' + (ctx.root.getAttribute('data-zen-scope') || '');
        let lastZenKey = getZenKey();
        const zenMo = new MutationObserver(() => {
            const nextKey = getZenKey();
            if (nextKey === lastZenKey) return;
            lastZenKey = nextKey;
            islandsDirty = true;
            requestRender(480);
            ctx.setTimeout(() => {
                if (destroyed) return;
                islandsDirty = true;
                requestRender(120);
            }, 420);
        });
        zenMo.observe(ctx.root, { attributes: true, attributeFilter: ['class', 'data-zen-scope'] });
        ctx.onCleanup(() => zenMo.disconnect());
    }

    const coverNodes = [
        ctx.doc.getElementById('songCover'),
        ctx.doc.getElementById('songCover2'),
        ctx.doc.getElementById('ariaWsNowCover'),
        ctx.doc.getElementById('bottomSongCover'),
        ctx.doc.querySelector('.cover-area .song-cover-1'),
        ctx.doc.querySelector('.cover-area .song-cover-2'),
    ].filter((el, idx, arr) => Boolean(el) && arr.indexOf(el) === idx);
    for (const node of coverNodes) {
        ctx.on(node, 'load', () => {
            lastCoverSrc = '';
            pendingCoverSrc = '';
            syncCoverAura();
        });
    }
    if (typeof MutationObserver !== 'undefined' && coverNodes.length) {
        let coverMoPending = false;
        const coverMo = new MutationObserver(() => {
            if (coverMoPending) return;
            coverMoPending = true;
            ctx.setTimeout(() => {
                coverMoPending = false;
                syncCoverAura();
            }, 100);
        });
        for (const node of coverNodes) {
            coverMo.observe(node, { attributes: true, attributeFilter: ['src', 'style', 'class'] });
        }
        ctx.onCleanup(() => coverMo.disconnect());
    }

    /* ---------- 100% 零残留卸载 ---------- */
    ctx.onCleanup(() => {
        destroyed = true;
        if (rafId && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(rafId);
            rafId = 0;
        }
        if (pointerStopTimer) {
            clearTimeout(pointerStopTimer);
            pointerStopTimer = 0;
        }
        activePortals.clear();
        cachedIslands = [];
        if (gl) {
            try {
                if (progBlit) gl.deleteProgram(progBlit.prog);
                if (progKawase) gl.deleteProgram(progKawase.prog);
                if (progIsland) gl.deleteProgram(progIsland.prog);
                if (texLive) gl.deleteTexture(texLive);
                if (texSharp) gl.deleteTexture(texSharp);
                if (texMed) gl.deleteTexture(texMed);
                if (texWide) gl.deleteTexture(texWide);
                if (fboSharp) gl.deleteFramebuffer(fboSharp);
                if (fboMed) gl.deleteFramebuffer(fboMed);
                if (fboWide) gl.deleteFramebuffer(fboWide);
                if (vaoEmpty) gl.deleteVertexArray(vaoEmpty);
                const loseExt = gl.getExtension('WEBGL_lose_context');
                if (loseExt && typeof loseExt.loseContext === 'function') loseExt.loseContext();
            } catch (_e) { /* ignore GL cleanup error */ }
            gl = null;
        }
        if (glCanvas) {
            glCanvas.width = 0;
            glCanvas.height = 0;
            glCanvas.remove();
            glCanvas = null;
        }
        if (backdropCanvas) {
            backdropCanvas.width = 0;
            backdropCanvas.height = 0;
        }
        backdropCanvas = null;
        backdropCtx = null;
        loadedCoverImg = null;
    });

    if (typeof window !== 'undefined' && typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
            try { window.dispatchEvent(new Event('resize')); } catch (_e) { /* ignore */ }
        });
    }
})();
