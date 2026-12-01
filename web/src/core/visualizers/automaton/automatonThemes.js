/* ============================================================
 * automatonThemes.js — 「机械诗 · Automaton」四套精密钟表与工业机械涂装
 *   - solari     车站暗金（意大利 Solari 翻页牌 × 拉丝黄铜齿轮 × 钨丝琥珀）
 *   - tourbillon 陀飞轮曜银（日内瓦蓝漆表盘 × 铑银镂空擒纵 × 瑞士夜光冰蓝）
 *   - nixie      辉光管（暗褐电木机箱 × 炽橙辉光管阴极光晕 × 红铜齿轮）
 *   - bauhaus    包豪斯白瓷（暖瓷工业表盘 × 墨黑翻页字牌 × 信号朱红指针）
 * ============================================================ */

export const AUTOMATON_THEMES = Object.freeze({
    solari: Object.freeze({
        key: 'solari',
        label: '车站暗金',
        isLight: false,
        bgA: '#131317',
        bgB: '#08080b',
        gearPrimary: 'rgba(218, 178, 102, 0.28)',
        gearSecondary: 'rgba(180, 146, 86, 0.17)',
        gearAccent: 'rgba(244, 206, 128, 0.56)',
        ruby: '#c83448',
        dialLine: 'rgba(232, 204, 146, 0.14)',
        flapTop: '#1c1d22',
        flapBot: '#15161a',
        flapBorder: 'rgba(255, 232, 184, 0.14)',
        flapHinge: '#070709',
        flapInk: '#f4ecd8',
        flapDim: 'rgba(244, 236, 216, 0.34)',
        flapActiveBg: '#27241d',
        flapActiveInk: '#ffdfa0',
        accent: '#f0b858',
        emotion: '#ff6e4a',
        lensBorder: 'rgba(240, 184, 88, 0.72)',
        lensGlow: 'rgba(240, 184, 88, 0.22)',
        subBg: 'rgba(18, 18, 22, 0.72)',
        subInk: 'rgba(242, 232, 208, 0.80)',
        hudInk: 'rgba(232, 208, 158, 0.62)',
        nixieGlow: false,
    }),
    tourbillon: Object.freeze({
        key: 'tourbillon',
        label: '陀飞轮曜银',
        isLight: false,
        bgA: '#0b1426',
        bgB: '#050914',
        gearPrimary: 'rgba(196, 214, 238, 0.26)',
        gearSecondary: 'rgba(136, 166, 206, 0.16)',
        gearAccent: 'rgba(124, 228, 255, 0.52)',
        ruby: '#d6336c',
        dialLine: 'rgba(184, 212, 248, 0.13)',
        flapTop: '#121d33',
        flapBot: '#0d1628',
        flapBorder: 'rgba(184, 216, 255, 0.16)',
        flapHinge: '#050913',
        flapInk: '#ebf4ff',
        flapDim: 'rgba(210, 228, 252, 0.32)',
        flapActiveBg: '#162844',
        flapActiveInk: '#8ae8ff',
        accent: '#68dbff',
        emotion: '#ff8da1',
        lensBorder: 'rgba(104, 219, 255, 0.72)',
        lensGlow: 'rgba(104, 219, 255, 0.20)',
        subBg: 'rgba(10, 18, 34, 0.74)',
        subInk: 'rgba(218, 234, 254, 0.82)',
        hudInk: 'rgba(176, 212, 252, 0.64)',
        nixieGlow: false,
    }),
    nixie: Object.freeze({
        key: 'nixie',
        label: '辉光管',
        isLight: false,
        bgA: '#160d0a',
        bgB: '#090504',
        gearPrimary: 'rgba(216, 118, 66, 0.26)',
        gearSecondary: 'rgba(164, 86, 48, 0.16)',
        gearAccent: 'rgba(255, 142, 58, 0.58)',
        ruby: '#ff5126',
        dialLine: 'rgba(255, 152, 82, 0.13)',
        flapTop: '#1f130e',
        flapBot: '#160d0a',
        flapBorder: 'rgba(255, 148, 72, 0.20)',
        flapHinge: '#090504',
        flapInk: '#ffae52',
        flapDim: 'rgba(255, 138, 64, 0.28)',
        flapActiveBg: '#2c170d',
        flapActiveInk: '#ffd28a',
        accent: '#ff7d2c',
        emotion: '#ff4929',
        lensBorder: 'rgba(255, 134, 52, 0.78)',
        lensGlow: 'rgba(255, 114, 34, 0.26)',
        subBg: 'rgba(24, 13, 9, 0.76)',
        subInk: 'rgba(255, 198, 138, 0.82)',
        hudInk: 'rgba(255, 158, 92, 0.64)',
        nixieGlow: true,
    }),
    bauhaus: Object.freeze({
        key: 'bauhaus',
        label: '包豪斯白瓷',
        isLight: true,
        bgA: '#f2efe8',
        bgB: '#e3ded2',
        gearPrimary: 'rgba(42, 46, 54, 0.18)',
        gearSecondary: 'rgba(64, 68, 78, 0.11)',
        gearAccent: 'rgba(214, 52, 36, 0.65)',
        ruby: '#d63424',
        dialLine: 'rgba(30, 32, 38, 0.12)',
        flapTop: '#24262b',
        flapBot: '#1b1d22',
        flapBorder: 'rgba(255, 255, 255, 0.10)',
        flapHinge: '#0a0b0e',
        flapInk: '#f7f4ec',
        flapDim: 'rgba(247, 244, 236, 0.38)',
        flapActiveBg: '#121418',
        flapActiveInk: '#ffffff',
        accent: '#d63424',
        emotion: '#e04228',
        lensBorder: 'rgba(214, 52, 36, 0.84)',
        lensGlow: 'rgba(214, 52, 36, 0.16)',
        subBg: 'rgba(248, 245, 238, 0.86)',
        subInk: '#202228',
        hudInk: 'rgba(34, 36, 42, 0.58)',
        nixieGlow: false,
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
    if (/电|cyber|retro|neon|synth|夜|火|warm|jazz|lofi/i.test(seed)) return AUTOMATON_THEMES.nixie;
    if (/星|蓝|银|冬|冰|moon|blue|silver|ice|star/i.test(seed)) return AUTOMATON_THEMES.tourbillon;
    if (/白|晴|晨|日|light|sun|day|clean|pop/i.test(seed)) return AUTOMATON_THEMES.bauhaus;
    const idx = hashStr(seed || 'aria-automaton') % AUTOMATON_THEME_KEYS.length;
    return AUTOMATON_THEMES[AUTOMATON_THEME_KEYS[idx]] || AUTOMATON_THEMES.solari;
}
