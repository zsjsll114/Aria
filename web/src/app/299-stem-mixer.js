/* ============================================================
 * 299-stem-mixer.js — 多音轨混音台 + 3D 空间乐器舞台 + 本地音频 AI 进阶解析
 *
 * 入口：
 *   1. 舞台右上角「⋯」菜单 → 「音轨混音与 3D 舞台」；
 *   2. 均衡器面板 (#eqPanel) 顶栏「音轨混音」按钮；
 *   3. 歌词来源弹窗 (#lyricSourceOverlay) 内「离线人声分离 + 逐字对齐」按钮；
 *   4. Aria.openStemMixer(tab?) / Aria.runOfflineWordAlign()。
 *
 * 显存红线：后端 ai_audio_worker.py (18090) 单槽互斥运行，严格限制 <= 180MB VRAM，
 * 切歌时自动释放已解码音轨缓冲。
 * ============================================================ */
import { audio, renderLyrics } from './20-lyrics-render.js';
import { showToast } from './155-random-toast-match.js';
import { state } from '../infrastructure/state.js';
import { registerAudioListener } from '../core/dualDeck.js';
import { translatePhrase } from '../core/i18n.js';
import { esc } from '../utils/formatters.js';
import {
    SPATIAL_STAGE_PRESETS,
    STEM_META,
    STEM_PRESETS,
    activateStemMix,
    applySpatialPreset,
    applyStemPreset,
    deactivateStemMix,
    getRenderedStemPositions,
    getStemEnergies,
    getStemMixerState,
    getStemUrls,
    setSpatialEnabled,
    setSpatialOrbit,
    setStemDetuneSemitones,
    setStemPosition,
    setStemVolume,
    subscribeStemMixer,
    toggleStemMute,
    toggleStemSolo,
} from '../core/stemMixer.js';
import {
    alignLyricsOffline,
    analyzeAudioTrack,
    getAiAudioStatus,
    separateAudioStems,
    unloadAiAudioVram,
} from '../services/aiAudioApi.js';
import { logCatch, logInfo, logWarn } from '../services/log.js';

const TAG = 'stemMixerUI';

let _panelEl = null;
let _activeTab = /** @type {'mixer'|'stage3d'|'ai'} */ ('mixer');
let _selectedMode = '4stem';
let _busy = false;
let _analyzing = false;
let _lastEngineLabel = '';
let _lastTrackSrc = '';
/** @type {any} */
let _analysisData = null;
let _analysisTrackSrc = '';
/** @type {AbortController|null} */
let _activeAbort = null;
/** @type {number} */
let _stageRaf = 0;
let _dragStem = '';
let _hoverStem = '';
/** @type {{startSec:number,endSec:number}|null} */
let _chorusLoopRange = null;
/** @type {Map<string, {cx:number,cy:number,r:number}>} */
const _orbHitMap = new Map();

function tx(zh) {
    try { return translatePhrase(zh); } catch (e) { logCatch(TAG, e); return zh; }
}

function _fmtSec(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function _resolveCurrentAudioUrl() {
    const src = (audio && (audio.currentSrc || audio.src)) || '';
    if (!src) return '';
    if (src.startsWith('http://127.0.0.1:8001') || src.startsWith('http://localhost:8001')) {
        return src;
    }
    if (src.startsWith('/')) return src;
    if (/^https?:\/\//i.test(src)) {
        return `/proxy?url=${encodeURIComponent(src)}`;
    }
    return src;
}

function _currentTrackKey() {
    const csd = (typeof globalThis !== 'undefined' && globalThis.currentSongData) || {};
    const title = csd.title || csd.song || csd.name || '';
    const artist = csd.artist || csd.singer || '';
    return `${csd.source || ''}:${csd.id || csd.mid || title}:${artist}`;
}

function _currentTrackTitle() {
    const csd = (typeof globalThis !== 'undefined' && globalThis.currentSongData) || {};
    return String(csd.title || csd.song || csd.name || 'Aria').trim();
}

/* ==================== 面板构建（多轨混音 / 3D 乐器舞台 / AI 曲目解析） ==================== */
function _ensurePanel() {
    if (_panelEl && _panelEl.isConnected) return _panelEl;
    if (typeof document === 'undefined' || !document.body) return null;

    const panel = document.createElement('div');
    panel.id = 'ariaStemMixerPanel';
    panel.className = 'eq-panel stem-panel';
    panel.style.display = 'none';
    panel.innerHTML = `
        <div class="stem-head">
            <div class="stem-head-info">
                <div class="stem-title">${esc(tx('音轨混音与 3D 舞台'))}</div>
                <div class="stem-sub" id="stemMixerSubtitle">${esc(tx('单槽轻量化推理 · 显存上限 ≤ 180 MB · 零相位漂移混音'))}</div>
            </div>
            <button type="button" class="search-close stem-close-btn" id="stemCloseBtn" title="${esc(tx('关闭'))}" aria-label="${esc(tx('关闭'))}">✕</button>
        </div>
        <div class="stem-tabs" id="stemTabBar" role="tablist">
            <button type="button" class="stem-tab active" data-stem-tab="mixer" role="tab">${esc(tx('多轨混音'))}</button>
            <button type="button" class="stem-tab" data-stem-tab="stage3d" role="tab">${esc(tx('3D 乐器舞台'))}</button>
            <button type="button" class="stem-tab" data-stem-tab="ai" role="tab">${esc(tx('AI 曲目解析'))}</button>
        </div>
        <div class="stem-progress" id="stemProgressWrap" style="display:none;">
            <div class="stem-progress-text" id="stemProgressText"></div>
            <div class="stem-progress-track"><div class="stem-progress-fill" id="stemProgressFill"></div></div>
        </div>
        <div class="stem-pane active" data-stem-pane="mixer" id="stemPaneMixer">
            <div class="stem-pill-row" id="stemModeRow"></div>
            <div class="stem-action-row">
                <button type="button" class="stem-primary-btn" id="stemRunSeparateBtn">${esc(tx('分离当前歌曲音轨'))}</button>
                <button type="button" class="stem-sec-btn" id="stemRunAlignBtn">${esc(tx('干声离线逐字对齐'))}</button>
                <button type="button" class="stem-sec-btn" id="stemDisableBtn" style="display:none;">${esc(tx('切回原曲'))}</button>
            </div>
            <div class="stem-pill-row" id="stemPresetRow" style="display:none;"></div>
            <div class="stem-pitch-row" id="stemPitchRow" style="display:none;">
                <span class="stem-pitch-lbl">${esc(tx('移调'))}</span>
                <div class="stem-pitch-ctrls">
                    <button type="button" class="stem-mini-btn" id="stemPitchDown">-1</button>
                    <span class="stem-pitch-val" id="stemPitchVal">0 st</span>
                    <button type="button" class="stem-mini-btn" id="stemPitchUp">+1</button>
                    <button type="button" class="stem-mini-btn" id="stemPitchReset">${esc(tx('原调'))}</button>
                </div>
            </div>
            <div class="stem-faders" id="stemFadersContainer"></div>
        </div>
        <div class="stem-pane" data-stem-pane="stage3d" id="stemPaneStage3d">
            <div class="stem-stage-bar">
                <label class="stem-switch">
                    <input type="checkbox" id="stemSpatialToggle">
                    <span>${esc(tx('开启 3D 声场'))}</span>
                </label>
                <label class="stem-switch">
                    <input type="checkbox" id="stemOrbitToggle">
                    <span>${esc(tx('8D 环绕巡游'))}</span>
                </label>
            </div>
            <div class="stem-pill-row" id="stemSpatialPresetRow"></div>
            <div class="stem-stage-wrap">
                <canvas class="stem-stage-canvas" id="stemStageCanvas" width="420" height="270"></canvas>
                <div class="stem-stage-cta" id="stemStageCta" style="display:none;">
                    <button type="button" class="stem-primary-btn" id="stemStageQuickSepBtn">${esc(tx('一键分离并进入 3D 舞台'))}</button>
                </div>
            </div>
            <div class="stem-stage-foot">
                <span class="stem-stage-coord" id="stemStageCoord"></span>
                <span class="stem-stage-tip">${esc(tx('拖拽乐器球调整声像与距离 · 滚轮调节高度 · 佩戴耳机效果更震撼'))}</span>
            </div>
        </div>
        <div class="stem-pane" data-stem-pane="ai" id="stemPaneAi">
            <div class="stem-action-row">
                <button type="button" class="stem-primary-btn" id="stemAnalyzeBtn">${esc(tx('本地极速解析当前歌曲'))}</button>
                <button type="button" class="stem-sec-btn" id="stemAiAlignBtn">${esc(tx('干声离线逐字对齐'))}</button>
            </div>
            <div class="stem-ai-body" id="stemAiBody"></div>
        </div>
    `;

    document.body.appendChild(panel);
    _panelEl = panel;

    /* 模式选择 pills */
    const modeRow = panel.querySelector('#stemModeRow');
    const modes = [
        { id: '2stem', label: '2 轨（人声/伴奏）' },
        { id: '4stem', label: '4 轨（BS-RoFormer 原生）' },
        { id: '6stem', label: '6 轨（鼓/贝斯/吉他/钢琴）' },
        { id: '7stem', label: '7 轨（+ 弦乐）' },
    ];
    if (modeRow) {
        for (const m of modes) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'stem-pill' + (m.id === _selectedMode ? ' active' : '');
            b.dataset.stemMode = m.id;
            b.textContent = tx(m.label);
            b.addEventListener('click', () => {
                _selectedMode = m.id;
                modeRow.querySelectorAll('.stem-pill').forEach((el) => {
                    el.classList.toggle('active', el.getAttribute('data-stem-mode') === _selectedMode);
                });
            });
            modeRow.appendChild(b);
        }
    }

    /* 混音快捷预设 */
    const presetRow = panel.querySelector('#stemPresetRow');
    if (presetRow) {
        for (const [k, p] of Object.entries(STEM_PRESETS)) {
            const pb = document.createElement('button');
            pb.type = 'button';
            pb.className = 'stem-pill';
            pb.textContent = tx(p.label);
            pb.addEventListener('click', () => applyStemPreset(k));
            presetRow.appendChild(pb);
        }
    }

    /* 3D 空间舞台预设 */
    const spRow = panel.querySelector('#stemSpatialPresetRow');
    if (spRow) {
        for (const [k, p] of Object.entries(SPATIAL_STAGE_PRESETS)) {
            const pb = document.createElement('button');
            pb.type = 'button';
            pb.className = 'stem-pill';
            pb.dataset.spatialPreset = k;
            pb.textContent = tx(p.label);
            pb.addEventListener('click', () => {
                applySpatialPreset(k);
                _syncSpatialControls();
            });
            spRow.appendChild(pb);
        }
    }

    /* 标签页切换 */
    panel.querySelectorAll('.stem-tab').forEach((tabBtn) => {
        tabBtn.addEventListener('click', () => {
            const next = /** @type {'mixer'|'stage3d'|'ai'} */ (tabBtn.getAttribute('data-stem-tab') || 'mixer');
            _switchTab(next);
        });
    });

    panel.querySelector('#stemCloseBtn')?.addEventListener('click', hideStemMixer);
    panel.querySelector('#stemRunSeparateBtn')?.addEventListener('click', () => { void runSeparateAndMix(false); });
    panel.querySelector('#stemRunAlignBtn')?.addEventListener('click', () => { void runOfflineWordAlign(); });
    panel.querySelector('#stemAiAlignBtn')?.addEventListener('click', () => { void runOfflineWordAlign(); });
    panel.querySelector('#stemDisableBtn')?.addEventListener('click', () => {
        deactivateStemMix();
        void unloadAiAudioVram();
        showToast('已切回原曲并释放多轨缓冲');
    });
    panel.querySelector('#stemPitchDown')?.addEventListener('click', () => {
        setStemDetuneSemitones((getStemMixerState().detuneSemitones || 0) - 1);
    });
    panel.querySelector('#stemPitchUp')?.addEventListener('click', () => {
        setStemDetuneSemitones((getStemMixerState().detuneSemitones || 0) + 1);
    });
    panel.querySelector('#stemPitchReset')?.addEventListener('click', () => {
        setStemDetuneSemitones(0);
    });
    panel.querySelector('#stemSpatialToggle')?.addEventListener('change', (e) => {
        setSpatialEnabled(Boolean(/** @type {HTMLInputElement} */ (e.target).checked));
        _syncSpatialControls();
    });
    panel.querySelector('#stemOrbitToggle')?.addEventListener('change', (e) => {
        setSpatialOrbit(Boolean(/** @type {HTMLInputElement} */ (e.target).checked));
        _syncSpatialControls();
    });
    panel.querySelector('#stemStageQuickSepBtn')?.addEventListener('click', () => {
        void runSeparateAndMix(true);
    });
    panel.querySelector('#stemAnalyzeBtn')?.addEventListener('click', () => {
        void runTrackAnalysis();
    });

    _bindStage3dInteractions(/** @type {HTMLCanvasElement|null} */ (panel.querySelector('#stemStageCanvas')));
    return panel;
}

function _switchTab(tab) {
    _activeTab = tab;
    if (!_panelEl) return;
    _panelEl.querySelectorAll('.stem-tab').forEach((el) => {
        el.classList.toggle('active', el.getAttribute('data-stem-tab') === tab);
    });
    _panelEl.querySelectorAll('.stem-pane').forEach((el) => {
        el.classList.toggle('active', el.getAttribute('data-stem-pane') === tab);
    });
    if (tab === 'stage3d') {
        _syncSpatialControls();
        _startStageLoop();
    } else {
        _stopStageLoop();
    }
    if (tab === 'ai') {
        _renderAiAnalysis();
    }
}

function _setProgress(visible, ratio, text) {
    const wrap = document.getElementById('stemProgressWrap');
    const fill = document.getElementById('stemProgressFill');
    const msg = document.getElementById('stemProgressText');
    if (wrap) wrap.style.display = visible ? 'flex' : 'none';
    if (fill) fill.style.width = `${Math.max(0, Math.min(100, Math.round((ratio || 0) * 100)))}%`;
    if (msg && text !== undefined) msg.textContent = text;
}

/* ==================== 1. 多轨混音推子与移调渲染 ==================== */
function _renderFaders() {
    const st = getStemMixerState();
    const urls = getStemUrls();
    const faders = document.getElementById('stemFadersContainer');
    const presetRow = document.getElementById('stemPresetRow');
    const pitchRow = document.getElementById('stemPitchRow');
    const pitchVal = document.getElementById('stemPitchVal');
    const btnOff = document.getElementById('stemDisableBtn');
    const sub = document.getElementById('stemMixerSubtitle');

    if (presetRow) presetRow.style.display = st.active ? 'flex' : 'none';
    if (pitchRow) pitchRow.style.display = st.active ? 'flex' : 'none';
    if (btnOff) btnOff.style.display = st.active ? 'inline-flex' : 'none';
    if (pitchVal) {
        const s = Number(st.detuneSemitones) || 0;
        pitchVal.textContent = s > 0 ? `+${s} st` : `${s} st`;
    }
    if (sub && _lastEngineLabel) {
        sub.textContent = `引擎：${_lastEngineLabel} · 显存上限 ≤ 180 MB`;
    }
    _syncSpatialControls();
    if (!faders) return;
    faders.textContent = '';

    if (!st.active || !st.stems.length) {
        const empty = document.createElement('div');
        empty.className = 'stem-empty-hint';
        empty.textContent = '点击上方「分离当前歌曲音轨」即可实时调节人声、鼓组、贝斯、吉他、钢琴、弦乐音量，并进入 3D 空间乐器舞台自由摆位；已支持 Mini-BS-RoFormer-V2 GPU 加速（显存 ≤ 180 MB）。';
        faders.appendChild(empty);
        return;
    }

    for (const stemKey of st.stems) {
        const meta = /** @type {Record<string, any>} */ (STEM_META)[stemKey] || { label: stemKey, color: '#94a3b8' };
        const vol = st.volumes[stemKey] !== undefined ? st.volumes[stemKey] : 1;
        const isMuted = st.muted.includes(stemKey);
        const isSolo = st.solo === stemKey;

        const row = document.createElement('div');
        row.className = 'stem-fader-row';

        const dot = document.createElement('span');
        dot.className = 'stem-dot';
        dot.style.background = meta.color;

        const lbl = document.createElement('span');
        lbl.className = 'stem-lbl';
        lbl.textContent = meta.label;

        const slider = document.createElement('input');
        slider.type = 'range';
        slider.min = '0';
        slider.max = '2';
        slider.step = '0.02';
        slider.value = String(vol);
        slider.className = 'stem-slider';
        slider.style.accentColor = meta.color;

        const pct = document.createElement('span');
        pct.className = 'stem-pct';
        pct.textContent = `${Math.round(vol * 100)}%`;

        slider.addEventListener('input', () => {
            const v = parseFloat(slider.value);
            pct.textContent = `${Math.round(v * 100)}%`;
            setStemVolume(stemKey, v);
        });

        const mkFlag = (txt, active, cls, fn) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = `stem-flag-btn${active ? ' ' + cls : ''}`;
            b.textContent = txt;
            b.addEventListener('click', fn);
            return b;
        };
        const btnM = mkFlag('M', isMuted, 'is-mute', () => toggleStemMute(stemKey));
        const btnS = mkFlag('S', isSolo, 'is-solo', () => toggleStemSolo(stemKey));

        row.append(dot, lbl, slider, pct, btnM, btnS);

        if (urls[stemKey]) {
            const dl = document.createElement('a');
            dl.className = 'stem-dl-btn';
            dl.href = urls[stemKey];
            dl.download = `${_currentTrackTitle()}_${stemKey}.wav`;
            dl.title = `${tx('导出')} ${meta.label} WAV`;
            dl.textContent = '⬇';
            row.appendChild(dl);
        }
        faders.appendChild(row);
    }
}

/* ==================== 2. 3D 空间乐器舞台（交互式 HRTF 透视声场） ==================== */
function _syncSpatialControls() {
    if (!_panelEl) return;
    const st = getStemMixerState();
    const spToggle = /** @type {HTMLInputElement|null} */ (_panelEl.querySelector('#stemSpatialToggle'));
    const orbToggle = /** @type {HTMLInputElement|null} */ (_panelEl.querySelector('#stemOrbitToggle'));
    const cta = _panelEl.querySelector('#stemStageCta');
    if (spToggle) spToggle.checked = Boolean(st.spatialEnabled);
    if (orbToggle) orbToggle.checked = Boolean(st.orbitEnabled);
    if (cta) /** @type {HTMLElement} */ (cta).style.display = st.active ? 'none' : 'flex';
    _panelEl.querySelectorAll('[data-spatial-preset]').forEach((el) => {
        el.classList.toggle('active', el.getAttribute('data-spatial-preset') === st.spatialPreset);
    });
}

function _project3d(x, y, z, w, h) {
    /* 等距透视：x∈[-4.2,4.2], z∈[-4.2,4.2](-z为正前方), y∈[-2.2,2.2] */
    const cx = w * 0.5;
    const cy = h * 0.54;
    const depth = (z + 4.8) / 9.2; /* 0.06(远前) ~ 0.98(近后) */
    const persp = 0.72 + depth * 0.44;
    const floorX = cx + x * (w * 0.095) * persp;
    const floorY = cy + z * (h * 0.072) * persp;
    const elevOffset = y * 24 * persp;
    return {
        x: floorX,
        y: floorY - elevOffset,
        floorX,
        floorY,
        scale: persp,
    };
}

function _unprojectFloor(px, py, w, h) {
    const cx = w * 0.5;
    const cy = h * 0.54;
    /* 迭代两步求透视逆映射，拖动位置精准跟手 */
    let z = (py - cy) / (h * 0.072);
    for (let i = 0; i < 3; i++) {
        const persp = 0.72 + ((z + 4.8) / 9.2) * 0.44;
        z = (py - cy) / Math.max(8, h * 0.072 * persp);
    }
    z = Math.max(-4.0, Math.min(4.0, z));
    const persp = 0.72 + ((z + 4.8) / 9.2) * 0.44;
    const x = Math.max(-4.0, Math.min(4.0, (px - cx) / Math.max(10, w * 0.095 * persp)));
    return { x, z };
}

function _drawStageFrame() {
    const canvas = /** @type {HTMLCanvasElement|null} */ (document.getElementById('stemStageCanvas'));
    if (!canvas || !_panelEl || _panelEl.style.display === 'none' || _activeTab !== 'stage3d') {
        _stopStageLoop();
        return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const isLight = document.documentElement.getAttribute('data-aria-mod-mode') === 'light'
        || document.body.classList.contains('light-theme');

    ctx.clearRect(0, 0, w, h);

    /* 背景渐层 */
    const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.46, 12, w * 0.5, h * 0.54, w * 0.62);
    if (isLight) {
        bgGrad.addColorStop(0, 'rgba(99, 102, 241, 0.12)');
        bgGrad.addColorStop(1, 'rgba(15, 23, 42, 0.05)');
    } else {
        bgGrad.addColorStop(0, 'rgba(99, 102, 241, 0.20)');
        bgGrad.addColorStop(1, 'rgba(8, 10, 18, 0.55)');
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    /* 3D 透视同心圆声场网格 */
    const gridStroke = isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.13)';
    const textInk = isLight ? 'rgba(15, 23, 42, 0.55)' : 'rgba(255, 255, 255, 0.48)';
    ctx.strokeStyle = gridStroke;
    ctx.lineWidth = 1;

    for (const radius of [1.4, 2.7, 4.0]) {
        ctx.beginPath();
        for (let a = 0; a <= 48; a++) {
            const ang = (a / 48) * Math.PI * 2;
            const pt = _project3d(Math.cos(ang) * radius, 0, Math.sin(ang) * radius, w, h);
            if (a === 0) ctx.moveTo(pt.floorX, pt.floorY);
            else ctx.lineTo(pt.floorX, pt.floorY);
        }
        ctx.closePath();
        ctx.stroke();
    }

    /* 十字方位线 */
    const axisPairs = [
        [[-4.0, 0], [4.0, 0]],
        [[0, -4.0], [0, 4.0]],
    ];
    for (const [[x1, z1], [x2, z2]] of axisPairs) {
        const p1 = _project3d(x1, 0, z1, w, h);
        const p2 = _project3d(x2, 0, z2, w, h);
        ctx.beginPath();
        ctx.moveTo(p1.floorX, p1.floorY);
        ctx.lineTo(p2.floorX, p2.floorY);
        ctx.stroke();
    }

    /* 方位标注 */
    ctx.fillStyle = textInk;
    ctx.font = '600 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const frontLbl = _project3d(0, 0, -4.25, w, h);
    const backLbl = _project3d(0, 0, 4.3, w, h);
    const leftLbl = _project3d(-4.35, 0, 0, w, h);
    const rightLbl = _project3d(4.35, 0, 0, w, h);
    ctx.fillText('STAGE · 前方', frontLbl.floorX, Math.max(14, frontLbl.floorY));
    ctx.fillText('后方', backLbl.floorX, Math.min(h - 6, backLbl.floorY));
    ctx.fillText('L', Math.max(12, leftLbl.floorX), leftLbl.floorY + 3);
    ctx.fillText('R', Math.min(w - 12, rightLbl.floorX), rightLbl.floorY + 3);

    /* 听者中心节点 */
    const center = _project3d(0, 0, 0, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.arc(center.x, center.y, 14, 0, Math.PI * 2);
    ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.86)' : 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.fillStyle = isLight ? '#fff' : '#0f172a';
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🎧', center.x, center.y + 0.5);
    /* 前向听觉扇面指示 */
    ctx.beginPath();
    ctx.arc(center.x, center.y, 24, -Math.PI * 0.72, -Math.PI * 0.28);
    ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.32)' : 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    /* 乐器球体（按深度从远到近排序绘制，层次逼真） */
    const st = getStemMixerState();
    const posMap = getRenderedStemPositions();
    const energies = getStemEnergies();
    const items = Object.entries(posMap).map(([stem, p]) => ({
        stem,
        p,
        proj: _project3d(p.x, p.y, p.z, w, h),
    })).sort((a, b) => a.p.z - b.p.z);

    _orbHitMap.clear();
    const mutedSet = new Set(st.muted || []);

    for (const { stem, proj } of items) {
        const meta = /** @type {Record<string, any>} */ (STEM_META)[stem] || { label: stem, color: '#94a3b8' };
        const isMuted = mutedSet.has(stem) || (st.solo && st.solo !== stem);
        const energy = st.active && !isMuted ? (energies[stem] || 0) : 0;
        const isSel = _dragStem === stem || _hoverStem === stem;
        const baseR = (13 + energy * 7) * proj.scale;
        _orbHitMap.set(stem, { cx: proj.x, cy: proj.y, r: Math.max(16, baseR + 5) });

        /* 高度投影线 + 地面投影点 */
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(proj.floorX, proj.floorY);
        ctx.lineTo(proj.x, proj.y);
        ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.24)' : 'rgba(255, 255, 255, 0.28)';
        ctx.setLineDash([2, 2]);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.beginPath();
        ctx.ellipse(proj.floorX, proj.floorY, 7 * proj.scale, 3.2 * proj.scale, 0, 0, Math.PI * 2);
        ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.16)' : 'rgba(0, 0, 0, 0.42)';
        ctx.fill();

        /* 能量脉冲光环 */
        if (energy > 0.04 || isSel) {
            ctx.beginPath();
            ctx.arc(proj.x, proj.y, baseR + 5 + energy * 12, 0, Math.PI * 2);
            ctx.fillStyle = meta.color;
            ctx.globalAlpha = isSel ? 0.28 : Math.min(0.32, energy * 0.42);
            ctx.fill();
            ctx.globalAlpha = 1;
        }

        /* 球体本体 */
        ctx.beginPath();
        ctx.arc(proj.x, proj.y, baseR, 0, Math.PI * 2);
        ctx.fillStyle = meta.color;
        ctx.globalAlpha = isMuted ? 0.34 : 0.94;
        ctx.fill();
        ctx.lineWidth = isSel ? 2.4 : 1.4;
        ctx.strokeStyle = isSel ? '#ffffff' : 'rgba(255, 255, 255, 0.55)';
        ctx.stroke();
        ctx.globalAlpha = 1;

        /* 乐器中文短标 */
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 ${Math.round(10.5 * Math.min(1.1, proj.scale))}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(meta.label, proj.x, proj.y + 0.5);
        ctx.restore();
    }

    const coordEl = document.getElementById('stemStageCoord');
    if (coordEl) {
        const focus = _dragStem || _hoverStem;
        if (focus && posMap[focus]) {
            const p = posMap[focus];
            const meta = /** @type {Record<string, any>} */ (STEM_META)[focus] || { label: focus };
            coordEl.textContent = `${meta.label}  X:${p.x.toFixed(1)}  Y:${p.y.toFixed(1)}  Z:${p.z.toFixed(1)}`;
        } else {
            coordEl.textContent = st.spatialEnabled ? 'HRTF 3D 声场运行中' : '3D 声场待开启（拖动任意球体自动激活）';
        }
    }

    _stageRaf = requestAnimationFrame(_drawStageFrame);
}

function _startStageLoop() {
    if (_stageRaf) return;
    _stageRaf = requestAnimationFrame(_drawStageFrame);
}

function _stopStageLoop() {
    if (_stageRaf) {
        cancelAnimationFrame(_stageRaf);
        _stageRaf = 0;
    }
}

function _bindStage3dInteractions(canvas) {
    if (!canvas) return;
    const hitAt = (clientX, clientY) => {
        const r = canvas.getBoundingClientRect();
        const px = ((clientX - r.left) / Math.max(1, r.width)) * canvas.width;
        const py = ((clientY - r.top) / Math.max(1, r.height)) * canvas.height;
        let hit = '';
        let bestD = 9999;
        for (const [stem, b] of _orbHitMap.entries()) {
            const d = Math.hypot(px - b.cx, py - b.cy);
            if (d <= b.r && d < bestD) { bestD = d; hit = stem; }
        }
        return { hit, px, py };
    };

    canvas.addEventListener('pointerdown', (e) => {
        const { hit } = hitAt(e.clientX, e.clientY);
        if (!hit) return;
        _dragStem = hit;
        if (getStemMixerState().orbitEnabled) setSpatialOrbit(false);
        try { canvas.setPointerCapture(e.pointerId); } catch (_e) { /* ignore */ }
    });

    canvas.addEventListener('pointermove', (e) => {
        const { hit, px, py } = hitAt(e.clientX, e.clientY);
        _hoverStem = _dragStem || hit;
        canvas.style.cursor = _dragStem ? 'grabbing' : (hit ? 'grab' : 'default');
        if (!_dragStem) return;
        const { x, z } = _unprojectFloor(px, py, canvas.width, canvas.height);
        setStemPosition(_dragStem, { x, z });
    });

    const endDrag = () => { _dragStem = ''; };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);

    canvas.addEventListener('wheel', (e) => {
        const { hit } = hitAt(e.clientX, e.clientY);
        const target = _dragStem || hit;
        if (!target) return;
        e.preventDefault();
        const cur = getStemMixerState().positions[target] || { x: 0, y: 0, z: -1.6 };
        const dy = e.deltaY < 0 ? 0.25 : -0.25;
        setStemPosition(target, { y: cur.y + dy });
    }, { passive: false });
}

/* ==================== 3. 本地音频 AI 进阶解析（BPM / 调性 / 副歌定位 / 能量波形） ==================== */
function _toggleChorusLoop(sec) {
    if (!sec) return;
    if (_chorusLoopRange && Math.abs(_chorusLoopRange.startSec - sec.startSec) < 0.5) {
        _chorusLoopRange = null;
        showToast('已关闭副歌循环');
        _renderAiAnalysis();
        return;
    }
    _chorusLoopRange = { startSec: sec.startSec, endSec: sec.endSec };
    try {
        if (audio && Number.isFinite(sec.startSec)) {
            audio.currentTime = sec.startSec;
            if (audio.paused) audio.play().catch((e) => logCatch(TAG, e));
        }
    } catch (e) { logCatch(TAG, e); }
    showToast(`已开启副歌循环（${_fmtSec(sec.startSec)} ~ ${_fmtSec(sec.endSec)}）`);
    _renderAiAnalysis();
}

function _renderAiAnalysis() {
    const body = document.getElementById('stemAiBody');
    if (!body) return;
    const curUrl = _resolveCurrentAudioUrl();
    if (!_analysisData || _analysisTrackSrc !== curUrl) {
        body.innerHTML = `<div class="stem-empty-hint">${esc('点击上方「本地极速解析当前歌曲」，无需联网、零显存即可在 1 秒内提取 BPM 节拍、主调性（Camelot 混音码）、响度动态、全曲能量波形与核心副歌区间。')}</div>`;
        return;
    }
    const d = _analysisData;
    const keyLabel = (d.key && d.key.label) || '--';
    const camelot = (d.key && d.key.camelot) ? ` (${d.key.camelot})` : '';
    const bpmConf = Math.round((Number(d.bpmConfidence) || 0.7) * 100);
    const sections = Array.isArray(d.sections) ? d.sections : (d.chorus ? [d.chorus] : []);
    const curve = Array.isArray(d.energyCurve) ? d.energyCurve : [];
    const dur = Math.max(1, Number(d.durationSec) || (audio && audio.duration) || 1);

    const barsHtml = curve.map((val, idx) => {
        const ratio = (idx + 0.5) / Math.max(1, curve.length);
        const t = ratio * dur;
        const inChorus = sections.some((s) => t >= s.startSec && t <= s.endSec);
        const hPct = Math.max(10, Math.min(100, Math.round(val * 100)));
        return `<span class="stem-wbar${inChorus ? ' is-chorus' : ''}" data-seek-ratio="${ratio.toFixed(4)}" style="height:${hPct}%;" title="${esc(_fmtSec(t))}"></span>`;
    }).join('');

    const secHtml = sections.map((s, i) => {
        const looping = Boolean(_chorusLoopRange && Math.abs(_chorusLoopRange.startSec - s.startSec) < 0.5);
        return `
            <div class="stem-chorus-row">
                <div class="stem-chorus-meta">
                    <span class="stem-chorus-tag">${esc(s.label || '核心副歌')}</span>
                    <span class="stem-chorus-time">${esc(_fmtSec(s.startSec))} – ${esc(_fmtSec(s.endSec))}</span>
                </div>
                <div class="stem-chorus-btns">
                    <button type="button" class="stem-mini-btn" data-chorus-jump="${i}">${esc(tx('空降副歌'))}</button>
                    <button type="button" class="stem-mini-btn${looping ? ' active' : ''}" data-chorus-loop="${i}">${esc(tx('副歌循环'))}</button>
                </div>
            </div>
        `;
    }).join('');

    body.innerHTML = `
        <div class="stem-metrics-grid">
            <div class="stem-metric-card">
                <div class="stem-metric-k">${esc(tx('节拍 BPM'))}</div>
                <div class="stem-metric-v">${esc(String(d.bpm || '--'))}</div>
                <div class="stem-metric-s">置信度 ${bpmConf}%</div>
            </div>
            <div class="stem-metric-card">
                <div class="stem-metric-k">${esc(tx('主调性'))}</div>
                <div class="stem-metric-v">${esc(keyLabel)}</div>
                <div class="stem-metric-s">Camelot${esc(camelot)}</div>
            </div>
            <div class="stem-metric-card">
                <div class="stem-metric-k">${esc(tx('响度与动态'))}</div>
                <div class="stem-metric-v">${esc(String(d.loudnessDb ?? '--'))} dB</div>
                <div class="stem-metric-s">DR ${esc(String(d.dynamicRangeDb ?? '--'))} dB</div>
            </div>
            <div class="stem-metric-card">
                <div class="stem-metric-k">${esc(tx('律动氛围'))}</div>
                <div class="stem-metric-v stem-metric-v-sm">${esc(d.vibe || '--')}</div>
                <div class="stem-metric-s">${d.cached ? '本地缓存命中' : `耗时 ${d.elapsedSec || 0}s`}</div>
            </div>
        </div>
        <div class="stem-wave-box" id="stemWaveBox" title="点击任意能量柱空降跳转">${barsHtml}</div>
        <div class="stem-chorus-list">${secHtml}</div>
    `;

    body.querySelectorAll('[data-seek-ratio]').forEach((bar) => {
        bar.addEventListener('click', () => {
            const r = parseFloat(bar.getAttribute('data-seek-ratio') || '0');
            const total = (audio && Number.isFinite(audio.duration) && audio.duration > 0) ? audio.duration : dur;
            if (audio && Number.isFinite(r)) {
                try {
                    audio.currentTime = Math.max(0, Math.min(total, r * total));
                    if (audio.paused) audio.play().catch((e) => logCatch(TAG, e));
                } catch (e) { logCatch(TAG, e); }
            }
        });
    });

    body.querySelectorAll('[data-chorus-jump]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const idx = parseInt(btn.getAttribute('data-chorus-jump') || '0', 10);
            const sec = sections[idx];
            if (sec && audio) {
                try {
                    audio.currentTime = sec.startSec;
                    if (audio.paused) audio.play().catch((e) => logCatch(TAG, e));
                    showToast(`已空降副歌（${_fmtSec(sec.startSec)}）`);
                } catch (e) { logCatch(TAG, e); }
            }
        });
    });

    body.querySelectorAll('[data-chorus-loop]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const idx = parseInt(btn.getAttribute('data-chorus-loop') || '0', 10);
            _toggleChorusLoop(sections[idx]);
        });
    });
}

export async function runTrackAnalysis() {
    if (_analyzing) return null;
    const url = _resolveCurrentAudioUrl();
    if (!url) {
        showToast(tx('请先播放一首歌曲再执行曲目解析'));
        return null;
    }
    _analyzing = true;
    _setProgress(true, 0.25, '正在本地极速解析 BPM、调性与副歌结构（零显存）...');
    try {
        const res = await analyzeAudioTrack({ audioUrl: url });
        _analysisData = res;
        _analysisTrackSrc = url;
        _setProgress(false, 1, '');
        _renderAiAnalysis();
        showToast(`解析完成：${res.bpm} BPM · ${res.key?.label || ''}`);
        return res;
    } catch (e) {
        logWarn(TAG, '曲目解析失败:', e);
        _setProgress(false, 0, '');
        showToast('曲目解析失败: ' + (e && e.message ? e.message : '未知错误'));
        return null;
    } finally {
        _analyzing = false;
    }
}

/* ==================== 音轨分离与离线逐字对齐 ==================== */
async function runSeparateAndMix(enableSpatialAfter = false) {
    if (_busy) return;
    const url = _resolveCurrentAudioUrl();
    if (!url) {
        showToast('请先播放一首歌曲再进行音轨分离');
        return;
    }
    _busy = true;
    _activeAbort = new AbortController();
    _setProgress(true, 0.04, '正在唤醒本地轻量 AI 音频引擎（显存上限 ≤ 180 MB）...');
    try {
        const trackKey = _currentTrackKey();
        const res = await separateAudioStems({
            audioUrl: url,
            mode: /** @type {'2stem'|'6stem'|'7stem'} */ (_selectedMode),
            signal: _activeAbort.signal,
            onProgress: (p, msg) => _setProgress(true, p * 0.85, msg || '正在分轨...'),
        });
        _lastEngineLabel = res.engine || 'ai-worker';
        _setProgress(true, 0.90, '正在同步解码多路音轨到 3D 混音总线...');
        await activateStemMix(trackKey, res.stems, (done, total) => {
            _setProgress(true, 0.88 + 0.12 * (done / Math.max(1, total)), `解码音轨 ${done}/${total}...`);
        });
        if (enableSpatialAfter) {
            applySpatialPreset('live');
            setSpatialEnabled(true);
        }
        _setProgress(false, 1, '');
        _renderFaders();
        showToast(`分轨完成（${Object.keys(res.stems || {}).length} 轨，${res.elapsedSec || 0}s）`);
    } catch (e) {
        logWarn(TAG, '多音轨分离失败:', e);
        _setProgress(false, 0, '');
        showToast('音轨分离失败: ' + (e && e.message ? e.message : '未知错误'));
    } finally {
        _busy = false;
        _activeAbort = null;
    }
}

export async function runOfflineWordAlign() {
    if (_busy) return false;
    const url = _resolveCurrentAudioUrl();
    const curLyrics = (typeof globalThis !== 'undefined' && Array.isArray(globalThis.lyrics)) ? globalThis.lyrics : [];
    if (!url) {
        showToast('请先播放一首歌曲再执行离线逐字对齐');
        return false;
    }
    if (!curLyrics.length) {
        showToast('当前歌曲暂无行级歌词可供对齐');
        return false;
    }
    _busy = true;
    _activeAbort = new AbortController();
    _setProgress(true, 0.05, '正在分离纯净干声并执行高匹配度离线逐字对齐...');
    showToast('开始离线干声分离 + 逐字歌词对齐（显存 ≤ 180 MB）');
    try {
        const res = await alignLyricsOffline({
            audioUrl: url,
            lines: curLyrics,
            signal: _activeAbort.signal,
            onProgress: (p, msg) => _setProgress(true, p, msg || '正在逐行强制对齐...'),
        });
        const alignedLines = Array.isArray(res && res.lines) ? res.lines : [];
        if (!alignedLines.length) throw new Error('未返回有效逐字时间戳');

        const merged = curLyrics.map((orig, idx) => {
            const al = alignedLines[idx];
            if (!al || !Array.isArray(al.words) || !al.words.length) return orig;
            return Object.assign({}, orig, {
                start: al.start,
                end: al.end,
                words: al.words.map((w) => ({
                    text: w.text,
                    start: w.start,
                    end: w.end,
                    synthetic: false,
                })),
            });
        });
        state.lyrics = merged;
        renderLyrics(merged);
        _setProgress(false, 1, '');
        const pct = Math.round((Number(res.avgConfidence) || 0.85) * 100);
        logInfo(TAG, `离线逐字对齐成功：${merged.length} 行，匹配度 ${pct}% (${res.engine || ''})`);
        showToast(`离线逐字歌词已生效（${merged.length} 行，匹配度 ${pct}%）`);
        return true;
    } catch (e) {
        logWarn(TAG, '离线逐字对齐失败:', e);
        _setProgress(false, 0, '');
        showToast('离线逐字对齐失败: ' + (e && e.message ? e.message : '未知错误'));
        return false;
    } finally {
        _busy = false;
        _activeAbort = null;
    }
}

export async function openStemMixer(initialTab) {
    const panel = _ensurePanel();
    if (!panel) return;
    panel.style.display = 'flex';
    panel.classList.add('visible');
    if (initialTab && ['mixer', 'stage3d', 'ai'].includes(initialTab)) {
        _switchTab(/** @type {'mixer'|'stage3d'|'ai'} */ (initialTab));
    } else if (_activeTab === 'stage3d') {
        _startStageLoop();
    }
    _renderFaders();
    if (_activeTab === 'ai') _renderAiAnalysis();
    try {
        const st = await getAiAudioStatus();
        const sub = document.getElementById('stemMixerSubtitle');
        if (st && st.ok && st.capabilities && sub) {
            const cap = st.capabilities;
            const sepName = cap.activeSeparator && cap.activeSeparator !== 'dsp-spectral'
                ? cap.activeSeparator
                : (cap.hasGpuProvider ? 'ONNX GPU 加速' : '轻量频谱/CPU 引擎');
            sub.textContent = `${sepName} · 单槽显存上限 ≤ ${cap.vramLimitMB || 180} MB · 零相位漂移混音`;
        }
    } catch (e) { logCatch(TAG, e); }
}

export function hideStemMixer() {
    _stopStageLoop();
    if (_panelEl) {
        _panelEl.classList.remove('visible');
        _panelEl.style.display = 'none';
    }
}

function _mountUiEntryButtons() {
    if (typeof document === 'undefined') return;
    const eqActions = document.querySelector('#eqPanel .eq-header-actions');
    if (eqActions && !document.getElementById('eqOpenStemMixerBtn')) {
        const btn = document.createElement('button');
        btn.id = 'eqOpenStemMixerBtn';
        btn.type = 'button';
        btn.className = 'eq-header-btn';
        btn.textContent = '音轨混音';
        btn.title = '多音轨分离、3D 空间乐器舞台与 AI 曲目解析';
        btn.addEventListener('click', () => { void openStemMixer(); });
        eqActions.insertBefore(btn, eqActions.firstChild);
    }

    const lsModal = document.querySelector('#lyricSourceOverlay .lyric-source-panel');
    if (lsModal && !document.getElementById('lsOfflineAlignBtn')) {
        const bar = document.createElement('div');
        bar.style.cssText = 'padding:10px 16px 14px;border-top:1px solid rgba(255,255,255,0.10);display:flex;gap:8px;align-items:center;justify-content:space-between;';
        const btnA = document.createElement('button');
        btnA.id = 'lsOfflineAlignBtn';
        btnA.type = 'button';
        btnA.className = 'setting-btn primary';
        btnA.textContent = '离线人声分离 + 逐字对齐';
        btnA.style.cssText = 'flex:1;padding:8px 12px;border-radius:10px;font-size:12.5px;cursor:pointer;';
        btnA.addEventListener('click', () => {
            document.getElementById('lyricSourceOverlay')?.classList.remove('visible');
            void runOfflineWordAlign();
        });
        const btnM = document.createElement('button');
        btnM.type = 'button';
        btnM.className = 'setting-btn';
        btnM.textContent = '音轨混音台';
        btnM.style.cssText = 'padding:8px 12px;border-radius:10px;font-size:12.5px;cursor:pointer;';
        btnM.addEventListener('click', () => {
            document.getElementById('lyricSourceOverlay')?.classList.remove('visible');
            void openStemMixer();
        });
        bar.append(btnA, btnM);
        lsModal.appendChild(bar);
    }
}

/* 切歌自动释放上一首的多轨解码缓冲与副歌循环 */
registerAudioListener('emptied', () => {
    const cur = (audio && (audio.currentSrc || audio.src)) || '';
    if (cur !== _lastTrackSrc) {
        _lastTrackSrc = cur;
        _chorusLoopRange = null;
        if (getStemMixerState().active) {
            deactivateStemMix();
        }
    }
});

/* 副歌自动循环守卫 */
registerAudioListener('timeupdate', () => {
    if (!_chorusLoopRange || !audio || audio.paused) return;
    if (audio.currentTime >= _chorusLoopRange.endSec) {
        try { audio.currentTime = _chorusLoopRange.startSec; } catch (e) { logCatch(TAG, e); }
    }
});

subscribeStemMixer(() => {
    if (_panelEl && _panelEl.style.display !== 'none') _renderFaders();
});

if (typeof window !== 'undefined') {
    if (window.Aria) {
        window.Aria.openStemMixer = openStemMixer;
        window.Aria.hideStemMixer = hideStemMixer;
        window.Aria.runOfflineWordAlign = runOfflineWordAlign;
        window.Aria.runTrackAnalysis = runTrackAnalysis;
        window.Aria.getStemMixerState = getStemMixerState;
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', _mountUiEntryButtons, { once: true });
    } else {
        _mountUiEntryButtons();
    }
}
