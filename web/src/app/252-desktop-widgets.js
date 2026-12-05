/* ============================================================
 * 252-desktop-widgets.js — 桌面小组件中心与跨窗口实时同步总线
 *
 * 4 款独立原生悬浮小组件（懒创建 + 关闭即销毁，未开启零内存/零定时器占用）：
 *   1. island   — 灵动音乐岛（顶部胶囊：旋转封面 / 歌词 / 律动条 / 播控）
 *   2. vinyl    — 桌面黑胶唱片机（旋转黑胶 / 摆动唱针 / 进度条 / 播控）
 *   3. card     — 迷你封面卡片（专辑光晕横卡 / 歌词 / 收藏播控）
 *   4. spectrum — 桌面频谱律动条（实时 WebAudio FFT 悬浮极简频谱）
 *
 * 同步协议：
 *   - BroadcastChannel('aria_widget_sync') + localStorage('aria_widget_state_v1') 兜底
 *   - BroadcastChannel('aria_widget_cmd')  + localStorage('aria_widget_cmd_ls')   兜底
 *   - 仅当存在 >= 1 个开启中的小组件时才启动状态/频谱定时推送与主题观察器
 * ============================================================ */
import Aria from './000-aria-ns.js';
import { audio } from './20-lyrics-render.js';
import { state } from '../infrastructure/state.js';
import { registerAudioListener } from '../core/dualDeck.js';
import { getActiveModStyleIds } from '../core/modRuntime.js';
import { translatePhrase, applyLanguageToUiRoots } from '../core/i18n.js';
import { logCatch } from '../services/log.js';
import { esc } from '../utils/formatters.js';

const TAG = 'desktopWidgets';
const OVERLAY_ID = 'desktopWidgetsOverlay';
const LS_CFG = 'aria_widgets_cfg_v1';
const LS_STATE = 'aria_widget_state_v1';
const LS_CMD = 'aria_widget_cmd_ls';

const WIDGET_DEFS = [
    {
        kind: 'island',
        name: '灵动音乐岛',
        desc: '悬浮胶囊呈现旋转封面、实时歌词与快捷播控，悬停展开进度条',
        width: 392,
        height: 118,
        needsFft: true,
    },
    {
        kind: 'vinyl',
        name: '桌面黑胶唱片机',
        desc: '拟真旋转黑胶与摆动唱针，专辑封面作唱片中标，点击进度直达副歌',
        width: 268,
        height: 316,
        needsFft: false,
    },
    {
        kind: 'card',
        name: '迷你封面卡片',
        desc: '带专辑氛围光晕的横向小卡片，歌名、歌手、实时歌词与红心一应俱全',
        width: 356,
        height: 146,
        needsFft: false,
    },
    {
        kind: 'spectrum',
        name: '桌面频谱律动条',
        desc: '极简桌面音频频谱柱，随音乐低中高频实时跃动并支持一键启停',
        width: 368,
        height: 112,
        needsFft: true,
    },
];

const WIDGET_MAP = Object.fromEntries(WIDGET_DEFS.map(d => [d.kind, d]));

function tx(zh) {
    try { return translatePhrase(zh); } catch (e) { logCatch(TAG, e); return zh; }
}

function getInvoke() {
    const TA = typeof window !== 'undefined' ? window.__TAURI__ : null;
    return TA && TA.core && typeof TA.core.invoke === 'function' ? TA.core.invoke.bind(TA.core) : null;
}

function defaultWidgetEntry() {
    return { enabled: false, x: null, y: null, alwaysOnTop: true, locked: false };
}

function loadConfig() {
    const base = { autoStart: true };
    for (const d of WIDGET_DEFS) base[d.kind] = defaultWidgetEntry();
    try {
        const raw = localStorage.getItem(LS_CFG);
        if (!raw) return base;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
            if (typeof parsed.autoStart === 'boolean') base.autoStart = parsed.autoStart;
            for (const d of WIDGET_DEFS) {
                const item = parsed[d.kind];
                if (item && typeof item === 'object') {
                    base[d.kind] = {
                        enabled: Boolean(item.enabled),
                        x: Number.isFinite(item.x) ? Math.round(item.x) : null,
                        y: Number.isFinite(item.y) ? Math.round(item.y) : null,
                        alwaysOnTop: item.alwaysOnTop !== false,
                        locked: Boolean(item.locked),
                    };
                }
            }
        }
    } catch (e) { logCatch(TAG, e); }
    return base;
}

let cfg = loadConfig();
const openKinds = new Set();
/** @type {Map<string, Window>} */
const browserPopups = new Map();

function saveConfig() {
    try { localStorage.setItem(LS_CFG, JSON.stringify(cfg)); } catch (e) { logCatch(TAG, e); }
}

/* ==================== 广播通道 ==================== */
let bcSync = null;
let bcCmd = null;
try {
    if (typeof BroadcastChannel !== 'undefined') {
        bcSync = new BroadcastChannel('aria_widget_sync');
        bcCmd = new BroadcastChannel('aria_widget_cmd');
    }
} catch (e) { logCatch(TAG, e); }

/* ==================== 外观模组与主题色探测 ==================== */
function parseColorToRgb(raw) {
    const s = String(raw || '').trim();
    if (!s) return '250, 45, 72';
    const mRgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(s);
    if (mRgb) return `${mRgb[1]}, ${mRgb[2]}, ${mRgb[3]}`;
    const mHex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
    if (mHex) {
        let h = mHex[1];
        if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
        const r = parseInt(h.slice(0, 2), 16);
        const g = parseInt(h.slice(2, 4), 16);
        const b = parseInt(h.slice(4, 6), 16);
        return `${r}, ${g}, ${b}`;
    }
    return '250, 45, 72';
}

let _themeCache = null;
let _themeCacheAt = 0;
function probeThemeSnapshot(force = false) {
    const now = Date.now();
    if (!force && _themeCache && now - _themeCacheAt < 1800) return _themeCache;
    _themeCacheAt = now;
    try {
        const root = document.documentElement;
        const body = document.body;
        const activeIds = getActiveModStyleIds();
        let modId = '';
        if (activeIds.includes('ios26-liquid-glass')) modId = 'ios26-liquid-glass';
        else if (activeIds.includes('google-material-ui')) modId = 'google-material-ui';
        else if (activeIds.length) modId = activeIds[activeIds.length - 1];

        const modMode = root.getAttribute('data-aria-mod-mode');
        const mode = (modMode === 'light' || (!modMode && body && body.classList.contains('light-theme'))) ? 'light' : 'dark';
        const cs = getComputedStyle(root);
        let accent = '';
        if (modId === 'ios26-liquid-glass') accent = cs.getPropertyValue('--lg-accent').trim();
        else if (modId === 'google-material-ui') accent = cs.getPropertyValue('--md-sys-color-primary').trim();
        if (!accent) accent = root.style.getPropertyValue('--aria-accent').trim() || cs.getPropertyValue('--aria-accent').trim() || '#fa2d48';

        const accentRgb = (modId === 'ios26-liquid-glass' && cs.getPropertyValue('--lg-accent-rgb').trim())
            || parseColorToRgb(accent);
        const fontFamily = root.style.getPropertyValue('--app-font-family').trim()
            || cs.getPropertyValue('--app-font-family').trim()
            || '';

        _themeCache = { modId, mode, accent, accentRgb, fontFamily };
    } catch (e) {
        logCatch(TAG, e);
        _themeCache = { modId: '', mode: 'dark', accent: '#fa2d48', accentRgb: '250, 45, 72', fontFamily: '' };
    }
    return _themeCache;
}

/* ==================== 实时播放状态与频谱采样 ==================== */
let _fftBuf = null;
function sampleFftBins(count = 28) {
    try {
        const analyser = typeof window !== 'undefined' ? window.playerAudioAnalyser : null;
        if (!analyser || typeof analyser.getByteFrequencyData !== 'function') return null;
        const len = analyser.frequencyBinCount || 64;
        if (!_fftBuf || _fftBuf.length !== len) _fftBuf = new Uint8Array(len);
        analyser.getByteFrequencyData(_fftBuf);
        const out = new Array(count);
        const usable = Math.max(count, Math.min(len, Math.floor(len * 0.78)));
        let nonZero = 0;
        for (let i = 0; i < count; i++) {
            const start = Math.floor((i / count) * usable);
            const end = Math.max(start + 1, Math.floor(((i + 1) / count) * usable));
            let sum = 0;
            for (let j = start; j < end && j < len; j++) sum += _fftBuf[j];
            const avg = Math.round(sum / Math.max(1, end - start));
            if (avg > 2) nonZero++;
            out[i] = avg;
        }
        return nonZero > 0 ? out : null;
    } catch (e) {
        logCatch(TAG, e);
        return null;
    }
}

function readCurrentTrackSnapshot(forceTheme = false) {
    const pl = Array.isArray(state.playlist) ? state.playlist : (Array.isArray(globalThis.playlist) ? globalThis.playlist : []);
    const idx = typeof state.currentTrackIndex === 'number' ? state.currentTrackIndex : (typeof globalThis.currentTrackIndex === 'number' ? globalThis.currentTrackIndex : 0);
    const tr = pl[idx] || {};

    let title = String(tr.title || tr.name || '').trim();
    let artist = String(tr.artist || tr.singer || '').trim();
    let cover = String(tr.cover || tr.pic || tr.coverUrl || '').trim();

    if (!title) {
        const tEl = document.getElementById('songTitle');
        if (tEl && tEl.textContent) title = tEl.textContent.trim();
    }
    if (!artist) {
        const aEl = document.getElementById('songArtist');
        if (aEl && aEl.textContent) artist = aEl.textContent.trim();
    }
    if (!cover) {
        const cEl = document.getElementById('albumCover');
        if (cEl && cEl.getAttribute('src')) cover = cEl.getAttribute('src').trim();
    }
    if (cover && cover.startsWith('/')) {
        cover = `${window.location.origin}${cover}`;
    }

    const curSec = (audio && Number.isFinite(audio.currentTime)) ? audio.currentTime : ((Number(state.currentTime) || 0) / 1000);
    let lyric = '';
    const lyr = Array.isArray(state.lyrics) ? state.lyrics : globalThis.lyrics;
    const actIdx = typeof state.activeLineIndex === 'number' ? state.activeLineIndex : globalThis.activeLineIndex;
    if (Array.isArray(lyr) && lyr.length) {
        if (typeof actIdx === 'number' && actIdx >= 0 && actIdx < lyr.length) {
            const line = lyr[actIdx];
            if (line) lyric = String(line.original || line.text || '').trim();
        }
        /* 若当前模式未维护 activeLineIndex，按播放时间戳兜底扫描 */
        if (!lyric) {
            const curMs = curSec * 1000 + 150;
            let best = null;
            for (let i = 0; i < lyr.length; i++) {
                const ln = lyr[i];
                if (!ln) continue;
                const st = Number.isFinite(Number(ln.start)) ? Number(ln.start) : (Number(ln.time || 0) * 1000);
                if (st <= curMs) best = ln;
                else break;
            }
            if (best) lyric = String(best.original || best.text || '').trim();
        }
    }

    const favBtn = document.getElementById('favoriteBtn') || document.getElementById('ariaWsFavBtn');
    const favorite = Boolean(favBtn && (favBtn.classList.contains('is-favorited') || favBtn.classList.contains('active') || favBtn.getAttribute('aria-pressed') === 'true'));

    const playing = Boolean(audio && !audio.paused && !state.isBuffering && !globalThis.isBuffering);
    const durSec = (audio && Number.isFinite(audio.duration) && audio.duration > 0) ? audio.duration : (Number(tr.duration) || 0);

    return {
        title: title || 'Aria',
        artist: artist || tx('等待播放…'),
        cover,
        lyric,
        playing,
        favorite,
        currentTime: curSec,
        duration: durSec,
        theme: probeThemeSnapshot(forceTheme),
    };
}

/* ==================== 按需推送定时器（零闲置开销） ==================== */
let _stateTimer = 0;
let _fftTimer = 0;
let _themeObserver = null;
let _lastLsPushAt = 0;
let _lastStructSig = '';

function pushSnapshot(force = false) {
    if (!force && openKinds.size === 0) return;
    try {
        const snap = readCurrentTrackSnapshot(force);
        if (bcSync) {
            try { bcSync.postMessage(snap); } catch (e) { logCatch(TAG, e); }
        }
        const now = Date.now();
        const sig = `${snap.title}|${snap.lyric}|${snap.playing ? 1 : 0}|${snap.favorite ? 1 : 0}|${snap.theme?.modId}|${snap.theme?.mode}|${snap.theme?.accent}`;
        if (force || !bcSync || sig !== _lastStructSig || now - _lastLsPushAt >= 1800) {
            _lastStructSig = sig;
            _lastLsPushAt = now;
            try { localStorage.setItem(LS_STATE, JSON.stringify(snap)); } catch (e) { logCatch(TAG, e); }
        }
    } catch (e) { logCatch(TAG, e); }
}

function pushFftFrame() {
    if (!bcSync || openKinds.size === 0) return;
    const playing = Boolean(audio && !audio.paused && !state.isBuffering);
    if (!playing) return;
    const bins = sampleFftBins(28);
    if (!bins) return;
    try { bcSync.postMessage({ bins }); } catch (e) { logCatch(TAG, e); }
}

function syncRuntimeLoops() {
    const active = openKinds.size > 0;
    const needsFft = active && (openKinds.has('island') || openKinds.has('spectrum'));

    if (active && !_stateTimer) {
        _stateTimer = setInterval(() => {
            /* 检查浏览器弹窗回退模式是否被用户手工关闭 */
            if (browserPopups.size > 0) {
                for (const [k, win] of Array.from(browserPopups.entries())) {
                    if (!win || win.closed) {
                        browserPopups.delete(k);
                        openKinds.delete(k);
                        if (cfg[k]) cfg[k].enabled = false;
                        saveConfig();
                        refreshToolbarBtn();
                        renderModalIfOpen();
                    }
                }
            }
            if (openKinds.size === 0) { syncRuntimeLoops(); return; }
            pushSnapshot(false);
        }, 260);
    } else if (!active && _stateTimer) {
        clearInterval(_stateTimer);
        _stateTimer = 0;
    }

    if (needsFft && !_fftTimer) {
        _fftTimer = setInterval(pushFftFrame, 66);
    } else if (!needsFft && _fftTimer) {
        clearInterval(_fftTimer);
        _fftTimer = 0;
    }

    if (active && !_themeObserver && typeof MutationObserver !== 'undefined') {
        _themeObserver = new MutationObserver(() => {
            if (openKinds.size > 0) pushSnapshot(true);
        });
        _themeObserver.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['data-aria-mod-mode', 'style', 'class'],
        });
    } else if (!active && _themeObserver) {
        _themeObserver.disconnect();
        _themeObserver = null;
    }
}

/* ==================== 小组件窗口启停与配置控制 ==================== */
export async function openDesktopWidget(kind) {
    const def = WIDGET_MAP[kind];
    if (!def) return false;
    const item = cfg[kind] || (cfg[kind] = defaultWidgetEntry());

    const invoke = getInvoke();
    if (invoke) {
        try {
            await invoke('desktop_widget_open', {
                kind,
                width: def.width,
                height: def.height,
                x: Number.isFinite(item.x) ? item.x : null,
                y: Number.isFinite(item.y) ? item.y : null,
                alwaysOnTop: item.alwaysOnTop !== false,
            });
            if (item.locked) {
                await invoke('desktop_widget_click_through', { kind, enable: true }).catch(e => logCatch(TAG, e));
            }
        } catch (e) {
            logCatch(TAG, e);
            item.enabled = false;
            openKinds.delete(kind);
            saveConfig();
            refreshToolbarBtn();
            renderModalIfOpen();
            if (typeof globalThis.showToast === 'function') {
                globalThis.showToast(tx('无法打开桌面小组件（请确认已使用最新桌面版 Aria）'));
            }
            return false;
        }
    } else {
        /* 浏览器预览模式兜底：打开独立尺寸小窗，拦截时明确提示而非假显示运行中 */
        try {
            const url = `${window.location.origin}/widget.html?kind=${encodeURIComponent(kind)}`;
            const feat = `width=${def.width + 16},height=${def.height + 36},menubar=no,toolbar=no,location=no,status=no,resizable=yes`;
            const pop = window.open(url, `aria_widget_${kind}`, feat);
            if (!pop) {
                if (typeof globalThis.showToast === 'function') {
                    globalThis.showToast(tx('桌面独立悬浮小组件需要 Aria 桌面版，或请在浏览器中允许本页弹出窗口'));
                }
                return false;
            }
            browserPopups.set(kind, pop);
        } catch (e) {
            logCatch(TAG, e);
            return false;
        }
    }

    item.enabled = true;
    saveConfig();
    openKinds.add(kind);
    syncRuntimeLoops();
    pushSnapshot(true);

    setTimeout(() => pushSnapshot(true), 320);
    setTimeout(() => pushSnapshot(true), 900);
    refreshToolbarBtn();
    renderModalIfOpen();
    return true;
}

export async function closeDesktopWidget(kind) {
    if (!WIDGET_MAP[kind]) return false;
    const item = cfg[kind] || (cfg[kind] = defaultWidgetEntry());
    item.enabled = false;
    item.locked = false;
    saveConfig();

    openKinds.delete(kind);
    syncRuntimeLoops();

    const invoke = getInvoke();
    if (invoke) {
        await invoke('desktop_widget_close', { kind }).catch(e => logCatch(TAG, e));
    }
    const pop = browserPopups.get(kind);
    if (pop) {
        try { if (!pop.closed) pop.close(); } catch (e) { logCatch(TAG, e); }
        browserPopups.delete(kind);
    }

    refreshToolbarBtn();
    renderModalIfOpen();
    return true;
}

export async function toggleDesktopWidget(kind) {
    if (openKinds.has(kind)) return closeDesktopWidget(kind);
    return openDesktopWidget(kind);
}

async function setWidgetAlwaysOnTop(kind, alwaysOnTop) {
    const item = cfg[kind];
    if (!item) return;
    item.alwaysOnTop = Boolean(alwaysOnTop);
    saveConfig();
    if (openKinds.has(kind)) {
        const invoke = getInvoke();
        if (invoke) {
            await invoke('desktop_widget_set_top', { kind, alwaysOnTop: item.alwaysOnTop }).catch(e => logCatch(TAG, e));
        }
    }
    renderModalIfOpen();
}

async function unlockWidgetClickThrough(kind) {
    const item = cfg[kind];
    if (!item) return;
    item.locked = false;
    saveConfig();
    const invoke = getInvoke();
    if (invoke) {
        await invoke('desktop_widget_click_through', { kind, enable: false }).catch(e => logCatch(TAG, e));
    }
    renderModalIfOpen();
}

async function resetAllWidgetPositions() {
    for (const d of WIDGET_DEFS) {
        if (cfg[d.kind]) {
            cfg[d.kind].x = null;
            cfg[d.kind].y = null;
        }
    }
    saveConfig();
    const invoke = getInvoke();
    const activeList = Array.from(openKinds);
    for (const k of activeList) {
        const def = WIDGET_MAP[k];
        if (!def) continue;
        if (invoke) {
            /* 原地复位移位，无需销毁再重建 WebView2，避免同名窗口竞态与闪屏 */
            await invoke('desktop_widget_open', {
                kind: k,
                width: def.width,
                height: def.height,
                x: null,
                y: null,
                alwaysOnTop: cfg[k]?.alwaysOnTop !== false,
            }).catch((e) => logCatch(TAG, e));
        }
    }
    renderModalIfOpen();
}

async function closeAllWidgets() {
    for (const d of WIDGET_DEFS) {
        if (openKinds.has(d.kind) || cfg[d.kind]?.enabled) {
            await closeDesktopWidget(d.kind);
        }
    }
}

/* ==================== 接收小组件反向指令 ==================== */
let _lastCmdKey = '';
function handleWidgetCommand(msg) {
    if (!msg || typeof msg !== 'object') return;
    const kind = String(msg.kind || '');
    const action = String(msg.action || '');
    const sig = `${msg.at || 0}|${kind}|${action}`;
    if (sig === _lastCmdKey) return;
    _lastCmdKey = sig;

    if (action === 'hello') {
        if (WIDGET_MAP[kind]) {
            openKinds.add(kind);
            if (cfg[kind]) cfg[kind].enabled = true;
            saveConfig();
            syncRuntimeLoops();
            refreshToolbarBtn();
            renderModalIfOpen();
        }
        pushSnapshot(true);
        return;
    }

    if (action === 'togglePlay') {
        const el = document.getElementById('playBtn') || document.getElementById('ariaWsPlayBtn');
        if (el) el.click();
        setTimeout(() => pushSnapshot(false), 120);
        return;
    }
    if (action === 'prev') {
        const el = document.getElementById('prevBtn') || document.getElementById('ariaWsPrevBtn');
        if (el) el.click();
        setTimeout(() => pushSnapshot(true), 220);
        return;
    }
    if (action === 'next') {
        const el = document.getElementById('nextBtn') || document.getElementById('ariaWsNextBtn');
        if (el) el.click();
        setTimeout(() => pushSnapshot(true), 220);
        return;
    }
    if (action === 'toggleFav') {
        const el = document.getElementById('favoriteBtn') || document.getElementById('ariaWsFavBtn');
        if (el) el.click();
        setTimeout(() => pushSnapshot(false), 120);
        return;
    }
    if (action === 'seek') {
        const ratio = Math.max(0, Math.min(1, Number(msg.ratio) || 0));
        const dur = audio && Number.isFinite(audio.duration) ? audio.duration : 0;
        if (dur > 0) {
            try { audio.currentTime = ratio * dur; } catch (e) { logCatch(TAG, e); }
            setTimeout(() => pushSnapshot(false), 80);
        }
        return;
    }
    if (action === 'pos' && WIDGET_MAP[kind]) {
        if (Number.isFinite(msg.x) && Number.isFinite(msg.y)) {
            cfg[kind].x = Math.round(msg.x);
            cfg[kind].y = Math.round(msg.y);
            saveConfig();
        }
        return;
    }
    if (action === 'pin' && WIDGET_MAP[kind]) {
        cfg[kind].alwaysOnTop = Boolean(msg.alwaysOnTop);
        saveConfig();
        renderModalIfOpen();
        return;
    }
    if (action === 'lock' && WIDGET_MAP[kind]) {
        cfg[kind].locked = Boolean(msg.locked);
        saveConfig();
        renderModalIfOpen();
        return;
    }
    if (action === 'closed' && WIDGET_MAP[kind]) {
        openKinds.delete(kind);
        browserPopups.delete(kind);
        cfg[kind].enabled = false;
        cfg[kind].locked = false;
        saveConfig();
        syncRuntimeLoops();
        refreshToolbarBtn();
        if (wallpaperActive && openKinds.size === 0) {
            void toggleWallpaperMode(false);
        }
        renderModalIfOpen();
        return;
    }
    if (action === 'focus') {
        if (wallpaperActive) {
            void toggleWallpaperMode(false);
        }
        try { window.focus(); } catch (e) { logCatch(TAG, e); }
    }
}

if (bcCmd) {
    bcCmd.onmessage = (ev) => handleWidgetCommand(ev?.data);
}
window.addEventListener('storage', (e) => {
    if (e.key === LS_CMD && e.newValue) {
        try { handleWidgetCommand(JSON.parse(e.newValue)); } catch (err) { logCatch(TAG, err); }
    }
});

/* ==================== 顶部按钮状态刷新 ==================== */
function refreshToolbarBtn() {
    const btn = document.getElementById('desktopWidgetsBtn');
    if (!btn) return;
    const count = openKinds.size;
    btn.classList.toggle('active-dl', count > 0);
    const tip = count > 0 ? `${tx('桌面小组件')} (${count})` : tx('桌面小组件');
    btn.setAttribute('data-tooltip', tip);
    btn.setAttribute('aria-label', tip);
}

/* ==================== 小组件中心弹窗 UI ==================== */
function previewArtworkHtml(kind) {
    if (kind === 'island') {
        return `<div class="dw-art dw-art-island">
            <div class="dw-mini-pill">
                <span class="dw-mini-disc"></span>
                <span class="dw-mini-lines"><i></i><em></em></span>
                <span class="dw-mini-eq"><i></i><i></i><i></i><i></i></span>
            </div>
        </div>`;
    }
    if (kind === 'vinyl') {
        return `<div class="dw-art dw-art-vinyl">
            <div class="dw-mini-vinyl">
                <span class="dw-mini-label"></span>
                <span class="dw-mini-arm"></span>
            </div>
        </div>`;
    }
    if (kind === 'spectrum') {
        return `<div class="dw-art dw-art-spec">
            <div class="dw-mini-bars">
                <i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i>
            </div>
        </div>`;
    }
    return `<div class="dw-art dw-art-card">
        <div class="dw-mini-card">
            <span class="dw-mini-sq"></span>
            <span class="dw-mini-meta"><i></i><em></em><small></small></span>
        </div>
    </div>`;
}

let wallpaperActive = false;
let wallpaperAutoSwitchedFromCover = false;

function _applyWallpaperUiState(active) {
    wallpaperActive = Boolean(active);
    document.body.classList.toggle('aria-wallpaper-mode', wallpaperActive);
    if (wallpaperActive) {
        /* 确保只展示纯净的歌词/视觉舞台，不留 Hub 页面与任何播放控制栏 */
        try {
            if (Aria.workspace && typeof Aria.workspace.goStage === 'function') {
                Aria.workspace.goStage();
            }
        } catch (e) { logCatch(TAG, e); }
        try {
            const curMode = /** @type {any} */ (globalThis).currentViewMode;
            if ((!curMode || curMode === 'cover') && typeof /** @type {any} */ (globalThis).switchView === 'function') {
                wallpaperAutoSwitchedFromCover = true;
                /** @type {any} */ (globalThis).switchView('lyrics');
            }
        } catch (e) { logCatch(TAG, e); }
    } else if (wallpaperAutoSwitchedFromCover) {
        wallpaperAutoSwitchedFromCover = false;
        try {
            if (typeof /** @type {any} */ (globalThis).switchView === 'function') {
                /** @type {any} */ (globalThis).switchView('cover');
            }
        } catch (e) { logCatch(TAG, e); }
    }
}

export async function toggleWallpaperMode(forceState) {
    const invoke = getInvoke();
    if (!invoke) {
        if (typeof globalThis.showToast === 'function') {
            globalThis.showToast(tx('动态壁纸模式需要 Aria Windows 桌面版'));
        }
        return false;
    }
    const target = typeof forceState === 'boolean' ? forceState : !wallpaperActive;
    try {
        if (target && openKinds.size === 0) {
            /* 自动唤起灵动音乐岛作为「一键退出壁纸 / 恢复主窗口」的安全浮窗 */
            await openDesktopWidget('island');
        }
        const active = await invoke('desktop_wallpaper_toggle', { enable: target });
        _applyWallpaperUiState(Boolean(active));
        if (wallpaperActive) {
            closeDesktopWidgets();
            if (typeof globalThis.showToast === 'function') {
                globalThis.showToast(tx('已进入桌面动态壁纸模式 · 点击小组件「恢复主窗」或关闭小组件可随时退出'));
            }
        } else if (typeof globalThis.showToast === 'function') {
            globalThis.showToast(tx('已退出动态壁纸模式'));
        }
        renderModalIfOpen();
        return wallpaperActive;
    } catch (e) {
        logCatch(TAG, e);
        if (typeof globalThis.showToast === 'function') {
            globalThis.showToast(tx('切换动态壁纸失败') + ': ' + String(e || ''));
        }
        return wallpaperActive;
    }
}

function renderModalContent(overlay) {
    const body = overlay.querySelector('#dwModalBody');
    if (!body) return;
    const activeCount = openKinds.size;
    const wallpaperCardHtml = `
        <div class="dw-card dw-card-wallpaper ${wallpaperActive ? 'is-active' : ''}" data-dw-kind="wallpaper">
            <div class="dw-art dw-art-wallpaper">
                <div class="dw-mini-wall">
                    <span class="dw-mini-wall-glow"></span>
                    <span class="dw-mini-wall-icons"><i></i><i></i><i></i></span>
                </div>
            </div>
            <div class="dw-card-main">
                <div class="dw-card-head">
                    <div class="dw-card-title">${esc(tx('桌面动态壁纸模式'))}</div>
                    <span class="dw-status-pill ${wallpaperActive ? 'is-on' : ''}">${esc(wallpaperActive ? tx('壁纸运行中') : tx('未开启'))}</span>
                </div>
                <div class="dw-card-desc">${esc(tx('将 Aria 视觉舞台设为 Windows 桌面动态壁纸（位于图标后方），自动附带悬浮灵动岛方便随时双击还原'))}</div>
                <div class="dw-card-actions">
                    <button type="button" class="dw-primary-btn ${wallpaperActive ? 'is-open' : ''}" data-dw-action="wallpaper" data-dw-kind="wallpaper">${esc(wallpaperActive ? tx('退出壁纸') : tx('设为壁纸'))}</button>
                </div>
            </div>
        </div>
    `;
    const cardsHtml = wallpaperCardHtml + WIDGET_DEFS.map((d) => {
        const item = cfg[d.kind] || defaultWidgetEntry();
        const isOpen = openKinds.has(d.kind);
        const isLocked = isOpen && Boolean(item.locked);
        const isTop = item.alwaysOnTop !== false;
        const statusText = isLocked ? tx('已穿透锁定') : (isOpen ? tx('运行中') : tx('未开启'));
        const statusCls = isLocked ? 'is-locked' : (isOpen ? 'is-on' : '');
        const toggleLabel = isOpen ? tx('关闭') : tx('开启');
        const pinLabel = isTop ? tx('窗口置顶') : tx('贴近桌面');
        const unlockBtnHtml = isLocked
            ? `<button type="button" class="dw-chip-btn dw-chip-warn" data-dw-action="unlock" data-dw-kind="${esc(d.kind)}">${esc(tx('解除穿透锁定'))}</button>`
            : '';
        return `
            <div class="dw-card ${isOpen ? 'is-active' : ''}" data-dw-kind="${esc(d.kind)}">
                ${previewArtworkHtml(d.kind)}
                <div class="dw-card-main">
                    <div class="dw-card-head">
                        <div class="dw-card-title">${esc(tx(d.name))}</div>
                        <span class="dw-status-pill ${statusCls}">${esc(statusText)}</span>
                    </div>
                    <div class="dw-card-desc">${esc(tx(d.desc))}</div>
                    <div class="dw-card-actions">
                        <button type="button" class="dw-primary-btn ${isOpen ? 'is-open' : ''}" data-dw-action="toggle" data-dw-kind="${esc(d.kind)}">${esc(toggleLabel)}</button>
                        <button type="button" class="dw-chip-btn ${isTop ? 'is-on' : ''}" data-dw-action="pin" data-dw-kind="${esc(d.kind)}">${esc(pinLabel)}</button>
                        ${unlockBtnHtml}
                    </div>
                </div>
            </div>
        `;
    }).join('');

    const closeAllBtn = overlay.querySelector('#dwCloseAllBtn');
    if (closeAllBtn) closeAllBtn.disabled = activeCount === 0;

    const autoCheck = overlay.querySelector('#dwAutoStartCheck');
    if (autoCheck) autoCheck.checked = Boolean(cfg.autoStart);

    body.innerHTML = `<div class="dw-grid">${cardsHtml}</div>`;
    try { applyLanguageToUiRoots(`#${OVERLAY_ID}`); } catch (e) { logCatch(TAG, e); }
}

function ensureOverlay() {
    let overlay = document.getElementById(OVERLAY_ID);
    if (overlay) return overlay;

    overlay = document.createElement('div');
    overlay.id = OVERLAY_ID;
    overlay.className = 'search-overlay dw-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', tx('桌面小组件'));
    overlay.innerHTML = `
        <div class="search-modal dw-modal">
            <div class="search-modal-header dw-header">
                <div class="dw-head-text">
                    <div class="favorites-title dw-title">${esc(tx('桌面小组件'))}</div>
                    <div class="dw-subtitle">${esc(tx('独立悬浮窗口 · 关闭即销毁零占用 · 自动同步当前外观模组'))}</div>
                </div>
                <div class="dw-head-actions">
                    <button type="button" class="dw-ghost-btn" id="dwResetPosBtn">${esc(tx('重置位置'))}</button>
                    <button type="button" class="dw-ghost-btn" id="dwCloseAllBtn">${esc(tx('全部关闭'))}</button>
                    <button type="button" class="search-close" id="dwCloseModalBtn" aria-label="${esc(tx('关闭'))}">
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                            <line x1="18" y1="6" x2="6" y2="18"></line>
                            <line x1="6" y1="6" x2="18" y2="18"></line>
                        </svg>
                    </button>
                </div>
            </div>
            <div class="dw-body" id="dwModalBody"></div>
            <div class="dw-footer">
                <label class="dw-autostart">
                    <input type="checkbox" id="dwAutoStartCheck">
                    <span>${esc(tx('启动 Aria 时自动恢复已开启的小组件'))}</span>
                </label>
                <div class="dw-tip">${esc(tx('按住组件空白处拖动 · 双击封面唤回主窗口 · 悬停右上角可置顶或锁定穿透'))}</div>
            </div>
        </div>
    `;

    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) {
            closeDesktopWidgets();
            return;
        }
        const btn = e.target && e.target.closest ? e.target.closest('[data-dw-action]') : null;
        if (!btn) return;
        const action = btn.getAttribute('data-dw-action');
        const kind = btn.getAttribute('data-dw-kind');
        if (!kind) return;
        if (action === 'wallpaper') toggleWallpaperMode();
        else if (action === 'toggle') toggleDesktopWidget(kind);
        else if (action === 'pin') setWidgetAlwaysOnTop(kind, !(cfg[kind]?.alwaysOnTop !== false));
        else if (action === 'unlock') unlockWidgetClickThrough(kind);
    });

    overlay.querySelector('#dwCloseModalBtn')?.addEventListener('click', closeDesktopWidgets);
    overlay.querySelector('#dwResetPosBtn')?.addEventListener('click', () => { resetAllWidgetPositions(); });
    overlay.querySelector('#dwCloseAllBtn')?.addEventListener('click', () => { closeAllWidgets(); });
    overlay.querySelector('#dwAutoStartCheck')?.addEventListener('change', (e) => {
        cfg.autoStart = Boolean(e.target && e.target.checked);
        saveConfig();
    });

    document.body.appendChild(overlay);
    return overlay;
}

function renderModalIfOpen() {
    const overlay = document.getElementById(OVERLAY_ID);
    if (overlay && overlay.classList.contains('visible')) {
        renderModalContent(overlay);
    }
}

export function openDesktopWidgets() {
    const overlay = ensureOverlay();
    const invoke = getInvoke();
    if (invoke) {
        invoke('desktop_wallpaper_status').then((active) => {
            wallpaperActive = Boolean(active);
            document.body.classList.toggle('aria-wallpaper-mode', wallpaperActive);
            renderModalIfOpen();
        }).catch((e) => logCatch(TAG, e));
    }
    renderModalContent(overlay);
    overlay.classList.add('visible');
}

export function closeDesktopWidgets() {
    const overlay = document.getElementById(OVERLAY_ID);
    if (overlay) overlay.classList.remove('visible');
}

/* ==================== 事件绑定与启动恢复 ==================== */
function bindEntry() {
    const btn = document.getElementById('desktopWidgetsBtn');
    if (btn && !btn.dataset.dwBound) {
        btn.dataset.dwBound = '1';
        btn.addEventListener('click', () => openDesktopWidgets());
    }
    refreshToolbarBtn();
}

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        const overlay = document.getElementById(OVERLAY_ID);
        if (overlay && overlay.classList.contains('visible')) {
            e.stopPropagation();
            closeDesktopWidgets();
        }
    }
});

window.addEventListener('aria:languagechange', () => {
    refreshToolbarBtn();
    renderModalIfOpen();
});

/* 播放事件即时触发快照推送（走 dualDeck 常驻监听，跨 Automix/WASAPI 切轨自动搬运） */
for (const evName of ['play', 'pause', 'loadedmetadata', 'seeked']) {
    registerAudioListener(evName, () => {
        if (openKinds.size > 0) pushSnapshot(false);
    });
}

window.addEventListener('aria:wallpaper-change', (ev) => {
    const active = Boolean(ev && ev.detail && ev.detail.active);
    _applyWallpaperUiState(active);
    renderModalIfOpen();
});

/* 挂载到 Aria 命名空间供命令面板/外部模块调用 */
Aria.openDesktopWidgets = openDesktopWidgets;
Aria.closeDesktopWidgets = closeDesktopWidgets;
Aria.toggleDesktopWidget = toggleDesktopWidget;
Aria.toggleWallpaperMode = toggleWallpaperMode;

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindEntry);
} else {
    bindEntry();
}

/* 启动时自动恢复用户上次开启的小组件（延迟 1.6s，不拖慢冷启动首屏） */
setTimeout(() => {
    if (!cfg.autoStart) return;
    if (!getInvoke()) return; /* 浏览器模式不自动弹多个弹窗，避免被拦截 */
    for (const d of WIDGET_DEFS) {
        if (cfg[d.kind] && cfg[d.kind].enabled) {
            openDesktopWidget(d.kind);
        }
    }
}, 1600);
