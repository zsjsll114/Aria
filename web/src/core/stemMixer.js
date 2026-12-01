/* ============================================================
 * core/stemMixer.js — 零相位漂移多音轨实时混音 + 3D HRTF 空间乐器舞台引擎
 *
 * 设计要点：
 *  1. 复用 core/equalizer.js 的同一个 AudioContext 与 eqMixBus，
 *     因此 10 段均衡器、空间音频、虚拟声场、响度压缩与频谱视觉器全部无缝衔接；
 *  2. 信号链：BufferSource -> GainNode -> AnalyserNode (单轨实时能量) -> PannerNode (HRTF 3D 定位) -> eqMixBus；
 *  3. 支持 ±6 半音实时移调（detune）、5 套 3D 空间乐器舞台预设、实时单轨拖拽摆位与 8D 环绕巡游；
 *  4. 切歌或停用时立即释放解码后的 AudioBuffer 与全部音频节点，防止多轨 PCM 占用内存。
 * ============================================================ */
import { state } from '../infrastructure/state.js';
import { ensureDeckSource, getEqAudioContext, initEqAudioGraph } from './equalizer.js';
import { getActiveAudio, registerAudioListener } from './dualDeck.js';
import { logCatch, logInfo } from '../services/log.js';

const TAG = 'stemMixer';

export const STEM_META = {
    vocals: { label: '人声', short: '人', color: '#ff5c8a' },
    drums: { label: '鼓组', short: '鼓', color: '#f59e0b' },
    bass: { label: '贝斯', short: '贝', color: '#8b5cf6' },
    guitar: { label: '吉他', short: '吉', color: '#10b981' },
    piano: { label: '钢琴', short: '钢', color: '#38bdf8' },
    strings: { label: '弦乐', short: '弦', color: '#ec4899' },
    instrumental: { label: '伴奏', short: '伴', color: '#60a5fa' },
    other: { label: '其他', short: '他', color: '#94a3b8' },
};

export const STEM_PRESETS = {
    original: { label: '原曲均衡', gains: {} },
    karaoke: { label: '卡拉OK消原唱', gains: { vocals: 0 } },
    guideSing: { label: '轻导唱练歌', gains: { vocals: 0.22 } },
    acapella: { label: '纯人声清唱', solo: 'vocals' },
    drumsBoost: { label: '强鼓组律动', gains: { drums: 1.55, bass: 1.25 } },
    guitarStrings: { label: '突出吉他与弦乐', gains: { guitar: 1.5, strings: 1.5, piano: 1.2, drums: 0.7 } },
    instrumentalFocus: { label: '纯伴奏专注', gains: { vocals: 0.12, drums: 0.85, piano: 1.2, strings: 1.25 } },
};

/* 3D 空间乐器舞台坐标预设（右手坐标系：x 左右，y 上下，-z 正前方，+z 脑后） */
export const SPATIAL_STAGE_PRESETS = {
    live: {
        label: 'Live 现场舞台',
        orbit: false,
        positions: {
            vocals: { x: 0.0, y: 0.2, z: -1.4 },
            drums: { x: 0.0, y: -0.1, z: -3.1 },
            bass: { x: -1.2, y: -0.3, z: -2.6 },
            guitar: { x: -2.4, y: 0.15, z: -1.7 },
            piano: { x: 2.3, y: 0.15, z: -1.7 },
            strings: { x: 2.8, y: 0.65, z: -0.6 },
            instrumental: { x: 0.0, y: 0.0, z: -2.2 },
            other: { x: -2.6, y: 0.55, z: -0.5 },
        },
    },
    surround: {
        label: '360° 乐队包围',
        orbit: false,
        positions: {
            vocals: { x: 0.0, y: 0.15, z: -1.8 },
            drums: { x: 0.0, y: -0.1, z: 2.3 },
            bass: { x: -2.2, y: -0.25, z: 1.4 },
            guitar: { x: -2.6, y: 0.2, z: -0.9 },
            piano: { x: 2.6, y: 0.2, z: -0.9 },
            strings: { x: 2.2, y: 0.6, z: 1.5 },
            instrumental: { x: 0.0, y: 0.2, z: 1.8 },
            other: { x: -1.5, y: 0.7, z: 2.0 },
        },
    },
    studio: {
        label: '私享录音棚',
        orbit: false,
        positions: {
            vocals: { x: 0.0, y: 0.05, z: -0.85 },
            drums: { x: 0.0, y: 0.0, z: -2.0 },
            bass: { x: -0.8, y: -0.2, z: -1.8 },
            guitar: { x: -1.65, y: 0.1, z: -1.2 },
            piano: { x: 1.65, y: 0.1, z: -1.2 },
            strings: { x: 1.9, y: 0.4, z: -1.6 },
            instrumental: { x: 0.0, y: 0.0, z: -1.5 },
            other: { x: -1.8, y: 0.35, z: -1.5 },
        },
    },
    orbit8d: {
        label: '8D 环绕巡游',
        orbit: true,
        positions: {
            vocals: { x: 0.0, y: 0.2, z: -1.5 },
            drums: { x: 0.0, y: 0.0, z: 2.4 },
            bass: { x: -2.2, y: -0.2, z: 1.2 },
            guitar: { x: -2.5, y: 0.3, z: -1.0 },
            piano: { x: 2.5, y: 0.3, z: -1.0 },
            strings: { x: 2.2, y: 0.6, z: 1.3 },
            instrumental: { x: 2.2, y: 0.2, z: 0.0 },
            other: { x: -1.6, y: 0.6, z: 1.9 },
        },
    },
    center: {
        label: '原曲居中',
        orbit: false,
        positions: {
            vocals: { x: 0, y: 0, z: 0 },
            drums: { x: 0, y: 0, z: 0 },
            bass: { x: 0, y: 0, z: 0 },
            guitar: { x: 0, y: 0, z: 0 },
            piano: { x: 0, y: 0, z: 0 },
            strings: { x: 0, y: 0, z: 0 },
            instrumental: { x: 0, y: 0, z: 0 },
            other: { x: 0, y: 0, z: 0 },
        },
    },
};

/** @type {Map<string, AudioBuffer>} */
const _buffers = new Map();
/** @type {Map<string, AudioBufferSourceNode>} */
const _sources = new Map();
/** @type {Map<string, GainNode>} */
const _gains = new Map();
/** @type {Map<string, AnalyserNode>} */
const _analysers = new Map();
/** @type {Map<string, PannerNode>} */
const _panners = new Map();
/** @type {Record<string, string>} */
let _stemUrls = {};
/** @type {Record<string, number>} */
let _volMap = {};
/** @type {Record<string, {x:number,y:number,z:number}>} */
let _posMap = {};
/** @type {Set<string>} */
const _muted = new Set();
/** @type {string|null} */
let _solo = null;
let _active = false;
let _spatialEnabled = false;
let _spatialPreset = 'live';
let _orbitEnabled = false;
let _orbitAngle = 0;
let _orbitTimer = 0;
let _detuneSemitones = 0;
let _trackKey = '';
/** @type {string[]} */
let _stemKeys = [];
let _anchorCtxTime = 0;
let _anchorOffsetSec = 0;
let _driftTimer = 0;
let _listenersBound = false;
/** @type {Uint8Array<ArrayBuffer>|null} */
let _energyTmp = null;
/** @type {Set<() => void>} */
const _subscribers = new Set();

function _notify() {
    for (const fn of _subscribers) {
        try { fn(); } catch (e) { logCatch(TAG, e); }
    }
}

/** @param {() => void} fn */
export function subscribeStemMixer(fn) {
    if (typeof fn === 'function') _subscribers.add(fn);
    return () => _subscribers.delete(fn);
}

/**
 * @param {string} stem
 * @param {string} [presetKey]
 */
function _defaultPosFor(stem, presetKey = _spatialPreset) {
    const preset = /** @type {Record<string, any>} */ (SPATIAL_STAGE_PRESETS)[presetKey] || SPATIAL_STAGE_PRESETS.live;
    const p = preset.positions[stem];
    return p ? { x: p.x, y: p.y, z: p.z } : { x: 0, y: 0, z: -1.8 };
}

export function getStemMixerState() {
    /** @type {Record<string, {x:number,y:number,z:number}>} */
    const positions = {};
    for (const k of _stemKeys) {
        positions[k] = Object.assign({}, _posMap[k] || _defaultPosFor(k));
    }
    return {
        active: _active,
        trackKey: _trackKey,
        stems: _stemKeys.slice(),
        stemUrls: Object.assign({}, _stemUrls),
        volumes: Object.assign({}, _volMap),
        positions,
        muted: Array.from(_muted),
        solo: _solo,
        spatialEnabled: _spatialEnabled,
        spatialPreset: _spatialPreset,
        orbitEnabled: _orbitEnabled,
        detuneSemitones: _detuneSemitones,
    };
}

export function getStemUrls() {
    return Object.assign({}, _stemUrls);
}

/** 采样每条激活音轨的实时瞬时能量 0..1（供 3D 空间乐器舞台呼吸光环使用） */
export function getStemEnergies() {
    /** @type {Record<string, number>} */
    const out = {};
    if (!_active || !_analysers.size) return out;
    if (!_energyTmp) _energyTmp = new Uint8Array(32);
    for (const [stem, an] of _analysers.entries()) {
        try {
            if (_energyTmp.length !== an.frequencyBinCount) {
                _energyTmp = new Uint8Array(an.frequencyBinCount);
            }
            an.getByteTimeDomainData(_energyTmp);
            let sum = 0;
            for (let i = 0; i < _energyTmp.length; i++) {
                const d = ((_energyTmp[i] ?? 128) - 128) / 128;
                sum += d * d;
            }
            const rms = Math.sqrt(sum / _energyTmp.length);
            out[stem] = Math.max(0, Math.min(1, rms * 3.2));
        } catch (_e) {
            out[stem] = 0;
        }
    }
    return out;
}

/** @param {boolean} muted */
function _setMainDeckMuted(muted) {
    const audio = getActiveAudio();
    if (!audio) return;
    const rec = ensureDeckSource(audio);
    const ctx = getEqAudioContext();
    if (rec && rec.gain && ctx) {
        try {
            rec.gain.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.015);
        } catch (e) { logCatch(TAG, e); }
    }
}

/** @param {string} stem */
function _effectiveGain(stem) {
    if (_solo && _solo !== stem) return 0;
    if (_muted.has(stem)) return 0;
    const v = _volMap[stem];
    return (typeof v === 'number' && Number.isFinite(v)) ? Math.max(0, Math.min(2, v)) : 1;
}

function _applyAllGains() {
    const ctx = getEqAudioContext();
    const now = ctx ? ctx.currentTime : 0;
    for (const [stem, gNode] of _gains.entries()) {
        const target = _effectiveGain(stem);
        try {
            if (ctx) gNode.gain.setTargetAtTime(target, now, 0.018);
            else gNode.gain.value = target;
        } catch (e) { logCatch(TAG, e); }
    }
}

/**
 * @param {PannerNode|null|undefined} panner
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {AudioContext|null} ctx
 */
function _setPannerCoord(panner, x, y, z, ctx) {
    if (!panner) return;
    const now = ctx ? ctx.currentTime : 0;
    try {
        if (panner.positionX && typeof panner.positionX.setTargetAtTime === 'function') {
            panner.positionX.setTargetAtTime(x, now, 0.03);
            panner.positionY.setTargetAtTime(y, now, 0.03);
            panner.positionZ.setTargetAtTime(z, now, 0.03);
        } else if (typeof panner.setPosition === 'function') {
            panner.setPosition(x, y, z);
        }
    } catch (e) { logCatch(TAG, e); }
}

function _applyAllPositions() {
    const ctx = getEqAudioContext();
    const cosA = _orbitEnabled ? Math.cos(_orbitAngle) : 1;
    const sinA = _orbitEnabled ? Math.sin(_orbitAngle) : 0;
    for (const [stem, panner] of _panners.entries()) {
        if (!_spatialEnabled) {
            _setPannerCoord(panner, 0, 0, 0, ctx);
            continue;
        }
        const base = _posMap[stem] || _defaultPosFor(stem);
        let x = base.x;
        let y = base.y;
        let z = base.z;
        if (_orbitEnabled) {
            if (stem === 'vocals') {
                /* 8D 模式下人声柔和左右微摆，确保听歌清晰不晕眩 */
                x = Math.sin(_orbitAngle * 0.7) * 0.85;
                z = -1.35 + Math.cos(_orbitAngle * 0.7) * 0.25;
            } else {
                x = base.x * cosA - base.z * sinA;
                z = base.x * sinA + base.z * cosA;
            }
        }
        _setPannerCoord(panner, x, y, z, ctx);
    }
}

/** 供 3D Canvas 读取当前实际渲染坐标（含 8D 巡游旋转后的实时位置） */
export function getRenderedStemPositions() {
    /** @type {Record<string, {x:number,y:number,z:number}>} */
    const out = {};
    const cosA = (_spatialEnabled && _orbitEnabled) ? Math.cos(_orbitAngle) : 1;
    const sinA = (_spatialEnabled && _orbitEnabled) ? Math.sin(_orbitAngle) : 0;
    const keys = _stemKeys.length ? _stemKeys : ['vocals', 'drums', 'bass', 'guitar', 'piano', 'strings'];
    for (const stem of keys) {
        const base = _posMap[stem] || _defaultPosFor(stem);
        if (!_spatialEnabled) {
            out[stem] = { x: base.x, y: base.y, z: base.z };
        } else if (_orbitEnabled) {
            if (stem === 'vocals') {
                out[stem] = {
                    x: Math.sin(_orbitAngle * 0.7) * 0.85,
                    y: base.y,
                    z: -1.35 + Math.cos(_orbitAngle * 0.7) * 0.25,
                };
            } else {
                out[stem] = {
                    x: base.x * cosA - base.z * sinA,
                    y: base.y,
                    z: base.x * sinA + base.z * cosA,
                };
            }
        } else {
            out[stem] = { x: base.x, y: base.y, z: base.z };
        }
    }
    return out;
}

function _syncOrbitTimer() {
    const need = _active && _spatialEnabled && _orbitEnabled;
    if (need && !_orbitTimer) {
        _orbitTimer = setInterval(() => {
            const audio = getActiveAudio();
            if (!audio || audio.paused) return;
            _orbitAngle = (_orbitAngle + 0.032) % (Math.PI * 2);
            _applyAllPositions();
        }, 55);
    } else if (!need && _orbitTimer) {
        clearInterval(_orbitTimer);
        _orbitTimer = 0;
    }
}

/**
 * @param {string} stem
 * @param {AudioContext} ctx
 * @returns {GainNode}
 */
function _ensureStemChain(stem, ctx) {
    const existing = _gains.get(stem);
    if (existing) return existing;
    const gNode = ctx.createGain();
    let tail = /** @type {AudioNode} */ (gNode);
    try {
        const an = ctx.createAnalyser();
        an.fftSize = 64;
        an.smoothingTimeConstant = 0.75;
        tail.connect(an);
        tail = an;
        _analysers.set(stem, an);
    } catch (e) { logCatch(TAG, e); }

    try {
        if (typeof ctx.createPanner === 'function') {
            const pan = ctx.createPanner();
            pan.panningModel = 'HRTF';
            pan.distanceModel = 'inverse';
            pan.refDistance = 1.4;
            pan.maxDistance = 12;
            pan.rolloffFactor = 0.75;
            pan.coneInnerAngle = 360;
            tail.connect(pan);
            tail = pan;
            _panners.set(stem, pan);
        }
    } catch (e) { logCatch(TAG, e); }

    tail.connect(state.eqMixBus);
    _gains.set(stem, gNode);
    return gNode;
}

function _stopSourcesOnly() {
    for (const src of _sources.values()) {
        try { src.stop(); } catch (_e) { /* already stopped */ }
        try { src.disconnect(); } catch (_e) { /* ignore */ }
    }
    _sources.clear();
}

/** @param {number} offsetSec */
function _startSourcesAt(offsetSec) {
    const ctx = getEqAudioContext();
    const audio = getActiveAudio();
    if (!_active || !ctx || !state.eqMixBus || !_buffers.size) return;
    _stopSourcesOnly();
    if (ctx.state === 'suspended') {
        ctx.resume().catch((/** @type {any} */ e) => logCatch(TAG, e));
    }
    const rate = (audio && Number.isFinite(audio.playbackRate) && audio.playbackRate > 0) ? audio.playbackRate : 1;
    const startAt = ctx.currentTime + 0.025;
    const off = Math.max(0, Number(offsetSec) || 0);
    _anchorCtxTime = startAt;
    _anchorOffsetSec = off;

    for (const [stem, buf] of _buffers.entries()) {
        if (off >= buf.duration - 0.02) continue;
        const gNode = _ensureStemChain(stem, ctx);
        gNode.gain.setValueAtTime(_effectiveGain(stem), startAt);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = rate;
        if (src.detune && Number.isFinite(_detuneSemitones)) {
            src.detune.setValueAtTime(_detuneSemitones * 100, startAt);
        }
        src.connect(gNode);
        src.start(startAt, off);
        _sources.set(stem, src);
    }
    _applyAllPositions();
}

function _syncToAudioNow() {
    const audio = getActiveAudio();
    if (!_active || !audio) return;
    if (audio.paused) {
        _stopSourcesOnly();
    } else {
        _startSourcesAt(audio.currentTime || 0);
    }
}

function _ensureAudioHooks() {
    if (_listenersBound) return;
    _listenersBound = true;
    registerAudioListener('play', () => {
        if (!_active) return;
        _setMainDeckMuted(true);
        _syncToAudioNow();
    });
    registerAudioListener('pause', () => {
        if (!_active) return;
        _stopSourcesOnly();
    });
    registerAudioListener('seeked', () => {
        if (!_active) return;
        _syncToAudioNow();
    });
    registerAudioListener('ratechange', () => {
        if (!_active) return;
        const audio = getActiveAudio();
        const rate = (audio && Number.isFinite(audio.playbackRate) && audio.playbackRate > 0) ? audio.playbackRate : 1;
        for (const src of _sources.values()) {
            try { src.playbackRate.value = rate; } catch (_e) { /* ignore */ }
        }
    });
    registerAudioListener('ended', () => {
        if (!_active) return;
        _stopSourcesOnly();
    });
}

function _startDriftWatchdog() {
    if (_driftTimer) clearInterval(_driftTimer);
    _driftTimer = setInterval(() => {
        if (!_active) return;
        const audio = getActiveAudio();
        const ctx = getEqAudioContext();
        if (!audio || audio.paused || !ctx || !_sources.size) return;
        const rate = audio.playbackRate || 1;
        const expected = _anchorOffsetSec + Math.max(0, ctx.currentTime - _anchorCtxTime) * rate;
        const drift = Math.abs((audio.currentTime || 0) - expected);
        if (drift > 0.045) {
            _startSourcesAt(audio.currentTime || 0);
        }
    }, 600);
}

/**
 * 加载并激活多音轨实时混音。
 * @param {string} trackKey
 * @param {Record<string, string>} stemUrlMap  stemKey -> /api/ai-audio/stems/...
 * @param {(loaded: number, total: number) => void} [onDecodeProgress]
 */
export async function activateStemMix(trackKey, stemUrlMap, onDecodeProgress) {
    _ensureAudioHooks();
    const ok = await initEqAudioGraph();
    const ctx = getEqAudioContext();
    if (!ok || !ctx || !state.eqMixBus) {
        throw new Error('无法初始化 Web Audio 音频图（当前音源可能不支持跨域）');
    }

    deactivateStemMix();
    const entries = Object.entries(stemUrlMap || {});
    if (!entries.length) throw new Error('没有可加载的分轨文件');

    let done = 0;
    for (const [stem, url] of entries) {
        const resp = await fetch(url);
        if (!resp.ok) throw new Error(`拉取音轨 ${stem} 失败 (${resp.status})`);
        const ab = await resp.arrayBuffer();
        const decoded = await ctx.decodeAudioData(ab);
        _buffers.set(stem, decoded);
        done++;
        if (typeof onDecodeProgress === 'function') onDecodeProgress(done, entries.length);
    }

    _trackKey = trackKey;
    _stemKeys = entries.map(([k]) => k);
    _stemUrls = Object.assign({}, stemUrlMap);
    _volMap = {};
    _posMap = {};
    for (const k of _stemKeys) {
        _volMap[k] = 1.0;
        _posMap[k] = _defaultPosFor(k, _spatialPreset);
    }
    _muted.clear();
    _solo = null;
    _detuneSemitones = 0;
    _active = true;

    _setMainDeckMuted(true);
    _syncToAudioNow();
    _startDriftWatchdog();
    _syncOrbitTimer();
    logInfo(TAG, `多音轨实时混音已激活：${_stemKeys.join(', ')}`);
    _notify();
}

export function deactivateStemMix() {
    _active = false;
    if (_driftTimer) {
        clearInterval(_driftTimer);
        _driftTimer = 0;
    }
    if (_orbitTimer) {
        clearInterval(_orbitTimer);
        _orbitTimer = 0;
    }
    _stopSourcesOnly();
    for (const g of _gains.values()) {
        try { g.disconnect(); } catch (_e) { /* ignore */ }
    }
    for (const an of _analysers.values()) {
        try { an.disconnect(); } catch (_e) { /* ignore */ }
    }
    for (const p of _panners.values()) {
        try { p.disconnect(); } catch (_e) { /* ignore */ }
    }
    _gains.clear();
    _analysers.clear();
    _panners.clear();
    _buffers.clear();
    _stemKeys = [];
    _stemUrls = {};
    _trackKey = '';
    _muted.clear();
    _solo = null;
    _detuneSemitones = 0;
    _setMainDeckMuted(false);
    _notify();
}

/**
 * @param {string} stem
 * @param {number|string} gainVal
 */
export function setStemVolume(stem, gainVal) {
    const v = Math.max(0, Math.min(2, Number(gainVal)));
    if (!Number.isFinite(v)) return;
    _volMap[stem] = v;
    _applyAllGains();
    _notify();
}

/** @param {string} stem */
export function toggleStemMute(stem) {
    if (_muted.has(stem)) _muted.delete(stem);
    else _muted.add(stem);
    _applyAllGains();
    _notify();
}

/** @param {string} stem */
export function toggleStemSolo(stem) {
    _solo = _solo === stem ? null : stem;
    _applyAllGains();
    _notify();
}

/** @param {string} presetKey */
export function applyStemPreset(presetKey) {
    const p = /** @type {Record<string, any>} */ (STEM_PRESETS)[presetKey];
    if (!p) return;
    _muted.clear();
    _solo = p.solo || null;
    for (const k of _stemKeys) {
        _volMap[k] = (p.gains && p.gains[k] !== undefined) ? p.gains[k] : 1.0;
    }
    _applyAllGains();
    _notify();
}

/** @param {number|string} semis */
export function setStemDetuneSemitones(semis) {
    const clamped = Math.max(-6, Math.min(6, Math.round(Number(semis) || 0)));
    _detuneSemitones = clamped;
    const ctx = getEqAudioContext();
    const now = ctx ? ctx.currentTime : 0;
    for (const src of _sources.values()) {
        try {
            if (src.detune) src.detune.setTargetAtTime(clamped * 100, now, 0.02);
        } catch (e) { logCatch(TAG, e); }
    }
    _notify();
}

/** @param {boolean} on */
export function setSpatialEnabled(on) {
    _spatialEnabled = Boolean(on);
    _applyAllPositions();
    _syncOrbitTimer();
    _notify();
}

/** @param {boolean} on */
export function setSpatialOrbit(on) {
    _orbitEnabled = Boolean(on);
    if (_orbitEnabled && !_spatialEnabled) _spatialEnabled = true;
    _applyAllPositions();
    _syncOrbitTimer();
    _notify();
}

/**
 * @param {string} stem
 * @param {{x?:number,y?:number,z?:number}} coord
 */
export function setStemPosition(stem, coord) {
    if (!coord || typeof coord !== 'object') return;
    const cur = _posMap[stem] || _defaultPosFor(stem);
    _posMap[stem] = {
        x: Math.max(-4.2, Math.min(4.2, (typeof coord.x === 'number' && Number.isFinite(coord.x)) ? coord.x : cur.x)),
        y: Math.max(-2.2, Math.min(2.2, (typeof coord.y === 'number' && Number.isFinite(coord.y)) ? coord.y : cur.y)),
        z: Math.max(-4.2, Math.min(4.2, (typeof coord.z === 'number' && Number.isFinite(coord.z)) ? coord.z : cur.z)),
    };
    if (!_spatialEnabled) _spatialEnabled = true;
    _applyAllPositions();
    _notify();
}

/** @param {string} presetKey */
export function applySpatialPreset(presetKey) {
    const preset = /** @type {Record<string, any>} */ (SPATIAL_STAGE_PRESETS)[presetKey];
    if (!preset) return;
    _spatialPreset = presetKey;
    _orbitEnabled = Boolean(preset.orbit);
    _spatialEnabled = presetKey !== 'center';
    _orbitAngle = 0;
    const keys = _stemKeys.length ? _stemKeys : Object.keys(preset.positions);
    for (const k of keys) {
        _posMap[k] = _defaultPosFor(k, presetKey);
    }
    _applyAllPositions();
    _syncOrbitTimer();
    _notify();
}
