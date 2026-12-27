/* ============================================================
 * 135-crossfade.js — 由 src/app.js 拆分自动生成（split_app.js）
 * 来源区间: 原第 4695-5021 行 | 单元数: 9
 * 参照源 web/src/app.js 已删除（拆分完成，勿按旧行号定位）；仅改分片
 * ============================================================ */
import { intervalToSec, rankCrossSourceCandidates, searchCrossSourceCandidates, searchKugouSongs } from '../services/musicApi.js';
import { volumePercentToGain } from '../utils/volumeCurve.js';
import { markResolveRetry, platformKeyOf, resolveSourceOf } from '../services/playSource.js'; // 重试期间角标显示「重试中 n/m」+ 音源归一化
import { audio } from './20-lyrics-render.js';
import { currentTimeEl, favoritesOverlay, progressEl, searchOverlay, songArtistEl, songTitleEl, totalTimeEl, volumeBar } from './30-dom-refs.js';
import { beginTrackPlayback, getLyricOffset, updateLineTimes, updateLyricOffsetUI } from './40-playback-state.js';
import { waitForAudioReady, updatePlaybackPosition } from './65-playback-position.js';
import { handleAudioPlayError } from './70-audio-engine.js';
import { applyPreservesPitch } from './85-rate-download.js';
import { setBlurBackground, setCoverImage } from './100-cover-background.js';
import { makeSongKey, setHint, updateFavoriteBtn } from './120-search-results.js';
import { dayRecommend, selfhostEnabled } from './selfhost-runtime.js';
import { addToPlaylistOverlay, clearPendingAddToPlaylistSong, playlistsOverlay, renderAddToPlaylistList, renderPlaylistsView, setPendingAddToPlaylistSong } from './130-playlists.js';
import { loadOnlineSong } from './175-track-index-online.js';
import { getStreamCachedAudioUrl } from './180-boot-config.js';
import { logCatch, logInfo, logWarn, logError } from '../services/log.js';
import { invalidateResolvedPlayByTrack } from '../core/resolveCache.js';
import { initFadeController, fadeInVolume, fadeOutVolume } from '../core/fadeController.js';
import { sleepFadeOwnsVolume, sleepTimerSongChanged } from '../core/sleepTimer.js';
import { formatTime } from '../utils/formatters.js';

/* 音量淡入淡出本体已迁到 core/fadeController.js（core 层接管第 2 个模块，2026-09-25）。
   逻辑逐行照搬自本分片（含双向取消、setTimeout 兜底、正弦缓动与 1000ms 上限），行为不变。
   四个 rAF/timeout 句柄改由该模块独占读写，已从 globalBridge 的桥接面移除。 */
initFadeController(audio);

/* 切歌时应用音量处理：保持当前音量（仅应用淡入，目标为对数曲线后的声压值） */
function applyVolumeOnSongChange() {
            /* 睡眠淡出中：音量斜坡继续接管，否则 fadeInVolume 会把淡到一半的音量顶回满值 */
            if (sleepFadeOwnsVolume()) { sleepTimerSongChanged(); return; }
            const targetVol = volumePercentToGain(volume);
            if (volumeBar) volumeBar.style.width = volume + '%';
            fadeInVolume(targetVol, appSettings.playback.fadeDuration);
        }

/* 播放失败时自动重试（改进版：强制重新获取URL + 指数退避 + 备用源搜索切换）
   ★ failGen（2026-09-27）：调用方必须传「失败发生那一刻自己持有的 playbackGeneration」。
   此前只在安排重试时才捕获 gen——而失败回调可能迟到：A 的取链/加载超时可能在
   用户已切到 B 且 B 播放数秒后才落地，此时捕获的 retryGen 是 B 的代际，校验
   必然通过 → 重试把 B 顶掉（实测症状：「另一首歌都放出来几秒了又切回去」）。 */
function handlePlayFailure(songInfo, isFromPlaylist, failGen) {
            const isRoaming = typeof Aria !== 'undefined' && Aria.roaming && typeof Aria.roaming.isActive === 'function' && Aria.roaming.isActive();
            /* 失败发生时就已经切歌 → 本次失败属于旧歌，不得重试 */
            if (typeof failGen === 'number' && failGen !== playbackGeneration) {
                logInfo('crossfade', '播放失败回调已过期（用户已切歌），跳过重试');
                return false;
            }
            if (!appSettings.playback.retryOnFail
                || (isRoaming && songInfo && songInfo._noPlayUrl && !songInfo._fromPreload)) {
                retryCount = 0;
                if (isRoaming && typeof Aria.roaming.onTrackPlayFailed === 'function') {
                    return Boolean(Aria.roaming.onTrackPlayFailed(songInfo, failGen));
                }
                return false;
            }
            /* 一旦进入失败分支，立刻使该曲直链缓存失效，避免重试继续拿到坏链 */
            if (songInfo && songInfo.id) {
                invalidateResolvedPlayByTrack(resolveSourceOf(songInfo, currentSource), songInfo.id, songInfo.url || '');
            }
            const maxRetry = isRoaming ? 1 : appSettings.playback.retryCount;
            if (retryCount >= maxRetry) {
                retryCount = 0;
                if (isRoaming && typeof Aria.roaming.onTrackPlayFailed === 'function') {
                    return Boolean(Aria.roaming.onTrackPlayFailed(songInfo, failGen));
                }
                return false;
            }
            retryCount++;
            /* ★ 角标要说「还在重试」而不是「取链失败」：退避是 1s/2s/4s…最长 8s，
               这段窗口里挂"失败"会把用户骗去刷新页面（本轮反馈的第二个症状）。
               调用点在 markResolveFailed 之后——它刚把角标写成失败，这里立刻改回重试态。 */
            markResolveRetry(retryCount, maxRetry);
            /* 指数退避：第1次1秒，第2次2秒，第3次4秒...（漫游仅做一次快速异源急救） */
            const delay = isRoaming ? 450 : Math.min(1000 * Math.pow(2, retryCount - 1), 8000);
            /* 捕获当前代际，防止过期重试干扰新歌 */
            const retryGen = playbackGeneration;
            logInfo('crossfade', `播放失败，${delay}ms后重试 ${retryCount}/${maxRetry}`);
            setTimeout(async () => {
                /* 代际检查：如果在退避等待期间用户切了歌，取消本次重试 */
                if (retryGen !== playbackGeneration) {
                    logInfo('crossfade', '重试已取消（用户已切歌）');
                    return;
                }
                /* 关键：清除缓存的直链URL，强制重新请求API获取新链接 */
                const retrySongInfo = { ...songInfo, url: '', _fromPreload: false, _resolvedLyricTrack: null };
                /* 第1次重试：保持原音源，仅重新获取链接；漫游模式下直接切备用源 */
                const backupTrigger = isRoaming ? 1 : 2;
                if (retryCount >= backupTrigger && songInfo.id) {
                    const originalSource = resolveSourceOf(songInfo, currentSource);
                    const FALLBACK_TAIL = ['tencent', 'kugou', 'netease', 'kuwo'];
                    const chain = FALLBACK_TAIL.includes(originalSource)
                        ? [originalSource, ...FALLBACK_TAIL.filter(s => s !== originalSource)]
                        : [originalSource, ...FALLBACK_TAIL];
                    const step = isRoaming ? retryCount : (retryCount - 2);
                    const rawDur = intervalToSec(songInfo.interval) || Number(songInfo.duration) || 0;
                    const expSec = rawDur > 10000 ? Math.round(rawDur / 1000) : rawDur;
                    const wantTitle = songInfo.song || songInfo.title || songInfo.name || '';
                    const wantSinger = songInfo.singer || songInfo.artist || '';
                    const sourceNames = { tencent: 'QQ音乐', kuwo: '酷我音乐', kugou: '酷狗', netease: '网易云音乐' };
                    for (let ci = Math.min(step, chain.length - 1); ci < chain.length; ci++) {
                        const targetSource = chain[ci];
                        if (!targetSource || targetSource === originalSource) continue;
                        const sourceName = sourceNames[targetSource] || targetSource;
                        logInfo('crossfade', `切换到${sourceName}备用源，搜索: ${wantTitle} - ${wantSinger}`);
                        try {
                            let matched = [];
                            if (targetSource === 'kuwo') {
                                const { fetchKuwoSearch } = await import('../services/musicApi.js');
                                const kwList = await fetchKuwoSearch(`${wantTitle} ${wantSinger}`.trim(), 8, 1);
                                matched = rankCrossSourceCandidates(kwList, wantTitle, wantSinger, { expSec });
                            } else if (targetSource === 'kugou') {
                                const kgRes = await searchKugouSongs(`${wantTitle} ${wantSinger}`.trim());
                                const kgList = (kgRes && kgRes.success && Array.isArray(kgRes.list)) ? kgRes.list : [];
                                matched = rankCrossSourceCandidates(kgList, wantTitle, wantSinger, { expSec });
                            } else {
                                const list = await searchCrossSourceCandidates(targetSource, `${wantTitle} ${wantSinger}`.trim());
                                matched = rankCrossSourceCandidates(list, wantTitle, wantSinger, { expSec });
                            }
                            const best = matched[0];
                            if (best && (targetSource !== 'kugou' ? (best.id || best.mid) : best.hash)) {
                                if (targetSource === 'kuwo') {
                                    retrySongInfo.id = String(best.id);
                                    retrySongInfo.mid = '';
                                    retrySongInfo.mediaMid = '';
                                    retrySongInfo.hash = '';
                                } else if (targetSource === 'kugou') {
                                    retrySongInfo.id = String(best.hash);
                                    retrySongInfo.mid = '';
                                    retrySongInfo.mediaMid = '';
                                    retrySongInfo.hash = String(best.hash);
                                } else {
                                    retrySongInfo.id = String(best.id || best.mid || '');
                                    retrySongInfo.mid = best.mid || '';
                                    retrySongInfo.mediaMid = best.mediaMid || '';
                                    retrySongInfo.hash = '';
                                }
                                retrySongInfo.source = targetSource;
                                retrySongInfo.cover = best.cover || retrySongInfo.cover;
                                if (best.interval != null) retrySongInfo.interval = best.interval;
                                if (best.duration != null) retrySongInfo.duration = best.duration;
                                logInfo('crossfade', `${sourceName}备用源精确匹配成功: ${best.song} - ${best.singer} (id=${retrySongInfo.id}, mid=${retrySongInfo.mid})`);
                                break;
                            }
                            logWarn('crossfade', `${sourceName}备用源无精确匹配，跳过不误选`);
                        } catch (searchErr) {
                            logWarn('crossfade', `${sourceName}备用源搜索失败:`, searchErr);
                        }
                    }
                }
                // 备用源检索也会跨越 await；搜索期间用户已切歌就不能再接管播放。
                if (retryGen !== playbackGeneration) return;
                loadOnlineSong(retrySongInfo, isFromPlaylist, true);
            }, delay);
            return true;
        }

/* 加载播放队列中的指定曲目 */
async function loadPlaylistTrack(index, preloadOnly) {
            if (index < 0 || index >= playlist.length) return;
            currentTrackIndex = index;
            retryCount = 0;  /* 切歌时重置重试计数器，避免上一首歌的重试状态影响新歌曲 */
            const track = playlist[index];
            if (!track) return;
            const rawSrc = platformKeyOf(track.source);
            const isLocalTrack = track.isLocal === true || rawSrc === 'local';
            if (!isLocalTrack && (track.source || track.id || track.mid || track.hash) && (track.id || track.mid || track.hash)) {
                const effectiveSource = resolveSourceOf(track, track.hash ? 'kugou' : (track.mid ? 'tencent' : (currentSource || 'netease')));
                const songInfo = {
                    id: track.id || track.hash || track.mid,
                    mid: track.mid || '',
                    mediaMid: track.mediaMid || '',
                    hash: track.hash || '',
                    song: track.title || track.song || track.name,
                    singer: track.artist || track.singer,
                    album: track.album || '',
                    cover: track.cover,
                    url: track.url || '',
                    source: effectiveSource,
                    interval: track.interval,
                    duration: track.duration,
                    mvVid: track.mvVid || '',
                    mvId: track.mvId || '',
                    mvHash: track.mvHash || '',
                };
                if (!preloadOnly && effectiveSource !== 'local') currentSource = effectiveSource;
                /* ★ 预加载集成：如果预加载数据匹配当前歌曲，传递预加载的 URL 和歌词 */
                _preloadedLyricData = null;  /* 先清除，避免残留 */
                if (nextSongPreload && nextSongPreload.key === `${effectiveSource}:${track.id}`) {
                    if (nextSongPreload.url) {
                        songInfo.url = nextSongPreload.url;  /* 使用预加载的 URL，跳过网络请求 */
                        songInfo._fromPreload = true;
                        songInfo._resolvedLyricTrack = nextSongPreload.lyricTrack || null;
                        logInfo('crossfade', '[Preload] 命中预加载，使用缓存URL:', track.title);
                    }
                    if (nextSongPreload.lyricData) {
                        _preloadedLyricData = { ...nextSongPreload.lyricData, key: nextSongPreload.key };  /* 传递预加载的歌词并带 key 校验 */
                        logInfo('crossfade', '[Preload] 命中预加载，使用缓存歌词:', track.title);
                    }
                }
                await loadOnlineSong(songInfo, true, false, preloadOnly);
            } else if ((track.folder || track.elrcUrl || track.lrcUrl || track.audioUrl)
                && !preloadOnly && typeof window !== 'undefined' && typeof window.playLocalMusicSong === 'function') {
                await window.playLocalMusicSong(track, { closePanel: false });
            } else if (track.url || track.audioUrl) {
                const localUrl = track.url || track.audioUrl;
                const gen = beginTrackPlayback(track, { preloadOnly });
                /* 立即暂停，取消上一次的加载 */
                audio.pause();

                /* ★ 即时 UI 响应：标题、歌手、封面、背景立即切换，不等淡出 */
                songTitleEl.textContent = track.title || track.song || track.name;
                songArtistEl.textContent = track.artist || track.singer || '未知歌手';
                currentSongData = { title: track.title || track.song || track.name, artist: track.artist || track.singer || '未知歌手', cover: track.cover || '', source: 'local', url: track.url };
                /* ★ 最近播放：本地直链歌曲也记录 */
                if (typeof window.recordRecentPlay === 'function') window.recordRecentPlay(currentSongData);
                currentSongKey = makeSongKey(currentSongData);
                lyricOffset = getLyricOffset(currentSongKey); updateLyricOffsetUI();
                updateLineTimes();
                updateFavoriteBtn();
                if (track.cover) { setCoverImage(track.cover); setBlurBackground(track.cover); }
                /* 重置进度条 */
                totalTimeEl.textContent = '00:00';
                if (currentTimeEl) currentTimeEl.textContent = '00:00';
                if (progressEl) {
                    progressEl.style.transition = 'width 0.6s cubic-bezier(0.4, 0, 0.2, 1)';
                    progressEl.style.width = '0%';
                    setTimeout(() => { if (progressEl) progressEl.style.transition = ''; }, 700);
                }

                /* 淡出音量（与音频加载并行，不阻塞 UI） */
                const fadeCallback = () => {
                    /* 代际检查：淡出期间用户又切了歌，放弃本次操作 */
                    if (gen !== playbackGeneration) return;
                    audio.pause();
                    audio.removeAttribute('src');
                    audio.src = getStreamCachedAudioUrl(localUrl, track.mid || track.id || track.title);
                    audio.load();
                    audio.playbackRate = currentPlaybackRate;
                    applyPreservesPitch(preservesPitch);
                    /* ★ 播放收尾复用 95 的共享实现（waitForAudioReady→play→收尾任务），
                       失败时带 handlePlayFailure 兜底重试（本地直链专用） */
                    if (typeof window._playLocalTrackOnReady === 'function') {
                        window._playLocalTrackOnReady(gen, {
                            onPlayFail: () => {
                                if (!handlePlayFailure({ id: '', url: localUrl, song: track.title, singer: track.artist, cover: track.cover }, false, gen)) {
                                    audio.play().then(() => {
                                        if (gen !== playbackGeneration) return;
                                        applyVolumeOnSongChange();
                                    }).catch(() => handleAudioPlayError());
                                }
                            }
                        });
                    } else {
                        /* 兜底：共享函数未就绪时维持原内联实现（不应发生） */
                        const readyPromise = waitForAudioReady();
                        readyPromise.then(() => {
                            if (gen !== playbackGeneration) return;  /* 已过期 */
audio.play().then(() => {
if (gen !== playbackGeneration) return;
retryCount = 0;
applyVolumeOnSongChange();
if (typeof triggerPostLoadTasks === 'function') triggerPostLoadTasks({ gen: gen, stagger: true });
}).catch(() => {
if (gen !== playbackGeneration) return;
handleAudioPlayError();
                            if (!handlePlayFailure({ id: '', url: localUrl, song: track.title, singer: track.artist, cover: track.cover }, false, gen)) {
                                audio.play().then(() => {
                                    if (gen !== playbackGeneration) return;
                                    applyVolumeOnSongChange();
                                }).catch(() => handleAudioPlayError());
                            }
                        });
                        }).catch(() => {
                            if (gen !== playbackGeneration) return;
                            handleAudioPlayError();
                            logError('crossfade', '音频加载超时');
                        });
                    }
                };

                /* 如果启用了淡入淡出，先淡出再加载；否则直接加载 */
                if (appSettings.playback.fadeInOut) {
                    fadeOutVolume(appSettings.playback.fadeDuration, fadeCallback);
                } else {
                    fadeCallback();
                }
            }
        }

/* ========== Automix swap 后的元数据同步（Automix Phase 2）==========
   角色顶替 → dualDeck.swapRoles 后由 app/96-automix 调用：B 已经在播，
   不能走 loadPlaylistTrack（它会重设 audio.src 把 B 打断）。这里只做
   「切歌的 UI/元数据半边」——与本地直链分支（上方 loadPlaylistTrack 的
   即时 UI 段）同口径，但**进度/时长按 B 的当前值对齐、不归零**：B 从
   introOffset 起播，早已推进了几秒。 */

/**
 * swap 后的「时间半边」对齐。三件事：
 *  ① 立刻用活跃元素（= B）的真实 currentTime 刷一次进度条与时间文本——不等
 *     下一个 timeupdate。timeupdate 最低 ~4Hz，那是个最长 250ms 的空窗，表现
 *     为「歌已经切了但进度条还停在上一首的位置」。
 *  ② duration 未就绪时不写坏值，挂一次性探针等它到再补。B 的 loadedmetadata
 *     发生在 ARM 预载期（那时 B 还不是活跃元素，常驻监听挂在 A 上收不到），
 *     没有别的时机能补。在线流没有 Content-Length 时 duration 甚至是 Infinity。
 *  ③ 歌词高亮行归位（与正常切歌路径同口径），避免残留上一首的高亮。
 */
function syncAfterSwapTimeline() {
    currentTime = audio.currentTime * 1000;
    updatePlaybackPosition();
    activeLineIndex = -1;
    applySwapDuration();
}

/** 把活跃元素的 duration 写到总时长；未就绪则等 loadedmetadata/durationchange 补。
 *  ★ 单位：formatTime 收**毫秒**。这里曾写成 formatTime(audio.duration)（秒），
 *  导致 209 秒的歌被算成 0 秒、总时长恒显示 00:00——全库仅此一处误用。 */
function applySwapDuration(retries = 0) {
    const dur = audio.duration;
    if (Number.isFinite(dur) && dur > 0) {
        if (totalTimeEl) totalTimeEl.textContent = formatTime(dur * 1000);
        return;
    }
    if (retries >= 5) return;   /* 真·无限流（无 Content-Length）：放弃，后续 timeupdate 会自然修正当前时间 */
    const once = () => {
        audio.removeEventListener('loadedmetadata', once);
        audio.removeEventListener('durationchange', once);
        applySwapDuration(retries + 1);
    };
    audio.addEventListener('loadedmetadata', once);
    audio.addEventListener('durationchange', once);
}

function applyTrackMetadataAfterSwap(track, index) {
    try {
        beginTrackPlayback(track, { timeMs: audio.currentTime * 1000 });
        currentTrackIndex = index;
        songTitleEl.textContent = track.title || track.song || track.name;
        songArtistEl.textContent = track.artist || track.singer || '未知歌手';
        currentSongData = {
            title: track.title || track.song || track.name,
            artist: track.artist || track.singer || '未知歌手',
            album: track.album || track.albumName || track.albumname || '',
            cover: track.cover || '',
            source: track.source || 'local',
            url: track.url,
            id: track.id,
            mid: track.mid,
            hash: track.hash,
            duration: track.duration,
            interval: track.interval,
        };
        if (typeof window.recordRecentPlay === 'function') window.recordRecentPlay(currentSongData);
        currentSongKey = makeSongKey(currentSongData);
        lyricOffset = getLyricOffset(currentSongKey); updateLyricOffsetUI();
        updateLineTimes();
        updateFavoriteBtn();
        if (track.cover) { setCoverImage(track.cover); setBlurBackground(track.cover); }
        syncAfterSwapTimeline();
        /* duration 就绪后渲染高潮标记（与 loadedmetadata 常驻监听同口径） */
        if (typeof renderChorusMarkers === 'function') renderChorusMarkers();
    } catch (e) { logWarn('crossfade', 'swap 后元数据同步失败:', e); }
}

/* 打开/关闭歌单弹窗（与搜索弹窗一致的弹出动画） */
function openPlaylists() {
searchOverlay.classList.remove('visible');
favoritesOverlay.classList.remove('visible');
addToPlaylistOverlay.classList.remove('visible');
playlistsOverlay.classList.add('visible');
/* ★ 直接进入「我的歌单」列表（用户明确要求：不想先落到日推聚合、再点一次
   「我的歌单」才进去）。日推聚合视图并未移除，仍可从榜单弹窗的「每日推荐」
   按钮（#openDailyBtn）进入。 */
renderPlaylistsView();
}

function closePlaylists() {
            playlistsOverlay.classList.remove('visible');
        }

/* 打开/关闭添加到歌单弹窗（支持传入显式 targetSong，避免污染全局 currentSongData；Hub 模式下保持底层页面不退回舞台） */
function openAddToPlaylist(targetSong = null, targetKey = '') {
if (targetSong && typeof targetSong === 'object') {
    setPendingAddToPlaylistSong(targetSong, targetKey || makeSongKey(targetSong));
} else {
    clearPendingAddToPlaylistSong();
    if (!currentSongData) return;
}
if (typeof document === 'undefined' || !document.body.classList.contains('aria-hub-open')) {
    searchOverlay.classList.remove('visible');
    favoritesOverlay.classList.remove('visible');
    playlistsOverlay.classList.remove('visible');
}
addToPlaylistOverlay.classList.add('visible');
renderAddToPlaylistList();
}

/* ============================================================
 * 队尾自动续推：队列剩 ≤3 首（且 245 的「续推」开关开启）时，
 * 自动拉每日推荐追加到队尾——歌单/榜单播完不中断，类似 上游参考项目 队列近末续流。
 * 去重（source:id）+ 150s 防抖，纯静默失败。
 * ============================================================ */
let _refillDebounceAt = 0;
function _pickRefillSource() {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('selfhost_prefs') : null;
    const prefs = raw ? JSON.parse(raw) : null;
    const preferred = prefs && typeof prefs.dailySource === 'string' ? prefs.dailySource : '';
    if (preferred && selfhostEnabled(preferred)) return preferred;
  } catch (e) { logCatch('crossfade', e); }
  for (const s of ['netease', 'kugou', 'qq']) {
    try { if (selfhostEnabled(s)) return s; } catch (e) { logCatch('crossfade', e); }
  }
  return '';
}

async function maybeQueueRefill() {
  try {
    if (typeof Aria !== 'undefined' && Aria.roaming && typeof Aria.roaming.isActive === 'function' && Aria.roaming.isActive()) {
      if (typeof Aria.roaming.onQueueWatermark === 'function') Aria.roaming.onQueueWatermark();
      return;
    }
    if (!globalThis.__autoRefill) return;
    const pl = globalThis.playlist;
    if (!Array.isArray(pl) || pl.length <= 2) return;
    const idx = (typeof globalThis.currentTrackIndex === 'number' && globalThis.currentTrackIndex >= 0) ? globalThis.currentTrackIndex : 0;
    if (pl.length - idx > 3) return;                       /* 队列还够，不扰民 */
    const now = Date.now();
    if (_refillDebounceAt && now - _refillDebounceAt < 150000) return;
    const refillSrc = _pickRefillSource();
    if (!refillSrc) return;
    _refillDebounceAt = now;
    const res = await dayRecommend(refillSrc);
    const list = (res && res.list) || [];
    if (!list.length) return;
    let added = 0;
    list.forEach(s => {
      const src = s.source || refillSrc;
      const id = String(s.id != null ? s.id : (s.hash || s.mid || ''));
      if (!id) return;
      const en = {
        url: null, title: s.name || s.song || s.title || '', artist: s.singer || s.artist || '',
        cover: s.cover || '', source: src, id
      };
      if (s.mid) en.mid = String(s.mid);
      if (s.hash) en.hash = String(s.hash);
      if (s.interval != null) en.interval = s.interval;
      if (s.duration != null) en.duration = s.duration;
      const k = `${src}:${id}`;
      if (!pl.some(p => `${(p.source || '')}:${(p.id || '')}` === k)) { pl.push(en); added++; }
    });
    if (added > 0 && typeof setHint === 'function') setHint(`已自动续推 ${added} 首（每日推荐）`);
  } catch (e) { logCatch('crossfade', e); }
}
Aria.__maybeQueueRefill = maybeQueueRefill;

export { applyTrackMetadataAfterSwap, applyVolumeOnSongChange, closePlaylists, handlePlayFailure, loadPlaylistTrack, openAddToPlaylist, openPlaylists };
