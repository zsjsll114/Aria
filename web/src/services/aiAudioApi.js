/* ============================================================
 * services/aiAudioApi.js — 本地轻量 GPU 音频 AI 侧车客户端
 *
 * 后端路由由 server.py 按需拉起 scripts/ai_audio_worker.py (127.0.0.1:18090)，
 * 严格限制单槽推理显存 <= 180MB VRAM，空闲自动释放：
 *   - GET  /api/ai-audio/status    查询 GPU/ONNX 能力与可用模型
 *   - POST /api/ai-audio/separate  2轨(人声) / 6轨(鼓/贝斯/吉他/钢琴/人声/其他) / 7轨(+弦乐)
 *   - POST /api/ai-audio/align     纯净干声 + 行级锚点强制对齐 + 拖音 RMS 精修
 *   - POST /api/ai-audio/transcribe 干声语音转写（清唱识曲 / 无歌词生成）
 *   - GET  /api/ai-audio/job/<id>  异步进度轮询
 * ============================================================ */
import { logCatch } from './log.js';

const TAG = 'aiAudioApi';

/** @returns {Promise<any>} */
export async function getAiAudioStatus() {
    try {
        const res = await fetch('/api/ai-audio/status', { cache: 'no-store' });
        if (!res.ok) return { ok: false };
        return await res.json();
    } catch (e) {
        logCatch(TAG, e);
        return { ok: false };
    }
}

/**
 * 轮询异步作业直到完成或失败。
 * @param {string} jobId
 * @param {(p: number, msg: string) => void} [onProgress]
 * @param {AbortSignal} [signal]
 */
async function pollJob(jobId, onProgress, signal) {
    while (true) {
        if (signal && signal.aborted) throw new Error('已取消');
        await new Promise((r) => setTimeout(r, 320));
        if (signal && signal.aborted) throw new Error('已取消');
        const res = await fetch(`/api/ai-audio/job/${encodeURIComponent(jobId)}`, { cache: 'no-store', ...(signal ? { signal } : {}) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const j = await res.json();
        if (typeof onProgress === 'function') {
            onProgress(Number(j.progress) || 0, String(j.message || ''));
        }
        if (j.status === 'done' && j.result) return j.result;
        if (j.status === 'error') throw new Error(j.error || 'AI 音频处理失败');
    }
}

/**
 * 启动多音轨分离（2stem / 6stem / 7stem）。
 * @param {{ audioUrl: string, filename?: string, mode?: '2stem'|'6stem'|'7stem', onProgress?: (p: number, msg: string) => void, signal?: AbortSignal }} opts
 */
export async function separateAudioStems(opts) {
    const res = await fetch('/api/ai-audio/separate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            audioUrl: opts.audioUrl,
            filename: opts.filename || 'track.mp3',
            mode: opts.mode || '6stem',
            async: true,
        }),
        ...(opts.signal ? { signal: opts.signal } : {}),
    });
    if (!res.ok) throw new Error(`分轨请求失败 (${res.status})`);
    const j = await res.json();
    if (!j.ok) throw new Error(j.error || '分轨启动失败');
    if (j.jobId) return await pollJob(j.jobId, opts.onProgress, opts.signal);
    return j;
}

/**
 * 离线高匹配度逐字歌词对齐（干声分离 + 行级锚点强制对齐 + 拖音 RMS 精修）。
 * @param {{ audioUrl: string, filename?: string, lines: Array<{start:number,end?:number,text?:string,original?:string}>, onProgress?: (p: number, msg: string) => void, signal?: AbortSignal }} opts
 */
export async function alignLyricsOffline(opts) {
    const payloadLines = (opts.lines || []).map((l) => ({
        start: Number(l.start) || 0,
        end: Number(l.end) || 0,
        text: String(l.original || l.text || ''),
    }));
    const res = await fetch('/api/ai-audio/align', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            audioUrl: opts.audioUrl,
            filename: opts.filename || 'track.mp3',
            lines: payloadLines,
            async: true,
        }),
        ...(opts.signal ? { signal: opts.signal } : {}),
    });
    if (!res.ok) throw new Error(`离线对齐请求失败 (${res.status})`);
    const j = await res.json();
    if (!j.ok) throw new Error(j.error || '离线对齐启动失败');
    if (j.jobId) return await pollJob(j.jobId, opts.onProgress, opts.signal);
    return j;
}

export async function unloadAiAudioVram() {
    try {
        await fetch('/api/ai-audio/unload', { method: 'POST', keepalive: true });
    } catch (e) {
        logCatch(TAG, e);
    }
}

/**
 * 本地声学深度解析（BPM / 主调性 Key+Camelot / 副歌高潮区间 / 64 段能量结构曲线）。
 * @param {{ audioUrl: string, filename?: string, signal?: AbortSignal }} opts
 */
export async function analyzeAudioTrack(opts) {
    const res = await fetch('/api/ai-audio/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            audioUrl: opts.audioUrl,
            filename: opts.filename || 'track.mp3',
        }),
        ...(opts.signal ? { signal: opts.signal } : {}),
    });
    if (!res.ok) throw new Error(`曲目解析请求失败 (${res.status})`);
    const j = await res.json();
    if (!j.ok) throw new Error(j.error || '曲目解析失败');
    return j;
}
