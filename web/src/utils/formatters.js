/** utils/formatters.js — 纯函数工具 */
/**
 * @param {number} ms
 * @returns {string} mm:ss
 */
export function formatTime(ms) {
    const totalSeconds = Math.floor(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
    const seconds = (totalSeconds % 60).toString().padStart(2, '0');
    return `${minutes}:${seconds}`;
}

/**
 * @param {*} str 任意值（内部走 String()）
 * @returns {string}
 */
export function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
        .replace(/`/g, '&#96;')
        .replace(/\//g, '&#x2F;')
        .replace(/\\/g, '&#x5C;')
        .replace(/\n/g, '&#10;')
        .replace(/\r/g, '&#13;');
}

/* 模板插值用的短名：HTML 文本/属性值一律走 esc()（aria/no-unescaped-html 认它）。
   与 escapeHtml 同一实现，别在分片里再写本地副本。 */
export const esc = escapeHtml;

/**
 * @param {string} text
 * @returns {string}
 */
export function processTextForLatin(text) {
    if (!text) return '';
    return String(text).replace(
        /(&(?:#\d+|#x[\da-fA-F]+|[a-zA-Z]+);)|([A-Za-z\u00C0-\u024F\u1E00-\u1EFF]+)/g,
        (_full, entity, latin) => (entity ? entity : `<span class="word-latin">${latin}</span>`)
    );
}

/**
 * @param {string} text
 * @param {number} [maxChars=20]
 * @returns {string[]}
 */
export function splitLongLine(text, maxChars = 20) {
    if (!text || text.length <= maxChars) return [text];
    const words = text.split(/\s+/);
    const result = [];
    let current = '';
    for (const w of words) {
        if ((current + ' ' + w).trim().length <= maxChars) {
            current = (current + ' ' + w).trim();
        } else {
            if (current) result.push(current);
            current = w;
        }
    }
    if (current) result.push(current);
    return result.length > 0 ? result : [text];
}

/**
 * 清洗酷狗曲目标题与歌手：酷狗检索/歌单/榜单常将 FileName/filename（形如「歌手 - 歌名」）
 * 塞入歌名字段，而 OriSongName + Suffix 才是纯歌名；当歌名自带「歌手 - 」前缀或来源于文件名时，
 * 剥离前缀并保留原版后缀（如「(Live)」「(超盛大弦乐)」），并在歌手缺失时顺便补齐歌手。
 * @param {{
 *   song?: any,
 *   oriSongName?: any,
 *   suffix?: any,
 *   fileName?: any,
 *   singer?: any,
 * }} [fields]
 * @returns {{ song: string, singer: string }}
 */
export function cleanKugouSongMeta(fields = {}) {
    const cleanField = (/** @type {any} */ v) => String(v == null ? '' : v)
        .replace(/<\/?em>/gi, '')
        .replace(/<[^>]*>/g, '')
        .replace(/\s+/g, ' ')
        .trim();

    const rawOri = cleanField(fields.oriSongName);
    const rawSuf = cleanField(fields.suffix);
    const rawSong = cleanField(fields.song);
    const rawFile = cleanField(fields.fileName);
    let outSinger = cleanField(fields.singer);

    const splitDash = (/** @type {string} */ s) => {
        const m = s.match(/^(.*?)\s*-\s*(.+)$/);
        const left = m && m[1] ? m[1].trim() : '';
        const right = m && m[2] ? m[2].trim() : '';
        return (left && right) ? { left, right } : null;
    };

    const tokenizeArtist = (/** @type {string} */ s) => cleanField(s)
        .replace(/[（(][^)）]*[)）]/g, '')
        .toLowerCase()
        .split(/[/、,&;+×·]+/)
        .map(t => t.replace(/\s+/g, ''))
        .filter(Boolean);

    const sameArtistPrefix = (/** @type {string} */ left, /** @type {string} */ curSinger) => {
        const lFlat = left.replace(/[/、,&;+\s]+/g, '').toLowerCase();
        const sFlat = curSinger.replace(/[/、,&;+\s]+/g, '').toLowerCase();
        if (!sFlat) return true;
        if (!lFlat) return false;
        if (lFlat === sFlat) return true;
        const lToks = tokenizeArtist(left);
        const sToks = tokenizeArtist(curSinger);
        return lToks.some(t => sToks.includes(t));
    };

    const oriCombined = rawOri
        ? (rawSuf && !rawOri.toLowerCase().endsWith(rawSuf.toLowerCase()) ? `${rawOri} ${rawSuf}`.trim() : rawOri)
        : '';

    let outSong = rawSong;
    let fromFile = false;

    if (!outSong && oriCombined) {
        outSong = oriCombined;
    } else if (!outSong && rawFile) {
        outSong = rawFile;
        fromFile = true;
    }

    if (outSong) {
        const parsed = splitDash(outSong);
        if (parsed) {
            const matchesFile = Boolean(rawFile && outSong === rawFile);
            if (fromFile || matchesFile || !outSinger || sameArtistPrefix(parsed.left, outSinger)) {
                if (!outSinger) outSinger = parsed.left;
                outSong = parsed.right;
            }
        }
    }

    if (oriCombined && (!outSong || (rawFile && rawSong === rawFile))) {
        outSong = oriCombined;
    }

    if (!outSinger && rawFile) {
        const fileParsed = splitDash(rawFile);
        if (fileParsed) outSinger = fileParsed.left;
    }

    return {
        song: outSong,
        singer: outSinger,
    };
}
