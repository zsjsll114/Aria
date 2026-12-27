/* ============================================================
 * shadowplayRenderer.js — 「走马影 · Shadowplay」WebGL2 白布亮子背光与红木戏台框渲染器
 *
 * 与上层博物馆级纯矢量皮影 SVG 舞台（mix-blend-mode: multiply 透光融合）协作：
 *   1. 戏台外框：雕花暗红木/宫廷朱漆木纹渐变 + 亮子内坡暖光倒角 + 双层墨金榫卯框线；
 *   2. 发光白布「亮子」：细密白棉麻布经纬肌理 + 中央油灯次表面散射暖辉 + 四边木框凹槽微暗影；
 *   3. 七幕专属光学微氛围（江月微波、暖金火星、牌楼灯晕、碧水焦散、桥洞水波、三层飘雪）；
 *   4. 无 WebGL2 时自动回退同源视觉效果的 Canvas 2D 合成。
 * ============================================================ */
import { logCatch } from '../../../services/log.js';
import { blendScenePalettes, computeScreenRect, rgbCss } from './shadowplayPalettes.js';

const QUAD_VS = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const SHADOWPLAY_FS = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uRes;
uniform float uTime;
uniform float uStill;
uniform float uEnergy;
uniform int uSceneA;
uniform int uSceneB;
uniform float uBlend;
uniform vec4 uScreenUv; // (leftU, bottomV, rightU, topV) in WebGL UV space

uniform vec3 uFrameWood;
uniform vec3 uPaperEdge;
uniform vec3 uPaperMid;
uniform vec3 uPaperCore;
uniform vec3 uAccent;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float fastCloud(vec2 p) {
  float a = sin(p.x * 1.7 + cos(p.y * 1.4)) * 0.5 + 0.5;
  float b = sin(p.y * 2.3 - sin(p.x * 2.1 + 1.1)) * 0.5 + 0.5;
  return a * 0.55 + b * 0.45;
}

float sceneAtmosphere(int id, vec2 suv, float t) {
  vec2 p = suv - 0.5;
  if (id == 0) {
    float d = length((suv - vec2(0.52, 0.56)) * vec2(1.1, 1.25));
    return exp(-d * d * 4.2) * 0.14;
  }
  if (id == 1) {
    float waterMask = 1.0 - smoothstep(0.05, 0.22, suv.y);
    float waveN = fastCloud(vec2(suv.x * 14.0 + sin(t * 0.7 + suv.y * 16.0) * 0.5, suv.y * 28.0 - t * 0.6));
    return waterMask * smoothstep(0.48, 0.80, waveN) * 0.22;
  }
  if (id == 2) {
    float sparks = 0.0;
    for (int i = 0; i < 8; i++) {
      float fi = float(i);
      float sx = fract(hash21(vec2(fi, 3.1)) + 0.015 * sin(t * 0.6 + fi * 2.1));
      float sy = fract(hash21(vec2(fi, 7.7)) + t * (0.04 + 0.018 * fract(fi * 0.37)));
      float d = length((suv - vec2(sx, sy)) * vec2(1.6, 1.0));
      sparks += exp(-d * d * 1900.0) * (0.45 + 0.55 * (0.5 + 0.5 * sin(t * 2.2 + fi * 3.1)));
    }
    return sparks * 0.46;
  }
  if (id == 3) {
    float gL = exp(-dot((suv - vec2(0.15, 0.68)) * vec2(1.4, 1.0), (suv - vec2(0.15, 0.68)) * vec2(1.4, 1.0)) * 22.0);
    float gR = exp(-dot((suv - vec2(0.85, 0.68)) * vec2(1.4, 1.0), (suv - vec2(0.85, 0.68)) * vec2(1.4, 1.0)) * 22.0);
    return (gL + gR) * (0.28 + 0.04 * sin(t * 2.1));
  }
  if (id == 4) {
    float c1 = abs(fastCloud(p * 7.2 + vec2(t * 0.14, -t * 0.09)) - 0.5);
    float c2 = abs(fastCloud(p * 9.5 + vec2(-t * 0.11, t * 0.15)) - 0.5);
    return pow(1.0 - clamp((c1 + c2) * 1.9, 0.0, 1.0), 3.0) * 0.20;
  }
  if (id == 5) {
    float archWater = (1.0 - smoothstep(0.02, 0.16, suv.y)) * exp(-pow((suv.x - 0.5) * 4.8, 2.0));
    float waveN = fastCloud(vec2(suv.x * 16.0, suv.y * 30.0 - t * 0.5));
    return archWater * smoothstep(0.46, 0.76, waveN) * 0.30;
  }
  float snow = 0.0;
  for (int i = 0; i < 10; i++) {
    float fi = float(i);
    float layer = mod(fi, 3.0);
    float spd = 0.040 + layer * 0.026;
    float sx = fract(hash21(vec2(fi, 2.3)) - t * (0.016 + layer * 0.009) + 0.016 * sin(t * 0.8 + fi * 1.7));
    float sy = 1.0 - fract(hash21(vec2(fi, 8.9)) + t * spd);
    float rad = 0.0040 + layer * 0.0034;
    float d = length((suv - vec2(sx, sy)) * vec2(1.5, 1.0));
    snow += exp(-d * d / (rad * rad * 2.2)) * (0.32 + layer * 0.16);
  }
  return snow * 0.48;
}

void main() {
  float t = mix(uTime, 0.0, uStill);

  // 像素坐标与亮子矩形边界（严格像素级精确对齐）
  vec2 px = vUv * uRes;
  vec2 bMin = uScreenUv.xy * uRes;
  vec2 bMax = uScreenUv.zw * uRes;
  vec2 center = (bMin + bMax) * 0.5;
  vec2 halfSize = max(vec2(1.0), (bMax - bMin) * 0.5);

  vec2 q = abs(px - center) - halfSize;
  float sd = max(q.x, q.y);

  // 1. 戏台外围红木暗框（超轻解析木纹 + 暖光倒角 + 墨金榫卯框线）
  vec2 normOff = (vUv - 0.5) * vec2(1.0, 1.15);
  float woodVig = clamp(1.0 - dot(normOff, normOff) * 0.85, 0.54, 1.0);
  float woodGrain = 0.968 + 0.032 * sin(px.y * 0.52 + sin(px.x * 0.018) * 2.2);
  vec3 woodCol = uFrameWood * woodVig * woodGrain;

  float spill = exp(-max(0.0, sd) * 0.14) * 0.24;
  woodCol += mix(uPaperEdge, uPaperCore, 0.45) * spill;

  float inkLine = smoothstep(3.4, 1.8, abs(sd - 2.0));
  float goldLine1 = smoothstep(1.3, 0.35, abs(sd - 6.0));
  float inkLine2 = smoothstep(2.0, 0.6, abs(sd - 10.0));
  float goldLine2 = smoothstep(1.1, 0.3, abs(sd - 13.5));
  woodCol = mix(woodCol, vec3(0.055, 0.022, 0.020), inkLine * 0.90);
  woodCol = mix(woodCol, vec3(0.84, 0.64, 0.32), goldLine1 * 0.62);
  woodCol = mix(woodCol, vec3(0.055, 0.022, 0.020), inkLine2 * 0.68);
  woodCol = mix(woodCol, vec3(0.76, 0.56, 0.28), goldLine2 * 0.34);

  // 2. 发光白布「亮子」内部：轻量棉麻经纬织纹 + 油灯次表面暖背光 + 凹槽微影
  vec2 screenSize = max(vec2(0.01), uScreenUv.zw - uScreenUv.xy);
  vec2 suv = clamp((vUv - uScreenUv.xy) / screenSize, 0.0, 1.0);

  float warp = 0.5 + 0.5 * sin(px.x * 2.05);
  float weft = 0.5 + 0.5 * sin(px.y * 2.05);
  float weave = mix(0.982, 1.018, warp * 0.5 + weft * 0.5);
  float clothCloud = fastCloud(suv * vec2(5.4, 3.8) + vec2(1.7, 0.9));
  float clothTex = weave * mix(0.96, 1.03, clothCloud);

  float flicker = 1.0 + (1.0 - uStill) * (0.015 * sin(uTime * 3.1) + 0.009 * sin(uTime * 6.8) + uEnergy * 0.05);
  vec2 lampLocal = vec2(0.50 + 0.016 * sin(t * 0.35), 0.56 + 0.012 * sin(t * 0.50));
  vec2 lp = (suv - lampLocal) * vec2(1.08, 1.22);
  float lampDist = length(lp);

  float coreL = exp(-lampDist * lampDist * 2.05) * flicker;
  float midL = exp(-lampDist * lampDist * 0.66) * flicker;

  vec3 clothCol = mix(uPaperEdge, uPaperMid, clamp(midL * 1.18, 0.0, 1.0));
  clothCol = mix(clothCol, uPaperCore, clamp(pow(coreL, 1.12) * 1.06, 0.0, 1.0));
  clothCol *= clothTex;

  // 亮子四边紧贴红木框的细腻凹槽柔影
  float edgeDist = min(min(suv.x, 1.0 - suv.x), min(suv.y, 1.0 - suv.y));
  clothCol *= mix(0.76, 1.0, smoothstep(0.0, 0.055, edgeDist));

  // 场景微氛围（支持 1.2s 平滑转场）
  float atm = sceneAtmosphere(uSceneA, suv, t);
  if (uSceneB != uSceneA && uBlend > 0.001) {
    float atmB = sceneAtmosphere(uSceneB, suv, t);
    atm = mix(atm, atmB, smoothstep(0.0, 1.0, uBlend));
  }
  vec3 warmGlow = mix(uAccent, uPaperCore, 0.58);
  clothCol += warmGlow * clamp(atm, 0.0, 1.1) * (0.36 + 0.14 * uEnergy);

  // 3. 亮子与红木框抗锯齿无缝合成
  float insideMask = 1.0 - smoothstep(-0.75, 0.75, sd);
  vec3 col = mix(woodCol, clothCol, insideMask);
  col = col / (1.0 + col * 0.06);
  float grain = (hash21(gl_FragCoord.xy + fract(t * 17.3)) - 0.5) * 0.007;
  fragColor = vec4(clamp(col + grain, 0.0, 1.0), 1.0);
}
`;

function compileShader(gl, type, src) {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(sh) || 'shader compile failed';
    gl.deleteShader(sh);
    throw new Error(info);
  }
  return sh;
}

function createProgram(gl, vsSrc, fsSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  if (!vs || !fs || !prog) throw new Error('program alloc failed');
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog) || 'program link failed';
    gl.deleteProgram(prog);
    throw new Error(info);
  }
  return prog;
}

export class ShadowplayRenderer {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.gl = null;
    this.ctx2d = null;
    this.isWebGL = false;
    this._prog = null;
    this._vao = null;
    this._u = null;
    this._dpr = 1;
    this._insets = null;
    this._lastState = null;
    this._prefer2d = Boolean(opts.prefer2d);
    this._initContext();
  }

  _initContext() {
    if (!this.canvas) return;
    if (!this._prefer2d) {
      try {
        const gl = this.canvas.getContext('webgl2', {
          alpha: false,
          antialias: false,
          depth: false,
          stencil: false,
          preserveDrawingBuffer: false,
          powerPreference: 'default',
        });
        if (gl) {
          this._prog = createProgram(gl, QUAD_VS, SHADOWPLAY_FS);
          this._vao = gl.createVertexArray();
          this._u = {
            uRes: gl.getUniformLocation(this._prog, 'uRes'),
            uTime: gl.getUniformLocation(this._prog, 'uTime'),
            uStill: gl.getUniformLocation(this._prog, 'uStill'),
            uEnergy: gl.getUniformLocation(this._prog, 'uEnergy'),
            uSceneA: gl.getUniformLocation(this._prog, 'uSceneA'),
            uSceneB: gl.getUniformLocation(this._prog, 'uSceneB'),
            uBlend: gl.getUniformLocation(this._prog, 'uBlend'),
            uScreenUv: gl.getUniformLocation(this._prog, 'uScreenUv'),
            uFrameWood: gl.getUniformLocation(this._prog, 'uFrameWood'),
            uPaperEdge: gl.getUniformLocation(this._prog, 'uPaperEdge'),
            uPaperMid: gl.getUniformLocation(this._prog, 'uPaperMid'),
            uPaperCore: gl.getUniformLocation(this._prog, 'uPaperCore'),
            uAccent: gl.getUniformLocation(this._prog, 'uAccent'),
          };
          this.gl = gl;
          this.isWebGL = true;
          this._onLost = (e) => {
            e.preventDefault();
            this.isWebGL = false;
          };
          this._onRestored = () => {
            this.gl = null;
            this._initContext();
            if (this._lastState) this.render(this._lastState);
          };
          this.canvas.addEventListener('webglcontextlost', this._onLost);
          this.canvas.addEventListener('webglcontextrestored', this._onRestored);
          return;
        }
      } catch (e) {
        logCatch('shadowplay', e);
      }
    }
    this.gl = null;
    this.isWebGL = false;
    this.ctx2d = this.canvas.getContext('2d', { alpha: false });
  }

  resize(width, height, lowPower = false, insets = null) {
    if (!this.canvas || width <= 0 || height <= 0) return;
    this._insets = insets || null;
    const isSw = Boolean(
      (typeof window !== 'undefined' && window.__isSoftwareRenderer) ||
        (typeof document !== 'undefined' &&
          document.documentElement?.classList.contains('is-software-renderer'))
    );
    const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const cap = isSw ? 0.85 : lowPower ? 1.0 : 1.5;
    this._dpr = Math.min(rawDpr, cap);
    const pw = Math.max(2, Math.round(width * this._dpr));
    const ph = Math.max(2, Math.round(height * this._dpr));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    if (this.gl) {
      this.gl.viewport(0, 0, pw, ph);
    }
  }

  render(state) {
    if (!this.canvas || this.canvas.width < 2 || this.canvas.height < 2) return;
    this._lastState = state;
    const pal = blendScenePalettes(state.fromScene, state.toScene, state.blend);
    if (this.isWebGL && this.gl && this._prog) {
      this._renderWebGL(state, pal);
    } else if (this.ctx2d) {
      this._renderFallback2d(state, pal);
    }
  }

  snapshotDataUrl() {
    if (!this.canvas || this.canvas.width < 2 || this.canvas.height < 2) return null;
    if (this._lastState) this.render(this._lastState);
    try {
      return this.canvas.toDataURL('image/png');
    } catch (e) {
      logCatch('shadowplay', e);
      return null;
    }
  }

  _renderWebGL(state, pal) {
    const gl = this.gl;
    const u = this._u;
    const w = this.canvas.width;
    const h = this.canvas.height;
    gl.viewport(0, 0, w, h);
    gl.useProgram(this._prog);
    gl.bindVertexArray(this._vao);

    const rect = computeScreenRect(w, h, this._insets);
    const u0 = rect.left / w;
    const v0 = 1.0 - rect.bottom / h;
    const u1 = rect.right / w;
    const v1 = 1.0 - rect.top / h;

    gl.uniform2f(u.uRes, w, h);
    gl.uniform1f(u.uTime, state.time);
    gl.uniform1f(u.uStill, state.still ? 1.0 : 0.0);
    gl.uniform1f(u.uEnergy, state.energy || 0);
    gl.uniform1i(u.uSceneA, pal.fromId);
    gl.uniform1i(u.uSceneB, pal.toId);
    gl.uniform1f(u.uBlend, pal.blend);
    gl.uniform4f(u.uScreenUv, u0, v0, u1, v1);

    gl.uniform3fv(u.uFrameWood, pal.frameWood);
    gl.uniform3fv(u.uPaperEdge, pal.paperEdge);
    gl.uniform3fv(u.uPaperMid, pal.paperMid);
    gl.uniform3fv(u.uPaperCore, pal.paperCore);
    gl.uniform3fv(u.uAccent, pal.accent);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  _renderFallback2d(state, pal) {
    const ctx = this.ctx2d;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const t = state.still ? 0 : state.time;
    const rect = computeScreenRect(w, h, this._insets);

    ctx.fillStyle = rgbCss(pal.frameWood);
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(224, 174, 92, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(rect.left - 5, rect.top - 5, rect.fw + 10, rect.fh + 10);

    const cx = rect.cx + Math.sin(t * 0.35) * rect.fw * 0.014;
    const cy = rect.top + rect.fh * 0.44 + Math.sin(t * 0.5) * rect.fh * 0.012;
    const maxR = Math.hypot(rect.fw, rect.fh) * 0.60;
    const clothGrad = ctx.createRadialGradient(cx, cy, maxR * 0.04, cx, cy, maxR);
    clothGrad.addColorStop(0, rgbCss(pal.paperCore));
    clothGrad.addColorStop(0.55, rgbCss(pal.paperMid));
    clothGrad.addColorStop(1, rgbCss(pal.paperEdge));
    ctx.fillStyle = clothGrad;
    ctx.fillRect(rect.left, rect.top, rect.fw, rect.fh);
  }

  destroy() {
    if (this.canvas && this._onLost) {
      this.canvas.removeEventListener('webglcontextlost', this._onLost);
      this.canvas.removeEventListener('webglcontextrestored', this._onRestored);
    }
    if (this.gl) {
      const gl = this.gl;
      if (this._vao) gl.deleteVertexArray(this._vao);
      if (this._prog) gl.deleteProgram(this._prog);
      try {
        const ext = gl.getExtension('WEBGL_lose_context');
        if (ext) ext.loseContext();
      } catch (e) {
        logCatch('shadowplay', e);
      }
    }
    if (this.canvas) {
      this.canvas.width = 0;
      this.canvas.height = 0;
    }
    this.gl = null;
    this.ctx2d = null;
    this._prog = null;
    this._vao = null;
    this._u = null;
    this._lastState = null;
    this.isWebGL = false;
  }
}
