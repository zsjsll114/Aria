/* ============================================================
 * 90-eq.js — 由 src/app.js 拆分自动生成（split_app.js）
 * 来源区间: 原第 2145-2476 行 | 单元数: 21
 * 参照源 web/src/app.js 已删除（拆分完成，勿按旧行号定位）；仅改分片
 * ============================================================ */
import { EQ_BANDS, EQ_LABELS, EQ_PRESETS } from '../config/constants.js';
import { compileAutoEq } from '../core/autoeqImport.js';
import { audio } from './20-lyrics-render.js';
import { nextBtn, prevBtn } from './30-dom-refs.js';
import { handleAudioPlayError } from './70-audio-engine.js';
import { CTX_ICONS, ctxMenu, hideCtxMenu, showCtxMenu } from './80-context-menu.js';
import { RATE_OPTIONS, applyPlaybackRate, applyPreservesPitch, downloadCurrentSong } from './85-rate-download.js';
import { nextTrack, prevTrack } from './95-track-loading.js';
import { fetchLyricLinesFromSource, probeLyricSourcesAvailability, switchLyricSource } from './170-lyric-sources.js';
import { convertToEnhancedLrc, formatTimestamp } from '../services/enhancedLrcConverter.js';
import { KRC_XOR_KEY } from '../services/krcParser.js';
import { logError, logCatch } from '../services/log.js';
import { setHint } from './120-search-results.js'; // 提示条唯一入口（90↔120 无环：120 不 import 90）
import { escapeHtml as _escapeHtml } from '../utils/formatters.js';
import { realWordsOf } from '../parsers/wordTiming.js'; // 下载歌词时区分真实逐字 / 兜底合成
/* EQ 模型层。本分片把它原样 re-export（见文件末尾），所以 175/190/258 等消费方无需改动。 */
import {
    applyChannelMode, applyEqGains, applyEqPreset, applySpatialAudio, applyVirtualStage,
    cleanupEqAudioGraph, ensureAudioGraph, eqGraphBuiltOnce, getCustomEqs, initEqAudioGraph,
    initEqualizer, loadEqSettings, saveEqPreset, saveEqSettings, setEqBand, wantsAudioGraph,
} from '../core/equalizer.js';

/* 是否因跨域失败，避免重复尝试 */
/* EQ 的音频图 / 增益状态 / 持久化已迁到 core/equalizer.js（core 层接管第 4 个模块，2026-09-25）。
   逻辑逐行照搬自本分片，行为不变——包括用户自定义预设（getCustomEqs）与输出链上的
   响度归一化压缩器，旧快照这两块都缺，所以是重新抽取而不是接线。
   本分片只保留 DOM：频段滑块、预设按钮、面板开合、分享码 UI。

   三个刷新回调对应活实现里三种不同的重渲染范围，别合并：拖频段时只刷新数值文本与
   预设高亮，绝不重建滑块，否则拖拽会被自己的重渲染打断。 */
function _emitEqFxChange() {
    if (typeof window !== 'undefined') {
        try { window.dispatchEvent(new CustomEvent('aria:stage-fx-change')); } catch (_e) { /* ignore */ }
    }
}

initEqualizer({
    audio,
    onPlayError: () => handleAudioPlayError(),
    onChanged: () => { buildEqPresets(); _emitEqFxChange(); },
    onPresetApplied: () => { buildEqBands(); buildEqPresets(); _emitEqFxChange(); },
    onBandChanged: (idx) => {
        const valEl = typeof document !== 'undefined' ? document.getElementById('eq-val-' + idx) : null;
        if (valEl) valEl.textContent = (eqGains[idx] > 0 ? '+' : '') + eqGains[idx];
        _emitEqFxChange();
    },
});

/* 启动时读回上次增益 */
loadEqSettings();

/* 预设保存入口（设置面板与 HTML onclick 都用这个名字） */
window.saveEqPreset = (name) => saveEqPreset(name);

/* 单个频段改变：状态与持久化在 core，这里只负责它不重建滑块的那部分刷新 */
function onEqBandChange(idx, val) {
            setEqBand(idx, val);
        }

/* 渲染频段滑块 */
function buildEqBands() {
            const container = typeof document !== 'undefined' ? document.getElementById('eqBands') : null;
            if (!container) return;
            container.innerHTML = EQ_BANDS.map((freq, i) => `
                <div class="eq-band">
                    <div class="eq-band-value" id="eq-val-${i}">${(eqGains[i] > 0 ? '+' : '') + eqGains[i]}</div>
                    <input type="range" class="eq-slider" min="-12" max="12" step="1" value="${eqGains[i]}" data-band="${i}" orient="vertical">
                    <div class="eq-band-label">${EQ_LABELS[i]}</div>
                </div>
            `).join('');
            container.querySelectorAll('.eq-slider').forEach(slider => {
                slider?.addEventListener('input', (e) => {
                    onEqBandChange(parseInt(e.target.dataset.band), e.target.value);
                });
            });
        }

/* 渲染预设按钮（内置 + 自定义） */
function buildEqPresets() {
            const container = typeof document !== 'undefined' ? document.getElementById('eqPresets') : null;
            if (!container) return;
            const customs = getCustomEqs();
            const names = [...Object.keys(EQ_PRESETS), ...Object.keys(customs)];
            container.innerHTML = names.map(name => {
                const active = name === eqActivePreset ? ' active' : '';
                return `<button class="eq-preset${active}" data-preset="${_escapeHtml(name)}">${_escapeHtml(name)}</button>`;
            }).join('');
            container.querySelectorAll('.eq-preset').forEach(btn => {
                btn?.addEventListener('click', (e) => {
                    e.stopPropagation();
                    applyEqPreset(btn.dataset.preset);
                });
            });
        }

/* ★ AutoEQ PEQ 导入（需求 3）：粘贴文本 → 折算到 10 段 → 应用 + 刷新面板。
   解析/折算在 core/autoeqImport.js（标准 RBJ 公式，不自己造算法）；
   这里只管"写进 EQ 状态 + 把面板重新画一遍"。
   @returns {{ok:boolean, error?:string, report?:object}} */
function applyAutoEqText(text) {
            const r = compileAutoEq(text, EQ_BANDS);
            if (!r.ok) return r;
            applyEqGains(r.gains);   /* 落状态 + 持久化 + 若图已建立刻生效 */
            /* 面板可能开着：重建频段滑块与预设高亮（导入后应显示「自定义」） */
            buildEqBands();
            buildEqPresets();
            return r;
        }

/* 打开 / 关闭面板 */
async function openEqPanel() {            /* 懒初始化音频图（异步，需测试跨域） */
            const ok = await initEqAudioGraph();
            if (!ok) {
                /* 初始化失败（通常因跨域限制），用确认对话框提示 */
                /* P3-a：改用统一的玻璃对话框。原先靠「先调 showCtxConfirm，再去改静态
                   #ctxConfirm 的按钮」拼出单按钮提示；静态节点退役后必须显式声明形态。 */
                if (typeof window.showGlassAlert === 'function') {
                    window.showGlassAlert({
                        title: '均衡器不可用',
                        desc: '当前歌曲不支持均衡器（跨域限制），请尝试本地文件或支持 CORS 的音源。',
                        okText: '知道了',
                    });
                }
                return;
            }
            /* 应用当前增益 */
            if (eqInited) {
                eqGains.forEach((g, i) => {
                    if (eqFilterNodes[i]) eqFilterNodes[i].gain.setValueAtTime(g, audioCtx.currentTime);
                });
            }
            /* 设置标题 */
            const titleEl = typeof document !== 'undefined' ? document.getElementById('eqTitle') : null;
            if (titleEl) titleEl.innerHTML = CTX_ICONS.eq + '<span>均衡器</span>';
            /* 渲染内容 */
            buildEqPresets();
            buildEqBands();
            /* 居中显示（严格收拢在标题栏、左侧栏与底栏安全区内） */
            const panel = typeof document !== 'undefined' ? document.getElementById('eqPanel') : null;
            if (!panel) return;
            panel.style.left = '0px';
            panel.style.top = '0px';
            panel.classList.add('visible');
            const w = panel.offsetWidth;
            const h = panel.offsetHeight;
            const wsReady = document.body.classList.contains('aria-ws-ready');
            const hubOpen = document.body.classList.contains('aria-hub-open');
            const minLeft = wsReady ? ((hubOpen ? 216 : 56) + 12) : 12;
            const minTop = (wsReady || document.body.classList.contains('aria-desktop')) ? 60 : 12;
            const maxRight = window.innerWidth - 12;
            const maxBottom = window.innerHeight - (hubOpen ? 88 : 12);
            const targetLeft = minLeft + Math.max(0, (maxRight - minLeft - w) / 2);
            const targetTop = minTop + Math.max(0, (maxBottom - minTop - h) / 2);
            panel.style.left = Math.max(minLeft, Math.min(targetLeft, maxRight - w)) + 'px';
            panel.style.top = Math.max(minTop, Math.min(targetTop, maxBottom - h)) + 'px';
            startEqOverlayAutoClose();
        }

function hideEqPanel() {
            stopEqOverlayAutoClose();
            document.getElementById('eqPanel')?.classList.remove('visible');
        }

/* 当均衡器开启期间打开其它任意弹窗/功能页时自动收起均衡器（保留均衡器内“保存预设”输入框 .aria-dialog-overlay） */
const EQ_OTHER_OVERLAY_IDS = [
    'viewModeOverlay', 'sleepTimerOverlay', 'lyricSourceOverlay', 'playSourceOverlay',
    'diagnosticsOverlay', 'colorPickerOverlay', 'desktopWidgetsOverlay', 'settingsOverlay',
    'favoritesOverlay', 'playlistsOverlay', 'rankingsOverlay', 'hotPlaylistsOverlay',
    'searchOverlay', 'modMarketplaceOverlay', 'roamingOverlay', 'recentOverlay',
    'statsOverlay', 'audioRecognizeOverlay', 'lyricSearchOverlay', 'artistOverlay',
    'addToPlaylistOverlay', 'importPlaylistOverlay', 'createPlaylistModalOverlay',
    'selfFavOverlay', 'ariaStemMixerPanel', 'ariaMvExportOverlay',
    'ariaLyricNotesOverlay', 'ariaListenTogetherOverlay', 'shortcutGuideOverlay',
];
let eqAutoCloseObserver = null;
let eqBodyChildObserver = null;
function stopEqOverlayAutoClose() {
    if (eqAutoCloseObserver) { eqAutoCloseObserver.disconnect(); eqAutoCloseObserver = null; }
    if (eqBodyChildObserver) { eqBodyChildObserver.disconnect(); eqBodyChildObserver = null; }
}
function startEqOverlayAutoClose() {
    if (typeof document === 'undefined' || typeof MutationObserver !== 'function') return;
    stopEqOverlayAutoClose();
    const onOtherOpen = () => {
        const eq = document.getElementById('eqPanel');
        if (eq && eq.classList.contains('visible')) hideEqPanel();
    };
    eqAutoCloseObserver = new MutationObserver((muts) => {
        for (const m of muts) {
            const t = m.target;
            if (t instanceof Element && t.classList.contains('visible')) {
                onOtherOpen();
                return;
            }
        }
    });
    for (const id of EQ_OTHER_OVERLAY_IDS) {
        const el = document.getElementById(id);
        if (el) eqAutoCloseObserver.observe(el, { attributes: true, attributeFilter: ['class'] });
    }
    eqBodyChildObserver = new MutationObserver((muts) => {
        for (const m of muts) {
            for (const n of m.addedNodes) {
                if (!(n instanceof Element)) continue;
                if (n.classList.contains('aria-dialog-overlay')) continue;
                if (n.classList.contains('aria-feature-overlay')
                    || n.classList.contains('aria-scguide-overlay')
                    || n.classList.contains('vfx-recipe-overlay')
                    || n.id === 'ariaStemMixerPanel') {
                    onOtherOpen();
                    return;
                }
            }
        }
    });
    if (document.body) eqBodyChildObserver.observe(document.body, { childList: true });
}

if (typeof document !== 'undefined') {
            const eqPanelEl = document.getElementById('eqPanel');
            eqPanelEl?.addEventListener('click', (e) => e.stopPropagation());
            document.getElementById('eqCloseBtn')?.addEventListener('click', (e) => {
                e.stopPropagation();
                hideEqPanel();
            });
            document.getElementById('eqResetBtn')?.addEventListener('click', (e) => {
                e.stopPropagation();
                applyEqPreset('默认');
            });
            /* ★ 保存为自定义预设：毛玻璃命名弹窗（showGlassPrompt 由 258 提供） */
            document.getElementById('eqSaveBtn')?.addEventListener('click', (e) => {
                e.stopPropagation();
                if (typeof window.showGlassPrompt !== 'function') { if (typeof setHint === 'function') setHint('预设面板暂不可用'); return; }
                window.showGlassPrompt({
                    title: '保存为自定义预设',
                    placeholder: '例如：我的重低音',
                    value: '',
                    onSubmit(name) {
                        if (name) window.saveEqPreset(name);
                    }
                });
            });
        }

/* 均衡器常驻调音体验：允许连续调节多个频段/预设/重置而不意外关闭，仅通过右上角关闭按钮或 Escape 退出 */
if (typeof document !== "undefined") document.addEventListener('keydown', (e) => {
            const eqEl = document.getElementById('eqPanel');
            if (e.key === 'Escape' && !e.defaultPrevented && eqEl && eqEl.classList.contains('visible')) {
                e.preventDefault();
                e.stopPropagation();
                hideEqPanel();
            }
        });

/* 构建更多菜单（优先打开右上角舞台「⋯」面板；无面板时回退原右键菜单） */
function openMoreMenu() {
            const aria = (typeof window !== 'undefined' && window.Aria) || {};
            if (typeof aria.openStageMenu === 'function') {
                aria.openStageMenu();
                return;
            }
            const stageMore = typeof document !== 'undefined' ? document.getElementById('ariaStageMoreBtn') : null;
            if (stageMore) {
                stageMore.click();
                return;
            }
            const items = [
                {
                    key: 'speed',
                    label: '倍速',
                    icon: CTX_ICONS.speed,
                    submenu: buildSpeedSubmenu()
                },
                { key: 'eq', label: '均衡器', icon: CTX_ICONS.eq, onClick: openEqPanel },
                { key: 'viewmode', label: '切换样式', icon: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"></rect><rect x="14" y="3" width="7" height="7"></rect><rect x="14" y="14" width="7" height="7"></rect><rect x="3" y="14" width="7" height="7"></rect></svg>', onClick: () => document.getElementById('openViewModeBtn').click() },
                { key: 'lyricsource', label: '切换歌词来源', icon: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 1l4 4-4 4"></path><path d="M3 11V9a4 4 0 0 1 4-4h14"></path><path d="M7 23l-4-4 4-4"></path><path d="M21 13v2a4 4 0 0 1-4 4H3"></path></svg>', onClick: switchLyricSource },
                { key: 'lyric-download', label: '下载歌词', icon: CTX_ICONS.download, onClick: openLyricDownloadModal },
                { key: 'download', label: '下载', icon: CTX_ICONS.download, onClick: downloadCurrentSong },
                { key: 'settings', label: '设置', icon: CTX_ICONS.settings, onClick: () => document.getElementById('openSettingsBtn').click() }
            ];
            /* ★ 默认（cover）模式下 .bottom-control-bar 只有 view-lyrics/pv/dimension/wordcloud/
               neon/letterpress/tunnel 这些规则把它 display:flex，cover 没有对应规则 → 整条底栏
               display:none，于是挂在底栏上的「双语排版 / 取链详情 / 应用诊断」三个入口在默认模式
               一个都点不到（此前 AGENTS.md 约束 14 说「常显面只有底栏」是反的）。
               这里按句柄存在与否补进「更多」菜单：不显示比显示了点了没反应好。 */
            const extra = [];
            /* ★ 歌词海报（需求 2）：合成封面 + 歌名 + 当前歌词出图。
               由 304-lyric-poster.js 自注册到 Aria（本文件不 import 它，
               与下面 bilingual / abLoop / playSource / diagnostics 同一套扩展方式）。 */
            if (aria.poster && typeof aria.poster.openStudio === 'function') {
                extra.push({
                    key: 'lyric-poster', label: '歌词海报', icon: CTX_ICONS.photo,
                    onClick: () => {
                        aria.poster.openStudio().catch((e) => logCatch('moreMenu', e));
                    },
                });
            } else if (aria.poster && typeof aria.poster.menuItems === 'function') {
                try {
                    const posterSub = aria.poster.menuItems();
                    if (Array.isArray(posterSub) && posterSub.length) {
                        extra.push({
                            key: 'lyric-poster', label: '歌词海报', icon: CTX_ICONS.photo,
                            submenu: posterSub
                        });
                    }
                } catch (e) { logCatch('moreMenu', e); }
            }
            if (aria.roaming && typeof aria.roaming.openHub === 'function') {
                extra.push({
                    key: 'roaming-hub', label: '听歌漫游', icon: CTX_ICONS.radio, active: Boolean(aria.roaming.isActive && aria.roaming.isActive()),
                    onClick: () => { try { aria.roaming.openHub(); } catch (e) { logCatch('moreMenu', e); } }
                });
                if (typeof aria.roaming.startFromCurrent === 'function' && currentSongData && (currentSongData.title || currentSongData.id)) {
                    extra.push({
                        key: 'roaming-seed', label: '从这首歌漫游', icon: CTX_ICONS.radio,
                        onClick: () => { try { aria.roaming.startFromCurrent(); } catch (e) { logCatch('moreMenu', e); } }
                    });
                }
            }
            if (aria.__bilingualCycle && typeof aria.__bilingualCycle.cycle === 'function') {
                extra.push({
                    key: 'bilingual', label: '双语排版', icon: CTX_ICONS.bilingual,
                    onClick: () => { try { aria.__bilingualCycle.cycle(); } catch (e) { logCatch('moreMenu', e); } }
                });
            }
            if (aria.abLoop && typeof aria.abLoop.toggleLineLoop === 'function') {
                const ab = aria.abLoop;
                const st = () => { try { return ab.state().mode; } catch (e) { logCatch('moreMenu', e); return 'off'; } };
                extra.push({
                    key: 'ab-line', label: '单句循环', icon: CTX_ICONS.loop, active: st() === 'line',
                    onClick: () => { try { ab.toggleLineLoop(); } catch (e) { logCatch('moreMenu', e); } }
                });
                extra.push({
                    key: 'ab-mark', label: 'A-B 循环', icon: CTX_ICONS.loop, active: st() === 'ab',
                    onClick: () => { try { ab.markBoundary(); } catch (e) { logCatch('moreMenu', e); } }
                });
            }
            if (aria.playSource && typeof aria.playSource.show === 'function') {
                extra.push({
                    key: 'play-source', label: '取链详情', icon: CTX_ICONS.link,
                    onClick: () => { try { aria.playSource.show(); } catch (e) { logCatch('moreMenu', e); } }
                });
            }
            if (aria.diagnostics && typeof aria.diagnostics.show === 'function') {
                extra.push({
                    key: 'diagnostics', label: '应用诊断', icon: CTX_ICONS.pulse,
                    onClick: () => { try { aria.diagnostics.show(); } catch (e) { logCatch('moreMenu', e); } }
                });
            }
            if (extra.length) items.splice(items.length - 1, 0, { key: 'sep-diag', separator: true }, ...extra);
            const rect = moreBtn.getBoundingClientRect();
            /* 默认模式下这个菜单已有 10 项：单列在小窗口里会顶出屏幕底（菜单只夹 top≥8px），
               排两列后高度减半。列数由 showCtxMenu 的 opts 给，别在 CSS 里写死。 */
            showCtxMenu(items, rect.left, rect.bottom + 4, { columns: 2 });
        }

function buildSpeedSubmenu() {
            const items = RATE_OPTIONS.map(r => ({
                key: 'rate-' + r,
                label: r + 'x',
                active: Math.abs(currentPlaybackRate - r) < 0.001,
                onClick: () => applyPlaybackRate(r)
            }));
            items.push({
                key: 'sep-pitch',
                separator: true
            });
            items.push({
                key: 'preserve-pitch',
                label: '变速不变调',
                active: preservesPitch,
                onClick: () => applyPreservesPitch(!preservesPitch)
            });
            return items;
        }

/* ==================== 下载歌词（弹窗：先选歌词来源，再选保存格式） ==================== */

/* 歌词下载弹窗可选来源（以当前正在使用的来源为首选） */
const LYRIC_DL_SOURCES = [
    { key: 'current', name: '当前歌词', desc: '使用当前正在显示的歌词' },
    { key: 'tencent', name: 'QQ音乐', desc: '从QQ音乐获取官方歌词与翻译' },
    { key: 'netease', name: '网易云音乐', desc: '从网易云音乐获取官方歌词与翻译' },
    { key: 'kuwo', name: '酷我音乐', desc: '从酷我音乐获取官方高匹配度歌词' },
    { key: 'kugou', name: '酷狗音乐 (KRC)', desc: '从酷狗音乐获取高精度逐字歌词' },
    { key: 'amll', name: 'AMLL 歌词库 (TTML)', desc: '开源社区贡献的高质量逐字歌词' },
    { key: 'lrclib', name: 'LRCLIB (开放词库)', desc: '全球开源开放歌词数据库' }
];

const LYRIC_DL_FORMATS = [
    { key: 'lrc', name: 'LRC', desc: '逐行歌词 · 兼容性最好' },
    { key: 'elrc', name: 'E-LRC', desc: '增强逐字时间轴' },
    { key: 'qrc', name: 'QRC', desc: 'QQ 音乐逐字格式' },
    { key: 'krc', name: 'KRC', desc: '酷狗音乐加密格式' }
];

function openLyricDownloadModal() {
    const overlay = typeof document !== 'undefined' ? document.getElementById('lyricDownloadOverlay') : null;
    if (!overlay) return;
    hideCtxMenu();

    const body = typeof document !== 'undefined' ? document.getElementById('lyricDownloadBody') : null;
    if (!body) return;

    const curLyricLines = (typeof window !== 'undefined' && Array.isArray(Aria.__ariaLyrics) && Aria.__ariaLyrics.length) ? Aria.__ariaLyrics : null;
    const isPlayingSong = !!(typeof globalThis !== 'undefined' && globalThis.currentSongData && globalThis.currentSongData.title);
    const songTitle = (globalThis.currentSongData && globalThis.currentSongData.title) ? globalThis.currentSongData.title : '';
    const songArtist = (globalThis.currentSongData && globalThis.currentSongData.artist) ? globalThis.currentSongData.artist : '';
    const songSource = (globalThis.currentSongData && globalThis.currentSongData.source) || (globalThis.currentSongData && globalThis.currentSongData.mid ? 'tencent' : 'netease');
    const currentLyricSrc = (typeof switchLyricSource === 'function' && globalThis.lyricSourceOverride) ? globalThis.lyricSourceOverride : (globalThis.lyricSourceOverride || songSource);

    let html = '';
    html += `<div class="lyric-source-hint" id="lyricDownloadHint">选择下载歌词的来源（当前歌曲: <b>${_escapeHtml(songTitle || '未播放')}</b>）</div>`;
    html += '<div class="lyric-download-step">步骤 1 · 选择歌词来源</div>';
    html += '<div id="lyricDownloadSources" class="lyric-download-sources">';
    LYRIC_DL_SOURCES.forEach(src => {
        const disabled = src.key === 'current' && !curLyricLines;
        const name = src.key === 'current' ? `${src.name}${curLyricLines ? `（${curLyricLines.length} 行）` : ''}` : src.name;
        html += `
            <div class="lyric-source-option ${disabled ? 'unavailable' : ''}" data-source="${src.key}" id="ldlOpt_${src.key}">
                <div class="lyric-source-info">
                    <div class="lyric-source-name">${_escapeHtml(name)}</div>
                    <div class="lyric-source-desc">${_escapeHtml(src.desc)}</div>
                    <div class="lyric-source-badges" id="ldlBadges_${src.key}"></div>
                    <div class="lyric-download-src-status" id="ldlStatus_${src.key}"></div>
                </div>
                <div class="lyric-download-check" id="ldlCheck_${src.key}"></div>
            </div>`;
    });
    html += '</div>';
    html += `
        <div class="lyric-download-format-section" id="lyricDownloadFormatSection" style="display:none;">
            <div class="lyric-download-step">步骤 2 · 选择保存格式（${LYRIC_DL_FORMATS.length} 种格式可导出）</div>
            <div class="lyric-download-formats" id="lyricDownloadFormats"></div>
        </div>`;
    body.innerHTML = html;

    overlay.classList.add('visible');
    window._lyricDlData = null;

    /* ★ 当前歌词来源：直接用已加载歌词计算 tag（行数/逐字逐行/翻译） */
    if (curLyricLines) {
        const badgesEl = typeof document !== 'undefined' ? document.getElementById('ldlBadges_current') : null;
        if (badgesEl) {
            const hasWord = curLyricLines.some(l => l.words && l.words.length > 0 && l.words.some(w => w.start !== undefined || w.end !== undefined));
            const hasTrans = curLyricLines.some(l => l.translation && String(l.translation).trim() && String(l.translation).trim() !== '//');
            let tagHtml = `<span class="lyric-badge score-high">${curLyricLines.length} 行</span>`;
            tagHtml += hasWord ? '<span class="lyric-badge feat-word">逐字歌词</span>' : '<span class="lyric-badge score-med">逐行歌词</span>';
            if (hasTrans) tagHtml += '<span class="lyric-badge feat-trans">双语翻译</span>';
            badgesEl.innerHTML = tagHtml;
        }
    }

    /* ★ 其余来源：复用歌词源弹窗的并发探测，实时渲染 匹配度/逐字/逐行/翻译 tag */
    if (isPlayingSong && typeof probeLyricSourcesAvailability === 'function') {
        probeLyricSourcesAvailability(songTitle, songArtist, currentLyricSrc, 'ldlBadges_', 'ldlOpt_');
    }

    /* 来源点击 */
    body.querySelectorAll('.lyric-source-option').forEach(opt => {
        opt.addEventListener('click', async () => {
            const srcKey = opt.dataset.source;
            if (opt.classList.contains('unavailable')) {
                if (typeof window.showToast === 'function') window.showToast('当前没有可用的歌词');
                return;
            }
            if (opt.classList.contains('loading')) return;
            body.querySelectorAll('.lyric-source-option').forEach(o => o.classList.remove('active'));
            opt.classList.add('loading');
            const statusEl = typeof document !== 'undefined' ? document.getElementById('ldlStatus_' + srcKey) : null;
            if (statusEl) statusEl.innerHTML = '<span class="lyric-badge score-med">获取中…</span>';

            let lines = null;
            if (srcKey === 'current') {
                lines = curLyricLines;
            } else {
                if (!isPlayingSong) {
                    if (typeof window.showToast === 'function') window.showToast('请先播放歌曲，再从该来源获取歌词');
                } else if (typeof fetchLyricLinesFromSource === 'function') {
                    try {
                        const fetched = await fetchLyricLinesFromSource(srcKey);
                        if (fetched && Array.isArray(fetched.originals) && fetched.originals.length > 0) {
                            lines = fetched.originals;
                        }
                    } catch { lines = null; }
                }
            }

            opt.classList.remove('loading');
            if (lines && lines.length) {
                opt.classList.add('active');
                if (statusEl) statusEl.innerHTML = `<span class="lyric-badge score-high">${lines.length} 行歌词已就绪</span>`;
                window._lyricDlData = lines;
                _buildLyricDlFormats(srcKey);
            } else {
                opt.classList.remove('active');
                if (statusEl) statusEl.innerHTML = '<span class="lyric-badge score-low">未获取到有效歌词</span>';
                if (typeof window.showToast === 'function') window.showToast('该来源未能获取到有效歌词，请换一个来源');
            }
        });
    });
}

function _buildLyricDlFormats(srcKey) {
    const fmtBox = typeof document !== 'undefined' ? document.getElementById('lyricDownloadFormats') : null;
    const sec = typeof document !== 'undefined' ? document.getElementById('lyricDownloadFormatSection') : null;
    if (!fmtBox || !sec) return;
    let html = '';
    LYRIC_DL_FORMATS.forEach(f => {
        html += `
            <div class="lyric-download-format" data-format="${f.key}" title="${_escapeHtml(f.desc)}">
                <div class="lyric-download-format-name">${_escapeHtml(f.name)}</div>
                <div class="lyric-download-format-desc">${_escapeHtml(f.desc)}</div>
            </div>`;
    });
    fmtBox.innerHTML = html;
    sec.style.display = 'block';
    fmtBox.querySelectorAll('.lyric-download-format').forEach(el => {
        el.addEventListener('click', () => {
            const fmt = el.dataset.format;
            const lines = window._lyricDlData;
            if (lines && lines.length) downloadLyric(fmt, lines);
            else if (typeof window.showToast === 'function') window.showToast('请先选择歌词来源');
        });
    });
}

function closeLyricDownloadModal() {
    const overlay = typeof document !== 'undefined' ? document.getElementById('lyricDownloadOverlay') : null;
    if (overlay) overlay.classList.remove('visible');
    window._lyricDlData = null;
}

function _sanitizeFileName(s) {
            return String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim() || '歌词';
        }

function _currentLyricMeta() {
            const sd = globalThis.currentSongData || {};
            const duration = audio && typeof audio.duration === 'number' && isFinite(audio.duration) ? audio.duration : 0;
            return {
                title: sd.title || '未知歌曲',
                artist: sd.artist || sd.singer || '未知歌手',
                duration
            };
        }

function _plainLrcText(lines) {
            const out = [];
            for (const line of lines) {
                const start = line.start !== undefined ? line.start : (line.time || 0);
                const text = (line.original || line.text || '').trim();
                if (text) out.push(`${formatTimestamp(start)}${text}`);
            }
            return out.join('\n');
        }

function _base64EncodeUtf8(text) {
            const bytes = new TextEncoder().encode(text);
            let bin = '';
            for (const b of bytes) bin += String.fromCharCode(b);
            return btoa(bin);
        }

/* KRC 语法: [lineStart,lineDuration]<relStart,wordDur,0>word... */
function _krcText(lines) {
            const out = [];
            for (const line of lines) {
                const start = line.start !== undefined ? line.start : (line.time || 0);
                const end = line.end !== undefined ? line.end : (start + 3500);
                const dur = Math.max(1, Math.round(end - start));
                const words = realWordsOf(line);
                if (words) {
                    let s = `[${Math.round(start)},${dur}]`;
                    for (const w of words) {
                        const ws = w.start !== undefined ? w.start : start;
                        const we = w.end !== undefined ? w.end : (ws + 250);
                        const rel = Math.max(0, Math.round(ws - start));
                        const wd = Math.max(1, Math.round(we - ws));
                        const wt = String(w.text || '').replace(/</g, '&lt;');
                        s += `<${rel},${wd},0>${wt}`;
                    }
                    out.push(s);
                } else {
                    const text = (line.original || line.text || '').trim();
                    if (text) out.push(`[${Math.round(start)},${dur}]<0,${dur},0>${text}`);
                }
            }
            return out.join('\n');
        }

/* KRC 加密: deflate 压缩 → XOR → _base64，前置 'krc1' 魔数 */
async function _krcEncode(krcText) {
            let bytes;
            if (typeof CompressionStream !== 'undefined') {
                const raw = new TextEncoder().encode(krcText);
                const ds = new CompressionStream('deflate');
                const writer = ds.writable.getWriter();
                writer.write(raw);
                writer.close();
                bytes = new Uint8Array(await new Response(ds.readable).arrayBuffer());
            } else {
                bytes = new TextEncoder().encode(krcText);
            }
            const xored = new Uint8Array(bytes.length);
            for (let i = 0; i < bytes.length; i++) xored[i] = bytes[i] ^ KRC_XOR_KEY[i % KRC_XOR_KEY.length];
            const full = new Uint8Array(bytes.length + 4);
            full.set([0x6b, 0x72, 0x63, 0x31]); /* 'krc1' */
            full.set(xored, 4);
            let bin = '';
            for (const b of full) bin += String.fromCharCode(b);
            return btoa(bin);
        }

function _triggerLyricDownload(content, filename, mime) {
            const blob = new Blob(['\ufeff' + content], { type: mime + ';charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            setTimeout(() => {
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
            }, 800);
        }

async function downloadLyric(format, linesOverride) {
            const lines = linesOverride || ((typeof window !== 'undefined' && Array.isArray(Aria.__ariaLyrics)) ? Aria.__ariaLyrics : null);
            if (!lines || lines.length === 0) {
                if (typeof window.showToast === 'function') window.showToast('当前没有可下载的歌词');
                return;
            }
            const meta = _currentLyricMeta();
            const base = `${_sanitizeFileName(meta.title)} - ${_sanitizeFileName(meta.artist)}`;
            try {
                let content = '';
                let ext = 'lrc';
                let mime = 'text/plain';
                if (format === 'lrc') {
                    content = _plainLrcText(lines);
                } else if (format === 'elrc') {
                    content = convertToEnhancedLrc(lines, { title: meta.title, artist: meta.artist, duration: meta.duration });
                    ext = 'elrc';
                } else if (format === 'qrc') {
                    content = _base64EncodeUtf8(convertToEnhancedLrc(lines, { title: meta.title, artist: meta.artist, duration: meta.duration }));
                    ext = 'qrc';
                    mime = 'application/octet-stream';
                } else if (format === 'krc') {
                    content = await _krcEncode(_krcText(lines));
                    ext = 'krc';
                    mime = 'application/octet-stream';
                }
                if (!content) throw new Error('empty content');
                _triggerLyricDownload(content, `${base}.${ext}`, mime);
                if (typeof window.showToast === 'function') window.showToast(`歌词已导出为 ${ext.toUpperCase()}`);
            } catch (err) {
                logError('eq', '[Lyric Download] 导出失败:', err);
                if (typeof window.showToast === 'function') window.showToast('歌词导出失败');
            }
        }

const coverEqBtn = typeof document !== 'undefined' ? document.getElementById('coverEqBtn') : null;
const moreBtn = typeof document !== 'undefined'
    ? (document.getElementById('moreBtn') || document.getElementById('ariaStageMoreBtn'))
    : null;

/* 默认（封面）模式右侧播控键：从均衡器切换为倍速弹层（均衡器已升格进右上角控制中心快捷磁贴） */
let _coverSpeedPop = null;
function syncCoverSpeedUi() {
    const rate = typeof currentPlaybackRate === 'number' && Number.isFinite(currentPlaybackRate) ? currentPlaybackRate : 1;
    const isCustom = Math.abs(rate - 1) > 0.001;
    const badge = typeof document !== 'undefined' ? document.getElementById('coverSpeedBadge') : null;
    if (coverEqBtn) {
        coverEqBtn.classList.toggle('is-speed-active', isCustom);
        const label = isCustom ? `播放速度 ${rate}x` : '播放速度';
        coverEqBtn.setAttribute('data-tooltip', label);
        coverEqBtn.setAttribute('aria-label', label);
        coverEqBtn.title = label;
    }
    if (badge) {
        badge.textContent = `${rate}x`;
        badge.hidden = !isCustom;
    }
    const bVal = typeof document !== 'undefined' ? document.getElementById('bottomSpeedValue') : null;
    if (bVal) bVal.textContent = `${rate}x`;
    const bSub = typeof document !== 'undefined' ? document.getElementById('speedSubmenu') : null;
    if (bSub) {
        bSub.querySelectorAll('.speed-option[data-speed]').forEach((o) => {
            o.classList.toggle('active', Math.abs(parseFloat(o.dataset.speed || '1') - rate) < 0.001);
        });
        const bPitch = document.getElementById('bottomPitchToggle');
        if (bPitch) bPitch.classList.toggle('active', Boolean(preservesPitch));
    }
}

function hideCoverSpeedPopover() {
    if (_coverSpeedPop) _coverSpeedPop.classList.remove('visible');
    coverEqBtn?.setAttribute('aria-expanded', 'false');
}

function renderCoverSpeedPopover() {
    if (typeof document === 'undefined') return null;
    if (!_coverSpeedPop) {
        _coverSpeedPop = document.createElement('div');
        _coverSpeedPop.id = 'coverSpeedPopover';
        _coverSpeedPop.className = 'cover-speed-popover';
        _coverSpeedPop.setAttribute('role', 'menu');
        _coverSpeedPop.addEventListener('click', (e) => e.stopPropagation());
        document.body.appendChild(_coverSpeedPop);
    }
    const rate = typeof currentPlaybackRate === 'number' && Number.isFinite(currentPlaybackRate) ? currentPlaybackRate : 1;
    const pitchOn = Boolean(preservesPitch);
    _coverSpeedPop.innerHTML = `
        <div class="csp-head">
            <span class="csp-title">播放速度</span>
            <button type="button" class="csp-pitch${pitchOn ? ' is-on' : ''}" data-csp-pitch="1">变速不变调</button>
        </div>
        <div class="csp-pills">
            ${RATE_OPTIONS.map((r) => `<button type="button" class="csp-pill${Math.abs(rate - r) < 0.001 ? ' is-on' : ''}" data-csp-rate="${r}">${r}x</button>`).join('')}
        </div>
    `;
    _coverSpeedPop.querySelectorAll('[data-csp-rate]').forEach((el) => {
        el.addEventListener('click', (e) => {
            e.stopPropagation();
            const r = parseFloat(el.getAttribute('data-csp-rate') || '1');
            if (Number.isFinite(r)) {
                applyPlaybackRate(r);
                syncCoverSpeedUi();
                renderCoverSpeedPopover();
            }
        });
    });
    _coverSpeedPop.querySelector('[data-csp-pitch]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        applyPreservesPitch(!preservesPitch);
        syncCoverSpeedUi();
        renderCoverSpeedPopover();
    });
    return _coverSpeedPop;
}

function toggleCoverSpeedPopover() {
    if (!coverEqBtn) return;
    if (_coverSpeedPop && _coverSpeedPop.classList.contains('visible')) {
        hideCoverSpeedPopover();
        return;
    }
    const pop = renderCoverSpeedPopover();
    if (!pop) return;
    pop.classList.add('visible');
    const r = coverEqBtn.getBoundingClientRect();
    const pw = pop.offsetWidth || 236;
    const ph = pop.offsetHeight || 96;
    const left = Math.max(12, Math.min(window.innerWidth - pw - 12, Math.round(r.left + r.width / 2 - pw / 2)));
    const top = Math.max(12, Math.round(r.top - ph - 10));
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
    coverEqBtn.setAttribute('aria-expanded', 'true');
}

coverEqBtn?.addEventListener('click', (e) => {
            e.stopPropagation();
            hideCtxMenu();
            toggleCoverSpeedPopover();
        });

if (typeof document !== 'undefined') {
    document.addEventListener('click', (e) => {
        if (!_coverSpeedPop || !_coverSpeedPop.classList.contains('visible')) return;
        const t = e.target;
        if (t instanceof Element && (t.closest('#coverSpeedPopover') || t.closest('#coverEqBtn'))) return;
        hideCoverSpeedPopover();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !e.defaultPrevented && _coverSpeedPop && _coverSpeedPop.classList.contains('visible')) {
            e.preventDefault();
            e.stopPropagation();
            hideCoverSpeedPopover();
        }
    });
}
if (typeof window !== 'undefined') {
    window.addEventListener('aria:rate-change', () => {
        syncCoverSpeedUi();
        if (_coverSpeedPop && _coverSpeedPop.classList.contains('visible')) renderCoverSpeedPopover();
    });
}
syncCoverSpeedUi();

moreBtn?.addEventListener('click', (e) => {
            e.stopPropagation();
            if (ctxMenu.classList.contains('visible')) {
                hideCtxMenu();
            } else {
                hideEqPanel();
                openMoreMenu();
            }
        });

if (typeof window !== 'undefined' && window.Aria) {
    window.Aria.stageTools = {
        openEqPanel,
        hideEqPanel,
        openLyricDownloadModal,
        downloadCurrentSong,
        switchLyricSource,
        getRateOptions: () => RATE_OPTIONS,
        getPlaybackRate: () => (typeof currentPlaybackRate === 'number' ? currentPlaybackRate : 1),
        applyPlaybackRate,
        getPreservesPitch: () => Boolean(preservesPitch),
        applyPreservesPitch,
        getEqPreset: () => eqActivePreset || '默认',
    };
}

/* 上一曲/下一曲 */
prevBtn?.addEventListener('click', () => {
            prevTrack();
        });

nextBtn?.addEventListener('click', () => {
            nextTrack();
        });

/* 下载歌词弹窗：关闭按钮 / 点击遮罩关闭（复用歌词来源弹窗样式体系） */
(function wireLyricDownloadModal() {
    const overlay = typeof document !== 'undefined' ? document.getElementById('lyricDownloadOverlay') : null;
    if (!overlay) return;
    const closeBtn = typeof document !== 'undefined' ? document.getElementById('lyricDownloadCloseBtn') : null;
    closeBtn?.addEventListener('click', () => closeLyricDownloadModal());
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeLyricDownloadModal();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && overlay.classList.contains('visible')) closeLyricDownloadModal();
    });
})();

/* _krcText 一并导出：它是纯函数，且「合成逐字不得写进下载文件」这条正确性
   只有它能被单测覆盖到（走完整下载弹窗要网络 + 模态，测不动）。 */
export { applyAutoEqText, applyChannelMode, applyEqGains, applyEqPreset, applySpatialAudio, applyVirtualStage, buildEqBands, buildEqPresets, buildSpeedSubmenu, cleanupEqAudioGraph, closeLyricDownloadModal, ensureAudioGraph, eqGraphBuiltOnce, hideEqPanel, initEqAudioGraph, loadEqSettings, moreBtn, onEqBandChange, openEqPanel, openLyricDownloadModal, openMoreMenu, saveEqSettings, wantsAudioGraph, _krcText };
