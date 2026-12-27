<div align="center">

# Aria Lyric Player

**Word-synced lyrics · 23 visual stages · Unified desktop workspace · Multi-source & native audio**

[![Release](https://img.shields.io/github/v/release/zsjsll114/Aria?label=Release&color=0ea5e9)](https://github.com/zsjsll114/Aria/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/zsjsll114/Aria/ci.yml?branch=main&label=CI)](https://github.com/zsjsll114/Aria/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)](LICENSE)

[Download v3.2.0](https://github.com/zsjsll114/Aria/releases/latest) · [简体中文](README.md) · [Visual Gallery](docs/screenshots/README.md) · [Wiki](https://github.com/zsjsll114/Aria/wiki) · [Report an Issue](.github/ISSUE_TEMPLATE/bug_report.md)

</div>

![Aria playing BIRDS OF A FEATHER by Billie Eilish with cover art, controls, and synced lyrics](docs/screenshots/aria-cover.jpg)

Aria is an open-source desktop music player built with **Tauri 2**, a **zero-dependency Python stdlib backend**, and a modular **ES Module stage renderer**. Switch between **4 families × 23 lyric visual modes** live without interrupting playback, with desktop lyrics, widgets, phone remote, Sound Journal, AI mood analysis, 10-band EQ, spatial audio, loudness normalization, and Windows WASAPI exclusive output.

## What's New in v3.2.0

- **All 23 visual modes across 4 families**: including **Voxelium**, **Shadowplay**, **Echo Map**, **Automaton**, **Sumi**, **Weave**, **Linebreak**, **Mist**, and **Hakoniwa** — all live in v3.2.0.
- **Unified Workspace & 6-Tab Stage Panel**: Home record shelf, Local Library, Unified Search, top-level **Visual Studio**, seamless docked/floating transport morph, and a right-hand **Stage Control Panel** (Style / Queue with pointer drag-and-drop / Lyrics / Audio / Details / Devices), responsive down to narrow `680×900` windows.
- **Desktop Lyrics & Widget Reliability**: Shared WebView2 browser args eliminate secondary-window startup crashes (`ERROR_INVALID_STATE`) and stale zombie handles. A continuous monotonic local clock with PLL drift correction, synchronous first-frame clip-path, and `will-change: clip-path` removes word-fill stutter and line-switch flicker.
- **Reading & Scroll Polish**: Automatic scroll unblur/unfade edge masks, non-linear hover easing, active-line sprite handoff, and a streamlined top-right toolbar locked to Desktop Lyrics + Style Switcher.
- **Audio, Themes & Updates**: Tuned `-30 dB` logarithmic volume curve, **Loudness Normalization** (gentle / normal / strong), dual-layer emotion-word glow, three official theme mods (**Aria Native Glass**, **Material 3 Expressive**, **iOS 26 Liquid Glass**), in-app updater with release-notes modal, and `opener:default` capability so external links launch your system browser.

## Download & Quick Start (Windows 10/11)

Grab an asset from [GitHub Releases](https://github.com/zsjsll114/Aria/releases/latest):

- **`Aria-Setup-3.2.0-x64.exe`** — Windows installer.
- **`Aria-Portable.zip`** — Full portable bundle (Tauri desktop shell, `server.exe`, portable `node.exe`, and self-hosted provider APIs). Extract the entire archive to a writable path such as `D:\Aria`.
- **`Aria-Portable-Slim.zip`** — Slim bundle with optional on-demand components.
- **`AriaFonts-Extra.zip`** (when attached) — Extra font pack; merge into `web/src/font/`.

Launch **`Aria.exe`** for the desktop app or **`StartAria.bat`** for the browser UI. You can skip platform sign-in and AI keys for local music playback.

## 23 Lyric Visual Modes

![Sumi vertical ink stage](docs/screenshots/readme-sumi.webp)

| Family | Modes (23 total) |
| --- | --- |
| **Classic (3)** | **Default**, **Lyrics**, **Fly-In** |
| **Spatial & Particles (4)** | **WordCloud**, **Mondrian**, **Dimension**, **Prism** |
| **Dynamic Shots (4)** | **Verse**, **Folio**, **FocalCut**, **Automaton** |
| **Print & Architecture (12)** | **Letterpress**, **Jizura**, **Vitrail**, **Tempera**, **Sumi**, **Weave**, **Shadowplay**, **Linebreak**, **Echo Map**, **Mist**, **Hakoniwa**, **Voxelium** |

See all 1480×900 captures in the [screenshot gallery](docs/screenshots/README.md).

## Key Features

- **Multi-source playback**: QQ Music, KuGou, NetEase Cloud Music, and Kuwo (local self-hosted vendor APIs preferred, public fallback), plus an optional 11-platform extension registry. Works offline with local music, playlists, and favorites.
- **Lyrics & Keepsakes**: Word-level timing (QRC / YRC / KRC) and standard LRC, translation/reading toggles, A–B repeat, timing offset, Lyric Poster Workshop, 30s chorus MV exporter, Lyric Notes, Sound Journal PNG cards, Artist Pages, Roaming Mode, and Listen Together.
- **Audio Chain**: 10-band EQ (AutoEQ import / share codes), HRTF spatial audio & virtual stage, **Loudness Normalization**, `-30 dB` volume curve, Automix crossfade, pitch-preserving speed control, sleep timer, and [WASAPI exclusive mode](docs/原生输出-WASAPI独占.md) on Windows.
- **Ecosystem**: Optional Gemini / OpenAI-compatible AI emotion analysis, zero-server Mod Marketplace, on-demand add-ons/AI models, and in-app updates.

## Run from Source

Requires Python 3.10+. For self-hosted online sources, install Git and Node.js (22.13+ recommended):

```powershell
git clone https://github.com/zsjsll114/Aria.git
cd Aria
.\scripts\setup-vendors.bat   # optional: self-hosted QQ/KuGou/NetEase APIs
python server.py
```

Open the printed **`localhost`** URL (default port `8001`; auto-increments on conflict). Use `localhost` rather than `127.0.0.1` so Origin-restricted AI proxies validate properly.

### Phone Remote (trusted home LAN only)

Stop Aria, run `python server.py --lan`, keep the desktop player tab open, and on your phone replace `/index.html` with `/remote.html` in the printed LAN URL. Never expose `--lan` on public Wi-Fi or the open internet.

### Desktop Build & Packaging

With Rust, Visual Studio C++ Build Tools, and WebView2 installed, run `restart-aria.bat` (`--rebuild` to force recompile). Run `build_portable.bat` from native `cmd`/PowerShell (not git-bash) to build the portable ZIPs and installer. See [docs/打包分发方案.md](docs/打包分发方案.md).

## Documentation, Checks & License

- Docs: [CODE_WIKI.md](CODE_WIKI.md) · [AGENTS.md](AGENTS.md) · [Visual Spec](docs/歌词模式视觉规范.md) · [MOD Guide](docs/MOD开发规范.md) · [WASAPI Guide](docs/原生输出-WASAPI独占.md)
- CI checks (`.github/workflows/ci.yml`): `python scripts/sync_version.py --check`, `npm run lint`, `node scripts/audits/*.mjs --check`, `node --test tests/js/test_*.js`, `python -m unittest discover -s tests/python`, Playwright E2E, and `cargo test --lib`.
- Aria does not host or distribute copyrighted audio, lyrics, or artwork. Licensed under **[GNU AGPL-3.0](LICENSE)**; per-file credits and third-party licenses are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- Credits include [folia-major](https://github.com/chthollyphile/folia-major), [JPV Lyrics Motion Kit](https://github.com/donbeeshyvt-jpg/jpv-lyrics-motion-kit), [JIZURA](https://github.com/852wa/JIZURA), [Anime4K](https://github.com/bloc97/Anime4K), [Tauri](https://tauri.app/), and open-source provider APIs/fonts.
