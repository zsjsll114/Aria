/* ============================================================
 * ui/modeTransition.js — 轻量无卡顿歌词舞台切换动效（仅作用于舞台层，绝不遮挡壳层 UI）
 *
 * 设计原则：
 *   1. 绝不铺全屏不透明幕布、绝不覆盖标题栏/侧栏/底栏/右上角按钮；
 *   2. 先同步完成模式挂载，再经双 rAF 等首帧 DOM/Canvas 就绪后启动动效，避免初始化掉帧卡顿；
 *   3. 仅对新挂载的舞台子节点做纯 GPU 合成器动效（transform + opacity，无 clip-path、无重排）：
 *      按目标家族微调空间入场轨迹（纵深缩放 / 横向折页 / 竖向滑入），丝滑且克制。
 * ============================================================ */

const SPATIAL_MODES = new Set(['wordcloud', 'tunnel', 'dimension', 'prism']);
const KINETIC_MODES = new Set(['pv', 'astrolabe', 'focalcut', 'automaton']);
const EDITORIAL_MODES = new Set(['linebreak', 'echomap', 'mist', 'letterpress', 'jizura', 'vitrail', 'tempera', 'sumi', 'hakoniwa', 'voxelium']);

/**
 * 根据目标模式返回对应空间入场类型。
 * @param {string} mode
 * @returns {'iris' | 'shutter' | 'folio' | 'glide'}
 */
export function resolveModeTransitionStyle(mode) {
    const m = String(mode || '').toLowerCase();
    if (SPATIAL_MODES.has(m)) return 'iris';
    if (KINETIC_MODES.has(m)) return 'shutter';
    if (EDITORIAL_MODES.has(m)) return 'folio';
    return 'glide';
}

function shouldSkipTransition() {
    if (typeof document === 'undefined' || typeof window === 'undefined') return true;
    try {
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return true;
    } catch { /* 忽略不支持 matchMedia 的环境 */ }
    const html = document.documentElement;
    const body = document.body;
    if (html && html.classList.contains('is-software-renderer')) return true;
    if (body && (body.classList.contains('perf-low') || body.classList.contains('perf-minimal'))) return true;
    return false;
}

/**
 * 定位新模式对应的实际歌词舞台节点（严格避开顶栏/侧栏/底栏/控制按钮）。
 * @param {HTMLElement} stageEl
 * @param {string} toMode
 * @returns {HTMLElement | null}
 */
function findIncomingStageNode(stageEl, toMode) {
    if (!stageEl || typeof stageEl.querySelector !== 'function') return null;
    if (toMode === 'pv') {
        return stageEl.querySelector('#pvViewContainer');
    }
    if (toMode === 'tempera') {
        return stageEl.querySelector('#temperaViewContainer');
    }
    if (toMode === 'tunnel') {
        return stageEl.querySelector('#tunnelViewContainer, .tunnel-view-container');
    }
    if (toMode === 'cover' || toMode === 'lyrics' || toMode === 'flyin' || toMode === 'wordcloud') {
        return stageEl.querySelector('.lyrics-area-wrapper') || stageEl.querySelector('.lyrics-container');
    }
    return stageEl.querySelector(`.visualizer-stage-${toMode}`) || stageEl.querySelector('.visualizer-stage');
}

let _txGen = 0;
/** @type {Animation | null} */
let _activeAnim = null;
/** @type {HTMLElement | null} */
let _activeTarget = null;
let _raf1 = 0;
let _raf2 = 0;

function cancelActive() {
    if (_raf1) { cancelAnimationFrame(_raf1); _raf1 = 0; }
    if (_raf2) { cancelAnimationFrame(_raf2); _raf2 = 0; }
    if (_activeAnim) {
        try { _activeAnim.cancel(); } catch { /* 动画已结束忽略 */ }
        _activeAnim = null;
    }
    if (_activeTarget && _activeTarget.style) {
        _activeTarget.style.opacity = '';
        _activeTarget.style.transform = '';
    }
    _activeTarget = null;
}

/**
 * 执行无遮挡、无卡顿的歌词舞台切换入场动效。
 * @param {{
 *   fromMode: string,
 *   toMode: string,
 *   stageEl: HTMLElement | null,
 *   performSwitch: () => void,
 *   immediate?: boolean,
 * }} opts
 */
export function runModeSwitchTransition({ fromMode, toMode, stageEl, performSwitch, immediate = false }) {
    if (typeof performSwitch !== 'function') return;

    const gen = ++_txGen;
    cancelActive();

    /* 1. 立即同步切换模式（零延迟等待、零全屏遮罩黑屏） */
    performSwitch();

    if (
        immediate
        || !fromMode
        || fromMode === toMode
        || !stageEl
        || shouldSkipTransition()
    ) {
        return;
    }

    const style = resolveModeTransitionStyle(toMode);
    let fromTf = 'translate3d(0, 12px, 0) scale(0.988)';
    if (style === 'iris') {
        fromTf = 'scale(0.962)';
    } else if (style === 'shutter') {
        fromTf = 'translate3d(0, 14px, 0) scale(1.018)';
    } else if (style === 'folio') {
        fromTf = 'translate3d(-16px, 0, 0) scale(0.99)';
    }

    /* 2. 在挂载完成的同一帧即刻预置入场初态（消除旧版先闪显一帧再归零的闪烁），下帧平滑 GPU 推入 */
    const immediateTarget = findIncomingStageNode(stageEl, toMode);
    if (immediateTarget && immediateTarget.style) {
        _activeTarget = immediateTarget;
        immediateTarget.style.opacity = '0';
        immediateTarget.style.transform = fromTf;
    }

    _raf1 = requestAnimationFrame(() => {
        _raf1 = 0;
        if (gen !== _txGen) return;
        const target = (immediateTarget && immediateTarget.isConnected)
            ? immediateTarget
            : findIncomingStageNode(stageEl, toMode);
        if (!target || typeof target.animate !== 'function') {
            cancelActive();
            return;
        }
        if (target !== _activeTarget && target.style) {
            if (_activeTarget && _activeTarget.style) {
                _activeTarget.style.opacity = '';
                _activeTarget.style.transform = '';
            }
            _activeTarget = target;
            target.style.opacity = '0';
            target.style.transform = fromTf;
        }

        _raf2 = requestAnimationFrame(() => {
            _raf2 = 0;
            if (gen !== _txGen || !target.isConnected) {
                cancelActive();
                return;
            }
            const anim = target.animate(
                [
                    { opacity: 0, transform: fromTf },
                    { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
                ],
                {
                    duration: 240,
                    easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                    fill: 'none',
                }
            );
            _activeAnim = anim;
            target.style.opacity = '';
            target.style.transform = '';
            anim.onfinish = () => {
                if (gen === _txGen) {
                    _activeAnim = null;
                    _activeTarget = null;
                }
            };
        });
    });
}
