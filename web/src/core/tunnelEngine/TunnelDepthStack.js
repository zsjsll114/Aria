/**
 * TunnelDepthStack.js — 「流光隧道」3D 深度堆叠与背景化
 * 忠实落地 PV-技术方案.md 第 19 章：
 *
 * 1. 19.2 DepthStackManager：演完的句组推到 Z 轴深处成为背景层；
 *    所有已有层再往深处推一层；超过 maxLayers 丢弃最老层
 * 2. 19.3 深度参数表：Z -300/-600/-900/-1200，缩放 0.7/0.5/0.35/0.2，
 *    模糊 2/4/6/8px，透明度 0.5/0.35/0.2/0.1
 * 3. 19.4 视差 + 19.12 Z 轴涟漪旋转 + 运动拉伸（运动模糊感）
 * 4. 19.15 深度光照（方向光近亮远暗 + 聚光灯）
 * 5. 19.16 景深 DOF（焦点跟随当前演出层，镜头快时扩域）
 * 6. 19.6 段落切换深度清理（所有层快速向远处消散）
 * 7. 19.20 背景层生命周期状态机 active→transitioning→settled→drifting→fading→cleared
 *
 * ★ 深度推移动画不使用 WAAPI fill:forwards（会冻结 transform 覆盖每帧视差写入），
 *   改为帧内目标插值（tz/tScale/tBlur/tOpacity 逐帧 lerp），保证与视差/涟漪共存。
 */

const DEPTH_TABLE = [
  /* idx: z, scale, blur, opacity */
  { z: 0,     scale: 1.0,  blur: 0, opacity: 1.0  },  // 当前演出层
  { z: -300,  scale: 0.7,  blur: 2, opacity: 0.5  },  // 第 1 层背景
  { z: -600,  scale: 0.5,  blur: 4, opacity: 0.35 },  // 第 2 层背景
  { z: -900,  scale: 0.35, blur: 6, opacity: 0.2  },  // 第 3 层背景
  { z: -1200, scale: 0.2,  blur: 8, opacity: 0.1  }   // 第 4 层背景
];

export class TunnelDepthStack {
  /**
   * @param {HTMLElement} container 深度层容器（3D 透视空间内、舞台层之后）
   */
  constructor(container) {
    this.container = container;
    this.layers = [];   // {el, z,tz, scale,tScale, blur,tBlur, opacity,tOpacity, state}
    this.maxLayers = 4; // 性能预算（19.11 分级 medium）
    this.performanceTier = 'medium';
    this.focusZ = 0;
    this.focusRange = 400;
    this._clearTimer = null;
  }

  setPerformanceTier(tier) {
    this.performanceTier = tier;
    this.maxLayers = tier === 'high' ? 5 : (tier === 'medium' ? 4 : 2);
    while (this.layers.length > this.maxLayers) this._fadeOutOldest();
  }

  _blurCss(px) {
    return this.performanceTier === 'low' ? 'none' : `blur(${px.toFixed(1)}px)`;
  }

  /**
   * 19.2 句组结束时调用：快照推入背景层
   * @param {HTMLElement} groupEl 演完的句组 DOM（含文字+装饰）
   */
  pushGroupToBackground(groupEl) {
    if (!groupEl || !this.container) return;

    if (groupEl.parentNode !== this.container) {
      this.container.appendChild(groupEl);
    }
    groupEl.classList.add('tunnel-depth-layer');
    groupEl.classList.remove('tunnel-group-active');

    const layer = {
      el: groupEl,
      z: 0, tz: 0,
      scale: 1, tScale: 1,
      blur: 0, tBlur: 0,
      opacity: 1, tOpacity: 1,
      state: 'transitioning'
    };
    this.layers.push(layer);

    // 19.2 shiftAllLayersDeeper：所有已有背景层再往深处推一档
    for (let i = 0; i < this.layers.length - 1; i++) {
      const l = this.layers[i];
      const idx = Math.min(i + 1, DEPTH_TABLE.length - 1);
      const t = DEPTH_TABLE[idx];
      l.tz = t.z; l.tScale = t.scale; l.tBlur = t.blur; l.tOpacity = t.opacity;
      l.state = 'drifting';
      this._writeStaticStyle(l); // filter/opacity 目标立即写入（transition 平滑）
    }

    // 最新层推到第 1 档背景
    const t1 = DEPTH_TABLE[1];
    layer.tz = t1.z; layer.tScale = t1.scale; layer.tBlur = t1.blur; layer.tOpacity = t1.opacity;
    this._writeStaticStyle(layer);

    // 19.2 超过最大层数 → 丢弃最老的（渐隐消失）
    while (this.layers.length > this.maxLayers) this._fadeOutOldest();
  }

  /** filter / opacity 仅在目标变化时写入（避免每帧 filter 重绘；软渲染/低配零 CSS filter） */
  _writeStaticStyle(layer) {
    if (!layer.el) return;
    const isSwOrLow = this.performanceTier === 'low' || Boolean(
      (typeof window !== 'undefined' && window.__isSoftwareRenderer)
      || (typeof document !== 'undefined' && ((document.documentElement && document.documentElement.classList.contains('is-software-renderer'))
        || (document.body && (document.body.classList.contains('perf-low') || document.body.classList.contains('perf-minimal')))))
    );
    if (isSwOrLow) {
      if (layer.el.style.filter) layer.el.style.filter = 'none';
    } else {
      // 19.15 方向光：Z=0 → 1.0，Z=-1200 → 0.4（近亮远暗）
      const brightness = 1 - Math.min(Math.abs(layer.tz) / 1200, 1) * 0.6;
      layer.el.style.filter = `${this._blurCss(layer.tBlur)} brightness(${brightness.toFixed(2)})`;
    }
    layer.el.style.opacity = String(layer.tOpacity);
  }

  _fadeOutOldest() {
    const layer = this.layers.shift();
    if (!layer) return;
    layer.state = 'fading';
    layer.tz = -2200; layer.tScale = 0.08; layer.tBlur = 14; layer.tOpacity = 0;
    this._writeStaticStyle(layer);
  }

  /**
   * 逐帧更新（每帧调用）：
   * - 深度推移：z/scale 向目标插值（transitioning/drifting）
   * - 19.4 视差：越深的层随镜头移动幅度越小
   * - 19.12 Z 轴涟漪：每层不同速度绕 Z 微旋
   * - 19.12 运动拉伸：镜头快速移动时沿运动方向拉伸（限幅 0.15）
   * - 19.16 景深 DOF：焦点 Z=0，镜头快时扩域（影响最深几层的衰减）
   */
  update(camState, timeSec) {
    const vx = camState.vx || 0, vy = camState.vy || 0;
    const speed = Math.hypot(vx, vy);
    const stretch = Math.min(speed * 0.002, 0.15);

    // 19.16 焦点跟随当前演出层；镜头快时扩大景深范围减少模糊感
    this.focusZ = 0;
    this.focusRange = 400 + speed * 2;

    for (let i = this.layers.length - 1; i >= 0; i--) {
      const layer = this.layers[i];
      if (!layer.el) { this.layers.splice(i, 1); continue; }

      // 深度插值（settled 后 tz==z 为零成本）
      layer.z += (layer.tz - layer.z) * 0.07;
      layer.scale += (layer.tScale - layer.scale) * 0.07;
      if (layer.state === 'transitioning' && Math.abs(layer.tz - layer.z) < 4) layer.state = 'settled';
      if (layer.state === 'drifting' && Math.abs(layer.tz - layer.z) < 4) layer.state = 'settled';

      // fading 完成 → 清除
      if (layer.state === 'fading' && layer.tOpacity === 0 && layer.opacity < 0.02) {
        layer.state = 'cleared';
        if (layer.el && layer.el.parentNode) layer.el.remove();
        this.layers.splice(i, 1);
        continue;
      }
      layer.opacity += (layer.tOpacity - layer.opacity) * 0.07;
      if (layer.state !== 'fading' && layer.el) layer.el.style.opacity = layer.opacity.toFixed(3);

      // 19.4 视差（越深幅度越小）+ 19.12 涟漪旋转 + 运动拉伸
      const depthFactor = Math.max(1 - Math.abs(layer.z) / 1500, 0);
      const parallaxX = -camState.x * depthFactor * 0.3;
      const parallaxY = -camState.y * depthFactor * 0.3;
      const rotSpeed = 0.3 + depthFactor * 0.7;
      const rotAmp = 2 + depthFactor * 6;
      const rotZ = Math.sin(timeSec * rotSpeed) * rotAmp;

      layer.el.style.transform =
        `translate3d(${parallaxX.toFixed(1)}px, ${parallaxY.toFixed(1)}px, ${layer.z.toFixed(0)}px) ` +
        `rotateZ(${rotZ.toFixed(2)}deg) ` +
        `scaleX(${(layer.scale * (1 + stretch)).toFixed(3)}) ` +
        `scaleY(${(layer.scale * (1 - stretch * 0.4)).toFixed(3)})`;
    }
  }

  /** 兼容旧接口名 */
  updateParallax(camState, timeSec) { this.update(camState, timeSec); }
  updateFocus() {}

  /**
   * 19.15 聚光灯：当前演出位置最亮，向外衰减（节流调用）
   */
  spotlight(fgCenter) {
    if (this.performanceTier === 'low') return;
    const layer = this.layers[this.layers.length - 1];
    if (!layer || !layer.el || layer.state === 'cleared' || layer.state === 'fading') return;
    const dx = 0 - (fgCenter ? fgCenter.x : 0);
    const dy = 0 - (fgCenter ? fgCenter.y : 0);
    const dist = Math.hypot(dx, dy);
    const maxBeam = 600;
    const lightFactor = dist < maxBeam ? 1.0 : Math.max(1 - (dist - maxBeam) / 300, 0.3);
    layer.el.style.filter = `${this._blurCss(layer.tBlur)} brightness(${lightFactor.toFixed(2)}) contrast(${(1 + (1 - lightFactor) * 0.2).toFixed(2)})`;
  }

  /**
   * 19.6 段落切换：所有背景层快速向远处消散（cleared）
   */
  clearAllForSectionTransition() {
    for (const layer of this.layers) {
      layer.state = 'fading';
      layer.tz = -3000; layer.tScale = 0.05; layer.tBlur = 20; layer.tOpacity = 0;
      this._writeStaticStyle(layer);
    }
    if (this._clearTimer) clearTimeout(this._clearTimer);
    this._clearTimer = setTimeout(() => {
      for (const layer of this.layers) {
        if (layer.el && layer.el.parentNode) layer.el.remove();
      }
      this.layers = [];
    }, 650);
  }

  clear() {
    if (this._clearTimer) clearTimeout(this._clearTimer);
    for (const layer of this.layers) {
      if (layer.el && layer.el.parentNode) layer.el.remove();
    }
    this.layers = [];
  }
}

/**
 * 19.14 3D 粒子层：细小几何粒子在 Z 轴不同深度飘浮，镜头移动产生强烈视差
 * Canvas 透视投影（按 Z 排序远的先画，越远越暗）
 */

/* ★ 全屏 Canvas 像素预算（与 PV 层同一策略）：高 DPI 屏自动下调 DPR */
const TUNNEL_MAX_CANVAS_PX = 5500000;
function budgetCanvasDpr(w, h, requestedDpr) {
  if (!w || !h) return Math.max(1, Math.min(2, requestedDpr || 1));
  let dpr = Math.max(1, Math.min(2, requestedDpr || 1));
  const px = w * h * dpr * dpr;
  if (px <= TUNNEL_MAX_CANVAS_PX) return dpr;
  return Math.max(1, Math.min(dpr, Math.sqrt(TUNNEL_MAX_CANVAS_PX / (w * h))));
}

/* 3D 线框立体几何顶点与边表（八面体 / 立方体 / 四面体），零每帧分配 */
const POLY_OCTA_V = [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
const POLY_OCTA_E = [[0, 2], [0, 3], [0, 4], [0, 5], [1, 2], [1, 3], [1, 4], [1, 5], [2, 4], [4, 3], [3, 5], [5, 2]];
const POLY_CUBE_V = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]];
const POLY_CUBE_E = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
const POLY_TETRA_V = [[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1]];
const POLY_TETRA_E = [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]];
const POLY_SHAPES = [
  { v: POLY_OCTA_V, e: POLY_OCTA_E },
  { v: POLY_CUBE_V, e: POLY_CUBE_E },
  { v: POLY_TETRA_V, e: POLY_TETRA_E },
];

export class TunnelParticle3DLayer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.particles = [];
    this.solids = [];
    this.perspective = 800;
    this.count = 60;
    this.color = 'rgba(255,255,255,';
    this.style = 'default';
    this.palette = null;
    this.dprCap = 2; /* ★ 性能分档：canvas 渲染 DPR 上限（低端设备降采样） */
    /* ★ 2026-11-29 实时 FFT 频谱驱动：复用固定 Uint8Array 零分配采样低/中/高频能量 */
    this._freqBuf = new Uint8Array(128);
    this._bass = 0;
    this._mid = 0;
    this._treble = 0;
    this._projX = new Float32Array(8);
    this._projY = new Float32Array(8);
    this._lastSolidLaunchSec = -99;
    this._pendingAccent = false;
    this._bassAvg = 0;
  }

  setStyle(style) { this.style = style || 'default'; }
  setPalette(palette) { this.palette = palette || null; }
  triggerAccent() { this._pendingAccent = true; }

  setPerf(cfg = {}) {
    if (typeof cfg.dpr === 'number' && cfg.dpr > 0) {
      this.dprCap = Math.max(1, Math.min(2, cfg.dpr));
    }
    if (typeof cfg.count === 'number') {
      this.init(Math.max(0, Math.floor(cfg.count)));
    }
  }

  init(count) {
    if (!this.ctx) return;
    this.count = count !== undefined ? count : this.count;
    this.particles = [];
    for (let i = 0; i < this.count; i++) {
      this.particles.push({
        x: (Math.random() - 0.5) * 1920,
        y: (Math.random() - 0.5) * 1080,
        z: -(Math.random() * 1200),
        size: Math.random() * 3 + 1,
        speed: Math.random() * 0.5 + 0.1,
        type: Math.random() > 0.5 ? 'dot' : 'line',
        opacity: Math.random() * 0.5 + 0.2,
        bin: i % 48,
      });
    }
    /* 3D 频谱响应立体多面体（八面体 / 立方体 / 四面体）
       ★ 蒙德里安模式下采用「乐句/重拍按需轻抛」：最多 2 枚同时在视野外围缓行，杜绝密集刷屏迎面轰炸 */
    const isMondrian = this.style === 'mondrian';
    const solidCount = this.count <= 0 ? 0 : (isMondrian ? 3 : Math.max(4, Math.min(8, Math.round(this.count / 8))));
    this.solids = [];
    this._lastSolidLaunchSec = -99;
    this._pendingAccent = false;
    for (let i = 0; i < solidCount; i++) {
      const angle = (i / Math.max(1, solidCount)) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
      const ringR = isMondrian ? (420 + Math.random() * 260) : (280 + Math.random() * 480);
      this.solids.push({
        baseX: Math.cos(angle) * ringR,
        baseY: Math.sin(angle) * ringR * 0.62,
        x: Math.cos(angle) * ringR,
        y: Math.sin(angle) * ringR * 0.62,
        z: isMondrian ? -1360 : -(260 + Math.random() * 980),
        active: !isMondrian || i === 0,
        radius: isMondrian ? (24 + Math.random() * 26) : (26 + Math.random() * 40),
        shapeIdx: i % POLY_SHAPES.length,
        rx: Math.random() * Math.PI * 2,
        ry: Math.random() * Math.PI * 2,
        rz: Math.random() * Math.PI * 2,
        vrx: (Math.random() - 0.5) * (isMondrian ? 0.32 : 0.60),
        vry: (Math.random() - 0.5) * (isMondrian ? 0.42 : 0.78),
        vrz: (Math.random() - 0.5) * (isMondrian ? 0.24 : 0.42),
        bin: Math.min(60, 2 + i * 4),
        band: i % 3, /* 0=低频脉冲, 1=中频主旋, 2=高频跃动 */
        opacity: isMondrian ? (0.16 + Math.random() * 0.12) : (0.20 + Math.random() * 0.22),
      });
    }
    this.resize();
  }

  resize() {
    if (!this.canvas || !this.ctx) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const dprRaw = (typeof window !== 'undefined' && window.devicePixelRatio) ? window.devicePixelRatio : 1;
      const requested = Math.min(dprRaw, this.dprCap);
      /* ★ 像素预算钳制：全屏 3D 粒子 Canvas 按 DPR2 绘制在高分屏易过载，自动下调 */
      const dpr = budgetCanvasDpr(rect.width, rect.height, requested);
      this.canvas.width = Math.round(rect.width * dpr);
      this.canvas.height = Math.round(rect.height * dpr);
    }
  }

  setColor(rgbaPrefix) { if (rgbaPrefix) this.color = rgbaPrefix; }

  _sampleSpectrum() {
    let rawBass = 0, rawMid = 0, rawTreble = 0;
    let hasSignal = false;
    try {
      const an = typeof globalThis !== 'undefined' ? globalThis.playerAudioAnalyser : null;
      if (an && typeof an.getByteFrequencyData === 'function') {
        const len = Math.min(this._freqBuf.length, an.frequencyBinCount || 64);
        if (len >= 8) {
          an.getByteFrequencyData(this._freqBuf);
          const bassEnd = Math.max(2, Math.min(8, Math.floor(len * 0.12)));
          const midEnd = Math.max(bassEnd + 2, Math.min(32, Math.floor(len * 0.45)));
          for (let i = 0; i < bassEnd; i++) rawBass += this._freqBuf[i];
          for (let i = bassEnd; i < midEnd; i++) rawMid += this._freqBuf[i];
          for (let i = midEnd; i < len; i++) rawTreble += this._freqBuf[i];
          rawBass /= (bassEnd * 255);
          rawMid /= ((midEnd - bassEnd) * 255);
          rawTreble /= (Math.max(1, len - midEnd) * 255);
          hasSignal = (rawBass + rawMid + rawTreble) > 0.008;
        }
      }
    } catch (_e) { /* 静默回退平滑衰减 */ }
    /* 快起慢落包络：鼓点瞬态响应干脆、退落丝滑不抖动 */
    this._bass = rawBass > this._bass ? this._bass * 0.35 + rawBass * 0.65 : this._bass * 0.86 + rawBass * 0.14;
    this._mid = rawMid > this._mid ? this._mid * 0.40 + rawMid * 0.60 : this._mid * 0.88 + rawMid * 0.12;
    this._treble = rawTreble > this._treble ? this._treble * 0.40 + rawTreble * 0.60 : this._treble * 0.88 + rawTreble * 0.12;
    return hasSignal;
  }

  update(camState, timeSec, musicalFrame = null) {
    if (!this.ctx || (!this.particles.length && !this.solids.length)) return;
    const ctx = this.ctx;
    const w = this.canvas.width, h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);

    const hasAudio = this._sampleSpectrum();
    const bass = this._bass;
    const mid = this._mid;
    const treble = this._treble;

    this.particles.sort((a, b) => a.z - b.z);
    const cx = w / 2, cy = h / 2;
    const isMondrian = this.style === 'mondrian';
    const pal = this.palette;
    const rgbCache = this._hexRgbCache || (this._hexRgbCache = new Map());
    const hexToRgba = (hex, a) => {
      if (!hex) return `${this.color}${a.toFixed(3)})`;
      let prefix = rgbCache.get(hex);
      if (prefix === undefined) {
        const m = String(hex).replace('#', '');
        prefix = m.length === 6
          ? `rgba(${parseInt(m.slice(0, 2), 16)},${parseInt(m.slice(2, 4), 16)},${parseInt(m.slice(4, 6), 16)},`
          : '';
        rgbCache.set(hex, prefix);
      }
      if (!prefix) return `${this.color}${a.toFixed(3)})`;
      return `${prefix}${a.toFixed(3)})`;
    };
    const palCols = pal ? [pal.red, pal.blue, pal.yellow, pal.paper].filter(Boolean) : null;

    /* 1. 频谱驱动的 3D 线框多面体
       ★ 蒙德里安模式：克制冷却发射（>= 3.8s，副歌强拍 >= 2.6s），同屏最多 2 枚外围缓滑，空拍停发 */
    const dt = 0.016;
    const restDepth = musicalFrame ? Math.min(1, Math.max(0, musicalFrame.restDepth || 0)) : 0;
    const isChorusCue = Boolean(musicalFrame && musicalFrame.cue && musicalFrame.cue.sectionRole === 'chorus');
    const beatHit = Boolean(musicalFrame && musicalFrame.isBeatHit && (musicalFrame.beatKick || 0) >= 0.52);
    if (this._bassAvg <= 0.001) this._bassAvg = bass;
    const localBassAccent = hasAudio && bass > 0.34 && bass > this._bassAvg * 1.38;
    this._bassAvg = this._bassAvg * 0.94 + bass * 0.06;

    if (isMondrian && this.solids.length > 0) {
      let activeCount = 0;
      for (let i = 0; i < this.solids.length; i++) if (this.solids[i].active) activeCount++;
      const cooldownSec = isChorusCue ? 2.6 : 3.8;
      const sinceLaunch = timeSec - this._lastSolidLaunchSec;
      const wantLaunch = restDepth < 0.55 && activeCount < 2 && sinceLaunch >= cooldownSec && (
        this._pendingAccent || beatHit || localBassAccent || sinceLaunch >= 6.8
      );
      if (wantLaunch) {
        const dormant = this.solids.find((item) => !item.active);
        if (dormant) {
          const angle = Math.random() * Math.PI * 2;
          const ringR = 440 + Math.random() * 240;
          dormant.baseX = Math.cos(angle) * ringR;
          dormant.baseY = Math.sin(angle) * ringR * 0.62;
          dormant.z = -1340;
          dormant.active = true;
          this._lastSolidLaunchSec = timeSec;
          this._pendingAccent = false;
        }
      }
      if (sinceLaunch < 0.5) this._pendingAccent = false;
    }

    for (let si = 0; si < this.solids.length; si++) {
      const s = this.solids[si];
      if (isMondrian && !s.active) continue;
      const binEnergy = hasAudio ? (this._freqBuf[s.bin] || 0) / 255 : 0;
      const bandEnergy = s.band === 0 ? bass : (s.band === 1 ? mid : treble);
      const energy = Math.max(binEnergy * 0.72, bandEnergy);

      /* 转速随中高频轻度提速，蒙德里安保持沉静建筑仪态 */
      const spinBoost = isMondrian ? (0.75 + energy * 1.45) : (1 + energy * 3.0 + mid * 1.1);
      s.rx += s.vrx * dt * spinBoost;
      s.ry += s.vry * dt * spinBoost;
      s.rz += s.vrz * dt * (isMondrian ? (0.75 + treble * 1.0) : (1 + treble * 2.0));

      /* 低频推动径向呼吸 + 纵深推进（蒙德里安限速缓行，到达近景即休眠等待下次重拍冷却） */
      const radialPush = 1 + bass * (isMondrian ? 0.12 : 0.22) + energy * (isMondrian ? 0.08 : 0.12);
      s.x = s.baseX * radialPush + Math.sin(timeSec * 0.35 + si) * 14;
      s.y = s.baseY * radialPush + Math.cos(timeSec * 0.30 + si) * 12;
      if (isMondrian) {
        s.z += (1.15 + bass * 1.55 + (isChorusCue ? 0.55 : 0)) * (1 - restDepth * 0.45);
        if (s.z > -150) {
          s.active = false;
          s.z = -1360;
          continue;
        }
      } else {
        s.z += (0.55 + bass * 4.2 + energy * 2.0);
        if (s.z > -120) s.z = -1180;
      }

      const relZ = s.z - (camState.z || 0);
      if (relZ >= -80) continue;
      const centerScale = this.perspective / (this.perspective - relZ);
      const centerX = cx + (s.x + (camState.x || 0) * 0.34) * centerScale;
      const centerY = cy + (s.y + (camState.y || 0) * 0.34) * centerScale;
      if (centerX < -180 || centerX > w + 180 || centerY < -180 || centerY > h + 180) continue;

      const shape = POLY_SHAPES[s.shapeIdx];
      const rad = s.radius * (1 + bass * (isMondrian ? 0.24 : 0.45) + energy * (isMondrian ? 0.28 : 0.55));
      const cxA = Math.cos(s.rx), sxA = Math.sin(s.rx);
      const cyA = Math.cos(s.ry), syA = Math.sin(s.ry);
      const czA = Math.cos(s.rz), szA = Math.sin(s.rz);

      const verts = shape.v;
      for (let vi = 0; vi < verts.length; vi++) {
        let vx = verts[vi][0] * rad;
        let vy = verts[vi][1] * rad;
        let vz = verts[vi][2] * rad;
        /* Rx */
        const y1 = vy * cxA - vz * sxA;
        const z1 = vy * sxA + vz * cxA;
        /* Ry */
        const x2 = vx * cyA + z1 * syA;
        const z2 = -vx * syA + z1 * cyA;
        /* Rz */
        const x3 = x2 * czA - y1 * szA;
        const y3 = x2 * szA + y1 * czA;

        const vRelZ = relZ + z2;
        const vScale = this.perspective / Math.max(40, this.perspective - vRelZ);
        this._projX[vi] = cx + (s.x + x3 + (camState.x || 0) * 0.34) * vScale;
        this._projY[vi] = cy + (s.y + y3 + (camState.y || 0) * 0.34) * vScale;
      }

      /* 远景淡入 + 近景淡出平滑包络，杜绝突兀闪现/撞脸 */
      const farFade = Math.min(1, Math.max(0, (s.z + 1340) / 280));
      const nearFade = Math.min(1, Math.max(0, (-s.z - 150) / 180));
      const envAlpha = isMondrian ? (farFade * nearFade) : 1;
      const depthAlpha = s.opacity * Math.max(1 - Math.abs(relZ) / 1450, 0.14) * envAlpha;
      const alpha = Math.min(isMondrian ? 0.28 : 0.72, depthAlpha * (1 + energy * 1.15 + bass * 0.4));
      if (alpha < 0.01) continue;
      ctx.strokeStyle = isMondrian && palCols && palCols.length
        ? hexToRgba(palCols[si % palCols.length], alpha)
        : `${this.color}${alpha.toFixed(3)})`;
      ctx.lineWidth = Math.max(0.85, (1.0 + energy * (isMondrian ? 0.9 : 1.5)) * centerScale);
      ctx.beginPath();
      const edges = shape.e;
      for (let ei = 0; ei < edges.length; ei++) {
        const aIdx = edges[ei][0], bIdx = edges[ei][1];
        ctx.moveTo(this._projX[aIdx], this._projY[aIdx]);
        ctx.lineTo(this._projX[bIdx], this._projY[bIdx]);
      }
      ctx.stroke();
    }

    /* 2. 频谱响应 3D 星尘与光丝粒子 */
    for (let pi = 0; pi < this.particles.length; pi++) {
      const p = this.particles[pi];
      const binEnergy = hasAudio ? (this._freqBuf[p.bin] || 0) / 255 : 0;
      if (isMondrian) {
        if (pi >= 20) continue; // 风格派克制点缀，只留少量几何小方块/十字标
        const boost = 1 + mid * 2.2 + binEnergy * 1.6;
        if (pi % 2 === 0) p.x += (p.speed * 0.28 * boost);
        else p.y -= (p.speed * 0.22 * boost);
        if (p.x > 960) p.x = -960;
        if (p.y < -540) p.y = 540;
      } else {
        // 飘浮 + 音频鼓点纵深推进
        p.y += Math.sin(timeSec * p.speed + p.x * 0.01) * (0.4 + mid * 1.4);
        p.x += Math.cos(timeSec * p.speed + p.y * 0.01) * (0.3 + treble * 1.2);
        p.z += bass * 4.5 + binEnergy * 2.2;
        if (p.z > -40) p.z = -1200;
      }

      // 透视投影
      const relZ = p.z - (camState.z || 0);
      if (relZ >= -20) continue; // 镜头后方跳过
      const scale = this.perspective / (this.perspective - relZ);
      const projX = cx + (p.x + (camState.x || 0) * 0.3) * scale;
      const projY = cy + (p.y + (camState.y || 0) * 0.3) * scale;
      if (projX < -20 || projX > w + 20 || projY < -20 || projY > h + 20) continue;
      const projSize = p.size * scale * (1 + binEnergy * 1.15 + bass * 0.45);
      const depthAlpha = Math.min(0.92, p.opacity * Math.max(1 - Math.abs(relZ) / 1500, 0.1) * (1 + binEnergy * 0.9 + treble * 0.5));

      if (isMondrian) {
        const a = Math.min(0.38, depthAlpha * (0.45 + binEnergy * 0.55));
        const col = palCols && palCols.length ? hexToRgba(palCols[pi % palCols.length], a) : `${this.color}${a.toFixed(3)})`;
        ctx.fillStyle = col;
        const s = Math.max(3, Math.round(projSize * 2.2));
        if (p.type === 'dot') {
          ctx.fillRect(Math.round(projX - s / 2), Math.round(projY - s / 2), s, s);
        } else {
          ctx.fillRect(Math.round(projX), Math.round(projY), Math.max(8, Math.round(s * (3 + binEnergy * 2.5))), 1.5);
        }
      } else if (p.type === 'dot') {
        ctx.fillStyle = `${this.color}${depthAlpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(projX, projY, Math.max(projSize, 0.5), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = `${this.color}${(depthAlpha * 0.75).toFixed(3)})`;
        ctx.lineWidth = Math.max(projSize * 0.42, 0.45);
        ctx.beginPath();
        ctx.moveTo(projX, projY);
        ctx.lineTo(projX + projSize * (4 + treble * 5 + binEnergy * 4), projY);
        ctx.stroke();
      }
    }
  }

  clear() {
    this.particles = [];
    this.solids = [];
    if (this.ctx) this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }
}
