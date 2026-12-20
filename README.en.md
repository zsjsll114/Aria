# Aria Lyric Player

[简体中文](README.md) · [Download for Windows](https://github.com/zsjsll114/Aria/releases/latest) · [Report a problem](.github/ISSUE_TEMPLATE/bug_report.md)

Aria is a music player for people who read along. The default view puts the cover next to the lyrics. The style button in the top right changes the way the words appear without starting the song over.

![Sumi in the player: a boat rests beneath misty hills; a vertical column of lyrics runs down the paper.](docs/screenshots/readme-sumi.webp)

*Sumi. The ink has just reached the words for “evening breeze.” The small italic line to the left is the translation.*

## Play your first track

**On Windows:** download the portable ZIP from [Releases](https://github.com/zsjsll114/Aria/releases/latest) and extract the whole archive to a short path such as `D:\Aria`. Open `Aria.exe` for the desktop player or `StartAria.bat` for the browser version. Pick one. The portable build doesn't need a separate Python or Node.js installation.

Search at the top of the player, or open Local Music to import your own files. When a track has word timestamps, the highlight follows the singer. An ordinary LRC works line by line. You don't need an AI key to get started.

### How the lyrics follow the track

- **Word timing when the source actually has it.** The player handles word timestamps such as NetEase YRC, QQ Music QRC and KuGou KRC. Ordinary LRC usually times whole lines, and works without word highlighting.
- **Translations and readings are separate.** Both depend on what the file or provider supplies. Use the stage's timing controls if every line is consistently ahead or behind. If just a few lines are wrong, or the words come from a different cut of the song, choosing matching lyrics will help more than moving the offset.
- **Local tracks don't need online lyrics.** Import the recording in Local Music and add your own LRC if you have one. Timed files stay in sync without a provider account or an AI key.

## One track, different ways to read it

![FocalCut in the player: the same line now spans two rows of white and teal lettering on dark halftone paper.](docs/screenshots/readme-focalcut.webp)

**FocalCut.** This is the same line as above: “Fold the evening breeze into an old ticket.” Instead of a column of ink, you get two lines of type and a halftone texture at the trailing edge.

![Shadowplay in the player: a crane, a flowering branch and a lantern-bearing puppet frame two lines of lyrics on a paper stage.](docs/screenshots/readme-shadowplay.webp)

**Shadowplay (development preview).** The next line reads “Leave the river at the window.” The words stay at center stage while the paper figures take the wings. This capture is from a local development build; Shadowplay is not included in v3.1.0.

All three are actual lyric-stage captures with the player controls hidden. The font is Source Han Serif. The lyrics, translation and cover for the demo track, *Evening Ferry*, were made for these screenshots. The [screenshot gallery](docs/screenshots/README.md) has more styles. Use the Visual Workshop to try typefaces, size and motion settings while a track plays.

### Which style should I try?

| What you want to see | Where to start in v3.1.0 |
| --- | --- |
| A cover and a page you can read ahead | **Default**, or **Lyrics** for an immersive word-by-word view |
| Letters that form the picture | **Fly-In** for large type, **Letterpress** for print texture, **Sumi** for ink |
| Changes in camera, texture or shape | **FocalCut**, **Prism**, **Verse**, **Tempera** |
| Lyrics inside a little world | **Vitrail**, **Automaton**, **Hakoniwa** |

The style picker also has Folio, WordCloud, Dimension, Tunnel and Jizura, among others. **Shadowplay, Echo Map and Voxelium** are still local development experiments, not part of the v3.1.0 portable build. Check the picker in your own build to see what it includes.

### Visual Workshop and posters

Choose a style, then open the Visual Workshop to try type, size and intensity. Some styles have their own controls: Sumi, for example, lets you change the paper color. Use per-style overrides when you want to leave everything else alone. When a line is worth keeping, save it as a lyric poster instead of taking a screenshot with the search box and transport bar in it.

## Away from the player window

- **Keep just the words.** Open the desktop lyrics overlay and drag it to the edge of the screen. Turn on click-through if you want to use the window underneath.
- **Bring your own recordings.** Import local audio and lyric files, then organize them into favorites and playlists. Sound Journal uses listening history to show the songs you return to.
- **Skip a track from your phone.** Run `python server.py --lan`, join the same trusted Wi-Fi and open the computer's `/remote.html` address shown in the terminal. Return to the default local-only launch when you're done. Don't expose the service to the public internet.
- **Save a lyric as a picture.** Open the lyric poster while a song is playing to save a frame in its current style. For listening rather than looking, there's also an equalizer, A–B repeat and a sleep timer.

### Where the music comes from

Use search to switch between online sources such as QQ Music, NetEase Cloud Music, KuGou and Kuwo. Playback and quality depend on the provider. Signed-in, self-hosted services may also bring in a provider's personal playlists, favorites and daily recommendations. **Aria's own playlists and favorites still work without signing in, including with local files.**

Sound Journal looks at the local player's listening record to show when you listen and which songs and artists keep turning up. It can make a PNG keepsake, but the image is not an importable history. Before changing machines, export the favorites or playlists you want to keep. A full settings backup may contain AI keys; don't treat it like a playlist you can share. Browsers also keep separate data by site address, so keep using the same `localhost` URL if that's where you started.

## Run from source

The web player listens only on your computer by default. Install Python 3.10+. For self-hosted online music sources, also install Git and Node.js (22.x, version 22.13 or later, is a good choice for development). From the repository root on Windows:

```powershell
# One-time setup for the self-hosted sources; skip for local playback
.\scripts\setup-vendors.bat

python server.py
```

Open [http://localhost:8001](http://localhost:8001) and leave the terminal running. Building the Tauri 2 desktop shell on Windows also needs Rust and the Visual Studio C++ build tools. The development launcher, `restart-aria.bat`, stops the running development instance before it rebuilds and starts the player.

### If something looks wrong

| Symptom | Where to start |
| --- | --- |
| Blank page or connection refused | Check the server terminal and whether something else is using port 8001. For the desktop build, look at `server_debug.log`. |
| A search result won't play, or a quality level is unavailable | Try another source, then play a local file to check the player itself. Access and sign-in requirements differ between QQ Music, KuGou, NetEase and the other providers. |
| Animation stutters | Lower the performance setting. For large lyrics, a static font weight can also be easier to render than a variable font. |
| Want AI mood analysis? | Configure Gemini or an OpenAI-compatible endpoint in AI Analysis under Settings. This is optional and uses an online service. An origin-restricted proxy treats `localhost` and `127.0.0.1` as different origins. |
| The phone remote won't connect | Use `--lan`, and open the computer's LAN address on the phone, not the phone's own `localhost`. |

For bug reports, include the music source, lyric style and steps to reproduce. Leave out API keys, links containing tokens and full configuration backups.

## Development, credits and license

The player and lyric renderers live in `web/`; `server.py` is the local backend and `src-tauri/` contains the desktop shell. Start with the [code guide](CODE_WIKI.md) or [development notes](AGENTS.md). There are also guides to [lyric design](docs/歌词模式视觉规范.md) and [portable builds](docs/打包分发方案.md) in Chinese. The author directs the product, architecture and code review, with AI assistance on implementation, testing and documentation.

### Checks and development

- The packaged release is for Windows. On other systems you can try the web player with `python server.py`, but the Windows batch launchers and desktop-only integrations do not carry over.
- For development checks, run `npm ci`, `npm run lint` and `npm run typecheck`. Browser regressions also use Playwright and Chromium; some Python tests expect a running local server.
- [The GitHub CI workflow](.github/workflows/ci.yml) lists the full checks for version consistency, JS tests and browser regressions. For visual and theme MODs, see the [MOD guide](docs/MOD开发规范.md); for Windows-native audio, see the [WASAPI notes](docs/原生输出-WASAPI独占.md), both in Chinese.

Aria doesn't host a music catalog or distribute platform recordings, lyrics or cover art. Online sources supply their content at runtime and may change or stop working. Separately installed source projects under `_eval/` retain their own licenses. Use recordings you have permission to play and respect the providers' terms. The author asks that you not distribute the player or portable build commercially.

The repository and its builds are licensed under [GNU AGPL-3.0](LICENSE). The Verse and Tempera renderers were ported from [folia-major](https://github.com/chthollyphile/folia-major); some word animations were adapted from [JPV Lyrics Motion Kit](https://github.com/donbeeshyvt-jpg/jpv-lyrics-motion-kit). Aria also draws on [JIZURA](https://github.com/852wa/JIZURA), [Anime4K](https://github.com/bloc97/Anime4K), third-party fonts and other projects. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for per-file credits and licenses.

<details>
<summary>Music sources, tools and typefaces</summary>

- Providers: [KuGouMusicApi](https://github.com/MakcRe/KuGouMusicApi), [NeteaseCloudMusicApiBackup](https://github.com/nooblong/NeteaseCloudMusicApiBackup) (based on Binaryify/NeteaseCloudMusicApi) and [qq-music-api](https://github.com/sansenjian/qq-music-api).
- Application and text tools: [Tauri](https://tauri.app/), [segmentit](https://github.com/nekobato/segmentit) and [kuromoji.js](https://github.com/takuyaa/kuromoji.js).
- Typefaces include Noto Sans CJK, Noto Serif CJK, the LXGW family, Ark Pixel and Cubic 11.

</details>
