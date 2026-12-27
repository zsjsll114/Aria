/* ============================================================
 * shadowplayPalettes.js — 「走马影 · Shadowplay」传统皮影戏台七出折子戏光色配置
 *
 * 每一出皆以「雕花暗红木戏台框 × 油灯暖透棉麻亮子 × 矿物彩绘镂空牛皮影 × 纤细竹签」为核心，
 * 亮子光色温润雅致，衬托古朴深沉的半透矿物牛皮色阶与浓墨刻宋歌词。
 * ============================================================ */

export const SHADOWPLAY_SCENES = [
  'bough',
  'ferry',
  'wings',
  'lantern',
  'shoal',
  'bridge',
  'snow',
];

export const SCENE_META = {
  bough: {
    id: 0,
    key: 'bough',
    actZh: '花荫听风',
    actEn: 'ACT I · PLUM PAVILION',
    tone: 'linen-warm',
    chamber: [0.095, 0.042, 0.036],
    paperEdge: [0.64, 0.45, 0.26],
    paperMid: [0.93, 0.84, 0.67],
    paperCore: [0.99, 0.94, 0.82],
    shadow: [0.11, 0.055, 0.044],
    accent: [0.80, 0.21, 0.15],
    frameWood: [0.15, 0.060, 0.045],
    curtain: [0.42, 0.08, 0.08],
  },
  ferry: {
    id: 1,
    key: 'ferry',
    actZh: '江亭夜渡',
    actEn: 'ACT II · RIVER FERRY',
    tone: 'linen-cool',
    chamber: [0.055, 0.052, 0.062],
    paperEdge: [0.46, 0.56, 0.55],
    paperMid: [0.84, 0.87, 0.80],
    paperCore: [0.97, 0.94, 0.84],
    shadow: [0.072, 0.10, 0.125],
    accent: [0.82, 0.30, 0.16],
    frameWood: [0.12, 0.068, 0.058],
    curtain: [0.34, 0.09, 0.095],
  },
  wings: {
    id: 2,
    key: 'wings',
    actZh: '百鸟朝凤',
    actEn: 'ACT III · TWIN PHOENIX',
    tone: 'linen-crimson',
    // 顶部与四角深朱漆戏台框（保证海报边角为正统宫廷朱红色）
    chamber: [0.28, 0.038, 0.042],
    paperEdge: [0.72, 0.32, 0.18],
    paperMid: [0.95, 0.81, 0.56],
    paperCore: [1.0, 0.94, 0.78],
    shadow: [0.15, 0.038, 0.036],
    accent: [0.84, 0.19, 0.14],
    frameWood: [0.24, 0.045, 0.045],
    curtain: [0.54, 0.075, 0.075],
  },
  lantern: {
    id: 3,
    key: 'lantern',
    actZh: '上元观灯',
    actEn: 'ACT IV · LANTERN FAIR',
    tone: 'linen-amber',
    chamber: [0.075, 0.036, 0.048],
    paperEdge: [0.56, 0.32, 0.20],
    paperMid: [0.92, 0.77, 0.53],
    paperCore: [0.99, 0.93, 0.76],
    shadow: [0.11, 0.050, 0.056],
    accent: [0.84, 0.24, 0.14],
    frameWood: [0.15, 0.058, 0.048],
    curtain: [0.46, 0.085, 0.085],
  },
  shoal: {
    id: 4,
    key: 'shoal',
    actZh: '鱼戏莲间',
    actEn: 'ACT V · LOTUS KOI',
    tone: 'linen-jade',
    chamber: [0.042, 0.068, 0.072],
    paperEdge: [0.38, 0.56, 0.52],
    paperMid: [0.80, 0.88, 0.80],
    paperCore: [0.95, 0.96, 0.87],
    shadow: [0.058, 0.11, 0.12],
    accent: [0.80, 0.24, 0.16],
    frameWood: [0.11, 0.066, 0.054],
    curtain: [0.35, 0.09, 0.09],
  },
  bridge: {
    id: 5,
    key: 'bridge',
    actZh: '断桥相会',
    actEn: 'ACT VI · BROKEN BRIDGE',
    tone: 'linen-dusk',
    chamber: [0.09, 0.045, 0.068],
    paperEdge: [0.60, 0.40, 0.36],
    paperMid: [0.92, 0.82, 0.68],
    paperCore: [0.98, 0.94, 0.84],
    shadow: [0.11, 0.056, 0.078],
    accent: [0.80, 0.22, 0.17],
    frameWood: [0.15, 0.060, 0.058],
    curtain: [0.42, 0.085, 0.10],
  },
  snow: {
    id: 6,
    key: 'snow',
    actZh: '踏雪寻梅',
    actEn: 'ACT VII · WINTER PLUM',
    tone: 'linen-winter',
    chamber: [0.055, 0.062, 0.085],
    paperEdge: [0.50, 0.58, 0.66],
    paperMid: [0.86, 0.89, 0.89],
    paperCore: [0.98, 0.96, 0.91],
    shadow: [0.076, 0.10, 0.14],
    accent: [0.80, 0.21, 0.17],
    frameWood: [0.12, 0.064, 0.066],
    curtain: [0.36, 0.085, 0.10],
  },
};

export function getSceneMeta(scene) {
  return SCENE_META[scene] || SCENE_META.bough;
}

export function mixRgb(a, b, t) {
  const k = Math.max(0, Math.min(1, t));
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
}

export function rgbCss(c, alpha = 1) {
  const r = Math.round(Math.max(0, Math.min(1, c[0])) * 255);
  const g = Math.round(Math.max(0, Math.min(1, c[1])) * 255);
  const b = Math.round(Math.max(0, Math.min(1, c[2])) * 255);
  return alpha >= 0.999 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${alpha.toFixed(3)})`;
}

export function blendScenePalettes(fromKey, toKey, t) {
  const a = getSceneMeta(fromKey);
  const b = getSceneMeta(toKey);
  const k = Math.max(0, Math.min(1, t));
  return {
    fromId: a.id,
    toId: b.id,
    blend: k,
    chamber: mixRgb(a.chamber, b.chamber, k),
    paperEdge: mixRgb(a.paperEdge, b.paperEdge, k),
    paperMid: mixRgb(a.paperMid, b.paperMid, k),
    paperCore: mixRgb(a.paperCore, b.paperCore, k),
    shadow: mixRgb(a.shadow, b.shadow, k),
    accent: mixRgb(a.accent, b.accent, k),
    frameWood: mixRgb(a.frameWood, b.frameWood, k),
    curtain: mixRgb(a.curtain, b.curtain, k),
  };
}

/**
 * 计算发光白布「亮子」矩形区（自动适应桌面、窄屏、预览卡与海报捕获）。
 * insets 可由 ShadowplayVisualizer 按真实 Aria 顶栏/底栏/侧栏传入归一化边距 { l, r, t, b }。
 */
export function computeScreenRect(w, h, insets = null) {
  const portrait = h > w;
  const isPreview = w < 440 && h < 340;

  let lFrac = isPreview ? 0.038 : portrait ? 0.042 : 0.052;
  let rFrac = isPreview ? 0.038 : portrait ? 0.042 : 0.056;
  let tFrac = isPreview ? 0.065 : portrait ? 0.14 : 0.092;
  let bFrac = isPreview ? 0.065 : portrait ? 0.21 : 0.15;

  if (insets) {
    if (Number.isFinite(insets.l)) lFrac = Math.max(0.028, Math.min(0.22, insets.l));
    if (Number.isFinite(insets.r)) rFrac = Math.max(0.028, Math.min(0.18, insets.r));
    if (Number.isFinite(insets.t)) tFrac = Math.max(0.045, Math.min(0.24, insets.t));
    if (Number.isFinite(insets.b)) bFrac = Math.max(0.045, Math.min(0.28, insets.b));
  }

  let left = Math.round(w * lFrac);
  let right = Math.round(w * (1 - rFrac));
  let top = Math.round(h * tFrac);
  let bottom = Math.round(h * (1 - bFrac));

  if (!isPreview && !portrait) {
    left = Math.max(left, Math.round(w * 0.042));
    top = Math.max(top, Math.round(h * 0.082));
  }
  if (right - left < w * 0.56) {
    const pad = Math.round(w * 0.18);
    left = pad;
    right = w - pad;
  }
  if (bottom - top < h * 0.46) {
    const pad = Math.round(h * 0.22);
    top = pad;
    bottom = h - pad;
  }

  const fw = Math.max(20, right - left);
  const fh = Math.max(20, bottom - top);
  return {
    left,
    top,
    right,
    bottom,
    fw,
    fh,
    cx: left + fw * 0.5,
    cy: top + fh * 0.5,
    unit: Math.min(fw, fh),
  };
}
