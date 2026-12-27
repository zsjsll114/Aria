/* Portions ported from chthollyphile/folia-major (AGPL-3.0) — Copyright (c) chthollyphile and contributors. See THIRD_PARTY_NOTICES.md */
// 机械移植自 chthollyphile/folia-major src/components/visualizer/wordColoring.ts
// Shared range-based keyword coloring helpers for visualizers that render timed lyric tokens.

const CJK_REGEX = /[\u4e00-\u9fa5\u3040-\u30ff\uac00-\ud7af]/;

const isCJK = (text) => CJK_REGEX.test(text);

const normalizeWordColorToken = (text) => text.toLowerCase().replace(/[^\w]/g, '');

const resolveWordColorEntryText = (entry) => {
    if (!entry || typeof entry !== 'object' || !('word' in entry)) {
        return '';
    }

    const word = entry.word;
    return typeof word === 'string' ? word.trim() : '';
};

const resolveWordColorEntryColor = (entry) => {
    if (!entry || typeof entry !== 'object' || !('color' in entry)) {
        return '';
    }

    const color = entry.color;
    return typeof color === 'string' ? color : '';
};

const rangesOverlap = (a, b) => (
    a.startOffset < b.endOffset && b.startOffset < a.endOffset
);

const selectNonOverlappingRanges = (ranges) => {
    const selected = [];
    const prioritySorted = [...ranges].sort((a, b) => (
        b.priority - a.priority
        || a.startOffset - b.startOffset
        || a.endOffset - b.endOffset
    ));

    prioritySorted.forEach(range => {
        if (!selected.some(current => rangesOverlap(current, range))) {
            selected.push(range);
        }
    });

    return selected.sort((a, b) => a.startOffset - b.startOffset || a.endOffset - b.endOffset);
};

export const prepareWordColorMatchers = (
    wordColors,
    keywordColoringEnabled = true,
) => {
    if (!keywordColoringEnabled || !wordColors || wordColors.length === 0) {
        return [];
    }

    return wordColors.flatMap(entry => {
        const target = resolveWordColorEntryText(entry);
        if (!target) {
            return [];
        }

        const color = resolveWordColorEntryColor(entry);
        if (!color) {
            return [];
        }

        if (isCJK(target)) {
            return [{
                color,
                cjkPhrases: [target],
                englishWords: [],
                priority: target.length,
            }];
        }

        const englishWords = target
            .split(/\s+/)
            .map(normalizeWordColorToken)
            .filter(Boolean);

        if (englishWords.length === 0) {
            return [];
        }

        return [{
            color,
            cjkPhrases: [],
            englishWords,
            priority: Math.max(...englishWords.map(word => word.length)),
        }];
    });
};

/** Builds phrase color ranges once per line so token renderers can resolve colors with a single ordered pass. */
export const buildWordColorRangesFromMatchers = (
    lineText,
    matchers,
) => {
    if (!lineText || matchers.length === 0) {
        return [];
    }

    const ranges = [];
    const englishColorByWord = new Map();

    matchers.forEach(matcher => {
        matcher.cjkPhrases.forEach(target => {
            let cursor = 0;
            while (cursor < lineText.length) {
                const startOffset = lineText.indexOf(target, cursor);
                if (startOffset < 0) {
                    break;
                }

                ranges.push({
                    startOffset,
                    endOffset: startOffset + target.length,
                    color: matcher.color,
                    priority: matcher.priority,
                });
                cursor = startOffset + Math.max(target.length, 1);
            }
        });

        matcher.englishWords.forEach(word => {
            const current = englishColorByWord.get(word);
            if (!current || matcher.priority > current.priority) {
                englishColorByWord.set(word, { color: matcher.color, priority: matcher.priority });
            }
        });
    });

    if (englishColorByWord.size > 0) {
        const wordRegex = /\w+/g;
        let match;
        while ((match = wordRegex.exec(lineText)) !== null) {
            const wordColor = englishColorByWord.get(normalizeWordColorToken(match[0]));
            if (wordColor) {
                ranges.push({
                    startOffset: match.index,
                    endOffset: match.index + match[0].length,
                    color: wordColor.color,
                    priority: wordColor.priority,
                });
            }
        }
    }

    return selectNonOverlappingRanges(ranges);
};

export const buildWordColorRanges = (
    lineText,
    wordColors,
    keywordColoringEnabled = true,
) => (
    buildWordColorRangesFromMatchers(
        lineText,
        prepareWordColorMatchers(wordColors, keywordColoringEnabled),
    )
);

export const resolveWordColor = (
    wordText,
    wordColors,
    fallbackColor,
    {
        keywordColoringEnabled = true,
        cjkMatchMode = 'target-contains-token',
    } = {},
) => {
    if (!keywordColoringEnabled || !wordColors || wordColors.length === 0) {
        return fallbackColor;
    }

    const cleanCurrent = wordText.trim();
    if (!cleanCurrent) {
        return fallbackColor;
    }

    const matched = wordColors.find(entry => {
        const target = resolveWordColorEntryText(entry);
        if (!target) {
            return false;
        }

        if (isCJK(cleanCurrent)) {
            if (cjkMatchMode === 'exact') {
                return target === cleanCurrent;
            }
            if (cjkMatchMode === 'bidirectional-contains') {
                return target.includes(cleanCurrent) || cleanCurrent.includes(target);
            }
            return target.includes(cleanCurrent);
        }

        const targetWords = target
            .split(/\s+/)
            .map(normalizeWordColorToken)
            .filter(Boolean);
        const normalizedCurrent = normalizeWordColorToken(cleanCurrent);
        return Boolean(normalizedCurrent) && targetWords.includes(normalizedCurrent);
    });

    return resolveWordColorEntryColor(matched) || fallbackColor;
};

export const resolveTokenColorMap = (
    tokens,
    ranges,
) => {
    const colors = new Map();
    let rangeIndex = 0;

    tokens.forEach(token => {
        if (!token.timed) {
            return;
        }

        while (rangeIndex < ranges.length && ranges[rangeIndex].endOffset <= token.startOffset) {
            rangeIndex += 1;
        }

        const range = ranges[rangeIndex];
        if (range && rangesOverlap(range, token)) {
            colors.set(token.key, range.color);
        }
    });

    return colors;
};

const HEX_COLOR_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

function normalizeEmotionHex(raw, fallback = '#e86f4c') {
    const m = HEX_COLOR_RE.exec(String(raw || '').trim());
    if (!m) return fallback;
    let hex = m[1];
    if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    return `#${hex.toLowerCase()}`;
}

function hasRawEmotionItems(v) {
    if (!v || typeof v !== 'object') return false;
    return Array.isArray(v) ? v.length > 0 : Object.keys(v).length > 0;
}

/**
 * 统一读取当前曲目生效的 AI 情感词表：
 * - 遵守 appSettings.lyrics.emotionWords === false 全局开关；
 * - 遵循 aiEmotionWords 切歌清零护栏，避免上一首 currentAiTheme 串台；
 * - 支持 string / { word, color } / { text, color } / { [word]: color } 全部格式。
 */
export const resolveActiveEmotionWords = (aiData = null, fallbackColor = '#e86f4c') => {
    const g = typeof globalThis !== 'undefined' ? globalThis : null;
    if (g && g.appSettings && g.appSettings.lyrics && g.appSettings.lyrics.emotionWords === false) {
        return [];
    }

    const aiWordsCleared = Boolean(g && Array.isArray(g.aiEmotionWords) && g.aiEmotionWords.length === 0);
    const aiDataRaw = (
        aiData
        && typeof aiData === 'object'
        && !(g && g.currentAiTheme && g.currentAiTheme === aiData && aiWordsCleared)
    )
        ? (hasRawEmotionItems(aiData.emotion_words)
            ? aiData.emotion_words
            : (hasRawEmotionItems(aiData.emotionWords)
                ? aiData.emotionWords
                : (hasRawEmotionItems(aiData.keywords) ? aiData.keywords : null)))
        : null;

    const raw = (g && hasRawEmotionItems(g.aiEmotionWords) && g.aiEmotionWords)
        || aiDataRaw
        || (!aiWordsCleared && g && g.currentAiTheme && hasRawEmotionItems(g.currentAiTheme.emotion_words) && g.currentAiTheme.emotion_words)
        || (g && g.currentSongEmotionData && hasRawEmotionItems(g.currentSongEmotionData.emotion_words) && g.currentSongEmotionData.emotion_words)
        || (g && g.currentSongEmotionData && hasRawEmotionItems(g.currentSongEmotionData.keywords) && g.currentSongEmotionData.keywords)
        || null;

    if (!raw || typeof raw !== 'object') return [];

    const out = [];
    if (Array.isArray(raw)) {
        for (const item of raw) {
            if (typeof item === 'string') {
                const word = item.trim();
                if (word) out.push({ word, color: normalizeEmotionHex(fallbackColor, '#e86f4c') });
                continue;
            }
            if (!item || typeof item !== 'object') continue;
            const word = String(item.word || item.text || '').trim();
            if (!word) continue;
            out.push({ word, color: normalizeEmotionHex(item.color, fallbackColor) });
        }
    } else {
        for (const [word, color] of Object.entries(raw)) {
            const clean = String(word || '').trim();
            if (!clean) continue;
            out.push({ word: clean, color: normalizeEmotionHex(color, fallbackColor) });
        }
    }
    return out;
};

/** 情感词表轻量指纹，用于检测异步 AI 分析到达或设置开关变更 */
export const emotionWordsStamp = (aiData = null) => {
    const list = resolveActiveEmotionWords(aiData);
    if (!list.length) return '0';
    return `${list.length}|${list.map(e => `${e.word}:${e.color}`).join(',')}`;
};

function parseHexRgb(hex) {
    const norm = normalizeEmotionHex(hex, '#e86f4c');
    const n = parseInt(norm.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function relLuminance([r, g, b]) {
    const lin = (c) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(l1, l2) {
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function rgbToHsl([r, g, b]) {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
    const l = (max + min) / 2;
    const d = max - min;
    if (d === 0) return [0, 0, l];
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h;
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
    else if (max === gn) h = ((bn - rn) / d + 2) / 6;
    else h = ((rn - gn) / d + 4) / 6;
    return [h, s, l];
}

function hslToRgb(h, s, l) {
    if (s === 0) {
        const v = Math.round(l * 255);
        return [v, v, v];
    }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const hue2rgb = (t) => {
        let tt = t;
        if (tt < 0) tt += 1;
        if (tt > 1) tt -= 1;
        if (tt < 1 / 6) return p + (q - p) * 6 * tt;
        if (tt < 1 / 2) return q;
        if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
        return p;
    };
    return [
        Math.round(hue2rgb(h + 1 / 3) * 255),
        Math.round(hue2rgb(h) * 255),
        Math.round(hue2rgb(h - 1 / 3) * 255),
    ];
}

function rgbToHex([r, g, b]) {
    const hex = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    return `#${hex(r)}${hex(g)}${hex(b)}`;
}

/**
 * 保留情感词原有色相的同时，按当前底纸/布面/暗玻明度自适应调整明度与饱和度，
 * 防止浅黄/浅绿在浅纸上发白，或深蓝/深紫在暗底上隐身。
 */
export const adaptEmotionColorForSurface = (
    hex,
    { lightBg = false, paperHex = null, minContrast = 4.2 } = {},
) => {
    const rgb = parseHexRgb(hex);
    const paperL = paperHex ? relLuminance(parseHexRgb(paperHex)) : (lightBg ? 0.84 : 0.05);
    const isLight = paperHex ? paperL > 0.36 : Boolean(lightBg);
    let [h, s, l] = rgbToHsl(rgb);

    if (s > 0.08) {
        s = isLight ? Math.min(0.78, Math.max(0.42, s)) : Math.min(0.92, Math.max(0.52, s));
    }

    let candidate = hslToRgb(h, s, l);
    if (contrastRatio(relLuminance(candidate), paperL) >= minContrast) {
        return rgbToHex(candidate);
    }

    let lo = isLight ? 0.14 : l;
    let hi = isLight ? l : 0.88;
    for (let i = 0; i < 12; i++) {
        const mid = (lo + hi) / 2;
        const c = contrastRatio(relLuminance(hslToRgb(h, s, mid)), paperL);
        if (isLight) {
            if (c >= minContrast) lo = mid;
            else hi = mid;
        } else if (c >= minContrast) {
            hi = mid;
        } else {
            lo = mid;
        }
    }
    const finalL = isLight ? lo : hi;
    return rgbToHex(hslToRgb(h, s, finalL));
};
