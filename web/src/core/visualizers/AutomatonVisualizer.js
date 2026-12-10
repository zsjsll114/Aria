/* ============================================================
 * AutomatonVisualizer.js — 「机械诗 · Automaton v4」精密制表图纸 × 尼尔/高定工业画册
 *
 * 视觉重构哲学（彻底摒弃车站小方块翻页墙，对齐《尼尔：机械纪元》YoRHa 制图美学 × Aria「画册/活字」）：
 *   1. 底层 HorologyCanvasRenderer 渲染博物馆档案制图底板、45° 建筑剖面斜线、破框巨型专利齿轮爆炸图、
 *      阿基米德谐振游丝，以及连接「齿轮枢轴 ↔ 当前歌词排版区」的工程尺寸引线；
 *   2. 5 套非对称高定画册分镜（西锚巨字 / 东锚巨字 / 西阶梯错落双行 / 东阶梯错落双行 / 居中纪念碑）
 *      逐句流转，与破框制表结构严密咬合、零碰撞；
 *   3. 巨幅排印 + 逐字墨水精扫 + 尼尔风实色反白印章高亮 AI 情感词 + 游标卡尺读取指针；
 *   4. 零廉价发光球、零每帧 layout thrash，虚拟机软渲染稳跑 60fps+。
 * ============================================================ */
import { VisualizerBase } from './VisualizerBase.js';
import { HorologyCanvasRenderer } from './automaton/horologyCanvas.js';
import { resolveAutomatonTheme } from './automaton/automatonThemes.js';
import { esc } from '../../utils/formatters.js';
import { logCatch } from '../../services/log.js';

const MONOGRAPH_COMPOSITIONS = [
    { cls: 'comp-west', mechX: 0.80, mechY: 0.50, lyricX: 0.55, lyricY: 0.49, stair: false },
    { cls: 'comp-stair-west', mechX: 0.79, mechY: 0.34, lyricX: 0.56, lyricY: 0.57, stair: true },
    { cls: 'comp-east', mechX: 0.20, mechY: 0.50, lyricX: 0.45, lyricY: 0.49, stair: false },
    { cls: 'comp-monolith', mechX: 0.50, mechY: 0.88, lyricX: 0.50, lyricY: 0.62, stair: false },
    { cls: 'comp-stair-east', mechX: 0.21, mechY: 0.64, lyricX: 0.44, lyricY: 0.41, stair: true },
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
    return { start: Number.isFinite(start) ? start : 0, end: Math.max((Number.isFinite(start) ? start : 0) + 1, end) };
}

function buildEditorialUnits(line, lineStart, lineEnd, emotionSet) {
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
            raw.push({
                text: wt,
                start: Number.isFinite(ws) ? ws : lineStart,
                end: Number.isFinite(we) && we > ws ? we : ws + 260,
            });
        }
    } else {
        const isLatin = text.includes(' ') && !/[\u4e00-\u9fff\u3040-\u30ff]/.test(text);
        const parts = [];
        if (isLatin) {
            for (const p of text.split(/(\s+)/)) {
                if (p.length > 0) parts.push(p);
            }
        } else {
            // 将命中 AI 情感词的多字短语合并为连续印章词元（如「回响」「时间」），避免单字割裂
            const sortedEms = [...emotionSet].filter((k) => k.length >= 2).sort((a, b) => b.length - a.length);
            const lower = text.toLowerCase();
            let pos = 0;
            while (pos < text.length) {
                let matched = '';
                for (const kw of sortedEms) {
                    if (lower.startsWith(kw, pos)) {
                        matched = text.slice(pos, pos + kw.length);
                        break;
                    }
                }
                if (matched) {
                    parts.push(matched);
                    pos += matched.length;
                } else {
                    parts.push(text[pos]);
                    pos += 1;
                }
            }
        }
        const totalChars = Math.max(1, text.length);
        const span = Math.max(400, lineEnd - lineStart);
        let acc = 0;
        for (const p of parts) {
            const s = lineStart + (acc / totalChars) * span;
            acc += p.length;
            const e = lineStart + (acc / totalChars) * span;
            raw.push({ text: p, start: s, end: Math.max(s + 40, e) });
        }
    }

    return raw.map((u) => {
        const clean = u.text.trim().toLowerCase();
        const isSpace = /^\s+$/.test(u.text);
        const isEmotion = !isSpace && clean.length > 0 && emotionSet.size > 0
            && [...emotionSet].some((kw) => clean.includes(kw) || kw.includes(clean));
        return { ...u, isSpace, isEmotion };
    });
}

function findSplitIndex(units, preferStair) {
    const totalLen = units.reduce((acc, u) => acc + u.text.length, 0);
    const hasCjk = units.some((u) => /[\u4e00-\u9fff\u3040-\u30ff]/.test(u.text));
    const threshold = preferStair ? (hasCjk ? 7 : 15) : (hasCjk ? 12 : 26);
    if (units.length < 4 || totalLen < threshold) return -1;

    const target = totalLen * (preferStair ? 0.46 : 0.50);
    let acc = 0;
    let bestIdx = -1;
    let bestScore = Infinity;

    for (let i = 0; i < units.length - 1; i++) {
        acc += units[i].text.length;
        if (acc < totalLen * 0.28 || acc > totalLen * 0.74) continue;
        const dist = Math.abs(acc - target);
        const cur = units[i].text;
        const nxt = units[i + 1].text;
        let bonus = 0;
        if (/[，,、。；;：:！？!?·—\s]$/.test(cur)) bonus -= 4.5;
        if (units[i + 1].isSpace) bonus -= 5.0;
        if (/^[，,、。；;：:！？!?]/.test(nxt)) bonus += 8.0;
        const score = dist + bonus;
        if (score < bestScore) {
            bestScore = score;
            bestIdx = units[i + 1].isSpace ? i + 2 : i + 1;
        }
    }
    if (bestIdx <= 0 || bestIdx >= units.length) return -1;
    return bestIdx;
}

export class AutomatonVisualizer extends VisualizerBase {
    constructor(container, options = {}) {
        super(container, options);
        this.opts = {
            automatonTheme: 'auto',
            automatonFlapSpeed: 1.0,
            automatonGears: 1.0,
            automatonLens: true,
            automatonTelemetry: true,
            showTranslation: true,
            showRomaji: true,
            fontSize: 1.0,
            emotionGlow: 10,
        };
        this._horology = null;
        this._canvas = null;
        this._stageFieldEl = null;
        this._monographEl = null;
        this._figTagEl = null;
        this._trackTitleEl = null;
        this._trackArtistEl = null;
        this._telemetryEl = null;
        this._clockEl = null;
        this._indexEl = null;
        this._plateTagEl = null;
        this._caliberEl = null;
        this._ghostNumEl = null;
        this._prevLineEl = null;
        this._heroEl = null;
        this._vernierEl = null;
        this._subWrapEl = null;
        this._romaEl = null;
        this._transEl = null;
        this._nextLineEl = null;

        this._theme = resolveAutomatonTheme('auto');
        this._comp = MONOGRAPH_COMPOSITIONS[0];
        this._activeRenderedIdx = -2;
        this._units = [];
        this._unitEls = [];
        this._unitLitEls = [];
        this._unitGeom = [];
        this._lastLitIdx = -1;
        this._emotionSet = new Set();
        this._freqBuf = new Uint8Array(64);
        this._audioBass = 0;
        this._impulse = 0;
        this._timeSec = 0;
        this._durationSec = 180;
        this._wordProgress = 0;
        this._elapsed = 0;
        this._lastPerf = 0;
        this._lastClockSec = -1;
        this._occluded = false;
        this._perfLow = false;
        this._destroyed = false;
        this._ro = null;
        this._hubMo = null;
        this._onVis = null;
    }

    getModeId() {
        return 'automaton';
    }

    _isPreview() {
        return Boolean(this.viewContainer && this.viewContainer.closest('.preview-player'));
    }

    onInit() {
        if (!this.viewContainer || typeof document === 'undefined') return;
        this._destroyed = false;
        this.viewContainer.classList.add('auto-stage');
        this.viewContainer.innerHTML = `
            <canvas class="auto-canvas" aria-hidden="true"></canvas>
            <div class="auto-plate-frame">
                <header class="auto-plate-head">
                    <div class="auto-head-left">
                        <span class="auto-fig-stamp">FIG. 01</span>
                        <span class="auto-track-title">AUTOMATON</span>
                        <span class="auto-track-sep">/</span>
                        <span class="auto-track-artist">ARIA</span>
                    </div>
                    <div class="auto-head-telemetry" aria-hidden="true">
                        <span class="auto-mono-clock">00:00</span>
                        <span class="auto-mono-sep">·</span>
                        <span class="auto-mono-idx">00 / 00</span>
                    </div>
                </header>

                <main class="auto-draft-field comp-west">
                    <article class="auto-monograph-block">
                        <div class="auto-ghost-plate" aria-hidden="true">01</div>
                        <div class="auto-context-prev" aria-hidden="true"></div>
                        <div class="auto-hero-stage">
                            <div class="auto-hero-lines"></div>
                            <div class="auto-vernier-pin" aria-hidden="true"></div>
                        </div>
                        <div class="auto-sub-block" aria-hidden="true">
                            <span class="auto-sub-accent-rule"></span>
                            <div class="auto-sub-lines">
                                <div class="auto-romaji"></div>
                                <div class="auto-trans"></div>
                            </div>
                        </div>
                        <div class="auto-context-next" aria-hidden="true"></div>
                    </article>
                </main>

                <footer class="auto-plate-foot" aria-hidden="true">
                    <span class="auto-foot-plate">PLATE IV · ATELIER VELLUM</span>
                    <span class="auto-foot-caliber">CAL. ARIA-28800 // HOROLOGY MONOGRAPH</span>
                </footer>
            </div>
        `;

        this._canvas = this.viewContainer.querySelector('.auto-canvas');
        this._figTagEl = this.viewContainer.querySelector('.auto-fig-stamp');
        this._trackTitleEl = this.viewContainer.querySelector('.auto-track-title');
        this._trackArtistEl = this.viewContainer.querySelector('.auto-track-artist');
        this._telemetryEl = this.viewContainer.querySelector('.auto-head-telemetry');
        this._clockEl = this.viewContainer.querySelector('.auto-mono-clock');
        this._indexEl = this.viewContainer.querySelector('.auto-mono-idx');
        this._stageFieldEl = this.viewContainer.querySelector('.auto-draft-field');
        this._monographEl = this.viewContainer.querySelector('.auto-monograph-block');
        this._ghostNumEl = this.viewContainer.querySelector('.auto-ghost-plate');
        this._prevLineEl = this.viewContainer.querySelector('.auto-context-prev');
        this._heroEl = this.viewContainer.querySelector('.auto-hero-lines');
        this._vernierEl = this.viewContainer.querySelector('.auto-vernier-pin');
        this._subWrapEl = this.viewContainer.querySelector('.auto-sub-block');
        this._romaEl = this.viewContainer.querySelector('.auto-romaji');
        this._transEl = this.viewContainer.querySelector('.auto-trans');
        this._nextLineEl = this.viewContainer.querySelector('.auto-context-next');
        this._plateTagEl = this.viewContainer.querySelector('.auto-foot-plate');
        this._caliberEl = this.viewContainer.querySelector('.auto-foot-caliber');

        this._horology = new HorologyCanvasRenderer(this._canvas);
        this._horology.init();
        this._refreshTheme();
        this._syncTrackHeader();
        this._renderPlate(-1, false);

        if (typeof ResizeObserver !== 'undefined') {
            this._ro = new ResizeObserver(() => this.handleResize());
            this._ro.observe(this.viewContainer);
        }

        const isPrev = this._isPreview();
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

    _syncTrackHeader() {
        const song = typeof globalThis !== 'undefined' ? globalThis.currentSongData : null;
        const title = String(song?.title || song?.song || 'AUTOMATON').trim();
        const artist = String(song?.artist || song?.singer || 'ARIA').trim();
        if (this._trackTitleEl) this._trackTitleEl.textContent = title;
        if (this._trackArtistEl) this._trackArtistEl.textContent = artist;
    }

    setPerfConfig(cfg = {}) {
        const v = cfg.vfx || {};
        const d = cfg.dimension || {};
        const isSw = Boolean(
            (typeof window !== 'undefined' && window.__isSoftwareRenderer)
            || (typeof document !== 'undefined' && document.documentElement && document.documentElement.classList.contains('is-software-renderer'))
        );
        this._perfLow = Boolean(isSw || (v.renderScale !== undefined && v.renderScale <= 0.75) || d.shadowEnabled === false);
        this.handleResize();
    }

    _refreshTheme() {
        const songData = typeof globalThis !== 'undefined' ? globalThis.currentSongData : null;
        this._theme = resolveAutomatonTheme(this.opts.automatonTheme, songData, this.aiData);
        if (!this.viewContainer) return;
        const t = this._theme;
        const s = this.viewContainer.style;
        s.setProperty('--auto-paper-a', t.paperA);
        s.setProperty('--auto-paper-b', t.paperB);
        s.setProperty('--auto-ink', t.ink);
        s.setProperty('--auto-ink-dim', t.inkDim);
        s.setProperty('--auto-ink-muted', t.inkMuted);
        s.setProperty('--auto-ghost-ink', t.ghostInk);
        s.setProperty('--auto-draft-line', t.draftLine);
        s.setProperty('--auto-draft-strong', t.draftStrong);
        s.setProperty('--auto-accent', t.accent);
        s.setProperty('--auto-accent-soft', t.accentSoft);
        s.setProperty('--auto-emo-bg', t.emotionBg);
        s.setProperty('--auto-emo-ink', t.emotionInk);
        s.setProperty('--auto-call-bg', t.callBlockBg);
        s.setProperty('--auto-call-ink', t.callBlockInk);

        this.viewContainer.classList.toggle('is-light-dial', Boolean(t.isLight));
        this.viewContainer.classList.toggle('is-nixie', Boolean(t.nixieGlow));
        if (this.container) {
            this.container.classList.toggle('auto-light-dial', Boolean(t.isLight));
        }
        if (this._plateTagEl) this._plateTagEl.textContent = t.plateTag || t.label;
        if (this._caliberEl) this._caliberEl.textContent = t.caliber || 'CAL. ARIA-28800';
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
        const last = this.lines[this.lines.length - 1];
        this._durationSec = last ? ((Number(last.end || last.start || last.time || 0) + 4000) / 1000) : 180;
        this._refreshTheme();
        this._syncTrackHeader();
        this._activeRenderedIdx = -2;
        this._renderPlate(this.lines.length > 0 ? 0 : -1, false);
    }

    onApplySettings(settings = {}) {
        const prevT = this.opts.automatonTheme;
        if (settings.automatonTheme !== undefined) this.opts.automatonTheme = String(settings.automatonTheme || 'auto');
        if (settings.automatonFlapSpeed !== undefined) this.opts.automatonFlapSpeed = clamp(Number(settings.automatonFlapSpeed) || 1.0, 0.4, 2.0);
        if (settings.automatonGears !== undefined) this.opts.automatonGears = clamp(Number(settings.automatonGears) || 1.0, 0, 1.5);
        if (settings.automatonLens !== undefined) this.opts.automatonLens = Boolean(settings.automatonLens);
        if (settings.automatonTelemetry !== undefined) this.opts.automatonTelemetry = Boolean(settings.automatonTelemetry);
        if (settings.showTranslation !== undefined) this.opts.showTranslation = Boolean(settings.showTranslation);
        if (settings.showRomaji !== undefined) this.opts.showRomaji = Boolean(settings.showRomaji);
        if (settings.fontSize !== undefined) {
            const fs = Number(settings.fontSize);
            this.opts.fontSize = Number.isFinite(fs) ? clamp(fs > 4 ? fs / 24 : fs, 0.65, 1.8) : 1.0;
        }
        if (settings.emotionGlow !== undefined) this.opts.emotionGlow = clamp(Number(settings.emotionGlow) || 10, 0, 30);

        if (this.viewContainer) {
            this.viewContainer.style.setProperty('--auto-scale', String(this.opts.fontSize));
            this.viewContainer.style.setProperty('--auto-enter-dur', `${(0.54 / this.opts.automatonFlapSpeed).toFixed(2)}s`);
            if (this._telemetryEl) this._telemetryEl.style.display = this.opts.automatonTelemetry ? '' : 'none';
            if (this._vernierEl && !this.opts.automatonLens) this._vernierEl.style.opacity = '0';
        }
        if (prevT !== this.opts.automatonTheme) this._refreshTheme();
        this._syncSubtitles(Math.max(0, this.activeLineIndex));
    }

    _syncSubtitles(idx) {
        const line = idx >= 0 ? this.lines[idx] : null;
        const roma = (this.opts.showRomaji && line?.romaji) ? String(line.romaji).trim() : '';
        const trans = (this.opts.showTranslation && line?.translation) ? String(line.translation).trim() : '';
        if (this._romaEl) {
            this._romaEl.textContent = roma;
            this._romaEl.style.display = roma ? '' : 'none';
        }
        if (this._transEl) {
            this._transEl.textContent = trans;
            this._transEl.style.display = trans ? '' : 'none';
        }
        if (this._subWrapEl) {
            this._subWrapEl.style.display = (roma || trans) ? '' : 'none';
        }
    }

    _cacheUnitGeometry() {
        this._unitGeom = [];
        if (!this._heroEl || !this._unitEls.length) return;
        const host = this._heroEl.parentElement;
        if (!host) return;
        const hostRect = host.getBoundingClientRect();
        if (hostRect.width <= 0) return;
        for (let i = 0; i < this._unitEls.length; i++) {
            const el = this._unitEls[i];
            const r = el.getBoundingClientRect();
            this._unitGeom.push({
                x: r.left - hostRect.left,
                y: r.top - hostRect.top,
                w: r.width,
                h: r.height,
            });
        }
    }

    _renderPlate(idx, animate) {
        if (!this._heroEl) return;
        if (idx === this._activeRenderedIdx) return;
        this._activeRenderedIdx = idx;
        this._lastLitIdx = -1;
        this._unitGeom = [];

        const total = this.lines.length;
        const compIdx = idx >= 0 ? (idx % MONOGRAPH_COMPOSITIONS.length) : 0;
        const comp = MONOGRAPH_COMPOSITIONS[compIdx];
        this._comp = comp;

        if (this._stageFieldEl) {
            for (const c of MONOGRAPH_COMPOSITIONS) {
                this._stageFieldEl.classList.remove(c.cls);
            }
            this._stageFieldEl.classList.add(comp.cls);
        }

        const numStr = idx >= 0 ? String(idx + 1).padStart(2, '0') : '00';
        const totStr = String(Math.max(0, total)).padStart(2, '0');
        if (this._figTagEl) this._figTagEl.textContent = `FIG. ${numStr}`;
        if (this._ghostNumEl) this._ghostNumEl.textContent = numStr;
        if (this._indexEl) this._indexEl.textContent = `${numStr} / ${totStr}`;

        const prevText = idx > 0 ? getLineText(this.lines[idx - 1]) : '';
        const nextText = (idx >= 0 && idx + 1 < total) ? getLineText(this.lines[idx + 1]) : '';
        if (this._prevLineEl) {
            this._prevLineEl.textContent = prevText ? `←  ${prevText}` : '';
            this._prevLineEl.style.display = prevText ? '' : 'none';
        }
        if (this._nextLineEl) {
            this._nextLineEl.textContent = nextText ? `→  ${nextText}` : '';
            this._nextLineEl.style.display = nextText ? '' : 'none';
        }

        if (idx < 0 || !this.lines[idx]) {
            const sd = typeof globalThis !== 'undefined' ? globalThis.currentSongData : null;
            const title = String(sd?.title || sd?.song || 'AUTOMATON').trim();
            this._units = [];
            this._unitEls = [];
            this._unitLitEls = [];
            this._heroEl.className = 'auto-hero-lines is-idle';
            this._heroEl.innerHTML = `<div class="auto-line-row"><span class="auto-unit is-idle-glyph">${esc(title)}</span></div>`;
            if (this._vernierEl) this._vernierEl.style.opacity = '0';
            this._syncSubtitles(-1);
            return;
        }

        const line = this.lines[idx];
        const { start, end } = getLineTiming(line, idx, this.lines);
        const units = buildEditorialUnits(line, start, end, this._emotionSet);
        this._units = units;

        const textLen = units.reduce((a, u) => a + u.text.length, 0);
        const splitAt = findSplitIndex(units, comp.stair);
        const sizeCls = textLen > 24 ? 'is-long-line' : (textLen > 14 ? 'is-medium-line' : 'is-short-line');

        const buildSpan = (u, i) => {
            if (u.isSpace) {
                return `<span class="auto-unit is-space" data-u="${i}"> </span>`;
            }
            const emoCls = u.isEmotion ? ' is-emotion' : '';
            const safe = esc(u.text);
            return `<span class="auto-unit${emoCls}" data-u="${i}"><span class="auto-u-base">${safe}</span><span class="auto-u-lit" aria-hidden="true">${safe}</span></span>`;
        };

        let html = '';
        if (splitAt > 0) {
            const row1 = units.slice(0, splitAt).map((u, i) => buildSpan(u, i)).join('');
            const row2 = units.slice(splitAt).map((u, j) => buildSpan(u, splitAt + j)).join('');
            html = `<div class="auto-line-row auto-row-a">${row1}</div><div class="auto-line-row auto-row-b">${row2}</div>`;
        } else {
            const row = units.map((u, i) => buildSpan(u, i)).join('');
            html = `<div class="auto-line-row auto-row-a">${row}</div>`;
        }

        this._heroEl.className = `auto-hero-lines ${sizeCls}${animate ? ' is-entering' : ''}`;
        this._heroEl.innerHTML = html;

        this._unitEls = Array.from(this._heroEl.querySelectorAll('.auto-unit'));
        this._unitLitEls = this._unitEls.map((el) => el.querySelector('.auto-u-lit'));

        if (animate) {
            this._impulse = Math.min(1.3, this._impulse + 0.85);
            requestAnimationFrame(() => {
                if (this._destroyed || !this._heroEl) return;
                this._heroEl.classList.remove('is-entering');
                this._cacheUnitGeometry();
            });
        } else {
            requestAnimationFrame(() => {
                if (this._destroyed) return;
                this._cacheUnitGeometry();
            });
        }

        this._syncSubtitles(idx);
    }

    _updateClock(timeSec) {
        const s = Math.max(0, Math.floor(timeSec));
        if (s === this._lastClockSec) return;
        this._lastClockSec = s;
        if (!this._clockEl) return;
        const mm = String(Math.floor(s / 60)).padStart(2, '0');
        const ss = String(s % 60).padStart(2, '0');
        this._clockEl.textContent = `${mm}:${ss}`;
    }

    _updateKaraoke(timeMs) {
        if (!this._units.length || !this._unitEls.length) {
            this._wordProgress = 0;
            return;
        }
        const firstStart = this._units[0].start;
        const lastEnd = this._units[this._units.length - 1].end;
        this._wordProgress = clamp((timeMs - firstStart) / Math.max(1, lastEnd - firstStart), 0, 1);

        let curLitIdx = -1;
        for (let i = 0; i < this._units.length; i++) {
            const u = this._units[i];
            const el = this._unitEls[i];
            const lit = this._unitLitEls[i];
            if (!el) continue;
            if (u.isSpace) continue;

            const span = Math.max(1, u.end - u.start);
            const p = clamp((timeMs - u.start) / span, 0, 1);
            const pct = (p * 100).toFixed(1);
            const f = (p > 0.005 && p < 0.995) ? '9%' : '0%';
            el.style.setProperty('--p', `${pct}%`);
            el.style.setProperty('--f', f);
            if (lit) {
                lit.style.setProperty('--p', `${pct}%`);
            }
            const isActive = p > 0 && p < 1;
            const isDone = p >= 1;
            el.classList.toggle('is-active', isActive);
            el.classList.toggle('is-done', isDone);
            if (isActive || isDone) curLitIdx = i;
        }

        if (this._vernierEl) {
            if (!this.opts.automatonLens || curLitIdx < 0) {
                this._vernierEl.style.opacity = '0';
            } else {
                if (!this._unitGeom.length) this._cacheUnitGeometry();
                const g = this._unitGeom[curLitIdx];
                if (g && g.w > 0) {
                    const u = this._units[curLitIdx];
                    const p = clamp((timeMs - u.start) / Math.max(1, u.end - u.start), 0, 1);
                    const px = g.x + g.w * p;
                    this._vernierEl.style.opacity = '1';
                    // 游标指针稳贴于基线下方滑行，绝不横切字形笔画
                    this._vernierEl.style.transform = `translate3d(${px.toFixed(1)}px, ${(g.y + g.h + 2).toFixed(1)}px, 0)`;
                }
            }
        }
        this._lastLitIdx = curLitIdx;
    }

    onLineChange(index) {
        if (this._posterLocked) return;
        this._renderPlate(index, true);
    }

    onUpdate(timeMs, timeSec) {
        if (this._posterLocked) return;
        const ms = Number.isFinite(timeMs) ? timeMs : 0;
        this._timeSec = Number.isFinite(timeSec) ? timeSec : (ms / 1000);
        this._updateClock(this._timeSec);
        if (this.activeLineIndex >= 0 && this.activeLineIndex !== this._activeRenderedIdx) {
            this._renderPlate(this.activeLineIndex, true);
        }
        this._updateKaraoke(ms);
    }

    _renderCurrentFrame() {
        if (!this._horology) return;
        const dur = Math.max(1, this._durationSec || 180);
        const prog = clamp((this._timeSec || 0) / dur, 0, 1);
        const c = this._comp || MONOGRAPH_COMPOSITIONS[0];
        this._horology.render({
            dt: 0.016,
            time: this._elapsed || 1.2,
            theme: this._theme,
            complexity: this.opts.automatonGears,
            audioBass: this._audioBass || 0.25,
            audioBins: this._freqBuf,
            impulse: this._impulse || 0.2,
            progress: prog,
            wordProgress: this._wordProgress || 1,
            anchorX: c.gearX,
            anchorY: c.gearY,
            anchorR: c.gearR,
        });
    }

    /** 海报抓帧前将机械诗定格在目标句完整显形状态（禁用 is-entering 淡入与 background-clip:text 透明丢失） */
    stageForPoster(targetLineIndex) {
        if (!this.viewContainer || !this._heroEl) return null;
        this._posterLocked = true;
        const prevIdx = this._activeRenderedIdx;
        const prevTimeSec = this._timeSec || 0;
        const idx = (Number.isInteger(targetLineIndex) && targetLineIndex >= 0 && targetLineIndex < this.lines.length)
            ? targetLineIndex
            : Math.max(0, Math.min(this.lines.length - 1, Number(this.activeLineIndex) || 0));

        this._activeRenderedIdx = -1;
        this._renderPlate(idx, false);
        this._heroEl.classList.remove('is-entering');
        const prevHeroOp = this._heroEl.style.opacity;
        const prevHeroTf = this._heroEl.style.transform;
        this._heroEl.style.opacity = '1';
        this._heroEl.style.transform = 'none';

        if (idx >= 0 && this.lines[idx]) {
            const { start, end } = getLineTiming(this.lines[idx], idx, this.lines);
            this._timeSec = end / 1000;
            this._updateClock(this._timeSec);
            this._wordProgress = 1;
        }

        const cs = typeof getComputedStyle === 'function' ? getComputedStyle(this.viewContainer) : null;
        const inkColor = (cs && cs.getPropertyValue('--auto-ink').trim()) || '#ece8df';
        const emoInkColor = (cs && cs.getPropertyValue('--auto-emo-ink').trim()) || '#111111';

        const saved = [];
        for (const el of this._unitEls) {
            if (!el || el.classList.contains('is-space')) continue;
            el.classList.add('is-done');
            el.classList.remove('is-active');
            el.style.setProperty('--p', '100%');
            el.style.setProperty('--f', '0%');
            const base = el.querySelector('.auto-u-base');
            const lit = el.querySelector('.auto-u-lit');
            const isEmo = el.classList.contains('is-emotion');
            if (base && !isEmo) {
                saved.push([base, base.style.color, base.style.backgroundImage, base.style.webkitBackgroundClip, base.style.backgroundClip]);
                base.style.color = inkColor;
                base.style.backgroundImage = 'none';
                base.style.webkitBackgroundClip = 'border-box';
                base.style.backgroundClip = 'border-box';
            }
            if (lit && isEmo) {
                saved.push([lit, lit.style.color, lit.style.clipPath, '', '']);
                lit.style.setProperty('--p', '100%');
                lit.style.clipPath = 'none';
                lit.style.color = emoInkColor;
            }
        }
        if (this._vernierEl) this._vernierEl.style.opacity = '0';
        this._renderCurrentFrame();

        return () => {
            this._posterLocked = false;
            this._heroEl.style.opacity = prevHeroOp;
            this._heroEl.style.transform = prevHeroTf;
            for (const [node, col, bgOrClip, wkClip, stdClip] of saved) {
                node.style.color = col;
                if (node.classList.contains('auto-u-lit')) {
                    node.style.clipPath = bgOrClip;
                } else {
                    node.style.backgroundImage = bgOrClip;
                    node.style.webkitBackgroundClip = wkClip;
                    node.style.backgroundClip = stdClip;
                }
            }
            this._timeSec = prevTimeSec;
            this._activeRenderedIdx = -1;
            const restoreIdx = (Number.isInteger(prevIdx) && prevIdx >= 0 && prevIdx < this.lines.length)
                ? prevIdx : this.activeLineIndex;
            if (restoreIdx >= 0) this._renderPlate(restoreIdx, false);
        };
    }

    start() {
        super.start();
        this._lastPerf = 0;
        this.handleResize();
        if (!this._occluded && !this.rafId) this._loop();
    }

    stop() {
        super.stop();
    }

    onResize(w, h) {
        if (!this._horology) return;
        const maxDpr = this._perfLow ? 1.0 : 1.5;
        this._horology.resize(w, h, maxDpr);
        this._unitGeom = [];
    }

    _sampleAudio(dt) {
        let bass = 0;
        try {
            const an = typeof globalThis !== 'undefined' ? globalThis.analyser : null;
            if (an && typeof an.getByteFrequencyData === 'function') {
                an.getByteFrequencyData(this._freqBuf);
                let sum = 0;
                for (let i = 0; i < 10; i++) sum += this._freqBuf[i];
                bass = sum / (10 * 255);
            }
        } catch (e) {
            logCatch('automaton', e);
        }
        const k = Math.min(1, dt * 8);
        this._audioBass += (bass - this._audioBass) * k;
        this._impulse = Math.max(0, this._impulse - dt * 2.2);
    }

    _loop() {
        if (!this.isRunning || this._destroyed || this._occluded) return;
        this.rafId = requestAnimationFrame((now) => {
            if (!this.isRunning || this._destroyed || this._occluded) return;
            const dt = this._lastPerf ? Math.min(0.05, Math.max(0.001, (now - this._lastPerf) / 1000)) : 0.016;
            this._lastPerf = now;
            this._elapsed += dt;

            this._sampleAudio(dt);
            const dur = Math.max(1, this._durationSec || 180);
            const prog = clamp(this._timeSec / dur, 0, 1);

            if (this._horology) {
                const c = this._comp || MONOGRAPH_COMPOSITIONS[0];
                this._horology.render({
                    dt,
                    time: this._elapsed,
                    theme: this._theme,
                    complexity: this.opts.automatonGears,
                    audioBass: this._audioBass,
                    audioBins: this._freqBuf,
                    impulse: this._impulse,
                    progress: prog,
                    mechAnchorX: c.mechX,
                    mechAnchorY: c.mechY,
                    lyricAnchorX: c.lyricX,
                    lyricAnchorY: c.lyricY,
                    wordProgress: this._wordProgress,
                });
            }
            this._loop();
        });
    }

    destroy() {
        this._destroyed = true;
        this.stop();
        if (this._ro) {
            this._ro.disconnect();
            this._ro = null;
        }
        if (this._hubMo) {
            this._hubMo.disconnect();
            this._hubMo = null;
        }
        if (this._onVis && typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', this._onVis);
            this._onVis = null;
        }
        if (this._horology) {
            this._horology.destroy();
            this._horology = null;
        }
        if (this.container) {
            this.container.classList.remove('auto-light-dial');
        }
        this._unitEls = [];
        this._unitLitEls = [];
        this._unitGeom = [];
        super.destroy();
    }
}
