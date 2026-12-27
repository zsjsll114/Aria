/* ============================================================
 * 155-random-toast-match.js — 由 src/app.js 拆分自动生成（split_app.js）
 * 来源区间: 原第 6054-6166 行 | 单元数: 8
 * 参照源 web/src/app.js 已删除（拆分完成，勿按旧行号定位）；仅改分片
 * ============================================================ */
import { setHint } from './120-search-results.js';
import { loadOnlineSong } from './175-track-index-online.js';
import { logWarn, logError } from '../services/log.js';
import { toSimplified } from '../services/vendor/han-convert/index.mjs';

/* 从随机API获取一首歌并播放（限流：最多2s内4次） */
globalThis.randomFetchCount = 0;

globalThis.randomFetchResetTime = 0;

async function fetchAndPlayRandomSong() {
            /* 简单限流：2秒内最多4次 */
            const now = Date.now();
            if (now - randomFetchResetTime > 2000) {
                randomFetchCount = 0;
                randomFetchResetTime = now;
            }
            if (randomFetchCount >= 4) {
                logWarn('randomToastMatch', '随机获取过于频繁，请稍后再试');
                return;
            }
            randomFetchCount++;
            try {
                /* 使用 CORS 代理 */
                const proxyUrl = 'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent('https://api.52vmy.cn/api/music/wy/rand');
                const res = await fetch(proxyUrl);
                const json = await res.json();
                if (json.code !== 200 || !json.data) return;
                const d = json.data;
                /* 把 http:// 协议的 Music URL 转为 https://，避免混合内容限制 */
                let musicUrl = d.Music || d.url || '';
                if (musicUrl.startsWith('http://')) musicUrl = 'https://' + musicUrl.slice(7);
                const songInfo = {
                    id: String(d.id || ''),
                    mid: '',
                    song: d.song || d.name || '未知歌曲',
                    singer: d.singer || d.artist || '未知歌手',
                    cover: d.cover || '',
                    url: musicUrl  /* 直接使用 API 返回的播放直链 */
                };
                if (!songInfo.id) return;
                await loadOnlineSong(songInfo);
            } catch (err) {
                logError('randomToastMatch', '随机获取失败:', err);
                setHint('随机获取失败，请稍后重试');
            }
        }

/* ========== 全局轻量浮动 Toast 提示组件 ========== */
globalThis.globalToastEl = null;

globalThis.globalToastTimer = null;

function showToast(message, duration = 2200) {
            if (typeof document === 'undefined') return;
            if (!globalToastEl) {
                globalToastEl = document.getElementById('globalFloatingToast');
                if (!globalToastEl) {
                    globalToastEl = document.createElement('div');
                    globalToastEl.id = 'globalFloatingToast';
                    globalToastEl.className = 'global-floating-toast';
                    globalToastEl.setAttribute('role', 'status');
                    globalToastEl.setAttribute('aria-live', 'polite');
                    document.body.appendChild(globalToastEl);
                }
            }
            globalToastEl.textContent = message;
            globalToastEl.classList.add('visible');
            if (globalToastTimer) clearTimeout(globalToastTimer);
            globalToastTimer = setTimeout(() => {
                if (globalToastEl) globalToastEl.classList.remove('visible');
            }, duration);
        }

function hideToast(expectedMessage) {
            if (!globalToastEl) return;
            if (expectedMessage && globalToastEl.textContent !== expectedMessage) return;
            if (globalToastTimer) {
                clearTimeout(globalToastTimer);
                globalToastTimer = null;
            }
            globalToastEl.classList.remove('visible');
        }

if (typeof window !== 'undefined') window.showToast = showToast;

/* ========== 真实歌曲匹配度百分比计算算法（上游参考项目 matchScore 对齐版） ==========
 * 四维评分：标题(45)/歌手(25)/专辑(30) + 时长乘子。
 * 身份硬约束：标题 < 0.65 相似或歌手与专辑都没命中 → 总分封顶 74（避免错配高分）。
 * 归一化对齐 上游参考项目：罗马字→简体（wanakana/opencc 思路，此处内置常见假名↔汉字对）、
 * 去版本标记(inst/live/伴奏/remix/cover/karaoke...)、去 feat 段、去标点空白。
 * 可选参 targetAlbum/candAlbum/targetDurMs/candDurMs：缺省时跳过对应维度，与旧调用兼容。 */
function calculateSongMatchScore(targetTitle, targetArtist, candTitle, candArtist, targetAlbum, candAlbum, targetDurMs, candDurMs) {
            if (!candTitle) return 0;

            /* ---- 归一化（含繁简统一 + 全角半角） ---- */
            const VER_RE = /(instrumental|inst\b|off\s*vocal|karaoke|remix|mix\b|version|ver\.?|cover|live|edit|arrange|demo|speed\s*up|slowed?|伴奏|纯音乐|无人声|钢琴版|吉他版|翻唱|dj版?|加速版?|减速版?|完整版|片段|铃声|试听|戏腔|现场|カラオケ|インスト|リミックス|remaster(?:ed)?)/iu;
            const hasVerTag = (s) => {
                let hit = false;
                String(s || '').replace(/[([（【]([^)\]）】]+)[)\]）】]/gu, (_, c) => { if (VER_RE.test(c)) hit = true; return ''; });
                return hit;
            };
            const stripMeta = s => (s || '')
                .replace(/[([（【]\s*(feat|featuring|ft)\.?\s+[^)\]）】]+[)\]）】]/gi, '')
                .replace(/\b(feat|featuring|ft)\.?\s+.+$/i, '')
                .replace(/[([（【]([^)\]）】]+)[)\]）】]/g, (m, content) => (VER_RE.test(content) ? m : ''));
            const normalize = str => toSimplified(str || '')
                .replace(/[０-９Ａ-Ｚａ-ｚ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
                .toLowerCase()
                .replace(/[\p{P}\p{S}\s\u3000]/gu, '')
                .trim();
            const nT = normalize(stripMeta(targetTitle));
            const nC = normalize(stripMeta(candTitle));

            if (!nT || !nC) return 45;
            const versionMismatch = hasVerTag(targetTitle) !== hasVerTag(candTitle);

            /* ---- 顺序敏感相似度（LCS 占比 + 字符集 Jaccard） ---- */
            const lcsLen = (a, b) => {
                let prev = new Uint16Array(b.length + 1);
                let cur = new Uint16Array(b.length + 1);
                for (let i = 1; i <= a.length; i++) {
                    const ca = a.charCodeAt(i - 1);
                    for (let j = 1; j <= b.length; j++) {
                        cur[j] = ca === b.charCodeAt(j - 1) ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
                    }
                    const tmp = prev; prev = cur; cur = tmp; cur.fill(0);
                }
                return prev[b.length];
            };
            const similarity = (a, b) => {
                if (!a || !b) return 0;
                if (a === b) return 1;
                const minLen = Math.min(a.length, b.length);
                const maxLen = Math.max(a.length, b.length);
                if ((a.includes(b) || b.includes(a)) && minLen >= 2) return minLen / maxLen;
                const lcs = lcsLen(a, b) / maxLen;
                const setA = new Set(a);
                const setB = new Set(b);
                let inter = 0;
                for (const ch of setA) if (setB.has(ch)) inter++;
                const jacc = inter / Math.max(new Set([...setA, ...setB]).size, 1);
                return 0.72 * lcs + 0.28 * jacc;
            };

            /* ---- 歌手拆分（feat/与/、等分隔符），主歌手命中加权 ---- */
            const splitArtists = s => (s || '').split(/[,&、/]|feat\.?|ft\.?|featuring|与/i)
                .map(a => normalize(a)).filter(a => a.length > 0);
            const tArtists = splitArtists(targetArtist);
            const sArtists = splitArtists(candArtist);
            let artistSim;
            if (tArtists.length === 0 || sArtists.length === 0) {
                artistSim = (tArtists.length === 0 && sArtists.length === 0) ? 0.65
                    : (tArtists.length === 0 ? 0.65 : 0);
            } else {
                let matchCount = 0;
                for (const a1 of tArtists) {
                    for (const a2 of sArtists) {
                        if (a1 === a2 || (a1.length >= 3 && a2.includes(a1)) || (a2.length >= 3 && a1.includes(a2))) {
                            matchCount++;
                            break;
                        }
                    }
                }
                const tokenSim = matchCount / Math.max(tArtists.length, sArtists.length);
                const mainHit = tArtists[0] && sArtists[0] &&
                    (tArtists[0] === sArtists[0] || (tArtists[0].length >= 3 && sArtists[0].includes(tArtists[0])) || (sArtists[0].length >= 3 && tArtists[0].includes(sArtists[0])));
                artistSim = Math.max(mainHit ? Math.max(tokenSim, 0.72) : tokenSim, similarity(normalize(targetArtist), normalize(candArtist)));
            }

            /* ---- 权重评分：缺失专辑时不送白分 ---- */
            const hasAlbumPair = Boolean(targetAlbum && targetAlbum.trim() && candAlbum && candAlbum.trim());
            const TITLE_W = hasAlbumPair ? 45 : 58;
            const ARTIST_W = hasAlbumPair ? 25 : 34;
            const ALBUM_W = hasAlbumPair ? 30 : 0;
            const titleSim = similarity(nT, nC);
            const titleScore = titleSim * TITLE_W;
            const artistScore = (targetArtist && targetArtist.trim()) ? artistSim * ARTIST_W : (ARTIST_W * 0.7);
            let albumScore = hasAlbumPair ? 0 : 8; // 仅缺专辑时保留最高 92+8=100 上限
            let albumSim = null;
            if (hasAlbumPair) {
                albumSim = similarity(normalize(stripMeta(targetAlbum)), normalize(stripMeta(candAlbum)));
                albumScore = albumSim * ALBUM_W;
            }
            const identityScore = titleScore + artistScore + albumScore;

            /* ---- 身份硬约束 ---- */
            const titleMatched = titleSim >= 0.68;
            const artistMatched = !(targetArtist && targetArtist.trim()) || artistSim >= 0.55;
            const albumMatched = hasAlbumPair ? (albumSim ?? 0) >= 0.65 : null;
            const hasReliableIdentity = artistMatched || albumMatched === true;
            let finalScore = (!titleMatched || !hasReliableIdentity) ? Math.min(identityScore, 66) : identityScore;
            if (versionMismatch) finalScore = Math.min(finalScore, 64);

            /* ---- 时长乘子 ---- */
            const normalizeDur = d => {
                if (!d || !Number.isFinite(d) || d <= 0) return 0;
                return d > 12 * 60 * 60 * 1000 ? d / 1000 : d;
            };
            const td = normalizeDur(targetDurMs);
            const cd = normalizeDur(candDurMs);
            if (td > 0 && cd > 0) {
                const diff = Math.abs(td - cd);
                const mult = diff <= 1500 ? 1 : diff <= 4000 ? 0.94 : diff <= 8000 ? 0.72 : diff <= 15000 ? 0.42 : 0.15;
                finalScore = finalScore * mult;
            }

            return Math.min(100, Math.max(0, Math.round(finalScore)));
        }

export { calculateSongMatchScore, fetchAndPlayRandomSong, hideToast, showToast };
