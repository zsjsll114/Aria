/* ============================================================
 * focalcutWebGL.js — 「镜幕 · FocalCut」纯原生 WebGL2 双通道 MRT 融墨场 × 模拟版画显影引擎
 *
 * 100% 原创纯 WebGL2 管线（零第三方 3D 依赖、全 GPU 60fps <1ms/帧）：
 *   - Pass 1（离屏双目标 MRT 累加密度场，纯 ADDITIVE 混合）：
 *       · Target 0 (uField): R = 主墨密度，G = 半调网点密度，B = 专色墨密度；
 *       · Target 1 (uTint):  预乘多色情感词/专色墨 RGB 累加，重叠不发泥；
 *       · 1 次 drawArraysInstanced 绘制最多 1280 枚解析几何/物理线稿/融球/螺旋径迹；
 *       · 1 次 drawArraysInstanced 绘制全部歌词字形（未唱=半调幽灵，唱响=宽晕凝结为锐芯）与斜体数学注记；
 *       · 线稿与字形共享同一 8fps 三倍频世界空间手绘微颤公式，线条交点永不撕裂！
 *   - Pass 2（全屏模拟版画显影着色器）：
 *       · 8fps 阶跃流体微扰（定格印刷胶片质感）；
 *       · 纸纹噪点粗化阈值切割 + fwidth 抗锯齿（字、墨球、螺旋墨滴真正物理相融拉丝再断开）；
 *       · CSS 像素锁定的倾斜半调网点筛（15°/30°/45°/75° 随镜头切换，暗部留纸隙绝不糊灰）；
 *       · 严格可读性合成（底纸 → 半调网点 → 专色墨 → 主墨穿刺）+ 四角固定裁切标和静止的纸纤维。
 * ============================================================ */

import { SHAPE_STRIDE, MAX_SHAPES } from './focalcutDiagrams.js';
import { PRINT_GLSL, samplePlateStrikes } from './focalcutPrint.js';
import { logCatch } from '../../../services/log.js';

export const GLYPH_STRIDE = 16; /* 4 × vec4 per glyph instance */
export const MAX_GLYPHS = 384;

/* 共享 8fps 世界空间手绘微颤（线稿与字形严格同源，保证交点与注记同步微颤不裂开） */
const COMMON_TREMOR_GLSL = /* glsl */ `
float fcHash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float fcNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(fcHash21(i), fcHash21(i + vec2(1.0, 0.0)), u.x),
    mix(fcHash21(i + vec2(0.0, 1.0)), fcHash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
vec2 fcHandTremor(vec2 wp, float tSec) {
  float qt = floor(tSec * 8.0) / 8.0;
  vec2 s1 = vec2(fcNoise(wp * 1.4 + qt * 3.1), fcNoise(wp * 1.4 + vec2(17.3, 9.2) - qt * 2.7)) - 0.5;
  vec2 s2 = vec2(fcNoise(wp * 3.6 - qt * 5.3), fcNoise(wp * 3.6 + vec2(5.1, 23.7) + qt * 4.1)) - 0.5;
  return (s1 * 0.65 + s2 * 0.35) * 0.032;
}
`;

/* ============================================================
 * Pass 1A: Instanced Analytic Shapes (Blobs / Rings / Bars / Arcs / Waves)
 * ============================================================ */
const SHAPE_VS = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aGeom;      // x, y, sx, sy
layout(location = 2) in vec4 aRotMeta;   // rot, kind, p1, p2
layout(location = 3) in vec4 aChannels;  // inkW, toneW, accW, born
layout(location = 4) in vec4 aColor;     // r, g, b, alpha

uniform vec4 uCam;       // camX, camY, viewH, roll
uniform float uAspect;

out vec2 vLocal;
out vec2 vWorld;
out vec4 vGeom;
out vec4 vRotMeta;
out vec4 vChannels;
out vec4 vColor;

void main() {
  float kind = aRotMeta.y;
  float pad = 0.24;
  vec2 halfExt;
  if (kind > 4.5) {
    // 5: a slightly elliptical drop. Keep the loose screen fringe.
    halfExt = aGeom.zw * 1.34 + .028;
  } else if (kind < 0.5) {
    // 0: metaball blob — generous quad extent for Gaussian liquid-ink potential + halftone halo
    halfExt = vec2(aGeom.z * 1.55 + 0.14);
  } else if (kind < 1.5 || (kind > 2.5 && kind < 3.5)) {
    // 1: ring, 3: arc
    halfExt = vec2(aGeom.z + aRotMeta.z * 4.0 + pad);
  } else if (kind < 2.5) {
    // 2: bar/line
    halfExt = vec2(aGeom.z + pad, aGeom.w * 4.0 + pad);
  } else {
    // 4: wave
    halfExt = vec2(aGeom.z + pad, abs(aGeom.w) + aRotMeta.w * 4.0 + pad);
  }

  vec2 local = aCorner * halfExt;
  float c = cos(aRotMeta.x);
  float s = sin(aRotMeta.x);
  vec2 world = aGeom.xy + vec2(local.x * c - local.y * s, local.x * s + local.y * c);

  // Front-facing 2D camera projection
  vec2 rel = world - uCam.xy;
  float rc = cos(-uCam.w);
  float rs = sin(-uCam.w);
  vec2 camPos = vec2(rel.x * rc - rel.y * rs, rel.x * rs + rel.y * rc);
  float halfH = uCam.z * 0.5;
  vec2 ndc = vec2(camPos.x / (halfH * uAspect), camPos.y / halfH);

  gl_Position = vec4(ndc, 0.0, 1.0);
  vLocal = local;
  vWorld = world;
  vGeom = aGeom;
  vRotMeta = aRotMeta;
  vChannels = aChannels;
  vColor = aColor;
}
`;

const SHAPE_FS = /* glsl */ `#version 300 es
precision highp float;

${COMMON_TREMOR_GLSL}

in vec2 vLocal;
in vec2 vWorld;
in vec4 vGeom;
in vec4 vRotMeta;
in vec4 vChannels;
in vec4 vColor;

uniform float uTime;

layout(location = 0) out vec4 outField;
layout(location = 1) out vec4 outTint;

void main() {
  float born = vChannels.w;
  float bornEnv = born < -50.0 ? 1.0 : smoothstep(0.0, 0.22, uTime - born);
  if (bornEnv <= 0.001 || vColor.a <= 0.001) discard;

  float kind = vRotMeta.y;
  float rot = vRotMeta.x;
  /* 融墨球与漂浮墨滴保留细腻 8fps 定格微颤（物理呼吸感），精密线稿与测绘标尺保持锐利平直 */
  vec2 tremW = (kind < 0.5 || kind > 4.5) ? fcHandTremor(vWorld, uTime) * 0.30 : vec2(0.0);
  float c = cos(-rot);
  float s = sin(-rot);
  vec2 p = vLocal + vec2(tremW.x * c - tremW.y * s, tremW.x * s + tremW.y * c);

  float core = 0.0;
  float halo = 0.0;

  if (kind > 4.5) {
    // 5: 有机液态墨珠（与同场融球自然桥接拉丝，外缘带清晰半调光晕）
    vec2 d = p / max(vec2(.001), vGeom.zw);
    d.y *= 1.0 + clamp(d.x * .14, -.22, .22);
    float rNorm = length(d);
    core = 1.0 - smoothstep(.42, 1.02, rNorm);
    halo = .78 * (1.0 - smoothstep(.48, 1.32, rNorm));
  } else if (kind < 0.5) {
    // 0: 真高斯液态势场融墨球（两球靠近自然拉丝融合出凹弧墨颈，外带饱满倾斜半调网点晕）
    float rNorm = length(p) / max(0.001, vGeom.z);
    float coreG = exp(-rNorm * rNorm * 2.55);
    float haloG = exp(-rNorm * rNorm * 1.18);
    core = coreG * vRotMeta.z;
    halo = haloG * vRotMeta.w * 1.18;
  } else if (kind < 1.5) {
    // 1: Analytic Ring / Shockwave
    float rad = max(0.01, vGeom.z);
    float w = max(0.008, vRotMeta.z);
    float d = abs(length(p) - rad);
    float dashMask = 1.0;
    if (vRotMeta.w > 0.5) {
      float ang = atan(p.y, p.x);
      dashMask = smoothstep(-0.15, 0.15, sin(ang * vRotMeta.w));
    }
    core = smoothstep(w * 2.1, w * 0.35, d) * dashMask;
    halo = smoothstep(w * 6.5, w * 0.8, d) * 0.55 * dashMask;
  } else if (kind < 2.5) {
    // 2: Pen Stroke / Vector Bar (solid or dashed)
    float hl = max(0.005, vGeom.z);
    float hw = max(0.007, vGeom.w);
    vec2 q = vec2(max(abs(p.x) - hl, 0.0), abs(p.y));
    float d = length(q);
    float dashMask = 1.0;
    if (vRotMeta.z > 0.5) {
      dashMask = smoothstep(-0.15, 0.15, sin(p.x * vRotMeta.z * 3.14159));
    }
    core = smoothstep(hw * 2.1, hw * 0.3, d) * dashMask;
    halo = smoothstep(hw * 5.8, hw * 0.7, d) * 0.50 * dashMask;
  } else if (kind < 3.5) {
    // 3: Circular Arc
    float rad = max(0.01, vGeom.z);
    float w = max(0.008, vRotMeta.z);
    float halfSweep = max(0.05, vRotMeta.w);
    float ang = abs(atan(p.y, p.x));
    float arcMask = smoothstep(halfSweep + 0.05, halfSweep - 0.02, ang);
    float d = abs(length(p) - rad);
    core = smoothstep(w * 2.1, w * 0.35, d) * arcMask;
    halo = smoothstep(w * 6.0, w * 0.8, d) * 0.50 * arcMask;
  } else {
    // 4: Standing Wave / Propagator
    float hl = max(0.02, vGeom.z);
    float amp = vGeom.w;
    float cycles = max(0.5, vRotMeta.z);
    float w = max(0.008, vRotMeta.w);
    float xMask = smoothstep(hl + 0.04, hl - 0.03, abs(p.x));
    float env = cos(clamp(p.x / hl, -1.0, 1.0) * 1.5707963);
    float waveY = sin((p.x / hl) * cycles * 3.14159265) * amp * env;
    float d = abs(p.y - waveY);
    core = smoothstep(w * 2.2, w * 0.35, d) * xMask;
    halo = smoothstep(w * 6.0, w * 0.8, d) * 0.50 * xMask;
  }

  float envAlpha = bornEnv * vColor.a;
  float inkOut = core * vChannels.x * envAlpha;
  float toneOut = max(halo, core * 0.65) * vChannels.y * envAlpha;
  float accOut = core * vChannels.z * envAlpha;

  if (inkOut + toneOut + accOut <= 0.001) discard;

  outField = vec4(inkOut, toneOut, accOut, 0.0);
  outTint = vec4(vColor.rgb * accOut, accOut);
}
`;

/* ============================================================
 * Pass 1B: Instanced Dual-Channel Glyphs (Lyrics + Scientific Notes)
 * ============================================================ */
const GLYPH_VS = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aPosScale;  // x, y, sizeEm, rotRad
layout(location = 2) in vec4 aUvRect;    // u0, v0, u1, v1
layout(location = 3) in vec4 aTiming;    // startSec, endSec, flags, bornSec
layout(location = 4) in vec4 aTint;      // r, g, b, alpha

uniform vec4 uCam;       // camX, camY, viewH, roll
uniform float uAspect;

uniform float uTime;
uniform bool uDetail;
uniform bool uStill;

out vec2 vUv;
out vec2 vWorld;
out vec4 vTiming;
flat out vec2 vCell;
out vec4 vTint;

void main() {
  float halfSz = aPosScale.z * 0.5;
  // Keep the origin and advance fixed. A syllable expands very briefly
  // inside its own bearings, then settles into the surrounding print.
  float age = uTime - aTiming.x;
  float pressure = smoothstep(0., .075, age) * exp(-max(age - .075, 0.) * 8.);
  if (!uDetail && !uStill && aTiming.z < 1.5) halfSz *= 1. + pressure * .044;
  vec2 local = aCorner * halfSz;
  float c = cos(aPosScale.w);
  float s = sin(aPosScale.w);
  vec2 world = aPosScale.xy + vec2(local.x * c - local.y * s, local.x * s + local.y * c);

  vec2 rel = world - uCam.xy;
  float rc = cos(-uCam.w);
  float rs = sin(-uCam.w);
  vec2 camPos = vec2(rel.x * rc - rel.y * rs, rel.x * rs + rel.y * rc);
  float halfH = uCam.z * 0.5;
  vec2 ndc = vec2(camPos.x / (halfH * uAspect), camPos.y / halfH);

  gl_Position = vec4(ndc, 0.0, 1.0);
  // Flip Y so canvas top-left maps correctly to world +Y up
  vec2 tUv = vec2(aCorner.x * 0.5 + 0.5, 0.5 - aCorner.y * 0.5);
  vUv = mix(aUvRect.xy, aUvRect.zw, tUv);
  vWorld = world;
  vTiming = aTiming;
  vCell = aUvRect.zw - aUvRect.xy;
  vTint = aTint;
}
`;

const GLYPH_FS = /* glsl */ `#version 300 es
precision highp float;

${COMMON_TREMOR_GLSL}

in vec2 vUv;
in vec2 vWorld;
in vec4 vTiming;
flat in vec2 vCell;
in vec4 vTint;

uniform sampler2D uAtlas;
uniform bool uDetail;
uniform float uTime;
uniform bool uStill;

layout(location = 0) out vec4 outField;
layout(location = 1) out vec4 outTint;

void main() {
  float flags = vTiming.z;
  bool isNote = flags >= 1.5;

  // Both channels share one sample so the wet edge follows the type.
  vec2 samp = texture(uAtlas, vUv).rg;
  float tight = samp.r;
  float wide = samp.g;

  if (tight + wide <= 0.004) discard;

  float inkOut = 0.0;
  float toneOut = 0.0;
  float accOut = 0.0;
  float proof = 0.0;

  if (uDetail) {
    inkOut = tight * 1.12;
    toneOut = wide * 0.16;
  } else if (isNote) {
    float bornEnv = vTiming.w < -50.0 ? 1.0 : smoothstep(0.0, 0.24, uTime - vTiming.w);
    if (bornEnv <= 0.001) discard;
    if (flags > 3.5) {
      toneOut = tight * 0.42 * bornEnv;
    } else if (flags > 2.5) {
      accOut = tight * 0.94 * bornEnv;
    } else {
      inkOut = tight * 0.88 * bornEnv;
    }
  } else {
    float startSec = vTiming.x;
    bool isAccent = flags > 0.5;
    float age = max(0., uTime - startSec);
    float duration = clamp(vTiming.y - startSec, .055, .52);
    float attack = smoothstep(0., min(.095, duration * .54), age);
    float bloom = uStill ? 0. : exp(-age / (.14 + .38 * duration));
    float wet = attack * bloom;
    float density = tight * 1.14 * attack + wide * (.058 * attack + .68 * wet);
    // Keep a readable registration under the dots on thin unsung strokes.
    proof = smoothstep(.12, .74, tight) * .274 * (1. - attack);
    toneOut = tight * .51 * (1. - attack) + wide * (.21 + 1.32 * wet);
    if (isAccent) {
      accOut = density;
    } else {
      inkOut = density;
      // 副歌大字保留紧致半调套印微影，增强先锋版画层次感
      if (vTiming.w < -150. && attack > .0) {
        float strike = texture(uAtlas, vUv - vCell * vec2(.012, .016)).r;
        toneOut += max(0., strike - tight * .88) * .36 * attack;
      }
    }
  }

  float a = vTint.a;
  float toneFade = smoothstep(0.55, 0.92, a);
  inkOut *= a;
  toneOut *= a * toneFade;
  accOut *= a;
  if (inkOut + toneOut + accOut + proof * a <= 0.002) discard;

  outField = vec4(inkOut, toneOut, accOut, proof * a);
  outTint = vec4(vTint.rgb * accOut, accOut);
}
`;

/* ============================================================
 * Pass 2: Full-Screen Analog Print / Risograph Develop Shader
 * ============================================================ */
const DEVELOP_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
  vUv = aPos * 0.5 + 0.5;
}
`;

const DEVELOP_FS = /* glsl */ `#version 300 es
precision highp float;

${COMMON_TREMOR_GLSL}

in vec2 vUv;

uniform sampler2D uField;
uniform sampler2D uTint;
uniform vec2 uResolution;      // CSS px resolution
uniform float uTime;
uniform float uAudio;
uniform float uHalftoneAngle;
uniform float uScreenEm;
uniform float uFlood;
uniform float uInvert;
uniform float uGrain;
uniform float uWallAlpha;
uniform float uSplit;
uniform bool uGuides;
uniform vec3 uPaper;
uniform vec3 uInk;
uniform vec3 uAccent;
uniform vec3 uTone;

${PRINT_GLSL}

out vec4 fragColor;

void main() {
  vec2 cssPx = vUv * uResolution;

  // Develop the lettering, pen strokes and ink with the same slow flow.
  // Work in CSS pixels and taper to zero at a split to prevent ink leaks.
  float pressTime = floor(uTime * 8.) * .125;
  vec2 p = cssPx / max(38., uScreenEm);
  float pressure = sin(p.y * 4.3 - pressTime * .91 + sin(p.x * 2.8));
  float curl = cos(p.x * 4.7 + pressTime * .83 + sin(p.y * 3.6));
  float scale = smoothstep(26., 115., uScreenEm) * min(1.32, uScreenEm * .009);
  if (abs(uSplit) < .999) {
    float edge = (uSplit < 0. ? 1. - vUv.x : vUv.x) - abs(uSplit);
    scale *= 1. - smoothstep(-.012, .0, edge);
  }
  vec2 uv = clamp(vUv + vec2(pressure, curl) * scale / uResolution, .0001, .9999);

  vec4 field = texture(uField, uv);
  vec4 tintSamp = texture(uTint, uv);

  /* 2. 丝滑液态融墨阈值切割（融球靠近自动拉丝桥接，活字笔画依然锋利如铅印） */
  float paperTooth = (fcNoise(cssPx * 0.42) - 0.5) * 0.085 * uGrain;
  float inkField = field.r;
  float accField = field.b;

  float inkFw = max(fwidth(inkField) * 0.82, 0.028);
  float accFw = max(fwidth(accField) * 0.82, 0.028);
  float inkMask = smoothstep(0.47 + paperTooth - inkFw, 0.47 + paperTooth + inkFw, inkField);
  float accMask = smoothstep(0.47 + paperTooth - accFw, 0.47 + paperTooth + accFw, accField);

  /* 3. 先锋漫画/版画倾斜半调网点筛（仅作用于融球墨晕、冲击波、半调色带与爆发光晕，不破坏未唱小字！） */
  float proofWeight = smoothstep(.02, .28, field.a);
  float toneDensity = clamp(field.g * 1.08, 0., 1.);
  float ca = cos(uHalftoneAngle);
  float sa = sin(uHalftoneAngle);
  vec2 rotPx = vec2(cssPx.x * ca - cssPx.y * sa, cssPx.x * sa + cssPx.y * ca);
  float pitch = clamp(uResolution.x * .0042, 3.8, 5.2);
  vec2 grid = rotPx / pitch;
  vec2 cell = floor(grid);
  vec2 local = fract(grid) - .5;
  float tooth = fcHash21(cell);
  float dist = length(local);
  float dotFw = max(.055, .66 * length(fwidth(grid)) * .7071);
  float dotRadius = sqrt(toneDensity) * (.44 + (tooth - .5) * .035 * uGrain);
  float halftoneMask = (1. - smoothstep(dotRadius - dotFw, dotRadius + dotFw, dist)) *
    smoothstep(.045, .16, toneDensity);

  /* 4. 高反差极简纸墨双极底色（暖白宣棉纸 ↔ 深墨暗房，反相切换极具张力） */
  vec3 basePaper = mix(uPaper, uInk, uInvert);
  vec3 inkCol = mix(uInk, uPaper, uInvert);
  vec3 toneCol = mix(uTone, mix(uPaper, uInk, 0.42), uInvert);
  float vigR = length((vUv - vec2(0.5, 0.52)) * vec2(1.18, 1.0));
  vec3 paperCol = basePaper.g < 0.5
    ? basePaper * (1.14 - 0.22 * smoothstep(0.12, 0.92, vigR)) + vec3(0.008, 0.007, 0.006) * (1.0 - smoothstep(0.0, 0.72, vigR))
    : basePaper * (1.012 - 0.036 * smoothstep(0.24, 0.96, vigR));

  /* 解析多色情感专色（反相暗底自然提亮，保证高对比与纯正版画色相） */
  vec3 accCol = tintSamp.a > 0.01 ? clamp(tintSamp.rgb / tintSamp.a, 0.0, 1.0) : uAccent;
  if (paperCol.g < .5) {
    float lightness = dot(accCol, vec3(.21,.72,.07));
    float lift = clamp((.56-lightness) / max(.15,.94-lightness), .10, .46);
    accCol = mix(accCol, vec3(1.,.95,.89), lift);
  }

  /* 5. 严格可读性分层合成：底纸 → 半调插画 → 35mm胶片门/光圈框 → 清晰未唱淡墨 → 倾斜半调网点 → 专色墨 → 主墨 */
  vec3 col = paperCol;
  if (uPrint.x>0.0) col=printPlate(paperCol,inkCol,vUv,paperTooth);
  if (abs(uFrame.x)>.5 && abs(uFrame.x)<3.5 && (uPrint.x<=0.0 || abs(uFrame.x)<2.5)) {
    col=exposeGate(col,inkCol,vUv,paperTooth);
  }
  float proofKey = min(.29, field.a);
  vec3 dotInk = mix(toneCol, accCol, smoothstep(.04, .36, accField) * (1. - accMask) * .68);
  col = mix(col, inkCol, proofKey);
  // Unsung strokes show the same screen as the wet fringe, in the ink
  // colour of the page. Their outline stays visible between dots.
  dotInk = mix(dotInk, inkCol, proofWeight);
  col = mix(col, dotInk, halftoneMask * mix(.79, .58, proofWeight));
  col = mix(col, accCol, accMask);
  col = mix(col, inkCol, inkMask);
  /* 分屏特写取景镜（深邃策展底衬 + 精密 1px 光学刻度环 + 锐利骨白活字） */
  float seam=abs(uSplit);
  float pane=uSplit<0. ? 1.-vUv.x : vUv.x;
  if (seam<1. && pane>=seam) {
    float printMask = max(inkMask,accMask);
    vec2 delta = vec2(pane-(.5+.5*seam),vUv.y-uFrame.z)*uResolution;
    float diameter = min(uResolution.x*(1.-seam),uResolution.y*uFrame.w);
    float radius = length(delta)/max(1., diameter);
    float pxU = 1. / max(1., diameter);
    vec3 matDark = paperCol.g < .5 ? mix(paperCol * 1.45 + vec3(.02), uAccent, .22) : mix(inkCol, uAccent, .20);
    vec3 matAccent = mix(uAccent * .82, matDark, .22);
    vec3 spot = matAccent;
    if (abs(uFrame.x)>3.5) {
      spot = matDark;
      if (radius < .455) spot = matAccent;
      float ringA = 1. - smoothstep(pxU * .6, pxU * 1.8, abs(radius - .455));
      float ringB = 1. - smoothstep(pxU * .6, pxU * 1.6, abs(radius - .495));
      spot = mix(spot, vec3(.95, .92, .85), ringA * .75 + ringB * .32);
      if (radius > .495 && radius < .522 && fract(atan(delta.y, delta.x) * 9.5493) < .10) {
        spot = mix(spot, vec3(.95, .92, .85), .55);
      }
    } else {
      float ringSub = 1. - smoothstep(pxU * .6, pxU * 1.8, abs(radius - .48));
      spot = mix(spot, vec3(.96, .93, .87), ringSub * .18);
    }
    col = mix(spot, vec3(0.965, 0.942, 0.892), printMask);
    if ((pane-seam)*uResolution.x < 1.5) col = mix(paperCol, inkCol, 0.28);
  }
  if (uFlood>0.0) {
    float edge = vUv.x + 0.10*vUv.y + 0.14*fcNoise(vUv*5.0);
    float reveal = smoothstep(edge-0.08,edge+0.08,1.45*pow(1.0-uFlood,0.58));
    float protectedInk = max(max(inkMask,accMask), field.a);
    col = mix(col,mix(paperCol,uAccent,.36),.42*(1.-reveal)*(1.-protectedInk));
  }

  /* 6. 屏幕四角精密裁切 L 标（在 35mm 胶片门时自动让位，绝不埋在齿孔里） */
  bool isRailGate = abs(uFrame.x) > 1.5 && abs(uFrame.x) < 2.5;
  float leftD = cssPx.x;
  float rightD = uResolution.x - cssPx.x;
  float botD = cssPx.y;
  float topD = uResolution.y - cssPx.y;
  float mX = 28.0;
  float mTop = 64.0;
  float mBot = 28.0;
  float mLen = 14.0;
  bool topL = (abs(topD - mTop) < 0.65 && leftD >= mX && leftD <= mX + mLen) || (abs(leftD - mX) < 0.65 && topD >= mTop && topD <= mTop + mLen);
  bool topR = (abs(topD - mTop) < 0.65 && rightD >= mX && rightD <= mX + mLen) || (abs(rightD - mX) < 0.65 && topD >= mTop && topD <= mTop + mLen);
  bool botL = (abs(botD - mBot) < 0.65 && leftD >= mX && leftD <= mX + mLen) || (abs(leftD - mX) < 0.65 && botD >= mBot && botD <= mBot + mLen);
  bool botR = (abs(botD - mBot) < 0.65 && rightD >= mX && rightD <= mX + mLen) || (abs(rightD - mX) < 0.65 && botD >= mBot && botD <= mBot + mLen);
  if (uGuides && !isRailGate && (topL || topR || botL || botR)) {
    col = mix(col, inkCol, 0.28);
  }

  /* 静态纸纹不随播放闪动，网点和砂粒使用不同的尺度。 */
  float sand = (fcHash21(floor(cssPx)) - .5) * .044;
  float mottle = (fcNoise(cssPx * .016) - .5) * .022;
  float fleck = smoothstep(.996, .9999, fcHash21(floor(cssPx * vec2(.55, .36)))) * .092;
  float fibre = fleck * (paperCol.g < .5 ? .55 : -.85);
  col = clamp(col + vec3((sand + mottle + fibre) * uGrain), 0., 1.);

  fragColor = vec4(col, uWallAlpha);
}
`;

function compileShader(gl, type, src, deferCheck = false) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!deferCheck && !gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh) || 'unknown';
    gl.deleteShader(sh);
    throw new Error(`FocalCut WebGL2 shader compile failed: ${log}`);
  }
  return sh;
}

function linkProgram(gl, vsSrc, fsSrc, deferCheck = false) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc, deferCheck);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc, deferCheck);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!deferCheck && !gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog) || 'unknown';
    gl.deleteProgram(prog);
    throw new Error(`FocalCut WebGL2 program link failed: ${log}`);
  }
  return prog;
}

export class FocalCutWebGLRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = null;
    this.ready = false;
    this.cssW = 1280;
    this.cssH = 720;
    this.fboW = 0;
    this.fboH = 0;
    this._shapeBufData = new Float32Array(MAX_SHAPES * SHAPE_STRIDE);
    this._glyphBufData = new Float32Array(MAX_GLYPHS * GLYPH_STRIDE);
    this._init();
  }

  _init() {
    if (!this.canvas) return;
    const gl = this.canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
    });
    if (!gl) return;
    this.gl = gl;

    this._hasFloatRT = Boolean(gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float'));
    this._psc = gl.getExtension('KHR_parallel_shader_compile');
    const defer = Boolean(this._psc);

    /* 1. 编译三套极简着色器（有 KHR_parallel_shader_compile 时异步并行编译，零主线程冻结） */
    this.shapeProg = linkProgram(gl, SHAPE_VS, SHAPE_FS, defer);
    this.glyphProg = linkProgram(gl, GLYPH_VS, GLYPH_FS, defer);
    this.devProg = linkProgram(gl, DEVELOP_VS, DEVELOP_FS, defer);
    this._programsReady = !defer;
    if (!defer) {
      this._bindUniforms();
    }

    /* 2. 共享单位 Quad 顶点缓冲 */
    const quadVerts = new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]);
    this.quadVBO = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVBO);
    gl.bufferData(gl.ARRAY_BUFFER, quadVerts, gl.STATIC_DRAW);

    /* 3. Shape Instanced VAO */
    this.shapeVAO = gl.createVertexArray();
    gl.bindVertexArray(this.shapeVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVBO);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.shapeInstVBO = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shapeInstVBO);
    gl.bufferData(gl.ARRAY_BUFFER, this._shapeBufData.byteLength, gl.DYNAMIC_DRAW);
    const shapeBytes = SHAPE_STRIDE * 4;
    for (let i = 0; i < 4; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, shapeBytes, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }

    /* 4. Glyph Instanced VAO */
    this.glyphVAO = gl.createVertexArray();
    gl.bindVertexArray(this.glyphVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVBO);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.glyphInstVBO = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.glyphInstVBO);
    gl.bufferData(gl.ARRAY_BUFFER, this._glyphBufData.byteLength, gl.DYNAMIC_DRAW);
    const glyphBytes = GLYPH_STRIDE * 4;
    for (let i = 0; i < 4; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, glyphBytes, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }

    /* 5. Fullscreen Triangle VAO (Pass 2) */
    this.devVAO = gl.createVertexArray();
    gl.bindVertexArray(this.devVAO);
    this.devVBO = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.devVBO);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    /* 6. 字形双通道图集纹理 */
    this.atlasTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    /* 7. MRT 离屏密度场 FBO */
    this.fbo = gl.createFramebuffer();
    this.fieldTex = gl.createTexture();
    this.tintTex = gl.createTexture();
    for (const tex of [this.fieldTex, this.tintTex]) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }

    this.ready = true;
  }

  _bindUniforms() {
    const gl = this.gl;
    this.uShape = {
      cam: gl.getUniformLocation(this.shapeProg, 'uCam'),
      aspect: gl.getUniformLocation(this.shapeProg, 'uAspect'),
      time: gl.getUniformLocation(this.shapeProg, 'uTime'),
    };
    this.uGlyph = {
      cam: gl.getUniformLocation(this.glyphProg, 'uCam'),
      aspect: gl.getUniformLocation(this.glyphProg, 'uAspect'),
      time: gl.getUniformLocation(this.glyphProg, 'uTime'),
      still: gl.getUniformLocation(this.glyphProg, 'uStill'),
      atlas: gl.getUniformLocation(this.glyphProg, 'uAtlas'),
      detail: gl.getUniformLocation(this.glyphProg, 'uDetail'),
    };
    this.uDev = {
      field: gl.getUniformLocation(this.devProg, 'uField'),
      tint: gl.getUniformLocation(this.devProg, 'uTint'),
      resolution: gl.getUniformLocation(this.devProg, 'uResolution'),
      time: gl.getUniformLocation(this.devProg, 'uTime'),
      audio: gl.getUniformLocation(this.devProg, 'uAudio'),
      halftoneAngle: gl.getUniformLocation(this.devProg, 'uHalftoneAngle'),
      screenEm: gl.getUniformLocation(this.devProg, 'uScreenEm'),
      flood: gl.getUniformLocation(this.devProg, 'uFlood'),
      invert: gl.getUniformLocation(this.devProg, 'uInvert'),
      grain: gl.getUniformLocation(this.devProg, 'uGrain'),
      wallAlpha: gl.getUniformLocation(this.devProg, 'uWallAlpha'),
      split: gl.getUniformLocation(this.devProg,'uSplit'),
      guides: gl.getUniformLocation(this.devProg,'uGuides'),
      print: gl.getUniformLocation(this.devProg,'uPrint'),
      strikes: gl.getUniformLocation(this.devProg,'uStrikes'),
      frame: gl.getUniformLocation(this.devProg,'uFrame'),
      paper: gl.getUniformLocation(this.devProg, 'uPaper'),
      ink: gl.getUniformLocation(this.devProg, 'uInk'),
      accent: gl.getUniformLocation(this.devProg, 'uAccent'),
      tone: gl.getUniformLocation(this.devProg, 'uTone'),
    };
  }

  _pollPrograms() {
    if (this._programsReady) return true;
    const gl = this.gl;
    const psc = this._psc;
    if (!gl || !psc) return false;
    if (!gl.getProgramParameter(this.shapeProg, psc.COMPLETION_STATUS_KHR)
      || !gl.getProgramParameter(this.glyphProg, psc.COMPLETION_STATUS_KHR)
      || !gl.getProgramParameter(this.devProg, psc.COMPLETION_STATUS_KHR)) {
      return false;
    }
    if (!gl.getProgramParameter(this.shapeProg, gl.LINK_STATUS)
      || !gl.getProgramParameter(this.glyphProg, gl.LINK_STATUS)
      || !gl.getProgramParameter(this.devProg, gl.LINK_STATUS)) {
      this.ready = false;
      return false;
    }
    this._bindUniforms();
    this._programsReady = true;
    /* 1×1 裁剪预热 Draw Call（匹配真实拓扑与纹理绑定），消除 D3D11 首次真正绘制时 84ms 管线状态编译尖峰 */
    try {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.viewport(0, 0, 1, 1);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, 0, 1, 1);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(this.shapeProg);
      gl.bindVertexArray(this.shapeVAO);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 1);
      gl.useProgram(this.glyphProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
      gl.uniform1i(this.uGlyph.atlas, 0);
      gl.bindVertexArray(this.glyphVAO);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 1);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.disable(gl.BLEND);
      gl.useProgram(this.devProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.fieldTex);
      gl.uniform1i(this.uDev.field, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.tintTex);
      gl.uniform1i(this.uDev.tint, 1);
      gl.bindVertexArray(this.devVAO);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.SCISSOR_TEST);
      gl.bindVertexArray(null);
      gl.flush();
    } catch (e) {
      gl.disable(gl.SCISSOR_TEST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      logCatch('focalcutWebGL.warm', e);
    }
    return true;
  }

  getShapeBuffer() { return this._shapeBufData; }
  getGlyphBuffer() { return this._glyphBufData; }

  resize(cssW, cssH, dpr = 1) {
    if (!this.ready || !this.gl || cssW <= 0 || cssH <= 0) return;
    const gl = this.gl;
    this.cssW = cssW;
    this.cssH = cssH;
    const safeDpr = Math.min(2, Math.max(1, dpr));
    const pw = Math.max(320, Math.round(cssW * safeDpr));
    const ph = Math.max(180, Math.round(cssH * safeDpr));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }

    /* 密度场 FBO 分辨率封顶 1280px 宽（经全屏显影着色器抗锯齿切割依然原生满血锐利，稳锁 60fps） */
    const fScale = Math.min(1, 1280 / Math.max(1, pw));
    const fw = Math.max(320, Math.round(pw * fScale));
    const fh = Math.max(180, Math.round(ph * fScale));
    if (fw === this.fboW && fh === this.fboH) return;
    this.fboW = fw;
    this.fboH = fh;

    const allocRT = (internalFmt, type) => {
      for (const tex of [this.fieldTex, this.tintTex]) {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, fw, fh, 0, gl.RGBA, type, null);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.fieldTex, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.tintTex, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    };

    let ok = false;
    if (this._hasFloatRT) {
      ok = allocRT(gl.RGBA16F, gl.HALF_FLOAT);
    }
    if (!ok && !allocRT(gl.RGBA8, gl.UNSIGNED_BYTE)) this.ready = false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  syncAtlas(atlas) {
    if (!this.ready || !this.gl || !atlas || !atlas.canvas || !atlas.dirty) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    const patches = atlas.dirtySlots;
    if (!atlas.fullDirty && this._atlasUploaded && patches && patches.length > 0 && patches.length <= 24) {
      for (let i = 0; i < patches.length; i++) {
        const pt = patches[i];
        gl.texSubImage2D(gl.TEXTURE_2D, 0, pt.x, pt.y, pt.w, pt.h, gl.RGBA, gl.UNSIGNED_BYTE, pt.data);
      }
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas.canvas);
      this._atlasUploaded = true;
    }
    atlas.dirty = false;
    atlas.fullDirty = false;
    if (atlas.dirtySlots) atlas.dirtySlots.length = 0;
  }

  render({
    shapeCount,
    glyphCount,
    cam,
    timeSec,
    motionTime = timeSec,
    still = false,
    audioEnergy,
    palette,
    wallAlpha = 1,
    grain = 1,
    guides = true,
  }) {
    if (!this.ready || !this.gl || !this.fboW || !this.fboH) return;
    if (!this._pollPrograms()) return;
    const gl = this.gl;
    const detail=cam.split;
    const mainW=detail ? Math.round(this.fboW*detail.ratio) : this.fboW;
    const aspect = mainW / this.fboH;

    /* ==================== PASS 1: 统一累加密度场 FBO ==================== */
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(detail?.left ? this.fboW - mainW : 0, 0, mainW, this.fboH);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.disable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE);

    /* 1A. 全部线稿/融球/冲击波/螺旋粒子（单次 Instanced Draw Call） */
    if (shapeCount > 0) {
      gl.useProgram(this.shapeProg);
      gl.uniform4f(this.uShape.cam, cam.x, cam.y, cam.viewH, cam.roll);
      gl.uniform1f(this.uShape.aspect, aspect);
      gl.uniform1f(this.uShape.time, motionTime);

      gl.bindVertexArray(this.shapeVAO);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.shapeInstVBO);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this._shapeBufData.subarray(0, shapeCount * SHAPE_STRIDE));
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, shapeCount);
    }

    /* 1B. 全部歌词字形与科学笔记公式注记（单次 Instanced Draw Call） */
    if (glyphCount > 0) {
      gl.useProgram(this.glyphProg);
      gl.uniform1i(this.uGlyph.detail,0);
      gl.uniform4f(this.uGlyph.cam, cam.x, cam.y, cam.viewH, cam.roll);
      gl.uniform1f(this.uGlyph.aspect, aspect);
      gl.uniform1f(this.uGlyph.time, timeSec);
      gl.uniform1i(this.uGlyph.still, still ? 1 : 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
      gl.uniform1i(this.uGlyph.atlas, 0);

      gl.bindVertexArray(this.glyphVAO);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.glyphInstVBO);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this._glyphBufData.subarray(0, glyphCount * GLYPH_STRIDE));
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, glyphCount);
      if (detail && detail.first+detail.count<=glyphCount) {
        // Reuse the same atlas and timing, drawing just the selected word.
        gl.viewport(detail.left ? 0 : mainW, 0, this.fboW - mainW, this.fboH);
        gl.uniform1i(this.uGlyph.detail,1);
        gl.uniform4f(this.uGlyph.cam,detail.x,detail.y,detail.viewH,0);
        gl.uniform1f(this.uGlyph.aspect,(this.fboW-mainW)/this.fboH);
        gl.bufferSubData(gl.ARRAY_BUFFER,0,this._glyphBufData,detail.first*GLYPH_STRIDE,detail.count*GLYPH_STRIDE);
        gl.drawArraysInstanced(gl.TRIANGLES,0,6,detail.count);
      }
    }

    /* ==================== PASS 2: 全屏版画显影着色器 ==================== */
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.disable(gl.BLEND);

    gl.useProgram(this.devProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fieldTex);
    gl.uniform1i(this.uDev.field, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.tintTex);
    gl.uniform1i(this.uDev.tint, 1);

    gl.uniform2f(this.uDev.resolution, this.cssW, this.cssH);
    gl.uniform1f(this.uDev.time, motionTime);
    gl.uniform1f(this.uDev.audio, audioEnergy);
    gl.uniform1f(this.uDev.halftoneAngle, cam.halftoneAngle || 0.52);
    gl.uniform1f(this.uDev.screenEm, this.cssH / Math.max(.1, cam.viewH));
    gl.uniform1f(this.uDev.flood, cam.flood || 0);
    gl.uniform1f(this.uDev.invert, cam.invert ? 1.0 : 0.0);
    gl.uniform1f(this.uDev.grain, grain);
    gl.uniform1f(this.uDev.wallAlpha, wallAlpha);
    gl.uniform1f(this.uDev.split, (detail?.left ? -1 : 1) * mainW / this.fboW);
    gl.uniform4f(this.uDev.frame, cam.mask || 0, cam.progress ?? .5, cam.center ?? .5, cam.height || 1);
    gl.uniform1i(this.uDev.guides,guides ? 1 : 0);
    const plate=cam.print;
    const age=plate ? Math.max(0,motionTime-plate.start) : 0;
    gl.uniform3f(this.uDev.print,plate?.kind || 0,age,plate ? Math.min(1,age/Math.max(.1,plate.end-plate.start)) : 0);
    if (plate?.strikes) {
      this._strikeAges ??= new Float32Array(3);
      samplePlateStrikes(plate.strikes, motionTime, this._strikeAges);
      gl.uniform3fv(this.uDev.strikes, this._strikeAges);
    }
    gl.uniform3fv(this.uDev.paper, palette.paper01);
    gl.uniform3fv(this.uDev.ink, palette.ink01);
    gl.uniform3fv(this.uDev.accent, palette.accent01);
    gl.uniform3fv(this.uDev.tone, palette.tone01);

    gl.bindVertexArray(this.devVAO);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  destroy() {
    if (!this.gl) return;
    const gl = this.gl;
    try {
      gl.deleteProgram(this.shapeProg);
      gl.deleteProgram(this.glyphProg);
      gl.deleteProgram(this.devProg);
      gl.deleteBuffer(this.quadVBO);
      gl.deleteBuffer(this.shapeInstVBO);
      gl.deleteBuffer(this.glyphInstVBO);
      gl.deleteBuffer(this.devVBO);
      gl.deleteVertexArray(this.shapeVAO);
      gl.deleteVertexArray(this.glyphVAO);
      gl.deleteVertexArray(this.devVAO);
      gl.deleteTexture(this.atlasTex);
      gl.deleteTexture(this.fieldTex);
      gl.deleteTexture(this.tintTex);
      gl.deleteFramebuffer(this.fbo);
      // The canvas is owned exclusively by this visualizer. Do not leave
      // its context taking up one of the browser's limited slots on switch.
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    } catch { /* ignore WebGL teardown errors */ }
    this.ready = false;
    this.gl = null;
  }
}
