/* ============================================================
 * core/chorusFusion.js — 三层高潮融合引擎（纯逻辑，零 DOM 依赖，可单测）
 *
 * 解决纯声学 RMS 能量检测把前奏/鼓段/尾奏误判为高潮的精度痛点：
 *   Tier 1（官方真值）：自建服务网易云 /song/chorus & 酷狗 /song/climax
 *   Tier 2（歌词结构）：歌词重复主副歌段检测 + 歌词行边界毫秒对齐
 *   Tier 3（声学增强）：去均值频谱自相似 + 人声频段加权 + 位置先验
 * ============================================================ */

/**
 * @typedef {{
 *   start: number,
 *   end: number,
 *   duration?: number,
 *   energy?: number,
 *   confidence?: number,
 *   source?: string,
 *   reason?: string,
 * }} ChorusSeg
 */

const CREDIT_LINE_RE = /^(?:作词|作曲|编曲|词|曲|演唱|歌手|制作人|混音|母带|录音|吉他|贝斯|鼓|键盘|和声|监制|出品|发行|lyricist|composer|arranger|producer|mixed|mastered)\s*[:：]/i;
const PUNCT_SPACE_RE = /[\s.,!?;:'"()[\]{}<>~`@#$%^&*\-_+=|\\/?，。！？；：、“”‘’（）【】《》—…·~]+/g;

/**
 * 规范化歌词文本用于重复段匹配（忽略大小写与标点空格）。
 * @param {string} raw
 * @returns {string}
 */
export function normalizeLyricForChorus(raw) {
    const s = String(raw || '').trim();
    if (!s || CREDIT_LINE_RE.test(s)) return '';
    return s.toLowerCase().replace(PUNCT_SPACE_RE, '');
}

/**
 * 过滤并合并有效高潮段（单位：秒）。
 * @param {Array<{start:number,end:number,energy?:number,confidence?:number,source?:string,reason?:string}>} rawSegs
 * @param {number} [durationSec]
 * @returns {ChorusSeg[]}
 */
export function sanitizeChorusSegments(rawSegs, durationSec = 0) {
    if (!Array.isArray(rawSegs) || !rawSegs.length) return [];
    const maxDur = (typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 10) ? durationSec : 0;
    /** @type {ChorusSeg[]} */
    const cleaned = [];
    for (const item of rawSegs) {
        if (!item) continue;
        let st = Number(item.start);
        let en = Number(item.end);
        if (!Number.isFinite(st) || !Number.isFinite(en)) continue;
        if (st < 0) st = 0;
        if (maxDur > 0) {
            st = Math.min(st, maxDur);
            en = Math.min(en, maxDur);
        }
        if (en - st < 4) continue;
        cleaned.push({
            start: Math.round(st * 10) / 10,
            end: Math.round(en * 10) / 10,
            duration: Math.round((en - st) * 10) / 10,
            energy: Number.isFinite(item.energy) ? Number(item.energy) : 0.92,
            confidence: Number.isFinite(item.confidence) ? Number(item.confidence) : 0.9,
            source: item.source || 'unknown',
            reason: item.reason || '',
        });
    }
    if (!cleaned.length) return [];
    cleaned.sort((a, b) => a.start - b.start);

    /** @type {ChorusSeg[]} */
    const merged = [];
    for (const seg of cleaned) {
        const prev = merged.length ? merged[merged.length - 1] : null;
        if (prev && seg.start <= prev.end + 2.5) {
            prev.end = Math.max(prev.end, seg.end);
            prev.duration = Math.round((prev.end - prev.start) * 10) / 10;
            prev.energy = Math.max(prev.energy || 0, seg.energy || 0);
            prev.confidence = Math.max(prev.confidence || 0, seg.confidence || 0);
        } else {
            merged.push({ ...seg });
        }
    }
    return merged;
}

/**
 * 解析网易云自建 /song/chorus 响应（支持直出与 response/data 外套）。
 * 典型载荷：{ chorus: [{ id, startTime, endTime }], code: 200 }（毫秒制）。
 * @param {any} payload
 * @param {number} [durationSec]
 * @returns {ChorusSeg[]}
 */
export function parseNeteaseChorus(payload, durationSec = 0) {
    if (!payload || typeof payload !== 'object') return [];
    const root = payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data)
        ? payload.data
        : (payload.response && typeof payload.response === 'object' ? payload.response : payload);
    const list = Array.isArray(root.chorus)
        ? root.chorus
        : (Array.isArray(payload.chorus) ? payload.chorus : (Array.isArray(payload.data) ? payload.data : []));
    /** @type {ChorusSeg[]} */
    const out = [];
    for (const row of list) {
        if (!row || typeof row !== 'object') continue;
        const stMs = Number(row.startTime ?? row.start_time ?? row.start);
        const enMs = Number(row.endTime ?? row.end_time ?? row.end);
        if (!Number.isFinite(stMs) || !Number.isFinite(enMs) || enMs <= stMs) continue;
        /* 自动识别毫秒 vs 秒：正常歌曲不会在 500 秒后开始毫秒段 */
        const isMs = enMs > 600 || stMs > 600;
        const start = isMs ? stMs / 1000 : stMs;
        const end = isMs ? enMs / 1000 : enMs;
        if (end - start < 4 || end - start > 120) continue;
        out.push({
            start,
            end,
            energy: 0.96,
            confidence: 0.98,
            source: 'selfhost-netease',
            reason: '网易云官方副歌',
        });
    }
    return sanitizeChorusSegments(out, durationSec);
}

/**
 * 解析酷狗自建 /song/climax 响应（支持数组与 data/response 外套）。
 * 典型载荷：{ data: [{ start_time: "52100", timelength: "28400" }] }（毫秒制）。
 * @param {any} payload
 * @param {number} [durationSec]
 * @returns {ChorusSeg[]}
 */
export function parseKugouClimax(payload, durationSec = 0) {
    if (!payload || typeof payload !== 'object') return [];
    let list = null;
    if (Array.isArray(payload.data)) list = payload.data;
    else if (payload.data && Array.isArray(payload.data.data)) list = payload.data.data;
    else if (payload.response && Array.isArray(payload.response.data)) list = payload.response.data;
    else if (Array.isArray(payload.climax)) list = payload.climax;
    else if (payload.data && typeof payload.data === 'object' && ('start_time' in payload.data || 'startTime' in payload.data)) {
        list = [payload.data];
    }
    if (!Array.isArray(list)) return [];

    /** @type {ChorusSeg[]} */
    const out = [];
    for (const row of list) {
        if (!row || typeof row !== 'object') continue;
        const stRaw = Number(row.start_time ?? row.startTime ?? row.start);
        const lenRaw = Number(row.timelength ?? row.duration ?? row.length ?? 0);
        const enRaw = Number(row.end_time ?? row.endTime ?? (Number.isFinite(stRaw) && lenRaw > 0 ? stRaw + lenRaw : NaN));
        if (!Number.isFinite(stRaw) || !Number.isFinite(enRaw) || enRaw <= stRaw) continue;
        const isMs = enRaw > 600 || stRaw > 600 || lenRaw > 600;
        const start = isMs ? stRaw / 1000 : stRaw;
        const end = isMs ? enRaw / 1000 : enRaw;
        if (end - start < 4 || end - start > 120) continue;
        out.push({
            start,
            end,
            energy: 0.96,
            confidence: 0.97,
            source: 'selfhost-kugou',
            reason: '酷狗官方高潮',
        });
    }
    return sanitizeChorusSegments(out, durationSec);
}

/**
 * 两个规范化词串的字符二元组（bigram）Dice 相似度，兼容微差重复句（如结尾多一个语气词）。
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function textSimilarity(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    if (a.length < 4 || b.length < 4) return 0;
    if (a.includes(b) || b.includes(a)) {
        return Math.min(a.length, b.length) / Math.max(a.length, b.length);
    }
    /** @type {Map<string, number>} */
    const bigrams = new Map();
    for (let i = 0; i < a.length - 1; i++) {
        const bg = a.slice(i, i + 2);
        bigrams.set(bg, (bigrams.get(bg) || 0) + 1);
    }
    let hit = 0;
    for (let i = 0; i < b.length - 1; i++) {
        const bg = b.slice(i, i + 2);
        const c = bigrams.get(bg) || 0;
        if (c > 0) {
            hit++;
            bigrams.set(bg, c - 1);
        }
    }
    return (2 * hit) / ((a.length - 1) + (b.length - 1));
}

/**
 * 从时间轴歌词识别重复副歌段：
 * 在绝大多数流行/摇滚/民谣歌曲中，间隔 ≥18 秒再次出现的连续歌词段落即真实副歌，
 * 且起点/终点天然精确到歌词毫秒时间戳。
 * @param {Array<any>} lyrics
 * @param {number} [durationSec]
 * @returns {ChorusSeg[]}
 */
export function detectChorusFromLyrics(lyrics, durationSec = 0) {
    if (!Array.isArray(lyrics) || lyrics.length < 6) return [];

    /** @type {Array<{idx:number, startSec:number, endSec:number, norm:string}>} */
    const rows = [];
    for (let i = 0; i < lyrics.length; i++) {
        const l = lyrics[i];
        if (!l) continue;
        const rawStart = Number(l.start ?? l.time);
        if (!Number.isFinite(rawStart) || rawStart < 0) continue;
        const norm = normalizeLyricForChorus(l.original || l.text || '');
        if (!norm || norm.length < 3) continue;
        const startSec = rawStart > 600 ? rawStart / 1000 : rawStart;
        const nextL = lyrics[i + 1];
        const nextRaw = nextL ? Number(nextL.start ?? nextL.time) : NaN;
        const nextSec = Number.isFinite(nextRaw) ? (nextRaw > 600 ? nextRaw / 1000 : nextRaw) : NaN;
        const rawEnd = Number(l.end);
        let endSec = Number.isFinite(rawEnd) && rawEnd > rawStart
            ? (rawEnd > 600 ? rawEnd / 1000 : rawEnd)
            : (Number.isFinite(nextSec) && nextSec > startSec ? Math.min(nextSec, startSec + 8) : startSec + 4);
        if (endSec <= startSec) endSec = startSec + 3;
        rows.push({ idx: i, startSec, endSec, norm });
    }
    if (rows.length < 6) return [];

    const lastRow = rows[rows.length - 1];
    const totalDur = (durationSec > 10) ? durationSec : (lastRow ? lastRow.endSec + 5 : 180);

    /* 为每行计算「跨段落重复次数」（相距 >= 18s 的相似句） */
    const n = rows.length;
    /** @type {number[]} */
    const repScore = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
        const ri = rows[i];
        if (!ri) continue;
        for (let j = i + 1; j < n; j++) {
            const rj = rows[j];
            if (!rj) continue;
            if (rj.startSec - ri.startSec < 18) continue;
            const sim = textSimilarity(ri.norm, rj.norm);
            if (sim >= 0.72) {
                repScore[i] = (repScore[i] || 0) + 1;
                repScore[j] = (repScore[j] || 0) + 1;
            }
        }
    }

    /* 把连续被标记为重复的行（允许中间夹 1 行过渡词）聚合成副歌候选段 */
    /** @type {Array<{start:number,end:number,hits:number,lines:number}>} */
    const blocks = [];
    let i = 0;
    while (i < n) {
        if ((repScore[i] || 0) <= 0) { i++; continue; }
        let startI = i;
        let endI = i;
        let hits = repScore[i] || 0;
        let linesCount = 1;
        let gap = 0;
        let j = i + 1;
        while (j < n) {
            const prevR = rows[endI];
            const curR = rows[j];
            if (!prevR || !curR) break;
            if (curR.startSec - prevR.endSec > 12) break;
            if ((repScore[j] || 0) > 0) {
                endI = j;
                hits += repScore[j] || 0;
                linesCount++;
                gap = 0;
            } else if (gap < 1 && j + 1 < n && (repScore[j + 1] || 0) > 0) {
                gap++;
            } else {
                break;
            }
            j++;
        }
        const stRow = rows[startI];
        const enRow = rows[endI];
        if (stRow && enRow) {
            const dur = enRow.endSec - stRow.startSec;
            /* 至少 2 句重复歌词且时长 8~55s，排除开头 <8% 纯标题复读 */
            if (linesCount >= 2 && dur >= 8 && dur <= 58 && stRow.startSec >= totalDur * 0.08) {
                blocks.push({ start: stRow.startSec, end: enRow.endSec, hits, lines: linesCount });
            }
        }
        i = Math.max(i + 1, endI + 1);
    }

    if (!blocks.length) return [];

    /* 选出最具代表性的 1~3 个副歌段 */
    const scored = blocks.map((b) => {
        const midRatio = ((b.start + b.end) * 0.5) / Math.max(1, totalDur);
        const posPrior = (midRatio >= 0.18 && midRatio <= 0.88) ? 1.15 : 0.75;
        return {
            start: b.start,
            end: b.end,
            score: (b.hits + b.lines * 0.6) * posPrior,
            energy: Math.min(0.95, 0.72 + b.lines * 0.04),
            confidence: Math.min(0.94, 0.76 + b.lines * 0.04),
            source: 'lyrics-repetition',
            reason: `歌词副歌复现(${b.lines}句)`,
        };
    });

    scored.sort((a, b) => b.score - a.score);
    const picked = scored.slice(0, 3).sort((a, b) => a.start - b.start);
    return sanitizeChorusSegments(picked, totalDur);
}

/**
 * 将高潮起点柔和吸附到 ±1.8 秒内最近的歌词行起点，避免切在半句中间。
 * @param {ChorusSeg[]} segs
 * @param {Array<any>} lyrics
 * @returns {ChorusSeg[]}
 */
export function snapChorusToLyricBoundaries(segs, lyrics) {
    if (!Array.isArray(segs) || !segs.length || !Array.isArray(lyrics) || !lyrics.length) return segs || [];
    /** @type {number[]} */
    const lineStarts = [];
    for (const l of lyrics) {
        if (!l) continue;
        const raw = Number(l.start ?? l.time);
        if (!Number.isFinite(raw) || raw < 0) continue;
        const text = normalizeLyricForChorus(l.original || l.text || '');
        if (!text) continue;
        lineStarts.push(raw > 600 ? raw / 1000 : raw);
    }
    if (!lineStarts.length) return segs;

    return segs.map((seg) => {
        let bestStart = seg.start;
        let bestDist = 1.8;
        for (const ls of lineStarts) {
            const d = Math.abs(ls - seg.start);
            if (d < bestDist) {
                bestDist = d;
                bestStart = ls;
            }
        }
        const snappedEnd = Math.max(bestStart + 6, seg.end);
        return {
            ...seg,
            start: Math.round(bestStart * 10) / 10,
            end: Math.round(snappedEnd * 10) / 10,
            duration: Math.round((snappedEnd - bestStart) * 10) / 10,
        };
    });
}

/**
 * 压缩碎片化高潮段：
 *   1. 合并间距 <= mergeGapSec（默认 8s）的相邻段，消除副歌换气/过门导致的断片；
 *   2. 若存在 >= 12s 的完整副歌，过滤掉 < 11s 的零碎短段；
 *   3. 最多保留 maxSegments（默认 2）段最具代表性的连续高潮，避免「3 段又碎又短」。
 * @param {ChorusSeg[]} segs
 * @param {number} [durationSec=0]
 * @param {{ mergeGapSec?: number, minKeepSec?: number, maxSegments?: number }} [opts]
 * @returns {ChorusSeg[]}
 */
export function compactChorusSegments(segs, durationSec = 0, opts = {}) {
    const mergeGap = Number.isFinite(opts.mergeGapSec) ? Number(opts.mergeGapSec) : 8;
    const minKeep = Number.isFinite(opts.minKeepSec) ? Number(opts.minKeepSec) : 11;
    const maxSegs = Number.isFinite(opts.maxSegments) ? Number(opts.maxSegments) : 2;
    const base = sanitizeChorusSegments(segs, durationSec);
    if (!base.length) return [];

    /** @type {ChorusSeg[]} */
    const merged = [];
    for (const seg of base) {
        const prev = merged.length ? merged[merged.length - 1] : null;
        if (prev && seg.start - prev.end <= mergeGap) {
            prev.end = Math.max(prev.end, seg.end);
            prev.duration = Math.round((prev.end - prev.start) * 10) / 10;
            prev.energy = Math.max(prev.energy || 0, seg.energy || 0);
            prev.confidence = Math.max(prev.confidence || 0, seg.confidence || 0);
        } else {
            merged.push({ ...seg });
        }
    }

    let kept = merged;
    if (kept.length > 1) {
        const substantial = kept.filter((s) => (s.end - s.start) >= minKeep);
        if (substantial.length > 0) kept = substantial;
    }

    if (kept.length > maxSegs) {
        kept = kept
            .slice()
            .sort((a, b) => {
                const durA = Math.max(4, a.end - a.start);
                const durB = Math.max(4, b.end - b.start);
                const scoreA = ((a.confidence || 0.85) * 0.45 + (a.energy || 0.8) * 0.55) * Math.min(1.25, Math.sqrt(durA / 24));
                const scoreB = ((b.confidence || 0.85) * 0.45 + (b.energy || 0.8) * 0.55) * Math.min(1.25, Math.sqrt(durB / 24));
                return scoreB - scoreA;
            })
            .slice(0, maxSegs)
            .sort((a, b) => a.start - b.start);
    }

    return kept;
}

/**
 * 结合 FFT 0.5s 频谱画像对高潮段（包括酷狗/网易官方高潮与声学/歌词高潮）进行起止边界精校：
 *   - 起点在 ±3.5s 内对齐人声能量 + 谱通量（鼓点/情绪爆发）跃升沿；
 *   - 终点在 ±4.5s 内对齐能量回落沿；
 *   - 自动合并碎片、剔除短碎段并限制最多 2 段主高潮。
 * @param {ChorusSeg[]} segs
 * @param {Array<{time:number,energy:number,vocalEnergy?:number,flux?:number,brightness?:number}>} spectralProfile
 * @param {number} [durationSec=0]
 * @returns {ChorusSeg[]}
 */
export function refineChorusWithSpectrum(segs, spectralProfile, durationSec = 0) {
    const compacted = compactChorusSegments(segs, durationSec);
    if (!compacted.length) return [];
    if (!Array.isArray(spectralProfile) || spectralProfile.length < 8) return compacted;

    const sp = spectralProfile;
    const maxDur = (typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 10)
        ? durationSec
        : (sp[sp.length - 1]?.time || 0);

    /** 组合人声能量 + 总能量 + 谱通量作为高潮边界强度 @param {any} pt */
    const sigAt = (pt) => {
        if (!pt) return 0;
        const v = Number(pt.vocalEnergy ?? pt.energy) || 0;
        const e = Number(pt.energy) || 0;
        const fl = Number(pt.flux) || 0;
        return v * 0.48 + e * 0.34 + fl * 0.18;
    };

    const refined = compacted.map((seg) => {
        let sumIn = 0;
        let cntIn = 0;
        for (const pt of sp) {
            if (pt && pt.time >= seg.start && pt.time <= seg.end) {
                sumIn += sigAt(pt);
                cntIn++;
            }
        }
        const meanIn = cntIn > 0 ? sumIn / cntIn : 0.65;
        const riseThreshold = Math.max(0.32, meanIn * 0.72);

        /* 1. 起点精校：在 [start - 3.5, start + 3.5] 找能量阶跃最大的起爆点 */
        let bestStart = seg.start;
        let bestRiseScore = 0.08;
        for (let i = 1; i < sp.length - 1; i++) {
            const pt = sp[i];
            if (!pt) continue;
            const dt = pt.time - seg.start;
            if (dt < -3.5 || dt > 3.5) continue;
            const before = (sigAt(sp[i - 1]) + sigAt(sp[Math.max(0, i - 2)])) * 0.5;
            const after = (sigAt(pt) + sigAt(sp[i + 1])) * 0.5;
            const step = after - before;
            const fluxBoost = (Number(pt.flux) || 0) * 0.22;
            const prox = 1 - Math.abs(dt) / 5.5;
            if (after >= riseThreshold && step > 0.04) {
                const score = (step + fluxBoost) * prox;
                if (score > bestRiseScore) {
                    bestRiseScore = score;
                    bestStart = pt.time;
                }
            }
        }

        /* 2. 终点精校：在 [end - 4.0, end + 4.5] 找高潮能量回落点 */
        let bestEnd = seg.end;
        let bestDropScore = 0.08;
        for (let i = 1; i < sp.length - 1; i++) {
            const pt = sp[i];
            if (!pt) continue;
            const dt = pt.time - seg.end;
            if (dt < -4.0 || dt > 4.5) continue;
            const before = (sigAt(sp[i - 1]) + sigAt(pt)) * 0.5;
            const after = (sigAt(sp[i + 1]) + sigAt(sp[Math.min(sp.length - 1, i + 2)])) * 0.5;
            const drop = before - after;
            const prox = 1 - Math.abs(dt) / 6.5;
            if (before >= riseThreshold * 0.85 && drop > 0.05) {
                const score = drop * prox;
                if (score > bestDropScore) {
                    const nextPt = sp[i + 1];
                    if (nextPt) {
                        bestDropScore = score;
                        bestEnd = nextPt.time;
                    }
                }
            }
        }

        if (maxDur > 10) {
            bestStart = Math.max(0, Math.min(maxDur - 8, bestStart));
            bestEnd = Math.max(bestStart + 10, Math.min(maxDur, bestEnd));
        } else if (bestEnd - bestStart < 10) {
            bestStart = seg.start;
            bestEnd = seg.end;
        }

        /* 用精校区间内真实 FFT 均值刷新 energy */
        let eSum = 0;
        let eCnt = 0;
        for (const pt of sp) {
            if (pt && pt.time >= bestStart && pt.time <= bestEnd) {
                eSum += sigAt(pt);
                eCnt++;
            }
        }
        const realEnergy = eCnt > 0 ? Math.min(0.99, Math.max(0.45, eSum / eCnt)) : (seg.energy || 0.88);
        const reasonBase = seg.reason || '高潮段';
        const reason = reasonBase.includes('FFT') ? reasonBase : `${reasonBase}+FFT频谱精校`;

        return {
            ...seg,
            start: Math.round(bestStart * 10) / 10,
            end: Math.round(bestEnd * 10) / 10,
            duration: Math.round((bestEnd - bestStart) * 10) / 10,
            energy: Math.round(realEnergy * 100) / 100,
            confidence: Math.round(Math.min(0.99, (seg.confidence || 0.88) + 0.02) * 100) / 100,
            reason,
        };
    });

    return compactChorusSegments(refined, durationSec);
}

/**
 * 三层高潮融合主入口：
 *   1. 自建官方高潮接口优先（酷狗 /song/climax、网易云 /song/chorus），
 *      若有 FFT 频谱画像则进行边界精校 + 去碎片，并柔和吸附到歌词句首；
 *   2. 若有歌词重复段 + 声学高潮段：用声学能量与 FFT 频谱验证并收口至 1~2 段主高潮；
 *   3. 否则回落至歌词重复段或升级版声学高潮段。
 * @param {{
 *   selfhostSegments?: ChorusSeg[],
 *   lyricSegments?: ChorusSeg[],
 *   acousticSegments?: ChorusSeg[],
 *   spectralProfile?: Array<{time:number,energy:number,vocalEnergy?:number,flux?:number,brightness?:number}>,
 *   lyrics?: Array<any>,
 *   durationSec?: number,
 * }} input
 * @returns {{ segments: ChorusSeg[], source: string }}
 */
export function fuseChorusSources(input = {}) {
    const dur = Number(input.durationSec) || 0;
    const lyrics = Array.isArray(input.lyrics) ? input.lyrics : [];
    const spectralProfile = Array.isArray(input.spectralProfile) ? input.spectralProfile : [];
    const hasSpectrum = spectralProfile.length >= 8;

    const official = compactChorusSegments(input.selfhostSegments || [], dur);
    if (official.length > 0) {
        const refined = hasSpectrum ? refineChorusWithSpectrum(official, spectralProfile, dur) : official;
        const snapped = snapChorusToLyricBoundaries(refined, lyrics);
        const firstSrc = (snapped[0] && snapped[0].source) || 'selfhost';
        return { segments: snapped, source: firstSrc };
    }

    const lyricSegs = compactChorusSegments(input.lyricSegments || [], dur);
    const acousticSegs = compactChorusSegments(input.acousticSegments || [], dur);

    if (lyricSegs.length > 0 && acousticSegs.length > 0) {
        /* 融合：歌词提供精准句边界，声学能量确认哪几段是真高潮 */
        const boosted = lyricSegs.map((ls) => {
            let overlapSec = 0;
            let bestAcEnergy = 0;
            for (const ac of acousticSegs) {
                const ov = Math.max(0, Math.min(ls.end, ac.end) - Math.max(ls.start, ac.start));
                if (ov > overlapSec) {
                    overlapSec = ov;
                    bestAcEnergy = ac.energy || 0.8;
                }
            }
            const ovRatio = overlapSec / Math.max(1, ls.end - ls.start);
            return {
                ...ls,
                energy: Math.round(Math.max(ls.energy || 0.75, bestAcEnergy) * 100) / 100,
                confidence: Math.round(Math.min(0.96, (ls.confidence || 0.8) + ovRatio * 0.14) * 100) / 100,
                source: ovRatio >= 0.25 ? 'lyrics+acoustic' : 'lyrics-repetition',
                reason: ovRatio >= 0.25 ? '歌词+声学双验证' : (ls.reason || '歌词副歌复现'),
            };
        });
        const finalBoosted = hasSpectrum ? refineChorusWithSpectrum(boosted, spectralProfile, dur) : compactChorusSegments(boosted, dur);
        return { segments: finalBoosted, source: 'lyrics+acoustic' };
    }

    if (lyricSegs.length > 0) {
        const finalLyric = hasSpectrum ? refineChorusWithSpectrum(lyricSegs, spectralProfile, dur) : lyricSegs;
        return { segments: finalLyric, source: 'lyrics-repetition' };
    }

    if (acousticSegs.length > 0) {
        const refinedAc = hasSpectrum ? refineChorusWithSpectrum(acousticSegs, spectralProfile, dur) : acousticSegs;
        const snapped = snapChorusToLyricBoundaries(refinedAc, lyrics);
        return {
            segments: snapped.map((s) => ({
                ...s,
                source: s.source && s.source !== 'unknown' ? s.source : 'acoustic',
                reason: s.reason || '声学能量+频谱重复',
            })),
            source: 'acoustic',
        };
    }

    return { segments: [], source: 'none' };
}
