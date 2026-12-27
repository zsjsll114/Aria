/* ============================================================
 * VoxeliumVisualizer.js — 「方庭 · Voxelium」MC 主世界玻璃生态龛歌词模式
 *
 * 核心体验：
 *   1. 四套首批标杆主世界微缩生态龛（按需懒加载，冷启动 0 KB）：
 *      - cottage（暮色木屋：原版 plains_small_house_3.nbt + 烟囱篝火 + 灌溉麦田 + 三花猫）
 *      - mineshaft（深渊矿井：双层矿洞剖面 + 深板岩矿脉 + 3×3 橡木支架 + 铁轨矿车）
 *      - geode（紫晶秘窟：玄武岩/方解石/紫水晶三层晶洞 + 法线晶簇 + 发光浆果 + 悦灵）
 *      - coop（田园鸡舍：闭合围栏 + 云杉坡顶棚 + 干草漏斗 + 活体小鸡与采蜜蜂）
 *   2. 情绪驱动自动选景 + 曲中乐段/情绪动态三段式落龛转场 + 五种动态天气与昼夜氛围；
 *   3. 方块级 4 角平滑 AO + 3D 体素火把/紫晶光照传播 + PCFSoft 软阴影 + 复用箱庭 HDR 后处理；
 *   4. 分栏歌词排版（接入 wordColoring.js AI 情感词 + 底座铜牌曲名联动 + 360° 拖拽把玩）。
 * ============================================================ */
import { VisualizerBase } from './VisualizerBase.js';
import { DioramaLyrics } from './dioramaLyrics.js';
import { VoxeliumEngine } from './voxelium/engine.js';
import { loadBlockAtlases } from './voxelium/atlasLoader.js';
import {
    VOXELIUM_SCENE_META,
    resolveVoxeliumScene,
    voxeliumTrackKey,
    resolveDynamicEmotionScene,
    resolveVoxeliumWeather,
    resolveVoxeliumLighting,
    pickVoxeliumShot,
    buildVoxeliumLyricUnits,
} from './voxelium/sceneResolver.js';
import {
    resolveActiveEmotionWords,
    emotionWordsStamp,
    prepareWordColorMatchers,
    buildWordColorRangesFromMatchers,
    adaptEmotionColorForSurface,
} from './wordColoring.js';
import { mvBackdropAlpha, onMvBackdropChange } from './mvBackdrop.js';
import { esc } from '../../utils/formatters.js';
import { logCatch } from '../../services/log.js';

/** 显式字面量懒加载表（保证冷启动 0 KB 且被 module-reachability 静态追踪） */
const SCENE_LOADERS = {
    cottage: () => import('./voxelium/scenes/cottage.js').then((m) => m.buildCottageScene),
    mineshaft: () => import('./voxelium/scenes/mineshaft.js').then((m) => m.buildMineshaftScene),
    geode: () => import('./voxelium/scenes/geode.js').then((m) => m.buildGeodeScene),
    coop: () => import('./voxelium/scenes/coop.js').then((m) => m.buildCoopScene),
    village: () => import('./voxelium/scenes/village.js').then((m) => m.buildVillageScene),
    forest: () => import('./voxelium/scenes/forest.js').then((m) => m.buildForestScene),
    valley: () => import('./voxelium/scenes/valley.js').then((m) => m.buildValleyScene),
    river: () => import('./voxelium/scenes/river.js').then((m) => m.buildRiverScene),
    nether_portal: () => import('./voxelium/scenes/nether_portal.js').then((m) => m.buildNetherPortalScene),
    end_portal: () => import('./voxelium/scenes/end_portal.js').then((m) => m.buildEndPortalScene),
    end_island: () => import('./voxelium/scenes/end_island.js').then((m) => m.buildEndIslandScene),
    end_city: () => import('./voxelium/scenes/end_city.js').then((m) => m.buildEndCityScene),
    bastion: () => import('./voxelium/scenes/bastion.js').then((m) => m.buildBastionScene),
    stronghold: () => import('./voxelium/scenes/stronghold.js').then((m) => m.buildStrongholdScene),
    ghost_forest: () => import('./voxelium/scenes/ghost_forest.js').then((m) => m.buildGhostForestScene),
};

function clamp(v, a, b) {
    return Math.min(b, Math.max(a, v));
}

function getLineTiming(line, idx, allLines) {
    const start = line?.start !== undefined ? Number(line.start) : Number(line?.time || 0);
    let end = line?.end !== undefined ? Number(line.end) : NaN;
    if (!Number.isFinite(end) || end <= start) {
        const next = allLines[idx + 1];
        const nextStart = next ? (next.start !== undefined ? Number(next.start) : Number(next.time || 0)) : NaN;
        end = Number.isFinite(nextStart) && nextStart > start ? nextStart : start + (Number(line?.duration) || 4400);
    }
    return { start: Number.isFinite(start) ? start : 0, end: Math.max((Number.isFinite(start) ? start : 0) + 1, end) };
}

function readTrackMeta() {
    const sd = typeof globalThis !== 'undefined' ? globalThis.currentSongData : null;
    return {
        title: String(sd?.title || sd?.song || sd?.name || '').trim(),
        artist: String(sd?.artist || sd?.singer || '').trim(),
    };
}

function detectQualityTier(perfLowFlag) {
    if (perfLowFlag) return 'low';
    if (typeof document !== 'undefined') {
        const root = document.documentElement;
        const body = document.body;
        if (
            (root && root.classList.contains('is-software-renderer'))
            || (body && (body.classList.contains('perf-low') || body.classList.contains('perf-minimal')))
        ) {
            return 'low';
        }
        if (body && body.classList.contains('perf-medium')) return 'medium';
    }
    return 'high';
}

export class VoxeliumVisualizer extends VisualizerBase {
    constructor(container, options = {}) {
        super(container, options);
        this.opts = {
            voxeliumScene: 'auto',
            voxeliumFrame: 'glass',
            voxeliumWeather: 'auto',
            voxeliumLighting: 'auto',
            voxeliumEmotionSwitch: true,
            voxeliumTransition: 'lift',
            voxeliumCamera: 'narrative',
            voxeliumDiegetic: true,
            voxeliumLyricPos: 'top-left',
            showTranslation: true,
            showRomaji: true,
            fontSize: 1.0,
            emotionGlow: 10,
            highlightColor: '',
        };

        this._engine = null;
        this._canvas = null;
        this._badgeEl = null;
        this._badgeLabelEl = null;
        this._badgeWeatherEl = null;
        this._activeEl = null;
        this._transEl = null;
        this._romaEl = null;
        this._lyrics = null;
        this._hintEl = null;

        this._currentSceneId = null;
        this._currentLighting = 'sunset';
        this._currentWeather = 'clear';
        this._lastEmotionSwitchSec = 0;
        this._activeTrackKey = '';
        this._autoSceneId = null;
        this._recentScenes = [];
        this._lastSceneSection = null;
        this._trackInitialMounted = false;
        this._trackSettleTimer = null;
        this._loadGen = 0;
        this._sceneMounted = false;
        this._posterLocked = false;
        this._posterSongOverride = null;
        this._perfLow = false;
        this._destroyed = false;

        this._activeRenderedIdx = -2;
        this._units = [];
        this._unitEls = [];
        this._emoStamp = '';
        this._freqBuf = new Uint8Array(64);
        this._audioBass = 0;
        this._audioMid = 0;
        this._lastPerf = 0;
        this._lastTimeSec = 0;
        this._lastPlaqueKey = '';

        this._ro = null;
        this._unsubMv = null;
        this._occluded = false;
        this._pendingDeferredReload = false;
        this._sceneLoadQueued = false;
        this._sceneLoadAnimate = false;
        this._occObserver = null;
        this._onVisChange = null;
        this._lastRafMs = 0;
        this._dragActive = false;
        this._dragLastX = 0;
        this._dragLastY = 0;
    }

    getModeId() { return 'voxelium'; }

    _isPreview() {
        return Boolean(
            (this.viewContainer && this.viewContainer.closest('.preview-player'))
            || (this.container && this.container.classList && this.container.classList.contains('preview-player'))
        );
    }

    onInit() {
        this.viewContainer.classList.add('vox-stage', `vox-pos-${this.opts.voxeliumLyricPos}`);
        this.viewContainer.innerHTML = `
            <canvas class="vox-canvas" aria-hidden="true"></canvas>
            <div class="vox-vignette" aria-hidden="true"></div>
            <div class="vox-scene-badge">
                <span class="vox-badge-dot"></span>
                <span class="vox-badge-label">方庭 · VOXELIUM</span>
                <span class="vox-badge-weather"></span>
            </div>
            <div class="vox-lyrics-wrap diorama-lyrics">
                <div class="diorama-current" aria-live="polite" aria-atomic="true">
                    <div class="vox-active-line diorama-active"></div>
                    <div class="vox-trans-line diorama-trans"></div>
                    <div class="vox-roma-line diorama-roma"></div>
                </div>
            </div>
            <div class="vox-hint" aria-hidden="true">拖拽旋转微缩生态龛 · 滚轮缩放</div>
        `;

        this._canvas = this.viewContainer.querySelector('.vox-canvas');
        this._badgeEl = this.viewContainer.querySelector('.vox-scene-badge');
        this._badgeLabelEl = this.viewContainer.querySelector('.vox-badge-label');
        this._badgeWeatherEl = this.viewContainer.querySelector('.vox-badge-weather');
        this._lyrics = new DioramaLyrics(this.viewContainer.querySelector('.vox-lyrics-wrap'));
        this._activeEl = this.viewContainer.querySelector('.vox-active-line');
        this._transEl = this.viewContainer.querySelector('.vox-trans-line');
        this._romaEl = this.viewContainer.querySelector('.vox-roma-line');
        this._hintEl = this.viewContainer.querySelector('.vox-hint');

        const isPrev = this._isPreview();
        const w = this.viewContainer.clientWidth || (isPrev ? 480 : 1280);
        const h = this.viewContainer.clientHeight || (isPrev ? 270 : 720);
        const reducedMotion = typeof window !== 'undefined'
            && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

        this._engine = new VoxeliumEngine(this._canvas, {
            isPreview: isPrev,
            qualityTier: detectQualityTier(this._perfLow),
            frameMode: this.opts.voxeliumFrame,
            cameraMode: this.opts.voxeliumCamera,
            transitionStyle: this.opts.voxeliumTransition,
            reducedMotion,
            transparentBg: !isPrev && mvBackdropAlpha() < 0.99,
        });
        this._engine.init(w, h);

        if (!isPrev) {
            this._bindPointerControls();
            this._setupOcclusionGuard();
        }

        if (typeof ResizeObserver !== 'undefined') {
            this._ro = new ResizeObserver(() => {
                if (!this._destroyed && this._engine && this.viewContainer) {
                    this._engine.resize(
                        this.viewContainer.clientWidth || (isPrev ? 480 : 1280),
                        this.viewContainer.clientHeight || (isPrev ? 270 : 720)
                    );
                }
            });
            this._ro.observe(this.viewContainer);
        }

        if (!isPrev) {
            this._unsubMv = onMvBackdropChange(() => {
                if (this._engine) this._engine.setTransparentBg(mvBackdropAlpha() < 0.99);
            });
        }

        this._applyVisualCssVars();
        this._scheduleSceneLoad(false);
    }

    /** 监听后台标签页 / Workspace Hub / 设置面板遮挡：主舞台自动挂起 rAF，避免与设置预览框双 WebGL 抢 GPU 卡顿！ */
    _setupOcclusionGuard() {
        if (typeof document === 'undefined') return;
        const readOccluded = () => {
            const settingsEl = document.getElementById('settingsOverlay');
            return Boolean(
                document.hidden
                || (document.body && document.body.classList.contains('aria-hub-open'))
                || (settingsEl && settingsEl.classList.contains('visible'))
            );
        };
        const syncOcc = () => {
            if (this._destroyed) return;
            const occ = readOccluded();
            if (occ === this._occluded) return;
            this._occluded = occ;
            if (occ && this.rafId) {
                cancelAnimationFrame(this.rafId);
                this.rafId = null;
            } else if (!occ) {
                if (this._pendingDeferredReload) {
                    this._pendingDeferredReload = false;
                    this._scheduleSceneLoad(false);
                }
                if (this.isRunning && !this.rafId) {
                    this._startLoop();
                }
            }
        };
        this._occluded = readOccluded();
        this._onVisChange = syncOcc;
        document.addEventListener('visibilitychange', syncOcc);
        if (typeof MutationObserver !== 'undefined') {
            this._occObserver = new MutationObserver(syncOcc);
            if (document.body) this._occObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
            const settingsEl = document.getElementById('settingsOverlay');
            if (settingsEl) this._occObserver.observe(settingsEl, { attributes: true, attributeFilter: ['class'] });
        }
    }

    _scheduleSceneLoad(animate = false) {
        if (animate) this._sceneLoadAnimate = true;
        if (this._sceneLoadQueued) return;
        this._sceneLoadQueued = true;
        const flush = () => {
            this._sceneLoadQueued = false;
            const useAnim = this._sceneLoadAnimate;
            this._sceneLoadAnimate = false;
            if (this._destroyed || !this._engine) return;
            this._requestSceneLoad(useAnim);
        };
        if (typeof queueMicrotask === 'function') queueMicrotask(flush);
        else Promise.resolve().then(flush);
    }

    start() {
        super.start();
        if (!this._destroyed && !this._occluded && !this.rafId) {
            this._startLoop();
        }
    }

    stop() {
        super.stop();
        this._lastRafMs = 0;
    }

    _startLoop() {
        if (this._destroyed || this.rafId || typeof requestAnimationFrame !== 'function') return;
        const isPrev = this._isPreview();
        const minInterval = isPrev ? 32 : 0; // 预览窗优雅 30fps 零压力，主舞台满血 60fps！
        this._lastRafMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const tick = (now) => {
            if (this._destroyed || !this.isRunning || this._occluded) {
                this.rafId = null;
                return;
            }
            this.rafId = requestAnimationFrame(tick);
            if (this._posterLocked || !this._engine) return;
            const elapsedMs = now - this._lastRafMs;
            if (minInterval > 0 && elapsedMs < minInterval) return;
            this._lastRafMs = now;
            const dt = clamp(elapsedMs / 1000, 0.001, 0.05);
            this._sampleAudio();
            this._engine.update(dt, { bass: this._audioBass, mid: this._audioMid });
        };
        this.rafId = requestAnimationFrame(tick);
    }

    _bindPointerControls() {
        if (!this._canvas) return;
        this._onPtrDown = (ev) => {
            if (ev.button !== 0) return;
            this._dragActive = true;
            this._dragLastX = ev.clientX;
            this._dragLastY = ev.clientY;
            this._canvas.classList.add('is-dragging');
            try { this._canvas.setPointerCapture(ev.pointerId); } catch (e) { logCatch('voxelium', e); }
        };
        this._onPtrMove = (ev) => {
            if (!this._dragActive || !this._engine) return;
            const dx = ev.clientX - this._dragLastX;
            const dy = ev.clientY - this._dragLastY;
            this._dragLastX = ev.clientX;
            this._dragLastY = ev.clientY;
            this._engine.applyDragDelta(dx, dy);
        };
        this._onPtrUp = () => {
            if (!this._dragActive) return;
            this._dragActive = false;
            this._canvas?.classList.remove('is-dragging');
            this._engine?.endDrag();
        };
        this._onWheel = (ev) => {
            if (!this._engine) return;
            ev.preventDefault();
            this._engine.applyZoomDelta(ev.deltaY);
        };
        this._canvas.addEventListener('pointerdown', this._onPtrDown);
        this._canvas.addEventListener('pointermove', this._onPtrMove);
        this._canvas.addEventListener('pointerup', this._onPtrUp);
        this._canvas.addEventListener('pointercancel', this._onPtrUp);
        this._canvas.addEventListener('wheel', this._onWheel, { passive: false });
    }

    _applyVisualCssVars() {
        if (!this.viewContainer) return;
        const st = this.viewContainer.style;
        st.setProperty('--vox-scale', String(clamp(Number(this.opts.fontSize) || 1.0, 0.7, 1.5)));
        st.setProperty('--vox-emo-glow', `${clamp(Number(this.opts.emotionGlow) || 10, 0, 30)}px`);
        if (this.opts.highlightColor) {
            st.setProperty('--vox-user-hl', String(this.opts.highlightColor));
        } else {
            st.removeProperty('--vox-user-hl');
        }
        if (this._engine) this._engine.lyricPosition = this.opts.voxeliumLyricPos;
        for (const p of ['top-left', 'top-center', 'minimal']) {
            this.viewContainer.classList.toggle(`vox-pos-${p}`, this.opts.voxeliumLyricPos === p);
        }
    }

    _syncSurfacePolarity(sceneId, lighting) {
        const meta = VOXELIUM_SCENE_META[sceneId] || VOXELIUM_SCENE_META.cottage;
        const isLight = lighting === 'day';
        this.viewContainer?.classList.toggle('is-light-scene', isLight);
        this.viewContainer?.setAttribute('data-vox-scene', sceneId);
        this.container?.classList.toggle('vox-light-scene', isLight);
        if (this.viewContainer) {
            this.viewContainer.style.setProperty('--vox-accent', meta.accent);
            this.viewContainer.style.setProperty('--vox-emotion', meta.emotion);
        }
        if (this._badgeLabelEl) {
            this._badgeLabelEl.textContent = `${meta.zh} · ${meta.en}`;
        }
        const weatherLabels = {
            clear: '晴',
            rain: '细雨',
            snow: '轻雪',
            fireflies: '萤火',
            embers: '微焰',
        };
        if (this._badgeWeatherEl) {
            this._badgeWeatherEl.textContent = weatherLabels[this._currentWeather] || '';
        }
        this._isLightSurface = isLight;
        this._emoStamp = ''; // 极性变更后重算情感词对比色
    }

    async _requestSceneLoad(animate = false, explicitSceneId = null) {
        if (this._destroyed || !this._engine) return;
        const isPrev = this._isPreview();
        const useAnimate = isPrev ? false : Boolean(animate);

        // 主舞台被设置面板完全遮挡且已挂载时，延后至关闭设置再切景，防止与预览框双 WebGL 并发抢帧！
        if (!isPrev && !this._posterSongOverride && this._occluded && this._sceneMounted) {
            this._pendingDeferredReload = true;
            return;
        }

        const songData = this._posterSongOverride || (typeof globalThis !== 'undefined' ? globalThis.currentSongData : null);
        const trackKey = voxeliumTrackKey(songData, this.lines);
        const isAuto = this.opts.voxeliumScene === 'auto';
        const retained = isAuto && trackKey === this._activeTrackKey && this._autoSceneId;
        const targetId = explicitSceneId || retained || resolveVoxeliumScene(this.opts.voxeliumScene, songData, this.aiData, trackKey);
        if (isAuto && !this._posterSongOverride) this._autoSceneId = targetId;
        const lighting = resolveVoxeliumLighting(this.opts.voxeliumLighting, targetId, songData, this.aiData);
        const weather = resolveVoxeliumWeather(this.opts.voxeliumWeather, targetId, songData, this.aiData);

        this._currentLighting = lighting;
        this._currentWeather = weather;

        // 仅变更光照/天气而不换场景时：预览框瞬间生效，主舞台丝滑插值，零重建
        if (this._sceneMounted && this._currentSceneId === targetId) {
            this._engine.applyLighting(lighting, !useAnimate);
            this._engine.setWeather(weather, targetId);
            this._syncSurfacePolarity(targetId, lighting);
            this._refreshPlaque(targetId);
            if (isPrev) this._engine.update(0.016, { bass: 0, mid: 0 });
            return;
        }

        const loader = SCENE_LOADERS[targetId] || SCENE_LOADERS.cottage;
        const gen = ++this._loadGen;
        const enablePom = !isPrev && detectQualityTier(this._perfLow) !== 'low';
        try {
            const [atlases, builder] = await Promise.all([loadBlockAtlases(), loader()]);
            if (this._destroyed || gen !== this._loadGen || !this._engine) return;
            const built = await builder(atlases, { enablePom, isPreview: isPrev });
            if (this._destroyed || gen !== this._loadGen || !this._engine) return;

            this._currentSceneId = targetId;
            this._sceneMounted = true;
            this._trackInitialMounted = true;
            this._engine.mountScene(built, {
                animate: useAnimate,
                lighting,
                weather,
                onSwapped: () => {
                    this._syncSurfacePolarity(targetId, lighting);
                    this._refreshPlaque(targetId);
                },
            });
            if (!useAnimate) {
                this._syncSurfacePolarity(targetId, lighting);
                this._refreshPlaque(targetId);
                if (isPrev) this._engine.update(0.016, { bass: 0, mid: 0 });
            }
        } catch (e) {
            logCatch('voxelium.load', e);
        }
    }

    _refreshPlaque(sceneId) {
        if (!this._engine) return;
        const meta = VOXELIUM_SCENE_META[sceneId] || VOXELIUM_SCENE_META.cottage;
        const track = this._posterSongOverride || readTrackMeta();
        const key = `${sceneId}|${this.opts.voxeliumDiegetic}|${track.title}|${track.artist}`;
        if (key === this._lastPlaqueKey) return;
        this._lastPlaqueKey = key;
        this._engine.updatePlaque(meta, track, Boolean(this.opts.voxeliumDiegetic));
    }

    onLyricsLoaded() {
        this._activeRenderedIdx = -2;
        this._units = [];
        this._unitEls = [];
        this._emoStamp = '';
        this._lastPlaqueKey = '';
        this._renderLyricLine(this._lastTimeSec * 1000, true);

        const track = this._posterSongOverride || globalThis.currentSongData;
        const trackKey = voxeliumTrackKey(track, this.lines);
        const isNewTrack = trackKey !== this._activeTrackKey;

        // 同一首歌内重复触发 setLyrics（例如歌词随后到达或 AI 分析 1~3 秒后回写 aiData）：
        // 若该曲首景已经稳定挂载，只更新歌词/情感词与底座铭牌，绝不再突然二次切景！
        if (!isNewTrack && this._trackInitialMounted) {
            if (this._currentSceneId) this._refreshPlaque(this._currentSceneId);
            return;
        }

        if (isNewTrack) {
            this._activeTrackKey = trackKey;
            this._trackInitialMounted = false;
            // 新歌起步将情绪切景冷却锚定在当前播放时刻，确保开场 >=28s 内不会紧接着再切一次景！
            this._lastEmotionSwitchSec = 0;
            this._lastSceneSection = null;
            this._recentScenes = [];
            this._autoSceneId = null;
            ++this._loadGen;
        }

        if (this._isPreview()) {
            this._trackInitialMounted = true;
            this._scheduleSceneLoad(false);
            return;
        }

        // 切歌瞬间 beginTrack([]) 与紧随的 setLyrics(lines, cachedAi) 往往在 <150ms 内连续到达：
        // 用 160ms 合并窗口收敛为单次优雅切景，彻底消灭「刚切完又突然跳第二个场景」的竞态！
        if (this._trackSettleTimer) {
            clearTimeout(this._trackSettleTimer);
            this._trackSettleTimer = null;
        }
        const animateSwap = this._sceneMounted;
        this._trackSettleTimer = setTimeout(() => {
            this._trackSettleTimer = null;
            if (this._destroyed || !this._engine) return;
            this._trackInitialMounted = true;
            this._requestSceneLoad(animateSwap);
        }, this._sceneMounted ? 160 : 0);
    }

    onApplySettings() {
        const s = this.settings || {};
        this.opts = {
            ...this.opts,
            voxeliumScene: s.voxeliumScene ?? this.opts.voxeliumScene,
            voxeliumFrame: s.voxeliumFrame ?? this.opts.voxeliumFrame,
            voxeliumWeather: s.voxeliumWeather ?? this.opts.voxeliumWeather,
            voxeliumLighting: s.voxeliumLighting ?? this.opts.voxeliumLighting,
            voxeliumEmotionSwitch: s.voxeliumEmotionSwitch !== undefined ? Boolean(s.voxeliumEmotionSwitch) : this.opts.voxeliumEmotionSwitch,
            voxeliumTransition: s.voxeliumTransition ?? this.opts.voxeliumTransition,
            voxeliumCamera: s.voxeliumCamera ?? this.opts.voxeliumCamera,
            voxeliumDiegetic: s.voxeliumDiegetic !== undefined ? Boolean(s.voxeliumDiegetic) : this.opts.voxeliumDiegetic,
            voxeliumLyricPos: s.voxeliumLyricPos ?? this.opts.voxeliumLyricPos,
            showTranslation: s.showTranslation !== undefined ? Boolean(s.showTranslation) : this.opts.showTranslation,
            showRomaji: s.showRomaji !== undefined ? Boolean(s.showRomaji) : this.opts.showRomaji,
            fontSize: s.fontSize !== undefined ? Number(s.fontSize) : this.opts.fontSize,
            emotionGlow: s.emotionGlow !== undefined ? Number(s.emotionGlow) : this.opts.emotionGlow,
            highlightColor: s.highlightColor ?? this.opts.highlightColor,
        };
        this._applyVisualCssVars();
        const isPrev = this._isPreview();
        if (this._engine) {
            this._engine.setFrameMode(this.opts.voxeliumFrame);
            this._engine.setCameraMode(this.opts.voxeliumCamera);
            this._engine.setTransitionStyle(this.opts.voxeliumTransition);
        }
        this._lastPlaqueKey = '';
        if (this._trackSettleTimer) {
            clearTimeout(this._trackSettleTimer);
            this._trackSettleTimer = null;
        }
        // 预览框内立即无延迟切景/调光/换装帧，主舞台带丝滑转场动画
        this._requestSceneLoad(!isPrev && this._sceneMounted);
        this._renderLyricLine(this._lastTimeSec * 1000, true);
        if (isPrev && this._engine && this._sceneMounted) {
            this._engine.update(0.016, { bass: 0, mid: 0 });
        }
    }

    applyPerformanceProfile(profile) {
        this._perfLow = Boolean(profile && (profile.low || profile.tier === 'low' || profile.tier === 'minimal'));
    }

    onResize(w, h) {
        if (this._engine) this._engine.resize(w, h);
    }

    _sampleAudio() {
        const mf = this.musicalFrame;
        if (mf && Number.isFinite(mf.energy)) {
            this._audioBass += ((mf.beatKick || mf.energy || 0) - this._audioBass) * 0.22;
            this._audioMid += ((mf.energy || 0) - this._audioMid) * 0.18;
            return;
        }
        try {
            const analyser = typeof globalThis !== 'undefined' ? globalThis.analyser : null;
            if (analyser && typeof analyser.getByteFrequencyData === 'function') {
                analyser.getByteFrequencyData(this._freqBuf);
                let bass = 0; let mid = 0;
                for (let i = 0; i < 6; i++) bass += this._freqBuf[i];
                for (let i = 6; i < 24; i++) mid += this._freqBuf[i];
                this._audioBass += (bass / (6 * 255) - this._audioBass) * 0.22;
                this._audioMid += (mid / (18 * 255) - this._audioMid) * 0.18;
                return;
            }
        } catch (e) {
            logCatch('voxelium.audio', e);
        }
        this._audioBass *= 0.92;
        this._audioMid *= 0.92;
    }

    _findActiveLineIndex(timeMs) {
        const lines = this.lines || [];
        if (!lines.length) return -1;
        let active = -1;
        for (let i = 0; i < lines.length; i++) {
            const { start } = getLineTiming(lines[i], i, lines);
            if (timeMs >= start) active = i;
            else break;
        }
        return active;
    }

    _renderLyricLine(timeMs, forceRebuild = false) {
        if (!this._activeEl) return;
        const lines = this.lines || [];
        const idx = this._findActiveLineIndex(timeMs);
        const curStamp = emotionWordsStamp(this.aiData);
        const needRebuild = forceRebuild || idx !== this._activeRenderedIdx || curStamp !== this._emoStamp;

        if (needRebuild) {
            const oldTops = this._lyrics.setContext(lines, idx, this._activeRenderedIdx,
                !forceRebuild && this.opts.voxeliumLyricPos === 'top-left' && !this._engine?.reducedMotion && !this._perfLow);
            this._activeRenderedIdx = idx;
            this._emoStamp = curStamp;
            this._units = [];
            this._unitEls = [];
            this._unitPct = [];
            this._unitState = [];

            if (idx < 0 || !lines[idx]) {
                const track = this._posterSongOverride || readTrackMeta();
                this._activeEl.innerHTML = track.title
                    ? `<span class="vox-unit is-title">${esc(track.title)}</span>`
                    : '';
                this._transEl.textContent = track.artist || '';
                this._romaEl.textContent = '';
                return;
            }

            const line = lines[idx];
            const { start, end } = getLineTiming(line, idx, lines);
            const units = buildVoxeliumLyricUnits(line, start, end);
            this._units = units;

            // 构建 AI 情感词范围着色表（适配昼夜底色确保高对比）
            const activeEmo = resolveActiveEmotionWords(this.aiData);
            const matchers = prepareWordColorMatchers(activeEmo, activeEmo.length > 0);
            const fullText = units.map((u) => u.text).join('');
            const ranges = buildWordColorRangesFromMatchers(fullText, matchers);

            let offset = 0;
            const htmlParts = [];
            for (let i = 0; i < units.length; i++) {
                const u = units[i];
                const uStart = offset;
                const uEnd = offset + u.text.length;
                offset = uEnd;

                if (u.isSpace) {
                    htmlParts.push(`<span class="vox-unit vox-space">${esc(u.text)}</span>`);
                    continue;
                }
                const hit = ranges.find((r) => r.startOffset < uEnd && r.endOffset > uStart);
                if (hit) {
                    const safeCol = adaptEmotionColorForSurface(hit.color, {
                        lightBg: Boolean(this._isLightSurface),
                        minContrast: 4.5,
                    });
                    htmlParts.push(`<span class="vox-unit is-emo" style="--vox-emo-c:${esc(safeCol)}">${esc(u.text)}</span>`);
                } else {
                    htmlParts.push(`<span class="vox-unit">${esc(u.text)}</span>`);
                }
            }
            this._activeEl.innerHTML = htmlParts.join('');
            this._unitEls = Array.from(this._activeEl.querySelectorAll('.vox-unit'));

            const transText = this.opts.showTranslation && line.translation ? String(line.translation).trim() : '';
            const romaText = this.opts.showRomaji && line.romaji ? String(line.romaji).trim() : '';
            this._transEl.textContent = transText;
            this._romaEl.textContent = romaText;

            this._lyrics.advance(oldTops);
        }

        // 逐字/逐词平滑进度填充（差量跳过未变化帧，零冗余 Style/Invalidation 抖动）
        for (let i = 0; i < this._units.length; i++) {
            const el = this._unitEls[i];
            if (!el) continue;
            const u = this._units[i];
            if (u.isSpace) continue;
            const p = clamp((timeMs - u.start) / Math.max(1, u.end - u.start), 0, 1);
            const pct = (p * 100).toFixed(1);
            if (!this._unitPct) this._unitPct = [];
            if (!this._unitState) this._unitState = [];
            if (this._unitPct[i] !== pct) {
                this._unitPct[i] = pct;
                el.style.setProperty('--vox-p', `${pct}%`);
            }
            const nextState = p >= 0.98 ? 2 : (p > 0.02 ? 1 : 0);
            if (this._unitState[i] !== nextState) {
                this._unitState[i] = nextState;
                el.classList.toggle('is-lit', nextState === 2);
                el.classList.toggle('is-singing', nextState === 1);
            }
        }
    }

    onUpdate(timeMs) {
        if (this._destroyed || this._posterLocked || !this._engine) return;
        const sec = Math.max(0, (Number(timeMs) || 0) / 1000);
        if (sec + 0.5 < this._lastTimeSec) {
            this._lastEmotionSwitchSec = sec;
            this._lastSceneSection = null;
        }
        this._lastTimeSec = sec;
        this._renderLyricLine(sec * 1000, false);

        // 乐段叙事机位 + 情绪动态场景切换
        const activeIdx = this._activeRenderedIdx;
        const activeLine = activeIdx >= 0 ? this.lines?.[activeIdx] : null;
        const dirLine = this.getLineDirection(activeIdx);
        const sectionRole = dirLine?.sectionRole || (activeIdx < 0 ? 'intro' : 'verse');
        const isChorus = sectionRole === 'chorus' || Boolean(
            Array.isArray(this.aiData?.chorusSegments)
            && this.aiData.chorusSegments.some((seg) => sec >= Number(seg.start || 0) && sec <= Number(seg.end || 0))
        );
        this._engine.setNarrativeShot(pickVoxeliumShot(sectionRole, isChorus));

        if (!this._isPreview() && this._sceneMounted && this._currentSceneId) {
            const nextScene = resolveDynamicEmotionScene({
                currentSceneId: this._currentSceneId,
                preferredScene: this.opts.voxeliumScene,
                emotionSwitchEnabled: this.opts.voxeliumEmotionSwitch,
                timeSec: sec,
                lastSwitchSec: this._lastEmotionSwitchSec,
                lineText: activeLine?.original || activeLine?.text || '',
                sectionRole,
                energy: this._audioMid,
                trackKey: this._activeTrackKey,
                sectionId: dirLine?.sectionId ?? sectionRole,
                sectionAvailable: this._lastSceneSection !== (dirLine?.sectionId ?? sectionRole),
                previousScenes: this._recentScenes,
                aiData: this.aiData,
            });
            if (nextScene) {
                this._lastEmotionSwitchSec = sec;
                this._lastSceneSection = dirLine?.sectionId ?? sectionRole;
                this._recentScenes = [...this._recentScenes, this._currentSceneId].slice(-3);
                this._requestSceneLoad(true, nextScene);
            }
        }

        // 若外部未走 start() 独立 rAF 循环（如无头抓帧探针），则同步推一帧 WebGL 画面
        if (!this.rafId && !this._occluded) {
            const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
            const dt = this._lastPerf > 0 ? clamp((now - this._lastPerf) / 1000, 0.001, 0.05) : 0.016;
            this._lastPerf = now;
            this._sampleAudio();
            this._engine.update(dt, { bass: this._audioBass, mid: this._audioMid });
        }
    }

    /** 歌词海报抓帧协议：锁定至目标行并输出锐利帧 */
    stageForPoster(targetLineIdx, songOverride = null) {
        this._posterLocked = true;
        this._posterSongOverride = songOverride;
        const lines = this.lines || [];
        const idx = clamp(Number.isInteger(targetLineIdx) ? targetLineIdx : 0, 0, Math.max(0, lines.length - 1));
        if (lines[idx]) {
            const { start, end } = getLineTiming(lines[idx], idx, lines);
            const snapMs = start + (end - start) * 0.72;
            this._renderLyricLine(snapMs, true);
        }
        if (this._engine) {
            this._engine.setNarrativeShot(1);
            this._engine.update(0.016, { bass: 0.25, mid: 0.35 });
        }
        return () => {
            this._posterLocked = false;
            this._posterSongOverride = null;
        };
    }

    destroy() {
        this._destroyed = true;
        if (this._trackSettleTimer) {
            clearTimeout(this._trackSettleTimer);
            this._trackSettleTimer = null;
        }
        if (this._ro) {
            try { this._ro.disconnect(); } catch (e) { logCatch('voxelium', e); }
            this._ro = null;
        }
        if (this._occObserver) {
            try { this._occObserver.disconnect(); } catch (e) { logCatch('voxelium', e); }
            this._occObserver = null;
        }
        if (this._onVisChange && typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', this._onVisChange);
            this._onVisChange = null;
        }
        if (typeof this._unsubMv === 'function') {
            try { this._unsubMv(); } catch (e) { logCatch('voxelium', e); }
            this._unsubMv = null;
        }
        if (this._canvas) {
            this._canvas.removeEventListener('pointerdown', this._onPtrDown);
            this._canvas.removeEventListener('pointermove', this._onPtrMove);
            this._canvas.removeEventListener('pointerup', this._onPtrUp);
            this._canvas.removeEventListener('pointercancel', this._onPtrUp);
            this._canvas.removeEventListener('wheel', this._onWheel);
        }
        this.container?.classList.remove('vox-light-scene');
        if (this._engine) {
            this._engine.dispose();
            this._engine = null;
        }
        super.destroy();
    }
}
