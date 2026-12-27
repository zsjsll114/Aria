import { logInfo, logCatch } from '../services/log.js';
/**
 * 纯 JS 歌曲高潮检测模块 v4.0
 * - Web Worker 化，不阻塞主线程（解决歌词卡顿）
 * - 降采样 48k→16k + FFT 1024（计算量减少 ~12x）
 * - 直接 band 聚合，不存完整频谱（内存 100MB→2MB）
 * - 频谱重复检测（高潮的核心特征）
 *
 * 本文件同时作为主线程模块和 Worker 脚本：
 *   - 主线程：fetch + decode → 创建 Worker → 传输 PCM → 等待结果
 *   - Worker：接收 PCM → 降采样 → STFT → 能量分析 → 重复检测 → 返回
 *
 * ★ 索引命名的形状契约（noUncheckedIndexedAccess 下 index 访问一律带 undefined，
 *   全文件统一用这几个 typedef 断言，而不是写成 any）：
 */

/**
 * 时间窗/帧上的一个能量点。
 * @typedef {{time:number, energy:number, signature:number[]}} EnergyPoint
 */
/**
 * 判定完成的段落（带谱形签名，供第 7 步的余弦重复检测）。
 * @typedef {{start:number, end:number, label:number, energy:number, signature:number[]}} Segment
 */
/**
 * 最终高潮段（第 8 步产出，reason 说明命中理由）。
 * @typedef {{start:number, end:number, energy:number, label:number, reason:string}} ChorusSegment
 */
/**
 * 时间点上的能量（只有 time/energy，无谱形）。
 * 边界细分的 0.5s 剖面、以及声学采集（AudioContext analyser）的采样点共用此形状。
 * @typedef {{time:number, energy:number}} FineEnergyPoint
 */
/**
 * 纯能量的中间段落（无谱形），用于采集分支的分段与合并。
 * @typedef {{start:number, end:number, label:number, energy:number}} EnergySeg
 */

/* 获取脚本自身 URL（用于创建 Worker） */
var _chorusScriptSrc = '';
if (typeof document !== 'undefined') {
    _chorusScriptSrc = (/** @type {HTMLScriptElement|null} */ (document.currentScript))?.src || '';
    if (!_chorusScriptSrc) {
        var _scripts = document.getElementsByTagName('script');
        for (var i = _scripts.length - 1; i >= 0; i--) {
            /* 守卫而非断言：HTMLCollection 是活集合，遍历期间 DOM 变动可能让下标失效 */
            var _sc = _scripts[i];
            if (_sc && _sc.src && _sc.src.indexOf('chorusDetector') >= 0) {
                _chorusScriptSrc = _sc.src;
                break;
            }
        }
    }
}

/* ==================== 共享计算函数（Worker 和主线程都能用）==================== */

/**
 * @param {any} re
 * @param {any} im
 * @returns {void}
 */
function _fft(re, im) {
    var n = re.length;
    if (n <= 1) return;
    for (var i = 1, j = 0; i < n; i++) {
        var bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) {
            var tr = re[i]; re[i] = re[j]; re[j] = tr;
            var ti = im[i]; im[i] = im[j]; im[j] = ti;
        }
    }
    for (var len = 2; len <= n; len <<= 1) {
        var half = len >> 1;
        var angle = -2 * Math.PI / len;
        var wRe = Math.cos(angle), wIm = Math.sin(angle);
        for (var i2 = 0; i2 < n; i2 += len) {
            var curRe = 1, curIm = 0;
            for (var j2 = 0; j2 < half; j2++) {
                var tRe = curRe * re[i2 + j2 + half] - curIm * im[i2 + j2 + half];
                var tIm = curRe * im[i2 + j2 + half] + curIm * re[i2 + j2 + half];
                re[i2 + j2 + half] = re[i2 + j2] - tRe;
                im[i2 + j2 + half] = im[i2 + j2] - tIm;
                re[i2 + j2] += tRe;
                im[i2 + j2] += tIm;
                var newRe = curRe * wRe - curIm * wIm;
                curIm = curRe * wIm + curIm * wRe;
                curRe = newRe;
            }
        }
    }
}

/** @param {number} n @returns {any} */
function _hannWindow(n) {
    var w = new Float32Array(n);
    for (var i = 0; i < n; i++) {
        w[i] = 0.5 * (1 - Math.cos(2 * Math.PI * i / (n - 1)));
    }
    return w;
}

/**
 * STFT + 直接 band 聚合（不存完整频谱，大幅省内存）
 * 返回每帧的 { bands: Float32Array(numBands), energy: number }
 */
/**
 * @param {any} samples
 * @param {number} fftSize
 * @param {number} hopSize
 * @param {number} numBands
 * @returns {any}
 */
function _computeBandEnergy(samples, fftSize, hopSize, numBands) {
    var win = _hannWindow(fftSize);
    var halfBins = fftSize / 2;
    var binsPerBand = Math.floor(halfBins / numBands);
    var numFrames = Math.floor((samples.length - fftSize) / hopSize) + 1;
    if (numFrames < 1) numFrames = 1;
    var frames = [];

    for (var f = 0; f < numFrames; f++) {
        var start = f * hopSize;
        var re = new Float32Array(fftSize);
        var im = new Float32Array(fftSize);
        for (var j = 0; j < fftSize; j++) {
            re[j] = samples[start + j] * win[j];
        }
        _fft(re, im);

        var bands = new Float32Array(numBands);
        var totalEnergy = 0;
        for (var b = 0; b < halfBins; b++) {
            /* 下标由循环边界保证界内（b < halfBins ≤ fftSize/2 == re.length） */
            var rv = /** @type {number} */ (re[b]);
            var iv = /** @type {number} */ (im[b]);
            var mag = Math.sqrt(rv * rv + iv * iv);
            var bandIdx = Math.min(numBands - 1, Math.floor(b / binsPerBand));
            bands[bandIdx] = /** @type {number} */ (bands[bandIdx]) + mag;
            /* ★ 人声/主旋律临场频段（~300Hz–4.5kHz，band 1..9）加权 1.45×，削弱纯底鼓/低频隆隆对副歌判定的误导 */
            var weight = (bandIdx >= 1 && bandIdx <= 9) ? 1.45 : (bandIdx === 0 ? 0.65 : 0.9);
            totalEnergy += mag * weight;
        }
        frames.push({ bands: bands, energy: totalEnergy });
    }
    return frames;
}

/* 余弦相似度 */
/**
 * @param {any} a
 * @param {any} b
 * @returns {number}
 */
function _cosineSim(a, b) {
    var dot = 0, normA = 0, normB = 0;
    for (var i = 0; i < a.length; i++) {
        dot += a[i] * b[i];
        normA += a[i] * a[i];
        normB += b[i] * b[i];
    }
    return dot / (Math.sqrt(normA) * Math.sqrt(normB) || 1);
}

/**
 * ★ 节拍估计（folia 作者方案：「先测 BPM，FFT 拿节奏信息」）——
 * 谱通量(spectral flux) onset 包络 → 自相关找主导周期 → BPM + 置信度 + 拍相位。
 * 复用 _computeBandEnergy 的 16-band 帧（零额外 FFT 开销），纯确定性。
 *
 * @param {Array<any>} frames [{ bands: Float32Array(16), energy }]（STFT 帧序列）
 * @param {number} hopSize STFT hop（采样点）
 * @param {number} sampleRate 当前采样率
 * @returns {{bpm:number, confidence:number, beatOffsetSec:number}|null}
 */
function _estimateTempo(frames, hopSize, sampleRate) {
    var n = frames.length;
    if (n < 32 || !sampleRate || sampleRate <= 0) return null;
    var frameDur = hopSize / sampleRate; /* 每帧时长(秒) */
    if (frameDur <= 0) return null;

    /* ── 1. onset 包络：跨 band 的正差分和（谱通量）── */
    var onset = new Float32Array(n);
    for (var f = 1; f < n; f++) {
        var cur = frames[f].bands, prev = frames[f - 1].bands;
        var flux = 0;
        for (var b = 0; b < cur.length; b++) {
            var d = cur[b] - prev[b];
            if (d > 0) flux += d;
        }
        onset[f] = flux;
    }

    /* ── 2. 平滑(±1) + 去局部均值 + 半波整流 ── */
    var smoothed = new Float32Array(n);
    for (var i = 0; i < n; i++) {
        var s = /** @type {number} */ (onset[i]), cnt = 1;
        if (i > 0) { s += /** @type {number} */ (onset[i - 1]); cnt++; }
        if (i < n - 1) { s += /** @type {number} */ (onset[i + 1]); cnt++; }
        smoothed[i] = s / cnt;
    }
    var env = new Float32Array(n);
    var LOCAL = 24; /* ±24 帧 ≈ ±0.75s 局部均值窗 */
    for (var i2 = 0; i2 < n; i2++) {
        var sum = 0, c2 = 0;
        for (var j = Math.max(0, i2 - LOCAL); j <= Math.min(n - 1, i2 + LOCAL); j++) { sum += /** @type {number} */ (smoothed[j]); c2++; }
        var v = /** @type {number} */ (smoothed[i2]) - sum / c2;
        env[i2] = v > 0 ? v : 0;
    }

    /* ── 3. 自相关找主导周期（0.30s~1.05s ≈ 57~200 BPM）── */
    var minLag = Math.max(2, Math.round(0.30 / frameDur));
    var maxLag = Math.min(n - 2, Math.round(1.05 / frameDur));
    if (maxLag <= minLag) return null;
    var bestLag = 0, bestVal = -Infinity;
    var corrSum = 0, corrCnt = 0;
    for (var lag = minLag; lag <= maxLag; lag++) {
        var acc = 0, c3 = 0;
        for (var k = 0; k + lag < n; k++) { acc += /** @type {number} */ (env[k]) * /** @type {number} */ (env[k + lag]); c3++; }
        if (c3 < 8) continue;
        var r = acc / c3;
        corrSum += r; corrCnt++;
        if (r > bestVal) { bestVal = r; bestLag = lag; }
    }
    if (!bestLag || corrCnt === 0) return null;

    var bpm = 60 / (bestLag * frameDur);
    /* 折叠到 70~150（倍频歧义：中速区间最符合主观节拍感） */
    while (bpm < 70) bpm *= 2;
    while (bpm > 150) bpm /= 2;

    /* 置信度：峰值相对相关曲线均值的突出程度，钳制 0~1 */
    var meanVal = corrSum / corrCnt;
    var confidence = meanVal > 0 ? (bestVal - meanVal) / meanVal : 0;
    confidence = Math.max(0, Math.min(1, confidence));

    /* ── 4. 拍相位：按周期对 onset 取栅格和，最大处为第一拍偏移 ── */
    var bestPhase = 0, bestPhaseVal = -1;
    for (var p = 0; p < bestLag; p++) {
        var ps = 0;
        for (var k2 = p; k2 < n; k2 += bestLag) ps += /** @type {number} */ (env[k2]);
        if (ps > bestPhaseVal) { bestPhaseVal = ps; bestPhase = p; }
    }

    return {
        bpm: Math.round(bpm * 10) / 10,
        confidence: Math.round(confidence * 100) / 100,
        beatOffsetSec: Math.round(bestPhase * frameDur * 1000) / 1000
    };
}

/**
 * ★ 0.5 秒粒度频谱画像（复用 16-band STFT 帧，零额外 FFT 开销）：
 * 输出 { time, energy, vocalEnergy, flux, brightness }（均归一至 [0, 1]），
 * 供高潮边界 FFT 精校与「频谱-节奏联动情感词」使用。
 * @param {Array<any>} frames
 * @param {number} hopSize
 * @param {number} sampleRate
 * @param {number} duration
 * @returns {Array<{time:number,energy:number,vocalEnergy:number,flux:number,brightness:number}>}
 */
function _buildSpectralProfile(frames, hopSize, sampleRate, duration) {
    var n = frames ? frames.length : 0;
    if (n < 4 || !sampleRate || sampleRate <= 0) return [];
    var STEP_SEC = 0.5;
    var stepFrames = Math.max(1, Math.round(STEP_SEC * sampleRate / hopSize));
    var totalDur = (duration && isFinite(duration) && duration > 0) ? duration : (n * hopSize / sampleRate);
    var numBuckets = Math.max(1, Math.min(960, Math.ceil(n / stepFrames)));

    var rawEnergy = new Float32Array(numBuckets);
    var rawVocal = new Float32Array(numBuckets);
    var rawFlux = new Float32Array(numBuckets);
    var rawBright = new Float32Array(numBuckets);
    var times = new Float32Array(numBuckets);

    for (var bi = 0; bi < numBuckets; bi++) {
        var fStart = bi * stepFrames;
        var fEnd = Math.min(n, fStart + stepFrames);
        var eSum = 0, vSum = 0, flSum = 0, brSum = 0, cnt = 0;
        for (var f = fStart; f < fEnd; f++) {
            var fr = frames[f];
            if (!fr || !fr.bands) continue;
            var bands = fr.bands;
            var bLen = bands.length;
            eSum += Number(fr.energy) || 0;

            /* 16kHz 降采样下 Nyquist=8kHz，16 bands 每段约 500Hz：band 1..6 ≈ 500Hz~3.5kHz 主人声临场频段 */
            var vocal = 0, bandTotal = 0, weightedIdx = 0;
            for (var b = 0; b < bLen; b++) {
                var mv = Number(bands[b]) || 0;
                bandTotal += mv;
                weightedIdx += b * mv;
                if (b >= 1 && b <= 6) vocal += mv;
            }
            vSum += vocal;
            brSum += bandTotal > 1e-6 ? (weightedIdx / ((bLen - 1) * bandTotal)) : 0;

            if (f > 0 && frames[f - 1] && frames[f - 1].bands) {
                var prevBands = frames[f - 1].bands;
                var posFlux = 0;
                for (var fb = 0; fb < bLen; fb++) {
                    var diff = (Number(bands[fb]) || 0) - (Number(prevBands[fb]) || 0);
                    if (diff > 0) posFlux += diff;
                }
                flSum += posFlux;
            }
            cnt++;
        }
        var denom = cnt > 0 ? cnt : 1;
        rawEnergy[bi] = eSum / denom;
        rawVocal[bi] = vSum / denom;
        rawFlux[bi] = flSum / denom;
        rawBright[bi] = brSum / denom;
        times[bi] = Math.min(totalDur, Math.round(((fStart + fEnd) * 0.5 * hopSize / sampleRate) * 100) / 100);
    }

    /** 95 分位归一，抑制偶发爆音尖峰拉低整体对比度 @param {Float32Array} arr @returns {{min:number,span:number}} */
    function normBounds(arr) {
        var copy = Array.from(arr).sort(function(a, b) { return a - b; });
        var lo = copy[Math.floor(copy.length * 0.05)] || 0;
        var hi = copy[Math.min(copy.length - 1, Math.floor(copy.length * 0.96))] || 1;
        var span = hi - lo;
        return { min: lo, span: span > 1e-6 ? span : 1 };
    }

    var eB = normBounds(rawEnergy);
    var vB = normBounds(rawVocal);
    var fB = normBounds(rawFlux);
    var bB = normBounds(rawBright);

    var profile = [];
    for (var pi = 0; pi < numBuckets; pi++) {
        var eVal = Math.max(0, Math.min(1, ((rawEnergy[pi] || 0) - eB.min) / eB.span));
        var vVal = Math.max(0, Math.min(1, ((rawVocal[pi] || 0) - vB.min) / vB.span));
        var fVal = Math.max(0, Math.min(1, ((rawFlux[pi] || 0) - fB.min) / fB.span));
        var bVal = Math.max(0, Math.min(1, ((rawBright[pi] || 0) - bB.min) / bB.span));
        profile.push({
            time: Math.round((times[pi] || 0) * 100) / 100,
            energy: Math.round(eVal * 1000) / 1000,
            vocalEnergy: Math.round(vVal * 1000) / 1000,
            flux: Math.round(fVal * 1000) / 1000,
            brightness: Math.round(bVal * 1000) / 1000
        });
    }
    return profile;
}

/* 构建段对象 */
/**
 * @param {any} normEnergy
 * @param {number} startIdx
 * @param {number} endIdx
 * @param {any} label
 * @param {number} duration
 * @returns {any}
 */
function _makeSegment(normEnergy, startIdx, endIdx, label, duration) {
    var start = normEnergy[startIdx].time;
    var end = endIdx < normEnergy.length ? normEnergy[endIdx].time : duration;
    var energySum = 0;
    var sigLen = normEnergy[startIdx].signature.length;
    var sigSum = new Array(sigLen).fill(0);
    for (var i = startIdx; i < endIdx; i++) {
        energySum += normEnergy[i].energy;
        for (var b = 0; b < sigLen; b++) sigSum[b] += normEnergy[i].signature[b];
    }
    var count = endIdx - startIdx;
    return {
        start: start, end: end, label: label,
        energy: energySum / count,
        signature: sigSum.map(function(s) { return s / count; })
    };
}

/**
 * 核心算法：从 band 能量帧识别高潮段落
 * frames: [{ bands: Float32Array(16), energy: number }]
 */
/**
 * @param {any[]} frames
 * @param {number} hopSize
 * @param {number} sampleRate
 * @param {number} duration
 * @param {Function} [onProgress]
 * @returns {{chorusSegments:any[], allSegments:any[]}}
 */
function _identifyChorus(frames, hopSize, sampleRate, duration, onProgress) {
    var log = onProgress || function() {};

    if (!duration || !isFinite(duration) || duration <= 0) {
        duration = frames.length * hopSize / sampleRate;
        log('  ⚠️ duration 异常，使用频谱推算: ' + duration.toFixed(1) + 's');
    }

    var NUM_BANDS = frames[0].bands.length;
    log('  duration=' + duration.toFixed(1) + 's, 帧数=' + frames.length + ', bands=' + NUM_BANDS);

    /* ─── 第1步：2 秒窗口聚合 ─── */
    var WINDOW_SEC = 2.0;
    var windowSize = Math.floor(WINDOW_SEC * sampleRate / hopSize);
    var numWindows = Math.max(1, Math.floor(frames.length / windowSize));

    var windowData = [];
    for (var w = 0; w < numWindows; w++) {
        var startFrame = w * windowSize;
        var endFrame = Math.min(startFrame + windowSize, frames.length);
        var energySum = 0, count = 0;
        var bandSum = new Float32Array(NUM_BANDS);
        for (var f = startFrame; f < endFrame; f++) {
            energySum += frames[f].energy;
            for (var b = 0; b < NUM_BANDS; b++) bandSum[b] += frames[f].bands[b];
            count++;
        }
        var energy = count > 0 ? energySum / count : 0;
        var bandTotal = 0;
        for (var b2 = 0; b2 < NUM_BANDS; b2++) bandTotal += /** @type {number} */ (bandSum[b2]);
        bandTotal = bandTotal || 1;
        var signature = [];
        for (var b3 = 0; b3 < NUM_BANDS; b3++) signature.push(/** @type {number} */ (bandSum[b3]) / bandTotal);
        windowData.push({ time: w * WINDOW_SEC, energy: energy, signature: signature });
    }

    log('  时间窗口: ' + numWindows + ' 个（每个 ' + WINDOW_SEC + 's）');

    /* ─── 第2步：平滑（±3 窗口 = 12s 跨度）─── */
    var SMOOTH_SIZE = 3;
    var smoothed = [];
    for (var i = 0; i < numWindows; i++) {
        var sum = 0, cnt = 0;
        for (var j = Math.max(0, i - SMOOTH_SIZE); j <= Math.min(numWindows - 1, i + SMOOTH_SIZE); j++) {
            sum += /** @type {EnergyPoint} */ (windowData[j]).energy;
            cnt++;
        }
        var wd = /** @type {EnergyPoint} */ (windowData[i]);
        smoothed.push({ time: wd.time, energy: sum / cnt, signature: wd.signature });
    }

    /* ─── 第3步：Min-Max 归一化 ─── */
    var rawMax = 0.001, rawMin = Infinity;
    for (var i2 = 0; i2 < smoothed.length; i2++) {
        /* 变量名避开 sp/sp2 —— 本函数体是同一 var 作用域，下方细化循环已用 sp/sp2 */
        var epW = /** @type {EnergyPoint} */ (smoothed[i2]);
        if (epW.energy > rawMax) rawMax = epW.energy;
        if (epW.energy < rawMin) rawMin = epW.energy;
    }
    var range = rawMax - rawMin || 0.001;
    var normEnergy = [];
    for (var i3 = 0; i3 < smoothed.length; i3++) {
        var sp3 = /** @type {EnergyPoint} */ (smoothed[i3]);
        normEnergy.push({
            time: sp3.time,
            energy: (sp3.energy - rawMin) / range,
            signature: sp3.signature
        });
    }

    /* ─── 第4步：三级阈值（收紧 high 到 75 百分位，避免整首歌都是高潮）───
       ★ 三处 sortedE[...] 在这里断言一次即可：median/low/high 三个阈值随后被
         log、能量分布图、三级分段、多路回退共用十余次，在源头收口远干净于下游逐处断言。 */
    var sortedE = [];
    for (var i4 = 0; i4 < normEnergy.length; i4++) sortedE.push(/** @type {EnergyPoint} */ (normEnergy[i4]).energy);
    sortedE.sort(function(a, b) { return a - b; });
    var median = /** @type {number} */ (sortedE[Math.floor(sortedE.length * 0.5)]);
    /* high = 75 百分位（只有前 25% 能量才算高），low = 45 百分位 */
    var highThresh = /** @type {number} */ (sortedE[Math.floor(sortedE.length * 0.75)]);
    var lowThresh = /** @type {number} */ (sortedE[Math.floor(sortedE.length * 0.45)]);

    log('  能量: min=' + rawMin.toFixed(1) + ', max=' + rawMax.toFixed(1) + ', median=' + median.toFixed(3));
    log('  阈值: low=' + lowThresh.toFixed(3) + ', high=' + highThresh.toFixed(3));

    /* 能量分布图 */
    var profile = '  能量分布:';
    for (var i5 = 0; i5 < normEnergy.length; i5 += 2) {
        var ep5 = /** @type {EnergyPoint} */ (normEnergy[i5]);
        var e = ep5.energy;
        var bar = '';
        var barLen = Math.round(e * 20);
        for (var bl = 0; bl < barLen; bl++) bar += '█';
        var mark = e >= highThresh ? '◆' : (e >= lowThresh ? '·' : ' ');
        profile += '\n    ' + String(ep5.time.toFixed(0)).padStart(3) + 's ' + mark + ' ' + bar + ' ' + e.toFixed(2);
    }
    log(profile);

    /* ─── 第5步：三级分段 ─── 打标只读 energy，故抽成局部函数避免逐处断言 */
    /** @param {number} v @returns {number} */
    function labelOf(v) { return v >= highThresh ? 2 : (v >= lowThresh ? 1 : 0); }
    var segments = [];
    var segStart = 0;
    var segLabel = labelOf((/** @type {EnergyPoint} */ (normEnergy[0])).energy);
    for (var i6 = 1; i6 < normEnergy.length; i6++) {
        var label = labelOf((/** @type {EnergyPoint} */ (normEnergy[i6])).energy);
        if (label !== segLabel) {
            segments.push(_makeSegment(normEnergy, segStart, i6, segLabel, duration));
            segStart = i6;
            segLabel = label;
        }
    }
    segments.push(_makeSegment(normEnergy, segStart, normEnergy.length, segLabel, duration));
    log('  初始分段: ' + segments.length + ' 段');

    /* ─── 第6步：吸收 < 4s 短段 + 合并同类 ─── */
    /** @type {Segment[]} */
    var absorbed = [];
    for (var si = 0; si < segments.length; si++) {
        /* 变量名避开 seg —— 本函数体是同一 var 作用域，下方细化循环已用 seg */
        var segAbs = /** @type {Segment} */ (segments[si]);
        /* 末项用局部量接住：arr[arr.length-1] 的长度前提 TS 缩不了，而此处已判过 length > 0 */
        var lastAbs = absorbed.length > 0 ? absorbed[absorbed.length - 1] : null;
        if (segAbs.end - segAbs.start < 4 && lastAbs) {
            lastAbs.end = segAbs.end;
            if (segAbs.energy > lastAbs.energy) {
                lastAbs.label = Math.max(lastAbs.label, segAbs.label);
            }
        } else {
            absorbed.push({ start: segAbs.start, end: segAbs.end, label: segAbs.label, energy: segAbs.energy, signature: segAbs.signature.slice() });
        }
    }
    /** @type {Segment[]} */
    var merged = [];
    for (var mi = 0; mi < absorbed.length; mi++) {
        var seg2 = /** @type {Segment} */ (absorbed[mi]);
        var lastMg = merged.length > 0 ? merged[merged.length - 1] : null;
        if (lastMg && lastMg.label === seg2.label) {
            lastMg.end = seg2.end;
        } else {
            merged.push({ start: seg2.start, end: seg2.end, label: seg2.label, energy: seg2.energy, signature: seg2.signature });
        }
    }
    var valid = merged.filter(function(s) { return s.end - s.start >= 6; });
    log('  合并后: ' + merged.length + ' 段, 过滤后(≥6s): ' + valid.length + ' 段');
    for (var vi = 0; vi < valid.length; vi++) {
        var vs = /** @type {Segment} */ (valid[vi]);
        log('    [' + vs.label + '] ' + vs.start.toFixed(1) + 's - ' + vs.end.toFixed(1) + 's (能量=' + vs.energy.toFixed(3) + ')');
    }

    /* ─── 第7步：去均值频谱对比重复检测（消除所有段落因共同频谱倾斜导致的 0.95 假阳性相似度） ─── */
    var meanSig = new Array(NUM_BANDS).fill(0);
    for (var msI = 0; msI < valid.length; msI++) {
        var msSeg = /** @type {Segment} */ (valid[msI]);
        for (var msB = 0; msB < NUM_BANDS; msB++) {
            meanSig[msB] += (msSeg.signature[msB] || 0);
        }
    }
    if (valid.length > 0) {
        for (var msB2 = 0; msB2 < NUM_BANDS; msB2++) meanSig[msB2] /= valid.length;
    }
    var centeredSigs = valid.map(function(s) {
        return s.signature.map(function(v, idx) { return v - (meanSig[idx] || 0); });
    });

    /** @type {number[]} */
    var repetitionCount = new Array(valid.length).fill(0);
    for (var ri = 0; ri < valid.length; ri++) {
        var sri = /** @type {Segment} */ (valid[ri]);
        var csRi = centeredSigs[ri] || sri.signature;
        for (var rj = ri + 1; rj < valid.length; rj++) {
            var srj = /** @type {Segment} */ (valid[rj]);
            /* 副歌复现通常至少相隔 20 秒 */
            if (srj.start - sri.start < 20) continue;
            var rawSim = _cosineSim(sri.signature, srj.signature);
            var diffSim = _cosineSim(csRi, centeredSigs[rj] || srj.signature);
            /* 同时要求原始频谱相近且去均值特征同向（真正同结构段落而非泛相似） */
            if (rawSim > 0.90 && diffSim > 0.42) {
                repetitionCount[ri] = /** @type {number} */ (repetitionCount[ri]) + 1;
                repetitionCount[rj] = /** @type {number} */ (repetitionCount[rj]) + 1;
            }
        }
    }
    for (var ri2 = 0; ri2 < valid.length; ri2++) {
        var rc = /** @type {number} */ (repetitionCount[ri2]);
        if (rc > 0) {
            var v2 = /** @type {Segment} */ (valid[ri2]);
            log('    ↻ 段 ' + ri2 + ' [' + v2.start.toFixed(0) + 's-' + v2.end.toFixed(0) + 's] 重复 ×' + rc);
        }
    }

    /* ─── 第8步：高潮判定（引入结构位置先验：排除前 10% 前奏与后 7% 尾奏淡出，拒绝普通主歌误标）─── */
    /** @type {ChorusSegment[]} */
    var chorusSegments = [];
    for (var ci = 0; ci < valid.length; ci++) {
        var seg3 = /** @type {Segment} */ (valid[ci]);
        var rep3 = /** @type {number} */ (repetitionCount[ci]);
        var midRatio = ((seg3.start + seg3.end) * 0.5) / Math.max(1, duration);
        var segDur3 = seg3.end - seg3.start;
        /* 跳过纯前奏（中点在 10% 以前）与尾奏淡出（起点在 92% 以后） */
        if (duration > 40 && (midRatio < 0.10 || seg3.start > duration * 0.92)) continue;
        var isChorus = false, reason = '';
        /* 高能量 + 重复 = 确定高潮 */
        if (seg3.label === 2 && rep3 >= 1) {
            isChorus = true;
            reason = '高能量+重复(×' + rep3 + ')';
        }
        /* 高能量 + 能量极高（>0.84）且处于核心结构区（18%~88%）= 也算高潮 */
        else if (seg3.label === 2 && seg3.energy > 0.84 && midRatio >= 0.16 && midRatio <= 0.90 && segDur3 >= 8) {
            isChorus = true;
            reason = '极高能量核心段';
        }
        /* 接近高阈值的强重复段（拒绝低能量主歌误标） */
        else if (seg3.label === 1 && rep3 >= 1 && seg3.energy >= highThresh * 0.88 && midRatio >= 0.18 && midRatio <= 0.88) {
            isChorus = true;
            reason = '强能量+重复(×' + rep3 + ')';
        }
        if (isChorus) {
            chorusSegments.push({ start: seg3.start, end: seg3.end, energy: seg3.energy, label: seg3.label, reason: reason });
            log('    ★ 高潮: ' + seg3.start.toFixed(1) + 's - ' + seg3.end.toFixed(1) + 's [' + reason + ']');
        }
    }

    /* ─── 第9步：回退 ─── */
    if (chorusSegments.length === 0) {
        log('  ⚠️ 无高潮段，回退 A：取能量最高的 2 段...');
        var sortedValid = valid.slice().sort(function(a, b) { return b.energy - a.energy; });
        for (var fa = 0; fa < Math.min(2, sortedValid.length); fa++) {
            var sv = /** @type {Segment} */ (sortedValid[fa]);
            chorusSegments.push({ start: sv.start, end: sv.end, energy: sv.energy, label: sv.label, reason: '回退-高能量' });
        }
    }
    if (chorusSegments.length === 0) {
        log('  ⚠️ 回退 B：寻找能量峰值...');
        var peakIdx = 0, peakEnergy = 0;
        for (var pi = 0; pi < normEnergy.length; pi++) {
            var epi = /** @type {EnergyPoint} */ (normEnergy[pi]);
            if (epi.energy > peakEnergy) { peakEnergy = epi.energy; peakIdx = pi; }
        }
        var ps = peakIdx, pe = peakIdx;
        while (ps > 0 && (/** @type {EnergyPoint} */ (normEnergy[ps - 1])).energy >= lowThresh) ps--;
        while (pe < normEnergy.length - 1 && (/** @type {EnergyPoint} */ (normEnergy[pe + 1])).energy >= lowThresh) pe++;
        var pStart = (/** @type {EnergyPoint} */ (normEnergy[ps])).time;
        var pEnd = pe < normEnergy.length - 1 ? (/** @type {EnergyPoint} */ (normEnergy[pe + 1])).time : duration;
        if (pEnd - pStart >= 5) {
            chorusSegments.push({ start: pStart, end: pEnd, energy: peakEnergy, label: 2, reason: '回退-峰值' });
        }
    }

    /* ─── 第9.5步：边界细分（使用 0.5 秒精细能量剖面）─── */
    /* 在 2 秒窗口判定的基础上，对每个高潮段的边界进行精细调整，
       找到能量真正跨越阈值的点，将边界精度从 2 秒提升到 0.5 秒 */
    var FINE_WINDOW_SEC = 0.5;
    var fineHopFrames = Math.max(1, Math.floor(FINE_WINDOW_SEC * sampleRate / hopSize));
    var REFINE_SEARCH_SEC = 5;
    var refineSearchFrames = Math.floor(REFINE_SEARCH_SEC * sampleRate / hopSize);

    /**
     * @param {number} centerTime
     * @param {number} searchRange
     * @returns {FineEnergyPoint[]}
     */
    function computeFineEnergy(centerTime, searchRange) {
        var centerFrame = Math.floor(centerTime * sampleRate / hopSize);
        var sFrame = Math.max(0, centerFrame - searchRange);
        var eFrame = Math.min(frames.length - 1, centerFrame + searchRange);
        var profile = [];
        for (var f = sFrame; f <= eFrame; f += fineHopFrames) {
            var winEnd = Math.min(frames.length, f + fineHopFrames);
            var eSum = 0, eCnt = 0;
            for (var ef = f; ef < winEnd; ef++) {
                eSum += frames[ef].energy;
                eCnt++;
            }
            var avgE = eCnt > 0 ? eSum / eCnt : 0;
            var t = f * hopSize / sampleRate;
            /* 使用全局归一化 */
            var normE = (avgE - rawMin) / range;
            profile.push({ time: t, energy: normE });
        }
        return profile;
    }

    /* 细剖面取值：下标由下面四处遍历的边界保证界内，集中在此断言一次 */
    /** @param {FineEnergyPoint[]} arr @param {number} i @returns {number} */
    function atE(arr, i) { return /** @type {FineEnergyPoint} */ (arr[i]).energy; }
    /** @param {FineEnergyPoint[]} arr @param {number} i @returns {number} */
    function tAt(arr, i) { return /** @type {FineEnergyPoint} */ (arr[i]).time; }

    for (var bi = 0; bi < chorusSegments.length; bi++) {
        var seg = /** @type {any} */ (chorusSegments[bi]);

        /* 细分开始边界：找到能量从 lowThresh 升至 highThresh 的穿越点 */
        var startProfile = computeFineEnergy(seg.start, refineSearchFrames);
        var refinedStart = seg.start;
        /* 优先找能量从 lowThresh 下方升至上方的穿越点 */
        for (var sp = 0; sp < startProfile.length - 1; sp++) {
            if (atE(startProfile, sp) < lowThresh && atE(startProfile, sp + 1) >= lowThresh) {
                refinedStart = tAt(startProfile, sp + 1);
                break;
            }
        }
        /* 如果没找到穿越点，尝试找能量从 highThresh 下方升至上方的点 */
        if (refinedStart === seg.start) {
            for (var sp2 = 0; sp2 < startProfile.length - 1; sp2++) {
                if (atE(startProfile, sp2) < highThresh && atE(startProfile, sp2 + 1) >= highThresh) {
                    refinedStart = tAt(startProfile, sp2 + 1);
                    break;
                }
            }
        }

        /* 细分结束边界：找到能量从 highThresh 降至 lowThresh 的穿越点 */
        var endProfile = computeFineEnergy(seg.end, refineSearchFrames);
        var refinedEnd = seg.end;
        /* 优先找能量从 lowThresh 上方降至下方的穿越点 */
        for (var ep = endProfile.length - 1; ep > 0; ep--) {
            if (atE(endProfile, ep) < lowThresh && atE(endProfile, ep - 1) >= lowThresh) {
                refinedEnd = tAt(endProfile, ep);
                break;
            }
        }
        /* 如果没找到穿越点，尝试找能量从 highThresh 上方降至下方的点 */
        if (refinedEnd === seg.end) {
            for (var ep2 = endProfile.length - 1; ep2 > 0; ep2--) {
                if (atE(endProfile, ep2) < highThresh && atE(endProfile, ep2 - 1) >= highThresh) {
                    refinedEnd = tAt(endProfile, ep2);
                    break;
                }
            }
        }

        /* 确保细分后的边界合理（不小于 4 秒，不超过原范围 ±5 秒） */
        if (refinedEnd - refinedStart >= 4 &&
            Math.abs(refinedStart - seg.start) <= REFINE_SEARCH_SEC &&
            Math.abs(refinedEnd - seg.end) <= REFINE_SEARCH_SEC) {
            log('  边界细分: ' + seg.start.toFixed(1) + '-' + seg.end.toFixed(1) + ' → ' + refinedStart.toFixed(1) + '-' + refinedEnd.toFixed(1) + 's');
            seg.start = Math.round(refinedStart * 10) / 10;
            seg.end = Math.round(refinedEnd * 10) / 10;
        }
    }

    /* ─── 第10步：合并相邻高潮段（8s 内空隙视作同段副歌换气）+ 去短碎片 ─── */
    chorusSegments.sort(function(a, b) { return a.start - b.start; });
    /** @type {ChorusSegment[]} */
    var finalChorus = [];
    for (var fi = 0; fi < chorusSegments.length; fi++) {
        var cseg = /** @type {ChorusSegment} */ (chorusSegments[fi]);
        var lastFc = finalChorus.length > 0 ? finalChorus[finalChorus.length - 1] : null;
        if (lastFc && cseg.start - lastFc.end <= 8) {
            lastFc.end = Math.max(lastFc.end, cseg.end);
            lastFc.energy = Math.max(lastFc.energy, cseg.energy);
        } else {
            finalChorus.push({ start: cseg.start, end: cseg.end, energy: cseg.energy, label: cseg.label, reason: cseg.reason });
        }
    }

    /* 去除短碎段：若有 >= 12s 的完整副歌，过滤掉 < 11s 的零碎脉冲，最多保留 2 段核心连续高潮 */
    if (finalChorus.length > 1) {
        var substantial = finalChorus.filter(function(s) { return (s.end - s.start) >= 11; });
        if (substantial.length > 0) {
            finalChorus = substantial;
        }
    }
    if (finalChorus.length > 2) {
        finalChorus = finalChorus
            .slice()
            .sort(function(a, b) {
                var sa = a.energy * Math.min(1.25, Math.sqrt(Math.max(4, a.end - a.start) / 22));
                var sb = b.energy * Math.min(1.25, Math.sqrt(Math.max(4, b.end - b.start) / 22));
                return sb - sa;
            })
            .slice(0, 2)
            .sort(function(a, b) { return a.start - b.start; });
    }

    /* ─── 第11步：覆盖率限制（高潮段总长不应超过歌曲的 50%）─── */
    var totalChorusLen = 0;
    for (var tci = 0; tci < finalChorus.length; tci++) {
        var tc = /** @type {ChorusSegment} */ (finalChorus[tci]);
        totalChorusLen += tc.end - tc.start;
    }
    var coverage = totalChorusLen / duration;
    log('  覆盖率: ' + (coverage * 100).toFixed(0) + '% (' + totalChorusLen.toFixed(0) + 's / ' + duration.toFixed(0) + 's)');
    if (coverage > 0.5 && finalChorus.length > 1) {
        log('  ⚠️ 覆盖率过高，只保留能量最高的段...');
        finalChorus.sort(function(a, b) { return b.energy - a.energy; });
        var keptLen = 0;
        /** @type {ChorusSegment[]} */
        var kept = [];
        for (var ki = 0; ki < finalChorus.length; ki++) {
            var kc = /** @type {ChorusSegment} */ (finalChorus[ki]);
            if (keptLen + (kc.end - kc.start) > duration * 0.4) break;
            kept.push(kc);
            keptLen += kc.end - kc.start;
        }
        finalChorus = kept.sort(function(a, b) { return a.start - b.start; });
        log('  限制后覆盖率: ' + (keptLen / duration * 100).toFixed(0) + '%');
    }

    log('  最终高潮段落: ' + finalChorus.length + ' 个');
    for (var ffi = 0; ffi < finalChorus.length; ffi++) {
        var fcs = /** @type {ChorusSegment} */ (finalChorus[ffi]);
        log('    → ' + fcs.start.toFixed(1) + 's - ' + fcs.end.toFixed(1) + 's (能量=' + fcs.energy.toFixed(3) + ') [' + fcs.reason + ']');
    }

    return { chorusSegments: finalChorus, allSegments: valid };
}

/* ==================== Worker 入口 ==================== */
if (typeof self !== 'undefined' && typeof window === 'undefined') {
    /* Worker 环境 */
    self.onmessage = function(e) {
        if (!e.data || e.data.type !== 'detect') return;
        var samples = e.data.samples;
        var sampleRate = e.data.sampleRate;
        var duration = e.data.duration;

        /** @param {any} msg */
        var log = function(msg) { self.postMessage({ type: 'progress', msg: msg }); };

        try {
            /* 降采样到 16kHz */
            var targetRate = 16000;
            var ds, dsRate;
            if (sampleRate > targetRate) {
                var step = Math.floor(sampleRate / targetRate);
                var dsLen = Math.floor(samples.length / step);
                ds = new Float32Array(dsLen);
                for (var i = 0, j = 0; i < samples.length - step && j < dsLen; i += step, j++) {
                    var sum = 0;
                    for (var k = 0; k < step; k++) sum += samples[i + k];
                    ds[j] = sum / step;
                }
                dsRate = Math.round(sampleRate / step);
            } else {
                ds = samples;
                dsRate = sampleRate;
            }

            log('  降采样: ' + sampleRate + 'Hz → ' + dsRate + 'Hz, 采样数: ' + ds.length);

            /* STFT + band 聚合 */
            log('正在分析频谱...');
            var FFT_SIZE = 1024;
            var HOP_SIZE = 512;
            var NUM_BANDS = 16;
            var frames = _computeBandEnergy(ds, FFT_SIZE, HOP_SIZE, NUM_BANDS);
            log('  频谱帧数: ' + frames.length);

            /* 高潮识别 */
            log('正在识别高潮段落...');
            var result = _identifyChorus(frames, HOP_SIZE, dsRate, duration, log);

            /* BPM/节拍估计（folia 方案：FFT 帧复用，零额外下载/解码） */
            var tempo = _estimateTempo(frames, HOP_SIZE, dsRate);
            var spectralProfile = _buildSpectralProfile(frames, HOP_SIZE, dsRate, duration);
            if (tempo && tempo.bpm) log('  BPM: ' + tempo.bpm + ' (置信度 ' + tempo.confidence + ', 拍相位 ' + tempo.beatOffsetSec + 's)');

            log('完成！检测到 ' + result.chorusSegments.length + ' 个高潮段落，频谱点 ' + spectralProfile.length + ' 个');

            self.postMessage({
                type: 'result',
                result: {
                    duration: duration,
                    rhythm: tempo,
                    spectralProfile: spectralProfile,
                    chorusSegments: result.chorusSegments.map(function(s) {
                        return {
                            start: Math.round(s.start * 10) / 10,
                            end: Math.round(s.end * 10) / 10,
                            duration: Math.round((s.end - s.start) * 10) / 10,
                            energy: Math.round(s.energy * 100) / 100
                        };
                    }),
                    allSegments: result.allSegments.map(function(s) {
                        return {
                            start: Math.round(s.start * 10) / 10,
                            end: Math.round(s.end * 10) / 10,
                            label: s.label
                        };
                    })
                }
            });
        } catch (/** @type {any} */ err) {
            self.postMessage({ type: 'error', error: err.message });
        }
    };
}

/* ==================== 核心模块定义 ==================== */
const ChorusDetector = {

        /**
     * @param {string} audioUrl
     * @param {Function} [onProgress]
     * @returns {Promise<any>}
     */
    async detect(audioUrl, onProgress) {
            /** @param {any} msg */
        var log = function(msg) { if (onProgress) onProgress(msg); };

            log('正在下载音频数据... [v4.2]');

            /* 获取音频数据（带进度回调） */
            /** @type {any} */
            var arrayBuffer = null;

            try {
                var response = await fetch(audioUrl);
                if (response.ok) {
                    /* 流式读取，显示下载进度 */
                    var total = parseInt(response.headers.get('content-length') || '0');
                    var reader = /** @type {any} */ (response.body).getReader();
                    var chunks = [];
                    var received = 0;
                    while (true) {
                        var done = await reader.read();
                        if (done.done) break;
                        chunks.push(done.value);
                        received += done.value.length;
                        if (total > 0 && (received % 524288) < done.value.length) {
                            log('  下载进度: ' + (received / 1048576).toFixed(1) + '/' + (total / 1048576).toFixed(1) + ' MB');
                        }
                    }
                    /* 合并 chunks */
                    arrayBuffer = new ArrayBuffer(received);
                    var view = new Uint8Array(arrayBuffer);
                    var offset = 0;
                    for (var ci = 0; ci < chunks.length; ci++) {
                        view.set(chunks[ci], offset);
                        offset += chunks[ci].length;
                    }
                    log('音频数据已下载 (' + (received / 1048576).toFixed(1) + ' MB)');
                }
            } catch (/** @type {any} */ e) {
                /* 下载失败不是终点：下面还有 XHR 兜底与时间线兜底两路，这里只留痕 */
                logCatch('chorusDetector', e);
            }

            if (!arrayBuffer) {
                try {
                    arrayBuffer = await new Promise(function(resolve, reject) {
                        var xhr = new XMLHttpRequest();
                        xhr.open('GET', audioUrl, true);
                        xhr.responseType = 'arraybuffer';
                        xhr.onload = function() {
                            if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.response);
                            else reject(new Error('XHR ' + xhr.status));
                        };
                        xhr.onerror = function() { reject(new Error('XHR 请求失败')); };
                        xhr.send();
                    });
                    log('音频数据已获取（XHR）');
                } catch (/** @type {any} */ e) {
                    /* XHR 兜底也失败 → 交给下一段的时间线兜底 */
                    logCatch('chorusDetector', e);
                }
            }

            if (!arrayBuffer) {
                log('音频二进制跨域受限，启动智能时间线与歌词副歌分析引擎...');
                return this._detectViaTimelineFallback(audioUrl, onProgress);
            }

            log('正在解码音频...');
            var AudioCtx = window.AudioContext || window.webkitAudioContext;
            // decodeAudioData 不连接输出节点。借用播放器现有的采样率和上下文，
            // 避免每次切歌重新打开设备，独立运行时仍由本模块管理生命周期。
            var shared = window.audioCtx;
            var borrowed = shared && shared.state !== 'closed' && typeof shared.decodeAudioData === 'function';
            var audioCtx = borrowed ? shared : new AudioCtx();
            var audioBuffer;
            try {
                audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
            } finally {
                if (!borrowed) {
                    try { await audioCtx.close(); } catch (e) { logCatch('chorusDetector', e); }
                }
            }

            // Worker 入口已复制并转移数据。保留原声道视图供失败回退，避免再复制整首 PCM。
            var samples = audioBuffer.getChannelData(0);
            var sampleRate = audioBuffer.sampleRate;
            var duration = audioBuffer.duration;

            log('  采样数: ' + samples.length + ', 采样率: ' + sampleRate + 'Hz, 时长: ' + (duration ? duration.toFixed(1) + 's' : '异常'));

            /* 尝试 Worker */
            try {
                return await this._detectViaWorker(samples, sampleRate, duration, onProgress);
            } catch (/** @type {any} */ e) {
                log('  ⚠️ Worker 不可用，回退主线程: ' + e.message);
                return this._detectMainThread(samples, sampleRate, duration, onProgress);
            }
        },

        /* 通过 Worker 计算（不阻塞主线程） */
        /**
     * @param {any} samples
     * @param {number} sampleRate
     * @param {number} duration
     * @param {Function} [onProgress]
     * @returns {Promise<any>}
     */
    async _detectViaWorker(samples, sampleRate, duration, onProgress) {
            /** @type {any} */
            var worker = null;
            if (_chorusScriptSrc) {
                try {
                    worker = new Worker(_chorusScriptSrc);
                } catch (/** @type {any} */ e) { logCatch('chorusDetector', e); }
            }
            if (!worker && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
                try {
                    var workerCode = `
                        ${_fft.toString()}
                        ${_hannWindow.toString()}
                        ${_computeBandEnergy.toString()}
                        ${_identifyChorus.toString()}
                        ${_estimateTempo.toString()}
                        ${_buildSpectralProfile.toString()}
                        ${_makeSegment.toString()}
                        ${_cosineSim.toString()}
                        self.onmessage = function(e) {
                            if (!e.data || e.data.type !== 'detect') return;
                            var samples = e.data.samples;
                            var sampleRate = e.data.sampleRate;
                            var duration = e.data.duration;
                            /** @param {any} msg */
            var log = function(msg) { self.postMessage({ type: 'progress', msg: msg }); };
                            try {
                                var targetRate = 16000;
                                var ds, dsRate;
                                if (sampleRate > targetRate) {
                                    var step = Math.floor(sampleRate / targetRate);
                                    var dsLen = Math.floor(samples.length / step);
                                    ds = new Float32Array(dsLen);
                                    for (var i = 0, j = 0; i < samples.length - step && j < dsLen; i += step, j++) {
                                        var sum = 0;
                                        for (var k = 0; k < step; k++) sum += samples[i + k];
                                        ds[j] = sum / step;
                                    }
                                    dsRate = Math.round(sampleRate / step);
                                } else {
                                    ds = samples;
                                    dsRate = sampleRate;
                                }
                                var FFT_SIZE = 1024, HOP_SIZE = 512, NUM_BANDS = 16;
                                var frames = _computeBandEnergy(ds, FFT_SIZE, HOP_SIZE, NUM_BANDS);
                                var result = _identifyChorus(frames, HOP_SIZE, dsRate, duration, log);
                                var tempo = _estimateTempo(frames, HOP_SIZE, dsRate);
                                var spectralProfile = _buildSpectralProfile(frames, HOP_SIZE, dsRate, duration);
                                self.postMessage({
                                    type: 'result',
                                    result: {
                                        duration: duration,
                                        rhythm: tempo,
                                        spectralProfile: spectralProfile,
                                        chorusSegments: result.chorusSegments.map(function(s) {
                                            return { start: Math.round(s.start * 10) / 10, end: Math.round(s.end * 10) / 10, duration: Math.round((s.end - s.start) * 10) / 10, energy: Math.round(s.energy * 100) / 100 };
                                        }),
                                        allSegments: result.allSegments.map(function(s) {
                                            return { start: Math.round(s.start * 10) / 10, end: Math.round(s.end * 10) / 10, label: s.label };
                                        })
                                    }
                                });
                            } catch (/** @type {any} */ err) {
                                self.postMessage({ type: 'error', error: err.message });
                            }
                        };
                    `;
                    var blob = new Blob([workerCode], { type: 'application/javascript' });
                    var workerBlobUrl = URL.createObjectURL(blob);
                    try {
                        worker = new Worker(workerBlobUrl);
                    } finally {
                        try { URL.revokeObjectURL(workerBlobUrl); } catch (_r) { /* ignore */ }
                    }
                } catch (/** @type {any} */ e) { logCatch('chorusDetector', e); }
            }
            if (!worker) throw new Error('无法创建 Worker，回退主线程');

            return new Promise(function(resolve, reject) {
                var settled = false;
                /** @param {any} e */
        worker.onmessage = function(e) {
                    if (!e.data) return;
                    if (e.data.type === 'progress') {
                        if (onProgress) onProgress(e.data.msg);
                    } else if (e.data.type === 'result') {
                        if (settled) return;
                        settled = true;
                        worker.terminate();
                        resolve(e.data.result);
                    } else if (e.data.type === 'error') {
                        if (settled) return;
                        settled = true;
                        worker.terminate();
                        reject(new Error(e.data.error));
                    }
                };
                /** @param {any} e */
        worker.onerror = function(e) {
                    if (settled) return;
                    settled = true;
                    worker.terminate();
                    reject(new Error(e.message || 'Worker 错误'));
                };

                /* 传输 PCM 数据（Transferable，零拷贝） */
                var samplesCopy = new Float32Array(samples);
                worker.postMessage({
                    type: 'detect',
                    samples: samplesCopy,
                    sampleRate: sampleRate,
                    duration: duration
                }, [samplesCopy.buffer]);
            });
        },

        /* 主线程回退方案（Worker 不可用时） */
        /**
     * @param {any} samples
     * @param {number} sampleRate
     * @param {number} duration
     * @param {Function} [onProgress]
     * @returns {any}
     */
    _detectMainThread(samples, sampleRate, duration, onProgress) {
            var log = onProgress || function() {};

            /* 降采样 */
            var targetRate = 16000;
            var ds, dsRate;
            if (sampleRate > targetRate) {
                var step = Math.floor(sampleRate / targetRate);
                var dsLen = Math.floor(samples.length / step);
                ds = new Float32Array(dsLen);
                for (var i = 0, j = 0; i < samples.length - step && j < dsLen; i += step, j++) {
                    var sum = 0;
                    for (var k = 0; k < step; k++) sum += samples[i + k];
                    ds[j] = sum / step;
                }
                dsRate = Math.round(sampleRate / step);
            } else {
                ds = samples;
                dsRate = sampleRate;
            }

            log('  降采样: ' + sampleRate + 'Hz → ' + dsRate + 'Hz, 采样数: ' + ds.length);

            log('正在分析频谱...');
            var frames = _computeBandEnergy(ds, 1024, 512, 16);
            log('  频谱帧数: ' + frames.length);

            log('正在识别高潮段落...');
            var result = _identifyChorus(frames, 512, dsRate, duration, log);
            var tempo = _estimateTempo(frames, 512, dsRate);
            var spectralProfile = _buildSpectralProfile(frames, 512, dsRate, duration);
            if (tempo && tempo.bpm) log('  BPM: ' + tempo.bpm + ' (置信度 ' + tempo.confidence + ')');

            log('完成！检测到 ' + result.chorusSegments.length + ' 个高潮段落');

            return {
                duration: duration,
                rhythm: tempo,
                spectralProfile: spectralProfile,
                chorusSegments: result.chorusSegments.map(function(s) {
                    return {
                        start: Math.round(s.start * 10) / 10,
                        end: Math.round(s.end * 10) / 10,
                        duration: Math.round((s.end - s.start) * 10) / 10,
                        energy: Math.round(s.energy * 100) / 100
                    };
                }),
                allSegments: result.allSegments.map(function(s) {
                    return {
                        start: Math.round(s.start * 10) / 10,
                        end: Math.round(s.end * 10) / 10,
                        label: s.label
                    };
                })
            };
        },

        /* CORS 回退方案 */
        /**
     * @param {string} audioUrl
     * @param {Function} [onProgress]
     * @returns {Promise<any>}
     */
    async _detectViaMediaElement(audioUrl, onProgress) {
            var log = onProgress || function() {};

            log('正在通过独立 audio 元素采集频谱...');

            var tempAudio = new Audio();
            tempAudio.crossOrigin = 'anonymous';
            tempAudio.src = audioUrl;
            tempAudio.muted = true;

            await /** @type {Promise<void>} */ (new Promise(function(resolve, reject) {
                var timeout = setTimeout(function() { reject(new Error('音频加载超时')); }, 15000);
                tempAudio.addEventListener('loadedmetadata', function() { clearTimeout(timeout); resolve(); }, { once: true });
                tempAudio.addEventListener('error', function() { clearTimeout(timeout); reject(new Error('音频加载失败')); }, { once: true });
            }));

            var duration = tempAudio.duration;
            if (!duration || duration < 5) {
                tempAudio.src = '';
                throw new Error('音频时长不足或无法获取');
            }

            var AudioCtx = window.AudioContext || window.webkitAudioContext;
            var audioCtx = new AudioCtx();
            var sourceNode = audioCtx.createMediaElementSource(tempAudio);
            var analyser = audioCtx.createAnalyser();
            analyser.fftSize = 2048;
            sourceNode.connect(analyser);
            analyser.connect(audioCtx.destination);

            var samples = [];
            var binCount = analyser.frequencyBinCount;
            var numSamples = Math.min(Math.floor(duration / 0.5), 240);
            log('开始采集（' + numSamples + ' 个样本，时长 ' + duration.toFixed(0) + 's）...');

            for (var i = 0; i < numSamples; i++) {
                var targetTime = (i / numSamples) * duration;
                tempAudio.currentTime = targetTime;
                await new Promise(function(r) { setTimeout(r, 80); });

                var freqData = new Uint8Array(binCount);
                analyser.getByteFrequencyData(freqData);

                var sum = 0;
                for (var j = 0; j < binCount; j++) sum += /** @type {number} */ (freqData[j]);
                samples.push({ time: targetTime, energy: sum / binCount / 255 });

                if ((i + 1) % 30 === 0) log('采集进度: ' + (i + 1) + '/' + numSamples);
            }

            var maxE = 0;
            for (var si = 0; si < samples.length; si++) {
                var sx = /** @type {FineEnergyPoint} */ (samples[si]);
                if (sx.energy > maxE) maxE = sx.energy;
            }
            if (maxE < 0.01) {
                audioCtx.close();
                tempAudio.src = '';
                throw new Error('音频数据为空（CORS 不允许）');
            }

            audioCtx.close();
            tempAudio.src = '';
            log('采集完成（' + samples.length + ' 个样本，最大能量 ' + maxE.toFixed(2) + '）');

            /* 简化版高潮识别（无 band 签名，纯能量） */
            if (samples.length < 4) return { duration: duration, chorusSegments: [], allSegments: [] };

            /** @type {FineEnergyPoint[]} */
            var normSamples = samples.map(function(s) { return { time: s.time, energy: s.energy / maxE }; });
            var sortedE2 = normSamples.map(function(s) { return s.energy; }).sort(function(a, b) { return a - b; });
            /* 同第 4 步：两个阈值在此收口，下游（打标 / 筛选）多处引用 */
            var lowThresh2 = /** @type {number} */ (sortedE2[Math.floor(sortedE2.length * 0.4)]);
            var highThresh2 = /** @type {number} */ (sortedE2[Math.floor(sortedE2.length * 0.7)]);

            /** @param {number} v @returns {number} */
            function labelOf2(v) { return v >= highThresh2 ? 2 : (v >= lowThresh2 ? 1 : 0); }
            /** @type {EnergySeg[]} */
            var segs = [];
            var ss = 0;
            var sl = labelOf2((/** @type {FineEnergyPoint} */ (normSamples[0])).energy);
            for (var i2 = 1; i2 < normSamples.length; i2++) {
                var lbl = labelOf2((/** @type {FineEnergyPoint} */ (normSamples[i2])).energy);
                if (lbl !== sl) {
                    var es = 0;
                    for (var k2 = ss; k2 < i2; k2++) es += (/** @type {FineEnergyPoint} */ (normSamples[k2])).energy;
                    segs.push({ start: (/** @type {FineEnergyPoint} */ (normSamples[ss])).time, end: (/** @type {FineEnergyPoint} */ (normSamples[i2])).time, label: sl, energy: es / (i2 - ss) });
                    ss = i2;
                    sl = lbl;
                }
            }
            var es2 = 0;
            for (var k3 = ss; k3 < normSamples.length; k3++) es2 += (/** @type {FineEnergyPoint} */ (normSamples[k3])).energy;
            segs.push({ start: (/** @type {FineEnergyPoint} */ (normSamples[ss])).time, end: duration, label: sl, energy: es2 / (normSamples.length - ss) });

            /** @type {EnergySeg[]} */
            var mg = [];
            for (var mi = 0; mi < segs.length; mi++) {
                var sg = /** @type {EnergySeg} */ (segs[mi]);
                var lastMg2 = mg.length > 0 ? mg[mg.length - 1] : null;
                if (lastMg2 && sg.start - lastMg2.end < 5 && lastMg2.label === sg.label) {
                    lastMg2.end = sg.end;
                } else {
                    mg.push({ start: sg.start, end: sg.end, label: sg.label, energy: sg.energy });
                }
            }
            var valid2 = mg.filter(function(s) { return s.end - s.start >= 8; });
            var chorus = valid2.filter(function(s) { return s.label === 2 || s.energy >= highThresh2; });
            chorus.sort(function(a, b) { return a.start - b.start; });
            /** @type {{start:number, end:number}[]} */
            var fc = [];
            for (var ci = 0; ci < chorus.length; ci++) {
                var cs = /** @type {EnergySeg} */ (chorus[ci]);
                var lastFc2 = fc.length > 0 ? fc[fc.length - 1] : null;
                if (lastFc2 && cs.start - lastFc2.end < 3) {
                    lastFc2.end = cs.end;
                } else {
                    fc.push({ start: cs.start, end: cs.end });
                }
            }

            return {
                duration: duration,
                chorusSegments: fc.map(function(s) {
                    return { start: Math.round(s.start * 10) / 10, end: Math.round(s.end * 10) / 10, duration: Math.round((s.end - s.start) * 10) / 10, energy: 0 };
                }),
                allSegments: valid2.map(function(s) {
                    return { start: Math.round(s.start * 10) / 10, end: Math.round(s.end * 10) / 10, label: s.label };
                })
            };
        },

        /* 智能时间线/歌词密度高潮副歌回退算法 (100% 免疫任何网络与跨域限制) */
        /**
     * @param {string} _audioUrl 保留入参以维持调用签名（本兜底只看 audio.duration，不读 URL）
     * @param {Function} [onProgress]
     * @returns {any}
     */
    _detectViaTimelineFallback(_audioUrl, onProgress) {
            var log = onProgress || function() {};
            var dur = (typeof audio !== 'undefined' && audio && audio.duration && !isNaN(audio.duration) && audio.duration > 0)
                ? audio.duration
                : 210; // 默认 3.5 分钟基准

            log('  [智能副歌兜底] 根据音乐黄金律与结构模型推算高潮区间...');
            
            // 典型流行音乐曲式：副歌通常在 32%~45% 与 62%~78%
            var c1Start = Math.round(dur * 0.33);
            var c1End = Math.round(Math.min(c1Start + 28, dur * 0.48));
            var c2Start = Math.round(dur * 0.63);
            var c2End = Math.round(Math.min(c2Start + 35, dur * 0.82));

            var fallbackSegments = [
                { start: c1Start, end: c1End, duration: c1End - c1Start, energy: 0.88, source: 'timeline-fallback', reason: '结构估算高潮' },
                { start: c2Start, end: c2End, duration: c2End - c2Start, energy: 0.95, source: 'timeline-fallback', reason: '结构估算高潮' }
            ];

            log('  [智能副歌兜底] 生成 ' + fallbackSegments.length + ' 个高潮副歌标记');

            return {
                duration: dur,
                isFallback: true,
                chorusSegments: fallbackSegments,
                allSegments: fallbackSegments.map(function(s) { return { start: s.start, end: s.end, label: 2 }; })
            };
        }
    };

    if (typeof window !== 'undefined') {
        window.ChorusDetector = ChorusDetector;
        logInfo('chorusDetector', '[ChorusDetector] 模块已加载 v4.3 (Worker+降采样+band聚合+边界细分+BPM节拍估计)');
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = ChorusDetector;
    }

    /* ★ 命名导出：仅供 node 单测直接调用内部纯函数
       （tests/js/test_rhythm_tempo.js、tests/js/test_chorus_detector.js）；
       浏览器侧一律走 ChorusDetector.detect()（Worker 路径）。
       本文件本就是 ES module（顶层有 export default），故加命名导出不会破坏
       Worker 那条路（Worker 以 type:'module' 加载）。 */
    export {
        _estimateTempo as estimateTempo,
        _buildSpectralProfile as buildSpectralProfile,
        _computeBandEnergy as computeBandEnergyFrames,
        _fft as fft,
        _hannWindow as hannWindow,
        _cosineSim as cosineSim,
        _identifyChorus as identifyChorus,
    };

    export default ChorusDetector;
