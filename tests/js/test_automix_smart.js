/* ============================================================
 * tests/js/test_automix_smart.js — Apple Music 级 Automix Phase 1+2 深度单测
 *
 * 覆盖：
 *   1. envelope.js v2：10ms 多频带 BPM + Beat Grid + 4/4 Downbeat + Camelot 24调性
 *      + K-加权响度 + abrupt 结尾与 4 拍 Loop 候选识别
 *   2. decision.js：修复倍速方向(a/b) + 2:1 倍拍折叠 + Camelot 冲突转 Filter-Sweep
 *      + LUFS 增益补偿 + 歌词人声避让 + 同专辑连播 gapless 豁免
 *   3. crossfader.js + equalizer.js：Per-Deck DJ 通道条(Bass Swap/HPF/LPF/MidDip)
 *      AudioParam 曲线调度 + 静默 Pre-Roll + PLL 拍相锁定 + Tempo Release 回弹
 *   4. scheduler.js：专辑连播豁免 / 随机模式下恢复混音 / 混音模式透传
 * ============================================================ */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const SR = 22050;
const env = await import('../../web/src/core/automix/envelope.js');
const dec = await import('../../web/src/core/automix/decision.js');
const eq = await import('../../web/src/core/equalizer.js');
const cf = await import('../../web/src/core/automix/crossfader.js');
const sched = await import('../../web/src/core/automix/scheduler.js');
const dd = await import('../../web/src/core/dualDeck.js');
const { state } = await import('../../web/src/infrastructure/state.js');

/** 生成带 4/4 强弱拍（第 1 拍重低音 Kick、其余拍轻量鼓 + 稳定和弦衬底）的合成歌曲 */
function makeMusicalTrack({ totalSec = 30, bpm = 126, amp = 0.7, chordFreqs = [261.63, 329.63, 392.0], abruptTail = false } = {}) {
    const n = Math.floor(totalSec * SR);
    const out = new Float32Array(n);
    const beatSec = 60 / bpm;

    /* 稳定和弦衬底（用于 Chroma 调性检测） */
    for (let i = 0; i < n; i++) {
        const t = i / SR;
        let pad = 0;
        for (const f of chordFreqs) pad += Math.sin(2 * Math.PI * f * t);
        out[i] = (pad / chordFreqs.length) * 0.22 * amp;
    }

    /* 逐拍叠加 4/4 Kick/Snare 瞬态：每 4 拍第 0 拍加更强 75Hz Kick 扫频脉冲 */
    const totalBeats = Math.floor(totalSec / beatSec);
    for (let b = 0; b < totalBeats; b++) {
        const bStart = Math.floor(b * beatSec * SR);
        const isDownbeat = (b % 4 === 0);
        const drumLen = Math.floor(0.11 * SR);
        for (let k = 0; k < drumLen && bStart + k < n; k++) {
            const dt = k / SR;
            const envDecay = Math.exp(-dt * 28);
            const fSweep = isDownbeat ? 68 + 80 * Math.exp(-dt * 45) : 180 + 220 * Math.exp(-dt * 50);
            const gain = isDownbeat ? 0.85 * amp : 0.42 * amp;
            out[bStart + k] += Math.sin(2 * Math.PI * fSweep * dt) * envDecay * gain;
        }
    }

    if (!abruptTail) {
        const fadeStart = Math.floor(Math.max(0, totalSec - 5.5) * SR);
        const fadeLen = n - fadeStart;
        for (let i = fadeStart; i < n; i++) {
            out[i] *= Math.max(0, 1 - (i - fadeStart) / Math.max(1, fadeLen));
        }
    }
    return out;
}

/* ==================== 1. envelope.js v2 ==================== */

test('envelope v2: 126 BPM 多频带 Beat Grid + Downbeat + Camelot 8B/8A + K-响度 + abrupt loop', () => {
    /* C 大调 = C4/E4/G4 → 8B；末尾不淡出 → abrupt + loopBar */
    const cMajor = makeMusicalTrack({ totalSec: 28, bpm: 126, amp: 0.8, chordFreqs: [261.63, 329.63, 392.0], abruptTail: true });
    const rC = env.analyzeEnvelope(cMajor, SR);

    assert.equal(rC.featureVersion, 2);
    assert.ok(rC.bpm && Math.abs(rC.bpm - 126) <= 1.0, `BPM 应高精度落在 126±1，实际 ${rC.bpm}`);
    assert.ok(rC.beatPeriodMs && Math.abs(rC.beatPeriodMs - (60000 / 126)) <= 6);
    assert.ok(rC.introBeatsMs.length >= 20, '应输出 intro Beat Grid');
    assert.ok(rC.introDownbeatsMs.length >= 5, '应识别出 4/4 强拍 Downbeat');
    assert.ok(rC.introKey && rC.introKey.camelot === '8B', `C大调应为 8B，实际 ${rC.introKey?.camelot}`);
    assert.equal(rC.outroDropType, 'abrupt', '全程无淡出应判为 abrupt');
    assert.ok(rC.outroLoopBarMs && rC.outroLoopBarMs.durationMs >= 1600 && rC.outroLoopBarMs.durationMs <= 2200,
        `126 BPM 4 拍 Loop 约 1905ms，实际 ${rC.outroLoopBarMs?.durationMs}`);

    /* A 小调 = A3/C4/E4 → 8A；幅值减半 (-6dB) 验证响度差精确 ≈ 6dB */
    const aMinorQuiet = makeMusicalTrack({ totalSec: 24, bpm: 120, amp: 0.4, chordFreqs: [220.0, 261.63, 329.63], abruptTail: false });
    const rA = env.analyzeEnvelope(aMinorQuiet, SR);
    assert.ok(rA.introKey && rA.introKey.camelot === '8A', `A小调应为 8A，实际 ${rA.introKey?.camelot}`);
    assert.ok(rC.loudnessDb != null && rA.loudnessDb != null);
    assert.ok(rC.loudnessDb - rA.loudnessDb > 4.0 && rC.loudnessDb - rA.loudnessDb < 8.0,
        `倍幅值信号响度差应约 6dB，实际 ${(rC.loudnessDb - rA.loudnessDb).toFixed(2)}dB`);
});

/* ==================== 2. decision.js ==================== */

test('decision: 修复对拍速率方向 (a/b) 与 2:1 半倍拍折叠', () => {
    /* A=120, B=124 → rate = 120/124 ≈ 0.9677（让 124 放慢到 120） */
    const rate = dec.beatmatchRate({ bpm: 120 }, { bpm: 124 });
    assert.ok(Math.abs(rate - (120 / 124)) < 1e-6 && rate < 1);

    /* A=120, B=61 → 2:1 倍拍匹配：effB=122, rate=120/122 */
    assert.equal(dec.decideCrossfade(
        { bpm: 120, bpmConfidence: 3, outroPointMs: 200000 },
        { bpm: 61, bpmConfidence: 3, introPointMs: 400 },
    ), 'beatmatch');
    assert.ok(Math.abs(dec.beatmatchRate({ bpm: 120 }, { bpm: 60 }) - 1) < 1e-6);
});

test('decision: Camelot 调性兼容 vs 冲突滤波降级 + LUFS 平衡 + 人声避让 + abrupt Loop + 专辑豁免', () => {
    const baseA = {
        featureVersion: 2,
        bpm: 124,
        bpmConfidence: 4,
        introPointMs: 0,
        outroPointMs: 228000,
        outroIdealStartMs: 228000,
        outroDropType: 'fade',
        durationMs: 240000,
        outroKey: { number: 8, letter: 'B', camelot: '8B', confidence: 0.85 },
        loudnessDb: -14,
        introDownbeatsMs: [0],
    };
    const baseB = {
        featureVersion: 2,
        bpm: 122,
        bpmConfidence: 4,
        introPointMs: 450,
        outroPointMs: 210000,
        durationMs: 220000,
        introKey: { number: 9, letter: 'B', camelot: '9B', confidence: 0.85 },
        loudnessDb: -10, /* B 响 4dB */
        introDownbeatsMs: [520, 2480],
    };

    /* 五度相邻 (8B→9B) → beatmatch-bassswap + Bass Swap @ 0.5 + 压低 4dB 进入 */
    const harmonyPlan = dec.planCrossfade(baseA, baseB);
    assert.equal(harmonyPlan.style, 'beatmatch-bassswap');
    assert.equal(harmonyPlan.fx.bassSwapAt, 0.5);
    assert.ok(harmonyPlan.rate > 1 && Math.abs(harmonyPlan.rate - (124 / 122)) < 1e-5);
    assert.ok(harmonyPlan.gainBalanceB < 0.70, `B 响 4dB 应压低补偿增益，实际 ${harmonyPlan.gainBalanceB}`);
    assert.equal(harmonyPlan.introOffsetMs, 520, '首强拍距切静音点极近时自动对齐强拍');

    /* 对角三全音冲撞 (8B→2B) → 自动转入 filter-sweep 避让中频打架 */
    const clashPlan = dec.planCrossfade(baseA, {
        ...baseB,
        introKey: { number: 2, letter: 'B', camelot: '2B', confidence: 0.85 },
    });
    assert.equal(clashPlan.style, 'filter-sweep');
    assert.ok(clashPlan.fx.hpfEndHz >= 450 && clashPlan.fx.presenceDuckDb <= -2.5);

    /* 人声避让：A 唱到 235s，不允许 228s 就切掉 */
    const vocalPlan = dec.planCrossfade(baseA, baseB, { vocalA: { startMs: 12000, endMs: 235000 } });
    assert.ok(vocalPlan.outStartMs >= 234000, `应在末句人声(235s)后切入，实际 ${vocalPlan.outStartMs}ms`);

    /* abrupt 结尾 + Loop 候选 → loop-extend */
    const loopPlan = dec.planCrossfade({
        ...baseA,
        outroPointMs: 238500,
        outroIdealStartMs: 238500,
        outroDropType: 'abrupt',
        outroLoopBarMs: { startMs: 235000, endMs: 236935, durationMs: 1935 },
    }, baseB);
    assert.equal(loopPlan.style, 'loop-extend');
    assert.ok(loopPlan.loopBarA && loopPlan.overlapMs >= 5800);

    /* 同专辑顺序连播豁免 → gapless */
    assert.equal(dec.isSameAlbumSequential(
        { album: 'Random Access Memories (Deluxe Edition)' },
        { album: 'random access memories' },
        { isShuffle: false },
    ), true);
    const albumPlan = dec.planCrossfade(baseA, baseB, { sameAlbum: true });
    assert.equal(albumPlan.verdict, 'none');
    assert.equal(albumPlan.style, 'gapless');
});

/* ==================== 3. equalizer DSP strip + crossfader Pre-Roll & PLL ==================== */

function makeAudioParam(init = 0) {
    const ops = [];
    return {
        value: init,
        ops,
        cancelScheduledValues(t) { ops.push(['cancel', t]); },
        setValueAtTime(v, t) { this.value = v; ops.push(['set', v, t]); },
        linearRampToValueAtTime(v, t) { this.value = v; ops.push(['lin', v, t]); },
        exponentialRampToValueAtTime(v, t) { this.value = v; ops.push(['exp', v, t]); },
        setValueCurveAtTime(c, t, d) { ops.push(['curve', c, t, d]); },
    };
}

function makeFakeAudioCtx() {
    let time = 10;
    const mkFilter = () => {
        const f = {
            type: 'allpass',
            frequency: makeAudioParam(1000),
            Q: makeAudioParam(1),
            gain: makeAudioParam(0),
            connect() {},
            disconnect() {},
        };
        return f;
    };
    const mkGain = () => ({ gain: makeAudioParam(1), connect() {}, disconnect() {} });
    return {
        get currentTime() { return time; },
        set currentTime(v) { time = v; },
        sampleRate: 48000,
        state: 'running',
        createMediaElementSource: () => ({ connect() {}, disconnect() {} }),
        createBiquadFilter: mkFilter,
        createGain: mkGain,
    };
}

function makeDeckEl(curSec = 0) {
    const ls = new Map();
    return {
        style: {},
        volume: 0.8, playbackRate: 1, preservesPitch: false,
        currentTime: curSec, duration: 240, paused: true, playedCount: 0, srcs: [],
        set src(v) { this.srcs.push(v); },
        get src() { return this.srcs[this.srcs.length - 1] || ''; },
        load() {},
        play() { this.playedCount++; this.paused = false; return { catch() {} }; },
        pause() { this.paused = true; },
        addEventListener(t, fn) { if (!ls.has(t)) ls.set(t, []); ls.get(t).push(fn); },
        removeEventListener(t, fn) { const a = ls.get(t); if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } },
        removeAttribute() {},
    };
}

test('crossfader + equalizer: Per-Deck DJ 通道条 Bass Swap / HPF / LPF / Pre-Roll / PLL / Tempo Release', () => {
    eq._resetEqGraphForTest();
    cf._resetCrossfaderForTest();
    const prevCtx = state.audioCtx;
    const prevInited = state.eqInited;
    const prevBus = state.eqMixBus;

    const fakeCtx = makeFakeAudioCtx();
    state.audioCtx = fakeCtx;
    state.eqMixBus = fakeCtx.createGain();
    state.eqInited = true;

    try {
        const a = makeDeckEl(232.0);
        a.paused = false;
        const b = makeDeckEl(0);
        let nowMs = 0;
        const pending = [];
        let seq = 0;
        cf.initCrossfader({
            getDecks: () => ({ a, b }),
            now: () => nowMs,
            schedule: (fn, ms) => { const h = { fn, ms, id: ++seq }; pending.push(h); return h; },
            cancelScheduled: (h) => { const i = pending.indexOf(h); if (i >= 0) pending.splice(i, 1); },
            raf: (fn) => { const h = { fn, raf: true, id: ++seq }; pending.push(h); return h; },
            caf: (h) => { const i = pending.indexOf(h); if (i >= 0) pending.splice(i, 1); },
            onSwapped: () => {},
            onAborted: () => {},
        });
        const recA = eq.ensureDeckSource(a);
        const recB = eq.ensureDeckSource(b);
        assert.ok(recA && recA.lowShelf && recA.hpf && recA.lpf && recA.midDip, '通道条应建齐 4 级滤波器');

        cf.armCrossfade({
            verdict: 'beatmatch',
            style: 'beatmatch-bassswap',
            overlapMs: 8000,
            rate: 1.03,
            rateReleaseAt: 0.56,
            introOffsetMs: 1200,
            gainBalanceB: 0.7,
            beatSync: { anchorAMs: 232000, periodAMs: 500, anchorBMs: 1200, periodBMs: 500 },
            fx: {
                useEq: true, bassSwapAt: 0.5, hpfStartHz: 18, hpfEndHz: 320,
                lpfStartHz: 1500, lpfEndHz: 22000, presenceDuckDb: -2, preRollMs: 800,
            },
        });

        /* ARM 预定位与节点准备：不需等到起播才接线；对 0ms 无静音开场的曲目拒绝非法倒退 pre-roll */
        assert.equal(cf.prepareShadowDeck(), true);
        assert.ok(Math.abs(b.currentTime - 0.5) < 1e-6, `preRoll 应预落到 0.5s，实际 ${b.currentTime}`);
        assert.equal(cf.prerollShadow(700), true);
        assert.equal(b.paused, false);
        assert.equal(recB.gain.gain.value, 0);
        assert.equal(b.playedCount, 1);

        /* 进入 CROSSING：沿用 pre-roll 的播起管线（playedCount 仍为 1！）并铺 AudioParam 曲线 */
        assert.equal(cf.startCrossing(), true);
        assert.equal(b.playedCount, 1, '复用 Pre-Roll 不得二次 play() 触发卡顿');
        assert.ok(recA.lowShelf.gain.ops.some((op) => op[0] === 'lin' && op[1] === -15), 'A 应下切低频 -15dB');
        assert.ok(recB.lowShelf.gain.ops.some((op) => op[0] === 'lin' && op[1] === 0), 'B 应同步拉回 0dB');
        assert.ok(recA.hpf.frequency.ops.some((op) => op[0] === 'exp' && op[1] >= 300), 'A 高通扫频至 ≥300Hz');
        assert.ok(recB.lpf.frequency.ops.some((op) => op[0] === 'exp' && op[1] > 18000), 'B 低通展开全频带');

        /* 模拟 B 抢拍 +85ms (0.17 beat)：PLL 应将 rate 微向下拉慢以消除超前相位误差 */
        a.currentTime = 233.0;
        b.currentTime = 2.285;
        nowMs = 1000;
        const rFrames = pending.filter((x) => x.raf);
        pending.splice(0, pending.length, ...pending.filter((x) => !x.raf));
        for (const f of rFrames) f.fn();
        assert.ok(b.playbackRate < 1.03, `B 抢拍 +85ms 时 PLL 应轻微拉慢，实际 ${b.playbackRate}`);

        /* 推进到终点 → Tempo Release 与 Strip 全数归位 */
        nowMs = 8200;
        const rFramesEnd = pending.filter((x) => x.raf);
        pending.splice(0, pending.length, ...pending.filter((x) => !x.raf));
        for (const f of rFramesEnd) f.fn();

        assert.equal(cf.crossfaderPhase(), 'IDLE');
        assert.equal(b.playbackRate, 1, '收尾必须精确还原 B 的播放倍速至 1.0');
        assert.equal(recB.lowShelf.gain.value, 0, '收尾后通道条滤波器必须全透明复位');
        assert.equal(recB.hpf.frequency.value, 18);
    } finally {
        cf._resetCrossfaderForTest();
        eq._resetEqGraphForTest();
        state.audioCtx = prevCtx;
        state.eqInited = prevInited;
        state.eqMixBus = prevBus;
    }
});

/* ==================== 4. scheduler: 同专辑连播豁免 ==================== */

test('scheduler: 同专辑顺序连播豁免 ARM，切到随机播放则允许交叉', async () => {
    const prevDoc = globalThis.document;
    globalThis.document = /** @type {any} */ ({
        createElement: () => {
            const el = makeDeckEl(0);
            el.setAttribute = () => {};
            return el;
        },
        body: { appendChild() {} },
    });
    const run = async (shuffle) => {
        sched._resetSchedulerForTest();
        cf._resetCrossfaderForTest();
        dd._resetDualDeckForTest();
        const a = makeDeckEl(234);
        a.paused = false;
        dd.initDualDeck(a);
        const tracks = [
            { url: 'blob:t1', title: 'Track 1', artist: 'Art', album: 'Concept Album' },
            { url: 'blob:t2', title: 'Track 2', artist: 'Art', album: 'Concept Album' },
        ];
        const goodAn = {
            featureVersion: 2, bpm: 120, bpmConfidence: 4, introPointMs: 0,
            outroPointMs: 232000, outroIdealStartMs: 232000, durationMs: 240000,
        };
        sched.initScheduler({
            isEnabled: () => true,
            getCurrentTrack: () => tracks[0],
            getNextTrack: () => ({ track: tracks[1], index: 1 }),
            resolveTrackUrl: (t) => t.url,
            isAbLoopActive: () => false,
            isShuffleMode: () => shuffle,
            getAutomixOptions: () => ({ mode: 'smart', skipSameAlbum: true }),
            analyzeImpl: async () => goodAn,
            onSwappedMeta: () => {},
        });
        sched.onTimeUpdate();
        await new Promise((r) => setTimeout(r, 10));
        return cf.crossfaderPhase();
    };

    try {
        assert.equal(await run(false), 'IDLE', '同专辑顺序连播应保持 IDLE（gapless 原生衔接）');
        assert.equal(await run(true), 'ARMED', '随机洗牌模式打乱专辑叙事时允许正常 ARM 交叉');
        cf.abortCrossfade('test-cleanup');
    } finally {
        globalThis.document = prevDoc;
    }
});
