/* ============================================================
 * 328-mv-exporter.js — 高潮 30 秒 MV 一键导出器
 *
 * 自动衔接升级后的三层高潮区间，实时合成视觉画面（支持捕获当前视觉 Canvas
 * 或原生合成高定模糊封面 + 实时动态歌词卡片）与 Web Audio 伴音，
 * 经由 MediaRecorder 本地离线录制并一键导出 .webm 视频，零服务器上传。
 * ============================================================ */
import { audio } from './20-lyrics-render.js';
import { showToast } from './155-random-toast-match.js';
import { state } from '../infrastructure/state.js';
import { registerAudioListener } from '../core/dualDeck.js';
import { translatePhrase } from '../core/i18n.js';
import { esc } from '../utils/formatters.js';
import { logCatch, logWarn } from '../services/log.js';

const TAG = 'mvExporter';
const OVERLAY_ID = 'ariaMvExportOverlay';

let _recording = false;
/** @type {MediaRecorder|null} */
let _recorder = null;
/** @type {number} */
let _drawRaf = 0;
/** @type {number} */
let _progressTimer = 0;
/** @type {BlobPart[]} */
let _chunks = [];
let _recStartSec = 0;
let _recEndSec = 30;
let _recAspect = /** @type {'16:9'|'9:16'} */ ('16:9');
let _recFps = 30;

function tx(zh) {
    try { return translatePhrase(zh); } catch (e) { logCatch(TAG, e); return zh; }
}

function _fmtSec(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function _getDefaultChorusWindow() {
    const dur = (audio && Number.isFinite(audio.duration) && audio.duration > 0) ? audio.duration : 180;
    const segs = Array.isArray(globalThis.currentChorusSegments) ? globalThis.currentChorusSegments : [];
    if (segs.length > 0 && Number.isFinite(segs[0].start) && Number.isFinite(segs[0].end)) {
        const start = Math.max(0, Math.floor(segs[0].start));
        const end = Math.min(dur, Math.max(start + 8, Math.min(start + 30, Math.ceil(segs[0].end))));
        return { start, end, fromChorus: true };
    }
    const cur = (audio && Number.isFinite(audio.currentTime)) ? Math.floor(audio.currentTime) : 0;
    const start = Math.min(Math.max(0, cur), Math.max(0, dur - 15));
    return { start, end: Math.min(dur, start + 30), fromChorus: false };
}

function _findActiveVisualCanvas() {
    const canvases = document.querySelectorAll('canvas');
    /** @type {HTMLCanvasElement|null} */
    let best = null;
    let bestArea = 0;
    for (const c of canvases) {
        if (!(c instanceof HTMLCanvasElement)) continue;
        if (c.id === 'stemStageCanvas' || c.id === 'stemPitchCanvas') continue;
        const rect = c.getBoundingClientRect();
        if (rect.width < 240 || rect.height < 180) continue;
        const style = window.getComputedStyle(c);
        if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') < 0.08) {
            continue;
        }
        const area = rect.width * rect.height;
        if (area > bestArea) {
            bestArea = area;
            best = c;
        }
    }
    return best;
}

function _lyricStartSec(line) {
    if (!line || typeof line !== 'object') return 0;
    if (Number.isFinite(Number(line.start))) {
        const s = Number(line.start);
        /* Aria 解析后的歌词行 start 单位为毫秒（ms）；兼容测试/外部传入的秒值 */
        return (line.words || s > 600 || Number.isFinite(Number(line.end))) ? s / 1000 : s;
    }
    const t = Number(line.time || 0);
    return t > 600 ? t / 1000 : t;
}

function _lyricMainText(line) {
    if (!line || typeof line !== 'object') return '';
    return String(line.original ?? line.text ?? line.lyric ?? '').trim();
}

function _lyricTransText(line) {
    if (!line || typeof line !== 'object') return '';
    return String(line.translated ?? line.translation ?? line.trans ?? '').trim();
}

function _findCurrentLyricLine(nowSec) {
    const list = Array.isArray(state.lyrics) ? state.lyrics : [];
    if (!list.length) return { current: '', next: '', trans: '' };
    let idx = -1;
    for (let i = 0; i < list.length; i++) {
        const t = _lyricStartSec(list[i]);
        if (t <= nowSec + 0.15) idx = i;
        else break;
    }
    if (idx < 0) idx = 0;
    const cur = list[idx] || {};
    const nxt = list[idx + 1] || {};
    return {
        current: _lyricMainText(cur),
        trans: _lyricTransText(cur),
        next: _lyricMainText(nxt),
    };
}

function _pickRecorderMime() {
    if (typeof MediaRecorder === 'undefined') return '';
    const list = [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=vp9',
        'video/webm',
    ];
    for (const m of list) {
        try {
            if (MediaRecorder.isTypeSupported(m)) return m;
        } catch (e) { logCatch(TAG, e); }
    }
    return '';
}

function _loadCoverImage(src) {
    return new Promise((resolve) => {
        if (!src) { resolve(null); return; }
        const img = new Image();
        img.crossOrigin = 'anonymous';
        const timer = setTimeout(() => resolve(null), 2500);
        img.onload = () => { clearTimeout(timer); resolve(img); };
        img.onerror = () => { clearTimeout(timer); resolve(null); };
        img.src = src.startsWith('http') && !src.includes('127.0.0.1') && !src.includes('localhost')
            ? `/proxy?url=${encodeURIComponent(src)}`
            : src;
    });
}

function _wrapLines(ctx, text, maxW) {
    if (!text) return [];
    const out = [];
    let cur = '';
    for (const ch of text) {
        const test = cur + ch;
        if (ctx.measureText(test).width > maxW && cur) {
            out.push(cur);
            cur = ch;
        } else {
            cur = test;
        }
    }
    if (cur) out.push(cur);
    return out.slice(0, 3);
}

/** @type {MediaStreamAudioDestinationNode|null} */
let _audioTapDest = null;

function _disconnectAudioTap() {
    if (_audioTapDest && window.playerAudioAnalyser) {
        try { window.playerAudioAnalyser.disconnect(_audioTapDest); } catch (e) { logCatch(TAG, e); }
    }
    _audioTapDest = null;
}

function _stopRecording(exportNow = true) {
    _recording = false;
    if (_drawRaf) { cancelAnimationFrame(_drawRaf); _drawRaf = 0; }
    if (_progressTimer) { clearInterval(_progressTimer); _progressTimer = 0; }
    if (_recorder && _recorder.state !== 'inactive') {
        try {
            if (!exportNow) _chunks = [];
            _recorder.stop();
        } catch (e) { logCatch(TAG, e); }
    }
    _disconnectAudioTap();
    _syncControls();
}

function _syncControls() {
    const startBtn = document.getElementById('mvStartBtn');
    const stopBtn = document.getElementById('mvStopBtn');
    const statusEl = document.getElementById('mvStatusText');
    if (startBtn) startBtn.style.display = _recording ? 'none' : 'inline-flex';
    if (stopBtn) stopBtn.style.display = _recording ? 'inline-flex' : 'none';
    if (statusEl && !_recording) {
        statusEl.textContent = tx('就绪 · 本地离线录制，自动混合当前画面与原声伴音');
    }
}

async function _startRecording() {
    if (_recording) return;
    if (!audio || !(audio.currentSrc || audio.src)) {
        showToast(tx('请先播放一首歌曲再导出高潮 MV'));
        return;
    }
    if (typeof MediaRecorder === 'undefined') {
        showToast(tx('当前浏览器环境不支持 MediaRecorder 导出视频'));
        return;
    }

    const startInput = /** @type {HTMLInputElement|null} */ (document.getElementById('mvStartSec'));
    const endInput = /** @type {HTMLInputElement|null} */ (document.getElementById('mvEndSec'));
    const dur = (audio.duration && Number.isFinite(audio.duration)) ? audio.duration : 240;
    _recStartSec = Math.max(0, Math.min(dur - 3, Number(startInput?.value || 0)));
    _recEndSec = Math.max(_recStartSec + 5, Math.min(dur, Number(endInput?.value || (_recStartSec + 30))));
    if (_recEndSec - _recStartSec > 45) {
        _recEndSec = _recStartSec + 45;
        if (endInput) endInput.value = String(Math.round(_recEndSec));
    }

    const width = _recAspect === '9:16' ? 720 : 1280;
    const height = _recAspect === '9:16' ? 1280 : 720;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const csd = globalThis.currentSongData || {};
    const title = String(csd.title || csd.song || csd.name || 'Aria Clip').trim();
    const artist = String(csd.artist || csd.singer || '').trim();
    const coverImg = await _loadCoverImage(csd.cover || '');
    const liveVisualCanvas = _findActiveVisualCanvas();

    const videoStream = canvas.captureStream(_recFps);
    /** @type {MediaStreamTrack[]} */
    const tracks = [...videoStream.getVideoTracks()];

    /* 混合伴音轨道（优先从 Web Audio 主总线 Analyser 分流，兼容 EQ/空间音频/双 Deck；失败再回落 captureStream） */
    let hasAudioTrack = false;
    try {
        if (state.audioCtx && window.playerAudioAnalyser && typeof state.audioCtx.createMediaStreamDestination === 'function') {
            _disconnectAudioTap();
            _audioTapDest = state.audioCtx.createMediaStreamDestination();
            window.playerAudioAnalyser.connect(_audioTapDest);
            for (const at of _audioTapDest.stream.getAudioTracks()) {
                tracks.push(at);
                hasAudioTrack = true;
            }
        }
    } catch (e) { logCatch(TAG, e); }
    if (!hasAudioTrack) {
        try {
            const cap = typeof audio.captureStream === 'function'
                ? audio.captureStream()
                : (typeof audio.mozCaptureStream === 'function' ? audio.mozCaptureStream() : null);
            if (cap) {
                for (const at of cap.getAudioTracks()) {
                    tracks.push(at);
                    hasAudioTrack = true;
                }
            }
        } catch (e) { logCatch(TAG, e); }
    }

    const mixedStream = new MediaStream(tracks);
    const mime = _pickRecorderMime();
    _chunks = [];
    try {
        _recorder = new MediaRecorder(mixedStream, mime ? { mimeType: mime, videoBitsPerSecond: 4_500_000 } : undefined);
    } catch (e) {
        logWarn(TAG, '创建 MediaRecorder 失败:', e);
        showToast(tx('初始化视频编码器失败'));
        return;
    }

    _recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) _chunks.push(ev.data);
    };
    _recorder.onstop = () => {
        if (!_chunks.length) return;
        const blob = new Blob(_chunks, { type: mime || 'video/webm' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const safeName = title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 48) || 'aria_mv';
        a.href = url;
        a.download = `${safeName}_${_fmtSec(_recStartSec).replace(':', '-')}.webm`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        showToast(tx('高潮 MV 已导出并开始下载'));
    };

    const drawFrame = () => {
        if (!_recording) return;
        const nowSec = audio.currentTime || _recStartSec;
        const prog = Math.max(0, Math.min(1, (nowSec - _recStartSec) / Math.max(1, _recEndSec - _recStartSec)));

        /* 背景层：优先合成当前活跃视觉画布，其次封面高斯底色 */
        ctx.fillStyle = '#090c14';
        ctx.fillRect(0, 0, width, height);
        let drewVisual = false;
        if (liveVisualCanvas && liveVisualCanvas.width > 0 && liveVisualCanvas.height > 0) {
            try {
                const scale = Math.max(width / liveVisualCanvas.width, height / liveVisualCanvas.height);
                const dw = liveVisualCanvas.width * scale;
                const dh = liveVisualCanvas.height * scale;
                ctx.drawImage(liveVisualCanvas, (width - dw) / 2, (height - dh) / 2, dw, dh);
                drewVisual = true;
            } catch (e) { logCatch(TAG, e); }
        }
        if (!drewVisual && coverImg) {
            ctx.save();
            ctx.filter = 'blur(38px) saturate(1.35) brightness(0.55)';
            const scale = Math.max(width / coverImg.width, height / coverImg.height) * 1.15;
            const dw = coverImg.width * scale;
            const dh = coverImg.height * scale;
            ctx.drawImage(coverImg, (width - dw) / 2, (height - dh) / 2, dw, dh);
            ctx.restore();
        }
        /* 底部微暗渐变保证歌词可读 */
        const grad = ctx.createLinearGradient(0, height * 0.25, 0, height);
        grad.addColorStop(0, 'rgba(6, 9, 16, 0.12)');
        grad.addColorStop(1, 'rgba(6, 9, 16, 0.82)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);

        /* 封面与曲目角标 */
        const pad = _recAspect === '9:16' ? 52 : 64;
        const coverSize = _recAspect === '9:16' ? 116 : 96;
        if (coverImg) {
            ctx.save();
            ctx.beginPath();
            ctx.roundRect(pad, pad, coverSize, coverSize, 18);
            ctx.clip();
            ctx.drawImage(coverImg, pad, pad, coverSize, coverSize);
            ctx.restore();
        }
        const metaX = coverImg ? pad + coverSize + 22 : pad;
        ctx.fillStyle = 'rgba(255,255,255,0.96)';
        ctx.font = '700 30px "Microsoft YaHei", system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(title.slice(0, 26), metaX, pad + 42);
        ctx.fillStyle = 'rgba(255,255,255,0.68)';
        ctx.font = '500 21px "Microsoft YaHei", system-ui, sans-serif';
        ctx.fillText(artist.slice(0, 32), metaX, pad + 78);

        /* 中央实时歌词渲染 */
        const lyr = _findCurrentLyricLine(nowSec);
        ctx.textAlign = 'center';
        const centerY = _recAspect === '9:16' ? height * 0.56 : height * 0.58;
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 ${_recAspect === '9:16' ? 40 : 44}px "Microsoft YaHei", system-ui, sans-serif`;
        const mainLines = _wrapLines(ctx, lyr.current || title, width - pad * 2);
        mainLines.forEach((line, i) => {
            ctx.fillText(line, width / 2, centerY + i * 56);
        });
        if (lyr.trans) {
            ctx.fillStyle = 'rgba(255,255,255,0.72)';
            ctx.font = '500 24px "Microsoft YaHei", system-ui, sans-serif';
            ctx.fillText(lyr.trans.slice(0, 42), width / 2, centerY + mainLines.length * 56 + 14);
        } else if (lyr.next) {
            ctx.fillStyle = 'rgba(255,255,255,0.45)';
            ctx.font = '500 24px "Microsoft YaHei", system-ui, sans-serif';
            ctx.fillText(lyr.next.slice(0, 36), width / 2, centerY + mainLines.length * 56 + 18);
        }

        /* 底部进度条与水印 */
        const barY = height - pad;
        ctx.fillStyle = 'rgba(255,255,255,0.20)';
        ctx.fillRect(pad, barY, width - pad * 2, 5);
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(pad, barY, (width - pad * 2) * prog, 5);
        ctx.textAlign = 'right';
        ctx.fillStyle = 'rgba(255,255,255,0.48)';
        ctx.font = '600 16px system-ui, sans-serif';
        ctx.fillText('Aria Music Studio', width - pad, barY - 14);

        _drawRaf = requestAnimationFrame(drawFrame);
    };

    try {
        const needSeek = Math.abs((audio.currentTime || 0) - _recStartSec) > 0.35;
        if (needSeek) {
            await new Promise((resolve) => {
                let done = false;
                const finish = () => {
                    if (done) return;
                    done = true;
                    audio.removeEventListener('seeked', finish);
                    resolve();
                };
                audio.addEventListener('seeked', finish, { once: true });
                setTimeout(finish, 900);
                audio.currentTime = _recStartSec;
            });
        }
        if (audio.paused) await audio.play();
    } catch (e) { logCatch(TAG, e); }

    _recording = true;
    _syncControls();
    _recorder.start(250);
    _drawRaf = requestAnimationFrame(drawFrame);

    const statusEl = document.getElementById('mvStatusText');
    const barFill = document.getElementById('mvProgressFill');
    if (statusEl) {
        statusEl.textContent = hasAudioTrack
            ? tx('正在录制高潮 MV（音画同步）...')
            : tx('正在录制高潮 MV（画面合成模式）...');
    }

    const startedWallMs = Date.now();
    const maxWallMs = Math.max(8000, (_recEndSec - _recStartSec + 4) * 1000);
    let sawInRange = false;
    _progressTimer = window.setInterval(() => {
        if (!_recording) return;
        const cur = audio.currentTime || _recStartSec;
        if (cur < _recEndSec - 0.4) sawInRange = true;
        const elapsedMs = Date.now() - startedWallMs;
        const ratio = Math.max(0, Math.min(1, (cur - _recStartSec) / Math.max(1, _recEndSec - _recStartSec)));
        if (barFill) barFill.style.width = `${Math.round(ratio * 100)}%`;
        if (statusEl) {
            statusEl.textContent = `${tx('录制中')} ${_fmtSec(cur)} / ${_fmtSec(_recEndSec)} (${Math.round(ratio * 100)}%)`;
        }
        if ((sawInRange && cur >= _recEndSec) || audio.ended || elapsedMs >= maxWallMs) {
            _stopRecording(true);
        }
    }, 150);
}

function _getTrackDurationSec() {
    if (audio && Number.isFinite(audio.duration) && audio.duration > 1) return audio.duration;
    const list = Array.isArray(state.lyrics) ? state.lyrics : [];
    if (list.length) {
        const last = _lyricStartSec(list[list.length - 1]);
        if (last > 10) return Math.max(180, Math.ceil(last + 15));
    }
    return 180;
}

function _refreshTimelineUi() {
    const sEl = /** @type {HTMLInputElement|null} */ (document.getElementById('mvStartSec'));
    const eEl = /** @type {HTMLInputElement|null} */ (document.getElementById('mvEndSec'));
    const rangeLabel = document.getElementById('mvRangeReadout');
    const selEl = document.getElementById('mvTimelineSel');
    const chorusEl = document.getElementById('mvTimelineChorus');
    const playheadEl = document.getElementById('mvTimelinePlayhead');
    const durLabel = document.getElementById('mvTimelineDur');

    const dur = _getTrackDurationSec();
    let s = Math.max(0, Math.min(dur - 5, Number(sEl?.value || 0)));
    let e = Math.max(s + 5, Math.min(dur, Number(eEl?.value || (s + 30))));
    if (e - s > 45) e = Math.min(dur, s + 45);

    if (rangeLabel) {
        rangeLabel.textContent = `${_fmtSec(s)} — ${_fmtSec(e)}  ·  ${Math.round(e - s)}s`;
    }
    if (durLabel) {
        durLabel.textContent = _fmtSec(dur);
    }
    if (selEl) {
        selEl.style.left = `${(s / dur) * 100}%`;
        selEl.style.width = `${Math.max(2, ((e - s) / dur) * 100)}%`;
    }
    if (chorusEl) {
        const segs = Array.isArray(globalThis.currentChorusSegments) ? globalThis.currentChorusSegments : [];
        if (segs.length > 0 && Number.isFinite(segs[0].start) && Number.isFinite(segs[0].end)) {
            const cs = Math.max(0, Math.min(dur, Number(segs[0].start)));
            const ce = Math.max(cs + 4, Math.min(dur, Number(segs[0].end)));
            chorusEl.style.display = 'block';
            chorusEl.style.left = `${(cs / dur) * 100}%`;
            chorusEl.style.width = `${Math.max(2, ((ce - cs) / dur) * 100)}%`;
        } else {
            chorusEl.style.display = 'none';
        }
    }
    if (playheadEl) {
        const cur = (audio && Number.isFinite(audio.currentTime)) ? audio.currentTime : 0;
        playheadEl.style.left = `${Math.max(0, Math.min(100, (cur / dur) * 100))}%`;
    }
}

function _ensureOverlay() {
    let el = document.getElementById(OVERLAY_ID);
    if (el) return el;

    el = document.createElement('div');
    el.id = OVERLAY_ID;
    el.className = 'search-overlay aria-feature-overlay';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', tx('高潮 MV 一键导出'));
    el.innerHTML = `
        <div class="search-modal aria-feature-modal">
            <div class="search-modal-header">
                <div class="aria-feat-head-text">
                    <div class="favorites-title">${esc(tx('高潮 30 秒 MV 一键导出'))}</div>
                    <div class="dw-subtitle" id="mvSongMeta">${esc(tx('自动定位歌曲副歌高潮 · 本地离线录制 WebM 视频'))}</div>
                </div>
                <button type="button" class="search-close" id="mvCloseBtn" aria-label="${esc(tx('关闭'))}">
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                </button>
            </div>
            <div class="aria-feature-body">
                <div class="aria-feat-section">
                    <div class="aria-feat-sec-head">
                        <span class="aria-feat-sec-title">${esc(tx('片段时间轴'))}</span>
                        <span class="aria-mv-readout" id="mvRangeReadout">00:00 — 00:30 · 30s</span>
                    </div>
                    <div class="aria-mv-timeline" id="mvTimelineTrack" title="${esc(tx('点击时间轴快速定位片段起点'))}">
                        <div class="aria-mv-timeline-chorus" id="mvTimelineChorus" style="display:none;"></div>
                        <div class="aria-mv-timeline-sel" id="mvTimelineSel"></div>
                        <div class="aria-mv-timeline-playhead" id="mvTimelinePlayhead"></div>
                    </div>
                    <div class="aria-mv-timeline-scale">
                        <span>00:00</span>
                        <span class="aria-mv-legend"><i class="aria-mv-dot-chorus"></i>${esc(tx('副歌高潮'))} &nbsp; <i class="aria-mv-dot-sel"></i>${esc(tx('录制片段'))}</span>
                        <span id="mvTimelineDur">03:00</span>
                    </div>
                    <div class="aria-feat-row">
                        <label class="aria-feat-field">
                            <span>${esc(tx('起始时间（秒）'))}</span>
                            <input type="number" id="mvStartSec" min="0" step="1" value="0">
                        </label>
                        <label class="aria-feat-field">
                            <span>${esc(tx('结束时间（秒）'))}</span>
                            <input type="number" id="mvEndSec" min="5" step="1" value="30">
                        </label>
                    </div>
                    <div class="aria-feat-chips">
                        <button type="button" class="dw-chip-btn" id="mvUseChorusBtn">${esc(tx('采用检测高潮'))}</button>
                        <button type="button" class="dw-chip-btn" id="mvUseNowBtn">${esc(tx('从当前位置起 30 秒'))}</button>
                        <button type="button" class="dw-chip-btn" id="mvUse15Btn">${esc(tx('15 秒短视频精华'))}</button>
                    </div>
                </div>

                <div class="aria-feat-section">
                    <div class="aria-feat-sec-head">
                        <span class="aria-feat-sec-title">${esc(tx('画面比例与帧率'))}</span>
                    </div>
                    <div class="aria-mv-spec-grid" id="mvAspectRow">
                        <div class="aria-seg-group">
                            <button type="button" class="aria-seg-btn is-on" data-mv-aspect="16:9">
                                <svg viewBox="0 0 24 16" width="16" height="11" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="1.5" y="1.5" width="21" height="13" rx="2"/></svg>
                                <span>${esc(tx('16:9 横屏'))}</span>
                            </button>
                            <button type="button" class="aria-seg-btn" data-mv-aspect="9:16">
                                <svg viewBox="0 0 16 24" width="11" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="1.5" y="1.5" width="13" height="21" rx="2"/></svg>
                                <span>${esc(tx('9:16 竖屏'))}</span>
                            </button>
                        </div>
                        <div class="aria-seg-group">
                            <button type="button" class="aria-seg-btn is-on" data-mv-fps="30">30 FPS</button>
                            <button type="button" class="aria-seg-btn" data-mv-fps="60">60 FPS</button>
                        </div>
                    </div>
                </div>

                <div class="aria-feat-section aria-feat-section-foot">
                    <div class="aria-feat-progress">
                        <div class="aria-feat-status" id="mvStatusText">${esc(tx('就绪 · 本地离线录制，自动混合当前画面与原声伴音'))}</div>
                        <div class="stem-progress-track"><div class="stem-progress-fill" id="mvProgressFill" style="width:0%"></div></div>
                    </div>
                    <div class="aria-feat-actions">
                        <button type="button" class="dw-primary-btn" id="mvStartBtn">${esc(tx('开始录制并导出 .webm'))}</button>
                        <button type="button" class="dw-chip-btn dw-chip-warn" id="mvStopBtn" style="display:none;">${esc(tx('提前结束并导出'))}</button>
                    </div>
                </div>
            </div>
        </div>
    `;

    el.addEventListener('click', (e) => {
        if (e.target === el) closeMvExporter();
    });
    el.querySelector('#mvCloseBtn')?.addEventListener('click', closeMvExporter);
    el.querySelector('#mvStartBtn')?.addEventListener('click', () => { void _startRecording(); });
    el.querySelector('#mvStopBtn')?.addEventListener('click', () => _stopRecording(true));

    const sInput = /** @type {HTMLInputElement|null} */ (el.querySelector('#mvStartSec'));
    const eInput = /** @type {HTMLInputElement|null} */ (el.querySelector('#mvEndSec'));
    sInput?.addEventListener('input', _refreshTimelineUi);
    eInput?.addEventListener('input', _refreshTimelineUi);

    el.querySelector('#mvTimelineTrack')?.addEventListener('click', (e) => {
        const track = /** @type {HTMLElement} */ (e.currentTarget);
        const rect = track.getBoundingClientRect();
        if (!rect.width) return;
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const dur = _getTrackDurationSec();
        const curLen = Math.max(8, Math.min(45, Number(eInput?.value || 30) - Number(sInput?.value || 0)));
        const nextStart = Math.round(Math.min(Math.max(0, dur - curLen), ratio * dur));
        if (sInput) sInput.value = String(nextStart);
        if (eInput) eInput.value = String(Math.round(Math.min(dur, nextStart + curLen)));
        _refreshTimelineUi();
    });

    el.querySelector('#mvUseChorusBtn')?.addEventListener('click', () => {
        const w = _getDefaultChorusWindow();
        if (sInput) sInput.value = String(Math.round(w.start));
        if (eInput) eInput.value = String(Math.round(w.end));
        _refreshTimelineUi();
        showToast(w.fromChorus ? tx('已填入检测到的高潮区间') : tx('暂未检测到高潮，已按当前播放进度填充'));
    });
    el.querySelector('#mvUseNowBtn')?.addEventListener('click', () => {
        const cur = Math.floor((audio && audio.currentTime) || 0);
        const dur = _getTrackDurationSec();
        if (sInput) sInput.value = String(cur);
        if (eInput) eInput.value = String(Math.round(Math.min(dur, cur + 30)));
        _refreshTimelineUi();
    });
    el.querySelector('#mvUse15Btn')?.addEventListener('click', () => {
        const start = Number(sInput?.value || 0);
        const dur = _getTrackDurationSec();
        if (eInput) eInput.value = String(Math.round(Math.min(dur, start + 15)));
        _refreshTimelineUi();
    });

    el.querySelectorAll('[data-mv-aspect]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const val = btn.getAttribute('data-mv-aspect') === '9:16' ? '9:16' : '16:9';
            _recAspect = val;
            el.querySelectorAll('[data-mv-aspect]').forEach((b) => {
                b.classList.toggle('is-on', b.getAttribute('data-mv-aspect') === val);
            });
        });
    });
    el.querySelectorAll('[data-mv-fps]').forEach((btn) => {
        btn.addEventListener('click', () => {
            _recFps = btn.getAttribute('data-mv-fps') === '60' ? 60 : 30;
            el.querySelectorAll('[data-mv-fps]').forEach((b) => {
                b.classList.toggle('is-on', Number(b.getAttribute('data-mv-fps')) === _recFps);
            });
        });
    });

    document.body.appendChild(el);
    return el;
}

export function openMvExporter() {
    const el = _ensureOverlay();
    const w = _getDefaultChorusWindow();
    const sEl = /** @type {HTMLInputElement|null} */ (el.querySelector('#mvStartSec'));
    const eEl = /** @type {HTMLInputElement|null} */ (el.querySelector('#mvEndSec'));
    const metaEl = el.querySelector('#mvSongMeta');
    const csd = globalThis.currentSongData || {};
    const title = String(csd.title || csd.song || csd.name || '').trim();
    if (sEl) sEl.value = String(Math.round(w.start));
    if (eEl) eEl.value = String(Math.round(w.end));
    if (metaEl) {
        metaEl.textContent = title
            ? `${title} · ${w.fromChorus ? tx('已自动定位高潮区间') : tx('默认 30 秒片段')}`
            : tx('自动定位歌曲副歌高潮 · 本地离线录制 WebM 视频');
    }
    _refreshTimelineUi();
    _syncControls();
    el.classList.add('visible');
}

export function closeMvExporter() {
    if (_recording) _stopRecording(false);
    const el = document.getElementById(OVERLAY_ID);
    if (el) el.classList.remove('visible');
}

/* 录制中途切歌时自动结束并导出已录片段，避免两首歌混进同一文件 */
registerAudioListener('emptied', () => {
    if (_recording) {
        _stopRecording(true);
    }
});

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        const el = document.getElementById(OVERLAY_ID);
        if (el && el.classList.contains('visible')) {
            e.stopPropagation();
            closeMvExporter();
        }
    }
});

if (typeof window !== 'undefined' && window.Aria) {
    window.Aria.openMvExporter = openMvExporter;
    window.Aria.closeMvExporter = closeMvExporter;
}
