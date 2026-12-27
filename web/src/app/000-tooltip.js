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
import { startAriaSpotlightTour } from '../ui/spotlightTour.js';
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
 * ★ 全屏手机 OS 风格 OOBE（首次启动向导）+ 聚光灯功能教学（Spotlight Tour）
 *   5 个全屏步骤：
 *   0) Hello / 欢迎启程 & 语言切换（多语循环问候，iOS / HyperOS 首启质感）
 *   1) 外观风格、6 款官方主题色与 AI 情感词上色（实时预览）
 *   2) 渲染性能档位 & 默认播放音质
 *   3) 音乐来源开关 & 快捷扫码登录（全 11 平台按需开关）
 *   4) 一切就绪 · 一键开启 11 项实景 Spotlight Tour 聚光灯功能教学
 * ============================================================ */
(function () {
  var OOBE_KEY = 'aria_oobe_done';
  var _done = false;
  try {
    _done = !!localStorage.getItem(OOBE_KEY);
  } catch (e) { logCatch('oobe', e); _done = true; }

  function jsonGet(k, fallback) {
    try { return JSON.parse(localStorage.getItem(k)) || fallback; } catch (e) { logCatch('oobe', e); return fallback; }
  }
  function jsonSet(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { logCatch('oobe', e); }
  }

  function schedule() {
    if (_done) return;
    if (document.readyState === 'complete') setTimeout(build, 850);
    else window.addEventListener('load', function () { setTimeout(build, 850); });
  }

  function build() {
    if (document.getElementById('ariaOobeOverlay')) return;
    var oldStyle = document.getElementById('ariaOobeFullscreenStyle');
    if (oldStyle) oldStyle.remove();

    var style = document.createElement('style');
    style.id = 'ariaOobeFullscreenStyle';
    style.textContent = `
      #ariaOobeOverlay{
        position:fixed;inset:0;z-index:2147483000;
        display:flex;flex-direction:column;overflow:hidden;
        background-color:#0b0f17;
        background-image:
          radial-gradient(62% 56% at 14% 12%, color-mix(in srgb,var(--oobe-accent) 26%,transparent) 0%, transparent 66%),
          radial-gradient(56% 52% at 88% 88%, color-mix(in srgb,var(--oobe-accent) 18%,#6366f1 14%) 0%, transparent 68%);
        --oobe-accent:var(--aria-accent,var(--theme-color,#68C79F));
        --oobe-on-accent:#0c111a;
        --oobe-bg:#0b0f17;
        --oobe-panel:rgba(255,255,255,.055);
        --oobe-panel-hi:rgba(255,255,255,.10);
        --oobe-border:rgba(255,255,255,.11);
        --oobe-ink-1:rgba(255,255,255,.96);
        --oobe-ink-2:rgba(226,232,240,.68);
        --oobe-ink-3:rgba(148,163,184,.58);
        color:var(--oobe-ink-1);
        font-family:var(--app-font-family,"Segoe UI Variable Text","Segoe UI","PingFang SC","Microsoft YaHei",sans-serif);
        animation:ariaOobeScreenIn .38s cubic-bezier(.22,1,.36,1);
      }
      html#ariaRoot[data-aria-mod-mode="light"] #ariaOobeOverlay,
      body.light-theme #ariaOobeOverlay{
        background-color:#f4f7fc;
        background-image:
          radial-gradient(62% 54% at 14% 10%, color-mix(in srgb,var(--oobe-accent) 22%,transparent) 0%, transparent 64%),
          radial-gradient(56% 50% at 88% 90%, color-mix(in srgb,var(--oobe-accent) 16%,#818cf8 12%) 0%, transparent 66%);
        --oobe-on-accent:#ffffff;
        --oobe-bg:#f5f7fb;
        --oobe-panel:rgba(255,255,255,.88);
        --oobe-panel-hi:rgba(255,255,255,1);
        --oobe-border:rgba(15,23,42,.10);
        --oobe-ink-1:#0f172a;
        --oobe-ink-2:#475569;
        --oobe-ink-3:#64748b;
      }
      @keyframes ariaOobeScreenIn{from{opacity:0;transform:scale(1.015)}to{opacity:1;transform:scale(1)}}
      @keyframes ariaOobeSlideRight{from{opacity:0;transform:translateX(28px)}to{opacity:1;transform:translateX(0)}}
      @keyframes ariaOobeSlideLeft{from{opacity:0;transform:translateX(-28px)}to{opacity:1;transform:translateX(0)}}
      @keyframes ariaOobeOrbFloat{
        0%,100%{transform:translate3d(0,0,0) scale(1)}
        50%{transform:translate3d(24px,-18px,0) scale(1.06)}
      }
      @keyframes ariaOobeHelloFade{
        0%{opacity:0;transform:translateY(10px) scale(.98)}
        15%,82%{opacity:1;transform:translateY(0) scale(1)}
        100%{opacity:0;transform:translateY(-8px) scale(.99)}
      }

      /* 手机 OS 级全屏氛围极光背景 */
      .aria-oobe-aurora{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:0}
      .aria-oobe-orb{position:absolute;border-radius:50%;filter:blur(90px);opacity:.26;will-change:transform;animation:ariaOobeOrbFloat 11s ease-in-out infinite}
      .aria-oobe-orb.orb-a{width:52vw;height:52vw;max-width:660px;max-height:660px;left:-12vw;top:-18vh;background:var(--oobe-accent)}
      .aria-oobe-orb.orb-b{width:44vw;height:44vw;max-width:560px;max-height:560px;right:-10vw;bottom:-16vh;background:color-mix(in srgb,var(--oobe-accent) 65%,#6366f1);animation-delay:-5s}
      html#ariaRoot[data-aria-mod-mode="light"] #ariaOobeOverlay .aria-oobe-orb,
      body.light-theme #ariaOobeOverlay .aria-oobe-orb{opacity:.18}
      html#ariaRoot.is-software-renderer #ariaOobeOverlay .aria-oobe-orb,
      html#ariaRoot body.perf-low #ariaOobeOverlay .aria-oobe-orb{display:none}
      html#ariaRoot.is-software-renderer #ariaOobeOverlay,
      html#ariaRoot body.perf-low #ariaOobeOverlay{backdrop-filter:none;-webkit-backdrop-filter:none}

      /* 顶部 OS 状态导轨 */
      .aria-oobe-topbar{
        position:relative;z-index:2;flex:0 0 auto;
        height:68px;padding:0 clamp(20px,4vw,48px);
        display:flex;align-items:center;justify-content:space-between;gap:16px;
      }
      .aria-oobe-top-left,.aria-oobe-top-right{display:flex;align-items:center;gap:10px;min-width:120px}
      .aria-oobe-top-right{justify-content:flex-end}
      .aria-oobe-top-center{display:flex;flex-direction:column;align-items:center;gap:7px;flex:1;max-width:340px}
      .aria-oobe-step-segments{display:flex;align-items:center;gap:6px;width:100%}
      .aria-oobe-seg{flex:1;height:4px;border-radius:99px;background:var(--oobe-border);overflow:hidden;cursor:pointer;border:0;padding:0;transition:background .2s}
      .aria-oobe-seg.done{background:color-mix(in srgb,var(--oobe-accent) 55%,transparent)}
      .aria-oobe-seg.active{background:var(--oobe-accent)}
      .aria-oobe-step-caption{font-size:11.5px;font-weight:700;color:var(--oobe-ink-3);letter-spacing:.4px}

      /* 主舞台滚动内容区（居中单列 OS 视觉焦点） */
      .aria-oobe-stage{
        position:relative;z-index:2;flex:1;min-height:0;
        overflow-y:auto;padding:10px clamp(20px,5vw,48px) 24px;
        display:flex;flex-direction:column;align-items:center;justify-content:center;
      }
      .aria-oobe-shell{
        width:min(680px,100%);margin:auto 0;
        display:flex;flex-direction:column;gap:22px;
      }
      .aria-oobe-shell.slide-right{animation:ariaOobeSlideRight .32s cubic-bezier(.22,1,.36,1)}
      .aria-oobe-shell.slide-left{animation:ariaOobeSlideLeft .32s cubic-bezier(.22,1,.36,1)}

      /* Step 0: Hello 首启屏 */
      .aria-oobe-hello-wrap{display:flex;flex-direction:column;align-items:center;text-align:center;gap:18px;padding:12px 0}
      .aria-oobe-emblem{
        width:76px;height:76px;border-radius:22px;
        display:flex;align-items:center;justify-content:center;
        background:var(--oobe-panel-hi);border:1px solid var(--oobe-border);
        box-shadow:0 18px 46px color-mix(in srgb,var(--oobe-accent) 26%,rgba(0,0,0,.35));
      }
      .aria-oobe-emblem img{width:48px;height:48px;object-fit:contain;border-radius:12px;display:block}
      .aria-oobe-hello-word{
        font-size:clamp(42px,6.4vw,64px);font-weight:800;line-height:1.12;letter-spacing:-.03em;
        margin:0;color:var(--oobe-ink-1);min-height:1.18em;
        animation:ariaOobeHelloFade 2.6s ease-in-out infinite;
      }
      .aria-oobe-hello-sub{font-size:15.5px;color:var(--oobe-ink-2);max-width:460px;line-height:1.65;margin:0}
      .aria-oobe-lang-pills{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;width:min(440px,100%);margin-top:8px}

      /* 通用页面标题头 */
      .aria-oobe-page-head{text-align:center;display:flex;flex-direction:column;align-items:center;gap:8px;margin-bottom:2px}
      .aria-oobe-page-ico{
        width:48px;height:48px;border-radius:16px;
        display:inline-flex;align-items:center;justify-content:center;
        background:color-mix(in srgb,var(--oobe-accent) 16%,var(--oobe-panel));
        color:var(--oobe-accent);margin-bottom:4px;
      }
      .aria-oobe-page-title{margin:0;font-size:clamp(24px,3.2vw,31px);font-weight:800;letter-spacing:-.02em;color:var(--oobe-ink-1);line-height:1.22}
      .aria-oobe-page-sub{margin:0;font-size:13.5px;color:var(--oobe-ink-2);line-height:1.58;max-width:520px}

      /* OS 分组面板 */
      .aria-oobe-group{
        background:var(--oobe-panel);border:1px solid var(--oobe-border);
        border-radius:22px;padding:16px 18px;display:flex;flex-direction:column;gap:12px;
      }
      .aria-oobe-group-title{font-size:12px;font-weight:700;color:var(--oobe-ink-3);letter-spacing:.35px;text-transform:uppercase;display:flex;align-items:center;justify-content:space-between}

      .aria-oobe-grid-2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
      .aria-oobe-grid-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}

      .aria-oobe-choice{
        display:flex;align-items:center;gap:12px;padding:13px 15px;
        border-radius:16px;border:1.5px solid var(--oobe-border);
        background:var(--oobe-panel);cursor:pointer;text-align:left;color:var(--oobe-ink-1);
        transition:border-color .18s,background .18s,transform .18s cubic-bezier(.22,1,.36,1);
      }
      .aria-oobe-choice:hover{background:var(--oobe-panel-hi);transform:translateY(-1px)}
      .aria-oobe-choice.sel{border-color:var(--oobe-accent);background:color-mix(in srgb,var(--oobe-accent) 14%,var(--oobe-panel))}
      .aria-oobe-radio{width:18px;height:18px;flex:0 0 18px;border-radius:50%;border:2px solid var(--oobe-ink-3);box-sizing:border-box;transition:border-color .18s,background .18s}
      .aria-oobe-choice.sel .aria-oobe-radio{border-color:var(--oobe-accent);background:radial-gradient(circle,var(--oobe-accent) 0 46%,transparent 52%)}
      .aria-oobe-choice-t{font-size:14px;font-weight:700;color:var(--oobe-ink-1);line-height:1.3}
      .aria-oobe-choice-d{font-size:12px;color:var(--oobe-ink-2);line-height:1.45;margin-top:2px}

      /* 主题外观三卡 + 6 官方色球 */
      .aria-oobe-theme-card{
        display:flex;flex-direction:column;align-items:center;gap:8px;padding:12px 10px;
        border-radius:16px;border:1.5px solid var(--oobe-border);background:var(--oobe-panel);
        cursor:pointer;color:var(--oobe-ink-1);transition:border-color .18s,transform .18s;
      }
      .aria-oobe-theme-card:hover{transform:translateY(-1px)}
      .aria-oobe-theme-card.sel{border-color:var(--oobe-accent);background:color-mix(in srgb,var(--oobe-accent) 13%,var(--oobe-panel))}
      .aria-oobe-theme-mini{width:100%;height:42px;border-radius:10px;border:1px solid rgba(128,128,128,.22);position:relative;overflow:hidden}
      .aria-oobe-theme-mini.is-dark{background:linear-gradient(135deg,#0f172a,#1e293b)}
      .aria-oobe-theme-mini.is-light{background:linear-gradient(135deg,#f8fafc,#e2e8f0)}
      .aria-oobe-theme-mini.is-auto{background:linear-gradient(135deg,#0f172a 50%,#f1f5f9 50%)}

      .aria-oobe-swatches{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px}
      .aria-oobe-colorchip{
        display:flex;align-items:center;gap:10px;padding:10px 13px;border-radius:14px;
        background:var(--oobe-panel);border:1.5px solid var(--oobe-border);cursor:pointer;
        transition:border-color .18s,background .18s;
      }
      .aria-oobe-colorchip:hover{background:var(--oobe-panel-hi)}
      .aria-oobe-colorchip.sel{border-color:var(--oobe-accent);background:color-mix(in srgb,var(--oobe-accent) 14%,var(--oobe-panel))}
      .aria-oobe-swatch{width:18px;height:18px;border-radius:50%;flex:0 0 auto}
      .aria-oobe-swatch-name{font-size:13px;font-weight:700;color:var(--oobe-ink-1)}

      /* OS 开关行 */
      .aria-oobe-switch-row{
        display:flex;align-items:center;justify-content:space-between;gap:14px;
        padding:12px 14px;border-radius:16px;background:var(--oobe-panel);border:1px solid var(--oobe-border);cursor:pointer;
      }
      .aria-oobe-toggle{
        width:44px;height:26px;border-radius:999px;flex:0 0 44px;position:relative;
        background:var(--oobe-border);transition:background .22s ease;
      }
      .aria-oobe-toggle::after{
        content:'';position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;
        background:#fff;box-shadow:0 2px 6px rgba(0,0,0,.25);transition:transform .22s cubic-bezier(.22,1,.36,1);
      }
      .aria-oobe-toggle.on{background:var(--oobe-accent)}
      .aria-oobe-toggle.on::after{transform:translateX(18px)}
      .aria-oobe-emo-sample{display:inline-flex;align-items:center;gap:4px;font-size:12px;margin-top:4px;color:var(--oobe-ink-2)}
      .aria-oobe-emo-word{color:var(--oobe-accent);font-weight:800;text-shadow:0 0 12px color-mix(in srgb,var(--oobe-accent) 60%,transparent)}

      /* 音源与扫码 */
      .aria-oobe-src-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
      .aria-oobe-src-grid.extra{grid-template-columns:repeat(4,minmax(0,1fr))}
      .aria-oobe-src-pill{
        display:flex;align-items:center;justify-content:space-between;gap:6px;
        padding:9px 11px;border-radius:13px;border:1.5px solid var(--oobe-border);
        background:var(--oobe-panel);cursor:pointer;transition:background .18s,border-color .18s;
      }
      .aria-oobe-src-pill.on{border-color:var(--oobe-accent);background:color-mix(in srgb,var(--oobe-accent) 14%,var(--oobe-panel))}
      .aria-oobe-src-name{font-size:12.5px;font-weight:700;color:var(--oobe-ink-1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .aria-oobe-src-state{font-size:10.5px;font-weight:700;color:var(--oobe-ink-3);flex:0 0 auto}
      .aria-oobe-src-pill.on .aria-oobe-src-state{color:var(--oobe-accent)}
      .aria-oobe-scan-row{display:flex;flex-wrap:wrap;gap:8px}
      .aria-oobe-scan-btn{
        display:inline-flex;align-items:center;justify-content:center;
        padding:8px 13px;border-radius:999px;border:1px solid var(--oobe-border);
        background:var(--oobe-panel-hi);color:var(--oobe-ink-1);
        font-size:12px;font-weight:700;line-height:1;cursor:pointer;
        transition:border-color .18s,background .18s;
      }
      .aria-oobe-scan-btn:hover{border-color:var(--oobe-accent);background:color-mix(in srgb,var(--oobe-accent) 16%,var(--oobe-panel))}
      .aria-oobe-qr-box{margin-top:6px;padding:12px 14px;border-radius:16px;display:flex;align-items:center;gap:14px;background:var(--oobe-panel);border:1px solid var(--oobe-border)}
      .aria-oobe-qr-box img{width:88px;height:88px;border-radius:10px;background:#fff;padding:4px;object-fit:contain;flex:0 0 auto}

      /* Step 4: 一切就绪 + Spotlight Tour 入口 */
      .aria-oobe-ready-wrap{display:flex;flex-direction:column;align-items:center;text-align:center;gap:16px;padding:8px 0}
      .aria-oobe-check-ring{
        width:72px;height:72px;border-radius:50%;
        display:flex;align-items:center;justify-content:center;
        background:color-mix(in srgb,var(--oobe-accent) 18%,var(--oobe-panel));
        border:2px solid var(--oobe-accent);color:var(--oobe-accent);
        box-shadow:0 16px 40px color-mix(in srgb,var(--oobe-accent) 30%,transparent);
      }
      .aria-oobe-summary-chips{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;max-width:540px}
      .aria-oobe-chip{
        display:inline-flex;align-items:center;gap:6px;padding:6px 13px;border-radius:999px;
        background:var(--oobe-panel);border:1px solid var(--oobe-border);
        font-size:12.5px;font-weight:600;color:var(--oobe-ink-1);
      }
      .aria-oobe-spotlight-promo{
        width:100%;padding:18px 20px;border-radius:20px;
        background:color-mix(in srgb,var(--oobe-accent) 10%,var(--oobe-panel));
        border:1.5px solid color-mix(in srgb,var(--oobe-accent) 38%,var(--oobe-border));
        text-align:left;display:flex;align-items:center;gap:16px;
      }
      .aria-oobe-promo-ico{
        width:44px;height:44px;border-radius:14px;flex:0 0 44px;
        display:inline-flex;align-items:center;justify-content:center;
        background:var(--oobe-accent);color:var(--oobe-on-accent);
      }

      /* 底部 OS 操作栏 */
      .aria-oobe-dock{
        position:relative;z-index:2;flex:0 0 auto;
        padding:16px clamp(20px,5vw,48px) 26px;
        display:flex;flex-direction:column;align-items:center;gap:10px;
      }
      .aria-oobe-dock-row{width:min(680px,100%);display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap}
      .aria-oobe-btn{
        display:inline-flex;align-items:center;justify-content:center;gap:8px;
        min-height:44px;border:0;border-radius:999px;padding:0 28px;
        font-size:14.5px;line-height:1;cursor:pointer;font-weight:700;
        transition:background .18s,filter .18s,transform .16s ease,color .18s;
      }
      .aria-oobe-btn.sm{min-height:34px;padding:0 14px;font-size:13px}
      .aria-oobe-btn.ghost{background:transparent;color:var(--oobe-ink-2)}
      .aria-oobe-btn.ghost:hover{color:var(--oobe-ink-1);background:var(--oobe-panel-hi)}
      .aria-oobe-btn.secondary{background:var(--oobe-panel);border:1px solid var(--oobe-border);color:var(--oobe-ink-1)}
      .aria-oobe-btn.secondary:hover{background:var(--oobe-panel-hi)}
      html#ariaRoot #ariaOobeOverlay .aria-oobe-btn.primary{
        min-width:200px;background:var(--oobe-accent) !important;color:var(--oobe-on-accent) !important;
        box-shadow:0 10px 28px color-mix(in srgb,var(--oobe-accent) 34%,transparent);
      }
      .aria-oobe-btn.primary:hover{filter:brightness(1.06);transform:translateY(-1px)}
      .aria-oobe-btn.primary:active{transform:scale(.98)}
      @media (max-width: 640px){
        .aria-oobe-grid-2,.aria-oobe-grid-3,.aria-oobe-swatches,.aria-oobe-src-grid,.aria-oobe-src-grid.extra,.aria-oobe-lang-pills{
          grid-template-columns:1fr;
        }
      }
    `;
    document.head.appendChild(style);

    var overlay = document.createElement('div');
    overlay.id = 'ariaOobeOverlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.innerHTML = `
      <div class="aria-oobe-aurora" aria-hidden="true">
        <div class="aria-oobe-orb orb-a"></div>
        <div class="aria-oobe-orb orb-b"></div>
      </div>
      <header class="aria-oobe-topbar">
        <div class="aria-oobe-top-left">
          <button type="button" class="aria-oobe-btn ghost sm" id="ariaOobeBack" style="display:none">‹ 返回</button>
        </div>
        <div class="aria-oobe-top-center">
          <div class="aria-oobe-step-segments" id="ariaOobeSegments"></div>
          <div class="aria-oobe-step-caption" id="ariaOobeStepTag">步骤 1 / 5</div>
        </div>
        <div class="aria-oobe-top-right">
          <button type="button" class="aria-oobe-btn ghost sm" id="ariaOobeSkip">跳过设置</button>
        </div>
      </header>
      <main class="aria-oobe-stage">
        <div class="aria-oobe-shell" id="ariaOobeBody"></div>
      </main>
      <footer class="aria-oobe-dock">
        <div class="aria-oobe-dock-row" id="ariaOobeDockRow">
          <button type="button" class="aria-oobe-btn primary" id="ariaOobeNext">开始设置</button>
        </div>
      </footer>
    `;
    document.body.appendChild(overlay);

    var step = 0;
    var lastStep = 0;
    var helloTimer = 0;
    var helloWords = ['你好', 'Hello', 'こんにちは', 'Bonjour', '안녕하세요'];
    var helloIdx = 0;

    var langPref = (typeof globalThis.AriaI18n !== 'undefined' && globalThis.AriaI18n.getLanguage
      && globalThis.AriaI18n.getLanguage()) || 'zh-CN';
    var isEn = function () { return langPref === 'en-US'; };

    var initialLight = (document.documentElement.getAttribute('data-aria-mod-mode') === 'light')
      || Boolean(document.body && document.body.classList.contains('light-theme'));
    var themeModePref = initialLight ? 'light' : 'dark';
    var perfPref = 'auto';
    var qualityPref = 'lossless';
    var emotionGlowPref = true;
    var themeColor = DEFAULT_ACCENT;
    try {
      var savedColor = (typeof appSettings !== 'undefined' && appSettings && appSettings.interface && appSettings.interface.themeColor) || '';
      if (savedColor && ACCENT_PRESETS.some(function (p) { return p.hex.toLowerCase() === String(savedColor).toLowerCase(); })) {
        themeColor = savedColor;
      }
    } catch (e) { logCatch('oobe', e); }
    /* 立刻将选中的初始主题色以 !important 写入 --oobe-accent，盖过 M3E 的 --md-sys-color-primary !important，保证色球选中态与整屏按钮/极光 100% 同色 */
    overlay.style.setProperty('--oobe-accent', themeColor, 'important');
    var perfDlgAtOpen = document.getElementById('performanceDialog');
    if (perfDlgAtOpen) perfDlgAtOpen.remove();
    var shEnabled = jsonGet('selfhost_prefs', null) || { enabled: { kugou: true, qq: true, netease: true }, dailySource: 'netease' };
    var oobeSourceIds = ['netease', 'qq', 'kugou', 'bodian', 'ytmusic', 'spotify', 'apple', 'feiniu', 'lx', 'navidrome'];
    var oobeSourceMap = {
      netease: shEnabled.enabled.netease !== false,
      qq: shEnabled.enabled.qq !== false,
      kugou: shEnabled.enabled.kugou !== false,
      bodian: false,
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
    var stopHelloTimer = function () {
      if (helloTimer) { clearInterval(helloTimer); helloTimer = 0; }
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

    var applyAppearanceMode = function (mode) {
      themeModePref = mode;
      var wantLight = mode === 'light'
        || (mode === 'auto' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: light)').matches);
      try {
        document.documentElement.setAttribute('data-aria-mod-mode', wantLight ? 'light' : 'dark');
        if (document.body) document.body.classList.toggle('light-theme', wantLight);
        if (typeof appSettings !== 'undefined' && appSettings && appSettings.interface) {
          appSettings.interface.lightTheme = wantLight;
        }
      } catch (e) { logCatch('oobe', e); }
    };

    var applyAccentColor = function (hex) {
      themeColor = hex;
      overlay.style.setProperty('--oobe-accent', hex, 'important');
      try {
        if (typeof appSettings !== 'undefined' && appSettings && appSettings.interface) {
          appSettings.interface.themeColor = hex;
        }
      } catch (e) { logCatch('oobe', e); }
      import('./190-settings-fontsize.js')
        .then(function (m) { m.applyThemeColor(hex); })
        .catch(function (e) { logCatch('oobe', e); });
    };

    var oobeAddonList = [];
    var oobeAddonSel = {};
    var oobeAddonLoaded = false;

    if (typeof fetch === 'function') {
      fetch('/api/addons/list')
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          if (d && d.ok && Array.isArray(d.addons)) {
            oobeAddonList = d.addons;
            oobeAddonLoaded = true;
            d.addons.forEach(function (a) {
              if (a && a.id && !(a.id in oobeAddonSel)) {
                oobeAddonSel[a.id] = Boolean(a.defaultSelect && !a.installed);
              }
            });
            if (step === 4 && overlay.isConnected) render();
          }
        })
        .catch(function (e) { logCatch('oobe', e); });
    }

    var STEP_COUNT = 6;

    function renderStep0(el) {
      var en = isEn();
      el.innerHTML =
        '<div class="aria-oobe-hello-wrap">' +
          '<div class="aria-oobe-emblem"><img src="/icons/icon.png" alt="Aria" draggable="false" /></div>' +
          '<h1 class="aria-oobe-hello-word" id="ariaOobeHelloWord">' + esc(helloWords[helloIdx]) + '</h1>' +
          '<p class="aria-oobe-hello-sub">' + esc(en
            ? 'Welcome to Aria — listen beyond sound and watch every lyric come alive. Choose your language to begin.'
            : '欢迎来到 Aria · 聆听不止于声，看见每一句歌词的光影。先选择你的语言，花半分钟完成专属初始化。') + '</p>' +
          '<div class="aria-oobe-lang-pills">' + [
            { v: 'zh-CN', t: '简体中文', d: 'Simplified Chinese' },
            { v: 'en-US', t: 'English', d: 'United States' }
          ].map(function (o) {
            return '<button type="button" class="aria-oobe-choice' + (langPref === o.v ? ' sel' : '') + '" data-role="lang" data-v="' + o.v + '">' +
              '<span class="aria-oobe-radio"></span>' +
              '<span><div class="aria-oobe-choice-t">' + esc(o.t) + '</div><div class="aria-oobe-choice-d">' + esc(o.d) + '</div></span>' +
            '</button>';
          }).join('') + '</div>' +
        '</div>';

      el.querySelectorAll('[data-role="lang"]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          langPref = btn.dataset.v;
          if (typeof globalThis.AriaI18n !== 'undefined' && typeof globalThis.AriaI18n.setLanguage === 'function') {
            globalThis.AriaI18n.setLanguage(langPref);
          }
          render();
        });
      });

      stopHelloTimer();
      helloTimer = window.setInterval(function () {
        var hw = document.getElementById('ariaOobeHelloWord');
        if (!hw || !overlay.isConnected || step !== 0) { stopHelloTimer(); return; }
        helloIdx = (helloIdx + 1) % helloWords.length;
        hw.textContent = helloWords[helloIdx];
      }, 2600);
    }

    function renderStep1(el) {
      var en = isEn();
      var colors = ACCENT_PRESETS.map(function (p) { return { c: p.hex, n: en ? p.en : p.zh }; });
      el.innerHTML =
        '<div class="aria-oobe-page-head">' +
          '<div class="aria-oobe-page-ico"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/></svg></div>' +
          '<h2 class="aria-oobe-page-title">' + esc(en ? 'Look & Signature Accent' : '外观风格与专属色彩') + '</h2>' +
          '<p class="aria-oobe-page-sub">' + esc(en ? 'Pick light or dark appearance and your signature accent hue—changes preview instantly.' : '选择明暗外观与初始主题色，整屏氛围将实时随你的选择变化。') + '</p>' +
        '</div>' +
        '<div class="aria-oobe-group">' +
          '<div class="aria-oobe-group-title">' + esc(en ? 'Appearance' : '界面明暗') + '</div>' +
          '<div class="aria-oobe-grid-3">' + [
            { v: 'dark', cls: 'is-dark', t: en ? 'Dark' : '深邃暗色' },
            { v: 'light', cls: 'is-light', t: en ? 'Light' : '晴朗浅色' },
            { v: 'auto', cls: 'is-auto', t: en ? 'System' : '跟随系统' }
          ].map(function (m) {
            return '<button type="button" class="aria-oobe-theme-card' + (themeModePref === m.v ? ' sel' : '') + '" data-role="themeMode" data-v="' + m.v + '">' +
              '<div class="aria-oobe-theme-mini ' + m.cls + '"></div>' +
              '<div class="aria-oobe-choice-t" style="font-size:13px">' + esc(m.t) + '</div>' +
            '</button>';
          }).join('') + '</div>' +
        '</div>' +
        '<div class="aria-oobe-group">' +
          '<div class="aria-oobe-group-title">' + esc(en ? 'Signature Accent' : '初始主题色') + '</div>' +
          '<div class="aria-oobe-swatches">' + colors.map(function (item) {
            return '<button type="button" class="aria-oobe-colorchip' + (themeColor === item.c ? ' sel' : '') + '" data-role="accent" data-c="' + esc(item.c) + '">' +
              '<span class="aria-oobe-swatch" style="background:' + esc(item.c) + ';box-shadow:0 0 12px ' + esc(item.c) + '77"></span>' +
              '<span class="aria-oobe-swatch-name">' + esc(item.n) + '</span>' +
            '</button>';
          }).join('') + '</div>' +
          '<div class="aria-oobe-switch-row" id="ariaOobeEmWordToggle" role="switch" aria-checked="' + (emotionGlowPref ? 'true' : 'false') + '" tabindex="0">' +
            '<div>' +
              '<div class="aria-oobe-choice-t">' + esc(en ? 'AI Emotion Lyric Highlighting' : 'AI 情绪分析与情感词上色') + '</div>' +
              '<div class="aria-oobe-emo-sample">' + esc(en ? 'Preview: Waiting through the ' : '预览：你的身影 我从 ') + '<span class="aria-oobe-emo-word">' + esc(en ? 'midnight' : '黑夜') + '</span>' + esc(en ? ' till dawn' : ' 盼到天明') + '</div>' +
            '</div>' +
            '<div class="aria-oobe-toggle' + (emotionGlowPref ? ' on' : '') + '" id="ariaOobeEmToggleKnob"></div>' +
          '</div>' +
        '</div>';

      el.querySelectorAll('[data-role="themeMode"]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          applyAppearanceMode(btn.dataset.v);
          el.querySelectorAll('[data-role="themeMode"]').forEach(function (x) { x.classList.toggle('sel', x === btn); });
        });
      });
      el.querySelectorAll('[data-role="accent"]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          applyAccentColor(btn.dataset.c);
          el.querySelectorAll('[data-role="accent"]').forEach(function (x) { x.classList.toggle('sel', x === btn); });
        });
      });
      var emRow = el.querySelector('#ariaOobeEmWordToggle');
      var emKnob = el.querySelector('#ariaOobeEmToggleKnob');
      if (emRow) {
        emRow.addEventListener('click', function () {
          emotionGlowPref = !emotionGlowPref;
          emRow.setAttribute('aria-checked', emotionGlowPref ? 'true' : 'false');
          if (emKnob) emKnob.classList.toggle('on', emotionGlowPref);
        });
      }
    }

    function renderStep2(el) {
      var en = isEn();
      el.innerHTML =
        '<div class="aria-oobe-page-head">' +
          '<div class="aria-oobe-page-ico"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg></div>' +
          '<h2 class="aria-oobe-page-title">' + esc(en ? 'Performance & Sound Quality' : '渲染性能与听感音质') + '</h2>' +
          '<p class="aria-oobe-page-sub">' + esc(en ? 'Tailor visuals to your GPU and choose your preferred streaming audio bitrate.' : '按设备性能匹配最丝滑的帧率档位，并设定默认播放音质。') + '</p>' +
        '</div>' +
        '<div class="aria-oobe-group">' +
          '<div class="aria-oobe-group-title">' + esc(en ? 'Graphics Tier' : '渲染性能档位') + '</div>' +
          '<div class="aria-oobe-grid-2">' + [
            { v: 'auto', t: en ? 'Auto Detect (Recommended)' : '自动检测（推荐）', d: en ? 'Matches your GPU & display refresh' : '按显卡与帧率自动匹配最佳档位' },
            { v: 'high', t: en ? 'Ultra Visuals' : '极致画质', d: en ? 'Full glass blur, lighting & 3D effects' : '开启全部光效、流体背景与运镜' },
            { v: 'balanced', t: en ? 'Balanced' : '均衡表现', d: en ? 'Smooth motion with moderate GPU load' : '保留核心动效，画质与流畅兼顾' },
            { v: 'low', t: en ? 'Smooth First (VM / iGPU)' : '流畅优先（核显/虚拟机）', d: en ? 'Pre-baked blur, zero heavy filters' : '预烘焙背景，停用高开销实时模糊' }
          ].map(function (o) {
            return '<button type="button" class="aria-oobe-choice' + (perfPref === o.v ? ' sel' : '') + '" data-role="perf" data-v="' + o.v + '">' +
              '<span class="aria-oobe-radio"></span>' +
              '<span><div class="aria-oobe-choice-t">' + esc(o.t) + '</div><div class="aria-oobe-choice-d">' + esc(o.d) + '</div></span>' +
            '</button>';
          }).join('') + '</div>' +
        '</div>' +
        '<div class="aria-oobe-group">' +
          '<div class="aria-oobe-group-title">' + esc(en ? 'Audio Quality' : '默认播放音质') + '</div>' +
          '<div class="aria-oobe-grid-3">' + [
            { v: 'lossless', t: en ? 'Lossless FLAC' : '无损品质 FLAC', d: en ? 'Master studio detail' : '优先获取无损母带' },
            { v: 'exhigh', t: en ? 'High · 320k' : '极高 · 320k', d: en ? 'Balanced speed & clarity' : '品质与加载兼顾' },
            { v: 'standard', t: en ? 'Standard · 128k' : '标准 · 128k', d: en ? 'Instant play on weak net' : '轻量省流秒开' }
          ].map(function (o) {
            return '<button type="button" class="aria-oobe-choice' + (qualityPref === o.v ? ' sel' : '') + '" data-role="quality" data-v="' + o.v + '">' +
              '<span class="aria-oobe-radio"></span>' +
              '<span><div class="aria-oobe-choice-t">' + esc(o.t) + '</div><div class="aria-oobe-choice-d">' + esc(o.d) + '</div></span>' +
            '</button>';
          }).join('') + '</div>' +
        '</div>';

      el.querySelectorAll('[data-role="perf"]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          perfPref = btn.dataset.v;
          el.querySelectorAll('[data-role="perf"]').forEach(function (x) { x.classList.toggle('sel', x === btn); });
        });
      });
      el.querySelectorAll('[data-role="quality"]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          qualityPref = btn.dataset.v;
          el.querySelectorAll('[data-role="quality"]').forEach(function (x) { x.classList.toggle('sel', x === btn); });
        });
      });
    }

    function renderStep3(el) {
      var en = isEn();
      var coreDefs = [
        { id: 'netease', label: en ? 'NetEase' : '网易云音乐' },
        { id: 'qq', label: en ? 'QQ Music' : 'QQ 音乐' },
        { id: 'kugou', label: en ? 'KuGou' : '酷狗音乐' }
      ];
      var extraDefs = [
        { id: 'bodian', label: en ? 'Bodian' : '波点音乐' },
        { id: 'ytmusic', label: 'YT Music' },
        { id: 'spotify', label: 'Spotify' },
        { id: 'apple', label: 'Apple Music' },
        { id: 'feiniu', label: en ? 'Feiniu' : '飞牛音乐' },
        { id: 'lx', label: en ? 'LX Source' : '洛雪音源' },
        { id: 'navidrome', label: 'Navidrome' }
      ];
      var qrDefs = [
        { id: 'netease', label: en ? 'NetEase' : '网易云', kind: 'core' },
        { id: 'qq', label: 'QQ', kind: 'core' },
        { id: 'kugou', label: en ? 'KuGou' : '酷狗', kind: 'core' },
        { id: 'bodian', label: en ? 'Bodian' : '波点', kind: 'extra' }
      ];
      var renderPill = function (item) {
        var on = Boolean(oobeSourceMap[item.id]);
        return '<button type="button" class="aria-oobe-src-pill' + (on ? ' on' : '') + '" data-role="src-tog" data-k="' + esc(item.id) + '">' +
          '<span class="aria-oobe-src-name">' + esc(item.label) + '</span>' +
          '<span class="aria-oobe-src-state">' + esc(on ? (en ? 'ON' : '开启') : (en ? 'OFF' : '关闭')) + '</span>' +
        '</button>';
      };
      var extraQrHtml = oobeExtraQr.id
        ? '<div class="aria-oobe-qr-box">' +
            (oobeExtraQr.img ? '<img src="' + esc(oobeExtraQr.img) + '" alt="" />' : '') +
            '<div><div class="aria-oobe-choice-t">' +
              esc(en ? 'Scan with Bodian Music to sign in' : '请使用波点音乐扫码登录') +
            '</div><div class="aria-oobe-choice-d">' + esc(oobeExtraQr.msg || (en ? 'Waiting for QR confirmation…' : '等待扫码确认…')) + '</div></div></div>'
        : '';

      el.innerHTML =
        '<div class="aria-oobe-page-head">' +
          '<div class="aria-oobe-page-ico"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg></div>' +
          '<h2 class="aria-oobe-page-title">' + esc(en ? 'Connect Your Music Sources' : '连接你的音乐音源') + '</h2>' +
          '<p class="aria-oobe-page-sub">' + esc(en ? 'Enable the platforms you use—disabled sources consume zero background resources.' : '按需启用常用平台并可快捷扫码同步歌单与日推，未开启平台零后台占用。') + '</p>' +
        '</div>' +
        '<div class="aria-oobe-group">' +
          '<div class="aria-oobe-group-title">' + esc(en ? 'Core Platforms' : '核心自建音源') + '</div>' +
          '<div class="aria-oobe-src-grid">' + coreDefs.map(renderPill).join('') + '</div>' +
          '<div class="aria-oobe-group-title" style="margin-top:4px">' + esc(en ? 'Extended & Self-Hosted' : '扩展音源与私有曲库') + '</div>' +
          '<div class="aria-oobe-src-grid extra">' + extraDefs.map(renderPill).join('') + '</div>' +
          '<div class="aria-oobe-group-title" style="margin-top:4px">' + esc(en ? 'Quick QR Sign-In' : '快捷扫码登录') + '</div>' +
          '<div class="aria-oobe-scan-row">' + qrDefs.map(function (q) {
            return '<button type="button" class="aria-oobe-scan-btn" data-role="scan" data-kind="' + esc(q.kind) + '" data-k="' + esc(q.id) + '">' + esc((en ? 'QR Login · ' : '扫码 · ') + q.label) + '</button>';
          }).join('') + '</div>' +
          extraQrHtml +
        '</div>';

      el.querySelectorAll('[data-role="src-tog"]').forEach(function (btn) {
        var k = btn.dataset.k;
        btn.addEventListener('click', function () {
          oobeSourceMap[k] = !oobeSourceMap[k];
          oobeSourceTouched[k] = true;
          if (k === 'netease' || k === 'qq' || k === 'kugou') {
            shEnabled.enabled[k] = oobeSourceMap[k];
          }
          btn.classList.toggle('on', oobeSourceMap[k]);
          var stEl = btn.querySelector('.aria-oobe-src-state');
          if (stEl) stEl.textContent = oobeSourceMap[k] ? (en ? 'ON' : '开启') : (en ? 'OFF' : '关闭');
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
            jsonSet('selfhost_prefs', shEnabled);
            doScan(k);
          } else {
            doExtraScan(k);
          }
        });
      });
    }

    function renderStep4(el) {
      var en = isEn();
      var perfLabel = {
        auto: en ? 'Auto Graphics' : '自动画质',
        high: en ? 'Ultra Graphics' : '极致画质',
        balanced: en ? 'Balanced Graphics' : '均衡画质',
        low: en ? 'Smooth First' : '流畅优先',
      }[perfPref] || perfPref;
      var qLabel = {
        lossless: en ? 'Lossless FLAC' : '无损 FLAC',
        exhigh: '320kbps',
        standard: '128kbps',
      }[qualityPref] || qualityPref;
      var enabledCnt = oobeSourceIds.filter(function (id) { return Boolean(oobeSourceMap[id]); }).length;

      el.innerHTML =
        '<div class="aria-oobe-ready-wrap">' +
          '<div class="aria-oobe-check-ring"><svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></div>' +
          '<h2 class="aria-oobe-page-title">' + esc(en ? 'You Are All Set' : '一切就绪，欢迎来到 Aria') + '</h2>' +
          '<p class="aria-oobe-page-sub">' + esc(en
            ? 'Your preferences are ready. Take a 30-second interactive Spotlight Tour to discover Aria’s 18 lyric stages, Poster Studio, and hidden gems right on the live player.'
            : '个性化配置已准备就绪。推荐用 30 秒体验「聚光灯实景教学」，直接在主界面逐一认识 18 种视觉舞台、海报工坊、对轨微调与隐藏小功能。') + '</p>' +
          '<div class="aria-oobe-summary-chips">' +
            '<span class="aria-oobe-chip">' + esc(themeModePref === 'light' ? (en ? 'Light Theme' : '晴朗浅色') : (themeModePref === 'auto' ? (en ? 'System Theme' : '跟随系统') : (en ? 'Dark Theme' : '深邃暗色'))) + '</span>' +
            '<span class="aria-oobe-chip">' + esc(perfLabel) + '</span>' +
            '<span class="aria-oobe-chip">' + esc(qLabel) + '</span>' +
            '<span class="aria-oobe-chip">' + esc(en ? (enabledCnt + ' Sources Active') : ('已启 ' + enabledCnt + ' 个音源')) + '</span>' +
          '</div>' +
          '<div class="aria-oobe-spotlight-promo">' +
            '<div class="aria-oobe-promo-ico"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><line x1="12" y1="3" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="21"/><line x1="3" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="21" y2="12"/></svg></div>' +
            '<div>' +
              '<div class="aria-oobe-choice-t">' + esc(en ? 'Interactive Spotlight Tour · 11 Stops' : '全功能聚光灯实景教学 · 共 11 站') + '</div>' +
              '<div class="aria-oobe-choice-d">' + esc(en
                ? 'Highlights real controls on screen: Ctrl+K search, auto-hiding rail, 18 visual modes, Poster & MV tools, artist page link, chorus scrub markers, 0.1s lyric sync & Zen mode.'
                : '真实照亮主界面每个入口：Ctrl+K 搜索、自动隐现导轨、18 种舞台、海报/MV 工具箱、点歌手名进主页、进度条高潮预览、0.1 秒对轨与 Z 键专注模式。') + '</div>' +
            '</div>' +
          '</div>' +
        '</div>';
    }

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

    function doScan(platform) {
      if (typeof window.openSelfHostLogin !== 'function') return;
      try {
        window.openSelfHostLogin(platform);
      } catch (e) { logCatch('oobe', e); }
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

    function renderChrome() {
      var en = isEn();
      var segBox = document.getElementById('ariaOobeSegments');
      if (segBox) {
        var segHtml = [];
        for (var i = 0; i < STEP_COUNT; i++) {
          var cls = i === step ? ' active' : (i < step ? ' done' : '');
          segHtml.push('<button type="button" class="aria-oobe-seg' + cls + '" data-oobe-jump="' + i + '" aria-label="Step ' + (i + 1) + '"></button>');
        }
        segBox.innerHTML = segHtml.join('');
        segBox.querySelectorAll('[data-oobe-jump]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            var target = Number(btn.getAttribute('data-oobe-jump'));
            if (Number.isInteger(target) && target >= 0 && target < STEP_COUNT && target !== step) {
              step = target;
              render();
            }
          });
        });
      }

      var tagEl = document.getElementById('ariaOobeStepTag');
      if (tagEl) tagEl.textContent = en ? ('Step ' + (step + 1) + ' of ' + STEP_COUNT) : ('步骤 ' + (step + 1) + ' / ' + STEP_COUNT);

      var backBtn = document.getElementById('ariaOobeBack');
      var skipBtn = document.getElementById('ariaOobeSkip');
      if (backBtn) {
        backBtn.style.display = step > 0 ? 'inline-flex' : 'none';
        backBtn.textContent = en ? '‹ Back' : '‹ 返回';
      }
      if (skipBtn) {
        skipBtn.textContent = en ? 'Skip Setup' : '跳过设置';
      }

      var dockRow = document.getElementById('ariaOobeDockRow');
      if (dockRow) {
        if (step === STEP_COUNT - 1) {
          dockRow.innerHTML =
            '<button type="button" class="aria-oobe-btn secondary" id="ariaOobeFinishDirect">' + esc(en ? 'Skip Tour & Listen' : '跳过教学，直接听歌') + '</button>' +
            '<button type="button" class="aria-oobe-btn primary" id="ariaOobeStartTour">' + esc(en ? 'Start Spotlight Tour (11)' : '开启聚光灯功能教学 (11 项)') + '</button>';
          dockRow.querySelector('#ariaOobeFinishDirect')?.addEventListener('click', function () { finish(false); });
          dockRow.querySelector('#ariaOobeStartTour')?.addEventListener('click', function () { finish(true); });
        } else {
          var nextLabel = step === 0 ? (en ? 'Get Started →' : '开始设置 →') : (en ? 'Continue →' : '继续 →');
          dockRow.innerHTML = '<button type="button" class="aria-oobe-btn primary" id="ariaOobeNext">' + esc(nextLabel) + '</button>';
          dockRow.querySelector('#ariaOobeNext')?.addEventListener('click', function () {
            if (step < STEP_COUNT - 1) { step++; render(); }
            else finish(true);
          });
        }
      }
    }

    function renderStepAddons(el) {
      var en = isEn();
      var fmtMB = function (bytes) {
        var mb = (Number(bytes) || 0) / 1048576;
        return mb >= 1 ? ('~' + Math.round(mb) + ' MB') : '< 1 MB';
      };
      var items = oobeAddonList || [];
      var listHtml = items.length ? items.map(function (a) {
        var checked = Boolean(oobeAddonSel[a.id]);
        var badge = a.installed
          ? (a.bundled ? (en ? 'Bundled' : '已内置') : (en ? 'Installed' : '已安装'))
          : fmtMB(a.sizeBytes);
        var cls = 'aria-oobe-choice' + ((a.installed || checked) ? ' active' : '');
        var nm = en ? (a.nameEn || a.name) : a.name;
        var ds = en ? (a.descEn || a.desc) : a.desc;
        return (
          '<button type="button" class="' + cls + '" data-oobe-addon="' + esc(a.id) + '" style="display:flex;align-items:center;justify-content:space-between;gap:12px;text-align:left;width:100%;padding:12px 14px">' +
            '<div style="min-width:0;flex:1">' +
              '<div class="aria-oobe-choice-t">' + esc(nm) + '</div>' +
              '<div class="aria-oobe-choice-d">' + esc(ds) + '</div>' +
            '</div>' +
            '<span class="aria-oobe-chip" style="flex-shrink:0">' + esc(badge) + '</span>' +
          '</button>'
        );
      }).join('') : (
        '<div class="aria-oobe-choice-d" style="padding:18px 0;text-align:center">' +
          esc(oobeAddonLoaded
            ? (en ? 'All core assets are ready.' : '核心组件均已就绪。')
            : (en ? 'Loading optional components...' : '正在读取可选扩展组件列表…')) +
        '</div>'
      );

      el.innerHTML =
        '<h2 class="aria-oobe-page-title">' + esc(en ? 'On-Demand Components & AI Models' : '按需组件与 AI 模型') + '</h2>' +
        '<p class="aria-oobe-page-sub">' + esc(en
          ? 'Keep the app lightweight: pick optional dictionaries, audio decoders, or local AI vocal-separation models to download in the background via GitHub Releases / HuggingFace mirrors. You can also manage them anytime in Settings.'
          : '主包已极致瘦身：可在此勾选需要的日文分词词典、识曲解码引擎或本地 AI 人声分离模型，点击继续后将在后台通过国内镜像静默下载，随时也可在「设置 → 性能与存储」中管理。') + '</p>' +
        '<div style="display:flex;flex-direction:column;gap:10px;width:100%;max-width:620px;margin:12px auto 0">' +
          listHtml +
        '</div>';

      el.querySelectorAll('[data-oobe-addon]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var aid = btn.getAttribute('data-oobe-addon') || '';
          var found = items.find(function (x) { return x.id === aid; });
          if (!found || found.installed) return;
          oobeAddonSel[aid] = !oobeAddonSel[aid];
          renderStepAddons(el);
        });
      });
    }

    var renderers = [renderStep0, renderStep1, renderStep2, renderStep3, renderStepAddons, renderStep4];

    function render() {
      stopHelloTimer();
      var body = document.getElementById('ariaOobeBody');
      if (!body) return;
      body.innerHTML = '';
      body.className = 'aria-oobe-shell ' + (step >= lastStep ? 'slide-right' : 'slide-left');
      lastStep = step;
      if (renderers[step]) renderers[step](body);
      renderChrome();
      var stage = overlay.querySelector('.aria-oobe-stage');
      if (stage) stage.scrollTop = 0;
    }

    document.getElementById('ariaOobeBack')?.addEventListener('click', function () {
      if (step > 0) { step--; render(); }
    });
    document.getElementById('ariaOobeSkip')?.addEventListener('click', function () { finish(false); });

    function finish(launchSpotlight) {
      stopHelloTimer();
      stopOobeExtraQr();
      try {
        localStorage.setItem('aria_perf_pref', perfPref);
        shEnabled.enabled = shEnabled.enabled || {};
        shEnabled.enabled.netease = Boolean(oobeSourceMap.netease);
        shEnabled.enabled.qq = Boolean(oobeSourceMap.qq);
        shEnabled.enabled.kugou = Boolean(oobeSourceMap.kugou);
        jsonSet('selfhost_prefs', shEnabled);
        if (typeof fetch === 'function') {
          var chosenAddons = Object.keys(oobeAddonSel).filter(function (aid) {
            if (!oobeAddonSel[aid]) return false;
            var meta = oobeAddonList.find(function (x) { return x.id === aid; });
            return meta && !meta.installed;
          });
          if (chosenAddons.length) {
            fetch('/api/addons/install', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ids: chosenAddons })
            }).catch(function (e) { logCatch('oobe', e); });
          }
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
        if (qualityPref && typeof appSettings !== 'undefined' && appSettings) {
          if (!appSettings.quality) appSettings.quality = {};
          appSettings.quality.qqPlayback = (qualityPref === 'lossless') ? 'flac' : (qualityPref === 'exhigh' ? '320' : '128');
          appSettings.quality.neteasePlayback = qualityPref;
          appSettings.quality.kugouPlayback = (qualityPref === 'lossless') ? 'flac' : (qualityPref === 'exhigh' ? '320' : '128');
          appSettings.quality.extraPlayback = (qualityPref === 'lossless') ? 'lossless' : (qualityPref === 'exhigh' ? 'high' : 'standard');
        }
        if (typeof appSettings !== 'undefined' && appSettings && appSettings.lyrics) {
          appSettings.lyrics.emotionWords = emotionGlowPref;
        }
        if (themeColor && typeof appSettings !== 'undefined' && appSettings && appSettings.interface) {
          appSettings.interface.themeColor = themeColor;
          import('./190-settings-fontsize.js')
            .then(function (m) { m.applyThemeColor(themeColor); })
            .catch(function (e) { logCatch('oobe', e); });
        }
        try { saveSettings(); } catch (e) { logCatch('oobe', e); }
        if (perfPref !== 'auto' && Aria.__applyPerfTier) {
          try { Aria.__applyPerfTier(perfPref); } catch (e) { logCatch('oobe', e); }
        }
      } catch (e) { logCatch('oobe', e); }
      try { localStorage.setItem(OOBE_KEY, '1'); } catch (e) { logCatch('oobe', e); }
      if (overlay.parentNode) overlay.remove();
      var perfDlg = document.getElementById('performanceDialog');
      if (perfDlg) perfDlg.remove();
      if (document.getElementById('welcomeOverlay')) {
        document.getElementById('welcomeOverlay').classList.add('hidden');
      }
      if (launchSpotlight) {
        setTimeout(function () {
          try { startAriaSpotlightTour(); } catch (e) { logCatch('oobe', e); }
        }, 160);
      }
    }

    render();
  }

  /* ★ 全局入口暴露：随时可通过 window.showAriaOobe(true) 重跑首启向导，或 window.startAriaSpotlightTour() 直接启动聚光灯教学 */
  window.showAriaOobe = function (force = true) {
    if (force) {
      try { localStorage.removeItem(OOBE_KEY); } catch (e) { logCatch('oobe', e); }
      _done = false;
    }
    var old = document.getElementById('ariaOobeOverlay');
    if (old) old.remove();
    build();
  };
  window.startAriaSpotlightTour = startAriaSpotlightTour;
  if (typeof window.Aria === 'object' && window.Aria) {
    window.Aria.showOobe = window.showAriaOobe;
    window.Aria.startSpotlightTour = startAriaSpotlightTour;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', schedule);
  } else {
    schedule();
  }
})();