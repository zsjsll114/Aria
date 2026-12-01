/* ============================================================
 * AutomatonVisualizer.js — 「机械诗 · Automaton」精密钟表机械翻页字牌剧场
 *
 * 特点：
 *   1. Canvas2D 真齿比啮合渐开线齿轮系 + 瑞士游丝摆轮 + 实时音频刻度弧表盘；
 *   2. 前景真 3D 机械翻页牌（Solari Split-Flap）：物理中缝铰链、上下半页明暗、
 *      切行时自左向右机械波浪翻牌（先掠过过渡字面再咔哒锁定目标字！）；
 *   3. 光学游标框平滑追踪当前演唱词组，情感词亮起黄铜/朱红机械旗标并激发齿轮脉冲；
 *   4. 四套工业/钟表涂装：车站暗金 / 陀飞轮曜银 / 辉光管 / 包豪斯白瓷。
 * ============================================================ */
import { VisualizerBase } from './VisualizerBase.js';
import { HorologyCanvasRenderer } from './automaton/horologyCanvas.js';
import { resolveAutomatonTheme } from './automaton/automatonThemes.js';
import { esc } from '../../utils/formatters.js';
import { logCatch } from '../../services/log.js';

const DRUM_LATIN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789·-';
const DRUM_CJK = '零壹贰叁肆伍陆柒捌玖诗韵星光风月云梦声影';
const AUTO_SHOTS = ['shot-wide', 'shot-tilt-left', 'shot-macro', 'shot-tilt-right', 'shot-wide'];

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

function isWideChar(ch) {
    const c = ch.charCodeAt(0);
    return (c >= 0x2e80 && c <= 0x9fff) || (c >= 0xac00 && c <= 0xd7af) || (c >= 0xff00 && c <= 0xffef);
}

function formatChrono(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(Math.floor(s % 60)).padStart(2, '0');
    const cs = String(Math.floor((s % 1) * 100)).padStart(2, '0');
    return `${mm}:${ss}.${cs}`;
}

/** 将当前行拆为逐字符翻页单元格并绑定每个字符的时间区间与情感标记 */
function buildFlapCells(line, lineStart, lineEnd, emotionSet) {
    const text = getLineText(line);
    if (!text) return [];
    const words = Array.isArray(line?.words) && line.words.length > 0 ? line.words : null;
    const units = [];
    if (words) {
        for (const w of words) {
            const wt = String(w.text ?? w.word ?? '');
            if (!wt) continue;
            const ws = Number(w.start ?? w.startTime ?? lineStart);
            const we = Number(w.end ?? w.endTime ?? (ws + (Number(w.duration) || 300)));
            units.push({
                text: wt,
                start: Number.isFinite(ws) ? ws : lineStart,
                end: Number.isFinite(we) && we > ws ? we : ws + 260,
            });
        }
    } else {
        units.push({ text, start: lineStart, end: lineEnd });
    }

    const cells = [];
    for (const u of units) {
        const chars = Array.from(u.text);
        const clean = u.text.trim().toLowerCase();
        const isEmotion = clean.length > 0 && emotionSet.size > 0 && [...emotionSet].some((kw) => clean.includes(kw) || kw.includes(clean));
        const step = Math.max(40, (u.end - u.start) / Math.max(1, chars.length));
        for (let i = 0; i < chars.length; i++) {
            const ch = chars[i];
            cells.push({
                ch,
                isSpace: /^\s$/.test(ch),
                isWide: isWideChar(ch),
                isEmotion,
                start: u.start + i * step,
                end: u.start + (i + 1) * step,
            });
            if (cells.length >= 34) return cells;
        }
    }
    return cells;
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
        this._deckEl = null;
        this._lensEl = null;
        this._hudEl = null;
        this._hudTimeEl = null;
        this._hudLineEl = null;
        this._hudCaliberEl = null;
        this._subWrapEl = null;
        this._romaEl = null;
        this._transEl = null;
        this._theme = resolveAutomatonTheme('auto');
        this._activeRenderedIdx = -2;
        this._cells = [];
        this._cellEls = [];
        this._flipTimers = [];
        this._emotionSet = new Set();
        this._freqBuf = new Uint8Array(64);
        this._audioBass = 0;
        this._impulse = 0;
        this._timeSec = 0;
        this._durationSec = 0;
        this._elapsed = 0;
        this._lastPerf = 0;
        this._lastHudBucket = -1;
        this._lastLensIdx = -1;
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
            <div class="auto-hud" aria-hidden="true">
                <span class="auto-hud-chip auto-hud-caliber">CAL. ARIA-28800</span>
                <span class="auto-hud-sep">·</span>
                <span class="auto-hud-chip auto-hud-time">00:00.00</span>
                <span class="auto-hud-sep">·</span>
                <span class="auto-hud-chip auto-hud-line">IDX 00 / 00</span>
            </div>
            <div class="auto-board-wrap">
                <div class="auto-board-rig shot-wide">
                    <div class="auto-rail-sub auto-rail-prev" aria-hidden="true"></div>
                    <div class="auto-board-chassis">
                        <div class="auto-board-screw auto-s-tl" aria-hidden="true"></div>
                        <div class="auto-board-screw auto-s-tr" aria-hidden="true"></div>
                        <div class="auto-board-screw auto-s-bl" aria-hidden="true"></div>
                        <div class="auto-board-screw auto-s-br" aria-hidden="true"></div>
                        <div class="auto-flap-deck"></div>
                        <div class="auto-cursor-lens" aria-hidden="true"></div>
                    </div>
                    <div class="auto-rail-sub auto-rail-next" aria-hidden="true"></div>
                </div>
            </div>
            <div class="auto-subtitles" aria-hidden="true">
                <div class="auto-romaji"></div>
                <div class="auto-trans"></div>
            </div>
        `;
        this._canvas = this.viewContainer.querySelector('.auto-canvas');
        this._hudEl = this.viewContainer.querySelector('.auto-hud');
        this._hudCaliberEl = this.viewContainer.querySelector('.auto-hud-caliber');
        this._hudTimeEl = this.viewContainer.querySelector('.auto-hud-time');
        this._hudLineEl = this.viewContainer.querySelector('.auto-hud-line');
        this._rigEl = this.viewContainer.querySelector('.auto-board-rig');
        this._prevRailEl = this.viewContainer.querySelector('.auto-rail-prev');
        this._nextRailEl = this.viewContainer.querySelector('.auto-rail-next');
        this._deckEl = this.viewContainer.querySelector('.auto-flap-deck');
        this._lensEl = this.viewContainer.querySelector('.auto-cursor-lens');
        this._subWrapEl = this.viewContainer.querySelector('.auto-subtitles');
        this._romaEl = this.viewContainer.querySelector('.auto-romaji');
        this._transEl = this.viewContainer.querySelector('.auto-trans');

        this._horology = new HorologyCanvasRenderer(this._canvas);
        this._horology.init();
        this._refreshTheme();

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
        s.setProperty('--auto-flap-top', t.flapTop);
        s.setProperty('--auto-flap-bot', t.flapBot);
        s.setProperty('--auto-flap-border', t.flapBorder);
        s.setProperty('--auto-flap-hinge', t.flapHinge);
        s.setProperty('--auto-flap-ink', t.flapInk);
        s.setProperty('--auto-flap-dim', t.flapDim);
        s.setProperty('--auto-flap-active-bg', t.flapActiveBg);
        s.setProperty('--auto-flap-active-ink', t.flapActiveInk);
        s.setProperty('--auto-accent', t.accent);
        s.setProperty('--auto-emotion', t.emotion);
        s.setProperty('--auto-lens-border', t.lensBorder);
        s.setProperty('--auto-lens-glow', t.lensGlow);
        s.setProperty('--auto-sub-bg', t.subBg);
        s.setProperty('--auto-sub-ink', t.subInk);
        s.setProperty('--auto-hud-ink', t.hudInk);
        this.viewContainer.classList.toggle('is-light-dial', t.isLight);
        this.viewContainer.classList.toggle('is-nixie', t.nixieGlow);
        if (this.container) {
            this.container.classList.toggle('auto-light-dial', t.isLight);
        }
        if (this._hudCaliberEl) {
            this._hudCaliberEl.textContent = `CAL. ARIA · ${t.label}`;
        }
    }

    _clearFlipTimers() {
        for (const id of this._flipTimers) clearTimeout(id);
        this._flipTimers.length = 0;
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
        this._activeRenderedIdx = -2;
        this._renderDeck(this.lines.length > 0 ? 0 : -1, false);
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
            if (this._hudEl) this._hudEl.style.display = this.opts.automatonTelemetry ? '' : 'none';
            if (this._lensEl && !this.opts.automatonLens) this._lensEl.style.opacity = '0';
        }
        if (prevT !== this.opts.automatonTheme) this._refreshTheme();
        this._syncSubtitles(Math.max(0, this.activeLineIndex));
    }

    onResize(w, h) {
        if (!this._horology) return;
        const isSw = Boolean(
            (typeof window !== 'undefined' && window.__isSoftwareRenderer)
            || (typeof document !== 'undefined' && document.documentElement && document.documentElement.classList.contains('is-software-renderer'))
        );
        const maxDpr = isSw ? 0.65 : (this._perfLow || this._isPreview() ? 1.0 : 1.5);
        this._horology.resize(w, h, maxDpr);
    }

    onLineChange(idx) {
        this._impulse = 1.0;
        if (this._horology) this._horology.emitMechanicalSparks(12);
        this._renderDeck(idx, true);
    }

    _renderMiniRail(el, tag, lineText) {
        if (!el) return;
        const clean = String(lineText || '').trim();
        if (!clean) {
            el.innerHTML = '';
            el.style.opacity = '0';
            return;
        }
        el.style.opacity = '';
        const chars = Array.from(clean.slice(0, 18));
        el.innerHTML = `<span class="auto-rail-tag">${esc(tag)}</span>` + chars.map((ch) => (
            /^\s$/.test(ch)
                ? '<span class="auto-mini-space"></span>'
                : `<span class="auto-mini-tile">${esc(ch)}</span>`
        )).join('');
    }

    _renderDeck(activeIdx, animateFlap) {
        if (!this._deckEl) return;
        if (activeIdx === this._activeRenderedIdx) return;
        this._activeRenderedIdx = activeIdx;
        this._clearFlipTimers();
        this._cells = [];
        this._cellEls = [];
        this._lastLensIdx = -1;

        if (this._hudLineEl) {
            const curN = String(Math.max(0, activeIdx + 1)).padStart(2, '0');
            const totN = String(this.lines.length).padStart(2, '0');
            this._hudLineEl.textContent = `LINE ${curN} / ${totN}`;
        }
        if (this._rigEl) {
            const shot = AUTO_SHOTS[Math.max(0, activeIdx) % AUTO_SHOTS.length];
            this._rigEl.className = `auto-board-rig ${shot}`;
        }
        const prevTxt = activeIdx > 0 && this.lines[activeIdx - 1] ? getLineText(this.lines[activeIdx - 1]) : '';
        const nextTxt = activeIdx >= 0 && activeIdx + 1 < this.lines.length ? getLineText(this.lines[activeIdx + 1]) : '';
        this._renderMiniRail(this._prevRailEl, `PREV ${String(Math.max(0, activeIdx)).padStart(2, '0')}`, prevTxt);
        this._renderMiniRail(this._nextRailEl, `NEXT ${String(activeIdx + 2).padStart(2, '0')}`, nextTxt);

        if (!this.lines || this.lines.length === 0 || activeIdx < 0) {
            const fallback = (typeof globalThis !== 'undefined' && globalThis.currentSongData?.title) || 'AUTOMATON';
            this._cells = Array.from(fallback.slice(0, 20)).map((ch) => ({
                ch,
                isSpace: /^\s$/.test(ch),
                isWide: isWideChar(ch),
                isEmotion: false,
                start: 0,
                end: 1000,
            }));
        } else {
            const line = this.lines[activeIdx];
            const timing = getLineTiming(line, activeIdx, this.lines);
            this._cells = buildFlapCells(line, timing.start, timing.end, this._emotionSet);
        }

        // 按字数自适应紧凑度，保证长句稳居机械盘面不溢出
        const count = this._cells.length;
        this._deckEl.classList.toggle('is-compact', count > 14);
        this._deckEl.classList.toggle('is-dense', count > 22);

        this._deckEl.innerHTML = this._cells.map((c, i) => {
            if (c.isSpace) return `<span class="auto-space" data-c="${i}"></span>`;
            const cls = [
                'auto-flap',
                c.isWide ? 'is-wide' : 'is-narrow',
                c.isEmotion ? 'is-emotion' : '',
            ].filter(Boolean).join(' ');
            const safe = esc(c.ch);
            return `<span class="${cls}" data-c="${i}"><span class="auto-flap-top"><span class="auto-g">${safe}</span></span><span class="auto-flap-bot"><span class="auto-g">${safe}</span></span><span class="auto-flap-leaf"><span class="auto-g">${safe}</span></span><i class="auto-flap-seam" aria-hidden="true"></i></span>`;
        }).join('');

        this._cellEls = Array.from(this._deckEl.querySelectorAll('.auto-flap'));
        this._flapMeta = this._cellEls.map((el) => {
            const cIdx = Number(el.dataset.c);
            return { el, cell: this._cells[cIdx] || null, state: 0, box: null };
        });

        /* ★ 2026-11-29 一次性合批测量翻牌坐标：播放期移动游标框 0 次 getBoundingClientRect 强排 */
        if (this._lensEl && this._cellEls.length > 0 && typeof requestAnimationFrame === 'function') {
            const deckSnap = this._flapMeta;
            requestAnimationFrame(() => {
                if (this._destroyed || this._flapMeta !== deckSnap || !this._lensEl) return;
                const chassis = this._lensEl.parentElement;
                if (!chassis) return;
                const cr = chassis.getBoundingClientRect();
                if (cr.width <= 0) return;
                for (let i = 0; i < deckSnap.length; i++) {
                    const tr = deckSnap[i].el.getBoundingClientRect();
                    if (tr.width > 0) {
                        deckSnap[i].box = {
                            lx: Math.round(tr.left - cr.left - 4),
                            ly: Math.round(tr.top - cr.top - 4),
                            w: Math.round(tr.width + 8),
                            h: Math.round(tr.height + 8),
                        };
                    }
                }
            });
        }

        // 机械翻页滚筒波浪级联（掠过过渡字符后咔哒锁定目标字）
        if (animateFlap && !this._perfLow && !this._isPreview()) {
            const speed = this.opts.automatonFlapSpeed || 1.0;
            const staggerMs = Math.round(22 / speed);
            const stepMs = Math.round(68 / speed);
            this._cellEls.forEach((el, idx) => {
                const cIdx = Number(el.dataset.c);
                const cell = this._cells[cIdx];
                if (!cell || cell.isSpace) return;
                const drum = cell.isWide ? DRUM_CJK : DRUM_LATIN;
                const midCh = drum[(cIdx * 7 + activeIdx * 3) % drum.length];
                const topG = el.querySelector('.auto-flap-top .auto-g');
                const botG = el.querySelector('.auto-flap-bot .auto-g');
                const leafG = el.querySelector('.auto-flap-leaf .auto-g');
                const delay = Math.min(360, idx * staggerMs);

                const t1 = setTimeout(() => {
                    if (this._destroyed || !el.isConnected) return;
                    if (topG) topG.textContent = midCh;
                    if (leafG) leafG.textContent = midCh;
                    el.classList.add('is-flipping');
                }, delay);
                const t2 = setTimeout(() => {
                    if (this._destroyed || !el.isConnected) return;
                    if (topG) topG.textContent = cell.ch;
                    if (botG) botG.textContent = cell.ch;
                    if (leafG) leafG.textContent = cell.ch;
                    el.classList.remove('is-flipping');
                    el.classList.add('is-locked');
                }, delay + stepMs);
                this._flipTimers.push(t1, t2);
            });
        }

        if (this._lensEl) this._lensEl.style.opacity = '0';
        this._syncSubtitles(activeIdx);
    }

    _syncSubtitles(activeIdx) {
        if (!this._transEl || !this._romaEl || !this._subWrapEl) return;
        const line = activeIdx >= 0 && activeIdx < this.lines.length ? this.lines[activeIdx] : null;
        const trans = this.opts.showTranslation && line?.translation ? String(line.translation).trim() : '';
        const roma = this.opts.showRomaji && line?.romaji ? String(line.romaji).trim() : '';
        this._transEl.textContent = trans;
        this._transEl.style.display = trans ? '' : 'none';
        this._romaEl.textContent = roma;
        this._romaEl.style.display = roma ? '' : 'none';
        this._subWrapEl.style.display = (trans || roma) ? '' : 'none';
    }

    onUpdate(timeMs, timeSec, activeIdx) {
        this._timeSec = timeSec;
        if (activeIdx >= 0 && activeIdx !== this._activeRenderedIdx) {
            this._renderDeck(activeIdx, true);
        }

        const bucket = Math.floor(timeSec * 12);
        if (bucket !== this._lastHudBucket && this._hudTimeEl) {
            this._lastHudBucket = bucket;
            this._hudTimeEl.textContent = formatChrono(timeSec);
        }

        const meta = this._flapMeta;
        if (!meta || meta.length === 0) return;

        let curFlapIdx = -1;
        for (let i = 0; i < meta.length; i++) {
            const m = meta[i];
            const cell = m.cell;
            if (!cell) continue;
            const past = timeMs >= cell.end;
            const active = !past && timeMs >= cell.start;
            const want = past ? 2 : (active ? 1 : 0);
            if (want !== m.state) {
                m.state = want;
                m.el.classList.toggle('is-lit', want > 0);
                m.el.classList.toggle('is-current', want === 1);
            }
            if (want > 0) curFlapIdx = i;
        }

        if (this._lensEl && this.opts.automatonLens && curFlapIdx >= 0 && curFlapIdx !== this._lastLensIdx) {
            this._lastLensIdx = curFlapIdx;
            const m = meta[curFlapIdx];
            const box = m && m.box;
            if (box) {
                const wStr = `${box.w}px`;
                const hStr = `${box.h}px`;
                if (this._lensEl.style.width !== wStr) this._lensEl.style.width = wStr;
                if (this._lensEl.style.height !== hStr) this._lensEl.style.height = hStr;
                this._lensEl.style.transform = `translate3d(${box.lx}px, ${box.ly}px, 0)`;
                if (this._lensEl.style.opacity !== '1') this._lensEl.style.opacity = '1';
            }
        }
    }

    _sampleAudio() {
        let bass = 0;
        try {
            const an = typeof globalThis !== 'undefined' ? globalThis.playerAudioAnalyser : null;
            if (an && typeof an.getByteFrequencyData === 'function') {
                const len = Math.min(this._freqBuf.length, an.frequencyBinCount || 64);
                an.getByteFrequencyData(this._freqBuf);
                for (let i = 0; i < Math.min(8, len); i++) bass += this._freqBuf[i];
                bass /= Math.max(1, Math.min(8, len)) * 255;
            }
        } catch (e) {
            logCatch('automaton', e);
        }
        this._audioBass += (bass - this._audioBass) * 0.16;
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
        this._impulse = Math.max(0, this._impulse - dt * 2.2);

        this._ptrSmoothX += (this._ptrX - this._ptrSmoothX) * 0.08;
        this._ptrSmoothY += (this._ptrY - this._ptrSmoothY) * 0.08;
        this._sampleAudio();

        if (this._horology) {
            const prog = this._durationSec > 0 ? clamp(this._timeSec / this._durationSec, 0, 1) : 0;
            this._horology.render({
                dt,
                time: this._elapsed,
                theme: this._theme,
                complexity: this.opts.automatonGears,
                audioBass: this._audioBass,
                audioBins: this._freqBuf,
                impulse: this._impulse,
                progress: prog,
                pointerX: this._ptrSmoothX,
                pointerY: this._ptrSmoothY,
            });
        }
        this.rafId = requestAnimationFrame(() => this._loop());
    }

    destroy() {
        this._destroyed = true;
        this._clearFlipTimers();
        super.destroy();
        if (this.container) {
            this.container.classList.remove('auto-light-dial');
            if (this._onPtrMove) this.container.removeEventListener('pointermove', this._onPtrMove);
            if (this._onPtrLeave) this.container.removeEventListener('pointerleave', this._onPtrLeave);
        }
        if (this._ro) { this._ro.disconnect(); this._ro = null; }
        if (this._hubMo) { this._hubMo.disconnect(); this._hubMo = null; }
        if (this._onVis && typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', this._onVis);
        }
        if (this._horology) {
            this._horology.destroy();
            this._horology = null;
        }
        this._cells = [];
        this._cellEls = [];
    }
}
