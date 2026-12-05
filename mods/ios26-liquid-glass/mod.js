/* ============================================================================
 * mods/ios26-liquid-glass/mod.js — iOS 26 Liquid Glass v5.0
 *   (Analytic-Normal WebGL2 Crystal Bevel Optics + Zero-Washout Specular Rim)
 *
 * v5.0 光学与性能双重重构：
 *   1. 告别厚重塑料枕边与紫边脏晕：
 *      · 边环宽度精准收敛至 7.5–13.5px 光学倒角（小胶囊自适应 5.5–7px），绝不覆盖内部图标/文字；
 *      · 彻底移除拉黑边缘的 meniscusFold 与人工夸大 5.8× 的紫色色散伪影，改为真实解析 SDF 法线 +
 *        双角棚拍菲涅尔镜面细线（顶左主高光 + 底右反焦散）+ 柔和物理色散 + 指针跟随水晶流光；
 *      · 底层 CSS 采用 14–26px 高饱和通透毛玻璃，令滚动卡片化作柔和绚丽色场，文字零重影清晰锐利；
 *   2. 修复舞台浅色自适应与浏览页真实封面代理：
 *      · syncStageLuma() 精确区分亮色舞台（默认封面/歌词/飞入/词云/版画/白昼琉璃）与深色 3D 舞台，
 *        彻底解决浅色舞台导轨白字白底不可读问题；
 *      · HUB_PROXY_SEL 修正为真实 `.mm-card-cover` 与歌单/榜单封面节点；
 *      · 舞台 `.player-controls-wrapper` 纳入 WebGL2 光学边环，整体质感高度统一；
 *   3. 性能大幅优化：
 *      · 着色器采用解析法线（1 次 SDF 计算替代 5 次中心差分），片元开销降至约 1/4；
 *      · 玻璃岛几何缓存 + 指针邻近唤醒（光标远离玻璃岛时 0 帧渲染、0 强制布局回流）。
 * ============================================================================ */
(function () {
    const cfg = ctx.settings || {};
    const glassTone = String(cfg.glassTone || 'apple-dark');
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

    /* ---------- v5.0 晶透光学档位：薄而锐利的水晶倒角 + 高饱和柔光毛玻璃 ---------- */
    const OPTICS_MAP = {
        subtle: {
            ior: 1.44,
            dispersion: 0.015,
            rimPx: 7.5,
            refractScale: 0.95,
            heightScale: 0.72,
            rimOpacity: isLight ? 0.30 : 0.38,
            fresnelBoost: isLight ? 0.56 : 0.52,
            blurPx: '26px',
            bright: isLight ? '1.03' : '1.05',
        },
        standard: {
            ior: 1.50,
            dispersion: 0.032,
            rimPx: 10.5,
            refractScale: 1.35,
            heightScale: 0.88,
            rimOpacity: isLight ? 0.38 : 0.46,
            fresnelBoost: isLight ? 0.72 : 0.68,
            blurPx: '20px',
            bright: isLight ? '1.04' : '1.06',
        },
        prism: {
            ior: 1.58,
            dispersion: 0.062,
            rimPx: 13.5,
            refractScale: 1.85,
            heightScale: 1.04,
            rimOpacity: isLight ? 0.46 : 0.56,
            fresnelBoost: isLight ? 0.84 : 0.82,
            blurPx: '14px',
            bright: isLight ? '1.05' : '1.08',
        },
    };
    const FLOW_MAP = { calm: 0.0, medium: 0.24, vivid: 0.58 };

    const opt = OPTICS_MAP[opticsLevel] || OPTICS_MAP.standard;
    const flowAmp = FLOW_MAP[liquidFlow] !== undefined ? FLOW_MAP[liquidFlow] : 0.24;

    ctx.setVar('--lg-blur', opt.blurPx);
    ctx.setVar('--lg-bright', opt.bright);

    const reducedMotion = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
        : false;

    /* ---------- 颜色工具与封面动态色板 ---------- */
    let auraRgb1 = isBlue ? [10, 132, 255] : [250, 45, 72];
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

    /* 解析圆角 SDF + 光学纯净镜面着色器：
       - 单次 SDF 同时求距离 d 与精确外法线 n2（0 中心差分开销）
       - 仅在最外沿 6–13.5px 倒角绘制透明折射微光与 1.2px 双角水晶高光边线
       - 彻底杜绝暗灰脏环、紫色荧光假色散及对 DOM 文字/图标的遮挡 */
    const ISLAND_FS = `#version 300 es
precision highp float;

in vec2 vFragPx;
in vec2 vLocalPx;

uniform sampler2D uTexSharp;
uniform sampler2D uTexMed;
uniform sampler2D uTexWide;

uniform vec2 uResolution;
uniform vec4 uRect;        // x, y, w, h (CSS px)
uniform vec4 uShape;       // x=radius, y=cornerExp, z=rimPx, w=bodyMode (0=rim chrome, 1=full lens droplet)
uniform vec4 uOptics;      // x=ior, y=dispersion, z=refractScale, w=heightScale
uniform vec4 uVisual;      // x=isLight, y=rimOpacity, z=fresnelBoost, w=flowAmp
uniform vec4 uPointer;     // x=px, y=py, z=active(0..1), w=timeSec
uniform vec3 uTintColor;

out vec4 fragColor;

/* 精确圆角矩形 SDF + 解析 2D 单位外法线（与 CSS border-radius 0.0px 严丝合缝） */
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
    float rimPx = max(uShape.z, 4.0);
    float bodyMode = uShape.w;

    vec3 sdg = sdGlassBoxGrad(vLocalPx, halfSize, r);
    float d = sdg.x;
    vec2 nOut = sdg.yz; // 指向边界外的 2D 单位法线

    if (d > 0.55) discard;

    float effRim = bodyMode > 0.5 ? max(rimPx, min(halfSize.x, halfSize.y) * 0.92) : rimPx;
    float u = clamp(-d / effRim, 0.0, 1.0);

    // 面板中心平坦文字/图标区直接早退：100% 锐利零遮挡、零纹理采样
    if (bodyMode < 0.5 && u >= 0.992) discard;

    float edgeMask = 1.0 - smoothstep(-0.75, 0.25, d);

    // 光滑球面微倒角厚度与解析斜率（外沿陡峭折光，内侧平缓归零，无暗槽假阴影）
    float inv = 1.0 - u;
    float bevel = sqrt(max(0.0, 1.0 - inv * inv));
    // 温和解析斜率 dh/du = inv / sqrt(1 - inv^2 + eps)
    float slope = inv / sqrt(max(0.08, 1.0 - inv * inv));

    // 可选极轻液态流变微扰（仅调制斜率，不破坏轮廓）
    float flowShift = 0.0;
    if (uVisual.w > 0.005) {
        float t = uPointer.w * 0.95;
        float wv = sin(vLocalPx.x * 0.038 + t) * cos(vLocalPx.y * 0.034 - t * 0.68);
        flowShift = wv * 0.14 * uVisual.w * inv * smoothstep(0.0, 0.18, u);
    }

    // 3D 表面法线：外缘朝向边界外倾斜，构成晶透凸面微倒角
    float slopeGain = uOptics.w * (bodyMode > 0.5 ? 0.68 : 0.46) * (1.0 + flowShift);
    vec3 N = normalize(vec3(nOut * (slope * slopeGain), 1.0));

    // 斯涅尔定律三通道折射 + 精致物理色散（色散极小时走单采样快路径，省 3× 纹理采样）
    vec3 I = vec3(0.0, 0.0, -1.0);
    float ior = uOptics.x;
    float disp = uOptics.y;
    float pathPx = (0.35 + bevel * 0.92) * effRim * uOptics.z * (bodyMode > 0.5 ? 1.15 : 0.82);
    vec2 screenUv = vFragPx / max(uResolution, vec2(1.0));
    screenUv.y = 1.0 - screenUv.y;
    float scatter = bodyMode > 0.5
        ? mix(0.06, 0.24, u)
        : mix(0.18, 0.55, smoothstep(0.06, 0.88, u));

    vec3 refracted;
    float chR;
    float chG;
    float chB;
    if (disp < 0.004) {
        vec3 tG = refract(I, N, 1.0 / ior);
        vec2 offG = (tG.xy / max(0.32, -tG.z)) * pathPx / max(uResolution, vec2(1.0));
        offG.y = -offG.y;
        refracted = sampleBlurred(screenUv + offG, scatter);
        chR = refracted.r;
        chG = refracted.g;
        chB = refracted.b;
    } else {
        vec3 tR = refract(I, N, 1.0 / max(1.05, ior - disp));
        vec3 tG = refract(I, N, 1.0 / ior);
        vec3 tB = refract(I, N, 1.0 / (ior + disp));
        vec2 offR = (tR.xy / max(0.32, -tR.z)) * pathPx / max(uResolution, vec2(1.0));
        vec2 offG = (tG.xy / max(0.32, -tG.z)) * pathPx / max(uResolution, vec2(1.0));
        vec2 offB = (tB.xy / max(0.32, -tB.z)) * pathPx / max(uResolution, vec2(1.0));
        offR.y = -offR.y;
        offG.y = -offG.y;
        offB.y = -offB.y;
        chR = sampleBlurred(screenUv + offR, scatter).r;
        chG = sampleBlurred(screenUv + offG, scatter).g;
        chB = sampleBlurred(screenUv + offB, scatter).b;
        refracted = vec3(chR, chG, chB);
    }

    // 清透色彩提亮与纯净饱和（彻底去除旧版 meniscusFold 发暗灰环）
    float isLight = uVisual.x;
    float luma = dot(refracted, vec3(0.2126, 0.7152, 0.0722));
    refracted = mix(vec3(luma), refracted, 1.22);
    float causticLift = 1.0 + (isLight > 0.5 ? 0.14 : 0.18) * exp(-pow((u - 0.12) / 0.14, 2.0));
    refracted = refracted * causticLift;

    // 极克制的自然微棱镜彩边（仅贴合最外沿高光处，绝无脏紫晕）
    vec3 naturalDisp = clamp(vec3(chR - chG, 0.0, chB - chG) * (0.38 + disp * 2.1), vec3(-0.08), vec3(0.12));
    refracted = clamp(refracted + naturalDisp * (1.0 - u), 0.0, 1.25);

    // 浅色玻璃保持亮洁通透基底，深色玻璃透出细腻微光
    if (isLight > 0.5) {
        refracted = mix(refracted, vec3(0.98, 0.99, 1.0), 0.36);
    } else {
        refracted = mix(refracted, refracted * 0.90 + vec3(0.06, 0.07, 0.095), 0.16);
    }

    // Schlick 菲涅尔掠射 + Apple 招牌双角棚拍高光（顶左主镜面 + 底右反焦散 + 指针跟随水晶流光）
    vec3 V = vec3(0.0, 0.0, 1.0);
    float ndv = clamp(dot(N, V), 0.0, 1.0);
    float f0 = pow((ior - 1.0) / (ior + 1.0), 2.0);
    float fresnel = f0 + (1.0 - f0) * pow(1.0 - ndv, 3.2);

    vec3 L1 = normalize(vec3(-0.56, -0.76, 0.34));
    vec3 L2 = normalize(vec3(0.56, 0.76, 0.34));
    float spec1 = pow(max(dot(N, normalize(L1 + V)), 0.0), 42.0);
    float spec2 = pow(max(dot(N, normalize(L2 + V)), 0.0), 28.0);

    vec2 toPtr = uPointer.xy - vFragPx;
    float ptrFalloff = exp(-dot(toPtr, toPtr) / (145.0 * 145.0)) * uPointer.z;
    vec3 Lp = normalize(vec3(toPtr / 115.0, 0.52));
    float ptrSpec = pow(max(dot(N, normalize(Lp + V)), 0.0), 22.0) * ptrFalloff;

    // 1.15px 精准内切水晶镜面细线（沿外轮廓顶左高亮、底右柔反光，零灰线零双圈）
    float hairline = (1.0 - smoothstep(0.0, 1.20, abs(d + 0.65))) * edgeMask;
    float innerSoftRim = (1.0 - smoothstep(0.0, 2.8, -d)) * smoothstep(-0.2, 0.6, -d) * edgeMask;
    float ny = vLocalPx.y / max(halfSize.y, 1.0);
    float nx = vLocalPx.x / max(halfSize.x, 1.0);
    float topLeftArc = clamp(0.62 - 0.42 * ny - 0.24 * nx, 0.12, 1.0);
    float botRightArc = clamp(0.18 + 0.36 * ny + 0.20 * nx, 0.0, 0.52);
    float rimArc = max(topLeftArc, botRightArc);

    // 指针靠近边线时点亮该段水晶细线
    float ptrRim = hairline * ptrFalloff * 0.85;

    vec3 specColor = isLight > 0.5 ? vec3(1.0, 1.0, 1.0) : vec3(0.95, 0.975, 1.0);
    // 细微彩色镜面棱光：仅在指针高光或高曲率顶角显现极淡冷暖折射感
    vec3 prismGlint = mix(vec3(0.86, 0.94, 1.0), vec3(1.0, 0.92, 0.96), clamp(nx * 0.5 + 0.5, 0.0, 1.0));

    float rimLineStrength = isLight > 0.5 ? 0.92 : 0.62;
    float softRimStrength = isLight > 0.5 ? 0.26 : 0.18;

    vec3 color = refracted;
    color += specColor * (fresnel * uVisual.z * (isLight > 0.5 ? 0.34 : 0.32));
    color += prismGlint * (spec1 * (isLight > 0.5 ? 0.56 : 0.52) + spec2 * 0.24);
    color += specColor * (ptrSpec * 0.55 + ptrRim * 0.65);
    color += specColor * (hairline * rimArc * rimLineStrength + innerSoftRim * rimArc * softRimStrength);

    float alpha;
    if (bodyMode > 0.5) {
        // 交互水滴放大透镜（滑块 / 开关 / 分段器）
        alpha = edgeMask * clamp(0.82 + fresnel * 0.14 + hairline * 0.14, 0.0, 0.96);
    } else {
        // 光学轻薄边环：柔和透明折射带（0..62% 处自然羽化归零） + 清晰高光边线，绝不糊住按钮/文字
        float refractBand = (1.0 - smoothstep(0.06, 0.72, u)) * uVisual.y;
        float specLayer =
            fresnel * uVisual.z * 0.28 * (1.0 - smoothstep(0.15, 0.85, u))
            + (spec1 * 0.42 + spec2 * 0.18 + ptrSpec * 0.46) * (1.0 - u * 0.75)
            + hairline * (rimArc * (isLight > 0.5 ? 0.84 : 0.58) + ptrFalloff * 0.45)
            + innerSoftRim * rimArc * (isLight > 0.5 ? 0.20 : 0.14);
        alpha = edgeMask * clamp(max(refractBand, specLayer), 0.0, isLight > 0.5 ? 0.90 : 0.86);
    }

    color = clamp(color, 0.0, 1.25);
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

    /* 浏览页实时 DOM 场景代理：修正为真实 `.mm-card-cover` 与歌单/榜单封面节点 */
    const HUB_PROXY_SEL = [
        '.mm-card-cover', '.mm-banner', '.mm-card',
        '.hp-card-cover-wrap', '.hp-detail-hero', '.rank-board-card', '.rank-card',
        '.pl-cloud-card-art', '.roam-banner', '.stats-hero', '.settings-group',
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
                try {
                    const ir = img.getBoundingClientRect();
                    if (ir.width > 16 && ir.height > 16 && ir.bottom > 0 && ir.top < vh) {
                        c.drawImage(img, ir.left * sx, ir.top * sy, ir.width * sx, ir.height * sy);
                        drawn++;
                        continue;
                    }
                } catch (_e) { /* cross-origin fallback */ }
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
        c.fillStyle = isLight ? '#f2f4f8' : '#0a0c12';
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

        gl.bindTexture(gl.TEXTURE_2D, texSharp);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, backdropCanvas);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);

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

        if (!modalBlocking) {
            for (let i = 0; i < CHROME_ISLAND_SELECTORS.length; i++) {
                const el = ctx.doc.querySelector(CHROME_ISLAND_SELECTORS[i]);
                if (!el || !el.isConnected || typeof el.getBoundingClientRect !== 'function') continue;
                if (inHub && typeof el.closest === 'function' && el.closest(STAGE_ONLY_SEL)) continue;
                if (!inHub && el.id === 'ariaWsBottomBar') continue;
                const cs = typeof getComputedStyle === 'function' ? getComputedStyle(el) : null;
                if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05)) continue;
                const r = el.getBoundingClientRect();
                if (r.width < 18 || r.height < 18) continue;
                if (r.right < 0 || r.bottom < 0 || r.left > glWidth || r.top > glHeight) continue;
                const rawR = cs ? parseFloat(cs.borderTopLeftRadius) : 24;
                const minHalf = Math.min(r.width, r.height) * 0.5;
                const radius = Math.min(Number.isFinite(rawR) ? rawR : 24, minHalf);
                // 严控倒角厚度上限（<= 34% 短半轴），绝不侵入内部图标与文字区
                const rimPx = Math.min(opt.rimPx, Math.max(5.5, minHalf * 0.34));
                list.push({
                    x: r.left,
                    y: r.top,
                    w: r.width,
                    h: r.height,
                    radius,
                    squircleN: 2.0,
                    rimPx,
                    bodyMode: 0.0,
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
            const w = rect.width * sw;
            const h = rect.height * sw;
            const x = rect.left + (rect.width - w) * 0.5;
            const y = rect.top + (rect.height - h) * 0.5;
            const radius = Math.min(w, h) * 0.5;
            list.push({
                x,
                y,
                w,
                h,
                radius,
                squircleN: 2.0,
                rimPx: Math.max(8.0, radius * 0.88),
                bodyMode: 1.0,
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
        gl.uniform2f(progIsland.u.uResolution, glWidth, glHeight);
        gl.uniform4f(progIsland.u.uOptics, opt.ior, lowPerf ? 0.0 : opt.dispersion, opt.refractScale, opt.heightScale);
        gl.uniform4f(progIsland.u.uVisual, isLight ? 1.0 : 0.0, opt.rimOpacity, opt.fresnelBoost, (reducedMotion || lowPerf) ? 0.0 : flowAmp);
        gl.uniform4f(progIsland.u.uPointer, pointerX, pointerY, enablePortal ? pointerActive : 0.0, (nowMs - startPerfMs) * 0.001);
        gl.uniform3f(progIsland.u.uTintColor, accentRgb[0] / 255, accentRgb[1] / 255, accentRgb[2] / 255);

        for (let i = 0; i < islands.length; i++) {
            const it = islands[i];
            gl.uniform4f(progIsland.u.uRect, it.x, it.y, it.w, it.h);
            gl.uniform4f(progIsland.u.uShape, it.radius, it.squircleN, it.rimPx, it.bodyMode);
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

    function requestRender(durationMs) {
        if (destroyed || !gl) return;
        if (isSoftwareOrMinimal()) {
            if (glCanvas && glCanvas.style.display !== 'none') glCanvas.style.display = 'none';
            return;
        }
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        animUntilMs = Math.max(animUntilMs, now + Math.max(0, durationMs || 0));
        if (rafId || typeof requestAnimationFrame !== 'function') return;
        const tick = (ts) => {
            rafId = 0;
            if (destroyed || !gl) return;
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
        if (ctx.doc && ctx.doc.hidden) return;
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

    /* ---------- 指针镜面流光与交互传送门水滴透镜（邻近按需唤醒，远离零功耗） ---------- */
    if (enablePortal && !reducedMotion && ctx.doc && typeof ctx.doc.addEventListener === 'function') {
        const activeScrubs = new Map();
        const portalTimers = new WeakMap();

        function flashPortalOnElement(el, durationMs, swellScale) {
            if (!el) return;
            const prevTimer = portalTimers.get(el);
            if (prevTimer) {
                if (typeof ctx.clearTimeout === 'function') ctx.clearTimeout(prevTimer);
                else clearTimeout(prevTimer);
            }
            activePortals.set(el, { rectOverride: null, swell: swellScale || 1.10 });
            requestRender(durationMs + 40);
            const tEnd = ctx.setTimeout(() => {
                activePortals.delete(el);
                portalTimers.delete(el);
                requestRender(32);
            }, durationMs);
            portalTimers.set(el, tEnd);
        }

        ctx.on(ctx.doc, 'pointermove', (ev) => {
            if (!gl || isSoftwareOrMinimal()) return;
            pointerX = ev.clientX;
            pointerY = ev.clientY;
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
            if (ev.button !== 0) return;
            const t = ev.target;
            if (!t || typeof t.closest !== 'function') return;
            const scrubTrack = t.closest('.aria-ws-prog-track, .progress-bar, .setting-slider, input[type="range"]');
            if (scrubTrack && typeof scrubTrack.getBoundingClientRect === 'function') {
                const lensW = 40;
                const lensH = 22;
                const makeRect = (clientX) => {
                    const r = scrubTrack.getBoundingClientRect();
                    const cx = Math.max(r.left, Math.min(r.right, clientX));
                    const cy = r.top + r.height * 0.5;
                    return { left: cx - lensW * 0.5, top: cy - lensH * 0.5, width: lensW, height: lensH };
                };
                activePortals.set(scrubTrack, { rectOverride: makeRect(ev.clientX), swell: 1.06 });
                activeScrubs.set(ev.pointerId, { el: scrubTrack, makeRect });
                requestRender(120);
            }
        }, { passive: true });

        const releaseScrub = (ev) => {
            const scrub = activeScrubs.get(ev.pointerId);
            if (scrub && scrub.el) {
                activePortals.delete(scrub.el);
                activeScrubs.delete(ev.pointerId);
                requestRender(40);
            }
        };
        ctx.on(ctx.doc, 'pointerup', releaseScrub, { passive: true });
        ctx.on(ctx.doc, 'pointercancel', releaseScrub, { passive: true });
        if (typeof window !== 'undefined') {
            ctx.on(window, 'blur', () => {
                for (const v of activeScrubs.values()) activePortals.delete(v.el);
                activeScrubs.clear();
                pointerActive = 0;
                pointerNearIsland = false;
                requestRender(32);
            }, { passive: true });
        }

        ctx.on(ctx.doc, 'click', (ev) => {
            const t = ev.target;
            if (!t || typeof t.closest !== 'function') return;

            /* ★ 侧栏焦点药丸（#ariaWsRailIndicator）与分段滑块（.aria-seg-thumb）自带 CSS 液态玻璃
               弹簧过渡并位于图标/文字下方（z-index: 0）；切勿再用 WebGL 顶层 bodyMode:1.0 传送门覆盖，
               否则会绘出一层黑色不透明玻璃块并直接遮挡吞掉上方图标与文字。仅温和唤醒边环重绘即可。 */
            if (t.closest('.aria-ws-rail-item[data-ws-route], .source-btn, .artist-tab')) {
                islandsDirty = true;
                requestRender(260);
                return;
            }

            const sw = t.closest('.toggle-switch, .mm-switch, .setting-toggle');
            if (sw && typeof sw.getBoundingClientRect === 'function') {
                const input = sw.querySelector('input[type="checkbox"]');
                const checked = input ? input.checked : sw.classList.contains('on');
                const r = sw.getBoundingClientRect();
                const knobW = 32;
                const knobH = 22;
                const startX = checked ? r.left + 2 : r.right - knobW - 2;
                const endX = checked ? r.right - knobW - 2 : r.left + 2;
                const topY = r.top + (r.height - knobH) * 0.5;
                const entry = { rectOverride: { left: startX, top: topY, width: knobW, height: knobH }, swell: 1.10 };
                activePortals.set(sw, entry);
                const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
                const dur = 220;
                const stepKnob = () => {
                    if (!activePortals.has(sw) || destroyed) return;
                    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
                    const p = Math.min(1, (now - t0) / dur);
                    const ease = 1 - Math.pow(1 - p, 3);
                    entry.swell = 1 + Math.sin(p * Math.PI) * 0.14;
                    entry.rectOverride = { left: startX + (endX - startX) * ease, top: topY, width: knobW, height: knobH };
                    requestRender(40);
                    if (p < 1 && typeof requestAnimationFrame === 'function') requestAnimationFrame(stepKnob);
                    else {
                        activePortals.delete(sw);
                        requestRender(32);
                    }
                };
                if (typeof requestAnimationFrame === 'function') requestAnimationFrame(stepKnob);
                else ctx.setTimeout(() => { activePortals.delete(sw); requestRender(32); }, dur);
            }
        }, { passive: true });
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
            const hex = isLight ? '#007aff' : '#0a84ff';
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
        const accent = accentHex || (isBlue ? (isLight ? '#007aff' : '#0a84ff') : (isLight ? '#fa2d48' : '#ff375f'));
        ctx.setSplashTheme({
            mode: isLight ? 'light' : 'dark',
            bg: isLight
                ? 'radial-gradient(66% 56% at 50% 44%, rgba(255, 255, 255, 0.96) 0%, #eaedf4 100%)'
                : (isTinted
                    ? 'radial-gradient(66% 56% at 50% 44%, rgba(44, 54, 78, 0.56) 0%, #090c14 100%)'
                    : 'radial-gradient(66% 56% at 50% 44%, rgba(30, 36, 52, 0.62) 0%, #080a10 100%)'),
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
        ctx.on(ctx.doc, 'scroll', () => {
            if (!gl || isSoftwareOrMinimal()) return;
            if (!ctx.body || !ctx.body.classList.contains('aria-hub-open')) return;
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
            } catch (_e) { /* ignore GL cleanup error */ }
            gl = null;
        }
        if (glCanvas) {
            glCanvas.remove();
            glCanvas = null;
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
