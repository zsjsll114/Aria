/* ============================================================
 * core/director/directorEngine.js — AI 全域歌词导演核心编排器（零 DOM 依赖）
 *
 * 衍生自 MIT 许可的 all-mode-director (Copyright (c) 2026 pomepii / wittyfunn)
 * 负责：
 *  1. 两阶段分析（BRIEF_SYSTEM -> 零 Token 本地打分 -> DECIDE_SYSTEM / TUNE_SYSTEM）
 *  2. 未知扩展模式首次遇自动画像（DESCRIBE_SYSTEM）并持久化
 *  3. 行边界安全切镜（SAFE_EDGE = 0.35s，避免腰斩正在唱的词）
 *  4. 队列下一首预准备（prefetchNext）
 *  5. 手动切换（停留≥8s）/ 点赞 / 点踩 / 重选口味学习闭环
 *  6. 切歌代数取消旧请求 + 一键还原进入前模式与参数
 * ============================================================ */
import { sanitizeBeatEffects, sanitizeParams, paramHintsOf } from './params.js';
import {
    BRIEF_SYSTEM,
    DECIDE_SYSTEM,
    DESCRIBE_SYSTEM,
    TUNE_SYSTEM,
    buildBriefUser,
    buildDecideUser,
    buildDescribeUser,
    buildTuneUser,
} from './prompts.js';
import { createModeCatalog, normalizeProfile, rankModes } from './ranker.js';
import { buildSongContext, songKeyOf } from './songContext.js';
import { addFeedback, briefPrint, describeItem, similarExamples, tasteBias } from './taste.js';

const USER_CHANGE_GRACE_MS = 2000;
const SETTLE_MS = 8000;
const SAFE_POLL_MS = 250;
const SAFE_EDGE = 0.35;
const TOP_CANDIDATES = 5;

/**
 * 判断播放进度 pos（秒）是否适合无感切换视觉模式（不腰斩当前句）
 * @param {Array<{ startTime: number, endTime: number }>} lines
 * @param {number} pos
 */
export function isSafeMoment(lines, pos) {
    const timed = (Array.isArray(lines) ? lines : [])
        .filter((l) => Number.isFinite(l?.startTime) && Number.isFinite(l?.endTime))
        .sort((a, b) => a.startTime - b.startTime);
    if (!timed.length) return true;
    if (pos < timed[0].startTime - 0.4) return true;
    for (let i = 0; i < timed.length; i += 1) {
        const line = timed[i];
        const next = timed[i + 1];
        if (pos < line.startTime - 0.05) return true;
        if (pos <= line.startTime + SAFE_EDGE) return true;
        if (pos >= line.endTime - 0.05) {
            if (pos <= line.endTime + SAFE_EDGE) return true;
            if (!next || pos < next.startTime) return true;
            continue;
        }
        return false;
    }
    return true;
}

/**
 * 创建导演编排引擎
 * @param {{
 *   store: any,
 *   getModes: () => Array<{ id: string, label?: string }>,
 *   getCurrentSong: () => any,
 *   getCurrentLyrics: () => any[],
 *   getChorusSegments?: () => any[],
 *   getDuration: () => number,
 *   getPosition: () => number,
 *   getCurrentMode: () => string,
 *   getCurrentParams: (modeId: string) => Record<string, any>,
 *   getCurrentPulse: () => { bgAudioPulse: boolean, bgAudioPulseStrength: number },
 *   getThemeInfo?: () => { name?: string, description?: string } | null,
 *   hasTrackOverride?: (song: any) => boolean,
 *   applyDecision: (plan: { mode: string, params: Record<string, any>, pulse: any }) => void,
 *   callJson: (args: { system: string, user: string, temperature?: number, compat?: any, signal?: AbortSignal }) => Promise<{ json: any, usage: any, ms: number, compat?: any }>,
 *   compatKey?: () => string,
 *   onChange?: (state: any) => void,
 * }} deps
 */
export function createDirectorEngine(deps) {
    const { store } = deps;
    const catalog = createModeCatalog({
        getModeProfile: (id) => store.getModeProfile(id),
        getModeLabel: (id) => deps.getModes().find((m) => m.id === id)?.label || id,
    });

    let generation = 0;
    let songEnteredAt = 0;
    let lastOwnWriteAt = 0;
    let pollTimer = null;
    let settleTimer = null;
    let abortCtl = null;
    let disposed = false;
    let lastPrefetchKey = '';

    let state = {
        phase: 'idle', // idle | profiling | briefing | deciding | waiting_gap | applied | error | skipped
        songKey: '',
        songTitle: '',
        brief: null,
        ranked: [],
        plan: null, // { mode, params, pulse, reason, confidence, at, fromMemory }
        error: '',
        feedback: '', // '' | 'up' | 'down'
        originalSnapshot: null, // { mode, params, pulse }
        pendingPlan: null,
        lastMs: 0,
    };

    const emit = () => {
        if (disposed) return;
        try { deps.onChange?.(getState()); } catch { /* 单监听异常不阻断引擎 */ }
    };

    const clearTimers = () => {
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        if (settleTimer) { clearTimeout(settleTimer); settleTimer = null; }
    };

    const cancelPending = () => {
        generation += 1;
        clearTimers();
        if (abortCtl) {
            try { abortCtl.abort(); } catch { /* ignore */ }
            abortCtl = null;
        }
    };

    const compatKeyOf = () => (typeof deps.compatKey === 'function' ? deps.compatKey() : 'default');

    async function runLlm(system, user, temperature, signal) {
        const ck = compatKeyOf();
        const res = await deps.callJson({
            system,
            user,
            temperature,
            compat: store.getCompat(ck),
            signal,
        });
        if (res?.compat) store.setCompat(ck, res.compat);
        if (res?.usage) store.addUsage(res.usage);
        return res;
    }

    async function ensureModProfiles(modeIds, gen, signal) {
        const cfg = store.getConfig();
        if (!cfg.autoProfileMods) return;
        const unknown = modeIds.filter((id) => !catalog.isKnownProfile(id));
        if (!unknown.length) return;
        state.phase = 'profiling';
        emit();
        const list = unknown.slice(0, 8).map((id) => ({
            id,
            label: catalog.labelOf(id),
            hints: paramHintsOf(id),
        }));
        try {
            const res = await runLlm(DESCRIBE_SYSTEM, buildDescribeUser(list), 0.15, signal);
            if (gen !== generation || disposed) return;
            const modes = Array.isArray(res?.json?.modes) ? res.json.modes : [];
            for (const item of modes) {
                if (!item?.id || !unknown.includes(item.id)) continue;
                const prof = normalizeProfile(item, catalog.labelOf(item.id));
                if (prof) store.setModeProfile(item.id, prof);
            }
        } catch {
            // 未知模式画像失败不阻断选模，退回中性骨架
        }
    }

    function applyPlanNow(plan) {
        if (!plan || !plan.mode) return;
        const cfg = store.getConfig();
        lastOwnWriteAt = Date.now();
        if (!state.originalSnapshot) {
            state.originalSnapshot = {
                mode: deps.getCurrentMode(),
                params: { ...deps.getCurrentParams(deps.getCurrentMode()) },
                pulse: { ...deps.getCurrentPulse() },
            };
        }
        const safeParams = cfg.autoTune ? sanitizeParams(plan.mode, plan.params) : {};
        const safePulse = cfg.controlPulse ? sanitizeBeatEffects(plan.pulse) : null;
        deps.applyDecision({ mode: plan.mode, params: safeParams, pulse: safePulse });
        store.pushRecentMode(plan.mode);
        state.plan = { ...plan, params: safeParams, pulse: safePulse };
        state.pendingPlan = null;
        state.phase = 'applied';
        emit();
    }

    function scheduleApply(plan, timedLines, immediate = false) {
        const cfg = store.getConfig();
        if (immediate || !cfg.switchInGapOnly || isSafeMoment(timedLines, deps.getPosition())) {
            applyPlanNow(plan);
            return;
        }
        state.pendingPlan = plan;
        state.phase = 'waiting_gap';
        emit();
        if (pollTimer) clearInterval(pollTimer);
        const gen = generation;
        pollTimer = setInterval(() => {
            if (disposed || gen !== generation || !state.pendingPlan) {
                if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
                return;
            }
            if (isSafeMoment(timedLines, deps.getPosition())) {
                clearInterval(pollTimer);
                pollTimer = null;
                applyPlanNow(state.pendingPlan);
            }
        }, SAFE_POLL_MS);
    }

    async function computePlan({ song, lines, chorusSegments, duration, theme, modeIds, avoid = [], forceRedo = false, background = false, gen, signal }) {
        const cfg = store.getConfig();
        const key = songKeyOf(song);
        if (!key) return null;
        const mem = store.getSong(key);

        if (!background) await ensureModProfiles(modeIds, gen, signal);
        if (gen !== generation && !background) return null;

        let brief = (!forceRedo && mem?.b?.summary) ? mem.b : null;
        const ctx = buildSongContext({ song, lines, chorusSegments, durationSeconds: duration, theme });
        if (!brief) {
            if (!background) { state.phase = 'briefing'; emit(); }
            const briefRes = await runLlm(BRIEF_SYSTEM, buildBriefUser(ctx), 0.25, signal);
            if (!background && gen !== generation) return null;
            brief = briefRes?.json && typeof briefRes.json === 'object' ? briefRes.json : null;
            if (!brief || !brief.summary) throw new Error('模型未能生成有效的歌曲简报');
            store.setSong(key, { b: brief, bAt: Date.now() });
        }

        const print = briefPrint(brief);
        const taste = store.getTaste();
        const bias = tasteBias(taste, print);
        const { ranked } = rankModes(brief, modeIds, catalog, bias);
        if (!background) {
            state.brief = brief;
            state.ranked = ranked;
            emit();
        }

        // 命中已保存决策且非重选/非规避 -> 复用零 token
        const usableModeSet = new Set(modeIds);
        if (!forceRedo && mem?.d?.mode && usableModeSet.has(mem.d.mode) && !avoid.includes(mem.d.mode)) {
            return {
                plan: { ...mem.d, fromMemory: true },
                brief,
                ranked,
                timedLines: ctx.timedLines,
            };
        }

        if (!background) { state.phase = 'deciding'; emit(); }
        const candidates = ranked.filter((c) => !avoid.includes(c.id)).slice(0, TOP_CANDIDATES);
        const fallbackCandidates = candidates.length ? candidates : ranked.slice(0, TOP_CANDIDATES);
        const others = ranked
            .filter((c) => !fallbackCandidates.some((x) => x.id === c.id) && !avoid.includes(c.id))
            .map((c) => c.id);
        const tasteExamples = similarExamples(taste, print, key, 4).map((it) => describeItem(it, (id) => catalog.labelOf(id)));

        const decRes = await runLlm(
            DECIDE_SYSTEM,
            buildDecideUser({
                song: { title: ctx.title, artist: ctx.artist },
                brief,
                candidates: fallbackCandidates,
                others,
                recentModes: store.getRecentModes(),
                previous: forceRedo ? null : mem?.d || null,
                avoid,
                tasteText: tasteExamples,
                includeTune: cfg.autoTune,
                includePulse: cfg.controlPulse,
                catalog,
            }),
            0.35,
            signal,
        );
        if (!background && gen !== generation) return null;

        const chosenRaw = String(decRes?.json?.mode || '').trim();
        const chosenMode = usableModeSet.has(chosenRaw) && !avoid.includes(chosenRaw)
            ? chosenRaw
            : (fallbackCandidates[0]?.id || modeIds[0]);
        const plan = {
            mode: chosenMode,
            params: sanitizeParams(chosenMode, decRes?.json?.params),
            pulse: cfg.controlPulse ? sanitizeBeatEffects(decRes?.json?.pulse) : null,
            reason: String(decRes?.json?.reason || '').trim().slice(0, 60),
            confidence: Math.max(0, Math.min(1, Number(decRes?.json?.confidence) || 0.7)),
            at: Date.now(),
            fromMemory: false,
        };
        store.setSong(key, { b: brief, bAt: mem?.bAt || Date.now(), d: plan });
        return {
            plan,
            brief,
            ranked,
            timedLines: ctx.timedLines,
            ms: decRes?.ms || 0,
        };
    }

    async function directCurrentSong(opts = {}) {
        const cfg = store.getConfig();
        if (!opts.manual && !cfg.enabled) return;
        const song = deps.getCurrentSong();
        const key = songKeyOf(song);
        if (!key) return;
        if (!opts.manual && cfg.respectManualOverride && deps.hasTrackOverride?.(song)) {
            state = {
                ...state,
                phase: 'skipped',
                songKey: key,
                songTitle: String(song.title || song.song || ''),
                error: '已为本曲保存专属样式，导演跳过',
            };
            emit();
            return;
        }

        cancelPending();
        const gen = generation;
        const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        abortCtl = ctl;
        songEnteredAt = Date.now();
        const modeIds = deps.getModes().map((m) => m.id).filter(Boolean);
        if (!modeIds.length) return;

        const preservedOriginal = (state.songKey === key && state.originalSnapshot)
            ? state.originalSnapshot
            : {
                mode: deps.getCurrentMode(),
                params: { ...deps.getCurrentParams(deps.getCurrentMode()) },
                pulse: { ...deps.getCurrentPulse() },
            };
        state = {
            phase: 'briefing',
            songKey: key,
            songTitle: String(song.title || song.song || ''),
            brief: store.getSong(key)?.b || null,
            ranked: [],
            plan: null,
            error: '',
            feedback: store.getSong(key)?.fb || '',
            originalSnapshot: preservedOriginal,
            pendingPlan: null,
            lastMs: 0,
        };
        emit();

        try {
            const avoid = Array.isArray(opts.avoid) ? opts.avoid : [];
            const result = await computePlan({
                song,
                lines: deps.getCurrentLyrics(),
                chorusSegments: deps.getChorusSegments?.() || [],
                duration: deps.getDuration(),
                theme: deps.getThemeInfo?.() || null,
                modeIds,
                avoid,
                forceRedo: Boolean(opts.forceRedo),
                background: false,
                gen,
                signal: ctl?.signal,
            });
            if (!result || gen !== generation || disposed) return;
            state.lastMs = result.ms || 0;
            scheduleApply(result.plan, result.timedLines, Boolean(opts.immediate));
        } catch (err) {
            if (gen !== generation || disposed) return;
            state.phase = 'error';
            state.error = err?.message || String(err);
            emit();
        }
    }

    /** 仅针对当前模式重新 AI 微调参数（零换模开销） */
    async function retuneCurrentMode() {
        const song = deps.getCurrentSong();
        const key = songKeyOf(song);
        if (!key) return;
        const mem = store.getSong(key);
        if (!mem?.b) return directCurrentSong({ manual: true, immediate: true });
        const modeId = deps.getCurrentMode();
        cancelPending();
        const gen = generation;
        const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        abortCtl = ctl;
        state.phase = 'deciding';
        emit();
        try {
            const res = await runLlm(
                TUNE_SYSTEM,
                buildTuneUser({
                    song: { title: song.title || song.song, artist: song.artist || song.singer },
                    brief: mem.b,
                    modeId,
                    includePulse: store.getConfig().controlPulse,
                    catalog,
                }),
                0.3,
                ctl?.signal,
            );
            if (gen !== generation || disposed) return;
            const plan = {
                mode: modeId,
                params: sanitizeParams(modeId, res?.json?.params),
                pulse: store.getConfig().controlPulse ? sanitizeBeatEffects(res?.json?.pulse) : null,
                reason: String(res?.json?.reason || '已按简报微调参数').slice(0, 60),
                confidence: 0.8,
                at: Date.now(),
                fromMemory: false,
            };
            store.setSong(key, { d: plan });
            applyPlanNow(plan);
        } catch (err) {
            if (gen !== generation || disposed) return;
            state.phase = 'error';
            state.error = err?.message || String(err);
            emit();
        }
    }

    /** 后台预分析下一首（仅写记忆库，不动当前画面） */
    async function prefetchSong(nextSong) {
        const cfg = store.getConfig();
        if (!cfg.enabled || !cfg.prefetchNext || !nextSong) return;
        const key = songKeyOf(nextSong);
        if (!key || key === lastPrefetchKey || key === state.songKey) return;
        if (store.getSong(key)?.d?.mode) return;
        lastPrefetchKey = key;
        const modeIds = deps.getModes().map((m) => m.id).filter(Boolean);
        try {
            await computePlan({
                song: nextSong,
                lines: [],
                chorusSegments: [],
                duration: Number(nextSong.duration || nextSong.interval || 0),
                theme: null,
                modeIds,
                background: true,
                gen: generation,
            });
        } catch {
            // 预热失败静默吞掉，正式播放时会重试
        }
    }

    function recordTaste(kind, toMode, fromMode) {
        const song = deps.getCurrentSong();
        const key = state.songKey || songKeyOf(song);
        if (!key) return;
        const brief = state.brief || store.getSong(key)?.b;
        const print = briefPrint(brief);
        const item = {
            k: key,
            t: String(song?.title || song?.song || '').slice(0, 32),
            ...print,
            kind,
            from: fromMode || '',
            to: toMode || '',
        };
        store.setTaste(addFeedback(store.getTaste(), item));
    }

    /** 宿主检测到用户切换模式时调用（忽略导演自身写入与刚切歌 2s 宽限期） */
    function notifyManualModeChange(newMode) {
        if (!store.getConfig().enabled) return;
        if (!newMode) return;
        const now = Date.now();
        if (now - lastOwnWriteAt < 1200) return;
        if (now - songEnteredAt < USER_CHANGE_GRACE_MS) return;
        const fromMode = state.plan?.mode || '';
        if (settleTimer) clearTimeout(settleTimer);
        settleTimer = setTimeout(() => {
            settleTimer = null;
            if (disposed || deps.getCurrentMode() !== newMode) return;
            recordTaste('switch', newMode, fromMode);
            if (state.songKey) {
                store.setSong(state.songKey, { u: { mode: newMode, params: deps.getCurrentParams(newMode), at: Date.now() } });
            }
            emit();
        }, SETTLE_MS);
    }

    function rate(verdict) {
        const curMode = state.plan?.mode || deps.getCurrentMode();
        if (verdict === 'up') {
            recordTaste('up', curMode, '');
            state.feedback = 'up';
        } else if (verdict === 'down') {
            recordTaste('down', '', curMode);
            state.feedback = 'down';
        }
        if (state.songKey) store.setSong(state.songKey, { fb: state.feedback });
        emit();
    }

    function reroll() {
        const prev = state.plan?.mode || deps.getCurrentMode();
        if (prev) recordTaste('redo', '', prev);
        void directCurrentSong({ manual: true, forceRedo: true, avoid: prev ? [prev] : [], immediate: false });
    }

    function applyNow() {
        if (!state.pendingPlan) return false;
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        applyPlanNow(state.pendingPlan);
        return true;
    }

    function restoreOriginal() {
        if (!state.originalSnapshot) return false;
        const snap = state.originalSnapshot;
        lastOwnWriteAt = Date.now();
        deps.applyDecision({ mode: snap.mode, params: snap.params || {}, pulse: snap.pulse || null });
        state.pendingPlan = null;
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        state.phase = 'idle';
        emit();
        return true;
    }

    function clearSongMemory() {
        if (state.songKey) store.deleteSong(state.songKey);
        state.plan = null;
        state.brief = null;
        state.ranked = [];
        state.feedback = '';
        emit();
    }

    function getState() {
        return {
            ...state,
            config: store.getConfig(),
            usage: store.getUsage(),
            songCount: store.songCount(),
            profileCount: store.profileCount(),
            taste: store.getTaste(),
            labelOf: (id) => catalog.labelOf(id),
        };
    }

    function dispose() {
        disposed = true;
        cancelPending();
    }

    return {
        directCurrentSong,
        retuneCurrentMode,
        prefetchSong,
        notifyManualModeChange,
        rate,
        reroll,
        applyNow,
        restoreOriginal,
        clearSongMemory,
        cancelPending,
        getState,
        catalog,
        dispose,
    };
}
