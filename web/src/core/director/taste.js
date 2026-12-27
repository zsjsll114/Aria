/* ============================================================
 * core/director/taste.js — 用户口味反馈学习（纯函数）
 *
 * 衍生自 MIT 许可的 all-mode-director (Copyright (c) 2026 pomepii / wittyfunn)
 * 根据用户手动改模式（停留≥8s）、点赞/点踩和重选记录，计算相似歌曲的排序偏置。
 * ============================================================ */

export const TASTE_VERSION = 1;
export const TASTE_MAX = 30;

const WEIGHTS = { switch: 1, down: 1, up: 0.5, redo: 0.4 };
const BIAS_PER_POINT = 0.05;
const BIAS_FLOOR = 0.3;
const BIAS_MIN = -0.15;
const BIAS_MAX = 0.12;
const SUMMARY_MIN = 1.5;
const EXAMPLE_MIN_SIM = 0.5;
const AXES = ['motion', 'density', 'warmth', 'space', 'story'];

const clamp01 = (v) => Math.min(1, Math.max(0, Number(v) || 0));

export function emptyTaste() {
    return { v: TASTE_VERSION, items: [] };
}

/** @param {any} stored */
export function normalizeTaste(stored) {
    return stored && stored.v === TASTE_VERSION && Array.isArray(stored.items) ? stored : emptyTaste();
}

/** 浓缩简报特征供相似度计算 */
export function briefPrint(brief) {
    return {
        s: String(brief?.summary || '').slice(0, 24),
        g: Array.isArray(brief?.tags) ? brief.tags.slice(0, 4) : [],
        v: AXES.map((axis) => Math.round(clamp01(brief?.visual?.[axis] ?? 0.5) * 100) / 100),
        e: Math.round(clamp01(brief?.energy?.overall ?? 0.5) * 100) / 100,
    };
}

/** 0..1 歌曲气质相似度（五维轴 + 能量 + 标签 Jaccard） */
export function similarity(a, b) {
    if (!a?.v || !b?.v) return 0;
    let sum = 0;
    for (let i = 0; i < AXES.length; i += 1) sum += (a.v[i] - b.v[i]) ** 2;
    sum += (a.e - b.e) ** 2;
    const distance = Math.sqrt(sum / (AXES.length + 1));
    const tagsA = new Set(a.g || []);
    const tagsB = new Set(b.g || []);
    const union = new Set([...tagsA, ...tagsB]).size;
    const shared = [...tagsA].filter((t) => tagsB.has(t)).length;
    const jaccard = union > 0 ? shared / union : 0;
    return Math.max(0, Math.min(1, (1 - distance * 2.5) * 0.7 + jaccard * 0.3));
}

/** 每首歌只保留最新一条反馈，总数上限 TASTE_MAX */
export function addFeedback(taste, item) {
    const items = normalizeTaste(taste).items.filter((old) => old.k !== item.k);
    items.push({ ...item, at: item.at ?? Date.now() });
    return { v: TASTE_VERSION, items: items.slice(-TASTE_MAX) };
}

function credits(item) {
    const weight = WEIGHTS[item.kind] ?? 0;
    /** @type {Array<[string, number]>} */
    const out = [];
    if (item.to) out.push([item.to, weight]);
    if (item.from && item.from !== item.to) out.push([item.from, -weight]);
    return out;
}

export function modeScores(taste) {
    /** @type {Record<string, number>} */
    const scores = {};
    for (const item of normalizeTaste(taste).items) {
        for (const [mode, val] of credits(item)) scores[mode] = (scores[mode] ?? 0) + val;
    }
    return scores;
}

/** 计算给定歌曲简报的排序偏置（夹取在 [-0.15, +0.12]） */
export function tasteBias(taste, print) {
    /** @type {Record<string, number>} */
    const bias = {};
    for (const item of normalizeTaste(taste).items) {
        const reach = BIAS_FLOOR + (1 - BIAS_FLOOR) * similarity(item, print);
        for (const [mode, val] of credits(item)) {
            bias[mode] = (bias[mode] ?? 0) + val * reach * BIAS_PER_POINT;
        }
    }
    for (const mode of Object.keys(bias)) {
        bias[mode] = Math.round(Math.min(BIAS_MAX, Math.max(BIAS_MIN, bias[mode])) * 1000) / 1000;
    }
    return bias;
}

export function similarExamples(taste, print, exceptKey, count = 4) {
    return normalizeTaste(taste).items
        .filter((item) => item.k !== exceptKey)
        .map((item) => ({ item, sim: similarity(item, print) }))
        .filter(({ sim }) => sim >= EXAMPLE_MIN_SIM)
        .sort((a, b) => b.sim - a.sim)
        .slice(0, count)
        .map(({ item }) => item);
}

export function tasteSummary(taste) {
    const scores = Object.entries(modeScores(taste));
    return {
        liked: scores.filter(([, v]) => v >= SUMMARY_MIN).sort((a, b) => b[1] - a[1]).map(([mode, value]) => ({ mode, value: Math.round(value * 10) / 10 })),
        disliked: scores.filter(([, v]) => v <= -SUMMARY_MIN).sort((a, b) => a[1] - b[1]).map(([mode, value]) => ({ mode, value: Math.round(value * 10) / 10 })),
    };
}

export function describeItem(item, nameOf = (mode) => mode) {
    const song = item.t ? `《${item.t}》` : '一首歌';
    const about = [item.s, (item.g || []).join('、')].filter(Boolean).join('，');
    const head = about ? `${song}（${about}）` : song;
    if (item.kind === 'switch') {
        return item.from ? `${head}：AI 选了 ${nameOf(item.from)}，用户改成 ${nameOf(item.to)}` : `${head}：用户自己选了 ${nameOf(item.to)}`;
    }
    if (item.kind === 'up') return `${head}：用户认可 ${nameOf(item.to)}`;
    if (item.kind === 'down') return `${head}：用户否掉了 ${nameOf(item.from)}`;
    return `${head}：用户对 ${nameOf(item.from)} 不太满意，要求重选`;
}
