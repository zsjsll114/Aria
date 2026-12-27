/* ============================================================
 * volumeCurve.js — 音量对数（分贝）映射工具
 * 苹果/三星式「听觉均匀步进」音量曲线：
 *
 * 核心思路：把滑动条位置 p（0~100，线性手柄位）映射到分贝区间
 * [-30dB, 0dB] 上做【均匀步进】，再经指数逆运算还原为声压幅值
 * 设给 <audio>.volume。每 20% 约 6dB，低中音量区可听度充足且高音量区
 * 细腻可控（40% = -18dB ≈ 0.126，不再低于 40% 就几乎静音）。
 *
 * 公式（与系统内 dB 表示互逆，亦满足"线性百分比 ↔ 分贝"）：
 *   · 手柄位置 p → dB：          db = 0.3 * p - 30        （-30~0dB 均匀）
 *   · dB → 声压幅值 gain：        gain = 10^(db/20)
 *   · 声压百分比 → dB（校验）：   db  = 20 * log10(percent/100)
 *   · dB → 声压百分比（回调）：   percent = 10^(db/20) * 100
 *
 * 注：p=0 严格为 0（静音），p=100 为满量程 0dB。
 * ============================================================ */

const DB_MIN = -30;   // 最低可听档位（0% 严格静音；40% 为 -18dB，每 20% 步进 6dB）
const DB_MAX = 0;     // 满量程

/** 手柄位置（0~100）→ 分贝值（-30~0），dB 均匀步进 */
/**
 * @param {number} pct 0~100
 * @returns {number} -30~0
 */
export function volumePercentToDb(pct) {
    const p = Math.max(0, Math.min(100, Number(pct) || 0));
    return DB_MIN + (DB_MAX - DB_MIN) * (p / 100);
}

/** 分贝值 → 声压幅值（0~1），即 <audio>.volume 的物理值 */
/**
 * @param {number} db
 * @returns {number} 0~1
 */
export function dbToGain(db) {
    return Math.pow(10, db / 20);
}

/** 手柄位置（0~100）→ <audio>.volume（0~1） */
/**
 * @param {number} pct 0~100
 * @returns {number} 0~1
 */
export function volumePercentToGain(pct) {
    const p = Math.max(0, Math.min(100, Number(pct) || 0));
    if (p <= 0) return 0;
    return dbToGain(volumePercentToDb(p));
}

/** 声压幅值（0~1）→ 手柄位置（0~100）（指数逆运算回调，用于 UI 同步） */
/**
 * @param {number} gain 0~1
 * @returns {number} 0~100
 */
export function gainToVolumePercent(gain) {
    const g = Math.max(0, Math.min(1, Number(gain) || 0));
    if (g <= 0) return 0;
    const db = 20 * Math.log10(g);            // 用户公式①：percent/100 → dB
    const p = ((db - DB_MIN) / (DB_MAX - DB_MIN)) * 100;
    return Math.max(0, Math.min(100, Math.round(p)));
}

/** 声压幅值 → 分贝（供 tooltip/aria 展示，用户公式①一致性） */
/**
 * @param {number} gain 0~1
 * @returns {number} dB
 */
export function gainToDb(gain) {
    const g = Math.max(0, Math.min(1, Number(gain) || 0));
    if (g <= 0) return DB_MIN;
    return 20 * Math.log10(g);
}

/** 手柄位置（0~100）→ 实际声压百分比（用户公式②：percentage = 10^(db/20)*100） */
/**
 * @param {number} pct 0~100
 * @returns {number} 0~100
 */
export function volumePercentToPercent(pct) {
    return dbToGain(volumePercentToDb(pct)) * 100;
}