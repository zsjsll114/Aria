<div align="center">

# Aria 歌词播放器

**逐字同步 · 23 种歌词视觉舞台 · 统一桌面工作区 · 多源播放与原生声学引擎**

[![Release](https://img.shields.io/github/v/release/zsjsll114/Aria?label=Release&color=0ea5e9)](https://github.com/zsjsll114/Aria/releases/latest)
[![CI](https://github.com/zsjsll114/Aria/actions/workflows/ci.yml/badge.svg)](https://github.com/zsjsll114/Aria/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11%20%C2%B7%20Web-475569)](#quick-start)

[下载 v3.2.0](https://github.com/zsjsll114/Aria/releases/latest) · [English](README.en.md) · [样式图鉴](docs/screenshots/README.md) · [架构 Wiki](https://github.com/zsjsll114/Aria/wiki) · [反馈问题](.github/ISSUE_TEMPLATE/bug_report.md)

</div>

![Aria 正在播放 Billie Eilish 的 BIRDS OF A FEATHER，左侧为封面与播放控制，右侧为逐字同步歌词](docs/screenshots/aria-cover.jpg)

<p align="center"><sub>BIRDS OF A FEATHER · Billie Eilish　|　默认模式 · 思源宋体 · Material 3 Expressive 动态深色</sub></p>

Aria 是一款面向「认真听歌与读词」场景的开源桌面音乐播放器（**Tauri 2 + Python 纯标准库 + 原生 ES Module 舞台渲染**）。它支持本地音乐与多源在线检索播放，把同一首歌呈现在 **4 大家族 × 23 种** 可随时热切换的歌词视觉舞台里，并内置桌面歌词、桌面小组件、手机遥控、声音手账、AI 情绪分析、10 段均衡器、空间音频、歌曲音量平衡与 Windows WASAPI 独占输出。

---

## v3.2.0 核心亮点

- **4 大家族 × 23 种歌词视觉模式全量实装**：正式纳入 **方庭（Voxelium）**、**走马影（Shadowplay）**、**回声地图（Echo Map）**、**机械诗（Automaton）**、**浮墨（Sumi）**、**织声（Weave）**、**折行（Linebreak）**、**雾窗（Mist）**、**箱庭（Hakoniwa）**，切歌不中断、随时热切换。
- **统一桌面工作区与右侧 6 页签舞台控制面板**：新增首页唱片架、独立本地曲库、统一搜索栏、左侧一级「视觉工坊」、贴底通栏 ↔ 悬浮底栏丝滑变形；右侧面板集成 **样式 / 队列（支持指针拖拽排序）/ 歌词 / 声音 / 详情 / 设备**，窄屏（`680×900`）下自动居中适配。
- **桌面歌词与小组件重写稳定性**：修复 WebView2 二次窗口参数不一致导致的启动崩溃与僵尸句柄；桌面歌词改用连续单调本地时钟（PLL 漂移纠偏 + 首帧裁剪初始化 + `will-change: clip-path`），消除逐字顿挫与换行闪烁。
- **歌词阅读与滚动精修**：滚动时自动解除边缘淡化与模糊遮罩、悬停行非线性缓动回清晰、优化焦点行精灵切换交接；精简顶栏操作为「桌面歌词 + 切换样式」。
- **声学与日常体验收口**：对数音量曲线重调至 `-30 dB`（低音量区间更易听）、新增「歌曲音量平衡」（温和 / 标准 / 强劲）、情感词双层柔光、三大官方外观模组热切换（Aria 原生液态玻璃 / Material 3 Expressive / iOS 26 Liquid Glass）、应用内更新与更新日志弹窗、`opener:default` 外链直达系统浏览器。

---

<a id="quick-start"></a>
## 快速上手

### 1. 下载与启动（Windows 10/11）

前往 [GitHub Releases](https://github.com/zsjsll114/Aria/releases/latest) 的 **Assets** 选择适合的版本：

| 发行包 | 说明 |
| --- | --- |
| **`Aria-Setup-3.2.0-x64.exe`** | 安装版，自动创建快捷方式，适合长期桌面使用 |
| **`Aria-Portable.zip`** | 完整绿色便携包（含 Tauri 桌面壳、`server.exe`、便携 `node.exe` 与三平台自建服务），完整解压到可写目录（如 `D:\Aria`）即可 |
| **`Aria-Portable-Slim.zip`** | 精简便携包，按需在应用内下载扩展组件 |
| **`AriaFonts-Extra.zip`**（若附带） | 额外字体包，合并到 `web/src/font/` 后重启生效 |

- 双击 **`Aria.exe`** 启动桌面版（无黑框、支持桌面歌词/小组件/WASAPI 独占/全局热键）。
- 偏好浏览器使用则双击 **`StartAria.bat`**，打开控制台提示的「主界面地址」。两个入口二选一。
- 只听本地音乐时，平台登录与 AI 密钥均可跳过。

### 2. 常用入口

| 你想做什么 | 从这里开始 |
| --- | --- |
| 搜歌 / 换音源播放 | 按 <kbd>Ctrl</kbd> + <kbd>K</kbd>，输入歌名或歌手，在统一搜索页切换来源 |
| 导入电脑里的歌曲 | 左栏「本地音乐」上传音频（或放入 `local_music/`），支持附带或替换 LRC |
| 只记得一句词 / 听到片段 | 左栏「以词寻歌」输入词句，或点击「听歌识曲」（Shazam 指纹 + 兜底反查） |
| 调整歌词样式与参数 | 右上角「切换样式」或左栏一级 **「视觉工坊」** 实时预览并保存各模式独立参数 |
| 边工作边听歌 | 开启桌面歌词或桌面小组件；支持拖动、字号调节与鼠标穿透 |
| 换装与字体 | 设置 →「外观与界面」切换官方模组或导入 `.aria-theme.json`；「歌词与字体」管理本地字体 |

---

## 外观模组与视觉舞台（4 大家族 × 23 种模式）

| 先换界面模组（M3E / iOS 26 / 原生玻璃） | 再换字体与歌词细节 |
| :--- | :--- |
| ![外观与界面中正在使用 Material 3 Expressive](docs/screenshots/aria-settings.jpg) | ![歌词与字体页面的字体和显示选项](docs/screenshots/aria-lyrics-options.jpg) |
| 在「设置 → 外观与界面」切换 **Aria 原生液态玻璃**、**Material 3 Expressive（M3E）** 或 **iOS 26 Liquid Glass**，动态配色自动随专辑封面取色。 | 在「歌词与字体」上传或选用 `.ttf / .otf / .woff2` 字体；逐字来源支持 QQ（QRC）、网易云（YRC）、酷狗（KRC）及普通 LRC。 |

| **镜幕 FocalCut** · Sabrina Carpenter | **织声 Weave** · Wham! |
| :--- | :--- |
| ![镜幕，黑胶唱片旁的英文歌词](docs/screenshots/aria-focalcut.jpg) | ![织声，深蓝色织物上的金色字迹](docs/screenshots/aria-weave.jpg) |
| **箱庭 Hakoniwa** · back number | **方庭 Voxelium** · サカナクション |
| ![箱庭，凌晨便利店左侧的滚动歌词](docs/screenshots/aria-hakoniwa.jpg) | ![方庭，末地主岛下方的电影字幕](docs/screenshots/aria-voxelium.jpg) |
| **浮墨 Sumi** · 毛不易 | **走马影 Shadowplay** · 毛不易 |
| ![浮墨，竖排歌词下方有一叶小舟](docs/screenshots/aria-sumi.jpg) | ![走马影，柳枝下两个人偶提灯过桥](docs/screenshots/aria-shadowplay.jpg) |

**[浏览全部 23 种样式的 1480×900 实机图鉴 →](docs/screenshots/README.md)**

| 家族 | 模式清单（共 23 种） |
| --- | --- |
| **经典歌词（3）** | **默认**（封面与歌词并排）、**拾光**（沉浸逐字滚动）、**飞白**（诗意错落巨幕飞入） |
| **空间粒子（4）** | **云涌**（星轨词云与景深）、**格律**（夜间蒙德里安色块）、**穿行**（3D 粒子流体）、**棱镜**（光学切面折射） |
| **动态分镜（4）** | **诗镜**（多镜头歌词影像）、**画册**（瑞士天体海报）、**镜幕**（2.5D 建筑展墙）、**机械诗**（齿轮翻字牌） |
| **版画建筑（12）** | **活字**（金属字盘矩阵与压印）、**字面**（日系动态文字 PV）、**琉璃龛**（WebGL2 3D 光学圣殿）、**版画**（蛋彩网点印刷）、**浮墨**（竖排水墨山水）、**织声**（针脚织物）、**走马影**（皮影灯戏）、**折行**（长句折纸排印）、**回声地图**（重唱地标地图）、**雾窗**（雨夜雾窗）、**箱庭**（微缩场景）、**方庭**（体素空间电影字幕） |

---

## 功能一览

- **多源检索与曲库**：支持 QQ 音乐、酷狗、网易云、酷我（自建服务优先、公网兜底），另有按需开启的 11 平台扩展音源中心。登录自建服务后可浏览每日推荐、平台收藏与歌单；本地收藏与歌单可完全离线使用。
- **听歌与创作工具**：单句循环 / A-B 循环、逐字时间偏移微调、歌词海报工坊、高潮 30 秒 MV 导出、歌词批注手账、声音手账与听歌统计 PNG 纪念卡、歌手主页、听歌漫游、一起听共振空间。
- **专业声学链路**：10 段均衡器（AutoEQ 导入 / 分享码）、空间音频（HRTF）/ 虚拟声场、**歌曲音量平衡**、`-30 dB` 对数音量曲线、Automix 智能过渡、变速不变调、睡眠定时器，以及 Windows 桌面版 [WASAPI 独占输出](docs/原生输出-WASAPI独占.md)。
- **AI 与扩展生态**：可选接入 Gemini 或 OpenAI 兼容接口进行歌词情绪分析与情感词上色（也可保持关闭，歌词仅留本地）；内置零服务器模组市场、按需 AI 模型/扩展包、应用内更新与更新日志弹窗。

| 播放体验 | 声音与设备 |
| :--- | :--- |
| ![播放体验设置](docs/screenshots/aria-playback-options.jpg) | ![输出设备、声场与独占输出设置](docs/screenshots/aria-audio-options.jpg) |

<details>
<summary>常用快捷键速查</summary>

| 快捷键 | 动作 | 快捷键 | 动作 |
| --- | --- | --- | --- |
| <kbd>Space</kbd> | 播放 / 暂停 | <kbd>Ctrl</kbd> + <kbd>K</kbd> | 统一搜索 |
| <kbd>←</kbd> / <kbd>→</kbd> | 上一首 / 下一首 | <kbd>F2</kbd> / <kbd>F3</kbd> | 减小 / 增大音量 |
| <kbd>F</kbd> | 收藏当前曲目 | <kbd>L</kbd> | 显示 / 隐藏歌词 |
| <kbd>M</kbd> | 打开舞台控制 / 更多操作 | — | 可在「设置 → 快捷键与关于」查看与定制 |

</details>

---

## 从源码运行与构建

### 网页版（最低仅需 Python 3.10+）

```powershell
git clone https://github.com/zsjsll114/Aria.git
cd Aria
python server.py
```

访问终端打印的「主界面地址」（默认 `http://localhost:8001/index.html`，端口冲突时自动顺延，可用 `ARIA_PORT` 指定）。**请使用 `localhost` 而非 `127.0.0.1`**，部分 AI 反代网关会严格校验浏览器 `Origin`。

<details>
<summary>配置 QQ / 酷狗 / 网易云本机自建服务</summary>

需要 Git 与 Node.js（推荐 22.13+）：

```powershell
.\scripts\setup-vendors.bat
python server.py
```

随后在「设置 → 音源与服务」查看三平台状态并登录。运行时 `_eval/` 目录默认不入库，所有 vendor 进程默认注入回环守卫，仅监听 `127.0.0.1`。

</details>

<details>
<summary>手机局域网遥控器（仅限可信家庭网络）</summary>

1. 退出正在运行的 Aria，在根目录执行 `python server.py --lan`。
2. 电脑打开终端显示的「主界面地址」并播放歌曲。
3. 手机访问终端打印的「手机访问入口」，将末尾 `/index.html` 替换为 **`/remote.html`**（保留电脑局域网 IP 与实际端口）。

> **安全提示**：`--lan` 会向局域网开放本地服务（含已登录音源与本地配置），切勿在公共 Wi-Fi 上开启或映射到公网。用完按 `Ctrl+C` 退出，下次无参启动即恢复仅本机访问。

</details>

<details>
<summary>编译 Tauri 2 桌面版与便携发行包</summary>

需准备好 Rust、Visual Studio C++ 构建工具与 WebView2：

- **开发调试**：根目录运行 `restart-aria.bat`（仅管理当前仓库构建的桌面端，加 `--rebuild` 强制重编）。
- **生产便携包与安装器**：在**原生 cmd / PowerShell**（不要在 git-bash）中运行 `build_portable.bat`，自动完成 PyInstaller、`cargo build --release`、白名单组装、个人数据零污染校验、便携包压缩及安装器构建。详见 [打包分发方案](docs/打包分发方案.md)。

</details>

---

## 常见问题

| 现象 | 排查建议 |
| --- | --- |
| 白屏或连不上 | 确认便携包已完整解压；网页版打开终端显示的「主界面地址」；桌面版检查 `server_debug.log`。 |
| 搜得到但播不了 | 先播放本地文件排查输出设备，再检查音源登录态或切换来源，可在「舞台控制 → 详情 / 取链详情」查看尝试链路。 |
| 换了浏览器歌单没了 | 浏览器按源与端口隔离数据，回到原地址导出备份；桌面端与浏览器数据各自独立。 |
| 高分屏或动画掉帧 | 在「设置 → 性能与存储」下调渲染档位，或在「视觉工坊」减少动效；大字号可换用静态权重字体。 |
| 手机连不上遥控器 | 确认启动时带 `--lan`、电脑端页面保持开启、防火墙放行专用网络，并使用电脑局域网 IP + 实际端口 + `/remote.html`。 |

更多文档：[Code Wiki 架构索引](CODE_WIKI.md) · [开发规范 AGENTS.md](AGENTS.md) · [歌词模式视觉规范](docs/歌词模式视觉规范.md) · [MOD 开发规范](docs/MOD开发规范.md) · [WASAPI 独占说明](docs/原生输出-WASAPI独占.md)

---

## 许可、免责与致谢

- Aria 不提供在线曲库，也不随安装包分发任何受版权保护的音频、歌词或封面；在线内容由各来源运行时返回，请仅使用有权播放的内容并遵守相关平台条款，请勿将本项目及其构建产物用于商业分发。
- 本仓库及其构建产物按 **[GNU AGPL-3.0](LICENSE)** 发布；逐文件第三方来源与许可说明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- 鸣谢：[folia-major](https://github.com/chthollyphile/folia-major)、[JPV Lyrics Motion Kit](https://github.com/donbeeshyvt-jpg/jpv-lyrics-motion-kit)、[JIZURA](https://github.com/852wa/JIZURA)、[Anime4K](https://github.com/bloc97/Anime4K)、[Tauri](https://tauri.app/)、[KuGouMusicApi](https://github.com/MakcRe/KuGouMusicApi)、[NeteaseCloudMusicApiBackup](https://github.com/nooblong/NeteaseCloudMusicApiBackup)、[qq-music-api](https://github.com/sansenjian/qq-music-api)、[segmentit](https://github.com/nekobato/segmentit)、[kuromoji.js](https://github.com/takuyaa/kuromoji.js) 及 Noto CJK / 霞鹜 / Ark Pixel / Cubic 11 等开源字体。
- 质量门禁：支持 `npm run lint`、`node scripts/audits/*.mjs --check`、`python scripts/sync_version.py --check`、`node --test tests/js/test_*.js`、`python -m unittest discover -s tests/python` 与 `cargo test --lib`（完整流程见 [.github/workflows/ci.yml](.github/workflows/ci.yml)）。产品设计、架构与审校由作者主导，代码、测试与文档有 AI 协助。
