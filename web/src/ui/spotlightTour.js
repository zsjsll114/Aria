/* ============================================================
 * ui/spotlightTour.js — 交互式聚光灯全功能引导（Spotlight Tour）
 *
 * 采用「全屏 SVG <mask> 真圆角/真圆形抠洞 + 动态指向箭标 + 智能避障浮卡」
 * 逐项高亮 Aria 核心功能与隐藏小技巧（共 11 项）：
 *  - 独立裁边坐标（不因靠近屏幕边缘发生整体偏移）
 *  - 圆形按钮真圆形遮罩（无方角露边），彻底免疫 perf-low / software-renderer
 *  - rAF 缓动丝滑过渡，支持点击圆点直跳步骤与 ← / → / Enter / Esc 快捷键
 * ============================================================ */
import { esc } from '../utils/formatters.js';
import { logCatch } from '../services/log.js';

const TAG = 'spotlightTour';
const STYLE_ID = 'ariaSpotlightTourStyles';
const OVERLAY_ID = 'ariaSpotlightOverlay';
const SVG_NS = 'http://www.w3.org/2000/svg';

function isEnLang() {
	try {
		const i18n = /** @type {any} */ (globalThis).AriaI18n;
		return typeof i18n !== 'undefined'
			&& typeof i18n.getLanguage === 'function'
			&& i18n.getLanguage() === 'en-US';
	} catch (e) {
		logCatch(TAG, e);
		return false;
	}
}

/** @type {Record<string, string>} */
const STEP_ICONS = {
	search: '<circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.2" y2="16.2"/>',
	rail: '<rect x="3" y="4" width="18" height="16" rx="3"/><line x1="9" y1="4" x2="9" y2="20"/>',
	viewmode: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
	desktop: '<rect x="3" y="4" width="18" height="12" rx="2"/><line x1="8" y1="20" x2="16" y2="20"/><line x1="12" y1="16" x2="12" y2="20"/>',
	toolbox: '<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
	artist: '<circle cx="12" cy="8" r="4"/><path d="M5 20c1.4-3.6 4.2-5 7-5s5.6 1.4 7 5"/>',
	progress: '<line x1="3" y1="12" x2="21" y2="12"/><circle cx="14" cy="12" r="3.2" fill="currentColor"/>',
	speed: '<path d="M12 4a8 8 0 1 0 8 8"/><path d="M12 12l5-5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>',
	volume: '<polygon points="4,9 8.5,9 13,5 13,19 8.5,15 4,15"/><path d="M16.5 8.8a4.5 4.5 0 0 1 0 6.4"/><path d="M19 6.5a8 8 0 0 1 0 11"/>',
	lyrics: '<line x1="4" y1="7" x2="16" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="13" y2="17"/>',
	offset: '<polyline points="12 5 12 19"/><polyline points="8 9 12 5 16 9"/><polyline points="8 15 12 19 16 15"/>',
};

const TOUR_STEPS = [
	{
		id: 'search',
		icon: 'search',
		selectors: ['#ariaGlobalSearchWrap', '#openSearchBtn'],
		tagZh: '核心功能',
		tagEn: 'Core',
		titleZh: '全局多源聚合搜索',
		titleEn: 'Multi-Source Global Search',
		descZh: '支持多平台同时搜索歌曲、歌手与专辑，自带热词与实时联想。小技巧：在任何页面按 Ctrl + K 即可秒开搜索框，还能在发现页用「以词寻歌」或「听歌识曲」找歌。',
		descEn: 'Search songs, artists, and albums across multiple platforms with live suggestions. Tip: Press Ctrl + K anywhere to jump here instantly, or use Lyric Match / Audio Recognition in Discover.',
		kbd: 'Ctrl + K',
		prefer: 'bottom',
		padX: 4,
		padY: 3,
		radius: 999,
	},
	{
		id: 'rail',
		icon: 'rail',
		selectors: ['#ariaWsRail'],
		tagZh: '小功能',
		tagEn: 'Tip',
		titleZh: '智能自动隐现左侧导轨',
		titleEn: 'Auto-Hiding Workspace Rail',
		descZh: '一键直达每日推荐、音乐榜单、个人歌单、收藏与听歌统计。小技巧：沉浸听歌时鼠标静置导轨会自动柔和收起，滑向左侧边缘即刻顺滑展开；开屏播放还会避开近 48 小时听过的曲目。',
		descEn: 'Jump between Daily Mix, Charts, Playlists, Favorites, and Stats. Tip: The rail softly tucks away while listening—glide to the left edge to expand it. Startup playback avoids tracks played in the last 48h.',
		prefer: 'right',
		padX: 4,
		padY: 4,
		radius: 14,
		reveal: 'rail',
	},
	{
		id: 'viewmode',
		icon: 'viewmode',
		selectors: ['#openViewModeBtn'],
		tagZh: '核心功能',
		tagEn: 'Visuals',
		titleZh: '视觉工坊 · 17 种实景歌词舞台',
		titleEn: 'Visual Studio · 17 Live Stages',
		descZh: '自由切换经典封面、诗境、版画、格律、浮墨、琉璃龛、箱庭 3D 微缩场景等 17 种动态视觉模式，并可在工坊内微调场景、运镜、字号与氛围细节。',
		descEn: 'Switch across 17 dynamic lyric stages including Sonnet, Tempera, Sumi, Vitrail, and Hakoniwa 3D miniature dioramas, each with customizable scenes, camera, typography, and mood controls.',
		prefer: 'bottom',
		pad: 5,
		circle: true,
	},
	{
		id: 'desktop-lyrics',
		icon: 'desktop',
		selectors: ['#desktopLyricsBtn'],
		tagZh: '实用工具',
		tagEn: 'Utility',
		titleZh: '独立桌面悬浮歌词窗',
		titleEn: 'Floating Desktop Lyrics',
		descZh: '一键呼出独立透明桌面歌词窗口，边办公或游戏也能看逐字高亮、情感词上色与双语译文，支持锁定位置与鼠标穿透。',
		descEn: 'Pop out a transparent floating desktop lyrics window with word-by-word highlight, emotion tinting, bilingual translations, position lock, and click-through mode.',
		prefer: 'bottom',
		pad: 5,
		circle: true,
	},
	{
		id: 'more-toolbox',
		icon: 'toolbox',
		selectors: ['#ariaStageMoreBtn', '#moreBtn', '#bottomMoreBtn'],
		tagZh: '宝藏入口',
		tagEn: 'Toolbox',
		titleZh: '右上角「⋯」全能创作工具箱',
		titleEn: 'All-in-One Creation & Audio Toolbox',
		descZh: '超多高能功能都藏在这里：歌词海报工坊（17 种实景多画幅出图）、高潮 30 秒 MV 导出、10 段均衡器与人声分离、声音手账、单句/A-B 复读、以及局域网一起听。',
		descEn: 'Packed with power tools: Lyric Poster Studio (17 native-aspect modes), 30s Chorus MV Export, 10-band EQ & Stem Mixer, Lyric Notes, Single-Line / A-B Loop, and Listen Together.',
		prefer: 'bottom',
		pad: 5,
		circle: true,
	},
	{
		id: 'cover-artist',
		icon: 'artist',
		selectors: ['#songArtist', '.cover-area', '#songCover'],
		tagZh: '小功能',
		tagEn: 'Hidden Gem',
		titleZh: '封面流光取色 & 点歌手名进主页',
		titleEn: 'Dynamic Palette & Artist Page',
		descZh: '专辑封面会自动提取色彩渲染背景氛围与情绪配色。小技巧：直接点击封面下方的「歌手名」，即可一键打开全屏歌手主页浏览热门单曲与专辑！',
		descEn: 'Album artwork dynamically tints the ambient backdrop. Hidden gem: click the artist name right under the song title to open a full-screen Artist Page with top tracks and albums.',
		prefer: 'right',
		padX: 10,
		padY: 5,
		radius: 10,
	},
	{
		id: 'progress-chorus',
		icon: 'progress',
		selectors: ['.progress-container', '#progressTrack', '#ariaWsProgTrack'],
		tagZh: '小功能',
		tagEn: 'Hidden Gem',
		titleZh: '进度条悬停预览 & 副歌高潮标记',
		titleEn: 'Scrub Preview & Chorus Markers',
		descZh: '鼠标滑过进度条即可实时预览对应时刻与那一句歌词；进度条上的金色高亮刻度是结合高潮接口与频谱分析自动识别的副歌区间，点击即可直达副歌。',
		descEn: 'Hover the progress bar to preview the exact timestamp and lyric line before seeking. Golden bands highlight auto-detected chorus segments—click to jump straight to the hook.',
		prefer: 'top',
		padX: 10,
		padY: 8,
		radius: 14,
	},
	{
		id: 'speed-playmode',
		icon: 'speed',
		selectors: ['#coverEqBtn', '#playModeBtn'],
		tagZh: '小功能',
		tagEn: 'Tip',
		titleZh: '无级倍速变调 & 播放循环',
		titleEn: 'Playback Speed & Play Modes',
		descZh: '点此可调节 0.5x–2.0x 播放速度（支持保持原调或自然变调，练歌扒谱超顺手）；最左侧按钮可切换顺序循环、单曲循环、随机播放与智能漫游。',
		descEn: 'Adjust playback speed from 0.5x to 2.0x with optional pitch preservation—great for practice. Use the leftmost toggle for list loop, repeat one, shuffle, or smart roaming.',
		prefer: 'top',
		pad: 6,
		circle: true,
	},
	{
		id: 'volume-curve',
		icon: 'volume',
		selectors: ['.volume-container', '#volumeTrack', '#ariaWsVolSlider'],
		tagZh: '小功能',
		tagEn: 'Audio Detail',
		titleZh: '人耳对数分贝控音',
		titleEn: 'Logarithmic dB Volume Control',
		descZh: '音量滑条采用 -60dB ~ 0dB 听觉均匀对数曲线，低音量区同样细腻不突兀；拖动时显示实时分贝气泡，也可用键盘 ↑ / ↓ 微调或按 M 键秒静音。',
		descEn: 'Uses a -60dB to 0dB perceptual logarithmic curve for silky-smooth low-volume control with a live dB tooltip. Press ↑ / ↓ to adjust or M to mute anytime.',
		kbd: '↑ / ↓ · M',
		prefer: 'top',
		padX: 10,
		padY: 8,
		radius: 14,
	},
	{
		id: 'lyrics-stage',
		icon: 'lyrics',
		selectors: ['#lyricsContainer', '.lyrics-area-wrapper'],
		tagZh: '核心交互',
		tagEn: 'Interactive',
		titleZh: '逐字歌词画板：点句即跳 & 专注模式',
		titleEn: 'Interactive Lyrics & Zen Mode',
		descZh: '滚动滚轮可自由翻阅整首歌词，右下角会浮现「回到当前句」按钮；单击任意歌词行立即跳唱该句；按下 Z 键一键进入无干扰「专注模式」，只留封面与纯粹歌词。',
		descEn: 'Scroll freely to browse the whole song, click any lyric line to jump straight to it, or press Z to enter distraction-free Zen Mode.',
		kbd: 'Z',
		prefer: 'left',
		padX: 14,
		padY: 14,
		radius: 22,
		smartLyricsBounds: true,
	},
	{
		id: 'offset-queue',
		icon: 'offset',
		selectors: ['#lyricOffsetControl', '#playlistManagerToggle'],
		tagZh: '小功能',
		tagEn: 'Hidden Gem',
		titleZh: '0.1 秒歌词微调 & 快捷播放队列',
		titleEn: '0.1s Lyric Sync & Play Queue',
		descZh: '偶尔遇到歌词偏快或偏慢？右侧悬浮微调器可按 ±0.1 秒精准对轨，并自动按单曲永久记忆；点击右下角队列按钮可随时查看下一首与拖拽排序。',
		descEn: 'Lyrics slightly ahead or behind? Fine-tune timing in ±0.1s steps with per-song memory using this floating sync control, and manage your Up Next queue from the bottom-right button.',
		prefer: 'left',
		padX: 6,
		padY: 6,
		radius: 18,
		reveal: 'offset',
	},
];

function injectStyles() {
	if (document.getElementById(STYLE_ID)) return;
	const st = document.createElement('style');
	st.id = STYLE_ID;
	st.textContent = `
		html#ariaRoot #ariaSpotlightOverlay{
			position:fixed;inset:0;z-index:2147483050;
			pointer-events:auto;
			--spot-accent:var(--aria-accent,var(--theme-color,#68C79F));
			--spot-on-accent:#0b111a;
			--spot-bg:#131823;
			--spot-bg-2:#1a2130;
			--spot-surface:rgba(255,255,255,.075);
			--spot-surface-hover:rgba(255,255,255,.13);
			--spot-border:rgba(255,255,255,.13);
			--spot-ink-1:#f8fafc;
			--spot-ink-2:rgba(226,232,240,.80);
			--spot-ink-3:rgba(148,163,184,.76);
			--spot-scrim:rgba(5,8,16,.74);
			font-family:var(--app-font-family,"Segoe UI Variable Text","Segoe UI","PingFang SC","Microsoft YaHei",sans-serif);
			animation:ariaSpotFade .22s cubic-bezier(.22,1,.36,1);
		}
		html#ariaRoot[data-aria-mod-mode="light"] #ariaSpotlightOverlay,
		html#ariaRoot body.light-theme #ariaSpotlightOverlay{
			--spot-on-accent:#ffffff;
			--spot-bg:#ffffff;
			--spot-bg-2:#f8fafc;
			--spot-surface:rgba(15,23,42,.055);
			--spot-surface-hover:rgba(15,23,42,.10);
			--spot-border:rgba(15,23,42,.11);
			--spot-ink-1:#0f172a;
			--spot-ink-2:#334155;
			--spot-ink-3:#64748b;
			--spot-scrim:rgba(10,16,28,.58);
		}
		@keyframes ariaSpotFade{from{opacity:0}to{opacity:1}}
		@keyframes ariaSpotHaloPulse{
			0%,100%{opacity:.52;stroke-width:6}
			50%{opacity:.16;stroke-width:11}
		}
		@keyframes ariaSpotCardIn{
			from{opacity:0;transform:translateY(6px) scale(.985)}
			to{opacity:1;transform:translateY(0) scale(1)}
		}
		#ariaSpotlightOverlay .aria-spot-svg{
			position:fixed;inset:0;width:100vw;height:100vh;
			display:block;pointer-events:auto;
		}
		#ariaSpotlightOverlay .aria-spot-scrim{
			fill:var(--spot-scrim);
		}
		#ariaSpotlightOverlay .aria-spot-halo{
			fill:none;
			stroke:var(--spot-accent);
			stroke-width:7;
			opacity:.42;
			pointer-events:none;
			animation:ariaSpotHaloPulse 2.1s ease-in-out infinite;
		}
		#ariaSpotlightOverlay .aria-spot-ring{
			fill:none;
			stroke:var(--spot-accent);
			stroke-width:2.25;
			pointer-events:none;
		}
		#ariaSpotlightOverlay .aria-spot-ring-inner{
			fill:none;
			stroke:rgba(255,255,255,.38);
			stroke-width:1;
			pointer-events:none;
		}
		html#ariaRoot #ariaSpotlightOverlay .aria-spot-card{
			position:fixed;
			width:min(362px, calc(100vw - 32px));
			background:linear-gradient(180deg,var(--spot-bg-2) 0%,var(--spot-bg) 100%);
			color:var(--spot-ink-1);
			border:1px solid var(--spot-border);
			border-radius:20px;
			padding:18px 20px 16px;
			box-shadow:
				0 24px 56px rgba(0,0,0,.44),
				0 4px 14px rgba(0,0,0,.24),
				inset 0 1px 0 rgba(255,255,255,.09);
			box-sizing:border-box;
			z-index:2;
			transition:
				top .26s cubic-bezier(.22,1,.36,1),
				left .26s cubic-bezier(.22,1,.36,1);
		}
		html#ariaRoot[data-aria-mod-mode="light"] #ariaSpotlightOverlay .aria-spot-card,
		html#ariaRoot body.light-theme #ariaSpotlightOverlay .aria-spot-card{
			box-shadow:
				0 22px 48px rgba(15,23,42,.20),
				0 4px 12px rgba(15,23,42,.10),
				inset 0 1px 0 rgba(255,255,255,.92);
		}
		html#ariaRoot.is-software-renderer #ariaSpotlightOverlay .aria-spot-card,
		html#ariaRoot body.perf-low #ariaSpotlightOverlay .aria-spot-card{
			background:var(--spot-bg);
			border:1.5px solid var(--spot-border);
		}
		#ariaSpotlightOverlay .aria-spot-card.is-step-anim{
			animation:ariaSpotCardIn .22s cubic-bezier(.22,1,.36,1);
		}
		/* 动态方向指向箭标：自动贴合浮卡朝向目标的边并精准对准目标中心 */
		#ariaSpotlightOverlay .aria-spot-arrow{
			position:absolute;
			width:12px;height:12px;
			background:var(--spot-bg-2);
			border:1px solid var(--spot-border);
			transform:rotate(45deg);
			pointer-events:none;
			box-sizing:border-box;
		}
		#ariaSpotlightOverlay .aria-spot-arrow[data-side="none"]{display:none}
		#ariaSpotlightOverlay .aria-spot-arrow[data-side="top"]{
			top:-6.5px;border-right-color:transparent;border-bottom-color:transparent;
			background:var(--spot-bg-2);
		}
		#ariaSpotlightOverlay .aria-spot-arrow[data-side="bottom"]{
			bottom:-6.5px;border-left-color:transparent;border-top-color:transparent;
			background:var(--spot-bg);
		}
		#ariaSpotlightOverlay .aria-spot-arrow[data-side="left"]{
			left:-6.5px;border-top-color:transparent;border-right-color:transparent;
			background:var(--spot-bg);
		}
		#ariaSpotlightOverlay .aria-spot-arrow[data-side="right"]{
			right:-6.5px;border-bottom-color:transparent;border-left-color:transparent;
			background:var(--spot-bg);
		}
		#ariaSpotlightOverlay .aria-spot-head{
			display:flex;align-items:center;justify-content:space-between;gap:10px;
			margin-bottom:12px;
		}
		#ariaSpotlightOverlay .aria-spot-head-left{
			display:flex;align-items:center;gap:8px;min-width:0;flex-wrap:wrap;
		}
		#ariaSpotlightOverlay .aria-spot-icon{
			width:28px;height:28px;border-radius:9px;flex-shrink:0;
			display:inline-flex;align-items:center;justify-content:center;
			background:color-mix(in srgb,var(--spot-accent) 18%,transparent);
			border:1px solid color-mix(in srgb,var(--spot-accent) 34%,transparent);
			color:var(--spot-accent);
		}
		#ariaSpotlightOverlay .aria-spot-tag{
			display:inline-flex;align-items:center;justify-content:center;
			padding:3px 9px;border-radius:999px;font-size:11px;font-weight:700;
			background:var(--spot-surface);color:var(--spot-ink-2);
			letter-spacing:.2px;
		}
		#ariaSpotlightOverlay .aria-spot-kbd{
			display:inline-flex;align-items:center;justify-content:center;
			padding:2.5px 7.5px;border-radius:6px;font-size:11px;font-weight:700;
			font-family:ui-monospace,Consolas,monospace;
			background:var(--spot-surface);border:1px solid var(--spot-border);
			color:var(--spot-ink-1);
		}
		#ariaSpotlightOverlay .aria-spot-head-right{
			display:flex;align-items:center;gap:8px;flex-shrink:0;
		}
		#ariaSpotlightOverlay .aria-spot-counter{
			font-size:11.5px;font-weight:700;font-variant-numeric:tabular-nums;
			color:var(--spot-ink-3);letter-spacing:.3px;
		}
		#ariaSpotlightOverlay .aria-spot-close{
			width:28px;height:28px;border-radius:50%;border:0;
			background:var(--spot-surface);color:var(--spot-ink-2);
			display:inline-flex;align-items:center;justify-content:center;
			cursor:pointer;transition:transform .22s ease,background .16s,color .16s;
			flex-shrink:0;
		}
		#ariaSpotlightOverlay .aria-spot-close:hover{
			background:var(--spot-surface-hover);
			color:var(--spot-ink-1);
			transform:rotate(90deg);
		}
		#ariaSpotlightOverlay .aria-spot-title{
			margin:0 0 7px;font-size:16px;font-weight:800;line-height:1.35;
			color:var(--spot-ink-1);letter-spacing:-.012em;
		}
		#ariaSpotlightOverlay .aria-spot-desc{
			margin:0;font-size:13px;line-height:1.66;color:var(--spot-ink-2);
		}
		/* 可点击步骤圆点指示器 */
		#ariaSpotlightOverlay .aria-spot-dots{
			display:flex;align-items:center;gap:5px;
			margin:15px 0 14px;
		}
		#ariaSpotlightOverlay .aria-spot-dot{
			width:6px;height:6px;border-radius:999px;border:0;padding:0;
			background:var(--spot-surface-hover);
			cursor:pointer;
			transition:width .24s cubic-bezier(.22,1,.36,1),background .2s ease,opacity .2s ease;
		}
		#ariaSpotlightOverlay .aria-spot-dot:hover{
			background:color-mix(in srgb,var(--spot-accent) 60%,var(--spot-ink-3));
		}
		#ariaSpotlightOverlay .aria-spot-dot.is-done{
			background:color-mix(in srgb,var(--spot-accent) 46%,transparent);
		}
		#ariaSpotlightOverlay .aria-spot-dot.is-active{
			width:22px;
			background:var(--spot-accent);
		}
		#ariaSpotlightOverlay .aria-spot-foot{
			display:flex;align-items:center;justify-content:space-between;gap:8px;
			padding-top:2px;
		}
		#ariaSpotlightOverlay .aria-spot-foot-right{
			display:flex;align-items:center;gap:8px;
		}
		html#ariaRoot #ariaSpotlightOverlay .aria-spot-btn{
			display:inline-flex;align-items:center;justify-content:center;gap:5px;
			min-height:34px;padding:0 15px;border-radius:999px;border:0;
			font-size:12.5px;font-weight:700;line-height:1;cursor:pointer;
			transition:transform .16s ease,filter .16s ease,background .16s ease,color .16s ease;
		}
		html#ariaRoot #ariaSpotlightOverlay .aria-spot-btn.ghost{
			background:transparent !important;color:var(--spot-ink-3) !important;padding:0 8px;
		}
		html#ariaRoot #ariaSpotlightOverlay .aria-spot-btn.ghost:hover{
			background:var(--spot-surface) !important;color:var(--spot-ink-1) !important;
		}
		html#ariaRoot #ariaSpotlightOverlay .aria-spot-btn.secondary{
			background:var(--spot-surface) !important;color:var(--spot-ink-1) !important;
			border:1px solid var(--spot-border) !important;
		}
		html#ariaRoot #ariaSpotlightOverlay .aria-spot-btn.secondary:hover{
			background:var(--spot-surface-hover) !important;
		}
		html#ariaRoot #ariaSpotlightOverlay .aria-spot-btn.primary{
			background:var(--spot-accent) !important;
			color:var(--spot-on-accent) !important;
			box-shadow:0 6px 16px color-mix(in srgb,var(--spot-accent) 32%,transparent);
		}
		html#ariaRoot #ariaSpotlightOverlay .aria-spot-btn.primary:hover{
			filter:brightness(1.06);transform:translateY(-1px);
		}
		html#ariaRoot #ariaSpotlightOverlay .aria-spot-btn.primary:active{
			transform:scale(.98);
		}
		/* 临时显现左侧导轨（即时展开至完整 216px 菜单态，零过渡延迟，便于精准测量与展示全部入口名） */
		body.aria-ws-ready #ariaWsRail.aria-ws-rail.aria-spot-reveal-rail{
			width:216px !important;
			opacity:1 !important;
			visibility:visible !important;
			overflow:visible !important;
			transition:none !important;
		}
		body.aria-ws-ready #ariaWsRail.aria-ws-rail.aria-spot-reveal-rail .aria-ws-rail-wing{
			transform:translate3d(0,0,0) !important;
			opacity:1 !important;
			transition:none !important;
		}
		body.aria-ws-ready #ariaWsRail.aria-ws-rail.aria-spot-reveal-rail .aria-ws-rail-scroll,
		body.aria-ws-ready #ariaWsRail.aria-ws-rail.aria-spot-reveal-rail .aria-ws-rail-foot{
			clip-path:inset(0 0 0 0) !important;
			opacity:1 !important;
			transition:none !important;
		}
		body.aria-ws-ready #ariaWsRail.aria-ws-rail.aria-spot-reveal-rail .aria-ws-rail-lbl,
		body.aria-ws-ready #ariaWsRail.aria-ws-rail.aria-spot-reveal-rail .aria-ws-rail-gtitle-txt{
			opacity:1 !important;
			transition:none !important;
		}
		/* 临时显现右侧 0.1s 歌词微调器（保留其原生 translateY(-50%) 居中） */
		#lyricOffsetControl.aria-spot-reveal-offset{
			opacity:1 !important;
			visibility:visible !important;
			pointer-events:auto !important;
			transition:none !important;
		}
	`;
	document.head.appendChild(st);
}

/** @param {DOMRect | null | undefined} r */
function isRectUsable(r) {
	if (!r) return false;
	return r.width >= 2 && r.height >= 2
		&& r.right > 2 && r.bottom > 2
		&& r.left < (window.innerWidth - 2)
		&& r.top < (window.innerHeight - 2);
}

/** @param {any} step */
function resolveTarget(step) {
	if (!step || !Array.isArray(step.selectors)) return null;
	for (const sel of step.selectors) {
		try {
			const el = document.querySelector(sel);
			if (!el) continue;
			const cs = getComputedStyle(el);
			if (cs.display === 'none' || cs.visibility === 'hidden') continue;
			const r = el.getBoundingClientRect();
			if (isRectUsable(r)) return el;
		} catch (e) {
			logCatch(TAG, e);
		}
	}
	return null;
}

/**
 * 计算给定步骤与目标元素的像素级精准抠洞框（独立裁边，绝不因贴边而偏移中心）
 * @param {any} step
 * @param {Element | null} target
 */
function computeHoleGeometry(step, target) {
	if (!target) return null;
	const vw = window.innerWidth;
	const vh = window.innerHeight;
	/** @type {{ left: number, top: number, right: number, bottom: number, width: number, height: number }} */
	let r = target.getBoundingClientRect();

	/* 歌词画板：优先框选当前可见区域内聚焦的歌词行簇，并主动避开右上工具栏 / 右侧偏移器 / 右下队列按钮 */
	if (step.smartLyricsBounds) {
		try {
			const cr = r;
			let clipTop = Math.max(56, cr.top + 16);
			let clipBottom = Math.min(vh - 20, cr.bottom - 16);
			const clipLeft = Math.max(8, cr.left + 8);
			let clipRight = Math.min(vw - 24, cr.right - 12);

			const topBar = document.querySelector('.top-action-buttons');
			if (topBar) {
				const tbr = topBar.getBoundingClientRect();
				if (tbr.width > 10 && tbr.height > 10 && tbr.bottom < vh * 0.35) {
					clipTop = Math.max(clipTop, tbr.bottom + 20);
				}
			}
			const offsetEl = document.getElementById('lyricOffsetControl');
			if (offsetEl) {
				const or = offsetEl.getBoundingClientRect();
				if (or.width > 10 && or.left > vw * 0.5) {
					clipRight = Math.min(clipRight, or.left - 24);
				}
			}
			const queueBtn = document.getElementById('playlistManagerToggle');
			if (queueBtn) {
				const qr = queueBtn.getBoundingClientRect();
				if (qr.width > 10 && qr.top > vh * 0.65 && qr.left > vw * 0.5) {
					clipBottom = Math.min(clipBottom, qr.top - 20);
				}
			}

			const lines = Array.from(target.querySelectorAll('.line'));
			const visibleLines = [];
			let activeIdx = -1;
			for (const ln of lines) {
				if (!ln.textContent || !ln.textContent.trim()) continue;
				const lr = ln.getBoundingClientRect();
				if (lr.width < 10 || lr.height < 10) continue;
				if (lr.bottom < clipTop || lr.top > clipBottom) continue;
				if (ln.classList.contains('active')) activeIdx = visibleLines.length;
				visibleLines.push(lr);
			}
			if (visibleLines.length > 0) {
				const focus = activeIdx >= 0
					? visibleLines.slice(Math.max(0, activeIdx - 2), Math.min(visibleLines.length, activeIdx + 4))
					: visibleLines.slice(0, Math.min(visibleLines.length, 6));
				let minL = Infinity;
				let minT = Infinity;
				let maxR = -Infinity;
				let maxB = -Infinity;
				for (const lr of focus) {
					minL = Math.min(minL, lr.left);
					minT = Math.min(minT, lr.top);
					maxR = Math.max(maxR, lr.right);
					maxB = Math.max(maxB, lr.bottom);
				}
				minL = Math.max(clipLeft, minL);
				minT = Math.max(clipTop, minT);
				maxR = Math.min(clipRight, maxR);
				maxB = Math.min(clipBottom, maxB);
				if ((maxR - minL) >= 120 && (maxB - minT) >= 60) {
					r = {
						left: minL,
						top: minT,
						right: maxR,
						bottom: maxB,
						width: maxR - minL,
						height: maxB - minT,
					};
				} else {
					r = {
						left: clipLeft,
						top: clipTop,
						right: Math.max(clipLeft + 160, clipRight),
						bottom: Math.max(clipTop + 120, clipBottom),
						width: Math.max(160, clipRight - clipLeft),
						height: Math.max(120, clipBottom - clipTop),
					};
				}
			} else {
				r = {
					left: clipLeft,
					top: clipTop,
					right: Math.max(clipLeft + 160, clipRight),
					bottom: Math.max(clipTop + 120, clipBottom),
					width: Math.max(160, clipRight - clipLeft),
					height: Math.max(120, clipBottom - clipTop),
				};
			}
		} catch (e) {
			logCatch(TAG, e);
		}
	}

	const padX = Number.isFinite(step.padX) ? step.padX : (Number.isFinite(step.pad) ? step.pad : 6);
	const padY = Number.isFinite(step.padY) ? step.padY : (Number.isFinite(step.pad) ? step.pad : 6);

	/* 圆形图标按钮：以真实几何中心 (cx, cy) 为圆心画等径正圆，零方角露边 */
	const isNearSquare = Math.abs(r.width - r.height) <= 6;
	if (step.circle && isNearSquare) {
		const cx = r.left + r.width / 2;
		const cy = r.top + r.height / 2;
		const diameter = Math.max(r.width, r.height) + Math.max(padX, padY) * 2;
		const radius = diameter / 2;
		const L = Math.max(2, cx - radius);
		const T = Math.max(2, cy - radius);
		const R = Math.min(vw - 2, cx + radius);
		const B = Math.min(vh - 2, cy + radius);
		const W = Math.max(16, R - L);
		const H = Math.max(16, B - T);
		const rx = Math.min(W, H) / 2;
		return {
			x: Math.round(L * 10) / 10,
			y: Math.round(T * 10) / 10,
			w: Math.round(W * 10) / 10,
			h: Math.round(H * 10) / 10,
			rx: Math.round(rx * 10) / 10,
			cx: Math.round(cx * 10) / 10,
			cy: Math.round(cy * 10) / 10,
		};
	}

	/* 常规矩形 / 胶囊：四边各自独立夹入视口 [2, vw-2] × [2, vh-2]，贴边元素绝不偏移 */
	const L = Math.max(2, r.left - padX);
	const T = Math.max(2, r.top - padY);
	const R = Math.min(vw - 2, r.right + padX);
	const B = Math.min(vh - 2, r.bottom + padY);
	const W = Math.max(16, R - L);
	const H = Math.max(16, B - T);

	let rx = Number.isFinite(step.radius) ? step.radius : 14;
	if (rx >= 900) {
		rx = Math.min(W, H) / 2;
	} else {
		rx = Math.min(rx, Math.min(W, H) / 2);
	}
	return {
		x: Math.round(L * 10) / 10,
		y: Math.round(T * 10) / 10,
		w: Math.round(W * 10) / 10,
		h: Math.round(H * 10) / 10,
		rx: Math.round(rx * 10) / 10,
		cx: Math.round((L + W / 2) * 10) / 10,
		cy: Math.round((T + H / 2) * 10) / 10,
	};
}

/**
 * 计算浮卡位置与指向箭标方向（箭标精确瞄准抠洞几何中心）
 * @param {{ x: number, y: number, w: number, h: number, rx: number, cx: number, cy: number } | null} hole
 * @param {number} cardW
 * @param {number} cardH
 * @param {string} prefer
 */
function computeCardPlacement(hole, cardW, cardH, prefer) {
	const vw = window.innerWidth;
	const vh = window.innerHeight;
	const margin = 16;
	const gap = 16;

	if (!hole) {
		return {
			left: Math.round(Math.max(margin, (vw - cardW) / 2)),
			top: Math.round(Math.max(margin, (vh - cardH) / 2)),
			arrowSide: 'none',
			arrowOffset: 0,
		};
	}

	/** @param {number} x */
	const clampX = (x) => Math.round(Math.max(margin, Math.min(vw - cardW - margin, x)));
	/** @param {number} y */
	const clampY = (y) => Math.round(Math.max(margin, Math.min(vh - cardH - margin, y)));
	const hRight = hole.x + hole.w;
	const hBottom = hole.y + hole.h;
	const cx = hole.cx - cardW / 2;
	const cy = hole.cy - cardH / 2;

	/** @type {Record<string, { fits: boolean, left: number, top: number, arrowSide: string }>} */
	const candidates = {
		bottom: {
			fits: (vh - hBottom - gap) >= cardH + margin,
			left: clampX(cx),
			top: clampY(hBottom + gap),
			arrowSide: 'top',
		},
		top: {
			fits: (hole.y - gap) >= cardH + margin,
			left: clampX(cx),
			top: clampY(hole.y - cardH - gap),
			arrowSide: 'bottom',
		},
		right: {
			fits: (vw - hRight - gap) >= cardW + margin,
			left: clampX(hRight + gap),
			top: clampY(cy),
			arrowSide: 'left',
		},
		left: {
			fits: (hole.x - gap) >= cardW + margin,
			left: clampX(hole.x - cardW - gap),
			top: clampY(cy),
			arrowSide: 'right',
		},
	};

	const order = [prefer, 'bottom', 'right', 'left', 'top'].filter((v, i, a) => v && a.indexOf(v) === i);
	/** @type {{ fits: boolean, left: number, top: number, arrowSide: string } | null} */
	let chosen = null;
	for (const dir of order) {
		const cand = candidates[dir];
		if (cand && cand.fits) {
			chosen = cand;
			break;
		}
	}
	if (!chosen) chosen = candidates[prefer] || /** @type {{ fits: boolean, left: number, top: number, arrowSide: string }} */ (candidates.bottom);

	let arrowOffset = 0;
	if (chosen.arrowSide === 'top' || chosen.arrowSide === 'bottom') {
		arrowOffset = Math.round(Math.max(24, Math.min(cardW - 36, hole.cx - chosen.left - 6)));
	} else if (chosen.arrowSide === 'left' || chosen.arrowSide === 'right') {
		arrowOffset = Math.round(Math.max(24, Math.min(cardH - 36, hole.cy - chosen.top - 6)));
	}
	return {
		left: chosen.left,
		top: chosen.top,
		arrowSide: chosen.arrowSide,
		arrowOffset,
	};
}

/**
 * 启动交互式 Spotlight Tour 聚光灯教学。
 * @param {{ startIndex?: number, onComplete?: () => void }} [opts]
 */
export function startAriaSpotlightTour(opts = {}) {
	if (typeof document === 'undefined') return false;
	const existing = document.getElementById(OVERLAY_ID);
	if (existing) existing.remove();

	/* 若从设置/其他工作区页触发，切回播放舞台并收起干扰弹窗，确保抠洞内控件清晰通亮 */
	try {
		if (window.Aria && window.Aria.workspace && typeof window.Aria.workspace.navigate === 'function') {
			window.Aria.workspace.navigate('stage');
		}
		const settingsOv = document.getElementById('settingsOverlay');
		if (settingsOv && settingsOv.classList.contains('visible')) {
			settingsOv.classList.remove('visible');
		}
		const perfDlg = document.getElementById('performanceDialog');
		if (perfDlg) perfDlg.remove();
		const oobeOv = document.getElementById('ariaOobeOverlay');
		if (oobeOv) oobeOv.remove();
		const welcomeOv = document.getElementById('welcomeOverlay');
		if (welcomeOv) welcomeOv.classList.add('hidden');
	} catch (e) {
		logCatch(TAG, e);
	}

	injectStyles();

	const overlay = document.createElement('div');
	overlay.id = OVERLAY_ID;
	overlay.setAttribute('role', 'dialog');
	overlay.setAttribute('aria-modal', 'true');
	overlay.setAttribute('aria-label', isEnLang() ? 'Aria Interactive Spotlight Tour' : 'Aria 聚光灯功能教学');

	/* 全屏 SVG <mask> 真抠洞层：圆角/正圆零锯齿、零方角露边，软件渲染 100% 一致 */
	const svg = document.createElementNS(SVG_NS, 'svg');
	svg.setAttribute('class', 'aria-spot-svg');
	svg.setAttribute('aria-hidden', 'true');

	const defs = document.createElementNS(SVG_NS, 'defs');
	const mask = document.createElementNS(SVG_NS, 'mask');
	mask.setAttribute('id', 'ariaSpotMask');

	const maskBg = document.createElementNS(SVG_NS, 'rect');
	maskBg.setAttribute('x', '0');
	maskBg.setAttribute('y', '0');
	maskBg.setAttribute('width', '100%');
	maskBg.setAttribute('height', '100%');
	maskBg.setAttribute('fill', 'white');

	const holeRectEl = document.createElementNS(SVG_NS, 'rect');
	holeRectEl.setAttribute('id', 'ariaSpotHole');
	holeRectEl.setAttribute('fill', 'black');
	holeRectEl.setAttribute('x', '0');
	holeRectEl.setAttribute('y', '0');
	holeRectEl.setAttribute('width', '0');
	holeRectEl.setAttribute('height', '0');
	holeRectEl.setAttribute('rx', '16');
	holeRectEl.setAttribute('ry', '16');

	mask.appendChild(maskBg);
	mask.appendChild(holeRectEl);
	defs.appendChild(mask);

	const scrimRect = document.createElementNS(SVG_NS, 'rect');
	scrimRect.setAttribute('class', 'aria-spot-scrim');
	scrimRect.setAttribute('x', '0');
	scrimRect.setAttribute('y', '0');
	scrimRect.setAttribute('width', '100%');
	scrimRect.setAttribute('height', '100%');
	scrimRect.setAttribute('mask', 'url(#ariaSpotMask)');

	const haloRectEl = document.createElementNS(SVG_NS, 'rect');
	haloRectEl.setAttribute('id', 'ariaSpotHalo');
	haloRectEl.setAttribute('class', 'aria-spot-halo');

	const ringRectEl = document.createElementNS(SVG_NS, 'rect');
	ringRectEl.setAttribute('id', 'ariaSpotRing');
	ringRectEl.setAttribute('class', 'aria-spot-ring');

	const ringInnerEl = document.createElementNS(SVG_NS, 'rect');
	ringInnerEl.setAttribute('class', 'aria-spot-ring-inner');

	svg.appendChild(defs);
	svg.appendChild(scrimRect);
	svg.appendChild(haloRectEl);
	svg.appendChild(ringRectEl);
	svg.appendChild(ringInnerEl);

	const card = document.createElement('div');
	card.className = 'aria-spot-card';

	overlay.appendChild(svg);
	overlay.appendChild(card);
	document.body.appendChild(overlay);

	/* 动态根据当前主题色亮度计算按钮前景色，确保浅色/深色主色按钮文字均高对比可读 */
	try {
		const rawAccent = getComputedStyle(overlay).getPropertyValue('--spot-accent').trim();
		const m = rawAccent.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
		if (m && m[1]) {
			let hex = m[1];
			if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
			const r = parseInt(hex.slice(0, 2), 16) / 255;
			const g = parseInt(hex.slice(2, 4), 16) / 255;
			const b = parseInt(hex.slice(4, 6), 16) / 255;
			const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
			overlay.style.setProperty('--spot-on-accent', lum > 0.56 ? '#0b111a' : '#ffffff');
		}
	} catch (e) {
		logCatch(TAG, e);
	}

	let idx = Math.max(0, Math.min(TOUR_STEPS.length - 1, Number(opts.startIndex) || 0));
	/** @type {HTMLElement | null} */
	let revealedEl = null;
	/** @type {string[]} */
	let revealedClasses = [];
	/** @type {{ x: number, y: number, w: number, h: number, rx: number, cx: number, cy: number } | null} */
	let currentHole = null;
	let holeAnimRaf = 0;

	const syncSvgViewport = () => {
		const vw = window.innerWidth;
		const vh = window.innerHeight;
		svg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
	};
	syncSvgViewport();

	/** @param {{ x: number, y: number, w: number, h: number, rx: number, cx: number, cy: number } | null} g */
	const applySvgHole = (g) => {
		if (!g) {
			holeRectEl.setAttribute('width', '0');
			holeRectEl.setAttribute('height', '0');
			haloRectEl.style.display = 'none';
			ringRectEl.style.display = 'none';
			ringInnerEl.style.display = 'none';
			return;
		}
		const rx = Math.max(0, Math.min(g.rx, Math.min(g.w, g.h) / 2));
		holeRectEl.setAttribute('x', String(g.x));
		holeRectEl.setAttribute('y', String(g.y));
		holeRectEl.setAttribute('width', String(g.w));
		holeRectEl.setAttribute('height', String(g.h));
		holeRectEl.setAttribute('rx', String(rx));
		holeRectEl.setAttribute('ry', String(rx));

		haloRectEl.style.display = '';
		haloRectEl.setAttribute('x', String(g.x - 1));
		haloRectEl.setAttribute('y', String(g.y - 1));
		haloRectEl.setAttribute('width', String(g.w + 2));
		haloRectEl.setAttribute('height', String(g.h + 2));
		haloRectEl.setAttribute('rx', String(rx + 1));
		haloRectEl.setAttribute('ry', String(rx + 1));

		ringRectEl.style.display = '';
		ringRectEl.setAttribute('x', String(g.x));
		ringRectEl.setAttribute('y', String(g.y));
		ringRectEl.setAttribute('width', String(g.w));
		ringRectEl.setAttribute('height', String(g.h));
		ringRectEl.setAttribute('rx', String(rx));
		ringRectEl.setAttribute('ry', String(rx));

		ringInnerEl.style.display = '';
		ringInnerEl.setAttribute('x', String(g.x + 1.5));
		ringInnerEl.setAttribute('y', String(g.y + 1.5));
		ringInnerEl.setAttribute('width', String(Math.max(0, g.w - 3)));
		ringInnerEl.setAttribute('height', String(Math.max(0, g.h - 3)));
		ringInnerEl.setAttribute('rx', String(Math.max(0, rx - 1.5)));
		ringInnerEl.setAttribute('ry', String(Math.max(0, rx - 1.5)));
	};

	/**
	 * @param {{ x: number, y: number, w: number, h: number, rx: number, cx: number, cy: number } | null} targetGeom
	 * @param {boolean} instant
	 */
	const animateHoleTo = (targetGeom, instant) => {
		if (holeAnimRaf) {
			cancelAnimationFrame(holeAnimRaf);
			holeAnimRaf = 0;
		}
		const reduceMotion = typeof window.matchMedia === 'function'
			&& window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		if (!targetGeom || !currentHole || instant || reduceMotion) {
			currentHole = targetGeom ? { ...targetGeom } : null;
			applySvgHole(currentHole);
			return;
		}
		const from = { ...currentHole };
		const to = { ...targetGeom };
		const startTs = performance.now();
		const dur = 220;
		/** @param {number} now */
		const tick = (now) => {
			if (!overlay.isConnected) return;
			const t = Math.min(1, (now - startTs) / dur);
			const ease = 1 - Math.pow(1 - t, 3);
			currentHole = {
				x: from.x + (to.x - from.x) * ease,
				y: from.y + (to.y - from.y) * ease,
				w: from.w + (to.w - from.w) * ease,
				h: from.h + (to.h - from.h) * ease,
				rx: from.rx + (to.rx - from.rx) * ease,
				cx: from.cx + (to.cx - from.cx) * ease,
				cy: from.cy + (to.cy - from.cy) * ease,
			};
			applySvgHole(currentHole);
			if (t < 1) {
				holeAnimRaf = requestAnimationFrame(tick);
			} else {
				currentHole = { ...to };
				applySvgHole(currentHole);
				holeAnimRaf = 0;
			}
		};
		holeAnimRaf = requestAnimationFrame(tick);
	};

	const clearReveal = () => {
		if (revealedEl && revealedClasses.length) {
			for (const cls of revealedClasses) revealedEl.classList.remove(cls);
		}
		revealedEl = null;
		revealedClasses = [];
	};

	/** @param {any} step */
	const applyReveal = (step) => {
		clearReveal();
		if (!step || !step.reveal) return;
		if (step.reveal === 'rail') {
			const el = document.getElementById('ariaWsRail');
			if (el) {
				el.classList.add('aria-rail-peek', 'aria-spot-reveal-rail');
				void el.offsetWidth;
				revealedEl = el;
				revealedClasses = ['aria-rail-peek', 'aria-spot-reveal-rail'];
			}
		} else if (step.reveal === 'offset') {
			const el = document.getElementById('lyricOffsetControl');
			if (el) {
				el.classList.add('aria-spot-reveal-offset');
				void el.offsetWidth;
				revealedEl = el;
				revealedClasses = ['aria-spot-reveal-offset'];
			}
		}
	};

	const closeTour = () => {
		if (holeAnimRaf) {
			cancelAnimationFrame(holeAnimRaf);
			holeAnimRaf = 0;
		}
		clearReveal();
		window.removeEventListener('resize', onResize);
		window.removeEventListener('keydown', onKeyDown, true);
		if (overlay.parentNode) overlay.remove();
		if (typeof opts.onComplete === 'function') {
			try { opts.onComplete(); } catch (e) { logCatch(TAG, e); }
		}
	};

	const positionCurrent = (instant = false) => {
		const step = TOUR_STEPS[idx];
		if (!step || !overlay.isConnected) return;
		syncSvgViewport();
		const target = resolveTarget(step);
		const geom = computeHoleGeometry(step, target);
		animateHoleTo(geom, instant);

		const cardRect = card.getBoundingClientRect();
		const cw = cardRect.width || Math.min(362, window.innerWidth - 32);
		const ch = cardRect.height || 236;
		const pos = computeCardPlacement(geom, cw, ch, step.prefer || 'bottom');
		card.style.left = `${pos.left}px`;
		card.style.top = `${pos.top}px`;

		const arrow = /** @type {HTMLElement | null} */ (card.querySelector('.aria-spot-arrow'));
		if (arrow) {
			arrow.setAttribute('data-side', pos.arrowSide);
			arrow.style.left = '';
			arrow.style.top = '';
			if (pos.arrowSide === 'top' || pos.arrowSide === 'bottom') {
				arrow.style.left = `${pos.arrowOffset}px`;
			} else if (pos.arrowSide === 'left' || pos.arrowSide === 'right') {
				arrow.style.top = `${pos.arrowOffset}px`;
			}
		}
	};

	const onResize = () => positionCurrent(true);

	const renderStep = (instantHole = false) => {
		const step = TOUR_STEPS[idx];
		if (!step) return;
		applyReveal(step);
		const en = isEnLang();
		const total = TOUR_STEPS.length;
		const tag = en ? step.tagEn : step.tagZh;
		const title = en ? step.titleEn : step.titleZh;
		const desc = en ? step.descEn : step.descZh;
		const iconSvgHtml = STEP_ICONS[step.icon] || STEP_ICONS.search;
		const kbdHtml = step.kbd ? `<span class="aria-spot-kbd">${esc(step.kbd)}</span>` : '';
		const dotsHtml = TOUR_STEPS.map((s, i) => {
			const cls = i === idx ? 'is-active' : (i < idx ? 'is-done' : '');
			const label = en ? s.titleEn : s.titleZh;
			return `<button type="button" class="aria-spot-dot ${cls}" data-spot-jump="${i}" aria-label="${esc(label)}" title="${esc(label)}"></button>`;
		}).join('');

		card.classList.remove('is-step-anim');
		/* iconSvgHtml 仅来自模块内硬编码静态常量 STEP_ICONS */
		card.innerHTML = `
			<span class="aria-spot-arrow" data-side="none" aria-hidden="true"></span>
			<div class="aria-spot-head">
				<div class="aria-spot-head-left">
					<span class="aria-spot-icon" aria-hidden="true">
						<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${iconSvgHtml}</svg>
					</span>
					<span class="aria-spot-tag">${esc(tag)}</span>
					${kbdHtml}
				</div>
				<div class="aria-spot-head-right">
					<span class="aria-spot-counter">${idx + 1} / ${total}</span>
					<button type="button" class="aria-spot-close" id="ariaSpotCloseBtn" aria-label="${esc(en ? 'Close tour' : '结束引导')}" title="${esc(en ? 'Close tour' : '结束引导')}">
						<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
					</button>
				</div>
			</div>
			<h3 class="aria-spot-title">${esc(title)}</h3>
			<p class="aria-spot-desc">${esc(desc)}</p>
			<div class="aria-spot-dots" role="tablist" aria-label="${esc(en ? 'Tour steps' : '教学步骤')}">${dotsHtml}</div>
			<div class="aria-spot-foot">
				<button type="button" class="aria-spot-btn ghost" id="ariaSpotSkipBtn">${esc(en ? 'Exit' : '跳过教学')}</button>
				<div class="aria-spot-foot-right">
					${idx > 0 ? `<button type="button" class="aria-spot-btn secondary" id="ariaSpotPrevBtn">${esc(en ? 'Back' : '上一步')}</button>` : ''}
					<button type="button" class="aria-spot-btn primary" id="ariaSpotNextBtn">${esc(idx === total - 1 ? (en ? 'Done' : '完成体验') : (en ? 'Next' : '下一步'))}</button>
				</div>
			</div>
		`;
		void card.offsetWidth;
		card.classList.add('is-step-anim');

		card.querySelector('#ariaSpotCloseBtn')?.addEventListener('click', closeTour);
		card.querySelector('#ariaSpotSkipBtn')?.addEventListener('click', closeTour);
		card.querySelector('#ariaSpotPrevBtn')?.addEventListener('click', () => {
			if (idx > 0) { idx--; renderStep(false); }
		});
		card.querySelector('#ariaSpotNextBtn')?.addEventListener('click', () => {
			if (idx < total - 1) { idx++; renderStep(false); }
			else closeTour();
		});
		card.querySelectorAll('[data-spot-jump]').forEach((dotBtn) => {
			dotBtn.addEventListener('click', () => {
				const targetIdx = Number(dotBtn.getAttribute('data-spot-jump'));
				if (Number.isInteger(targetIdx) && targetIdx >= 0 && targetIdx < total && targetIdx !== idx) {
					idx = targetIdx;
					renderStep(false);
				}
			});
		});

		positionCurrent(instantHole);
	};

	/** @param {KeyboardEvent} ev */
	const onKeyDown = (ev) => {
		if (!overlay.isConnected) return;
		if (ev.key === 'Escape') {
			ev.preventDefault();
			ev.stopPropagation();
			closeTour();
		} else if (ev.key === 'ArrowRight' || ev.key === 'Enter') {
			ev.preventDefault();
			ev.stopPropagation();
			if (idx < TOUR_STEPS.length - 1) { idx++; renderStep(false); }
			else closeTour();
		} else if (ev.key === 'ArrowLeft') {
			ev.preventDefault();
			ev.stopPropagation();
			if (idx > 0) { idx--; renderStep(false); }
		}
	};

	/* 点击暗幕非卡片区不误关闭，防止手滑打断教学 */
	overlay.addEventListener('click', (ev) => {
		if (ev.target === overlay || ev.target === svg || ev.target === scrimRect) {
			ev.stopPropagation();
		}
	});

	window.addEventListener('resize', onResize);
	window.addEventListener('keydown', onKeyDown, true);

	renderStep(true);
	return true;
}

export { TOUR_STEPS as SPOTLIGHT_TOUR_STEPS };
