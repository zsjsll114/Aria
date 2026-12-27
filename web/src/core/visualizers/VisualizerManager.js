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
const WEBGL_MODES = new Set(['vitrail', 'hakoniwa', 'voxelium', 'sumi', 'dimension']);
const CONTAINER_MODE_HELPER_CLASSES = ['hako-light-scene', 'vox-light-scene', 'auto-light-dial', 'sumi-light-paper'];
/* ★ 内存与丝滑平衡：WebGL 模式切离即释放（MAX_WEBGL_STANDBY = 0，避免 GPU 显存暴涨），
   轻量 2D/DOM 视觉器保留最多 2 个温热待机实例，切回毫秒级零卡顿。 */
const MAX_STANDBY_INSTANCES = 2;
const MAX_WEBGL_STANDBY = 0;
/* 仅为没有独立无词画面的画布显示曲目信息。保留谱面、纯音乐页、预览和 MOD 的原始语义。 */
const TRACK_HEADING_MODES = new Set(['weave', 'focalcut', 'dimension', 'prism', 'astrolabe']);

export class VisualizerManager {
  constructor() {
    this.registry = new Map();
    this.loaders = new Map();
    this._loadingPromises = new Map();
    /** @type {Map<string, { instance: any, linesRef: any, aiDataRef: any, settingsRef: any, helperClasses: string[], width: number, height: number }>} */
    this._standby = new Map();
    this._pendingDestroys = new Set();
    this._switchGen = 0;
    this._lastTimeSec = 0;
    this._trackTitle = '';
    this._trackArtist = '';
    this._stopped = false;
    this.activeInstance = null;
    this.currentMode = null;
    this.container = null;
    this.lines = [];
    this.aiData = {};
    this.settings = {};
    this._modeSettingsMap = new Map();
    this._onMusicalContextUpdated = () => {
      if (this.activeInstance && typeof this.activeInstance.refreshMusicalDirection === 'function') {
        try {
          this.activeInstance.refreshMusicalDirection();
        } catch (e) {
          logCatch('visManager', e);
        }
      }
    };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('aria:musical-context-updated', this._onMusicalContextUpdated);
    }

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

    /* ★ 先读尺寸再删辅助类：避免 classList.remove 后立刻读 clientWidth/clientHeight 触发同步强制回流 */
    const parkWidth = this.container ? this.container.clientWidth : 0;
    const parkHeight = this.container ? this.container.clientHeight : 0;
    const helperClasses = [];
    if (this.container && this.container.classList) {
      for (let i = 0; i < CONTAINER_MODE_HELPER_CLASSES.length; i++) {
        const cls = CONTAINER_MODE_HELPER_CLASSES[i];
        if (this.container.classList.contains(cls)) {
          helperClasses.push(cls);
          this.container.classList.remove(cls);
        }
      }
    }

    if (MAX_STANDBY_INSTANCES <= 0 || !modeId || WEBGL_MODES.has(modeId) || !inst.viewContainer) {
      /* ★ 先停帧并摘除可见 DOM（<0.1ms），再异步释放 WebGL 上下文/缓冲区，
         避免 gl.loseContext() 同步卡死模式切换首帧 100~390ms */
      try { if (typeof inst.stop === 'function') inst.stop(); } catch (e) { logCatch('visManager', e); }
      try {
        if (inst.viewContainer) {
          if (inst.viewContainer.style) inst.viewContainer.style.display = 'none';
          if (inst.viewContainer.parentNode) inst.viewContainer.parentNode.removeChild(inst.viewContainer);
        }
      } catch (e) { logCatch('visManager', e); }
      if (typeof setTimeout === 'function' && WEBGL_MODES.has(modeId)) {
        const entry = { inst, timer: 0 };
        this._pendingDestroys.add(entry);
        entry.timer = setTimeout(() => {
          this._pendingDestroys.delete(entry);
          try { inst.destroy(); } catch (e) { logCatch('visManager', e); }
        }, 120);
      } else {
        try { inst.destroy(); } catch (e) { logCatch('visManager', e); }
      }
      return;
    }

    try {
      if (typeof inst.stop === 'function') inst.stop();
    } catch (e) {
      logCatch('visManager', e);
    }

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
      width: parkWidth,
      height: parkHeight,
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
    this.registerLazy('automaton', () =>
      import('./AutomatonVisualizer.js').then((m) => m.AutomatonVisualizer)
    );
    this.registerLazy('shadowplay', () =>
      import('./ShadowplayVisualizer.js').then((m) => m.ShadowplayVisualizer)
    );
    this.registerLazy('linebreak', () =>
      import('./LinebreakVisualizer.js').then((m) => m.LinebreakVisualizer)
    );
    this.registerLazy('echomap', () =>
      import('./EchoMapVisualizer.js').then((m) => m.EchoMapVisualizer)
    );
    this.registerLazy('mist', () =>
      import('./MistVisualizer.js').then((m) => m.MistVisualizer)
    );
    this.registerLazy('weave', () =>
      import('./WeaveVisualizer.js').then((m) => m.WeaveVisualizer)
    );
    this.registerLazy('hakoniwa', () =>
      import('./HakoniwaVisualizer.js').then((m) => m.HakoniwaVisualizer)
    );
    this.registerLazy('voxelium', () =>
      import('./VoxeliumVisualizer.js').then((m) => m.VoxeliumVisualizer)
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

  /* 曲目信息只用于空画布上的题签，不伪造歌词行，也不进入 AI、下载或时间轴。 */
  beginTrack(track, emptyLines, timeSec = 0) {
    this._trackTitle = String(track?.title || track?.song || track?.name || '').trim();
    this._trackArtist = String(track?.artist || track?.singer || '').trim();
    this._lastTimeSec = timeSec;
    this.setLyrics(emptyLines, {});
  }

  _syncTrackHeading() {
    const data = this.activeInstance?.viewContainer?.dataset;
    if (!data) return;
    if (this._trackTitle && !this.lines?.length && TRACK_HEADING_MODES.has(this.currentMode)
        && !this._isPreviewContainer(this.container)) {
      data.visTrackTitle = this._trackTitle;
      data.visTrackArtist = this._trackArtist;
    } else {
      delete data.visTrackTitle;
      delete data.visTrackArtist;
    }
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

    if (this.lines?.length || this._trackTitle) {
      this.activeInstance.setLyrics(this.lines, this.aiData);
    }
    this._syncTrackHeading();
    const modeSet = (this.currentMode && this._modeSettingsMap.get(this.currentMode)) || this.settings;
    if (modeSet) {
      this.activeInstance.applySettings(modeSet);
    }
    this._activeMeta = {
      linesRef: this.lines,
      aiDataRef: this.aiData,
    };
    if (typeof this.activeInstance.update === 'function') {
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
        // .visualizer-stage 的 CSS 默认是 display:none；清空内联值会让后续所有歌曲都不可见。
        this.activeInstance.viewContainer.style.display = 'block';
      }
      this.setLyrics(this.lines, this.aiData);
      this.activeInstance.update?.(this._lastTimeSec);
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

    /* ★ 命中温热待机池：毫秒级恢复原实例与 DOM/2D 上下文，零场景重建 */
    const standby = this._standby.get(modeId);
    if (standby && standby.instance && standby.instance.viewContainer
        && standby.instance.viewContainer.isConnected
        && standby.instance.container === this.container) {
      this._standby.delete(modeId);
      const inst = standby.instance;
      this.activeInstance = inst;
      if (inst.viewContainer.style) {
        inst.viewContainer.style.display = 'block';
      }
      if (this.container && this.container.classList && Array.isArray(standby.helperClasses)) {
        for (let i = 0; i < standby.helperClasses.length; i++) {
          this.container.classList.add(standby.helperClasses[i]);
        }
      }
      if (standby.linesRef !== this.lines || standby.aiDataRef !== this.aiData) {
        if (typeof inst.setLyrics === 'function') inst.setLyrics(this.lines, this.aiData);
      }
      this._syncTrackHeading();
      this._activeMeta = {
        linesRef: this.lines,
        aiDataRef: this.aiData,
      };
      const curW = this.container ? this.container.clientWidth : 0;
      const curH = this.container ? this.container.clientHeight : 0;
      if ((curW !== standby.width || curH !== standby.height) && typeof inst.handleResize === 'function') {
        inst.handleResize();
      }
      if (typeof inst.update === 'function') {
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
      this.activeInstance.setLyrics(lines, aiData);
      this._activeMeta = { linesRef: lines, aiDataRef: aiData };
      this._syncTrackHeading();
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
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function' && this._onMusicalContextUpdated) {
      window.removeEventListener('aria:musical-context-updated', this._onMusicalContextUpdated);
    }
    if (this.activeInstance) {
      this.activeInstance.destroy();
      this.activeInstance = null;
    }
    if (this._pendingDestroys && this._pendingDestroys.size > 0) {
      for (const entry of Array.from(this._pendingDestroys)) {
        if (entry.timer) clearTimeout(entry.timer);
        this._pendingDestroys.delete(entry);
        try { entry.inst.destroy(); } catch (e) { logCatch('visManager', e); }
      }
    }
    if (this._standby && this._standby.size > 0) {
      for (const entry of this._standby.values()) {
        try { entry.instance.destroy(); } catch (e) { logCatch('visManager', e); }
      }
      this._standby.clear();
    }
    this._activeMeta = null;
    this._trackTitle = this._trackArtist = '';
    this.currentMode = null;
  }
}
