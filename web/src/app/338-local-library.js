/* 本地曲库。列表、专辑、歌手和文件夹共用歌曲操作。 */
import Aria from './000-aria-ns.js';
import { localMusicManager } from './10-config-state.js';
import { createLocalLyricFetchers, playLocalMusicSong } from './130-playlists.js';
import { openAddToPlaylist } from './135-crossfade.js';
import { translatePhrase } from '../core/i18n.js';
import { commands } from '../core/playback/commands.js';
import { state } from '../infrastructure/state.js';
import { logCatch } from '../services/log.js';
import { esc, formatTime } from '../utils/formatters.js';

const TAG = 'localLibrary';
const OVERLAY_ID = 'ariaLibraryOverlay';

const PLAY_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><polygon points="6,4 20,12 6,20"/></svg>';

const ACTION_ICONS = {
    next: '<path d="M3 5h12M3 11h8M3 17h6"/><path d="M15 12v9l6-4.5z"/>',
    addpl: '<path d="M3 5h16M3 11h8M3 17h8M18 12v10M13 17h10"/>',
    match: '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6M10 7v6m-3-3h6"/>',
};

function songAction(key, index, label) {
    const name = esc(tx(label));
    return `<button type="button" class="a4-icon-btn" data-lib-${esc(key)}="${index}" title="${name}" aria-label="${name}">
        <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true">${ACTION_ICONS[key]}</svg>
    </button>`;
}

const LIB_TABS = [
    { id: 'songs', label: '歌曲' },
    { id: 'albums', label: '专辑' },
    { id: 'artists', label: '歌手' },
    { id: 'folders', label: '文件夹' },
    { id: 'recent', label: '最近添加' },
];

/** @param {string} zh */
function tx(zh) {
    try { return translatePhrase(zh); } catch (e) { logCatch(TAG, e); return zh; }
}

const libState = {
    songs: /** @type {Array<any>} */ ([]),
    loaded: false,
    loading: false,
    tab: 'songs',
    search: '',
    drillType: '',     /* '' | 'album' | 'artist' | 'folder' */
    drillValue: '',
    parentTop: 0,
    importing: false,
    progress: '',
    animateNextPane: false,
    /* 视图缓存键与渲染代际，避免重复打开/恢复路由时整页重建。 */
    renderKey: '',
    renderToken: 0,
    songsVersion: 0,
};

const LIBRARY_FIRST_BATCH = 64;
const LIBRARY_BATCH_SIZE = 96;

function ensureOverlay() {
    if (typeof document === 'undefined' || !document.body) return null;
    let ov = document.getElementById(OVERLAY_ID);
    if (!ov) {
        ov = document.createElement('div');
        ov.id = OVERLAY_ID;
        ov.className = 'search-overlay a4-library-overlay';
        ov.innerHTML = '<div class="search-modal a4-hub-page" id="ariaLibraryContent"></div>';
        document.body.appendChild(ov);
    }
    return ov;
}

async function fetchLocalSongs(force = false) {
    if (libState.loading) return;
    if (libState.loaded && !force) return;
    libState.loading = true;
    try {
        const res = await fetch('/api/local-music/list');
        if (res.ok) {
            const list = await res.json();
            libState.songs = Array.isArray(list) ? list : [];
            libState.loaded = true;
            libState.songsVersion++;
            return true;
        }
    } catch (e) {
        logCatch(TAG, e);
    } finally {
        libState.loading = false;
        const ov = document.getElementById(OVERLAY_ID);
        if (ov && ov.classList.contains('visible')) renderLibrary();
    }
}

async function importSongs(files) {
    if (!files.length || libState.importing) return;
    libState.importing = true;
    let failures = 0;
    const update = (message) => {
        libState.progress = message;
        const status = document.getElementById('a4ImportStatus');
        if (status) status.textContent = message;
    };
    try {
        const fetchers = createLocalLyricFetchers();
        for (const [index, file] of files.entries()) {
            try {
                await localMusicManager.processLocalMusicUpload(file, (step, percent) => {
                    update(`${index + 1}/${files.length} · ${file.name} · ${percent}% · ${step}`);
                }, fetchers);
            } catch (e) {
                failures++;
                logCatch(TAG, e);
            }
        }
    } finally {
        libState.importing = false;
        update(failures ? tx('导入失败') + ' · ' + failures : '');
        await fetchLocalSongs(true);
        if (document.getElementById('ariaHomeOverlay')?.classList.contains('visible')) Aria.homeWorkspace?.refresh();
    }
}

function toPlaylistTrack(s) {
    return {
        id: s.id || '',
        title: s.title || '',
        song: s.title || '',
        artist: s.artist || '',
        singer: s.artist || '',
        album: s.album || '',
        cover: s.coverUrl || '',
        coverUrl: s.coverUrl || '',
        url: s.audioUrl || '',
        audioUrl: s.audioUrl || '',
        elrcUrl: s.elrcUrl || '',
        lrcUrl: s.lrcUrl || '',
        folder: s.folder || '',
        duration: Number(s.duration) || 0,
        source: 'local',
    };
}

function playSongList(list, startIdx = 0) {
    if (!Array.isArray(list) || !list.length) return;
    const target = list[startIdx] || list[0];
    try {
        const pl = commands.queue.getTracks();
        pl.length = 0;
        for (const s of list) pl.push(toPlaylistTrack(s));
        state.currentTrackIndex = list[startIdx] ? startIdx : 0;
        playLocalMusicSong(target);
        commands.nav.go('stage');
    } catch (e) {
        logCatch(TAG, e);
    }
}

function getFilteredSongs() {
    let list = libState.songs;
    const q = libState.search.trim().toLowerCase();
    if (q) {
        list = list.filter((s) => `${s.title || ''} ${s.artist || ''} ${s.album || ''} ${s.folder || ''}`.toLowerCase().includes(q));
    }
    if (libState.drillType === 'album') {
        list = list.filter((s) => (s.album || tx('未分类专辑')) === libState.drillValue);
    } else if (libState.drillType === 'artist') {
        list = list.filter((s) => (s.artist || tx('未知歌手')) === libState.drillValue);
    } else if (libState.drillType === 'folder') {
        list = list.filter((s) => (s.folder || '') === libState.drillValue);
    }
    return list;
}

function renderSongRowHtml(s, i) {
    const dur = Number(s.duration) > 0 ? formatTime(Number(s.duration)) : '';
    const dateStr = libState.tab === 'recent' && s.updatedAt ? new Date(Number(s.updatedAt) * 1000).toLocaleDateString() : '';
    return `
        <div class="a4-lib-row" draggable="true" data-lib-play="${i}">
            <button type="button" class="a4-lib-idx" aria-label="${esc(tx('播放') + ' ' + s.title)}"><span>${i + 1}</span>${PLAY_SVG}</button>
            ${s.coverUrl ? `<img class="a4-queue-cover" src="${esc(s.coverUrl)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'" />` : '<div class="a4-queue-cover"></div>'}
            <div class="a4-queue-meta">
                <div class="a4-queue-title">${esc(s.title || s.folder || tx('未知歌曲'))}${s.hasWordLevel ? `<span class="a4-mini-tag is-accent" style="margin-left:6px">${esc(tx('逐字'))}</span>` : ''}</div>
                <div class="a4-queue-artist">${esc(s.artist || tx('未知歌手'))}${s.album ? ` · ${esc(s.album)}` : ''}${dateStr ? ` · ${esc(dateStr)}` : ''}</div>
            </div>
            ${dur ? `<span class="a4-val">${esc(dur)}</span>` : ''}
            <div class="a4-lib-row-acts">
                ${songAction('next', i, '下一首播')}
                ${songAction('addpl', i, '加歌单')}
                ${songAction('match', i, '匹配元数据')}
            </div>
        </div>
    `;
}

function renderSongRowsChunk(list, start = 0, end = list.length) {
    let html = '';
    const stop = Math.min(list.length, end);
    for (let i = Math.max(0, start); i < stop; i++) html += renderSongRowHtml(list[i], i);
    return html;
}

function renderSongRowsHtml(list, end = list.length) {
    if (!list.length) {
        return `
            <div class="a4-card a4-empty-box">
                <div class="a4-card-title">${esc(libState.songs.length ? tx('未找到匹配的本地歌曲') : tx('本地音乐库还是空的'))}</div>
                <div class="a4-card-sub">${esc(tx('点击上方「导入本地音频」，支持 FLAC / MP3 / M4A / WAV，自动识别封面与逐字歌词'))}</div>
                <div class="a4-pill-row" style="justify-content:center;margin-top:6px">
                    <button type="button" class="a4-pill primary" data-lib-act="import-local">${esc(tx('导入本地音频'))}</button>
                </div>
            </div>
        `;
    }
    return `<div class="a4-lib-table" data-lib-stream="rows" data-lib-rendered="${Math.min(list.length, end)}">${renderSongRowsChunk(list, 0, end)}</div>`;
}

function renderAlbumsGridHtml(songs) {
    /** @type {Map<string, { name: string, artist: string, cover: string, songs: Array<any> }>} */
    const map = new Map();
    for (const s of songs) {
        const key = String(s.album || '').trim() || tx('未分类专辑');
        const g = map.get(key) || { name: key, artist: s.artist || tx('未知歌手'), cover: '', songs: [] };
        if (!g.cover && s.coverUrl) g.cover = s.coverUrl;
        g.songs.push(s);
        map.set(key, g);
    }
    const albums = Array.from(map.values()).sort((a, b) => b.songs.length - a.songs.length);
    if (!albums.length) return renderSongRowsHtml([]);
    return `
        <div class="a4-shelf">
            ${albums.map((al) => `
                <button type="button" class="a4-media-card" data-lib-drill="album" data-lib-val="${esc(al.name)}">
                    <div class="a4-media-cover-wrap">
                        ${al.cover ? `<img class="a4-media-cover" src="${esc(al.cover)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'" />` : '<div class="a4-media-cover"></div>'}

                    </div>
                    <div class="a4-media-name">${esc(al.name)}</div>
                    <div class="a4-media-sub">${esc(al.artist)} · ${esc(`${al.songs.length} ${tx('首')}`)}</div>
                </button>
            `).join('')}
        </div>
    `;
}

function renderArtistsGridHtml(songs) {
    /** @type {Map<string, { name: string, cover: string, songs: Array<any> }>} */
    const map = new Map();
    for (const s of songs) {
        const key = String(s.artist || '').trim() || tx('未知歌手');
        const g = map.get(key) || { name: key, cover: '', songs: [] };
        if (!g.cover && s.coverUrl) g.cover = s.coverUrl;
        g.songs.push(s);
        map.set(key, g);
    }
    const artists = Array.from(map.values()).sort((a, b) => b.songs.length - a.songs.length);
    if (!artists.length) return renderSongRowsHtml([]);
    return `
        <div class="a4-artist-wall">
            ${artists.map((ar) => `
                <button type="button" class="a4-artist-card" data-lib-drill="artist" data-lib-val="${esc(ar.name)}">
                    ${ar.cover
                        ? `<img class="a4-artist-avatar" src="${esc(ar.cover)}" alt="" loading="lazy" onerror="this.style.display='none'" />`
                        : `<span class="a4-artist-avatar is-monogram">${esc(ar.name.slice(0, 1).toUpperCase())}</span>`}
                    <span class="a4-media-name">${esc(ar.name)}</span>
                    <span class="a4-media-sub">${esc(`${ar.songs.length} ${tx('首歌曲')}`)}</span>
                </button>
            `).join('')}
        </div>
    `;
}

function renderFoldersHtml(songs) {
    if (!songs.length) return renderSongRowsHtml([]);
    return `
        <div class="a4-lib-table">
            ${songs.map((s) => `
                <div class="a4-lib-row" data-lib-drill="folder" data-lib-val="${esc(s.folder || '')}">
                    <div class="a4-queue-meta">
                        <div class="a4-queue-title">local_music/${esc(s.folder || '')}</div>
                        <div class="a4-queue-artist">${esc(s.title || '')} · ${esc(s.artist || '')}${s.hasWordLevel ? ` · ${esc(tx('含逐字歌词'))}` : ''}</div>
                    </div>
                </div>
            `).join('')}
        </div>
    `;
}

function renderLibrary() {
    const ov = ensureOverlay();
    if (!ov) return;
    const host = document.getElementById('ariaLibraryContent');
    if (!host) return;

    const renderKey = [
        libState.songsVersion,
        libState.loaded ? 'loaded' : 'loading',
        libState.tab,
        libState.search,
        libState.drillType,
        libState.drillValue,
    ].join('|');
    if (libState.renderKey === renderKey && host.firstElementChild) return;
    libState.renderKey = renderKey;
    const renderToken = ++libState.renderToken;

    const filtered = getFilteredSongs();
    const recentSorted = [...filtered].sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));

    let activeSongs = filtered;
    let bodyHtml;
    let streamedRows = null;
    const rowLimit = (list) => Math.min(list.length, LIBRARY_FIRST_BATCH);
    if (libState.loading && !libState.loaded) {
        const skKind = libState.tab === 'albums'
            ? 'a4-albums'
            : libState.tab === 'artists'
                ? 'a4-artists'
                : libState.tab === 'folders'
                    ? 'a4-folders'
                    : 'a4-list';
        const skCount = (libState.tab === 'albums' || libState.tab === 'artists') ? 10 : 8;
        bodyHtml = Aria.__skeleton
            ? Aria.__skeleton(skKind, skCount)
            : `<div class="a4-card"><div class="a4-card-sub">${esc(tx('正在扫描本地音乐库…'))}</div></div>`;
    } else if (libState.drillType) {
        streamedRows = filtered;
        bodyHtml = `
            <div class="a4-collection">
                <button type="button" class="a4-link-btn" data-lib-act="back-drill">← ${esc(tx('返回'))}</button>
                ${filtered[0]?.coverUrl ? `<img src="${esc(filtered[0].coverUrl)}" alt=""/>` : ''}
                <div><h2>${esc(libState.drillValue)}</h2><span>${esc(filtered.length + ' ' + tx('首'))}</span></div>
            </div>
            ${renderSongRowsHtml(filtered, rowLimit(filtered))}
        `;
    } else if (libState.tab === 'albums') {
        bodyHtml = renderAlbumsGridHtml(filtered);
    } else if (libState.tab === 'artists') {
        bodyHtml = renderArtistsGridHtml(filtered);
    } else if (libState.tab === 'folders') {
        bodyHtml = renderFoldersHtml(filtered);
    } else if (libState.tab === 'recent') {
        activeSongs = recentSorted;
        streamedRows = recentSorted;
        bodyHtml = renderSongRowsHtml(recentSorted, rowLimit(recentSorted));
    } else {
        streamedRows = filtered;
        bodyHtml = renderSongRowsHtml(filtered, rowLimit(filtered));
    }

    const tabsHtml = LIB_TABS.map((t) => (
        `<button type="button" class="a4-pill${libState.tab === t.id ? ' active' : ''}" data-lib-tab="${esc(t.id)}">${esc(tx(t.label))}</button>`
    )).join('');

    host.innerHTML = `
        <div class="a4-hub-scroll">
            <div class="a4-page-header">
                <div>
                    <h1 class="a4-page-title">${esc(tx('本地音乐'))}</h1>
                    <div class="a4-page-sub">${esc(`${libState.songs.length} ${tx('首本地曲目')}`)}</div>
                </div>
                <div class="a4-pill-row">
                    <button type="button" class="a4-pill primary" data-lib-act="play-all"${activeSongs.length ? '' : ' disabled'}>${esc(tx('播放全部'))}</button>
                    <button type="button" class="a4-pill" data-lib-act="import-local">${esc(tx('导入本地音频'))}</button>
                    <button type="button" class="a4-pill" data-lib-act="rescan">${esc(tx('刷新扫描'))}</button>
                </div>
            </div>

            <div class="a4-studio-toolbar">
                <div class="a4-library-tabs">${tabsHtml}</div>
                <input type="text" class="a4-input a4-studio-search" id="a4LibSearchInput" value="${esc(libState.search)}" placeholder="${esc(tx('筛选本地歌曲、专辑、歌手或文件夹…'))}" />
            </div>

            <input hidden type="file" id="a4ImportLocal" accept="audio/*,.flac,.m4a,.ogg,.opus" multiple />
            <div role="status" id="a4ImportStatus">${esc(libState.progress)}</div>
            ${bodyHtml}
        </div>
    `;

    bindLibraryEvents(host, activeSongs);
    const colImg = host.querySelector('.a4-collection img');
    if (colImg instanceof HTMLElement) {
        Aria.sharedTransition?.play('lib-hero', colImg);
    }
    const libPane = host.querySelector('.a4-lib-table, .a4-shelf, .a4-artist-wall, .a4-collection');
    if (libPane instanceof HTMLElement && libState.animateNextPane) {
        libState.animateNextPane = false;
        libPane.classList.add('aria-ws-pane-enter');
    }
    if (streamedRows && streamedRows.length > LIBRARY_FIRST_BATCH) {
        streamSongRows(host, streamedRows, LIBRARY_FIRST_BATCH, renderToken);
    }
}

/**
 * Add large local libraries in small frame-sized batches. The render token
 * makes a pending batch harmless after a tab/search/detail switch replaces
 * the container.
 */
function streamSongRows(host, songs, start, renderToken) {
    let cursor = start;
    const append = () => {
        if (renderToken !== libState.renderToken || !host.isConnected) return;
        const table = host.querySelector('.a4-lib-table[data-lib-stream="rows"]');
        if (!table) return;
        const next = Math.min(songs.length, cursor + LIBRARY_BATCH_SIZE);
        table.insertAdjacentHTML('beforeend', renderSongRowsChunk(songs, cursor, next));
        table.dataset.libRendered = String(next);
        cursor = next;
        if (cursor < songs.length) {
            (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
                ? window.requestAnimationFrame
                : (fn) => window.setTimeout(fn, 16))(append);
        }
    };
    (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
        ? window.requestAnimationFrame
        : (fn) => window.setTimeout(fn, 0))(append);
}

function bindLibraryEvents(host, activeSongs) {
    host.addEventListener('click', (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const tab = target?.closest('[data-lib-tab]');
        if (tab) {
            const nextTab = tab.getAttribute('data-lib-tab') || 'songs';
            if (nextTab === libState.tab && !libState.drillType) return;
            const hadDrill = Boolean(libState.drillType);
            libState.tab = nextTab;
            libState.drillType = '';
            libState.drillValue = '';
            libState.animateNextPane = true;
            if (hadDrill) {
                Aria.workspaceHub?.pushDetail?.('localMusic', {
                    detailKey: '',
                    detailData: { tab: nextTab, drillType: '', drillValue: '' },
                });
            } else {
                Aria.workspaceHub?.setDetailData?.('localMusic', { tab: nextTab, drillType: '', drillValue: '' });
            }
            renderLibrary();
            return;
        }
        const drill = target?.closest('[data-lib-drill]');
        if (drill) {
            libState.parentTop = host.querySelector('.a4-hub-scroll')?.scrollTop || 0;
            libState.drillType = drill.getAttribute('data-lib-drill') || '';
            libState.drillValue = drill.getAttribute('data-lib-val') || '';
            libState.animateNextPane = true;
            Aria.workspaceHub?.pushDetail?.('localMusic', {
                detailKey: `drill:${libState.drillType}:${libState.drillValue}`,
                detailData: { tab: libState.tab, drillType: libState.drillType, drillValue: libState.drillValue },
                subTitle: libState.drillValue,
            });
            Aria.sharedTransition?.capture('lib-hero', drill.querySelector('.a4-media-cover, .a4-artist-avatar') || drill);
            renderLibrary();
            return;
        }
        const actionButton = target?.closest('[data-lib-act]');
        if (actionButton) {
            const act = actionButton.getAttribute('data-lib-act');
            if (act === 'back-drill') {
                if (Aria.workspaceHub?.popDetail?.('localMusic')) return;
                libState.drillType = '';
                libState.drillValue = '';
                renderLibrary();
                host.querySelector('.a4-hub-scroll').scrollTop = libState.parentTop;
                return;
            }
            if (act === 'play-all') { playSongList(activeSongs, 0); return; }
            if (act === 'rescan') { void fetchLocalSongs(true); return; }
            if (act === 'import-local') {
                if (!libState.importing) host.querySelector('#a4ImportLocal')?.click();
            }
            return;
        }
        const songActionButton = target?.closest('[data-lib-next],[data-lib-addpl],[data-lib-match]');
        if (songActionButton) {
            event.stopPropagation();
            const attr = songActionButton.hasAttribute('data-lib-next') ? 'data-lib-next'
                : songActionButton.hasAttribute('data-lib-addpl') ? 'data-lib-addpl' : 'data-lib-match';
            const idx = parseInt(songActionButton.getAttribute(attr) || '-1', 10);
            const s = idx >= 0 ? activeSongs[idx] : null;
            if (!s) return;
            if (attr === 'data-lib-next') {
                commands.queue.playNext(toPlaylistTrack(s), 'local');
                Aria.stagePanel?.refresh();
            } else if (attr === 'data-lib-addpl') {
                openAddToPlaylist(toPlaylistTrack(s));
            } else {
                playSongList(activeSongs, idx);
                setTimeout(() => commands.panels.open('track'), 160);
            }
            return;
        }
        const row = target?.closest('[data-lib-play]');
        if (row) {
            if (target?.closest('[data-lib-next],[data-lib-addpl],[data-lib-match]')) return;
            const idx = parseInt(row.getAttribute('data-lib-play') || '-1', 10);
            if (idx >= 0 && activeSongs[idx]) playSongList(activeSongs, idx);
        }
    });
    host.addEventListener('dragstart', (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const row = target?.closest('[data-lib-play]');
        const idx = parseInt(row?.getAttribute('data-lib-play') || '-1', 10);
        const s = idx >= 0 ? activeSongs[idx] : null;
        const dt = event instanceof DragEvent ? event.dataTransfer : null;
        if (s && dt) {
            dt.effectAllowed = 'copy';
            dt.setData('application/x-aria-track', JSON.stringify(toPlaylistTrack(s)));
        }
    });
    /* Search input is recreated with the page, so only this one listener is needed. */
    const importer = host.querySelector('#a4ImportLocal');
    importer?.addEventListener('change', () => void importSongs(Array.from(importer.files || [])));
    const sInp = host.querySelector('#a4LibSearchInput');
    const filter = () => {
        if (!sInp || sInp.value === libState.search) return;
        libState.search = sInp.value;
        const pos = sInp.selectionStart ?? sInp.value.length;
        libState.renderKey = '';
        renderLibrary();
        const next = host.querySelector('#a4LibSearchInput');
        next?.focus({preventScroll: true});
        next?.setSelectionRange(pos, pos);
    };
    sInp?.addEventListener('compositionend', filter);
    sInp?.addEventListener('input', event => { if (!event.isComposing) filter(); });
}

export function openLocalLibrary(initialTab = '') {
    const ov = ensureOverlay();
    if (!ov) return;
    const w = document.getElementById('welcomeOverlay');
    if (w) w.classList.add('hidden');
    if (initialTab && LIB_TABS.some((t) => t.id === initialTab)) {
        libState.tab = initialTab;
        libState.drillType = '';
        libState.drillValue = '';
    }
    renderLibrary();
    ov.classList.add('visible');
    void fetchLocalSongs(false);
}

if (typeof document !== 'undefined') {
    ensureOverlay();
    Aria.localLibrary = {
        open: openLocalLibrary,
        refresh: () => fetchLocalSongs(true),
        getCachedSongs: () => libState.songs,
        ensureLoaded: () => fetchLocalSongs(false),
        play: playSongList,
    };
    (Aria.__wsDetailRestorers ||= new Map()).set('localMusic', ({ detailKey, detailData }) => {
        const d = detailData || {};
        if (d.tab && LIB_TABS.some((t) => t.id === d.tab)) libState.tab = d.tab;
        if (detailKey && d.drillType) {
            libState.drillType = d.drillType;
            libState.drillValue = d.drillValue || '';
        } else {
            libState.drillType = '';
            libState.drillValue = '';
        }
        renderLibrary();
        if (!detailKey) {
            const ov = ensureOverlay();
            const sc = ov?.querySelector('.a4-hub-scroll');
            if (sc && libState.parentTop > 0) sc.scrollTop = libState.parentTop;
        }
    });
}
