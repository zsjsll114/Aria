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
const WEBGL_MODES = new Set(['vitrail', 'hakoniwa', 'abyss', 'sumi', 'dimension']);
const CONTAINER_MODE_HELPER_CLASSES = ['hako-light-scene', 'auto-light-dial', 'sumi-light-paper'];
/* ★ 严格内存预算：不保留重型 WebGL/Canvas 待机实例（此前 6 实例/4 WebGL 常驻会吃掉 770MB+ GPU 进程与 350MB+ 渲染内存），
   仅保留 this.registry 的已加载 ES 模块类缓存（<2MB），兼顾低内存与切入免重拉代码。 */
const MAX_STANDBY_INSTANCES = 0;
const MAX_WEBGL_STANDBY = 0;

export class VisualizerManager {
  constructor() {
    this.registry = new Map();
    this.loaders = new Map();
    this._loadingPromises = new Map();
    /** @type {Map<string, { instance: any, linesRef: any, aiDataRef: any, settingsRef: any, helperClasses: string[], width: number, height: number }>} */
    this._standby = new Map();
    this._switchGen = 0;
    this._lastTimeSec = 0;
    this._stopped = false;
    this.activeInstance = null;
    this.currentMode = null;
    this.container = null;
    this.lines = [];
    this.aiData = {};
    this.settings = {};
    this._modeSettingsMap = new Map();

    this._registerBuiltins();
  }

  _isPreviewContainer(container) {
    const c = container || this.container;
    return Boolean(c && c.classList && c.classList.contains('preview-player'));
  }

  _evictStandby(modeId) {
    const entry = this._standby.get(modeId);
    if (!entry) return;
    this._standby.delete(modeId);
    try {
      entry.instance.destroy();
    } catch (e) {
      logCatch('visManager', e);
    }
  }

  _enforceStandbyLimits() {
    let webglCount = 0;
    for (const k of this._standby.keys()) {
      if (WEBGL_MODES.has(k)) webglCount++;
    }
    while (webglCount > MAX_WEBGL_STANDBY) {
      let victim = null;
      for (const k of this._standby.keys()) {
        if (WEBGL_MODES.has(k)) { victim = k; break; }
      }
      if (!victim) break;
      this._evictStandby(victim);
      webglCount--;
    }
    while (this._standby.size > MAX_STANDBY_INSTANCES) {
      const firstKey = this._standby.keys().next().value;
      if (!firstKey) break;
      this._evictStandby(firstKey);
    }
  }

  /** 将当前活跃视觉实例停帧并销毁释放 GPU/WebGL/Canvas 内存（仅当 MAX_STANDBY_INSTANCES > 0 时才泊入待机池） */
  _parkActiveInstance() {
    if (!this.activeInstance) return;
    const modeId = this.currentMode;
    const inst = this.activeInstance;
    this.activeInstance = null;

    if (this.container && this.container.classList) {
      for (let i = 0; i < CONTAINER_MODE_HELPER_CLASSES.length; i++) {
        this.container.classList.remove(CONTAINER_MODE_HELPER_CLASSES[i]);
      }
    }

    if (MAX_STANDBY_INSTANCES <= 0 || !modeId || this._isPreviewContainer(this.container) || !inst.viewContainer) {
      try { inst.destroy(); } catch (e) { logCatch('visManager', e); }
      return;
    }

    try {
      if (typeof inst.stop === 'function') inst.stop();
    } catch (e) {
      logCatch('visManager', e);
    }

    const helperClasses = [];
    if (inst.viewContainer && inst.viewContainer.style) {
      inst.viewContainer.style.display = 'none';
    }

    this._standby.delete(modeId);
    this._standby.set(modeId, {
      instance: inst,
      linesRef: this.lines,
      aiDataRef: this.aiData,
      settingsRef: this._modeSettingsMap.get(modeId) || this.settings,
      helperClasses,
      width: this.container ? this.container.clientWidth : 0,
      height: this.container ? this.container.clientHeight : 0,
    });
    this._enforceStandbyLimits();
  }

  /** 挂起当前视觉实例（切回经典/歌词/PV 等非管理器模式时保留温热缓存） */
  suspend() {
    this._switchGen++;
    this._parkActiveInstance();
    this.currentMode = null;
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
    this.registerLazy('sumi', () =>
      import('./SumiVisualizer.js').then((m) => m.SumiVisualizer)
    );
    this.registerLazy('abyss', () =>
      import('./AbyssVisualizer.js').then((m) => m.AbyssVisualizer)
    );
    this.registerLazy('automaton', () =>
      import('./AutomatonVisualizer.js').then((m) => m.AutomatonVisualizer)
    );
    this.registerLazy('hakoniwa', () =>
      import('./HakoniwaVisualizer.js').then((m) => m.HakoniwaVisualizer)
    );
  }

  register(modeId, visualizerClass) {
    this.registry.set(modeId, visualizerClass);
  }

  registerLazy(modeId, loader) {
    this.loaders.set(modeId, loader);
  }

  unregister(modeId) {
    this._evictStandby(modeId);
    if (this.currentMode === modeId && this.activeInstance) {
      this.activeInstance.destroy();
      this.activeInstance = null;
      this.currentMode = null;
    }
    this.registry.delete(modeId);
    this.loaders.delete(modeId);
    this._loadingPromises.delete(modeId);
    this._modeSettingsMap.delete(modeId);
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
    const modeSet = (this.currentMode && this._modeSettingsMap.get(this.currentMode)) || this.settings;
    if (modeSet) {
      this.activeInstance.applySettings(modeSet);
    }
    this._activeMeta = {
      linesRef: this.lines,
      aiDataRef: this.aiData,
    };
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
    const targetContainer = container || this.container;
    if (this.currentMode === modeId && this.activeInstance && targetContainer === this.container) {
      this._stopped = false;
      if (this.activeInstance.viewContainer && this.activeInstance.viewContainer.style) {
        this.activeInstance.viewContainer.style.display = '';
      }
      if (typeof this.activeInstance.start === 'function') {
        try { this.activeInstance.start(); } catch (e) { logCatch('visManager', e); }
      }
      return this.activeInstance;
    }

    const gen = ++this._switchGen;
    this._parkActiveInstance();

    this.currentMode = modeId;
    this.container = targetContainer;
    this._stopped = false;

    if (!this.has(modeId)) {
      return null;
    }

    /* ★ 命中温热待机池：毫秒级恢复原实例与 WebGL/DOM 上下文，零着色器编译与场景重建 */
    const standby = this._standby.get(modeId);
    if (standby && standby.instance && standby.instance.viewContainer
        && standby.instance.viewContainer.isConnected
        && standby.instance.container === this.container
        && !this._isPreviewContainer(this.container)) {
      this._standby.delete(modeId);
      const inst = standby.instance;
      this.activeInstance = inst;
      if (inst.viewContainer.style) {
        inst.viewContainer.style.display = '';
      }
      if (this.container && this.container.classList && Array.isArray(standby.helperClasses)) {
        for (let i = 0; i < standby.helperClasses.length; i++) {
          this.container.classList.add(standby.helperClasses[i]);
        }
      }
      if (standby.linesRef !== this.lines || standby.aiDataRef !== this.aiData) {
        if (this.lines && this.lines.length > 0 && typeof inst.setLyrics === 'function') {
          inst.setLyrics(this.lines, this.aiData);
        }
      }
      this._activeMeta = {
        linesRef: this.lines,
        aiDataRef: this.aiData,
      };
      const curW = this.container ? this.container.clientWidth : 0;
      const curH = this.container ? this.container.clientHeight : 0;
      if ((curW !== standby.width || curH !== standby.height) && typeof inst.handleResize === 'function') {
        inst.handleResize();
      }
      if (this._lastTimeSec > 0 && typeof inst.update === 'function') {
        inst.update(this._lastTimeSec);
      }
      if (!this._stopped && typeof inst.start === 'function') {
        inst.start();
      }
      return inst;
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
      if (this._activeMeta && this._activeMeta.linesRef === lines && this._activeMeta.aiDataRef === aiData) {
        return;
      }
      this._activeMeta = { linesRef: lines, aiDataRef: aiData };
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
    if (this.currentMode) {
      this._modeSettingsMap.set(this.currentMode, Object.assign({}, this._modeSettingsMap.get(this.currentMode), settings));
    }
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
    if (this._standby && this._standby.size > 0) {
      for (const entry of this._standby.values()) {
        try { entry.instance.destroy(); } catch (e) { logCatch('visManager', e); }
      }
      this._standby.clear();
    }
    this._activeMeta = null;
    this.currentMode = null;
  }
}
