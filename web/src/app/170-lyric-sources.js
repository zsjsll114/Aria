/* ============================================================
 * 170-lyric-sources.js — 由 src/app.js 拆分自动生成（split_app.js）
 * 来源区间: 原第 6916-7450 行 | 单元数: 9
 * 参照源 web/src/app.js 已删除（拆分完成，勿按旧行号定位）；仅改分片
 * ============================================================ */
import { API_BASE } from '../config/constants.js';
import { escapeHtml } from '../utils/formatters.js';
import { parseNeteaseYrc } from '../parsers/yrcParser.js';
import { translatePhrase } from '../core/i18n.js';
import { parseLrc } from '../parsers/lrcParser.js';
import { detectAndParseLyrics, mergeLyrics } from '../parsers/lyricMerger.js';
import { hasRealWordTiming } from '../parsers/wordTiming.js';
import { lyricMatchRate } from '../parsers/lyricMatch.js';
import { calculateLyricMatchScore } from '../services/lyricMatcher.js';
import { toSimplified } from '../services/vendor/han-convert/index.mjs';
import { platformKeyOf, selfhostKeyOf } from '../services/playSource.js';
import { fetchKugouLyric, fetchKuwoLyric, fetchLyricWithFallback, fetchQQQrcLyric, fetchVendorLyric, intervalToSec, rankCrossSourceCandidates } from '../services/musicApi.js';
import { parseEnhancedLrc } from '../services/enhancedLrcConverter.js';
import { audio, renderLyrics } from './20-lyrics-render.js';
import { aiThemeCache, lyricOrigin, updateLineTimes } from './40-playback-state.js';
import { updateLyricsHighlight } from './57-wordcloud-camera.js';
import { showToast } from './155-random-toast-match.js';
import { audioRecognizeOverlay, closeAudioRecognizeModal } from './165-audio-recognize.js';
import { logWarn, logInfo, logError, logCatch } from '../services/log.js';
import { bindSourceAccessors } from './293-word-upgrade.js';
audioRecognizeOverlay?.addEventListener('click', (e) => {
            if (e.target === audioRecognizeOverlay) {
                closeAudioRecognizeModal();
            }
        });

/* 全局歌词源探测结果缓存：key -> { [sourceKey]: result } */
const lyricSourceProbeCache = new Map();
/** 按目标前缀隔离并发探测序号，防止旧探测批次回调覆盖用户刚切换的新词源徽章 */
const _probeSeqByPrefix = new Map();

export function currentLyricSource() {
    const song = globalThis.currentSongData;
    return globalThis.lyricSourceOverride || platformKeyOf(lyricOrigin()?.source || song?.source)
        || (song?.mid ? 'tencent' : 'netease');
}

/* 当前音频匹配到的曲目与原歌单曲目各自保留本平台 ID。探测、手选、下载
   都优先按确切 ID 查，不能拿同名搜索第一项替代（同名 Live 也可能歌词相同）。 */
function knownLyricTrack(platform) {
    const track = [lyricOrigin(), globalThis.currentSongData].find(t =>
        platformKeyOf(t?.source) === platform && (t.id || t.mid));
    return track ? {
        id: String(track.id || track.mid), mid: track.mid || '', source: platform,
        song: track.song || track.title, singer: track.singer || track.artist,
        album: track.album, duration: track.duration,
    } : null;
}

globalThis.isLyricSwitching = false;

/* 渲染各歌词源徽章的辅助函数（无 emoji，纯净专业） */
function renderSourceBadges(badgeContainer, optEl, sourceKey, result, isActive) {
            if (!badgeContainer || !optEl) return;
            if (result.available) {
                let badgeHtml = '';
                if (isActive) badgeHtml += '<span class="lyric-badge feat-active">当前生效</span>';
                
                const score = Number.isFinite(result.score) ? result.score : 0;
                const scoreClass = score >= 88 ? 'score-high' : (score >= 70 ? 'score-med' : 'score-low');
                badgeHtml += `<span class="lyric-badge ${scoreClass}">${score}% 匹配度</span>`;

                if (result.isWord) {
                    badgeHtml += '<span class="lyric-badge feat-word">逐字歌词</span>';
                } else {
                    badgeHtml += '<span class="lyric-badge score-med">逐行歌词</span>';
                }

                if (result.hasTrans) {
                    badgeHtml += '<span class="lyric-badge feat-trans">双语翻译</span>';
                }

                badgeContainer.innerHTML = badgeHtml;
                optEl.classList.remove('unavailable');
                optEl.classList.toggle('active', Boolean(isActive));
            } else {
                if (!isActive) {
                    badgeContainer.innerHTML = '<span class="lyric-badge score-low">未收录此歌曲</span>';
                    optEl.classList.add('unavailable');
                    optEl.classList.remove('active');
                } else {
                    badgeContainer.innerHTML = '<span class="lyric-badge feat-active">当前生效</span><span class="lyric-badge score-med">已加载</span>';
                    optEl.classList.add('active');
                }
            }
        }

/* 显示歌词来源选择弹窗（根据当前歌曲动态真实探测可用性、匹配度百分比与歌词类型，带全局缓存） */
async function showLyricSourceModal() {
            const overlay = typeof document !== 'undefined' ? document.getElementById('lyricSourceOverlay') : null;
            const body = typeof document !== 'undefined' ? document.getElementById('lyricSourceBody') : null;
            if (!overlay || !body) return;

            // 每次打开弹窗前确保重置切换锁定
            isLyricSwitching = false;

            const songTitle = (currentSongData && currentSongData.title) ? currentSongData.title : '（当前未播放歌曲）';
            const songArtist = (currentSongData && currentSongData.artist) ? currentSongData.artist : '';
            const currentLyricSrc = currentLyricSource();

            const sources = [
                {
                    key: 'tencent',
                    name: 'QQ音乐',
                    desc: '从QQ音乐获取官方歌词与翻译'
                },
                {
                    key: 'netease',
                    name: '网易云音乐',
                    desc: '从网易云音乐获取官方歌词与翻译'
                },
                {
                    key: 'kuwo',
                    name: '酷我音乐',
                    desc: '从酷我音乐获取官方高匹配度歌词'
                },
                {
                    key: 'kugou',
                    name: '酷狗音乐 (KRC)',
                    desc: '从酷狗音乐获取高精度逐字歌词'
                },
                {
                    key: 'amll',
                    name: 'AMLL 歌词库 (TTML)',
                    desc: '开源社区贡献的高质量逐字歌词'
                },
                {
                    key: 'lrclib',
                    name: 'LRCLIB (开放词库)',
                    desc: '全球开源开放歌词数据库'
                }
            ];

            let html = '';
            html += `<div class="lyric-source-hint" id="lyricSourceHint">当前播放: <b>${escapeHtml(songTitle)}</b> ${songArtist ? '- ' + escapeHtml(songArtist) : ''}</div>`;

            sources.forEach(src => {
                const isActive = (src.key === currentLyricSrc);
                html += `
                    <div class="lyric-source-option ${isActive ? 'active' : ''}" data-source="${src.key}" id="lyricOpt_${src.key}">
                        <div class="lyric-source-info">
                            <div class="lyric-source-name" style="display:flex;align-items:center;gap:6px;">
                                <span class="opt-name-text">${escapeHtml(src.name)}</span>
                                ${isActive ? '<span class="lyric-badge feat-active">当前生效</span>' : ''}
                            </div>
                            <div class="lyric-source-desc">${escapeHtml(src.desc)}</div>
                            <div class="lyric-source-badges" id="badges_${src.key}">
                                ${isActive ? '<span class="lyric-badge feat-word">正在使用</span>' : '<span class="lyric-badge score-med">检查可用性...</span>'}
                            </div>
                        </div>
                        <div class="lyric-source-status-area" style="display:flex;align-items:center;gap:8px;">
                            <div class="lyric-source-check"></div>
                        </div>
                    </div>`;
            });

            // 底部上传自定义 LRC 按钮
            html += `
                <button class="lyric-custom-upload-btn" id="modalUploadCustomLrcBtn">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>
                    <span>+ 上传本地 LRC 歌词文件</span>
                </button>
                <input type="file" id="modalCustomLrcFileInput" accept=".lrc,.elrc,.txt" style="display:none;">`;

            body.innerHTML = html;

            // 绑定选项点击事件（带严密状态生命周期与无锁恢复）
            body.querySelectorAll('.lyric-source-option').forEach(opt => {
                opt.addEventListener('click', async () => {
                    if (isLyricSwitching) return;
                    if (opt.classList.contains('unavailable')) {
                        showToast('该来源暂未找到此歌曲的可用歌词');
                        return;
                    }
                    const source = opt.dataset.source;
                    const activeSrc = currentLyricSource();
                    if (source === activeSrc) {
                        showToast('当前已在使用该歌词来源');
                        return;
                    }
                    isLyricSwitching = true;

                    // 禁用所有选项交互，并在当前选项显示转圈 Spinner
                    body.querySelectorAll('.lyric-source-option').forEach(o => o.style.pointerEvents = 'none');
                    opt.classList.add('loading');
                    const statusArea = opt.querySelector('.lyric-source-status-area');
                    if (statusArea) {
                        statusArea.innerHTML = '<div class="lyric-source-spinner"></div>';
                    }
                    const sourceName = opt.querySelector('.opt-name-text')?.textContent || source;
                    showToast(`正在从${sourceName}获取歌词...`);

                    try {
                        const success = await switchLyricSource(source);
                        if (success) {
                            // 切换成功，立即重置全部条目状态并标记当前选中
                            body.querySelectorAll('.lyric-source-option').forEach(o => {
                                o.classList.remove('loading');
                                const isCurrent = (o.dataset.source === source);
                                o.classList.toggle('active', isCurrent);
                                const sArea = o.querySelector('.lyric-source-status-area');
                                if (sArea) sArea.innerHTML = '<div class="lyric-source-check"></div>';
                                const nameText = o.querySelector('.opt-name-text')?.textContent;
                                const nameWrap = o.querySelector('.lyric-source-name');
                                if (nameWrap && nameText) {
                                    nameWrap.innerHTML = `<span class="opt-name-text">${escapeHtml(nameText)}</span>${isCurrent ? '<span class="lyric-badge feat-active">当前生效</span>' : ''}`;
                                }
                            });
                            setTimeout(() => {
                                overlay.classList.remove('visible');
                            }, 200);
                        } else {
                            // 切换失败，复原图标
                            body.querySelectorAll('.lyric-source-option').forEach(o => {
                                o.classList.remove('loading');
                                const sArea = o.querySelector('.lyric-source-status-area');
                                if (sArea) sArea.innerHTML = '<div class="lyric-source-check"></div>';
                            });
                        }
                    } catch (err) {
                        logError('lyricSources', '切换歌词源过程异常:', err);
                        showToast('切换歌词失败，已保留原歌词');
                        body.querySelectorAll('.lyric-source-option').forEach(o => {
                            o.classList.remove('loading');
                            const sArea = o.querySelector('.lyric-source-status-area');
                            if (sArea) sArea.innerHTML = '<div class="lyric-source-check"></div>';
                        });
                    } finally {
                        isLyricSwitching = false;
                        body.querySelectorAll('.lyric-source-option').forEach(o => {
                            if (!o.classList.contains('unavailable')) {
                                o.style.pointerEvents = '';
                            }
                        });
                    }
                });
            });

            // 绑定上传自定义 LRC 事件
            const uploadBtn = document.getElementById('modalUploadCustomLrcBtn');
            const fileInput = document.getElementById('modalCustomLrcFileInput');
            if (uploadBtn && fileInput) {
                uploadBtn.onclick = () => fileInput.click();
                fileInput.onchange = async () => {
                    if (fileInput.files && fileInput.files[0]) {
                        const gen = playbackGeneration;
                        const lrcText = await fileInput.files[0].text();
                        if (gen !== playbackGeneration) return;
                        const parsed = parseEnhancedLrc(lrcText);
                        lyricSourceOverride = 'custom_local';
                        lyrics = parsed.lines;
                        activeLineIndex = -1;
                        aiEmotionWords = [];
                        renderLyrics(lyrics);
                        updateLyricsHighlight();
                        overlay.classList.remove('visible');
                        showToast('已成功应用自定义本地歌词');
                    }
                };
            }

            overlay.classList.add('visible');

            // 检查缓存或异步后台并发真实探测各源并更新 Badge
            if (currentSongData && currentSongData.title) {
                probeLyricSourcesAvailability(songTitle, songArtist, currentLyricSrc);
            }
        }

if (typeof window !== 'undefined') window.showLyricSourceModal = showLyricSourceModal;

/* 并发真实探测各源歌词可用性（真正获取歌词验证逐字与翻译，带全局缓存与匹配度算法）。
   ★ badgeIdPrefix/optIdPrefix 允许复用于下载歌词弹窗等场景，避免与来源弹窗 ID 冲突 */
async function probeLyricSourcesAvailability(title, artist, _currentLyricSrc, badgeIdPrefix = 'badges_', optIdPrefix = 'lyricOpt_') {
            const gen = playbackGeneration;
            const origin = lyricOrigin();
            const mySeq = (_probeSeqByPrefix.get(badgeIdPrefix) || 0) + 1;
            _probeSeqByPrefix.set(badgeIdPrefix, mySeq);
            const cacheKey = JSON.stringify([title, artist, currentSongData?.source, currentSongData?.id,
                currentSongData?.mid, origin?.source, origin?.id, origin?.mid]);

            // 如果该歌曲已经探测过，直接瞬间从缓存还原所有源的状态（始终读取实时 currentLyricSource，绝不用过期参数）
            if (lyricSourceProbeCache.has(cacheKey)) {
                const cachedMap = lyricSourceProbeCache.get(cacheKey);
                const liveSrc = currentLyricSource();
                for (const [sourceKey, result] of Object.entries(cachedMap)) {
                    const badgeContainer = typeof document !== 'undefined' ? document.getElementById(`${badgeIdPrefix}${sourceKey}`) : null;
                    const optEl = typeof document !== 'undefined' ? document.getElementById(`${optIdPrefix}${sourceKey}`) : null;
                    renderSourceBadges(badgeContainer, optEl, sourceKey, result, sourceKey === liveSrc);
                }
                return;
            }

            const songResultsMap = {};
            const currentAlbum = (currentSongData && currentSongData.album) || '';
            const refDurSec = (typeof audio !== 'undefined' && audio && Number.isFinite(audio.duration) && audio.duration > 0)
                ? audio.duration
                : ((currentSongData && Number(currentSongData.duration) > 0) ? Number(currentSongData.duration) : 0);
            const refLines = (typeof globalThis !== 'undefined' && Array.isArray(globalThis.lyrics) && globalThis.lyrics.length >= 4)
                ? globalThis.lyrics
                : null;
            const scoreProbed = ({ candTitle, candArtist, candAlbum, candDurSec, parsedLines, isWord, hasTrans }) => calculateLyricMatchScore(
                { title, artist, album: currentAlbum, duration: refDurSec, referenceLines: refLines },
                { title: candTitle || '', artist: candArtist || '', album: candAlbum || '', duration: Number(candDurSec) || 0, isWordLevel: isWord, hasTranslation: hasTrans, parsedLines }
            );

            const probeTencent = async () => {
                try {
                    const best = knownLyricTrack('tencent')
                        || (await searchPlatformSongCandidates('tencent', title, artist, { durationSec: refDurSec }))[0];
                    if (best) {
                        const lyricData = await fetchLyricWithFallback({ ...best, source: 'tencent' }, 'tencent', { exactOnly: true });
                        const parsed = detectAndParseLyrics(lyricData);
                        if (parsed.originals.length > 0) {
                            const isWord = hasRealWordTiming(parsed.originals);
                            const hasTrans = Array.isArray(parsed.translations) && parsed.translations.some(t => t.text && t.text.trim() && t.text.trim() !== '//');
                            const score = scoreProbed({
                                candTitle: best.song, candArtist: best.singer, candAlbum: best.album, candDurSec: best.duration,
                                parsedLines: parsed.originals, isWord, hasTrans
                            });
                            return { available: true, score, isWord, hasTrans };
                        }
                    }
                } catch (e) { logWarn('lyricSource', e); }
                return { available: false, score: 0, isWord: false, hasTrans: false };
            };

            const probeNetease = async () => {
                try {
                    const best = knownLyricTrack('netease')
                        || (await searchPlatformSongCandidates('netease', title, artist, { durationSec: refDurSec }))[0];
                    if (best) {
                        const lyricData = await fetchLyricWithFallback({ ...best, source: 'netease' }, 'netease', { exactOnly: true });
                        const parsed = detectAndParseLyrics(lyricData);
                        if (parsed.originals.length > 0) {
                            const isWord = hasRealWordTiming(parsed.originals);
                            const hasTrans = Array.isArray(parsed.translations) && parsed.translations.some(t => t.text && t.text.trim() && t.text.trim() !== '//');
                            const score = scoreProbed({
                                candTitle: best.song, candArtist: best.singer, candAlbum: best.album, candDurSec: best.duration,
                                parsedLines: parsed.originals, isWord, hasTrans
                            });
                            return { available: true, score, isWord, hasTrans };
                        }
                    }
                } catch (e) { logWarn('lyricSource', e); }
                return { available: false, score: 0, isWord: false, hasTrans: false };
            };

            const probeKugou = async () => {
                try {
                    const res = await fetchKugouLyric({ song: title, singer: artist, duration: refDurSec }, { referenceLines: refLines });
                    if (res && res.parsedList && res.parsedList.length > 0) {
                        const isWord = hasRealWordTiming(res.parsedList);
                        const score = scoreProbed({
                            candTitle: res.title || '', candArtist: res.artist || '', candAlbum: res.album || '', candDurSec: res.duration || 0,
                            parsedLines: res.parsedList, isWord, hasTrans: false
                        });
                        return { available: true, score, isWord, hasTrans: false };
                    }
                } catch (e) { logWarn('lyricSource', e); }
                return { available: false, score: 0, isWord: false, hasTrans: false };
            };

            const probeKuwo = async () => {
                try {
                    const kwId = (currentSongData && platformKeyOf(currentSongData.source) === 'kuwo') ? currentSongData.id : null;
                    const res = await fetchKuwoLyric({ song: title, singer: artist, id: kwId, duration: refDurSec }, { allowCrossFallback: false });
                    if (res && res.parsedList && res.parsedList.length > 0) {
                        const score = scoreProbed({
                            candTitle: res.title || '', candArtist: res.artist || '', candAlbum: res.album || '', candDurSec: res.duration || 0,
                            parsedLines: res.parsedList, isWord: false, hasTrans: false
                        });
                        return { available: true, score, isWord: false, hasTrans: false };
                    }
                } catch (e) { logWarn('lyricSource', e); }
                return { available: false, score: 0, isWord: false, hasTrans: false };
            };

            const probeAmll = async () => {
                try {
                    const nList = await searchPlatformSongCandidates('netease', title, artist, { durationSec: refDurSec });
                    for (const item of nList.slice(0, 2)) {
                        if (!item || !item.id) continue;
                        const amllRes = await fetch(`/proxy?url=${encodeURIComponent(`https://amll-ttml-db.stevexmh.net/ncm/${item.id}?format=yrc`)}`, { signal: AbortSignal.timeout(3000) });
                        if (amllRes.ok) {
                            const text = await amllRes.text();
                            if (text && text.includes('[')) {
                                const normalizedYrc = text.replace(/\s+(?=\[\d+,\d+\])/g, '\n');
                                const parsed = parseNeteaseYrc(normalizedYrc);
                                if (parsed.length > 0) {
                                    const isWord = hasRealWordTiming(parsed);
                                    const score = scoreProbed({
                                        candTitle: item.song, candArtist: item.singer, candAlbum: item.album, candDurSec: item.duration,
                                        parsedLines: parsed, isWord, hasTrans: false
                                    });
                                    return { available: true, score, isWord, hasTrans: false };
                                }
                            }
                        }
                    }
                } catch (e) { logWarn('lyricSource', e); }
                return { available: false, score: 0, isWord: false, hasTrans: false };
            };

            const probeLrclib = async () => {
                try {
                    const q = new URLSearchParams({ track_name: title, artist_name: artist || '' });
                    const res = await fetch(`https://lrclib.net/api/get?${q.toString()}`, { signal: AbortSignal.timeout(3000) });
                    if (res.ok) {
                        const json = await res.json();
                        const parsed = json.syncedLyrics
                            ? parseLrc(json.syncedLyrics).map(l => ({ start: l.time, end: l.time + 4000, original: l.text }))
                            : (json.plainLyrics ? [{ start: 0, end: 300000, original: json.plainLyrics }] : []);
                        if (parsed.length > 0) {
                            const score = scoreProbed({
                                candTitle: json.trackName || '', candArtist: json.artistName || '', candAlbum: json.albumName || '',
                                candDurSec: Number(json.duration) || 0, parsedLines: parsed, isWord: false, hasTrans: false
                            });
                            return { available: true, score, isWord: false, hasTrans: false };
                        }
                    }
                } catch (e) { logWarn('lyricSource', e); }
                return { available: false, score: 0, isWord: false, hasTrans: false };
            };

            const probeTasks = {
                tencent: probeTencent(),
                netease: probeNetease(),
                kuwo: probeKuwo(),
                kugou: probeKugou(),
                amll: probeAmll(),
                lrclib: probeLrclib()
            };

            for (const [sourceKey, promise] of Object.entries(probeTasks)) {
                promise.then(result => {
                    if (gen !== playbackGeneration || origin !== lyricOrigin()) return;
                    songResultsMap[sourceKey] = result;
                    if (Object.keys(songResultsMap).length === Object.keys(probeTasks).length) {
                        lyricSourceProbeCache.set(cacheKey, songResultsMap);
                    }
                    if (_probeSeqByPrefix.get(badgeIdPrefix) !== mySeq) return;

                    const badgeContainer = typeof document !== 'undefined' ? document.getElementById(`${badgeIdPrefix}${sourceKey}`) : null;
                    const optEl = typeof document !== 'undefined' ? document.getElementById(`${optIdPrefix}${sourceKey}`) : null;
                    const isActive = (sourceKey === currentLyricSource());
                    renderSourceBadges(badgeContainer, optEl, sourceKey, result, isActive);
                }).catch((e) => logCatch('lyricSources', e));
            }
        }

/* 按平台优先走本机自建 vendor 搜索，失败再回退公网 API_BASE，规范化返回 [{ id, mid, song, singer, album, duration }] */
async function searchPlatformSongCandidates(platform, songTitle, songArtist, extraOpts = {}) {
            const rawTitle = String(songTitle || '').trim();
            if (!rawTitle) return [];
            const stripBrackets = (s) => String(s || '')
                .replace(/[([（【][^)\]）】]*[)\]）】]/g, '')
                .replace(/\s+-\s+.+$/, '')
                .replace(/\s+/g, ' ')
                .trim();
            const baseTitle = stripBrackets(rawTitle) || rawTitle;
            const simpTitle = toSimplified(baseTitle);
            const primaryArtist = String(songArtist || '').split(/[/、,&]+/).map(s => s.trim()).filter(Boolean)[0] || '';
            // 查询可用主标题，确认时须保留原版次。零分不是“最后一轮也得选一个”。
            const rankList = list => rankCrossSourceCandidates(list, rawTitle, songArtist,
                { expSec: extraOpts.durationSec || 0 });

            const queryVariants = [`${rawTitle} ${primaryArtist}`.trim()];
            const cleanQuery = `${baseTitle} ${primaryArtist}`.trim();
            if (cleanQuery && !queryVariants.includes(cleanQuery)) queryVariants.push(cleanQuery);
            const simpQuery = `${simpTitle} ${primaryArtist}`.trim();
            if (simpQuery && !queryVariants.includes(simpQuery)) queryVariants.push(simpQuery);

            const shKey = selfhostKeyOf(platform);
            for (const word of queryVariants) {
                if (shKey === 'qq' || shKey === 'netease') {
                    try {
                        const sPath = shKey === 'qq'
                            ? `/getSearchByKey?key=${encodeURIComponent(word)}&limit=10&page=1&_t=${Date.now()}`
                            : `/cloudsearch?keywords=${encodeURIComponent(word)}&limit=10&offset=0&type=1&_t=${Date.now()}`;
                        const ctl = new AbortController();
                        const tm = setTimeout(() => ctl.abort(), 8500);
                        let res;
                        try {
                            res = await fetch(`/api/selfhost/${shKey}/proxy?path=${encodeURIComponent(sPath)}`, { signal: ctl.signal });
                        } finally {
                            clearTimeout(tm);
                        }
                        if (res && res.ok) {
                            const j = await res.json();
                            let normalized = [];
                            if (shKey === 'qq') {
                                const raw = (((j.response || {}).data || {}).song || {}).list || [];
                                normalized = raw.map(it => ({
                                    id: String(it.songid || it.songmid || ''),
                                    mid: it.songmid || '',
                                    mediaMid: String(it.strMediaMid || (it.file && it.file.media_mid) || ''),
                                    song: it.songname || '',
                                    singer: Array.isArray(it.singer) ? it.singer.map(s => s.name).join('/') : (it.singer || ''),
                                    album: it.albumname || '',
                                    duration: intervalToSec(it.interval)
                                })).filter(it => it.id || it.mid);
                            } else {
                                const raw = ((j.result || {}).songs) || [];
                                normalized = raw.map(it => {
                                    const al = it.al || it.album || {};
                                    const ars = Array.isArray(it.ar) ? it.ar : (Array.isArray(it.artists) ? it.artists : []);
                                    return {
                                        id: String(it.id || ''),
                                        mid: '',
                                        song: it.name || '',
                                        singer: ars.map(a => a.name).join('/'),
                                        album: al.name || '',
                                        duration: Math.round((it.dt || it.duration || 0) / 1000)
                                    };
                                }).filter(it => it.id);
                            }
                            const ranked = rankList(normalized);
                            if (ranked.length > 0) return ranked;
                        }
                    } catch (e) { logCatch('lyricSources', e); }
                }

                try {
                    const res = await fetch(`${API_BASE}/${platform}?word=${encodeURIComponent(word)}&num=6`, { signal: AbortSignal.timeout(4500) });
                    if (res && res.ok) {
                        const json = await res.json();
                        if (json && json.code === 200 && json.data) {
                            const list = Array.isArray(json.data) ? json.data : [json.data];
                            const ranked = rankList(list);
                            if (ranked.length > 0) {
                                return ranked;
                            }
                        }
                    }
                } catch (e) { logCatch('lyricSources', e); }
            }
            return [];
        }

/* ★ 从指定来源抓取歌词行（不激活切换，供下载歌词弹窗、来源切换与 293 自动升级共用）。
   返回值: { originals, translations, romaji }；未获取到有效歌词时 originals 为空数组 */
async function fetchLyricLinesFromSource(targetSource, opts = {}) {
            if (!targetSource) return { originals: [], translations: [], romaji: [] };
            const songTitle = currentSongData ? String(currentSongData.title || currentSongData.song || currentSongData.name || '').trim() : '';
            const songArtist = currentSongData ? String(currentSongData.artist || currentSongData.singer || '').trim() : '';
            if (!songTitle) return { originals: [], translations: [], romaji: [] };
            const refLines = (opts && Array.isArray(opts.referenceLines) && opts.referenceLines.length >= 4) ? opts.referenceLines : null;
            const requireWord = Boolean(opts && opts.requireWordTiming);
            const skipExtraTrans = Boolean(opts && opts.skipExtraTrans);
            const refDurSec = (Number.isFinite(opts.durationSec) && opts.durationSec > 0)
                ? Number(opts.durationSec)
                : ((typeof audio !== 'undefined' && audio && Number.isFinite(audio.duration) && audio.duration > 0) ? audio.duration : 0);

            const acceptUpgradedLines = (lines) => {
                if (!Array.isArray(lines) || !lines.length) return false;
                if (requireWord && !hasRealWordTiming(lines)) return false;
                if (refLines) {
                    const lm = lyricMatchRate(refLines, lines);
                    if (lm.coverage < 0.85) return false;
                    if (lm.revCoverage < 0.72 && lm.rate < 0.45) return false;
                }
                if (refDurSec > 30) {
                    const candEnd = lines.reduce((mx, l) => Math.max(mx, Number(l.end) || Number(l.start) || 0), 0);
                    if (candEnd > 0 && Math.abs(candEnd - refDurSec * 1000) / (refDurSec * 1000) > 0.35) return false;
                }
                return true;
            };

            try {
                let originals = [], translations = [], romaji = [];

                // 辅助：并发获取翻译与罗马音（仅手动切换或开启翻译显示时调用）
                const fetchExtraTransAndRomaAsync = async () => {
                    if (skipExtraTrans) return;
                    try {
                        const [nList, qList] = await Promise.all([
                            searchPlatformSongCandidates('netease', songTitle, songArtist, { durationSec: refDurSec }),
                            searchPlatformSongCandidates('tencent', songTitle, songArtist, { durationSec: refDurSec })
                        ]);
                        const matchedNcmId = nList[0]?.id ? String(nList[0].id) : null;
                        const matchedQqItem = qList[0] ? { id: String(qList[0].id || ''), mid: qList[0].mid || '', source: 'tencent' } : null;
                        if (matchedNcmId) {
                            const lData = await fetchLyricWithFallback(matchedNcmId, 'netease');
                            const parsed = detectAndParseLyrics(lData);
                            if (parsed.translations?.length > 0) translations = parsed.translations;
                            if (parsed.romaji?.length > 0) romaji = parsed.romaji;
                        }
                        if (translations.length === 0 && matchedQqItem && (matchedQqItem.id || matchedQqItem.mid)) {
                            const lData = await fetchLyricWithFallback(matchedQqItem, 'tencent');
                            const parsed = detectAndParseLyrics(lData);
                            if (parsed.translations?.length > 0) translations = parsed.translations;
                            if (parsed.romaji?.length > 0) romaji = parsed.romaji;
                        }
                    } catch (e) { logWarn('lyricSource', e); }
                };

                if (targetSource === 'kuwo') {
                    /* ===== 酷我音乐歌词源 ===== */
                    if (requireWord) return { originals: [], translations: [], romaji: [] };
                    const kwId = (currentSongData && platformKeyOf(currentSongData.source) === 'kuwo') ? currentSongData.id : null;
                    const [kwRes] = await Promise.all([
                        fetchKuwoLyric({ song: songTitle, singer: songArtist, id: kwId, duration: refDurSec }, { allowCrossFallback: false }),
                        fetchExtraTransAndRomaAsync()
                    ]);
                    if (kwRes && kwRes.parsedList && kwRes.parsedList.length > 0) {
                        originals = kwRes.parsedList;
                    }
                } else if (targetSource === 'kugou') {
                    /* ===== 酷狗音乐 KRC 逐字歌词源 ===== */
                    const kgRes = await fetchKugouLyric({
                        song: songTitle,
                        singer: songArtist,
                        duration: refDurSec
                    }, { referenceLines: refLines });
                    if (kgRes && kgRes.parsedList && kgRes.parsedList.length > 0 && acceptUpgradedLines(kgRes.parsedList)) {
                        originals = kgRes.parsedList;
                        if (!skipExtraTrans) await fetchExtraTransAndRomaAsync();
                    }
                } else if (targetSource === 'amll') {
                    /* ===== AMLL TTML DB ===== */
                    const AMLL_BASE = 'https://amll-ttml-db.stevexmh.net';
                    const amllFetch = (url) => fetch(`/proxy?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(4000) });

                    const curPlat = platformKeyOf(currentSongData.source || '');
                    const tryList = [];
                    if (curPlat === 'netease' && currentSongData.id) tryList.push({ platform: 'ncm', id: String(currentSongData.id) });
                    if (curPlat === 'tencent' && (currentSongData.id || currentSongData.mid)) tryList.push({ platform: 'qq', id: String(currentSongData.id || currentSongData.mid) });
                    try {
                        const [nList, qList] = await Promise.all([
                            searchPlatformSongCandidates('netease', songTitle, songArtist, { durationSec: refDurSec }),
                            searchPlatformSongCandidates('tencent', songTitle, songArtist, { durationSec: refDurSec })
                        ]);
                        for (const it of nList.slice(0, 2)) if (it?.id) tryList.push({ platform: 'ncm', id: String(it.id) });
                        for (const it of qList.slice(0, 2)) if (it?.id) tryList.push({ platform: 'qq', id: String(it.id) });
                    } catch (e) { logWarn('lyricSource', e); }

                    const seenIds = new Set();
                    for (const target of tryList) {
                        const tKey = `${target.platform}:${target.id}`;
                        if (seenIds.has(tKey)) continue;
                        seenIds.add(tKey);
                        try {
                            const yrcRes = await amllFetch(`${AMLL_BASE}/${target.platform}/${target.id}?format=yrc`);
                            if (yrcRes.ok) {
                                const yrcText = await yrcRes.text();
                                if (yrcText && yrcText.trim() && yrcText.includes('[')) {
                                    const normalizedYrc = yrcText.replace(/\s+(?=\[\d+,\d+\])/g, '\n');
                                    const candLines = parseNeteaseYrc(normalizedYrc);
                                    if (acceptUpgradedLines(candLines)) {
                                        originals = candLines;
                                        break;
                                    }
                                }
                            }
                        } catch (e) { logWarn('lyricSource', e); }
                    }
                    if (originals.length > 0 && !skipExtraTrans) await fetchExtraTransAndRomaAsync();
                } else if (targetSource === 'lrclib') {
                    /* ===== LRCLIB 开源歌词库（仅逐行） ===== */
                    if (requireWord) return { originals: [], translations: [], romaji: [] };
                    const q = new URLSearchParams({
                        track_name: songTitle,
                        artist_name: songArtist
                    });
                    const lrcRes = await fetch(`https://lrclib.net/api/get?${q.toString()}`, { signal: AbortSignal.timeout(4000) });
                    if (lrcRes.ok) {
                        const json = await lrcRes.json();
                        if (json.syncedLyrics) {
                            originals = parseLrc(json.syncedLyrics).map(l => ({ start: l.time, end: l.time + 4000, original: l.text }));
                        } else if (json.plainLyrics) {
                            originals = [{ start: 0, end: 300000, original: json.plainLyrics }];
                        }
                    }
                    if (originals.length > 0 && !skipExtraTrans) await fetchExtraTransAndRomaAsync();
                } else {
                    /* ===== 网易云 / QQ 音乐：优先直查当前曲目自有 ID，再逐个核对候选逐字歌词 ===== */
                    const known = knownLyricTrack(targetSource);
                    const candidateIds = known && (!requireWord || targetSource !== currentLyricSource()) ? [known] : [];
                    const searchList = candidateIds.length ? [] :
                        await searchPlatformSongCandidates(targetSource, songTitle, songArtist, { durationSec: refDurSec });
                    for (const item of searchList.slice(0, requireWord ? 4 : 3)) {
                        const itemId = item.id ? String(item.id) : '';
                        const itemMid = item.mid || '';
                        if (requireWord && known && ((itemId && known.id === itemId) || (itemMid && known.mid === itemMid))) continue;
                        if (candidateIds.some(c => (c.id && c.id === itemId) || (c.mid && c.mid === itemMid))) continue;
                        candidateIds.push({ id: itemId, mid: itemMid, song: item.song, singer: item.singer, source: targetSource });
                    }
                    let lineFallbackParsed = null;
                    for (const cand of candidateIds) {
                        let lyricData = null;
                        if (requireWord) {
                            /* 自动升级快速路径：直查 QRC / YRC 接口，避免单曲误进 15-35s 跨源超时链 */
                            if (targetSource === 'tencent') {
                                lyricData = await fetchQQQrcLyric(cand.id || cand.mid);
                            } else if (targetSource === 'netease') {
                                const ne = await fetchVendorLyric('netease', cand.id);
                                if (ne && ne.yrc) lyricData = ne;
                            }
                            if (!lyricData && cand.id) {
                                try {
                                    const vkRes = await fetch(`${API_BASE}/${targetSource}/lyric?id=${encodeURIComponent(cand.id)}`, { signal: AbortSignal.timeout(2500) }).then(r => r.json());
                                    if (vkRes && vkRes.code === 200 && vkRes.data && vkRes.data.yrc) {
                                        lyricData = vkRes.data;
                                    }
                                } catch (e) { logCatch('lyricSources', e); }
                            }
                        } else {
                            lyricData = await fetchLyricWithFallback(cand, targetSource, { exactOnly: true });
                        }
                        if (!lyricData) continue;
                        const parsed = detectAndParseLyrics(lyricData);
                        if (parsed && parsed.originals && parsed.originals.length > 0) {
                            if (hasRealWordTiming(parsed.originals) && acceptUpgradedLines(parsed.originals)) {
                                originals = parsed.originals;
                                translations = parsed.translations;
                                romaji = parsed.romaji;
                                break;
                            }
                            if (!requireWord && !lineFallbackParsed && acceptUpgradedLines(parsed.originals)) lineFallbackParsed = parsed;
                        }
                    }
                    if (!requireWord && originals.length === 0 && lineFallbackParsed) {
                        originals = lineFallbackParsed.originals;
                        translations = lineFallbackParsed.translations;
                        romaji = lineFallbackParsed.romaji;
                    }
                }

                if (!originals || originals.length === 0) {
                    return { originals: [], translations: [], romaji: [] };
                }

                return { originals, translations, romaji };
            } catch (err) {
                logError('lyricSources', '抓取歌词来源失败:', err);
                return { originals: [], translations: [], romaji: [] };
            }
        }

function applyLyricSourceResult(targetSource, parts, opts = {}) {
            const originals = (parts && parts.originals) || [];
            if (!originals.length) return false;
            // 自动增强已逐句核对并复制了原词，不得再拿候选原文、译文和时间轴替换整首。
            const automatic = opts.upgradeRate != null;
            if (automatic && lyricSourceOverride) return false;
            if (!automatic) {
                lyricSourceOverride = targetSource;
                globalThis.lyricSourceOverride = targetSource;
            }
            lyrics = automatic ? originals : mergeLyrics(originals, parts.translations, parts.romaji);
            activeLineIndex = -1;
            aiEmotionWords = [];
            renderLyrics(lyrics);
            updateLineTimes();
            updateLyricsHighlight();
            if (!opts.silent) {
                showToast(opts.toastText || (opts.upgradeRate != null
                    ? `${translatePhrase('已为原词补充逐字时间')} (${SOURCE_NAMES[targetSource] || targetSource} · ${Math.round((opts.upgradeRate || 0) * 100)}%)`
                    : `已切换到 ${(SOURCE_NAMES[targetSource] || targetSource)} 歌词`));
            }
            try {
                if (typeof window !== 'undefined' && window.Aria?.stagePanel?.refresh) {
                    window.Aria.stagePanel.refresh();
                }
            } catch (e) { logCatch('lyricSources', e); }
            /* 切换歌词源后自动触发 AI 情感词分析 */
            if (typeof triggerAiAnalysisIfNeeded === 'function') {
                triggerAiAnalysisIfNeeded();
            }
            return true;
        }

/* 来源显示名（切换提示与自动升级提示共用，别再各写一份） */
const SOURCE_NAMES = { tencent: 'QQ音乐', netease: '网易云音乐', kuwo: '酷我音乐', kugou: '酷狗音乐 (KRC)', amll: 'AMLL', lrclib: 'LRCLIB' };

async function switchLyricSource(targetSource) {
            if (!targetSource) { showLyricSourceModal(); return false; }
            if (!currentSongData || !currentSongData.title) { showToast('请先播放歌曲'); return false; }
            const sourceName = SOURCE_NAMES[targetSource] || targetSource;
            const gen = playbackGeneration;
            try {
                const parts = await fetchLyricLinesFromSource(targetSource);
                if (gen !== playbackGeneration) return false;
                if (!parts.originals || parts.originals.length === 0) {
                    showToast(`切换失败：未从${sourceName}获取到有效歌词`);
                    return false;
                }
                return applyLyricSourceResult(targetSource, parts);
            } catch (err) {
                if (gen !== playbackGeneration) return false;
                logError('lyricSources', '切换歌词来源失败:', err);
                showToast(`切换歌词失败: ${err.message || '网络超时'}`);
                return false;
            }
        }

if (typeof window !== 'undefined') {
            window.switchLyricSource = switchLyricSource;
            window.debugEmotionWords = function() {
                logInfo('lyricSources', '=== 调试信息 ===');
                logInfo('lyricSources', 'currentSongData:', currentSongData);
                logInfo('lyricSources', 'aiEmotionWords:', aiEmotionWords);
                logInfo('lyricSources', 'lyrics行数:', lyrics?.length);
                logInfo('lyricSources', 'wordElementsByLine长度:', wordElementsByLine?.length);
                logInfo('lyricSources', 'lyricLines元素数量:', typeof document !== 'undefined' ? document.querySelectorAll('.lyric-line').length : 0);
                logInfo('lyricSources', 'lrc-original元素数量:', typeof document !== 'undefined' ? document.querySelectorAll('.lrc-original').length : 0);
                logInfo('lyricSources', 'lrc-emotion-word元素数量:', typeof document !== 'undefined' ? document.querySelectorAll('.lrc-emotion-word').length : 0);
                logInfo('lyricSources', 'isAiAnalyzing:', isAiAnalyzing);
                logInfo('lyricSources', 'aiThemeCache大小:', Object.keys(aiThemeCache).length);
                logInfo('lyricSources', '缓存键:', Object.keys(aiThemeCache).slice(0, 5));
            };
        }

/* ★ 把「抓某来源的歌词」和「把某来源的歌词装上界面」交给自动升级分片（293）。
   方向刻意是 170→293：反过来会成环（20→293→170→20）。 */
bindSourceAccessors(fetchLyricLinesFromSource, applyLyricSourceResult);

export { applyLyricSourceResult, fetchLyricLinesFromSource, lyricSourceProbeCache, probeLyricSourcesAvailability, renderSourceBadges, showLyricSourceModal, switchLyricSource };
