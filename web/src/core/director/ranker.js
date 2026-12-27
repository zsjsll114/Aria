/* ============================================================
 * core/director/ranker.js — 动态模式目录 + 零 Token 本地打分器
 *
 * 衍生自 MIT 许可的 all-mode-director (Copyright (c) 2026 pomepii / wittyfunn)
 * 合并 23 种内置画像、AI 自动识别的第三方模组画像与中性骨架，按五维轴距离、
 * 标签契合/规避、意象关键词、能量区间与口味偏置为全部候选排序。
 * ============================================================ */
import { PROFILES, TAGS, buildNeutralProfile } from './profiles.js';

const AXIS_WEIGHTS = { motion: 1.2, density: 0.6, warmth: 0.6, space: 0.8, story: 0.4 };
const TAG_FIT = 0.06;
const TAG_AVOID = 0.1;
const TAG_CAP = 0.18;
const KEYWORD_HIT = 0.06;
const KEYWORD_CAP = 0.12;
const DECISIVE_GAP = 0.08;
const DECISIVE_CONFIDENCE = 0.7;

const clamp01 = (v) => Math.min(1, Math.max(0, Number(v) || 0));

/**
 * 清洗 AI 生成的模式画像，保证五维轴/能量区间/标签均合法
 * @param {any} raw
 * @param {string} fallbackLabel
 */
export function normalizeProfile(raw, fallbackLabel = '') {
    if (!raw || typeof raw !== 'object') return null;
    const tagSet = new Set(TAGS);
    const axes = { motion: 0.5, density: 0.5, warmth: 0.5, space: 0.5, story: 0.5 };
    for (const k of Object.keys(axes)) {
        if (raw.axes && Number.isFinite(Number(raw.axes[k]))) axes[k] = Math.round(clamp01(raw.axes[k]) * 100) / 100;
    }
    const lo = Number.isFinite(Number(raw.energy?.[0])) ? clamp01(raw.energy[0]) : 0.15;
    const hiRaw = Number.isFinite(Number(raw.energy?.[1])) ? clamp01(raw.energy[1]) : 0.85;
    const energy = /** @type {[number, number]} */ ([Math.min(lo, hiRaw), Math.max(lo, hiRaw)]);
    const cleanTags = (arr) => (Array.isArray(arr) ? arr.filter((t) => tagSet.has(t)).slice(0, 4) : []);
    const keywords = Array.isArray(raw.keywords)
        ? raw.keywords.map((w) => String(w || '').trim()).filter((w) => w && w.length <= 12).slice(0, 6)
        : [];
    const host = String(raw.host || '').trim().slice(0, 120);
    if (!host) return null;
    return {
        name: String(raw.name || fallbackLabel || raw.id || '').trim().slice(0, 32),
        host,
        axes,
        energy,
        fit: cleanTags(raw.fit),
        avoid: cleanTags(raw.avoid),
        keywords,
        knobs: {},
    };
}

/**
 * 动态模式目录（内置 23 种 + 存储中的 AI 学习画像 + 中性兜底）
 * @param {{ getModeProfile: (id: string) => any, getModeLabel?: (id: string) => string }} deps
 */
export function createModeCatalog(deps) {
    const profileOf = (id) => {
        if (PROFILES[id]) return PROFILES[id];
        const learned = deps?.getModeProfile?.(id);
        if (learned) return learned;
        const label = deps?.getModeLabel?.(id) || id;
        return buildNeutralProfile(id, label);
    };

    const isKnownProfile = (id) => Boolean(PROFILES[id] || deps?.getModeProfile?.(id));
    const isModMode = (id) => !PROFILES[id];
    const labelOf = (id) => profileOf(id).name || deps?.getModeLabel?.(id) || id;

    return { profileOf, isKnownProfile, isModMode, labelOf };
}

function axisCloseness(visual, axes) {
    let total = 0;
    let weights = 0;
    for (const [axis, weight] of Object.entries(AXIS_WEIGHTS)) {
        if (visual?.[axis] === undefined || visual?.[axis] === null) continue;
        total += weight * Math.abs(clamp01(visual[axis]) - clamp01(axes[axis]));
        weights += weight;
    }
    return weights > 0 ? 1 - total / weights : 0.5;
}

function energyFit(energy, range) {
    if (energy === undefined || energy === null || !Array.isArray(range)) return 0;
    const val = clamp01(energy);
    const low = clamp01(range[0]);
    const high = clamp01(range[1]);
    if (val >= low && val <= high) return 0.04;
    return -0.4 * (val < low ? low - val : val - high);
}

function imageryText(brief) {
    return [
        ...(Array.isArray(brief?.imagery) ? brief.imagery : []),
        brief?.summary || '',
        brief?.arc || '',
    ].join(' ');
}

/**
 * 本地打分排序
 * @param {any} brief
 * @param {string[]} modeIds
 * @param {{ profileOf: (id: string) => any }} catalog
 * @param {Record<string, number>} [bias]
 */
export function rankModes(brief, modeIds, catalog, bias = {}) {
    const tags = new Set(Array.isArray(brief?.tags) ? brief.tags : []);
    const text = imageryText(brief);
    /** @type {Array<{ id: string, score: number, why: string }>} */
    const ranked = [];
    /** @type {string[]} */
    const unprofiled = [];

    for (const id of modeIds) {
        const profile = catalog.profileOf(id);
        if (!profile) {
            unprofiled.push(id);
            continue;
        }
        const closeness = axisCloseness(brief?.visual, profile.axes);
        const fitHits = (profile.fit || []).filter((t) => tags.has(t));
        const avoidHits = (profile.avoid || []).filter((t) => tags.has(t));
        const tagScore = Math.max(-TAG_CAP, Math.min(TAG_CAP, fitHits.length * TAG_FIT - avoidHits.length * TAG_AVOID));
        const keywordHits = (profile.keywords || []).filter((w) => w && text.includes(w));
        const keywordScore = Math.min(KEYWORD_CAP, keywordHits.length * KEYWORD_HIT);
        const eScore = energyFit(brief?.energy?.overall, profile.energy);
        const taste = Number(bias?.[id]) || 0;
        const score = Math.round((closeness + tagScore + keywordScore + eScore - (profile.penalty || 0) + taste) * 1000) / 1000;
        const reasons = [];
        if (fitHits.length) reasons.push(`契合:${fitHits.join('/')}`);
        if (keywordHits.length) reasons.push(`意象:${keywordHits.join('/')}`);
        if (avoidHits.length) reasons.push(`避讳:${avoidHits.join('/')}`);
        if (Math.abs(taste) >= 0.01) reasons.push(`口味:${taste > 0 ? '+' : ''}${taste.toFixed(2)}`);
        ranked.push({ id, score, why: reasons.join(' · ') || '五维匹配' });
    }

    ranked.sort((a, b) => b.score - a.score);
    const gap = ranked.length >= 2 ? ranked[0].score - ranked[1].score : 0;
    const decisive = ranked.length >= 2 && gap >= DECISIVE_GAP && (Number(brief?.confidence) || 0) >= DECISIVE_CONFIDENCE;
    return { ranked, unprofiled, decisive };
}
