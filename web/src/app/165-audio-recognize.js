/* ============================================================
 * 165-audio-recognize.js — 多引擎听歌识曲与哼唱/清唱识曲界面与调度
 * 原曲模式：网易云 afp.wasm (3s 精确多窗) + Shazam 并联竞速 (+ ACRCloud / Gemini 多模态兜底)
 * 哼唱模式：ACRCloud QBH + Gemini 原生听音识曲 + 实时语音转歌词 + 网易云歌词反查(type=1006)
 * ============================================================ */
import { API_BASE } from '../config/constants.js';
import { getBlurBgLayers } from '../infrastructure/dom.js';
import { searchKugouSongs } from '../services/musicApi.js';
import { geminiGenerateContent, GEMINI_DEFAULT_BASE, GEMINI_DEFAULT_MODEL } from '../services/aiClient.js';
import { audio } from './20-lyrics-render.js';
import { playIcon } from './30-dom-refs.js';
import { PLAY_ICON_PATH } from './65-playback-position.js';
import { closeSearch } from './120-search-results.js';
import { fadeOutVolume } from '../core/fadeController.js';
import { calculateSongMatchScore, showToast } from './155-random-toast-match.js';
import { detectScript, getIsrcCache, loadIsrcCacheFromBackend, localizeRecognizedName, rememberIsrcCache } from './160-text-normalize.js';
import { loadOnlineSong } from './175-track-index-online.js';
import { logCatch, logWarn, logError } from '../services/log.js';
import { esc } from '../utils/formatters.js';

loadIsrcCacheFromBackend();

const audioRecognizeOverlay = typeof document !== 'undefined' ? document.getElementById('audioRecognizeOverlay') : null;
const openAudioRecognizeBtn = typeof document !== 'undefined' ? document.getElementById('openAudioRecognizeBtn') : null;
const audioRecognizeCloseBtn = typeof document !== 'undefined' ? document.getElementById('audioRecognizeCloseBtn') : null;
const recTabMic = typeof document !== 'undefined' ? document.getElementById('recTabMic') : null;
const recTabHum = typeof document !== 'undefined' ? document.getElementById('recTabHum') : null;
const recTabFile = typeof document !== 'undefined' ? document.getElementById('recTabFile') : null;
const recMicSection = typeof document !== 'undefined' ? document.getElementById('recMicSection') : null;
const recFileSection = typeof document !== 'undefined' ? document.getElementById('recFileSection') : null;
const recStageTitle = typeof document !== 'undefined' ? document.getElementById('recStageTitle') : null;
const recEnginePills = typeof document !== 'undefined' ? document.getElementById('recEnginePills') : null;
const recAcrToggleBtn = typeof document !== 'undefined' ? document.getElementById('recAcrToggleBtn') : null;
const recAcrConfigPanel = typeof document !== 'undefined' ? document.getElementById('recAcrConfigPanel') : null;
const recAcrHost = typeof document !== 'undefined' ? document.getElementById('recAcrHost') : null;
const recAcrKey = typeof document !== 'undefined' ? document.getElementById('recAcrKey') : null;
const recAcrSecret = typeof document !== 'undefined' ? document.getElementById('recAcrSecret') : null;
const recAcrSaveBtn = typeof document !== 'undefined' ? document.getElementById('recAcrSaveBtn') : null;
const recToggleBtn = typeof document !== 'undefined' ? document.getElementById('recToggleBtn') : null;
const recMicIcon = typeof document !== 'undefined' ? document.getElementById('recMicIcon') : null;
const recStopIcon = typeof document !== 'undefined' ? document.getElementById('recStopIcon') : null;
const recTimerText = typeof document !== 'undefined' ? document.getElementById('recTimerText') : null;
const recInstructionText = typeof document !== 'undefined' ? document.getElementById('recInstructionText') : null;
const recSpectrumCanvas = typeof document !== 'undefined' ? document.getElementById('recSpectrumCanvas') : null;
const recLiveTranscript = typeof document !== 'undefined' ? document.getElementById('recLiveTranscript') : null;
const recSystemLoopbackBtn = typeof document !== 'undefined' ? document.getElementById('recSystemLoopbackBtn') : null;
const recLyricQuickbar = typeof document !== 'undefined' ? document.getElementById('recLyricQuickbar') : null;
const recLyricQuickInput = typeof document !== 'undefined' ? document.getElementById('recLyricQuickInput') : null;
const recLyricQuickBtn = typeof document !== 'undefined' ? document.getElementById('recLyricQuickBtn') : null;
const recMicRecoveryBox = typeof document !== 'undefined' ? document.getElementById('recMicRecoveryBox') : null;
const recDropZone = typeof document !== 'undefined' ? document.getElementById('recDropZone') : null;
const recFileInput = typeof document !== 'undefined' ? document.getElementById('recFileInput') : null;
const recStatusBanner = typeof document !== 'undefined' ? document.getElementById('recStatusBanner') : null;
const recStatusMsg = typeof document !== 'undefined' ? document.getElementById('recStatusMsg') : null;
const recResultsSection = typeof document !== 'undefined' ? document.getElementById('recResultsSection') : null;
const recHeroCard = typeof document !== 'undefined' ? document.getElementById('recHeroCard') : null;
const recHeroCover = typeof document !== 'undefined' ? document.getElementById('recHeroCover') : null;
const recHeroTitle = typeof document !== 'undefined' ? document.getElementById('recHeroTitle') : null;
const recHeroArtist = typeof document !== 'undefined' ? document.getElementById('recHeroArtist') : null;
const recHeroBadge = typeof document !== 'undefined' ? document.getElementById('recHeroBadge') : null;
const recRetryBtn = typeof document !== 'undefined' ? document.getElementById('recRetryBtn') : null;
const recCandidatesWrap = typeof document !== 'undefined' ? document.getElementById('recCandidatesWrap') : null;
const recCandidatesList = typeof document !== 'undefined' ? document.getElementById('recCandidatesList') : null;
const recSourcesList = typeof document !== 'undefined' ? document.getElementById('recSourcesList') : null;

globalThis.recMediaRecorder = null;
globalThis.recAudioChunks = [];
globalThis.recAudioContext = null;
globalThis.recAnalyser = null;
globalThis.recMediaStream = null;
globalThis.recAnimFrameId = null;
globalThis.isRecordingAudio = false;
globalThis.recStartTime = 0;
globalThis.recTimerInterval = null;

let _recActiveTab = 'mic'; /* 'mic' | 'hum' | 'file' */
let _recRecognizeMode = 'audio'; /* 'audio' | 'humming' */
let _speechRec = null;
let _liveTranscriptText = '';

function _getTauriInvoke() {
    const ta = typeof window !== 'undefined' ? window.__TAURI__ : null;
    return ta && ta.core && typeof ta.core.invoke === 'function' ? ta.core.invoke.bind(ta.core) : null;
}

function _loadAcrConfig() {
    try {
        const raw = localStorage.getItem('aria_acrcloud_cfg_v1');
        if (raw) return JSON.parse(raw) || {};
    } catch (_e) { /* 忽略本地存储读取失败 */ }
    return {};
}

function _saveAcrConfig(cfg) {
    try {
        localStorage.setItem('aria_acrcloud_cfg_v1', JSON.stringify({
            host: String(cfg.host || '').trim(),
            accessKey: String(cfg.accessKey || '').trim(),
            accessSecret: String(cfg.accessSecret || '').trim(),
        }));
    } catch (_e) { /* 忽略本地存储写入失败 */ }
}

function _hasAcrConfig() {
    const c = _loadAcrConfig();
    return Boolean(c.host && c.accessKey && c.accessSecret);
}

/** 读取用户在设置中已配置的 Gemini API 参数（兼容 providerConfigs.gemini 与顶层 ai 字段） */
function _getGeminiAudioConfig() {
    const ai = (typeof appSettings !== 'undefined' && appSettings && appSettings.ai) || {};
    const provider = String(ai.provider || 'gemini').toLowerCase();
    const gCfg = (ai.providerConfigs && ai.providerConfigs.gemini) || {};
    const geminiKey = String(gCfg.apiKey || (provider === 'gemini' ? ai.apiKey : '') || '').trim();
    if (!geminiKey || geminiKey.length < 10) return null;
    const useProxy = ai.useProxy !== false;
    const apiBase = String(gCfg.apiBase || (provider === 'gemini' ? ai.apiBase : '') || (useProxy ? GEMINI_DEFAULT_BASE : '')).trim();
    const configuredModel = String(gCfg.model || (provider === 'gemini' ? ai.model : '') || '').trim();
    const model = /^gemini/i.test(configuredModel) ? configuredModel : GEMINI_DEFAULT_MODEL;
    return {
        apiKey: geminiKey,
        apiBase: apiBase || GEMINI_DEFAULT_BASE,
        model,
        useProxy,
        proxyToken: String(ai.proxyToken || '').trim(),
    };
}

/** 从计算样式读取主题自适应颜色，确保深色 / 浅色 / 液态玻璃 / M3 均高对比清晰 */
function _readRecThemeColors() {
    const fallback = {
        accent: (typeof appSettings !== 'undefined' && appSettings?.interface?.themeColor) || '#fa2d48',
        idleBar: 'rgba(148, 163, 184, 0.32)',
    };
    if (typeof window === 'undefined' || !audioRecognizeOverlay) return fallback;
    try {
        const cs = getComputedStyle(audioRecognizeOverlay);
        const accent = (cs.getPropertyValue('--rec-accent') || cs.getPropertyValue('--aria-accent') || '').trim();
        const idleBar = (cs.getPropertyValue('--rec-wave-idle') || '').trim();
        return {
            accent: accent || fallback.accent,
            idleBar: idleBar || fallback.idleBar,
        };
    } catch (_e) {
        return fallback;
    }
}

function _renderEnginePills() {
    if (!recEnginePills) return;
    if (_recRecognizeMode === 'humming') {
        const hasGemini = Boolean(_getGeminiAudioConfig());
        const hasAcr = _hasAcrConfig();
        const pills = [
            `<span class="rec-engine-pill ${hasGemini ? 'is-ready' : 'is-optional'}">${hasGemini ? 'Gemini 听音已就绪' : 'Gemini 听音（需配 Key）'}</span>`,
            `<span class="rec-engine-pill ${hasAcr ? 'is-ready' : 'is-optional'}">${hasAcr ? 'ACRCloud 哼唱已就绪' : 'ACRCloud（可选）'}</span>`,
            '<span class="rec-engine-pill is-ready">歌词反查</span>',
        ];
        recEnginePills.innerHTML = pills.join('');
    } else {
        const pills = [
            '<span class="rec-engine-pill is-ready">网易云指纹</span>',
            '<span class="rec-engine-pill is-ready">Shazam</span>',
        ];
        if (_hasAcrConfig()) pills.push('<span class="rec-engine-pill is-ready">ACRCloud</span>');
        recEnginePills.innerHTML = pills.join('');
    }
}

function _removeMicRecoveryBanner() {
    if (!recMicRecoveryBox) return;
    recMicRecoveryBox.style.display = 'none';
    recMicRecoveryBox.innerHTML = '';
}

function _renderMicRecoveryBanner(reasonMsg) {
    if (!recMicRecoveryBox) return;
    const isTauri = Boolean(_getTauriInvoke());
    recMicRecoveryBox.innerHTML = '';
    const title = document.createElement('div');
    title.className = 'rec-recovery-title';
    title.textContent = '麦克风访问被拒绝或不可用';
    const desc = document.createElement('div');
    desc.className = 'rec-recovery-desc';
    desc.textContent = reasonMsg || (isTauri
        ? '可能之前不小心禁用了桌面端麦克风权限，或系统隐私开关未开启。可一键修复权限，或直接使用系统内录/上传文件识曲。'
        : '请点击浏览器地址栏左侧图标重新允许麦克风权限，或直接使用系统内录/上传文件识曲。');
    const actions = document.createElement('div');
    actions.className = 'rec-recovery-actions';

    const mkBtn = (text, primary, onClick) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = text;
        b.className = primary ? 'rec-primary-btn' : 'rec-ghost-pill';
        b.addEventListener('click', onClick);
        return b;
    };

    if (isTauri) {
        actions.appendChild(mkBtn('一键修复麦克风权限', true, async () => {
            const invoke = _getTauriInvoke();
            if (!invoke) return;
            try {
                const res = await invoke('reset_mic_permission');
                if (res && res.healed) {
                    showToast('已清除桌面端麦克风禁用记录，重启 Aria 后立即恢复可用');
                    desc.textContent = '已清除 WebView2 麦克风拦截记录，请重启 Aria 即可重新使用麦克风；如系统层仍关闭，请点击右侧打开系统设置。';
                } else {
                    showToast('未发现应用内拦截，请检查 Windows 麦克风隐私权限');
                    await invoke('open_mic_settings').catch(() => { /* 忽略系统设置拉起失败 */ });
                }
            } catch (e) {
                logWarn('audioRecognize', 'reset_mic_permission 失败:', e);
                showToast('请打开 Windows 隐私设置检查麦克风权限');
            }
        }));
        actions.appendChild(mkBtn('打开系统麦克风设置', false, () => {
            const invoke = _getTauriInvoke();
            if (invoke) invoke('open_mic_settings').catch(() => { /* 忽略系统设置拉起失败 */ });
        }));
    }
    actions.appendChild(mkBtn('改用系统内录识曲', !isTauri, () => {
        void startSystemAudioRecording();
    }));
    actions.appendChild(mkBtn('上传本地音频识曲', false, () => {
        switchRecTab('file');
    }));

    recMicRecoveryBox.append(title, desc, actions);
    recMicRecoveryBox.style.display = 'flex';
}

function _hydrateAcrInputs() {
    const saved = _loadAcrConfig();
    if (recAcrHost) /** @type {HTMLInputElement} */ (recAcrHost).value = saved.host || '';
    if (recAcrKey) /** @type {HTMLInputElement} */ (recAcrKey).value = saved.accessKey || '';
    if (recAcrSecret) /** @type {HTMLInputElement} */ (recAcrSecret).value = saved.accessSecret || '';
}

function _syncModePresentation() {
    const isHum = _recRecognizeMode === 'humming';
    if (recStageTitle) {
        recStageTitle.textContent = isHum ? '哼唱旋律 / 清唱歌词识曲' : '原曲声学指纹识曲';
    }
    if (recAcrToggleBtn) {
        recAcrToggleBtn.style.display = isHum ? 'inline-flex' : 'none';
    }
    if (recAcrConfigPanel && !isHum) {
        recAcrConfigPanel.style.display = 'none';
    }
    if (recLyricQuickbar) {
        recLyricQuickbar.style.display = isHum ? 'flex' : 'none';
    }
    if (recSystemLoopbackBtn) {
        recSystemLoopbackBtn.style.display = isHum ? 'none' : 'inline-flex';
    }
    if (recInstructionText && !isRecordingAudio) {
        recInstructionText.textContent = isHum
            ? '哼唱或清唱 6~12 秒副歌，松开后自动通过多模态听音与歌词反查识别'
            : '点击开始录音（建议 4~10 秒），自动并联网易云与 Shazam 识曲';
    }
    _renderEnginePills();
}

async function _probeMicPermissionOnOpen() {
    _removeMicRecoveryBanner();
    try {
        if (navigator.permissions && typeof navigator.permissions.query === 'function') {
            const st = await navigator.permissions.query(/** @type {any} */ ({ name: 'microphone' }));
            if (st && st.state === 'denied') {
                _renderMicRecoveryBanner();
            }
        }
    } catch (_e) { /* 某些 WebView 不支持 permissions.query(microphone)，静默跳过 */ }
}

function openAudioRecognizeModal() {
    if (audioRecognizeOverlay) {
        audioRecognizeOverlay.classList.add('visible');
        _hydrateAcrInputs();
        switchRecTab('mic');
        resetRecUI();
        /* 按需预热 18089 多引擎识曲侧车（未打开识曲时 0 内存占用） */
        try { fetch('/api/audio/ensure-shazam', { method: 'POST' }).catch(() => { /* 忽略预热失败 */ }); } catch (_e) { /* 忽略 */ }
        void _probeMicPermissionOnOpen();
    }
}

function closeAudioRecognizeModal() {
    if (isRecordingAudio) {
        stopAudioRecording(false);
    }
    if (audioRecognizeOverlay) {
        audioRecognizeOverlay.classList.remove('visible');
    }
}

function switchRecTab(tab) {
    _recActiveTab = tab;
    const isFile = tab === 'file';
    const isHum = tab === 'hum';
    _recRecognizeMode = isHum ? 'humming' : 'audio';

    recTabMic?.classList.toggle('active', tab === 'mic');
    recTabHum?.classList.toggle('active', isHum);
    recTabFile?.classList.toggle('active', isFile);

    if (recMicSection) recMicSection.style.display = isFile ? 'none' : 'flex';
    if (recFileSection) recFileSection.style.display = isFile ? 'flex' : 'none';
    _syncModePresentation();
    drawEmptySpectrum();
}

function resetRecUI() {
    _liveTranscriptText = '';
    if (recLiveTranscript) {
        recLiveTranscript.style.display = 'none';
        recLiveTranscript.textContent = '';
    }
    if (recTimerText) recTimerText.textContent = '00:00';
    if (recStatusBanner) recStatusBanner.style.display = 'none';
    if (recResultsSection) recResultsSection.style.display = 'none';
    if (recCandidatesWrap) recCandidatesWrap.style.display = 'none';
    if (recToggleBtn) {
        recToggleBtn.classList.remove('recording');
        if (recMicIcon) recMicIcon.style.display = 'block';
        if (recStopIcon) recStopIcon.style.display = 'none';
    }
    _syncModePresentation();
    drawEmptySpectrum();
}

function drawEmptySpectrum() {
    if (!recSpectrumCanvas) return;
    const ctx = recSpectrumCanvas.getContext('2d');
    if (!ctx) return;
    const w = recSpectrumCanvas.width;
    const h = recSpectrumCanvas.height;
    ctx.clearRect(0, 0, w, h);
    const { idleBar } = _readRecThemeColors();
    ctx.fillStyle = idleBar;
    const barCount = 36;
    const gap = 5;
    const barWidth = Math.max(4, (w - gap * (barCount + 1)) / barCount);
    for (let i = 0; i < barCount; i++) {
        const x = gap + i * (barWidth + gap);
        const wave = Math.sin((i / barCount) * Math.PI);
        const barH = 6 + wave * 14 + Math.sin(i * 0.7) * 3;
        const y = (h - barH) / 2;
        if (ctx.roundRect) {
            ctx.beginPath();
            ctx.roundRect(x, y, barWidth, barH, barWidth / 2);
            ctx.fill();
        } else {
            ctx.fillRect(x, y, barWidth, barH);
        }
    }
}

async function toggleAudioRecording() {
    if (isRecordingAudio) {
        await stopAudioRecording(true);
    } else {
        await startAudioRecording();
    }
}

/** 哼唱/清唱模式下并发启动浏览器实时语音识别（零显存、零配置） */
function _startLiveSpeechCapture() {
    _stopLiveSpeechCapture();
    _liveTranscriptText = '';
    if (_recRecognizeMode !== 'humming') return;
    const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!SR) return;
    try {
        const sr = new SR();
        sr.lang = 'zh-CN';
        sr.continuous = true;
        sr.interimResults = true;
        sr.onresult = (ev) => {
            let finalStr = '';
            let interimStr = '';
            for (let i = 0; i < ev.results.length; i++) {
                const seg = ev.results[i][0]?.transcript || '';
                if (ev.results[i].isFinal) finalStr += seg;
                else interimStr += seg;
            }
            const combined = (finalStr + interimStr).trim();
            if (combined) {
                _liveTranscriptText = combined;
                if (recLiveTranscript) {
                    recLiveTranscript.textContent = `实时听词：${combined}`;
                    recLiveTranscript.style.display = 'block';
                }
            }
        };
        sr.onerror = () => { /* 离线或浏览器不支持时静默忽略 */ };
        sr.start();
        _speechRec = sr;
    } catch (_e) {
        _speechRec = null;
    }
}

function _stopLiveSpeechCapture() {
    if (_speechRec) {
        try { _speechRec.stop(); } catch (_e) { /* 忽略 */ }
        _speechRec = null;
    }
}

async function _beginStreamRecording(stream, recordingLabel) {
    recMediaStream = stream;
    _removeMicRecoveryBanner();
    recAudioChunks = [];
    recMediaRecorder = new MediaRecorder(recMediaStream);
    recMediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
            recAudioChunks.push(e.data);
        }
    };

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    recAudioContext = new AudioCtx();
    const source = recAudioContext.createMediaStreamSource(recMediaStream);
    recAnalyser = recAudioContext.createAnalyser();
    recAnalyser.fftSize = 128;
    source.connect(recAnalyser);

    recMediaRecorder.start(200);
    isRecordingAudio = true;
    recStartTime = Date.now();
    _startLiveSpeechCapture();

    if (recToggleBtn) {
        recToggleBtn.classList.add('recording');
        if (recMicIcon) recMicIcon.style.display = 'none';
        if (recStopIcon) recStopIcon.style.display = 'block';
    }
    if (recInstructionText) recInstructionText.textContent = recordingLabel || '正在录音中... 点击停止并分析';
    if (recStatusBanner) recStatusBanner.style.display = 'none';
    if (recResultsSection) recResultsSection.style.display = 'none';

    recTimerInterval = setInterval(() => {
        const elapsed = Math.floor((Date.now() - recStartTime) / 1000);
        const mm = String(Math.floor(elapsed / 60)).padStart(2, '0');
        const ss = String(elapsed % 60).padStart(2, '0');
        if (recTimerText) recTimerText.textContent = `${mm}:${ss}`;
    }, 500);

    startSpectrumVisualization();
}

async function startSystemAudioRecording() {
    try {
        if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
            showToast('当前环境不支持系统内录，请尝试修复麦克风或上传音频文件');
            return;
        }
        const displayStream = await navigator.mediaDevices.getDisplayMedia({
            audio: {
                echoCancellation: false,
                noiseSuppression: false,
                autoGainControl: false,
            },
            video: { width: 1, height: 1, frameRate: 1 }
        });
        const audioTracks = displayStream.getAudioTracks();
        displayStream.getVideoTracks().forEach(t => { try { t.stop(); } catch (_e) { /* 忽略 */ } });
        if (!audioTracks || audioTracks.length === 0) {
            showToast('未勾选“共享系统音频”，请重新选择并勾选音频共享');
            return;
        }
        const audioOnlyStream = new MediaStream(audioTracks);
        audioTracks[0].addEventListener('ended', () => {
            if (isRecordingAudio) void stopAudioRecording(true);
        });
        await _beginStreamRecording(audioOnlyStream, '正在捕获系统音频... 点击停止并分析');
    } catch (err) {
        logWarn('audioRecognize', '系统内录取消或失败:', err);
        showToast('系统内录未开启: ' + (err && err.message ? err.message : '已取消'));
    }
}

async function startAudioRecording() {
    try {
        if (!audio.paused || isPlaying) {
            await new Promise(resolve => {
                const dur = Math.min(appSettings.playback.fadeDuration || 400, 500);
                fadeOutVolume(dur, () => {
                    audio.pause();
                    isPlaying = false;
                    playIcon.innerHTML = PLAY_ICON_PATH;
                    getBlurBgLayers().forEach(l => l.classList.add('paused'));
                    resolve();
                });
            });
        }

        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
            /* ★ 关键修复：关闭 WebRTC 回声消除与语音降噪！否则 Chromium 会把外放音乐和哼唱谐波当作背景噪声削掉，导致网易云/Shazam 指纹严重失真 */
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: false,
                    noiseSuppression: false,
                    autoGainControl: false,
                }
            });
            const label = _recRecognizeMode === 'humming'
                ? '正在录制哼唱 / 清唱... 唱完后点击停止识别'
                : '正在录制环境声音... 点击停止并并联识曲';
            await _beginStreamRecording(stream, label);
        } else {
            _renderMicRecoveryBanner('当前环境不支持麦克风接口，可直接改用系统内录或上传本地音频。');
        }
    } catch (err) {
        logError('audioRecognize', '启动麦克风录音失败:', err);
        const msg = (err && err.name === 'NotFoundError')
            ? '未检测到可用麦克风设备，可直接使用系统内录或上传本地音频识曲。'
            : '';
        _renderMicRecoveryBanner(msg);
        showToast('无法访问麦克风: ' + (err.message || '权限被拒绝'));
    }
}

function startSpectrumVisualization() {
    if (!recSpectrumCanvas || !recAnalyser) return;
    const ctx = recSpectrumCanvas.getContext('2d');
    const dataArray = new Uint8Array(recAnalyser.frequencyBinCount);

    const render = () => {
        if (!isRecordingAudio) return;
        recAnimFrameId = requestAnimationFrame(render);
        recAnalyser.getByteFrequencyData(dataArray);

        const w = recSpectrumCanvas.width;
        const h = recSpectrumCanvas.height;
        ctx.clearRect(0, 0, w, h);

        const barCount = Math.min(36, dataArray.length);
        const gap = 5;
        const barWidth = Math.max(4, (w - gap * (barCount + 1)) / barCount);
        const { accent } = _readRecThemeColors();

        for (let i = 0; i < barCount; i++) {
            const val = dataArray[i];
            const percent = val / 255;
            const barH = Math.max(6, percent * (h - 14));
            const x = gap + i * (barWidth + gap);
            const y = (h - barH) / 2;

            ctx.fillStyle = accent;
            ctx.globalAlpha = 0.42 + percent * 0.58;
            if (ctx.roundRect) {
                ctx.beginPath();
                ctx.roundRect(x, y, barWidth, barH, barWidth / 2);
                ctx.fill();
            } else {
                ctx.fillRect(x, y, barWidth, barH);
            }
        }
        ctx.globalAlpha = 1;
    };
    render();
}

async function stopAudioRecording(triggerAnalyze = true) {
    isRecordingAudio = false;
    _stopLiveSpeechCapture();
    if (recAnimFrameId) {
        cancelAnimationFrame(recAnimFrameId);
        recAnimFrameId = null;
    }
    if (recTimerInterval) {
        clearInterval(recTimerInterval);
        recTimerInterval = null;
    }

    if (recToggleBtn) {
        recToggleBtn.classList.remove('recording');
        if (recMicIcon) recMicIcon.style.display = 'block';
        if (recStopIcon) recStopIcon.style.display = 'none';
    }
    _syncModePresentation();
    drawEmptySpectrum();

    if (recMediaRecorder && recMediaRecorder.state !== 'inactive') {
        const stopPromise = new Promise(resolve => {
            recMediaRecorder.onstop = resolve;
        });
        recMediaRecorder.stop();
        await stopPromise;
    }

    if (recMediaStream) {
        recMediaStream.getTracks().forEach(t => t.stop());
        recMediaStream = null;
    }
    if (recAudioContext) {
        recAudioContext.close().catch(() => { /* 预期拒绝：上下文可能已经关闭（AbortError），不是故障 */ });
        recAudioContext = null;
    }

    if (triggerAnalyze && recAudioChunks.length > 0) {
        const mimeType = recMediaRecorder?.mimeType || 'audio/webm';
        const audioBlob = new Blob(recAudioChunks, { type: mimeType });
        await sendAudioToRecognize(audioBlob, 'recorded_sample.webm');
    }
}

/**
 * Gemini 多模态原生听音识曲（支持纯哼唱旋律 + 清唱歌词 + 现场翻唱）：
 * 自动将录音经 18089/snippet 压为轻量 16kHz MP3（或直传短 WebM）后交由用户已配置的 Gemini 识别。
 */
let _resolvedShazamBase = '';
async function _getShazamBase() {
    if (_resolvedShazamBase) return _resolvedShazamBase;
    try {
        const r = await fetch('/api/version', { cache: 'no-store' });
        if (r.ok) {
            const d = await r.json();
            if (d && Number(d.shazam_port) > 0) {
                _resolvedShazamBase = `http://127.0.0.1:${Number(d.shazam_port)}`;
                return _resolvedShazamBase;
            }
        }
    } catch (e) { logCatch('audioRecognize', e); }
    return 'http://127.0.0.1:18089';
}

async function recognizeWithGeminiAudio(base64Data, filename, mode) {
    const cfg = _getGeminiAudioConfig();
    if (!cfg) return null;

    let mimeType = 'audio/mp3';
    let pureBase64 = '';
    try {
        const shazamBase = await _getShazamBase();
        const snResp = await fetch(`${shazamBase}/snippet`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audioBase64: base64Data, filename: filename || 'sample.webm', durationSec: 15 }),
        });
        if (snResp.ok) {
            const snJson = await snResp.json();
            if (snJson && snJson.ok && snJson.audioBase64) {
                mimeType = snJson.mimeType || 'audio/mp3';
                pureBase64 = snJson.audioBase64;
            }
        }
    } catch (_e) { /* 若侧车未就绪，直接从原始 data URL 提取 */ }

    if (!pureBase64) {
        const m = /^data:([^;]+);base64,(.+)$/.exec(String(base64Data || ''));
        if (!m) return null;
        mimeType = m[1].split(';')[0] || 'audio/webm';
        pureBase64 = m[2];
        /* 避免把过大的原始无损文件塞进直传请求 */
        if (pureBase64.length > 3 * 1024 * 1024) return null;
    }

    const prompt = mode === 'humming'
        ? '你是音乐听写与听歌识曲专家。请认真听这段录音：第一步，先忠实逐字听写录音中唱出的歌词（保持原语言中文/英文/日文，听不清的不要编造，纯哼唱无歌词则留空字符串）；第二步，只有在你能明确辨认出真实原曲时才给出 1~3 个候选歌名，不确定宁可返回空数组，绝不要瞎猜冷门歌名。严格只输出 JSON：{"transcribedLyrics":"听写出的歌词","candidates":[{"title":"原曲歌名","artist":"歌手名","confidence":90}]}。'
        : '你是音乐听写助手。请逐字听写这段音频中唱出的清晰歌词（不要编造），如能高度确信辨认出原曲再附带 1~2 个候选。严格只输出 JSON：{"transcribedLyrics":"听写出的歌词","candidates":[{"title":"原曲歌名","artist":"歌手名","confidence":90}]}。';

    const res = await geminiGenerateContent({
        prompt,
        inlineParts: [{ inlineData: { mimeType, data: pureBase64 } }],
        apiKey: cfg.apiKey,
        apiBase: cfg.apiBase,
        model: cfg.model,
        useProxy: cfg.useProxy,
        proxyToken: cfg.proxyToken,
        timeoutMs: 25000,
    });
    if (!res || !res.ok || !res.text) {
        logWarn('audioRecognize', 'Gemini 听音请求未成功:', res && res.error);
        return null;
    }

    try {
        const cleaned = res.text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
        const start = cleaned.indexOf('{');
        const end = cleaned.lastIndexOf('}');
        if (start === -1 || end <= start) return null;
        const parsed = JSON.parse(cleaned.slice(start, end + 1));
        const transcribedLyrics = String(parsed.transcribedLyrics || parsed.lyrics || '').trim();
        let rawCands = Array.isArray(parsed.candidates) ? parsed.candidates : [];
        if (!rawCands.length && parsed.title) {
            rawCands = [{ title: parsed.title, artist: parsed.artist || '', confidence: parsed.confidence || 75 }];
        }
        const candidates = rawCands
            .filter(c => c && c.title && !isJunkRecognizedTitle(c.title) && (Number(c.confidence) || 80) >= 65)
            .slice(0, 4)
            .map(c => ({
                title: String(c.title).trim(),
                artist: String(c.artist || '').trim(),
                score: Number(c.confidence) || 75,
            }));

        /* ★ 优先用听写出的真实歌词通过网易云 type=1006 歌词正文搜索校验，大幅压低大模型幻觉歌名！ */
        if (transcribedLyrics.length >= 4) {
            const lyricHit = await searchSongByLyricsOnline(transcribedLyrics);
            if (lyricHit && lyricHit.title && !isJunkRecognizedTitle(lyricHit.title)) {
                const merged = [
                    ...(lyricHit.candidates || [{ title: lyricHit.title, artist: lyricHit.artist || '', cover: lyricHit.cover || '' }]),
                    ...candidates.filter(c => c.title !== lyricHit.title),
                ].slice(0, 5);
                return {
                    success: true,
                    method: 'gemini-lyric',
                    title: lyricHit.title,
                    artist: lyricHit.artist || '未知歌手',
                    coverUrl: lyricHit.cover || '',
                    candidates: merged,
                    lyricSnippet: transcribedLyrics,
                };
            }
        }
        if (candidates.length > 0) {
            return {
                success: true,
                method: mode === 'humming' ? 'gemini-humming' : 'gemini-audio',
                title: candidates[0].title,
                artist: candidates[0].artist || '未知歌手',
                candidates,
                lyricSnippet: transcribedLyrics,
            };
        }
        if (transcribedLyrics.length >= 3) {
            return { success: false, lyricSnippet: transcribedLyrics, method: 'gemini-asr' };
        }
    } catch (e) {
        logWarn('audioRecognize', '解析 Gemini 识曲 JSON 失败:', e);
    }
    return null;
}

async function sendAudioToRecognize(audioBlob, filename) {
    if (!audio.paused || isPlaying) {
        const dur = Math.min(appSettings.playback.fadeDuration || 400, 500);
        fadeOutVolume(dur, () => {
            audio.pause();
            isPlaying = false;
            playIcon.innerHTML = PLAY_ICON_PATH;
            getBlurBgLayers().forEach(l => l.classList.add('paused'));
        });
    }

    const mode = _recActiveTab === 'file' ? 'audio' : _recRecognizeMode;
    const capturedSpeech = _liveTranscriptText.trim();

    if (recStatusBanner) {
        recStatusBanner.style.display = 'flex';
        if (recStatusMsg) {
            recStatusMsg.textContent = mode === 'humming'
                ? '1/3 正在分析哼唱旋律与清唱人声…'
                : '1/3 正在并联提取网易云（3秒精确多窗）+ Shazam 声学指纹…';
        }
    }
    if (recResultsSection) recResultsSection.style.display = 'none';

    try {
        const reader = new FileReader();
        const base64Data = await new Promise((resolve, reject) => {
            reader.onloadend = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(audioBlob);
        });

        let resultData = null;
        let fallbackLyric = capturedSpeech;
        const acrCfg = _loadAcrConfig();

        /* 0. 多引擎 Node 侧车 (网易云 afp.wasm 3s 多窗 + Shazam + ACRCloud)
           若 18089 仍在冷启动，先等后端唤醒再重试一次，避免误报"未命中"后一秒又命中 */
        const callNodeRecognize = async () => {
            const shazamBase = await _getShazamBase();
            const nodeResp = await fetch(`${shazamBase}/recognize`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    audioBase64: base64Data,
                    filename: filename || 'sample.webm',
                    mode,
                    acrConfig: acrCfg,
                })
            });
            if (!nodeResp.ok) return null;
            const nodeJson = await nodeResp.json();
            return (nodeJson && nodeJson.success && (nodeJson.title || nodeJson.song)) ? nodeJson : null;
        };
        try {
            resultData = await callNodeRecognize();
        } catch (e) {
            logWarn('audioRecognize', 'node sidecar 未就绪，唤醒后重试:', e);
            try {
                await fetch('/api/audio/ensure-shazam', { method: 'POST' });
                await new Promise(r => setTimeout(r, 900));
                resultData = await callNodeRecognize();
            } catch (_e2) { /* 继续走后端 /api/audio/recognize */ }
        }

        /* 1. 原曲模式下若 Node 侧车未命中，先跑完后端 /api/audio/recognize（确保所有指纹引擎都尝试完，再决定是否进 Gemini，杜绝"先报指纹未命中、1秒后又命中 Shazam"） */
        if (!resultData && mode !== 'humming') {
            try {
                const resp = await fetch('/api/audio/recognize', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ audioBase64: base64Data, filename: filename || 'sample.webm' })
                });
                if (resp.ok) {
                    const json = await resp.json();
                    const payload = json && (json.data || json);
                    if (payload && (payload.title || payload.song)) {
                        resultData = payload;
                    } else if (payload && payload.lyricSnippet) {
                        fallbackLyric = String(payload.lyricSnippet).trim();
                    }
                }
            } catch (e) {
                logWarn('audioRecognize', '/api/audio/recognize 请求异常:', e);
            }
        }

        /* 2. Gemini 多模态听音听词识曲（哼唱/清唱核心引擎，或原曲指纹全部未命中时兜底翻唱/现场） */
        if (!resultData && _getGeminiAudioConfig()) {
            try {
                if (recStatusMsg) {
                    recStatusMsg.textContent = mode === 'humming'
                        ? '2/3 正在用 Gemini 聆听哼唱旋律与清唱歌词…'
                        : '2/3 指纹未直接命中，正在用 Gemini 听词分析翻唱/片段…';
                }
                const gemRes = await recognizeWithGeminiAudio(base64Data, filename, mode);
                if (gemRes && gemRes.success && gemRes.title) {
                    resultData = gemRes;
                } else if (gemRes && gemRes.lyricSnippet) {
                    fallbackLyric = gemRes.lyricSnippet;
                }
            } catch (e) {
                logWarn('audioRecognize', 'Gemini 听音识曲失败:', e);
            }
        }

        /* 3. 哼唱模式下本地轻量 AI ASR 转写（<=180MB 显存，可选） */
        if (!resultData && !fallbackLyric && mode === 'humming') {
            try {
                if (recStatusMsg) recStatusMsg.textContent = '2/3 正在尝试本地离线语音转写歌词…';
                const trResp = await fetch('/api/ai-audio/transcribe', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ audioBase64: base64Data, filename: filename || 'sample.webm' })
                });
                if (trResp.ok) {
                    const trJson = await trResp.json();
                    if (trJson && trJson.ok && trJson.text && String(trJson.text).trim().length >= 4) {
                        fallbackLyric = String(trJson.text).trim();
                    }
                }
            } catch (_trErr) { /* 本地 AI 语音未安装时静默跳过 */ }
        }

        if (resultData && (resultData.title || resultData.song) && !isJunkRecognizedTitle(resultData.title || resultData.song)) {
            const title = resultData.title || resultData.song || '未知歌曲';
            const artist = resultData.artist || resultData.singer || '未知歌手';
            const method = resultData.method || (resultData.shazam ? 'shazam' : 'speech-to-text');
            const cover = resultData.cover || resultData.coverUrl || resultData.artwork || '';
            if (resultData.lyricSnippet && recLyricQuickInput) {
                /** @type {HTMLInputElement} */ (recLyricQuickInput).value = resultData.lyricSnippet;
            }
            if (recStatusMsg) recStatusMsg.textContent = `3/3 识别到《${title}》- ${artist}，正在检索三平台直链…`;
            await matchSongAcross3Sources(title, artist, method, cover, {
                isrc: resultData.isrc || '',
                genre: resultData.genre || '',
                candidates: Array.isArray(resultData.candidates) ? resultData.candidates : [],
            });
        } else if (fallbackLyric && fallbackLyric.length >= 3) {
            if (recLyricQuickInput) /** @type {HTMLInputElement} */ (recLyricQuickInput).value = fallbackLyric;
            if (recStatusMsg) recStatusMsg.textContent = `2/3 正在按听写歌词「${fallbackLyric.slice(0, 18)}」跨平台反查曲目…`;
            const lyricHit = await searchSongByLyricsOnline(fallbackLyric);
            if (lyricHit && !isJunkRecognizedTitle(lyricHit.title)) {
                await matchSongAcross3Sources(lyricHit.title, lyricHit.artist || '', 'lyric-search', lyricHit.cover || '', {
                    isrc: '',
                    candidates: lyricHit.candidates || [],
                });
            } else if (recStatusMsg) {
                const short = fallbackLyric.length > 26 ? fallbackLyric.slice(0, 26) + '…' : fallbackLyric;
                recStatusMsg.textContent = `未能匹配到曲目（听写内容：${short}），可在上方修正歌词后点击「按词找歌」`;
            }
        } else if (recStatusBanner && recStatusMsg) {
            if (mode === 'humming' && !_getGeminiAudioConfig() && !_hasAcrConfig()) {
                recStatusMsg.textContent = '未检测到哼唱识曲引擎：请在「设置 → AI」填入 Gemini 密钥、或填上方 ACRCloud 密钥，也可直接在下方输入一句歌词反查';
            } else {
                recStatusMsg.textContent = mode === 'humming'
                    ? '未能识别这段哼唱，建议唱出包含主歌/副歌歌词的 8 秒片段，或直接输入一句歌词反查'
                    : '网易云与 Shazam 均未匹配到该片段，建议提高音源清晰度、录制 5~10 秒副歌，或改用「捕获电脑正在播放的声音」';
            }
        }
    } catch (err) {
        logError('audioRecognize', '识曲请求失败:', err);
        if (recStatusBanner && recStatusMsg) {
            recStatusMsg.textContent = '识曲失败: ' + (err.message || '网络或服务端异常');
        }
    }
}

function isJunkRecognizedTitle(t) {
    const s = String(t || '').trim();
    if (!s || s.length <= 1) return true;
    const low = s.toLowerCase();
    return low === 'song' || low === 'songs' || low === 'unknown' ||
        low === 'untitled' || low === 'undefined' || low === 'null' ||
        low === '未知' || low === '未知歌曲' || low === '未知歌手' ||
        low === '无法识别' || low === '无';
}

/** 歌词反查曲目：优先走本机网易云自建服务 type=1006 真正按歌词正文搜索，失败回退公网网易/QQ */
async function searchSongByLyricsOnline(lyric) {
    const q = String(lyric || '').replace(/[，。！？、,.!?]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 48);
    if (!q || q.length < 3) return null;

    /* 1. 优先：本机网易云自建服务真正歌词搜索 (type=1006) */
    try {
        const qs = new URLSearchParams({ keywords: q, type: '1006', limit: '6' });
        const selfRes = await fetch(`/api/selfhost/netease/proxy?path=/cloudsearch&${qs.toString()}`, {
            signal: AbortSignal.timeout(4500),
        });
        if (selfRes.ok) {
            const j = await selfRes.json().catch(() => null);
            const songs = j?.result?.songs || j?.data?.result?.songs || [];
            if (Array.isArray(songs) && songs.length > 0) {
                const cands = songs.slice(0, 4).map(s => ({
                    title: s.name || '',
                    artist: Array.isArray(s.ar) ? s.ar.map(a => a?.name).filter(Boolean).join(' / ') : '',
                    cover: s.al?.picUrl || '',
                })).filter(c => c.title);
                if (cands.length > 0) {
                    return { ...cands[0], candidates: cands };
                }
            }
        }
    } catch (_e) { /* 网易云自建未启动则静默回退公网 */ }

    /* 2. 回退：公网网易 / QQ 搜索 */
    const compact = q.replace(/\s+/g, '');
    const needles = [compact.slice(0, 20), compact.slice(0, 10)];
    const apiFeeds = [
        { url: `${API_BASE}/netease?word=${encodeURIComponent(q)}&num=6` },
        { url: `${API_BASE}/tencent?word=${encodeURIComponent(q)}&num=6` }
    ];
    for (const feed of apiFeeds) {
        try {
            const r = await fetch(feed.url).then(res => res.json()).catch(() => null);
            if (!r || r.code !== 200 || !r.data) continue;
            const list = Array.isArray(r.data) ? r.data : [r.data];
            if (!list.length) continue;
            let best = list[0];
            let bestScore = -1;
            for (const it of list) {
                const titleStr = String(it.song || '') + String(it.singer || '');
                let score = 0;
                for (const needle of needles) {
                    if (needle && titleStr.indexOf(needle) !== -1) score += needle.length;
                }
                if (score > bestScore) { bestScore = score; best = it; }
            }
            const cands = list.slice(0, 4).map(it => ({
                title: it.song || '',
                artist: it.singer || '',
                cover: it.cover || '',
            })).filter(c => c.title);
            return { title: best.song, artist: best.singer || '', cover: best.cover || '', score: bestScore, candidates: cands };
        } catch (_e) { /* 忽略单个源失败 */ }
    }
    return null;
}

function _renderCandidateChips(candidates, activeTitle, method) {
    if (!recCandidatesWrap || !recCandidatesList) return;
    const valid = Array.isArray(candidates) ? candidates.filter(c => c && c.title) : [];
    if (valid.length <= 1) {
        recCandidatesWrap.style.display = 'none';
        recCandidatesList.innerHTML = '';
        return;
    }
    recCandidatesWrap.style.display = 'flex';
    recCandidatesList.innerHTML = valid.map((c, idx) => {
        const isActive = c.title === activeTitle;
        const label = c.artist ? `${c.title} · ${c.artist}` : c.title;
        return `<button type="button" class="rec-cand-chip ${isActive ? 'is-active' : ''}" data-cand-idx="${idx}">${esc(label)}</button>`;
    }).join('');
    recCandidatesList.querySelectorAll('.rec-cand-chip').forEach(btn => {
        btn.addEventListener('click', () => {
            const idx = parseInt(/** @type {HTMLElement} */ (btn).dataset.candIdx || '0', 10);
            const chosen = valid[idx];
            if (!chosen) return;
            if (recStatusBanner) recStatusBanner.style.display = 'flex';
            if (recStatusMsg) recStatusMsg.textContent = `正在检索候选曲目《${chosen.title}》…`;
            void matchSongAcross3Sources(chosen.title, chosen.artist || '', method, chosen.cover || '', {
                isrc: '',
                candidates: valid,
            });
        });
    });
}

async function matchSongAcross3Sources(title, artist, method, recognizedCover, recMeta) {
    try {
        const isrc = (recMeta && recMeta.isrc) || '';
        const candidates = (recMeta && recMeta.candidates) || [];
        let localHint = '';
        const cacheHit = isrc && getIsrcCache()[isrc];
        if (cacheHit && cacheHit.title) {
            title = cacheHit.title;
            artist = cacheHit.artist || artist;
            localHint = '本地缓存';
        } else if (method !== 'netease-fp' && method !== 'lyric-search') {
            const loc = await localizeRecognizedName(title, artist, isrc);
            if (loc && loc.name) {
                if (loc.artistName) artist = loc.artistName;
                title = loc.name;
                const langLabel = ({ zh: '简体', jp: '日文', kr: '韩文' })[detectScript(loc.name)] || '译文';
                localHint = '已本地化·' + langLabel;
            }
        }
        const query = `${title} ${artist}`.trim();

        const [qqRes, neteaseRes, kugouRes] = await Promise.allSettled([
            fetch(`${API_BASE}/tencent?word=${encodeURIComponent(query)}&num=3`).then(r => r.json()),
            fetch(`${API_BASE}/netease?word=${encodeURIComponent(query)}&num=3`).then(r => r.json()),
            searchKugouSongs(query).catch(() => null)
        ]);

        const matches = [];

        if (qqRes.status === 'fulfilled' && qqRes.value?.code === 200 && qqRes.value?.data) {
            const list = Array.isArray(qqRes.value.data) ? qqRes.value.data : [qqRes.value.data];
            if (list.length > 0) {
                const item = list[0];
                matches.push({
                    platform: 'tencent',
                    platformName: 'QQ音乐',
                    platformClass: 'rec-platform-tencent',
                    title: item.song,
                    artist: item.singer,
                    id: item.id,
                    mid: item.mid || '',
                    cover: item.cover || recognizedCover,
                    score: calculateSongMatchScore(title, artist, item.song, item.singer)
                });
            }
        }

        if (neteaseRes.status === 'fulfilled' && neteaseRes.value?.code === 200 && neteaseRes.value?.data) {
            const list = Array.isArray(neteaseRes.value.data) ? neteaseRes.value.data : [neteaseRes.value.data];
            if (list.length > 0) {
                const item = list[0];
                matches.push({
                    platform: 'netease',
                    platformName: '网易云音乐',
                    platformClass: 'rec-platform-netease',
                    title: item.song,
                    artist: item.singer,
                    id: item.id,
                    mid: '',
                    cover: item.cover || recognizedCover,
                    score: calculateSongMatchScore(title, artist, item.song, item.singer)
                });
            }
        }

        if (kugouRes.status === 'fulfilled' && kugouRes.value?.success && kugouRes.value?.list?.length > 0) {
            const kgItem = kugouRes.value.list[0];
            matches.push({
                platform: 'kugou',
                platformName: '酷狗音乐',
                platformClass: 'rec-platform-kugou',
                title: kgItem.song,
                artist: kgItem.singer,
                id: kgItem.id || kgItem.hash || '',
                hash: kgItem.hash || '',
                cover: kgItem.cover || recognizedCover,
                score: calculateSongMatchScore(title, artist, kgItem.song, kgItem.singer)
            });
        }

        if (recHeroTitle) recHeroTitle.textContent = title;
        if (recHeroArtist) recHeroArtist.textContent = artist || '未知歌手';
        if (recHeroBadge) {
            const methodMap = {
                'netease-fp': '网易云声学指纹',
                'shazam': 'Shazam 声学指纹',
                'shazam-node': 'Shazam 声学指纹',
                'acrcloud-humming': 'ACRCloud 哼唱识曲',
                'acrcloud-audio': 'ACRCloud 声学指纹',
                'gemini-humming': 'Gemini 听音哼唱识曲',
                'gemini-lyric': 'Gemini 听词反查识曲',
                'gemini-audio': 'Gemini 多模态听音',
                'lyric-search': '歌词智能反查',
                'local-asr': '本地 AI 清唱转词',
                'vosk': 'Vosk 歌词反查',
            };
            const methodLabel = methodMap[method] || 'ID3 元数据识别';
            recHeroBadge.textContent = localHint ? `${methodLabel} · ${localHint}` : methodLabel;
        }
        if (recHeroCover) {
            const firstCover = recognizedCover || (matches[0] && matches[0].cover) || '';
            if (firstCover) {
                recHeroCover.src = firstCover;
                recHeroCover.style.display = 'block';
            } else {
                recHeroCover.style.display = 'none';
            }
        }

        _renderCandidateChips(candidates, title, method);

        if (recSourcesList) {
            if (matches.length === 0) {
                recSourcesList.innerHTML = '<div class="rec-empty-sources">已识别歌曲，但三大曲库暂时未匹配到可播放直链</div>';
            } else {
                recSourcesList.innerHTML = matches.map((m, idx) => `
                    <div class="rec-source-card">
                        <div class="rec-src-left">
                            <span class="rec-src-platform ${m.platformClass}">${esc(m.platformName)}</span>
                            <div class="rec-src-meta">
                                <div class="rec-src-title" title="${esc(m.title)}">${esc(m.title)}</div>
                                <div class="rec-src-sub">
                                    <span class="rec-src-artist">${esc(m.artist)}</span>
                                    <span class="rec-match-score">${m.score}% 匹配</span>
                                </div>
                            </div>
                        </div>
                        <button class="rec-play-btn" type="button" data-rec-idx="${idx}" title="播放">
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.69L9.54 5.98A.998.998 0 0 0 8 6.82z"/></svg>
                            <span>播放</span>
                        </button>
                    </div>
                `).join('');

                recSourcesList.querySelectorAll('.rec-play-btn').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const idx = parseInt(/** @type {HTMLElement} */ (btn).dataset.recIdx || '0', 10);
                        const matchItem = matches[idx];
                        if (!matchItem) return;
                        closeAudioRecognizeModal();
                        closeSearch();
                        currentSource = matchItem.platform;
                        const songInfo = {
                            id: String(matchItem.id || ''),
                            mid: matchItem.mid || '',
                            hash: matchItem.hash || '',
                            song: matchItem.title,
                            singer: matchItem.artist,
                            cover: matchItem.cover || '',
                            url: matchItem.url || ''
                        };
                        if (isrc) rememberIsrcCache(isrc, {
                            title: matchItem.title,
                            artist: matchItem.artist,
                            platform: matchItem.platform,
                            id: matchItem.id,
                            mid: matchItem.mid || '',
                            hash: matchItem.hash || '',
                            cover: matchItem.cover || '',
                            confirmed: true
                        });
                        loadOnlineSong(songInfo);
                    });
                });
            }
        }

        if (recStatusBanner) recStatusBanner.style.display = 'none';
        if (recResultsSection) {
            recResultsSection.style.display = 'flex';
            recResultsSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    } catch (err) {
        logError('audioRecognize', '三大音源匹配失败:', err);
        if (recStatusBanner) {
            recStatusBanner.style.display = 'flex';
            if (recStatusMsg) recStatusMsg.textContent = '曲库比对失败: ' + (err.message || '网络异常');
        }
    }
}

async function _handleQuickLyricSearch() {
    const val = String(/** @type {HTMLInputElement|null} */ (recLyricQuickInput)?.value || '').trim();
    if (val.length < 2) {
        showToast('请先输入至少 2 个字的歌词片段');
        return;
    }
    if (recStatusBanner) recStatusBanner.style.display = 'flex';
    if (recStatusMsg) recStatusMsg.textContent = `正在按歌词「${val.slice(0, 20)}」跨平台反查曲目…`;
    if (recResultsSection) recResultsSection.style.display = 'none';
    const hit = await searchSongByLyricsOnline(val);
    if (hit && !isJunkRecognizedTitle(hit.title)) {
        await matchSongAcross3Sources(hit.title, hit.artist || '', 'lyric-search', hit.cover || '', {
            isrc: '',
            candidates: hit.candidates || [],
        });
    } else if (recStatusMsg) {
        recStatusMsg.textContent = '未找到匹配该句歌词的曲目，建议换一句副歌完整歌词再试';
    }
}

/* ===== 事件绑定 ===== */
openAudioRecognizeBtn?.addEventListener('click', openAudioRecognizeModal);
audioRecognizeCloseBtn?.addEventListener('click', closeAudioRecognizeModal);
recTabMic?.addEventListener('click', () => switchRecTab('mic'));
recTabHum?.addEventListener('click', () => switchRecTab('hum'));
recTabFile?.addEventListener('click', () => switchRecTab('file'));
recToggleBtn?.addEventListener('click', toggleAudioRecording);

recSystemLoopbackBtn?.addEventListener('click', () => {
    if (isRecordingAudio) void stopAudioRecording(true);
    else void startSystemAudioRecording();
});

recAcrToggleBtn?.addEventListener('click', () => {
    if (!recAcrConfigPanel) return;
    const show = recAcrConfigPanel.style.display === 'none';
    recAcrConfigPanel.style.display = show ? 'flex' : 'none';
});

recAcrSaveBtn?.addEventListener('click', () => {
    _saveAcrConfig({
        host: /** @type {HTMLInputElement|null} */ (recAcrHost)?.value || '',
        accessKey: /** @type {HTMLInputElement|null} */ (recAcrKey)?.value || '',
        accessSecret: /** @type {HTMLInputElement|null} */ (recAcrSecret)?.value || '',
    });
    showToast('已保存 ACRCloud 哼唱识曲配置');
    if (recAcrConfigPanel) recAcrConfigPanel.style.display = 'none';
    _renderEnginePills();
});

recLyricQuickBtn?.addEventListener('click', () => { void _handleQuickLyricSearch(); });
recLyricQuickInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        e.preventDefault();
        void _handleQuickLyricSearch();
    }
});

recRetryBtn?.addEventListener('click', () => {
    resetRecUI();
});

recDropZone?.addEventListener('click', () => recFileInput?.click());
recFileInput?.addEventListener('change', async (e) => {
    const input = /** @type {HTMLInputElement} */ (e.target);
    if (input.files && input.files[0]) {
        const file = input.files[0];
        await sendAudioToRecognize(file, file.name);
        input.value = '';
    }
});
recDropZone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    recDropZone.classList.add('dragover');
});
recDropZone?.addEventListener('dragleave', () => {
    recDropZone.classList.remove('dragover');
});
recDropZone?.addEventListener('drop', async (e) => {
    e.preventDefault();
    recDropZone.classList.remove('dragover');
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
        const file = e.dataTransfer.files[0];
        await sendAudioToRecognize(file, file.name);
    }
});

export {
    audioRecognizeCloseBtn, audioRecognizeOverlay, closeAudioRecognizeModal, drawEmptySpectrum,
    isJunkRecognizedTitle, matchSongAcross3Sources, openAudioRecognizeBtn, openAudioRecognizeModal,
    recDropZone, recFileInput, recFileSection, recHeroArtist, recHeroBadge, recHeroCard, recHeroCover,
    recHeroTitle, recInstructionText, recMicIcon, recMicSection, recResultsSection, recSourcesList,
    recSpectrumCanvas, recStatusBanner, recStatusMsg, recStopIcon, recTabFile, recTabHum, recTabMic,
    recTimerText, recToggleBtn, resetRecUI, searchSongByLyricsOnline, sendAudioToRecognize,
    startAudioRecording, startSpectrumVisualization, stopAudioRecording, switchRecTab, toggleAudioRecording
};
