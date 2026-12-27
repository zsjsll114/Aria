/* ============================================================
 * 287-bg-throttle.js — 后台/失焦自动省电降载接线层
 *
 * 游戏等全屏/无边框窗口遮挡 Aria 时（!document.hasFocus()），浏览器不会自动
 * 触发 document.hidden，所以所有重 GPU/CPU 渲染目标统一挂进 TIER_IDLE，
 * 失去焦点 500ms 或最小化后全部立即休眠，仅保留音频播放与轻量 10Hz 桌面歌词同步。
 * ============================================================ */
import { audio } from './20-lyrics-render.js';
import { getActiveAudio } from '../core/dualDeck.js';
import { startLyricsLoop, stopLyricsLoop, syncForegroundLyricsNow } from './70-audio-engine.js';
import { isLyricsFxLoopRunning, snapLyricsWaveOnResume, startLyricsFxLoop, stopLyricsFxLoop } from './57-wordcloud-camera.js';
import { isMobileLyricProgressRunning, startMobileLyricProgress, stopMobileLyricProgress } from './60-mobile-dual-page.js';
import { isMvUpscaleRunning, startMvUpscale, stopMvUpscale } from './103-mv-upscale.js';
import { isEnergyMotionRunning, pauseEnergyMotion, resumeEnergyMotion } from './306-energy-motion.js';
import { probeInfo, startHeartbeat, stopHeartbeat } from '../core/frameProbe.js';
import { logCatch, logInfo } from '../services/log.js';
import {
    TIER_HIDDEN,
    TIER_IDLE,
    backgroundThrottleSnapshot,
    installBackgroundThrottle,
    onBackgroundThrottleChange,
    registerThrottleTarget,
    setNativeWindowOccluded,
    syncBackgroundThrottle,
} from '../core/backgroundThrottle.js';

function g(key) {
    return (typeof globalThis !== 'undefined' && globalThis[key]) || null;
}

function desktopLyricsOn() {
    try {
        return typeof localStorage !== 'undefined' && localStorage.getItem('aria_dtk_enabled') === '1';
    } catch (e) {
        logCatch('bgThrottle', e);
        return false;
    }
}

/* ---- 1. 主歌词循环（仅真正最小化/后台不可见 TIER_HIDDEN 暂停；失焦但窗口可见不冻结歌词） ---- */
registerThrottleTarget({
    id: 'lyricsLoop',
    tier: TIER_HIDDEN,
    get: () => null,
    isBusy: () => (typeof globalThis !== 'undefined' && globalThis.isLyricsLoopRunning) === true,
    pause: () => stopLyricsLoop(),
    resume: () => { if (audio && !audio.paused) startLyricsLoop(); },
    skipWhen: () => desktopLyricsOn(),
});

/* ---- 2. 诗镜（Sonnet Pixi WebGL + rAF） ---- */
registerThrottleTarget({
    id: 'sonnetEngine',
    tier: TIER_HIDDEN,
    get: () => g('__sonnetCtrl'),
    isBusy: ctrl => !!(ctrl && ctrl.isRunning()),
    pause: ctrl => ctrl.pause(),
    resume: ctrl => ctrl.resume(),
});

/* ---- 3. 凝彩（Tempera Pixi WebGL + rAF） ---- */
registerThrottleTarget({
    id: 'temperaRuntime',
    tier: TIER_HIDDEN,
    get: () => g('__temperaCtrl'),
    isBusy: ctrl => !!(ctrl && ctrl.isRunning()),
    pause: ctrl => ctrl.pause(),
    resume: ctrl => ctrl.resume(),
});

/* ---- 4. VisualizerManager 当前实例（琉璃龛 WebGL2 / 棱镜 / 画册 / 穿行 / 镜幕 / 活字 / 字面） ---- */
registerThrottleTarget({
    id: 'activeVisualizer',
    tier: TIER_HIDDEN,
    get: () => {
        const mgr = g('mainVisManager');
        return (mgr && mgr.activeInstance) || null;
    },
    isBusy: inst => !!inst && inst.isRunning === true,
    pause: inst => inst.stop(),
    resume: inst => inst.start(),
});

/* ---- 5. 外观设置预览引擎 ---- */
registerThrottleTarget({
    id: 'appearancePreview',
    tier: TIER_IDLE,
    get: () => g('previewEngineInstance'),
    isBusy: inst => !!inst && inst.isPlaying === true,
    pause: inst => inst.pause(),
    resume: inst => inst.start(),
    /* 工作区（视觉工坊 / 设置）在前台盖住舞台时，_stageOccluded 会每 3s 触发 reassert 并把预览误杀暂停；
       仅在整窗真正不可见（最小化、失焦或被他窗/游戏遮挡）时才暂停预览。 */
    skipWhen: () => {
        if (typeof document === 'undefined') return false;
        if (document.hidden === true) return false;
        if (typeof document.hasFocus === 'function' && document.hasFocus() === false) return false;
        const root = document.documentElement;
        if (root && root.classList && root.classList.contains('is-window-hidden')) return false;
        const studio = document.getElementById('ariaStudioOverlay');
        if (studio && studio.classList.contains('visible')) return true;
        const settings = document.getElementById('settingsOverlay');
        if (settings && settings.classList.contains('visible')) return true;
        return false;
    },
});

/* ---- 6. 音频能量动态呼吸（每帧 FFT + CSS 变量变更） ---- */
registerThrottleTarget({
    id: 'energyMotion',
    tier: TIER_IDLE,
    get: () => null,
    isBusy: () => isEnergyMotionRunning(),
    pause: () => pauseEnergyMotion(),
    resume: () => resumeEnergyMotion(),
});

/* ---- 7. MV 画质增强 WebGL2 多 pass 着色器 ---- */
registerThrottleTarget({
    id: 'mvUpscale',
    tier: TIER_HIDDEN,
    get: () => null,
    isBusy: () => isMvUpscaleRunning(),
    pause: () => stopMvUpscale(),
    resume: () => {
        if (typeof document !== 'undefined' && document.body && document.body.classList.contains('mv-bg-on')) {
            startMvUpscale();
        }
    },
});

/* ---- 8. MV 背景视频解码（后台隐藏暂停硬解，回前台按音频进度对齐续播） ---- */
registerThrottleTarget({
    id: 'mvBgVideo',
    tier: TIER_HIDDEN,
    get: () => (typeof document !== 'undefined' ? document.getElementById('mvBgVideo') : null),
    isBusy: v => !!(v && v.src && !v.paused),
    pause: v => { try { v.pause(); } catch (e) { logCatch('bgThrottle', e); } },
    resume: v => {
        if (!v || !v.src) return;
        if (typeof document !== 'undefined' && document.body && !document.body.classList.contains('mv-bg-on')) return;
        const activeAudio = (typeof getActiveAudio === 'function' ? getActiveAudio() : null) || audio;
        if (activeAudio && activeAudio.paused) return;
        try {
            if (activeAudio && Number.isFinite(activeAudio.currentTime) && Math.abs((v.currentTime || 0) - activeAudio.currentTime) > 0.6) {
                v.currentTime = activeAudio.currentTime;
            }
            const p = v.play();
            if (p && typeof p.catch === 'function') p.catch(e => logCatch('bgThrottle', e));
        } catch (e) { logCatch('bgThrottle', e); }
    },
});

/* ---- 9. 默认/歌词模式弹簧与纵波常驻 rAF ---- */
registerThrottleTarget({
    id: 'lyricsFxLoop',
    tier: TIER_HIDDEN,
    get: () => null,
    isBusy: () => isLyricsFxLoopRunning(),
    pause: () => stopLyricsFxLoop(),
    resume: () => startLyricsFxLoop(),
});

/* ---- 10. 窄屏双页逐字进度 rAF ---- */
registerThrottleTarget({
    id: 'mobileLyricProgress',
    tier: TIER_HIDDEN,
    get: () => null,
    isBusy: () => isMobileLyricProgressRunning(),
    pause: () => stopMobileLyricProgress(),
    resume: () => startMobileLyricProgress(),
});

/* ---- 11. 全局帧时采样心跳 rAF ---- */
registerThrottleTarget({
    id: 'frameProbeHeartbeat',
    tier: TIER_IDLE,
    get: () => null,
    isBusy: () => !!probeInfo().heartbeatOn,
    pause: () => stopHeartbeat(),
    resume: () => startHeartbeat(),
});

/* ---- 12. PV 动态分镜主循环 & 丝绸背景 Canvas（此前漏登导致后台满帧绘制） ---- */
registerThrottleTarget({
    id: 'pvEngine',
    tier: TIER_HIDDEN,
    get: () => g('pvEngineInstance'),
    isBusy: inst => !!inst && inst.isRunning === true,
    pause: inst => inst.stop(),
    resume: inst => inst.start(),
});

registerThrottleTarget({
    id: 'pvSilkBackground',
    tier: TIER_IDLE,
    get: () => {
        const pv = g('pvEngineInstance');
        return (pv && pv.background) || null;
    },
    isBusy: bg => !!(bg && typeof bg.isSilkRunning === 'function' && bg.isSilkRunning()),
    pause: bg => bg.pause(),
    resume: bg => bg.resume(),
});

const IS_WALLPAPER_MIRROR = typeof window !== 'undefined' && /[?&]wallpaper=1(?:&|$)/.test(window.location.search || '');

if (!IS_WALLPAPER_MIRROR) {
    installBackgroundThrottle({
        env: {
            window: typeof window !== 'undefined' ? window : null,
            document: typeof document !== 'undefined' ? document : null,
        },
        silent: true,
    });
} else {
    /* 壁纸镜像窗常驻桌面图标后方、永不获得焦点：
       不挂 window blur/focus 节流（避免失焦即冻结），仅在全屏游戏盖住整屏时由 253 触发休眠。 */
    installBackgroundThrottle({
        env: { window: null, document: typeof document !== 'undefined' ? document : null },
        silent: true,
    });
}

/* ★ Tauri Win32 真遮挡 / 全屏游戏桥接：
   无边框游戏或最大化窗口盖住 Aria 时，Rust 侧推送 aria:window-occlusion，
   前端直接升级 TIER_HIDDEN 零 GPU 休眠；切回前台时零延迟唤醒。 */
let _nativeOccDebounceTimer = 0;
function applyNativeOcclusionPayload(payload) {
    if (!payload || typeof payload !== 'object') return;
    /* 壁纸镜像窗不受主窗被遮挡/最小化影响，仅在全屏游戏真正盖满桌面时休眠 */
    if (IS_WALLPAPER_MIRROR) {
        const fsGame = Boolean(payload.fullscreenGame);
        setNativeWindowOccluded(fsGame, fsGame);
        return;
    }
    const occ = Boolean(payload.occluded);
    const fsGame = Boolean(payload.fullscreenGame);
    const minimized = Boolean(payload.minimized);
    if (_nativeOccDebounceTimer) {
        clearTimeout(_nativeOccDebounceTimer);
        _nativeOccDebounceTimer = 0;
    }
    if (!occ) {
        /* 回到前台瞬间零延迟恢复 */
        setNativeWindowOccluded(false, false);
        return;
    }
    if (minimized || fsGame) {
        setNativeWindowOccluded(true, fsGame);
        return;
    }
    /* 普通窗口遮挡给 300ms 轻防抖，避免 Alt+Tab 瞬切闪烁 */
    _nativeOccDebounceTimer = setTimeout(() => {
        _nativeOccDebounceTimer = 0;
        setNativeWindowOccluded(true, fsGame);
    }, 300);
}

export function syncGameAutoHideOverlays() {
    try {
        const TA = typeof window !== 'undefined' ? window.__TAURI__ : null;
        const invoke = TA && TA.core && typeof TA.core.invoke === 'function' ? TA.core.invoke.bind(TA.core) : null;
        if (!invoke) return;
        const s = g('appSettings');
        const enabled = Boolean(s && s.interface && s.interface.gameAutoHideOverlays);
        invoke('set_game_auto_hide_overlays', { enabled }).catch(e => logCatch('bgThrottle', e));
    } catch (e) {
        logCatch('bgThrottle', e);
    }
}

export function refreshBackgroundThrottlePrefs() {
    syncGameAutoHideOverlays();
    syncBackgroundThrottle('prefs-updated');
}

(function bindTauriOcclusionBridge() {
    if (typeof window === 'undefined') return;
    let tries = 0;
    function tryAttach() {
        const TA = window.__TAURI__;
        const listen = TA && TA.event && typeof TA.event.listen === 'function' ? TA.event.listen.bind(TA.event) : null;
        const invoke = TA && TA.core && typeof TA.core.invoke === 'function' ? TA.core.invoke.bind(TA.core) : null;
        if (!listen && !invoke) {
            if (++tries < 40) setTimeout(tryAttach, 150);
            return;
        }
        if (listen) {
            listen('aria:window-occlusion', (ev) => {
                applyNativeOcclusionPayload(ev && ev.payload);
            }).catch(e => logCatch('bgThrottle', e));
        }
        if (invoke) {
            syncGameAutoHideOverlays();
            invoke('get_window_occlusion_state')
                .then(applyNativeOcclusionPayload)
                .catch(e => logCatch('bgThrottle', e));
        }
    }
    tryAttach();
})();

/* 后台/失焦时冻结舞台无限 CSS 动画并撤掉高开销合成器层提升（will-change） */
function injectThrottleStyle() {
    if (typeof document === 'undefined' || document.getElementById('bg-throttle-style')) return;
    const css = [
        'html#ariaRoot.is-bg-throttled .blur-background,',
        'html#ariaRoot.is-bg-throttled .pv-fluid-img,',
        'html#ariaRoot.is-bg-throttled .pv-fluid-blob,',
        'html#ariaRoot.is-bg-throttled .tunnel-bg-streaks,',
        'html#ariaRoot.is-bg-throttled .visualizer-stage *,',
        'html#ariaRoot.is-bg-throttled .vinyl-disc,',
        'html#ariaRoot.is-bg-throttled .vinyl-tonearm,',
        'html#ariaRoot.is-bg-throttled .fc-beam,',
        'html#ariaRoot.is-bg-throttled .fc-shutter,',
        'html#ariaRoot.is-bg-throttled .ai-breathing,',
        'html#ariaRoot.is-bg-throttled .ai-glitch,',
        'html#ariaRoot.is-bg-throttled .ai-floating,',
        'html#ariaRoot.is-bg-throttled .preview-blur-bg {',
        '    animation-play-state: paused !important;',
        '    will-change: auto !important;',
        '}',
        '/* 仅在整个窗口真正隐藏/被游戏遮挡（is-window-hidden）时才全局暂停 CSS 动画，',
        '   绝不能挂在 is-bg-hidden 上（否则切到发现/歌单/榜单等工作区页面时会冻死入场动画变空白） */',
        'html#ariaRoot.is-window-hidden *,',
        'html#ariaRoot.is-window-hidden *::before,',
        'html#ariaRoot.is-window-hidden *::after {',
        '    animation-play-state: paused !important;',
        '    will-change: auto !important;',
        '}',
    ].join('\n');
    const node = document.createElement('style');
    node.id = 'bg-throttle-style';
    node.textContent = css;
    (document.head || document.documentElement).appendChild(node);
}

try { injectThrottleStyle(); } catch (e) { logCatch('bgThrottle', e); }

onBackgroundThrottleChange((snap) => {
    try {
        const s = backgroundThrottleSnapshot();
        logInfo('bgThrottle', `档位 ${s.tier || 'normal'} · 已停 ${s.paused.length ? s.paused.join('/') : '无'}`);
        /* ★ 2026-11-19：回到前台时彻底校准歌词行、纵波位置与视觉引擎尺寸/时钟，
           修复切后台再切回来时歌词停滞、纵波飞跃、视觉模式尺寸错乱等异常。 */
        if (snap && !snap.tier) {
            try { snapLyricsWaveOnResume(); } catch (e) { logCatch('bgThrottle', e); }
            try { syncForegroundLyricsNow(); } catch (e) { logCatch('bgThrottle', e); }
        }
    } catch (e) { logCatch('bgThrottle', e); }
});
