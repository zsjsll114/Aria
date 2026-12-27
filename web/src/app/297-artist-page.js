/* ============================================================
 * 297-artist-page.js — 歌手页（全屏 overlay，无前端路由）
 *
 * 形态对齐 rankingsOverlay（258）：独占显示、顶部标题 + 关闭、内部滚动容器。
 * 入口有三处（Phase 1 先接搜索结果）：
 *   · 搜索结果行的歌手名（150 渲染的 .artist-link）
 *   · 播放器下方 #songArtist（Phase 2）
 *   · 榜单/歌单/收藏列表（Phase 2）
 *
 * ★ 独占显示不是洁癖：这些 overlay 同为全屏层且 z-index 互有高低，叠加时
 *   上层会吃掉下层的点击热区（258 的 openRankings 注释记录了同类故障）。
 *
 * ★ 竞态：openArtist 期间用户可能点开另一位歌手 —— 用 _seq 序号丢弃过期响应，
 *   否则先慢后快的两个请求会让页面显示 A 的头像配 B 的歌曲。
 * ============================================================ */
import { escapeHtml as esc } from '../utils/formatters.js';
import { hueOfName } from '../utils/colorUtils.js';
import { logCatch } from '../services/log.js';
import { fetchAlbumTracks, fetchArtist } from '../services/artistApi.js';
import { buildCollectionQueue, enqueueTrack } from '../core/playlistQueue.js';
import { getFavorites, setHint, toggleFavCore } from './120-search-results.js';
import { loadPlaylistTrack, openAddToPlaylist } from './135-crossfade.js';
import { loadOnlineSong } from './175-track-index-online.js';
import { bindUniversalSleeveEffects, enhanceTracklistOnly, mountUniversalGalleryControls } from '../ui/playlistDetailShell.js';
import { pickDeterministicRgb, rgbTupleToCssVar } from '../core/playlistGallery.js';

function el(id) { return document.getElementById(id); }

const SRC_LABEL = { tencent: 'QQ音乐', netease: '网易云音乐', kugou: '酷狗音乐', kuwo: '酷我音乐' };

/* 与搜索页共用的歌曲键规则（120 的 makeSongKey 同义：source:id） */
function keyOf(song) {
    if (!song) return '';
    if (song.source && song.id) return `${song.source}:${song.id}`;
    return '';
}

let _seq = 0;
let _albumSeq = 0;
let _current = null;      /* 当前歌手描述符 */
let _data = null;         /* 最近一次拉到的详情 */
let _activeAlbum = null;  /* 当前展开的专辑详情：{ meta, loading, data } */
let _tab = 'songs';

/* ---------------- 打开 / 关闭 ---------------- */

const EXCLUSIVE = [
    'rankingsOverlay', 'playlistsOverlay', 'searchOverlay', 'favoritesOverlay',
    'addToPlaylistOverlay', 'selfFavOverlay', 'recentOverlay', 'statsOverlay',
    'ariaHomeOverlay',
];

/* ★ 返回上下文（2026-10-03 真机实测复现）：从歌曲卡片的歌手名点进来时，
   底下还压着「搜索结果 / 榜单 / 歌单 / 收藏」这一层。openArtist 会把它们全部
   摘掉 .visible（EXCLUSIVE，避免全屏层叠压吃点击热区），但 closeArtist 原来
   只关自己 —— 用户就被直接扔回播放器主界面，刚才那页列表连同滚动位置全丢。
   （探针实测：关掉歌手页后 `#searchOverlay.visible === false`。）
   现在开页前快照「哪一层 + 各滚动容器的 scrollTop」，关闭时原样还原。
   显隐走 opacity/visibility（motion.css），display 恒为 flex —— 所以隐藏期间
   scrollTop 本来就保得住，这里仍然显式恢复，防的是还原时列表被重渲染。 */
let _returnCtx = null;

function snapshotReturnContext() {
    for (const id of EXCLUSIVE) {
        const node = el(id);
        if (!node || !node.classList.contains('visible')) continue;
        const scrolls = [];
        node.querySelectorAll('*').forEach(n => {
            if (n.scrollTop > 0) scrolls.push([n, n.scrollTop]);
        });
        return { id, scrolls };
    }
    return null;
}

export async function openArtist(artist, opts = {}) {
    if (!artist) return;
    if (typeof artist === 'string') {
        const name = artist.trim();
        if (!name) return;
        artist = { name, source: (opts && opts.source) || '' };
    }
    const hasId = !!(artist.artistId || artist.artistMid);
    if (!hasId && !artist.name) return;
    const ov = el('artistOverlay');
    if (!ov) return;

    _returnCtx = snapshotReturnContext();

    EXCLUSIVE.forEach(id => el(id)?.classList.remove('visible'));
    document.querySelectorAll('.aria-dialog-overlay').forEach(n => {
        try { n.remove(); } catch (e) { logCatch('artistPage', e); }
    });

    const my = ++_seq;
    _albumSeq++;
    _current = artist;
    _data = null;
    _activeAlbum = null;
    _tab = 'songs';

    const title = el('artistPageTitle');
    if (title) title.textContent = SRC_LABEL[artist.source] || '歌手';
    renderHead(artist);
    renderTabs();
    setBodySkeleton();
    ov.classList.add('is-artist-loading');
    ov.classList.add('visible');
    const avEl = el('artistAvatar');
    if (avEl) globalThis.Aria?.sharedTransition?.play('artist-avatar', avEl);
    const scroller = el('artistList');
    if (scroller) scroller.scrollTop = 0;

    const data = await fetchArtist(artist, opts);
    if (my !== _seq) return;      /* 期间又开了别的歌手 → 丢弃本次响应 */

    _data = data;
    ov.classList.remove('is-artist-loading');
    if (data && data.name) {
        _current = Object.assign({}, artist, {
            name: data.name,
            avatar: data.avatar || artist.avatar || '',
            stat: data.stat || '',
        });
    }
    renderHead(_current);
    renderTabs(_current);
    renderTab();
}

export function closeArtist() {
    const ov = el('artistOverlay');
    if (!ov || !ov.classList.contains('visible')) return;
    ov.classList.remove('visible');
    /* 还原进入前的浮层（见 _returnCtx 注释）。ctx 一次性消费：重复调用 closeArtist
       不会把已经还原的层再翻出来。 */
    const ctx = _returnCtx;
    _returnCtx = null;
    if (!ctx) return;
    const node = el(ctx.id);
    if (!node) return;
    node.classList.add('visible');
    (ctx.scrolls || []).forEach(([n, top]) => {
        if (n && n.isConnected) n.scrollTop = top;
    });
}

export function isArtistPageOpen() { return !!el('artistOverlay')?.classList.contains('visible'); }

/* ---------------- 头部 ---------------- */

function renderHead(a) {
    /* ★ 三处信息源要合并着读：openArtist 时只有入口给的那点信息（可能带头像、多半没有
       统计），详情回来后才补齐。此前只看入参 a，导致「头像明明拉到了却不显示」——
       因为 _current 是 Object.assign({}, artist, {name}) 合出来的，avatar/stat 都丢了。 */
    const src = (a && a.source) || (_data && _data.source) || '';
    const name = (a && a.name) || (_data && _data.name) || '未知歌手';
    const avatar = (a && a.avatar) || (_data && _data.avatar) || '';
    const stat = (_data && _data.stat) || (a && a.stat) || '';

    const av = el('artistAvatar');
    if (av) {
        /* ★ 2026-10-03：无头像（酷狗 UGC 号上游就没有头像）或头像图 404 时，
           不再留一个灰圈，而是「按名字取色的纯色底 + 首字」——与搜索页歌手卡
           同一套观感，色相共用 utils/colorUtils.hueOfName（同一个人在两处同色）。
           ★ 首字必须用 textContent 写：歌手名来自上游，不能走 innerHTML。
           ★ 首字是常驻的，靠 .has-img 隐藏：这样图片 404 时只要去掉 has-img
           就自动露出首字，不需要给 background-image 挂 onerror（它没有）。 */
        let ini = av.querySelector('.artist-avatar-initial');
        if (!ini) {
            ini = document.createElement('span');
            ini.className = 'artist-avatar-initial';
            av.appendChild(ini);
        }
        ini.textContent = String(name || '?').slice(0, 1).toUpperCase();
        av.style.setProperty('--ah', String(hueOfName(name)));
        if (avatar) {
            /* background-image 里不需要 HTML 转义，但要把可能破坏 url() 的字符去掉 */
            const url = String(avatar).replace(/["\\()\s]/g, '');
            av.style.backgroundImage = `url("${url}")`;
            av.classList.add('has-img');
            /* ★ background-image 没有 onerror，若头像 404 会一直挂着 has-img
               → 首字被藏、图又加载不出来 → 又变成空气泡。用 Image 预载探测一次，
               失败即摘 has-img + 清 backgroundImage，露出纯色底 + 首字。 */
            if (av._avatarProbe !== url) {
                av._avatarProbe = url;
                const probe = new Image();
                probe.onerror = () => {
                    if (av._avatarProbe !== url) return;
                    av.classList.remove('has-img');
                    av.style.backgroundImage = '';
                };
                probe.src = url;
            }
        } else {
            av._avatarProbe = '';
            av.style.backgroundImage = '';
            av.classList.remove('has-img');
        }
    }
    const nm = el('artistName');
    if (nm) nm.textContent = name;
    const sub = el('artistSub');
    if (sub) sub.textContent = [SRC_LABEL[src] || '', stat].filter(Boolean).join(' · ');

    const d = el('artistDesc');
    if (!d) return;
    const text = (_data && _data.desc) || '';
    if (!text) {
        d.textContent = '';
        d.style.display = 'none';
        return;
    }
    d.style.display = '';
    d.textContent = text;
    d.classList.remove('expanded');
}

/* ---------------- 标签页 ---------------- */

function renderTabs() {
    const tabs = el('artistTabs');
    if (!tabs) return;
    /* 专辑为空时整个 tab 条隐藏，避免点进去是空页 */
    const hasAlbums = !!(_data && _data.albums && _data.albums.length);
    tabs.style.display = hasAlbums ? '' : 'none';
    tabs.querySelectorAll('.artist-tab').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.atab === _tab);
    });
}

function renderTab() {
    const list = el('artistList');
    if (!list) return;
    list.scrollTop = 0;
    if (!_data) { setBodySkeleton(); return; }
    if (_tab === 'albums' && _activeAlbum) {
        const html = albumDetailHtml(_activeAlbum);
        const afterAlbumRender = () => {
            list.classList.remove('aria-ws-pane-enter');
            requestAnimationFrame(() => list.classList.add('aria-ws-pane-enter'));
            const heroCov = list.querySelector('.artist-album-hero-cover');
            if (heroCov instanceof HTMLElement) globalThis.Aria?.sharedTransition?.play('album-hero', heroCov);
        };
        if (globalThis.Aria && globalThis.Aria.skeleton) globalThis.Aria.skeleton.settle(list, html, afterAlbumRender);
        else { list.innerHTML = html; afterAlbumRender(); }
        list.classList.remove('pl-detail-enhanced', 'pl-uni-aura-host');
        if (_activeAlbum.data && _activeAlbum.data.songs && _activeAlbum.data.songs.length) {
            enhanceTracklistOnly(list, {
                songs: _activeAlbum.data.songs,
                cover: (_activeAlbum.data.cover || _activeAlbum.meta.cover || _data.avatar || ''),
                seed: (_activeAlbum.data.name || _activeAlbum.meta.name || 'album'),
                skipFilterBar: true,
            });
        }
        return;
    }
    const html = (_tab === 'albums') ? albumsHtml(_data) : songsHtml(_data);
    if (globalThis.Aria && globalThis.Aria.skeleton) globalThis.Aria.skeleton.settle(list, html);
    else list.innerHTML = html;

    if (_tab === 'songs' && _data.songs && _data.songs.length) {
        enhanceTracklistOnly(list, {
            songs: _data.songs,
            cover: (_data.avatar || (_data.songs[0] && _data.songs[0].cover) || ''),
            seed: (_data.name || 'artist'),
            skipFilterBar: false,
            filterBeforeSelector: '.result-item',
        });
    } else if (_tab === 'albums' && _data.albums && _data.albums.length) {
        list.classList.remove('pl-detail-enhanced');
        list.classList.add('pl-uni-aura-host');
        const grid = list.querySelector('.rank-board-grid');
        if (grid) {
            bindUniversalSleeveEffects(grid, { cardSelector: '.rank-board-card', coverSelector: '.pl-art-img', auraHost: list });
            mountUniversalGalleryControls(list, grid, {
                items: _data.albums.map((a) => ({
                    title: a.name || '',
                    subtitle: a.year || '',
                    badge: _data.name || '专辑',
                    cover: a.cover || '',
                })),
                openLabel: '查看专辑',
                onOpen: (idx) => {
                    const card = grid.querySelector(`.artist-album[data-album-idx="${idx}"]`);
                    if (card instanceof HTMLElement) card.click();
                },
            });
        }
    } else {
        list.classList.remove('pl-detail-enhanced', 'pl-uni-aura-host');
    }
}

function setBodySkeleton() {
    const list = el('artistList');
    if (!list) return;
    if (globalThis.Aria && globalThis.Aria.skeleton) {
        if (_tab === 'albums') {
            globalThis.Aria.skeleton.load(list, 'sleeve-cards', 8, { showUniBar: true });
        } else {
            globalThis.Aria.skeleton.load(list, 'detail-songs', 6, { skipHero: true, showIndex: false });
        }
    } else {
        list.innerHTML = '';
    }
}

/* ---------------- 视图 ---------------- */

function emptyHtml(text) {
    return `<div class="artist-empty">${esc(text)}</div>`;
}

function songsHtml(d) {
    if (d.empty) return emptyHtml('歌手信息暂时不可用');
    if (!d.songs.length) return emptyHtml(d.partial ? '作品暂时拉不到，稍后再试' : '暂无作品');
    const favs = getFavorites();
    let html = `<div class="play-all-btn" id="artistPlayAllBtn">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.69L9.54 5.98A.998.998 0 0 0 8 6.82z"></path></svg>
        <span>播放全部（${d.songs.length}）</span>
    </div>`;
    d.songs.forEach((s, i) => {
        const isFav = favs.some(f => f.key === keyOf(s));
        html += `<div class="result-item artist-song" data-idx="${i}">
            <img class="result-cover" src="${esc(s.cover || '')}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
            <div class="result-info">
                <div class="result-title">${esc(s.song || '未知歌曲')}</div>
                <div class="result-artist">${esc(s.album || '')}</div>
            </div>
            <div class="result-actions">
                <button class="result-action-btn" data-act="playnext" data-idx="${i}" title="下一首播放">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4l8 5-8 5V4z"></path><line x1="15" y1="6" x2="21" y2="6"></line><line x1="15" y1="12" x2="21" y2="12"></line><line x1="5" y1="18" x2="21" y2="18"></line></svg>
                </button>
                <button class="result-action-btn" data-act="addnow" data-idx="${i}" title="加入当前播放">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5v14l11-7z"></path></svg>
                </button>
                <button class="result-action-btn ${isFav ? 'active-fav' : ''}" data-act="fav" data-idx="${i}" title="${isFav ? '取消收藏' : '收藏'}">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="${isFav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"></path></svg>
                </button>
                <button class="result-action-btn" data-act="addpl" data-idx="${i}" title="添加到歌单">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                </button>
            </div>
        </div>`;
    });
    return html;
}

function albumsHtml(d) {
    if (!d.albums.length) return emptyHtml('暂无专辑');
    const pal = ['#5b6b7f', '#7a6f8e', '#7d8a6a', '#8a6a6a', '#6a7f8e', '#8e7a6a'];
    let html = '<div class="pl-uni-aura" aria-hidden="true"></div><div class="rank-board-grid is-sleeve-grid artist-album-grid">';
    d.albums.forEach((a, i) => {
        const bg = `linear-gradient(150deg,${pal[i % pal.length]},${pal[(i + 3) % pal.length]})`;
        const auraRgb = rgbTupleToCssVar(pickDeterministicRgb(a.name || String(i)));
        html += `<article class="rank-board-card artist-album pl-sleeve-card" data-album-idx="${i}" title="${esc(a.name)}" tabindex="0" style="--card-aura-rgb:${auraRgb};">
            <div class="pl-sleeve-inner">
                <div class="pl-sleeve-stage">
                    <div class="pl-sleeve-art">
                        ${a.cover
                            ? `<div class="pl-art-fallback" style="background:${bg};"></div><img class="pl-art-img is-overlay artist-album-cover" src="${esc(a.cover)}" alt="" loading="lazy" decoding="async" onerror="this.style.display='none'">`
                            : `<div class="pl-art-fallback" style="background:${bg};"></div>`}
                        <div class="pl-sleeve-glint" aria-hidden="true"></div>
                        ${a.year ? `<span class="pl-sleeve-badge">${esc(a.year)}</span>` : ''}
                    </div>
                </div>
                <div class="pl-sleeve-body rank-board-meta">
                    <div class="pl-sleeve-head">
                        <div class="rank-board-name artist-album-name pl-sleeve-title">${esc(a.name || '')}</div>
                        <div class="rank-board-count artist-album-year pl-sleeve-meta">${esc(a.year || '')}</div>
                    </div>
                </div>
            </div>
        </article>`;
    });
    return html + '</div>';
}

/* ---------------- 交互 ---------------- */

function activeSongList() {
    if (_tab === 'albums' && _activeAlbum && _activeAlbum.data && Array.isArray(_activeAlbum.data.songs)) {
        return _activeAlbum.data.songs;
    }
    return (_data && _data.songs) || [];
}

function songAt(i) {
    return activeSongList()[i] || null;
}

function albumDetailHtml(alState) {
    const meta = (alState && alState.meta) || {};
    const d = (alState && alState.data) || null;
    const title = (d && d.name) || meta.name || '未知专辑';
    const cover = (d && d.cover) || meta.cover || '';
    const year = (d && d.year) || meta.year || '';
    const songs = (d && Array.isArray(d.songs)) ? d.songs : [];
    const subParts = [(_current && _current.name) || '', year, songs.length ? `${songs.length} 首歌曲` : ''].filter(Boolean);

    let html = `<div class="artist-album-detail-bar">
        <button type="button" class="artist-album-back-btn" id="artistAlbumBackBtn">← 返回专辑列表</button>
    </div>`;
    html += `<div class="artist-album-hero">
        ${cover ? `<img class="artist-album-hero-cover" src="${esc(cover)}" alt="" onerror="this.style.visibility='hidden'">` : '<div class="artist-album-hero-cover"></div>'}
        <div class="artist-album-hero-meta">
            <div class="artist-album-hero-title">${esc(title)}</div>
            <div class="artist-album-hero-sub">${esc(subParts.join(' · '))}</div>
        </div>
    </div>`;

    if (alState.loading) {
        const sk = (globalThis.Aria && typeof globalThis.Aria.__skeleton === 'function')
            ? globalThis.Aria.__skeleton('album-tracks', 6)
            : emptyHtml('正在加载专辑曲目…');
        return html + sk;
    }
    if (!songs.length) {
        return html + emptyHtml('当前音源暂未返回该专辑曲目')
            + `<div class="artist-album-empty-actions"><button type="button" class="artist-album-back-btn" id="artistAlbumFallbackSearchBtn">去搜索页查找该专辑</button></div>`;
    }

    const favs = getFavorites();
    html += `<div class="play-all-btn" id="artistAlbumPlayAllBtn">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.69L9.54 5.98A.998.998 0 0 0 8 6.82z"></path></svg>
        <span>播放整张专辑（${songs.length}）</span>
    </div>`;
    songs.forEach((s, i) => {
        const isFav = favs.some(f => f.key === keyOf(s));
        html += `<div class="result-item artist-song" data-idx="${i}">
            <span class="artist-album-track-num">${i + 1}</span>
            <img class="result-cover" src="${esc(s.cover || cover)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
            <div class="result-info">
                <div class="result-title">${esc(s.song || '未知歌曲')}</div>
                <div class="result-artist">${esc(s.singer || (_current && _current.name) || '')}</div>
            </div>
            <div class="result-actions">
                <button class="result-action-btn" data-act="playnext" data-idx="${i}" title="下一首播放">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4l8 5-8 5V4z"></path><line x1="15" y1="6" x2="21" y2="6"></line><line x1="15" y1="12" x2="21" y2="12"></line><line x1="5" y1="18" x2="21" y2="18"></line></svg>
                </button>
                <button class="result-action-btn" data-act="addnow" data-idx="${i}" title="加入当前播放">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5v14l11-7z"></path></svg>
                </button>
                <button class="result-action-btn ${isFav ? 'active-fav' : ''}" data-act="fav" data-idx="${i}" title="${isFav ? '取消收藏' : '收藏'}">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="${isFav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"></path></svg>
                </button>
                <button class="result-action-btn" data-act="addpl" data-idx="${i}" title="添加到歌单">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                </button>
            </div>
        </div>`;
    });
    return html;
}

async function openAlbumDetail(album, opts = {}) {
    if (!album) return;
    if (!opts.fromHistory) {
        const aKey = album.id || album.mid || album.name || '';
        globalThis.Aria?.workspaceHub?.pushDetail?.('artist', {
            detailKey: `album:${aKey}`,
            detailData: { album: { ...album } },
            subTitle: album.name || '',
        });
    }
    const mySeq = ++_albumSeq;
    const src = (_data && _data.source) || (_current && _current.source) || '';
    _activeAlbum = { meta: album, loading: true, data: null };
    renderTab();
    const res = await fetchAlbumTracks(src, {
        ...album,
        artistName: (_current && _current.name) || '',
    });
    if (mySeq !== _albumSeq || !_activeAlbum) return;
    _activeAlbum = { meta: album, loading: false, data: res };
    renderTab();
}

async function playAllFromList(songs) {
    if (!Array.isArray(songs) || !songs.length) return;
    const fallbackSrc = (_current && _current.source) || '';
    const q = buildCollectionQueue(songs, 0, fallbackSrc);
    if (!q.playlist.length) return;
    playlist = q.playlist;
    currentTrackIndex = q.currentTrackIndex;
    await loadPlaylistTrack(currentTrackIndex);
    if (typeof window.recordRecentPlay === 'function') window.recordRecentPlay(q.playlist[currentTrackIndex]);
    if (typeof setHint === 'function') setHint(`播放全部：${q.playlist.length} 首已加入播放队列`);
}

function playSongAt(i) {
    const s = songAt(i);
    if (!s) return;
    const fallbackSrc = (_current && _current.source) || '';
    loadOnlineSong(s.source ? s : { ...s, source: fallbackSrc });
}

function playNextSongAt(i) {
    const s = songAt(i);
    if (!s) return;
    const fallbackSrc = (_current && _current.source) || '';
    if (typeof globalThis.Aria !== 'undefined' && typeof globalThis.Aria.enqueuePlayNextTrack === 'function') {
        const res = globalThis.Aria.enqueuePlayNextTrack(s, s.source || fallbackSrc);
        if (typeof setHint === 'function' && res && res.message) setHint(res.message);
        return;
    }
    addSongToNowPlaying(i);
}

function addSongToNowPlaying(i) {
    const s = songAt(i);
    if (!s) return;
    const fallbackSrc = (_current && _current.source) || '';
    const res = enqueueTrack(playlist, s, s.source || fallbackSrc);
    if (typeof setHint === 'function') {
        if (res.added) setHint('已加入当前播放队列');
        else if (res.duplicate) setHint('已在当前播放队列中');
    }
}

async function playAllArtistSongs() {
    if (!_data || !_data.songs || !_data.songs.length) return;
    await playAllFromList(_data.songs);
}

function toggleSongFav(i) {
    const s = songAt(i);
    if (!s) return;
    toggleFavCore(s, { key: keyOf(s) });
    renderTab();
}

function addSongToPlaylist(i) {
    const s = songAt(i);
    if (!s) return;
    openAddToPlaylist({
        title: s.song || '未知歌曲',
        artist: s.singer || (_current && _current.name) || '未知歌手',
        cover: s.cover || '',
        source: s.source,
        id: s.id,
        mid: s.mid || '',
    }, keyOf(s));
}

if (typeof document !== 'undefined') {
    el('artistCloseBtn')?.addEventListener('click', closeArtist);

    /* 点遮罩空白处关闭（与 searchOverlay 同款） */
    el('artistOverlay')?.addEventListener('click', (e) => {
        if (e.target === el('artistOverlay')) closeArtist();
    });

    /* 简介折叠：点击展开/收起 */
    el('artistDesc')?.addEventListener('click', () => {
        el('artistDesc')?.classList.toggle('expanded');
    });

    /* 标签切换 */
    el('artistTabs')?.addEventListener('click', (e) => {
        const btn = e.target.closest('.artist-tab');
        if (!btn) return;
        const tab = btn.dataset.atab;
        if (!tab) return;
        if (tab === _tab && !_activeAlbum) return;
        _albumSeq++;
        _activeAlbum = null;
        _tab = tab;
        renderTabs();
        renderTab();
        const l = el('artistList');
        if (l) {
            l.classList.remove('aria-ws-pane-enter');
            requestAnimationFrame(() => l.classList.add('aria-ws-pane-enter'));
        }
    });

    /* ★ 播放器主界面歌手名（#songArtist / #bottomSongArtist）点击直达歌手页 */
    const openPlayerArtist = (rawEl) => {
        const rawText = ((rawEl && rawEl.textContent) || '').trim();
        const cur = (typeof globalThis !== 'undefined' && globalThis.currentSongData) || {};
        const firstArtist = Array.isArray(cur.artists) && cur.artists[0] ? cur.artists[0] : null;
        const primaryRaw = rawText.split(/\s*[/、,&]\s*/)[0].trim();
        const name = (firstArtist && firstArtist.name) || primaryRaw || String(cur.artist || cur.singer || '').split(/\s*[/、,&]\s*/)[0].trim();
        if (!name || name === '--' || name === '未知歌手' || name === 'Unknown Artist') return;
        openArtist({
            name,
            artistId: (firstArtist && firstArtist.id) || cur.artistId || '',
            artistMid: (firstArtist && firstArtist.mid) || cur.artistMid || '',
            source: cur.source || '',
        });
    };
    ['songArtist', 'bottomSongArtist'].forEach((id) => {
        const node = el(id);
        if (!node) return;
        node.setAttribute('role', 'button');
        node.setAttribute('tabindex', '0');
        node.addEventListener('click', (e) => {
            e.stopPropagation();
            openPlayerArtist(node);
        });
        node.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                openPlayerArtist(node);
            }
        });
    });

    /* ★ 事件委托：列表 innerHTML 每次渲染都被重建，逐个绑定必然失效。
       顺序很重要 —— 先判操作按钮，再判整行播放。 */
    el('artistList')?.addEventListener('click', (e) => {
        const act = e.target.closest('.result-action-btn');
        if (act) {
            e.stopPropagation();
            const i = parseInt(act.dataset.idx, 10);
            if (isNaN(i)) return;
            if (act.dataset.act === 'fav') toggleSongFav(i);
            else if (act.dataset.act === 'addpl') addSongToPlaylist(i);
            else if (act.dataset.act === 'playnext') playNextSongAt(i);
            else if (act.dataset.act === 'addnow') addSongToNowPlaying(i);
            return;
        }
        if (e.target.closest('#artistAlbumBackBtn')) {
            if (globalThis.Aria?.workspaceHub?.popDetail?.('artist')) return;
            _albumSeq++;
            _activeAlbum = null;
            renderTab();
            return;
        }
        if (e.target.closest('#artistAlbumPlayAllBtn')) {
            playAllFromList(activeSongList());
            return;
        }
        if (e.target.closest('#artistAlbumFallbackSearchBtn')) {
            const meta = _activeAlbum && _activeAlbum.meta;
            const kw = `${_current?.name || ''} ${(meta && meta.name) || ''}`.trim();
            if (!kw) return;
            closeArtist();
            if (globalThis.Aria && typeof globalThis.Aria.__openSearchWithKeyword === 'function') {
                globalThis.Aria.__openSearchWithKeyword(kw);
            }
            return;
        }
        if (e.target.closest('#artistPlayAllBtn')) {
            playAllArtistSongs();
            return;
        }
        const album = e.target.closest('.artist-album');
        if (album) {
            const i = parseInt(album.dataset.albumIdx, 10);
            const a = _data && _data.albums && _data.albums[i];
            if (!a) return;
            globalThis.Aria?.sharedTransition?.capture('album-hero', album.querySelector('.pl-sleeve-art') || album);
            void openAlbumDetail(a);
            return;
        }
        const row = e.target.closest('.artist-song');
        if (!row) return;
        const i = parseInt(row.dataset.idx, 10);
        if (!isNaN(i)) playSongAt(i);
    });
}

/* ★ 挂到 Aria 命名空间供 150 调用（打开入口在搜索结果行的歌手名上）。
   刻意不写 `import { openArtist } from './297-artist-page.js'` —— 分片间已经有
   120↔130↔135↔150 的静态环，再加一条只会把求值顺序问题放大；这里沿用项目既有的
   「typeof 探测 + 惰性调用」装配方式（见 index.js 头注释）。
   ★ 写成 Aria.xxx 而非 globalThis.Aria = {}：Aria 由 000-aria-ns.js 建立且已在
   eslint 的 PROJECT_GLOBAL_KEYS 登记，重新赋值是「新增裸键」，会被门禁拦下。 */
if (typeof Aria !== 'undefined') {
    Aria.openArtist = openArtist;
    Aria.closeArtist = closeArtist;
    (Aria.__wsDetailRestorers ||= new Map()).set('artist', ({ detailKey, detailData }) => {
        if (!detailKey) {
            if (_activeAlbum) {
                _albumSeq++;
                _activeAlbum = null;
                renderTab();
            }
            return;
        }
        if (detailData && detailData.album) {
            void openAlbumDetail(detailData.album, { fromHistory: true });
        }
    });
    Aria.isArtistPageOpen = isArtistPageOpen;
}
