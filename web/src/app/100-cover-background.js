/* ============================================================
 * 100-cover-background.js — 由 src/app.js 拆分自动生成（split_app.js）
 * 来源区间: 原第 2626-3061 行 | 单元数: 12
 * 参照源 web/src/app.js 已删除（拆分完成，勿按旧行号定位）；仅改分片
 * ============================================================ */
import { playerConfig } from '../config/defaults.js';
import { getBlurBgLayers, getCoverLayers } from '../infrastructure/dom.js';
import { extractCoverPalette, deriveSubtleLyricTint } from '../utils/colorUtils.js';
import { audio, updateLineBlur } from './20-lyrics-render.js';
import { songCover, songCover2 } from './30-dom-refs.js';
import { playerContainer } from './40-playback-state.js';
import { updateLyricsHighlight } from './57-wordcloud-camera.js';
import { updatePlaybackPosition } from './65-playback-position.js';
import { logError, logCatch } from '../services/log.js';

/* 获取当前活动封面层 */
function getActiveCover() {
            const layers = getCoverLayers();
            return layers[activeCoverIndex] || layers[0];
        }

/* 获取当前非活动封面层 */
function getInactiveCover() {
            const layers = getCoverLayers();
            return layers[1 - activeCoverIndex] || layers[0];
        }

/* URL 规整：剥离误包裹的反引号/引号与首尾空白 + 封面尺寸收敛：
   - QQ 封面 800x800 → 500x500；
   - 网易云 music.126.net 裸链默认下发 3000×3000 原图（单张 RGBA 解码 36MB，挂封面+底栏+模糊背景会直接暴吃上百 MB），
     统一压至 ?param=500y500（0.95MB，清晰度远超 220px 封面区 @2x DPR）。 */
function sanitizeImageUrl(u) {
            if (typeof u !== 'string') return u;
            let clean = u.trim()
                .replace(/^[`'"\s]+/, '').replace(/[`'"\s]+$/, '')
                .replace(/(photo_new\/T002R)800x800(M000)/, '$1500x500$2');
            if (/^https?:\/\/p\d+\.music\.126\.net\/[^?]+\.(?:jpg|jpeg|png|webp)$/i.test(clean)) {
                clean += '?param=500y500';
            }
            return clean;
        }

function markCoverAreaEmpty() {
            if (typeof document === 'undefined') return;
            const layers = getCoverLayers();
            layers.forEach((l) => {
                l.style.opacity = '0';
                l.classList.remove('active');
            });
            const ca = document.querySelector('.cover-area');
            if (ca) {
                ca.classList.remove('has-cover');
                ca.classList.add('is-empty');
            }
            document.documentElement?.classList?.remove('aria-bright-backdrop');
        }

        function syncCoverAreaHealth() {
            if (typeof document === 'undefined') return;
            const ca = document.querySelector('.cover-area');
            if (!ca) return;
            const layers = getCoverLayers();
            const hasLoaded = layers.some((im) => {
                const s = im.getAttribute('src');
                return Boolean(s) && im.complete && im.naturalWidth > 0 && im.style.opacity !== '0';
            });
            ca.classList.toggle('has-cover', hasLoaded);
            ca.classList.toggle('is-empty', !hasLoaded);
            if (!hasLoaded) {
                layers.forEach((im) => {
                    if (im.complete && im.naturalWidth === 0) im.style.opacity = '0';
                });
            }
        }

        function initCoverAreaFallbackSync() {
            if (typeof document === 'undefined') return;
            getCoverLayers().forEach((im) => {
                if (im._ariaFallbackBound) return;
                im._ariaFallbackBound = true;
                im.addEventListener('load', () => {
                    if (im.naturalWidth > 0 && im.style.opacity !== '0') {
                        const ca = document.querySelector('.cover-area');
                        if (ca) {
                            ca.classList.add('has-cover');
                            ca.classList.remove('is-empty');
                        }
                    } else {
                        syncCoverAreaHealth();
                    }
                });
                im.addEventListener('error', () => {
                    im.style.opacity = '0';
                    syncCoverAreaHealth();
                });
            });
            syncCoverAreaHealth();
        }

        function setCoverImage(url) {
            const coverToUse = sanitizeImageUrl(url || playerConfig.coverUrl);
            const layers = getCoverLayers();
            if (layers.length === 0) return;

            if (!url) {
                /* 隐藏所有封面层并切入空封面视觉兜底（Issue #1） */
                layers.forEach(l => {
                    l.style.opacity = '0';
                    if (l === songCover) l.removeAttribute('src');
                    if (l === songCover2) l.removeAttribute('src');
                });
                const ca = typeof document !== 'undefined' ? document.querySelector('.cover-area') : null;
                if (ca) { ca.classList.remove('has-cover'); ca.classList.add('is-empty'); }
                if (typeof document !== 'undefined') document.documentElement.classList.remove('aria-bright-backdrop');
                return;
            }

            const activeCover = getActiveCover();
            const inactiveCover = getInactiveCover();

            /* 同一张图且已可见，无需切换 */
            if ((activeCover.src === coverToUse || activeCover.getAttribute('src') === coverToUse) &&
                activeCover.style.opacity === '1') {
                return;
            }

            /* 代际计数器递增——本次调用的所有回调都携带此代际 */
            coverGen++;
            const myGen = coverGen;
            let applied = false;

            /* ★ 幂等的交叉淡入函数 */
            const tryCrossfade = () => {
                if (applied || myGen !== coverGen) return;
                applied = true;

                inactiveCover.style.opacity = '1';
                activeCover.style.opacity = '0';
                activeCoverIndex = 1 - activeCoverIndex;
                const ca = typeof document !== 'undefined' ? document.querySelector('.cover-area') : null;
                if (ca) { ca.classList.add('has-cover'); ca.classList.remove('is-empty'); }

                try {
                    extractDominantColor(inactiveCover);
                } catch (e) { logCatch('coverBackground', e); }

                /* ★ 同步更新底部控件栏封面（带淡入效果） */
                const bottomCover = typeof document !== 'undefined' ? document.getElementById('bottomSongCover') : null;
                if (bottomCover && inactiveCover.src) {
                    bottomCover.style.opacity = '0';
                    setTimeout(() => {
                        if (myGen !== coverGen) return;
                        bottomCover.src = inactiveCover.src;
                        bottomCover.style.opacity = '1';
                    }, 150);
                }
            };

            /* 优先尝试 CORS 模式以支持提取调色板，失败则平滑降级 */
            inactiveCover.crossOrigin = 'anonymous';
            inactiveCover.src = coverToUse;

            const corsProbe = new Image();
            corsProbe.crossOrigin = 'anonymous';
            corsProbe.onload = () => {
                if (myGen !== coverGen) return;
                tryCrossfade();
            };
            corsProbe.onerror = () => {
                if (myGen !== coverGen) return;
                /* CORS 失败：降级为普通跨域图片 */
                inactiveCover.removeAttribute('crossOrigin');
                inactiveCover.src = coverToUse;
                const plainProbe = new Image();
                plainProbe.onload = () => {
                    if (myGen !== coverGen) return;
                    tryCrossfade();
                };
                plainProbe.onerror = () => {
                    if (myGen !== coverGen) return;
                    applied = true;
                    markCoverAreaEmpty();
                };
                plainProbe.src = coverToUse;
            };
            corsProbe.src = coverToUse;

            /* 若图片已在缓存中，立即淡入 */
            if (corsProbe.complete && corsProbe.naturalWidth > 0) {
                tryCrossfade();
            }

            /* 超时保护：2.5 秒兜底淡入，绝不卡在旧封面 */
            setTimeout(() => {
                if (applied || myGen !== coverGen) return;
                tryCrossfade();
            }, 2500);
        }

function extractDominantColor(imgElement) {
            /* 跨域图片未设置 crossOrigin 时 canvas 会被 tainted，跳过提取 */
            if (!imgElement.crossOrigin) {
                applyColorOverlay(100, 100, 100, 0.3);
                return;
            }
            try {
                const canvas = document.createElement('canvas');
                /* willReadFrequently: true 强制走 CPU 快速内存路径，避免 GPU→CPU 同步读回阻塞 300~1400ms */
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                canvas.width = 32;
                canvas.height = 32;
                ctx.drawImage(imgElement, 0, 0, 32, 32);
                const imageData = ctx.getImageData(0, 0, 32, 32);
                const pixels = imageData.data;
                let r = 0, g = 0, b = 0, count = 0;
                for (let i = 0; i < pixels.length; i += 16) {
                    r += pixels[i];
                    g += pixels[i + 1];
                    b += pixels[i + 2];
                    count++;
                }
                r = Math.round(r / count);
                g = Math.round(g / count);
                b = Math.round(b / count);
                applyColorOverlay(r, g, b);
                applyColorToLyrics(r, g, b);
                window.dominantColor = { r, g, b };
                /* 亮背景检测：高亮度专辑主色（如黄绿/白浅调）为右上角胶囊增强对比底衬 */
                if (typeof document !== 'undefined') {
                    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
                    document.documentElement.classList.toggle('aria-bright-backdrop', luma >= 145);
                }
                /* ★ 标题栏颜色跟随（240 事件驱动钩子，替代原 700ms 轮询） */
                if (typeof globalThis.__updateBrandColor === 'function') globalThis.__updateBrandColor();
                const palette = typeof extractCoverPalette === 'function' ? extractCoverPalette(imgElement) : { primary: '#3a86ff', secondary: '#ff006e', accent: '#ffbe0b' };
                window.coverPalette = palette;
                if (pvEngineInstance && pvEngineInstance.background) {
                    pvEngineInstance.background.updateTheme(palette.primary, palette.secondary, palette.accent);
                }
                /* ★ 2026-09-29：PV 引擎已替换为 folia sonnet——accent 跟随新封面并重建场景 */
                if (typeof window !== 'undefined' && (window.__sonnetEngineReady || window.__sonnetProbe)) {
                    import('../core/visualizers/sonnet/sonnetMode.js').then(m => {
                        m.applySonnetCoverPalette(palette);
                    }).catch(e => logCatch('coverBackground', e));
                }
                /* ★ 上游参考项目 第一步：封面取色 → 全局 CSS 变量，供 PV 流体背景/隧道背景等消费
                   （--cover-primary/secondary/accent），实现「背景 = 封面色板拉渐变」 */
                try {
                    const root = document.documentElement;
                    const toCss = (c) => (c && typeof c === 'object' && c.r !== undefined)
                        ? `rgb(${c.r}, ${c.g}, ${c.b})` : (c || '');
                    root.style.setProperty('--cover-primary', toCss(palette.primary));
                    root.style.setProperty('--cover-secondary', toCss(palette.secondary));
                    root.style.setProperty('--cover-accent', toCss(palette.accent));
                    /* 若当前歌曲尚未返回 AI 专属微染色，则先由封面色派生极淡歌词主体微染色，保持开播即和谐 */
                    const aiTheme = typeof globalThis !== 'undefined' ? globalThis.currentAiTheme : null;
                    const tintAnchor = (aiTheme && (aiTheme.lyric_tint || aiTheme.lyricTint || aiTheme.primary_color))
                        || toCss(palette.accent)
                        || toCss(palette.primary);
                    if (tintAnchor) {
                        root.style.setProperty('--aria-lyric-tint-dark', deriveSubtleLyricTint(tintAnchor, false));
                        root.style.setProperty('--aria-lyric-tint-light', deriveSubtleLyricTint(tintAnchor, true));
                    }
                } catch { /* 静默 */ }
            } catch (error) {
                logError('coverBackground', '提取颜色失败:', error);
                applyColorOverlay(100, 100, 100, 0.3);
            }
        }

/* 初始即暂停背景摇摆，播放时再启动 */
getBlurBgLayers().forEach(l => l.classList.add('paused'));

/* ========== 离线预烘焙模糊背景（无显卡虚拟机/低性能模式终极减负） ==========
 * 根因：CSS filter: blur(...) 在 CPU 软件渲染器下对 150% 面积的层每帧执行高斯卷积，
 * 并配合 bgSway 旋转，导致虚拟机/无显卡环境 CPU 100% 占满、剧烈卡顿。
 * 优化：在微型离屏 Canvas（128x128）上将原图做一次性极轻量下采样 + 模糊 + 压暗，
 * 导出 DataURL 作为背景图，并彻底消除 CSS 实时 filter（设为 none）。
 * 全屏 cover 时浏览器利用双线性抗锯齿自动呈现出柔和均匀的虚化背景，
 * 视觉效果与 60px 高斯模糊几乎无异，但后续旋转/平移每帧滤镜计算量直接归零！ */
const prebakedBlurCache = new Map();
const MAX_PREBAKE_CACHE = 48;

function shouldUsePrebakedBlur() {
    if (typeof document === 'undefined') return false;
    const body = document.body;
    if (!body) return false;
    return body.classList.contains('perf-medium') ||
           body.classList.contains('perf-low') ||
           body.classList.contains('perf-minimal') ||
           document.documentElement.classList.contains('is-software-renderer') ||
           Boolean(window.__isSoftwareRenderer);
}

function isLightBackdropMode() {
    if (typeof document === 'undefined') return false;
    return document.documentElement.getAttribute('data-aria-mod-mode') === 'light'
        || Boolean(document.body && document.body.classList.contains('light-theme'));
}

function generatePrebakedBlurBackground(imageUrl, blurPx = 60, brightness = 0.35, bakeSize = 160) {
    return new Promise((resolve) => {
        if (!imageUrl || typeof document === 'undefined') return resolve(imageUrl);
        const effBlur = shouldUsePrebakedBlur() ? Math.max(48, Number(blurPx) || 0) : (Number(blurPx) || 60);
        const BAKE_SIZE = Math.max(128, Math.min(256, Number(bakeSize) || 160));
        const lightMode = isLightBackdropMode();
        const rawBright = Number.isFinite(Number(brightness)) ? Number(brightness) : 0.35;
        /* 浅色模式以通透明亮亮度烘焙专辑底图（避免把 0.35 暗底再叠白雾变成灰墙与 8-bit 环带） */
        const effBrightness = lightMode
            ? Number(Math.max(0.98, Math.min(1.20, (rawBright + 0.58) * 1.06)).toFixed(2))
            : rawBright;
        const effSat = lightMode ? 1.50 : 1.28;
        const cacheKey = `${imageUrl}_${effBlur}_${effBrightness}_${BAKE_SIZE}_${lightMode ? 'L' : 'D'}`;
        if (prebakedBlurCache.has(cacheKey)) {
            const cachedUrl = prebakedBlurCache.get(cacheKey);
            /* LRU 刷新：常用歌曲常驻缓存，减少往返切歌重复烘焙 */
            prebakedBlurCache.delete(cacheKey);
            prebakedBlurCache.set(cacheKey, cachedUrl);
            return resolve(cachedUrl);
        }

        const isExternalHttp = /^https?:\/\//i.test(imageUrl)
            && (typeof location === 'undefined' || !imageUrl.startsWith(location.origin));
        const tryLoadAndBake = (srcUrl, allowProxyFallback) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
                try {
                    const canvas = document.createElement('canvas');
                    canvas.width = BAKE_SIZE;
                    canvas.height = BAKE_SIZE;
                    /* CPU 离屏烘焙：避免 GPU-backed canvas 在 toBlob/toDataURL 时触发整管线同步 flush 掉帧 */
                    const ctx = canvas.getContext('2d', { willReadFrequently: true });
                    if (!ctx) return resolve(imageUrl);

                    /* 1. 单趟柔和离屏高斯模糊 + 饱和度/亮度增益（直接从原图绘制到单画布，零 tmp 画布分配与二次全图卷积） */
                    const baseBleed = Math.round(BAKE_SIZE * 0.12);
                    ctx.imageSmoothingEnabled = true;
                    ctx.imageSmoothingQuality = 'high';
                    let filterApplied = false;
                    try {
                        if (typeof ctx.filter === 'string') {
                            const scaleRatio = BAKE_SIZE / 160;
                            const r = Math.max(7, Math.min(28, Math.round(effBlur * 0.20 * scaleRatio)));
                            const bleed = Math.max(baseBleed, Math.round(r * 1.25));
                            ctx.filter = `blur(${r}px) saturate(${effSat}) brightness(${effBrightness})`;
                            ctx.drawImage(img, -bleed, -bleed, BAKE_SIZE + bleed * 2, BAKE_SIZE + bleed * 2);
                            ctx.filter = 'none';
                            filterApplied = true;
                        }
                    } catch (_) { logCatch('coverBackground', _); }

                    /* 2. 若 ctx.filter 不可用，使用双重平滑下采样柔化 + 压暗 */
                    if (!filterApplied) {
                        ctx.drawImage(img, -baseBleed, -baseBleed, BAKE_SIZE + baseBleed * 2, BAKE_SIZE + baseBleed * 2);
                        const smallCanvas = document.createElement('canvas');
                        smallCanvas.width = 24;
                        smallCanvas.height = 24;
                        const sctx = smallCanvas.getContext('2d');
                        if (sctx) {
                            sctx.imageSmoothingEnabled = true;
                            sctx.drawImage(canvas, 0, 0, 24, 24);
                            ctx.clearRect(0, 0, BAKE_SIZE, BAKE_SIZE);
                            ctx.imageSmoothingEnabled = true;
                            ctx.drawImage(smallCanvas, 0, 0, BAKE_SIZE, BAKE_SIZE);
                        }
                        if (!lightMode) {
                            ctx.fillStyle = `rgba(0, 0, 0, ${Math.max(0, Math.min(1, 1 - effBrightness))})`;
                            ctx.fillRect(0, 0, BAKE_SIZE, BAKE_SIZE);
                        }
                    }

                    /* 4. 柔和暗角渐变：仅深色模式使用，浅色模式保持通透明亮不发灰 */
                    if (!lightMode) {
                        const vg = ctx.createRadialGradient(
                            BAKE_SIZE * 0.5, BAKE_SIZE * 0.45, BAKE_SIZE * 0.18,
                            BAKE_SIZE * 0.5, BAKE_SIZE * 0.5, BAKE_SIZE * 0.78
                        );
                        vg.addColorStop(0, 'rgba(0, 0, 0, 0)');
                        vg.addColorStop(1, 'rgba(4, 6, 12, 0.24)');
                        ctx.fillStyle = vg;
                        ctx.fillRect(0, 0, BAKE_SIZE, BAKE_SIZE);
                    }

                    /* 优先异步 canvas.toBlob(WebP) + ObjectURL（后台编码零阻塞主线程），不可用时退回 toDataURL */
                    const commitBakedUrl = (bakedUrl) => {
                        if (!bakedUrl) return resolve(imageUrl);
                        if (prebakedBlurCache.size >= MAX_PREBAKE_CACHE) {
                            const firstKey = prebakedBlurCache.keys().next().value;
                            const evicted = prebakedBlurCache.get(firstKey);
                            prebakedBlurCache.delete(firstKey);
                            if (typeof evicted === 'string' && evicted.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
                                try { URL.revokeObjectURL(evicted); } catch (_r) { /* ignore */ }
                            }
                        }
                        prebakedBlurCache.set(cacheKey, bakedUrl);
                        resolve(bakedUrl);
                    };

                    if (typeof canvas.toBlob === 'function' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
                        canvas.toBlob((blob) => {
                            if (blob && blob.size > 0) {
                                commitBakedUrl(URL.createObjectURL(blob));
                                return;
                            }
                            try {
                                commitBakedUrl(canvas.toDataURL('image/jpeg', 0.92));
                            } catch (_f) {
                                resolve(imageUrl);
                            }
                        }, 'image/webp', 0.90);
                    } else {
                        let dataUrl = '';
                        try {
                            const webp = canvas.toDataURL('image/webp', 0.92);
                            if (webp && webp.startsWith('data:image/webp')) dataUrl = webp;
                        } catch (_) { /* 静默回退 */ }
                        if (!dataUrl) dataUrl = canvas.toDataURL('image/jpeg', 0.94);
                        commitBakedUrl(dataUrl);
                    }
                } catch (_e) {
                    if (allowProxyFallback && isExternalHttp) {
                        tryLoadAndBake(`/proxy?url=${encodeURIComponent(imageUrl)}`, false);
                        return;
                    }
                    resolve(imageUrl);
                }
            };
            img.onerror = () => {
                if (allowProxyFallback && isExternalHttp) {
                    tryLoadAndBake(`/proxy?url=${encodeURIComponent(imageUrl)}`, false);
                    return;
                }
                resolve(imageUrl);
            };
            img.src = srcUrl;
        };
        tryLoadAndBake(imageUrl, true);
    });
}

function applyColorOverlay(r, g, b, opacity = 0.3) {
            const colorOverlay = typeof document !== 'undefined' ? document.getElementById('colorOverlay') : null;
            if (colorOverlay) {
                colorOverlay.style.backgroundColor = `rgba(${r}, ${g}, ${b}, ${opacity})`;
                colorOverlay.classList.add('visible');
            }
        }

function applyColorToLyrics(r, g, b) {
            if (!lyricsColorStyleEl) {
                lyricsColorStyleEl = document.createElement('style');
                lyricsColorStyleEl.id = 'lyrics-color-style';
                document.head.appendChild(lyricsColorStyleEl);
            }
/* 不使用 !important，让 applyHighlightColor 的 .line .word（更高优先级）可以覆盖 */
/* 不设置 .lrc-romaji 和 .lrc-translation 的颜色，让用户设置可以控制 */
lyricsColorStyleEl.textContent = `
.word { color: rgba(${r}, ${g}, ${b}, 0.25); }
`;
        }

/* 获取当前活动层 */
function getActiveBgLayer() {
            const layers = getBlurBgLayers();
            return layers[activeBgIndex] || layers[0];
        }

/* 获取当前非活动层 */
function getInactiveBgLayer() {
            const layers = getBlurBgLayers();
            return layers[1 - activeBgIndex] || layers[0];
        }

function setBlurBackground(imageUrl) {
            imageUrl = sanitizeImageUrl(imageUrl);
            const layers = getBlurBgLayers();
            if (layers.length === 0) return;

            /* 提取 backgroundImage 中的 URL（兼容浏览器序列化差异） */
            const extractUrl = (bgVal) => {
                if (!bgVal || bgVal === 'none') return '';
                const m = bgVal.match(/url\(["']?(.+?)["']?\)/);
                return m ? m[1] : bgVal;
            };

            /* 如果当前可见层已呈现完全一致的原图与烘焙参数（含 blob:/data: 预烘焙图），直接跳过重复淡入 */
            const activeLayer = getActiveBgLayer();
            const usePrebaked = shouldUsePrebakedBlur();
            const bgSettings = appSettings.background || {};
            const blurPx = bgSettings.blur != null ? bgSettings.blur : 60;
            const brightness = bgSettings.brightness != null ? bgSettings.brightness : 0.35;
            const bgSig = `${imageUrl}|${blurPx}|${brightness}|${usePrebaked ? 1 : 0}|${isLightBackdropMode() ? 'L' : 'D'}|${playerConfig.enableBlurBackground ? 1 : 0}`;
            if (activeLayer.classList.contains('visible') && (
                activeLayer.dataset.bgSig === bgSig
                || (!activeLayer.dataset.bgSig && extractUrl(activeLayer.style.backgroundImage) === imageUrl)
            )) {
                return;
            }

            const inactiveLayer = getInactiveBgLayer();

            /* 代际计数器递增——本次调用的所有回调都携带此代际 */
            bgGen++;
            const myGen = bgGen;

            const applyBgImage = (urlToSet, isBaked) => {
                if (myGen !== bgGen) return;
                inactiveLayer.classList.toggle('is-prebaked', !!isBaked);
                inactiveLayer.style.backgroundImage = `url("${urlToSet}")`;
                inactiveLayer.style.filter = (isBaked || !playerConfig.enableBlurBackground)
                    ? 'none'
                    : `blur(${blurPx}px) brightness(${brightness})`;

                if (!playerConfig.enableBlurBackground) {
                    inactiveLayer.style.backgroundSize = 'cover';
                    inactiveLayer.style.backgroundPosition = 'center';
                }
            };

            /* ★ 幂等的交叉淡入函数：可被 onload / onerror / setTimeout
               多次安全调用，同一代际只执行一次实际切换 */
            const tryCrossfade = () => {
                /* 1) 如果已被更新的调用取代，直接放弃 */
                if (myGen !== bgGen) return;
                /* 2) 如果目标层已经可见（本代际已执行过），跳过 */
                if (inactiveLayer.classList.contains('visible')) return;
                /* 3) 执行交叉淡入淡出 */
                inactiveLayer.classList.add('visible');
                activeLayer.classList.remove('visible');
                activeBgIndex = 1 - activeBgIndex;
            };

            const wantBake = (usePrebaked || blurPx >= 18) && playerConfig.enableBlurBackground;
            if (wantBake) {
                /* ★ 全档位预烘焙优化：blur >= 18px 时离屏一次性烘焙为 128×128（低配 96×96）
                   平滑 WebP 位图并设 filter: none，较 256×256 减少 4 倍切歌 CPU 模糊耗时且观感无差异；
                   若跨域图无法导出 dataURL 则自动回落到实时 CSS filter，绝不丢模糊效果。 */
                const bakeSize = usePrebaked ? 96 : 128;
                inactiveLayer.dataset.rawBgUrl = imageUrl;
                inactiveLayer.dataset.bgSig = bgSig;
                generatePrebakedBlurBackground(imageUrl, blurPx, brightness, bakeSize).then(bakedUrl => {
                    if (myGen !== bgGen) return;
                    /* 兼容 canvas.toBlob 生成的 blob: URL 与 toDataURL 生成的 data: URL，杜绝被误判为未烘焙而叠二次模糊与二次压暗 */
                    const actuallyBaked = typeof bakedUrl === 'string' && (bakedUrl.startsWith('data:') || bakedUrl.startsWith('blob:'));
                    applyBgImage(bakedUrl, actuallyBaked);
                    tryCrossfade();
                }).catch(() => {
                    if (myGen !== bgGen) return;
                    applyBgImage(imageUrl, false);
                    tryCrossfade();
                });
            } else {
                inactiveLayer.dataset.rawBgUrl = imageUrl;
                inactiveLayer.dataset.bgSig = bgSig;
                applyBgImage(imageUrl, false);
                /* 预加载图片，加载完成后淡入 */
                const img = new Image();
                img.onload = tryCrossfade;
                img.onerror = tryCrossfade;
                img.src = imageUrl;

                /* 超时保护：3 秒后如果图片已加载完成（含失败）但回调未触发，强制淡入 */
                setTimeout(() => {
                    if (myGen !== bgGen) return;
                    if (img.complete) {
                        tryCrossfade();
                    }
                }, 3000);
            }

            /* 非动态背景模式下应用遮罩 */
            if (!playerConfig.enableBlurBackground) {
                applyColorOverlay(0, 0, 0, 0.8);
            }
        }

/* ========== 歌词行点击跳转 ========== */
function initLyricsInteractions() {
            if (typeof document !== "undefined") document.addEventListener('click', function(e) {
                if (typeof window !== 'undefined' && window.Aria && window.Aria.__npActive && window.Aria.__npActive()) return; /* 接管只读：点击歌词行不跳转 */
                const line = e.target.closest('.line');
                if (line) {
                    const lineIndex = parseInt(line.dataset.index);
                    if (lineIndex >= 0 && lineIndex < lyrics.length) {
                        /* ★ 减去 lyricOffset：用户设置了歌词偏移后，点击跳转应跳到调整后的时间轴位置
                           例如偏移 +500ms（延迟），歌词 start=10000，音频应跳到 (10000-500)/1000=9.5s
                           这样 effectiveTime = currentTime + offset = 9500 + 500 = 10000 = start */
                        const targetTime = Math.max(0, (lyrics[lineIndex].start - lyricOffset) / 1000);
                        audio.currentTime = targetTime;
                        currentTime = lyrics[lineIndex].start - lyricOffset;  /* 补偿偏移，使点击行正确高亮 */
                        isUserScrolling = false;
                        if (scrollTimeout) { clearTimeout(scrollTimeout); }
                        const lc = document.querySelector('.lyrics-container');
                        if (lc && lc.classList.contains('user-scrolling')) {
                            lc.classList.add('is-scroll-ease');
                            lc.classList.remove('user-scrolling');
                            setTimeout(() => lc.classList.remove('is-scroll-ease'), 480);
                        }
                        /* ★ 点击跳转：走 AM 风格弹簧滚动到目标行（由 57 的常驻 rAF 驱动，
                           带过冲回弹；不再直接 transition 直写，避免与弹簧层打架导致"无动效"） */
                        const scrollEl = typeof document !== 'undefined' ? document.getElementById('lyricsScroll') : null;
                        const lineTargetEl = lineElements[lineIndex];
                        const lyricsContainerEl = typeof document !== 'undefined' ? document.querySelector('.lyrics-container') : null;
                        if (scrollEl && lineTargetEl && lyricsContainerEl) {
                            const svh = lyricsContainerEl.clientHeight;
                            const targetY = Math.max(0, lineTargetEl.offsetTop - svh / 2 + lineTargetEl.clientHeight / 2);
                            if (typeof Aria !== 'undefined' && typeof Aria.__lyricsScrollTo === 'function') {
                                Aria.__lyricsScrollTo(targetY, false, lineIndex);
                            } else {
                                scrollEl.style.transition = 'transform 0.35s cubic-bezier(0.22, 1, 0.36, 1)';
                                scrollEl.style.transform = `translateY(-${targetY}px)`;
                                currentScrollY = targetY;
                            }
                        }
                        updatePlaybackPosition();
                        line.style.backgroundColor = 'rgba(255, 255, 255, 0.2)';
                        setTimeout(() => { line.style.backgroundColor = ''; }, 200);
                    }
                }
            });

            /* 滚轮手动浏览歌词（只绑定一次） */
            const lyricsContainer = typeof document !== 'undefined' ? document.querySelector('.lyrics-container') : null;
            const scrollTimeoutDelay = 3500;
            let wcZoomTarget = null;
            let scrollEaseTimer = 0;
            const hoverEaseTimers = new WeakMap();
            const pulseScrollEase = () => {
                if (!lyricsContainer) return;
                lyricsContainer.classList.add('is-scroll-ease');
                if (scrollEaseTimer) clearTimeout(scrollEaseTimer);
                scrollEaseTimer = setTimeout(() => {
                    scrollEaseTimer = 0;
                    lyricsContainer.classList.remove('is-scroll-ease');
                }, 480);
            };
            /* 鼠标进出歌词行时挂短时过渡类，确保去模糊与恢复模糊都呈非线性缓动 */
            lyricsContainer?.addEventListener('pointerover', (ev) => {
                const line = ev.target && ev.target.closest ? ev.target.closest('.line') : null;
                if (!line || !lyricsContainer.contains(line)) return;
                const prevTimer = hoverEaseTimers.get(line);
                if (prevTimer) { clearTimeout(prevTimer); hoverEaseTimers.delete(line); }
                line.classList.add('is-hover-ease');
            });
            lyricsContainer?.addEventListener('pointerout', (ev) => {
                const line = ev.target && ev.target.closest ? ev.target.closest('.line') : null;
                if (!line || !lyricsContainer.contains(line)) return;
                if (ev.relatedTarget && line.contains(ev.relatedTarget)) return;
                const prevTimer = hoverEaseTimers.get(line);
                if (prevTimer) clearTimeout(prevTimer);
                hoverEaseTimers.set(line, setTimeout(() => {
                    hoverEaseTimers.delete(line);
                    line.classList.remove('is-hover-ease');
                }, 480));
            });
            /* 「回到当前句」悬浮胶囊：手动滚动浏览歌词时显现，一键立即平滑回正 */
            const exitManualLyricScroll = () => {
                if (scrollTimeout) { clearTimeout(scrollTimeout); scrollTimeout = null; }
                isUserScrolling = false;
                if (lyricsContainer?.classList.contains('user-scrolling')) {
                    pulseScrollEase();
                    lyricsContainer.classList.remove('user-scrolling');
                }
                for (let i = 0; i < lineElements.length; i++) {
                    updateLineBlur(i);
                }
                updateLyricsHighlight();
            };
            if (lyricsContainer && typeof document !== 'undefined' && !document.getElementById('ariaBackToLyricBtn')) {
                const backBtn = document.createElement('button');
                backBtn.type = 'button';
                backBtn.id = 'ariaBackToLyricBtn';
                backBtn.className = 'aria-back-to-lyric-btn';
                backBtn.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v4"/><path d="M12 18v4"/><path d="M2 12h4"/><path d="M18 12h4"/></svg><span>回到当前句</span>';
                backBtn.addEventListener('click', (ev) => {
                    ev.stopPropagation();
                    exitManualLyricScroll();
                });
                lyricsContainer.appendChild(backBtn);
            }
            lyricsContainer?.addEventListener('wheel', (e) => {
                e.preventDefault();

                /* ★ 词云模式：滚轮平滑变焦（以鼠标位置为中心，经临界阻尼弹簧丝滑过渡） */
                if (playerContainer.classList.contains('view-wordcloud')) {
                    const scrollEl = typeof document !== 'undefined' ? document.getElementById('lyricsScroll') : null;
                    if (!scrollEl || !wordcloudLayoutDone) return;
                    const rect = lyricsContainer.getBoundingClientRect();
                    const mouseX = e.clientX - rect.left;
                    const mouseY = e.clientY - rect.top;

                    /* 连滚累加到目标态（避免快速滚轮被当前插值位置吞掉步长） */
                    const baseX = (wcZoomTarget && wcZoomTimer) ? wcZoomTarget.x : wordcloudCurrentX;
                    const baseY = (wcZoomTarget && wcZoomTimer) ? wcZoomTarget.y : wordcloudCurrentY;
                    const baseS = (wcZoomTarget && wcZoomTimer) ? wcZoomTarget.s : wordcloudCurrentScale;

                    const canvasXBefore = (mouseX - baseX) / baseS;
                    const canvasYBefore = (mouseY - baseY) / baseS;

                    const zoomFactor = e.deltaY > 0 ? 0.90 : 1.11;
                    const nextS = Math.max(0.2, Math.min(5, baseS * zoomFactor));
                    const nextX = mouseX - canvasXBefore * nextS;
                    const nextY = mouseY - canvasYBefore * nextS;
                    wcZoomTarget = { x: nextX, y: nextY, s: nextS };

                    if (typeof Aria !== 'undefined' && typeof Aria.__wcSetManualTarget === 'function') {
                        Aria.__wcSetManualTarget(nextX, nextY, nextS, 16);
                    } else {
                        wordcloudCurrentScale = nextS;
                        wordcloudCurrentX = nextX;
                        wordcloudCurrentY = nextY;
                        __wcSetCam(wordcloudCurrentX, wordcloudCurrentY, wordcloudCurrentScale, false);
                    }

                    /* ★ 3s 无操作后恢复自动跟焦 */
                    if (wcZoomTimer) clearTimeout(wcZoomTimer);
                    wcZoomTimer = setTimeout(() => {
                        wcZoomTimer = null;
                        wcZoomTarget = null;
                    }, 3000);
                    wcTween = null;

                    return;  /* 词云模式下不走普通滚动逻辑 */
                }

                isUserScrolling = true;
                if (scrollTimeout) { clearTimeout(scrollTimeout); }
                /* ★ 用容器级 CSS 类替代逐行操作 className，大幅减少 DOM 操作 */
                if (!lyricsContainer.classList.contains('user-scrolling')) {
                    pulseScrollEase();
                    lyricsContainer.classList.add('user-scrolling');
                }
                const scrollEl = typeof document !== 'undefined' ? document.getElementById('lyricsScroll') : null;

                /* ★ AM 风格逐行牵动：真实 delta 直接进弹簧目标位（近 1:1 跟手），
                   由 57 常驻 rAF 平滑写入 transform——不再固定 ±30 步长 + transition
                   直写（那是"卡顿/瞬移"的根源）。瞬移根因还包含弹簧层与 transition
                   直写互相覆盖，现统一只走 Aria.__lyricsWheelApply。
                   ★ 虚拟渲染也移到 rAF 内（stepLyricsScroll），按弹簧「实际位置」
                   计算中心行，避免 wheel 里同步改 DOM 卡顿 + 上方行提前消失。 */
                const wheelDelta = (e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY);
                if (typeof Aria !== 'undefined' && typeof Aria.__lyricsWheelApply === 'function') {
                    Aria.__lyricsWheelApply(wheelDelta);
                } else if (scrollEl) {
                    const maxScroll = scrollEl.scrollHeight - lyricsContainer.clientHeight;
                    currentScrollY = Math.max(0, Math.min(currentScrollY + wheelDelta, maxScroll));
                }
                scrollTimeout = setTimeout(exitManualLyricScroll, scrollTimeoutDelay);
            });

            /* ★ 词云模式：长按拖动移动词云（按 rAF 合批防高回报率鼠标刷屏 + 松手轻惯性滑行），短点击切行 */
            const WC_DRAG_THRESHOLD = 6;  /* 超过此像素视为拖动 */

            const wcPointerDown = (clientX, clientY) => {
                if (!playerContainer.classList.contains('view-wordcloud') || !wordcloudLayoutDone) return;
                wcTween = null;
                wcZoomTarget = null;
                const now = performance.now();
                wcDragState = {
                    startX: clientX,
                    startY: clientY,
                    startXform: wordcloudCurrentX,
                    startYform: wordcloudCurrentY,
                    lastX: clientX,
                    lastY: clientY,
                    lastTs: now,
                    vx: 0,
                    vy: 0,
                    startTime: Date.now(),
                    moved: false
                };
            };
            const wcPointerMove = (clientX, clientY) => {
                if (!wcDragState) return;
                const dx = clientX - wcDragState.startX;
                const dy = clientY - wcDragState.startY;
                if (!wcDragState.moved && (Math.abs(dx) > WC_DRAG_THRESHOLD || Math.abs(dy) > WC_DRAG_THRESHOLD)) {
                    wcDragState.moved = true;
                    lyricsContainer.style.cursor = 'grabbing';
                }
                if (wcDragState.moved) {
                    const now = performance.now();
                    const dt = Math.max(4, now - wcDragState.lastTs) / 1000;
                    const instVx = (clientX - wcDragState.lastX) / dt;
                    const instVy = (clientY - wcDragState.lastY) / dt;
                    wcDragState.vx = wcDragState.vx * 0.55 + instVx * 0.45;
                    wcDragState.vy = wcDragState.vy * 0.55 + instVy * 0.45;
                    wcDragState.lastX = clientX;
                    wcDragState.lastY = clientY;
                    wcDragState.lastTs = now;

                    const nextX = wcDragState.startXform + dx;
                    const nextY = wcDragState.startYform + dy;
                    if (typeof Aria !== 'undefined' && typeof Aria.__wcDragTo === 'function') {
                        Aria.__wcDragTo(nextX, nextY, wcDragState.vx, wcDragState.vy);
                    } else {
                        wordcloudCurrentX = nextX;
                        wordcloudCurrentY = nextY;
                        __wcSetCam(wordcloudCurrentX, wordcloudCurrentY, wordcloudCurrentScale);
                    }
                }
            };
            const wcPointerUp = () => {
                if (!wcDragState) return;
                if (wcDragState.moved) {
                    /* 拖动结束，抑制后续点击事件（防止误切行）并按松手速度做一段柔和惯性滑行 */
                    lyricsContainer.style.cursor = '';
                    wcSuppressClick = true;
                    setTimeout(() => { wcSuppressClick = false; }, 100);
                    const fresh = (performance.now() - wcDragState.lastTs) < 90;
                    const speed = Math.hypot(wcDragState.vx, wcDragState.vy);
                    if (fresh && speed > 45 && typeof Aria !== 'undefined' && typeof Aria.__wcSetManualTarget === 'function') {
                        const coastX = wordcloudCurrentX + Math.max(-420, Math.min(420, wcDragState.vx * 0.14));
                        const coastY = wordcloudCurrentY + Math.max(-420, Math.min(420, wcDragState.vy * 0.14));
                        if (wcZoomTimer) clearTimeout(wcZoomTimer);
                        wcZoomTimer = setTimeout(() => { wcZoomTimer = null; wcZoomTarget = null; }, 1600);
                        Aria.__wcSetManualTarget(coastX, coastY, wordcloudCurrentScale, 8.5);
                    }
                }
                wcDragState = null;
            };

            /* ★ 拖动后拦截点击，防止误触发歌词行跳转 */
            lyricsContainer?.addEventListener('click', (e) => {
                if (wcSuppressClick) {
                    e.stopPropagation();
                    e.preventDefault();
                }
            }, true);  /* capture 阶段拦截，先于行 click 触发 */

            /* 鼠标事件 */
            lyricsContainer?.addEventListener('mousedown', (e) => {
                if (playerContainer.classList.contains('view-wordcloud')) {
                    wcPointerDown(e.clientX, e.clientY);
                }
            });
            if (typeof document !== "undefined") document.addEventListener('mousemove', (e) => {
                if (wcDragState) wcPointerMove(e.clientX, e.clientY);
            }, { passive: true });
            if (typeof document !== "undefined") document.addEventListener('mouseup', () => {
                wcPointerUp();
            });

            /* 触摸事件 */
            lyricsContainer?.addEventListener('touchstart', (e) => {
                if (playerContainer.classList.contains('view-wordcloud') && e.touches.length === 1) {
                    wcPointerDown(e.touches[0].clientX, e.touches[0].clientY);
                }
            }, { passive: true });
            lyricsContainer?.addEventListener('touchmove', (e) => {
                if (wcDragState && wcDragState.moved) {
                    e.preventDefault();  /* 拖动时阻止页面滚动 */
                    wcPointerMove(e.touches[0].clientX, e.touches[0].clientY);
                }
            }, { passive: false });
            lyricsContainer?.addEventListener('touchend', () => {
                wcPointerUp();
            });
        }

if (typeof document !== 'undefined') initCoverAreaFallbackSync();
if (typeof window !== 'undefined') window.__genPrebakedBg = generatePrebakedBlurBackground;

export { applyColorOverlay, applyColorToLyrics, extractDominantColor, generatePrebakedBlurBackground, getActiveBgLayer, getActiveCover, getInactiveBgLayer, getInactiveCover, initLyricsInteractions, sanitizeImageUrl, setBlurBackground, setCoverImage, shouldUsePrebakedBlur };
