# Aria 外观与交互 Mod 开发规范（含 AI 开发规范）

> 本文档面向 **人类开发者** 与 **AI Coding Agent**，完整定义 Aria 社区外观 Mod（L2 / L2+）的目录契约、令牌体系、受管运行时 API、深浅色与无障碍红线、性能降级纪律、发布校验以及 **AI 辅助/自主开发 Mod 专项规范**。
>
> 参考官方案例（全仓统一口径命名）：
> - `Aria 原生液态玻璃`（ID `aria-original-ui`）：[mods/aria-original-ui/manifest.json](../mods/aria-original-ui/manifest.json)
> - `Material 3 Expressive`（简称 M3E，ID `google-material-ui`）：[mods/google-material-ui/](../mods/google-material-ui/)
> - `iOS 26 Liquid Glass`（ID `ios26-liquid-glass`）：[mods/ios26-liquid-glass/](../mods/ios26-liquid-glass/)
> - 运行时实现：[web/src/core/modRuntime.js](../web/src/core/modRuntime.js)（同模组热重载已支持原地复用 `<style data-aria-mod>` 与增量更新 CSS 变量；严禁在 `html#ariaRoot` 上对继承型 `@property <color>` 加全树过渡）

---

## 一、Mod 分级与目录结构

Aria 社区 Mod 存放于 `mods/<mod-id>/`（仅允许小写字母、数字、连字符 `-` 与下划线 `_`，长度 1–40）：

```text
mods/
└── my-custom-theme/
    ├── manifest.json     # 必填：模组清单、令牌、窗口布局、配置 Schema
    ├── theme.css         # 可选（推荐）：主样式表（最大 512 KB）
    └── mod.js            # 可选（L2+）：受管交互/动态取色/光学脚本（最大 256 KB）
```

| 级别 | 能力范围 | 文件组成 | 典型用途 |
| :--- | :--- | :--- | :--- |
| **L1** | 纯 `--aria-*` 令牌配色配方 | 仅 `manifest.json`（或 `.aria-theme.json`） | 快速换色、圆角/模糊参数微调 |
| **L2** | 全站 CSS 外观与窗口壳层重构 | `manifest.json` + `theme.css` | 完整视觉体系重构（暗/亮双色、字体排版） |
| **L2+** | 外观重构 + 受管脚本增强 | `manifest.json` + `theme.css` + `mod.js` | 动态封面取色、涟漪/弹簧微交互、WebGL/SVG 光学层 |

---

## 二、`manifest.json` 字段契约

```json
{
  "ariaMod": 1,
  "id": "my-custom-theme",
  "name": "我的主题 · My Custom Theme",
  "version": "1.0.0",
  "author": "Your Name",
  "kind": "appearance",
  "tier": "L2+",
  "description": "简明描述设计语言与核心亮点",
  "tags": ["浅色", "深色", "动态取色"],
  "previewGradient": "linear-gradient(135deg, #111622 0%, #3a7bd5 100%)",
  "tokens": {
    "--aria-accent": "#68c79f",
    "--aria-accent-rgb": "104, 199, 159",
    "--aria-danger": "#ff6b72",
    "--aria-danger-rgb": "255, 107, 114",
    "--aria-success": "#3dd68c",
    "--aria-warning": "#ffb870",
    "--aria-text-1": "rgba(255, 255, 255, 0.95)",
    "--aria-text-2": "rgba(255, 255, 255, 0.68)",
    "--aria-text-3": "rgba(255, 255, 255, 0.46)",
    "--aria-glass-bg": "rgba(20, 24, 34, 0.72)",
    "--aria-glass-border": "rgba(255, 255, 255, 0.12)",
    "--aria-glass-blur": "22px",
    "--aria-glass-saturate": "180%",
    "--aria-glass-shadow": "0 14px 34px rgba(0, 0, 0, 0.36)",
    "--aria-radius-sm": "10px",
    "--aria-radius-md": "16px",
    "--aria-radius-lg": "24px",
    "--aria-radius-xl": "28px",
    "--aria-radius-full": "9999px",
    "--aria-focus-ring": "2px solid #68c79f",
    "--aria-focus-offset": "2px"
  },
  "window": {
    "titlebarHeight": 50,
    "windowRadius": 20,
    "chromePreset": "custom",
    "controlsPosition": "right",
    "windowBorder": "rgba(255, 255, 255, 0.12)"
  },
  "layout": {
    "railMode": "default",
    "bottomBarStyle": "default",
    "stageLayout": "default",
    "headerStyle": "default",
    "density": "comfortable",
    "dynamicColor": true
  },
  "settingsSchema": [
    {
      "key": "mode",
      "label": "外观模式",
      "type": "select",
      "default": "dark",
      "options": [
        { "value": "dark", "label": "深色模式" },
        { "value": "light", "label": "浅色模式" }
      ]
    },
    {
      "key": "enableFx",
      "label": "开启高光动效",
      "type": "toggle",
      "default": true
    }
  ],
  "styles": ["theme.css"],
  "script": "mod.js"
}
```

### 关键约束
- `tokens` 键名必须匹配 `/^--aria-[a-z0-9-]+$/`。
- 颜色变更时，**`--aria-accent` 与 `--aria-accent-rgb` 必须成对更新**（全站大量半透明光晕依赖 `rgba(var(--aria-accent-rgb), 0.18)`）。
- 配置项支持 `type: "select" | "toggle"`，运行时会自动把当前值挂载到 `html#ariaRoot` 的 `data-aria-mod-cfg-<key-lowercase>` 属性，并传入 `ctx.settings`。

---

## 三、CSS 架构与硬性红线

### 1. 根属性与作用域（极易出错！）
`modRuntime.js` 挂载在 `html#ariaRoot` 上的标准属性如下：

| 属性 | 说明 | 示例值 |
| :--- | :--- | :--- |
| `data-aria-mod-id` | **当前启用的 Mod ID**（注意不是 `data-aria-mod`！） | `"google-material-ui"` |
| `data-aria-mod-mode` | 当前明暗极性（**支持浅色模式时必须显式设置**） | `"dark"` / `"light"` |
| `data-aria-mod-rail` | 侧栏布局形态 | `"m3-drawer"` / `"floating-rail"` |
| `data-aria-mod-bottombar` | 底栏形态 | `"floating-pill"` / `"docked"` |
| `data-aria-mod-cfg-<k>` | `settingsSchema` 实时用户配置值 | `"dynamic-light"` |

> **铁律**：`style[data-aria-mod="..."]` 只存在于 `<style>` 标签上；CSS 选择器定位根元素时必须写 `html#ariaRoot[data-aria-mod-id="..."]` 或 `html#ariaRoot[data-aria-mod-mode="light"]`。

### 2. 安全校验红线（`validateModCss` 强制拦截）
以下内容会被客户端与服务端双重静态校验直接拒绝挂载：
- 体积 > `512 KB`；
- `@import`、`expression()`、`behavior:`、`-moz-binding:`、`javascript:`、`vbscript:`、`data:text/html`；
- `url(...)` 引用任何外链（`http://`、`https://`、`//`、`ftp:`、`file:`）或包含 `..` 路径穿越；仅允许 `#id` 与图片型 `data:image/(png|jpeg|jpg|webp|svg+xml);`。

### 3. 动效与层级纪律
- **禁止**在壳层写 `transition: all`（会破坏 `motion-audit` 棘轮并引发布局属性意外过渡），仅显式过渡 `background`、`color`、`border-color`、`box-shadow`、`transform`、`opacity`、`fill`。
- 侧栏滑动指示器 `#ariaWsRailIndicator` 与分段滑块 `.aria-seg-thumb` **必须保持 `z-index: 0`**，其上的导航项/图标/文字保持 `z-index: 2`；**严禁**使用覆盖层或 WebGL 实心透镜（`bodyMode: 1.0`）绘制在图标与文字之上导致图标消失或方块发黑。
- **切勿**无条件覆盖原生 `[hidden]` 属性：若对可能带 `hidden` 属性的按钮设置了 `display: inline-flex`，必须配对 `.your-btn[hidden] { display: none; }`。
- **严禁**对含 `box-shadow` 和 3D 指针倾斜的卡片外层叠 `overflow: hidden` 或 `contain: paint`，也避免在倾斜子容器上滥用 `transform-style: preserve-3d`（Chromium 中会引发阴影沿 3D 平面被裁切）。

### 4. 浅色模式（Light Mode）全站必检清单
只要你的 Mod 提供浅色模式，**必须**通过以下全部 8 项验收：
1. **默认/歌词模式非聚焦歌词行**：`base.css` 中 `.line.blur-d1..d8` 本身已设置 `opacity: 0.55 → 0.20`，**切勿**同时给 `.line:not(.active)` 设低透明暗色（如 `rgba(..., 0.44)`），否则双重乘法会导致 `0.44 × 0.45 = 0.19` 几乎看不见！浅色模式下非聚焦行文字本体应使用高不透明深墨（`rgba(..., 0.84–0.88)`）并适当抬高 `.blur-d1..d4` 的 `opacity`。
2. **漫游模式舞台顶部悬浮胶囊**（`.roam-stage-pill`、`.roam-channel-popover`）：文字、原因副标题、分隔线与频道卡片在浅底上须高对比可读，去掉暗色专用黑字阴影。
3. **歌单声景画廊与详情页**（`.pl-gal-root`、`.pl-detail-enhanced`、`.pl-stage-spotlight`）：正确同步 `--aria-text-1/2/3` 及浅色不透明封套底板（`--gal-art-bg`），防止封套后的黑胶透底。
4. **切换歌词来源 & 本地逐字分析进度条**（`.ls-align-bar`、`.ls-align-prog-txt`、`.ls-align-seg`）：进度文案与取消按钮在浅色浮层上必须清晰。
5. **主按钮对比度（WCAG AA）**：自动取色时，浅色模式主按钮色不可过亮或偏暗死灰，确保按钮文字与底色对比度 ≥ 4.5:1。
6. **热榜、热门歌单广场、搜索、收藏、历史、歌手页、设置页、快捷键速查弹窗**：逐页核对零白字白底、零灰字暗底。
7. **悬浮底栏与舞台播控条**：播放/暂停主按钮、进度条、音量条、歌词预览气泡对比清晰。
8. **同步启动屏快照**：通过 `ctx.setSplashTheme({ mode, bg, fg, muted, accent, glow, border, surface, font })` 写入快照，消除冷启动白屏/黑屏闪烁。

### 5. 软件渲染与低性能降级红线（AGENTS.md #12）
所有降级选择器**必须锚定在 `html#ariaRoot` 上**（避免特异性被组件规则反超）：
```css
html#ariaRoot.is-software-renderer .my-glass-panel,
html#ariaRoot body.perf-low .my-glass-panel,
html#ariaRoot body.perf-minimal .my-glass-panel {
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  box-shadow: none !important;
}
```
若脚本包含 WebGL / Canvas / 粒子 / rAF 动效，必须在检测到 `html.is-software-renderer`、`body.perf-minimal` 或 `prefers-reduced-motion: reduce` 时彻底暂停渲染并隐藏画布。

---

## 四、L2+ 受管脚本 `mod.js` 运行时 API（`ctx`）

`mod.js` 在受控函数作用域 `(function(ctx){ ... })(ctx)` 中运行，体积上限 `256 KB`。**所有副作用必须通过 `ctx` 注册，确保停用或切回原生外观时 100% 零残留卸载**：

| API | 用途与自动清理保证 |
| :--- | :--- |
| `ctx.modId` / `ctx.doc` / `ctx.root` / `ctx.body` | 当前 Mod ID 与根 DOM 引用 |
| `ctx.settings` / `ctx.layout` | 用户在 Mod 商城实时调整的配置项与布局声明 |
| `ctx.setVar(prop, val)` | 写入 CSS 变量到 `html#ariaRoot`（卸载自动清除） |
| `ctx.setAttr(name, val)` | 仅允许写 `data-aria-mod-*` 属性（卸载自动清除） |
| `ctx.addStyle(suffix, cssText)` | 动态注入 CSS（自动经 `validateModCss` 校验，卸载自动移除） |
| `ctx.addSvgDefs(svgMarkup)` | 注入隐藏 SVG 滤镜/裁切路径（卸载自动移除） |
| `ctx.on(target, type, fn, opts)` | 绑定事件监听（卸载自动 `removeEventListener`） |
| `ctx.setTimeout` / `ctx.clearTimeout` / `ctx.setInterval` | 受管定时器（间隔下限 200ms，卸载自动清理） |
| `ctx.onCleanup(fn)` | 注册自定义清理钩子（如 `MutationObserver.disconnect()`、释放 WebGL 上下文） |
| `ctx.getCurrentCoverImg()` | 获取当前真实封面 `<img>`（依次匹配 `#songCover`、`#songCover2`、`#ariaWsNowCover`、`#bottomSongCover`） |
| `ctx.sampleCoverPixels(imgOrSrc, size, cb)` | 跨源安全采样封面像素（`12–48px`，遇 CORS Taint 自动走本机同源 `/proxy?url=` 并 LRU 缓存） |
| `ctx.setSplashTheme(snap)` | 同步首屏/Tauri 启动屏配色快照 |

---

## 五、AI Agent 开发 Mod 专项规范（AI Authoring Guidelines）

> 本节专门写给协助或自主开发 Aria Mod 的 AI Agent（如 Antigravity / Claude / Codex 等）。请严格按本节执行，可规避 95% 的线上返工与视觉回归。

### 1. 严禁臆造的 10 个高频陷阱

| # | 常见 AI 幻觉 / 踩坑 | 正确做法 |
| :-: | :--- | :--- |
| 1 | 写 `html[data-aria-mod="xxx"]` 匹配根元素 | 根元素属性是 **`html#ariaRoot[data-aria-mod-id="xxx"]`** |
| 2 | 在 M3E 里写 `--md-on-surface` / `--md-primary` | 真实令牌前缀是 **`--md-sys-color-*`**（先 `grep` 目标 Mod 文件确认！） |
| 3 | 用 `.song-cover-1` 找当前封面图 | 真实封面节点是 **`#songCover` / `#songCover2` / `#ariaWsNowCover` / `#bottomSongCover`**，优先直接调 `ctx.getCurrentCoverImg()` |
| 4 | 在 `mod.js` 里直接 `window.addEventListener` / `setInterval` / 创建未追踪 DOM | 全部必须走 **`ctx.on` / `ctx.setInterval` / `ctx.onCleanup`**，切回原生外观后严禁残留监听或元素 |
| 5 | 浅色模式给非聚焦歌词行写 `rgba(0,0,0,0.4)` | 会与 `base.css` 的 `.blur-d*` `opacity` 相乘导致看不见；必须用高不透明深墨色并配合调整 `.blur-d1..d4` |
| 6 | 动态取色只改 `--aria-accent`，忘改 `--aria-accent-rgb`、`--aria-text-*`、`--aria-focus-ring` | 成套同步所有关联令牌；浅色模式必须用相对亮度求解器保证按钮对比度 ≥ 4.5:1 |
| 7 | 在 WebGL / 顶层覆盖画布上对导航焦点药丸绘制不透明折射体 | 顶层画布会直接吞掉下方 DOM 图标！焦点指示器必须留在图标下层（`z-index: 0`），顶层仅可画中空边环 |
| 8 | 改动 `cache/mods_state.json` 或把用户私密登录态带入提交 | **绝不修改 `cache/mods_state.json`**；测试使用独立 Playwright 路由隔离 `/api/config/**` |
| 9 | 写 `transition: all` 或引入未降级的 `backdrop-filter: blur(40px)` | 仅显式列过渡属性；所有模糊层必须补全 `html#ariaRoot.is-software-renderer` / `perf-low` / `perf-minimal` 实色降级 |
| 10 | 新增中文配置项/文案却忘记同步 `i18n.js` | 凡引入 UI 中文文案，若在 `web/src` 内必须同步补齐 `web/src/core/i18n.js` 的 `STATIC_PHRASE_MAP` |

### 2. AI 开发 Mod 标准 5 步工作流
1. **先读现状再落笔**：阅读 `mods/google-material-ui/manifest.json`（或 `ios26-liquid-glass`）与 `web/src/core/modRuntime.js`，核对真实 DOM ID、类名与令牌名，严禁凭记忆猜选择器。
2. **最小侵入原则**：Mod 样式只放在 `mods/<id>/theme.css`，不要把特定 Mod 的硬编码规则散落进 `web/src/styles/`（除共享组件的语义令牌映射外）。
3. **动态取色防闪烁与去重**：封面 `MutationObserver` 必须做 `requestAnimationFrame` / 防抖合并，单次切歌只采样一次封面；直接调用 `ctx.sampleCoverPixels()`，不要自写会报 CORS 错的裸 `canvas.getImageData()`。
4. **自动化门禁必跑**：
   - `node --test tests/js/*.js`（确保 `parseThemeMod`、静态安全规则与全量单测全绿）
   - `node scripts/audits/tsc-ratchet.mjs --check`（0 新增类型错误）
   - `node scripts/audits/motion-audit.mjs --check`（0 违规动效）
   - `npx eslint mods/<id>/mod.js`（0 error）
5. **真机双色截图自检（关键！）**：
   - 切到你的 Mod **深色模式 + 浅色模式**，在 Playwright 中至少覆盖以下页面并肉眼检查截图：
     1. 舞台页（默认封面模式 + 歌词模式，验证非聚焦歌词与漫游顶部胶囊）
     2. 歌单页（光影晶格 + 唱片展台 + 歌单详情页）
     3. 发现 / 排行榜 / 热门歌单广场
     4. 设置页 + 切换歌词来源弹窗（含本地逐字分析进度条）
   - 切回「Aria 原生液态玻璃」并确认 `document.querySelectorAll('style[data-aria-mod], [data-aria-mod-svg]').length === 0`，证明零残留卸载。

### 3. 给 AI 的开箱即用提示词模板
如果需要让 AI 从零为你设计一款新 Mod，可直接粘贴以下约束段：

```text
请为 Aria 播放器在 mods/<mod-id>/ 下开发一套新的 L2+ 外观 Mod，严格遵循 docs/MOD开发规范.md：
1. 提供完整的深色与浅色双模式，并在切换时正确设置 data-aria-mod-id、data-aria-mod-mode 与 ctx.setSplashTheme；
2. 所有 CSS 选择器锚定在 html#ariaRoot，提供 html#ariaRoot.is-software-renderer / body.perf-low / body.perf-minimal 降级；
3. 严禁使用外链 url() / @import / transition: all / 遮挡侧栏图标的顶层实心覆盖层；
4. 所有脚本副作用走 ctx.on / ctx.setInterval / ctx.setVar / ctx.onCleanup，保证切回原生外观零残留；
5. 完成后必须跑完 node --test tests/js/*.js、motion-audit、tsc-ratchet 及深浅色 Playwright 截图验收（含舞台非聚焦歌词、漫游胶囊、歌单画廊与详情、设置与歌词来源弹窗）。
```
