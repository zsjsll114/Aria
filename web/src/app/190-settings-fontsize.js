/* ============================================================
 * 190-settings-fontsize.js — 由 src/app.js 拆分自动生成（split_app.js）
 * 来源区间: 原第 8843-9257 行 | 单元数: 13
 * 参照源 web/src/app.js 已删除（拆分完成，勿按旧行号定位）；仅改分片
 * ============================================================ */
import { EQ_PRESETS, EQ_STORAGE_KEY } from '../config/constants.js';
import { playerConfig } from '../config/defaults.js';
import { DEFAULT_ACCENT } from '../config/themePalette.js';
import { getBlurBgLayers } from '../infrastructure/dom.js';
import { volumePercentToGain } from '../utils/volumeCurve.js';
import { audio, renderLyrics } from './20-lyrics-render.js';
import { volumeBar } from './30-dom-refs.js';
import { setPlayMode, updatePlayModeIcon } from './75-play-mode.js';
import { applyPlaybackRate, applyPreservesPitch, applyPracticeState } from './85-rate-download.js';
import { applyEqPreset, saveEqSettings } from './90-eq.js';
import { notifyLyricWaveConfigChanged } from './57-wordcloud-camera.js';
import { invalidateActiveLineSprites } from '../core/activeLineSprite.js';
import { applyColorOverlay, generatePrebakedBlurBackground, getActiveBgLayer, shouldUsePrebakedBlur } from './100-cover-background.js';
import { saveSettings } from './180-boot-config.js';
import { applyFontFamily, applyFontWeight, applyModeFontFamily, applyGlassStrength } from './210-color-multilang.js';
import { applyAppearanceTokens } from '../core/appearanceMod.js';
import { getLanguage, setLanguage } from '../core/i18n.js';
import { readFlatSettingValue, writeFlatSettingValue } from '../core/settingsStore.js';
import { logWarn, logCatch } from '../services/log.js';

let _lyricsDomDirty = false;

/* 应用所有设置到播放器 */
function applyAllSettings() {
            const p = appSettings.playback;
            const l = appSettings.lyrics;
            const _b = appSettings.background;
            const _i = appSettings.interface;

            if (typeof globalThis.Aria !== 'undefined' && typeof globalThis.Aria.syncBottomBarCollapsed === 'function') {
                globalThis.Aria.syncBottomBarCollapsed();
            }

            /* 播放设置 */
            /* ★ 不在此重放 volume（2026-09-25 probe3 实测）：volume 是运行时可变状态
               （滑杆/遥控器/淡入淡出都在改）。
               __reapplyFontSettings 触发的全量重放若重写 volume，自定义字体注册完成
               后 ~2.5s 会把用户刚刚调过的音量覆写。boot 初始值由 10-config-state.js 与
               180-boot-config.js 从上次关闭时保存的音量恢复，此处只同步音频节点增益。 */
            audio.volume = volumePercentToGain(volume);
            if (volumeBar) volumeBar.style.width = volume + '%';
            playMode = p.defaultPlayMode;
            if (typeof updatePlayModeIcon === 'function') updatePlayModeIcon();
            applyPlaybackRate(p.defaultRate);
            applyPreservesPitch(p.preservesPitch);
            /* ★ 练习模式（需求 15）优先级最高，必须放在上面两行**之后**：
               开启时把速度钉到 practiceRate 并强制关闭保音高
               （与独占路径的 Rust 线性重采样保持一致），否则会被 defaultRate 覆盖回去。
               启动恢复也靠这一句 —— 用户上次开着练习模式关掉 App，这次要还在。 */
            applyPracticeState();

            /* 歌词设置 */
            applyLyricFontSize(l.fontSize);
            applyLyricBlurLevel(l.blurLevel);
            applyHighlightColor(l.highlightColor);

            /* 背景设置 */
            applyBackgroundSettings();

            /* 界面设置 */
            applyInterfaceSettings();

            /* 音效设置：首次使用时应用默认EQ预设 */
            const rawEq = localStorage.getItem(EQ_STORAGE_KEY);
            if (!rawEq && appSettings.audio.defaultEqPreset !== 'default') {
                const preset = EQ_PRESETS[appSettings.audio.defaultEqPreset];
                if (preset) {
                    eqGains = [...preset];
                    eqActivePreset = appSettings.audio.defaultEqPreset;
                    saveEqSettings();
                }
            }

            /* ★ 确保每次刷新页面或启动时应用当前视图模式的全量独立外观（包含情感词发光等） */
            try {
                applyModeSettings(currentViewMode || 'cover');
            } catch (e) {
                logWarn('settingsFontsize', '[applyAllSettings] applyModeSettings error:', e);
            }
        }

/* ========== 应用函数 ========== */
/* LYRIC_FONT_MAP 已提升至顶部 */
/* ★ 基准字号 (medium = 1.0x 的基准像素值，设为原 1.50x 体量) */
const FONT_BASE_ORIGINAL = 36;

/* medium 档位翻译/罗马音基准 px */
const FONT_BASE_SUB = 24;
/* ★ 2026-11-29 样式表与根变量写入防抖：相同文本/属性值绝不重复改写 CSSOM，
   消除切换 18 种歌词模式时 4 次全文档样式失效（14,000+ DOM 节点 RecalcStyle）。 */
function _writeStyleIfChanged(id, css) {
            let style = document.getElementById(id);
            if (!style) {
                style = document.createElement('style');
                style.id = id;
                document.head.appendChild(style);
            }
            if (style.textContent !== css) {
                style.textContent = css;
            }
            return style;
        }
function _setVarIfChanged(el, prop, val) {
            if (!el || !el.style) return false;
            const s = String(val);
            if (el.style.getPropertyValue(prop) !== s) {
                el.style.setProperty(prop, s);
                return true;
            }
            return false;
        }
function _setRootVarIfChanged(root, prop, val) {
            return _setVarIfChanged(root, prop, val);
        }
let _cachedPlayerContainer = null;
function _getMainPlayerContainer() {
            if (_cachedPlayerContainer && _cachedPlayerContainer.isConnected) return _cachedPlayerContainer;
            if (typeof document === 'undefined') return null;
            _cachedPlayerContainer = document.querySelector('.player-container:not(.preview-player)');
            return _cachedPlayerContainer;
        }
let _lastThemeColorApplied = '';
let _lyricFontStyleReady = false;
let _lyricHighlightStyleReady = false;

function applyLyricFontSize(size) {
            /* 兼容旧格式：档位关键字 small/medium/large/xlarge → 倍率 */
            let scale;
            if (typeof size === 'string' && (size === 'small' || size === 'medium' || size === 'large' || size === 'xlarge')) {
                const map = { small: 0.75, medium: 1.0, large: 1.35, xlarge: 1.7 };
                scale = map[size] || 1.0;
            } else {
                scale = parseFloat(size);
                if (isNaN(scale) || scale <= 0) scale = 1.0;
                /* ★ 迁移旧像素值：如果 >3 说明是旧的 px 值，自动转为倍率 */
                if (scale > 3) scale = scale / FONT_BASE_ORIGINAL;
            }
            const originalSize = (FONT_BASE_ORIGINAL * scale) + 'px';
            const subSize = (FONT_BASE_SUB * scale) + 'px';
            /* ★ 静态规则只写一次 + 作用域变量落在 .player-container，
               切换 23 种模式零 <head><style> 重解析，避免全文档 18,000 节点 RecalcStyle */
            if (!_lyricFontStyleReady) {
                _writeStyleIfChanged('lyric-font-style', `
                    .player-container:not(.preview-player):not(.view-wordcloud):not(.view-flyin) .lrc-original { --font-size: var(--aria-lrc-fs, 36px) !important; font-size: var(--aria-lrc-fs, 36px) !important; }
                    .player-container:not(.preview-player):not(.view-wordcloud) .lrc-romaji,
                    .player-container:not(.preview-player):not(.view-wordcloud) .lrc-translation { --font-size: var(--aria-lrc-sub-fs, 24px) !important; font-size: var(--aria-lrc-sub-fs, 24px) !important; }
                `);
                _lyricFontStyleReady = true;
            }
            const pc = _getMainPlayerContainer();
            if (pc) {
                const changedA = _setVarIfChanged(pc, '--aria-lrc-fs', originalSize);
                const changedB = _setVarIfChanged(pc, '--aria-lrc-sub-fs', subSize);
                if (changedA || changedB) invalidateActiveLineSprites();
            }
        }

function applyLyricBlurLevel(level) {
            /* Apple Music 单调递增景深阶梯（覆盖 d0~d8 全程，绝不断档回弹或倒挂）：
               · d0 锐利清晰；d+1~d+8 模糊与透明度全程单调递进；
               · 已唱行 (.blur-past) 统一比同距离未唱行轻柔退后一档。 */
            const lvl = Math.max(0, Math.min(8, Number.isFinite(Number(level)) ? parseInt(level, 10) : 5));
            const blurSteps = [0, 1.4, 2.6, 3.8, 4.8, 5.6, 6.2, 6.6, 7.0];
            const opacitySteps = [1, 0.52, 0.40, 0.30, 0.22, 0.17, 0.14, 0.12, 0.10];
            const pastBlurSteps = [0, 2.6, 3.8, 4.8, 5.6, 6.2, 6.6, 7.0, 7.4];
            const pastOpacitySteps = [1, 0.40, 0.30, 0.22, 0.17, 0.14, 0.12, 0.10, 0.08];
            let css = '';
            for (let d = 0; d <= 8; d++) {
                const effD = Math.min(d, lvl);
                const bl = blurSteps[effD];
                const op = (d <= lvl) ? opacitySteps[d] : opacitySteps[Math.max(0, Math.min(lvl, 8))];
                const filterDecl = bl > 0 ? `blur(${bl}px)` : 'none';
                css += d === 0
                    ? `.line.blur-d0 { opacity: ${op}; filter: none; }\n`
                    : `.line.blur-d${d}:not(:hover) { opacity: ${op}; filter: ${filterDecl}; }\n`;
            }
            for (let d = 1; d <= 8; d++) {
                const eff = Math.min(d, lvl);
                const bl = lvl === 0 ? 'none' : `blur(${pastBlurSteps[eff]}px)`;
                const op = lvl === 0 ? 0.55 : pastOpacitySteps[eff];
                css += `.player-container:is(.view-cover, .view-lyrics) .line.blur-past:not(:hover).blur-d${d} { opacity: ${op}; filter: ${bl}; }\n`;
            }
            _writeStyleIfChanged('lyric-blur-style', css);
        }

function applyHighlightColor(color) {
            const l = appSettings.lyrics;
            const rawHighlight = String(color || l.highlightColor || '#ffffff').trim();
            /* 当保持默认白色高亮时，允许接入 AI/封面生成的极淡主题微染色（主体仍是高对比白/黑字）；
               用户显式指定非默认高亮色时完全尊重用户选择 */
            const isDefaultWhite = !rawHighlight || /^#fff(?:fff)?$/i.test(rawHighlight);
            const highlightColor = isDefaultWhite ? 'var(--aria-lyric-tint-dark, #ffffff)' : rawHighlight;
            const highlightLight = isDefaultWhite ? 'var(--aria-lyric-tint-light, #111318)' : rawHighlight;
            const highlightInactiveColor = l.highlightInactiveColor || 'rgba(255,255,255,0.6)';
            const inactiveColor = l.inactiveColor || '#ffffff';
            const align = l.align || 'left';
            /* 缩放原点跟随对齐方向，避免溢出 */
            const transformOrigin = align === 'left' ? 'left center'
                                  : align === 'right' ? 'right center'
                                  : 'center center';
            /* ★ 静态样式表只注入一次，变量与对齐属性全部作用域落在 .player-container，
               彻底消除 cover ↔ lyrics 等模式互切时的全文档 18,000 节点 CSSOM 重排 */
            if (!_lyricHighlightStyleReady) {
                _writeStyleIfChanged('lyric-highlight-style', `
                    .word-highlight { color: var(--highlight-color, #ffffff) !important; }
                    .line.active .lrc-original { color: var(--highlight-color, #ffffff) !important; }
                    .line .word { color: var(--highlight-inactive-color, rgba(255,255,255,0.6)); }
                    .line.active .word { color: var(--highlight-inactive-color, rgba(255,255,255,0.6)); }
                    .line.active .word-highlight { color: var(--highlight-color, #ffffff) !important; }
                    body.light-theme .line.active .word:not(.word-emotion) > .word-highlight,
                    body.light-theme .line.active .lrc-original { color: var(--aria-lrc-hl-light, var(--aria-lyric-tint-light, #111318)) !important; }
                    .line:not(.active) .lrc-original { color: var(--aria-lrc-inactive, #ffffff); }
                    .player-container:not(.preview-player) .lrc-original { text-align: var(--aria-lrc-align, left); }
                    .player-container:not(.preview-player) .lrc-romaji { text-align: var(--aria-lrc-align, left); }
                    .player-container:not(.preview-player) .lrc-translation { text-align: var(--aria-lrc-align, left); }
                    /* ★ 默认/歌词模式焦点行进入与向上退出：缩放交由 .line 单一合成器层（wave.step）统一驱动至 1.03，
                       消除子元素 .lrc-original/.lrc-romaji/.lrc-translation 独立缩放引发的每帧 Layout/Layerize 抖动 */
                    .player-container:is(.view-cover, .view-lyrics):not(.view-flyin):not(.view-wordcloud) .line .lrc-original,
                    .player-container:is(.view-cover, .view-lyrics):not(.view-flyin):not(.view-wordcloud) .line .lrc-romaji,
                    .player-container:is(.view-cover, .view-lyrics):not(.view-flyin):not(.view-wordcloud) .line .lrc-translation {
                        transition: color 0.42s ease, text-shadow 0.42s ease-out;
                    }
                    .player-container:is(.view-cover, .view-lyrics):not(.view-flyin):not(.view-wordcloud) .line.active .lrc-original,
                    .player-container:is(.view-cover, .view-lyrics):not(.view-flyin):not(.view-wordcloud) .line.active .lrc-romaji,
                    .player-container:is(.view-cover, .view-lyrics):not(.view-flyin):not(.view-wordcloud) .line.active .lrc-translation {
                        transform: none;
                    }
                    .player-container:is(.view-flyin) .line .lrc-original,
                    .player-container:is(.view-flyin) .line .lrc-romaji,
                    .player-container:is(.view-flyin) .line .lrc-translation {
                        transform: scale(1);
                        transform-origin: var(--aria-lyric-origin, left center);
                        transition: transform 0.48s cubic-bezier(0.22, 1, 0.36, 1), color 0.42s ease, text-shadow 0.42s ease-out;
                    }
                    .player-container:is(.view-flyin) .line.active .lrc-original,
                    .player-container:is(.view-flyin) .line.active .lrc-romaji,
                    .player-container:is(.view-flyin) .line.active .lrc-translation {
                        transform: scale(1.03);
                        transform-origin: var(--aria-lyric-origin, left center);
                    }
                    /* ★ 词云模式不缩放高亮行（避免溢出碰撞检测的包围盒） */
                    .view-wordcloud .line.active .lrc-original,
                    .view-wordcloud .line.active .lrc-romaji,
                    .view-wordcloud .line.active .lrc-translation {
                        transform: none !important;
                    }
                    /* ★ 防止高亮行缩放导致文字溢出容器（clip 不影响滚动） */
                    .line.active { overflow-x: clip; }
                    .line .line-time { right: 15px; left: auto; }
                    .player-container[data-lyric-align="right"] .line .line-time { left: 15px; right: auto; }
                `);
                _lyricHighlightStyleReady = true;
            }
            const scopeEl = _getMainPlayerContainer() || (typeof document !== 'undefined' ? document.documentElement : null);
            if (scopeEl) {
                const c1 = _setVarIfChanged(scopeEl, '--highlight-color', highlightColor);
                const c2 = _setVarIfChanged(scopeEl, '--aria-lrc-hl-light', highlightLight);
                const c3 = _setVarIfChanged(scopeEl, '--highlight-inactive-color', highlightInactiveColor);
                const c4 = _setVarIfChanged(scopeEl, '--aria-lrc-inactive', inactiveColor);
                const c5 = _setVarIfChanged(scopeEl, '--aria-lrc-align', align);
                const c6 = _setVarIfChanged(scopeEl, '--aria-lyric-origin', transformOrigin);
                if (scopeEl.dataset && scopeEl.dataset.lyricAlign !== align) {
                    scopeEl.dataset.lyricAlign = align;
                }
                if (c1 || c2 || c3 || c4 || c5 || c6) invalidateActiveLineSprites();
            }
        }

function applyLyricAlign(align) {
            appSettings.lyrics.align = align;
            /* 复用 highlight style 节点，重新生成全部歌词样式 */
            applyHighlightColor(appSettings.lyrics.highlightColor);
        }

/* ★ 切换视图模式时应用该模式的全套独立外观设置 */
function applyModeSettings(mode) {
            if (!appSettings.modeSettings) {
                appSettings.modeSettings = {
                    cover: { align: 'left', fontSize: 1.0, blurLevel: 5, lyricLineGap: 12, lyricStaggerMs: 48, lyricSpringSpeed: 9.2, lyricFocusPos: 28, highlightColor: '#ffffff', highlightInactiveColor: 'rgba(255,255,255,0.6)', inactiveColor: '#ffffff', showTranslation: true, showRomaji: true, bgBlur: 60, bgBrightness: 0.35, swayEnabled: true, swayAmp: 12, swayDuration: 16, fontFamily: 'default', emotionGlow: 10 },
                    lyrics: { align: 'center', fontSize: 1.0, blurLevel: 5, lyricLineGap: 12, lyricStaggerMs: 48, lyricSpringSpeed: 9.2, lyricFocusPos: 28, highlightColor: '#ffffff', highlightInactiveColor: 'rgba(255,255,255,0.6)', inactiveColor: '#ffffff', showTranslation: true, showRomaji: true, bgBlur: 60, bgBrightness: 0.35, swayEnabled: true, swayAmp: 12, swayDuration: 16, fontFamily: 'default', emotionGlow: 10 },
                    flyin: { align: 'center', fontSize: 1.0, blurLevel: 5, highlightColor: '#ffffff', showTranslation: true, showRomaji: true, graphicColor: DEFAULT_ACCENT, bgBlur: 80, bgBrightness: 0.12, swayEnabled: true, swayAmp: 12, swayDuration: 16, fontFamily: 'default', flyinTranslateY: 14, flyinScale: 0.8, flyinGlow: 8, flyinTransSize: 15, flyinTransBottom: 16, emotionGlow: 10 },
                    wordcloud: { align: 'center', fontSize: 20, blurLevel: 5, highlightColor: '#ffffff', showTranslation: true, showRomaji: true, bgBlur: 60, bgBrightness: 0.35, swayEnabled: true, swayAmp: 12, swayDuration: 16, fontFamily: 'default', wcFontMin: 14, wcFontMax: 36, wcDensity: 20, wcDimBlur: 4, wcDimOpacity: 0.25, wcLerpFactor: 0.04, emotionGlow: 10 },
                    pv: { align: 'center', fontSize: 36, blurLevel: 5, highlightColor: '#ffffff', showTranslation: true, showRomaji: true, graphicColor: DEFAULT_ACCENT, bgBlur: 60, bgBrightness: 0.35, swayEnabled: true, swayAmp: 12, swayDuration: 16, fontFamily: 'default', preset: 'dream', cameraSpeed: 1.0, cameraZoom: 1.0, showHud: true, showParticles: true, showDecorations: true, aiColorSync: true, animationIntensity: 'normal', postProcessEnabled: false, postProcessGrain: 0.2, postProcessContrast: 0, postProcessRgbShift: 0, postProcessHalftone: 0, postProcessVignette: 0.85, postProcessLensDistortion: 0.3, postProcessLensDispersion: 0.6, showOnlyText: false, showGuide: true, showGiantDecorativeText: true, showFixedGeo: true, cameraIntensity: 1, typographyMotion: 1, mgDensity: 1, outerFrameMode: 'full', interludeStaff: false, emotionGlow: 10 },
                    /* ★ neon/letterpress 缺席时 applyModeSettings 会 fallback 到 cover 档
                       （错档的字号/字体设置被错误应用），与 defaults.js 保持同键 */
                    neon: { align: 'center', fontSize: 1.0, highlightColor: '#ffffff', showTranslation: true, fontFamily: 'default', emotionGlow: 14 },
                    letterpress: { align: 'center', fontSize: 1.0, highlightColor: '#ffffff', showTranslation: true, fontFamily: 'default', emotionGlow: 14 },
                    dimension: { align: 'center', fontSize: 32, blurLevel: 5, highlightColor: '#ffffff', showTranslation: true, showRomaji: true, bgColor: DEFAULT_ACCENT, bgBlur: 60, bgBrightness: 0.35, swayEnabled: true, swayAmp: 12, swayDuration: 16, fontFamily: 'default', emotionGlow: 10 },
                    /* ★ 字面 · Jizura 缺席时的兜底——不补就会 fallback 到 cover 档
                       （错档的字号/字体被错误应用），与 defaults.js 保持同键 */
                    jizura: { align: 'center', fontSize: 1.0, highlightColor: '#ffffff', showTranslation: true, fontFamily: 'default', emotionGlow: 12, style: 'ai', mood: null, extra: true, aspect: '16:9', fps: 24, fast: null, perf: 'auto', beat: 'every', wordSync: 'off', motion: 0.7, glitch: 0.55, chroma: 0.7, decor: 0.5, density: 0.55, texture: 0.6, flash: true, hud: 'auto' },
                    prism: { fontSize: 1.0, highlightColor: '#7ce8ff', showTranslation: true, showRomaji: true, fontFamily: 'default', prismPreset: 'auto', prismCutRate: 'phrase', prismRefraction: 0.75, prismDispersion: 0.68, prismCaustics: 0.72, prismCamera: 0.85, prismHud: true },
                    astrolabe: { fontSize: 1.0, highlightColor: '#f5efe4', showTranslation: true, showRomaji: true, fontFamily: 'default', astrolabePreset: 'auto', astrolabeCutRate: 'phrase', astrolabeInversion: true, astrolabeHatch: 0.75, astrolabeContrast: 0.80, astrolabeCamera: 0.85, astrolabeCropMarks: true, astrolabeGrain: true, astrolabePrintLevel: 'balanced' },
                    vitrail: { fontSize: 1.0, highlightColor: '#f3d58b', showTranslation: true, showRomaji: true, fontFamily: 'default', vitrailPreset: 'auto', vitrailArchitecture: 'auto', vitrailCamera: 0.85, vitrailLighting: 0.90, vitrailReflection: true, vitrailParticles: true, vitrailParallax: true, vitrailQuality: 'auto' },
                    focalcut: { fontSize: 1.0, highlightColor: '', showTranslation: true, showRomaji: true, fontFamily: 'default', focalcutPolarity: 'auto', focalcutCutRate: 'normal', focalcutSplitLens: true, focalcutCamera: 0.90, focalcutGuides: true, focalcutRackFocus: true },
                    sumi: { fontSize: 1.0, highlightColor: '', showTranslation: true, showRomaji: true, fontFamily: 'default', emotionGlow: 10, sumiPalette: 'auto', sumiLayout: 'auto', sumiBleed: 0.75, sumiGold: 0.72, sumiLandscape: true, sumiSeal: true },
                    automaton: { fontSize: 1.0, highlightColor: '', showTranslation: true, showRomaji: true, fontFamily: 'default', emotionGlow: 10, automatonTheme: 'auto', automatonFlapSpeed: 1.0, automatonGears: 1.0, automatonLens: true, automatonTelemetry: true },
                    shadowplay: { fontSize: 1, fontFamily: 'default', showTranslation: true, showRomaji: true },
                    linebreak: { fontSize: 1, fontFamily: 'default', showTranslation: true, showRomaji: true },
                    echomap: { fontSize: 1, fontFamily: 'default', showTranslation: true, showRomaji: true,
                        echoMapPaper: 'auto', echoMapTour: true, echoMapLabels: true, echoMapRelief: 1 },
                    mist: { fontSize: 1, highlightColor: '', fontFamily: 'default', showTranslation: true, showRomaji: true, mistScene: 'city', mistRain: 1, mistTravel: true, mistDrops: true },
                    weave: { fontSize: 1, highlightColor: '', fontFamily: 'default', showTranslation: true,
                        showRomaji: true, weaveMaterial: 'silk', weaveWidth: 1, weaveMotion: 1, weaveScene: true },
                    hakoniwa: { fontSize: 1.0, highlightColor: '', showTranslation: true, showRomaji: true, fontFamily: 'default', emotionGlow: 10, hakoniwaScene: 'auto', hakoniwaCamera: 'narrative', hakoniwaStyle: 'auto', hakoniwaDensity: 'ultra', hakoniwaDiegetic: true, hakoniwaLyricPos: 'top-left' },
                    voxelium: { fontSize: 1.0, highlightColor: '', showTranslation: true, showRomaji: true, fontFamily: 'default', emotionGlow: 10, voxeliumScene: 'auto', voxeliumFrame: 'glass', voxeliumWeather: 'auto', voxeliumLighting: 'auto', voxeliumEmotionSwitch: true, voxeliumTransition: 'lift', voxeliumCamera: 'narrative', voxeliumDiegetic: true, voxeliumLyricPos: 'top-left' }
                };
            }
            const s = appSettings.modeSettings[mode] || appSettings.modeSettings.cover;
            if (!s) return;
            let needRender = false;

            /* 对齐（直接落值，交由下方唯一一次 applyHighlightColor 统一写 CSSOM，避免双次全文档样式失效） */
            if (s.align !== undefined) { appSettings.lyrics.align = s.align; }
            /* 模糊度 */
            if (s.blurLevel !== undefined) { appSettings.lyrics.blurLevel = parseInt(s.blurLevel); applyLyricBlurLevel(appSettings.lyrics.blurLevel); }
            /* 颜色 */
            if (s.highlightColor !== undefined) appSettings.lyrics.highlightColor = s.highlightColor;
            if (s.highlightInactiveColor !== undefined) appSettings.lyrics.highlightInactiveColor = s.highlightInactiveColor;
            if (s.inactiveColor !== undefined) appSettings.lyrics.inactiveColor = s.inactiveColor;
            applyHighlightColor(appSettings.lyrics.highlightColor || '#ffffff');
            /* 翻译与罗马音 */
            if (s.showTranslation !== undefined && appSettings.lyrics.showTranslation !== s.showTranslation) { appSettings.lyrics.showTranslation = s.showTranslation; needRender = true; }
            if (s.showRomaji !== undefined && appSettings.lyrics.showRomaji !== s.showRomaji) { appSettings.lyrics.showRomaji = s.showRomaji; needRender = true; }
            /* 字号 —— 本模式有值用本模式的，否则回落到全局值（不污染 appSettings.lyrics.fontSize） */
            {
                const raw = (s.fontSize !== undefined) ? s.fontSize : appSettings.lyrics.fontSize;
                let fsVal = (raw === undefined || raw === null || raw === '') ? 1 : raw;
                const fsNum = parseFloat(fsVal);
                if (!isNaN(fsNum) && fsNum > 3) {
                    /* 旧像素值 → 倍率 (FONT_BASE_ORIGINAL = 36) */
                    fsVal = fsNum / FONT_BASE_ORIGINAL;
                    if (s.fontSize !== undefined) s.fontSize = fsVal; /* 同步回 modeSettings 避免反复迁移 */
                }
                applyLyricFontSize(fsVal);
            }
            /* 全局主题色：控制全局控件/按钮/强调色 */
            const effectiveThemeColor = appSettings.interface.themeColor || DEFAULT_ACCENT;
            applyThemeColor(effectiveThemeColor);
            /* 背景设置（模糊度、亮度、摇摆）：全屏自绘不透明模式隐藏底层模糊层，跳过无谓背景重绘与样式失效 */
            const isOpaqueBgMode = typeof document !== 'undefined' && document.body
                && document.body.classList.contains('vis-opaque-bg')
                && !document.body.classList.contains('mv-bg-on');
            if (!isOpaqueBgMode) {
                applyBackgroundSettings(s);
            }
            /* 字体 — 作用域应用到播放器容器，不污染全局字体 */
            applyModeFontFamily(s.fontFamily);

            /* 各模式专有变量导出到播放器容器（作用域收敛至 ~240 节点，避免脏化 :root 触发全页 18,000 节点样式重算） */
            if (typeof document !== 'undefined') {
                const root = document.documentElement;
                const stageScope = _getMainPlayerContainer() || root;
                if (s.graphicColor !== undefined) _setRootVarIfChanged(root, '--graphic-color', s.graphicColor);
                if (s.bgColor !== undefined) _setVarIfChanged(stageScope, '--bg-color', s.bgColor);
                if (s.flyinTranslateY !== undefined) _setVarIfChanged(stageScope, '--flyin-translateY', s.flyinTranslateY + 'px');
                if (s.flyinScale !== undefined) _setVarIfChanged(stageScope, '--flyin-scale', s.flyinScale);
                if (s.flyinGlow !== undefined) _setVarIfChanged(stageScope, '--flyin-glow', s.flyinGlow + 'px');
                if (s.flyinTransSize !== undefined) _setVarIfChanged(stageScope, '--flyin-trans-size', s.flyinTransSize + 'px');
                if (s.flyinTransBottom !== undefined) _setVarIfChanged(stageScope, '--flyin-trans-bottom', s.flyinTransBottom + 'px');
                if (s.wcFontMin !== undefined) _setVarIfChanged(stageScope, '--wc-font-min', s.wcFontMin + 'rem');
                if (s.wcFontMax !== undefined) _setVarIfChanged(stageScope, '--wc-font-max', s.wcFontMax + 'rem');
                if (s.wcDensity !== undefined) _setVarIfChanged(stageScope, '--wc-density', s.wcDensity + 'px');
                if (s.wcDimBlur !== undefined) _setVarIfChanged(stageScope, '--wc-dim-blur', s.wcDimBlur + 'px');
                if (s.wcDimOpacity !== undefined) _setVarIfChanged(stageScope, '--wc-dim-opacity', s.wcDimOpacity);
                /* ★ 情感词发光强度（每个模式独立） */
                if (s.emotionGlow !== undefined) {
                    const glowChanged = _setVarIfChanged(stageScope, '--emotion-glow', (parseFloat(s.emotionGlow) || 10) + 'px');
                    if (glowChanged && typeof applyEmotionWordColors === 'function' && aiEmotionWords && aiEmotionWords.length > 0) {
                        try { applyEmotionWordColors(); } catch (e) { logCatch('settingsFontsize', e); }
                    }
                }
            }

            if (mode === 'cover' || mode === 'lyrics') {
                notifyLyricWaveConfigChanged();
            }
            if (mode === 'pv' && pvEngineInstance) {
                pvEngineInstance.applySettings(s);
            }
            if (mode === 'pv' && typeof window !== 'undefined' && (window.__sonnetEngineReady || window.__sonnetProbe)) {
                import('../core/visualizers/sonnet/sonnetMode.js').then(m => {
                    m.applySonnetSettings(s);
                }).catch(e => logCatch('settingsFontsize', e));
            }
            if (mode === 'tempera') {
                import('../core/visualizers/tempera/temperaMode.js').then(m => {
                    m.applyTemperaSettings(s);
                }).catch(e => logCatch('settingsFontsize', e));
            }
            if (mode === 'tunnel' && tunnelEngineInstance) {
                tunnelEngineInstance.applySettings(s);
            }
            if (mainVisManager && mainVisManager.has(mode)) {
                mainVisManager.applySettings(s);
            }
            /* ★ 2026-11-29 切入全屏自绘视觉器时 #lyricsScroll 已 display:none：
               禁止在切换热路径上白白重建 2280 个歌词 span（此前导致每次切模式触发 buildWordsInto + 回流），
               仅标脏待切回 DOM 歌词模式时一次性补渲 */
            const isNonDomVisMode = isOpaqueBgMode
                || Boolean(mainVisManager && mainVisManager.has(mode))
                || mode === 'pv' || mode === 'tempera' || mode === 'tunnel';
            if (isNonDomVisMode) {
                if (needRender) _lyricsDomDirty = true;
            } else if ((needRender || _lyricsDomDirty) && typeof lyrics !== 'undefined' && lyrics.length > 0) {
                _lyricsDomDirty = false;
                renderLyrics(lyrics);
            }
        }

function applyThemeColor(color) {
            if (!color || typeof document === 'undefined') return;
            const root = document.documentElement;
            const modOwnsAccent = root.getAttribute('data-aria-mod-dyncolor') === '1' && Boolean(root.getAttribute('data-aria-mod-id'));
            if (_lastThemeColorApplied === color && (modOwnsAccent || root.style.getPropertyValue('--aria-accent') === color)) {
                return;
            }
            _lastThemeColorApplied = color;
            /* ★ L2+ 动态取色模组（M3E / Liquid Glass）启用时由模组全权托管 --aria-accent，
               避免启动后字体异步注册触发 __reapplyFontSettings 把封面动态色覆盖回静态主题色 */
            if (!modOwnsAccent) {
                /* ★ P1（2026-10-05）：写入口统一到 --aria-accent（勿写 --theme-color） */
                _setRootVarIfChanged(root, '--aria-accent', color);
                let hex = color.replace('#', '');
                if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
                if (hex.length === 6) {
                    const r = parseInt(hex.slice(0, 2), 16);
                    const g = parseInt(hex.slice(2, 4), 16);
                    const b = parseInt(hex.slice(4, 6), 16);
                    _setRootVarIfChanged(root, '--aria-accent-rgb', `${r}, ${g}, ${b}`);
                }
            }
            _setRootVarIfChanged(root, '--vis-theme-color', color);
            _setRootVarIfChanged(root, '--pv-emotion-color', color);
        }

function applyBackgroundSettings(modeOverride = null) {
            const rawBg = appSettings.background || {};
            const curMs = (modeOverride && typeof modeOverride === 'object')
                ? modeOverride
                : (typeof currentViewMode === 'string' && appSettings.modeSettings
                    ? appSettings.modeSettings[currentViewMode]
                    : null);
            const b = {
                dynamicBg: rawBg.dynamicBg,
                blur: (curMs && curMs.bgBlur !== undefined) ? parseInt(curMs.bgBlur) : rawBg.blur,
                brightness: (curMs && curMs.bgBrightness !== undefined) ? parseFloat(curMs.bgBrightness) : rawBg.brightness,
                swayEnabled: (curMs && curMs.swayEnabled !== undefined) ? Boolean(curMs.swayEnabled) : rawBg.swayEnabled,
                swayAmp: (curMs && curMs.swayAmp !== undefined) ? parseInt(curMs.swayAmp) : rawBg.swayAmp,
                swayDuration: (curMs && curMs.swayDuration !== undefined) ? parseInt(curMs.swayDuration) : rawBg.swayDuration,
            };
            const layers = getBlurBgLayers();
            if (layers.length === 0) return;
            playerConfig.enableBlurBackground = b.dynamicBg;

            const usePrebaked = typeof shouldUsePrebakedBlur === 'function' && shouldUsePrebakedBlur();
            const wantBake = usePrebaked || b.blur >= 18;

            if (b.dynamicBg) {
                const active = getActiveBgLayer();
                if (!active.classList.contains('visible')) active.classList.add('visible');
                const rawUrlMatch = (active.style.backgroundImage || '').match(/url\(["']?(.+?)["']?\)/);
                const curBgUrl = rawUrlMatch ? rawUrlMatch[1] : '';
                const sourceUrl = active.dataset.rawBgUrl || (curBgUrl && !curBgUrl.startsWith('data:image') && !curBgUrl.startsWith('blob:') ? curBgUrl : '');
                const alreadyBaked = curBgUrl.startsWith('data:image') || curBgUrl.startsWith('blob:') || active.classList.contains('is-prebaked');

                /* ★ 2026-11-29 GPU 减负：全档位在 blur >= 18 时与 100-cover-background 统一 96/128 尺寸以 100% 命中预烘焙缓存 */
                if (wantBake && typeof generatePrebakedBlurBackground === 'function') {
                    const bakeSize = usePrebaked ? 96 : 128;
                    const isLightMode = typeof document !== 'undefined' && (
                        document.documentElement.getAttribute('data-aria-mod-mode') === 'light'
                        || Boolean(document.body && document.body.classList.contains('light-theme'))
                    );
                    const bakeSig = `${sourceUrl}|${b.blur}|${b.brightness}|${bakeSize}|${isLightMode ? 'L' : 'D'}`;
                    if (sourceUrl && active.dataset.bakedSig === bakeSig && alreadyBaked) {
                        if (active.style.filter !== 'none') active.style.filter = 'none';
                    } else if (sourceUrl) {
                        layers.forEach(bg => {
                            if ((bg.style.backgroundImage || '').includes('data:image') || (bg.style.backgroundImage || '').includes('blob:')) {
                                if (bg.style.filter !== 'none') bg.style.filter = 'none';
                            }
                        });
                        generatePrebakedBlurBackground(sourceUrl, b.blur, b.brightness, bakeSize).then(baked => {
                            if (baked && typeof baked === 'string' && (baked.startsWith('data:') || baked.startsWith('blob:'))) {
                                active.classList.add('is-prebaked');
                                active.dataset.bakedSig = bakeSig;
                                active.style.backgroundImage = `url("${baked}")`;
                                active.style.filter = 'none';
                            } else {
                                active.classList.remove('is-prebaked');
                                const fStr = `blur(${Math.max(36, b.blur)}px) brightness(${b.brightness})`;
                                if (active.style.filter !== fStr) active.style.filter = fStr;
                            }
                        }).catch((e) => logCatch('settingsFontsize', e));
                    } else if (alreadyBaked) {
                        layers.forEach(bg => {
                            if (!bg.classList.contains('is-prebaked')) bg.classList.add('is-prebaked');
                            if (bg.style.filter !== 'none') bg.style.filter = 'none';
                        });
                    } else {
                        const fStr = `blur(${Math.max(36, b.blur)}px) brightness(${b.brightness})`;
                        layers.forEach(bg => {
                            bg.classList.remove('is-prebaked');
                            if (bg.style.filter !== fStr) bg.style.filter = fStr;
                        });
                    }
                } else {
                    const fStr = `blur(${b.blur}px) brightness(${b.brightness})`;
                    layers.forEach(bg => {
                        bg.classList.remove('is-prebaked');
                        if (bg.dataset.rawBgUrl && ((bg.style.backgroundImage || '').includes('data:image') || (bg.style.backgroundImage || '').includes('blob:'))) {
                            bg.style.backgroundImage = `url("${bg.dataset.rawBgUrl}")`;
                        }
                        if (bg.style.filter !== fStr) bg.style.filter = fStr;
                    });
                }
            } else {
                layers.forEach(bg => {
                    if (bg.style.filter !== 'none') bg.style.filter = 'none';
                });
                getActiveBgLayer().classList.add('visible');
                applyColorOverlay(0, 0, 0, 0.8);
            }

            /* 摇摆动画 - 两个层保持同步（无显卡虚拟机或极简档下彻底停止动画，消除每帧旋转消耗） */
            const isMinimal = typeof document !== 'undefined' && document.body && document.body.classList.contains('perf-minimal');
            const isSw = typeof document !== 'undefined' && (document.documentElement.classList.contains('is-software-renderer') || Boolean(window.__isSoftwareRenderer));
            const isReduced = Boolean(appSettings.interface && appSettings.interface.reducedMotion);
            const animStr = (b.swayEnabled && !isMinimal && !isSw && !isReduced)
                ? `bgSway ${b.swayDuration}s ease-in-out infinite`
                : 'none';
            layers.forEach(bg => { if (bg.style.animation !== animStr) bg.style.animation = animStr; });

            if (b.swayEnabled && !isMinimal && !isSw && !isReduced) {
                /* 动态注入摇摆幅度（相同规则跳过 CSSOM 写入） */
                _writeStyleIfChanged('bg-sway-style', `@keyframes bgSway { 0%,100% { transform: rotate(-${b.swayAmp}deg) scale(1.1); } 50% { transform: rotate(${b.swayAmp}deg) scale(1.1); } }`);
            }
        }

function applyInterfaceSettings() {
            const i = appSettings.interface;
            applyThemeColor(i.themeColor);
            applyGlassStrength(i.glassStrength);
            applyFontFamily(i.fontFamily);
            applyFontWeight(i.fontWeight);
            if (typeof document !== 'undefined' && document.documentElement) {
                document.documentElement.classList.toggle('aria-reduced-motion', Boolean(i.reducedMotion));
            }
            try { applyAppearanceTokens(i.appearanceTokens); } catch (e) { logCatch('settingsFontsize', e); }
            let css = '';
            if (i.compactMode) {
                css += `
                    .control-button { width: 38px !important; height: 38px !important; }
                    .controls-row { gap: 16px !important; }
                    .player-controls-wrapper { width: clamp(280px, 24vw, 360px) !important; min-width: 280px !important; }
                    .player-container { gap: clamp(8px, 1.5vw, 20px) !important; padding: clamp(8px, 1.5vh, 20px) clamp(20px, 2.5vw, 40px) !important; }
                    .song-info-wrapper { gap: 4px !important; }
                    .progress-container { margin-top: 6px !important; }
                `;
            }
            _writeStyleIfChanged('interface-style', css);
        }

/* ========== 设置面板交互 ========== */
/* previewEngineInstance 已提升至 bootApp 之上声明，避免 TDZ */
/* ========== 全局设置键值读取与更新 ========== */
function getSettingValue(key) {
            if (!appSettings) return '';
            if (key === 'language') return getLanguage();
            return readFlatSettingValue(key, appSettings);
        }

function setSettingValue(key, value) {
            if (!appSettings) return;
            if (key === 'language') {
                if (!appSettings.interface) appSettings.interface = {};
                appSettings.interface.language = value;
                setLanguage(value);
                saveSettings();
                return;
            }
            if (key === 'aiProvider' && typeof updateAiProviderUI === 'function') {
                updateAiProviderUI(value);
                saveSettings({ immediate: true });
                return;
            }
            writeFlatSettingValue(key, value, appSettings);
            switch (key) {
                case 'defaultPlayMode':
                    if (typeof setPlayMode === 'function') setPlayMode(value);
                    break;
                case 'defaultRate':
                    if (audio) audio.playbackRate = appSettings.playback.defaultRate;
                    break;
                case 'defaultEqPreset':
                    if (typeof applyEqPreset === 'function') applyEqPreset(value);
                    break;
                case 'fontFamily':
                    applyFontFamily(appSettings.interface.fontFamily);
                    /* ★ 同步到外观预览引擎，使预览页实时跟随字体切换 */
                    if (typeof previewEngineInstance !== 'undefined' && previewEngineInstance && typeof previewEngineInstance.setModeVar === 'function') {
                        try { previewEngineInstance.setModeVar('fontFamily', appSettings.interface.fontFamily); } catch (e) { logCatch('settingsFontsize', e); }
                    }
                    break;
                /* ★ 换档必须让渲染器重建：S/M/L 的 pass 图与纹理编号完全不同
                   （9 / 17 / 19 pass），拿旧实例画新档等于用错权重。
                   先复位降级闸 —— 上一档可能已经因为吃不下被自动关掉，
                   不复位的话用户换到更轻的档也不会重新生效。 */
                case 'mvUpscaleTier':
                    if (typeof Aria !== 'undefined') {
                        if (typeof Aria.resetMvUpscaleGuard === 'function') Aria.resetMvUpscaleGuard();
                        if (typeof Aria.applyMvBgSettings === 'function') Aria.applyMvBgSettings();
                    }
                    break;
            }
            saveSettings();
        }

export { FONT_BASE_ORIGINAL, FONT_BASE_SUB, applyAllSettings, applyBackgroundSettings, applyHighlightColor, applyInterfaceSettings, applyLyricAlign, applyLyricBlurLevel, applyLyricFontSize, applyModeSettings, applyThemeColor, getSettingValue, setSettingValue };

/* 监听深浅色模式切换（data-aria-mod-mode）：立即重烘封面模糊底图，保证浅色模式封面色彩通透明亮 */
if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
    let _lastModThemeMode = document.documentElement.getAttribute('data-aria-mod-mode') || '';
    const _bgModeObserver = new MutationObserver(() => {
        const curMode = document.documentElement.getAttribute('data-aria-mod-mode') || '';
        if (curMode !== _lastModThemeMode) {
            _lastModThemeMode = curMode;
            try { applyBackgroundSettings(); } catch (e) { logCatch('settingsFontsize', e); }
        }
    });
    _bgModeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-aria-mod-mode'] });
}

/* ★ 自定义字体异步注册完成后的重放钩子（由 215-multilang-fonts 触发）：
   boot 时序 applyFontFamily 先于 IndexedDB 字体注册，自定义字体的
   族名解析会失败——注册完成后重跑 applyAllSettings 恢复用户字体设置 */
if (typeof window !== 'undefined') {
    window.__reapplyFontSettings = () => {
        try { applyAllSettings(); } catch { /* 忽略：重放失败不影响首渲 */ }
        /* ★ 视觉引擎容器的 --vis-font-family 是 inline 自定义属性，优先级高于
           根节点同名变量；boot 竞态下它可能已落到「注册前解析的错误回退值」，
           且此后无人再触碰（applyAllSettings 只刷根节点）——用户实测表现：
           霓虹/活字启动后字体与退出时不一致。注册完成后必须重放当前实例的
           settings，让 VisualizerBase 以真族名重写容器 inline 值。 */
        try {
            const mgr = (typeof window !== 'undefined' && window.mainVisManager) ||
                        (typeof mainVisManager !== 'undefined' ? mainVisManager : null);
            if (mgr && mgr.activeInstance && mgr.settings) mgr.applySettings(mgr.settings);
        } catch { /* 忽略 */ }
        try {
            const pe = (typeof window !== 'undefined' && window.previewEngineInstance) ||
                       (typeof previewEngineInstance !== 'undefined' ? previewEngineInstance : null);
            if (pe && typeof pe.setModeVar === 'function') {
                const cm = pe.currentMode || (typeof currentViewMode !== 'undefined' ? currentViewMode : 'cover');
                const ms = (typeof appSettings !== 'undefined' && appSettings.modeSettings && appSettings.modeSettings[cm]) || null;
                const mf = (ms && ms.fontFamily) || 'default';
                pe.setModeVar('fontFamily', mf);
                if (typeof pe.applyModeVars === 'function') pe.applyModeVars();
            }
        } catch { /* 忽略 */ }
    };
}
