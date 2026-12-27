/* ============================================================
 * 005b-ink-image.js — 全图就绪门禁 + 多样化水墨晕染入场
 * ------------------------------------------------------------
 * 目标：
 *   1. 等整张图片完全下载并 decode() 完毕后再上屏，杜绝从上到下
 *      一条一条卡顿撕裂的渐进式显示。
 *   2. 水墨掉落晕染仅在图片「本会话首次真正加载」时播放一次：
 *      一旦某个 URL 完成加载并上屏（或浏览器已命中缓存 complete），
 *      就记入 _seenInkUrls，切页/返回/重绘/滚动再出现时直接秒开，
 *      绝不再闪烁或重复播动画。
 *   3. 动画结束立即清理 mask/filter（data-aria-ink="done"），
 *      零常驻合成层开销；保留懒加载（IntersectionObserver 提前 240px 触发）。
 *   4. 降级模式（perf-low / perf-minimal / is-software-renderer /
 *      aria-reduced-motion / prefers-reduced-motion）仍等待整图解码完毕，
 *      但改走轻量 opacity 淡入，不跑 mask/filter 动画。
 * ============================================================ */

const INK_TRANSPARENT_PX = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const INK_VARIANT_COUNT = 6;
const INK_FALLBACK_DONE_MS = 1400;
const INK_SEEN_MAX = 1500;
const INK_MAX_WAVE_DELAY_MS = 240;

/** 每个容器最近一次抓到的 Hero 封面 URL（避免 4 图拼接与单图切源时索引错位） */
const _lastHeroCoverMap = new WeakMap();
/** 每个容器最近一次抓到的 4 图拼贴 Hero 节点快照（原样垫底，零拉伸 1/4 错位） */
const _lastHeroMosaicMap = new WeakMap();
/** 切源 DOM 写入前缓存的容器宽度（避免写入后再读 clientWidth 触发同步强制回流） */
const _lastRootWidthMap = new WeakMap();
/** 每个容器的波纹代数（连续切源时作废旧定时任务） */
const _rootWaveGen = new WeakMap();
/** @type {WeakMap<Element, number>} 上一次触发切源波纹的时间戳（连点节流合并） */
const _lastWaveAtMap = new WeakMap();
/** @type {WeakMap<Element, { imgs: HTMLImageElement[], underlayHosts: HTMLElement[], textEls: HTMLElement[], mosaicEl: HTMLElement | null, timerId: number, raf: number, observer?: IntersectionObserver | null }>} */
const _activeWaveBatch = new WeakMap();

/** 一次批量回收上一轮波纹留下的底层与动画标记（将 40 次分散重排合并为 1 帧） */
/** @param {Element} root */
function flushWaveBatch(root) {
    const batch = _activeWaveBatch.get(root);
    if (!batch) return;
    _activeWaveBatch.delete(root);
    if (batch.timerId) clearTimeout(batch.timerId);
    if (batch.raf) cancelAnimationFrame(batch.raf);
    batch.observer?.disconnect();
    for (let i = 0; i < batch.underlayHosts.length; i++) {
        removeInkUnderlay(batch.underlayHosts[i]);
    }
    for (let i = 0; i < batch.imgs.length; i++) {
        finishInkReveal(batch.imgs[i]);
    }
    for (let i = 0; i < batch.textEls.length; i++) {
        const el = batch.textEls[i];
        delete el.dataset.ariaInkText;
        el.style.removeProperty('animation-delay');
    }
    if (batch.mosaicEl) {
        delete batch.mosaicEl.dataset.ariaInkGroup;
        batch.mosaicEl.style.animationPlayState = '';
    }
}

/** 提取容器内按卡槽一一对应的条目（保留无封面空位，彻底杜绝 QQ 无封面槽位引发后续全排错位 1 格） */
/** @param {Element} root */
function collectSlotNodes(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return [];
    const hideRows = Boolean(root.classList?.contains('is-song-gallery-active'));
    if (hideRows) {
        const cards = root.querySelectorAll('.pl-song-sleeve-card:not([hidden])');
        if (cards.length) return Array.from(cards);
    } else if (root.dataset?.songViewMode === 'list') {
        // 切回列表时晶格只隐藏了父容器，旧卡片自身仍匹配 :not([hidden])。
        return Array.from(root.querySelectorAll(':scope > .result-item:not([hidden])'));
    }
    const gridCards = root.querySelectorAll('.pl-sleeve-card:not([hidden]), .hp-card:not([hidden]), .rank-board-card:not([hidden])');
    if (gridCards.length) return Array.from(gridCards);
    const rows = root.querySelectorAll('.result-item:not([hidden])');
    if (rows.length) return Array.from(rows);
    return [];
}

/** @param {Element} slot */
function readSlotImg(slot) {
    if (!slot || typeof slot.querySelector !== 'function') return null;
    const img = slot.querySelector(slot.classList.contains('pl-song-sleeve-card') ? 'img.pl-art-img' : INK_ELIGIBLE_SEL);
    if (!(img instanceof HTMLImageElement)) return null;
    if (img.matches(INK_EXCLUDE_SEL)) return null;
    if (img.closest('.pl-detail-hero-art')) return null;
    return img;
}

/** 本会话已加载/展示过的图片 URL（只播首次，切页/重绘不重复） */
const _seenInkUrls = new Set();

/** @param {string} url */
function markSeenUrl(url) {
    if (!url) return;
    if (_seenInkUrls.has(url)) return;
    if (_seenInkUrls.size >= INK_SEEN_MAX) {
        const oldest = _seenInkUrls.values().next().value;
        if (oldest !== undefined) _seenInkUrls.delete(oldest);
    }
    _seenInkUrls.add(url);
}

/* 仅针对封面/头像/缩略图等视觉图片启用，跳过图标/Logo/二维码 */
const INK_ELIGIBLE_SEL = [
    'img.result-cover',
    'img.pl-art-img',
    'img.hp-card-cover',
    'img.a4-media-cover',
    'img.a4-queue-cover',
    'img.a4-artist-avatar',
    'img.a4-best-match-cover',
    'img.a4-track-cover',
    'img.artist-album-hero-cover',
    'img.ls-cover',
    'img.roam-queue-art',
    'img.stats-spot-cover',
    'img.stats-spot-bg',
    'img.song-cover',
    'img.next-up-cover',
    'img.aria-ws-now-cover',
    '.artist-card-avatar img',
    '.mv-card-thumb img',
    '.mm-card-cover img',
    '.a4-record img',
    '.playlist-cover img',
    '.pl-art-mosaic img',
    '.roam-hero-art img',
    '.roam-hero-art-back img',
    '.a4-collection img',
].join(', ');

const INK_EXCLUDE_SEL = '.ps-platform-icon, .pl-gal-plat-ico, .pl-plat-svg-logo, .sm-qr-img, .aria-oobe-emblem img, [data-no-ink]';

/* 有底层 fallback（渐变/字母占位/父底色）的覆层图：等待期用 opacity:0 透出底层 */
const INK_OVERLAY_SEL = '.pl-art-img.is-overlay, .a4-record img, .artist-card-avatar img, .stats-spot-bg, .roam-hero-art-back img';

const INK_SMALL_SEL = '.result-cover, .a4-queue-cover, .ls-cover, .roam-queue-art, .aria-ws-now-cover';

/** @type {WeakMap<HTMLImageElement, { src: string, token: number, doneTimer: number }>} */
const _inkMeta = new WeakMap();
/** @type {WeakMap<HTMLImageElement, () => void>} */
const _inkLazyStart = new WeakMap();
let _inkLastVariant = -1;
let _inkSecondLastVariant = -1;
let _inkSeq = 0;

/** @param {string} str */
function hashUrl(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

/**
 * 选择与前两张不同的水墨晕染变体，同时结合 URL 散列保持自然变化。
 * @param {string} src
 * @param {number} seq
 * @returns {number}
 */
function pickInkVariant(src, seq) {
    let v = (hashUrl(src) + (seq % INK_VARIANT_COUNT)) % INK_VARIANT_COUNT;
    let guard = 0;
    while ((v === _inkLastVariant || v === _inkSecondLastVariant) && guard < INK_VARIANT_COUNT) {
        v = (v + 1 + (hashUrl(src + guard) % 2)) % INK_VARIANT_COUNT;
        guard++;
    }
    _inkSecondLastVariant = _inkLastVariant;
    _inkLastVariant = v;
    return v;
}

/**
 * 生成与变体匹配的落点坐标、羽化软度与时长（避免每张都完全同速同点）。
 * @param {number} variant
 * @param {string} src
 * @param {boolean} isSmall
 * @param {number} [delayMs]
 */
function pickInkParams(variant, src, isSmall, delayMs = 0) {
    const h1 = hashUrl(src + '#a');
    const h2 = hashUrl(src + '#b');
    const h3 = hashUrl(src + '#c');
    const r = (h, min, max) => min + (h % 1000) / 1000 * (max - min);

    const ox = variant === 0 ? r(h1, 42, 58)
        : variant === 1 ? r(h1, 14, 28)
            : variant === 2 ? r(h1, 72, 86)
                : variant === 3 ? r(h1, 28, 72)
                    : variant === 4 ? r(h1, 16, 32)
                        : 50;
    const oy = variant === 0 ? r(h2, 40, 56)
        : variant === 1 ? r(h2, 12, 26)
            : variant === 2 ? r(h2, 12, 26)
                : variant === 3 ? r(h2, 78, 92)
                    : variant === 4 ? r(h2, 38, 62)
                        : 48;
    const angle = variant === 5 ? Math.round(r(h1, 114, 154)) : 135;

    const dur = isSmall
        ? Math.round(r(h2, 220, 290))
        : Math.round(r(h2, 270, 350));
    const soft = isSmall
        ? Math.round(r(h3, 22, 30))
        : Math.round(r(h3, 26, 36));
    const delay = Math.max(0, Math.min(INK_MAX_WAVE_DELAY_MS, Math.round(delayMs || 0)));

    return {
        ox: `${ox.toFixed(1)}%`,
        oy: `${oy.toFixed(1)}%`,
        angle: `${angle}deg`,
        dur: `${dur}ms`,
        soft: `${soft}%`,
        delay: `${delay}ms`,
        doneMs: dur + delay + 100,
    };
}

/**
 * 计算点阵波纹延迟：宫格按 (行 + 列*1.15) 对角逐格点亮，列表按行自上而下依次点亮。
 * @param {number} index
 * @param {number} cols
 * @returns {number}
 */
function computeWaveDelay(index, cols) {
    const i = Math.max(0, Number(index) || 0);
    const c = Math.max(1, Number(cols) || 1);
    if (c <= 1) return Math.min(INK_MAX_WAVE_DELAY_MS, i * 18);
    const row = Math.floor(i / c);
    const col = i % c;
    return Math.min(INK_MAX_WAVE_DELAY_MS, Math.round((row + col * 1.15) * 24));
}

/**
 * 采集容器内图片 URL 列表（供切源时「旧图 → 水墨 → 新图」无缝过渡）。
 * Hero 封面单独存入 _lastHeroCoverMap，防止 4 图拼贴与单图切源时引发卡片索引错位。
 * @param {Element | null | undefined} root
 * @param {number} [max]
 * @returns {string[]}
 */
function capturePrevCovers(root, max = 120) {
    if (!root) return [];
    if (typeof root.clientWidth === 'number' && root.clientWidth > 0) {
        _lastRootWidthMap.set(root, root.clientWidth);
    }
    const out = [];
    let heroSrc = '';
    const heroMosaic = root.querySelector('.pl-detail-hero-art > .pl-art-mosaic');
    if (heroMosaic && typeof heroMosaic.querySelectorAll === 'function') {
        const urls = [];
        heroMosaic.querySelectorAll('img').forEach((m) => {
            if (!(m instanceof HTMLImageElement)) return;
            const u = (m.currentSrc || m.getAttribute('src') || '').trim();
            if (u && u !== INK_TRANSPARENT_PX && !/^data:image\/svg\+xml/i.test(u)) urls.push(u);
        });
        if (urls.length >= 2) _lastHeroMosaicMap.set(root, urls.slice(0, 4));
        else _lastHeroMosaicMap.delete(root);
    } else {
        _lastHeroMosaicMap.delete(root);
    }
    const hideRows = Boolean(root.classList?.contains('is-song-gallery-active'));
    const heroArt = root.querySelector('.pl-detail-hero-art');
    if (heroArt) {
        const hImg = heroArt.querySelector('img');
        if (hImg instanceof HTMLImageElement) {
            const hSrc = (hImg.currentSrc || hImg.getAttribute('src') || '').trim();
            if (hSrc && hSrc !== INK_TRANSPARENT_PX && !/^data:image\/svg\+xml/i.test(hSrc)) heroSrc = hSrc;
        }
    }
    const slots = collectSlotNodes(root);
    if (slots.length) {
        /* 严格按卡片槽位下标采集：无封面槽位写 '' 占位，绝不挤压后续槽位引发错位 1 格 */
        for (let i = 0; i < slots.length && out.length < max; i++) {
            const img = readSlotImg(slots[i]);
            if (!img) {
                out.push('');
                continue;
            }
            const src = (img.currentSrc || img.getAttribute('src') || '').trim();
            if (!src || src === INK_TRANSPARENT_PX || /^data:image\/svg\+xml/i.test(src)) {
                out.push('');
                continue;
            }
            out.push(src);
        }
    } else {
        const imgs = root.querySelectorAll(INK_ELIGIBLE_SEL);
        for (let i = 0; i < imgs.length && out.length < max; i++) {
            const img = imgs[i];
            if (!(img instanceof HTMLImageElement)) continue;
            if (img.matches(INK_EXCLUDE_SEL)) continue;
            if (hideRows && img.closest('.result-item')) continue;
            const src = (img.currentSrc || img.getAttribute('src') || '').trim();
            if (!src || src === INK_TRANSPARENT_PX || /^data:image\/svg\+xml/i.test(src)) continue;
            if (img.closest('.pl-detail-hero-art')) {
                if (!heroSrc) heroSrc = src;
                continue;
            }
            out.push(src);
        }
    }
    if (heroSrc) _lastHeroCoverMap.set(root, heroSrc);
    else _lastHeroCoverMap.delete(root);
    return out;
}

/** @param {Element | null} host */
function removeInkUnderlay(host) {
    if (!host) return;
    const old = host.querySelector(':scope > .aria-ink-underlay');
    if (old) old.remove();
}

// 大拼贴的墨斑固定为正方形，复用透明纹理，保留原有缩放和透明度动画。
let inkRipple = '';
/** @param {HTMLElement | null} layer */
function prepareRipple(layer = null) {
    if (!inkRipple) {
        const c = document.createElement('canvas');
        c.width = c.height = 256;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        const g = ctx.createRadialGradient(128, 128, 0, 128, 128, Math.SQRT2 * 128);
        g.addColorStop(0, 'rgba(10,14,22,.56)');
        g.addColorStop(.46, 'rgba(14,18,28,.28)');
        g.addColorStop(.74, 'rgba(14,18,28,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 256, 256);
        inkRipple = 'url("' + c.toDataURL() + '")';
    }
    layer?.style.setProperty('--ink-ripple', inkRipple);
}

// 首次拼贴切换前在空闲期生成一次墨斑，仍保留未就绪时的同步路径。
function warmRipple() {
    if (!inkRipple && typeof requestIdleCallback === 'function') {
        requestIdleCallback(() => prepareRipple());
    }
}

/**
 * 在封面容器内垫入旧拼贴或旧单图底层，并挂载静态水墨晕斑。
 * @param {HTMLElement | null} host
 * @param {string} prevSrc
 * @param {{ ox?: string, oy?: string, dur?: string, delay?: string }} [params]
 * @param {string[] | null} [prevMosaic]
 */
function attachHostInkUnderlay(host, prevSrc, params, prevMosaic = null) {
    if (!host || !(host instanceof HTMLElement)) return null;
    if (!prevSrc && !(Array.isArray(prevMosaic) && prevMosaic.length >= 2)) return null;
    if (!host.matches('.pl-sleeve-art, .hp-card-cover-wrap, .pl-detail-hero-art, .artist-card-avatar, .mv-card-thumb, .mm-card-cover, .playlist-cover')) {
        return null;
    }
    removeInkUnderlay(host);
    if (prevSrc && !prevMosaic && host.matches('#rankList .pl-song-sleeve-card .pl-sleeve-art')) {
        // 沿用封面 img 的解码缓存和外层裁切，不再将原图重新绘制为带圆角的 CSS 背景。
        const old = document.createElement('img');
        old.className = 'aria-ink-underlay';
        old.alt = '';
        old.decoding = 'async';
        old.dataset.noInk = '1';
        old.src = prevSrc;
        host.insertBefore(old, host.firstChild);
        return host;
    }
    const layer = document.createElement('span');
    layer.setAttribute('aria-hidden', 'true');
    if (Array.isArray(prevMosaic) && prevMosaic.length >= 2) {
        layer.className = 'aria-ink-underlay is-mosaic-underlay';
        prepareRipple(layer);
        for (let i = 0; i < Math.min(4, prevMosaic.length); i++) {
            const tile = document.createElement('img');
            tile.src = prevMosaic[i];
            tile.alt = '';
            tile.decoding = 'async';
            tile.setAttribute('data-no-ink', '1');
            layer.appendChild(tile);
        }
    } else {
        layer.className = 'aria-ink-underlay';
        const safeUrl = String(prevSrc || '').replace(/["\\()\r\n]/g, '');
        layer.style.backgroundImage = `url("${safeUrl}")`;
    }
    if (params) {
        if (params.ox) layer.style.setProperty('--ink-ox', params.ox);
        if (params.oy) layer.style.setProperty('--ink-oy', params.oy);
        if (params.dur) layer.style.setProperty('--ink-dur', params.dur);
        if (params.delay) layer.style.setProperty('--ink-delay', params.delay);
    }
    host.insertBefore(layer, host.firstChild);
    return host;
}

/**
 * 找到卡片/行/Hero 对应的文本容器，使其与封面点阵波纹同步淡入淡出。
 * @param {Element | null | undefined} el
 * @returns {HTMLElement | null}
 */
function findInkTextHost(el) {
    if (!el || typeof el.closest !== 'function') return null;
    const hero = el.closest('.pl-detail-hero');
    if (hero) return /** @type {HTMLElement | null} */ (hero.querySelector('.pl-detail-hero-info'));
    const card = el.closest('.pl-sleeve-card, .hp-card, .rank-board-card, .result-item, .mm-card, .artist-card');
    if (!card) return null;
    return /** @type {HTMLElement | null} */ (card.querySelector('.pl-sleeve-body, .hp-card-body, .rank-board-meta, .result-info, .mm-card-body, .artist-card-info'));
}

/**
 * 在图片父容器内临时放置一枚「旧封面 + 静态水墨晕斑」底层，
 * 使新图由旧图经纯 GPU 水墨扩散替换，杜绝空白闪现。
 * @param {HTMLImageElement} img
 * @param {string} prevSrc
 * @param {{ ox?: string, oy?: string, dur?: string, delay?: string }} [params]
 */
function attachInkUnderlay(img, prevSrc, params) {
    if (!prevSrc) return null;
    const rawParent = img.parentElement;
    if (rawParent && rawParent.matches('.pl-art-mosaic')) return null;
    return attachHostInkUnderlay(rawParent, prevSrc, params, null);
}

/** @param {Element} el */
function isEligibleImg(el) {
    if (!(el instanceof HTMLImageElement)) return false;
    if (el.matches(INK_EXCLUDE_SEL)) return false;
    if (!el.matches(INK_ELIGIBLE_SEL)) return false;
    const raw = (el.getAttribute('src') || '').trim();
    if (!raw || raw === INK_TRANSPARENT_PX) return false;
    if (/^data:image\/svg\+xml/i.test(raw)) return false;
    return true;
}

/** @param {HTMLImageElement} img */
function clearInkTimer(img) {
    const meta = _inkMeta.get(img);
    if (meta && meta.doneTimer) {
        clearTimeout(meta.doneTimer);
        meta.doneTimer = 0;
    }
}

/** @param {HTMLImageElement} img */
function finishInkReveal(img) {
    clearInkTimer(img);
    img.dataset.ariaInk = 'done';
    img.removeAttribute('data-ink-variant');
    img.style.removeProperty('--ink-ox');
    img.style.removeProperty('--ink-oy');
    img.style.removeProperty('--ink-angle');
    img.style.removeProperty('--ink-dur');
    img.style.removeProperty('--ink-soft');
    img.style.removeProperty('--ink-delay');
}

/**
 * 触发一次水墨掉落晕染动画。
 * @param {HTMLImageElement} img
 * @param {string} src
 * @param {{ delayMs?: number, prevSrc?: string }} [opts]
 */
function triggerInkReveal(img, src, opts = {}) {
    const meta = _inkMeta.get(img);
    if (!meta || meta.src !== src) return;
    clearInkTimer(img);

    const isSmall = img.matches(INK_SMALL_SEL);
    const variant = pickInkVariant(src, ++_inkSeq);
    const p = pickInkParams(variant, src, isSmall, opts.delayMs || 0);
    const underlayHost = (opts.prevSrc && opts.prevSrc !== src)
        ? attachInkUnderlay(img, opts.prevSrc, p)
        : null;

    img.dataset.inkVariant = String(variant);
    if (isSmall) img.dataset.inkSize = 'sm';
    else img.removeAttribute('data-ink-size');

    img.style.setProperty('--ink-ox', p.ox);
    img.style.setProperty('--ink-oy', p.oy);
    img.style.setProperty('--ink-angle', p.angle);
    img.style.setProperty('--ink-dur', p.dur);
    img.style.setProperty('--ink-soft', p.soft);
    img.style.setProperty('--ink-delay', p.delay);

    img.dataset.ariaInk = 'reveal';

    if (opts.batch) {
        opts.batch.imgs.push(img);
        if (underlayHost) opts.batch.underlayHosts.push(underlayHost);
        return p.doneMs;
    }

    const onEnd = () => {
        img.removeEventListener('animationend', onEnd);
        if (_inkMeta.get(img) !== meta) return;
        if (underlayHost) removeInkUnderlay(underlayHost);
        finishInkReveal(img);
    };
    img.addEventListener('animationend', onEnd, { once: true });
    meta.doneTimer = window.setTimeout(onEnd, Math.min(p.doneMs, INK_FALLBACK_DONE_MS));
    return p.doneMs;
}

/**
 * 检查并预解码图片：整图未就绪前绝不把半截扫描线放到真实 DOM <img> 上。
 * @param {HTMLImageElement} img
 * @param {string} rawSrc
 * @param {number} token
 */
function loadFullAndReveal(img, rawSrc, token) {
    const meta = _inkMeta.get(img);
    if (!meta || meta.token !== token) return;

    const loader = new Image();
    loader.decoding = 'async';
    let settled = false;
    const abortLoader = () => {
        loader.onload = null;
        loader.onerror = null;
        try { loader.src = ''; } catch { /* ignore */ }
    };

    const commitReady = () => {
        if (settled) return;
        settled = true;
        const cur = _inkMeta.get(img);
        if (!cur || cur.token !== token || !img.isConnected) {
            abortLoader();
            return;
        }
        const alreadySeen = _seenInkUrls.has(rawSrc);
        const skipAnim = img.dataset.inkNoAnim === '1';
        delete img.dataset.inkNoAnim;
        delete img.dataset.inkEager;
        markSeenUrl(rawSrc);
        /* 若并发加载同一张图已播过首次动画，或处于屏外预切批次，直接就位不再播遮罩 */
        if (alreadySeen || skipAnim) {
            delete img.dataset.inkPendingPrev;
            delete img.dataset.inkPendingDelay;
            if (img.getAttribute('src') !== rawSrc) {
                img.dataset.ariaInkSelf = '1';
                img.setAttribute('src', rawSrc);
                delete img.dataset.ariaInkSelf;
            }
            finishInkReveal(img);
            return;
        }
        /* ★ 同步同一帧挂上 reveal + 真实 src（animation-fill-mode: both），
           若带旧图底层/波纹延迟则消费后清理，彻底杜绝亮图闪帧或空白淡入。 */
        const pendingPrev = img.dataset.inkPendingPrev || '';
        const pendingDelay = Number(img.dataset.inkPendingDelay) || 0;
        delete img.dataset.inkPendingPrev;
        delete img.dataset.inkPendingDelay;
        triggerInkReveal(img, rawSrc, { prevSrc: pendingPrev, delayMs: pendingDelay });
        if (img.getAttribute('src') !== rawSrc) {
            img.dataset.ariaInkSelf = '1';
            img.setAttribute('src', rawSrc);
            delete img.dataset.ariaInkSelf;
        }
    };

    const commitError = () => {
        if (settled) return;
        settled = true;
        const cur = _inkMeta.get(img);
        if (!cur || cur.token !== token) return;
        delete img.dataset.ariaInk;
        img.removeAttribute('data-ink-overlay');
        img.removeAttribute('data-ink-real-src');
        /* 触发原元素自带的 onerror 兜底（隐藏破图或露出首字/渐变），避免二次请求 */
        try {
            img.dispatchEvent(new Event('error'));
        } catch { /* ignore */ }
    };

    loader.onload = () => {
        if (settled) return;
        if (typeof loader.decode === 'function') {
            loader.decode().then(commitReady, commitReady);
        } else {
            commitReady();
        }
    };
    loader.onerror = commitError;
    loader.src = rawSrc;
    if (loader.complete && loader.naturalWidth > 0) {
        if (typeof loader.decode === 'function') {
            loader.decode().then(commitReady, commitReady);
        } else {
            commitReady();
        }
    }
}

/** @type {IntersectionObserver | null} */
let _inkIO = null;
function getInkObserver() {
    if (_inkIO || typeof IntersectionObserver === 'undefined') return _inkIO;
    _inkIO = new IntersectionObserver((entries) => {
        for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const img = /** @type {HTMLImageElement} */ (entry.target);
            _inkIO.unobserve(img);
            const start = _inkLazyStart.get(img);
            if (start) {
                _inkLazyStart.delete(img);
                start();
            }
        }
    }, { rootMargin: '800px 0px' });
    return _inkIO;
}

// 同一网络批次可能同时完成几十次解码，限制每帧的动画提交数。
const readyCovers = new Map();
let readyFrame = 0;
function commitCovers() {
    readyFrame = 0;
    let budget = 3;
    for (const [img, commit] of readyCovers) {
        readyCovers.delete(img);
        if (commit() && --budget === 0) break;
    }
    if (readyCovers.size) readyFrame = requestAnimationFrame(commitCovers);
}

function decodeSongCover(img, src, token) {
    // 使用已经发起的原图请求，避免先改成透明像素再创建第二个 Image。
    img.dataset.ariaInk = 'pending';
    img.dataset.inkOverlay = '1';
    const valid = () => img.isConnected && _inkMeta.get(img)?.token === token && img.getAttribute('src') === src;
    const ready = () => {
        if (!valid()) return;
        readyCovers.set(img, () => {
            if (!valid()) return false;
            const skip = img.dataset.inkNoAnim === '1';
            const delayMs = Number(img.dataset.inkPendingDelay) || 0;
            delete img.dataset.inkPendingDelay;
            delete img.dataset.inkPendingPrev;
            delete img.dataset.inkNoAnim;
            delete img.dataset.inkEager;
            if (!img.naturalWidth) {
                delete img.dataset.ariaInk;
                return false;
            }
            markSeenUrl(src);
            if (skip) finishInkReveal(img);
            else triggerInkReveal(img, src, { delayMs });
            return true;
        });
        if (!readyFrame) readyFrame = requestAnimationFrame(commitCovers);
    };
    // URL 切换和坏图均会拒绝 decode，由代次检查和原生 onerror 处理。
    img.decode().then(ready, ready);
}

/** @param {HTMLImageElement} img */
function processImg(img) {
    if (!isEligibleImg(img)) return;
    if (img.dataset.ariaInkSelf === '1') return;

    const rawSrc = (img.getAttribute('src') || '').trim();
    const prev = _inkMeta.get(img);
    if (prev && prev.src === rawSrc) return;
    if (_inkLazyStart.delete(img)) _inkIO?.unobserve(img);
    const rankRow = img.matches('img.result-cover') && img.closest('#rankList');
    if (rankRow && img.loading === 'lazy' && !img.complete && typeof img.decode === 'function') {
        clearInkTimer(img);
        const token = (prev?.token || 0) + 1;
        _inkMeta.set(img, { src: rawSrc, token, doneTimer: 0 });
        img.dataset.ariaInk = 'pending';
        const start = () => {
            if (!img.isConnected || _inkMeta.get(img)?.token !== token) return;
            img.loading = 'eager';
            decodeSongCover(img, rawSrc, token);
        };
        const io = getInkObserver();
        if (io) {
            _inkLazyStart.set(img, start);
            io.observe(img);
        } else start();
        return;
    }
    if (img.loading === 'lazy' && img.dataset.inkNoAnim === '1'
        && img.matches('#rankList .pl-song-sleeve-card img.pl-art-img')) {
        // 屏外卡片使用原生懒加载，避免透明像素替换、额外 Image 及强制解码。
        clearInkTimer(img);
        _inkMeta.set(img, { src: rawSrc, token: (prev?.token || 0) + 1, doneTimer: 0 });
        delete img.dataset.inkNoAnim;
        finishInkReveal(img);
        return;
    }
    if ((!img.complete || img.dataset.inkPendingDelay != null)
        && (!_seenInkUrls.has(rawSrc) || img.dataset.inkPendingDelay != null)
        && typeof img.decode === 'function' && img.loading !== 'lazy'
        && (rankRow || img.matches('#rankList .pl-song-sleeve-card img.pl-art-img'))) {
        clearInkTimer(img);
        const token = (prev?.token || 0) + 1;
        _inkMeta.set(img, { src: rawSrc, token, doneTimer: 0 });
        decodeSongCover(img, rawSrc, token);
        return;
    }

    /* 本会话已加载/展示过该 URL：直接秒开，绝不闪骨架也不重复播动画 */
    if (_seenInkUrls.has(rawSrc)) {
        _inkMeta.set(img, { src: rawSrc, token: (prev ? prev.token : 0) + 1, doneTimer: 0 });
        if (img.dataset.ariaInk !== 'done') finishInkReveal(img);
        return;
    }

    const token = (prev ? prev.token : 0) + 1;
    clearInkTimer(img);
    _inkMeta.set(img, { src: rawSrc, token, doneTimer: 0 });

    /* 浏览器已命中缓存且整图解码完成：记入已见并直接显示，不打扰用户 */
    if (img.complete && img.naturalWidth > 0) {
        markSeenUrl(rawSrc);
        finishInkReveal(img);
        return;
    }

    const isOverlay = img.matches(INK_OVERLAY_SEL);
    if (isOverlay) img.dataset.inkOverlay = '1';
    else img.removeAttribute('data-ink-overlay');

    /* 首次未加载完成的图片：用 1x1 透明像素占位并挂 shimmering 底纹，避免渐进式一条一条显示 */
    img.dataset.ariaInk = 'pending';
    img.dataset.inkRealSrc = rawSrc;
    img.dataset.ariaInkSelf = '1';
    img.setAttribute('src', INK_TRANSPARENT_PX);
    delete img.dataset.ariaInkSelf;

    const start = () => loadFullAndReveal(img, rawSrc, token);
    const isLazy = (img.getAttribute('loading') || '').toLowerCase() === 'lazy';
    const isEagerSwitch = img.dataset.inkEager === '1';
    const io = (isLazy && !isEagerSwitch) ? getInkObserver() : null;
    if (io) {
        _inkLazyStart.set(img, start);
        io.observe(img);
    } else if (isEagerSwitch && img.dataset.inkNoAnim === '1') {
        /* 屏外预切封面略微让出首帧带宽，但立刻随切换在后台全部切完 */
        const bgDelay = Math.min(980, Math.max(420, Number(img.dataset.inkBgDelay) || 460));
        const gen = img.dataset.inkWaveGen || '';
        const genRoot = gen ? img.closest('.rank-list, .hp-body, #searchResults, .favorites-list, .playlists-list') : null;
        delete img.dataset.inkBgDelay;
        delete img.dataset.inkWaveGen;
        window.setTimeout(() => {
            if (!img.isConnected) return;
            if (gen && genRoot && String(_rootWaveGen.get(genRoot) || '') !== gen) return;
            if (typeof window.requestIdleCallback === 'function') {
                window.requestIdleCallback(() => {
                    if (!img.isConnected) return;
                    if (gen && genRoot && String(_rootWaveGen.get(genRoot) || '') !== gen) return;
                    start();
                }, { timeout: 220 });
            } else {
                start();
            }
        }, bgDelay);
    } else {
        start();
    }
}

/** @param {Node} root */
function scanSubtree(root) {
    if (!root) return;
    if (root instanceof HTMLImageElement) {
        if (!root.isConnected) return;
        processImg(root);
        return;
    }
    if (root instanceof Element) {
        /* 跳过已卸载子树与无子元素纯文本节点，杜绝连续快切时无效扫描 */
        if (!root.isConnected || !root.firstElementChild) return;
        const hideRows = Boolean(root.closest?.('.is-song-gallery-active') || root.classList?.contains('is-song-gallery-active'));
        root.querySelectorAll(INK_ELIGIBLE_SEL).forEach((el) => {
            if (!(el instanceof HTMLImageElement)) return;
            if (hideRows && el.closest('.result-item')) return;
            processImg(el);
        });
        return;
    }
    if (root instanceof Document || root instanceof DocumentFragment) {
        root.querySelectorAll(INK_ELIGIBLE_SEL).forEach((el) => {
            if (el instanceof HTMLImageElement) processImg(el);
        });
    }
}

function bootInkImages() {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    scanSubtree(document);

    /** @type {Set<Node>} */
    const pendingNodes = new Set();
    let flushScheduled = false;
    const flush = () => {
        flushScheduled = false;
        if (!pendingNodes.size) return;
        const batch = Array.from(pendingNodes);
        pendingNodes.clear();
        for (const node of batch) scanSubtree(node);
    };

    const mo = new MutationObserver((records) => {
        for (const rec of records) {
            if (rec.type === 'attributes' && rec.attributeName === 'src') {
                if (rec.target instanceof HTMLImageElement) pendingNodes.add(rec.target);
                continue;
            }
            if (rec.type === 'childList') {
                for (let i = 0; i < rec.addedNodes.length; i++) {
                    const node = rec.addedNodes[i];
                    if (node instanceof HTMLImageElement || (node instanceof Element && node.firstElementChild)) {
                        pendingNodes.add(node);
                    }
                }
            }
        }
        if (pendingNodes.size && !flushScheduled) {
            flushScheduled = true;
            queueMicrotask(flush);
        }
    });
    mo.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['src'],
    });
}

if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bootInkImages, { once: true });
    } else {
        bootInkImages();
    }
}

/**
 * 根据容器估算当前网格列数（避免同步读取每张卡片布局触发回流）。
 * @param {Element} root
 * @returns {number}
 */
function estimateGridCols(root) {
    if (root.classList?.contains('pl-detail-enhanced') && !root.classList.contains('is-song-gallery-active')) {
        return 1;
    }
    const grid = root.querySelector('.is-sleeve-grid:not([hidden]), .pl-song-lattice-grid:not([hidden]), .hp-grid:not([hidden]), .rank-board-grid:not([hidden])');
    if (!grid) return 1;
    const cachedW = _lastRootWidthMap.get(root) || 0;
    const w = cachedW || root.clientWidth || (typeof window !== 'undefined' ? window.innerWidth - 260 : 800) || 800;
    const dens = grid.getAttribute('data-density') || 'cozy';
    const mode = grid.getAttribute('data-view-mode') || 'lattice';
    const minCol = dens === 'compact'
        ? (mode === 'classic' ? 132 : 150)
        : dens === 'poster'
            ? (mode === 'classic' ? 218 : 248)
            : (mode === 'classic' ? 168 : 196);
    const gap = dens === 'compact' ? 13 : (dens === 'poster' ? 22 : 18);
    return Math.max(1, Math.min(8, Math.floor((w + gap) / (minCol + gap))));
}

/**
 * 计算可见窗口起止下标（支持切源回到记忆位置 savedTop 时从当前视口位置起播波纹）。
 * @param {number} total
 * @param {number} cols
 * @param {number} savedTop
 * @param {number} animMax
 */
function computeWaveWindow(total, cols, savedTop, animMax) {
    const safeTotal = Math.max(0, Number(total) || 0);
    const safeCols = Math.max(1, Number(cols) || 1);
    const safeTop = Math.max(0, Number(savedTop) || 0);
    const safeMax = Math.max(1, Math.min(32, Number(animMax) || 24));
    if (safeTotal <= safeMax || safeTop <= 16) {
        return { start: 0, end: Math.min(safeTotal, safeMax) };
    }
    const estRowH = safeCols === 1 ? 64 : 256;
    const estHeroH = safeCols === 1 ? 188 : 52;
    const startRow = Math.max(0, Math.floor((safeTop - estHeroH) / estRowH));
    const start = Math.min(Math.max(0, safeTotal - safeMax), startRow * safeCols);
    return { start, end: Math.min(safeTotal, start + safeMax) };
}

/**
 * 在显式切换音源/分类时：
 *  - 对当前视口区间 [start, end) 按「点阵波纹」顺序触发旧图→水墨→新图变换；
 *  - 对区间外（包括底下未滚动到）的所有封面取消懒加载拦截并在后台分批提前切完，
 *    确保滚动下去时所有封面都已随上面一起切换完毕，不再滞后弹窗。
 * @param {Element | null | undefined} root
 * @param {{ max?: number, prevCovers?: string[], savedTop?: number, preloadAll?: boolean, cardUpdates?: Map<Element, () => void> | null }} [opts]
 * @returns {number} 分帧模式返回计划参与波纹的槽位数，其余模式返回本次处理的图片数
 */
function replayInkInContainer(root, opts = {}) {
    if (!root || typeof window === 'undefined') return 0;
    const html = document.documentElement;
    const body = document.body;
    const reduced = (() => {
        try { return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch { return false; }
    })();
    const skipMotion = reduced
        || html?.classList.contains('is-software-renderer')
        || html?.classList.contains('aria-reduced-motion')
        || body?.classList.contains('perf-low')
        || body?.classList.contains('perf-minimal');
    const animMax = Math.max(1, Math.min(24, Number(opts.max) || 20));
    const prevCovers = Array.isArray(opts.prevCovers) ? opts.prevCovers : [];
    const prevHeroCover = _lastHeroCoverMap.get(root) || '';
    const prevHeroMosaic = _lastHeroMosaicMap.get(root) || null;
    const savedTop = Math.max(0, Number(opts.savedTop) || 0);
    const preloadAll = opts.preloadAll !== false;
    const cols = estimateGridCols(root);
    flushWaveBatch(root);
    const nowTs = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
    // 分帧更新的卡片保留完整动画，其余入口保持原来的突发合并策略。
    const prevWaveTs = opts.cardUpdates?.size ? 0 : (_lastWaveAtMap.get(root) || 0);
    const isBurst = prevWaveTs > 0 && (nowTs - prevWaveTs) < 180;
    _lastWaveAtMap.set(root, nowTs);
    const waveGen = (_rootWaveGen.get(root) || 0) + 1;
    _rootWaveGen.set(root, waveGen);

    const hideRows = Boolean(root.classList?.contains('is-song-gallery-active'));
    /** @type {Array<{ slotIdx: number, img: HTMLImageElement | null }>} */
    const slotEntries = [];
    const heroImgs = [];
    const heroArtRoot = root.querySelector('.pl-detail-hero-art');
    if (heroArtRoot) {
        heroArtRoot.querySelectorAll('img').forEach((m) => {
            if (m instanceof HTMLImageElement && !m.matches(INK_EXCLUDE_SEL)) heroImgs.push(m);
        });
    }
    const slotNodes = collectSlotNodes(root);
    const updates = opts.cardUpdates;
    const staged = Boolean(updates?.size && !skipMotion && !isBurst && typeof requestAnimationFrame === 'function');
    if (!staged && updates?.size) {
        for (const fill of updates.values()) fill();
        updates.clear();
    }
    if (slotNodes.length) {
        for (let i = 0; i < slotNodes.length; i++) {
            slotEntries.push({ slotIdx: i, img: staged ? null : readSlotImg(slotNodes[i]) });
        }
    } else {
        const rawImgs = root.querySelectorAll(INK_ELIGIBLE_SEL);
        for (let i = 0; i < rawImgs.length; i++) {
            const img = rawImgs[i];
            if (!(img instanceof HTMLImageElement)) continue;
            if (img.matches(INK_EXCLUDE_SEL)) continue;
            if (hideRows && img.closest('.result-item')) continue;
            if (img.closest('.pl-detail-hero-art')) continue;
            slotEntries.push({ slotIdx: slotEntries.length, img });
        }
    }
    if (!slotEntries.length && !heroImgs.length) return 0;

    /** 本轮波纹的统一批清理清单（消除 40 次分散 animationend/setTimeout 触发布局风暴） */
    const waveBatch = {
        imgs: /** @type {HTMLImageElement[]} */ ([]),
        underlayHosts: /** @type {HTMLElement[]} */ ([]),
        textEls: /** @type {HTMLElement[]} */ ([]),
        mosaicEl: /** @type {HTMLElement | null} */ (null),
        timerId: 0,
        raf: 0,
        observer: null,
    };
    let maxDoneMs = 0;
    const waiting = [];
    let mosaicUntil = 0;
    let touched = 0;
    /* 连点突发（<180ms）时跳过额外 underlay/文本动画层与屏外解码，守住 200~300 FPS */
    const heroArtHost = /** @type {HTMLElement | null} */ (heroArtRoot);
    if (!isBurst && heroArtHost && (prevHeroCover || prevHeroMosaic)) {
        const heroMosaic = /** @type {HTMLElement | null} */ (heroArtHost.querySelector(':scope > .pl-art-mosaic'));
        const heroParams = { ox: '50%', oy: '48%', dur: '280ms', delay: '0ms', doneMs: 360 };
        if (!skipMotion) {
            const heroText = findInkTextHost(heroArtHost);
            if (heroText) {
                heroText.style.animationDelay = heroParams.delay;
                heroText.dataset.ariaInkText = 'reveal';
                waveBatch.textEls.push(heroText);
            }
            if (heroMosaic) {
                /* 整个 2x2 拼贴作为单层整体浮现 + 完整旧封面底层（单图或旧 2x2 拼贴） */
                const hHost = attachHostInkUnderlay(heroArtHost, prevHeroCover, heroParams, prevHeroMosaic);
                if (hHost) waveBatch.underlayHosts.push(hHost);
                heroMosaic.style.setProperty('--ink-dur', heroParams.dur);
                heroMosaic.style.setProperty('--ink-delay', heroParams.delay);
                heroMosaic.dataset.ariaInkGroup = 'reveal';
                waveBatch.mosaicEl = heroMosaic;
                if (heroParams.doneMs > maxDoneMs) maxDoneMs = heroParams.doneMs;
                // 拼贴作为整体过渡，直接解码这四张实际图片。旧拼贴在背景保持可见。
                const decoding = [];
                heroImgs.forEach((m) => {
                    const s = (m.getAttribute('src') || '').trim();
                    if (s && s !== INK_TRANSPARENT_PX) {
                        m.setAttribute('loading', 'eager');
                        if (staged && typeof m.decode === 'function') {
                            clearInkTimer(m);
                            _inkMeta.set(m, { src: s, token: (_inkMeta.get(m)?.token || 0) + 1, doneTimer: 0 });
                            finishInkReveal(m);
                            if (!m.complete || !m.naturalWidth) decoding.push(m.decode());
                        } else {
                            m.dataset.inkEager = '1';
                            m.dataset.inkNoAnim = '1';
                        }
                    }
                });
                if (decoding.length) {
                    heroMosaic.style.animationPlayState = 'paused';
                    Promise.allSettled(decoding).then(() => {
                        if (_activeWaveBatch.get(root) !== waveBatch) return;
                        heroMosaic.style.animationPlayState = '';
                        mosaicUntil = performance.now() + heroParams.doneMs;
                    });
                }
                touched++;
            } else if (heroImgs.length > 0) {
                const heroPrimary = heroImgs[0];
                const heroSrc = (heroPrimary.getAttribute('src') || '').trim();
                if (heroSrc && heroSrc !== INK_TRANSPARENT_PX) {
                    const hHost = attachHostInkUnderlay(heroArtHost, prevHeroCover, heroParams, prevHeroMosaic);
                    if (hHost) waveBatch.underlayHosts.push(hHost);
                    if (!heroPrimary.complete || heroPrimary.naturalWidth <= 0) {
                        heroPrimary.setAttribute('loading', 'eager');
                        heroPrimary.dataset.inkEager = '1';
                        delete heroPrimary.dataset.inkNoAnim;
                        if (prevHeroCover && heroSrc !== prevHeroCover) {
                            heroPrimary.dataset.inkPendingPrev = prevHeroCover;
                            heroPrimary.dataset.inkPendingDelay = '0';
                        }
                    } else {
                        clearInkTimer(heroPrimary);
                        _inkMeta.set(heroPrimary, { src: heroSrc, token: (_inkMeta.get(heroPrimary)?.token || 0) + 1, doneTimer: 0 });
                        const dMs = triggerInkReveal(heroPrimary, heroSrc, { delayMs: 0, prevSrc: '', batch: waveBatch }) || heroParams.doneMs;
                        if (dMs > maxDoneMs) maxDoneMs = dMs;
                    }
                    touched++;
                }
            }
        }
    }

    const effectiveMax = isBurst ? Math.min(10, animMax) : animMax;
    const { start, end } = computeWaveWindow(slotEntries.length, cols, savedTop, effectiveMax);
    const preloadCap = (preloadAll && !isBurst) ? Math.min(slotEntries.length, 48) : end;

    const revealSlot = (i, elapsed = 0) => {
        const entry = slotEntries[i];
        const slot = slotNodes[i];
        if (staged && slot) {
            const fill = updates?.get(slot);
            if (fill) { updates.delete(slot); fill(); }
        }
        if (!staged && i >= preloadCap) return;
        const img = staged ? readSlotImg(slot) : entry.img;
        if (!img) return;
        const state = img.dataset.ariaInk;
        if (state === 'reveal' || state === 'pending') return;
        const src = (img.getAttribute('src') || '').trim();
        if (!src || src === INK_TRANSPARENT_PX) return;

        const slotIdx = entry.slotIdx;
        const inWave = !skipMotion && i >= start && i < end;
        const waveIdx = Math.max(0, i - start);
        const prevSrc = isBurst ? '' : (prevCovers[slotIdx] || '');

        if (!inWave) {
            if ((staged || root.id === 'rankList') && img.loading === 'lazy') {
                if (!img.complete) img.dataset.inkNoAnim = '1';
                return;
            }
            /* 视口外封面：延后至可见过渡落稳后再空闲分批预切，避免 290ms 动画期内解码风暴掉帧 */
            if (img.complete && img.naturalWidth > 0) {
                markSeenUrl(src);
                if (state !== 'done') finishInkReveal(img);
            } else {
                img.setAttribute('loading', 'eager');
                img.dataset.inkEager = '1';
                img.dataset.inkNoAnim = '1';
                img.dataset.inkWaveGen = String(waveGen);
                img.dataset.inkBgDelay = String(Math.min(980, 420 + Math.floor(i / 4) * 55));
            }
            touched++;
            return;
        }

        const delayMs = isBurst ? 0 : Math.max(0, computeWaveDelay(waveIdx, cols) - elapsed);
        const waveParams = { dur: isBurst ? '160ms' : '280ms', delay: `${delayMs}ms`, doneMs: (isBurst ? 160 : 280) + delayMs + 80 };
        /* 非连点突发的正常切源才同步淡入文本，并纳入单次批清理 */
        if (!isBurst) {
            const textEl = findInkTextHost(img);
            if (textEl) {
                // 延迟只属于文字层，避免 CSS 变量导致所有标题和副标题重新计算样式。
                textEl.style.animationDelay = waveParams.delay;
                textEl.dataset.ariaInkText = 'reveal';
                waveBatch.textEls.push(textEl);
                if (waveParams.doneMs > maxDoneMs) maxDoneMs = waveParams.doneMs;
            }
        }
        /* 若新图尚未 complete：解除 lazy 拦截并立即垫上旧图底层，避免空白音乐占位闪现 */
        if (!img.complete || img.naturalWidth <= 0) {
            img.setAttribute('loading', 'eager');
            img.dataset.inkEager = '1';
            if (prevSrc && prevSrc !== src) {
                img.dataset.inkPendingPrev = prevSrc;
                img.dataset.inkPendingDelay = String(delayMs);
                const uHost = attachInkUnderlay(img, prevSrc, waveParams);
                if (uHost) {
                    waveBatch.underlayHosts.push(uHost);
                    if (staged) waiting.push(img);
                }
                if (waveParams.doneMs + 300 > maxDoneMs) maxDoneMs = waveParams.doneMs + 300;
            }
            touched++;
            return;
        }
        clearInkTimer(img);
        _inkMeta.set(img, { src, token: (_inkMeta.get(img)?.token || 0) + 1, doneTimer: 0 });
        const dMs = triggerInkReveal(img, src, { delayMs, prevSrc, batch: waveBatch }) || waveParams.doneMs;
        if (dMs > maxDoneMs) maxDoneMs = dMs;
        touched++;
    };

    if (staged) {
        // 节点更新随波前分帧提交。保留对角延时，扣除已经过去的时间，避免串行延长动画。
        const order = Array.from({ length: end - start }, (_, i) => start + i)
            .sort((a, b) => computeWaveDelay(a - start, cols) - computeWaveDelay(b - start, cols));
        let pos = 0;
        _activeWaveBatch.set(root, waveBatch);
        // 屏外内容在波纹结束后分批补齐。只有接近视口的卡片提前提交；
        // 中途再次切源时不解码本轮从未展示的图。滚动恢复时也覆盖起始和目标之间的区域。
        const remaining = new Map();
        for (let i = 0; i < slotNodes.length; i++) {
            if ((i < start || i >= end) && updates.has(slotNodes[i])) remaining.set(slotNodes[i], i);
        }
        const fillNearby = (slot) => {
            const i = remaining.get(slot);
            if (i === undefined) return;
            remaining.delete(slot);
            waveBatch.observer?.unobserve(slot);
            if (updates.has(slot) && root.contains(slot)) revealSlot(i);
        };
        if (remaining.size && typeof IntersectionObserver === 'function') {
            waveBatch.observer = new IntersectionObserver(entries => {
                if (_activeWaveBatch.get(root) !== waveBatch) return;
                for (const entry of entries) if (entry.isIntersecting) fillNearby(entry.target);
            }, { root, rootMargin: '300px 0px' });
            for (const slot of remaining.keys()) waveBatch.observer.observe(slot);
        }
        const complete = () => {
            if (_activeWaveBatch.get(root) !== waveBatch) return;
            if (root.isConnected && updates.size && remaining.size) {
                // 晶格每次改动都会触发网格布局，屏外合批减少重复布局。
                let limit = cols > 1 ? 8 : 2;
                for (const slot of remaining.keys()) {
                    fillNearby(slot);
                    if (--limit === 0) break;
                }
                waveBatch.raf = requestAnimationFrame(complete);
            } else if (root.isConnected && performance.now() - nowTs < 8000 &&
                (waveBatch.mosaicEl?.style.animationPlayState === 'paused' || performance.now() < mosaicUntil ||
                    waiting.some(img => img.dataset.ariaInk === 'pending' || img.dataset.ariaInk === 'reveal'))) {
                // 慢图仍在解码或入场时保留旧图。新切源会立即 flush，并取消本轮清理。
                waveBatch.timerId = window.setTimeout(complete, 100);
            } else flushWaveBatch(root);
        };
        const advance = () => {
            if (_activeWaveBatch.get(root) !== waveBatch) return;
            if (!root.isConnected) {
                flushWaveBatch(root);
                return;
            }
            const elapsed = Math.round(performance.now() - nowTs);
            // 先提交首卡，随后保持在波前之前。掉帧时追赶已到期的卡片。
            let target = Math.min(order.length, pos + (pos && cols > 1 ? 2 : 1));
            while (pos && target < order.length && target < pos + 5 &&
                computeWaveDelay(order[target] - start, cols) <= elapsed) target++;
            while (pos < target) revealSlot(order[pos++], elapsed);
            if (pos < order.length && updates.size) {
                waveBatch.raf = requestAnimationFrame(advance);
            } else {
                waveBatch.raf = 0;
                waveBatch.timerId = window.setTimeout(complete, Math.max(320, maxDoneMs));
            }
        };
        advance();
        return order.length;
    }
    for (let i = 0; i < preloadCap; i++) revealSlot(i);

    if (waveBatch.imgs.length || waveBatch.underlayHosts.length || waveBatch.textEls.length || waveBatch.mosaicEl) {
        _activeWaveBatch.set(root, waveBatch);
        waveBatch.timerId = window.setTimeout(() => {
            if (_activeWaveBatch.get(root) === waveBatch) flushWaveBatch(root);
        }, Math.min(Math.max(320, maxDoneMs), INK_FALLBACK_DONE_MS));
    }
    return touched;
}

/** @type {WeakMap<HTMLElement, { raf: number, abort?: () => void }>} */
const _scrollRafMap = new WeakMap();

/**
 * 取消该容器上挂起的滚动补间与输入监听（防止异步归零或切源覆盖用户手动滚动）。
 * @param {HTMLElement | null | undefined} scroller
 */
function cancelScrollSync(scroller) {
    if (!scroller) return;
    const entry = _scrollRafMap.get(scroller);
    if (entry) {
        if (entry.raf) {
            try { cancelAnimationFrame(entry.raf); } catch { /* ignore */ }
        }
        if (typeof entry.abort === 'function') entry.abort();
        _scrollRafMap.delete(scroller);
    }
}

/**
 * 切换音源后以非线性缓动（easeOutQuart）精准滚动至对应位置：
 *  1. 已记忆位置（hasSaved=true）→ 非线性平滑滚至夹紧后的 savedTop；
 *  2. 未记忆位置且 preferPlaying=true → 非线性平滑居中当前播放条目；
 *  3. 否则非线性平滑回到顶部 0。
 *  用户滚动/触摸/按下指针时立即中断，无抢夺感。
 * @param {HTMLElement | null | undefined} scroller
 * @param {{ savedTop?: number, hasSaved?: boolean, preferPlaying?: boolean, selector?: string, fromTop?: number }} [opts]
 */
function scrollToCorresponding(scroller, opts = {}) {
    if (!scroller || typeof window === 'undefined') return;
    cancelScrollSync(scroller);
    const hasSaved = Boolean(opts.hasSaved);
    const preferPlaying = opts.preferPlaying !== false;
    const savedTop = Math.max(0, Number(opts.savedTop) || 0);
    // 仅同步切换可使用写入前的读数。异步加载完成时以新布局为准。
    if (hasSaved && savedTop <= 2 && opts.fromTop != null && opts.fromTop <= 2) {
        return;
    }
    const reduced = (() => {
        try { return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch { return false; }
    })();

    const state = { raf: 0, abort: undefined };
    _scrollRafMap.set(scroller, state);

    state.raf = requestAnimationFrame(() => {
        if (_scrollRafMap.get(scroller) !== state || !scroller.isConnected) {
            cancelScrollSync(scroller);
            return;
        }
        // 常见的首次切源没有历史位置也没有正在播放的卡片，无需测量整张网格。
        if (!hasSaved && preferPlaying && !opts.selector && scroller.classList.contains('is-song-gallery-active')
            && !scroller.querySelector('.pl-song-sleeve-card.is-playing-song') && opts.fromTop === 0) {
            cancelScrollSync(scroller);
            return;
        }
        const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        let targetTop = 0;
        if (hasSaved) {
            targetTop = Math.min(savedTop, maxScroll);
        } else if (preferPlaying) {
            const isCardGallery = scroller.classList.contains('is-song-gallery-active');
            const sel = opts.selector || (isCardGallery
                ? '.pl-song-sleeve-card.is-playing-song'
                : '.pl-track-row.now-playing-active, .pl-track-row.is-playing, .result-item.now-playing-active, .result-item.is-playing');
            const candidates = scroller.querySelectorAll(sel);
            for (let i = 0; i < candidates.length; i++) {
                const el = candidates[i];
                if (!(el instanceof HTMLElement)) continue;
                const sRect = scroller.getBoundingClientRect();
                const aRect = el.getBoundingClientRect();
                if (sRect.height > 0 && aRect.height > 0) {
                    const offset = (aRect.top - sRect.top) + scroller.scrollTop;
                    targetTop = Math.max(0, Math.min(maxScroll, offset - (sRect.height - aRect.height) * 0.38));
                    break;
                }
            }
        }

        const startTop = scroller.scrollTop || 0;
        const delta = targetTop - startTop;
        if (reduced || Math.abs(delta) <= 2) {
            scroller.scrollTop = targetTop;
            cancelScrollSync(scroller);
            return;
        }

        const nowFn = (typeof performance !== 'undefined' && typeof performance.now === 'function')
            ? () => performance.now()
            : () => Date.now();
        const duration = Math.round(Math.min(460, Math.max(260, 200 + Math.abs(delta) * 0.2)));
        const t0 = nowFn();

        const onUserInput = () => cancelScrollSync(scroller);
        if (typeof scroller.addEventListener === 'function') {
            scroller.addEventListener('wheel', onUserInput, { passive: true, once: true });
            scroller.addEventListener('touchstart', onUserInput, { passive: true, once: true });
            scroller.addEventListener('pointerdown', onUserInput, { passive: true, once: true });
            state.abort = () => {
                scroller.removeEventListener('wheel', onUserInput);
                scroller.removeEventListener('touchstart', onUserInput);
                scroller.removeEventListener('pointerdown', onUserInput);
            };
        }

        let lastWrittenTop = Math.round(startTop);
        const step = () => {
            if (_scrollRafMap.get(scroller) !== state || !scroller.isConnected) {
                cancelScrollSync(scroller);
                return;
            }
            const t = Math.max(0, Math.min(1, (nowFn() - t0) / duration));
            /* easeOutQuart 非线性减速，高刷屏下丝滑落位；300Hz 跳过重复同像素写入 */
            const eased = 1 - Math.pow(1 - t, 4);
            const nextTop = Math.round(startTop + delta * eased);
            if (nextTop !== lastWrittenTop) {
                lastWrittenTop = nextTop;
                scroller.scrollTop = nextTop;
            }
            if (t >= 1) {
                if (lastWrittenTop !== targetTop) scroller.scrollTop = targetTop;
                cancelScrollSync(scroller);
                return;
            }
            state.raf = requestAnimationFrame(step);
        };
        state.raf = requestAnimationFrame(step);
    });
}

if (typeof globalThis !== 'undefined' && globalThis.Aria) {
    globalThis.Aria.inkImage = {
        pickVariant: pickInkVariant,
        pickParams: pickInkParams,
        computeWaveDelay,
        computeWaveWindow,
        capturePrevCovers,
        warmRipple,
        scan: scanSubtree,
        replayContainer: replayInkInContainer,
        scrollToMatch: scrollToCorresponding,
        cancelScroll: cancelScrollSync,
        hasSeen: (url) => _seenInkUrls.has(url),
        markSeen: markSeenUrl,
        VARIANT_COUNT: INK_VARIANT_COUNT,
    };
}
