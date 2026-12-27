/* ============================================================
 * 57-wordcloud-camera.js — 由 src/app.js 拆分自动生成（split_app.js）
 * 来源区间: 原第 1060-1384 行 | 单元数: 3
 * 参照源 web/src/app.js 已删除（拆分完成，勿按旧行号定位）；仅改分片
 * ============================================================ */
import { LYRICS_VIRTUAL_SCROLL } from '../config/constants.js';
import { ensureLineWords, updateLineBlur, updateVirtualLyricsRender } from './20-lyrics-render.js';
import { detachLineSprite, releaseAllSprites, stepLeavingLineSprite, updateActiveLineSprite } from '../core/activeLineSprite.js';
import { playerContainer } from './40-playback-state.js';
import { cloudLens, frameCloudAxis } from '../core/wordCloudLayout.js';
import { wcLerpToDuration } from './55-wc-tuning.js';
import { flyinAutoScaleFont, updateFlyinTranslation } from './56-playback-misc.js';
import { updateMobileLyricPreview } from './60-mobile-dual-page.js';
/* ★ 帧时埋点（todos #21）：本分片的常驻弹簧 rAF 是「默认/歌词模式滚动」的唯一驱动，
   卡不卡只有设备自己知道（约束 12：开发机测不出软件光栅化的代价）。
   埋点每帧一次 Map.get + 几次数值运算，无分配、不读 DOM。 */
import { frame as probeFrame, registerLoop } from '../core/frameProbe.js';
import { logCatch } from '../services/log.js';

/* ★ 摄像机统一写入入口：平移 + 缩放走纯 GPU 合成器层（零每帧 zoom 重排、零冗余 DOM 查询） */
let _wcZoomRef = null;
let _wcLastPosWritten = '';
let _wcLastScaleWritten = -1;
let _wcViewW = 0;
let _wcViewH = 0;
let _wcResizeObs = null;

function _wcSyncViewportSize(container) {
    if (!container) return;
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w >= 40 && h >= 40) {
        _wcViewW = w;
        _wcViewH = h;
    }
    if (!_wcResizeObs && typeof ResizeObserver !== 'undefined') {
        try {
            _wcResizeObs = new ResizeObserver((entries) => {
                for (let i = 0; i < entries.length; i++) {
                    const cr = entries[i].contentRect;
                    if (cr && cr.width >= 40 && cr.height >= 40) {
                        _wcViewW = cr.width;
                        _wcViewH = cr.height;
                    }
                }
            });
            _wcResizeObs.observe(container);
        } catch {
            /* ResizeObserver 不可用时退回惰性读取 */
        }
    }
}

globalThis.__wcSetCam = function (x, y, s, settled) {
    if (!wcScrollRef || !wcScrollRef.isConnected) {
        wcScrollRef = typeof document !== 'undefined' ? document.getElementById('lyricsScroll') : null;
        _wcZoomRef = null;
        _wcLastPosWritten = '';
        _wcLastScaleWritten = -1;
    }
    const sc = wcScrollRef;
    if (!sc) return;
    const posKey = `${x.toFixed(2)},${y.toFixed(2)}`;
    if (posKey !== _wcLastPosWritten) {
        _wcLastPosWritten = posKey;
        sc.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
    }
    if (!_wcZoomRef || !_wcZoomRef.isConnected) {
        _wcZoomRef = sc.querySelector('#wcZoom');
        _wcLastScaleWritten = -1;
    }
    const z = _wcZoomRef;
    if (!z) return;
    if (typeof settled === 'boolean') globalThis.__wcCamSettled = settled;
    if (Math.abs(s - _wcLastScaleWritten) >= 0.0002) {
        _wcLastScaleWritten = s;
        z.style.transform = `scale(${s.toFixed(4)})`;
    }
};

/* ★ 临界阻尼弹簧相机状态（C1 速度连续，消除逐字重启补间导致的顿挫与急刹） */
const wcSpring = {
    vx: 0,
    vy: 0,
    vs: 0,
    targetX: null,
    targetY: null,
    targetS: null,
    omega: 9.5,
    lastTs: 0,
    rafId: 0,
    manualMode: false,
    dragPending: false,
    dragX: 0,
    dragY: 0,
};

function _wcStopManualRaf() {
    if (wcSpring.rafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(wcSpring.rafId);
    }
    wcSpring.rafId = 0;
}

function _wcStepSpringAxis(cur, target, vel, omega, dt) {
    const d = cur - target;
    const e = Math.exp(-omega * dt);
    const b = vel + omega * d;
    return [
        target + (d + b * dt) * e,
        (vel - omega * b * dt) * e,
    ];
}

/* ★ 切回前台时对齐物理状态：防止后台久停后纵波跨 30 行暴走或词云旧补间瞬移 */
function snapLyricsWaveOnResume() {
    if (wave && wave.inited && activeLineIndex >= 0 && wave.nodes[activeLineIndex]) {
        wave.activeIndex = activeLineIndex;
        wave.browse = 0;
        wave.updateTargetLayout();
        for (let i = 0; i < wave.nodes.length; i++) {
            const nd = wave.nodes[i];
            nd.y = nd.targetY;
            nd.vy = 0;
            nd.lastY = -99999;
        }
    }
    _wcStopManualRaf();
    wcTween = null;
    wcSpring.vx = 0;
    wcSpring.vy = 0;
    wcSpring.vs = 0;
    wcSpring.lastTs = 0;
    wcSpring.manualMode = false;
    wcLastTransform = '';
    _wcLastPosWritten = '';
    _wcLastScaleWritten = -1;
}

let wcSettleAt = 0;
let wcLastFocusLine = -1;
let wcFlight = null;
let wcLastDepthLine = -1;
let _wcLastCullX = -99999;
let _wcLastCullY = -99999;
let _wcLastCullS = -1;
let _wcLastCullLine = -1;

/* ★ 词云视口裁剪（画布坐标 O(N) 标量比较，零回流）：
   仅让视口 + 360px 预加载边距内的 ~10~15 行参与 GPU 模糊合成，隐藏远端离屏行 */
function cullWordcloudLines(camX, camY, camS, viewW, viewH, force = false) {
    if (!wordcloudLayoutDone || !lineElements.length || camS <= 0) return;
    if (!force &&
        Math.abs(camX - _wcLastCullX) < 48 &&
        Math.abs(camY - _wcLastCullY) < 48 &&
        Math.abs(camS - _wcLastCullS) < 0.04 &&
        activeLineIndex === _wcLastCullLine) {
        return;
    }
    _wcLastCullX = camX;
    _wcLastCullY = camY;
    _wcLastCullS = camS;
    _wcLastCullLine = activeLineIndex;

    const pad = 360;
    const minX = (-camX - pad) / camS;
    const maxX = (viewW - camX + pad) / camS;
    const minY = (-camY - pad) / camS;
    const maxY = (viewH - camY + pad) / camS;
    for (let i = 0; i < lineElements.length; i++) {
        const el = lineElements[i];
        if (!el) continue;
        const box = el._wcBox;
        if (!box) continue;
        const keep = Math.abs(i - activeLineIndex) <= 2 ||
            (box.x + box.w >= minX && box.x <= maxX && box.y + box.h >= minY && box.y <= maxY);
        const want = keep ? '' : 'hidden';
        if (el.style.visibility !== want) el.style.visibility = want;
    }
}

/* ============================================================
 * ★ 默认/歌词模式：AM 风格弹性滚动 + 间奏三点（Apple Music / AMLL 思路）
 *  - 滚动：容器整体 translate 弹簧物理（Scratch 参考实现「弹性+阻尼」逐帧模型）。
 *    v = v * 阻尼 + (target - y) * 弹性；y += v；60fps 子步长积分。
 *    滚轮弹性 0.5（近 1:1 跟手、轻微回弹），自动滚动弹性随行间隔动态调整。
 *  - 三点：当前行唱完(逐字末词 end) 与下一行之间空隙 ≥1.5s 时，在行间浮现
 *    三个小点（Expo 入场→正弦呼吸+逐点点亮→Back 回弹出场）；
 *    「推挤下方行」用 gapSpring 弹簧驱动当前行 margin-bottom：出现时非线性撑开、
 *    消失时非线性收回。暂停时不隐藏/删除三点（三点只随行/间隙窗口变化）。
 * ============================================================ */
let lyricsSpring = { y: 0, v: 0, target: null, needSnap: true };
/* 自动滚动主弹簧参数：弹性随行间隔调整（间隔小→弹性大、快速到位；间隔大→弹性小、缓慢跟进）。
   damping=0.4 保留系数 → 约 1% 过冲、自然顺滑。 */
let lyricsSpringNormal = { elasticity: 0.18, damping: 0.4 };
let lyricsGapDotEl = null;
let lyricsGapDotDots = null;
let lyricsGapState = { active: false, t0: 0, dur: 0, lineKey: -1 };
let lyricsFxLoopOn = false;
let prevUserScrolling = false;

/* ============ 三点撑开行距弹簧（非线性推挤） ============ */
let lyricsGapPush = { y: 0, v: 0, target: 0 }; /* 撑开的额外行距（驱动间距场/旧margin-bottom） */
const LYRICS_GAP_SPRING = { elasticity: 0.45, damping: 0.60 };
const LYRICS_GAP_HEIGHT = 28;     /* 三点占据的额外行距（px） */
const LYRICS_GAP_DOT_SIZE = 13;   /* 点直径（px，比原来 10px 大） */
const LYRICS_GAP_DOT_GAP = 11;    /* 点间距（px） */

/* ============ Apple Music（AMLL）耦合缓动阶梯弹簧 ============
   默认/歌词模式专用：
   - 锚点：视口偏上约 28%（竖屏/高视口约 22%），上方留 1 行模糊已唱句、下方展开 4~5 行即将演唱句；
   - 切行：顶部激活行与已唱行 0ms 立即启动，下方各行按 ~48ms/行 自上而下阶梯滞后，
     自然拉大行间呼吸缝隙后再柔和合拢（临界阻尼解析解，零果冻回弹、60~300Hz 恒定顺滑）；
   - 形态：激活行 1.0，非激活行几乎不缩（最低 0.97），层级由景深模糊 + 透明度阶梯呈现。 */
const WAVE_CONFIG = {
    padBase: 12,      /* 行块间基础呼吸空白（px，配合紧凑 .line 内边距 1:1 贴合 AM ~1.25H 行距） */
    padActive: 16,    /* 激活行上下扩展空白（px，~1.38H 呼吸感） */
    padDecay: 0.72,   /* 间距场沿距离衰减系数 */
    staggerDown: 0.048, /* 向下顺延切行每行滞后（s）—— AM 标志性 45~55ms 瀑布延迟 */
    staggerDownMax: 0.36,
    staggerUp: 0.042,   /* 向上回跳每行滞后（s） */
    staggerUpMax: 0.30,
    omegaActive: 9.2,   /* 激活行临界阻尼角频率（~330ms 收敛 96%，零过冲） */
    omegaStep: 0.32,    /* 远端行略柔，尾部收敛在 ~650-700ms */
    omegaMin: 7.0,
    omegaBrowse: 16.0,  /* 滚轮跟手响应 */
    omegaReturn: 8.5,   /* 松手后回中 */
    visWindow: 60     /* 可见渲染窗口（中心 ± 行数，足够覆盖整个大屏视口） */
};

function _getWaveModeKey() {
    if (typeof currentViewMode === 'string' && (currentViewMode === 'lyrics' || currentViewMode === 'cover')) {
        return currentViewMode;
    }
    return (playerContainer && playerContainer.classList && playerContainer.classList.contains('view-lyrics')) ? 'lyrics' : 'cover';
}

function _clampWaveNum(v, lo, hi, fallback) {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(lo, Math.min(hi, n));
}

function readWaveParams() {
    const modeKey = _getWaveModeKey();
    const ms = (typeof appSettings !== 'undefined' && appSettings && appSettings.modeSettings && appSettings.modeSettings[modeKey]) || null;
    const padBase = _clampWaveNum(ms && ms.lyricLineGap, 0, 36, WAVE_CONFIG.padBase);
    const padActive = padBase + 4;
    const staggerMs = _clampWaveNum(ms && ms.lyricStaggerMs, 0, 120, Math.round(WAVE_CONFIG.staggerDown * 1000));
    const staggerDown = staggerMs * 0.001;
    const staggerDownMax = staggerDown === 0 ? 0 : Math.max(0.18, staggerDown * 7.5);
    const staggerUp = staggerDown * 0.875;
    const staggerUpMax = staggerUp === 0 ? 0 : Math.max(0.15, staggerUp * 7.14);
    const omegaActive = _clampWaveNum(ms && ms.lyricSpringSpeed, 4, 16, WAVE_CONFIG.omegaActive);
    const omegaMin = Math.max(3.2, omegaActive - 2.2);
    const omegaReturn = Math.max(4.0, omegaActive - 0.7);
    const focusPos = _clampWaveNum(ms && ms.lyricFocusPos, 15, 60, 28);
    return {
        modeKey,
        padBase,
        padActive,
        padDecay: WAVE_CONFIG.padDecay,
        staggerDown,
        staggerDownMax,
        staggerUp,
        staggerUpMax,
        omegaActive,
        omegaStep: WAVE_CONFIG.omegaStep,
        omegaMin,
        omegaBrowse: WAVE_CONFIG.omegaBrowse,
        omegaReturn,
        focusRatio: focusPos * 0.01
    };
}
const _LYRICS_LINE_TRANS_PROP = 'border-radius,background-color'; /* 已由 CSS 接管，仅留清理兼容 */
let _spriteSuspendedForScroll = false;
let wave = null;      /* WaveLyricSystem 单例 */
let _waveInited = false;
let waveCleaned = true;

/* ============ 距离阶梯弹性波（CSS Stagger + 弹性贝塞尔回弹，备用） ============
   物理引擎接管的模式下不再使用；保留实现以防回退容器模式时复用。 */
const LYRICS_RIPPLE = {
    delayPerLine: 20,                       /* 每行延迟（ms）：18~25 为舒适波浪频率 */
    delayMax: 140,                          /* 封顶延迟，避免远处脱节 */
    dragDist: 5,                            /* 受牵动影响半径（行数） */
    drag: 1.8,                              /* 单行最大牵引位移（px） */
    dur: 680,                               /* 回弹时长（ms） */
    bezier: 'cubic-bezier(.25,1.4,.5,1)'    /* 苹果弹性曲线：第二值>1 带轻微 overshoot */
};
let rippleLines = [];                       /* 已注入 inline 过渡/偏移的行元素 */
let rippleCleanTimer = null;

function _pulseLyricsRipple(centerIdx) {
    if (!amNormalLyricsMode() || !lineElements.length) return;
    cleanupLyricsRipple();   /* 上一波先清干净，避免过渡叠加 */
    const { delayPerLine, delayMax, dragDist, drag, dur, bezier } = LYRICS_RIPPLE;
    const from = Math.max(0, centerIdx - dragDist);
    const to = Math.min(lineElements.length - 1, centerIdx + dragDist);
    const touched = [];
    for (let i = from; i <= to; i++) {
        const el = lineElements[i];
        if (!el) continue;
        const dist = Math.abs(i - centerIdx);
        const delay = Math.min(dist * delayPerLine, delayMax);
        const tension = dragDist - dist > 0 ? (dragDist - dist) * drag : 0; /* 近大远小，中心为 0 */
        /* 覆盖行级 transform 过渡：带延迟阶梯 + 弹性贝塞尔（保留 opacity/filter 原有淡入） */
        el.style.transition = `opacity .35s ease, filter .35s ease, border-radius .25s ease, background-color .25s ease, transform ${dur}ms ${bezier} ${delay.toFixed(0)}ms`;
        el.style.transform = tension ? `translateY(${tension.toFixed(2)}px)` : '';
        touched.push(el);
    }
    if (!touched.length) return;
    rippleLines = touched;
    /* 双 rAF 确保「带偏移帧」先被渲染，再归零让贝塞尔回弹 */
    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            for (const el of touched) el.style.transform = '';
        });
    });
    /* 动画结束清 inline（恢复 .line 默认过渡），不干扰之后滚轮浏览手感 */
    rippleCleanTimer = setTimeout(() => { cleanupLyricsRipple(); }, dur + delayMax + 120);
}

function cleanupLyricsRipple() {
    if (rippleCleanTimer) { clearTimeout(rippleCleanTimer); rippleCleanTimer = null; }
    for (const el of rippleLines) {
        if (!el) continue;
        el.style.transition = '';
        el.style.transform = '';
    }
    rippleLines = [];
}

/* ============================================================
 * WaveLyricSystem —— 耦合弹簧纵波物理引擎（默认/歌词模式专用）
 *  - 行绝对定位（top:0），节点 = {y(中心), vy, h, scale, opacity}
 *  - updateTargetLayout：以激活行为锚钉在视口中心，间距场
 *    由活跃空白向两侧按指数衰减（呼吸空间 + 紧密远端）
 *  - step：锚点回复 + 相邻耦合（纵波源泉）+ 阻尼 → 半隐式欧拉
 *  - setActive：切换锚点并注入临近行的初速度冲量（点燃波）
 *  - browse：滚轮浏览整体平移视口，松手后（响应切行）回中
 *  - 动态形态：scale/opacity 逐帧平滑插值，对齐原点自适应
 *  - 只写可见窗口 ±visWindow 行的 DOM，其余 visibility:hidden
 * ============================================================ */
class WaveLyricSystem {
    constructor() {
        this.nodes = [];
        this.activeIndex = -1;
        this.browse = 0;        /* 滚轮浏览视口偏移（px，向下为正） */
        this.inited = false;
        this._remeasureTick = 0; /* 行高节流重测计数 */
        this._lastUserScrolling = null; /* 滚轮浏览标志上一帧值（用于 lastOpacity 补写，见 step） */
        this._layoutDirty = true;
        this._lastGapPushY = 0;
        this._lastViewH = 0;
        this._lastModeKey = '';
        this._lastPadBase = -1;
        this._lastFocusRatio = -1;
        this._settledFrames = 0;
        this._switchAtMs = 0;
    }

    /* ★ 行高重测：绝对定位物理模式下，若行因窗口变窄/字号变化/翻译开关等
       换行变高，旧 nd.h 会让 translateY 锚点与行距 gap 失真 → 与上下行 DOM
       重叠。节流重读「可见行」的真实 clientHeight（纯读不写，单次 reflow）。 */
    remeasureVisible() {
        if (!this.inited) return;
        const nodes = this.nodes;
        const lo = Math.max(0, this._from || 0);
        const hi = Math.min(nodes.length - 1, this._to >= lo ? this._to : nodes.length - 1);
        let changed = false;
        for (let i = lo; i <= hi; i++) {
            const nd = nodes[i];
            if (!nd || !nd.el) continue;
            if (nd.el.dataset.virtual === 'true' || nd.el.style.visibility === 'hidden') continue;
            const h = nd.el.clientHeight || nd.h;
            if (h > 0 && h !== nd.h) { nd.h = h; changed = true; }
        }
        if (changed) {
            this._layoutDirty = true;
            this._settledFrames = 0;
        }
    }

    /* 从当前 lineElements 重建质点（歌词渲染完成/切歌时调用） */
    reset() {
        const els = lineElements;
        const n = els.length;
        cleanupLyricsTouchesFromLines(els);
        if (!n) { this.inited = false; this.nodes = []; this.activeIndex = -1; return; }
        let sumH = 0;
        const nodes = new Array(n);
        /* ★ 2026-10-05：这里原本自己算缩放原点并内联写到每一行上（判定是「非居中一律
           算左对齐」+「view-lyrics 一律算居中」），与 base.css、190 共三个写入者且判定
           冲突 —— 右对齐拿到左原点、歌词模式拿到居中原点。现由 tokens 层的
           --aria-lyric-origin 单点决定（见 190-settings-fontsize.js 的 applyHighlightColor），
           相机不再触碰 transform-origin。 */
        // 先按最终定位挂占位类，首帧仅物化视口内行（center-5..center+8），其余随滚入按需建词，切歌建树开销减半。
        const center = Math.max(0, Math.min(n - 1, activeLineIndex));
        const first = Math.max(0, center - 5);
        const last = Math.min(n - 1, center + 8);
        const eagerFirst = Math.max(first, center - 1);
        const eagerLast = Math.min(last, center + 2);
        for (let i = 0; i < n; i++) {
            const el = els[i];
            nodes[i] = {
                el,
                y: 0,
                vy: 0,
                targetY: 0,
                h: 0,
                scale: 0.98,
                opacity: 0.35,
                delaySec: 0,
                omega: WAVE_CONFIG.omegaActive,
                lastY: -99999,
                lastScale: -1,
                lastOpacity: -1
            };
            /* 物理矩阵定位由 base.css 预置；不再覆盖 transitionProperty，确保 CSS 悬停/滚动去模糊非线性动画正常生效 */
            if (el.style.transitionProperty) {
                el.style.transitionProperty = '';
            }
            if (i < first || i > last) {
                if (el.dataset.virtual !== 'true') {
                    el.classList.add('line-placeholder');
                    el.dataset.virtual = 'true';
                    el.style.visibility = 'hidden';
                }
            } else if (i >= eagerFirst && i <= eagerLast) {
                ensureLineWords(el);
            }
        }
        for (let i = first; i <= last; i++) {
            nodes[i].h = els[i].clientHeight || 40;
            sumH += nodes[i].h;
        }
        this.avgH = sumH / (last - first + 1);
        for (const node of nodes) if (!node.h) node.h = this.avgH;
        this._from = first;
        this._to = last;
        this._measurePending = false;
        this.nodes = nodes;
        this.inited = true;
        this.activeIndex = -1;
        this.browse = 0;
        this._layoutDirty = true;
        this._lastGapPushY = 0;
        this._lastViewH = 0;
        this._lastModeKey = '';
        this._lastPadBase = -1;
        this._lastFocusRatio = -1;
        this._settledFrames = 0;
        this._switchAtMs = 0;
    }

    viewCenterY() {
        return getLyricsViewHeight() * readWaveParams().focusRatio;
    }

    /* 非均匀间距场：激活行钉于视口纵向锚点，间距 = 行高半和 + 随距离柔和衰减的呼吸空白 */
    updateTargetLayout() {
        const n = this.nodes.length;
        const ctr = this.activeIndex;
        if (n === 0 || ctr < 0) return;
        const { modeKey, padBase, padActive, padDecay, focusRatio } = readWaveParams();
        const vh = getLyricsViewHeight();
        const rawCenter = vh * focusRatio;
        const minTopPad = Math.min(48, vh * 0.08);
        const center = Math.max(rawCenter, (this.nodes[ctr].h || 0) * 0.5 + minTopPad);
        this._lastViewH = vh;
        this._lastModeKey = modeKey;
        this._lastPadBase = padBase;
        this._lastFocusRatio = focusRatio;
        const gapAdd = (lyricsGapState.active && ctr === lyricsGapState.lineKey) ? lyricsGapPush.y : 0;
        this._lastGapPushY = gapAdd;
        this._layoutDirty = false;
        this.nodes[ctr].targetY = center;
        let prevY = center;
        for (let i = ctr - 1; i >= 0; i--) {
            const d = ctr - i;
            const pad = padBase + (padActive - padBase) * Math.exp(-d * padDecay);
            const gap = (this.nodes[i].h + this.nodes[i + 1].h) / 2 + pad;
            this.nodes[i].targetY = prevY - gap;
            prevY = this.nodes[i].targetY;
        }
        let nxtY = center;
        for (let i = ctr + 1; i < n; i++) {
            const d = i - ctr;
            const pad = padBase + (padActive - padBase) * Math.exp(-d * padDecay);
            /* ★ 三点撑开：激活行与下一行之间叠加歌词GapPush 的实时弹簧量（非线性推挤下方行） */
            const gap = (this.nodes[i].h + this.nodes[i - 1].h) / 2 + pad
                + (i - 1 === ctr ? gapAdd : 0);
            this.nodes[i].targetY = nxtY + gap;
            nxtY = this.nodes[i].targetY;
        }
    }

    /* 切换激活行：snap=瞬时对齐（seek/进模式），否则注入冲量发波 */
    setActive(index, snap) {
        if (!this.inited || index < 0 || index >= this.nodes.length) return;
        const prevIdx = this.activeIndex;
        if (prevIdx >= 0 && Math.abs(index - prevIdx) > 11) snap = true;
        this.activeIndex = index;
        // 远距离定位前先恢复目标窗口，保证跨段跳转时换行、译文的实际高度参与吸附。
        if (index < this._from || index > this._to) {
            snap = true;
            const first = Math.max(0, index - 11);
            const last = Math.min(this.nodes.length - 1, index + 11);
            for (let i = first; i <= last; i++) {
                const el = this.nodes[i].el;
                ensureLineWords(el);
                el.classList.remove('line-placeholder');
                delete el.dataset.virtual;
                el.style.visibility = '';
            }
            this._from = Math.min(this._from, first);
            this._to = Math.max(this._to, last);
            this.remeasureVisible();
        }
        this._layoutDirty = true;
        this._settledFrames = 0;
        this.updateTargetLayout();
        const wp = readWaveParams();
        if (!snap && prevIdx >= 0 && prevIdx !== index) {
            /* AM 标志性自上而下阶梯延迟（Active-first cascade）：
               向前播放时已唱行与激活行 0ms 启动，下方各行按设定延迟顺序跟进，自然拉宽缝隙再收拢 */
            const forward = index > prevIdx;
            this._switchAtMs = (typeof performance !== 'undefined' ? performance.now() : Date.now());
            for (let i = 0; i < this.nodes.length; i++) {
                const nd = this.nodes[i];
                const d = i - index;
                if (forward) {
                    if (d <= 0) {
                        nd.delaySec = 0;
                        nd.omega = wp.omegaActive;
                    } else {
                        nd.delaySec = Math.min(d * wp.staggerDown, wp.staggerDownMax);
                        nd.omega = Math.max(wp.omegaMin, wp.omegaActive - d * wp.omegaStep);
                    }
                } else {
                    const ad = -d;
                    if (d >= 0) {
                        nd.delaySec = 0;
                        nd.omega = wp.omegaActive;
                    } else {
                        nd.delaySec = Math.min(ad * wp.staggerUp, wp.staggerUpMax);
                        nd.omega = Math.max(wp.omegaMin, wp.omegaActive - ad * wp.omegaStep);
                    }
                }
            }
        }
        if (snap) {
            const upLadder = [0.52, 0.40, 0.30, 0.22, 0.17, 0.14, 0.12, 0.10];
            const pastLadder = [0.40, 0.30, 0.22, 0.17, 0.14, 0.12, 0.10, 0.08];
            this._switchAtMs = 0;
            for (let i = 0; i < this.nodes.length; i++) {
                const nd = this.nodes[i];
                nd.y = nd.targetY;
                nd.vy = 0;
                nd.delaySec = 0;
                nd.omega = wp.omegaActive;
                const d = Math.abs(i - index);
                nd.scale = (i === index) ? 1.0 : Math.max(0.97, 1 - d * 0.01);
                if (i === index) nd.opacity = 1.0;
                else if (i < index) nd.opacity = pastLadder[Math.min(d - 1, pastLadder.length - 1)];
                else nd.opacity = upLadder[Math.min(d - 1, upLadder.length - 1)];
            }
            this.browse = 0;
        } else {
            this.browse = 0; /* 播放切行：结束浏览偏移，回中跟随 */
        }
    }

    /* 滚轮浏览：视口整体平移（不改变锚点；delta>0 向下滚动内容向上移） */
    browseBy(delta) {
        if (!this.inited) return;
        this.browse -= delta;
        this._settledFrames = 0;
    }

    /* 未播放/未定位时：歌词从视口顶部排布（贴近老版"顶部对齐"），
       播放到首行后由 setActive 把行拽向中心 */
    layoutFromTop() {
        const n = this.nodes.length;
        if (!n) return;
        this._layoutDirty = false;
        this._lastViewH = getLyricsViewHeight();
        const { modeKey, padBase, focusRatio } = readWaveParams();
        this._lastModeKey = modeKey;
        this._lastPadBase = padBase;
        this._lastFocusRatio = focusRatio;
        let yy = this.nodes[0].h / 2 + 24;
        for (let i = 0; i < n; i++) {
            const nd = this.nodes[i];
            nd.targetY = yy;
            if (i < n - 1) yy += (nd.h + this.nodes[i + 1].h) / 2 + padBase;
        }
    }

    /* 每帧物理积分 + DOM 写入；返回 true 表示所有可见质点已静止收敛（供 rAF 按需休眠） */
    step(dt, nowMs) {
        if (!this.inited) return true;
        /* 容器整体平移归零：物理模式的位姿全在行级 transform，禁止残留容器位移 */
        const sc = lyricsScrollEl();
        if (sc && sc.style.transform && sc.style.transform !== 'none' && sc.style.transform !== 'translateY(0px)') {
            sc.style.transition = 'none';
            sc.style.transform = 'translateY(0px)';
        }
        const userScrolling = isUserScrolling;
        const n = this.nodes.length;
        if (this.activeIndex < 0 && activeLineIndex >= 0) { this.setActive(activeLineIndex, true); }

        const vh = getLyricsViewHeight();
        if (this._measurePending) {
            this._measurePending = false;
            this.remeasureVisible();
        }
        const curGapAdd = (lyricsGapState.active && this.activeIndex === lyricsGapState.lineKey) ? lyricsGapPush.y : 0;
        let wp = this._cachedWp;
        if (!wp || !this._wpCachedAt || (nowMs - this._wpCachedAt) >= 250) {
            wp = readWaveParams();
            this._cachedWp = wp;
            this._wpCachedAt = nowMs;
            this._cachedIsLightMod = typeof document !== 'undefined' && document.documentElement &&
                document.documentElement.getAttribute('data-aria-mod-mode') === 'light';
            this._cachedIsLowPerf = typeof document !== 'undefined' && document.body &&
                (document.body.classList.contains('perf-low') || document.body.classList.contains('perf-minimal') ||
                 (typeof window !== 'undefined' && Boolean(window.__isSoftwareRenderer)));
        }
        const needRelayout = this._layoutDirty
            || vh !== this._lastViewH
            || wp.modeKey !== this._lastModeKey
            || wp.padBase !== this._lastPadBase
            || Math.abs(wp.focusRatio - this._lastFocusRatio) > 0.0005
            || Math.abs(curGapAdd - this._lastGapPushY) > 0.05;
        if (needRelayout) {
            this._settledFrames = 0;
            if (this.activeIndex < 0) this.layoutFromTop();
            else this.updateTargetLayout();
        }

        const nodes = this.nodes;
        if (userScrolling !== this._lastUserScrolling) {
            this._lastUserScrolling = userScrolling;
            this._settledFrames = 0;
            for (let i = 0; i < n; i++) {
                /* 滚动时让位给 CSS .user-scrolling .line 的模糊/透明度平滑过渡；结束后恢复物理插值 */
                if (userScrolling && nodes[i].el.style.opacity) nodes[i].el.style.opacity = '';
                nodes[i].lastOpacity = -1;
            }
        }

        /* 已经连续多帧静止且无外部扰动 → 直接跳过积分与 DOM 写入（0 CPU / 0 样式失效） */
        if (this._settledFrames >= 4 && !userScrolling && Math.abs(this.browse) < 0.05) {
            return true;
        }

        const tNow = typeof nowMs === 'number' ? nowMs : (typeof performance !== 'undefined' ? performance.now() : Date.now());
        const elapsedSec = this._switchAtMs ? Math.max(0, (tNow - this._switchAtMs) * 0.001) : 99;
        const safeDt = Math.min(Math.max(dt, 0.001), 0.05);

        /* 滚轮浏览回中：停止滚轮后柔和临界阻尼回弹至 0 */
        if (!userScrolling && Math.abs(this.browse) > 0) {
            this.browse *= Math.exp(-wp.omegaReturn * safeDt);
            if (Math.abs(this.browse) < 0.04) this.browse = 0;
        }

        const off = this.browse;
        let maxEnergy = Math.abs(off);
        let delayWaiting = false;
        for (let i = 0; i < n; i++) {
            const nd = nodes[i];
            const target = nd.targetY + off;
            if (!userScrolling && nd.delaySec > 0 && elapsedSec < nd.delaySec) {
                delayWaiting = true;
                maxEnergy = Math.max(maxEnergy, Math.abs(target - nd.y));
                continue;
            }
            const omega = userScrolling
                ? wp.omegaBrowse
                : (nd.omega || wp.omegaActive);
            const [ny, nvy] = _wcStepSpringAxis(nd.y, target, nd.vy, omega, safeDt);
            nd.y = ny;
            nd.vy = nvy;
            const ePos = Math.abs(target - ny);
            const eVel = Math.abs(nvy) * 0.06;
            if (ePos > maxEnergy) maxEnergy = ePos;
            if (eVel > maxEnergy) maxEnergy = eVel;
        }

        const anchorY = this.viewCenterY();
        const visibleMarginTop = Math.max(180, anchorY + 120);
        const visibleMarginBot = Math.max(280, (vh - anchorY) + 140);

        let from = 0, to = n - 1;
        if (n > 14) {
            let ci = (this.activeIndex >= 0 && this.activeIndex < n) ? this.activeIndex : 0;
            let ciDist = Math.abs(nodes[ci].y - anchorY);
            if (ci > 0 && Math.abs(nodes[ci - 1].y - anchorY) < ciDist) {
                while (ci > 0 && Math.abs(nodes[ci - 1].y - anchorY) < ciDist) {
                    ciDist = Math.abs(nodes[--ci].y - anchorY);
                }
            } else if (ci < n - 1 && Math.abs(nodes[ci + 1].y - anchorY) < ciDist) {
                while (ci < n - 1 && Math.abs(nodes[ci + 1].y - anchorY) < ciDist) {
                    ciDist = Math.abs(nodes[++ci].y - anchorY);
                }
            }
            let f = ci;
            while (f > 0 && (anchorY - nodes[f].y < visibleMarginTop || (ci - f) < 3) && (ci - f) < 8) f--;
            let t = ci;
            while (t < n - 1 && (nodes[t].y - anchorY < visibleMarginBot || (t - ci) < 7) && (t - ci) < 12) t++;
            from = f;
            to = t;
        }
        const scaleLerp = 1 - Math.exp(-7.0 * safeDt);
        const opLerp = 1 - Math.exp(-6.8 * safeDt);
        const isLightMod = Boolean(this._cachedIsLightMod);
        const upLadder = [0.52, 0.40, 0.30, 0.22, 0.17, 0.14, 0.12, 0.10];
        const pastLadder = [0.40, 0.30, 0.22, 0.17, 0.14, 0.12, 0.10, 0.08];

        const isLowPerf = Boolean(this._cachedIsLowPerf);
        /* 仅在有运动时按时间节流重测行高（2s/次，避免 300Hz 下按 60 帧 = 每 200ms 强制同步回流） */
        if (maxEnergy > 0.2) {
            const remeasureMs = isLowPerf ? 4000 : 2000;
            if (!this._lastRemeasureAt) this._lastRemeasureAt = tNow;
            if (tNow - this._lastRemeasureAt >= remeasureMs) {
                this._lastRemeasureAt = tNow;
                this.remeasureVisible();
            }
        }

        let visMorphMoving = false;
        let waveMovedDom = false;
        for (let i = from; i <= to; i++) {
            const nd = nodes[i];
            if (nd.el.dataset.virtual === 'true' || nd.el.style.visibility === 'hidden') {
                this._measurePending = true;
                ensureLineWords(nd.el);
                nd.el.style.visibility = '';
                delete nd.el.dataset.virtual;
                nd.el.classList.remove('line-placeholder');
                const o = nd.el.querySelector('.lrc-original');
                if (o && o.style.visibility) o.style.visibility = '';
                const tr = nd.el.querySelector('.lrc-translation');
                if (tr && tr.style.visibility) tr.style.visibility = '';
                const rm = nd.el.querySelector('.lrc-romaji');
                if (rm && rm.style.visibility) rm.style.visibility = '';
            } else if (i === this.activeIndex) {
                ensureLineWords(nd.el);
            }

            const distToActive = Math.abs(i - this.activeIndex);
            let targetScale, targetOpacity;
            if (userScrolling) {
                targetScale = 1.0;
                targetOpacity = (i === this.activeIndex) ? 1.0 : 0.85;
            } else {
                targetScale = (i === this.activeIndex) ? 1.03 : Math.max(0.97, 1 - distToActive * 0.01);
                if (i === this.activeIndex) targetOpacity = 1.0;
                else if (i < this.activeIndex) targetOpacity = pastLadder[Math.min(distToActive - 1, pastLadder.length - 1)];
                else targetOpacity = upLadder[Math.min(distToActive - 1, upLadder.length - 1)];
            }

            nd.scale += (targetScale - nd.scale) * scaleLerp;
            nd.opacity += (targetOpacity - nd.opacity) * opLerp;
            if (Math.abs(targetScale - nd.scale) > 0.002 || (!userScrolling && !isLightMod && Math.abs(targetOpacity - nd.opacity) > 0.006)) {
                visMorphMoving = true;
            }

            const diffY = Math.abs(nd.y - nd.lastY);
            const diffScale = Math.abs(nd.scale - nd.lastScale);
            const thY = isLowPerf ? 0.35 : 0.25;
            const thScale = isLowPerf ? 0.006 : 0.004;
            if (diffY >= thY || diffScale >= thScale) {
                nd.lastY = nd.y;
                nd.lastScale = nd.scale;
                nd.el.style.transform = `translate3d(0, ${(nd.y - nd.h / 2).toFixed(2)}px, 0) scale(${nd.scale.toFixed(3)})`;
                waveMovedDom = true;
            }

            if (isLightMod) {
                if (nd.el.style.opacity) {
                    nd.el.style.opacity = '';
                    nd.lastOpacity = -1;
                }
            } else if (!userScrolling) {
                const diffOpacity = Math.abs(nd.opacity - nd.lastOpacity);
                const thOp = isLowPerf ? 0.02 : 0.008;
                if (diffOpacity >= thOp) {
                    nd.lastOpacity = nd.opacity;
                    nd.el.style.opacity = nd.opacity.toFixed(3);
                }
            }
        }
        // 只处理从上帧可见区退出的行。常规播放无需逐帧读取整首的 dataset。
        for (let i = this._from; i < from && i <= this._to; i++) {
            const nd = nodes[i];
            if (nd.el.dataset.virtual !== 'true') {
                nd.el.style.visibility = 'hidden';
                nd.el.dataset.virtual = 'true';
                nd.el.classList.add('line-placeholder');
            }
        }
        for (let i = Math.max(this._from, to + 1); i <= this._to; i++) {
            const nd = nodes[i];
            if (nd.el.dataset.virtual !== 'true') {
                nd.el.style.visibility = 'hidden';
                nd.el.dataset.virtual = 'true';
                nd.el.classList.add('line-placeholder');
            }
        }

        this._from = from;
        this._to = to;
        if (waveMovedDom) _recordLyricsPaintCommit();
        if (!userScrolling && !delayWaiting && !visMorphMoving && maxEnergy < 0.14) {
            this._settledFrames++;
        } else {
            this._settledFrames = 0;
        }
        return this._settledFrames >= 4;
    }

    /* 退出歌词模式/切歌：还原行样式（恢复流式布局给其它模式） */
    cleanup() {
        if (!this.inited) return;
        const els = this.nodes.map(nd => nd.el);
        cleanupLyricsTouchesFromLines(els);
        this.inited = false;
        this.nodes = [];
        this.activeIndex = -1;
    }
}

/* 清除一组行元素上的物理接管 inline 样式（流式还原） */
function cleanupLyricsTouchesFromLines(els) {
    for (const el of els) {
        if (!el) continue;
        if (el.style.position === 'absolute') el.style.position = '';
        if (el.style.left) el.style.left = '';
        if (el.style.top) el.style.top = '';
        if (el.style.width === '100%') el.style.width = '';
        if (el.style.transform) el.style.transform = '';
        if (el.style.opacity) el.style.opacity = '';
        if (el.style.transformOrigin) el.style.transformOrigin = '';
        if (el.style.transitionProperty === _LYRICS_LINE_TRANS_PROP) el.style.transitionProperty = '';
        if (el.style.visibility) el.style.visibility = '';
        el.classList.remove('line-placeholder');
        const originalEl = el.querySelector('.lrc-original');
        if (originalEl && originalEl.style.visibility) originalEl.style.visibility = '';
        const transEl = el.querySelector('.lrc-translation');
        if (transEl && transEl.style.visibility) transEl.style.visibility = '';
        const romaEl = el.querySelector('.lrc-romaji');
        if (romaEl && romaEl.style.visibility) romaEl.style.visibility = '';
        if (el.dataset && el.dataset.virtual) delete el.dataset.virtual;
    }
}

/* ★ 性能（2026-11-29）：缓存 .lyrics-container、#lyricsScroll 及视口高度（ResizeObserver 驱动），
   彻底消除常驻/播放 rAF 中每帧 3 次 clientHeight 强制布局回流与 DOM 查询。 */
let _lyricsContainerRef = null;
let _lyricsScrollRef = null;
let _lyricsViewH = 0;
let _lyricsResizeObs = null;

function lyricsContainerEl() {
    if (!_lyricsContainerRef || !_lyricsContainerRef.isConnected) {
        _lyricsContainerRef = (typeof document !== 'undefined')
            ? document.querySelector('.lyrics-container')
            : null;
        if (_lyricsContainerRef) {
            _lyricsViewH = _lyricsContainerRef.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 800);
            if (typeof ResizeObserver === 'function') {
                try {
                    if (_lyricsResizeObs) _lyricsResizeObs.disconnect();
                    _lyricsResizeObs = new ResizeObserver((entries) => {
                        for (const ent of entries) {
                            const h = Math.round(ent.contentRect && ent.contentRect.height ? ent.contentRect.height : (_lyricsContainerRef ? _lyricsContainerRef.clientHeight : 0));
                            if (h > 0 && h !== _lyricsViewH) {
                                _lyricsViewH = h;
                                if (wave && wave.inited) {
                                    wave._layoutDirty = true;
                                    wave._settledFrames = 0;
                                    ensureLyricsFxLoop();
                                }
                            }
                        }
                    });
                    _lyricsResizeObs.observe(_lyricsContainerRef);
                } catch (e) { logCatch('wordcloudCamera', e); }
            }
        }
    }
    return _lyricsContainerRef;
}

function lyricsScrollEl() {
    if (!_lyricsScrollRef || !_lyricsScrollRef.isConnected) {
        _lyricsScrollRef = (typeof document !== 'undefined') ? document.getElementById('lyricsScroll') : null;
    }
    return _lyricsScrollRef;
}

function getLyricsViewHeight() {
    const el = lyricsContainerEl();
    if (_lyricsViewH > 0) return _lyricsViewH;
    if (el) {
        const h = el.clientHeight;
        if (h > 0) { _lyricsViewH = h; return h; }
    }
    return typeof window !== 'undefined' ? (window.innerHeight || 800) : 800;
}

/* 确保物理引擎就绪（懒初始化单例） */
function waveEnsure() {
    if (!wave) wave = new WaveLyricSystem();
    if (!wave.inited) { wave.reset(); _waveInited = wave.inited; }
    if (wave.inited) waveCleaned = false;
}

/* 退出歌词模式：清理一次 */
function waveCleanup() {
    if (waveCleaned) return;
    if (wave) wave.cleanup();
    cleanupLyricsRipple();
    _waveInited = false;
    waveCleaned = true;
}

/* ★ 窗口尺寸变化常导致歌词换行（宽度变窄→行变高）→ 物理行高立即重测，
   不等下一次节流，避免重排瞬间重叠 */
if (typeof window !== 'undefined') {
    let _waveReH = null;
    window.addEventListener('resize', function () {
        if (!wave || !wave.inited) return;
        clearTimeout(_waveReH);
        _waveReH = setTimeout(function () {
            if (wave && wave.inited) {
                const lc = lyricsContainerEl();
                if (lc && lc.clientHeight > 0) _lyricsViewH = lc.clientHeight;
                wave.remeasureVisible();
                ensureLyricsFxLoop();
            }
        }, 150);
    });
}

/* 切换活动行入口（由 updateLyricsHighlight 调用） */
function waveSetActiveFromPlayback(index, snap) {
    if (!amNormalLyricsMode()) return;
    waveEnsure();
    wave.setActive(index, snap);
    ensureLyricsFxLoop();
}

const NON_NORMAL_VIEW_CLASSES = [
    'view-wordcloud', 'view-flyin', 'view-pv', 'view-tunnel', 'view-dimension',
    'view-letterpress', 'view-neon', 'view-poster', 'view-prism', 'view-astrolabe',
    'view-vitrail', 'view-focalcut', 'view-sumi', 'view-automaton', 'view-hakoniwa', 'view-voxelium', 'view-weave', 'view-echomap', 'view-mist', 'view-shadowplay', 'view-linebreak'
];

function amNormalLyricsMode() {
    const sc = lyricsScrollEl();
    if (!sc || !playerContainer) return false;
    const cl = playerContainer.classList;
    for (let i = 0; i < NON_NORMAL_VIEW_CLASSES.length; i++) {
        if (cl.contains(NON_NORMAL_VIEW_CLASSES[i])) return false;
    }
    return true;
}

/* 根据实际滚动位置计算中心行索引（用真实 offsetTop，而非固定行高估算）。
   ★ 二分查找（offsetTop 随行序单调递增），不再用「活动行 ±30」限制搜索窗口：
   那个窗口在用户滚离活动行时够不着真正可见的行，会把视口内的行判成窗口外，
   被 updateVirtualLyricsRender 打上 line-placeholder 隐藏 —— 表现为
   「歌词划得越远、可见行越少，最后整片看不见」。 */
function computeCenterLineIndex(scrollY) {
    const n = lineElements.length;
    if (!n) return 0;
    const container = lyricsContainerEl();
    const viewCenter = scrollY + (container ? container.clientHeight / 2 : 0);
    const topOf = (i) => {
        const el = lineElements[i];
        return el ? (el.offsetTop || 0) : 0;
    };
    /* 找第一个 offsetTop >= viewCenter 的行 */
    let lo = 0, hi = n - 1;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (topOf(mid) < viewCenter) lo = mid + 1;
        else hi = mid;
    }
    /* 与它和它前一行比较，取更接近视口中心者 */
    const prev = lo - 1;
    if (prev >= 0 && Math.abs(topOf(prev) - viewCenter) < Math.abs(topOf(lo) - viewCenter)) {
        return prev;
    }
    return lo;
}

/* ============ 容器弹簧 + 三点撑开行距（margin-bottom） ============ */

/* 歌词重排/切歌后复位所有弹簧；同时清掉可能的行级 transform/margin 残留（旧逐行方案或其它代码） */
function resetLyricsSprings() {
    lyricsSpring.target = null;
    lyricsSpring.y = currentScrollY || 0; lyricsSpring.v = 0; lyricsSpring.needSnap = false;
    lyricsGapPush.y = 0; lyricsGapPush.v = 0; lyricsGapPush.target = 0;
    lyricsGapState.active = false; lyricsGapState.lineKey = -1;
    if (lyricsGapDotEl) lyricsGapDotEl.style.opacity = '0';
    cleanupLyricsRipple();
    /* ★ 物理引擎：歌词模式切歌/重排 → 重建质点并唤醒物理循环；其它模式 → 清理接管样式 */
    if (wave) {
        if (amNormalLyricsMode()) {
            wave.reset();
            ensureLyricsFxLoop();
        } else if (wave.inited) {
            wave.cleanup();
        }
    } else if (lineElements.length && amNormalLyricsMode()) {
        ensureLyricsFxLoop();
    }
    for (let i = 0; i < lineElements.length; i++) {
        const el = lineElements[i];
        if (!el) continue;
        if (el.style.transform) el.style.transform = '';
        if (el.style.marginBottom) el.style.marginBottom = '';
    }
}
globalThis.Aria.__lyricsRebuildChain = resetLyricsSprings;

/* 三点额外行距弹簧：出现 target=GAP_HEIGHT（非线性撑开下方行）、隐藏 target=0（非线性收回）。
   实际撑开量由 stepLyricsScroll 每帧写到当前行 margin-bottom，天然非线性。 */
function stepGapPush(dt) {
    if (lyricsGapPush.y === lyricsGapPush.target && lyricsGapPush.v === 0) return;
    const steps = Math.max(1, Math.ceil(dt * 60));
    const sdt = dt / steps, scale = sdt * 60;
    const damp = Math.pow(LYRICS_GAP_SPRING.damping, scale);
    const elast = LYRICS_GAP_SPRING.elasticity * scale;
    for (let i = 0; i < steps; i++) {
        lyricsGapPush.v = lyricsGapPush.v * damp + (lyricsGapPush.target - lyricsGapPush.y) * elast;
        lyricsGapPush.y += lyricsGapPush.v * scale;
    }
    if (Math.abs(lyricsGapPush.y - lyricsGapPush.target) < 0.05 && Math.abs(lyricsGapPush.v) < 0.05) {
        lyricsGapPush.y = lyricsGapPush.target; lyricsGapPush.v = 0;
    }
}

/* 每帧推进弹簧并写入 scrollEl.transform（常驻 rAF，暂停/滚轮均可用，见 ensureLyricsFxLoop）。
   ★ 弹簧模型对齐 Scratch 参考实现：v = v * 阻尼 + (target - y) * 弹性；y += v。 */
function _stepLyricsScroll(dt) {
    const sc = lyricsScrollEl();
    if (!sc || lyricsSpring.target == null) { prevUserScrolling = isUserScrolling; return; }
    /* 用户滚动刚结束：保持用户停留位置，不被旧的弹簧目标拉回去（下次切行再跟随） */
    if (!isUserScrolling && prevUserScrolling) {
        lyricsSpring.target = currentScrollY;
        lyricsSpring.y = currentScrollY;
        lyricsSpring.v = 0;
    }
    prevUserScrolling = isUserScrolling;
    /* 非用户滚动时跟随外部改动（切样式吸附等）；用户滚动时 target 已由 __lyricsWheelApply 设定 */
    if (!isUserScrolling && Math.abs(currentScrollY - lyricsSpring.y) > 2) lyricsSpring.y = currentScrollY;
    const t = lyricsSpring.target;
    if (lyricsSpring.needSnap) {
        lyricsSpring.y = t; lyricsSpring.v = 0; lyricsSpring.needSnap = false;
    } else {
        /* 滚轮弹性 0.5（对齐 Scratch「弹性 0.5」），阻尼 0.15 → 近 1:1 跟手 + 轻微回弹；
           自动滚动用行间隔动态弹性（applyLineSpringPolicy）。
           ★ 此模型中 damping 是速度保留系数：值越小能量耗散越快、回弹越小。 */
        const cfg = isUserScrolling
            ? { elasticity: 0.5, damping: 0.15 }
            : lyricsSpringNormal;
        /* 子步长积分：以 60fps 为基准步进，dt 大时拆多步，保证稳定性与手感一致 */
        const steps = Math.max(1, Math.ceil(dt * 60));
        const sdt = dt / steps;
        const frameScale = sdt * 60; /* 1.0 at 60fps */
        const damp = Math.pow(cfg.damping, frameScale);
        const elast = cfg.elasticity * frameScale;
        for (let i = 0; i < steps; i++) {
            lyricsSpring.v = lyricsSpring.v * damp + (t - lyricsSpring.y) * elast;
            lyricsSpring.y += lyricsSpring.v * frameScale;
        }
        if (Math.abs(lyricsSpring.y - t) < 0.05 && Math.abs(lyricsSpring.v) < 0.05) {
            lyricsSpring.y = t; lyricsSpring.v = 0;
        }
    }
    /* 容器整体平移（AM 风格弹簧滚动），虚拟渲染留在 rAF 内批量处理 */
    sc.style.transition = 'none';
    sc.style.transform = `translateY(${(-lyricsSpring.y).toFixed(2)}px)`;
    currentScrollY = lyricsSpring.y;
    /* ★ 三点撑开：gapSpring 弹簧值 → 当前行 margin-bottom（非线性推挤下方行） */
    stepGapPush(dt);
    if (lineElements[lyricsGapState.lineKey]) {
        const gEl = lineElements[lyricsGapState.lineKey];
        const mb = lyricsGapPush.y > 0.05 ? lyricsGapPush.y.toFixed(1) + 'px' : '';
        if (gEl.style.marginBottom !== mb) gEl.style.marginBottom = mb;
    }
    /* ★ 虚拟渲染跟随「实际可见位置」而非目标值：滚轮时上方歌词不会提前消失。
       与弹簧写入同帧批量处理，避免 wheel 事件里同步改 DOM 造成卡顿。
       ★ 普通歌词模式必须跳过：该模式下滚动量进的是 wave.browse（见 __lyricsWheelApply），
       lyricsSpring.y 不再更新 → 用它算出的中心行是错的，会把用户实际滚到的行
       按 placeholder 隐藏（"划得越远越看不见歌词"）。可见性由 wave 物理引擎
       的视口窗口自主管理（WaveLyricSystem.step），与 syncLineVisualRange 的
       `!amNormalLyricsMode()` 口径保持一致。 */
    if (LYRICS_VIRTUAL_SCROLL.enabled && isUserScrolling && !amNormalLyricsMode()) {
        updateVirtualLyricsRender(computeCenterLineIndex(lyricsSpring.y));
    }
}

/* 瞬时吸附：主弹簧到位 + 容器直接平移（seek/进模式/点击行跳转），不弹动画 */
function snapLyricsTo(targetY) {
    lyricsSpring.target = targetY; lyricsSpring.y = targetY; lyricsSpring.v = 0; lyricsSpring.needSnap = false;
    currentScrollY = targetY;
    const sc = typeof document !== 'undefined' ? document.getElementById('lyricsScroll') : null;
    if (sc) { sc.style.transition = 'none'; sc.style.transform = `translateY(-${targetY.toFixed(2)}px)`; }
}

/* 外部滚动请求的唯一入口（点击/单选跳转/进模式吸附）：
   ★ 物理引擎接管歌词模式后：滚动目标由「播放时间 + 活动行」驱动，
   targetY（旧 offsetTop 语义）不再适用 → 重定向为「吸附/切换当前活动行」。
   flyin 等非歌词模式走旧容器平移逻辑。 */
globalThis.Aria.__lyricsScrollTo = function (targetY, snap, targetIndex) {
    if (amNormalLyricsMode()) {
        waveEnsure();
        if (!wave.inited) return;
        const idx = (typeof targetIndex === 'number' && targetIndex >= 0)
            ? targetIndex
            : (activeLineIndex >= 0 ? activeLineIndex : 0);
        wave.setActive(idx, !!snap);
        ensureLyricsFxLoop();
        return;
    }
    if (lyricsSpring.target == null) lyricsSpring.y = currentScrollY || 0;
    if (snap) { snapLyricsTo(targetY); return; }
    lyricsSpring.target = targetY;
    lyricsSpring.needSnap = false;
};

/* 滚轮跟手：歌词模式 → 物理引擎视口平移（browse，不改变锚点）；
   旧容器弹簧逻辑仅作为非歌词模式的兜底。 */
globalThis.Aria.__lyricsWheelApply = function (deltaY) {
    if (amNormalLyricsMode() && wave && wave.inited) {
        wave.browseBy(deltaY);
        ensureLyricsFxLoop();
        return;
    }
    const sc = typeof document !== 'undefined' ? document.getElementById('lyricsScroll') : null;
    if (!sc) return;
    const maxScroll = Math.max(0, (sc.scrollHeight || 0) - ((document.querySelector('.lyrics-container') || sc).clientHeight || 0));
    if (lyricsSpring.target == null) lyricsSpring.y = currentScrollY || 0;
    const next = Math.max(0, Math.min(maxScroll, (lyricsSpring.target != null ? lyricsSpring.target : currentScrollY) + deltaY));
    lyricsSpring.target = next;
    lyricsSpring.needSnap = false;
};

function ensureLyricsGapDot() {
    if (lyricsGapDotEl && lyricsGapDotEl.isConnected) return lyricsGapDotEl;
    const box = typeof document !== 'undefined' ? document.querySelector('.lyrics-container') : null;
    if (!box) return null;
    const el = document.createElement('div');
    /* 纯悬浮浮层：absolute 定位、不占文档流 → 由 gapSpring 撑开的行距承托 */
    const ds = LYRICS_GAP_DOT_SIZE, dg = LYRICS_GAP_DOT_GAP;
    el.style.cssText = [
        'position:absolute;left:0;top:0;z-index:40;display:flex;pointer-events:none;',
        `gap:${dg}px;opacity:0;transform:translate(-50%,-50%);filter:drop-shadow(0 2px 7px rgba(0,0,0,.55));`
    ].join('');
    el.innerHTML = '<span style="width:' + ds + 'px;height:' + ds + 'px;border-radius:50%;background:#fff;opacity:.25;display:block;"></span>'
                 + '<span style="width:' + ds + 'px;height:' + ds + 'px;border-radius:50%;background:#fff;opacity:.25;display:block;"></span>'
                 + '<span style="width:' + ds + 'px;height:' + ds + 'px;border-radius:50%;background:#fff;opacity:.25;display:block;"></span>';
    box.appendChild(el);
    lyricsGapDotEl = el;
    lyricsGapDotDots = el.children;
    return el;
}

function hideLyricsGapDots() {
    /* 三点隐藏：行距弹簧目标归零 → 非线性收回下方行；点淡出。删除/清点动作不做（暂停也要保留状态） */
    lyricsGapState.active = false;
    lyricsGapPush.target = 0;
    if (lyricsGapDotEl && lyricsGapDotEl.style.opacity !== '0') lyricsGapDotEl.style.opacity = '0';
}

/* ============================================================
   量「一行歌词的文本边缘相对容器 padding box 的内缩」（unit: px）
   ------------------------------------------------------------
   ★ 不能把各层 padding 无脑相加（2026-10-03 实测踩坑）：
   真实 DOM 链是
       .lyrics-container (position:relative; padding:0 24px)
         └─ #lyricsScroll.scroll-container (position:absolute; left:0; padding:0)
              └─ .line (padding:10px 24px)
   而 `#lyricsScroll` 是**绝对定位**的，`left:0` 相对容器的 **padding box** —— 容器
   自己那 24px padding 根本推不动它。所以文本真实内缩 = 0 + 24 = **24**，
   而「容器 padding + 行 padding」= 48，整整多算一层 → 三点整体偏右 24px
   （用户 2026-10-03 报的原话「现在这个有偏右了」，截图量得 ≈25px）。
   此前那版写死 15px 时配的是 `translateX(-50%)`（块中心对齐），所以看着偏左。

   因此改成按**每一级的定位方式**逐级推算：
     · absolute/fixed → 用该级的 `left`/`right`（相对父级 padding box），父级 padding 不计；
     · static/relative → 用父级 padding + border（外加自身 margin，relative 再叠 `left`）。
   对 `side='r'` 做左右镜像。忽略 transform（活动行的弹簧 scale 不该影响基准）。
   ============================================================ */
function textInsetFromPaddingBox(lineEl, box, side) {
    const isR = side === 'r';
    const pad = (cs) => parseFloat(isR ? cs.paddingRight : cs.paddingLeft) || 0;
    const bor = (cs) => parseFloat(isR ? cs.borderRightWidth : cs.borderLeftWidth) || 0;
    const mar = (cs) => { const m = parseFloat(isR ? cs.marginRight : cs.marginLeft); return isNaN(m) ? 0 : m; };
    const off = (cs) => { const v = parseFloat(isR ? cs.right : cs.left); return isNaN(v) ? null : v; };

    let x = 0;
    let n = lineEl;
    while (n && n !== box) {
        const cs = getComputedStyle(n);
        x += pad(cs) + bor(cs);                 /* 自身内容区相对自身边框盒的内缩 */

        const p = n.parentElement;
        if (!p) break;

        const positioned = (cs.position === 'absolute' || cs.position === 'fixed');
        if (p === box) {
            if (positioned) {
                const v = off(cs);              /* left/right 就是相对容器 padding box 的偏移 */
                if (v !== null) x += v;
            } else {
                const pcs = getComputedStyle(box);
                x += pad(pcs) + bor(pcs) + mar(cs);
                if (cs.position === 'relative') { const v = off(cs); if (v !== null) x += v; }
            }
            break;
        }
        const pcs = getComputedStyle(p);
        if (positioned) {
            const v = off(cs);                  /* 绝对定位：父级 padding 换回自身的 left/right */
            if (v !== null) x += v;
        } else {
            x += pad(pcs) + bor(pcs) + mar(cs);
            if (cs.position === 'relative') { const v = off(cs); if (v !== null) x += v; }
        }
        n = p;
    }
    return x;
}

function easeOutExpo(x) { return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x); }
function easeInOutBack(x) {
    const c1 = 1.70158, c2 = c1 * 1.525;
    return x < 0.5
        ? (Math.pow(2 * x, 2) * ((c2 + 1) * 2 * x - c2)) / 2
        : (Math.pow(2 * x - 2, 2) * ((c2 + 1) * (x * 2 - 2) + c2) + 2) / 2;
}

/* 默认/歌词模式：行间空隙三点（判定 + 定位 + AMLL 三段动画），每帧调用 */
function updateLyricsGapDots(t) {
    /* ★ 暂停时不隐藏：三点状态只随「行/间隙窗口」变化（isPlaying 不参与判定） */
    if (!amNormalLyricsMode() || isUserScrolling) { hideLyricsGapDots(); return; }
    const el = ensureLyricsGapDot();
    if (!el) return;
    const cur = lyrics[activeLineIndex];
    const nx = lyrics[activeLineIndex + 1];
    const lineEl = lineElements[activeLineIndex];
    if (!cur || !nx || !lineEl) { hideLyricsGapDots(); return; }

    /* 当前行"唱完"时刻：逐字末词 end；无逐字无法区分句内/句间 → 不显示 */
    let curEnd = -1;
    const ws = wordElementsByLine[activeLineIndex] || [];
    for (let i = ws.length - 1; i >= 0; i--) {
        const e = parseInt(ws[i] && ws[i].dataset && ws[i].dataset.end);
        if (!isNaN(e)) { curEnd = e; break; }
    }
    const nextStart = (typeof nx.start === 'number') ? nx.start : 0;
    const gapMs = (curEnd >= 0 && nextStart > curEnd) ? (nextStart - curEnd) : 0;
    const active = gapMs >= 3500 && t >= curEnd && (nextStart - t) > 500;
    if (!active) { hideLyricsGapDots(); return; }

    if (!lyricsGapState.active || lyricsGapState.lineKey !== activeLineIndex) {
        /* 三点"出现"：行距弹簧目标撑开到 GAP_HEIGHT（由 stepGapPush 非线性打开，
           下方行的撑开也随之非线性——不再 margin-bottom 瞬时跳变）。
           ★ t0 用「音乐时间」而非墙钟：暂停期间三点动画冻结、恢复继续，
           不会因暂停长而走完淡出（配合"暂停不隐藏三点"）。 */
        lyricsGapState.active = true;
        lyricsGapState.t0 = t;
        lyricsGapState.dur = gapMs;
        lyricsGapState.lineKey = activeLineIndex;
        lyricsGapPush.target = LYRICS_GAP_HEIGHT;
        /* ★ 量一次「文本边缘相对容器 padding box 的内缩」。
           只在这一处读计算样式（每段间奏一次，不是每帧）：间奏期每帧 getComputedStyle
           会强制样式重算，而这个值在一首歌里是常量。
           ★ 不能用 getBoundingClientRect 反推：活动行带弹簧 scale，rect 会被缩放污染。 */
        const pbox = el.parentElement;
        if (pbox) {
            el._gapInL = textInsetFromPaddingBox(lineEl, pbox, 'l');
            el._gapInR = textInsetFromPaddingBox(lineEl, pbox, 'r');
        }
    }

    /* 定位（视口坐标系 / .lyrics-container）：
       垂直 = 当前行与下一行之间的精确几何中心（物理坐标系直接计算，消除每帧 getBoundingClientRect 回流）；
       水平 = 跟随实际歌词文本对齐方式。★ 基准是**文本自身的左/右边缘**，不是容器的
       内边距盒。内缩由 textInsetFromPaddingBox() 按各级定位方式逐级量出（见该函数头注释：
       把各级 padding 直接相加会多算容器那 24px，因为 #lyricsScroll 是绝对定位、不吃容器 padding）。
       量值在**每段间奏开始时取一次**（见上面的 gap 判定块），避免每帧读计算样式。 */
    const align = (appSettings.lyrics && appSettings.lyrics.align)
        || (playerContainer && playerContainer.classList.contains('view-lyrics') ? 'center' : 'left');

    let dotCenterY;
    if (wave && wave.inited && wave.nodes && wave.nodes[activeLineIndex]) {
        const curNd = wave.nodes[activeLineIndex];
        const nxNd = wave.nodes[activeLineIndex + 1];
        if (nxNd) {
            dotCenterY = (curNd.y + nxNd.y) / 2;
        } else {
            dotCenterY = curNd.y + curNd.h / 2 + lyricsGapPush.y / 2;
        }
    } else {
        const box = document.querySelector('.lyrics-container');
        const lineRect = lineEl.getBoundingClientRect();
        const nxEl = lineElements[activeLineIndex + 1];
        const nxRect = nxEl ? nxEl.getBoundingClientRect() : null;
        const boxRect = box ? box.getBoundingClientRect() : { left: 0, top: 0, width: 0 };
        dotCenterY = nxRect
            ? ((lineRect.bottom + nxRect.top) / 2 - boxRect.top)
            : (lineRect.bottom - boxRect.top + lyricsGapPush.y / 2);
    }

    /* ★ 性能（2026-09-20）：left/right/top 是布局属性，间奏期每帧写入会强制 layout。
       top 取整后脏检查，left/right 仅在对齐方式（或量到的内缩）变化时写入。 */
    const topPx = Math.max(0, Math.round(dotCenterY)) + 'px';
    if (el._gapTop !== topPx) { el._gapTop = topPx; el.style.top = topPx; }
    const gapLR = (align === 'right' || align === 'end') ? 'r' : (align === 'left' || align === 'start') ? 'l' : 'c';
    /* 内缩取整后并进脏检查键：容器/行的 padding 变了也能跟上，且不必每帧写 style */
    const inL = Math.round(el._gapInL || 0);
    const inR = Math.round(el._gapInR || 0);
    const gapKey = gapLR === 'c' ? 'c' : `${gapLR}${gapLR === 'l' ? inL : inR}`;
    if (el._gapLR !== gapKey) {
        el._gapLR = gapKey;
        /* ★ X 向 transform 必须随对齐方式切（2026-10-03 几何实证）：
           元素初始带 `transform: translate(-50%,-50%)`，那是给「居中」用的
           （left:50% 再把自身左移半个宽度 = 真居中）。左/右对齐时若沿用，
           块会被再左移半个块宽 —— 块宽 = 3×13 + 2×11 = 61px，即偏 30.5px，
           最左圆点照样跑到文本左边界之外（探针实测：文本左内缩 48px 处，
           现状块左边缘 -6.5 vs 文本左边缘 24，差 30.5px；改成 translate(0,-50%)
           后两者都是 24，严丝合缝）。右对齐对称。 */
        if (gapLR === 'r') {
            el.style.left = 'auto';
            el.style.right = inR + 'px';
            el.style.transform = 'translate(0,-50%)';
        } else if (gapLR === 'l') {
            el.style.left = inL + 'px';
            el.style.right = 'auto';
            el.style.transform = 'translate(0,-50%)';
        } else {
            el.style.left = '50%';
            el.style.right = 'auto';
            el.style.transform = 'translate(-50%,-50%)';
        }
    }

    /* ★ 动画时间轴跟随音乐时间：暂停冻结、seek 往回 clamp 到 0（重放入场） */
    const tt = Math.max(0, t - lyricsGapState.t0);
    const dur = lyricsGapState.dur;
    const breatheDur = dur / Math.ceil(dur / 4500);
    let scale = 1;
    if (tt < 2000) scale *= easeOutExpo(tt / 2000);
    let opacity = 1;
    if (tt < 500) opacity = 0;
    else if (tt < 1000) opacity *= (tt - 500) / 500;
    scale *= Math.sin(1.5 * Math.PI - (tt / breatheDur) * 2 * Math.PI) / 20 + 1;
    const dotsDur = Math.max(0.001, dur - 750);
    for (let i = 0; i < 3; i++) {
        const p = (tt - i * dotsDur / 3) * 3 / dotsDur;
        const o = p < 0.25 ? 0.25 : p * 0.75 > 1 ? 1 : p * 0.75;
        lyricsGapDotDots[i].style.opacity = String(Math.max(0, Math.min(1, opacity * o)));
    }
    const remain = dur - tt;
    if (remain < 750) scale *= 1 - easeInOutBack((750 - remain) / 750 / 2);
    if (remain < 375) opacity *= Math.max(0, Math.min(1, remain / 375));
    scale = Math.max(0, scale);
    el.style.opacity = String(opacity);
    /* 已按对齐设置过 transform 的基础位，这里只叠缩放（避免覆盖 left/right 布局的 translate） */
    const baseTf = align === 'center'
        ? 'translate(-50%,-50%)'
        : 'translate(0,-50%)';
    el.style.transform = baseTf + ` scale(${scale.toFixed(3)})`;
}

/* 常驻 rAF：默认/歌词模式独有的弹簧滚动 + 三点（播放/暂停都跑；
   播放时行切换设 target，暂停时可滚轮浏览歌词） */
/* ★ 帧时埋点源名：诊断页「帧时（实时采样）」段会多出一行。
   它是「默认/歌词模式滚动」的唯一驱动循环 —— 滚动卡不卡，看这一行的
   中位/p95 帧时即可定位到是本循环还是合成器（内置心跳 global 同时变差 =
   合成器/光栅化瓶颈；只有本循环变差 = 本循环 JS 瓶颈）。
   源名/标签沿用 core/frameProbe 文档里的约定与 i18n 词表已登记的原文。 */
const FX_PROBE_SOURCE = 'lyricsFx';
registerLoop(FX_PROBE_SOURCE, '歌词弹簧/波纹循环');

function _isBgHiddenDoc() {
    if (typeof document === 'undefined' || !document.documentElement) return false;
    const root = document.documentElement;
    return root.classList.contains('is-bg-hidden') || root.getAttribute('data-bg-throttle') === 'hidden';
}

/* ★ 真实歌词区视觉提交频率采样（供调试浮窗展示“歌词区实际更新 FPS”，区分空 rAF 与真实 DOM 刷新） */
let _lrcPaintCount = 0;
let _lrcPaintWinStart = 0;
let _lrcPaintLastMark = 0;
function _recordLyricsPaintCommit() {
    if (typeof window === 'undefined' || !window.Aria) return;
    const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    /* 同一帧内 wave + word-highlight 多次写 DOM 只算 1 次视觉提交 */
    if (now - _lrcPaintLastMark < 4) return;
    _lrcPaintLastMark = now;
    if (!_lrcPaintWinStart) _lrcPaintWinStart = now;
    _lrcPaintCount++;
    const winMs = now - _lrcPaintWinStart;
    if (winMs >= 750) {
        let m = window.Aria.__lyricsPerfMetrics;
        if (!m) {
            m = { audioTickHz: 0, paintFps: 0, lastPaintTs: 0 };
            window.Aria.__lyricsPerfMetrics = m;
        }
        m.paintFps = (_lrcPaintCount * 1000) / winMs;
        m.lastPaintTs = now;
        _lrcPaintCount = 0;
        _lrcPaintWinStart = now;
    }
}

let lyricsFxRafId = 0;
function isLyricsFxLoopRunning() { return !!lyricsFxLoopOn; }
function stopLyricsFxLoop() {
    lyricsFxLoopOn = false;
    if (lyricsFxRafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(lyricsFxRafId);
    lyricsFxRafId = 0;
}
function ensureLyricsFxLoop() {
    if (lyricsFxLoopOn) return;
    if (typeof document !== 'undefined') {
        if (document.hidden) return;
        if (document.body && document.body.classList.contains('aria-hub-open')) return;
        if (_isBgHiddenDoc()) return;
    }
    if (!amNormalLyricsMode()) {
        waveCleanup();
        return;
    }
    if (!lineElements.length) return;
    lyricsFxLoopOn = true;
    let last = performance.now();
    let lastGapCheckAt = 0;
    (function tick(ts) {
        if (!lyricsFxLoopOn) return;
        if (typeof document !== 'undefined' && (document.hidden || (document.body && document.body.classList.contains('aria-hub-open')))) {
            stopLyricsFxLoop();
            return;
        }
        if (!amNormalLyricsMode()) {
            /* ★ 2026-11-19：离开默认/歌词模式后停掉本 rAF 循环，消除冗余主线程回调 */
            if (!playerContainer.classList.contains('view-wordcloud')) releaseAllSprites();
            waveCleanup();
            stopLyricsFxLoop();
            return;
        }
        if (!lineElements.length) {
            stopLyricsFxLoop();
            return;
        }
        probeFrame(FX_PROBE_SOURCE, ts);
        const now = typeof ts === 'number' && ts > 0 ? ts : performance.now();
        const dt = Math.min(0.04, Math.max(0.001, (now - last) / 1000));
        last = now;
        stepGapPush(dt);
        stepLeavingLineSprite(now);
        waveEnsure();
        const waveSettled = (wave && wave.inited) ? wave.step(dt, now) : true;
        if (lyricsGapState.active || (now - lastGapCheckAt >= 33)) {
            lastGapCheckAt = now;
            updateLyricsGapDots((typeof currentTime === 'number' ? currentTime : 0) + (lyricOffset || 0));
        }

        /* ★ 2026-11-29 智能按需休眠：弹簧已收敛、间奏三点无活动、用户未滚轮且未在播放时彻底停止 rAF，
           彻底消除高刷屏静止/暂停/浏览页时的 240Hz 空转；切行/滚轮/缩放/返回舞台自动秒醒。 */
        const gapSettled = lyricsGapPush.y === lyricsGapPush.target && lyricsGapPush.v === 0 && !lyricsGapState.active;
        const playing = Boolean(typeof isPlaying !== 'undefined' && isPlaying);
        if (waveSettled && gapSettled && !isUserScrolling && !playing) {
            stopLyricsFxLoop();
            return;
        }
        lyricsFxRafId = requestAnimationFrame(tick);
    })();
}

/* 返回舞台（离开浏览页）时按需恢复歌词物理循环 */
if (typeof document !== 'undefined' && typeof MutationObserver === 'function' && document.body) {
    let _wasHubOpenFx = document.body.classList.contains('aria-hub-open');
    new MutationObserver(() => {
        const inHub = document.body.classList.contains('aria-hub-open');
        if (inHub && !_wasHubOpenFx) {
            stopLyricsFxLoop();
        } else if (!inHub && _wasHubOpenFx && lineElements.length && amNormalLyricsMode()) {
            if (wave && wave.inited) wave._settledFrames = 0;
            ensureLyricsFxLoop();
        }
        _wasHubOpenFx = inHub;
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
}

/* 默认/歌词模式弹簧参数随行间隔动态调整（AMLL getPosYSpringPolicy 思路）。
   间隔小（快歌）→ 弹性大、快速到位；间隔大（慢歌/间奏前）→ 弹性小、缓慢跟进。
   阻尼固定 0.4（速度保留系数）→ 约 1% 过冲的自然顺滑感。 */
function _applyLineSpringPolicy(activeIdx) {
    const cur = lyrics[activeIdx];
    const nextLine = lyrics[activeIdx + 1];
    const prevLine = lyrics[activeIdx - 1];
    let ivMs = 0;
    if (cur && nextLine) ivMs = (nextLine.start || 0) - (cur.start || 0);
    else if (cur && prevLine) ivMs = (cur.start || 0) - (prevLine.start || 0);
    const cIv = Math.max(100, Math.min(800, ivMs || 400));
    const ratio = Math.pow(1 - (cIv - 100) / 700, 0.2);
    /* 弹性范围 0.12 ~ 0.22：间隔越小弹性越大，滚动越跟手 */
    const elasticity = 0.12 + ratio * 0.10;
    lyricsSpringNormal = { elasticity, damping: 0.4 };
}

/* 模块即启动：默认/歌词模式常驻 rAF（播放/暂停/滚轮浏览都可用） */
ensureLyricsFxLoop();

// Only the two neighborhoods change when scrubbing across the song.
function _wcSyncDepth(prev, current) {
    for (const center of [prev, current]) {
        if (center < 0) continue;
        for (let i = Math.max(0, center - 3); i <= Math.min(lineElements.length - 1, center + 3); i++) {
            const distance = Math.abs(i - current);
            const depth = distance <= 1 ? String(distance) : distance < 4 ? '2' : '3';
            if (lineElements[i].dataset.wcDepth !== depth) lineElements[i].dataset.wcDepth = depth;
        }
    }
}

/* ★ 计算目标画布焦点与缩放（零 getBoundingClientRect：直接读取 layoutWordCloud 缓存坐标） */
function _wcComputeTarget(t, scrollEl, viewW, viewH) {
    const activeLineEl = lineElements[activeLineIndex];
    if (!activeLineEl) return null;
    const activeWords = wordElementsByLine[activeLineIndex] || [];

    const lineBox = activeLineEl._wcBox;
    const endScale = lineBox ? cloudLens(viewW, viewH, lineBox, lineBox.glyphHeight, globalThis.wordcloudZoomFov || 1) : 1;
    let wordX, wordY;

    if (lineBox) {
        /* ★ 逐词画布坐标按行惰性测量（仅在首次唱到该行时测本行 ~15 词，消除切入词云时同步遍历 2280 词） */
        if (activeWords.length > 0 && activeLineEl && !activeLineEl._wcWordsMeasured && lineBox) {
            activeLineEl._wcWordsMeasured = true;
            for (let j = 0; j < activeWords.length; j++) {
                const wEl = activeWords[j];
                if (!wEl) continue;
                let relX = wEl.offsetLeft;
                let relY = wEl.offsetTop;
                let parent = wEl.offsetParent;
                while (parent && parent !== activeLineEl && activeLineEl.contains(parent)) {
                    relX += parent.offsetLeft;
                    relY += parent.offsetTop;
                    parent = parent.offsetParent;
                }
                const scale = lineBox.scale || 1;
                const ww = (wEl.offsetWidth || 0) * scale;
                const wh = (wEl.offsetHeight || 0) * scale;
                const ox = relX * scale + ww * 0.5;
                const oy = relY * scale + wh * 0.5;
                wEl._wcPos = {
                    wx: lineBox.x + (ox > 0 ? ox : lineBox.w * 0.5),
                    wy: lineBox.y + (oy > 0 ? oy : lineBox.h * 0.5),
                    w: ww,
                    h: wh,
                };
            }
        }

        let wordCx = lineBox.cx;
        let wordCy = lineBox.cy;
        let trackedByWord = false;
        if (activeWords.length > 0 && typeof t === 'number') {
            let curIdx = 0;
            for (let j = 0; j < activeWords.length; j++) {
                const wEl = activeWords[j];
                if (!wEl) continue;
                let timing = _wordTimingCache.get(wEl);
                if (timing === undefined) {
                    timing = { s: parseInt(wEl.dataset.start) || 0, e: parseInt(wEl.dataset.end) || 0 };
                    _wordTimingCache.set(wEl, timing);
                }
                if (timing.s <= t) curIdx = j;
                else break;
            }
            const curWord = activeWords[curIdx];
            const nextWord = activeWords[curIdx + 1];
            const p0 = curWord && curWord._wcPos;
            const p1 = nextWord && nextWord._wcPos;
            if (p0) {
                trackedByWord = true;
                wordCx = p0.wx;
                wordCy = p0.wy;
                /* ★ 句内连续滑移插值：随当前字进度平滑过渡到下一字（末字平滑扫到字尾），消除顿挫 */
                const tm = _wordTimingCache.get(curWord);
                const dur = tm ? (tm.e - tm.s) : 0;
                if (tm && dur > 20 && t > tm.s) {
                    const u = Math.max(0, Math.min(1, (t - tm.s) / dur));
                    const smoothU = u * u * (3 - 2 * u);
                    if (p1) {
                        wordCx = p0.wx + (p1.wx - p0.wx) * smoothU;
                        wordCy = p0.wy + (p1.wy - p0.wy) * smoothU;
                    } else if (p0.w > 0) {
                        wordCx = p0.wx + (p0.w * 0.45) * smoothU;
                    }
                }
            }
        } else if (activeWords.length > 0) {
            let focusEl = null;
            for (let j = activeWords.length - 1; j >= 0; j--) {
                if (activeWords[j] && activeWords[j].classList.contains('active')) {
                    focusEl = activeWords[j];
                    break;
                }
            }
            if (focusEl && focusEl._wcPos) {
                trackedByWord = true;
                wordCx = focusEl._wcPos.wx;
                wordCy = focusEl._wcPos.wy;
            }
        }

        /* 兜底：无逐字时间轴的纯行级长句，按行播放进度从左到右匀速牵引镜头 */
        if (!trackedByWord && typeof t === 'number' && Array.isArray(lyrics) && lyrics[activeLineIndex]) {
            const curLine = lyrics[activeLineIndex];
            const nextLine = lyrics[activeLineIndex + 1];
            const lStart = typeof curLine.start === 'number' ? curLine.start : 0;
            const lEnd = (typeof curLine.end === 'number' && curLine.end > lStart)
                ? curLine.end
                : (nextLine && typeof nextLine.start === 'number' && nextLine.start > lStart
                    ? nextLine.start
                    : lStart + 4000);
            const span = Math.max(200, lEnd - lStart);
            const prog = Math.max(0, Math.min(1, (t - lStart) / span));
            wordCx = lineBox.x + lineBox.w * prog;
        }

        // Follow the sweep inside the block while keeping both ends readable.
        wordX = frameCloudAxis(lineBox.cx + (wordCx - lineBox.cx) * .36,
            wordcloudCanvasW / 2, lineBox.fieldW, viewW / endScale, lineBox.cx, lineBox.w, false);
        wordY = frameCloudAxis(lineBox.cy + (wordCy - lineBox.cy) * .22,
            wordcloudCanvasH / 2, lineBox.fieldH, viewH / endScale, lineBox.cy, lineBox.h, true);
    } else {
        /* 极罕见兜底：若布局缓存尚未就绪才读取一次包围盒 */
        const focusEl = activeWords[0] || activeLineEl;
        const s0 = wordcloudCurrentScale || 1;
        const wordRect = focusEl.getBoundingClientRect();
        const lineRect = activeLineEl.getBoundingClientRect();
        const canvasRect = scrollEl.getBoundingClientRect();
        const wordCx = (wordRect.left + wordRect.width / 2 - canvasRect.left) / s0;
        const wordCy = (wordRect.top + wordRect.height / 2 - canvasRect.top) / s0;
        const lineCx = (lineRect.left + lineRect.width / 2 - canvasRect.left) / s0;
        const lineCy = (lineRect.top + lineRect.height / 2 - canvasRect.top) / s0;
        wordX = lineCx * 0.58 + wordCx * 0.42;
        wordY = lineCy * 0.65 + wordCy * 0.35;
    }

    const endX = viewW / 2 - wordX * endScale;
    /* 视觉重心略微上移 4%，为底部译文舱与控制栏留出优雅呼吸区 */
    const endY = viewH * 0.445 - wordY * endScale;
    return { endX, endY, endScale };
}

/* ★ 自停平滑 rAF：供手动滚轮缩放、拖拽跟手/惯性与暂停态切行平滑收敛，静止后自动停表（0% CPU） */
function _wcEnsureSmoothRaf() {
    if (wcSpring.rafId || typeof requestAnimationFrame !== 'function') return;
    if (typeof document !== 'undefined' && (document.hidden || _isBgHiddenDoc())) {
        return;
    }
    const tick = (now) => {
        wcSpring.rafId = 0;
        if (!wordcloudLayoutDone || !playerContainer || !playerContainer.classList.contains('view-wordcloud')) {
            return;
        }
        if (typeof document !== 'undefined' && (document.hidden || _isBgHiddenDoc())) {
            return;
        }
        if (!wcContainerRef || !wcContainerRef.isConnected) wcContainerRef = document.querySelector('.lyrics-container');
        if (_wcViewW < 40 || _wcViewH < 40) _wcSyncViewportSize(wcContainerRef);

        if (wcSpring.dragPending) {
            wcSpring.dragPending = false;
            wordcloudCurrentX = wcSpring.dragX;
            wordcloudCurrentY = wcSpring.dragY;
            __wcSetCam(wordcloudCurrentX, wordcloudCurrentY, wordcloudCurrentScale, false);
            cullWordcloudLines(wordcloudCurrentX, wordcloudCurrentY, wordcloudCurrentScale, _wcViewW || window.innerWidth, _wcViewH || window.innerHeight);
            return;
        }

        if (!wcSpring.manualMode || wcSpring.targetX == null) return;
        const dt = wcSpring.lastTs > 0 ? Math.min(0.05, Math.max(0.001, (now - wcSpring.lastTs) / 1000)) : 1 / 60;
        wcSpring.lastTs = now;
        const omega = wcSpring.omega || 14;
        [wordcloudCurrentX, wcSpring.vx] = _wcStepSpringAxis(wordcloudCurrentX, wcSpring.targetX, wcSpring.vx, omega, dt);
        [wordcloudCurrentY, wcSpring.vy] = _wcStepSpringAxis(wordcloudCurrentY, wcSpring.targetY, wcSpring.vy, omega, dt);
        [wordcloudCurrentScale, wcSpring.vs] = _wcStepSpringAxis(wordcloudCurrentScale, wcSpring.targetS, wcSpring.vs, omega, dt);

        const done = Math.abs(wordcloudCurrentX - wcSpring.targetX) < 0.2 &&
                     Math.abs(wordcloudCurrentY - wcSpring.targetY) < 0.2 &&
                     Math.abs(wordcloudCurrentScale - wcSpring.targetS) < 0.0005 &&
                     Math.abs(wcSpring.vx) < 0.5 && Math.abs(wcSpring.vy) < 0.5;
        if (done) {
            wordcloudCurrentX = wcSpring.targetX;
            wordcloudCurrentY = wcSpring.targetY;
            wordcloudCurrentScale = wcSpring.targetS;
            wcSpring.vx = 0; wcSpring.vy = 0; wcSpring.vs = 0;
            wcSpring.manualMode = false;
        }
        __wcSetCam(wordcloudCurrentX, wordcloudCurrentY, wordcloudCurrentScale, done);
        cullWordcloudLines(wordcloudCurrentX, wordcloudCurrentY, wordcloudCurrentScale, _wcViewW || window.innerWidth, _wcViewH || window.innerHeight);
        if (!done) {
            wcSpring.rafId = requestAnimationFrame(tick);
        }
    };
    wcSpring.rafId = requestAnimationFrame(tick);
}

/* ★ 交互钩子：滚轮平滑变焦 / 拖拽按帧合批 / 初始瞬时对焦 */
globalThis.Aria.__wcSetManualTarget = function (tx, ty, ts, omega = 15) {
    wcFlight = null;
    wcTween = null;
    wcSpring.manualMode = true;
    wcSpring.targetX = tx;
    wcSpring.targetY = ty;
    wcSpring.targetS = ts;
    wcSpring.omega = omega;
    wcSpring.lastTs = performance.now();
    _wcEnsureSmoothRaf();
};

globalThis.Aria.__wcDragTo = function (x, y, vx = 0, vy = 0) {
    wcFlight = null;
    wcTween = null;
    wcSpring.manualMode = false;
    wcSpring.vx = vx;
    wcSpring.vy = vy;
    wcSpring.vs = 0;
    wcSpring.dragX = x;
    wcSpring.dragY = y;
    wcSpring.dragPending = true;
    _wcEnsureSmoothRaf();
};

globalThis.Aria.__wcSnapCamera = function () {
    if (!wordcloudLayoutDone || activeLineIndex < 0) return;
    if (!wcContainerRef || !wcContainerRef.isConnected) wcContainerRef = document.querySelector('.lyrics-container');
    if (!wcScrollRef || !wcScrollRef.isConnected) wcScrollRef = document.getElementById('lyricsScroll');
    if (!wcContainerRef || !wcScrollRef) return;
    _wcSyncViewportSize(wcContainerRef);
    const viewW = _wcViewW || wcContainerRef.clientWidth;
    const viewH = _wcViewH || wcContainerRef.clientHeight;
    if (viewW < 40 || viewH < 40) return;

    if (wcLastDepthLine !== activeLineIndex) {
        const prev = wcLastDepthLine;
        wcLastDepthLine = activeLineIndex;
        _wcSyncDepth(prev, activeLineIndex);
    }
    const tgt = _wcComputeTarget(undefined, wcScrollRef, viewW, viewH);
    if (!tgt) return;
    _wcStopManualRaf();
    wcSpring.vx = 0; wcSpring.vy = 0; wcSpring.vs = 0;
    wcSpring.targetX = tgt.endX; wcSpring.targetY = tgt.endY; wcSpring.targetS = tgt.endScale;
    wcSpring.lastTs = performance.now();
    wordcloudCurrentX = tgt.endX;
    wordcloudCurrentY = tgt.endY;
    wordcloudCurrentScale = tgt.endScale;
    wcFlight = null;
    wcLastFocusLine = activeLineIndex;
    __wcSetCam(wordcloudCurrentX, wordcloudCurrentY, wordcloudCurrentScale, true);
    cullWordcloudLines(wordcloudCurrentX, wordcloudCurrentY, wordcloudCurrentScale, viewW, viewH, true);
};

function updateWordcloudCamera(t) {
            if (!wordcloudLayoutDone || activeLineIndex < 0) return;
            /* 拖动中暂停自动跟焦 */
            if (wcDragState && wcDragState.moved) return;
            /* 滚轮缩放后 3s 内暂停自动跟焦 */
            if (wcZoomTimer) return;

            if (!wcContainerRef || !wcContainerRef.isConnected) {
                wcContainerRef = document.querySelector('.lyrics-container');
                _wcViewW = 0; _wcViewH = 0;
            }
            if (!wcScrollRef || !wcScrollRef.isConnected) wcScrollRef = document.getElementById('lyricsScroll');
            const container = wcContainerRef;
            const scrollEl = wcScrollRef;
            if (!container || !scrollEl) return;

            if (_wcViewW < 40 || _wcViewH < 40) _wcSyncViewportSize(container);
            const viewW = _wcViewW || container.clientWidth;
            const viewH = _wcViewH || container.clientHeight;
            /* ★ 最小化/隐藏时视口为 0×0，跳过相机更新以免污染坐标缓存 */
            if (viewW < 40 || viewH < 40) return;

            /* ★ 只更新近邻歌词景深 */
            if (wcLastDepthLine !== activeLineIndex) {
                const prevLine = wcLastDepthLine;
                wcLastDepthLine = activeLineIndex;
                _wcSyncDepth(prevLine, activeLineIndex);
            }

            const tgt = _wcComputeTarget(t, scrollEl, viewW, viewH);
            if (!tgt) return;

            const wcSetting = (appSettings.modeSettings && appSettings.modeSettings.wordcloud) || {};
            const tweenDur = wcLerpToDuration(wcSetting.wcLerpFactor);
            /* 将原有平滑时长映射为临界阻尼弹簧自然频率 ω（高响应≈16，默认≈9.2，慢柔≈3.2） */
            const baseOmega = Math.max(2.6, Math.min(18, 2.4 / Math.max(0.12, Math.min(1.6, tweenDur))));
            const lineChanged = (wcLastFocusLine !== activeLineIndex);
            const now = performance.now();
            if (lineChanged) {
                const from = wordcloudCurrentScale || 1;
                const dx = (viewW * .5 - wordcloudCurrentX) / from - (viewW * .5 - tgt.endX) / tgt.endScale;
                const dy = (viewH * .445 - wordcloudCurrentY) / from - (viewH * .445 - tgt.endY) / tgt.endScale;
                const distance = Math.hypot(dx / viewW, dy / viewH) * Math.min(from, tgt.endScale);
                wcFlight = isPlaying && distance > .28 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
                    ? { start: now, duration: Math.min(500, 3200 / baseOmega), depth: Math.min(.43, distance * .38) }
                    : null;
                wcLastFocusLine = activeLineIndex;
            }
            // Pull back around the destination during the pan. The shared
            // spring smooths the change, including interrupted transitions.
            if (!isPlaying || (wcFlight && now - wcFlight.start >= wcFlight.duration)) wcFlight = null;
            if (wcFlight) {
                const phase = (now - wcFlight.start) / wcFlight.duration;
                const ratio = 1 - wcFlight.depth * Math.cos(phase * Math.PI / 2) ** 2;
                tgt.endScale *= ratio;
                tgt.endX = viewW * .5 + (tgt.endX - viewW * .5) * ratio;
                tgt.endY = viewH * .445 + (tgt.endY - viewH * .445) * ratio;
            }

            wcSpring.manualMode = false;
            wcSpring.targetX = tgt.endX;
            wcSpring.targetY = tgt.endY;
            wcSpring.targetS = tgt.endScale;

            const dt = wcSpring.lastTs > 0 ? Math.min(0.05, Math.max(0.001, (now - wcSpring.lastTs) / 1000)) : 1 / 60;
            wcSpring.lastTs = now;

            const settled = Math.abs(wordcloudCurrentX - tgt.endX) < 0.15 &&
                            Math.abs(wordcloudCurrentY - tgt.endY) < 0.15 &&
                            Math.abs(wordcloudCurrentScale - tgt.endScale) < 0.0004 &&
                            Math.abs(wcSpring.vx) < 0.4 &&
                            Math.abs(wcSpring.vy) < 0.4 &&
                            Math.abs(wcSpring.vs) < 0.002;

            if (!settled) {
                const omegaPos = baseOmega;
                // Both axes include the scaled canvas origin. A lagging scale
                // turns even a small zoom into a large sideways displacement.
                const omegaScale = omegaPos;
                [wordcloudCurrentX, wcSpring.vx] = _wcStepSpringAxis(wordcloudCurrentX, tgt.endX, wcSpring.vx, omegaPos, dt);
                [wordcloudCurrentY, wcSpring.vy] = _wcStepSpringAxis(wordcloudCurrentY, tgt.endY, wcSpring.vy, omegaPos, dt);
                [wordcloudCurrentScale, wcSpring.vs] = _wcStepSpringAxis(wordcloudCurrentScale, tgt.endScale, wcSpring.vs, omegaScale, dt);
                wcSettleAt = 0;
                /* 暂停态点击跳转或刚切入词云时，由自停平滑 rAF 接力把运镜走完，不僵在半路 */
                if (!isPlaying) {
                    wcSpring.manualMode = true;
                    wcSpring.omega = omegaPos;
                    _wcEnsureSmoothRaf();
                }
            } else {
                wordcloudCurrentX = tgt.endX;
                wordcloudCurrentY = tgt.endY;
                wordcloudCurrentScale = tgt.endScale;
                wcSpring.vx = 0; wcSpring.vy = 0; wcSpring.vs = 0;
                if (wcSettleAt === 0) wcSettleAt = now;
            }

            const settledNow = settled && (now - wcSettleAt >= 200);
            const camTransform = `${wordcloudCurrentX.toFixed(2)},${wordcloudCurrentY.toFixed(2)}|${wordcloudCurrentScale.toFixed(4)}|${settledNow ? 1 : 0}`;
            if (camTransform !== wcLastTransform) {
                wcLastTransform = camTransform;
                __wcSetCam(wordcloudCurrentX, wordcloudCurrentY, wordcloudCurrentScale, settledNow);
                cullWordcloudLines(wordcloudCurrentX, wordcloudCurrentY, wordcloudCurrentScale, viewW, viewH);
            }
        }

/* ========== 词云模式：清理排版内联样式（切回普通模式时调用） ========== */
function cleanupWordCloud() {
            const scrollEl = typeof document !== 'undefined' ? document.getElementById('lyricsScroll') : null;
            if (scrollEl) {
                scrollEl.style.width = '';
                scrollEl.style.height = '';
                scrollEl.style.transform = '';
                scrollEl.style.transition = '';
                /* 把行移回 scrollEl 直接挂载并移除焦距层，还原普通模式布局 */
                const zl = scrollEl.querySelector('#wcZoom');
                if (zl) {
                    zl._wcSizes?.disconnect();
                    zl.style.transform = '';
                    zl.style.willChange = '';
                    zl.style.zoom = '';
                    while (zl.firstChild) scrollEl.appendChild(zl.firstChild);
                    zl.remove();
                }
                _wcZoomRef = null;
                _wcLastPosWritten = '';
                _wcLastScaleWritten = -1;
                globalThis.__wcCamSettled = true;
            }
            _wcStopManualRaf();
            wcSpring.vx = 0; wcSpring.vy = 0; wcSpring.vs = 0;
            wcSpring.targetX = null; wcSpring.targetY = null; wcSpring.targetS = null;
            wcSpring.lastTs = 0; wcSpring.manualMode = false; wcSpring.dragPending = false;
            lineElements.forEach(el => {
                el.style.left = '';
                el.style.top = '';
                el.style.fontSize = '';
                el.style.zIndex = '';
                el.style.visibility = '';
                el.style.removeProperty('--wc-measure');
                el.style.removeProperty('--wc-pad');
                el.style.scale = '';
                delete el.dataset.wcTier;
                delete el.dataset.wcDepth;
                delete el.dataset.wcLong;
                delete el.dataset.wcFontSize;
                delete el._wcBox;
            });
            wcLastDepthLine = -1;
            wcFlight = null;
            wcLastFocusLine = -1;
            _wcLastCullX = -99999; _wcLastCullY = -99999; _wcLastCullS = -1; _wcLastCullLine = -1;
            wordcloudLayoutDone = false;
            wordcloudLayoutVer++;      /* 使相机焦点缓存失效 */
            wordcloudCamCache = null;
            wcBumpedIdx = null;        /* 清除（旧字号上采样状态已废弃，保留变量名兼容） */
            wordcloudCurrentX = 0;
            wordcloudCurrentY = 0;
            wordcloudCurrentScale = 1;
            if (wcZoomTimer) { clearTimeout(wcZoomTimer); wcZoomTimer = null; }
            wcDragState = null;
            wcTween = null;
            wcSettleAt = 0;
            wcLastTransform = '';
            wcSuppressClick = false;
        }

/* ========== 歌词高亮更新 ========== */
/* ★ 切行视觉同步调度器：blur + 虚拟滚动合并到下一帧执行，且只处理可视窗口内行数，
   避免切行瞬间整页 style 失效造成的"突然卡一下"。 */
let _lineVisualSyncRaf = null;
function scheduleLineVisualSync(centerIndex) {
    if (_lineVisualSyncRaf) cancelAnimationFrame(_lineVisualSyncRaf);
    _lineVisualSyncRaf = requestAnimationFrame(() => {
        _lineVisualSyncRaf = null;
        syncLineVisualRange(centerIndex);
    });
}
function syncLineVisualRange(centerIndex) {
    const total = lineElements.length;
    if (!total) return;
    const win = 8; /* 可视窗口 ±8 行（匹配 WaveLyricSystem 裁剪范围，避免 30 行同时触发 filter 过渡） */
    const from = Math.max(0, centerIndex - win);
    const to = Math.min(total - 1, centerIndex + win);
    for (let i = from; i <= to; i++) updateLineBlur(i);
    if (LYRICS_VIRTUAL_SCROLL.enabled && !amNormalLyricsMode()) updateVirtualLyricsRender(centerIndex);
}

function resetLineWordsHighlight(idx) {
    const words = wordElementsByLine[idx] || [];
    const highlights = wordHighlightElementsByLine[idx] || [];
    for (let i = 0; i < words.length; i++) {
        if (words[i]) {
            words[i].classList.remove('active', 'word-done');
        }
        if (highlights[i]) {
            highlights[i].style.setProperty('--reveal', '0%');
            highlights[i].classList.remove('done');
            highlights[i].style.clipPath = '';
        }
        if (words[i]) lastWordProgress.delete(words[i]);
    }
    detachLineSprite(idx);
}

/* ★ 焦点行向上滚出退场计时器表（防止切行首帧直接卸掉高亮发光，460ms 平滑褪去后再清零回归零层开销） */
const _leavingTimers = new Map();

function _cancelLeavingLine(idx) {
    const tid = _leavingTimers.get(idx);
    if (tid) {
        clearTimeout(tid);
        _leavingTimers.delete(idx);
    }
    const el = lineElements[idx];
    if (el) el.classList.remove('line-leaving');
}

function _beginLeavingLine(idx) {
    const el = lineElements[idx];
    if (!el) return;
    _cancelLeavingLine(idx);
    el.classList.remove('active');
    el.classList.add('line-leaving');
    const tid = setTimeout(() => {
        _leavingTimers.delete(idx);
        const curEl = lineElements[idx];
        if (curEl) curEl.classList.remove('line-leaving');
        if (idx !== activeLineIndex) resetLineWordsHighlight(idx);
    }, 460);
    _leavingTimers.set(idx, tid);
}

/* ★ 2026-11-19：彻底清除所有残留的旧 .line.active / .line-leaving（除 keepIdx 外）。
   后台桌面歌词同步修改过 activeLineIndex 或切回前台重置 activeLineIndex=-1 时，
   若不清理旧 .line.active，飞入模式会出现两句重叠且 querySelector 永远卡在旧句导致后续行全部变小。 */
function clearStaleActiveLines(keepIdx = -1, keepLeavingIdx = -1) {
    const sc = typeof document !== 'undefined' ? document.getElementById('lyricsScroll') : null;
    if (!sc) return;
    const stale = sc.querySelectorAll('.line.active, .line.line-leaving, .line.flyin-next');
    for (let k = 0; k < stale.length; k++) {
        const el = stale[k];
        const idx = parseInt(el.dataset.index, 10);
        el.classList.remove('flyin-next');
        if (idx === keepIdx) {
            if (!Number.isNaN(idx) && idx >= 0) _cancelLeavingLine(idx);
            continue;
        }
        /* 允许刚切换出的唯一退场行（.line-leaving）平滑完成 460ms 飞出，不与新行 .active 冲突 */
        if (idx === keepLeavingIdx && el.classList.contains('line-leaving')) {
            el.classList.remove('active');
            continue;
        }
        if (!Number.isNaN(idx) && idx >= 0) _cancelLeavingLine(idx);
        el.classList.remove('active', 'line-leaving');
        if (!Number.isNaN(idx) && idx >= 0) resetLineWordsHighlight(idx);
    }
}

function updateLyricsHighlight() {
            if (lyrics.length === 0 || lineElements.length === 0) return;
            const t = currentTime + lyricOffset;  /* 应用歌词偏移 */

            /* 二分查找当前活动行（O(log n)） */
            let newActiveIndex = -1;
            let lo = 0, hi = lyrics.length - 1;
            while (lo <= hi) {
                const mid = (lo + hi) >> 1;
                if (lyrics[mid].start <= t) {
                    newActiveIndex = mid;
                    lo = mid + 1;
                } else {
                    hi = mid - 1;
                }
            }
            if (newActiveIndex === -1) newActiveIndex = 0;

            const isWordcloudMode = playerContainer.classList.contains('view-wordcloud');
            const isFlyinMode = playerContainer.classList.contains('view-flyin');
            const isPvMode = playerContainer.classList.contains('view-pv');
            const isDedicatedVisMode = isPvMode
                || currentViewMode === 'tunnel'
                || currentViewMode === 'tempera'
                || !!(mainVisManager && mainVisManager.has(currentViewMode));

            /* 活动行变化：只更新旧/新活动行附近受影响的几行，避免全量遍历 */
            if (newActiveIndex !== activeLineIndex) {
                const oldIndex = activeLineIndex;
                activeLineIndex = newActiveIndex;

                /* ★ 切行时立即收起间奏三点并清除挤下边距——必须在计算滚动目标之前，
                   否则旧行的 margin-bottom 会撑大新行 offsetTop，导致滚动目标偏移 */
                hideLyricsGapDots();

                if (oldIndex >= 0 && lineElements[oldIndex]) {
                    if ((amNormalLyricsMode() || isFlyinMode) && !isWordcloudMode && !isDedicatedVisMode) {
                        /* ★ 默认/歌词/飞白模式：旧焦点行以 .line-leaving 平滑上浮失焦褪去，告别 0ms 硬撤 */
                        _beginLeavingLine(oldIndex);
                    } else {
                        _cancelLeavingLine(oldIndex);
                        lineElements[oldIndex].classList.remove('active');
                        resetLineWordsHighlight(oldIndex);
                    }
                } else {
                    /* oldIndex < 0（前台恢复或重渲染首帧）：强清 DOM 中可能残留的旧 .line.active */
                    clearStaleActiveLines(activeLineIndex);
                }
                /* 飞入模式严禁任意两行同时 .active，但保留刚退场的唯一 oldIndex 完成柔和淡出 */
                if (isFlyinMode) {
                    clearStaleActiveLines(activeLineIndex, oldIndex);
                }

                if (lineElements[activeLineIndex]) {
                    _cancelLeavingLine(activeLineIndex);
                    lineElements[activeLineIndex].classList.add('active');
                }

                /* ★ 独立全屏视觉模式：#lyricsScroll 隐藏，只需推进 activeLineIndex 供桌面歌词/底栏译文使用，
                   跳过隐藏 DOM 的虚拟滚动、行模糊与手机预览开销 */
                if (isDedicatedVisMode) {
                    if (typeof updateFlyinTranslation === 'function' && activeLineIndex >= 0 &&
                        (isPvMode || currentViewMode === 'tempera')) {
                        updateFlyinTranslation(activeLineIndex);
                    }
                    stopLyricsFxLoop();
                    return;
                }

                /* ★ P4：行变化时同步手机版歌词预览 */
                updateMobileLyricPreview();

                /* ★ 切行同步降尖峰：整页 blur 重排是切行瞬间"突然卡一下"的大头。
                   改为「可视窗口 ±14 行 + 顺延到下一帧」，当前帧只做高亮与行类切换，
                   模糊/虚拟滚动分摊到下一帧；远处行保持上次状态（屏幕外不可见）。 */
                if (!isUserScrolling && !isWordcloudMode && !isFlyinMode && !isDedicatedVisMode) {
                    scheduleLineVisualSync(activeLineIndex);
                }

                /* 飞入模式 / 词云模式：统一更新底部翻译/罗马音区域 */
                if (typeof updateFlyinTranslation === 'function' && activeLineIndex >= 0 &&
                    (isFlyinMode || isWordcloudMode)) {
                    updateFlyinTranslation(activeLineIndex);
                }

                if (isFlyinMode) {
                    flyinAutoScaleFont(lineElements[activeLineIndex]);
                } else if (isWordcloudMode) {
                    /* 词云模式：切行时立即通知镜头跟焦（含暂停/跳转态） */
                    updateWordcloudCamera(currentTime + lyricOffset);
                } else if (!isUserScrolling && appSettings.lyrics.autoScroll && lineElements[activeLineIndex]) {
                    /* ★ 耦合弹簧纵波：活动行切换由物理引擎接管——
                       大跳（seek>2.5s）瞬时吸附，正常切行走弹簧波（锚点+耦合力+冲量） */
                    const tNow = currentTime + lyricOffset;
                    const lineStart = (lyrics[activeLineIndex] && lyrics[activeLineIndex].start) || 0;
                    const bigJump = isNaN(tNow) || Math.abs(tNow - lineStart) > 2500;
                    waveSetActiveFromPlayback(activeLineIndex, bigJump);
                }
            }

            /* ★ 性能（2026-11-19）：独立全屏视觉模式下 #lyricsScroll 不可见，
               严禁每帧对隐藏的逐字 DOM 写 --reveal / classList，避免无谓样式失效与卡顿 */
            if (isDedicatedVisMode) {
                stopLyricsFxLoop();
                return;
            }

            /* 只更新当前活动行内的单词高亮，使用缓存的 .word-highlight 元素
               ★ 用户滚动时仍然更新逐字高亮，让用户看到当前播放进度 */
            let _highlightMutated = false;
            const _activeWords = wordElementsByLine[activeLineIndex] || [];
            const _activeHighlights = wordHighlightElementsByLine[activeLineIndex] || [];
            const _getWordTiming = (wordEl) => {
                let timing = _wordTimingCache.get(wordEl);
                if (timing === undefined) {
                    timing = { s: parseInt(wordEl.dataset.start) || 0, e: parseInt(wordEl.dataset.end) || 0 };
                    _wordTimingCache.set(wordEl, timing);
                }
                return timing;
            };
            /* 手动滚动浏览时立即卸下缓存精灵并清空当前行进度缓存，让真实 DOM 逐字高亮无缝接管，杜绝滚动期高亮冻结 */
            if (isUserScrolling) {
                if (!_spriteSuspendedForScroll) {
                    _spriteSuspendedForScroll = true;
                    releaseAllSprites();
                    for (let j = 0; j < _activeWords.length; j++) {
                        if (_activeWords[j]) lastWordProgress.delete(_activeWords[j]);
                    }
                }
            } else if (_spriteSuspendedForScroll) {
                _spriteSuspendedForScroll = false;
            }
            const _useSprite = (amNormalLyricsMode() || isWordcloudMode || isFlyinMode)
                && !isDedicatedVisMode
                && !isUserScrolling
                && updateActiveLineSprite(
                    activeLineIndex,
                    lineElements[activeLineIndex],
                    _activeWords,
                    _activeHighlights,
                    _getWordTiming,
                    t,
                    isFlyinMode ? { mode: 'flyin' } : null
                );
            if (_useSprite) {
                _recordLyricsPaintCommit();
            } else {
                const activeWords = _activeWords;
                const activeHighlights = _activeHighlights;
                for (let j = 0; j < activeWords.length; j++) {
                    const wordEl = activeWords[j];
                    const highlightEl = activeHighlights[j];
                    if (!highlightEl) continue;
                    /* ★ 性能（2026-09-20）：dataset 每帧读+parseInt 是字符串解析开销——
                       逐字时间轴解析一次后用 WeakMap 缓存（歌词重渲染时元素重建自动失效） */
                    const timing = _getWordTiming(wordEl);
                    const start = timing.s;
                    const end = timing.e;
                    /* ★ P1 性能：数值百分比 + 恒定盒。写入 --reveal（LTR mask 前沿）
                       或 clip-path（RTL），不再动画 width → 每帧零重排 */
                    let pct;
                    if (t < start) {
                        pct = 0;
                    } else if (t >= end) {
                        pct = 100;
                    } else if (end > start) {
                        /* ★ 量化到 0.5% 步进：240Hz 高刷下削减 4-5× 逐字 CSS 自定义属性样式失效，肉眼零阶梯 */
                        pct = Math.round(((t - start) / (end - start)) * 200) * 0.5;
                    } else {
                        /* ★ 兜底（2026-09-26）：end==start 的零长词元（真实逐字源里也存在，
                           非合成路径独有）pct 只能是 0 或 100。此前除零产出 NaN，
                           lastWordProgress 以 NaN 作键永不命中 → 每帧重写 mask → 英文歌整行卡顿 */
                        pct = 100;
                    }
                    const previousPct = lastWordProgress.get(wordEl);
                    /* 不变且已点亮的词无需再跨 DOM 查 class；0% 可能刚跨过开唱点，仍允许上浮。 */
                    if (pct > 0 && previousPct === pct) continue;
                    /* 一旦开始演唱就上浮并保持（Apple Music 风格，不再回落） */
                    if (t >= start && !wordEl.classList.contains('active')) {
                        wordEl.classList.add('active');
                        /* 情感词也逐字符上浮，不整组同时激活 */
                    }
                    /* 跳过未变化的目标值，避免无谓的样式写入与重绘 */
                    if (previousPct === pct) continue;
                    if (highlightEl.classList.contains('rtl-highlight')) {
                        /* ★ 上下负 inset 外扩（2026-09-20 首修 0.4em；2026-09-26 按实测墨迹
                           改为上 0.7em / 下 0.5em，与 base.css .word-highlight 同步）：
                           inset 正值/零值会裁掉字形上伸下伸（g/j/y/f 不全） */
                        highlightEl.style.clipPath = `inset(-0.7em 0 -0.5em ${100 - pct}%)`;
                    } else {
                        /* ★ 2026-09-27：pct>=100 时写 120% 而非 100%，配套删除 base.css
                           .done 的 mask-image:none——此前每词唱完瞬间 .done 移除 mask-image，
                           整层 mask 重栅格化（切换 mask 比更新变量贵一个量级），英文每秒
                           唱完 2-4 词 = 每秒 2-4 次整词层重栅格，是默认/歌词模式英文卡顿
                           的一大来源。mask 常驻后前沿推到出界实现同等视觉且零额外栅格化。
                           ★ 2026-09-28 修正：120% 在窄字符上出界假设不成立——渐变起点
                           calc(120% - 14px) 只有在元素宽 > 70px 时才超出 100%，普通字号
                           的字符（20-60px 宽）右侧会残留 14px 暗渐变带（用户实测反馈
                           「每个字符右边都发暗」）。改写 300%：宽 > 7px 即出界，覆盖全部
                           歌词字符，保持零重栅格化。 */
                        highlightEl.style.setProperty('--reveal', (pct >= 100 ? 500 : pct) + '%');
                    }
                    /* 完全高亮后添加 done 移除前沿渐变，并同步父词 .word-done（替代高成本 :has(.word-highlight.done)） */
                    if (pct >= 100) {
                        highlightEl.classList.add('done');
                        wordEl.classList.add('word-done');
                    } else {
                        highlightEl.classList.remove('done');
                        wordEl.classList.remove('word-done');
                    }
                    lastWordProgress.set(wordEl, pct);
                    _highlightMutated = true;
                }
            }
            if (_highlightMutated) _recordLyricsPaintCommit();

            const _useWc = playerContainer.classList.contains('view-wordcloud');
            const _useFl = playerContainer.classList.contains('view-flyin');
            if (!_useWc && !_useFl && !amNormalLyricsMode()) releaseAllSprites();
            /* 词云模式：逐帧跟随当前词/句更新镜头，确保丝滑平移与居中缩放。
               ★ 移除原 >=16ms/33ms 时间门槛：旧门槛在 60Hz（16.6ms 抖动）与 120Hz+ 屏幕上会
                 稳定隔帧丢帧（30fps/1-2-1-2 节拍顿挫）；当前相机更新已零回流、纯合成器写入，
                 仅在极简软件渲染（intervalMs >= 80）保留轻节流即可。 */
            if (playerContainer.classList.contains('view-wordcloud') && _wcPerf.enabled) {
                if (_wcPerf.intervalMs >= 80) {
                    const now = performance.now();
                    if (now - _wcLastWrite >= _wcPerf.intervalMs) {
                        _wcLastWrite = now;
                        updateWordcloudCamera(t);
                    }
                } else {
                    updateWordcloudCamera(t);
                }
            }

            /* 默认/歌词模式：弹簧滚动 + 行间三点由常驻 rAF 驱动（ensureLyricsFxLoop），
               仅真正隐藏/最小化（TIER_HIDDEN）不自启，失焦但窗口可见（TIER_IDLE）保持流畅运行 */
            if (!_isBgHiddenDoc()) {
                ensureLyricsFxLoop();
            }
        }

/* ★ 词云模式性能分档消费：相机跟焦开关与节流
   由 180-boot-config.applyPerformanceProfile 调用。 */
let _wcPerf = { enabled: true, intervalMs: 0 };
let _wcLastWrite = 0;
/* ★ 逐字时间轴解析缓存（updateLyricsHighlight 每帧消费，见上方 ★ 性能注释） */
const _wordTimingCache = new WeakMap();
function wordcloudApplyPerf(profile = {}) {
    const w = profile.wordcloud || {};
    const v = profile.vfx || {};
    _wcPerf = {
        enabled: v.wcParticles !== false,
        intervalMs: (parseInt(w.updateIntervalMs) || 0)
    };
    _wcLastWrite = 0;
}

function notifyLyricWaveConfigChanged() {
    if (wave && wave.inited) {
        wave._layoutDirty = true;
        wave._wpCachedAt = 0;
        wave._settledFrames = 0;
    }
    if (!_isBgHiddenDoc()) ensureLyricsFxLoop();
}

export { cleanupWordCloud, clearStaleActiveLines, ensureLyricsFxLoop as startLyricsFxLoop, isLyricsFxLoopRunning, notifyLyricWaveConfigChanged, snapLyricsWaveOnResume, stopLyricsFxLoop, updateLyricsHighlight, updateWordcloudCamera, wordcloudApplyPerf };
