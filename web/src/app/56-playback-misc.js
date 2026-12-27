/* ============================================================
 * 56-playback-misc.js — 由 src/app.js 拆分自动生成（split_app.js）
 * 来源区间: 原第 794-1051 行 | 单元数: 4
 * 参照源 web/src/app.js 已删除（拆分完成，勿按旧行号定位）；仅改分片
 * ============================================================ */
import { audio } from './20-lyrics-render.js';
import { arrangeWordCloud, isCloudHeadline } from '../core/wordCloudLayout.js';
import { updateWordcloudCamera } from './57-wordcloud-camera.js';
import { composeFlyinLineDOM } from '../core/flyinLayout.js';

/* ========== 获取时长 ========== */
function getDuration() {
            if (audio.duration && !isNaN(audio.duration)) {
                return audio.duration * 1000;
            }
            return 0;
        }

/* ========== 飞入模式：更新底部翻译/罗马音区域 ========== */
let _flyinTransTimer = 0;
function updateFlyinTranslation(lineIndex) {
            const flyinArea = typeof document !== 'undefined' ? document.getElementById('flyinTranslationArea') : null;
            if (!flyinArea) return;
            const flyinTrans = typeof document !== 'undefined' ? document.getElementById('flyinTranslation') : null;
            const flyinRoma = typeof document !== 'undefined' ? document.getElementById('flyinRomaji') : null;
            const line = lyrics[lineIndex];
            if (!line) return;

            /* 先淡出，再更新内容，再淡入。
               ★ 2026-09-27：此前完全无视双语排版开关（appSettings.lyrics.showTranslation/
               showRomaji），只要有译文/罗马音就无脑塞——bilingualCycleBtn（285）切
               「只看原文」时底栏上方的翻译/罗马音区纹丝不动，用户报「按钮没用」。
               现与主歌词行（20-lyrics-render:383/390 读同一组键）保持同判定。
               两类内容都被关掉时整个区域淡出，不留空占位。
               ★ 2026-11-28：快速切到拆句后半段时取消上一次延迟定时器，且若译文与罗马音未变则直接保持常显零闪烁。 */
            const ly = (globalThis.appSettings && globalThis.appSettings.lyrics) || {};
            const nextTrans = (!!ly.showTranslation && !!(line.translation && line.translation.trim() !== '//')) ? line.translation : '';
            const nextRoma = (!!ly.showRomaji && !!(line.romaji && line.romaji.trim())) ? line.romaji : '';
            if (flyinTrans && flyinRoma && flyinTrans.textContent === nextTrans && flyinRoma.textContent === nextRoma && (nextTrans || nextRoma)) {
                flyinArea.style.opacity = '1';
                return;
            }
            if (_flyinTransTimer) {
                clearTimeout(_flyinTransTimer);
                _flyinTransTimer = 0;
            }
            flyinArea.style.opacity = '0';
            _flyinTransTimer = setTimeout(() => {
                _flyinTransTimer = 0;
                const lyNow = (globalThis.appSettings && globalThis.appSettings.lyrics) || {};
                const hasTrans = !!lyNow.showTranslation && !!(line.translation && line.translation.trim() !== '//');
                const hasRoma = !!lyNow.showRomaji && !!(line.romaji && line.romaji.trim());
                if (flyinTrans) flyinTrans.textContent = hasTrans ? line.translation : '';
                if (flyinRoma) flyinRoma.textContent = hasRoma ? line.romaji : '';
                flyinArea.style.opacity = (hasTrans || hasRoma) ? '1' : '0';
            }, 220);
        }

/* ========== 飞入模式：动态缩放字体以适配可用高度 ========== */
let _flyinResizeTimer = 0;
let _flyinContainerRef = null;
let _flyinAreaRef = null;
let _flyinViewW = 0;
let _flyinViewH = 0;
let _flyinAreaH = 0;
let _flyinSizeObs = null;
const _flyinFitCache = new Map();

function _ensureFlyinSizeObserver(container, flyinArea) {
    if (container && container !== _flyinContainerRef) {
        _flyinContainerRef = container;
        _flyinViewW = container.clientWidth || 0;
        _flyinViewH = container.clientHeight || 0;
    }
    if (flyinArea && flyinArea !== _flyinAreaRef) {
        _flyinAreaRef = flyinArea;
        _flyinAreaH = flyinArea.offsetHeight || 48;
    }
    if (!_flyinSizeObs && typeof ResizeObserver === 'function') {
        try {
            _flyinSizeObs = new ResizeObserver((entries) => {
                for (let i = 0; i < entries.length; i++) {
                    const ent = entries[i];
                    if (ent.target === _flyinContainerRef) {
                        const w = Math.round(ent.contentRect?.width || _flyinContainerRef.clientWidth || 0);
                        const h = Math.round(ent.contentRect?.height || _flyinContainerRef.clientHeight || 0);
                        if (w > 0 && h > 0 && (w !== _flyinViewW || h !== _flyinViewH)) {
                            _flyinViewW = w;
                            _flyinViewH = h;
                            _flyinFitCache.clear();
                        }
                    } else if (ent.target === _flyinAreaRef) {
                        const ah = Math.round(ent.contentRect?.height || _flyinAreaRef.offsetHeight || 48);
                        if (ah > 0 && ah !== _flyinAreaH) {
                            _flyinAreaH = ah;
                            _flyinFitCache.clear();
                        }
                    }
                }
            });
            if (_flyinContainerRef) _flyinSizeObs.observe(_flyinContainerRef);
            if (_flyinAreaRef) _flyinSizeObs.observe(_flyinAreaRef);
        } catch { /* ResizeObserver 不可用时回退直读 */ }
    }
}

function flyinAutoScaleFont(targetLineEl = null) {
            const container = (_flyinContainerRef && _flyinContainerRef.isConnected)
                ? _flyinContainerRef
                : (typeof document !== 'undefined' ? document.querySelector('.lyrics-container') : null);
            if (!container) return;
            const flyinArea = (_flyinAreaRef && _flyinAreaRef.isConnected)
                ? _flyinAreaRef
                : (typeof document !== 'undefined' ? document.getElementById('flyinTranslationArea') : null);
            _ensureFlyinSizeObserver(container, flyinArea);
            /* ★ 2026-11-19：优先定位当前 activeLineIndex 对应行，绝不盲目用 querySelector('.view-flyin .line.active')
               命中残留的旧 .line.active，彻底根治后台切回后飞入模式后续行全部不缩放/变小的 bug。 */
            const activeLine = targetLineEl
                || (typeof activeLineIndex === 'number' && activeLineIndex >= 0 && Array.isArray(lineElements) && lineElements[activeLineIndex])
                || (typeof document !== 'undefined' ? document.querySelector('.view-flyin .line.active') : null);
            if (!activeLine) return;
            const lrcEl = activeLine.querySelector('.lrc-original');
            if (!lrcEl) return;

            /* 后台最小化/极小视口保护：容器尺寸未恢复时绝不把字号锁死成 32px */
            const viewW = _flyinViewW || container.clientWidth;
            const viewH = _flyinViewH || container.clientHeight;
            if (!viewW || !viewH || viewW < 80 || viewH < 80) return;

            /* 若目标行尚处于虚拟滚动占位态（例如切后台跳行后刚恢复），先解除占位再测量自然宽高 */
            if (activeLine.dataset.virtual === 'true' || activeLine.classList.contains('line-placeholder')) {
                activeLine.dataset.virtual = 'false';
                activeLine.classList.remove('line-placeholder');
                lrcEl.style.display = '';
            }

            /* ★ 2026 心象（Cadenza）诗意错落构图：先按语意/停顿拆成 1~3 段错落短句并注入舞台倾角，再测量缩放到中央安全框 */
            const lineIdx = parseInt(activeLine.dataset.index, 10);
            const resolvedIdx = Number.isFinite(lineIdx) ? lineIdx : (typeof activeLineIndex === 'number' ? activeLineIndex : 0);
            const composed = composeFlyinLineDOM(activeLine, resolvedIdx);
            const rowCount = composed ? composed.rowCount : 1;

            /* 计算可用高度：.lyrics-container 已避开顶部导航与底部控制区，仅保留译文与安全呼吸距（3~4 行释放充裕高度） */
            const topReserved = Math.max(48, Math.round(viewH * 0.08));
            const areaH = flyinArea ? (_flyinAreaH || flyinArea.offsetHeight || 48) : 48;
            const bottomReserved = Math.max(128, areaH + 96);
            const hRatio = rowCount >= 4 ? 0.64 : (rowCount === 3 ? 0.60 : 0.50);
            const maxH = Math.max(120, Math.min(Math.round(viewH * hRatio), viewH - topReserved - bottomReserved));
            if (maxH < 60) return;

            /* ★ 飞白 · 心象级字号基准：1/2/3/4 行梯度留白，保证短诗行同样具备雕塑感体量 */
            let userScale = 1.0;
            const flyinMs = (globalThis.appSettings && globalThis.appSettings.modeSettings && globalThis.appSettings.modeSettings.flyin);
            if (flyinMs && flyinMs.fontSize !== undefined) {
                userScale = parseFloat(flyinMs.fontSize) || 1.0;
            } else if (globalThis.appSettings && globalThis.appSettings.lyrics && globalThis.appSettings.lyrics.fontSize !== undefined) {
                userScale = parseFloat(globalThis.appSettings.lyrics.fontSize) || 1.0;
            }
            if (userScale > 3) userScale = userScale / 24; // 兼容旧像素值

            const txtContent = (lrcEl.textContent || '').trim();
            const rawLen = txtContent.length;
            const fontKey = (flyinMs && flyinMs.fontFamily) || (globalThis.appSettings && globalThis.appSettings.interface && globalThis.appSettings.interface.fontFamily) || '';
            const cacheKey = `${resolvedIdx}|${rawLen}|${viewW}x${viewH}|${maxH}|${userScale}|${rowCount}|${fontKey}|${txtContent.slice(0, 12)}`;
            const cachedSize = _flyinFitCache.get(cacheKey);
            if (cachedSize) {
                lrcEl.style.fontSize = cachedSize + 'px';
                lrcEl.style.maxHeight = maxH + 'px';
                lrcEl.style.overflow = 'visible';
                return;
            }

            const lenDamp = rawLen > 42 ? Math.max(0.56, Math.sqrt(42 / rawLen)) : 1.0;
            const rowDamp = rowCount >= 4 ? 0.78 : (rowCount === 3 ? 0.90 : (rowCount === 2 ? 0.96 : 1.05));
            const heroBase = Math.max(52, Math.min(94, viewW * 0.066));
            let curSize = Math.max(22, Math.round(heroBase * userScale * lenDamp * rowDamp));

            /* 多轮收敛测量：按最宽 .flyin-row 的真实内容宽度收敛（避免块级 scrollWidth 误压短诗行字号） */
            const maxW = viewW * 0.84;
            const flyinRows = Array.from(lrcEl.querySelectorAll('.flyin-row'));
            lrcEl.style.maxHeight = 'none';
            lrcEl.style.overflow = 'visible';
            for (let pass = 0; pass < 3; pass++) {
                lrcEl.style.fontSize = curSize + 'px';
                const naturalHeight = lrcEl.scrollHeight;
                const naturalWidth = flyinRows.length > 0
                    ? Math.max(...flyinRows.map((r) => r.scrollWidth)) + 64
                    : lrcEl.scrollWidth;
                if (naturalHeight <= maxH && naturalWidth <= maxW) break;
                const shrinkH = naturalHeight > maxH ? Math.sqrt(maxH / naturalHeight) * 0.93 : 1;
                const shrinkW = naturalWidth > maxW ? (maxW / naturalWidth) * 0.93 : 1;
                const nextSize = Math.max(22, Math.floor(curSize * Math.min(shrinkH, shrinkW)));
                if (nextSize >= curSize) break;
                curSize = nextSize;
            }
            if (_flyinFitCache.size >= 320) _flyinFitCache.clear();
            _flyinFitCache.set(cacheKey, curSize);
            lrcEl.style.fontSize = curSize + 'px';
            lrcEl.style.maxHeight = maxH + 'px';
            lrcEl.style.overflow = 'visible';
        }

if (typeof window !== 'undefined') {
    window.addEventListener('resize', () => {
        const pc = document.querySelector('.player-container');
        if (!pc || !pc.classList.contains('view-flyin')) return;
        if (_flyinResizeTimer) clearTimeout(_flyinResizeTimer);
        _flyinResizeTimer = setTimeout(() => {
            _flyinResizeTimer = 0;
            flyinAutoScaleFont();
        }, 80);
    }, { passive: true });
}

/* 将词云超长句中连续的纯拉丁字符/单词节点非破坏性包裹在 .wc-nowrap-word 内，
   防止逐字时间轴在 flex-wrap 下把英文单词拦腰折断（如 toge / ther），同时完整保留 .word 引用 */
function wrapLatinTokensForNoBreak(lineEl) {
    if (!lineEl || lineEl.dataset.wcLatinGrouped === '1') return;
    const wc = lineEl.querySelector('.words-container');
    if (!wc) return;
    const kids = Array.from(wc.children);
    if (kids.length === 0) return;
    const frag = document.createDocumentFragment();
    let run = [];
    const flushRun = () => {
        if (run.length === 0) return;
        if (run.length === 1) {
            frag.appendChild(run[0]);
        } else {
            const g = document.createElement('span');
            g.className = 'wc-nowrap-word';
            for (const node of run) g.appendChild(node);
            frag.appendChild(g);
        }
        run = [];
    };
    for (const el of kids) {
        const raw = String(el.textContent || '');
        const isSpace = el.classList.contains('word-space') || /^\s+$/.test(raw);
        const isLatinCore = !isSpace && /^[A-Za-z0-9'’.,!?;:-]+$/.test(raw.trim());
        const hasLeadingWs = /^\s/.test(raw);
        const hasTrailingWs = /\s$/.test(raw);
        if (isSpace) {
            flushRun();
            frag.appendChild(el);
        } else if (isLatinCore) {
            if (hasLeadingWs) flushRun();
            run.push(el);
            if (hasTrailingWs) flushRun();
        } else {
            flushRun();
            frag.appendChild(el);
        }
    }
    flushRun();
    wc.replaceChildren(frag);
    lineEl.dataset.wcLatinGrouped = '1';
}

/* 词云按字块宽度密排，使用实测行宽和行高。 */
function layoutWordCloud() {
            const pc = typeof document !== 'undefined' ? document.querySelector('.player-container') : null;
            if (!pc || !pc.classList.contains('view-wordcloud')) return;
            const scrollEl = typeof document !== 'undefined' ? document.getElementById('lyricsScroll') : null;
            const container = typeof document !== 'undefined' ? document.querySelector('.lyrics-container') : null;
            if (!scrollEl || !container || lineElements.length === 0) return;

            const viewW = container.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280);
            const viewH = container.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720);
            if (viewW < 40 || viewH < 40) return;

            /* 画布尺寸：按曲目行数弹性展开，足够容纳全部歌词而不过度空旷 */
            const lineCount = lineElements.length;
            const canvasSpan = Math.max(2400, Math.min(4600, Math.round(Math.sqrt(lineCount) * 460 + Math.max(viewW, viewH) * 1.8)));
            wordcloudCanvasW = Math.max(viewW * 3.2, canvasSpan);
            wordcloudCanvasH = Math.max(viewH * 3.2, canvasSpan);
            scrollEl.style.width = wordcloudCanvasW + 'px';
            scrollEl.style.height = wordcloudCanvasH + 'px';

            /* 焦距层：#wcZoom 包裹全部歌词行 */
            let zoomLayer = scrollEl.querySelector(':scope > #wcZoom');
            if (!zoomLayer) {
                zoomLayer = document.createElement('div');
                zoomLayer.id = 'wcZoom';
                zoomLayer.style.position = 'absolute';
                zoomLayer.style.left = '0';
                zoomLayer.style.top = '0';
                zoomLayer.style.transformOrigin = '0 0';
                zoomLayer.style.zoom = '1';
                while (scrollEl.firstChild) zoomLayer.appendChild(scrollEl.firstChild);
                scrollEl.appendChild(zoomLayer);
            }
            zoomLayer.style.width = wordcloudCanvasW + 'px';
            zoomLayer.style.height = wordcloudCanvasH + 'px';
            zoomLayer.style.zoom = '';
            zoomLayer.style.willChange = 'transform';
            zoomLayer.style.transform = '';


            const narrow = viewW < 720;
            /* 从用户设置读取词云字号范围（rem）与留白密度滑块（修复 wcDensity 此前被硬编码 34 忽略的问题） */
            const wcSet = (appSettings.modeSettings && appSettings.modeSettings.wordcloud) || {};
            const rawPad = parseFloat(wcSet.wcDensity);
            const padding = Number.isFinite(rawPad) ? Math.max(12, Math.min(42, Math.round(rawPad * 0.95))) : 18;
            const wcFmin = parseFloat(wcSet.wcFontMin);
            const wcFmax = parseFloat(wcSet.wcFontMax);
            const rawMin = isNaN(wcFmin) ? 1.55 : Math.max(1.0, wcFmin);
            const rawMax = isNaN(wcFmax) ? 3.35 : Math.max(rawMin + 0.35, Math.min(4.8, wcFmax));
            const spanRem = rawMax - rawMin;

            for (let i = 0; i < lineCount; i++) {
                const lineEl = lineElements[i];
                lineEl.dataset.virtual = 'false';
                lineEl.classList.remove('line-placeholder');
                const origEl = lineEl.querySelector('.lrc-original');
                if (origEl) origEl.style.display = '';
                const transEl = lineEl.querySelector('.lrc-translation');
                if (transEl) transEl.style.display = '';
                const romaEl = lineEl.querySelector('.lrc-romaji');
                if (romaEl) romaEl.style.display = '';

                const source = lyrics[i];
                const txt = String(source?.original || source?.text || source?.words?.map(w => w.text).join('') || origEl?.textContent || '').trim();
                const isHero = isCloudHeadline(i, lineCount, txt);
                const fontSize = isHero ? rawMax : rawMin + spanRem * .33;
                const measure = isHero ? 32 : 16;
                lineEl.style.fontSize = fontSize + 'rem';
                lineEl.style.setProperty('--wc-measure', measure + 'rem');
                lineEl.dataset.wcFontSize = fontSize.toFixed(2);
                lineEl.dataset.wcTier = isHero ? 'hero' : 'mid';
                if (/[a-z]/i.test(txt)) wrapLatinTokensForNoBreak(lineEl);
                const distance = activeLineIndex < 0 ? Infinity : Math.abs(i - activeLineIndex);
                lineEl.dataset.wcDepth = distance <= 1 ? String(distance) : distance < 4 ? '2' : '3';
                lineEl.style.left = '0px';
                lineEl.style.top = '0px';
            }

            /* 阶段 2：仅单次同步读取全部行包围盒（120 行）；逐词偏移改为切到该行时按需惰性测量
               （从切入词云时同步遍历 2280 词 offsetLeft/offsetParent 压降至仅测当前 19 词，切换提速 4×+） */
            const dims = new Array(lineCount);
            for (let i = 0; i < lineCount; i++) {
                const lineEl = lineElements[i];

                const width = lineEl.offsetWidth, height = lineEl.offsetHeight;
                dims[i] = { w: width, h: height, key: lyrics[i]?.original || lyrics[i]?.text, hero: lineEl.dataset.wcTier === 'hero' };
                lineEl._wcWordsMeasured = false;
            }

            const unit = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
            const cloud = arrangeWordCloud(dims, padding, unit, narrow);
            wordcloudCanvasW = Math.max(wordcloudCanvasW, cloud.width + viewW);
            wordcloudCanvasH = Math.max(wordcloudCanvasH, cloud.height + viewH);
            scrollEl.style.width = zoomLayer.style.width = wordcloudCanvasW + 'px';
            scrollEl.style.height = zoomLayer.style.height = wordcloudCanvasH + 'px';
            cloud.points.forEach((point, i) => {
                const { w: width, h: height } = dims[i];
                const { scale } = point;
                const w = width * scale, h = height * scale;
                const cx = (wordcloudCanvasW - cloud.width) / 2 + point.cx;
                const cy = wordcloudCanvasH / 2 + point.cy;
                const el = lineElements[i];
                el.style.scale = String(scale);
                el.style.left = (cx - width / 2).toFixed(1) + 'px';
                el.style.top = (cy - height / 2).toFixed(1) + 'px';
                el.style.visibility = '';
                el._wcBox = { x: cx - w / 2, y: cy - h / 2, w, h, cx, cy, scale,
                    glyphHeight: parseFloat(el.dataset.wcFontSize) * unit * scale,
                    fieldW: cloud.width, fieldH: cloud.height };
            });
            // A downloaded font or late plain-text emotion span can change
            // wrapping. Observe layout dimensions only, never camera transforms.
            zoomLayer._wcSizes?.disconnect();
            if (typeof ResizeObserver !== 'undefined') {
                const observer = new ResizeObserver(entries => {
                    if (!zoomLayer.isConnected || zoomLayer._wcSizes !== observer ||
                        !pc.classList.contains('view-wordcloud')) return;
                    const changed = entries.some(({target, contentRect: r}) => {
                        const box = target._wcBox;
                        return box && r.width > 0 && r.height > 0 &&
                            (Math.abs(r.width - box.w / box.scale) > 1 ||
                             Math.abs(r.height - box.h / box.scale) > 1);
                    });
                    if (changed) requestAnimationFrame(() => {
                        if (zoomLayer.isConnected && zoomLayer._wcSizes === observer) layoutWordCloud();
                    });
                });
                zoomLayer._wcSizes = observer;
                for (const line of lineElements) observer.observe(line);
            }
            wordcloudLayoutDone = true;
            wordcloudLayoutVer++;
            wordcloudCamCache = null;

            /* 镜头初始定位：将画布中心居中于视口 */
            wordcloudCurrentX = viewW / 2 - wordcloudCanvasW / 2;
            wordcloudCurrentY = viewH / 2 - wordcloudCanvasH / 2;
            wordcloudCurrentScale = 1;
            wcLastTransform = '';
            __wcSetCam(wordcloudCurrentX, wordcloudCurrentY, 1, false);

            if (activeLineIndex >= 0 && lineElements[activeLineIndex]) {
                if (typeof Aria !== 'undefined' && typeof Aria.__wcSnapCamera === 'function') {
                    Aria.__wcSnapCamera();
                } else {
                    updateWordcloudCamera();
                }
            }
        }

export { flyinAutoScaleFont, getDuration, layoutWordCloud, updateFlyinTranslation };
