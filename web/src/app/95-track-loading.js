/* ============================================================
 * 95-track-loading.js — 由 src/app.js 拆分自动生成（split_app.js）
 * 来源区间: 原第 2478-2616 行 | 单元数: 6
 * 参照源 web/src/app.js 已删除（拆分完成，勿按旧行号定位）；仅改分片
 * ============================================================ */
import { audio } from './20-lyrics-render.js';
import { loadMusicBtn, musicFileInput, songArtistEl, songTitleEl } from './30-dom-refs.js';
import { getLyricOffset, updateLineTimes, updateLyricOffsetUI } from './40-playback-state.js';
import { waitForAudioReady } from './65-playback-position.js';
import { handleAudioPlayError } from './70-audio-engine.js';
import { applyPreservesPitch } from './85-rate-download.js';
import { makeSongKey, updateFavoriteBtn } from './120-search-results.js';
import { applyVolumeOnSongChange, loadPlaylistTrack } from './135-crossfade.js';
import { fetchAndPlayRandomSong } from './155-random-toast-match.js';
import { getStreamCachedAudioUrl } from './180-boot-config.js';
import { computeNextQueueDecision, normalizeQueueTrack } from '../core/playlistQueue.js';
import { logInfo, logWarn, logError, logCatch } from '../services/log.js';

/* ========== 歌曲开播后的统一收尾任务 ========== */
/* ★ 消除 95/135/130/125/180/175 六处重复的「AI 分析 + 高潮检测」触发块：
   队尾续推（可选）+ AI 智能分析 + 高潮检测。
   opts.gen      数字时，AI/高潮触发前校验 gen === playbackGeneration（防止切歌后迟到触发）
   opts.stagger  真时错峰 5s/6s 触发（在线资源防起步 1–2s 高开销窗口卡顿）
   opts.refill   假时跳过队尾续推（本地文件/收藏直播场景保持原行为：不自动追加日推） */
const _postLoadTasks = (opts) => {
    const o = opts || {};
    const isCurrent = () => (o.gen === null || o.gen === undefined || o.gen === playbackGeneration);
    if (o.refill !== false && typeof Aria.__maybeQueueRefill === 'function') Aria.__maybeQueueRefill();
    if (o.stagger) {
        if (typeof triggerAiAnalysisIfNeeded === 'function') {
            setTimeout(() => { if (isCurrent()) triggerAiAnalysisIfNeeded(); }, 5000);
        }
        if (typeof detectChorus === 'function') {
            const chorusSrc = audio.currentSrc || audio.src;  /* 提前取快照，避免切换后 src 变化 */
            /* 1.6s 轻错峰：足够避开起播首帧，又让自建官方副歌接口与 MV 导出秒级拿到高潮区间 */
            setTimeout(() => { if (isCurrent()) detectChorus(chorusSrc || audio.currentSrc || audio.src); }, 1600);
        }
    } else {
        if (typeof triggerAiAnalysisIfNeeded === 'function') triggerAiAnalysisIfNeeded();
        if (typeof detectChorus === 'function') detectChorus(audio.currentSrc || audio.src);
    }
};
globalThis.triggerPostLoadTasks = _postLoadTasks;

/* ========== 切歌时统一取消进行中的 AI 分析（2026-09-27）==========
   ★ 此前只有 175 的 loadOnlineSong 内联了取消逻辑，95 loadTrack（本地）/
   135 loadPlaylistTrack（本地直链）两条切歌路径不取消——用户切走后旧歌的
   AI 分析继续跑，必须手动停止。所有切歌入口（gen++ 处）统一调本函数。
   操作对象是 201-settings-ai 那套裸全局分析（isAiAnalyzing/currentAiAbortController，
   与 175 原内联实现同一目标）；abort 的 catch 分支自己会复位标志与 UI。 */
globalThis.cancelAiAnalysis = function () {
    try {
        if (typeof isAiAnalyzing !== 'undefined' && isAiAnalyzing
            && typeof currentAiAbortController !== 'undefined' && currentAiAbortController) {
            currentAiAbortController._manualCancel = true;   /* 标记取消语义，防旧请求的 catch 走重试/报错提示 */
            currentAiAbortController.abort();
            currentAiAbortController = null;
            isAiAnalyzing = false;
        }
    } catch (e) { logCatch('trackLoading', e); }
};

/* ========== 本地直链歌曲播放收尾（loadTrack 与 loadPlaylistTrack 本地分支共用）==========
   ★ 合并两处镜像分支：waitForAudioReady → play → 成功收尾（retryCount 复位 / 音量 /
   triggerPostLoadTasks 错峰任务）；失败走 handleAudioPlayError + 可选 opts.onPlayFail 重试。
   track 仅用于失败重试场景的歌曲信息，成功路径不使用（各调用方负责 UI/封面/data 更新）。*/
function _playLocalTrackOnReady(gen, opts) {
    const readyPromise = waitForAudioReady();
    readyPromise.then(() => {
        if (gen !== playbackGeneration) return;  /* 已过期 */
audio.play().then(() => {
if (gen !== playbackGeneration) return;
retryCount = 0;
applyVolumeOnSongChange();
/* 队尾续推 + AI 智能分析 + 高潮检测（默认错峰；opts.refill=false 不续推，opts.stagger=false 立即触发） */
if (typeof triggerPostLoadTasks === 'function') {
triggerPostLoadTasks({
gen: gen,
refill: (opts && opts.refill === false) ? false : undefined,
stagger: (opts && opts.stagger === false) ? false : true
});
}
}).catch((e) => {
if (gen !== playbackGeneration) return;
if (e != null) logError('trackLoading', '播放失败:', e);
handleAudioPlayError();
if (opts && typeof opts.onPlayFail === 'function') opts.onPlayFail();
});
            }).catch(() => {
                if (gen !== playbackGeneration) return;
                handleAudioPlayError();
                logError('trackLoading', '音频加载超时');
                if (opts && typeof opts.onTimeout === 'function') opts.onTimeout();
            });
        }
/* ★ 供 135-crossfade 的 loadPlaylistTrack 本地分支复用（不新增模块依赖边，
   与 triggerPostLoadTasks 相同的裸全局暴露模式） */
globalThis._playLocalTrackOnReady = _playLocalTrackOnReady;

function loadTrack(index) {
            if (playlist.length === 0) return;
            currentTrackIndex = ((index % playlist.length) + playlist.length) % playlist.length;
            retryCount = 0;  /* 切歌时重置重试计数器 */
            const track = playlist[currentTrackIndex];
            if (track && (track.folder || track.elrcUrl || track.lrcUrl || track.audioUrl)
                && typeof window !== 'undefined' && typeof window.playLocalMusicSong === 'function') {
                window.playLocalMusicSong(track, { closePanel: false });
                return;
            }
            /* 代际计数器递增，使上一次的异步回调过期 */
            const gen = ++playbackGeneration;
            /* ★ 本地路径同样取消进行中的 AI 分析（此前只有在线路径取消，2026-09-27） */
            if (typeof cancelAiAnalysis === 'function') cancelAiAnalysis();
            /* 先暂停并重置 audio，避免上一首歌的 readyState 干扰 */
            audio.pause();
            audio.removeAttribute('src');
            audio.src = getStreamCachedAudioUrl(track.url, track.mid || track.id || track.title);
            audio.load();
            audio.playbackRate = currentPlaybackRate;
            applyPreservesPitch(preservesPitch);
            songTitleEl.textContent = track.title || track.song || track.name;
            songArtistEl.textContent = track.artist || track.singer || '未知歌手';
            /* 更新当前歌曲信息与收藏按钮状态（本地文件） */
            currentSongData = {
                title: track.title || track.song || track.name,
                artist: track.artist || track.singer || '未知歌手',
                cover: track.cover || '',
                source: 'local',
                id: '',
                url: track.url
            };
            currentSongKey = makeSongKey(currentSongData);
            lyricOffset = getLyricOffset(currentSongKey); updateLyricOffsetUI();
            updateLineTimes();  /* ★ 切歌后更新时间标签 */
            updateFavoriteBtn();
            /* 等待音频就绪后再播放（本地文件保持原行为：不做失败重试） */
            _playLocalTrackOnReady(gen, {});
        }

/* ========== 上一曲 / 下一曲（合并镜像分支）==========
   nextTrack / prevTrack 唯一差异是步进方向，合并为 _stepTrack(delta)：
   `delta = +1`（下一曲）/ `-1`（上一曲）。播放模式语义完全保留。

   ★ computeStepTrack（Automix Phase 2 抽取）：「下一首是谁、用什么加载器」
   的纯决策部分单独导出——automix scheduler 用它取「决策后的下一首」做预载
   与交叉分析，不触发任何副作用（currentTrackIndex 突变仍留在 _stepTrack）。 */
function computeStepTrack(delta, opts) {
    return computeNextQueueDecision({
        playlist,
        currentIndex: currentTrackIndex,
        playMode,
        delta,
        reason: (opts && opts.reason) || 'auto',
        autoPlayNext: !(appSettings && appSettings.playback && appSettings.playback.autoPlayNext === false),
    });
}

function _stepTrack(delta, opts) {
    const o = opts || { reason: 'manual' };
    try {
        if (typeof Aria !== 'undefined' && Aria.roaming && typeof Aria.roaming.onBeforeTrackStep === 'function') {
            Aria.roaming.onBeforeTrackStep(delta, o);
        }
        if (typeof Aria !== 'undefined' && Aria.roaming && typeof Aria.roaming.isActive === 'function' && Aria.roaming.isActive()) {
            if (delta > 0 && (currentTrackIndex >= playlist.length - 1 || playlist.length === 0)) {
                if (typeof Aria.roaming.advancePastTail === 'function') {
                    Aria.roaming.advancePastTail();
                    return true;
                }
            }
            if (delta < 0 && currentTrackIndex <= 0) {
                return false;
            }
        }
    } catch (e) { logCatch('trackLoading', e); }
    const next = computeStepTrack(delta, o);
    if (next.kind === 'stop') {
        return false;
    }
    if (next.kind === 'random-api') {
        /* 没有播放队列时，从随机API获取一首 */
        fetchAndPlayRandomSong();
        return true;
    }
    /* 单曲循环或单曲队列手动切歌：重新播放当前歌曲 */
    if (next.kind === 'loop-replay' || next.kind === 'replay-current') {
        if (next.track && (next.track.folder || next.track.elrcUrl || next.track.lrcUrl || next.track.audioUrl)
            && typeof window !== 'undefined' && typeof window.playLocalMusicSong === 'function') {
            window.playLocalMusicSong(next.track, { closePanel: false });
        } else {
            loadPlaylistTrack(next.index);
        }
        return true;
    }
    currentTrackIndex = next.index;
    if (next.kind === 'online') {
        loadPlaylistTrack(next.index);
    } else if (next.track && (next.track.folder || next.track.elrcUrl || next.track.lrcUrl || next.track.audioUrl)
        && typeof window !== 'undefined' && typeof window.playLocalMusicSong === 'function') {
        window.playLocalMusicSong(next.track, { closePanel: false });
    } else {
        loadTrack(next.index);
    }
    return true;
}

function nextTrack() {
            _stepTrack(1, { reason: 'manual' });
        }

function prevTrack() {
            _stepTrack(-1, { reason: 'manual' });
        }

/* ========== 文件加载 ========== */
loadMusicBtn?.addEventListener('click', () => {
            musicFileInput.click();
        });

/* 存储已创建的 blob URL 以便释放 */
const blobUrls = new Set();

musicFileInput?.addEventListener('change', (e) => {
            const files = Array.from(e.target.files);
            if (files.length === 0) return;
            /* 释放旧的 blob URL */
            blobUrls.forEach(url => URL.revokeObjectURL(url));
            blobUrls.clear();
            /* 创建新的 blob URL */
            playlist = files.map(f => {
                const url = URL.createObjectURL(f);
                blobUrls.add(url);
                return normalizeQueueTrack({
                    url: url,
                    title: f.name.replace(/\.[^/.]+$/, ''),
                    artist: '本地文件',
                    source: 'local',
                    isLocal: true
                }, 'local');
            });
            loadTrack(0);
        });

export { blobUrls, loadTrack, nextTrack, prevTrack, _playLocalTrackOnReady, computeStepTrack };
