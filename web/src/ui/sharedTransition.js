/* ============================================================
 * ui/sharedTransition.js — 轻量丝滑共享元素 FLIP 过渡引擎
 *
 * 设计原则（「不要太突兀」+ 纯合成器 60fps）：
 *   1. 不改动真实文档流：仅生成一枚一次性 fixed 浮层替身，从起点平滑滑移
 *      缩放到终点，随后立即销毁，绝不干扰布局与滚动容器裁切。
 *   2. 严格安全阈值：过期(>650ms) / 过小(<24px) / 屏外 / 位移极小 /
 *      长宽比相差悬殊(>1.9x) 时自动静默跳过，宁缺毋滥。
 *   3. 纯 CSS transition（非 WAAPI），后台窗口也不会冻结残留替身；
 *      固定 setTimeout 兜底清理，零 DOM 泄漏。
 *   4. 降级模式（perf-low / perf-minimal / is-software-renderer /
 *      aria-reduced-motion / prefers-reduced-motion）自动跳过。
 * ============================================================ */

const TTL_MS = 650;
const MIN_SIZE = 24;
const MAX_ASPECT_RATIO = 1.9;
const MIN_DIST_PX = 10;
const MIN_DELTA_PX = 8;
const EASING = 'cubic-bezier(0.2, 0.9, 0.3, 1)';
const GHOST_Z = 100050;

/**
 * @typedef {{
 *   left: number,
 *   top: number,
 *   width: number,
 *   height: number,
 *   radius: string,
 *   src: string,
 *   bg: string,
 *   bgImage: string,
 *   at: number,
 * }} SharedSnap
 */

/** @type {Map<string, SharedSnap>} */
const _snaps = new Map();
/** @type {HTMLElement | null} */
let _activeGhost = null;
let _activeTimer = 0;

export function shouldSkipSharedTransition() {
    if (typeof document === 'undefined' || typeof window === 'undefined') return true;
    try {
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return true;
    } catch { /* ignore */ }
    const html = document.documentElement;
    const body = document.body;
    if (html && (html.classList.contains('is-software-renderer') || html.classList.contains('aria-reduced-motion'))) return true;
    if (body && (body.classList.contains('perf-low') || body.classList.contains('perf-minimal'))) return true;
    return false;
}

function clearGhost() {
    if (_activeTimer) {
        clearTimeout(_activeTimer);
        _activeTimer = 0;
    }
    if (_activeGhost) {
        _activeGhost.remove();
        _activeGhost = null;
    }
}

/** @param {DOMRect} r */
function isRectOnScreen(r) {
    if (!r || r.width < MIN_SIZE || r.height < MIN_SIZE) return false;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    return r.right > 0 && r.bottom > 0 && r.left < vw && r.top < vh;
}

/**
 * 计算平滑过渡的时长：短距更轻快、长距略舒展，始终克制在 260–340ms。
 * @param {number} dist
 */
export function computeSharedDuration(dist) {
    const raw = 210 + Math.min(60, Math.max(0, dist) * 0.1);
    return Math.round(raw);
}

/**
 * 提取元素视觉快照（兼容 <img>、背景图以及内含 .pl-art-img / <img> 的封面容器）。
 * @param {Element | null} el
 */
function readVisual(el) {
    if (!el || typeof window === 'undefined') return { src: '', bg: '', bgImage: '', radius: '12px' };
    const cs = window.getComputedStyle(el);
    let src = '';
    if (el instanceof HTMLImageElement) {
        src = el.currentSrc || el.getAttribute('src') || '';
    } else {
        const img = el.querySelector('img.pl-art-img, img.hp-card-cover, img.a4-media-cover, img.a4-artist-avatar, img');
        if (img instanceof HTMLImageElement) {
            const style = window.getComputedStyle(img);
            if (style.display !== 'none' && style.visibility !== 'hidden') {
                src = img.currentSrc || img.getAttribute('src') || '';
            }
        }
    }
    /* 跳过占位 1x1 透明 gif */
    if (/^data:image\/gif;base64,R0lGODlhAQAB/i.test(src)) src = '';
    const fb = el.querySelector?.('.pl-art-fallback');
    const fbCs = fb ? window.getComputedStyle(fb) : null;
    return {
        src,
        bg: (fbCs && fbCs.backgroundColor) || cs.backgroundColor || 'rgba(255,255,255,0.06)',
        bgImage: (fbCs && fbCs.backgroundImage !== 'none') ? fbCs.backgroundImage : (cs.backgroundImage !== 'none' ? cs.backgroundImage : ''),
        radius: cs.borderRadius || '12px',
    };
}

/**
 * 在跳转前采集起点元素位置与视觉。
 * @param {string} key
 * @param {Element | null | undefined} el
 * @param {{ src?: string }} [opts]
 * @returns {boolean}
 */
export function captureShared(key, el, opts = {}) {
    if (!key || !el || shouldSkipSharedTransition()) return false;
    const rect = el.getBoundingClientRect();
    if (!isRectOnScreen(rect)) return false;
    const vis = readVisual(el);
    _snaps.set(key, {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
        radius: vis.radius,
        src: (opts && opts.src) || vis.src,
        bg: vis.bg,
        bgImage: vis.bgImage,
        at: Date.now(),
    });
    return true;
}

/**
 * 在目标页面渲染完成后执行 FLIP 共享元素过渡。
 * @param {string} key
 * @param {HTMLElement | null | undefined} targetEl
 * @param {{ duration?: number }} [opts]
 * @returns {boolean}
 */
export function playShared(key, targetEl, opts = {}) {
    const snap = _snaps.get(key);
    _snaps.delete(key);
    if (!snap || !targetEl || shouldSkipSharedTransition()) return false;
    if (Date.now() - snap.at > TTL_MS) return false;

    const end = targetEl.getBoundingClientRect();
    if (!isRectOnScreen(end)) return false;

    const dx = snap.left - end.left;
    const dy = snap.top - end.top;
    const sx = snap.width / end.width;
    const sy = snap.height / end.height;
    const dist = Math.hypot(dx, dy);
    const sizeDelta = Math.max(Math.abs(snap.width - end.width), Math.abs(snap.height - end.height));
    if (dist < MIN_DIST_PX && sizeDelta < MIN_DELTA_PX) return false;

    const arStart = snap.width / snap.height;
    const arEnd = end.width / end.height;
    if (Math.max(arStart / arEnd, arEnd / arStart) > MAX_ASPECT_RATIO) return false;

    const endCs = window.getComputedStyle(targetEl);
    const endRadius = endCs.borderRadius || snap.radius;
    const dur = (opts && opts.duration) || computeSharedDuration(dist);

    clearGhost();

    const ghost = document.createElement('div');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.className = 'aria-shared-ghost';
    ghost.style.position = 'fixed';
    ghost.style.left = `${end.left}px`;
    ghost.style.top = `${end.top}px`;
    ghost.style.width = `${end.width}px`;
    ghost.style.height = `${end.height}px`;
    ghost.style.borderRadius = snap.radius;
    ghost.style.overflow = 'hidden';
    ghost.style.pointerEvents = 'none';
    ghost.style.zIndex = String(GHOST_Z);
    ghost.style.transformOrigin = '0 0';
    ghost.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
    ghost.style.backgroundColor = snap.bg;
    if (snap.bgImage) ghost.style.backgroundImage = snap.bgImage;
    ghost.style.boxShadow = '0 14px 36px rgba(0, 0, 0, 0.34)';
    ghost.style.opacity = '0.98';
    ghost.style.willChange = 'transform, opacity, border-radius';

    if (snap.src) {
        const gImg = document.createElement('img');
        gImg.alt = '';
        gImg.draggable = false;
        gImg.src = snap.src;
        gImg.setAttribute('data-no-ink', '1');
        gImg.style.width = '100%';
        gImg.style.height = '100%';
        gImg.style.objectFit = 'cover';
        gImg.style.display = 'block';
        ghost.appendChild(gImg);
    }

    const prevTargetOpacity = targetEl.style.opacity;
    const prevTargetTransition = targetEl.style.transition;
    targetEl.style.opacity = '0.55';
    targetEl.style.transition = 'none';

    document.body.appendChild(ghost);
    _activeGhost = ghost;

    const cleanup = () => {
        if (_activeGhost === ghost) clearGhost();
        if (targetEl.isConnected) {
            targetEl.style.opacity = prevTargetOpacity;
            targetEl.style.transition = prevTargetTransition;
        }
    };

    requestAnimationFrame(() => {
        if (_activeGhost !== ghost) return;
        requestAnimationFrame(() => {
            if (_activeGhost !== ghost) return;
            ghost.style.transition = `transform ${dur}ms ${EASING}, border-radius ${dur}ms ${EASING}, opacity ${Math.round(dur * 0.3)}ms ease-out ${Math.round(dur * 0.65)}ms`;
            ghost.style.transform = 'translate3d(0, 0, 0) scale(1, 1)';
            ghost.style.borderRadius = endRadius;
            ghost.style.opacity = '0';

            /* 终点元素柔和补齐亮度，不再先掏空成白/灰洞 */
            targetEl.style.transition = `opacity ${Math.round(dur * 0.4)}ms ease-out ${Math.round(dur * 0.2)}ms`;
            targetEl.style.opacity = prevTargetOpacity || '1';
        });
    });

    _activeTimer = window.setTimeout(cleanup, dur + 70);
    return true;
}

/** @param {string} [key] */
export function clearShared(key) {
    if (key) _snaps.delete(key);
    else _snaps.clear();
}

export const sharedTransition = {
    capture: captureShared,
    play: playShared,
    clear: clearShared,
    computeDuration: computeSharedDuration,
    shouldSkip: shouldSkipSharedTransition,
};

if (typeof globalThis !== 'undefined' && globalThis.Aria) {
    globalThis.Aria.sharedTransition = sharedTransition;
}
