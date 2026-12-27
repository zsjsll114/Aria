/**
 * PreviewEngine v4 — 设置面板外观预览引擎
 * - 逐字符拆分（所有行都有逐字效果）
 * - 无缝循环播放（句间无间隔，最后一句播完立即切到第一句）
 * - 播放器控件（播放/暂停、进度条）
 * - 禁用歌词行点击跳转
 * - 四种模式独立设置面板
 * - ★ 所有逐字歌词硬编码，不再从 API 获取
 * - ★ 设置改动同步到主播放器
 */
import { TunnelEngine } from './tunnelEngine/TunnelEngine.js';
import { arrangeWordCloud, isCloudHeadline, cloudLens, frameCloudAxis } from './wordCloudLayout.js';
import { VisualizerManager } from './visualizers/VisualizerManager.js';
import { buildFlyinStageHTML } from './shapeField.js';
import { composeFlyinLineDOM } from './flyinLayout.js';
import { parseYrc } from '../parsers/yrcParser.js';
import { logWarn, logCatch } from '../services/log.js';

const global = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this);

export function resolveFontFamily(fontKey, globalFontKey) {
    /* ★ 当选择"跟随字体设置"时，解析为全局字体设置 */
    if (!fontKey || fontKey === 'default' || fontKey === 'inherit') {
        const gKey = (globalFontKey !== undefined)
            ? globalFontKey
            : ((typeof globalThis !== 'undefined' && globalThis.appSettings && globalThis.appSettings.interface)
                ? globalThis.appSettings.interface.fontFamily
                : null);
        if (gKey && gKey !== 'default' && gKey !== 'inherit') {
            /* 递归解析全局字体（但避免无限递归） */
            return resolveFontFamilyInner(gKey);
        }
        return "'Segoe UI', 'Microsoft YaHei', sans-serif";
    }
    return resolveFontFamilyInner(fontKey);
}

function resolveFontFamilyInner(fontKey) {
    if (!fontKey || fontKey === 'default' || fontKey === 'inherit') {
        return "'Segoe UI', 'Microsoft YaHei', sans-serif";
    }
    const cfList = (typeof window !== 'undefined' && window.customFonts) ? window.customFonts : (typeof globalThis !== 'undefined' && globalThis.customFonts ? globalThis.customFonts : {});
    if (cfList) {
        if (cfList[fontKey]) {
            const cf = cfList[fontKey];
            return `'${cf.family}', '${cf.label}', sans-serif`;
        }
        const match = Object.values(cfList).find(c => 
            c.key === fontKey || 
            c.family === fontKey || 
            c.label === fontKey || 
            c.fileName === fontKey ||
            (c.label && fontKey && c.label.toLowerCase() === fontKey.toLowerCase())
        );
        if (match) {
            return `'${match.family}', '${match.label}', sans-serif`;
        }
    }

    const FONT_MAP = {
        'default': "'Segoe UI', 'Microsoft YaHei', sans-serif",
        'serif': "'SimSun', 'Songti SC', 'STSong', serif",
        'kai': "'KaiTi', 'STKaiti', '楷体', serif",
        'hei': "'SimHei', 'Microsoft YaHei', 'STHeiti', '黑体', sans-serif",
        'fangsong': "'FangSong', 'STFangsong', '仿宋', serif",
        'mono': "'Consolas', 'Courier New', 'Microsoft YaHei', monospace"
    };
    if (FONT_MAP[fontKey]) return FONT_MAP[fontKey];
    if (fontKey.includes("'") || fontKey.includes(',') || fontKey.includes('sans-serif') || fontKey.includes('serif')) {
        return fontKey;
    }
    return `'${fontKey}', sans-serif`;
}

    /* ★ 硬编码所有语言的逐字歌词数据（无缝紧凑排布） */
    const FALLBACK_SONGS = [
        { lang: '英文', langCode: 'en', title: 'golden hour', artist: 'JVKE', target: "Sittin' in the car listening to the Blonde fallin' for each other", yrc: "[0,5500](0,500)Sittin'(500,200) in(700,300)the(1000,500) car(1500,1000)listening(2500,200)to(2700,400)the(3100,700)Blonde(3800,700)fallin'(4500,500)for(5000,500)each(5500,300)other", translation: '坐在车里听着金发乐队为彼此倾倒', romaji: '' },
        { lang: '日文', langCode: 'ja', title: 'Bad Apple!!', artist: 'nomico', target: '気だるさがほらグルグル廻って', yrc: '[5600,4400](5600,800)気(6400,1000)だるさが(7400,500)ほら(7900,1000)グルグル(8900,700)廻って', translation: '倦怠感看啊一圈圈转着', romaji: 'kidarusaga hora guruguru mawatte' },
        { lang: '韩文', langCode: 'ko', title: '나만 바라봐', artist: 'TAEYANG', target: '내가 기댈 곳은 너 하나뿐 이지만', yrc: '[10100,4900](10100,700)내가(10800,700)기댈(11500,500)곳은(12000,500)너(12500,1000)하나뿐(13500,600)이지만', translation: '我能依靠的地方只有你一个', romaji: '' },
        { lang: '中文', langCode: 'zh', title: '搁浅', artist: '周杰伦', target: '我拉着线复习你给的温柔', yrc: '[15100,4400](15100,500)我(15600,600)拉着(16200,400)线(16600,600)复习(17200,400)你(17600,500)给的(18100,1000)温柔', translation: '', romaji: '' },
        { lang: '葡萄牙语', langCode: 'pt', title: 'MONTAGEM XONADA', artist: 'DJ Javi26 / DJ Samir / MXZI', target: 'Eu vou viver a minha vida dançando', yrc: '[19600,5200](19600,300)Eu(19900,300)vou(20200,700)viver(20900,300)a(21200,700)minha(21900,1000)vida(22900,900)dançando(23800,1000)', translation: '我要过着我的生活跳舞', romaji: '' },
        { lang: '俄语', langCode: 'ru', title: "L'internationale", artist: 'Degeyter / Yakovlevich', target: 'Воспрянет род людской!', yrc: '[24900,4100](24900,1200)Воспрянет(26100,800)род(26900,1800)людской!', translation: '人类将奋起！', romaji: '' }
    ];
    const COVER_URL = 'src/img/T002R800x800M000002OR8wD3Lo3E5.webp';

    /* ★ 用户原版播放/暂停 SVG 图标（精准 32x28 视口，完全居中且不裁切） */
    const PLAY_SVG = '<svg viewBox="0 0 32 28" width="18" height="16" fill="currentColor" style="display:block;margin:auto;"><path d="M10.345 23.287c.415 0 .763-.15 1.22-.407l12.742-7.404c.838-.481 1.178-.855 1.178-1.46 0-.599-.34-.972-1.178-1.462L11.565 5.158c-.457-.265-.805-.407-1.22-.407-.789 0-1.345.606-1.345 1.57V21.71c0 .971.556 1.577 1.345 1.577z" fill-rule="nonzero"></path></svg>';
    const PAUSE_SVG = '<svg viewBox="0 0 32 28" width="18" height="16" fill="currentColor" style="display:block;margin:auto;"><path d="M13.293 22.772c.955 0 1.436-.481 1.436-1.436V6.677c0-.98-.481-1.427-1.436-1.427h-2.457c-.954 0-1.436.473-1.436 1.427v14.66c-.008.954.473 1.435 1.436 1.435h2.457zm7.87 0c.954 0 1.427-.481 1.427-1.436V6.677c0-.98-.473-1.427-1.428-1.427h-2.465c-.955 0-1.428.473-1.428 1.427v14.66c0 .954.473 1.435 1.428 1.435h2.465z" fill-rule="nonzero"></path></svg>';

    class PreviewEngine {
        constructor(containerEl, appSettings) {
            this.container = containerEl;
            this.visManager = new VisualizerManager();
            this.lyrics = []; this.activeLineIndex = -1; this.currentMode = 'cover';
            /* ★ 挂起标志 + 释放代际号（见 suspendPreviews / releasePreviews）。
               代际号用于作废"关闭设置时仍在飞的异步引擎创建"——否则它们 resolve 后
               会把刚释放的引擎又挂回来，WebGL 上下文跟着复活。 */
            this._previewsSuspended = false; this._previewGen = 0;
            this.startTime = 0; this.isPlaying = true; this.rafId = null;
            this.lineElements = []; this.wordElementsByLine = []; this.wordHighlightElementsByLine = [];
            this.wcCanvasW = 0; this.wcCanvasH = 0; this.wcCurrentX = 0; this.wcCurrentY = 0;
            this.wcCurrentScale = 1; this.wcLayoutDone = false;
            /* 词云相机优化：布局版本号 + 焦点坐标缓存（避免每帧强制布局） */
            this._wcLayoutVer = 0; this._wcCamCache = null; this._wcLayoutTimer = null;
            this._wcBumpedIdx = null;
            /* 默认/歌词预览 AM 阶梯弹簧状态 */
            this._waveNodes = []; this._waveSwitchAt = 0; this._waveLastFrame = 0;
            this._waveDirty = true; this._waveSettleRaf = null;
            this._waveModeKey = ''; this._wavePadBase = -1; this._waveFocusPos = -1;
            /* 总时长：无缝循环（最后一句结束时间 = 循环周期） */
            this.cycleDuration = 29500;
            /* ★ 从主播放器 appSettings 读取初始值 */
            this.appSettings = appSettings || {};
            const s = this.appSettings;
            const tc = (s.interface && s.interface.themeColor) || '#E8BE6A';
            const ly = s.lyrics || {};
            const bg = s.background || {};
            const intf = s.interface || {};
            const ms = s.modeSettings || {};
            
            const globalFontKey = intf.fontFamily || 'default';
            /* ★ 辅助：将旧像素值迁移为倍率 (FONT_BASE = 24) */
            const migrateFontScale = (v, defaultVal) => {
                const n = parseFloat(v);
                if (isNaN(n) || n <= 0) return defaultVal;
                return n > 3 ? (n / 24) : n;
            };
            const getMS = (mode, key, fallback) => {
                const raw = (ms[mode] && ms[mode][key] !== undefined) ? ms[mode][key] : fallback;
                if (key === 'fontSize') return migrateFontScale(raw, fallback);
                return raw;
            };

            const defaultVisModeVar = (modeKey) => ({
                fontSize: getMS(modeKey, 'fontSize', 1.0),
                highlightColor: getMS(modeKey, 'highlightColor', '#ffffff'),
                themeColor: tc,
                graphicColor: getMS(modeKey, 'graphicColor', tc),
                bgColor: getMS(modeKey, 'bgColor', tc),
                showTranslation: getMS(modeKey, 'showTranslation', ly.showTranslation !== false),
                showRomaji: getMS(modeKey, 'showRomaji', ly.showRomaji !== false),
                fontFamily: getMS(modeKey, 'fontFamily', globalFontKey),
                emotionGlow: getMS(modeKey, 'emotionGlow', 10)
            });
            /* 模式独立设置（每个模式完全独立，包括背景/字体/情感发光） */
            this.modeVars = {
                cover: {
                    fontSize: getMS('cover', 'fontSize', 1.0),
                    blurLevel: getMS('cover', 'blurLevel', ly.blurLevel !== undefined ? ly.blurLevel : 2),
                    lyricLineGap: getMS('cover', 'lyricLineGap', 12),
                    lyricStaggerMs: getMS('cover', 'lyricStaggerMs', 48),
                    lyricSpringSpeed: getMS('cover', 'lyricSpringSpeed', 9.2),
                    lyricFocusPos: getMS('cover', 'lyricFocusPos', 28),
                    highlightColor: getMS('cover', 'highlightColor', ly.highlightColor || '#ffffff'),
                    highlightInactiveColor: getMS('cover', 'highlightInactiveColor', ly.highlightInactiveColor || 'rgba(255,255,255,0.6)'),
                    inactiveColor: getMS('cover', 'inactiveColor', ly.inactiveColor || 'rgba(255,255,255,0.4)'),
                    align: getMS('cover', 'align', ly.align || 'left'),
                    showTranslation: getMS('cover', 'showTranslation', ly.showTranslation !== false),
                    showRomaji: getMS('cover', 'showRomaji', ly.showRomaji !== false),
                    themeColor: tc,
                    bgBlur: getMS('cover', 'bgBlur', bg.blur !== undefined ? bg.blur : 60),
                    bgBrightness: getMS('cover', 'bgBrightness', bg.brightness !== undefined ? bg.brightness : 0.35),
                    swayEnabled: getMS('cover', 'swayEnabled', bg.swayEnabled !== false),
                    swayAmp: getMS('cover', 'swayAmp', bg.swayAmp || 12),
                    swayDuration: getMS('cover', 'swayDuration', bg.swayDuration || 16),
                    fontFamily: getMS('cover', 'fontFamily', globalFontKey),
                    emotionGlow: getMS('cover', 'emotionGlow', 10)
                },
                lyrics: {
                    fontSize: getMS('lyrics','fontSize', 1.0),
                    blurLevel: getMS('lyrics','blurLevel', 2),
                    lyricLineGap: getMS('lyrics', 'lyricLineGap', 12),
                    lyricStaggerMs: getMS('lyrics', 'lyricStaggerMs', 48),
                    lyricSpringSpeed: getMS('lyrics', 'lyricSpringSpeed', 9.2),
                    lyricFocusPos: getMS('lyrics', 'lyricFocusPos', 28),
                    highlightColor: getMS('lyrics','highlightColor', '#ffffff'),
                    highlightInactiveColor: getMS('lyrics','highlightInactiveColor', 'rgba(255,255,255,0.6)'),
                    inactiveColor: getMS('lyrics','inactiveColor', 'rgba(255,255,255,0.4)'),
                    align: getMS('lyrics','align', 'center'),
                    showTranslation: getMS('lyrics','showTranslation', ly.showTranslation !== false),
                    showRomaji: getMS('lyrics','showRomaji', ly.showRomaji !== false),
                    themeColor: tc,
                    bgBlur: getMS('lyrics','bgBlur', 60),
                    bgBrightness: getMS('lyrics','bgBrightness', 0.35),
                    swayEnabled: getMS('lyrics', 'swayEnabled', bg.swayEnabled !== false),
                    swayAmp: getMS('lyrics', 'swayAmp', bg.swayAmp || 12),
                    swayDuration: getMS('lyrics', 'swayDuration', bg.swayDuration || 16),
                    fontFamily: getMS('lyrics','fontFamily', globalFontKey),
                    emotionGlow: getMS('lyrics','emotionGlow', 10)
                },
                flyin: {
                    fontSize: getMS('flyin','fontSize', 1.0),
                    flyinTranslateY: getMS('flyin','flyinTranslateY', 16),
                    flyinScale: getMS('flyin','flyinScale', 0.85),
                    flyinGlow: getMS('flyin','flyinGlow', 8),
                    flyinTransSize: getMS('flyin','flyinTransSize', 14),
                    flyinTransBottom: getMS('flyin','flyinTransBottom', 16),
                    align: getMS('flyin','align', 'center'),
                    highlightColor: getMS('flyin','highlightColor', '#ffffff'),
                    showTranslation: getMS('flyin','showTranslation', ly.showTranslation !== false),
                    showRomaji: getMS('flyin','showRomaji', ly.showRomaji !== false),
                    themeColor: tc,
                    graphicColor: getMS('flyin', 'graphicColor', getMS('flyin', 'themeColor', tc)),
                    bgBlur: getMS('flyin','bgBlur', 80),
                    bgBrightness: getMS('flyin','bgBrightness', 0.12),
                    swayEnabled: getMS('flyin','swayEnabled', bg.swayEnabled !== false),
                    swayAmp: getMS('flyin','swayAmp', bg.swayAmp || 12),
                    swayDuration: getMS('flyin','swayDuration', bg.swayDuration || 16),
                    fontFamily: getMS('flyin','fontFamily', globalFontKey),
                    emotionGlow: getMS('flyin','emotionGlow', 10)
                },
                wordcloud: {
                    wcFontMin: getMS('wordcloud', 'wcFontMin', 1.2),
                    wcFontMax: getMS('wordcloud', 'wcFontMax', 4.5),
                    wcDensity: getMS('wordcloud', 'wcDensity', 18),
                    wcLerpFactor: getMS('wordcloud', 'wcLerpFactor', 0.04),
                    wcDimBlur: getMS('wordcloud', 'wcDimBlur', 6),
                    wcDimOpacity: getMS('wordcloud', 'wcDimOpacity', 0.15),
                    highlightColor: getMS('wordcloud', 'highlightColor', '#ffffff'),
                    showTranslation: getMS('wordcloud', 'showTranslation', ly.showTranslation !== false),
                    showRomaji: getMS('wordcloud', 'showRomaji', ly.showRomaji !== false),
                    themeColor: tc,
                    bgBlur: getMS('wordcloud', 'bgBlur', 80),
                    bgBrightness: getMS('wordcloud', 'bgBrightness', 0.10),
                    swayEnabled: getMS('wordcloud', 'swayEnabled', bg.swayEnabled !== false),
                    swayAmp: getMS('wordcloud', 'swayAmp', bg.swayAmp || 12),
                    swayDuration: getMS('wordcloud', 'swayDuration', bg.swayDuration || 16),
                    fontFamily: getMS('wordcloud', 'fontFamily', globalFontKey),
                    emotionGlow: getMS('wordcloud','emotionGlow', 10)
                },
                pv: {
                    fontSize: getMS('pv', 'fontSize', 1.5),
                    preset: getMS('pv', 'preset', 'dream'),
                    /* ★ 2026-10-11：进 modeVars 才能让外观面板重开时回填成真实值
                       （syncModeSectionValues 的 `mv` 取到对象就不再往回落） */
                    animationIntensity: getMS('pv', 'animationIntensity', 'normal'),
                    /* ★ 2026-10-11 后期处理组：同样必须进 modeVars，否则外观面板重开时
                       这组控件回填不上（`mv` 取到对象就不再往回落，见上面那条注释） */
                    postProcessEnabled: getMS('pv', 'postProcessEnabled', false),
                    postProcessGrain: getMS('pv', 'postProcessGrain', 0.2),
                    postProcessContrast: getMS('pv', 'postProcessContrast', 0),
                    postProcessRgbShift: getMS('pv', 'postProcessRgbShift', 0),
                    postProcessHalftone: getMS('pv', 'postProcessHalftone', 0),
                    postProcessVignette: getMS('pv', 'postProcessVignette', 0.85),
                    postProcessLensDistortion: getMS('pv', 'postProcessLensDistortion', 0.3),
                    postProcessLensDispersion: getMS('pv', 'postProcessLensDispersion', 0.6),
                    /* ★ 2026-10-11 画面元素开关（仅文字 / 引导线 / 巨型装饰字 / 装饰画框）：
                       同样必须进 modeVars，否则面板重开时这 4 个 toggle 回填不上 */
                    showOnlyText: getMS('pv', 'showOnlyText', false),
                    showGuide: getMS('pv', 'showGuide', true),
                    showGiantDecorativeText: getMS('pv', 'showGiantDecorativeText', true),
                    showFixedGeo: getMS('pv', 'showFixedGeo', true),
                    /* ★ 2026-10-11 三个数值旋钮 + 外层边框三档 + 间奏标记扩展（同上：不回填就白做） */
                    cameraIntensity: getMS('pv', 'cameraIntensity', 1),
                    typographyMotion: getMS('pv', 'typographyMotion', 1),
                    mgDensity: getMS('pv', 'mgDensity', 1),
                    outerFrameMode: getMS('pv', 'outerFrameMode', 'full'),
                    interludeStaff: getMS('pv', 'interludeStaff', false),
                    halftoneSize: getMS('pv', 'halftoneSize', 6),
                    cameraSpeed: getMS('pv', 'cameraSpeed', 1.0),
                    cameraZoom: getMS('pv', 'cameraZoom', 1.0),
                    showHud: getMS('pv', 'showHud', true),
                    showParticles: getMS('pv', 'showParticles', true),
                    showDecorations: getMS('pv', 'showDecorations', true),
                    aiColorSync: getMS('pv', 'aiColorSync', true),
                    highlightColor: getMS('pv', 'highlightColor', '#ffffff'),
                    showTranslation: getMS('pv', 'showTranslation', ly.showTranslation !== false),
                    showRomaji: getMS('pv', 'showRomaji', ly.showRomaji !== false),
                    themeColor: tc,
                    graphicColor: getMS('pv', 'graphicColor', getMS('pv', 'themeColor', tc)),
                    fontFamily: getMS('pv', 'fontFamily', globalFontKey),
                    emotionGlow: getMS('pv','emotionGlow', 10)
                },
                tunnel: {
                    fontSize: getMS('tunnel', 'fontSize', 1.1),
                    cameraSpeed: getMS('tunnel', 'cameraSpeed', 1.0),
                    cameraDamping: getMS('tunnel', 'cameraDamping', 0.045),
                    transitDuration: getMS('tunnel', 'transitDuration', 450),
                    rowGap: getMS('tunnel', 'rowGap', 90),
                    showStreaks: getMS('tunnel', 'showStreaks', true),
                    showEcho: getMS('tunnel', 'showEcho', true),
                    aiColorSync: getMS('tunnel', 'aiColorSync', true),
                    highlightColor: getMS('tunnel', 'highlightColor', '#ffffff'),
                    showTranslation: getMS('tunnel', 'showTranslation', ly.showTranslation !== false),
                    showRomaji: getMS('tunnel', 'showRomaji', ly.showRomaji !== false),
                    themeColor: tc,
                    graphicColor: getMS('tunnel', 'graphicColor', getMS('tunnel', 'themeColor', tc)),
                    fontFamily: getMS('tunnel', 'fontFamily', globalFontKey),
                    emotionGlow: getMS('tunnel','emotionGlow', 12)
                },
                dimension: defaultVisModeVar('dimension'),
                /* ★ 字面 · Jizura：预览区拿的是通用版式变量（本模式真正画什么由引擎决定，
                   预览只保证"参数改动有回响"与切模式不串档）。
                   ★ 2026-10-11：本模式的**专有键必须一并进 modeVars**。回填函数
                   `syncModeSectionValues` 取 `mv = modeVars[mode] || appSettings.modeSettings[mode] || …`
                   —— 对象为真就不再往回落，于是 jizura 的风格/情绪/密度/闪光等控件
                   一直停在 HTML 里写死的初始值（重开面板看到的不是真实设置）。
                   注意 .setting-btn-group（perf/beat）谁也没回填，是更早就存在的缺口。 */
                jizura: Object.assign({}, defaultVisModeVar('jizura'), {
                    /* ★ 2026-10-11 默认改成 'ai'：AI 分析完自动挑一套风格，不用用户手选
                       （无分析结果时引擎回落抽签，观感等同旧的「自动匹配」） */
                    style: getMS('jizura', 'style', 'ai'),
                    mood: getMS('jizura', 'mood', null),
                    /* 追加分：面板的「追加部件」toggle（默认开，见 defaults.js） */
                    extra: getMS('jizura', 'extra', true),
                    aspect: getMS('jizura', 'aspect', '16:9'),
                    fps: getMS('jizura', 'fps', 24),
                    fast: getMS('jizura', 'fast', null),
                    perf: getMS('jizura', 'perf', 'auto'),
                    beat: getMS('jizura', 'beat', 'every'),
                    wordSync: getMS('jizura', 'wordSync', 'off'),
                    motion: getMS('jizura', 'motion', 0.7),
                    glitch: getMS('jizura', 'glitch', 0.55),
                    chroma: getMS('jizura', 'chroma', 0.7),
                    decor: getMS('jizura', 'decor', 0.5),
                    density: getMS('jizura', 'density', 0.55),
                    texture: getMS('jizura', 'texture', 0.6),
                    flash: getMS('jizura', 'flash', true),
                    hud: getMS('jizura', 'hud', 'auto'),
                }),
                prism: Object.assign({}, defaultVisModeVar('prism'), {
                    fontFamily: getMS('prism', 'fontFamily', globalFontKey),
                    showTranslation: getMS('prism', 'showTranslation', true),
                    showRomaji: getMS('prism', 'showRomaji', true),
                    prismPreset: getMS('prism', 'prismPreset', 'auto'),
                    prismCutRate: getMS('prism', 'prismCutRate', 'phrase'),
                    prismRefraction: getMS('prism', 'prismRefraction', 0.75),
                    prismDispersion: getMS('prism', 'prismDispersion', 0.68),
                    prismCaustics: getMS('prism', 'prismCaustics', 0.72),
                    prismCamera: getMS('prism', 'prismCamera', 0.85),
                    prismHud: getMS('prism', 'prismHud', true),
                }),
                vitrail: Object.assign({}, defaultVisModeVar('vitrail'), {
                    fontFamily: getMS('vitrail', 'fontFamily', globalFontKey),
                    showTranslation: getMS('vitrail', 'showTranslation', true),
                    showRomaji: getMS('vitrail', 'showRomaji', true),
                    vitrailPreset: getMS('vitrail', 'vitrailPreset', 'auto'),
                    vitrailArchitecture: getMS('vitrail', 'vitrailArchitecture', 'auto'),
                    vitrailCamera: getMS('vitrail', 'vitrailCamera', 0.85),
                    vitrailLighting: getMS('vitrail', 'vitrailLighting', 0.90),
                    vitrailReflection: getMS('vitrail', 'vitrailReflection', true),
                    vitrailParticles: getMS('vitrail', 'vitrailParticles', true),
                    vitrailParallax: getMS('vitrail', 'vitrailParallax', true),
                    vitrailQuality: getMS('vitrail', 'vitrailQuality', 'auto'),
                }),
                focalcut: Object.assign({}, defaultVisModeVar('focalcut'), {
                    fontFamily: getMS('focalcut', 'fontFamily', globalFontKey),
                    showTranslation: getMS('focalcut', 'showTranslation', true),
                    showRomaji: getMS('focalcut', 'showRomaji', true),
                    focalcutPolarity: getMS('focalcut', 'focalcutPolarity', 'auto'),
                    focalcutCutRate: getMS('focalcut', 'focalcutCutRate', 'normal'),
                    focalcutSplitLens: getMS('focalcut', 'focalcutSplitLens', true),
                    focalcutCamera: getMS('focalcut', 'focalcutCamera', 0.90),
                    focalcutGuides: getMS('focalcut', 'focalcutGuides', true),
                    focalcutRackFocus: getMS('focalcut', 'focalcutRackFocus', true),
                }),
                sumi: Object.assign({}, defaultVisModeVar('sumi'), {
                    fontFamily: getMS('sumi', 'fontFamily', globalFontKey),
                    showTranslation: getMS('sumi', 'showTranslation', true),
                    showRomaji: getMS('sumi', 'showRomaji', true),
                    sumiPalette: getMS('sumi', 'sumiPalette', 'auto'),
                    sumiLayout: getMS('sumi', 'sumiLayout', 'auto'),
                    sumiBleed: getMS('sumi', 'sumiBleed', 0.75),
                    sumiGold: getMS('sumi', 'sumiGold', 0.72),
                    sumiLandscape: getMS('sumi', 'sumiLandscape', true),
                    sumiSeal: getMS('sumi', 'sumiSeal', true),
                }),
                automaton: Object.assign({}, defaultVisModeVar('automaton'), {
                    fontFamily: getMS('automaton', 'fontFamily', globalFontKey),
                    showTranslation: getMS('automaton', 'showTranslation', true),
                    showRomaji: getMS('automaton', 'showRomaji', true),
                    automatonTheme: getMS('automaton', 'automatonTheme', 'auto'),
                    automatonFlapSpeed: getMS('automaton', 'automatonFlapSpeed', 1.0),
                    automatonGears: getMS('automaton', 'automatonGears', 1.0),
                    automatonLens: getMS('automaton', 'automatonLens', true),
                    automatonTelemetry: getMS('automaton', 'automatonTelemetry', true),
                }),
                shadowplay: defaultVisModeVar('shadowplay'),
                linebreak: defaultVisModeVar('linebreak'),
                echomap: Object.assign({}, defaultVisModeVar('echomap'), {
                    echoMapPaper: getMS('echomap', 'echoMapPaper', 'auto'),
                    echoMapTour: getMS('echomap', 'echoMapTour', true),
                    echoMapLabels: getMS('echomap', 'echoMapLabels', true),
                    echoMapRelief: getMS('echomap', 'echoMapRelief', 1),
                }),
                mist: Object.assign({}, defaultVisModeVar('mist'), {
                    mistScene: getMS('mist', 'mistScene', 'city'),
                    mistRain: getMS('mist', 'mistRain', 1),
                    mistTravel: getMS('mist', 'mistTravel', true),
                    mistDrops: getMS('mist', 'mistDrops', true),
                }),
                weave: Object.assign({}, defaultVisModeVar('weave'), {
                    weaveMaterial: getMS('weave', 'weaveMaterial', 'silk'),
                    weaveScene: getMS('weave', 'weaveScene', true),
                    weaveWidth: getMS('weave', 'weaveWidth', 1),
                    weaveMotion: getMS('weave', 'weaveMotion', 1),
                }),
                hakoniwa: Object.assign({}, defaultVisModeVar('hakoniwa'), {
                    fontFamily: getMS('hakoniwa', 'fontFamily', globalFontKey),
                    showTranslation: getMS('hakoniwa', 'showTranslation', true),
                    showRomaji: getMS('hakoniwa', 'showRomaji', true),
                    hakoniwaScene: getMS('hakoniwa', 'hakoniwaScene', 'auto'),
                    hakoniwaCamera: getMS('hakoniwa', 'hakoniwaCamera', 'narrative'),
                    hakoniwaStyle: getMS('hakoniwa', 'hakoniwaStyle', 'auto'),
                    hakoniwaDensity: getMS('hakoniwa', 'hakoniwaDensity', 'ultra'),
                    hakoniwaDiegetic: getMS('hakoniwa', 'hakoniwaDiegetic', true),
                    hakoniwaLyricPos: getMS('hakoniwa', 'hakoniwaLyricPos', 'top-left'),
                }),
                voxelium: Object.assign({}, defaultVisModeVar('voxelium'), {
                    fontFamily: getMS('voxelium', 'fontFamily', globalFontKey),
                    showTranslation: getMS('voxelium', 'showTranslation', true),
                    showRomaji: getMS('voxelium', 'showRomaji', true),
                    voxeliumScene: getMS('voxelium', 'voxeliumScene', 'auto'),
                    voxeliumFrame: getMS('voxelium', 'voxeliumFrame', 'glass'),
                    voxeliumWeather: getMS('voxelium', 'voxeliumWeather', 'auto'),
                    voxeliumLighting: getMS('voxelium', 'voxeliumLighting', 'auto'),
                    voxeliumEmotionSwitch: getMS('voxelium', 'voxeliumEmotionSwitch', true),
                    voxeliumTransition: getMS('voxelium', 'voxeliumTransition', 'lift'),
                    voxeliumCamera: getMS('voxelium', 'voxeliumCamera', 'narrative'),
                    voxeliumDiegetic: getMS('voxelium', 'voxeliumDiegetic', true),
                    voxeliumLyricPos: getMS('voxelium', 'voxeliumLyricPos', 'top-left'),
                })
                };
            this.globalVars = { 
                glassStrength: (intf.glassStrength != null ? intf.glassStrength : 40),
                themeColor: tc
            };
            /* ★ 设置变更回调（同步到主播放器） */
            this.onSettingChange = null;
            this._blurStyleEl = null;
            this._swayStyleEl = null;
            this._emotionStyleEl = null;
            this._reRenderTimers = [];
            this._flyinTimers = [];
            this._flyinNeedsScale = false;
        }

        _clearReRenderTimers() {
            if (Array.isArray(this._reRenderTimers)) {
                this._reRenderTimers.forEach(id => clearTimeout(id));
                this._reRenderTimers = [];
            }
        }

        _clearFlyinTimers() {
            if (Array.isArray(this._flyinTimers)) {
                this._flyinTimers.forEach(id => clearTimeout(id));
                this._flyinTimers = [];
            }
        }

        async init() {
            this.buildDOM();
            this.applyAllVars();
            this.loadLyrics();
            this.updateCycleDuration();
            /* ★ 修复首次打开不显示：等待容器和歌词容器都有非零尺寸 */
            const waitForLayout = (maxRetries = 45) => new Promise(resolve => {
                let retries = 0;
                const check = () => {
                    if (this.destroyed || this._previewsSuspended) {
                        resolve();
                        return;
                    }
                    const r = this.container.getBoundingClientRect();
                    const lc = this.lyricsContainerEl;
                    const lcR = lc ? lc.getBoundingClientRect() : { width: 0, height: 0 };
                    if ((r.width > 50 && r.height > 50 && lcR.width > 10 && lcR.height > 10) || retries >= maxRetries) {
                        resolve();
                        return;
                    }
                    retries++;
                    requestAnimationFrame(check);
                };
                requestAnimationFrame(check);
            });
            await waitForLayout();
            /* ★ 等布局期间设置页可能已经关闭（并 release 过）：此时绝不能再 setMode
               ——它会清掉挂起标志，把预览循环在关闭之后重新拉起来。 */
            if (this.destroyed || this._previewsSuspended) return;
            this.setMode(this.currentMode || 'cover');
            this.start();

            if (typeof ResizeObserver !== 'undefined' && this.container) {
                this._resizeObserver = new ResizeObserver((entries) => {
                    for (const entry of entries) {
                        if (entry.contentRect.width > 50 && entry.contentRect.height > 50) {
                            if (this.currentMode === 'flyin') {
                                this.flyinAutoScaleFont();
                            } else if (this.currentMode === 'wordcloud' && (!this.wcLayoutDone || this.wcCanvasW === 0)) {
                                this.layoutWordCloud();
                            }
                        }
                    }
                });
                this._resizeObserver.observe(this.container);
            }

            /* ★ 多次延迟稳定布局，覆盖面板动画展开时序；不重复清空已就绪 DOM（避免飞入词重置透明度闪烁） */
            this._clearReRenderTimers();
            const reRender = () => {
                if (this.destroyed || this._previewsSuspended) return;
                if (!this.currentMode) return;
                const isCustomStage = this.currentMode === 'pv'
                    || this.currentMode === 'tempera'
                    || this.currentMode === 'tunnel'
                    || Boolean(this.visManager && this.visManager.has(this.currentMode));
                if (isCustomStage) {
                    if (this.visManager && this.visManager.has(this.currentMode)) {
                        this.visManager.handleResize();
                    }
                    this.update(this.lastTime || 0);
                } else if (!this.lineElements || this.lineElements.length === 0) {
                    this.setMode(this.currentMode);
                } else if (this.currentMode === 'flyin') {
                    this.updateFlyinTranslation(this.activeLineIndex >= 0 ? this.activeLineIndex : 0, true);
                    this.flyinAutoScaleFont();
                    this.update(this.lastTime || 0);
                } else if (this.currentMode === 'wordcloud' && (!this.wcLayoutDone || this.wcCanvasW === 0)) {
                    this.layoutWordCloud();
                    this.update(this.lastTime || 0);
                } else {
                    this.update(this.lastTime || 0);
                }
            };
            this._reRenderTimers = [
                setTimeout(reRender, 150),
                setTimeout(reRender, 300),
                setTimeout(reRender, 600)
            ];
        }

        /* ★ 加载硬编码歌词（不再从 API 获取） */
        loadLyrics() {
            const parser = (typeof parseYrc === 'function') ? parseYrc : (typeof window !== 'undefined' && typeof window.parseYrc === 'function' ? window.parseYrc : null);
            if (parser) {
                try {
                    this.lyrics = FALLBACK_SONGS.map(song => {
                        const p = parser(song.yrc);
                        if (p && p.length > 0) {
                            p[0].translation = song.translation || '';
                            p[0].romaji = song.romaji || '';
                            p[0].lang = song.lang;
                            p[0].langCode = song.langCode;
                            return p[0];
                        }
                        return null;
                    }).filter(Boolean);
                } catch (e) {
                    logWarn('previewEngine', '[PreviewEngine] 解析 YRC 异常，启用纯文本词级拆分回退:', e);
                }
            }

            // 兜底保障：若解析失败或 lyrics 为空，自动通过 target 文本生成逐字时间轴
            if (!this.lyrics || this.lyrics.length === 0) {
                let cumulativeTime = 0;
                this.lyrics = FALLBACK_SONGS.map(song => {
                    const chars = song.target.split('');
                    const dur = 5000;
                    const charDur = Math.floor(dur / Math.max(chars.length, 1));
                    const words = chars.map((ch, idx) => ({
                        text: ch,
                        start: cumulativeTime + idx * charDur,
                        end: cumulativeTime + (idx + 1) * charDur
                    }));
                    const lineObj = {
                        start: cumulativeTime,
                        duration: dur,
                        end: cumulativeTime + dur,
                        original: song.target,
                        translation: song.translation || '',
                        romaji: song.romaji || '',
                        lang: song.lang,
                        langCode: song.langCode,
                        words: words
                    };
                    cumulativeTime += dur + 500;
                    return lineObj;
                });
            }
        }

        buildDOM() {
            this.container.innerHTML = '';
            this._emotionStyleEl = null;
            this._blurStyleEl = null;
            this._swayStyleEl = null;
            const player = document.createElement('div');
            player.className = 'player-container preview-player view-cover';
            this.playerEl = player;

            const bg = document.createElement('div'); bg.className = 'blur-background preview-blur-bg visible'; bg.style.backgroundImage = `url('${COVER_URL}')`; bg.style.opacity = '1'; bg.style.zIndex = '0'; this.bgEl = bg;
            const overlay = document.createElement('div'); overlay.className = 'preview-dark-overlay'; overlay.style.cssText = 'position:absolute;inset:0;background:rgba(0,0,0,0.15);backdrop-filter:blur(8px) saturate(140%);-webkit-backdrop-filter:blur(8px) saturate(140%);z-index:0;pointer-events:none;';

            const coverArea = document.createElement('div'); coverArea.className = 'cover-area preview-cover-area';
            const cover = document.createElement('img'); cover.className = 'song-cover preview-cover'; cover.src = COVER_URL; cover.style.objectFit = 'cover'; coverArea.appendChild(cover); this.coverEl = cover;

            const lyricsContainer = document.createElement('div'); lyricsContainer.className = 'lyrics-container preview-lyrics-container';
            const scrollEl = document.createElement('div'); scrollEl.className = 'scroll-container preview-lyrics-scroll'; scrollEl.id = 'previewLyricsScroll';
            lyricsContainer.appendChild(scrollEl); this.scrollEl = scrollEl; this.lyricsContainerEl = lyricsContainer;

            const flyinArea = document.createElement('div'); flyinArea.className = 'flyin-translation-area preview-flyin-trans-area'; flyinArea.id = 'previewFlyinTransArea';
            const flyinTrans = document.createElement('div'); flyinTrans.className = 'flyin-translation-text preview-flyin-trans'; flyinTrans.id = 'previewFlyinTrans';
            const flyinRoma = document.createElement('div'); flyinRoma.className = 'flyin-romaji-text preview-flyin-roma'; flyinRoma.id = 'previewFlyinRoma';
            flyinArea.appendChild(flyinTrans); flyinArea.appendChild(flyinRoma);

            const wireframes = document.createElement('div'); wireframes.className = 'view-flyin-wireframes preview-wireframes';
            wireframes.innerHTML = buildFlyinStageHTML('preview');
            this.wireframesEl = wireframes;

            /* ★ 播放器控件栏 — 移除前后按钮，只保留播放/暂停 + 进度条 */
            const controlsBar = document.createElement('div');
            controlsBar.className = 'preview-controls-bar';
            controlsBar.innerHTML = `
                <button class="preview-ctrl-btn preview-play-btn" id="previewPlayBtn" title="播放/暂停">${PAUSE_SVG}</button>
                <div class="preview-progress-wrap">
                    <div class="preview-progress-bar" id="previewProgressBar"><div class="preview-progress-fill" id="previewProgressFill"></div><div class="preview-progress-thumb" id="previewProgressThumb"></div></div>
                </div>
                <span class="preview-time" id="previewTime">0:00 / 0:00</span>
            `;
            this.controlsBar = controlsBar;

            player.appendChild(bg); player.appendChild(overlay); player.appendChild(wireframes); player.appendChild(coverArea); player.appendChild(lyricsContainer); player.appendChild(flyinArea); player.appendChild(controlsBar);
            this.container.appendChild(player);
            this.bindControlEvents();
            this.updatePlayIcon();
            try {
                if (typeof globalThis !== 'undefined' && globalThis.Aria && typeof globalThis.Aria.__m3eEnsureWavy === 'function') {
                    globalThis.Aria.__m3eEnsureWavy();
                }
            } catch (e) { logCatch('previewEngine', e); }
        }

        bindControlEvents() {
            document.getElementById('previewPlayBtn')?.addEventListener('click', () => this.togglePlay());
            const bar = document.getElementById('previewProgressBar');
            if (bar) {
                /* ★ 点击进度条跳转（暂停时也能立即跳转） */
                const seekFromEvent = (e) => {
                    const rect = bar.getBoundingClientRect();
                    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                    this.seekTo(pct * this.cycleDuration);
                };
                bar.addEventListener('click', seekFromEvent);
                /* ★ 拖拽进度条 */
                let isDragging = false;
                bar.addEventListener('mousedown', (e) => { isDragging = true; seekFromEvent(e); });
                document.addEventListener('mousemove', (e) => { if (isDragging) seekFromEvent(e); });
                document.addEventListener('mouseup', () => { isDragging = false; });
            }
        }

        /* ★ 修复：播放时显示暂停图标，暂停时显示播放图标；切换时避免残留 rAF 双跑 */
        togglePlay() {
            this.isPlaying = !this.isPlaying;
            if (this.rafId) {
                cancelAnimationFrame(this.rafId);
                this.rafId = null;
            }
            this.updatePlayIcon();
            if (this.isPlaying) {
                this.startTime = performance.now() - (this.lastTime || 0);
                this.loop();
            }
        }

        /* ★ 更新播放按钮图标并同步波形进度条播放态类名 */
        updatePlayIcon() {
            const btn = document.getElementById('previewPlayBtn');
            if (btn) btn.innerHTML = this.isPlaying ? PAUSE_SVG : PLAY_SVG;
            if (this.playerEl && this.playerEl.classList) {
                this.playerEl.classList.toggle('is-preview-playing', Boolean(this.isPlaying && !this._previewsSuspended));
            }
        }

        /* ★ 修复：seekTo 不修改播放状态，只更新时间和显示 */
        seekTo(t) {
            this.lastTime = t;
            this.startTime = performance.now() - t;
            this.update(t);
            this.updateControls(t);
        }

        updateCycleDuration() {
            if (this.lyrics.length > 0) {
                const last = this.lyrics[this.lyrics.length - 1];
                this.cycleDuration = last.end + 200;
            }
        }

        /* ========== 渲染（所有行逐字拆分） ========== */
        render() {
            if (!this.scrollEl) return;
            if (!this.lyrics || this.lyrics.length === 0) {
                this.loadLyrics();
            }
            if (!this.lyrics || this.lyrics.length === 0) return;

            // 确保当前模式下的容器与滚动层可见性
            const isVisualizerMode = this.currentMode === 'pv' || this.currentMode === 'tunnel' || (this.visManager && this.visManager.has(this.currentMode));
            if (this.scrollEl) {
                this.scrollEl.style.display = isVisualizerMode ? 'none' : '';
            }
            if (this.lyricsContainerEl) {
                this.lyricsContainerEl.style.display = (this.currentMode === 'pv' || this.currentMode === 'tunnel') ? 'none' : '';
            }

            this.activeLineIndex = -1; /* 强制重置当前行索引，确保后续 update 能正确为新 DOM 节点挂载 .active 类 */
            this.scrollEl.innerHTML = ''; this.lineElements = []; this.wordElementsByLine = []; this.wordHighlightElementsByLine = [];
            if (this.currentMode === 'wordcloud') { this.scrollEl.style.width = ''; this.scrollEl.style.height = ''; }

            const RTL_RE = /[\u0590-\u05ff\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb1d-\ufbff\ufb50-\ufdff\ufe70-\ufeff]/u;
            const CJK_RE = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff\u3040-\u309f\u30a0-\u30ff]/u;
            const isFlyin = this.currentMode === 'flyin';
            const isWordcloud = this.currentMode === 'wordcloud';
            /* ★ 飞入模式微动画：仅旋转角度，无字符偏移（与主播放器一致） */
            const microPatterns = [{ y: '0px', r: '1.5deg', s: '1' }, { y: '0px', r: '-1deg', s: '1' }, { y: '0px', r: '2deg', s: '1' }];
            const vars = this.modeVars[this.currentMode] || this.modeVars.cover;
            const align = vars.align || 'left';
            const transformOrigin = align === 'left' ? 'left center'
                                  : align === 'right' ? 'right center'
                                  : 'center center';
            const showTrans = vars.showTranslation !== false;
            const showRoma = vars.showRomaji !== false;

            /* 预设多语言情感词及其高亮色彩映射表，便于直观调试 */
            const EMOTION_SAMPLE_MAP = {
                'golden': '#ffd700',
                'blonde': '#ff5c7c',
                'fallin': '#ff9100',
                'sittin': '#ff5c7c',
                '気': '#00e5ff',
                'だるさ': '#00e5ff',
                'だるさが': '#00e5ff',
                'グルグル': '#00e5ff',
                '廻って': '#00e676',
                '기댈': '#ff5c7c',
                '하나뿐': '#ffd700',
                '내가': '#00e676',
                '线': '#00e5ff',
                '温柔': '#e040fb',
                '拉着': '#ff9100',
                '我': '#ff5c7c',
                'vida': '#00e676',
                'dançando': '#ff9100',
                'воспрянет': '#ffd700',
                'людской': '#ff5c7c'
            };

            for (let i = 0; i < this.lyrics.length; i++) {
                const line = this.lyrics[i];
                const lineEl = document.createElement('div');
                lineEl.className = 'line preview-line'; lineEl.style.textAlign = align;
                lineEl.dataset.index = i; lineEl.dataset.start = line.start;
                lineEl.style.pointerEvents = 'none'; lineEl.style.cursor = 'default';
                lineEl.style.overflow = 'visible';

                const originalEl = document.createElement('div');
                originalEl.className = 'lrc-original preview-lrc-original';
                originalEl.style.textAlign = align;
                originalEl.style.transformOrigin = transformOrigin;
                originalEl.style.overflow = 'visible';

                if (line.words && line.words.length > 0) {
                    const wordsContainer = document.createElement('div');
                    wordsContainer.className = 'words-container preview-words-container'; wordsContainer.style.textAlign = align;
                    wordsContainer.style.overflow = 'visible';
                    let lineHasRTL = false; let gci = 0;
                    /* ★ 2026-10-02：词间空格判定统一前置——此前 flyin 被排除在补空格
                       逻辑外（旧假设「逐字符已内嵌空格」），但 YRC 词内空格归属不稳定，
                       拉丁词直接粘连。现在按「前词尾 + 本词头都无空白」判定补一格，
                       四个 DOM 模式（含 flyin）统一生效。 */
                    let prevTrailingWs = '';
                    for (let j = 0; j < line.words.length; j++) {
                        const word = line.words[j];
                        const lowerWord = (word.text || '').toLowerCase();
                        let isEmotionWord = false;
                        let emotionColor = null;
                        for (const [kw, col] of Object.entries(EMOTION_SAMPLE_MAP)) {
                            if (lowerWord.includes(kw.toLowerCase())) {
                                isEmotionWord = true;
                                emotionColor = col;
                                break;
                            }
                        }

                        const isLatin = !CJK_RE.test(word.text) && /^[\p{L}\p{M}\p{N}\s\p{P}\p{S}]+$/u.test(word.text) && /[\p{L}]/u.test(word.text);
                        const isRTL = RTL_RE.test(word.text); if (isRTL) lineHasRTL = true;
                        /* ★ 词首/词尾空白剥离为独立占位 span（与主播放器一致）：
                           flex 下纯空白字符元素会折叠成 0 宽，导致飞入英文词间距丢失 */
                        const leadingWs = (word.text.match(/^[\s\u00a0]+/) || [''])[0];
                        const trailingWs = (word.text.match(/[\s\u00a0]+$/) || [''])[0];
                        const coreText = word.text.slice(leadingWs.length, word.text.length - trailingWs.length);
                        const isWsOnly = coreText.length === 0;
                        const cc = Math.max(1, coreText.length);
                        if (isLatin && j > 0 && !leadingWs && !prevTrailingWs) {
                            const sp = document.createElement('span');
                            sp.style.cssText = 'display:inline;position:relative;white-space:pre;';
                            sp.textContent = ' ';
                            wordsContainer.appendChild(sp);
                        }
                        prevTrailingWs = trailingWs;
                        const dur = word.end - word.start;

                        if (isRTL && !isFlyin) {
                            const we = document.createElement('span'); we.className = 'word preview-word' + (isEmotionWord ? ' word-emotion' : '');
                            we.style.cssText = 'position:relative;display:inline-block;direction:rtl;white-space:nowrap;overflow:visible;';
                            if (isEmotionWord && emotionColor) we.style.setProperty('--emotion-color', emotionColor);
                            const hl = document.createElement('span'); hl.className = 'word-highlight rtl-highlight preview-word-highlight'; hl.style.cssText = 'left:auto;right:0;direction:rtl;'; hl.textContent = word.text;
                            const te = document.createElement('span'); te.style.cssText = 'position:relative;z-index:0;direction:rtl;'; te.textContent = word.text;
                            we.appendChild(hl); we.appendChild(te); we.dataset.start = word.start; we.dataset.end = word.end;
                            wordsContainer.appendChild(we);
                            if (!this.wordElementsByLine[i]) this.wordElementsByLine[i] = [];
                            if (!this.wordHighlightElementsByLine[i]) this.wordHighlightElementsByLine[i] = [];
                            this.wordElementsByLine[i].push(we); this.wordHighlightElementsByLine[i].push(hl);
                        } else {
                            /* ★ 预览飞入模式必须逐字符飞入（与主播放器一致）；
                               词云模式保留英文整词上采样。 */
                            const wholeMode = isWordcloud && isLatin && !isRTL;
                            const core = wholeMode ? coreText : '';
                            if (wholeMode && core.length > 0 && core.length <= 10) {
                                const we = document.createElement('span'); we.className = 'word preview-word' + (isEmotionWord ? ' word-emotion' : '');
                                if (isLatin) we.classList.add('word-latin');
                                we.style.cssText = 'position:relative;display:inline-block;white-space:nowrap;overflow:visible;';
                                if (isEmotionWord && emotionColor) we.style.setProperty('--emotion-color', emotionColor);
                                const hl = document.createElement('span'); hl.className = 'word-highlight preview-word-highlight';
                                if (isLatin) hl.classList.add('word-highlight-latin');
                                hl.textContent = core;
                                const te = document.createElement('span'); te.style.cssText = 'position:relative;z-index:0;'; te.textContent = core;
                                we.appendChild(hl); we.appendChild(te); we.dataset.start = word.start; we.dataset.end = word.end;
                                /* ★ 修复预览英文词粘连（Sittin'in thecar）：leadingWs 补在词前、trailingWs 补在词后 */
                                if (leadingWs) {
                                    const spL = document.createElement('span');
                                    spL.style.cssText = 'display:inline;position:relative;white-space:pre;';
                                    spL.textContent = ' ';
                                    wordsContainer.appendChild(spL);
                                }
                                wordsContainer.appendChild(we);
                                if (trailingWs) {
                                    const spR = document.createElement('span');
                                    spR.style.cssText = 'display:inline;position:relative;white-space:pre;';
                                    spR.textContent = ' ';
                                    wordsContainer.appendChild(spR);
                                }
                                if (!this.wordElementsByLine[i]) this.wordElementsByLine[i] = [];
                                if (!this.wordHighlightElementsByLine[i]) this.wordHighlightElementsByLine[i] = [];
                                this.wordElementsByLine[i].push(we); this.wordHighlightElementsByLine[i].push(hl);
                                continue;
                            }
                            const cd = dur / cc; const uww = !(isRTL && isFlyin);
                            const ww = uww ? document.createElement('span') : null;
                            if (ww) { ww.style.cssText = 'display:inline-block;white-space:nowrap;position:relative;overflow:visible;'; if (isRTL) ww.style.direction = 'rtl'; }
                            /* 纯空白词：整段空白以占位 span 输出，不产生字符元素 */
                            if (isWsOnly) {
                                const ge = document.createElement('span'); ge.style.whiteSpace = 'pre'; ge.style.display = 'inline-block'; ge.textContent = word.text;
                                if (ww) ww.appendChild(ge); else wordsContainer.appendChild(ge);
                                if (ww) wordsContainer.appendChild(ww);
                                continue;
                            }
                            /* 前导空白占位（追加进 ww 起点，保持词间距） */
                            if (leadingWs) {
                                const ge = document.createElement('span'); ge.style.whiteSpace = 'pre'; ge.style.display = 'inline-block'; ge.textContent = leadingWs;
                                if (ww) ww.appendChild(ge); else wordsContainer.appendChild(ge);
                            }
                            for (let c = 0; c < cc; c++) {
                                const cs = Math.round(word.start + c * cd), ce = Math.round(word.start + (c + 1) * cd);
                                const we = document.createElement('span'); we.className = 'word preview-word' + (isEmotionWord ? ' word-emotion' : '');
                                if (isLatin) we.classList.add('word-latin');
                                if (isRTL) we.classList.add('word-rtl-char');
                                we.style.cssText = 'position:relative;display:inline-block;overflow:visible;';
                                if (isEmotionWord && emotionColor) we.style.setProperty('--emotion-color', emotionColor);
                                if (isFlyin) { const mc = microPatterns[gci % 3]; we.style.setProperty('--micro-y', mc.y); we.style.setProperty('--micro-r', mc.r); we.style.setProperty('--micro-s', mc.s); gci++; }
                                const hl = document.createElement('span'); hl.className = 'word-highlight preview-word-highlight';
                                if (isLatin) hl.classList.add('word-highlight-latin');
                                if (isRTL) hl.classList.add('rtl-highlight');
                                hl.textContent = coreText[c];
                                const te = document.createElement('span'); te.style.cssText = 'position:relative;z-index:0;'; te.textContent = coreText[c];
                                we.appendChild(hl); we.appendChild(te); we.dataset.start = cs; we.dataset.end = ce;
                                if (ww) ww.appendChild(we); else wordsContainer.appendChild(we);
                                if (!this.wordElementsByLine[i]) this.wordElementsByLine[i] = [];
                                if (!this.wordHighlightElementsByLine[i]) this.wordHighlightElementsByLine[i] = [];
                                this.wordElementsByLine[i].push(we); this.wordHighlightElementsByLine[i].push(hl);
                            }
                            /* 尾随空白占位（追加进 ww 末尾，保持词间距） */
                            if (trailingWs) {
                                const ge = document.createElement('span'); ge.style.whiteSpace = 'pre'; ge.style.display = 'inline-block'; ge.textContent = trailingWs;
                                if (ww) ww.appendChild(ge); else wordsContainer.appendChild(ge);
                            }
                            if (ww) wordsContainer.appendChild(ww);
                        }
                    }
                    if (lineHasRTL) wordsContainer.style.direction = 'rtl';
                    originalEl.appendChild(wordsContainer);
                } else if (line.original) { originalEl.textContent = line.original; }

                /* ★ 按行语言标记：与主播放器一致，中日共享 CJK 码位时整行统一字体 */
                if (typeof window !== 'undefined' && Aria.__detectLineLang) {
                    const llText = line.words ? line.words.map(w => w.text || '').join('') : (line.original || line.text || '');
                    const ll = Aria.__detectLineLang(llText);
                    if (ll) { originalEl.dataset.lineLang = ll; } else { originalEl.removeAttribute('data-line-lang'); }
                }

                lineEl.appendChild(originalEl);

                if (showTrans && line.translation && line.translation.trim() !== '//') {
                    const te = document.createElement('div');
                    te.className = 'lrc-translation preview-lrc-translation';
                    te.style.textAlign = align;
                    te.style.transformOrigin = transformOrigin;
                    te.textContent = line.translation;
                    lineEl.appendChild(te);
                }
                if (showRoma && line.romaji && line.romaji.trim()) {
                    const re = document.createElement('div');
                    re.className = 'lrc-romaji preview-lrc-romaji';
                    re.style.textAlign = align;
                    re.style.transformOrigin = transformOrigin;
                    re.textContent = line.romaji;
                    lineEl.appendChild(re);
                }

                this.scrollEl.appendChild(lineEl); this.lineElements.push(lineEl);
            }

            if (this.currentMode === 'wordcloud') { this.scrollEl.style.transition = 'none'; setTimeout(() => this.layoutWordCloud(), 60); }
            else if (this.currentMode === 'flyin') { this.scrollEl.style.width = ''; this.scrollEl.style.height = ''; this.scrollEl.style.transition = 'none'; this.scrollEl.style.transform = 'none'; }
            else if (this.currentMode === 'pv') { this.scrollEl.style.width = ''; this.scrollEl.style.height = ''; this.scrollEl.style.transition = 'none'; this.scrollEl.style.transform = 'none'; }
            else { this.scrollEl.style.width = ''; this.scrollEl.style.height = ''; this.scrollEl.style.transition = 'none'; this.scrollEl.style.transform = 'translateY(0px)'; }

            this._resetWaveNodes();
            this.activeLineIndex = -1; this.updateLineBlur();
            this.applyModeVars();
        }

        _isWaveScrollMode() {
            return this.currentMode === 'cover' || this.currentMode === 'lyrics';
        }

        _readWaveParams() {
            const v = (this.modeVars && this.modeVars[this.currentMode]) || {};
            const clamp = (x, lo, hi, fb) => { const n = Number(x); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fb; };
            const ch = (this.lyricsContainerEl && this.lyricsContainerEl.clientHeight) || 300;
            const gapScale = Math.max(0.55, Math.min(1.0, ch / 460));
            const rawGap = clamp(v.lyricLineGap, 0, 36, 12);
            const padBase = rawGap * gapScale;
            const padActive = (rawGap + 4) * gapScale;
            const staggerMs = clamp(v.lyricStaggerMs, 0, 120, 48);
            const staggerDown = staggerMs * 0.001;
            const staggerDownMax = staggerDown === 0 ? 0 : Math.max(0.18, staggerDown * 7.5);
            const staggerUp = staggerDown * 0.875;
            const staggerUpMax = staggerUp === 0 ? 0 : Math.max(0.15, staggerUp * 7.14);
            const omegaActive = clamp(v.lyricSpringSpeed, 4, 16, 9.2);
            const omegaMin = Math.max(3.2, omegaActive - 2.2);
            const focusPos = clamp(v.lyricFocusPos, 15, 60, 28);
            return {
                modeKey: this.currentMode,
                rawGap,
                padBase,
                padActive,
                padDecay: 0.72,
                staggerDown,
                staggerDownMax,
                staggerUp,
                staggerUpMax,
                omegaActive,
                omegaStep: 0.32,
                omegaMin,
                focusPos,
                focusRatio: focusPos * 0.01,
            };
        }

        _stepSpringAxis(pos, target, vel, omega, dt) {
            const d = pos - target;
            const exp = Math.exp(-omega * dt);
            const tmp = (vel + omega * d) * dt;
            return [target + (d + tmp) * exp, (vel - omega * tmp) * exp];
        }

        _resetWaveNodes() {
            const els = this.lineElements || [];
            if (!this._isWaveScrollMode() || !els.length) {
                this._waveNodes = [];
                for (const el of els) {
                    if (!el) continue;
                    el.style.position = '';
                    el.style.left = '';
                    el.style.top = '';
                    el.style.width = '';
                    el.style.transform = '';
                }
                return;
            }
            for (const el of els) {
                el.style.position = 'absolute';
                el.style.left = '0';
                el.style.top = '0';
                el.style.width = '100%';
            }
            const heights = els.map(el => el.clientHeight || 38);
            this._waveNodes = els.map((el, i) => ({
                el, y: 0, vy: 0, targetY: 0, h: heights[i],
                delaySec: 0, omega: 9.2, scale: 0.98, lastY: -9999, lastScale: -1,
            }));
            this._waveDirty = true;
            this._waveSwitchAt = 0;
            this._waveModeKey = '';
            this._wavePadBase = -1;
            this._waveFocusPos = -1;
        }

        _updateWaveTargets() {
            const nodes = this._waveNodes;
            const n = nodes.length;
            if (!n || !this._isWaveScrollMode()) return;
            const ch = (this.lyricsContainerEl && this.lyricsContainerEl.clientHeight) || 0;
            if (ch <= 0) return;
            const wp = this._readWaveParams();
            this._waveDirty = false;
            this._waveModeKey = wp.modeKey;
            this._wavePadBase = wp.rawGap;
            this._waveFocusPos = wp.focusPos;
            const ctr = Math.max(0, Math.min(n - 1, this.activeLineIndex < 0 ? 0 : this.activeLineIndex));
            for (let i = 0; i < n; i++) {
                const h = nodes[i].el.clientHeight;
                if (h > 0) nodes[i].h = h;
            }
            const minTopPad = Math.min(36, ch * 0.08);
            const center = Math.max(ch * wp.focusRatio, (nodes[ctr].h || 0) * 0.5 + minTopPad);
            nodes[ctr].targetY = center;
            let prevY = center;
            for (let i = ctr - 1; i >= 0; i--) {
                const d = ctr - i;
                const pad = wp.padBase + (wp.padActive - wp.padBase) * Math.exp(-d * wp.padDecay);
                nodes[i].targetY = prevY - ((nodes[i].h + nodes[i + 1].h) * 0.5 + pad);
                prevY = nodes[i].targetY;
            }
            let nxtY = center;
            for (let i = ctr + 1; i < n; i++) {
                const d = i - ctr;
                const pad = wp.padBase + (wp.padActive - wp.padBase) * Math.exp(-d * wp.padDecay);
                nodes[i].targetY = nxtY + ((nodes[i].h + nodes[i - 1].h) * 0.5 + pad);
                nxtY = nodes[i].targetY;
            }
        }

        _setWaveActive(index, prevIndex, snap) {
            if (!this._isWaveScrollMode()) return;
            if (!this._waveNodes.length && this.lineElements.length) this._resetWaveNodes();
            if (!this._waveNodes.length) return;
            const wp = this._readWaveParams();
            this._updateWaveTargets();
            if (snap || prevIndex < 0 || prevIndex === index) {
                this._waveSwitchAt = 0;
                for (let i = 0; i < this._waveNodes.length; i++) {
                    const nd = this._waveNodes[i];
                    nd.y = nd.targetY;
                    nd.vy = 0;
                    nd.delaySec = 0;
                    nd.omega = wp.omegaActive;
                    const d = Math.abs(i - index);
                    nd.scale = (i === index) ? 1.0 : Math.max(0.97, 1 - d * 0.01);
                }
                this._flushWaveNodes(true);
            } else {
                const forward = index > prevIndex;
                this._waveSwitchAt = performance.now();
                for (let i = 0; i < this._waveNodes.length; i++) {
                    const nd = this._waveNodes[i];
                    const d = i - index;
                    if (forward) {
                        nd.delaySec = d <= 0 ? 0 : Math.min(d * wp.staggerDown, wp.staggerDownMax);
                        nd.omega = d <= 0 ? wp.omegaActive : Math.max(wp.omegaMin, wp.omegaActive - d * wp.omegaStep);
                    } else {
                        const ad = -d;
                        nd.delaySec = d >= 0 ? 0 : Math.min(ad * wp.staggerUp, wp.staggerUpMax);
                        nd.omega = d >= 0 ? wp.omegaActive : Math.max(wp.omegaMin, wp.omegaActive - ad * wp.omegaStep);
                    }
                }
                this._ensureWaveSettleLoop();
            }
        }

        _flushWaveNodes(force) {
            const ctr = this.activeLineIndex < 0 ? 0 : this.activeLineIndex;
            for (let i = 0; i < this._waveNodes.length; i++) {
                const nd = this._waveNodes[i];
                const targetScale = (i === ctr) ? 1.0 : Math.max(0.97, 1 - Math.abs(i - ctr) * 0.01);
                if (force) nd.scale = targetScale;
                if (force || Math.abs(nd.y - nd.lastY) > 0.08 || Math.abs(nd.scale - nd.lastScale) > 0.002) {
                    nd.lastY = nd.y;
                    nd.lastScale = nd.scale;
                    nd.el.style.transform = `translate3d(0, ${(nd.y - nd.h * 0.5).toFixed(2)}px, 0) scale(${nd.scale.toFixed(3)})`;
                }
            }
        }

        _stepWave(now) {
            if (!this._isWaveScrollMode() || !this._waveNodes.length) return true;
            if (this.scrollEl) {
                this.scrollEl.style.transition = 'none';
                this.scrollEl.style.transform = 'translateY(0px)';
            }
            const wp = this._readWaveParams();
            if (this._waveDirty || wp.modeKey !== this._waveModeKey || wp.rawGap !== this._wavePadBase || wp.focusPos !== this._waveFocusPos) {
                this._updateWaveTargets();
            }
            const dt = this._waveLastFrame ? Math.min(Math.max((now - this._waveLastFrame) * 0.001, 0.001), 0.05) : 0.016;
            this._waveLastFrame = now;
            const elapsed = this._waveSwitchAt ? Math.max(0, (now - this._waveSwitchAt) * 0.001) : 99;
            const ctr = this.activeLineIndex < 0 ? 0 : this.activeLineIndex;
            const scaleLerp = 1 - Math.exp(-10.5 * dt);
            let maxE = 0;
            let waiting = false;
            for (let i = 0; i < this._waveNodes.length; i++) {
                const nd = this._waveNodes[i];
                if (nd.delaySec > 0 && elapsed < nd.delaySec) {
                    waiting = true;
                    maxE = Math.max(maxE, Math.abs(nd.targetY - nd.y));
                    continue;
                }
                const [ny, nvy] = this._stepSpringAxis(nd.y, nd.targetY, nd.vy, nd.omega || wp.omegaActive, dt);
                nd.y = ny;
                nd.vy = nvy;
                const ts = (i === ctr) ? 1.0 : Math.max(0.97, 1 - Math.abs(i - ctr) * 0.01);
                nd.scale += (ts - nd.scale) * scaleLerp;
                maxE = Math.max(maxE, Math.abs(nd.targetY - ny), Math.abs(nvy) * 0.06, Math.abs(ts - nd.scale) * 20);
            }
            this._flushWaveNodes(false);
            return !waiting && maxE < 0.14;
        }

        _ensureWaveSettleLoop() {
            if (this.isPlaying || this._waveSettleRaf || this.destroyed || this._previewsSuspended) return;
            const tick = (now) => {
                if (this.destroyed || this._previewsSuspended || this.isPlaying) {
                    this._waveSettleRaf = null;
                    return;
                }
                const done = this._stepWave(now);
                if (!done) this._waveSettleRaf = requestAnimationFrame(tick);
                else this._waveSettleRaf = null;
            };
            this._waveSettleRaf = requestAnimationFrame(tick);
        }

        updateLineBlur() {
            const a = this.activeLineIndex;
            for (let i = 0; i < this.lineElements.length; i++) {
                const el = this.lineElements[i];
                const d = Math.abs(i - a);
                el.classList.remove('blur-d0','blur-d1','blur-d2','blur-d3','blur-d4','blur-d5','blur-d6','blur-d7','blur-d8','blur-past');
                if (a < 0) { el.classList.add('blur-d4'); continue; }
                el.classList.add('blur-d' + Math.min(d, 8));
                if (i < a) el.classList.add('blur-past');
            }
        }

        layoutWordCloud() {
            const c = this.lyricsContainerEl;
            if (!c) return;
            const vw = c.clientWidth, vh = c.clientHeight;
            if (vw === 0 || vh === 0) return;
            this.wcCanvasW = Math.max(vw * 4, 2000);
            this.wcCanvasH = Math.max(vh * 4, 2000);
            this.scrollEl.style.width = this.wcCanvasW + 'px';
            this.scrollEl.style.height = this.wcCanvasH + 'px';
            /* ★ 缓存视口尺寸供相机每帧使用，避免每帧读取 clientWidth 触发同步布局 */
            this._wcViewW = vw; this._wcViewH = vh;
            const v = this.modeVars.wordcloud;
            /* ★ 按预览容器宽度等比缩放字号基准与间距，杜绝大字号在小预览框左右硬裁切 */
            const wcScale = Math.max(0.38, Math.min(0.76, vw / 1120));
            this._wcBasePx = 16 * wcScale;
            const pad = Math.max(12, Math.round((parseFloat(v.wcDensity) || 24) * Math.max(0.55, wcScale)));
            const fmin = parseFloat(v.wcFontMin);
            const fmax = parseFloat(v.wcFontMax);
            const minRem = (isNaN(fmin) ? 1.2 : fmin);
            const maxRem = Math.min(3.4, (isNaN(fmax) ? 4.5 : fmax));
            const n = this.lineElements.length;
            for (let i = 0; i < n; i++) {
                const el = this.lineElements[i];
                const line = this.lyrics[i];
                const text = String(line.original || line.text || line.words?.map(w => w.text).join('') || '');
                const hero = isCloudHeadline(i, n, text);
                const fr = hero ? maxRem : minRem + (maxRem - minRem) * .33;
                el.style.fontSize = (fr * this._wcBasePx).toFixed(2) + 'px';
                el.dataset.wcTier = hero ? 'hero' : 'mid';
                el.style.setProperty('--wc-measure', (hero ? 32 : 16) * this._wcBasePx + 'px');
                el.style.left = '0px';
                el.style.top = '0px';
            }
            /* 阶段2：一次性读取全部行尺寸（首个读取触发唯一一次重排，其余命中布局缓存；
               此前逐行"写字号→读尺寸"交替执行会导致 N 次强制同步布局，滑块拖动卡顿的根因） */
            const dims = new Array(n);
            for (let i = 0; i < n; i++) {
                const el = this.lineElements[i];
                dims[i] = { w: el.offsetWidth, h: el.offsetHeight, key: this.lyrics[i]?.original || this.lyrics[i]?.text, hero: el.dataset.wcTier === 'hero' };
            }
            const cloud = arrangeWordCloud(dims, pad, this._wcBasePx);
            this._wcField = { width: cloud.width, height: cloud.height };
            this.wcCanvasW = Math.max(this.wcCanvasW, cloud.width + vw);
            this.wcCanvasH = Math.max(this.wcCanvasH, cloud.height + vh);
            this.scrollEl.style.width = this.wcCanvasW + 'px';
            this.scrollEl.style.height = this.wcCanvasH + 'px';
            cloud.points.forEach(({cx, cy, scale}, i) => {
                const el = this.lineElements[i];
                el.style.setProperty('--wc-print-scale', String(scale));
                el.style.left = ((this.wcCanvasW - cloud.width - dims[i].w) / 2 + cx) + 'px';
                el.style.top = ((this.wcCanvasH - dims[i].h) / 2 + cy) + 'px';
            });
            this.wcLayoutDone = true;
            this._wcLayoutVer++; this._wcCamCache = null;
            this._wcTween = null; this._wcFocusEl = null; this._wcFocusSeq = 0;
            this._wcBumpedIdx = null;   /* 布局已重建，旧焦点行引用失效 */
            this.wcCurrentX = vw / 2 - this.wcCanvasW / 2;
            this.wcCurrentY = vh * 0.43 - this.wcCanvasH / 2;
            this.wcCurrentScale = 1;
            this._wcLastTransform = '';   /* 重布局后强制下一帧重写 transform */
            this.scrollEl.style.transform = `translate(${this.wcCurrentX}px,${this.wcCurrentY}px) scale(1)`;
        }

        updateWordcloudCamera() {
            if (this.activeLineIndex < 0) return;
            const c = this.lyricsContainerEl;
            if (!c || !this.scrollEl) return;
            /* ★ 使用布局时缓存的视口尺寸，避免每帧读取 clientWidth/Height */
            const vw = this._wcViewW || c.clientWidth || this.playerEl.clientWidth || 400;
            const vh = this._wcViewH || c.clientHeight || this.playerEl.clientHeight || 300;
            if (!this.wcLayoutDone) {
                this.layoutWordCloud();
            }
            const aw = this.wordElementsByLine[this.activeLineIndex] || [];
            let fe = null;
            for (let j = aw.length - 1; j >= 0; j--) {
                if (aw[j] && aw[j].classList.contains('active')) {
                    fe = aw[j];
                    break;
                }
            }
            if (!fe) fe = this.lineElements[this.activeLineIndex];
            if (!fe) return;

            const v = this.modeVars.wordcloud || {};
            /* ★ 阻尼系数 → 补间时长：与主播放器同一换算（等效指数平滑时间常数），
               滑块 0.01~0.15 映射约 1.66s ~ 0.10s，使"相机阻尼系数"真正可调 */
            const tweenDur = this.wcLerpToDuration(v.wcLerpFactor);

            /* ★ 缩放/坐标缓存：仅在焦点元素或布局版本变化时重算。
               getBoundingClientRect 会强制同步布局，若每帧调用会严重拖慢动画，故命中缓存时跳过 */
            const ale = this.lineElements[this.activeLineIndex];
            if (this._wcBumpedIdx !== this.activeLineIndex) {
                this._wcBumpedIdx = this.activeLineIndex;
                for (let i = 0; i < this.lineElements.length; i++) {
                    const el = this.lineElements[i];
                    const dist = Math.abs(i - this.activeLineIndex);
                    if (dist === 1) el.setAttribute('data-wc-depth', '1');
                    else if (dist <= 3 && dist > 1) el.setAttribute('data-wc-depth', '2');
                    else el.removeAttribute('data-wc-depth');
                }
                this._wcCamCache = null;
            }
            if (!this._wcCamCache || this._wcCamCache.el !== fe || this._wcCamCache.ver !== this._wcLayoutVer) {
                const factor = Number(ale.style.getPropertyValue('--wc-print-scale')) || 1;
                const size = parseFloat(ale.style.fontSize) * factor;
                const box = { w: ale.offsetWidth * factor, h: ale.offsetHeight * factor };
                const ts = cloudLens(vw, vh, box, size);
                const s0 = this.wcCurrentScale || 1;
                const wr = fe.getBoundingClientRect();
                const lr = ale.getBoundingClientRect();
                const cr = this.scrollEl.getBoundingClientRect();
                const wordCx = (wr.left + wr.width / 2 - cr.left) / s0;
                const lineCx = (lr.left + lr.width / 2 - cr.left) / s0;
                const lineCy = (lr.top + lr.height / 2 - cr.top) / s0;
                const wx = frameCloudAxis(lineCx + (wordCx - lineCx) * .36,
                    this.wcCanvasW / 2, this._wcField.width, vw / ts, lineCx, box.w, false);
                const wy = frameCloudAxis(lineCy, this.wcCanvasH / 2, this._wcField.height, vh / ts, lineCy, box.h, true);
                this._wcCamCache = { el: fe, ver: this._wcLayoutVer, wx, wy, ts };
            }
            const { wx, wy, ts } = this._wcCamCache;
            const targetX = vw / 2 - wx * ts;
            /* 视觉重心上移至 43%，为底部毛玻璃译文胶囊留出呼吸空间 */
            const targetY = vh * 0.43 - wy * ts;
            if (this._wcFocusSeq === undefined) this._wcFocusSeq = 0;
            if (this._wcFocusEl !== fe) { this._wcFocusEl = fe; this._wcFocusSeq++; }
            const sig = `${this._wcLayoutVer}:${this._wcFocusSeq}:${ts.toFixed(3)}`;
            if (this._wcTween && this._wcTween.sig !== sig) {
                this._wcTween = {
                    sig, t0: performance.now(), dur: tweenDur,
                    start: { x: this.wcCurrentX, y: this.wcCurrentY, s: this.wcCurrentScale },
                    target: { x: targetX, y: targetY, s: ts }
                };
            } else if (!this._wcTween) {
                const settled = Math.abs(this.wcCurrentX - targetX) < 0.5 &&
                                Math.abs(this.wcCurrentY - targetY) < 0.5 &&
                                Math.abs(this.wcCurrentScale - ts) < 0.002;
                if (!settled) {
                    this._wcTween = {
                        sig, t0: performance.now(), dur: tweenDur,
                        start: { x: this.wcCurrentX, y: this.wcCurrentY, s: this.wcCurrentScale },
                        target: { x: targetX, y: targetY, s: ts }
                    };
                }
            }
            if (this._wcTween) {
                const tt = (performance.now() - this._wcTween.t0) / (this._wcTween.dur * 1000);
                const k = tt >= 1 ? 1 : (1 - Math.pow(1 - tt, 4));   /* easeOutQuart，与主播放器一致 */
                this.wcCurrentX = this._wcTween.start.x + (this._wcTween.target.x - this._wcTween.start.x) * k;
                this.wcCurrentY = this._wcTween.start.y + (this._wcTween.target.y - this._wcTween.start.y) * k;
                this.wcCurrentScale = this._wcTween.start.s + (this._wcTween.target.s - this._wcTween.start.s) * k;
                if (tt >= 1) this._wcTween = null;
            }
            /* ★ 静止时跳过重复写入：值不变的 transform 赋值仍触发样式失效检查，
               预览与主播放器同时运行时省一次是一次 */
            const camTransform = `translate(${this.wcCurrentX.toFixed(2)}px,${this.wcCurrentY.toFixed(2)}px) scale(${this.wcCurrentScale.toFixed(4)})`;
            if (camTransform !== this._wcLastTransform) {
                this._wcLastTransform = camTransform;
                this.scrollEl.style.transform = `translate(${this.wcCurrentX}px,${this.wcCurrentY}px) scale(${this.wcCurrentScale})`;
            }
        }

        /* ★ 相机阻尼系数 wcLerpFactor → 缓动补间时长（秒）。
           等效指数平滑时间常数：τ = 帧长 / -ln(1-λ)，默认 0.04 ≈ 0.41s；
           与主播放器 app.js 的 wcLerpToDuration 保持一致（两处需同步修改） */
        wcLerpToDuration(lerp) {
            let f = parseFloat(lerp);
            if (!isFinite(f) || f <= 0) f = 0.04;
            f = Math.min(0.5, Math.max(0.005, f));
            return Math.min(2.5, Math.max(0.08, 0.0166667 / -Math.log(1 - f)));
        }

        /* ★ 阻尼变化时调整进行中的补间时长：保持进度比例，仅改变剩余流速 */
        wcApplyLerpToTween(durSec) {
            const tw = this._wcTween;
            if (!tw || !isFinite(durSec) || tw.dur === durSec) return;
            const now = performance.now();
            const prog = Math.min(1, Math.max(0, (now - tw.t0) / (tw.dur * 1000)));
            tw.dur = durSec;
            tw.t0 = now - prog * durSec * 1000;
        }
        getWcTargetFontRem() {
            /* ★ 与主播放器一致：按窗口宽度决定目标字号（rem），保证预览框缩放与外部实际一致 */
            const w = (typeof window !== 'undefined' && window.innerWidth) || 800;
            if (w < 500) return 3.0;
            if (w < 800) return 3.5;
            if (w < 1200) return 4.0;
            if (w < 1600) return 5.0;
            return 6.0;
        }

        /* ★ 修复：飞入/词云翻译区尊重 showTranslation / showRomaji 设置并支持即时渲染 */
        updateFlyinTranslation(li, immediate = false) {
            const fa = document.getElementById('previewFlyinTransArea');
            if (!fa) return;
            const ft = document.getElementById('previewFlyinTrans'), fr = document.getElementById('previewFlyinRoma');
            const line = this.lyrics[li] || this.lyrics[0];
            if (!line) return;
            const vars = this.modeVars[this.currentMode] || this.modeVars.flyin;
            const showTrans = vars.showTranslation !== false;
            const showRoma = vars.showRomaji !== false;

            const applyContent = () => {
                if (ft) ft.textContent = (showTrans && line.translation && line.translation.trim() !== '//') ? line.translation : '';
                if (fr) fr.textContent = (showRoma && line.romaji && line.romaji.trim()) ? line.romaji : '';
                fa.style.display = (showTrans || showRoma) ? '' : 'none';
                fa.style.opacity = '1';
            };

            if (immediate) {
                applyContent();
            } else {
                fa.style.opacity = '0';
                setTimeout(applyContent, 200);
            }
        }
        flyinAutoScaleFont() {
            const c = this.lyricsContainerEl;
            if (!c) return;
            const fa = document.getElementById('previewFlyinTransArea');
            const al = this.playerEl.querySelector('.preview-line.active')
                || (this.activeLineIndex >= 0 && this.lineElements ? this.lineElements[this.activeLineIndex] : null);
            if (!al) return;
            const le = al.querySelector('.lrc-original, .preview-lrc-original');
            if (!le) return;
            if (c.clientWidth < 50 || c.clientHeight < 60) {
                le.style.maxHeight = '';
                this._flyinNeedsScale = true;
                return;
            }
            const composed = composeFlyinLineDOM(al, this.activeLineIndex >= 0 ? this.activeLineIndex : 0);
            const rowCount = composed ? composed.rowCount : 1;
            const tr = 24, br = fa ? fa.offsetHeight + 28 : 68;
            const mh = c.clientHeight - tr - br - (this.controlsBar ? this.controlsBar.offsetHeight : 44);
            const mw = Math.max(80, c.clientWidth * 0.80);
            if (mh < 40) {
                le.style.maxHeight = '';
                this._flyinNeedsScale = true;
                return;
            }
            this._flyinNeedsScale = false;
            const v = this.modeVars.flyin;
            const rowDamp = rowCount >= 4 ? 0.74 : (rowCount === 3 ? 0.84 : (rowCount === 2 ? 0.90 : 1.0));
            const baseFontPx = Math.max(30, Math.min(58, Math.round(c.clientWidth * 0.085 * rowDamp)));
            let curSize = Math.max(16, Math.round((parseFloat(v.fontSize) || 1.0) * baseFontPx));
            const flyinRows = Array.from(le.querySelectorAll('.flyin-row'));
            le.style.maxHeight = 'none';
            for (let pass = 0; pass < 3; pass++) {
                le.style.fontSize = curSize + 'px';
                const nh = le.scrollHeight;
                const nw = flyinRows.length > 0
                    ? Math.max(...flyinRows.map((r) => r.scrollWidth)) + 40
                    : le.scrollWidth;
                if (nh <= mh && nw <= mw) break;
                const s = Math.min(nh > mh ? Math.sqrt(mh / nh) * 0.93 : 1, nw > mw ? (mw / nw) * 0.93 : 1);
                const next = Math.max(16, Math.floor(curSize * s));
                if (next >= curSize) break;
                curSize = next;
            }
            le.style.fontSize = curSize + 'px';
            le.style.maxHeight = mh + 'px';
        }

        start() {
            if (this.rafId) {
                cancelAnimationFrame(this.rafId);
                this.rafId = null;
            }
            /* ★ 挂起态（设置页已关闭并 release 过）不允许自启动：任何异步续体或误调用
               都不能把预览循环从释放后的状态里拉回来。解除挂起只认 setMode()。 */
            if (this._previewsSuspended) { this.isPlaying = false; this.updatePlayIcon(); return; }
            this.startTime = performance.now() - (this.lastTime || 0);
            this.isPlaying = true;
            this.updatePlayIcon();
            this.loop();
        }

        pause() {
            this.isPlaying = false;
            if (this.rafId) {
                cancelAnimationFrame(this.rafId);
                this.rafId = null;
            }
            this.updatePlayIcon();
        }

        stop() {
            this.pause();
            if (this.pvEngine) {
                try { this.pvEngine.stop(); } catch (e) { logCatch('previewEngine', e); }
            }
            if (this.visManager) {
                try { this.visManager.stop(); } catch (e) { logCatch('previewEngine', e); }
            }
        }

        loop() {
            if (!this.isPlaying) return;
            /* 窗口最小化或切到后台时自动让出 rAF，恢复可见后由 visibilitychange 续跑 */
            if (typeof document !== 'undefined' && document.hidden) {
                this._pausedByHidden = true;
                this.rafId = null;
                if (!this._visBound) {
                    this._visBound = true;
                    document.addEventListener('visibilitychange', () => {
                        if (!document.hidden && this._pausedByHidden && this.isPlaying && !this._previewsSuspended && !this.rafId) {
                            this._pausedByHidden = false;
                            this._lastPreviewFrame = performance.now();
                            this.rafId = requestAnimationFrame(() => this.loop());
                        }
                    });
                }
                return;
            }
            this._pausedByHidden = false;
            const now = performance.now();
            const e = now - this.startTime;
            /* ★ 预览引擎限频 ~60fps：外观设置开着时预览与主播放器同时存在，预览让步给主画面，
               在高刷屏(120/144Hz)上不再抢占主播放器帧预算；不影响预览节奏 */
            if (this._lastPreviewFrame == null) this._lastPreviewFrame = now;
            if (now - this._lastPreviewFrame >= 16.6) {
                this._lastPreviewFrame = now;
                const t = e % this.cycleDuration;
                this.update(t);
                this.updateControls(t);
            }
            if (this._isWaveScrollMode()) this._stepWave(now);
            this.rafId = requestAnimationFrame(() => this.loop());
        }

        update(t) {
            if (this.lyrics.length === 0) return;
            let ni = -1, lo = 0, hi = this.lyrics.length - 1;
            while (lo <= hi) {
                const mid = (lo + hi) >> 1;
                if (this.lyrics[mid].start <= t) { ni = mid; lo = mid + 1; }
                else { hi = mid - 1; }
            }
            if (ni === -1) ni = 0;
            if (ni !== this.activeLineIndex) {
                const oi = this.activeLineIndex;
                this.activeLineIndex = ni;
                if (oi >= 0 && this.lineElements[oi]) {
                    const leavingEl = this.lineElements[oi];
                    if (this.currentMode === 'flyin') {
                        leavingEl.classList.remove('active');
                        leavingEl.classList.add('line-leaving');
                        const prevTimer = leavingEl._flyinLeaveTimer;
                        if (prevTimer) clearTimeout(prevTimer);
                        const leaveIdx = oi;
                        leavingEl._flyinLeaveTimer = setTimeout(() => {
                            leavingEl._flyinLeaveTimer = 0;
                            leavingEl.classList.remove('line-leaving');
                            if (leaveIdx !== this.activeLineIndex) {
                                const ow = this.wordElementsByLine[leaveIdx] || [], oh = this.wordHighlightElementsByLine[leaveIdx] || [];
                                for (let i = 0; i < ow.length; i++) {
                                    if (ow[i]) ow[i].classList.remove('active', 'word-done');
                                    if (oh[i]) {
                                        if (oh[i].classList.contains('rtl-highlight')) oh[i].style.clipPath = 'inset(-0.7em 0 -0.5em 100%)';
                                        else oh[i].style.setProperty('--reveal', '0%');
                                        oh[i].classList.remove('done');
                                        oh[i].dataset.lw = '';
                                    }
                                }
                            }
                        }, 460);
                    } else {
                        leavingEl.classList.remove('active', 'line-leaving');
                        const ow = this.wordElementsByLine[oi] || [], oh = this.wordHighlightElementsByLine[oi] || [];
                        for (let i = 0; i < ow.length; i++) {
                            if (ow[i]) ow[i].classList.remove('active', 'word-done');
                            /* ★ P1 性能：高亮归零改为重置裁切前沿（恒定盒，无重排） */
                            if (oh[i]) {
                                if (oh[i].classList.contains('rtl-highlight')) oh[i].style.clipPath = 'inset(-0.4em 0 -0.4em 100%)';
                                else oh[i].style.setProperty('--reveal', '0%');
                                oh[i].classList.remove('done');
                                oh[i].dataset.lw = '';
                            }
                        }
                    }
                }
                const activeLineEl = this.lineElements[this.activeLineIndex];
                if (activeLineEl && activeLineEl._flyinLeaveTimer) {
                    clearTimeout(activeLineEl._flyinLeaveTimer);
                    activeLineEl._flyinLeaveTimer = 0;
                    activeLineEl.classList.remove('line-leaving');
                }
                /* ★ 飞入模式首屏/切模式落地修复：若先加 line.active 再在 flyinAutoScaleFont() 里读
                   scrollHeight 触发强制布局、之后才加 word.active，会让已唱过的字全被锁进 0→1 的
                   CSSTransition（主线程忙碌时甚至停在 opacity:0，直到下一句切换才显字）。
                   首次进入（oi < 0）先把已到点的词与当前行无过渡地同步提交到 opacity:1，再清回 transition。 */
                const initialFlyin = this.currentMode === 'flyin' && oi < 0 && !!activeLineEl;
                const settledFlyinWords = [];
                if (initialFlyin) {
                    activeLineEl.style.transition = 'none';
                    const initWords = this.wordElementsByLine[this.activeLineIndex] || [];
                    for (let j = 0; j < initWords.length; j++) {
                        const we = initWords[j];
                        if (!we) continue;
                        const ws = parseInt(we.dataset.start);
                        if (t >= ws) {
                            we.style.transition = 'none';
                            we.classList.add('active');
                            settledFlyinWords.push(we);
                        }
                    }
                }
                if (activeLineEl) activeLineEl.classList.add('active');
                this.updateLineBlur();
                if (this.currentMode === 'flyin') {
                    this.updateFlyinTranslation(this.activeLineIndex, oi < 0);
                    this.flyinAutoScaleFont();
                    if (initialFlyin) {
                        void activeLineEl.offsetHeight;
                        activeLineEl.style.transition = '';
                        for (let j = 0; j < settledFlyinWords.length; j++) {
                            settledFlyinWords[j].style.transition = '';
                        }
                    }
                } else if (this.currentMode === 'wordcloud') {
                    this.updateFlyinTranslation(this.activeLineIndex, oi < 0);
                } else if (this._isWaveScrollMode()) {
                    const bigJump = oi < 0 || Math.abs(this.activeLineIndex - oi) > 2;
                    this._setWaveActive(this.activeLineIndex, oi, bigJump);
                } else {
                    if (this.lineElements[this.activeLineIndex]) {
                        const ae = this.lineElements[this.activeLineIndex];
                        const ch = this.lyricsContainerEl.clientHeight;
                        /* ★ 容器高度为 0 时跳过滚动定位，防止歌词被滚动到视图外 */
                        if (ch > 0) {
                            const ty = ae.offsetTop - ch / 2 + ae.clientHeight / 2;
                            this.scrollEl.style.transition = 'transform 0.5s cubic-bezier(0.25,0.46,0.45,0.94)';
                            this.scrollEl.style.transform = `translateY(-${ty}px)`;
                        }
                    }
                }
            } else if (this.currentMode === 'flyin' && this._flyinNeedsScale) {
                this.flyinAutoScaleFont();
            }
            /* 逐字高亮（仅计算当前行） */
            const aw = this.wordElementsByLine[this.activeLineIndex] || [], ah = this.wordHighlightElementsByLine[this.activeLineIndex] || [];
            for (let j = 0; j < aw.length; j++) {
                const we = aw[j], hl = ah[j];
                if (!hl) continue;
                const ws = parseInt(we.dataset.start), we_ = parseInt(we.dataset.end);
                /* ★ P1 性能：数值百分比 + 恒定盒，写 --reveal（LTR）/ clip-path（RTL），零重排 */
                let pct;
                if (t < ws) pct = 0;
                else if (t >= we_) pct = 100;
                else pct = Math.round((t - ws) / (we_ - ws) * 1000) / 10;
                if (t >= ws && !we.classList.contains('active')) we.classList.add('active');
                const ps = String(pct);
                if (hl.dataset.lw === ps) continue;
                hl.dataset.lw = ps;
                if (hl.classList.contains('rtl-highlight')) {
                    /* ★ 上下 -0.4em 外扩（2026-09-20 裁剪彻底修复，见 base.css .word-highlight） */
                    hl.style.clipPath = `inset(-0.4em 0 -0.4em ${100 - pct}%)`;
                } else {
                    /* 唱完推至 500%，确保 0.9em 羽化前沿彻底出界不留暗带 */
                    hl.style.setProperty('--reveal', (pct >= 100 ? 500 : pct) + '%');
                }
                if (pct >= 100) {
                    hl.classList.add('done');
                    we.classList.add('word-done');
                } else {
                    hl.classList.remove('done');
                    we.classList.remove('word-done');
                }
            }
            
            /* 词云模式相机推进 */
            if (this.currentMode === 'wordcloud') {
                this.updateWordcloudCamera();
            }
            /* PV 模式海报推进 */
            if (this.currentMode === 'pv') {
                if (this.pvEngine) this.pvEngine.update(t / 1000);
                if (this.sonnetPreviewEngine) this.sonnetPreviewEngine.update(t / 1000);
            }
            /* 凝彩模式推进 */
            if (this.currentMode === 'tempera' && this.temperaPreview) {
                this.temperaPreview.setTime(t / 1000);
            }
            /* 流光隧道模式推进 */
            if (this.currentMode === 'tunnel' && this.tunnelEngine) {
                this.tunnelEngine.update(t / 1000);
            }
            /* 全景视觉渲染器推进 (浮空/活字/霓虹，见 VisualizerManager 注册表) */
            if (this.visManager && this.visManager.has(this.currentMode)) {
                this.visManager.update(t / 1000);
            }
        }

        updateControls(t) {
            this.lastTime = t;
            const fill = document.getElementById('previewProgressFill');
            const thumb = document.getElementById('previewProgressThumb');
            const timeEl = document.getElementById('previewTime');
            const pct = Math.min(1, t / this.cycleDuration);
            if (fill) fill.style.width = (pct * 100) + '%';
            if (thumb) thumb.style.left = (pct * 100) + '%';
            if (timeEl) { const cur = Math.floor(t / 1000); const tot = Math.floor(this.cycleDuration / 1000); timeEl.textContent = `${Math.floor(cur/60)}:${String(cur%60).padStart(2,'0')} / ${Math.floor(tot/60)}:${String(tot%60).padStart(2,'0')}`; }
        }

        /* ★ 2026-10-01 预览容器互斥收口（用户实测「预览被别的模式预览背景遮挡」）：
           pv/tempera/tunnel 三个容器同 z-index 叠在 playerEl 里，此前各分支
           只管自己显示——pv 的不透明底色、tempera 的 canvas 会盖住兄弟模式，
           且未激活引擎也不暂停（白烧 GPU + 透明 canvas 混叠）。切模式统一全藏+全暂停。 */
        _hideAllPvPreviewContainers() {
            ['pvPreviewContainer', 'temperaPreviewContainer', 'tunnelPreviewContainer'].forEach(k => {
                if (this[k]) this[k].style.display = 'none';
            });
            if (this.sonnetPreviewEngine) this.sonnetPreviewEngine.setPaused(true);
            if (this.temperaPreview) this.temperaPreview.setPaused(true);
            if (this.tunnelEngine) this.tunnelEngine.stop();
            /* ★ 2026-10-03：补齐走 VisualizerManager 的预览（诗镜 verse / 维度…）。
               它们挂在 playerEl 上、不在上面四个容器里，此前完全不受本函数管辖——
               关掉设置后仍在隐藏 overlay 后面满帧渲染。见 VisualizerManager.stop()。 */
            if (this.visManager) {
                try { this.visManager.stop(); } catch (e) { logCatch('previewEngine', e); }
            }
        }

        /**
         * ★ 2026-10-03：真正**释放**预览引擎（不只是暂停）。
         *
         * 根因（devtools 实测，非推断）：外观预览每切过一个 Pixi 模式就新建一个
         * pixi.Application，而关闭设置页此前只 display:none + setPaused(true)，
         * **从不 destroy**。后果有二，且互相独立：
         *
         *   1. WebGL 上下文常驻。实测「未开设置」1 个上下文 → 「开过并关闭」7 个，
         *      关掉后一个没少；仍挂在 DOM 上的活上下文 3 个
         *      （tempera-view-container 480×360、pv-view-container 596×817 等），
         *      连同 renderer / 纹理池一起白占显存。
         *      —— 用户报的「外观设置预览框未删除/释放占用」就是这一条。
         *   2. vendor/pixi 的**全局单例** Ticker.system 永久空转。它由
         *      `SchedulerSystem.init`（pixi.mjs:40337，每建一个 WebGLRenderer 一次）
         *      与 `EventsTicker.addTickerListener`（pixi.mjs:7206，每建一个 EventSystem
         *      一次）挂上监听并 start()；而摘除只发生在 renderer/EventSystem 的
         *      destroy() 里，且该单例 `_protected=true`（自己 destroy() 直接 return）。
         *      实测：关掉设置后 vendor/pixi 仍以 Δ432~453 帧/1.5s 跑（基线 0），
         *      与关闭时机无关。
         *
         * 实测验证：对手工 destroy 四个引擎后，DOM 里活上下文 3 → 0、
         * Ticker.system listener 4 → 0、pixi rAF 447 → 0。所以**释放引擎即可同时
         * 收回上下文与那条全局空转循环**，无需（也不该）手动去 stop 那个受保护单例。
         *
         * 重开设置时各模式分支的 `if (!this.xxxPreview)` 守卫会按需重建。
         */
        releasePreviews() {
            /* 先作废在飞的异步创建：它们 resolve 时拿到旧 gen 会自毁（见各模式分支） */
            this._previewGen = (this._previewGen || 0) + 1;
            const kill = (fn) => { try { fn(); } catch (e) { logCatch('previewEngine', e); } };
            if (this.sonnetPreviewEngine) { kill(() => this.sonnetPreviewEngine.destroy()); this.sonnetPreviewEngine = null; }
            if (this.temperaPreview) { kill(() => this.temperaPreview.destroy()); this.temperaPreview = null; }
            if (this.tunnelEngine) { kill(() => this.tunnelEngine.stop()); this.tunnelEngine = null; }
            /* 走 VisualizerManager 的预览（verse/dimension/letterpress/neon）：destroy()
               会销毁 activeInstance 并把 currentMode 置空，之后 switchMode 可重建。 */
            if (this.visManager) kill(() => this.visManager.destroy());
            /* 清掉创建中标志，否则重开设置时守卫会以为"正在建"而永不重建 */
            this._pvCreating = false; this._temperaCreating = false;
            /* 容器里残留的 canvas 一并摘掉（destroy 已释放 GL 资源，这里只收 DOM） */
            ['pvPreviewContainer', 'temperaPreviewContainer', 'tunnelPreviewContainer']
                .forEach(k => { if (this[k]) this[k].innerHTML = ''; });
        }

        /**
         * 预览根容器（#lyricPreviewContainer）的显隐。
         *
         * ★ 2026-10-03 二修（用户实测：「开了设置页预览框之后…歌词滚动还是卡，
         *   而且左边部分无法点击，就是预览框容器没有彻底删掉」）。上一层只做了
         *   `releasePreviews()`（销毁引擎 + 释放 WebGL 上下文），**不够**：
         *
         *   1. 命中测试：浮层是靠 `opacity:0 / visibility:hidden` 收起的，而
         *      `opacity:0` **不拦点击**；只要子树里有人写了 `visibility:visible`
         *      就会整块"复活"成一块看不见的玻璃板。预览里恰好有：
         *      `setMode()` 会给 `.preview-lyrics-container` 写 inline
         *      `visibility:visible`（visualizerLike 取反时）。实测关掉设置后
         *      `document.elementsFromPoint(360,270)` 顶层就是
         *      `#previewLyricsScroll` —— 用户点的就是它。
         *   2. 渲染：trace（3s 窗口）实测基线 `Paint` 3 次、关掉设置后 132~612 次
         *      （≈每帧一次全屏 paint）、`DrawRenderPass` 2000→2437、
         *      `Graphics.Pipeline` 494→999ms。诱因是 `.preview-blur-bg`
         *      （`filter:blur(60px)` + 无限 sway 动画）：opacity:0 的祖先并不阻止
         *      它继续光栅化。把根容器 `display:none` 后 Paint 归零。
         *
         * ★ 判据取**浮层自身是否可见**（唯一真值），不取调用方意图：键盘快捷键
         *   也能在设置关着的时候调 `switchAppearanceMode → setMode`，那时同样
         *   不能把预览露出来。
         */
        _syncPreviewRootVisibility() {
            const root = this.container;
            if (!root) return;
            const ov = root.closest ? root.closest('#ariaStudioOverlay, .settings-overlay') : null;
            const shown = !ov || ov.classList.contains('visible');
            this._previewRootHidden = !shown;
            const want = shown ? '' : 'none';
            if (root.style.display !== want) root.style.display = want;
        }

        /**
         * 暂停整台预览（设置页关闭 / 离开外观 Tab 时调用）。
         * 三条退出路径（关闭按钮、ESC、点遮罩）与 Tab 切换、OOBE 跳转统一走这里，
         * 不再各自手写「isPlaying=false」——漏掉 _hideAllPvPreviewContainers 的那几条，
         * 正是「关掉设置后画面还在后台渲染、主播放器逐字歌词变卡」的根因。
         * 重开设置时 setMode() 会清掉 _previewsSuspended 并恢复各引擎。
         */
        suspendPreviews() {
            this._previewsSuspended = true;
            this.isPlaying = false;
            this._clearReRenderTimers();
            this._clearFlyinTimers();
            if (this.rafId) { cancelAnimationFrame(this.rafId); this.rafId = null; }
            if (this._waveSettleRaf) { cancelAnimationFrame(this._waveSettleRaf); this._waveSettleRaf = null; }
            try { this.updatePlayIcon(); } catch (e) { logCatch('previewEngine', e); }
            this._hideAllPvPreviewContainers();
            /* ★ 2026-10-03：藏起来还不够——必须把这批引擎连 WebGL 上下文一起释放，
               否则它们连同 pixi 的全局 Ticker.system 会一直挂在这个隐藏的 overlay
               后面（详见 releasePreviews 的实测数据）。 */
            this.releasePreviews();
            /* ★ 2026-10-03 二修：最后把整个预览子树 display:none。
               只释放引擎还不够——残留的 DOM（模糊背景 / 歌词滚动层）仍在
               每帧被光栅化、并且吞掉主界面左侧的点击。详见 _syncPreviewRootVisibility。 */
            this._syncPreviewRootVisibility();
        }

        setMode(mode) {
            this.currentMode = mode;
            this._clearFlyinTimers();
            /* ★ 进入模式 = 解除挂起（suspendPreviews 的反向操作）：设置页重开 /
               切回外观 Tab 都走 setMode，若不清零，异步建好的预览会被误判为
               「已挂起」而永远保持暂停。 */
            this._previewsSuspended = false;
            /* 先把预览容器放回布局再往下走：隐藏态下量出来的都是 0，
               歌词滚动/相机那些 waitForLayout 之后的测量会拿到错的值。
               （浮层没打开时它还是会保持 none，见 _syncPreviewRootVisibility。） */
            this._syncPreviewRootVisibility();
            this._wcLastTransform = '';   /* 切模式后 scrollEl 的 transform 可能被其他模式改写，强制相机重写 */
            this.playerEl.classList.remove('view-cover', 'view-lyrics', 'view-flyin', 'view-wordcloud', 'view-pv', 'view-tempera', 'view-tunnel', 'view-dimension', 'view-letterpress', 'view-neon', 'view-jizura', 'view-prism', 'view-astrolabe', 'view-vitrail', 'view-focalcut', 'view-sumi', 'view-automaton', 'view-hakoniwa', 'view-voxelium', 'view-weave', 'view-echomap', 'view-mist', 'view-shadowplay', 'view-linebreak');

            const ca = this.playerEl.querySelector('.preview-cover-area');
            if (ca) ca.style.display = (mode === 'cover') ? '' : 'none';

            if (this.visManager && this.visManager.has(mode)) {
                this.playerEl.classList.add(`view-${mode}`);
                if (this.scrollEl) this.scrollEl.style.display = 'none';
                if (this.wireframesEl) this.wireframesEl.style.display = 'none';
                this._hideAllPvPreviewContainers();
                if (this.pvEngine) this.pvEngine.stop();

                const alreadyMounted = this.visManager.currentMode === mode
                    && Boolean(this.visManager.activeInstance || this.visManager._loadingPromises?.has(mode));
                if (!alreadyMounted) {
                    this.visManager.switchMode(mode, this.playerEl);
                } else if (this.visManager.activeInstance) {
                    this.visManager.start();
                    this.visManager.handleResize();
                }
                this.visManager.setLyrics(this.lyrics, {
                    accent_color: (this.modeVars[mode] && this.modeVars[mode].themeColor) || '#E8BE6A'
                });
                this.visManager.applySettings(this.modeVars[mode] || {});
            } else if (mode === 'pv') {
                if (this.visManager) this.visManager.destroy();
                this._hideAllPvPreviewContainers();
                this.playerEl.classList.add('view-pv');
                if (!this.pvPreviewContainer) {
                    this.pvPreviewContainer = document.createElement('div');
                    this.pvPreviewContainer.className = 'pv-view-container';
                    this.pvPreviewContainer.style.position = 'absolute';
                    this.pvPreviewContainer.style.inset = '0';
                    this.pvPreviewContainer.style.width = '100%';
                    this.pvPreviewContainer.style.height = '100%';
                    this.pvPreviewContainer.style.zIndex = '20';
                    this.playerEl.appendChild(this.pvPreviewContainer);
                }
                this.pvPreviewContainer.style.display = 'block';
                /* ★ 预览容器远小于主播放器全屏舞台：按容器宽度计算字号密度系数，
                   使 PV 海报文字适配预览窗（pv.css 中 .pv-char 字号乘 --pv-dens） */
                const pvW = this.pvPreviewContainer.clientWidth || this.playerEl.clientWidth || 320;
                this.pvPreviewContainer.style.setProperty('--pv-dens', Math.max(0.14, Math.min(1, pvW / 900)).toFixed(3));
                if (this.scrollEl) this.scrollEl.style.display = 'none';
                if (this.wireframesEl) this.wireframesEl.style.display = 'none';
                
            /* ★ 2026-09-30 预览换 sonnet 引擎：设置页预览仍在用旧 PVEngine
               （用户实测「预览还是 PV 的」）。SonnetEngine 独立实例（与主播放器
               单例互不影响），动态 import 保 Pixi 懒加载。
               ★ 2026-10-02 双层画面根修（用户实测「预览框底部两层 verse，一层播放
               一层静止」）：旧守卫查 this.pvEngine——它从未被赋值（引擎赋的是
               sonnetPreviewEngine，且在 init() 完成后才赋）→ init 窗口期内每次
               setMode('pv') 都新建一个引擎叠加；旧引擎不再被喂时间 → 恒静止层。
               改为同步占位 _pvCreating + 立即赋 sonnetPreviewEngine。 */
            if (!this.sonnetPreviewEngine && !this._pvCreating) {
                this._pvCreating = true;
                const gen = this._previewGen;   /* ★ 关闭设置会 release 并作废本次创建 */
                if (!this.lyrics || !this.lyrics.length) this.loadLyrics();
                this._sonnetModulePromise = this._sonnetModulePromise
                    || import('./visualizers/sonnet/SonnetEngine.js');
                this._sonnetModulePromise.then(({ SonnetEngine, deriveCoverBackground }) => {
                    if (this.destroyed || this.sonnetPreviewEngine || gen !== this._previewGen) {
                        this._pvCreating = false;
                        return;
                    }
                    const eng = new SonnetEngine(this.pvPreviewContainer);
                    this.sonnetPreviewEngine = eng;   /* ★ 同步占位：init 窗口期防并发重建 */
                    /* ★ 2026-10-01 预览背景对齐全屏（用户实测「预览框的背景不一样」）：
                       this.coverPalette 从未被赋值 → deriveCoverBackground 永远拿 null
                       落到 #09090b 近黑。改读全局 window.coverPalette（100-cover-background
                       每首歌写入），accent 同步取封面色。 */
                    const palette = (typeof window !== 'undefined' && window.coverPalette) || null;
                    eng.theme = {
                        name: 'Aria',
                        backgroundColor: deriveCoverBackground(palette),
                        primaryColor: '#f4f4f5',
                        secondaryColor: (palette && palette.secondary) || '#71717a',
                        accentColor: (palette && palette.accent) || '#E8BE6A',
                        fontStyle: 'sans', fontFamily: null, fontFamilyStack: null, fontWeight: null,
                        wordColors: [],
                    };
                    /* 预览容器底色 = 封面主色混黑（与全屏封面色层同源）：sonnet canvas
                       是透明底（backgroundAlpha 0），全屏观感来自容器后面的封面色层，
                       预览窗没有那层 → 底色直接刷在容器上补齐 */
                    if (this.pvPreviewContainer) {
                        this.pvPreviewContainer.style.background = deriveCoverBackground(palette);
                    }
                    eng.lyricsFontScale = (this.modeVars.pv && this.modeVars.pv.fontSize) || 1.2;
                    eng.init().then(() => {
                        this._pvCreating = false;
                        /* ★ 建好之前设置页已被关掉并 release 过：直接销毁，别把
                           WebGL 上下文和 pixi 全局 ticker 又挂回来。 */
                        if (this.destroyed || gen !== this._previewGen) {
                            try { eng.destroy(); } catch (e) { logCatch('previewEngine', e); }
                            return;
                        }
                        /* ★ 建好之前设置页可能已经被关掉：此时必须直接置暂停，
                           否则新引擎会在隐藏 overlay 后面满帧空转。 */
                        if (this._previewsSuspended) {
                            try { eng.setPaused(true); } catch (e) { logCatch('previewEngine', e); }
                            return;
                        }
                        eng.setLyrics(this.lyrics || []);
                        eng.applySettings(this.modeVars.pv || {});
                        eng.update((this.lastTime || 0) / 1000);
                    }).catch(e => { this._pvCreating = false; logCatch('previewEngine', e); });
                }).catch(e => { this._pvCreating = false; logCatch('previewEngine', e); });
            }
            if (this.sonnetPreviewEngine) {
                this.sonnetPreviewEngine.setPaused(false);
                this.sonnetPreviewEngine.update((this.lastTime || 0) / 1000);
                /* ★ 2026-10-02：applySettings 从死掉的 pvEngine 引用改挂 sonnet 预览实例 */
                this.sonnetPreviewEngine.applySettings(this.modeVars.pv || {});
            }
        } else if (mode === 'tempera') {
            /* ★ 2026-09-30：凝彩预览——TemperaPixiRuntime 独立实例（自适应预览窗尺寸） */
            if (this.visManager) this.visManager.destroy();
            this._hideAllPvPreviewContainers();
            this.playerEl.classList.add('view-tempera');
            if (!this.temperaPreviewContainer) {
                this.temperaPreviewContainer = document.createElement('div');
                this.temperaPreviewContainer.className = 'tempera-view-container';
                this.temperaPreviewContainer.style.position = 'absolute';
                this.temperaPreviewContainer.style.inset = '0';
                this.temperaPreviewContainer.style.width = '100%';
                this.temperaPreviewContainer.style.height = '100%';
                this.temperaPreviewContainer.style.zIndex = '20';
                this.playerEl.appendChild(this.temperaPreviewContainer);
            }
            this.temperaPreviewContainer.style.display = 'block';
            if (this.scrollEl) this.scrollEl.style.display = 'none';
            if (this.wireframesEl) this.wireframesEl.style.display = 'none';
            if (!this.temperaPreview && !this._temperaCreating) {
                if (!this.lyrics || !this.lyrics.length) this.loadLyrics();
                this._temperaCreating = true;
                const gen = this._previewGen;   /* ★ 关闭设置会 release 并作废本次创建 */
                import('./visualizers/tempera/temperaMode.js').then(m => {
                    /* FALLBACK_SONGS 是 loadLyrics 局部变量，此处拿不到——credits 元数据可省 */
                    return m.createDetachedTemperaRuntime(this.temperaPreviewContainer, this.lyrics || [], {});
                }).then(handle => {
                    if (this.destroyed || gen !== this._previewGen) { handle.destroy(); return; }
                    this.temperaPreview = handle;
                    const tm = (this.modeVars && this.modeVars.tempera && this.modeVars.tempera.fontFamily) || 'default';
                    const liveIntf = (typeof globalThis !== 'undefined' && globalThis.appSettings && globalThis.appSettings.interface)
                        || (this.appSettings && this.appSettings.interface)
                        || {};
                    const gf = liveIntf.fontFamily || 'default';
                    this._temperaFontStack = resolveFontFamily(tm, gf);
                    /* ★ 创建是异步的：期间设置页可能已关闭 → 直接暂停，别在后台空转 */
                    if (this._previewsSuspended) { handle.setPaused(true); return; }
                    handle.setTime((this.lastTime || 0) / 1000);
                }).catch(e => { this._temperaCreating = false; logCatch('previewEngine', e); });
            }
            if (this.temperaPreview) this.temperaPreview.setPaused(false);
        } else if (mode === 'tunnel') {
            if (this.visManager) this.visManager.destroy();
            this._hideAllPvPreviewContainers();
            this.playerEl.classList.add('view-tunnel');
                if (!this.tunnelPreviewContainer) {
                    this.tunnelPreviewContainer = document.createElement('div');
                    this.tunnelPreviewContainer.className = 'tunnel-view-container';
                    this.tunnelPreviewContainer.style.position = 'absolute';
                    this.tunnelPreviewContainer.style.inset = '0';
                    this.tunnelPreviewContainer.style.width = '100%';
                    this.tunnelPreviewContainer.style.height = '100%';
                    this.tunnelPreviewContainer.style.zIndex = '20';
                    this.playerEl.appendChild(this.tunnelPreviewContainer);
                }
                this.tunnelPreviewContainer.style.display = 'block';
                /* ★ 预览容器字号密度系数（pv-tunnel.css 中 .tunnel-char 字号乘 --tunnel-dens） */
                const tlW = this.tunnelPreviewContainer.clientWidth || this.playerEl.clientWidth || 320;
                this.tunnelPreviewContainer.style.setProperty('--tunnel-dens', Math.max(0.2, Math.min(1, tlW / 900)).toFixed(3));
                if (this.scrollEl) this.scrollEl.style.display = 'none';
                if (this.wireframesEl) this.wireframesEl.style.display = 'none';

                if (!this.tunnelEngine) {
                    if (!this.lyrics || !this.lyrics.length) this.loadLyrics();
                    const EngineClass = (typeof TunnelEngine !== 'undefined') ? TunnelEngine : (typeof window !== 'undefined' ? window.TunnelEngine : null);
                    if (EngineClass) {
                        this.tunnelEngine = new EngineClass(this.tunnelPreviewContainer);
                        this.tunnelEngine.init(this.tunnelPreviewContainer);
                        this.tunnelEngine.setLyrics(this.lyrics, {
                            accent_color: (this.modeVars.tunnel && this.modeVars.tunnel.themeColor) || '#E8BE6A',
                            emotion_words: ['golden', 'Bad', '温柔', 'vida', 'darkness']
                        });
                    }
                }
                if (this.tunnelEngine) {
                    this.tunnelEngine.start();
                    this.tunnelEngine.applySettings(this.modeVars.tunnel || {});
                    this.tunnelEngine.update((this.lastTime || 0) / 1000);
                }
        } else {
            if (this.visManager) this.visManager.destroy();
            /* ★ 2026-10-02 修复（用户实测「预览框从 tempera/scroll 切到 default/lyrics/
               wordcloud/flyin 会把后者的预览窗口遮盖」）：else 分支此前只藏 pv/tunnel，
               tempera/scroll 容器原样留在 z=20 压住 DOM 预览。统一走互斥收口。 */
            this._hideAllPvPreviewContainers();
            if (this.pvEngine) {
                this.pvEngine.stop();
            }
                if (mode === 'lyrics') this.playerEl.classList.add('view-lyrics');
                else if (mode === 'flyin') this.playerEl.classList.add('view-lyrics', 'view-flyin');
                else if (mode === 'wordcloud') this.playerEl.classList.add('view-lyrics', 'view-wordcloud');
                else this.playerEl.classList.add('view-cover');

                if (this.scrollEl) this.scrollEl.style.display = '';
                if (this.wireframesEl) this.wireframesEl.style.display = (mode === 'flyin') ? '' : 'none';
            }

            /* ★ 严格互斥控制悬浮翻译区的显示（仅 flyin 和 wordcloud 模式显示底栏悬浮翻译） */
            const flyinTransArea = this.playerEl.querySelector('#previewFlyinTransArea');
            if (flyinTransArea) {
                if (mode === 'flyin' || mode === 'wordcloud') {
                    flyinTransArea.style.display = '';
                } else {
                    flyinTransArea.style.display = 'none';
                    flyinTransArea.style.opacity = '0';
                }
            }

            /* ★ 2026-10-01 透层修复（用户实测「新模式底下有一层默认模式的预览界面」）：
               pv/tempera/scroll/tunnel 及全景视觉模式的 Pixi canvas 是透明或局部底色，
               预览播放器自己的模糊封面背景 + 歌词 DOM 会从底下透出来。此前只有
               pv/tunnel 藏了歌词容器、背景从未藏——统一在此收口，回默认类模式恢复。 */
            const visualizerLike = mode === 'pv' || mode === 'tempera' || mode === 'tunnel'
                || (this.visManager && this.visManager.has(mode));
            if (this.bgEl) this.bgEl.style.visibility = visualizerLike ? 'hidden' : 'visible';
            if (this.lyricsContainerEl) {
                this.lyricsContainerEl.style.visibility = visualizerLike ? 'hidden' : 'visible';
            }

            /* ★ 确保播放器控件栏始终处于 DOM 最顶层，防止被全屏/3D视觉舞台遮挡 */
            if (this.controlsBar && this.playerEl && this.playerEl.lastElementChild !== this.controlsBar) {
                this.playerEl.appendChild(this.controlsBar);
            }

            /* ★ 性能关键：全屏自绘视觉模式（pv/tempera/tunnel/16 视觉器）不展示 DOM 歌词，
               跳过重建数百个歌词 span；DOM 歌词模式仅在首次或切入/切离 flyin/wordcloud 时重渲 */
            const domKind = mode === 'flyin' ? 'flyin' : mode === 'wordcloud' ? 'wordcloud' : 'normal';
            const needDomRender = !visualizerLike && (
                !this.lineElements || this.lineElements.length === 0 || this._renderedDomKind !== domKind
            );
            if (needDomRender) {
                this.render();
                this._renderedDomKind = domKind;
            }
            /* ★ 先应用 CSS 变量（含 --preview-font-family/--preview-font-size），再测距/激活，避免先按默认字体算完又跳变 */
            this.applyAllVars();
            if (visualizerLike) {
                return;
            }
            if (mode === 'flyin') {
                this.scrollEl.style.transform = 'none';
                /* ★ 保持 activeLineIndex = -1 让 update(curT) 同步走通 ni !== activeLineIndex：
                   一次性完成行激活、updateLineBlur、updateFlyinTranslation(ni, true)、flyinAutoScaleFont 和首词激活 */
                const curT = this.lastTime || 0;
                this.update(curT);
                const gen = this._previewGen;
                const safeScale = () => {
                    if (this.destroyed || this._previewsSuspended || this.currentMode !== 'flyin' || gen !== this._previewGen) return;
                    this.flyinAutoScaleFont();
                };
                this._flyinTimers.push(setTimeout(safeScale, 30));
                requestAnimationFrame(() => {
                    if (this.destroyed || this._previewsSuspended || this.currentMode !== 'flyin' || gen !== this._previewGen) return;
                    if (this.activeLineIndex < 0) {
                        this.update(this.lastTime || 0);
                    }
                    const activeIdx = this.activeLineIndex >= 0 ? this.activeLineIndex : 0;
                    if (this.lineElements[activeIdx] && !this.lineElements[activeIdx].classList.contains('active')) {
                        this.lineElements.forEach((el, idx) => el.classList.toggle('active', idx === activeIdx));
                    }
                    this.updateFlyinTranslation(activeIdx, true);
                    this.flyinAutoScaleFont();
                });
                [140, 320, 650, 1200, 2500].forEach(d => {
                    this._flyinTimers.push(setTimeout(() => {
                        try { safeScale(); } catch (_e) { logCatch('previewEngine', _e); }
                    }, d));
                });
            } else {
                if (mode === 'wordcloud') {
                    this.layoutWordCloud();
                    const vw = this.lyricsContainerEl?.clientWidth || 0;
                    const vh = this.lyricsContainerEl?.clientHeight || 0;
                    if (vw === 0 || vh === 0) {
                        setTimeout(() => this.layoutWordCloud(), 100);
                        setTimeout(() => this.layoutWordCloud(), 300);
                    }
                }
                this.update(this.lastTime || 0);
            }
        }

        /* ========== CSS 变量应用 ========== */
        applyAllVars() {
            this.applyModeVars();
        }

        applyModeVars() {
            const r = this.container;
            const v = this.modeVars[this.currentMode] || this.modeVars.cover;

            /* 基础文字样式变量（封面/歌词模式 1.0x 基准调整为 36px，其余维持 24px） */
            const baseFontPx = (this.currentMode === 'cover' || this.currentMode === 'lyrics') ? 36 : 24;
            const fontScale = parseFloat(v.fontSize); 
            const fontSizePx = (isNaN(fontScale) ? 1.0 : fontScale) * baseFontPx;
            r.style.setProperty('--preview-font-size', fontSizePx + 'px');
            r.style.setProperty('--preview-highlight-color', v.highlightColor || '#ffffff');
            r.style.setProperty('--preview-highlight-inactive-color', v.highlightInactiveColor || 'rgba(255,255,255,0.6)');
            r.style.setProperty('--preview-inactive-color', v.inactiveColor || '#ffffff');
            r.style.setProperty('--preview-align', v.align || 'left');

            /* 飞入模式特定变量 */
            if (v.flyinTranslateY !== undefined) r.style.setProperty('--preview-flyin-translateY', v.flyinTranslateY + 'px');
            if (v.flyinScale !== undefined) r.style.setProperty('--preview-flyin-scale', v.flyinScale);
            if (v.flyinGlow !== undefined) r.style.setProperty('--preview-flyin-glow', v.flyinGlow + 'px');
            if (v.flyinTransSize !== undefined) r.style.setProperty('--preview-flyin-trans-size', v.flyinTransSize + 'px');
            if (v.flyinTransBottom !== undefined) r.style.setProperty('--preview-flyin-trans-bottom', v.flyinTransBottom + 'px');

            /* 词云模式特定变量 */
            if (v.wcFontMin !== undefined) r.style.setProperty('--preview-wc-font-min', v.wcFontMin + 'rem');
            if (v.wcFontMax !== undefined) r.style.setProperty('--preview-wc-font-max', v.wcFontMax + 'rem');
            if (v.wcDensity !== undefined) r.style.setProperty('--preview-wc-density', v.wcDensity + 'px');
            if (v.wcDimBlur !== undefined) r.style.setProperty('--preview-wc-dim-blur', v.wcDimBlur + 'px');
            if (v.wcDimOpacity !== undefined) r.style.setProperty('--preview-wc-dim-opacity', v.wcDimOpacity);

            /* 每个模式独立的背景/图形色/字体/情感词发光设置，全局主题色控制控件与强调色 */
            const globalThemeCol = (this.globalVars && this.globalVars.themeColor) || '#E8BE6A';
            const highlightCol = v.highlightColor || '#ffffff';
            const graphicCol = v.graphicColor || v.themeColor || globalThemeCol;
            const bgCol = v.bgColor || v.themeColor || globalThemeCol;
            const rgbStr = this.hexToRgb(globalThemeCol);

            r.style.setProperty('--preview-theme-color', globalThemeCol);
            /* P1：改写到 --aria-accent。别名 var(--theme-color) 在使用处解析，
               所以在预览根节点 r 上覆盖 --aria-accent，r 子树里所有
               var(--theme-color) / rgba(var(--theme-color-rgb), α) 会自动跟着变，
               无需再手写第二对变量（这正是别名机制的价值）。 */
            r.style.setProperty('--aria-accent', globalThemeCol);
            r.style.setProperty('--preview-theme-color-rgb', rgbStr);
            r.style.setProperty('--aria-accent-rgb', rgbStr);
            r.style.setProperty('--preview-highlight-color', highlightCol);
            r.style.setProperty('--highlight-color', highlightCol);
            r.style.setProperty('--preview-graphic-color', graphicCol);
            r.style.setProperty('--preview-graphic-color-rgb', this.hexToRgb(graphicCol));
            r.style.setProperty('--preview-bg-color', bgCol);
            r.style.setProperty('--preview-bg-color-rgb', this.hexToRgb(bgCol));

            /* ★ 传入全局字体键，使 'default'/'inherit' 能解析为全局字体（优先读 live globalThis.appSettings） */
            const liveIntf = (typeof globalThis !== 'undefined' && globalThis.appSettings && globalThis.appSettings.interface)
                || (this.appSettings && this.appSettings.interface)
                || {};
            const globalFk = liveIntf.fontFamily || 'default';
            const adv = liveIntf.advancedFonts;
            const modeFont = v.fontFamily || 'default';
            let resolvedFont;
            if (adv && adv.enabled) {
                /* 高级字体开启时，无论该模式字体是否显式设为 globalFontKey（v.fontFamily 默认
                   等于 interface.fontFamily，而非 'default' 字面量），都应优先使用各语言独立字体族
                   （MultiLangFont-<lang>），尊重按语言的 @font-face / FontFace unicode-range 规则，
                   与主播放器行为一致；模式自定义字体仅作回退 */
                const ml = (typeof window !== 'undefined' && Aria.__multilangFamilyList) || '';
                const fallback = resolveFontFamily(modeFont, globalFk);
                resolvedFont = ml ? ml + ", " + fallback : fallback;
            } else {
                resolvedFont = resolveFontFamily(modeFont, globalFk);
            }
            r.style.setProperty('--preview-font-family', resolvedFont);
            r.style.setProperty('--app-font-family', resolvedFont);
            r.style.setProperty('--vis-font-family', resolvedFont);
            r.style.setProperty('--pv-font-family', resolvedFont);
            if (this.playerEl) {
                this.playerEl.style.fontFamily = resolvedFont;
                this.playerEl.style.setProperty('--app-font-family', resolvedFont);
                this.playerEl.style.setProperty('--vis-font-family', resolvedFont);
                this.playerEl.style.setProperty('--pv-font-family', resolvedFont);
            }
            if (this.currentMode === 'pv' && this.sonnetPreviewEngine) {
                try { this.sonnetPreviewEngine.applySettings(this.modeVars.pv || {}); } catch (e) { logCatch('previewEngine', e); }
            }
            if (this.visManager && this.visManager.has(this.currentMode)) {
                try { this.visManager.applySettings(v || {}); } catch (e) { logCatch('previewEngine', e); }
            }
            if (this.currentMode === 'tempera' && this.temperaPreview && resolvedFont
                && this._temperaFontStack && this._temperaFontStack !== resolvedFont) {
                try { this.temperaPreview.destroy(); } catch (e) { logCatch('previewEngine', e); }
                this.temperaPreview = null;
                this._temperaCreating = false;
                this.setMode('tempera');
            }

            const glowVal = (v.emotionGlow !== undefined && v.emotionGlow !== null) ? parseFloat(v.emotionGlow) : 10;
            r.style.setProperty('--emotion-glow', glowVal + 'px');
            r.style.setProperty('--preview-emotion-glow', glowVal + 'px');

            if (!this._emotionStyleEl || !this.container.contains(this._emotionStyleEl)) {
                this._emotionStyleEl = document.createElement('style');
                this._emotionStyleEl.className = 'preview-emotion-style';
                this.container.appendChild(this._emotionStyleEl);
            }
            /* 柔和低亮度、高透明度发光：压暗颜色并使用柔和单层阴影，字迹笔画加黑色描边阴影确保绝对清晰 */
            const shadowText = glowVal > 0 
                ? `0 1px 3px rgba(0,0,0,0.85), 0 0 ${glowVal}px color-mix(in srgb, var(--emotion-color, ${globalThemeCol}) 40%, transparent)`
                : '0 1px 3px rgba(0,0,0,0.85) !important';
            let emotionCss = `
                .preview-player,
                .preview-player .lyrics-container,
                .preview-player .scroll-container,
                .preview-player .preview-line,
                .preview-player .preview-lrc-original,
                .preview-player .preview-lrc-translation,
                .preview-player .preview-lrc-romaji,
                .preview-player .preview-words-container {
                    overflow: visible !important;
                    contain: none !important;
                }
                .preview-player .word {
                    overflow: visible !important;
                    contain: none !important;
                }
                /* 高亮颜色支持
                   ★ 不强制整行/已激活字符的底色变为高亮色：
                     让 .preview-word-highlight 层依靠 JS 驱动的宽度百分比从左到右填充，
                     普通词与情感词保持一致"渐入"效果。若强制底色变亮会导致整字瞬间高亮 */
                .preview-player .preview-line.active .preview-word.done:not(.word-emotion) {
                    color: ${highlightCol} !important;
                }
                .preview-player .preview-word-highlight {
                    color: ${highlightCol} !important;
                }
                /* 纯文字 text-shadow 柔和微光发光：彻底避免干扰字迹阅读与方形背景框
                   ★ P2 修复：底色染色改为 done 门控——仅当逐字高亮层扫完
                     （.preview-word-highlight.done）才整字转情感色，修复首次进入时
                     "情感词整个字直接上色而非从左向右逐渐高亮"的概率性问题。
                     第一条反制规则用于压制全局 ai-emotion-word-style 中
                     ".line.active .word.word-emotion.active > span:last-child"
                     泄漏进预览 DOM（预览行同时带 line/preview-line 类）造成的抢跑染色 */
                .preview-player .word.word-emotion.active:not(:has(.preview-word-highlight.done)) > span:last-child {
                    color: inherit !important;
                    text-shadow: none !important;
                }
                .preview-player .word.word-emotion.active:has(.preview-word-highlight.done) > span:last-child {
                    color: var(--emotion-color, ${globalThemeCol}) !important;
                    text-shadow: ${shadowText};
                }
                .preview-player .word.word-emotion.active .preview-word-highlight {
                    color: var(--emotion-color, ${globalThemeCol}) !important;
                    text-shadow: none !important;
                    contain: none !important;
                }
                .preview-player .word.word-emotion {
                    overflow: visible !important;
                }
                .preview-player .word.word-emotion .preview-word-highlight {
                    contain: none !important;
                }
                .preview-player,
                .preview-player * {
                    font-family: var(--preview-font-family, var(--app-multilang-fonts, var(--app-font-family))) !important;
                }
            `;
            /* ★ 按行语言规则：多语言高级字体开启时，把该行语言的字体族提到最前
             * （解决中日共享 CJK 码位导致的"假名一种字体、汉字另一种字体"混排） */
            const famMap = (typeof window !== 'undefined' && Aria.__multilangFamMap) || null;
            if (famMap) {
                for (const lc in famMap) {
                    emotionCss += `
                .preview-player [data-line-lang="${lc}"],
                .preview-player [data-line-lang="${lc}"] * {
                    font-family: '${famMap[lc]}', ${resolvedFont} !important;
                }`;
                }
            }
            this._emotionStyleEl.textContent = emotionCss;

            /* 模糊度与亮度 */
            const blurVal = v.bgBlur != null ? v.bgBlur : 60;
            const brightVal = v.bgBrightness != null ? v.bgBrightness : 0.35;
            r.style.setProperty('--preview-bg-blur', blurVal + 'px');
            r.style.setProperty('--preview-bg-brightness', brightVal);
            if (this.bgEl) {
                this.bgEl.style.filter = `blur(${blurVal}px) brightness(${brightVal})`;
            }

            /* 摇摆动画 */
            if (v.swayEnabled !== false && this.bgEl) {
                const amp = v.swayAmp || 12;
                const dur = v.swayDuration || 16;
                if (!this._swayStyleEl || !this.container.contains(this._swayStyleEl)) {
                    this._swayStyleEl = document.createElement('style');
                    this.container.appendChild(this._swayStyleEl);
                }
                this._swayStyleEl.textContent = `@keyframes previewBgSway { 0%,100% { transform: rotate(-${amp}deg) scale(1.1); } 50% { transform: rotate(${amp}deg) scale(1.1); } }`;
                this.bgEl.style.animation = `previewBgSway ${dur}s ease-in-out infinite`;
            } else if (this.bgEl) {
                this.bgEl.style.animation = 'none';
            }

            /* 动态强化全部行、原文、翻译、罗马音节点的对齐与缩放轴，解决左右溢出 */
            const align = v.align || 'left';
            const transformOrigin = align === 'left' ? 'left center'
                                  : align === 'right' ? 'right center'
                                  : 'center center';
            if (this.lineElements && this.lineElements.length > 0) {
                this.lineElements.forEach(lineEl => {
                    lineEl.style.textAlign = align;
                    const orig = lineEl.querySelector('.preview-lrc-original');
                    if (orig) { orig.style.textAlign = align; orig.style.transformOrigin = transformOrigin; }
                    const wc = lineEl.querySelector('.preview-words-container');
                    if (wc) { wc.style.textAlign = align; }
                    const tr = lineEl.querySelector('.preview-lrc-translation');
                    if (tr) { tr.style.textAlign = align; tr.style.transformOrigin = transformOrigin; }
                    const rm = lineEl.querySelector('.preview-lrc-romaji');
                    if (rm) { rm.style.textAlign = align; rm.style.transformOrigin = transformOrigin; }
                });
            }

            this.applyBlurCSS();
        }

        /* ★ 动态模糊CSS — 单调递增景深阶梯，已唱行仅比对称距离退后一档且绝不倒挂 */
        applyBlurCSS() {
            const v = this.modeVars[this.currentMode] || this.modeVars.cover;
            const lvl = Math.max(0, Math.min(8, Number.isFinite(Number(v.blurLevel)) ? parseInt(v.blurLevel, 10) : 5));
            const blurSteps = [0, 1.4, 2.6, 3.8, 4.8, 5.6, 6.2, 6.6, 7.0];
            const opacitySteps = [1, 0.52, 0.40, 0.30, 0.22, 0.17, 0.14, 0.12, 0.10];
            const pastBlurSteps = [0, 2.6, 3.8, 4.8, 5.6];
            const pastOpacitySteps = [1, 0.40, 0.30, 0.22, 0.17];
            let css = '';
            for (let d = 0; d <= 8; d++) {
                const effD = d >= 5 ? Math.min(lvl, 5) : Math.min(d, lvl);
                const bl = blurSteps[Math.max(0, Math.min(effD, 8))];
                const op = (d <= lvl) ? opacitySteps[d] : opacitySteps[Math.min(lvl, 8)];
                const fDecl = bl > 0 ? `blur(${bl}px)` : 'none';
                css += d === 0
                    ? `.preview-line.blur-d0 { opacity: ${op}; filter: none; }\n`
                    : `.preview-line.blur-d${d}:not(:hover) { opacity: ${op}; filter: ${fDecl}; }\n`;
            }
            for (let d = 1; d <= 4; d++) {
                const eff = Math.min(d, lvl);
                const bl = lvl === 0 ? 'none' : `blur(${pastBlurSteps[eff]}px)`;
                const op = lvl === 0 ? 0.55 : pastOpacitySteps[eff];
                css += `.preview-player:is(.view-cover, .view-lyrics) .preview-line.blur-past:not(:hover).blur-d${d} { opacity: ${op}; filter: ${bl}; }\n`;
            }
            /* 活动行始终无模糊 */
            css += `.preview-line.active { opacity: 1 !important; filter: none !important; }\n`;
            if (!this._blurStyleEl || !this.container.contains(this._blurStyleEl)) {
                this._blurStyleEl = document.createElement('style');
                this._blurStyleEl.className = 'preview-blur-style';
                this.container.appendChild(this._blurStyleEl);
            }
            this._blurStyleEl.textContent = css;
        }

        setModeVar(name, value) {
            const v = this.modeVars[this.currentMode]; if (!v) return;
            v[name] = value;
            /* ★ 零开销快速通道：词云纯视觉参数不需要任何 DOM/样式重应用 —
               wcLerpFactor 由相机每帧实时读取 modeVars；
               wcDimBlur/wcDimOpacity 仅是两个 CSS 变量。
               旧版走 applyModeVars（每次重设 25+ 个 CSS 变量 → 整个预览子树样式失效），
               拖动滑块时每帧执行一次是"调节阻尼就卡顿"的主因 */
            if (this.currentMode === 'wordcloud' && (name === 'wcLerpFactor' || name === 'wcDimBlur' || name === 'wcDimOpacity')) {
                if (name === 'wcDimBlur') this.container.style.setProperty('--preview-wc-dim-blur', value + 'px');
                if (name === 'wcDimOpacity') this.container.style.setProperty('--preview-wc-dim-opacity', value);
                if (name === 'wcLerpFactor') this.wcApplyLerpToTween(this.wcLerpToDuration(value));
                if (this.onSettingChange) this.onSettingChange(name, value, this.currentMode);
                return;
            }
            /* 默认/歌词模式滚动物理 4 滑块：实时重排预览弹簧并触发轻量保存 */
            if (this._isWaveScrollMode() && (name === 'lyricLineGap' || name === 'lyricStaggerMs' || name === 'lyricSpringSpeed' || name === 'lyricFocusPos')) {
                this._waveDirty = true;
                this._updateWaveTargets();
                if (!this.isPlaying) this._ensureWaveSettleLoop();
                if (this.onSettingChange) this.onSettingChange(name, value, this.currentMode);
                return;
            }
            /* ★ 性能优化：仅更新值显示和 CSS 变量，不做重渲染（高频滑块） */
            const highFreqKeys = ['blurLevel', 'lyricLineGap', 'lyricStaggerMs', 'lyricSpringSpeed', 'lyricFocusPos', 'bgBlur', 'bgBrightness', 'swayAmp', 'swayDuration', 'emotionGlow', 'flyinGlow', 'flyinTranslateY', 'flyinScale', 'flyinTransSize', 'flyinTransBottom', 'wcDensity', 'wcDimBlur', 'wcDimOpacity', 'fontSize', 'wcFontMin', 'wcFontMax'];
            if (highFreqKeys.includes(name)) {
                /* ★ 词云字体/密度滑块：拖动时仅更新值 + 防抖重布局，跳过每次 applyModeVars
                   重建 emotion 样式与大量 CSS 变量导致的卡顿（200ms 后一次性重排并同步样式） */
                if ((name === 'wcFontMin' || name === 'wcFontMax' || name === 'wcDensity') && this.currentMode === 'wordcloud') {
                    if (this._wcLayoutTimer) clearTimeout(this._wcLayoutTimer);
                    this._wcLayoutTimer = setTimeout(() => {
                        this._wcLayoutTimer = null;
                        this.layoutWordCloud();
                        this.applyModeVars();
                    }, 200);
                    if (this.onSettingChange) this.onSettingChange(name, value, this.currentMode);
                    return;
                }
                this.applyModeVars();
                if (this.visManager && this.visManager.has(this.currentMode)) {
                    this.visManager.applySettings(this.modeVars[this.currentMode] || {});
                }
                if (name === 'blurLevel') this.applyBlurCSS();
                if ((name === 'fontSize') && this.currentMode === 'flyin') this.flyinAutoScaleFont();
                if (this.onSettingChange) this.onSettingChange(name, value, this.currentMode);
                return;
            }
            this.applyModeVars();
            /* ★ PV 模式：实时将设置应用到 PVEngine */
            if (this.currentMode === 'pv' && this.pvEngine) {
                this.pvEngine.applySettings(this.modeVars.pv || {});
                if (name === 'themeColor' || name === 'graphicColor' || name === 'highlightColor') {
                    this.pvEngine.setLyrics(this.lyrics, {
                        accent_color: (this.modeVars.pv && this.modeVars.pv.themeColor) || '#E8BE6A',
                        emotion_words: ['golden', 'Bad', '温柔', 'vida', 'darkness']
                    });
                }
            }
            /* ★ 2026-09-30：sonnet 预览实例同步应用设置变更 */
            if (this.currentMode === 'pv' && this.sonnetPreviewEngine) {
                this.sonnetPreviewEngine.applySettings(this.modeVars.pv || {});
                /* ★ 2026-10-01：切歌换封面时预览跟随封面色（对齐全屏 applySonnetCoverPalette 路径） */
                if (typeof window !== 'undefined' && window.coverPalette) {
                    try { this.sonnetPreviewEngine.applyCoverPalette(window.coverPalette); } catch (e) { logCatch('previewEngine', e); }
                }
            }
            if (this.visManager && this.visManager.has(this.currentMode)) {
                /* ★ 2026-10-02（用户实测「dimension 预览切高亮/背景色不对应、刷新慢，
                   实际播放是对的」）：此分支此前只重喂 setLyrics，从不 applySettings——
                   主播放器经 syncPreviewToMain 正确刷新，预览却停在旧配色直到切模式。
                   任何设置变更都即时 applySettings。 */
                this.visManager.applySettings(this.modeVars[this.currentMode] || {});
                if (name === 'themeColor' || name === 'highlightColor' || name === 'bgColor') {
                    /* ★ accent 通道对齐主播放器语义：highlightColor（高亮颜色）优先，
                       bgColor（背景颜色）不再串进文字高亮——此前 bgColor 在前，
                       切背景色会连带改高亮、切高亮也喂的是背景色（用户实测串扰）。 */
                    const v = this.modeVars[this.currentMode] || {};
                    this.visManager.setLyrics(this.lyrics, {
                        accent_color: v.highlightColor || v.themeColor || '#E8BE6A',
                    });
                }
            }
            /* ★ 需要重新渲染 DOM 的设置变更 */
            const rerenderKeys = ['align', 'fontFamily', 'showTranslation', 'showRomaji'];
            if (rerenderKeys.includes(name)) {
                /* ★ 2026-10-01 夜（用户实测「设置里 tempera 预览字体永远黑体」）：
                   tempera 预览实例的字体烘焙在 Pixi 场景里，fontFamily 变化
                   必须销毁重建预览实例（render() 只重建 DOM 歌词，动不到 Pixi）。 */
                if (name === 'fontFamily' && this.currentMode === 'tempera' && this.temperaPreview) {
                    try { this.temperaPreview.destroy(); } catch (e) { logCatch('previewEngine', e); }
                    this.temperaPreview = null;
                    this._temperaCreating = false;
                    this.setMode('tempera');
                }
                this.render();
                this.applyModeVars();
                this.update(this.lastTime || 0);
                requestAnimationFrame(() => {
                    if (this.destroyed || this._previewsSuspended) return;
                    this.update(this.lastTime || 0);
                    if (this.currentMode === 'flyin') {
                        this.updateFlyinTranslation(this.activeLineIndex >= 0 ? this.activeLineIndex : 0, true);
                        this.flyinAutoScaleFont();
                    } else if (this.currentMode === 'wordcloud') {
                        this.layoutWordCloud();
                    }
                    this.applyModeVars();
                });
            }
            /* ★ 同步设置到主播放器 */
            if (this.onSettingChange) this.onSettingChange(name, value, this.currentMode);
        }

        setGlobalVar(name, value, silent = false) {
            this.globalVars[name] = value;
            if (name === 'themeColor' && this.modeVars) {
                Object.keys(this.modeVars).forEach((m) => {
                    if (this.modeVars[m]) this.modeVars[m].themeColor = value;
                });
            }
            this.applyAllVars();
            if (!silent && this.onSettingChange) this.onSettingChange(name, value, this.currentMode);
        }

        hexToRgb(hex) {
            if (!hex || !hex.startsWith('#')) return '232,190,106';
            const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
            return `${r},${g},${b}`;
        }

        destroy() {
            this.destroyed = true;
            this.isPlaying = false;
            this._clearReRenderTimers();
            this._clearFlyinTimers();
            if (this.rafId) cancelAnimationFrame(this.rafId);
            if (this._waveSettleRaf) { cancelAnimationFrame(this._waveSettleRaf); this._waveSettleRaf = null; }
            if (this._resizeObserver) { try { this._resizeObserver.disconnect(); } catch (e) { logCatch('previewEngine', e); } }
            if (this.container) this.container.innerHTML = '';
        }
    }

    global.PreviewEngine = PreviewEngine;


export default PreviewEngine;
export { PreviewEngine };
