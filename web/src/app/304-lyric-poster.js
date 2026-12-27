/**
 * 304-lyric-poster.js — 歌词海报（需求 2）
 *
 * 「更多」菜单里的入口：把**用户此刻看到的那个画面**（真实歌词模式渲染结果）
 * 加上封面与歌曲信息，合成一张图存到本地。
 *
 * ★★ 与上一版的根本区别：**不再自绘歌词**。上一版画了张"封面 + 歌词 + 歌名"的卡片，
 *    被用户否掉（"不能用现有歌词模式吗"）。现在走真捕获：
 *      ① `core/domSnapshot.js` 把 DOM 真光栅化（真歌词 / 真字体 / 真高亮 / 真背景）；
 *      ② 引擎里的 WebGL 画布（PV/凝彩）由注册的**快照提供者**在「同一任务内
 *         render 后立刻 toDataURL」补上像素（`preserveDrawingBuffer:false` 下这是唯一出路）；
 *      ③ `core/lyricPoster.js` 只做排版：画面当主体 + 同图模糊铺底 + 信息栏。
 *
 * ★ 为什么要抓 `document.body` 再裁到 `.player-container`：
 *   播放器容器**自身背景是透明的**，模糊封面底（`.blur-background` / `.color-overlay` /
 *   `.mv-background`）是它的兄弟层。只抓 `.player-container` 会得到一张"透明底"的图，
 *   贴到深色海报上就丢了 App 原本的氛围 —— 所以抓整页再裁。
 */

import { snapshotElement, cropCanvas, registerCanvasSnapshot, measureCanvas } from '../core/domSnapshot.js';
import { showCtxMenu } from './80-context-menu.js';
import { openOverlay } from '../ui/overlay.js';
import { offerReveal } from '../core/revealPath.js';
import { escapeHtml as esc } from '../utils/formatters.js';
import { translatePhrase } from '../core/i18n.js';
import {
	composePoster, composeStudioPoster, saveBlob, posterFileName,
	POSTER_FRAMES, POSTER_STYLES, POSTER_STUDIO_FRAMES,
	POSTER_DEFAULT_FRAME, posterFrameFor, captureIsRenderable,
	isFullBleedMode, TEXT_SAFE_MODES,
} from '../core/lyricPoster.js';
import { logInfo, logWarn, logCatch } from '../services/log.js';
import { state as appState } from '../infrastructure/state.js';

const TAG = 'lyricPoster';
const tx = (s) => translatePhrase(s);

/** 视图模式 → 海报角标短名（与样式选择器显示名一致） */
const MODE_LABEL = {
	cover: '默认',
	lyrics: '歌词',
	flyin: '飞白',
	wordcloud: '词云',
	pv: '诗境',
	tempera: '版画',
	tunnel: '格律',
	dimension: '穿行',
	jizura: '字缀',
	letterpress: '活字',
	prism: '棱镜',
	astrolabe: '画册',
	vitrail: '琉璃龛',
	focalcut: '镜幕',
	sumi: '浮墨',
	automaton: '机械诗',
	shadowplay: '走马影',
	linebreak: '折行',
	echomap: '回声地图',
	mist: '雾窗',
	weave: '织声',
	hakoniwa: '箱庭',
	voxelium: '方庭',
};

/**
 * 海报上不该出现的界面件（按钮 / 进度条 / 标题栏 / 各种浮层）。
 * ★ 只在这个"克隆体"里隐藏，绝不动真实 DOM —— 用户正在听的界面不能被改。
 */
const HIDE_SELECTORS = [
	'#appTitlebar', '.app-titlebar',
	'.top-action-buttons', '.controls-area', '.bottom-control-bar',
	/* ★★ 歌词行右侧那串时间标记（`00:12` 小胶囊）在海报上是纯噪音 —— 用户点名要去掉。
	   它是 `20-lyrics-render.js` 给每一行挂的 `.line-time`。 */
	'.line-time', '.echo-tools', '.echo-pins', '.echo-index',
	/* 添加到歌单 / 收藏那颗小按钮也很出戏，一起摘掉（只摘海报克隆体，不动真 DOM） */
	'#addToPlaylistBtn', '#favoriteBtn', '.favorite-btn',
	'#mobilePageToggle', '.mobile-lyric-preview', '.mobile-page-toggle',
	'.lyric-offset-control', '.song-source-badge-slot', '.lyrics-empty-state',
	'.audio-rec-body', '.audio-rec-panel', '.sleep-timer-panel',
	'.settings-panel', '.eq-panel', '.view-mode-cards', '.music-drawer',
	'.source-status-list', '.storage-panel', '.storage-panel-host',
	'.ctx-menu', '.aria-dialog', '.aria-dialog-overlay', '.aria-confirm',
	/* ★ 首启引导（OOBE）必须按 **id** 隐藏：它的卡片 class 是 `.aria-oobe-card`，
	   只写 `.aria-oobe` 匹配不到；overlay 更是完全在别的命名空间（实测漏掉它，
	   海报主体整个被语言选择弹窗盖住）。 */
	'#ariaOobeOverlay', '.aria-oobe', '.aria-oobe-card', '.aria-oobe-layout',
	'#welcomeOverlay', '.first-run-guide', '.oobe-overlay',
	'.osd', '.aria-tooltip', '.tooltip', '.aria-toast',
	'.phone-remote-panel', '.diagnostics-panel', '.play-source-panel',
	'.aria-recognize-panel', '.aria-lyric-match', '.aria-artist-page',
	/* 播放队列：右下角那颗圆形把手（`.plm-toggle`）实测会留在海报上，
	   它 `position:fixed; z-index:5050`，不在 `.controls-area` 里，必须单独点名。 */
	'#playlistManagerToggle', '.plm-toggle', '#plmPanel', '.plm-panel', '#plmMask', '.plm-mask',
	/* AI 状态气泡也是 fixed 悬浮件，海报上不需要 */
	'#aiStatusPanel', '.ai-status-panel',
	/* 海报工坊浮层本身（重新抓取画面时必须从克隆体隐藏） */
	'#lyricPosterOverlay', '.lp-studio-overlay',
	/* 滚动浏览歌词时的「回到当前句」悬浮按钮 */
	'#ariaBackToLyricBtn', '.aria-back-to-lyric-btn',
];

/* ★★ 白名单之外的「画面层」：它们挂在 `document.body` 上，不属于 `.player-container`，
   但**是画面本身**。只按 `.player-container` 裁会把它们整层切掉 ——
   用户的投诉「飞入模式海报没有底部图形」就是 `#view-flyin-wireframes` 被切掉造成的
   （`220-shortcuts-viewmode.js:1088` 明确 `document.body.appendChild`）。
   `.blur-background` / `.color-overlay` / `.mv-background` 本来靠负 z 号就能活下来，
   这里再点一次名，是为了规则一旦变化也不会静默丢画面。 */
const VISUAL_LAYERS = [
	'#view-flyin-wireframes', '.view-flyin-wireframes', '.pv-shape-field',
	'.blur-background', '.color-overlay', '.mv-background',
];

/* ============================ 起照前的「布景」 ============================ */

/**
 * 把**克隆体**补到"这一行唱完那一刻"的样子。只动克隆体，真 DOM 一个字节不碰
 * ⇒ 用户不会看到任何闪动。
 *
 * ★★ 为什么飞入模式非补不可：那一模式的可见性完全由运行时逐帧挂的类决定 ——
 *   `.view-flyin .line { opacity:0; visibility:hidden }`，只有 `.line.active` 才显形；
 *   行内 `.word` 也只在唱到那一刻才拿到 `.active`（`57-wordcloud-camera.js` 按
 *   `currentTime` 挨个加）。于是：
 *   · 暂停时 / 抓帧落在两帧之间 → 一行都没有 `.active` ⇒ 海报**整块空白**；
 *   · 即使行是 active 的，没唱到的字 `opacity:0` ⇒ 歌词只剩半句。
 *   两者都不是"海报该有的样子"。这里统一补到"整行已唱完"。
 * ★ 字级微旋转（`rotate(var(--micro-r))`，1.5°/−1°/2°）是逐字内联的 `--micro-*`
 *   自定义属性驱动的，只要字拿到 `.active` 就会生效 —— 这正是"飞入的角度与错落"。
 * @returns {number} 补齐的节点数（诊断用）
 */
const DOM_MODES = new Set(['cover', 'lyrics', 'flyin', 'wordcloud']);
const MANAGED_VIS_MODES = new Set([
	'dimension', 'jizura', 'letterpress', 'prism', 'astrolabe',
	'vitrail', 'focalcut', 'sumi', 'automaton', 'echomap', 'shadowplay', 'linebreak', 'mist', 'weave', 'hakoniwa', 'voxelium',
]);
/* 纯画布直出模式：跳过 SVG foreignObject 序列化，直接 drawImage（单帧 ~15ms） */
const DIRECT_CANVAS_VIS_MODES = new Set(['jizura', 'prism', 'astrolabe', 'vitrail']);

/* 词云海报离屏排布槽位：严格按独立纵带错落分布（零行间碰撞重叠），兼顾紧凑饱满与大字号可读性 */
const WORDCLOUD_POSTER_SLOTS = [
	{ x: 42, y: 34, s: 0.96, r: -1.4, o: 0.78, b: 0.2 },
	{ x: 58, y: 66, s: 0.96, r:  1.3, o: 0.78, b: 0.2 },
	{ x: 60, y: 21, s: 0.88, r:  1.1, o: 0.64, b: 0.4 },
	{ x: 40, y: 79, s: 0.88, r: -1.2, o: 0.64, b: 0.4 },
	{ x: 44, y: 10, s: 0.80, r: -0.8, o: 0.50, b: 0.6 },
	{ x: 56, y: 90, s: 0.80, r:  0.8, o: 0.50, b: 0.6 },
];

const WORDCLOUD_POSTER_SLOTS_TALL = [
	{ x: 46, y: 38, s: 0.96, r: -1.0, o: 0.80, b: 0.2 },
	{ x: 54, y: 62, s: 0.96, r:  1.0, o: 0.80, b: 0.2 },
	{ x: 56, y: 27, s: 0.90, r:  1.2, o: 0.70, b: 0.3 },
	{ x: 44, y: 73, s: 0.90, r: -1.2, o: 0.70, b: 0.3 },
	{ x: 44, y: 17, s: 0.84, r: -0.9, o: 0.58, b: 0.5 },
	{ x: 56, y: 83, s: 0.84, r:  0.9, o: 0.58, b: 0.5 },
	{ x: 54, y:  8, s: 0.78, r:  0.6, o: 0.46, b: 0.7 },
	{ x: 46, y: 92, s: 0.78, r: -0.6, o: 0.46, b: 0.7 },
];

/**
 * 按目标画幅比例计算原生离屏渲染尺寸（与 lyricPoster.layoutFor 1:1 对齐，
 * 彻底告别 16:9 延展/上下模糊黑边，方图/画报/竖图均原生构图渲染）。
 */
function nativeStageSizeFor(frameId, mode, fit) {
	const f = posterFrameFor(frameId || POSTER_DEFAULT_FRAME);
	if (f.id === 'native' || !f.w || !f.h) {
		let aspect = 16 / 10;
		try {
			const pc = typeof document !== 'undefined' ? document.querySelector('.player-container') : null;
			if (pc && pc.clientWidth > 120 && pc.clientHeight > 120) {
				aspect = Math.max(0.65, Math.min(2.2, pc.clientWidth / pc.clientHeight));
			}
		} catch (e) { logCatch(TAG, e); }
		const w = 960;
		const h = Math.max(480, Math.min(960, Math.round(w / aspect)));
		return { w, h };
	}
	const infoH = Math.min(f.infoH, Math.round(f.h * 0.26));
	const availH = Math.max(200, f.h - infoH);
	const fullByMode = isFullBleedMode(mode);
	const effFit = String(fit || 'safe');
	let useFullHeight = fullByMode;
	if (effFit === 'contain') useFullHeight = false;
	else if (effFit === 'cover') useFullHeight = true;
	else if (effFit === 'safe' && TEXT_SAFE_MODES.has(String(mode || ''))) useFullHeight = false;

	const targetW = f.w;
	const targetH = useFullHeight ? f.h : availH;
	/* 预览与离屏渲染使用紧凑逻辑基准；诗境(pv)按 1080 基准保证横排宽句不触发窄屏左裁切 */
	const maxLong = String(mode || '') === 'pv'
		? 1080
		: (f.id === 'story' ? 920 : (f.id === 'portrait' ? 880 : 780));
	const scaleDown = Math.min(1, maxLong / Math.max(targetW, targetH));
	return {
		w: Math.max(360, Math.round(targetW * scaleDown)),
		h: Math.max(360, Math.round(targetH * scaleDown)),
	};
}

const VISUAL_ENGINE_OVERLAY_SELECTORS = [
	'.vis-view-container', '#pvViewContainer', '#temperaViewContainer', '#tunnelViewContainer',
	'.fc-stage', '.sumi-stage', '.auto-stage', '.hako-stage', '.dim-stage',
	'.lp-stage', '.prism-stage', '.astro-stage', '.vitrail-stage', '.jizura-stage',
	'.tunnel-view-container',
].join(', ');

function resolveStageHighlightColor(isLight, effectiveMode, cloneEl) {
	/* 优先遵循本模式自定义高亮色（modeSettings[mode].highlightColor 或离屏宿主的 --highlight-color） */
	try {
		const ms = (typeof globalThis !== 'undefined' && globalThis.appSettings && globalThis.appSettings.modeSettings) || {};
		const modeCfg = (effectiveMode && ms[effectiveMode]) || null;
		const custom = (modeCfg && typeof modeCfg.highlightColor === 'string' && modeCfg.highlightColor.trim())
			|| (cloneEl && cloneEl.style && cloneEl.style.getPropertyValue('--highlight-color').trim())
			|| '';
		if (custom && custom !== 'transparent' && custom !== 'default' && custom !== 'auto') {
			const low = custom.toLowerCase();
			/* 浅色模式下若用户仅留默认纯白，仍退回深墨色防白字撞浅底；自定义彩色直接生效 */
			if (!(isLight && (effectiveMode === 'cover' || effectiveMode === 'lyrics') && (low === '#fff' || low === '#ffffff'))) {
				return custom;
			}
		}
	} catch (e) { logCatch(TAG, e); }
	/* 飞白/词云固定使用深色舞台背景，默认高亮文字为纯白 */
	if (effectiveMode === 'flyin' || effectiveMode === 'wordcloud') {
		return '#ffffff';
	}
	if (isLight) {
		return '#111827';
	}
	try {
		if (typeof document !== 'undefined') {
			const v = getComputedStyle(document.documentElement).getPropertyValue('--highlight-color').trim();
			if (v && v !== 'transparent') return v;
		}
	} catch (e) { logCatch(TAG, e); }
	return '#ffffff';
}

function resolveEffectiveViewMode(pcClone, forcedViewMode) {
	if (forcedViewMode) return String(forcedViewMode);
	if (pcClone && pcClone.classList) {
		for (const m of Object.keys(MODE_LABEL)) {
			if (pcClone.classList.contains(`view-${m}`)) return m;
		}
	}
	return modeKey();
}

function stageForMode(cloneEl, targetLineIndex, forcedViewMode, pinnedSession) {
	if (!cloneEl) return 0;
	let n = 0;
	/* ★ 绝对禁止在 onStaged(cloneEl) 里调用 .remove()！
	   domSnapshot._plan(root, clone) 随后按子节点索引 1:1 同步遍历源树与克隆树；
	   删掉任何一个节点都会导致全树索引错位、样式彻底崩坏。这里一律用 display:none !important 隐藏！ */
	const pcClone = cloneEl.querySelector('.player-container');
	const effectiveMode = resolveEffectiveViewMode(pcClone, forcedViewMode);

	/* 若用户在不切真舞台的前提下预览 DOM 模式（默认/歌词/飞白/词云），在克隆体中就地切换 view-* 类并恢复歌词层 */
	if (pcClone && forcedViewMode && DOM_MODES.has(forcedViewMode)) {
		for (const cls of Array.from(pcClone.classList)) {
			if (cls.startsWith('view-')) pcClone.classList.remove(cls);
		}
		pcClone.classList.add(`view-${forcedViewMode}`);
		for (const visNode of pcClone.querySelectorAll(VISUAL_ENGINE_OVERLAY_SELECTORS)) {
			visNode.style.setProperty('display', 'none', 'important');
			n++;
		}
		const laWrap = pcClone.querySelector('.lyrics-area-wrapper');
		if (laWrap) {
			laWrap.style.setProperty('display', 'flex', 'important');
			laWrap.style.setProperty('visibility', 'visible', 'important');
			laWrap.style.setProperty('opacity', '1', 'important');
			if (forcedViewMode !== 'cover') {
				laWrap.style.setProperty('position', 'absolute', 'important');
				laWrap.style.setProperty('inset', '0', 'important');
				laWrap.style.setProperty('flex', '1 1 100%', 'important');
				laWrap.style.setProperty('width', '100%', 'important');
				laWrap.style.setProperty('max-width', 'none', 'important');
				laWrap.style.setProperty('height', '100%', 'important');
				laWrap.style.setProperty('margin', '0', 'important');
				laWrap.style.setProperty('padding', '0', 'important');
			}
		}
		const lcWrap = pcClone.querySelector('.lyrics-container');
		if (lcWrap) {
			lcWrap.style.setProperty('display', 'block', 'important');
			lcWrap.style.setProperty('visibility', 'visible', 'important');
			lcWrap.style.setProperty('opacity', '1', 'important');
		}
		const ctrlWrap = pcClone.querySelector('.player-controls-wrapper');
		if (ctrlWrap) {
			if (forcedViewMode === 'cover') {
				ctrlWrap.style.setProperty('display', 'flex', 'important');
				ctrlWrap.style.setProperty('visibility', 'visible', 'important');
				ctrlWrap.style.setProperty('opacity', '1', 'important');
			} else {
				ctrlWrap.style.setProperty('display', 'none', 'important');
			}
		}
		/* 浅色外观下预览飞白/词云（暗色舞台白字）：补一层柔和深色渐变底幕确保白字高对比清晰可读 */
		if (forcedViewMode === 'flyin' || forcedViewMode === 'wordcloud') {
			pcClone.style.setProperty('background', 'radial-gradient(ellipse at 50% 45%, rgba(22, 26, 44, 0.88) 0%, rgba(10, 12, 20, 0.96) 100%)', 'important');
		}
		n++;
	}

	/* view-cover 克隆体隐藏空白封面占位层与控件区，让左栏卡片自然贴合封面+歌名（避免控件隐藏后卡片下半截留大块空白） */
	if (pcClone && effectiveMode === 'cover') {
		for (const sel of ['.controls-area', '#addToPlaylistBtn', '#favoriteBtn', '.favorite-btn', '.song-source-badge-slot', '.mobile-lyric-preview']) {
			for (const node of pcClone.querySelectorAll(sel)) {
				node.style.setProperty('display', 'none', 'important');
				n++;
			}
		}
		for (const cov of pcClone.querySelectorAll('.cover-area .song-cover')) {
			const hasSrc = Boolean(cov.getAttribute('src'));
			const op = Number(cov.style.opacity === '' ? 1 : cov.style.opacity);
			if (!hasSrc || op < 0.05) {
				cov.style.setProperty('display', 'none', 'important');
				n++;
			}
		}
		const ctrlWrap = pcClone.querySelector('.player-controls-wrapper');
		if (ctrlWrap) {
			ctrlWrap.style.setProperty('justify-content', 'center', 'important');
			ctrlWrap.style.setProperty('height', 'auto', 'important');
			ctrlWrap.style.setProperty('gap', '14px', 'important');
		}
		const infoBox = pcClone.querySelector('.song-info-container');
		if (infoBox) {
			infoBox.style.setProperty('margin-bottom', '0', 'important');
		}
	}

	const allLrc = (pinnedSession && Array.isArray(pinnedSession.rawLyrics))
		? pinnedSession.rawLyrics
		: (Array.isArray(globalThis.lyrics) ? globalThis.lyrics : []);
	const targetIdx = (Number.isInteger(targetLineIndex) && targetLineIndex >= 0 && targetLineIndex < allLrc.length)
		? targetLineIndex
		: Number(globalThis.activeLineIndex);
	const targetObj = (Number.isInteger(targetIdx) && targetIdx >= 0 && allLrc[targetIdx]) ? allLrc[targetIdx] : null;
	const transAreas = Array.from(cloneEl.querySelectorAll('.flyin-translation-area, .tunnel-translation-area'));
	for (const transArea of transAreas) {
		try {
			if (targetObj) {
				const lyCfg = (globalThis.appSettings && globalThis.appSettings.lyrics) || {};
				const showTrans = lyCfg.showTranslation !== false;
				const showRoma = lyCfg.showRomaji !== false;
				const tEl = transArea.querySelector('#flyinTranslation, .flyin-translation-text');
				const rEl = transArea.querySelector('#flyinRomaji, .flyin-romaji-text');
				const rawT = String(targetObj.translation || '').trim();
				const rawR = String(targetObj.romaji || '').trim();
				if (tEl) tEl.textContent = (showTrans && rawT && rawT !== '//') ? rawT : '';
				if (rEl) rEl.textContent = (showRoma && rawR) ? rawR : '';
			}
			if ((transArea.textContent || '').trim()) {
				transArea.style.setProperty('bottom', '34px', 'important');
				transArea.style.setProperty('left', '50%', 'important');
				transArea.style.setProperty('transform', 'translateX(-50%)', 'important');
				transArea.style.setProperty('width', '88%', 'important');
				transArea.style.setProperty('text-align', 'center', 'important');
				transArea.style.setProperty('text-shadow', '0 2px 10px rgba(0, 0, 0, 0.85), 0 0 3px rgba(0, 0, 0, 0.65)', 'important');
				const tText = transArea.querySelector('#flyinTranslation, .flyin-translation-text');
				if (tText) {
					tText.style.setProperty('text-align', 'center', 'important');
					tText.style.setProperty('color', 'rgba(255, 255, 255, 0.84)', 'important');
					tText.style.setProperty('font-size', '16px', 'important');
				}
				const rText = transArea.querySelector('#flyinRomaji, .flyin-romaji-text');
				if (rText) {
					rText.style.setProperty('text-align', 'center', 'important');
					rText.style.setProperty('color', 'rgba(255, 255, 255, 0.66)', 'important');
				}
				if (effectiveMode === 'flyin' || effectiveMode === 'wordcloud') {
					transArea.style.setProperty('display', 'block', 'important');
				}
				transArea.style.setProperty('opacity', '1', 'important');
				transArea.style.setProperty('visibility', 'visible', 'important');
				n++;
			}
		} catch (e) { logCatch(TAG, e); }
	}

	/* 穿行模式（view-dimension）：Chromium SVG foreignObject 对深层 CSS 3D translate3d(-4200px) 容易裁丢文字，
	   克隆体中把 .dim-lyric-stage 拍平为居中 2D 舞台，清晰保留当前高亮句、上下淡化邻句、流体背景画布与 3D 粒子画布。 */
	if (pcClone && effectiveMode === 'dimension') {
		const dimStage = pcClone.querySelector('.dim-lyric-stage');
		if (dimStage) {
			dimStage.style.setProperty('transform', 'none', 'important');
			dimStage.style.setProperty('transform-style', 'flat', 'important');
			dimStage.style.setProperty('display', 'flex', 'important');
			dimStage.style.setProperty('flex-direction', 'column', 'important');
			dimStage.style.setProperty('align-items', 'center', 'important');
			dimStage.style.setProperty('justify-content', 'center', 'important');
			dimStage.style.setProperty('gap', '20px', 'important');
			const dimLines = Array.from(dimStage.querySelectorAll('.dim-line'));
			const activeDim = dimLines.find((d) => d.classList.contains('dim-line-active')) || dimLines[0] || null;
			const activePos = activeDim ? dimLines.indexOf(activeDim) : -1;
			for (let i = 0; i < dimLines.length; i++) {
				const dl = dimLines[i];
				const isAct = i === activePos;
				const isNear = activePos >= 0 && Math.abs(i - activePos) === 1;
				if (isAct) {
					dl.style.setProperty('position', 'relative', 'important');
					dl.style.setProperty('display', 'flex', 'important');
					dl.style.setProperty('transform', 'none', 'important');
					dl.style.setProperty('transform-style', 'flat', 'important');
					dl.style.setProperty('opacity', '1', 'important');
					dl.style.setProperty('filter', 'none', 'important');
					for (const ch of dl.querySelectorAll('.dim-char, .dim-word')) {
						ch.classList.add('active', 'sung');
						ch.style.setProperty('opacity', '1', 'important');
					}
					n++;
				} else if (isNear) {
					dl.style.setProperty('position', 'relative', 'important');
					dl.style.setProperty('display', 'flex', 'important');
					dl.style.setProperty('transform', 'scale(0.76)', 'important');
					dl.style.setProperty('transform-style', 'flat', 'important');
					dl.style.setProperty('opacity', '0.36', 'important');
					dl.style.setProperty('filter', 'blur(2px)', 'important');
					n++;
				} else {
					dl.style.setProperty('display', 'none', 'important');
				}
			}
		}
	}

	const lines = Array.from(cloneEl.querySelectorAll('.line'));
	if (!lines.length) return n;
	let line = null;
	let focusedPos = -1;
	if (Number.isInteger(targetLineIndex) && targetLineIndex >= 0) {
		for (let i = 0; i < lines.length; i++) {
			const di = Number(lines[i].getAttribute('data-index'));
			if (Number.isInteger(di) && di === targetLineIndex) {
				focusedPos = i;
				break;
			}
		}
		if (focusedPos < 0 && targetLineIndex < lines.length) focusedPos = targetLineIndex;
		for (const l of lines) l.classList.remove('active');
		if (focusedPos >= 0 && lines[focusedPos]) {
			line = lines[focusedPos];
			line.classList.add('active');
		}
	} else {
		focusedPos = lines.findIndex((l) => l.classList.contains('active'));
		if (focusedPos >= 0) line = lines[focusedPos];
	}
	if (!line) {
		/* 没人在唱（暂停/空闲）：退回"当前行"，再退回第一行 —— 总比整张空白强 */
		const idx = Number(globalThis.activeLineIndex);
		focusedPos = (Number.isFinite(idx) && idx >= 0 && idx < lines.length) ? idx : 0;
		line = lines[focusedPos];
		if (!line) return n;
		line.classList.add('active');
	}
	n++;

	/* 先清理非聚焦行残留的高亮状态，确保只有选中的目标金句处于明亮高亮态 */
	for (let i = 0; i < lines.length; i++) {
		if (i === focusedPos) continue;
		const other = lines[i];
		other.classList.remove('active');
		for (const ow of other.querySelectorAll('.word')) {
			ow.classList.remove('active', 'word-done');
		}
		for (const oh of other.querySelectorAll('.word-highlight')) {
			oh.classList.remove('done', 'active');
			oh.style.setProperty('--reveal', '0%');
			oh.style.setProperty('display', 'none', 'important');
		}
	}

	const isLight = isLightStageMode(effectiveMode);
	const highlightColor = resolveStageHighlightColor(isLight, effectiveMode, cloneEl);

	/* ★★★ 默认模式（view-cover）与纯歌词模式（view-lyrics）：重算克隆体居中排版与清晰阶梯 */
	if (pcClone && (effectiveMode === 'cover' || effectiveMode === 'lyrics') && focusedPos >= 0) {
		try {
			const lc = pcClone.querySelector('.lyrics-container');
			const scroller = pcClone.querySelector('#lyricsScroll, .lyrics-scroll, .scroll-container');
			if (scroller) {
				scroller.style.setProperty('transform', 'none', 'important');
				scroller.style.setProperty('top', '0px', 'important');
			}
			const vh = (lc && lc.clientHeight > 80) ? lc.clientHeight : ((pcClone.clientHeight || 800) * 0.84);
			const centerY = vh * 0.5;
			const winRadius = 8;
			const fromIdx = Math.max(0, focusedPos - winRadius);
			const toIdx = Math.min(lines.length - 1, focusedPos + winRadius);
			const heights = new Map();
			for (let i = 0; i < lines.length; i++) {
				const el = lines[i];
				el.style.position = 'absolute';
				el.style.left = '0px';
				el.style.top = '0px';
				el.style.width = '100%';
				const inWin = i >= fromIdx && i <= toIdx;
				if (inWin) {
					el.classList.remove('line-placeholder');
					delete el.dataset.virtual;
					el.style.setProperty('display', 'block', 'important');
					el.style.setProperty('visibility', 'visible', 'important');
					for (const sub of el.querySelectorAll('.lrc-original, .lrc-translation, .lrc-romaji')) {
						if (sub.style.visibility) sub.style.visibility = '';
					}
					const h = el.offsetHeight || el.getBoundingClientRect().height || 52;
					heights.set(i, Math.max(36, h));
				} else {
					el.classList.add('line-placeholder');
					el.dataset.virtual = 'true';
					el.style.setProperty('visibility', 'hidden', 'important');
					el.style.setProperty('display', 'none', 'important');
				}
			}
			const gap = 22;
			const yCenters = new Map();
			yCenters.set(focusedPos, centerY);
			let accUp = centerY - (heights.get(focusedPos) || 52) / 2;
			for (let i = focusedPos - 1; i >= fromIdx; i--) {
				const h = heights.get(i) || 52;
				accUp -= gap + h / 2;
				yCenters.set(i, accUp);
				accUp -= h / 2;
			}
			let accDn = centerY + (heights.get(focusedPos) || 52) / 2;
			for (let i = focusedPos + 1; i <= toIdx; i++) {
				const h = heights.get(i) || 52;
				accDn += gap + h / 2;
				yCenters.set(i, accDn);
				accDn += h / 2;
			}
			for (let i = fromIdx; i <= toIdx; i++) {
				const el = lines[i];
				const dist = Math.abs(i - focusedPos);
				const level = Math.min(dist, 8);
				const h = heights.get(i) || 52;
				const cy = yCenters.get(i) ?? centerY;
				/* 隐藏上下边缘会被半字裁切的邻行，避免底栏上方露出半截残字 */
				if (dist > 0 && ((cy - h / 2) < 10 || (cy + h / 2) > (vh - 14))) {
					el.style.setProperty('display', 'none', 'important');
					el.style.setProperty('opacity', '0', 'important');
					continue;
				}
				el.dataset.blur = String(level);
				el.classList.remove('blur-d0', 'blur-d1', 'blur-d2', 'blur-d3', 'blur-d4', 'blur-d5', 'blur-d6', 'blur-d7', 'blur-d8');
				el.classList.add(`blur-d${level}`);
				const sc = dist === 0 ? 1.04 : Math.max(0.92, 1 - dist * 0.02);
				el.style.setProperty('width', '96%', 'important');
				el.style.setProperty('transition', 'none', 'important');
				el.style.setProperty('transform', `translate3d(0, ${(cy - h / 2).toFixed(2)}px, 0) scale(${sc.toFixed(3)})`, 'important');
				const oLine = el.querySelector('.lrc-original');
				if (oLine) {
					oLine.style.setProperty('text-wrap', 'balance', 'important');
					if (dist === 0 && (oLine.textContent || '').trim().length <= 10) {
						oLine.style.setProperty('white-space', 'nowrap', 'important');
					}
				}
				if (dist === 0) {
					el.style.setProperty('opacity', '1', 'important');
					el.style.setProperty('filter', 'none', 'important');
				} else {
					const op = isLight ? Math.max(0.42, 0.88 - dist * 0.1) : Math.max(0.22, 0.52 - dist * 0.08);
					el.style.setProperty('opacity', op.toFixed(3), 'important');
				}
				n++;
			}
		} catch (e) { logCatch(TAG, e); }
	} else if (pcClone && effectiveMode === 'flyin') {
		/* ★★★ 飞白模式（view-flyin）：禁用 0.5s 淡入过渡，精准居中展示目标句与字级错落倾角 */
		const scroller = pcClone.querySelector('#lyricsScroll, .lyrics-scroll, .scroll-container');
		if (scroller) {
			scroller.style.setProperty('transform', 'none', 'important');
			scroller.style.setProperty('transition', 'none', 'important');
			scroller.style.setProperty('position', 'absolute', 'important');
			scroller.style.setProperty('inset', '0', 'important');
			scroller.style.setProperty('width', '100%', 'important');
			scroller.style.setProperty('height', '100%', 'important');
			scroller.style.setProperty('display', 'flex', 'important');
			scroller.style.setProperty('align-items', 'center', 'important');
			scroller.style.setProperty('justify-content', 'center', 'important');
		}
		for (let i = 0; i < lines.length; i++) {
			const el = lines[i];
			if (i !== focusedPos) {
				el.style.setProperty('display', 'none', 'important');
				el.style.setProperty('opacity', '0', 'important');
				el.style.setProperty('visibility', 'hidden', 'important');
			}
		}
		line.classList.remove('line-placeholder');
		delete line.dataset.virtual;
		line.style.setProperty('display', 'block', 'important');
		line.style.setProperty('position', 'absolute', 'important');
		line.style.setProperty('top', '50%', 'important');
		line.style.setProperty('left', '50%', 'important');
		line.style.setProperty('width', '90%', 'important');
		line.style.setProperty('max-width', '1120px', 'important');
		line.style.setProperty('transform', 'translate(-50%, -50%)', 'important');
		line.style.setProperty('text-align', 'center', 'important');
		line.style.setProperty('opacity', '1', 'important');
		line.style.setProperty('visibility', 'visible', 'important');
		line.style.setProperty('filter', 'none', 'important');
		line.style.setProperty('transition', 'none', 'important');
		const origEl = line.querySelector('.lrc-original');
		if (origEl) {
			const txtLen = (origEl.textContent || '').trim().length;
			const targetPx = txtLen > 24 ? 36 : (txtLen > 14 ? 44 : 52);
			origEl.style.setProperty('font-size', `${targetPx}px`, 'important');
			origEl.style.setProperty('line-height', '1.32', 'important');
			origEl.style.setProperty('text-align', 'center', 'important');
			origEl.style.setProperty('opacity', '1', 'important');
			origEl.style.setProperty('visibility', 'visible', 'important');
			origEl.style.setProperty('animation', 'none', 'important');
		}
		for (const sub of line.querySelectorAll('.lrc-translation, .lrc-romaji')) {
			sub.style.setProperty('text-align', 'center', 'important');
			sub.style.setProperty('color', 'rgba(255, 255, 255, 0.80)', 'important');
			sub.style.setProperty('-webkit-text-fill-color', 'rgba(255, 255, 255, 0.80)', 'important');
		}
		const wc = line.querySelector('.words-container');
		if (wc) {
			wc.style.setProperty('display', 'flex', 'important');
			wc.style.setProperty('flex-wrap', 'wrap', 'important');
			wc.style.setProperty('justify-content', 'center', 'important');
			wc.style.setProperty('align-items', 'center', 'important');
		}
		const flyWords = Array.from(line.querySelectorAll('.word'));
		for (let wi = 0; wi < flyWords.length; wi++) {
			const w = flyWords[wi];
			const curRot = w.style.getPropertyValue('--micro-r') || `${(((wi % 3) - 1) * 1.4).toFixed(1)}deg`;
			const curY = w.style.getPropertyValue('--micro-y') || `${((wi % 2 === 0 ? -1 : 1) * 1.5).toFixed(1)}px`;
			const curS = w.style.getPropertyValue('--micro-s') || '1';
			w.style.setProperty('transition', 'none', 'important');
			w.style.setProperty('transform', `scale(${curS}) rotate(${curRot}) translateY(${curY})`, 'important');
		}
		n++;
	} else if (pcClone && effectiveMode === 'wordcloud') {
		/* ★★★ 词云模式（view-wordcloud）：以选中金句为视觉中心，邻近句按防重叠槽位错落分布，彻底杜绝挤成一团 */
		const scroller = pcClone.querySelector('#lyricsScroll, .lyrics-scroll, .scroll-container');
		if (scroller) {
			scroller.style.setProperty('position', 'relative', 'important');
			scroller.style.setProperty('inset', '0', 'important');
			scroller.style.setProperty('width', '100%', 'important');
			scroller.style.setProperty('height', '100%', 'important');
			scroller.style.setProperty('transform', 'none', 'important');
			scroller.style.setProperty('transition', 'none', 'important');
			scroller.style.setProperty('overflow', 'hidden', 'important');
		}
		const wcZoom = pcClone.querySelector('#wcZoom, .wc-zoom');
		if (wcZoom) {
			wcZoom.style.setProperty('position', 'relative', 'important');
			wcZoom.style.setProperty('width', '100%', 'important');
			wcZoom.style.setProperty('height', '100%', 'important');
			wcZoom.style.setProperty('transform', 'none', 'important');
		}
		for (let i = 0; i < lines.length; i++) {
			lines[i].style.setProperty('display', 'none', 'important');
			lines[i].style.setProperty('visibility', 'hidden', 'important');
		}
		/* 聚焦句居中放大高亮 */
		line.classList.remove('line-placeholder');
		delete line.dataset.virtual;
		line.style.setProperty('display', 'block', 'important');
		line.style.setProperty('position', 'absolute', 'important');
		line.style.setProperty('left', '50%', 'important');
		line.style.setProperty('top', '50%', 'important');
		line.style.setProperty('width', 'auto', 'important');
		line.style.setProperty('max-width', '84%', 'important');
		line.style.setProperty('transform', 'translate(-50%, -50%) scale(1.14)', 'important');
		line.style.setProperty('text-align', 'center', 'important');
		line.style.setProperty('z-index', '20', 'important');
		line.style.setProperty('opacity', '1', 'important');
		line.style.setProperty('visibility', 'visible', 'important');
		line.style.setProperty('filter', 'none', 'important');
		line.style.setProperty('transition', 'none', 'important');
		const focOrig = line.querySelector('.lrc-original');
		const stageW = (pcClone.clientWidth || _offscreenStage.width || 780);
		const stageH = (pcClone.clientHeight || _offscreenStage.height || 640);
		const isTallStage = stageH > stageW * 1.12;
		const focLen = (focOrig?.textContent || '').trim().length;
		const heroPx = Math.round(Math.max(28, Math.min(48, (stageW / Math.max(9, Math.min(18, focLen))) * (isTallStage ? 0.78 : 0.86))));
		line.style.setProperty('max-width', isTallStage ? '90%' : '88%', 'important');
		line.style.setProperty('transform', 'translate(-50%, -50%) scale(1.08)', 'important');
		if (focOrig) {
			focOrig.style.setProperty('text-align', 'center', 'important');
			focOrig.style.setProperty('font-size', `${heroPx}px`, 'important');
			focOrig.style.setProperty('line-height', '1.26', 'important');
			focOrig.style.setProperty('text-wrap', 'balance', 'important');
			focOrig.style.setProperty('white-space', focLen <= 12 ? 'nowrap' : 'normal', 'important');
		}
		for (const sub of line.querySelectorAll('.lrc-translation, .lrc-romaji')) {
			sub.style.setProperty('text-align', 'center', 'important');
			sub.style.setProperty('color', 'rgba(255, 255, 255, 0.80)', 'important');
			sub.style.setProperty('-webkit-text-fill-color', 'rgba(255, 255, 255, 0.80)', 'important');
			sub.style.setProperty('font-size', `${Math.max(14, Math.round(heroPx * 0.36))}px`, 'important');
		}
		/* 周围按严格防重叠纵带错落排布（每带仅一行，彻底杜绝字行相撞） */
		const slotTable = isTallStage ? WORDCLOUD_POSTER_SLOTS_TALL : WORDCLOUD_POSTER_SLOTS;
		const neighborOffsets = [-1, 1, -2, 2, -3, 3, -4, 4];
		const baseSubPx = Math.round(Math.max(20, Math.min(26, stageW * 0.032)));
		let slotIdx = 0;
		for (const off of neighborOffsets) {
			if (slotIdx >= slotTable.length) break;
			const idx = focusedPos + off;
			if (idx < 0 || idx >= lines.length) continue;
			const nl = lines[idx];
			const slot = slotTable[slotIdx++];
			nl.classList.remove('line-placeholder');
			delete nl.dataset.virtual;
			nl.style.setProperty('display', 'block', 'important');
			nl.style.setProperty('position', 'absolute', 'important');
			nl.style.setProperty('left', `${slot.x}%`, 'important');
			nl.style.setProperty('top', `${slot.y}%`, 'important');
			nl.style.setProperty('width', 'auto', 'important');
			nl.style.setProperty('max-width', isTallStage ? '84%' : '76%', 'important');
			nl.style.setProperty('transform', `translate(-50%, -50%) scale(${slot.s}) rotate(${slot.r}deg)`, 'important');
			nl.style.setProperty('text-align', 'center', 'important');
			nl.style.setProperty('z-index', '5', 'important');
			nl.style.setProperty('opacity', String(slot.o), 'important');
			nl.style.setProperty('visibility', 'visible', 'important');
			nl.style.setProperty('filter', `blur(${slot.b}px)`, 'important');
			nl.style.setProperty('transition', 'none', 'important');
			nl.style.setProperty('white-space', 'nowrap', 'important');
			nl.style.setProperty('overflow', 'hidden', 'important');
			const nOrig = nl.querySelector('.lrc-original');
			if (nOrig) {
				nOrig.style.setProperty('font-size', `${baseSubPx}px`, 'important');
				nOrig.style.setProperty('white-space', 'nowrap', 'important');
				nOrig.style.setProperty('text-overflow', 'ellipsis', 'important');
				nOrig.style.setProperty('overflow', 'hidden', 'important');
				nOrig.style.setProperty('color', '#e8eef8', 'important');
				for (const nw of nOrig.querySelectorAll('.word')) {
					nw.style.setProperty('color', '#e8eef8', 'important');
					nw.style.setProperty('-webkit-text-fill-color', '#e8eef8', 'important');
					nw.style.setProperty('background-image', 'none', 'important');
				}
			}
			for (const sub of nl.querySelectorAll('.lrc-translation, .lrc-romaji')) {
				sub.style.setProperty('display', 'none', 'important');
			}
		}
		n++;
	}

	/* ★★★ 统一把聚焦金句补到「整句 100% 锐利高亮」：
	   base.css 的 .word-highlight 用 mask-image + --reveal(0%) 遮罩，SVG foreignObject
	   里 mask-image + CSS 变量极易失真或留暗带（挑选金句后高亮丢失的真根因）。
	   这里直接撤除 mask 遮罩、写入 --reveal:300% 并把高亮色落到实色，无论逐字还是逐行歌词都 100% 高亮！ */
	line.style.setProperty('opacity', '1', 'important');
	line.style.setProperty('visibility', 'visible', 'important');
	line.style.setProperty('filter', 'none', 'important');

	const words = Array.from(line.querySelectorAll('.word'));
	if (words.length) {
		const fallbackAccent = currentAccent() || highlightColor;
		const iframeWin = line.ownerDocument && line.ownerDocument.defaultView;
		for (const w of words) {
			/* 静态海报快照不需要 .word-done 触发 aiAnalyzer 的 `span:last-child { opacity:0 !important }`，
			   也不需要双层 .word-highlight + mask-image 叠画；直接让真实文档流字形 span:last-child
			   以实色 + 情感光晕 100% 锐利呈现，彻底杜绝情感词在 SVG foreignObject 中变透明空洞！ */
			w.classList.add('active');
			w.classList.remove('word-done');
			w.style.setProperty('opacity', '1', 'important');
			w.style.setProperty('visibility', 'visible', 'important');
			w.style.setProperty('transition', 'none', 'important');
			const isEmo = w.classList.contains('word-emotion');
			let emoCol = highlightColor;
			if (isEmo) {
				let rawEmo = (w.style.getPropertyValue('--emotion-color') || '').trim();
				if (!rawEmo && iframeWin && typeof iframeWin.getComputedStyle === 'function') {
					try { rawEmo = iframeWin.getComputedStyle(w).getPropertyValue('--emotion-color').trim(); } catch (e) { logCatch(TAG, e); }
				}
				emoCol = (rawEmo && rawEmo !== 'transparent') ? rawEmo : fallbackAccent;
			}
			w.style.setProperty('color', emoCol, 'important');
			w.style.setProperty('-webkit-text-fill-color', emoCol, 'important');
			w.style.setProperty('background-image', 'none', 'important');
			w.style.setProperty('-webkit-background-clip', 'border-box', 'important');
			w.style.setProperty('background-clip', 'border-box', 'important');
			for (const childSpan of w.querySelectorAll('span')) {
				if (childSpan.classList.contains('word-highlight')) {
					childSpan.style.setProperty('display', 'none', 'important');
				} else {
					childSpan.style.setProperty('opacity', '1', 'important');
					childSpan.style.setProperty('visibility', 'visible', 'important');
					childSpan.style.setProperty('color', emoCol, 'important');
					childSpan.style.setProperty('-webkit-text-fill-color', emoCol, 'important');
					childSpan.style.setProperty('background-image', 'none', 'important');
					childSpan.style.setProperty('-webkit-background-clip', 'border-box', 'important');
					childSpan.style.setProperty('background-clip', 'border-box', 'important');
					if (isEmo) {
						childSpan.style.setProperty('text-shadow', `0 0 10px ${emoCol}`, 'important');
					}
				}
				n++;
			}
		}
	} else {
		const orig = line.querySelector('.lrc-original');
		if (orig) {
			orig.style.setProperty('opacity', '1', 'important');
			orig.style.setProperty('visibility', 'visible', 'important');
			orig.style.setProperty('color', highlightColor, 'important');
			n++;
		}
	}
	return n;
}

/* ============================ WebGL 画布快照提供者 ============================ */

/**
 * ★ `preserveDrawingBuffer:false` 的 WebGL 画布，`toDataURL()` 拿到的永远是空帧。
 *   唯一的路子是：**在同一个任务里**先同步 `render()` 再立刻 `toDataURL()`（中间不能有 await）。
 *   这里给 PV（SonnetEngine）与凝彩（TemperaPixiRuntime）各挂一个提供者。
 */
let _providersReady = false;
let _stageSonnetFn = null;
let _stageSonnetEngineFn = null;
let _createDetachedSonnetFn = null;
let _stageTemperaFn = null;
let _createDetachedTemperaFn = null;

/** 离屏隔离海报舞台状态（保证海报工坊切任何模式都 0 触碰用户真实 .player-container） */
const _offscreenStage = {
	wrap: null,
	host: null,
	pc: null,
	mode: null,
	songKey: '',
	visManager: null,
	sonnetEngine: null,
	temperaHandle: null,
	tunnelEngine: null,
	width: 1200,
	height: 750,
};

function renderCanvasFromVisInst(inst, cv) {
	if (!inst || inst._destroyed) return null;
	const matchCv = (inst._canvas && inst._canvas === cv)
		|| (inst.canvas && inst.canvas === cv)
		|| (inst.viewContainer && inst.viewContainer.contains(cv));
	if (!matchCv) return null;
	try {
		if (typeof inst._renderCurrentFrame === 'function') {
			inst._renderCurrentFrame(typeof performance !== 'undefined' ? performance.now() : 0);
		} else if (inst._renderer && typeof inst._renderer.render === 'function' && inst._renderer.render.length === 0) {
			inst._renderer.render();
		} else {
			return null;
		}
		return cv.toDataURL('image/png');
	} catch (e) { logCatch(TAG, e); return null; }
}

async function ensureCanvasProviders() {
	if (_providersReady) return;
	_providersReady = true;
	try {
		const sonnet = await import('../core/visualizers/sonnet/sonnetMode.js');
		if (typeof sonnet.stageSonnetForPoster === 'function') _stageSonnetFn = sonnet.stageSonnetForPoster;
		if (typeof sonnet.stageSonnetEngineForPoster === 'function') _stageSonnetEngineFn = sonnet.stageSonnetEngineForPoster;
		if (typeof sonnet.createDetachedSonnetEngine === 'function') _createDetachedSonnetFn = sonnet.createDetachedSonnetEngine;
		registerCanvasSnapshot((cv) => {
			const liveEng = typeof sonnet.getSonnetEngine === 'function' ? sonnet.getSonnetEngine() : null;
			const offEng = _offscreenStage.sonnetEngine;
			const eng = (offEng && offEng.app && offEng.app.canvas === cv)
				? offEng
				: ((liveEng && liveEng.app && liveEng.app.canvas === cv) ? liveEng : null);
			const app = eng && eng.app;
			if (!app || !app.canvas || app.canvas !== cv || !app.renderer) return null;
			try {
				app.renderer.render(app.stage);
				return cv.toDataURL('image/png');
			} catch (e) { logCatch(TAG, e); return null; }
		});
	} catch (e) { logCatch(TAG, e); }
	try {
		const tempera = await import('../core/visualizers/tempera/temperaMode.js');
		if (typeof tempera.stageTemperaForPoster === 'function') _stageTemperaFn = tempera.stageTemperaForPoster;
		if (typeof tempera.createDetachedTemperaRuntime === 'function') _createDetachedTemperaFn = tempera.createDetachedTemperaRuntime;
		registerCanvasSnapshot((cv) => {
			const liveRt = typeof tempera.getTemperaRuntime === 'function' ? tempera.getTemperaRuntime() : null;
			const offRt = _offscreenStage.temperaHandle && _offscreenStage.temperaHandle.runtime;
			const rt = (offRt && offRt.app && offRt.app.canvas === cv)
				? offRt
				: ((liveRt && liveRt.app && liveRt.app.canvas === cv) ? liveRt : null);
			const app = rt && rt.app;
			if (!app || !app.canvas || app.canvas !== cv || !app.renderer) return null;
			try {
				app.renderer.render(app.stage);
				return cv.toDataURL('image/png');
			} catch (e) { logCatch(TAG, e); return null; }
		});
	} catch (e) { logCatch(TAG, e); }
	try {
		registerCanvasSnapshot((cv) => {
			const offInst = _offscreenStage.visManager && _offscreenStage.visManager.activeInstance;
			const offHit = renderCanvasFromVisInst(offInst, cv);
			if (offHit) return offHit;
			const vm = typeof globalThis !== 'undefined' ? globalThis.mainVisManager : null;
			const liveInst = vm && vm.activeInstance;
			return renderCanvasFromVisInst(liveInst, cv);
		});
	} catch (e) { logCatch(TAG, e); }
}

/* ============================ 状态读取 ============================ */

function hint(msg) {
	try {
		const A = typeof window !== 'undefined' ? window.Aria : null;
		if (A && typeof A.showHint === 'function') { A.showHint(msg); return; }
	} catch (e) { logCatch(TAG, e); }
	logInfo(TAG, msg);
}

function currentAccent() {
	try {
		const v = getComputedStyle(document.documentElement).getPropertyValue('--aria-accent').trim();
		if (v) return v;
	} catch (e) { logCatch(TAG, e); }
	const p = (typeof window !== 'undefined' && window.coverPalette) || null;
	return (p && p.accent) || '#E8BE6A';
}

function currentSong() {
	const s = (typeof globalThis !== 'undefined' && globalThis.currentSongData) || null;
	if (!s) return null;
	return {
		title: s.title || s.name || s.song || '',
		artist: s.artist || s.singer || '',
		album: s.album || '',
		cover: s.cover || '',
	};
}

function currentCoverUrl(song) {
	if (song && song.cover) return song.cover;
	if (typeof document === 'undefined') return '';
	const c1 = document.getElementById('songCover');
	const c2 = document.getElementById('songCover2');
	const isVisible = (node) => {
		if (!node || !(node.currentSrc || node.src)) return false;
		if (node.style && node.style.opacity === '0') return false;
		try {
			return Number(getComputedStyle(node).opacity) > 0.05;
		} catch (e) {
			logCatch(TAG, e);
			return true;
		}
	};
	const el = (isVisible(c1) ? c1 : (isVisible(c2) ? c2 : null))
		|| document.getElementById('bottomSongCover')
		|| c1
		|| c2;
	return el ? (el.currentSrc || el.src || '') : '';
}

function modeKey() {
	return String((typeof globalThis !== 'undefined' && globalThis.currentViewMode) || 'cover');
}

function modeBadge() {
	return tx(MODE_LABEL[modeKey()] || modeKey());
}

function isLightStageMode(targetMode, hostPc) {
	try {
		if (typeof document === 'undefined') return false;
		const m = String(targetMode || modeKey() || 'cover');
		const pc = hostPc
			|| (_offscreenStage.mode === m && _offscreenStage.pc ? _offscreenStage.pc : null)
			|| document.querySelector('.player-container');
		if (m === 'sumi') return Boolean(pc && pc.classList.contains('sumi-light-paper'));
		if (m === 'automaton') return Boolean(pc && pc.classList.contains('auto-light-dial'));
		if (m === 'weave') return true;
		if (m === 'hakoniwa') return Boolean(pc && pc.classList.contains('hako-light-scene'));
		if (m === 'voxelium') return Boolean(pc && pc.classList.contains('vox-light-scene'));
		/* 只有默认封面与纯歌词跟随浅色外观；其余视觉引擎自带独立暗色舞台 */
		if (m !== 'cover' && m !== 'lyrics') return false;
		const root = document.documentElement;
		if (root && root.getAttribute('data-aria-mod-mode') === 'light') return true;
		if (document.body && document.body.classList.contains('light-theme')) return true;
	} catch (e) { logCatch(TAG, e); }
	return false;
}

function teardownOffscreenEngine() {
	if (_offscreenStage.visManager) {
		try { _offscreenStage.visManager.destroy(); } catch (e) { logCatch(TAG, e); }
		_offscreenStage.visManager = null;
	}
	if (_offscreenStage.sonnetEngine) {
		try { _offscreenStage.sonnetEngine.destroy(); } catch (e) { logCatch(TAG, e); }
		_offscreenStage.sonnetEngine = null;
	}
	if (_offscreenStage.temperaHandle) {
		try { _offscreenStage.temperaHandle.destroy(); } catch (e) { logCatch(TAG, e); }
		_offscreenStage.temperaHandle = null;
	}
	if (_offscreenStage.tunnelEngine) {
		try {
			if (typeof _offscreenStage.tunnelEngine.stop === 'function') _offscreenStage.tunnelEngine.stop();
			if (typeof _offscreenStage.tunnelEngine.destroy === 'function') _offscreenStage.tunnelEngine.destroy();
		} catch (e) { logCatch(TAG, e); }
		_offscreenStage.tunnelEngine = null;
	}
	if (_offscreenStage.pc) {
		_offscreenStage.pc.innerHTML = '';
	}
	_offscreenStage.mode = null;
}

function destroyOffscreenStage() {
	teardownOffscreenEngine();
	if (_offscreenStage.wrap && _offscreenStage.wrap.parentNode) {
		_offscreenStage.wrap.parentNode.removeChild(_offscreenStage.wrap);
	}
	_offscreenStage.wrap = null;
	_offscreenStage.host = null;
	_offscreenStage.pc = null;
	_offscreenStage.songKey = '';
}

const _backdropCache = new Map();
const BACKDROP_CACHE_MAX = 14;

function resolveModeFontStack(modeCfg, fallbackFont) {
	try {
		const key = modeCfg && modeCfg.fontFamily;
		if (key && key !== 'default' && key !== 'inherit') {
			if (typeof window !== 'undefined' && typeof window.resolveFontFamily === 'function') {
				const resolved = window.resolveFontFamily(key);
				if (resolved) return resolved;
			}
			return String(key);
		}
	} catch (e) { logCatch(TAG, e); }
	return fallbackFont || '';
}

/** 合并全局歌词设置 + 本模式独立设置 + 工坊译文开关，返回该模式实际生效的完整参数 */
function resolveEffectiveModeSettings(targetMode, studioShowTrans) {
	const mode = String(targetMode || 'cover');
	const allSettings = (typeof globalThis !== 'undefined' && globalThis.appSettings) || {};
	const ly = allSettings.lyrics || {};
	const modeAll = allSettings.modeSettings || {};
	const modeCfg = modeAll[mode] || {};
	const bgCfg = allSettings.background || {};
	const merged = {
		align: ly.align,
		fontSize: ly.fontSize,
		blurLevel: ly.blurLevel,
		highlightColor: ly.highlightColor,
		highlightInactiveColor: ly.highlightInactiveColor,
		inactiveColor: ly.inactiveColor,
		showTranslation: ly.showTranslation !== false,
		showRomaji: ly.showRomaji !== false,
		emotionGlow: 10,
		bgBlur: bgCfg.blur,
		bgBrightness: bgCfg.brightness,
		...modeCfg,
	};
	if (typeof studioShowTrans === 'boolean') {
		merged.showTranslation = studioShowTrans;
	}
	return merged;
}

function settingsSignature(mode, cfg) {
	try {
		const bg = (typeof globalThis !== 'undefined' && globalThis.appSettings && globalThis.appSettings.background) || {};
		return JSON.stringify({
			m: mode,
			c: cfg || {},
			b: { type: bg.type || 'cover', solidColor: bg.solidColor || '', blur: bg.blur, brightness: bg.brightness },
		});
	} catch (e) {
		logCatch(TAG, e);
		return String(mode || '');
	}
}

function loadImageForBackdrop(src) {
	const loadOnce = (url) => new Promise((resolve) => {
		if (!url || typeof Image === 'undefined') { resolve(null); return; }
		const img = new Image();
		if (!url.startsWith('data:') && !url.startsWith('blob:')) {
			img.crossOrigin = 'anonymous';
		}
		const done = (ok) => { resolve(ok && img.naturalWidth > 0 ? img : null); };
		const timer = setTimeout(() => done(false), 1800);
		img.onload = () => { clearTimeout(timer); done(true); };
		img.onerror = () => { clearTimeout(timer); done(false); };
		img.src = url;
	});
	return loadOnce(src).then((img) => {
		if (img) return img;
		const isExt = typeof src === 'string' && /^https?:\/\//i.test(src)
			&& (typeof location === 'undefined' || !src.startsWith(location.origin));
		if (!isExt) return null;
		return loadOnce(`/proxy?url=${encodeURIComponent(src)}`);
	});
}

function extractCssBgUrl(raw) {
	if (!raw || typeof raw !== 'string' || raw === 'none') return '';
	const m = raw.match(/url\(["']?([^"')]+)["']?\)/i);
	return m ? m[1] : '';
}

/**
 * 离屏预烘焙真实模糊封面背景（Canvas2D），彻底解决 SVG foreignObject 中
 * CSS filter:blur 失效或被 is-software-renderer 禁用导致海报背景变死灰的问题。
 */
async function bakePosterBackdropDataUrl(pinnedSession, effectiveCfg, isLight, targetMode) {
	try {
		const bgCfg = (typeof globalThis !== 'undefined' && globalThis.appSettings && globalThis.appSettings.background) || {};
		const bgType = String(bgCfg.type || 'cover');
		const rawBlur = Number(effectiveCfg && effectiveCfg.bgBlur !== undefined ? effectiveCfg.bgBlur : (bgCfg.blur ?? 56));
		const blurPx = Number.isFinite(rawBlur) ? Math.max(0, Math.min(100, rawBlur)) : 56;
		const rawBrightNum = Number(effectiveCfg && effectiveCfg.bgBrightness !== undefined ? effectiveCfg.bgBrightness : (bgCfg.brightness ?? 0.35));
		const baseBright = Number.isFinite(rawBrightNum) ? rawBrightNum : 0.35;
		let bright;
		if (isLight && (targetMode === 'cover' || targetMode === 'lyrics')) {
			bright = Math.max(0.88, Math.min(1.16, baseBright + 0.56));
		} else if (targetMode === 'flyin' || targetMode === 'wordcloud') {
			bright = Math.max(0.46, Math.min(0.76, baseBright + 0.17));
		} else {
			bright = Math.max(0.48, Math.min(0.88, baseBright + 0.18));
		}

		const srcUrl = bgType === 'custom' && bgCfg.customImage
			? String(bgCfg.customImage)
			: ((pinnedSession && pinnedSession.coverUrl) || extractCssBgUrl(pinnedSession && pinnedSession.bgImage) || '');
		const solidColor = String(bgCfg.solidColor || (isLight ? '#e8edf5' : '#0d1018'));
		const pal = (pinnedSession && pinnedSession.palette) || null;
		const acc = (pinnedSession && pinnedSession.accent) || '#4da6ff';
		const cKey = `${bgType}|${solidColor}|${srcUrl.slice(0, 120)}|${Math.round(blurPx)}|${bright.toFixed(2)}|${isLight ? 1 : 0}|${targetMode}`;
		if (_backdropCache.has(cKey)) return _backdropCache.get(cKey);

		const S = 280;
		const cv = document.createElement('canvas');
		cv.width = S;
		cv.height = S;
		const ctx = cv.getContext('2d', { willReadFrequently: true });
		if (!ctx) return '';

		if (bgType === 'solid') {
			ctx.fillStyle = solidColor;
			ctx.fillRect(0, 0, S, S);
		} else {
			const img = srcUrl ? await loadImageForBackdrop(srcUrl) : null;
			if (img) {
				const bleed = Math.round(S * 0.14);
				ctx.imageSmoothingEnabled = true;
				ctx.imageSmoothingQuality = 'high';
				ctx.drawImage(img, -bleed, -bleed, S + bleed * 2, S + bleed * 2);
				const effSat = isLight ? 1.44 : 1.45;
				const r = Math.max(6, Math.min(28, Math.round(blurPx * 0.24)));
				if ('filter' in ctx) {
					const tmp = document.createElement('canvas');
					tmp.width = S;
					tmp.height = S;
					const tctx = tmp.getContext('2d', { willReadFrequently: true });
					if (tctx) {
						tctx.filter = `blur(${r}px) saturate(${effSat})`;
						tctx.drawImage(cv, 0, 0);
						ctx.clearRect(0, 0, S, S);
						ctx.filter = `blur(${Math.max(4, Math.round(r * 0.65))}px) brightness(${bright.toFixed(2)})`;
						ctx.drawImage(tmp, 0, 0);
						ctx.filter = 'none';
					} else {
						ctx.filter = `blur(${r}px) saturate(${effSat}) brightness(${bright.toFixed(2)})`;
						ctx.drawImage(img, -bleed, -bleed, S + bleed * 2, S + bleed * 2);
						ctx.filter = 'none';
					}
				}
				/* 仅加轻柔氛围暗角/柔雾确保歌词高可读性，不再用重黑幕吞掉专辑色彩 */
				const grad = ctx.createLinearGradient(0, 0, 0, S);
				if (isLight && (targetMode === 'cover' || targetMode === 'lyrics')) {
					grad.addColorStop(0, 'rgba(248, 250, 255, 0.20)');
					grad.addColorStop(1, 'rgba(238, 243, 252, 0.30)');
				} else if (targetMode === 'flyin' || targetMode === 'wordcloud') {
					grad.addColorStop(0, 'rgba(8, 11, 22, 0.08)');
					grad.addColorStop(1, 'rgba(8, 10, 18, 0.20)');
				} else {
					grad.addColorStop(0, 'rgba(8, 11, 20, 0.06)');
					grad.addColorStop(1, 'rgba(8, 11, 20, 0.20)');
				}
				ctx.fillStyle = grad;
				ctx.fillRect(0, 0, S, S);
			} else {
				/* 无可用图片时用锁定色板绘出柔和氛围渐变，绝不留死灰底 */
				const p1 = (pal && pal.primary) || acc;
				const p2 = (pal && pal.secondary) || (isLight ? '#cbd5e1' : '#1e293b');
				const g = ctx.createRadialGradient(S * 0.3, S * 0.28, 16, S * 0.5, S * 0.5, S * 0.85);
				if (isLight) {
					g.addColorStop(0, p1);
					g.addColorStop(0.55, '#dfe7f3');
					g.addColorStop(1, '#eef2f8');
				} else {
					g.addColorStop(0, p1);
					g.addColorStop(0.55, p2);
					g.addColorStop(1, '#090c14');
				}
				ctx.fillStyle = g;
				ctx.fillRect(0, 0, S, S);
				ctx.fillStyle = isLight ? 'rgba(248,250,255,0.34)' : 'rgba(8,10,18,0.28)';
				ctx.fillRect(0, 0, S, S);
			}
		}
		const url = cv.toDataURL('image/jpeg', 0.9);
		_backdropCache.set(cKey, url);
		while (_backdropCache.size > BACKDROP_CACHE_MAX) {
			const first = _backdropCache.keys().next().value;
			if (first === undefined) break;
			_backdropCache.delete(first);
		}
		return url;
	} catch (e) {
		logCatch(TAG, e);
		return '';
	}
}

function ensureOffscreenHostShell(targetMode, stageW, stageH, pinnedSession, backdropDataUrl, effectiveCfg) {
	if (typeof document === 'undefined') return null;
	const w = Math.max(320, Math.round(Number(stageW) || _offscreenStage.width || 780));
	const h = Math.max(320, Math.round(Number(stageH) || _offscreenStage.height || 644));
	_offscreenStage.width = w;
	_offscreenStage.height = h;
	let wrap = _offscreenStage.wrap;
	let host = _offscreenStage.host;
	if (!wrap || !wrap.isConnected || !host || !host.isConnected) {
		if (wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap);
		/* ★ 外层 wrap 负责移出可视区（left:-24000px）；内层 host 保持 position:relative; left:0; top:0，
		   这样 snapshotElement(host) 克隆根节点进 SVG foreignObject 时不会把 -24000px 偏移一起带进去！ */
		wrap = document.createElement('div');
		wrap.id = 'ariaPosterOffscreenWrap';
		wrap.setAttribute('aria-hidden', 'true');
		wrap.style.cssText = `position:fixed;left:-24000px;top:0;width:${w}px;height:${h}px;overflow:hidden;pointer-events:none;z-index:-20;`;
		host = document.createElement('div');
		host.id = 'ariaPosterOffscreenHost';
		host.style.cssText = `position:relative;left:0;top:0;width:${w}px;height:${h}px;overflow:hidden;background:#0c0e14;`;
		wrap.appendChild(host);
		document.body.appendChild(wrap);
		_offscreenStage.wrap = wrap;
		_offscreenStage.host = host;
	} else {
		wrap.style.width = `${w}px`;
		wrap.style.height = `${h}px`;
		host.style.width = `${w}px`;
		host.style.height = `${h}px`;
	}
	host.innerHTML = '';
	/* 锁定打开工坊那一刻的主题色 CSS 变量，防止后台切歌把新歌主题色泄漏到已锁定海报中 */
	if (pinnedSession && pinnedSession.cssVars) {
		for (const [k, v] of Object.entries(pinnedSession.cssVars)) {
			if (v) host.style.setProperty(k, v);
		}
	}
	/* 同步本模式独立字体栈与情感词发光强度 */
	const modeFont = resolveModeFontStack(effectiveCfg, pinnedSession && pinnedSession.fontFamily);
	if (modeFont) {
		host.style.setProperty('--vis-font-family', modeFont);
	}
	if (effectiveCfg && effectiveCfg.emotionGlow !== undefined) {
		host.style.setProperty('--emotion-glow', `${parseFloat(effectiveCfg.emotionGlow) || 10}px`);
	}

	/* 预烘焙真实模糊封面背景层（<img> 在 SVG foreignObject 中 100% 稳定渲染，绝不丢失背景） */
	if (backdropDataUrl) {
		const bgImg = document.createElement('img');
		bgImg.className = 'lp-poster-bg-img';
		bgImg.src = backdropDataUrl;
		bgImg.alt = '';
		bgImg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;pointer-events:none;z-index:0;';
		host.appendChild(bgImg);
	} else {
		const bgDiv = document.createElement('div');
		bgDiv.className = 'blur-background';
		bgDiv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;background-size:cover;background-position:center;z-index:0;';
		const pinnedBg = (pinnedSession && pinnedSession.bgImage) || (pinnedSession && pinnedSession.coverUrl ? `url("${pinnedSession.coverUrl}")` : '');
		if (pinnedBg) bgDiv.style.backgroundImage = pinnedBg;
		host.appendChild(bgDiv);
	}

	const ovDiv = document.createElement('div');
	ovDiv.className = 'color-overlay';
	ovDiv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:1;pointer-events:none;';
	if (!backdropDataUrl && pinnedSession && pinnedSession.colorOverlayBg) {
		ovDiv.style.background = pinnedSession.colorOverlayBg;
	}
	host.appendChild(ovDiv);

	const pc = document.createElement('div');
	pc.className = `player-container view-${targetMode}`;
	/* ★ 清零 padding/margin/left，隔离 workspace-hub.css 给左导轨预留的 padding-left:56px，确保 3:4 / 9:16 封面与歌词绝对水平居中 */
	pc.style.cssText = 'position:relative;z-index:2;left:0 !important;top:0 !important;width:100% !important;height:100% !important;padding:0 !important;margin:0 !important;box-sizing:border-box;overflow:hidden;background:transparent !important;';
	host.appendChild(pc);
	_offscreenStage.pc = pc;
	return { host, pc };
}

function currentAiDataSnapshot() {
	return {
		emotionWords: Array.isArray(globalThis.aiEmotionWords) ? globalThis.aiEmotionWords.map((x) => (x && typeof x === 'object' ? { ...x } : x)) : [],
		emotion_words: Array.isArray(globalThis.aiEmotionWords) ? globalThis.aiEmotionWords.map((x) => (x && typeof x === 'object' ? { ...x } : x)) : [],
		colors: (globalThis.aiAnalysisResult && globalThis.aiAnalysisResult.colors) ? { ...globalThis.aiAnalysisResult.colors } : null,
		mood: (globalThis.aiAnalysisResult && globalThis.aiAnalysisResult.mood) || '',
		chorusSegments: Array.isArray(globalThis.chorusSegments) ? globalThis.chorusSegments.map((s) => ({ ...s })) : [],
	};
}

function createPinnedSession(song) {
	const rawSrc = Array.isArray(globalThis.lyrics) ? globalThis.lyrics : [];
	const rawLyrics = rawSrc.map((item) => {
		if (!item || typeof item !== 'object') return item;
		return {
			...item,
			words: Array.isArray(item.words) ? item.words.map((w) => (w && typeof w === 'object' ? { ...w } : w)) : [],
		};
	});
	const collected = collectSongLyrics(rawLyrics);
	const coverUrl = currentCoverUrl(song);
	let bgImage = '';
	let colorOverlayBg = '';
	try {
		/* ★ 扫描全部 .blur-background 双层节点（#blurBg1 / #blurBg2），取当前真正可见的非空背景层 */
		const bgLayers = Array.from(document.querySelectorAll('.blur-background'));
		for (const layer of bgLayers) {
			const cs = getComputedStyle(layer);
			const op = Number(cs.opacity);
			const rawUrl = (layer.dataset && layer.dataset.rawBgUrl) ? `url("${layer.dataset.rawBgUrl}")` : '';
			const img = rawUrl || layer.style.backgroundImage || cs.backgroundImage || '';
			if (img && img !== 'none') {
				if (!bgImage || op > 0.05 || layer.classList.contains('visible')) {
					bgImage = img;
					if (op > 0.05 || layer.classList.contains('visible')) break;
				}
			}
		}
		const liveOv = document.querySelector('.color-overlay');
		if (liveOv) colorOverlayBg = liveOv.style.background || getComputedStyle(liveOv).backgroundColor || '';
	} catch (e) { logCatch(TAG, e); }
	const cssVars = {};
	try {
		const rootCs = getComputedStyle(document.documentElement);
		for (const k of [
			'--theme-color', '--aria-accent', '--highlight-color', '--bg-color', '--text-color',
			'--md-sys-color-primary', '--md-sys-color-surface', '--md-sys-color-surface-container',
			'--md-sys-color-surface-container-low', '--md-sys-color-on-surface',
			'--sumi-paper', '--sumi-ink', '--sumi-accent',
		]) {
			const val = rootCs.getPropertyValue(k).trim();
			if (val) cssVars[k] = val;
		}
	} catch (e) { logCatch(TAG, e); }
	return {
		song: { ...song },
		coverUrl,
		accent: currentAccent(),
		palette: (typeof window !== 'undefined' && window.coverPalette) ? { ...window.coverPalette } : null,
		cssVars,
		rawLyrics,
		allLines: collected.lines,
		defaultIdx: collected.defaultIdx,
		aiData: currentAiDataSnapshot(),
		fontFamily: resolveCurrentFontFamily(),
		bgImage: (bgImage && bgImage !== 'none') ? bgImage : (coverUrl ? `url("${coverUrl}")` : ''),
		colorOverlayBg,
		songKey: songIdentityKey(song, collected.lines),
	};
}

async function waitForOffscreenReady(targetMode, timeoutMs = 2400) {
	const t0 = Date.now();
	const nextFrame = () => new Promise((r) => {
		if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => r());
		else setTimeout(r, 20);
	});
	const isReady = () => {
		const vm = _offscreenStage.visManager;
		if (MANAGED_VIS_MODES.has(targetMode)) {
			const inst = vm && vm.activeInstance;
			if (!(vm && vm.currentMode === targetMode && inst && !inst._destroyed && inst.viewContainer && inst.viewContainer.isConnected)) {
				return false;
			}
			if (targetMode === 'jizura') {
				if (!inst.J && typeof inst._ensureEngine === 'function') void inst._ensureEngine();
				else if (inst.J && !inst.plan && typeof inst.onUpdate === 'function') inst.onUpdate(0, 0);
				if (!inst.J || !inst.plan) return false;
			}
			if (targetMode === 'focalcut' && (!Array.isArray(inst.walls) || !inst.walls.length)) return false;
			if (targetMode === 'hakoniwa') {
				/* 箱庭(Three.js 3D 场景)需等目标场景（含用户切换的指定场景）异步挂载完毕且首帧渲染完成 */
				if (!inst._sceneMounted) return false;
				if (inst._mountedGen !== inst._loadGen || (inst._currentSceneId && inst._mountedSceneId !== inst._currentSceneId)) {
					return false;
				}
				if (inst.viewContainer.classList.contains('is-loading') && typeof inst._renderCurrentFrame === 'function') {
					inst._renderCurrentFrame();
				}
				return !inst.viewContainer.classList.contains('is-loading');
			}
			if (targetMode === 'voxelium') {
				return Boolean(inst._sceneMounted);
			}
			return true;
		}
		return true;
	};
	const effectiveTimeout = (targetMode === 'hakoniwa' || targetMode === 'voxelium') ? Math.max(timeoutMs, 6000) : timeoutMs;
	while (!isReady() && Date.now() - t0 < effectiveTimeout) {
		await nextFrame();
	}
	await nextFrame();
	await nextFrame();
}

async function ensureOffscreenMode(targetMode, stageW, stageH, pinnedSession, effectiveCfg) {
	await ensureCanvasProviders();
	const cfgSig = settingsSignature(targetMode, effectiveCfg);
	const sKey = `${(pinnedSession && pinnedSession.songKey) || ''}|${stageW}x${stageH}|${cfgSig}`;
	if (_offscreenStage.mode === targetMode && _offscreenStage.songKey === sKey && _offscreenStage.host?.isConnected) {
		return true;
	}
	teardownOffscreenEngine();
	const isLight = isLightStageMode(targetMode);
	const backdropUrl = await bakePosterBackdropDataUrl(pinnedSession, effectiveCfg, isLight, targetMode);
	const shell = ensureOffscreenHostShell(targetMode, stageW, stageH, pinnedSession, backdropUrl, effectiveCfg);
	if (!shell) return false;
	const { pc } = shell;
	const rawLyrics = (pinnedSession && Array.isArray(pinnedSession.rawLyrics))
		? pinnedSession.rawLyrics
		: (Array.isArray(globalThis.lyrics) ? globalThis.lyrics : []);
	const aiData = (pinnedSession && pinnedSession.aiData) || currentAiDataSnapshot();
	const songMeta = (pinnedSession && pinnedSession.song) || currentSong() || {};
	const modeCfg = effectiveCfg || resolveEffectiveModeSettings(targetMode);

	if (targetMode === 'pv') {
		if (!_createDetachedSonnetFn) return false;
		const pvBox = document.createElement('div');
		pvBox.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;';
		pc.appendChild(pvBox);
		const eng = await _createDetachedSonnetFn(pvBox, rawLyrics, {
			palette: pinnedSession && pinnedSession.palette,
			emotionWords: aiData && aiData.emotionWords,
			settings: modeCfg,
		});
		if (!eng) return false;
		_offscreenStage.sonnetEngine = eng;
	} else if (targetMode === 'tempera') {
		if (!_createDetachedTemperaFn) return false;
		const tmpBox = document.createElement('div');
		tmpBox.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;';
		pc.appendChild(tmpBox);
		const pal = pinnedSession && pinnedSession.palette;
		const handle = await _createDetachedTemperaFn(tmpBox, rawLyrics, {
			title: songMeta.title,
			artist: songMeta.artist,
			album: songMeta.album,
			paused: true,
			settings: modeCfg,
			coverColors: pal ? [pal.primary, pal.secondary, pal.accent].filter(Boolean) : undefined,
		});
		if (!handle) return false;
		_offscreenStage.temperaHandle = handle;
	} else if (targetMode === 'tunnel') {
		const { TunnelEngine } = await import('../core/tunnelEngine/TunnelEngine.js');
		const tunBox = document.createElement('div');
		tunBox.className = 'tunnel-view-container';
		tunBox.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';
		pc.appendChild(tunBox);
		const te = new TunnelEngine(tunBox);
		te.init(tunBox);
		if (modeCfg && typeof te.applySettings === 'function') {
			te.applySettings(modeCfg);
		}
		te.setLyrics(rawLyrics, aiData);
		_offscreenStage.tunnelEngine = te;
	} else if (MANAGED_VIS_MODES.has(targetMode)) {
		const { VisualizerManager } = await import('../core/visualizers/VisualizerManager.js');
		const vm = new VisualizerManager();
		_offscreenStage.visManager = vm;
		/* ★ 离屏视觉器初始化期间临时将 currentSongData / coverPalette 指向锁定会话，
		   防止浮墨(sumi) / 箱庭(hakoniwa) 等视觉器按后台新歌名或新色板错选纸张/配色 */
		const prevSongData = appState.currentSongData;
		const prevPalette = typeof window !== 'undefined' ? window.coverPalette : undefined;
		const hasPinnedSong = Boolean(pinnedSession && pinnedSession.song && pinnedSession.song.title);
		const hasPinnedPal = Boolean(pinnedSession && 'palette' in pinnedSession);
		try {
			if (hasPinnedSong) appState.currentSongData = pinnedSession.song;
			if (hasPinnedPal && typeof window !== 'undefined') window.coverPalette = pinnedSession.palette;
			vm.setLyrics(rawLyrics, aiData);
			if (modeCfg) {
				vm.applySettings(modeCfg, targetMode);
			}
			await vm.switchMode(targetMode, pc);
			if (vm.activeInstance && modeCfg && typeof vm.activeInstance.applySettings === 'function') {
				/* ★ 挂载后再显式下发一次本模式完整配置，确保场景/色板/字体/译文开关 100% 生效 */
				vm.activeInstance.applySettings(modeCfg);
			}
			if (targetMode === 'hakoniwa' && vm.activeInstance) {
				vm.activeInstance._posterSongOverride = songMeta;
				if (typeof vm.activeInstance._ensureSceneLoaded === 'function') {
					await vm.activeInstance._ensureSceneLoaded(false);
				}
			} else if (targetMode === 'voxelium' && vm.activeInstance) {
				vm.activeInstance._posterSongOverride = songMeta;
				if (typeof vm.activeInstance._requestSceneLoad === 'function') {
					await vm.activeInstance._requestSceneLoad(false);
				}
			} else if (vm.activeInstance && pinnedSession && pinnedSession.accent) {
				/* 锁定视觉器主题色为打开工坊时的歌曲色板，防止切歌染色泄漏 */
				vm.activeInstance.themeColor = pinnedSession.accent;
			}
			await waitForOffscreenReady(targetMode, 2800);
			if (vm.activeInstance && typeof vm.activeInstance.stop === 'function') {
				/* 离屏实例首帧建完后停掉空闲 rAF，避免后台持续占用 GPU */
				vm.activeInstance.stop();
			}
		} finally {
			if (hasPinnedSong) appState.currentSongData = prevSongData;
			if (hasPinnedPal && typeof window !== 'undefined') window.coverPalette = prevPalette;
		}
	} else {
		return false;
	}
	_offscreenStage.mode = targetMode;
	_offscreenStage.songKey = sKey;
	return true;
}

/** 将 Pixi / 纯 Canvas 视觉器画布直接合成为 2D Canvas（~15ms，跳过 SVG foreignObject 光栅化） */
function captureCanvasDirect(srcCanvas, bgColor, scale) {
	if (!srcCanvas || !srcCanvas.width || !srcCanvas.height) return null;
	try {
		const outW = Math.max(1, Math.round(_offscreenStage.width * scale));
		const outH = Math.max(1, Math.round(_offscreenStage.height * scale));
		const out = document.createElement('canvas');
		out.width = outW;
		out.height = outH;
		const ctx = out.getContext('2d');
		if (!ctx) return null;
		if (bgColor) {
			ctx.fillStyle = bgColor;
			ctx.fillRect(0, 0, outW, outH);
		}
		ctx.drawImage(srcCanvas, 0, 0, outW, outH);
		return out;
	} catch (e) {
		logCatch(TAG, e);
		return null;
	}
}

function capturePixiDirect(app, bgColor, scale) {
	if (!app || !app.canvas || !app.renderer) return null;
	try {
		app.renderer.render(app.stage);
		return captureCanvasDirect(app.canvas, bgColor, scale);
	} catch (e) {
		logCatch(TAG, e);
		return null;
	}
}

/**
 * 构建轻量原生画幅 DOM 离屏舞台（仅 ~35 个节点，替代克隆整页 3500 节点）：
 * 1) 100% 锁定打开工坊时的 pinnedSession（歌曲/歌词/封面/情感词），切歌绝不窜台；
 * 2) 原生适配方图 1:1 / 画报 3:4 / 竖图 9:16 / 原画幅尺寸（竖幅封面自动上下排布）；
 * 3) 节点数缩小 80 倍，单帧光栅化极快不卡顿。
 */
async function capturePinnedDomMode(targetMode, targetLineIndex, stageW, stageH, scaleOverride, pinnedSession, effectiveCfg) {
	/* ★ 必须先释放上一次视觉器实例并清空 _offscreenStage.mode，防止后续切回同一视觉模式（如 sumi）时误命中空壳缓存 */
	teardownOffscreenEngine();
	const modeCfg = effectiveCfg || resolveEffectiveModeSettings(targetMode);
	const isLight = isLightStageMode(targetMode);
	const backdropUrl = await bakePosterBackdropDataUrl(pinnedSession, modeCfg, isLight, targetMode);
	const shell = ensureOffscreenHostShell(targetMode, stageW, stageH, pinnedSession, backdropUrl, modeCfg);
	if (!shell) return null;
	const { host, pc } = shell;
	const rawLyrics = (pinnedSession && Array.isArray(pinnedSession.rawLyrics)) ? pinnedSession.rawLyrics : [];
	const songMeta = (pinnedSession && pinnedSession.song) || {};
	const coverUrl = (pinnedSession && pinnedSession.coverUrl) || '';
	const isTall = stageH > stageW * 1.12;
	const showTrans = modeCfg.showTranslation !== false;
	const showRoma = modeCfg.showRomaji !== false;
	const rawFs = Number(modeCfg.fontSize);
	const fontScale = Number.isFinite(rawFs) && rawFs > 0 ? Math.max(0.65, Math.min(1.6, rawFs > 3 ? (rawFs / 36) : rawFs)) : 1;
	const modeAlign = (targetMode === 'cover' && isTall)
		? 'center'
		: (modeCfg.align === 'left' || modeCfg.align === 'right' || modeCfg.align === 'center'
			? modeCfg.align
			: (targetMode === 'cover' ? 'left' : 'center'));
	const emoEntries = ((pinnedSession && pinnedSession.aiData && pinnedSession.aiData.emotionWords) || [])
		.filter((x) => x && x.word && x.color)
		.map((x) => ({ word: String(x.word), color: String(x.color) }))
		.sort((a, b) => b.word.length - a.word.length);

	const focusIdx = (Number.isInteger(targetLineIndex) && targetLineIndex >= 0 && targetLineIndex < rawLyrics.length)
		? targetLineIndex
		: (pinnedSession && pinnedSession.defaultIdx >= 0 && pinnedSession.allLines[pinnedSession.defaultIdx]
			? pinnedSession.allLines[pinnedSession.defaultIdx].rawIdx : 0);

	/* 仅渲染聚焦句前后 ±7 行，DOM 节点量压到 ~35 个，彻底消除 3500 节点克隆卡顿 */
	const winFrom = Math.max(0, focusIdx - 7);
	const winTo = Math.min(rawLyrics.length - 1, focusIdx + 7);
	const buildLineHtml = (item, rawIdx) => {
		const text = String(item?.original ?? item?.text ?? '').trim();
		const trans = String(item?.translation ?? '').trim();
		const roma = String(item?.romaji ?? '').trim();
		const isCur = rawIdx === focusIdx;
		/* 逐字包装并标注情感词颜色，保持与主舞台一致的情感词高光 */
		const chars = Array.from(text);
		const charEmo = new Array(chars.length).fill('');
		if (text && emoEntries.length) {
			const lower = text.toLowerCase();
			for (const em of emoEntries) {
				const needle = em.word.toLowerCase();
				let pos = lower.indexOf(needle);
				while (pos >= 0) {
					for (let k = pos; k < pos + em.word.length && k < charEmo.length; k++) {
						if (!charEmo[k]) charEmo[k] = em.color;
					}
					pos = lower.indexOf(needle, pos + em.word.length);
				}
			}
		}
		const spanParts = [];
		for (let ci = 0; ci < chars.length; ci++) {
			const ch = chars[ci];
			if (ch === ' ') {
				spanParts.push('<span style="white-space:pre;display:inline-block;"> </span>');
				continue;
			}
			const ec = charEmo[ci];
			const emoCls = ec ? ' word-emotion' : '';
			const emoStyle = ec ? ` style="--emotion-color:${esc(ec)}"` : '';
			const safeCh = esc(ch);
			spanParts.push(`<span class="word${isCur ? ' active' : ''}${emoCls}"${emoStyle}><span class="word-highlight">${safeCh}</span><span>${safeCh}</span></span>`);
		}
		const romaHtml = (showRoma && roma) ? `<div class="lrc-romaji">${esc(roma)}</div>` : '';
		const transHtml = (showTrans && trans && trans !== '//') ? `<div class="lrc-translation">${esc(trans)}</div>` : '';
		return `<div class="line${isCur ? ' active' : ''}" data-index="${rawIdx}"><div class="lrc-original"><div class="words-container">${spanParts.join('')}</div></div>${romaHtml}${transHtml}</div>`;
	};

	const linesMarkup = [];
	for (let i = winFrom; i <= winTo; i++) {
		if (rawLyrics[i]) linesMarkup.push(buildLineHtml(rawLyrics[i], i));
	}

	let coverCardHtml = '';
	if (targetMode === 'cover') {
		const cardMaxW = isTall ? Math.round(stageW * 0.72) : Math.round(stageW * 0.36);
		const covSize = isTall ? Math.round(Math.min(stageW * 0.44, stageH * 0.25)) : Math.round(Math.min(cardMaxW * 0.84, stageH * 0.42));
		const cardBg = isLight ? 'rgba(255,255,255,0.68)' : 'rgba(18,22,34,0.44)';
		const cardBd = isLight ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.16)';
		/* ★ 使用独立类名 lp-dom-cover-col（而非 .player-controls-wrapper），
		   彻底隔离窄屏 @media(max-width:768px) 隐藏/偏移规则，保证 9:16 封面必显且 3:4 严丝合缝居中 */
		coverCardHtml = `
			<div class="lp-dom-cover-col" style="display:flex !important;flex-direction:column !important;align-items:center !important;justify-content:center !important;gap:${isTall ? 10 : 14}px;flex:0 0 auto;width:${isTall ? '100%' : `${cardMaxW}px`};padding:${isTall ? '24px 20px 10px' : '24px 16px'};box-sizing:border-box;margin:0 auto;">
				<div style="display:flex;flex-direction:column;align-items:center;gap:${isTall ? 10 : 12}px;padding:${isTall ? '14px 16px 16px' : '16px'};border-radius:22px;background:${cardBg};border:1px solid ${cardBd};box-shadow:0 12px 30px rgba(0,0,0,0.22);box-sizing:border-box;width:${isTall ? `${Math.round(covSize + 36)}px` : `${Math.round(covSize + 32)}px`};">
					<div style="width:${covSize}px;height:${covSize}px;flex:0 0 auto;position:relative;border-radius:16px;overflow:hidden;box-shadow:0 10px 26px rgba(0,0,0,0.26);">
						${coverUrl ? `<img class="song-cover" src="${esc(coverUrl)}" alt="" style="width:100%;height:100%;object-fit:cover;display:block;opacity:1;">` : ''}
					</div>
					<div style="text-align:${isTall ? 'center' : 'left'};width:100%;margin:0;">
						<div style="font-size:${isTall ? 17 : 16}px;font-weight:700;color:${isLight ? '#141824' : '#ffffff'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(songMeta.title || '')}</div>
						<div style="font-size:${isTall ? 13 : 12.5}px;margin-top:3px;color:${isLight ? 'rgba(20,24,36,0.68)' : 'rgba(255,255,255,0.72)'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(songMeta.artist || '')}</div>
					</div>
				</div>
			</div>`;
	}

	pc.style.display = 'flex';
	pc.style.flexDirection = (targetMode === 'cover' && isTall) ? 'column' : 'row';
	pc.style.alignItems = 'stretch';
	pc.style.justifyContent = 'center';
	const effectiveFont = resolveModeFontStack(modeCfg, pinnedSession && pinnedSession.fontFamily);
	if (effectiveFont) {
		pc.style.fontFamily = effectiveFont;
	}
	/* ★ 保持 pc 透明，让底层预烘焙模糊封面背景（.lp-poster-bg-img）真实透出，绝不再用高不透明实色把背景盖死！ */
	pc.style.setProperty('background', 'transparent', 'important');
	if (!backdropUrl) {
		host.style.background = isLight ? '#eef1f6' : '#0b0e18';
	}
	if (modeCfg.highlightColor) {
		host.style.setProperty('--highlight-color', String(modeCfg.highlightColor));
	}

	pc.innerHTML = `
		${coverCardHtml}
		<div class="lyrics-area-wrapper" style="position:relative;flex:1 1 auto;min-width:0;min-height:0;width:100%;display:flex;align-items:center;justify-content:center;overflow:hidden;padding:${targetMode === 'cover' ? (isTall ? '8px 28px 20px' : '16px 28px 16px 10px') : '0'};box-sizing:border-box;">
			<div class="lyrics-container" style="position:relative;width:100%;height:100%;overflow:hidden;text-align:${modeAlign};">
				<div class="scroll-container" style="position:relative;width:100%;height:100%;">${linesMarkup.join('')}</div>
			</div>
		</div>`;
	const justifyAlign = modeAlign === 'left' ? 'flex-start' : (modeAlign === 'right' ? 'flex-end' : 'center');
	if (targetMode === 'cover' || targetMode === 'lyrics') {
		for (const ln of pc.querySelectorAll('.line, .lrc-original, .lrc-translation, .lrc-romaji')) {
			ln.style.setProperty('text-align', modeAlign, 'important');
		}
		for (const wc of pc.querySelectorAll('.words-container')) {
			wc.style.setProperty('justify-content', justifyAlign, 'important');
		}
		if (Math.abs(fontScale - 1) > 0.02) {
			for (const orig of pc.querySelectorAll('.lrc-original')) {
				orig.style.setProperty('font-size', `${Math.round(30 * fontScale)}px`, 'important');
			}
		}
	}

	const scale = Math.max(1, Math.min(2.2, Number(scaleOverride) || 1.0));
	const snap = await snapshotElement(host, {
		width: stageW,
		height: stageH,
		scale,
		hide: HIDE_SELECTORS,
		onStaged: (cloneEl) => {
			if (cloneEl && cloneEl.style) {
				cloneEl.style.setProperty('position', 'relative', 'important');
				cloneEl.style.setProperty('left', '0px', 'important');
				cloneEl.style.setProperty('top', '0px', 'important');
			}
			/* 仅传入 undefined 作为 forcedViewMode（因 pc 已直接按目标模式原生构图，无需再隐藏/重排封面卡） */
			return stageForMode(cloneEl, focusIdx, undefined, pinnedSession);
		},
	});
	if (!snap) return null;
	_lastCaptureStats = Object.assign({}, snap.stats, {
		crop: [stageW, stageH],
		scale,
		offscreenDom: true,
	});
	return snap.canvas;
}

async function captureOffscreenVisualMode(targetMode, targetLineIndex, scaleOverride, stageW, stageH, pinnedSession, effectiveCfg) {
	const ok = await ensureOffscreenMode(targetMode, stageW, stageH, pinnedSession, effectiveCfg);
	if (!ok || !_offscreenStage.host) return null;
	const scale = Math.max(1, Math.min(2.5, Number(scaleOverride) || 1.1));
	const rawLyrics = (pinnedSession && Array.isArray(pinnedSession.rawLyrics)) ? pinnedSession.rawLyrics : [];

	if (targetMode === 'pv' && _offscreenStage.sonnetEngine) {
		const eng = _offscreenStage.sonnetEngine;
		if (_stageSonnetEngineFn) _stageSonnetEngineFn(eng, targetLineIndex, rawLyrics);
		const bgCol = (eng.theme && eng.theme.backgroundColor) || '#09090b';
		const direct = capturePixiDirect(eng.app, bgCol, scale);
		if (direct) return direct;
	}

	if (targetMode === 'tempera' && _offscreenStage.temperaHandle) {
		const handle = _offscreenStage.temperaHandle;
		handle.stageForPoster(targetLineIndex);
		const rt = handle.runtime;
		const bgCol = (rt && rt.options && rt.options.theme && rt.options.theme.backgroundColor) || '#09090b';
		const direct = capturePixiDirect(rt && rt.app, bgCol, scale);
		if (direct) return direct;
	}

	let unstage = null;
	try {
		if (targetMode === 'tunnel' && _offscreenStage.tunnelEngine && typeof _offscreenStage.tunnelEngine.stageForPoster === 'function') {
			unstage = _offscreenStage.tunnelEngine.stageForPoster(targetLineIndex);
		} else if (_offscreenStage.visManager && _offscreenStage.visManager.activeInstance) {
			const inst = _offscreenStage.visManager.activeInstance;
			if (typeof inst.stageForPoster === 'function') {
				unstage = inst.stageForPoster(targetLineIndex);
			} else {
				const idx = (Number.isInteger(targetLineIndex) && targetLineIndex >= 0 && targetLineIndex < rawLyrics.length)
					? targetLineIndex : 0;
				const row = rawLyrics[idx];
				if (row) {
					const rawStart = Number(row.start ?? row.time) || 0;
					const rawEnd = Number(row.end) || (rawStart > 600 ? rawStart + 3500 : rawStart + 3.5);
					const targetMs = rawEnd > 600 ? rawEnd : rawEnd * 1000;
					if (typeof inst.onLineChange === 'function') inst.onLineChange(idx, row);
					if (typeof inst.onUpdate === 'function') inst.onUpdate(targetMs, targetMs / 1000, idx);
				}
			}
			/* 纯 Canvas 视觉器（字缀/棱镜/画册/琉璃龛）直接拷画布，耗时从 ~500ms 降至 ~15ms！ */
			if (DIRECT_CANVAS_VIS_MODES.has(targetMode)) {
				const srcCv = inst._canvas || inst.canvas || (inst.viewContainer && inst.viewContainer.querySelector('canvas'));
				if (srcCv && srcCv.width > 0 && srcCv.height > 0) {
					/* 仅对 WebGL 琉璃龛同步补渲一帧防 preserveDrawingBuffer 清空；Canvas2D 视觉器由 stageForPoster 直接绘好，禁止覆写 */
					if (targetMode === 'vitrail' && typeof inst._renderCurrentFrame === 'function') {
						try { inst._renderCurrentFrame(typeof performance !== 'undefined' ? performance.now() : 0); } catch (e) { logCatch(TAG, e); }
					}
					const direct = captureCanvasDirect(srcCv, '#09090b', scale);
					if (direct) return direct;
				}
			}
		}

		const snap = await snapshotElement(_offscreenStage.host, {
			width: _offscreenStage.width,
			height: _offscreenStage.height,
			scale,
			hide: HIDE_SELECTORS,
			onStaged: (cloneEl) => {
				if (cloneEl && cloneEl.style) {
					cloneEl.style.setProperty('position', 'relative', 'important');
					cloneEl.style.setProperty('left', '0px', 'important');
					cloneEl.style.setProperty('top', '0px', 'important');
				}
				return stageForMode(cloneEl, targetLineIndex, targetMode, pinnedSession);
			},
		});
		if (!snap) return null;
		_lastCaptureStats = Object.assign({}, snap.stats, {
			crop: [_offscreenStage.width, _offscreenStage.height],
			scale,
			offscreen: true,
		});
		return snap.canvas;
	} finally {
		if (typeof unstage === 'function') {
			try { unstage(); } catch (e) { logCatch(TAG, e); }
		}
	}
}

function today() {
	const d = new Date();
	const p = (n) => String(n).padStart(2, '0');
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/* ============================ 捕获 ============================ */

/** 最近一次捕获的统计（诊断用：`Aria.poster.lastCaptureStats`） */
let _lastCaptureStats = null;

/**
 * 决定「主体画面」该裁哪一块（视口坐标）。
 *
 * ★ 铁律：**文字类模式收窄到歌词区，视觉类模式保留整舞台**。
 *   · 歌词 / 飞白 / 词云：歌词只占舞台的中上部，舞台下方那 20%（底控栏位置）是空的。
 *     不收窄就是在海报里白白塞一条黑边，字也跟着变小 —— 用户原话「放大一点歌词」。
 *   · 诗镜 / 版画 / 格律 / 穿行 / 活字：画面本来就铺满整个舞台，
 *     这时 `.lyrics-area-wrapper` 要么 `display:none`、要么等于整舞台，收窄无意义。
 *   两条判据都必须同时满足才收窄（尺寸占比 + 可见性），避免误裁全屏视觉模式。
 */
function contentRectOf(pc) {
	const pr = pc.getBoundingClientRect();
	const stage = { x: pr.left, y: pr.top, w: pr.width, h: pr.height };
	if (pc.classList.contains('view-cover')) return stage;
	const la = pc.querySelector('.lyrics-area-wrapper');
	if (!la) return stage;
	let cs;
	try { cs = getComputedStyle(la); } catch { return stage; }
	if (cs.display === 'none' || cs.visibility === 'hidden') return stage;
	if (Number(cs.opacity) < 0.05) return stage;
	const lr = la.getBoundingClientRect();
	if (lr.width < 40 || lr.height < 40) return stage;
	if (lr.width < stage.w * 0.55 || lr.height < stage.h * 0.45) return stage;
	const x = Math.max(stage.x, lr.left);
	const y = Math.max(stage.y, lr.top);
	return {
		x, y,
		w: Math.min(stage.x + stage.w, lr.right) - x,
		h: Math.min(stage.y + stage.h, lr.bottom) - y,
	};
}

/**
 * 抓「当前歌词画面」。
 * ★ `scale` 默认 1.6 而不是 2：海报最长边 1080（方图/竖图）/ 原画幅才需要 1:1。
 *   原来固定 2 倍是把 1418×802 光栅化成 2836×1604（4.5MP）再缩回 1080 ——
 *   SVG 光栅化耗时几乎全在这里，属于纯浪费。1.6 倍已经比方图所需更高。
 * @param {number} [scaleOverride]
 * @returns {Promise<HTMLCanvasElement|null>}
 */
/**
 * 抓帧前把"画布绘字"的视觉引擎补到**整行唱完**的那一刻（P3.5）。
 *
 * ★ 与 DOM 侧的 `stageForMode` 互补、不重叠：DOM 模式（歌词/飞白/词云）可以改**克隆体**，
 *   画布模式改不了 DOM —— 它的字是引擎画在 canvas 上的，只能让引擎**再渲一帧到
 *   "这一行唱完"的时刻**，快照抓到的才是完整的一行（暂停时字常常才亮到一半）。
 * ★ 画布是活的对象，所以顺序必须是「渲一帧 → 抓 → 还原」，而且**还原不能靠猜**：
 *   `stageForPoster()` 返回的闭包会在下一帧按真实播放时间重画（标志位 + 强制帧）。
 * 没有实现该方法的模式（PV/凝彩…）原样抓帧，行为不变。
 */
function stageCanvasForPoster(targetLineIndex) {
	try {
		const mode = modeKey();
		if (mode === 'pv' && typeof _stageSonnetFn === 'function') {
			return _stageSonnetFn(targetLineIndex) || null;
		}
		if (mode === 'tempera' && typeof _stageTemperaFn === 'function') {
			return _stageTemperaFn(targetLineIndex) || null;
		}
		if (mode === 'tunnel') {
			const te = globalThis.Aria && globalThis.Aria.__tunnelEngine;
			if (te && typeof te.stageForPoster === 'function') return te.stageForPoster(targetLineIndex) || null;
		}
		const vm = globalThis.mainVisManager;
		const inst = vm && vm.activeInstance;
		if (!inst) return null;
		if (typeof inst.stageForPoster === 'function') {
			return inst.stageForPoster(targetLineIndex) || null;
		}
		/* 通用兜底：未单写 stageForPoster 的视觉器（浮墨/机械诗/箱庭等）临时把进度与激活行定位到所选金句 */
		const allLrc = Array.isArray(globalThis.lyrics) ? globalThis.lyrics : [];
		const idx = (Number.isInteger(targetLineIndex) && targetLineIndex >= 0 && targetLineIndex < allLrc.length)
			? targetLineIndex
			: Math.max(0, Math.min(allLrc.length - 1, Number(globalThis.activeLineIndex) || 0));
		const row = allLrc[idx];
		if (!row) return null;
		const prevIdx = Number(globalThis.activeLineIndex);
		const prevTimeSec = vm ? Number(vm._lastTimeSec || 0) : 0;
		const rawStart = Number(row.start ?? row.time) || 0;
		const rawEnd = Number(row.end) || (rawStart > 600 ? rawStart + 3500 : rawStart + 3.5);
		const targetMs = rawEnd > 600 ? rawEnd : rawEnd * 1000;
		const targetSec = targetMs / 1000;
		if (typeof inst.onLineChange === 'function') inst.onLineChange(idx, row);
		if (typeof inst.onUpdate === 'function') inst.onUpdate(targetMs, targetSec, idx);
		/* 浮墨(sumi)把本行全部字单元墨迹拉满，防止抓到刚入场的极淡淡墨帧 */
		const sumiRestore = [];
		if (modeKey() === 'sumi' && inst.viewContainer) {
			for (const u of inst.viewContainer.querySelectorAll('.sumi-unit')) {
				sumiRestore.push([u, u.classList.contains('is-lit'), u.style.getPropertyValue('--ink-p')]);
				u.classList.add('is-lit');
				u.style.setProperty('--ink-p', '116%');
			}
		}
		return () => {
			for (const [u, wasLit, prevInk] of sumiRestore) {
				u.classList.toggle('is-lit', wasLit);
				if (prevInk) u.style.setProperty('--ink-p', prevInk);
				else u.style.removeProperty('--ink-p');
			}
			if (Number.isInteger(prevIdx) && prevIdx >= 0 && prevIdx < allLrc.length && typeof inst.onLineChange === 'function') {
				inst.onLineChange(prevIdx, allLrc[prevIdx]);
			}
			if (typeof inst.onUpdate === 'function') {
				inst.onUpdate(prevTimeSec * 1000, prevTimeSec, prevIdx);
			}
		};
	} catch (e) {
		logCatch(TAG, e);
		return null;
	}
}

export async function captureView(scaleOverride, targetLineIndex, forcedViewMode) {
	if (typeof document === 'undefined') return null;
	await ensureCanvasProviders();
	const pc = document.querySelector('.player-container');
	const body = document.body;
	if (!pc || !body) return null;

	const useForcedDom = Boolean(forcedViewMode && DOM_MODES.has(forcedViewMode));
	/* 克隆切换 DOM 模式时必须使用完整 .player-container 视口区域，避免按其他模式旧 rect 误裁 */
	const rect = useForcedDom
		? (() => {
			const pr = pc.getBoundingClientRect();
			return { x: pr.left, y: pr.top, w: pr.width, h: pr.height };
		})()
		: contentRectOf(pc);
	if (!(rect.w >= 80 && rect.h >= 80)) return null;

	const br = body.getBoundingClientRect();
	const cssW = body.clientWidth || Math.round(br.width);
	const cssH = body.clientHeight || Math.round(br.height);
	const scale = Math.max(1, Math.min(3, Number(scaleOverride) || 1.6));

	const hideList = (useForcedDom && forcedViewMode !== 'cover')
		? [...HIDE_SELECTORS, '.player-controls-wrapper']
		: HIDE_SELECTORS;
	const unstage = useForcedDom ? null : stageCanvasForPoster(targetLineIndex);
	let snap;
	try {
		snap = await snapshotElement(body, {
		width: cssW,
		height: cssH,
		scale,
		hide: hideList,
		/* ★ 只保留播放器那块 + 装饰背景层。弹窗 / 首启引导 / 浮动面板 / 登录二维码
		   这些"会随版本不断增加"的界面件，靠黑名单永远追不完，这里一刀切干净。 */
		onlyWithin: '.player-container',
		/* ★ 但**画面层**要放行：它们挂在 body 上（飞入的图形场就在其中），
		   只按 `.player-container` 裁会把它们整层切掉 —— 见 VISUAL_LAYERS 注释。 */
		alsoKeep: VISUAL_LAYERS,
		/* ★ 起照前给克隆体补上"唱完那一刻"的类（飞入模式否则整行不可见）—— 见 stageForMode */
		onStaged: (cloneEl) => stageForMode(cloneEl, targetLineIndex, useForcedDom ? forcedViewMode : undefined),
		});
	} finally {
		/* ★ 无论抓帧成功与否都要还原：失败时把画面留在补帧上，用户会看到"卡住的一帧" */
		if (unstage) unstage();
	}
	if (!snap) return null;

	/* 裁到主体那块。★ body 的 client 区域与页面坐标可能差一个滚动偏移，
	   这里用 rect 相对 body rect 的差值，二者都是视口坐标，相减即得。 */
	const k = snap.width / snap.cssWidth;
	const cropped = cropCanvas(snap.canvas, {
		x: (rect.x - br.left) * k,
		y: (rect.y - br.top) * k,
		w: rect.w * k,
		h: rect.h * k,
	});
	const out = cropped || snap.canvas;
	_lastCaptureStats = Object.assign({}, snap.stats, { crop: [Math.round(rect.w), Math.round(rect.h)], scale });
	logInfo(TAG, `画面捕获 ${out.width}x${out.height}（DOM ${snap.stats.count} 节点 / 隐藏 ${snap.stats.hidden} / 画布 ${snap.stats.canvases}(空 ${snap.stats.blankCanvases}) / 图 ${snap.stats.inlined}/${snap.stats.images} / 补态 ${snap.stats.stagedApplied || 0}）`);
	return out;
}

/* ============================ 抓帧前的就绪等待 ============================ */

/** 元素自己或任一祖先是否落在 display:none 子树里（停在抓帧作用域边界）。 */
function inDisplayNoneSubtree(el, stopAt) {
	let n = el;
	while (n && n !== stopAt) {
		if (getComputedStyle(n).display === 'none') return true;
		n = n.parentElement;
	}
	return false;
}

/**
 * 抓帧作用域内"有歌词文字可抓"的行数。
 *
 * ★★ 判据刻意**不看** opacity / visibility（2026-10-05 修）：
 *    这两个在歌词里是**播放状态**驱动的，不是"有没有内容"。
 *    飞入模式最典型 —— `.view-flyin .line{opacity:0;visibility:hidden}`，
 *    只有 `.line.active` 显形，暂停/空闲时**一行都不显形**。
 *    而海报是静态快照：`304` 的 stageForMode 会在**暂存克隆**里把当前行补到
 *    "整行已唱完"。也就是说"此刻看不见"完全不代表"抓出来没有字"。
 *    此前的实现按可见性判定，导致飞入模式**永远出不了图**
 *    （实测：暂停态 generatePoster 恒返回 false，流程连 stageForMode 都走不到）。
 *    现在只排除"整个歌词区被 display:none"（即画布绘字模式：pv/tempera 等
 *    把 .lyrics-area-wrapper 整个藏掉，歌词改由 canvas 画 —— 那一路交给
 *    visibleCanvasCount() 判），以及本行自身 display:none。
 */
function visibleLyricNodes() {
	const pc = typeof document !== 'undefined' ? document.querySelector('.player-container') : null;
	if (!pc) return 0;
	let n = 0;
	/* DOM 歌词行、活字(.lp-line/.lp-paper)、格律、穿行(.dim-line)、镜幕(.fc-line)、浮墨(.sumi-line)、机械诗(.auto-line)、箱庭(.hako-line) */
	for (const el of pc.querySelectorAll('.line, .lp-line, .lp-paper, .dim-line, .fc-line, .sumi-line, .auto-line, .hako-line, .tunnel-stage-layer')) {
		const text = el.textContent;
		if (!text || !text.trim()) continue;
		if (inDisplayNoneSubtree(el, pc)) continue;
		n++;
	}
	if (n === 0 && pc.classList.contains('view-tunnel')) {
		const tun = pc.querySelector('.tunnel-view-container');
		if (tun && !inDisplayNoneSubtree(tun, pc) && (tun.textContent || '').trim()) n++;
	}
	if (n === 0 && pc.classList.contains('view-letterpress')) {
		const lp = pc.querySelector('.lp-stage');
		if (lp && !inDisplayNoneSubtree(lp, pc) && (lp.textContent || '').trim()) n++;
	}
	if (n === 0 && (pc.classList.contains('view-cover') || pc.classList.contains('view-lyrics'))) {
		const song = currentSong();
		if (song && song.title) n++;
	}
	return n;
}

/**
 * 抓帧作用域内"看得见、且已经拿到尺寸"的画布数量。
 * ★ 为什么必须有这一项：pv(诗境/凝彩) 与 tempera(版画) 这两个模式把
 * `.lyrics-area-wrapper` 整个 `display:none`（pv.css:18-21 / viewmode.css:881-888），
 * 歌词由 Pixi 画在 canvas 上 —— 它们的**DOM 歌词节点恒不可见**。
 * 只按 DOM 判据的话，这两个模式会被判成"没有歌词"直接拒绝出图（实测过）。
 */
function visibleCanvasCount() {
	const pc = typeof document !== 'undefined' ? document.querySelector('.player-container') : null;
	if (!pc) return 0;
	let n = 0;
	for (const cv of pc.querySelectorAll('canvas')) {
		const cs = getComputedStyle(cv);
		if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.02) continue;
		if (cv.width > 0 && cv.height > 0 && cv.clientWidth > 0 && cv.clientHeight > 0) n++;
	}
	return n;
}

/**
 * 抓帧前等一等"画面真的能用"。
 * 抓的是**运行时 DOM 的瞬时状态**，所以三件事没就绪就会抓到半成品：
 *   ① 字体没就绪 → 歌词按回退字体渲染，成图"不像"；
 *   ② 歌词还没进 DOM / 整行被 opacity:0 藏着 → 海报里只剩背景
 *      （用户报的「甚至没有歌词、只有背景」就是这一条：切歌瞬间
 *      activeLineIndex = -1、PV 与版画的引擎是懒 import）；
 *   ③ 视觉引擎懒建中 → 画布还没拿到尺寸。
 * 都是**有界等待**（最长约 1.2s），到点就用现状继续，不让用户以为卡死。
 * @returns {{chars:number, canvases:number, waited:number}}
 */
async function waitForCaptureReady() {
	const t0 = Date.now();
	try {
		if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
			await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 800))]);
		}
	} catch (e) { logCatch(TAG, e); }
	let chars = visibleLyricNodes();
	let canvases = visibleCanvasCount();
	while (!captureIsRenderable({ lyricNodes: chars, canvases }) && Date.now() - t0 < 1200) {
		await new Promise((r) => { if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => r()); else setTimeout(r, 32); });
		chars = visibleLyricNodes();
		canvases = visibleCanvasCount();
	}
	return { chars, canvases, waited: Date.now() - t0 };
}

/* ============================ 生成 ============================ */

/**
 * 生成并保存一张海报。
 * @param {'native'|'square'|'story'} frameId
 * @returns {Promise<boolean>}
 */
export async function generatePoster(frameId) {
	const song = currentSong();
	if (!song || !song.title) { hint('请先播放一首歌'); return false; }
	const frame = posterFrameFor(frameId || POSTER_DEFAULT_FRAME);
	hint('正在生成歌词海报…');
	try {
		/* ★ 抓帧前先等画面就绪，并对「没有歌词文字」直接拦下 —— 否则用户拿到的
		   是一张只有背景的图，只会以为功能坏了（2026-10-05 用户报障）。
		   拦下比出一张错图好：错图会被发出去，而"稍后再试"至少是诚实的。 */
		const ready = await waitForCaptureReady();
		/* ★ 判据必须同时认"可见歌词"与"可见画布"：画布绘字的模式（诗境/凝彩/版画）
		   在 DOM 里永远查不到可见歌词，只按 DOM 判会把它们全部误杀。
		   （2026-10-05 实测：这条守卫第一版就是这么把版画/诗境判成"没有歌词"的。） */
		if (!captureIsRenderable({ lyricNodes: ready.chars, canvases: ready.canvases })) {
			hint('当前画面还没准备好，等歌词或视觉引擎出现后再试');
			logInfo(TAG, `海报取消：可见歌词节点 ${ready.chars} / 可见画布 ${ready.canvases}（已等待 ${ready.waited}ms）`);
			return false;
		}

		let view = await captureView();
		if (!view) { hint('无法获取当前画面'); return false; }
		const m = measureCanvas(view);
		if (m.sd < 2 && m.opaqueRatio < 0.02) { hint('画面是空的，请先播放'); return false; }

		/* ★ 空画布：`preserveDrawingBuffer:false` 的 WebGL 层（PV 的 sonnet、版画的
		   Pixi，以及**没注册提供者的 MV 画质增强输出** mvUpscale.js:112）在这一刻
		   `toDataURL()` 拿到的可能是空帧，于是整层被换成透明像素 —— 成图"少了视觉
		   模式那一层"，看起来就不像该模式的画面。重抓一次（中间放过两帧），
		   仍为空就明确告诉用户哪不对，别让他对着图猜。 */
		let stats = _lastCaptureStats || {};
		if ((stats.blankCanvases || 0) > 0) {
			logWarn(TAG, `抓帧有 ${stats.blankCanvases} 张画布是空的，隔两帧重试一次`);
			await new Promise((r) => { if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(() => r())); else setTimeout(r, 64); });
			const retry = await captureView();
			if (retry) { view = retry; stats = _lastCaptureStats || {}; }
		}
		const blankLeft = stats.blankCanvases || 0;

		const { blob, info } = await composePoster({
			frame: frame.id,
			view,
			/* ★ 模式决定「铺满」还是「内嵌」——见 lyricPoster 的 FULL_BLEED_MODES。
			   方图/竖图走 fit:'safe' 确保完整歌词句不被左右裁切。 */
			mode: modeKey(),
			fit: frame.id === 'native' ? 'cover' : 'safe',
			lightStage: isLightStageMode(),
			fontFamily: resolveCurrentFontFamily(),
			song,
			accent: currentAccent(),
			footer: `Aria · ${today()}`,
			badge: modeBadge(),
			coverUrl: currentCoverUrl(song),
			dpr: 2,
		});
		const name = posterFileName(song, frame.id, 'png');
		const ok = await saveBlob(blob, name);
		if (!ok) { hint('海报保存失败'); return false; }
		logInfo(TAG, `海报已生成 ${name}（${Math.round((blob.size || 0) / 1024)}KB, 画面 ${view.width}x${view.height}, 铺底=${info.drewBackdrop}, Logo=${info.drewLogo}）`);
		/* ★ 「生成之后不能一键打开文件所在位置」——桌面壳里直接给入口；
		   浏览器版没有下载目录语义，退回普通提示。 */
		const offered = await offerReveal(name, { title: '海报已保存' });
		/* 空画布没救回来时要说出来：图已经存了，但用户有权知道哪一层缺了 */
		if (blankLeft > 0) {
			hint(`海报已保存（有 ${blankLeft} 层画面没抓到，可稍后重试）`);
		} else if (!offered) {
			hint('海报已保存');
		}
		return true;
	} catch (e) {
		logWarn(TAG, '生成失败：', e && e.message ? e.message : e);
		hint('海报生成失败');
		return false;
	}
}

/** 「更多」菜单的子菜单项。**两套菜单共用这一份清单**（见下方说明）。 */
export function posterMenuItems() {
	return POSTER_FRAMES.map(f => ({
		key: `poster-${f.id}`,
		label: `${f.label}（${f.hint}）`,
		onClick: () => { generatePoster(f.id).catch((e) => logCatch(TAG, e)); },
	}));
}

/**
 * 在指定坐标弹出「选帧型」菜单。
 * ★ 底栏那套静态菜单（`#moreSubmenu` 里的 `.more-item`）是平铺列表，塞不下三个帧型，
 *   所以点它之后就地弹一张 `showCtxMenu` —— 与 `#moreBtn` 那条路径完全同一份数据。
 */
export function showPosterMenu(x, y) {
	try {
		showCtxMenu(posterMenuItems(), x, y);
	} catch (e) { logCatch(TAG, e); }
}

/**
 * ★★ 项目里「更多」菜单有**两套**，必须都挂（AGENTS 约束 14/21 早已写明）：
 *   · `#moreBtn`（播控列那颗）→ 90-eq.js 的 `openMoreMenu()` 动态菜单，
 *     **只在 cover 模式够得着**（其余模式 `.player-controls-wrapper` 整列隐藏）；
 *   · `#bottomMoreBtn` → 底栏 `#moreSubmenu` 那串静态 `.more-item`，
 *     歌词 / PV / 隧道等模式**只剩这一面**。
 *   只挂前者 = 除了 cover 模式，用户在任何歌词模式里都找不到入口（实测被用户点出来）。
 */
function wireBottomMoreItem() {
	if (typeof document === 'undefined') return;
	const item = document.getElementById('moreLyricPosterItem');
	if (!item || item.dataset.posterWired === '1') return;
	item.dataset.posterWired = '1';
	item.addEventListener('click', (ev) => {
		ev.stopPropagation();
		try { document.getElementById('moreSubmenu')?.classList.remove('open'); } catch (e) { logCatch(TAG, e); }
		openPosterStudio().catch((e) => logCatch(TAG, e));
	});
}

/* ============================ 交互式海报工坊 ============================ */

let _studioSession = null;

function collectSongLyrics(rawOverride) {
	const raw = Array.isArray(rawOverride)
		? rawOverride
		: ((typeof globalThis !== 'undefined' && Array.isArray(globalThis.lyrics)) ? globalThis.lyrics : []);
	const activeIdx = Number(typeof globalThis !== 'undefined' ? globalThis.activeLineIndex : -1);
	const out = [];
	let defaultIdx = -1;
	for (let i = 0; i < raw.length; i++) {
		const item = raw[i];
		const orig = String(item?.original ?? item?.text ?? '').trim();
		if (!orig) continue;
		const tr = String(item?.translation ?? '').trim();
		const isCurrent = i === activeIdx;
		if (isCurrent && defaultIdx < 0) defaultIdx = out.length;
		out.push({
			rawIdx: i,
			orig,
			trans: tr && tr !== '//' ? tr : '',
			isCurrent,
		});
	}
	if (defaultIdx < 0 && out.length) defaultIdx = 0;
	return { lines: out, defaultIdx };
}

function resolveCurrentFontFamily() {
	try {
		/* 优先读歌词画板区域此刻真实生效的字体，确保海报画面与底栏字体与歌词画板完全一致 */
		const lyricNode = document.querySelector('.lyrics-container .line.active .lrc-original')
			|| document.querySelector('.lyrics-container .line .lrc-original')
			|| document.querySelector('.lyrics-container');
		if (lyricNode) {
			const liveFf = getComputedStyle(lyricNode).fontFamily;
			if (liveFf && liveFf.trim()) return liveFf.trim();
		}
		const userFf = getComputedStyle(document.documentElement).getPropertyValue('--aria-user-font-family').trim();
		if (userFf) return userFf;
		const ff = getComputedStyle(document.documentElement).getPropertyValue('--app-font-family').trim();
		if (ff) return ff;
	} catch (e) { logCatch(TAG, e); }
	return '';
}

function songIdentityKey(s, collectedLines) {
	const t = s ? String(s.title || '') : '';
	const a = s ? String(s.artist || '') : '';
	const c = s ? String(s.cover || '') : '';
	const list = Array.isArray(collectedLines) ? collectedLines : [];
	const first = list.length ? String(list[0].orig || '') : '';
	const mid = list.length > 2 ? String(list[Math.floor(list.length / 2)].orig || '') : '';
	return `${t}|${a}|${c}|${list.length}|${first}|${mid}`;
}

/**
 * 海报工坊统一抓帧路由（全部按目标画幅原生尺寸 + 锁定会话歌曲渲染）：
 * 1) DOM 四模式（默认/歌词/飞白/词云）：走轻量 ~35 节点离屏原生舞台，100% 锁定打开工坊时的歌曲与原生画幅；
 * 2) 纯画布视觉器（诗境/版画/字缀/棱镜/画册/琉璃龛）：离屏渲染后直接 drawImage 出图（~15ms）；
 * 3) 其余混合视觉器（箱庭/浮墨/机械诗/镜幕/格律/穿行/活字）：按目标画幅尺寸在 #ariaPosterOffscreenHost 原生渲染。
 * 全程 0 触碰真实 .player-container，且不受后台切歌影响！
 */
async function captureForPosterStudio(targetMode, targetLineIndex, scaleOverride, frameId, fit, pinnedSession, showTranslation) {
	const desired = String(targetMode || modeKey() || 'cover');
	const effectiveCfg = resolveEffectiveModeSettings(desired, showTranslation);
	const { w: stageW, h: stageH } = nativeStageSizeFor(frameId || POSTER_DEFAULT_FRAME, desired, fit || 'safe');
	try {
		let view = null;
		if (DOM_MODES.has(desired)) {
			view = await capturePinnedDomMode(desired, targetLineIndex, stageW, stageH, scaleOverride, pinnedSession, effectiveCfg);
		} else {
			view = await captureOffscreenVisualMode(desired, targetLineIndex, scaleOverride, stageW, stageH, pinnedSession, effectiveCfg);
		}
		if (!view) return null;
		const m = measureCanvas(view);
		if (m.sd < 2 && m.opaqueRatio < 0.02) return null;
		return view;
	} catch (e) {
		logCatch(TAG, e);
		return null;
	}
}

export async function openPosterStudio() {
	if (typeof document === 'undefined') return false;
	const liveSong = currentSong();
	if (!liveSong || !liveSong.title) {
		hint(tx('请先播放一首歌'));
		return false;
	}

	if (_studioSession && typeof _studioSession.close === 'function') {
		try { _studioSession.close(); } catch (e) { logCatch(TAG, e); }
		_studioSession = null;
	}

	/* ★ 冻结打开工坊这一刻的歌曲/歌词/封面/情感词快照：
	   只要用户未关闭并重新打开工坊，后台切歌绝不篡改当前正在编辑的海报！ */
	const pinnedSession = createPinnedSession(liveSong);
	const song = pinnedSession.song;
	const allLines = pinnedSession.allLines;
	const defaultIdx = pinnedSession.defaultIdx;
	const originalMode = modeKey();
	const initialRawIdx = (defaultIdx >= 0 && allLines[defaultIdx]) ? allLines[defaultIdx].rawIdx : undefined;

	/* 预览 LRU 缓存（按 模式|画幅|适配|句号|本模式设置签名 缓存，修改模式设置后自动失效不读旧图；
	   淘汰与关闭时同步清零 Canvas 尺寸，立即归还 Chromium GPU 纹理显存） */
	const previewCache = new Map();
	const PREVIEW_CACHE_MAX = 12;
	const releaseCachedCanvas = (cv) => {
		if (!cv || cv === state.view) return;
		try {
			cv.width = 0;
			cv.height = 0;
		} catch (e) { logCatch(TAG, e); }
	};
	const cacheKeyOf = (mode, frame, fit, rawIdx, showTrans) => {
		const sig = settingsSignature(mode, resolveEffectiveModeSettings(mode, showTrans));
		return `${mode}|${frame}|${fit}|${rawIdx ?? 'cur'}|${sig}`;
	};
	const putCache = (key, canvas) => {
		if (!canvas) return;
		if (previewCache.has(key)) {
			const prev = previewCache.get(key);
			previewCache.delete(key);
			if (prev && prev !== canvas) releaseCachedCanvas(prev);
		}
		previewCache.set(key, canvas);
		while (previewCache.size > PREVIEW_CACHE_MAX) {
			const oldest = previewCache.keys().next().value;
			if (oldest === undefined) break;
			const evicted = previewCache.get(oldest);
			previewCache.delete(oldest);
			releaseCachedCanvas(evicted);
		}
	};

	const state = {
		style: 'stage',
		posterMode: originalMode,
		frame: POSTER_DEFAULT_FRAME,
		fit: 'safe',
		tone: 'dark',
		showTranslation: true,
		showBadge: true,
		selectedIndices: defaultIdx >= 0 ? [defaultIdx] : [],
		view: null,
		capturing: false,
		exporting: false,
	};

	const overlay = document.createElement('div');
	overlay.id = 'lyricPosterOverlay';
	overlay.className = 'search-overlay lp-studio-overlay';

	const shell = document.createElement('div');
	shell.className = 'search-modal lp-studio-modal';
	overlay.appendChild(shell);
	document.body.appendChild(overlay);

	let renderSeq = 0;
	let disposed = false;
	let pendingCapture = null;

	const selectedEntries = () => {
		const sorted = [...state.selectedIndices].sort((a, b) => a - b);
		return sorted
			.map((idx) => allLines[idx])
			.filter(Boolean)
			.map((x) => ({ original: x.orig, translation: x.trans }));
	};

	const currentSongSub = () => (song && song.artist ? `${song.title} · ${song.artist}` : (song ? song.title : ''));

	const studioOpts = (dpr, skipBlob) => ({
		style: state.style,
		frame: state.frame,
		fit: state.frame === 'native' ? 'cover' : state.fit,
		tone: state.tone,
		view: state.view,
		song,
		accent: pinnedSession.accent,
		footer: `Aria · ${today()}`,
		badge: tx(MODE_LABEL[state.posterMode] || state.posterMode),
		coverUrl: pinnedSession.coverUrl,
		lines: selectedEntries(),
		showTranslation: state.showTranslation,
		showBadge: state.showBadge,
		mode: state.posterMode,
		lightStage: isLightStageMode(state.posterMode),
		fontFamily: pinnedSession.fontFamily,
		dpr,
		skipBlob,
	});

	const ALL_POSTER_MODES = Object.keys(MODE_LABEL);

	const rawIdxOf = (selIdx) => {
		const it = Number.isInteger(selIdx) && selIdx >= 0 ? allLines[selIdx] : null;
		return it && Number.isInteger(it.rawIdx) ? it.rawIdx : undefined;
	};

	const scrollListToSelected = () => {
		const targetSel = state.selectedIndices.length ? state.selectedIndices[0] : defaultIdx;
		if (targetSel < 0) return;
		const lineList = shell.querySelector('#lpLineList');
		const curBtn = shell.querySelector(`[data-lp-line="${targetSel}"]`);
		if (lineList && curBtn) {
			lineList.scrollTop = Math.max(0, curBtn.offsetTop - Math.round((lineList.clientHeight - curBtn.offsetHeight) / 2));
		}
	};

	const renderControlsMarkup = () => {
		const isNative = state.frame === 'native';

		const modeButtons = ALL_POSTER_MODES.map((m) => {
			const active = state.posterMode === m ? ' active' : '';
			const label = tx(MODE_LABEL[m] || m);
			return `<button type="button" class="lp-mode-chip${active}" data-lp-mode="${esc(m)}" aria-pressed="${state.posterMode === m ? 'true' : 'false'}">${esc(label)}</button>`;
		}).join('');

		const framePills = POSTER_STUDIO_FRAMES.map((fr) => {
			const active = state.frame === fr.id ? ' active' : '';
			const ratioMap = { square: '1:1', portrait: '3:4', story: '9:16', native: '' };
			const sub = ratioMap[fr.id] ? `<span class="lp-pill-sub">${esc(ratioMap[fr.id])}</span>` : '';
			return `<button type="button" class="lp-pill${active}" data-lp-frame="${esc(fr.id)}" title="${esc(tx(fr.hint))}" aria-pressed="${state.frame === fr.id ? 'true' : 'false'}">${esc(tx(fr.label))}${sub}</button>`;
		}).join('');

		const lineItems = allLines.length
			? allLines.map((item, idx) => {
				const selected = state.selectedIndices.includes(idx);
				const cls = `lp-line-item${selected ? ' selected' : ''}${item.isCurrent ? ' is-current' : ''}`;
				const transHtml = item.trans ? `<span class="lp-line-trans">${esc(item.trans)}</span>` : '';
				return `<button type="button" class="${cls}" data-lp-line="${idx}" aria-pressed="${selected ? 'true' : 'false'}">
					<span class="lp-line-check" aria-hidden="true">${selected ? '✓' : ''}</span>
					<span class="lp-line-text">
						<span class="lp-line-orig">${esc(item.orig)}</span>
						${transHtml}
					</span>
				</button>`;
			}).join('')
			: `<div class="lp-empty-lines">${esc(tx('当前歌曲暂无歌词，仅展示歌曲封面与元数据'))}</div>`;

		const fitSection = !isNative ? `
			<div class="lp-section">
				<div class="lp-section-head">
					<span class="lp-section-label">${esc(tx('画面适配'))}</span>
					<span class="lp-section-hint">${esc(tx('完整保留可避免长句被左右裁切'))}</span>
				</div>
				<div class="lp-pill-row">
					<button type="button" class="lp-pill${state.fit === 'safe' ? ' active' : ''}" data-lp-fit="safe">${esc(tx('完整保留'))}</button>
					<button type="button" class="lp-pill${state.fit === 'cover' ? ' active' : ''}" data-lp-fit="cover">${esc(tx('裁切铺满'))}</button>
				</div>
			</div>` : '';

		const linesHint = tx('点击句行立即聚焦并居中该句');

		return `
			<div class="lp-controls-scroll">
				<div class="lp-section">
					<div class="lp-section-head">
						<span class="lp-section-label">${esc(tx('歌词视觉模式'))}</span>
						<span class="lp-section-hint">${esc(tx('全 18 种实景模式一键出图'))}</span>
					</div>
					<div class="lp-style-grid">${modeButtons}</div>
				</div>
				<div class="lp-section">
					<div class="lp-section-head">
						<span class="lp-section-label">${esc(tx('画幅比例'))}</span>
					</div>
					<div class="lp-pill-row">${framePills}</div>
				</div>
				${fitSection}
				<div class="lp-section">
					<div class="lp-option-bar">
						<label class="lp-toggle-chip">
							<input type="checkbox" id="lpShowTransChk"${state.showTranslation ? ' checked' : ''}>
							<span>${esc(tx('显示译文'))}</span>
						</label>
						<label class="lp-toggle-chip">
							<input type="checkbox" id="lpShowBadgeChk"${state.showBadge ? ' checked' : ''}>
							<span>${esc(tx('显示模式角标'))}</span>
						</label>
						<button type="button" class="lp-mini-btn" id="lpRecaptureBtn">${esc(tx('重新抓取画面'))}</button>
					</div>
				</div>
				<div class="lp-section">
					<div class="lp-section-head">
						<span class="lp-section-label">${esc(tx('挑选金句歌词'))}</span>
						<span class="lp-section-hint">${esc(linesHint)}</span>
					</div>
					${allLines.length ? `<div class="lp-option-bar"><button type="button" class="lp-mini-btn" id="lpSelectCurrentBtn">${esc(tx('仅选当前句'))}</button></div>` : ''}
					<div class="lp-line-list" id="lpLineList">${lineItems}</div>
				</div>
			</div>
			<div class="lp-studio-footer">
				<button type="button" class="lp-btn" id="lpCopyBtn">${esc(tx('复制图片'))}</button>
				<button type="button" class="lp-btn primary" id="lpSaveBtn">${esc(tx('保存高清 PNG'))}</button>
			</div>`;
	};

	const renderShellMarkup = () => `
			<div class="lp-studio-header">
				<div class="lp-studio-title-wrap">
					<h2 class="lp-studio-title" id="lpStudioTitle">${esc(tx('歌词海报工坊'))}</h2>
					<span class="lp-studio-subtitle" id="lpStudioSubtitle">${esc(currentSongSub())}</span>
				</div>
				<button type="button" class="search-close" id="lpCloseBtn" aria-label="${esc(tx('关闭'))}" title="${esc(tx('关闭'))}">
					<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
				</button>
			</div>
			<div class="lp-studio-body">
				<div class="lp-preview-stage">
					<div class="lp-preview-canvas-wrap">
						<canvas class="lp-preview-canvas" id="lpPreviewCanvas"></canvas>
						<div class="lp-preview-status" id="lpPreviewStatus">${esc(tx('正在渲染…'))}</div>
					</div>
					<div class="lp-preview-meta" id="lpPreviewMeta">${state.view ? '' : esc(tx('正在渲染…'))}</div>
				</div>
				<div class="lp-controls-col">${renderControlsMarkup()}</div>
			</div>`;

	const renderPreview = async () => {
		if (disposed || !overlay.isConnected) return;
		const seq = ++renderSeq;
		const cv = shell.querySelector('#lpPreviewCanvas');
		const statusEl = shell.querySelector('#lpPreviewStatus');
		const metaEl = shell.querySelector('#lpPreviewMeta');
		if (!cv) return;
		overlay.dataset.lpRendering = '1';
		cv.classList.add('is-busy');
		statusEl?.classList.add('visible');
		const previewDpr = 1.0;
		try {
			const res = await composeStudioPoster(studioOpts(previewDpr, true));
			if (disposed || !overlay.isConnected || seq !== renderSeq) return;
			const outCv = res.canvas;
			cv.width = outCv.width;
			cv.height = outCv.height;
			const ctx = cv.getContext('2d');
			if (ctx) {
				ctx.clearRect(0, 0, cv.width, cv.height);
				ctx.drawImage(outCv, 0, 0);
			}
			const logW = Math.round(outCv.width / previewDpr);
			const logH = Math.round(outCv.height / previewDpr);
			if (metaEl) {
				const noSnapNote = !state.view
					? ` · ${tx('当前画面暂无快照，已使用封面底图生成')}`
					: '';
				const modeLabel = tx(MODE_LABEL[state.posterMode] || state.posterMode);
				metaEl.textContent = `${logW} × ${logH} · ${modeLabel}${noSnapNote}`;
			}
		} catch (e) {
			logWarn(TAG, '工坊渲染失败：', e && e.message ? e.message : e);
			if (metaEl && !disposed && seq === renderSeq) {
				metaEl.textContent = tx('海报渲染失败，请重试');
			}
		} finally {
			if (!disposed && seq === renderSeq) {
				overlay.dataset.lpRendering = '0';
				cv.classList.remove('is-busy');
				statusEl?.classList.remove('visible');
			}
		}
	};

	const recaptureForLine = async (rawLineIdx, targetMode, forceRefresh = false) => {
		if (disposed) return;
		const desiredMode = targetMode || state.posterMode;
		const cKey = cacheKeyOf(desiredMode, state.frame, state.fit, rawLineIdx, state.showTranslation);
		if (!forceRefresh && previewCache.has(cKey)) {
			state.view = previewCache.get(cKey);
			renderPreview();
			return;
		}
		if (state.capturing) {
			pendingCapture = { rawLineIdx, targetMode: desiredMode, forceRefresh };
			return;
		}
		state.capturing = true;
		overlay.dataset.lpRendering = '1';
		const statusEl = shell.querySelector('#lpPreviewStatus');
		statusEl?.classList.add('visible');
		/* 让浏览器先绘制选中态与加载提示，避免点击瞬间主线程发卡 */
		await new Promise((r) => {
			if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(r, 0));
			else setTimeout(r, 0);
		});
		try {
			if (disposed) return;
			let fresh = await captureForPosterStudio(desiredMode, rawLineIdx, 1.0, state.frame, state.fit, pinnedSession, state.showTranslation);
			if (!fresh && desiredMode && !disposed) {
				await new Promise((r) => setTimeout(r, 150));
				fresh = await captureForPosterStudio(desiredMode, rawLineIdx, 1.0, state.frame, state.fit, pinnedSession, state.showTranslation);
			}
			if (fresh) {
				putCache(cKey, fresh);
				state.view = fresh;
			}
		} finally {
			state.capturing = false;
		}
		if (disposed) return;
		if (pendingCapture) {
			const next = pendingCapture;
			pendingCapture = null;
			void recaptureForLine(next.rawLineIdx, next.targetMode, next.forceRefresh);
			return;
		}
		renderPreview();
	};

	const runExport = async (kind) => {
		if (state.exporting || disposed) return;
		state.exporting = true;
		const copyBtn = shell.querySelector('#lpCopyBtn');
		const saveBtn = shell.querySelector('#lpSaveBtn');
		if (copyBtn) copyBtn.disabled = true;
		if (saveBtn) saveBtn.disabled = true;
		const activeBtn = kind === 'copy' ? copyBtn : saveBtn;
		const prevLabel = activeBtn ? activeBtn.textContent : '';
		if (activeBtn) activeBtn.textContent = tx('正在生成…');
		try {
			/* 导出高清成图前按目标画幅原生尺寸 + 1.6× 精细倍率补抓（始终锁定 pinnedSession） */
			const exportRaw = rawIdxOf(state.selectedIndices.length ? state.selectedIndices[0] : defaultIdx);
			const hdView = await captureForPosterStudio(state.posterMode, exportRaw, 1.6, state.frame, state.fit, pinnedSession, state.showTranslation);
			if (hdView) state.view = hdView;
			const res = await composeStudioPoster(studioOpts(2, false));
			const blob = res && res.blob;
			if (!blob) throw new Error('empty poster blob');
			if (kind === 'copy') {
				if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
					hint(tx('当前环境不支持直接复制图片，请点击保存'));
					return;
				}
				await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
				hint(tx('海报已复制到剪贴板'));
			} else {
				const name = posterFileName(song, state.frame, 'png');
				const ok = await saveBlob(blob, name);
				if (!ok) {
					hint(tx('海报保存失败'));
					return;
				}
				logInfo(TAG, `海报工坊已导出 ${name}（${Math.round((blob.size || 0) / 1024)}KB, style=${state.style}）`);
				const offered = await offerReveal(name, { title: tx('海报已保存') });
				if (!offered) hint(tx('海报已保存'));
			}
		} catch (e) {
			logCatch(TAG, e);
			hint(kind === 'copy' ? tx('海报复制失败') : tx('海报保存失败'));
		} finally {
			state.exporting = false;
			if (!disposed) {
				const cBtn = shell.querySelector('#lpCopyBtn');
				const sBtn = shell.querySelector('#lpSaveBtn');
				if (cBtn) cBtn.disabled = false;
				if (sBtn) sBtn.disabled = false;
				if (activeBtn && activeBtn.isConnected) activeBtn.textContent = prevLabel;
			}
		}
	};

	const mountAndBind = () => {
		const prevListScroll = shell.querySelector('#lpLineList')?.scrollTop || 0;
		const prevCtrlScroll = shell.querySelector('.lp-controls-scroll')?.scrollTop || 0;
		const existingCol = shell.querySelector('.lp-controls-col');
		if (existingCol && shell.querySelector('#lpPreviewCanvas')) {
			const titleEl = shell.querySelector('#lpStudioTitle');
			if (titleEl) titleEl.textContent = tx('歌词海报工坊');
			const subEl = shell.querySelector('#lpStudioSubtitle');
			if (subEl) subEl.textContent = currentSongSub();
			const closeBtn = shell.querySelector('#lpCloseBtn');
			if (closeBtn) {
				const clLabel = tx('关闭');
				closeBtn.setAttribute('aria-label', clLabel);
				closeBtn.setAttribute('title', clLabel);
			}
			const statusEl = shell.querySelector('#lpPreviewStatus');
			if (statusEl) statusEl.textContent = tx('正在渲染…');
			existingCol.innerHTML = renderControlsMarkup();
		} else {
			shell.innerHTML = renderShellMarkup();
			shell.querySelector('#lpCloseBtn')?.addEventListener('click', () => {
				if (_studioSession) _studioSession.close();
			});
		}
		const listEl = shell.querySelector('#lpLineList');
		const ctrlEl = shell.querySelector('.lp-controls-scroll');
		if (listEl && prevListScroll) listEl.scrollTop = prevListScroll;
		if (ctrlEl && prevCtrlScroll) ctrlEl.scrollTop = prevCtrlScroll;

		shell.querySelectorAll('[data-lp-mode]').forEach((btn) => {
			btn.addEventListener('click', () => {
				const nextMode = btn.getAttribute('data-lp-mode');
				if (!nextMode || nextMode === state.posterMode) return;
				state.posterMode = nextMode;
				mountAndBind();
				const curRaw = rawIdxOf(state.selectedIndices.length ? state.selectedIndices[0] : defaultIdx);
				void recaptureForLine(curRaw, nextMode, false);
			});
		});

		shell.querySelectorAll('[data-lp-frame]').forEach((btn) => {
			btn.addEventListener('click', () => {
				const nextFrame = btn.getAttribute('data-lp-frame');
				if (!nextFrame || nextFrame === state.frame) return;
				state.frame = nextFrame;
				mountAndBind();
				/* 切换画幅（1:1 / 3:4 / 9:16 / 原画幅）时按新比例原生渲染，绝不拿 16:9 延展 */
				const curRaw = rawIdxOf(state.selectedIndices.length ? state.selectedIndices[0] : defaultIdx);
				void recaptureForLine(curRaw, state.posterMode, false);
			});
		});

		shell.querySelectorAll('[data-lp-fit]').forEach((btn) => {
			btn.addEventListener('click', () => {
				const nextFit = btn.getAttribute('data-lp-fit');
				if (!nextFit || nextFit === state.fit) return;
				state.fit = nextFit;
				mountAndBind();
				const curRaw = rawIdxOf(state.selectedIndices.length ? state.selectedIndices[0] : defaultIdx);
				void recaptureForLine(curRaw, state.posterMode, false);
			});
		});

		shell.querySelector('#lpShowTransChk')?.addEventListener('change', (ev) => {
			state.showTranslation = !!ev.target.checked;
			const curRaw = rawIdxOf(state.selectedIndices.length ? state.selectedIndices[0] : defaultIdx);
			void recaptureForLine(curRaw, state.posterMode, false);
		});

		shell.querySelector('#lpShowBadgeChk')?.addEventListener('change', (ev) => {
			state.showBadge = !!ev.target.checked;
			renderPreview();
		});

		shell.querySelector('#lpRecaptureBtn')?.addEventListener('click', () => {
			const curRaw = rawIdxOf(state.selectedIndices.length ? state.selectedIndices[0] : defaultIdx);
			void recaptureForLine(curRaw, state.posterMode, true);
		});

		shell.querySelector('#lpSelectCurrentBtn')?.addEventListener('click', () => {
			state.selectedIndices = defaultIdx >= 0 ? [defaultIdx] : (allLines.length ? [0] : []);
			mountAndBind();
			scrollListToSelected();
			const curRaw = rawIdxOf(state.selectedIndices[0]);
			void recaptureForLine(curRaw, state.posterMode, false);
		});

		shell.querySelector('#lpLineList')?.addEventListener('click', (ev) => {
			const row = ev.target?.closest?.('[data-lp-line]');
			if (!row) return;
			const idx = Number(row.getAttribute('data-lp-line'));
			if (!Number.isInteger(idx) || idx < 0 || idx >= allLines.length) return;
			state.selectedIndices = [idx];
			mountAndBind();
			void recaptureForLine(rawIdxOf(idx), state.posterMode, false);
		});

		shell.querySelector('#lpCopyBtn')?.addEventListener('click', () => { runExport('copy'); });
		shell.querySelector('#lpSaveBtn')?.addEventListener('click', () => { runExport('save'); });
	};

	const onLangChange = () => {
		if (disposed || !overlay.isConnected) return;
		mountAndBind();
		renderPreview();
	};
	window.addEventListener('aria:languagechange', onLangChange);

	mountAndBind();
	/* 打开浮层后立即呈现工坊并定位默认句，首帧预览异步不阻塞弹窗弹出 */
	scrollListToSelected();

	_studioSession = openOverlay(overlay, {
		shell: '.lp-studio-modal',
		labelledBy: '#lpStudioTitle',
		escClose: true,
		backdropClose: true,
		removeOnClose: true,
		onClose: () => {
			disposed = true;
			const prevView = state.view;
			state.view = null;
			for (const cv of previewCache.values()) {
				try { if (cv) { cv.width = 0; cv.height = 0; } } catch (e) { logCatch(TAG, e); }
			}
			previewCache.clear();
			if (prevView) {
				try { prevView.width = 0; prevView.height = 0; } catch (e) { logCatch(TAG, e); }
			}
			const previewEl = overlay.querySelector('#lpPreviewCanvas');
			if (previewEl) {
				try { previewEl.width = 0; previewEl.height = 0; } catch (e) { logCatch(TAG, e); }
			}
			overlay.classList.remove('visible');
			window.removeEventListener('aria:languagechange', onLangChange);
			destroyOffscreenStage();
			if (_studioSession && _studioSession.el === overlay) _studioSession = null;
		},
	});
	overlay.classList.add('visible');

	void recaptureForLine(initialRawIdx, originalMode, false);
	return true;
}

wireBottomMoreItem();

/* ============================ 注册 ============================ */

try {
	const A = typeof window !== 'undefined' ? window.Aria : null;
	if (A) {
		A.poster = {
			generate: generatePoster, openStudio: openPosterStudio,
			menuItems: posterMenuItems, frames: POSTER_FRAMES,
			captureView, showMenu: showPosterMenu,
			get lastCaptureStats() { return _lastCaptureStats; },
		};
	}
} catch (e) { logCatch(TAG, e); }

export { POSTER_FRAMES, POSTER_STUDIO_FRAMES, POSTER_STYLES, posterFrameFor, HIDE_SELECTORS };
