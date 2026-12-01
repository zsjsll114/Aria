/* ============================================================
 * abyssWorlds.js — 「星渊 · Abyss」四重深空/深海光学世界配置
 *   0: horizon — 黑洞视界 · 引力透镜吸积盘与爱因斯坦光环
 *   1: pelagic — 沧溟深渊 · 生物荧光水母光带与海床焦散
 *   2: aurora  — 极幕磁层 · 3D 体积极光帷幕与极海镜面
 *   3: nebula  — 创生星云 · 体积星尘柱与内散射星团
 * ============================================================ */

export const ABYSS_WORLDS = Object.freeze({
    horizon: Object.freeze({
        key: 'horizon',
        id: 0,
        label: '黑洞视界',
        primary: [1.00, 0.72, 0.36],
        secondary: [0.68, 0.24, 0.52],
        deep: [0.02, 0.02, 0.045],
        lit: '#fff6e8',
        unlit: 'rgba(255, 236, 210, 0.28)',
        glow: 'rgba(255, 178, 86, 0.62)',
        chromaA: 'rgba(255, 140, 72, 0.36)',
        chromaB: 'rgba(128, 165, 255, 0.34)',
        emotion: '#ffd479',
        sub: 'rgba(248, 228, 202, 0.72)',
    }),
    pelagic: Object.freeze({
        key: 'pelagic',
        id: 1,
        label: '沧溟深渊',
        primary: [0.16, 0.90, 0.86],
        secondary: [0.22, 0.44, 0.96],
        deep: [0.012, 0.042, 0.088],
        lit: '#e9fffd',
        unlit: 'rgba(182, 245, 244, 0.27)',
        glow: 'rgba(54, 232, 224, 0.56)',
        chromaA: 'rgba(42, 242, 214, 0.35)',
        chromaB: 'rgba(92, 146, 255, 0.35)',
        emotion: '#7efce8',
        sub: 'rgba(195, 242, 242, 0.72)',
    }),
    aurora: Object.freeze({
        key: 'aurora',
        id: 2,
        label: '极幕磁层',
        primary: [0.24, 0.96, 0.62],
        secondary: [0.60, 0.32, 0.98],
        deep: [0.018, 0.032, 0.068],
        lit: '#eefef6',
        unlit: 'rgba(202, 246, 226, 0.27)',
        glow: 'rgba(72, 242, 168, 0.54)',
        chromaA: 'rgba(64, 245, 162, 0.34)',
        chromaB: 'rgba(166, 108, 255, 0.34)',
        emotion: '#8effc8',
        sub: 'rgba(206, 242, 226, 0.72)',
    }),
    nebula: Object.freeze({
        key: 'nebula',
        id: 3,
        label: '创生星云',
        primary: [0.96, 0.46, 0.68],
        secondary: [0.36, 0.66, 1.00],
        deep: [0.028, 0.018, 0.056],
        lit: '#fef0f7',
        unlit: 'rgba(244, 212, 234, 0.27)',
        glow: 'rgba(242, 118, 178, 0.56)',
        chromaA: 'rgba(255, 112, 176, 0.36)',
        chromaB: 'rgba(102, 172, 255, 0.36)',
        emotion: '#ff9ece',
        sub: 'rgba(238, 214, 236, 0.72)',
    }),
});

export const ABYSS_WORLD_KEYS = Object.freeze(Object.keys(ABYSS_WORLDS));

function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

export function resolveAbyssWorld(overrideKey = 'auto', songData = null, aiData = null) {
    if (overrideKey && overrideKey !== 'auto' && ABYSS_WORLDS[overrideKey]) {
        return ABYSS_WORLDS[overrideKey];
    }
    const seed = `${songData?.title || songData?.song || ''}|${songData?.artist || songData?.singer || ''}|${aiData?.mood || ''}`;
    if (/海|鲸|水|泪|潜|潮|深|ocean|sea|whale|water|deep|blue|dive|rain/i.test(seed)) {
        return ABYSS_WORLDS.pelagic;
    }
    if (/极光|北极|冰|雪|风|aurora|polar|north|ice|snow|green|frost/i.test(seed)) {
        return ABYSS_WORLDS.aurora;
    }
    if (/星云|梦|花|粉|银河|nebula|dream|cosmos|galaxy|pink|violet/i.test(seed)) {
        return ABYSS_WORLDS.nebula;
    }
    if (/黑洞|光|火|燃|宇宙|空|star|void|black|gravity|sun|eclipse|fire/i.test(seed)) {
        return ABYSS_WORLDS.horizon;
    }
    const idx = hashStr(seed || 'aria-abyss') % ABYSS_WORLD_KEYS.length;
    return ABYSS_WORLDS[ABYSS_WORLD_KEYS[idx]] || ABYSS_WORLDS.horizon;
}
