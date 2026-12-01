/* Portions ported from chthollyphile/folia-major (AGPL-3.0) — Copyright (c) chthollyphile and contributors. See THIRD_PARTY_NOTICES.md */
/**
 * temperaPalette.js — 机械移植自 chthollyphile/folia-major src/components/visualizer/tempera/temperaPalette.ts
 * 逐行保真移植：仅删除类型标注，不改任何逻辑/数值/分支。
 * （接口 TemperaPalette 已随 TypeScript 类型标注一并移除；Theme/TemperaTuning 仅作类型使用，
 *  调用方传入同形对象即可。）
 */

import { colorWithAlpha, mixColors, parseColorChannels } from '../../../utils/colorMix.js';

// src/components/visualizer/tempera/temperaPalette.ts
// Derives Tempera's block palette from the active DualTheme side; mono mode collapses
// every derived step to a grayscale ink↔paper ladder so hue never leaks through.

/** Fixed paper -> ink mix positions; pull away from muddy 0.5 mid-tone so inverted text pops crisply. */
export const TEMPERA_TONE_STOPS = [0.10, 0.24, 0.40, 0.80];

const luminanceOf = (color) => {
    const channels = parseColorChannels(color);
    if (!channels) return 128;
    return channels.r * 0.2126 + channels.g * 0.7152 + channels.b * 0.0722;
};

// Collapses a color to its Rec.709 luminance so mono blocks stay a true grayscale ladder.
const toGray = (color, fallback) => {
    const channels = parseColorChannels(color);
    if (!channels) return fallback;
    const luminance = Math.round(channels.r * 0.2126 + channels.g * 0.7152 + channels.b * 0.0722);
    return `rgb(${luminance}, ${luminance}, ${luminance})`;
};

const grayLevel = (color) => parseColorChannels(color)?.r ?? 128;

const MIN_INK_CONTRAST = 148;

/**
 * Guarantees the ink/paper pair actually contrasts. `theme.primaryColor` carries no such
 * promise: plenty of themes pair a pale primary with a pale background, which leaves the
 * lyric unreadable and gives the difference filter two near-identical colors to choose
 * between. When that happens the ink is pushed to the opposite end of the paper and keeps
 * only a whisper of the theme hue.
 */
const ensureInkContrast = (paper, ink) => {
    if (Math.abs(luminanceOf(ink) - luminanceOf(paper)) >= MIN_INK_CONTRAST) return ink;
    const target = luminanceOf(paper) < 128 ? '#f4f4f2' : '#141414';
    const tinted = mixColors(target, ink, 0.14);
    return Math.abs(luminanceOf(tinted) - luminanceOf(paper)) >= MIN_INK_CONTRAST ? tinted : target;
};


// Rescales a tinted color back onto the untinted step's luminance, so adding hue never
// reorders the tone ladder.
const matchLuminance = (color, target) => {
    const channels = parseColorChannels(color);
    if (!channels) return target;
    const current = luminanceOf(color);
    const wanted = luminanceOf(target);
    if (current <= 0.5) return target;
    const gain = wanted / current;
    const scaled = {
        r: Math.round(Math.min(255, channels.r * gain)),
        g: Math.round(Math.min(255, channels.g * gain)),
        b: Math.round(Math.min(255, channels.b * gain)),
    };
    // Clipping a bright channel would break the match; fall back to the neutral step.
    if (Math.abs(luminanceOf(`rgb(${scaled.r}, ${scaled.g}, ${scaled.b})`) - wanted) > 1.5) return target;
    return `rgb(${scaled.r}, ${scaled.g}, ${scaled.b})`;
};

// Builds the four screentone steps. Hue tints only shift chroma: each tinted step is pulled
// back to the neutral step's luminance so the paper -> ink brightness order always holds.
const buildToneLadder = (paper, ink, tintA, tintB) => {
    const step = (index, tint) => {
        const base = mixColors(paper, ink, TEMPERA_TONE_STOPS[index]);
        return tint ? matchLuminance(mixColors(base, tint, 0.3), base) : base;
    };
    return {
        tone1: step(0, tintA),
        tone2: step(1, tintB),
        tone3: step(2, tintA),
        tone4: step(3),
    };
};

/**
 * Builds the four-colour gradient ramp. Cover-art colours carry the hue, but each one is
 * pulled onto the paper -> ink brightness ladder first: an unordered ramp would break both
 * the composition's tonal structure and the text inversion that reads it.
 */
const buildGradientRamp = (paper, ink, sources) => {
    const usable = sources.map(color => color.trim()).filter(Boolean);
    const ranked = [...usable].sort((a, b) => luminanceOf(a) - luminanceOf(b));
    const towardInk = luminanceOf(ink) < luminanceOf(paper);
    const ordered = towardInk ? ranked.reverse() : ranked;
    return TEMPERA_TONE_STOPS.map((stop, index) => {
        const rung = mixColors(paper, ink, stop);
        const hue = ordered[index % Math.max(ordered.length, 1)];
        return hue ? matchLuminance(mixColors(rung, hue, 0.78), rung) : rung;
    });
};

/**
 * Keeps a cover colour recognisable while guaranteeing it reads against the paper. Rather than
 * pulling it onto the ink ladder (which is what greys the background ramp out), it is only
 * pushed away from the paper's luminance until it clears the floor.
 */
const enforceReadable = (paper, color) => {
    const paperLuminance = luminanceOf(paper);
    if (Math.abs(luminanceOf(color) - paperLuminance) >= 132) return color;
    const away = paperLuminance < 128 ? '#ffffff' : '#101010';
    for (let step = 1; step <= 6; step += 1) {
        const pushed = mixColors(color, away, step * 0.15);
        if (Math.abs(luminanceOf(pushed) - paperLuminance) >= 132) return pushed;
    }
    return mixColors(color, away, 0.88);
};

/**
 * How much of the theme is mixed into each extracted cover colour. The cover stays dominant -
 * it is what the mode is sampling - but a purely cover-derived ramp drops the theme entirely,
 * which makes the mode ignore the user's palette exactly when it is most visible.
 */
const THEME_HUE_MIX = 0.32;

const blendCoverWithTheme = (cover, themeHues) => (
    cover.slice(0, 4).map((color, index) => mixColors(color, themeHues[index % themeHues.length], THEME_HUE_MIX))
);

const buildTextGradient = (paper, sources) => {
    const usable = sources.map(color => color.trim()).filter(Boolean);
    if (usable.length === 0) return null;
    return Array.from({ length: 4 }, (_, index) => (
        enforceReadable(paper, usable[index % usable.length])
    ));
};

export const resolveTemperaPalette = (
    theme,
    tuning,
    coverColors = [],
) => {
    if (tuning.colorMode === 'mono') {
        const paper = toGray(theme.backgroundColor, '#111111');
        let ink = toGray(theme.primaryColor, '#f5f5f5');
        // Guarantee legible contrast even when the themed ink is a mid-gray.
        if (Math.abs(grayLevel(ink) - grayLevel(paper)) < 96) {
            ink = grayLevel(paper) < 128 ? '#f2f2f2' : '#141414';
        }
        return {
            paper,
            ink,
            blockA: mixColors(paper, ink, 0.08),
            blockB: mixColors(paper, ink, 0.18),
            blockC: mixColors(paper, ink, 0.34),
            accent: mixColors(paper, ink, 0.85),
            line: colorWithAlpha(mixColors(paper, ink, 0.55), 0.55),
            shadow: colorWithAlpha(mixColors(paper, ink, 0.75), 0.35),
            ...buildToneLadder(paper, ink),
            gradient: null,
            textGradient: null,
        };
    }
    const paper = theme.backgroundColor;
    const ink = ensureInkContrast(paper, theme.primaryColor);
    if (tuning.colorMode === 'gradient') {
        // Cover colours carry the ramp, each one tinted toward the theme so the user's palette
        // is still present; with no artwork yet the theme hues stand on their own.
        const themeHues = [theme.accentColor, theme.secondaryColor, theme.primaryColor, ink];
        const hues = coverColors.length >= 2
            ? blendCoverWithTheme(coverColors, themeHues)
            : themeHues;
        const ramp = buildGradientRamp(paper, ink, hues);
        return {
            paper,
            ink,
            blockA: ramp[0],
            blockB: ramp[1],
            blockC: ramp[2],
            accent: theme.accentColor,
            line: colorWithAlpha(mixColors(paper, ink, 0.6), 0.5),
            shadow: colorWithAlpha(mixColors(paper, ink, 0.8), 0.32),
            tone1: ramp[0],
            tone2: ramp[1],
            tone3: ramp[2],
            tone4: ramp[3],
            gradient: ramp,
            textGradient: buildTextGradient(paper, hues),
        };
    }
    return {
        paper,
        ink,
        blockA: mixColors(paper, theme.accentColor, 0.40),
        blockB: mixColors(paper, theme.secondaryColor, 0.34),
        blockC: mixColors(paper, ink, 0.84),
        accent: theme.accentColor,
        line: colorWithAlpha(mixColors(paper, ink, 0.6), 0.5),
        shadow: colorWithAlpha(mixColors(paper, ink, 0.8), 0.32),
        // duo keeps the same brightness ladder but tints the mid steps with the theme hues,
        // so a screentone composition reads identically in both color modes.
        ...buildToneLadder(paper, ink, theme.accentColor, theme.secondaryColor),
        gradient: null,
        textGradient: null,
    };
};

/* ★ 2026-10-02（用户实测「tempera 有的歌词与背景区分不开」）：情感词字形走
   wordColoring 直涂路径、opt out 反色滤镜（temperaSceneBuilder 369-371 注释），
   颜色与封面背景明度接近时直接隐身。此辅助把词色明度推离背景 ≥minContrast
   （保色相按通道缩放；推不动就落到黑白端点），只用于直涂路径，滤镜路径不受影响。 */
export const ensureWordColorContrast = (color, backdropLuminance, minContrast = 136) => {
    const channels = parseColorChannels(color);
    if (!channels) return color;
    const lum = channels.r * 0.2126 + channels.g * 0.7152 + channels.b * 0.0722;
    if (Math.abs(lum - backdropLuminance) >= minContrast) return color;
    const target = backdropLuminance < 128
        ? Math.min(255, backdropLuminance + minContrast + 8)
        : Math.max(0, backdropLuminance - minContrast - 8);
    const gain = target / Math.max(lum, 1);
    const clamp255 = (v) => Math.round(Math.min(255, Math.max(0, v)));
    const r = clamp255(channels.r * gain);
    const g = clamp255(channels.g * gain);
    const b = clamp255(channels.b * gain);
    const newLum = r * 0.2126 + g * 0.7152 + b * 0.0722;
    if (Math.abs(newLum - backdropLuminance) < minContrast) {
        return backdropLuminance < 128 ? '#ffffff' : '#101010';
    }
    return `rgb(${r}, ${g}, ${b})`;
};

/* 同款 Rec.709 明度（0-255），供 mode 层在构建 theme 时对直涂色做对比度预算 */
export const luminanceOfColor = (color) => {
    const channels = parseColorChannels(color);
    if (!channels) return 128;
    return channels.r * 0.2126 + channels.g * 0.7152 + channels.b * 0.0722;
};
