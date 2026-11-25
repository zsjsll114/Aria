import { logCatch } from '../../services/log.js';

/**
 * VisualizerManager.js
 * 歌词视觉引擎统一调度中心 (Visualizer Manager)
 *
 * ★ 懒加载策略：7 套内置视觉器改为动态 import() 按需加载，
 *   避免冷启动在默认/经典歌词模式下提前拉取解析 450KB+ 视觉引擎代码。
 *   加载期间调用的 setLyrics / applySettings / applyPerformanceProfile / update
 *   会暂存在管理器状态上，模块落地后按当前播放时刻无缝挂载；若加载完成前已切走或
 *   destroy，则通过代际号 _switchGen 丢弃过期回调，杜绝重影与泄漏。
 */
export class VisualizerManager {
  constructor() {
    this.registry = new Map();
    this.loaders = new Map();
    this._loadingPromises = new Map();
    this._switchGen = 0;
    this._lastTimeSec = 0;
    this._stopped = false;
    this.activeInstance = null;
    this.currentMode = null;
    this.container = null;
    this.lines = [];
    this.aiData = {};
    this.settings = {};

    this._registerBuiltins();
  }

  _registerBuiltins() {
    this.registerLazy('dimension', () =>
      import('./DimensionVisualizer.js').then((m) => m.DimensionVisualizer)
    );
    this.registerLazy('letterpress', () =>
      import('./LetterpressVisualizer.js').then((m) => m.LetterpressVisualizer)
    );
    /* ★ 字面 · Jizura（2026-10-06）：JIZURA 引擎移植（MIT © 2026 hakoniwa）。
       注册在这里 = 自动获得容器/生命周期/歌词下发/每帧时钟/性能档/后台节流/设置分发
       （见 JizuraVisualizer 头注释），以及 220 的 switchView 通用分支。 */
    this.registerLazy('jizura', () =>
      import('./jizura/JizuraVisualizer.js').then((m) => m.JizuraVisualizer)
    );
    this.registerLazy('prism', () =>
      import('./PrismVisualizer.js').then((m) => m.PrismVisualizer)
    );
    this.registerLazy('astrolabe', () =>
      import('./AstrolabeVisualizer.js').then((m) => m.AstrolabeVisualizer)
    );
    this.registerLazy('vitrail', () =>
      import('./VitrailVisualizer.js').then((m) => m.VitrailVisualizer)
    );
    this.registerLazy('focalcut', () =>
      import('./FocalCutVisualizer.js').then((m) => m.FocalCutVisualizer)
    );
  }

  register(modeId, visualizerClass) {
    this.registry.set(modeId, visualizerClass);
  }

  registerLazy(modeId, loader) {
    this.loaders.set(modeId, loader);
  }

  has(modeId) {
    return this.registry.has(modeId) || this.loaders.has(modeId);
  }

  /**
   * 预加载指定视觉模式模块（幂等、并发合并）。
   * @param {string} modeId
   * @returns {Promise<any>}
   */
  preload(modeId) {
    if (this.registry.has(modeId)) {
      return Promise.resolve(this.registry.get(modeId));
    }
    if (this._loadingPromises.has(modeId)) {
      return this._loadingPromises.get(modeId);
    }
    const loader = this.loaders.get(modeId);
    if (!loader) {
      return Promise.resolve(null);
    }
    let raw;
    try {
      raw = loader();
    } catch (e) {
      logCatch('visManager', e);
      return Promise.resolve(null);
    }
    const p = Promise.resolve(raw)
      .then((Cls) => {
        if (Cls) this.registry.set(modeId, Cls);
        this._loadingPromises.delete(modeId);
        return Cls || null;
      })
      .catch((e) => {
        this._loadingPromises.delete(modeId);
        logCatch('visManager', e);
        return null;
      });
    this._loadingPromises.set(modeId, p);
    return p;
  }

  _mountClass(VisualizerCls) {
    if (!VisualizerCls) return null;
    this.activeInstance = new VisualizerCls(this.container);
    this.activeInstance.init(this.container);

    if (this.perfProfile) {
      if (typeof this.activeInstance.setPerfConfig === 'function') {
        this.activeInstance.setPerfConfig({
          dimension: this.perfDimension,
          vfx: this.perfVfx,
        });
      }
    }

    if (this.lines && this.lines.length > 0) {
      this.activeInstance.setLyrics(this.lines, this.aiData);
    }
    if (this.settings) {
      this.activeInstance.applySettings(this.settings);
    }
    if (this._lastTimeSec > 0 && typeof this.activeInstance.update === 'function') {
      this.activeInstance.update(this._lastTimeSec);
    }
    if (!this._stopped) {
      this.activeInstance.start();
    }
    return this.activeInstance;
  }

  /**
   * 切换到目标视觉模式
   * @param {string} modeId 模式标识
   * @param {HTMLElement} container 挂载容器
   */
  switchMode(modeId, container) {
    const gen = ++this._switchGen;
    if (this.activeInstance) {
      this.activeInstance.destroy();
      this.activeInstance = null;
    }

    this.currentMode = modeId;
    this.container = container || this.container;
    this._stopped = false;

    if (!this.has(modeId)) {
      return null;
    }

    if (this.registry.has(modeId)) {
      return this._mountClass(this.registry.get(modeId));
    }

    this.preload(modeId).then((VisualizerCls) => {
      if (!VisualizerCls || gen !== this._switchGen || this.currentMode !== modeId) {
        return;
      }
      this._mountClass(VisualizerCls);
    });
    return null;
  }

  setLyrics(lines = [], aiData = {}) {
    this.lines = lines;
    this.aiData = aiData;
    if (this.activeInstance) {
      this.activeInstance.setLyrics(lines, aiData);
    }
  }

  update(currentTimeSec = 0) {
    this._lastTimeSec = currentTimeSec;
    if (this.activeInstance) {
      this.activeInstance.update(currentTimeSec);
    }
  }

  applySettings(settings = {}) {
    this.settings = Object.assign({}, this.settings, settings);
    if (this.activeInstance) {
      this.activeInstance.applySettings(settings);
    }
  }

  /**
   * ★ 性能分档下发：VisualizerManager 管理的模式（浮空/活字/霓虹）原本完全未消费
   * 性能分档，导致低性能/无 GPU 设备上粒子、阴影、发光等尺寸固定拖垮帧率。
   * 这里把档位参数缓存给后续创建的实例，并即时应用到当前实例。
   */
  applyPerformanceProfile(profile = {}) {
    this.perfProfile = profile;
    this.perfTunnel = profile.tunnel || null;
    this.perfDimension = profile.dimension || null;
    this.perfVfx = profile.vfx || null;
    if (this.activeInstance) {
      if (typeof this.activeInstance.setPerfConfig === 'function') {
        this.activeInstance.setPerfConfig({
          dimension: this.perfDimension,
          vfx: this.perfVfx,
        });
      }
    }
  }

  /** 供外部引擎读取当前生效的视觉效果矩阵（含设置项手动覆盖），
      词云/飞入等非本管理器模式也统一从这里取 */
  getVfx() {
    if (typeof window !== 'undefined' && typeof window.getPerfVfx === 'function') {
      return window.getPerfVfx();
    }
    return this.perfVfx || {};
  }

  handleResize() {
    if (this.activeInstance) {
      this.activeInstance.handleResize();
    }
  }

  /**
   * 暂停当前视觉实例的动画循环（保留实例与 DOM，可被 start() 唤醒）。
   * ★ 2026-10-03：此前本类**没有** stop/start。settings 面板预览引擎里
   *   `previewEngine.stop()` 一直在调 `this.visManager.stop()` —— 那是 TypeError，
   *   被 logCatch 吞掉，于是「诗镜(verse)/维度」这类走 VisualizerManager 的预览实例
   *   在关闭设置后依旧满帧渲染（隐藏 overlay 后面），持续吃 GPU/帧预算，
   *   表现为「打开外观设置后英文逐字歌词概率性变卡」。
   */
  stop() {
    this._stopped = true;
    if (this.activeInstance && typeof this.activeInstance.stop === 'function') {
      try { this.activeInstance.stop(); } catch (e) { logCatch('visManager', e); }
    }
  }

  /** 唤醒当前视觉实例（与 stop() 配对，用于重新打开设置页/切回外观 Tab） */
  start() {
    this._stopped = false;
    if (this.activeInstance && typeof this.activeInstance.start === 'function') {
      try { this.activeInstance.start(); } catch (e) { logCatch('visManager', e); }
    }
  }

  destroy() {
    this._switchGen++;
    this._stopped = false;
    if (this.activeInstance) {
      this.activeInstance.destroy();
      this.activeInstance = null;
    }
    this.currentMode = null;
  }
}
