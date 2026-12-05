/* ============================================================
 * automatonThemes.js — 「机械诗 · Automaton v4」精密制表图纸 × 尼尔/高定工业画册四套配色
 *   - bauhaus    包豪斯白瓷（尼尔/瑞士制图羊皮纸 × 石墨建筑墨线 × 朱红宝石卡尺标注）
 *   - solari     车站暗金（哑光黑曜石制图底板 × 暖象牙巨幅排印 × 18K 制图黄铜结构）
 *   - tourbillon 陀飞轮曜银（普鲁士蓝晒图纸 × 冰白精密字形 × 冰蓝游标卡尺与红宝石轴眼）
 *   - nixie      辉光管（熏黑红铜蚀刻板 × 琥珀暖金字形 × 炽橙阴极刻度与蚀刻机械弧）
 * ============================================================ */

export const AUTOMATON_THEMES = Object.freeze({
    bauhaus: Object.freeze({
        key: 'bauhaus',
        label: '包豪斯白瓷',
        plateTag: 'PLATE IV · ATELIER VELLUM',
        caliber: 'CAL. ARIA-28800 // HOROLOGY MONOGRAPH',
        isLight: true,
        paperA: '#efebe0',
        paperB: '#e2dcd0',
        ink: '#1a1917',
        inkDim: 'rgba(26, 25, 23, 0.40)',
        inkMuted: 'rgba(26, 25, 23, 0.66)',
        ghostInk: 'rgba(26, 25, 23, 0.042)',
        draftLine: 'rgba(26, 25, 23, 0.14)',
        draftStrong: 'rgba(26, 25, 23, 0.34)',
        draftFill: 'rgba(26, 25, 23, 0.042)',
        hatchLine: 'rgba(26, 25, 23, 0.09)',
        accent: '#c83422',
        accentSoft: 'rgba(200, 52, 34, 0.16)',
        emotionBg: '#c83422',
        emotionInk: '#faf7f0',
        callBlockBg: '#1a1917',
        callBlockInk: '#f4f0e6',
        grainAlpha: 0.036,
        nixieGlow: false,
    }),
    solari: Object.freeze({
        key: 'solari',
        label: '车站暗金',
        plateTag: 'PLATE I · OBSIDIAN BRASS',
        caliber: 'CAL. ARIA-28800 // GENEVA DRAFT',
        isLight: false,
        paperA: '#161513',
        paperB: '#0c0b0a',
        ink: '#f4eee0',
        inkDim: 'rgba(244, 238, 224, 0.42)',
        inkMuted: 'rgba(226, 210, 178, 0.72)',
        ghostInk: 'rgba(235, 206, 146, 0.042)',
        draftLine: 'rgba(224, 188, 118, 0.16)',
        draftStrong: 'rgba(236, 198, 124, 0.42)',
        draftFill: 'rgba(224, 188, 118, 0.055)',
        hatchLine: 'rgba(224, 188, 118, 0.10)',
        accent: '#e2a944',
        accentSoft: 'rgba(226, 169, 68, 0.18)',
        emotionBg: '#e2a944',
        emotionInk: '#14110b',
        callBlockBg: '#f4eee0',
        callBlockInk: '#141311',
        grainAlpha: 0.046,
        nixieGlow: false,
    }),
    tourbillon: Object.freeze({
        key: 'tourbillon',
        label: '陀飞轮曜银',
        plateTag: 'PLATE II · CYANOTYPE RHODIUM',
        caliber: 'CAL. ARIA-36000 // BLUEPRINT',
        isLight: false,
        paperA: '#0e192b',
        paperB: '#070d18',
        ink: '#eef6ff',
        inkDim: 'rgba(210, 230, 255, 0.25)',
        inkMuted: 'rgba(176, 210, 248, 0.58)',
        ghostInk: 'rgba(156, 214, 255, 0.055)',
        draftLine: 'rgba(148, 204, 255, 0.16)',
        draftStrong: 'rgba(164, 222, 255, 0.44)',
        draftFill: 'rgba(128, 196, 255, 0.055)',
        hatchLine: 'rgba(148, 204, 255, 0.10)',
        accent: '#60cfff',
        accentSoft: 'rgba(96, 207, 255, 0.18)',
        emotionBg: '#e04258',
        emotionInk: '#fff7f8',
        callBlockBg: '#eef6ff',
        callBlockInk: '#0a1424',
        grainAlpha: 0.042,
        nixieGlow: false,
    }),
    nixie: Object.freeze({
        key: 'nixie',
        label: '辉光管',
        plateTag: 'PLATE III · COPPER ETCHING',
        caliber: 'CAL. IN-18 // CATHODE MONOGRAPH',
        isLight: false,
        paperA: '#17100c',
        paperB: '#0b0705',
        ink: '#ffd498',
        inkDim: 'rgba(255, 178, 102, 0.26)',
        inkMuted: 'rgba(246, 178, 114, 0.58)',
        ghostInk: 'rgba(255, 152, 74, 0.06)',
        draftLine: 'rgba(255, 154, 82, 0.17)',
        draftStrong: 'rgba(255, 162, 88, 0.44)',
        draftFill: 'rgba(255, 140, 62, 0.055)',
        hatchLine: 'rgba(255, 148, 76, 0.10)',
        accent: '#ff7d32',
        accentSoft: 'rgba(255, 125, 50, 0.20)',
        emotionBg: '#ff6b2b',
        emotionInk: '#190b05',
        callBlockBg: '#ffd498',
        callBlockInk: '#170d08',
        grainAlpha: 0.048,
        nixieGlow: true,
    }),
});

export const AUTOMATON_THEME_KEYS = Object.freeze(Object.keys(AUTOMATON_THEMES));

function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

export function resolveAutomatonTheme(overrideKey = 'auto', songData = null, aiData = null) {
    if (overrideKey && overrideKey !== 'auto' && AUTOMATON_THEMES[overrideKey]) {
        return AUTOMATON_THEMES[overrideKey];
    }
    const seed = `${songData?.title || songData?.song || ''}|${songData?.artist || songData?.singer || ''}|${aiData?.mood || ''}`;
    if (/白|晴|晨|日|风|春|light|sun|day|clean|pop|paper/i.test(seed)) return AUTOMATON_THEMES.bauhaus;
    if (/电|cyber|retro|neon|synth|夜|火|warm|jazz|lofi/i.test(seed)) return AUTOMATON_THEMES.nixie;
    if (/星|蓝|银|冬|冰|海|moon|blue|silver|ice|star/i.test(seed)) return AUTOMATON_THEMES.tourbillon;
    // 默认首推高定羊皮纸或暗金图版（最能呈现尼尔/瑞士制表图纸张力）
    const pick = hashStr(seed || 'aria-automaton') % 2 === 0 ? AUTOMATON_THEMES.bauhaus : AUTOMATON_THEMES.solari;
    return pick;
}
