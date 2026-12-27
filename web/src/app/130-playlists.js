/* ============================================================
 * 130-playlists.js — 由 src/app.js 拆分自动生成（split_app.js）
 * 来源区间: 原第 3871-4691 行 | 单元数: 47
 * 参照源 web/src/app.js 已删除（拆分完成，勿按旧行号定位）；仅改分片
 * ============================================================ */
import { API_BASE } from '../config/constants.js';
import { escapeHtml } from '../utils/formatters.js';
import { songSourceIconHtml } from '../utils/platformIcons.js';
import { beginResolveTrace, recordResolveHit } from '../services/playSource.js';
import { parseLrc } from '../parsers/lrcParser.js';
import { detectAndParseLyrics, mergeLyrics } from '../parsers/lyricMerger.js';
import { hasRealWordTiming } from '../parsers/wordTiming.js';
import { alignWordCandidate, lyricMatchRate } from '../parsers/lyricMatch.js';
import { fetchKugouLyric, fetchLyricWithFallback, intervalToSec, rankCrossSourceCandidates, searchCrossSourceCandidates } from '../services/musicApi.js';
import { parseEnhancedLrc, convertToEnhancedLrc } from '../services/enhancedLrcConverter.js';
import { calculateLyricMatchScore } from '../services/lyricMatcher.js';
import { generatePlaylistId, getPlaylists, savePlaylists, setPlaylistsSyncHook } from '../services/playlistService.js';
import { localMusicManager } from './10-config-state.js';
import { audio, renderLyrics } from './20-lyrics-render.js';
import { favoritesOverlay, songArtistEl, songTitleEl } from './30-dom-refs.js';
import { acceptsTrackLyrics, beginTrackPlayback, getLyricOffset, updateLineTimes, updateLyricOffsetUI } from './40-playback-state.js';
import { updateLyricsHighlight } from './57-wordcloud-camera.js';
import { CTX_ICONS, showCtxConfirm, showCtxMenu } from './80-context-menu.js';
import { setBlurBackground, setCoverImage } from './100-cover-background.js';
import { getFavoriteKeySet, getFavorites, makeSongKey, setHint, toggleFavCore, updateFavoriteBtn } from './120-search-results.js';
import { renderFavoritesList } from './125-favorites.js';
import { closePlaylists, loadPlaylistTrack } from './135-crossfade.js';
import { loadOnlineSong } from './175-track-index-online.js';
import { debouncedSaveConfigToBackend, getStreamCachedAudioUrl } from './180-boot-config.js';
/* ★ 自建平台歌单（网易云/酷狗/QQ）接入歌单页 */
import { fetchStatus, selfhostEnabled, selfhostPlaylists, selfhostPlaylistSongs, selfhostCreatePlaylist, selfhostDeletePlaylist, selfhostPlaylistMutateTracks } from './selfhost-runtime.js';
import { buildCollectionQueue, enqueueTrack, insertNextAndPlay } from '../core/playlistQueue.js';
import { buildPlaylistGalleryItems, extractPreviewTracks, loadGalleryPrefs, pickDeterministicRgb, rgbTupleToCssVar } from '../core/playlistGallery.js';
import { mountPlaylistGallery } from '../ui/playlistGalleryView.js';
import { animateGalleryReturn, bindUniversalSleeveEffects, enhanceDetailContainer, mountUniversalGalleryControls } from '../ui/playlistDetailShell.js';
import { collectCoverUrls, preloadImages, registerRoutePrewarmer } from '../services/hubPreloader.js';
import { logWarn, logCatch } from '../services/log.js';

/* ===== 平台来源图标（内联品牌 SVG；供各歌单/队列列表复用） ===== */
Aria.__platformIconHTML = (sourceOrSong, size, fallbackSource) => songSourceIconHtml(sourceOrSong, size || 13, fallbackSource || '');

/* ========== 歌单系统 ========== */
const playlistsOverlay = typeof document !== 'undefined' ? document.getElementById('playlistsOverlay') : null;

const playlistsListEl = typeof document !== 'undefined' ? document.getElementById('playlistsList') : null;

/* ★ 歌单面包屑共享滚动容器：7+ 种视图共用 #playlistsList，
   切换视图必须重置 scrollTop（AGENTS.md 硬约束 #4，与 258 的 resetRankScroll 同款双 rAF 兜底） */
function resetListScroll() {
    if (!playlistsListEl) return;
    if (playlistsListEl.scrollTop !== 0) playlistsListEl.scrollTop = 0;
    requestAnimationFrame(() => { try { if (playlistsListEl) playlistsListEl.scrollTop = 0; } catch { /* ignore */ } });
}
if (typeof window !== 'undefined') window.resetListScroll = resetListScroll;

/* ★ 歌单弹窗头部上下文按钮（AI 分析 / 保存队列为歌单）：在具体歌曲列表视图（自建歌单/vendor平台歌单）显示。
   歌单主页面显示的是一个个歌单卡片，非详情视图一律隐藏。 */
function syncPlaylistHeaderCtxBtns() {
  const isSongsList = (playlistViewMode === 'detail' || playlistViewMode === 'selfplat-songs');
  if (playlistSaveQueueBtn) playlistSaveQueueBtn.style.display = (playlistViewMode === 'detail') ? '' : 'none';
  const aiBtn = typeof document !== 'undefined' ? document.getElementById('playlistAiAnalyzeBtn') : null;
  if (aiBtn) aiBtn.style.display = (isSongsList && currentPlaylistId !== '__local_music__') ? '' : 'none';
}
Aria.__syncPlaylistHeaderCtxBtns = syncPlaylistHeaderCtxBtns;

/* ★ 自建平台视图竞态闸：任何切入非自建平台视图的函数先递增 selfPlatSeq，
   让飞行中的 renderSelfPlatList/renderSelfPlatSongs await 落地后因 token 不符而放弃渲染。
   此前只在自建平台视图之间互斥，返回主页面不递增 → QQ 歌单列表请求落地时覆盖了
   已渲染的歌单主页面（标题"歌单"+内容却是平台歌单，且返回键已隐藏无法再返回）。 */
function invalidateSelfPlatRenders() { selfPlatSeq++; }

const playlistsHintEl = typeof document !== 'undefined' ? document.getElementById('playlistsHint') : null;

const playlistsTitleEl = typeof document !== 'undefined' ? document.getElementById('playlistsTitle') : null;

const playlistBackBtn = typeof document !== 'undefined' ? document.getElementById('playlistBackBtn') : null;

const playlistCreateBox = typeof document !== 'undefined' ? document.getElementById('playlistCreateBox') : null;

const playlistNameInput = typeof document !== 'undefined' ? document.getElementById('playlistNameInput') : null;

const playlistCreateToggleBtn = typeof document !== 'undefined' ? document.getElementById('playlistCreateToggleBtn') : null;

const playlistCreateConfirmBtn = typeof document !== 'undefined' ? document.getElementById('playlistCreateConfirmBtn') : null;

const playlistSaveQueueBtn = typeof document !== 'undefined' ? document.getElementById('playlistSaveQueueBtn') : null;

const playlistImportToggleBtn = typeof document !== 'undefined' ? document.getElementById('playlistImportToggleBtn') : null;

const importPlaylistOverlay = typeof document !== 'undefined' ? document.getElementById('importPlaylistOverlay') : null;

const importPlaylistCloseBtn = typeof document !== 'undefined' ? document.getElementById('importPlaylistCloseBtn') : null;

const importUrlInput = typeof document !== 'undefined' ? document.getElementById('importUrlInput') : null;

const importConfirmBtn = typeof document !== 'undefined' ? document.getElementById('importConfirmBtn') : null;

const importHintEl = typeof document !== 'undefined' ? document.getElementById('importHint') : null;

const importProgressWrap = typeof document !== 'undefined' ? document.getElementById('importProgressWrap') : null;

const importProgressFill = typeof document !== 'undefined' ? document.getElementById('importProgressFill') : null;

const importProgressText = typeof document !== 'undefined' ? document.getElementById('importProgressText') : null;

const addToPlaylistOverlay = typeof document !== 'undefined' ? document.getElementById('addToPlaylistOverlay') : null;

const addToPlaylistListEl = typeof document !== 'undefined' ? document.getElementById('addToPlaylistList') : null;

const addToPlaylistHintEl = typeof document !== 'undefined' ? document.getElementById('addToPlaylistHint') : null;

const playlistsCloseBtn = typeof document !== 'undefined' ? document.getElementById('playlistsCloseBtn') : null;

const addToPlaylistCloseBtn = typeof document !== 'undefined' ? document.getElementById('addToPlaylistCloseBtn') : null;

/* 歌单持久化已抽离至 services/playlistService.js（此处注入后端防抖同步钩子） */
setPlaylistsSyncHook(() => {
    if (typeof debouncedSaveConfigToBackend === 'function') debouncedSaveConfigToBackend();
});

/* 通用 FLIP 拖拽排序管理器（支持丝滑平滑过渡动效） */
let _currentDraggingEl = null;
function _bindFlipDrag(container, itemSelector, onReorder) {
    if (!container) return;
    
    container.ondragstart = (e) => {
        const item = e.target.closest(itemSelector);
        if (!item || item.dataset.pid === '__now_playing__' || item.dataset.pid === '__local_music__') return;
        _currentDraggingEl = item;
        item.classList.add('dragging');
        if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', '');
        }
    };

    container.ondragover = (e) => {
        e.preventDefault();
        if (!_currentDraggingEl) return;
        const target = e.target.closest(itemSelector);
        if (!target || target === _currentDraggingEl || target.dataset.pid === '__now_playing__' || target.dataset.pid === '__local_music__') return;

        /* FLIP: First - 记录位移前所有卡片的几何 Top 坐标 */
        const items = Array.from(container.querySelectorAll(itemSelector));
        const firstPositions = new Map();
        items.forEach(el => firstPositions.set(el, el.getBoundingClientRect().top));

        /* 确定插入位置 */
        const rect = target.getBoundingClientRect();
        const isAfter = (e.clientY - rect.top) > (rect.height / 2);
        container.insertBefore(_currentDraggingEl, isAfter ? target.nextSibling : target);

        /* FLIP: Last, Invert, Play - 驱动非拖拽卡片顺滑位移过渡 */
        items.forEach(el => {
            if (el === _currentDraggingEl) return;
            const firstTop = firstPositions.get(el);
            const lastTop = el.getBoundingClientRect().top;
            const deltaY = firstTop - lastTop;
            if (deltaY !== 0) {
                el.style.transition = 'none';
                el.style.transform = `translateY(${deltaY}px)`;
                requestAnimationFrame(() => {
                    el.style.transition = 'transform 0.25s cubic-bezier(0.2, 0, 0, 1)';
                    el.style.transform = '';
                });
            }
        });
    };

    container.ondragend = () => {
        if (!_currentDraggingEl) return;
        _currentDraggingEl.classList.remove('dragging');
        _currentDraggingEl.style.transform = '';
        _currentDraggingEl = null;
        if (typeof onReorder === 'function') {
            onReorder();
        }
    };
}

/* generatePlaylistId 已由 services/playlistService.js 提供 */

/* 创建新歌单 */
function createPlaylist(name) {
            name = name.trim();
            if (!name) { playlistsHintEl.textContent = '请输入歌单名称'; return false; }
            const playlists = getPlaylists();
            if (playlists.some(p => p.name === name)) {
                playlistsHintEl.textContent = '已存在同名歌单';
                return false;
            }
            playlists.unshift({
                id: generatePlaylistId(),
                name: name,
                cover: '',
                songs: [],
                createdAt: Date.now()
            });
            savePlaylists(playlists);
            renderPlaylistsView();
            return true;
        }

/* 保存当前播放队列为新歌单 */
globalThis.saveQueueMode = false;

function saveQueueAsPlaylist(name) {
            name = name.trim();
            if (!name) { playlistsHintEl.textContent = '请输入歌单名称'; return false; }
            if (playlist.length === 0) { playlistsHintEl.textContent = '播放队列为空'; return false; }
            const playlists = getPlaylists();
            if (playlists.some(p => p.name === name)) {
                playlistsHintEl.textContent = '已存在同名歌单';
                return false;
            }
            const songs = playlist.map(track => ({
                key: track.key || makeSongKey({ source: track.source, id: track.id, url: track.url, title: track.title }),
                title: track.title || '未知歌曲',
                artist: track.artist || '未知歌手',
                cover: track.cover || '',
                source: track.source || '',
                id: track.id || '',
                mid: track.mid || '',
                url: track.url || ''
            }));
            playlists.unshift({
                id: generatePlaylistId(),
                name: name,
                cover: (songs[0] && songs[0].cover) || '',
                songs: songs,
                createdAt: Date.now()
            });
            savePlaylists(playlists);
            renderPlaylistsView();
            playlistsHintEl.textContent = `已保存 ${songs.length} 首歌曲到「${name}」`;
            return true;
        }

/* 删除歌单 */
function deletePlaylist(playlistId) {
            let playlists = getPlaylists();
            playlists = playlists.filter(p => p.id !== playlistId);
            savePlaylists(playlists);
            renderPlaylistsView();
        }

/* 重命名歌单（内联输入框） */
function renamePlaylist(playlistId) {
            const playlists = getPlaylists();
            const pl = playlists.find(p => p.id === playlistId);
            if (!pl) return;
            /* 找到歌单名称的 DOM 元素 */
            const itemEl = playlistsListEl.querySelector(`.playlist-item[data-pid="${CSS.escape(playlistId)}"]`);
            if (!itemEl) return;
            const nameEl = itemEl.querySelector('.playlist-name');
            if (!nameEl) return;
            /* 替换为输入框 */
            const input = document.createElement('input');
            input.type = 'text';
            input.className = 'playlist-name-input';
            input.value = pl.name;
            input.maxLength = 30;
            nameEl.replaceWith(input);
            input.focus();
            input.select();
            /* 确认重命名 */
            let confirmed = false;
            function confirmRename() {
                if (confirmed) return;
                confirmed = true;
                const trimmed = input.value.trim();
                const newPlaylists = getPlaylists();
                const newPl = newPlaylists.find(p => p.id === playlistId);
                if (!newPl || !trimmed || trimmed === pl.name) {
                    /* 取消或无变化，恢复原名称 */
                    const span = document.createElement('div');
                    span.className = 'playlist-name';
                    span.textContent = pl.name;
                    input.replaceWith(span);
                    return;
                }
                if (newPlaylists.some(p => p.name === trimmed)) {
                    /* 同名，提示并保持输入框 */
                    confirmed = false;
                    playlistsHintEl.textContent = '已存在同名歌单';
                    input.focus();
                    input.select();
                    return;
                }
                newPl.name = trimmed;
                savePlaylists(newPlaylists);
                playlistsHintEl.textContent = '';
                renderPlaylistsView();
            }
            input?.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && !e.isComposing) { // ★ IME 守卫
                    e.preventDefault();
                    input.blur();
                } else if (e.key === 'Escape') {
                    confirmed = true;
                    const span = document.createElement('div');
                    span.className = 'playlist-name';
                    span.textContent = pl.name;
                    input.replaceWith(span);
                }
            });
            input?.addEventListener('blur', confirmRename);
        }

/* 歌单右键菜单 */
playlistsListEl?.addEventListener('contextmenu', (e) => {
            const item = e.target.closest('.playlist-item[data-pid]');
            if (!item) return;
            const pid = item.dataset.pid;
            /* "当前播放" 不提供右键菜单 */
            if (pid === '__now_playing__') return;
            e.preventDefault();
            const pl = getPlaylists().find(p => p.id === pid);
            if (!pl) return;
            const items = [
                { key: 'rename', label: '重命名', icon: CTX_ICONS.rename, onClick: () => renamePlaylist(pid) },
                { key: 'delete', label: '删除', icon: CTX_ICONS.trash, danger: true, onClick: () => {
                    showCtxConfirm('删除歌单', `确定要删除歌单「${pl.name}」吗？此操作无法撤销。`, () => deletePlaylist(pid));
                }}
            ];
            showCtxMenu(items, e.clientX, e.clientY);
        });

/* 阻止歌单区域的默认右键菜单 */
playlistsListEl?.addEventListener('contextmenu', (e) => {
            if (!e.target.closest('.playlist-item[data-pid]')) return;
            e.preventDefault();
        }, true);

/* 待加入歌单的目标歌曲（避免从队列/榜单/搜索/歌手页点「添加到歌单」时污染全局 currentSongData） */
let _pendingAddSong = null;
let _pendingAddSongKey = '';

function setPendingAddToPlaylistSong(song, key) {
            if (song && typeof song === 'object') {
                _pendingAddSong = song;
                _pendingAddSongKey = key || makeSongKey(song);
            } else {
                _pendingAddSong = null;
                _pendingAddSongKey = '';
            }
        }

function clearPendingAddToPlaylistSong() {
            _pendingAddSong = null;
            _pendingAddSongKey = '';
        }

function _resolveAddTarget() {
            if (_pendingAddSong) return { song: _pendingAddSong, key: _pendingAddSongKey || makeSongKey(_pendingAddSong) };
            return { song: currentSongData, key: currentSongKey };
        }

/* 向歌单添加歌曲（优先使用显式目标，否则回退当前播放曲目） */
function addToPlaylist(playlistId) {
            const { song: targetSong, key: songKey } = _resolveAddTarget();
            if (!targetSong) { addToPlaylistHintEl.textContent = '请先播放歌曲'; return; }
            const playlists = getPlaylists();
            const pl = playlists.find(p => p.id === playlistId);
            if (!pl) return;
            if (pl.songs.some(s => s.key === songKey)) {
                addToPlaylistHintEl.textContent = '该歌曲已在歌单中';
                return;
            }
            pl.songs.push({
                key: songKey,
                title: targetSong.title,
                artist: targetSong.artist,
                cover: targetSong.cover || '',
                source: targetSong.source || '',
                id: targetSong.id || '',
                mid: targetSong.mid || '',
                url: targetSong.url || '',
                /* ★ 2026-10-04：MV 关联也要存进歌单 —— 否则「加进歌单 → 以后从歌单播」
                   就只剩关键词搜索这一条路可走（歌曲自带的 MV id 已经丢在收藏那一刻）。 */
                mvVid: targetSong.mvVid || '',
                mvId: targetSong.mvId || '',
                mvHash: targetSong.mvHash || ''
            });
            if (!pl.cover && targetSong.cover) pl.cover = targetSong.cover;
            savePlaylists(playlists);
            addToPlaylistHintEl.textContent = `已添加到「${pl.name}」`;
            if (playlistsOverlay.classList.contains('visible')) renderPlaylistsView();
        }

/* 从歌单移除歌曲 */
function removeFromPlaylist(playlistId, songIndex) {
            const playlists = getPlaylists();
            const pl = playlists.find(p => p.id === playlistId);
            if (!pl) return;
            pl.songs.splice(songIndex, 1);
            if (pl.songs.length > 0) {
                pl.cover = pl.songs[0].cover || '';
            } else {
                pl.cover = '';
            }
            savePlaylists(playlists);
            renderPlaylistDetail(playlistId);
        }

/* 构建快捷入口封面 HTML（优先真实歌曲封面，缺失时回退矢量图标） */
function buildQuickEntryCoverHtml(coverUrl, fallbackSvg, bgStyle) {
  if (coverUrl) {
    return `<div class="playlist-cover has-art"${bgStyle ? ` style="${bgStyle}"` : ''}><img src="${escapeHtml(coverUrl)}" alt="" loading="lazy" decoding="async"></div>`;
  }
  return `<div class="playlist-cover"${bgStyle ? ` style="${bgStyle}"` : ''}><span class="playlist-cover-fallback">${fallbackSvg}</span></div>`;
}

/* 构建自定义歌单封面 HTML（>=4 张不同封面时呈 2×2 四宫格拼贴） */
function buildCustomPlaylistCoverHtml(pl) {
  const seen = [];
  if (pl && pl.cover) seen.push(pl.cover);
  if (pl && Array.isArray(pl.songs)) {
    for (const s of pl.songs) {
      if (s && s.cover && !seen.includes(s.cover)) {
        seen.push(s.cover);
        if (seen.length >= 4) break;
      }
    }
  }
  if (seen.length >= 4) {
    return `<div class="playlist-cover is-mosaic">${seen.slice(0, 4).map((u) => `<img src="${escapeHtml(u)}" alt="" loading="lazy" decoding="async">`).join('')}</div>`;
  }
  if (seen.length >= 1) {
    return `<div class="playlist-cover has-art"><img src="${escapeHtml(seen[0])}" alt="" loading="lazy" decoding="async"></div>`;
  }
  return `<div class="playlist-cover"><span class="playlist-cover-fallback"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg></span></div>`;
}

/* 云端歌单预览条（仅已登录且已缓存卡片的平台展示，直接点击进歌单歌曲） */
function buildCloudPlaylistShelfHtml() {
  const pm = selfPlatMetaCache || {};
  const previews = [];
  ['qq', 'netease', 'kugou'].forEach((src) => {
    if (pm[src] === false) return;
    const cached = selfPlatCardsCache[src];
    if (!cached || !Array.isArray(cached.cards) || !cached.cards.length) return;
    cached.cards.slice(0, 4).forEach((card, idx) => {
      previews.push({ src, card, idx });
    });
  });
  if (!previews.length) return '';
  const shown = previews.slice(0, 8);
  const playSvg = '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.69L9.54 5.98A.998.998 0 0 0 8 6.82z"/></svg>';
  return `
    <div class="pl-cloud-preview-block">
      <div class="pl-sub-label">已同步云端歌单</div>
      <div class="pl-cloud-cards-grid">
        ${shown.map(({ src, card, idx }) => {
          const ui = SELF_PLAT_UI[src] || { name: src, icon: '' };
          const cov = card.cover || '';
          const cntText = card.count > 0 ? `${card.count} 首` : '';
          const galId = `cloud:${src}:${idx}`;
          return `
            <div role="button" tabindex="0" class="pl-cloud-card" data-gal-id="${escapeHtml(galId)}" data-selfplat-card="${escapeHtml(src)}:${idx}">
              <div class="pl-cloud-card-art">
                ${cov
                  ? `<img src="${escapeHtml(cov)}" alt="" loading="lazy" decoding="async">`
                  : `<span class="pl-cloud-card-ph"><img src="${escapeHtml(ui.icon)}" alt=""></span>`}
                <button type="button" class="pl-sleeve-play pl-classic-play" data-gal-play="${escapeHtml(galId)}" title="直接播放全部" aria-label="播放全部">${playSvg}</button>
              </div>
              <div class="pl-cloud-card-name">${escapeHtml(card.name || '未命名歌单')}</div>
              <div class="pl-cloud-card-meta"><span>${escapeHtml(ui.name)}</span>${cntText ? `<span class="pl-meta-sep" aria-hidden="true"></span><span>${escapeHtml(cntText)}</span>` : ''}</div>
            </div>`;
        }).join('')}
      </div>
    </div>`;
}

/* 渲染歌单列表视图 */
let _lastPlHubSig = '';
let _lastPlDynamicAt = 0;

function computePlaylistsHubSig(playlists, recentCount, localCount, nowPlayingCount, nowCover, recentCover, localCover) {
  const pm = selfPlatMetaCache || {};
  const prefs = loadGalleryPrefs();
  const plSig = playlists.map((p) => `${p.id}:${p.name || ''}:${(p.songs && p.songs.length) || 0}:${p.cover || ''}`).join(',');
  const cloudSig = ['netease', 'kugou', 'qq'].map((s) => {
    const c = selfPlatCardsCache[s];
    const n = (c && Array.isArray(c.cards)) ? c.cards.length : 0;
    const h = (c && Array.isArray(c.cards) && c.cards[0]) ? (c.cards[0].name || '') : '';
    return `${s}=${pm[s] ? 1 : (s in pm ? 0 : -1)}:${n}:${h}`;
  }).join('|');
  return `${prefs.viewStyle}:${prefs.density}:${prefs.filter}|${plSig}|r=${recentCount}:${recentCover}|l=${localCount}:${localCover}|n=${nowPlayingCount}:${nowCover}|${cloudSig}`;
}

async function renderPlaylistsView() {
            if (globalThis.Aria) globalThis.Aria.__playlistBackToRoute = '';
            const wasListMode = playlistViewMode === 'list';
            invalidateSelfPlatRenders();
            /* ★ 退出当前歌单自动退出编辑模式，不保留多选状态 */
            globalThis.plMultiEdit = false;
            globalThis.plMultiSel = new Set();
            playlistViewMode = 'list';
            currentPlaylistId = null;
            syncPlaylistHeaderCtxBtns();
            playlistsTitleEl.textContent = '歌单';
            playlistBackBtn.classList.remove('visible');
            playlistCreateBox.style.display = 'none';
            playlistNameInput.value = '';

            /* ★ 同步渲染（本地已有缓存/乐观状态），网络数据后台静默刷新：
               返回/切换歌单视图时立即可见，不再等网络往返 */
            const playlists = getPlaylists();
            const recentList = (typeof window !== 'undefined' && typeof window.getRecentHistory === 'function')
                ? (window.getRecentHistory() || [])
                : [];
            const recentCount = recentList.length;
            const localCount = localSongsCache.length;
            const nowPlayingCount = playlist.length;
            const nowCover = (currentSongData && currentSongData.cover)
                || (Array.isArray(playlist) && playlist.find(t => t && t.cover)?.cover)
                || '';
            const recentCover = (recentList.find(t => t && t.cover) || {}).cover || '';
            const localCover = (localSongsCache.find(t => t && t.cover) || {}).cover || '';

            const hubSig = computePlaylistsHubSig(playlists, recentCount, localCount, nowPlayingCount, nowCover, recentCover, localCover);
            if (wasListMode && _lastPlHubSig === hubSig && playlistsListEl?.querySelector('.pl-hub-shell')) {
                if (Date.now() - _lastPlDynamicAt > 45000) _refreshPlaylistDynamic();
                return;
            }
            _lastPlHubSig = hubSig;
            resetListScroll();
            playlistsListEl?.classList.remove('pl-detail-enhanced', 'pl-uni-aura-host');
            Aria.__clearSongView?.(playlistsListEl, false);   /* 歌单列表视图不套用歌曲卡片布局 */

            const quickSvgPlay = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.69L9.54 5.98A.998.998 0 0 0 8 6.82z"></path></svg>';
            const quickSvgRecent = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"></circle><polyline points="12 7 12 12 15 14"></polyline></svg>';
            const quickSvgLocal = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>';

            const pm = selfPlatMetaCache;
            const SELF_PLAT = {
              netease: { name: '网易云音乐', icon: 'src/img/NeteaseMusicIcon.svg', tint: 'rgba(223, 42, 42, 0.16)' },
              kugou: { name: '酷狗音乐', icon: 'src/img/KugouMusicIcon.svg', tint: 'rgba(0, 163, 232, 0.16)' },
              qq: { name: 'QQ音乐', icon: 'src/img/QQMusicIcon.svg', tint: 'rgba(47, 200, 135, 0.16)' },
            };

            const quickSectionHtml = `
              <section class="pl-hub-section">
                <div class="pl-section-head">
                  <div class="pl-section-title">快捷入口</div>
                  <div class="pl-section-sub">队列、近期常听与本地结构化音乐</div>
                </div>
                <div class="pl-quick-grid">
                  <div class="playlist-item now-playing-entry" data-pid="__now_playing__">
                    ${buildQuickEntryCoverHtml(nowCover, quickSvgPlay, 'background: rgba(var(--aria-accent-rgb), 0.14); color: var(--aria-accent);')}
                    <div class="playlist-info">
                      <div class="playlist-name">当前播放</div>
                      <div class="playlist-meta">${nowPlayingCount > 0 ? `${nowPlayingCount} 首待播曲目` : '队列为空'}</div>
                    </div>
                  </div>
                  <div class="playlist-item recent-entry" data-pid="__recent__">
                    ${buildQuickEntryCoverHtml(recentCover, quickSvgRecent, 'background: rgba(255, 255, 255, 0.08); color: rgba(255, 255, 255, 0.84);')}
                    <div class="playlist-info">
                      <div class="playlist-name">历史播放</div>
                      <div class="playlist-meta" id="recentEntryMeta">${recentCount > 0 ? `${recentCount} 首最近收听` : '暂无播放记录'}</div>
                    </div>
                  </div>
                  <div class="playlist-item local-music-entry" data-pid="__local_music__">
                    ${buildQuickEntryCoverHtml(localCover, quickSvgLocal, 'background: rgba(255, 255, 255, 0.08); color: rgba(255, 255, 255, 0.84);')}
                    <div class="playlist-info">
                      <div class="playlist-name" style="display:flex;align-items:center;gap:6px;">本地音乐 <span class="pl-elrc-tag">E-LRC</span></div>
                      <div class="playlist-meta">${localCount > 0 ? `${localCount} 首结构化单曲` : '点击上传本地音频'}</div>
                    </div>
                  </div>
                </div>
              </section>`;

            const chevronSvg = '<svg class="pl-plat-chevron" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>';
            const cloudSectionHtml = `
              <section class="pl-hub-section">
                <div class="pl-section-head">
                  <div class="pl-section-title">云端平台歌单</div>
                  <div class="pl-section-sub">直连个人云端收藏与自建服务账号</div>
                </div>
                <div class="pl-cloud-plats-grid">
                  ${['qq', 'netease', 'kugou'].map((src) => {
                    const meta = SELF_PLAT[src];
                    const ok = pm ? !!pm[src] : null;
                    const cached = selfPlatCardsCache[src];
                    const countHint = ok && cached && Array.isArray(cached.cards) && cached.cards.length
                      ? `已同步 ${cached.cards.length} 个歌单`
                      : (ok === null ? '点击查看平台歌单' : (ok ? '点击查看我的歌单' : '未登录，点击前往绑定'));
                    const off = ok === false;
                    return `
                      <div class="playlist-item selfplat-entry${off ? ' selfplat-off' : ''}" data-selfplat="${escapeHtml(src)}">
                        <div class="playlist-cover pl-plat-logo-box" style="background: ${meta.tint};">
                          <img src="${escapeHtml(meta.icon)}" alt="" class="pl-plat-svg-logo">
                        </div>
                        <div class="playlist-info">
                          <div class="playlist-name">${escapeHtml(meta.name)}</div>
                          <div class="playlist-meta">${escapeHtml(countHint)}</div>
                        </div>
                        ${chevronSvg}
                      </div>`;
                  }).join('')}
                </div>
                ${buildCloudPlaylistShelfHtml()}
              </section>`;

            const classicPlaySvg = '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.69L9.54 5.98A.998.998 0 0 0 8 6.82z"/></svg>';
            const customCardsHtml = playlists.map((pl) => {
              const name = escapeHtml(pl.name || '未命名歌单');
              const count = pl.songs.length;
              const galId = `pl:${pl.id}`;
              return `
                <div class="playlist-item custom-playlist-item is-poster" draggable="true" data-pid="${escapeHtml(pl.id)}" data-gal-id="${escapeHtml(galId)}">
                  <div class="pl-classic-art-wrap">
                    ${buildCustomPlaylistCoverHtml(pl)}
                    ${count > 0 ? `<button type="button" class="pl-sleeve-play pl-classic-play" data-gal-play="${escapeHtml(galId)}" title="直接播放全部" aria-label="播放全部">${classicPlaySvg}</button>` : ''}
                  </div>
                  <div class="playlist-info">
                    <div class="playlist-name">${name}</div>
                    <div class="playlist-meta">${count} 首歌曲</div>
                  </div>
                  <button class="fav-item-delete" data-del-pl="${escapeHtml(pl.id)}" title="删除歌单">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                      <polyline points="3 6 5 6 21 6"></polyline>
                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                    </svg>
                  </button>
                </div>`;
            }).join('');

            const mineSectionHtml = `
              <section class="pl-hub-section">
                <div class="pl-section-head">
                  <div>
                    <div class="pl-section-title">我的歌单${playlists.length ? ` (${playlists.length})` : ''}</div>
                    <div class="pl-section-sub">支持拖拽排序、链接导入与歌单合并</div>
                  </div>
                </div>
                ${playlists.length ? `
                <div class="pl-poster-grid">
                  ${customCardsHtml}
                </div>` : `
                <div class="pl-mine-empty">暂无自建歌单，可通过上方「新建歌单」或「从链接导入」创建合集</div>`}
              </section>`;

            const classicHtml = `${quickSectionHtml}${cloudSectionHtml}${mineSectionHtml}`;

            const openPlatform = (src) => {
              const known = !!(selfPlatMetaCache && (src in selfPlatMetaCache));
              const okNow = known ? !!selfPlatMetaCache[src] : true;
              if (!okNow) {
                if (typeof setHint === 'function') setHint('请先到「设置 → 自建服务」登录对应平台');
                const ob = typeof document !== 'undefined' ? document.getElementById('openSettingsBtn') : null;
                if (ob) { ob.click(); if (window.switchSettingsTab) setTimeout(() => { try { window.switchSettingsTab('selfhost'); } catch (_e) { logCatch('playlists', _e); } }, 80); }
                return;
              }
              renderSelfPlatList(src);
            };

            const openGalleryItem = (item) => {
              if (!item) return;
              if (item.kind === 'custom') {
                renderPlaylistDetail(item.pid);
              } else if (item.kind === 'cloud' && item.cloudCard) {
                const cached = selfPlatCardsCache[item.src];
                selfPlatState = {
                  src: item.src,
                  cards: (cached && Array.isArray(cached.cards)) ? cached.cards : [item.cloudCard],
                  card: item.cloudCard,
                  sub: item.cloudCard.key,
                  navTitle: item.cloudCard.name || '歌单',
                  songs: [],
                };
                selfPlatReturnTarget = 'hub';
                Aria.__playlistBackHook = handlePlaylistBack;
                renderSelfPlatSongs(item.cloudCard, { backToHub: true });
              } else if (item.kind === 'quick') {
                if (item.quickKind === 'now') renderNowPlayingDetail();
                else if (item.quickKind === 'local') renderLocalMusicDetail();
                else if (item.quickKind === 'recent') {
                  if (typeof Aria.__openRecentDetail === 'function') Aria.__openRecentDetail();
                  else if (typeof window.openRecent === 'function') window.openRecent();
                }
              }
            };

            const fetchCloudItemSongs = async (item) => {
              if (!item || item.kind !== 'cloud' || !item.cloudCard) return [];
              const cacheKey = `${item.src}:${item.cloudCard.key || item.cloudIdx}`;
              if (Array.isArray(selfPlatSongsPreviewCache[cacheKey]) && selfPlatSongsPreviewCache[cacheKey].length) {
                return selfPlatSongsPreviewCache[cacheKey];
              }
              const res = await selfhostPlaylistSongs(item.src, item.cloudCard.key, item.cloudCard);
              if (res && res.ok && Array.isArray(res.list) && res.list.length) {
                selfPlatSongsPreviewCache[cacheKey] = res.list;
                return res.list;
              }
              return [];
            };

            const playGalleryItem = async (item, startIndex = 0) => {
              if (!item) return;
              if (item.kind === 'custom') {
                const curPls = getPlaylists();
                const pl = curPls.find((p) => p.id === item.pid);
                if (!pl || !pl.songs.length) return;
                const safeIdx = Math.max(0, Math.min(pl.songs.length - 1, Number(startIndex) || 0));
                if (safeIdx === 0) {
                  await playEntirePlaylist(item.pid);
                  return;
                }
                const q = buildCollectionQueue(pl.songs, safeIdx);
                if (!q.playlist.length) return;
                playlist = q.playlist;
                currentTrackIndex = q.currentTrackIndex;
                await loadPlaylistTrack(currentTrackIndex);
                return;
              }
              if (item.kind === 'quick') {
                if (item.quickKind === 'now') {
                  if (!playlist.length) return;
                  const safeIdx = Math.max(0, Math.min(playlist.length - 1, Number(startIndex) || 0));
                  currentTrackIndex = safeIdx;
                  await loadPlaylistTrack(safeIdx);
                } else if (item.quickKind === 'recent') {
                  const list = (typeof window !== 'undefined' && typeof window.getRecentHistory === 'function')
                    ? (window.getRecentHistory() || [])
                    : [];
                  if (!list.length) return;
                  const safeIdx = Math.max(0, Math.min(list.length - 1, Number(startIndex) || 0));
                  const q = buildCollectionQueue(list, safeIdx);
                  if (!q.playlist.length) return;
                  playlist = q.playlist;
                  currentTrackIndex = q.currentTrackIndex;
                  await loadPlaylistTrack(currentTrackIndex);
                } else if (item.quickKind === 'local') {
                  if (!localSongsCache.length) return;
                  const safeIdx = Math.max(0, Math.min(localSongsCache.length - 1, Number(startIndex) || 0));
                  const q = buildCollectionQueue(localSongsCache, safeIdx, 'local');
                  if (!q.playlist.length) return;
                  playlist = q.playlist;
                  currentTrackIndex = q.currentTrackIndex;
                  await playLocalMusicSong(playlist[currentTrackIndex]);
                }
                return;
              }
              if (item.kind === 'cloud' && item.cloudCard) {
                if (typeof setHint === 'function') setHint(`正在加载「${item.title}」…`);
                try {
                  const list = await fetchCloudItemSongs(item);
                  if (!list.length) {
                    if (typeof setHint === 'function') setHint('该歌单暂无可播放曲目');
                    return;
                  }
                  const safeIdx = Math.max(0, Math.min(list.length - 1, Number(startIndex) || 0));
                  const q = buildCollectionQueue(list, safeIdx, item.src || '');
                  if (!q.playlist.length) return;
                  playlist = q.playlist;
                  currentTrackIndex = q.currentTrackIndex;
                  await loadPlaylistTrack(currentTrackIndex);
                  if (typeof window.recordRecentPlay === 'function') window.recordRecentPlay(q.playlist[currentTrackIndex]);
                  if (typeof setHint === 'function') setHint(`开始播放「${item.title}」（${q.playlist.length} 首）`);
                } catch (err) {
                  logCatch('playlists', err);
                  if (typeof setHint === 'function') setHint('加载云端歌单失败');
                }
              }
            };

            const galleryItems = buildPlaylistGalleryItems({
              playlists,
              recentList,
              localSongs: localSongsCache,
              nowPlayingList: playlist,
              nowCover,
              recentCover,
              localCover,
              selfPlatMetaCache: pm,
              selfPlatCardsCache,
              selfPlatSongsPreviewCache,
              selfPlatUi: SELF_PLAT,
            });

            const galleryPlatforms = ['qq', 'netease', 'kugou'].map((src) => {
              const meta = SELF_PLAT[src];
              const ok = pm ? !!pm[src] : null;
              const cached = selfPlatCardsCache[src];
              const cnt = (ok && cached && Array.isArray(cached.cards)) ? cached.cards.length : 0;
              return { src, name: meta.name, icon: meta.icon, online: ok, count: cnt };
            });

            const bindCustomReorder = (gridEl) => {
              _bindFlipDrag(gridEl, '.custom-playlist-item', () => {
                const newOrderPids = Array.from(gridEl.querySelectorAll('.custom-playlist-item')).map(el => el.dataset.pid);
                const currentPls = getPlaylists();
                const plMap = new Map(currentPls.map(p => [p.id, p]));
                const reordered = [];
                newOrderPids.forEach(id => {
                  if (plMap.has(id)) reordered.push(plMap.get(id));
                });
                currentPls.forEach(p => {
                  if (!reordered.includes(p)) reordered.push(p);
                });
                savePlaylists(reordered);
              });
            };

            playlistsListEl?.classList.remove('pl-detail-enhanced', 'pl-uni-aura-host');
            mountPlaylistGallery({
              container: playlistsListEl,
              allItems: galleryItems,
              platforms: galleryPlatforms,
              classicHtml,
              onOpenItem: openGalleryItem,
              onPlayItem: (item) => { playGalleryItem(item, 0); },
              onPlayPreviewTrack: (item, trackIndex) => { playGalleryItem(item, trackIndex); },
              onFetchCloudPreview: async (item) => {
                const list = await fetchCloudItemSongs(item);
                return extractPreviewTracks(list, 3);
              },
              onOpenPlatform: openPlatform,
              onCreate: () => playlistCreateToggleBtn?.click(),
              onImport: () => playlistImportToggleBtn?.click(),
              onBindCustomDrag: bindCustomReorder,
              onPrefChanged: () => {
                _lastPlHubSig = '';
                debouncedSaveConfigToBackend();
                renderPlaylistsView();
              },
            });

            playlistsHintEl.textContent = playlists.length > 0
              ? `共 ${playlists.length} 个自建歌单，${localCount} 首本地音乐`
              : '';
            if (!wasListMode) {
              animateGalleryReturn(playlistsListEl?.querySelector('.pl-gal-root') || null);
            }

            /* ★ 后台静默刷新：本地歌曲计数 + 三平台登录状态与歌单封面 */
            _refreshPlaylistDynamic();
        }

/* 自建平台登录状态缓存：{netease:bool, kugou:bool, qq:bool}；null=尚未加载 */
let selfPlatMetaCache = null;
/** @type {Record<string, { cards: any[], at: number }>} */
const selfPlatCardsCache = {};
/** @type {Record<string, any[]>} */
const selfPlatSongsPreviewCache = {};
/** @type {Record<string, Promise<any>>} */
const selfPlatInFlight = {};

function fetchSelfPlatPlaylistsDedup(src) {
  if (selfPlatInFlight[src]) return selfPlatInFlight[src];
  const p = selfhostPlaylists(src).finally(() => {
    if (selfPlatInFlight[src] === p) delete selfPlatInFlight[src];
  });
  selfPlatInFlight[src] = p;
  return p;
}

/* 后台刷新歌单列表页的动态信息（本地歌曲数 / 自建平台登录态），seq 防竞态 */
let _plRefreshSeq = 0;
async function _refreshPlaylistDynamic() {
  const seq = ++_plRefreshSeq;
  _lastPlDynamicAt = Date.now();
  const results = await Promise.all([
    localMusicManager.getLocalSongs().catch(() => null),
    fetchStatus(false).catch(() => null),
  ]);
  if (seq !== _plRefreshSeq) return;            /* 已被更新的渲染取代 */
  if (playlistViewMode !== 'list') return;      /* 已离开歌单列表页 */
  const [songs, status] = results;
  if (Array.isArray(songs)) {
    localSongsCache = songs;
    const localMetaEl = playlistsListEl?.querySelector('.local-music-entry .playlist-meta');
    if (localMetaEl) localMetaEl.textContent = songs.length > 0 ? `${songs.length} 首结构化单曲` : '点击上传本地音频';
  }
  if (status && typeof status === 'object') {
    selfPlatMetaCache = {};
    ['qq', 'netease', 'kugou'].forEach(src => {
      const s = status[src];
      selfPlatMetaCache[src] = !!(selfhostEnabled(src) && s && s.alive && s.loggedIn);
    });
    playlistsListEl?.querySelectorAll('.selfplat-entry').forEach(el => {
      const src = el.dataset.selfplat || '';
      const ok = !!selfPlatMetaCache[src];
      el.classList.toggle('selfplat-off', !ok);
      const dot = el.querySelector('.pl-plat-state-dot');
      if (dot) {
        dot.classList.toggle('is-online', ok);
        dot.classList.toggle('is-off', !ok);
      }
      const metaEl = el.querySelector('.playlist-meta');
      const cached = selfPlatCardsCache[src];
      if (metaEl) {
        metaEl.textContent = ok
          ? (cached && cached.cards?.length ? `已同步 ${cached.cards.length} 个歌单` : '点击查看我的歌单')
          : '未登录 · 点击前往绑定';
      }
      const chipHint = el.querySelector('.pl-gal-plat-hint');
      if (chipHint) {
        chipHint.textContent = ok
          ? (cached && cached.cards?.length ? String(cached.cards.length) : '已连')
          : '未登录';
      }
    });
    const onlineSrcs = ['qq', 'netease', 'kugou'].filter(src => selfPlatMetaCache[src]);
    if (onlineSrcs.length) {
      let updatedCards = false;
      await Promise.all(onlineSrcs.map(async (src) => {
        const cached = selfPlatCardsCache[src];
        if (cached && Date.now() - cached.at < 120000) return;
        try {
          const r = await fetchSelfPlatPlaylistsDedup(src);
          if (r && r.ok && Array.isArray(r.cards)) {
            selfPlatCardsCache[src] = { cards: r.cards, at: Date.now() };
            preloadImages(collectCoverUrls(r.cards, 8), { limit: 8 });
            updatedCards = true;
          }
        } catch (e) { logCatch('playlists', e); }
      }));
      if (updatedCards && seq === _plRefreshSeq && playlistViewMode === 'list') {
        renderPlaylistsView();
      }
    }
  }
}

registerRoutePrewarmer('playlists', async (opts) => {
  const priority = Boolean(opts && opts.priority);
  const urls = [];
  if (currentSongData && currentSongData.cover) urls.push(currentSongData.cover);
  urls.push(...collectCoverUrls(playlist, 4));
  const recent = (typeof window !== 'undefined' && typeof window.getRecentHistory === 'function')
    ? (window.getRecentHistory() || [])
    : [];
  urls.push(...collectCoverUrls(recent, 4));
  urls.push(...collectCoverUrls(getPlaylists(), 12));

  const [songs, status] = await Promise.all([
    localMusicManager.getLocalSongs().catch(() => null),
    fetchStatus(false).catch(() => null),
  ]);
  _lastPlDynamicAt = Date.now();
  if (Array.isArray(songs)) {
    localSongsCache = songs;
    urls.push(...collectCoverUrls(songs, 4));
  }
  if (status && typeof status === 'object') {
    selfPlatMetaCache = {};
    ['qq', 'netease', 'kugou'].forEach(src => {
      const s = status[src];
      selfPlatMetaCache[src] = !!(selfhostEnabled(src) && s && s.alive && s.loggedIn);
    });
    const onlineSrcs = ['qq', 'netease', 'kugou'].filter(src => selfPlatMetaCache[src]);
    await Promise.all(onlineSrcs.map(async (src) => {
      const cached = selfPlatCardsCache[src];
      if (cached && Date.now() - cached.at < 120000) {
        urls.push(...collectCoverUrls(cached.cards, 6));
        return;
      }
      try {
        const r = await fetchSelfPlatPlaylistsDedup(src);
        if (r && r.ok && Array.isArray(r.cards)) {
          selfPlatCardsCache[src] = { cards: r.cards, at: Date.now() };
          urls.push(...collectCoverUrls(r.cards, 6));
        }
      } catch (e) { logCatch('playlists', e); }
    }));
  }
  await preloadImages(urls, { limit: 24, priority });
});

/* ============================================================
 * 自建平台歌单视图（网易云/酷狗/QQ）：平台列表 → 平台歌单宫格 → 歌单歌曲
 * 与本地歌单共用同一套 UI 组件（play-all-btn / rank-board-grid / result-item）。
 * 后台删除同步：网易云走平台删除接口；酷狗/QQ 提示暂不支持。
 * ============================================================ */
let selfPlatState = { src: '', cards: [], sub: null, navTitle: '', songs: [] };
/** 标记当前云端歌单曲目页的返回目标：'hub'（从歌单主页直达）| 'list'（从平台歌单墙进入） */
let selfPlatReturnTarget = 'list';

let selfPlatSeq = 0;   /* 渲染竞态令牌：快速进出只让最后一次生效 */
const SELF_PLAT_UI = {
  netease: { name: '网易云音乐', icon: 'src/img/NeteaseMusicIcon.svg', bg: 'linear-gradient(150deg, rgba(212,60,51,.55), rgba(180,40,35,.35))' },
  kugou: { name: '酷狗', icon: 'src/img/KugouMusicIcon.svg', bg: 'linear-gradient(150deg, rgba(0,131,199,.55), rgba(0,90,150,.35))' },
  qq: { name: 'QQ音乐', icon: 'src/img/QQMusicIcon.svg', bg: 'linear-gradient(150deg, rgba(23,158,103,.55), rgba(16,120,78,.35))' },
};

function pushPlDetail(detailKey, detailData, subTitle = '') {
  globalThis.Aria?.workspaceHub?.pushDetail?.('playlists', { detailKey, detailData, subTitle });
}

async function renderSelfPlatList(src, forceRefresh = false, opts = {}) {
  if (!opts.fromHistory) pushPlDetail(`selfplat-list:${src}`, { kind: 'selfplat-list', src }, (SELF_PLAT_UI[src]?.name || src) + '歌单');
  resetListScroll();
  const meta = SELF_PLAT_UI[src] || { name: src, icon: '', bg: 'linear-gradient(150deg,#5b6b7f,#3f4b5c)' };
  const token = ++selfPlatSeq;
  if (selfPlatState.src !== src) {
    const cached = selfPlatCardsCache[src];
    selfPlatState = { src, cards: (cached && Array.isArray(cached.cards)) ? cached.cards : [], card: null, sub: null, navTitle: '', songs: [] };
  }
  selfPlatState.src = src;
  selfPlatReturnTarget = 'list';
  Aria.__playlistBackHook = handlePlaylistBack;
  playlistViewMode = 'selfplat-list';
  currentPlaylistId = '__selfplat_list__';
  syncPlaylistHeaderCtxBtns();
  playlistsTitleEl.textContent = meta.name + '歌单';
  playlistBackBtn.classList.add('visible');
  playlistCreateBox.style.display = 'none';
  /* ★ 返回/切换：本地已有卡片即时渲染，后台静默刷新 */
  const isLocal = !forceRefresh && selfPlatState.cards.length > 0;
  playlistsHintEl.textContent = isLocal ? `来自 ${meta.name} · 共 ${selfPlatState.cards.length} 个歌单` : '';
  if (isLocal) buildSelfPlatCards(meta);
  else Aria.skeleton.load(playlistsListEl, 'sleeve-cards', 9, { showUniBar: true, prefix: '<div style="display:flex;justify-content:flex-end;gap:6px;padding:2px 4px 10px;" aria-hidden="true"><div class="sk" style="width:74px;height:26px;border-radius:8px;"></div><div class="sk" style="width:52px;height:26px;border-radius:8px;"></div></div>' });
  const res = await selfhostPlaylists(src);
  if (token !== selfPlatSeq) return;   /* 已被更新的操作取代 */
  if (!res.ok) {
    if (!isLocal) {
      Aria.__clearSongView?.(playlistsListEl, false);
      playlistsListEl.innerHTML = `<div class="rank-error">${escapeHtml(res.err || '获取失败')}<br><span style="font-size:11px;opacity:.7">请到「设置 → 自建服务」登录对应平台</span></div>`;
    }
    return;
  }
  selfPlatState.cards = res.cards || [];
  selfPlatCardsCache[src] = { cards: selfPlatState.cards, at: Date.now() };
  preloadImages(collectCoverUrls(selfPlatState.cards, 12), { limit: 12 });
  buildSelfPlatCards(meta);
  playlistsHintEl.textContent = `来自 ${meta.name} · 共 ${selfPlatState.cards.length} 个歌单`;
}

function buildSelfPlatCards(meta) {
  playlistsListEl?.classList.remove('pl-detail-enhanced');
  playlistsListEl?.classList.add('pl-uni-aura-host');
  Aria.__clearSongView?.(playlistsListEl, false);   /* 歌单宫格不套用歌曲卡片布局 */
  const canCloudEdit = ['netease', 'kugou'].includes(selfPlatState.src);
  const actionBarHtml = `
    <div style="display:flex;align-items:center;justify-content:flex-end;gap:6px;flex-wrap:wrap;padding:2px 4px 10px;">
      ${canCloudEdit ? '<button class="setting-btn primary" id="selfPlatCreateBtn" style="padding:4px 10px;font-size:11px;">+ 新建云端歌单</button>' : ''}
      <button class="setting-btn" id="selfPlatRefreshBtn" style="padding:4px 10px;font-size:11px;">刷新</button>
      <button class="setting-btn" id="selfPlatOpenFavBtn" style="padding:4px 10px;font-size:11px;">自建收藏</button>
    </div>`;
  const bodyHtml = selfPlatState.cards.length
    ? `<div class="rank-board-grid is-sleeve-grid">${selfPlatState.cards.map((b, i) => {
      const auraRgb = rgbTupleToCssVar(pickDeterministicRgb(b.name || String(i)));
      return `
      <article class="rank-board-card pl-sleeve-card" data-i="${i}" title="${escapeHtml(b.name)}" tabindex="0" style="--card-aura-rgb:${auraRgb};">
        <div class="pl-sleeve-inner">
          <div class="pl-sleeve-stage">
            <div class="pl-sleeve-art">
              ${b.cover
              ? `<div class="pl-art-fallback" style="background:${meta.bg};">${meta.icon ? `<img src="${escapeHtml(meta.icon)}" alt="" style="width:30px;height:30px;opacity:.9;">` : ''}</div><img class="pl-art-img is-overlay" src="${escapeHtml(b.cover)}" alt="" loading="lazy" decoding="async" onerror="this.style.display='none'">`
              : `<div class="pl-art-fallback" style="background:${meta.bg};">${meta.icon ? `<img src="${escapeHtml(meta.icon)}" alt="" style="width:32px;height:32px;opacity:.9;">` : ''}</div>`}
              <div class="pl-sleeve-glint" aria-hidden="true"></div>
              <span class="pl-sleeve-badge">${escapeHtml(meta.name)}</span>
              ${canCloudEdit && b.owned ? `<button class="selfplat-card-del" data-del-selfpl="${i}" title="删除云端歌单" style="position:absolute;top:8px;right:8px;z-index:4;width:24px;height:24px;border:none;border-radius:50%;background:rgba(14,17,24,.66);color:#fff;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;padding:0;"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg></button>` : ''}
            </div>
          </div>
          <div class="pl-sleeve-body rank-board-meta">
            <div class="pl-sleeve-head">
              <div class="rank-board-name pl-sleeve-title">${escapeHtml(b.name)}</div>
              <div class="rank-board-count pl-sleeve-meta">${b.count ? escapeHtml(String(b.count)) + ' 首' : ''}</div>
            </div>
          </div>
        </div>
      </article>`;
    }).join('')}</div>`
    : '<div class="rank-empty">账号下暂无歌单</div>';
  playlistsListEl.innerHTML = `<div class="pl-uni-aura" aria-hidden="true"></div>${actionBarHtml}${bodyHtml}`;
  const grid = playlistsListEl.querySelector('.rank-board-grid');
  if (grid) {
    bindUniversalSleeveEffects(grid, { cardSelector: '.rank-board-card', coverSelector: '.pl-art-img', auraHost: playlistsListEl });
    mountUniversalGalleryControls(playlistsListEl, grid, {
      items: selfPlatState.cards.map((b) => ({
        title: b.name || '',
        subtitle: b.count ? `${b.count} 首` : '',
        badge: meta.name,
        cover: b.cover || '',
      })),
      openLabel: '进入歌单',
      onOpen: (i) => {
        const cardEl = grid.querySelector(`.rank-board-card[data-i="${i}"]`);
        Aria.sharedTransition?.capture('pl-hero', cardEl?.querySelector('.pl-sleeve-art') || cardEl);
        renderSelfPlatSongs(selfPlatState.cards[i]);
      },
    });
  }
  const createBtn = playlistsListEl.querySelector('#selfPlatCreateBtn');
  if (createBtn) {
    createBtn.onclick = async () => {
      if (typeof window.showGlassPrompt !== 'function') return;
      const name = await window.showGlassPrompt({
        title: `新建${meta.name}云端歌单`,
        desc: '歌单将直接创建在您的平台账号内',
        placeholder: '输入新歌单名称',
        okText: '创建',
      });
      if (!name || !name.trim()) return;
      createBtn.disabled = true;
      const r = await selfhostCreatePlaylist(selfPlatState.src, name.trim());
      createBtn.disabled = false;
      if (r.ok) {
        if (typeof setHint === 'function') setHint(`已创建云端歌单「${name.trim()}」`);
        renderSelfPlatList(selfPlatState.src, true);
      } else if (typeof setHint === 'function') {
        setHint(r.err || '创建云端歌单失败');
      }
    };
  }
  const refreshBtn = playlistsListEl.querySelector('#selfPlatRefreshBtn');
  if (refreshBtn) refreshBtn.onclick = () => renderSelfPlatList(selfPlatState.src, true);
  const openFavBtn = playlistsListEl.querySelector('#selfPlatOpenFavBtn');
  if (openFavBtn) {
    openFavBtn.onclick = () => {
      if (typeof window.openSelfFavorites === 'function') {
        closePlaylists();
        window.openSelfFavorites(selfPlatState.src);
      }
    };
  }
  playlistsListEl.querySelectorAll('[data-del-selfpl]').forEach(delBtn => {
    delBtn.onclick = (e) => {
      e.stopPropagation();
      const idx = Number(delBtn.dataset.delSelfpl);
      const b = selfPlatState.cards[idx];
      if (!b) return;
      showCtxConfirm('删除云端歌单', `确定要删除云端歌单「${b.name}」吗？此操作将同步删除账号内歌单且无法撤销。`, async () => {
        const r = await selfhostDeletePlaylist(selfPlatState.src, b);
        if (r.ok) {
          if (typeof setHint === 'function') setHint(`已删除云端歌单「${b.name}」`);
          renderSelfPlatList(selfPlatState.src, true);
        } else if (typeof setHint === 'function') {
          setHint(r.err || '删除云端歌单失败');
        }
      });
    };
  });
  playlistsListEl.querySelectorAll('.rank-board-card').forEach(card => {
    card.onclick = () => renderSelfPlatSongs(selfPlatState.cards[Number(card.dataset.i)]);
  });
}

function pushSelfPlatSongsDetail(card, opts) {
  pushPlDetail(`selfplat-songs:${selfPlatState.src}:${card.key}`, {
    kind: 'selfplat-songs',
    src: selfPlatState.src,
    card: { ...card },
    backToHub: Boolean(opts && opts.backToHub),
  }, card.name || '歌单');
}

async function renderSelfPlatSongs(card, opts = {}) {
  if (!card || !card.key) return;
  if (!opts.fromHistory) pushSelfPlatSongsDetail(card, opts);
  resetListScroll();
  const token = ++selfPlatSeq;
  const sameCard = selfPlatState.sub === card.key && Array.isArray(selfPlatState.songs) && selfPlatState.songs.length > 0;
  selfPlatReturnTarget = opts && opts.backToHub ? 'hub' : 'list';
  selfPlatState.card = card;
  selfPlatState.sub = card.key;
  selfPlatState.navTitle = card.name || '歌单';
  if (!sameCard) selfPlatState.songs = [];
  playlistViewMode = 'selfplat-songs';
  currentPlaylistId = '__selfplat_songs__';
  Aria.__playlistBackHook = handlePlaylistBack;
  syncPlaylistHeaderCtxBtns();
  playlistBackBtn?.classList.add('visible');
  playlistsTitleEl.textContent = selfPlatState.navTitle;
  if (playlistCreateBox) playlistCreateBox.style.display = 'none';
  /* ★ 缓存优先：同一歌单已加载过（返回/再次进入）→ 立即渲染，后台静默刷新 */
  const useCache = sameCard;
  if (useCache) _renderSelfPlatSongsList(selfPlatState.songs);
  else { Aria.skeleton.load(playlistsListEl, 'detail-songs', 8, { showIndex: true, showMeta: false }); playlistsHintEl.textContent = ''; }
  const res = await selfhostPlaylistSongs(selfPlatState.src, card.key, card);
  if (token !== selfPlatSeq) return;
  if (!res.ok) {
    if (!useCache) {
      Aria.__clearSongView?.(playlistsListEl, false);
      playlistsListEl.innerHTML = `<div class="rank-error">${escapeHtml(res.err || '获取失败')}</div>`;
    }
    return;
  }
  selfPlatState.songs = res.list || [];
  if (selfPlatState.songs.length && selfPlatState.src && card) {
    selfPlatSongsPreviewCache[`${selfPlatState.src}:${card.key || ''}`] = selfPlatState.songs;
  }
  if (!selfPlatState.songs.length) {
    Aria.__clearSongView?.(playlistsListEl, false);
    playlistsListEl.innerHTML = '<div class="rank-empty">该歌单暂无歌曲</div>';
    playlistsHintEl.textContent = '共 0 首';
    return;
  }
  /* ★ 后台刷新替换：保持用户当前滚动位置，不因重渲染跳回顶部 */
  _renderSelfPlatSongsList(selfPlatState.songs, true);
}

/* 渲染自建平台歌单歌曲列表 + 事件委托（供缓存即时渲染/后台刷新复用，零 O(N) 闭包绑定） */
function _renderSelfPlatSongsList(songs, preserveScroll) {
  const savedTop = preserveScroll ? playlistsListEl.scrollTop : 0;
  let favKeys = new Set();
  try { favKeys = getFavoriteKeySet(); } catch (e) { logCatch('playlists', e); }
  const canEditTracks = !!(selfPlatState.card && selfPlatState.card.owned && ['netease', 'kugou'].includes(selfPlatState.src));
  playlistsHintEl.textContent = `共 ${songs.length} 首`;
  /* 播放全部 + 批量下载工具栏（同本地歌单） */
  playlistsListEl.innerHTML = `
    <div class="rank-list-head">
      <div class="play-all-btn" id="selfPlatPlayAll">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.69L9.54 5.98A.998.998 0 0 0 8 6.82z"></path></svg>
        <span>播放全部（${songs.length}）</span>
      </div>
      <button class="setting-btn icon-btn" id="selfPlatDl" style="width:34px;height:34px;padding:0;display:inline-flex;align-items:center;justify-content:center;" title="批量下载整单歌曲" aria-label="批量下载">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
      </button>
    </div>
    ${songs.map((s, i) => {
    const name = s.name || s.song || s.title || '未知歌曲';
    const singer = s.singer || s.author || '未知歌手';
    const cover = s.cover || '';
    const np = (window.currentSongData && window.currentSongData.id === String(s.id)) ? ' now-playing-active' : '';
    const isFav = favKeys.has(makeSongKey(s));
    const imgLoad = i < 16 ? 'eager' : 'lazy';
    const coverHtml = cover
      ? `<img class="result-cover" src="${escapeHtml(cover)}" alt="" loading="${imgLoad}" decoding="async" onerror="this.style.visibility='hidden'">`
      : `<div class="result-cover" style="display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,0.1);"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="rgba(255,255,255,0.4)" stroke-width="2"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg></div>`;
    const srcIconHtml = songSourceIconHtml(s, 13, selfPlatState.src);
    return `<div class="result-item${np}" data-soid="${i}">
      <span class="rank-sno">${i + 1}</span>
      ${coverHtml}
      <div class="result-info">
        <div class="result-title">${escapeHtml(name)}</div>
        <div class="result-artist result-artist-with-src">${srcIconHtml}<span class="result-artist-txt">${escapeHtml(singer)}</span></div>
      </div>
      <div class="result-actions">
        <button class="result-action-btn" data-soact="playnext" data-soid="${i}" title="下一首播放">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4l8 5-8 5V4z"></path><line x1="15" y1="6" x2="21" y2="6"></line><line x1="15" y1="12" x2="21" y2="12"></line><line x1="5" y1="18" x2="21" y2="18"></line></svg>
        </button>
        <button class="result-action-btn" data-soact="addnow" data-soid="${i}" title="加入当前播放">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5v14l11-7z"></path></svg>
        </button>
        <button class="result-action-btn ${isFav ? 'active-fav' : ''}" data-soact="fav" data-soid="${i}" title="${isFav ? '取消收藏' : '收藏'}">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="${isFav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"></path></svg>
        </button>
        ${canEditTracks ? `<button class="result-action-btn" data-soact="rmself" data-soid="${i}" title="从云端歌单移除">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
        </button>` : ''}
      </div>
    </div>`;
  }).join('')}`;
  Aria.__mountSongView(playlistsListEl);
  playlistsListEl?.classList.remove('pl-uni-aura-host');
  const platUi = SELF_PLAT_UI[selfPlatState.src] || { name: '云端歌单' };
  const hasSongCovers = songs.some(s => s && s.cover);
  const useDefaultPlaceholder = Boolean(selfPlatState.card && selfPlatState.card.isDefaultFav && hasSongCovers);
  enhanceDetailContainer(playlistsListEl, {
    title: selfPlatState.navTitle || '云端歌单',
    badge: platUi.name,
    songs,
    cover: useDefaultPlaceholder ? '' : ((selfPlatState.card && selfPlatState.card.cover) || (songs[0] && songs[0].cover) || ''),
    animate: !preserveScroll,
  });
  if (!playlistsListEl.dataset.selfPlatDelegated) {
    playlistsListEl.dataset.selfPlatDelegated = '1';
    playlistsListEl.addEventListener('click', (e) => {
      if (playlistViewMode !== 'selfplat-songs') return;
      const liveSongs = selfPlatState.songs || [];
      if (e.target.closest('#selfPlatDl')) {
        if (typeof window.batchDownloadSongs === 'function') window.batchDownloadSongs(liveSongs, selfPlatState.navTitle + ' ');
        return;
      }
      if (e.target.closest('#selfPlatPlayAll')) {
        const q = buildCollectionQueue(liveSongs, 0, selfPlatState.src || '');
        if (!q.playlist.length) return;
        try {
          if (typeof globalThis.playlist !== 'undefined' && Array.isArray(globalThis.playlist)) {
            globalThis.playlist = q.playlist;
            globalThis.currentTrackIndex = q.currentTrackIndex;
          }
        } catch (err) { logCatch('playlists', err); }
        loadPlaylistTrack(0).catch(err => logWarn('playlists', '[自建平台] 播放全部失败:', err));
        if (typeof window.recordRecentPlay === 'function') window.recordRecentPlay(q.playlist[0]);
        if (typeof setHint === 'function') setHint(`播放全部：${q.playlist.length} 首已加入播放队列`);
        return;
      }
      const actBtn = e.target.closest('[data-soact]');
      if (actBtn) {
        e.stopPropagation();
        const act = actBtn.dataset.soact;
        const idx = Number(actBtn.dataset.soid);
        const s = liveSongs[idx];
        if (!s) return;
        if (act === 'playnext') {
          if (typeof globalThis.Aria !== 'undefined' && typeof globalThis.Aria.enqueuePlayNextTrack === 'function') {
            const res = globalThis.Aria.enqueuePlayNextTrack(s, selfPlatState.src || '');
            if (typeof setHint === 'function' && res && res.message) setHint(res.message);
          }
        } else if (act === 'addnow') {
          let res = { added: false, duplicate: false };
          try {
            if (typeof globalThis.playlist !== 'undefined' && Array.isArray(globalThis.playlist)) {
              res = enqueueTrack(globalThis.playlist, s, selfPlatState.src || '');
            }
          } catch (_e) { logCatch('playlists', _e); }
          if (typeof setHint === 'function') {
            if (res.added) setHint('已加入当前播放队列');
            else if (res.duplicate) setHint('已在当前播放队列中');
          }
        } else if (act === 'fav') {
          try {
            const { faved } = toggleFavCore(s);
            actBtn.classList.toggle('active-fav', faved);
            const svg = actBtn.querySelector('svg');
            if (svg) svg.setAttribute('fill', faved ? 'currentColor' : 'none');
            if (typeof setHint === 'function') setHint(faved ? '已加入收藏' : '已取消收藏');
          } catch (_e) { logCatch('playlists', _e); }
        } else if (act === 'rmself' && selfPlatState.card) {
          const songTitle = s.name || s.song || s.title || '该歌曲';
          showCtxConfirm('移出云端歌单', `将「${songTitle}」从云端歌单「${selfPlatState.navTitle}」中移除？`, async () => {
            const r = await selfhostPlaylistMutateTracks(selfPlatState.src, selfPlatState.card, [s], 'del');
            if (r.ok) {
              selfPlatState.songs.splice(idx, 1);
              if (typeof setHint === 'function') setHint(`已从云端歌单移除「${songTitle}」`);
              if (!selfPlatState.songs.length) {
                Aria.__clearSongView?.(playlistsListEl, false);
                playlistsListEl.innerHTML = '<div class="rank-empty">该歌单暂无歌曲</div>';
                playlistsHintEl.textContent = '共 0 首';
              } else {
                _renderSelfPlatSongsList(selfPlatState.songs, true);
              }
            } else if (typeof setHint === 'function') {
              setHint(r.err || '移出云端歌单失败');
            }
          });
        }
        return;
      }
      const row = e.target.closest('.result-item[data-soid]');
      if (!row) return;
      const idx = Number(row.dataset.soid);
      const s = liveSongs[idx];
      if (!s) return;
      const q = buildCollectionQueue(liveSongs, idx, selfPlatState.src || '');
      if (!q.playlist.length) return;
      try {
        if (typeof globalThis.playlist !== 'undefined' && Array.isArray(globalThis.playlist)) {
          globalThis.playlist = q.playlist;
          globalThis.currentTrackIndex = q.currentTrackIndex;
        }
      } catch (err) { logCatch('playlists', err); }
      loadPlaylistTrack(q.currentTrackIndex).catch(err => logWarn('playlists', '[自建平台] 播放失败:', err));
      if (typeof window.recordRecentPlay === 'function') window.recordRecentPlay(q.playlist[q.currentTrackIndex]);
    });
  }
  /* ★ 后台刷新替换后恢复滚动位置（preserveScroll） */
  if (preserveScroll && savedTop > 0) playlistsListEl.scrollTop = savedTop;
}

/* 返回钩子：从歌单主页直达的云端歌单直接回歌单主页，其余回平台歌单墙或歌单主页 */
function handlePlaylistBack() {
  if (playlistViewMode === 'selfplat-songs') {
    if (selfPlatReturnTarget === 'hub') {
      selfPlatReturnTarget = 'list';
      renderPlaylistsView();
    } else {
      renderSelfPlatList(selfPlatState.src);
    }
    return;
  }
  if (playlistViewMode === 'selfplat-list') { renderPlaylistsView(); return; }
  renderPlaylistsView();
}
Aria.__playlistBackHook = handlePlaylistBack;

if (typeof globalThis.Aria !== 'undefined') {
  (globalThis.Aria.__wsDetailRestorers ||= new Map()).set('playlists', ({ detailKey, detailData }) => {
    if (!detailKey) { renderPlaylistsView({ fromHistory: true }); return; }
    const d = detailData || {};
    if (d.kind === 'custom' && d.pid) { renderPlaylistDetail(d.pid, { fromHistory: true }); return; }
    if (d.kind === 'now') { renderNowPlayingDetail({ fromHistory: true }); return; }
    if (d.kind === 'local') { renderLocalMusicDetail({ fromHistory: true }); return; }
    if (d.kind === 'recent') { renderRecentDetail({ fromHistory: true }); return; }
    if (d.kind === 'selfplat-list' && d.src) { renderSelfPlatList(d.src, false, { fromHistory: true }); return; }
    if (d.kind === 'selfplat-songs' && d.card && d.card.key) {
      if (d.src) selfPlatState.src = d.src;
      renderSelfPlatSongs(d.card, { backToHub: Boolean(d.backToHub), fromHistory: true });
      return;
    }
    renderPlaylistsView({ fromHistory: true });
  });
}

/* 历史播放：作为歌单页二级页（不再弹独立窗口） */
function renderRecentDetail(opts = {}) {
  if (!opts.fromHistory) pushPlDetail('recent', { kind: 'recent' }, '历史播放');
  resetListScroll();
  invalidateSelfPlatRenders();
  const list = (typeof window.getRecentHistory === 'function') ? (window.getRecentHistory() || []) : [];
  playlistViewMode = 'recent-detail';
  currentPlaylistId = '__recent_detail__';
  syncPlaylistHeaderCtxBtns();
  playlistsTitleEl.textContent = '历史播放';
  playlistBackBtn.classList.add('visible');
  playlistCreateBox.style.display = 'none';
  if (!list.length) {
    Aria.__clearSongView?.(playlistsListEl, false);
    playlistsListEl.innerHTML = '<div class="rank-empty">还没有播放过歌曲<br>去搜索 / 榜单 / 收藏里点一首吧</div>';
    playlistsHintEl.textContent = '';
    return;
  }
  playlistsHintEl.textContent = `共 ${list.length} 首`;
  const rows = list.map((it, i) => {
    const cover = it.cover || '';
    const np = (window.currentSongData && window.currentSongData.id === String(it.id)) ? ' now-playing-active' : '';
    const srcIconHtml = songSourceIconHtml(it, 13);
    const timeText = it.at ? new Date(it.at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
    return `<div class="result-item${np}" data-rh="${i}">
      ${cover ? `<img class="result-cover" src="${escapeHtml(cover)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">` : `<div class="result-cover" style="display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,0.1);"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="rgba(255,255,255,0.4)" stroke-width="2"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg></div>`}
      <div class="result-info">
        <div class="result-title">${escapeHtml(it.title || '未知歌曲')}</div>
        <div class="result-artist result-artist-with-src">${srcIconHtml}<span class="result-artist-txt">${escapeHtml(it.artist || '未知歌手')}${timeText ? ' · ' + escapeHtml(timeText) : ''}</span></div>
      </div>
      <div class="result-actions">
        <button class="result-action-btn" data-rhplaynext="${i}" title="下一首播放">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4l8 5-8 5V4z"></path><line x1="15" y1="6" x2="21" y2="6"></line><line x1="15" y1="12" x2="21" y2="12"></line><line x1="5" y1="18" x2="21" y2="18"></line></svg>
        </button>
        <button class="result-action-btn" data-rhaddnow="${i}" title="加入当前播放">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5v14l11-7z"></path></svg>
        </button>
        <button class="fav-item-delete" data-rhdel="${i}" title="删除这条记录">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
            <line x1="6" y1="6" x2="18" y2="18"></line>
            <line x1="18" y1="6" x2="6" y2="18"></line>
          </svg>
        </button>
      </div>
    </div>`;
  }).join('');
  playlistsListEl.innerHTML = `
    <div class="rank-list-head">
      <div class="play-all-btn" id="rcPlayAll">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.69L9.54 5.98A.998.998 0 0 0 8 6.82z"></path></svg>
        <span>播放全部（${list.length}）</span>
      </div>
      <button class="setting-btn" id="rcClearBtn" title="清空全部播放记录" style="padding:6px 10px;white-space:nowrap;">清空记录</button>
    </div>${rows}`;
  /* ★ 历史记录删除：单条 × / 清空（此前历史只能看不能删） */
  const _syncRecentMeta = () => {
    const metaEl = document.getElementById('recentEntryMeta');
    const n = (typeof window.getRecentHistory === 'function') ? (window.getRecentHistory() || []).length : 0;
    if (metaEl) metaEl.textContent = n > 0 ? `${n} 首 · 点击查看` : '暂无播放记录';
  };
  playlistsListEl.querySelectorAll('[data-rhdel]').forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const i = Number(btn.dataset.rhdel);
      const cur = (typeof window.getRecentHistory === 'function') ? (window.getRecentHistory() || []) : [];
      if (i < 0 || i >= cur.length) return;
      cur.splice(i, 1);
      if (typeof window.saveRecentHistory === 'function') window.saveRecentHistory(cur);
      renderRecentDetail();
      _syncRecentMeta();
    };
  });
  const _rcClear = document.getElementById('rcClearBtn');
  if (_rcClear) {
    _rcClear.onclick = () => {
      const doClear = () => {
        if (typeof window.saveRecentHistory === 'function') window.saveRecentHistory([]);
        renderRecentDetail();
        _syncRecentMeta();
      };
      if (typeof window.showGlassConfirm === 'function') {
        window.showGlassConfirm({ title: '清空播放记录', desc: '确定要清空全部历史播放记录吗？操作不可撤销。', danger: true })
          .then(ok => { if (ok) doClear(); });
      } else if (window.confirm('清空全部历史播放记录？')) doClear();
    };
  }
  Aria.__mountSongView(playlistsListEl);
  playlistsListEl?.classList.remove('pl-uni-aura-host');
  enhanceDetailContainer(playlistsListEl, {
    title: '历史播放',
    badge: '近期常听',
    songs: list,
    cover: (list.find(t => t && t.cover) || {}).cover || '',
  });
  const pa = document.getElementById('rcPlayAll');
  if (pa) pa.onclick = () => {
    const q = buildCollectionQueue(list.map(it => ({ source: it.source, id: it.id, mid: it.mid, hash: it.hash, song: it.title, singer: it.artist, cover: it.cover, url: it.url, key: it.key })), 0);
    if (!q.playlist.length) return;
    try {
      if (typeof globalThis.playlist !== 'undefined' && Array.isArray(globalThis.playlist)) {
        globalThis.playlist = q.playlist;
        globalThis.currentTrackIndex = q.currentTrackIndex;
      }
    } catch (e) { logCatch('playlists', e); }
    loadPlaylistTrack(0).catch(e => logWarn('playlists', '[历史] 播放全部失败:', e));
    if (typeof window.recordRecentPlay === 'function') window.recordRecentPlay(q.playlist[0]);
    if (typeof setHint === 'function') setHint(`播放全部：${q.playlist.length} 首已加入播放队列`);
  };
  playlistsListEl.querySelectorAll('[data-rhplaynext]').forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const it = list[Number(btn.dataset.rhplaynext)];
      if (!it) return;
      const info = { source: it.source, id: it.id, mid: it.mid, hash: it.hash, song: it.title, singer: it.artist, cover: it.cover, url: it.url, key: it.key };
      if (typeof globalThis.Aria !== 'undefined' && typeof globalThis.Aria.enqueuePlayNextTrack === 'function') {
        const res = globalThis.Aria.enqueuePlayNextTrack(info, it.source || '');
        if (typeof setHint === 'function' && res && res.message) setHint(res.message);
      }
    };
  });
  playlistsListEl.querySelectorAll('[data-rhaddnow]').forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const it = list[Number(btn.dataset.rhaddnow)];
      if (!it) return;
      const info = { source: it.source, id: it.id, mid: it.mid, hash: it.hash, song: it.title, singer: it.artist, cover: it.cover, url: it.url, key: it.key };
      let res = { added: false, duplicate: false };
      try {
        if (typeof globalThis.playlist !== 'undefined' && Array.isArray(globalThis.playlist)) {
          res = enqueueTrack(globalThis.playlist, info, it.source || '');
        }
      } catch (err) { logCatch('playlists', err); }
      if (typeof setHint === 'function') {
        if (res.added) setHint('已加入当前播放队列');
        else if (res.duplicate) setHint('已在当前播放队列中');
      }
    };
  });
  playlistsListEl.querySelectorAll('.result-item[data-rh]').forEach(el => {
    el.onclick = (e) => {
      if (e.target.closest('[data-rhplaynext]') || e.target.closest('[data-rhaddnow]') || e.target.closest('[data-rhdel]')) return;
      const it = list[Number(el.dataset.rh)];
      if (!it) return;
      const info = { source: it.source, id: it.id, mid: it.mid, hash: it.hash, song: it.title, singer: it.artist, cover: it.cover, url: it.url, key: it.key };
      if (info.source === 'local' && info.url) {
        const curList = typeof globalThis.playlist !== 'undefined' && Array.isArray(globalThis.playlist) ? globalThis.playlist : [];
        const curIdx = typeof globalThis.currentTrackIndex === 'number' ? globalThis.currentTrackIndex : 0;
        const q = insertNextAndPlay(curList, info, 'local', curIdx);
        if (q.index >= 0 && typeof globalThis.playlist !== 'undefined') {
          globalThis.playlist = q.playlist;
          globalThis.currentTrackIndex = q.currentTrackIndex;
          loadPlaylistTrack(q.currentTrackIndex).catch(err => logWarn('playlists', '[历史] 本地播放失败:', err));
          if (typeof window.recordRecentPlay === 'function') window.recordRecentPlay(q.track);
        }
        return;
      }
      if (info.source && (info.id || info.mid || info.hash)) {
        loadOnlineSong(info).catch(err => logWarn('playlists', '[历史] 播放失败:', err));
        if (typeof window.recordRecentPlay === 'function') window.recordRecentPlay(info);
      }
    };
  });
}
Aria.__openRecentDetail = renderRecentDetail;

/* 渲染本地音乐详情视图 */
async function renderLocalMusicDetail(opts = {}) {
            if (!opts.fromHistory) pushPlDetail('local', { kind: 'local' }, '本地音乐');
            resetListScroll();
            invalidateSelfPlatRenders();
            playlistViewMode = 'detail';
            currentPlaylistId = '__local_music__';
            syncPlaylistHeaderCtxBtns();
            playlistsTitleEl.textContent = '本地音乐';
            playlistBackBtn.classList.add('visible');
            playlistCreateBox.style.display = 'none';

            playlistsHintEl.textContent = '正在读取本地音乐库...';
            const uploadBannerPrefix = `
                <div class="local-music-upload-banner" id="localMusicUploadBanner">
                    <div class="local-music-upload-title">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>
                        <span>+ 上传本地歌曲 (自动识曲 & 增强型歌词匹配)</span>
                    </div>
                    <div class="local-music-upload-sub">支持拖拽 MP3 / FLAC / M4A / WAV / OGG 到此区域，自动生成独立文件夹并转换 E-LRC 逐字歌词</div>
                    <div class="local-music-progress-box" id="localMusicProgressBox">
                        <div class="local-music-progress-bar">
                            <div class="local-music-progress-fill" id="localMusicProgressFill"></div>
                        </div>
                        <div class="local-music-progress-text" id="localMusicProgressText">准备就绪</div>
                    </div>
                    <input type="file" id="localMusicUploadInput" accept="audio/*" multiple style="display:none;">
                </div>`;
            if (Aria.skeleton) {
                Aria.skeleton.load(playlistsListEl, 'list', 6, { prefix: uploadBannerPrefix, showIndex: false, showHead: true });
            }
            try {
                localSongsCache = await localMusicManager.getLocalSongs();
            } catch { localSongsCache = []; }
            if (Aria.skeleton) Aria.skeleton.cancel(playlistsListEl);

            playlistsHintEl.textContent = `共 ${localSongsCache.length} 首本地歌曲 (保存在 local_music/)`;

            let html = '';

            /* 上传横幅与拖拽区 */
            html += `
                <div class="local-music-upload-banner" id="localMusicUploadBanner">
                    <div class="local-music-upload-title">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>
                        <span>+ 上传本地歌曲 (自动识曲 & 增强型歌词匹配)</span>
                    </div>
                    <div class="local-music-upload-sub">支持拖拽 MP3 / FLAC / M4A / WAV / OGG 到此区域，自动生成独立文件夹并转换 E-LRC 逐字歌词</div>
                    <div class="local-music-progress-box" id="localMusicProgressBox">
                        <div class="local-music-progress-bar">
                            <div class="local-music-progress-fill" id="localMusicProgressFill"></div>
                        </div>
                        <div class="local-music-progress-text" id="localMusicProgressText">准备就绪</div>
                    </div>
                    <input type="file" id="localMusicUploadInput" accept="audio/*" multiple style="display:none;">
                </div>`;

            if (localSongsCache.length === 0) {
                Aria.__clearSongView?.(playlistsListEl, false);
                html += '<div class="empty-hint">暂无本地音乐，点击上方横幅上传第一首歌吧！</div>';
                playlistsListEl.innerHTML = html;
                _bindLocalMusicBannerEvents();
                return;
            }

            /* 播放全部按钮 */
            html += `
                <div class="rank-list-head">
                    <div class="play-all-btn" id="playAllLocalBtn">
                        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.69L9.54 5.98A.998.998 0 0 0 8 6.82z"></path></svg>
                        <span>播放全部（${localSongsCache.length}）</span>
                    </div>
                </div>`;

            /* 本地歌曲列表 */
            localSongsCache.forEach((song, idx) => {
                const title = escapeHtml(song.title || '未知歌曲');
                const artist = escapeHtml(song.artist || '未知歌手');
                const cover = song.coverUrl || '';
                const hasWord = song.hasWordLevel;
                const score = song.matchScore || 95;

                const coverHtml = cover
                    ? `<img class="result-cover" src="${escapeHtml(cover)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`
                    : `<div class="result-cover" style="display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,0.1);"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="rgba(255,255,255,0.4)" stroke-width="2"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg></div>`;

                const badgeHtml = hasWord
                    ? `<span class="lyric-badge feat-word" style="margin-left:6px;">逐字 E-LRC</span>`
                    : `<span class="lyric-badge score-med" style="margin-left:6px;">逐行 LRC</span>`;

                const scoreBadge = score >= 80
                    ? `<span class="lyric-badge score-high" style="margin-left:4px;">${score}% 契合</span>`
                    : (score > 0 ? `<span class="lyric-badge score-low" style="margin-left:4px;">${score}% 契合</span>` : '');

                const localIconHtml = songSourceIconHtml('local', 13);
                html += `
                    <div class="result-item" data-local-idx="${idx}" data-folder="${escapeHtml(song.folder)}">
                        ${coverHtml}
                        <div class="result-info">
                            <div class="result-title" style="display:flex;align-items:center;">${title} ${badgeHtml} ${scoreBadge}</div>
                            <div class="result-artist result-artist-with-src">${localIconHtml}<span class="result-artist-txt">${artist} ${song.album ? '· ' + escapeHtml(song.album) : ''}</span></div>
                        </div>
                        <div class="result-actions">
                            <button class="result-action-btn" data-action="playnext-local" data-idx="${idx}" title="下一首播放">
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4l8 5-8 5V4z"></path><line x1="15" y1="6" x2="21" y2="6"></line><line x1="15" y1="12" x2="21" y2="12"></line><line x1="5" y1="18" x2="21" y2="18"></line></svg>
                            </button>
                            <button class="result-action-btn" data-action="addnow-local" data-idx="${idx}" title="加入当前播放">
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5v14l11-7z"></path></svg>
                            </button>
                            <button class="result-action-btn" data-action="match-lyric-online" data-folder="${escapeHtml(song.folder)}" data-idx="${idx}" title="在线重新匹配歌词">
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"></path></svg>
                            </button>
                            <button class="result-action-btn" data-action="upload-custom-lrc" data-folder="${escapeHtml(song.folder)}" title="上传/替换本地LRC歌词">
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="12" y1="18" x2="12" y2="12"></line><line x1="9" y1="15" x2="15" y2="15"></line></svg>
                            </button>
                            <button class="fav-item-delete" data-action="del-local-song" data-folder="${escapeHtml(song.folder)}" title="删除本地歌曲">
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
                                    <line x1="6" y1="6" x2="18" y2="18"></line>
                                    <line x1="18" y1="6" x2="6" y2="18"></line>
                                </svg>
                            </button>
                        </div>
                    </div>`;
            });

            playlistsListEl.innerHTML = html;
            Aria.__mountSongView(playlistsListEl);
            playlistsListEl?.classList.remove('pl-uni-aura-host');
            enhanceDetailContainer(playlistsListEl, {
                title: '本地音乐',
                badge: 'E-LRC',
                songs: localSongsCache,
                cover: (localSongsCache.find(s => s && s.coverUrl) || {}).coverUrl || '',
            });
            _bindLocalMusicBannerEvents();
            _asyncFillLocalCovers();
        }

/* ★ 对无封面本地歌曲静默补封面（/api/cover 网易云优先/QQ 兜底），不阻塞列表渲染 */
const _coverReqSet = new Set(); // 已请求过的 folder 去重（同一会话）
async function _asyncFillLocalCovers() {
    const missing = localSongsCache.filter(s => !s.coverUrl && s.title && s.title !== '未知歌曲');
    missing.forEach(async (song) => {
        if (_coverReqSet.has(song.folder)) return;
        _coverReqSet.add(song.folder);
        try {
            const cv = await fetch(`/api/cover?title=${encodeURIComponent(song.title)}&artist=${encodeURIComponent(song.artist || '')}`);
            if (!cv.ok) return;
            const cd = await cv.json();
            if (!(cd && cd.ok && cd.cover)) return;
            song.coverUrl = cd.cover;
            /* 替换列表中的封面占位（同一 DOM 只有当前渲染批次） */
            const it = playlistsListEl.querySelector(`.result-item[data-folder="${CSS.escape(song.folder)}"]`);
            if (it) {
                const box = it.querySelector('.result-cover');
                if (box && (box.tagName === 'DIV')) {
                    const img = document.createElement('img');
                    img.className = 'result-cover';
                    img.src = cd.cover;
                    img.alt = '';
                    img.onerror = () => { img.style.visibility = 'hidden'; };
                    box.replaceWith(img);
                }
            }
        } catch { /* 静默失败 */ }
    });
}

/* 绑定本地音乐上传横幅事件 */
function _bindLocalMusicBannerEvents() {
            const banner = document.getElementById('localMusicUploadBanner');
            const fileInput = document.getElementById('localMusicUploadInput');
            const pBox = document.getElementById('localMusicProgressBox');
            const pFill = document.getElementById('localMusicProgressFill');
            const pText = document.getElementById('localMusicProgressText');

            if (!banner || !fileInput) return;

            banner.onclick = (e) => {
                if (e.target.tagName !== 'INPUT') fileInput.click();
            };

            banner.ondragover = (e) => {
                e.preventDefault();
                banner.classList.add('dragover');
            };
            banner.ondragleave = () => banner.classList.remove('dragover');
            banner.ondrop = async (e) => {
                e.preventDefault();
                banner.classList.remove('dragover');
                if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                    await _handleLocalFilesUpload(Array.from(e.dataTransfer.files));
                }
            };

            fileInput.onchange = async () => {
                if (fileInput.files && fileInput.files.length > 0) {
                    await _handleLocalFilesUpload(Array.from(fileInput.files));
                }
            };

            async function _handleLocalFilesUpload(files) {
                if (files.length === 0) return;
                pBox.style.display = 'block';

                const lyricFetchers = createLocalLyricFetchers();

                for (let i = 0; i < files.length; i++) {
                    const f = files[i];
                    await localMusicManager.processLocalMusicUpload(f, (stepText, percent) => {
                        pFill.style.width = `${percent}%`;
                        pText.textContent = `[${i + 1}/${files.length}] ${f.name}: ${stepText}`;
                    }, lyricFetchers);
                }

                pText.textContent = `全部 ${files.length} 首歌曲已完成处理！`;
                setTimeout(() => {
                    renderLocalMusicDetail();
                }, 1000);
            }
        }

/* 播放本地结构化单曲 */
async function playLocalMusicSong(song, opts) {
            if (!song) return;
            if ((!opts || opts.closePanel !== false) && !document.body.classList.contains('aria-hub-open')) closePlaylists();
            if (typeof setHint === 'function') setHint(`正在加载本地音乐: ${song.title}`);

            const gen = beginTrackPlayback(song);
            audio.pause();
            audio.removeAttribute('src');
            // 1. 设置音轨信息
            currentSongData = {
                title: song.title || '未知歌曲',
                artist: song.artist || '未知歌手',
                album: song.album || '',
                cover: song.coverUrl || '',
                source: 'local',
                url: song.audioUrl
            };
            currentSongKey = makeSongKey(currentSongData);
            beginResolveTrace(currentSongKey);
            recordResolveHit('local', song.audioUrl, '');
            lyricOffset = getLyricOffset(currentSongKey); updateLyricOffsetUI();
            songTitleEl.textContent = currentSongData.title;
            songArtistEl.textContent = currentSongData.artist;
            if (song.coverUrl) {
                setCoverImage(song.coverUrl);
                setBlurBackground(song.coverUrl);
            }
            updateFavoriteBtn();

            // 2. 加载增强型歌词 (优先 lyrics.elrc，否则 lyrics.lrc)
            let lyricText = '';
            const lrcUrl = song.elrcUrl || song.lrcUrl;
            if (lrcUrl) {
                try {
                    const lrcRes = await fetch(lrcUrl);
                    if (lrcRes.ok) {
                        lyricText = await lrcRes.text();
                    }
                } catch (e) {
                    logWarn('playlists', '[LocalMusic] 歌词读取失败:', e);
                }
            }

            if (gen !== playbackGeneration) return;
            // 先换音轨再渲染，不能用上一曲的末尾时间和时长来定位新歌首帧。
            audio.src = getStreamCachedAudioUrl(song.audioUrl, song.id || song.title);
            audio.load();
            if (!acceptsTrackLyrics(gen)) {
                // 本地 LRC 在途时已经手动换源，只续播，不覆盖用户新选的词。
                _playLocalTrackOnReady(gen, { refill: false, stagger: false });
                return;
            }
            if (lyricText) {
                const parsed = parseEnhancedLrc(lyricText);
                lyrics = parsed.lines;
                activeLineIndex = -1;
                aiEmotionWords = [];
                renderLyrics(lyrics);
                updateLyricsHighlight();

                // 若本地解析出来的歌词无翻译，自动后台跨源补齐双语翻译并实时刷新
                if (!lyrics.some(l => l.translation && l.translation.trim())) {
                    const baseLyrics = lyrics;
                    (async () => {
                        try {
                            const word = `${currentSongData.title} ${currentSongData.artist || ''}`.trim();
                            const nRes = await fetch(`${API_BASE}/netease?word=${encodeURIComponent(word)}&num=8`).then(r => r.json());
                            if (!acceptsTrackLyrics(gen, baseLyrics)) return;
                            if (nRes.code === 200 && nRes.data) {
                                const sItem = rankCrossSourceCandidates(
                                    Array.isArray(nRes.data) ? nRes.data : [nRes.data],
                                    currentSongData.title, currentSongData.artist, { expSec: intervalToSec(song.duration) }
                                )[0];
                                if (sItem && sItem.id) {
                                    const lData = await fetchLyricWithFallback(String(sItem.id), 'netease');
                                    if (!acceptsTrackLyrics(gen, baseLyrics)) return;
                                    const parsedN = detectAndParseLyrics(lData);
                                    if (parsedN.translations && parsedN.translations.length > 0) {
                                        const match = lyricMatchRate(baseLyrics, parsedN.originals);
                                        if (match.coverage < 0.8 || match.revCoverage < 0.7) return;
                                        const aligned = alignWordCandidate(baseLyrics, parsedN);
                                        if (!aligned) return;
                                        lyrics = mergeLyrics(lyrics, aligned.translations, aligned.romaji);
                                        renderLyrics(lyrics);
                                        updateLyricsHighlight();
                                    }
                                }
                            }
                        } catch (e) { logWarn('playlists', '本地歌词翻译/解析异常:', e); }
                    })();
                }
            } else {
                lyrics = [{ start: 0, end: 300000, original: '本地音频播放中 (点击右侧按钮可上传或替换 LRC)' }];
                activeLineIndex = -1;
                aiEmotionWords = [];
                renderLyrics(lyrics);
                updateLyricsHighlight();
            }

            // 3. 播放音频（统一走 _playLocalTrackOnReady：立即触发 AI/高潮、不续推）
            _playLocalTrackOnReady(gen, { refill: false, stagger: false });
        }

if (typeof window !== 'undefined') window.playLocalMusicSong = playLocalMusicSong;

/* ==================== 本地音乐「在线重新匹配歌词」====================
 * 参考 上游参考项目 LyricMatchModal：本地歌曲 → 4 源（酷狗/网易云/QQ/LRCLIB）歌词候选
 * → 按升级版匹配评分（lyricMatcher）排序展示 → 用户点选采用 → 转 E-LRC 保存。
 * 不再用本地歌名/歌手伪造缺失候选元数据，真实反映命中度。 */
const _llmOverlayRef = { el: null };

/* 本地音乐多源获词共享工厂（供上传识别与手动歌词匹配复用，保留真实候选元数据防误评分） */
export function createLocalLyricFetchers(meta = {}) {
  const refDur = intervalToSec(meta.duration);
  const parseCandItem = (cand, parsed) => {
    const originals = (parsed && parsed.originals) || [];
    if (!originals.length) return null;
    return {
      title: String(cand.song || cand.name || ''),
      artist: String(cand.singer || (Array.isArray(cand.ar || cand.artists) ? (cand.ar || cand.artists).map(x => x && x.name).filter(Boolean).join('/') : '')),
      album: String(cand.album || (cand.al && cand.al.name) || ''),
      duration: intervalToSec(cand.interval) || intervalToSec(cand.duration),
      lines: originals,
      isWordLevel: hasRealWordTiming(originals),
      hasTranslation: Array.isArray(parsed.translations) && parsed.translations.length > 0,
    };
  };
  // 自动识别不能把搜索首项当成已核实的歌曲。手动面板仍可展示候选供试听选择。
  const pickRankedItem = (list, song, singer) => {
    const ranked = rankCrossSourceCandidates(list, song, singer, { expSec: refDur });
    return ranked[0] || (meta.manual && Array.isArray(list) ? list[0] : null);
  };
  return {
    fetchKugou: async (song, singer) => {
      const res = await fetchKugouLyric({ song, singer, duration: refDur });
      if (!res || !Array.isArray(res.parsedList) || !res.parsedList.length) return null;
      return {
        title: res.title || '',
        artist: res.artist || '',
        album: res.album || '',
        duration: Number(res.duration) || 0,
        lines: res.parsedList,
        isWordLevel: hasRealWordTiming(res.parsedList),
        hasTranslation: false,
      };
    },
    fetchNetease: async (song, singer) => {
      const word = `${song} ${singer || ''}`.trim();
      let list = await searchCrossSourceCandidates('netease', word).catch(e => { logCatch('playlists', e); return []; });
      if (!list.length) {
        const sRes = await fetch(`${API_BASE}/netease?word=${encodeURIComponent(word)}&num=5`).then(r => r.json()).catch(e => { logCatch('playlists', e); return {}; });
        list = (sRes && sRes.code === 200 && sRes.data) ? (Array.isArray(sRes.data) ? sRes.data : [sRes.data]) : [];
      }
      const item = pickRankedItem(list, song, singer);
      if (!item || !item.id) return null;
      const lData = await fetchLyricWithFallback({ ...item, source: 'netease' }, 'netease');
      return parseCandItem(item, detectAndParseLyrics(lData));
    },
    fetchQQ: async (song, singer) => {
      const word = `${song} ${singer || ''}`.trim();
      let list = await searchCrossSourceCandidates('tencent', word).catch(e => { logCatch('playlists', e); return []; });
      if (!list.length) {
        const sRes = await fetch(`${API_BASE}/tencent?word=${encodeURIComponent(word)}&num=5`).then(r => r.json()).catch(e => { logCatch('playlists', e); return {}; });
        list = (sRes && sRes.code === 200 && sRes.data) ? (Array.isArray(sRes.data) ? sRes.data : [sRes.data]) : [];
      }
      const item = pickRankedItem(list, song, singer);
      if (!item || (!item.id && !item.mid)) return null;
      const lData = await fetchLyricWithFallback({ ...item, source: 'tencent' }, 'tencent');
      return parseCandItem(item, detectAndParseLyrics(lData));
    },
    fetchLrcLib: async (song, singer) => {
      const q = new URLSearchParams({ track_name: song, artist_name: singer || '' });
      try {
        const res = await fetch(`https://lrclib.net/api/get?${q.toString()}`);
        if (!res.ok) return null;
        const json = await res.json();
        if (!json.syncedLyrics) return null;
        return {
          title: json.trackName || '',
          artist: json.artistName || '',
          album: json.albumName || '',
          duration: Number(json.duration) || 0,
          lines: parseLrc(json.syncedLyrics).map(l => ({ start: l.time, end: l.time + 4000, original: l.text })),
          isWordLevel: false,
          hasTranslation: false,
        };
      } catch (e) {
        logWarn('playlists', 'lrclib 歌词兜底失败:', e);
        return null;
      }
    },
  };
}

function _llmRadioEmoji(r) {
  if (!r) return '';
  return r.isWordLevel ? '逐字' : '逐行';
}

async function openLocalLyricMatch(idx, folder) {
  const song = localSongsCache[idx];
  if (!song) return;
  if (typeof setHint === 'function') setHint(`正在为「${song.title || '未知歌曲'}」在线检索歌词…`);

  /* 动态创建弹窗（复用 lyric-source 系列样式） */
  if (_llmOverlayRef.el && _llmOverlayRef.el.isConnected) _llmOverlayRef.el.remove();
  const overlay = document.createElement('div');
  overlay.className = 'lyric-source-overlay visible';
  _llmOverlayRef.el = overlay;
  overlay.innerHTML = `
    <div class="lyric-source-panel" style="width:min(560px,100%);">
      <div class="lyric-source-header">
        <span class="lyric-source-title">歌词匹配 · ${escapeHtml(song.title || '未知歌曲')}</span>
        <button class="lyric-source-close" data-llm-close="1" title="关闭"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"></line><line x1="18" y1="6" x2="6" y2="18"></line></svg></button>
      </div>
      <div class="lyric-source-body" id="llmBody" style="max-height:60vh;overflow-y:auto;padding:12px;">
        <div style="opacity:.65;text-align:center;padding:26px 0;">正在检索酷狗 / 网易云音乐 / QQ / LRCLIB…</div>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay || e.target.closest('[data-llm-close="1"]')) overlay.remove();
  });

  const body = overlay.querySelector('#llmBody');
  const meta = {
    title: song.title || '',
    artist: song.artist || '',
    album: song.album || '',
    duration: Number(song.duration) || 0
  };

  /* 4 源获词器（与本地导入共用同一套取词逻辑，不伪造未返回的歌名/歌手） */
  const f = createLocalLyricFetchers({ ...meta, manual: true });
  const sources = [
    { label: '酷狗音乐', key: 'kugou', fn: () => f.fetchKugou(meta.title, meta.artist) },
    { label: '网易云音乐', key: 'netease', fn: () => f.fetchNetease(meta.title, meta.artist) },
    { label: 'QQ音乐', key: 'tencent', fn: () => f.fetchQQ(meta.title, meta.artist) },
    { label: 'LRCLIB 开放词库', key: 'lrclib', fn: () => f.fetchLrcLib(meta.title, meta.artist) },
  ];

  const outcomes = (await Promise.all(sources.map(async (s) => {
    try {
      const r = await s.fn();
      if (!r || !Array.isArray(r.lines) || r.lines.length === 0) return { src: s, cand: null };
      const cand = {
        ...r,
        label: s.label,
        title: r.title || '',
        artist: r.artist || '',
        album: r.album || '',
        duration: Number(r.duration) || 0,
      };
      cand.score = calculateLyricMatchScore(meta, cand);
      return { src: s, cand };
    } catch (e) {
      logCatch('playlists', e);
      return { src: s, cand: null };
    }
  })));
  const cands = outcomes.map(o => o.cand).filter(Boolean).sort((a, b) => b.score - a.score);

  if (cands.length === 0) {
    body.innerHTML = `<div style="opacity:.65;text-align:center;padding:26px 0;">未检索到可用歌词，可尝试上传本地 LRC 文件。</div>`;
    return;
  }

  body.innerHTML = cands.map((c, i) => {
    const first = i === 0 && c.score >= 70;
    const tagCls = c.isWordLevel ? 'feat-active' : 'score-med';
    const scoreCls = c.score >= 85 ? 'score-high' : (c.score >= 65 ? 'score-med' : 'score-low');
    return `
      <div class="lyric-source-option" data-llm-pick="${i}" style="align-items:flex-start;gap:10px;${first ? 'border-color:var(--theme-color,#3b82f6);' : ''}">
        <div style="flex:1;min-width:0;">
          <div style="font-weight:600;font-size:13px;color:#fff;display:flex;align-items:center;gap:6px;">
            ${escapeHtml(c.title || '（无曲名）')} ${first ? '<span style="font-size:10px;color:var(--theme-color,#3b82f6);">推荐</span>' : ''}
          </div>
          <div style="font-size:11px;opacity:.7;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(c.artist || '未知歌手')}</div>
        </div>
        <span class="lyric-badge ${tagCls}" style="flex:0 0 auto;">${_llmRadioEmoji(c)}</span>
        <span class="lyric-badge ${scoreCls}" style="flex:0 0 auto;">${c.score}%</span>
        <div style="flex:0 0 auto;display:flex;gap:8px;">
          <span class="lyric-badge" style="flex:0 0 auto;">${escapeHtml(c.sourceName || c.label)}</span>
          <button class="setting-btn primary" style="padding:4px 12px;" data-llm-adopt="${i}">采用</button>
        </div>
      </div>`;
  }).join('') + `<div style="text-align:center;padding:8px 0 2px;"><span class="setting-desc" style="margin:0;font-size:11px;">候选预览：${cands.map(c => (c.lines[0] && (c.lines[0].original || c.lines[0].text)) || '—').filter(Boolean).slice(0, 1).map(t => escapeHtml(String(t).slice(0, 30))).join('')}</span></div>`;

  /* 采用：转换 E-LRC 并保存 */
  const adopt = async (c) => {
    try {
      if (typeof setHint === 'function') setHint(`已采用「${c.title || meta.title}」歌词，保存中…`);
      const elrc = convertToEnhancedLrc(c.lines, { title: meta.title, artist: meta.artist, album: meta.album, duration: meta.duration });
      const ok = await localMusicManager.uploadCustomLrc(folder, elrc, true);
      if (typeof setHint === 'function') setHint(ok ? `✅ 已采用「${c.title || meta.title}」逐字歌词` : '保存失败，请重试');
      overlay.remove();
      renderLocalMusicDetail();
    } catch (err) {
      logWarn('playlists', '[LocalMusicMatch] 保存失败:', err);
      if (typeof setHint === 'function') setHint('保存失败：' + (err && err.message ? err.message : '未知错误'));
    }
  };
  body.addEventListener('click', (e) => {
    const pickEl = e.target.closest('[data-llm-pick]');
    const adoptBtn = e.target.closest('[data-llm-adopt]');
    if (pickEl && !adoptBtn) {
      /* 点整行 → 预览/聚焦该候选（简化：仅高亮） */
      body.querySelectorAll('[data-llm-pick]').forEach(x => x.style.borderColor = 'transparent');
      pickEl.style.borderColor = 'var(--theme-color,#3b82f6)';
    }
    if (adoptBtn) {
      const c = cands[Number(adoptBtn.dataset.llmAdopt)];
      if (c) adopt(c);
    }
  });
}
if (typeof window !== 'undefined') Aria.__openLocalLyricMatch = openLocalLyricMatch;

/* 渲染当前播放队列详情 */
function renderNowPlayingDetail(opts = {}) {
            if (!opts.fromHistory) pushPlDetail('now', { kind: 'now' }, '当前播放');
            resetListScroll();
            invalidateSelfPlatRenders();
            playlistViewMode = 'detail';
            currentPlaylistId = '__now_playing__';
            syncPlaylistHeaderCtxBtns();
            playlistsTitleEl.textContent = '当前播放';
            playlistBackBtn.classList.add('visible');
            playlistCreateBox.style.display = 'none';

            if (playlist.length === 0) {
                Aria.__clearSongView?.(playlistsListEl, false);
                playlistsListEl.innerHTML = '<div class="empty-hint">播放队列为空</div>';
                playlistsHintEl.textContent = '';
                return;
            }
            playlistsHintEl.textContent = `共 ${playlist.length} 首歌曲`;
            let html = '';
            html += `
                <div class="rank-list-head">
                    <div class="play-all-btn" id="playAllBtn" data-pid="__now_playing__">
                        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.69L9.54 5.98A.998.998 0 0 0 8 6.82z"></path></svg>
                        <span>播放全部（${playlist.length}）</span>
                    </div>
                    ${playlist.length >= 2 ? `<button class="setting-btn icon-btn" id="npShuffleBtn" title="随机排序（打乱当前队列）" aria-label="随机排序" style="width:34px;height:34px;padding:0;display:inline-flex;align-items:center;justify-content:center;">
                        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 3 21 3 21 8"></polyline><line x1="4" y1="20" x2="21" y2="3"></line><polyline points="21 16 21 21 16 21"></polyline><line x1="15" y1="15" x2="21" y2="21"></line><line x1="4" y1="4" x2="9" y2="9"></line></svg>
                    </button>` : ''}
                </div>`;
            playlist.forEach((track, idx) => {
                const title = escapeHtml(track.title || '未知歌曲');
                const artist = escapeHtml(track.artist || '未知歌手');
                const cover = track.cover || '';
                const isActive = (idx === currentTrackIndex);
                const srcIconHtml = songSourceIconHtml(track, 13);
                html += ``
                    + `<div class="result-item${isActive ? ' now-playing-active' : ''}" data-sidx="${idx}">`
                        + `<img class="result-cover" src="${escapeHtml(cover)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`
                        + `<div class="result-info">`
                            + `<div class="result-title">${title}</div>`
                            + `<div class="result-artist result-artist-with-src">${srcIconHtml}<span class="result-artist-txt">${artist}</span></div>`
                        + `</div>`
                        + `<div class="result-actions">`
                            + `<button class="result-action-btn" data-action="addpl-np" data-sidx="${idx}" title="添加到歌单">`
                                + `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>`
                            + `</button>`
                            + `<button class="fav-item-delete" data-del-np="${idx}" title="从队列移除">`
                                + `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">`
                                    + `<line x1="6" y1="6" x2="18" y2="18"></line>`
                                    + `<line x1="18" y1="6" x2="6" y2="18"></line>`
                                + `</svg>`
                            + `</button>`
                        + `</div>`
                    + `</div>`;
            });
            playlistsListEl.innerHTML = html;
            Aria.__mountSongView(playlistsListEl);
            playlistsListEl?.classList.remove('pl-uni-aura-host');
            enhanceDetailContainer(playlistsListEl, {
                title: '当前播放',
                badge: '播放队列',
                songs: playlist,
                cover: (currentSongData && currentSongData.cover) || (playlist.find(t => t && t.cover) || {}).cover || '',
            });
            /* ★ 随机排序（当前播放页）：复用 245 队列面板的洗牌逻辑，只洗队列不动歌单 */
            const _npShuffle = document.getElementById('npShuffleBtn');
            if (_npShuffle) {
                _npShuffle.onclick = () => {
                    if (typeof globalThis.__shufflePlayQueue === 'function') globalThis.__shufflePlayQueue();
                    renderNowPlayingDetail();
                };
            }
        }

/* 渲染歌单详情视图 */
function renderPlaylistDetail(playlistId, opts = {}) {
            if (!opts.fromHistory) {
                const prePl = getPlaylists().find(p => p.id === playlistId);
                if (prePl) pushPlDetail(`custom:${playlistId}`, { kind: 'custom', pid: playlistId }, prePl.name || '');
            }
            resetListScroll();
            invalidateSelfPlatRenders();
            const playlists = getPlaylists();
            const pl = playlists.find(p => p.id === playlistId);
            if (!pl) { renderPlaylistsView(); return; }
            playlistViewMode = 'detail';
            currentPlaylistId = playlistId;
            syncPlaylistHeaderCtxBtns();
            playlistsTitleEl.textContent = pl.name;
            playlistBackBtn.classList.add('visible');
            playlistCreateBox.style.display = 'none';

            if (pl.songs.length === 0) {
                playlistsListEl?.classList.remove('pl-detail-enhanced', 'pl-uni-aura-host');
                Aria.__clearSongView?.(playlistsListEl, false);
                playlistsListEl.innerHTML = '<div class="empty-hint">歌单暂无歌曲</div>';
                playlistsHintEl.textContent = '';
                return;
            }
            playlistsHintEl.textContent = `共 ${pl.songs.length} 首歌曲`;
            let html = '';
            /* ★ 歌单批量操作状态（编辑模式：勾选 → 删除选中） */
            const bEdit = globalThis.plMultiEdit === true;
            if (!(globalThis.plMultiSel instanceof Set)) globalThis.plMultiSel = new Set();
            const bSel = globalThis.plMultiSel;
            /* 整单播放入口 + 批量编辑切换 */
            html += `
                <div class="rank-list-head">
                    <div class="play-all-btn" id="playAllBtn" data-pid="${escapeHtml(pl.id)}">
                        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.69L9.54 5.98A.998.998 0 0 0 8 6.82z"></path></svg>
                        <span>播放全部（${pl.songs.length}）</span>
                    </div>
                    ${bEdit
                        ? `<label class="pl-batch-all" title="全选/全不选">
                            <input type="checkbox" id="plBatchAll"${bSel.size === pl.songs.length && pl.songs.length > 0 ? ' checked' : ''}>
                            <span id="plBatchAllLabel">${bSel.size === pl.songs.length && pl.songs.length > 0 ? '全不选' : '全选'}</span>
                          </label>
                          <button class="setting-btn primary" id="plBatchDone" style="padding:6px 10px;white-space:nowrap;">
                            ${bSel.size > 0 ? `删除选中(<b id="plSelCount">${bSel.size}</b>)` : '完成'}</button>`
                        : `<button class="setting-btn" id="plBatchToggle" style="padding:6px 10px;white-space:nowrap;">多选</button>
                           <button class="setting-btn icon-btn" id="plShuffleBtn" title="随机排序（打乱本歌单顺序）" aria-label="随机排序" style="width:34px;height:34px;padding:0;display:inline-flex;align-items:center;justify-content:center;">
                             <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 3 21 3 21 8"></polyline><line x1="4" y1="20" x2="21" y2="3"></line><polyline points="21 16 21 21 16 21"></polyline><line x1="15" y1="15" x2="21" y2="21"></line><line x1="4" y1="4" x2="9" y2="9"></line></svg>
                           </button>
                           <button class="setting-btn icon-btn" id="plBatchDl" title="批量下载整单歌曲" aria-label="批量下载" style="width:34px;height:34px;padding:0;display:inline-flex;align-items:center;justify-content:center;">
                             <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                           </button>
                           <button class="setting-btn icon-btn" id="plMergeBtn" title="合并到其它歌单" aria-label="合并到其它歌单" style="width:34px;height:34px;padding:0;display:inline-flex;align-items:center;justify-content:center;">
                             <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 11H5m14 0l-4-4m4 4l-4 4"></path><path d="M5 19h9"></path><path d="M5 5h9"></path></svg>
                           </button>`}
                </div>`;
            /* ★ 宫格切换按钮挂载已移至 innerHTML 注入之后（见 L1427） */
            const favs = getFavorites();
            pl.songs.forEach((song, idx) => {
                const title = escapeHtml(song.title || '未知歌曲');
                const artist = escapeHtml(song.artist || '未知歌手');
                const cover = song.cover || '';
                const songKey = song.key || '';
                const isFav = favs.some(f => f.key === songKey);
                const coverHtml = cover
                    ? `<img class="result-cover" src="${escapeHtml(cover)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`
                    : `<div class="result-cover" style="display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,0.1);"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="rgba(255,255,255,0.4)" stroke-width="2"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg></div>`;
                const checked = bSel.has(idx) ? ' checked' : '';
                const srcIconHtml = songSourceIconHtml(song, 13);
                html += `
                    <div class="result-item playlist-song-drag-item${bEdit ? ' pl-edit-on' : ''}" draggable="true" data-pid="${escapeHtml(pl.id)}" data-sidx="${idx}">
                        ${bEdit ? `<input type="checkbox" class="pl-multi-cb" data-sidx="${idx}"${checked}>` : ''}
                        ${coverHtml}
                        <div class="result-info">
                            <div class="result-title">${title}</div>
                            <div class="result-artist result-artist-with-src">${srcIconHtml}<span class="result-artist-txt">${artist}</span></div>
                        </div>
                        <div class="result-actions">
                            <button class="result-action-btn" data-action="playnext-pl" data-sidx="${idx}" title="下一首播放">
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4l8 5-8 5V4z"></path><line x1="15" y1="6" x2="21" y2="6"></line><line x1="15" y1="12" x2="21" y2="12"></line><line x1="5" y1="18" x2="21" y2="18"></line></svg>
                            </button>
                            <button class="result-action-btn" data-action="addnow-pl" data-sidx="${idx}" title="加入当前播放">
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5v14l11-7z"></path></svg>
                            </button>
                            <button class="result-action-btn ${isFav ? 'active-fav' : ''}" data-action="fav-pl" data-sidx="${idx}" title="${isFav ? '取消收藏' : '收藏'}">
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="${isFav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"></path></svg>
                            </button>
                            ${bEdit ? '' : `<button class="fav-item-delete" data-del-song="${idx}" title="移除">
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
                                    <line x1="6" y1="6" x2="18" y2="18"></line>
                                    <line x1="18" y1="6" x2="6" y2="18"></line>
                                </svg>
                            </button>`}
                        </div>
                    </div>`;
            });
            playlistsListEl.innerHTML = html;

            /* ★ 修复：宫格切换按钮须在 new innerHTML 注入后挂载（此前在赋值前 query，
               .rank-list-head 取到旧视图残留/为空 → 所有歌单详情（含链接导入）缺切换按钮） */
            Aria.__mountSongView(playlistsListEl);
            playlistsListEl?.classList.remove('pl-uni-aura-host');
            enhanceDetailContainer(playlistsListEl, {
                title: pl.name || '未命名歌单',
                badge: '自建歌单',
                songs: pl.songs,
                cover: pl.cover || '',
            });

            /* ★ 批量操作交互：多选切换 / 勾选 / 删除选中 / 批量下载 / 合并到... */
            const _batchToggle = document.getElementById('plBatchToggle');
            const _batchDone = document.getElementById('plBatchDone');
            const _batchDl = document.getElementById('plBatchDl');
            const _mergeBtn = document.getElementById('plMergeBtn');
            /* ★ 随机排序：Fisher-Yates 打乱歌单本身并保存；编辑模式不渲染此按钮，
               勾选索引（plMultiSel / data-sidx）以渲染时的顺序为准，洗牌会错位 */
            const _shuffleBtn = document.getElementById('plShuffleBtn');
            if (_shuffleBtn) {
                _shuffleBtn.onclick = () => {
                    const plRef = getPlaylists().find(p => p.id === playlistId);
                    if (!plRef || plRef.songs.length < 2) return;
                    const arr = plRef.songs;
                    for (let i = arr.length - 1; i > 0; i--) {
                        const j = Math.floor(Math.random() * (i + 1));
                        const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
                    }
                    if (arr.length > 0) plRef.cover = arr[0].cover || '';
                    savePlaylists(getPlaylists());
                    globalThis.plMultiSel = new Set();
                    renderPlaylistDetail(playlistId);
                    if (typeof window.showToast === 'function') window.showToast('歌单已随机排序');
                };
            }
            if (_batchDl) {
                _batchDl.onclick = () => {
                    if (typeof window.batchDownloadSongs === 'function') {
                        window.batchDownloadSongs(pl.songs, pl.name + ' ');
                    } else if (typeof setHint === 'function') setHint('批量下载暂不可用');
                };
            }
            if (_mergeBtn) {
                _mergeBtn.onclick = () => {
                    if (typeof window.mergePlaylistInto === 'function') window.mergePlaylistInto(playlistId);
                    else if (typeof setHint === 'function') setHint('合并暂不可用');
                };
            }
            if (_batchToggle) {
                _batchToggle.onclick = () => {
                    globalThis.plMultiEdit = true;
                    globalThis.plMultiSel = new Set();
                    renderPlaylistDetail(playlistId);
                };
            }
            /* ★ 编辑模式下「全选 / 全不选」 */
            const _batchAll = document.getElementById('plBatchAll');
            const _batchAllLabel = document.getElementById('plBatchAllLabel');
            if (_batchAll) {
                _batchAll.onchange = () => {
                    const sel = globalThis.plMultiSel || new Set();
                    if (_batchAll.checked) pl.songs.forEach((_, i) => sel.add(i));
                    else sel.clear();
                    renderPlaylistDetail(playlistId);
                };
                if (_batchAllLabel) {
                    _batchAllLabel.textContent = _batchAll.checked ? '全不选' : '全选';
                }
            }
            if (_batchDone) {
                _batchDone.onclick = () => {
                    const sel = globalThis.plMultiSel || new Set();
                    if (sel.size > 0) {
                        const idxs = Array.from(sel).sort((a, b) => b - a);
                        const plRef = getPlaylists().find(p => p.id === playlistId);
                        if (plRef) {
                            idxs.forEach(i => { if (i >= 0 && i < plRef.songs.length) plRef.songs.splice(i, 1); });
                            if (plRef.songs.length > 0) plRef.cover = plRef.songs[0].cover || '';
                            savePlaylists(getPlaylists());
                        }
                    }
                    globalThis.plMultiEdit = false;
                    globalThis.plMultiSel = new Set();
                    renderPlaylistDetail(playlistId);
                };
            }
            if (bEdit) {
                playlistsListEl.querySelectorAll('.pl-multi-cb').forEach(cb => {
                    /* 阻止勾选冒泡到 item，避免触发放歌 */
                    cb.addEventListener('click', (e) => { e.stopPropagation(); });
                    cb.onchange = () => {
                        const i = Number(cb.dataset.sidx);
                        if (cb.checked) globalThis.plMultiSel.add(i);
                        else globalThis.plMultiSel.delete(i);
                        const cnt = document.getElementById('plSelCount');
                        if (cnt) cnt.textContent = String(globalThis.plMultiSel.size);
                        const done = document.getElementById('plBatchDone');
                        if (done) {
                            done.innerHTML = globalThis.plMultiSel.size > 0
                                ? `删除选中(<b id="plSelCount">${globalThis.plMultiSel.size}</b>)`
                                : '完成';
                        }
                        /* 同步「全选/全不选」勾选与文案 */
                        const allBox = document.getElementById('plBatchAll');
                        const allLabel = document.getElementById('plBatchAllLabel');
                        const allChecked = globalThis.plMultiSel.size === pl.songs.length && pl.songs.length > 0;
                        if (allBox) allBox.checked = allChecked;
                        if (allLabel) allLabel.textContent = allChecked ? '全不选' : '全选';
                    };
                });
                /* 编辑模式下关闭拖拽排序，避免误触 */
                playlistsListEl.querySelectorAll('.playlist-song-drag-item').forEach(el => { el.draggable = false; });
            }
            _bindFlipDrag(playlistsListEl, '.playlist-song-drag-item', () => {
                const songEls = Array.from(playlistsListEl.querySelectorAll('.playlist-song-drag-item'));
                const originalSongs = [...pl.songs];
                const newSongs = [];
                songEls.forEach(el => {
                    const origIdx = parseInt(el.dataset.sidx, 10);
                    if (!isNaN(origIdx) && originalSongs[origIdx]) {
                        newSongs.push(originalSongs[origIdx]);
                    }
                });
                if (newSongs.length === pl.songs.length) {
                    pl.songs = newSongs;
                    if (pl.songs.length > 0) pl.cover = pl.songs[0].cover || '';
                    savePlaylists(playlists);
                    /* 更新 DOM 上的 sidx 索引标记 */
                    songEls.forEach((el, newIdx) => {
                        el.dataset.sidx = newIdx;
                        el.querySelectorAll('[data-sidx]').forEach(btn => btn.dataset.sidx = newIdx);
                        el.querySelectorAll('[data-del-song]').forEach(btn => btn.dataset.delSong = newIdx);
                    });
                }
            });
        }

/* 渲染添加到歌单选择列表 */
function renderAddToPlaylistList() {
            const playlists = getPlaylists();
            if (playlists.length === 0) {
                addToPlaylistListEl.innerHTML = '<div class="empty-hint">还没有歌单，请先创建</div>';
                addToPlaylistHintEl.textContent = '';
                return;
            }
            const { song: targetSong, key: songKey } = _resolveAddTarget();
            addToPlaylistHintEl.textContent = `当前歌曲: ${targetSong ? targetSong.title : '未知'}`;
            let html = '';
            playlists.forEach(pl => {
                const name = escapeHtml(pl.name || '未命名歌单');
                const count = pl.songs.length;
                const exists = pl.songs.some(s => s.key === songKey);
                html += `
                    <div class="add-to-playlist-item ${exists ? 'disabled' : ''}" data-pid="${escapeHtml(pl.id)}">
                        <div class="add-to-playlist-name">${name}</div>
                        ${exists ? '<span class="playlist-tag">已添加</span>' : ''}
                        <div class="add-to-playlist-count">${count} 首</div>
                    </div>`;
            });
            addToPlaylistListEl.innerHTML = html;
        }

/* 从歌单歌曲对象播放（复用 loadOnlineSong / 本地播放逻辑） */
async function playFromPlaylistSong(song) {
            if (!document.body.classList.contains('aria-hub-open')) closePlaylists();
            playlistsHintEl.textContent = `加载中: ${song.title}`;
            if (song.source && song.id) {
                const songInfo = { id: song.id, mid: song.mid || '', song: song.title, singer: song.artist, cover: song.cover };
                currentSource = song.source;
                await loadOnlineSong(songInfo, true);
                playlistsHintEl.textContent = '';
            } else if (song.url) {
                const gen = beginTrackPlayback(song);
                playlist = [{ url: song.url, title: song.title, artist: song.artist }];
                currentTrackIndex = 0;
                audio.pause();
                audio.removeAttribute('src');
                audio.src = getStreamCachedAudioUrl(song.url, song.mid || song.id || song.title);
                audio.load();
                songTitleEl.textContent = song.title;
                songArtistEl.textContent = song.artist;
                currentSongData = { title: song.title, artist: song.artist, cover: song.cover || '', source: 'local', url: song.url };
                currentSongKey = makeSongKey(currentSongData);
                lyricOffset = getLyricOffset(currentSongKey); updateLyricOffsetUI();
                updateLineTimes();
                updateFavoriteBtn();
                if (song.cover) { setCoverImage(song.cover); setBlurBackground(song.cover); }
                playlistsHintEl.textContent = '';
                /* 等待音频就绪后再播放（统一走 _playLocalTrackOnReady，失败/超时提示歌单侧文案） */
                _playLocalTrackOnReady(gen, {
                    refill: false, stagger: false,
                    onPlayFail: () => { playlistsHintEl.textContent = '播放失败'; },
                    onTimeout: () => { playlistsHintEl.textContent = '音频加载超时'; }
                });
            }
        }

/* 歌单详情中收藏/取消收藏某首歌曲 */
function togglePlaylistSongFav(sidx) {
            if (!currentPlaylistId) return;
            const playlists = getPlaylists();
            const pl = playlists.find(p => p.id === currentPlaylistId);
            if (!pl || !pl.songs[sidx]) return;
            const song = pl.songs[sidx];
            const songKey = song.key || makeSongKey(song);
            toggleFavCore(song, { key: songKey });
            if (currentSongKey === songKey) updateFavoriteBtn();
            renderPlaylistDetail(currentPlaylistId);
            if (favoritesOverlay.classList.contains('visible')) renderFavoritesList();
        }

/* 整单播放：把歌单所有歌曲放入 playlist 依次播放 */
async function playEntirePlaylist(playlistId) {
            const playlists = getPlaylists();
            const pl = playlists.find(p => p.id === playlistId);
            if (!pl || pl.songs.length === 0) return;
            if (!document.body.classList.contains('aria-hub-open')) closePlaylists();
            playlistsHintEl.textContent = `正在加载歌单: ${pl.name}`;
            const q = buildCollectionQueue(pl.songs, 0);
            if (!q.playlist.length) return;
            playlist = q.playlist;
            currentTrackIndex = q.currentTrackIndex;
            await loadPlaylistTrack(currentTrackIndex);
            playlistsHintEl.textContent = '';
        }

export { _bindLocalMusicBannerEvents, addToPlaylist, addToPlaylistCloseBtn, addToPlaylistHintEl, addToPlaylistListEl, addToPlaylistOverlay, clearPendingAddToPlaylistSong, createPlaylist, deletePlaylist, generatePlaylistId, getPlaylists, importConfirmBtn, importHintEl, importPlaylistCloseBtn, importPlaylistOverlay, importProgressFill, importProgressText, importProgressWrap, importUrlInput, playEntirePlaylist, playFromPlaylistSong, playLocalMusicSong, playlistBackBtn, playlistCreateBox, playlistCreateConfirmBtn, playlistCreateToggleBtn, playlistImportToggleBtn, playlistNameInput, playlistSaveQueueBtn, playlistsCloseBtn, playlistsHintEl, playlistsListEl, playlistsOverlay, playlistsTitleEl, removeFromPlaylist, renamePlaylist, renderAddToPlaylistList, renderLocalMusicDetail, renderNowPlayingDetail, renderPlaylistDetail, renderPlaylistsView, savePlaylists, saveQueueAsPlaylist, setPendingAddToPlaylistSong, togglePlaylistSongFav };
