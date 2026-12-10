/* ============================================================
 * SumiVisualizer.js — 「浮墨 · Sumi」宋画留白山水 × 刻宋诗行 × 金石白文印
 *
 * 极度克制，计白当黑，动静相生：
 *   1. WebGL2 生宣毛细渗墨与宋画远山江影（展卷缓行平滑视差 + 声韵岚雾呼吸 + 逐字渗墨云气）；
 *   2. 黄金偏置非对称构图：竖排中文立轴（点字刻宋 + 低一格错落双阙）与横排手卷/斜体衬线英文；
 *   3. 完整书法动效链：
 *      - 离场「散墨归岚」：旧句化作墨岚轻飘消融，并向生宣注入余墨晕染；
 *      - 进场「落纸成形」：逐字/逐词错峰落纸、墨线自绘、译文轻浮；
 *      - 歌唱「逐字润墨」：60fps 连续 --ink-p 毛笔运笔柔边渐染（竖排自上而下、横排自左向右）+ 对应落点 WebGL2 渗墨；
 *      - 落款「吟罢钤印」：手按石印沉落入纸，行末收束时触发朱砂余韵微温。
 * ============================================================ */
import { VisualizerBase } from './VisualizerBase.js';
import { SumiFluidRenderer } from './sumi/sumiRenderer.js';
import { resolveSumiPalette, isCjkDominant } from './sumi/sumiPalettes.js';
import { esc } from '../../utils/formatters.js';
import { logCatch } from '../../services/log.js';

const SEAL_TEXTS = ['浮墨', '雅音', '松烟', '清韵', '云声', '知音'];
const PUNCT_BREAK_RE = /^[，,。；;！？!?、·—\s]+$/;
const CJK_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;
const LATIN_WORD_RE = /[A-Za-zÀ-ÖØ-öø-ÿ0-9]/;
const BILINGUAL_TOKEN_RE = /(\s+|[A-Za-zÀ-ÖØ-öø-ÿ0-9]+(?:['’\-][A-Za-zÀ-ÖØ-öø-ÿ0-9]+)*|[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]|[^\sA-Za-zÀ-ÖØ-öø-ÿ0-9\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]+)/g;

let _sumiInstanceSeq = 0;

function clamp(v, a, b) {
    return Math.min(b, Math.max(a, v));
}

function getLineText(line) {
    return String(line?.original || line?.text || '').trim();
}

function isLineLatinDominant(text) {
    if (!text) return false;
    let cjk = 0;
    let latin = 0;
    for (const ch of text) {
        if (CJK_RE.test(ch)) cjk++;
        else if (/[A-Za-zÀ-ÖØ-öø-ÿ]/.test(ch)) latin++;
    }
    return latin >= 2 && cjk === 0;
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

/** 导出供单测验证的中英双语分词函数 */
export function tokenizeSumiText(text) {
    const str = String(text || '');
    if (!str) return [];
    const raw = str.match(BILINGUAL_TOKEN_RE) || [];
    const tokens = [];
    for (const piece of raw) {
        if (/^\s+$/.test(piece)) {
            tokens.push({ text: ' ', isSpace: true });
        } else if (
            tokens.length > 0 &&
            !tokens[tokens.length - 1].isSpace &&
            /^[,.;:!?'"’”)\]]+$/.test(piece) &&
            LATIN_WORD_RE.test(tokens[tokens.length - 1].text)
        ) {
            tokens[tokens.length - 1].text += piece;
        } else {
            tokens.push({ text: piece, isSpace: false });
        }
    }
    return tokens;
}

/** 导出供单测验证的逐词构建函数（保留英文词间空格、修复未含空格的 word 数组、自动拆长英文短语） */
export function buildSumiLineUnits(line, lineStart, lineEnd, emotionSet = new Set()) {
    const text = getLineText(line);
    if (!text) return [];
    const words = Array.isArray(line?.words) && line.words.length > 0 ? line.words : null;
    const rawUnits = [];

    if (words) {
        for (const w of words) {
            const rawText = String(w.text ?? w.word ?? '');
            if (!rawText) continue;
            const ws = Number(w.start ?? w.startTime ?? lineStart);
            const we = Number(w.end ?? w.endTime ?? (ws + (Number(w.duration) || 320)));
            const safeStart = Number.isFinite(ws) ? ws : lineStart;
            const safeEnd = Number.isFinite(we) && we > safeStart ? we : safeStart + 260;

            const subTokens = tokenizeSumiText(rawText);
            const nonSpaceCount = subTokens.filter((t) => !t.isSpace).length || 1;
            const span = Math.max(80, safeEnd - safeStart);
            let wordOrder = 0;

            for (const tok of subTokens) {
                if (tok.isSpace) {
                    if (rawUnits.length > 0 && !rawUnits[rawUnits.length - 1].isSpace) {
                        rawUnits.push({ text: ' ', isSpace: true, start: safeStart, end: safeStart });
                    }
                    continue;
                }
                const prev = rawUnits[rawUnits.length - 1];
                if (prev && !prev.isSpace && LATIN_WORD_RE.test(prev.text.slice(-1)) && LATIN_WORD_RE.test(tok.text[0])) {
                    rawUnits.push({ text: ' ', isSpace: true, start: safeStart, end: safeStart });
                }
                const s0 = safeStart + (wordOrder / nonSpaceCount) * span;
                const s1 = safeStart + ((wordOrder + 1) / nonSpaceCount) * span;
                wordOrder++;
                rawUnits.push({
                    text: tok.text,
                    isSpace: false,
                    start: s0,
                    end: Math.max(s0 + 60, s1),
                });
            }
        }
        while (rawUnits.length > 0 && rawUnits[0].isSpace) rawUnits.shift();
        while (rawUnits.length > 0 && rawUnits[rawUnits.length - 1].isSpace) rawUnits.pop();
    } else {
        const tokens = tokenizeSumiText(text);
        const nonSpaceTotal = tokens.filter((t) => !t.isSpace).length || 1;
        const span = Math.max(400, lineEnd - lineStart);
        const step = span / nonSpaceTotal;
        let wordIdx = 0;
        for (const tok of tokens) {
            if (tok.isSpace) {
                rawUnits.push({ text: ' ', isSpace: true, start: lineStart + wordIdx * step, end: lineStart + wordIdx * step });
            } else {
                rawUnits.push({
                    text: tok.text,
                    isSpace: false,
                    start: lineStart + wordIdx * step,
                    end: lineStart + (wordIdx + 1) * step,
                });
                wordIdx++;
            }
        }
    }

    return rawUnits.map((u, idx) => {
        if (u.isSpace) return { ...u, isEmotion: false, idx };
        const clean = u.text.trim().toLowerCase().replace(/^[,.;:!?'"’”]+|[,.;:!?'"’”]+$/g, '');
        const isEmotion = clean.length > 0 && emotionSet.size > 0 && [...emotionSet].some((kw) => clean.includes(kw) || kw.includes(clean));
        return { ...u, isEmotion, idx };
    });
}

/** 竖排长句智能分上下两阙（不触山、不断裂） */
function splitPoeticCouplet(units) {
    const visible = (units || []).filter((u) => !u.isSpace);
    if (visible.length < 9) return null;
    if (visible.some((u) => LATIN_WORD_RE.test(u.text) && u.text.length >= 3)) return null;

    const midStart = Math.floor(units.length * 0.30);
    const midEnd = Math.ceil(units.length * 0.72);
    let breakIdx = -1;
    for (let i = midStart; i <= midEnd && i < units.length; i++) {
        const t = units[i].text.trim();
        if (units[i].isSpace || !t || PUNCT_BREAK_RE.test(t)) {
            breakIdx = i;
            break;
        }
    }
    if (breakIdx >= 2 && breakIdx <= units.length - 3) {
        return {
            upper: units.slice(0, breakIdx),
            lower: units.slice(breakIdx + 1),
        };
    }
    if (units.length >= 11) {
        const mid = Math.ceil(units.length / 2);
        return {
            upper: units.slice(0, mid),
            lower: units.slice(mid),
        };
    }
    return null;
}

export class SumiVisualizer extends VisualizerBase {
    constructor(container, options = {}) {
        super(container, options);
        this.opts = {
            sumiPalette: 'auto',
            sumiLayout: 'auto',
            sumiBleed: 0.75,
            sumiGold: 0.72,
            sumiLandscape: true,
            sumiSeal: true,
            showTranslation: true,
            showRomaji: true,
            fontSize: 1.0,
            emotionGlow: 10,
        };
        this._sealFilterId = `sumiSealCarve${++_sumiInstanceSeq}`;
        this._renderer = null;
        this._canvas = null;
        this._scrollEl = null;
        this._ghostLayer = null;
        this._ghostTimer = null;
        this._palette = resolveSumiPalette('auto');
        this._isVertical = true;
        this._activeRenderedIdx = -2;
        this._activeTiming = { start: 0, end: 4000 };
        this._unitEls = [];
        this._unitLastInkP = [];
        this._units = [];
        this._droppedUnitIdx = -1;
        this._sealCadenceFired = false;
        this._emotionSet = new Set();
        this._freqBuf = new Uint8Array(64);
        this._audioSmooth = 0;
        this._scrollPan = 0;
        this._linePanOffset = 0;
        this._lastPerf = 0;
        this._elapsed = 0;
        this._ambientDropTimer = 0;
        this._ptrX = 0;
        this._ptrY = 0;
        this._ptrSmoothX = 0;
        this._ptrSmoothY = 0;
        this._lastPtrDropAt = 0;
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
        return 'sumi';
    }

    _isPreview() {
        return Boolean(this.viewContainer && this.viewContainer.closest('.preview-player'));
    }

    onInit() {
        if (!this.viewContainer || typeof document === 'undefined') return;
        this._destroyed = false;
        this.viewContainer.classList.add('sumi-stage');
        const fid = this._sealFilterId;
        this.viewContainer.innerHTML = `
            <canvas class="sumi-canvas" aria-hidden="true"></canvas>
            <svg class="sumi-svg-defs" width="0" height="0" aria-hidden="true" focusable="false">
                <defs>
                    <filter id="${fid}" x="-10%" y="-10%" width="120%" height="120%">
                        <feTurbulence type="fractalNoise" baseFrequency="0.14" numOctaves="2" seed="11" result="stone"/>
                        <feDisplacementMap in="SourceGraphic" in2="stone" scale="1.05" xChannelSelector="R" yChannelSelector="G"/>
                    </filter>
                </defs>
            </svg>
            <div class="sumi-ghost-layer" aria-hidden="true"></div>
            <div class="sumi-scroll-frame">
                <div class="sumi-scroll-body"></div>
            </div>
        `;
        this._canvas = this.viewContainer.querySelector('.sumi-canvas');
        this._ghostLayer = this.viewContainer.querySelector('.sumi-ghost-layer');
        this._scrollEl = this.viewContainer.querySelector('.sumi-scroll-body');

        const isPrev = this._isPreview();
        this._renderer = new SumiFluidRenderer(this._canvas);
        this._renderer.init(isPrev);

        this._refreshPalette();
        this._resolveLayoutMode();

        this._renderer.injectDrop(0.30, 0.38, 0.14, 0.44, 0.50);
        this._renderer.injectDrop(0.64, 0.44, 0.13, 0.36, 0.54);

        if (typeof ResizeObserver !== 'undefined') {
            this._ro = new ResizeObserver(() => this.handleResize());
            this._ro.observe(this.viewContainer);
        }

        if (!isPrev && this.container) {
            this._onPtrMove = (e) => {
                const rect = this.container.getBoundingClientRect();
                if (!rect.width || !rect.height) return;
                const nx = clamp((e.clientX - rect.left) / rect.width, 0, 1);
                const ny = clamp((e.clientY - rect.top) / rect.height, 0, 1);
                this._ptrX = (nx - 0.5) * 2;
                this._ptrY = (0.5 - ny) * 2;
                const now = performance.now();
                if (this._renderer && now - this._lastPtrDropAt > 110) {
                    this._lastPtrDropAt = now;
                    this._renderer.injectDrop(nx, ny, 0.058, 0.32, 0.62);
                }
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

    setPerfConfig(cfg = {}) {
        const v = cfg.vfx || {};
        const d = cfg.dimension || {};
        const isSw = (typeof window !== 'undefined' && window.__isSoftwareRenderer)
            || (typeof document !== 'undefined' && document.documentElement && document.documentElement.classList.contains('is-software-renderer'));
        this._perfLow = Boolean(isSw || (v.renderScale !== undefined && v.renderScale <= 0.75) || d.shadowEnabled === false);
        this.handleResize();
    }

    _refreshPalette() {
        const songData = typeof globalThis !== 'undefined' ? globalThis.currentSongData : null;
        this._palette = resolveSumiPalette(this.opts.sumiPalette, songData, this.aiData);
        if (!this.viewContainer) return;
        const p = this._palette;
        const s = this.viewContainer.style;
        const paperGlow = `rgba(${Math.round(p.paper[0] * 255)}, ${Math.round(p.paper[1] * 255)}, ${Math.round(p.paper[2] * 255)}, ${p.isLight ? 0.88 : 0.74})`;
        s.setProperty('--sumi-lit', p.textLit);
        s.setProperty('--sumi-unlit', p.textUnlit);
        s.setProperty('--sumi-sub', p.textSub);
        s.setProperty('--sumi-emotion', p.emotionColor);
        s.setProperty('--sumi-seal', p.seal);
        s.setProperty('--sumi-seal-ink', p.sealInk || (p.isLight ? '#f4eee2' : '#f5efe6'));
        s.setProperty('--sumi-paper-glow', paperGlow);
        s.setProperty('--sumi-bar-bg', p.barBg);
        s.setProperty('--sumi-bar-border', p.barBorder);
        s.setProperty('--sumi-bar-ink', p.barInk);
        this.viewContainer.classList.toggle('is-light-paper', p.isLight);
        if (this.container) {
            this.container.classList.toggle('sumi-light-paper', p.isLight);
        }
    }

    _resolveLayoutMode(activeLineText = '') {
        const pref = this.opts.sumiLayout || 'auto';
        const lineIsLatin = Boolean(activeLineText && isLineLatinDominant(activeLineText));
        if (pref === 'horizontal') this._isVertical = false;
        else if (lineIsLatin) this._isVertical = false;
        else if (pref === 'vertical') this._isVertical = this.lines.length > 0 ? isCjkDominant(this.lines) : true;
        else this._isVertical = this.lines.length > 0 ? isCjkDominant(this.lines) : true;
        if (this.viewContainer) {
            this.viewContainer.classList.toggle('is-vertical', this._isVertical);
            this.viewContainer.classList.toggle('is-horizontal', !this._isVertical);
        }
    }

    _clearLeavingGhost() {
        if (this._ghostTimer) {
            clearTimeout(this._ghostTimer);
            this._ghostTimer = null;
        }
        if (this._ghostLayer) {
            this._ghostLayer.innerHTML = '';
        }
    }

    /** 散墨归岚：将离场旧句提升为绝对定位残影柔和化岚，并向生宣注入两道轻透余墨 */
    _spawnLeavingGhost() {
        if (!this._scrollEl || !this._ghostLayer || !this.viewContainer || this._perfLow) return;
        const oldPoem = this._scrollEl.querySelector('.sumi-poem');
        if (!oldPoem) return;
        const stageRect = this.viewContainer.getBoundingClientRect();
        const poemRect = oldPoem.getBoundingClientRect();
        if (!stageRect.width || !stageRect.height || !poemRect.width || !poemRect.height) return;

        this._clearLeavingGhost();

        const ghost = oldPoem.cloneNode(true);
        // 清理残影上的主选择器类，保证任何时刻舞台上只有当前一句持有 .sumi-line / .sumi-seal-stamp
        ghost.querySelectorAll('.sumi-line').forEach((el) => {
            el.classList.remove('sumi-line', 'is-active');
            el.classList.add('sumi-ghost-line');
        });
        ghost.querySelectorAll('.sumi-seal-stamp').forEach((el) => {
            el.classList.remove('sumi-seal-stamp', 'is-stamped', 'is-cadence');
            el.classList.add('sumi-ghost-seal');
        });
        ghost.classList.remove('sumi-poem');
        ghost.classList.add('sumi-poem-leaving', this._isVertical ? 'is-leave-vert' : 'is-leave-horiz');
        ghost.style.left = `${poemRect.left - stageRect.left}px`;
        ghost.style.top = `${poemRect.top - stageRect.top}px`;
        ghost.style.width = `${poemRect.width}px`;
        ghost.style.height = `${poemRect.height}px`;
        this._ghostLayer.appendChild(ghost);

        if (this._renderer) {
            const cx = (poemRect.left + poemRect.width * 0.5 - stageRect.left) / stageRect.width;
            const cy = (poemRect.top + poemRect.height * 0.5 - stageRect.top) / stageRect.height;
            this._renderer.injectDrop(cx - 0.04, cy, 0.11, 0.42, 0.45);
            this._renderer.injectDrop(cx + 0.05, cy - 0.03, 0.095, 0.34, 0.55);
        }

        this._ghostTimer = setTimeout(() => {
            this._clearLeavingGhost();
        }, 760);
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
        this._clearLeavingGhost();
        this._refreshPalette();
        this._resolveLayoutMode(this.lines[0] ? getLineText(this.lines[0]) : '');
        this._activeRenderedIdx = -2;
        this._droppedUnitIdx = -1;
        this._sealCadenceFired = false;
        this._linePanOffset = 0;
        if (this._renderer) {
            this._renderer.clearInk();
            this._renderer.injectDrop(0.30, 0.38, 0.14, 0.42, 0.48);
            this._renderer.injectDrop(0.64, 0.44, 0.13, 0.36, 0.52);
        }
        this._renderActiveLine(this.lines.length > 0 ? 0 : -1, false);
    }

    onApplySettings(settings = {}) {
        const prevPal = this.opts.sumiPalette;
        const prevLayout = this.opts.sumiLayout;
        const prevSeal = this.opts.sumiSeal;
        const prevTrans = this.opts.showTranslation;
        const prevRoma = this.opts.showRomaji;
        if (settings.sumiPalette !== undefined) this.opts.sumiPalette = String(settings.sumiPalette || 'auto');
        if (settings.sumiLayout !== undefined) this.opts.sumiLayout = String(settings.sumiLayout || 'auto');
        if (settings.sumiBleed !== undefined) this.opts.sumiBleed = clamp(Number(settings.sumiBleed) || 0.75, 0.1, 1.5);
        if (settings.sumiGold !== undefined) this.opts.sumiGold = clamp(Number(settings.sumiGold) || 0, 0, 1.5);
        if (settings.sumiLandscape !== undefined) this.opts.sumiLandscape = Boolean(settings.sumiLandscape);
        if (settings.sumiSeal !== undefined) this.opts.sumiSeal = Boolean(settings.sumiSeal);
        if (settings.showTranslation !== undefined) this.opts.showTranslation = Boolean(settings.showTranslation);
        if (settings.showRomaji !== undefined) this.opts.showRomaji = Boolean(settings.showRomaji);
        if (settings.fontSize !== undefined) {
            const fs = Number(settings.fontSize);
            this.opts.fontSize = Number.isFinite(fs) ? clamp(fs > 4 ? fs / 24 : fs, 0.65, 1.8) : 1.0;
        }
        if (settings.emotionGlow !== undefined) this.opts.emotionGlow = clamp(Number(settings.emotionGlow) || 10, 0, 30);

        if (this.viewContainer) {
            this.viewContainer.style.setProperty('--sumi-scale', String(this.opts.fontSize));
            this.viewContainer.classList.toggle('is-seal-hidden', !this.opts.sumiSeal);
            // 仅当用户在「视觉工坊 → 浮墨」中专门指定了单模式字体时才覆盖默认点字刻宋/书卷衬线
            const modeFont = settings.fontFamily;
            if (modeFont && modeFont !== 'default' && modeFont !== 'inherit') {
                const containerFont = this.container ? this.container.style.getPropertyValue('--vis-font-family').trim() : '';
                if (containerFont) this.viewContainer.style.setProperty('--sumi-font-override', containerFont);
            } else {
                this.viewContainer.style.removeProperty('--sumi-font-override');
            }
        }
        if (prevPal !== this.opts.sumiPalette) this._refreshPalette();
        if (
            prevLayout !== this.opts.sumiLayout ||
            prevSeal !== this.opts.sumiSeal ||
            prevTrans !== this.opts.showTranslation ||
            prevRoma !== this.opts.showRomaji
        ) {
            const curText = this.lines[Math.max(0, this.activeLineIndex)] ? getLineText(this.lines[Math.max(0, this.activeLineIndex)]) : '';
            this._resolveLayoutMode(curText);
            this._activeRenderedIdx = -2;
            this._renderActiveLine(Math.max(0, this.activeLineIndex), false);
        }
    }

    onResize(w, h) {
        const maxDpr = this._perfLow || this._isPreview() ? 1.0 : 1.5;
        if (this._renderer) this._renderer.resize(w, h, maxDpr);
    }

    onLineChange(idx) {
        this._linePanOffset = Math.max(0, idx) * 0.11;
        this._renderActiveLine(idx, true);
    }

    _renderUnitSpans(unitList, startOrder = 0) {
        let visOrder = startOrder;
        return unitList.map((u) => {
            if (u.isSpace) {
                return `<span class="sumi-space" aria-hidden="true"> </span>`;
            }
            const order = Math.min(16, visOrder++);
            const isLatinWord = LATIN_WORD_RE.test(u.text) && !CJK_RE.test(u.text);
            const cls = [
                'sumi-unit',
                isLatinWord ? 'is-latin-word' : '',
                u.isEmotion ? 'is-emotion' : '',
            ].filter(Boolean).join(' ');
            return `<span class="${cls}" data-u="${u.idx}" style="--u-i:${order};--ink-p:-16%">${esc(u.text)}</span>`;
        }).join('');
    }

    /** 生成传统石刻朱砂白文印（SVG 残边滤镜 + 纸色阴刻二字） */
    _renderSealHtml(sealText, sizeVariant = 'vertical') {
        if (!this.opts.sumiSeal) return '';
        const chars = Array.from(String(sealText || '浮墨'));
        const c0 = chars[0] || '浮';
        const c1 = chars[1] || '墨';
        const cls = sizeVariant === 'latin'
            ? 'sumi-seal-stamp is-latin-seal is-stamped'
            : (sizeVariant === 'horiz' ? 'sumi-seal-stamp is-horiz-seal is-stamped' : 'sumi-seal-stamp is-vert-seal is-stamped');
        const fid = this._sealFilterId;
        const isSw = (typeof window !== 'undefined' && window.__isSoftwareRenderer)
            || (typeof document !== 'undefined' && document.documentElement && document.documentElement.classList.contains('is-software-renderer'));
        const filterAttr = (isSw || this._perfLow) ? '' : ` filter="url(#${fid})"`;
        return (
            `<span class="${cls}" aria-hidden="true">` +
            `<svg class="sumi-seal-svg" viewBox="0 0 32 52" focusable="false">` +
            `<g class="sumi-seal-stone"${filterAttr}>` +
            `<rect x="2" y="2" width="28" height="48" rx="3" fill="var(--sumi-seal)"/>` +
            `<rect x="4.5" y="4.5" width="23" height="43" rx="1.6" fill="none" stroke="var(--sumi-seal-ink)" stroke-opacity="0.26" stroke-width="0.75"/>` +
            `</g>` +
            `<text x="16" y="18.2" text-anchor="middle" dominant-baseline="central" class="sumi-seal-char">${esc(c0)}</text>` +
            `<text x="16" y="34.8" text-anchor="middle" dominant-baseline="central" class="sumi-seal-char">${esc(c1)}</text>` +
            `</svg>` +
            `</span>`
        );
    }

    _buildSubtitleInnerHtml(lineObj) {
        if (!lineObj) return { html: '', hasSub: false };
        const trans = this.opts.showTranslation && lineObj.translation ? String(lineObj.translation).trim() : '';
        const roma = this.opts.showRomaji && lineObj.romaji ? String(lineObj.romaji).trim() : '';
        if (!trans && !roma) return { html: '', hasSub: false };
        const transLatinCls = isLineLatinDominant(trans) ? ' is-latin-trans' : ' is-cjk-trans';
        const parts = [];
        if (roma) parts.push(`<div class="sumi-romaji">${esc(roma)}</div>`);
        if (trans) parts.push(`<div class="sumi-trans${transLatinCls}">${esc(trans)}</div>`);
        return { html: parts.join(''), hasSub: true };
    }

    _renderActiveLine(activeIdx, animateLeave = false) {
        if (!this._scrollEl) return;
        if (activeIdx === this._activeRenderedIdx) return;

        if (animateLeave && this._activeRenderedIdx >= 0) {
            this._spawnLeavingGhost();
        } else {
            this._clearLeavingGhost();
        }

        this._activeRenderedIdx = activeIdx;
        this._droppedUnitIdx = -1;
        this._sealCadenceFired = false;
        this._unitEls = [];
        this._unitLastInkP = [];
        this._units = [];

        const curLineObj = activeIdx >= 0 && activeIdx < this.lines.length ? this.lines[activeIdx] : null;
        const curText = curLineObj ? getLineText(curLineObj) : '';
        this._resolveLayoutMode(curText);

        const sealText = SEAL_TEXTS[Math.abs(Math.max(0, activeIdx)) % SEAL_TEXTS.length];

        if (!this.lines || this.lines.length === 0 || activeIdx < 0 || !curLineObj) {
            const title = (typeof globalThis !== 'undefined' && (globalThis.currentSongData?.title || globalThis.currentSongData?.song)) || '浮墨 · Sumi';
            const sealHtml = this._renderSealHtml(sealText, this._isVertical ? 'vertical' : 'horiz');
            if (this.viewContainer) this.viewContainer.style.setProperty('--sumi-len-scale', '1');
            this._scrollEl.innerHTML = this._isVertical
                ? `<div class="sumi-poem is-vertical-poem"><div class="sumi-v-pillar"><div class="sumi-line is-active is-interlude"><span class="sumi-unit is-lit" style="--u-i:0;--ink-p:116%">${esc(title)}</span></div>${sealHtml}</div></div>`
                : `<div class="sumi-poem is-horiz-poem is-cjk-horiz"><div class="sumi-horiz-head"><div class="sumi-line is-active is-interlude"><span class="sumi-unit is-lit" style="--u-i:0;--ink-p:116%">${esc(title)}</span></div>${sealHtml}</div></div>`;
            return;
        }

        const timing = getLineTiming(curLineObj, activeIdx, this.lines);
        this._activeTiming = timing;
        this._units = buildSumiLineUnits(curLineObj, timing.start, timing.end, this._emotionSet);
        const lineIsLatin = isLineLatinDominant(curText);
        const sub = this._buildSubtitleInnerHtml(curLineObj);

        const couplet = this._isVertical ? splitPoeticCouplet(this._units) : null;
        let lenScale = 1;

        if (this._isVertical) {
            if (couplet) {
                const upperVis = couplet.upper.filter((u) => !u.isSpace).length;
                const lowerVis = couplet.lower.filter((u) => !u.isSpace).length;
                const maxCol = Math.max(upperVis, lowerVis);
                lenScale = maxCol > 7 ? clamp(7.4 / maxCol, 0.70, 1) : 1;
                const sealHtml = this._renderSealHtml(sealText, 'vertical');
                const subHtml = sub.hasSub ? `<div class="sumi-poem-sub is-vert-sub">${sub.html}</div>` : '';
                this._scrollEl.innerHTML =
                    `<div class="sumi-poem is-vertical-poem is-couplet-poem${sub.hasSub ? ' has-sub' : ''}">` +
                    `<div class="sumi-line is-active is-couplet">` +
                    `<div class="sumi-clause is-upper" style="--col-delay:0ms">${this._renderUnitSpans(couplet.upper, 0)}<span class="sumi-judou" aria-hidden="true"></span></div>` +
                    `<div class="sumi-clause-tail">` +
                    `<div class="sumi-clause is-lower" style="--col-delay:140ms">${this._renderUnitSpans(couplet.lower, 0)}</div>` +
                    `${sealHtml}` +
                    `</div>` +
                    `</div>` +
                    `${subHtml}` +
                    `</div>`;
            } else {
                const visLen = this._units.filter((u) => !u.isSpace).length;
                lenScale = visLen > 7 ? clamp(7.3 / visLen, 0.68, 1) : 1;
                const sealHtml = this._renderSealHtml(sealText, 'vertical');
                const subHtml = sub.hasSub ? `<div class="sumi-poem-sub is-vert-sub">${sub.html}</div>` : '';
                const activeSpans = this._renderUnitSpans(this._units, 0);
                this._scrollEl.innerHTML =
                    `<div class="sumi-poem is-vertical-poem${sub.hasSub ? ' has-sub' : ''}">` +
                    `<div class="sumi-v-pillar">` +
                    `<div class="sumi-line is-active">${activeSpans || esc(curText)}</div>` +
                    `${sealHtml}` +
                    `</div>` +
                    `${subHtml}` +
                    `</div>`;
            }
        } else if (lineIsLatin) {
            const charLen = curText.length;
            lenScale = charLen > 40 ? clamp(42 / charLen, 0.72, 1) : 1;
            const sealHtml = this._renderSealHtml(sealText, 'latin');
            const activeSpans = this._renderUnitSpans(this._units, 0);
            const footContent = sub.hasSub
                ? `<div class="sumi-poem-sub is-latin-sub">${sub.html}</div>`
                : `<span class="sumi-foot-rule" aria-hidden="true"></span>`;
            this._scrollEl.innerHTML =
                `<div class="sumi-poem is-horiz-poem is-latin-poem${sub.hasSub ? ' has-sub' : ''}">` +
                `<div class="sumi-line is-active is-latin-line">${activeSpans || esc(curText)}</div>` +
                `<div class="sumi-latin-foot">${sealHtml}${footContent}</div>` +
                `</div>`;
        } else {
            const visLen = this._units.filter((u) => !u.isSpace).length;
            lenScale = visLen > 12 ? clamp(12.5 / visLen, 0.68, 1) : 1;
            const sealHtml = this._renderSealHtml(sealText, 'horiz');
            const activeSpans = this._renderUnitSpans(this._units, 0);
            const subHtml = sub.hasSub
                ? `<div class="sumi-horiz-sub-wrap"><span class="sumi-foot-rule" aria-hidden="true"></span><div class="sumi-poem-sub is-horiz-sub">${sub.html}</div></div>`
                : '';
            this._scrollEl.innerHTML =
                `<div class="sumi-poem is-horiz-poem is-cjk-horiz${sub.hasSub ? ' has-sub' : ''}">` +
                `<div class="sumi-horiz-head">` +
                `<div class="sumi-line is-active">${activeSpans || esc(curText)}</div>` +
                `${sealHtml}` +
                `</div>` +
                `${subHtml}` +
                `</div>`;
        }

        if (this.viewContainer) {
            this.viewContainer.style.setProperty('--sumi-len-scale', lenScale.toFixed(3));
        }

        const elByIdx = new Array(this._units.length).fill(null);
        this._scrollEl.querySelectorAll('.sumi-line.is-active .sumi-unit').forEach((el) => {
            const idx = Number(el.dataset.u);
            if (Number.isInteger(idx) && idx >= 0 && idx < elByIdx.length) {
                elByIdx[idx] = el;
            }
        });
        this._unitEls = elByIdx;
        this._unitLastInkP = new Array(this._units.length).fill(-16);
        this._unitLastState = new Array(this._units.length).fill(0);
        this._unitCoords = new Array(this._units.length).fill(null);
        this._sealCoord = null;
        /* ★ 2026-11-29 一次性合批采集字符与朱印归一化坐标，彻底消除 onUpdate 每字写后读 Layout Thrashing */
        if (typeof requestAnimationFrame === 'function' && this.viewContainer) {
            const coordSnap = this._unitCoords;
            const elsSnap = elByIdx;
            requestAnimationFrame(() => {
                if (this._destroyed || this._unitCoords !== coordSnap || !this.viewContainer) return;
                const sr = this.viewContainer.getBoundingClientRect();
                if (sr.width <= 0 || sr.height <= 0) return;
                for (let i = 0; i < elsSnap.length; i++) {
                    const el = elsSnap[i];
                    if (!el) continue;
                    const er = el.getBoundingClientRect();
                    coordSnap[i] = {
                        nx: (er.left + er.width * 0.5 - sr.left) / sr.width,
                        ny: (er.top + er.height * 0.5 - sr.top) / sr.height,
                    };
                }
                const sealEl = this._scrollEl?.querySelector('.sumi-seal-stamp');
                if (sealEl) {
                    const er = sealEl.getBoundingClientRect();
                    this._sealCoord = {
                        nx: (er.left + er.width * 0.5 - sr.left) / sr.width,
                        ny: (er.top + er.height * 0.5 - sr.top) / sr.height,
                    };
                }
            });
        }
    }

    onUpdate(timeMs, _timeSec, activeIdx) {
        if (this._posterLocked) return;
        if (activeIdx >= 0 && activeIdx !== this._activeRenderedIdx) {
            this._linePanOffset = Math.max(0, activeIdx) * 0.11;
            this._renderActiveLine(activeIdx, true);
        }
        if (this._unitEls.length === 0 || this._units.length === 0) return;

        let latestLit = -1;
        for (let i = 0; i < this._units.length; i++) {
            const u = this._units[i];
            if (u.isSpace) continue;
            const el = this._unitEls[i];
            if (!el) continue;
            const dur = Math.max(80, u.end - u.start);
            const raw = clamp((timeMs - u.start) / dur, 0, 1);
            // 毛笔润墨非线性吸收曲线（入纸快、收锋缓）
            const eased = raw <= 0 ? 0 : (raw >= 1 ? 1 : 1 - Math.pow(1 - raw, 1.35));
            const inkPct = Math.round((-16 + eased * 132) * 2) / 2;
            if (this._unitLastInkP[i] !== inkPct) {
                this._unitLastInkP[i] = inkPct;
                el.style.setProperty('--ink-p', `${inkPct}%`);
            }
            if (raw > 0.01) latestLit = i;
            const wantState = raw >= 0.96 ? 2 : (raw > 0.01 ? 1 : 0);
            if (this._unitLastState && this._unitLastState[i] !== wantState) {
                this._unitLastState[i] = wantState;
                el.classList.toggle('is-lit', wantState === 2);
                el.classList.toggle('is-inking', wantState === 1);
            }
        }

        // 逐字/逐词落墨：消费合批缓存坐标，零每字 getBoundingClientRect 回流
        if (latestLit > this._droppedUnitIdx) {
            this._droppedUnitIdx = latestLit;
            const u = this._units[latestLit];
            const coord = this._unitCoords && this._unitCoords[latestLit];
            if (coord && this._renderer) {
                const isEm = Boolean(u?.isEmotion);
                this._renderer.injectDrop(coord.nx, coord.ny, isEm ? 0.115 : 0.085, isEm ? 0.78 : 0.52, isEm ? 0.92 : 0.48);
            }
        }

        // 行末余韵：诗句收尾时朱印轻温一息，并向宣纸渗出一缕微淡朱晕
        if (!this._sealCadenceFired && this._activeTiming.end > this._activeTiming.start) {
            const lineProg = (timeMs - this._activeTiming.start) / Math.max(400, this._activeTiming.end - this._activeTiming.start);
            if (lineProg >= 0.86) {
                this._sealCadenceFired = true;
                const sealEl = this._scrollEl?.querySelector('.sumi-seal-stamp');
                if (sealEl) {
                    sealEl.classList.add('is-cadence');
                    if (this._sealCoord && this._renderer) {
                        this._renderer.injectDrop(this._sealCoord.nx, this._sealCoord.ny, 0.072, 0.44, 0.95);
                    }
                }
            }
        }
    }

    _sampleAudio() {
        let energy = 0;
        try {
            const an = typeof globalThis !== 'undefined' ? globalThis.playerAudioAnalyser : null;
            if (an && typeof an.getByteFrequencyData === 'function') {
                const len = Math.min(this._freqBuf.length, an.frequencyBinCount || 64);
                an.getByteFrequencyData(this._freqBuf);
                let sum = 0;
                for (let i = 0; i < Math.min(14, len); i++) sum += this._freqBuf[i];
                energy = sum / (Math.min(14, len) * 255);
            }
        } catch (e) {
            logCatch('sumi', e);
        }
        this._audioSmooth += (energy - this._audioSmooth) * 0.14;
        return this._audioSmooth;
    }

    _renderCurrentFrame() {
        if (!this._renderer) return;
        this._renderer.render({
            time: this._elapsed || 1.2,
            dt: 0.016,
            audio: this._audioSmooth || 0.18,
            bleed: this.opts.sumiBleed,
            gold: this.opts.sumiGold,
            landscape: this.opts.sumiLandscape,
            palette: this._palette,
            pointerX: this._ptrSmoothX || 0.5,
            pointerY: this._ptrSmoothY || 0.5,
            scrollPan: this._scrollPan || 0,
        });
    }

    /** 海报抓帧前将浮墨锁定到目标句并拉满实色墨迹（规避 background-clip:text 与入场动画导致缺字/串行） */
    stageForPoster(targetLineIndex) {
        if (!this.viewContainer || !this._scrollEl) return null;
        this._posterLocked = true;
        const prevIdx = this._activeRenderedIdx;
        const idx = (Number.isInteger(targetLineIndex) && targetLineIndex >= 0 && targetLineIndex < this.lines.length)
            ? targetLineIndex
            : Math.max(0, Math.min(this.lines.length - 1, Number(this.activeLineIndex) || 0));

        this._linePanOffset = Math.max(0, idx) * 0.11;
        this._scrollPan = this._linePanOffset;
        this._activeRenderedIdx = -1;
        this._renderActiveLine(idx, false);

        const cs = typeof getComputedStyle === 'function' ? getComputedStyle(this.viewContainer) : null;
        const litColor = (cs && cs.getPropertyValue('--sumi-lit').trim()) || '#1c1917';
        const emoColor = (cs && cs.getPropertyValue('--sumi-emotion').trim()) || litColor;

        const savedUnits = [];
        for (const u of this._scrollEl.querySelectorAll('.sumi-unit')) {
            const isEmo = u.classList.contains('is-emotion');
            const inkCol = isEmo ? emoColor : litColor;
            savedUnits.push([
                u,
                u.style.color,
                u.style.webkitTextFillColor,
                u.style.backgroundImage,
                u.style.webkitBackgroundClip,
                u.style.backgroundClip,
                u.style.animation,
                u.style.opacity,
                u.style.transform,
            ]);
            u.classList.add('is-lit');
            u.classList.remove('is-inking');
            u.style.setProperty('--ink-p', '116%');
            u.style.animation = 'none';
            u.style.opacity = '1';
            u.style.transform = 'none';
            u.style.backgroundImage = 'none';
            u.style.webkitBackgroundClip = 'border-box';
            u.style.backgroundClip = 'border-box';
            u.style.color = inkCol;
            u.style.webkitTextFillColor = inkCol;
        }
        const savedMisc = [];
        for (const m of this._scrollEl.querySelectorAll('.sumi-poem-sub, .sumi-foot-rule, .sumi-seal-stamp')) {
            savedMisc.push([m, m.style.animation, m.style.opacity]);
            m.style.animation = 'none';
            m.style.opacity = '1';
        }
        /* SVG 内联在 foreignObject 中容易丢失 var(--sumi-seal) 继承，临时将朱砂印章解析为实色 hex */
        const sealCol = (cs && cs.getPropertyValue('--sumi-seal').trim()) || '#b93b2e';
        const sealInk = (cs && cs.getPropertyValue('--sumi-seal-ink').trim()) || '#f7f3ea';
        const savedSvgAttrs = [];
        for (const rect of this._scrollEl.querySelectorAll('.sumi-seal-svg rect')) {
            const fill = rect.getAttribute('fill');
            const stroke = rect.getAttribute('stroke');
            savedSvgAttrs.push([rect, fill, stroke]);
            if (fill && fill.includes('var(--sumi-seal)')) rect.setAttribute('fill', sealCol);
            if (stroke && stroke.includes('var(--sumi-seal-ink)')) rect.setAttribute('stroke', sealInk);
        }
        for (const t of this._scrollEl.querySelectorAll('.sumi-seal-char')) {
            savedSvgAttrs.push([t, t.getAttribute('fill'), null]);
            t.setAttribute('fill', sealInk);
        }
        this._renderCurrentFrame();

        return () => {
            this._posterLocked = false;
            for (const [node, prevFill, prevStroke] of savedSvgAttrs) {
                if (prevFill != null) node.setAttribute('fill', prevFill);
                else node.removeAttribute('fill');
                if (prevStroke != null) node.setAttribute('stroke', prevStroke);
            }
            for (const [u, col, fill, bg, wkClip, stdClip, anim, op, tf] of savedUnits) {
                u.style.color = col;
                u.style.webkitTextFillColor = fill;
                u.style.backgroundImage = bg;
                u.style.webkitBackgroundClip = wkClip;
                u.style.backgroundClip = stdClip;
                u.style.animation = anim;
                u.style.opacity = op;
                u.style.transform = tf;
            }
            for (const [m, anim, op] of savedMisc) {
                m.style.animation = anim;
                m.style.opacity = op;
            }
            this._activeRenderedIdx = -1;
            const restoreIdx = (Number.isInteger(prevIdx) && prevIdx >= 0 && prevIdx < this.lines.length)
                ? prevIdx : this.activeLineIndex;
            if (restoreIdx >= 0) this._renderActiveLine(restoreIdx, false);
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

        this._ptrSmoothX += (this._ptrX - this._ptrSmoothX) * 0.08;
        this._ptrSmoothY += (this._ptrY - this._ptrSmoothY) * 0.08;
        const audio = this._sampleAudio();

        // 展卷缓行：切句时山水卷轴以指数阻尼平滑滑移，绝不生硬跳帧
        const targetPan = this._elapsed * 0.032 + this._linePanOffset;
        this._scrollPan += (targetPan - this._scrollPan) * (1 - Math.exp(-dt * 1.45));

        this._ambientDropTimer += dt;
        if (this._ambientDropTimer > 3.2 && this._renderer) {
            this._ambientDropTimer = 0;
            this._renderer.injectDrop(
                0.18 + Math.random() * 0.64,
                0.24 + Math.random() * 0.42,
                0.105,
                0.30 + audio * 0.24,
                0.48,
            );
        }

        if (this._renderer) {
            this._renderer.render({
                time: this._elapsed,
                dt,
                audio,
                bleed: this.opts.sumiBleed,
                gold: this.opts.sumiGold,
                landscape: this.opts.sumiLandscape,
                palette: this._palette,
                pointerX: this._ptrSmoothX,
                pointerY: this._ptrSmoothY,
                scrollPan: this._scrollPan,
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
        this._clearLeavingGhost();
        if (this.container) {
            this.container.classList.remove('sumi-light-paper');
            if (this._onPtrMove) this.container.removeEventListener('pointermove', this._onPtrMove);
            if (this._onPtrLeave) this.container.removeEventListener('pointerleave', this._onPtrLeave);
        }
        if (this._ro) { this._ro.disconnect(); this._ro = null; }
        if (this._hubMo) { this._hubMo.disconnect(); this._hubMo = null; }
        if (this._onVis && typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', this._onVis);
        }
        /* ★ 必须先于 super.destroy() 释放 WebGL 渲染器资源 */
        if (this._renderer) {
            this._renderer.destroy();
            this._renderer = null;
        }
        this._unitEls = [];
        this._unitLastInkP = [];
        this._units = [];
        super.destroy();
    }
}
