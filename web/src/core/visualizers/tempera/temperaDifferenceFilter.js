/* Portions ported from chthollyphile/folia-major (AGPL-3.0) — Copyright (c) chthollyphile and contributors. See THIRD_PARTY_NOTICES.md */
/**
 * 机械移植自 chthollyphile/folia-major src/components/visualizer/tempera/temperaDifferenceFilter.ts
 * 逐行保真移植：仅删除类型标注，不改任何逻辑/数值/分支。
 * （type PixiModule / type Filter 类型导入与 TemperaDifferenceOptions 接口已随 TypeScript
 *  类型一并移除；shader/glsl 字符串一字未改。）
 */
// 副作用 import 说明：上游无 'pixi.js/advanced-blend-modes' 等副作用导入。
// pixi.js 改为注入/全量 bundle 引用：本文件仅以首参 pixi（pixi.js 模块对象）使用
// UniformGroup / Filter / GlProgram / Texture.EMPTY，不直接 import vendor 路径。

import { parseColorChannels } from '../../../utils/colorMix.js';

// src/components/visualizer/tempera/temperaDifferenceFilter.ts
// Single-pass threshold inversion for the lyric layer: it samples the already-rendered
// artwork underneath and paints each text pixel in whichever of ink/paper contrasts more,
// giving the print-registration look without hand-picking a fill color per shot kind.
//
// It is also the only thing that colors the lyric in gradient mode - the ramp rides along as a
// tint. So the filter has a second, tint-only form for when the user switches the inversion
// off: same ramp, no backdrop read. Dropping the filter entirely there would silently take
// gradient mode's colour with it and leave flat ink text.

const vertex = `
in vec2 aPosition;
out vec2 vTextureCoord;

uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;

void main(void) {
    vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
    position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
    position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
    gl_Position = vec4(position, 0.0, 1.0);
    vTextureCoord = aPosition * (uOutputFrame.zw * uInputSize.zw);
}
`;

// Shared by both forms: everything except the backdrop read and the colour decision.
const fragmentHead = `
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform highp vec4 uInputSize;
uniform highp vec4 uOutputFrame;
uniform vec3 uInkColor;
uniform vec3 uPaperColor;
uniform float uInkLuminance;
uniform float uPaperLuminance;
uniform float uBias;
uniform vec3 uTintA;
uniform vec3 uTintB;
uniform vec3 uTintC;
uniform vec3 uTintD;
uniform float uTintAmount;
uniform float uMinContrast;

// Four-stop ramp sampled across the filter's own bounds, so the colour sweeps the whole line
// rather than repeating inside every glyph.
vec3 sampleTint(float position) {
    float scaled = clamp(position, 0.0, 1.0) * 3.0;
    if (scaled < 1.0) return mix(uTintA, uTintB, scaled);
    if (scaled < 2.0) return mix(uTintB, uTintC, scaled - 1.0);
    return mix(uTintC, uTintD, scaled - 2.0);
}

float tintPosition(vec2 uv) {
    return clamp(uv.x * uInputSize.x / max(uOutputFrame.z, 1.0), 0.0, 1.0);
}
`;

const inversionFragment = `${fragmentHead}
uniform sampler2D uBackTexture;

float backLuminance(vec2 uv) {
    vec4 back = texture(uBackTexture, uv);
    // Pixi render targets are premultiplied; undo it before reading brightness.
    vec3 straight = back.rgb / max(back.a, 1e-4);
    float lum = dot(straight, vec3(0.2126, 0.7152, 0.0722));
    // Where nothing has been drawn, the shell background shows through, which is paper.
    return mix(uPaperLuminance, lum, clamp(back.a * 3.0, 0.0, 1.0));
}

void main(void) {
    vec4 front = texture(uTexture, vTextureCoord);
    // A 5-tap average keeps fine hatch from flickering the inversion decision per pixel.
    vec2 texel = uInputSize.zw * 1.5;
    float lum = backLuminance(vTextureCoord) * 0.4
        + (backLuminance(vTextureCoord + texel)
            + backLuminance(vTextureCoord - texel)
            + backLuminance(vTextureCoord + vec2(texel.x, -texel.y))
            + backLuminance(vTextureCoord + vec2(-texel.x, texel.y))) * 0.15;

    float distanceToPaper = abs(lum - uPaperLuminance);
    float distanceToInk = abs(lum - uInkLuminance);
    // Pick the color that sits further from the backdrop so contrast never collapses,
    // whether the theme puts light ink on dark paper or the reverse.
    vec3 tone = mix(uInkColor, uPaperColor, step(distanceToInk + uBias, distanceToPaper));

    // Colour modes tint the choice first, then the contrast floor guarantees legible separation
    // against the ACTUAL backdrop pixel underneath (never flattening dark ink on light blocks to gray).
    if (uTintAmount > 0.0) {
        vec3 tint = sampleTint(tintPosition(vTextureCoord));
        float tintLuminance = max(dot(tint, vec3(0.2126, 0.7152, 0.0722)), 1e-3);
        float toneLuminance = dot(tone, vec3(0.2126, 0.7152, 0.0722));
        vec3 matched = clamp(tint * (toneLuminance / tintLuminance), 0.0, 1.0);
        tone = mix(tone, matched, uTintAmount * 0.55);
    }

    {
        float toneLum = dot(tone, vec3(0.2126, 0.7152, 0.0722));
        float d = abs(toneLum - lum);
        if (d < uMinContrast) {
            bool goBright = (1.0 - lum) >= lum;
            vec3 anchor = goBright ? vec3(0.985, 0.985, 0.992) : vec3(0.035, 0.035, 0.045);
            float anchorLum = dot(anchor, vec3(0.2126, 0.7152, 0.0722));
            float targetLum = goBright
                ? min(anchorLum, max(lum + uMinContrast, 0.88))
                : max(anchorLum, min(lum - uMinContrast, 0.14));
            float denom = max(abs(anchorLum - toneLum), 1e-3);
            float mixT = clamp(abs(targetLum - toneLum) / denom, 0.0, 1.0);
            tone = mix(tone, anchor, mixT);
            float newLum = dot(tone, vec3(0.2126, 0.7152, 0.0722));
            if (abs(newLum - lum) < uMinContrast * 0.85) {
                tone = anchor;
            }
        }
    }
    finalColor = vec4(tone * front.a, front.a);
}
`;

// The inversion switched off. No backdrop is copied, so the ramp *is* the colour: the stops
// are pushed toward the high-contrast pole away from paper so lyrics stay crisp.
const tintOnlyFragment = `${fragmentHead}
void main(void) {
    vec4 front = texture(uTexture, vTextureCoord);
    vec3 tone = uTintAmount > 0.0 ? sampleTint(tintPosition(vTextureCoord)) : uInkColor;
    {
        float paperLum = uPaperLuminance;
        float toneLum = dot(tone, vec3(0.2126, 0.7152, 0.0722));
        if (abs(toneLum - paperLum) < uMinContrast) {
            bool goBright = paperLum < 0.5;
            vec3 anchor = goBright ? vec3(0.985, 0.985, 0.992) : vec3(0.035, 0.035, 0.045);
            float anchorLum = dot(anchor, vec3(0.2126, 0.7152, 0.0722));
            float targetLum = goBright ? min(anchorLum, paperLum + uMinContrast) : max(anchorLum, paperLum - uMinContrast);
            float mixT = clamp(abs(targetLum - toneLum) / max(abs(anchorLum - toneLum), 1e-3), 0.0, 1.0);
            tone = mix(tone, anchor, mixT);
        }
    }
    finalColor = vec4(tone * front.a, front.a);
}
`;

const REC709 = { r: 0.2126, g: 0.7152, b: 0.0722 };

const toNormalizedRgb = (color, fallback) => {
    const channels = parseColorChannels(color);
    if (!channels) return fallback;
    return [channels.r / 255, channels.g / 255, channels.b / 255];
};

const luminanceOf = (rgb) => (
    rgb[0] * REC709.r + rgb[1] * REC709.g + rgb[2] * REC709.b
);

export const createTemperaDifferenceFilter = (
    pixi,
    options,
) => {
    const ink = toNormalizedRgb(options.ink, [1, 1, 1]);
    const paper = toNormalizedRgb(options.paper, [0, 0, 0]);
    const tint = options.tint && options.tint.length >= 2 ? options.tint : null;
    const stops = Array.from({ length: 4 }, (_, index) => (
        tint ? toNormalizedRgb(tint[Math.min(index, tint.length - 1)], ink) : ink
    ));
    const uniforms = new pixi.UniformGroup({
        uInkColor: { value: new Float32Array(ink), type: 'vec3<f32>' },
        uTintA: { value: new Float32Array(stops[0]), type: 'vec3<f32>' },
        uTintB: { value: new Float32Array(stops[1]), type: 'vec3<f32>' },
        uTintC: { value: new Float32Array(stops[2]), type: 'vec3<f32>' },
        uTintD: { value: new Float32Array(stops[3]), type: 'vec3<f32>' },
        uTintAmount: { value: tint ? 1 : 0, type: 'f32' },
        /* 强版画分离地板：确保在彩色/高明度构图块上文字与底层像素的明度差恒 ≥ 0.56 */
        uMinContrast: { value: 0.56, type: 'f32' },
        uPaperColor: { value: new Float32Array(paper), type: 'vec3<f32>' },
        uInkLuminance: { value: luminanceOf(ink), type: 'f32' },
        uPaperLuminance: { value: luminanceOf(paper), type: 'f32' },
        uBias: { value: (options.threshold ?? 0.5) - 0.5, type: 'f32' },
    });
    const inversion = options.inversion ?? true;
    const filter = new pixi.Filter({
        glProgram: pixi.GlProgram.from({
            vertex,
            fragment: inversion ? inversionFragment : tintOnlyFragment,
            name: inversion ? 'tempera-difference-inversion' : 'tempera-text-tint',
        }),
        // blendRequired makes Pixi snapshot the pixels already drawn beneath this filter's
        // bounds into _globalFilterBindGroup slot 3 (group 0, binding 3).
        // NOTE: For WebGL-only Filters (no gpuProgram layout), placing uBackTexture in `resources`
        // binds it in group 1 to white Texture.EMPTY permanently, masking slot 3 and turning all
        // glyphs black even over dark backdrops! Registering it on (0, 3) via addResource reads
        // the real captured backdrop every frame.
        blendRequired: inversion,
        resources: { differenceUniforms: uniforms },
        padding: 0,
        resolution: 'inherit',
    });
    if (inversion && typeof filter.addResource === 'function') {
        filter.addResource('uBackTexture', 0, 3);
    }
    return filter;
};
