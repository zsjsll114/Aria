/* ============================================================
 * core/director/songContext.js — 歌曲简报上下文构建（纯函数）
 *
 * 衍生自 MIT 许可的 all-mode-director (Copyright (c) 2026 pomepii / wittyfunn)
 * 负责清洗作词/版权噪声行、标记副歌、统计语速/重复度并折叠超长副歌。
 * ============================================================ */

const CREDIT_PATTERN = /^\s*(作词|作曲|编曲|词|曲|制作人|监制|出品|发行|混音|母带|录音|和声|和音|配唱|吉他|贝斯|鼓|键盘|弦乐|钢琴|企划|统筹|OP|SP|ISRC|Lyrics?|Lyricist|Composer|Compose[rd]?|Arrange[rd]?|Arrangement|Producer|Produced|Mix(?:ed|ing)?|Master(?:ed|ing)?)\s*(by)?\s*[:：]/i;
const NOTICE_PATTERN = /(未经|著作权|版权所有|享有本翻译作品|TME|QQ音乐|网易云音乐|酷狗)/;

const MAX_LINES_FULL = 120;
const MAX_CHARS_PER_LINE = 80;

/** @param {any} song */
export function songKeyOf(song) {
    if (!song) return null;
    const id = song.id || song.mid || song.hash;
    if (id) return `${song.source || 'unknown'}:${id}`;
    const title = String(song.title || song.song || '').trim();
    const artist = String(song.artist || song.singer || '').trim();
    if (!title && !artist) return null;
    return `t:${title}|${artist}`;
}

/** @param {string} text */
function normalizeText(text) {
    return String(text || '').replace(/[\s\p{P}\p{S}]+/gu, '').toLowerCase();
}

/** @param {string} text */
function clip(text) {
    const flat = String(text || '').replace(/\s+/g, ' ').trim();
    return flat.length > MAX_CHARS_PER_LINE ? `${flat.slice(0, MAX_CHARS_PER_LINE)}…` : flat;
}

/** @param {number} seconds */
function clock(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * 统一把 Aria 歌词行形状（{ text, original, translation, time/start, end, words }）
 * 归一化为 { startTime, endTime, fullText, translation, isChorus }（秒为单位）。
 * @param {any[]} lines
 * @param {Array<{ start: number, end: number }>} [chorusSegments]
 */
export function normalizeLyricLines(lines, chorusSegments = []) {
    if (!Array.isArray(lines) || !lines.length) return [];
    const segs = Array.isArray(chorusSegments) ? chorusSegments : [];
    const rawSec = (v) => {
        const n = Number(v);
        if (!Number.isFinite(n) || n < 0) return NaN;
        return n > 1000 ? n / 1000 : n;
    };
    const out = [];
    for (let i = 0; i < lines.length; i += 1) {
        const l = lines[i];
        if (!l) continue;
        let fullText = String(l.fullText ?? l.original ?? l.text ?? '').trim();
        if (!fullText && Array.isArray(l.words) && l.words.length) {
            fullText = l.words.map((w) => w?.text || '').join('').trim();
        }
        if (!fullText) continue;
        let startTime = Number.isFinite(l.startTime) ? Number(l.startTime) : rawSec(l.time ?? l.start);
        if (!Number.isFinite(startTime)) {
            const nextStart = l.words?.[0]?.start;
            startTime = Number.isFinite(nextStart) ? rawSec(nextStart) : NaN;
        }
        let endTime = Number.isFinite(l.endTime) ? Number(l.endTime) : rawSec(l.end);
        if (!Number.isFinite(endTime) && Array.isArray(l.words) && l.words.length) {
            const lastEnd = l.words[l.words.length - 1]?.end;
            if (Number.isFinite(lastEnd)) endTime = rawSec(lastEnd);
        }
        if (!Number.isFinite(startTime)) continue;
        const isChorus = Boolean(
            l.isChorus
            || (segs.length && segs.some((seg) => {
                const s = Number(seg?.start);
                const e = Number(seg?.end);
                return Number.isFinite(s) && Number.isFinite(e) && startTime >= s - 0.1 && startTime <= e + 0.1;
            })),
        );
        out.push({
            startTime,
            endTime: Number.isFinite(endTime) && endTime > startTime ? endTime : NaN,
            fullText,
            translation: String(l.translation || l.trans || '').trim(),
            isChorus,
        });
    }
    // 用下一行起始时间补齐缺失的 endTime（避免行边界判断失灵）
    for (let i = 0; i < out.length; i += 1) {
        if (!Number.isFinite(out[i].endTime)) {
            const next = out[i + 1];
            out[i].endTime = next ? Math.max(out[i].startTime + 0.5, next.startTime - 0.05) : out[i].startTime + 4;
        }
    }
    return out;
}

/** @param {any[]} lines */
export function cleanLines(lines) {
    return (Array.isArray(lines) ? lines : []).filter((line) => {
        const text = String(line?.fullText ?? '').trim();
        return text && !CREDIT_PATTERN.test(text) && !NOTICE_PATTERN.test(text);
    });
}

/** @param {any[]} lines */
export function markChorus(lines) {
    const counts = new Map();
    for (const line of lines) {
        const key = normalizeText(line.fullText);
        if (key.length >= 2) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const repeated = lines.map((line) => (counts.get(normalizeText(line.fullText)) ?? 0) >= 2);
    return lines.map((line, index) => {
        const inRun = repeated[index] && (repeated[index - 1] || repeated[index + 1]);
        return { line, chorus: Boolean(line.isChorus) || inRun, tagged: Boolean(line.isChorus) };
    });
}

/**
 * @param {Array<{ line: any, chorus: boolean, tagged: boolean }>} marked
 * @param {number} durationSeconds
 */
export function structureOf(marked, durationSeconds) {
    const voiced = marked.filter(({ line }) => Number.isFinite(line.endTime) && line.endTime > line.startTime);
    const chars = voiced.reduce((sum, { line }) => sum + normalizeText(line.fullText).length, 0);
    const singing = voiced.reduce((sum, { line }) => sum + (line.endTime - line.startTime), 0);
    const unique = new Set(marked.map(({ line }) => normalizeText(line.fullText))).size;
    return {
        lines: marked.length,
        duration: Math.round(durationSeconds || 0),
        charsPerSecond: singing > 0 ? Math.round((chars / singing) * 10) / 10 : null,
        repetition: marked.length > 0 ? Math.round((1 - unique / marked.length) * 100) / 100 : 0,
        chorusLines: marked.filter((item) => item.chorus).length,
        taggedChorusLines: marked.filter((item) => item.tagged).length,
        translated: marked.some(({ line }) => Boolean(line.translation)),
    };
}

/** @param {Array<{ line: any, chorus: boolean }>} marked */
function formatLyricsText(marked) {
    const seen = new Map();
    const rows = [];
    let folded = 0;
    const long = marked.length > MAX_LINES_FULL;
    for (const { line, chorus } of marked) {
        const key = normalizeText(line.fullText);
        const times = (seen.get(key) ?? 0) + 1;
        seen.set(key, times);
        if (long && chorus && times > 2) {
            folded += 1;
            continue;
        }
        let row = `${clock(line.startTime)} ${chorus ? 'C' : 'V'} ${clip(line.fullText)}`;
        if (line.translation) row += ` / ${clip(line.translation)}`;
        rows.push(row);
    }
    if (folded > 0) rows.push(`（另有 ${folded} 行重复副歌已省略）`);
    return rows.join('\n');
}

/**
 * 构建歌曲分析上下文（纯函数）
 * @param {{ song: any, lines: any[], chorusSegments?: any[], durationSeconds?: number, theme?: { name?: string, description?: string } | null }} input
 */
export function buildSongContext({ song, lines, chorusSegments = [], durationSeconds = 0, theme = null }) {
    const normalized = normalizeLyricLines(lines, chorusSegments);
    const marked = markChorus(cleanLines(normalized));
    return {
        key: songKeyOf(song),
        title: String(song?.title || song?.song || '').trim(),
        artist: String(song?.artist || song?.singer || '').trim(),
        album: String(song?.album || '').trim(),
        theme: theme && (theme.name || theme.description)
            ? { name: String(theme.name || ''), description: String(theme.description || '') }
            : null,
        structure: structureOf(marked, durationSeconds),
        lyrics: formatLyricsText(marked),
        instrumental: marked.length === 0,
        timedLines: normalized,
    };
}
