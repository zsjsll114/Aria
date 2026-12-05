/* ============================================================
 * core/progressPreview.js — 播放进度条悬停时间预览与百分比计算
 *
 * 为主进度条 (#progressTrack) 与底部浮层进度条 (#bottomProgressTrack)
 * 提供统一的坐标归一化、边界夹紧与轻量时间戳浮层，避免两处重复实现。
 * ============================================================ */
import { formatTime } from '../utils/formatters.js';

/**
 * 将指针横坐标映射为进度条 [0, 1] 比例。
 * @param {number} clientX
 * @param {{ left: number, width: number } | null | undefined} rect
 * @returns {number}
 */
export function calcProgressPercent(clientX, rect) {
    if (!rect || !Number.isFinite(rect.width) || rect.width <= 0 || !Number.isFinite(clientX)) {
        return 0;
    }
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
}

/**
 * 根据指针位置与总时长（ms）计算目标时间点（ms）。
 * @param {number} clientX
 * @param {{ left: number, width: number } | null | undefined} rect
 * @param {number} durationMs
 * @returns {number}
 */
export function calcPreviewTimestampMs(clientX, rect, durationMs) {
    if (!Number.isFinite(durationMs) || durationMs <= 0) return 0;
    return calcProgressPercent(clientX, rect) * durationMs;
}

/**
 * 计算悬浮提示在视口内的安全水平坐标，避免靠近左右边缘时被裁剪。
 * @param {number} clientX
 * @param {number} viewportWidth
 * @param {number} [margin=32]
 * @returns {number}
 */
export function calcTooltipLeft(clientX, viewportWidth, margin = 32) {
    const x = Number.isFinite(clientX) ? clientX : 0;
    if (!Number.isFinite(viewportWidth) || viewportWidth <= margin * 2) return x;
    return Math.min(viewportWidth - margin, Math.max(margin, x));
}

/**
 * 根据目标时间（ms）二分查找对应歌词行并截断为紧凑预览文案（零分配、O(log N)）。
 * @param {Array<{ time?: number, text?: string }> | null | undefined} lyricsList
 * @param {number} targetMs
 * @param {number} [maxChars=24]
 * @returns {string}
 */
export function findLyricSnippetAtMs(lyricsList, targetMs, maxChars = 24) {
    if (!Array.isArray(lyricsList) || lyricsList.length === 0 || !Number.isFinite(targetMs)) {
        return '';
    }
    let lo = 0;
    let hi = lyricsList.length - 1;
    let hit = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const item = lyricsList[mid];
        const t = item && Number.isFinite(item.time) ? Number(item.time) : NaN;
        if (!Number.isFinite(t)) {
            hi = mid - 1;
            continue;
        }
        if (t <= targetMs) {
            hit = mid;
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    /* 若当前命中为空白间奏行，向前最多回溯 1 行找相邻正文；避免把很早的歌词误贴到前奏上 */
    if (hit < 0) return '';
    const hitItem = lyricsList[hit];
    let raw = String((hitItem && hitItem.text) || '').replace(/\s+/g, ' ').trim();
    if (!raw && hit > 0) {
        const prev = lyricsList[hit - 1];
        const prevTime = prev && Number.isFinite(prev.time) ? Number(prev.time) : -Infinity;
        if (targetMs - prevTime <= 6000) {
            raw = String((prev && prev.text) || '').replace(/\s+/g, ' ').trim();
        }
    }
    if (!raw) return '';
    const limit = Number.isFinite(maxChars) && maxChars >= 6 ? Math.floor(maxChars) : 24;
    return raw.length > limit ? `${raw.slice(0, limit - 1)}…` : raw;
}

/** @type {HTMLElement | null} */
let _progressTip = null;
/** @type {HTMLElement | null} */
let _progressTipTime = null;
/** @type {HTMLElement | null} */
let _progressTipLyric = null;
/** @type {HTMLElement | null} */
let _activeHoverTrack = null;
/** @type {WeakMap<HTMLElement, DOMRect>} */
const _trackRectCache = new WeakMap();

function getLyricsPool() {
    try {
        const g = /** @type {any} */ (globalThis);
        return Array.isArray(g.lyrics) ? g.lyrics : null;
    } catch {
        return null;
    }
}

function ensureProgressTip() {
    if (typeof document === 'undefined' || !document.body) return null;
    if (_progressTip && document.body.contains(_progressTip)) return _progressTip;
    const tip = document.createElement('div');
    tip.id = 'progressTimeTip';
    tip.className = 'aria-progress-tip';
    tip.setAttribute('role', 'status');
    tip.setAttribute('aria-hidden', 'true');
    const timeSpan = document.createElement('span');
    timeSpan.className = 'aria-progress-tip-time';
    const lyricSpan = document.createElement('span');
    lyricSpan.className = 'aria-progress-tip-lyric';
    tip.appendChild(timeSpan);
    tip.appendChild(lyricSpan);
    document.body.appendChild(tip);
    _progressTip = tip;
    _progressTipTime = timeSpan;
    _progressTipLyric = lyricSpan;
    return tip;
}

/**
 * 在指定进度条上方显示目标时间与对应歌词预览。
 * @param {HTMLElement | null} trackEl
 * @param {number} clientX
 * @param {number} durationMs
 * @param {{ lyrics?: Array<{ time?: number, text?: string }> | null, rect?: DOMRect | null }} [opts]
 */
export function showProgressTimeTip(trackEl, clientX, durationMs, opts) {
    if (!trackEl || !Number.isFinite(durationMs) || durationMs <= 0 || !Number.isFinite(clientX)) {
        hideProgressTimeTip();
        return;
    }
    const tip = ensureProgressTip();
    if (!tip) return;
    const rect = (opts && opts.rect) || _trackRectCache.get(trackEl) || trackEl.getBoundingClientRect();
    if (!rect || rect.width <= 0) {
        hideProgressTimeTip();
        return;
    }
    const targetMs = calcPreviewTimestampMs(clientX, rect, durationMs);
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1920;
    const timeText = formatTime(targetMs);
    const lyrPool = (opts && opts.lyrics !== undefined) ? opts.lyrics : getLyricsPool();
    const snippet = findLyricSnippetAtMs(lyrPool, targetMs, 22);
    if (_progressTipTime && _progressTipTime.textContent !== timeText) {
        _progressTipTime.textContent = timeText;
    }
    if (_progressTipLyric) {
        if (_progressTipLyric.textContent !== snippet) {
            _progressTipLyric.textContent = snippet;
        }
        tip.classList.toggle('has-lyric', Boolean(snippet));
    }
    const margin = snippet ? Math.min(140, Math.round(vw * 0.28)) : 36;
    const left = calcTooltipLeft(clientX, vw, margin);
    tip.style.left = `${left}px`;
    tip.style.top = `${Math.max(30, rect.top - 10)}px`;
    tip.classList.add('visible');
}

/** 隐藏进度时间预览浮层。 */
export function hideProgressTimeTip() {
    _activeHoverTrack = null;
    if (_progressTip) {
        _progressTip.classList.remove('visible');
    }
}

/**
 * 为进度条绑定鼠标悬停时间与歌词预览（进入时缓存轨道几何，零每像素回流）。
 * @param {HTMLElement | null | undefined} trackEl
 * @param {() => number} getDurationMs
 * @param {() => boolean} [shouldSuppress]
 */
export function bindProgressHoverTip(trackEl, getDurationMs, shouldSuppress) {
    if (!trackEl || typeof trackEl.addEventListener !== 'function') return;
    trackEl.addEventListener('mouseenter', () => {
        try { _trackRectCache.set(trackEl, trackEl.getBoundingClientRect()); } catch { /* ignore */ }
    }, { passive: true });
    trackEl.addEventListener('mousemove', (e) => {
        if (shouldSuppress && shouldSuppress()) {
            hideProgressTimeTip();
            return;
        }
        const dur = Number(getDurationMs ? getDurationMs() : 0);
        if (!Number.isFinite(dur) || dur <= 0) {
            hideProgressTimeTip();
            return;
        }
        _activeHoverTrack = trackEl;
        const cached = _trackRectCache.get(trackEl);
        showProgressTimeTip(trackEl, e.clientX, dur, { rect: cached || null });
    }, { passive: true });
    trackEl.addEventListener('mouseleave', () => {
        _trackRectCache.delete(trackEl);
        if (_activeHoverTrack === trackEl) hideProgressTimeTip();
    }, { passive: true });
}
