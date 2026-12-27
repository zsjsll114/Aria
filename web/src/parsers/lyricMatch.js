/* ============================================================
 * parsers/lyricMatch.js — 两份歌词是不是同一首歌（纯函数，无 DOM 无网络）
 *
 * 给「跨音源逐字歌词自动替换」（todos #12 开关2）用：当前歌词只有行级时间戳时，
 * 去别的音源找一份**文本对得上**的逐字歌词。"对得上"必须是可量化的，
 * 否则就会把另一首歌的节拍贴过来——那比没有逐字更糟。
 *
 * ★ 为什么不用现成的字符串库：全仓原先没有任何相似度实现（复扫：
 *   grep -rn "levenshtein|similarity" web/src --include=*.js 只有 vendor）。
 *   这里只要一个有界的编辑距离，够短文本用。
 * ============================================================ */

import { toSimplified } from '../services/vendor/han-convert/index.mjs';

/** 归一化一行：繁→简、去掉装饰符/说话人前缀/空白/标点、全角转半角、拉丁转小写。
 *  各平台对同一句的写法差异基本都在这些上（酷狗 KRC 带 ^ $ \ 装饰、
 *  网易云常见繁简差异与空格差异），不归一直接比会把同句判成不同句。 */
/** @param {any} text @returns {string} */
export function normalizeLyricLine(text) {
    if (typeof text !== 'string') return '';
    return toSimplified(text)
        .replace(/[０-９Ａ-Ｚａ-ｚ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
        .toLowerCase()
        .replace(/^(?:男|女|合|合唱|独唱)\s*[:：]\s*/u, '')
        /* KRC 的装饰字符（^ 起音标记、$ 行内分隔、\ 断句）与常见标点空白/音符一律不算字 */
        .replace(/[\s^$\\,，。.!！?？、·・‧･—\-_~:：;;"'“”‘’()（）[\]【】<>《》/|*+#&@%+=〜～…♪♫★☆°]/gu, '')
        .trim();
}

/** 一行可显示的文本：优先整行，逐字行退化为拼词元（与 lyricIndex.lineTextOf 同思路，
 *  但这里不 import 那个模块，保持本文件零依赖可单测）。
 *  ★ 2026-10-02 自动替换从未生效的根因：Aria 歌词行的行文本字段是 `original`
 *  （parseLrc/parseYrc/mergeLyrics 契约），这里只认 `text`/`words` —— 当前词每行
 *  归一成空串 → 覆盖率恒 0% → 永不替换（端到端探针实测《晴天》kugou KRC 命中
 *  42 行逐字但 coverage 0%）。补上 original 兜底。 */
/** @param {any} line @returns {string} */
function lineText(line) {
    if (!line) return '';
    if (typeof line.text === 'string' && line.text) return line.text;
    if (typeof line.original === 'string' && line.original) return line.original;
    if (Array.isArray(line.words) && line.words.length) {
        return /** @type {any[]} */ (line.words).map(w => (w && (w.word ?? w.text ?? w.c)) || '').join('');
    }
    return '';
}

/**
 * 有界编辑距离相似度（0~1）。
 * 超过 maxLen*0.5 的距离直接早退——判"像不像"不需要精确到第 30 个编辑。
 */
/** @param {string} a @param {string} b @returns {number} */
export function lineSimilarity(a, b) {
    const s = normalizeLyricLine(a), t = normalizeLyricLine(b);
    if (!s && !t) return 1;
    if (!s || !t) return 0;
    if (s === t) return 1;
    const m = s.length, n = t.length;
    /* 长度差本身就超过阈值时不必再算 DP */
    if (Math.abs(m - n) / Math.max(m, n) > 0.5) return 0;
    let prev = new Array(n + 1);
    let cur = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
        cur[0] = i;
        const si = s.charCodeAt(i - 1);
        for (let j = 1; j <= n; j++) {
            const cost = si === t.charCodeAt(j - 1) ? 0 : 1;
            cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        }
        const tmp = prev; prev = cur; cur = tmp;
    }
    const dist = prev[n];
    return 1 - dist / Math.max(m, n);
}

/** 这份歌词是不是「真·逐字」——合成出来的不算（约束 17：有 words ≠ 有真实逐字）。
 *  刻意不 import wordTiming.js，避免 parsers 内部互相牵连；判据保持一字不差。 */
/** @param {any[]} lines @returns {boolean} */
export function hasRealWordTiming(lines) {
    if (!Array.isArray(lines)) return false;
    return lines.some(l => {
        if (!l || l.wordTiming === 'synthesized') return false;
        if (!Array.isArray(l.words) || !l.words.length) return false;
        const w0 = l.words[0];
        return typeof w0?.start === 'number' && typeof w0?.end === 'number' && w0.end > w0.start;
    });
}

/** 制作信息 / 元数据行。各平台连「有几条、什么顺序、怎么写」都不一样
 *  （实测同一首《晴天》：网易 8 条制作信息、酷狗 10 条且顺序不同），
 *  它们既不该拉低匹配率，也不该算进分母。 */
const CREDIT_RE = /(作词|作曲|编曲|词曲|填词|谱曲|制作人|出品人|出品|发行|版权|录音|混音|母带|和声|吉他|贝斯|钢琴|弦乐|弦编|缩混|助理|监制|经纪|唱片|工作室|厂牌|企划|策划|统筹|文案|后期|封面|鸣谢|未经[^。]{0,12}授权|OP|SP|Lyricist|Composer|Arrang|Producer|Program|Mixing|Mixed|Recording|Master|Engineer|Studio|Bass|Guitar|Piano|Strings|Violin|Cello|Choir|©|℗)|^(?:词|曲|编|唱|原唱|翻唱|歌手|演唱|统筹|企划|制作|监制|混音)\s*[:：]/i;

/** @param {string} text @returns {boolean} */
function isCreditLine(text) {
    return CREDIT_RE.test(toSimplified(text));
}

/**
 * 顺序保持的最长公共子序列计数（只数「达标」的配对）。
 *
 * ★ 为什么不用位置对齐（第一版就是位置对齐，实测直接把功能做死了）：
 *   两份官方歌词的行数与开头制作信息条数几乎从不相同，只要前面多一行，
 *   后面**全部**错位——同一首《晴天》的网易版与酷狗版按位置比只有 0.048 分，
 *   于是自动替换永远不触发（用户实测「下面的开关没用、不会替换」）。
 *   LCS 容忍插入/删除，同一对实测 0.962。
 * ★ 为什么仍然是「顺序保持」：不做乱序匹配，歌词只多一段重复副歌不会变成高分，
 *   而两首歌的歌词打乱顺序也不会被误判成同一首。
 */
/**
 * @param {any} a 字符串或字符串数组（本文件两种调用都有）
 * @param {any} b
 * @param {number} threshold
 * @returns {number} 匹配长度
 */
function lcsMatched(a, b, threshold) {
    const n = a.length, m = b.length;
    if (!n || !m) return 0;
    let prev = new Int32Array(m + 1);
    let cur = new Int32Array(m + 1);
    for (let i = 1; i <= n; i++) {
        for (let j = 1; j <= m; j++) {
            const up = /** @type {number} */ (prev[j]);
            const left = /** @type {number} */ (cur[j - 1]);
            const skip = up > left ? up : left;
            const take = a[i - 1] === b[j - 1] ? 1
                : (Math.abs(a[i - 1].length - b[j - 1].length) / Math.max(a[i - 1].length, b[j - 1].length) > 0.5
                    ? -1 : (lineSimilarity(a[i - 1], b[j - 1]) >= threshold ? 1 : -1));
            cur[j] = Math.max(skip, take > 0 ? (/** @type {number} */ (prev[j - 1])) + 1 : -1);
        }
        const tmp = prev; prev = cur; cur = tmp;
        cur.fill(0);
    }
    return /** @type {number} */ (prev[m]);
}

/** 字符级顺序 LCS 长度（两行滚动数组）。判定「同一首歌」用这个，不用按行比。 */
/** @param {string} a @param {string} b @returns {number} */
function charLcsLength(a, b) {
    const n = a.length, m = b.length;
    if (!n || !m) return 0;
    let prev = new Uint16Array(m + 1);
    let cur = new Uint16Array(m + 1);
    for (let i = 1; i <= n; i++) {
        const ca = a.charCodeAt(i - 1);
        for (let j = 1; j <= m; j++) {
            const up2 = /** @type {number} */ (prev[j]);
            const left2 = /** @type {number} */ (cur[j - 1]);
            cur[j] = ca === b.charCodeAt(j - 1)
                ? (/** @type {number} */ (prev[j - 1])) + 1
                : (up2 >= left2 ? up2 : left2);
        }
        const tmp = prev; prev = cur; cur = tmp;
    }
    return /** @type {number} */ (prev[m]);
}

/**
 * 两份歌词的匹配率（0~1）。
 *
 * 口径：先把制作信息行滤掉，再做顺序保持的 LCS 配对，
 * 分母取两份**正文**行数的较大值——候选少了一整段副歌也是不匹配，
 * 不能按「匹配上的都挺像」给满分。
 *
 * @param {Array<Object>} current  当前在用的（行级）歌词
 * @param {Array<Object>} candidate 候选（逐字）歌词
 * @param {{perLineThreshold?:number}} [opts]
 * @returns {{rate:number, coverage:number, revCoverage:number, matched:number, total:number, perLine:number}}
 *          perLine 是**按位置**比的均值，只作诊断/测试用，判定一律用 rate
 */
export function lyricMatchRate(current, candidate, opts = {}) {
    const perLineThreshold = Number.isFinite(opts.perLineThreshold) ? Number(opts.perLineThreshold) : 0.82;
    const rawA = (Array.isArray(current) ? current : []).map(lineText).filter(t => normalizeLyricLine(t));
    const rawB = (Array.isArray(candidate) ? candidate : []).map(lineText).filter(t => normalizeLyricLine(t));
    const total = Math.max(rawA.length, rawB.length);
    if (!total) return { rate: 0, coverage: 0, revCoverage: 0, matched: 0, total: 0, perLine: 0 };

    const a = rawA.filter(t => !isCreditLine(t));
    const b = rawB.filter(t => !isCreditLine(t));
    /* 两份都只剩制作信息（纯音乐/说明型歌词）时退回全量，别除以 0 */
    const useA = a.length ? a : rawA;
    const useB = b.length ? b : rawB;
    const denom = Math.max(useA.length, useB.length);

    const shared = Math.min(rawA.length, rawB.length);
    let sum = 0;
    for (let i = 0; i < shared; i++) sum += lineSimilarity(/** @type {string} */ (rawA[i]), /** @type {string} */ (rawB[i]));

    const matched = lcsMatched(useA, useB, perLineThreshold);
    const streamA = useA.map(t => normalizeLyricLine(t)).join('');
    const streamB = useB.map(t => normalizeLyricLine(t)).join('');
    const charMatched = charLcsLength(streamA, streamB);
    return {
        rate: denom ? matched / denom : 0,
        coverage: streamA.length ? Math.min(1, charMatched / streamA.length) : 0,
        revCoverage: streamB.length ? Math.min(1, charMatched / streamB.length) : 0,
        matched, total: denom,
        perLine: shared ? sum / shared : 0,
    };
}

/**
 * 自动升级到异源逐字版前，将其与当前音轨的逐行词核对。
 * 只用两边都唯一的正文行；重复副歌不能作为时间基准。跨段位移稳定才平移，
 * 不猜测变速比例，不落盘，不修改原始歌词。显著漂移（不同剪辑）则保留原词。
 * @param {any[]} reference
 * @param {any} parts
 * @returns {any|null}
 */
export function alignWordCandidate(reference, parts) {
    /** @param {any[]} lines */
    const unique = lines => {
        const map = new Map();
        for (const line of lines) {
            const text = lineText(line);
            const key = normalizeLyricLine(text);
            if (key.length < 3 || isCreditLine(text) || !Number.isFinite(line?.start)) continue;
            map.set(key, map.has(key) ? null : line.start);
        }
        return map;
    };
    const base = unique(reference);
    const other = unique(parts.originals);
    const anchors = Array.from(base, ([key, at]) => ({ at, from: other.get(key) }))
        .filter(a => Number.isFinite(a.at) && Number.isFinite(a.from));
    const deltas = anchors.map(a => a.at - a.from).sort((a, b) => a - b);
    // 少量锚点不足以推导整首偏移，已明显冲突时至少不要覆盖原词。
    if (deltas.length < 4) return deltas.some(v => Math.abs(v) > 1500) ? null : parts;
    const mid = Math.floor(deltas.length / 2);
    const shift = Math.round((Number(deltas[mid]) + Number(deltas[Math.floor((deltas.length - 1) / 2)])) / 2);
    const samples = anchors.map(a => a.at);
    const span = Math.max(...samples) - Math.min(...samples);
    const inliers = deltas.filter(v => Math.abs(v - shift) <= 650).length;
    if (Math.abs(shift) > 10000 || inliers < deltas.length * 0.75) return null;
    if (Math.abs(shift) < 350) return parts;
    if (span < 12000) return null;

    /** @param {any} entry */
    const shifted = entry => {
        const row = { ...entry };
        for (const k of ['start', 'end', 'time']) {
            if (Number.isFinite(row[k])) row[k] = Math.max(0, row[k] + shift);
        }
        if (Array.isArray(row.words)) row.words = row.words.map(shifted);
        return row;
    };
    return {
        ...parts,
        originals: parts.originals.map(shifted),
        translations: (parts.translations || []).map(shifted),
        romaji: (parts.romaji || []).map(shifted),
    };
}

/**
 * 后台任务只提供时间，不接管歌词。渲染层直接画 word.text，所以仅保留
 * line.original 仍会显示错歌。按原文切词，再把通过校验的时间复制过来。
 * @param {any} line @param {any[]} words @param {number} until @param {boolean} offline
 */
function copyWordTimes(line, words, until, offline) {
    const text = lineText(line);
    const key = normalizeLyricLine(text);
    if (!key || !words.length || !Number.isFinite(line.start)) return null;
    // 标点、原文空格和繁简写法保持不变，切分不能落在代理对之间。
    const cuts = new Map();
    let raw = 0, length = 0;
    for (const char of text) {
        raw += char.length;
        length += normalizeLyricLine(char).length;
        cuts.set(length, raw);
    }
    if (length !== key.length) return null;
    const out = [];
    let from = 0, offset = 0, previous = -1;
    for (const word of words) {
        const token = normalizeLyricLine(word?.text ?? word?.word ?? word?.c);
        if (!token) continue;
        if (!key.startsWith(token, offset) || !Number.isFinite(word.start) || !Number.isFinite(word.end)
            || word.start < previous || word.end <= word.start || word.end > until + 250) return null;
        // 不接受跨句的时间、行内相对时间被当作绝对时间、或首字明显错拍。
        if (!out.length && Math.abs(word.start - line.start) > 450) return null;
        const start = Math.max(line.start, word.start);
        const end = Math.min(until, word.end);
        offset += token.length;
        const to = cuts.get(offset);
        if (to == null || end <= start) return null;
        out.push({ text: text.slice(from, to), start, end, ...(offline ? { synthetic: true } : {}) });
        previous = word.start;
        from = to;
    }
    return offset === key.length && from === text.length ? out : null;
}

/**
 * 网易的一行可能拆成两行 QQ 逐字，或副歌反复出现，均不能按行号硬套。
 * 按顺序在逐字流中找完整句，并用本源行起点逐句复核，不能用「零个唯一锚点」放行。
 * 自动升级只移植可信的词元节拍。离线声学估算必须与请求逐行一致，且不冒充平台真逐字。
 * @param {any[]} reference @param {any[]} candidate @param {string} source
 * @returns {any[]|null}
 */
export function graftWordTiming(reference, candidate, source) {
    if (!reference?.length || !candidate?.length) return null;
    const offline = source === 'offline';
    if (offline && (candidate.length !== reference.length || candidate.some((line, i) =>
        lineText(line).trim() !== lineText(reference[i]).trim()))) return null;

    // 只在词元边界切分。未提供时间的行不能把两侧不连贯的短句拼成一次命中。
    let stream = '';
    const bounds = new Map();
    /** @type {any[]} */
    const tokens = [];
    if (!offline) {
        for (const line of candidate) {
            if (!hasRealWordTiming([line])) { stream += '\n'; continue; }
            for (const word of line.words) {
                const key = normalizeLyricLine(word?.text ?? word?.word ?? word?.c);
                if (!key) continue;
                bounds.set(stream.length, tokens.length);
                tokens.push(word);
                stream += key;
                bounds.set(stream.length, tokens.length);
            }
        }
    }

    let cursor = 0, total = 0, matched = 0;
    const rows = reference.map((line, i) => {
        const text = lineText(line);
        const key = normalizeLyricLine(text);
        if (!key || isCreditLine(text) || hasRealWordTiming([line])) return line;
        // 低置信度的离线行按无结果处理；有把握却普遍错拍则拒绝整份（例如同词的另一版）。
        if (offline && (!Array.isArray(candidate[i]?.words) || !candidate[i].words.length
            || candidate[i].confidence < 0.5)) return line;
        total++;
        const end = line.end > line.start ? line.end : Infinity;
        const next = reference[i + 1]?.start;
        const until = Math.min(end, next > line.start ? next : Infinity);
        let words;
        if (offline) {
            words = copyWordTimes(line, candidate[i].words, until, true);
        } else {
            let pos = stream.indexOf(key, cursor);
            while (pos >= 0) {
                const a = bounds.get(pos), b = bounds.get(pos + key.length);
                if (a != null && b != null) {
                    words = copyWordTimes(line, tokens.slice(a, b), until, false);
                    if (words) { cursor = pos + key.length; break; }
                }
                pos = stream.indexOf(key, pos + 1);
            }
        }
        if (!words) return line;
        matched++;
        return { ...line, words, wordTiming: offline ? 'synthesized' : undefined, wordTimingSource: source };
    });
    if (!matched || matched < total * 0.8 || (!offline && matched < 4)) return null;
    return rows;
}
