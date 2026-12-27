/* 首页唱片架。浏览位置独立于播放队列，切换分类不会切歌。 */
import Aria from './000-aria-ns.js';
import { audio } from './20-lyrics-render.js';
import { loadTrack } from './95-track-loading.js';
import { rerankByFreshness } from '../utils/recencyWeight.js';
import { getFavorites } from './120-search-results.js';
import { loadOnlineSong } from './175-track-index-online.js';
import { loadStoredStats } from './256-listen-stats.js';
import { dayRecommend, selfhostEnabled } from './selfhost-runtime.js';
import { sanitizeImageUrl } from './100-cover-background.js';
import { getActiveAudio, registerAudioListener } from '../core/dualDeck.js';
import { translatePhrase } from '../core/i18n.js';
import { buildStatsReport } from '../core/listenStatsReport.js';
import { commands } from '../core/playback/commands.js';
import { studioPresetStore } from '../core/studio/presetStore.js';
import { logCatch } from '../services/log.js';
import { getPlaylists } from '../services/playlistService.js';
import { esc, formatTime } from '../utils/formatters.js';
import { extractCoverPalette, hueOfName } from '../utils/colorUtils.js';

const TAG = 'homeWorkspace';
const OVERLAY_ID = 'ariaHomeOverlay';
const RECENT_KEY = 'aria_recent_history';

const SEARCH_ICON = '<svg width="15" height="15" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>';
const LYRIC_ICON = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 5h16M4 12h11M4 19h8"/></svg>';
const PLAY_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><polygon points="6,4 20,12 6,20"/></svg>';

function coverUrl(input) {
    const url = sanitizeImageUrl(typeof input === 'string' ? input : '');
    return /^(?:https?:\/\/|blob:|data:image\/|\/?(?:api|src|cache|local_music)\/)/i.test(url) ? url : '';
}

/** @param {string} zh */
function tx(zh) {
    try { return translatePhrase(zh); } catch (e) { logCatch(TAG, e); return zh; }
}

function trackSig(item) {
    if (!item) return '';
    const t = String(item.title || item.song || item.name || '')
        .toLowerCase()
        .replace(/\(.*?\)|（.*?）|\[.*?\]|【.*?】/g, '')
        .replace(/[\s\-_.,!?;:'"·，。！？、]+/g, '');
    const a = String(item.artist || item.singer || '')
        .split(/\s*(?:\/|、|,|&)\s*/)[0]
        .toLowerCase()
        .replace(/[\s\-_.,!?;:'"·，。！？、]+/g, '');
    return t ? `${t}|${a}` : '';
}

function dedupeTracks(list) {
    const seen = new Set();
    const out = [];
    for (const item of (list || [])) {
        if (!item) continue;
        const sig = trackSig(item);
        if (sig && seen.has(sig)) continue;
        if (sig) seen.add(sig);
        out.push(item);
    }
    return out;
}

const homeState = {
    dailyTracks: /** @type {Array<any>} */ ([]),
    dailyFetchedAt: 0,
    dailyLoading: false,
};

function readRecentPlays() {
    try {
        const raw = localStorage.getItem(RECENT_KEY);
        const list = raw ? JSON.parse(raw) : [];
        return Array.isArray(list) ? dedupeTracks(list) : [];
    } catch (e) {
        logCatch(TAG, e);
        return [];
    }
}

function aggregateTopArtists(recent, report) {
    /** @type {Map<string, { name: string, count: number, cover: string, source: string }>} */
    const map = new Map();
    const bump = (rawName, weight, cover, source) => {
        const name = String(rawName || '').split(/\s*[/、,&]\s*/)[0].trim();
        if (!name || name === '未知歌手' || name === '未知') return;
        const prev = map.get(name) || { name, count: 0, cover: '', source: '' };
        prev.count += weight;
        if (!prev.cover && cover) prev.cover = cover;
        if (!prev.source && source) prev.source = source;
        map.set(name, prev);
    };
    if (report && Array.isArray(report.topArtists)) {
        for (const a of report.topArtists.slice(0, 12)) {
            bump(a.name || a.artist, Math.max(1, Number(a.n || 1)), a.cover || '', a.source || '');
        }
    }
    if (map.size) return Array.from(map.values());
    for (const r of recent.slice(0, 60)) {
        bump(r.artist || r.singer, 1, r.cover || '', r.source || '');
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count).slice(0, 8);
}

async function fetchHomeDailyIfNeeded() {
    if (homeState.dailyLoading) return;
    if (Date.now() - homeState.dailyFetchedAt < 5 * 60 * 1000 && homeState.dailyTracks.length) return;
    const sources = ['netease', 'qq', 'kugou'].filter((s) => {
        try { return selfhostEnabled(s); } catch (e) { logCatch(TAG, e); return false; }
    });
    if (!sources.length) return;
    homeState.dailyLoading = true;
    try {
        const merged = [];
        for (const src of sources) {
            const res = await dayRecommend(src).catch((e) => { logCatch(TAG, e); return null; });
            const list = Array.isArray(res) ? res : (res && Array.isArray(res.list) ? res.list : []);
            if (list.length) {
                for (const s of list.slice(0, 14)) {
                    merged.push({
                        title: s.song || s.title || s.name || '',
                        artist: s.singer || s.artist || '',
                        album: s.album || '',
                        cover: s.cover || '',
                        id: s.id || s.mid || '',
                        mid: s.mid || s.id || '',
                        source: s.source || (src === 'qq' ? 'tencent' : src),
                    });
                }
            }
        }
        const unique = dedupeTracks(merged.filter((x) => x.title));
        if (unique.length) {
            homeState.dailyTracks = rerankByFreshness(unique, { deterministic: true }).slice(0, 20);
            homeState.dailyFetchedAt = Date.now();
        }
    } catch (e) {
        logCatch(TAG, e);
    } finally {
        homeState.dailyLoading = false;
        const ov = document.getElementById(OVERLAY_ID);
        if (ov && ov.classList.contains('visible')) renderHome({ background: true });
    }
}

function ensureOverlay() {
    if (typeof document === 'undefined' || !document.body) return null;
    let ov = document.getElementById(OVERLAY_ID);
    if (!ov) {
        ov = document.createElement('div');
        ov.id = OVERLAY_ID;
        ov.className = 'search-overlay a4-home-overlay';
        ov.innerHTML = '<div class="search-modal a4-hub-page" id="ariaHomeContent"></div>';
        document.body.appendChild(ov);
    }
    return ov;
}

function playSongRecord(rec, seekSec = 0, restoreQueue = null, restoreViewMode = '') {
    if (!rec) return;
    try {
        const pl = commands.queue.getTracks();
        const local = Aria.localLibrary?.getCachedSongs?.() || [];
        const restoreLocal = item => {
            if (item.source !== 'local' || !item.url) return item;
            const match = local.find(song => song.audioUrl === item.url);
            return match ? { ...item, ...match, cover: match.coverUrl || item.cover } : item;
        };
        if (restoreViewMode) commands.playback.setMode(restoreViewMode);
        if (!pl.length && Array.isArray(restoreQueue) && restoreQueue.length) {
            pl.push(restoreLocal(rec), ...restoreQueue.slice(0, 11).map(restoreLocal));
            commands.queue.playIndex(0);
        } else if (rec.source && rec.source !== 'local' && (rec.id || rec.mid || rec.hash)) {
            loadOnlineSong({
                id: rec.id || rec.mid || rec.hash,
                mid: rec.mid || '',
                hash: rec.hash || '',
                song: rec.title || rec.song || '',
                singer: rec.artist || rec.singer || '',
                album: rec.album || '',
                cover: rec.cover || '',
                source: rec.source,
            });
        } else if (rec.url || rec.audioUrl) {
            const existing = pl.findIndex(item => (item.audioUrl || item.url) === (rec.audioUrl || rec.url));
            if (existing < 0) pl.push(restoreLocal({
                title: rec.title || rec.song || tx('本地音频'),
                artist: rec.artist || rec.singer || '',
                album: rec.album || '',
                cover: rec.cover || '',
                url: rec.url || rec.audioUrl,
                source: 'local',
            }));
            loadTrack(existing < 0 ? pl.length - 1 : existing);
        } else {
            return;
        }
        const deck = getActiveAudio() || audio;
        if (seekSec > 1 && deck) {
            const generation = globalThis.playbackGeneration;
            const onReady = () => {
                if (generation !== globalThis.playbackGeneration || deck !== (getActiveAudio() || audio)) return;
                try {
                    if (Number.isFinite(deck.duration) && seekSec < deck.duration - 2) {
                        deck.currentTime = seekSec;
                    }
                } catch (e) { logCatch(TAG, e); }
            };
            deck.addEventListener('canplay', onReady, { once: true });
        }
        commands.nav.go('stage');
    } catch (e) {
        logCatch(TAG, e);
    }
}

// Keep exploration separate from the playback queue. Remember an identity, not a
// numeric offset: recommendations and history can change while the page is open.
const positions = new Map();
let activeShelf = '';
let lastPlaying = '';
let lastHomeRenderSig = '';
let isHomeDragging = false;

function computeHomeRenderSig(shelves, currentKey) {
    return `${currentKey}|${shelves.map((s) => {
        const first = s.items[0] ? identity(s.items[0]) : '';
        const last = s.items.length ? identity(s.items[s.items.length - 1]) : '';
        return `${s.id}:${s.items.length}:${first}:${last}`;
    }).join(';')}`;
}

function isHomeMotionDegraded() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return true;
    try {
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return true;
    } catch { /* ignore */ }
    const html = document.documentElement;
    const body = document.body;
    return Boolean(
        html?.classList.contains('is-software-renderer')
        || html?.classList.contains('aria-reduced-motion')
        || body?.classList.contains('perf-low')
        || body?.classList.contains('perf-minimal')
    );
}

function identity(item) {
    return [item.source, item.audioUrl || item.url || item.mid || item.id || item.hash, item.title || item.song || item.name, item.artist || item.singer].join('|');
}

function homeShelves(live, resume, library) {
    const recent = readRecentPlays();
    let favorites = [], playlists = [];
    try { favorites = dedupeTracks(getFavorites()); } catch (e) { logCatch(TAG, e); }
    try { playlists = getPlaylists() || []; } catch (e) { logCatch(TAG, e); }
    const stats = loadStoredStats();
    const report = stats ? buildStatsReport({ stats, recentHistory: recent, favorites }) : null;
    const artists = aggregateTopArtists(recent, report);
    const history = dedupeTracks([live || resume, ...recent]);
    // Keep a first listen from becoming a one-cover dead end.
    const picks = history.length && history.length < 5
        ? dedupeTracks([...history, ...homeState.dailyTracks.slice(0, 8), ...favorites.slice(0, 8), ...library.slice(0, 8)])
        : history;
    const mixed = picks.length > history.length;
    return [
        { id: 'recent', label: mixed ? '为你精选' : recent.length ? '最近播放' : '继续聆听', items: picks, hideAll: mixed || !recent.length },
        { id: 'daily', label: '每日推荐', items: homeState.dailyTracks },
        { id: 'favorites', label: '我喜欢的歌', items: favorites },
        { id: 'playlists', label: '我的歌单', items: playlists },
        { id: 'artists', label: '常听歌手', items: artists },
        { id: 'localMusic', label: '本地音乐', items: library },
    ].filter(s => s.items.length);
}

function describe(item, shelf) {
    if (shelf === 'playlists') {
        const first = item.songs?.[0];
        return {
            title: item.name || tx('未命名歌单'),
            album: `${item.songs?.length || 0} ${tx('首歌曲')}`,
            cover: coverUrl(item.cover || first?.cover || first?.coverUrl),
        };
    }
    if (shelf === 'artists') return { title: item.name, cover: coverUrl(item.cover) };
    return {
        title: item.title || item.song || item.name || tx('未知歌曲'),
        artist: item.artist || item.singer || '',
        album: item.album || '',
        cover: coverUrl(item.cover || item.coverUrl),
    };
}

// 首次绘制大面积 CSS 渐变会在部分 D3D11 驱动上同步编译多个栅格管线。
// 只生成不随封面变化的透明度图，颜色仍实时跟随唱片。失败时保留 CSS 原生渐变。
let roomMasks;
function prepareRoomMasks(room) {
    if (!roomMasks) {
        try {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 256;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (!ctx) return;
            const mask = (gradient, stops) => {
                for (const [pos, a] of stops) gradient.addColorStop(pos, `rgba(255,255,255,${a})`);
                ctx.clearRect(0, 0, 256, 256);
                ctx.fillStyle = gradient;
                ctx.fillRect(0, 0, 256, 256);
                return `url("${canvas.toDataURL()}")`;
            };
            const radial = () => ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
            const angle = 112 * Math.PI / 180;
            const r = 128 * (Math.sin(angle) - Math.cos(angle));
            const x = r * Math.sin(angle), y = -r * Math.cos(angle);
            // 以矢量同心圆复用唱片刻纹，避免大幅面 repeating-radial 的首次着色器编译。
            const rings = Array.from({ length: 21 }, (_, i) =>
                `<circle r="${i * 48 + 7.125}"/>`).join('');
            const grooves = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1000 -1000 2000 2000" preserveAspectRatio="none" fill="none" stroke="#fff3cf" stroke-width="14.25">${rings}</svg>`;
            roomMasks = {
                grooves: `url("data:image/svg+xml,${encodeURIComponent(grooves)}")`,
                tint: mask(radial(), [[0, 1], [1, 0]]),
                floor: mask(radial(), [[0, 1], [0.52, 0.172 / 0.424], [0.82, 0]]),
                sheen: mask(ctx.createLinearGradient(128 - x, 128 - y, 128 + x, 128 + y),
                    [[0.22, 0], [0.46, 0.16], [0.66, 0]]),
            };
        } catch (e) { logCatch(TAG, e); return; }
    }
    for (const [key, value] of Object.entries(roomMasks)) room.style.setProperty('--record-' + key, value);
    room.classList.add('has-room-masks');
}

// The fallback is printed underneath the image, so a slow or broken cover
// never leaves a hole. The same recording gets the same ink in every shelf.
function makeSleeve(info) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'a4-record';
    const seed = hueOfName(info.title + (info.artist || ''));
    button.style.setProperty('--ink', String(seed));
    button.style.setProperty('--tilt', `${seed % 120 - 60}deg`);
    const print = document.createElement('span');
    print.className = 'a4-record-print';
    print.textContent = info.title;
    button.append(print);
    if (info.cover) {
        const img = new Image();
        img.alt = '';
        img.draggable = false;
        img.onerror = () => img.remove();
        img.src = info.cover;
        button.append(img);
    }
    button.dataset.name = [info.title, info.artist].filter(Boolean).join(' · ');
    return button;
}

// Sample only readable artwork. No second image fetch or full-window blur.
const palettes = new WeakMap();
function tintRoom(room, center) {
    const ink = center.style.getPropertyValue('--ink');
    const setTint = (w, l) => {
        room.style.setProperty('--wash', w);
        room.style.setProperty('--light', l);
        room.style.setProperty('--a4-wash', w);
        room.style.setProperty('--a4-light', l);
    };
    const img = center.querySelector('img');
    const readable = img && (img.src.startsWith('data:image/') || img.src.startsWith(location.origin + '/'));
    if (!readable) {
        setTint(`hsl(${ink} 64% 64%)`, `hsl(${(Number(ink) + 42) % 360} 58% 62%)`);
        return;
    }
    const apply = () => {
        if (!img.naturalWidth || !center.isConnected || center.tabIndex !== 0) return;
        if (!palettes.has(img)) palettes.set(img, extractCoverPalette(img));
        const { primary, secondary } = palettes.get(img);
        setTint(primary, secondary);
    };
    if (img.complete) apply();
    else img.onload = apply;
}

function renderHome(opts = {}) {
    const host = ensureOverlay()?.querySelector('#ariaHomeContent');
    if (!host) return;
    if (opts.background && isHomeDragging) return;
    const live = globalThis.currentSongData?.title ? globalThis.currentSongData : null;
    const resume = live ? null : studioPresetStore.loadResumeSession();
    const library = Aria.localLibrary?.getCachedSongs?.() || [];
    const shelves = homeShelves(live, resume, library);
    const current = live || resume;
    const key = current ? identity(current) : '';
    const renderSig = computeHomeRenderSig(shelves, key);
    if (opts.background && renderSig === lastHomeRenderSig && host.querySelector('.a4-record-room')) {
        updateHomeProgress();
        return;
    }
    if (key !== lastPlaying && (positions.get('recent') === lastPlaying || !lastPlaying)) {
        positions.delete('recent');
    }
    lastPlaying = key;
    lastHomeRenderSig = renderSig;
    const empty = !shelves.length;
    const focused = host.contains(document.activeElement) ? document.activeElement : null;
    const previousFocus = focused?.dataset.shelf || focused?.dataset.hmAct;
    const previousScroll = host.firstElementChild?.scrollTop || 0;
    const arrow = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>';
    if (empty && homeState.dailyLoading && typeof Aria.__skeleton === 'function') {
        host.innerHTML = `
        <div class="a4-hub-scroll">
            <section class="a4-record-room is-empty" aria-busy="true" aria-label="${esc(tx('封面展台'))}">
                <header class="a4-record-nav">
                    <div class="a4-record-tabs" aria-hidden="true"><span class="sk sk-line" style="width:76px;height:18px;"></span><span class="sk sk-line" style="width:76px;height:18px;opacity:.6;"></span></div>
                    <button type="button" data-hm-act="all">${esc(tx('查看全部'))} ↗</button>
                    <button type="button" data-hm-act="roaming" title="${esc(tx('听歌漫游'))}" aria-label="${esc(tx('听歌漫游'))}">
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="2"/><path d="M8 8a6 6 0 0 0 0 8m8 0a6 6 0 0 0 0-8M5 5a10 10 0 0 0 0 14m14 0a10 10 0 0 0 0-14"/></svg>
                    </button>
                    <button type="button" data-hm-act="devices" title="${esc(tx('设备与显示'))}" aria-label="${esc(tx('设备与显示'))}">
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M11 17H3V4h16v3M7 21h4M9 17v4"/><rect x="14" y="10" width="7" height="11" rx="1.5"/></svg>
                    </button>
                </header>
                <div class="a4-record-stage">${Aria.__skeleton('record-stage', 3)}</div>
                <div class="a4-record-info" aria-hidden="true" style="justify-content:center;gap:10px;flex-direction:column;align-items:center;">
                    <div class="sk sk-line sk-title" style="width:180px;height:20px;"></div>
                    <div class="sk sk-line sk-sub" style="width:120px;"></div>
                </div>
            </section>
        </div>`;
        host.querySelector('[data-hm-act="all"]')?.addEventListener('click', () => Aria.workspaceHub?.focusSearch?.());
        host.querySelector('[data-hm-act="roaming"]')?.addEventListener('click', () => commands.nav.go('roaming'));
        host.querySelector('[data-hm-act="devices"]')?.addEventListener('click', () => commands.nav.go('devices'));
        return;
    }
    if (empty) shelves.push({ id: 'start', label: '', items: [{ title: 'Aria' }] });
    if (!shelves.some(s => s.id === activeShelf)) activeShelf = '';
    let shelf = shelves.find(s => s.id === activeShelf) || shelves[0];
    host.innerHTML = `
        <div class="a4-hub-scroll">
            <section class="a4-record-room${empty ? ' is-empty' : ''}" aria-label="${esc(tx('封面展台'))}">
                <header class="a4-record-nav">
                    <div class="a4-record-tabs">${empty ? '' : shelves.map(s => `<button type="button" data-shelf="${esc(s.id)}">${esc(tx(s.label))}</button>`).join('')}</div>
                    <button type="button" data-hm-act="all">${esc(tx('查看全部'))} ↗</button>
                    <button type="button" data-hm-act="roaming" title="${esc(tx('听歌漫游'))}" aria-label="${esc(tx('听歌漫游'))}">
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="2"/><path d="M8 8a6 6 0 0 0 0 8m8 0a6 6 0 0 0 0-8M5 5a10 10 0 0 0 0 14m14 0a10 10 0 0 0 0-14"/></svg>
                    </button>
                    <button type="button" data-hm-act="devices" title="${esc(tx('设备与显示'))}" aria-label="${esc(tx('设备与显示'))}">
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M11 17H3V4h16v3M7 21h4M9 17v4"/><rect x="14" y="10" width="7" height="11" rx="1.5"/></svg>
                    </button>
                </header>
                <div class="a4-record-stage">
                    <div class="a4-record-floor" aria-hidden="true"></div>
                </div>
                <div class="a4-crown-dial" aria-hidden="true">
                    <div class="a4-crown-track"><div class="a4-crown-ticks"></div><span class="a4-crown-needle"></span></div>
                    <span class="a4-crown-count"></span>
                </div>
                <div class="a4-record-info" id="a4HomeResumeCard">
                    <button type="button" data-hm-act="prev" aria-label="${esc(tx('向左滚动'))}">${arrow}</button>
                    <div class="a4-record-copy" aria-live="polite" aria-atomic="true">
                        <div class="a4-record-eyebrow" hidden><span class="a4-record-dot" aria-hidden="true"></span><span class="a4-record-badge-txt"></span><span class="a4-record-prog" hidden><i></i></span></div>
                        <h2></h2>
                        <div class="a4-record-credit"><button type="button" data-hm-act="artist"></button><span></span></div>
                    </div>
                    <button type="button" data-hm-act="next" aria-label="${esc(tx('向右滚动'))}">${arrow}</button>
                    <div class="a4-record-actions">
                        <button type="button" data-hm-act="resume"></button>
                        ${empty ? `<button type="button" data-hm-act="localMusic">${esc(tx('本地音乐'))}</button>` : ''}
                        <span id="a4HomeTime"></span>
                    </div>
                </div>
            </section>
        </div>`;
    const room = host.querySelector('.a4-record-room');
    prepareRoomMasks(room);
    const stage = room.querySelector('.a4-record-stage');
    const crownDial = room.querySelector('.a4-crown-dial');
    const crownTicks = room.querySelector('.a4-crown-ticks');
    const crownCount = room.querySelector('.a4-crown-count');
    const eyebrow = room.querySelector('.a4-record-eyebrow');
    const eyebrowDot = room.querySelector('.a4-record-dot');
    const eyebrowTxt = room.querySelector('.a4-record-badge-txt');
    const eyebrowProg = room.querySelector('.a4-record-prog');
    const eyebrowProgFill = eyebrowProg.querySelector('i');
    const tabsWrap = room.querySelector('.a4-record-tabs');
    const tabs = room.querySelectorAll('[data-shelf]');
    const copyEl = room.querySelector('.a4-record-copy');
    const action = name => room.querySelector(`[data-hm-act="${name}"]`);
    const title = room.querySelector('h2');
    const album = room.querySelector('.a4-record-credit span');
    const artist = action('artist');
    const prevBtn = action('prev');
    const nextBtn = action('next');
    let metaSwapTimer = 0;
    let shelfWaveGen = 0;
    let lastShelfSwitchAt = 0;
    let tabInkEl = null;
    /** @type {WeakMap<HTMLElement, { x: number, w: number }>} */
    let tabInkMetrics = new WeakMap();
    let tabInkLayoutKey = '';

    function triggerMetaSwap() {
        if (!copyEl || isHomeMotionDegraded()) return;
        if (metaSwapTimer) {
            clearTimeout(metaSwapTimer);
            metaSwapTimer = 0;
        }
        copyEl.classList.remove('is-meta-swap');
        requestAnimationFrame(() => {
            if (!copyEl.isConnected) return;
            copyEl.classList.add('is-meta-swap');
            metaSwapTimer = window.setTimeout(() => {
                metaSwapTimer = 0;
                copyEl.classList.remove('is-meta-swap');
            }, 260);
        });
    }

    function syncTabInk(activeTab, animate = true) {
        if (!tabsWrap || !activeTab) return;
        if (!tabInkEl || !tabInkEl.isConnected) {
            tabInkEl = document.createElement('span');
            tabInkEl.className = 'a4-record-tab-ink is-no-anim';
            tabInkEl.setAttribute('aria-hidden', 'true');
            tabsWrap.append(tabInkEl);
            tabsWrap.classList.add('has-ink');
        }
        const curKey = `${window.innerWidth}x${window.innerHeight}:${tabsWrap.childElementCount}`;
        if (curKey !== tabInkLayoutKey) {
            tabInkLayoutKey = curKey;
            tabInkMetrics = new WeakMap();
        }
        let metrics = tabInkMetrics.get(activeTab);
        if (!metrics) {
            const ow = activeTab.offsetWidth;
            if (ow <= 0) return;
            const pad = Math.max(8, Math.round(ow * 0.25));
            metrics = {
                w: Math.max(12, ow - pad * 2),
                x: activeTab.offsetLeft + pad,
            };
            tabInkMetrics.set(activeTab, metrics);
        }
        if (!animate || isHomeMotionDegraded()) tabInkEl.classList.add('is-no-anim');
        tabInkEl.style.width = `${metrics.w}px`;
        tabInkEl.style.transform = `translate3d(${metrics.x}px, 0, 0)`;
        if (!animate || isHomeMotionDegraded()) {
            requestAnimationFrame(() => tabInkEl?.classList.remove('is-no-anim'));
        }
    }
    for (const el of [title, artist, album]) {
        el.onpointerenter = () => {
            if (el.scrollWidth > el.clientWidth) el.dataset.tooltip = el.textContent;
            else delete el.dataset.tooltip;
        };
    }
    const primary = action('resume');
    const time = room.querySelector('#a4HomeTime');
    const sleeves = new Map();
    let index = 0;
    let pos = 0;
    let vel = 0;
    let springTarget = null;
    let rafId = 0;
    let lastFrameTs = 0;
    let wheelIdleTimer = 0;

    const canWrap = () => shelf.items.length >= 6;
    const mod = (v, n) => ((v % n) + n) % n;
    const rubber = (v, max) => {
        if (v < 0) return -Math.min(0.42, Math.pow(-v, 0.72) * 0.28);
        if (v > max) return max + Math.min(0.42, Math.pow(v - max, 0.72) * 0.28);
        return v;
    };

    function activate() {
        const item = shelf.items[index];
        if (empty) return Aria.workspaceHub.focusSearch();
        if (shelf.id === 'artists') return Aria.openArtist?.({
            name: item.name,
            source: item.source || '',
            avatar: coverUrl(item.cover),
        });
        if (shelf.id === 'playlists') {
            commands.nav.go('playlists', {
                detailKey: `custom:${item.id}`,
                detailData: { kind: 'custom', pid: item.id },
                subTitle: item.name || '',
            });
            return;
        }
        if (item === live) return commands.nav.go('stage');
        if (item === resume) return playSongRecord(item, Number(item.currentTimeSec) || 0, item.queuePreview, item.viewMode);
        const localIdx = shelf.id === 'localMusic' ? index : shelf.id === 'recent' ? library.indexOf(item) : -1;
        if (localIdx >= 0) return Aria.localLibrary?.play?.(library, localIdx);
        playSongRecord(item);
    }

    function updateMeta(focus = false, animateMeta = false) {
        const n = shelf.items.length;
        if (!n) return;
        const item = shelf.items[index];
        positions.set(shelf.id, identity(item));
        const center = sleeves.get(index);
        const info = describe(item, shelf.id);
        if (center) tintRoom(room, center);
        title.textContent = empty ? tx('想听什么？') : info.title;
        artist.textContent = info.artist || '';
        artist.hidden = !info.artist;
        album.textContent = info.album || '';
        if (animateMeta) triggerMetaSwap();
        room.classList.toggle('is-single', n <= 1);
        crownDial.hidden = n <= 1;
        crownCount.textContent = `${String(index + 1).padStart(2, '0')} / ${String(n).padStart(2, '0')}`;
        const wraps = canWrap();
        prevBtn.disabled = !wraps && index <= 0;
        nextBtn.disabled = !wraps && index >= n - 1;

        const isLive = item === live;
        const isResume = item === resume;
        const trackCnt = shelf.id === 'playlists' && Array.isArray(item.songs) ? item.songs.length
            : (shelf.id === 'playlists' && Number(item.trackCount || item.songCount) > 0 ? Number(item.trackCount || item.songCount) : 0);
        if (!empty && (isLive || isResume || trackCnt > 0)) {
            eyebrow.hidden = false;
            eyebrowDot.hidden = !isLive;
            if (isLive) {
                eyebrowTxt.textContent = tx('正在播放');
            } else if (isResume) {
                eyebrowTxt.textContent = tx('继续播放');
            } else {
                eyebrowTxt.textContent = `${trackCnt} ${tx('首歌曲')}`;
            }
            const deck = getActiveAudio() || audio;
            const curSec = isLive ? Number(deck?.currentTime) || 0 : Number(item.currentTimeSec) || 0;
            const durSec = isLive ? Number(deck?.duration) || 0 : Number(item.durationSec) || 0;
            if ((isLive || isResume) && Number.isFinite(durSec) && durSec > 0) {
                eyebrowProg.hidden = false;
                eyebrowProgFill.style.width = `${Math.max(2, Math.min(100, (curSec / durSec) * 100)).toFixed(1)}%`;
            } else {
                eyebrowProg.hidden = true;
            }
        } else {
            eyebrow.hidden = true;
        }

        const label = empty ? '搜索音乐' : shelf.id === 'playlists' ? '打开歌单' : shelf.id === 'artists' ? '歌手主页'
            : isLive ? '查看歌词' : isResume ? '继续播放' : '立即播放';
        const icon = empty ? SEARCH_ICON : isLive ? LYRIC_ICON : ['playlists', 'artists'].includes(shelf.id) ? '' : PLAY_SVG;
        primary.innerHTML = icon + esc(tx(label));
        if (center) center.setAttribute('aria-label', [center.dataset.name, tx(label)].join(' · '));
        time.hidden = !isLive && !isResume;
        if (!time.hidden) {
            const deck = getActiveAudio() || audio;
            time.textContent = clockLabel(isLive ? deck?.currentTime : item.currentTimeSec, isLive ? deck?.duration : item.durationSec);
        }
        if (focus && center) center.focus({ preventScroll: true });
    }

    function layoutSleeves(focus = false) {
        const n = shelf.items.length;
        if (!n) return;
        const wraps = canWrap();
        const centerFloat = wraps ? mod(pos, n) : Math.max(0, Math.min(n - 1, pos));
        const nearest = Math.round(centerFloat) % n;
        const visible = new Set();

        for (let i = 0; i < n; i++) {
            let d = wraps ? mod(i - pos, n) : (i - pos);
            if (wraps && d > n / 2) d -= n;
            const ad = Math.abs(d);
            if (ad > 3.25) continue;
            visible.add(i);
            let cover = sleeves.get(i);
            if (!cover) {
                cover = makeSleeve(describe(shelf.items[i], shelf.id));
                cover.dataset.idx = String(i);
                stage.append(cover);
                sleeves.set(i, cover);
            }
            const sgn = d < 0 ? -1 : 1;
            const xPct = sgn * (ad <= 1 ? 94 * ad : ad <= 2 ? 94 + 55 * (ad - 1) : 149 + 39 * (ad - 2));
            const angle = sgn * (ad <= 1 ? 38 * ad : ad <= 2 ? 38 + 10 * (ad - 1) : Math.min(58, 48 + 7 * (ad - 2)));
            const scale = Math.max(0.46, 1 - 0.22 * Math.min(1, ad) - 0.14 * Math.max(0, Math.min(1, ad - 1)) - 0.10 * Math.max(0, Math.min(1.5, ad - 2)));
            const shade = Math.min(0.48, 0.16 * Math.min(1, ad) + 0.14 * Math.max(0, Math.min(1, ad - 1)) + 0.15 * Math.max(0, Math.min(1, ad - 2)));
            const opacity = ad <= 2.35 ? 1 : Math.max(0, 1 - (ad - 2.35) / 0.85);
            cover.style.setProperty('--x', `${xPct.toFixed(2)}%`);
            cover.style.setProperty('--angle', `${angle.toFixed(2)}deg`);
            cover.style.setProperty('--scale', scale.toFixed(3));
            cover.style.setProperty('--shade', shade.toFixed(3));
            cover.style.setProperty('--sheen', (Math.max(-1, Math.min(1, d)) * -42).toFixed(1) + '%');
            cover.style.opacity = opacity.toFixed(3);
            cover.style.zIndex = String(100 - Math.round(ad * 20));
            const isCur = i === nearest;
            cover.dataset.offset = String(Math.round(d));
            cover.tabIndex = isCur ? 0 : -1;
            cover.setAttribute('aria-current', String(isCur));
            if (!isCur) cover.setAttribute('aria-label', cover.dataset.name);
        }
        for (const [i, cover] of sleeves) {
            if (!visible.has(i)) { cover.remove(); sleeves.delete(i); }
        }
        const tickShift = mod(pos, 1) * 24;
        crownTicks.style.setProperty('--crown-x', `${(-tickShift).toFixed(2)}px`);
        if (nearest !== index) {
            index = nearest;
            updateMeta(focus, !drag);
        } else if (focus) {
            sleeves.get(index)?.focus({ preventScroll: true });
        }
    }

    function stopMotion() {
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        lastFrameTs = 0;
    }

    function ensureMotion() {
        if (rafId) return;
        const step = (ts) => {
            if (!stage.isConnected) { stopMotion(); return; }
            const dt = lastFrameTs ? Math.min(0.05, Math.max(0.001, (ts - lastFrameTs) / 1000)) : (1 / 60);
            lastFrameTs = ts;
            const n = shelf.items.length;
            const wraps = canWrap();

            if (springTarget !== null) {
                const diff = springTarget - pos;
                const k = 150;
                const damp = 24;
                vel += (diff * k - vel * damp) * dt;
                pos += vel * dt;
                if (Math.abs(diff) < 0.0025 && Math.abs(vel) < 0.015) {
                    pos = wraps ? mod(springTarget, n) : Math.max(0, Math.min(n - 1, springTarget));
                    vel = 0;
                    springTarget = null;
                    layoutSleeves(false);
                    stopMotion();
                    return;
                }
            } else {
                pos += vel * dt;
                vel *= Math.exp(-dt * 5.2);
                if (!wraps && (pos < 0 || pos > n - 1)) {
                    springTarget = pos < 0 ? 0 : n - 1;
                } else if (Math.abs(vel) < 0.72) {
                    springTarget = Math.round(pos);
                    if (!wraps) springTarget = Math.max(0, Math.min(n - 1, springTarget));
                }
            }
            layoutSleeves(false);
            rafId = requestAnimationFrame(step);
        };
        rafId = requestAnimationFrame(step);
    }

    function glideTo(next, focus = false) {
        const n = shelf.items.length;
        if (n <= 1) return;
        if (canWrap()) {
            let target = next;
            if (Math.abs(target - pos) > n / 2) {
                target = target > pos ? target - n : target + n;
            }
            springTarget = target;
        } else {
            springTarget = Math.max(0, Math.min(n - 1, next));
        }
        if (focus) {
            const targetIdx = canWrap() ? mod(Math.round(springTarget), n) : Math.round(springTarget);
            sleeves.get(targetIdx)?.focus({ preventScroll: true });
        }
        ensureMotion();
    }

    function select(target, isUserSwitch = false) {
        stopMotion();
        vel = 0;
        springTarget = null;
        const myWaveGen = ++shelfWaveGen;
        const prevByOffset = new Map();
        if (isUserSwitch) {
            for (const [, oldEl] of sleeves) {
                const offKey = String(oldEl.dataset.offset || '');
                const oldImg = oldEl.querySelector('img');
                const oldSrc = (oldImg?.currentSrc || oldImg?.getAttribute('src') || '').trim();
                if (offKey && oldSrc && !/^data:image\/gif/i.test(oldSrc)) {
                    prevByOffset.set(offKey, oldSrc);
                }
            }
        }
        shelf = target;
        const floor = stage.querySelector('.a4-record-floor');
        stage.replaceChildren();
        if (floor) stage.append(floor);
        sleeves.clear();
        let activeTabEl = null;
        for (const tab of tabs) {
            const selected = tab.dataset.shelf === target.id;
            tab.setAttribute('aria-pressed', String(selected));
            if (selected) {
                activeTabEl = tab;
            }
        }
        if (activeTabEl) {
            requestAnimationFrame(() => {
                if (!activeTabEl.isConnected || myWaveGen !== shelfWaveGen) return;
                if (tabsWrap && tabsWrap.scrollWidth > tabsWrap.clientWidth) {
                    activeTabEl.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: isUserSwitch && !isHomeMotionDegraded() ? 'smooth' : 'auto' });
                }
                syncTabInk(activeTabEl, isUserSwitch);
            });
        }
        action('all').hidden = empty || target.id === 'artists' || !!target.hideAll;
        const saved = positions.get(target.id);
        index = saved ? Math.max(0, shelf.items.findIndex(t => identity(t) === saved)) : 0;
        pos = index;
        layoutSleeves(false);
        const nowTs = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
        const isShelfBurst = isUserSwitch && lastShelfSwitchAt > 0 && (nowTs - lastShelfSwitchAt) < 180;
        if (isUserSwitch) lastShelfSwitchAt = nowTs;
        if (isUserSwitch && !isShelfBurst && !isHomeMotionDegraded()) {
            /* 由中心向两侧 0 → ±1 → ±2 → ±3 对称水墨波纹换架（连点 <180ms 自动降载保满帧） */
            for (const [, cover] of sleeves) {
                const offKey = String(cover.dataset.offset || '0');
                const dist = Math.abs(parseInt(offKey, 10) || 0);
                const delayMs = Math.min(180, dist * 42);
                const prevSrc = prevByOffset.get(offKey) || '';
                cover.style.setProperty('--a4-swap-dur', '290ms');
                cover.style.setProperty('--a4-swap-delay', `${delayMs}ms`);
                if (prevSrc) {
                    const safeUrl = prevSrc.replace(/["\\()\r\n]/g, '');
                    const ul = document.createElement('span');
                    ul.className = 'a4-record-underlay';
                    ul.setAttribute('aria-hidden', 'true');
                    ul.style.backgroundImage = `url("${safeUrl}")`;
                    cover.insertBefore(ul, cover.firstChild);
                }
                cover.classList.add('is-shelf-swap');
                window.setTimeout(() => {
                    if (myWaveGen !== shelfWaveGen || !cover.isConnected) return;
                    cover.classList.remove('is-shelf-swap');
                    cover.querySelector(':scope > .a4-record-underlay')?.remove();
                }, 290 + delayMs + 90);
            }
        }
        updateMeta(false, isUserSwitch && !isShelfBurst);
    }

    for (const [i, tab] of tabs.entries()) tab.onclick = () => {
        activeShelf = tab.dataset.shelf;
        if (shelf.id !== activeShelf) select(shelves[i], true);
    };
    primary.onclick = activate;
    artist.onclick = () => Aria.openArtist?.({ name: artist.textContent.split(/\s*[/、,&]\s*/)[0] });
    prevBtn.onclick = () => glideTo(Math.round(springTarget !== null ? springTarget : pos) - 1);
    nextBtn.onclick = () => glideTo(Math.round(springTarget !== null ? springTarget : pos) + 1);
    action('all').onclick = () => commands.nav.go(shelf.id);
    action('roaming').onclick = () => commands.nav.go('roaming');
    action('devices').onclick = () => commands.panels.open('devices');
    if (empty) action('localMusic').onclick = () => commands.nav.go('localMusic');
    room.onkeydown = e => {
        if (e.altKey || e.ctrlKey || e.metaKey || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        const step = e.key === 'ArrowRight' ? 1 : -1;
        if (e.target.dataset.shelf) {
            const tab = tabs[(shelves.indexOf(shelf) + step + tabs.length) % tabs.length];
            tab.focus();
            tab.click();
        } else if (shelf.items.length > 1) glideTo(Math.round(springTarget !== null ? springTarget : pos) + step, true);
    };

    stage.addEventListener('wheel', e => {
        if (e.ctrlKey || shelf.items.length < 2 || host.firstElementChild.scrollHeight > host.clientHeight + 1) return;
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (!delta) return;
        e.preventDefault();
        if (wheelIdleTimer) { clearTimeout(wheelIdleTimer); wheelIdleTimer = 0; }
        springTarget = null;
        const impulse = Math.max(-7.5, Math.min(7.5, delta / 28));
        vel = Math.max(-10, Math.min(10, vel * 0.45 + impulse));
        // 若当前在静止态且滚动很轻，给足方向一致的初速度避免轻微滚动反而回弹回上一张
        if (Math.abs(vel) < 2.2) vel = Math.sign(delta) * 2.2;
        ensureMotion();
    }, { passive: false });

    let drag = null;
    stage.onpointerdown = e => {
        if (e.button !== 0 || !e.isPrimary) return;
        stopMotion();
        springTarget = null;
        vel = 0;
        if (wheelIdleTimer) { clearTimeout(wheelIdleTimer); wheelIdleTimer = 0; }
        const hit = e.target.closest?.('.a4-record');
        drag = {
            id: e.pointerId,
            startX: e.clientX,
            startPos: pos,
            moved: false,
            hitIdx: hit ? Number(hit.dataset.idx) : -1,
            samples: [{ x: e.clientX, t: e.timeStamp }],
        };
    };
    stage.onpointermove = e => {
        if (!drag || e.pointerId !== drag.id || !e.buttons) return;
        const dx = e.clientX - drag.startX;
        if (!drag.moved && Math.abs(dx) > 6) {
            drag.moved = true;
            isHomeDragging = true;
            stage.classList.add('is-dragging');
            try { stage.setPointerCapture(e.pointerId); } catch (err) { logCatch(TAG, err); }
        }
        if (!drag.moved) return;
        const stepPx = Math.max(110, (stage.clientWidth || 720) * 0.19);
        const raw = drag.startPos - dx / stepPx;
        pos = canWrap() ? raw : rubber(raw, shelf.items.length - 1);
        drag.samples.push({ x: e.clientX, t: e.timeStamp });
        if (drag.samples.length > 6) drag.samples.shift();
        layoutSleeves(false);
    };
    const finishDrag = (e, cancelled) => {
        if (!drag) return;
        const d = drag;
        drag = null;
        isHomeDragging = false;
        stage.classList.remove('is-dragging');
        if (!d.moved && !cancelled) {
            if (d.hitIdx >= 0) {
                if (d.hitIdx === index) activate();
                else glideTo(d.hitIdx, true);
            }
            return;
        }
        const n = shelf.items.length;
        if (!canWrap() && (pos < 0 || pos > n - 1)) {
            glideTo(pos < 0 ? 0 : n - 1, false);
            return;
        }
        const last = d.samples[d.samples.length - 1];
        let first = d.samples[0];
        for (let i = d.samples.length - 1; i >= 0; i--) {
            first = d.samples[i];
            if (last.t - first.t >= 75) break;
        }
        const dt = (last.t - first.t) / 1000;
        const stepPx = Math.max(110, (stage.clientWidth || 720) * 0.19);
        if (!cancelled && dt > 0.008 && e && e.timeStamp - last.t < 90) {
            vel = Math.max(-11, Math.min(11, -((last.x - first.x) / stepPx) / dt));
            ensureMotion();
        } else {
            glideTo(Math.round(pos), false);
        }
    };
    stage.onpointercancel = (e) => finishDrag(e, true);
    stage.onpointerup = (e) => finishDrag(e, false);
    select(shelf);
    host.firstElementChild.scrollTop = previousScroll;
    if (focused) {
        const el = [...tabs, ...room.querySelectorAll('[data-hm-act]')].find(b => previousFocus && (b.dataset.shelf || b.dataset.hmAct) === previousFocus && !b.hidden);
        (el || sleeves.get(index))?.focus({ preventScroll: true });
    }
}

function clockLabel(cur, dur) {
    return Number.isFinite(dur) && dur > 0 ? `${formatTime((Number(cur) || 0) * 1000)} / ${formatTime(dur * 1000)}` : '';
}

function updateHomeProgress() {
    const time = document.getElementById('a4HomeTime');
    if (!time || time.hidden || !globalThis.currentSongData || !document.getElementById(OVERLAY_ID)?.classList.contains('visible')) return;
    const deck = getActiveAudio() || audio;
    const label = clockLabel(deck?.currentTime, deck?.duration);
    if (time.textContent !== label) time.textContent = label;
}

export function openHomeWorkspace() {
    const ov = ensureOverlay();
    if (!ov) return;
    const w = document.getElementById('welcomeOverlay');
    if (w) w.classList.add('hidden');
    renderHome();
    ov.classList.add('visible');
    void fetchHomeDailyIfNeeded();
    if (Aria.localLibrary?.ensureLoaded) {
        void Aria.localLibrary.ensureLoaded().then((changed) => {
            if (changed && ov.classList.contains('visible')) renderHome({ background: true });
        }).catch((e) => logCatch(TAG, e));
    }
}

if (typeof document !== 'undefined') {
    ensureOverlay();
    registerAudioListener('timeupdate', updateHomeProgress);
    registerAudioListener('loadedmetadata', () => {
        if (document.getElementById(OVERLAY_ID)?.classList.contains('visible')) updateHomeProgress();
    });
    Aria.homeWorkspace = {
        open: openHomeWorkspace,
        refresh: renderHome,
    };
}
