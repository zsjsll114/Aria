/* ============================================================
 * 202-settings-appearance.js — 外观控制域（自 200-settings-panel.js 拆分）
 * 来源区间: 原 200-settings-panel.js 外观域 | 拆分: 2026-09-12
 * 归属: 歌词样式模式面板构建/事件绑定/预览引擎同步/缓存加载
 * ★ 仅被 200-settings-panel.js import；无对 200 的运行时依赖（无环）
 * ============================================================ */
import { renderLyrics } from './20-lyrics-render.js';
import { aiThemeCache } from './40-playback-state.js';
import { saveSettings } from './180-boot-config.js';
import { applyBackgroundSettings, applyHighlightColor, applyLyricAlign, applyLyricBlurLevel, applyLyricFontSize, applyModeSettings, applyThemeColor } from './190-settings-fontsize.js';
import { applyFontFamily, applyGlassStrength, syncColorRowActive } from './210-color-multilang.js';
import { saveCustomFont } from './215-multilang-fonts.js';
import { showSettingsHint } from './220-shortcuts-viewmode.js';
import { aiCacheGetAll } from '../services/aiCache.js';
import { DEFAULT_SETTINGS } from '../config/defaults.js'; // 模式设置默认值兜底
import { normalizeFontKey } from '../core/settingsStore.js';
import { bindDropdownToggle, closeAllDropdowns, syncDropdownSelection } from '../ui/settingsPrimitives.js';
import { logInfo, logWarn, logError, logCatch } from '../services/log.js';
import { refreshSectionAnchors } from '../config/settingsNav.js'; // 节内锚点（阶段 2 收尾）
import { bindWorkshopCapsule, syncWorkshopHeader, syncModeOverrideBadges } from '../ui/settingsRenderer.js';

/* 外观面板容器引用（原为 initSettingsPanel 内局部，重构提升到本模块共享） */
let appearanceControlsEl = null;

function applyLyricSetting(name, value) {
                switch (name) {
                    case 'blurLevel':
                        appSettings.lyrics.blurLevel = parseInt(value);
                        applyLyricBlurLevel(appSettings.lyrics.blurLevel);
                        break;
                    case 'highlightColor':
                        appSettings.lyrics.highlightColor = value;
                        applyHighlightColor(value);
                        break;
                    case 'highlightInactiveColor':
                        appSettings.lyrics.highlightInactiveColor = value;
                        applyHighlightColor(appSettings.lyrics.highlightColor);
                        break;
                    case 'inactiveColor':
                        appSettings.lyrics.inactiveColor = value;
                        applyHighlightColor(appSettings.lyrics.highlightColor);
                        break;
                    case 'align':
                        appSettings.lyrics.align = value;
                        applyLyricAlign(value);
                        break;
                    case 'showTranslation':
                        appSettings.lyrics.showTranslation = value;
                        if (typeof lyrics !== 'undefined' && lyrics.length > 0) renderLyrics(lyrics);
                        break;
                    case 'showRomaji':
                        appSettings.lyrics.showRomaji = value;
                        if (typeof lyrics !== 'undefined' && lyrics.length > 0) renderLyrics(lyrics);
                        break;
                    case 'fontSize':
                        /* ★ 新系统：fontSize 为倍率值 (如 1.0 = 中，0.75 = 小，1.35 = 大，1.7 = 超大) */
                        const scale = parseFloat(value);
                        appSettings.lyrics.fontSize = isNaN(scale) ? 1.0 : scale;
                        applyLyricFontSize(appSettings.lyrics.fontSize);
                        break;
                }
            }

            /* ★ 应用共享设置到主播放器 */
            function applySharedSetting(name, value) {
                switch (name) {
                    case 'themeColor':
                        appSettings.interface.themeColor = value;
                        if (appSettings.modeSettings) {
                            const targetM = (typeof currentEditingMode !== 'undefined' && currentEditingMode) ? currentEditingMode : currentViewMode;
                            if (targetM && appSettings.modeSettings[targetM]) {
                                appSettings.modeSettings[targetM].themeColor = value;
                            }
                        }
                        applyThemeColor(value);
                        /* ★ 同步预览引擎缓存的主题色（2026-09-26）：applyModeVars 在预览容器
                           上显式设置了 --preview-theme-color/--theme-color，会遮蔽 root 级的
                           更新——只调 applyThemeColor 的话预览框进度条永远停在旧主题色。
                           setGlobalVar 会更新 globalVars 并重跑 applyAllVars。 */
                        try {
                            if (previewEngineInstance && typeof previewEngineInstance.setGlobalVar === 'function') {
                                previewEngineInstance.setGlobalVar('themeColor', value);
                            }
                        } catch (e) { logCatch('settingsPanel', e); }
                        saveSettings();
                        break;
                    case 'bgBlur':
                        appSettings.background.blur = parseInt(value);
                        applyBackgroundSettings();
                        break;
                    case 'bgBrightness':
                        appSettings.background.brightness = parseFloat(value);
                        applyBackgroundSettings();
                        break;
                    case 'swayEnabled':
                        appSettings.background.swayEnabled = value;
                        applyBackgroundSettings();
                        break;
                    case 'swayAmp':
                        appSettings.background.swayAmp = parseInt(value);
                        applyBackgroundSettings();
                        break;
                    case 'swayDuration':
                        appSettings.background.swayDuration = parseInt(value);
                        applyBackgroundSettings();
                        break;
                    case 'glassStrength':
                        appSettings.interface.glassStrength = parseInt(value);
                        applyGlassStrength(appSettings.interface.glassStrength);
                        break;
                    case 'fontFamily': {
                        const fontKey = normalizeFontKey(value);
                        if (fontKey) {
                            appSettings.interface.fontFamily = fontKey;
                            applyFontFamily(fontKey);
                            saveSettings();
                        }
                        break;
                    }
                }
            }

            /* ★ 构建与同步右侧参数控制面板（13 模式按 4 家族 + 3 层收纳） */
            function buildAppearanceControls() {
                const controls = appearanceControlsEl || (typeof document !== 'undefined' ? document.getElementById('lyricStyleControls') : null);
                if (!controls) return;
                controls.scrollTop = 0;
                appearanceControlsEl = controls;

                const activeMode = (previewEngineInstance && previewEngineInstance.currentMode) || currentViewMode || 'cover';

                /* 更新视图模式按钮激活状态 + 顶部单行胶囊 */
                controls.querySelectorAll('.appearance-mode-btn').forEach(btn => {
                    btn.classList.toggle('active', btn.dataset.mode === activeMode);
                });
                bindWorkshopCapsule(controls, (nextMode) => {
                    const targetBtn = controls.querySelector(`.appearance-mode-btn[data-mode="${CSS.escape(nextMode)}"]`);
                    if (targetBtn) targetBtn.click();
                });

                /* 显示激活模式的板块并绑定事件与值 */
                showModeSection(activeMode);
                bindAppearanceEvents();
                syncModeSectionValues(activeMode);
                /* ★ 外观板块渲染完成后补跑语言包（2026-09-22）：静态行/滑杆标签
                   按当前语言出英文，切 tab 或重开面板都会走到这里 */
                try {
                    import('../core/i18n.js').then(m => m.applyLanguageToDocument()).catch((e) => logCatch('settingsPanel', e));
                } catch (err) { logWarn('settingsPanel', err); }
            }

            /* 按模式显示/隐藏对应板块（带内联样式强力保障） */
            function showModeSection(mode) {
                const controls = appearanceControlsEl || (typeof document !== 'undefined' ? document.getElementById('lyricStyleControls') : null);
                if (!controls) return;
                controls.scrollTop = 0;
                const sections = controls.querySelectorAll('[data-mode-section]');
                sections.forEach(sec => {
                    if (sec.dataset.modeSection === mode) {
                        sec.classList.add('active');
                        sec.style.display = 'block';
                    } else {
                        sec.classList.remove('active');
                        sec.style.display = 'none';
                    }
                });
                try { syncWorkshopHeader(mode); } catch (e) { logCatch('settingsAppearance', e); }
                /* ★ 节内锚点（阶段 2 收尾）：锚点按"当前可见的模式区块"派生，
                   不在这里重算就会留着上一个模式的组标题。 */
                try { refreshSectionAnchors(); } catch (e) { logCatch('settingsAppearance', e); }
            }

                        /* ★ 绑定右侧控件事件 — 使用事件委托保障模式切换 100% 响应 */
            function bindAppearanceEvents() {
                const controls = appearanceControlsEl || (typeof document !== 'undefined' ? document.getElementById('lyricStyleControls') : null);
                if (!controls) return;

                /* 模式切换按钮委托监听（避免重复绑定，永久有效；rAF 合并连续快切，避免点击帧被 WebGL 编译阻塞） */
                if (!controls._hasModeDelegation) {
                    controls._hasModeDelegation = true;
                    let _workshopSwitchGen = 0;
                    let _workshopSwitchRaf = 0;
                    controls.addEventListener('click', (e) => {
                        const btn = e.target.closest('.appearance-mode-btn');
                        if (!btn) return;
                        const mode = btn.dataset.mode;
                        if (!mode) return;

                        // 1. 首帧即刻更新按钮高亮与右侧参数区块（< 4ms 响应，绝不卡手）
                        controls.querySelectorAll('.appearance-mode-btn').forEach(b => b.classList.remove('active'));
                        btn.classList.add('active');
                        showModeSection(mode);

                        // 2. 合并连续点击：下一帧再同步表单值并挂载预览引擎，跳过被迅速划过的中间模式
                        const gen = ++_workshopSwitchGen;
                        if (_workshopSwitchRaf) cancelAnimationFrame(_workshopSwitchRaf);
                        _workshopSwitchRaf = requestAnimationFrame(() => {
                            _workshopSwitchRaf = 0;
                            if (gen !== _workshopSwitchGen) return;
                            try { syncModeSectionValues(mode); } catch (err) { logCatch('settingsAppearance', err); }
                            try {
                                if (previewEngineInstance && typeof previewEngineInstance.setMode === 'function') {
                                    previewEngineInstance.setMode(mode);
                                }
                            } catch (err) {
                                logWarn('settingsPanel', '[PreviewEngine] setMode error:', err);
                            }
                        });
                    });
                }

                /* 滑块 — 使用 .setting-slider */
                controls.querySelectorAll('.setting-slider').forEach(slider => {
                    if (slider._hasAppEvent) return;
                    slider._hasAppEvent = true;
                    const varName = slider.dataset.var;
                    const isGlobal = slider.dataset.scope === 'global';
                    const valEl = slider.parentElement?.querySelector(`[data-val="${varName}"]`);
                    let _rAFpending = false;
                    let _lastVal = null;
                    slider.addEventListener('input', () => {
                        const val = parseFloat(slider.value);
                        _lastVal = val;
                        /* ★ 值显示立即更新（无开销） */
                        if (valEl) {
                            if (varName === 'fontSize') {
                                valEl.textContent = val.toFixed(2) + 'x';
                            } else if (varName === 'lyricSpringSpeed') {
                                valEl.textContent = val.toFixed(1);
                            } else {
                                const u = (valEl?.textContent || '').replace(/^-?[\d.]+/, '').trim() || '';
                                valEl.textContent = val + u;
                            }
                        }
                        /* ★ 预览引擎更新使用 rAF 节流，每帧最多一次 */
                        if (!_rAFpending) {
                            _rAFpending = true;
                            requestAnimationFrame(() => {
                                _rAFpending = false;
                                if (_lastVal === null) return;
                                if (previewEngineInstance) {
                                    if (isGlobal) previewEngineInstance.setGlobalVar(varName, _lastVal);
                                    else previewEngineInstance.setModeVar(varName, _lastVal);
                                }
                                if (varName === 'bgBlur' || varName === 'bgBrightness' || varName === 'swayAmp' || varName === 'swayDuration') {
                                    const curM = (previewEngineInstance && previewEngineInstance.currentMode) || currentViewMode;
                                    syncModeOverrideBadges(curM);
                                }
                            });
                        }
                    });
                });

                /* 按钮组 — 使用 .setting-btn */
                controls.querySelectorAll('.setting-btn-group .setting-btn[data-var]').forEach(btn => {
                    if (btn._hasAppEvent) return;
                    btn._hasAppEvent = true;
                    btn.addEventListener('click', () => {
                        const grp = btn.parentElement;
                        grp.querySelectorAll('.setting-btn').forEach(b => b.classList.remove('active'));
                        btn.classList.add('active');
                        const varName = btn.dataset.var, val = btn.dataset.val;
                        if (varName === 'fontSizeBtn') {
                            if (previewEngineInstance) previewEngineInstance.setModeVar('fontSize', parseInt(val));
                        } else {
                            if (previewEngineInstance) previewEngineInstance.setModeVar(varName, val);
                        }
                    });
                });

                /* 色块 — 由 210 的 document 级委托统一接管（2026-09-26）：
                   这里原先自己遍历 .setting-color-row 给每颗 .color-swatch 挂 click，
                   于是同一行上有两份平行处理器（另一份是 bindColorRow），且
                   hydrateColorRows 重灌 innerHTML 后节点级监听就没了。
                   写入目标与选中态现在都归 210 + 200 的 writeColorField。 */

                /* 开关 — 使用 .setting-toggle */
                controls.querySelectorAll('.setting-toggle[data-var]').forEach(toggle => {
                    if (toggle._hasAppEvent) return;
                    toggle._hasAppEvent = true;
                    toggle.addEventListener('click', () => {
                        toggle.classList.toggle('on');
                        const varName = toggle.dataset.var;
                        const isGlobal = toggle.dataset.scope === 'global';
                        const val = toggle.classList.contains('on');
                        if (previewEngineInstance) {
                            if (isGlobal) previewEngineInstance.setGlobalVar(varName, val);
                            else previewEngineInstance.setModeVar(varName, val);
                        }
                        if (varName === 'swayEnabled') {
                            const curM = (previewEngineInstance && previewEngineInstance.currentMode) || currentViewMode;
                            syncModeOverrideBadges(curM);
                        }
                    });
                });

                /* 独立背景与字体覆写 → 一键恢复跟随全局 */
                controls.querySelectorAll('[data-ws-reset-override]').forEach(resetBtn => {
                    if (resetBtn._hasWsReset) return;
                    resetBtn._hasWsReset = true;
                    resetBtn.addEventListener('click', () => {
                        const targetM = resetBtn.getAttribute('data-ws-reset-override');
                        if (!targetM) return;
                        const bg = (appSettings && appSettings.background) || DEFAULT_SETTINGS.background || {};
                        if (!appSettings.modeSettings) appSettings.modeSettings = {};
                        const ms = appSettings.modeSettings[targetM] || (appSettings.modeSettings[targetM] = {});
                        const ovTier = resetBtn.closest('[data-ws-override-mode]');
                        if (ovTier?.querySelector('[data-var="bgBlur"]')) {
                            ms.bgBlur = bg.blur ?? 60;
                            ms.bgBrightness = bg.brightness ?? 0.35;
                            ms.swayEnabled = bg.swayEnabled !== false;
                            ms.swayAmp = bg.swayAmp ?? 12;
                            ms.swayDuration = bg.swayDuration ?? 16;
                        }
                        ms.fontFamily = 'default';
                        if (previewEngineInstance && previewEngineInstance.modeVars && previewEngineInstance.modeVars[targetM]) {
                            const pmv = previewEngineInstance.modeVars[targetM];
                            if (ovTier?.querySelector('[data-var="bgBlur"]')) {
                                pmv.bgBlur = ms.bgBlur;
                                pmv.bgBrightness = ms.bgBrightness;
                                pmv.swayEnabled = ms.swayEnabled;
                                pmv.swayAmp = ms.swayAmp;
                                pmv.swayDuration = ms.swayDuration;
                            }
                            pmv.fontFamily = 'default';
                            if (previewEngineInstance.currentMode === targetM && typeof previewEngineInstance.setModeVar === 'function') {
                                previewEngineInstance.setModeVar('fontFamily', 'default');
                                if (typeof previewEngineInstance.applyModeVars === 'function') {
                                    previewEngineInstance.applyModeVars();
                                }
                            }
                        }
                        saveSettings();
                        applyBackgroundSettings();
                        applyModeSettings();
                        syncModeSectionValues(targetM);
                        syncModeOverrideBadges(targetM);
                        showSettingsHint('已恢复跟随全局设置');
                    });
                });

                /* 下拉 — 使用 .setting-dropdown[data-var]（2026-10-07 补）
                   ★ 这是一处**功能性缺口**，不是样式问题：此前这里只绑了滑杆/按钮组/开关，
                     而面板里的下拉分三套来源 —— `data-setting` 型由 220 绑、字体下拉由 215 绑、
                     **手写 `data-var` 型谁也没绑**。表现为：菜单能展开（220 挂了开合）、
                     点选项毫无反应，设置也写不进去（用户报障"设计分辨率/帧率没用"）。
                   ★ 开合刻意"只挂一次"（沿用 220 的 _ariaToggleBound 约定）：
                     220 已经遍历所有 .setting-dropdown 挂过触发器的开合，
                     这里再挂一份会与它互相 toggle 抵消（表现为点一下打不开）。 */
                controls.querySelectorAll('.setting-dropdown[data-var]').forEach(dd => {
                    if (dd.dataset.var === 'fontFamily' || dd.classList.contains('appearance-font-dropdown')) return;
                    const trigger = dd.querySelector('.setting-dropdown-trigger');
                    bindDropdownToggle(dd, trigger);
                    if (dd._hasAppEvent) return;
                    dd._hasAppEvent = true;
                    const varName = dd.dataset.var;
                    const isGlobal = dd.dataset.scope === 'global';
                    const items = [...dd.querySelectorAll('.setting-dropdown-item')];
                    items.forEach(item => {
                        if (item._hasAppEvent) return;
                        item._hasAppEvent = true;
                        item.addEventListener('click', () => {
                            items.forEach(i => i.classList.remove('selected'));
                            item.classList.add('selected');
                            if (trigger) trigger.textContent = item.textContent;
                            closeAllDropdowns(null);
                            const val = item.dataset.value;
                            if (previewEngineInstance) {
                                if (isGlobal) previewEngineInstance.setGlobalVar(varName, val);
                                else previewEngineInstance.setModeVar(varName, val);
                            }
                        });
                    });
                });

                /* 兼容原生字体下拉（若存在） */
                controls.querySelectorAll('.appearance-font-select[data-var="fontFamily"]').forEach(sel => {
                    if (sel._hasAppEvent) return;
                    sel._hasAppEvent = true;
                    sel.addEventListener('change', () => {
                        if (previewEngineInstance) previewEngineInstance.setModeVar('fontFamily', sel.value || 'inherit');
                        const curM = (previewEngineInstance && previewEngineInstance.currentMode) || currentViewMode;
                        syncModeOverrideBadges(curM);
                    });
                });

                /* 导入自定义字体按钮 */
                controls.querySelectorAll('.appearance-import-font-btn').forEach(btn => {
                    if (btn._hasAppEvent) return;
                    btn._hasAppEvent = true;
                    btn.addEventListener('click', () => {
                        const fileInput = document.createElement('input');
                        fileInput.type = 'file';
                        fileInput.accept = '.ttf,.otf,.woff,.woff2';
                        fileInput.style.display = 'none';
                        document.body.appendChild(fileInput);
                        fileInput.click();
                        fileInput.addEventListener('change', async (e) => {
                            const file = e.target.files[0];
                            if (!file) { fileInput.remove(); return; }
                            try {
                                const fontKey = await saveCustomFont(file);
                                if (fontKey && previewEngineInstance) {
                                    previewEngineInstance.setModeVar('fontFamily', fontKey);
                                    const curM = previewEngineInstance.currentMode || 'cover';
                                    syncModeSectionValues(curM);
                                } else if (fontKey) {
                                    const curM = currentViewMode || 'cover';
                                    syncModeOverrideBadges(curM);
                                }
                            } catch (err) {
                                logError('settingsPanel', '导入字体失败:', err);
                                showSettingsHint('导入字体失败');
                            }
                            fileInput.remove();
                        });
                    });
                });
            }

            /* ★ 同步全局主题色色块（两处行 #setAppearanceThemeColor 与 #setThemeColor 同频） */
            function syncGlobalThemeSwatches(color) {
                const targetColor = color || (appSettings.interface && appSettings.interface.themeColor) || '#E8BE6A';
                if (typeof document === 'undefined') return;
                syncColorRowActive('themeColor', null, targetColor);
            }

            /* ★ 同步模式板块的控件值为当前配置值 */
            function syncModeSectionValues(mode) {
                const controls = appearanceControlsEl || (typeof document !== 'undefined' ? document.getElementById('lyricStyleControls') : null);
                if (!controls) return;
                const targetMode = mode || (previewEngineInstance && previewEngineInstance.currentMode) || currentViewMode || 'cover';
                const mv = (previewEngineInstance && previewEngineInstance.modeVars && previewEngineInstance.modeVars[targetMode])
                    || (appSettings.modeSettings && appSettings.modeSettings[targetMode])
                    || (DEFAULT_SETTINGS.modeSettings && DEFAULT_SETTINGS.modeSettings[targetMode]) || {};

                // 同步全局主题色选择
                syncGlobalThemeSwatches();

                const section = controls.querySelector(`[data-mode-section="${targetMode}"]`);
                if (!section) return;
                section.querySelectorAll('.setting-slider').forEach(slider => {
                    const vn = slider.dataset.var;
                    if (mv[vn] !== undefined) {
                        slider.value = mv[vn];
                        const ve = slider.parentElement?.querySelector(`[data-val="${vn}"]`);
                        if (ve) {
                            /* ★ fontSize 现在是倍率，单位 'x' 而非 'px' */
                            if (vn === 'fontSize') {
                                ve.textContent = parseFloat(mv[vn]).toFixed(2) + 'x';
                            } else if (vn === 'lyricSpringSpeed') {
                                ve.textContent = parseFloat(mv[vn]).toFixed(1);
                            } else {
                                const u = (ve.textContent || '').replace(/^-?[\d.]+/, '').trim() || '';
                                ve.textContent = mv[vn] + u;
                            }
                        }
                    }
                });
                section.querySelectorAll('.setting-btn-group').forEach(grp => {
                    const btns = grp.querySelectorAll('.setting-btn[data-var]');
                    if (btns.length === 0) return;
                    const vn = btns[0].dataset.var;
                    let targetVal = mv[vn];
                    /* fontSizeBtn 已移除，fontSize 现在是倍率滑条 */
                    let matched = false;
                    btns.forEach(btn => {
                        const isMatch = String(btn.dataset.val) === String(targetVal);
                        btn.classList.toggle('active', isMatch);
                        if (isMatch) matched = true;
                    });
                    if (!matched && btns.length > 0) {
                        btns[0].classList.add('active');
                    }
                });
                /* 下拉的回显：走统一 syncDropdownSelection 原语 */
                section.querySelectorAll('.setting-dropdown[data-var]').forEach(dd => {
                    const vn = dd.dataset.var;
                    if (vn === 'fontFamily' || dd.classList.contains('appearance-font-dropdown')) return;
                    const val = mv[vn];
                    if (val === undefined || val === null) return;
                    syncDropdownSelection(dd, val);
                });

                section.querySelectorAll('.setting-color-row[data-var]').forEach(row => {
                    const vn = row.dataset.var;
                    if (vn && mv[vn] !== undefined) syncColorRowActive(vn, targetMode, mv[vn]);
                });
                section.querySelectorAll('.setting-toggle[data-var]').forEach(tg => {
                    const vn = tg.dataset.var;
                    if (mv[vn] !== undefined) tg.classList.toggle('on', !!mv[vn]);
                });

                // 同步毛玻璃字体下拉菜单状态
                section.querySelectorAll('.appearance-font-dropdown, .setting-dropdown[data-var="fontFamily"]').forEach(dd => {
                    const varName = dd.dataset.var || 'fontFamily';
                    const targetVal = normalizeFontKey(mv[varName]);
                    syncDropdownSelection(dd, targetVal, null, { fallbackFirst: true });
                    const trigger = dd.querySelector('.setting-dropdown-trigger');
                    if (trigger) trigger.removeAttribute('title');
                });

                section.querySelectorAll('.appearance-font-select[data-var="fontFamily"]').forEach(sel => {
                    if (mv.fontFamily) sel.value = mv.fontFamily;
                });
                try { syncModeOverrideBadges(targetMode); } catch (e) { logCatch('settingsAppearance', e); }
            }
            
/* 启动时从 IndexedDB 加载缓存到内存 */
            async function loadAiCacheFromDB() {
                const all = await aiCacheGetAll();
                let count = 0;
                for (const [key, data] of Object.entries(all)) {
                    aiThemeCache[key] = data;
                    count++;
                }
                if (count > 0) logInfo('settingsPanel', `AI 缓存已从 IndexedDB 加载 ${count} 条`);
                /* 更新 UI 显示缓存数量 */
                const cacheInfoEl = typeof document !== 'undefined' ? document.getElementById('aiCacheInfo') : null;
                if (cacheInfoEl) cacheInfoEl.textContent = `已缓存 ${count} 首歌曲的分析结果`;
            }
/* 启动时加载 AI 缓存（函数定义在 initSettingsPanel 内部，必须在定义后调用） */
            loadAiCacheFromDB();

/* ========== 对外导出（供 200-settings-panel.js 使用） ========== */
export {
    applyLyricSetting,
    applySharedSetting,
    buildAppearanceControls,
    showModeSection,
    bindAppearanceEvents,
    syncGlobalThemeSwatches,
    syncModeSectionValues,
    loadAiCacheFromDB,
};
