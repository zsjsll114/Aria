/* 机械诗 · 刻度乐章。排版跟随乐句，机芯只占歌词留出的空位。 */
import { buildLineGraphemeTimeline } from '../../utils/lyrics/graphemeTiming.js';
import { VisualizerBase } from './VisualizerBase.js';
import { HorologyCanvasRenderer } from './automaton/horologyCanvas.js';
import { resolveAutomatonTheme } from './automaton/automatonThemes.js';
import { esc } from '../../utils/formatters.js';
import { logCatch } from '../../services/log.js';

const MONOGRAPH_COMPOSITIONS = [
    { cls: 'comp-west', side: 1 },
    { cls: 'comp-stair-west', side: 1, stair: true },
    { cls: 'comp-east', side: -1 },
    { cls: 'comp-monolith', side: 0 },
    { cls: 'comp-stair-east', side: -1, stair: true },
];

/* 乐段-语义机芯分镜选择器：用曲式角色与对仗镜像替代机械的 idx % 5 轮盘 */
export function pickMonographComposition(cue, idx, textLen) {
    if (!cue) {
        return MONOGRAPH_COMPOSITIONS[idx >= 0 ? (idx % MONOGRAPH_COMPOSITIONS.length) : 0];
    }
    /* 对仗/复沓双句：陀飞轮在西/东两翼精准镜像翻转，呼应呼告句式 */
    if ((cue.phraseRelation === 'parallel' || cue.phraseRelation === 'echo') && cue.pairGroupId >= 0) {
        const useStair = textLen >= 10 || (cue.pairGroupId % 2 === 1);
        if (useStair) {
            return cue.pairSlot === 1 ? MONOGRAPH_COMPOSITIONS[4] : MONOGRAPH_COMPOSITIONS[1];
        }
        return cue.pairSlot === 1 ? MONOGRAPH_COMPOSITIONS[2] : MONOGRAPH_COMPOSITIONS[0];
    }
    if (cue.sectionRole === 'chorus') {
        if (cue.isSectionEntry || cue.motionVector === 'expand' || cue.tension >= 0.88) {
            return MONOGRAPH_COMPOSITIONS[3]; /* comp-monolith 居中纪念碑 */
        }
        return (idx % 2 === 0) ? MONOGRAPH_COMPOSITIONS[1] : MONOGRAPH_COMPOSITIONS[4];
    }
    if (cue.sectionRole === 'prechorus') {
        return (cue.sectionId % 2 === 0) ? MONOGRAPH_COMPOSITIONS[1] : MONOGRAPH_COMPOSITIONS[4];
    }
    if (cue.sectionRole === 'bridge' || cue.sectionRole === 'outro' || cue.motionVector === 'still') {
        return (cue.sectionId % 2 === 0) ? MONOGRAPH_COMPOSITIONS[0] : MONOGRAPH_COMPOSITIONS[2];
    }
    /* 主歌在同一乐段内锁定锚向，仅长句平滑切换同侧阶梯双行，拒绝每句乱跳 */
    const westSide = (cue.sectionId % 2 === 0);
    if (textLen >= 13) return westSide ? MONOGRAPH_COMPOSITIONS[1] : MONOGRAPH_COMPOSITIONS[4];
    return westSide ? MONOGRAPH_COMPOSITIONS[0] : MONOGRAPH_COMPOSITIONS[2];
}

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

// 保留原文的空格、标点和组合字素，把逐词时间投回原文，而不是把词表直接连写。
const ideograph = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const trailing = /^[,.;:!?，、。；：！？…）”」』]+$/u;
export function buildEditorialUnits(line, start, end, emotionSet = new Set()) {
    const fullText = getLineText(line);
    const words = [];
    for (const word of Array.isArray(line?.words) ? line.words : []) {
        const text = String(word?.text ?? word?.word ?? '').trim();
        const startTime = Number(word?.start ?? word?.startTime);
        if (!text || !Number.isFinite(startTime)) continue;
        const e = Number(word.end ?? word.endTime);
        const duration = Number(word.duration);
        const endTime = e > startTime && Number.isFinite(e) ? e
            : startTime + (duration > 0 && Number.isFinite(duration) ? duration : 320);
        words.push({ text, startTime, endTime });
    }

    const timeline = buildLineGraphemeTimeline({ fullText, words, startTime: start, endTime: end });
    const units = [];
    // 英文、阿拉伯文等按词连排。标点跟随前一字，不在行首悬空。
    for (const { char, startTime, endTime } of timeline) {
        const isSpace = /^\s+$/u.test(char);
        const prev = units.at(-1);
        const join = prev && !prev.isSpace && !isSpace && (
            trailing.test(char) || (!ideograph.test(char) && !ideograph.test(prev.text) && !trailing.test(prev.text))
        );
        if (join) {
            prev.text += char;
            if (endTime > startTime) prev.end = Math.max(prev.end, endTime);
        } else {
            units.push({ text: char, start: startTime, end: Math.max(startTime + 1, endTime), isSpace, isEmotion: false });
        }
    }

    // 连续印章只匹配完整词，不把 light 误盖在 flight 或 I 上。
    if (emotionSet.size) {
        const terms = [...emotionSet].filter(Boolean).sort((a, b) => b.length - a.length);
        for (let i = 0; i < units.length; i++) {
            const u = units[i];
            if (u.isSpace) continue;
            const token = u.text.toLowerCase().replace(/[,.;:!?，、。；：！？…）”」』]+$/u, '');
            u.isEmotion = emotionSet.has(token);
            if (!ideograph.test(token)) continue;
            const term = terms.find((kw) => kw.length > token.length && kw.startsWith(token)
                && kw.length <= 8 && fullText.includes(kw));
            if (!term) continue;
            let j = i, merged = u.text;
            while (j + 1 < units.length && merged.length < term.length) merged += units[++j].text;
            if (merged !== term || j === i) continue;
            u.text = merged;
            u.end = units[j].end;
            u.isEmotion = true;
            units.splice(i + 1, j - i);
        }
    }
    return units;
}

export function chooseMovement(cue, comp) {
    if (comp.side === 0) return 'duet';
    if (cue?.sectionRole === 'bridge' || cue?.sectionRole === 'outro' || cue?.motionVector === 'still') return 'pendulum';
    if (comp.stair || cue?.phraseRelation === 'parallel' || cue?.phraseRelation === 'echo') return 'escapement';
    return 'dial';
}

// 每次换句/变更版心按实测字宽断行。分配均衡的每行目标，避免末行单字或标点。
export function editorialRows(units, widths, width, stair) {
    const total = widths.reduce((sum, n) => sum + n, 0);
    const targetRows = Math.max(stair && total > width * 0.74 ? 2 : 1, Math.ceil(total / (width * 1.20)));
    const rows = [];
    let first = 0;
    let remaining = total;
    for (let n = targetRows; n > 1 && first < units.length - 1; n--) {
        const goal = remaining / n;
        let score = Infinity, cut = -1, used = 0, advance = 0;
        for (let i = first; i < units.length - 1; i++) {
            advance += widths[i];
            if (units[i].isSpace || advance < goal * 0.48) continue;
            if (advance > goal * 1.5 && cut !== -1) break;
            const space = units[i + 1].isSpace;
            const punctuation = /[,.;:!?，、。；：！？…]$/u.test(units[i].text);
            const cost = Math.abs(advance - goal) - (punctuation ? 0.43 : space ? 0.08 : 0) * goal;
            if (cost < score) {
                score = cost;
                cut = i + (space ? 2 : 1);
                used = advance + (space ? widths[i + 1] : 0);
            }
        }
        if (cut <= first || cut >= units.length) break;
        rows.push([first, cut]);
        first = cut;
        remaining -= used;
    }
    rows.push([first, units.length]);
    return rows;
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
        this._unitProgress = [];
        this._unitGeom = [];
        this._emotionSet = new Set();
        this._freqBuf = new Uint8Array(64);
        this._audioBass = 0;
        this._impulse = 0;
        this._timeSec = 0;
        this._durationSec = 180;
        this._wordProgress = 0;
        this._markers = [];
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
        this._preview = this._isPreview();
        this._reduceMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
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
        this._timeSec = 0;
        this._wordProgress = 0;
        this._updateClock(0);
        this._activeRenderedIdx = -2;
        this._renderPlate(this.lines.length > 0 ? 0 : -1, false);
    }

    onApplySettings(settings = {}) {
        const prevT = this.opts.automatonTheme;
        const gears = this.opts.automatonGears;
        if (settings.automatonTheme !== undefined) this.opts.automatonTheme = String(settings.automatonTheme || 'auto');
        if (settings.automatonFlapSpeed !== undefined) this.opts.automatonFlapSpeed = clamp(Number(settings.automatonFlapSpeed) || 1.0, 0.4, 2.0);
        if (Number.isFinite(Number(settings.automatonGears))) this.opts.automatonGears = clamp(Number(settings.automatonGears), 0, 1.5);
        if (settings.automatonLens !== undefined) this.opts.automatonLens = Boolean(settings.automatonLens);
        if (settings.automatonTelemetry !== undefined) this.opts.automatonTelemetry = Boolean(settings.automatonTelemetry);
        if (settings.showTranslation !== undefined) this.opts.showTranslation = Boolean(settings.showTranslation);
        if (settings.showRomaji !== undefined) this.opts.showRomaji = Boolean(settings.showRomaji);
        if (settings.fontSize !== undefined) {
            const fs = Number(settings.fontSize);
            this.opts.fontSize = Number.isFinite(fs) ? clamp(fs > 4 ? fs / 24 : fs, 0.65, 1.8) : 1.0;
        }
        if (Number.isFinite(Number(settings.emotionGlow))) this.opts.emotionGlow = clamp(Number(settings.emotionGlow), 0, 30);

        if (this.viewContainer) {
            this.viewContainer.style.setProperty('--auto-glow', this.opts.emotionGlow + 'px');
            this.viewContainer.style.setProperty('--auto-scale', String(this.opts.fontSize));
            this.viewContainer.style.setProperty('--auto-enter-dur', `${(0.32 / this.opts.automatonFlapSpeed).toFixed(2)}s`);
            if (this._telemetryEl) this._telemetryEl.style.display = this.opts.automatonTelemetry ? '' : 'none';
            if (this._vernierEl && !this.opts.automatonLens) this._vernierEl.style.opacity = '0';
        }
        if (prevT !== this.opts.automatonTheme) this._refreshTheme();
        this._syncSubtitles(this._activeRenderedIdx);
        if (gears !== this.opts.automatonGears) this.handleResize();
        else this._fitPlate();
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

    // 仅换句、改字号或调整窗口时测量。固定列宽下，先适配跨行，再退让超长词。
    _fitPlate() {
        const hero = this._heroEl;
        const block = this._monographEl;
        const field = this._stageFieldEl;
        if (!hero || !field || !block) return;
        hero.style.removeProperty('font-size');
        block.classList.remove('is-tight');
        const avail = field.clientHeight;
        const width = hero.clientWidth;
        if (!width || !avail) return;
        let px = Number.parseFloat(getComputedStyle(hero).fontSize);
        if (this._unitEls.length) {
            const widths = this._unitEls.map((el, i) => {
                const u = this._units[i];
                if (u.isSpace) return px * 0.30;
                return el.getBoundingClientRect().width + (u.isEmotion ? px * 0.07 : 0);
            });
            const ranges = editorialRows(this._units, widths, width, this._comp.stair);
            const rows = ranges.map(([first, last], i) => {
                const row = document.createElement('div');
                row.className = i % 2 ? 'auto-line-row auto-row-b' : 'auto-line-row auto-row-a';
                row.append(...this._unitEls.slice(first, last));
                return row;
            });
            hero.replaceChildren(...rows);
            // 适配斜阶第二行缩进；不能依赖右对齐时会忽略左侧溢出的 scrollWidth。
            let ratio = 1;
            for (let i = 0; i < rows.length; i++) {
                const [first, last] = ranges[i];
                const style = getComputedStyle(rows[i]);
                const use = widths.slice(first, last).reduce((sum, n) => sum + n, 0);
                const free = width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
                ratio = Math.min(ratio, free / Math.max(1, use));
            }
            if (ratio < 1) {
                px = Math.max(10, Math.floor(px * ratio * 0.987));
                hero.style.fontSize = px + 'px';
            }
        }

        const maxHeight = avail - 8;
        if (block.offsetHeight > maxHeight) block.classList.add('is-tight');
        if (block.offsetHeight > maxHeight) {
            const free = maxHeight - (block.offsetHeight - hero.offsetHeight);
            px = Math.max(10, Math.floor(px * free / Math.max(1, hero.offsetHeight)));
            hero.style.fontSize = px + 'px';
        }
        this._cacheUnitGeometry();
    }

    _cacheUnitGeometry() {
        this._unitGeom = [];
        if (!this._heroEl || !this._unitEls.length) return;
        const host = this._heroEl.parentElement;
        if (!host) return;
        this._rtl = getComputedStyle(this._heroEl).direction === 'rtl';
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
        this._unitGeom = [];

        const total = this.lines.length;
        const cue = idx >= 0 ? this.getLineDirection(idx) : null;
        const rawLineLen = (idx >= 0 && this.lines[idx]) ? getLineText(this.lines[idx]).length : 0;
        const comp = pickMonographComposition(cue, idx, rawLineLen);
        this._comp = comp;
        this._movement = chooseMovement(cue, comp);

        if (this._stageFieldEl) {
            for (const c of MONOGRAPH_COMPOSITIONS) {
                this._stageFieldEl.classList.remove(c.cls);
            }
            this._stageFieldEl.classList.add(comp.cls);
        }

        const numStr = idx >= 0 ? String(idx + 1).padStart(2, '0') : '00';
        const totStr = String(Math.max(0, total)).padStart(2, '0');
        const roleBadge = cue
            ? (cue.phraseRelation === 'parallel' || cue.phraseRelation === 'echo'
                ? ' · PAIR'
                : (cue.sectionRole === 'chorus' ? ' · CHORUS'
                    : (cue.sectionRole === 'prechorus' ? ' · PRE'
                        : (cue.sectionRole === 'bridge' ? ' · BRIDGE' : ''))))
            : '';
        if (this._figTagEl) this._figTagEl.textContent = `FIG. ${numStr}${roleBadge}`;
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
            this._markers = [];
            this._unitEls = [];
            this._unitProgress = [];
            this._heroEl.className = 'auto-hero-lines is-idle';
            this._heroEl.dir = 'auto';
            this._heroEl.innerHTML = `<div class="auto-line-row"><span class="auto-unit is-idle-glyph">${esc(title)}</span></div>`;
            if (this._vernierEl) this._vernierEl.style.opacity = '0';
            this._syncSubtitles(-1);
            this._fitPlate();
            return;
        }

        const line = this.lines[idx];
        const { start, end } = getLineTiming(line, idx, this.lines);
        let lineEmotionSet = this._emotionSet;
        if (cue && cue.focalWord) {
            const fw = cue.focalWord.trim().toLowerCase();
            if (fw && !lineEmotionSet.has(fw)) {
                lineEmotionSet = new Set(lineEmotionSet);
                lineEmotionSet.add(fw);
            }
        }
        const units = buildEditorialUnits(line, start, end, lineEmotionSet);
        this._wordProgress = 0;
        this._unitProgress = [];
        this._units = units;
        // 刻度不是装饰：各词的起音在同一句的表圈上有各自的定位销。
        const first = units[0]?.start ?? start;
        const span = units.length ? Math.max(1, units.at(-1).end - first) : 1;
        this._markers = units.filter((u) => !u.isSpace).map((u) => ({
            at: clamp((u.start - first) / span, 0, 1),
            strong: u.isEmotion,
        }));

        const textLen = units.reduce((a, u) => a + u.text.length, 0);
        const sizeCls = textLen > 44 ? 'is-long-line' : (textLen > 22 ? 'is-medium-line' : (textLen <= 3 ? 'is-held' : 'is-short-line'));

        const buildSpan = (u, i) => {
            if (u.isSpace) {
                return `<span class="auto-unit is-space" data-u="${i}"> </span>`;
            }
            const emoCls = u.isEmotion ? ' is-emotion' : '';
            const safe = esc(u.text);
            return `<span class="auto-unit${emoCls}" data-u="${i}"><span class="auto-u-base">${safe}</span>${u.isEmotion ? `<span class="auto-u-lit" aria-hidden="true">${safe}</span>` : ''}</span>`;
        };

        this._heroEl.className = 'auto-hero-lines ' + sizeCls;
        this._heroEl.dir = 'auto';
        this._heroEl.innerHTML = `<div class="auto-line-row">${units.map(buildSpan).join('')}</div>`;

        this._unitEls = Array.from(this._heroEl.querySelectorAll('.auto-unit'));
        this._syncSubtitles(idx);
        this._fitPlate();
        if (animate) {
            this._impulse = Math.min(1.3, this._impulse + 0.85);
            // 每次换句重建行节点，使用新行的 CSS 入场；不让旧回调清空下一句。
            for (const row of this._heroEl.children) row.classList.add('is-entering');
        }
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
            if (!el) continue;
            if (u.isSpace) continue;

            const span = Math.max(1, u.end - u.start);
            const p = clamp((timeMs - u.start) / span, 0, 1);
            if (p > 0) curLitIdx = i;
            if (this._unitProgress[i] === p) continue;
            this._unitProgress[i] = p;
            const pct = (p * 100).toFixed(1);
            const f = (p > 0.005 && p < 0.995) ? '9%' : '0%';
            if (!this._unitPct) this._unitPct = [];
            if (!this._unitState) this._unitState = [];
            if (this._unitPct[i] !== pct) {
                this._unitPct[i] = pct;
                el.style.setProperty('--p', `${pct}%`);
            }
            if (this._unitF?.[i] !== f) {
                if (!this._unitF) this._unitF = [];
                this._unitF[i] = f;
                el.style.setProperty('--f', f);
            }
            const nextState = p >= 1 ? 2 : (p > 0 ? 1 : 0);
            if (this._unitState[i] !== nextState) {
                this._unitState[i] = nextState;
                el.classList.toggle('is-active', nextState === 1);
                el.classList.toggle('is-done', nextState === 2);
            }
        }

        if (this._vernierEl) {
            if (!this.opts.automatonLens || curLitIdx < 0) {
                if (this._vernierOp !== '0') {
                    this._vernierOp = '0';
                    this._vernierEl.style.opacity = '0';
                }
            } else {
                if (!this._unitGeom.length) this._cacheUnitGeometry();
                const g = this._unitGeom[curLitIdx];
                if (g && g.w > 0) {
                    const u = this._units[curLitIdx];
                    const p = clamp((timeMs - u.start) / Math.max(1, u.end - u.start), 0, 1);
                    const px = (g.x + g.w * (this._rtl ? 1 - p : p)).toFixed(1);
                    const py = (g.y + g.h + 2).toFixed(1);
                    const op = p >= 1 ? '0' : '1';
                    if (this._vernierOp !== op) {
                        this._vernierOp = op;
                        this._vernierEl.style.opacity = op;
                    }
                    const tr = `translate3d(${px}px, ${py}px, 0)`;
                    if (this._vernierTr !== tr) {
                        this._vernierTr = tr;
                        this._vernierEl.style.transform = tr;
                    }
                }
            }
        }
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

    _renderCurrentFrame(dt = 0) {
        if (!this._horology) return;
        this._horology.render({
            dt, time: this._elapsed, theme: this._theme,
            complexity: this.opts.automatonGears,
            low: this._perfLow || this._preview,
            audioBass: this._audioBass,
            impulse: this._posterLocked || this._reduceMotion?.matches ? 0 : this._impulse,
            progress: clamp(this._timeSec / Math.max(1, this._durationSec || 180), 0, 1),
            side: this._comp.side,
            movement: this._movement,
            wordProgress: this._wordProgress,
            markers: this._markers,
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

        this._activeRenderedIdx = -2;
        this._renderPlate(idx, false);
        if (this.lines[idx]) {
            const { end } = getLineTiming(this.lines[idx], idx, this.lines);
            this._timeSec = end / 1000;
            this._updateClock(this._timeSec);
            this._updateKaraoke(Infinity);
        }
        // 海报读取普通实色文本，避免导出器无法还原 background-clip:text。
        this._heroEl.classList.add('is-poster');
        if (this._vernierEl) this._vernierEl.style.opacity = '0';
        this._renderCurrentFrame();

        return () => {
            this._posterLocked = false;
            if (this._destroyed) return;
            this._timeSec = prevTimeSec;
            this._updateClock(prevTimeSec);
            this._activeRenderedIdx = -2;
            this._renderPlate(prevIdx, false);
            this._updateKaraoke(prevTimeSec * 1000);
            this._renderCurrentFrame();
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
        const box = this._horology.resize(w, h, maxDpr, this._isPreview());
        if (!box) return;
        this.viewContainer.style.setProperty('--auto-frame-inset', [box.top, box.right, box.bottom, box.left].map((n) => n + 'px').join(' '));
        const noGears = this.opts.automatonGears <= 0.06;
        this.viewContainer.style.setProperty('--auto-watch-height', (noGears ? 0 : box.watchHeight) + 'px');
        this.viewContainer.classList.toggle('is-stacked', box.stacked || noGears);
        this.viewContainer.classList.toggle('is-compact', box.compact);
        this._fitPlate();
        this._renderCurrentFrame();
    }

    _sampleAudio(dt) {
        let bass = 0;
        try {
            const g = typeof globalThis !== 'undefined' ? globalThis : null;
            const an = g ? (g.playerAudioAnalyser || g.audioAnalyser || g.analyser || null) : null;
            if (an && typeof an.getByteFrequencyData === 'function') {
                an.getByteFrequencyData(this._freqBuf);
                let sum = 0;
                for (let i = 0; i < 10; i++) sum += this._freqBuf[i];
                bass = sum / (10 * 255);
            }
        } catch (e) {
            logCatch('automaton', e);
        }
        const mf = this.musicalFrame;
        if (mf) {
            const effBass = Math.max(bass, clamp(mf.bass * 0.78 + mf.vocalSustain * 0.34, 0, 1)) * (1 - clamp(mf.restDepth || 0, 0, 1) * 0.42);
            bass = effBass;
            if (mf.beatKick > 0.22) {
                this._impulse = Math.max(this._impulse, mf.beatKick * 1.15);
            }
        }
        const k = Math.min(1, dt * 8);
        this._audioBass += (bass - this._audioBass) * k;
        this._impulse = Math.max(0, this._impulse - dt * 2.2);
    }

    _loop() {
        if (!this.isRunning || this._destroyed || this._occluded) return;
        this.rafId = requestAnimationFrame((now) => {
            if (!this.isRunning || this._destroyed || this._occluded) return;
            if (this._posterLocked || (this._perfLow && now - this._lastPerf < 30)) {
                this._loop();
                return;
            }
            const rawDt = this._lastPerf ? Math.min(0.05, Math.max(0.001, (now - this._lastPerf) / 1000)) : 0.016;
            this._lastPerf = now;
            const mf = this.musicalFrame;
            const cue = mf ? mf.cue : this.getLineDirection(this.activeLineIndex);
            const rest = mf ? clamp(mf.restDepth || 0, 0, 1) : 0;
            /* 乐段张力驱动陀飞轮运转速率：桥段/留白沉静慢行，蓄力加速，副歌高能共振 */
            const roleSpeed = cue
                ? (cue.sectionRole === 'chorus' ? 1.65 : (cue.sectionRole === 'prechorus' ? 1.32 : (cue.sectionRole === 'bridge' || cue.motionVector === 'still' ? 0.58 : 1.0)))
                : 1.0;
            const dt = this._reduceMotion?.matches ? 0 : rawDt * roleSpeed * (1 - rest * 0.87);
            this._elapsed += dt;

            this._sampleAudio(rawDt);
            this._renderCurrentFrame(dt);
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
        this._unitProgress = [];
        this._unitGeom = [];
        this._markers = [];
        super.destroy();
    }
}
