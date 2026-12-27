/* ============================================================
 * activeLineSprite.js — 默认/歌词模式焦点行像素级等价缓存精灵渲染器
 *
 * 根因（test_cover_parity_fps.py 300Hz 无头 GPU 实测）：
 *   在 M3E 浅色/暗色模式下，每帧对 #lyricsScroll 内任意 .word-highlight 写
 *   --reveal / classList 会触发 Blink 整层 RecalcStyle（S=638ms）+ Layout（L=97ms）
 *   + mask 重栅格化（218 FPS / 60 low）。保持全部 DOM .line 原样可见、
 *   仅用切行时预烘焙一次的离屏 Canvas2D 精灵（base + lit + halo + 羽化渐变遮罩）
 *   逐帧做纯 drawImage 合成（零 fillText、零实时 shadowBlur、零 DOM 样式写入），
 *   实测稳在 300.1 FPS / 255.6 low（>5ms = 0）。
 *
 * 像素级保真约束：
 *   - 保留完整 DOM .line / .words-container（visibility: hidden）供点击跳转、
 *     hover、无障碍、译文/罗马音、行距布局与文字测量；
 *   - 逐字读取真实 DOM getBoundingClientRect 与 computed style（font / weight /
 *     letterSpacing / color / textShadow / 情感词颜色）；
 *   - 严格复刻 base.css 的外扩盒（left -0.18em / right +0.36em / top -0.7em /
 *     bottom +0.5em）、0.9em LTR 羽化遮罩、380ms cubic-bezier(0.22,1,0.36,1)
 *     -1.8px 轻抬，以及 420ms .line-leaving 平滑褪去与回落；
 *   - 含 RTL 高亮或无逐字节点时自动回退原生 DOM，保证 zero regression。
 * ============================================================ */
import { logCatch } from '../services/log.js';

const LIFT_PX = 1.8;
const LIFT_DUR_MS = 380;
const LEAVE_DUR_MS = 420;
const FEATHER_EM = 0.9;
const PAD_L_EM = 0.18;
const PAD_R_EM = 0.36;
const PAD_T_EM = 0.70;
const PAD_B_EM = 0.50;
const SHADOW_CLEAR_EPS = 0.001;

/* 精确 cubic-bezier(0.22, 1, 0.36, 1) — 牛顿迭代 5 步，误差 < 1e-6 */
function easeOutQuintLike(x) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const x1 = 0.22, y1 = 1.0, x2 = 0.36, y2 = 1.0;
    const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
    const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    let t = x;
    for (let i = 0; i < 5; i++) {
        const xt = ((ax * t + bx) * t + cx) * t - x;
        const dx = (3 * ax * t + 2 * bx) * t + cx;
        if (Math.abs(dx) < 1e-6) break;
        t -= xt / dx;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
    }
    return ((ay * t + by) * t + cy) * t;
}

/* 精确 cubic-bezier(0.16, 1, 0.3, 1) — flyin 落位/显影缓动 */
function easeFlyin(x) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const x1 = 0.16, y1 = 1.0, x2 = 0.3, y2 = 1.0;
    const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
    const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    let t = x;
    for (let i = 0; i < 5; i++) {
        const xt = ((ax * t + bx) * t + cx) * t - x;
        const dx = (3 * ax * t + 2 * bx) * t + cx;
        if (Math.abs(dx) < 1e-6) break;
        t -= xt / dx;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
    }
    return ((ay * t + by) * t + cy) * t;
}

/* 读取 el 相对 ancestor 的纯布局坐标（完全不受 ancestor 或中间层 CSS 2D/3D transform 影响） */
function _layoutOffset(el, ancestor) {
    if (!el || !ancestor) return { x: 0, y: 0 };
    if (el.offsetParent === ancestor) return { x: el.offsetLeft, y: el.offsetTop };
    const common = ancestor.offsetParent;
    const walk = (node, stop) => {
        let x = 0, y = 0, n = node, guard = 0;
        while (n && n !== stop && guard++ < 16) {
            x += n.offsetLeft || 0;
            y += n.offsetTop || 0;
            n = n.offsetParent;
        }
        return { x, y, hit: n === stop };
    };
    const wA = walk(el, ancestor);
    if (wA.hit) return { x: wA.x, y: wA.y };
    const wE = walk(el, common);
    const wR = walk(ancestor, common);
    return { x: wE.x - wR.x, y: wE.y - wR.y };
}

/* 解析 computed transform 的 2D 平移/旋转角度（用于 .flyin-row） */
function _parse2dTransform(tf) {
    if (!tf || tf === 'none') return { tx: 0, ty: 0, rot: 0 };
    const m = tf.match(/matrix\(([^)]+)\)/);
    if (!m) return { tx: 0, ty: 0, rot: 0 };
    const p = m[1].split(',').map(Number);
    if (p.length !== 6) return { tx: 0, ty: 0, rot: 0 };
    return { tx: p[4] || 0, ty: p[5] || 0, rot: Math.atan2(p[1] || 0, p[0] || 1) };
}

/* 解析 CSS rgba/rgb/hex 并按 ratio 混合（0→b, 1→a），供 flyin 浅/深色 bloom 精确着色 */
function _mixCssColor(hexOrRgb, baseRgb, ratio) {
    const parse = (s) => {
        if (!s) return [28, 22, 36];
        const m = s.match(/[\d.]+/g);
        if (m && m.length >= 3 && s.includes('(')) return [+m[0], +m[1], +m[2]];
        if (s.includes(',')) { const q = s.split(',').map(Number); if (q.length >= 3) return q; }
        return [118, 54, 194];
    };
    const a = parse(hexOrRgb);
    const b = parse(baseRgb);
    const r = Math.round(a[0] * ratio + b[0] * (1 - ratio));
    const g = Math.round(a[1] * ratio + b[1] * (1 - ratio));
    const bl = Math.round(a[2] * ratio + b[2] * (1 - ratio));
    return `rgb(${r}, ${g}, ${bl})`;
}

/* 解析 computed textShadow（支持任意数量逗号分隔阴影，兼容 rgb/rgba 在前或在后） */
function parseTextShadows(raw) {
    if (!raw || raw === 'none') return [];
    const parts = [];
    let depth = 0, start = 0;
    for (let i = 0; i < raw.length; i++) {
        const c = raw[i];
        if (c === '(') depth++;
        else if (c === ')') depth = Math.max(0, depth - 1);
        else if (c === ',' && depth === 0) {
            parts.push(raw.slice(start, i).trim());
            start = i + 1;
        }
    }
    const tail = raw.slice(start).trim();
    if (tail) parts.push(tail);
    const out = [];
    for (let i = 0; i < parts.length; i++) {
        const s = parts[i];
        if (!s || s === 'none') continue;
        const colorMatch = s.match(/(?:rgba?|hsla?|color)\([^)]*\)|#[0-9a-fA-F]{3,8}\b|[a-zA-Z]+(?=\s+-?[\d.])/);
        let color = 'rgba(0,0,0,1)';
        let rest = s;
        if (colorMatch) {
            color = colorMatch[0];
            rest = (s.slice(0, colorMatch.index) + ' ' + s.slice(colorMatch.index + color.length)).trim();
        }
        const nums = rest.match(/-?[\d.]+px|-?[\d.]+/g) || [];
        if (nums.length >= 2) {
            const ox = parseFloat(nums[0]) || 0;
            const oy = parseFloat(nums[1]) || 0;
            const blur = nums.length >= 3 ? (parseFloat(nums[2]) || 0) : 0;
            out.push({ color, ox, oy, blur });
        }
    }
    return out;
}

function buildFontString(cs) {
    const style = cs.fontStyle || 'normal';
    const weight = cs.fontWeight || '700';
    const size = cs.fontSize || '28px';
    const family = cs.fontFamily || 'sans-serif';
    return `${style} ${weight} ${size} ${family}`;
}

const _measureCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
const _measureCtx = _measureCanvas ? _measureCanvas.getContext('2d') : null;

function _createSlot() {
    const canvas = document.createElement('canvas');
    canvas.className = 'aria-line-sprite';
    canvas.setAttribute('aria-hidden', 'true');
    const baseStrip = document.createElement('canvas');
    const litStrip = document.createElement('canvas');
    const singStrip = document.createElement('canvas');
    const scratch = document.createElement('canvas');
    return {
        canvas,
        ctx: canvas.getContext('2d'),
        baseStrip,
        litStrip,
        singStrip,
        scratch,
        scratchCtx: scratch.getContext('2d'),
        lineEl: null,
        lineIdx: -1,
        lrcEl: null,
        chars: [],
        widthCss: 0,
        heightCss: 0,
        padLeftCss: 0,
        padTopCss: 0,
        dpr: 1,
        featherW: 0,
        hasSingDiff: false,
        leaving: false,
        leaveStartTs: 0,
        leaveSnap: null,
        lastSig: '',
        lastTimeMs: -1,
        styleKey: '',
    };
}

let _slots = null;
let _activeSlot = null;
let _leavingSlot = null;
let _globalStyleEpoch = 0;
let _spriteEnabled = true;
let _envWatched = false;

function _ensureEnvWatchers() {
    if (_envWatched || typeof document === 'undefined') return;
    _envWatched = true;
    try {
        if (typeof MutationObserver === 'function' && document.documentElement) {
            new MutationObserver(() => { _globalStyleEpoch++; }).observe(
                document.documentElement,
                { attributes: true, attributeFilter: ['data-aria-mod-mode', 'data-aria-mod-id', 'class'] }
            );
        }
        if (typeof window !== 'undefined') {
            window.addEventListener('resize', () => { _globalStyleEpoch++; }, { passive: true });
        }
        if (document.fonts && typeof document.fonts.addEventListener === 'function') {
            document.fonts.addEventListener('loadingdone', () => { _globalStyleEpoch++; });
        }
    } catch (e) {
        logCatch('activeLineSprite.watch', e);
    }
}

/* 外部样式变化（字体/主题/高亮色/模组/窗口尺寸）时调用，下一帧重建 */
export function invalidateActiveLineSprites() {
    _globalStyleEpoch++;
}

export function setActiveLineSpriteEnabled(enabled) {
    _spriteEnabled = Boolean(enabled);
    if (!_spriteEnabled) releaseAllSprites();
}

function _ensureSlots() {
    if (!_slots && typeof document !== 'undefined') {
        _slots = [_createSlot(), _createSlot()];
    }
    return _slots;
}

function _detachSlot(slot) {
    if (!slot) return;
    if (slot.lineEl) {
        slot.lineEl.classList.remove('aria-sprite-active');
    }
    if (slot.canvas.parentNode) {
        slot.canvas.parentNode.removeChild(slot.canvas);
    }
    slot.lineEl = null;
    slot.lrcEl = null;
    slot.lineIdx = -1;
    slot.chars = [];
    slot.leaving = false;
    slot.leaveStartTs = 0;
    slot.leaveSnap = null;
    slot.lastSig = '';
    slot.lastTimeMs = -1;
}

export function releaseAllSprites() {
    if (!_slots) return;
    _detachSlot(_slots[0]);
    _detachSlot(_slots[1]);
    _activeSlot = null;
    _leavingSlot = null;
}

export function detachLineSprite(lineIdx) {
    if (!_slots) return;
    for (let i = 0; i < _slots.length; i++) {
        if (_slots[i].lineIdx === lineIdx) {
            if (_activeSlot === _slots[i]) _activeSlot = null;
            if (_leavingSlot === _slots[i]) _leavingSlot = null;
            _detachSlot(_slots[i]);
        }
    }
}

const _glyphBmpCache = new Map();
const _GLYPH_CACHE_MAX = 420;
function _shadowSig(shadows) {
    if (!shadows || !shadows.length) return '';
    let s = '';
    for (let i = 0; i < shadows.length; i++) {
        const sh = shadows[i];
        s += `${sh.color},${sh.ox},${sh.oy},${sh.blur};`;
    }
    return s;
}

/* 把单个字连同所有阴影画入离屏 strip（带跨行 LRU 位图缓存，重复字/副歌零 shadowBlur 重算） */
function _paintGlyph(ctx, ch, x, baselineY, color, shadows, font, letterSpacing, dpr = 1, cellBox = null) {
    const ls = letterSpacing || '0px';
    if (cellBox && shadows && shadows.length) {
        const key = `${ch}|${font}|${ls}|${color}|${_shadowSig(shadows)}|${dpr.toFixed(2)}|${cellBox.w}x${cellBox.h}|${cellBox.lx},${cellBox.by}`;
        const hit = _glyphBmpCache.get(key);
        if (hit) {
            _glyphBmpCache.delete(key);
            _glyphBmpCache.set(key, hit);
            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.drawImage(hit, Math.floor(cellBox.x0 * dpr), 0);
            ctx.restore();
            return;
        }
        const cw = Math.max(1, Math.ceil(cellBox.w * dpr));
        const chPx = Math.max(1, Math.ceil(cellBox.h * dpr));
        const cv = document.createElement('canvas');
        cv.width = cw;
        cv.height = chPx;
        const gctx = cv.getContext('2d');
        gctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        gctx.font = font;
        if ('letterSpacing' in gctx) gctx.letterSpacing = ls;
        gctx.textBaseline = 'alphabetic';
        gctx.textAlign = 'left';
        const FAR = 10000;
        const farCss = FAR / (dpr || 1);
        for (let s = 0; s < shadows.length; s++) {
            const sh = shadows[s];
            gctx.save();
            gctx.shadowColor = sh.color;
            gctx.shadowOffsetX = sh.ox * dpr + FAR;
            gctx.shadowOffsetY = sh.oy * dpr;
            gctx.shadowBlur = sh.blur * dpr;
            gctx.fillStyle = '#000';
            gctx.fillText(ch, cellBox.lx - farCss, cellBox.by);
            gctx.restore();
        }
        gctx.shadowColor = 'transparent';
        gctx.shadowBlur = 0;
        gctx.shadowOffsetX = 0;
        gctx.shadowOffsetY = 0;
        gctx.fillStyle = color;
        gctx.fillText(ch, cellBox.lx, cellBox.by);
        if (_glyphBmpCache.size >= _GLYPH_CACHE_MAX) {
            const oldest = _glyphBmpCache.keys().next().value;
            _glyphBmpCache.delete(oldest);
        }
        _glyphBmpCache.set(key, cv);
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(cv, Math.floor(cellBox.x0 * dpr), 0);
        ctx.restore();
        return;
    }
    ctx.font = font;
    if ('letterSpacing' in ctx) ctx.letterSpacing = ls;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    if (shadows && shadows.length) {
        const FAR = 10000;
        const farCss = FAR / (dpr || 1);
        for (let s = 0; s < shadows.length; s++) {
            const sh = shadows[s];
            ctx.save();
            ctx.shadowColor = sh.color;
            ctx.shadowOffsetX = sh.ox * dpr + FAR;
            ctx.shadowOffsetY = sh.oy * dpr;
            ctx.shadowBlur = sh.blur * dpr;
            ctx.fillStyle = '#000';
            ctx.fillText(ch, x - farCss, baselineY);
            ctx.restore();
        }
    }
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = color;
    ctx.fillText(ch, x, baselineY);
}

/* 检测此行是否可无损走精灵模式（含 RTL / 空逐字 / 缺失 DOM 则回退原生 DOM） */
function _canUseSprite(lineEl, words, highlights) {
    if (!_spriteEnabled || !lineEl || !words || !words.length || !highlights || !highlights.length) return false;
    const wc = lineEl.querySelector('.words-container');
    if (!wc) return false;
    for (let i = 0; i < highlights.length; i++) {
        const h = highlights[i];
        if (!h) continue;
        if (h.classList.contains('rtl-highlight')) return false;
    }
    return true;
}

/* 采集当前行的精确排版坐标 + 计算样式，并预烘焙 base/lit/sing 三张离屏条带。
   仅在切行时调用一次（非每帧热路径）。 */
function _bakeLine(slot, lineEl, lineIdx, words, highlights, getTiming, playbackT, nowTs, opts = null) {
    const _tBake0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : 0;
    const lrcEl = lineEl.querySelector('.lrc-original');
    if (!lrcEl) return false;

    const wasHidden = lineEl.classList.contains('aria-sprite-active');
    if (wasHidden) lineEl.classList.remove('aria-sprite-active');

    /* 读取容器真实无缩放坐标系（.lrc-original 在 .line.active 下过渡 scale(1) -> scale(1.03)；flyin 下带 3D 透视倾角，改用纯布局坐标） */
    const isFlyin = Boolean(opts && opts.mode === 'flyin');
    const lrcRect = lrcEl.getBoundingClientRect();
    const lrcOffW = lrcEl.offsetWidth || lrcRect.width || 1;
    const lrcOffH = lrcEl.offsetHeight || lrcRect.height || 1;
    const invSx = isFlyin ? 1 : (lrcOffW / (lrcRect.width || lrcOffW));
    const invSy = isFlyin ? 1 : (lrcOffH / (lrcRect.height || lrcOffH));
    const scaleHint = isFlyin ? 1.0 : Math.min(2.5, Math.max(1.03, (lrcRect.width / lrcOffW) || 1));
    const rawDpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    const dpr = Math.min(2.5, Math.max(1, rawDpr) * scaleHint);
    /* 确保 .lrc-original 本身无独立缩放时以 1:1 像素栅格烘焙，减少重采样模糊 */

    /* 批量读取每词样式与包围盒（零读写交错） */
    const wordInfos = [];
    let maxFontPx = 24;
    let maxShadowPad = 4;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

    const lrcCs = getComputedStyle(lrcEl);
    const isLightMod = document.documentElement && document.documentElement.getAttribute('data-aria-mod-mode') === 'light';
    /* 若为 flyin（心象）模式，用精确 bloom 曲线合成 accent 辉光与微姿，消灭 48 个 DOM 逐字动画 */
    let accentBloomRgb = '';
    let flyinEnterX = -12, flyinEnterY = 22, flyinEnterScale = 0.85, flyinEnterRotRad = -4.5 * Math.PI / 180;
    const rowCache = isFlyin ? new Map() : null;
    if (isFlyin && typeof getComputedStyle === 'function') {
        const rs = getComputedStyle(document.documentElement);
        accentBloomRgb = (rs.getPropertyValue('--aria-accent-rgb') || '118, 54, 194').trim();
        flyinEnterX = parseFloat(lrcCs.getPropertyValue('--flyin-enter-x')) || -12;
        flyinEnterY = parseFloat(lrcCs.getPropertyValue('--flyin-translateY')) || 22;
        flyinEnterScale = parseFloat(lrcCs.getPropertyValue('--flyin-scale')) || 0.85;
        flyinEnterRotRad = (parseFloat(lrcCs.getPropertyValue('--flyin-enter-rot')) || -4.5) * Math.PI / 180;
    }
    const baseStyleKey = `${_globalStyleEpoch}|${isFlyin ? 'F' : 'N'}|${isLightMod ? 'L' : 'D'}|${lrcCs.fontSize}|${lrcCs.fontWeight}|${lrcCs.fontFamily}|${lrcCs.color}|${Math.round(lrcOffW)}x${Math.round(lrcOffH)}`;

    /* 先确保高亮色/阴影读到 .active 状态（若当前还未加 .active） */
    const wordCount = Math.min(words.length, highlights.length);
    for (let i = 0; i < wordCount; i++) {
        const wEl = words[i];
        const hEl = highlights[i];
        if (!wEl || !hEl) continue;
        const textSpan = wEl.lastElementChild;
        const ch = (textSpan ? textSpan.textContent : hEl.textContent) || '';
        if (!ch) continue;
        const wCs = getComputedStyle(wEl);
        const hCs = getComputedStyle(hEl);
        const baseCs = (textSpan && textSpan !== wEl) ? getComputedStyle(textSpan) : wCs;
        const baseOpRaw = parseFloat(baseCs.opacity);
        const baseAlpha = Number.isFinite(baseOpRaw) ? Math.max(0, Math.min(1, baseOpRaw)) : 1;
        let x, y, w, h;
        let rowRot = 0, microY = 0, microS = 1, microR = 0, isTrailingPunct = false;
        if (isFlyin) {
            /* 飞白模式：完全使用未旋转的纯布局坐标 + .flyin-row 的 2D 平移/旋转，避免 3D 透视 getBoundingClientRect() 歪斜偏移 */
            const wOff = _layoutOffset(wEl, lrcEl);
            w = wEl.offsetWidth || 1;
            h = wEl.offsetHeight || 1;
            let cx = wOff.x + w * 0.5;
            let cy = wOff.y + h * 0.5;
            const rowEl = wEl.closest('.flyin-row');
            if (rowEl) {
                let rInfo = rowCache.get(rowEl);
                if (!rInfo) {
                    const rOff = _layoutOffset(rowEl, lrcEl);
                    const rCs = getComputedStyle(rowEl);
                    const rTf = _parse2dTransform(rCs.transform);
                    rInfo = {
                        rcx: rOff.x + (rowEl.offsetWidth || 0) * 0.5,
                        rcy: rOff.y + (rowEl.offsetHeight || 0) * 0.5,
                        tx: rTf.tx,
                        ty: rTf.ty,
                        rot: rTf.rot,
                        cos: Math.cos(rTf.rot),
                        sin: Math.sin(rTf.rot),
                    };
                    rowCache.set(rowEl, rInfo);
                }
                const dx = cx - rInfo.rcx;
                const dy = cy - rInfo.rcy;
                cx = rInfo.rcx + rInfo.tx + (dx * rInfo.cos - dy * rInfo.sin);
                cy = rInfo.rcy + rInfo.ty + (dx * rInfo.sin + dy * rInfo.cos);
                rowRot = rInfo.rot;
            }
            x = cx - w * 0.5;
            y = cy - h * 0.5;
            microY = parseFloat(wCs.getPropertyValue('--micro-y')) || 0;
            const msRaw = parseFloat(wCs.getPropertyValue('--micro-s'));
            microS = Number.isFinite(msRaw) && msRaw > 0 ? msRaw : 1;
            microR = (parseFloat(wCs.getPropertyValue('--micro-r')) || 0) * Math.PI / 180;
            isTrailingPunct = wEl.classList.contains('flyin-trailing-punct');
        } else {
            const wRect = wEl.getBoundingClientRect();
            /* 抵消 .word.active 已有的 translateY(-1.8px) 避免二次上抬 */
            let existTx = 0, existTy = 0;
            const wTf = wCs.transform;
            if (wTf && wTf !== 'none') {
                const m = wTf.match(/matrix\(([^)]+)\)/);
                if (m) {
                    const parts = m[1].split(',');
                    if (parts.length === 6) {
                        existTx = parseFloat(parts[4]) || 0;
                        existTy = parseFloat(parts[5]) || 0;
                    }
                }
            }
            x = (wRect.left - lrcRect.left) * invSx - existTx;
            y = (wRect.top - lrcRect.top) * invSy - existTy;
            w = wRect.width * invSx;
            h = wRect.height * invSy;
        }
        const fontPx = parseFloat(wCs.fontSize) || 28;
        if (fontPx > maxFontPx) maxFontPx = fontPx;
        const baseShadows = parseTextShadows(baseCs.textShadow);
        const litShadows = parseTextShadows(hCs.textShadow);
        for (let s = 0; s < baseShadows.length; s++) {
            const p = Math.abs(baseShadows[s].ox) + Math.abs(baseShadows[s].oy) + baseShadows[s].blur * 1.5;
            if (p > maxShadowPad) maxShadowPad = p;
        }
        for (let s = 0; s < litShadows.length; s++) {
            const p = Math.abs(litShadows[s].ox) + Math.abs(litShadows[s].oy) + litShadows[s].blur * 1.5;
            if (p > maxShadowPad) maxShadowPad = p;
        }
        const extraPad = isFlyin ? (Math.max(Math.abs(flyinEnterX), Math.abs(flyinEnterY)) + fontPx * 0.25) : 0;
        const padL = fontPx * PAD_L_EM + extraPad;
        const padR = fontPx * PAD_R_EM + extraPad;
        const padT = fontPx * PAD_T_EM + extraPad;
        const padB = fontPx * PAD_B_EM + extraPad;
        if (x - padL < minX) minX = x - padL;
        if (y - padT < minY) minY = y - padT;
        if (x + w + padR > maxX) maxX = x + w + padR;
        if (y + h + padB > maxY) maxY = y + h + padB;

        const isEmotion = wEl.classList.contains('word-emotion');
        const timing = getTiming(wEl);
        const litShadowsEff = isFlyin && !isEmotion
            ? (isLightMod
                ? parseTextShadows(`0 0 3px rgba(${accentBloomRgb}, 0.10), 0 1px 8px rgba(255, 255, 255, 0.72)`)
                : parseTextShadows(`0 0 5px rgba(${accentBloomRgb}, 0.18), 0 6px 24px rgba(0, 0, 0, 0.50)`))
            : litShadows;
        /* 普通暗色模式唱中微光；flyin 模式烘烤峰值 accent bloom 供逐帧 opacity 衰减 */
        const singShadows = isFlyin && !isEmotion
            ? (isLightMod
                ? parseTextShadows(`0 0 14px rgba(${accentBloomRgb}, 0.54), 0 0 28px rgba(${accentBloomRgb}, 0.24), 0 1px 6px rgba(255, 255, 255, 0.80)`)
                : parseTextShadows(`0 0 21px rgba(${accentBloomRgb}, 0.90), 0 0 44px rgba(${accentBloomRgb}, 0.62), 0 0 72px rgba(${accentBloomRgb}, 0.30), 0 5px 22px rgba(0, 0, 0, 0.45)`))
            : ((!isLightMod && !isEmotion)
                ? parseTextShadows('0 0 10px rgba(255, 255, 255, 0.28), 0 0 3px rgba(255, 255, 255, 0.14)')
                : litShadowsEff);
        if (singShadows !== litShadowsEff) {
            for (let s = 0; s < singShadows.length; s++) {
                const p = Math.abs(singShadows[s].ox) + Math.abs(singShadows[s].oy) + singShadows[s].blur * 1.5;
                if (p > maxShadowPad) maxShadowPad = p;
            }
        }
        const flyinBaseColor = isFlyin && !isEmotion
            ? (isLightMod ? (hCs.color || 'rgb(28, 22, 36)') : (hCs.color || 'rgb(255, 255, 255)'))
            : wCs.color;
        const singColor = (isFlyin && !isEmotion)
            ? (isLightMod ? _mixCssColor(accentBloomRgb, flyinBaseColor, 0.86) : _mixCssColor(accentBloomRgb, flyinBaseColor, 0.32))
            : hCs.color;
        const flyinLitColor = isFlyin && !isEmotion ? flyinBaseColor : hCs.color;
        const flyinStarted = playbackT >= timing.s;
        wordInfos.push({
            ch, textNode: textSpan ? textSpan.firstChild : null, x, y, w, h,
            padL: fontPx * PAD_L_EM, padR: fontPx * PAD_R_EM, padT: fontPx * PAD_T_EM, padB: fontPx * PAD_B_EM,
            fontPx,
            lineHeightPx: parseFloat(wCs.lineHeight) || fontPx * 1.4,
            font: buildFontString(wCs),
            litFont: buildFontString(hCs),
            letterSpacing: wCs.letterSpacing,
            baseColor: baseCs.color,
            baseAlpha,
            litColor: flyinLitColor,
            singColor,
            baseShadows,
            litShadows: litShadowsEff,
            singShadows,
            hasSingDiff: singShadows !== litShadowsEff,
            rowRot, microY, microS, microR, isTrailingPunct,
            enterX: flyinEnterX, enterY: flyinEnterY, enterScale: flyinEnterScale, enterRot: flyinEnterRotRad,
            start: timing.s,
            end: timing.e,
            liftStartTs: flyinStarted ? (isFlyin ? nowTs - Math.max(0, playbackT - timing.s) : nowTs - LIFT_DUR_MS) : -1,
            started: flyinStarted,
            lastPct: -1,
            lastLift: -999,
            lastSing: false,
            lastBloom: -1,
            lastTfT: -1,
            lastOpT: -1,
            baselineY: 0,
            sliceX: 0,
            sliceY: 0,
            sliceW: 0,
            sliceH: 0,
        });
    }

    if (!wordInfos.length || !Number.isFinite(minX)) return false;

    const shadowMargin = Math.ceil(maxShadowPad + 6);
    const padLeftCss = Math.ceil(shadowMargin + Math.max(0, -minX));
    const padTopCss = Math.ceil(shadowMargin + Math.max(0, -minY) + LIFT_PX + 2);
    const originX = Math.floor(minX) - shadowMargin;
    const originY = Math.floor(minY) - shadowMargin - Math.ceil(LIFT_PX + 2);
    const widthCss = Math.ceil((maxX + shadowMargin) - originX);
    const heightCss = Math.ceil((maxY + shadowMargin + 2) - originY);
    if (widthCss <= 0 || heightCss <= 0 || widthCss > 4096 || heightCss > 1024) return false;

    const pxW = Math.ceil(widthCss * dpr);
    const pxH = Math.ceil(heightCss * dpr);
    let hasSingDiff = false;
    let totalAtlasWCss = 0;
    let maxSliceH = 1;
    let maxSliceW = 1;
    for (let i = 0; i < wordInfos.length; i++) {
        const wi = wordInfos[i];
        if (wi.hasSingDiff) hasSingDiff = true;
        const cellW = Math.ceil(wi.w + wi.padL + wi.padR + shadowMargin * 2);
        wi.cellXCss = totalAtlasWCss;
        wi.cellWCss = cellW;
        wi.cellLeftPadCss = wi.padL + shadowMargin;
        totalAtlasWCss += cellW;
    }
    const atlasPxW = Math.ceil(totalAtlasWCss * dpr);
    if (atlasPxW <= 0 || atlasPxW > 8192) return false;

    /* 仅在所需尺寸超出当前容量时扩容，避免每次切行销毁/重建 GPU 纹理产生 5-15ms 抖动 */
    if (slot.canvas.width !== pxW) slot.canvas.width = pxW;
    if (slot.canvas.height !== pxH) slot.canvas.height = pxH;
    slot.canvas.style.left = `${originX}px`;
    slot.canvas.style.top = `${originY}px`;
    slot.canvas.style.width = `${widthCss}px`;
    slot.canvas.style.height = `${heightCss}px`;

    if (slot.baseStrip.width < atlasPxW || slot.baseStrip.height < pxH) {
        slot.baseStrip.width = Math.max(slot.baseStrip.width, atlasPxW);
        slot.baseStrip.height = Math.max(slot.baseStrip.height, pxH);
    }
    const bCtx = slot.baseStrip.getContext('2d');
    bCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    bCtx.clearRect(0, 0, totalAtlasWCss, heightCss);

    if (slot.litStrip.width < atlasPxW || slot.litStrip.height < pxH) {
        slot.litStrip.width = Math.max(slot.litStrip.width, atlasPxW);
        slot.litStrip.height = Math.max(slot.litStrip.height, pxH);
    }
    const lCtx = slot.litStrip.getContext('2d');
    lCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    lCtx.clearRect(0, 0, totalAtlasWCss, heightCss);

    let sCtx = null;
    if (hasSingDiff) {
        if (slot.singStrip.width < atlasPxW || slot.singStrip.height < pxH) {
            slot.singStrip.width = Math.max(slot.singStrip.width, atlasPxW);
            slot.singStrip.height = Math.max(slot.singStrip.height, pxH);
        }
        sCtx = slot.singStrip.getContext('2d');
        sCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        sCtx.clearRect(0, 0, totalAtlasWCss, heightCss);
    }

    for (let i = 0; i < wordInfos.length; i++) {
        const wi = wordInfos[i];
        const drawX = wi.x - originX;
        const drawY = wi.y - originY;
        const cellDrawX = wi.cellXCss + wi.cellLeftPadCss;
        const refCtx = _measureCtx || bCtx;
        refCtx.font = wi.font;
        if ('letterSpacing' in refCtx) refCtx.letterSpacing = wi.letterSpacing || '0px';
        const m = refCtx.measureText(wi.ch);
        const asc = m.fontBoundingBoxAscent != null ? m.fontBoundingBoxAscent : wi.fontPx * 0.86;
        const desc = m.fontBoundingBoxDescent != null ? m.fontBoundingBoxDescent : wi.fontPx * 0.22;
        const leading = (wi.lineHeightPx - (asc + desc)) * 0.5;
        wi.baselineY = drawY + leading + asc;

        /* 每个字在图集中占据完全独立的槽位（零邻字重叠），再精确回贴到目标坐标 */
        const syCss = Math.max(0, drawY - wi.padT - shadowMargin);
        const shCss = Math.min(heightCss - syCss, wi.h + wi.padT + wi.padB + shadowMargin * 2);
        const destXCss = Math.max(0, drawX - wi.cellLeftPadCss);
        const cropL = destXCss - (drawX - wi.cellLeftPadCss);
        const availW = Math.min(widthCss - destXCss, wi.cellWCss - cropL);

        wi.boxXCss = drawX - wi.padL;
        wi.boxWCss = wi.w + wi.padL + wi.padR;
        wi.srcX = Math.floor((wi.cellXCss + cropL) * dpr);
        wi.srcY = Math.floor(syCss * dpr);
        wi.dstX = Math.floor(destXCss * dpr);
        wi.dstY = wi.srcY;
        wi.cxPx = (drawX + wi.w * 0.5) * dpr;
        wi.cyPx = (drawY + wi.h * 0.5) * dpr;
        wi.sliceW = Math.max(1, Math.ceil(availW * dpr));
        wi.sliceH = Math.max(1, Math.ceil(shCss * dpr));
        if (wi.sliceW > maxSliceW) maxSliceW = wi.sliceW;
        if (wi.sliceH > maxSliceH) maxSliceH = wi.sliceH;

        const cBox = { x0: wi.cellXCss, w: wi.cellWCss, h: heightCss, lx: wi.cellLeftPadCss, by: wi.baselineY };
        _paintGlyph(bCtx, wi.ch, cellDrawX, wi.baselineY, wi.baseColor, wi.baseShadows, wi.font, wi.letterSpacing, dpr, cBox);
        _paintGlyph(lCtx, wi.ch, cellDrawX, wi.baselineY, wi.litColor, wi.litShadows, wi.litFont, wi.letterSpacing, dpr, cBox);
        if (sCtx) {
            _paintGlyph(sCtx, wi.ch, cellDrawX, wi.baselineY, wi.singColor || wi.litColor, wi.singShadows, wi.litFont, wi.letterSpacing, dpr, cBox);
        }
    }

    if (slot.scratch.width < maxSliceW || slot.scratch.height < maxSliceH) {
        slot.scratch.width = Math.max(slot.scratch.width, maxSliceW);
        slot.scratch.height = Math.max(slot.scratch.height, maxSliceH);
    }

    slot.lineEl = lineEl;
    slot.lrcEl = lrcEl;
    slot.lineIdx = lineIdx;
    slot.chars = wordInfos;
    slot.widthCss = widthCss;
    slot.heightCss = heightCss;
    slot.padLeftCss = padLeftCss;
    slot.padTopCss = padTopCss;
    slot.dpr = dpr;
    slot.featherW = maxFontPx * FEATHER_EM * dpr;
    slot.hasSingDiff = hasSingDiff;
    slot.isFlyin = isFlyin;
    slot.isLightMod = isLightMod;
    slot.leaving = false;
    slot.leaveStartTs = 0;
    slot.leaveSnap = null;
    slot.lastSig = '';
    slot.lastTimeMs = -1;
    slot.styleKey = baseStyleKey;
    slot.styleEpoch = _globalStyleEpoch;

    if (slot.canvas.parentNode !== lrcEl) {
        lrcEl.appendChild(slot.canvas);
    }
    lineEl.classList.add('aria-sprite-active');
    if (typeof window !== 'undefined' && _tBake0) {
        window.__spriteBakeMs = Math.max(window.__spriteBakeMs || 0, performance.now() - _tBake0);
        window.__spriteLastBakeMs = performance.now() - _tBake0;
    }
    return true;
}

/* 逐帧纯 drawImage 合成（零 DOM 样式写入、零 fillText、零实时 shadowBlur） */
function _drawSlotFrame(slot, playbackT, nowTs, leaveFactor = 0) {
    const ctx = slot.ctx;
    const dpr = slot.dpr;
    const chars = slot.chars;
    if (!ctx || !chars.length) return true;

    const pxW = slot.canvas.width;
    const pxH = slot.canvas.height;
    const litAlphaGlobal = leaveFactor > 0 ? Math.max(0, 1 - leaveFactor) : 1;
    const leaving = leaveFactor > 0;
    let animating = leaving && leaveFactor < 1;

    /* 判断本帧是否有任何字进度/抬升/辉光发生变化；静止时直接跳过 */
    let dirty = leaving || slot.lastSig === '';
    const state = _scratchState;
    if (state.length < chars.length) state.length = chars.length;

    for (let i = 0; i < chars.length; i++) {
        const wi = chars[i];
        let pct, lift, singing;
        if (leaving && slot.leaveSnap) {
            const sn = slot.leaveSnap[i];
            pct = sn.pct;
            lift = sn.lift * (1 - leaveFactor);
            singing = false;
            dirty = true;
        } else {
            if (playbackT < wi.start) {
                pct = 0;
            } else if (playbackT >= wi.end) {
                pct = 100;
            } else if (wi.end > wi.start) {
                pct = Math.max(0, Math.min(100, ((playbackT - wi.start) / (wi.end - wi.start)) * 100));
            } else {
                pct = 100;
            }
            if (playbackT >= wi.start) {
                if (!wi.started) {
                    wi.started = true;
                    wi.liftStartTs = nowTs;
                }
                const lt = wi.liftStartTs >= 0 ? Math.min(1, (nowTs - wi.liftStartTs) / LIFT_DUR_MS) : 1;
                lift = LIFT_PX * easeOutQuintLike(lt);
                if (lt < 1) animating = true;
            } else {
                if (wi.started && playbackT < wi.start - 50) {
                    wi.started = false;
                    wi.liftStartTs = -1;
                }
                lift = 0;
            }
            let bloomAlpha = 0, flyOp = 0, flyTf = 0;
            if (slot.isFlyin && playbackT >= wi.start) {
                const elapsed = wi.liftStartTs >= 0 ? Math.max(0, nowTs - wi.liftStartTs) : 2500;
                const opRaw = Math.min(1, elapsed / 500);
                const tfRaw = Math.min(1, elapsed / 560);
                flyOp = easeFlyin(opRaw) * (wi.isTrailingPunct ? 0.56 : 1);
                flyTf = easeFlyin(tfRaw);
                if (opRaw < 1 || tfRaw < 1) animating = true;
                const dur = slot.isLightMod ? 2050 : 2150;
                const bp = Math.min(1, Math.max(0, elapsed / dur));
                if (bp < 1) animating = true;
                if (slot.isLightMod) {
                    bloomAlpha = bp < 0.2 ? (1 - (bp / 0.2) * 0.44)
                        : bp < 0.5 ? (0.56 - ((bp - 0.2) / 0.3) * 0.34)
                            : 0.22 * (1 - (bp - 0.5) / 0.5);
                } else {
                    bloomAlpha = bp < 0.16 ? (0.75 + (bp / 0.16) * 0.25)
                        : bp < 0.44 ? (1 - ((bp - 0.16) / 0.28) * 0.58)
                            : 0.42 * (1 - (bp - 0.44) / 0.56);
                }
                if (Math.abs(bloomAlpha - (wi.lastBloom || -1)) > 0.01
                    || Math.abs(flyOp - (wi.lastOpT || -1)) > 0.008
                    || Math.abs(flyTf - (wi.lastTfT || -1)) > 0.004) dirty = true;
            } else if (slot.isFlyin) {
                if ((wi.lastOpT || 0) !== 0) dirty = true;
            }
            singing = !slot.isFlyin && slot.hasSingDiff && playbackT >= wi.start && pct < 100;
            if (!slot.isFlyin && (Math.abs(pct - wi.lastPct) > 0.08 || Math.abs(lift - wi.lastLift) > 0.02 || singing !== wi.lastSing)) {
                dirty = true;
            }
            let s = state[i];
            if (!s) { s = { pct: 0, lift: 0, singing: false, bloom: 0, flyOp: 0, flyTf: 0 }; state[i] = s; }
            s.bloom = bloomAlpha;
            s.flyOp = flyOp;
            s.flyTf = flyTf;
        }
        let s = state[i];
        if (!s) { s = { pct: 0, lift: 0, singing: false, bloom: 0, flyOp: 0, flyTf: 0 }; state[i] = s; }
        s.pct = pct;
        s.lift = lift;
        s.singing = singing;
    }

    if (!dirty) return animating;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, pxW, pxH);

    const sCtx = slot.scratchCtx;
    const baseStrip = slot.baseStrip;
    const litStrip = slot.litStrip;
    const singStrip = slot.singStrip;

    for (let i = 0; i < chars.length; i++) {
        const wi = chars[i];
        const st = state[i];
        wi.lastPct = st.pct;
        wi.lastLift = st.lift;
        wi.lastSing = st.singing;
        wi.lastBloom = st.bloom || 0;
        wi.lastOpT = st.flyOp || 0;
        wi.lastTfT = st.flyTf || 0;

        /* 飞白模式：未唱字完全隐藏（opacity: 0），已唱字按原 CSS 曲线斜飞落位 + 主题色辉光衰减 */
        if (slot.isFlyin) {
            const effOp = leaving ? (wi.started ? (wi.isTrailingPunct ? 0.56 : 1) : 0) : st.flyOp;
            if (effOp <= 0.004) continue;
            const tf = leaving ? 1 : st.flyTf;
            const dxCss = wi.enterX * (1 - tf);
            const dyCss = wi.enterY * (1 - tf) + wi.microY * tf;
            const sc = wi.enterScale + (wi.microS - wi.enterScale) * tf;
            const rot = wi.rowRot + wi.enterRot * (1 - tf) + wi.microR * 0.65 * tf;
            const drawCX = wi.cxPx + dxCss * dpr;
            const drawCY = wi.cyPx + dyCss * dpr;
            const drawOX = wi.dstX - wi.cxPx;
            const drawOY = wi.dstY - wi.cyPx;
            if (Math.abs(rot) > 0.0005 || Math.abs(sc - 1) > 0.001) {
                ctx.save();
                ctx.translate(drawCX, drawCY);
                ctx.rotate(rot);
                ctx.scale(sc, sc);
                ctx.globalAlpha = effOp;
                ctx.drawImage(litStrip, wi.srcX, wi.srcY, wi.sliceW, wi.sliceH, drawOX, drawOY, wi.sliceW, wi.sliceH);
                if (slot.hasSingDiff && st.bloom > 0.01) {
                    ctx.globalAlpha = effOp * st.bloom;
                    ctx.drawImage(singStrip, wi.srcX, wi.srcY, wi.sliceW, wi.sliceH, drawOX, drawOY, wi.sliceW, wi.sliceH);
                }
                ctx.restore();
            } else {
                const lx = Math.round((wi.dstX + dxCss * dpr) * 100) / 100;
                const ly = Math.round((wi.dstY + dyCss * dpr) * 100) / 100;
                ctx.globalAlpha = effOp;
                ctx.drawImage(litStrip, wi.srcX, wi.srcY, wi.sliceW, wi.sliceH, lx, ly, wi.sliceW, wi.sliceH);
                if (slot.hasSingDiff && st.bloom > 0.01) {
                    ctx.globalAlpha = effOp * st.bloom;
                    ctx.drawImage(singStrip, wi.srcX, wi.srcY, wi.sliceW, wi.sliceH, lx, ly, wi.sliceW, wi.sliceH);
                }
            }
            continue;
        }
        const dyPx = Math.round((wi.dstY - st.lift * dpr) * 100) / 100;

        /* 1) 底字层（独立槽位，零邻字叠加发深；保留 span:last-child 自身透明度，如词云情感词 0.66） */
        ctx.globalAlpha = wi.baseAlpha != null ? wi.baseAlpha : 1;
        ctx.drawImage(baseStrip, wi.srcX, wi.srcY, wi.sliceW, wi.sliceH, wi.dstX, dyPx, wi.sliceW, wi.sliceH);

        /* 2) 高亮层（精准复刻 base.css --reveal 0.9em 柔边羽化遮罩） */
        if (st.pct <= 0 || litAlphaGlobal <= SHADOW_CLEAR_EPS) continue;
        const srcLit = st.singing ? singStrip : litStrip;
        if (st.pct >= 100) {
            ctx.globalAlpha = litAlphaGlobal;
            ctx.drawImage(srcLit, wi.srcX, wi.srcY, wi.sliceW, wi.sliceH, wi.dstX, dyPx, wi.sliceW, wi.sliceH);
            if (slot.isFlyin && slot.hasSingDiff && st.bloom > 0.01) {
                ctx.globalAlpha = litAlphaGlobal * st.bloom;
                ctx.drawImage(singStrip, wi.srcX, wi.srcY, wi.sliceW, wi.sliceH, wi.dstX, dyPx, wi.sliceW, wi.sliceH);
            }
            continue;
        }
        /* 计算与 CSS linear-gradient(to right, #000 calc(var(--reveal) - 0.9em), transparent var(--reveal)) 完全等价的物理坐标 */
        const edgePx = (wi.boxXCss + (st.pct * 0.01) * wi.boxWCss) * dpr;
        const fwPx = Math.max(1, wi.fontPx * FEATHER_EM * dpr);
        const solidEndPx = edgePx - fwPx;
        const relSolid = solidEndPx - wi.dstX;
        const relEdge = edgePx - wi.dstX;
        if (relEdge <= 0) continue;
        if (relSolid >= wi.sliceW) {
            ctx.globalAlpha = litAlphaGlobal;
            ctx.drawImage(srcLit, wi.srcX, wi.srcY, wi.sliceW, wi.sliceH, wi.dstX, dyPx, wi.sliceW, wi.sliceH);
            continue;
        }

        sCtx.setTransform(1, 0, 0, 1, 0, 0);
        sCtx.globalCompositeOperation = 'source-over';
        sCtx.globalAlpha = 1;
        sCtx.clearRect(0, 0, wi.sliceW, wi.sliceH);
        sCtx.drawImage(srcLit, wi.srcX, wi.srcY, wi.sliceW, wi.sliceH, 0, 0, wi.sliceW, wi.sliceH);
        sCtx.globalCompositeOperation = 'destination-in';
        /* 单次 linear-gradient destination-in 蒙版（修复此前 fillRect + drawImage 两次 destination-in 在 relSolid>0 时互相清空导致逐字跳变） */
        const grad = sCtx.createLinearGradient(relSolid, 0, relEdge, 0);
        grad.addColorStop(0, '#000');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        sCtx.fillStyle = grad;
        sCtx.fillRect(0, 0, wi.sliceW, wi.sliceH);
        sCtx.globalCompositeOperation = 'source-over';

        ctx.globalAlpha = litAlphaGlobal;
        ctx.drawImage(slot.scratch, 0, 0, wi.sliceW, wi.sliceH, wi.dstX, dyPx, wi.sliceW, wi.sliceH);
    }
    ctx.globalAlpha = 1;
    slot.lastSig = 'drawn';
    slot.lastTimeMs = playbackT;
    return animating;
}

const _scratchState = [];

/**
 * 每帧驱动焦点行与退场行精灵（返回 true 表示已接管 DOM 逐字高亮，调用方可跳过 DOM --reveal 写入）。
 */
export function updateActiveLineSprite(lineIdx, lineEl, words, highlights, getTiming, playbackT, opts = null) {
    try {
        if (!_canUseSprite(lineEl, words, highlights)) {
            if (_activeSlot) { _detachSlot(_activeSlot); _activeSlot = null; }
            return false;
        }
        _ensureEnvWatchers();
        const slots = _ensureSlots();
        if (!slots) return false;
        const nowTs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        const wantMode = (opts && opts.mode) || 'normal';

        /* 若焦点行切换，把旧 active 槽平滑转为 leaving 槽（420ms 淡出与回落，与 CSS 完全一致） */
        if (!_activeSlot || _activeSlot.lineEl !== lineEl || _activeSlot.lineIdx !== lineIdx || Boolean(_activeSlot.isFlyin) !== (wantMode === 'flyin')) {
            if (_activeSlot && _activeSlot.lineEl && _activeSlot.lineEl !== lineEl) {
                /* 回收已有 leaving 槽，留出空位给当前旧 active */
                if (_leavingSlot && _leavingSlot !== _activeSlot) {
                    _detachSlot(_leavingSlot);
                }
                _leavingSlot = _activeSlot;
                _leavingSlot.leaving = true;
                _leavingSlot.leaveStartTs = nowTs;
                _leavingSlot.leaveSnap = _leavingSlot.chars.map((c) => ({
                    pct: Math.max(0, c.lastPct),
                    lift: Math.max(0, c.lastLift),
                }));
                _activeSlot = null;
            }
            const targetSlot = slots[0] === _leavingSlot ? slots[1] : slots[0];
            _detachSlot(targetSlot);
            const ok = _bakeLine(targetSlot, lineEl, lineIdx, words, highlights, getTiming, playbackT, nowTs, opts);
            if (!ok) return false;
            _activeSlot = targetSlot;
        } else if (_activeSlot.styleEpoch !== _globalStyleEpoch) {
            /* 仅当外部样式/字号/主题/尺寸版本号变更时重烘焙，热路径零 getComputedStyle / 零 offsetWidth 强排 */
            const ok = _bakeLine(_activeSlot, lineEl, lineIdx, words, highlights, getTiming, playbackT, nowTs, opts);
            if (!ok) { _detachSlot(_activeSlot); _activeSlot = null; return false; }
        }

        _drawSlotFrame(_activeSlot, playbackT, nowTs, 0);
        stepLeavingLineSprite(nowTs);
        return true;
    } catch (e) {
        logCatch('activeLineSprite', e);
        return false;
    }
}

export function stepLeavingLineSprite(nowTs) {
    if (!_leavingSlot || !_leavingSlot.leaving) return false;
    const elapsed = nowTs - _leavingSlot.leaveStartTs;
    const maxDur = _leavingSlot.isFlyin ? 480 : LEAVE_DUR_MS;
    if (elapsed >= maxDur) {
        _detachSlot(_leavingSlot);
        _leavingSlot = null;
        return false;
    }
    if (_leavingSlot.isFlyin) return true;
    const factor = easeOutQuintLike(Math.max(0, Math.min(1, elapsed / maxDur)));
    _drawSlotFrame(_leavingSlot, _leavingSlot.lastTimeMs, nowTs, factor);
    return true;
}
