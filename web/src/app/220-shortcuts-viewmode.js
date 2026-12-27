/* ============================================================
 * 220-shortcuts-viewmode.js — 由 src/app.js 拆分自动生成（split_app.js）
 * 来源区间: 原第 13955-15012 行 | 单元数: 14
 * 参照源 web/src/app.js 已删除（拆分完成，勿按旧行号定位）；仅改分片
 * ============================================================ */
import { TunnelEngine } from '../core/tunnelEngine/TunnelEngine.js';
import { updateAiSettingsPreview } from '../services/aiAnalyzer.js';
import { state } from '../infrastructure/state.js';
import { AI_PROVIDERS, EQ_STORAGE_KEY, SETTINGS_STORAGE_KEY } from '../config/constants.js';
import { createAiProviderIconEl } from '../config/aiProviderIcons.js';
import { esc, formatTime } from '../utils/formatters.js';
import { volumePercentToGain } from '../utils/volumeCurve.js';
import { aiCacheCount } from '../services/aiCache.js';
import { FlyinBackdropController } from '../core/flyinBackdropCanvas.js';
import { DROPDOWN_OPTIONS, PERFORMANCE_PROFILES } from './10-config-state.js';
import { audio, renderLyrics } from './20-lyrics-render.js';
import { flyinAutoScaleFont, getDuration, layoutWordCloud, updateFlyinTranslation } from './56-playback-misc.js';
import { cleanupWordCloud, updateLyricsHighlight, updateWordcloudCamera } from './57-wordcloud-camera.js';
import { syncMobilePageState, updateMobileLyricPreview } from './60-mobile-dual-page.js';
import { togglePlayPause } from './65-playback-position.js';
import { cyclePlayMode, playModeIcons } from './75-play-mode.js';
import { applyPlaybackRate, applyPreservesPitch, downloadCurrentSong } from './85-rate-download.js';
import { openEqPanel } from './90-eq.js';
import { nextTrack, prevTrack } from './95-track-loading.js';
import { saveFavorites } from './120-search-results.js';
import { savePlaylists } from './130-playlists.js';
import { showLyricSourceModal, switchLyricSource } from './170-lyric-sources.js';
import { applyPerformanceProfile, autoDetectAndApplyPerformance, cleanGpuName, getPerformanceSettings, getPerfVfx, getVfxOverrides, initDefaultSong, loadSettings, savePerformanceSettings, saveSettings, setVfxOverride, showPerformanceDialog } from './180-boot-config.js';
import { applyAllSettings, applyModeSettings, getSettingValue, setSettingValue } from './190-settings-fontsize.js';
import { bindBtnGroup } from './200-settings-panel.js';
import { logInfo, logWarn, logError, logCatch } from '../services/log.js';
import { registerAudioListener, onRoleSwap } from '../core/dualDeck.js';
import { bindProgressHoverTip, calcProgressPercent, hideProgressTimeTip, showProgressTimeTip } from '../core/progressPreview.js';
import { bindDropdownToggle, ensureDropdownDocClose, mountDropdown, syncDropdownSelection } from '../ui/settingsPrimitives.js';
import { t } from '../core/i18n.js';
import { syncBackgroundThrottle } from '../core/backgroundThrottle.js';
import { runModeSwitchTransition } from '../ui/modeTransition.js';

/* 快捷键录制 */
globalThis.recordingShortcut = null;

function initShortcutRecording() {
document.querySelectorAll('.shortcut-key').forEach(el => {
                if (el.dataset && el.dataset.customRecorder === '1') return;
                el?.addEventListener('click', () => {
                    if (recordingShortcut) recordingShortcut.classList.remove('recording');
                    recordingShortcut = el;
                    el.classList.add('recording');
                    el.textContent = '按下按键...';
                });
            });

            if (typeof document !== "undefined") document.addEventListener('keydown', (e) => {
                if (!recordingShortcut) return;
                e.preventDefault();
                e.stopPropagation();
                if (e.key === 'Escape') {
                    recordingShortcut.classList.remove('recording');
                    refreshShortcutUI(recordingShortcut.dataset.shortcut);
                    recordingShortcut = null;
                    return;
                }
                const keyName = e.key === ' ' ? ' ' : e.key;
                /* 检查冲突 */
                const sc = appSettings.shortcuts;
                for (const k in sc) {
                    if (sc[k] === keyName && k !== recordingShortcut.dataset.shortcut) {
                        showSettingsHint('按键已被「' + shortcutLabel(k) + '」占用');
                        return;
                    }
                }
                appSettings.shortcuts[recordingShortcut.dataset.shortcut] = keyName;
                saveSettings();
                recordingShortcut.classList.remove('recording');
                refreshShortcutUI(recordingShortcut.dataset.shortcut);
                recordingShortcut = null;
            });
        }

function shortcutLabel(key) {
            const map = { playPause: '播放/暂停', prev: '上一曲', next: '下一曲', volumeUp: '音量+', volumeDown: '音量-', favorite: '收藏', toggleLyrics: '歌词', more: '更多' };
            return map[key] || key;
        }

function refreshShortcutUI(keyName) {
            const sc = appSettings.shortcuts;
            const keys = keyName ? [keyName] : Object.keys(sc);
            keys.forEach(k => {
                const el = typeof document !== 'undefined' ? document.querySelector(`[data-shortcut="${k}"]`) : null;
                if (!el) return;
                let v = sc[k];
                let display = v;
                if (v === ' ') display = 'Space';
                else if (v === 'ArrowLeft') display = '←';
                else if (v === 'ArrowRight') display = '→';
                else if (v === 'ArrowUp') display = '↑';
                else if (v === 'ArrowDown') display = '↓';
                else if (v.length === 1) display = v.toUpperCase();
                el.textContent = display;
            });
        }

/* 刷新所有设置控件到当前值 */
function refreshSettingsUI() {
            refreshShortcutUI();
            refreshDropdowns();
            refreshPerformanceUI();
            /* 输出设备（296 自挂载）：重开面板 / 切语言时重枚举设备并重译标签
               —— 设备列表是运行时的，不重枚举会停在打开面板那一刻的快照 */
            if (typeof Aria.__audioOutputRefresh === 'function') Aria.__audioOutputRefresh();
            /* WASAPI 独占开关（298 自挂载）：重开面板时把 .on 拉回真实状态——
               引擎可能因为体检失败/加载失败自行回退了，UI 不能停在用户点过的位置 */
            if (typeof Aria.__nativeOutputRefresh === 'function') Aria.__nativeOutputRefresh();
            
            // 1. 播放设置
            const setPreservesPitch = document.getElementById('setPreservesPitch');
            if (setPreservesPitch && appSettings.playback) {
                setPreservesPitch.classList.toggle('on', !!appSettings.playback.preservesPitch);
            }
            const setAutoPlayNext = document.getElementById('setAutoPlayNext');
            if (setAutoPlayNext && appSettings.playback) {
                setAutoPlayNext.classList.toggle('on', !!appSettings.playback.autoPlayNext);
            }
            const setStartFade = document.getElementById('setStartFade');
            if (setStartFade && appSettings.playback) {
                setStartFade.classList.toggle('on', appSettings.playback.startFade !== false);
            }
            const setHearingGuard = document.getElementById('setHearingGuard');
            if (setHearingGuard && appSettings.playback) {
                setHearingGuard.classList.toggle('on', appSettings.playback.hearingGuard !== false);
            }
            const setPracticeMode = document.getElementById('setPracticeMode');
            if (setPracticeMode && appSettings.playback) {
                const pmOn = appSettings.playback.practiceMode === true;
                setPracticeMode.classList.toggle('on', pmOn);
                const prRow = document.getElementById('practiceRateRow');
                if (prRow) prRow.style.display = pmOn ? '' : 'none';
            }
            const setTransitionMode = document.getElementById('setTransitionMode');
            if (setTransitionMode && appSettings.playback) {
                const tMode = (appSettings.playback.automix && appSettings.playback.automix.enabled)
                    ? 'automix'
                    : (appSettings.playback.fadeInOut ? 'fade' : 'direct');
                setTransitionMode.querySelectorAll('.setting-btn').forEach(b => {
                    b.classList.toggle('active', b.dataset.val === tMode);
                });
                const fadeRow = document.getElementById('rowFadeDuration');
                if (fadeRow) fadeRow.style.display = tMode === 'fade' ? '' : 'none';
                const amRow = document.getElementById('automixModeRow');
                if (amRow) amRow.style.display = tMode === 'automix' ? '' : 'none';
                const amSkipRow = document.getElementById('automixSkipAlbumRow');
                if (amSkipRow) amSkipRow.style.display = tMode === 'automix' ? '' : 'none';
            }
            const setFadeDuration = document.getElementById('setFadeDuration');
            const setFadeDurationVal = document.getElementById('setFadeDurationVal');
            if (setFadeDuration && appSettings.playback) {
                setFadeDuration.value = appSettings.playback.fadeDuration ?? 300;
                if (setFadeDurationVal) setFadeDurationVal.textContent = setFadeDuration.value;
            }
            const setRetryOnFail = document.getElementById('setRetryOnFail');
            if (setRetryOnFail && appSettings.playback) {
                setRetryOnFail.classList.toggle('on', !!appSettings.playback.retryOnFail);
                const rowRc = document.getElementById('rowRetryCount');
                if (rowRc) rowRc.style.display = appSettings.playback.retryOnFail ? '' : 'none';
            }
            const setRetryCount = document.getElementById('setRetryCount');
            const setRetryCountVal = document.getElementById('setRetryCountVal');
            if (setRetryCount && appSettings.playback) {
                setRetryCount.value = appSettings.playback.retryCount ?? 2;
                if (setRetryCountVal) setRetryCountVal.textContent = setRetryCount.value;
            }
            const setRememberLastRoute = document.getElementById('setRememberLastRoute');
            if (setRememberLastRoute && appSettings.interface) {
                setRememberLastRoute.classList.toggle('on', appSettings.interface.rememberLastRoute !== false);
            }
            const setAutoLocalWordAlign = document.getElementById('setAutoLocalWordAlign');
            if (setAutoLocalWordAlign && appSettings.interface) {
                setAutoLocalWordAlign.classList.toggle('on', Boolean(appSettings.interface.autoLocalWordAlign));
            }
            const setReducedMotion = document.getElementById('setReducedMotion');
            if (setReducedMotion && appSettings.interface) {
                setReducedMotion.classList.toggle('on', Boolean(appSettings.interface.reducedMotion));
            }
            const setGlobalQuality = document.getElementById('setGlobalQuality');
            if (setGlobalQuality && appSettings.quality) {
                const q = appSettings.quality;
                let activeTier = '';
                if (q.qqPlayback === '128' && q.neteasePlayback === 'standard' && q.kugouPlayback === '128') activeTier = 'standard';
                else if (q.qqPlayback === '320' && q.neteasePlayback === 'exhigh' && q.kugouPlayback === '320') activeTier = 'high';
                else if (q.qqPlayback === 'flac' && q.neteasePlayback === 'lossless' && q.kugouPlayback === 'flac') activeTier = 'lossless';
                else if ((q.qqPlayback === 'atmos' || q.qqPlayback === 'master') && q.neteasePlayback === 'hires' && q.kugouPlayback === 'high') activeTier = 'hires';
                setGlobalQuality.querySelectorAll('.setting-btn').forEach(b => {
                    b.classList.toggle('active', b.dataset.val === activeTier);
                });
            }
            const npBadge = document.getElementById('nowPlayingFoldBadge');
            if (npBadge && appSettings.nowPlaying) {
                const enLang = (globalThis.AriaI18n && globalThis.AriaI18n.getLanguage() === 'en-US');
                const npOn = Boolean(appSettings.nowPlaying.enabled);
                npBadge.textContent = npOn ? (enLang ? 'Active' : '已启用') : (enLang ? 'Off' : '未启用');
                npBadge.classList.toggle('is-active', npOn);
            }

            // 2. 背景设置
            const setDynamicBg = document.getElementById('setDynamicBg');
            if (setDynamicBg && appSettings.background) {
                setDynamicBg.classList.toggle('on', !!appSettings.background.dynamicBg);
            }
            const setBgBlur = document.getElementById('setBgBlur');
            const setBgBlurVal = document.getElementById('setBgBlurVal');
            if (setBgBlur && appSettings.background) {
                setBgBlur.value = appSettings.background.blur ?? 60;
                if (setBgBlurVal) setBgBlurVal.textContent = setBgBlur.value + 'px';
            }
            const setBgBrightness = document.getElementById('setBgBrightness');
            const setBgBrightnessVal = document.getElementById('setBgBrightnessVal');
            if (setBgBrightness && appSettings.background) {
                const bVal = Math.round((appSettings.background.brightness ?? 0.35) * 100);
                setBgBrightness.value = bVal;
                if (setBgBrightnessVal) setBgBrightnessVal.textContent = bVal + '%';
            }
            const setSwayEnabled = document.getElementById('setSwayEnabled');
            if (setSwayEnabled && appSettings.background) {
                setSwayEnabled.classList.toggle('on', !!appSettings.background.swayEnabled);
            }
            const setSwayAmp = document.getElementById('setSwayAmp');
            const setSwayAmpVal = document.getElementById('setSwayAmpVal');
            if (setSwayAmp && appSettings.background) {
                setSwayAmp.value = appSettings.background.swayAmp ?? 12;
                if (setSwayAmpVal) setSwayAmpVal.textContent = setSwayAmp.value + '°';
            }
            const setSwayDuration = document.getElementById('setSwayDuration');
            const setSwayDurationVal = document.getElementById('setSwayDurationVal');
            if (setSwayDuration && appSettings.background) {
                setSwayDuration.value = appSettings.background.swayDuration ?? 16;
                if (setSwayDurationVal) setSwayDurationVal.textContent = setSwayDuration.value + 's';
            }
            if (appSettings.background) {
                const bgOn = !!appSettings.background.dynamicBg;
                const swOn = bgOn && !!appSettings.background.swayEnabled;
                for (const id of ['rowBgBlur', 'rowBgBrightness', 'rowBgSway']) {
                    const row = document.getElementById(id);
                    if (row) row.style.display = bgOn ? '' : 'none';
                }
                for (const id of ['rowBgSwayAmp', 'rowBgSwayDuration']) {
                    const row = document.getElementById(id);
                    if (row) row.style.display = swOn ? '' : 'none';
                }
            }
            /* MV 动态背景（2026-10-03）：开关默认视为**开**（与 101 的 bgSettings 同口径），
               压暗 percent / 模糊 px 的换算也只在这里写一次。 */
            const setMvBg = document.getElementById('setMvBg');
            if (setMvBg && appSettings.background) {
                setMvBg.classList.toggle('on', appSettings.background.mvBg !== false);
            }
            const setMvDim = document.getElementById('setMvDim');
            const setMvDimVal = document.getElementById('setMvDimVal');
            if (setMvDim && appSettings.background) {
                const d = Math.round((appSettings.background.mvDim ?? 0.45) * 100);
                setMvDim.value = d;
                if (setMvDimVal) setMvDimVal.textContent = d + '%';
            }
            const setMvBlur = document.getElementById('setMvBlur');
            const setMvBlurVal = document.getElementById('setMvBlurVal');
            if (setMvBlur && appSettings.background) {
                const b = appSettings.background.mvBlur ?? 8;
                setMvBlur.value = b;
                if (setMvBlurVal) setMvBlurVal.textContent = b + 'px';
            }
            const setMvUpscale = document.getElementById('setMvUpscale');
            if (setMvUpscale && appSettings.background) {
                setMvUpscale.classList.toggle('on', appSettings.background.mvUpscale !== false);
            }
            const setMvSync = document.getElementById('setMvSync');
            if (setMvSync && appSettings.background) {
                setMvSync.classList.toggle('on', appSettings.background.mvSync !== false);
            }
            if (appSettings.background) {
                const mvOn = appSettings.background.mvBg !== false;
                const upOn = mvOn && appSettings.background.mvUpscale !== false;
                for (const id of ['rowMvDim', 'rowMvBlur', 'rowMvUpscale', 'mvAdvancedFold']) {
                    const row = document.getElementById(id);
                    if (row) row.style.display = mvOn ? '' : 'none';
                }
                const tierRow = document.getElementById('rowMvUpscaleTier');
                if (tierRow) tierRow.style.display = upOn ? '' : 'none';
            }

            // 3. 界面设置
            const setGlassStrength = document.getElementById('setGlassStrength');
            const setGlassStrengthVal = document.getElementById('setGlassStrengthVal');
            if (setGlassStrength && appSettings.interface) {
                setGlassStrength.value = appSettings.interface.glassStrength ?? 40;
                if (setGlassStrengthVal) setGlassStrengthVal.textContent = setGlassStrength.value + 'px';
            }
            const curTheme = (appSettings.interface && appSettings.interface.themeColor) || '#E8BE6A';
            const normTheme = String(curTheme).trim().toLowerCase();
            document.querySelectorAll('.setting-color-row[data-var="themeColor"]').forEach(themeContainer => {
                let matched = false;
                themeContainer.querySelectorAll('.color-swatch').forEach(sw => {
                    const sc = String(sw.dataset.color || '').trim().toLowerCase();
                    const hit = sc !== '__custom__' && sc === normTheme;
                    sw.classList.toggle('active', hit);
                    if (hit) matched = true;
                });
                const customSw = themeContainer.querySelector('.color-swatch.custom');
                if (customSw) customSw.classList.toggle('active', !matched);
            });

            // 4. 音效设置
            /* ★ 空间音频 + 虚拟声场（P1 虚拟声场 / P2 空间音频）：开关态回填 + 档位高亮。
               直接操作 DOM 而不调 200 的内部函数 —— 220 不 import 200（既有分层），
               且此处只需「把 UI 拉回 appSettings 的真实值」这一件事。
               ★ P2 起**不再有独占置灰**：独占路径由 Rust 侧承担（native_audio_set_spatial），
                 方案 §4「P2 补 Rust 侧后解除」已落地。 */
            if (appSettings.audio) {
                const backfillToggle = (id, on) => {
                    const el = document.getElementById(id);
                    if (el) el.classList.toggle('on', !!on);
                };
                const backfillGroup = (id, cur) => {
                    const g = document.getElementById(id);
                    if (!g) return;
                    g.querySelectorAll('.setting-btn').forEach(b => {
                        b.classList.toggle('active', b.dataset.val === cur);
                    });
                };
                const backfillRow = (id, on) => {
                    const r = document.getElementById(id);
                    if (r) r.style.display = on ? '' : 'none';
                };

                /* —— 空间音频（P2）—— */
                const spOn = !!appSettings.audio.spatialAudio;
                backfillToggle('setSpatialAudio', spOn);
                backfillRow('rowSpatialStrength', spOn);
                backfillRow('rowSpatialIr', spOn);
                backfillGroup('setSpatialStrength', appSettings.audio.spatialStrength || 'light');
                backfillGroup('setSpatialIr', appSettings.audio.spatialIr || 'near');

                /* —— 虚拟声场（P1）—— */
                const stOn = !!appSettings.audio.virtualStage;
                backfillToggle('setVirtualStage', stOn);
                backfillRow('rowStageStrength', stOn);
                backfillGroup('setStageStrength', appSettings.audio.stageStrength || 'light');

                /* —— 输出声道（需求 20）—— */
                backfillGroup('setChannelMode', appSettings.audio.channelMode || 'stereo');

                /* —— 歌曲音量平衡 —— */
                const lnOn = appSettings.audio.loudnessNorm !== false;
                backfillToggle('setLoudnessNorm', lnOn);
                backfillRow('rowLoudnessStrength', lnOn);
                backfillGroup('setLoudnessStrength', appSettings.audio.loudnessStrength || 'normal');
            }

            // 5. 快捷键与跳转步长
            const setSeekStep = document.getElementById('setSeekStep');
            const setSeekStepInput = document.getElementById('setSeekStepInput');
            if (setSeekStep && appSettings.playback) {
                const sStep = appSettings.playback.seekStep ?? 5;
                setSeekStep.value = sStep;
                if (setSeekStepInput) setSeekStepInput.value = sStep;
            }

            // 6. AI 设置
            const setAiApiKey = document.getElementById('setAiApiKey');
            if (setAiApiKey && appSettings.ai) setAiApiKey.value = appSettings.ai.apiKey || '';
            const setAiApiBase = document.getElementById('setAiApiBase');
            if (setAiApiBase && appSettings.ai) setAiApiBase.value = appSettings.ai.apiBase || '';
            const setAiModel = document.getElementById('setAiModel');
            if (setAiModel && appSettings.ai) setAiModel.value = appSettings.ai.model || '';
            const setAiEnabled = document.getElementById('setAiEnabled');
            if (setAiEnabled && appSettings.ai) setAiEnabled.classList.toggle('on', !!appSettings.ai.enabled);
            const isGeminiProv = !appSettings.ai || (appSettings.ai.provider || 'gemini') === 'gemini';
            const setAiUseProxy = document.getElementById('setAiUseProxy');
            if (setAiUseProxy && appSettings.ai) {
                setAiUseProxy.classList.toggle('on', appSettings.ai.useProxy !== false);
                const proxyRow = setAiUseProxy.closest ? setAiUseProxy.closest('.setting-row') : null;
                if (proxyRow) proxyRow.style.display = isGeminiProv ? '' : 'none';
            }
            const setAiProxyToken = document.getElementById('setAiProxyToken');
            if (setAiProxyToken) {
                const tokenRow = setAiProxyToken.closest ? setAiProxyToken.closest('.setting-row') : null;
                if (tokenRow) tokenRow.style.display = isGeminiProv ? '' : 'none';
            }

            /* 刷新当前歌曲 AI 分析状态 */
            if (typeof currentAiTheme !== 'undefined' && currentAiTheme) {
                try {
                    updateAiSettingsPreview(currentAiTheme, '已分析', currentAiTheme.description || `情绪：${currentAiTheme.mood || '未知'} · 风格：${currentAiTheme.animation_style || '默认'}`);
                } catch (e) { logCatch('shortcutsViewmode', e); }
            } else if (typeof isAiAnalyzing !== 'undefined' && isAiAnalyzing) {
                const statusText = document.getElementById('aiStatusText');
                const statusDetail = document.getElementById('aiStatusDetail');
                if (statusText) statusText.textContent = '正在分析...';
                if (statusDetail && currentSongData) statusDetail.textContent = `《${currentSongData.title || currentSongData.song}》- ${currentSongData.artist || currentSongData.singer}`;
            } else {
                const statusText = document.getElementById('aiStatusText');
                const statusDetail = document.getElementById('aiStatusDetail');
                if (statusText) {
                    const _aiProvCfg = AI_PROVIDERS[(appSettings.ai && appSettings.ai.provider) || 'openai'] || {};
                    const hasKey = Boolean(_aiProvCfg.noAuthRequired || (appSettings.ai && appSettings.ai.apiKey && appSettings.ai.apiKey.trim().length >= 5));
                    statusText.textContent = hasKey ? '未分析' : '未配置 Key';
                }
                if (statusDetail) {
                    statusDetail.textContent = currentSongData ? `《${currentSongData.title || currentSongData.song}》待分析` : '播放歌曲后自动分析';
                }
            }
            
            // 7. 刷新外观设置模式
            if (previewEngineInstance) {
                const activeMode = previewEngineInstance.currentMode || currentViewMode || 'cover';
                if (typeof Aria.__syncModeSectionValues === 'function') Aria.__syncModeSectionValues(activeMode);
            }

            /* 刷新 AI 缓存数量显示 */
            aiCacheCount().then(cnt => {
                const cacheInfoEl = typeof document !== 'undefined' ? document.getElementById('aiCacheInfo') : null;
                if (cacheInfoEl) cacheInfoEl.textContent = `已缓存 ${cnt} 首歌曲的分析结果`;
            }).catch((e) => logCatch('shortcutsViewmode', e));
        }

/* ========== 性能设置初始化 ========== */
function initPerformanceSettings() {
            /* 性能等级按钮组 */
            const perfSaved = getPerformanceSettings();
            const currentProfile = perfSaved ? perfSaved.profile : 'medium';

            bindBtnGroup('setPerformanceProfile', currentProfile, (v) => {
                applyPerformanceProfile(v);
                savePerformanceSettings({
                    profile: v,
                    manuallyConfigured: true,
                    configuredAt: Date.now()
                });
                refreshPerformanceUI();
                /* 应用设置到界面 */
                applyAllSettings();
                showSettingsHint(`已切换到${PERFORMANCE_PROFILES[v].name}模式`);
            });

            /* 自动检测按钮 */
document.getElementById('setAutoDetectPerf')?.addEventListener('click', async () => {
                const btn = typeof document !== 'undefined' ? document.getElementById('setAutoDetectPerf') : null;
                btn.textContent = '检测中...';
                btn.disabled = true;

                const result = await autoDetectAndApplyPerformance(false);

                btn.textContent = '立即检测';
                btn.disabled = false;

                /* 更新UI */
                refreshPerformanceUI();
                applyAllSettings();

                /* 显示结果对话框 */
                showPerformanceDialog(result);
            });

            /* ★ 恢复推荐性能配置（同时清空「视觉开销」手动覆盖 → 重新按硬件检测） */
            const resetRecommendedBtn = document.getElementById('btnResetPerfRecommended');
            if (resetRecommendedBtn) {
                resetRecommendedBtn.addEventListener('click', async () => {
                    const btn = document.getElementById('btnResetPerfRecommended');
                    if (btn) { btn.textContent = '重置中...'; btn.disabled = true; }
                    try { localStorage.removeItem('perf_vfx_overrides_v1'); } catch (e) { logCatch('shortcutsViewmode', e); }
                    /* ★ 滑杆偏好必须一起清：这两个按钮号称「恢复推荐/出厂配置」，
                       留着 interface.vfxIntensity 的话下次读取仍会叠上用户拖过的强度，
                       等于按钮撒了谎（清法由 295 分片提供，键属它自己写入的）。 */
                    if (typeof Aria.__resetVfxIntensity === 'function') Aria.__resetVfxIntensity();
                    const result = await autoDetectAndApplyPerformance(false);
                    if (btn) { btn.textContent = '恢复推荐配置'; btn.disabled = false; }
                    if (typeof initVisualOverheadUI === 'function') initVisualOverheadUI();
                    refreshPerformanceUI();
                    applyAllSettings();
                    showSettingsHint(`已重置为硬件推荐配置（${PERFORMANCE_PROFILES[result.profile].name}）`);
                });
            }

            /* ★ 恢复出厂性能配置按钮（同时清空「视觉开销」手动覆盖）
               ★ 二次确认（2026-09-22 操作性自查）：破坏性操作此前一键直执行，
               误触即丢失全部手动微调——改走 aria-dialog 确认框 */
            document.getElementById('btnResetPerfFactory')?.addEventListener('click', () => {
                const doReset = () => {
                    try { localStorage.removeItem('perf_vfx_overrides_v1'); } catch (e) { logCatch('shortcutsViewmode', e); }
                    if (typeof Aria.__resetVfxIntensity === 'function') Aria.__resetVfxIntensity();
                    applyPerformanceProfile('high');
                    savePerformanceSettings({
                        profile: 'high',
                        manuallyConfigured: false,
                        configuredAt: Date.now()
                    });
                    if (typeof initVisualOverheadUI === 'function') initVisualOverheadUI();
                    refreshPerformanceUI();
                    applyAllSettings();
                    showSettingsHint('已恢复出厂默认性能配置（高性能）');
                };
                if (typeof window !== 'undefined' && typeof window.showGlassConfirm === 'function') {
                    /* 走统一毛玻璃确认弹窗（021-aria-dialog），无则退回原生 confirm */
                    window.showGlassConfirm({
                        title: '恢复出厂性能配置？',
                        desc: '将清空全部「视觉开销」手动微调并回到高性能档，操作不可撤销。',
                        okText: '恢复',
                        danger: true
                    }).then((ok) => { if (ok) doReset(); }).catch((e) => logCatch('shortcutsViewmode', e));
                } else if (typeof window !== 'undefined' && window.confirm && window.confirm('恢复出厂性能配置？将清空全部手动微调，操作不可撤销。')) {
                    doReset();
                } else {
                    doReset();
                }
            });

            /* ★「调试模式」实时 FPS / 硬件参数浮窗开关（持久化到 appSettings.interface.perfDebugHud） */
            const debugBtn = document.getElementById('setPerfDebugMode');
            const initialDebugOn = Boolean(appSettings && appSettings.interface && appSettings.interface.perfDebugHud);
            if (debugBtn) {
                debugBtn.classList.toggle('on', initialDebugOn);
                if (!debugBtn.dataset.debugBound) {
                    debugBtn.dataset.debugBound = '1';
                    debugBtn.addEventListener('click', () => {
                        const next = !debugBtn.classList.contains('on');
                        debugBtn.classList.toggle('on', next);
                        if (!appSettings.interface) appSettings.interface = {};
                        appSettings.interface.perfDebugHud = next;
                        saveSettings();
                        if (typeof Aria !== 'undefined' && typeof Aria.__setPerfDebugHud === 'function') {
                            Aria.__setPerfDebugHud(next);
                        }
                        showSettingsHint(next ? '已开启实时调试浮窗（可拖动）' : '已关闭实时调试浮窗');
                    });
                }
            }
            if (initialDebugOn && typeof Aria !== 'undefined' && typeof Aria.__setPerfDebugHud === 'function') {
                Aria.__setPerfDebugHud(true);
            }

            /* ★「失焦即深度休眠（单屏/游戏省电）」开关（持久化到 appSettings.interface.bgHibernateOnBlur） */
            const blurHibernateBtn = document.getElementById('setBgHibernateOnBlur');
            const initialBlurHibernate = Boolean(appSettings && appSettings.interface && appSettings.interface.bgHibernateOnBlur);
            if (blurHibernateBtn) {
                blurHibernateBtn.classList.toggle('on', initialBlurHibernate);
                if (!blurHibernateBtn.dataset.bound) {
                    blurHibernateBtn.dataset.bound = '1';
                    blurHibernateBtn.addEventListener('click', () => {
                        const next = !blurHibernateBtn.classList.contains('on');
                        blurHibernateBtn.classList.toggle('on', next);
                        if (!appSettings.interface) appSettings.interface = {};
                        appSettings.interface.bgHibernateOnBlur = next;
                        saveSettings();
                        syncBackgroundThrottle('prefs-updated');
                        showSettingsHint(next ? '已开启失焦即深度休眠' : '已关闭失焦即深度休眠');
                    });
                }
            }

            /* ★「全屏游戏时自动隐藏桌面歌词」开关（持久化到 appSettings.interface.gameAutoHideOverlays，联动 Rust Win32 检测） */
            const gameAutoHideBtn = document.getElementById('setGameAutoHideOverlays');
            const initialGameAutoHide = Boolean(appSettings && appSettings.interface && appSettings.interface.gameAutoHideOverlays);
            if (gameAutoHideBtn) {
                gameAutoHideBtn.classList.toggle('on', initialGameAutoHide);
                if (!gameAutoHideBtn.dataset.bound) {
                    gameAutoHideBtn.dataset.bound = '1';
                    gameAutoHideBtn.addEventListener('click', () => {
                        const next = !gameAutoHideBtn.classList.contains('on');
                        gameAutoHideBtn.classList.toggle('on', next);
                        if (!appSettings.interface) appSettings.interface = {};
                        appSettings.interface.gameAutoHideOverlays = next;
                        saveSettings();
                        try {
                            const TA = typeof window !== 'undefined' ? window.__TAURI__ : null;
                            const invoke = TA && TA.core && typeof TA.core.invoke === 'function' ? TA.core.invoke.bind(TA.core) : null;
                            if (invoke) invoke('set_game_auto_hide_overlays', { enabled: next }).catch((e) => logCatch('shortcutsViewmode', e));
                        } catch (e) {
                            logCatch('shortcutsViewmode', e);
                        }
                        showSettingsHint(next ? '已开启全屏游戏自动隐藏桌面歌词' : '已关闭全屏游戏自动隐藏桌面歌词');
                    });
                }
            }

            /* ★「视觉开销」手动微调：渲染缩放 + 各模式特效开关 */
            initVisualOverheadUI();

            /* 初始刷新硬件信息显示 */
            refreshPerformanceUI();
        }

/* 「视觉开销」手动微调初始化与状态同步 */
let _vfxBound = false;
function initVisualOverheadUI() {
            const vfxKeys = [
                ['vfxPvBloom', 'pvBloom'],
                ['vfxWcParticles', 'wcParticles'],
                ['vfxTunnelParticles', 'tunnelParticles'],
                ['vfxDimParticles', 'dimParticles']
            ];

            function syncVfxUI() {
                const cur = getPerfVfx();
                const o = getVfxOverrides();
                const slider = document.getElementById('vfxRenderScale');
                if (slider) {
                    const v = o.renderScale !== undefined ? o.renderScale : cur.renderScale;
                    slider.value = String(v !== undefined ? v : 1);
                    const span = document.querySelector('[data-val="vfxRenderScale"]');
                    if (span) span.textContent = Math.round((v !== undefined ? v : 1) * 100) + '%';
                }
                vfxKeys.forEach(([id, key]) => {
                    const el = document.getElementById(id);
                    if (!el) return;
                    const on = o[key] !== undefined ? o[key] : (cur[key] !== false && cur[key] !== undefined);
                    el.classList.toggle('on', !!on);
                });
            }

            function reapplyPerfProfile() {
                const saved = getPerformanceSettings();
                const prof = (saved && saved.profile) ? saved.profile : 'medium';
                try {
                    applyPerformanceProfile(prof);
                } catch(e) { logWarn('shortcutsViewmode', '应用性能配置失败:', e); }
                try { applyAllSettings(); } catch (e) { logCatch('shortcutsViewmode', e); }
            }

            if (!_vfxBound) {
                _vfxBound = true;
                const slider = document.getElementById('vfxRenderScale');
                if (slider) {
                    slider.addEventListener('input', (e) => {
                        const v = parseFloat(e.target.value);
                        if (isNaN(v)) return;
                        setVfxOverride('renderScale', v);
                        const span = document.querySelector('[data-val="vfxRenderScale"]');
                        if (span) span.textContent = Math.round(v * 100) + '%';
                        reapplyPerfProfile();
                    });
                }
                vfxKeys.forEach(([id, key]) => {
                    const el = document.getElementById(id);
                    if (!el) return;
                    el.addEventListener('click', () => {
                        const turnOn = !el.classList.contains('on');
                        setVfxOverride(key, turnOn);
                        syncVfxUI();
                        reapplyPerfProfile();
                    });
                });
            }

            syncVfxUI();
            /* 动效强度滑杆属 295 分片（自带 i18n，不把这个热文件变成「自译文件」） */
            if (typeof Aria.__syncVfxIntensity === 'function') Aria.__syncVfxIntensity();
        }

/* 仅刷新「视觉开销」控件状态（设置面板打开/档位切换时调用，不重复绑定） */
function refreshVfxOverheadUI() {
            if (!_vfxBound) initVisualOverheadUI();
            else {
                const cur = getPerfVfx();
                const o = getVfxOverrides();
                const slider = document.getElementById('vfxRenderScale');
                if (slider) {
                    const v = o.renderScale !== undefined ? o.renderScale : cur.renderScale;
                    slider.value = String(v !== undefined ? v : 1);
                    const span = document.querySelector('[data-val="vfxRenderScale"]');
                    if (span) span.textContent = Math.round((v !== undefined ? v : 1) * 100) + '%';
                }
                [
                    ['vfxPvBloom', 'pvBloom'],
                    ['vfxWcParticles', 'wcParticles'],
                    ['vfxTunnelParticles', 'tunnelParticles'],
                    ['vfxDimParticles', 'dimParticles']
                ].forEach(([id, key]) => {
                    const el = document.getElementById(id);
                    if (!el) return;
                    const on = o[key] !== undefined ? o[key] : (cur[key] !== false && cur[key] !== undefined);
                    el.classList.toggle('on', !!on);
                });
                /* 档位变了 → 「跟随」态的等效位置与说明都要重算（滑杆属 295 分片） */
                if (typeof Aria.__syncVfxIntensity === 'function') Aria.__syncVfxIntensity();
            }
        }

/* 刷新性能设置UI */
function refreshPerformanceUI() {
            const perfSaved = getPerformanceSettings();
            const hw = perfSaved ? perfSaved.hardware : null;
            const profile = perfSaved ? perfSaved.profile : 'medium';
            const isEn = (globalThis.AriaI18n && globalThis.AriaI18n.getLanguage() === 'en-US');
            const yes = isEn ? 'Yes' : '是';
            const no = isEn ? 'No' : '否';

            /* 更新硬件信息显示（★ GPU 显示清洗后的真实型号，无 ANGLE 别名包装；
               旧缓存数据里存的是原始串，显示时再兜底清洗一次） */
            if (hw) {
                const tierLabel = hw.gpuTier ? ` [${hw.gpuTier}${hw.hasWebgl2 ? ' · WebGL2' : ''}]` : '';
                document.getElementById('hwGpu').textContent = (cleanGpuName(hw.gpu) || hw.gpu || (isEn ? 'Unknown' : '未知')) + tierLabel;
                document.getElementById('hwCpu').textContent = (hw.cpuCores || '?') + (isEn ? ' cores' : ' 核');
                document.getElementById('hwMemory').textContent = (hw.memoryCapped ? '>=' : '') + (hw.memory || '?') + ' GB';
                document.getElementById('hwResolution').textContent =
                    (hw.screenWidth && hw.screenHeight)
                        ? `${hw.screenWidth}×${hw.screenHeight}`
                        : `${window.screen.width}×${window.screen.height}`;
                document.getElementById('hwPixelRatio').textContent =
                    (hw.pixelRatio || 1) + 'x';
                const scaleMax = hw.scoreScale || (hw.performanceScore > 12 ? 100 : 12);
                document.getElementById('hwScore').textContent =
                    (hw.performanceScore ?? '--') + ` / ${scaleMax}`;
            } else {
                /* 显示当前浏览器信息 */
                document.getElementById('hwGpu').textContent = isEn ? 'Click Detect' : '点击检测以获取';
                document.getElementById('hwCpu').textContent = (navigator.hardwareConcurrency || '?') + (isEn ? ' cores' : ' 核');
                document.getElementById('hwMemory').textContent = (navigator.deviceMemory || '?') + ' GB';
                document.getElementById('hwResolution').textContent = window.screen.width + '×' + window.screen.height;
                document.getElementById('hwPixelRatio').textContent = (window.devicePixelRatio || 1) + 'x';
                document.getElementById('hwScore').textContent = '--';
            }
            const debugBtn = document.getElementById('setPerfDebugMode');
            if (debugBtn) {
                debugBtn.classList.toggle('on', Boolean(appSettings && appSettings.interface && appSettings.interface.perfDebugHud));
            }

            /* 更新当前配置效果紧凑摘要条（单行药丸，替代原 7 行大只读块） */
            const p = PERFORMANCE_PROFILES[profile];
            const peEl = document.getElementById('profileEffectItems');
            if (peEl && p) {
                const bgState = p.background.dynamicBg
                    ? (p.background.swayEnabled ? (isEn ? 'Dynamic BG · Sway' : '动态背景 · 摇摆') : (isEn ? 'Dynamic BG' : '动态背景'))
                    : (isEn ? 'Static BG' : '静态背景');
                const pills = [
                    bgState,
                    `${isEn ? 'Blur' : '背景模糊'} ${p.background.blur}px`,
                    `${isEn ? 'Glass' : '毛玻璃'} ${p.interface.glassStrength}px`,
                    `${isEn ? 'Lyric Blur' : '歌词模糊'} ${p.lyrics.blurLevel}`,
                    `${isEn ? 'Trans' : '译文'} ${p.lyrics.showTranslation ? yes : no}`,
                ];
                peEl.innerHTML = pills.map((label) => `<span class="perf-effect-pill">${esc(label)}</span>`).join('');
            }

            /* 更新按钮组选中状态 */
            const btnGroup = typeof document !== 'undefined' ? document.getElementById('setPerformanceProfile') : null;
            if (btnGroup) {
                btnGroup.querySelectorAll('.setting-btn').forEach(btn => {
                    btn.classList.toggle('active', btn.dataset.val === profile);
                });
            }

            /* 如果当前已分析出 AI 主题，同步渲染 AI 主题信息与色块列表 */
            if (typeof currentAiTheme !== 'undefined' && currentAiTheme) {
                try { updateAiSettingsPreview(currentAiTheme); } catch (e) { logCatch('shortcutsViewmode', e); }
            }

            /* ★ 同步「视觉开销」手动微调控件状态 */
            if (typeof refreshVfxOverheadUI === 'function') refreshVfxOverheadUI();
        }

/* ========== 自定义下拉选择器（委托给 ui/settingsPrimitives.js） ========== */
/* DROPDOWN_OPTIONS 已提升至顶部 */
function decorateAiProviderDropdownEl(opt, el) {
            if (!opt || !el) return;
            const labelText = el.textContent || opt.label || '';
            el.textContent = '';
            el.appendChild(createAiProviderIconEl(String(opt.value || 'custom')));
            const span = document.createElement('span');
            span.className = 'setting-dd-lbl';
            span.textContent = labelText;
            el.appendChild(span);
        }

function initCustomDropdowns() {
            ensureDropdownDocClose();

            document.querySelectorAll('.setting-dropdown').forEach(dd => {
                /* ★ 开合事件唯一挂载点：若 trigger 已被其他模块预建，只补绑开合事件 */
                const existingTrigger = dd.querySelector('.setting-dropdown-trigger');
                if (existingTrigger) {
                    bindDropdownToggle(dd, existingTrigger);
                    return;
                }

                const setting = dd.dataset.setting;
                if (!setting) return;
                const options = DROPDOWN_OPTIONS[setting] || [];
                const currentVal = getSettingValue(setting);
                const extraOpts = setting === 'aiProvider'
                    ? { decorateItem: decorateAiProviderDropdownEl, decorateTrigger: decorateAiProviderDropdownEl }
                    : {};
                mountDropdown(dd, options, currentVal, {
                    ...extraOpts,
                    onSelect: (opt) => setSettingValue(setting, opt.value),
                });
            });
        }

function refreshDropdowns() {
            document.querySelectorAll('.setting-dropdown').forEach(dd => {
                const setting = dd.dataset.setting;
                /* ★ fontFamily 下拉由 refreshFontDropdown（215-multilang-fonts）私有管理 */
                if (!setting || setting === 'fontFamily') return;
                const options = DROPDOWN_OPTIONS[setting] || [];
                const currentVal = getSettingValue(setting);
                syncDropdownSelection(dd, currentVal, options, { fallbackFirst: true });
            });
        }

/* 导出/导入 */
function downloadJSON(data, filename) {
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            a.click();
            URL.revokeObjectURL(url);
            showSettingsHint('已导出 ' + filename);
        }

function importData(data) {
            let imported = 0;
            if (Array.isArray(data)) {
                /* 单独收藏或歌单 */
                if (data.length > 0 && data[0].songs) {
                    savePlaylists(data);
                    imported = 1;
                } else {
                    saveFavorites(data);
                    imported = 1;
                }
            } else if (data.favorites || data.playlists || data.settings || data.eq) {
                /* 全部数据 */
                if (data.favorites) { saveFavorites(data.favorites); imported++; }
                if (data.playlists) { savePlaylists(data.playlists); imported++; }
                if (data.settings) {
                    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(data.settings));
                    loadSettings();
                    applyAllSettings();
                    imported++;
                }
                if (data.eq) {
                    localStorage.setItem(EQ_STORAGE_KEY, JSON.stringify(data.eq));
                    imported++;
                }
            }
            showSettingsHint(imported > 0 ? `导入成功（${imported} 项）` : '未识别到有效数据');
        }

function showSettingsHint(text) {
            const hint = document.createElement('div');
            hint.textContent = text;
            hint.style.cssText = 'position:fixed;bottom:84px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,0.82);color:var(--aria-accent, var(--theme-color));padding:8px 20px;border-radius:10px;font-size:13px;z-index:10001;backdrop-filter:blur(20px);transition:opacity 0.3s;pointer-events:none';
            document.body.appendChild(hint);
            setTimeout(() => { hint.style.opacity = '0'; setTimeout(() => hint.remove(), 300); }, 2000);
        }

/* ★ 底部提示浮层挂到 Aria 命名空间（2026-10-03）：MV 背景/搜索卡片这类
   「不在设置面板里」的模块也要给一次性反馈，各自复制一份 toast 会漂移。
   唯一实现留在本模块的 showSettingsHint（它本来就是这个造型）。 */
if (typeof Aria !== 'undefined') {
    Aria.showHint = showSettingsHint;
}

if (typeof window !== "undefined") window.addEventListener('load', function() {
            /* 仅在欢迎页已关闭且仍无歌曲时才回退初始化 */
            const welcomeOverlay = typeof document !== 'undefined' ? document.getElementById('welcomeOverlay') : null;
            if (!welcomeOverlay && lyrics.length === 0 && !currentSongData) {
                /* 预加载可能已将 initSongStarted 置为 true 但失败了，需重置 */
                if (preloadedSongReady === null) initSongStarted = false;
                initDefaultSong();
            }
        });

/* ========== 视图模式切换 & 底部控制栏逻辑 ========== */
/* 注意：此代码块在全局 IIFE 中，可以访问 playMode, cyclePlayMode, setPlayMode 等变量和函数 */
(function initViewMode() {
            const playerContainer = typeof document !== 'undefined' ? document.querySelector('.player-container') : null;
            const openViewModeBtn = typeof document !== 'undefined' ? document.getElementById('openViewModeBtn') : null;
            const viewModeOverlay = typeof document !== 'undefined' ? document.getElementById('viewModeOverlay') : null;
            const viewModeCloseBtn = typeof document !== 'undefined' ? document.getElementById('viewModeCloseBtn') : null;
            const viewModeCards = typeof document !== 'undefined' ? document.querySelectorAll('.view-mode-card') : null;
            const bottomControlBar = typeof document !== 'undefined' ? document.getElementById('bottomControlBar') : null;

            /* 如果必要元素不存在，提前退出 */
            if (!playerContainer || !openViewModeBtn) {
                logWarn('shortcutsViewmode', '视图切换: 必要元素不存在');
                return;
            }

            /* currentViewMode 已在顶层声明 */

            /* ========== ★ 第 16.1/16.4 节：流光隧道 AI 分析确认（token 消耗提醒） ==========
            /* 蒙德里安模式进入时不再弹出 AI 情感分析确认框：已有缓存则直接复用，无缓存直接本地就绪 */
            function ensureTunnelAnalysis(onReady) {
                const cachedTheme = (typeof currentAiTheme !== 'undefined' && currentAiTheme)
                    || (typeof window !== 'undefined' && window.currentAiTheme)
                    || state.currentAiTheme
                    || null;
                onReady(cachedTheme);
            }

            const EMPTY_VIS_AI = Object.freeze({});
            let lastSavedViewMode = '';
            let _viewSwitchGen = 0;
            let _viewSwitchRaf = 0;
            let _saveModeTimer = 0;

            function switchView(mode, opts = {}) {
                /* 已移除的模式在切换和恢复偏好时统一回到默认视图。 */
                if (mode === 'abyss' || mode === 'exposure') mode = 'cover';
                const immediate = Boolean(opts && opts.immediate);
                const prevMode = currentViewMode;
                if (prevMode === mode && !immediate) return;

                /* 0ms 即时同步卡片选中态，点击立刻反馈不卡手 */
                const liveCards = viewModeOverlay ? viewModeOverlay.querySelectorAll('.view-mode-card') : viewModeCards;
                if (liveCards && liveCards.forEach) {
                    liveCards.forEach((card) => card.classList.toggle('active', card.dataset.mode === mode));
                }

                const gen = ++_viewSwitchGen;
                if (typeof globalThis !== 'undefined' && globalThis.Aria) {
                    globalThis.Aria.__viewSwitchGeneration = gen;
                }
                if (_viewSwitchRaf) {
                    cancelAnimationFrame(_viewSwitchRaf);
                    _viewSwitchRaf = 0;
                }
                const runNow = () => {
                    if (gen !== _viewSwitchGen) return;
                    runModeSwitchTransition({
                        fromMode: prevMode,
                        toMode: mode,
                        stageEl: playerContainer,
                        immediate,
                        performSwitch: () => _performSwitchView(mode, gen),
                    });
                };
                if (immediate || typeof requestAnimationFrame !== 'function') {
                    runNow();
                } else {
                    /* 让点击反馈与弹窗收起先完成一帧绘制，再执行重型视觉器挂载，连续快切自动合并 */
                    _viewSwitchRaf = requestAnimationFrame(() => {
                        _viewSwitchRaf = 0;
                        runNow();
                    });
                }
            }

            function _performSwitchView(mode, switchGen) {
                /* Async visualizer work may finish after a rapid mode switch. Keep a cheap
                   generation guard so a stale import cannot reattach a renderer or restart its loop. */
                const isCurrentMode = () => _viewSwitchGen === switchGen && currentViewMode === mode;
                /* ★ 轻量中性柔光切换提示：取消全屏主题色实底遮罩（避免切玻璃龛等延迟编译模式时全屏闪一下主题色空屏） */
                const wasFlyin = playerContainer.classList.contains('view-flyin') || currentViewMode === 'flyin';
                const wasWordcloud = playerContainer.classList.contains('view-wordcloud')
                    || currentViewMode === 'wordcloud'
                    || !!wordcloudLayoutDone
                    || !!(typeof document !== 'undefined' && document.getElementById('wcZoom'));
                currentViewMode = mode;
                if (typeof window !== 'undefined') window.currentViewMode = mode;

                const isManagedVis = !!(mainVisManager && mainVisManager.has(mode));
                const keepViewLyrics = mode === 'lyrics' || mode === 'flyin' || mode === 'wordcloud';
                /* ★ 精确差量更新 view-* 类：只移除实际存在的旧类，并提前同步 view-cover / vis-opaque-bg，
                   让视觉器挂载前舞台与背景层一次定型，避免 3 次连续布局抖动 */
                const removable = ['view-flyin', 'view-wordcloud', 'view-pv', 'view-tunnel', 'view-dimension', 'view-letterpress', 'view-neon', 'view-tempera', 'view-jizura', 'view-prism', 'view-astrolabe', 'view-vitrail', 'view-focalcut', 'view-sumi', 'view-automaton', 'view-hakoniwa', 'view-voxelium', 'view-weave', 'view-echomap', 'view-mist', 'view-shadowplay', 'view-linebreak'];
                if (!keepViewLyrics) removable.push('view-lyrics');
                const targetViewCls = `view-${mode}`;
                const toRemove = [];
                for (let i = 0; i < removable.length; i++) {
                    const cls = removable[i];
                    if (cls !== targetViewCls && playerContainer.classList.contains(cls)) toRemove.push(cls);
                }
                for (const cls of playerContainer.classList) {
                    if (cls.startsWith('view-mod_') && cls !== targetViewCls) toRemove.push(cls);
                }
                if (toRemove.length > 0) playerContainer.classList.remove(...toRemove);

                /* ★ P4：默认（封面）模式显式标记 view-cover，作为手机版双页布局的样式作用域；
                   可视化模式（星雾/光曜等）由 mainVisManager 添加各自的 view-* 类，不标记 */
                const isDefaultCoverMode = !isManagedVis
                    && mode !== 'lyrics' && mode !== 'flyin' && mode !== 'wordcloud' && mode !== 'pv' && mode !== 'tunnel' && mode !== 'tempera';
                playerContainer.classList.toggle('view-cover', isDefaultCoverMode);
                /* ★ 2026-11-19：全屏自绘视觉模式切入时先挂 body.vis-opaque-bg，
                   在视觉器初始化前立即停掉底层 .blur-background 的 150% 全屏实时高斯模糊 + bgSway 动画 */
                const isOpaqueVisMode = isManagedVis
                    || mode === 'pv' || mode === 'tunnel' || mode === 'tempera';
                if (typeof document !== 'undefined' && document.body) {
                    document.body.classList.toggle('vis-opaque-bg', isOpaqueVisMode);
                }

                if (isManagedVis) {
                    playerContainer.classList.add(`view-${mode}`);
                    /* 先同步最新歌词/AI 引用到管理器，避免 switchMode 挂载后再重复触发二次 setLyrics */
                    if (typeof lyrics !== 'undefined' && Array.isArray(lyrics)) {
                        mainVisManager.lines = lyrics;
                        mainVisManager.aiData = currentAiTheme || EMPTY_VIS_AI;
                    }
                    if (appSettings.modeSettings && appSettings.modeSettings[mode]) {
                        mainVisManager._modeSettingsMap.set(mode, Object.assign({}, appSettings.modeSettings[mode]));
                    }
                    const visBaseMs = (audio && (audio.readyState > 0 || audio.currentTime > 0))
                        ? audio.currentTime * 1000
                        : (typeof currentTime === 'number' ? currentTime : 0);
                    mainVisManager._lastTimeSec = Math.max(0, visBaseMs + (typeof lyricOffset === 'number' ? lyricOffset : 0)) / 1000;
                    mainVisManager.switchMode(mode, playerContainer);
                } else {
                    if (mainVisManager) mainVisManager.suspend();
                }

                if (mode === 'lyrics') {
                    playerContainer.classList.add('view-lyrics');
                } else if (mode === 'flyin') {
                    playerContainer.classList.add('view-lyrics');
                    playerContainer.classList.add('view-flyin');
                } else if (mode === 'wordcloud') {
                    playerContainer.classList.add('view-lyrics');
                    playerContainer.classList.add('view-wordcloud');
                } else if (mode === 'pv') {
                    playerContainer.classList.add('view-pv');
                    let pvContainer = document.getElementById('pvViewContainer');
                    if (!pvContainer) {
                        pvContainer = document.createElement('div');
                        pvContainer.id = 'pvViewContainer';
                        pvContainer.className = 'pv-view-container';
                        playerContainer.appendChild(pvContainer);
                    }
                    pvContainer.style.display = 'block';
                    {
                        /* ★ 2026-09-28：PV 引擎替换为 folia sonnet 复刻（PixiJS 确定性多镜头 PV）。
                           原始 PVEngine 已由 SonnetEngine 全面接替——入口/容器/设置键（modeSettings.pv）
                           全部沿用，只有引擎实现换了。原 PVEngine 调用点以 sonnetMode 单例等价替换；
                           旧的 AI 分析弹窗链路（ensurePVAnalysis）随引擎退役，sonnet 不消费 AI 情绪。 */
                        import('../core/visualizers/sonnet/sonnetMode.js').then(async (m) => {
                            if (!isCurrentMode()) return;
                            await m.ensureSonnetEngine(pvContainer);
                            if (!isCurrentMode()) {
                                if (typeof m.destroySonnetEngine === 'function') await m.destroySonnetEngine();
                                return;
                            }
                            m.updateSonnetEngine(audio ? audio.currentTime : 0);
                            logInfo('shortcutsViewmode', '[PV Mode] SonnetEngine 初始化完成, lyrics:', typeof lyrics !== 'undefined' ? lyrics.length : 0, '条');
                        }).catch((err) => {
                            logError('shortcutsViewmode', '[PV Mode] SonnetEngine 初始化失败:', err);
                        });
                    }
                } else if (mode === 'tempera') {
                    /* ★ 2026-09-30：凝彩 · Tempera（folia tempera 复刻）——独立第二 PV 模式。
                       网点 screentone 构图块 + 文字动态反色，与诗镜 · Verse（sonnet 复刻）并存。 */
                    playerContainer.classList.add('view-tempera');
                    let temperaContainer = document.getElementById('temperaViewContainer');
                    if (!temperaContainer) {
                        temperaContainer = document.createElement('div');
                        temperaContainer.id = 'temperaViewContainer';
                        temperaContainer.className = 'tempera-view-container';
                        playerContainer.appendChild(temperaContainer);
                    }
                    temperaContainer.style.display = 'block';
                    import('../core/visualizers/tempera/temperaMode.js').then(async (m) => {
                        if (!isCurrentMode()) return;
                        await m.ensureTemperaRuntime(temperaContainer);
                        if (!isCurrentMode()) {
                            if (typeof m.destroyTemperaRuntime === 'function') await m.destroyTemperaRuntime();
                            return;
                        }
                        logInfo('shortcutsViewmode', '[Tempera Mode] TemperaPixiRuntime 初始化完成, lyrics:', typeof lyrics !== 'undefined' ? lyrics.length : 0, '条');
                    }).catch((err) => {
                        logError('shortcutsViewmode', '[Tempera Mode] 初始化失败:', err);
                    });
                } else if (mode === 'tunnel') {
                    playerContainer.classList.add('view-tunnel');
                    let tunnelContainer = document.getElementById('tunnelViewContainer');
                    if (!tunnelContainer) {
                        tunnelContainer = document.createElement('div');
                        tunnelContainer.id = 'tunnelViewContainer';
                        tunnelContainer.className = 'tunnel-view-container';
                        playerContainer.appendChild(tunnelContainer);
                    }
                    tunnelContainer.style.display = 'block';
                    {
                        const canReuseTunnel = !!(tunnelEngineInstance
                            && tunnelEngineInstance.canvas
                            && tunnelEngineInstance.canvas.isConnected
                            && tunnelContainer.contains(tunnelEngineInstance.canvas));
                        if (!canReuseTunnel) {
                            if (!tunnelEngineInstance) {
                                tunnelEngineInstance = new TunnelEngine(tunnelContainer);
                            }
                            tunnelContainer.innerHTML = '';
                            tunnelEngineInstance.init(tunnelContainer);
                            /* ★ 创建晚于配置下发：补发性能档位（粒子预算/DPR/装饰降级） */
                            if (typeof window !== 'undefined' && Aria.__lastPerfProfile &&
                                typeof tunnelEngineInstance.setPerfConfig === 'function') {
                                tunnelEngineInstance.setPerfConfig(Aria.__lastPerfProfile);
                            }
                            logInfo('shortcutsViewmode', '[Tunnel Mode] TunnelEngine 初始化完成, lyrics:', typeof lyrics !== 'undefined' ? lyrics.length : 0, '条');
                            if (appSettings.modeSettings && appSettings.modeSettings.tunnel) {
                                tunnelEngineInstance.applySettings(appSettings.modeSettings.tunnel);
                            }
                        } else if (typeof tunnelEngineInstance.handleResize === 'function') {
                            tunnelEngineInstance.handleResize();
                        }
                        /* ★ 切歌复用口：20-lyrics-render 渲染新歌时用它重走确认流程（防止切歌绕过弹窗） */
                        if (typeof window !== 'undefined') {
                            Aria.__tunnelEnsureAnalysis = ensureTunnelAnalysis;
                            Aria.__tunnelEngine = tunnelEngineInstance;
                            Aria.__tunnelLastAskAt = Date.now();   // 本次进入已弹，供 3s 护栏防双弹
                        }
                        /* ★ 第 16.1/16.4 节：进入 PV 需 AI 分析 → 先查缓存，未命中弹确认框提醒 token 消耗 */
                        ensureTunnelAnalysis((theme) => {
                            const effTheme = theme || window.currentAiTheme || currentAiTheme || EMPTY_VIS_AI;
                            if (typeof lyrics !== 'undefined' && lyrics.length > 0) {
                                if (!canReuseTunnel || tunnelEngineInstance._lastLyricsRef !== lyrics || tunnelEngineInstance._lastThemeRef !== effTheme) {
                                    tunnelEngineInstance._lastLyricsRef = lyrics;
                                    tunnelEngineInstance._lastThemeRef = effTheme;
                                    tunnelEngineInstance.setLyrics(lyrics, effTheme);
                                }
                            }
                            tunnelEngineInstance.start();
                            tunnelEngineInstance.update(audio ? audio.currentTime : 0);
                        });
                    }
                }

                /* ★ P4：离开默认模式时退出手机版歌词页；每次切换后同步按钮态与预览文本 */
                if (!isDefaultCoverMode) playerContainer.classList.remove('mobile-page-lyrics');
                syncMobilePageState();
                updateMobileLyricPreview();

                if (mode !== 'pv') {
                    const pvContainer = document.getElementById('pvViewContainer');
                    if (pvContainer) {
                        pvContainer.style.display = 'none';
                    }
                    if (pvEngineInstance) {
                        pvEngineInstance.stop();
                    }
                    /* ★ 切离诗境(pv) 时彻底释放 PixiJS WebGL2 上下文与烘焙纹理（~150-250MB GPU/RAM），
                       ES 模块已缓存，再次切入无需重拉 1.5MB bundle */
                    if (window.__sonnetEngineReady || window.__sonnetProbe) {
                        import('../core/visualizers/sonnet/sonnetMode.js').then(m => m.destroySonnetEngine()).catch((e) => logCatch('shortcutsViewmode', e));
                    }
                }
                if (mode !== 'tunnel') {
                    const tunnelContainer = document.getElementById('tunnelViewContainer');
                    if (tunnelContainer) {
                        tunnelContainer.style.display = 'none';
                    }
                    if (tunnelEngineInstance) {
                        try { tunnelEngineInstance.destroy(); } catch (e) { logCatch('shortcutsViewmode', e); }
                        tunnelEngineInstance = null;
                        if (typeof window !== 'undefined') Aria.__tunnelEngine = null;
                    }
                }
                /* ★ 凝彩清理必须在 mode!=='pv' 守卫之外，且切离时彻底释放 PixiJS WebGL2 上下文与贴图 */
                if (mode !== 'tempera') {
                    const temperaContainer = document.getElementById('temperaViewContainer');
                    if (temperaContainer) temperaContainer.style.display = 'none';
                    if (window.__temperaActive) {
                        import('../core/visualizers/tempera/temperaMode.js').then(m => m.destroyTemperaRuntime()).catch((e) => logCatch('shortcutsViewmode', e));
                    }
                }
                /* ★ 再应用该模式的独立歌词设置（使 renderLyrics 能识别正确的 view-flyin 状态） */
                applyModeSettings(mode);

                if (mode === 'flyin') {
                    /* ★ 飞入模式需要重新渲染歌词以应用 RTL 拆分逻辑 */
                    if (lyrics.length > 0) {
                        renderLyrics(lyrics);
                        /* 重新渲染后需要重新应用高亮 */
                        if (activeLineIndex >= 0) {
                            updateLyricsHighlight();
                        }
                    }
                    /* 注入单层 Canvas2D 光学舞台层（替代 54 个并发 DOM/SVG 动画节点，视觉 100% 一致，S 直降 85%） */
                    if (!document.getElementById('view-flyin-wireframes')) {
                        const wfLayer = document.createElement('div');
                        wfLayer.id = 'view-flyin-wireframes';
                        wfLayer.className = 'view-flyin-wireframes';
                        const songData = (typeof window !== 'undefined' && window.currentSongData) || {};
                        const songSeed = songData.songMid || songData.songId || songData.id || songData.song || songData.title || 'flyin';
                        document.body.appendChild(wfLayer);
                        if (window.__ariaFlyinBackdrop) {
                            try { window.__ariaFlyinBackdrop.destroy(); } catch (_e) { /* 销毁忽略 */ }
                        }
                        window.__ariaFlyinBackdrop = new FlyinBackdropController(wfLayer, songSeed);
                    }
                    /* 飞入模式：重置滚动 transform，更新底部翻译区域 */
                    const scrollEl = typeof document !== 'undefined' ? document.getElementById('lyricsScroll') : null;
                    if (scrollEl) {
                        scrollEl.style.transition = 'none';
                        scrollEl.style.transform = 'none';
                    }
currentScrollY = 0;
if (activeLineIndex >= 0 && typeof updateFlyinTranslation === 'function') {
updateFlyinTranslation(activeLineIndex);
}
/* ★ 飞入切换：立即把滚动位置吸附到当前播放行（updateLyricsHighlight 在索引未变时不滚动） */
if (activeLineIndex >= 0 && lyrics.length > 0) snapScrollToActiveLine();
/* 飞入模式：延迟调用动态字体缩放，确保 DOM 已渲染 */
setTimeout(() => { if (typeof flyinAutoScaleFont === 'function') flyinAutoScaleFont(); }, 100);
                } else if (mode === 'wordcloud') {
                    if (window.__ariaFlyinBackdrop) {
                        try { window.__ariaFlyinBackdrop.destroy(); } catch (_e) { /* 销毁忽略 */ }
                        window.__ariaFlyinBackdrop = null;
                    }
                    const wfEl = typeof document !== 'undefined' ? document.getElementById('view-flyin-wireframes') : null;
                    if (wfEl) wfEl.remove();
                    wcLastTransform = '';   /* 切入词云：scrollEl transform 可能被其他模式改写过，强制相机重写 */
                    /* 纯 CJK 歌词且未切自飞入模式时 DOM 结构与普通模式完全一致，免去重建 4500+ 节点 */
                    const needsRebuildWc = wasFlyin || lyrics.some(ln => ln && ln.original && /[A-Za-zÀ-ÖØ-öø-ÿ]/.test(ln.original));
                    let didRenderWordcloud = false;
                    if (lyrics.length > 0 && (needsRebuildWc || !lineElements.length)) {
                        didRenderWordcloud = true;
                        renderLyrics(lyrics);
                        if (activeLineIndex >= 0) {
                            updateLyricsHighlight();
                        }
                    }
                    /* 仅当未走 renderLyrics 时补一次下一帧排版 */
                    if (!didRenderWordcloud) {
                        requestAnimationFrame(() => {
                            if (!playerContainer.classList.contains('view-wordcloud')) return;
                            layoutWordCloud();
                            if (activeLineIndex >= 0) {
                                updateWordcloudCamera();
                            }
                        });
                    }
                } else {
                    if (window.__ariaFlyinBackdrop) {
                        try { window.__ariaFlyinBackdrop.destroy(); } catch (_e) { /* 销毁忽略 */ }
                        window.__ariaFlyinBackdrop = null;
                    }
                    /* 移除飞入模式几何线框 */
                    const wfEl = typeof document !== 'undefined' ? document.getElementById('view-flyin-wireframes') : null;
                    if (wfEl) wfEl.remove();
                }
                /* 从词云模式切回其他模式：先清理词云排版内联样式、#wcZoom 焦距层与 scrollEl 巨大宽高，
                   再做下方的一次性重渲染与滚动吸附（避免先渲染后清理导致测量错宽与双重重绘） */
                if (wasWordcloud && mode !== 'wordcloud') {
                    cleanupWordCloud();
                }
                /* 从飞入或词云模式切回普通模式：仅在确需拆分变化（飞入或含拉丁整词的词云）时重建歌词 DOM */
                const wcNeedsRestore = wasWordcloud && mode !== 'flyin' && lyrics.some(ln => ln && ln.original && /[A-Za-zÀ-ÖØ-öø-ÿ]/.test(ln.original));
                if ((wasFlyin || wcNeedsRestore) && mode !== 'flyin' && mode !== 'wordcloud') {
                    if (lyrics.length > 0) {
                        renderLyrics(lyrics);
                        if (activeLineIndex >= 0) {
                            updateLyricsHighlight();
                        }
                    }
                    if (activeLineIndex >= 0 && lineElements.length > 0) {
                        snapScrollToActiveLine();
                    }
                } else if (wasWordcloud && mode !== 'flyin' && mode !== 'wordcloud' && activeLineIndex >= 0) {
                    updateLyricsHighlight();
                    if (lineElements.length > 0) snapScrollToActiveLine();
                }
                /* ★ 切换歌词样式后立即把滚动位置吸附到当前播放行。 */
                function snapScrollToActiveLine() {
                    if (activeLineIndex < 0 || !lineElements || !lineElements[activeLineIndex]) return;
                    const scrollEl = typeof document !== 'undefined' ? document.getElementById('lyricsScroll') : null;
                    if (!scrollEl) return;
                    /* ★ 歌曲滚动模式直接走 57 弹簧系统：跳过 clientHeight / offsetTop 同步强制回流！ */
                    if (typeof Aria !== 'undefined' && typeof Aria.__lyricsScrollTo === 'function'
                        && !playerContainer.classList.contains('view-flyin')
                        && !playerContainer.classList.contains('view-wordcloud')) {
                        Aria.__lyricsScrollTo(0, true);
                        return;
                    }
                    const activeLineEl = lineElements[activeLineIndex];
                    const lyricsContainerEl = typeof document !== 'undefined' ? document.querySelector('.lyrics-container') : null;
                    const scrollViewHeight = lyricsContainerEl ? lyricsContainerEl.clientHeight : 0;
                    if (scrollViewHeight <= 0) return;
                    const activeLineOffset = activeLineEl.offsetTop;
                    const targetTranslateY = activeLineOffset - scrollViewHeight / 2 + activeLineEl.clientHeight / 2;
                    if (typeof Aria !== 'undefined' && typeof Aria.__lyricsScrollTo === 'function') {
                        Aria.__lyricsScrollTo(targetTranslateY, true);
                        return;
                    }
                    scrollEl.style.transition = 'none';
                    scrollEl.style.transform = `translateY(-${targetTranslateY}px)`;
                    currentScrollY = targetTranslateY;
                    requestAnimationFrame(() => { scrollEl.style.transition = ''; });
                }

                /* ★ 修复：切入歌词滚动类模式时，歌词容器立即吸附到当前播放进度，避免先显示上次在该模式冻结的旧滚动位置再跳变 */
                if ((mode === 'lyrics' || isDefaultCoverMode) && lyrics.length > 0 && lineElements[activeLineIndex]) {
                    snapScrollToActiveLine();
                }
                /* 更新弹窗卡片选中状态（查询实时 DOM 以覆盖社区 L3-A 动态歌词卡片） */
                const liveModeCards = viewModeOverlay ? viewModeOverlay.querySelectorAll('.view-mode-card') : viewModeCards;
                liveModeCards.forEach(card => {
                    card.classList.toggle('active', card.dataset.mode === mode);
                });
                /* 保存偏好（空闲延后落盘，避免同步 localStorage I/O 抢占切换首帧） */
                const isWallpaperMirror = typeof window !== 'undefined' && /[?&]wallpaper=1(?:&|$)/.test(window.location.search || '');
                if (!isWallpaperMirror) {
                    if (lastSavedViewMode !== mode) {
                        lastSavedViewMode = mode;
                        if (_saveModeTimer) clearTimeout(_saveModeTimer);
                        _saveModeTimer = setTimeout(() => {
                            _saveModeTimer = 0;
                            try { localStorage.setItem('player_view_mode', lastSavedViewMode); } catch (e) { logCatch('shortcutsViewmode', e); }
                        }, 80);
                    }
                    try {
                        window.dispatchEvent(new CustomEvent('aria:viewmode-change', { detail: { mode } }));
                    } catch (e) { logCatch('shortcutsViewmode', e); }
                }
            }

            /* 暴露给社区模组运行时（327-mod-marketplace.js）：动态注册/注销 L3-A 沙箱歌词样式 */
            if (typeof globalThis.Aria === 'undefined') globalThis.Aria = {};
            globalThis.Aria.switchViewMode = (mode, opts) => {
                if (mode) switchView(String(mode), opts);
            };
            globalThis.Aria.getCurrentViewMode = () => currentViewMode;
            globalThis.Aria.registerModVisualizer = (spec, VisualizerCls) => {
                if (!spec || !spec.modeId || !VisualizerCls || !mainVisManager) return false;
                mainVisManager.register(spec.modeId, VisualizerCls);
                if (viewModeOverlay) {
                    const existing = viewModeOverlay.querySelector(`.view-mode-card[data-mode="${spec.modeId}"]`);
                    if (existing) existing.remove();
                    const firstCard = viewModeOverlay.querySelector('.view-mode-card');
                    const grid = firstCard ? firstCard.parentElement : null;
                    if (grid) {
                        const card = document.createElement('div');
                        card.className = 'view-mode-card aria-mod-vis-card';
                        card.dataset.mode = spec.modeId;
                        card.dataset.modId = spec.id || '';
                        const preview = document.createElement('div');
                        preview.className = 'view-mode-preview';
                        if (spec.previewGradient) preview.style.background = spec.previewGradient;
                        const badge = document.createElement('span');
                        badge.className = 'mm-vis-card-badge';
                        badge.textContent = 'MOD · L3-A';
                        preview.appendChild(badge);
                        const info = document.createElement('div');
                        info.className = 'view-mode-info';
                        const nameEl = document.createElement('div');
                        nameEl.className = 'view-mode-name';
                        nameEl.textContent = spec.title || spec.name || spec.modeId;
                        const descEl = document.createElement('div');
                        descEl.className = 'view-mode-desc';
                        descEl.textContent = spec.desc || '';
                        info.appendChild(nameEl);
                        info.appendChild(descEl);
                        const check = document.createElement('div');
                        check.className = 'view-mode-check';
                        check.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';
                        card.appendChild(preview);
                        card.appendChild(info);
                        card.appendChild(check);
                        if (currentViewMode === spec.modeId) card.classList.add('active');
                        grid.appendChild(card);
                    }
                }
                if (currentViewMode === spec.modeId) {
                    switchView(spec.modeId);
                }
                return true;
            };
            globalThis.Aria.unregisterModVisualizer = (modeId) => {
                if (!modeId) return;
                if (viewModeOverlay) {
                    const card = viewModeOverlay.querySelector(`.view-mode-card[data-mode="${modeId}"]`);
                    if (card) card.remove();
                }
                if (mainVisManager && typeof mainVisManager.unregister === 'function') {
                    mainVisManager.unregister(modeId);
                }
                if (currentViewMode === modeId) {
                    switchView('cover');
                }
            };
            globalThis.Aria.updateModVisualizerSettings = (modeId, settingsObj) => {
                if (mainVisManager && mainVisManager.currentMode === modeId && settingsObj) {
                    mainVisManager.applySettings(settingsObj);
                }
            };
            globalThis.Aria.setBuiltinModeEnabled = (modeId, enabled) => {
                if (!modeId) return;
                const isOn = Boolean(enabled);
                if (viewModeOverlay) {
                    viewModeOverlay.querySelectorAll(`.view-mode-card[data-mode="${modeId}"]`).forEach((card) => {
                        card.style.display = isOn ? '' : 'none';
                        card.setAttribute('aria-hidden', isOn ? 'false' : 'true');
                    });
                }
                if (typeof document !== 'undefined') {
                    document.querySelectorAll(`.appearance-mode-btn[data-mode="${modeId}"]`).forEach((btn) => {
                        btn.style.display = isOn ? '' : 'none';
                    });
                }
                if (!isOn && currentViewMode === modeId) {
                    switchView('cover');
                }
            };

            /* 打开样式切换弹窗（空闲分批预热视觉引擎，避免开窗瞬间 8 路并发 import 抢占主线程） */
            let _vmIdlePreloadStarted = false;
            function openViewModePopup() {
                if (!viewModeOverlay) return;
                /* 先更新选中状态 */
                viewModeOverlay.querySelectorAll('.view-mode-card').forEach(card => {
                    card.classList.toggle('active', card.dataset.mode === currentViewMode);
                });
                viewModeOverlay.classList.add('visible');
                if (!_vmIdlePreloadStarted && mainVisManager && typeof mainVisManager.preload === 'function') {
                    _vmIdlePreloadStarted = true;
                    const queue = ['vitrail', 'prism', 'jizura', 'astrolabe', 'focalcut', 'sumi', 'automaton'];
                    const sched = typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function'
                        ? (fn) => window.requestIdleCallback(fn, { timeout: 600 })
                        : (fn) => setTimeout(fn, 60);
                    const pump = () => {
                        if (!queue.length) return;
                        const m = queue.shift();
                        try { mainVisManager.preload(m); } catch (err) { logCatch('shortcutsViewmode', err); }
                        if (queue.length) sched(pump);
                    };
                    sched(pump);
                }
            }

            /* 关闭样式切换弹窗 */
            function closeViewModePopup() {
                if (!viewModeOverlay) return;
                viewModeOverlay.classList.remove('visible');
            }

            /* 右上角按钮 → 打开弹窗 */
            openViewModeBtn?.addEventListener('click', openViewModePopup);

            /* 关闭按钮 */
            if (viewModeCloseBtn) {
                viewModeCloseBtn?.addEventListener('click', closeViewModePopup);
            }

            /* 点击遮罩关闭 */
            if (viewModeOverlay) {
                viewModeOverlay?.addEventListener('click', (e) => {
                    if (e.target === viewModeOverlay) closeViewModePopup();
                });
            }

            /* 卡片点击 → 立即切换模式并立即关闭弹窗 (采用事件委托确保动态卡片即时响应) */
            if (viewModeOverlay) {
                /* 悬停任意视觉模式卡片时静默预热对应引擎（含箱庭 Three.js），零冷启动卡顿 */
                const preloadedModes = new Set();
                viewModeOverlay.addEventListener('pointerover', (e) => {
                    const card = e.target.closest('.view-mode-card[data-mode]');
                    const m = card && card.dataset.mode;
                    if (!m || preloadedModes.has(m)) return;
                    if (mainVisManager && mainVisManager.has(m) && typeof mainVisManager.preload === 'function') {
                        preloadedModes.add(m);
                        try { mainVisManager.preload(m); } catch (err) { logCatch('shortcutsViewmode', err); }
                    }
                });
                viewModeOverlay.addEventListener('click', (e) => {
                    const card = e.target.closest('.view-mode-card');
                    if (card && card.dataset.mode) {
                        const mode = card.dataset.mode;
                        // 立即更新卡片选中样式
                        const allCards = viewModeOverlay.querySelectorAll('.view-mode-card');
                        allCards.forEach(c => c.classList.toggle('active', c.dataset.mode === mode));
                        try {
                            // 立即执行模式切换
                            switchView(mode);
                        } catch (err) {
                            logError('shortcutsViewmode', '[ViewMode] switchView error:', err);
                        } finally {
                            // 无论如何绝对立即关闭弹窗
                            closeViewModePopup();
                        }
                    }
                });
            }

            /* 恢复保存的视图模式 */
            try {
                const saved = localStorage.getItem('player_view_mode');
                if (saved) switchView(saved === 'borrow' ? 'mist' : saved, { immediate: true });
            } catch (e) { logCatch('shortcutsViewmode', e); }

            /* 如果底部控制栏不存在，跳过相关初始化 */
            if (!bottomControlBar) {
                logWarn('shortcutsViewmode', '底部控制栏: 元素不存在');
                return;
            }

            /* ========== 底部控制栏元素引用 ========== */
            const bottomProgressTrack = typeof document !== 'undefined' ? document.getElementById('bottomProgressTrack') : null;
            const bottomProgressBar = typeof document !== 'undefined' ? document.getElementById('bottomProgressBar') : null;
            const bottomCurrentTimeEl = typeof document !== 'undefined' ? document.getElementById('bottomCurrentTime') : null;
            const bottomTotalTimeEl = typeof document !== 'undefined' ? document.getElementById('bottomTotalTime') : null;
            const bottomPlayBtn = typeof document !== 'undefined' ? document.getElementById('bottomPlayBtn') : null;
            const bottomPlayIcon = typeof document !== 'undefined' ? document.getElementById('bottomPlayIcon') : null;
            const bottomPrevBtn = typeof document !== 'undefined' ? document.getElementById('bottomPrevBtn') : null;
            const bottomNextBtn = typeof document !== 'undefined' ? document.getElementById('bottomNextBtn') : null;
            const bottomPlayModeBtn = typeof document !== 'undefined' ? document.getElementById('bottomPlayModeBtn') : null;
            const bottomModeText = typeof document !== 'undefined' ? document.getElementById('bottomModeText') : null;
            const bottomSpeedBtn = typeof document !== 'undefined' ? document.getElementById('bottomSpeedBtn') : null;
            const speedSubmenu = typeof document !== 'undefined' ? document.getElementById('speedSubmenu') : null;
            const bottomSpeedValue = typeof document !== 'undefined' ? document.getElementById('bottomSpeedValue') : null;
            const bottomVolumeBtn = typeof document !== 'undefined' ? document.getElementById('bottomVolumeBtn') : null;
            const volumeSliderPopup = typeof document !== 'undefined' ? document.getElementById('volumeSliderPopup') : null;
            const bottomVolumeTrack = typeof document !== 'undefined' ? document.getElementById('bottomVolumeTrack') : null;
            const bottomVolumeBar = typeof document !== 'undefined' ? document.getElementById('bottomVolumeBar') : null;
            const bottomVolumeValue = typeof document !== 'undefined' ? document.getElementById('bottomVolumeValue') : null;
            const bottomMoreBtn = typeof document !== 'undefined' ? document.getElementById('bottomMoreBtn') : null;
            const moreSubmenu = typeof document !== 'undefined' ? document.getElementById('moreSubmenu') : null;
            const moreEqItem = typeof document !== 'undefined' ? document.getElementById('moreEqItem') : null;
            const moreDownloadItem = typeof document !== 'undefined' ? document.getElementById('moreDownloadItem') : null;
            const moreLyricSourceItem = typeof document !== 'undefined' ? document.getElementById('moreLyricSourceItem') : null;
            const moreSettingsItem = typeof document !== 'undefined' ? document.getElementById('moreSettingsItem') : null;

            /* 底部歌曲信息元素 */
            const bottomSongCover = typeof document !== 'undefined' ? document.getElementById('bottomSongCover') : null;
            const bottomSongTitle = typeof document !== 'undefined' ? document.getElementById('bottomSongTitle') : null;
            const bottomSongArtist = typeof document !== 'undefined' ? document.getElementById('bottomSongArtist') : null;

            /* ========== 同步底部歌曲信息 ========== */
            function syncBottomSongInfo() {
                const cover1 = typeof document !== 'undefined' ? document.getElementById('songCover') : null;
                const cover2 = typeof document !== 'undefined' ? document.getElementById('songCover2') : null;
                const title = typeof document !== 'undefined' ? document.getElementById('songTitle') : null;
                const artist = typeof document !== 'undefined' ? document.getElementById('songArtist') : null;
                /* 获取当前显示的封面（opacity=1的那个） */
                if (bottomSongCover) {
                    const activeCover = cover1 && cover1.style.opacity !== '0' ? cover1 : cover2;
                    if (activeCover && activeCover.src && activeCover.src !== window.location.href) {
                        bottomSongCover.src = activeCover.src;
                    }
                }
                if (bottomSongTitle && title) bottomSongTitle.textContent = title.textContent;
                if (bottomSongArtist && artist) bottomSongArtist.textContent = artist.textContent;
            }

            /* 监听歌曲变化 */
            const songObserver = new MutationObserver(syncBottomSongInfo);
            const songTitleEl = typeof document !== 'undefined' ? document.getElementById('songTitle') : null;
            const songArtistEl = typeof document !== 'undefined' ? document.getElementById('songArtist') : null;
            const songCoverEl = typeof document !== 'undefined' ? document.getElementById('songCover') : null;
            const songCover2El = typeof document !== 'undefined' ? document.getElementById('songCover2') : null;
            if (songTitleEl) songObserver.observe(songTitleEl, { childList: true });
            if (songArtistEl) songObserver.observe(songArtistEl, { childList: true });
            /* 监听封面变化（src属性和style变化）- 监听两个封面层 */
            if (songCoverEl) songObserver.observe(songCoverEl, { attributes: true, attributeFilter: ['src', 'style'] });
            if (songCover2El) songObserver.observe(songCover2El, { attributes: true, attributeFilter: ['src', 'style'] });

            /* ========== 底部进度条同步 ========== */
            let _lastBottomCurStr = '';
            let _lastBottomDurStr = '';
            let _lastBottomPctStr = '';
            function syncBottomProgress() {
                if (isDraggingBottomProgress || (typeof window !== 'undefined' && window.Aria && window.Aria.__draggingProgress)) return;
                /* Hub 浏览页覆盖时舞台底栏不可见，跳过冗余 DOM 写入 */
                if (typeof document !== 'undefined' && document.body && document.body.classList.contains('aria-hub-open')) return;
                /* ★ Number.isFinite 而非 truthy 判断：在线流未拿到 Content-Length 时
                   duration 是 Infinity——truthy 会放过去，算出 pct=0 并把
                   formatTime(Infinity) 写成「Infinity:NaN」。宁可不写。 */
                const dur = audio.duration;
                if (!Number.isFinite(dur) || dur <= 0) return;
                const pctStr = ((audio.currentTime / dur) * 100).toFixed(2) + '%';
                if (pctStr !== _lastBottomPctStr) {
                    _lastBottomPctStr = pctStr;
                    bottomProgressBar.style.width = pctStr;
                }
                const curStr = formatTime(audio.currentTime * 1000).replace(/^0/, '');
                if (curStr !== _lastBottomCurStr) {
                    _lastBottomCurStr = curStr;
                    bottomCurrentTimeEl.textContent = curStr;
                }
                const durStr = formatTime(dur * 1000).replace(/^0/, '');
                if (durStr !== _lastBottomDurStr) {
                    _lastBottomDurStr = durStr;
                    bottomTotalTimeEl.textContent = durStr;
                }
            }

            /* 监听原有进度更新（同时暴露给 70-audio-engine 的 20Hz 进度节拍，消除 300Hz CSS width 过渡） */
            if (typeof window !== 'undefined' && window.Aria) {
                window.Aria.__syncBottomProgress = syncBottomProgress;
            }
            registerAudioListener('timeupdate', syncBottomProgress);
            registerAudioListener('loadedmetadata', () => {
                bottomTotalTimeEl.textContent = formatTime(getDuration()).replace(/^0/, '');
            });

            /* 底部进度条点击拖拽（拖动期间仅预览进度与时间，松手后一次性 seek 避免音频进程堵塞） */
            let isDraggingBottomProgress = false;
            let pendingBottomSeekSec = null;
            function getBottomDurationMs() {
                if (audio && Number.isFinite(audio.duration) && audio.duration > 0) return audio.duration * 1000;
                return getDuration();
            }
            function previewBottomProgressFromEvent(e) {
                if ((typeof window !== 'undefined' && window.Aria && window.Aria.__npActive && window.Aria.__npActive())) return;
                if (!bottomProgressTrack) return;
                const durMs = getBottomDurationMs();
                if (!Number.isFinite(durMs) || durMs <= 0) return;
                const rect = bottomProgressTrack.getBoundingClientRect();
                const pct = calcProgressPercent(e.clientX, rect);
                pendingBottomSeekSec = pct * (durMs / 1000);
                if (bottomProgressBar) bottomProgressBar.style.width = (pct * 100) + '%';
                if (bottomCurrentTimeEl) bottomCurrentTimeEl.textContent = formatTime(pct * durMs).replace(/^0/, '');
                showProgressTimeTip(bottomProgressTrack, e.clientX, durMs);
            }
            bindProgressHoverTip(bottomProgressTrack, getBottomDurationMs, () => (
                typeof window !== 'undefined' && window.Aria && window.Aria.__npActive && window.Aria.__npActive()
            ));
            bottomProgressTrack?.addEventListener('mousedown', (e) => {
                if (e.button !== 0 && e.button !== undefined) return;
                if ((typeof window !== 'undefined' && window.Aria && window.Aria.__npActive && window.Aria.__npActive())) return;
                isDraggingBottomProgress = true;
                if (typeof window !== 'undefined' && window.Aria) window.Aria.__draggingProgress = true;
                previewBottomProgressFromEvent(e);
                e.preventDefault();
            });
            if (typeof document !== "undefined") document.addEventListener('mousemove', (e) => {
                if (isDraggingBottomProgress) previewBottomProgressFromEvent(e);
            }, { passive: true });
            if (typeof document !== "undefined") document.addEventListener('mouseup', () => {
                if (isDraggingBottomProgress) {
                    isDraggingBottomProgress = false;
                    if (typeof window !== 'undefined' && window.Aria) window.Aria.__draggingProgress = false;
                    hideProgressTimeTip();
                    if (pendingBottomSeekSec !== null && audio && Number.isFinite(audio.duration) && audio.duration > 0) {
                        audio.currentTime = Math.max(0, Math.min(audio.duration, pendingBottomSeekSec));
                    }
                    pendingBottomSeekSec = null;
                    syncBottomProgress();
                }
            });

            /* ========== 底部播放/暂停同步 ========== */
            function updateBottomPlayIcon() {
                const playing = Boolean(audio && !audio.paused);
                if (typeof document !== 'undefined' && document.body) {
                    document.body.classList.toggle('aria-ws-playing', playing);
                }
                if (!playing) {
                    /* 播放图标（三角形） */
                    bottomPlayIcon.innerHTML = '<path d="M10.345 23.287c.415 0 .763-.15 1.22-.407l12.742-7.404c.838-.481 1.178-.855 1.178-1.46 0-.599-.34-.972-1.178-1.462L11.565 5.158c-.457-.265-.805-.407-1.22-.407-.789 0-1.345.606-1.345 1.57V21.71c0 .971.556 1.577 1.345 1.577z" fill-rule="nonzero"></path>';
                } else {
                    /* 暂停图标（双竖线）与原播放器一致 */
                    bottomPlayIcon.innerHTML = '<path d="M13.293 22.772c.955 0 1.436-.481 1.436-1.436V6.677c0-.98-.481-1.427-1.436-1.427h-2.457c-.954 0-1.436.473-1.436 1.427v14.66c-.008.954.473 1.435 1.436 1.435h2.457zm7.87 0c.954 0 1.427-.481 1.427-1.436V6.677c0-.98-.473-1.427-1.428-1.427h-2.465c-.955 0-1.428.473-1.428 1.427v14.66c0 .954.473 1.435 1.428 1.435h2.465z" fill-rule="nonzero"></path>';
                }
            }
            registerAudioListener('play', updateBottomPlayIcon);
            registerAudioListener('pause', updateBottomPlayIcon);
            /* ★ 角色顶替后补一发：新 A 的 play 事件早于监听搬运（当时它还是影子
               deck），不会再触发——不补的话底栏图标与时长会停留在上一首的值。 */
            onRoleSwap(() => { updateBottomPlayIcon(); syncBottomProgress(); });

            bottomPlayBtn?.addEventListener('click', togglePlayPause);
            bottomPrevBtn?.addEventListener('click', prevTrack);
            bottomNextBtn?.addEventListener('click', nextTrack);

            /* ========== 播放方式同步 ========== */
            const bottomPlayModeIcon = typeof document !== 'undefined' ? document.getElementById('bottomPlayModeIcon') : null;
            function updateBottomPlayMode() {
                const modeLabels = { loop: '单曲循环', random: '随机播放', sequence: '顺序播放' };
                const rawModeLbl = modeLabels[playMode] || playMode;
                if (bottomModeText) bottomModeText.textContent = (globalThis.AriaI18n && typeof globalThis.AriaI18n.translatePhrase === 'function')
                    ? globalThis.AriaI18n.translatePhrase(rawModeLbl)
                    : rawModeLbl;
                /* 同步图标 */
                if (bottomPlayModeIcon && playModeIcons[playMode]) {
                    bottomPlayModeIcon.innerHTML = playModeIcons[playMode];
                }
            }
            if (bottomPlayModeBtn) bottomPlayModeBtn?.addEventListener('click', cyclePlayMode);
            /* ★ 性能（2026-09-23）：原 setInterval(500ms) 每次无条件 innerHTML 重写 SVG 子树
               ——常驻 DOM churn。playMode 只在点击/设置加载时变，改事件驱动：
               75-play-mode.updatePlayModeIcon 在变更点回调本函数，此处仅初始化一次 */
            globalThis.__updateBottomPlayMode = updateBottomPlayMode;
            updateBottomPlayMode();

            /* ========== 倍速菜单 ========== */
            if (bottomSpeedBtn && speedSubmenu) {
                bottomSpeedBtn?.addEventListener('click', (e) => {
                    e.stopPropagation();
                    closeAllPopups();
                    speedSubmenu.classList.toggle('open');
                });

                speedSubmenu.querySelectorAll('.speed-option[data-speed]').forEach(opt => {
                    opt?.addEventListener('click', () => {
                        const spd = parseFloat(opt.dataset.speed);
                        applyPlaybackRate(spd);
                        if (bottomSpeedValue) bottomSpeedValue.textContent = spd + 'x';
                        speedSubmenu.querySelectorAll('.speed-option[data-speed]').forEach(o => o.classList.remove('active'));
                        opt.classList.add('active');
                        speedSubmenu.classList.remove('open');
                    });
                });

                /* 变速不变调开关 */
                const bottomPitchToggle = typeof document !== 'undefined' ? document.getElementById('bottomPitchToggle') : null;
                if (bottomPitchToggle) {
                    if (preservesPitch) bottomPitchToggle.classList.add('active');
                    bottomPitchToggle?.addEventListener('click', () => {
                        applyPreservesPitch(!preservesPitch);
                        bottomPitchToggle.classList.toggle('active', preservesPitch);
                        speedSubmenu.classList.remove('open');
                    });
                }
            }

            /* ========== 音量滑块 ========== */
            if (bottomVolumeBtn && volumeSliderPopup) {
                bottomVolumeBtn?.addEventListener('click', (e) => {
                    e.stopPropagation();
                    closeAllPopups();
                    volumeSliderPopup.classList.toggle('open');
                });
                /* 非封面底栏音量按钮与弹出条同步支持滚轮调音 */
                const onBottomVolWheel = (e) => {
                    e.preventDefault();
                    const cur = typeof volume === 'number' ? volume : 80;
                    const next = Math.max(0, Math.min(100, Math.round(cur + (e.deltaY < 0 ? 5 : -5))));
                    if (typeof updateVolume === 'function') updateVolume(next);
                    if (typeof globalThis.showVolume === 'function') globalThis.showVolume(next);
                };
                bottomVolumeBtn?.addEventListener('wheel', onBottomVolWheel, { passive: false });
                volumeSliderPopup?.addEventListener('wheel', onBottomVolWheel, { passive: false });
            }

            if (bottomVolumeTrack) {
                let isDraggingVol = false;
                function setBottomVolumeFromEvent(e) {
                    const rect = bottomVolumeTrack.getBoundingClientRect();
                    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                    const pct100 = Math.round(pct * 100);
                    /* ★ 对数曲线：手柄位置 → dB → 声压；同时同步全局 volume 供主音量条/键盘快捷键使用 */
                    if (typeof updateVolume === 'function') {
                        updateVolume(pct100);
                    } else {
                        globalThis.volume = pct100;
                        audio.volume = volumePercentToGain(pct100);
                    }
                    if (bottomVolumeBar) bottomVolumeBar.style.width = (pct * 100) + '%';
                    if (bottomVolumeValue) bottomVolumeValue.textContent = Math.round(pct * 100);
                }
                bottomVolumeTrack?.addEventListener('mousedown', (e) => {
                    isDraggingVol = true;
                    setBottomVolumeFromEvent(e);
                    e.preventDefault();
                });
                if (typeof document !== "undefined") document.addEventListener('mousemove', (e) => { if (isDraggingVol) setBottomVolumeFromEvent(e); });
                if (typeof document !== "undefined") document.addEventListener('mouseup', () => { isDraggingVol = false; });
            }

            /* 同步音量显示（显示手柄位置而非原始声压，保持与主音量条一致） */
            if (bottomVolumeBar && bottomVolumeValue) {
                /* 初始化音量显示 */
                const _pctInit = Math.max(0, Math.min(100, typeof volume !== 'undefined' ? volume : 80));
                bottomVolumeBar.style.width = _pctInit + '%';
                bottomVolumeValue.textContent = _pctInit;
                registerAudioListener('volumechange', () => {
                    /* 音量被外部（主音量条/键盘）修改时，底部条同步为手柄位置 */
                    const _cur = (typeof volume !== 'undefined') ? Math.max(0, Math.min(100, volume)) : 80;
                    bottomVolumeBar.style.width = _cur + '%';
                    bottomVolumeValue.textContent = Math.round(_cur);
                });
            }

            /* ========== 底部控制栏收缩/展开（非对称非线性过渡） ========== */
            const bottomCollapseBtn = typeof document !== 'undefined' ? document.getElementById('bottomCollapseBtn') : null;
            let _bottomCollapseAnimTimer = null;
            function applyBottomBarCollapsed(collapsed, opts) {
                const { animate = true, save = true } = opts || {};
                const next = Boolean(collapsed);
                if (_bottomCollapseAnimTimer) {
                    clearTimeout(_bottomCollapseAnimTimer);
                    _bottomCollapseAnimTimer = null;
                }
                if (next) {
                    try { closeAllPopups(); } catch (e) { logCatch('shortcutsViewmode', e); }
                }
                if (animate) {
                    bottomControlBar.classList.add('is-bar-animating');
                    _bottomCollapseAnimTimer = setTimeout(() => {
                        bottomControlBar.classList.remove('is-bar-animating');
                        _bottomCollapseAnimTimer = null;
                    }, 400);
                } else {
                    bottomControlBar.classList.remove('is-bar-animating');
                }
                bottomControlBar.classList.toggle('is-collapsed', next);
                if (bottomCollapseBtn) {
                    const labelZh = next ? '展开底部播放栏' : '收起底部播放栏';
                    const key = next ? 'btn.expandBottomBar' : 'btn.collapseBottomBar';
                    const tip = typeof t === 'function' ? t(key, labelZh) : labelZh;
                    bottomCollapseBtn.setAttribute('aria-expanded', next ? 'false' : 'true');
                    bottomCollapseBtn.setAttribute('aria-label', tip);
                    bottomCollapseBtn.title = tip;
                }
                if (save && typeof appSettings !== 'undefined' && appSettings) {
                    if (!appSettings.interface || typeof appSettings.interface !== 'object') {
                        appSettings.interface = {};
                    }
                    appSettings.interface.bottomBarCollapsed = next;
                    try {
                        if (typeof saveSettings === 'function') saveSettings();
                    } catch (e) { logCatch('shortcutsViewmode', e); }
                }
                try {
                    if (typeof window !== 'undefined') {
                        window.dispatchEvent(new CustomEvent('aria:bottom-bar-toggle', { detail: { collapsed: next } }));
                    }
                } catch (e) { logCatch('shortcutsViewmode', e); }
            }

            if (bottomCollapseBtn) {
                bottomCollapseBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const isCollapsed = bottomControlBar.classList.contains('is-collapsed');
                    applyBottomBarCollapsed(!isCollapsed, { animate: true, save: true });
                });
            }
            if (typeof globalThis.Aria === 'undefined') globalThis.Aria = {};
            globalThis.Aria.setBottomBarCollapsed = (val, opts) => applyBottomBarCollapsed(Boolean(val), opts);
            globalThis.Aria.syncBottomBarCollapsed = () => applyBottomBarCollapsed(
                Boolean(typeof appSettings !== 'undefined' && appSettings?.interface?.bottomBarCollapsed),
                { animate: false, save: false }
            );
            globalThis.Aria.syncBottomBarCollapsed();

            /* ========== 更多菜单 ========== */
            if (bottomMoreBtn && moreSubmenu) {
                bottomMoreBtn?.addEventListener('click', (e) => {
                    e.stopPropagation();
                    closeAllPopups();
                    moreSubmenu.classList.toggle('open');
                });
            }

            if (moreEqItem) {
                moreEqItem?.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (moreSubmenu) moreSubmenu.classList.remove('open');
                    /* 打开均衡器设置面板 */
                    if (typeof openEqPanel === 'function') openEqPanel();
                });
            }

            if (moreDownloadItem) {
                moreDownloadItem?.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (moreSubmenu) moreSubmenu.classList.remove('open');
                    /* 触发下载功能 */
                    if (typeof downloadCurrentSong === 'function') downloadCurrentSong();
                });
            }

            /* 歌词来源弹窗交互 */
            const lyricSourceOverlay = typeof document !== 'undefined' ? document.getElementById('lyricSourceOverlay') : null;
            const lyricSourceCloseBtn = typeof document !== 'undefined' ? document.getElementById('lyricSourceCloseBtn') : null;
            if (lyricSourceCloseBtn) {
                lyricSourceCloseBtn?.addEventListener('click', () => {
                    lyricSourceOverlay?.classList.remove('visible');
                });
            }
            if (lyricSourceOverlay) {
                lyricSourceOverlay?.addEventListener('click', (e) => {
                    if (e.target === lyricSourceOverlay) lyricSourceOverlay.classList.remove('visible');
                });
            }

            if (moreLyricSourceItem) {
                moreLyricSourceItem?.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (moreSubmenu) moreSubmenu.classList.remove('open');
                    if (typeof showLyricSourceModal === 'function') {
                        showLyricSourceModal();
                    } else if (typeof switchLyricSource === 'function') {
                        switchLyricSource();
                    }
                });
            }

            if (moreSettingsItem) {
                moreSettingsItem?.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (moreSubmenu) moreSubmenu.classList.remove('open');
                    const openBtn = document.getElementById('openSettingsBtn');
                    if (openBtn) {
                        openBtn.click();
                    } else {
                        const settingsOverlay = document.getElementById('settingsOverlay');
                        const settingsPanel = document.getElementById('settingsPanel');
                        if (settingsOverlay) settingsOverlay.classList.add('visible');
                        if (settingsPanel) settingsPanel.classList.add('fullscreen-mode');
                        if (typeof refreshSettingsUI === 'function') refreshSettingsUI();
                    }
                });
            }

            /* ========== 关闭所有弹出菜单 ========== */
            function closeAllPopups() {
                speedSubmenu?.classList.remove('open');
                volumeSliderPopup?.classList.remove('open');
                moreSubmenu?.classList.remove('open');
            }
            if (typeof document !== "undefined") document.addEventListener('click', (e) => {
                if (!e.target.closest('.speed-menu-wrapper') &&
                    !e.target.closest('.volume-menu-wrapper') &&
                    !e.target.closest('.more-menu-wrapper')) {
                    closeAllPopups();
                }
            });

            /* 键盘快捷键支持（主快捷键在 window keydown 中统一处理，此处仅保留工具函数） */
            function _seekRelative(ms) {
                if (audio.duration) {
                    audio.currentTime = Math.max(0, Math.min(audio.duration, audio.currentTime + ms / 1000));
                }
            }

            function _changeVolume(delta) {
                const cur = (typeof volume === 'number' && Number.isFinite(volume)) ? volume : 80;
                const nextPct = Math.max(0, Math.min(100, Math.round(cur + delta * 100)));
                if (typeof updateVolume === 'function') {
                    updateVolume(nextPct);
                } else {
                    globalThis.volume = nextPct;
                    audio.muted = nextPct <= 0;
                    audio.volume = volumePercentToGain(nextPct);
                }
            }
        })();

export { downloadJSON, importData, initCustomDropdowns, initPerformanceSettings, initShortcutRecording, refreshDropdowns, refreshPerformanceUI, refreshSettingsUI, refreshShortcutUI, shortcutLabel, showSettingsHint };
