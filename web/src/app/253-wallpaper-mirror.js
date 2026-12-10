/* ============================================================
 * 253-wallpaper-mirror.js — 动态桌面壁纸纯舞台实时镜像总线
 *
 * 架构：
 *   - 主窗口（正常 Aria）保留完整交互与音频播放，当动态壁纸开启时通过
 *     BroadcastChannel('aria_wallpaper_mirror') + localStorage 兜底实时推送
 *     歌曲、歌词、封面、当前视觉模式（17 种歌词/视觉引擎）与高精度播放时钟；
 *   - 壁纸窗口（index.html?wallpaper=1）彻底静音且隐藏全部控件栏/GUI，
 *     清除 aria-hub-open / stageOccluded / blur-background.paused，
 *     复用 70-audio-engine 的虚拟时钟（__npDisplay / __npClock）以 60fps
 *     实时驱动 Aria 真实的歌词与视觉舞台，零重音、零边框、打全屏游戏自动休眠。
 * ============================================================ */
import Aria from './000-aria-ns.js';
import { audio, renderLyrics } from './20-lyrics-render.js';
import { startLyricsLoop, stopLyricsLoop } from './70-audio-engine.js';
import { setBlurBackground, setCoverImage } from './100-cover-background.js';
import { applyAllSettings, applyBackgroundSettings, applyModeSettings } from './190-settings-fontsize.js';
import { SETTINGS_STORAGE_KEY } from '../config/constants.js';
import { getBlurBgLayers } from '../infrastructure/dom.js';
import { state } from '../infrastructure/state.js';
import { registerAudioListener } from '../core/dualDeck.js';
import { setNativeWindowOccluded, setStageOccluded } from '../core/backgroundThrottle.js';
import { logCatch } from '../services/log.js';

const TAG = 'wallpaperMirror';
const CHANNEL_NAME = 'aria_wallpaper_mirror';
const LS_MIRROR = 'aria_wallpaper_mirror_snap_v1';
const IS_MIRROR = typeof window !== 'undefined' && /[?&]wallpaper=1(?:&|$)/.test(window.location.search || '');

let _bc = null;
try {
    if (typeof BroadcastChannel !== 'undefined') _bc = new BroadcastChannel(CHANNEL_NAME);
} catch (e) { logCatch(TAG, e); }

function getGlobal(key) {
    return typeof globalThis !== 'undefined' ? globalThis[key] : undefined;
}

if (IS_MIRROR) {
    /* ==================== 壁纸纯舞台镜像端 ==================== */
    if (typeof document !== 'undefined') {
        document.documentElement.classList.add('is-wallpaper-mirror');
        if (document.body) document.body.classList.add('aria-wallpaper-mode');
        else document.addEventListener('DOMContentLoaded', () => { document.body?.classList.add('aria-wallpaper-mode'); });
    }

    /* 彻底静音壁纸窗口音频，杜绝与主窗口双声道叠音 */
    const silenceAudio = () => {
        try {
            if (audio) {
                audio.muted = true;
                audio.volume = 0;
                if (!audio.paused) audio.pause();
            }
        } catch (e) { logCatch(TAG, e); }
    };
    silenceAudio();
    registerAudioListener('play', silenceAudio);

    const wpClock = {
        active: true,
        seek: 0,
        seekAt: typeof performance !== 'undefined' ? performance.now() : Date.now(),
        slew: 0,
        paused: true,
        rate: 1,
    };

    function readWpClock() {
        if (!wpClock.active) return -1;
        const base = wpClock.seek + (wpClock.slew || 0);
        if (wpClock.paused) return Math.max(0, base);
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        return Math.max(0, base + ((now - wpClock.seekAt) / 1000) * (wpClock.rate || 1));
    }

    Aria.set('__npDisplay', wpClock);
    Aria.set('__npActive', () => true);
    Aria.set('__npClock', readWpClock);

    let _lastTrackSig = '';
    let _lastMode = '';
    let _lastCover = '';
    let _lastSettingsJson = '';
    let _lastLyrics = null;
    let _receivedFirstSync = false;

    function resolveMirrorMode(raw) {
        const s = String(raw || 'lyrics').trim() || 'lyrics';
        /* cover 模式在隐藏左侧控件后留白，自动映射为纯净 lyrics 舞台；其余 16 种视觉模式原样呈现 */
        return s === 'cover' ? 'lyrics' : s;
    }

    function applyMirrorMode(rawMode, playing) {
        const targetMode = resolveMirrorMode(rawMode);
        const switchFn = (typeof Aria !== 'undefined' && typeof Aria.switchViewMode === 'function')
            ? Aria.switchViewMode
            : null;
        if (!targetMode || !switchFn) return false;
        if (targetMode === _lastMode) return false;
        _lastMode = targetMode;
        try { switchFn(targetMode); } catch (e) { logCatch(TAG, e); }
        try { applyModeSettings(targetMode); } catch (e) { logCatch(TAG, e); }
        try { applyBackgroundSettings(); } catch (e) { logCatch(TAG, e); }
        forceStageOnly(playing);
        silenceAudio();
        return true;
    }

    function applyMirrorSettings(settingsJson, rawMode, playing) {
        if (!settingsJson || typeof settingsJson !== 'string' || settingsJson === _lastSettingsJson) return false;
        let parsed;
        try { parsed = JSON.parse(settingsJson); } catch (e) { logCatch(TAG, e); return false; }
        if (!parsed || typeof parsed !== 'object') return false;
        const prevLyricsCfg = state.appSettings && state.appSettings.lyrics ? JSON.stringify(state.appSettings.lyrics) : '';
        _lastSettingsJson = settingsJson;
        state.appSettings = parsed;
        const activeMode = resolveMirrorMode(rawMode || _lastMode || 'lyrics');
        try { applyAllSettings(); } catch (e) { logCatch(TAG, e); }
        try { applyModeSettings(activeMode); } catch (e) { logCatch(TAG, e); }
        try { applyBackgroundSettings(); } catch (e) { logCatch(TAG, e); }
        try {
            const mgr = getGlobal('mainVisManager');
            const ms = parsed.modeSettings && parsed.modeSettings[activeMode];
            if (mgr && mgr.activeInstance && ms && typeof mgr.applySettings === 'function') {
                mgr.applySettings(ms);
            }
        } catch (e) { logCatch(TAG, e); }
        const nextLyricsCfg = parsed.lyrics ? JSON.stringify(parsed.lyrics) : '';
        if (nextLyricsCfg !== prevLyricsCfg && Array.isArray(_lastLyrics) && _lastLyrics.length > 0) {
            try { renderLyrics(_lastLyrics); } catch (e) { logCatch(TAG, e); }
        }
        /* applyAllSettings 会同步 audio.volume，必须立刻重新彻底静音壁纸端 */
        silenceAudio();
        forceStageOnly(playing);
        return true;
    }

    function forceStageOnly(playing) {
        try {
            document.documentElement.classList.add('is-wallpaper-mirror');
            document.body?.classList.add('aria-wallpaper-mode');
            /* 清除工作区 Hub 遮挡标记，确保 70-audio-engine 全帧驱动歌词与全部视觉引擎 */
            if (document.body && document.body.classList.contains('aria-hub-open')) {
                document.body.classList.remove('aria-hub-open');
            }
            setStageOccluded(false);
            if (Aria.workspace && typeof Aria.workspace.goStage === 'function') {
                Aria.workspace.goStage();
            }
            /* 同步动态背景呼吸动画启停（壁纸音频静音暂停，不能让 .blur-background 永久带 .paused） */
            if (typeof playing === 'boolean') {
                state.isPlaying = playing;
                getBlurBgLayers().forEach((l) => l.classList.toggle('paused', !playing));
            }
        } catch (e) { logCatch(TAG, e); }
    }

    function applyMirrorPacket(msg) {
        if (!msg || typeof msg !== 'object') return;
        _receivedFirstSync = true;
        const playing = Boolean(msg.playing);
        forceStageOnly(playing);
        silenceAudio();

        /* 1. 同步虚拟播放时钟 */
        const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const transitSec = msg.sentAt ? Math.max(0, Math.min(0.6, (Date.now() - msg.sentAt) / 1000)) : 0;
        const rate = (Number.isFinite(msg.playbackRate) && msg.playbackRate > 0) ? msg.playbackRate : 1;
        const reported = Math.max(0, (Number(msg.currentTime) || 0) + (playing ? transitSec * rate : 0));

        const predicted = readWpClock();
        const drift = Math.abs(reported - predicted);
        if (wpClock.paused !== !playing || drift > 0.25 || msg.forceClock) {
            wpClock.seek = reported;
            wpClock.seekAt = nowPerf;
            wpClock.slew = 0;
        } else if (drift > 0.04) {
            wpClock.seek = reported;
            wpClock.seekAt = nowPerf;
            wpClock.slew = 0;
        }
        wpClock.paused = !playing;
        wpClock.rate = rate;
        state.currentTime = reported * 1000;

        /* 2. 同步主题色 */
        if (msg.accent && typeof document !== 'undefined') {
            document.documentElement.style.setProperty('--aria-accent', String(msg.accent));
            if (msg.accentRgb) document.documentElement.style.setProperty('--aria-accent-rgb', String(msg.accentRgb));
        }

        /* 3. 同步封面与动态模糊背景 */
        if (msg.cover && msg.cover !== _lastCover) {
            _lastCover = msg.cover;
            try { setCoverImage(msg.cover); } catch (e) { logCatch(TAG, e); }
            try { setBlurBackground(msg.cover); } catch (e) { logCatch(TAG, e); }
        }

        /* 4. 同步歌名/歌词/情感词 */
        let lyricsUpdated = false;
        if (msg.trackSig && msg.trackSig !== _lastTrackSig && Array.isArray(msg.lyrics)) {
            _lastTrackSig = msg.trackSig;
            _lastLyrics = msg.lyrics;
            state.aiEmotionWords = Array.isArray(msg.aiEmotionWords) ? msg.aiEmotionWords : [];
            if (msg.songData && typeof msg.songData === 'object') {
                state.currentSongData = msg.songData;
            }
            if (typeof msg.lyricOffset === 'number' && Number.isFinite(msg.lyricOffset)) {
                state.lyricOffset = msg.lyricOffset;
            }
            state.activeLineIndex = -1;
            lyricsUpdated = true;
            try { renderLyrics(msg.lyrics); } catch (e) { logCatch(TAG, e); }
        }

        /* 5. 同步视觉模式（使用真实注册的 Aria.switchViewMode） */
        const rawMode = String(msg.viewMode || 'lyrics');
        const modeChanged = applyMirrorMode(rawMode, playing);

        /* 6. 同步完整外观与视觉工坊模式参数（字号/字体/背景模糊/亮度/摇摆/色板/逐模式参数实时跟随） */
        if (typeof msg.settingsJson === 'string' && msg.settingsJson) {
            applyMirrorSettings(msg.settingsJson, rawMode, playing);
        } else if (lyricsUpdated && !modeChanged && _lastMode) {
            try { applyModeSettings(_lastMode); } catch (e) { logCatch(TAG, e); }
        }

        /* 6. 驱动或暂停 60fps 舞台渲染循环（确保孤儿 isLyricsLoopRunning=true 且无 rAF 时也能拉起） */
        if (playing) {
            if (!state.lyricsRafId) {
                try { stopLyricsLoop(); } catch (e) { logCatch(TAG, e); }
            }
            try { startLyricsLoop(); } catch (e) { logCatch(TAG, e); }
        } else {
            try { stopLyricsLoop(); } catch (e) { logCatch(TAG, e); }
        }
    }

    if (_bc) {
        _bc.onmessage = (ev) => {
            if (ev && ev.data && ev.data.type === 'wp-sync') {
                applyMirrorPacket(ev.data);
            }
        };
    }

    /* localStorage 兜底：同步舞台快照、设置落盘与模式切换（零延迟响应主窗设置调整） */
    if (typeof window !== 'undefined') {
        window.addEventListener('storage', (e) => {
            if (e.key === LS_MIRROR && e.newValue) {
                try { applyMirrorPacket(JSON.parse(e.newValue)); } catch (err) { logCatch(TAG, err); }
            } else if (e.key === SETTINGS_STORAGE_KEY && e.newValue) {
                applyMirrorSettings(e.newValue, _lastMode || 'lyrics', !wpClock.paused);
            } else if (e.key === 'player_view_mode' && e.newValue) {
                applyMirrorMode(e.newValue, !wpClock.paused);
            }
        });
    }

    /* 启动握手：持续向主窗口索取首帧全量舞台状态直到收到同步，同时先读本地缓存快照立即渲染 */
    const sendHello = () => {
        forceStageOnly(!wpClock.paused);
        silenceAudio();
        if (_bc) {
            try { _bc.postMessage({ type: 'wp-hello', at: Date.now() }); } catch (e) { logCatch(TAG, e); }
        }
    };
    const tryBootstrapFromStorage = () => {
        try {
            const raw = localStorage.getItem(LS_MIRROR);
            if (raw) applyMirrorPacket(JSON.parse(raw));
        } catch (e) { logCatch(TAG, e); }
    };

    setTimeout(() => { tryBootstrapFromStorage(); sendHello(); }, 250);
    const _helloLoop = setInterval(() => {
        forceStageOnly(!wpClock.paused);
        if (_receivedFirstSync) {
            clearInterval(_helloLoop);
            return;
        }
        sendHello();
    }, 900);

    /* 监听 Rust 全屏游戏遮挡事件：仅打全屏游戏时壁纸舞台自动 0% GPU 休眠 */
    (function bindMirrorGameThrottle() {
        let tries = 0;
        function attach() {
            const TA = window.__TAURI__;
            const listen = TA && TA.event && typeof TA.event.listen === 'function' ? TA.event.listen.bind(TA.event) : null;
            if (!listen) {
                if (++tries < 30) setTimeout(attach, 200);
                return;
            }
            listen('aria:window-occlusion', (ev) => {
                const p = ev && ev.payload;
                const fsGame = Boolean(p && p.fullscreenGame);
                setNativeWindowOccluded(fsGame, fsGame);
            }).catch((e) => logCatch(TAG, e));
        }
        attach();
    })();
} else {
    /* ==================== 主窗口广播端 ==================== */
    let _mirrorActive = false;
    let _syncTimer = 0;
    let _lastSentTrackSig = '';
    let _lastSentSettingsJson = '';
    let _lastLsAt = 0;

    function readMainCover() {
        const pl = Array.isArray(state.playlist) ? state.playlist : (Array.isArray(getGlobal('playlist')) ? getGlobal('playlist') : []);
        const idx = typeof state.currentTrackIndex === 'number' ? state.currentTrackIndex : (Number(getGlobal('currentTrackIndex')) || 0);
        const tr = pl[idx] || {};
        let cover = String(tr.cover || tr.pic || tr.coverUrl || '').trim();
        if (!cover) {
            const cEl = typeof document !== 'undefined' ? document.getElementById('albumCover') : null;
            if (cEl && cEl.getAttribute('src')) cover = cEl.getAttribute('src').trim();
        }
        if (cover && cover.startsWith('/') && typeof window !== 'undefined') {
            cover = `${window.location.origin}${cover}`;
        }
        return { tr, cover };
    }

    function broadcastStageState(forceFull = false) {
        if (!_mirrorActive) return;
        try {
            const { tr, cover } = readMainCover();
            const lyr = Array.isArray(state.lyrics) ? state.lyrics : (Array.isArray(getGlobal('lyrics')) ? getGlobal('lyrics') : []);
            const viewMode = String(
                (typeof Aria !== 'undefined' && typeof Aria.getCurrentViewMode === 'function' ? Aria.getCurrentViewMode() : '')
                || getGlobal('currentViewMode')
                || 'lyrics'
            );
            const title = String(tr.title || tr.name || '').trim();
            const artist = String(tr.artist || tr.singer || '').trim();
            const trackSig = `${title}|${artist}|${lyr.length}|${lyr[0]?.original || lyr[0]?.text || ''}|${cover}`;
            const needFull = forceFull || trackSig !== _lastSentTrackSig;
            let settingsJson = '';
            try {
                const curCfg = state.appSettings || getGlobal('appSettings');
                if (curCfg && typeof curCfg === 'object') settingsJson = JSON.stringify(curCfg);
            } catch (e) { logCatch(TAG, e); }
            const settingsChanged = Boolean(settingsJson && (forceFull || settingsJson !== _lastSentSettingsJson));

            const curSec = (audio && Number.isFinite(audio.currentTime))
                ? audio.currentTime
                : ((Number(state.currentTime) || 0) / 1000);
            const playing = Boolean(audio && !audio.paused && !state.isBuffering && !getGlobal('isBuffering'));
            const playbackRate = (audio && Number.isFinite(audio.playbackRate) && audio.playbackRate > 0) ? audio.playbackRate : 1;

            const root = typeof document !== 'undefined' ? document.documentElement : null;
            const cs = root ? getComputedStyle(root) : null;
            const accent = (root && root.style.getPropertyValue('--aria-accent').trim())
                || (cs && cs.getPropertyValue('--aria-accent').trim()) || '';
            const accentRgb = (root && root.style.getPropertyValue('--aria-accent-rgb').trim())
                || (cs && cs.getPropertyValue('--aria-accent-rgb').trim()) || '';

            const packet = {
                type: 'wp-sync',
                sentAt: Date.now(),
                playing,
                currentTime: curSec,
                playbackRate,
                viewMode,
                cover,
                accent,
                accentRgb,
                trackSig,
                forceClock: forceFull,
            };

            if (needFull) {
                _lastSentTrackSig = trackSig;
                packet.lyrics = lyr;
                packet.aiEmotionWords = Array.isArray(state.aiEmotionWords) ? state.aiEmotionWords : [];
                packet.lyricOffset = Number(getGlobal('lyricOffset')) || 0;
                packet.songData = { title, artist, cover };
            }
            if (settingsChanged) {
                _lastSentSettingsJson = settingsJson;
                packet.settingsJson = settingsJson;
            }
            if (_bc) _bc.postMessage(packet);
            /* 全量变更或每 2s 同步落盘一份轻量快照供冷启动兜底 */
            const now = Date.now();
            if (needFull || settingsChanged || now - _lastLsAt >= 2000) {
                _lastLsAt = now;
                try {
                    const lsPkt = Object.assign({}, packet, {
                        lyrics: lyr,
                        aiEmotionWords: Array.isArray(state.aiEmotionWords) ? state.aiEmotionWords : [],
                        lyricOffset: Number(getGlobal('lyricOffset')) || 0,
                        songData: { title, artist, cover },
                        settingsJson: settingsJson || _lastSentSettingsJson || '',
                    });
                    localStorage.setItem(LS_MIRROR, JSON.stringify(lsPkt));
                } catch (e) { logCatch(TAG, e); }
            }
        } catch (e) {
            logCatch(TAG, e);
        }
    }

    function setMirrorActive(on) {
        const next = Boolean(on);
        _mirrorActive = next;
        if (next && !_syncTimer) {
            _lastSentTrackSig = '';
            _lastSentSettingsJson = '';
            broadcastStageState(true);
            _syncTimer = setInterval(() => broadcastStageState(false), 200);
        } else if (!next && _syncTimer) {
            clearInterval(_syncTimer);
            _syncTimer = 0;
        }
    }

    if (_bc) {
        _bc.onmessage = (ev) => {
            if (ev && ev.data && ev.data.type === 'wp-hello') {
                setMirrorActive(true);
                broadcastStageState(true);
            }
        };
    }

    if (typeof window !== 'undefined') {
        window.addEventListener('aria:wallpaper-change', (ev) => {
            const active = Boolean(ev && ev.detail && ev.detail.active);
            setMirrorActive(active);
        });
        window.addEventListener('aria:viewmode-change', () => {
            if (_mirrorActive) broadcastStageState(false);
        });
    }

    for (const evName of ['play', 'pause', 'seeked', 'loadedmetadata']) {
        registerAudioListener(evName, () => {
            if (_mirrorActive) broadcastStageState(evName === 'seeked' || evName === 'loadedmetadata');
        });
    }
}
