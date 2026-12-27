/* ============================================================
 * focalcutCamera.js — 「镜幕 · FocalCut」克制电影运镜导演引擎
 *
 * 彻底移除生硬裁切的 62/38 双镜分屏，收敛为五种由 MusicalDirector 驱动的
 * 电影级运镜语言（临界阻尼平滑追踪 + 安全取景框约束 + 乐段极性稳定）：
 *   1. establishing — 24mm 宽银幕建立镜头（主歌/桥段/尾声/留白，舒展呼吸）
 *   2. rack         — 50mm 光学拉焦（同行组切行时居中收焦，背景退入真实景深）
 *   3. track        — 35mm 滑轨推进（预副歌/密集快句沿歌词平顺引导，绝不漂出画外）
 *   4. macro        — 85mm 景深特写（情感词/副歌高点画内放大与景深隔离，不裁切文字）
 *   5. counter      — 50mm 正反打镜头（对仗/呼应双句左右机位镜像 + 体积光束翻转）
 *
 * 极性纪律：仅在换墙/乐段切换（主歌 ↔ 副歌）时变更明暗极性，绝不在句内频闪。
 * ============================================================ */

import { WORLD_W, WORLD_H } from './focalcutLayout.js';

const CUT_COOLDOWN_MS = {
  calm: 2500,
  normal: 1650,
  intense: 1050,
};

const SHOT_META = {
  establishing: { lens: '24mm ANAMORPHIC', fstop: 'f/2.0' },
  rack:         { lens: '50mm RACK FOCUS', fstop: 'f/1.4' },
  track:        { lens: '35mm DOLLY',      fstop: 'f/1.8' },
  macro:        { lens: '85mm MACRO',      fstop: 'f/1.2' },
  counter:      { lens: '50mm COUNTER',    fstop: 'f/1.4' },
};

function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

function hashUnit(seed) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export class FocalCutDirector {
  constructor() {
    this.cutMode = 'establishing';
    this.splitActive = false;
    this.macroActive = false;
    this.counterSide = 0;
    this.cutIndex = 0;
    this.consecutiveTight = 0;
    this.lastCutAtPerf = 0;
    this.lastCutAudioMs = -99999;
    this.lastLineIdx = -1;
    this.lastUnitUi = -1;
    this.lastWallId = -1;
    this._bassAvg = 0;
    this._freqBuf = null;

    this.primary = { x: 0, y: -44, zoom: 1.0, rotX: 0, rotY: 0, rotZ: 0 };
    this.secondary = { x: 0, y: -44, zoom: 1.4, rotX: 0, rotY: 0, rotZ: 0 };
    this._renderPrimary = { ...this.primary };
    this._renderSecondary = { ...this.secondary };
    this._cutElapsedAt = 0;
    this._lastStepPerf = 0;
    this._bassLevel = 0;
    this._flareEnergy = 0;
    this._autoPolarity = 'dark';
    this._axisSign = 1;
    this._beamAngle = -22;
  }

  reset() {
    this.cutMode = 'establishing';
    this.splitActive = false;
    this.macroActive = false;
    this.counterSide = 0;
    this.cutIndex = 0;
    this.consecutiveTight = 0;
    this.lastCutAtPerf = 0;
    this.lastCutAudioMs = -99999;
    this.lastLineIdx = -1;
    this.lastUnitUi = -1;
    this.lastWallId = -1;
    this.primary = { x: 0, y: -44, zoom: 1.0, rotX: 0, rotY: 0, rotZ: 0 };
    this.secondary = { x: 0, y: -44, zoom: 1.4, rotX: 0, rotY: 0, rotZ: 0 };
    this._renderPrimary = { ...this.primary };
    this._renderSecondary = { ...this.secondary };
    this._cutElapsedAt = 0;
    this._lastStepPerf = 0;
    this._bassLevel = 0;
    this._flareEnergy = 0;
    this._autoPolarity = 'dark';
    this._axisSign = 1;
    this._beamAngle = -22;
  }

  /* 采样音频低频能量（用于光束呼吸与重拍触发） */
  _sampleAudioBass() {
    try {
      const analyser = typeof window !== 'undefined' ? (window.playerAudioAnalyser || window.audioAnalyser || null) : null;
      if (!analyser || typeof analyser.getByteFrequencyData !== 'function') return false;
      const len = analyser.frequencyBinCount || 0;
      if (!len) return false;
      if (!this._freqBuf || this._freqBuf.length !== len) {
        this._freqBuf = new Uint8Array(len);
      }
      analyser.getByteFrequencyData(this._freqBuf);
      const bins = Math.min(10, len);
      let sum = 0;
      for (let i = 0; i < bins; i++) sum += this._freqBuf[i];
      const bass = sum / bins / 255;
      this._bassLevel = this._bassLevel * 0.65 + bass * 0.35;
      if (this._bassAvg <= 0.001) {
        this._bassAvg = bass;
        return false;
      }
      const spike = bass > 0.32 && bass > this._bassAvg * 1.42;
      this._bassAvg = this._bassAvg * 0.88 + bass * 0.12;
      return spike;
    } catch {
      return false;
    }
  }

  /* 计算当前墙面安全适配宽银幕倍率（为 2.39:1 上下遮幅与底部字幕区留足空间） */
  _wideZoomForWall(wall, vw, vh) {
    if (!wall || !wall.bounds) return 1.0;
    const bw = Math.max(540, wall.bounds.w + 260);
    const bh = Math.max(320, wall.bounds.h + 280);
    const wNorm = 1920 / bw;
    const hNorm = 1080 / bh;
    const aspectBonus = (vw && vh && vw / vh < 1.35) ? 0.90 : 1.0;
    return clamp(Math.min(wNorm, hNorm) * 0.85 * aspectBonus, 0.80, 1.12);
  }

  /* 计算单行在当前画幅内完全不被裁切的最大安全缩放倍率（左右至少各留 7% 呼吸边） */
  _maxSafeZoomForLine(line, vw, vh) {
    if (!line || !line.width) return 1.38;
    const baseScale = Math.min((vw || 1280) / WORLD_W, (vh || 720) / WORLD_H);
    const effRatio = Math.max(0.25, baseScale * 1.10);
    const visibleWorldW = (vw || 1280) / effRatio;
    const maxSafe = (visibleWorldW * 0.86) / Math.max(240, line.width);
    return clamp(maxSafe, 0.78, 1.44);
  }

  /* 将相机焦点安全约束在当前句可读区间内，绝不把句首或句尾字推出画外 */
  _safeLineFocusX(activeLine, activeUnit, pullRatio, zoom = 1.0, vw = 1280, vh = 720) {
    if (!activeLine) return 0;
    const ux = activeUnit ? activeUnit.wx : activeLine.wx;
    const raw = activeLine.wx * (1 - pullRatio) + ux * pullRatio;
    const baseScale = Math.min((vw || 1280) / WORLD_W, (vh || 720) / WORLD_H);
    const effZoom = Math.max(0.25, zoom * baseScale * 1.10);
    const halfVisWorld = ((vw || 1280) * 0.44) / effZoom;
    const halfLine = activeLine.width / 2;
    const maxOffset = Math.max(0, halfVisWorld - halfLine);
    return clamp(raw, activeLine.wx - maxOffset, activeLine.wx + maxOffset);
  }

  /**
   * 推进电影机位（五种克制电影镜头语言，零分屏裁切）
   */
  step({ wall, activeLine, activeUnit, timeMs, nowPerf, vw, vh, settings = {}, musicalFrame = null }) {
    const cutRate = settings.focalcutCutRate || 'normal';
    /* focalcutSplitLens 设置项现在平滑映射为「画内特写/正反打增强开关」，兼容既有用户配置 */
    const allowExpressive = settings.focalcutSplitLens !== false;
    const camGain = clamp(Number(settings.focalcutCamera ?? 0.9), 0.15, 1.4);
    const cooldown = CUT_COOLDOWN_MS[cutRate] || CUT_COOLDOWN_MS.normal;

    const cue = (musicalFrame && musicalFrame.cue) || (activeLine && activeLine.cue) || null;
    const restDepth = musicalFrame ? clamp(musicalFrame.restDepth || 0, 0, 1) : 0;
    const beatKick = musicalFrame ? clamp(musicalFrame.beatKick || 0, 0, 1) : 0;
    const vocalSustain = musicalFrame ? clamp(musicalFrame.vocalSustain || 0, 0, 1) : 0;
    if (musicalFrame) {
      this._bassLevel = this._bassLevel * 0.65 + clamp(musicalFrame.bass || 0, 0, 1) * 0.35;
    }

    const wallChanged = !!wall && wall.id !== this.lastWallId;
    const lineChanged = !!activeLine && activeLine.lineIndex !== this.lastLineIdx;
    const unitChanged = !!activeUnit && activeUnit.ui !== this.lastUnitUi;
    const isEmoHit = !!(unitChanged && activeUnit && activeUnit.isEmotion);
    const seekJump = Math.abs(timeMs - this.lastCutAudioMs) > 2500;
    const sinceCutPerf = nowPerf - this.lastCutAtPerf;
    const liveBeatHit = musicalFrame
      ? (sinceCutPerf >= cooldown * 1.15 && Boolean(musicalFrame.isBeatHit && beatKick >= 0.48))
      : (sinceCutPerf >= cooldown * 1.25 && this._sampleAudioBass());
    /* 间奏/空拍留白期：保持平稳建立镜头，不在无人声时焦虑切镜 */
    const inQuietRest = restDepth > 0.62 && !wallChanged && !seekJump;

    let shouldCut = false;
    let reason = 'hold';
    if (wallChanged || seekJump) {
      shouldCut = true;
      reason = (!wallChanged && isEmoHit) ? 'emotion' : 'wall';
    } else if (inQuietRest) {
      shouldCut = false;
    } else if (isEmoHit && sinceCutPerf >= cooldown * 0.68) {
      shouldCut = true;
      reason = 'emotion';
    } else if (lineChanged && sinceCutPerf >= cooldown * 0.72) {
      shouldCut = true;
      reason = 'line';
    } else if (liveBeatHit && (cutRate === 'intense' || (cue && cue.sectionRole === 'chorus'))) {
      shouldCut = true;
      reason = 'beat';
    }

    if (activeLine) this.lastLineIdx = activeLine.lineIndex;
    if (activeUnit) this.lastUnitUi = activeUnit.ui;
    if (wall) this.lastWallId = wall.id;

    const wideZoom = this._wideZoomForWall(wall, vw, vh);
    let cutTriggered = false;

    if (shouldCut && wall) {
      cutTriggered = true;
      this.cutIndex++;
      this.lastCutAtPerf = nowPerf;
      this.lastCutAudioMs = timeMs;
      this._cutElapsedAt = nowPerf;

      const u = activeUnit || (activeLine && activeLine.units[0]) || { wx: 0, wy: -44, isEmotion: false };
      const l = activeLine || { wx: 0, wy: -44, width: 420, focalCenterX: 0 };
      const r = hashUnit(this.cutIndex * 19 + (wall.id + 1) * 37);
      const role = (cue && cue.sectionRole) || wall.sectionRole || wall.kind || 'verse';
      const isChorus = role === 'chorus' || wall.kind === 'chorus' || wall.kind === 'lift';
      const isParallel = Boolean(cue && (cue.phraseRelation === 'parallel' || cue.phraseRelation === 'echo'));
      const isCalmRole = role === 'bridge' || role === 'outro' || (cue && cue.motionVector === 'still');

      let nextMode;
      if (wallChanged) {
        if (isParallel || wall.hasParallel) {
          nextMode = allowExpressive ? 'counter' : 'establishing';
        } else if (role === 'prechorus') {
          nextMode = 'track';
        } else if (isChorus && allowExpressive && (l.hasEmotion || cue?.isSectionEntry)) {
          nextMode = 'macro';
        } else {
          nextMode = 'establishing';
        }
      } else if (this.consecutiveTight >= 2) {
        nextMode = 'establishing';
      } else if (reason === 'emotion') {
        nextMode = allowExpressive ? 'macro' : 'rack';
      } else if (reason === 'line' && cue) {
        if (isParallel && allowExpressive) {
          nextMode = 'counter';
        } else if (isCalmRole) {
          nextMode = this.cutMode === 'establishing' ? 'rack' : 'establishing';
        } else if (role === 'prechorus' || cue.density === 'dense') {
          nextMode = 'track';
        } else if (isChorus) {
          nextMode = (allowExpressive && (cue.isLongSustain || cue.tension >= 0.80 || l.hasEmotion))
            ? 'macro'
            : 'rack';
        } else if (cue.isLongSustain) {
          nextMode = 'rack';
        } else {
          nextMode = this.cutMode === 'establishing' ? 'rack' : 'track';
        }
      } else if (reason === 'line') {
        const lineStep = this.cutIndex % 4;
        if (lineStep === 0) nextMode = 'rack';
        else if (lineStep === 1) nextMode = allowExpressive ? 'counter' : 'track';
        else if (lineStep === 2) nextMode = 'track';
        else nextMode = 'establishing';
      } else if (reason === 'beat') {
        nextMode = (allowExpressive && isChorus) ? 'macro' : 'rack';
      } else if (r < 0.36) {
        nextMode = 'rack';
      } else if (r < 0.68) {
        nextMode = 'track';
      } else {
        nextMode = allowExpressive ? 'macro' : 'establishing';
      }

      if (nextMode === 'macro') this.consecutiveTight++;
      else this.consecutiveTight = 0;

      this.cutMode = nextMode;
      this.splitActive = false;
      this.macroActive = (nextMode === 'macro');

      /* 正反打与光束方向：对仗双句严格左右镜像 */
      if (isParallel && cue) {
        this._axisSign = cue.pairSlot === 1 ? -1 : 1;
      } else if (cue && cue.motionVec2 && Math.abs(cue.motionVec2.dx) > 0.15) {
        this._axisSign = cue.motionVec2.dx >= 0 ? 1 : -1;
      } else {
        this._axisSign = (this.cutIndex % 2 === 0) ? 1 : -1;
      }
      this.counterSide = nextMode === 'counter' ? this._axisSign : 0;
      this._flareEnergy = (reason === 'emotion' || nextMode === 'macro')
        ? 0.92
        : (0.42 + beatKick * 0.34);

      if (wallChanged || this.cutIndex === 1) {
        this._autoPolarity = wall.polarity || 'dark';
      }

      const cxWall = wall.bounds ? wall.bounds.cx : 0;
      const cyWall = wall.bounds ? wall.bounds.cy : -44;

      const safeLineMaxZoom = this._maxSafeZoomForLine(l, vw, vh);

      if (nextMode === 'macro') {
        /* 85mm 画内景深特写：严格按当前行宽计算最大安全倍率，保证整句左右留白、绝不裁切字形 */
        const macroZoom = Math.min(safeLineMaxZoom, clamp(wideZoom * (1.18 + 0.12 * camGain), 1.04, 1.38));
        const targetX = this._safeLineFocusX(l, u, l.hasEmotion ? 0.28 : 0.22, macroZoom, vw, vh);
        this.primary = {
          x: targetX,
          y: l.wy + 10,
          zoom: macroZoom,
          rotX: 1.2 * camGain,
          rotY: -this._axisSign * 2.8 * camGain,
          rotZ: 0,
        };
      } else if (nextMode === 'counter') {
        /* 50mm 电影正反打：左右轴线对称偏转，配合体积斜光反转营造对话感 */
        const counterZoom = Math.min(safeLineMaxZoom, clamp(wideZoom * (1.04 + 0.05 * camGain), 0.90, 1.18));
        this.primary = {
          x: this._safeLineFocusX(l, u, 0.16, counterZoom, vw, vh),
          y: l.wy * 0.72 + cyWall * 0.28,
          zoom: counterZoom,
          rotX: this._axisSign * 1.6 * camGain,
          rotY: -this._axisSign * 5.2 * camGain,
          rotZ: this._axisSign * 0.60 * camGain,
        };
      } else if (nextMode === 'track') {
        const trackZoom = Math.min(safeLineMaxZoom, clamp(wideZoom * (1.08 + 0.06 * camGain), 0.96, 1.22));
        this.primary = {
          x: this._safeLineFocusX(l, u, 0.30, trackZoom, vw, vh),
          y: l.wy * 0.82 + cyWall * 0.18,
          zoom: trackZoom,
          rotX: 0,
          rotY: -this._axisSign * 2.2 * camGain,
          rotZ: 0,
        };
      } else if (nextMode === 'rack') {
        const rackZoom = Math.min(safeLineMaxZoom, clamp(wideZoom * 1.07, 0.94, 1.20));
        this.primary = {
          x: this._safeLineFocusX(l, u, 0.14, rackZoom, vw, vh),
          y: l.wy * 0.86 + cyWall * 0.14,
          zoom: rackZoom,
          rotX: 0,
          rotY: 0,
          rotZ: 0,
        };
      } else {
        this.primary = {
          x: cxWall,
          y: cyWall,
          zoom: Math.min(safeLineMaxZoom, wideZoom),
          rotX: 0,
          rotY: 0,
          rotZ: 0,
        };
      }
    }

    const dt = this._lastStepPerf > 0 ? clamp((nowPerf - this._lastStepPerf) / 1000, 0.001, 0.06) : 0.016;
    this._lastStepPerf = nowPerf;
    this._flareEnergy = Math.max(0, this._flareEnergy - dt * 1.25);

    /* 持续平滑追踪当前演唱行（有界，绝不把字漂出安全区） */
    const frameSafeMaxZoom = this._maxSafeZoomForLine(activeLine, vw, vh);
    if (activeLine && activeUnit) {
      if (this.cutMode === 'track' || this.cutMode === 'macro') {
        const pull = this.cutMode === 'macro' ? 0.26 : 0.30;
        const desiredX = this._safeLineFocusX(activeLine, activeUnit, pull, this.primary.zoom, vw, vh);
        this.primary.x += (desiredX - this.primary.x) * (1 - Math.exp(-dt * 4.2));
        this.primary.y += ((activeLine.wy + (this.cutMode === 'macro' ? 10 : 0)) - this.primary.y) * (1 - Math.exp(-dt * 4.8));
      } else if (this.cutMode === 'rack' || this.cutMode === 'counter') {
        const desiredY = activeLine.wy * 0.78 + (wall && wall.bounds ? wall.bounds.cy : -64) * 0.22;
        this.primary.y += (desiredY - this.primary.y) * (1 - Math.exp(-dt * 3.8));
      }
    }

    /* 有界电影推镜呼吸（克制的意象矢量漂移 + 拖腔缓推 + 鼓点光呼吸 + 留白静谧阻尼） */
    const secSinceCut = clamp((nowPerf - this._cutElapsedAt) / 1000, 0, 8);
    const motionQuiet = (cue && cue.motionVector === 'still') ? 0.32 : (1 - restDepth * 0.60);
    const mv = (cue && cue.motionVec2) ? cue.motionVec2 : { dx: 0, dy: 0 };
    const dollyBase = (1 - Math.exp(-secSinceCut * 0.44)) * 0.038 * camGain * motionQuiet;
    const sustainZoom = vocalSustain * 0.032 * camGain;
    const beatZoom = beatKick * 0.030 * camGain;
    const clampedZoom = clamp(Math.min(frameSafeMaxZoom, this.primary.zoom + dollyBase + sustainZoom + beatZoom), 0.76, 1.54);
    const semanticDriftX = (mv.dx || 0) * (1 - Math.exp(-secSinceCut * 0.60)) * 28 * camGain * motionQuiet;
    const semanticDriftY = (mv.dy || 0) * (1 - Math.exp(-secSinceCut * 0.60)) * 26 * camGain * motionQuiet;
    const microFloatY = Math.sin(timeMs * 0.00078) * 2.6 * camGain * motionQuiet;
    const safeTargetX = activeLine
      ? this._safeLineFocusX(activeLine, { wx: this.primary.x + semanticDriftX }, 1.0, clampedZoom, vw, vh)
      : (this.primary.x + semanticDriftX);

    const targetPrimary = {
      x: safeTargetX,
      y: this.primary.y + microFloatY + semanticDriftY,
      zoom: clampedZoom,
      rotX: this.primary.rotX + (mv.dy || 0) * 1.4 * camGain,
      rotY: this.primary.rotY,
      rotZ: clamp(this.primary.rotZ, -2.0, 2.0),
    };

    const springSpeed = secSinceCut < 0.35 ? 9.8 : 6.6;
    const alpha = seekJump ? 1 : (1 - Math.exp(-dt * springSpeed));
    for (const k of ['x', 'y', 'zoom', 'rotX', 'rotY', 'rotZ']) {
      this._renderPrimary[k] += (targetPrimary[k] - this._renderPrimary[k]) * alpha;
    }

    /* 体积斜光束角度平滑翻转（counter 正反打左右呼应，其余温柔呼吸） */
    const desiredBeam = this.cutMode === 'counter'
      ? (this._axisSign >= 0 ? -24 : 24)
      : (-18 + Math.sin(timeMs * 0.00032) * 5);
    this._beamAngle += (desiredBeam - this._beamAngle) * (1 - Math.exp(-dt * 3.2));

    /* 光学拉焦呼吸：切镜时 130ms 极轻柔和收焦 */
    const rackAge = nowPerf - this._cutElapsedAt;
    const rackProgress = rackAge < 130 ? Math.pow(1 - rackAge / 130, 1.8) : 0;

    const meta = SHOT_META[this.cutMode] || SHOT_META.establishing;
    return {
      cutTriggered,
      wallChanged,
      mode: this.cutMode,
      lensLabel: meta.lens,
      fstop: meta.fstop,
      splitActive: false,
      macroActive: this.macroActive,
      counterSide: this.counterSide,
      beamAngle: this._beamAngle,
      rackProgress,
      flareEnergy: clamp(this._flareEnergy + this._bassLevel * 0.45, 0, 1.25),
      polarity: this._autoPolarity,
      primary: { ...this._renderPrimary },
      secondary: { ...this._renderPrimary },
    };
  }
}
