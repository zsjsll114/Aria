/* ============================================================
 * 40-playback-state.js — 由 src/app.js 拆分自动生成（split_app.js）
 * 来源区间: 原第 619-753 行 | 单元数: 14
 * 参照源 web/src/app.js 已删除（拆分完成，勿按旧行号定位）；仅改分片
 * ============================================================ */
import { formatTime } from '../utils/formatters.js';
import { logCatch } from '../services/log.js';

const playerContainer = typeof document !== 'undefined' ? document.querySelector('.player-container') : null;

/* ========== AI 智能情绪分析模块（全局变量） ========== */
/* AI 分析结果缓存：以 "songTitle - artist" 为键 */
const aiThemeCache = {};

globalThis.isPlaying = false;

globalThis.scrollTimeout = null;

export function syncSongLoadingState(active) {
    isLoadingSong = Boolean(active);
    if (typeof document !== 'undefined') document.body?.classList.toggle('aria-audio-loading', isLoadingSong);
}

/* 所有切歌入口都必须先取得自己的代际，再开始取词。Automix 交接没有新的 play 事件，
   本地 LRC 还可能晚于下次点击返回；不能靠曲名、URL 或当前 audio 元素判断请求归属。 */
export function beginTrackPlayback(track, { online = false, preloadOnly = false, timeMs = 0 } = {}) {
    const gen = ++playbackGeneration;
    syncSongLoadingState(online);
    if (typeof cancelAiAnalysis === 'function') cancelAiAnalysis();
    if (!preloadOnly) resetTrackLyrics(track, timeMs);
    return gen;
}

/* 同一代际内还可能手动换源或重绘。迟到的原词不能覆盖已选歌词，翻译也只能合并到发起时那一版。 */
export function acceptsTrackLyrics(gen, baseLyrics = lyrics) {
    return gen === playbackGeneration && !lyricSourceOverride && lyrics === baseLyrics;
}

/* 歌单身份决定收藏和偏移，实际取到的歌词可能来自另一平台。只记录本代成功
   解析的原词来源，不把逐字的节拍提供方当作原词来源，也不写入最近播放。 */
let resolvedLyrics = null;
export function rememberLyricOrigin(gen, track) {
    if (gen === playbackGeneration) resolvedLyrics = track ? { gen, track } : null;
}
export function lyricOrigin() {
    return resolvedLyrics?.gen === globalThis.playbackGeneration ? resolvedLyrics?.track : null;
}

export function resetTrackLyrics(track, timeMs = 0) {
    resolvedLyrics = null;
    lyrics = [];
    if (typeof Aria !== 'undefined') Aria.__ariaLyrics = lyrics;
    currentTime = timeMs;
    activeLineIndex = -1;
    aiEmotionWords = [];
    lyricSourceOverride = null;
    if (typeof document !== 'undefined') document.getElementById('lyricsScroll')?.replaceChildren();
    try {
        globalThis.mainVisManager?.beginTrack(track, lyrics, timeMs / 1000);
    } catch (e) { logCatch('playbackState', e); }
}

/* 当前歌曲的歌词偏移（ms） */
const LYRIC_OFFSET_STORAGE_KEY = 'lyrics_player_offsets';
/** @type {Record<string, number> | null} */
let _lyricOffsetsCache = null;

function _loadLyricOffsetsCache() {
    if (_lyricOffsetsCache) return _lyricOffsetsCache;
    try {
        const parsed = JSON.parse(localStorage.getItem(LYRIC_OFFSET_STORAGE_KEY) || '{}');
        _lyricOffsetsCache = (parsed && typeof parsed === 'object') ? parsed : {};
    } catch {
        _lyricOffsetsCache = {};
    }
    return _lyricOffsetsCache;
}

/* 获取某首歌的歌词偏移（内存缓存，避免每次切歌同步 JSON.parse localStorage） */
function getLyricOffset(songKey) {
            if (!songKey) return 0;
            const data = _loadLyricOffsetsCache();
            return data[songKey] || 0;
        }

/* 保存某首歌的歌词偏移 */
function saveLyricOffset(songKey, offsetMs) {
            if (!songKey) return;
            try {
                const data = _loadLyricOffsetsCache();
                if (offsetMs === 0) {
                    delete data[songKey];
                } else {
                    data[songKey] = offsetMs;
                }
                localStorage.setItem(LYRIC_OFFSET_STORAGE_KEY, JSON.stringify(data));
            } catch (e) { logCatch('playbackState', e); }
        }

/* 更新偏移 UI 显示 */
function updateLyricOffsetUI() {
            const input = typeof document !== 'undefined' ? document.getElementById('lyricOffsetInput') : null;
            if (input) input.value = (lyricOffset / 1000).toFixed(1);
        }

/* 设置歌词偏移（秒） */
function setLyricOffset(seconds) {
            const clamped = Math.max(-10, Math.min(10, seconds));
            lyricOffset = Math.round(clamped * 1000);  /* 转为毫秒 */
            saveLyricOffset(currentSongKey, lyricOffset);
            updateLyricOffsetUI();
            updateLineTimes();  /* ★ 更新所有行时间标签 */
        }

/* ★ 更新所有歌词行的时间标签，应用 lyricOffset 偏移，时间不低于 00:00 */
function updateLineTimes() {
            const mainScroll = typeof document !== 'undefined' ? document.getElementById('lyricsScroll') : null;
            const timeEls = mainScroll ? mainScroll.querySelectorAll('.line-time') : [];
            timeEls.forEach((el, i) => {
                if (lyrics[i]) {
                    const adjusted = Math.max(0, lyrics[i].start - lyricOffset);
                    el.textContent = formatTime(adjusted);
                }
            });
        }

/* 初始化歌词偏移控件 */
function initLyricOffsetControl() {
            const upBtn = typeof document !== 'undefined' ? document.getElementById('lyricOffsetUp') : null;
            const downBtn = typeof document !== 'undefined' ? document.getElementById('lyricOffsetDown') : null;
            const input = typeof document !== 'undefined' ? document.getElementById('lyricOffsetInput') : null;
            if (!upBtn || !downBtn || !input) return;

            /* 高亮时钟 = 播放时间 + 偏移，正值让歌词提前；与数字输入框的 ↑/↓ 同向。 */
            const step = direction => setLyricOffset((lyricOffset + direction * 100) / 1000);
            upBtn.addEventListener('click', () => step(1));
            downBtn.addEventListener('click', () => step(-1));
            /* 直接输入 */
            input?.addEventListener('change', () => {
                const val = parseFloat(input.value);
                if (!isNaN(val)) {
                    setLyricOffset(val);
                } else {
                    updateLyricOffsetUI();
                }
            });
            input?.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    input.blur();
                }
            });
            /* 滚轮调节 */
            input?.addEventListener('wheel', (e) => {
                e.preventDefault();
                if (e.deltaY) step(-Math.sign(e.deltaY));
            }, { passive: false });
        }

/* 画布当前平移 Y（Lerp 插值中） */
globalThis.wordcloudCanvasW = 0;

/* 虚拟画布宽度 */
globalThis.wordcloudCanvasH = 0;

/* 画布当前缩放（Lerp 插值中） */
/* 变焦目标字号：根据窗口宽度动态计算（窄屏小，宽屏大） */
function getWordcloudTargetFontRem() {
            const w = window.innerWidth;
            if (w < 500) return 3.0;
            if (w < 800) return 3.5;
            if (w < 1200) return 4.0;
            if (w < 1600) return 5.0;
            return 6.0;
        }

export { LYRIC_OFFSET_STORAGE_KEY, aiThemeCache, getLyricOffset, getWordcloudTargetFontRem, initLyricOffsetControl, playerContainer, saveLyricOffset, setLyricOffset, updateLineTimes, updateLyricOffsetUI };
