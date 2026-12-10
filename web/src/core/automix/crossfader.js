/* ============================================================
 * core/automix/crossfader.js — Apple Music 级 DJ 交叉执行器（Automix Phase 2+）
 *
 * 状态机：
 *   IDLE → armCrossfade() → ARMED →（可选静默 pre-roll 预唤醒 B 解码管线）
 *        → startCrossing() → CROSSING
 *        →（进度越过交接点）→ onSwapPoint →（app 层提前做角色顶替）
 *        →（曲线走完）→ onSwapped →（收尾并复位速率/滤波）→ IDLE
 *   任何状态可 abort(reason) → B 静音暂停、A 恢复交叉前增益与速率 → IDLE
 *
 * Phase 2+ 核心升级：
 *   1. 修复时间分母（T = overlapMs，因 A 按基准速度走）+ Tempo Release 平滑回弹至目标速率
 *   2. Per-Deck DJ 通道条 AudioParam 精确曲线：
 *      - Bass Swap（~50% 交接瞬间完成 120Hz 低频接力，消除双底鼓浑浊）
 *      - High-Pass Sweep（A 缓升切低频） + Low-Pass Sweep（B 渐开高频入场）
 *      - Presence Duck（1.8kHz 中频微凹陷，防止主唱人声冲突）
 *      - 跨曲 K-加权响度平衡（gainBalanceB 平滑并入终态）
 *   3. Pre-Roll 静默起播 + 实时拍相 PLL 微调（入场前 35% 自动将 B 鼓点锁入 A 的拍格）
 *   4. 冷结尾（abrupt）可选 4 拍 AudioBuffer 器乐 Loop 延展（失败则无感回退标准淡出）
 * ============================================================ */
import { logInfo, logWarn, logCatch } from '../../services/log.js';
import { ensureDeckSource, getEqAudioContext, getEqMixBus, resetDeckStrip } from '../equalizer.js';
import { cancelAllFades } from '../fadeController.js';
import { volumePercentToGain } from '../../utils/volumeCurve.js';

export const CROSSFADER_IDLE = 'IDLE';
export const CROSSFADER_ARMED = 'ARMED';
export const CROSSFADER_CROSSING = 'CROSSING';

/** 交接点默认值：进度过半即视为「已切歌」。 */
export const CROSSFADE_SWAP_AT = 0.5;

/**
 * 等功率交叉增益：gainA=cos(θ)、gainB=sin(θ)，θ=p·π/2。
 * @param {number} p 进度 0~1
 * @returns {{gainA:number, gainB:number}}
 */
export function equalPowerGains(p) {
    if (p >= 1) return { gainA: 0, gainB: 1 };
    if (p <= 0) return { gainA: 1, gainB: 0 };
    const th = (p * Math.PI) / 2;
    return { gainA: Math.cos(th), gainB: Math.sin(th) };
}

/** Smoothstep 插值：保证倍速回弹起止零斜率，消除变速瞬间感 */
function smoothstep01(x) {
    const t = Math.max(0, Math.min(1, x));
    return t * t * (3 - 2 * t);
}

/** @param {number} v @param {number} lo @param {number} hi */
function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
}

/** 提取相对周期的归一化有符号相位差 ∈ [-0.5, +0.5) */
export function wrappedPhaseError(posMsA, anchorMsA, periodMsA, posMsB, anchorMsB, periodMsB) {
    if (!(periodMsA > 150) || !(periodMsB > 150)) return 0;
    const mod1 = (x) => ((x % 1) + 1) % 1;
    const phA = mod1((posMsA - anchorMsA) / periodMsA);
    const phB = mod1((posMsB - anchorMsB) / periodMsB);
    let d = phB - phA;
    if (d >= 0.5) d -= 1;
    if (d < -0.5) d += 1;
    return d;
}

/* ---------------- 模块状态 ---------------- */
/** @type {any} */
let _deps = null;
let _phase = CROSSFADER_IDLE;
let _gen = 0;
/** @type {any} */
let _plan = null;
/** @type {{a: any, b: any}|null} */
let _decks = null;
/** @type {{ recA: any, recB: any, gainA: any, gainB: any }|null} */
let _chans = null;
let _aResumeGain = 1;
let _aResumeVol = 1;
let _targetEndRate = 1;
let _initialMatchRate = 1;
/** @type {[any, string, Function]|null} */
let _bCanplayProbe = null;
/** @type {Array<{ host: any, type: string, fn: Function }>} */
let _probeBindings = [];
/** @type {any} */
let _loopRaf = null;
/** @type {any} */
let _finishTimer = null;
let _progress = 0;
let _swapPointFired = false;
let _prerollActive = false;
let _lastSwapTs = 0;
/** @type {{ src: any, gain: any, hpf: any, lowShelf: any, endSec: number, started: boolean, stopped: boolean }|null} */
let _tailLoop = null;
const CURVE_STEPS = 32;

/**
 * 注入依赖（全部可替换，node 单测注入 stub）。
 * @param {any} deps
 */
export function initCrossfader(deps) {
    _deps = Object.assign({
        now: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
        schedule: (fn, ms) => setTimeout(fn, ms),
        cancelScheduled: (h) => clearTimeout(h),
        raf: (fn) => (typeof requestAnimationFrame === 'function'
            ? requestAnimationFrame(fn)
            : setTimeout(() => fn(Date.now()), 16)),
        caf: (h) => (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(h) : clearTimeout(h)),
        setElementVolume: (el, v) => { try { el.volume = Math.max(0, Math.min(1, v)); } catch (e) { logCatch('crossfader', e); } },
        onSwapPoint: () => {},
        onProgress: () => {},
        onSwapped: () => {},
        onAborted: () => {},
        getLoopAudioBuffer: null,
    }, deps || {});
}

export function crossfaderPhase() {
    return _phase;
}

export function crossfadeProgress() {
    return _phase === CROSSFADER_CROSSING ? _progress : null;
}

export function crossfadeStyle() {
    return (_phase === CROSSFADER_CROSSING || _phase === CROSSFADER_ARMED) && _plan ? (_plan.style || null) : null;
}

export function crossfaderGeneration() {
    return _gen;
}

export function automixSwapJustCompleted(winMs = 2000) {
    return _lastSwapTs > 0 && (Date.now() - _lastSwapTs) < winMs;
}

function _readBasePlaybackRate() {
    try {
        const r = (typeof globalThis !== 'undefined' && typeof globalThis.currentPlaybackRate === 'number')
            ? globalThis.currentPlaybackRate : 1;
        return Number.isFinite(r) && r >= 0.5 && r <= 2.0 ? r : 1;
    } catch { return 1; }
}

/**
 * ARM：登记交叉计划，此时 scheduler 已完成 B 预载。
 * @param {any} plan
 * @returns {boolean}
 */
export function armCrossfade(plan) {
    if (_phase !== CROSSFADER_IDLE || !_deps) return false;
    if (!plan || !(plan.overlapMs > 0)) return false;
    const baseRate = (plan.baseRate > 0 && plan.baseRate <= 2) ? plan.baseRate : _readBasePlaybackRate();
    const matchFactor = (plan.rate > 0 && plan.rate <= 2) ? plan.rate : 1;
    _targetEndRate = baseRate;
    _initialMatchRate = clamp(baseRate * matchFactor, 0.5, 2.0);
    _plan = {
        overlapMs: plan.overlapMs,
        rate: matchFactor,
        rateReleaseAt: (plan.rateReleaseAt > 0.2 && plan.rateReleaseAt < 0.95) ? plan.rateReleaseAt : 0.56,
        introOffsetMs: Math.max(0, plan.introOffsetMs || 0),
        swapAt: (plan.swapAt > 0 && plan.swapAt < 1) ? plan.swapAt : CROSSFADE_SWAP_AT,
        style: plan.style || 'phrase-breath',
        verdict: plan.verdict || 'segue',
        gainBalanceB: Number.isFinite(plan.gainBalanceB) ? clamp(plan.gainBalanceB, 0.55, 1.45) : 1,
        harmonic: plan.harmonic || null,
        loopBarA: plan.loopBarA || null,
        loopAudioBuffer: plan.loopAudioBuffer || null,
        beatSync: plan.beatSync || null,
        fx: plan.fx || {
            useEq: true,
            bassSwapAt: null,
            hpfStartHz: 18,
            hpfEndHz: 200,
            lpfStartHz: 6000,
            lpfEndHz: 22000,
            presenceDuckDb: 0,
            preRollMs: 0,
        },
    };
    _progress = 0;
    _swapPointFired = false;
    _prerollActive = false;
    _tailLoop = null;
    _phase = CROSSFADER_ARMED;
    _armInterveneProbes();
    return true;
}

/** 绑一个干预探针并按绑定表登记。 */
function _bindProbe(host, type, fn) {
    try {
        host.addEventListener(type, fn);
        _probeBindings.push({ host, type, fn });
    } catch (e) { logCatch('crossfader', e); }
}

/** A 的干预探针：ARMED/CROSSING 全程有效。 */
function _armInterveneProbes() {
    const decks = _deps.getDecks && _deps.getDecks();
    if (!decks || !decks.a) return;
    const host = decks.a;
    const onIntervene = (ev) => {
        if (_phase === CROSSFADER_IDLE) return;
        try { if (ev && ev.type === 'pause' && host.ended) return; } catch (e) { logCatch('crossfader', e); }
        /* 若已部署 4 拍 Loop 延展且 A 已交接至 Loop，A 自然停尾或 ended 不算人为干预 */
        if (_tailLoop && _tailLoop.started && ev && ev.type === 'pause') return;
        abortCrossfade(`user-intervene:${ev && ev.type}`);
    };
    for (const type of ['pause', 'seeking', 'emptied']) _bindProbe(host, type, onIntervene);
}

/** B 的干预探针：只在交接点之后生效。 */
function _armBInterveneProbe() {
    const decks = _decks || (_deps && _deps.getDecks && _deps.getDecks());
    if (!decks || !decks.b) return;
    _bindProbe(decks.b, 'pause', () => {
        if (_phase === CROSSFADER_IDLE) return;
        if (!_swapPointFired) return;
        abortCrossfade('user-intervene:pause-b');
    });
}

export function waitForShadowCanplay() {
    if (_phase !== CROSSFADER_ARMED || !_deps) return false;
    const decks = _deps.getDecks && _deps.getDecks();
    if (!decks || !decks.b) return false;
    const gen = _gen;
    const fn = () => {
        if (gen !== _gen) return;
        _clearCanplayProbe();
        startCrossing();
    };
    _bCanplayProbe = [decks.b, 'canplay', fn];
    decks.b.addEventListener('canplay', fn, { once: true });
    return true;
}

function _clearCanplayProbe() {
    if (_bCanplayProbe) {
        const [el, type, fn] = _bCanplayProbe;
        try { el.removeEventListener(type, fn); } catch (e) { logCatch('crossfader', e); }
        _bCanplayProbe = null;
    }
}

/**
 * ARM 预就绪阶段提前完成 B 的高成本操作（提前 15~25s，绝不在混音开始瞬间做）：
 *   1. 提前接入 Web Audio `MediaElementAudioSourceNode` + 通道条并将 gain 归 0
 *   2. 提前设定 `preservesPitch` 与初始对拍倍速（初始化 WSOLA 缓冲）
 *   3. 提前将解码头定位到目标起点，消除交叉起点瞬间的 seek 停顿
 * @returns {boolean}
 */
export function prepareShadowDeck() {
    if (_phase !== CROSSFADER_ARMED || !_deps || !_plan) return false;
    const decks = _deps.getDecks && _deps.getDecks();
    if (!decks || !decks.b) return false;
    const b = decks.b;
    try {
        if (Math.abs(_initialMatchRate - 1) > 1e-4) {
            b.preservesPitch = true;
            b.playbackRate = _initialMatchRate;
        }
        const recB = ensureDeckSource(b);
        if (recB && recB.gain) {
            const t = _ctxNow();
            recB.gain.gain.cancelScheduledValues(t);
            recB.gain.gain.setValueAtTime(0, t);
            _deps.setElementVolume(b, _userGain());
        }
        /* 若前置静音足够长允许 Pre-Roll（≥850ms），提前落到 preRoll 起点，后续无需再次 seek */
        const leadMs = (_plan.fx && _plan.fx.preRollMs) || 0;
        const targetMs = (_plan.introOffsetMs >= Math.max(leadMs + 150, 850))
            ? (_plan.introOffsetMs - Math.min(700, leadMs))
            : _plan.introOffsetMs;
        if (targetMs >= 150) {
            const targetSec = targetMs / 1000;
            if (Math.abs((b.currentTime || 0) - targetSec) > 0.12) {
                b.currentTime = targetSec;
            }
        }
        return true;
    } catch (e) {
        logCatch('crossfader', e);
        return false;
    }
}

/**
 * ARMED 期静默 Pre-Roll：仅当目标入口 ≥ 850ms 时才提前 ~700ms 静音起播并直通穿入；
 * 对 0ms 开场的歌曲不提前偷跑，避免在开始瞬间被迫倒回 seek(0) 导致卡顿。
 * @param {number} [leadMs] 提前量（毫秒，默认 700ms）
 * @returns {boolean}
 */
export function prerollShadow(leadMs = 700) {
    if (_phase !== CROSSFADER_ARMED || _prerollActive || !_deps || !_plan) return false;
    /* ★ 关键止卡：开场无前置可退空间时禁止 pre-roll（否则 startCrossing 被迫 seek 回 0s 重解码！） */
    const effectiveLead = Math.max(250, leadMs);
    if ((_plan.introOffsetMs || 0) < effectiveLead + 150) return false;

    const decks = _deps.getDecks && _deps.getDecks();
    if (!decks || !decks.b) return false;
    const b = decks.b;
    const gen = _gen;
    const targetSec = Math.max(0, (_plan.introOffsetMs - effectiveLead) / 1000);

    try {
        if (_initialMatchRate !== 1) {
            b.preservesPitch = true;
            b.playbackRate = _initialMatchRate;
        }
        const recB = ensureDeckSource(b);
        if (recB && recB.gain) {
            const t = _ctxNow();
            recB.gain.gain.cancelScheduledValues(t);
            recB.gain.gain.setValueAtTime(0, t);
            _deps.setElementVolume(b, _userGain());
        } else {
            _deps.setElementVolume(b, 0);
        }
        if (Math.abs((b.currentTime || 0) - targetSec) > 0.15) {
            b.currentTime = targetSec;
        }
        const p = typeof b.play === 'function' ? b.play() : null;
        if (p && typeof p.catch === 'function') {
            p.catch(() => {
                if (gen === _gen && _phase === CROSSFADER_ARMED) _prerollActive = false;
            });
        }
        _prerollActive = true;
        return true;
    } catch (e) {
        logCatch('crossfader', e);
        return false;
    }
}

/**
 * 进入 CROSSING：B 起播并铺设等功率 + DJ 通道条自动化曲线 + PLL 拍相微调。
 * @returns {boolean}
 */
export function startCrossing() {
    if (_phase !== CROSSFADER_ARMED || !_deps) return false;
    const decks = _deps.getDecks && _deps.getDecks();
    if (!decks || !decks.a || !decks.b) { abortCrossfade('no-decks'); return false; }
    const gen = ++_gen;
    _decks = decks;
    const { a, b } = decks;

    /* 彻底清除在途普通淡入淡出，避免与交叉曲线争抢元素 volume */
    try { cancelAllFades(); } catch (e) { logCatch('crossfader', e); }

    /* 写入初始对拍倍速（相对于 _targetEndRate）：随后在后半程平滑回弹至基准速度 */
    if (Math.abs(_initialMatchRate - 1) > 1e-4 || Math.abs((b.playbackRate || 1) - _initialMatchRate) > 1e-4) {
        try {
            b.preservesPitch = true;
            b.playbackRate = _initialMatchRate;
        } catch (e) { logCatch('crossfader', e); }
    }

    const recA = ensureDeckSource(a);
    const recB = ensureDeckSource(b);
    _chans = (recA && recB) ? { recA, recB, gainA: recA.gain, gainB: recB.gain } : null;
    if (_chans) {
        _aResumeGain = 1;
        try { _aResumeGain = _chans.gainA.gain.value; } catch (e) { logCatch('crossfader', e); }
        /* 先把 B 增益压到 0 再对齐元素音量并通知进度 0（让 body.automix-crossing 在 b.play 前落位） */
        try {
            const nowT = _ctxNow();
            _chans.gainB.gain.cancelScheduledValues(nowT);
            _chans.gainB.gain.setValueAtTime(0, nowT);
            _deps.setElementVolume(b, _userGain());
        } catch (e) { logCatch('crossfader', e); }
    } else {
        _aResumeVol = a.volume;
        try { _deps.setElementVolume(b, 0); } catch (e) { logCatch('crossfader', e); }
        logWarn('crossfader', 'EQ 图不可用，交叉降级为元素 volume 路径');
    }

    _phase = CROSSFADER_CROSSING;

    /* 起播 B：已在 target 附近时不强行重置 currentTime（避免无意义的 seeking 解码刷新卡顿） */
    const targetSec = (_plan.introOffsetMs || 0) / 1000;
    if (!_prerollActive || b.paused) {
        try {
            if (Math.abs((b.currentTime || 0) - targetSec) > 0.12) {
                b.currentTime = targetSec;
            }
        } catch (e) { logCatch('crossfader', e); }
        const playResult = typeof b.play === 'function' ? b.play() : null;
        if (playResult && typeof playResult.catch === 'function') {
            playResult.catch(() => {
                if (gen === _gen) abortCrossfade('b-play-failed');
            });
        }
    }
    _prerollActive = false;
    if (gen !== _gen) return false;

    const T = _plan.overlapMs;   /* ★ A 走真实时钟基准，不再除以 B 的 rate */
    _armBInterveneProbe();

    const writeFn = _chans ? _startGainCurve(gen, T) : _makeVolumeWriteFn();
    _maybePrepareTailLoop(gen, T);
    _startCrossingLoop(gen, T, writeFn);

    _finishTimer = _deps.schedule(() => { if (gen === _gen) _complete(gen); }, T + 280);
    logInfo('crossfader', `交叉开始 [${_plan.style}]（${_chans ? 'GainNode+DSP' : 'volume'}，T=${Math.round(T)}ms，rate=${_plan.rate.toFixed(4)}，balB=${_plan.gainBalanceB.toFixed(2)}）`);
    return true;
}

/** 若计划为 loop-extend 且拿得到 AudioBuffer，则在 A 到达小节尾时接管器乐 Loop 延展。 */
function _maybePrepareTailLoop(gen, T) {
    if (!_chans || !_plan || _plan.style !== 'loop-extend' || !_plan.loopBarA) return;
    const ctx = getEqAudioContext();
    const mixBus = getEqMixBus();
    const buf = _plan.loopAudioBuffer
        || (typeof _deps.getLoopAudioBuffer === 'function' ? _deps.getLoopAudioBuffer() : null);
    if (!ctx || !mixBus || !buf || typeof ctx.createBufferSource !== 'function') return;
    const bar = _plan.loopBarA;
    const loopStart = Math.max(0, bar.startMs / 1000);
    const loopEnd = Math.min(buf.duration || 0, bar.endMs / 1000);
    if (loopEnd - loopStart < 0.8) return;
    _tailLoop = {
        src: null,
        gain: null,
        hpf: null,
        lowShelf: null,
        endSec: loopEnd,
        started: false,
        stopped: false,
    };
    const triggerLoop = () => {
        if (gen !== _gen || !_tailLoop || _tailLoop.started || _tailLoop.stopped) return;
        try {
            const cTime = _ctxNow();
            const src = ctx.createBufferSource();
            src.buffer = buf;
            src.loop = true;
            src.loopStart = loopStart;
            src.loopEnd = loopEnd;
            const hpf = ctx.createBiquadFilter();
            hpf.type = 'highpass';
            hpf.frequency.value = Math.max(18, _plan.fx.hpfEndHz * 0.65);
            const lowShelf = ctx.createBiquadFilter();
            lowShelf.type = 'lowshelf';
            lowShelf.frequency.value = 120;
            lowShelf.gain.value = -10;
            const g = ctx.createGain();
            const curG = _chans && _chans.gainA ? _chans.gainA.gain.value : 0.4;
            const remainT = Math.max(0.4, (T * (1 - _progress)) / 1000);
            g.gain.setValueAtTime(curG, cTime);
            g.gain.linearRampToValueAtTime(0, cTime + remainT);

            src.connect(hpf);
            hpf.connect(lowShelf);
            lowShelf.connect(g);
            g.connect(mixBus);
            src.start(cTime, loopStart);
            src.stop(cTime + remainT + 0.05);

            /* 切断原生 <audio> A 尾部突兀声响并停住元素，交由纯净 Loop 淡完剩余半程 */
            if (_chans && _chans.gainA) {
                _chans.gainA.gain.cancelScheduledValues(cTime);
                _chans.gainA.gain.setValueAtTime(0, cTime);
            }
            if (_decks && _decks.a && typeof _decks.a.pause === 'function') {
                _decks.a.pause();
            }
            _tailLoop.src = src;
            _tailLoop.gain = g;
            _tailLoop.hpf = hpf;
            _tailLoop.lowShelf = lowShelf;
            _tailLoop.started = true;
            logInfo('crossfader', `4拍 Loop 尾声延展接管：${loopStart.toFixed(2)}s~${loopEnd.toFixed(2)}s`);
        } catch (e) {
            logCatch('crossfader', e);
            _teardownTailLoop();
        }
    };
    _tailLoop.trigger = triggerLoop;
}

function _teardownTailLoop() {
    if (!_tailLoop) return;
    _tailLoop.stopped = true;
    try { if (_tailLoop.src && typeof _tailLoop.src.stop === 'function') _tailLoop.src.stop(); } catch (e) { logCatch('crossfader', e); }
    for (const n of [_tailLoop.src, _tailLoop.hpf, _tailLoop.lowShelf, _tailLoop.gain]) {
        if (n && typeof n.disconnect === 'function') {
            try { n.disconnect(); } catch (e) { logCatch('crossfader', e); }
        }
    }
    _tailLoop = null;
}

/**
 * CROSSING 主驱动：曲线写入（若需）+ PLL 实时拍相微调 + Tempo Release 回弹 + 交接通知。
 */
function _startCrossingLoop(gen, T, writeFn) {
    const t0 = _deps.now();
    const swapAt = _plan.swapAt || CROSSFADE_SWAP_AT;
    const releaseAt = _plan.rateReleaseAt || 0.56;
    const bs = _plan.beatSync;
    let lastRateApplied = _initialMatchRate;
    let lastRateWriteTs = t0;

    const step = () => {
        if (gen !== _gen || _phase !== CROSSFADER_CROSSING) return;
        const nowMs = _deps.now();
        const p = Math.min(1, Math.max(0, (nowMs - t0) / T));
        _progress = p;

        if (_tailLoop && !_tailLoop.started && !_tailLoop.stopped && _decks && _decks.a) {
            if ((_decks.a.currentTime || 0) >= _tailLoop.endSec - 0.04) {
                _tailLoop.trigger();
            }
        }

        if (writeFn) { try { writeFn(p); } catch (e) { logCatch('crossfader', e); } }

        /* 动态倍速控制（节流 ≥0.005 且间隔 ≥90ms，防止 WSOLA 时域拉伸器每帧频繁重填充造成破音/顿挫） */
        if (_decks && _decks.b && _plan) {
            let desiredRate = _initialMatchRate;
            const hasRateWork = Math.abs(_initialMatchRate - _targetEndRate) > 1e-4;
            if (p >= releaseAt) {
                const k = smoothstep01((p - releaseAt) / Math.max(0.05, 0.96 - releaseAt));
                desiredRate = _initialMatchRate + (_targetEndRate - _initialMatchRate) * k;
            } else if (bs && _plan.verdict === 'beatmatch' && p < 0.36 && _decks.a) {
                const posA = (_decks.a.currentTime || 0) * 1000;
                const posB = (_decks.b.currentTime || 0) * 1000;
                const err = wrappedPhaseError(posA, bs.anchorAMs, bs.periodAMs, posB, bs.anchorBMs, bs.periodBMs);
                if (Math.abs(err) > 0.045 && Math.abs(err) < 0.40) {
                    const nudge = clamp(1 - err * 0.12, 0.975, 1.025);
                    desiredRate = clamp(_initialMatchRate * nudge, 0.5, 2.0);
                }
            }
            const stepThreshold = p >= 0.96 ? 0.0005 : 0.005;
            const timeOk = p >= 0.96 || (nowMs - lastRateWriteTs) >= 90;
            if ((hasRateWork || bs) && timeOk && Math.abs(desiredRate - lastRateApplied) >= stepThreshold) {
                try {
                    _decks.b.preservesPitch = true;
                    _decks.b.playbackRate = desiredRate;
                    lastRateApplied = desiredRate;
                    lastRateWriteTs = nowMs;
                } catch (e) { logCatch('crossfader', e); }
            }
        }

        try { _deps.onProgress(p, { plan: _plan }); } catch (e) { logCatch('crossfader', e); }
        if (!_swapPointFired && p >= swapAt) {
            _swapPointFired = true;
            logInfo('crossfader', `交叉进度 ${p.toFixed(2)} ≥ 交接点 ${swapAt}，通知提前交接`);
            try { _deps.onSwapPoint({ plan: _plan, progress: p }); } catch (e) { logCatch('crossfader', e); }
        }
        if (p >= 1) { _complete(gen); return; }
        _loopRaf = _deps.raf(step);
    };
    _loopRaf = _deps.raf(step);
}

/** 铺设 AudioParam 曲线（等功率 + LUFS 平衡 + Bass Swap + HPF/LPF Sweep + 人声中频微凹陷）。 */
function _startGainCurve(gen, T) {
    const nowCtx = _ctxNow();
    /* ★ 25ms WebAudio 前瞻锚定：主线程 ctx.currentTime 读数可能略滞后于音频渲染线程 1~2 帧，
       留出前瞻垫层可确保首段采样连续无台阶 */
    const ctxTime = nowCtx + 0.025;
    const durSec = Math.max(0.05, T / 1000);
    const fx = _plan.fx || {};
    const balB = _plan.gainBalanceB || 1;

    const curveA = new Float32Array(CURVE_STEPS);
    const curveB = new Float32Array(CURVE_STEPS);
    for (let i = 0; i < CURVE_STEPS; i++) {
        const p = i / (CURVE_STEPS - 1);
        const g = equalPowerGains(p);
        /* 响度补偿在前 65% 全效接入，后 35% 平顺回融到 1.0 确保终态一致、零阶跃 */
        const balBlend = p <= 0.65 ? balB : balB + (1 - balB) * smoothstep01((p - 0.65) / 0.35);
        curveA[i] = g.gainA;
        curveB[i] = g.gainB * balBlend;
    }

    try {
        for (const [gain, curve] of [[_chans.gainA, curveA], [_chans.gainB, curveB]]) {
            gain.gain.cancelScheduledValues(nowCtx);
            gain.gain.setValueAtTime(curve[0], nowCtx);
            gain.gain.setValueCurveAtTime(curve, ctxTime, durSec);
        }
        _scheduleDjStripFx(ctxTime, durSec, fx);
        return null;
    } catch (e) {
        logCatch('crossfader', e);
        return (p) => {
            const g = equalPowerGains(p);
            const balBlend = p <= 0.65 ? balB : balB + (1 - balB) * smoothstep01((p - 0.65) / 0.35);
            try { _chans.gainA.gain.value = g.gainA; } catch (e2) { logCatch('crossfader', e2); }
            try { _chans.gainB.gain.value = g.gainB * balBlend; } catch (e2) { logCatch('crossfader', e2); }
        };
    }
}

/** 调度 A/B 独立通道条滤频与低音接力自动化（任一节点缺省均安全跳过）。 */
function _scheduleDjStripFx(t0, durSec, fx) {
    const recA = _chans && _chans.recA;
    const recB = _chans && _chans.recB;
    if (!recA || !recB || fx.useEq === false) return;

    const neutralLpfA = recA.neutralLpf || 21000;
    const neutralLpfB = recB.neutralLpf || 21000;

    /* 1. Bass Swap（120Hz LowShelf）：A 下切低音 -15dB、B 同步抬升回 0dB */
    if (fx.bassSwapAt != null && recA.lowShelf && recB.lowShelf) {
        const swapFrac = clamp(fx.bassSwapAt, 0.25, 0.75);
        const tCutStart = t0 + durSec * Math.max(0.10, swapFrac - 0.12);
        const tCutEnd = t0 + durSec * Math.min(0.88, swapFrac + 0.05);
        const tInStart = t0 + durSec * Math.max(0.15, swapFrac - 0.06);
        const tInEnd = t0 + durSec * Math.min(0.92, swapFrac + 0.10);

        try {
            const gA = recA.lowShelf.gain;
            gA.cancelScheduledValues(t0);
            gA.setValueAtTime(0, t0);
            gA.setValueAtTime(0, tCutStart);
            gA.linearRampToValueAtTime(-15, tCutEnd);

            const gB = recB.lowShelf.gain;
            gB.cancelScheduledValues(t0);
            gB.setValueAtTime(-15, t0);
            gB.setValueAtTime(-15, tInStart);
            gB.linearRampToValueAtTime(0, tInEnd);
        } catch (e) { logCatch('crossfader', e); }
    }

    /* 2. 高通清场（A 渐淡时轻推高通至 hpfEndHz） */
    if (recA.hpf && fx.hpfEndHz > 25) {
        try {
            const fA = recA.hpf.frequency;
            fA.cancelScheduledValues(t0);
            fA.setValueAtTime(Math.max(18, fx.hpfStartHz || 18), t0);
            fA.setValueAtTime(Math.max(18, fx.hpfStartHz || 18), t0 + durSec * 0.12);
            fA.exponentialRampToValueAtTime(clamp(fx.hpfEndHz, 40, 1200), t0 + durSec * 0.94);
        } catch (e) { logCatch('crossfader', e); }
    }

    /* 3. 低通展开（B 入场先遮柔高频再线性/指数展开至全频带） */
    if (recB.lpf && fx.lpfStartHz > 0 && fx.lpfStartHz < neutralLpfB - 500) {
        try {
            const fB = recB.lpf.frequency;
            const startF = clamp(fx.lpfStartHz, 300, neutralLpfB);
            fB.cancelScheduledValues(t0);
            fB.setValueAtTime(startF, t0);
            fB.setValueAtTime(startF, t0 + durSec * 0.08);
            fB.exponentialRampToValueAtTime(neutralLpfB, t0 + durSec * 0.72);
        } catch (e) { logCatch('crossfader', e); }
    } else if (recB.lpf) {
        try {
            recB.lpf.frequency.cancelScheduledValues(t0);
            recB.lpf.frequency.setValueAtTime(neutralLpfB, t0);
        } catch (e) { logCatch('crossfader', e); }
    }

    /* 4. 人声关键频段微凹陷（1.8kHz，防主唱对打） */
    if (fx.presenceDuckDb < 0 && recA.midDip && recB.midDip) {
        const duck = clamp(fx.presenceDuckDb, -5, 0);
        try {
            const mA = recA.midDip.gain;
            mA.cancelScheduledValues(t0);
            mA.setValueAtTime(0, t0);
            mA.linearRampToValueAtTime(duck, t0 + durSec * 0.30);

            const mB = recB.midDip.gain;
            mB.cancelScheduledValues(t0);
            mB.setValueAtTime(duck, t0);
            mB.setValueAtTime(duck, t0 + durSec * 0.30);
            mB.linearRampToValueAtTime(0, t0 + durSec * 0.65);
        } catch (e) { logCatch('crossfader', e); }
    }

    /* 保底复位冗余频段：A 的 lpf 不限制 */
    if (recA.lpf) {
        try {
            recA.lpf.frequency.cancelScheduledValues(t0);
            recA.lpf.frequency.setValueAtTime(neutralLpfA, t0);
        } catch (e) { logCatch('crossfader', e); }
    }
}

function _ctxNow() {
    try {
        const ctx = getEqAudioContext();
        return ctx ? ctx.currentTime : 0;
    } catch { return 0; }
}

function _userGain() {
    try {
        const vp = (typeof globalThis !== 'undefined' && typeof globalThis.volume === 'number')
            ? globalThis.volume : 80;
        const g = volumePercentToGain(vp);
        return Math.max(0, Math.min(1, g));
    } catch { return volumePercentToGain(80); }
}

function _makeVolumeWriteFn() {
    const balB = (_plan && _plan.gainBalanceB) || 1;
    return (p) => {
        const ug = _userGain();
        const g = equalPowerGains(p);
        const balBlend = p <= 0.65 ? balB : balB + (1 - balB) * smoothstep01((p - 0.65) / 0.35);
        _deps.setElementVolume(_decks.a, ug * g.gainA);
        _deps.setElementVolume(_decks.b, Math.min(1, ug * g.gainB * balBlend));
    };
}

function _settleEndState() {
    if (!_decks) return;
    const t = _ctxNow();
    if (_chans) {
        resetDeckStrip(_chans.recA, t);
        resetDeckStrip(_chans.recB, t);
        try { _chans.gainA.gain.value = 0; } catch (e) { logCatch('crossfader', e); }
        try { _chans.gainB.gain.value = 1; } catch (e) { logCatch('crossfader', e); }
        if (_deps) _deps.setElementVolume(_decks.b, _userGain());
    } else if (_deps) {
        _deps.setElementVolume(_decks.a, 0);
        _deps.setElementVolume(_decks.b, _userGain());
    }
    /* ★ 终态务必把 B（以及将复用为下任影子的 A）速率精准复位至目标基准倍速，绝不让曲子一直带着对拍偏音速度跑完 */
    try {
        if (_decks.b) {
            _decks.b.playbackRate = _targetEndRate;
            if (typeof globalThis !== 'undefined' && 'preservesPitch' in globalThis) {
                _decks.b.preservesPitch = !!globalThis.preservesPitch;
            }
        }
    } catch (e) { logCatch('crossfader', e); }
}

function _complete(gen) {
    if (gen !== _gen || _phase !== CROSSFADER_CROSSING) return;
    _gen++;
    _teardownTailLoop();
    _settleEndState();
    _teardownProbes();
    if (_finishTimer) { _deps.cancelScheduled(_finishTimer); _finishTimer = null; }
    if (_loopRaf) { _deps.caf(_loopRaf); _loopRaf = null; }
    _phase = CROSSFADER_IDLE;
    const plan = _plan;
    const swappedEarly = _swapPointFired;
    _plan = null;
    _decks = null;
    _chans = null;
    _progress = 0;
    _swapPointFired = false;
    _prerollActive = false;
    _lastSwapTs = Date.now();
    logInfo('crossfader', `交叉完成 [${plan ? plan.style : 'normal'}]（交接点${swappedEarly ? '已过' : '未到，由收尾补做'}），通知收尾`);
    try { _deps.onSwapped({ plan, swappedEarly }); } catch (e) { logCatch('crossfader', e); }
}

export function abortCrossfade(reason) {
    if (_phase === CROSSFADER_IDLE) return false;
    if (_swapPointFired && _phase === CROSSFADER_CROSSING) {
        logInfo('crossfader', `交接点已过，abort（${reason || 'unknown'}）退化为立即完成`);
        _complete(_gen);
        return true;
    }
    const wasPhase = _phase;
    _gen++;
    _teardownTailLoop();
    _teardownProbes();
    if (_finishTimer && _deps) { _deps.cancelScheduled(_finishTimer); _finishTimer = null; }
    if (_loopRaf && _deps) { _deps.caf(_loopRaf); _loopRaf = null; }

    const decks = _decks || (_deps && _deps.getDecks && _deps.getDecks());
    const t = _ctxNow();
    if (decks && decks.b) {
        try { decks.b.pause(); } catch (e) { logCatch('crossfader', e); }
        try { decks.b.currentTime = 0; } catch (e) { logCatch('crossfader', e); }
        try { decks.b.playbackRate = _targetEndRate; } catch (e) { logCatch('crossfader', e); }
        const recB = ensureDeckSource(decks.b);
        if (recB) resetDeckStrip(recB, t);
        if (wasPhase === CROSSFADER_ARMED) {
            try {
                if (typeof decks.b.removeAttribute === 'function') decks.b.removeAttribute('src');
                if (typeof decks.b.load === 'function') decks.b.load();
            } catch (e) { logCatch('crossfader', e); }
        }
    }
    if (wasPhase === CROSSFADER_CROSSING && _decks && _decks.a) {
        if (_chans && _chans.recA) {
            resetDeckStrip(_chans.recA, t);
            try {
                _chans.gainA.gain.cancelScheduledValues(t);
                _chans.gainA.gain.setValueAtTime(_aResumeGain, t);
            } catch (e) { logCatch('crossfader', e); }
        } else if (_deps) {
            _deps.setElementVolume(_decks.a, _aResumeVol);
        }
    }
    _phase = CROSSFADER_IDLE;
    _plan = null;
    _decks = null;
    _chans = null;
    _progress = 0;
    _swapPointFired = false;
    _prerollActive = false;
    logWarn('crossfader', `交叉中止（${wasPhase}）：${reason || 'unknown'}`);
    try { _deps && _deps.onAborted(reason || 'unknown'); } catch (e) { logCatch('crossfader', e); }
    return true;
}

function _teardownProbes() {
    _clearCanplayProbe();
    for (const { host, type, fn } of _probeBindings) {
        try { host.removeEventListener(type, fn); } catch (e) { logCatch('crossfader', e); }
    }
    _probeBindings = [];
}

export function _resetCrossfaderForTest() {
    _teardownTailLoop();
    _deps = null;
    _phase = CROSSFADER_IDLE;
    _gen = 0;
    _plan = null;
    _decks = null;
    _chans = null;
    _targetEndRate = 1;
    _initialMatchRate = 1;
    _bCanplayProbe = null;
    _probeBindings = [];
    _loopRaf = null;
    _finishTimer = null;
    _progress = 0;
    _swapPointFired = false;
    _prerollActive = false;
    _lastSwapTs = 0;
}
