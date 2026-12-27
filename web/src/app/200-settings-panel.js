/* ============================================================
 * 200-settings-panel.js — 由 src/app.js 拆分自动生成（split_app.js）
 * 来源区间: 原第 9260-12644 行 | 单元数: 4
 * 参照源 web/src/app.js 已删除（拆分完成，勿按旧行号定位）；仅改分片
 * ============================================================ */
import Aria from './000-aria-ns.js';
import { AI_PROVIDERS, EQ_STORAGE_KEY, FAV_STORAGE_KEY, FONT_DB_NAME, PLAYLIST_STORAGE_KEY, SETTINGS_STORAGE_KEY } from '../config/constants.js';
import { DEFAULT_SETTINGS, DEFAULT_SHORTCUTS } from '../config/defaults.js';
import PreviewEngine from '../core/previewEngine.js';
import { audio, renderLyrics } from './20-lyrics-render.js';
import { searchResultsEl } from './30-dom-refs.js';
import { wcApplyLerpToTween, wcLerpToDuration } from './55-wc-tuning.js';
import { layoutWordCloud } from './56-playback-misc.js';
import { notifyLyricWaveConfigChanged } from './57-wordcloud-camera.js';
import { applyPreservesPitch, practiceRateOf, setPracticeMode, setPracticeRate } from './85-rate-download.js';
import { PRACTICE_MAX, PRACTICE_MIN, PRACTICE_STEP, formatPracticeRate } from '../core/practiceRate.js';
import { applyAutoEqText, applyChannelMode, applyLoudnessNorm, applySpatialAudio, applyVirtualStage, ensureAudioGraph, initEqAudioGraph, openEqPanel } from './90-eq.js';
import { getFavorites } from './120-search-results.js';
import { getPlaylists } from './130-playlists.js';
import { saveSettings } from './180-boot-config.js';
import { perCharSynthesisWanted } from '../config/wordPerChar.js';
import { stripSyntheticWords } from '../parsers/wordTiming.js';
import { applyBackgroundSettings, applyModeSettings, applyThemeColor } from './190-settings-fontsize.js';
import { applyFontFamily, applyFontWeight, applyGlassStrength, hydrateColorRows, setColorSwatchChannel, syncColorRowActive } from './210-color-multilang.js';
import { buildAdvancedFontUI, initFontUploadBindings, refreshFontDropdown, renderFontManagerUI } from './215-multilang-fonts.js';
import { downloadJSON, importData, initCustomDropdowns, initPerformanceSettings, initShortcutRecording, refreshSettingsUI, refreshShortcutUI, showSettingsHint } from './220-shortcuts-viewmode.js';
import { initSelfhostSection } from './selfhost-settings.js';
import { logInfo, logWarn, logCatch } from '../services/log.js';
import { applyLyricSetting, buildAppearanceControls, syncGlobalThemeSwatches, syncModeSectionValues, loadAiCacheFromDB } from './202-settings-appearance.js';
import { initSettingsAI } from './201-settings-ai.js'; // AI 域平铺绑定入口（initSettingsPanel 调用）
import { initNowPlayingSettings } from './232-nowplaying-follow.js'; // Now Playing 接管配置绑定（initSettingsMisc 调用；232→175→180→200 属既有分片环，运行时才解引用）
import { renderSettingsNav, refreshSectionAnchors, resolveSettingsTab } from '../config/settingsNav.js'; // 设置声明式导航（分组侧栏唯一事实源）+ 节内锚点 + 历史别名映射
import { loadGalleryPrefs, saveGalleryPrefs } from '../core/playlistGallery.js';
import { renderSettingsBody, notifyTabShow } from '../ui/settingsRenderer.js';
import { conceal } from '../utils/motion.js'; // 分区交叉退场：演完才 display:none
import { resetWordUpgradeTracker } from './293-word-upgrade.js'; // 开关联动后让当前这首歌重新走一次逐字升级

/* 歌词三色字段：全局作用域色板行的写入目标（appSettings.lyrics.*） */
const LYRIC_COLOR_FIELDS = ['highlightColor', 'highlightInactiveColor', 'inactiveColor'];

/* ========== 全局选项卡与模式切换引擎 ========== */

/* ★ 预览收口（2026-10-03）：设置面板的**每一条**退出路径都必须走它。
   此前只有「点关闭按钮」调了 _hideAllPvPreviewContainers；ESC / 点遮罩 /
   切到别的 Tab / 打开 OOBE 四条路都只把 isPlaying 置 false —— 而诗镜(verse)/
   维度这类走 VisualizerManager 的预览**根本没被暂停**（previewEngine.stop()
   里调 visManager.stop() 一直抛异常，见 VisualizerManager 新增的 stop()）。
   于是关闭设置后它们仍在隐藏的 overlay 后面满帧渲染、烧 GPU 与帧预算。 */
function pausePreview(force = false) {
    if (!previewEngineInstance) return;
    /* 若共享 #appearancePanel 正挂载在打开的「视觉工坊」里，关闭设置或切设置页签不得误杀工坊实时预览 */
    if (!force && typeof document !== 'undefined') {
        const studioOv = document.getElementById('ariaStudioOverlay');
        const mount = document.getElementById('ariaStudioWorkshopMount');
        const panel = document.getElementById('appearancePanel');
        if (studioOv && studioOv.classList.contains('visible') && mount && panel && mount.contains(panel)) {
            return;
        }
    }
    if (typeof previewEngineInstance.suspendPreviews === 'function') {
        try { previewEngineInstance.suspendPreviews(); } catch (e) { logCatch('settingsPanel', e); }
        return;
    }
    previewEngineInstance.isPlaying = false;
    try { previewEngineInstance.updatePlayIcon(); } catch (e) { logCatch('settingsPanel', e); }
}

let _settingsPanelInited = false;

function initSettingsPanel() {
            if (_settingsPanelInited) return;
            _settingsPanelInited = true;
            /* ★ 预设色块的写入通道：函数体第一句就注册（read/writeColorField 是下面
               的函数声明，靠提升可见）。放最前面是因为再往下 initCustomDropdowns()
               与 buildAppearanceControls() 没包 try，一旦抛错就会连带整块设置面板失效，
               色块不能跟着一起变哑。210 里那一颗 document 级委托是唯一的点击入口。 */
            setColorSwatchChannel({ read: readColorField, write: writeColorField });

            const overlay = typeof document !== 'undefined' ? document.getElementById('settingsOverlay') : null;
            const openBtn = typeof document !== 'undefined' ? document.getElementById('openSettingsBtn') : null;
            const closeBtn = typeof document !== 'undefined' ? document.getElementById('settingsCloseBtn') : null;
            const tabsEl = typeof document !== 'undefined' ? document.getElementById('settingsTabs') : null;
            const bodyEl = typeof document !== 'undefined' ? document.getElementById('settingsBody') : null;
            const panel = typeof document !== 'undefined' ? document.getElementById('settingsPanel') : null;

            /* ★ 由声明式 Schema + settingsRegistry 唯一事实源渲染全部 10 节 DOM + 色板水合 */
            if (bodyEl) {
                try {
                    const initMode = (typeof currentViewMode !== 'undefined' && currentViewMode) ? currentViewMode : 'cover';
                    renderSettingsBody(bodyEl, { initialTab: 'interface', initialMode: initMode });
                    hydrateColorRows(bodyEl);
                } catch (e) {
                    logWarn('settingsPanel', 'renderSettingsBody:', e);
                }
            }

            /* ★ 声明式导航侧栏（settingsNav.js 唯一事实源）：渲染分组导航 +
               事件委托——替换原 13 份复制粘贴的内联 onclick。点击仍走
               window.switchSettingsTab（唯一收敛的切换函数，副作用全保留）。 */
            if (tabsEl && tabsEl.dataset.navReady !== '1') {
                tabsEl.dataset.navReady = '1';
                try { renderSettingsNav(tabsEl); } catch (e) { logWarn('settingsPanel', 'renderSettingsNav:', e); }
                tabsEl.addEventListener('click', (ev) => {
                    const btn = ev.target.closest('.settings-tab');
                    if (btn && window.switchSettingsTab) {
                        window.switchSettingsTab(btn.dataset.tab);
                        /* ★ 小项深搜跳转：有搜索词时滚到该节首个命中行并闪烁高亮 */
                        try {
                            const q = (tabsEl.querySelector('#settingsNavSearch') || {}).value || '';
                            if (q.trim().length >= 2 && bodyEl) {
                                setTimeout(() => {
                                    const first = bodyEl.querySelector('.settings-section.active .settings-hit');
                                    if (first) {
                                        let fold = first.closest('details');
                                        while (fold) {
                                            fold.open = true;
                                            fold = fold.parentElement ? fold.parentElement.closest('details') : null;
                                        }
                                        first.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                        first.classList.add('settings-flash');
                                        setTimeout(() => first.classList.remove('settings-flash'), 1600);
                                    }
                                }, 60);
                            }
                        } catch (e) { logWarn('settingsPanel', 'deep-search jump:', e); }
                    }
                });
            }

            let _customDropdownsInited = false;
            let _previewBootTimer = 0;
            let _refreshUiTimer = 0;
            const cancelDeferredPreviewBoot = () => {
                if (_previewBootTimer) {
                    clearTimeout(_previewBootTimer);
                    _previewBootTimer = 0;
                }
                if (_refreshUiTimer) {
                    clearTimeout(_refreshUiTimer);
                    _refreshUiTimer = 0;
                }
            };
            const flushDeferredSettingsRefresh = () => {
                if (!_refreshUiTimer) return;
                clearTimeout(_refreshUiTimer);
                _refreshUiTimer = 0;
                if (!overlay.classList.contains('visible')) return;
                try { refreshSettingsUI(); } catch (e) { logCatch('settingsPanel', e); }
            };
            panel?.addEventListener('pointerdown', flushDeferredSettingsRefresh, { passive: true, capture: true });
            /* 打开/关闭 */
            openBtn?.addEventListener('click', () => {
                overlay.classList.add('visible');
                const activeTab = resolveSettingsTab(tabsEl?.querySelector('.settings-tab.active')?.dataset?.tab || 'interface');
                if (!panel.classList.contains('fullscreen-mode')) panel.classList.add('fullscreen-mode');
                if (bodyEl) {
                    bodyEl.querySelectorAll('.settings-section').forEach(s => {
                        const isAct = s.dataset.section === activeTab;
                        if (isAct) {
                            if (!s.classList.contains('active')) s.classList.add('active');
                            const wantDisp = (activeTab === 'appearance') ? 'flex' : 'block';
                            if (s.style.display !== wantDisp) s.style.display = wantDisp;
                        } else {
                            if (s.classList.contains('active')) s.classList.remove('active');
                            if (s.style.display !== 'none') s.style.display = 'none';
                        }
                    });
                }

                if (!_customDropdownsInited) {
                    _customDropdownsInited = true;
                    initCustomDropdowns();
                }
                /* ★ 切页流畅度：首帧立刻启动设置面板入场过渡；轻量页签同步放下一帧，
                   全量 9 页签控件巡检 refreshSettingsUI() 延至 150ms 后（若提前点击则立即触发），
                   重型迷你预览引擎延至 210ms 后启动，彻底消灭打开设置首帧 33ms 掉帧 */
                const bootActiveTab = () => {
                    if (!overlay.classList.contains('visible')) return;
                    try { syncModQuickCard(); } catch (e) { logCatch('settingsPanel', e); }
                    try { syncGalleryDefaultControls(); } catch (e) { logCatch('settingsPanel', e); }
                    try { notifyTabShow(activeTab); } catch (e) { logCatch('settingsPanel', e); }
                };
                if (typeof requestAnimationFrame === 'function') {
                    requestAnimationFrame(bootActiveTab);
                } else {
                    bootActiveTab();
                }
                cancelDeferredPreviewBoot();
                _refreshUiTimer = window.setTimeout(() => {
                    _refreshUiTimer = 0;
                    if (!overlay.classList.contains('visible')) return;
                    try { refreshSettingsUI(); } catch (e) { logCatch('settingsPanel', e); }
                }, 150);
                if (activeTab === 'appearance') {
                    _previewBootTimer = window.setTimeout(() => {
                        _previewBootTimer = 0;
                        if (!overlay.classList.contains('visible')) return;
                        const curTab = tabsEl?.querySelector('.settings-tab.active')?.dataset?.tab || 'appearance';
                        if (curTab === 'appearance') {
                            try { initPreviewEngine(); } catch (e) { logWarn('settingsPanel', e); }
                        }
                    }, 210);
                }
            });
            closeBtn?.addEventListener('click', () => {
                cancelDeferredPreviewBoot();
                overlay.classList.remove('visible');
                /* 关闭时暂停预览引擎（全部退出路径统一收口，见 pausePreview） */
                pausePreview();
            });
            if (typeof window !== 'undefined') {
                window.addEventListener('aria:settings-close', () => {
                    cancelDeferredPreviewBoot();
                    pausePreview();
                });
            }

            /* ★ 重新打开新手引导向导 (OOBE) 事件绑定 */
            const triggerOobe = () => {
                if (overlay) overlay.classList.remove('visible');
                pausePreview();
                if (typeof window.showAriaOobe === 'function') {
                    window.showAriaOobe(true);
                }
            };
            document.getElementById('btnOpenOobeGuide2')?.addEventListener('click', triggerOobe);

            /* 点击遮罩关闭 */
            overlay?.addEventListener('click', (e) => {
                if (e.target === overlay) {
                    overlay.classList.remove('visible');
                    pausePreview();
                }
            });
            /* ESC 关闭 */
            if (typeof document !== "undefined") document.addEventListener('keydown', (e) => {
                if (e.key !== 'Escape' || e.defaultPrevented || !overlay.classList.contains('visible')) return;
                /* 顶层还有更高浮层（如自定义取色器/对话框）开着时，ESC 只关最顶层 */
                if (document.querySelector('.color-picker-overlay.visible, .lyric-source-overlay.visible, .ai-models-overlay.visible, .view-mode-overlay.visible, .search-overlay.visible, .aria-dialog-overlay')) return;
                overlay.classList.remove('visible');
                pausePreview();
            });

            /* 设置选项卡的点击委托只留上面 navReady 那一份（同一个 tabsEl 上曾挂着第二个
               平行处理器，一次点击跑两遍 switchSettingsTab：第二遍会把正在淡出的
               分区立刻拍成 display:none，交叉退场就没了。i18n 已并入 switchSettingsTab）。 */

            /* 初始化自定义下拉与外观控件（appearanceControlsEl 已随外观域迁至 202-settings-appearance.js） */
            _customDropdownsInited = true;
            initCustomDropdowns();
            buildAppearanceControls();
            /* ★ i18n 静态文本应用（2026-09-22）：声明式词表扫描兜底，
               面板首次渲染后立即按当前语言出英文 */
            try {
                import('../core/i18n.js').then(m => m.applyLanguageToDocument()).catch((e) => logCatch('settingsPanel', e));
            } catch(e) { logWarn('settingsPanel', e); }
            /* ★ AI 域平铺绑定入口（原模块加载即执行，收敛为函数后在此调用一次，等价于原加载时机后的首次初始化） */
            try { initSettingsAI(); } catch(e) { logWarn('settingsPanel', 'initSettingsAI:', e); }
            try { loadAiCacheFromDB(); } catch (e) { logCatch('settingsPanel', e); }


                        /* ★ 初始化外观设置 PreviewEngine + 右侧控件 */
            function ensureAppearanceControlsBuilt(mode) {
                const host = typeof document !== 'undefined' ? document.getElementById('lyricStyleControls') : null;
                if (!host || !host.children.length) {
                    buildAppearanceControls();
                } else if (mode) {
                    try { syncModeSectionValues(mode); } catch (e) { logCatch('settingsPanel', e); }
                }
            }

            function initPreviewEngine(preferredMode) {
                const activeMode = preferredMode || (previewEngineInstance && previewEngineInstance.currentMode) || currentViewMode || 'cover';
                if (previewEngineInstance) {
                    // 面板休眠期间，舞台的滑块或预设可能已改写各模式参数。
                    for (const [key, vars] of Object.entries(previewEngineInstance.modeVars || {})) {
                        const saved = appSettings.modeSettings?.[key];
                        if (!vars || !saved) continue;
                        for (const field of Object.keys(vars)) {
                            if (saved[field] !== undefined) vars[field] = saved[field];
                        }
                    }
                    /* 已存在：恢复播放 + 设置激活模式 + 仅同步值（不销毁重建整个视觉工坊 DOM）。
                       ★ 2026-09-27：改用 start()（内含 cancelAnimationFrame 防重链）。 */
                    try { previewEngineInstance.setMode(activeMode); } catch (e) { logCatch('settingsPanel', e); }
                    previewEngineInstance.start();
                    ensureAppearanceControlsBuilt(activeMode);
                    return;
                }
                const container = typeof document !== 'undefined' ? document.getElementById('lyricPreviewContainer') : null;
                if (!container || typeof PreviewEngine === 'undefined') {
                    logWarn('settingsPanel', 'PreviewEngine 未加载');
                    ensureAppearanceControlsBuilt(activeMode);
                    return;
                }
                previewEngineInstance = new PreviewEngine(container, appSettings);
                previewEngineInstance.currentMode = activeMode;
                /* ★ 设置变更回调 — 同步到主播放器 appSettings 并调用 apply 函数 */
                previewEngineInstance.onSettingChange = function(name, value, mode) {
                    syncPreviewToMain(name, value, mode);
                };
                /* ★ 若控件面板尚未构建则补建，否则仅刷新值，避免每次打开设置重排整棵外观 DOM */
                ensureAppearanceControlsBuilt(activeMode);
                previewEngineInstance.init().then(() => {
                    logInfo('settingsPanel', 'PreviewEngine 初始化完成');
                    const curMode = document.querySelector('#lyricStyleControls .appearance-mode-btn.active')?.dataset?.mode || activeMode;
                    if (previewEngineInstance) {
                        const isCustomPreview = curMode === 'pv' || curMode === 'tempera' || curMode === 'tunnel'
                            || Boolean(previewEngineInstance.visManager && previewEngineInstance.visManager.has(curMode));
                        if (
                            previewEngineInstance.currentMode !== curMode
                            || (!isCustomPreview && (!previewEngineInstance.lineElements || previewEngineInstance.lineElements.length === 0))
                        ) {
                            try { previewEngineInstance.setMode(curMode); } catch (e) { logCatch('settingsPanel', e); }
                        } else {
                            try {
                                previewEngineInstance.applyAllVars();
                                if (curMode === 'flyin') previewEngineInstance.flyinAutoScaleFont();
                            } catch (e) { logCatch('settingsPanel', e); }
                        }
                        /* ★ init 完成后仅同步控件值（无需销毁重建全部视觉工坊控件） */
                        try { ensureAppearanceControlsBuilt(curMode); } catch (e) { logCatch('settingsPanel', e); }
                    }
                }).catch((e) => {
                    logWarn('settingsPanel', 'PreviewEngine.init catch:', e);
                });
            }

            /* ★ 注册全局外观模式切换函数（在 initSettingsPanel 闭包内，可访问 previewEngineInstance） */
            window.__previewEngine = () => previewEngineInstance;
            window.switchAppearanceMode = function(mode) {
                if (!mode) return;
                logInfo('settingsPanel', '[switchAppearanceMode] mode=', mode, '| previewEngineInstance=', previewEngineInstance);
                // 同步右侧面板的数值
                try { syncModeSectionValues(mode); } catch(e) { logWarn('settingsPanel', '[SAM] syncModeSectionValues error:', e); }
                // 通知左侧预览引擎切换模式
                if (previewEngineInstance && typeof previewEngineInstance.setMode === 'function') {
                    try {
                        previewEngineInstance.setMode(mode);
                        logInfo('settingsPanel', '[switchAppearanceMode] setMode done, currentMode=', previewEngineInstance.currentMode);
                    } catch(err) {
                        logWarn('settingsPanel', '[PreviewEngine] setMode error:', err);
                    }
                } else {
                    logWarn('settingsPanel', '[switchAppearanceMode] previewEngineInstance NOT ready:', previewEngineInstance);
                }
                /* ★ 节内锚点（阶段 2 收尾）：模式分栏换了，锚点列表必须跟着换 ——
                   调用方（模式卡片/按钮的内联 onclick）在调本函数之前已经切好了
                   显示态，所以这里派生到的就是新模式区块的组标题。 */
                try { refreshSectionAnchors(); } catch (e) { logCatch('settingsPanel', e); }
            };

            /* ★ 注册全局主设置 Tab 切换函数（唯一生效版本；显隐切换收敛于此，
               供程序化跳转（如 130-playlists → selfhost 登录引导）与 onclick 共用） */
            Aria.workshopHost = {
                getPanel: () => (typeof document !== 'undefined' ? document.getElementById('appearancePanel') : null),
                activate(targetMode) {
                    const m = targetMode || (previewEngineInstance && previewEngineInstance.currentMode) || currentViewMode || 'cover';
                    const controls = document.getElementById('lyricStyleControls');
                    if (controls && m) {
                        controls.querySelectorAll('.appearance-mode-btn').forEach((b) => {
                            b.classList.toggle('active', b.getAttribute('data-mode') === m);
                        });
                        controls.querySelectorAll('[data-mode-section]').forEach((s) => {
                            const hit = s.getAttribute('data-mode-section') === m;
                            s.classList.toggle('active', hit);
                            /** @type {HTMLElement} */ (s).style.setProperty('display', hit ? 'block' : 'none', 'important');
                        });
                    }
                    try { initPreviewEngine(m); } catch (e) { logWarn('settingsPanel', e); }
                    try { notifyTabShow('appearance'); } catch (e) { logCatch('settingsPanel', e); }
                    try { syncModeSectionValues(m); } catch (e) { logCatch('settingsPanel', e); }
                    try { refreshSectionAnchors(); } catch (e) { logCatch('settingsPanel', e); }
                },
                pause() {
                    pausePreview(true);
                },
                currentMode() {
                    const activeBtn = typeof document !== 'undefined'
                        ? document.querySelector('#lyricStyleControls .appearance-mode-btn.active')
                        : null;
                    return activeBtn?.getAttribute('data-mode')
                        || (previewEngineInstance && previewEngineInstance.currentMode)
                        || currentViewMode
                        || 'cover';
                },
            };

            window.switchSettingsTab = function(rawTabName) {
                if (!rawTabName) return;
                const tabName = resolveSettingsTab(rawTabName);
                /* 视觉工坊已统一迁至侧栏一级工作区，所有旧入口自动跳转至唯一工坊 */
                if (tabName === 'appearance' && Aria.commands?.nav?.openStudio) {
                    Aria.commands.nav.openStudio();
                    return;
                }
                const tabsEl = typeof document !== 'undefined' ? document.getElementById('settingsTabs') : null;
                const bodyEl = typeof document !== 'undefined' ? document.getElementById('settingsBody') : null;
                const panelEl = typeof document !== 'undefined' ? document.getElementById('settingsPanel') : null;
                if (panelEl) panelEl.classList.add('fullscreen-mode');
                if (tabsEl) {
                    tabsEl.querySelectorAll('.settings-tab').forEach(t => {
                        const isActive = t.dataset.tab === tabName;
                        t.classList.toggle('active', isActive);
                        if (isActive && typeof t.scrollIntoView === 'function') {
                            try { t.scrollIntoView({ inline: 'center', block: 'nearest' }); } catch (e) { logCatch('settingsPanel', e); }
                        }
                    });
                }
                if (bodyEl) {
                    /* 交叉替换：新分区立刻显示（下面的副作用也照旧同步跑），
                       旧分区先脱流淡出、演完再 display:none——见 motion.css .is-leaving。
                       连点时多个分区可能同时在退，各自一条 conceal，互不影响。 */
                    const next = bodyEl.querySelector('.settings-section[data-section="' + CSS.escape(tabName) + '"]');
                    const prev = bodyEl.querySelector('.settings-section.active');
                    const leaving = (prev && next && prev !== next) ? prev : null;
                    if (next && next.classList.contains('is-leaving')) {
                        /* 又切回正在退的那个：作废它的退场回调，否则会被藏掉 */
                        next.classList.remove('is-leaving');
                        if (next.__ariaConceal) next.__ariaConceal.superseded = true;
                    }
                    if (leaving) leaving.classList.replace('active', 'is-leaving');
                    bodyEl.querySelectorAll('.settings-section').forEach(s => {
                        if (s.dataset.section === tabName) {
                            s.classList.add('active');
                            s.style.setProperty('display', (tabName === 'appearance') ? 'flex' : 'block', 'important');
                        } else if (s !== leaving) {
                            s.classList.remove('active');
                            s.style.setProperty('display', 'none', 'important');
                        }
                    });
                    if (leaving) {
                        conceal(leaving, {
                            onHidden: () => {
                                leaving.style.setProperty('display', 'none', 'important');
                                leaving.classList.remove('is-leaving');
                            }
                        });
                    }
                    bodyEl.scrollTop = 0;
                }
                if (tabName === 'appearance') {
                    const activeMode = (previewEngineInstance && previewEngineInstance.currentMode) || currentViewMode || 'cover';
                    try { initPreviewEngine(); } catch(e) { logWarn('settingsPanel', e); }
                    try { ensureAppearanceControlsBuilt(activeMode); } catch(e) { logWarn('settingsPanel', e); }
                } else {
                    /* ★ 离开外观页同样要停掉预览引擎（此前只置 isPlaying=false，
                       诗镜/维度这类 VisualizerManager 预览会继续满帧跑） */
                    pausePreview();
                    try { refreshSettingsUI(); } catch (e) { logCatch('settingsPanel', e); }
                    if (tabName === 'selfhost') {
                        try { initSelfhostSection(); } catch(e) { logWarn('settingsPanel', e); }
                        const npFold = document.getElementById('nowPlayingFold');
                        if (npFold && appSettings.nowPlaying && appSettings.nowPlaying.enabled) npFold.open = true;
                    }
                    if (tabName === 'interface') {
                        try { syncModQuickCard(); } catch (e) { logCatch('settingsPanel', e); }
                        try { syncGalleryDefaultControls(); } catch (e) { logCatch('settingsPanel', e); }
                    }
                    if (tabName === 'lyrics') {
                        try { renderFontManagerUI(); } catch (e) { logCatch('settingsPanel', e); }
                        try { buildAdvancedFontUI(); } catch (e) { logCatch('settingsPanel', e); }
                        try { initFontUploadBindings(); } catch (e) { logCatch('settingsPanel', e); }
                        try { refreshFontDropdown(); } catch (e) { logCatch('settingsPanel', e); }
                        if (rawTabName === 'fonts') {
                            setTimeout(() => {
                                document.getElementById('fontsGroupAnchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                            }, 60);
                        }
                    }
                    if (tabName === 'ai') {
                        try { loadAiCacheFromDB(); } catch (e) { logCatch('settingsPanel', e); }
                        try { syncAiConnDetailsState(); } catch (e) { logCatch('settingsPanel', e); }
                    }
                }
                try { notifyTabShow(tabName); } catch (e) { logCatch('settingsPanel', e); }
                /* ★ 语言包应用：中文模式下 DOM 原文即中文，跳过全文档扫描，避免每次切设置页卡顿 */
                const isNonZh = Boolean(globalThis.AriaI18n && globalThis.AriaI18n.getLanguage && globalThis.AriaI18n.getLanguage() !== 'zh-CN');
                let langDone;
                if (isNonZh) {
                    try {
                        langDone = import('../core/i18n.js').then(mi => mi.applyLanguageToDocument()).catch((e) => logCatch('settingsPanel', e));
                    } catch (e) { logWarn('settingsPanel', e); }
                }
                /* ★ 节内锚点（阶段 2 收尾）：推迟到下一帧派生，避免与切页 DOM/下拉重建同帧争抢布局 */
                const scheduleAnchors = () => {
                    try { refreshSectionAnchors(); } catch (e) { logCatch('settingsPanel', e); }
                };
                if (typeof requestAnimationFrame === 'function') requestAnimationFrame(scheduleAnchors);
                else scheduleAnchors();
                if (langDone) {
                    Promise.resolve(langDone).finally(scheduleAnchors);
                }
            };

            /* ============================================================
               预设色块（.color-swatch）的读写目标 —— 210 的点击委托调这里。
               字段名一律来自行的 data-var（约束 22 的唯一登记字段）；
               行在 [data-mode-section] 里 → 写 appSettings.modeSettings[mode].<field>，
               否则写全局：歌词三色 → appSettings.lyrics.*，themeColor → interface.themeColor。
               解析不出的字段抛错，由 210 统一 logCatch（约束 9：不得静默）。
               ============================================================ */
            function readColorField(field, mode) {
                if (mode) {
                    const ms = (appSettings.modeSettings || {})[mode] || {};
                    if (ms[field] !== undefined && ms[field] !== null) return String(ms[field]);
                    const d = (DEFAULT_SETTINGS.modeSettings || {})[mode] || {};
                    return d[field] !== undefined ? String(d[field]) : '';
                }
                if (field === 'themeColor') return String((appSettings.interface || {}).themeColor || '');
                if (LYRIC_COLOR_FIELDS.includes(field)) return String((appSettings.lyrics || {})[field] || '');
                return '';
            }

            function writeColorField(field, mode, value) {
                if (mode) {
                    const eng = (typeof previewEngineInstance !== 'undefined' && previewEngineInstance) ? previewEngineInstance : null;
                    if (eng && eng.currentMode === mode && eng.modeVars && eng.modeVars[mode]) {
                        /* 预览引擎正跑这一模式：整条既有链路照走
                           （modeVars → 预览重绘 → onSettingChange → syncPreviewToMain） */
                        eng.setModeVar(field, value);
                    } else {
                        /* 引擎没这一模式的槽位（如 letterpress/neon 未登记进 modeVars）或尚未创建：
                           旧实现到这里就静默 return，那一行的色板点了完全没反应。
                           下面直接落到同一份 syncPreviewToMain，槽位存在才顺手同步预览值。 */
                        if (eng && eng.modeVars && eng.modeVars[mode]) eng.modeVars[mode][field] = value;
                        syncPreviewToMain(field, value, mode);
                    }
                    return;
                }
                if (field === 'themeColor') {
                    appSettings.interface.themeColor = value;
                    if (appSettings.modeSettings) {
                        Object.keys(appSettings.modeSettings).forEach(m => {
                            appSettings.modeSettings[m].themeColor = value;
                        });
                    }
                    applyThemeColor(value);
                    syncGlobalThemeSwatches(value);
                    syncColorRowActive('themeColor', null, value);
                    /* ★ 同步 PreviewEngine 全局与各模式主题色（silent=true 防止回流死循环） */
                    if (typeof previewEngineInstance !== 'undefined' && previewEngineInstance && typeof previewEngineInstance.setGlobalVar === 'function') {
                        previewEngineInstance.setGlobalVar('themeColor', value, true);
                    }
                    saveSettings();
                    return;
                }
                if (LYRIC_COLOR_FIELDS.includes(field)) {
                    /* applyLyricSetting 就是「写 appSettings.lyrics.<field> + applyHighlightColor」
                       的既有路径（202），不再抄第二份 */
                    applyLyricSetting(field, value);
                    saveSettings();
                    return;
                }
                throw new Error('未知的颜色字段/作用域: ' + field + '（mode=' + (mode || 'global') + '）');
            }

            /* ★ 预览设置 → 主播放器同步映射（每种视图模式完全独立隔离存储） */
            function syncPreviewToMain(name, value, mode) {
                try {
                    if (!appSettings.modeSettings) appSettings.modeSettings = { cover:{}, lyrics:{}, flyin:{}, wordcloud:{}, pv:{} };
                    if (!appSettings.modeSettings[mode]) appSettings.modeSettings[mode] = {};
                    
                    /* ★ 全局共享设置 — 同时写入对应全局配置并立即应用 */
                    if (name === 'glassStrength') {
                        appSettings.interface.glassStrength = parseInt(value);
                        applyGlassStrength(appSettings.interface.glassStrength);
                    } else if (name === 'themeColor') {
                        /* ★ 主题色必须保存到 interface.themeColor 与全部模式，并同步全部色板行 */
                        appSettings.interface.themeColor = value;
                        Object.keys(appSettings.modeSettings).forEach(m => {
                            if (appSettings.modeSettings[m]) appSettings.modeSettings[m].themeColor = value;
                        });
                        applyThemeColor(value);
                        syncGlobalThemeSwatches(value);
                        syncColorRowActive('themeColor', null, value);
                    } else if (name === 'bgBlur' || name === 'bgBrightness' || name === 'swayEnabled' || name === 'swayAmp' || name === 'swayDuration') {
                        /* 模式独立背景覆写仅落盘 modeSettings[mode]，禁止回写污染全局 appSettings.background.* */
                        const parsed = name === 'swayEnabled'
                            ? Boolean(value)
                            : (name === 'bgBrightness' ? parseFloat(value) : parseInt(value));
                        appSettings.modeSettings[mode][name] = parsed;
                        const pc = typeof document !== 'undefined' ? document.querySelector('.player-container:not(.preview-player)') : null;
                        const activeMain = (typeof currentViewMode === 'string' && currentViewMode)
                            || (pc && ['shadowplay', 'linebreak', 'echomap', 'mist', 'weave', 'hakoniwa', 'voxelium', 'sumi', 'automaton', 'focalcut', 'vitrail', 'astrolabe', 'prism', 'jizura', 'dimension', 'letterpress', 'pv', 'tempera', 'tunnel', 'flyin', 'wordcloud', 'lyrics', 'cover'].find(m => pc.classList.contains(`view-${m}`)))
                            || 'cover';
                        if (activeMain === mode) {
                            applyBackgroundSettings(appSettings.modeSettings[mode]);
                        }
                    } else {
                        /* ★ 模式独立设置 — 写入当前模式的独立存储 */
                        /* fontSize 迁移：旧像素值 → 倍率 */
                        if (name === 'fontSize') {
                            let scale = parseFloat(value);
                            if (isNaN(scale)) scale = 1.0;
                            if (scale > 3) scale = scale / 24;
                            value = scale;
                        }
                        appSettings.modeSettings[mode][name] = value;
                        
                        /* ★ 默认/歌词模式滚动物理 4 滑块：轻量实时快速路径（各自独立落盘 modeSettings[mode]，防抖保存） */
                        if ((mode === 'cover' || mode === 'lyrics') && (name === 'lyricLineGap' || name === 'lyricStaggerMs' || name === 'lyricSpringSpeed' || name === 'lyricFocusPos')) {
                            const pc = typeof document !== 'undefined' ? document.querySelector('.player-container:not(.preview-player)') : null;
                            const isActiveMain = pc && pc.classList.contains(`view-${mode}`);
                            if (isActiveMain) notifyLyricWaveConfigChanged();
                            if (window._waveSaveTimer) clearTimeout(window._waveSaveTimer);
                            window._waveSaveTimer = setTimeout(() => { saveSettings(); }, 350);
                            return;
                        }

                        /* ★ 词云字号/密度变更：轻量快速路径，跳过重型 applyModeSettings */
                        if (mode === 'wordcloud' && (name === 'wcFontMin' || name === 'wcFontMax' || name === 'wcDensity')) {
                            /* 仅更新 CSS 变量 */
                            if (typeof document !== 'undefined') {
                                const root = document.documentElement;
                                if (name === 'wcFontMin') root.style.setProperty('--wc-font-min', value + 'rem');
                                if (name === 'wcFontMax') root.style.setProperty('--wc-font-max', value + 'rem');
                                if (name === 'wcDensity') root.style.setProperty('--wc-density', value + 'px');
                            }
                            /* 防抖重布局：拖动时不触发，停止 300ms 后才重新排版 */
                            const playerContainer = typeof document !== 'undefined' ? document.querySelector('.player-container:not(.preview-player)') : null;
                            const isWordcloud = playerContainer && playerContainer.classList.contains('view-wordcloud');
                            if (isWordcloud) {
                                if (window._wcMainLayoutTimer) clearTimeout(window._wcMainLayoutTimer);
                                window._wcMainLayoutTimer = setTimeout(() => {
                                    window._wcMainLayoutTimer = null;
                                    layoutWordCloud();
                                }, 300);
                            }
                            /* 防抖保存（拖动时不频繁写入） */
                            if (window._wcSaveTimer) clearTimeout(window._wcSaveTimer);
                            window._wcSaveTimer = setTimeout(() => { saveSettings(); }, 500);
                            return;
                        }

                        /* ★ 词云纯视觉参数快速通道：跳过重型 applyModeSettings
                           （其会对齐/模糊/颜色/背景/情感词全量重应用，拖动滑块时每帧执行是卡顿主因）。
                           这些参数仅靠 CSS 变量或相机每帧实时读取生效。 */
                        if (mode === 'wordcloud' && (name === 'wcLerpFactor' || name === 'wcDimBlur' || name === 'wcDimOpacity')) {
                            const root = typeof document !== 'undefined' ? document.documentElement : null;
                            if (name === 'wcDimBlur' && root) root.style.setProperty('--wc-dim-blur', value + 'px');
                            if (name === 'wcDimOpacity' && root) root.style.setProperty('--wc-dim-opacity', value);
                            /* 相机阻尼：主播放器相机每帧直接读取 appSettings，无需任何应用动作；
                               仅需让进行中的补间立即采用新时长（保持进度平滑过渡） */
                            if (name === 'wcLerpFactor') {
                                const pc = typeof document !== 'undefined' ? document.querySelector('.player-container:not(.preview-player)') : null;
                                if (pc && pc.classList.contains('view-wordcloud')) {
                                    wcApplyLerpToTween(wcTween, wcLerpToDuration(value));
                                }
                            }
                            /* 防抖保存（拖动时不频繁序列化/写 localStorage） */
                            if (window._wcSaveTimer) clearTimeout(window._wcSaveTimer);
                            window._wcSaveTimer = setTimeout(() => { saveSettings(); }, 500);
                            return;
                        }
                        
                        /* 仅当主播放器当前处于被修改模式时才实时应用到主界面 */
                        const playerContainer = typeof document !== 'undefined' ? document.querySelector('.player-container:not(.preview-player)') : null;
                        let mainMode = 'cover';
                        if (playerContainer) {
                            const modes = ['shadowplay', 'linebreak', 'echomap', 'mist', 'weave', 'hakoniwa', 'voxelium', 'sumi', 'automaton', 'focalcut', 'vitrail', 'astrolabe', 'prism', 'jizura', 'dimension', 'letterpress', 'pv', 'tempera', 'tunnel', 'flyin', 'wordcloud', 'lyrics', 'cover'];
                            for (const m of modes) {
                                if (playerContainer.classList.contains(`view-${m}`)) {
                                    mainMode = m;
                                    break;
                                }
                            }
                        }
                        
                        if (mainMode === mode) {
                            applyModeSettings(mode);
                        }
                    }
                    saveSettings();
                } catch (e) { logWarn('settingsPanel', '[Appearance] 同步设置到主播放器失败:', e); }
            }

            /* ★ 应用单个歌词设置到主播放器 */
                        /* ============================================================
               外观控制域已迁移至 202-settings-appearance.js：
               applyLyricSetting / applySharedSetting / ensureEmotionGlowSliders /
               buildAppearanceControls / showModeSection / bindAppearanceEvents /
               syncGlobalThemeSwatches / syncModeSectionValues / loadAiCacheFromDB
               （loadAiCacheFromDB() 调用随迁，模块加载时执行）
               ============================================================ */
/* ★ 暴露到 window：refreshSettingsUI 与 initSettingsPanel 是同级作用域，
               无法直接访问闭包内的 syncModeSectionValues，否则抛 ReferenceError */
            Aria.__syncModeSectionValues = syncModeSectionValues;

            /* ★ aiCache* / chorusCache* 已收敛到 services/aiCache.js（唯一属主，幂等建
               aiThemeCache+chorusCache 双 store），本地不再重复定义 IndexedDB 包装函数，
               避免并发 open 竞争漏建 store（v3 历史 bug，v4 起统一收口） */

            



            /* ============================================================
               人工智能分析域已迁移至 201-settings-ai.js：
               getLyricsTextForAI / analyzeSongWithAI / 流式情绪 /
               applyEmotionWordColors / triggerAiAnalysisIfNeeded /
               detectChorus / renderChorusMarkers / batchAnalyzePlaylist /
               updateAiProviderUI / initSettingsAI（由 initSettingsPanel 调用）
               ============================================================ */
            /* ★ 剩余设置绑定（播放/歌词/背景/界面/音效/快捷键/数据）收敛为模块级函数，initSettingsPanel 只做装配调度 */
            try { initSettingsMisc(); } catch(e) { logWarn('settingsPanel', 'initSettingsMisc:', e); }
            try { initNowPlayingSettings(); } catch(e) { logWarn('settingsPanel', 'initNowPlayingSettings:', e); }
        }

        /* 原生 WASAPI 独占是否正在接管输出。★ 不在本文件另存一份真相：
           判据与 app/296 的 nativeActive 一致，都是问 298 暴露的后端。 */
        function _nativeOutputActive() {
            try {
                const A = (typeof globalThis !== 'undefined' && globalThis.Aria) || null;
                const b = A && A.__nativeOutputBackend;
                return !!(b && typeof b.active === 'function' && b.active());
            } catch { return false; }
        }

        const GLOBAL_QUALITY_MAP = Object.freeze({
            standard: { qqPlayback: '128', neteasePlayback: 'standard', kugouPlayback: '128', extraPlayback: 'standard' },
            high: { qqPlayback: '320', neteasePlayback: 'exhigh', kugouPlayback: '320', extraPlayback: 'high' },
            lossless: { qqPlayback: 'flac', neteasePlayback: 'lossless', kugouPlayback: 'flac', extraPlayback: 'lossless' },
            hires: { qqPlayback: 'master', neteasePlayback: 'hires', kugouPlayback: 'high', extraPlayback: 'hires' },
        });

        function detectGlobalQualityTier() {
            const q = appSettings.quality || {};
            if (q.qqPlayback === '128' && q.neteasePlayback === 'standard' && q.kugouPlayback === '128') return 'standard';
            if (q.qqPlayback === '320' && q.neteasePlayback === 'exhigh' && q.kugouPlayback === '320') return 'high';
            if (q.qqPlayback === 'flac' && q.neteasePlayback === 'lossless' && q.kugouPlayback === 'flac') return 'lossless';
            if ((q.qqPlayback === 'atmos' || q.qqPlayback === 'master') && q.neteasePlayback === 'hires' && q.kugouPlayback === 'high') return 'hires';
            return '';
        }

        function syncModQuickCard() {
            if (typeof document === 'undefined') return;
            const nameEl = document.getElementById('settingsModQuickName');
            const descEl = document.getElementById('settingsModQuickDesc');
            const resetBtn = document.getElementById('btnQuickResetNativeMod');
            if (!nameEl) return;
            const isEn = Boolean(globalThis.AriaI18n && globalThis.AriaI18n.getLanguage && globalThis.AriaI18n.getLanguage() === 'en-US');
            const active = (typeof Aria !== 'undefined' && Aria.mods && typeof Aria.mods.getActiveAppearanceMod === 'function')
                ? Aria.mods.getActiveAppearanceMod()
                : null;
            const attrModId = document.documentElement.getAttribute('data-aria-mod-id') || '';
            const isCustom = Boolean((active && active.id && active.id !== 'aria-original-ui') || (attrModId && attrModId !== 'aria-original-ui'));
            if (isCustom) {
                const modName = (active && active.name) || attrModId;
                nameEl.textContent = modName;
                if (descEl) {
                    descEl.textContent = isEn
                        ? 'Appearance mod active · Manage parameters or switch skins in Mod Marketplace'
                        : '外观模组已生效 · 可在模组市场调整参数或切换其它皮肤';
                }
                if (resetBtn) resetBtn.style.display = '';
            } else {
                nameEl.textContent = isEn ? 'Native Obsidian Appearance' : '原生黑曜石外观';
                if (descEl) {
                    descEl.textContent = isEn
                        ? 'Switch to Material 3 Expressive, Liquid Glass or community themes in Mod Marketplace'
                        : '可通过模组市场切换 Material 3 Expressive、Liquid Glass 或社区外观';
                }
                if (resetBtn) resetBtn.style.display = 'none';
            }
        }

        function syncGalleryDefaultControls() {
            if (typeof document === 'undefined') return;
            const prefs = loadGalleryPrefs();
            const viewGrp = document.getElementById('setGalleryDefaultView');
            if (viewGrp) {
                viewGrp.querySelectorAll('.setting-btn').forEach((b) => {
                    b.classList.toggle('active', b.dataset.val === prefs.viewStyle);
                });
            }
            const denGrp = document.getElementById('setGalleryDefaultDensity');
            if (denGrp) {
                denGrp.querySelectorAll('.setting-btn').forEach((b) => {
                    b.classList.toggle('active', b.dataset.val === prefs.density);
                });
            }
        }

        function syncAiConnDetailsState() {
            if (typeof document === 'undefined') return;
            const details = document.getElementById('aiConnDetails');
            const badge = document.getElementById('aiConnBadge');
            const prov = (appSettings.ai && appSettings.ai.provider) || 'gemini';
            const provCfg = AI_PROVIDERS[prov] || {};
            const hasKey = Boolean(provCfg.noAuthRequired || (appSettings.ai && appSettings.ai.apiKey && appSettings.ai.apiKey.trim().length >= 5));
            const isEn = Boolean(globalThis.AriaI18n && globalThis.AriaI18n.getLanguage && globalThis.AriaI18n.getLanguage() === 'en-US');
            if (badge) {
                badge.textContent = hasKey ? (isEn ? 'Configured' : '已配置') : (isEn ? 'Setup Needed' : '待配置');
                badge.classList.toggle('is-active', hasKey);
            }
            if (details && details.dataset.userToggled !== '1') {
                details.open = Boolean(appSettings.ai && appSettings.ai.enabled && !hasKey);
            }
        }

        /* ★ 剩余设置绑定（原 initSettingsPanel 内平铺，收敛为模块级函数） */
        function initSettingsMisc() {
            const overlay = typeof document !== "undefined" ? document.getElementById("settingsOverlay") : null;

            /* ========== 外观模组快捷卡 + 画廊默认偏好 + 动效克制 ========== */
            syncModQuickCard();
            if (typeof window !== 'undefined') {
                window.addEventListener('aria:mods-changed', syncModQuickCard);
            }
            document.getElementById('btnOpenModMarketplaceFromSettings')?.addEventListener('click', () => {
                overlay?.classList.remove('visible');
                pausePreview();
                if (typeof Aria !== 'undefined' && Aria.mods && typeof Aria.mods.openHub === 'function') {
                    Aria.mods.openHub('installed');
                }
            });
            document.getElementById('btnQuickResetNativeMod')?.addEventListener('click', async () => {
                if (typeof Aria !== 'undefined' && Aria.mods && typeof Aria.mods.resetToNative === 'function') {
                    const ok = await Aria.mods.resetToNative();
                    syncModQuickCard();
                    if (ok) showSettingsHint('已恢复原生外观');
                }
            });

            const galleryPrefs = loadGalleryPrefs();
            bindBtnGroup('setGalleryDefaultView', galleryPrefs.viewStyle, (val) => {
                saveGalleryPrefs({ viewStyle: val });
                showSettingsHint('已更新默认歌单视图');
                try { window.dispatchEvent(new CustomEvent('aria:gallery-prefs-change', { detail: { viewStyle: val } })); } catch (e) { logCatch('settingsPanel', e); }
            });
            bindBtnGroup('setGalleryDefaultDensity', galleryPrefs.density, (val) => {
                saveGalleryPrefs({ density: val });
                showSettingsHint('已更新默认海报密度');
                try { window.dispatchEvent(new CustomEvent('aria:gallery-prefs-change', { detail: { density: val } })); } catch (e) { logCatch('settingsPanel', e); }
            });
            bindToggle('setReducedMotion', Boolean(appSettings.interface && appSettings.interface.reducedMotion), (v) => {
                if (!appSettings.interface) appSettings.interface = {};
                appSettings.interface.reducedMotion = v;
                if (typeof document !== 'undefined' && document.documentElement) {
                    document.documentElement.classList.toggle('aria-reduced-motion', v);
                }
                applyBackgroundSettings();
                saveSettings();
                showSettingsHint(v ? '已开启动效克制模式' : '已关闭动效克制模式');
            });

            /* ========== 全局优先音质一键映射 ========== */
            bindBtnGroup('setGlobalQuality', detectGlobalQualityTier(), (tier) => {
                const preset = GLOBAL_QUALITY_MAP[tier];
                if (!preset) return;
                if (!appSettings.quality) appSettings.quality = {};
                Object.assign(appSettings.quality, preset);
                saveSettings();
                refreshSettingsUI();
                showSettingsHint('已同步各平台播放音质');
            });

            /* AI 配置折叠框：记录用户手动开关，已配置时默认收起 */
            const aiDetailsEl = typeof document !== 'undefined' ? document.getElementById('aiConnDetails') : null;
            if (aiDetailsEl) {
                aiDetailsEl.addEventListener('toggle', () => {
                    aiDetailsEl.dataset.userToggled = '1';
                });
                syncAiConnDetailsState();
            }

            /* ========== 播放设置 ========== */
            bindToggle('setPreservesPitch', appSettings.playback.preservesPitch, (v) => {
                appSettings.playback.preservesPitch = v;
                applyPreservesPitch(v);
                saveSettings();
            });
            bindToggle('setAutoPlayNext', appSettings.playback.autoPlayNext, (v) => {
                appSettings.playback.autoPlayNext = v;
                saveSettings();
            });
            bindToggle('setRememberLastRoute', appSettings.interface?.rememberLastRoute !== false, (v) => {
                if (!appSettings.interface) appSettings.interface = {};
                appSettings.interface.rememberLastRoute = v;
                saveSettings();
            });
            bindToggle('setAutoLocalWordAlign', Boolean(appSettings.interface?.autoLocalWordAlign), (v) => {
                if (!appSettings.interface) appSettings.interface = {};
                appSettings.interface.autoLocalWordAlign = v;
                saveSettings();
                showSettingsHint(v ? '已开启无逐字时自动本地分析' : '已关闭自动本地逐字分析');
            });
            /* ★ 起播淡入（需求 18，2026-10-06）：默认开。行为在 app/307-start-fade.js
               （捕获阶段监听 play，三道触发路径统一）+ core/fadeController.js 的
               fadeInOnStart()（时长夹在 100~300ms）。本处只落配置。 */
            bindToggle('setStartFade', appSettings.playback.startFade !== false, (v) => {
                appSettings.playback.startFade = v;
                saveSettings();
            });
            const rowFadeDuration = typeof document !== 'undefined' ? document.getElementById('rowFadeDuration') : null;
            const automixModeRow = typeof document !== 'undefined' ? document.getElementById('automixModeRow') : null;
            const automixSkipAlbumRow = typeof document !== 'undefined' ? document.getElementById('automixSkipAlbumRow') : null;
            const syncTransitionRows = (mode) => {
                if (rowFadeDuration) rowFadeDuration.style.display = mode === 'fade' ? '' : 'none';
                if (automixModeRow) automixModeRow.style.display = mode === 'automix' ? '' : 'none';
                if (automixSkipAlbumRow) automixSkipAlbumRow.style.display = mode === 'automix' ? '' : 'none';
            };
            const automixCfg = appSettings.playback.automix || {};
            const initTransitionMode = automixCfg.enabled ? 'automix' : (appSettings.playback.fadeInOut ? 'fade' : 'direct');
            syncTransitionRows(initTransitionMode);
            bindBtnGroup('setTransitionMode', initTransitionMode, (mode) => {
                appSettings.playback.automix = appSettings.playback.automix || {};
                appSettings.playback.fadeInOut = mode === 'fade';
                appSettings.playback.automix.enabled = mode === 'automix';
                syncTransitionRows(mode);
                saveSettings();
                if (mode === 'automix' && audio && audio.src) {
                    const src = audio.src;
                    const port = window.location.port || '8001';
                    if (src.startsWith('blob:') || src.startsWith('/') || src.startsWith(`http://localhost:${port}/`) || src.startsWith(`http://127.0.0.1:${port}/`)) {
                        ensureAudioGraph('automix-toggle').catch((e) => logCatch('settings', e));
                    }
                }
            });
            bindBtnGroup('setAutomixMode', automixCfg.mode || 'smart', (val) => {
                appSettings.playback.automix = appSettings.playback.automix || {};
                appSettings.playback.automix.mode = val;
                saveSettings();
            });
            bindToggle('setAutomixSkipAlbum', automixCfg.skipSameAlbum !== false, (v) => {
                appSettings.playback.automix = appSettings.playback.automix || {};
                appSettings.playback.automix.skipSameAlbum = v;
                saveSettings();
            });

            const sfd = typeof document !== 'undefined' ? document.getElementById('setFadeDuration') : null;
            const sfdVal = typeof document !== 'undefined' ? document.getElementById('setFadeDurationVal') : null;
            if (sfd) sfd.value = appSettings.playback.fadeDuration;
            if (sfdVal) sfdVal.textContent = appSettings.playback.fadeDuration;
            sfd?.addEventListener('input', () => {
                if (sfdVal) sfdVal.textContent = sfd.value;
                appSettings.playback.fadeDuration = parseInt(sfd.value);
                saveSettings();
            });

            const rowRetryCount = typeof document !== 'undefined' ? document.getElementById('rowRetryCount') : null;
            if (rowRetryCount) rowRetryCount.style.display = appSettings.playback.retryOnFail ? '' : 'none';
            bindToggle('setRetryOnFail', appSettings.playback.retryOnFail, (v) => {
                appSettings.playback.retryOnFail = v;
                if (rowRetryCount) rowRetryCount.style.display = v ? '' : 'none';
                saveSettings();
            });

            /* ★ 听力健康提醒（需求 16，2026-10-05）：默认开。判定与提示在
               300-hearing-guard.js（它自己按 SAMPLE_MS 轮询，本处只落配置）。 */
            bindToggle('setHearingGuard', appSettings.playback.hearingGuard !== false, (v) => {
                appSettings.playback.hearingGuard = v;
                saveSettings();
            });

            /* ★ 练习模式变速（需求 15，2026-10-05）：默认关。速度固定 0.5×~2.0×、
               0.05 一档，并强制 preservesPitch=false —— 独占路径的变速是 Rust 侧
               线性重采样（音色随速度变），Web 侧必须一致。真正的落地点在
               85-rate-download.js 的 applyPracticeState()。 */
            const practiceRow = typeof document !== 'undefined' ? document.getElementById('practiceRateRow') : null;
            const practiceSlider = typeof document !== 'undefined' ? document.getElementById('setPracticeRate') : null;
            const practiceLabel = typeof document !== 'undefined' ? document.getElementById('setPracticeRateVal') : null;
            const fmtPractice = formatPracticeRate;
            if (practiceSlider) {
                practiceSlider.min = String(PRACTICE_MIN);
                practiceSlider.max = String(PRACTICE_MAX);
                practiceSlider.step = String(PRACTICE_STEP);
                practiceSlider.value = String(practiceRateOf());
            }
            if (practiceLabel) practiceLabel.textContent = fmtPractice(practiceRateOf());
            const showPracticeRow = (on) => {
                if (practiceRow) practiceRow.style.display = on ? '' : 'none';
            };
            showPracticeRow(appSettings.playback.practiceMode === true);
            bindToggle('setPracticeMode', appSettings.playback.practiceMode === true, (v) => {
                setPracticeMode(v);
                saveSettings();
                showPracticeRow(v);
                if (v && practiceSlider) practiceSlider.value = String(practiceRateOf());
                if (practiceLabel) practiceLabel.textContent = fmtPractice(practiceRateOf());
            });
            practiceSlider?.addEventListener('input', () => {
                const v = setPracticeRate(practiceSlider.value);
                if (practiceLabel) practiceLabel.textContent = fmtPractice(v);
                saveSettings();
            });

            const src = typeof document !== 'undefined' ? document.getElementById('setRetryCount') : null;
            const srcVal = typeof document !== 'undefined' ? document.getElementById('setRetryCountVal') : null;
            src.value = appSettings.playback.retryCount;
            srcVal.textContent = appSettings.playback.retryCount;
            src?.addEventListener('input', () => {
                srcVal.textContent = src.value;
                appSettings.playback.retryCount = parseInt(src.value);
                saveSettings();
            });

            /* ★ 歌词显示与三色色板全部归属外观分页各模式板块，点击由 210 委托处理，不在此处重复绑定 */

            /* ========== 背景设置 ========== */
            const propagateGlobalBg = (modeKey, prevVal, nextVal, tol = 0) => {
                const msAll = appSettings.modeSettings;
                if (!msAll || typeof msAll !== 'object') return;
                for (const [m, ms] of Object.entries(msAll)) {
                    if (!ms || typeof ms !== 'object') continue;
                    const cur = ms[modeKey];
                    const matches = cur === undefined
                        || (tol > 0 ? Math.abs(Number(cur) - Number(prevVal)) <= tol : cur === prevVal || String(cur) === String(prevVal));
                    if (matches) {
                        ms[modeKey] = nextVal;
                        if (typeof previewEngineInstance !== 'undefined' && previewEngineInstance?.modeVars?.[m]) {
                            previewEngineInstance.modeVars[m][modeKey] = nextVal;
                        }
                    }
                }
                if (typeof previewEngineInstance !== 'undefined' && previewEngineInstance?.applyModeVars) {
                    try { previewEngineInstance.applyModeVars(); } catch (e) { logCatch('settingsPanel', e); }
                }
            };
            const syncBgConditionalRows = () => {
                const bgOn = !!appSettings.background.dynamicBg;
                const swOn = bgOn && !!appSettings.background.swayEnabled;
                const pulseOn = bgOn && appSettings.background.bgAudioPulse !== false;
                for (const id of ['rowBgBlur', 'rowBgBrightness', 'rowBgSway', 'rowBgAudioPulse']) {
                    const el = typeof document !== 'undefined' ? document.getElementById(id) : null;
                    if (el) el.style.display = bgOn ? '' : 'none';
                }
                for (const id of ['rowBgSwayAmp', 'rowBgSwayDuration']) {
                    const el = typeof document !== 'undefined' ? document.getElementById(id) : null;
                    if (el) el.style.display = swOn ? '' : 'none';
                }
                const pulseStrRow = typeof document !== 'undefined' ? document.getElementById('rowBgAudioPulseStrength') : null;
                if (pulseStrRow) pulseStrRow.style.display = pulseOn ? '' : 'none';
            };
            syncBgConditionalRows();
            bindToggle('setDynamicBg', appSettings.background.dynamicBg, (v) => {
                appSettings.background.dynamicBg = v;
                syncBgConditionalRows();
                applyBackgroundSettings();
                saveSettings();
            });
            bindToggle('setSwayEnabled', appSettings.background.swayEnabled, (v) => {
                const prev = appSettings.background.swayEnabled;
                appSettings.background.swayEnabled = v;
                syncBgConditionalRows();
                propagateGlobalBg('swayEnabled', prev, v);
                applyBackgroundSettings();
                saveSettings();
            });

            const ssa = typeof document !== 'undefined' ? document.getElementById('setSwayAmp') : null;
            const ssaVal = typeof document !== 'undefined' ? document.getElementById('setSwayAmpVal') : null;
            ssa.value = appSettings.background.swayAmp;
            ssaVal.textContent = appSettings.background.swayAmp + '°';
            ssa?.addEventListener('input', () => {
                ssaVal.textContent = ssa.value + '°';
                const prev = appSettings.background.swayAmp;
                const next = parseInt(ssa.value);
                appSettings.background.swayAmp = next;
                propagateGlobalBg('swayAmp', prev, next);
                applyBackgroundSettings();
                saveSettings();
            });

            const ssd = typeof document !== 'undefined' ? document.getElementById('setSwayDuration') : null;
            const ssdVal = typeof document !== 'undefined' ? document.getElementById('setSwayDurationVal') : null;
            ssd.value = appSettings.background.swayDuration;
            ssdVal.textContent = appSettings.background.swayDuration + 's';
            ssd?.addEventListener('input', () => {
                ssdVal.textContent = ssd.value + 's';
                const prev = appSettings.background.swayDuration;
                const next = parseInt(ssd.value);
                appSettings.background.swayDuration = next;
                propagateGlobalBg('swayDuration', prev, next);
                applyBackgroundSettings();
                saveSettings();
            });

            /* 背景随频谱律动（Apple Music 式呼吸缩放 + 流体涌动 + 泛光） */
            const bgPulseInit = appSettings.background.bgAudioPulse !== false;
            bindToggle('setBgAudioPulse', bgPulseInit, (v) => {
                appSettings.background.bgAudioPulse = v;
                syncBgConditionalRows();
                if (typeof Aria !== 'undefined' && Aria.energyMotion && typeof Aria.energyMotion.syncBgPulse === 'function') {
                    Aria.energyMotion.syncBgPulse();
                }
                saveSettings();
            });
            const bpStr = typeof document !== 'undefined' ? document.getElementById('setBgAudioPulseStrength') : null;
            const bpStrVal = typeof document !== 'undefined' ? document.getElementById('setBgAudioPulseStrengthVal') : null;
            const bpInitStrength = Number.isFinite(Number(appSettings.background.bgAudioPulseStrength))
                ? Math.max(20, Math.min(100, Number(appSettings.background.bgAudioPulseStrength)))
                : 60;
            if (bpStr) bpStr.value = String(bpInitStrength);
            if (bpStrVal) bpStrVal.textContent = bpInitStrength + '%';
            bpStr?.addEventListener('input', () => {
                const next = Math.max(20, Math.min(100, parseInt(bpStr.value, 10) || 60));
                if (bpStrVal) bpStrVal.textContent = next + '%';
                appSettings.background.bgAudioPulseStrength = next;
                if (typeof Aria !== 'undefined' && Aria.energyMotion && typeof Aria.energyMotion.syncBgPulse === 'function') {
                    Aria.energyMotion.syncBgPulse();
                }
            });
            bpStr?.addEventListener('change', () => { saveSettings(); });

            const sbb = typeof document !== 'undefined' ? document.getElementById('setBgBlur') : null;
            const sbbVal = typeof document !== 'undefined' ? document.getElementById('setBgBlurVal') : null;
            sbb.value = appSettings.background.blur;
            sbbVal.textContent = appSettings.background.blur + 'px';
            sbb?.addEventListener('input', () => {
                sbbVal.textContent = sbb.value + 'px';
                const prev = appSettings.background.blur;
                const next = parseInt(sbb.value);
                appSettings.background.blur = next;
                propagateGlobalBg('bgBlur', prev, next);
                applyBackgroundSettings();
                saveSettings();
            });

            const sbbr = typeof document !== 'undefined' ? document.getElementById('setBgBrightness') : null;
            const sbbrVal = typeof document !== 'undefined' ? document.getElementById('setBgBrightnessVal') : null;
            sbbr.value = appSettings.background.brightness;
            sbbrVal.textContent = appSettings.background.brightness;
            sbbr?.addEventListener('input', () => {
                sbbrVal.textContent = sbbr.value;
                const prev = appSettings.background.brightness;
                const next = parseFloat(sbbr.value);
                appSettings.background.brightness = next;
                propagateGlobalBg('bgBrightness', prev, next, 0.005);
                applyBackgroundSettings();
                saveSettings();
            });

            /* ---- MV 动态背景（2026-10-03）：开关 + 压暗 + 模糊 ----
               三者都只影响 video 的内联 filter / 可见性，统一交给 101 的
               applyMvBgSettings 落盘到 DOM（走 Aria 命名空间惰性调用，
               不在分片间加静态依赖 —— 与 297 的 openArtist 同一套装配方式）。 */
            const applyMvBg = () => {
                if (typeof Aria !== 'undefined' && typeof Aria.applyMvBgSettings === 'function') {
                    Aria.applyMvBgSettings();
                }
            };
            const syncMvConditionalRows = () => {
                const mvOn = appSettings.background.mvBg !== false;
                const upOn = mvOn && appSettings.background.mvUpscale !== false;
                for (const id of ['rowMvDim', 'rowMvBlur', 'rowMvUpscale', 'mvAdvancedFold']) {
                    const el = typeof document !== 'undefined' ? document.getElementById(id) : null;
                    if (el) el.style.display = mvOn ? '' : 'none';
                }
                const tierEl = typeof document !== 'undefined' ? document.getElementById('rowMvUpscaleTier') : null;
                if (tierEl) tierEl.style.display = upOn ? '' : 'none';
            };
            syncMvConditionalRows();
            bindToggle('setMvBg', appSettings.background.mvBg, (v) => {
                appSettings.background.mvBg = v;
                syncMvConditionalRows();
                applyMvBg();
                saveSettings();
                /* ★ 刚把开关打开 → 立刻把「正在播的这首」的 MV 铺上（2026-10-03）。
                   否则用户会以为开关失灵：背景一片不动，直到切歌才生效。
                   关闭方向不用管 —— applyMvBgSettings 已经把 video 隐藏并暂停。 */
                if (v && typeof Aria !== 'undefined' && typeof Aria.syncMvBackgroundToSong === 'function') {
                    Aria.syncMvBackgroundToSong(typeof currentSongData !== 'undefined' ? currentSongData : null);
                }
            });

            const smd = typeof document !== 'undefined' ? document.getElementById('setMvDim') : null;
            const smdVal = typeof document !== 'undefined' ? document.getElementById('setMvDimVal') : null;
            const dimPct = Math.round((appSettings.background.mvDim ?? 0.45) * 100);
            if (smd) smd.value = dimPct;
            if (smdVal) smdVal.textContent = dimPct + '%';
            smd?.addEventListener('input', () => {
                if (smdVal) smdVal.textContent = smd.value + '%';
                appSettings.background.mvDim = parseInt(smd.value, 10) / 100;
                applyMvBg();
                saveSettings();
            });

            const smb = typeof document !== 'undefined' ? document.getElementById('setMvBlur') : null;
            const smbVal = typeof document !== 'undefined' ? document.getElementById('setMvBlurVal') : null;
            const blurPx = appSettings.background.mvBlur ?? 8;
            if (smb) smb.value = blurPx;
            if (smbVal) smbVal.textContent = blurPx + 'px';
            smb?.addEventListener('input', () => {
                if (smbVal) smbVal.textContent = smb.value + 'px';
                appSettings.background.mvBlur = parseInt(smb.value, 10);
                applyMvBg();
                saveSettings();
            });

            /* MV 画质增强（Anime4K 上行渲染）。关掉时要**释放 WebGL 上下文**，
               不能只停渲染 —— 那样每次开关都留一个 context 和十几张纹理。 */
            bindToggle('setMvUpscale', appSettings.background.mvUpscale !== false, (v) => {
                appSettings.background.mvUpscale = v;
                syncMvConditionalRows();
                if (v && typeof Aria !== 'undefined' && typeof Aria.resetMvUpscaleGuard === 'function') {
                    /* 用户重新打开 = 再给降级闸一次机会（可能是上次偶发卡顿误判） */
                    Aria.resetMvUpscaleGuard();
                }
                if (!v && typeof Aria !== 'undefined' && typeof Aria.disposeMvUpscale === 'function') {
                    Aria.disposeMvUpscale();
                }
                applyMvBg();
                saveSettings();
            });

            /* 音画偏移矫正（2026-10-04）。关掉 = mvSyncEnabled() 立刻返回 false，
               之后一个分析请求都不发；同时把当前这支 MV 已经应用的偏移收回 0
               （否则画面会一直停在偏移后的位置上，"关了还不对齐"）。 */
            bindToggle('setMvSync', appSettings.background.mvSync !== false, (v) => {
                appSettings.background.mvSync = v;
                if (!v && typeof Aria !== 'undefined' && typeof Aria.resetMvOffset === 'function') {
                    Aria.resetMvOffset();
                }
                saveSettings();
            });

            /* ========== 歌词逐字显示（todos #12 两个开关） ==========
               ★ 互锁写在 JS 里而不是只写在文案上：开关2 一开就把开关1 的**状态**也置 false，
                 因为判定函数 config/wordPerChar.js 的 perCharSynthesisWanted 里同样是
                 「autoUpgrade 优先」——UI 和判定必须同一个口径，
                 否则会出现"界面说关了、实际还在摊平"。 */
            const syncPerCharToggle = () => {
                const el = typeof document !== 'undefined' ? document.getElementById('setPerCharFromLineLyrics') : null;
                if (el) el.classList.toggle('on', !!appSettings.lyrics.perCharFromLineLyrics);
            };
            const rerenderLyrics = () => {
                try {
                    if (!Array.isArray(globalThis.lyrics) || globalThis.lyrics.length === 0) return;
                    /* ★ 关掉开关时必须先把上一轮合成的 words 剥掉再渲染：
                       renderLyrics 会把 words 写回 globalThis.lyrics（约束 17 的同一份数组），
                       所以「再渲染一次」数据里仍然全是逐字——开关看着完全没反应，
                       切一首歌才恢复（用户实测）。实测数字：不剥离时关掉后 .word 仍是 29 个，
                       剥离后归 0，再打开又回到 29。 */
                    const want = perCharSynthesisWanted(globalThis.appSettings, globalThis.currentViewMode);
                    renderLyrics(want ? globalThis.lyrics : stripSyntheticWords(globalThis.lyrics));
                } catch (e) { logCatch('settingsPanel', e); }
            };
            const syncUpgradeToggle = () => {
                const el = typeof document !== 'undefined' ? document.getElementById('setAutoUpgradeWordLyrics') : null;
                if (el) el.classList.toggle('on', !!appSettings.lyrics.autoUpgradeWordLyrics);
            };
            bindToggle('setPerCharFromLineLyrics', appSettings.lyrics.perCharFromLineLyrics !== false, (v) => {
                appSettings.lyrics.perCharFromLineLyrics = v;
                /* ★ 互锁必须双向。原先只做了「开自动替换 → 关摊平」一个方向，
                   于是「先开自动替换、再开摊平」能把两个都点亮（用户实测），
                   而判定函数里 autoUpgrade 优先 = 刚点的这颗其实没生效。
                   两个策略对同一份歌词是互斥的，点亮一个就把另一个按下去。 */
                if (v && appSettings.lyrics.autoUpgradeWordLyrics) {
                    appSettings.lyrics.autoUpgradeWordLyrics = false;
                    syncUpgradeToggle();
                }
                saveSettings();
                rerenderLyrics();
            });
            bindToggle('setAutoUpgradeWordLyrics', !!appSettings.lyrics.autoUpgradeWordLyrics, (v) => {
                appSettings.lyrics.autoUpgradeWordLyrics = v;
                if (v) {
                    appSettings.lyrics.perCharFromLineLyrics = false;
                    syncPerCharToggle();
                    /* 换了策略，当前这首歌得重新去找真逐字：不清"已尝试"集合的话，
                       它会因为之前试过而永远不再尝试（约束 18 的 _alignTried 同一个坑） */
                    try { resetWordUpgradeTracker(); } catch (e) { logCatch('settingsPanel', e); }
                }
                saveSettings();
                rerenderLyrics();
            });

            /* ========== 界面设置 ========== */
            const sgs = typeof document !== 'undefined' ? document.getElementById('setGlassStrength') : null;
            const sgsVal = typeof document !== 'undefined' ? document.getElementById('setGlassStrengthVal') : null;
            sgs.value = appSettings.interface.glassStrength;
            sgsVal.textContent = appSettings.interface.glassStrength + 'px';
            sgs?.addEventListener('input', () => {
                sgsVal.textContent = sgs.value + 'px';
                appSettings.interface.glassStrength = parseInt(sgs.value);
                applyGlassStrength(appSettings.interface.glassStrength);
                saveSettings();
            });

            /* 「主题强调色」这一行在界面分页、不在任何 [data-mode-section] 里，
               所以它是全局作用域：字段名 data-var="themeColor" → interface.themeColor。
               点击走 210 的委托，这里只把「哪颗亮着」按当前值摆正（水合时
               data-active 是出厂值，用户存过自定义色就必须按 appSettings 反推）。 */
            syncColorRowActive('themeColor', null, appSettings.interface.themeColor);

            /* ========== 歌词字重调节 ========== */
            const fwSlider = typeof document !== 'undefined' ? document.getElementById('setFontWeight') : null;
            const fwValEl = typeof document !== 'undefined' ? document.getElementById('setFontWeightVal') : null;
            const fwResetBtn = typeof document !== 'undefined' ? document.getElementById('setFontWeightReset') : null;
            const formatFontWeightLabel = (w) => {
                const n = Number(w) || 0;
                if (n <= 0) return '默认';
                if (n <= 150) return `${n} 极细`;
                if (n <= 250) return `${n} 特细`;
                if (n <= 350) return `${n} 细体`;
                if (n <= 450) return `${n} 常规`;
                if (n <= 550) return `${n} 中等`;
                if (n <= 650) return `${n} 半粗`;
                if (n <= 750) return `${n} 粗体`;
                if (n <= 850) return `${n} 特粗`;
                return `${n} 黑体`;
            };
            const syncFontWeightUI = () => {
                const cur = Number((appSettings.interface && appSettings.interface.fontWeight) || 0);
                if (fwSlider) fwSlider.value = String(cur > 0 ? Math.max(100, Math.min(900, cur)) : 700);
                if (fwValEl) fwValEl.textContent = formatFontWeightLabel(cur);
                if (fwResetBtn) fwResetBtn.disabled = cur <= 0;
            };
            syncFontWeightUI();
            fwSlider?.addEventListener('input', () => {
                const w = Math.max(100, Math.min(900, parseInt(fwSlider.value, 10) || 700));
                if (!appSettings.interface) appSettings.interface = {};
                appSettings.interface.fontWeight = w;
                syncFontWeightUI();
                applyFontWeight(w);
            });
            fwSlider?.addEventListener('change', () => { saveSettings(); });
            fwResetBtn?.addEventListener('click', () => {
                if (!appSettings.interface) appSettings.interface = {};
                appSettings.interface.fontWeight = 0;
                syncFontWeightUI();
                applyFontWeight(0);
                saveSettings();
            });

            /* ========== 高级字体设置 ========== */
            const advFontsToggle = typeof document !== 'undefined' ? document.getElementById('setAdvancedFonts') : null;
            const advFontsSection = typeof document !== 'undefined' ? document.getElementById('advancedFontsSection') : null;
            if (appSettings.interface.advancedFonts && appSettings.interface.advancedFonts.enabled) {
                advFontsToggle.classList.add('on');
                advFontsSection.classList.add('open');
                advFontsSection.classList.add('overflow-visible');
            }
            /* 构建高级字体设置 UI */
            buildAdvancedFontUI();
            advFontsToggle?.addEventListener('click', () => {
                advFontsToggle.classList.toggle('on');
                const isOn = advFontsToggle.classList.contains('on');
                appSettings.interface.advancedFonts.enabled = isOn;
                if (isOn) {
                    advFontsSection.classList.add('open');
                    /* 展开动画结束后再允许溢出，使下拉菜单不被裁切 */
                    advFontsSection.classList.remove('overflow-visible');
                    setTimeout(() => advFontsSection.classList.add('overflow-visible'), 350);
                } else {
                    advFontsSection.classList.remove('open');
                    advFontsSection.classList.remove('overflow-visible');
                }
                applyFontFamily(appSettings.interface.fontFamily);
                /* ★ 刷新字体下拉框以更新禁用状态 */
                refreshFontDropdown();
                saveSettings();
            });

            /* ========== 音效设置 ========== */

            document.getElementById('setOpenEq')?.addEventListener('click', () => {
                overlay?.classList.remove('visible');
                pausePreview();
                if (typeof openEqPanel === 'function') openEqPanel();
            });

            /* ★ 空间音频（P2，2026-10-05）：开关 + 三档强度（light|medium|strong）
               + IR 预设（near|hall|wide）。
               参数应用走 core/equalizer 的 applySpatialAudio；图未建时它只记状态，
               EQ 首次建图后会自己补铺一次（见 initEqAudioGraph 末尾）。
               ★ WASAPI 独占下由 Rust 侧承担（native_audio_set_spatial），
                 所以**不再置灰**——P1 的独占降级提示已随 P2 上线而解除（方案 §4）。 */
            const refreshSpatialUI = () => {
                const on = !!appSettings.audio.spatialAudio;
                for (const id of ['rowSpatialStrength', 'rowSpatialIr']) {
                    const row = document.getElementById(id);
                    if (row) row.style.display = on ? '' : 'none';
                }
            };
            bindToggle('setSpatialAudio', appSettings.audio.spatialAudio, (v) => {
                appSettings.audio.spatialAudio = v;
                saveSettings();
                refreshSpatialUI();
                applySpatialAudio(v, appSettings.audio.spatialStrength, appSettings.audio.spatialIr);
                /* 同虚拟声场：EQ 懒初始化，主动触发一次建图，否则用户开了却听不到
                   （建图失败由 initEqAudioGraph 自行回退，不阻断开关状态）。 */
                if (v) { initEqAudioGraph().catch(() => {}); }
            });
            bindBtnGroup('setSpatialStrength', appSettings.audio.spatialStrength || 'light', (val) => {
                appSettings.audio.spatialStrength = val;
                saveSettings();
                applySpatialAudio(!!appSettings.audio.spatialAudio, val, appSettings.audio.spatialIr);
            });
            bindBtnGroup('setSpatialIr', appSettings.audio.spatialIr || 'near', (val) => {
                appSettings.audio.spatialIr = val;
                saveSettings();
                applySpatialAudio(!!appSettings.audio.spatialAudio, appSettings.audio.spatialStrength, val);
            });
            refreshSpatialUI();
            applySpatialAudio(
                !!appSettings.audio.spatialAudio,
                appSettings.audio.spatialStrength || 'light',
                appSettings.audio.spatialIr || 'near',
            );

            /* ★ 虚拟声场（P1，2026-10-05）：开关 + 两档强度（off|light|medium，无 high）。
               参数应用走 core/equalizer 的 applyVirtualStage；图未建时它只记状态，
               EQ 首次建图后会自己补铺一次（见 initEqAudioGraph 末尾）。 */
            const refreshStageUI = () => {
                const on = !!appSettings.audio.virtualStage;
                const row = document.getElementById('rowStageStrength');
                if (row) row.style.display = on ? '' : 'none';
            };
            bindToggle('setVirtualStage', appSettings.audio.virtualStage, (v) => {
                appSettings.audio.virtualStage = v;
                saveSettings();
                refreshStageUI();
                applyVirtualStage(v, appSettings.audio.stageStrength);
                /* ★ 打开时需要音频图存在才有意义。EQ 是懒初始化的（只有开 EQ 面板才建图），
                   所以这里主动触发一次建图——否则用户开了虚拟声场却什么都听不到，
                   且没有任何提示（方案 §2.1「首次建图时就把节点建好」）。
                   建图失败（无 src / CORS）由 initEqAudioGraph 自行回退，不阻断开关状态。 */
                if (v) { initEqAudioGraph().catch(() => {}); }
            });
            bindBtnGroup('setStageStrength', appSettings.audio.stageStrength || 'light', (val) => {
                appSettings.audio.stageStrength = val;
                saveSettings();
                applyVirtualStage(!!appSettings.audio.virtualStage, val);
            });
            refreshStageUI();
            /* 启动/重开面板时把已保存的状态铺到音频图（EQ 未建则只记状态，
               建图后 initEqAudioGraph 会补铺）。 */
            applyVirtualStage(!!appSettings.audio.virtualStage, appSettings.audio.stageStrength || 'light');

            /* ★ 输出声道（需求 20）：立体声 / 单声道 / 只听左 / 只听右 / 交换左右。
               纯声道矩阵接在链路最末端；图未建时 applyChannelMode 只记状态，
               建图后 initEqAudioGraph 会补铺。 */
            bindBtnGroup('setChannelMode', appSettings.audio.channelMode || 'stereo', async (val) => {
                appSettings.audio.channelMode = val;
                saveSettings();
                applyChannelMode(val);
                /* ★ 2026-10-06 修「立体声/切换声道没用」：声道矩阵挂在 Web Audio 图上，
                   而那张图此前只有"打开过均衡器面板"才会建 —— 没开过的机器上
                   这个按钮就是装饰（只写状态、零处理）。现在需要就**当场建图**。
                   独占输出（native）下音频不经 WebAudio，建图也没用，直接提示。 */
                if (val === 'stereo') return;
                if (_nativeOutputActive()) { showSettingsHint('独占输出下声道设置不生效，请先关闭独占'); return; }
                const ok = await ensureAudioGraph('channelMode');
                if (!ok) showSettingsHint('当前音源不支持音效处理（跨域限制），声道设置未生效');
            });
            /* 开机把非默认声道真正铺上：此前只写状态不建图，重启后设置"看着在、实际不生效"。
               建图需要已加载的音频（initEqAudioGraph 要读 audio.src），所以此刻若还没歌，
               这次会失败——由 175 的加载流程（wantsAudioGraph）在下一首就绪时补上。 */
            applyChannelMode(appSettings.audio.channelMode || 'stereo');
            if ((appSettings.audio.channelMode || 'stereo') !== 'stereo') {
                void ensureAudioGraph('channelMode-boot');
            }

            /* ★ 歌曲音量平衡（响度归一化）：控制 WebAudio DynamicsCompressor 参数，
               关闭时 1:1 旁通不拆链。老配置缺键时默认开启（!== false）。 */
            const refreshLoudnessUI = () => {
                const on = appSettings.audio.loudnessNorm !== false;
                const row = document.getElementById('rowLoudnessStrength');
                if (row) row.style.display = on ? '' : 'none';
            };
            bindToggle('setLoudnessNorm', appSettings.audio.loudnessNorm !== false, async (v) => {
                appSettings.audio.loudnessNorm = v;
                saveSettings();
                refreshLoudnessUI();
                applyLoudnessNorm(v, appSettings.audio.loudnessStrength || 'normal');
                if (!v) return;
                if (_nativeOutputActive()) { showSettingsHint('独占输出下音量平衡暂不生效，请先关闭独占'); return; }
                const ok = await ensureAudioGraph('loudnessNorm');
                if (!ok) showSettingsHint('当前音源不支持音效处理（跨域限制），音量平衡未生效');
            });
            bindBtnGroup('setLoudnessStrength', appSettings.audio.loudnessStrength || 'normal', async (val) => {
                appSettings.audio.loudnessStrength = val;
                saveSettings();
                const on = appSettings.audio.loudnessNorm !== false;
                applyLoudnessNorm(on, val);
                if (!on) return;
                if (_nativeOutputActive()) { showSettingsHint('独占输出下音量平衡暂不生效，请先关闭独占'); return; }
                const ok = await ensureAudioGraph('loudnessNorm');
                if (!ok) showSettingsHint('当前音源不支持音效处理（跨域限制），音量平衡未生效');
            });
            refreshLoudnessUI();
            applyLoudnessNorm(
                appSettings.audio.loudnessNorm !== false,
                appSettings.audio.loudnessStrength || 'normal',
            );

            /* ★ AutoEQ PEQ 导入（需求 3）：粘贴 AutoEQ/Peace 文本 → 折算到 10 段。
               解析与折算全在 core/autoeqImport.js（标准 RBJ 公式），这里只管收文本与提示。 */
            document.getElementById('setImportAutoEq')?.addEventListener('click', async () => {
                if (typeof window.showGlassPrompt !== 'function') return;
                const text = await window.showGlassPrompt({
                    title: '导入 AutoEQ PEQ',
                    desc: '粘贴 AutoEQ / Peace 导出的参数文本，自动折算为 10 段均衡设置',
                    placeholder: 'Preamp: -6.1 dB\nFilter 1: ON PK Fc 105 Hz Gain 6.1 dB Q 0.70\nFilter 2: ON LSC Fc 105 Hz Gain 5.0 dB Q 0.70',
                    multiline: true,
                    okText: '导入',
                });
                if (text == null) return;
                const r = applyAutoEqText(text);
                if (!r.ok) {
                    const msg = r.error === 'empty' ? '没有内容'
                        : (r.error === 'no-filter' ? '未识别到任何滤波器，请检查格式' : '无法应用');
                    if (typeof window.showGlassAlert === 'function') window.showGlassAlert({ title: '导入失败', desc: msg });
                    return;
                }
                const rep = r.report || {};
                let desc = `已写入 10 段均衡器（识别 ${rep.count || 0} 个滤波器`;
                if (rep.skipped) desc += `，跳过 ${rep.skipped} 个不支持项`;
                desc += '）。';
                if (rep.preampDb != null) desc += `原文本的前级增益 ${rep.preampDb} dB 已忽略（均衡器各段不含整体增益）。`;
                if (typeof window.showGlassAlert === 'function') window.showGlassAlert({ title: '导入完成', desc });
            });

            /* ========== 快捷键设置 ========== */
            initShortcutRecording();

document.getElementById('setResetShortcuts')?.addEventListener('click', () => {
                appSettings.shortcuts = { ...DEFAULT_SHORTCUTS };
                saveSettings();
                refreshShortcutUI();
            });

            /* ========== 前进/后退秒数设置 ========== */
            const seekStepSlider = typeof document !== 'undefined' ? document.getElementById('setSeekStep') : null;
            const seekStepInput = typeof document !== 'undefined' ? document.getElementById('setSeekStepInput') : null;
            if (seekStepSlider && seekStepInput) {
                const val = appSettings.playback.seekStep || 5;
                seekStepSlider.value = val;
                seekStepInput.value = val;
                seekStepSlider?.addEventListener('input', () => {
                    const v = parseInt(seekStepSlider.value);
                    seekStepInput.value = v;
                    appSettings.playback.seekStep = v;
                    saveSettings();
                });
                seekStepInput?.addEventListener('change', () => {
                    let v = parseInt(seekStepInput.value);
                    if (isNaN(v)) v = 5;
                    v = Math.max(1, Math.min(10, v));
                    seekStepInput.value = v;
                    seekStepSlider.value = v;
                    appSettings.playback.seekStep = v;
                    saveSettings();
                });
            }

            /* ========== 性能设置 ========== */
            initPerformanceSettings();

            /* ========== 数据管理 ========== */
document.getElementById('setExportFav')?.addEventListener('click', () => {
                const favs = getFavorites();
                downloadJSON(favs, 'favorites.json');
            });
document.getElementById('setExportPl')?.addEventListener('click', () => {
                const pls = getPlaylists();
                downloadJSON(pls, 'playlists.json');
            });
document.getElementById('setExportAll')?.addEventListener('click', () => {
                const all = {
                    favorites: getFavorites(),
                    playlists: getPlaylists(),
                    settings: appSettings,
                    eq: JSON.parse(localStorage.getItem(EQ_STORAGE_KEY) || '{}')
                };
                downloadJSON(all, 'lyrics_player_backup.json');
            });

document.getElementById('setImportBtn')?.addEventListener('click', () => {
document.getElementById('setImportFile').click();
            });
document.getElementById('setImportFile')?.addEventListener('change', (e) => {
                const file = e.target.files[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = (ev) => {
                    try {
                        const data = JSON.parse(ev.target.result);
                        importData(data);
                    } catch {
                        window.showGlassAlert({ title: '导入失败', desc: 'JSON 格式错误', });
                    }
                };
                reader.readAsText(file);
                e.target.value = '';
            });

document.getElementById('setClearSearch')?.addEventListener('click', () => {
                lastSearchKeyword = { tencent: '', netease: '', kugou: '', kuwo: '' };
                searchPageCache = { tencent: null, netease: null, kugou: null, kuwo: null };
                /* 这里原先还有一句 `searchPagingBusy = false;`。2026-10-03 把"翻页在飞"
                   标志从全局单变量改成挂在 cache 对象上（cache.busy）后就不需要了：
                   上一行把旧 cache 整个丢掉，标记随之消失；搜索飞行中的旧请求在
                   finally 里写的也是那个已被丢弃的对象，不会误伤新搜索。 */
                searchResultsCache = [];
                Aria.__clearSongView?.(searchResultsEl);
                if (searchResultsEl) searchResultsEl.innerHTML = '';
                showSettingsHint('搜索缓存已清除');
            });

document.getElementById('setClearAll')?.addEventListener('click', () => {
                window.showGlassConfirm({ title: '清除所有数据', desc: '确定要清除所有数据吗？操作不可撤销，包括收藏、歌单、设置、均衡器和自定义字体。', danger: true }).then((ok) => {
                if (!ok) return;
                localStorage.removeItem(FAV_STORAGE_KEY);
                localStorage.removeItem(PLAYLIST_STORAGE_KEY);
                localStorage.removeItem(SETTINGS_STORAGE_KEY);
                localStorage.removeItem(EQ_STORAGE_KEY);
                indexedDB.deleteDatabase(FONT_DB_NAME);
                showSettingsHint('所有数据已清除，请刷新页面');
            });
            });
        }

/* 通用绑定函数 */
function bindToggle(id, initialVal, onChange) {
            const el = typeof document !== 'undefined' ? document.getElementById(id) : null;
            if (!el) return;
            if (initialVal) el.classList.add('on');
            el?.addEventListener('click', () => {
                el.classList.toggle('on');
                onChange(el.classList.contains('on'));
            });
        }

function bindBtnGroup(containerId, currentVal, onChange) {
            const container = typeof document !== 'undefined' ? document.getElementById(containerId) : null;
            if (!container) return;
            const btns = container.querySelectorAll('.setting-btn');
            let matched = false;
            btns.forEach(btn => {
                const isMatch = String(btn.dataset.val) === String(currentVal);
                if (isMatch) {
                    btn.classList.add('active');
                    matched = true;
                } else {
                    btn.classList.remove('active');
                }
                btn?.addEventListener('click', () => {
                    container.querySelectorAll('.setting-btn').forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                    onChange(btn.dataset.val);
                });
            });
            if (!matched && btns.length > 0) {
                btns[0].classList.add('active');
            }
        }

/* ★ 设置 → 关于 / 全应用外链呼出系统浏览器。
   Tauri 桌面壳里 <a target="_blank"> 默认不外开（WebView 内导航风险），
   优先走已注册的 opener 插件（server-remote / app-local capabilities 放行 opener:default），
   失败时依次回退 shell.open → window.open → 复制链接并提示，杜绝静默无反应。 */
const ALLOWED_EXTERNAL_PROTOCOLS = new Set(['https:', 'http:', 'mailto:', 'tel:']);
let _externalLinkDelegated = false;

function normalizeExternalUrl(rawUrl) {
    const raw = String(rawUrl || '').trim();
    if (!raw) return '';
    try {
        const base = typeof window !== 'undefined' && window.location ? window.location.href : 'http://localhost:8001/';
        const parsed = new URL(raw, base);
        if (!ALLOWED_EXTERNAL_PROTOCOLS.has(parsed.protocol)) return '';
        return parsed.href;
    } catch (e) {
        logCatch('settingsPanel', e);
        return '';
    }
}

function fallbackOpenExternalUrl(href) {
    try {
        const win = window.open(href, '_blank', 'noopener,noreferrer');
        if (win) return true;
    } catch (e) {
        logCatch('settingsPanel', e);
    }
    try {
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            navigator.clipboard.writeText(href).catch((e) => logCatch('settingsPanel', e));
        }
    } catch (e) {
        logCatch('settingsPanel', e);
    }
    try {
        showSettingsHint('无法自动拉起系统浏览器，已复制链接（请重启/重编译桌面端以生效）');
    } catch (e) {
        logCatch('settingsPanel', e);
    }
    return false;
}

function openExternalUrl(rawUrl) {
    const href = normalizeExternalUrl(rawUrl);
    if (!href) return false;
    try {
        const TA = typeof window !== 'undefined' ? window.__TAURI__ : null;
        const tryShell = () => {
            if (TA && TA.shell && typeof TA.shell.open === 'function') {
                Promise.resolve(TA.shell.open(href)).catch((err) => {
                    logWarn('settingsPanel', 'shell.open 失败，回退 window.open:', err);
                    fallbackOpenExternalUrl(href);
                });
                return true;
            }
            return fallbackOpenExternalUrl(href);
        };
        if (TA && TA.opener && typeof TA.opener.openUrl === 'function') {
            Promise.resolve(TA.opener.openUrl(href)).catch((err) => {
                logWarn('settingsPanel', 'opener.openUrl 失败，回退 shell.open:', err);
                tryShell();
            });
            return true;
        }
        if (TA && TA.shell && typeof TA.shell.open === 'function') {
            return tryShell();
        }
    } catch (e) {
        logWarn('settingsPanel', '桌面外链接口异常，回退 window.open:', e);
    }
    return fallbackOpenExternalUrl(href);
}

if (Aria && typeof Aria === 'object') {
    Aria.openExternalUrl = openExternalUrl;
}

function bindExternalLinkDelegation() {
    if (_externalLinkDelegated || typeof document === 'undefined') return;
    _externalLinkDelegated = true;
    document.addEventListener('click', (ev) => {
        if (ev.defaultPrevented) return;
        const target = ev.target && typeof ev.target.closest === 'function' ? ev.target : null;
        if (!target) return;
        const link = target.closest('a[data-external-link], a.about-link-card[href], a.about-project-card[href], a.about-star-btn[href], a[target="_blank"][href^="http"], a[target="_blank"][href^="mailto:"]');
        if (!link) return;
        const href = link.getAttribute('href') || link.href;
        if (!href) return;
        ev.preventDefault();
        openExternalUrl(href);
    });
}

function initAboutLinks() {
    /* 统一全局委托 + 显式绑定，确保所有外链卡片（作者 / 致谢 / Star / Issues / 日志外链）
       在 Tauri 壳内都能走 opener 插件呼出系统浏览器 */
    bindExternalLinkDelegation();
    const links = typeof document !== 'undefined'
        ? document.querySelectorAll('.about-link-card[href], .about-project-card[href], .about-star-btn[href]')
        : [];
    links.forEach((link) => {
        if (link.dataset.bound === '1') return;
        link.dataset.bound = '1';
        link.addEventListener('click', (ev) => {
            ev.preventDefault();
            openExternalUrl(link.getAttribute('href') || link.href);
        });
    });
    /* 版本 chip：点击复制版本号（上游参考项目 help-tab 同款交互） */
    const chip = document.getElementById('aboutVersionChip');
    if (chip && chip.dataset.bound !== '1') {
        chip.dataset.bound = '1';
        chip.addEventListener('click', () => {
            const ver = chip.textContent.trim();
            const done = () => {
                const old = chip.textContent;
                chip.textContent = '已复制';
                setTimeout(() => { chip.textContent = old; }, 1200);
            };
            try {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(`Aria ${ver}`).then(done, done);
                } else { done(); }
            } catch { done(); }
        });
    }
}

/* ★ 注（P2，2026-10-05）：原先这里注册的 `__stageAvailabilityRefresh`（虚拟声场 ×
   WASAPI 独占置灰）已随 P2 上线删除——独占路径现在由 Rust 侧承担（dsp/spatial.rs +
   native_audio_set_spatial），方案 §4「P2 补 Rust 侧后解除」已完成。 */

export { bindBtnGroup, bindToggle, initSettingsPanel, initAboutLinks, openExternalUrl };
