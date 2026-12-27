/* ============================================================
 * HakoniwaVisualizer.js — 「箱庭 · Hakoniwa」精细微缩手办世界歌词模式
 *
 * 核心体验：
 *   1. 十套电影级 Three.js 微缩场景切块按需懒加载：
 *      - greenhouse（晴日花房 · しずく花店）
 *      - nightstop（雨夜旧站 · 深夜山道公车站）
 *      - subway（午夜月台 · 双层剖面地下铁站台）
 *      - corner（街角杂货 · 像素山田酒店）
 *      - lighthouse（海崖灯塔）
 *      - cablecar（雪山缆车站）
 *      - waterclock（石窟水钟）
 *      - slipway（退潮船坞）
 *      - observatory（岩坡天文台）
 *      - nightmart（凌晨便利店）
 *   2. 双层共生歌词排版：画册留白区优雅呈现主歌词（逐字/逐词不吞空格、昼夜自动切墨色）
 *      + 场景内真实 Canvas2D 招牌活体联动当前歌名/下一首/播放状态；
 *   3. 乐段叙事运镜（前奏全景 → 主歌中景 → 副歌推入室内/特写）+ 360° 鼠标拖拽把玩 & 滚轮微距；
 *   4. 三档性能自适应、MV 透明通道兼容、切场景零显存泄漏。
 * ============================================================ */
import { VisualizerBase } from './VisualizerBase.js';
import { DioramaLyrics } from './dioramaLyrics.js';
import { HakoniwaEngine, isCompactHakoniwa } from './hakoniwa/engine.js';
import {
    HAKONIWA_SCENE_META,
    resolveHakoniwaScene,
    pickNarrativeShot,
    buildHakoniwaLyricUnits,
} from './hakoniwa/sceneResolver.js';
import { mvBackdropAlpha, onMvBackdropChange } from './mvBackdrop.js';
import { logCatch } from '../../services/log.js';

/** 显式字面量动态加载器（保证冷启动 0 KB 且被 module-reachability 静态追踪） */
const SCENE_LOADERS = {
    greenhouse: () => import('./hakoniwa/scenes/greenhouse.js').then((m) => m.buildGreenhouseScene),
    nightstop: () => import('./hakoniwa/scenes/nightstop.js').then((m) => m.buildNightStopScene),
    subway: () => import('./hakoniwa/scenes/subway.js').then((m) => m.buildSubwayScene),
    corner: () => import('./hakoniwa/scenes/corner.js').then((m) => m.buildCornerScene),
    lighthouse: () => import('./hakoniwa/scenes/lighthouse.js').then((m) => m.buildLighthouseScene),
    cablecar: () => import('./hakoniwa/scenes/cablecar.js').then((m) => m.buildCablecarScene),
    waterclock: () => import('./hakoniwa/scenes/waterclock.js').then((m) => m.buildWaterclockScene),
    slipway: () => import('./hakoniwa/scenes/slipway.js').then(m => m.buildSlipwayScene),
    observatory: () => import('./hakoniwa/scenes/observatory.js').then(m => m.buildObservatoryScene),
    nightmart: () => import('./hakoniwa/scenes/nightmart.js').then((m) => m.buildNightmartScene),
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
    const title = String(sd?.title || sd?.song || sd?.name || '').trim();
    const artist = String(sd?.artist || sd?.singer || '').trim();
    let nextTitle = '';
    try {
        const pl = typeof globalThis !== 'undefined' && Array.isArray(globalThis.playlist) ? globalThis.playlist : [];
        const idx = typeof globalThis !== 'undefined' && typeof globalThis.currentTrackIndex === 'number'
            ? globalThis.currentTrackIndex : -1;
        if (pl.length > 1 && idx >= 0) {
            const nxt = pl[(idx + 1) % pl.length];
            nextTitle = String(nxt?.title || nxt?.song || nxt?.name || '').trim();
        }
    } catch (e) {
        logCatch('hakoniwa', e);
    }
    const audioEl = typeof globalThis !== 'undefined' ? globalThis.audio : null;
    const isPlaying = audioEl ? !audioEl.paused : true;
    return { title, artist, nextTitle, isPlaying };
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

export class HakoniwaVisualizer extends VisualizerBase {
    constructor(container, options = {}) {
        super(container, options);
        this.opts = {
            hakoniwaScene: 'auto',
            hakoniwaCamera: 'narrative',
            hakoniwaStyle: 'auto',
            hakoniwaDensity: 'ultra',
            hakoniwaDiegetic: true,
            hakoniwaLyricPos: 'top-left',
            showTranslation: true,
            showRomaji: true,
            fontSize: 1.0,
            emotionGlow: 10,
        };
        this._engine = null;
        this._canvas = null;
        this._lyrics = null;
        this._badgeEl = null;
        this._badgeLabelEl = null;
        this._activeEl = null;
        this._transEl = null;
        this._romaEl = null;
        this._hintEl = null;

        this._currentSceneId = null;
        this._mountedSceneId = null;
        this._mountedGen = 0;
        this._loadedDensity = null;
        this._sceneMounted = false;
        this._posterLocked = false;
        this._posterSongOverride = null;
        this._loadGen = 0;
        this._sceneLoadQueued = false;
        this._sceneLoadForce = false;
        this._pendingDeferredReload = false;
        this._settingsMo = null;
        this._activeRenderedIdx = -2;
        this._unitMeta = [];
        this._emotionSet = new Set();
        this._freqBuf = new Uint8Array(64);
        this._audioBass = 0;
        this._audioMid = 0;
        this._elapsed = 0;
        this._lastPerf = 0;
        this._lastTimeSec = 0;
        this._lastDiegeticCheck = 0;
        this._perfLow = false;
        this._occluded = false;
        this._destroyed = false;

        this._ro = null;
        this._hubMo = null;
        this._onVis = null;
        this._unsubMv = null;
        this._onPtrDown = null;
        this._onPtrMove = null;
        this._onPtrUp = null;
        this._onWheel = null;
    }

    getModeId() {
        return 'hakoniwa';
    }

    _isPreview() {
        return Boolean(this.viewContainer && this.viewContainer.closest('.preview-player'));
    }

    onInit() {
        if (!this.viewContainer || typeof document === 'undefined') return;
        this._destroyed = false;
        const isPrev = this._isPreview();
        this.viewContainer.classList.add('hako-stage', 'is-loading', `hako-pos-${this.opts.hakoniwaLyricPos}`);
        this.viewContainer.innerHTML = `
            <canvas class="hako-canvas" aria-hidden="true"></canvas>
            <div class="hako-vignette" aria-hidden="true"></div>
            <div class="hako-loading-pill" aria-hidden="true">
                <span class="hako-loading-dot"></span>
                <span class="hako-loading-text">正在微缩筑景…</span>
            </div>
            <div class="hako-scene-pill" aria-hidden="true">
                <i class="hako-scene-dot"></i>
                <span class="hako-scene-label">HAKONIWA · DIORAMA</span>
            </div>
            <div class="hako-lyrics-wrap diorama-lyrics">
                <div class="diorama-current" aria-live="polite" aria-atomic="true">
                    <div class="hako-active-line diorama-active"></div>
                    <div class="hako-divider" aria-hidden="true"></div>
                    <div class="hako-trans diorama-trans"></div>
                    <div class="hako-romaji diorama-roma"></div>
                </div>
            </div>
            <div class="hako-orbit-hint" aria-hidden="true">DRAG 360° · SCROLL ZOOM</div>
        `;

        this._canvas = this.viewContainer.querySelector('.hako-canvas');
        this._lyrics = new DioramaLyrics(this.viewContainer.querySelector('.hako-lyrics-wrap'));
        this._badgeEl = this.viewContainer.querySelector('.hako-scene-pill');
        this._badgeLabelEl = this.viewContainer.querySelector('.hako-scene-label');
        this._activeEl = this.viewContainer.querySelector('.hako-active-line');
        this._transEl = this.viewContainer.querySelector('.hako-trans');
        this._romaEl = this.viewContainer.querySelector('.hako-romaji');
        this._hintEl = this.viewContainer.querySelector('.hako-orbit-hint');

        this._engine = new HakoniwaEngine(this._canvas, {
            isPreview: isPrev,
            qualityTier: detectQualityTier(this._perfLow),
            onFirstRender: () => {
                if (this.viewContainer) this.viewContainer.classList.remove('is-loading');
            },
        });
        this._engine.init();
        this._engine.setCameraMode(this.opts.hakoniwaCamera);
        this._engine.setStyleMode(this.opts.hakoniwaStyle);
        this._engine.setLyricPos(this.opts.hakoniwaLyricPos);
        this._syncMvBackdrop();

        // 订阅 MV 背景显隐，支持微缩盒直接浮在 MV 视频之上
        this._unsubMv = onMvBackdropChange(() => this._syncMvBackdrop());

        this._controlsEl = isPrev ? null : this.container?.querySelector('.bottom-control-bar');
        if (typeof ResizeObserver !== 'undefined') {
            this._ro = new ResizeObserver((entries) => {
                if (entries.some(({ target }) => target === this.viewContainer)) this.handleResize();
                else this._syncCompactFraming();
            });
            this._ro.observe(this.viewContainer);
            if (!isPrev) this._ro.observe(this._lyrics.wrap);
            if (this._controlsEl) this._ro.observe(this._controlsEl);
        }

        // 360° 手办把玩交互（拖拽环视 + 滚轮微距拉近）
        if (!isPrev && this._canvas) {
            this._onPtrDown = (e) => {
                if (e.button !== 0 || !this._engine) return;
                this._engine.beginDrag(e.clientX, e.clientY);
                this._canvas.classList.add('is-dragging');
                if (this._hintEl) this._hintEl.classList.add('is-faded');
                try { this._canvas.setPointerCapture(e.pointerId); } catch (err) { logCatch('hakoniwa', err); }
            };
            this._onPtrMove = (e) => {
                if (!this._engine) return;
                this._engine.moveDrag(e.clientX, e.clientY);
            };
            this._onPtrUp = (e) => {
                if (!this._engine) return;
                this._engine.endDrag();
                this._canvas.classList.remove('is-dragging');
                try {
                    if (this._canvas.hasPointerCapture(e.pointerId)) {
                        this._canvas.releasePointerCapture(e.pointerId);
                    }
                } catch (err) {
                    logCatch('hakoniwa', err);
                }
            };
            this._onWheel = (e) => {
                if (!this._engine) return;
                e.preventDefault();
                this._engine.zoomBy(e.deltaY);
                if (this._hintEl) this._hintEl.classList.add('is-faded');
            };
            this._canvas.addEventListener('pointerdown', this._onPtrDown);
            this._canvas.addEventListener('pointermove', this._onPtrMove);
            this._canvas.addEventListener('pointerup', this._onPtrUp);
            this._canvas.addEventListener('pointercancel', this._onPtrUp);
            this._canvas.addEventListener('wheel', this._onWheel, { passive: false });
        }

        // 后台标签页 / Workspace Hub / 设置面板遮挡自动暂停 rAF 省电（防止与设置预览框双 WebGL 抢编译/帧预算）
        if (!isPrev) {
            const readOccluded = () => {
                const settingsEl = typeof document !== 'undefined' ? document.getElementById('settingsOverlay') : null;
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
                        this._lastPerf = 0;
                        this._loop();
                    }
                }
            };
            this._onVis = syncOcc;
            document.addEventListener('visibilitychange', syncOcc);
            if (typeof MutationObserver !== 'undefined') {
                if (document.body) {
                    this._hubMo = new MutationObserver(syncOcc);
                    this._hubMo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
                }
                const settingsEl = document.getElementById('settingsOverlay');
                if (settingsEl) {
                    this._settingsMo = new MutationObserver(syncOcc);
                    this._settingsMo.observe(settingsEl, { attributes: true, attributeFilter: ['class'] });
                }
            }
            this._occluded = readOccluded();
        }

        // 合并到微任务触发首场景加载：等待同期 setLyrics / applySettings 落地后再建一次，杜绝「先建 auto 再立刻拆了重建用户场景」
        this._scheduleSceneLoad(false);
    }

    _scheduleSceneLoad(forceRebuild = false) {
        if (forceRebuild) this._sceneLoadForce = true;
        if (this._sceneLoadQueued) return;
        this._sceneLoadQueued = true;
        const flush = () => {
            this._sceneLoadQueued = false;
            const force = this._sceneLoadForce;
            this._sceneLoadForce = false;
            if (this._destroyed || !this._engine) return;
            this._ensureSceneLoaded(force);
        };
        if (typeof queueMicrotask === 'function') {
            queueMicrotask(flush);
        } else {
            Promise.resolve().then(flush);
        }
    }

    _syncMvBackdrop() {
        if (!this._engine || !this.viewContainer) return;
        const alpha = mvBackdropAlpha(this.viewContainer);
        this._engine.setMvTransparent(alpha < 1);
    }

    setPerfConfig(cfg = {}) {
        const dim = cfg.dimension || {};
        this._perfLow = Boolean(dim.maxParticles !== undefined && dim.maxParticles <= 40);
        if (this._engine) {
            this._engine.setQualityTier(detectQualityTier(this._perfLow));
        }
        this.handleResize();
    }

    _applyScenePolarity(sceneId) {
        const meta = HAKONIWA_SCENE_META[sceneId] || HAKONIWA_SCENE_META.greenhouse;
        if (this.viewContainer) {
            this.viewContainer.classList.toggle('is-light-scene', meta.isLight);
            this.viewContainer.dataset.hakoScene = sceneId;
            this.viewContainer.style.setProperty('--hako-accent', meta.accent);
            this.viewContainer.style.setProperty('--hako-emotion', meta.emotion);
        }
        if (this.container) {
            this.container.classList.toggle('hako-light-scene', meta.isLight);
        }
        if (this._badgeLabelEl) {
            this._badgeLabelEl.textContent = meta.en;
        }
    }

    async _ensureSceneLoaded(forceRebuild) {
        const isPrev = this._isPreview();
        const songData = this._posterSongOverride || (typeof globalThis !== 'undefined' ? globalThis.currentSongData : null);
        const targetId = resolveHakoniwaScene(this.opts.hakoniwaScene, songData, this.aiData);
        const density = isPrev ? 'standard' : this.opts.hakoniwaDensity;
        if (!forceRebuild && targetId === this._currentSceneId && density === this._loadedDensity) {
            this._pushDiegetic();
            return;
        }
        // 主舞台被设置面板完全遮挡且已经加载过场景时，延后到关闭设置再切换，避免与预览框双 WebGL 并发编译卡顿
        if (!isPrev && !this._posterSongOverride && this._occluded && this._currentSceneId) {
            this._pendingDeferredReload = true;
            return;
        }

        const gen = ++this._loadGen;
        this._currentSceneId = targetId;
        this._loadedDensity = density;
        this._applyScenePolarity(targetId);
        if (this.viewContainer) this.viewContainer.classList.add('is-loading');

        const loader = SCENE_LOADERS[targetId] || SCENE_LOADERS.greenhouse;
        try {
            const buildFn = await loader();
            if (this._destroyed || gen !== this._loadGen || !this._engine) return;
            const handle = buildFn({ density, isPreview: isPrev });
            if (this._destroyed || gen !== this._loadGen || !this._engine) return;
            this._engine.mountScene(handle);
            this._sceneMounted = true;
            this._mountedSceneId = targetId;
            this._mountedGen = gen;
            this._engine.setStyleMode(this.opts.hakoniwaStyle);
            this._engine.setCameraMode(this.opts.hakoniwaCamera);
            this._engine.setLyricPos(this.opts.hakoniwaLyricPos);
            this._pushDiegetic();
            this._syncCameraShot(this.activeLineIndex);
            this._renderCurrentFrame();
        } catch (e) {
            if (this.viewContainer) this.viewContainer.classList.remove('is-loading');
            logCatch('hakoniwa', e);
        }
    }

    _pushDiegetic() {
        if (!this._engine) return;
        const meta = this._posterSongOverride
            ? {
                title: String(this._posterSongOverride.title || '').trim(),
                artist: String(this._posterSongOverride.artist || '').trim(),
                nextTitle: '',
                isPlaying: true,
            }
            : readTrackMeta();
        this._engine.updateDiegetic({
            title: meta.title,
            artist: meta.artist,
            nextTitle: meta.nextTitle,
            isPlaying: meta.isPlaying,
            diegeticEnabled: Boolean(this.opts.hakoniwaDiegetic),
            accentHex: this.aiData?.accent_color || this.themeColor || '#E8BE6A',
        });
    }

    _isTimeInChorus(sec) {
        try {
            const segs = typeof globalThis !== 'undefined' ? globalThis.currentChorusSegments : null;
            if (!Array.isArray(segs) || segs.length === 0) return false;
            return segs.some((s) => {
                const st = Number(s?.start ?? s?.startTime ?? 0);
                const ed = Number(s?.end ?? s?.endTime ?? 0);
                const scale = ed > 1000 ? 0.001 : 1;
                return sec >= st * scale && sec <= ed * scale;
            });
        } catch (e) {
            logCatch('hakoniwa', e);
            return false;
        }
    }

    _syncCameraShot(activeIdx) {
        if (!this._engine) return;
        const inChorus = this._isTimeInChorus(this._lastTimeSec);
        const shotIdx = pickNarrativeShot(activeIdx, this.lines.length, inChorus);
        this._engine.setShot(shotIdx);
        this.viewContainer.classList.toggle('hako-close', this.opts.hakoniwaCamera === 'narrative' && shotIdx !== 0);
    }

    onLyricsLoaded() {
        this._emotionSet = new Set();
        const ems = this.aiData?.emotion_words;
        if (Array.isArray(ems)) {
            for (const item of ems) {
                const w = typeof item === 'string' ? item : (item?.word || item?.text || '');
                if (w && w.trim()) this._emotionSet.add(w.trim().toLowerCase());
            }
        }
        this._activeRenderedIdx = -2;
        this._scheduleSceneLoad(false);
        this._renderActiveLine(this.lines.length > 0 ? 0 : -1, false);
    }

    onApplySettings(settings = {}) {
        const prevScene = this.opts.hakoniwaScene;
        const prevDensity = this.opts.hakoniwaDensity;
        const prevPos = this.opts.hakoniwaLyricPos;

        if (settings.hakoniwaScene !== undefined) this.opts.hakoniwaScene = String(settings.hakoniwaScene || 'auto');
        if (settings.hakoniwaCamera !== undefined) this.opts.hakoniwaCamera = String(settings.hakoniwaCamera || 'narrative');
        if (settings.hakoniwaStyle !== undefined) this.opts.hakoniwaStyle = String(settings.hakoniwaStyle || 'auto');
        if (settings.hakoniwaDensity !== undefined) this.opts.hakoniwaDensity = String(settings.hakoniwaDensity || 'ultra');
        if (settings.hakoniwaDiegetic !== undefined) this.opts.hakoniwaDiegetic = Boolean(settings.hakoniwaDiegetic);
        if (settings.hakoniwaLyricPos !== undefined) this.opts.hakoniwaLyricPos = String(settings.hakoniwaLyricPos || 'top-left');
        if (settings.showTranslation !== undefined) this.opts.showTranslation = Boolean(settings.showTranslation);
        if (settings.showRomaji !== undefined) this.opts.showRomaji = Boolean(settings.showRomaji);
        if (settings.fontSize !== undefined) {
            const fs = Number(settings.fontSize);
            this.opts.fontSize = Number.isFinite(fs) ? clamp(fs > 4 ? fs / 24 : fs, 0.65, 1.8) : 1.0;
        }
        if (settings.emotionGlow !== undefined) {
            this.opts.emotionGlow = clamp(Number(settings.emotionGlow) || 10, 0, 30);
        }

        if (this.viewContainer) {
            this.viewContainer.style.setProperty('--hako-scale', String(this.opts.fontSize));
            this.viewContainer.style.setProperty('--emotion-glow', `${this.opts.emotionGlow}px`);
            if (prevPos !== this.opts.hakoniwaLyricPos) {
                this.viewContainer.classList.remove('hako-pos-top-left', 'hako-pos-top-center', 'hako-pos-minimal');
                this.viewContainer.classList.add(`hako-pos-${this.opts.hakoniwaLyricPos}`);
            }
        }

        if (this._engine) {
            this._engine.setCameraMode(this.opts.hakoniwaCamera);
            this._engine.setStyleMode(this.opts.hakoniwaStyle);
            this._engine.setLyricPos(this.opts.hakoniwaLyricPos);
        }

        if (prevScene !== this.opts.hakoniwaScene || prevDensity !== this.opts.hakoniwaDensity) {
            this._scheduleSceneLoad(prevDensity !== this.opts.hakoniwaDensity);
        } else {
            this._pushDiegetic();
        }
        this._syncCameraShot(this._activeRenderedIdx);
        this._syncSubtitles(this._activeRenderedIdx);
        this._syncCompactFraming();
    }

    _syncCompactFraming() {
        if (!this._engine || !this._lyrics || this._isPreview() || this._posterLocked) return;
        const stage = this.viewContainer;
        const bounds = stage.getBoundingClientRect();
        if (!bounds.width || !bounds.height || !isCompactHakoniwa(bounds.width, bounds.height)) return;
        const caption = this._lyrics.wrap.getBoundingClientRect();
        const controls = this._controlsEl?.getBoundingClientRect();
        const captionTop = caption.top - bounds.top;
        const captionBottom = caption.bottom - bounds.top;
        const controlsTop = controls?.height ? controls.top - bounds.top : bounds.height - 118;
        stage.style.setProperty('--hako-caption-top', captionTop + 'px');
        stage.style.setProperty('--hako-caption-end', captionBottom + 'px');
        stage.style.setProperty('--hako-controls-top', controlsTop + 'px');
        const style = getComputedStyle(stage);
        const header = parseFloat(style.getPropertyValue('--diorama-top')) || 0;
        const rail = parseFloat(style.getPropertyValue('--hako-rail-offset')) || 0;
        this._engine.setCompactInsets({ captionTop, captionBottom, controlsTop, header, rail });
    }

    onResize(w, h) {
        if (this._engine) {
            this._engine.resize(w, h);
            this._syncCompactFraming();
        }
    }

    _renderActiveLine(activeIdx, animateIn) {
        if (!this._activeEl) return;
        if (activeIdx === this._activeRenderedIdx) return;
        const oldTops = this._lyrics.setContext(this.lines, activeIdx, this._activeRenderedIdx,
            animateIn && !this._perfLow && this.opts.hakoniwaLyricPos === 'top-left');
        this._activeRenderedIdx = activeIdx;
        this._unitMeta = [];
        const line = this.lines[activeIdx];
        this._syncSubtitles(activeIdx);
        if (!line) {
            this._activeEl.textContent = readTrackMeta().title || '箱庭 · Hakoniwa';
            return;
        }

        const timing = getLineTiming(line, activeIdx, this.lines);
        const units = buildHakoniwaLyricUnits(line, timing.start, timing.end, this._emotionSet);
        const content = document.createDocumentFragment();
        for (const u of units) {
            if (u.isSpace) {
                content.append(u.text);
                continue;
            }
            const el = document.createElement('span');
            el.className = u.isEmotion ? 'hako-u is-emotion' : 'hako-u';
            el.textContent = u.text;
            content.append(el);
            this._unitMeta.push({ el, u, progress: -1 });
        }
        this._activeEl.replaceChildren(content);
        this._lyrics.advance(oldTops);
    }

    _syncSubtitles(activeIdx) {
        if (!this._transEl || !this._romaEl) return;
        const line = activeIdx >= 0 && activeIdx < this.lines.length ? this.lines[activeIdx] : null;
        const trans = this.opts.showTranslation && line?.translation ? String(line.translation).trim() : '';
        const roma = this.opts.showRomaji && line?.romaji ? String(line.romaji).trim() : '';
        this._transEl.textContent = trans;
        this._romaEl.textContent = roma;
    }

    onUpdate(timeMs, timeSec, activeIdx) {
        if (this._posterLocked) return;
        const step = timeSec - this._lastTimeSec;
        this._lastTimeSec = timeSec;
        const index = Math.max(0, activeIdx);
        if (index !== this._activeRenderedIdx) {
            const audio = this._isPreview() ? null : globalThis.audio;
            const playingForward = step > 0 && step < 0.45 && (!audio || (!audio.paused && !audio.seeking));
            this._renderActiveLine(index, playingForward);
            this._syncCameraShot(index);
        }
        this._paintProgress(timeMs);
    }

    _paintProgress(timeMs) {
        for (const item of this._unitMeta) {
            const { u, el } = item;
            const progress = clamp((timeMs - u.start) / Math.max(1, u.end - u.start), 0, 1);
            if (item.progress === progress) continue;
            item.progress = progress;
            el.style.setProperty('--hako-progress', (progress * 100).toFixed(1) + '%');
            if (u.isEmotion) el.classList.toggle('is-sung', progress > 0);
        }
    }

    _sampleAudio() {
        let bass = 0;
        let mid = 0;
        try {
            const an = typeof globalThis !== 'undefined' ? globalThis.playerAudioAnalyser : null;
            if (an && typeof an.getByteFrequencyData === 'function') {
                const len = Math.min(this._freqBuf.length, an.frequencyBinCount || 64);
                an.getByteFrequencyData(this._freqBuf);
                const bEnd = Math.min(8, len);
                for (let i = 0; i < bEnd; i++) bass += this._freqBuf[i];
                bass /= Math.max(1, bEnd) * 255;
                const mEnd = Math.min(28, len);
                for (let i = bEnd; i < mEnd; i++) mid += this._freqBuf[i];
                mid /= Math.max(1, mEnd - bEnd) * 255;
            }
        } catch (e) {
            logCatch('hakoniwa', e);
        }
        this._audioBass += (bass - this._audioBass) * 0.16;
        this._audioMid += (mid - this._audioMid) * 0.14;
    }

    _renderCurrentFrame() {
        if (!this._engine || this._destroyed || !this._sceneMounted) return;
        try {
            if (this._engine.renderer && this._engine.renderer.shadowMap) {
                this._engine.renderer.shadowMap.needsUpdate = true;
            }
            this._engine.render({
                dt: 0.016,
                time: this._elapsed || 1.2,
                audioBass: this._audioBass || 0.22,
                audioMid: this._audioMid || 0.22,
                isPlaying: true,
                isChorus: this._isTimeInChorus(this._lastTimeSec),
            });
        } catch (e) {
            logCatch('hakoniwa', e);
        }
    }

    /** 海报抓帧前锁定目标句 100% 高亮、隐藏加载/操作提示胶囊，并同步渲染清晰 3D 微缩场景帧 */
    stageForPoster(targetLineIndex) {
        if (!this.viewContainer || !this._activeEl) return null;
        this._posterLocked = true;
        const prevIdx = this._activeRenderedIdx;
        const idx = (Number.isInteger(targetLineIndex) && targetLineIndex >= 0 && targetLineIndex < this.lines.length)
            ? targetLineIndex
            : Math.max(0, Math.min(this.lines.length - 1, Number(this.activeLineIndex) || 0));

        this.viewContainer.classList.add('hako-poster');
        this._lyrics.wrap.classList.remove('diorama-scrolling');
        this._renderActiveLine(idx, false);
        this._syncCameraShot(idx);
        this._engine?.setLyricPos(this.opts.hakoniwaLyricPos);
        this._paintProgress(Infinity);

        if (this._engine && this._sceneMounted) {
            /* 快速推进镜头收敛到目标叙事机位并强制刷新阴影贴图 */
            for (let step = 0; step < 4; step++) {
                this._engine.render({
                    dt: 0.6,
                    time: (this._elapsed || 1.0) + step * 0.1,
                    audioBass: 0.22,
                    audioMid: 0.22,
                    isPlaying: true,
                    isChorus: false,
                });
            }
            this._renderCurrentFrame();
        }

        return () => {
            this._posterLocked = false;
            this.viewContainer.classList.remove('hako-poster');
            this._renderActiveLine(prevIdx, false);
            this._syncCameraShot(prevIdx);
            this._syncCompactFraming();
            this._paintProgress(this._lastTimeSec * 1000);
        };
    }

    start() {
        super.start();
        if (this._occluded || this.rafId) return;
        this._lastPerf = 0;
        this._loop();
    }

    _loop() {
        if (!this.isRunning || this._destroyed || this._occluded) {
            this.rafId = null;
            return;
        }
        const now = performance.now();
        const dt = this._lastPerf ? Math.min(0.05, (now - this._lastPerf) / 1000) : 0.016;
        this._lastPerf = now;
        this._elapsed += dt;
        this._sampleAudio();

        // 每 0.8s 轮询一次播放态/切歌元数据，保证店头「営業中 / 休憩中」与灯箱即时翻牌
        if (this._elapsed - this._lastDiegeticCheck > 0.8) {
            this._lastDiegeticCheck = this._elapsed;
            this._pushDiegetic();
        }

        if (this._engine) {
            const audioEl = typeof globalThis !== 'undefined' ? globalThis.audio : null;
            this._engine.render({
                dt,
                time: this._elapsed,
                audioBass: this._audioBass,
                audioMid: this._audioMid,
                isPlaying: audioEl ? !audioEl.paused : true,
                isChorus: this._isTimeInChorus(this._lastTimeSec),
            });
        }
        this.rafId = requestAnimationFrame(() => this._loop());
    }

    destroy() {
        this._destroyed = true;
        this._loadGen++;
        if (this.rafId) {
            cancelAnimationFrame(this.rafId);
            this.rafId = null;
        }
        if (this.container) {
            this.container.classList.remove('hako-light-scene');
        }
        if (this._canvas) {
            if (this._onPtrDown) this._canvas.removeEventListener('pointerdown', this._onPtrDown);
            if (this._onPtrMove) this._canvas.removeEventListener('pointermove', this._onPtrMove);
            if (this._onPtrUp) {
                this._canvas.removeEventListener('pointerup', this._onPtrUp);
                this._canvas.removeEventListener('pointercancel', this._onPtrUp);
            }
            if (this._onWheel) this._canvas.removeEventListener('wheel', this._onWheel);
        }
        if (this._ro) { this._ro.disconnect(); this._ro = null; }
        if (this._hubMo) { this._hubMo.disconnect(); this._hubMo = null; }
        if (this._settingsMo) { this._settingsMo.disconnect(); this._settingsMo = null; }
        if (this._onVis && typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', this._onVis);
        }
        if (this._unsubMv) { this._unsubMv(); this._unsubMv = null; }
        /* ★ 必须先于 super.destroy() 释放 Three.js HDR FBO / PMREM / 几何体纹理：
           super.destroy() 会调用 WEBGL_lose_context，上下文失效后所有 gl.delete* 变空操作 */
        if (this._engine) {
            this._engine.destroy();
            this._engine = null;
        }
        this._canvas = null;
        this._unitMeta = [];
        this._lyrics = null;
        super.destroy();
    }
}
