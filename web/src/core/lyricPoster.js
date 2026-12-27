/**
 * lyricPoster.js — 歌词海报合成（需求 2）
 *
 * ★★ 本模块**不再自己画歌词**。上一版自绘了一张「封面 + 歌词 + 歌名」的卡片，
 *    被用户直接否掉：「不能用现有歌词模式吗」—— 对，海报要的就是**用户此刻看到的那个画面**。
 *    所以现在的分工是：
 *      · `core/domSnapshot.js` 负责把**真实 DOM 视图**光栅化成位图（真歌词、真字体、
 *        真高亮、真模糊、真背景）；
 *      · 本模块只负责**排版**：把那张画面当主体，加一层无缝的模糊铺底 + 一条信息栏。
 *
 * ★★ 版式的三条硬规则（都是用户逐条投诉换来的，别再改回去）：
 *   ① **不许有「毛玻璃框」**。上一版把主体画成一块圆角矩形：底板 + 1.5px 白描边 +
 *      42px 投影。用户的反馈是「底下多出了一个毛玻璃框 去掉」——在方图里那圈描边
 *      读起来就是一块玻璃板。现在**不画任何边框/圆角/投影**，主体直接落在铺底上。
 *   ② **铺底必须用「画面自己」拉伸模糊**，不能用封面。封面与画面是两张图，
 *      色调对不上，交界处就露出一块整齐的色带（用户实测「毛玻璃框」的另一半来源）。
 *      画面自己拉伸 1.35 倍再重模糊，畸变看不出来、色调完全一致 ⇒ 真正无缝。
 *      封面只在拿不到画面时兜底。
 *   ③ **能铺满就铺满**。全屏类视觉模式（诗镜 / 版画 / 格律 / 穿行 / 活字）本来就是
 *      满屏画面，`contain` 会留出上下两条带 —— 用户原话「穿行海报不应该在毛玻璃框里面
 *      显示 而是整个上方页面」。这些模式用 `cover` 裁切铺满整张海报。
 *      文字类（歌词 / 飞白 / 词云）**不能裁**（会把整行字切掉），才走 `contain` + 铺底。
 *
 * 帧型（frame）：
 *   native  原画幅 —— 完全不裁不缩，下面外挂一条信息栏（最保真）
 *   square  1:1   —— 主体铺满/内嵌居中，信息栏叠在下缘
 *   story   9:16  —— 同上，更高
 *
 * 纯函数（颜色 / 折行 / 文件名 / **版式计算**）与绘制分离，前者可在 node 直接测。
 */

import { logCatch } from '../services/log.js';

/* ============================ 常量 ============================ */

export const POSTER_FONT = "'PingFang SC','Microsoft YaHei','Noto Sans SC','Source Han Sans SC',system-ui,-apple-system,'Segoe UI',sans-serif";

/** 水印 Logo：标题栏用的就是这一张（`server.py` 把 `/icons/` 映射到 `src-tauri/icons`）。 */
export const POSTER_LOGO_URL = '/icons/icon.png';

/** 帧型定义。几何由 `layoutFor` 算出，这里只放「意图」。 */
export const POSTER_FRAMES = [
	{
		id: 'native', label: '原画幅', hint: '保留播放器画面比例',
		w: 0, h: 0,                        /* 0 = 跟随画面尺寸 */
		infoH: 104, cover: 72, padX: 44, infoOverlay: false,
	},
	{
		id: 'square', label: '方图', hint: '1:1 · 朋友圈 / Instagram',
		w: 1080, h: 1080,
		infoH: 188, cover: 104, padX: 56, infoOverlay: true,
	},
	{
		id: 'story', label: '竖图', hint: '9:16 · 小红书 / 故事',
		w: 1080, h: 1920,
		infoH: 220, cover: 116, padX: 56, infoOverlay: true,
	},
];

export const POSTER_DEFAULT_FRAME = 'square';

/** 海报工坊扩展画幅（保留 POSTER_FRAMES 三项兼容旧契约，额外增设 3:4 画报） */
/** @type {any[]} */
export const POSTER_STUDIO_FRAMES = [
	POSTER_FRAMES[1],
	{
		id: 'portrait', label: '画报', hint: '3:4 · 小红书 / 海报',
		w: 1080, h: 1440,
		infoH: 204, cover: 108, padX: 56, infoOverlay: true,
	},
	POSTER_FRAMES[2],
	POSTER_FRAMES[0],
].filter(Boolean);

/**
 * 取帧参数（支持工坊扩展 `portrait`）；未知 id 回落到默认帧（默认帧必在表里）。
 * @param {string} [id]
 * @returns {Record<string, any>}
 */
export function posterFrameFor(id) {
	return /** @type {any} */ (
		POSTER_FRAMES.find(f => f && f.id === id)
		|| POSTER_STUDIO_FRAMES.find(f => f && f.id === id)
		|| POSTER_FRAMES.find(f => f && f.id === POSTER_DEFAULT_FRAME)
	);
}

/**
 * 「整屏画面」类模式：主体已经是满屏视觉效果，海报里要**裁切铺满**而不是内嵌。
 * ★ 反过来，歌词 / 飞白 / 词云的整行文字横跨画面宽度，裁一下就切字 —— 必须内嵌。
 */
export const FULL_BLEED_MODES = new Set([
    'cover', 'pv', 'tempera', 'tunnel', 'dimension', 'letterpress', 'neon', 'jizura', 'prism', 'astrolabe', 'vitrail', 'focalcut', 'sumi', 'automaton', 'echomap', 'shadowplay', 'linebreak', 'mist', 'weave', 'hakoniwa', 'voxelium',
]);

/** 存在横向整行排版的模式：在 safe 适配下优先保持完整画宽，不切掉首尾字符 */
export const TEXT_SAFE_MODES = new Set([
    'cover', 'lyrics', 'flyin', 'wordcloud', 'letterpress', 'dimension', 'tempera', 'astrolabe', 'jizura', 'echomap', 'shadowplay', 'linebreak',
]);

/** @param {string} [mode] @returns {boolean} */
export function isFullBleedMode(mode) {
	return FULL_BLEED_MODES.has(String(mode || ''));
}

/**
 * 抓帧就绪判据（2026-10-05 修）。
 *
 * 起因：给海报流程加"没歌词就别出图"的守卫时，判据写成了"DOM 里有没有可见的
 * `.line/.word`"。但**画布绘字的模式**（pv/sonnet、tempera，以及 tunnel/dimension）
 * 恰恰把 `.lyrics-area-wrapper` 整个 `display:none`（pv.css / viewmode.css），
 * 歌词由 Pixi/WebGL 画在 canvas 上 —— 于是这些模式的 DOM 歌词节点**永远不可见**，
 * 判据恒为 0，海报流程对它们**必然**报"没有歌词文字"并拒绝出图。
 *
 * 正确判据：**DOM 可见歌词** 或 **有可见且已拿到尺寸的画布**，满足其一即为"可抓"。
 * 刻意不用"模式清单"来判断走哪条路：模式清单会漂移（新增模式忘登记就再次误杀），
 * 而"有没有可见歌词 / 有没有像样的画布"是当下的客观事实。
 *
 * @param {{lyricNodes?:number, canvases?:number}} probe
 */
export function captureIsRenderable(probe) {
	const p = probe || {};
	return (Number(p.lyricNodes) || 0) > 0 || (Number(p.canvases) || 0) > 0;
}

/* ============================ 纯函数：几何 ============================ */

/** 等比「内嵌」：既放得下，又不变形。 */
/**
 * @param {number} iw
 * @param {number} ih
 * @param {number} bx
 * @param {number} by
 * @param {number} bw
 * @param {number} bh
 * @returns {{x:number, y:number, w:number, h:number}}
 */
export function containRect(iw, ih, bx, by, bw, bh) {
	const w = Math.max(1, Number(iw) || 1);
	const h = Math.max(1, Number(ih) || 1);
	const s = Math.min(bw / w, bh / h);
	const dw = w * s;
	const dh = h * s;
	return { x: bx + (bw - dw) / 2, y: by + (bh - dh) / 2, w: dw, h: dh };
}

/** 等比「铺满」（多余部分居中裁掉），用于背景铺底与主体裁切。 */
/**
 * @param {number} iw
 * @param {number} ih
 * @param {number} bx
 * @param {number} by
 * @param {number} bw
 * @param {number} bh
 * @returns {{x:number, y:number, w:number, h:number}}
 */
export function coverRect2(iw, ih, bx, by, bw, bh) {
	const w = Math.max(1, Number(iw) || 1);
	const h = Math.max(1, Number(ih) || 1);
	const s = Math.max(bw / w, bh / h);
	const dw = w * s;
	const dh = h * s;
	return { x: bx + (bw - dw) / 2, y: by + (bh - dh) / 2, w: dw, h: dh };
}

/** 由帧参数算信息栏里那些文字的几何（native 与 overlay 共用）。 */
/**
 * @param {{cover:number, padX:number, infoH:number, [k:string]:any}} frame 帧定义（含 cover/padX/infoH）
 * @param {number} W
 * @param {number} _H 画布高度：几何全由 frame.cover/padX/infoH 推出，不读 H
 * @param {number} infoY
 * @returns {PosterInfoGeometry}
 */
function infoGeometry(frame, W, _H, infoY) {
	const cover = frame.cover;
	const padX = frame.padX;
	const titleSize = Math.round(cover * 0.42);
	const footSize = Math.max(17, Math.round(cover * 0.185));
	return {
		y: infoY, h: frame.infoH, padX,
		cover, coverX: padX, coverY: infoY + (frame.infoH - cover) / 2,
		textX: padX + cover + Math.round(cover * 0.26),
		titleY: infoY + frame.infoH * 0.44,
		artistY: infoY + frame.infoH * 0.44 + Math.round(cover * 0.34),
		/* 底行（水印行）压在信息栏下缘 */
		footY: infoY + frame.infoH - Math.round(footSize * 1.35),
		titleSize,
		artistSize: Math.round(cover * 0.24),
		footSize,
		logoSize: Math.round(footSize * 1.25),
		/* 标题折行可用的显示宽度（displayWidth 单位） */
		textUnits: Math.max(8, Math.floor((W - padX * 2 - cover - 40) / (titleSize * 0.62))),
	};
}

/**
 * 信息栏内文字的几何（`infoGeometry` 的产出）。
 * @typedef {object} PosterInfoGeometry
 * @property {number} y 信息栏顶边
 * @property {number} h 信息栏高
 * @property {number} padX 左右内边距
 * @property {number} cover 封面缩略图边长
 * @property {number} coverX
 * @property {number} coverY
 * @property {number} textX 文字块左边
 * @property {number} titleY
 * @property {number} artistY
 * @property {number} footY 水印行基线
 * @property {number} titleSize
 * @property {number} artistSize
 * @property {number} footSize
 * @property {number} logoSize
 * @property {number} textUnits 标题折行可用的显示宽度
 */

/**
 * 海报几何（`layoutFor` 的产出）—— 「版式」这件事的唯一真相。
 * @typedef {object} PosterLayout
 * @property {string} frameId
 * @property {number} W 画布宽（CSS px）
 * @property {number} H 画布高（CSS px）
 * @property {boolean} hasBackdrop
 * @property {boolean} infoOverlay
 * @property {number} radius
 * @property {boolean} fullBleed
 * @property {{x:number, y:number, w:number, h:number}} heroRect 主体绘制矩形
 * @property {{x:number, y:number, w:number, h:number}|null} backdropRect
 * @property {number} viewW
 * @property {number} viewH
 * @property {PosterInfoGeometry} info
 */

/**
 * 算出整张海报的几何 —— 「版式」这件事的唯一真相（纯函数，可单测）。
 * @param {string} frameId
 * @param {number} viewW 捕获画面宽（CSS px）
 * @param {number} viewH 捕获画面高（CSS px）
 * @param {string} [mode] 当前视图模式（决定铺满还是内嵌，见 `FULL_BLEED_MODES`）
 * @param {{fit?: string}} [opts]
 * @returns {PosterLayout}
 */
export function layoutFor(frameId, viewW, viewH, mode, opts = {}) {
	const f = posterFrameFor(frameId);
	const vw = Math.max(1, Math.round(Number(viewW) || 1));
	const vh = Math.max(1, Math.round(Number(viewH) || 1));
	const fullByMode = isFullBleedMode(mode);
	const isNative = f.id === 'native' || !f.w || !f.h;

	if (isNative) {
		/* 原画幅：信息栏外挂在画面**下方**，所以画布高 = 画面高 + 信息栏高 */
		const infoH = Math.max(72, Math.min(f.infoH, Math.round(vh * 0.4)));
		const H = vh + infoH;
		/** @type {any} */
		const base = { ...f, infoH };
		return {
			frameId: 'native', W: vw, H, hasBackdrop: false, infoOverlay: false, radius: 0,
			fullBleed: false,
			heroRect: { x: 0, y: 0, w: vw, h: vh },
			backdropRect: null, viewW: vw, viewH: vh,
			info: infoGeometry(base, vw, H, vh),
		};
	}

	const W = f.w;
	const H = f.h;
	const infoH = Math.min(f.infoH, Math.round(H * 0.26));
	/** @type {any} */
	const base = { ...f, infoH };
	/* 主体可用区 = 整幅减掉信息栏。 */
	const availH = H - infoH;
	const fit = opts && opts.fit ? String(opts.fit) : 'auto';
	let full = fullByMode;
	if (fit === 'contain') {
		full = false;
	} else if (fit === 'cover') {
		full = true;
	} else if (fit === 'safe') {
		const cropWidthRatio = (availH * (vw / vh)) / W;
		if (TEXT_SAFE_MODES.has(String(mode || '')) || cropWidthRatio > 1.15) {
			full = false;
		}
	}
	return {
		frameId: f.id, W, H, hasBackdrop: true, infoOverlay: true, radius: 0,
		fullBleed: full,
		heroRect: full
			? coverRect2(vw, vh, 0, 0, W, H)
			: containRect(vw, vh, 0, 0, W, availH),
		backdropRect: { x: 0, y: 0, w: W, h: H },
		viewW: vw, viewH: vh,
		info: infoGeometry(base, W, H, H - infoH),
	};
}

/** 海报文件名后缀用的帧标签。 */
/** @param {string} frameId @returns {string} */
export function frameTag(frameId) {
	const f = posterFrameFor(frameId);
	if (f.id === 'story') return '9x16';
	if (f.id === 'portrait') return '3x4';
	return f.id === 'square' ? '1x1' : 'full';
}

/* ============================ 纯函数：文本 / 颜色 / 文件名 ============================ */

const RE_WIDE = /[\u1100-\u115F\u2E80-\u303E\u3041-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uA000-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/;

/** @param {string} ch @returns {number} */
export function charWidth(ch) {
	return RE_WIDE.test(ch) ? 2 : 1;
}

/** @param {string} s @returns {number} */
export function displayWidth(s) {
	let n = 0;
	for (const ch of String(s == null ? '' : s)) n += charWidth(ch);
	return n;
}

/** 按显示宽度折行（标题太长时用）。至少返回一项。 */
/**
 * @param {string} text
 * @param {number} maxUnits
 * @returns {string[]}
 */
export function wrapDisplay(text, maxUnits) {
	const max = Math.max(1, Math.floor(Number(maxUnits)) || 1);
	const out = [];
	for (const para of String(text == null ? '' : text).split('\n')) {
		let line = '';
		let w = 0;
		for (const ch of [...para]) {
			const cw = charWidth(ch);
			if (w + cw > max && line !== '') {
				const sp = cw === 1 ? line.lastIndexOf(' ') : -1;
				if (sp > 0 && line.length - sp <= 12) {
					out.push(line.slice(0, sp));
					line = line.slice(sp + 1) + ch;
					w = displayWidth(line);
				} else {
					out.push(line);
					line = ch;
					w = cw;
				}
			} else {
				line += ch;
				w += cw;
			}
		}
		out.push(line);
	}
	return out.length ? out : [''];
}

/** @param {string} c @returns {any} */
export function parseColor(c) {
	if (typeof c !== 'string') return null;
	const s = c.trim();
	let m = /^#([0-9a-f]{3})$/i.exec(s);
	if (m) {
		const [r, g, b] = (/** @type {string} */ (m[1])).split('').map(x => parseInt(x + x, 16));
		return { r, g, b };
	}
	m = /^#([0-9a-f]{6})$/i.exec(s);
	if (m) {
		const v = parseInt(/** @type {string} */ (m[1]), 16);
		return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
	}
	m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(s);
	if (m) {
		return {
			r: Math.max(0, Math.min(255, Math.round(Number(m[1])))),
			g: Math.max(0, Math.min(255, Math.round(Number(m[2])))),
			b: Math.max(0, Math.min(255, Math.round(Number(m[3])))),
		};
	}
	return null;
}

/** @param {number} n @returns {number} */
function clamp255(n) { return Math.max(0, Math.min(255, Math.round(n))); }

/** @param {string} c @param {number} a @returns {string} */
export function withAlpha(c, a) {
	const p = parseColor(c);
	if (!p) return c;
	const alpha = Math.max(0, Math.min(1, Number(a)));
	return `rgba(${p.r},${p.g},${p.b},${alpha})`;
}

/**
 * @param {string} c1
 * @param {string} c2
 * @param {number} t 0~1
 * @returns {string}
 */
export function mixColor(c1, c2, t) {
	const k = Math.max(0, Math.min(1, Number(t)));
	const a = parseColor(c1) || { r: 232, g: 190, b: 106 };
	const b = parseColor(c2) || { r: 0, g: 0, b: 0 };
	return '#' + ['r', 'g', 'b'].map(key => { const pa = /** @type {Record<string, number>} */ (a); const pb = /** @type {Record<string, number>} */ (b); return clamp255((/** @type {number} */ (pa[key])) + ((/** @type {number} */ (pb[key])) - (/** @type {number} */ (pa[key]))) * k); })
		.map(v => v.toString(16).padStart(2, '0')).join('');
}

/** @param {string} c @returns {number} */
export function luminance(c) {
	const p = parseColor(c);
	if (!p) return 0;
	/** @param {number} v */
	const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
	return 0.2126 * f(p.r) + 0.7152 * f(p.g) + 0.0722 * f(p.b);
}

/**
 * @param {any} s
 * @param {number} [max]
 * @returns {string}
 */
export function safeFileToken(s, max = 40) {
	return String(s == null ? '' : s)
		/* eslint-disable-next-line no-control-regex */
		.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, max);
}

/**
 * @param {any} song
 * @param {string} frameId
 * @param {string} [ext]
 * @returns {string}
 */
export function posterFileName(song, frameId, ext = 'png') {
	const s = song || {};
	const title = safeFileToken(s.title || s.name || s.song) || 'Aria';
	const artist = safeFileToken(s.artist || s.singer);
	const parts = [title];
	if (artist && artist !== '未知歌手') parts.push(artist);
	parts.push(frameTag(frameId));
	return `${parts.join(' - ')}.${ext}`;
}

/* ============================ 绘制 ============================ */

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {number} r
 * @returns {void}
 */
function roundRectPath(ctx, x, y, w, h, r) {
	const rr = Math.max(0, Math.min(r, w / 2, h / 2));
	if (typeof ctx.roundRect === 'function') { ctx.beginPath(); ctx.roundRect(x, y, w, h, rr); return; }
	ctx.beginPath();
	ctx.moveTo(x + rr, y);
	ctx.arcTo(x + w, y, x + w, y + h, rr);
	ctx.arcTo(x + w, y + h, x, y + h, rr);
	ctx.arcTo(x, y + h, x, y, rr);
	ctx.arcTo(x, y, x + w, y, rr);
	ctx.closePath();
}

/** 取图像真实尺寸（canvas / img / ImageBitmap 通用）。 */
/**
 * @param {any} img
 * @param {number} fallbackW
 * @param {number} fallbackH
 * @returns {{w:number, h:number}}
 */
function srcSize(img, fallbackW, fallbackH) {
	return {
		w: Math.max(1, Number(img.width || img.naturalWidth) || fallbackW || 1),
		h: Math.max(1, Number(img.height || img.naturalHeight) || fallbackH || 1),
	};
}

/**
 * 海报上的歌曲信息（字段随数据源而异，取到哪个用哪个）。
 * @typedef {object} PosterSong
 * @property {string} [title]
 * @property {string} [name]
 * @property {string} [song]
 * @property {string} [artist]
 * @property {string} [singer]
 * @property {string} [album]
 */

/**
 * 画一张海报。坐标一律是逻辑像素；DPR 由调用方在外层 `ctx.scale()`。
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} opts
 * @param {PosterLayout} [opts.layout]  来自 `layoutFor`
 * @param {CanvasImageSource} opts.view  捕获到的**真实画面**（必需）
 * @param {(CanvasImageSource & {width?:number, height?:number})} [opts.cover]
 * @param {CanvasImageSource} [opts.logo]  右下角水印用的应用图标
 * @param {PosterSong} [opts.song]
 * @param {string} [opts.accent]
 * @param {string} [opts.footer]
 * @param {string} [opts.badge]
 * @param {string} [opts.fontFamily]
 * @param {boolean} [opts.lightStage]
 * @returns {{drewView:boolean, drewBackdrop:boolean, drewLogo:boolean, titleLines:number}}
 */
export function drawPoster(ctx, opts) {
	const L = (opts && opts.layout) || layoutFor('native', 1280, 720);
	const W = L.W;
	const H = L.H;
	const font = (opts && opts.fontFamily) || POSTER_FONT;
	const accent = (opts && opts.accent) || '#E8BE6A';
	const view = (opts && opts.view) || null;
	const song = (opts && opts.song) || {};
	const cover = (opts && opts.cover) || null;
	const logo = (opts && opts.logo) || null;
	const lightStage = Boolean(opts && opts.lightStage);
	let drewBackdrop = false;

	/* ① 底 */
	ctx.fillStyle = lightStage ? '#dce4f0' : '#08080a';
	ctx.fillRect(0, 0, W, H);

	/* ② 铺底：**画面自己**拉伸铺满 + 重模糊。
	   ★★ 绝不能用封面：封面和画面是两张图，色调一对不上，交界处就露出一块整齐的色块，
	   用户看到的正是那个「毛玻璃框」。用画面自己拉伸（畸变被重模糊吃掉）⇒ 真正无缝。
	   浅色舞台（如 M3E Light / 液态玻璃浅色）保持与画面一致的明度，不压出上下两条黑带。 */
	if (L.hasBackdrop) {
		const bgSrc = view || cover;
		if (bgSrc) {
			const bs = srcSize(bgSrc, L.viewW, L.viewH);
			/* 内嵌模式下外扩 14% 绘制模糊铺底，避免 canvas filter:blur 在画布四边向内渗出灰黑边影 */
			const pad = L.fullBleed ? 0 : Math.round(Math.max(W, H) * 0.14);
			const br = pad > 0
				? coverRect2(bs.w, bs.h, -pad, -pad, W + pad * 2, H + pad * 2)
				: { x: 0, y: 0, w: W, h: H };
			ctx.save();
			try {
				ctx.filter = lightStage
					? `blur(${Math.round(Math.min(W, H) * 0.055)}px) saturate(1.14) brightness(0.96)`
					: `blur(${Math.round(Math.min(W, H) * 0.055)}px) saturate(1.12) brightness(0.52)`;
			} catch (e) { logCatch('poster', e); }
			try { ctx.drawImage(bgSrc, br.x, br.y, br.w, br.h); drewBackdrop = true; } catch (e) { logCatch('poster', e); }
			ctx.restore();
			ctx.save();
			ctx.fillStyle = lightStage ? 'rgba(255,255,255,0.06)' : 'rgba(6,6,8,0.22)';
			ctx.fillRect(0, 0, W, H);
			const aura = ctx.createRadialGradient(W / 2, H * 0.36, 0, W / 2, H * 0.36, Math.max(W, H) * 0.65);
			aura.addColorStop(0, withAlpha(accent, lightStage ? 0.14 : 0.22));
			aura.addColorStop(1, lightStage ? 'rgba(255,255,255,0)' : 'rgba(6,6,8,0)');
			ctx.fillStyle = aura;
			ctx.fillRect(0, 0, W, H);
			ctx.restore();
		}
	}

	/* ③ 主体：真实画面。**无边框、无圆角、无投影**（见文件头 ①）。 */
	const hr = L.heroRect;
	if (view) {
		ctx.save();
		try { ctx.drawImage(view, hr.x, hr.y, hr.w, hr.h); } catch (e) { logCatch('poster', e); }
		ctx.restore();
	} else if (L.radius > 0) {
		ctx.save();
		roundRectPath(ctx, hr.x, hr.y, hr.w, hr.h, L.radius);
		ctx.fillStyle = mixColor(accent, '#000000', 0.78);
		ctx.fill();
		ctx.restore();
	}

	/* ③b 边缘收敛：内嵌模式下柔和化上下接缝，消去硬切横边感，并压暗角落聚焦中心。
	   浅色舞台下仅保留极轻柔环境融合，不画深色/泛白横带。 */
	if (L.hasBackdrop && !L.fullBleed) {
		ctx.save();
		if (!lightStage && view && hr.h < L.info.y - 8) {
			const edge = Math.min(48, Math.max(22, Math.round(hr.h * 0.08)));
			if (hr.y > 4) {
				const topFade = ctx.createLinearGradient(0, hr.y, 0, hr.y + edge);
				topFade.addColorStop(0, 'rgba(8,8,10,0.48)');
				topFade.addColorStop(1, 'rgba(8,8,10,0)');
				ctx.fillStyle = topFade;
				ctx.fillRect(hr.x, hr.y, hr.w, edge);
			}
			const botY = hr.y + hr.h;
			if (botY < L.info.y - 4) {
				const botFade = ctx.createLinearGradient(0, botY - edge, 0, botY);
				botFade.addColorStop(0, 'rgba(8,8,10,0)');
				botFade.addColorStop(1, 'rgba(8,8,10,0.52)');
				ctx.fillStyle = botFade;
				ctx.fillRect(hr.x, botY - edge, hr.w, edge);
			}
		}
		if (!lightStage) {
			const g = ctx.createRadialGradient(W / 2, H * 0.44, Math.min(W, H) * 0.32,
				W / 2, H * 0.44, Math.max(W, H) * 0.78);
			g.addColorStop(0, 'rgba(6,6,8,0)');
			g.addColorStop(1, 'rgba(6,6,8,0.52)');
			ctx.fillStyle = g;
			ctx.fillRect(0, 0, W, H);
		}
		ctx.restore();
	}

	/* ④ 信息栏
	   ★ 2026-10-06 改版（用户："海报底部信息栏不好看"）。旧版三个问题：
	     ① 栏顶画了一条**主题色渐变横线**，粗且亮，和下面的歌名抢视线；
	     ② 歌名/歌手用 `infoH*0.44`、`+cover*0.34` 的百分比硬定位 ——
	        歌名折成两行时整块就不居中了，上下留白明显不一样；
	     ③ 模式角标画在左缘（正好在封面下方），和封面缩略图挤成一坨。
	   新版：细发丝分隔线代替渐变粗线；文字块按**实测块高**整体垂直居中；
	   角标改成右侧胶囊（并带上主题色，主角色的存在感从横线转移到角标上）。 */
	const I = L.info;
	ctx.save();
	if (L.infoOverlay) {
		/* 叠在画面下缘：渐变把画面柔和过渡到底栏；浅色舞台采用通透浅色底栏而非黑条 */
		const fadeH = lightStage ? 92 : 150;
		const barRgb = lightStage ? '248,249,252' : '8,8,10';
		const barAlpha = lightStage ? 0.90 : 0.94;
		const g = ctx.createLinearGradient(0, I.y - fadeH, 0, I.y + 8);
		g.addColorStop(0, `rgba(${barRgb},0)`);
		g.addColorStop(1, `rgba(${barRgb},${barAlpha})`);
		ctx.fillStyle = g;
		ctx.fillRect(0, I.y - fadeH, W, fadeH + 10);
		ctx.fillStyle = `rgba(${barRgb},${barAlpha})`;
		ctx.fillRect(0, I.y, W, I.h);
	} else {
		ctx.fillStyle = lightStage ? '#f5f6fa' : '#0e0e11';
		ctx.fillRect(0, I.y, W, I.h);
	}
	/* 发丝分隔线：只做"边界"，不做"装饰" */
	ctx.fillStyle = lightStage ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.07)';
	ctx.fillRect(0, I.y, W, 1);
	ctx.restore();

	/* ⑤ 封面缩略图（只收圆角，**不加描边**：海报主体"不许有边框"是用户投诉换来的
	   硬约束，由 tests/js/test_lyric_poster.js 钉住 strokes===0 / pathFills===1；
	   层次感改由深色栏底与封面自身的对比承担。） */
	const coverR = Math.round(I.cover * 0.13);
	ctx.save();
	roundRectPath(ctx, I.coverX, I.coverY, I.cover, I.cover, coverR);
	ctx.fillStyle = mixColor(accent, '#000000', 0.7);
	ctx.fill();
	if (cover) {
		ctx.save();
		roundRectPath(ctx, I.coverX, I.coverY, I.cover, I.cover, coverR);
		ctx.clip();
		const cr = coverRect2(cover.width || I.cover, cover.height || I.cover, I.coverX, I.coverY, I.cover, I.cover);
		try { ctx.drawImage(cover, cr.x, cr.y, cr.w, cr.h); } catch (e) { logCatch('poster', e); }
		ctx.restore();
	} else {
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.font = `${Math.round(I.cover * 0.42)}px ${font}`;
		ctx.fillStyle = withAlpha(accent, 0.6);
		ctx.fillText('\u266A', I.coverX + I.cover / 2, I.coverY + I.cover / 2);
	}
	ctx.restore();

	/* ⑥ 模式角标：右侧胶囊（主题色改由它承载）。必须先量它，才能给标题留出宽度。 */
	const badgeText = String((opts && opts.badge) || '');
	const pillTextSize = I.footSize;
	ctx.save();
	ctx.font = `600 ${pillTextSize}px ${font}`;
	const pillPadX = Math.round(pillTextSize * 0.9);
	let pillW = badgeText ? Math.round(ctx.measureText(badgeText).width) + pillPadX * 2 : 0;
	/* 角标太长（如「拾光 · Lyrics」在窄版式里）会把标题挤成一列一个字：宁可不画 */
	if (pillW && pillW > W * 0.32) pillW = 0;
	ctx.restore();

	/* ⑦ 歌名 / 歌手 / 专辑 —— 整块按**实测块高**垂直居中
	   （旧版用 `infoH*0.44`、`+cover*0.34` 的百分比硬定位，歌名一折成两行就不居中） */
	const title = String(song.title || song.name || song.song || '未知曲目');
	const textRight = W - I.padX - (pillW ? pillW + Math.round(pillTextSize * 1.4) : 0);
	const titleUnits = Math.max(6, Math.floor((textRight - I.textX) / (I.titleSize * 0.62)));
	const titleLines = wrapDisplay(title, titleUnits).slice(0, 2);
	const tl = titleLines.length;
	const lineH = Math.round(I.titleSize * 1.18);
	const subH = Math.round(I.artistSize * 1.55);
	const blockTop = I.y + Math.max(0, Math.round((I.h - (tl * lineH + subH)) / 2));
	ctx.save();
	ctx.textAlign = 'left';
	ctx.textBaseline = 'top';
	ctx.fillStyle = lightStage ? '#161822' : '#ffffff';
	ctx.font = `700 ${I.titleSize}px ${font}`;
	titleLines.forEach((t, i) => {
		ctx.fillText(t, I.textX, blockTop + i * lineH + Math.round((lineH - I.titleSize) / 2));
	});
	const artist = String(song.artist || song.singer || '未知歌手');
	const album = song.album ? String(song.album) : '';
	ctx.font = `400 ${I.artistSize}px ${font}`;
	let sub = album ? `${artist}   ·   ${album}` : artist;
	/* 副标题超宽就丢掉专辑（只留歌手）——旧版一律拼「歌手 · 专辑」，长名直接糊出边界 */
	if (album && ctx.measureText(sub).width > (W - I.padX - I.textX)) sub = artist;
	ctx.fillStyle = lightStage ? 'rgba(22,24,34,0.62)' : 'rgba(255,255,255,0.58)';
	ctx.fillText(sub, I.textX, blockTop + tl * lineH + Math.round(subH * 0.14));
	ctx.restore();

	/* ⑧ 模式角标：强调色的标签文字（Material 的 label 风格），与标题块第一行对齐、靠右。
	   ★ 不用胶囊底：胶囊需要 path 填充，而「海报主体不得再有边框/额外填充」是用户投诉
	   换来的硬约束（test_lyric_poster.js 钉 pathFills===1）。着色标签同样清楚，
	   且把"主角色"从旧的横线上转移到角标文字上。 */
	if (pillW) {
		ctx.save();
		ctx.font = `700 ${pillTextSize}px ${font}`;
		ctx.fillStyle = withAlpha(accent, 0.92);
		ctx.textAlign = 'right';
		ctx.textBaseline = 'top';
		ctx.fillText(badgeText, W - I.padX, blockTop + Math.round((lineH - pillTextSize) / 2));
		ctx.textAlign = 'left';
		ctx.textBaseline = 'alphabetic';
		ctx.restore();
	}

	/* ⑨ 水印：右下角「Logo + 文字」。
	   ★ 上一版水印在左下角、纯文字、没有图标，用户点名三条：位置换到右下、
	   字号/字重难看、没有 Logo。这一版保持右下「图标 + 文字」，并把不透明度压到
	   0.44 —— 水印是署名，不该和歌名抢层级。 */
	const footText = String((opts && opts.footer) || 'Aria');
	let drewLogo = false;
	ctx.save();
	ctx.font = `600 ${I.footSize}px ${font}`;
	ctx.textAlign = 'right';
	ctx.textBaseline = 'middle';
	const footYc = I.y + I.h - Math.round(I.footSize * 1.05);
	const footW = ctx.measureText(footText).width;
	const rightX = W - I.padX;
	if (logo) {
		const ls = I.logoSize;
		const lx = rightX - footW - Math.round(ls * 0.42) - ls;
		try {
			ctx.save();
			roundRectPath(ctx, lx, footYc - ls / 2, ls, ls, Math.round(ls * 0.24));
			ctx.clip();
			const lsz = srcSize(logo, ls, ls);
			const lr = coverRect2(lsz.w, lsz.h, lx, footYc - ls / 2, ls, ls);
			ctx.drawImage(logo, lr.x, lr.y, lr.w, lr.h);
			ctx.restore();
			drewLogo = true;
		} catch (e) { logCatch('poster', e); }
	}
	ctx.fillStyle = lightStage ? 'rgba(22,24,34,0.48)' : 'rgba(255,255,255,0.44)';
	ctx.fillText(footText, rightX, footYc);
	ctx.textAlign = 'left';
	ctx.textBaseline = 'alphabetic';
	ctx.restore();

	return { drewView: !!view, drewBackdrop, drewLogo, titleLines: tl };
}

/* ============================ 浏览器：加载位图 / 合成 / 保存 ============================ */

/**
 * @param {string} src
 * @param {boolean} [crossOrigin]
 * @param {number} [timeoutMs]
 * @returns {Promise<any>}
 */
export function imageFromSource(src, crossOrigin = false, timeoutMs = 8000) {
	return new Promise((resolve) => {
		if (typeof Image === 'undefined' || typeof src !== 'string' || !src) { resolve(null); return; }
		let done = false;
		const img = new Image();
		if (crossOrigin) img.crossOrigin = 'anonymous';
		/** @param {any} v */
		const finish = (v) => { if (!done) { done = true; resolve(v); } };
		img.onload = () => finish(img.naturalWidth > 0 ? img : null);
		img.onerror = () => finish(null);
		setTimeout(() => finish(null), Math.max(500, Number(timeoutMs) || 8000));
		img.src = src;
	});
}

/** 加载封面，保证不污染画布：远程图一律先走同源代理。 */
/**
 * @param {string} rawUrl
 * @param {number} [timeoutMs]
 * @returns {Promise<any>}
 */
export async function loadCoverImage(rawUrl, timeoutMs = 6000) {
	const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
	if (!url) return null;
	if (/^(data|blob):/i.test(url)) return imageFromSource(url, false, timeoutMs);
	const list = /^https?:\/\//i.test(url) ? [`/proxy?url=${encodeURIComponent(url)}`, url] : [url];
	for (const c of list) {
		const img = await imageFromSource(c, true, timeoutMs);
		if (img) return img;
	}
	return null;
}

/** @type {Promise<any>|null} */
let _logoPromise = null;
/** 应用图标（水印用）。进程内只加载一次 —— 每张海报都重新 new Image 会白等一轮。 */
export function loadLogoImage(url = POSTER_LOGO_URL) {
	if (_logoPromise) return _logoPromise;
	_logoPromise = imageFromSource(url, false, 3000).catch(() => null);
	return _logoPromise;
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {string} [type]
 * @param {number} [quality]
 * @returns {Promise<Blob|null>}
 */
function canvasToBlob(canvas, type = 'image/png', quality) {
	return new Promise((resolve, reject) => {
		try { canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob 返回空'))), type, quality); }
		catch (e) { reject(e); }
	});
}

/* 封面 / Logo 都是**跨调用可复用**的资源，海报一张接一张生成时不该重复下网络。 */
const _imgCache = new Map();

/**
 * @param {string} key
 * @param {() => any} loader
 * @returns {Promise<any>}
 */
async function cached(key, loader) {
	if (_imgCache.has(key)) return _imgCache.get(key);
	const p = loader();
	_imgCache.set(key, p);
	return p;
}

export function clearPosterImageCache() { _imgCache.clear(); _logoPromise = null; }

/**
 * `composePoster` 的入参（全部标可选；`view` 的存在性由函数内守卫校验）。
 * @typedef {object} PosterComposeOpts
 * @property {'native'|'square'|'portrait'|'story'} [frame]
 * @property {string} [fit]
 * @property {(HTMLCanvasElement|HTMLImageElement) & {naturalWidth?:number, naturalHeight?:number}} [view] 由 `domSnapshot.snapshotElement` 得来的真实画面
 * @property {string} [mode] 当前视图模式（决定铺满 / 内嵌，见 `FULL_BLEED_MODES`）
 * @property {number} [dpr=2]
 * @property {CanvasImageSource} [cover]
 * @property {string} [coverUrl]
 * @property {number} [coverTimeoutMs]
 * @property {CanvasImageSource} [logo]
 * @property {string} [mime]
 * @property {number} [quality]
 * @property {string} [accent]
 * @property {string} [footer]
 * @property {string} [badge]
 * @property {string} [fontFamily]
 * @property {PosterSong} [song]
 */

/**
 * 合成海报。
 * @param {PosterComposeOpts} opts
 * @returns {Promise<{blob:Blob|null, canvas:HTMLCanvasElement, frame:object, layout:PosterLayout, info:object, coverLoaded:boolean, logoLoaded:boolean}>}
 */
export async function composePoster(opts) {
	if (typeof document === 'undefined') throw new Error('composePoster 需要浏览器环境');
	const o = opts || {};
	if (!o.view) throw new Error('缺少画面：请先调用 domSnapshot.snapshotElement');
	const frame = posterFrameFor(o.frame);
	const viewW = o.view.width || o.view.naturalWidth || 1280;
	const viewH = o.view.height || o.view.naturalHeight || 720;
	const layout = layoutFor(frame.id, viewW, viewH, o.mode, o.fit ? { fit: o.fit } : {});
	const dpr = Math.max(1, Math.min(3, Number(o.dpr) || 2));

	const canvas = document.createElement('canvas');
	canvas.width = Math.round(layout.W * dpr);
	canvas.height = Math.round(layout.H * dpr);
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('无法创建 2D 上下文');
	ctx.scale(dpr, dpr);

	const cover = o.cover !== undefined
		? o.cover
		: await cached(`cover:${o.coverUrl || ''}`, () => loadCoverImage(o.coverUrl || '', o.coverTimeoutMs));
	const logo = o.logo !== undefined ? o.logo : await cached('logo', () => loadLogoImage());
	const info = drawPoster(ctx, Object.assign({}, o, { layout, cover: cover || null, logo: logo || null, view: o.view }));
	const blob = await canvasToBlob(canvas, o.mime || 'image/png', o.quality);
	return { blob, canvas, frame, layout, info, coverLoaded: !!cover, logoLoaded: !!logo };
}

export const POSTER_STYLES = [
	{ id: 'stage', label: '实景拾光', hint: '完整保留视觉画面与氛围' },
	{ id: 'vinyl', label: '黑胶唱片', hint: '旋转唱片封面 + 完整诗意歌词' },
	{ id: 'editorial', label: '极简诗笺', hint: '高定杂志留白 + 整句金句排版' },
	{ id: 'film', label: '光影胶片', hint: '银幕宽画幅画面 + 双语台词字幕' },
];

/**
 * 按精确画布像素宽度折行（绝不从词中强切超界）。
 * @param {any} ctx
/**
 * @param {any} ctx
 * @param {string} text
 * @param {number} maxW
 * @returns {string[]}
 */
export function wrapTextByPixelWidth(ctx, text, maxW) {
	const s = String(text || '').replace(/\s+/g, ' ').trim();
	if (!s) return [];
	if (!ctx || typeof ctx.measureText !== 'function' || maxW <= 20) return [s];
	if (ctx.measureText(s).width <= maxW) return [s];
	const lines = [];
	let cur = '';
	const chars = Array.from(s);
	for (let i = 0; i < chars.length; i++) {
		const ch = chars[i] || '';
		const next = cur + ch;
		if (cur && ctx.measureText(next).width > maxW) {
			/* 英文单词尽量在空格处断行，避免把完整单词拦腰截断 */
			const spaceIdx = cur.lastIndexOf(' ');
			if (spaceIdx > Math.floor(cur.length * 0.45) && /[A-Za-z0-9]/.test(ch)) {
				lines.push(cur.slice(0, spaceIdx).trimEnd());
				cur = (cur.slice(spaceIdx + 1) + ch).trimStart();
			} else {
				lines.push(cur.trimEnd());
				cur = ch.trimStart();
			}
		} else {
			cur = next;
		}
	}
	if (cur.trim()) lines.push(cur.trim());
	return lines.length ? lines : [s];
}

/**
 * @param {any} ctx
 * @param {number} W
 * @param {number} footYc
 * @param {number} padX
 * @param {string} font
 * @param {string} footText
 * @param {number} footSize
 * @param {any} logo
 * @param {string} color
 * @param {number} [logoAlpha]
 * @returns {boolean}
 */
function drawFooterBrand(ctx, W, footYc, padX, font, footText, footSize, logo, color, logoAlpha = 0.8) {
	ctx.save();
	ctx.font = `600 ${footSize}px ${font}`;
	ctx.textAlign = 'right';
	ctx.textBaseline = 'middle';
	const footW = ctx.measureText(footText).width;
	const rightX = W - padX;
	const ls = Math.round(footSize * 1.35);
	let drewLogo = false;
	if (logo) {
		const lx = rightX - footW - Math.round(ls * 0.42) - ls;
		try {
			ctx.save();
			ctx.globalAlpha = logoAlpha;
			roundRectPath(ctx, lx, footYc - ls / 2, ls, ls, Math.round(ls * 0.24));
			ctx.clip();
			const lsz = srcSize(logo, ls, ls);
			const lr = coverRect2(lsz.w, lsz.h, lx, footYc - ls / 2, ls, ls);
			ctx.drawImage(logo, lr.x, lr.y, lr.w, lr.h);
			ctx.restore();
			drewLogo = true;
		} catch (e) { logCatch('poster', e); }
	}
	ctx.fillStyle = color;
	ctx.fillText(footText, rightX, footYc);
	ctx.restore();
	return drewLogo;
}

/**
 * @param {any} ctx
 * @param {any[]} entries
 * @param {number} maxW
 * @param {number} maxH
 * @param {number} startOrigSize
 * @param {string} font
 * @param {boolean} showTranslation
 */
function fitStyledLyricEntries(ctx, entries, maxW, maxH, startOrigSize, font, showTranslation) {
	const clean = Array.isArray(entries)
		? entries.filter((e) => e && String(e.original || e.text || '').trim())
		: [];
	if (!clean.length) return { origSize: startOrigSize, transSize: Math.round(startOrigSize * 0.56), blocks: [], totalH: 0 };

	for (let sz = startOrigSize; sz >= 22; sz -= 2) {
		const trSz = Math.max(16, Math.round(sz * 0.54));
		const lineH = Math.round(sz * 1.44);
		const trLineH = Math.round(trSz * 1.45);
		const blockGap = Math.round(sz * 0.48);
		const blocks = [];
		let totalH = 0;

		for (let i = 0; i < clean.length; i++) {
			const e = clean[i];
			const origText = String(e.original || e.text || '').trim();
			const transText = showTranslation && e.translation && String(e.translation).trim() !== '//'
				? String(e.translation).trim()
				: '';
			ctx.font = `700 ${sz}px ${font}`;
			const origLines = wrapTextByPixelWidth(ctx, origText, maxW);
			ctx.font = `400 ${trSz}px ${font}`;
			const transLines = transText ? wrapTextByPixelWidth(ctx, transText, maxW) : [];
			const bh = origLines.length * lineH + (transLines.length ? Math.round(sz * 0.22) + transLines.length * trLineH : 0);
			blocks.push({ origLines, transLines, bh, lineH, trLineH, trGap: Math.round(sz * 0.22) });
			totalH += bh + (i > 0 ? blockGap : 0);
		}
		if (totalH <= maxH || sz === 22) {
			return { origSize: sz, transSize: trSz, blockGap, blocks, totalH };
		}
	}
	return { origSize: startOrigSize, transSize: Math.round(startOrigSize * 0.54), blockGap: 14, blocks: [], totalH: 0 };
}

/**
 * 海报工坊高定卡片合成绘制（支持 实景拾光 / 黑胶唱片 / 极简诗笺 / 光影胶片）。
 * ★ 铁律：无论歌词多长、选择几句，一律完整显示整句，不裁切文字。
 * @param {any} ctx
 * @param {Record<string, any>} opts
 * @returns {{drewView:boolean, drewBackdrop:boolean, drewLogo:boolean, style:string}}
 */
export function drawStyledPoster(ctx, opts = {}) {
	const style = String(opts.style || 'stage');
	const frame = posterFrameFor(opts.frame);
	const view = opts.view || null;
	const vs = view ? srcSize(view, 1280, 720) : { w: 1280, h: 720 };
	const vw = vs.w;
	const vh = vs.h;

	if (style === 'stage') {
		const L = layoutFor(frame.id, vw, vh, opts.mode, { fit: opts.fit || 'safe' });
		const res = drawPoster(ctx, /** @type {any} */ (Object.assign({}, opts, { layout: L })));
		return Object.assign({}, res, { style: 'stage' });
	}

	const isNative = frame.id === 'native' || !frame.w || !frame.h;
	const W = isNative ? 1080 : frame.w;
	const H = isNative ? Math.max(1080, Math.min(1620, Math.round(1080 * (vh / Math.max(1, vw))) + 220)) : frame.h;
	const padX = Math.round(W * 0.08);
	const font = opts.fontFamily || POSTER_FONT;
	const accent = parseColor(opts.accent) ? opts.accent : '#E8BE6A';
	const tone = opts.tone === 'light' && style === 'editorial' ? 'light' : 'dark';
	const song = opts.song || {};
	const cover = opts.cover || null;
	const logo = opts.logo || null;
	const badge = opts.showBadge === false ? '' : String(opts.badge || '');
	const footer = String(opts.footer || 'Aria');
	const lines = Array.isArray(opts.lines) ? opts.lines : [];
	const showTrans = opts.showTranslation !== false;

	const title = String(song.title || song.name || song.song || '未知曲目');
	const artist = String(song.artist || song.singer || '未知歌手');
	const album = song.album ? String(song.album) : '';

	ctx.fillStyle = tone === 'light' ? '#f6f3ec' : '#0b0c10';
	ctx.fillRect(0, 0, W, H);

	let drewBackdrop = false;
	const bgSrc = style === 'vinyl' ? (cover || view) : (view || cover);
	if (tone === 'dark' && bgSrc) {
		ctx.save();
		try { ctx.filter = `blur(${Math.round(Math.min(W, H) * 0.06)}px) saturate(1.22) brightness(${style === 'film' ? 0.36 : 0.42})`; } catch (e) { logCatch('poster', e); }
		try {
			const br = coverRect2(srcSize(bgSrc, W, H).w, srcSize(bgSrc, W, H).h, 0, 0, W, H);
			ctx.drawImage(bgSrc, br.x, br.y, br.w, br.h);
			drewBackdrop = true;
		} catch (e) { logCatch('poster', e); }
		ctx.restore();
		ctx.save();
		const g = ctx.createRadialGradient(W * 0.5, H * 0.28, W * 0.08, W * 0.5, H * 0.55, Math.max(W, H) * 0.85);
		g.addColorStop(0, withAlpha(accent, style === 'vinyl' ? 0.20 : 0.12));
		g.addColorStop(1, 'rgba(8,8,11,0.82)');
		ctx.fillStyle = g;
		ctx.fillRect(0, 0, W, H);
		ctx.restore();
	} else if (tone === 'light') {
		ctx.save();
		const g = ctx.createRadialGradient(W * 0.2, H * 0.14, 20, W * 0.5, H * 0.5, Math.max(W, H) * 0.88);
		g.addColorStop(0, withAlpha(accent, 0.14));
		g.addColorStop(1, 'rgba(246,243,236,0)');
		ctx.fillStyle = g;
		ctx.fillRect(0, 0, W, H);
		ctx.restore();
	}

	const footY = H - Math.round(W * 0.065);
	const footSize = Math.max(18, Math.round(W * 0.02));
	const metaSize = Math.max(20, Math.round(W * 0.024));
	const titleSize = Math.max(26, Math.round(W * 0.032));
	const innerW = W - padX * 2;
	let drewLogo;

	if (style === 'vinyl') {
		const isTall = H / W >= 1.25;
		const discR = Math.round(W * (isTall ? 0.26 : 0.21));
		const discCx = Math.round(W * 0.5);
		const discCy = Math.round(H * (isTall ? 0.26 : 0.27));

		/* 黑胶外碟盘 + 同心唱片纹 */
		ctx.save();
		const glow = ctx.createRadialGradient(discCx, discCy, discR * 0.55, discCx, discCy, discR * 1.38);
		glow.addColorStop(0, withAlpha(accent, 0.26));
		glow.addColorStop(1, 'rgba(0,0,0,0)');
		ctx.fillStyle = glow;
		ctx.beginPath();
		ctx.arc(discCx, discCy, discR * 1.38, 0, Math.PI * 2);
		ctx.fill();

		ctx.beginPath();
		ctx.arc(discCx, discCy, discR, 0, Math.PI * 2);
		ctx.fillStyle = '#111216';
		ctx.fill();

		for (let r = discR * 0.94; r >= discR * 0.58; r -= Math.max(5, Math.round(discR * 0.055))) {
			ctx.beginPath();
			ctx.arc(discCx, discCy, r, 0, Math.PI * 2);
			ctx.strokeStyle = 'rgba(255,255,255,0.06)';
			ctx.lineWidth = 1.2;
			ctx.stroke();
		}

		/* 高光扇形折射 */
		const sheen = ctx.createLinearGradient(discCx - discR, discCy - discR, discCx + discR, discCy + discR);
		sheen.addColorStop(0, 'rgba(255,255,255,0.12)');
		sheen.addColorStop(0.45, 'rgba(255,255,255,0)');
		sheen.addColorStop(0.55, 'rgba(255,255,255,0)');
		sheen.addColorStop(1, 'rgba(255,255,255,0.08)');
		ctx.beginPath();
		ctx.arc(discCx, discCy, discR, 0, Math.PI * 2);
		ctx.fillStyle = sheen;
		ctx.fill();

		/* 内圈封面贴标 */
		const labelR = Math.round(discR * 0.54);
		ctx.beginPath();
		ctx.arc(discCx, discCy, labelR, 0, Math.PI * 2);
		ctx.clip();
		if (cover) {
			const csz = srcSize(cover, labelR * 2, labelR * 2);
			const cr = coverRect2(csz.w, csz.h, discCx - labelR, discCy - labelR, labelR * 2, labelR * 2);
			ctx.drawImage(cover, cr.x, cr.y, cr.w, cr.h);
		} else {
			ctx.fillStyle = mixColor(accent, '#101218', 0.65);
			ctx.fillRect(discCx - labelR, discCy - labelR, labelR * 2, labelR * 2);
		}
		ctx.restore();

		/* 唱片中心孔 */
		ctx.save();
		ctx.beginPath();
		ctx.arc(discCx, discCy, Math.max(10, Math.round(discR * 0.09)), 0, Math.PI * 2);
		ctx.fillStyle = '#0b0c10';
		ctx.fill();
		ctx.strokeStyle = 'rgba(255,255,255,0.28)';
		ctx.lineWidth = 2;
		ctx.stroke();
		ctx.restore();

		/* 完整歌词排版区（居于黑胶与底部信息栏之间） */
		const lyricTop = discCy + discR + Math.round(W * 0.055);
		const infoTop = H - Math.round(W * 0.21);
		const availH = Math.max(120, infoTop - lyricTop - 24);
		const baseSz = lines.length >= 3 ? Math.round(W * 0.036) : Math.round(W * 0.044);
		const fitted = fitStyledLyricEntries(ctx, lines, innerW, availH, baseSz, font, showTrans);
		let y = lyricTop + Math.max(0, Math.round((availH - fitted.totalH) / 2));

		ctx.save();
		ctx.textAlign = 'center';
		ctx.textBaseline = 'top';
		for (let i = 0; i < fitted.blocks.length; i++) {
			const b = fitted.blocks[i];
			if (!b) continue;
			ctx.font = `700 ${fitted.origSize}px ${font}`;
			ctx.fillStyle = '#ffffff';
			for (const ln of b.origLines) {
				ctx.fillText(ln, W / 2, y);
				y += b.lineH;
			}
			if (b.transLines.length) {
				y += b.trGap;
				ctx.font = `400 ${fitted.transSize}px ${font}`;
				ctx.fillStyle = 'rgba(255,255,255,0.58)';
				for (const ln of b.transLines) {
					ctx.fillText(ln, W / 2, y);
					y += b.trLineH;
				}
			}
			y += fitted.blockGap || 0;
		}
		ctx.restore();

		/* 底部曲目信息 & 品牌水印 */
		ctx.save();
		ctx.fillStyle = 'rgba(255,255,255,0.09)';
		ctx.fillRect(padX, infoTop, innerW, 1);
		ctx.textAlign = 'left';
		ctx.textBaseline = 'top';
		ctx.font = `700 ${titleSize}px ${font}`;
		ctx.fillStyle = '#ffffff';
		const titleStr = wrapTextByPixelWidth(ctx, title, innerW * 0.68)[0] || title;
		ctx.fillText(titleStr, padX, infoTop + 26);
		ctx.font = `400 ${metaSize}px ${font}`;
		ctx.fillStyle = 'rgba(255,255,255,0.6)';
		const subStr = album ? `${artist} · ${album}` : artist;
		const subFit = wrapTextByPixelWidth(ctx, subStr, innerW * 0.68)[0] || artist;
		ctx.fillText(subFit, padX, infoTop + 26 + Math.round(titleSize * 1.38));
		if (badge) {
			ctx.textAlign = 'right';
			ctx.font = `700 ${footSize}px ${font}`;
			ctx.fillStyle = withAlpha(accent, 0.92);
			ctx.fillText(badge, W - padX, infoTop + 30);
		}
		ctx.restore();
		drewLogo = drawFooterBrand(ctx, W, footY, padX, font, footer, footSize, logo, 'rgba(255,255,255,0.52)');
		return { drewView: !!view, drewBackdrop, drewLogo, style };
	}

	if (style === 'editorial') {
		const isLight = tone === 'light';
		const fg = isLight ? '#18181b' : '#f4f4f6';
		const subFg = isLight ? 'rgba(24,24,27,0.62)' : 'rgba(255,255,255,0.58)';
		const ruleFg = isLight ? 'rgba(24,24,27,0.12)' : 'rgba(255,255,255,0.10)';
		const thumbSize = Math.round(W * 0.13);
		const topY = Math.round(W * 0.085);

		/* 顶部歌曲头图卡 */
		ctx.save();
		roundRectPath(ctx, padX, topY, thumbSize, thumbSize, Math.round(thumbSize * 0.14));
		ctx.fillStyle = mixColor(accent, isLight ? '#ffffff' : '#000000', 0.65);
		ctx.fill();
		ctx.clip();
		if (cover) {
			const csz = srcSize(cover, thumbSize, thumbSize);
			const cr = coverRect2(csz.w, csz.h, padX, topY, thumbSize, thumbSize);
			ctx.drawImage(cover, cr.x, cr.y, cr.w, cr.h);
		}
		ctx.restore();

		ctx.save();
		const textX = padX + thumbSize + Math.round(W * 0.032);
		ctx.textAlign = 'left';
		ctx.textBaseline = 'top';
		ctx.font = `700 ${titleSize}px ${font}`;
		ctx.fillStyle = fg;
		ctx.fillText(wrapTextByPixelWidth(ctx, title, innerW - thumbSize - 60)[0] || title, textX, topY + Math.round(thumbSize * 0.18));
		ctx.font = `400 ${metaSize}px ${font}`;
		ctx.fillStyle = subFg;
		ctx.fillText(wrapTextByPixelWidth(ctx, album ? `${artist} · ${album}` : artist, innerW - thumbSize - 60)[0] || artist, textX, topY + Math.round(thumbSize * 0.56));
		if (badge) {
			ctx.textAlign = 'right';
			ctx.font = `700 ${footSize}px ${font}`;
			ctx.fillStyle = isLight ? mixColor(accent, '#000000', 0.25) : accent;
			ctx.fillText(badge, W - padX, topY + Math.round(thumbSize * 0.22));
		}
		ctx.textAlign = 'left';
		ctx.textBaseline = 'top';
		ctx.fillStyle = ruleFg;
		ctx.fillRect(padX, topY + thumbSize + Math.round(W * 0.055), innerW, 1);

		/* 引号与竖线 */
		const qTop = topY + thumbSize + Math.round(W * 0.095);
		ctx.font = `700 ${Math.round(W * 0.11)}px Georgia, serif`;
		ctx.fillStyle = withAlpha(accent, isLight ? 0.42 : 0.36);
		ctx.fillText('“', padX - 6, qTop - Math.round(W * 0.015));

		const lyricTop = qTop + Math.round(W * 0.08);
		const bottomLimit = H - Math.round(W * 0.13);
		const availH = Math.max(140, bottomLimit - lyricTop);
		const baseSz = lines.length >= 3 ? Math.round(W * 0.041) : Math.round(W * 0.052);
		const fitted = fitStyledLyricEntries(ctx, lines, innerW - 22, availH, baseSz, font, showTrans);
		let y = lyricTop + Math.max(0, Math.round((availH - fitted.totalH) * 0.36));

		/* 左侧情绪色强调细竖线 */
		ctx.fillStyle = withAlpha(accent, 0.85);
		ctx.fillRect(padX, y + 6, 5, Math.max(36, fitted.totalH - 12));

		for (let i = 0; i < fitted.blocks.length; i++) {
			const b = fitted.blocks[i];
			if (!b) continue;
			ctx.font = `700 ${fitted.origSize}px ${font}`;
			ctx.fillStyle = fg;
			for (const ln of b.origLines) {
				ctx.fillText(ln, padX + 26, y);
				y += b.lineH;
			}
			if (b.transLines.length) {
				y += b.trGap;
				ctx.font = `400 ${fitted.transSize}px ${font}`;
				ctx.fillStyle = subFg;
				for (const ln of b.transLines) {
					ctx.fillText(ln, padX + 26, y);
					y += b.trLineH;
				}
			}
			y += fitted.blockGap || 0;
		}
		ctx.fillStyle = ruleFg;
		ctx.fillRect(padX, H - Math.round(W * 0.105), innerW, 1);
		ctx.restore();

		drewLogo = drawFooterBrand(ctx, W, footY, padX, font, footer, footSize, logo, subFg, isLight ? 0.9 : 0.78);
		return { drewView: false, drewBackdrop, drewLogo, style };
	}

	/* style === 'film'（光影胶片）：完整不裁切现场截图窗 + 电影台词完整句区 + 底部题注 */
	const filmPadX = Math.round(W * 0.055);
	const filmW = W - filmPadX * 2;
	const filmTop = Math.round(W * 0.065);
	const filmBoxH = Math.round(Math.min(H * 0.48, filmW * 0.68));
	const viewRect = view ? containRect(vw, vh, filmPadX, filmTop, filmW, filmBoxH) : { x: filmPadX, y: filmTop, w: filmW, h: filmBoxH };

	ctx.save();
	if (view) {
		ctx.drawImage(view, viewRect.x, viewRect.y, viewRect.w, viewRect.h);
		/* 上下柔和银幕渐隐收边 */
		const fgGrad = ctx.createLinearGradient(0, viewRect.y + viewRect.h - 48, 0, viewRect.y + viewRect.h + 4);
		fgGrad.addColorStop(0, 'rgba(11,12,16,0)');
		fgGrad.addColorStop(1, 'rgba(11,12,16,0.92)');
		ctx.fillStyle = fgGrad;
		ctx.fillRect(viewRect.x, viewRect.y + viewRect.h - 48, viewRect.w, 54);
	} else if (cover) {
		const cr = coverRect2(srcSize(cover, filmW, filmBoxH).w, srcSize(cover, filmW, filmBoxH).h, filmPadX, filmTop, filmW, filmBoxH);
		ctx.drawImage(cover, cr.x, cr.y, cr.w, cr.h);
	}
	ctx.restore();

	const subTop = (view ? viewRect.y + viewRect.h : filmTop + filmBoxH) + Math.round(W * 0.042);
	const bottomInfoTop = H - Math.round(W * 0.175);
	const subAvailH = Math.max(100, bottomInfoTop - subTop - 18);
	const baseSz = lines.length >= 3 ? Math.round(W * 0.036) : Math.round(W * 0.042);
	const fitted = fitStyledLyricEntries(ctx, lines, innerW, subAvailH, baseSz, font, showTrans);
	let sy = subTop + Math.max(0, Math.round((subAvailH - fitted.totalH) / 2));

	ctx.save();
	ctx.textAlign = 'center';
	ctx.textBaseline = 'top';
	for (let i = 0; i < fitted.blocks.length; i++) {
		const b = fitted.blocks[i];
		if (!b) continue;
		ctx.font = `700 ${fitted.origSize}px ${font}`;
		ctx.fillStyle = '#ffffff';
		for (const ln of b.origLines) {
			ctx.fillText(ln, W / 2, sy);
			sy += b.lineH;
		}
		if (b.transLines.length) {
			sy += b.trGap;
			ctx.font = `400 ${fitted.transSize}px ${font}`;
			ctx.fillStyle = 'rgba(255,255,255,0.62)';
			for (const ln of b.transLines) {
				ctx.fillText(ln, W / 2, sy);
				sy += b.trLineH;
			}
		}
		sy += fitted.blockGap || 0;
	}

	/* 底部胶片演职员栏 */
	ctx.fillStyle = 'rgba(255,255,255,0.08)';
	ctx.fillRect(padX, bottomInfoTop, innerW, 1);
	const smCover = Math.round(W * 0.075);
	const smY = bottomInfoTop + Math.round((H - bottomInfoTop - smCover) * 0.36);
	if (cover) {
		ctx.save();
		roundRectPath(ctx, padX, smY, smCover, smCover, Math.round(smCover * 0.16));
		ctx.clip();
		const cr = coverRect2(srcSize(cover, smCover, smCover).w, srcSize(cover, smCover, smCover).h, padX, smY, smCover, smCover);
		ctx.drawImage(cover, cr.x, cr.y, cr.w, cr.h);
		ctx.restore();
	}
	const txX = cover ? padX + smCover + 20 : padX;
	ctx.textAlign = 'left';
	ctx.font = `700 ${Math.round(titleSize * 0.9)}px ${font}`;
	ctx.fillStyle = '#ffffff';
	ctx.fillText(wrapTextByPixelWidth(ctx, title, innerW * 0.62)[0] || title, txX, smY + 4);
	ctx.font = `400 ${Math.round(metaSize * 0.92)}px ${font}`;
	ctx.fillStyle = 'rgba(255,255,255,0.58)';
	ctx.fillText(wrapTextByPixelWidth(ctx, album ? `${artist} · ${album}` : artist, innerW * 0.62)[0] || artist, txX, smY + Math.round(titleSize * 1.15));
	if (badge) {
		ctx.textAlign = 'right';
		ctx.font = `700 ${footSize}px ${font}`;
		ctx.fillStyle = withAlpha(accent, 0.9);
		ctx.fillText(badge, W - padX, smY + 6);
	}
	ctx.restore();

	drewLogo = drawFooterBrand(ctx, W, H - Math.round(W * 0.045), padX, font, footer, Math.round(footSize * 0.94), logo, 'rgba(255,255,255,0.48)');
	return { drewView: !!view, drewBackdrop, drewLogo, style };
}

/**
 * 工坊合成入口：复用缓存封面/Logo，快速渲染指定风格与画幅。
 * @param {Record<string, any>} opts
 */
export async function composeStudioPoster(opts = {}) {
	if (typeof document === 'undefined') throw new Error('composeStudioPoster 需要浏览器环境');
	const frame = posterFrameFor(opts.frame);
	const view = opts.view || null;
	const style = String(opts.style || 'stage');
	const vs = view ? srcSize(view, 1280, 720) : { w: 1280, h: 720 };
	let W = frame.w;
	let H = frame.h;
	if (style === 'stage') {
		const L = layoutFor(frame.id, vs.w, vs.h, opts.mode, { fit: opts.fit || 'safe' });
		W = L.W; H = L.H;
	} else if (frame.id === 'native' || !W || !H) {
		W = 1080;
		H = Math.max(1080, Math.min(1620, Math.round(1080 * (vs.h / Math.max(1, vs.w))) + 220));
	}
	const dpr = Math.max(1, Math.min(2.5, Number(opts.dpr) || 2));
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(W * dpr);
	canvas.height = Math.round(H * dpr);
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('无法创建 2D 上下文');
	ctx.scale(dpr, dpr);

	const cover = opts.cover !== undefined
		? opts.cover
		: await cached(`cover:${opts.coverUrl || ''}`, () => loadCoverImage(opts.coverUrl || '', opts.coverTimeoutMs));
	const logo = opts.logo !== undefined ? opts.logo : await cached('logo', () => loadLogoImage());
	const info = drawStyledPoster(ctx, Object.assign({}, opts, { cover: cover || null, logo: logo || null, view }));
	const blob = opts.skipBlob ? null : await canvasToBlob(canvas, opts.mime || 'image/png', opts.quality);
	return { blob, canvas, frame, info, coverLoaded: !!cover, logoLoaded: !!logo };
}

/** 存到本地（`<a download>`，Tauri / 浏览器都稳）。 */
/**
 * @param {Blob} blob
 * @param {string} filename
 * @returns {Promise<boolean>}
 */
export async function saveBlob(blob, filename) {
	if (typeof document === 'undefined' || !blob) return false;
	const url = URL.createObjectURL(blob);
	try {
		const a = document.createElement('a');
		a.href = url;
		a.download = filename || 'poster.png';
		a.rel = 'noopener';
		document.body.appendChild(a);
		a.click();
		a.remove();
		return true;
	} catch (e) {
		logCatch('poster', e);
		return false;
	} finally {
		setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) { logCatch('poster', e); } }, 4000);
	}
}
