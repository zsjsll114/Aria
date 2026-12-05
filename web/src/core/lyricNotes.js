/* ============================================================
 * lyricNotes.js — 歌词批注手账核心数据层（零 DOM 依赖，可独立单测）
 *
 * 为特定歌曲的某一句歌词留下带时间戳与心情标记的私人批注。
 * 播放到对应时间点时可温和浮现玻璃书签，并支持一键导出 Markdown 手账。
 * ============================================================ */

const STORAGE_KEY = 'aria_lyric_notes_v1';
const MAX_NOTES = 1000;

/**
 * @typedef {{
 *   id: string,
 *   trackKey: string,
 *   title: string,
 *   artist: string,
 *   timeSec: number,
 *   lyricText: string,
 *   note: string,
 *   mood: string,
 *   createdAt: number
 * }} LyricNote
 */

/**
 * 生成跨音源一致的歌曲归属键。
 * @param {any} songData
 * @returns {string}
 */
export function noteTrackKey(songData) {
    if (!songData || typeof songData !== 'object') return '';
    const title = String(songData.title || songData.song || songData.name || '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
    const artist = String(songData.artist || songData.singer || '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
    if (!title) return String(songData.id || songData.mid || '');
    return `${title}|${artist}`;
}

/**
 * 读取全部歌词批注（按创建时间倒序）。
 * @returns {LyricNote[]}
 */
export function loadAllLyricNotes() {
    try {
        if (typeof localStorage === 'undefined') return [];
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const arr = JSON.parse(raw);
        if (!Array.isArray(arr)) return [];
        return arr.filter((x) => x && typeof x === 'object' && typeof x.id === 'string');
    } catch {
        return [];
    }
}

/**
 * 持久化批注列表。
 * @param {LyricNote[]} notes
 * @returns {void}
 */
export function saveAllLyricNotes(notes) {
    try {
        if (typeof localStorage === 'undefined') return;
        const trimmed = Array.isArray(notes) ? notes.slice(0, MAX_NOTES) : [];
        localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
        /* 隐私模式或空间不足静默忽略 */
    }
}

/**
 * 获取当前歌曲的全部歌词批注（按歌曲时间戳升序）。
 * @param {any} songData
 * @param {LyricNote[]} [allNotes]
 * @returns {LyricNote[]}
 */
export function getSongLyricNotes(songData, allNotes) {
    const key = noteTrackKey(songData);
    if (!key) return [];
    const list = Array.isArray(allNotes) ? allNotes : loadAllLyricNotes();
    return list
        .filter((n) => n.trackKey === key)
        .sort((a, b) => a.timeSec - b.timeSec);
}

/**
 * 新增一条歌词批注。
 * @param {any} songData
 * @param {{ timeSec: number, lyricText?: string, note: string, mood?: string }} payload
 * @param {LyricNote[]} [existingList]
 * @returns {{ entry: LyricNote, all: LyricNote[] }}
 */
export function addLyricNote(songData, payload, existingList) {
    const all = Array.isArray(existingList) ? existingList.slice() : loadAllLyricNotes();
    const cleanNote = String(payload?.note || '').trim().slice(0, 400);
    if (!cleanNote) {
        throw new Error('批注内容不能为空');
    }
    const now = Date.now();
    /** @type {LyricNote} */
    const entry = {
        id: `ln_${now}_${Math.random().toString(36).slice(2, 7)}`,
        trackKey: noteTrackKey(songData) || 'unknown',
        title: String(songData?.title || songData?.song || songData?.name || '未知歌曲').trim(),
        artist: String(songData?.artist || songData?.singer || '').trim(),
        timeSec: Math.max(0, Math.round((Number(payload?.timeSec) || 0) * 100) / 100),
        lyricText: String(payload?.lyricText || '').trim().slice(0, 180),
        note: cleanNote,
        mood: String(payload?.mood || '✨').trim().slice(0, 8) || '✨',
        createdAt: now,
    };
    all.unshift(entry);
    if (!Array.isArray(existingList)) {
        saveAllLyricNotes(all);
    }
    return { entry, all };
}

/**
 * 删除指定 ID 的批注。
 * @param {string} id
 * @param {LyricNote[]} [existingList]
 * @returns {LyricNote[]}
 */
export function deleteLyricNote(id, existingList) {
    const all = Array.isArray(existingList) ? existingList.slice() : loadAllLyricNotes();
    const next = all.filter((n) => n.id !== id);
    if (!Array.isArray(existingList)) {
        saveAllLyricNotes(next);
    }
    return next;
}

/**
 * 查找当前播放时刻命中的歌词批注（默认进入窗口 [timeSec - 0.35, timeSec + windowSec]）。
 * @param {LyricNote[]} songNotes
 * @param {number} currentTimeSec
 * @param {number} [windowSec]
 * @returns {LyricNote|null}
 */
export function findActiveLyricNote(songNotes, currentTimeSec, windowSec = 4.2) {
    if (!Array.isArray(songNotes) || !songNotes.length || !Number.isFinite(currentTimeSec)) {
        return null;
    }
    /** @type {LyricNote|null} */
    let best = null;
    for (const n of songNotes) {
        const dt = currentTimeSec - n.timeSec;
        if (dt >= -0.35 && dt <= windowSec) {
            if (!best || n.timeSec >= best.timeSec) {
                best = n;
            }
        }
    }
    return best;
}

/**
 * 将一批歌词批注导出为清爽的 Markdown 文本。
 * @param {LyricNote[]} notes
 * @param {string} [heading]
 * @returns {string}
 */
export function exportLyricNotesMarkdown(notes, heading = 'Aria 歌词批注手账') {
    const lines = [`# ${heading}`, ''];
    if (!Array.isArray(notes) || !notes.length) {
        lines.push('_暂无批注记录_');
        return lines.join('\n');
    }
    for (const n of notes) {
        const m = Math.floor(n.timeSec / 60);
        const s = Math.floor(n.timeSec % 60);
        const ts = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        lines.push(`## ${n.mood} ${n.title}${n.artist ? ` — ${n.artist}` : ''} \`[${ts}]\``);
        if (n.lyricText) {
            lines.push(`> ${n.lyricText}`);
        }
        lines.push('');
        lines.push(n.note);
        lines.push('');
    }
    return lines.join('\n');
}
