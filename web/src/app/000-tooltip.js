/* ============================================================
 * 000-tooltip.js — 全局统一样式 tooltip（黑色圆角矩形 + 文本）
 * ------------------------------------------------------------
 * 无论元素用 data-tooltip 还是原生 title，悬停时统一渲染为
 * 右上角按钮区同款气泡。气泡挂在 <body>（position:fixed），
 * entirely 不随任何父级元素旋转/缩放动画——即使悬停的按钮自身
 * 在旋转（如收藏按钮的 SVG），气泡也不会跟着转。
 * 同时把元素的原生 title 迁移为 data-tooltip 并移除 title，
 * 消除系统「白色矩形」原生 tooltip。
 * ============================================================ */
import { saveSettings } from './180-boot-config.js';
import { logCatch } from '../services/log.js';
import { ACCENT_PRESETS, DEFAULT_ACCENT } from '../config/themePalette.js';
import { esc } from '../utils/formatters.js';
(function () {
  if (document.getElementById('aria-tip')) return;

  /* 注入全局样式（随模块自带的样式，任何页面加载本模块即可生效） */
  var style = document.createElement('style');
  style.textContent = `
    #aria-tip {
      position: fixed;
      z-index: 2147483647;
      transform: translate(-50%, 0);
      background: rgba(0, 0, 0, 0.86);
      color: #fff;
      font-size: 11px;
      font-weight: 600;
      line-height: 1;
      font-family: var(--app-font-family, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif);
      padding: 6px 10px;
      border-radius: 6px;
      white-space: nowrap;
      max-width: 60vw;
      overflow: hidden;
      text-overflow: ellipsis;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
      border: 1px solid rgba(255, 255, 255, 0.10);
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
      transition: opacity 0.15s ease, visibility 0.15s ease;
    }
    #aria-tip.visible { opacity: 1; visibility: visible; }
  `;
  document.head.appendChild(style);

  var tip = document.createElement('div');
  tip.id = 'aria-tip';
  tip.setAttribute('role', 'tooltip');
  tip.style.display = 'none';
  document.body.appendChild(tip);

  function getTooltipText(node) {
    if (!node || node.nodeType !== 1) return '';
    /* 表单控件保留原生 title 语义 */
    var tag = node.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'OPTION') return '';
    var dt = node.getAttribute('data-tooltip');
    if (dt) return dt.trim();
    var t = node.getAttribute('title');
    if (t && t.trim()) {
      /* 彻底迁移 title → data-tooltip 并移除 title，防止后续代码重写 title 导致原生灰框白底气泡与黑色气泡重叠 */
      node.setAttribute('data-tooltip', t.trim());
      node.removeAttribute('title');
      return t.trim();
    }
    return '';
  }

  var tipVisible = false;
  var tipLastText = '';

  function showAt(el) {
    var text = getTooltipText(el);
    if (!text) { hide(); return; }
    /* ★ 性能：鼠标在同一带提示控件的子节点（SVG/path/span）间移动时直接跳过，避免反复触发同步布局 */
    if (tipVisible && tip._for === el && tipLastText === text) return;
    tipLastText = text;
    if (tip.textContent !== text) tip.textContent = text;
    var r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) { hide(); return; }
    var cx = r.left + r.width / 2;

    if (!tipVisible) {
      tip.style.display = 'block';
    }
    /* 定位前需先让布局生效以获得自身尺寸 */
    var tw = tip.offsetWidth;
    var th = tip.offsetHeight;

    var left = cx;
    var top = r.bottom + 8;               /* 默认下方 */
    if (top + th > window.innerHeight - 6) {
      top = r.top - th - 8;               /* 容量不足则移到上方 */
    }
    left = Math.max(tw / 2 + 4, Math.min(window.innerWidth - tw / 2 - 4, left));

    tip.style.left = Math.round(left) + 'px';
    tip.style.top = Math.round(top) + 'px';
    if (!tipVisible) {
      tip.classList.add('visible');
      tipVisible = true;
    }
    /* 记录本次关联目标，供 mouseout 判断 */
    tip._for = el;
  }

  function hide() {
    if (!tipVisible && !tip._for) return;
    tipVisible = false;
    tipLastText = '';
    tip.classList.remove('visible');
    tip.style.display = 'none';
    tip._for = null;
  }

  /* 事件委托（capture 阶段保证抢先于其它 stopPropagation 逻辑） */
  document.addEventListener('mouseover', function (e) {
    var node = e.target;
    var el = node && node.closest ? node.closest('[data-tooltip],[title]') : null;
    if (!el || el === tip || tip.contains(el)) {
      if (tipVisible) hide();
      return;
    }
    showAt(el);
  }, true);

  document.addEventListener('mouseout', function (e) {
    if (!tipVisible) return;
    var from = e.target;
    var to = e.relatedTarget;
    if (!from) return;
    /* 仍经由 data-tooltip 祖先，则不隐藏 / 或多级悬停 */
    var next = to && to.closest ? to.closest('[data-tooltip],[title]') : null;
    if (next && next === tip._for) return;
    if (from === tip._for || !(tip._for && tip._for.contains(from))) {
      hide();
    }
  }, true);

  ['click', 'keydown', 'blur'].forEach(function (evt) {
    document.addEventListener(evt, hide, true);
  });
  /* ★ scroll 单独处理：视觉模式（PV/词云/谱线等）的 rAF 连续滚动会每帧触发
     capture 级 hide，tooltip 闪几下后永久消失（鼠标停住后没有 mouseover 再补显示）。
     播器舞台内部的滚动忽略；真实列表滚动仍隐藏。 */
  document.addEventListener('scroll', function (e) {
    var t = e.target;
    if (t && t.nodeType === 1 && t.closest && t.closest('.player-container, .visualizer-stage, .preview-player')) return;
    hide();
  }, true);
  window.addEventListener('resize', hide);

  Aria.__hideAriaTip = hide;
})();

/* ============================================================
 * ★ OOBE：首次打开引导（一次性）。五步：
 *   1) 性能偏好（自动/流畅优先/均衡/画质优先 → aria_perf_pref）
 *   2) 自建服务平台开关（selfhost_prefs 同构写回，扫码仍去设置页）
 *   3) Now Playing 接管（接管其它播放器 → 写 appSettings.nowPlaying + saveSettings）
 *   4) 初始主题色（写 appSettings.interface.themeColor + 190 的 applyThemeColor）
 *   5) 音乐偏好（本地/流媒体/两者 → aria_music_pref）
 * 完成后写 aria_oobe_done，不再弹出；全程 try/catch，任何异常静默。
 * ============================================================ */
(function () {
  var OOBE_KEY = 'aria_oobe_done';
  /* ★ 修复（2026-09-23）：原先在 IIFE 顶层读到 aria_oobe_done 就整体 return，
     导致 window.showAriaOobe 永远不会被定义——完成过引导的用户点
     「重新运行初始设置」按钮静默无效。守卫移入 schedule()（只管自动弹出），
     全局入口无条件暴露。 */
  var _done = false;
  try {
    _done = !!localStorage.getItem(OOBE_KEY);
  } catch (e) { _done = true; }

  function jsonGet(k, fallback) {
    try { return JSON.parse(localStorage.getItem(k)) || fallback; } catch (e) { return fallback; }
  }
  function jsonSet(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 静默 */ }
  }

  /* 延迟到首帧与资源之后渲染，避免遮挡启动屏；已完成过引导则不自动弹出 */
  function schedule() {
    if (_done) return;
    if (document.readyState === 'complete') setTimeout(build, 900);
    else window.addEventListener('load', function () { setTimeout(build, 900); });
  }

  function build() {
    if (document.getElementById('ariaOobeOverlay')) return;
    var style = document.createElement('style');
    style.textContent = `
      #ariaOobeOverlay{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;background:transparent;backdrop-filter:none;-webkit-backdrop-filter:none}
      #ariaOobeOverlay::before{content:'';position:absolute;inset:0;z-index:-1;pointer-events:none;background:rgba(8,10,18,.44);backdrop-filter:blur(16px) saturate(165%);-webkit-backdrop-filter:blur(16px) saturate(165%);animation:ariaOobeFade .35s cubic-bezier(0.1,0.9,0.2,1)}
      @keyframes ariaOobeFade{from{opacity:0}to{opacity:1}}
      @keyframes ariaOobePop{from{opacity:0;transform:scale(0.96) translateY(16px)}to{opacity:1;transform:scale(1) translateY(0)}}
      @keyframes ariaOobeSlideRight{from{opacity:0;transform:translateX(24px)}to{opacity:1;transform:translateX(0)}}
      @keyframes ariaOobeSlideLeft{from{opacity:0;transform:translateX(-24px)}to{opacity:1;transform:translateX(0)}}
      
      /* Win11 风格双栏大卡片 (Mica / Fluent Acrylic 质感) */
      .aria-oobe-card.win11-oobe{
        width:min(800px,94vw);
        min-height:480px;
        /* ★ 标准毛玻璃配方（AGENTS 约束 16，照 .search-modal 抄）：原先是
           rgba(26,29,38,.92) 的近实心暗板 + blur(40px)——92% 不透明底把模糊完全
           盖住了，看着就是「没有毛玻璃」。现在玻璃只有一处事实源，别再改回实色。 */
        background:rgba(255,255,255,.12);
        backdrop-filter:saturate(2) blur(40px);
        -webkit-backdrop-filter:saturate(2) blur(40px);
        border:1px solid rgba(255,255,255,.18);
        border-radius:24px;
        padding:32px 36px 24px;
        color:rgba(255,255,255,.94);
        box-shadow:0 8px 32px rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.15);
        font-family:var(--app-font-family,"Segoe UI Variable Text","Segoe UI","PingFang SC","Microsoft YaHei",sans-serif);
        animation:ariaOobePop .4s cubic-bezier(0.1,0.9,0.2,1);
        display:flex;
        flex-direction:column;
        box-sizing:border-box;
      }
      /* ★ 同一份玻璃必须配一条退化：模糊的代价在合成器软件光栅化，
         无显卡/低性能档要退回实色（选择器锚在 #ariaRoot 上才顶得住组件特异性，约束 12）。 */
      html#ariaRoot.is-software-renderer .aria-oobe-card.win11-oobe,
      html#ariaRoot body.perf-low .aria-oobe-card.win11-oobe{
        background:rgba(24,26,34,.96);
        backdrop-filter:none;
        -webkit-backdrop-filter:none;
      }
      html#ariaRoot.is-software-renderer #ariaOobeOverlay,
      html#ariaRoot body.perf-low #ariaOobeOverlay,
      html#ariaRoot.is-software-renderer #ariaOobeOverlay::before,
      html#ariaRoot body.perf-low #ariaOobeOverlay::before{
        backdrop-filter:none;
        -webkit-backdrop-filter:none;
      }
      
      .aria-oobe-layout{display:flex;gap:36px;flex:1;min-height:350px}
      
      /* 左侧 Win11 风格 Hero 专栏 */
      .aria-oobe-hero{width:240px;flex-shrink:0;display:flex;flex-direction:column}
      .aria-oobe-app-badge{display:flex;align-items:center;gap:10px;margin-bottom:18px}
      .aria-oobe-app-icon{
        width:34px;height:34px;display:flex;align-items:center;justify-content:center;
        border-radius:10px;
        /* ★ 纯色微透明底座（2026-09-25）：此前用主题色渐变底座，与彩色图标本体两层高饱和
           背景互相打架，徽章底部（蓝色圆块+深青字干压在红色渐变上）糊成一团。
           静音底座让图标成为唯一的彩色主体，与 OOBE 毛玻璃语言一致（同 base.css 标题栏按钮 rgba(255,255,255,.08)）。 */
        background:rgba(255,255,255,.1);
        box-shadow:inset 0 1px 0 rgba(255,255,255,.12), 0 2px 10px rgba(0,0,0,.3);
      }
      .aria-oobe-app-name{font-size:16px;font-weight:800;color:#fff;letter-spacing:.4px}
      .aria-oobe-step-tag{
        font-size:12px;font-weight:600;color:var(--theme-color,#68C79F);
        margin-bottom:8px;letter-spacing:.3px;
      }
      .aria-oobe-hero-title{font-size:22px;font-weight:700;line-height:1.3;margin:0 0 12px;color:#fff;letter-spacing:-.2px}
      .aria-oobe-hero-sub{font-size:12.5px;color:rgba(255,255,255,.65);line-height:1.6;margin:0 0 20px;flex:1}
      
      /* Win11 胶囊式平滑进度槽 */
      .aria-oobe-progress-track{width:100%;height:4px;background:rgba(255,255,255,.12);border-radius:2px;overflow:hidden;margin-top:auto}
      .aria-oobe-progress-fill{height:100%;background:var(--theme-color,#68C79F);border-radius:2px;transition:width .35s cubic-bezier(0.1,0.9,0.2,1)}
      
      /* 右侧内容区 (Fluent 选项卡与平滑横向转场) */
      .aria-oobe-content{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center}
      .aria-oobe-body{display:flex;flex-direction:column;gap:10px}
      .aria-oobe-body.slide-right{animation:ariaOobeSlideRight .3s cubic-bezier(0.1,0.9,0.2,1)}
      .aria-oobe-body.slide-left{animation:ariaOobeSlideLeft .3s cubic-bezier(0.1,0.9,0.2,1)}
      
      .aria-oobe-opt{display:flex;flex-direction:column;gap:10px}
      
      /* Win11 Fluent 风格交互卡片项 */
      .aria-oobe-card-item{
        display:flex;gap:14px;align-items:center;padding:14px 18px;border-radius:12px;
        border:1px solid rgba(255,255,255,.10);background:rgba(255,255,255,.04);
        cursor:pointer;transition:border-color .2s,background .2s,transform .2s cubic-bezier(0.1,0.9,0.2,1);
      }
      .aria-oobe-card-item:hover{
        border-color:rgba(255,255,255,.26);background:rgba(255,255,255,.08);
        transform:translateY(-2px);
      }
      .aria-oobe-card-item.sel{
        border-color:var(--theme-color,#68C79F);
        background:color-mix(in srgb,var(--theme-color,#68C79F) 14%,rgba(255,255,255,.04));
        box-shadow:0 4px 16px color-mix(in srgb,var(--theme-color,#68C79F) 12%,transparent);
      }
      .aria-oobe-radio{
        width:18px;height:18px;flex:0 0 18px;border-radius:50%;
        border:2px solid rgba(255,255,255,.35);box-sizing:border-box;transition:all .2s cubic-bezier(0.1,0.9,0.2,1);
      }
      .aria-oobe-card-item.sel .aria-oobe-radio{
        border-color:var(--theme-color,#68C79F);
        background:radial-gradient(circle,var(--theme-color,#68C79F) 0 45%,transparent 50%);
        transform:scale(1.05);
      }
      .aria-oobe-title{font-size:14px;font-weight:600;margin-bottom:3px;color:#fff}
      .aria-oobe-desc{font-size:12px;color:rgba(255,255,255,.62);line-height:1.5}
      
      .aria-oobe-switch{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:14px}
      .aria-oobe-toggle{
        text-align:center;padding:16px 10px;border-radius:12px;border:1px solid rgba(255,255,255,.10);
        background:rgba(255,255,255,.04);cursor:pointer;font-size:13px;transition:all .2s;
      }
      .aria-oobe-toggle:hover{background:rgba(255,255,255,.08);border-color:rgba(255,255,255,.24);transform:translateY(-1px)}
      .aria-oobe-toggle.on{border-color:var(--theme-color,#68C79F);background:color-mix(in srgb,var(--theme-color,#68C79F) 14%,transparent);box-shadow:0 4px 14px color-mix(in srgb,var(--theme-color,#68C79F) 15%,transparent)}
      /* 主题色色板：选中态用主题色底 + 主题色描边（和 .aria-oobe-toggle.on 同一套算法），
         以前是内联的中性白底，选了颜色背景不跟着变 */
      .aria-oobe-swatches{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
      .aria-oobe-colorchip{
        display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:10px;
        background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.10);
        cursor:pointer;transition:background .2s var(--e-enter-soft, ease),border-color .2s var(--e-enter-soft, ease);
      }
      .aria-oobe-colorchip:hover{background:rgba(255,255,255,.08);border-color:rgba(255,255,255,.24)}
      .aria-oobe-colorchip.sel{
        border-color:var(--theme-color,#68C79F);
        background:color-mix(in srgb,var(--theme-color,#68C79F) 14%,transparent);
      }
      .aria-oobe-swatch{width:20px;height:20px;border-radius:50%;flex:0 0 auto}
      .aria-oobe-swatch-name{font-size:12.5px;font-weight:600;color:#fff}
      
      .aria-oobe-scan-row{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
      .aria-oobe-scan-btn{
        padding:10px 8px;border-radius:10px;border:1px solid rgba(255,255,255,.15);
        background:rgba(255,255,255,.06);color:#fff;font-size:12px;font-weight:600;
        cursor:pointer;transition:all .2s cubic-bezier(0.1,0.9,0.2,1);
      }
      .aria-oobe-scan-btn:hover{
        border-color:var(--theme-color,#68C79F);
        background:color-mix(in srgb,var(--theme-color,#68C79F) 16%,transparent);
        transform:translateY(-1px);
      }
      .aria-oobe-src-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-bottom:12px}
      .aria-oobe-src-pill{
        display:flex;align-items:center;justify-content:space-between;gap:8px;
        padding:8px 11px;border-radius:10px;border:1px solid rgba(255,255,255,.10);
        background:rgba(255,255,255,.04);cursor:pointer;transition:background .18s ease,border-color .18s ease;
      }
      .aria-oobe-src-pill:hover{background:rgba(255,255,255,.08)}
      .aria-oobe-src-pill.on{
        border-color:color-mix(in srgb,var(--theme-color,#68C79F) 72%,transparent);
        background:color-mix(in srgb,var(--theme-color,#68C79F) 15%,transparent);
      }
      .aria-oobe-src-name{font-size:12.5px;font-weight:600;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .aria-oobe-src-state{font-size:10.5px;color:rgba(255,255,255,.55);flex:0 0 auto}
      .aria-oobe-src-pill.on .aria-oobe-src-state{color:var(--theme-color,#68C79F)}
      .aria-oobe-qr-box{
        margin-top:10px;padding:10px 12px;border-radius:11px;display:flex;align-items:center;gap:12px;
        background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);
      }
      .aria-oobe-qr-box img{width:92px;height:92px;border-radius:8px;background:#fff;padding:4px;object-fit:contain;flex:0 0 auto}
      
      /* Win11 底部操作栏 */
      .aria-oobe-foot{display:flex;align-items:center;justify-content:space-between;margin-top:28px;padding-top:18px;border-top:1px solid rgba(255,255,255,.08)}
      .aria-oobe-foot-left{display:flex;align-items:center;gap:10px}
      .aria-oobe-foot-right{display:flex;align-items:center;gap:12px}
      
      .aria-oobe-dots{display:flex;align-items:center;gap:6px}
      .aria-oobe-dot{width:6px;height:6px;border-radius:3px;background:rgba(255,255,255,.22);transition:all .3s cubic-bezier(0.1,0.9,0.2,1)}
      .aria-oobe-dot.on{width:20px;background:var(--theme-color,#68C79F);box-shadow:0 0 8px color-mix(in srgb,var(--theme-color,#68C79F) 40%,transparent)}
      
      .aria-oobe-btn{border:0;border-radius:8px;padding:9px 24px;font-size:13.5px;cursor:pointer;font-weight:600;transition:all .2s cubic-bezier(0.1,0.9,0.2,1)}
      .aria-oobe-btn.ghost{background:transparent;color:rgba(255,255,255,.65)}
      .aria-oobe-btn.ghost:hover{color:#fff;background:rgba(255,255,255,.08)}
      .aria-oobe-btn.primary{
        background:var(--theme-color,#68C79F);color:#150f04;
        box-shadow:0 4px 14px color-mix(in srgb,var(--theme-color,#68C79F) 35%,transparent);
      }
      .aria-oobe-btn.primary:hover{filter:brightness(1.1);transform:scale(1.02)}
      .aria-oobe-btn.primary:active{transform:scale(0.98)}
    `;
    document.head.appendChild(style);

    var overlay = document.createElement('div');
    overlay.id = 'ariaOobeOverlay';
    overlay.innerHTML = `
      <div class="aria-oobe-card win11-oobe">
        <div class="aria-oobe-layout">
          <div class="aria-oobe-hero">
            <div class="aria-oobe-app-badge">
              <div class="aria-oobe-app-icon">
                <img src="/icons/icon.png" alt="" draggable="false" style="width:26px;height:26px;object-fit:contain;border-radius:7px;display:block;" />
              </div>
              <span class="aria-oobe-app-name">Aria</span>
            </div>
            <div class="aria-oobe-step-tag" id="ariaOobeStepTag">步骤 1 / 4</div>
            <h2 class="aria-oobe-hero-title" id="ariaOobeTitle">视觉模式偏好</h2>
            <p class="aria-oobe-hero-sub" id="ariaOobeSub">按步骤选择偏好设置，可随时在设置面板更改</p>
            <div class="aria-oobe-progress-track">
              <div class="aria-oobe-progress-fill" id="ariaOobeProgressFill" style="width:25%"></div>
            </div>
          </div>
          <div class="aria-oobe-content">
            <div class="aria-oobe-body" id="ariaOobeBody"></div>
          </div>
        </div>
        <div class="aria-oobe-foot">
          <div class="aria-oobe-foot-left">
            <button class="aria-oobe-btn ghost" id="ariaOobeBack" style="display:none">上一步</button>
            <button class="aria-oobe-btn ghost" id="ariaOobeSkip">跳过引导</button>
          </div>
          <div class="aria-oobe-dots" id="ariaOobeDots"></div>
          <div class="aria-oobe-foot-right">
            <button class="aria-oobe-btn primary" id="ariaOobeNext">下一步</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    var step = 0;
    var lastStep = 0;
    /* ★ 语言初值必须问 i18n 本身。原先读的是 localStorage.getItem('aria_language')，
       而 i18n 用的键是 aria_i18n_lang（i18n.js:7）——那个键从来没人写过，于是
       英文模式下向导第 0 步仍然预选「简体中文」，看起来就像向导不认识当前语言。 */
    var langPref = (typeof globalThis.AriaI18n !== 'undefined' && globalThis.AriaI18n.getLanguage
      && globalThis.AriaI18n.getLanguage()) || 'zh-CN';
    var perfPref = 'auto';                                       /* auto|low|balanced|high */
    var qualityPref = 'lossless';                                /* lossless|exhigh|standard */
    var emotionGlowPref = true;                                  /* AI 情感词高亮与微光 */
    var shEnabled = jsonGet('selfhost_prefs', null) || { enabled: { kugou: true, qq: true, netease: true }, dailySource: 'netease' };
    var oobeSourceIds = ['netease', 'qq', 'kugou', 'bodian', 'qishui', 'ytmusic', 'spotify', 'apple', 'feiniu', 'lx', 'navidrome'];
    var oobeSourceMap = {
      netease: shEnabled.enabled.netease !== false,
      qq: shEnabled.enabled.qq !== false,
      kugou: shEnabled.enabled.kugou !== false,
      bodian: false,
      qishui: false,
      ytmusic: false,
      spotify: false,
      apple: false,
      feiniu: false,
      lx: false,
      navidrome: false,
    };
    var oobeSourceTouched = {};
    var oobeExtraQr = { id: '', key: '', img: '', msg: '', timer: 0 };
    var stopOobeExtraQr = function () {
      if (oobeExtraQr.timer) { clearInterval(oobeExtraQr.timer); oobeExtraQr.timer = 0; }
      oobeExtraQr.id = ''; oobeExtraQr.key = ''; oobeExtraQr.img = ''; oobeExtraQr.msg = '';
    };
    if (typeof fetch === 'function') {
      fetch('/api/sources/registry')
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          if (d && d.ok && Array.isArray(d.platforms)) {
            d.platforms.forEach(function (p) {
              if (p && p.id && !oobeSourceTouched[p.id]) {
                oobeSourceMap[p.id] = Boolean(p.enabled);
              }
            });
            if (step === 3 && overlay.isConnected) render();
          }
        })
        .catch(function (e) { logCatch('oobe', e); });
    }
    var themeColor = DEFAULT_ACCENT;                             /* 初始主题色（松雨） */

    var T = {
      0: {
        title: '界面语言 · Language', sub: '选择界面显示语言，可随时在设置中更改',
        render: function (el) {
          el.innerHTML = '<div class="aria-oobe-opt">' + [
            { v: 'zh-CN', t: '简体中文 (Simplified Chinese)', d: '默认语言，界面文案与排版完全本地化' },
            { v: 'en-US', t: 'English (United States)', d: 'Full English interface' }
          ].map(function (o) {
            return '<div class="aria-oobe-card-item" data-v="' + o.v + '" data-role="lang">' +
              '<div class="aria-oobe-radio"></div><div><div class="aria-oobe-title">' + o.t + '</div>' +
              '<div class="aria-oobe-desc">' + o.d + '</div></div></div>';
          }).join('') + '</div>';

          el.querySelectorAll('[data-role="lang"]').forEach(function (it) {
            it.addEventListener('click', function () {
              el.querySelectorAll('[data-role="lang"]').forEach(function (x) { x.classList.remove('sel'); });
              it.classList.add('sel');
              langPref = it.dataset.v;
              if (typeof globalThis.AriaI18n !== 'undefined' && typeof globalThis.AriaI18n.setLanguage === 'function') {
                globalThis.AriaI18n.setLanguage(langPref);
              }
            });
          });
          var d = el.querySelector('[data-v="' + langPref + '"]'); if (d) d.classList.add('sel');
        }
      },
      1: {
        title: '设备与渲染性能', sub: '按硬件配置选择画质档位；虚拟机或核显建议选流畅优先',
        render: function (el) {
          el.innerHTML = '<div class="aria-oobe-opt">' + [
            { v: 'auto', t: '自动检测（推荐）', d: '按显卡与帧率自动匹配渲染档位' },
            { v: 'balanced', t: '均衡表现', d: '保留主要动效，帧率与画质兼顾' },
            { v: 'high', t: '极致画质', d: '开启全部光效、毛玻璃与运镜细节' },
            { v: 'low', t: '流畅优先（虚拟机/核显推荐）', d: '预烘焙模糊背景，停用复杂滤镜' }
          ].map(function (o) {
            return '<div class="aria-oobe-card-item" data-v="' + o.v + '" data-role="perf">' +
              '<div class="aria-oobe-radio"></div><div><div class="aria-oobe-title">' + o.t + '</div>' +
              '<div class="aria-oobe-desc">' + o.d + '</div></div></div>';
          }).join('') +
          '<div style="margin-top:4px;padding:12px 18px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.10);display:flex;align-items:center;justify-content:space-between;cursor:pointer;" id="ariaOobeEmWordToggle">' +
            '<div><div class="aria-oobe-title" style="font-size:13.5px">AI 情绪与情感词上色</div><div class="aria-oobe-desc">为歌词关键词着色并加发光效果</div></div>' +
            '<div class="aria-oobe-radio" id="ariaOobeEmRadio" style="margin-top:0"></div>' +
          '</div></div>';

          el.querySelectorAll('[data-role="perf"]').forEach(function (it) {
            it.addEventListener('click', function () {
              el.querySelectorAll('[data-role="perf"]').forEach(function (x) { x.classList.remove('sel'); });
              it.classList.add('sel'); perfPref = it.dataset.v;
            });
          });
          var d = el.querySelector('[data-v="' + perfPref + '"]'); if (d) d.classList.add('sel');

          var emTog = el.querySelector('#ariaOobeEmWordToggle');
          var emRadio = el.querySelector('#ariaOobeEmRadio');
          var updateEm = function () {
            if (emotionGlowPref) {
              emRadio.style.borderColor = 'var(--theme-color,#68C79F)';
              emRadio.style.background = 'radial-gradient(circle,var(--theme-color,#68C79F) 0 45%,transparent 50%)';
            } else {
              emRadio.style.borderColor = 'rgba(255,255,255,.35)';
              emRadio.style.background = 'transparent';
            }
          };
          updateEm();
          emTog.addEventListener('click', function () {
            emotionGlowPref = !emotionGlowPref;
            updateEm();
          });
        }
      },
      2: {
        title: '音质偏好与主题色', sub: '选择默认播放音质与界面主题色',
        render: function (el) {
          /* ★ 首跑向导的主题色必须就是设置页那 6 个。原先这里另写了一份
             （#ff5f57/#4cd964/#3fa9f5/#b57eea/#ff7597），除了金色全部不在设置页色板里——
             用户在向导里选了「晴空蓝」，进设置页那颗亮的是「自定义」，而且再也点不回预设。
             名字按当前语言取（themePalette 里 zh/en 成对，不再写死中文）。 */
          var isEn = !!(typeof globalThis.AriaI18n !== 'undefined' && globalThis.AriaI18n.getLanguage
            && globalThis.AriaI18n.getLanguage() === 'en-US');
          var colors = ACCENT_PRESETS.map(function (p) { return { c: p.hex, n: isEn ? p.en : p.zh }; });
          var qOpts = [
            { v: 'lossless', t: '无损品质 (FLAC / Lossless)', d: '优先获取无损 FLAC 音质' },
            { v: 'exhigh', t: '极高音质 (320kbps)', d: '品质与加载速度兼顾' },
            { v: 'standard', t: '标准音质 (128kbps)', d: '轻量省流，弱网秒开' }
          ];

          el.innerHTML = '<div class="aria-oobe-label" style="margin-bottom:14px;font-size:12px;font-weight:600;color:rgba(255,255,255,.75)">默认播放音质</div>' +
            '<div class="aria-oobe-opt" style="gap:8px;margin-bottom:18px">' + qOpts.map(function (o) {
              return '<div class="aria-oobe-card-item' + (qualityPref === o.v ? ' sel' : '') + '" data-v="' + o.v + '" data-role="quality" style="padding:10px 14px">' +
                '<div class="aria-oobe-radio"></div><div><div class="aria-oobe-title" style="font-size:13.5px">' + o.t + '</div>' +
                '<div class="aria-oobe-desc" style="font-size:11.5px">' + o.d + '</div></div></div>';
            }).join('') + '</div>' +
            '<div class="aria-oobe-label" style="margin-bottom:10px;font-size:12px;font-weight:600;color:rgba(255,255,255,.75)">初始主题色</div>' +
            '<div class="aria-oobe-swatches">' + colors.map(function (item) {
              /* 选中态交给 CSS 的 .sel（背景/描边跟着主题色走）。
                 原先这里把 border/background 写成内联样式，选中的那颗底色是
                 rgba(255,255,255,.12) 的**中性白**——正是用户说的「控件背景不变色」。 */
              return '<div class="aria-oobe-colorchip' + (themeColor === item.c ? ' sel' : '') + '" data-c="' + item.c + '" role="button" tabindex="0">' +
                '<span class="aria-oobe-swatch" style="background:' + item.c + ';box-shadow:0 0 10px ' + item.c + '66"></span>' +
                '<span class="aria-oobe-swatch-name">' + item.n + '</span>' +
              '</div>';
            }).join('') + '</div>';

          el.querySelectorAll('[data-role="quality"]').forEach(function (it) {
            it.addEventListener('click', function () {
              el.querySelectorAll('[data-role="quality"]').forEach(function (x) { x.classList.remove('sel'); });
              it.classList.add('sel');
              qualityPref = it.dataset.v;
            });
          });

          var chips = el.querySelectorAll('.aria-oobe-colorchip');
          /* ★ 主题色的应用只有一份实现：190 的 applyThemeColor。它同时写
             --theme-color（文字/图标）与 --theme-color-rgb（所有
             `rgba(var(--theme-color-rgb,…),α)` 的背景与描边）。
             原先这里只写 --theme-color，症状就是用户报的「字体和 icon 变了、
             控件背景纹丝不动」。
             用 dynamic import 而不是顶层 import：000 是最早加载的模块，静态引 190
             会把 20/90/100/180/210 整条链提前到 000 之前执行（210 的
             hydrateColorRows 在 import 时就跑，提前等于在 DOM 解析前跑）。 */
          var applyColor = function (hex) {
            themeColor = hex;
            chips.forEach(function (x) { x.classList.toggle('sel', x.dataset.c === hex); });
            /* ★ 必须当场写进 appSettings.interface.themeColor（内存态，不落盘）。
               落盘仍在 finish() 里做，但**内存态不能等**：向导开着的时候，
               applyAllSettings() 会按 appSettings 里的旧值重放
               applyInterfaceSettings(190:57) 与 applyModeSettings(190:244)
               ——两处都读 interface.themeColor——把刚选中的预览色回写掉。
               2026-10-05 用写入栈钩子实测：点色块后约 1.37s 被回写，三条栈
               190:57 / 190:244 / 200-settings-panel.js:476 syncPreviewToMain，
               用户观感是「选了颜色，过一会儿又变回去了」。
               （finish() 里那段注释讲的是同源问题，只是它只覆盖「完成」那一刻。） */
            try {
              if (typeof appSettings !== 'undefined' && appSettings && appSettings.interface) {
                appSettings.interface.themeColor = hex;
              }
            } catch (e) { logCatch('oobe', e); }
            import('./190-settings-fontsize.js')
                .then(function (m) { m.applyThemeColor(hex); })
                .catch(function (e) { logCatch('oobe', e); });
          };
          chips.forEach(function (ch) {
            ch.addEventListener('click', function () { applyColor(ch.dataset.c); });
          });
        }
      },
      3: {
        title: '音源开关与扫码登录', sub: '按需开启常用音源并扫码登录；未勾平台零后台占用，随时可在设置修改',
        render: function (el) {
          var coreDefs = [
            { id: 'netease', label: '网易云音乐' },
            { id: 'qq', label: 'QQ 音乐' },
            { id: 'kugou', label: '酷狗音乐' }
          ];
          var extraDefs = [
            { id: 'bodian', label: '波点音乐' },
            { id: 'qishui', label: '汽水音乐' },
            { id: 'ytmusic', label: 'YouTube Music' },
            { id: 'spotify', label: 'Spotify' },
            { id: 'apple', label: 'Apple Music' },
            { id: 'feiniu', label: '飞牛音乐' },
            { id: 'lx', label: '洛雪音源' },
            { id: 'navidrome', label: 'Navidrome' }
          ];
          var qrDefs = [
            { id: 'netease', label: '网易云音乐', kind: 'core' },
            { id: 'qq', label: 'QQ 音乐', kind: 'core' },
            { id: 'kugou', label: '酷狗音乐', kind: 'core' },
            { id: 'bodian', label: '波点音乐', kind: 'extra' },
            { id: 'qishui', label: '汽水音乐', kind: 'extra' }
          ];
          var renderPill = function (item) {
            var on = Boolean(oobeSourceMap[item.id]);
            return '<div class="aria-oobe-src-pill' + (on ? ' on' : '') + '" data-role="src-tog" data-k="' + esc(item.id) + '">' +
              '<span class="aria-oobe-src-name">' + esc(item.label) + '</span>' +
              '<span class="aria-oobe-src-state">' + (on ? '已开启' : '未开启') + '</span>' +
            '</div>';
          };
          var extraQrHtml = oobeExtraQr.id
            ? '<div class="aria-oobe-qr-box">' +
                (oobeExtraQr.img ? '<img src="' + esc(oobeExtraQr.img) + '" alt="" />' : '') +
                '<div><div class="aria-oobe-title" style="font-size:13px">' +
                  esc(oobeExtraQr.id === 'qishui' ? '请使用抖音扫码登录汽水音乐' : '请使用波点音乐扫码登录') +
                '</div><div class="aria-oobe-desc" style="font-size:11.5px;margin-top:4px">' +
                  esc(oobeExtraQr.msg || '等待扫码确认…') +
                '</div></div></div>'
            : '';

          el.innerHTML =
            '<div class="aria-oobe-label" style="margin-bottom:8px;font-size:12px;font-weight:600;color:rgba(255,255,255,.75)">核心音源</div>' +
            '<div class="aria-oobe-src-grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">' + coreDefs.map(renderPill).join('') + '</div>' +
            '<div class="aria-oobe-label" style="margin-bottom:8px;font-size:12px;font-weight:600;color:rgba(255,255,255,.75)">扩展音源与自建服务器</div>' +
            '<div class="aria-oobe-src-grid">' + extraDefs.map(renderPill).join('') + '</div>' +
            '<div class="aria-oobe-label" style="margin-bottom:8px;font-size:12px;font-weight:600;color:rgba(255,255,255,.75)">快捷扫码登录</div>' +
            '<div class="aria-oobe-scan-row" style="flex-wrap:wrap">' + qrDefs.map(function (q) {
              return '<button type="button" class="aria-oobe-scan-btn" data-role="scan" data-kind="' + esc(q.kind) + '" data-k="' + esc(q.id) + '">扫码登录 ' + esc(q.label) + '</button>';
            }).join('') + '</div>' +
            extraQrHtml +
            '<div class="aria-oobe-desc" style="margin-top:12px;font-size:11.5px;color:rgba(255,255,255,.55)">需要代理 / 账号配置可在「设置 → 音源」中继续填写。</div>';

          el.querySelectorAll('[data-role="src-tog"]').forEach(function (it) {
            var k = it.dataset.k;
            it.addEventListener('click', function () {
              oobeSourceMap[k] = !oobeSourceMap[k];
              oobeSourceTouched[k] = true;
              if (k === 'netease' || k === 'qq' || k === 'kugou') {
                shEnabled.enabled[k] = oobeSourceMap[k];
              }
              it.classList.toggle('on', oobeSourceMap[k]);
              var stEl = it.querySelector('.aria-oobe-src-state');
              if (stEl) stEl.textContent = oobeSourceMap[k] ? '已开启' : '未开启';
            });
          });
          el.querySelectorAll('[data-role="scan"]').forEach(function (btn) {
            btn.addEventListener('click', function () {
              var k = btn.dataset.k;
              var kind = btn.dataset.kind;
              oobeSourceMap[k] = true;
              oobeSourceTouched[k] = true;
              if (kind === 'core') {
                shEnabled.enabled[k] = true;
                try { jsonSet('selfhost_prefs', shEnabled); } catch (e) { logCatch('oobe', e); }
                doScan(k);
              } else {
                doExtraScan(k);
              }
            });
          });
        }
      }
    };

    function doExtraScan(platform) {
      stopOobeExtraQr();
      oobeExtraQr = { id: platform, key: '', img: '', msg: '正在启动并获取二维码…', timer: 0 };
      if (step === 3) render();
      fetch('/api/sources/' + encodeURIComponent(platform) + '/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: true })
      })
        .then(function () {
          return fetch('/api/sources/' + encodeURIComponent(platform) + '/auth/qr', { method: 'POST' });
        })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (!d || !d.ok || !d.qrImg) {
            oobeExtraQr.msg = (d && d.err) || '获取二维码失败';
            if (step === 3 && overlay.isConnected) render();
            return;
          }
          oobeExtraQr.key = String(d.key || '');
          oobeExtraQr.img = String(d.qrImg || '');
          oobeExtraQr.msg = '请扫码确认登录…';
          if (step === 3 && overlay.isConnected) render();
          oobeExtraQr.timer = window.setInterval(function () {
            fetch('/api/sources/' + encodeURIComponent(platform) + '/auth/qr/check', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ key: oobeExtraQr.key })
            })
              .then(function (r) { return r.json(); })
              .then(function (c) {
                if (c && c.loggedIn) {
                  stopOobeExtraQr();
                  oobeExtraQr = { id: platform, key: '', img: '', msg: '扫码登录成功', timer: 0 };
                  if (step === 3 && overlay.isConnected) render();
                } else if (c && (c.status === 'expired' || c.status === 'error')) {
                  stopOobeExtraQr();
                  oobeExtraQr = { id: platform, key: '', img: '', msg: c.err || '二维码已过期，请重试', timer: 0 };
                  if (step === 3 && overlay.isConnected) render();
                } else if (c && c.status === 'scanned') {
                  oobeExtraQr.msg = '已扫码，请在手机端确认…';
                  if (step === 3 && overlay.isConnected) render();
                }
              })
              .catch(function (e) { logCatch('oobe', e); });
          }, 2200);
        })
        .catch(function (e) {
          logCatch('oobe', e);
          oobeExtraQr.msg = '获取二维码失败';
          if (step === 3 && overlay.isConnected) render();
        });
    }

    /* ★ 扫码登录重构（2026-09-23 修复用户体验核心痛点）：
       绝对不再生硬隐藏 OOBE（overlay.style.display = 'none'）！
       #selfhostQrOverlay 的 z-index 提至 2147483647（最高），
       扫码弹窗直接优雅居中浮现在 OOBE 页面上方，OOBE 稳定作为底层向导。
       扫码完成或关闭弹窗后，扫码弹窗淡出，OOBE 第 4 步服务卡片自动刷新为最新状态！ */
    function doScan(platform) {
      if (typeof window.openSelfHostLogin !== 'function') return;
      try {
        window.openSelfHostLogin(platform);
      } catch (e) { /* 静默 */ }

      /* 观察扫码弹窗，关闭时无缝刷新第 4 步状态 */
      var qr = document.getElementById('selfhostQrOverlay');
      if (qr) {
        var obs = new MutationObserver(function () {
          if (!qr.classList.contains('visible')) {
            obs.disconnect();
            shEnabled = jsonGet('selfhost_prefs', null) || shEnabled;
            if (step === 3) render();
          }
        });
        obs.observe(qr, { attributes: true, attributeFilter: ['class'] });
      }
    }

    function renderDots() {
      var n = Object.keys(T).length;
      var box = document.getElementById('ariaOobeDots');
      var arr = [];
      for (var i = 0; i < n; i++) { arr.push(i); }
      box.innerHTML = arr.map(function (i) {
        return '<span class="aria-oobe-dot' + (i === step ? ' on' : '') + '"></span>';
      }).join('');
      
      document.getElementById('ariaOobeStepTag').textContent = '步骤 ' + (step + 1) + ' / ' + n;
      document.getElementById('ariaOobeTitle').textContent = T[step].title;
      document.getElementById('ariaOobeSub').textContent = T[step].sub;
      document.getElementById('ariaOobeProgressFill').style.width = ((step + 1) / n * 100) + '%';
      
      var backBtn = document.getElementById('ariaOobeBack');
      var skipBtn = document.getElementById('ariaOobeSkip');
      if (step > 0) {
        backBtn.style.display = 'inline-block';
        skipBtn.style.display = 'none';
      } else {
        backBtn.style.display = 'none';
        skipBtn.style.display = 'inline-block';
      }
      document.getElementById('ariaOobeNext').textContent = step === n - 1 ? '开始使用' : '下一步';
    }

    function render() {
      var body = document.getElementById('ariaOobeBody');
      /* ★ 高度非线性过渡（用户反馈：切步时页面高度跳变）：先测旧卡片高度，
         渲染新步骤后再测新高度，用 WAAPI 从旧到新做 ease-out 过渡——
         动画结束不落内联高度，卡片始终自适应内容 */
      var card = body.closest ? body.closest('.aria-oobe-card') : null;
      var h0 = card ? card.offsetHeight : 0;
      body.innerHTML = '';
      body.className = 'aria-oobe-body ' + (step >= lastStep ? 'slide-right' : 'slide-left');
      lastStep = step;
      T[step].render(body);
      renderDots();
      /* ★ i18n（2026-09-25）：切步渲染的全是中文硬编码文案，等 observer 50ms 防抖
         会闪一下中文——同步触发 UI 弹层扫描（词表命中即翻，zh 模式内部直通无开销）。
         2026-09-26 改成**只扫向导自己这一个容器**：全表扫描有 6ms 共享预算，
         排在 .settings-overlay 之后的 #ariaOobeOverlay 会被饿到（英文模式 OOBE
         连扫 12 轮仍是中文就是这个），定向扫既便宜又不会漏。 */
      try { if (typeof globalThis.AriaI18n !== 'undefined' && typeof globalThis.AriaI18n.applyLanguageToUiRoots === 'function') globalThis.AriaI18n.applyLanguageToUiRoots('#ariaOobeOverlay'); } catch (e) { logCatch('oobe', e); }
      if (card && h0 > 0 && typeof card.animate === 'function') {
        var h1 = card.offsetHeight;
        if (h1 !== h0) {
          try {
            card.animate(
              [{ height: h0 + 'px' }, { height: h1 + 'px' }],
              { duration: 340, easing: 'cubic-bezier(0.1, 0.9, 0.2, 1)' }
            );
          } catch (e) { /* 老引擎无 WAAPI 则跳过（高度瞬变，无害） */ }
        }
      }
    }

    document.getElementById('ariaOobeNext').addEventListener('click', function () {
      var last = Object.keys(T).length - 1;
      if (step < last) { step++; render(); }
      else finish();
    });
    document.getElementById('ariaOobeBack').addEventListener('click', function () {
      if (step > 0) { step--; render(); }
    });
    document.getElementById('ariaOobeSkip').addEventListener('click', finish);

    overlay.addEventListener("click", function (e) { if (e.target === overlay) { /* 忽略背景点击，防误触跳过 */ } });

    function finish() {
      stopOobeExtraQr();
      try {
        localStorage.setItem('aria_perf_pref', perfPref);
        shEnabled.enabled = shEnabled.enabled || {};
        shEnabled.enabled.netease = Boolean(oobeSourceMap.netease);
        shEnabled.enabled.qq = Boolean(oobeSourceMap.qq);
        shEnabled.enabled.kugou = Boolean(oobeSourceMap.kugou);
        jsonSet('selfhost_prefs', shEnabled);
        /* 同步 OOBE 阶段用户改动过的音源开关到全 11 平台按需后端 */
        if (typeof fetch === 'function') {
          var touchedIds = oobeSourceIds.filter(function (id) { return Boolean(oobeSourceTouched[id]); });
          if (touchedIds.length) {
            Promise.all(touchedIds.map(function (id) {
              return fetch('/api/sources/' + encodeURIComponent(id) + '/toggle', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ enabled: Boolean(oobeSourceMap[id]) })
              }).catch(function (e) { logCatch('oobe', e); });
            })).then(function () {
              if (window.Aria && window.Aria.sourcesManager && typeof window.Aria.sourcesManager.refresh === 'function') {
                window.Aria.sourcesManager.refresh();
              }
            }).catch(function (e) { logCatch('oobe', e); });
          }
        }
        /* 音质偏好应用（全平台同步：QQ / 网易云 / 酷狗 / 扩展音源与自建服务器） */
        if (qualityPref && typeof appSettings !== 'undefined' && appSettings) {
          if (!appSettings.quality) appSettings.quality = {};
          appSettings.quality.qqPlayback = (qualityPref === 'lossless') ? 'flac' : (qualityPref === 'exhigh' ? '320' : '128');
          appSettings.quality.neteasePlayback = qualityPref;
          appSettings.quality.kugouPlayback = (qualityPref === 'lossless') ? 'flac' : (qualityPref === 'exhigh' ? '320' : '128');
          appSettings.quality.extraPlayback = (qualityPref === 'lossless') ? 'lossless' : (qualityPref === 'exhigh' ? 'high' : 'standard');
          try { saveSettings(); } catch (e) { logCatch('oobe', e); }
        }
        /* AI 情感词上色偏好应用 */
        if (typeof appSettings !== 'undefined' && appSettings && appSettings.lyrics) {
          appSettings.lyrics.emotionWords = emotionGlowPref;
          try { saveSettings(); } catch (e) { /* 静默 */ }
        }
        /* ★ 初始主题色必须落进 appSettings.interface.themeColor。原先只写
           localStorage 的 aria_theme_color，而全仓没有任何地方读它——重启后
           applyInterfaceSettings() 按 appSettings 里的旧值重写 CSS 变量，
           向导里选的颜色当场失效（表现为「选了没用 / 只有当下有点变化」）。 */
        if (themeColor && typeof appSettings !== 'undefined' && appSettings && appSettings.interface
            && appSettings.interface.themeColor !== themeColor) {
          appSettings.interface.themeColor = themeColor;
          import('./190-settings-fontsize.js')
              .then(function (m) { m.applyThemeColor(themeColor); })
              .catch(function (e) { logCatch('oobe', e); });
          try { saveSettings(); } catch (e) { logCatch('oobe', e); }
        }
        /* 立即生效尝试：性能档 */
        if (perfPref !== 'auto' && Aria.__applyPerfTier) {
          try { Aria.__applyPerfTier(perfPref); } catch (e) { /* 静默 */ }
        }
      } catch (e) { /* 静默 */ }
      try { localStorage.setItem(OOBE_KEY, '1'); } catch (e) { /* 静默 */ }
      if (overlay.parentNode) overlay.remove();
      if (document.getElementById('welcomeOverlay')) {
        document.getElementById('welcomeOverlay').classList.add('hidden');
      }
    }

    render();

    /* ★ 低配/软件渲染毛玻璃降级（用户反馈：OOBE 背景是黑色纯色）：这些环境
       backdrop-filter 被全局禁用 → 62% 黑罩失去毛玻璃感。改用当前封面的
       预烘焙模糊贴图（generatePrebakedBlurBackground，一次性离屏 128px 采样）
       叠暗化渐变作 overlay 背景——「模糊观感」零实时模糊成本。 */
    try {
      var _soft = document.documentElement.classList.contains('is-software-renderer') ||
        (document.body && (document.body.classList.contains('perf-low') || document.body.classList.contains('perf-minimal')));
      var _cover = (window.currentSongData && window.currentSongData.cover) || '';
      if (_soft && _cover && typeof window.__genPrebakedBg === 'function') {
        window.__genPrebakedBg(_cover, 60, 0.35).then(function (url) {
          if (url && overlay.parentNode) {
            overlay.style.backgroundImage = 'linear-gradient(rgba(12,12,18,.58), rgba(12,12,18,.76)), url("' + url + '")';
            overlay.style.backgroundSize = 'cover';
            overlay.style.backgroundPosition = 'center';
          }
        }).catch(function () { /* 静默 */ });
      }
    } catch (e) { /* 静默 */ }
  }

  /* ★ 全局入口暴露：无论是否已完成过，随时可以通过 window.showAriaOobe(force) 呼出体验 */
  window.showAriaOobe = function (force = true) {
    if (force) {
      try { localStorage.removeItem(OOBE_KEY); } catch (e) { /* 静默 */ }
      _done = false;
    }
    const old = document.getElementById('ariaOobeOverlay');
    if (old) old.remove();
    build();
  };
  if (typeof window.Aria === 'object' && window.Aria) {
    window.Aria.showOobe = window.showAriaOobe;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', schedule);
  } else {
    schedule();
  }
})();