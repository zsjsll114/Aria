/* ============================================================
 * sumiPalettes.js — 「浮墨 · Sumi」东方水墨色板与曲风自适应解析
 *
 * 5 套高雅博物馆级宣纸/绢本色板：
 *   - xuan     生宣松烟（暖象牙生宣 × 浓松烟墨 × 朱砂印 × 泥金）
 *   - celadon  青绿千里（宋瓷仿古绢 × 石青石绿远山 × 黛墨）
 *   - moonink  月夜泼墨（玄青夜绢 × 银白月墨 × 浅金微尘）
 *   - cinnabar 朱砂丹青（乌金熏纸 × 熔朱丹砂 × 鎏金）
 *   - snowpine 雪松留白（冷玉雪宣 × 烟蓝墨韵 × 绛梅印）
 * ============================================================ */

export const SUMI_PALETTES = Object.freeze({
    xuan: Object.freeze({
        key: 'xuan',
        label: '生宣松烟',
        isLight: true,
        paper: [0.953, 0.933, 0.890],
        paperEdge: [0.875, 0.840, 0.775],
        inkDeep: [0.090, 0.095, 0.105],
        inkMid: [0.240, 0.255, 0.280],
        pigment: [0.320, 0.420, 0.410],
        mountain: [0.180, 0.205, 0.225],
        gold: [0.785, 0.610, 0.255],
        seal: '#b63025',
        sealInk: '#f4eee2',
        textLit: '#141519',
        textUnlit: 'rgba(22, 24, 30, 0.40)',
        textPast: 'rgba(22, 24, 30, 0.62)',
        textSub: 'rgba(26, 28, 34, 0.66)',
        emotionColor: '#9e2b22',
        ruleColor: 'rgba(28, 28, 32, 0.11)',
        barBg: 'rgba(244, 238, 226, 0.76)',
        barBorder: 'rgba(30, 28, 24, 0.14)',
        barInk: '#1b1c20',
    }),
    celadon: Object.freeze({
        key: 'celadon',
        label: '青绿千里',
        isLight: true,
        paper: [0.912, 0.928, 0.895],
        paperEdge: [0.815, 0.855, 0.820],
        inkDeep: [0.085, 0.145, 0.165],
        inkMid: [0.165, 0.340, 0.350],
        pigment: [0.135, 0.470, 0.430],
        mountain: [0.115, 0.310, 0.315],
        gold: [0.775, 0.620, 0.275],
        seal: '#b4382b',
        sealInk: '#eef2ea',
        textLit: '#0e2127',
        textUnlit: 'rgba(16, 35, 41, 0.38)',
        textPast: 'rgba(16, 35, 41, 0.60)',
        textSub: 'rgba(18, 42, 48, 0.68)',
        emotionColor: '#126356',
        ruleColor: 'rgba(16, 48, 52, 0.12)',
        barBg: 'rgba(232, 240, 230, 0.76)',
        barBorder: 'rgba(16, 48, 52, 0.16)',
        barInk: '#12262b',
    }),
    moonink: Object.freeze({
        key: 'moonink',
        label: '月夜泼墨',
        isLight: false,
        paper: [0.055, 0.072, 0.115],
        paperEdge: [0.024, 0.032, 0.058],
        inkDeep: [0.855, 0.905, 0.965],
        inkMid: [0.435, 0.580, 0.785],
        pigment: [0.275, 0.440, 0.720],
        mountain: [0.135, 0.205, 0.335],
        gold: [0.925, 0.805, 0.490],
        seal: '#c94134',
        sealInk: '#f5efe6',
        textLit: '#f2f5fb',
        textUnlit: 'rgba(224, 234, 250, 0.40)',
        textPast: 'rgba(216, 228, 248, 0.64)',
        textSub: 'rgba(212, 224, 245, 0.72)',
        emotionColor: '#ecd088',
        ruleColor: 'rgba(210, 226, 250, 0.12)',
        barBg: 'rgba(14, 18, 30, 0.56)',
        barBorder: 'rgba(215, 230, 255, 0.15)',
        barInk: '#edf3fc',
    }),
    cinnabar: Object.freeze({
        key: 'cinnabar',
        label: '朱砂丹青',
        isLight: false,
        paper: [0.088, 0.062, 0.058],
        paperEdge: [0.042, 0.026, 0.024],
        inkDeep: [0.960, 0.905, 0.820],
        inkMid: [0.805, 0.275, 0.195],
        pigment: [0.865, 0.345, 0.215],
        mountain: [0.245, 0.115, 0.105],
        gold: [0.945, 0.745, 0.340],
        seal: '#d44432',
        sealInk: '#fbf2e6',
        textLit: '#faf0e3',
        textUnlit: 'rgba(249, 239, 225, 0.39)',
        textPast: 'rgba(244, 222, 198, 0.62)',
        textSub: 'rgba(240, 216, 192, 0.72)',
        emotionColor: '#f0be5e',
        ruleColor: 'rgba(244, 212, 174, 0.12)',
        barBg: 'rgba(24, 16, 15, 0.58)',
        barBorder: 'rgba(248, 212, 176, 0.16)',
        barInk: '#f9efe1',
    }),
    snowpine: Object.freeze({
        key: 'snowpine',
        label: '雪松留白',
        isLight: true,
        paper: [0.940, 0.955, 0.968],
        paperEdge: [0.855, 0.885, 0.915],
        inkDeep: [0.110, 0.145, 0.205],
        inkMid: [0.270, 0.350, 0.455],
        pigment: [0.335, 0.455, 0.595],
        mountain: [0.215, 0.285, 0.375],
        gold: [0.765, 0.295, 0.335],
        seal: '#b32d3a',
        sealInk: '#f3f6f9',
        textLit: '#141d2b',
        textUnlit: 'rgba(22, 32, 46, 0.38)',
        textPast: 'rgba(22, 32, 46, 0.60)',
        textSub: 'rgba(24, 36, 54, 0.68)',
        emotionColor: '#a62939',
        ruleColor: 'rgba(26, 40, 62, 0.11)',
        barBg: 'rgba(238, 244, 250, 0.78)',
        barBorder: 'rgba(26, 42, 66, 0.14)',
        barInk: '#17202e',
    }),
});

export const SUMI_PALETTE_KEYS = Object.freeze(Object.keys(SUMI_PALETTES));

function hashStr(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

export function resolveSumiPalette(overrideKey = 'auto', songData = null, aiData = null) {
    if (overrideKey && overrideKey !== 'auto' && SUMI_PALETTES[overrideKey]) {
        return SUMI_PALETTES[overrideKey];
    }
    const seed = `${songData?.title || songData?.song || ''}|${songData?.artist || songData?.singer || ''}|${aiData?.mood || ''}`;
    if (/夜|月|星|梦|night|moon|star|midnight|dark|雨|rain/i.test(seed)) {
        return SUMI_PALETTES.moonink;
    }
    if (/山|海|青|风|云|春|江|青绿|green|forest|jade|river/i.test(seed)) {
        return SUMI_PALETTES.celadon;
    }
    if (/雪|冬|霜|冰|白|snow|winter|frost|cold/i.test(seed)) {
        return SUMI_PALETTES.snowpine;
    }
    if (/红|火|燃|朱|恋|爱|red|fire|flame|passion|crimson/i.test(seed)) {
        return SUMI_PALETTES.cinnabar;
    }
    const idx = hashStr(seed || 'aria-sumi') % SUMI_PALETTE_KEYS.length;
    return SUMI_PALETTES[SUMI_PALETTE_KEYS[idx]] || SUMI_PALETTES.xuan;
}

export function isCjkDominant(lines = []) {
    let cjk = 0;
    let latin = 0;
    for (let i = 0; i < Math.min(lines.length, 18); i++) {
        const txt = String(lines[i]?.original || lines[i]?.text || '');
        for (let k = 0; k < txt.length; k++) {
            const code = txt.charCodeAt(k);
            if ((code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3040 && code <= 0x30ff) || (code >= 0xac00 && code <= 0xd7af)) {
                cjk++;
            } else if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) {
                latin++;
            }
        }
    }
    return cjk >= latin * 0.65 && cjk >= 4;
}
