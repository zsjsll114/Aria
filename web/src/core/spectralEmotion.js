/* ============================================================
 * core/spectralEmotion.js — 频谱-节奏联动情感词调制 & 增强型纯音乐守卫
 *
 * 纯逻辑模块（零 DOM / 零网络依赖，可完整单测）：
 *   1. isInstrumentalTrack：融合标题/专辑标签 + 歌词有效内容 + 频谱人声能量比，
 *      精准拦截纯音乐/伴奏/消音/纯钢琴等曲目，防止硬凑情感词或误替换逐字歌词。
 *   2. computeLineAcousticProfile：结合 FFT 0.5s 频谱剖面（能量/人声频段/谱通量/明亮度）、
 *      高潮段落与 BPM 节拍相位，为每一行歌词计算声学-节奏强度 [0, 1]。
 *   3. modulateEmotionWordsWithSpectrum：将情感词绑定到高能量/强节奏/副歌爆发的歌词行，
 *      压制平淡主歌/弱能量过门处的无意义上色，并按声学强度输出动态发光倍率。
 * ============================================================ */

/** 强纯音乐/伴奏标题特征（即使抓取到错误歌词也应视作纯音乐/伴奏） */
const STRONG_INSTRUMENTAL_TITLE_RE = /(?:纯音乐|原版伴奏|消音版|无人声|纯钢琴|八音盒|卡拉\s*ok|(?:\(|（|\[|【|\s|[-_—·])伴奏(?:\)|）|\]|】|$|\s)|(?:\(|（|\[|【)\s*(?:inst\.?|instrumental|off[\s_-]?vocal|karaoke|minus[\s_-]?one|backing[\s_-]?track|bgm|no[\s_-]?vocal)\s*(?:\)|）|\]|】)|\b(?:instrumental|off[\s_-]?vocal|karaoke|minus[\s_-]?one|backing[\s_-]?track)\b|カラオケ|インスト(?:ゥルメンタル)?|オルゴール)/iu;

/** 弱纯音乐标题特征（需结合歌词稀缺或频谱低人声比确认，避免误伤带人声的钢琴版翻唱） */
const SOFT_INSTRUMENTAL_TITLE_RE = /(?:钢琴版|钢琴曲|吉他版|轻音乐|演奏版|器乐版|弦乐版|交响版|配乐|纯享版|\bbgm\b|\bpiano[\s_-]?(?:ver\.?|version|solo)\b|\borchestral[\s_-]?(?:ver\.?|version)\b|\bacoustic[\s_-]?inst|ピアノ版)/iu;

/** 歌词内常见的纯音乐/无歌词提示句 */
const INSTRUMENTAL_NOTICE_RE = /^(?:(?:此歌曲为|本曲为|以下为)?(?:没有填词的)?纯音乐(?:[,，、\s]*(?:请|请您|敬请)?欣赏)?|纯音乐[,，、\s]*(?:请|请您|敬请)?欣赏|(?:please\s+)?enjoy(?:\s+the)?\s+(?:instrumental|music)|instrumental(?:\s+only|\s+music|\s+version)?|no\s+lyrics?(?:\s+available)?|interlude|outro|intro|music(?:\s+only)?|间奏|尾奏|前奏|过门|伴奏|无人声|纯乐器|暂无歌词|无歌词|纯音乐请欣赏)[!！.。♪♫~～—…\s]*$/iu;

/** 制作名单/元信息行 */
const CREDIT_LINE_RE = /^(?:作词|作曲|词曲|编曲|填词|谱曲|词|曲|编|制作人?|监制|混音|母带|录音|出品人?|发行|版权|和声|配唱|吉他|贝斯|钢琴|弦乐|鼓|键盘|企划|策划|统筹|文案|翻译|原唱|翻唱|演唱|演奏|指挥|乐团|歌手|后期|鸣谢|音乐总监|录音棚|母带室|OP|SP|Lyricist|Composer|Arranger|Producer|Mixed|Mastering|Recording|Vocals?|Guitar|Piano|Strings|Orchestra|Conductor|Performed|Supervisor)\s*[:：]/iu;

/** 纯符号/音符/空白行 */
const SYMBOL_ONLY_RE = /^[♪♫♩♬★☆•·.\-_—~～…()（）[\]【】\s\p{P}\p{S}]+$/u;

/** 无需词边界的东亚表意文字 */
const CJK_CHAR_RE = /[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]/u;

/**
 * 清理单行歌词文本（去除行号、耗时标签、时间戳、括号内无歌词提示）。
 * @param {any} raw
 * @returns {string}
 */
export function cleanLyricLineText(raw) {
    const s = typeof raw === 'string'
        ? raw
        : String((raw && (raw.original ?? raw.text)) ?? '');
    return s
        .replace(/^L\d+\s+/u, '')
        .replace(/^\[\d+ms\](?:★\[CHORUS\]|[★◆])?\s*/u, '')
        .replace(/^★\[CHORUS\]\s*/u, '')
        .replace(/\[\d{1,3}:\d{2}(?:\.\d{1,3})?\]/g, '')
        .replace(/[(（](?:无歌词|纯音乐|no\s*lyrics?|instrumental)[)）]/giu, '')
        .trim();
}

/**
 * 统计歌词中的有效文本行与有效字词数（排除纯音乐提示、制作名单与纯音符）。
 * @param {string|Array<any>|null|undefined} lyricsInput
 * @returns {{
 *   totalLines: number,
 *   effectiveLineCount: number,
 *   effectiveChars: number,
 *   hasInstrumentalNotice: boolean,
 *   creditOnly: boolean,
 * }}
 */
export function inspectLyricsContent(lyricsInput) {
    /** @type {string[]} */
    let rawLines = [];
    if (Array.isArray(lyricsInput)) {
        rawLines = lyricsInput.map(l => cleanLyricLineText(l));
    } else if (typeof lyricsInput === 'string') {
        rawLines = lyricsInput.split(/\r?\n/).map(l => cleanLyricLineText(l));
    }

    let totalLines = 0;
    let effectiveLineCount = 0;
    let cjkChars = 0;
    let nonCjkWords = 0;
    let creditLines = 0;
    let hasInstrumentalNotice = false;

    for (const cleaned of rawLines) {
        if (!cleaned) continue;
        totalLines++;
        if (INSTRUMENTAL_NOTICE_RE.test(cleaned)) {
            hasInstrumentalNotice = true;
            continue;
        }
        if (CREDIT_LINE_RE.test(cleaned)) {
            creditLines++;
            continue;
        }
        if (SYMBOL_ONLY_RE.test(cleaned)) continue;

        const cjkMatches = cleaned.match(/[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]/gu);
        const nonCjk = cleaned.replace(/[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]/gu, ' ');
        /* 支持所有 Unicode 字母文字（拉丁/西里尔俄语/希腊/阿拉伯/希伯来/印地等） */
        const wordMatches = nonCjk.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu);
        const lineCjk = cjkMatches ? cjkMatches.length : 0;
        const lineWords = wordMatches ? wordMatches.length : 0;
        if (lineCjk + lineWords === 0) continue;

        cjkChars += lineCjk;
        nonCjkWords += lineWords;
        effectiveLineCount++;
    }

    const effectiveChars = cjkChars + nonCjkWords * 2;
    const creditOnly = totalLines > 0 && effectiveLineCount === 0 && creditLines > 0;
    return {
        totalLines,
        effectiveLineCount,
        effectiveChars,
        hasInstrumentalNotice,
        creditOnly,
    };
}

/**
 * 增强型纯音乐检测：综合歌曲元数据（标题/专辑）、歌词内容与 FFT 频谱人声占比。
 * @param {{
 *   songData?: any,
 *   lyrics?: string|Array<any>|null,
 *   spectralProfile?: Array<{time:number,energy:number,vocalEnergy?:number,flux?:number,brightness?:number}>|null,
 * }} [input]
 * @returns {{
 *   isInstrumental: boolean,
 *   reason: string,
 *   confidence: number,
 *   effectiveLineCount: number,
 *   effectiveChars: number,
 * }}
 */
export function isInstrumentalTrack(input = {}) {
    const songData = (input && input.songData) || {};
    const title = String(songData.title || songData.song || songData.name || '').trim();
    const album = String(songData.album || '').trim();
    const combinedMeta = album ? `${title} ${album}` : title;
    const hasLyricsInput = input && input.lyrics !== undefined && input.lyrics !== null;
    const info = inspectLyricsContent(input ? input.lyrics : null);

    /* 1. 强纯音乐/伴奏标题（如「伴奏」「Off Vocal」「Instrumental」「纯音乐」「八音盒」） */
    if (title && STRONG_INSTRUMENTAL_TITLE_RE.test(title)) {
        return {
            isInstrumental: true,
            reason: 'title-strong-instrumental',
            confidence: 0.97,
            effectiveLineCount: info.effectiveLineCount,
            effectiveChars: info.effectiveChars,
        };
    }

    /* 2. 歌词明确声明纯音乐且几乎没有有效歌词行 */
    if (info.hasInstrumentalNotice && info.effectiveLineCount <= 2) {
        return {
            isInstrumental: true,
            reason: 'lyrics-instrumental-notice',
            confidence: 0.96,
            effectiveLineCount: info.effectiveLineCount,
            effectiveChars: info.effectiveChars,
        };
    }

    /* 3. 仅有制作名单或有效字数极少（有歌词输入但剔除名单/符号后无实质内容） */
    if (hasLyricsInput && info.totalLines > 0) {
        if (info.creditOnly) {
            return {
                isInstrumental: true,
                reason: 'lyrics-credit-only',
                confidence: 0.94,
                effectiveLineCount: 0,
                effectiveChars: 0,
            };
        }
        if (info.effectiveLineCount === 0 || info.effectiveChars < 14) {
            return {
                isInstrumental: true,
                reason: 'lyrics-insufficient-content',
                confidence: 0.92,
                effectiveLineCount: info.effectiveLineCount,
                effectiveChars: info.effectiveChars,
            };
        }
        /* 仅 1~2 行且疑似只重复标题/极短占位 */
        if (info.effectiveLineCount <= 2 && info.effectiveChars < 24) {
            return {
                isInstrumental: true,
                reason: 'lyrics-sparse-placeholder',
                confidence: 0.85,
                effectiveLineCount: info.effectiveLineCount,
                effectiveChars: info.effectiveChars,
            };
        }
    }

    /* 4. 弱纯音乐标题（如「钢琴版」「BGM」「轻音乐」）在歌词缺失/稀疏时判定为纯音乐 */
    if (combinedMeta && SOFT_INSTRUMENTAL_TITLE_RE.test(combinedMeta)) {
        if (!hasLyricsInput || info.effectiveLineCount <= 3 || info.effectiveChars < 28) {
            return {
                isInstrumental: true,
                reason: 'title-soft-instrumental',
                confidence: 0.9,
                effectiveLineCount: info.effectiveLineCount,
                effectiveChars: info.effectiveChars,
            };
        }
    }

    /* 5. 频谱人声能量比辅助校验（仅在歌词本就极稀疏时生效，防止误伤低吟/轻声人声歌曲） */
    const sp = Array.isArray(input?.spectralProfile) ? input.spectralProfile : [];
    if (sp.length >= 16 && info.effectiveLineCount <= 3 && info.effectiveChars < 40) {
        let vocalSum = 0;
        let energySum = 0;
        for (const pt of sp) {
            if (!pt) continue;
            vocalSum += Number(pt.vocalEnergy) || 0;
            energySum += Number(pt.energy) || 0;
        }
        const vocalRatio = energySum > 0.001 ? vocalSum / energySum : 0;
        if (vocalRatio < 0.22) {
            return {
                isInstrumental: true,
                reason: 'spectral-low-vocal-ratio',
                confidence: 0.84,
                effectiveLineCount: info.effectiveLineCount,
                effectiveChars: info.effectiveChars,
            };
        }
    }

    return {
        isInstrumental: false,
        reason: 'vocal-track',
        confidence: 0.9,
        effectiveLineCount: info.effectiveLineCount,
        effectiveChars: info.effectiveChars,
    };
}

/**
 * 解析歌词行时间范围（统一换算为秒）。
 * @param {Array<any>} lyrics
 * @param {number} idx
 * @returns {{ startSec: number, endSec: number }}
 */
function resolveLineTimeSec(lyrics, idx) {
    const l = lyrics[idx];
    if (!l) return { startSec: 0, endSec: 0 };
    if (Array.isArray(l.words) && l.words.length > 0) {
        const s = Number(l.words[0].start) || 0;
        const e = Number(l.words[l.words.length - 1].end) || s + 2500;
        const isMs = s > 600 || e > 600;
        const startSec = isMs ? s / 1000 : s;
        const endSec = isMs ? e / 1000 : e;
        return { startSec, endSec: Math.max(startSec + 0.8, endSec) };
    }
    const rawS = Number(l.start ?? l.time);
    const hasStart = Number.isFinite(rawS) && rawS >= 0;
    const startSec = hasStart ? (rawS > 600 ? rawS / 1000 : rawS) : idx * 3.5;
    const rawE = Number(l.end);
    if (Number.isFinite(rawE) && rawE > rawS) {
        const endSec = rawE > 600 ? rawE / 1000 : rawE;
        return { startSec, endSec: Math.max(startSec + 0.8, endSec) };
    }
    const next = lyrics[idx + 1];
    const nextRaw = next ? Number(next.start ?? next.time) : NaN;
    if (Number.isFinite(nextRaw)) {
        const nextSec = nextRaw > 600 ? nextRaw / 1000 : nextRaw;
        if (nextSec > startSec) {
            return { startSec, endSec: Math.min(nextSec, startSec + 7.5) };
        }
    }
    return { startSec, endSec: startSec + 3.5 };
}

/**
 * 计算单行起拍与 BPM 节拍网格的贴合度 [0, 1]。
 * @param {number} timeSec
 * @param {{ bpm?: number, beatOffsetSec?: number, confidence?: number } | null | undefined} rhythm
 * @returns {number}
 */
function computeBeatAlignment(timeSec, rhythm) {
    const bpm = rhythm && typeof rhythm.bpm === 'number' ? rhythm.bpm : NaN;
    if (!Number.isFinite(bpm) || bpm < 40 || bpm > 240) return 0.5;
    const period = 60 / bpm;
    const offset = (rhythm && typeof rhythm.beatOffsetSec === 'number' && Number.isFinite(rhythm.beatOffsetSec)) ? rhythm.beatOffsetSec : 0;
    const phase = ((((timeSec - offset) % period) + period) % period) / period;
    const dist = Math.min(phase, 1 - phase); /* 0 = 正落拍, 0.5 = 反拍中点 */
    const raw = Math.max(0, 1 - dist * 2.4);
    const rawConf = rhythm && typeof rhythm.confidence === 'number' ? rhythm.confidence : NaN;
    const conf = Number.isFinite(rawConf) ? Math.max(0.25, Math.min(1, rawConf)) : 0.6;
    return 0.5 * (1 - conf) + raw * conf;
}

/**
 * 为每行歌词计算结合频谱能量、人声频段、节奏谱通量与高潮区间的声学画像。
 * @param {Array<any>} lyrics
 * @param {Array<{time:number,energy:number,vocalEnergy?:number,flux?:number,brightness?:number}>|null|undefined} spectralProfile
 * @param {Array<{start:number,end:number}>|null|undefined} chorusSegments
 * @param {{bpm?:number,confidence?:number,beatOffsetSec?:number}|null|undefined} rhythm
 * @returns {Array<{
 *   lineIndex: number,
 *   startSec: number,
 *   endSec: number,
 *   energy: number,
 *   vocalEnergy: number,
 *   flux: number,
 *   brightness: number,
 *   inChorus: boolean,
 *   beatAlignment: number,
 *   intensity: number,
 * }>}
 */
export function computeLineAcousticProfile(lyrics, spectralProfile, chorusSegments, rhythm) {
    if (!Array.isArray(lyrics) || !lyrics.length) return [];
    const sp = Array.isArray(spectralProfile) ? spectralProfile : [];
    const chorus = Array.isArray(chorusSegments) ? chorusSegments : [];
    const hasSpec = sp.length >= 4;

    const rawRows = [];
    for (let i = 0; i < lyrics.length; i++) {
        const { startSec, endSec } = resolveLineTimeSec(lyrics, i);
        const midSec = (startSec + endSec) * 0.5;
        const durSec = Math.max(0.5, endSec - startSec);

        const inChorus = chorus.some((seg) => {
            if (!seg || !Number.isFinite(seg.start) || !Number.isFinite(seg.end)) return false;
            const ov = Math.max(0, Math.min(endSec, seg.end) - Math.max(startSec, seg.start));
            return ov / durSec >= 0.25 || (midSec >= seg.start && midSec <= seg.end);
        });

        let energy = inChorus ? 0.8 : 0.42;
        let vocalEnergy = inChorus ? 0.82 : 0.45;
        let flux = inChorus ? 0.72 : 0.36;
        let brightness = inChorus ? 0.68 : 0.4;

        if (hasSpec) {
            let eSum = 0;
            let vSum = 0;
            let fMax = 0;
            let fSum = 0;
            let bSum = 0;
            let cnt = 0;
            let nearest = null;
            let nearestDist = Infinity;

            for (let k = 0; k < sp.length; k++) {
                const pt = sp[k];
                if (!pt || !Number.isFinite(pt.time)) continue;
                const dist = Math.abs(pt.time - midSec);
                if (dist < nearestDist) {
                    nearestDist = dist;
                    nearest = pt;
                }
                if (pt.time >= startSec - 0.25 && pt.time <= endSec + 0.25) {
                    const e = Math.max(0, Math.min(1, Number(pt.energy) || 0));
                    const v = Math.max(0, Math.min(1, Number(pt.vocalEnergy ?? pt.energy) || 0));
                    const fl = Math.max(0, Math.min(1, Number(pt.flux) || 0));
                    const br = Math.max(0, Math.min(1, Number(pt.brightness) || 0.45));
                    eSum += e;
                    vSum += v;
                    fSum += fl;
                    if (fl > fMax) fMax = fl;
                    bSum += br;
                    cnt++;
                }
            }

            if (cnt > 0) {
                energy = eSum / cnt;
                vocalEnergy = vSum / cnt;
                /* 节奏冲击兼顾峰值瞬态与行内均值，捕捉鼓点重拍与切分音 */
                flux = fMax * 0.55 + (fSum / cnt) * 0.45;
                brightness = bSum / cnt;
            } else if (nearest) {
                energy = Math.max(0, Math.min(1, Number(nearest.energy) || 0));
                vocalEnergy = Math.max(0, Math.min(1, Number(nearest.vocalEnergy ?? nearest.energy) || 0));
                flux = Math.max(0, Math.min(1, Number(nearest.flux) || 0));
                brightness = Math.max(0, Math.min(1, Number(nearest.brightness) || 0.45));
            }
        }

        const beatAlignment = computeBeatAlignment(startSec, rhythm);
        const durBonus = durSec >= 3.2 ? 0.08 : (durSec >= 1.8 ? 0.03 : 0);
        const rawIntensity = hasSpec
            ? (vocalEnergy * 0.36 + energy * 0.22 + flux * 0.24 + brightness * 0.08 + beatAlignment * 0.06 + (inChorus ? 0.22 : 0) + durBonus)
            : ((inChorus ? 0.72 : 0.34) + beatAlignment * 0.1 + durBonus);

        rawRows.push({
            lineIndex: i,
            startSec,
            endSec,
            energy: Math.round(energy * 1000) / 1000,
            vocalEnergy: Math.round(vocalEnergy * 1000) / 1000,
            flux: Math.round(flux * 1000) / 1000,
            brightness: Math.round(brightness * 1000) / 1000,
            inChorus,
            beatAlignment: Math.round(beatAlignment * 1000) / 1000,
            rawIntensity,
            intensity: 0.5,
        });
    }

    /* 相对归一化：拉开全曲静谧主歌与副歌/重拍高潮的对比度 */
    let minRaw = Infinity;
    let maxRaw = -Infinity;
    for (const r of rawRows) {
        if (r.rawIntensity < minRaw) minRaw = r.rawIntensity;
        if (r.rawIntensity > maxRaw) maxRaw = r.rawIntensity;
    }
    const span = maxRaw - minRaw;
    for (const r of rawRows) {
        if (span > 0.04) {
            const norm = (r.rawIntensity - minRaw) / span;
            /* 保留少量绝对值防止全曲极静时被拉满 */
            const blended = norm * 0.78 + Math.min(1, r.rawIntensity) * 0.22;
            r.intensity = Math.round(Math.max(0, Math.min(1, blended)) * 1000) / 1000;
        } else {
            r.intensity = Math.round(Math.max(0, Math.min(1, r.rawIntensity)) * 1000) / 1000;
        }
    }

    return rawRows;
}

/**
 * 检查情感词是否命中某行歌词（拉丁/西里尔等空格语言校验词边界，中日韩直接子串匹配）。
 * @param {string} lineText
 * @param {string} word
 * @returns {boolean}
 */
function lineContainsEmotionWord(lineText, word) {
    if (!lineText || !word) return false;
    const lowerLine = lineText.toLowerCase();
    const lowerWord = word.toLowerCase();
    const isSpacedScript = /[\p{L}]/u.test(word) && !CJK_CHAR_RE.test(word);
    if (!isSpacedScript) {
        return lowerLine.includes(lowerWord);
    }
    let from = 0;
    while (from <= lowerLine.length - lowerWord.length) {
        const idx = lowerLine.indexOf(lowerWord, from);
        if (idx === -1) return false;
        const prevChar = idx > 0 ? (lineText[idx - 1] || '') : '';
        const nextChar = (idx + lowerWord.length < lineText.length) ? (lineText[idx + lowerWord.length] || '') : '';
        const prevOk = idx === 0 || !/[\p{L}]/u.test(prevChar);
        const nextOk = (idx + lowerWord.length >= lineText.length) || !/[\p{L}]/u.test(nextChar);
        if (prevOk && nextOk) return true;
        from = idx + 1;
    }
    return false;
}

/**
 * 频谱 + 节奏联动调制情感词：
 *   - 纯音乐直接返回 []，绝不强行上色；
 *   - 剔除未在歌词中真实出现的幻觉词；
 *   - 为每个情感词绑定其真正处于高能量 / 强节奏 / 副歌爆发点的目标行（lines: number[]），
 *     并计算每词声学强度与动态光晕缩放（glowScale），避免全文无差别铺满颜色。
 *
 * @param {Array<any>} emotionWords
 * @param {Array<any>} lyrics
 * @param {Array<{time:number,energy:number,vocalEnergy?:number,flux?:number,brightness?:number}>|null|undefined} spectralProfile
 * @param {Array<{start:number,end:number}>|null|undefined} chorusSegments
 * @param {{bpm?:number,confidence?:number,beatOffsetSec?:number}|null|undefined} rhythm
 * @param {any} [songData]
 * @returns {Array<any>}
 */
export function modulateEmotionWordsWithSpectrum(emotionWords, lyrics, spectralProfile, chorusSegments, rhythm, songData = null) {
    if (isInstrumentalTrack({ songData, lyrics, spectralProfile: spectralProfile ?? null }).isInstrumental) {
        return [];
    }
    if (!Array.isArray(emotionWords) || !emotionWords.length) return [];
    if (!Array.isArray(lyrics) || !lyrics.length) return emotionWords;

    const hasAcousticSignal = (Array.isArray(spectralProfile) && spectralProfile.length >= 4)
        || (Array.isArray(chorusSegments) && chorusSegments.length > 0);
    const profiles = computeLineAcousticProfile(lyrics, spectralProfile, chorusSegments, rhythm);
    const lineTexts = lyrics.map((l) => {
        if (!l) return '';
        if (Array.isArray(l.words) && l.words.length > 0) {
            return l.words.map(/** @param {any} w */ (w) => String((w && w.text) || '')).join('');
        }
        return String(l.original || l.text || '');
    });

    /** @type {Array<{ entry: any, scoredLines: Array<{ idx: number, score: number, intensity: number, inChorus: boolean }>, peakScore: number }>} */
    const candidates = [];
    for (const ew of emotionWords) {
        if (!ew || !ew.word || !ew.color) continue;
        const word = String(ew.word).trim();
        if (!word) continue;

        /** @type {Array<{ idx: number, score: number, intensity: number, inChorus: boolean }>} */
        const matched = [];
        for (let i = 0; i < lineTexts.length; i++) {
            const text = lineTexts[i];
            if (!text || CREDIT_LINE_RE.test(text.trim()) || INSTRUMENTAL_NOTICE_RE.test(text.trim())) continue;
            if (!lineContainsEmotionWord(text, word)) continue;
            const prof = profiles[i];
            const aiHintBonus = (typeof ew.line === 'number' && ew.line === i) ? 0.08 : 0;
            const score = (prof ? prof.intensity : 0.5) + aiHintBonus;
            matched.push({
                idx: i,
                score,
                intensity: prof ? prof.intensity : 0.5,
                inChorus: Boolean(prof && prof.inChorus),
            });
        }
        if (!matched.length) continue;

        matched.sort((a, b) => b.score - a.score);
        const topMatch = matched[0];
        if (!topMatch) continue;
        candidates.push({
            entry: ew,
            scoredLines: matched,
            peakScore: topMatch.score,
        });
    }

    if (!candidates.length) return [];

    /* 优先保留声学爆发点更强的词 */
    candidates.sort((a, b) => b.peakScore - a.peakScore);

    /** 每行最多承载的情感词数量，避免单行五颜六色 */
    /** @type {Map<number, number>} */
    const lineUsage = new Map();
    const out = [];

    for (const cand of candidates) {
        const best = cand.scoredLines[0];
        if (!best) continue;
        const threshold = hasAcousticSignal
            ? Math.max(0.36, best.intensity * 0.72)
            : 0.25;
        const maxLinesForWord = cand.scoredLines.length <= 2 ? cand.scoredLines.length : 4;

        /** @type {number[]} */
        const chosenLines = [];
        let maxChosenIntensity = 0;

        for (const m of cand.scoredLines) {
            if (chosenLines.length >= maxLinesForWord) break;
            /* 当存在真实频谱/高潮信号时，剔除低能量平淡行上的重复铺色 */
            if (hasAcousticSignal && m.intensity < threshold && chosenLines.length > 0) continue;
            if (hasAcousticSignal && m.intensity < 0.28 && !m.inChorus) continue;

            const cap = (m.inChorus || m.intensity >= 0.68) ? 2 : 1;
            const used = lineUsage.get(m.idx) || 0;
            if (used >= cap) continue;

            chosenLines.push(m.idx);
            lineUsage.set(m.idx, used + 1);
            if (m.intensity > maxChosenIntensity) maxChosenIntensity = m.intensity;
        }

        if (!chosenLines.length) continue;
        chosenLines.sort((a, b) => a - b);
        const intensity = Math.round(maxChosenIntensity * 1000) / 1000;
        const glowScale = Math.round((0.76 + intensity * 0.52) * 100) / 100;

        out.push({
            ...cand.entry,
            lines: chosenLines,
            line: chosenLines[0],
            intensity,
            glowScale,
            acousticScore: Math.round(cand.peakScore * 1000) / 1000,
        });
    }

    return out;
}
