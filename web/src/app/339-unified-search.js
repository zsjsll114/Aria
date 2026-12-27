/* ============================================================
 * app/339-unified-search.js — Aria 4.0 统一搜索分类栏、最佳匹配卡与本地曲库直搜
 *
 * 在现有 #searchOverlay 内无侵入增强统一检索体验：
 *  1. 顶部分类胶囊：综合 / 歌曲 / 歌手 / 专辑 / 歌单 / 歌词 / 本地；
 *  2. 「综合」视图顶部自动基于 groupRelatedVersions() 展示「最佳匹配」大卡 + 可折叠「其他版本（Live/Remix/翻唱）」；
 *  3. 「歌手 / 专辑 / 歌单 / 本地」原地渲染结果卡片（本地直查 /api/local-music/list，点击即播且支持拖拽到侧栏歌单）；
 *  4. 「歌词」分类携带当前关键词一键无缝衔接「以词寻歌」。
 * ============================================================ */
import Aria from './000-aria-ns.js';
import { playLocalMusicSong } from './130-playlists.js';
import { loadOnlineSong } from './175-track-index-online.js';
import { translatePhrase } from '../core/i18n.js';
import { groupRelatedVersions } from '../core/library/trackIdentity.js';
import { commands } from '../core/playback/commands.js';
import { logCatch } from '../services/log.js';
import { getPlaylists } from '../services/playlistService.js';
import { esc } from '../utils/formatters.js';

const TAG = 'unifiedSearch';
const CAT_BAR_ID = 'a4SearchCatBar';
const PANEL_ID = 'a4SearchUnifiedPane';
const BEST_ID = 'a4SearchBestMatch';

const SEARCH_CATS = [
    { id: 'all', label: '综合' },
    { id: 'songs', label: '歌曲' },
    { id: 'artists', label: '歌手' },
    { id: 'albums', label: '专辑' },
    { id: 'playlists', label: '歌单' },
    { id: 'lyrics', label: '歌词' },
    { id: 'local', label: '本地' },
];

/** @param {string} zh */
function tx(zh) {
    try { return translatePhrase(zh); } catch (e) { logCatch(TAG, e); return zh; }
}

const uState = {
    cat: 'all',
    localSongs: /** @type {Array<any>} */ ([]),
    localLoaded: false,
    rafId: 0,
};

function getQueryWord() {
    const g = /** @type {HTMLInputElement|null} */ (document.getElementById('ariaGlobalSearchInput'));
    const l = /** @type {HTMLInputElement|null} */ (document.getElementById('searchInput'));
    return String((g && g.value) || (l && l.value) || '').trim();
}

function getOnlineResults() {
    const g = /** @type {any} */ (globalThis);
    return Array.isArray(g.searchResultsCache) ? g.searchResultsCache : [];
}

async function ensureLocalSongs() {
    if (uState.localLoaded) return uState.localSongs;
    try {
        const res = await fetch('/api/local-music/list');
        if (res.ok) {
            const arr = await res.json();
            uState.localSongs = Array.isArray(arr) ? arr : [];
            uState.localLoaded = true;
        }
    } catch (e) {
        logCatch(TAG, e);
    }
    return uState.localSongs;
}

function playOnlineCandidate(item) {
    if (!item) return;
    loadOnlineSong({
        id: item.id || item.mid || item.songmid || '',
        mid: item.mid || item.songmid || item.id || '',
        song: item.song || item.title || item.name || '',
        singer: item.singer || item.artist || '',
        album: item.album || '',
        cover: item.cover || '',
        source: item.source || 'tencent',
    });
    commands.nav.go('stage');
}

function renderBestMatchBanner() {
    const resultsEl = document.getElementById('searchResults');
    if (!resultsEl) return;
    const old = document.getElementById(BEST_ID);
    if (uState.cat !== 'all') {
        if (old) old.remove();
        return;
    }
    if (resultsEl.getAttribute('aria-busy') === 'true' || resultsEl.querySelector('.sk-list, .sk-song-grid')) {
        if (old) old.remove();
        return;
    }
    const list = getOnlineResults();
    if (!list.length) {
        if (old) old.remove();
        return;
    }
    const groups = groupRelatedVersions(list.slice(0, 24));
    const top = groups[0];
    if (!top || !top.primary) {
        if (old) old.remove();
        return;
    }
    const best = top.primary;
    const title = best.song || best.title || best.name || '';
    const artist = best.singer || best.artist || '';
    const album = best.album || '';
    const cover = best.cover || '';
    const altVersions = top.versions.slice(0, 4);

    let box = old;
    if (!box) {
        box = document.createElement('div');
        box.id = BEST_ID;
        box.className = 'a4-best-match-wrap';
        resultsEl.insertBefore(box, resultsEl.firstChild);
    }

    const altHtml = altVersions.length ? `
        <details class="a4-details a4-alt-versions">
            <summary>${esc(tx('其他版本'))} (${altVersions.length})</summary>
            <div class="a4-alt-list">
                ${altVersions.map((v, i) => `
                    <button type="button" class="a4-alt-row" data-a4-alt-play="${i}">
                        <span class="a4-mini-tag">${esc(v._versionLabel || 'Live')}</span>
                        <span class="a4-queue-title">${esc(v.song || v.title || '')}</span>
                        <span class="a4-queue-artist">${esc(v.singer || v.artist || '')}</span>
                    </button>
                `).join('')}
            </div>
        </details>
    ` : '';

    box.innerHTML = `
        <div class="a4-best-match-card">
            ${cover ? `<img class="a4-best-match-cover" src="${esc(cover)}" alt="" onerror="this.style.visibility='hidden'" />` : '<div class="a4-best-match-cover"></div>'}
            <div class="a4-queue-meta">
                <div class="a4-eyebrow">${esc(tx('最佳匹配'))}</div>
                <div class="a4-resume-title">${esc(title)}</div>
                <div class="a4-resume-artist">${esc(artist)}${album ? ` · ${esc(album)}` : ''}</div>
                <div class="a4-pill-row" style="margin-top:8px">
                    <button type="button" class="a4-pill primary" data-a4-bm-play="1">${esc(tx('立即播放'))}</button>
                    ${artist ? `<button type="button" class="a4-pill" data-a4-bm-artist="${esc(artist)}">${esc(tx('歌手主页'))}</button>` : ''}
                </div>
            </div>
        </div>
        ${altHtml}
    `;

    box.querySelector('[data-a4-bm-play]')?.addEventListener('click', () => playOnlineCandidate(best));
    box.querySelector('[data-a4-bm-artist]')?.addEventListener('click', () => {
        const ar = String(artist).split(/\s*[/、,&]\s*/)[0].trim();
        if (ar && typeof Aria.openArtist === 'function') Aria.openArtist({ name: ar, source: best.source || '' });
    });
    box.querySelectorAll('[data-a4-alt-play]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const idx = parseInt(btn.getAttribute('data-a4-alt-play') || '-1', 10);
            if (altVersions[idx]) playOnlineCandidate(altVersions[idx]);
        });
    });
}

async function renderUnifiedCategoryPane() {
    const resultsEl = document.getElementById('searchResults');
    const pane = document.getElementById(PANEL_ID);
    if (!resultsEl || !pane) return;

    const isNativeCat = uState.cat === 'all' || uState.cat === 'songs';
    resultsEl.style.display = isNativeCat ? '' : 'none';
    pane.hidden = isNativeCat;
    if (isNativeCat) {
        renderBestMatchBanner();
        return;
    }

    const q = getQueryWord();
    const ql = q.toLowerCase();

    if (uState.cat === 'local') {
        if (!uState.localLoaded && Aria.skeleton) {
            Aria.skeleton.load(pane, 'a4-list', 6, { showIndex: false, showDur: false, immediate: true });
        }
        const allLocal = await ensureLocalSongs();
        const hits = ql
            ? allLocal.filter((s) => `${s.title || ''} ${s.artist || ''} ${s.album || ''} ${s.folder || ''}`.toLowerCase().includes(ql))
            : allLocal;
        pane.innerHTML = hits.length ? `
            <div class="a4-lib-table">
                ${hits.slice(0, 60).map((s, i) => `
                    <div class="a4-lib-row" draggable="true" data-us-local="${i}">
                        ${s.coverUrl ? `<img class="a4-queue-cover" src="${esc(s.coverUrl)}" alt="" loading="lazy" />` : '<div class="a4-queue-cover"></div>'}
                        <div class="a4-queue-meta">
                            <div class="a4-queue-title">${esc(s.title || s.folder || '')}</div>
                            <div class="a4-queue-artist">${esc(s.artist || tx('未知歌手'))}${s.album ? ` · ${esc(s.album)}` : ''}</div>
                        </div>
                        <span class="a4-mini-tag">${esc(tx('本地'))}</span>
                    </div>
                `).join('')}
            </div>
        ` : `<div class="a4-card"><div class="a4-card-sub">${esc(tx('本地音乐库中没有匹配的歌曲'))}</div></div>`;

        pane.querySelectorAll('[data-us-local]').forEach((row) => {
            const idx = parseInt(row.getAttribute('data-us-local') || '-1', 10);
            const s = hits[idx];
            if (!s) return;
            row.addEventListener('click', () => {
                playLocalMusicSong(s);
                commands.nav.go('stage');
            });
            row.addEventListener('dragstart', (e) => {
                const dt = /** @type {DragEvent} */ (e).dataTransfer;
                if (dt) {
                    dt.effectAllowed = 'copy';
                    dt.setData('application/x-aria-track', JSON.stringify({
                        id: s.id, title: s.title, artist: s.artist, album: s.album,
                        cover: s.coverUrl, url: s.audioUrl, source: 'local',
                    }));
                }
            });
        });
        return;
    }

    const online = getOnlineResults();

    if (uState.cat === 'artists') {
        const map = new Map();
        for (const it of online) {
            const name = String(it.singer || it.artist || '').split(/\s*[/、,&]\s*/)[0].trim();
            if (!name) continue;
            const prev = map.get(name) || { name, count: 0, cover: it.cover || '', source: it.source || '' };
            prev.count += 1;
            if (!prev.cover && it.cover) prev.cover = it.cover;
            map.set(name, prev);
        }
        const artists = Array.from(map.values());
        pane.innerHTML = artists.length ? `
            <div class="a4-artist-wall">
                ${artists.map((ar) => `
                    <button type="button" class="a4-artist-card" data-us-artist="${esc(ar.name)}" data-us-src="${esc(ar.source)}">
                        ${ar.cover
                            ? `<img class="a4-artist-avatar" src="${esc(ar.cover)}" alt="" loading="lazy" />`
                            : `<span class="a4-artist-avatar is-monogram">${esc(ar.name.slice(0, 1).toUpperCase())}</span>`}
                        <span class="a4-media-name">${esc(ar.name)}</span>
                        <span class="a4-media-sub">${esc(`${ar.count} ${tx('首相关曲目')}`)}</span>
                    </button>
                `).join('')}
            </div>
        ` : `<div class="a4-card"><div class="a4-card-sub">${esc(tx('请先输入关键词搜索以聚合相关歌手'))}</div></div>`;
        pane.querySelectorAll('[data-us-artist]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const name = btn.getAttribute('data-us-artist') || '';
                const source = btn.getAttribute('data-us-src') || '';
                Aria.sharedTransition?.capture('artist-avatar', btn.querySelector('.a4-artist-avatar') || btn);
                if (name && typeof Aria.openArtist === 'function') Aria.openArtist({ name, source });
            });
        });
        return;
    }

    if (uState.cat === 'albums') {
        const map = new Map();
        for (const it of online) {
            const alb = String(it.album || '').trim();
            if (!alb) continue;
            const prev = map.get(alb) || { name: alb, artist: it.singer || it.artist || '', cover: it.cover || '', songs: [] };
            if (!prev.cover && it.cover) prev.cover = it.cover;
            prev.songs.push(it);
            map.set(alb, prev);
        }
        const albums = Array.from(map.values());
        pane.innerHTML = albums.length ? `
            <div class="a4-shelf">
                ${albums.map((al, i) => `
                    <article class="a4-media-card" data-us-alb="${i}">
                        ${al.cover ? `<img class="a4-media-cover" src="${esc(al.cover)}" alt="" loading="lazy" />` : '<div class="a4-media-cover"></div>'}
                        <div class="a4-media-name">${esc(al.name)}</div>
                        <div class="a4-media-sub">${esc(al.artist)} · ${esc(`${al.songs.length} ${tx('首')}`)}</div>
                    </article>
                `).join('')}
            </div>
        ` : `<div class="a4-card"><div class="a4-card-sub">${esc(tx('请先输入关键词搜索以聚合专辑结果'))}</div></div>`;
        pane.querySelectorAll('[data-us-alb]').forEach((card) => {
            card.addEventListener('click', () => {
                const idx = parseInt(card.getAttribute('data-us-alb') || '-1', 10);
                const al = albums[idx];
                if (al && al.songs[0]) playOnlineCandidate(al.songs[0]);
            });
        });
        return;
    }

    if (uState.cat === 'playlists') {
        const pls = (() => { try { return getPlaylists() || []; } catch (e) { logCatch(TAG, e); return []; } })();
        const hits = ql ? pls.filter((p) => String(p.name || '').toLowerCase().includes(ql)) : pls;
        pane.innerHTML = `
            <div class="a4-card">
                <div class="a4-card-head">
                    <div class="a4-card-title">${esc(tx('匹配的个人歌单'))} (${hits.length})</div>
                    <button type="button" class="a4-pill primary" data-us-go-hot="1">${esc(tx('浏览热门歌单广场'))}</button>
                </div>
                ${hits.length ? `<div class="a4-lib-table">${hits.map((p) => `
                    <div class="a4-lib-row" data-us-pl="${esc(p.id)}">
                        <div class="a4-queue-meta">
                            <div class="a4-queue-title">${esc(p.name || tx('未命名歌单'))}</div>
                            <div class="a4-queue-artist">${esc(`${(p.songs || []).length} ${tx('首歌曲')}`)}</div>
                        </div>
                    </div>
                `).join('')}</div>` : `<div class="a4-card-sub">${esc(tx('个人歌单中暂无匹配项，可点击右上角探索热门歌单广场'))}</div>`}
            </div>
        `;
        pane.querySelector('[data-us-go-hot]')?.addEventListener('click', () => commands.nav.go('hotPlaylists'));
        pane.querySelectorAll('[data-us-pl]').forEach((row) => {
            row.addEventListener('click', () => {
                const pid = row.getAttribute('data-us-pl') || '';
                if (!pid) return;
                commands.nav.go('playlists');
                setTimeout(() => {
                    const item = document.querySelector(`#playlistsOverlay .playlist-item[data-pid="${pid}"]`);
                    if (item instanceof HTMLElement) item.click();
                }, 80);
            });
        });
    }
}

function syncCatBarActive() {
    const bar = document.getElementById(CAT_BAR_ID);
    if (!bar) return;
    bar.querySelectorAll('[data-us-cat]').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-us-cat') === uState.cat);
    });
}

function mountUnifiedSearch() {
    if (typeof document === 'undefined') return;
    const overlay = document.getElementById('searchOverlay');
    const resultsEl = document.getElementById('searchResults');
    if (!overlay || !resultsEl || !resultsEl.parentElement) return;
    if (document.getElementById(CAT_BAR_ID)) return;

    const bar = document.createElement('div');
    bar.id = CAT_BAR_ID;
    bar.className = 'a4-search-cats';
    bar.innerHTML = SEARCH_CATS.map((c) => (
        `<button type="button" class="a4-pill${uState.cat === c.id ? ' active' : ''}" data-us-cat="${esc(c.id)}">${esc(tx(c.label))}</button>`
    )).join('');

    const pane = document.createElement('div');
    pane.id = PANEL_ID;
    pane.className = 'a4-search-unified-pane';
    pane.hidden = true;

    resultsEl.parentElement.insertBefore(bar, resultsEl);
    resultsEl.parentElement.insertBefore(pane, resultsEl.nextSibling);

    bar.querySelectorAll('[data-us-cat]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const next = btn.getAttribute('data-us-cat') || 'all';
            if (next === 'lyrics') {
                const word = getQueryWord();
                commands.nav.go('lyricSearch');
                if (word) {
                    setTimeout(() => {
                        const inp = /** @type {HTMLInputElement|null} */ (document.getElementById('lyricSearchInput'));
                        if (inp) {
                            inp.value = word;
                            inp.dispatchEvent(new Event('input', { bubbles: true }));
                        }
                    }, 90);
                }
                return;
            }
            uState.cat = next;
            syncCatBarActive();
            void renderUnifiedCategoryPane();
        });
    });

    const scheduleSync = () => {
        if (uState.rafId) return;
        uState.rafId = requestAnimationFrame(() => {
            uState.rafId = 0;
            if (uState.cat === 'all') renderBestMatchBanner();
            else if (uState.cat !== 'songs') void renderUnifiedCategoryPane();
        });
    };

    if (typeof MutationObserver !== 'undefined') {
        const obs = new MutationObserver((records) => {
            const touchedExternal = records.some((r) => !(r.target instanceof HTMLElement && r.target.closest(`#${BEST_ID}`)));
            if (touchedExternal) scheduleSync();
        });
        obs.observe(resultsEl, { childList: true });
    }

    Aria.unifiedSearch = {
        setCategory(cat) {
            if (SEARCH_CATS.some((c) => c.id === cat)) {
                uState.cat = cat;
                syncCatBarActive();
                void renderUnifiedCategoryPane();
            }
        },
        refresh: () => void renderUnifiedCategoryPane(),
    };
}

if (typeof document !== 'undefined') {
    mountUnifiedSearch();
    setTimeout(mountUnifiedSearch, 250);
}
