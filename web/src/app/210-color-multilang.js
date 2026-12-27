/* ============================================================
 * 210-color-multilang.js — 由 src/app.js 拆分自动生成（split_app.js）
 * 来源区间: 原第 12646-13003 行 | 单元数: 10
 * 参照源 web/src/app.js 已删除（拆分完成，勿按旧行号定位）；仅改分片
 * ============================================================ */
import { FONT_FAMILY_MAP } from './10-config-state.js';
import { applyAdvancedFonts, removeAdvancedFontFaces } from './215-multilang-fonts.js';
import { CUSTOM_SWATCH_SVG, PALETTES } from '../config/themePalette.js';
import { logCatch } from '../services/log.js';

/* ============================================================
 * 色板行水合：index.html 里只写 <div class="setting-color-row"
 * data-var="highlightColor" data-palette="accent+white" data-active="#ffffff">，
 * 色值一颗都不出现在 HTML。
 *
 * 原先 17 行各自内联 5~7 颗 .color-swatch + 同一个 12 路径彩虹 SVG（那份 SVG
 * 复制了 15 遍，index.html 因此多出约 60KB），改一个颜色要动 17 处。
 *
 * ★ active 只是「JS 还没跑时的默认显示」：真正的选中态由 syncModeSectionValues /
 *   syncColorRowActive / syncGlobalThemeSwatches 从 appSettings 反推，会覆盖这里。
 * ★ 水合会整体替换 row.innerHTML ⇒ 绑在旧节点上的监听全灭，所以下面的点击
 *   一律走 document 级委托，绝不回到「拿节点挂 click」。
 * ============================================================ */
export function hydrateColorRows(root = (typeof document !== 'undefined' ? document : null)) {
    if (!root || typeof document === 'undefined') return 0;
    const rows = root.querySelectorAll('.setting-color-row[data-palette]');
    let n = 0;
    rows.forEach(row => {
        try {
            const kind = row.dataset.palette;
            const colors = PALETTES[kind];
            if (!colors) { logCatch('colorMultilang', new Error(`未知 data-palette="${kind}"`)); return; }
            if (row.dataset.hydrated === '1') return;   /* 幂等：重开面板不重复插 */
            row.dataset.hydrated = '1';
            const varName = row.dataset.var || '';
            const active = row.dataset.active || '';
            const sw = (color, extraClass) => '<div class="color-swatch' + (extraClass || '')
                + '" data-var="' + varName + '" data-color="' + color
                + '" style="background:' + color + '"></div>';
            row.innerHTML = colors.map(c => sw(c, c === active ? ' active' : '')).join('')
                + '<div class="color-swatch custom' + (active === '__custom__' ? ' active' : '')
                + '" data-var="' + varName + '" data-color="__custom__" title="自定义颜色">'
                + CUSTOM_SWATCH_SVG + '</div>';
            n++;
        } catch (e) { logCatch('colorMultilang', e); }
    });
    return n;
}
hydrateColorRows();

/* ============================================================
 * 预设色块：全仓唯一一处 .color-swatch 点击委托
 *
 * 为什么是委托（2026-09-26 修「设置→外观里 17/18 预设色块点了没反应」）：
 * 旧写法是 `document.getElementById(containerId)` 找容器再给每颗色块挂 click。
 * 约束 22 的色板重构把 index.html 那些行的外层 id 换成了
 * `<div class="setting-color-row" data-var="…" data-palette="…">`，容器 id 全没了，
 * bindColorRow 四次调用里三次当场静默 return（`if (!container) return;`）——
 * 症状不是报错而是「点了没反应」，正是约束 9 要禁的那类静默失败。
 * 委托之后：写入目标由**行自己声明**的 data-var + 是否处在 [data-mode-section]
 * 里决定，水合、重渲染、新增行都不需要重新绑，也不存在「改个 id 整行失效」的死角。
 *
 * 解析不出写入目标时一律 logCatch（约束 9），不再静默。
 * ============================================================ */

/** 由 200-settings-panel.js 注入的读写通道：mode 为 null 表示全局设置 */
let colorChannel = null;

/**
 * 注册色块的读写目标。
 * @param {{read:(field:string, mode:string|null)=>string,
 *          write:(field:string, mode:string|null, value:string)=>void}} channel
 */
export function setColorSwatchChannel(channel) {
    colorChannel = (channel && typeof channel.write === 'function') ? channel : null;
    if (!colorChannel) logCatch('colorMultilang', new Error('setColorSwatchChannel 收到无效的写入通道'));
}

/** 把一行里「哪颗色块算当前值」的 active 态摆正；值不在预设里就点亮「自定义」那颗 */
function applyRowActive(row, currentColor) {
    const normCur = String(currentColor || '').trim().toLowerCase();
    let matched = false;
    row.querySelectorAll('.color-swatch').forEach(sw => {
        const swCol = String(sw.dataset.color || '').trim().toLowerCase();
        const isMatch = swCol !== '__custom__' && swCol === normCur;
        sw.classList.toggle('active', isMatch);
        if (isMatch) matched = true;
    });
    const customSw = row.querySelector('.color-swatch.custom');
    if (customSw) customSw.classList.toggle('active', !matched);
}

/**
 * 同步某字段所有色板行的选中态（原 bindColorRow 留下的那半行为，容器 id 已不再需要）。
 * @param field  写入字段名（data-var）
 * @param mode   所属视图模式；null = 全局（不在 [data-mode-section] 内的行）
 * @param currentColor 当前值
 */
export function syncColorRowActive(field, mode, currentColor) {
    if (typeof document === 'undefined' || !field) return 0;
    const wantMode = mode || null;
    let n = 0;
    document.querySelectorAll('.setting-color-row[data-var="' + field + '"]').forEach(row => {
        const sec = row.closest('[data-mode-section]');
        const rowMode = sec ? (sec.dataset.modeSection || null) : null;
        if (rowMode !== wantMode) return;
        applyRowActive(row, currentColor);
        n++;
    });
    return n;
}

/** 从被点的色块反推「该写哪儿」：字段名 + 模式。解析不出来就抛，交给调用方留痕。 */
function resolveSwatchTarget(swatch) {
    const row = swatch.closest('.setting-color-row');
    if (!row) throw new Error('色块不在 .setting-color-row 内: ' + (swatch.dataset.color || ''));
    const field = row.dataset.var || swatch.dataset.var || '';
    if (!field) {
        throw new Error('色板行缺 data-var，无法确定写入字段: ' + (row.id || row.className));
    }
    const sec = row.closest('[data-mode-section]');
    return { row, field, mode: sec ? (sec.dataset.modeSection || null) : null };
}

function commitSwatch(row, field, mode, color) {
    /* 先写再亮：写入抛错时 active 留在原来那颗上，界面不会比配置更乐观 */
    colorChannel.write(field, mode, color);
    applyRowActive(row, color);
}

function onColorSwatchClick(e) {
    const swatch = e.target && typeof e.target.closest === 'function'
        ? e.target.closest('.color-swatch') : null;
    if (!swatch) return;
    try {
        if (!colorChannel) throw new Error('颜色写入通道未注册（setColorSwatchChannel 没被调用）');
        const { row, field, mode } = resolveSwatchTarget(swatch);
        if (swatch.dataset.color === '__custom__') {
            const cur = String(colorChannel.read ? (colorChannel.read(field, mode) || '') : '');
            const init = cur.startsWith('#') && cur.length === 7 ? cur : '#ffffff';
            openColorPicker(init, (color) => {
                try { commitSwatch(row, field, mode, color); }
                catch (err) { logCatch('colorMultilang', err); }
            }, cur ? () => {
                try { commitSwatch(row, field, mode, cur); }
                catch (err) { logCatch('colorMultilang', err); }
            } : null);
            return;
        }
        commitSwatch(row, field, mode, swatch.dataset.color);
    } catch (err) { logCatch('colorMultilang', err); }
}

if (typeof document !== 'undefined') {
    document.addEventListener('click', onColorSwatchClick);
}

/* ========== 调色板弹出框（自绘 HSV 取色器） ========== */
globalThis.colorPickerCallback = null;

function hsvToRgb(h, s, v) {
            const c = v * s;
            const x = c * (1 - Math.abs((h / 60) % 2 - 1));
            const m = v - c;
            let r, g, b;
            if (h < 60) { r=c; g=x; b=0; }
            else if (h < 120) { r=x; g=c; b=0; }
            else if (h < 180) { r=0; g=c; b=x; }
            else if (h < 240) { r=0; g=x; b=c; }
            else if (h < 300) { r=x; g=0; b=c; }
            else { r=c; g=0; b=x; }
            return [Math.round((r+m)*255), Math.round((g+m)*255), Math.round((b+m)*255)];
        }

function rgbToHex(r, g, b) {
            return '#' + [r,g,b].map(v => v.toString(16).padStart(2,'0')).join('');
        }

function hexToHsv(hex) {
            const r = parseInt(hex.slice(1,3),16)/255;
            const g = parseInt(hex.slice(3,5),16)/255;
            const b = parseInt(hex.slice(5,7),16)/255;
            const max = Math.max(r,g,b), min = Math.min(r,g,b);
            const d = max - min;
            let h = 0;
            if (d !== 0) {
                if (max === r) h = ((g-b)/d) % 6;
                else if (max === g) h = (b-r)/d + 2;
                else h = (r-g)/d + 4;
                h *= 60; if (h < 0) h += 360;
            }
            const s = max === 0 ? 0 : d / max;
            const v = max;
            return [h, s, v];
        }

function normalizeHexColor(raw) {
    let v = String(raw || '').trim();
    if (!v) return null;
    if (!v.startsWith('#')) v = '#' + v;
    if (/^#[0-9a-fA-F]{3}$/.test(v)) {
        v = '#' + v[1] + v[1] + v[2] + v[2] + v[3] + v[3];
    }
    return /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : null;
}

function openColorPicker(initialColor, callback, onCancel = null) {
            const overlay = typeof document !== 'undefined' ? document.getElementById('colorPickerOverlay') : null;
            const hexInput = /** @type {HTMLInputElement|null} */ (typeof document !== 'undefined' ? document.getElementById('colorPickerHex') : null);
            const preview = typeof document !== 'undefined' ? document.getElementById('hsvPreview') : null;
            const svCanvas = /** @type {HTMLCanvasElement|null} */ (typeof document !== 'undefined' ? document.getElementById('hsvSvCanvas') : null);
            const hueCanvas = /** @type {HTMLCanvasElement|null} */ (typeof document !== 'undefined' ? document.getElementById('hsvHueCanvas') : null);
            const closeBtn = typeof document !== 'undefined' ? document.getElementById('colorPickerCloseBtn') : null;
            const cancelBtn = typeof document !== 'undefined' ? document.getElementById('colorPickerCancelBtn') : null;
            const confirmBtn = typeof document !== 'undefined' ? document.getElementById('colorPickerConfirmBtn') : null;
            if (!overlay || !svCanvas || !hueCanvas || !hexInput || !preview) return;
            const svCtx = svCanvas.getContext('2d');
            const hueCtx = hueCanvas.getContext('2d');
            if (!svCtx || !hueCtx) return;
            colorPickerCallback = callback;

            /* 同步 canvas 内部分辨率与 CSS 显示尺寸，避免圆形指示器被拉伸成椭圆 */
            const syncCanvasSize = () => {
                const svRect = svCanvas.getBoundingClientRect();
                const dpr = window.devicePixelRatio || 1;
                svCanvas.width = Math.round(svRect.width * dpr);
                svCanvas.height = Math.round(svRect.height * dpr);
                svCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
                const hueRect = hueCanvas.getBoundingClientRect();
                hueCanvas.width = Math.round(hueRect.width * dpr);
                hueCanvas.height = Math.round(hueRect.height * dpr);
                hueCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
            };

            const startColor = normalizeHexColor(initialColor) || '#ffffff';
            let [hue, sat, val] = hexToHsv(startColor);
            let currentColor = startColor;

            function drawSV() {
                const rect = svCanvas.getBoundingClientRect();
                const w = rect.width, h = rect.height;
                const baseRgb = hsvToRgb(hue, 1, 1);
                const baseHex = rgbToHex(...baseRgb);
                const gradH = svCtx.createLinearGradient(0, 0, w, 0);
                gradH.addColorStop(0, '#ffffff');
                gradH.addColorStop(1, baseHex);
                svCtx.fillStyle = gradH;
                svCtx.fillRect(0, 0, w, h);
                const gradV = svCtx.createLinearGradient(0, 0, 0, h);
                gradV.addColorStop(0, 'rgba(0,0,0,0)');
                gradV.addColorStop(1, 'rgba(0,0,0,1)');
                svCtx.fillStyle = gradV;
                svCtx.fillRect(0, 0, w, h);
                /* 指示器 */
                const cx = sat * w, cy = (1 - val) * h;
                svCtx.beginPath();
                svCtx.arc(cx, cy, 7, 0, Math.PI * 2);
                svCtx.strokeStyle = '#fff';
                svCtx.lineWidth = 2.5;
                svCtx.stroke();
                svCtx.beginPath();
                svCtx.arc(cx, cy, 7, 0, Math.PI * 2);
                svCtx.strokeStyle = 'rgba(0,0,0,0.4)';
                svCtx.lineWidth = 1;
                svCtx.stroke();
            }
            function drawHue() {
                const rect = hueCanvas.getBoundingClientRect();
                const w = rect.width, h = rect.height;
                const grad = hueCtx.createLinearGradient(0, 0, w, 0);
                for (let i = 0; i <= 6; i++) {
                    grad.addColorStop(i / 6, rgbToHex(...hsvToRgb(i * 60, 1, 1)));
                }
                hueCtx.fillStyle = grad;
                hueCtx.fillRect(0, 0, w, h);
                /* 指示器 */
                const hx = (hue / 360) * w;
                hueCtx.fillStyle = '#fff';
                hueCtx.fillRect(hx - 3, -1, 6, h + 2);
                hueCtx.fillStyle = 'rgba(0,0,0,0.5)';
                hueCtx.fillRect(hx - 1, 0, 2, h);
            }
            /** @type {number | null} */
            let pendingRaf = null;
            let finished = false;
            let hasPreviewed = false;
            function scheduleLiveCallback() {
                if (!colorPickerCallback || finished) return;
                if (pendingRaf !== null) return;
                if (typeof requestAnimationFrame === 'function') {
                    pendingRaf = requestAnimationFrame(() => {
                        pendingRaf = null;
                        if (!finished && colorPickerCallback) {
                            hasPreviewed = true;
                            colorPickerCallback(currentColor);
                        }
                    });
                } else {
                    hasPreviewed = true;
                    colorPickerCallback(currentColor);
                }
            }

            function updateColor(emitLive = false) {
                const [r, g, b] = hsvToRgb(hue, sat, val);
                currentColor = rgbToHex(r, g, b);
                hexInput.value = currentColor.toUpperCase();
                preview.style.background = currentColor;
                drawSV();
                drawHue();
                if (emitLive) scheduleLiveCallback();
            }

            /* SV 画布交互 */
            function onSvPointer(e) {
                const rect = svCanvas.getBoundingClientRect();
                const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
                sat = x; val = 1 - y;
                updateColor(true);
            }
            let svDragging = false;
            function onSvDown(e) { svDragging = true; onSvPointer(e); e.preventDefault(); }
            function onSvMove(e) { if (svDragging) onSvPointer(e); }
            function onSvUp() { svDragging = false; }

            /* Hue 画布交互 */
            function onHuePointer(e) {
                const rect = hueCanvas.getBoundingClientRect();
                const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                hue = x * 360;
                updateColor(true);
            }
            let hueDragging = false;
            function onHueDown(e) { hueDragging = true; onHuePointer(e); e.preventDefault(); }
            function onHueMove(e) { if (hueDragging) onHuePointer(e); }
            function onHueUp() { hueDragging = false; }

            /* Hex 输入 */
            function onHexInput() {
                let v = hexInput.value.trim();
                if (!v.startsWith('#')) v = '#' + v;
                if (/^#[0-9a-fA-F]{6}$/.test(v)) {
                    [hue, sat, val] = hexToHsv(v);
                    currentColor = v.toLowerCase();
                    preview.style.background = currentColor;
                    drawSV();
                    drawHue();
                    scheduleLiveCallback();
                }
            }

            function cleanup() {
                if (pendingRaf !== null && typeof cancelAnimationFrame === 'function') {
                    cancelAnimationFrame(pendingRaf);
                    pendingRaf = null;
                }
                svCanvas.removeEventListener('pointerdown', onSvDown);
                document.removeEventListener('pointermove', onSvMove);
                document.removeEventListener('pointerup', onSvUp);
                hueCanvas.removeEventListener('pointerdown', onHueDown);
                document.removeEventListener('pointermove', onHueMove);
                document.removeEventListener('pointerup', onHueUp);
                hexInput.removeEventListener('input', onHexInput);
                hexInput.removeEventListener('keydown', onHexKeyDown);
                closeBtn?.removeEventListener('click', commitPicker);
                cancelBtn?.removeEventListener('click', cancelPicker);
                confirmBtn?.removeEventListener('click', commitPicker);
                overlay.removeEventListener('click', onOverlayClick);
                document.removeEventListener('keydown', onEsc, true);
            }

            function commitPicker() {
                if (finished) return;
                finished = true;
                const typed = normalizeHexColor(hexInput.value);
                if (typed) currentColor = typed;
                cleanup();
                overlay.classList.remove('visible');
                const cb = colorPickerCallback;
                colorPickerCallback = null;
                if (cb) cb(currentColor);
            }

            function cancelPicker() {
                if (finished) return;
                finished = true;
                cleanup();
                overlay.classList.remove('visible');
                const cb = colorPickerCallback;
                colorPickerCallback = null;
                if (!hasPreviewed) return;
                if (typeof onCancel === 'function') {
                    onCancel();
                } else if (cb && currentColor.toLowerCase() !== startColor.toLowerCase()) {
                    cb(startColor);
                }
            }

            function onHexKeyDown(e) {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    commitPicker();
                }
            }
            function onOverlayClick(e) { if (e.target === overlay) commitPicker(); }
            function onEsc(e) {
                if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    e.stopImmediatePropagation();
                    cancelPicker();
                }
            }

            svCanvas.addEventListener('pointerdown', onSvDown);
            if (typeof document !== "undefined") document.addEventListener('pointermove', onSvMove);
            if (typeof document !== "undefined") document.addEventListener('pointerup', onSvUp);
            hueCanvas.addEventListener('pointerdown', onHueDown);
            if (typeof document !== "undefined") document.addEventListener('pointermove', onHueMove);
            if (typeof document !== "undefined") document.addEventListener('pointerup', onHueUp);
            hexInput.addEventListener('input', onHexInput);
            hexInput.addEventListener('keydown', onHexKeyDown);
            closeBtn?.addEventListener('click', commitPicker);
            cancelBtn?.addEventListener('click', cancelPicker);
            confirmBtn?.addEventListener('click', commitPicker);
            overlay.addEventListener('click', onOverlayClick);
            if (typeof document !== "undefined") document.addEventListener('keydown', onEsc, true);

            /* 先显示 overlay，再同步 canvas 尺寸并绘制（display:none 时 getBoundingClientRect 为 0） */
            overlay.classList.add('visible');
            syncCanvasSize();
            updateColor(false);
        }

function applyGlassStrength(strength) {
            let style = document.getElementById('glass-style');
            if (!style) {
                style = document.createElement('style');
                style.id = 'glass-style';
                document.head.appendChild(style);
            }
            const s = Math.max(0, Number(strength) || 0);
            const overlayBlur = Math.min(18, Math.round(s * 0.5));
            const scrimBlur = Math.min(14, Math.max(s > 0 ? 8 : 0, Math.round(s * 0.32)));
            const modalBlur = Math.min(20, s);
            const popBlur = Math.min(16, Math.max(s > 0 ? 10 : 0, Math.round(s * 0.5)));
            /* ★ 2026-11-21：所有浮层遮罩的模糊统一挂在 ::before 兄弟伪元素上，
               绝不直接给 .search-overlay / .settings-overlay / .view-mode-overlay /
               .lyric-source-overlay / .color-picker-overlay / .ai-models-overlay /
               .aria-dialog-overlay 本体写 backdrop-filter，
               彻底消除 Chromium/WebView2 双重 Backdrop Root 嵌套导致子弹窗毛玻璃失效的问题。 */
            /* ★ 2026-11-26：当 L2/L2+ 外观模组接管外壳（data-aria-mod-chrome）时，
               交还 backdrop-filter 控制权给模组（如 Material 3 零模糊 / iOS 26 SVG 折射色散）；
               切回 Aria 原生外观时该属性移除，此规则立即恢复。 */
            /* ★ 2026-11-27 性能优化：整屏与浮层模糊统一封顶 14~20px（高刷 D3D11/ANGLE 下显著压低串行 render-pass 开销），
               并移除对 #ariaWsBottomBar / #ariaWsRail::before 的冗余双重模糊强制覆盖。 */
            const gRoot = 'html#ariaRoot:not(.is-software-renderer):not([data-aria-mod-chrome]) body:not(.perf-low):not(.perf-minimal)';
            style.textContent = `
                ${gRoot} #appTitlebar::before {
                    backdrop-filter: saturate(175%) blur(${Math.min(18, Math.max(s > 0 ? 12 : 0, Math.round(s * 0.5)))}px) !important;
                    -webkit-backdrop-filter: saturate(175%) blur(${Math.min(18, Math.max(s > 0 ? 12 : 0, Math.round(s * 0.5)))}px) !important;
                }
                ${gRoot} .settings-overlay::before {
                    backdrop-filter: saturate(180%) blur(${overlayBlur}px) !important;
                    -webkit-backdrop-filter: saturate(180%) blur(${overlayBlur}px) !important;
                }
                ${gRoot} .search-overlay::before,
                ${gRoot} .view-mode-overlay::before,
                ${gRoot} .lyric-source-overlay::before,
                ${gRoot} .color-picker-overlay::before,
                ${gRoot} .ai-models-overlay::before,
                ${gRoot} .aria-dialog-overlay::before {
                    backdrop-filter: saturate(165%) blur(${scrimBlur}px) !important;
                    -webkit-backdrop-filter: saturate(165%) blur(${scrimBlur}px) !important;
                }
                ${gRoot} .search-modal,
                ${gRoot} .view-mode-modal,
                ${gRoot} .sleep-timer-panel,
                ${gRoot} .lyric-source-panel,
                ${gRoot} .color-picker-panel,
                ${gRoot} .ai-models-modal,
                ${gRoot} .aria-dialog,
                ${gRoot} .vfx-recipe-modal,
                ${gRoot} .aria-tb-search-drop,
                ${gRoot} .aria-stage-more-menu,
                ${gRoot} .roam-stage-pill,
                ${gRoot} .roam-channel-popover,
                ${gRoot} .ctx-menu,
                ${gRoot} .eq-panel {
                    backdrop-filter: saturate(195%) blur(${modalBlur}px) !important;
                    -webkit-backdrop-filter: saturate(195%) blur(${modalBlur}px) !important;
                }
                ${gRoot} .setting-dropdown-menu,
                ${gRoot} .roam-banner,
                ${gRoot} .roam-taste-panel,
                ${gRoot} .ws-header::before,
                ${gRoot} .ws-mode-popover {
                    backdrop-filter: saturate(180%) blur(${popBlur}px) !important;
                    -webkit-backdrop-filter: saturate(180%) blur(${popBlur}px) !important;
                }
            `;
        }

/* 全局字体应用 */
function syncActiveVisualizerFonts() {
            try {
                const msRoot = (typeof appSettings !== 'undefined' && appSettings.modeSettings) ? appSettings.modeSettings : {};
                if (globalThis.mainVisManager && globalThis.mainVisManager.currentMode) {
                    const activeMode = globalThis.mainVisManager.currentMode;
                    const ms = msRoot[activeMode] || {};
                    if (isFollowFontKey(ms.fontFamily) && typeof globalThis.mainVisManager.applySettings === 'function') {
                        globalThis.mainVisManager.applySettings({ ...ms, fontFamily: ms.fontFamily || 'default' });
                    }
                }
                if (typeof window !== 'undefined' && (window.__sonnetEngineReady || window.__sonnetProbe)) {
                    const pv = msRoot.pv || {};
                    if (isFollowFontKey(pv.fontFamily)) {
                        import('../core/visualizers/sonnet/sonnetMode.js')
                            .then(m => m.applySonnetSettings({ ...pv, fontFamily: pv.fontFamily || 'default' }))
                            .catch(e => logCatch('colorMultilang', e));
                    }
                }
                if (typeof currentViewMode !== 'undefined' && currentViewMode === 'tempera') {
                    const tp = msRoot.tempera || {};
                    if (isFollowFontKey(tp.fontFamily)) {
                        import('../core/visualizers/tempera/temperaMode.js')
                            .then(m => m.applyTemperaSettings({ ...tp, fontFamily: tp.fontFamily || 'default' }))
                            .catch(e => logCatch('colorMultilang', e));
                    }
                }
                if (globalThis.previewEngineInstance && typeof globalThis.previewEngineInstance.applyModeVars === 'function') {
                    globalThis.previewEngineInstance.applyModeVars();
                }
            } catch (e) {
                logCatch('colorMultilang', e);
            }
        }

function resolveFontFamily(fontKey, globalKey) {
            if (!fontKey || fontKey === 'default' || fontKey === 'inherit') {
                if (globalKey !== null) {
                    const gKey = (globalKey !== undefined)
                        ? globalKey
                        : ((typeof appSettings !== 'undefined' && appSettings.interface) ? appSettings.interface.fontFamily : null);
                    if (gKey && gKey !== 'default' && gKey !== 'inherit') {
                        return resolveFontFamily(gKey, null);
                    }
                }
                return "'Segoe UI', 'Microsoft YaHei', sans-serif";
            }
            const cfList = (customFonts && Object.keys(customFonts).length > 0) 
                ? customFonts 
                : ((typeof window !== 'undefined' && window.customFonts) ? window.customFonts : {});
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
            if (FONT_FAMILY_MAP && FONT_FAMILY_MAP[fontKey]) {
                return FONT_FAMILY_MAP[fontKey];
            }
            /* ★ custom 前缀键 = 自定义字体管理器注册的自定义字体。表里没有却命中此处，
               只可能是 boot 竞态（IndexedDB 注册未完成）或字体已被删除——键名不是可用的
               系统族名，按旧回退会产出 'custom_xxx', sans-serif 这类永不命中的死值，
               落进视觉容器的 inline 变量后无人再纠正（启动字体随机的根源之一）。
               直接回退默认链，注册完成后的 __reapplyFontSettings 重放会写入真族名。 */
            if (/^custom/i.test(fontKey)) {
                return "'Segoe UI', 'Microsoft YaHei', sans-serif";
            }
            if (fontKey.includes("'") || fontKey.includes(',') || fontKey.includes('sans-serif') || fontKey.includes('serif')) {
                return fontKey;
            }
            return `'${fontKey}', sans-serif`;
        }

if (typeof window !== 'undefined') {
            window.resolveFontFamily = resolveFontFamily;
            window.customFonts = customFonts;
        }

/* 全仓字体样式生成唯一来源（供 applyFontFamily 与 215-multilang-fonts 复用）
   配合 base.css `* { font-family: inherit; }`，全部外壳/工作区/弹窗/漫游控件及后代都会随全局字体同步切换，
   且不再用 `.player-container *` 误伤霓虹/活字/聚焦切镜的字体变量，也不覆盖等宽徽标/代码框。 */
function buildFontFamilyStyleCss(fontExpr = 'var(--app-font-family)', extraCss = '') {
    const ff = fontExpr || 'var(--app-font-family)';
    const monoKeep = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Cascadia Mono", monospace';
    return `
        html, body,
        .app-titlebar, .tb-brand,
        .aria-tb-search-drop, .aria-ws-rail, .aria-ws-subbar, .aria-ws-bottombar, .aria-stage-more-menu,
        .roam-hud-layer, .settings-overlay, .settings-panel, .settings-body, .setting-dropdown-menu,
        .dropdown-menu, .ctx-menu, .context-menu, .modal,
        .search-overlay, .welcome-overlay, .view-mode-overlay, .eq-panel,
        .ai-models-overlay, .ai-status-panel, .lyric-source-overlay, .color-picker-overlay,
        .aria-dialog-overlay, .plm-panel, .aria-osd, #aria-tip, #ariaOobeOverlay, .global-floating-toast,
        button, input, select, textarea,
        .song-title, .song-artist, .song-album, .playlist-name, .playlist-track-title {
            font-family: ${ff} !important;
        }
        .player-container,
        .lyrics-container,
        .lyrics-container *,
        .scroll-container,
        .scroll-container *,
        .line,
        .line *,
        .lrc-original,
        .lrc-translation,
        .lrc-romaji,
        .words-container,
        .words-container *,
        .word,
        .word *,
        .word-highlight,
        .pv-poster-container,
        .pv-poster-container *,
        .pv-poster-line,
        .pv-word-block,
        .pv-char,
        .pv-bg-text,
        .vis-dimension-stage,
        .vis-dimension-stage *,
        .dim-line,
        .dim-char,
        .dim-word {
            font-family: ${ff} !important;
        }
        .preview-player,
        .preview-player * {
            font-family: var(--preview-font-family, ${ff}) !important;
        }
        code, pre, kbd, .aria-ws-kbd, .ps-log, .diag-pre, .vr-textarea, .aria-dialog-input, #selfhostPortHint {
            font-family: ${monoKeep} !important;
        }${extraCss || ''}
    `;
}

function writeFontFamilyStyle(fontExpr = 'var(--app-font-family)', extraCss = '') {
    if (typeof document === 'undefined' || !document.head) return;
    let style = document.getElementById('font-family-style');
    if (!style) {
        style = document.createElement('style');
        style.id = 'font-family-style';
        document.head.appendChild(style);
    }
    style.textContent = buildFontFamilyStyleCss(fontExpr, extraCss);
}

function applyFontFamily(font) {
            if (typeof Aria !== 'undefined' && typeof Aria.__ensureFontLoaded === 'function') {
                Aria.__ensureFontLoaded(font);
            }
            let ff = resolveFontFamily(font, null);
            const isExplicitUserFont = Boolean(font && font !== 'default' && font !== 'inherit');
            document.documentElement.style.setProperty('--app-font-family', ff);
            document.documentElement.style.setProperty('--pv-font-family', ff);
            document.documentElement.style.setProperty('--vis-font-family', ff);
            if (isExplicitUserFont) {
                document.documentElement.style.setProperty('--aria-user-font-family', ff);
            } else {
                document.documentElement.style.removeProperty('--aria-user-font-family');
            }

            /* 高级字体设置优先：按语言 Unicode 范围注入 @font-face */
            const adv = appSettings.interface && appSettings.interface.advancedFonts;
            if (adv && adv.enabled) {
                applyAdvancedFonts();
                syncActiveVisualizerFonts();
                return;
            }

            /* 未开启高级设置：移除旧的多语言 @font-face，使用全局字体 */
            removeAdvancedFontFaces();
            writeFontFamilyStyle('var(--app-font-family)');
            syncActiveVisualizerFonts();
        }

/* ★ 模式级字体作用域（2026-10-05）。
   用户实测的三个症状指向同一个根因：
     ·「在歌曲模式里切换字体，却像是切换了全局字体（设置页的字体变了）」
     ·「切了突然又变回去」
     ·「退出后控件字体恢复成默认字体，但歌词模式字体变了」
   根因：模式字体此前也走 applyFontFamily() → 写 document.documentElement 的
   --app-font-family / --pv-font-family / --vis-font-family，**与全局字体共用同一个落点**。
   于是"改模式字体 = 改全局字体"；而每次切模式（190 的 applyModeSettings）与
   自定义字体注册完成后的重放（215）都会再覆盖一遍根变量 → "切了又变回去"。
   修法：模式字体只写**播放器容器**。--app-font-family 是可继承的自定义属性，容器内的
   歌词/控件照常跟随；容器外的设置面板、标题栏读根节点值，不再被模式字体牵连。
   「跟随字体设置」= **清除**容器级变量，自然回落到根节点值（而不是再写一遍根变量）。 */
function isFollowFontKey(k) {
    return k === undefined || k === null || k === '' || k === 'default' || k === 'inherit';
}

function applyModeFontFamily(modeFontKey) {
    if (typeof document === 'undefined') return;
    const pc = document.querySelector('.player-container');
    if (!pc) return;
    const keys = ['--app-font-family', '--pv-font-family', '--vis-font-family'];
    if (isFollowFontKey(modeFontKey)) {
        /* 跟随全局：只清容器级覆盖。此前这里会**重新写一遍根变量**，
           那正是「退出设置后控件恢复默认、歌词却还是模式字体」这类错位的来源。 */
        for (const k of keys) pc.style.removeProperty(k);
        if (globalThis.mainVisManager && typeof globalThis.mainVisManager.applySettings === 'function') {
            globalThis.mainVisManager.applySettings({ fontFamily: 'default' });
        }
        return;
    }
    if (typeof Aria !== 'undefined' && typeof Aria.__ensureFontLoaded === 'function') {
        Aria.__ensureFontLoaded(modeFontKey);
    }
    const ff = resolveFontFamily(modeFontKey);
    /* --vis-font-family 是画布引擎（霓虹/活字/版画/诗境）取字体的通道。写在容器上是对的：
       引擎若自己用内联值显式指定字体（VisualizerBase），那个更内层、优先级更高。 */
    for (const k of keys) pc.style.setProperty(k, ff);
    if (globalThis.mainVisManager && typeof globalThis.mainVisManager.applySettings === 'function') {
        globalThis.mainVisManager.applySettings({ fontFamily: modeFontKey });
    }
}

function applyFontWeight(weight) {
    if (typeof document === 'undefined' || !document.documentElement) return;
    const raw = Number(weight);
    const root = document.documentElement;
    let style = document.getElementById('font-weight-style');
    if (!Number.isFinite(raw) || raw <= 0) {
        root.style.removeProperty('--aria-lyric-font-weight');
        root.style.removeProperty('--aria-lyric-sub-font-weight');
        if (style && style.textContent) style.textContent = '';
        return;
    }
    const w = Math.max(100, Math.min(900, Math.round(raw / 50) * 50));
    const subW = Math.max(100, Math.min(900, w - 100));
    root.style.setProperty('--aria-lyric-font-weight', String(w));
    root.style.setProperty('--aria-lyric-sub-font-weight', String(subW));
    const css = `
        .player-container .lrc-original,
        .player-container .lrc-original .words-container,
        .player-container .lrc-original .words-container *,
        .player-container .lrc-original .word-latin,
        .player-container .lrc-original .word-highlight,
        .player-container .lrc-original .word-highlight-latin,
        .player-container .pv-poster-line,
        .player-container .pv-word-block,
        .player-container .pv-char,
        .player-container .dim-line,
        .player-container .dim-char,
        .player-container .dim-word,
        .player-container .diorama-lyric-main,
        .player-container .sp-line-main {
            font-weight: ${w} !important;
        }
        .player-container .lrc-translation,
        .player-container .lrc-romaji,
        .player-container .diorama-lyric-sub {
            font-weight: ${subW} !important;
        }
    `;
    if (!style) {
        style = document.createElement('style');
        style.id = 'font-weight-style';
        (document.head || root).appendChild(style);
    }
    if (style.textContent !== css) style.textContent = css;
}

export { applyFontFamily, applyFontWeight, applyModeFontFamily, applyGlassStrength, hexToHsv, hsvToRgb, openColorPicker, resolveFontFamily, rgbToHex, writeFontFamilyStyle };
