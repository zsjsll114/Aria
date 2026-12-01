/* ============================================================
 * 175-track-index-online.js — 由 src/app.js 拆分自动生成（split_app.js）
 * 来源区间: 原第 7454-8207 行 | 单元数: 9
 * 参照源 web/src/app.js 已删除（拆分完成，勿按旧行号定位）；仅改分片
 * ============================================================ */
import { API_BASE } from '../config/constants.js';
import { playerConfig } from '../config/defaults.js';
import { getCoverLayers } from '../infrastructure/dom.js';
import { detectAndParseLyrics, mergeLyrics } from '../parsers/lyricMerger.js';
import { checkAudioUrlPlayable, fetchAggSameSongUrl, fetchKugouLyric, fetchKuwoPic, fetchKuwoSearch, fetchKuwoUrl, fetchLyricWithFallback, fetchQQSongMid, fetchSameSongUrlFrom, getKugouPlayInfo, getKuwoPlayInfo, intervalToSec, qqResolveInfo, qqResolveUrl, rankCrossSourceCandidates } from '../services/musicApi.js';
import { getCachedResolvedPlay, invalidateResolvedPlayByTrack, isProviderInCooldown, makeResolveCacheKey, recordProviderFailure, recordProviderSuccess, setCachedResolvedPlay } from '../core/resolveCache.js';
import { selfhostQQPlayUrl, selfhostNeteasePlayUrl } from './selfhost-runtime.js';
import { volumePercentToGain } from '../utils/volumeCurve.js';
import { audio, renderLyrics } from './20-lyrics-render.js';
import { currentTimeEl, progressEl, searchResultsEl, songArtistEl, songTitleEl, totalTimeEl, volumeBar } from './30-dom-refs.js';
import { getLyricOffset, initLyricOffsetControl, updateLineTimes, updateLyricOffsetUI } from './40-playback-state.js';
import { handleAudioPlayError } from './70-audio-engine.js';
import { applyPreservesPitch } from './85-rate-download.js';
import { resetMobileLyricPreview, updateMobileLyricPreview } from './60-mobile-dual-page.js';
import { cleanupEqAudioGraph, eqGraphBuiltOnce, initEqAudioGraph, wantsAudioGraph } from './90-eq.js';
import { initLyricsInteractions, setBlurBackground, setCoverImage } from './100-cover-background.js';
import { getFavorites, makeSongKey, setHint, updateFavoriteBtn } from './120-search-results.js';
import { getPlaylists } from './130-playlists.js';
import { applyVolumeOnSongChange, handlePlayFailure } from './135-crossfade.js';
import { fadeOutVolume } from '../core/fadeController.js';
import { getStreamCachedAudioUrl } from './180-boot-config.js';
import { chorusCacheGet } from '../services/aiCache.js'; // 高潮检测缓存读取（预加载链：无依赖环，175→services 单向）
import { beginResolveTrace, clearResolveTrace, markResolveFailed, platformKeyOf, recordResolveHit, resolveSourceOf } from '../services/playSource.js'; // 取链透明化（todos #15）
import { fetchExtraSourceLyric, isExtraSource, resolveExtraSource } from '../services/extraSourcesApi.js';
import { conceal } from '../utils/motion.js'; // 退场后再卸载（utils→services/log 单向，无分片环）
import { artistOf, titleOf } from '../services/lyricIndex.js'; // title/song/name 字段归一（该模块零 import，无环）
import { buildSingleTrackQueue, insertNextAndPlay, normalizeQueueTrack } from '../core/playlistQueue.js';
import { logWarn, logInfo, logError, logCatch } from '../services/log.js';
/* { key, url, lyricData, chorusSegments, aiTheme, trackIndex } */
globalThis.preloadAbortFlag = { aborted: false };

/* 传给 loadOnlineSong 的预加载歌词 */
/* 计算下一首播放索引（不实际切歌） */
function getNextTrackIndex() {
            if (playlist.length === 0) return -1;
            if (typeof Aria !== 'undefined' && Aria.roaming && typeof Aria.roaming.isActive === 'function' && Aria.roaming.isActive()) {
                return currentTrackIndex < playlist.length - 1 ? currentTrackIndex + 1 : -1;
            }
            if (playMode === 'loop') return currentTrackIndex;
            if (playlist.length === 1) return -1;
            if (playMode === 'random') {
                let idx;
                do {
                    idx = Math.floor(Math.random() * playlist.length);
                } while (idx === currentTrackIndex);
                return idx;
            }
            return (currentTrackIndex + 1) % playlist.length;
        }

/* ★ 判断歌词对象是否包含实际歌词内容（用于首曲歌词自愈：空对象则重试） */
function _hasLyricContent(d) {
    if (!d) return false;
    if (Array.isArray(d.parsedList) && d.parsedList.length > 0) return true;
    if (Array.isArray(d.lrcList) && d.lrcList.length > 0) return true;
    return !!(d.lrc || d.lrclist || d.krc || d.yrc || d.originalList || d.originalLyrics);
}

/* 为预加载获取播放URL（复用 loadOnlineSong 的URL获取逻辑，但不触碰 audio 元素）
   ★ durSec 传入真实时长让解析池防试听校验生效，避免预加载到 30~60s 试听片段 */

/* ============ 跨源回退链共享工具 ============
   历史缺陷：fetchPlayUrlForPreload 与 loadOnlineSong 各自复制了一份「QQ→酷狗→网易→酷我」
   回退链（音质阶梯 / 同名跨源 / 酷我搜索兜底），
   修 bug 只改一处即造成两链路不一致（例如空数据重试只存在于主链）。
   现统一收敛到此，两处调用仅保留各自差异：verbose(主链打日志) / retryEmpty(空数据重试)。
   行为逐字等价：非标记差异一律按「主链行为」为准。
   probe 参数用于单测注入（默认走 checkAudioUrlPlayable 探测），生产调用不传。
   ★ 2026-09-29 用户裁定：ygking.top 已死（5 音质连续 Failed to fetch，每次白等 ~3s），
   从 QQ 链路整体移除；公网兜底只留 vkeys（/tencent 元数据链 + 播放性探测）。 */

/* QQ：取 mid 与预取链接（/tencent?id= 服务端接口） */
async function _fetchQQMeta(songId, { verbose = false } = {}) {
    try {
        const urlJson = await fetch(`${API_BASE}/tencent?id=${songId}`).then(r => r.json());
        return {
            mid: (urlJson.code === 200 && urlJson.data && urlJson.data.mid) ? urlJson.data.mid : null,
            url: (urlJson.code === 200 && urlJson.data && urlJson.data.url) ? urlJson.data.url : null
        };
    } catch (e) {
        if (verbose) logWarn('trackIndexOnline', '获取 QQ 音乐 mid 失败:', e);
        return { mid: null, url: null };
    }
}

/* byfuns 音质阶梯：网易云公网兜底，串行试错，返回 {url, level} 或 null */
async function _tryByfunsLevels(id, orderedLevels, {
    songId, songName = '', expSec = 0, verbose = false,
    fetchImpl = fetch, probe = null
} = {}) {
    /* 测试注入自定义 fetchImpl 时不受全局冷却态干扰 */
    const useCooldown = fetchImpl === fetch;
    if (useCooldown && isProviderInCooldown('byfuns')) {
        if (verbose) logInfo('trackIndexOnline', '[Netease] byfuns 处于冷却期，跳过并直落外链/跨源');
        return null;
    }
    const ping = probe || ((url, sid, _ref, sec) => checkAudioUrlPlayable(url, sid, _ref, sec));
    for (const level of orderedLevels) {
        const controller = new AbortController();
        /* ★ 3.5s 超时（2026-09-22）：byfuns 公网上游经常整体失联，8s×5 档拖死播放链 */
        const timeout = setTimeout(() => controller.abort(), 3500);
        try {
            const resp = await fetchImpl(`https://api.byfuns.top/1/?id=${id}&level=${level}`, { signal: controller.signal });
            if (typeof resp.status === 'number' && (resp.status === 429 || resp.status >= 500)) {
                if (useCooldown && recordProviderFailure('byfuns', `HTTP ${resp.status}`)) break;
                continue;
            }
            const text = await resp.text();
            if (useCooldown) recordProviderSuccess('byfuns');
            /* byfuns API 返回纯文本直链（非 JSON），需校验是有效URL */
            if (text && text.startsWith('http')) {
                const u = text.trim();
                /* VIP 歌 byfuns 常给 30s 试听链，探测整曲时长后不合格则换下一音质/跨源 */
                if (await ping(u, songId, '', expSec)) {
                    return { url: u, level };
                }
                if (verbose) logWarn('trackIndexOnline', `byfuns API ${level} 为试听/不可播，换下一音质`);
            }
        } catch (e) {
            if (useCooldown && recordProviderFailure('byfuns', (e && e.message) || 'network')) {
                if (verbose) logWarn('trackIndexOnline', 'byfuns 连续网络异常，触发短暂冷却');
                break;
            }
            if (verbose) logWarn('trackIndexOnline', `byfuns API ${level} 获取失败:`, e.message);
        } finally {
            clearTimeout(timeout);
        }
    }
    return null;
}

/* 网易云：自建 /song/url/v1 直链优先（本机秒回），失败返回 null */
async function _tryNeteaseSelfhost(id, level, { songName = '', songId = '', expSec = 0, verifyWithProbe = false } = {}) {
    const ctl = new AbortController();
    const tid = setTimeout(() => ctl.abort(), 8000);
    try {
        const url = await selfhostNeteasePlayUrl(id, level, ctl.signal, { expSec });
        if (!url) return null;
        /* ★ JSON 已带 freeTrialInfo 与 time 时长校验；首放直接秒出，仅在 _isRetry 重试时再发服务器探测 */
        if (verifyWithProbe && expSec && !(await checkAudioUrlPlayable(url, songId, 'https://music.163.com/', expSec))) {
            logWarn('trackIndexOnline', `[Netease] 自建直链为试听/不可播（期望约 ${Math.round(expSec)}s），走公网阶梯: ${songName || songId || id}`);
            return null;
        }
        logInfo('trackIndexOnline', '[Netease] 自建 song/url/v1 直链命中:', songName || songId || id);
        return url;
    } catch (e) {
        return null;
    } finally {
        clearTimeout(tid);
    }
}

const KUWO_DIRECT_CHANNELS = {
    kuwo: 'kuwo',
    selfhostQQ: 'selfhostQQ',
    qqResolve: 'qqResolve',
    vkeysPrefetch: 'vkeysPrefetch',
};
const KUWO_FALLBACK_CHANNELS = {
    kuwo: 'crossKuwo',
    selfhostQQ: 'selfhostQQ',
    qqResolve: 'qqResolve',
    vkeysPrefetch: 'vkeysPrefetch',
};
function _crossNeteaseChannelOf(hit) {
    return (hit && hit.provider === 'selfhostNetease') ? 'selfhostNetease' : 'crossNetease';
}
function _crossQQChannelOf(hit) {
    const p = hit && hit.provider;
    if (p === 'selfhostQQ' || p === 'qqResolve' || p === 'vkeysPrefetch') return p;
    return 'qqResolve';
}
function _expectedDurationSec(songInfo) {
    const fromInterval = intervalToSec(songInfo && songInfo.interval);
    if (fromInterval > 0) return fromInterval;
    const dur = Number(songInfo && songInfo.duration) || 0;
    if (dur <= 0) return 0;
    return dur > 10000 ? Math.round(dur / 1000) : dur;
}
function _crossKuwoChannelOf(hit, direct = false) {
    const p = (hit && hit.provider) || 'kuwo';
    const tbl = direct ? KUWO_DIRECT_CHANNELS : KUWO_FALLBACK_CHANNELS;
    return tbl[p] || (direct ? 'kuwo' : 'crossKuwo');
}

/* 跨源同名歌：酷狗 / 网易云 → 返回 {url, cover, provider} 或 null */
async function _resolveSameSong(platform, songName, singer, { songId, expSec = 0, verbose = false } = {}) {
    try {
        const same = await fetchSameSongUrlFrom(platform, songName, singer || '', { expSec });
        if (same && same.url) {
            if (await checkAudioUrlPlayable(same.url, songId, '', expSec)) {
                return { url: same.url, cover: same.cover || '', provider: same.provider || '' };
            }
            if (verbose) logWarn('trackIndexOnline', `[跨源] ${platform} 同名歌链接探测不可播，继续下一源`);
        }
    } catch (e) { /* 静默，继续下一源 */ }
    return null;
}

/* 兜底尾部：酷我同名歌（严格歌名+歌手+时长过滤，依次尝试前2个可信候选）→ 返回 {url, cover, provider} 或 null */
async function _resolveKuwoByName(songName, singer, { songId, expSec = 0, verbose = false } = {}) {
    try {
        const query = [songName, singer].filter(Boolean).join(' ').trim();
        const kwList = await fetchKuwoSearch(query, 8, 1);
        const matched = rankCrossSourceCandidates(kwList, songName, singer || '', { expSec });
        for (const kwBest of matched.slice(0, 2)) {
            if (!kwBest || !kwBest.id) continue;
            const kwInfo = await getKuwoPlayInfo(String(kwBest.id), songName, singer || '');
            if (kwInfo && kwInfo.url && await checkAudioUrlPlayable(kwInfo.url, songId, '', expSec)) {
                return { url: kwInfo.url, cover: kwInfo.cover || '', provider: kwInfo.provider || 'kuwo' };
            }
            if (verbose) logWarn('trackIndexOnline', `[跨源] 酷我候选 ${kwBest.song} - ${kwBest.singer} 不可播，尝试下一匹配`);
        }
    } catch (e) { /* 酷我兜底失败，放弃 */ }
    return null;
}

function _qualityKeyForSource(source) {
    const s = platformKeyOf(source) || String(source || '').toLowerCase();
    const q = (typeof appSettings !== 'undefined' && appSettings && appSettings.quality) || {};
    if (s === 'tencent') return String(q.qqPlayback || '320').toLowerCase();
    if (s === 'netease') return String(q.neteasePlayback || 'exhigh').toLowerCase();
    if (s === 'kugou') return String(q.kugouPlayback || '320').toLowerCase();
    if (s === 'kuwo') return String(q.kuwoPlayback || '320').toLowerCase();
    if (isExtraSource(s)) return String(q.extraPlayback || 'lossless').toLowerCase();
    return 'default';
}

/* ★ 异步歌词管线：与 audio.src / audio.play() 完全解耦，首曲退避重试、空行跨源重取、
   双语翻译补齐均在后台完成，代际不一致立即中止，绝不卡死出声时间 */
async function _applySongLyricsAsync({ songInfo, effSource, lyricPromise, gen, isRetry = false, preloadOnly = false }) {
    try {
        let lyricJson = await lyricPromise;
        if (gen !== playbackGeneration) return;

        /* ★ 首曲歌词自愈：冷启动时外网歌词接口往往慢/超时（无预加载、无服务器热缓存），
           首杯请求常返回空对象导致「第一首歌没有歌词」。此处若为空则等待后重试（最多 2 次，
           指数退避 1.2s/3s），最大限度消除启动初期歌词空窗。新增本机/自建扩展源不回退公网。 */
        if (lyricJson && !_hasLyricContent(lyricJson) && !isRetry && !preloadOnly && !isExtraSource(effSource)) {
            const retryDelays = [1200, 3000];
            for (const delay of retryDelays) {
                logWarn('trackIndexOnline', `[Lyric] 首曲歌词为空，${delay}ms 后重试...`);
                await new Promise(r => setTimeout(r, delay));
                if (gen !== playbackGeneration) return;
                try {
                    const retryRes = await fetchLyricWithFallback(
                        songInfo,
                        lyricSourceOverride || effSource
                    ).catch(() => ({}));
                    if (retryRes && _hasLyricContent(retryRes)) {
                        lyricJson = retryRes;
                        logWarn('trackIndexOnline', '[Lyric] 首曲歌词重试成功。');
                        break;
                    }
                } catch (e) { /* 继续下一轮退避重试 */ }
            }
        }

        if (gen !== playbackGeneration) return;

        /* 解析歌词并渲染 */
        const lyricData = lyricJson || {};
        let { originals, translations, romaji } = detectAndParseLyrics(lyricData);
        /* ★ 解析后空行兜底：接口返回了内容但仍解析出 0 行（空壳歌词/格式异常/纯占位），
           再走一次跨源歌词（fetchLyricWithFallback 内部自带 酷狗→网易 同名兜底），
           最大化消除"歌词是空的"场景。新增扩展源严禁回退公网第三方接口。 */
        if ((!originals || originals.length === 0) && gen === playbackGeneration && !isExtraSource(effSource)) {
            logWarn('trackIndexOnline', '[Lyric] 歌词解析后为空行，尝试跨源重取一次...');
            try {
                const reFetch = await fetchLyricWithFallback(
                    songInfo,
                    lyricSourceOverride || (songInfo && songInfo.source) || currentSource
                ).catch(() => ({}));
                const reparsed = detectAndParseLyrics(reFetch);
                if (reparsed.originals && reparsed.originals.length > 0) {
                    originals = reparsed.originals;
                    translations = reparsed.translations;
                    romaji = reparsed.romaji;
                    logWarn('trackIndexOnline', '[Lyric] 跨源重取解析成功。');
                }
            } catch (e) { /* 保留原空结果，不阻塞播放 */ }
        }

        if (gen !== playbackGeneration) return;

        lyrics = mergeLyrics(originals, translations, romaji);
        activeLineIndex = -1;
        currentTime = (!preloadOnly && typeof audio !== 'undefined' && audio && Number.isFinite(audio.currentTime))
            ? audio.currentTime
            : 0;
        /* 切歌时清理上一首歌的 AI 情感词，避免跨歌泄漏 */
        aiEmotionWords = [];
        renderLyrics(lyrics);
        updateLineTimes();

        /* ★ 翻译补齐：当前歌词无翻译/翻译为空时，后台跨源补齐双语翻译并实时刷新。
           首选网易云官方双语接口（lrc + tlyric 一起返回、最稳定），经本地 /proxy 代理规避 CORS；
           失败则回退 vkeys 网易云歌词（也常带 trans）。新增扩展源不请求第三方公网翻译。 */
        if (!isExtraSource(effSource) && !lyrics.some(l => l.translation && l.translation.trim() && l.translation.trim() !== '//')) {
            (async () => {
                try {
                    const word = `${songInfo.song || ''} ${songInfo.singer || ''}`.trim();
                    if (!word) return;
                    const nRes = await fetch(`${API_BASE}/netease?word=${encodeURIComponent(word)}&num=1`)
                        .then(r => r.json()).catch(() => ({}));
                    const sItem = (nRes.code === 200 && nRes.data) ? (Array.isArray(nRes.data) ? nRes.data[0] : nRes.data) : null;
                    if (!(sItem && sItem.id)) return;

                    let parsedN = null;
                    try {
                        const nApiUrl = `https://music.163.com/api/song/lyric?id=${encodeURIComponent(String(sItem.id))}&lv=1&kv=1&tv=1`;
                        const nJson = await fetch(`/proxy?url=${encodeURIComponent(nApiUrl)}`)
                            .then(r => r.json()).catch(() => ({}));
                        if (nJson && nJson.tlyric && nJson.tlyric.lyric && nJson.tlyric.lyric.trim() &&
                            nJson.lrc && nJson.lrc.lyric && nJson.lrc.lyric.trim()) {
                            parsedN = detectAndParseLyrics({ lrc: nJson.lrc.lyric, trans: nJson.tlyric.lyric });
                        }
                    } catch (e) { parsedN = null; }

                    if (!parsedN || !parsedN.translations || parsedN.translations.length === 0) {
                        try {
                            const lData = await fetchLyricWithFallback(String(sItem.id), 'netease');
                            parsedN = detectAndParseLyrics(lData);
                        } catch (e) { parsedN = null; }
                    }

                    if (parsedN && parsedN.translations && parsedN.translations.length > 0 && gen === playbackGeneration) {
                        lyrics = mergeLyrics(lyrics, parsedN.translations, parsedN.romaji);
                        renderLyrics(lyrics);
                        logInfo('trackIndexOnline', `[Lyric] 翻译补齐成功 (${parsedN.translations.length} 行)`);
                    }
                } catch (e) { logWarn('trackIndex', e); }
            })();
        }

        /* 立即同步手机版歌词预览 */
        updateMobileLyricPreview();
    } catch (e) {
        logWarn('trackIndexOnline', '[Lyric] 异步歌词应用异常:', e);
    }
}

async function fetchPlayUrlForPreload(songId, songMid, source, songName, durSec, singer = '', mediaMid = '') {
            let playUrl = null;
            let resolvedChannel = '';
            const normSrc = platformKeyOf(source) || source;
            const qKey = _qualityKeyForSource(normSrc);
            const cacheKey = makeResolveCacheKey(normSrc, songId, qKey);
            if (cacheKey) {
                const cached = getCachedResolvedPlay(cacheKey);
                if (cached && cached.url) {
                    return cached.url;
                }
            }
            /* 酷我源：一站式获取直链、封面与歌词 */
            if (normSrc === 'kuwo' && songId) {
                const kwInfo = await getKuwoPlayInfo(songId, songName, singer || '');
                if (kwInfo && kwInfo.url) {
                    playUrl = kwInfo.url;
                    resolvedChannel = _crossKuwoChannelOf(kwInfo, true);
                    if (kwInfo.parsedList && kwInfo.parsedList.length > 0) {
                        /* ★ key 必填：消费方（loadOnlineSong）要校验这首歌是不是它，
                           否则会把别人的歌词渲染上来。约定与本文件其它预加载一致。 */
                        _preloadedLyricData = { key: `kuwo:${songId}`, parsedList: kwInfo.parsedList, lrc: kwInfo.lrc, source: 'kuwo' };
                    }
                }
            }
            let effectiveMid = songMid;
            if (normSrc === 'tencent') {
                let vkeysUrl = null;
                if (!effectiveMid && songId) {
                    const fastMid = await fetchQQSongMid(songId);
                    if (fastMid) {
                        effectiveMid = fastMid;
                    } else {
                        const meta = await _fetchQQMeta(songId, {});
                        if (meta.mid) effectiveMid = meta.mid;
                        if (meta.url) vkeysUrl = meta.url;
                    }
                }

                /* 步骤0: 优先走本地解析池（与 loadOnlineSong 主链一致，服务端已校验）
                       ★ 传入用户播放音质：解析池按音质裁剪阶梯，不再强推母带FLAC（手机带宽根因）
                       ★ durSec 为预加载曲目的真实时长，让防试听校验生效（缺省回落 0=跳过校验） */
                const userQuality = (appSettings.quality && appSettings.quality.qqPlayback) || '320';
                /* ★ 与网易云分支（下方 _tryNeteaseSelfhost）对齐：本机自建 QQ 取链优先。
                   历史缺口：这一步原先只加在 loadOnlineSong 主链上，而「预加载下一首」与
                   「排行榜直接播放」（258-rankings.js 也调本函数）走的是这条链，没有它 →
                   表现为「QQ 已扫码登录，却仍走 vkeys 外链，且明显更慢」。
                   注意顺序与主链一致：自建 → 本地解析池 → vkeys → 跨源。 */
                const expSec = durSec || 0;
                if (effectiveMid && !playUrl) {
                    try {
                        const shUrl = await selfhostQQPlayUrl(effectiveMid, userQuality, mediaMid || '');
                        if (shUrl && await checkAudioUrlPlayable(shUrl, songId, 'https://y.qq.com/', expSec)) {
                            playUrl = shUrl;
                            resolvedChannel = 'selfhostQQ';
                            logInfo('trackIndexOnline', `[SelfHost] QQ 自建服务命中(预加载): ${songName}`);
                        } else if (shUrl) {
                            logWarn('trackIndexOnline', '[SelfHost] QQ 自建链接探测不可播，落回原链(预加载)');
                        }
                    } catch (e) { logCatch('trackIndexOnline', e); }
                }
                if (effectiveMid && !playUrl) {
                    const resolved = await qqResolveUrl(effectiveMid, durSec || 0, userQuality);
                    if (resolved) {
                        playUrl = resolved;
                        resolvedChannel = 'qqResolve';
                    }
                }

                if (!playUrl) {
                    if (vkeysUrl && await checkAudioUrlPlayable(vkeysUrl, songId, 'https://y.qq.com/')) {
                        playUrl = vkeysUrl;
                        resolvedChannel = 'vkeysPrefetch';
                    } else if (!vkeysUrl) {
                        const meta2 = await _fetchQQMeta(songId, {});
                        if (meta2.url && await checkAudioUrlPlayable(meta2.url, songId, 'https://y.qq.com/')) {
                            playUrl = meta2.url;
                            resolvedChannel = 'vkeysPrefetch';
                        }
                    }
                }
                /* 跨源同名歌兜底（与 loadOnlineSong 主链一致）：酷狗 → 网易云 → 酷我（用户规定的退回链尾部） */
                if (!playUrl && songName) {
                    const hit = await _resolveSameSong('kugou', songName, singer || '', { songId, expSec });
                    if (hit) { playUrl = hit.url; resolvedChannel = 'crossKugou'; }
                }
                if (!playUrl && songName) {
                    const hit = await _resolveSameSong('netease', songName, singer || '', { songId, expSec });
                    if (hit) { playUrl = hit.url; resolvedChannel = _crossNeteaseChannelOf(hit); }
                }
                /* 兜底尾部：酷我同名歌（搜索 → 官方取链，带探测） */
                if (!playUrl && songName) {
                    const hit = await _resolveKuwoByName(songName, singer || '', { songId, expSec });
                    if (hit) { playUrl = hit.url; resolvedChannel = _crossKuwoChannelOf(hit, false); }
                }
            } else if (normSrc === 'netease') {
                const userLevel = (appSettings.quality && appSettings.quality.neteasePlayback) || 'exhigh';
                const QUALITY_LEVELS = ['hires', 'lossless', 'exhigh', 'higher', 'standard'];
                const orderedLevels = [userLevel, ...QUALITY_LEVELS.filter(q => q !== userLevel)];
                const expSec = durSec || 0;
                /* ★ 上游参考项目 对齐：本机自建网易云 /song/url/v1 一次直链优先（本机+登录cookie 秒回），
                   自建离线才走公网 byfuns 串行音质试错
                   ★ 2026-10-07 补 expSec：上一步刚算好却没传下来，
                   于是**预加载这条**仍会把 30 秒试听链当"D+"的备用地址存起来
                   （主链与预加载同口径）。 */
                if (!playUrl) {
                    playUrl = await _tryNeteaseSelfhost(songId, userLevel, { songName, songId, expSec });
                    if (playUrl) resolvedChannel = 'selfhostNetease';
                }
                if (!playUrl) {
                    const hit = await _tryByfunsLevels(songId, orderedLevels, { songId, songName, expSec });
                    if (hit) { playUrl = hit.url; resolvedChannel = 'byfuns'; }
                }
                if (!playUrl) {
                    const outerUrl = `https://music.163.com/song/media/outer/url?id=${songId}`;
                    if (await checkAudioUrlPlayable(outerUrl, songId, 'https://music.163.com/', expSec)) {
                        playUrl = outerUrl;
                        resolvedChannel = 'neteaseOuter';
                    }
                }
                if (!playUrl && songName) {
                    const hit = await _resolveSameSong('tencent', songName, singer, { songId, expSec });
                    if (hit) { playUrl = hit.url; resolvedChannel = _crossQQChannelOf(hit); }
                }
                if (!playUrl && songName) {
                    const hit = await _resolveSameSong('kugou', songName, singer, { songId, expSec });
                    if (hit) { playUrl = hit.url; resolvedChannel = 'crossKugou'; }
                }
                if (!playUrl && songName) {
                    const hit = await _resolveKuwoByName(songName, singer, { songId, expSec });
                    if (hit) { playUrl = hit.url; resolvedChannel = _crossKuwoChannelOf(hit, false); }
                }
            } else if (normSrc === 'kugou') {
                const expSec = durSec || 0;
                const userQuality = (appSettings.quality && appSettings.quality.kugouPlayback) || '320';
                const kgInfo = await getKugouPlayInfo(songMid || songId, songName, singer, userQuality);
                if (kgInfo && kgInfo.url && await checkAudioUrlPlayable(kgInfo.url, songId, '', expSec)) {
                    playUrl = kgInfo.url;
                    resolvedChannel = kgInfo.provider || 'kugou';
                }
                const _kgTriedNetease = !!(kgInfo && (kgInfo.provider === 'selfhostNetease' || kgInfo.provider === 'byfuns' || kgInfo.provider === 'neteaseOuter'));
                if (!playUrl && songName && !_kgTriedNetease) {
                    const hit = await _resolveSameSong('netease', songName, singer, { songId, expSec });
                    if (hit) { playUrl = hit.url; resolvedChannel = _crossNeteaseChannelOf(hit); }
                }
                if (!playUrl && songName) {
                    const hit = await _resolveKuwoByName(songName, singer, { songId, expSec });
                    if (hit) { playUrl = hit.url; resolvedChannel = _crossKuwoChannelOf(hit, false); }
                }
            } else if (isExtraSource(normSrc)) {
                const exRes = await resolveExtraSource(normSrc, {
                    id: songId,
                    mid: songMid || '',
                    song: songName || '',
                    singer: singer || '',
                }, qKey);
                if (exRes && exRes.ok && exRes.url) {
                    playUrl = exRes.url;
                    resolvedChannel = normSrc;
                }
            } else if (normSrc !== 'kuwo') {
                /* ★ 第三方 API 必须经本机 /proxy 转发：浏览器直连 api.vkeys.cn 会被 CORS 拦截 */
                try {
                    const target = `${API_BASE}/${normSrc}?id=${songId}`;
                    const urlJson = await fetch(`/proxy?url=${encodeURIComponent(target)}`).then(r => r.json());
                    playUrl = (urlJson.code === 200 && urlJson.data && urlJson.data.url) ? urlJson.data.url : null;
                    if (playUrl) resolvedChannel = 'unknown';
                } catch (e) { /* 静默 */ }
                if (!playUrl && songName) {
                    const hit = await fetchAggSameSongUrl(songName, singer);
                    if (hit && hit.url) { playUrl = hit.url; resolvedChannel = 'agg'; }
                }
            }
            if (playUrl && cacheKey && String(playUrl).startsWith('http') && !String(playUrl).includes('music.163.com/song/media/outer/')) {
                setCachedResolvedPlay(cacheKey, {
                    url: playUrl,
                    channel: resolvedChannel || 'direct',
                    songMid: effectiveMid || songMid || '',
                    quality: qKey,
                });
            }
            return playUrl;
        }

/**
 * Automix 专用：在线曲 swap 后的歌词补载（96-automix 调用）。
 * B 没走 loadOnlineSong 主链，这里按同口径取词：platformKeyOf 别名表 +
 * fetchLyricWithFallback 跨源兜底 → 渲染。歌词/activeLineIndex 的裸键写入
 * 收敛在本分片（owner），调用方不得绕过（no-restricted-syntax 棘轮）。
 * 失败静默——听歌不断。
 */
async function loadLyricsAfterAutomixSwap(track) {
    try {
        const src = platformKeyOf(track.source) || (track.mid ? 'tencent' : 'netease');
        /* ★ 传对象而非 String(track.id)：songName 是「同名歌兜底」的入口（见 preloadNextSong
           同款注释），传字符串会让兜底整条失效——automix 交接后补词更容易拿到空结果。 */
        const lData = isExtraSource(src)
            ? await fetchExtraSourceLyric(src, track).then(ex => ({ lrc: ex.lrc, trans: ex.trans, yrc: ex.wordLrc, source: src }))
            : await fetchLyricWithFallback({ ...track, source: src }, src);
        const parsed = detectAndParseLyrics(lData || {});
        lyrics = mergeLyrics(parsed.originals || [], parsed.translations || [], parsed.romaji || []);
        activeLineIndex = -1;
        renderLyrics(lyrics);
        logInfo('trackIndexOnline', `[Automix] 在线曲歌词已补载: ${titleOf(track) || track.id}`);
    } catch (e) { logCatch('trackIndexOnline', e); }
}

/**
 * Automix 专用：查下一首在线曲是否已有预载直链（key 同 nextSongPreload 口径）。
 * 只读不消费——native 路径的 loadOnlineSong 仍会正常消费 nextSongPreload；
 * 即便 automix 先用它开交叉，过期条目也会被 loadOnlineSong 的 key 校验自然忽略。
 * @returns {string} 预载直链；未命中返回 ''
 */
function getPreloadedOnlineUrl(track) {
    if (!track || !track.id || track.source === 'local') return '';
    const effectiveSource = platformKeyOf(track.source) || (track.mid ? 'tencent' : 'netease');
    if (nextSongPreload && nextSongPreload.url && nextSongPreload.key === `${effectiveSource}:${track.id}`) {
        return nextSongPreload.url;
    }
    const cacheKey = makeResolveCacheKey(effectiveSource, track.id, _qualityKeyForSource(effectiveSource));
    const hit = cacheKey ? getCachedResolvedPlay(cacheKey) : null;
    return (hit && hit.url) ? hit.url : '';
}

function _getNeighborWarmIndices(alreadyIdx) {
    const len = Array.isArray(playlist) ? playlist.length : 0;
    if (len <= 1 || playMode === 'loop') return [];
    const out = [];
    const pushIfValid = (idx) => {
        if (idx < 0 || idx >= len) return;
        if (idx === currentTrackIndex || idx === alreadyIdx || out.includes(idx)) return;
        out.push(idx);
    };
    if (playMode !== 'random') {
        pushIfValid((currentTrackIndex + 2) % len);
    }
    pushIfValid((currentTrackIndex - 1 + len) % len);
    return out;
}

/* 预加载下一首歌的所有资源 */
async function preloadNextSong() {
            const nextIdx = getNextTrackIndex();
            if (nextIdx < 0 || nextIdx >= playlist.length) return;
            const track = playlist[nextIdx];
            /* 仅预加载在线歌曲 */
            if (!track.source || !track.id) return;
            /* 键必须与 loadOnlineSong 里的 _preLyricKey / _songKey 同口径（别名统一交给 platformKeyOf），
               否则自建条目带 source:'qq' 时预加载永远命不中，白跑一遍网络请求。
               ★ 这里刻意不做「不认识就退回默认平台」：本地曲目的 source='local' 必须原样传下去，
                 退成 netease 会让预加载去给一个本地文件抢在线直链。 */
            const effectiveSource = platformKeyOf(track.source) || (track.mid ? 'tencent' : 'netease');
            const songKey = `${effectiveSource}:${track.id}`;
            /* 如果已经预加载了同一首歌，跳过 */
            if (nextSongPreload && nextSongPreload.key === songKey && nextSongPreload.trackIndex === nextIdx) return;
            /* 中止上一次预加载 */
            preloadAbortFlag.aborted = true;
            const myFlag = { aborted: false };
            preloadAbortFlag = myFlag;

            try {
                const preloadData = { key: songKey, trackIndex: nextIdx, url: null, lyricData: null, chorusSegments: null, aiTheme: null };
                /* ★ 队列条目字段名不统一（title/song/name、artist/singer）——榜单 / 自建歌单 /
                   历史播放的「播放全部」都是 push 原始接口对象再以 skipPlaylistUpdate=true 播放，
                   队列里留下的就是 {song, singer} 形状。此处若直读 track.title，拿到的是 undefined
                   且**不止日志难看**：fetchPlayUrlForPreload 的 songName 为空会让「跨源同名歌兜底」
                   整条链（酷狗→网易→酷我）失效——那些分支的守卫正是 `if (!playUrl && songName)`
                   ——预载成功率骤降，automix 的 ARM 取链随之一起失败。统一走 titleOf/artistOf 归一。 */
                const preloadTitle = titleOf(track);
                const preloadSinger = artistOf(track);
                logInfo('trackIndexOnline', '[Preload] 开始预加载下一首:', preloadTitle);

                /* 并行获取 URL 和歌词（使用 oiapi.net 备用） */
                const urlPromise = fetchPlayUrlForPreload(String(track.id), track.mid || '', effectiveSource, preloadTitle,
                    _expectedDurationSec(track), preloadSinger, track.mediaMid || '');
                /* ★ 歌词必须传**对象**：fetchLyricWithFallback(songInfo, source) 只在 songInfo 是对象时
                   才读 songName，旧写法传 String(track.id) 会让 songName 恒为空 → 酷狗/网易的
                   「同名歌兜底」整条失效（真机日志 '搜索无同名结果，放弃酷狗取词' 就是这个）。
                   source 显式归一后写回，保证函数内部 effSource 判定走对自建/公网分支。 */
                const lyricPromise = isExtraSource(effectiveSource)
                    ? fetchExtraSourceLyric(effectiveSource, track)
                        .then(ex => ({ lrc: ex.lrc, trans: ex.trans, yrc: ex.wordLrc, source: effectiveSource }))
                        .catch(() => null)
                    : fetchLyricWithFallback({ ...track, source: effectiveSource }, effectiveSource)
                        .catch(() => null);

                /* ★ 预加载封面图（让切歌时封面/背景立即交叉淡入，不等网络下载） */
                if (track.cover) {
                    const coverImg = new Image();
                    coverImg.src = track.cover;
                }

                preloadData.url = await urlPromise;
                if (myFlag.aborted) return;
                preloadData.lyricData = await lyricPromise;
                if (myFlag.aborted) return;

                /* 预加载高潮检测（仅检查缓存，避免下载音频影响当前播放） */
                if (!myFlag.aborted) {
                    const chorusCacheKey = `${preloadTitle} - ${preloadSinger}`;
                    try {
                        const cached = await chorusCacheGet(chorusCacheKey);
                        if (cached) {
                            preloadData.chorusSegments = cached.chorusSegments;
                            logInfo('trackIndexOnline', '[Preload] 高潮检测命中缓存:', preloadTitle);
                        }
                    } catch (e) { /* 静默 */ }
                }

                /* AI 分析预加载已移除：改为播放时实时分析，确保情感词正确渲染 */

                if (!myFlag.aborted) {
                    nextSongPreload = preloadData;
                    logInfo('trackIndexOnline', '[Preload] 预加载完成:', preloadTitle, { hasUrl: !!preloadData.url, hasLyrics: !!preloadData.lyricData, hasChorus: !!preloadData.chorusSegments, hasAI: !!preloadData.aiTheme });
                    /* ★ 邻近曲目 [next 2, prev 1] 轻预热进 LRU 取链缓存，快切连按直接零等待 */
                    const neighborIndices = _getNeighborWarmIndices(nextIdx);
                    for (const idx of neighborIndices) {
                        if (myFlag.aborted) break;
                        const t = playlist[idx];
                        if (!t || !t.source || t.source === 'local' || !t.id) continue;
                        const src = platformKeyOf(t.source) || (t.mid ? 'tencent' : 'netease');
                        if (!src || src === 'local') continue;
                        const cKey = makeResolveCacheKey(src, t.id, _qualityKeyForSource(src));
                        if (cKey && getCachedResolvedPlay(cKey)) continue;
                        await new Promise(r => setTimeout(r, 150));
                        if (myFlag.aborted) break;
                        await fetchPlayUrlForPreload(
                            String(t.id),
                            t.mid || '',
                            src,
                            titleOf(t),
                            _expectedDurationSec(t),
                            artistOf(t),
                            t.mediaMid || ''
                        ).catch(e => logCatch('trackIndexOnline', e));
                    }
                }
            } catch (err) {
                if (!myFlag.aborted) {
                    logWarn('trackIndexOnline', '[Preload] 预加载失败:', err);
                }
            }
        }

/* 应用预加载的AI主题（虚拟流式输出） */
async function applyPreloadedAiTheme(themeObj) {
            if (!themeObj) return;
            const ai = appSettings.ai;
            if (!ai.apiKey || ai.apiKey.trim().length < 5) return;
            /* 快速虚拟流式显示 */
            if (typeof showAiPanel === 'function') {
                showAiPanel('AI 分析中...', `《${currentSongData?.title || ''}》- ${currentSongData?.artist || ''}`);
            }
            /* 短暂延迟模拟流式分析 */
            await new Promise(r => setTimeout(r, 600));
            if (typeof applyAITheme === 'function') {
                applyAITheme(themeObj);
            }
            if (typeof setAiPanelDone === 'function') {
                setAiPanelDone('AI 分析完成', `情绪：${themeObj.mood || '未知'} · ${themeObj.animation_style}`);
            }
            if (typeof hideAiPanel === 'function') {
                hideAiPanel(3000);
            }
            /* 更新设置面板状态 */
            const statusText = typeof document !== 'undefined' ? document.getElementById('aiStatusText') : null;
            const statusDetail = typeof document !== 'undefined' ? document.getElementById('aiStatusDetail') : null;
            if (statusText) statusText.textContent = '分析完成';
            if (statusDetail) statusDetail.textContent = `情绪：${themeObj.mood || '未知'} · 风格：${themeObj.animation_style}`;
        }

if (typeof window !== 'undefined') window.preloadNextSong = preloadNextSong;

async function loadOnlineSong(songInfo, skipPlaylistUpdate, _isRetry, preloadOnly) {
            /* ★ NPS 接管只读显示模式：阻断 Aria 内部任何自动切歌
               （开篇歌单自动播放/队列自动下一首/每日推荐续推）——接管期间
               除了「用户被禁的控件」，能触发 loadOnlineSong 的只剩自动流程，
               直接短路可避免换 src/换封面/换歌词干扰接管显示。 */
            if (typeof window !== 'undefined' && window.Aria && window.Aria.__npActive && window.Aria.__npActive()) {
                return Promise.resolve(false);
            }
            /* ★ 预载只服务于「闲时备歌」：用户已在播放/暂停到中途时，主 audio 正被
               占用，而本函数下方的 pause+removeAttribute('src')+load 是无条件的——
               boot 晚到的开篇歌单预载会把正在播的歌（含 automix 的 ARM/CROSSING
               期 A deck）直接毁掉（实测踩坑：emptied → 交叉中止 → 音频 error 4）。
               预载对忙碌的元素毫无意义，直接跳过；welcome 点击后的回退链
               （preloadedSongReady=null → initDefaultSong）不受影响。 */
            if (preloadOnly && typeof audio !== 'undefined' && audio
                && (!audio.paused || audio.currentTime > 0)) {
                preloadedSongReady = null;
                return Promise.resolve(false);
            }
            function syncSongLoadingState(active) {
                isLoadingSong = Boolean(active);
                if (typeof document !== 'undefined' && document.body && document.body.classList) {
                    document.body.classList.toggle('aria-audio-loading', isLoadingSong);
                }
            }
            /* 代际计数器递增：使所有上一次的异步回调（canplay监听器、超时、fade回调）过期 */
            const gen = ++playbackGeneration;
            /* 如果上一次加载未完成，强制中止（而非直接 return 丢弃新请求） */
            syncSongLoadingState(true);
            const songId = songInfo.id;
            const songMid = songInfo.mid;   /* 仅QQ有 */
            if (!songId) {
                /* 这条路径根本没开始取链，但角标还挂着**上一首**的终态——
                   用户看到的「上一首失败了，现在这首歌也显示取链失败」就是这么来的。 */
                clearResolveTrace();
                setHint('无法获取歌曲ID'); syncSongLoadingState(false); return;
            }
            /* ★ 取链分支的音源判定：优先用「这首歌自带的 source」，全局 currentSource 只兜底。
               此前分支写的是 `currentSource === 'kugou' || songInfo.source === 'kugou'`，而
               tencent / netease 两个分支**只查了全局**——自建服务返回的条目带 source:'qq'
               （不是 'tencent'），全局又默认停在 'tencent'，于是网易/酷狗的歌会被塞进 QQ 分支：
               拿网易 id 去查 QQ mid → 全链失败 → 走同名歌兜底 → 慢，且 songInfo.song 为空时
               标题直接显示「未知歌曲」。别名统一交给 platformKeyOf，别再写第四张映射表。
               ★ 只认这四个：source 是 'local'/'selfhost'/拼写错的其它值时退回全局判定，
                 否则会被下面的 else 塞进「未知音源 → vkeys」，比原来更糟。 */
            const effSource = resolveSourceOf(songInfo, currentSource);
            /* ★ 同一次收口：把三个平台的字段名摊平（title/song/name、artist/singer）。
               下面二十多处按 `songInfo.song` 取名（同名歌跨源兜底、getKugouPlayInfo、日志），
               对只带 name 的自建/网易条目本来就是 undefined → 拿 "undefined" 去搜同名歌，
               整条兜底链必然空转（这就是「加载很慢」），标题栏也显示成「未知歌曲」。
               在入口补一次，比在二十个调用点各写一份 `|| songInfo.name` 靠谱。 */
            if (!songInfo.song) songInfo.song = titleOf(songInfo);
            if (!songInfo.singer) songInfo.singer = artistOf(songInfo);
            /* 取链透明化：本次加载的降级轨迹从这里开始计（key 约定同 _preLyricKey） */
            beginResolveTrace(`${effSource}:${songId}`);

            /* ★ A 类发现/瞬态渠道单曲点播：插入当前播放曲目下一位并立即切换播放，保留原有播放队列 */
            if (!skipPlaylistUpdate && !preloadOnly) {
                const nextQueue = insertNextAndPlay(playlist, { ...songInfo, source: effSource }, effSource, currentTrackIndex);
                if (nextQueue.index >= 0 && nextQueue.playlist.length > 0) {
                    playlist = nextQueue.playlist;
                    currentTrackIndex = nextQueue.currentTrackIndex;
                }
            }

/* 立即暂停并重置 audio，取消上一次的加载 */
audio.pause();

/* 取消正在进行的 AI 分析（避免旧请求的 finally 误重设新请求的状态）。
   ★ 2026-09-27 收口到 95 的共享 cancelAiAnalysis（95/135/175 三个切歌入口统一），
   本处保留调用点；函数体见 95-track-loading.js。 */
if (typeof cancelAiAnalysis === 'function') cancelAiAnalysis();

/* ★ 即时 UI 响应：先更新标题、歌手、封面、背景，让用户立刻看到切换 */
            /* 封面/背景在预加载模式下也需要设置（否则初始歌曲无背景） */
            try {
                songTitleEl.textContent = titleOf(songInfo) || '未知歌曲';
                songArtistEl.textContent = artistOf(songInfo) || '未知歌手';
                if (songInfo.cover) {
                    setCoverImage(songInfo.cover);
                    setBlurBackground(songInfo.cover);
                }
                if (!preloadOnly) {
                    /* 立即暂停上一首歌，防止新歌网络请求期间继续播放旧歌 */
                    try {
                        audio.pause();
                        audio.removeAttribute('src');
                    } catch (e) { logWarn('trackIndex', e); }
                    /* 清空歌词区域与状态 */
                    lyrics = [];
                    activeLineIndex = -1;
                    currentTime = 0;
                    aiEmotionWords = [];
                    lyricSourceOverride = null;  /* 切歌时重置歌词来源覆盖 */
                    totalTimeEl.textContent = '00:00';
                    if (currentTimeEl) currentTimeEl.textContent = '00:00';
                    /* 重置移动端预览歌词为加载中... */
                    resetMobileLyricPreview('加载中...');
                    /* 进度条非线性回退到 0 */
                    if (progressEl) {
                        progressEl.style.transition = 'width 0.6s cubic-bezier(0.4, 0, 0.2, 1)';
                        progressEl.style.width = '0%';
                        setTimeout(() => { if (progressEl) progressEl.style.transition = ''; }, 700);
                    }
                    /* 底部进度条也回退 */
                    const _bottomBar = typeof document !== 'undefined' ? document.getElementById('bottomProgressBar') : null;
                    if (_bottomBar) {
                        _bottomBar.style.transition = 'width 0.6s cubic-bezier(0.4, 0, 0.2, 1)';
                        _bottomBar.style.width = '0%';
                        setTimeout(() => { if (_bottomBar) _bottomBar.style.transition = ''; }, 700);
                    }
                    const _lrcScroll = typeof document !== 'undefined' ? document.getElementById('lyricsScroll') : null;
                    if (_lrcScroll) {
                        /* ★ 走骨架时序规范：切歌/加载歌词时不再直接写骨架（快响应会闪） */
                        if (Aria.skeleton) Aria.skeleton.load(_lrcScroll, 'lyrics', 7);
                        else _lrcScroll.innerHTML = '<div class="skeleton-lyrics">加载中...</div>';
                    }
                    /* 高潮标记渐隐消失 */
document.querySelectorAll('.chorus-marker').forEach(el => {
                        /* 演完再摘掉节点：以前是内联 opacity + 手抄 400ms 定时器，
                           两个数字各调一半，改一处就会留残留或截断 */
                        conceal(el, { durationMs: 400, y: 0, scale: 1, onHidden: () => el.remove() });
                    });
                    /* ★ 当前歌曲高潮段落：currentChorusSegments 定义在 200-settings-panel，此处经 globalThis 访问（分片模块作用域隔离） */
                    globalThis.currentChorusSegments = [];
                    /* 显示加载提示 */
                    if (typeof setHint === 'function') setHint('加载中...');
                }
            } catch (uiErr) {
                logWarn('trackIndexOnline', '[UI] 即时更新出错（不影响加载）:', uiErr);
            }

            /* 淡出当前音量（与网络请求并行）——预加载模式下无需淡出 */
            if (appSettings.playback.fadeInOut && !_isRetry && !preloadOnly) {
                fadeOutVolume(appSettings.playback.fadeDuration);
            }

            /* 清除其他项的状态标签，标记当前项为"加载中..." */
            searchResultsEl.querySelectorAll('.result-item').forEach(el => {
                const statusEl = el.querySelector('.result-status');
                if (statusEl) statusEl.textContent = '';
            });
            const songIdx = searchResultsCache.indexOf(songInfo);
            const selectedEl = searchResultsEl.querySelector(`.result-item[data-idx="${songIdx}"]`);
            if (selectedEl) {
                const statusEl = selectedEl.querySelector('.result-status');
                if (statusEl) statusEl.textContent = '加载中...';
            }

            try {
                /* ★ 提前发起歌词请求（与播放链接获取并行，歌词获取很快）
                   使用 oiapi.net / kugou / kuwo 备用：失败时自动回退 */
                let lyricPromise;
                /* ★★ 消费预加载歌词前必须校验「它是不是这首歌的」。
                   该变量由 fetchPlayUrlForPreload 写入（预加载下一首 / 258-rankings 直接播放），
                   原先只要非空就直接采用 → 若消费方是**另一首歌**（快速切歌、预加载被中断、
                   从搜索或榜单点歌），就会把别人的歌词渲染上来。
                   实测症状：英文歌配中文歌词、「歌词不对应/有时候不准」。
                   key 约定与 nextSongPreload 一致：`${source}:${id}`。 */
                const _preLyricKey = `${effSource}:${songInfo.id}`;
                if (_preloadedLyricData && _preloadedLyricData.key === _preLyricKey) {
                    lyricPromise = Promise.resolve(_preloadedLyricData);
                } else if (isExtraSource(effSource)) {
                    lyricPromise = fetchExtraSourceLyric(effSource, songInfo)
                        .then(ex => ({
                            lrc: (ex && ex.lrc) || '',
                            trans: (ex && ex.trans) || '',
                            yrc: (ex && ex.wordLrc) || '',
                            source: effSource,
                        }))
                        .catch(lyricErr => {
                            logWarn('trackIndexOnline', `[ExtraSource] ${effSource} 歌词获取失败:`, lyricErr);
                            return {};
                        });
                } else if (effSource === 'kugou') {
                    lyricPromise = fetchKugouLyric(songInfo);
                } else if (effSource === 'kuwo') {
                    lyricPromise = fetchLyricWithFallback(songInfo, 'kuwo');
                } else {
                    /* ★ 传 songInfo 对象而非 songId 字符串：让 fetchLyricWithFallback
                       优先用 songInfo.source 作为歌词接口音源，避免依赖模块级 currentSource
                       （预加载并发可能改写它）导致查错后端返回 {} 而「有音无词」。 */
                    lyricPromise = fetchLyricWithFallback(songInfo, effSource)
                        .catch(lyricErr => {
                            logWarn('trackIndexOnline', '歌词获取失败，跳过歌词:', lyricErr);
                            return {};
                        });
                }
                _preloadedLyricData = null;  /* 清除预加载歌词，避免影响下一次 */

                /* 获取播放链接 */
                let playUrl;
                let extraResolveErr = '';
                const hasTrustedDirectUrl = !!(songInfo.url && (
                    songInfo.source === 'local'
                    || songInfo.isRandomApi
                    || songInfo.isCustomUrl
                    || (songInfo._fromPreload && !songInfo.url.includes('music.163.com/song/media/outer/'))
                    || /^(blob:|data:|\/api\/local\/|\/api\/sources\/|\/cache\/)/i.test(songInfo.url)
                ));
                const _resolveQKey = _qualityKeyForSource(effSource);
                const _resolveCacheKey = makeResolveCacheKey(effSource, songId, _resolveQKey);
                if (_isRetry && songId) {
                    invalidateResolvedPlayByTrack(effSource, songId, songInfo.url || '');
                }
                const _cachedPlayHit = (!_isRetry && !hasTrustedDirectUrl && _resolveCacheKey)
                    ? getCachedResolvedPlay(_resolveCacheKey)
                    : null;
                if (hasTrustedDirectUrl) {
                    /* 已有可信直链（本地文件、随机 API、明确标识的预加载/缓存直链）；过期/外链旧 URL 一律走下方重取 */
                    playUrl = songInfo.url;
                    recordResolveHit(songInfo.source === 'local' ? 'local' : 'direct', playUrl, songInfo.quality || '');
                } else if (_cachedPlayHit && _cachedPlayHit.url) {
                    playUrl = _cachedPlayHit.url;
                    recordResolveHit(_cachedPlayHit.channel || 'direct', playUrl, _cachedPlayHit.quality || _resolveQKey);
                    if (_cachedPlayHit.songMid && !songInfo.mid) songInfo.mid = _cachedPlayHit.songMid;
                    logInfo('trackIndexOnline', `[ResolveCache] 命中缓存直链 (${_cachedPlayHit.channel || 'cache'}): ${songInfo.song}`);
                } else if (effSource === 'kugou') {
                    /* 酷狗音乐：通过 hash 获取播放直链（含多源回退与用户音质参数） */
                    const hash = songInfo.hash || songMid || songId;
                    const expSec = _expectedDurationSec(songInfo);
                    const userQuality = (appSettings.quality && appSettings.quality.kugouPlayback) || '320';
                    const kgInfo = await getKugouPlayInfo(hash, songInfo.song || songInfo.title || songInfo.name, songInfo.singer || songInfo.artist, userQuality);
                    if (kgInfo && kgInfo.url) {
                        /* VIP 未开通时酷狗常给 30s 试听链，须探测整曲时长后决定是否回退跨源 */
                        if (await checkAudioUrlPlayable(kgInfo.url, songId, '', expSec)) {
                            playUrl = kgInfo.url;
                            const kgProv = kgInfo.provider || 'kugou';
                            const KG_CHANNEL = {
                                kugou: 'kugou',
                                selfhostQQ: 'selfhostQQ',
                                selfhostNetease: 'selfhostNetease',
                                qqResolve: 'qqResolve',
                                vkeysPrefetch: 'vkeysPrefetch',
                                byfuns: 'crossNetease',
                                neteaseOuter: 'crossNetease',
                            };
                            recordResolveHit(KG_CHANNEL[kgProv] || 'kugou', playUrl,
                                kgProv === 'kugou' ? userQuality : '');
                            if (kgProv !== 'kugou') {
                                logInfo('trackIndexOnline',
                                    `[KuGou] 官方直链不可用，跨源 ${kgProv} 命中: ${songInfo.song}`);
                            }
                            if (kgInfo.mvHash && !songInfo.mvHash) songInfo.mvHash = kgInfo.mvHash;
                            if (kgInfo.cover && !songInfo.cover) {
                                songInfo.cover = kgInfo.cover;
                                setCoverImage(kgInfo.cover);
                                setBlurBackground(kgInfo.cover);
                            }
                            logInfo('trackIndexOnline', `酷狗音乐获取成功: ${songInfo.song}`);
                        } else {
                            logWarn('trackIndexOnline', `[KuGou] ${songInfo.song} 链接为试听/不可播，回退跨源`);
                        }
                    }
                    const _kgTriedNetease = !!(kgInfo && (kgInfo.provider === 'selfhostNetease' || kgInfo.provider === 'byfuns' || kgInfo.provider === 'neteaseOuter'));
                    if (!playUrl && songInfo.song && !_kgTriedNetease) {
                        const kgSame = await fetchSameSongUrlFrom('netease', songInfo.song, songInfo.singer || '').catch(() => null);
                        if (kgSame && kgSame.url && await checkAudioUrlPlayable(kgSame.url, songId, '', expSec)) {
                            playUrl = kgSame.url;
                            recordResolveHit(_crossNeteaseChannelOf(kgSame), playUrl);
                        }
                    }
                    if (!playUrl && songInfo.song) {
                        const kwHit = await _resolveKuwoByName(songInfo.song, songInfo.singer || '', { songId, expSec, verbose: true });
                        if (kwHit) {
                            playUrl = kwHit.url;
                            recordResolveHit(_crossKuwoChannelOf(kwHit, false), playUrl);
                        }
                    }
                } else if (effSource === 'kuwo') {
                    /* 酷我音乐：一站式获取官方直链、500x500高清封面与原版LRC歌词 */
                    const kuwoId = songInfo.kuwoId || songId;
                    const songName = songInfo.song || songInfo.title || songInfo.name || '';
                    const singerName = songInfo.singer || songInfo.artist || '';
                    const kwInfo = await getKuwoPlayInfo(kuwoId, songName, singerName);
                    if (kwInfo && kwInfo.url) {
                        playUrl = kwInfo.url;
                        recordResolveHit(_crossKuwoChannelOf(kwInfo, true), playUrl, kwInfo.quality || '');
                        if (kwInfo.cover && (!songInfo.cover || songInfo.cover.includes('img4.kuwo.cn/star/albumcover/'))) {
                            songInfo.cover = kwInfo.cover;
                            setCoverImage(kwInfo.cover);
                            setBlurBackground(kwInfo.cover);
                        }
                        /* 歌词赋值：优先使用已解析的 parsedList，否则透传完整歌词对象给 detectAndParseLyrics */
                        if (kwInfo.parsedList && kwInfo.parsedList.length > 0) {
                            lyricPromise = Promise.resolve({
                                parsedList: kwInfo.parsedList,
                                lrc: kwInfo.lrc,
                                source: 'kuwo'
                            });
                        } else if (kwInfo.lyricObj && (kwInfo.lyricObj.yrc || kwInfo.lyricObj.lrc)) {
                            /* 跨源回退返回的完整歌词对象（含 yrc/lrc/trans/roma） */
                            lyricPromise = Promise.resolve(kwInfo.lyricObj);
                        } else if (kwInfo.lrc && kwInfo.lrc.includes('[')) {
                            /* 纯 LRC 文本字符串，包装为对象给 detectAndParseLyrics */
                            lyricPromise = Promise.resolve({ lrc: kwInfo.lrc });
                        }
                        logInfo('trackIndexOnline', `[Kuwo] 一站式解析成功: ${songName}`);
                    }
                } else if (effSource === 'tencent') {
                    let effectiveMid = songMid;
                    let vkeysUrl = null;
                    if (!effectiveMid && songId) {
                        const fastMid = await fetchQQSongMid(songId);
                        if (fastMid) {
                            effectiveMid = fastMid;
                            songInfo.mid = fastMid;
                        } else {
                            const meta = await _fetchQQMeta(songId, { verbose: true });
                            if (meta.mid) {
                                effectiveMid = meta.mid;
                                songInfo.mid = meta.mid;
                            }
                            if (meta.url) vkeysUrl = meta.url;
                        }
                    }

                    /* 步骤0: 优先走本地解析池（多API竞速 + 防试听校验 + 15min缓存）
                       服务端已做 Range+魔数+时长 校验，此处无需重复探测
                       ★ 传入用户播放音质：解析池按音质裁剪阶梯，不再强推母带FLAC（手机带宽根因） */
                    const userQuality = (appSettings.quality && appSettings.quality.qqPlayback) || '320';
                    /* 步骤0: 自建QQ服务（设置已启用 + 已扫码登录）优先取高音质；
                       任何失败/未启用/未登录返回 null，安全落回下方原链
                       ★ 传期望整曲时长，无 VIP 账号拿到的 30s 试听链会被判不可播并回退 */
                    const shDurSec = _expectedDurationSec(songInfo);
                    if (effectiveMid && !playUrl) {
                        const shUrl = await selfhostQQPlayUrl(effectiveMid, userQuality, songInfo.mediaMid || '');
                        if (shUrl && await checkAudioUrlPlayable(shUrl, songId, 'https://y.qq.com/', shDurSec)) {
                            playUrl = shUrl;
                            recordResolveHit('selfhostQQ', playUrl, userQuality);
                            logInfo('trackIndexOnline', `[SelfHost] QQ 自建服务命中: ${songInfo.song}`);
                        } else if (shUrl) {
                            logWarn('trackIndexOnline', '[SelfHost] QQ 自建服务链接探测不可播/试听，落回原链');
                        }
                    } else if (!effectiveMid && !playUrl) {
                        logWarn('trackIndexOnline', `[SelfHost] 缺 QQ mid，自建取链被跳过（也未能从 /api/qq/mid 或 /tencent?id= 补齐）: ${songInfo.song} / ${songInfo.singer || ''}`);
                    }
                    if (effectiveMid && !playUrl) {
                        const durSec = _expectedDurationSec(songInfo);
                        const info = await qqResolveInfo(effectiveMid, durSec, userQuality);
                        if (info) {
                            playUrl = info.url;
                            recordResolveHit('qqResolve', playUrl, info.quality, {
                                provider: info.provider, ext: info.ext, cached: info.cached, tried: info.tried,
                            });
                            logInfo('trackIndexOnline', `[QQResolve] 本地解析池命中: ${songInfo.song}`);
                        }
                    }

                    /* ★ 2026-09-29：ygking.top 音质阶梯已移除（上游死亡，5 音质连续
                       Failed to fetch 每次白等 ~3s）。解析池未命中直接落 vkeys。 */

                    /* 步骤2: 解析池失败，回退到 vkeys.cn 接口 */
                    if (!playUrl) {
                        /* vkeys 试听链常对VIP歌不可播，须先探测再采用（用户策略核心闭环） */
                        if (vkeysUrl && await checkAudioUrlPlayable(vkeysUrl, songId, 'https://y.qq.com/')) {
                            playUrl = vkeysUrl;
                            recordResolveHit('vkeysPrefetch', playUrl);
                            logInfo('trackIndexOnline', `vkeys 预取链接可用: ${songInfo.song}`);
                        } else if (vkeysUrl) {
                            logWarn('trackIndexOnline', 'vkeys 预取链接探测不可播(疑似失效/试听链)，走跨源');
                        } else {
                            const fetchController = new AbortController();
                            const fetchTimeout = setTimeout(() => fetchController.abort(), 4500);
                            try {
                                const urlJson = await fetch(`${API_BASE}/tencent?id=${songId}`, { signal: fetchController.signal }).then(r => r.json());
                                const fetchedUrl = (urlJson.code === 200 && urlJson.data && urlJson.data.url) ? urlJson.data.url : null;
                                if (fetchedUrl && await checkAudioUrlPlayable(fetchedUrl, songId, 'https://y.qq.com/')) {
                                    playUrl = fetchedUrl;
                                    recordResolveHit('vkeys', playUrl);
                                    logInfo('trackIndexOnline', `vkeys 获取成功: ${songInfo.song}`);
                                } else if (fetchedUrl) {
                                    logWarn('trackIndexOnline', 'vkeys 返回链接探测不可播，走跨源');
                                }
                            } catch (fetchErr) {
                                logWarn('trackIndexOnline', 'QQ音乐 vkeys 请求失败:', fetchErr);
                            } finally {
                                clearTimeout(fetchTimeout);
                            }
                        }
                    }
                    /* 步骤3-5: QQ/vkeys 均取不到或不可播，走退回链：酷狗 → 网易云 → 酷我 */
                    if (!playUrl) {
                        logWarn('trackIndexOnline', 'QQ源全部失败，尝试酷狗同名歌...');
                        const kgHit = await _resolveSameSong('kugou', songInfo.song, songInfo.singer, { songId, expSec: shDurSec, verbose: true });
                        if (kgHit) { playUrl = kgHit.url; recordResolveHit('crossKugou', playUrl); if (kgHit.cover && !songInfo.cover) songInfo.cover = kgHit.cover; }
                    }
                    if (!playUrl) {
                        logWarn('trackIndexOnline', '酷狗也未命中，尝试网易云同名歌...');
                        const ncmHit = await _resolveSameSong('netease', songInfo.song, songInfo.singer, { songId, expSec: shDurSec, verbose: true });
                        if (ncmHit) { playUrl = ncmHit.url; recordResolveHit(_crossNeteaseChannelOf(ncmHit), playUrl); if (ncmHit.cover && !songInfo.cover) songInfo.cover = ncmHit.cover; }
                    }
                    if (!playUrl) {
                        logWarn('trackIndexOnline', '网易云也未命中，最后尝试酷我同名歌...');
                        const kwHit = await _resolveKuwoByName(songInfo.song, songInfo.singer, { songId, expSec: shDurSec, verbose: true });
                        if (kwHit) { playUrl = kwHit.url; recordResolveHit(_crossKuwoChannelOf(kwHit, false), playUrl); if (kwHit.cover && !songInfo.cover) songInfo.cover = kwHit.cover; }
                    }
                } else if (effSource === 'netease') {
                    /* 网易云：★ 上游参考项目 对齐先试本机自建 /song/url/v1 直链（秒回），失败再走公网 byfuns 音质阶梯 */
                    const userLevel = (appSettings.quality && appSettings.quality.neteasePlayback) || 'exhigh';
                    const QUALITY_LEVELS = ['hires', 'lossless', 'exhigh', 'higher', 'standard'];
                    const orderedLevels = [userLevel, ...QUALITY_LEVELS.filter(q => q !== userLevel)];
                    const nmExpSec = _expectedDurationSec(songInfo);
                    if (!playUrl) {
                        playUrl = await _tryNeteaseSelfhost(songId, userLevel, { songName: songInfo.song, songId, expSec: nmExpSec, verifyWithProbe: !!_isRetry });
                        if (playUrl) recordResolveHit('selfhostNetease', playUrl, userLevel);
                    }
                    if (!playUrl) {
                        const byfHit = await _tryByfunsLevels(songId, orderedLevels, {
                            songId, songName: songInfo.song, expSec: nmExpSec, verbose: true
                        });
                        if (byfHit) {
                            playUrl = byfHit.url;
                            recordResolveHit('byfuns', playUrl, byfHit.level);
                            logInfo('trackIndexOnline', `byfuns API 获取成功 (音质: ${byfHit.level}): ${songInfo.song}`);
                        }
                    }
                    /* byfuns 全部失败时，仅在探测确认非 404/试听后才采用网易云外链，否则放行跨源兜底 */
                    if (!playUrl) {
                        const outerUrl = `https://music.163.com/song/media/outer/url?id=${songId}`;
                        if (await checkAudioUrlPlayable(outerUrl, songId, 'https://music.163.com/', nmExpSec)) {
                            logWarn('trackIndexOnline', 'byfuns API 全部音质失败，网易云外链可用，已启用');
                            playUrl = outerUrl;
                            recordResolveHit('neteaseOuter', playUrl);
                        } else {
                            logWarn('trackIndexOnline', 'byfuns API 全部音质失败且网易云外链不可播/试听，尝试跨源兜底');
                        }
                    }
                    /* VIP 试听/外链不可播时跨源兜底：QQ(自建优先) → 酷狗 → 酷我 */
                    if (!playUrl && songInfo.song) {
                        const qqHit = await _resolveSameSong('tencent', songInfo.song, songInfo.singer, { songId, expSec: nmExpSec });
                        if (qqHit) { playUrl = qqHit.url; recordResolveHit(_crossQQChannelOf(qqHit), playUrl); }
                    }
                    if (!playUrl && songInfo.song) {
                        const kgHit = await _resolveSameSong('kugou', songInfo.song, songInfo.singer, { songId, expSec: nmExpSec });
                        if (kgHit) { playUrl = kgHit.url; recordResolveHit('crossKugou', playUrl); }
                    }
                    if (!playUrl && songInfo.song) {
                        const kwHit = await _resolveKuwoByName(songInfo.song, songInfo.singer, { songId, expSec: nmExpSec });
                        if (kwHit) { playUrl = kwHit.url; recordResolveHit(_crossKuwoChannelOf(kwHit, false), playUrl); }
                    }
                } else if (isExtraSource(effSource)) {
                    /* 新增 8 平台严格走本机 GitHub 仓库侧车 / 自建直连，绝不回退公网第三方代理 */
                    const exRes = await resolveExtraSource(effSource, songInfo, _resolveQKey);
                    if (exRes && exRes.ok && exRes.url) {
                        playUrl = exRes.url;
                        recordResolveHit(effSource, playUrl, exRes.quality || (exRes.isPreview ? 'preview' : ''));
                        if (exRes.isPreview && typeof setHint === 'function') {
                            setHint('当前平台仅提供官方试听片段');
                        }
                        logInfo('trackIndexOnline', `[ExtraSource] ${effSource} 解析命中: ${songInfo.song}`);
                    } else if (exRes && exRes.err) {
                        extraResolveErr = exRes.err;
                        logWarn('trackIndexOnline', `[ExtraSource] ${effSource} 解析失败: ${exRes.err}`);
                    }
                } else {
                    /* 未知音源走 vkeys 接口 */
                    const fetchController = new AbortController();
                    const fetchTimeout = setTimeout(() => fetchController.abort(), 4500);
                    try {
                        const urlJson = await fetch(`${API_BASE}/${effSource}?id=${songId}`, { signal: fetchController.signal }).then(r => r.json());
                        playUrl = (urlJson.code === 200 && urlJson.data && urlJson.data.url) ? urlJson.data.url : null;
                        if (playUrl) recordResolveHit('unknown', playUrl);
                    } catch (fetchErr) {
                        logWarn('trackIndexOnline', '获取播放链接请求失败:', fetchErr);
                    } finally {
                        clearTimeout(fetchTimeout);
                    }
                }
                if (!playUrl) {
                    /* 静默预加载（如启动预加载首曲）取链失败时仅回退 preloadedSongReady=null，不挂起前台重试 */
                    if (preloadOnly) { preloadedSongReady = null; return; }
                    markResolveFailed();
                    const statusEl = selectedEl?.querySelector('.result-status');
                    if (statusEl) statusEl.textContent = extraResolveErr ? '暂不可播' : '获取失败';
                    songInfo._noPlayUrl = true;
                    if (!extraResolveErr && handlePlayFailure(songInfo, skipPlaylistUpdate, gen)) return;
                    if (extraResolveErr && typeof setHint === 'function') setHint(extraResolveErr);
                    syncSongLoadingState(false);
                    return;
                }

                /* ★ 移除 URL HEAD 预检，且不阻塞等待歌词：先立刻起播音频，歌词并发渲染 */
                /* 代际检查：网络请求期间用户可能已切歌，放弃本次加载 */
                if (gen !== playbackGeneration) return;

                if (_resolveCacheKey && !hasTrustedDirectUrl && !(_cachedPlayHit && _cachedPlayHit.url)
                    && playUrl.startsWith('http') && !playUrl.includes('music.163.com/song/media/outer/')) {
                    setCachedResolvedPlay(_resolveCacheKey, {
                        url: playUrl,
                        channel: 'direct',
                        songMid: songInfo.mid || songMid || '',
                        quality: _resolveQKey,
                    });
                }

                /* 设置音频并播放（不覆盖已有播放队列） */
                if (!skipPlaylistUpdate) {
                    const resolvedTrack = normalizeQueueTrack({ ...songInfo, url: playUrl, source: effSource }, effSource);
                    playlist = resolvedTrack ? [resolvedTrack] : [];
                    currentTrackIndex = 0;
                } else if (songInfo.mid && Array.isArray(playlist) && playlist[currentTrackIndex]
                    && String(playlist[currentTrackIndex].id) === String(songId)) {
                    if (!playlist[currentTrackIndex].mid) playlist[currentTrackIndex].mid = songInfo.mid;
                    if (songInfo.mediaMid && !playlist[currentTrackIndex].mediaMid) playlist[currentTrackIndex].mediaMid = songInfo.mediaMid;
                }

                /* ★ 预载二次守卫：入口守卫（函数开头）在 await 取链之前，取链耗时
                   数秒、恢复执行时用户可能已开始播放——此处再查一次，绝不毁掉
                   正在进行的播放/automix 交叉（实测踩坑：emptied → 交叉中止）。
                   非预载（真切歌）不适用，真切歌就是要抢占元素。 */
                if (preloadOnly && (!audio.paused || audio.currentTime > 0)) {
                    preloadedSongReady = null;
                    syncSongLoadingState(false);
                    return Promise.resolve(false);
                }

                /* 关键修复：先暂停并重置 audio，避免上一首歌的 readyState 干扰 */
                audio.pause();
                audio.removeAttribute('src');

                /* 清理旧的 Web Audio 图，防止内存泄漏 */
                const hadEqGraph = eqGraphBuiltOnce() || wantsAudioGraph();
                cleanupEqAudioGraph();
                eqInitFailed = false; /* 重置失败标志，新歌曲可以重新尝试 */

                /* 关键修复：在 audio.load() 之前就挂载 canplay 监听器，消除竞态条件 */
                const playPromise = new Promise((resolve, reject) => {
                    let settled = false;
                    let timeoutId = null;
                    const cleanup = () => {
                        if (timeoutId) { clearTimeout(timeoutId); timeoutId = null; }
                        audio.removeEventListener('canplay', onReady);
                        audio.removeEventListener('loadeddata', onReady);
                        audio.removeEventListener('error', onErr);
                    };
                    const onReady = () => {
                        if (settled) return;
                        settled = true;
                        cleanup();
                        resolve();
                    };
                    const onErr = () => {
                        if (settled) return;
                        settled = true;
                        cleanup();
                        reject(new Error('audio_load_error'));
                    };
                    audio?.addEventListener('canplay', onReady, { once: true });
                    audio?.addEventListener('loadeddata', onReady, { once: true });
                    audio?.addEventListener('error', onErr, { once: true });
                    /* 超时保护：8秒后检查就绪状态再决定是否播放 */
                    timeoutId = setTimeout(() => {
                        if (!settled) {
                            settled = true;
                            cleanup();
                            if (audio.readyState >= 2 && !audio.error) {
                                resolve();
                            } else {
                                reject(new Error('audio_load_timeout'));
                            }
                        }
                    }, 8000);
                });

                const resolvedMid = songInfo.mid || songMid || '';
                /* 现在设置 src 并加载——监听器已就位，canplay 不会被错过 */
                audio.src = getStreamCachedAudioUrl(playUrl, resolvedMid || songInfo.id || songInfo.song);
                audio.load();
                audio.playbackRate = currentPlaybackRate;
                applyPreservesPitch(preservesPitch);
                if (hadEqGraph) {
                    playPromise.then(() => initEqAudioGraph()).catch(() => {});
                }
                songTitleEl.textContent = titleOf(songInfo);
                songArtistEl.textContent = artistOf(songInfo);

                /* 更新当前歌曲信息与收藏按钮状态 */
                currentSongData = {
                    title: titleOf(songInfo),
                    artist: artistOf(songInfo),
                    cover: songInfo.cover || '',
                    source: effSource,
                    id: songInfo.id,
                    mid: resolvedMid,
                    interval: songInfo.interval || '',
                    mvVid: songInfo.mvVid || '',
                    mvId: songInfo.mvId || '',
                    mvHash: songInfo.mvHash || ''
                };
                /* ★ 最近播放：加载即记录（不依赖 play 成功，避免自动播放策略挂起导致漏记） */
                if (typeof window.recordRecentPlay === 'function') {
                    window.recordRecentPlay(currentSongData);
                }
                currentSongKey = makeSongKey(currentSongData);
                lyricOffset = getLyricOffset(currentSongKey); updateLyricOffsetUI();
                updateLineTimes();
                updateFavoriteBtn();

                /* 更新搜索结果状态标签 */
                if (selectedEl) {
                    const statusEl = selectedEl.querySelector('.result-status');
                    if (statusEl) statusEl.textContent = '正在播放';
                }
                totalTimeEl.textContent = '00:00';

                /* 歌词异步解析/重试/翻译补齐与音频加载并行推进 */
                const _lyricsTask = _applySongLyricsAsync({
                    songInfo,
                    effSource,
                    lyricPromise,
                    gen,
                    isRetry: !!_isRetry,
                    preloadOnly: !!preloadOnly,
                });

                await playPromise;

                /* 代际检查：如果在等待 canplay 期间用户又切了歌，放弃本次播放 */
                if (gen !== playbackGeneration) return;

                /* 音频加载出错时直接走重试逻辑，不再调用 play() */
                if (audio.error) {
                    logError('trackIndexOnline', '音频加载错误:', audio.error);
                    if (_resolveCacheKey) invalidateResolvedPlayByTrack(effSource, songId, playUrl);
                    if (selectedEl) {
                        const statusEl = selectedEl.querySelector('.result-status');
                        if (statusEl) statusEl.textContent = '加载失败';
                    }
                    if (preloadOnly) { preloadedSongReady = null; return; }
                    if (handlePlayFailure(songInfo, skipPlaylistUpdate, gen)) return;
                    syncSongLoadingState(false);
                    return;
                }

                /* 预加载模式：等待歌词就绪后标记就绪并预先加载 AI 情感词分析 */
                if (preloadOnly) {
                    await _lyricsTask;
                    if (gen !== playbackGeneration) return;
                    preloadedSongReady = true;
                    if (typeof triggerAiAnalysisIfNeeded === 'function') {
                        /* silent：这条路径没有用户手势（开机预加载），不能弹 AI 反代隐私确认 */
                        triggerAiAnalysisIfNeeded({ silent: true });
                    }
                    if (pendingPlayAfterPreload) {
                        pendingPlayAfterPreload = false;
                        audio.play().then(() => {
                            if (gen !== playbackGeneration) return;
                            retryCount = 0;
                            applyVolumeOnSongChange();
                            /* 队尾续推 + AI 智能分析 + 高潮检测（立即触发，代际校验；见 triggerPostLoadTasks） */
                            if (typeof triggerPostLoadTasks === 'function') triggerPostLoadTasks({ gen: gen });
                        }).catch(err => {
                            if (gen !== playbackGeneration) return;
                            if (_resolveCacheKey) invalidateResolvedPlayByTrack(effSource, songId, playUrl);
                            handleAudioPlayError();
                            logError('trackIndexOnline', '预加载后播放失败:', err);
                        });
                    }
                    return;
                }

                audio.play().then(() => {
                    if (gen !== playbackGeneration) return;  /* 已过期，不处理 */
                    retryCount = 0;
                    applyVolumeOnSongChange();
                    /* 队尾续推检查（245 开关开启时队列将尽自动追加日推） */
                    if (typeof Aria.__maybeQueueRefill === 'function') Aria.__maybeQueueRefill();
                    /* ★ 记录最近播放历史（258-rankings.js） */
                    if (typeof window.recordRecentPlay === 'function') {
                        window.recordRecentPlay(currentSongData || songInfo);
                    }
                    /* 检查预加载数据是否匹配当前歌曲 */
                    const _preload = nextSongPreload;
                    const _songKey = `${effSource}:${songInfo.id}`;
                    const _usedPreload = _preload && _preload.key === _songKey;
                    /* AI 智能分析：等歌词管线写入 state.lyrics 后再触发，确保情感词分析有词可读 */
                    _lyricsTask.then(() => {
                        if (gen !== playbackGeneration) return;
                        if (typeof triggerAiAnalysisIfNeeded === 'function') {
                            triggerAiAnalysisIfNeeded();
                        }
                    }).catch(e => logCatch('trackIndexOnline', e));
                    /* 高潮检测：优先使用预加载的高潮段落 */
                    if (_usedPreload && _preload.chorusSegments) {
                        globalThis.currentChorusSegments = _preload.chorusSegments;
                        if (typeof renderChorusMarkers === 'function') renderChorusMarkers();
                    } else {
                        if (typeof detectChorus === 'function') {
                            detectChorus(audio.src);
                        }
                    }
                    /* 清除预加载缓存 */
                    nextSongPreload = null;
                    /* 紧随切歌后触发下一首与邻近曲目预热 */
                    if (typeof preloadNextSong === 'function') {
                        setTimeout(() => preloadNextSong(), 800);
                    }
                }).catch(err => {
                    if (gen !== playbackGeneration) return;  /* 已过期，不处理 */
                    if (_resolveCacheKey) invalidateResolvedPlayByTrack(effSource, songId, playUrl);
                    handleAudioPlayError();
                    logError('trackIndexOnline', '播放失败:', err);
                    if (handlePlayFailure(songInfo, skipPlaylistUpdate, gen)) return;
                    if (selectedEl) {
                        const statusEl = selectedEl.querySelector('.result-status');
                        if (statusEl) statusEl.textContent = '播放失败';
                    }
                });
            } catch (err) {
                /* 代际检查：如果是过期请求的错误，不处理，避免干扰新歌 */
                if (gen !== playbackGeneration) return;
                invalidateResolvedPlayByTrack(effSource, songId);
                logError('trackIndexOnline', '加载歌曲出错:', err);
                /* 预加载模式下直接标记失败，不重试 */
                if (preloadOnly) { preloadedSongReady = null; return; }
                /* 恢复音量：淡出可能导致 volume=0，加载失败后需恢复 */
                if (audio.volume === 0 && volume > 0) {
                    audio.volume = volumePercentToGain(volume);
                }
                if (selectedEl) {
                    const statusEl = selectedEl.querySelector('.result-status');
                    if (statusEl) statusEl.textContent = '加载失败';
                }
                /* 所有类型的错误（音频加载失败、网络请求失败等）都尝试重试 */
                if (handlePlayFailure(songInfo, skipPlaylistUpdate, gen)) return;
            } finally {
                /* 只有最新代际才能重置 isLoadingSong，避免旧请求的 finally 干扰新请求 */
                if (gen === playbackGeneration) {
                    syncSongLoadingState(false);
                }
            }
        }

/* ========== 初始化 ========== */
function initPlayer() {
            /* 使用当前音量变量设置音量和音量条（对数曲线） */
            const safeVol = (typeof volume === 'number' && Number.isFinite(volume))
                ? Math.max(0, Math.min(100, Math.round(volume)))
                : (playerConfig.defaultVolume ?? 80);
            volume = safeVol;
            if (volumeBar) volumeBar.style.width = `${volume}%`;
            audio.volume = volumePercentToGain(volume);

            totalTimeEl.textContent = '00:00';

            /* 加载中状态，等待真实歌曲 */
            songTitleEl.textContent = '加载中...';
            songArtistEl.textContent = '';
            getCoverLayers().forEach(l => {
                l.removeAttribute('src');
                l.style.opacity = '0';
            });

            currentSongData = null;
            currentSongKey = '';
            updateFavoriteBtn();

            initLyricsInteractions();
            initLyricOffsetControl();
        }

/* 获取初始首曲：优先从收藏列表随机挑一首；若无收藏则从其他非空歌单随机挑一首；最后 fallback 到默认曲目 */
function pickInitialTrackSelection() {
            /* 1. 收藏列表随机 */
            const favs = getFavorites();
            if (favs && favs.length > 0) {
                const randIdx = Math.floor(Math.random() * favs.length);
                const pl = favs.map(s => ({
                    url: null, title: s.title, artist: s.artist,
                    cover: s.cover || '', source: s.source || '',
                    id: s.id, mid: s.mid || '', key: s.key
                }));
                return { playlist: pl, trackIndex: randIdx, isDefault: false };
            }

            /* 2. 自定义歌单随机 */
            try {
                const customLists = (getPlaylists() || []).filter(p => Array.isArray(p.songs) && p.songs.length > 0);
                if (customLists.length > 0) {
                    const chosenList = customLists[Math.floor(Math.random() * customLists.length)];
                    const randIdx = Math.floor(Math.random() * chosenList.songs.length);
                    const pl = chosenList.songs.map(s => ({
                        url: null, title: s.title, artist: s.artist,
                        cover: s.cover || '', source: s.source || '',
                        id: s.id, mid: s.mid || '', key: s.key
                    }));
                    return { playlist: pl, trackIndex: randIdx, isDefault: false };
                }
            } catch (e) { logWarn('trackIndex', e); }

            /* 3. 默认硬编码歌曲 fallback */
            return { playlist: [], trackIndex: 0, isDefault: true };
        }

export { applyPreloadedAiTheme, fetchPlayUrlForPreload, getPreloadedOnlineUrl, getNextTrackIndex, initPlayer, loadLyricsAfterAutomixSwap, loadOnlineSong, pickInitialTrackSelection, preloadNextSong };
