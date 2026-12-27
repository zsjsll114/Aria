/* ============================================================
 * 306-energy-motion.js — 音频能量驱动微动效 + AMLL 启发式流体背景（零频闪版）
 *
 * 1. 封面卡片微呼吸（需求 19）：低频强 → 封面轻微放大（硬上限 +2%，core/energyMotion.js）。
 * 2. 流体动态背景（appSettings.background.bgAudioPulse，借鉴 AMLL flowSpeed + lowFreqVolume 思路）：
 *    · **彻底摒弃频闪透明度与剧烈震动/钟摆摇摆**，防止光敏不适；
 *    · 采用 160×90 低分辨率 WebGL 4 色域扭曲流体着色器（30fps，双线性放大自带丝滑柔焦，
 *      零 per-frame `filter: blur()`，GPU 成本几乎为 0）；
 *    · 从专辑封面四角采样 4 组主色（跨域自动走同源 /proxy?url=），切歌 1.4s 平滑过渡；
 *    · 80–120Hz 低频能量（慢平滑：120ms 起 / 520ms 落）主要驱动 **流体流速 (flowSpeed)**
 *      与柔和形态膨胀 (warp)，而不是闪亮背景或猛烈抖动；
 *    · WebGL 不可用时回退至静态柔和 3 光团 CSS 层（恒定不闪烁透明度）；
 *    · 窗口隐藏、浏览页遮挡、全屏自绘视觉器、MV 背景、暂停或低配/减少动效时自动 0 Hz 休眠。
 * ============================================================ */
import { createEnergyMotion, lowEnergyFromFreqData } from '../core/energyMotion.js';
import { getActiveAudio, registerAudioListener } from '../core/dualDeck.js';
import { initEqAudioGraph } from './90-eq.js';
import { logCatch } from '../services/log.js';

const TAG = 'energyMotion';
const STYLE_ID = 'aria-energy-motion-style';
const AURA_ID = 'ariaBgPulseAura';
const CANVAS_ID = 'ariaFluidMeshCanvas';

const MESH_W = 160;
const MESH_H = 90;
const BASE_FLOW_SPEED = 0.34;
const SPEED_BOOST = 2.6;

const motion = createEnergyMotion();

let _freq = null;
let _raf = 0;
let _pushed = null;
let _doneLevel = -1;
let _doneScale = -1;
let _gateAt = 0;
let _blocked = false;
let _manualOff = false;
let _lastClassOn = null;
let _lastBgClassOn = null;
let _lastWriteAt = 0;
let _lastAnalyserTryAt = 0;

/* 流体状态：低频平滑包络只推进 flowTime 与柔和形态波动（零闪白、零震颤） */
const _fluid = {
    bass: 0,
    mid: 0,
    flowTime: 0,
    lastT: 0,
    bgScale: 1,
    fadeAlpha: 0,
    lastStyleScale: 0,
};

/* 4 色调色板（每色 [r,g,b] ∈ [0,1]），切歌平滑 lerp */
const DEFAULT_PALETTE = [
    [0.24, 0.36, 0.58],
    [0.18, 0.24, 0.44],
    [0.36, 0.26, 0.52],
    [0.14, 0.32, 0.40],
];
const _palette = {
    cur: DEFAULT_PALETTE.map((c) => c.slice()),
    target: DEFAULT_PALETTE.map((c) => c.slice()),
    lastSrc: '',
    lastMode: '',
    coverMo: null,
};

let _cachedPlayer = null;
let _cachedCoverArea = null;
let _cachedBottomCover = null;
let _cachedBottomBar = null;
let _cachedBgLayers = null;
let _cachedAuraEl = null;
let _cachedCanvas = null;

/* WebGL 流体渲染上下文 */
let _gl = null;
let _glProg = null;
let _glFailed = false;
let _glUniforms = null;

const VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
    v_uv = a_pos * 0.5 + 0.5;
    gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

/* 经典 4 色有机域扭曲流体着色器：低频只控制连续流动时间与柔和形变半径，亮度恒定无闪烁 */
const FRAG_SRC = `
precision mediump float;
varying vec2 v_uv;
uniform float u_time;
uniform float u_warp;
uniform float u_light;
uniform vec3 u_c0;
uniform vec3 u_c1;
uniform vec3 u_c2;
uniform vec3 u_c3;

void main() {
    vec2 p = v_uv * 2.0 - 1.0;
    float t = u_time;
    float w = u_warp;

    /* 两层平滑域扭曲，形成缓慢翻涌的液态色面 */
    p += w * vec2(
        sin(p.y * 1.45 + t * 0.62) * 0.26 + cos(p.x * 1.15 - t * 0.41) * 0.16,
        cos(p.x * 1.35 - t * 0.53) * 0.26 + sin(p.y * 1.25 + t * 0.37) * 0.16
    );
    p += (w * 0.55) * vec2(
        sin(p.y * 2.2 - t * 0.48 + p.x * 0.7) * 0.12,
        cos(p.x * 2.0 + t * 0.44 - p.y * 0.6) * 0.12
    );

    /* 四个软化锚点在画幅内持续环形滑行（绝无钟摆折返） */
    vec2 a0 = vec2(-0.55 + 0.28 * cos(t * 0.43),  0.42 + 0.26 * sin(t * 0.37));
    vec2 a1 = vec2( 0.58 + 0.26 * sin(t * 0.39),  0.38 + 0.28 * cos(t * 0.31));
    vec2 a2 = vec2(-0.48 + 0.30 * sin(t * 0.29 + 1.4), -0.46 + 0.24 * cos(t * 0.41 + 0.8));
    vec2 a3 = vec2( 0.50 + 0.27 * cos(t * 0.33 + 2.1), -0.44 + 0.26 * sin(t * 0.27 + 1.7));

    float w0 = exp(-dot(p - a0, p - a0) * 1.45);
    float w1 = exp(-dot(p - a1, p - a1) * 1.42);
    float w2 = exp(-dot(p - a2, p - a2) * 1.38);
    float w3 = exp(-dot(p - a3, p - a3) * 1.40);
    float ws = w0 + w1 + w2 + w3 + 0.001;

    vec3 col = (u_c0 * w0 + u_c1 * w1 + u_c2 * w2 + u_c3 * w3) / ws;

    /* 柔和暗角/日光托底，保证歌词恒定可读 */
    float vig = 1.0 - smoothstep(0.55, 1.55, length(v_uv * 2.0 - 1.0)) * (u_light > 0.5 ? 0.06 : 0.22);
    col *= vig;

    /* 浅色模式轻柔提亮成水彩雾面；深色模式沉稳饱和 */
    if (u_light > 0.5) {
        col = mix(col, vec3(0.96, 0.95, 0.98), 0.38);
    } else {
        col = col * 0.82;
    }

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
}

function rgbToHsl(r, g, b) {
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const l = (mx + mn) * 0.5;
    if (mx === mn) return [0, 0, l];
    const d = mx - mn;
    const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    let h;
    if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    return [h / 6, s, l];
}

function hslToRgb(h, s, l) {
    if (s === 0) return [l, l, l];
    const hue2rgb = (p, q, t) => {
        let tt = t;
        if (tt < 0) tt += 1;
        if (tt > 1) tt -= 1;
        if (tt < 1 / 6) return p + (q - p) * 6 * tt;
        if (tt < 1 / 2) return q;
        if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
        return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return [hue2rgb(p, q, h + 1 / 3), hue2rgb(p, q, h), hue2rgb(p, q, h - 1 / 3)];
}

function isLightMode() {
    try {
        const root = typeof document !== 'undefined' ? document.documentElement : null;
        return Boolean(root && root.getAttribute('data-aria-mod-mode') === 'light')
            || Boolean(typeof document !== 'undefined' && document.body && document.body.classList.contains('light-theme'));
    } catch (e) {
        logCatch(TAG, e);
        return false;
    }
}

function tuneColorForMode(rgb, light) {
    const [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
    const ns = Math.min(0.86, Math.max(0.32, s * 1.18));
    const nl = light
        ? Math.min(0.76, Math.max(0.48, l * 0.6 + 0.34))
        : Math.min(0.52, Math.max(0.20, l * 0.72 + 0.06));
    return hslToRgb(h, ns, nl);
}

function paletteFromAccent() {
    try {
        const root = typeof document !== 'undefined' ? document.documentElement : null;
        const raw = root ? getComputedStyle(root).getPropertyValue('--aria-accent-rgb').trim() : '';
        const parts = raw.split(',').map((s) => Number(s.trim()));
        if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
            const [h, s, l] = rgbToHsl(parts[0] / 255, parts[1] / 255, parts[2] / 255);
            const light = isLightMode();
            const shifts = [0, 0.08, -0.10, 0.16];
            return shifts.map((dh, i) => tuneColorForMode(
                hslToRgb((h + dh + 1) % 1, Math.max(0.35, s), Math.min(0.65, Math.max(0.25, l + (i % 2 ? 0.06 : -0.04)))),
                light,
            ));
        }
    } catch (e) { logCatch(TAG, e); }
    const light = isLightMode();
    return DEFAULT_PALETTE.map((c) => tuneColorForMode(c, light));
}

function extractQuadrantColors(img) {
    const size = 16;
    const cv = document.createElement('canvas');
    cv.width = size;
    cv.height = size;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;
    const quads = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const idx = (y * size + x) * 4;
            const qi = (y >= size / 2 ? 2 : 0) + (x >= size / 2 ? 1 : 0);
            quads[qi][0] += data[idx];
            quads[qi][1] += data[idx + 1];
            quads[qi][2] += data[idx + 2];
            quads[qi][3] += 1;
        }
    }
    const light = isLightMode();
    return quads.map((q) => {
        const n = Math.max(1, q[3]);
        return tuneColorForMode([q[0] / n / 255, q[1] / n / 255, q[2] / n / 255], light);
    });
}

function loadPaletteFromCover(force = false) {
    if (typeof document === 'undefined') return;
    const img = document.getElementById('songCover') || document.getElementById('songCover2');
    const src = img ? (img.currentSrc || img.getAttribute('src') || '') : '';
    const mode = isLightMode() ? 'L' : 'D';
    if (!force && src === _palette.lastSrc && mode === _palette.lastMode) return;
    _palette.lastSrc = src;
    _palette.lastMode = mode;

    if (!src || /^data:image\/svg/i.test(src)) {
        _palette.target = paletteFromAccent();
        return;
    }

    const applyFallback = () => {
        _palette.target = paletteFromAccent();
    };

    const tryRead = (el) => {
        try {
            const cols = extractQuadrantColors(el);
            if (cols && cols.length === 4) {
                _palette.target = cols;
                return true;
            }
        } catch (e) {
            logCatch(TAG, e);
        }
        return false;
    };

    /* 先尝试直接采样已加载图片（同源 / 已带 CORS） */
    if (img && img.complete && img.naturalWidth > 0 && tryRead(img)) return;

    /* 跨域受限时走本机同源 /proxy?url= 解码一次 */
    const isHttp = /^https?:\/\//i.test(src) && !src.startsWith(window.location.origin);
    const probeUrl = isHttp ? `/proxy?url=${encodeURIComponent(src)}` : src;
    const loader = new Image();
    if (!isHttp) loader.crossOrigin = 'anonymous';
    loader.onload = () => {
        if (src !== _palette.lastSrc) return;
        if (!tryRead(loader)) applyFallback();
    };
    loader.onerror = () => {
        if (src !== _palette.lastSrc) return;
        applyFallback();
    };
    loader.src = probeUrl;
}

function observeCoverChanges() {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined' || _palette.coverMo) return;
    const targets = [
        document.getElementById('songCover'),
        document.getElementById('songCover2'),
        document.documentElement,
    ].filter(Boolean);
    if (!targets.length) return;
    _palette.coverMo = new MutationObserver(() => {
        loadPaletteFromCover(false);
    });
    for (const t of targets) {
        _palette.coverMo.observe(t, {
            attributes: true,
            attributeFilter: t === document.documentElement ? ['data-aria-mod-mode', 'style'] : ['src'],
        });
    }
}

function resolveTargets() {
    if (typeof document === 'undefined') return null;
    if (!_cachedPlayer || !_cachedPlayer.isConnected) _cachedPlayer = document.querySelector('.player-container');
    if (!_cachedCoverArea || !_cachedCoverArea.isConnected) _cachedCoverArea = document.querySelector('.player-container .cover-area');
    if (!_cachedBottomCover || !_cachedBottomCover.isConnected) _cachedBottomCover = document.getElementById('bottomSongCover');
    if (!_cachedBottomBar || !_cachedBottomBar.isConnected) _cachedBottomBar = document.getElementById('bottomControlBar');
    if (!_cachedBgLayers || !_cachedBgLayers.length || !_cachedBgLayers[0].isConnected) {
        _cachedBgLayers = Array.from(document.querySelectorAll('.blur-background'));
    }
    return {
        player: _cachedPlayer,
        coverArea: _cachedCoverArea,
        bottomCover: _cachedBottomCover,
        bottomBar: _cachedBottomBar,
        bgLayers: _cachedBgLayers,
    };
}

function ensureAuraElement() {
    if (typeof document === 'undefined' || !document.body) return null;
    if (_cachedAuraEl && _cachedAuraEl.isConnected && _cachedCanvas && _cachedCanvas.isConnected) {
        return _cachedAuraEl;
    }
    let el = document.getElementById(AURA_ID);
    if (!el) {
        el = document.createElement('div');
        el.id = AURA_ID;
        el.className = 'aria-bg-pulse-aura';
        el.setAttribute('aria-hidden', 'true');
        const colorOverlay = document.getElementById('colorOverlay');
        if (colorOverlay && colorOverlay.parentNode) {
            colorOverlay.parentNode.insertBefore(el, colorOverlay.nextSibling);
        } else {
            const firstBlur = document.querySelector('.blur-background');
            if (firstBlur && firstBlur.parentNode) {
                firstBlur.parentNode.insertBefore(el, firstBlur.nextSibling);
            } else {
                document.body.insertBefore(el, document.body.firstChild);
            }
        }
    }
    let cv = document.getElementById(CANVAS_ID);
    if (!cv) {
        cv = document.createElement('canvas');
        cv.id = CANVAS_ID;
        cv.className = 'aria-fluid-mesh-canvas';
        cv.width = MESH_W;
        cv.height = MESH_H;
        el.innerHTML = '';
        el.appendChild(cv);
    }
    _cachedAuraEl = el;
    _cachedCanvas = cv;
    return el;
}

function initFluidGl() {
    if (_glFailed) return false;
    if (_gl && _glProg) return true;
    ensureAuraElement();
    if (!_cachedCanvas || typeof _cachedCanvas.getContext !== 'function') {
        _glFailed = true;
        return false;
    }
    try {
        const gl = _cachedCanvas.getContext('webgl', {
            alpha: false,
            antialias: false,
            depth: false,
            stencil: false,
            preserveDrawingBuffer: false,
            powerPreference: 'low-power',
        });
        if (!gl) {
            _glFailed = true;
            return false;
        }
        const compile = (type, src) => {
            const sh = gl.createShader(type);
            gl.shaderSource(sh, src);
            gl.compileShader(sh);
            if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
                gl.deleteShader(sh);
                return null;
            }
            return sh;
        };
        const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
        const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
        if (!vs || !fs) {
            _glFailed = true;
            return false;
        }
        const prog = gl.createProgram();
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
            _glFailed = true;
            return false;
        }
        gl.useProgram(prog);
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        const loc = gl.getAttribLocation(prog, 'a_pos');
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
        gl.viewport(0, 0, MESH_W, MESH_H);

        _gl = gl;
        _glProg = prog;
        _glUniforms = {
            time: gl.getUniformLocation(prog, 'u_time'),
            warp: gl.getUniformLocation(prog, 'u_warp'),
            light: gl.getUniformLocation(prog, 'u_light'),
            c0: gl.getUniformLocation(prog, 'u_c0'),
            c1: gl.getUniformLocation(prog, 'u_c1'),
            c2: gl.getUniformLocation(prog, 'u_c2'),
            c3: gl.getUniformLocation(prog, 'u_c3'),
        };
        _cachedCanvas.addEventListener('webglcontextlost', (ev) => {
            ev.preventDefault();
            _gl = null;
            _glProg = null;
            _glUniforms = null;
        });
        return true;
    } catch (e) {
        logCatch(TAG, e);
        _glFailed = true;
        return false;
    }
}

function getActiveEnergyTarget() {
    const t = resolveTargets();
    if (!t || !t.player) return null;
    if (t.player.classList.contains('view-cover')) {
        return t.coverArea || null;
    }
    if (t.bottomCover && t.bottomBar && !t.bottomBar.classList.contains('is-collapsed') &&
        !(document.body && document.body.classList.contains('zen-mode'))) {
        return t.bottomCover;
    }
    return null;
}

/** 封面微呼吸总开关（缺省开；显式 false 才关） */
function isEnabled() {
    if (_manualOff) return false;
    try {
        const s = (typeof globalThis !== 'undefined') ? globalThis.appSettings : null;
        const iface = s && s.interface;
        return !iface || iface.energyMotion !== false;
    } catch { return true; }
}

/** 流体背景开关 + 场景门控（仅动态背景可见时生效） */
function isBgPulseActive() {
    if (_manualOff) return false;
    try {
        const s = (typeof globalThis !== 'undefined') ? globalThis.appSettings : null;
        const bg = s && s.background;
        if (bg && (bg.dynamicBg === false || bg.bgAudioPulse === false)) return false;
        const body = typeof document !== 'undefined' ? document.body : null;
        if (body && (body.classList.contains('vis-opaque-bg') || body.classList.contains('mv-bg-on'))) {
            return false;
        }
        return true;
    } catch { return false; }
}

function getBgPulseStrength() {
    try {
        const s = (typeof globalThis !== 'undefined') ? globalThis.appSettings : null;
        const raw = Number(s && s.background && s.background.bgAudioPulseStrength);
        if (Number.isFinite(raw) && raw > 0) return Math.max(0.2, Math.min(1.0, raw / 100));
    } catch (e) { logCatch(TAG, e); }
    return 0.6;
}

/** 低配/软件渲染/减少动效 → 整层不生效（每秒复核一次） */
function refreshGate(now) {
    if (now - _gateAt < 1000) return _blocked;
    _gateAt = now;
    try {
        const body = typeof document !== 'undefined' ? document.body : null;
        const root = typeof document !== 'undefined' ? document.documentElement : null;
        const lowPerf = !!body && (body.classList.contains('perf-low') || body.classList.contains('perf-minimal'));
        const soft = !!root && (root.classList.contains('is-software-renderer') || Boolean(globalThis.__isSoftwareRenderer));
        const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
        const reducedPref = Boolean(globalThis.appSettings && globalThis.appSettings.interface && globalThis.appSettings.interface.reducedMotion);
        _blocked = lowPerf || soft || reduce || reducedPref;
    } catch { _blocked = false; }
    return _blocked;
}

function injectStyle() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
html#ariaRoot.is-energy-motion .player-container .cover-area .song-cover,
html#ariaRoot.is-energy-motion .player-container .bottom-song-cover {
    scale: var(--aria-energy-scale, 1);
}
html#ariaRoot.is-bg-audio-pulse .blur-background.visible {
    /* 取消钟摆式摇摆（bgSway），改为极轻柔的低频中心呼吸 */
    animation: none !important;
    transform: scale(var(--aria-bg-pulse-scale, 1.05));
    transform-origin: center center;
}
.aria-bg-pulse-aura {
    position: fixed;
    inset: 0;
    z-index: -1;
    pointer-events: none;
    overflow: hidden;
    opacity: 0;
    display: none;
    transition: opacity 0.65s ease;
}
.aria-fluid-mesh-canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    /* 160×90 GPU 双线性放大 = 天然超柔液体过渡，零高斯滤镜重算 */
}
html#ariaRoot.is-bg-audio-pulse .aria-bg-pulse-aura {
    display: block;
    opacity: 0.72;
}
html#ariaRoot[data-aria-mod-mode="light"].is-bg-audio-pulse .aria-bg-pulse-aura {
    opacity: 0.62;
}
/* 飞白/云涌模式：将流体光晕压低至星图/黑曜石氛围幕下方低频轻呼吸，绝不冲淡主题色发光与星轨对比度 */
html#ariaRoot.is-bg-audio-pulse .aria-bg-pulse-aura:has(~ .player-container:is(.view-flyin, .view-wordcloud)) {
    opacity: 0.20;
}
html#ariaRoot[data-aria-mod-mode="light"].is-bg-audio-pulse .aria-bg-pulse-aura:has(~ .player-container:is(.view-flyin, .view-wordcloud)) {
    opacity: 0.16;
}
html#ariaRoot.is-software-renderer .aria-bg-pulse-aura,
html#ariaRoot body.perf-low .aria-bg-pulse-aura,
html#ariaRoot body.perf-minimal .aria-bg-pulse-aura,
html#ariaRoot body.vis-opaque-bg .aria-bg-pulse-aura,
html#ariaRoot body.mv-bg-on .aria-bg-pulse-aura,
html#ariaRoot body.aria-hub-open .aria-bg-pulse-aura {
    display: none !important;
    opacity: 0 !important;
}
`;
    (document.head || document.documentElement).appendChild(style);
}

function setClass(on) {
    const flag = !!on;
    if (flag === _lastClassOn) return;
    _lastClassOn = flag;
    try {
        document.documentElement?.classList.toggle('is-energy-motion', flag);
    } catch (e) { logCatch(TAG, e); }
}

function setBgClass(on) {
    const flag = !!on;
    if (flag === _lastBgClassOn) return;
    _lastBgClassOn = flag;
    try {
        document.documentElement?.classList.toggle('is-bg-audio-pulse', flag);
    } catch (e) { logCatch(TAG, e); }
}

let _lastTarget = null;
function writeVars(level, scale, target) {
    const l = Math.round(level * 100) / 100;
    const s = Math.round(scale * 10000) / 10000;
    if (_lastTarget && _lastTarget !== target) {
        try {
            _lastTarget.style.removeProperty('--aria-energy');
            _lastTarget.style.removeProperty('--aria-energy-scale');
        } catch (e) { logCatch(TAG, e); }
        _doneLevel = -1;
        _doneScale = -1;
    }
    _lastTarget = target || null;
    if (!target) return;
    if (l === _doneLevel && s === _doneScale) return;
    _doneLevel = l;
    _doneScale = s;
    try {
        target.style.setProperty('--aria-energy', String(l));
        target.style.setProperty('--aria-energy-scale', String(s));
    } catch (e) { logCatch(TAG, e); }
}

function resetBgPulseVars() {
    _fluid.bass = 0;
    _fluid.mid = 0;
    _fluid.lastT = 0;
    if (_fluid.lastStyleScale === 1.05) return;
    _fluid.lastStyleScale = 1.05;
    const t = resolveTargets();
    const layers = (t && t.bgLayers) || [];
    for (const el of layers) {
        try {
            el.style.removeProperty('--aria-bg-pulse-scale');
        } catch (e) { logCatch(TAG, e); }
    }
}

function ensureAnalyserOnPlay() {
    if (typeof window === 'undefined' || window.playerAudioAnalyser) return;
    if (!isBgPulseActive()) return;
    const nativeActive = Boolean(globalThis.Aria && typeof globalThis.Aria.__nativeOutputActive === 'function' && globalThis.Aria.__nativeOutputActive());
    if (nativeActive) return;
    const now = Date.now();
    if (now - _lastAnalyserTryAt < 4000) return;
    _lastAnalyserTryAt = now;
    try {
        Promise.resolve(initEqAudioGraph()).catch((e) => logCatch(TAG, e));
    } catch (e) {
        logCatch(TAG, e);
    }
}

function bandAvg(freq, from, to) {
    if (!freq || !freq.length) return 0;
    const lo = Math.max(0, Math.min(from, freq.length - 1));
    const hi = Math.max(lo + 1, Math.min(to, freq.length));
    let sum = 0;
    for (let i = lo; i < hi; i++) sum += Number(freq[i]) || 0;
    return clamp01((sum / (hi - lo)) / 255);
}

/** 取多频段频谱能量：{ low, mid }；无信号源时返回 null。 */
function readBands() {
    if (_pushed !== null && _pushed !== undefined) {
        const v = _pushed;
        _pushed = null;
        return { low: v, mid: v * 0.65 };
    }
    try {
        const a = getActiveAudio();
        if (a && a.paused) return { low: 0, mid: 0 };
    } catch (e) { logCatch(TAG, e); }
    try {
        const an = (typeof window !== 'undefined') ? window.playerAudioAnalyser : null;
        if (!an) return null;
        if (!_freq || _freq.length !== an.frequencyBinCount) _freq = new Uint8Array(an.frequencyBinCount);
        an.getByteFrequencyData(_freq);
        return {
            low: lowEnergyFromFreqData(_freq, 3),
            mid: bandAvg(_freq, 4, 14),
        };
    } catch (e) {
        logCatch(TAG, e);
        return null;
    }
}

function stepFluid(bands, now) {
    const dt = _fluid.lastT > 0 ? Math.min(80, Math.max(0, now - _fluid.lastT)) : 33;
    _fluid.lastT = now;

    const rawBass = bands ? bands.low : 0;
    const rawMid = bands ? bands.mid : 0;

    /* 慢平滑包络（120ms 起 / 520ms 落）：丝滑推进流体，彻底消除频闪 */
    const bassTarget = rawBass < 0.08 ? 0 : (rawBass - 0.08) / 0.92;
    const midTarget = rawMid < 0.06 ? 0 : (rawMid - 0.06) / 0.94;
    const aBass = 1 - Math.exp(-dt / (bassTarget > _fluid.bass ? 120 : 520));
    const aMid = 1 - Math.exp(-dt / (midTarget > _fluid.mid ? 180 : 640));
    _fluid.bass += (bassTarget - _fluid.bass) * aBass;
    _fluid.mid += (midTarget - _fluid.mid) * aMid;

    const strength = getBgPulseStrength();
    const sec = dt / 1000;

    /* ★ AMLL 核心手感：lowFreqVolume 驱动流速（flowSpeed）与柔和域扭曲，不闪烁亮度！ */
    const speed = BASE_FLOW_SPEED + (_fluid.bass * SPEED_BOOST + _fluid.mid * 0.65) * strength;
    _fluid.flowTime = (_fluid.flowTime + sec * speed) % 10000;

    /* 封面底图仅随低频极轻柔地中心呼吸膨胀（最多 +5%），绝不抖屏 */
    const bgScale = Math.round((1.05 + _fluid.bass * 0.055 * strength) * 10000) / 10000;
    if (bgScale !== _fluid.lastStyleScale) {
        _fluid.lastStyleScale = bgScale;
        const t = resolveTargets();
        const layers = (t && t.bgLayers) || [];
        const sStr = String(bgScale);
        for (const el of layers) {
            try {
                el.style.setProperty('--aria-bg-pulse-scale', sStr);
            } catch (e) { logCatch(TAG, e); }
        }
    }

    /* 切歌调色板平滑 lerp（约 1.4s 过渡，不突变） */
    const lerp = 1 - Math.exp(-dt / 420);
    for (let i = 0; i < 4; i++) {
        for (let k = 0; k < 3; k++) {
            _palette.cur[i][k] += (_palette.target[i][k] - _palette.cur[i][k]) * lerp;
        }
    }

    if (!initFluidGl() || !_gl || !_glUniforms) return;
    try {
        const warp = 0.85 + _fluid.bass * 0.65 * strength;
        _gl.uniform1f(_glUniforms.time, _fluid.flowTime);
        _gl.uniform1f(_glUniforms.warp, warp);
        _gl.uniform1f(_glUniforms.light, isLightMode() ? 1.0 : 0.0);
        _gl.uniform3fv(_glUniforms.c0, _palette.cur[0]);
        _gl.uniform3fv(_glUniforms.c1, _palette.cur[1]);
        _gl.uniform3fv(_glUniforms.c2, _palette.cur[2]);
        _gl.uniform3fv(_glUniforms.c3, _palette.cur[3]);
        _gl.drawArrays(_gl.TRIANGLE_STRIP, 0, 4);
    } catch (e) {
        logCatch(TAG, e);
    }
}

function shouldRunLoop() {
    if (typeof document === 'undefined' || typeof requestAnimationFrame !== 'function') return false;
    if (document.hidden) return false;
    if (document.body && document.body.classList.contains('aria-hub-open')) return false;
    if (!isEnabled() && !isBgPulseActive()) return false;
    if (_pushed !== null && _pushed !== undefined) return true;
    try {
        const a = getActiveAudio();
        const settledCover = _doneLevel <= 0 && (_doneScale <= 1 || _doneScale < 0);
        const settledBg = _fluid.bass < 0.004 && _fluid.mid < 0.004;
        if (a && a.paused && settledCover && settledBg) return false;
    } catch (e) { logCatch(TAG, e); }
    return true;
}

function frame(now) {
    _raf = 0;
    if (typeof document !== 'undefined' && (document.hidden || (document.body && document.body.classList.contains('aria-hub-open')))) {
        return;
    }
    /* 锁定 30fps（33ms），对齐 AMLL 低帧率流体策略：丝滑省电且零闪烁 */
    const writeInterval = (typeof document !== 'undefined' && document.body && document.body.classList.contains('perf-medium')) ? 50 : 33;
    if (now - _lastWriteAt < writeInterval) {
        _raf = requestAnimationFrame(frame);
        return;
    }
    _lastWriteAt = now;
    try {
        const blocked = refreshGate(now);
        const coverOn = isEnabled() && !blocked;
        const bgOn = isBgPulseActive() && !blocked;
        const target = coverOn ? getActiveEnergyTarget() : null;
        setClass(coverOn && !!target);
        setBgClass(bgOn);

        if (!coverOn || !target) {
            motion.reset();
            writeVars(0, 1, null);
        }
        if (!bgOn) {
            resetBgPulseVars();
        }
        if ((!coverOn || !target) && !bgOn) {
            return;
        }

        const bands = readBands();
        const rawLow = bands ? bands.low : null;

        if (coverOn && target) {
            const st = motion.update(rawLow === null ? 0 : rawLow, now);
            writeVars(st.level, st.scale, target);
        }
        if (bgOn) {
            observeCoverChanges();
            loadPaletteFromCover(false);
            stepFluid(bands || { low: 0, mid: 0 }, now);
        }

        const a = getActiveAudio();
        const paused = !!(a && a.paused);
        const coverRest = !coverOn || !target || (_doneLevel === 0 && _doneScale === 1);
        const bgRest = !bgOn || (_fluid.bass < 0.004 && _fluid.mid < 0.004);
        if (paused && coverRest && bgRest) {
            if (bgOn) resetBgPulseVars();
            return;
        }
    } catch (e) {
        logCatch(TAG, e);
    }
    if (shouldRunLoop()) {
        _raf = requestAnimationFrame(frame);
    }
}

/* ---------------- 对外接口 ---------------- */

/** 供 Rust 侧 / 其它模块推送能量（0~1）。 */
function pushEnergy(level) {
    const n = Number(level);
    if (!Number.isFinite(n)) return;
    _pushed = n < 0 ? 0 : (n > 1 ? 1 : n);
    resumeEnergyMotion();
}

function setEnabled(on) {
    _manualOff = (on === false);
    if (_manualOff) {
        pauseEnergyMotion();
        motion.reset();
        writeVars(0, 1, null);
        resetBgPulseVars();
        setClass(false);
        setBgClass(false);
    } else if (shouldRunLoop()) {
        resumeEnergyMotion();
    }
}

function syncBgPulse(forcePalette = false) {
    if (!isBgPulseActive() || _blocked) {
        resetBgPulseVars();
        setBgClass(false);
        return;
    }
    observeCoverChanges();
    loadPaletteFromCover(Boolean(forcePalette));
    try {
        const a = getActiveAudio();
        if (a && !a.paused) ensureAnalyserOnPlay();
    } catch (e) { logCatch(TAG, e); }
    setBgClass(true);
    resumeEnergyMotion();
}

function getState() {
    return {
        level: motion.level,
        scale: _doneScale,
        bgPulse: isBgPulseActive() && !_blocked,
        bgScale: _fluid.lastStyleScale,
        bgFlowTime: Math.round(_fluid.flowTime * 100) / 100,
        webgl: !!_gl,
        enabled: isEnabled(),
        blocked: _blocked,
        source: (typeof window !== 'undefined' && window.playerAudioAnalyser) ? 'analyser' : 'none',
    };
}

function isEnergyMotionRunning() {
    return !!_raf;
}

function pauseEnergyMotion() {
    if (_raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(_raf);
    _raf = 0;
}

function resumeEnergyMotion() {
    if (_raf || typeof requestAnimationFrame !== 'function' || typeof document === 'undefined') return;
    if (!shouldRunLoop()) return;
    _raf = requestAnimationFrame(frame);
}

if (typeof document !== 'undefined') {
    injectStyle();
    try {
        const wake = () => {
            ensureAnalyserOnPlay();
            loadPaletteFromCover(false);
            resumeEnergyMotion();
        };
        registerAudioListener('play', wake);
        registerAudioListener('playing', wake);
        registerAudioListener('seeked', wake);
    } catch (e) { logCatch(TAG, e); }
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) pauseEnergyMotion();
        else resumeEnergyMotion();
    });
    if (typeof MutationObserver !== 'undefined' && document.body) {
        let lastHubOpen = document.body.classList.contains('aria-hub-open');
        const hubMo = new MutationObserver(() => {
            const isHubOpen = document.body.classList.contains('aria-hub-open');
            if (isHubOpen === lastHubOpen) return;
            lastHubOpen = isHubOpen;
            if (isHubOpen) pauseEnergyMotion();
            else {
                syncBgPulse(false);
                resumeEnergyMotion();
            }
        });
        hubMo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }
    if (shouldRunLoop()) {
        _raf = requestAnimationFrame(frame);
    }
}

if (typeof window !== 'undefined') {
    window.Aria = window.Aria || {};
    window.Aria.energyMotion = { push: pushEnergy, setEnabled, syncBgPulse, state: getState };
}

export { isEnergyMotionRunning, pauseEnergyMotion, pushEnergy, resumeEnergyMotion, setEnabled, syncBgPulse, getState };
