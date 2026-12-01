/* ============================================================
 * AbyssVisualizer.js — 「星渊 · Abyss」引力星海运镜剧场 × 3D 轨道星图排版
 *
 * 特点：
 *   1. WebGL2 体积光线步进四重深空/深海（黑洞视界 / 沧溟水母 / 3D 体积极光 / 创生星云），
 *      天体焦点随乐句在画面左右三分线与中心日食构图间平滑运镜；
 *   2. 叠加天文双轨道星图、72 频段实时频谱等离子环与情感词光子冲击波；
 *   3. 5 套非对称 3D 透视分镜排版与背景天体构图强呼应（左三分解读 / 右三分偏移 / 日食宽景 / 3D 倾角跃迁）。
 * ============================================================ */
import { VisualizerBase } from './VisualizerBase.js';
import { AbyssWebGLRenderer } from './abyss/abyssRenderer.js';
import { AbyssChartOverlay } from './abyss/abyssChartOverlay.js';
import { resolveAbyssWorld } from './abyss/abyssWorlds.js';
import { esc } from '../../utils/formatters.js';
import { logCatch } from '../../services/log.js';

const ABYSS_SHOTS = [
    { cls: 'shot-orbit-left', camX: -0.58, camY: -0.06, tag: 'ORBITAL · SECTOR A' },
    { cls: 'shot-eclipse', camX: 0.0, camY: 0.04, tag: 'ZENITH · ECLIPSE' },
    { cls: 'shot-orbit-right', camX: 0.58, camY: -0.05, tag: 'ORBITAL · SECTOR B' },
    { cls: 'shot-warp-left', camX: -0.44, camY: 0.14, tag: 'WARP · PARALLAX' },
    { cls: 'shot-warp-right', camX: 0.44, camY: -0.14, tag: 'SINGULARITY · LOCK' },
];

function clamp(v, a, b) {
    return Math.min(b, Math.max(a, v));
}

function getLineText(line) {
    return String(line?.original || line?.text || '').trim();
}

function getLineTiming(line, idx, allLines) {
    const start = line?.start !== undefined ? Number(line.start) : Number(line?.time || 0);
    let end = line?.end !== undefined ? Number(line.end) : NaN;
    if (!Number.isFinite(end) || end <= start) {
        const next = allLines[idx + 1];
        const nextStart = next ? (next.start !== undefined ? Number(next.start) : Number(next.time || 0)) : NaN;
        end = Number.isFinite(nextStart) && nextStart > start ? nextStart : start + (Number(line?.duration) || 4500);
    }
    return { start, end };
}

function buildUnits(line, lineStart, lineEnd, emotionSet) {
    const text = getLineText(line);
    if (!text) return [];
    const words = Array.isArray(line?.words) && line.words.length > 0 ? line.words : null;
    const raw = [];
    if (words) {
        for (const w of words) {
            const wt = String(w.text ?? w.word ?? '');
            if (!wt) continue;
            const ws = Number(w.start ?? w.startTime ?? lineStart);
            const we = Number(w.end ?? w.endTime ?? (ws + (Number(w.duration) || 320)));
            raw.push({ text: wt, start: Number.isFinite(ws) ? ws : lineStart, end: Number.isFinite(we) && we > ws ? we : ws + 260 });
        }
    } else {
        const parts = text.includes(' ') && !/[\u4e00-\u9fff\u3040-\u30ff]/.test(text)
            ? text.split(/(\s+)/)
            : Array.from(text);
        const span = Math.max(400, lineEnd - lineStart);
        const step = span / Math.max(1, parts.length);
        for (let i = 0; i < parts.length; i++) {
            raw.push({ text: parts[i], start: lineStart + i * step, end: lineStart + (i + 1) * step });
        }
    }
    return raw.map((u) => {
        const clean = u.text.trim().toLowerCase();
        const isEmotion = clean.length > 0 && emotionSet.size > 0 && [...emotionSet].some((kw) => clean.includes(kw) || kw.includes(clean));
        return { ...u, isEmotion };
    });
}

export class AbyssVisualizer extends VisualizerBase {
    constructor(container, options = {}) {
        super(container, options);
        this.opts = {
            abyssWorld: 'auto',
            abyssIntensity: 1.0,
            abyssReactive: 1.0,
            abyssDof: true,
            abyssParticles: true,
            showTranslation: true,
            showRomaji: true,
            fontSize: 1.0,
            emotionGlow: 12,
        };
        this._renderer = null;
        this._chart = null;
        this._canvas = null;
        this._chartCanvas = null;
        this._planeEl = null;
        this._sectorEl = null;
        this._prevEl = null;
        this._activeEl = null;
        this._nextEl = null;
        this._romaEl = null;
        this._transEl = null;
        this._world = resolveAbyssWorld('auto');
        this._activeRenderedIdx = -2;
        this._units = [];
        this._unitEls = [];
        this._burstUnitIdx = -1;
        this._emotionSet = new Set();
        this._freqBuf = new Uint8Array(64);
        this._audio = { bass: 0, mid: 0, treble: 0 };
        this._pulse = 0;
        this._elapsed = 0;
        this._lastPerf = 0;
        this._camTargetX = 0;
        this._camTargetY = 0;
        this._camX = 0;
        this._camY = 0;
        this._ptrX = 0;
        this._ptrY = 0;
        this._ptrSmoothX = 0;
        this._ptrSmoothY = 0;
        this._occluded = false;
        this._perfLow = false;
        this._destroyed = false;
        this._ro = null;
        this._hubMo = null;
        this._onVis = null;
        this._onPtrMove = null;
        this._onPtrLeave = null;
    }

    getModeId() {
        return 'abyss';
    }

    _isPreview() {
        return Boolean(this.viewContainer && this.viewContainer.closest('.preview-player'));
    }

    onInit() {
        if (!this.viewContainer || typeof document === 'undefined') return;
        this._destroyed = false;
        this.viewContainer.classList.add('abyss-stage');
        this.viewContainer.innerHTML = `
            <canvas class="abyss-canvas" aria-hidden="true"></canvas>
            <canvas class="abyss-chart-canvas" aria-hidden="true"></canvas>
            <div class="abyss-vignette" aria-hidden="true"></div>
            <div class="abyss-sector-badge" aria-hidden="true">
                <i class="abyss-sector-dot"></i>
                <span class="abyss-sector-text">ORBITAL · EVENT HORIZON</span>
            </div>
            <div class="abyss-lyric-plane shot-eclipse">
                <div class="abyss-line abyss-prev" aria-hidden="true"></div>
                <div class="abyss-line abyss-active"></div>
                <div class="abyss-line abyss-next" aria-hidden="true"></div>
            </div>
            <div class="abyss-subtitles" aria-hidden="true">
                <div class="abyss-romaji"></div>
                <div class="abyss-trans"></div>
            </div>
        `;
        this._canvas = this.viewContainer.querySelector('.abyss-canvas');
        this._chartCanvas = this.viewContainer.querySelector('.abyss-chart-canvas');
        this._sectorEl = this.viewContainer.querySelector('.abyss-sector-text');
        this._planeEl = this.viewContainer.querySelector('.abyss-lyric-plane');
        this._prevEl = this.viewContainer.querySelector('.abyss-prev');
        this._activeEl = this.viewContainer.querySelector('.abyss-active');
        this._nextEl = this.viewContainer.querySelector('.abyss-next');
        this._romaEl = this.viewContainer.querySelector('.abyss-romaji');
        this._transEl = this.viewContainer.querySelector('.abyss-trans');

        this._renderer = new AbyssWebGLRenderer(this._canvas);
        this._renderer.init();
        this._chart = new AbyssChartOverlay(this._chartCanvas);
        this._chart.init();
        this._refreshWorld();

        if (typeof ResizeObserver !== 'undefined') {
            this._ro = new ResizeObserver(() => this.handleResize());
            this._ro.observe(this.viewContainer);
        }

        const isPrev = this._isPreview();
        if (!isPrev && this.container) {
            this._onPtrMove = (e) => {
                const rect = this.container.getBoundingClientRect();
                if (!rect.width || !rect.height) return;
                this._ptrX = clamp(((e.clientX - rect.left) / rect.width - 0.5) * 2, -1, 1);
                this._ptrY = clamp((0.5 - (e.clientY - rect.top) / rect.height) * 2, -1, 1);
            };
            this._onPtrLeave = () => {
                this._ptrX = 0;
                this._ptrY = 0;
            };
            this.container.addEventListener('pointermove', this._onPtrMove, { passive: true });
            this.container.addEventListener('pointerleave', this._onPtrLeave, { passive: true });
        }

        if (typeof document !== 'undefined' && !isPrev) {
            const syncOcc = () => {
                if (this._destroyed) return;
                const occ = Boolean(document.hidden || (document.body && document.body.classList.contains('aria-hub-open')));
                if (occ === this._occluded) return;
                this._occluded = occ;
                if (occ && this.rafId) {
                    cancelAnimationFrame(this.rafId);
                    this.rafId = null;
                } else if (!occ && this.isRunning && !this.rafId) {
                    this._lastPerf = 0;
                    this._loop();
                }
            };
            this._onVis = syncOcc;
            document.addEventListener('visibilitychange', syncOcc);
            if (typeof MutationObserver !== 'undefined' && document.body) {
                this._hubMo = new MutationObserver(syncOcc);
                this._hubMo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
            }
            this._occluded = Boolean(document.hidden || (document.body && document.body.classList.contains('aria-hub-open')));
        }
    }

    _isSoftLow() {
        if (this._perfLow) return true;
        if (typeof window !== 'undefined' && window.__isSoftwareRenderer) return true;
        if (typeof document !== 'undefined') {
            const root = document.documentElement;
            const body = document.body;
            if ((root && root.classList.contains('is-software-renderer'))
                || (body && (body.classList.contains('perf-low') || body.classList.contains('perf-minimal')))) {
                return true;
            }
        }
        return false;
    }

    setPerfConfig(cfg = {}) {
        const v = cfg.vfx || {};
        const d = cfg.dimension || {};
        this._perfLow = Boolean(
            (v.renderScale !== undefined && v.renderScale <= 0.75)
            || d.shadowEnabled === false
            || (typeof window !== 'undefined' && window.__isSoftwareRenderer)
        );
        this.handleResize();
    }

    _refreshWorld() {
        const songData = typeof globalThis !== 'undefined' ? globalThis.currentSongData : null;
        this._world = resolveAbyssWorld(this.opts.abyssWorld, songData, this.aiData);
        if (!this.viewContainer) return;
        const w = this._world;
        const s = this.viewContainer.style;
        s.setProperty('--abyss-lit', w.lit);
        s.setProperty('--abyss-unlit', w.unlit);
        s.setProperty('--abyss-glow', w.glow);
        s.setProperty('--abyss-chroma-a', w.chromaA);
        s.setProperty('--abyss-chroma-b', w.chromaB);
        s.setProperty('--abyss-emotion', w.emotion);
        s.setProperty('--abyss-sub', w.sub);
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
        this._refreshWorld();
        this._activeRenderedIdx = -2;
        this._renderLines(this.lines.length > 0 ? 0 : -1);
    }

    onApplySettings(settings = {}) {
        const prevW = this.opts.abyssWorld;
        if (settings.abyssWorld !== undefined) this.opts.abyssWorld = String(settings.abyssWorld || 'auto');
        if (settings.abyssIntensity !== undefined) this.opts.abyssIntensity = clamp(Number(settings.abyssIntensity) || 1.0, 0.3, 1.6);
        if (settings.abyssReactive !== undefined) this.opts.abyssReactive = clamp(Number(settings.abyssReactive) || 1.0, 0, 1.8);
        if (settings.abyssDof !== undefined) this.opts.abyssDof = Boolean(settings.abyssDof);
        if (settings.abyssParticles !== undefined) this.opts.abyssParticles = Boolean(settings.abyssParticles);
        if (settings.showTranslation !== undefined) this.opts.showTranslation = Boolean(settings.showTranslation);
        if (settings.showRomaji !== undefined) this.opts.showRomaji = Boolean(settings.showRomaji);
        if (settings.fontSize !== undefined) {
            const fs = Number(settings.fontSize);
            this.opts.fontSize = Number.isFinite(fs) ? clamp(fs > 4 ? fs / 24 : fs, 0.65, 1.8) : 1.0;
        }
        if (settings.emotionGlow !== undefined) this.opts.emotionGlow = clamp(Number(settings.emotionGlow) || 12, 0, 30);

        if (this.viewContainer) {
            this.viewContainer.style.setProperty('--abyss-scale', String(this.opts.fontSize));
            this.viewContainer.classList.toggle('no-dof', !this.opts.abyssDof);
        }
        if (prevW !== this.opts.abyssWorld) this._refreshWorld();
        this._syncSubtitles(Math.max(0, this.activeLineIndex));
    }

    onResize(w, h) {
        const isSw = (typeof window !== 'undefined' && window.__isSoftwareRenderer)
            || (typeof document !== 'undefined' && document.documentElement && document.documentElement.classList.contains('is-software-renderer'));
        const maxDpr = isSw ? 0.65 : (this._isSoftLow() || this._isPreview() ? 0.85 : 1.25);
        if (this._renderer) this._renderer.resize(w, h, maxDpr);
        if (this._chart) this._chart.resize(w, h, isSw ? 0.65 : Math.min(1.5, maxDpr + 0.25));
    }

    onLineChange(idx) {
        this._pulse = 1.0;
        this._renderLines(idx);
        if (this._chart) {
            this._chart.emitBurst(0.5 - this._camTargetX * 0.22, 0.48, true);
        }
    }

    _renderLines(activeIdx) {
        if (!this._activeEl) return;
        if (activeIdx === this._activeRenderedIdx) return;
        this._activeRenderedIdx = activeIdx;
        this._units = [];
        this._unitEls = [];
        this._burstUnitIdx = -1;

        const shot = ABYSS_SHOTS[Math.max(0, activeIdx) % ABYSS_SHOTS.length];
        this._camTargetX = shot.camX;
        this._camTargetY = shot.camY;
        if (this._planeEl) {
            this._planeEl.className = `abyss-lyric-plane ${shot.cls}`;
        }
        if (this._sectorEl) {
            this._sectorEl.textContent = `${this._world.label} · ${shot.tag}`;
        }

        if (!this.lines || this.lines.length === 0 || activeIdx < 0) {
            const title = (typeof globalThis !== 'undefined' && globalThis.currentSongData?.title) || '星渊 · Abyss';
            if (this._prevEl) this._prevEl.textContent = '';
            if (this._nextEl) this._nextEl.textContent = '';
            this._activeEl.innerHTML = `<span class="abyss-unit is-lit"><span class="abyss-u-base">${esc(title)}</span><span class="abyss-u-lit" style="clip-path:inset(0 0% 0 0)">${esc(title)}</span></span>`;
            this._syncSubtitles(-1);
            return;
        }

        const prevLine = activeIdx > 0 ? this.lines[activeIdx - 1] : null;
        const curLine = this.lines[activeIdx];
        const nextLine = activeIdx + 1 < this.lines.length ? this.lines[activeIdx + 1] : null;
        if (this._prevEl) this._prevEl.textContent = prevLine ? getLineText(prevLine) : '';
        if (this._nextEl) this._nextEl.textContent = nextLine ? getLineText(nextLine) : '';

        const timing = getLineTiming(curLine, activeIdx, this.lines);
        this._units = buildUnits(curLine, timing.start, timing.end, this._emotionSet);
        this._activeEl.innerHTML = this._units.map((u, i) => {
            const txt = esc(u.text);
            const cls = u.isEmotion ? 'abyss-unit is-emotion' : 'abyss-unit';
            return `<span class="${cls}" data-u="${i}"><span class="abyss-u-base">${txt}</span><span class="abyss-u-lit">${txt}</span></span>`;
        }).join('');
        this._activeEl.classList.remove('is-entering');
        void this._activeEl.offsetWidth;
        this._activeEl.classList.add('is-entering');

        this._unitEls = Array.from(this._activeEl.querySelectorAll('.abyss-unit'));
        this._syncSubtitles(activeIdx);
    }

    _syncSubtitles(activeIdx) {
        if (!this._transEl || !this._romaEl) return;
        const line = activeIdx >= 0 && activeIdx < this.lines.length ? this.lines[activeIdx] : null;
        const trans = this.opts.showTranslation && line?.translation ? String(line.translation).trim() : '';
        const roma = this.opts.showRomaji && line?.romaji ? String(line.romaji).trim() : '';
        this._transEl.textContent = trans;
        this._transEl.style.display = trans ? '' : 'none';
        this._romaEl.textContent = roma;
        this._romaEl.style.display = roma ? '' : 'none';
    }

    onUpdate(timeMs, _timeSec, activeIdx) {
        if (activeIdx >= 0 && activeIdx !== this._activeRenderedIdx) {
            this._renderLines(activeIdx);
        }
        if (this._units.length === 0) return;

        let latestLit = -1;
        for (let i = 0; i < this._units.length; i++) {
            const u = this._units[i];
            const el = this._unitEls[i];
            if (!el) continue;
            const dur = Math.max(80, u.end - u.start);
            const p = clamp((timeMs - u.start) / dur, 0, 1);
            if (p > 0.05) latestLit = i;
            const litEl = el.querySelector('.abyss-u-lit');
            if (litEl) {
                const remain = p >= 0.995 ? '-0.36em' : `${((1 - p) * 100).toFixed(1)}%`;
                litEl.style.clipPath = `inset(-0.45em ${remain} -0.45em -0.24em)`;
            }
            el.classList.toggle('is-sweeping', p > 0.02 && p < 0.98);
            el.classList.toggle('is-lit', p >= 0.98);
        }

        if (latestLit > this._burstUnitIdx && this._chart) {
            this._burstUnitIdx = latestLit;
            const el = this._unitEls[latestLit];
            const u = this._units[latestLit];
            if (el && this.viewContainer) {
                const sr = this.viewContainer.getBoundingClientRect();
                const er = el.getBoundingClientRect();
                if (sr.width > 0 && sr.height > 0) {
                    this._chart.emitBurst(
                        (er.left + er.width * 0.5 - sr.left) / sr.width,
                        (er.top + er.height * 0.5 - sr.top) / sr.height,
                        Boolean(u?.isEmotion),
                    );
                }
            }
        }
    }

    _sampleAudio() {
        let b = 0, m = 0, t = 0;
        try {
            const an = typeof globalThis !== 'undefined' ? globalThis.playerAudioAnalyser : null;
            if (an && typeof an.getByteFrequencyData === 'function') {
                const len = Math.min(this._freqBuf.length, an.frequencyBinCount || 64);
                an.getByteFrequencyData(this._freqBuf);
                for (let i = 0; i < Math.min(6, len); i++) b += this._freqBuf[i];
                for (let i = 6; i < Math.min(22, len); i++) m += this._freqBuf[i];
                for (let i = 22; i < Math.min(48, len); i++) t += this._freqBuf[i];
                b /= Math.max(1, Math.min(6, len)) * 255;
                m /= Math.max(1, Math.min(16, Math.max(1, len - 6))) * 255;
                t /= Math.max(1, Math.min(26, Math.max(1, len - 22))) * 255;
            }
        } catch (e) {
            logCatch('abyss', e);
        }
        const scale = this.opts.abyssReactive;
        this._audio.bass += (b * scale - this._audio.bass) * 0.16;
        this._audio.mid += (m * scale - this._audio.mid) * 0.14;
        this._audio.treble += (t * scale - this._audio.treble) * 0.14;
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
        this._pulse = Math.max(0, this._pulse - dt * 1.15);

        this._camX += (this._camTargetX - this._camX) * Math.min(1, dt * 2.4);
        this._camY += (this._camTargetY - this._camY) * Math.min(1, dt * 2.4);
        this._ptrSmoothX += (this._ptrX - this._ptrSmoothX) * 0.07;
        this._ptrSmoothY += (this._ptrY - this._ptrSmoothY) * 0.07;
        this._sampleAudio();

        if (this._renderer) {
            this._renderer.render({
                time: this._elapsed,
                world: this._world,
                intensity: this.opts.abyssIntensity,
                bass: this._audio.bass,
                mid: this._audio.mid,
                treble: this._audio.treble,
                pulse: this._pulse,
                particles: this.opts.abyssParticles,
                pointerX: this._ptrSmoothX,
                pointerY: this._ptrSmoothY,
                camX: this._camX,
                camY: this._camY,
            });
        }
        if (this._chart) {
            this._chart.render({
                dt,
                time: this._elapsed,
                world: this._world,
                camX: this._camX,
                camY: this._camY,
                bass: this._audio.bass,
                freqBins: this._freqBuf,
                particles: this.opts.abyssParticles,
            });
        }
        this.rafId = requestAnimationFrame(() => this._loop());
    }

    destroy() {
        this._destroyed = true;
        if (this.rafId) {
            cancelAnimationFrame(this.rafId);
            this.rafId = null;
        }
        if (this.container) {
            if (this._onPtrMove) this.container.removeEventListener('pointermove', this._onPtrMove);
            if (this._onPtrLeave) this.container.removeEventListener('pointerleave', this._onPtrLeave);
        }
        if (this._ro) { this._ro.disconnect(); this._ro = null; }
        if (this._hubMo) { this._hubMo.disconnect(); this._hubMo = null; }
        if (this._onVis && typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', this._onVis);
        }
        /* ★ 必须先于 super.destroy() 释放 WebGL 着色器/纹理/上下文 */
        if (this._renderer) {
            this._renderer.destroy();
            this._renderer = null;
        }
        if (this._chart) {
            this._chart.destroy();
            this._chart = null;
        }
        this._units = [];
        this._unitEls = [];
        super.destroy();
    }
}
