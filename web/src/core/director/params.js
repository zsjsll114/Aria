/* ============================================================
 * core/director/params.js — 基于 APPEARANCE_SECTIONS 的参数白名单与校验
 *
 * 直接从 Aria 唯一 Schema 源（config/appearanceSchema.js）提取每个模式
 * 可安全调节的 core 参数（滑块/开关/分段/下拉），自动夹取范围并过滤未知键。
 * 刻意排除 highlightColor，避免覆盖 AI 情绪配色或用户主题强调色。
 * ============================================================ */
import { APPEARANCE_SECTIONS } from '../../config/appearanceSchema.js';

const SKIP_VARS = new Set(['highlightColor', 'highlightInactiveColor', 'inactiveColor']);

/**
 * @typedef {{ kind: 'number'|'boolean'|'enum', min?: number, max?: number, step?: number, options?: string[], zh: string }} ParamSpec
 */

/** @type {Map<string, Record<string, ParamSpec>>} */
const _specCache = new Map();

/**
 * 提取某模式的全部安全可调参数定义（从 core 段读取）
 * @param {string} modeId
 * @returns {Record<string, ParamSpec>}
 */
export function getModeParamSpecs(modeId) {
    if (!modeId) return {};
    if (_specCache.has(modeId)) return _specCache.get(modeId) || {};
    const section = APPEARANCE_SECTIONS[modeId];
    /** @type {Record<string, ParamSpec>} */
    const out = {};
    const rows = Array.isArray(section?.core) ? section.core : [];
    for (const row of rows) {
        const label = String(row?.label || '').trim();
        const controls = Array.isArray(row?.controls) ? row.controls : [];
        for (const c of controls) {
            const v = c?.var || (c?.kind === 'segment' && Array.isArray(c.buttons) ? c.buttons[0]?.var : '');
            if (!v || SKIP_VARS.has(v)) continue;
            if (c.kind === 'slider') {
                const min = Number(c.min);
                const max = Number(c.max);
                const step = Number(c.step);
                if (Number.isFinite(min) && Number.isFinite(max) && max > min) {
                    out[v] = {
                        kind: 'number',
                        min,
                        max,
                        step: Number.isFinite(step) && step > 0 ? step : undefined,
                        zh: label || v,
                    };
                }
            } else if (c.kind === 'toggle') {
                out[v] = { kind: 'boolean', zh: label || v };
            } else if (c.kind === 'segment' && Array.isArray(c.buttons)) {
                const opts = c.buttons.map((b) => String(b?.val ?? '')).filter(Boolean);
                if (opts.length) out[v] = { kind: 'enum', options: opts, zh: label || v };
            } else if (c.kind === 'dropdown' && Array.isArray(c.options)) {
                const opts = c.options.map((o) => String(o?.value ?? '')).filter(Boolean);
                if (opts.length) out[v] = { kind: 'enum', options: opts, zh: label || v };
            }
        }
    }
    _specCache.set(modeId, out);
    return out;
}

/**
 * 格式化给提示词的参数规格行
 * @param {string} modeId
 * @param {string[]} [keys]
 */
export function paramSpecLine(modeId, keys) {
    const specs = getModeParamSpecs(modeId);
    const list = Array.isArray(keys) && keys.length ? keys.filter((k) => specs[k]) : Object.keys(specs);
    return list.map((k) => {
        const s = specs[k];
        if (s.kind === 'number') return `${k}(${s.min}~${s.max})`;
        if (s.kind === 'boolean') return `${k}(true/false)`;
        if (s.kind === 'enum') return `${k}(${(s.options || []).join('|')})`;
        return k;
    }).join('，');
}

/**
 * 将某模式参数描述汇总成短提示（供 AI 识别未知模组模式用）
 * @param {string} modeId
 */
export function paramHintsOf(modeId) {
    const specs = getModeParamSpecs(modeId);
    return Object.entries(specs).slice(0, 8).map(([k, s]) => `${s.zh}(${k})`).join('、');
}

/**
 * 清洗并夹取 AI 返回的参数对象；只保留模式白名单内合法字段
 * @param {string} modeId
 * @param {any} rawParams
 * @returns {Record<string, number|boolean|string>}
 */
export function sanitizeParams(modeId, rawParams) {
    if (!rawParams || typeof rawParams !== 'object' || Array.isArray(rawParams)) return {};
    const specs = getModeParamSpecs(modeId);
    /** @type {Record<string, number|boolean|string>} */
    const out = {};
    for (const [k, rawVal] of Object.entries(rawParams)) {
        const spec = specs[k];
        if (!spec) continue;
        if (spec.kind === 'boolean') {
            if (typeof rawVal === 'boolean') out[k] = rawVal;
            else if (rawVal === 'true' || rawVal === 'false') out[k] = rawVal === 'true';
        } else if (spec.kind === 'number') {
            const n = typeof rawVal === 'number' ? rawVal : Number(rawVal);
            if (!Number.isFinite(n)) continue;
            const clamped = Math.min(spec.max ?? n, Math.max(spec.min ?? n, n));
            out[k] = spec.step ? Math.round(clamped / spec.step) * spec.step : clamped;
            if (typeof out[k] === 'number') out[k] = Math.round(out[k] * 1000) / 1000;
        } else if (spec.kind === 'enum' && Array.isArray(spec.options)) {
            const str = String(rawVal ?? '');
            if (spec.options.includes(str)) out[k] = str;
        }
    }
    return out;
}

/**
 * 清洗背景/鼓点律动建议（映射到 Aria `background.bgAudioPulse` / `bgAudioPulseStrength`）
 * @param {any} rawEffects
 * @returns {{ bgAudioPulse: boolean, bgAudioPulseStrength: number } | null}
 */
export function sanitizeBeatEffects(rawEffects) {
    if (!rawEffects || typeof rawEffects !== 'object') return null;
    const pulse = rawEffects.pulse || rawEffects.bgPulse || rawEffects;
    if (typeof pulse?.on !== 'boolean' && typeof pulse?.bgAudioPulse !== 'boolean') return null;
    const on = typeof pulse.on === 'boolean' ? pulse.on : Boolean(pulse.bgAudioPulse);
    const strengthRaw = pulse.strength !== undefined ? Number(pulse.strength) : 1;
    const norm = Number.isFinite(strengthRaw) ? Math.min(2, Math.max(0, strengthRaw)) : 1;
    return {
        bgAudioPulse: on,
        bgAudioPulseStrength: Math.round(Math.min(100, Math.max(0, norm * 60))),
    };
}
