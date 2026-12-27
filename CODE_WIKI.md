# Aria 歌词播放器 — Code Wiki

> 本文档是对整个项目的结构化代码说明，覆盖：整体架构、模块职责、关键类与函数、依赖关系、运行与构建方式。

---

## 1. 项目概览

**Aria** 是一款功能完整的在线歌词播放器（桌面应用），核心能力包括：

- 多源在线音乐搜索与播放（QQ 音乐、酷狗、网易云、酷我、聚合/咪咕兜底及本机自建服务）
- 逐字（卡拉OK式）歌词高亮渲染，支持原词 / 翻译 / 罗马音三行布局与 RTL 适配
- **统一口径（2026-12-27）**：当前仓库与发行版本为 **`v3.2.0`**（唯一来源 `server.py` 的 `SERVER_VERSION`，`scripts/sync_version.py --check` 同步 `package.json` / `tauri.conf.json` / `Cargo.toml`）；已集成 **`Aria 4.0`** 统一工作区与交互架构。
- **4 大家族 × 23 种歌词可视化模式**（源码定义见 `web/src/config/appearanceSchema.js`，v3.2.0 发行包已全量包含）：
  - **经典歌词（3）**：**默认模式 Cover**（双栏/窄屏双页）、**拾光 Lyrics**（全屏逐字滚动）、**飞白 Fly-In**（巨幕海报字号逐字飞入）
  - **空间粒子（4）**：**云涌 WordCloud**（黄金角星轨词云与景深虚化）、**格律 Mondrian**（夜间风格派色块拼画）、**穿行 Dimension**（3D 粒子流体与漂浮逐字）、**棱镜 Prism**（光学晶体切面分镜）
  - **动态分镜（4）**：**诗镜 Verse**（`SonnetEngine`，folia-major 移植的多镜头歌词影像）、**画册 Folio**（`astrolabe`，破框天体海报构图）、**镜幕 FocalCut**（2.5D 建筑展墙摄影棚与光学扫字）、**机械诗 Automaton**（齿轮与翻字牌动效）
  - **版画建筑（12）**：**活字 Letterpress**（金属字盘矩阵 + 棉纸压印）、**字面 Jizura**（MIT 协议日系文字 PV 引擎）、**琉璃龛 Vitrail**（WebGL2 3D 光学圣殿）、**版画 Tempera**（`TemperaEngine`，网点印刷风镜头）、**浮墨 Sumi**（竖排水墨山水）、**织声 Weave**（针脚织物书写）、**走马影 Shadowplay**（皮影灯戏舞台）、**折行 Linebreak**（长句折纸排印）、**回声地图 Echo Map**（重唱地标地图）、**雾窗 Mist**（雨夜雾窗文字）、**箱庭 Hakoniwa**（微缩场景歌词舞台）、**方庭 Voxelium**（体素空间与电影字幕）
  - **已退役 / 移除模式**：长卷 Scroll（2026-10-05 删除）、霓虹 Neon（2026-10-11 退役）、黑胶 Vinyl（v3.0 移除，原规范存档于 `docs/歌词模式视觉规范.md`）
- 手机遥控器（`--lan` 模式下手机浏览器访问 `/remote.html`，经 `/api/remote/*` 总线远程控制播放）
- 听歌识曲（Node sidecar 调用 Shazam 指纹识别；Shazam 失败时回退到 Vosk 语音转写 + 歌词反查）
- 本地音乐管理（上传、结构化落盘、Enhanced LRC 逐字歌词生成）
- AI 情绪分析（Gemini 或 OpenAI 兼容接口，分析歌词情绪 → 生成主题色 / 驱动视觉模式情绪配色与构图）
- 桌面歌词悬浮窗（透明、可自由拖动、可锁定穿透、`BroadcastChannel` + 同源存储同步与逐字本地插值）
- 收藏 / 歌单 / 歌单导入（网易云、QQ、酷狗） / 智能歌单 / 歌手主页 / 声音手账与听歌统计 / 跟随模式的歌词海报 / MV 背景与 Anime4K 超分
- 10 段音频均衡器（AutoEQ PEQ 导入 / 分享码）、空间音频（HRTF）/ 虚拟声场、**歌曲音量平衡**（`appSettings.audio.loudnessNorm` + `loudnessStrength`）、对数音量曲线（`DB_MIN = -30`）、WASAPI 独占输出（桌面版 `aria-audio`）、Automix 智能过渡、倍速（变速不变调）、下载与无缝淡入淡出
- **应用内更新与按需组件**：`/api/update/*` 支持国内镜像断点续传下载安装包与**应用内更新日志弹窗**（`.aria-changelog-dialog`）；`/api/addons/*` 管理按需扩展与 AI 模型包；`/api/mods/*` 提供零服务器模组市场

**部署形态**：Web 前端（ES Module 分片架构）+ Python 本地后端（`server.py` + `backend/` 纯标准库包）+ 按需拉起的 Node 识曲（`18089`）/ AI 音频（`18090`）sidecar + Tauri v2 桌面壳（动态端口选择、内置 `aria-audio` 原生引擎、`opener:default` 外链放行）。

---

## 2. 技术栈

| 层 | 技术 | 说明 |
|---|---|---|
| 桌面壳 | Tauri v2（Rust + WebView2） | `src-tauri/`（含 `server_port.rs` 动态端口、`native_audio.rs`、`aria-audio` crate；`app-local` / `server-remote` 放行 `opener:default`） |
| 前端 | 原生 HTML / CSS / JS（ES Module） | `web/`，无前端框架，107 个 `app/*.js` 分片 + 58 个 `styles/*.css` |
| 歌词分词 | segmentit（中文）、kuromoji.js（日文） | 延迟按需加载（启动期零词典下载） |
| 后端主服务 | Python 3 纯标准库 `http.server` | `server.py` + `backend/{audio,http,resolver,updater}/`，默认 `127.0.0.1:8001`（冲突顺延） |
| 识曲服务 | Node.js `http` + shazamio-core + ffmpeg | `scripts/shazam-server.mjs`，端口 `18089`（按需启动） |
| AI 音频服务 | Python/GPU 工作进程 | `scripts/ai_audio_worker.py`，端口 `18090`（按需启动，分轨/对齐） |
| AI 分析 | Gemini API / OpenAI 兼容接口 | `web/src/services/aiClient.js`（浏览器页面须走 `localhost` 以匹配 Origin 白名单） |
| 数据持久化 | localStorage / IndexedDB / 服务端文件缓存 | 配置、收藏、歌单、AI 缓存、字体、音频缓存、模组状态 |
| 语音转写 | Vosk（本地模型，系统 Python） | `models/vosk-model-small-cn-0.22/`（可选） |

---

## 3. 目录结构总览

```
歌词播放器/
├── server.py                    # ★ 后端主入口（纯标准库；默认 127.0.0.1:8001 冲突顺延；SERVER_VERSION 为全仓版本号唯一来源）
├── backend/                     # ★ 纯标准库拆分包：audio/{meta,range}.py · http/{static_files,validation}.py · resolver/{migu,qq_qrc_client,rankings}.py · updater/{helpers,release}.py
├── qq_resolver.py / qq_qrc.py   # QQ 音乐多源解析池 & QRC 逐字解密
├── agg_resolver.py              # 聚合跨源兜底（gdstudio：酷我→网易） + 酷我独立源
├── local_music_server.py        # 本地音乐扫描 / 音频缓存 / 用户配置 / 字体 / 识曲缓存
├── selfhost_service.py          # 自建服务三平台副进程托管（酷狗/QQ/网易云，3100/3200/3201 端口，NODE_OPTIONS 注入 vendor-loopback-guard 收口只绑回环）
├── extra_sources.py             # 全 11 平台扩展音源注册表（按需副进程/直连；含默认关闭的 qishui :3203）
├── mods_manager.py              # 零服务器模组市场与本地模组管理器（/api/mods/*）
├── addons_manager.py            # 按需扩展与 AI 模型包管理器（/api/addons/*）
├── remote_bus.py / room_bus.py  # 手机遥控器总线（/api/remote/*） & 一起听房间总线（/api/room/*）
├── port_utils.py                # 动态端口探测与顺延工具（与 src-tauri/src/server_port.rs 对齐）
├── scripts/
│   ├── shazam-server.mjs        # ★ Node 识曲 sidecar（18089：/health /proxy /recognize）
│   ├── sidecar-bindings.js      # 端口等约定
│   ├── sync_version.py          # 版本号同步（server.py → package.json/tauri.conf.json/Cargo.toml，--check 供 CI 门禁）
│   ├── vendor-loopback-guard.cjs# vendor 副进程回环绑定收口（禁止 patches/*.patch 路线）
│   ├── setup-vendors.bat        # 拉取三个音源 vendor 到 _eval/
│   ├── audits/                  # CI 棘轮门禁（motion/i18n/test-registry/resolve-instrumentation/module-reachability）
│   └── eslint-rules/            # 自定义 ESLint 规则（aria/no-unescaped-html）
├── tests/                       # JS 单测(node --test) + Python unittest + Playwright E2E
├── .github/workflows/ci.yml     # CI：lint + pv-regression（单测/棘轮门禁/E2E）
├── sidecar/
│   ├── run-node.cmd             # Tauri 侧车 Node 启动包装（Tauri v1 遗留）
│   └── run-python.cmd           # Tauri 侧车 Python 启动包装
├── docs/
│   ├── PV-技术方案.md           # PV 模式设计文档
│   └── 流光隧道-记忆导出.md      # 流光隧道模式设计沉淀
├── kugou_api doc/doc.md         # 酷狗 API 接口参考
├── src-tauri/                   # ★ Tauri v2 桌面壳
│   ├── src/main.rs / lib.rs     # sidecar 拉启 + 桌面歌词窗口控制命令
│   ├── tauri.conf.json          # 应用配置（frontendDist=dist-stub 占位，窗口定义）
│   ├── build.rs / build-dev.bat # 构建
│   └── capabilities/default.json
├── web/                         # ★ 前端
│   ├── index.html               # 主界面（仅引一个 module：src/app/index.js）
│   ├── lyrics.html              # 桌面歌词子窗口页面（内嵌脚本 + rAF 本地插值）
│   ├── remote.html              # 手机遥控器页面（--lan 模式下供手机访问）
│   ├── version.json / build_info.json  # 构建版本信息（运行时生成，不入库）
│   └── src/
│       ├── app/                 # 107 个分片与扩展模块（000~999、selfhost-*）+ index.js 加载器
│       ├── core/                # 音频/歌词/主题/预览/AI/均衡器/automix/modRuntime/workspaceRouter/PV/隧道/视觉引擎
│       ├── core/pvEngine/       # ★ PV 模式（PVEngine + PVLyricLayout + PVCamera + WordSegmenter 等）
│       ├── core/pvEngine_backup/# PV 引擎旧版备份（已不再使用，勿删，可对照回滚）
│       ├── core/tunnelEngine/   # ★ 流光隧道/格律（TunnelEngine 主时间线 + Director + Camera + DepthStack + Animations + AILyricSegmenter + mondrianTemplates）
│       ├── core/visualizers/    # 视觉器矩阵：VisualizerBase + VisualizerManager + dimension/ + sonnet/(诗镜) + tempera/(版画) + astrolabe/(画册) + prism/(棱镜) + vitrail/(琉璃龛) + focalcut/(镜幕) + jizura/(字面) + shadowplay/(走马影) + voxelium/(方庭) + hakoniwa/(箱庭) + mistData/(雾窗) + weave*(织声) + linebreak*(折行) + Letterpress
│       ├── ui/                  # 声明式设置与浮层原语（settingsRenderer / settingsPrimitives / overlay / modeTransition / sharedTransition）
│       ├── vendor/              # 前端三方库：three / jizura/engine/ / segmentit / kuromoji
│       ├── services/            # API、AI、歌手主页、MV/超分、本地音乐、收藏/歌单/字体、歌词匹配等
│       ├── parsers/             # LRC/YRC/罗马音/KRC/增强LRC/多源合并
│       ├── infrastructure/      # dom / eventBus / state（状态单一来源）/ globalBridge（globalThis 桥接过渡层）
│       ├── config/              # constants / defaults / performance / settingsNav(3×9) / settingsSchema / appearanceSchema(4×23) / themePalette
│       ├── utils/               # colorUtils / formatters / colorMix / fontStacks / motion / volumeCurve / recencyWeight / numberStepper / lyrics/
│       ├── font/                # 内置自定义字体文件（.ttf / .woff2）
│       ├── img/                 # 内置占位封面、音源图标与模式预览图
│       └── styles/              # 58 个 CSS 样式表（含 tokens / motion / aria4-shell / appearance / vitrail / prism / astrolabe / focalcut / hakoniwa / voxelium / shadowplay / mist / weave / linebreak / echomap 等）
├── cache/                       # 运行时生成：audio/*.mp3(.tmp/.meta/.ok)、recognize/
├── local_music/                 # 本地结构化音乐库（每曲一个文件夹）
├── scripts/                     # 打包前准备与 CI 门禁：setup-vendors / shazam-server / vendor-loopback-guard / port-jizura / sync_version / audits/*
├── tests/                       # Node 单测(tests/js/)、Python 单测(tests/python/)、Playwright E2E(tests/test_*.py)
├── StartAria.bat / StopAria.bat / restart-aria.bat / build_portable.bat   # 启动/停止/重启/绿色版打包脚本
```

---

## 4. 整体架构

```
┌────────────────────────────────────────────────────────────────┐
│                        Tauri 桌面壳 (Rust)                       │
│  src-tauri/lib.rs                                              │
│  · 启动时 spawn sidecar: python server.py(8001) + node         │
│    shazam-server.mjs(18089)                                    │
│  · 桌面歌词窗口控制命令: show/move/pos/click_through/drag/resize│
└───────────────┬──────────────────────────────────┬─────────────┘
                │ 前端由 server.exe 提供（exe 不内嵌） │ WebView / 浏览器
┌───────────────▼──────────────────────────────────▼─────────────┐
│  Web 前端 (web/)                                               │
│  index.html → src/app/index.js → 顺序 import 107 个文件        │
│  ✦ app/ 分片 000-339+999 & selfhost-*: 业务编排与工作区交互     │
│  ✦ config/ + ui/: 声明式 3×9 设置、一级「视觉工坊」(4 家族×23 模式)│
│  ✦ core/: lyricEngine / themeEngine / previewEngine / automix   │
│          / modRuntime / workspaceRouter / pvEngine / visualizers│
│  ✦ services/ & parsers/: musicApi / aiClient / artistApi / 解析 │
│  lyrics.html（desktop_lyrics 窗口，BroadcastChannel +           │
│  localStorage 同源同步，rAF 本地逐字插值渲染）                  │
└───────────────┬──────────────────────────────────┬─────────────┘
                │ fetch(同源或跨域走 /proxy)          │
┌───────────────▼──────────────────────────────────▼─────────────┐
│  Python 后端 server.py :8001                                  │
│  /api/audio/stream (206, .tmp 无缝续流)  /api/audio/check      │
│  /api/qq/resolve  /api/agg/resolve  /api/kuwo/*  /api/migu/*   │
│  /api/local-music/*  /api/font/list  /api/config/load          │
│  /api/rank/*  /api/selfhost/*  /api/remote/*(手机遥控器)        │
│  /api/recognize/cache  /proxy?url=  静态文件(web/)             │
│  ├── qq_resolver  ── TierA~D 多源竞速解析+校验                  │
│  ├── agg_resolver ── gdstudio 酷我/网易 跨源兜底                │
│  └── local_music_server ── 本地曲库/缓存/配置                  │
└───────────────┬────────────────────────────────────────────────┘
                │ 外网
      QQ系CDN / 网易云 / 酷我 / 咪咕 / gdstudio / vkeys / ygking / byfuns
      (Node 18089) → amp.shazam.com 识曲 / OpenAI 兼容 AI 代理
```

**运行路径**：
1. Tauri 启动 → Rust `lib.rs` 直接 `spawn` `python server.py` 与 `node scripts/shazam-server.mjs`（不依赖 `cmd &&`）。
2. WebView 加载 `web/index.html`。
3. 主界面为单 `module script`（`src/app/index.js`），按编号顺序 import `web/src/app/` 下的全部分片模块（当前共 **107** 个文件），配合 `core/`、`config/`、`ui/`、`services/`、`parsers/`、`infrastructure/`、`utils/` 组成 **571** 个模块图（2026-12-26 实测：可达 556 / 不可达 15）。
4. 前端所有跨域请求（搜索/取链/歌词/CDN 封面）优先走同源 `server.py` 的 `/proxy` 与各 `/api/*`，避免跨域。

---

## 5. 后端服务

### 5.1 server.py — 主 HTTP 服务器

单文件、纯标准库、约 2000 行。`LyricServerHandler`（继承 `SimpleHTTPRequestHandler`）在 `do_GET` 中按路径前缀路由。启动时自动写 `version.json` / `build_info.json`（构建时间戳取 server.py 自身 mtime），端口占用时自动 `taskkill` 自愈（3 次重试）。版本号取模块级常量 `SERVER_VERSION`（全仓唯一来源，`scripts/sync_version.py` 负责同步到 package.json / tauri.conf.json / Cargo.toml，CI 有 `--check` 门禁）。

**API 端点表**：

| 端点 | 处理函数 | 用途 |
|---|---|---|
| `/proxy?url=<URL>` | `_handle_proxy` | 通用 CORS 代理，转发外部资源并附加 CORS 头 |
| `/api/version`、`/version.json`、`/build_info.json` | `_handle_version_api` | 构建版本信息 |
| `/api/local-music/list` | → `local_music_server.list_local_songs` | 本地音乐列表 |
| `/api/font/list` | → `local_music_server.list_local_fonts` | 本机字体列表 |
| `/api/config/load` | → `local_music_server.load_user_config` | 用户全量配置（localStorage 侧另有全量保存） |
| `/api/recognize/cache` | → `local_music_server.load_recognize_cache` | 识曲 ISRC 本地化缓存 |
| `/api/audio/stream?url=&songId=&nc=` | `_handle_audio_stream` | 在线音频流式代理（边下边转、.tmp 缓存、无缝续流） |
| `/api/audio/check?url=` | `_handle_audio_check` | 轻量探测播放性（Range 读 2KB 即断） |
| `/api/migu/search?keyword=` | `_handle_migu` | 咪咕搜索（官方 H5 接口 + 加密解密） |
| `/api/migu/url?contentId=&copyrightId=` | `_handle_migu` | 咪咕取链（HQ/SQ/ZQ24/PQ 降级 + 免登录兜底 + 探测） |
| `/api/qq/resolve?mid=&dur=&q=&skip_cache=&stats=` | `_handle_qq_resolve` | QQ 解析池取链（详见 qq_resolver） |
| `/api/agg/resolve?title=&artist=&stats=` | `_handle_agg_resolve` | 聚合跨源兜底取链 |
| `/api/kuwo/search?word=` `/api/kuwo/url?id=&q=` `/api/kuwo/pic?id=` `/api/kuwo/lyric?id=` | `_handle_kuwo` | 酷我独立源（gdstudio 通道） |
| `/api/rank/{qq,kugou,ncm}` | `_handle_rank` | 三大平台榜单（详见 §17.1） |
| `/api/selfhost/*` | `_handle_selfhost` | 自建服务托管与代理（详见 §20） |
| `/api/remote/*` | → `remote_bus` | 手机遥控器总线（状态推送 + 控制指令，需 `--lan`） |

**关键函数**：

- `_probe_audio_url(url)` — Range 读首 2KB，验证 2xx + 非 HTML 响应；用于取链结果前置过滤。
- `_sanitize_audio_ctype(url, upstream_ctype)` / `_audio_ctype_from_url` — 按合法 audio 头 → URL 扩展名 → `audio/mpeg` 兜底净化 Content-Type；避免 QQ 系 CDN 返回 `application/x-www-form-urlencoded` 之类错误 MIME 导致浏览器不解码（**停滞元凶之一**）。
- `_read_meta_total/_read_meta_url/_read_meta_ctype/_write_meta_audio` — `.meta` 文件读写：记录真实总长（Content-Range 分母）、上游 URL、真实 Content-Type。
- `_launch_bg_audio_download` — 完整缓存构建线程：边下边写 `.tmp`，完整后再 `os.replace` 为正式缓存并写 `.ok` 哨兵。
- `_try_seamless_tmp_stream` — **无缝续流**：把本地 `.tmp` 残片 + 上游续流拼成**同一个 206 响应**（先发响应头与残片保秒开，后台线程预连接上游 `bytes=<tmp_size>`，残片发完即可接力），消除"从头播放 1~4 秒断档"。
- `_serve_file_with_range(path, total_override, content_type)` — 206 Range 服务；`total_override` 用 `.meta` 真实总长做 Content-Range 分母（浏览器才能做时间→字节映射）；代码类文件（js/css/html/json/svg/mjs）强制 `Cache-Control: no-cache`。

**音频流缓存状态机（`_handle_audio_stream` 核心策略）**：

```
请求 /api/audio/stream?url=&songId=
  │
  ├─ ① nc=1（播放失败重试）→ 绕过全部缓存直接回源
  ├─ ② 完整缓存(.mp3 + .ok 哨兵字节数一致 + .meta 有 ctype) → 直读本地 206 秒开
  ├─ ③ 旧 .tmp 无 ctype 记录 → 删残片强制重建（防异源拼接）
  ├─ ④ 从头播放(start=0) + 陈旧残片(>10s) → 清残片，走 writer 纯净回源
  └─ ⑤ 通用：单线程 Writer 认领（_AUDIO_CACHE_WRITERS 互斥），其余请求只代理
```

- **Writer 认领互斥**：同一 `song_id` 仅一个从头请求负责写 `.tmp`（`_AUDIO_WRITERS_LOCK`），杜绝"截断半成品 + 交错写入 + 晋升损坏缓存"竞态（Windows 文件锁问题根源）。
- 上游断连后 writer 认领权移交后台续传线程，保证 `.tmp` 不中断。

### 5.2 qq_resolver.py — QQ 音乐多源解析池

供 `/api/qq/resolve` 使用，纯标准库。核心是 `resolve(mid, dur, quality, skip_cache)`。

**返回链（实测排序，均带 8s 竞速超时）**：

| 层级 | 源 | 说明 |
|---|---|---|
| Tier A 竞速（先到先得） | vkeys 新接口 q14 母带 / ygking(master) / nki(sq) | 三源并行 `_race()` |
| Tier A2 竞速降档 | vkeys q10 无损 / ygking(flac) | |
| Tier B 顺序降级 | tang(sq) → xcvts(HQ/SQ) → moeyao(meting) | |
| Tier C 节流备胎（防 429） | xianyuw(hires) → hk0cc(sq) | |
| Tier D 官方兜底 | GetVkey F000(flac) → M800(320) → M500(128) | 直接带 GUID 的官方接口 |

**防伪校验 `validate_url(url, expect_dur)`**：Range 抓首 128KB + 魔数嗅探（`fLaC`/`ID3`/`OggS`/`ftypM4A`/裸 MP3 帧）；FLAC 解析 STREAMINFO 时长、MP3 按字节数×8/码率估算时长，与官方时长比对（容差 ±5s 或 5%）。目的：拦截 API 返回的 30~60s **试听片段**伪装完整曲。

**健康度**：连续失败 ≥3 进入 120s 冷却；死链阈值 5。**缓存**：LRU 256 条，TTL 15 分钟，5 分钟内直接返回不做预检。

### 5.3 agg_resolver.py — 聚合跨源兜底 / 酷我独立源

- `resolve_same_song(title, artist)` — gdstudio `api.php` 多源（kuwo → netease）搜索 + 名称相似度排序（完全相等 > 括号前缀 > 包含）+ 取链 + 复用 qq_resolver 的校验；10 分钟 LRU 缓存、源健康度记录。
- 同时提供酷我独立接口给 `/api/kuwo/*`：`search_kuwo(word, num, page)`、`resolve_kuwo_song(sid, quality)`（br 999/400/320 降级）、`kuwo_pic(sid)`、`kuwo_lyric(sid)`。
- 仅当 QQ 主链 + 酷狗 + 咪咕全失败后才被前端触发（低延迟旁路）。

### 5.4 local_music_server.py — 本地音乐 / 缓存 / 配置

- 目录约定：`local_music/<歌手> - <歌名>/` 下含 `song.mp3`、`cover.jpg`、`lyrics.lrc`、`lyrics.elrc`（增强逐字）、`metadata.json`。
- `list_local_songs()` 扫描整库；`list_local_fonts()` 返回系统字体。
- `sanitize_filename()` 清洗非法字符；`get_or_cache_audio_file()` 预缓存音频到 `cache/audio/`。
- `load_user_config/load_recognize_cache`：用户配置与识曲 ISRC 缓存。
- `cleanup_audio_cache(keep_id)`：整曲写完后清理其它累积缓存。

### 5.5 scripts/shazam-server.mjs — 识曲 Node sidecar

端口 `127.0.0.1:18089`。路由：

- `GET /health` — `{ ok, service, port, up: {shazamioCore, ffmpeg} }`
- `GET /proxy?url=` — 通用 CORS 代理（musicApi 的 `proxyFetch` 备选）
- `POST /recognize` — body `{ audioBase64, filename }` → **Shazam 声学指纹识曲**

识别流程 `recognizeFile`：用 ffmpeg（`@ffmpeg-installer/ffmpeg`）截取 `[0,20,45,75,100]` 秒多点 16kHz 单声道 10s WAV 片段 → `shazamio-core` 计算指纹 → 多 offset 提交 Apple Shazam 官方识别服务器（`amp.shazam.com/discovery/v5`），任一命中即返回 `track` 信息。前端 Shazam 全部 misses 时回退 Vosk 语音转写 + 歌词反查（见 8.3）。

### 5.6 遗留入口（已删除）

- `app.py`（pywebview 壳）、`main.js`（Electron 壳）与根目录 `index.html` 单文件版已随旧壳清理一并移除（见 git 历史）。桌面壳唯一入口为 Tauri v2（`src-tauri/`）。

---

## 6. 前端架构

### 6.1 入口与分片加载机制

- `web/index.html` 仅引入一个 ES Module：`<script type="module" src="./src/app/index.js">`（中文/日文分词库 `segmentit` / `kuromoji` 由 `index.html` 的按需加载器 `window.__ensureSegLibs()` 在闲时或实际分词时异步注入，不阻塞首屏；参见 `AGENTS.md` 约束 13）。
- `web/src/app/index.js` 按**求值顺序** `import` `web/src/app/` 下的 **107** 个模块文件（`000-tooltip.js` ~ `339-unified-search.js` → `selfhost-*` → `999-global-audit.js`）。分片间通过 ES module 显式 `import` 共享函数（如 `245-playlist-manager.js` import 20/120/135；`95-track-loading.js` import 20/30/40/65/70/85/120/135/155/180 等），并共用 `globalThis` 上的全局状态（由 `infrastructure/state.js` 单一来源 + `globalBridge.js` 访问器桥接收口中，见 §22）。
- **防缓存**：分片 import 语句不再带 `?v=`；统一依赖服务端对 js/css/html/json/svg/mjs 强制 `Cache-Control: no-cache`（见 5.1 `_serve_file_with_range`），个别资源仍保留手动版本串（如 `pv-tunnel.css?v=tunnel_fix_2`、`/icons/icon.png?v=aria1`）。
- 每个分片头部注明"由 `split_app.js` 从原 `web/src/app.js` 拆分，来源区间 X-Y 行"。
- `web/src/app.js` 原保留作为拆分参照源，已于 2026-09 删除（分片拆分完成、无代码引用）；头部注释中的历史行号仅供溯源。

### 6.2 分片清单（web/src/app/）

| 分片 | 职责 | 关键函数/导出 |
|---|---|---|
| `000-tooltip.js` | 全局统一 tooltip：无论 `data-tooltip` 还是原生 `title`，悬停统一渲染为黑色圆角气泡（挂在 `<body>`，`position:fixed`，不随父级旋转/缩放动画），并自动迁移 `title`→`data-tooltip` 消除系统白色原生提示 | 自执行 IIFE，全局注入 `#aria-tip` 样式与元素 |
| `10-config-state.js` | 全局状态与配置初始化：词云状态、歌词偏移、代际计数器、下一曲预加载、播放方式、倍速/下载、EQ、在线搜索、预设合集、`tunnelEngineInstance` | `PERFORMANCE_PROFILES`、`langFamilyName()`、`initDomCache()` |
| `20-lyrics-render.js` | 基础歌词渲染：创建/维护 `audio` 元素、DOM 引用、歌词行渲染 | `audio`、`renderLyrics` |
| `30-dom-refs.js` | DOM 引用集中缓存，避免各分片重复 querySelector | `playBtn`、`progressEl`… |
| `40-playback-state.js` | 播放状态数据（播放/暂停/当前行/子行时间） | `updateLineTimes()`、`getLyricOffset()` |
| `55-wc-tuning.js` | 词云模式参数驱动（滑块 → 词云布局） | — |
| `56-playback-misc.js` | 播放杂项：时长获取、飞入模式翻译/罗马音区更新 | `getDuration()`、`updateFlyinTranslation()` |
| `57-wordcloud-camera.js` | 词云相机：焦点字选择、缩放/平移非线性补间、双向移动、上下采样 | `updateWordcloudCamera()` |
| `60-mobile-dual-page.js` | 触控双页（控件页 ↔ 歌词页）左右滑动 | — |
| `65-playback-position.js` | 播放位置：进度条/时间更新、`play/pause` 统一入口 | `waitForAudioReady()`、`togglePlayPause()`、`PLAY_ICON_PATH` |
| `70-audio-engine.js` | 音频引擎：事件驱动 + 停滞自愈（8s 无进度→回退 2s 续播、3 连败整曲重试）、缓冲状态同步 | `handleAudioPlayError()`、`attemptStallRecovery()` |
| `75-play-mode.js` | 播放方式（顺序/循环/随机）图标与切换 | `updatePlayModeIcon()` |
| `80-context-menu.js` | 右键菜单与确认弹窗 | `showCtxMenu/ctxConfirmOk…` |
| `85-rate-download.js` | 倍速/变速不变调/下载 | `applyPlaybackRate()`、`applyPreservesPitch()`、`downloadCurrentSong()` |
| `90-eq.js` | Web Audio 10 段均衡器 + 上一曲/下一曲按钮 + 菜单挂接 | `initEqAudioGraph/cleanupEqAudioGraph()` |
| `95-track-loading.js` | 队列切歌：加载本地/在线曲目、代际控制 | `loadTrack()`/`loadPlaylistTrack()` |
| `100-cover-background.js` | 封面加载（Image 对象校验）、双层模糊背景、颜色遮罩、歌词行点击跳转（currentTime 钳制 ≥0） | — |
| `110-keyboard-nav.js` | 全键盘 Tab 导航 + 滑块 aria 同步 | — |
| `120-search-results.js` | 搜索结果交互、收藏按钮状态、音源按钮同步 | `makeSongKey/updateFavoriteBtn/closeSearch` |
| `125-favorites.js` | 收藏列表渲染/播放/管理 | — |
| `130-playlists.js` | 歌单系统：创建/删除/重命名/拖拽排序/右键/渲染/整单播放/本地曲播放 | `getPlaylists/savePlaylists`、FLIP 排序 |
| `135-crossfade.js` | 切歌音量处理（标准化+淡入）、播放失败自动重试（强制重取 URL + 指数退避 + 备用源）、AI 分析错峰触发 | `applyVolumeOnSongChange()`、`loadPlaylistTrack()` |
| `140-playlist-ui-events.js` | 歌单 UI 事件：返回/新建/保存队列/URL 导入/来源判断/短链解析 | — |
| `145-playlist-import.js` | 歌单导入：网易云（apicx 分页 + unmeta 兜底）、QQ（分页）、短链 | `importExternalPlaylist()` |
| `150-search-engine.js` | 搜索核心：按音源缓存分页数据、回车/按钮/结果点击/播放全部 | `searchSongs()` |
| `155-random-toast-match.js` | 随机歌曲 API（限流 2s/4 次）、匹配度计算 | `fetchAndPlayRandomSong()`、`calculateSongMatchScore()` |
| `157-search-history.js` | 搜索历史（按音源分开存储、去重置顶） | — |
| `160-text-normalize.js` | 听歌识曲：ISRC 缓存/本地化命名、文字脚本检测 | `detectScript/getIsrcCache/localizeRecognizedName` |
| `165-audio-recognize.js` | 识曲 UI + 录音/上传 + Shazam 对接；失败 → Vosk 转写 + 歌词反查 | — |
| `170-lyric-sources.js` | 多源歌词：真实探测（并发）+ 匹配度 + 来源徽章/弹窗/极速切换 | `switchLyricSource()`、`lyricSourceProbeCache` |
| `175-track-index-online.js` | 在线歌曲加载链路：QQ 主链（解析池 + ygking 并行竞速 → vkeys）→ 网易（byfuns 降级 → 外链）→ 关联源接管；预加载 | `loadOnlineSong()`、`initPlayer()`、`pickInitialTrackSelection()` |
| `180-boot-config.js` | 启动引导：预加载默认曲、配置装载、设置面板初始化 | `preloadDefaultSong()`、`getStreamCachedAudioUrl()` |
| `190-settings-fontsize.js` | 全局设置应用（`applyAllSettings`）与字号 | `applyAllSettings()` |
| `200-settings-panel.js` | 设置面板（外观/视图/均衡器等）事件绑定 | `initSettingsPanel()`、`refreshSettingsUI()` |
| `210-color-multilang.js` | 颜色与多语言字体统一 | — |
| `215-multilang-fonts.js` | 自定义字体（FontFace + unicode-range 分语言族），IndexedDB 加载 | `initCustomFonts()` |
| `220-shortcuts-viewmode.js` | 快捷键 + 视图模式切换、设置提示、流光隧道 AI 分析确认框（token 提醒/三模式/缓存记忆） | `showSettingsHint()`、`ensureTunnelAnalysis()` |
| `230-touch-gestures.js` | 触控适配：双页滑动、滑杆拖拽、目标尺寸/热区外扩 | — |
| `240-titlebar.js` | 自定义标题栏（透明背景、SVG 三键、随背景变色） | — |
| `245-playlist-manager.js` | 右下角「当前播放队列」快捷管理面板：列表样式与搜索页一致（封面/歌名/歌手/收藏）、点击切歌、丝滑拖拽排序（其余歌曲 FLIP 动画让位）、清空队列；import 20/120/135 | `render()`、FLIP 拖拽排序 |
| `250-desktop-lyrics.js` | 桌面歌词主窗口侧：开关状态 + 每 120ms 推送当前行/进度/逐字词/翻译/主题色到 localStorage('aria_dtk_state')，调 Tauri 命令 | `invoke('desktop_lyrics_show/click_through')` |
| `258-rankings.js` | 手写分片：音乐榜单页（QQ/酷狗/网易三大 Tab，右上角按钮、三源数据走服务端 /api/rank/*）、最近播放历史(localStorage，歌单列表入口)、播放统计(常听歌曲/歌手/近7日)、EQ 分享码(复制/导入，AriaEQ1.+base64) | `openRankings()`、`openRecent()`、`openStats()`、`recordRecentPlay()`、`ensureKugouFull()`、`copyEqShareCode()` |
| `259-selfhost-favorites.js` | 自建平台收藏：localStorage 缓存（5min）、播放全部/加入队列/收藏按钮 | — |
| `275-play-source.js` | 取链透明化 UI：展示多梯队取链过程与结果来源 | 配合 `services/playSource.js` |
| `288-lyric-search.js` | 歌词内搜索面板 | — |
| `292-toolbar.js` / `core/toolbarLayout.js` | 工具栏自定义（布局/显隐） | — |
| `293-word-upgrade.js` | 行级歌词升级：普通行歌词后台升级为真逐字 | — |
| `296-audio-output.js` | 「输出设备」下拉：WebView2 走 `setSinkId`，原生独占接管时整条链改道引擎（列表/写入目标都换，见 `Aria.__nativeOutputBackend`） | `refreshAudioOutput()`、`applyAudioSink()` |
| `298-native-output.js` | WASAPI 独占输出开关：端到端体检 → 顶替活跃 deck → Automix/变速显式让位；关掉时还原 HTML 播放并交还设备 | `enableExclusive/disableExclusive`、`listNativeDevices` |
| `201-settings-ai.js` | AI 设置面板（全项目最大单文件，~2400 行）：Key/反代/隐私确认/状态面板，全量 i18n | — |
| `999-global-audit.js` | 全局审计收尾分片（globalThis 键登记核查） | — |

> 上表为核心分片节选（全量 **107** 个模块按加载顺序见 `app/index.js`）。Aria 4.0 阶段新增分片按职责命名（如 `315-workspace-hub`、`320-roaming-mode`、`325-hot-playlists`、`326-sources-manager`、`327-mod-marketplace`、`328-mv-exporter`、`329-lyric-notes`、`330-listen-together`、`331-addons-manager`、`335-stage-control-panel`、`336-visual-studio`、`337-home-workspace`、`338-local-library`、`339-unified-search`）；早期分片间存在 `135↔130↔120↔150` 循环依赖环（靠 `typeof` 探测 + `Aria.*` 惰性调用装配，重构路线见 `docs/模块化重构方案.md`）。

> 注意：`250-desktop-lyrics.js` 是桌面歌词**主界面侧**的控制器；歌词渲染本体在 `lyrics.html`。

### 6.3 核心引擎（web/src/core/）

| 模块 | 职责 | 关键类/函数 |
|---|---|---|
| `audioPlayer.js` | 音频播放核心（Audio 元素封装） | `getDuration()`、`togglePlayPause()`、`handleAudioPlayError()`、`waitForAudioReady()`、`updatePlaybackPosition()`、`initAudioEvents()` |
| `lyricEngine.js` | 歌词渲染引擎：LRC/YRC、逐字高亮、虚拟滚动、DOM 缓存 | `renderLyrics()`、`cacheLyricElements()` |
| `themeEngine.js` | 主题/字体：字号、模糊、高亮色、背景、主题色、封面主色提取 | `applyLyricFontSize()`、`applyHighlightColor()`、`extractMainColor()` |
| `previewEngine.js` | 设置面板外观预览（PV + 可视化 + YRC 硬编码数据） | `PreviewEngine`、`resolveFontFamily()` |
| `aiAnalyzer.js` | AI 情绪分析入口（→ 主题 JSON） | `getLyricsTextForAI()`、`buildAIRequest()`、`extractAIStreamChunk()` |
| `chorusDetector.js` | 纯 JS 高潮检测（降采样/FFT/band 聚合/重复检测，可走 Worker） | `_fft()`、`_cosineSim()` |
| `stallDetector.js` | 播放停滞检测（轮询 currentTime + stalled/waiting/playing） | `startStallCheck/stopStallCheck/setBuffering` |
| `equalizer.js` | 10 段 Web Audio EQ 图；**空间音频（HRTF 卷积）+ 虚拟声场（M/S + Haas）**支路也在这里（EQ 后 / compressor 前） | `initEqAudioGraph/cleanupEqAudioGraph`、`applySpatialAudio/applyVirtualStage` |
| `spatialTuning.js` | **自动生成**（`scripts/build_spatial_tuning.mjs`）：档位→参数表 + HRTF 冲激响应 + 两侧同算法的 `resampleLinear` | `SPATIAL_TUNING/STAGE_TUNING/SPATIAL_IRS`、`spatialTuningFor/stageTuningFor/irFor` |
| `fadeController.js` | rAF 平滑音量淡入淡出 | `fadeOutVolume/fadeInVolume/cancelAllFades` |
| `nativeBridge.js` | 原生引擎 IPC 收口：**每次调用重新解析** `window.__TAURI__.core.invoke`（注入可能晚于模块求值）+ 超时 + 可用性探测（区分「没外壳」与「命令被 ACL 拦」） | `probe()`、`call()`、`CMD` |
| `nativeDeck.js` | 把原生引擎伪装成 `<audio>` 元素（鸭子类型）：20Hz 快照 + 墙钟线性插值时钟、合成 play/pause/ended/loadedmetadata/canplay/error 事件、音量推送合并、EQ 变化检测下发 | `createNativeDeck()`、`isNativeDeck()` |
| `dualDeck.js` | 双 deck 管理（Automix）+ **`replaceActiveDeck()`**：把活跃 deck 换成原生替身或换回 HTML，常驻监听成对搬运 | `initDualDeck`、`swapRoles`、`replaceActiveDeck` |
| `shortcutManager.js` | 键盘快捷键统一管理 | `initShortcutManager()` |
| `visualizers/VisualizerBase.js` | 可视化渲染器基类：标准化生命周期（`init/setLyrics/update/start/stop/destroy`）+ 通用工具（建容器、resize、rAF 管理）；子类实现 `getModeId()/onInit()` | `VisualizerBase`（`init/update/resize`） |
| `visualizers/VisualizerManager.js` | 可视化模式调度（flyin / dimension / letterpress / wordcloud / jizura / astrolabe / prism / vitrail / focalcut 等注册切换） | `switchMode/setLyrics/update/applySettings` |
| `visualizers/DimensionVisualizer.js` | 浮空模式（Dimension）：**逐字符**染色（非整词）、染色平滑渐变（0.18s 进主题色、唱过停留 0.15s 后 0.45s 变白）、零发光、独立实体空格（`.dim-space`）、摄像机实时平滑追踪唱到字符中心；组合下方四个 dimension/ 子模块 | `onInit/start/stop` |
| `visualizers/dimension/DimensionAudio.js` | 浮空模式 - 非侵入式安全频谱/节奏分析器（不劫持媒体节点），输出 bass/mid/treble/overall/peakEnergy | `connect()`、`update()` |
| `visualizers/dimension/DimensionBackground.js` | 浮空模式 - 3D 空间纵深背景（渐变舞台/纵深网格等） | — |
| `visualizers/dimension/DimensionCamera.js` | 浮空模式 - 3D 位置(XYZ) + 欧拉角(Pitch/Yaw/Roll) 平滑阻尼摄像机，支持冲击震屏 | `setTarget()`、`addImpulse()`、`update()` |
| `visualizers/dimension/DimensionShapes.js` | 浮空模式 - 纯点阵粒子几何引擎（圆柱/立方体星群，逐粒子映射频谱频段实时起伏，无棱边线条） | `createCylinderGeometry()` 等 |

| `pvEngine/PVEngine.js` | PV 模式主调度（编排 layout/camera/rendering/decorations/background） | `init()`、`applySettings()` |
| `pvEngine/PVLyricLayout.js` 等 | PV 布局、相机、渲染（SVG/CSS 逐字）、装饰、AI 主题背景 | — |
| `pvEngine/WordSegmenter.js` | PV 逐字分词（含过长单词按字符上浮的切分）；`segmentFine()` 细粒度分词（日文 ≤4 字聚合） | `segment()`、`segmentFine()` |
| `pvEngine_backup/`（目录） | PV 引擎旧版完整备份（`PVEngine.js/PVLyricLayout.js/...`），当前未启用，供对照与回滚，勿删 | — |
| `tunnelEngine/TunnelEngine.js` | 流光隧道主时间线：三级层级过渡检测（Shot→Group→Section）+ 词级排版构建 + 字符三态 + 焦点纯计算（防抖）+ 深浅背景反色 + shot 色相偏移 | `init()`、`setLyrics()`、`update()`、`applySettings()` |
| `tunnelEngine/TunnelDirector.js` | 导演层：三级层级构建、ShotParams 参数化生成、四维样式合成、`assignWordLayouts()` 词级槽位（竖/横/斜）、`_refineBlocks()` 细拆、拆字粒度三档 | `build()`、`findShotAt()` |
| `tunnelEngine/AILyricSegmenter.js` | AI 驱动句意分段器：将词块按句意划为「页」(4~7 词/页)、页内按词组划分换行、分配对齐(left/center/right)与背景主题；消费 AI `line_analyses`（含 `page_index/line_breaks/alignment`），无 AI 数据时纯规则降级；与 Director 集成（`_refineBlocks()` 调用） | `segmentBlocksByAI()`、`multiPageSegment()` |
| `tunnelEngine/TunnelCameraTrack.js` | 摄像机：Catmull-Rom 组轨道 + 运镜马达混合（push/dive/orbit/spiral…）+ 弹簧速度积分 + 焦点优先锁定 | `update()`、`planGroupTrack()` |
| `tunnelEngine/TunnelDepthStack.js` | 3D 深度堆叠背景层（演完句组推入 Z 轴）+ 视差/涟漪/运动拉伸/方向光/DOF + 3D 粒子 Canvas | `pushGroupToBackground()`、`update()` |
| `tunnelEngine/TunnelAnimations.js` | 8 大类 WAAPI 入场/出场库、几何蒙版转场、37 种装饰库（`DECORATION_LIBRARY`）、`splitToCharAnimParams()` 每字独立参数 | `playEnterAnimation()`、`pickDecorationCombo()` |
| `visualizers/sonnet/`（SonnetEngine 等 52 个模块） | 诗镜 · Verse 引擎（folia-major 移植）：多镜头歌词影像——巨字特写/杂志排版/碎片拼贴分镜池、逐字色散、连续追踪运镜（rAF 时钟锁相驱动）；样式选择器中占 `data-mode="pv"` 位 | `SonnetEngine` |
| `visualizers/tempera/`（39 个模块） | 版画 · Tempera 引擎（folia-major 移植）：蛋彩网点印刷风——色块构图挖窗 + 歌词动态反色 + 121 种镜头变体；`data-mode="tempera"` | `TemperaEngine` |
| `visualizers/astrolabe/`（3 个模块） | 画册 · Folio 引擎：`data-mode="astrolabe"`，9 家族 × 6 镜 = 54 种破框天体圆弧与实色切面 + 8 种排版拓扑与正负形反色 | — |
| `visualizers/prism/`（4 个模块） | 棱镜 · Prism 引擎：`data-mode="prism"`，6 家族 × 6 镜 = 36 种光学折射切面构图 + 8 种歌词排版流向 + 跨切面色散反色 | — |
| `visualizers/vitrail/`（9 个模块） | 琉璃龛 · Vitrail 引擎：`data-mode="vitrail"`，原生 WebGL2 3D 光学圣殿，8 种建筑原型随章节巡游 + 6 套建筑美学色板 | — |
| `visualizers/focalcut/`（3 个模块） | 镜幕 · FocalCut 引擎：`data-mode="focalcut"`，2.5D 建筑展墙摄影棚，曜石暗房/策展纸白双极性、6 种光学运镜与双层扫字 | — |
| `visualizers/jizura/` + `vendor/jizura/engine/` | 字面 · Jizura 引擎：`data-mode="jizura"`，MIT 协议 JIZURA 引擎移植（39 个引擎模块 + `bootstrap.js` + 4 个 Aria 适配模块），27 套版式 × 860 部件与 AI 推荐选风格 | — |

> **命名与调度说明（改这里必读）**：样式显示名与 `data-mode` 仅有两处历史别名——「格律 · Mondrian」使用 `data-mode="tunnel"`、「诗镜 · Verse」使用 `data-mode="pv"`；而「穿行 · Dimension」（`dimension`）与 v3 新增模式（`tempera` / `astrolabe` / `prism` / `vitrail` / `focalcut` / `jizura`）命名均直接对应。全屏引擎与 `VisualizerManager` 在 `220-shortcuts-viewmode.js` 中按模式路由调度，切走时的清理由各自守卫分支负责（注意凝彩清理必须在 `mode!=='pv'` 守卫之外，见 220 内注释）。
> **已退役模式**：长卷 `scroll`（2026-10-05 删除）、霓虹 `neon`（2026-10-11 退役）、黑胶 `vinyl`（v3.0 移除，见 `docs/歌词模式视觉规范.md`）。

### 6.4 服务层（web/src/services/）

| 模块 | 职责 | 关键函数 |
|---|---|---|
| `musicApi.js` | 多源搜索/取链/歌词/代理封装 | `jsonp()`、`proxyFetch()`、`searchKugouSongs()`、`getPlayUrl()`、`fetchLyricFromOiapi()`、`fetchLyricWithFallback()`、`fetchRandomSong()`、`checkAudioUrlPlayable()`、`qqResolveUrl()`、`fetchSameSongUrlFrom()`、`fetchMiguSameSongUrl()` |
| `aiClient.js` | Gemini/OpenAI 兼容客户端 + 代理 URL 统一 | `cleanApiBase()`、`buildGeminiUrl()`、`geminiGenerateContent()`、`testGeminiConnection()` |
| `aiCache.js` | AI 分析结果 IndexedDB 缓存（**勿删**） | `aiCacheGet/Set/GetAll/BulkSet/Clear/Count` |
| `localMusicManager.js` | 本地音乐生命周期：上传/识曲/歌词检索/匹配/Enhanced LRC 落盘 | `LocalMusicManager`、`processLocalMusicUpload()` |
| `favoritesService.js` | 收藏 CRUD（localStorage） | `getFavorites/saveFavorites/makeSongKey` |
| `playlistService.js` | 歌单 CRUD | `getPlaylists/savePlaylists/createPlaylistData/deletePlaylistData` |
| `fontService.js` | 自定义字体 IndexedDB 存储 + FontFace 加载 | `saveFontToDB/loadFontFace` |
| `krcParser.js` | 酷狗 KRC 解密（base64 → XOR → zlib → 解析） | `decryptKrc()`、`parseKrc()` |
| `lyricMatcher.js` | 四维加权歌词匹配度（文本/歌手/版本/时长/精度） | `calculateLyricMatchScore()` |
| `enhancedLrcConverter.js` | Enhanced LRC（毫秒 + 逐字打点）双向编解码 | `convertToEnhancedLrc()`、`formatWordTimestamp()` |

### 6.5 解析器（web/src/parsers/）

| 模块 | 职责 |
|---|---|
| `lrcParser.js` | 标准 LRC 解析（过滤 QQ 元数据标签、兼容多种时间戳） |
| `yrcParser.js` | 网易云 YRC（逐字）解析 |
| `romaParser.js` | 罗马音 LRC 解析 |
| `lyricMerger.js` | 原词/翻译/罗马音多源按时间对齐合并；`detectAndParseLyrics()` 自动识别格式 |
| `krcParser.js`（services/） | 酷狗 KRC 解密解析 |

### 6.6 基础设施与配置（infrastructure / config / utils）

- `infrastructure/dom.js` — DOM 获取与双背景/封面层管理（`getBlurBgLayers/getCoverLayers`）；`eventBus.js` — 事件总线（`EVENTS`）；`state.js` — 全局 `state` 对象。
- `config/constants.js` — 存储键、API 基址、EQ 频段、虚拟滚动参数、IndexedDB 名、AI 供应商等常量。
- `config/defaults.js` — `DEFAULT_SETTINGS`、`playerConfig`、`DEFAULT_SONG`、`DEFAULT_SHORTCUTS`。
- `config/performance.js` — 性能档位。
- `utils/formatters.js` — `formatTime/escapeHtml/processTextForLatin/splitLongLine`（拉丁词间距、超长行拆分）。
- `utils/colorUtils.js` — HSL/RGB 互转、提色、封面色板。

### 6.7 桌面歌词子窗口（web/lyrics.html）

独立透明窗口 `desktop_lyrics`，由 Tauri 加载。**数据通道**：主界面 `250-desktop-lyrics.js` 每 120ms 将当前行/逐字词/翻译/进度写入 `localStorage('aria_dtk_state')`；歌词窗口监听同源 `storage` 事件即时渲染（跨窗口同源共享存储）。**渲染细节**：

- `.line` 单行不换行，窗口宽度随内容自适应；拉丁词 `.word-latin` 保留 0.25em 词间距。
- **逐字本地插值**：rAF 每帧以墙上时钟推进 (`lineFillRatio`/`applySmoothFills`)，消除 120ms 推送颗粒的阶梯感（Apple Music 风格逐字上浮/填色）。
- 顶部 34px 工具条区（锁定/解锁、字号 ±、关闭、拖动），与歌词容器不重叠；解锁提示在锁定状态下延迟显示。
- 锁定 → 调 `desktop_lyrics_click_through(enable:true)` 实现全局穿透点击。

---

## 7. Tauri 壳层（src-tauri/）

- `lib.rs`：
  - **Sidecar 状态机** `SidecarState{children, running}` — `spawn_sidecars()` 在 Windows 直接 `Command::new("python").arg("server.py")` 与 `node scripts/shazam-server.mjs` 并行拉启；`project_root()` 从 exe 路径反推工程根规避 CWD 问题。
  - Tauri 命令：`sidecar_status/start/stop`；桌面歌词 `desktop_lyrics_show/move/pos/click_through/start_drag/resize`（`click_through` 用 `AppHandle` 显式取目标窗口，避免注入到调用方窗口）。
  - 窗口 resize 保持中心点不变。
- `tauri.conf.json`：产品名 Aria、版本号由 `server.py` 的 `SERVER_VERSION` 同步而来（唯一来源，见 §5.1）、`frontendDist: dist-stub`（占位——两个窗口的 URL 都是 `http://localhost:8001/...`，前端由 server.exe 提供，exe 内不嵌 web/；曾指向 `../web` 时把 145MB 静态资源压缩塞进了二进制，白占 86MB）、主窗口 + `desktop_lyrics` 透明无边框窗口（`decorations:false, transparent:true, alwaysOnTop`）。
- `capabilities/default.json`：core/window/shell 权限声明。
- `build-dev.bat`：加载 VS2026 x64 环境 → `cargo build`。

### 7.1 原生音频引擎（crate `aria-audio`，原生输出线）

- 为什么有它：**WASAPI 独占在 WebView2 里做不到**（Web Audio 终点固定是系统共享混音，
  Chromium 的 `--enable-exclusive-audio` 已被标 Won't Fix）。所以整条播放引擎搬进 Rust：
  `src-tauri/audio/`（source / decoder / ring / output / engine / dsp），不依赖 Tauri，
  可用 `cargo run --bin audio-probe` 脱离 WebView2 单跑。
- IPC 契约在 `src-tauri/src/native_audio.rs`（只做 DTO 与 `src` 翻译，一行 DSP 都不写）；
  前端 `core/nativeBridge.js` + `core/nativeDeck.js`，开关与接线在 `app/298`。
- **加命令要改四处**：`native_audio.rs`、`lib.rs` 的 `generate_handler!`、`build.rs` 的
  `AppManifest::commands`、`tauri.conf.json` 两个 capability 的 `allow-*`。
  漏了不会编译失败，而是运行期 invoke 报 "not allowed"。
- **时钟契约**：是前端 20Hz 来取快照、rAF 里插值，**不是引擎推送**；绝不要逐帧 invoke。
- 本机实测：独占端点**不消费缓冲**（格式被接受、`Initialize` S_OK、`Write` 不报错，
  `GetCurrentPadding` 恒定不变；轮询/事件 × 2/4/8× 缓冲 × s16/s24 全试过；共享模式正常）
  → 判定为设备/驱动/环境问题。代码的处理是**检测并如实报告**（`verify_streaming()` 体检 +
  `check_exclusive_usable()` 前置体检），而不是静默播空气。
- 完整记录见 `docs/原生输出-WASAPI独占.md`。
- **DSP 链序**：`ring → EqChain（10 段 biquad）→ SpatialChain（HRTF + 虚拟声场）→ 音量 → WASAPI`。
  顺序与 Web Audio 图刻意对齐（EQ 后 / 响度前）。`SpatialChain` 见 `dsp/spatial.rs`。
- **空间音频 / 虚拟声场双路径对齐**（2026-10-05）：
  - 唯一参数源 `scripts/spatial/spatial_tuning.json` → `node scripts/build_spatial_tuning.mjs`
    同时产出 `web/src/core/spatialTuning.js` 与 `dsp/spatial_tuning.rs`（表 + IR + 同算法重采样）。
    **两个产物都勿手改**。
  - 虚拟声场必须是 **M/S 形式**（`a=(1+S)/2`、`b=(1−S)/2`，`a+b≡1` → 单声道和不变）；
    同相串音是 crossfeed = **收窄**，别写反。
  - `taps` 取**重采样后**的实际长度（44.1k 下 512→470），用常量会越界。
  - 一致性守门：`tests/js/test_spatial_tuning.js` 直接解析 Rust 源逐项比对。
  - CPU 实测（`audio-probe spatialbench`）：48k 2.5% / 96k 8.8% / 192k 40% 单核。
  - 完整记录见 `docs/空间音频与虚拟声场-技术方案.md` 文末「实现记录（P1/P2）」。

---

## 8. 关键数据流

### 8.1 在线播放链路

```
搜索/歌单/收藏选歌
  → loadOnlineSong()（175-track-index-online.js）
       QQ: /api/qq/resolve(mid,dur) 解析池 ←→ 并行直连 ygking.top 竞速，先到先得
            解析池命中则跳过 ygking；ygking 各音质(master→atmos→flac→320→128)失败后
            回退 /api/qq/resolve + vkeys；仍败 → 同歌手/同类目跨源接管
       网易: byfuns API（exhigh→lossless→higher→standard→hires 降级）→ 163.com 外链
       最后兜底: /api/agg/resolve（酷我→网易，gdstudio）
  → 每条取链结果先 checkAudioUrlPlayable（/api/audio/check 2KB 探测）
  → audio.src = getStreamCachedAudioUrl(url, id)  # /api/audio/stream?url=&songId=
  → server 206 边下边转 + .tmp 缓存（见 5.1 状态机）
  → 前沿 JS 停滞自愈：8s 无进度/stalled/9s 无数据 → 回退 2s + audio.load() 重建请求；
     同一位置 3 次无效 → 整曲重试（skipCache=nc=1 强制回源）
  → 失败重试：强制重取 URL + 指数退避 + 备用源切换
```

### 8.2 搜索链路

`150-search-engine.js` 调用 `musicApi` 的 vkeys/酷我/咪咕等接口（带 `/api/kuwo/search` 等后端归一化），按音源缓存分页数据；搜索结果支持收藏、加歌单、播放全部、加入队列。

### 8.3 听歌识曲链路

```
录音/上传 → 165-audio-recognize.js
  → POST http://127.0.0.1:18089/recognize（node-shazam 指纹，多 offset 扫描）
  → 命中 → ISRC 本地化命名（160-text-normalize）→ 搜索播放
  → 未命中（未知歌曲）→ Vosk(系统 Python) 转写歌词片段
      → 在线按词反查曲目（网易→QQ，取最像歌词前段的候选）
  → 识曲结果进 recognize_cache.json 本地缓存，记忆化重复歌曲
```

### 8.4 多源歌词

`170-lyric-sources.js` 对 QQ/网易/酷狗/本地等多源**并发真实探测**（真正获取歌词验证逐字与翻译），结合 `lyricMatcher` 匹配度打分，弹窗展示带徽章的源列表；切换极速，结果全局缓存。

### 8.5 AI 情绪分析

`aiAnalyzer.js`（受 135-crossfade 错峰触发，避开播放起步 1-2s）→ 组装歌词文本 + 情绪提取 Prompt → `aiClient.geminiGenerateContent()`（可走用户配置的 OpenAI 兼容代理）→ 流式解析主题 JSON → `themeEngine` + `PVEngine` 应用背景/主题。结果存 IndexedDB（`aiCache.js`）。

**排版分页（line_analyses）为程序化本地生成，不走 LLM**（folia 作者方案：排版本是「文字分词测量 + 二维搜索」的确定性计算）——`proceduralLayout.generateLineAnalyses()` 用与 PVLyricLayout/TunnelDirector 同一条 wordSegmenter 管线分词（group_indices 精确对齐）、宽度 DP 断行分页、情感词典投票定情绪、副歌区间与 `chorusDetector._estimateTempo()` 实测 BPM 调制能量；`themeObj.rhythm` 携带 `{bpm, confidence, beatOffsetSec}`。全确定性：无 Math.random，同一首歌每次结果一致。

---

## 9. 依赖关系

### 后端（Python，仅标准库）
```
server.py ──→ local_music_server（本地库/缓存/配置）
          ├→ qq_resolver（QQ 解析池；agg_resolver 复用其 validate_url）
          ├→ agg_resolver（gdstudio；依赖 qq_resolver 校验）
          ├→ selfhost_service（三平台 Node vendor 托管与回环守卫）
          └→ remote_bus（手机遥控器局域网状态与控制总线）
```

### 前端核心依赖链
```
index.html
  └→ src/app/index.js（按序 import 107 个 app 模块文件）
        ├→ 000-tooltip（全局 tooltip，无依赖）
        ├→ 10-config-state ←── 全局状态
        ├→ 20-lyrics-render → audio 元素
        ├→ 30-dom-refs
        ├→ 65-playback-position ├→ 70-audio-engine（停滞自愈）
        ├→ 95-track-loading ──→ 135-crossfade / 96-automix → 175-track-index-online（在线加载）
        ├→ 245-playlist-manager → 20/120/135（队列管理）
        ├→ 170-lyric-sources → parsers/lyricMerger + services/lyricMatcher + musicApi
        ├→ 165-audio-recognize → 18089 sidecar + Vosk
        ├→ 215-multilang-fonts → fontService(IndexedDB) → FontFace
        └→ 200-settings-panel / 202-settings-appearance → config/*Schema + ui/settingsRenderer + previewEngine + VisualizerManager
```

**引擎内部依赖**：
```
PVEngine → PVLyricLayout → WordSegmenter（segment/segmentFine）
TunnelEngine → TunnelDirector → AILyricSegmenter / TunnelCameraTrack / TunnelDepthStack / TunnelAnimations / mondrianTemplates
VisualizerManager → Dimension / Letterpress / WordCloud / FlyIn / Astrolabe / Prism / Vitrail / FocalCut / Jizura
SonnetEngine (verse) & TemperaEngine → 220-shortcuts-viewmode 直接调度
```

```

### 第三方依赖
- **前端**：`segmentit`、`kuromoji`（默认同源按需加载，支持 CDN 兜底）、`JIZURA` 引擎（`web/src/vendor/jizura/engine/`）、`Anime4K` 着色器（`scripts/anime4k/` 编译至 `mvUpscaleShaders.js`）、`han-convert`。
- **Node**：`shazamio-core`、`@ffmpeg-installer/ffmpeg`（识曲侧车）；`_eval/` 下三家自建音源（KuGou / QQ / Netease）。
- **Rust**：`tauri 2`、`tauri-plugin-opener`、`tauri-plugin-shell`、`image` 及独立原生音频引擎 crate `aria-audio`（`src-tauri/audio/`）。
- **Python**：纯标准库（无第三方必选依赖）；本地语音转写反查需系统 Python 可选安装 `vosk`。

---

## 10. 构建与运行

### 前置依赖
- Python 3.10+（含 `vosk`，供语音转写；后端本身无需第三方包）
- Node.js 20.19+ / 22.13+ / 24+（ESLint 10 与音源镜像的下限要求，见 package.json engines）
- Rust + VS 2026 x64 工具链（Tauri 桌面构建）；Web 运行不需要

### 方式一：浏览器直接运行
```bash
python server.py
# 打开 http://localhost:8001/index.html
# 不依赖 Node；Shazam 识曲功能不可用（需 18089）
```
如仅需识曲再开一个终端：`node scripts/shazam-server.mjs`。

### 方式二：Tauri 桌面版（推荐）
```bash
# 一键启动（含结束旧进程 + 清理端口占用 + 增量 cargo build + 启动）
restart-aria.bat
# 或手动：
cargo build --manifest-path src-tauri/Cargo.toml
src-tauri/target/debug/aria-player.exe
```
Tauri 启动时自动拉起 `server.py`(8001) 与 `shazam-server.mjs`(18089)，关闭应用即连带终止。绿色版分发用 `build_portable.bat`（详见 docs/打包分发方案.md）。

### 版本防缓存机制
- **主防线**：服务端对 js/css/html/json/svg/mjs 强制 `Cache-Control: no-cache`（`_serve_file_with_range`），每次改动刷新即生效，无需手工递增版本号。
- **辅助**：个别静态资源（如 `pv-tunnel.css`、`/icons/icon.png`）仍带手工 `?v=` 版本串，改动该资源时顺手递增即可。
- 服务端构建时间戳：启动时写入 `version.json` / `build_info.json`（server.py mtime），Web 端 `/api/version` 与 Tauri 并行校验版本。

---

## 11. 端口与配置约定

| 项 | 值 |
|---|---|
| 后端 HTTP | `8001`（WEB_DIR=`web/`，静态根） |
| Node 识曲 | `127.0.0.1:18089` |
| 缓存目录 | `cache/audio/`：`<songId>.mp3` + `.tmp`（残片）+ `.meta`（total/url/ctype）+ `.ok`（字节哨兵） |
| 本地曲库 | `local_music/<歌手> - <歌名>/` |
| 调试日志 | `server_debug.log`（`[AudioStream]`/`[Seamless]` 流式代理明细）与标准输出 |
| localStorage 键 | `aria_dtk_enabled/locked/pos/state`、收藏/歌单/设置/EQ/性能键见 `constants.js` |
| IndexedDB | AI 缓存库、字体库（见 `constants.js`：`AI_DB_NAME`、`FONT_DB_NAME`） |

---

## 12. 关键设计要点（踩坑沉淀）

1. **高亮必须是左右渐变填充（clipPath/--reveal）**：强制整词激活 CSS 会瞬间全亮；渐变填充随进度推进，情感词/普通词一致。
2. **缓存一致性三件套**：`进行时 .tmp` + `.meta`(总长/URL/ctype) + `.ok`(字节哨兵)。无 `.ok` 或 mtime 过旧的 `.tmp` 一律不直读、重建回源；**缓存重建必须同时删 `.tmp` 与 `.meta`**，杜绝异源拼接。
3. **Writer 认领互斥**：一个 song_id 只允许一个线程写缓存，防 Windows 文件锁 + 交错写入损坏。
4. **MIME 净化**：QQ 系 CDN 假 Content-Type 按 URL 扩展名兜底；`.meta` 记录 **真实** Content-Type，所有直读/续流路径沿用，防 MIME 突变导致解码停滞。
5. **无缝续流**：`.tmp` 残片与上游 `bytes=<tmp_size>` 续流合并为一个 206 响应，头部先发、残片秒发，消除 1~4s 断档；上游未按预期 206 则提前收尾交给浏览器续段重发（标准恢复，不损坏流）。
6. **停滞自愈**：前端 8s 无进度 / stalled / 9s 无数据 → `audio.load()` 重建请求 + 回退 2s；需 `stallRecovering` 锁 + `stallSeq` 代际防多定时器并发抢占；`play()` 的 AbortError 在恢复期间视为正常流程。缓冲期间置 `playing=false`，同步桌面歌词与主界面。
7. **切歌重试**：强制重取 URL（`skip_cache`/`nc=1` 绕过全部缓存）+ 指数退避 + 备用源，避免"旧 URL 反复失败"循环。
8. **QQ 解析池**：Tier A~D 竞速/顺序降级 + 试听片段防伪校验（魔数 + 时长比对）+ 健康冷却，保证链接真实可播。
9. **多语言字体**：每语言独立 FontFace 族名（`MultiLangFont-zh/ja/ko/...`），按 unicode-range 命中，防止跨语言回退串字体；`unicode-range` 区间必须合法（start ≤ end）。
10. **性能**：词云三阶段批量读/写（读布局→计算→写 DOM）避免强制回流；缓存 `getBoundingClientRect`；滑杆 200ms debounce；rAF 保持 ~60fps；桌面歌词用本地墙上时钟插值。
11. **识曲回退**：Shazam「未知歌曲」不回退到临时文件名伪造元数据；改为 Vosk 转写歌词 + 在线按词反查。
12. **歌词跳转**：点击歌词行计算的 `currentTime` 钳制 ≥0，防止负值导致播放锁死。
13. **静态文件 no-cache**：js/css/html/json/svg/mjs 强制 no-cache（分片防缓存的主防线，个别资源另有手工 `?v=`）。
14. **窗口透明与背景衔接（切歌透出桌面）**：Tauri 主窗口 `transparent: true`，且 `html.aria-desktop, body.aria-desktop` 强制 `background: transparent !important`。页面背景完全由双层 `.blur-background`(z-index:-2) + `.color-overlay`(z-index:-1) 承担。切歌/换封面时 `setBlurBackground/setCoverImage` 的 `tryCrossfade` 让新层 opacity 0→1、旧层 1→0（均 0.8s 过渡），**任一瞬间两层叠加合成不透明度 <100%**（如各 0.5 → 区域合成≈75%），底层透出透明 html/body → 短暂显示桌面内容。修复：`body::before` 固定全视口 `z-index:-3` 纯黑不透明保底层，垫在所有背景层之下；窗口内部永不露桌面，圆角镂空观感由 `body{overflow:hidden;border-radius:12px}` 裁剪保留。
15. **`/api/qq/resolve` 的 dur 传参规范**：`dur=0`（或缺失）在 `qq_resolver.validate_url` 中为假值，**整体跳过防试听时长比对**——能拿到链接但也可能放进 30~60s 试听片段/低码率残片；传**真实时长**（由 vkeys 搜索结果的 `interval`("4分25秒") 经 `intervalToSec` 归一）时校验生效，时长不符 → `invalid:trial` → 落入下一 provider。主播放链（175-track-index-online）与下载/预加载路径必须统一传真实时长；当年份/专辑版本与 mid 不匹配导致长度差异过大时（容差 ±5s 或 5%），全源失败返回 `all_providers_failed`，前端走强制重取 + 备用源兜底。
16. **服务进程自愈（"突然不播放"排查）**：前端所有请求都打到 `server.py`(8001) 与 shazam sidecar(18089)；两个进程意外退出（如已删除的旧 `强制重启Aria.bat` 曾在 PowerShell 下输入重定向失效、被杀进程组残留）后，表现为"窗口能开但歌永远加载不出"。Tauri lib.rs 已用 `spawn` 直接拉起并记录 `SidecarState`；排查顺序：`Get-NetTCPConnection -LocalPort 8001,18089` 确认监听 → `/api/version` 返回 JSON 而非 HTML → curl 直测 `/api/qq/resolve` → 再排查前端 dur/缓存。构建时间戳（server.py mtime）写入 `/api/version` 可核对运行版本。
17. **流光隧道 · 镜头防抖（已踩坑）**：摄像机焦点目标必须**纯计算**（读词块预计算槽位 `__wordLayout.x/y` 百分比 × 视口尺寸 → 世界坐标），**禁止 `getBoundingClientRect` 读词块中心**——词块位于已被摄像机 transform 移动过的 stageLayer 内，rect 会随镜头移动变化，形成"镜头动→坐标变→目标变→镜头再动"的**反馈振荡**（表现为视角持续抖动）。且焦点只在词块切换时更新（`_focusBlockEl` 对比），同一词块逐字唱时镜头不抖；运镜旋转幅度 ≤7°（spiral/dive 只用慢速正弦），节拍脉冲 scale 微调 ≤0.015；聚光灯按 500ms 时间节流而非 `Math.random` 概率。
18. **流光隧道 · 分镜节奏**：`PVLyricLayout.process` 第三参 `maxSceneLines` 控制每景行数（默认 5 供 PV 海报，流光隧道传 2 → 每 2 句一景、12 句→6 分镜）；shot 切换 `_applyShotShift()` 给背景幕加 -18°~18° 色相微偏（`--hue-jitter`，0.9s 过渡）增强"换镜"感知。词级排版：句子经 `WordSegmenter.segmentFine()`（日文 ≤4 字聚合）+ `_refineBlocks()`（孤立单字块并入前块）细拆，每个词块绝对定位到 10 槽位池（竖/横各半），竖排用 `writing-mode: vertical-rl` + `text-orientation: upright`，绝不"一句一整行"。
19. **流光隧道 · waiting 完全隐藏 + 深浅反色**：`.tunnel-char.waiting` 必须 `opacity:0 + visibility:hidden + color:transparent`（未唱文本零预览，唱响由入场动画 `fill:backwards` 现形）；段落能量驱动 `--tunnel-veil`（0.12 深底 → 0.75 副歌亮幕，bg::after 渐变 1.2s），文本墨色 `--tunnel-ink`/`--tunnel-ink-dim` 随幕反色（veil>0.45 → 深墨字）；37 种装饰库中每句组只选 2-3 种（主角 opacity 0.55 / 陪衬 0.22），纹理层透明度减半防杂乱。
20. **流光隧道 · 进入需 AI 确认（token 提醒）**：切换 `view-tunnel` 走 `ensureTunnelAnalysis()`——先查 AI 缓存（命中不耗 token），未命中弹确认框（预计 Token = 行数×8+2000、15-30s、三模式：AI 完整 / 轻量词典 / 纯预设），选择记忆在 `localStorage('tunnel_analysis_mode')`；无 API Key 时禁用 AI 项，取消=纯预设不阻断。AI 触发走 `triggerAiAnalysisIfNeeded()`（内存 + IndexedDB 缓存）→ `themeEngine.applyAITheme()` → 从 `state.currentAiTheme` 取结果回传 `tunnelEngine.setLyrics()`。

---

## 13. 调试指南

- **服务端**：`server.py` 控制台 + `server_debug.log`（带毫秒时间戳）：`[Seamless]`（续流）、`[Migu]`、`[Agg]`、`[Kuwo]`、`[AudioStream]` 前缀分别对应各链路；排查"1~4 秒卡死"看 `[AudioStream]/[Seamless]` 的 Range、分支命中与结束原因。
- **前端**：DevTools Console（Tauri 需右键 WebView / 或者浏览器直开 `http://localhost:8001/index.html?forceMobile=1` 模拟手机布局）。
- **版本核对**：`/api/version` 返回 `build_time`（server.py mtime）；网页右下/横幅可见构建时间。分片已依赖 no-cache，改动后强刷（Ctrl+Shift+R / 重启 Tauri）即加载最新代码。
- **端口问题**：8001/18089 被占时 `server.py` 会自动 taskkill 自愈；`restart-aria.bat` 会前置清理旧进程。
- **缓存清理**：删除 `cache/audio/` 下对应 `.tmp/.meta/.ok` 即强制整曲回源重建（或播放失败后走自动重试）。
- **播放失败先查端口**：`Get-NetTCPConnection -LocalPort 8001,18089 -State Listen` 两个端口必须都有监听。任一为空 → 后端没起，窗口能开但歌永远加载不出，与解析池/缓存无关。

---

## 14. 窗口透明与背景衔接（切歌透出桌面）

**现象**：切歌/换封面时，渐隐渐显的过渡瞬间窗口变透明，透出桌面/窗口之下的内容，闪烁一下又恢复。

**根因**：Tauri 主窗口 `transparent: true`，且 `html.aria-desktop, body.aria-desktop` 被强制为 `background: transparent !important`——页面背景完全由双层 `.blur-background`(z-index:-2) + `.color-overlay`(z-index:-1) 承担。切歌时 `setBlurBackground/setCoverImage` 的 `tryCrossfade` 让新层 opacity 0→1、旧层 1→0（均 0.8s 过渡）；**任一瞬间两层叠加合成不透明度 < 100%**（如各 0.5 → 区域合成 ≈75%），底层透明 html/body 直接露出窗口下方的桌面。

**修复**：在 [base.css](web/src/styles/base.css) 增加固定不透明保底层：

```css
body::before {
    content: '';
    position: fixed; top: 0; left: 0;
    width: 100%; height: 100%;
    z-index: -3;            /* 垫在所有背景层之下 */
    background: #000;
    pointer-events: none;
}
```

窗口内部永不露桌面；圆角镂空观感由 `body{overflow:hidden;border-radius:12px}` 裁剪保留。**结构铁律**：无论背景层怎么动，`z-index:-3` 的 `body::before` 必须保持全不透明，它是窗口视觉的最底层安全垫。

## 15. `/api/qq/resolve` 的 dur 传参规范

- `dur=0`（或缺失）在 `qq_resolver.validate_url` 中为**假值** → **整体跳过防试听时长比对**。能拿到链接，但也可能放进来 30~60s 试听片段/低码率残片。
- 传**真实时长**（vkeys 搜索结果 `interval`("4分25秒") 经 `intervalToSec` 归一为秒）时校验生效：时长不符 → `invalid:trial` → 落入下一 provider。
- **主播放链（175-track-index-online.js）、下载（85-rate-download.js）、预加载（fetchPlayUrlForPreload）必须统一传真实时长**，否则"能跑通但拿到残片"与"取不到链"这类怪问题会在三处出现不一致。
- 逐年份/专辑版本与 mid 不匹配导致长度差异过大（容差 ±5s 或 5%）时全源失败返回 `all_providers_failed`，前端走强制重取 + 备用源兜底。
- **实测**（2026-08-26，mid `003l4k0L1xHyRI`）：
  - `dur=0`：7.6s 返回 ygking(master,flac)，duration 265.1。
  - `dur=265`：11.5s 返回 ygking(flac,flac)，duration 265.1 —— 与官方"4分25秒"一致，校验通过，无失败。

## 16. 播放失败排查（"为什么不会播放歌曲了"）

**症状**：应用窗口正常，搜索/歌词都能显示，但点播放永远加载不出（无 URL / 转圈 / instantly pause），停走停走或完全无声。

**排查顺序**（缺一不可）：

1. **服务端进程与端口** —— 最高频根因。`server.py`(8001) 与 `scripts/shazam-server.mjs`(18089) 任一退出（如旧版重启脚本在部分环境输入重定向失效、被杀进程组残留）后：
   ```
   Get-NetTCPConnection -LocalPort 8001,18089 -State Listen   # 两个都要有监听
   Invoke-WebRequest http://localhost:8001/api/version        # 必须返回 JSON 而非 HTML
   ```
   ② 失败 → 服务没起，先 `python server.py` 拉起来，不要先怀疑解析池/缓存。
2. **解析池连通性** —— `curl "http://localhost:8001/api/qq/resolve?mid=<mid>&dur=<真实秒>&quality=flac&skip_cache=1"`。超时（exit 28）→ 单源慢/被墙，但 wait 说明分层超时（竞速 8s、顺序 7s）+ 前端 18s 会在 2~3 个慢源后失效；返回 `all_providers_failed` → 看 `tried` 里各源 `err` 前缀（`trial()` 居多说明 dur 校验触发）。
3. **前端版本** —— 分片虽依赖 no-cache，但 WebView/浏览器命中启发式缓存时仍会跑旧代码。改动分片后先强刷（Ctrl+Shift+R 或重启 Tauri）；查询时核对 `/api/version` 的 `build_time` 与页面横幅构建时间。
4. **缓存一致性** —— 异源数据拼接（重建缓存未删旧 `.tmp/.meta`）导致音频错乱；播放失败重试已带 `skipCache` 强制回源。

**历史案例**（2026-08-26）：`/api/version` 与静态资源全部正常，但 8001/18089 无监听 → 歌永远加载不出。重启 `python server.py` 后解析池 7.6s~11.5s 返回直链，问题消失。结论：**先验端口，再怀疑解析池**。

---

## 17. 榜单页 / 统计 / 最近播放 / EQ 分享码 / 响度等新增功能（2026-08-29 批次）

### 17.1 音乐榜单（右上角「榜单」按钮 → `258-rankings.js` / `rankings.css` / `rankingsOverlay`）

| 源 | 数据路径 | 说明 |
|---|---|---|
| QQ | `GET /api/rank/qq` → 服务端 `https://api.ygking.top/api/top` | 返回 `data.group[].toplist[]`，每榜内嵌 `song[]`（ygking 每榜仅回前 3 首左右）；前端默认选中「歌曲最多的榜」展示 |
| 酷狗 | `GET /api/rank/kugou` → `mobilecdnbj.kugou.com/api/v3/rank/list?withsong=1` | list 接口每榜仅 3 首预览；选中某榜自动 `GET /api/rank/kugou?id=<rankid>`：服务端先取最新期号(`rank/vol` → `info[0].vols[0].volid`)再拉 `rank/song?pagesize=100` 全量，返回 `{code, data:[歌曲数组]}`（字段对齐 songname/authors/hash/album_sizable_cover，见 `normalizeRankSong`） |
| 网易云 | `GET /api/rank/ncm`（榜单目录 63 个）→ `60s.viki.moe/v2/ncm-rank/list`；`/api/rank/ncm?id=` → `v2/ncm-rank/song/{id}` | 目录可用；**歌曲端点在 viki 上不稳定（实测 25~45s 超时/空）**，前端 25s 超时 + 明确错误提示，不阻塞其它 Tab |

- 三源统一由服务端 `server.py::_handle_rank` 拉取（45s 超时、可控 UA/Referer，酷狗自动剥离 `HTML裹JSON`；服务端内建 1 次失败重试），前端仅调同源 `/api/rank/*`，规避 CORS 与超时不可控。
- 榜单歌曲点击 → `normalizeRankSong()` 生成 `{source,id/hash,song,singer,cover}` → 复用 `loadOnlineSong`（QQ/网易走解析+取词，酷狗走 hash→getKugouPlayInfo），并自动记入最近播放。
- 弹窗样式与搜索完全一致（`.search-overlay > .search-modal`，宽 640 圆角毛玻璃 + `.search-modal-header` 内 `.source-toggle` 三个音源按钮）；交互为两级：**① 榜列表 = 封面宫格**（`.rank-board-grid > .rank-board-card`，方形封面 + 底部榜名）→ **② 点榜进入该榜**（返回条 `#rankNav` + 歌曲为**普通歌单样式** `.result-item` 行式列表，左侧序号）。

### 17.2 最近播放历史
- `localStorage('aria_recent_history')`（上限 60 条去重置顶）；`loadOnlineSong` 播放成功回调调 `window.recordRecentPlay`（175 分片经 window 调用，避免循环依赖）。
- 入口：歌单列表顶部「最近播放」卡片（`130-playlists.js` renderPlaylistsView，`data-pid="__recent__"` → `window.openRecent()`，`145-playlist-import.js` 点击分支）→ `#recentOverlay` 列表（可单条目删除/点击重播）。

### 17.3 播放统计（右上角「统计」按钮 → `#statsOverlay`）
- `localStorage('aria_play_stats')`：`{totalPlays,totalMs,songs{},artists{},days{}}`；主界面 5s 定时器 `window.recordPlayStats(dt)` 累计时长，累计 ≥30s 记 1 次播放。
- 展示：4 个 KPI（累计播放/收听时长/听过歌曲数/歌手数）+ 常听歌曲 Top8 + 常听歌手 Top8 + 近 7 日收听时长条形图。

### 17.4 EQ 分享码（均衡器面板「分享码 / 导入」按钮）
- 编码：`'AriaEQ1.' + base64(encodeURIComponent(JSON.stringify({v:1,g:eqGains,p:preset})))`；`navigator.clipboard` 失败回退手动拷贝提示；导入时 `prompt()` 粘贴 → 解码 → `applyEqGains`。

### 17.5 响度归一化
- `90-eq.js initEqAudioGraph()` 在 EQ 串后、输出前插 `DynamicsCompressor`（threshold -22 / ratio 3.2 / knee 8 / 温和压缩），不同音源响度更一致（无 UI 开关，固定启用）。

### 17.6 歌单批量操作
- `130-playlists.js renderPlaylistDetail`：详情页「播放全部」旁新增「多选」按钮 → 编辑模式显示每行勾选框（`globalThis.plMultiEdit/plMultiSel` Set）→ 按钮变「删除选中(N)」（倒序 splice + savePlaylists），编辑模式下禁拖拽排序。CSS 见 `rankings.css`（`.pl-multi-cb` / `.pl-edit-on`）。

### 17.7 桌面歌词增强（主题色跟随）
- `250-desktop-lyrics.js` 推送 payload 增加 `themeColor`（主界面 `--theme-color` 计算值）；`lyrics.html` 经 `applyTheme()` 把主题色应用到逐字高亮 `--dtk-hl` 与光晕 `--dtk-hl-glow`（默认回退青蓝 #7cd7ff）。

### 17.8 其它相关
- 搜索端（`150-search-engine.js`）移除「静默切酷我」：QQ/网易/酷狗 搜索无结果时明确提示（`QQ音乐服务暂时不可用(503)…可尝试切换音源`），不再混入其它源的结果。
- 播放退回链统一为 **当前歌曲源 → QQ → 酷狗 → 网易云 → 酷我（去重）**，见 `135-crossfade.js handlePlayFailure` 与 `175-track-index-online.js` 跨源兜底（移除咪咕/聚合）。

### 17.9 新增文件
- `web/src/app/258-rankings.js`（榜单/历史/统计/EQ分享码，已在 `index.js` 注册）
- `web/src/styles/rankings.css`（榜单/统计/批量操作样式，`index.html` 引入）
- `server.py` 新增 `_handle_rank`（`/api/rank/{qq,kugou,ncm}`）

---

## 18. 交互细节增强批次（2026-08-29 第二轮）

### 18.1 毛玻璃输入/选择弹窗（`window.showGlassPrompt` / `window.showGlassPick`，258-rankings.js）
- 统一毛玻璃规范（`.gp-modal`：`rgba(24,26,34,.82)` + `blur(40px)` + 圆角 16 + `modalIn` 动画），替代浏览器原生 `prompt`。
- 接入场景：
  - **新建歌单 / 保存当前队列为新歌单**（`140-playlist-ui-events.js` 的新建与保存队列按钮 → showGlassPrompt 命名，替代原「歌单上方新建输入框」）
  - **EQ 分享码导入**（`258 importEqShareCode` → showGlassPrompt）
  - **EQ 保存为自定义预设**（`90-eq.js` 的「保存」按钮 → showGlassPrompt → `window.saveEqPreset(name)` 写 `localStorage('aria_eq_custom')`；`buildEqPresets` 合并渲染内置+自定义；`applyEqPreset` 兼容自定义）
  - **歌单合并**（`window.mergePlaylistInto` → showGlassPick 列出其它歌单 → 去重合并歌曲）

### 18.2 榜单两级交互（最终形态）
- 榜列表 = 封面宫格（`.rank-board-grid`），点榜 → 返回条（`#rankNav`）+ 普通歌单样式歌曲列表（`.result-item` 行式 + 序号）。酷狗全量 100 首、QQ 每榜前几首、网易榜单目录/歌曲依赖接口连通性。

### 18.3 最近播放记录前置
- `175-track-index-online.js` 在 `currentSongData` 赋值（设 audio.src 前）即 `window.recordRecentPlay`，`135-crossfade.js` 本地直链也能记录 —— 不再依赖 `play()` 成功（自动播放策略挂起也不漏记）。

### 18.4 AI 情感词即时显示
- `200-settings-panel.js`：第一路情绪结果清洗完成后立即 `globalThis.aiEmotionWords=...` + `applyEmotionWordColors()` 着色歌词。蒙德里安排版已改程序化本地生成（proceduralLayout，同步零等待），原「第二路 LLM 排版请求」已移除。

### 18.5 歌单批量下载 / 合并
- 歌单详情操作行新增「批量下载」「合并到...」：
  - `window.batchDownloadSongs`（258）：逐首 `fetchPlayUrlForPreload` 取直链 → fetch Blob（失败走 `/proxy`）→ 触发浏览器下载，串行 400ms 间隔 + 成功/失败统计。
  - `window.mergePlaylistInto`：showGlassPick 选目标歌单 → 去重（`key=source:id`）合并 → `savePlaylists`。

### 18.6 桌面歌词增强：情感词颜色
- 工具条新增彩色切换按钮（`#tEmc`，状态存 `localStorage('aria_dtk_emcolor')`）。
- `250-desktop-lyrics.js` 推送 payload 增加 `emColors`（由 `aiEmotionWords` 构建 {word:color}，≤120 条）与既有 `themeColor`；
- `lyrics.html`：`renderState` 缓存 `emColors`；`wordHTMLs` 命中情感词时着色 `.stroke` 底色（高亮 fill 不变）；启动/切歌即应用；`#tEmc.on` 高亮态。

### 18.7 本轮其它
- 播放统计与最近播放窗口统一为 640 宽 `search-modal`（与搜索一致）。
- 榜单/统计/最近播放的 JS 错误清零（`258-rankings.js?v=3` 模块版本推进）。

---

## 19. 「浏览器手动访问能成、应用内容易失败」诊断（2026-08-30）

### 19.1 结论（三层根因）
1. **付费墙曲目（Bad Apple 等热门 VIP）**：实测该曲在**所有免费下载接口全部被挡**——vkeys `code=110000`、ygking 空、nki、tang `no song_play_url`、xcvts `-7`、moeyao 空、official GetVkey `no purl`、酷狗 `getdata status=0`、酷我 VIP。属接口层限制，任何客户端都无法经免费接口取完整直链；应用已自动「酷狗→网易→酷我」跨源兜底，但兜底源同为免费生态同样受限。**浏览器手动"能成"的 URL 多为其它非 VIP 歌曲、或 QQ 官方网页的登录态资源（应用无法用 API 等价复现）**。
2. **限流导致普通歌也时好时坏（已修复）**：解析池竞速阶段会**并发**打 vkeys 的多个 quality（q14/q10/q9/q11）+ 多源并发请求，免费 API 秒级配额被瞬间打满 → 空数据/503 → 失败后又把源计入 health 冷却（连续失败≥3 冷却 120s）→ 表现为"应用内容易失效、且一段失效后更难恢复"。
3. **stale mid**：收藏/最近播放中的历史 mid（如 `003e7GKq43tG7b`）可能已不在 vkeys 当前识别集合（实测重新搜索得到 `000IgbHA3wMDAR`）——搜索来源不同导致同名不同 mid，历史条目复用旧 mid 时解析失败。

### 19.2 本次修复（qq_resolver.py / 175-track-index-online.js）
- `qq_resolver.py`：新增 `_LOCK_VKEYS/_LOCK_YGKING` 同源 RLock 串行（同一时刻每源仅一个请求）；`_p_vkeys/_p_ygking` 失败重试 1 次（间隔 0.35s）抵抗瞬时限流。
- `175-track-index-online.js`：ygking `code=0 且 data 空` 时不再立即跳过全部音质，改为 0.5s 后重试一次（`retriedYgk`）再放弃。
- 验证：Bad Apple 修复后仍 all_providers_failed（确认是付费墙个案，非应用缺陷）；限流类随机失败已通过串行+重试缓解。

### 19.3 排查手法（下次可复用）
- `python -c "import qq_resolver as q; r=q.resolve('<mid>', dur=<s>, quality='flac', skip_cache=True); [print(t['provider'], t.get('ok') or t.get('err'), str(t.get('ms'))+'ms') for t in r.get('tried',[])]"` 逐源看失败原因。
- 浏览器手动对比时注意：手动访问 URL 需与应用同 mid 同参数，否则无对照意义；解码 `vkeys code=110000` = 该 mid 免费接口不可取（VIP/下架）。

---

## 20. 自建音乐服务（酷狗 / QQ / 网易云）（2026-09-05；汽水曾于 2026-10-03 接入，后于 v3.0.0 下线）

### 20.1 定位与原则
- 以 Node 副进程跑各自音乐 API server（后端镜像），由 `server.py`（`/api/selfhost/*`）统一托管与代理。
- **登录态优先、未登录回退**：扫码/手机号登录后（token/cookie 存副进程进程内存 + `cache/selfhost_login.json`），搜索 / 歌词 / 播放优先走本机自建接口并回落免费源池；**任何否定分支（未启用/未登录/离线/失败）一律回退现有免费源池，不动旧逻辑**。
- 默认关闭（`localStorage('selfhost_prefs').enabled.*` 默认 false），开启后才参与取链，安全默认。

### 20.2 平台与端口
| 平台 | vendor 目录 | 端口 | 启动 | 未登录时播放 |
|---|---|---|---|---|
| 酷狗 | `_eval/KuGouMusicApi`（MakcRe 概念版 lite） | 3100 | `node app.js` | 无（需 token） |
| QQ | `_eval/qq-music-api-node`（sansenjian） | 3200 | `node node_modules/tsx/dist/cli.mjs src/app.ts` | 无（`getMusicPlay` 强制登录态） |
| 网易云 | `_eval/NeteaseCloudMusicApi`（`nooblong/NeteaseCloudMusicApiBackup` fork，官方仓库已被举报下架） | 3201 | `node app.js` | 无（日推 `/recommend/songs` 通常需登录） |

> 网易云官方主仓库 2023 前后被举报下架；本项目用活跃 fork `nooblong/NeteaseCloudMusicApiBackup`（其 GitHub 原始 URL 全小写会 404，正确为 `NeteaseCloudMusicApiBackup`）。

> 汽水（3300 / `ly-music-source`）已于 v3.0.0 整体下线（§20.8 保留为历史接入档案）。

### 20.3 后端 `server.py` / `selfhost_service.py`
- 新模块 `selfhost_service.py`（纯标准库）：`ensure_running(name)` 惰性拉起副进程（校验 Node、等端口、幂等）；`status_all()`；登录 `get_login_qr(name)` / `poll_login(name,key)`；通用代理 `proxy_request(name,method,path,body)`（qq 自动注入 `cookie=`；kugou 自动注入 `token&userid`；netease 自动注入 `Cookie` 头，并支持回读 Set-Cookie 供扫码用）。
- 路由（`server.py::_handle_selfhost`）：`GET /api/selfhost/status`（顶层，聚合+lazy拉起）；`/api/selfhost/<plat>/qr`、`check`(POST body {key})、`logout`(POST)、`proxy?path=<urlencoded 上游路径+query>`。副进程异常/未 vendor 均安全降级为 JSON 报错，不阻塞主服务。

### 20.4 登录与日推端点
- **酷狗**：`/login/qr/key` 取码（`data.qrcode`=key、`data.qrcode_img`=img）；`/login/qr/check?key=` 轮询，成功判据 `data.status==4` 且带 `token/userid`。
- **QQ**：`/getQQLoginQr`→`{img,ptqrtoken,qrsig}`；`/checkQQLoginQr?ptqrtoken=&qrsig=` 轮询，成功 `data.isOk` + `data.session`（完整 cookie 键值字典，拼回 `cookie` 串）。播放端点 `GET /getMusicPlay?songmid=&quality=&cookie=`，`cookieRequired:true`。
- **网易云**：`/login/qr/create?key=<uuid>` 返回 `data.qrurl`（备份版不含图，`selfhost_service._netease_qr_img()` 用 python `qrcode` 把 qrurl 编码成 PNG dataURI），同时 Set-Cookie 一份会话临时 cookie 存 `_STATE[name].tmp`；`/login/qr/check?key=<uuid>` 带临时 cookie 轮询，成功判据 `code==803` 并取响应的 **Set-Cookie** 作为正式登录态（多段拼成 `k=v; k=v`）。登录态靠 Set-Cookie 传递，未登录时 `status_all.loggedIn=false`。播放/日推/proxy 自动以 Cookie 请求头注入。网易云登录图渲染依赖 python 第三方库 `qrcode`(+Pillow)，已装于用户 site-packages；缺失时退回 `data.image/png`→qrurl 文本。
- 日推端点：网易 `/recommend/songs`、酷狗 `/everyday/recommend`、QQ `/getDailyRecommend`（QQ 另有 `/getPersonalRecommend` 猜你喜欢）。全需对应平台已登录。
- 登录态寿命：QQ 逆向登录态无标准 refresh_token，通常几小时~数周被风控/服务端吊销；**掉线不可静默续期，需重新扫码**。实现上靠 `/api/selfhost/status` 标记 loggedIn=false + 播放回退免费池兜底，避免一次掉线卡死 QQ 播放。

### 20.5 前端接入
- `web/src/app/selfhost-settings.js`：设置页「自建服务」Tab（`settingsSchema` 与 `settingsNav` 托管，含 `#selfhostQrOverlay` 登录弹窗）。当前为三平台卡片（酷狗 / QQ / 网易云；v3.0 已移除曾短暂接入的汽水，保留「每日推荐来源」下拉与上游接口参数自定义）。登录弹窗：`/qr` 取码 → 每 2s `/check` 轮询 → 成功写状态并刷新。
- `web/src/app/selfhost-runtime.js`：`selfhostQQPlayUrl(mid,quality)`（**步骤0** 插到 `175-track-index-online.js` QQ 解析最前，`enabled+loggedIn` 才走，失败落回原链，且需 `checkAudioUrlPlayable` 复验）；`dayRecommend()` 归一化三家日推为 {song,singer,id,source}。
- `web/src/app/258-rankings.js`：新增 `openDailyRecommend()`（复用榜单弹窗 `renderSongs` 渲染成普通歌单列表），右上角 `#openDailyBtn` 触发。

### 20.6 改动文件清单
- 新增：`selfhost_service.py`、`web/src/app/selfhost-settings.js`、`web/src/app/selfhost-runtime.js`
- 修改：`server.py`（import + `do_GET/do_POST` 分支 + `_handle_selfhost`）、`web/index.html`（Tab 按钮 + 区块 + QR 弹窗 + `#openDailyBtn`）、`web/src/app/200-settings-panel.js`（import + selfhost 分支）、`web/src/app/175-track-index-online.js`（步骤0 QQ 自建优先）、`web/src/app/258-rankings.js`（日推）

### 20.7 已知边界
- 酷狗/QQ/网易云三家扫码登录均需真实账号方可端到端完整验证（取码/轮询逻辑已通，扫码授权与高音质/日推需你实测一次）。网易云登录图渲染依赖 python `qrcode`(+Pillow)，若换机器需 `pip install --user qrcode[pil]`。
- 自建服务依赖本机 `node`（≥18）；副进程在 server.py 退出后被孤儿但端口保持占用，重启 server 时 `ensure_running` 会探测复用，不会重复拉起。
- `_eval/` 目录仅为验证期目录，正式版可将 `_SERVICES[].dir` 指向 `vendor/<repo>` 稳定路径。

### 20.8 汽水音乐（历史存档：2026-10-03 接入，v3.0.0 已整体移除）
> 2026-11-19（`v3.0.0`）：已移除 `_SERVICES['qishui']`、适配层 `scripts/qishui-server.mjs`、搜索/日推/歌单入口及相关测试，自建服务收口回三平台（酷狗 / QQ / 网易云）。以下为历史技术记录。

上游曾是 npm 库 **`ly-music-source`**（GPL-3.0-only、零依赖、纯 ESM），不是可 `node app.js` 起的服务 → 多了一层 HTTP 适配层 `scripts/qishui-server.mjs`。

- **适配层为什么在 `scripts/` 而不在 `_eval/`**：`.gitignore:19` 把整个 `_eval/` 排除了，我们自己的代码放进去会丢。库本身仍按 npm 惯例放 `_eval/qishui-music-api/vendor/node_modules/ly-music-source/`，由 `setup-vendors.bat` 第 5 节 `npm install ly-music-source@0.1.0` 重建。副进程 cwd 仍是 `_eval/qishui-music-api`（项目根下恰好两层），所以回环守卫的 `--require ../../scripts/vendor-loopback-guard.cjs` 相对路径推导与另三家一致（`selfhost_service.py:270`）。
- **能力边界（逐条实测，非推断；2026-10-03 curl 实跑）**：
  | 能力 | vendor 方法 | 上游端点 | 匿名可用 | Aria 是否已接 |
  |---|---|---|---|---|
  | 搜索 / 建议 | `searchSongs` / `searchSuggestions` | `/luna/pc/search/all`、`/sug` | ✅ | ✅ 搜索源按钮 |
  | 逐字歌词 | `getLyric` | `/luna/pc/track_v2` | ✅ | ✅ 卡拉 OK 高亮 |
  | **日推（推荐流）** | `getSongFeed` | `/luna/pc/feed/song-tab` | ✅（实际可用） | ✅ 每日推荐第 4 个 tab |
  | **我的歌单** | `listUserPlaylists` | `/luna/pc/me/playlist` | ❌ 需登录 | ✅ 歌单页自建入口 |
  | 歌单详情 | `getPlaylist` | `/luna/pc/playlist/detail` | ✅ | ✅ 同上（点卡片进曲目） |
  | 播放 | `resolve` | 加密字节解密 | ❌ 需登录 | ✅ `/stream` + 跨源兜底 |
  | 用户资料 / VIP | `getProfile` / `getMembership` | `/luna/pc/me` | ❌ | ✅ 仅供 `/status` |
  | **排行榜 / 榜单** | **无此能力** | **无对应端点** | — | ❌ **接不了**（见下） |
- **汽水没有「榜单」可接**：库的公开能力表（README「Capabilities」）只有 Search / Library / Catalog / Comments / **Discovery** / Playback 六类，`Discovery` 仅 `getSongFeed`、`getRelatedSongs`、`dislikeTrack` —— 全库 grep `chart|toplist|ranking|billboard` 零命中，端点清单里也没有任何榜单路径。所以榜单页的 `RANK_SRC_ORDER` 保持 `['qq','kugou','netease']` **不动**：**不是漏接，是上游没有这个东西**。若将来要做，只能用 `/feed` 或歌单搜索拼一个「热门」视图 —— 那属于自造语义，需产品决策，不该默默塞进"榜单"。
- **「我的歌单」未登录必须显式报错**：vendor 内部 `ctx.requireCookie()` 抛 `UNAUTHENTICATED`，适配层经 `fail()` 转成 **HTTP 200 + `{ok:false,code:'UNAUTHENTICATED'}`**。前端 `shProxy` 只在非 2xx 抛错，所以 `selfhostPlaylists('qishui')` **必须显式判 `d.ok === false`**，否则会渲染成「该账号暂无歌单」——用户以为账号是空的，根本不会去登录。`tests/test_qishui_source.py` 第 6.7 节用打桩把这条钉住。
- **日推失败不能说「去设置里启用」**：汽水没有平台开关（`selfhostEnabled('qishui')` 恒真），它失败只可能是本机副进程没起来 → 提示走「本机汽水服务未就绪」这条独立分支（`258-rankings.js` `loadDailyList`）。
- **取链形状与其它平台根本不同**：vendor `resolve()` 返回解密后的字节，`/stream` 直接回 `audio/*` 流（含 Range）。前端拿到的仍是一个普通 URL（`http://127.0.0.1:3300/stream?id=..&quality=..`）→ 走原有 `getStreamCachedAudioUrl` → `/api/audio/stream`（Range + 磁盘缓存）链路，**播放链一行未改**。
- **登录态归属**：会话在 vendor 侧（`_eval/qishui-music-api/.session.json`）。Python 的 `_STATE['qishui'].cookie` 只是自编标记串 `qishui-session`，**从不注入任何请求** → 不能沿用「cookie 非空即已登录」，`status_all()` 改为问 vendor `/status`（`_qishui_login_snapshot`，20s TTL 挡前端 5s 轮询）。
- **歌词**：vendor 给的是**逐词** `type:'word'` 行式（`{timeMs, text, words:[{timeMs,text}]}`），经 `qishuiLinesToKrc()` 拼成 KRC 文本再交 `parseKrc()` —— 刻意复用酷狗那条链，下游 `parsedList` 形状字节级一致，渲染层零分支。
- **无启用开关、无 Cookie 输入框**：汽水的搜索源与播放都只有本机这一条路，开关盖不到任何分支；会话由 vendor 落盘，粘 cookie 无从注入。摆一个按了没反应的开关 / 填了必失败的输入框是误导。
- **无公网兜底**：汽水没有匿名公开搜索接口（第三方站实测见 `scripts/probes/qishui-source-probe.py`：BugPk ✓ / Star API △降级 / 灰狐 ✗SSL / nonebot ✗405 / 云智 △要 token）。因此搜索失败**明确报错**「汽水搜索暂无结果（需本机自建服务在线）」，不像 QQ/网易那样静默换源。
- **回归**（三层，共 68 项，全绿）：
  - `tests/test_qishui_source.py` —— 前端端到端 **45 项**（真 chromium + 真 server.py；无 vendor 的机器上自动走「明确报错」分支，所以 CI 也能真跑）。其中第 6.5 节用 fetch 打桩驱动扫码弹窗、第 6.7 节打桩驱动「我的歌单」的未登录分支 —— 这两条**不依赖 vendor 存在**，CI 上是真断言。
  - `tests/js/test_qishui_adapter.js` —— 适配层 HTTP 契约 **8 项**（临时目录造一个假库 `ly-music-source`，把真实适配层进程拉起来，钉住 `/feed`、`/playlists`、`/playlist` 的出参形状与「业务失败 200 / 未知路径 404」的语义分界）。**这份是必需的**：`_eval/` 被 gitignore，CI 永远没有真 vendor，只靠 e2e 打桩等于端点契约无人看守。
  - `tests/python/test_qishui_login.py` —— Python 侧登录态分支 **15 项**（离线，无需 vendor）。
- **仍未做**：扫码登录后的播放端到端需真实汽水账号实测一次（当前只验到「未登录 → 跨源兜底」）；`_eval/` 下 `.session.json` 属敏感文件，勿入库。

### 21. 2026-09 更新（榜单/自建服务/歌单统一/桌面歌词）

- **QQ 用户资料链路 TLS 风控**：c6.y.qq.com 按 TLS 指纹拒绝 node axios(code:1000)；_eval/qq-music-api-node/src/services/apis/user/getUserPlaylists.ts、getUserLikedSongs.ts 改用 undici etchWithTimeout；controllers/getUserLikedSongs.ts 必须 
esolveRequestCookie 传 cookie。
- **QQ 歌单/曲目**：vendor 响应包 {response:...} 需解包（getUserPlaylists→response.data.playlists；getSongListDetail→response.cdlist[0].songlist 无 data 层）。«我喜欢的歌»= getUserLikedSongs 的 info.id → getSongListDetail 拉全量（606首），前端 
ormQQTracks 归一化，selfhostPlaylists('qq') 把喜欢卡片 unshift 进列表。
- **QQ 日推**：个性化日推模块(web_srf_svr 等)对微信联邦账号 500003 不可用 → dayRecommend('qq') 回退「热门歌单聚合」(getSongLists categoryId=10000000&sortId=5 → 逐单 getSongListDetail 跳过下架空单 → 去重 cap 60)。
- **QQ 榜单**：getRanks 只为前 3 首带 cover → server.py _rank_fallback_qq 用 albumMid 拼封面；榜首卡片显示 listen 人气（替代误导性 3 首预览计数）。
- **酷狗收藏/歌单**：playlist/track/all 参数键是 id（非 global_collection_id），响应在 data.songs；歌名/作者从 
ame="作者 - 歌名" + singerinfo 解析；card count 用 count/m_count；«我喜欢的歌»=默认收藏(is_def=1)。
- **网易云 uid**：登录/恢复后 uid 空时 status_all 经 _probe_netease_login 用 /login/status 探测（60s 缓存），失效则 loggedIn=false 引导重登；_fetch_netease_uid 重试 3 次。
- **歌单页整合自建歌单**：130-playlists.js 
enderPlaylistsView 顶部顺序「当前播放→历史播放→本地音乐→网易云→酷狗→QQ→用户歌单」，平台项仅登录平台显示；
enderSelfPlatList/renderSelfPlatSongs 复用 rank-board-grid/result-item/play-all 组件；返回钩子 window.__playlistBackHook（140 返回键优先调用）。
- **榜单滚动联动**：榜宫格与榜内歌曲共用 #rankList → 视图切换时 
esetRankScroll() 重置 scrollTop；setRankNav 同时控制 hidden/display；openRankings 不再手动显示 rankNav。
- **自建收藏**：259-selfhost-favorites.js 增加 localStorage 缓存(5min，秒开+后台刷新)、播放全部/加入播放队列/收藏按钮；打开时重建平台 tab 修错乱。
- **播放统计**：
ecordPlayStats 每次上报即落盘（此前 <30s 不保存导致近7日/累计 0s）。
- **桌面歌词**：lyrics.html #tEmc.on 背景跟随主题色 --dtk-hl(color-mix)；情感词颜色只出现在扫过的 fill 层（stroke 不再提前上色，随进度渐进出现）。
- **点击歌词跳转**：100-cover-background.js 点击行改为单次 0.35s 平滑滚动 + 交由 timeupdate 驱动高亮，避免双动画反向跳变。
- **UI 收敛**：删除右上角自建服务按钮(openSelfHostBtn)与上传按钮(loadMusicBtn)（上传改走歌单页本地音乐入口）；歌单批量按钮 align-items:center 压缩高度；自定义主题色 checkbox；多选编辑「全选/全不选」；退出歌单自动退出编辑；编辑模式点歌曲卡片仅勾选不切歌。
- **打包分发**：见 docs/打包分发方案.md（PyInstaller + 便携 node + Tauri externalBin 路线 A/B）。
### 22. 2026-09-07 会话：网易云登录态根因三连修复 / 歌单缓存渲染 / 绿色版打包落地

- **网易云扫码「提示登录成功但返回仍显示未登录」根因（三连）**：
  1. `/login/status` 的 vendor 响应包 `data` 层 `{data:{code,profile}}`，原解析只取顶层 → 增加 `_extract_netease_profile()` 兼容两层；
  2. **cookie 含 Set-Cookie 属性段**（`Max-Age=..; Expires=..; Path=..` 原样拼进登录态串），网易云官方接口收到即判定未登录 → 新增 `_sanitize_cookie_str()` 清洗（只留真实 `k=v`），入库点全接：`_poll_netease`/`login_netease_account`/`set_cookie`/`_persist_login`/`_restore_login`（旧数据自动迁移）；
  3. **`_sanitize_cookie_str` 定义在 `_restore_login()` 调用之后** → NameError 被 except 静默吞掉、整个登录态不恢复 → 函数已上移模块顶部（该坑的教训：模块初始化期调用的函数必须定义在其之前）。
- **网易云带登录态的业务请求一律附加唯一 `_t`**：vendor apicache(2min) 按 URL 缓存且不含 Cookie 头，登录前缓存下的 /login/status/歌单响应会被复用 → `_proxy_raw` netease 分支自动 `path_and_query += _t=now_ms()`。
- **自建服务设置页重复控件**：`initSelfhostSection` 并发调用时两个 `getStatus()` 回调都会 append 一组控件 → 加模块级 `_selfhostRenderId` 令牌，过期回调直接 return。
- **播放统计 0s**：`recordPlayStats` 把秒当 ms 存（fmtMs 按 ms 展示 → 恒 0）+ 定时器要求 audio 已就绪才启动（加载顺序导致永不启动）→ 统一毫秒存储 + 无条件启动 tick（audio 就绪后自动接管，dt 钳制 0<dt<30）。
- **标题栏颜色不跟随背景**：`updateBrandColor()` 只在 Tauri 的 `initDesktop()` 内运行，浏览器模式从不启用 → 上移到 240-titlebar.js 顶层 IIFE（两模式都 700ms 同步 --titlebar-fg）。
- **本地音乐播放/封面全部失效**：server.py 静态根固定 `web/`，`/local_music/` 从没被映射（404）→ do_GET 新增 `/local_music/` 两层路径显式映射（带路径穿越防护），音频 206/封面 200。
- **歌单视图打开慢/返回要加载**：`renderPlaylistsView` 渲染前强制 await 两个网络请求 → 改为同步渲染（用缓存/乐观状态）+ `_refreshPlaylistDynamic()` 后台刷新（本地计数、三平台登录态 `selfPlatMetaCache`，seq 防竞态）；`renderSelfPlatSongs` 抽 `_renderSelfPlatSongsList()` 支持缓存即时渲染；`LocalMusicManager.getLocalSongs()` 加 8s 缓存（上传/删除后 invalidate）；本地列表无封面歌曲异步走 `/api/cover` 补封面（`_asyncFillLocalCovers`，会话去重）。
- **绿色版打包（落地）**：明细见 docs/打包分发方案.md「已落地」两节；坑包括 PyInstaller frozen 路径（`_PROJECT_DIR=os.path.dirname(sys.executable)`）、`_find_node()` 三级解析（ARIA_NODE → runtime/node.exe → PATH）、QQ vendor 去 npx（`node node_modules/tsx/dist/cli.mjs src/app.ts`）、zip 中文目录名乱码（改用 ASCII `AriaPortable`）、vendor `.git`/嵌套目录进包（复制时必须 `-Recurse` 且校验 tsx/express 存在）、server.exe 静态根多候选回退 + 启动自检、bat 完整性预检（全 ASCII）。

---

## 21. 歌词视觉大版本批次（2026-09-16 ~ 09-19）

### 21.1 新增视觉模式：霓虹 Neon Sign（已退役）

> 2026-10-11：该模式早已从样式选择器下线，本轮删除了不可达的引擎代码
> `web/src/core/visualizers/NeonVisualizer.js`，并把 `styles/neon.css` 从 `index.html` 摘链留档。
> 以下为模式的设计记录（历史存档，读时注意代码已不在）。


- **隐喻**：深夜街角灯牌——未唱的字是熄灭灯管（单线轮廓），唱到逐字「通电」（电流闪烁 → 灯色内芯 + 辉光），段落情绪定灯色（`NEON_BY_KIND`）与功率（`--neon-halo` 四档）。
- **单线灯管渲染（关键技巧）**：`-webkit-text-stroke` 是沿字形轮廓的双侧描边（每笔画内外各一线，像空心美术字）——**`paint-order: stroke fill`** 让粗 stroke 垫底、fill（舞台底色）盖掉其内半 → 只剩沿字形外扩的环形单线；fill 用底色让字形本体隐入夜色。不支持 paint-order 的旧内核无害回退双轮廓。
- **店招巨物 SVG `<text>` 化**：SVG 才有 `stroke-linejoin/linecap: round`（真圆角灯管折弯，CSS text-stroke 无 linejoin）；viewBox(100×26) 等比缩放 = 巨物字号自适应免费获得；`fitGiant` 用 `getBBox()` 度量（viewBox 用户单位）宽度自适应 + 与版心矩形相交检测（×0.85 缩 12 级，仍相交整块隐藏——正文可读性优先）；lit 发光用 CSS `drop-shadow` 链（SVG filter 的 feDropShadow 颜色吃不到 CSS 变量）。
- **底层架构与活字同源**（独立副本防耦合）：buildUnits 词元切分 / 字符状态机（每帧只切 class）/ A/B 双牌交叉淡入 / whenSettled 字体就绪门 / fitBody + checkOverflow 自愈 + maybePreRenderNext 隐藏测量层。
- **词间空格修复**（Neon/Letterpress 的 buildUnits 同步）：网易 YRC 三参排布、预览合成词元的词元文本不携带空格 → 以 `line.original` 为基准游标对齐，词元间被吞掉的空白补成空格单元；词元自带前后空白 trim（防双空格）。

### 21.2 新增视觉模式：活字 Letterpress（`LetterpressVisualizer.js` + `styles/letterpress.css`）

- **隐喻**：深夜印刷台——纸页压印，未唱字无墨、唱到逐字压印显墨；30 款版式池按段序轮换；纸色（bright/neutral/dark 三系九变体）随段落 kind 变化。
- **英文歌纸色修复**：`classifyScene` 的 lift 判据原按「去空格字符数/秒>2.5」，英文行字符数是中文 3~5 倍 → 几乎全误判 lift（白亮纸）。改为**语言归一化密度**：CJK 每字 1 单元 + 拉丁连续串（词）1 单元（`lyricSceneGrouper.js`）。
- **英文歌 hero 兜底**：heroOfLine 原只挑最长 CJK 片段 → 英文歌整首无店招巨物；纯拉丁行取最长词前 6 字符（Letterpress/Neon 同步）。

### 21.3 PV 构图池规律化（`shotProfiles.js` + `PVLyricLayout.js`）

- **病灶**：方向按 `ARCHETYPES[sIdx%4]` 轮换、构图按 mood 池序号轮换——两套独立周期，用户感知「没规律」。
- **新制（参考实现 sonnet/tempera 对齐）**：方向是构图自身属性（orientation 由 region 宽高比 ≤1.15 自动派生，vertical 7 / horizontal 55）；选取走 `pickShotProfileV2`：语义分池（kind→moods）→ 竖排长度闸门（全行 ≤45/24 字符才允许竖排页）→ FNV-1a 哈希定起点 → `chooseShotWithoutRepeat` 跳过上一页。同一首歌重播版式序列完全一致。
- **hero 竖柱特权**（上游参考项目 editorial 变体 4）：仅横排页 + 内容哈希 1/3 页（`hashShotSeed('pillar:'+seedText)%3===0`）→ hero 词块竖排大字（`_assignBlockStyles` 第 8 参 `heroPillar`），support 保持横排；CSS `.pv-scale-hero.pv-vertical-block` 字号降档 0.62x 防爆高；拉丁 hero 自动走 pv-latin-sideways 整词侧躺。
- **行间错落**（参考实现 sonnet：确定性交替微偏移非随机）：`pv-poster-line` 挂 `--pv-line-shift`（±10/18/26px 按行序交替），CSS `position:relative + left` 不影响 wrap 布局流。
- **构图一致性与 region 消费**：PVRendering 105-123 行把 shot.region（cx/cy/w/h/align/rotation/fontScale）+ enter + handoff 全部落到 CSS 变量与 rotate 属性。

### 21.4 蒙德里安模板化 v2（`TunnelEngine.js` + `tunnelEngine/mondrianTemplates.js`）

- **v2 满屏色板（用户两轮「不如 上游参考项目 / 还是丑」后的对照重做）**：参考实现 tempera 的画面
  是 2~5 块大面积 **近实心 tone 平板铺满整屏**（alpha 0.94~0.96）+ ink 接缝线 + 4 档明度
  阶梯（`TEMPERA_TONE_STOPS`）——旧版「深色底上飘半透明小块」的架构本身就是杂乱来源。
- **手工预设布局表**（`mondrianTemplates.js`，替代程序化随机切割）：12 幅 × 七族——
  duo（52/48 对分+接缝）/ quad（四象限+双缝+对角同色）/ pillarGap（双暗柱夹中央亮槽，
  歌词安全区）/ stair（底板+对角四阶梯渐深）/ checker（棋盘对角同色）/ corner（角部
  体量）/ band（三带）。每幅都是设计过的固定几何；色板 3 步长轮换保证相邻不同色系。
- **tone 阶梯派生**：`tonesOf()` 把莫兰迪色板压暗为 4 档（shade 0.86/0.72/0.55/0.38），
  tone1 亮档只出现在边缘（白字歌词排版居中，可读性约束）；接缝 ink = shade 0.22。
- **块 alpha 近实心**：`_normMosaicBlock` 收敛改 [0.86, 0.96]，渲染保底线 0.86。
- **切换粒度**：cacheKey 按 groupId（句组，2~4 句一幅）——原按 sectionId 一段 40s 才换。
- 旧版 generateMondrian 随机切割 / families / FAMILY_PLAN 约 220 行已删除
  （v1 的 scatter 散砖、半透明收敛均为过渡方案）。回归 `.workbuddy/test_mondrian_tpl.mjs`
  10 项全过；v1 的「切换不连贯」与「按段落太懒」两个反馈分别由块池 transition 与
  groupId 粒度解决。
- **重入孤儿节点修复（蒙德里安概率性无背景的根因，2026-09）**：`220-shortcuts-viewmode.js`
  切回隧道模式时对**复用实例**无守卫再 `init()`（L864），init 里 `viewContainer.innerHTML=''`
  丢弃整个图层树，但 `_mosaicBlockPool/_mosaicBgEl` 等仍指向旧图层孤儿节点——背景样式
  全刷在不可见 DOM 上（首进正常、退出重进必现）。修：init 重建图层处同步置 null 全部
  绑定 DOM 的蒙德里安运行时状态（池/背景元素/装饰层/`_lastMosaicFamily/_lastBgCacheKey/
  _currentMosaicPattern/_currentMosaicEdges/_lastPatternBlocks`），消费点均有哈希兜底。
  回归：`tests/js/test_mosaic_reinit.js`（源码级断言锁定不变量，node 无 DOM 环境跑不动引擎本体）。

### 21.5 RTL 歌词方向适配（阿拉伯/希伯来等）

- `VisualizerBase.setLyrics` 检测 RTL 语系（正则与 PVRendering 的 pv-is-rtl 一致）→ stage 挂 `vis-rtl` 类；逐字点亮元素按字符串序创建，bidi 重排后视觉自然从右往左点亮——**各视图高亮推进逻辑零改动**。
- `visualizers.css`：vis-rtl 下 neon/lp/dim 版心 `direction: rtl + unicode-bidi: plaintext`；`.vis-rtl .neon-giant-text`（SVG bidi 需显式指到 text 元素）；TunnelEngine 自挂 `tunnel-is-rtl`（不在基类继承链）。
- **PV 横排词块修复**：pv.css 原 `.pv-horizontal-block { direction: ltr }` 硬编码锁死了词块内字符方向（「PV 竖排对横排错」的根因）——pv-is-rtl 下覆盖 rtl。
- 遗留：桌面歌词 lyrics.html（独立页）未适配。

### 21.6 视觉字体竞态修复（启动后字体与退出时不一致）

- **因 A**：boot 时 applyFontFamily 先于 IndexedDB 自定义字体注册 → resolveFontFamily 空表把 custom 键解析成 `'custom_xxx', sans-serif` 死值；视觉容器的 inline `--vis-font-family`（优先级高于根节点）也落错值，而 `__reapplyFontSettings`（=applyAllSettings）只刷根节点不刷容器 → 错值无人纠正。
  修：重放钩子补 `mainVisManager.applySettings(mgr.settings)` + previewEngine `setModeVar`；resolveFontFamily 对 `custom*` 前缀键未命中时回退默认链（210-color-multilang.js）。
- **因 B**：210 注入的 `.player-container *` (0-1-1) 直接命中视觉字符、压过 stage 规则 (0-1-0)，且其 `var(--app-font-family)` 无 fallback → 变量缺失时继承链断到浏览器默认衬线（「启动变宋体」）。修：neon/letterpress 的 stage font-family 加 `!important`。
- **因 C**：190 applyModeSettings 的 fallback 字典缺 neon/letterpress（错用 cover 档），已补齐。

### 21.7 其他

- 设置 → 关于重写：九种视觉/构图池/模板化等功能阐述；作者链接呼出系统浏览器（`initAboutLinks` → Tauri `opener.openUrl`，网页版回退 window.open；Tauri 壳内 `<a target="_blank">` 默认不外开）。
- 预览引擎两处顺手修：previewEngine.setMode 类残留名单补 view-letterpress（活字预览暗底残留）；200-settings-panel 外观 modes 数组补 letterpress/neon（滑杆不实时生效）。

### 21.8 全方位体验升级与Bug修复专场（2026-09-22）

1. **搜索框清空按钮与回退恢复**：
   - 清空按钮内置于 `search-input-wrap` 内部右端，input 获得焦点且有内容、或打字输入时即时显示，点击时不失焦（mousedown 阻止默认行为）；
   - 修复搜索后改动关键词再退格删回原词时既无历史也无搜索结果的 bug（`updateSearchView` 检测到当前源已缓存该关键词但结果区为空时，调用 `restoreCachedSearchResults()` 自动还原已加载的搜索结果）。
2. **歌单列表操作按钮重构为 Icon 按钮**：
   - 自建歌单详情（`renderPlaylistDetail`）、当前播放（`renderNowPlayingDetail`）、自建平台歌单（`_renderSelfPlatSongsList`）及榜单详情（`258-rankings.js`）中的「随机排序」、「批量下载」、「合并到...」等文字按钮全部升级为 34×34px 现代矢量 Icon 按钮，文字统一收纳至 tooltip；
   - 严格保留多选按钮与多选激活后的「全选 / 全不选」和「删除选中 / 完成」文字按钮。
3. **vendor 歌单 AI 分析与新建歌单弹窗统一**：
   - `syncPlaylistHeaderCtxBtns` 与 `batchAnalyzePlaylist` 支持 `selfplat-songs` 视图，来自第三方自建平台的歌单直接开启右上角一键 AI 分析；
   - 新建歌单弹窗替换旧的简陋提示框，与「从链接导入歌单」保持 100% 一致的毛玻璃 `search-modal` 独立模态结构。
4. **OOBE 引导页面重构与美化**：
   - 样式与微动效全面升级：高级毛玻璃遮罩、卡片入场弹出、步骤淡入上浮，步骤指示点进化为 iOS 风格的平滑拉伸胶囊；
   - 流程优化为 4 步核心偏好（视觉模式偏好、性能与 AI 情感词、个性主题色、三平台自建服务与扫码登录），完成时自动应用偏好。
5. **PV 模式焦距与设置滑杆**：
   - `PVEngine` 摄像机运镜引入 `cameraZoom` 焦距倍率，设置面板新增「默认焦距 (镜头特写)」滑杆（0.8x~3.0x，步进 0.1x）；调大后摄像机拉近，单屏仅聚焦两三个词的大字特写，拥有强烈的 folia 长镜头冲击力。
6. **飞入模式海报大字基准重构**：
   - 修复原 `flyinAutoScaleFont` 从未定义 `--font-size` 的 documentElement 读取导致永远回退 24px 的 bug；
   - 重构为基于视口宽度的单行海报大字基准（~5.8vw），真实读取 `userScale`，在 2.00x 下可达 120-150px 巨幕字号，并在长句超出可用高度时平滑自适应收缩。
7. **字体设置与双重 tooltip 清理**：
   - 右上角 AI 分析弹窗继承全局字体设置 `var(--app-font-family)`，输出区移除写死的 monospace；
   - 桌面歌词字体下拉框纳入 `215-multilang-fonts.js` 统一管理，支持用户上传的全量自定义字体；
   - 移除自定义下拉框 trigger 上的原生 `title` 赋值，统一使用 `data-tooltip`，彻底根除浏览器原生灰白系统气泡与自研黑底气泡重叠的问题。
8. **情感词发光性能优化与边缘裁切修复**：
   - 精简发光样式为双层紧凑 text-shadow 并加入 GPU 合成层隔离，词云模式特化为单层轻量发光，彻底消除 3D 摄像机补间时 Skia 持续高斯模糊计算造成的严重掉帧；
   - 扩展 `.lyrics-container` 水平 padding 与负 margin 缓冲区，增加 `.line` 内边距，使行首/行尾发光在 mask-image 内完全展开，不再出现刀切截断。
9. **音质选项卡扩展三平台 vendor 对齐**：
   - 设置-播放-音质选项卡增加「酷狗音乐音质」（标准 128 / 高品 320 / 无损 FLAC / 超高解析），接通 `getKugouPlayInfo` 与播放/下载取链逻辑。
10. **i18n 英语国际化系统**：
    - 新增 `web/src/core/i18n.js`，提供中英双语词典映射与 DOM 智能属性更新；设置-界面增加界面语言切换选项，支持实时中英切换并持久化。

### 21.9 实测回归修复（2026-09-22 晚，上游失联专项 + 体验回炉）

- **QQ/网易云搜索播放挂 = 公网上游集体失联，非代码回退**：curl 实测 vkeys.cn（直连+代理）、ygking、byfuns 全部超时——QQ/网易搜索与取链的公网链全灭，酷狗走独立通道正常。本机自建 vendor（8001 `/api/selfhost/status`）三平台 alive+loggedIn。
- **搜索主通道切自建 vendor**（`150-search-engine.js fetchVendorSearchPage`）：QQ `/getSearchByKey`（`response.data.song.list`，封面用 albummid 拼 `y.gtimg.cn T002R300x300M000`）、网易 `/search`（`result.songs`，duration/1000），统一规范化为 `{id, mid, song, singer, album, cover, interval, source}`，4s 超时、单页 100 首、失败静默回退 vkeys（4.5s）。
- **歌词主通道切自建 vendor**（`musicApi.js fetchVendorLyric`）：QQ `/getLyric?songmid=`（注意不是 `/lyric`，后者 Not Found）、网易 `/lyric?id=`（自带 `tlyric` 翻译行），插入 `fetchLyricWithFallback` 主链最前，命中跳过 vkeys 7s×2 重试；返回 `{lrc, trans}` 与 vkeys 形状一致。
- **「vendor 优先、公网兜底」写入 AGENTS.md 请求链路首条**（2026-09-22 用户确立）：三通道现状=搜索/歌词（本轮 vendor 化）+取链（selfhostQQPlayUrl/selfhostNeteasePlayUrl 本在链首）；酷狗保持公网（其 vendor 搜索接口 2026-09-21 实测 502 参数被拒）。
- **播放链超时收缩**：ygking/byfuns 8s→3.5s（挂掉时 5 档 40s 白等）、175 vkeys 10s→4.5s。
- **外观面板"改了没用"根因链**：滑杆→previewEngine.setModeVar（仅预览）；同步主视图靠 onSettingChange→syncPreviewToMain→applyModeSettings 且仅主视图同模式时应用；**--halftone-size 唯一消费者是废弃的 view-poster** → PV 对空气输出。修：pv.css `.pv-view-container::before` 半调网点层消费该变量（overlay 混合）；PVEngine 去掉 `halftoneSize===6 视为未自定义`。
- **PV folia 化减法**：蓝图网格 0.75→0.16、巨型描边字 0.58→0.15（stroke 1.4px）、几何装饰 0.85→0.32；PV 预设风格按钮行删除。
- **桌面歌词字体修复**：下拉短键（kai/hei/mono…）歌词窗口无法解析 → `250-desktop-lyrics.js resolveDtkFontFamily()` 短键→完整字体栈（custom_* 查 window.customFonts，旧完整串透传），250 persist 与 215 onSelectFont 统一走它。
- **桌面歌词字号实时生效**：lyrics.html `applyDtkSettings()` 尾部补双 rAF autoResize，窗口随字号自适应不再溢出。
- **视觉模式按钮分两行**：`.appearance-mode-segment` wrap + 按钮 `flex-basis 20%`（5/行×2 行）。
- **i18n 扩容**：词表 ~150 条 + 前缀规则（动态拼接句式），覆盖 setting-desc/按钮/弹窗标题/title/placeholder；tab 切换后补跑映射。教训：**翻译含子元素节点用 textContent 会吃掉 `<b>` 计数结构**，先判 children.length。

### 21.10 无显卡虚拟机与软件渲染深度优化（2026-09-23）

- **背景离线预烘焙（Pre-baked Blur & Dim Background）**：无显卡虚拟机或 CPU 软件渲染器下，全屏 `filter: blur(60px)` 配合 `bgSway` 旋转每帧需重新进行巨幅高斯卷积，导致 CPU 100% 占满。新增 `generatePrebakedBlurBackground`：在 128x128 离屏 Canvas 上单次轻量下采样 + 模糊 + 压暗生成 DataURL；在 low/minimal/软件渲染下直接以该图片为背景并将 CSS `filter` 设为 `none`；后续旋转只变换 128px 贴图，极简与软件渲染下彻底关闭动画，彻底解放 CPU。
- **虚拟机显卡硬件识别**：`detectHardware` 补全 `vmware` / `virtualbox` / `vbox` / `qemu` / `parallels` / `svga` / `mesa` 等驱动识别，标记 `isSoftwareRenderer` 并向 root 注入 `is-software-renderer` 类名，自动推荐并锁定低配模式。
- **消除实时动画与巨型滤镜盲点**：流体光斑（`pv-fluid-blob` 70px 模糊）在 low/minimal/软件渲染下全面 `display: none`；进度条 `.progress-bar` 的 `transition: width 0.1s linear` 在低配下关闭，消除每 100ms 的插值重绘；封面悬停大阴影与 0.8s 复杂过渡在低配下关闭；`PVBackground` 丝绸波浪在 low/minimal 下消除 `cctx.filter`。
- **物理引擎强制回流消除**：`WaveLyricSystem.remeasureVisible()` 在低配/软件渲染下从每 30 帧（0.5s）放宽至每 180 帧（3s），且脏检查阈值放宽，消除无显卡虚拟机每半秒卡顿一次。
- **验证**：新增 `tests/js/test_prebaked_background.js`，全套单测 90/90 全绿，eslint 0 error。

### 21.11 纯 CPU 渲染极限模式 + i18n 反代/AI 全量覆盖 + Win11 风格 OOBE 重构（2026-09-23）

- **纯 CPU 零 GPU 极速模式（Zero-GPU Mode）**：
  - 针对装了 VMware Tools 仍严重依赖 CPU 模拟光栅化的虚拟机环境，`modals.css` 声明全局规则：`body.perf-low *`, `body.perf-minimal *`, `.is-software-renderer *` 彻底禁用全项目 `backdrop-filter` 和 `text-shadow`，控制栏、设置面板、弹窗等统一采用高不透明度实色保底（`rgba(20, 22, 30, 0.98)`），彻底杜绝 CPU 软件渲染器对半透明层反复做离屏图层拷贝与高斯卷积。
- **i18n 反代与 AI 分析弹窗全量覆盖**：
  - `201-settings-ai.js` 源码全面接入 `t(...)` 直调：首次分析反代隐私确认弹窗（标题、中转说明、官方接口回切提示）中英双语；设置面板 Gemini 反代中转警告、反代访问令牌保存/清除提示双语化；AI 状态面板（未分析/已恢复手动主题/正在分析/分析完成/分析失败/已分析缓存）以及情绪、风格、速度、情感词数量、HTTP 错误码全量双语。`i18n.js` 补齐 20+ 项双语词条。
- **Win11 风格 OOBE 向导重构与扫码弹窗层级修复**：
  - **扫码弹窗层级核心体验修复**：彻底废除 `overlay.style.display = 'none'` 粗暴关闭 OOBE 的做法；将 `#selfhostQrOverlay` 提至最高 `z-index: 2147483647`，直接在 OOBE 页面正中央优雅弹出；OOBE 稳定作为底层向导背景；扫码窗口关闭或登录成功时平滑淡出，OOBE 第 4 步服务卡片自动刷新为最新登录态。
  - **Win11 OOBE 风格与动效**：宽屏黄金比例（800px × 480px），深色 Mica 亚克力材质；经典左右分栏（左侧 Fluent 渐变徽标、主副标题、药丸进度条；右侧 Fluent 卡片与 Win11 微单选框）；翻页采用 Windows 11 标准平滑滑入动效（`slideFadeInRight` / `slideFadeInLeft`）；底部支持“上一步 / 返回”与 Fluent Accent 大胶囊按钮。
- **测试**：新增 `tests/js/test_win11_oobe_i18n.js`，全套单测 92/92 全绿，eslint 0 error。

### 21.12 PV/飞入图形 folia 极简重塑 + OOBE 再次进入入口与核心设置重构（2026-09-23）

- **PV 与飞入模式图形 folia 化重塑**：
  - **PV 底部几何层（PVDecorations.js）**：抛弃 150x34 实心大色块、大圆饼、粗厚斜楔等笨重图元，对齐 folia 瑞士国际主义排版体系：极细十字准星（6px/1px）、取景角标、等宽排版工程微标（`CH.01 // SEC.04`、`TIME.SYNC`、`FOLIA.SYSTEM` 等）、瑞士高精度刻度尺（长短交替细线）、轻量单线细圈；线条全部收敛到 0.8px~1px，透明度克制在 0.15~0.5，留白充足。
  - **飞入模式（Fly-In）背景图形（220-shortcuts-viewmode.js & viewmode.css）**：废弃 6 个 300px 旋转粗线大圆/多边形；转换为电影画幅取景框（`REC [FLY-IN]`）、对焦准星、底部极细音频时间标尺（`TEMPO // FLOW 44.1kHz`）、漂浮对焦十字；线条粗细由 1.8 降为 1.0，透明度调至柔和的 0.18~0.35，停止狂转改为极缓和的呼吸微浮动。
- **OOBE 重新进入入口与必要设置重塑**：
  - 全局暴露 `window.showAriaOobe(force)` 和 `globalThis.Aria.showOobe`；在“设置 → 关于”与“设置 → 界面”新增醒目的“重新体验新手引导 (Win11 风格向导)”按钮，点击自动关闭设置面板并弹出向导。
  - 移除冗余的歌词样式选择，重构为 4 步最必要设置：
    1. 界面语言选择（简体中文 / English，即时切换生效）；
    2. 设备与渲染性能（自动检测 / 极致画质 / 均衡表现 / 流畅优先 + 硬件信息 + AI 情感词微光开关）；
    3. 默认播放音质（无损 FLAC / 320kbps / 128kbps）与初始主题色（6 套调色板）；
    4. 自建音乐服务与扫码登录（网易云/QQ/酷狗，扫码在 OOBE 上层直接弹出，关后自动刷新状态）。

---

## 22. 2026-09-24 ~ 10-01 批次：工程治理 + 三个新视觉引擎 + 版本号单一来源

### 22.1 工程治理（门禁化）

- **状态单一来源**：`infrastructure/state.js` 成为全局状态唯一存储；`infrastructure/globalBridge.js` 把 59 个历史 `globalThis` 键降级为 state 的读写访问器；`core/globalRegistry.js` 做全局键登记审计。ESLint 门禁 B（`no-restricted-syntax` 棘轮）封死 `globalThis.x = ...` 新增（白名单分片只减不增；2026-09-25 初版 30 个，2026-12-27 实测 28 个，以 `eslint.config.mjs` 名单为准）。
- **影子层封存 + core 层接管**：影子模块以分片活实现为准逐个抽取接管，`no-restricted-imports` 门禁 A 只封禁仍未接管的影子模块。截至 2026-12-27，门禁 A 名单仅剩 `core/audioPlayer.js`（已判定不做机械接管）；`services/{favoritesService,playlistService,fontService}.js` 已于 2026-12-10 从活实现抽取并接入分片。复扫以 `node scripts/audits/module-reachability.mjs` 实时输出为准（2026-12-27 实测 589 模块 / 入口 1 / 可达 572 / 不可达 17，其余不可达项主要为冻结的 `themeEngine` 与开发/重接中的 `pvEngine` 等模块）。
- **HTML 转义门禁**：自定义 ESLint 规则 `aria/no-unescaped-html`（error 级），模板插值必须走 `esc()`（`utils/formatters.js` 唯一转义入口），配套规则测试。
- **catch 收口**：`no-empty` 收紧到 error（`allowEmptyCatch:false`），129 处静默 catch 全部改 `logCatch(tag, e)`（`services/log.js` 为全库唯一 console 出口，400 条有界环形缓冲 + 5s 去重）。
- **测试登记门禁**：`scripts/audits/test-registry.mjs --check` 强制每个 `tests/**/test_*` 文件在 ci.yml 跑到（2026-12-26 实测 **211 个测试文件 / 未登记 0 / 空转 0 / 豁免 1**）。另有 motion / i18n（基线 13 / 新增 0）/ resolve-instrumentation / settings-contract（12/12）/ localhost-origin / tsc-ratchet / globals-dts 等门禁。
- **CI**：`lint`（ESLint）+ `pv-regression`（**18** 个 Python `unittest` 模块、全量 JS 单测、Playwright E2E 与全部棘轮门禁）+ `rust-audio-test`（`windows-latest` `cargo test --lib`）。

### 22.2 三个新视觉引擎（2026-10-01 工作区，folia-major 移植线）

- **诗镜 · Verse**（`visualizers/sonnet/`，SonnetEngine + ~20 个分模块）：多镜头歌词影像——巨字特写/杂志排版/碎片拼贴分镜、逐字色散、运镜跟随，纯时间轴驱动。占 `data-mode="pv"` 位。
- **版画 · Tempera**（`visualizers/tempera/`）：网点印刷风，色块构图挖窗 + 歌词动态反色 + 121 种镜头变体。
- 长卷 Scroll 已于 2026-10-05 整体删除（引擎、模式卡、CSS、i18n、设置项、探针全清）。
- 二者均不走 VisualizerManager，由 `220-shortcuts-viewmode.js` 直接调度；霓虹 Neon 已于 2026-10-11 整体退役（不可达的 `NeonVisualizer.js` 删除 + `neon.css` 从 `index.html` 摘链留档）。
- 待办：docs/screenshots 尚无二者截图；README/本 wiki 已按现状收录。
- **2026-10-11 诗镜 · Verse：移植保真复查 + 两处补接线**
  - **重新克隆上游**：比对副本 `scratch/folia-major` 停在 2026-09-25、且被手工改过 5 个文件（含两个设置面板 `.tsx`），已重克隆到 `scratch/folia-fresh`（`f358c44`，10-11）。上游这 16 天把 48100 字节的 `createSonnetPixiRuntime.ts` 拆成 28990 字节 + 5 个新文件（`sonnetShotFrame`/`sonnetSceneFrame`/`sonnetOutroBlur`/`sonnetFrameOverlay`/`sonnetIconTextures`），既有文件只小改 6 个 —— 也就是说**风格漂移不是上游改出来的，是本仓自己调的**。
  - **保真审计手法**（可复现）：`tsc --ignoreConfig --noResolve` 把上游 `.ts` 编译成 JS（等价于「只删类型标注」），再按 **声明名 / 数值字面量 / 字符串字面量** 做多重集差（不受换行缩进影响）。脚本：gitignored 的 `scratch/_port-audit.mjs`。结论：画面零件层（`sonnetShotMg*` 等绝大多数）98–100% 覆盖，是干净的机械移植；缺口集中在少数几处，且**多为本地有意改动**。
  - **已回退到上游原值**：`sonnetProgram`（删本地新增的 `mergeShortShots`、去掉 `tooShortToCut`、组上限 5→4、镜头池回 `SONNET_SHOT_KINDS` **等权** —— 原加权池把大图镜头从 2/7(29%) 抬到 4/9(44%)，其余 5 类被挤薄）、`sonnetTransitions`（抽取池回三等分、blur `20→14`、分镜转场窗口 `0.3~0.5s→0.14~0.24s`）、`sonnetMotion`（补回移植遗漏的 `resolveSonnetAnimationScale`）、`sonnetPostProcess`（改回上游的 import 形态）、`sonnetMode`/`SonnetEngine`（`lyricsFontScale` 1.4→1、字号下限 30→24、去掉 `[0.8,1.2]` 夹取）。
  - **补接线 ①音频驱动**：`SonnetEngine` 原读 `globalThis.__sonnetAudioLevels`，而**全仓没有任何地方写它** → MG 的 `audioEnergy = bass*0.34 + vocal*0.52 + power*0.14` 恒 0（还过一道 0.08 门限）→ 背景几何生长/图标脉动整块是死的，表现为「画面不跟音乐走」。现新增纯函数模块 `sonnetAudioLevels.js`（频段与指数提升对齐上游 `usePlaybackVisualizerBridge.ts:101-120`：bass 20–150Hz×1.8、vocal 1000–3500Hz×1.5、power=(bass+lowMid)/2×3；刻度 **0~255**）+ `SonnetEngine.setAudioLevels()` + `sonnetMode` 逐帧读**共享** analyser（`window.playerAudioAnalyser`，fftSize=128，**不新建音频节点**）。边界：原生 WASAPI 独占输出时音频不过 WebAudio 图 → 静默为 0（与 306-energy-motion 同一条）。
  - **补接线 ②主题字段**：`Theme.animationIntensity`（上游合法值只有 `calm|normal|chaotic`，被乘进运动与相机的整体幅度 0.65/1/1.35，消费点 `sonnetShotFrame.ts:79-80`、`sonnetPostProcess.ts:48`）此前在 verse 的 theme 对象里**根本不存在** → 机制恒死于 normal 档。现接通为设置项「动态强度」并全链路落地（defaults / 190 兜底 / vfxRecipe schema+池 / 面板 / 词表 / previewEngine 回填）。顺带修掉 `temperaMode.js` 里的**非法枚举值** `'standard'` → `'normal'`（它落不进任何分支，恒等于 1）。
  - **补接线 ③逐帧姿态（同日续，用户报障"粒子特效像没动 / 切镜闪黑"）**：把上游 `sonnetShotFrame.ts` **原样移植**为 `visualizers/sonnet/sonnetShotFrame.js`（`updateSonnetShot`），`SonnetEngine._updateScene` 里的内联简化版整体退役（相机段、MG 段、逐字段共 185 行 → 一次调用）。此前**静默**丢失/走样的可见行为：粒子层只切 `visible` **不游动**（视差 ×0.4 / 连续自转 `(t-shotStart)×0.05` / 深度缩放 `1+(cameraScale-1)×0.3`）、固定几何不反向旋转、**引导线与开放画框从不 `update()`**（引导线因此整类不可见）、逐字入场基值被本地改成 0.45（上游 0.16；改它的理由"交叉淡化下不可读"早在交叉淡化删除后就失效了）、色差只做水平位移（上游斜向 `cyan(-off,+off/2)`/`red(+off,-off/2)`）、残影用线性扩散而非 `1-(1-p)³`、`parallaxScale` 硬编码 1、间隙漂移漏掉 `mod()` 调制。
    同时补齐 `tuning` 里上游 `DEFAULT_SONNET_TUNING`（folia types.ts:560-572）的字段 —— **`cameraIntensity` 缺失时 `camera` 是 `undefined×…=NaN`，相机矩阵整条被污染**；`showGuide`/`showFixedGeo` 缺失时这两类装饰**永久不可见**（此前只填了 `postProcess*` 一族）。
  - **片尾对齐上游**：新增 `sonnetOutroBlur.js`（独立 `BlurFilter`，`repeatEdgePixels` 防止把 vignette 撑出去）。此前片尾模糊写成 `scene.blurFilter.blur += lyricBlur`，与**转场** blur 共用同一个强度位、互相覆盖；片尾时间基 `paragraph.endTime + 1.2` → `paragraph.endTime`（上游传 `finalParagraph.endTime`，本地那 1.2s 让海报与"切到视图中央"整体晚升）。
  - **"切镜闪黑"根因**：上游背景由**宿主页面**提供（画布 `backgroundAlpha: 0`，只在换歌时用主题底色铺一层），而本仓场景背景只有主题色的 **0.10 tint** → 段落入场/出场窗口里场景 alpha 下潜（入场自 0.18 起，与上游同式）时透出的是 `.player-container.view-pv` 的近黑底 `#09090b`（`viewmode.css` 硬编码）。现把主题底色铺到 verse 容器（`_syncHostBackground()`，挂在 `invalidateScenes()` 这个换色总钩子上），下潜即沉入主题色而不是黑。
  - **回归防线**：`tests/js/test_sonnet_shot_frame.js`（8 条 —— 粒子游动 / 固定几何正立 / 引导线窗口与 `showGuide`·`showOnlyText` 门控 / 开放画框推进与 `showFixedGeo` 门控 / 入场基值 0.16 / 色差斜向 / 行尾间隙漂移 + 音频垫片真的喂到 MG / 缺件不抛）。这类"只写 visible 不写 transform"的偏差**在结构、时长、控制台上全都看不出来**，只能靠逐帧断言钉住。
  - **补接线 ④`♪` 谱面分镜（同日续，用户对照 folia 实机宣传视频）**：用户看到的"长句子间隔之间新建一个分镜、依次显示几个点"不是省略号，是 folia 的 **La Folia 五线谱**——`♪` 行经 `buildSonnetStaffView` 画成 5 线谱，**音符（椭圆点）随播放光标依次亮起并脉动**。两条入口此前都断：
    ① 引擎侧（随本轮 `sonnetShotFrame` 移植一并修复）：谱面动画**全部**写在 `updateAnimation(time)` 里（`noteGraphics` 直到它首次调用才绘制），而旧的内联逐字更新器**从不调用 `updateAnimation`** → 该分镜只画得出 5 条线、**一个音符都不出现**；
    ② 宿主侧（本轮补）：上游 `songHandover.decideSongCommit` + `VisualizerSonnet.tsx:89-107` 对**无歌词的歌自动生成 60 条虚拟 `♪` 行**（每 8s 一条、长 6s）→ 整首都是谱面分镜；本仓此前 `setLyrics([])` → 0 段落 → **全黑空白**。现由纯函数 `advanceSonnetInstrumental` 判定（空歌词 + **播放真的推进 ≥3s** 才算纯音乐，对齐上游 `readyGraceMs`；上游注释点明空歌词在"加载中/纯音乐"之间只能靠播放区分，且**不能按数组引用重置**——父级每帧都给一个新的 `[]`），只在**判定翻转那一帧**重编译（`setLyrics` 会整体重建 program，逐帧调用会把 rAF 拖死）。另补上游 `sonnetSceneBuilder.ts:232-239` 的 `staffViewAdded` 去重：**整张谱面属于镜头、不属于每一行**，多行 `♪` 共镜时不去重会叠画多张谱。
    回归：`tests/js/test_sonnet_instrumental.js`（6 条：虚拟行同参 / 端到端"虚拟行 → breath + quiet-tableau 谱面分镜" / 3s 宽限 / 暂停不确认 / 换歌重置 / 上游那个"空数组每帧换引用"的坑）。
  - **仍未接（有意留着，属"没移植"而非"改错了"）**：上游主题色的单色口径（`accentColor = primaryColor = zinc-100`；Aria 有意用品牌色/封面取色）、`theme.lyricsIcons`（消费它的 `sonnetIconTextures.ts` 未移植，本仓零引用）、`sonnetGlyphLayout.ts` 的独立文件形态（职责已等价内联，行为逐行一致）、`VisualizerSonnet` 的字体回退/等待文案等壳层 UI（本仓用 `data-mode="pv"` 自有壳层）。
  - **⑦画框角标层补移植（同日续）**：新增 `sonnetFrameOverlay.js`（上游 `sonnetFrameOverlay.ts` 机械移植）——屏幕坐标系的静态画框：左上粗横条 + 下垂线、右下粗竖条 + 横线 + 上升线、右上十字、左下菱形、右下 ✦，随 `outerFrameMode !== 'none'` 与「仅文字」开关显隐（上游 `'frame'` 与 `'full'` 画的是同一套，照抄）。挂在 stage 上与场景容器并列、位于海报之上（上游 `addChild(sceneContainer, creditsContainer, overlayContainer)` 的顺序），所以**不随运镜/转场/淡出移动**。重建走「尺寸 + 主色 + outerFrameMode + 仅文字」指纹（上游 `drawOverlay` 只在 resize / 换歌时调）。它排在本帧 `_updateScene` 之前，一旦抛异常会**带走整帧**，故就地兜住并记 `_overlayError`。
    回归：`tests/js/test_sonnet_frame_overlay.js`（3 条：正常档画两节点且取主题主色 / 两个门控真的关 / 重画前必须清旧层）。
    附带澄清一处**不是**自创的东西：场景里那行竖排 `[ THEME ] NAME` 确属上游（`sonnetSceneBuilder.ts:128-136`，`.toUpperCase()`）。
  - **⑤后期处理默认档对齐（"还没分镜就有错误特效"的根因）**：上游 `DEFAULT_SONNET_TUNING` 的 `postProcessEnabled` **默认 false**（`types.ts:573`），而这个主开关在 `resolveSonnetPostProcessProfile` 里门控 noise / contrast / lens* / printEffects(rgbShift·halftone·vignette) **全部**——默认一个都不跑。本仓此前硬编码 `true` + `rgbShift 0.3 / halftone 0.35 / grain 0.5 / contrast 0.3`，等于**默认开着「胶片噪点 + RGB 分离 + 半调网点 + 对比」**：薄线装饰（MG / 画框 / 引导线）在没有文字压场的时刻（开场、长间隔）经这几层就是一团雪花/故障感。现按上游逐字对齐（`grain 0.2 / contrast 0 / rgbShift 0 / halftone 0 / vignette 0.85 / lensDistortion 0.3 / lensDispersion 0.6`，主开关 **false**）。发光（`glowStrength`/`glowAlpha`）不受该开关门控，folia 的辉光签名保留 ✓；转场 blur/glitch 是独立链路 ✓。**旁证**：本仓 tempera 的 `DEFAULT_TEMPERA_TUNING` 早已与上游一致（上游 tempera 的主开关确实是 `true` + 其余全 0，且它的 lens 滤镜 `dispersion` 是硬编码 0，所以 tuning 里本就没有该键）——sonnet 这一组是唯一被本地抬高过的。
  - **⑧后期处理面板（同日续，把 ⑤ 的默认档交给用户）**：诗镜面板新增「后期处理」组 —— 主开关 + 7 条强度（胶片颗粒 / 对比度 / RGB 色散 / 半调网点 / 暗角 / 镜头畸变 / 镜头色散），默认值即上游 `DEFAULT_SONNET_TUNING`（**主开关关 = folia 的干净画面**）。六处同步落地：`vfxRecipe` 的 `MODE_FIELD_POOL`（值类型 + 取值域：grain/contrast/rgbShift/halftone 0..1、vignette/lensDistortion 0..2、lensDispersion 0..1）与 `MODE_FIELDS_BY_MODE.pv`（不进池 ⇒ 存不进分享码）、`defaults.js` 的 `modeSettings.pv`、`190` 的 applyModeSettings 兜底字面量、`previewEngine` 的 `modeVars.pv`（面板重开时的回填）、`index.html` 面板行；最后 `SonnetEngine.applySettings` 写进 `tuning`（按同一取值域再夹一次），由既有的 `invalidateScenes()` 触发重建（这些强度是**建场景时烘焙**进滤镜链的）。
    回归：`tests/js/test_verse_settings_sync.js`（4 条，与 ⑨ 共用：schema 值类型与取值域越界必须拒 / pv 字段池收录 / 开箱默认 = 上游值且两处语义键不得翻 / **六处同步守卫** —— 190 兜底·previewEngine·引擎映射·面板 `data-var` 缺一处就红）。这类"六处同步"的坑本仓踩过不止一次（jizura 的 `extra`、tempera 的 postProcess*），表现全是"调了没反应 / 导入后掉回默认"，没有报错。
  - **⑨画面元素开关（同日续）**：把上游 `SonnetTuning` 里本仓此前**只钉了默认值**的那几个接成面板开关 —— **仅文字**（`showOnlyText`）/ **显示引导线**（`showGuide`）/ **显示巨型装饰字**（`showGiantDecorativeText`）/ **装饰画框与文字浮标**（`showFixedGeo`）。走与 ⑧ 相同的六处同步（schema + pv 字段池 + `defaults.js` + 190 兜底 + `previewEngine` 回填 + 面板行），引擎侧在既有 `applySettings` 里映射进 `tuning`（默认开的三项沿用 `!== false` 语义：缺键 = 保持上游默认档）。
    **有意少接两个**：上游还有 `showBackgroundMg`（背景 HUD 层）与 `showBackgroundDecor`（装饰/微粒层），但这两层在本仓**已由面板既有的**「显示 HUD 边框与准心」`showHud`、「显示巨型背景字与几何构图」`showDecorations`、「显示星芒微粒」`showParticles` 管着（`_updateScene` 的 `settingsFlags` 分支按帧写 `sv.mg.*Layer.visible`）—— 再接一遍就是**两套开关抢同一层**。故 ⑨ 只收 4 个，schema 与字段池里也不收那 2 个（配方不会出现管不着的键）。
    顺带修掉一个**半截开关**：`_ensureScene` 传给 `buildSonnetTextView` 的 `showFixedGeo` 原本**硬编码 `true`** → 「装饰画框与文字浮标」只关得掉逐帧那一半（开放画框显隐），建场景那一半（`shouldAddBgShape` 的文字浮标图形）永远为真。现在两半都读 `tuning.showFixedGeo`（并补上上游口径的 `&& !showOnlyText`）。
  - **⑩三组新设置（同日续，用户点名 1/2/3 全做）**：
    - **数值旋钮**：`cameraIntensity`（镜头运动强度）/ `typographyMotion`（文字动势）/ `mgDensity`（背景短线密度），滑杆域照抄上游面板 `min 0 / max 2 / step 0.05`。**`mgDensity` 是修偏差不是加开关**：上游 `sonnetSceneBuilder.ts:106` 是 `Math.round(4 + tuning.mgDensity * 5)`，本仓把那 0.5 **硬编码**了。另注 `typographyMotion` 不只乘运动，还乘进**发光强度**（`resolveSonnetPostProcessProfile` 的 `glowStrength = 2.8 + motion * 1.8`）。
    - **外层边框三档**（`outerFrameMode` = none / frame / full，中文照抄上游：完全隐藏 / 仅显示框架 / 完全显示）：**不是假开关** —— 上游 `sonnetSceneBuilder.ts:95` 的 `showOuterMetadata = !showOnlyText && outerFrameMode === 'full'` 门控着场景里那行竖排 `[ THEME ] NAME`（`frame` 只有四角角标，`none` 都没有）。**本仓那行原本是无条件画的**，所以 `none`/`frame` 时它会赖在画面上 —— 一并修掉。（上游同处还有一段 `theme.description` 的右上角文字，本仓 theme 从不设该字段 ⇒ 死代码，未加。）
    - **间奏标记也走谱面**（`interludeStaff`，**Aria 扩展、默认 false = 与上游逐字一致**）：上游两处写死 `segment.text === '♪'`（`sonnetTextViewBuilder.ts:198` 建视图、`sonnetSceneBuilder.ts:236` 每镜去重）。现抽出 `instrumentalLines.isSonnetStaffSegment(text, interludeMarkers)`，**默认档等价上游**；打开后才把 `MUSIC`/`MUSIC-`/`♪MUSIC♪`/`♪♪`/`純点号行（… / ... / ··· / ——）` 当谱面行（`間奏`/`间奏`/`INSTRUMENTAL` 也在集合里）。两处调用点**必须用同一个谓词**，否则去重集合与实际建视图集合错位。该键不进 `tuning`（它不是上游 `SonnetTuning` 的键），单独存 `this.interludeStaff`。
    - 六处同步照旧（schema / pv 字段池 / defaults / 190 兜底 / previewEngine 回填 / 面板行）。**踩到一个坑并记下来**：`MODE_FIELD_POOL` 是**全模式共享**的 schema，`cameraIntensity` 早被 tempera 声明过（范围恰好也是 0..2）——重复声明被 `tsc` 的 TS1117 抓出来（棘轮会红），故诗镜那份不重复声明。
    回归：`tests/js/test_verse_settings_sync.js` 扩到**三组 16 键**（含枚举档：合法值通过、未知档必须拒），`tests/js/test_instrumental_lines.js` 增 IL7（默认档只认 `♪`、扩展档收标记、且**不误伤真歌词**如 `MUSIC BOX を開けて` / `间奏曲`）。
  - **⑪字面 · Jizura：AI 推荐风格 + 帧率可调（同日续，用户点名）**
    - **AI 推荐（`style: 'ai'`，新区默认档）**：AI 分析完自动挑一套风格 + 心情，不必用户手选（用户原话"不要一直让用户手动调预设和心情，选一个"）。新增纯函数 `visualizers/jizura/jizuraPreset.js` —— `recommendJizuraPreset(aiData, styleIds)` 按 **① 情绪关键词（zh/ja/en）→ ② AI 的 `animation_style` → ③ 主配色（色相/饱和度/明度）→ ④ 风格表第一套** 依次判定，**全程确定性**（同歌同结果：推荐结果参与 plan 指纹，带随机性就会"改个字号整首换风格"）；候选一律用引擎真实的 `J.STYLE_ORDER` 过滤 —— 绝不返回引擎不认的 id，也绝不返回 `'ai'`/`'auto'` 本身。三档语义：`'ai'` = 按分析结果选；`'auto'` = 引擎抽签（`J.omakase`）；其它 = 27 套里手选。**没有分析结果时 `'ai'` 回落 `'auto'`** ⇒ 默认档可以从 `'noir'` 安全改成 `'ai'`（未分析时观感 = 旧的「自动匹配」）✓。接线：`JizuraVisualizer.setLyrics` 取 AI 签名塞进 `modeOptions.aiPreset`（`jizuraPlanKey` 新增该字段）—— 分析异步到达/换歌会再调一次 `setLyrics` ⇒ 指纹变 ⇒ 重建 plan；`_resolvePreset()` 按签名缓存推荐（不在渲染热路径上算）；用户显式选了「情绪倾向」则用户优先。AI 数据来源现成：`VisualizerBase.setLyrics(lines, aiData)` 的 `aiData` 就是 `currentAiTheme`（含 `mood`/`description`/`animation_style`/配色）。
    - **帧率可调**：面板「帧率」从 12/24 两档扩到 **12 / 24 / 30 / 60**（引擎侧 `_stepHz()` 照旧：`koma > 0` 时步长由 koma 决定、那时 fps 固定 24 —— 面板说明里已写明"一拍两格时固定按 24"；`fps` 仍进 plan 指纹，schema 是 `tInt(6, 60)`）。
    - **顺带修面板结构**：jizura 段此前**「字面 · Jizura」组缺一个闭合标签**（后面四组全被并进它里面 —— 浏览器不报错、观感几乎一样，所以一直没人发现），且 `帧率` / `显示翻译` 是**孤儿行**（不在任何组内）。现已补齐闭合、把这两行归入新组「输出与字幕」。
    - 回归：`tests/js/test_jizura_preset.js`（6 条：关键词路由 / 候选过滤 + "绝不返回 ai/auto" / animation_style + 配色 + 兜底 / **确定性 + 指纹** / 设置链同步（默认 `'ai'`、帧率四档、schema 值域）/ **JP6 数 `<div>` 余额**）。JP6 这类不平衡只有数标签才看得出 —— 它当场就抓到了上面那个缺闭合。
  - **⑥「最后没有歌曲信息分镜」根因：海报挂错了父节点**（同日续，用户报障）。片尾海报本身**建得出来**（探针实测 3 个子节点）、时间线也对（末行后 ~2s 淡入完成），但它被加进了**场景容器**，而片尾帧会做 `scene.container.alpha *= creditsFrame.lyricAlpha` —— `lyricAlpha` 在歌词淡尽后收到 **0**，父节点 alpha 0 ⇒ 海报再亮也被乘成 0，**永远看不见**。上游把 `creditsContainer` 与 `sceneContainer` **并列**加在 stage 上（`createSonnetPixiRuntime.ts:153-157`），所以上游没这问题。现改为独立层 `this.creditsLayer`（`stage.addChild(sceneRoot, creditsLayer)`），海报按上游 `drawCredits:212-232` 把容器 pivot/position 锚在屏幕中心，逐帧只驱动 `visible/alpha/position/scale`（上游 428-434）；歌词淡出只乘在场景上。顺带修掉「构建失败被静默」：原先 `try/catch` 后面紧跟 `this._lastError = null`，海报建不出来**一点痕迹都不留**，现记到独立字段 `_creditsError`。
    回归：`tests/js/test_sonnet_credits_layer.js`（**结构守卫** —— 海报必须与 sceneRoot 并列挂 stage、禁止再出现 `scene.creditsContainer`、`_lastError = null` 不得回归；+ 片尾时间线；+ stub pixi 真建一次海报）。为什么用读源码的结构断言：这个不变量是**拓扑**事实（海报在不在场景子树里），Node 里没法实例化 Pixi 去验，而它一旦被改回去，表现是**静默的**（少一层、无报错）。
  - **纯音乐路径同时接到 tempera**：上游版画是同一套（`VisualizerTempera.tsx:87-101`，id 前缀 `virtual-block-`），两段逐字相同 ⇒ 抽成共享模块 `core/visualizers/instrumentalLines.js`（判定 + 生成器 + 歌身份；纯逻辑可单测），verse 与 tempera **各自持有观察窗状态**（两个模式可能一个挂起一个活跃，共享状态会互踩）。tempera 侧走它既有的 `swapSong` 两帧交接：纯音乐标志写进 `currentSongSeed()` 的 `|inst` 后缀 —— 否则空歌词的数组引用整首不变、`context.seed === runtime.songSeed` 直通提交，永远不会重建。测试：`tests/js/test_instrumental_lines.js`（6 条，含"每帧新 `[]` 不得重置观察窗"那个坑）。
  - **口径澄清（免得把普通分镜当成谱面）**：`♪` 谱面分镜的判定条件是 `segment.text === '♪'`（上游 `sonnetTextViewBuilder.ts:198` / `sonnetSceneBuilder.ts:236`，两侧同）。歌词里写 `MUSIC` / `MUSIC-` / `···` 这类**其它**间奏标记不会走谱面，会被当作普通词渲染成巨字分镜（上游同样如此）——2026-10-11 用户截图里的竖排 `MUSIC-` 就是这一类，不是谱面。
  - **已核但无缺陷**（记录下来免得重复排查）：转场系统**不可能**在开场或段落中段触发 —— 段落 `transitionOut` 的窗口是 `[next.lines[0].startTime - dur, next.lines[0].startTime]`（`sonnetProgram.ts:240-253`），**恰好结束在下一段开头**，且 `resolveSonnetExitTransitionFrame` / `Enter` / `ShotTransition` 三处都有窗口守卫（本仓与上游逐字相同）。所以开场那团"故障感"来自**后期滤镜**（见 ⑤），不是转场被提前。

### 22.3 手机遥控器

- `remote_bus.py`（`/api/remote/*` 总线）+ `web/remote.html`；`--lan` 模式下手机浏览器访问 `http://<LAN-IP>:8001/remote.html` 远程播放/切歌/音量，歌词进度实时同步。回归：`tests/test_phone_remote.py`。

### 22.4 版本号单一来源（2026-10-01）

- 根因：版本号三处割裂（server.py 硬编码 2.0.0，package.json / tauri.conf.json / Cargo.toml 停在 1.0.0），发布物无可信版本来源。
- 方案：`server.py` 模块级常量 `SERVER_VERSION` 为**唯一来源**（改版本只动这一行）；`scripts/sync_version.py` 就地行内正则同步到其余三处（不用 JSON round-trip，避免紧凑数组被展开成多行 diff；Cargo.toml 只锚行首 version，不碰依赖内联版本）；CI pv-regression 加 `python scripts/sync_version.py --check` 门禁（2026-10-01 起落地；v3.0.0 见 §23）。

### 22.5 本批其余

- 工具栏自定义（`292-toolbar.js` / `core/toolbarLayout.js`）、禅模式、A-B 循环、VFX 强度滑杆、主题色板、歌词内搜索（`288-lyric-search.js`）、取链透明化（`275-play-source.js` + `services/playSource.js`）、睡眠定时器、下一首预告、双语排版、动效强度滑杆、OSD——todos.md 一/二/三/五分区已勾选项。
- 逐字兜底单点接线：`renderLyrics` 唯一入口，`words` 不再等于真实逐字，判真值走 `realWordsOf()`；`293-word-upgrade.js` 做行级后台升级。

### 22.6 Automix 真实观感修正（2026-10-03）

用户反馈「automix 能用了，但不像 Apple Music」。拆成四条独立根因，逐条修：

- **交叉时机（写死的重叠）**：此前 beatmatch/breath 固定 6s，segue 更以 `outroSparsePointMs`（能量 ≤ 峰值 10%，已近静音）为起点——于是大量曲目听感是「等 A 没声了再淡入」。现改为**结构驱动**：新增 `scheduler._resolveOverlap()`，取 analyzer 的 `outroPointMs`（其文档定义本身就是「A **最早可以开始交叉的位置**」，能量已入衰减但仍有声），重叠 = `durationMs - outroPointMs`，钳制 `[minOverlapMs 3s, maxOverlapMs 16s]`；`outroSparsePointMs` 降为兜底链第二级，尾部突断（outroPoint = 全曲长）退固定 `overlapMs 8s`。`armLeadMs` 15s → **22s**（必须 > maxOverlapMs，否则自然重叠够长时 ARM 来不及取链/分析/预载）。
- **交接点（Apple Music 式提前换歌）**：crossfader 新增 `onSwapPoint` —— 交叉进度过半（`CROSSFADE_SWAP_AT = 0.5`，等功率曲线的能量分界点，此处切换听感最平顺）即通知 scheduler **提前**做角色顶替：播放栏标题/封面/进度条整体切到下一首，而音频曲线继续走完。曲线走完的 `onSwapped` 只做收尾（停旧 A、复位、预分析新 A）。`abort` 在交接点后退化为「立即完成」——UI 已切到 B，回滚会造成「显示 B、声音回 A」的更严重不一致。
- **图标 / 时长 / 进度不同步（三个独立根因）**：① `scheduler._completeSwap` 里 `oldA.pause()` 在 `swapRoles()` **之前**执行，此时常驻 `pause` 监听还挂在旧 A 上，被触发后把图标刷成「已暂停」；随后监听搬到已在播放的 B，但 **B 的 `play` 事件早在交叉开始时（它还是影子 deck、身上没监听）就派发过了**，不会重放 → 图标永久停在错的一侧（表现为「点一下方向反、点两下才对」）。修法：顺序改为先 `swapRoles` 再停旧 A（那时旧 A 已无常驻监听，pause 静默），并在 `70-audio-engine`（图标/isPlaying/模糊背景/stall，抽成 `applyPlayingState()`）与 `220-shortcuts-viewmode`（底栏图标+底栏时长）各挂一条 `onRoleSwap` 主动同步。② `135-crossfade.js` 的 `formatTime(audio.duration)` **单位错**——`formatTime` 收毫秒，传秒会让 209 秒的歌算成 0 秒、总时长恒显示 `00:00`（全库仅此一处误用）。③ swap 后不刷进度，等下一个 `timeupdate` 有最长 250ms 空窗；现 `syncAfterSwapTimeline()` 立刻对齐，duration 用 `Number.isFinite` 守卫（`Infinity` 会写出 `Infinity:NaN`）并挂一次性探针补写（B 的 `loadedmetadata` 发生在 ARM 预载期，常驻监听收不到）。
- **过渡态与动画**：crossfader 暴露逐帧进度（`onProgress` / `crossfadeProgress()`；GainNode 与 volume 两条路径**共用同一个 rAF 循环**——前者原本没有 rAF，只靠 `setValueCurveAtTime`）。`289-next-up` 在交叉期把预告条改成「过渡中」（`--nu-progress` 驱动条底细线，撤掉倒计时与「换一首」，交接点后收起）；`96-automix` 用 `sin(p·π)` 写 `--automix-dip`（p=0.5 最深）驱动封面「先沉后升」，与 `setCoverImage` 的 0.4s 交叉淡入接力。模糊背景层**不加**同类规则——它的 opacity 由 JS 逐层写（inline 优先级更高，CSS 覆盖不了），过渡由自身 0.8s 双缓冲承担。
- **B 侧干预探针**：交接点后「当前元素」变成 B，用户在交叉后半段按暂停作用在 B 上——探针必须双挂（A 三事件 + B 的 `pause`，且 B 侧只在交接点后生效：越点前 B 的 pause 多来自 `currentTime` 赋值/`load` 的噪声）。
- **回归**：`test_automix_crossfader.js` +4（交接点唯一性、逐帧进度、越点后 abort 退化、B 探针越点前后语义），`test_automix_scheduler.js` +3（结构驱动重叠与两级钳制、segue 不再退静音尾部、提前换歌时 phase 仍为 CROSSING + 旧 A 停播不再触达常驻监听）。全量 JS 单测 558/558，ESLint 0 error，四道棘轮基线外新增 0。

### 22.7 Automix 在线取链失败根因：队列条目字段名未归一（2026-10-03）

用户贴出真机控制台日志，症状是「ARM 了却永远不交叉」：

```
[Preload] 开始预加载下一首: undefined
[automix.scheduler] ARM 开始：A=? → B=2（在线，需取链）
[automix.scheduler] 在线下一曲解析失败/超时，放弃本轮 automix
```

三处 `undefined` / `?` 指向同一根因：**automix 与预载链直读 `track.title` / `track.artist`，
而队列条目的字段名本来就不统一**。

- **队列为什么会是 `{song, singer}`**：榜单 / 自建歌单 / 历史播放的「播放全部」都是
  `playlist.push(...songs)` 推进**原始接口对象**，再以 `loadOnlineSong(first, skipPlaylistUpdate=true)`
  播放（`258-rankings.playAllRankSongs`、`259-selfhost-favorites.playAllFavSongs`、
  `130-playlists` 自建平台与历史两处）。`175.loadOnlineSong` 会用 `titleOf/artistOf`
  归一出一份 **`currentSongData`**，但**不改队列条目本身** —— 所以 UI 显示正常，
  而读队列条目的 automix 拿到的是空标题。字段名差异是**已知且被文档化**的
  （见 `core/nextUp.js` 的 `trackTitle/trackArtist`：`title/song/name`、`artist/singer`）。
- **后果远不止日志难看**：`fetchPlayUrlForPreload(songId, mid, source, **songName**, dur, singer)`
  的**跨源同名歌兜底链**（酷狗→网易→酷我）守卫正是 `if (!playUrl && songName)`；
  `songName` 为空 → 这三条退路整条不掉用 → 本机自建/解析池/vkeys 一旦都没命中就
  返回 null，预载与 ARM 取链一起失败。日志里紧跟的
  `[KuGou Lyric] 搜索无同名结果，放弃酷狗取词` 也是同一件事的歌词侧表现。
- **顺带查出第二处同类缺陷**：`175` 里预载与 automix 补词的歌词调用写的是
  `fetchLyricWithFallback(String(track.id), src)` —— 该函数只在第一参是**对象**时
  才读 `songName`（`typeof songInfo === 'object' ? songInfo.song || … : ''`），
  传字符串 → `songName` 恒空 → 同名歌兜底同样失效。改为传 `{ ...track, source: 归一后平台键 }`。
- **修法（单一归属）**：在 `core/automix/scheduler.js` 增加 `_normTrack()`
  （基于 `core/nextUp.js` 的 `trackTitle/trackArtist`），并挂到**所有外部条目入口**：
  `notifyTrackStarted`、`getCurrentTrack`/`getNextTrack`（`_prewarmNext` / `_armAndGo` /
  `_applySwap` / `automixSnapshot`）。归一**复制一份再补字段**，不改调用方持有的队列条目。
  该契约已写进 `initScheduler` 的 JSDoc：app 侧注入的条目允许字段名不统一，
  scheduler 保证回调里拿到的 `track` 一定有 `title/artist`。
  选择放在 scheduler 而非 app 分片，是为了让这条契约可被单测锁住（app 分片无单测）。
  `175.preloadNextSong` 用同目录已在用的 `titleOf/artistOf` 同步修正。
- **另修一处内部不一致**：`AUTOMIX_DEFAULTS.armLeadMs(22s) − maxOverlapMs(16s) = 6s < 取链超时 8s`
  —— A 的自然尾声很长（重叠被钳到上限）时，「ARM 开始」到「最迟必须开交叉」之间的可用时间
  比取链超时还短，取链走满超时则交叉必然迟到。抽出 `resolveTimeoutMs` 常量并把
  `armLeadMs` 提到 **26s**，使 `armLeadMs − maxOverlapMs ≥ resolveTimeoutMs` 恒成立（差值 10s）。
  同时把 ARM 失败日志拆成「取链超时（8s）」与「解析链返回空（所有渠道均无直链）」——
  两者排查方向完全不同，此前共用一条文案无法区分。
- **回归**：`test_automix_scheduler.js` +1（`{song, singer}` 形状的在线下一曲 → 断言取链拿到的 `track.title/artist` 已归一、原字段保留、ARM 日志含真实歌名且不再出现 `A=?`），
  并给 `setup()` 增加 `currentTrack`/`nextTrack` 覆盖参数。全量 JS 单测 **559/559**，
  ESLint 0 error，motion / i18n-coverage / resolve-instrumentation / test-registry /
  module-reachability 五道门禁全绿。
- **未验证**：真机在线曲的「预载→ARM→交叉」端到端仍待用户实测（本机无法复现该网络路径）。

---

## 23. v3.0.0 里程碑（2026-10 ~ 11，历史快照）：14 种视觉模式、视觉工坊、毛玻璃与帧率/后台恢复架构

> 说明：以下为 v3.0.0 历史里程碑记录；当前仓库已演进至 **`v3.2.0`** / **Aria 4.0 工作区架构线（4 大家族 × 23 种模式、3 大组 × 9 页设置）**，最新架构见 §24–§25。

- **14 种视觉模式体系（4 大家族 × 14 模式）**：
  - 经典歌词（`cover` / `lyrics` / `flyin`）、空间粒子（`wordcloud` / `tunnel` 格律·Mondrian / `dimension` / `prism` 棱镜）、动态分镜（`pv` 诗镜·Verse / `astrolabe` 画册·Folio / `focalcut` 镜幕）、版画建筑（`letterpress` 活字 / `jizura` 字面 / `vitrail` 琉璃龛 / `tempera` 版画）。
  - 下线/移除：`scroll`（2026-10-05 删除）、`neon`（2026-10-11 退役）、`vinyl` 黑胶（v3.0 移除）。
- **声明式设置页与「视觉工坊」**：`web/src/config/{settingsNav,settingsSchema,appearanceSchema}.js` + `web/src/ui/{settingsRenderer,settingsPrimitives}.js` 收口 13 个设置分页（v3.1.0 / Aria 4.0 中精简为 3 大组 × 9 页）、mode 宫格选择器与三层参数（`core` / `advanced` / `override`）。
- **统一毛玻璃与渲染预算**：剥离 Chromium 嵌套 Backdrop Root，顶栏 / 底栏 / 视觉工坊浮层 / 下拉菜单使用一致毛玻璃参数，软件渲染/低性能档统一走 `#ariaRoot` 特异性锚点降级。
- **帧率与后台恢复重构**：取消 60fps `:root` CSS 变量整页样式重算；全屏模式下停止隐藏的 150% 模糊背景层无效绘制；引入单 rAF 时钟锁相驱动并恢复 `sonnet` 连续追踪跟拍与零模糊 empty FBO 跳过；桌面歌词迁入 `BroadcastChannel` 零阻塞推送；修复后台切回前台后飞入字号塌缩、活字字盘自适应缩放与歌词索引自愈。
- **音源与功能收口**：自建服务收敛至 QQ / 酷狗 / 网易云三平台（移除 `qishui` / 3300 端口）并支持设置页上游参数自定义；新增歌词海报、声音手账 / 听歌统计、歌手主页、MV 背景与 Anime4K 实时超分、`tsc` 类型检查全仓 P0–P6（基线 0）。

---

## 24. v3.1.0 与 Aria 4.0 工作区线（2026-11 ~ 12）：统一工作区、23 种模式、后端拆分与体验收口

### 24.1 Aria 4.0 三空间信息架构与新分片
- **统一工作区壳层**（`315-workspace-hub.js` + `styles/aria4-shell.css` + `styles/workspace-hub.css`）：常驻左侧导航、贴底通栏 ↔ 悬浮底栏丝滑变形过渡（独立透明阴影代理层交叉淡变，避免圆角/阴影跳变）、底栏单行歌词 `#ariaWsNowLyric` 垂直交叉滑动（`ariaWsLyricOut` + `ariaWsLyricIn`）。
- **核心新工作区**：
  - `337-home-workspace.js`：首页唱片架（最近播放、推荐权重降重 `utils/recencyWeight.js`、直接进入歌单后返回首页上下文）；
  - `338-local-library.js`：独立本地曲库（列表 / 专辑 / 歌手 / 文件夹）；
  - `339-unified-search.js`：统一搜索分类栏、最佳匹配卡与本地结果；
  - `335-stage-control-panel.js`：播放页右侧 6 页签统一控制面板（样式 / 队列 / 歌词 / 声音 / 详情 / 设备），M3E 浅深色适配与滑块/分段按钮对齐；
  - `336-visual-studio.js`：左侧栏唯一统一「视觉工坊」一级工作区（与设置共享 `#appearancePanel` 与 `previewEngineInstance`，防关闭设置误杀工坊预览），分段标签复用 `.source-toggle` + `.aria-seg-thumb`，补齐预览播放波形进度条。
- **扩展生态与社交能力**：`326-sources-manager.js`（11 平台按需音源中心）、`327-mod-marketplace.js`（零服务器模组市场）、`328-mv-exporter.js`（高潮 30 秒 MV 导出）、`329-lyric-notes.js`（歌词批注手账）、`330-listen-together.js`（一起听共振空间）、`331-addons-manager.js`（按需扩展包、应用内更新、更新日志弹窗与 Windows 全局热键）。
- **设置导航精简**：`settingsNav.js` 从 13 页收敛为 **3 大组 × 9 页**（外观与界面 / 背景与 MV / 歌词与字体 / 播放体验 / 声音与设备 / 音源与服务 / AI 情绪分析 / 性能与存储 / 快捷键与关于）。

### 24.2 视觉模式扩至 4 大家族 × 23 种模式
- 在 v3.0 14 模式基础上新增 9 种：`automaton`（机械诗）、`sumi`（浮墨）、`weave`（织声）、`shadowplay`（走马影）、`linebreak`（折行）、`echomap`（回声地图）、`mist`（雾窗）、`hakoniwa`（箱庭）、`voxelium`（方庭）。
- 完整 4 大家族分布：**经典歌词 3** / **空间粒子 4** / **动态分镜 4** / **版画建筑 12**（以 `web/src/config/appearanceSchema.js` 为唯一事实源）。
- 官方外观模组统一名称：`Aria 原生液态玻璃`（`aria-original-ui`）、`Material 3 Expressive`（简称 M3E，`google-material-ui`）、`iOS 26 Liquid Glass`（`ios26-liquid-glass`）；`modRuntime.js` 同模组重载改为原地复用 `<style data-aria-mod>` 与变量增量更新，避免切歌/切色全树 `@property` 重算掉帧。

### 24.3 后端拆分、动态端口与可靠性
- **`backend/` 纯标准库子包**：`audio/{meta,range}.py`、`http/{static_files,validation}.py`、`resolver/{migu,qq_qrc_client,rankings}.py`、`updater/{helpers,release}.py`，配合根目录 `server.py`、`addons_manager.py`、`mods_manager.py`、`extra_sources.py`、`room_bus.py`、`port_utils.py`。
- **动态端口**：`src-tauri/src/server_port.rs` 与 `port_utils.py` 默认选 `8001`，冲突自动顺延并通过 `ARIA_PORT` 传递子进程；页面 URL 仍强制 `localhost`（`localhost-origin.mjs` 门禁）。
- **新增 API 域**：`/api/update/{check,status,download,cancel,launch}`、`/api/addons/*`、`/api/mods/*`、`/api/room/*`、`/api/sources/*`、`/api/ai-audio/*`、`/api/local-music/{poll-external,open-external,external-file}`、`/api/cover`。
- **CI 补齐**：`.github/workflows/ci.yml` 包含 `lint`、`pv-regression`（18 个 Python `unittest`、全量 JS 单测、Playwright E2E 与全部棘轮）与 `rust-audio-test`；`test-registry.mjs --check` 实测 211 / 未登记 0 / 空转 0 / 豁免 1。

### 24.4 音频体验、情感词、外链与更新日志弹窗（2026-12）
- **音量曲线与歌曲音量平衡**：`utils/volumeCurve.js` 调整 `DB_MIN` `-60 → -30`（解决 40% 以下几乎无声），拖拽音量条改用 `is-dragging` 禁过渡并延后落盘消除卡顿；`core/equalizer.js` 接入 `appSettings.audio.loudnessNorm` + `loudnessStrength`（`gentle` / `normal` / `strong`）压缩器响度归一化。
- **情感词发光与性能**：修复浅色模式下 `.word.word-emotion > .word-highlight` 与 `.lrc-emotion-word` 被 `filter: none !important` 清掉的问题，改为双层情感色 `drop-shadow` + 浅色柔光；`96-automix.js` 改为直写 `.cover-area`（30fps 节流）替代每帧写 `<html>` 继承变量；`100-cover-background.js` 离屏预烘焙降为 `128×128`（低配 `96×96`）。
- **应用内更新卡片与更新日志弹窗**：`331-addons-manager.js` 统一使用 `.setting-btn` 与对称 `.aria-meta-group` 布局（修复底部圆角不同心与未定义 `.settings-action-btn` 退化为原生控件的问题）；「查看更新日志」改为复用 `.aria-dialog-overlay` + `openOverlay` 的应用内 Markdown 弹窗（`.aria-changelog-dialog`，支持 `Esc` / 遮罩关闭与「在浏览器中打开」）。
- **系统浏览器外链修复**：`src-tauri/tauri.conf.json` 的 `app-local` 与 `server-remote` capabilities 补齐 `"opener:default"`（放行 `http:` / `https:` / `mailto:` / `tel:`）；`200-settings-panel.js` 加固 `openExternalUrl()`（协议白名单 + `opener.openUrl` → `shell.open` → `window.open` → 复制链接提示兜底 + 全局委托），`335-stage-control-panel.js` 同步改用 `Aria.openExternalUrl()`。

---

## 25. v3.2.0 正式版收口（2026-12-27）：桌面窗口/歌词重写、队列指针拖拽、窄窗与门禁清零

- **版本同步**：`server.py` `SERVER_VERSION` 升至 **`3.2.0`**，同步 `package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`web/src/config/settingsSchema.js`；`v3.2.0` 发行包全量包含 4 大家族 × 23 种模式。
- **桌面歌词与小组件稳定性**（`src-tauri/src/lib.rs`）：新增 `shared_browser_args(&app)`（统一复用主窗口 `additional_browser_args`，根治 WebView2 `ERROR_INVALID_STATE` 与 `already exists`）、`finalize_overlay_window` 与 `probe_existing_overlay`（销毁失效僵尸句柄）。Rust 单测 `src-tauri` **26/26**、`aria-audio` **89/89** 全绿。
- **桌面歌词连续单调时钟与防闪烁**（`web/src/app/250-desktop-lyrics.js` + `web/lyrics.html`）：主窗口播放期上报高精度 `audio.currentTime * 1000`、`rate` 与 `sentAt`（100ms 间隔）；歌词窗口改用连续单调本地时钟（PLL 漂移纠偏、连续播放期间禁回退、0.05% 精度）、`will-change: clip-path` 独立合成层、首帧同步裁剪初始化（消除换行 1 帧全亮闪烁）与样式缓存。Playwright 实测单调推进 `[89.95 → 78.85 → 67.75 → 59.4 → 48.3 → 37.2]`、乱序包零回退、零 `pageerror`。
- **工作区与播放交互精修**：
  - 顶栏按钮收口锁定为 `desktopLyricsBtn` + `openViewModeBtn`，移除冗余「自定义工具栏」UI；
  - 右侧舞台控制面板队列改用 Pointer Events 拖拽（`setPointerCapture` + 边缘自动滚动 + 移除 `content-visibility: auto`）；
  - 修复窄窗（`680×900`）对称居中与 M3E 布局塌缩；
  - 歌词手动滚动自动解除模糊/淡化/边缘遮罩（`@property --lyric-edge-alpha`）并交接精灵缓存，悬停恢复非线性缓动过渡。
- **全量 CI 门禁清零**：修复 `core/shapeField.js` 裸 `globalThis` 写入（迁为模块私有变量）、补齐 `director/llmClient.js` 与 `director/profiles.js` 12 条 `STATIC_PHRASE_MAP` 译文、补全 `equalizer.js` / `playlistGallery.js` / `zipStore.js` / `playlistDetailShell.js` JSDoc 与类型守卫（`tsconfig.json` 排除纯画布渲染模块 `activeLineSprite.js` / `flyinLayout.js` / `flyinBackdropCanvas.js`）、壳层非白名单缓动曲线与冗余 `will-change` 清零。实测 ESLint `0 error`、TSC 棘轮 `0/0`、Motion `0/0/0/4`、i18n `13/13`、Python `221/221`、test-registry `216/0/0/1`、settings-contract `12/12`、localhost-origin `0`。
