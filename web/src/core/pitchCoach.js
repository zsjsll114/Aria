/* ============================================================
 * pitchCoach.js — AI 实时音高练歌打分核心（纯 YIN 算法，零 DOM 依赖）
 *
 * 参考：de Cheveigné & Kawahara (2002) "YIN, a fundamental frequency
 * estimator for speech and music", JASA 111(4).
 *
 * 提供：
 *   - detectPitchYIN(pcm, sampleRate, opts) → 实时基频 / MIDI / 音名 / 音分偏差 / 清晰度
 *   - midiToNoteName(midi) → 'C4' / 'F#4' 等标准记谱
 *   - scorePitchSample(sample) → 实时准度评分（PERFECT / GREAT / GOOD / OFF）
 *   - gradeFromScore(score) → S+ / S / A / B / C 综合评级
 * ============================================================ */

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/**
 * @typedef {{
 *   hz: number,
 *   midi: number,
 *   nearestMidi: number,
 *   noteName: string,
 *   cents: number,
 *   clarity: number,
 *   rms: number
 * }} PitchSample
 *
 * @typedef {{
 *   frameScore: number,
 *   label: 'PERFECT'|'GREAT'|'GOOD'|'OFF',
 *   absCents: number
 * }} PitchFrameScore
 */

/**
 * 将 MIDI 音高编号转为标准音名（69 → A4，60 → C4）。
 * @param {number} midi
 * @returns {string}
 */
export function midiToNoteName(midi) {
    if (!Number.isFinite(midi)) return '--';
    const rounded = Math.round(midi);
    const note = NOTE_NAMES[((rounded % 12) + 12) % 12] || 'C';
    const octave = Math.floor(rounded / 12) - 1;
    return `${note}${octave}`;
}

/**
 * 将频率 (Hz) 转为连续 MIDI 浮点值（A4 = 440Hz = 69.0）。
 * @param {number} hz
 * @returns {number}
 */
export function hzToMidi(hz) {
    if (!Number.isFinite(hz) || hz <= 0) return 0;
    return 69 + 12 * Math.log2(hz / 440);
}

/**
 * YIN 基频估计（针对人声练歌范围 75Hz ~ 1100Hz 优化）。
 * @param {Float32Array} pcm
 * @param {number} sampleRate
 * @param {{ minHz?: number, maxHz?: number, threshold?: number, minRms?: number }} [opts]
 * @returns {PitchSample|null}
 */
export function detectPitchYIN(pcm, sampleRate, opts = {}) {
    if (!pcm || pcm.length < 256 || !Number.isFinite(sampleRate) || sampleRate < 8000) {
        return null;
    }
    const minHz = opts.minHz ?? 75;
    const maxHz = opts.maxHz ?? 1100;
    const threshold = opts.threshold ?? 0.16;
    const minRms = opts.minRms ?? 0.012;

    const len = pcm.length;
    let sumSq = 0;
    for (let i = 0; i < len; i++) {
        const v = pcm[i] ?? 0;
        sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / len);
    if (rms < minRms) return null;

    const halfLen = Math.floor(len / 2);
    const minTau = Math.max(2, Math.floor(sampleRate / maxHz));
    const maxTau = Math.min(halfLen - 1, Math.ceil(sampleRate / minHz));
    if (maxTau <= minTau + 2) return null;

    const diff = new Float32Array(maxTau + 1);
    for (let tau = 1; tau <= maxTau; tau++) {
        let acc = 0;
        for (let i = 0; i < halfLen; i++) {
            const d = (pcm[i] ?? 0) - (pcm[i + tau] ?? 0);
            acc += d * d;
        }
        diff[tau] = acc;
    }

    /* 累积均值归一化差分函数 CMNDF */
    const cmnd = new Float32Array(maxTau + 1);
    cmnd[0] = 1;
    let runningSum = 0;
    for (let tau = 1; tau <= maxTau; tau++) {
        const val = diff[tau] ?? 0;
        runningSum += val;
        cmnd[tau] = runningSum > 1e-12 ? (val * tau) / runningSum : 1;
    }

    /* 寻找首个低于阈值的局部极小值 */
    let tauEst = -1;
    for (let tau = minTau; tau < maxTau; tau++) {
        if ((cmnd[tau] ?? 1) < threshold) {
            while (tau + 1 < maxTau && (cmnd[tau + 1] ?? 1) < (cmnd[tau] ?? 1)) {
                tau++;
            }
            tauEst = tau;
            break;
        }
    }

    if (tauEst < 0) return null;

    const cmndVal = cmnd[tauEst] ?? 1;
    const clarity = Math.max(0, Math.min(1, 1 - cmndVal));
    if (clarity < 0.72) return null;

    /* 抛物线插值精修子样本延迟 */
    let refinedTau = tauEst;
    if (tauEst > 1 && tauEst < maxTau) {
        const s0 = cmnd[tauEst - 1] ?? cmndVal;
        const s1 = cmndVal;
        const s2 = cmnd[tauEst + 1] ?? cmndVal;
        const denom = 2 * s1 - s2 - s0;
        if (Math.abs(denom) > 1e-9) {
            refinedTau = tauEst + (s2 - s0) / (2 * denom);
        }
    }

    const hz = sampleRate / refinedTau;
    if (!Number.isFinite(hz) || hz < minHz || hz > maxHz) return null;

    const midi = hzToMidi(hz);
    const nearestMidi = Math.round(midi);
    const cents = Math.round((midi - nearestMidi) * 100);

    return {
        hz: Math.round(hz * 10) / 10,
        midi,
        nearestMidi,
        noteName: midiToNoteName(nearestMidi),
        cents,
        clarity: Math.round(clarity * 100) / 100,
        rms: Math.round(rms * 1000) / 1000,
    };
}

/**
 * 评估单帧音高准度（以距离最近十二平均律半音中心的音分偏差计分）。
 * @param {PitchSample} sample
 * @returns {PitchFrameScore}
 */
export function scorePitchSample(sample) {
    const absCents = Math.abs(Number(sample?.cents) || 0);
    if (absCents <= 12) {
        return { frameScore: 100, label: 'PERFECT', absCents };
    }
    if (absCents <= 25) {
        const score = Math.round(99 - ((absCents - 12) / 13) * 14);
        return { frameScore: score, label: 'GREAT', absCents };
    }
    if (absCents <= 40) {
        const score = Math.round(84 - ((absCents - 25) / 15) * 24);
        return { frameScore: score, label: 'GOOD', absCents };
    }
    const score = Math.max(25, Math.round(59 - ((absCents - 40) / 15) * 30));
    return { frameScore: score, label: 'OFF', absCents };
}

/**
 * 综合得分 → 练歌评级（S+ / S / A / B / C）。
 * @param {number} score
 * @returns {'S+'|'S'|'A'|'B'|'C'}
 */
export function gradeFromScore(score) {
    const s = Number(score) || 0;
    if (s >= 95) return 'S+';
    if (s >= 88) return 'S';
    if (s >= 78) return 'A';
    if (s >= 65) return 'B';
    return 'C';
}
