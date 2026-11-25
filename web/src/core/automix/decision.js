/* ============================================================
 * core/automix/decision.js — 交叉决策纯函数（Automix Phase 2+）
 *
 * 结合 Apple Music AutoMix 策略与专业 DJ 混音规则：
 *   1. 修复倍速方向：`rate = a.bpm / b.bpm`（使 B 向 A 对齐，并支持 2:1 / 1:2 半倍拍折叠）
 *   2. Camelot 调性兼容度：同调/五度/关系调走 Bass Swap；大调性冲突切入 Filter Sweep + 人声凹陷
 *   3. 响度平衡（gainBalanceB）：按 K-加权有效响度差计算进入补偿增益，避免下一首突兀变响
 *   4. 歌词人声避让 & 下拍（Downbeat）锚定：避免 A 尾句清唱未完就淡出，或两人声对撞
 *   5. 同专辑连播豁免（gapless）：保持专辑设计师刻意保留的曲间连贯性
 *   6. 五大混音风格：`beatmatch-bassswap` / `filter-sweep` / `loop-extend` / `phrase-breath` / `tight-cut`
 * ============================================================ */

export const DECISION_DEFAULTS = {
    gapBeatmatch: 8,        /* |Δbpm| ≤ 8 → 可对拍 */
    gapBreath: 30,          /* 8 < gap ≤ 30 → 呼吸点交叉；> 30 → segue */
    minConfidence: 1.5,     /* bpmConfidence 低于此值视为「不收敛」（与 envelope 阈值同源） */
    maxRateDeviation: 0.05, /* 对拍变速窗口 ±5%（DJ 行业常规，preservesPitch 无感区） */
};

/** 混音风格对外展示短词（已在 core/i18n.js 登记英文对照） */
export const AUTOMIX_STYLE_TAG = {
    'beatmatch-bassswap': '节拍混音',
    'filter-sweep': '滤波扫频',
    'loop-extend': '循环延展',
    'phrase-breath': '呼吸交叉',
    'tight-cut': '紧凑切入',
    gapless: '无缝连播',
    none: '正在交叉混音',
};

/**
 * 计算 B 向 A 对拍的有效倍速及等效能隙（含 2:1 / 1:2 半倍拍折叠）。
 * ★ 方向约定：B 的实际速度 = b.bpm * rate === a.bpm ⇒ rate = a.bpm / effectiveBpmB。
 * @param {number} bpmA
 * @param {number} bpmB
 * @returns {{ rate: number, gap: number, factor: 1|2|0.5 }}
 */
export function resolveTempoMatch(bpmA, bpmB) {
    /** @type {Array<{ effB: number, factor: 1|2|0.5 }>} */
    const cands = [
        { effB: bpmB, factor: 1 },
        { effB: bpmB * 2, factor: 2 },
        { effB: bpmB * 0.5, factor: 0.5 },
    ];
    let best = { rate: bpmA / bpmB, gap: Math.abs(bpmA - bpmB), factor: /** @type {1|2|0.5} */ (1) };
    let bestDev = Math.abs(best.rate - 1);
    for (const c of cands) {
        if (!(c.effB > 0)) continue;
        const rate = bpmA / c.effB;
        const gap = Math.abs(bpmA - c.effB);
        const dev = Math.abs(rate - 1);
        /* 仅当折算确实更接近且进入窄对拍域才采用倍拍，避免随意倍频把 gap=10 曲目硬掰进 2x */
        if (c.factor === 1 || (dev < bestDev - 0.01 && dev <= 0.08)) {
            if (dev < bestDev || (c.factor === 1 && dev === bestDev)) {
                bestDev = dev;
                best = { rate, gap, factor: c.factor };
            }
        }
    }
    return best;
}

/**
 * 评估 Camelot 轮盘调性兼容度（距离 ≤1 且同字母或同数字异字母为谐和，距离 ≥3 为大跨度冲突）。
 * @param {{ number?: number, letter?: 'A'|'B', camelot?: string, confidence?: number }|null|undefined} keyA
 * @param {{ number?: number, letter?: 'A'|'B', camelot?: string, confidence?: number }|null|undefined} keyB
 */
export function camelotCompatibility(keyA, keyB) {
    if (!keyA || !keyB || !keyA.number || !keyB.number
        || (keyA.confidence !== undefined && keyA.confidence < 0.38)
        || (keyB.confidence !== undefined && keyB.confidence < 0.38)) {
        return {
            distance: null,
            compatible: true,
            clash: false,
            label: '中性',
            keyA: keyA?.camelot || null,
            keyB: keyB?.camelot || null,
        };
    }
    const rawDiff = Math.abs(keyA.number - keyB.number);
    const step = Math.min(rawDiff, 12 - rawDiff);
    const sameLetter = keyA.letter === keyB.letter;
    if (sameLetter) {
        if (step === 0) return { distance: 0, compatible: true, clash: false, label: '同调', keyA: keyA.camelot, keyB: keyB.camelot };
        if (step === 1) return { distance: 1, compatible: true, clash: false, label: '近调', keyA: keyA.camelot, keyB: keyB.camelot };
        if (step === 2) return { distance: 2, compatible: false, clash: false, label: '升能', keyA: keyA.camelot, keyB: keyB.camelot };
        return { distance: step, compatible: false, clash: true, label: '调性碰撞', keyA: keyA.camelot, keyB: keyB.camelot };
    }
    if (step === 0) return { distance: 0, compatible: true, clash: false, label: '关系调', keyA: keyA.camelot, keyB: keyB.camelot };
    if (step === 1) return { distance: 1.5, compatible: false, clash: false, label: '转调', keyA: keyA.camelot, keyB: keyB.camelot };
    return { distance: step + 1, compatible: false, clash: true, label: '调性碰撞', keyA: keyA.camelot, keyB: keyB.camelot };
}

/** 归一化专辑名（去除豪华版/Remaster 后缀括号及大小写差异） */
export function normalizeAlbumName(raw) {
    if (!raw || typeof raw !== 'string') return '';
    return raw
        .toLowerCase()
        .replace(/[([【（]([^)\]】）]*(deluxe|remaster|edition|live|ost|single|explicit|clean)[^)\]】）]*)[)\]】）]/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * 判断前后两首是否构成「同专辑连播」豁免（不交叉重叠，保留专辑原有曲间连贯）。
 * @param {any} trackA
 * @param {any} trackB
 * @param {{ isShuffle?: boolean, skipSameAlbum?: boolean }} [opts]
 */
export function isSameAlbumSequential(trackA, trackB, opts = {}) {
    if (opts.skipSameAlbum === false || opts.isShuffle) return false;
    if (!trackA || !trackB) return false;
    const albA = normalizeAlbumName(trackA.album || trackA.albumName || trackA.albumname || '');
    const albB = normalizeAlbumName(trackB.album || trackB.albumName || trackB.albumname || '');
    if (!albA || !albB || albA !== albB) return false;
    /* 明确标记为无专辑概念的占位字符串放过 */
    if (/^(unknown|未知专辑|single|单曲|va|various artists)$/i.test(albA)) return false;
    return true;
}

/**
 * 三层策略决策（保持既有返回值口径 `'beatmatch'|'breath'|'segue'|'none'`）。
 * @param {{bpm:number|null, bpmConfidence:number, outroPointMs:number}|null} a 当前曲分析结果
 * @param {{bpm:number|null, bpmConfidence:number, introPointMs:number}|null} b 下一曲分析结果
 * @param {Partial<typeof DECISION_DEFAULTS>} [opts]
 * @returns {'beatmatch'|'breath'|'segue'|'none'}
 */
export function decideCrossfade(a, b, opts = {}) {
    if (!a || !b) return 'none';
    if (!(a.outroPointMs > 0)) return 'none';
    const o = Object.assign({}, DECISION_DEFAULTS, opts);
    const confOk = (t) => t != null && t.bpm != null && t.bpmConfidence >= o.minConfidence;
    if (confOk(a) && confOk(b)) {
        const match = resolveTempoMatch(a.bpm, b.bpm);
        if (match.gap <= o.gapBeatmatch) {
            if (Math.abs(match.rate - 1) <= o.maxRateDeviation) return 'beatmatch';
            return 'breath';
        }
        if (match.gap <= o.gapBreath) return 'breath';
    }
    return 'segue';
}

/**
 * 对拍速率（B 要追齐 A 的拍速：b.bpm * rate === a.bpm ⇒ rate = a.bpm / effectiveBpmB）。
 * @param {{bpm:number|null}|null} a
 * @param {{bpm:number|null}|null} b
 */
export function beatmatchRate(a, b) {
    if (!a || !b || !a.bpm || !b.bpm) return 1;
    return resolveTempoMatch(a.bpm, b.bpm).rate;
}

/** @param {number} v @param {number} lo @param {number} hi */
function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
}

/**
 * 全要素智能交叉规划：结合节拍网格、Downbeat、调性、响度、歌词人声区间与专辑豁免生成完整混音脚本。
 * @param {any} a 当前曲分析结果
 * @param {any} b 下一曲分析结果
 * @param {{
 *   vocalA?: { startMs?: number, endMs?: number }|null,
 *   vocalB?: { startMs?: number, endMs?: number }|null,
 *   sameAlbum?: boolean,
 *   mode?: 'smart'|'beatmatch'|'smooth'|'cut',
 *   overlapFallbackMs?: number,
 *   maxOverlapMs?: number,
 *   minOverlapMs?: number,
 *   decisionOpts?: Partial<typeof DECISION_DEFAULTS>,
 * }} [ctx]
 */
export function planCrossfade(a, b, ctx = {}) {
    const empty = {
        verdict: /** @type {'none'} */ ('none'),
        style: /** @type {'none'|'gapless'} */ (ctx.sameAlbum ? 'gapless' : 'none'),
        overlapMs: 0,
        outStartMs: 0,
        introOffsetMs: 0,
        rate: 1,
        rateReleaseAt: 0.65,
        gainBalanceB: 1,
        harmonic: camelotCompatibility(null, null),
        loopBarA: null,
        fx: {
            useEq: false,
            bassSwapAt: null,
            hpfStartHz: 18,
            hpfEndHz: 18,
            lpfStartHz: 22000,
            lpfEndHz: 22000,
            presenceDuckDb: 0,
            preRollMs: 0,
        },
    };
    if (ctx.sameAlbum) return empty;
    const verdict = decideCrossfade(a, b, ctx.decisionOpts);
    if (verdict === 'none') return empty;

    const overlapFallbackMs = ctx.overlapFallbackMs || 6000;
    const maxOverlapMs = ctx.maxOverlapMs || 16000;
    const minOverlapMs = ctx.minOverlapMs || 2200;
    const durMs = Number(a.durationMs) || 0;
    const mode = ctx.mode || 'smart';

    /* 1. 基础结构出口时长（兼容 v1 缺省 v2 字段时的既定契约） */
    let rawOverlap = overlapFallbackMs;
    if (durMs > 0) {
        const hasV2 = Array.isArray(a.outroDownbeatsMs) || a.outroDropType != null || a.featureVersion >= 2;
        const anchorMs = (hasV2 && Number.isFinite(a.outroIdealStartMs) && a.outroIdealStartMs > 0 && a.outroIdealStartMs < durMs)
            ? a.outroIdealStartMs
            : a.outroPointMs;
        if (anchorMs > 0 && anchorMs < durMs) {
            rawOverlap = clamp(durMs - anchorMs, minOverlapMs, maxOverlapMs);
        } else {
            rawOverlap = overlapFallbackMs;
        }
    }

    /* 2. 人声避让（如果 A 的末句主唱结束得很晚，推迟交叉起点以免把尾句唱段掐半） */
    if (ctx.vocalA && Number.isFinite(ctx.vocalA.endMs) && durMs > 0) {
        const vocalEnd = /** @type {number} */ (ctx.vocalA.endMs);
        const startAt = durMs - rawOverlap;
        if (vocalEnd < durMs - minOverlapMs && startAt < vocalEnd - 500) {
            const safeOverlap = durMs - Math.max(0, vocalEnd - 400);
            rawOverlap = clamp(safeOverlap, minOverlapMs, maxOverlapMs);
        }
    }

    /* 3. B 曲开场位置：默认裁掉前奏静音（introPointMs）；对拍时若首强拍距裁切点 ≤ 1.8s，对齐强拍进场 */
    let introOffsetMs = Math.max(0, Number(b.introPointMs) || 0);
    if (verdict === 'beatmatch' && Array.isArray(b.introDownbeatsMs) && b.introDownbeatsMs.length > 0) {
        const firstDb = b.introDownbeatsMs.find((t) => t >= Math.max(0, introOffsetMs - 150));
        if (firstDb != null && firstDb - introOffsetMs <= 1800) {
            introOffsetMs = Math.round(firstDb);
        }
    }

    /* 4. 跨曲 K-加权响度平衡 */
    let gainBalanceB = 1;
    if (Number.isFinite(a.loudnessDb) && Number.isFinite(b.loudnessDb)) {
        const diffDb = clamp(a.loudnessDb - b.loudnessDb, -5.0, 4.0);
        gainBalanceB = Math.pow(10, diffDb / 20);
    }

    /* 5. 调性兼容性 & 对拍速率 */
    const harmonic = camelotCompatibility(a.outroKey, b.introKey);
    const rate = verdict === 'beatmatch' ? beatmatchRate(a, b) : 1;

    /* 6. 决定交叉风格、重叠上限与 DSP 曲线包络 */
    let overlapMs = rawOverlap;
    /** @type {'beatmatch-bassswap'|'filter-sweep'|'loop-extend'|'phrase-breath'|'tight-cut'} */
    let style;
    let bassSwapAt = /** @type {number|null} */ (null);
    let hpfEndHz;
    let lpfStartHz;
    let presenceDuckDb;
    let loopBarA = null;
    const preRollMs = 800;

    if (mode === 'cut') {
        style = verdict === 'beatmatch' ? 'filter-sweep' : 'tight-cut';
        overlapMs = clamp(overlapMs, 2400, 4800);
        hpfEndHz = 460;
        lpfStartHz = 1400;
        bassSwapAt = verdict === 'beatmatch' ? 0.5 : null;
        presenceDuckDb = -2.0;
    } else if (mode === 'smooth') {
        style = 'phrase-breath';
        hpfEndHz = 180;
        lpfStartHz = 7200;
        presenceDuckDb = -1.0;
    } else if (verdict === 'beatmatch') {
        if (a.outroDropType === 'abrupt' && a.outroLoopBarMs && durMs > 0 && (durMs - a.outroPointMs) < 5500) {
            style = 'loop-extend';
            loopBarA = a.outroLoopBarMs;
            overlapMs = clamp(Math.max(overlapMs, (a.outroLoopBarMs.durationMs || 2000) * 3), 6500, 12000);
            bassSwapAt = 0.5;
            hpfEndHz = 340;
            lpfStartHz = 2800;
            presenceDuckDb = -2.0;
        } else if (harmonic.clash) {
            style = 'filter-sweep';
            overlapMs = clamp(overlapMs, 5000, 10000);
            bassSwapAt = 0.5;
            hpfEndHz = 520;
            lpfStartHz = 1000;
            presenceDuckDb = -2.8;
        } else {
            style = 'beatmatch-bassswap';
            if (mode === 'beatmatch') overlapMs = clamp(Math.max(overlapMs, 8000), 6000, maxOverlapMs);
            bassSwapAt = 0.5;
            hpfEndHz = 260;
            lpfStartHz = 4200;
            presenceDuckDb = -1.5;
        }
    } else if (verdict === 'breath') {
        if (harmonic.clash || a.outroDropType === 'abrupt') {
            style = 'filter-sweep';
            overlapMs = clamp(overlapMs, 3500, 8500);
            hpfEndHz = 480;
            lpfStartHz = 1100;
            presenceDuckDb = -2.5;
        } else {
            style = 'phrase-breath';
            hpfEndHz = 220;
            lpfStartHz = 5800;
            presenceDuckDb = -1.5;
        }
    } else {
        /* segue：BPM 跨度过大或置信低（不改 rate，靠过渡塑形避开混沌） */
        if (a.outroDropType === 'abrupt') {
            style = 'tight-cut';
            overlapMs = clamp(overlapMs, 2400, 4200);
            hpfEndHz = 420;
            lpfStartHz = 1600;
            presenceDuckDb = -2.2;
        } else {
            style = 'filter-sweep';
            overlapMs = clamp(overlapMs, 3200, 9000);
            hpfEndHz = 320;
            lpfStartHz = 2600;
            presenceDuckDb = -2.0;
        }
    }

    /* 如果 A 和 B 都有人声且 B 进入早，轻微缩减重叠或加大中频人声让位凹陷 */
    if (ctx.vocalB && Number.isFinite(ctx.vocalB.startMs)) {
        const bLead = /** @type {number} */ (ctx.vocalB.startMs) - introOffsetMs;
        if (bLead >= 0 && bLead < overlapMs * 0.65) {
            presenceDuckDb = Math.min(presenceDuckDb, -3.0);
        }
    }

    const outStartMs = durMs > 0 ? Math.max(0, durMs - overlapMs) : 0;

    return {
        verdict,
        style,
        overlapMs: Math.round(overlapMs),
        outStartMs: Math.round(outStartMs),
        introOffsetMs: Math.round(introOffsetMs),
        rate,
        rateReleaseAt: 0.56,
        gainBalanceB,
        harmonic,
        loopBarA,
        fx: {
            useEq: true,
            bassSwapAt,
            hpfStartHz: 18,
            hpfEndHz,
            lpfStartHz,
            lpfEndHz: 22000,
            presenceDuckDb,
            preRollMs,
        },
    };
}
