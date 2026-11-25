/**
 * lyricMatcher.js — 智能歌词匹配度评分（v2，借鉴 上游参考项目 matchScore 算法）
 *
 * 升级点（相对 v1 二值判断）：
 *  - 标题/专辑：Jaccard 连续相似度 + 子串包含按长度比例（非 0/1）
 *  - 标题归一化剔除 feat 与「括号内的版本标记」(live/remix/instrumental…)，
 *    其余括号内容保留 → 版本差异不再靠硬扣分，而是自然收敛到相似度
 *  - 歌手：按 ,&、feat 等拆分多艺人逐个匹配，主艺人加权
 *  - 时长吻合：尾奏窗口 0~35s 满分 / 35~60s 中档 / 更长老档；首行过晚、歌词超音频均扣分
 *  - 防误配：标题或歌手身份缺失时总分封顶 74（避免低分仍自动采纳）
 *  - 保留歌词质量维度：逐字(isWordLevel) / 双语(hasTranslation) / 时间轴单调性
 *
 * 输入：
 *  currentSong   { title, artist, album?, duration?（秒） }
 *  candidateLyric{ title, artist, album?, isWordLevel, hasTranslation, parsedLines:[{start|time}...] }
 * 返回 0~100 整数。
 */
import { toSimplified as toSimplifiedHan } from './vendor/han-convert/index.mjs';
import { lyricMatchRate } from '../parsers/lyricMatch.js';

/** @param {any} value @returns {string} */
function toSimplified(value) {
  return toSimplifiedHan(String(value || ''));
}

/* 归一化：繁→简 + 全角转半角 + 小写 + 去标点符号 + 空格规整 */
/** @param {any} value @returns {string} */
function normalizeLyricMatchText(value) {
    return toSimplified(String(value || ''))
        .replace(/[０-９Ａ-Ｚａ-ｚ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
        .toLowerCase()
        .replace(/[\p{P}\p{S}]/gu, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/* 版本/伴奏/翻唱/Live 标记：两端不同时带此类标记则代表不同版本 */
const VERSION_MARKER_PATTERN = /(instrumental|inst\b|off\s*vocal|karaoke|remix|mix\b|version|ver\.?|cover|live|edit|arrange|demo|speed\s*up|slowed?|伴奏|纯音乐|无人声|钢琴版|吉他版|翻唱|dj版?|加速版?|减速版?|完整版|片段|铃声|试听|戏腔|现场|カラオケ|インスト|リミックス|remaster(?:ed)?)/iu;

/** @param {any} value @returns {string} */
function extractVersionMarker(value) {
    const raw = String(value || '');
    /** @type {string[]} */
    const tokens = [];
    raw.replace(/[\(\[（【]([^\)\]）】]+)[\)\]）】]/gu, (_, content) => {
        if (VERSION_MARKER_PATTERN.test(content)) tokens.push(normalizeLyricMatchText(content));
        return '';
    });
    return tokens.join(' ');
}

/** @param {any} value @returns {string} */
function normalizeTitleForMatch(value) {
    return normalizeLyricMatchText(
        String(value || '')
            .replace(/[\(\[（【]\s*(feat|featuring|ft)\.?\s+[^\)\]）】]+[\)\]）】]/giu, '')
            .replace(/\b(feat|featuring|ft)\.?\s+.+$/iu, '')
            .replace(/[\(\[（【]([^\)\]）】]+)[\)\]）】]/gu, (match, content) =>
                VERSION_MARKER_PATTERN.test(content) ? match : '')
    );
}

/** @param {string} a @param {string} b @returns {number} */
function strLcsLength(a, b) {
    const n = a.length, m = b.length;
    if (!n || !m) return 0;
    let prev = new Uint16Array(m + 1);
    let cur = new Uint16Array(m + 1);
    for (let i = 1; i <= n; i++) {
        const ca = a.charCodeAt(i - 1);
        for (let j = 1; j <= m; j++) {
            const up = /** @type {number} */ (prev[j]);
            const left = /** @type {number} */ (cur[j - 1]);
            cur[j] = ca === b.charCodeAt(j - 1)
                ? (/** @type {number} */ (prev[j - 1])) + 1
                : (up >= left ? up : left);
        }
        const tmp = prev; prev = cur; cur = tmp;
        cur.fill(0);
    }
    return /** @type {number} */ (prev[m]);
}

/* 顺序敏感相似度：LCS 顺序占比(0.72) + 字符集 Jaccard(0.28)，防止乱序同字或短词误高分 */
/**
 * @param {string} s1
 * @param {string} s2
 * @param {(v: any) => string} [normalizer]
 * @returns {number}
 */
function stringSimilarity(s1, s2, normalizer = normalizeLyricMatchText) {
    const n1 = normalizer(s1);
    const n2 = normalizer(s2);
    if (!n1 || !n2) return 0;
    if (n1 === n2) return 1.0;
    const minLen = Math.min(n1.length, n2.length);
    const maxLen = Math.max(n1.length, n2.length);
    if ((n1.includes(n2) || n2.includes(n1)) && minLen >= 2) {
        return minLen / maxLen;
    }
    const lcs = strLcsLength(n1, n2) / maxLen;
    const set1 = new Set(n1);
    const set2 = new Set(n2);
    let intersection = 0;
    for (const ch of set1) if (set2.has(ch)) intersection++;
    const union = new Set([...set1, ...set2]).size;
    const jaccard = union > 0 ? intersection / union : 0;
    return 0.72 * lcs + 0.28 * jaccard;
}

/* 歌手拆分：支持 ,&、/ feat 等分隔，返回归一化后的艺人名数组 */
/** @param {any} artistText @returns {string[]} */
function splitArtistsForMatch(artistText) {
    return String(artistText || '')
        .split(/[,&、/]|feat\.?|ft\.?|featuring|与/i)
        .map(s => normalizeLyricMatchText(s))
        .filter(s => s.length > 0);
}

/**
 * @param {string} target
 * @param {string} search
 * @returns {number}
 */
function calculateArtistSimilarity(target, search) {
    const tArtists = splitArtistsForMatch(target);
    const sArtists = splitArtistsForMatch(search);

    if (tArtists.length === 0 || sArtists.length === 0) {
        return stringSimilarity(target, search);
    }

    let matchCount = 0;
    for (const a1 of tArtists) {
        for (const a2 of sArtists) {
            if (a1 === a2 || (a1.length >= 3 && a2.includes(a1)) || (a2.length >= 3 && a1.includes(a2))) {
                matchCount++;
                break;
            }
        }
    }

    const tokenSim = matchCount / Math.max(tArtists.length, sArtists.length);
    // 主艺人（第一个）命中给加成：至少提升到 0.7
    const mainA = tArtists[0];
    const mainB = sArtists[0];
    const mainMatched = mainA && mainB && (
        mainA === mainB ||
        (mainA.length >= 3 && mainB.includes(mainA)) ||
        (mainB.length >= 3 && mainA.includes(mainB))
    );
    const mainBonus = mainMatched ? Math.max(tokenSim, 0.7) : tokenSim;
    return Math.max(mainBonus, stringSimilarity(target, search));
}

/**
 * @param {any} [currentSong]
 * @param {any} [candidateLyric]
 * @returns {any}
 */
export function calculateLyricMatchScore(currentSong = {}, candidateLyric = {}) {
    if (!candidateLyric || !candidateLyric.parsedLines || candidateLyric.parsedLines.length === 0) {
        return 0;
    }

    const lines = candidateLyric.parsedLines;
    const rawAudioDur = Number(currentSong.duration) || 0;
    const audioDur = rawAudioDur > 10800 ? rawAudioDur / 1000 : rawAudioDur;
    const rawCandDur = Number(candidateLyric.duration) || 0;
    const candDur = rawCandDur > 10800 ? rawCandDur / 1000 : rawCandDur;

    // -------------------------------------------------------------
    // 维度 1: 标题 / 歌手 / 专辑 身份匹配（0~75 分）
    // -------------------------------------------------------------
    const curTitle = String(currentSong.title || '').trim();
    const candTitle = String(candidateLyric.title || '').trim();
    const titleSim = (curTitle && candTitle)
        ? stringSimilarity(curTitle, candTitle, normalizeTitleForMatch)
        : 0;
    const titleScore = titleSim * 40;

    // 伴奏 / Live / DJ / 翻唱 版本冲突检测（仅一方带版本标记时不可拿满分）
    const curVer = extractVersionMarker(curTitle);
    const candVer = extractVersionMarker(candTitle);
    const versionMismatch = Boolean((curVer && !candVer) || (!curVer && candVer));

    const targetArtist = String(currentSong.artist || '').trim();
    const candArtist = String(candidateLyric.artist || '').trim();
    const artistSim = targetArtist
        ? (candArtist ? calculateArtistSimilarity(targetArtist, candArtist) : 0)
        : (candArtist ? 0.65 : 0.5);
    const artistScore = artistSim * 25;

    const targetAlbum = String(currentSong.album || '').trim();
    const searchAlbum = String(candidateLyric.album || '').trim();
    const albumScore = (targetAlbum && searchAlbum)
        ? stringSimilarity(targetAlbum, searchAlbum, normalizeTitleForMatch) * 10
        : 5;   // 缺失专辑给中性 5 分，避免无专辑信息白拿满分

    const identityScore = titleScore + artistScore + albumScore;

    // -------------------------------------------------------------
    // 维度 2: 时长与时间跨度吻合度（0~22 分）
    // -------------------------------------------------------------
    let durationScore = 10;   // 双方均无时长数据时给中性分
    let durationMismatch = false;
    if (audioDur > 0) {
        const firstLineSec = (lines[0].start || lines[0].time || 0) / 1000;
        const lastLineSec = (lines[lines.length - 1].start || lines[lines.length - 1].time || 0) / 1000;

        if (candDur > 0) {
            const diff = Math.abs(candDur - audioDur);
            const ratio = diff / Math.max(audioDur, candDur);
            if (diff <= 3) durationScore = 22;
            else if (diff <= 6) durationScore = 18;
            else if (diff <= 12 && ratio <= 0.1) durationScore = 11;
            else {
                durationScore = 0;
                durationMismatch = true;
            }
        } else {
            durationScore = 12;
        }

        if (lastLineSec > audioDur + 5) {
            durationScore = 0;
            durationMismatch = true;
        } else if (audioDur >= 45 && lastLineSec > 0 && lastLineSec < audioDur * 0.4) {
            if (!candDur || Math.abs(candDur - audioDur) > 8) {
                durationScore = Math.min(durationScore, 4);
                durationMismatch = true;
            } else {
                durationScore = Math.min(durationScore, 10);
            }
        } else if (!candDur) {
            const tail = audioDur - lastLineSec;
            if (tail >= 0 && tail <= 35) durationScore = 20;
            else if (tail > 35 && tail <= 60) durationScore = 14;
            else durationScore = 6;
        }
        if (lines.length >= 4 && firstLineSec > audioDur * 0.45) {
            durationScore = Math.min(durationScore, 5);
        }
    }

    // -------------------------------------------------------------
    // 维度 3: 歌词精度与参考歌词文本交叉核对（0~13 分 + 硬护栏）
    // -------------------------------------------------------------
    let qualityScore = candidateLyric.isWordLevel ? 6 : 3;
    if (candidateLyric.hasTranslation) qualityScore += 2;

    let monotonic = true;
    for (let i = 1; i < lines.length; i++) {
        const prev = lines[i - 1].start || lines[i - 1].time || 0;
        const curr = lines[i].start || lines[i].time || 0;
        if (curr < prev) { monotonic = false; break; }
    }
    if (monotonic && lines.length >= 6) qualityScore += 3;

    const titleMatched = titleSim >= 0.68;
    const artistMatched = !targetArtist || artistSim >= 0.72;
    const strongMetaMatch = titleSim >= 0.85 && artistSim >= 0.82 && !versionMismatch && !durationMismatch && (!audioDur || candDur > 0);

    let lyricVerified = false;
    let lyricMismatchCap = 100;
    const refLines = Array.isArray(currentSong.referenceLines) ? currentSong.referenceLines : null;
    if (refLines && refLines.length >= 4) {
        const lm = lyricMatchRate(refLines, lines);
        if (lm.coverage >= 0.85 && lm.revCoverage >= 0.75) {
            lyricVerified = true;
            qualityScore += 8;
        } else if (lm.coverage >= 0.65 && lm.revCoverage >= 0.55) {
            qualityScore += 3;
        } else if (!strongMetaMatch) {
            if (lm.coverage < 0.25 && lm.revCoverage < 0.25) {
                lyricMismatchCap = 32;
            } else {
                lyricMismatchCap = 58;
            }
        }
    }

    const finalIdentity = (titleMatched && artistMatched) || (lyricVerified && !durationMismatch);
    let total = identityScore + durationScore + qualityScore;
    if (versionMismatch) total = Math.min(total, 64);
    if (durationMismatch) total = Math.min(total, 58);
    if (!finalIdentity) total = Math.min(total, 68);
    total = Math.min(total, lyricMismatchCap);

    return Math.max(0, Math.min(100, Math.round(total)));
}