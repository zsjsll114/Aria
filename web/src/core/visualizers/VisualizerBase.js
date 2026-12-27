import {
  compileMusicalDirection,
  MusicalFrameTracker,
  getAcousticDirectorContext,
} from '../musicalDirector.js';

/**
 * VisualizerBase.js
 * 歌词视觉渲染器基类 (Visualizer Base Class)
 * 提供标准化生命周期接口、乐段-语义导演管线与通用工具函数
 */
export class VisualizerBase {
  /**
   * @param {HTMLElement} container 挂载容器
   * @param {Object} [options] 配置项
   */
  constructor(container, options = {}) {
    this.container = container || null;
    this.options = options;
    this.viewContainer = null;
    this.lines = [];
    this.activeLineIndex = -1;
    this.aiData = {};
    this.settings = {};
    this.themeColor = '#E8BE6A';
    this.isRunning = false;
    this.rafId = null;
    /** @type {import('../musicalDirector.js').MusicalDirection | null} */
    this.direction = null;
    this._musicalTracker = new MusicalFrameTracker();
    /** @type {import('../musicalDirector.js').MusicalFrameState | null} */
    this.musicalFrame = null;
  }

  /**
   * 初始化 DOM 结构
   * @param {HTMLElement} [container]
   */
  init(container) {
    if (container) this.container = container;
    if (!this.container) return this;

    // 创建或复用根视口
    let view = this.container.querySelector(`.visualizer-stage-${this.getModeId()}`);
    if (!view) {
      view = document.createElement('div');
      view.className = `visualizer-stage visualizer-stage-${this.getModeId()}`;
      this.container.appendChild(view);
    }
    this.viewContainer = view;
    this.viewContainer.innerHTML = '';
    this.viewContainer.style.display = 'block';

    this.onInit();
    this.handleResize();

    return this;
  }

  /**
   * 模式唯一标识 (子类必须实现)
   * @returns {string}
   */
  getModeId() {
    return 'base';
  }

  /**
   * 子类自定义初始化生命周期
   */
  onInit() {}

  /**
   * 编译当前歌词的乐段/语义/节奏导演总谱。
   * 优先使用 aiData 显式传入的声学高潮与频谱，否则读取实时声学上下文与全局高潮区间。
   */
  compileMusicalDirection() {
    const acousticCtx = getAcousticDirectorContext();
    const gFull = (typeof globalThis !== 'undefined' && Array.isArray(globalThis.fullChorusSegments))
      ? globalThis.fullChorusSegments : [];
    const gCur = (typeof globalThis !== 'undefined' && Array.isArray(globalThis.currentChorusSegments))
      ? globalThis.currentChorusSegments : [];
    const chorusSegments = Array.isArray(this.aiData?.chorusSegments) && this.aiData.chorusSegments.length > 0
      ? this.aiData.chorusSegments
      : (acousticCtx.chorusSegments.length > 0
          ? acousticCtx.chorusSegments
          : (gFull.length > 0 ? gFull : gCur));
    const spectralProfile = Array.isArray(this.aiData?.spectralProfile) && this.aiData.spectralProfile.length > 0
      ? this.aiData.spectralProfile
      : acousticCtx.spectralProfile;
    const emotionWords = Array.isArray(this.aiData?.emotion_words)
      ? this.aiData.emotion_words
      : (Array.isArray(this.aiData?.emotionWords) ? this.aiData.emotionWords : []);
    this.direction = compileMusicalDirection(this.lines, {
      chorusSegments,
      spectralProfile,
      emotionWords,
    });
    return this.direction;
  }

  /**
   * 异步声学高潮/频谱结果抵达后，无闪烁刷新当前总谱。
   */
  refreshMusicalDirection() {
    if (!this.lines || this.lines.length === 0) return null;
    this.compileMusicalDirection();
    this.onMusicalDirectionUpdated(this.direction);
    return this.direction;
  }

  /**
   * 子类可选回调：乐段总谱异步精化（例如高潮检测刚完成）时触发。
   * @param {import('../musicalDirector.js').MusicalDirection | null} _direction
   */
  onMusicalDirectionUpdated(_direction) {}

  /**
   * 获取指定歌词行的导演指令（无越界风险）。
   * @param {number} lineIndex
   */
  getLineDirection(lineIndex) {
    return this.direction ? this.direction.getLine(lineIndex) : null;
  }

  /**
   * 推进一帧自适应节奏/拖腔/留白状态（供基类 update 或子类独立 rAF 复用）。
   * @param {number} timeMs
   * @param {number} activeIdx
   * @param {{ bass?: number, mid?: number, high?: number, energy?: number } | null} [externalBands]
   */
  stepMusicalFrame(timeMs, activeIdx, externalBands = null) {
    if (!this._musicalTracker) this._musicalTracker = new MusicalFrameTracker();
    this.musicalFrame = this._musicalTracker.step(timeMs, activeIdx, this.direction, externalBands);
    return this.musicalFrame;
  }

  /**
   * 装载歌词与情绪数据
   * @param {Array} lines 标准歌词行数组
   * @param {Object} [aiData] AI 情绪分析数据
   */
  setLyrics(lines = [], aiData = {}) {
    this.lines = Array.isArray(lines) ? lines : [];
    this.aiData = aiData || {};
    this.activeLineIndex = -1;
    this.themeColor = aiData.accent_color || this.settings.themeColor || '#E8BE6A';
    /* ★ 编译乐段-语义导演总谱，重置实时重拍/拖腔追踪器 */
    this.compileMusicalDirection();
    if (this._musicalTracker) this._musicalTracker.reset();
    this.musicalFrame = this.stepMusicalFrame(0, -1);
    /* ★ RTL 检测（阿拉伯/希伯来语系歌词）：容器挂 vis-rtl 类，由 CSS 把各视图
       版心 direction 翻为 rtl——逐字点亮元素按字符串序创建，bidi 重排后视觉上
       自然「从右往左」点亮，无需改各视图的高亮推进逻辑（PV 同款思路）。
       检测范围与 PVRendering 的 pv-is-rtl 一致。 */
    this.isRtlLyrics = this.lines.some(l =>
      /[\u0590-\u05ff\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb1d-\ufbff\ufb50-\ufdff\ufe70-\ufeff]/.test(
        String(l.original || l.text || '')));
    if (this.viewContainer) {
      this.viewContainer.classList.toggle('vis-rtl', this.isRtlLyrics);
    }
    this.onLyricsLoaded();
  }

  /**
   * 子类歌词装载完成回调
   */
  onLyricsLoaded() {}

  /**
   * 逐帧时钟推进
   * @param {number} currentTimeSec 当前播放秒数
   */
  update(currentTimeSec = 0) {
    if (!this.lines || this.lines.length === 0) return;
    const timeMs = currentTimeSec * 1000;

    // 查找当前歌词行：始终命中最后一个 start <= timeMs 的行（防止前句 end 兜底 +5000ms 或重叠尾音卡住下一句起拍）
    let activeIdx = -1;
    for (let i = 0; i < this.lines.length; i++) {
      const line = this.lines[i];
      const start = line.start !== undefined ? line.start : line.time || 0;
      if (timeMs >= start) {
        activeIdx = i;
      } else {
        break;
      }
    }
    if (activeIdx === -1 && this.lines.length > 0 && timeMs >= (this.lines[0].start || 0)) {
      activeIdx = 0;
    }

    const changed = activeIdx !== this.activeLineIndex;
    this.stepMusicalFrame(timeMs, activeIdx);
    if (changed && activeIdx >= 0) {
      this.activeLineIndex = activeIdx;
      this.onLineChange(activeIdx, this.lines[activeIdx]);
    }

    this.onUpdate(timeMs, currentTimeSec, activeIdx);
  }

  /**
   * 歌词行切换回调
   * @param {number} lineIndex
   * @param {Object} lineData
   */
  onLineChange(_lineIndex, _lineData) {}

  /**
   * 逐帧更新回调 (子类实现)
   * @param {number} timeMs
   * @param {number} timeSec
   * @param {number} activeIndex
   */
  onUpdate(_timeMs, _timeSec, _activeIndex) {}

  /**
   * 启动动画循环
   */
  start() {
    this.isRunning = true;
  }

  /**
   * 暂停动画循环
   */
  stop() {
    this.isRunning = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  /**
   * 应用外观参数
   * @param {Object} settings
   */
  applySettings(settings = {}) {
    this.settings = Object.assign({}, this.settings, settings);
    if (this.viewContainer) {
      if (settings.themeColor) {
        this.themeColor = settings.themeColor;
        this.viewContainer.style.setProperty('--vis-theme-color', settings.themeColor);
      }
      if (settings.highlightColor) {
        this.viewContainer.style.setProperty('--vis-highlight-color', settings.highlightColor);
      }
      if (settings.fontSize) {
        this.viewContainer.style.setProperty('--vis-font-size', `${settings.fontSize}px`);
      }
      if (settings.fontFamily !== undefined) {
        const fk = settings.fontFamily;
        if (!fk || fk === 'default' || fk === 'inherit') {
          this.viewContainer.style.removeProperty('--vis-font-family');
        } else {
          const resolved = (typeof window !== 'undefined' && typeof window.resolveFontFamily === 'function')
            ? window.resolveFontFamily(fk)
            : fk;
          this.viewContainer.style.setProperty('--vis-font-family', resolved);
        }
      }
      if (settings.emotionGlow !== undefined) {
        this.viewContainer.style.setProperty('--emotion-glow', `${parseFloat(settings.emotionGlow) || 10}px`);
      }
    }
    this.onApplySettings(settings);
  }

  /**
   * 子类自定义参数应用
   */
  onApplySettings(_settings) {}

  /**
   * 视口尺寸变化响应
   */
  handleResize() {
    if (!this.viewContainer) return;
    const rect = this.viewContainer.getBoundingClientRect();
    this.width = rect.width || window.innerWidth || 800;
    this.height = rect.height || window.innerHeight || 600;
    this.onResize(this.width, this.height);
  }

  onResize(_width, _height) {}

  /**
   * 销毁与资源释放（含强制回收所有子 Canvas 与 WebGL 上下文，避免 ANGLE D3D11 GPU 进程残留数百 MB 显存/内存）
   */
  destroy() {
    this.stop();
    if (this.viewContainer) {
      try {
        const canvases = typeof this.viewContainer.querySelectorAll === 'function'
          ? this.viewContainer.querySelectorAll('canvas')
          : [];
        for (let i = 0; i < canvases.length; i++) {
          const c = canvases[i];
          if (!c) continue;
          try {
            const gl = c.getContext && (c.getContext('webgl2') || c.getContext('webgl'));
            if (gl && typeof gl.getExtension === 'function') {
              const ext = gl.getExtension('WEBGL_lose_context');
              if (ext && typeof ext.loseContext === 'function') ext.loseContext();
            }
          } catch (_e) { /* 非 WebGL 画布忽略 */ }
          c.width = 0;
          c.height = 0;
        }
      } catch (_e) { /* 兜底忽略 */ }
      if (this.viewContainer.parentNode) {
        this.viewContainer.parentNode.removeChild(this.viewContainer);
      }
    }
    this.viewContainer = null;
    this.lines = [];
    this.direction = null;
    this.musicalFrame = null;
  }
}
