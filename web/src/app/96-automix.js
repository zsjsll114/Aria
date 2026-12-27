/* ============================================================
 * 96-automix.js — Automix 接线分片
 *
 * 把 core/automix 的 scheduler/crossfader 接到播放链上：
 *   · play 常驻监听 → notifyTrackStarted（A 起播即后台分析，IndexedDB 秒回）
 *   · timeupdate 常驻监听 → onTimeUpdate（ARM 窗口判定）
 *   · 在线下一曲 ARM 期即时解析：175 预载命中 → fetchPlayUrlForPreload
 *     解析链 → getStreamCachedAudioUrl 流代理包装（直链有时效，绝不用搜索期旧链）
 *   · 交叉完成 → applyTrackMetadataAfterSwap（135）元数据/UI 同步；
 *     在线曲再补歌词（fetchLyricWithFallback → renderLyrics）
 *
 * 全部常驻监听走 dualDeck 搬运表：swap 后监听自动跟新活跃元素，
 * timeupdate 驱动的是「新 A 的下一轮 ARM」。
 *
 * ★ 开关：appSettings.playback.automix.enabled，**默认关闭**——未开启时
 *   本分片所有入口短路（timeupdate 开销 ≈ 一次函数调用），行为零变化。
 * ============================================================ */
import { audio } from './20-lyrics-render.js';
import { computeStepTrack } from './95-track-loading.js';
import { applyTrackMetadataAfterSwap } from './135-crossfade.js';
import { getStreamCachedAudioUrl } from './180-boot-config.js';
import { fetchPlayUrlForPreload, getPreloadedOnlineUrl, loadLyricsAfterAutomixSwap } from './175-track-index-online.js';
import { platformKeyOf } from '../services/playSource.js';
import { intervalToSec } from '../services/musicApi.js';
import { registerAudioListener, getActiveAudio } from '../core/dualDeck.js';
import { ensureAudioGraph, getEqAudioContext } from '../core/equalizer.js';
import { initScheduler, notifyTrackStarted, onTimeUpdate as automixOnTimeUpdate } from '../core/automix/scheduler.js';
import { logInfo, logCatch } from '../services/log.js';

const AUTOMIX_CREDIT_RE = /(作词|作曲|词曲|编曲|填词|谱曲|制作|监制|统筹|出品|发行|版权|录音|混音|母带|和声|配唱|纯音乐|Lyricist|Composer|Arrang|Producer|Mixing|Mastering|Recording|Engineer)/i;
const _loopBufCache = new Map();
let _loopBufEvictTimer = 0;

function _scheduleLoopBufEvict(delayMs = 20000) {
    if (_loopBufEvictTimer) clearTimeout(_loopBufEvictTimer);
    _loopBufEvictTimer = setTimeout(() => {
        _loopBufEvictTimer = 0;
        _loopBufCache.clear();
    }, delayMs);
}

function _extractTrackVocals(track) {
    try {
        if (!track || typeof globalThis === 'undefined' || !Array.isArray(globalThis.lyrics) || !globalThis.lyrics.length) return null;
        const cur = (typeof playlist !== 'undefined' && Array.isArray(playlist)) ? playlist[currentTrackIndex] : null;
        if (!cur) return null;
        const same = (cur === track)
            || (cur.id != null && track.id != null && String(cur.id) === String(track.id))
            || (cur.url && track.url && cur.url === track.url);
        if (!same) return null;

        const lines = globalThis.lyrics;
        let startMs = null;
        let endMs = null;
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            if (!line || !Number.isFinite(line.start)) continue;
            const txt = String(line.original ?? line.text ?? '').trim();
            if (!txt || (line.start <= 45000 && /^[^:：]{1,24}[:：]/.test(txt) && AUTOMIX_CREDIT_RE.test(txt))) continue;
            if (txt.length <= 2 && /^[-~.*·\s]+$/.test(txt)) continue;
            if (startMs === null) startMs = Math.max(0, line.start);
            const wordEnd = Array.isArray(line.words) && line.words.length ? Number(line.words[line.words.length - 1].end) : NaN;
            const lineEnd = Number.isFinite(line.end) && line.end > line.start
                ? line.end
                : (Number.isFinite(wordEnd) && wordEnd > line.start ? wordEnd : line.start + 3500);
            if (endMs === null || lineEnd > endMs) endMs = lineEnd;
        }
        return (startMs !== null && endMs !== null) ? { startMs, endMs } : null;
    } catch (e) {
        logCatch('automix', e);
        return null;
    }
}

async function _decodeLoopBuffer(url) {
    if (!url || typeof fetch !== 'function') return null;
    const _origin = (typeof window !== 'undefined' && window.location && window.location.origin) || '';
    if (!(url.startsWith('blob:') || url.startsWith('/') || (_origin && url.startsWith(_origin)) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(url))) return null;
    if (_loopBufCache.has(url)) return _loopBufCache.get(url);
    const ctx = getEqAudioContext();
    if (!ctx || typeof ctx.decodeAudioData !== 'function') return null;
    try {
        const signal = (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function')
            ? AbortSignal.timeout(12000) : undefined;
        const resp = await fetch(url, { signal });
        if (!resp || !resp.ok) return null;
        const ab = await resp.arrayBuffer();
        const buf = await ctx.decodeAudioData(ab);
        if (_loopBufCache.size >= 2) {
            const firstKey = _loopBufCache.keys().next().value;
            _loopBufCache.delete(firstKey);
        }
        _loopBufCache.set(url, buf);
        _scheduleLoopBufEvict(25000);
        return buf;
    } catch (e) {
        logCatch('automix', e);
        return null;
    }
}

/* ★ 诊断锚点：确认前端确实加载了 automix 分片 */
logInfo('automix', '分片已加载（v4：节拍电网+Camelot调性+低音接力+人声避让+专辑豁免）');

function automixEnabled() {
    try {
        /* ★ 原生输出（WASAPI 独占）接管播放时必须让位：原生引擎目前只有一条 deck，
           双 deck 交叉无处安放（Automix Phase 2d 才补）。不让位的话 swapRoles 会把
           影子 HTML 元素顶成活跃 deck——声音在用户毫无察觉的情况下从原生引擎
           切回浏览器，而 UI 什么都不说。
           标由 app/298 挂；这里只是**运行期闸门**，不动用户偏好——
           关掉原生输出后 Automix 自动恢复。 */
        if (typeof Aria !== 'undefined' && Aria && typeof Aria.__nativeOutputActive === 'function'
            && Aria.__nativeOutputActive()) return false;
        const cfg = appSettings && appSettings.playback && appSettings.playback.automix;
        return !!(cfg && cfg.enabled);
    } catch { return false; }
}

/* 交叉进度 → 封面过渡（Apple Music 式「随进度淡入淡出」）。
   用 sin(p·π) 做「先沉后升」的下沉量：p=0 不动、p=0.5（交接点）最深、p=1 复原。
   直接更新缓存的 .cover-area 自身 opacity/transform（绝不在 <html> 上每帧写继承变量，
   否则会触发整站数千节点 60fps RecalcStyle 暴卡），并节流至 ~30fps。 */
let _vizClearTimer = null;
let _lastDip = -1;
let _lastDipAt = 0;
let _cachedDipEl = null;
function _getDipTarget() {
    if (_cachedDipEl && _cachedDipEl.isConnected) return _cachedDipEl;
    _cachedDipEl = document.querySelector('.cover-area');
    return _cachedDipEl;
}
function _shouldSkipDipScale() {
    const body = document.body;
    const root = document.documentElement;
    if (body && (body.classList.contains('perf-low') || body.classList.contains('perf-minimal'))) return true;
    if (root && root.classList.contains('is-software-renderer')) return true;
    try {
        if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return true;
    } catch { /* ignore */ }
    return false;
}
function applyCrossfadeVisual(p) {
    try {
        if (typeof document === 'undefined' || !document.body) return;
        const clamped = Math.max(0, Math.min(1, p));
        if (_vizClearTimer) { clearTimeout(_vizClearTimer); _vizClearTimer = null; }
        if (!document.body.classList.contains('automix-crossing')) {
            document.body.classList.add('automix-crossing');
        }
        const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        const dip = Math.sin(clamped * Math.PI);
        if ((now - _lastDipAt >= 32 && Math.abs(dip - _lastDip) > 0.008) || clamped <= 0 || clamped >= 1) {
            _lastDip = dip;
            _lastDipAt = now;
            const el = _getDipTarget();
            if (el) {
                el.style.opacity = (1 - 0.28 * dip).toFixed(3);
                el.style.transform = _shouldSkipDipScale() ? '' : `scale(${(1 - 0.02 * dip).toFixed(4)})`;
            }
        }
        if (clamped >= 1) {
            _vizClearTimer = setTimeout(() => {
                _vizClearTimer = null;
                _lastDip = -1;
                _lastDipAt = 0;
                const el = _getDipTarget();
                if (el) {
                    el.style.opacity = '';
                    el.style.transform = '';
                }
                if (document.body) document.body.classList.remove('automix-crossing');
            }, 300);
        }
    } catch (e) { logCatch('automix', e); }
}

initScheduler({
    isEnabled: automixEnabled,
    /* ★ 队列条目字段名不统一（title/song/name、artist/singer）——榜单 / 自建歌单 /
       历史播放的「播放全部」推进来的是原始接口对象，队列里就是 {song, singer} 形状。
       归一由 scheduler 统一做（core/automix/scheduler.js 的 _normTrack），所以传进去的
       条目、以及回调里拿到的 track，title/artist 一定已补全。 */
    getCurrentTrack: () => {
        try { return (playlist.length > 0 && playlist[currentTrackIndex]) || null; }
        catch { return null; }
    },
    getNextTrack: () => {
        try {
            const n = computeStepTrack(1);
            return (n && (n.kind === 'local' || n.kind === 'online'))
                ? { track: n.track, index: n.index } : null;
        } catch { return null; }
    },
    resolveTrackUrl: (track) => {
        try {
            const u = getStreamCachedAudioUrl(track.url, track.mid || track.id || track.title);
            if (u) return u;
            /* 在线曲 track.url 常为空/旧链——分析当前活跃元素正在播的地址
               （通知时它就是这首），保证 A 的后台分析不因 url 缺失而跳过 */
            const a = getActiveAudio();
            return (a && a.src) || '';
        } catch { return (track && track.url) || ''; }
    },
    /* ARM 期即时解析在线下一曲（直链时效敏感，绝不复用搜索期旧链）：
       175 的 nextSongPreload 命中优先（播放期间已预热、零网络），否则走完整解析链。
       ★ track 由 scheduler 归一过（title/artist 已补），可直接当 songName 用——
       songName 是 fetchPlayUrlForPreload 里「跨源同名歌兜底」的守卫条件，
       为空会让酷狗→网易→酷我整条退路失效（真机日志：解析链返回空 → 放弃本轮 ARM）。 */
    resolveOnlinePlayUrl: async (track) => {
        try {
            let resolved = getPreloadedOnlineUrl(track, true);
            if (!resolved) {
                resolved = await fetchPlayUrlForPreload(String(track.id), track.mid || '',
                    platformKeyOf(track.source) || (track.mid ? 'tencent' : 'netease'),
                    track.title, intervalToSec(track.interval) || track.duration || 0, track.artist || '', track.mediaMid || '', true);
            }
            const raw = resolved?.url;
            if (!raw) return '';
            // scheduler 传入的是独立的归一化副本，随 B deck 一起交换，不改用户队列。
            track._resolvedLyricTrack = resolved.lyricTrack || null;
            return getStreamCachedAudioUrl(raw, track.id || track.title) || '';
        } catch { return ''; }
    },
    /* 运行时探测 Aria.abLoop（294 求值序在本分片之后，静态 import 会被 hoist
       提前求值 294——没必要冒险，AB 循环只在 ARM 判定里读一次状态） */
    isAbLoopActive: () => {
        try {
            const L = (typeof Aria !== 'undefined' && Aria.abLoop) || null;
            return !!(L && typeof L.state === 'function' && L.state().mode !== 'off');
        } catch { return false; }
    },
    isShuffleMode: () => {
        try { return typeof playMode !== 'undefined' && playMode === 'random'; }
        catch { return false; }
    },
    getAutomixOptions: () => {
        try {
            const cfg = appSettings && appSettings.playback && appSettings.playback.automix;
            return {
                mode: (cfg && cfg.mode) || 'smart',
                skipSameAlbum: !(cfg && cfg.skipSameAlbum === false),
            };
        } catch { return { mode: 'smart', skipSameAlbum: true }; }
    },
    getTrackVocals: (track) => _extractTrackVocals(track),
    getAudioBufferForUrl: (url) => _decodeLoopBuffer(url),
    ensureAudioGraph: (reason) => ensureAudioGraph(reason),
    onSwappedMeta: ({ plan, next }) => {
        if (!next) return;
        applyTrackMetadataAfterSwap(next.track, next.index);
        if (next.track.source || next.track.id) loadLyricsAfterAutomixSwap(next.track);
        logInfo('automix', `已交接：${next.track.title || next.index}（${(plan && plan.style) || 'mix'}，重叠 ${Math.round((plan && plan.overlapMs || 0) / 1000)}s）`);
    },
    /* 交叉进度 → 封面/背景的过渡动画（见 applyCrossfadeVisual） */
    onCrossfadeProgress: (p) => applyCrossfadeVisual(p),
});

/* A 起播 → 后台分析（automix 关闭时 notifyTrackStarted 自行短路） */
registerAudioListener('play', () => {
    try {
        if (!automixEnabled()) return;
        notifyTrackStarted(playlist[currentTrackIndex], true);
    } catch (e) { logCatch('automix', e); }
});

/* timeupdate → ARM 窗口判定（同上，关闭时一次函数调用） */
registerAudioListener('timeupdate', () => {
    try { automixOnTimeUpdate(); } catch (e) { logCatch('automix', e); }
});

void audio; /* audio 仅作求值顺序依赖：确保 20 分片（含 dualDeck init）先于本分片 */
