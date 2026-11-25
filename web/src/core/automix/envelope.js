/* ============================================================
 * core/automix/envelope.js — Automix 信号分析纯函数（无浏览器 API，node 可测）
 *
 * Phase 0（Automix-技术方案.md §3.1）+ Phase 2（Apple Music 级 DJ 分析升级）：
 *   1. 20fps RMS 能量包络（50ms）→ intro/outro 边界点 + JIZURA 视觉驱动原始包络
 *   2. 100Hz（10ms hop）多频带 Spectral Flux（Kick 43-172Hz + 打击乐 175-6kHz）
 *      → 亚拍级高精度 BPM（±0.2 BPM）+ Ellis 动态规划 Beat Grid + 4/4 Downbeat（第 1 拍）
 *   3. 12 音高类 Chroma + Temperley 24 调性检测 → Camelot Wheel 调性编码（introKey / outroKey）
 *   4. 结尾形态识别（fade / breakdown / abrupt）+ 4 拍可循环器乐 Loop 候选区间
 *   5. ITU-R BS.1770 近似 K-加权有效响度（loudnessDb，用于跨曲响度平衡）
 *
 * 单位约定：所有时间量一律毫秒（与项目歌词时间契约一致，parseLrc 输出 ms）。
 * ============================================================ */

/** 包络窗口长（毫秒）。50ms ≈ 人耳把连续能量感知为「节拍强度」的最小粒度。 */
export const AUTOMIX_WINDOW_MS = 50;
/** 分析采样率（Hz）。22.05kHz 单声道足够分辨节拍与基频谐波，4 分钟歌 ≈ 10MB float32。 */
export const AUTOMIX_ANALYSIS_RATE = 22050;
/** 分析结果版本号：v2 新增 beatGrid / downbeats / Camelot 调性 / loop / loudnessDb */
export const AUTOMIX_FEATURE_VERSION = 2;

const ONSET_FFT_SIZE = 512;
const CHROMA_FFT_SIZE = 4096;
const CHROMA_HOP_SAMPLES = 4096;

/* Temperley (2004) 大小调音级权重模板（C 为 0，突出流行/电子乐主和弦与低音根音） */
const TEMPERLEY_MAJOR = [5.0, 2.0, 3.5, 2.0, 4.5, 4.0, 2.0, 4.5, 2.0, 3.5, 1.5, 4.0];
const TEMPERLEY_MINOR = [5.0, 2.0, 3.5, 4.5, 2.0, 4.0, 2.0, 4.5, 3.5, 2.0, 1.5, 4.0];
const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
/* Camelot Wheel 映射：C major = 8B，按五度圈 +7 半音递增（mod 12） */
const MAJOR_CAMELOT_NUM = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1];

/** @type {Map<number, { cos: Float64Array, sin: Float64Array, bitrev: Int32Array, hann: Float64Array }>} */
const _fftTables = new Map();

/**
 * 预计算并缓存 N 点基-2 FFT 旋转因子、位逆序索引与 Hann 窗。
 * @param {number} n 2 的幂
 */
function getFftTables(n) {
    const cached = _fftTables.get(n);
    if (cached) return cached;
    const half = n >> 1;
    const cos = new Float64Array(half);
    const sin = new Float64Array(half);
    for (let i = 0; i < half; i++) {
        const ang = (-2 * Math.PI * i) / n;
        cos[i] = Math.cos(ang);
        sin[i] = Math.sin(ang);
    }
    const bitrev = new Int32Array(n);
    let bits = 0;
    while ((1 << bits) < n) bits++;
    for (let i = 0; i < n; i++) {
        let rev = 0;
        for (let b = 0; b < bits; b++) {
            if (i & (1 << b)) rev |= 1 << (bits - 1 - b);
        }
        bitrev[i] = rev;
    }
    const hann = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    }
    const tbl = { cos, sin, bitrev, hann };
    _fftTables.set(n, tbl);
    return tbl;
}

/**
 * 原地基-2 Cooley-Tukey 复数 FFT。
 * @param {Float64Array} re
 * @param {Float64Array} im
 * @param {number} n
 */
function fftInPlace(re, im, n) {
    const { cos, sin, bitrev } = getFftTables(n);
    for (let i = 0; i < n; i++) {
        const j = bitrev[i];
        if (i < j) {
            const tr = re[i]; re[i] = re[j]; re[j] = tr;
            const ti = im[i]; im[i] = im[j]; im[j] = ti;
        }
    }
    for (let size = 2; size <= n; size <<= 1) {
        const half = size >> 1;
        const step = n / size;
        for (let i = 0; i < n; i += size) {
            for (let j = 0, tw = 0; j < half; j++, tw += step) {
                const k = i + j + half;
                const wr = cos[tw];
                const wi = sin[tw];
                const vr = re[k] * wr - im[k] * wi;
                const vi = re[k] * wi + im[k] * wr;
                re[k] = re[i + j] - vr;
                im[k] = im[i + j] - vi;
                re[i + j] += vr;
                im[i + j] += vi;
            }
        }
    }
}

/**
 * 滑窗 RMS 能量包络。
 * @param {Float32Array} samples 单声道采样
 * @param {number} sampleRate 采样率
 * @param {number} [windowMs] 窗口长（毫秒）
 * @returns {{ env: Float32Array, frameMs: number }}
 */
export function computeRmsEnvelope(samples, sampleRate, windowMs = AUTOMIX_WINDOW_MS) {
    const windowSamples = Math.max(1, Math.round((windowMs / 1000) * sampleRate));
    const frameCount = Math.floor(samples.length / windowSamples);
    const env = new Float32Array(frameCount);
    for (let f = 0; f < frameCount; f++) {
        let sum = 0;
        const base = f * windowSamples;
        for (let i = 0; i < windowSamples; i++) {
            const s = samples[base + i];
            sum += s * s;
        }
        env[f] = Math.sqrt(sum / windowSamples);
    }
    return { env, frameMs: windowMs };
}

/**
 * intro 静音终点：裁掉开头的真静音（编码文件的噪声底 ≪ 峰值 2%）。
 * @param {Float32Array} env RMS 包络
 * @param {number} frameMs 每帧毫秒
 * @param {{ ratio?: number, minQuietMs?: number }} [opts]
 * @returns {number} 毫秒；开头无静音返回 0
 */
export function findIntroPoint(env, frameMs, { ratio = 0.02, minQuietMs = 300 } = {}) {
    const n = env.length;
    if (n === 0) return 0;
    let peak = 0;
    for (let i = 0; i < n; i++) if (env[i] > peak) peak = env[i];
    const threshold = peak * ratio;
    let quietFrames = 0;
    while (quietFrames < n && env[quietFrames] < threshold) quietFrames++;
    if (quietFrames * frameMs < minQuietMs) return 0;
    return quietFrames * frameMs;
}

/**
 * outro 衰减点与稀疏点。
 * @param {Float32Array} env RMS 包络
 * @param {number} frameMs 每帧毫秒
 * @param {{ peakRatio?: number, sparseRatio?: number }} [opts]
 * @returns {{ outroPointMs: number, outroSparsePointMs: number }}
 */
export function findOutroPoints(env, frameMs, { peakRatio = 0.30, sparseRatio = 0.10 } = {}) {
    const n = env.length;
    const durationMs = n * frameMs;
    if (n === 0) return { outroPointMs: 0, outroSparsePointMs: 0 };
    let peak = 0;
    for (let i = 0; i < n; i++) if (env[i] > peak) peak = env[i];
    if (peak <= 0) return { outroPointMs: durationMs, outroSparsePointMs: durationMs };

    let outroPointMs = durationMs;
    for (let i = n - 1; i >= 0; i--) {
        if (env[i] >= peak * peakRatio) {
            outroPointMs = (i + 1) * frameMs;
            break;
        }
    }
    let outroSparsePointMs = durationMs;
    for (let i = n - 1; i >= 0; i--) {
        if (env[i] >= peak * sparseRatio) {
            outroSparsePointMs = (i + 1) * frameMs;
            break;
        }
    }
    return { outroPointMs, outroSparsePointMs };
}

/**
 * 粗测 BPM（20fps 包络自相关，保持与既有测试与无节拍守卫兼容）。
 * @param {Float32Array} env RMS 包络
 * @param {number} frameMs 每帧毫秒
 * @param {{ minBpm?: number, maxBpm?: number }} [opts]
 * @returns {{ bpm: number|null, confidence: number }}
 */
export function estimateBpm(env, frameMs, { minBpm = 60, maxBpm = 180 } = {}) {
    const n = env.length;
    if (n < 20) return { bpm: null, confidence: 0 };
    const onset = new Float64Array(n - 1);
    let onsetMean = 0;
    for (let i = 1; i < n; i++) {
        const d = env[i] - env[i - 1];
        onset[i - 1] = d > 0 ? d : 0;
        onsetMean += onset[i - 1];
    }
    onsetMean /= onset.length;
    if (onsetMean <= 0) return { bpm: null, confidence: 0 };
    let envPeak = 0;
    for (let i = 0; i < n; i++) if (env[i] > envPeak) envPeak = env[i];
    let onsetMax = 0;
    for (let i = 0; i < onset.length; i++) if (onset[i] > onsetMax) onsetMax = onset[i];
    if (onsetMax < envPeak * 0.01) return { bpm: null, confidence: 0 };
    for (let i = 0; i < onset.length; i++) onset[i] -= onsetMean;

    const frameHz = 1000 / frameMs;
    const lagMin = Math.max(2, Math.floor(frameHz * 60 / maxBpm));
    const lagMax = Math.min(onset.length - 1, Math.ceil(frameHz * 60 / minBpm));
    if (lagMax <= lagMin) return { bpm: null, confidence: 0 };

    const ac = new Float64Array(lagMax + 1);
    let absSum = 0;
    let absCount = 0;
    for (let lag = lagMin; lag <= lagMax; lag++) {
        let s = 0;
        for (let i = 0; i + lag < onset.length; i++) s += onset[i] * onset[i + lag];
        ac[lag] = s;
        absSum += Math.abs(s);
        absCount++;
    }
    const absMean = absSum / absCount;
    if (absMean <= 0) return { bpm: null, confidence: 0 };

    let bestLag = -1;
    let bestVal = 0;
    for (let lag = lagMin + 1; lag < lagMax; lag++) {
        if (ac[lag] > bestVal) { bestVal = ac[lag]; bestLag = lag; }
    }
    if (bestLag < 0 || bestVal <= 0) return { bpm: null, confidence: 0 };

    let lag = bestLag;
    const yPrev = ac[bestLag - 1];
    const yNext = ac[bestLag + 1];
    const denom = yPrev - 2 * bestVal + yNext;
    if (denom !== 0) {
        const delta = 0.5 * (yPrev - yNext) / denom;
        if (delta > -1 && delta < 1) lag = bestLag + delta;
    }

    let bpm = 60000 / (lag * frameMs);
    while (bpm < 70) bpm *= 2;
    while (bpm > 180) bpm /= 2;
    return { bpm, confidence: bestVal / absMean };
}

/**
 * 提取指定片段（~10ms 帧率）的多频带 Spectral Flux Onset 与 Kick 能量序列。
 * @param {Float32Array} samples
 * @param {number} sampleRate
 * @param {number} startSample
 * @param {number} endSample
 * @returns {{ onset: Float64Array, kickEnergy: Float64Array, hopMs: number, startMs: number }}
 */
export function extractSpectralOnsets(samples, sampleRate, startSample, endSample) {
    const hop = Math.max(64, Math.round(0.010 * sampleRate));
    const hopMs = (hop * 1000) / sampleRate;
    const start = Math.max(0, startSample | 0);
    const end = Math.min(samples.length, endSample | 0);
    const startMs = (start * 1000) / sampleRate;
    if (end - start < ONSET_FFT_SIZE + hop) {
        return { onset: new Float64Array(0), kickEnergy: new Float64Array(0), hopMs, startMs };
    }
    /* 计算分段 RMS 作为振幅无关尺度参考，避免静音放大或超低音量曲目漏检 */
    let segSq = 0;
    for (let i = start; i < end; i++) segSq += samples[i] * samples[i];
    const segRms = Math.sqrt(segSq / Math.max(1, end - start));
    if (segRms < 1e-6) {
        return { onset: new Float64Array(0), kickEnergy: new Float64Array(0), hopMs, startMs };
    }
    const magRef = segRms * (ONSET_FFT_SIZE * 0.125);

    const frameCount = Math.floor((end - start - ONSET_FFT_SIZE) / hop) + 1;
    const kickFlux = new Float64Array(frameCount);
    const midFlux = new Float64Array(frameCount);
    const kickEnergy = new Float64Array(frameCount);

    const { hann } = getFftTables(ONSET_FFT_SIZE);
    const re = new Float64Array(ONSET_FFT_SIZE);
    const im = new Float64Array(ONSET_FFT_SIZE);
    const binHz = sampleRate / ONSET_FFT_SIZE;
    const kickBinMin = Math.max(1, Math.floor(35 / binHz));
    const kickBinMax = Math.max(kickBinMin + 1, Math.min(ONSET_FFT_SIZE >> 1, Math.ceil(175 / binHz)));
    const midBinMin = kickBinMax + 1;
    const midBinMax = Math.max(midBinMin + 1, Math.min((ONSET_FFT_SIZE >> 1) - 1, Math.ceil(6000 / binHz)));
    const prevLog = new Float64Array(midBinMax + 1);

    for (let f = 0; f < frameCount; f++) {
        const base = start + f * hop;
        for (let i = 0; i < ONSET_FFT_SIZE; i++) {
            re[i] = samples[base + i] * hann[i];
            im[i] = 0;
        }
        fftInPlace(re, im, ONSET_FFT_SIZE);
        let kf = 0;
        let ke = 0;
        for (let b = kickBinMin; b <= kickBinMax; b++) {
            const mag = Math.hypot(re[b], im[b]) / magRef;
            ke += mag;
            const lm = Math.log1p(10 * mag);
            const diff = lm - prevLog[b];
            if (diff > 0 && f > 0) kf += diff;
            prevLog[b] = lm;
        }
        let mf = 0;
        for (let b = midBinMin; b <= midBinMax; b++) {
            const mag = Math.hypot(re[b], im[b]) / magRef;
            const lm = Math.log1p(10 * mag);
            const diff = lm - prevLog[b];
            if (diff > 0 && f > 0) mf += diff;
            prevLog[b] = lm;
        }
        kickFlux[f] = kf / Math.max(1, kickBinMax - kickBinMin + 1);
        midFlux[f] = mf / Math.max(1, midBinMax - midBinMin + 1);
        kickEnergy[f] = ke / Math.max(1, kickBinMax - kickBinMin + 1);
    }

    /* 各频带归一化前先校验真实瞬态幅度下限：恒定正弦滑窗相位泄露仅 ~1e-4，必须滤掉 */
    const normalizeBand = (arr) => {
        let sumSq = 0;
        let maxVal = 0;
        for (let i = 0; i < arr.length; i++) {
            sumSq += arr[i] * arr[i];
            if (arr[i] > maxVal) maxVal = arr[i];
        }
        const rms = Math.sqrt(sumSq / Math.max(1, arr.length));
        return rms > 0.002 && maxVal > 0.01 ? rms : 0;
    };
    const kRms = normalizeBand(kickFlux);
    const mRms = normalizeBand(midFlux);
    const onset = new Float64Array(frameCount);
    for (let i = 0; i < frameCount; i++) {
        const nk = kRms > 0 ? kickFlux[i] / kRms : 0;
        const nm = mRms > 0 ? midFlux[i] / mRms : 0;
        onset[i] = kRms > 0 && mRms > 0 ? (0.62 * nk + 0.38 * nm) : (nk + nm);
    }
    return { onset, kickEnergy, hopMs, startMs };
}

/**
 * 10ms 精细 BPM 与置信度估计（带倍频歧义消解与抛物线插值，典型精度 ±0.2 BPM）。
 * @param {Float64Array} onset
 * @param {number} hopMs
 * @param {number|null} roughBpm
 * @param {number} roughConfidence
 * @returns {{ bpm: number|null, confidence: number }}
 */
function estimateFineBpm(onset, hopMs, roughBpm, roughConfidence) {
    const n = onset.length;
    if (n < 150 || hopMs <= 0) return { bpm: roughBpm, confidence: roughConfidence };

    /* 局部均值减除（±150ms 窗）消除长渐强倾斜，突出节拍脉冲 */
    const halfWin = Math.max(5, Math.round(150 / hopMs));
    const prefix = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + onset[i];
    const hp = new Float64Array(n);
    let hpMean = 0;
    let hpPeak = 0;
    for (let i = 0; i < n; i++) {
        const lo = Math.max(0, i - halfWin);
        const hi = Math.min(n, i + halfWin + 1);
        const localMean = (prefix[hi] - prefix[lo]) / (hi - lo);
        const v = onset[i] - 0.9 * localMean;
        hp[i] = v > 0 ? v : 0;
        hpMean += hp[i];
        if (hp[i] > hpPeak) hpPeak = hp[i];
    }
    hpMean /= n;
    if (hpMean <= 1e-8 || hpPeak < 0.15) return { bpm: null, confidence: 0 };

    const zero = new Float64Array(n);
    for (let i = 0; i < n; i++) zero[i] = hp[i] - hpMean;

    const frameHz = 1000 / hopMs;
    const lagMin = Math.max(8, Math.floor((frameHz * 60) / 195));
    const lagMax = Math.min(n - 20, Math.ceil((frameHz * 60) / 58));
    if (lagMax <= lagMin + 2) return { bpm: roughBpm, confidence: roughConfidence };

    const ac = new Float64Array(lagMax + 1);
    let absSum = 0;
    let absCount = 0;
    for (let lag = lagMin; lag <= lagMax; lag++) {
        let s = 0;
        const limit = n - lag;
        for (let i = 0; i < limit; i++) s += zero[i] * zero[i + lag];
        /* 除以有效样本数避免小 lag 偏向 */
        ac[lag] = s / limit;
        absSum += Math.abs(ac[lag]);
        absCount++;
    }
    const absMean = absSum / Math.max(1, absCount);
    if (absMean <= 0) return { bpm: roughBpm, confidence: roughConfidence };

    /* 寻找结合 DJ 速度先验（峰值 ~116 BPM）与二次谐波增强的最佳周期 */
    let bestLag = -1;
    let bestScore = 0;
    let bestRawAc = 0;
    for (let lag = lagMin + 1; lag < lagMax; lag++) {
        if (ac[lag] <= 0 || ac[lag] < ac[lag - 1] || ac[lag] < ac[lag + 1]) continue;
        const candBpm = 60000 / (lag * hopMs);
        const octErr = Math.log2(candBpm / 116);
        const prior = Math.exp(-0.5 * (octErr / 0.58) * (octErr / 0.58));
        /* 检查是否有稳定的 2 拍（2*lag）支撑，区分真正四分音符与单纯八分摇摆 */
        const dbl = lag * 2;
        const half = Math.round(lag / 2);
        let boost = 0;
        if (dbl <= lagMax && ac[dbl] > 0) boost += 0.25 * ac[dbl];
        if (half >= lagMin && ac[half] > 0) boost += 0.15 * ac[half];
        const score = (ac[lag] + boost) * (0.45 + 0.55 * prior);
        if (score > bestScore) {
            bestScore = score;
            bestLag = lag;
            bestRawAc = ac[lag];
        }
    }
    if (bestLag < 0 || bestRawAc <= 0) return { bpm: roughBpm, confidence: roughConfidence };

    let refinedLag = bestLag;
    const yp = ac[bestLag - 1];
    const y0 = ac[bestLag];
    const yn = ac[bestLag + 1];
    const denom = yp - 2 * y0 + yn;
    if (denom !== 0) {
        const delta = (0.5 * (yp - yn)) / denom;
        if (delta > -1 && delta < 1) refinedLag = bestLag + delta;
    }

    let bpm = 60000 / (refinedLag * hopMs);
    while (bpm < 70) bpm *= 2;
    while (bpm > 180) bpm /= 2;

    const conf = bestRawAc / absMean;
    /* 如果 20Hz 粗估收敛很好而 10ms 极低，保留粗估（如无突发谐波的纯 AM 脉冲） */
    if (roughBpm != null && roughConfidence >= 2.0 && conf < 1.2) {
        return { bpm: roughBpm, confidence: roughConfidence };
    }
    return { bpm, confidence: Math.max(conf, roughConfidence) };
}

/**
 * Ellis 动态规划 Beat Tracker：沿 10ms onset 曲线锁定每一拍真实位置（抗漂移、对齐真实鼓点）。
 * @param {Float64Array} onset
 * @param {number} hopMs
 * @param {number} beatPeriodMs
 * @param {number} [startMs]
 * @returns {number[]} 拍点时间戳列表（毫秒）
 */
export function trackBeatsDp(onset, hopMs, beatPeriodMs, startMs = 0) {
    const n = onset.length;
    if (n < 10 || !(beatPeriodMs > 120) || !(hopMs > 0)) return [];
    const P = beatPeriodMs / hopMs;
    if (P < 8 || P >= n * 0.8) return [];

    /* 轻度高斯平滑（σ≈1.2 帧），让微偏移瞬态形成凸峰 */
    let maxVal = 0;
    const smooth = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        const a = i > 0 ? onset[i - 1] : 0;
        const b = onset[i];
        const c = i + 1 < n ? onset[i + 1] : 0;
        smooth[i] = 0.25 * a + 0.5 * b + 0.25 * c;
        if (smooth[i] > maxVal) maxVal = smooth[i];
    }
    if (maxVal <= 1e-8) return [];

    /* 归一化使最高峰 ≈ 1.0，让惩罚权重 tightness 与音量绝对值脱敏 */
    for (let i = 0; i < n; i++) smooth[i] /= maxVal;

    const tauMin = Math.max(2, Math.round(0.55 * P));
    const tauMax = Math.min(n - 1, Math.round(1.95 * P));
    const tightness = 8.0;

    const score = new Float64Array(n);
    const prev = new Int32Array(n).fill(-1);
    for (let t = 0; t < n; t++) {
        let best = smooth[t];
        let bestPrev = -1;
        const tLo = Math.max(0, t - tauMax);
        const tHi = t - tauMin;
        for (let p = tLo; p <= tHi; p++) {
            const tau = t - p;
            const logRatio = Math.log(tau / P);
            const cand = smooth[t] + score[p] - tightness * logRatio * logRatio;
            if (cand > best) {
                best = cand;
                bestPrev = p;
            }
        }
        score[t] = best;
        prev[t] = bestPrev;
    }

    /* 从尾部约 2 拍区间内挑累积得分最高的终点回溯 */
    const tailStart = Math.max(0, n - Math.ceil(2 * P));
    let cur = tailStart;
    for (let i = tailStart + 1; i < n; i++) {
        if (score[i] > score[cur]) cur = i;
    }

    const frames = [];
    while (cur >= 0) {
        frames.push(cur);
        cur = prev[cur];
    }
    frames.reverse();

    /* 如果第 1 拍偏晚（超过 1.3P 才开始），反推补齐开头可能被裁剪的小节起拍 */
    const beats = frames.map((f) => startMs + f * hopMs);
    while (beats.length > 0 && beats[0] - startMs > beatPeriodMs * 1.15) {
        const pre = beats[0] - beatPeriodMs;
        if (pre < startMs) break;
        beats.unshift(pre);
    }
    return beats;
}

/**
 * 在 4 拍循环假设下挑选强拍（Downbeat = 每小节第 1 拍）。
 * @param {number[]} beatsMs
 * @param {Float64Array} kickEnergy
 * @param {number} hopMs
 * @param {number} [startMs]
 * @returns {number[]} Downbeat 时间戳列表（毫秒）
 */
export function detectDownbeats(beatsMs, kickEnergy, hopMs, startMs = 0) {
    if (!Array.isArray(beatsMs) || beatsMs.length < 4 || !kickEnergy.length) return [];
    const scores = [0, 0, 0, 0];
    const counts = [0, 0, 0, 0];
    const winHalf = Math.max(1, Math.round(30 / hopMs));
    for (let i = 0; i < beatsMs.length; i++) {
        const centerFrame = Math.round((beatsMs[i] - startMs) / hopMs);
        let peakKick = 0;
        for (let f = Math.max(0, centerFrame - winHalf); f <= Math.min(kickEnergy.length - 1, centerFrame + winHalf); f++) {
            if (kickEnergy[f] > peakKick) peakKick = kickEnergy[f];
        }
        /* 第 1 拍与第 3 拍在流行/舞曲中低频最重，用平均能量 + 对比落差锁定第 1 拍 */
        const m = i % 4;
        scores[m] += peakKick;
        counts[m]++;
    }
    let bestPhase = 0;
    let bestMean = -1;
    for (let m = 0; m < 4; m++) {
        if (counts[m] === 0) continue;
        const mean = scores[m] / counts[m];
        if (mean > bestMean) {
            bestMean = mean;
            bestPhase = m;
        }
    }
    const downbeats = [];
    for (let i = bestPhase; i < beatsMs.length; i += 4) downbeats.push(beatsMs[i]);
    return downbeats;
}

/**
 * 计算 12 音高类 Chroma 并识别大小调 + Camelot 轮盘编号。
 * @param {Float32Array} samples
 * @param {number} sampleRate
 * @param {number} startSec
 * @param {number} endSec
 * @returns {{ root: number, mode: 'major'|'minor', name: string, camelot: string, number: number, letter: 'A'|'B', confidence: number }|null}
 */
export function detectKeyCamelot(samples, sampleRate, startSec, endSec) {
    const start = Math.max(0, Math.floor(startSec * sampleRate));
    const end = Math.min(samples.length, Math.floor(endSec * sampleRate));
    if (end - start < CHROMA_FFT_SIZE) return null;

    const { hann } = getFftTables(CHROMA_FFT_SIZE);
    const re = new Float64Array(CHROMA_FFT_SIZE);
    const im = new Float64Array(CHROMA_FFT_SIZE);
    const chroma = new Float64Array(12);
    const binHz = sampleRate / CHROMA_FFT_SIZE;
    const minBin = Math.max(1, Math.floor(65 / binHz));
    const maxBin = Math.min((CHROMA_FFT_SIZE >> 1) - 1, Math.ceil(2200 / binHz));

    let frameEnergySum = 0;
    let frames = 0;
    for (let base = start; base + CHROMA_FFT_SIZE <= end; base += CHROMA_HOP_SAMPLES) {
        let rms = 0;
        for (let i = 0; i < CHROMA_FFT_SIZE; i++) {
            const s = samples[base + i];
            rms += s * s;
            re[i] = s * hann[i];
            im[i] = 0;
        }
        if (rms < 1e-9) continue;
        fftInPlace(re, im, CHROMA_FFT_SIZE);
        for (let b = minBin; b <= maxBin; b++) {
            const mag2 = re[b] * re[b] + im[b] * im[b];
            if (mag2 <= 1e-12) continue;
            const freq = b * binHz;
            const midi = 69 + 12 * Math.log2(freq / 440);
            const pc = ((Math.round(midi) % 12) + 12) % 12;
            /* 低频主和声略加权，抑制高次泛音刺频把调性拉偏 */
            const w = freq < 500 ? 1.15 : 0.9;
            chroma[pc] += Math.sqrt(mag2) * w;
            frameEnergySum += mag2;
        }
        frames++;
    }
    if (frames === 0 || frameEnergySum <= 1e-10) return null;

    let meanC = 0;
    for (let i = 0; i < 12; i++) meanC += chroma[i];
    meanC /= 12;
    let normC = 0;
    for (let i = 0; i < 12; i++) {
        const d = chroma[i] - meanC;
        normC += d * d;
    }
    if (normC <= 1e-12) return null;
    normC = Math.sqrt(normC);

    const correlate = (profile, shift) => {
        let pMean = 0;
        for (let i = 0; i < 12; i++) pMean += profile[i];
        pMean /= 12;
        let num = 0;
        let denP = 0;
        for (let i = 0; i < 12; i++) {
            const c = chroma[(i + shift) % 12] - meanC;
            const p = profile[i] - pMean;
            num += c * p;
            denP += p * p;
        }
        return num / (normC * Math.sqrt(denP) || 1);
    };

    let bestCorr = -Infinity;
    let secondCorr = -Infinity;
    let bestRoot = 0;
    /** @type {'major'|'minor'} */
    let bestMode = 'major';

    for (let root = 0; root < 12; root++) {
        for (const mode of /** @type {const} */ (['major', 'minor'])) {
            const prof = mode === 'major' ? TEMPERLEY_MAJOR : TEMPERLEY_MINOR;
            const corr = correlate(prof, root);
            if (corr > bestCorr) {
                secondCorr = bestCorr;
                bestCorr = corr;
                bestRoot = root;
                bestMode = mode;
            } else if (corr > secondCorr) {
                secondCorr = corr;
            }
        }
    }

    if (!Number.isFinite(bestCorr) || bestCorr <= 0) return null;
    const number = bestMode === 'major'
        ? MAJOR_CAMELOT_NUM[bestRoot]
        : MAJOR_CAMELOT_NUM[(bestRoot + 3) % 12];
    const letter = bestMode === 'major' ? 'B' : 'A';
    const name = `${NOTE_NAMES[bestRoot]}${bestMode === 'minor' ? 'm' : ''}`;
    const margin = Number.isFinite(secondCorr) ? Math.max(0, bestCorr - secondCorr) : 0;
    const confidence = Math.max(0, Math.min(1, bestCorr * 0.7 + Math.min(1, margin * 4) * 0.3));
    return {
        root: bestRoot,
        mode: bestMode,
        name,
        camelot: `${number}${letter}`,
        number,
        letter,
        confidence,
    };
}

/**
 * ITU-R BS.1770 K-加权近似响度（dB，支持 400ms 分块门控，用于曲目间音量平衡）。
 * @param {Float32Array} samples
 * @param {number} sampleRate
 * @returns {number|null}
 */
export function computeActiveLoudnessDb(samples, sampleRate) {
    const n = samples.length;
    if (n < sampleRate * 0.4 || sampleRate < 8000) return null;

    /* 级 1：高架滤波器 (+4dB @ ~1681Hz, Q=0.707) */
    const shelfG = Math.pow(10, 4 / 40);
    const w0s = (2 * Math.PI * Math.min(1681, sampleRate * 0.4)) / sampleRate;
    const cosS = Math.cos(w0s);
    const sinS = Math.sin(w0s);
    const alphaS = (sinS / 2) * Math.sqrt((shelfG + 1 / shelfG) * (1 / 0.707 - 1) + 2);
    const sqrtA = Math.sqrt(shelfG);
    const b0s = shelfG * ((shelfG + 1) + (shelfG - 1) * cosS + 2 * sqrtA * alphaS);
    const b1s = -2 * shelfG * ((shelfG - 1) + (shelfG + 1) * cosS);
    const b2s = shelfG * ((shelfG + 1) + (shelfG - 1) * cosS - 2 * sqrtA * alphaS);
    const a0s = (shelfG + 1) - (shelfG - 1) * cosS + 2 * sqrtA * alphaS;
    const a1s = 2 * ((shelfG - 1) - (shelfG + 1) * cosS);
    const a2s = (shelfG + 1) - (shelfG - 1) * cosS - 2 * sqrtA * alphaS;

    /* 级 2：RLB 高通 (38Hz, Q=0.5) */
    const w0h = (2 * Math.PI * 38) / sampleRate;
    const cosH = Math.cos(w0h);
    const alphaH = Math.sin(w0h) / (2 * 0.5);
    const b0h = (1 + cosH) / 2;
    const b1h = -(1 + cosH);
    const b2h = (1 + cosH) / 2;
    const a0h = 1 + alphaH;
    const a1h = -2 * cosH;
    const a2h = 1 - alphaH;

    const sb0 = b0s / a0s, sb1 = b1s / a0s, sb2 = b2s / a0s, sa1 = a1s / a0s, sa2 = a2s / a0s;
    const hb0 = b0h / a0h, hb1 = b1h / a0h, hb2 = b2h / a0h, ha1 = a1h / a0h, ha2 = a2h / a0h;

    const blockHop = Math.max(1, Math.round(0.100 * sampleRate));
    const hopCount = Math.floor(n / blockHop);
    const hopPowers = new Float64Array(hopCount);

    let sx1 = 0, sx2 = 0, sy1 = 0, sy2 = 0;
    let hx1 = 0, hx2 = 0, hy1 = 0, hy2 = 0;
    for (let h = 0; h < hopCount; h++) {
        let sum = 0;
        const base = h * blockHop;
        for (let i = 0; i < blockHop; i++) {
            const x = samples[base + i];
            const y1 = sb0 * x + sb1 * sx1 + sb2 * sx2 - sa1 * sy1 - sa2 * sy2;
            sx2 = sx1; sx1 = x; sy2 = sy1; sy1 = y1;
            const y2 = hb0 * y1 + hb1 * hx1 + hb2 * hx2 - ha1 * hy1 - ha2 * hy2;
            hx2 = hx1; hx1 = y1; hy2 = hy1; hy1 = y2;
            sum += y2 * y2;
        }
        hopPowers[h] = sum / blockHop;
    }

    if (hopCount < 4) return null;
    const absGate = Math.pow(10, -7.0); /* -70 dB */
    const blocks = [];
    for (let h = 0; h + 3 < hopCount; h++) {
        const p = 0.25 * (hopPowers[h] + hopPowers[h + 1] + hopPowers[h + 2] + hopPowers[h + 3]);
        if (p > absGate) blocks.push(p);
    }
    if (!blocks.length) return null;

    let meanAbs = 0;
    for (const p of blocks) meanAbs += p;
    meanAbs /= blocks.length;
    const relGate = meanAbs * 0.1; /* -10 dB 相对门限 */
    let sumRel = 0;
    let cntRel = 0;
    for (const p of blocks) {
        if (p > relGate) { sumRel += p; cntRel++; }
    }
    const meanP = cntRel > 0 ? sumRel / cntRel : meanAbs;
    if (!(meanP > 0)) return null;
    return Math.max(-45, Math.min(-3, -0.691 + 10 * Math.log10(meanP)));
}

/**
 * 识别歌尾结构类型、最佳下拍入口点与可循环 4 拍 Loop 候选。
 * @param {Float32Array} env
 * @param {number} frameMs
 * @param {number} meanEnergy
 * @param {number} outroPointMs
 * @param {number[]} outroBeatsMs
 * @param {number[]} outroDownbeatsMs
 */
function analyzeOutroStructure(env, frameMs, meanEnergy, outroPointMs, outroBeatsMs, outroDownbeatsMs) {
    const n = env.length;
    const durationMs = n * frameMs;
    const tailLenMs = Math.max(0, durationMs - outroPointMs);

    /* 检测尾部 2 秒能量骤降 vs 缓慢淡出 vs 长稀疏段 */
    const idx2sBefore = Math.max(0, Math.floor((durationMs - 2200) / frameMs));
    const idxLastHalf = Math.max(0, Math.floor((durationMs - 450) / frameMs));
    let tailPreMean = 0;
    let tailEndMean = 0;
    for (let i = idx2sBefore; i < n; i++) tailPreMean += env[i];
    tailPreMean /= Math.max(1, n - idx2sBefore);
    for (let i = idxLastHalf; i < n; i++) tailEndMean += env[i];
    tailEndMean /= Math.max(1, n - idxLastHalf);

    /** @type {'fade'|'abrupt'|'breakdown'} */
    let outroDropType = 'fade';
    /* 仅当结尾不到 1.4s 就到文件末、或最后半秒仍保持显著能量（冷切停）才判 abrupt，避免自然 3~6s 渐变淡出被误判 */
    if (tailLenMs <= 1400 || (meanEnergy > 0 && tailPreMean >= meanEnergy * 0.45 && tailEndMean >= meanEnergy * 0.25)) {
        outroDropType = 'abrupt';
    } else if (tailLenMs >= 5500) {
        outroDropType = 'breakdown';
    }

    /* 理想入点优先将结构出口吸附到最近的 4 拍强拍（±2200ms 内） */
    let outroIdealStartMs = outroPointMs;
    if (outroPointMs < durationMs - 2000 && outroDownbeatsMs.length > 0) {
        let bestDb = outroPointMs;
        let bestDist = Infinity;
        for (const db of outroDownbeatsMs) {
            if (db > durationMs - 2500 || db < Math.max(0, durationMs - 22000)) continue;
            const d = Math.abs(db - outroPointMs);
            if (d < bestDist && d <= 2400) {
                bestDist = d;
                bestDb = db;
            }
        }
        outroIdealStartMs = bestDb;
    }

    /* 挑选尾声最平稳的 4 拍器乐小节作为冷结尾 Loop 延展候选 */
    let outroLoopBarMs = null;
    if (outroBeatsMs.length >= 5) {
        const minEnd = Math.max(0, durationMs - 14000);
        const maxEnd = Math.max(0, durationMs - 200);
        const dbSet = new Set(outroDownbeatsMs.map((d) => Math.round(d)));
        let bestScore = -Infinity;
        for (let i = 0; i + 4 < outroBeatsMs.length; i++) {
            const sMs = outroBeatsMs[i];
            const eMs = outroBeatsMs[i + 4];
            const span = eMs - sMs;
            if (span < 1200 || span > 3800) continue;
            if (eMs < minEnd || eMs > maxEnd) continue;
            const f0 = Math.max(0, Math.floor(sMs / frameMs));
            const f1 = Math.min(n, Math.ceil(eMs / frameMs));
            if (f1 - f0 < 6) continue;
            let mean = 0;
            for (let f = f0; f < f1; f++) mean += env[f];
            mean /= (f1 - f0);
            if (meanEnergy > 0 && mean < meanEnergy * 0.20) continue;
            let varSum = 0;
            for (let f = f0; f < f1; f++) {
                const d = env[f] - mean;
                varSum += d * d;
            }
            const cv = Math.sqrt(varSum / (f1 - f0)) / (mean || 1);
            const isDb = dbSet.has(Math.round(sMs)) ? 0.35 : 0;
            const nearEndBonus = (eMs / Math.max(1, durationMs)) * 0.25;
            const score = 1.0 - cv + isDb + nearEndBonus;
            if (score > bestScore) {
                bestScore = score;
                outroLoopBarMs = {
                    startMs: Math.round(sMs),
                    endMs: Math.round(eMs),
                    durationMs: Math.round(span),
                };
            }
        }
    }

    return { outroIdealStartMs, outroDropType, outroLoopBarMs };
}

/**
 * 一次算全套（analyzer.js 与测试共用入口）。
 * @param {Float32Array} samples 单声道 @ AUTOMIX_ANALYSIS_RATE
 * @param {number} sampleRate
 */
export function analyzeEnvelope(samples, sampleRate) {
    const { env, frameMs } = computeRmsEnvelope(samples, sampleRate);
    let meanEnergy = 0;
    for (let i = 0; i < env.length; i++) meanEnergy += env[i];
    meanEnergy = env.length ? meanEnergy / env.length : 0;
    const { outroPointMs, outroSparsePointMs } = findOutroPoints(env, frameMs);
    const rough = estimateBpm(env, frameMs);
    const introPointMs = findIntroPoint(env, frameMs);
    const durationMs = env.length * frameMs;

    const totalSec = samples.length / sampleRate;
    /** @type {number|null} */
    let bpm;
    /** @type {number} */
    let bpmConfidence;
    /** @type {number[]} */
    let introBeatsMs = [];
    /** @type {number[]} */
    let introDownbeatsMs = [];
    /** @type {number[]} */
    let outroBeatsMs = [];
    /** @type {number[]} */
    let outroDownbeatsMs = [];

    if (totalSec <= 76) {
        /* 较短曲目整首走一次 10ms FFT，省计算且上下文完整 */
        const full = extractSpectralOnsets(samples, sampleRate, 0, samples.length);
        const fine = estimateFineBpm(full.onset, full.hopMs, rough.bpm, rough.confidence);
        bpm = fine.bpm;
        bpmConfidence = fine.confidence;
        if (bpm != null && bpmConfidence >= 1.2) {
            const periodMs = 60000 / bpm;
            const allBeats = trackBeatsDp(full.onset, full.hopMs, periodMs, full.startMs);
            const allDownbeats = detectDownbeats(allBeats, full.kickEnergy, full.hopMs, full.startMs);
            const introCut = Math.min(durationMs, Math.max(introPointMs + 28000, durationMs * 0.55));
            const outroCut = Math.max(0, durationMs - 32000);
            introBeatsMs = allBeats.filter((b) => b <= introCut);
            introDownbeatsMs = allDownbeats.filter((b) => b <= introCut);
            outroBeatsMs = allBeats.filter((b) => b >= outroCut);
            outroDownbeatsMs = allDownbeats.filter((b) => b >= outroCut);
        }
    } else {
        /* 完整曲目分别精算前 34s（入歌节拍网）与后 46s（收尾节拍网+BPM），兼顾 <50ms 耗时 */
        const introStartSample = Math.floor((Math.max(0, introPointMs - 500) / 1000) * sampleRate);
        const introEndSample = Math.min(samples.length, introStartSample + Math.floor(34 * sampleRate));
        const outroStartSample = Math.max(0, samples.length - Math.floor(46 * sampleRate));

        const introSpec = extractSpectralOnsets(samples, sampleRate, introStartSample, introEndSample);
        const outroSpec = extractSpectralOnsets(samples, sampleRate, outroStartSample, samples.length);

        const fineOutro = estimateFineBpm(outroSpec.onset, outroSpec.hopMs, rough.bpm, rough.confidence);
        const fineIntro = estimateFineBpm(introSpec.onset, introSpec.hopMs, rough.bpm, rough.confidence);
        if (fineOutro.bpm != null && fineOutro.confidence >= fineIntro.confidence) {
            bpm = fineOutro.bpm;
            bpmConfidence = fineOutro.confidence;
        } else {
            bpm = fineIntro.bpm;
            bpmConfidence = fineIntro.confidence;
        }

        if (bpm != null && bpmConfidence >= 1.2) {
            const periodMs = 60000 / bpm;
            introBeatsMs = trackBeatsDp(introSpec.onset, introSpec.hopMs, periodMs, introSpec.startMs);
            introDownbeatsMs = detectDownbeats(introBeatsMs, introSpec.kickEnergy, introSpec.hopMs, introSpec.startMs);
            outroBeatsMs = trackBeatsDp(outroSpec.onset, outroSpec.hopMs, periodMs, outroSpec.startMs);
            outroDownbeatsMs = detectDownbeats(outroBeatsMs, outroSpec.kickEnergy, outroSpec.hopMs, outroSpec.startMs);
        }
    }

    const introStartSec = introPointMs / 1000;
    const introKey = detectKeyCamelot(samples, sampleRate, introStartSec, Math.min(totalSec, introStartSec + 28));
    const outroKeyEnd = Math.min(totalSec, Math.max(totalSec - 1, (outroPointMs / 1000) + 2));
    const outroKeyStart = Math.max(0, outroKeyEnd - 28);
    const outroKey = detectKeyCamelot(samples, sampleRate, outroKeyStart, outroKeyEnd);
    const loudnessDb = computeActiveLoudnessDb(samples, sampleRate);
    const beatPeriodMs = bpm != null && bpm > 0 ? 60000 / bpm : null;
    const { outroIdealStartMs, outroDropType, outroLoopBarMs } = analyzeOutroStructure(
        env, frameMs, meanEnergy, outroPointMs, outroBeatsMs, outroDownbeatsMs,
    );

    return {
        featureVersion: AUTOMIX_FEATURE_VERSION,
        introPointMs,
        outroPointMs,
        outroSparsePointMs,
        outroIdealStartMs,
        outroDropType,
        outroLoopBarMs,
        bpm,
        bpmConfidence,
        beatPeriodMs,
        introBeatsMs,
        introDownbeatsMs,
        outroBeatsMs,
        outroDownbeatsMs,
        introKey,
        outroKey,
        loudnessDb,
        meanEnergy,
        durationMs,
        frameMs,
        energy: env,
        energyRate: frameMs > 0 ? 1000 / frameMs : 0,
    };
}
