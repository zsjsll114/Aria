/* ============================================================
 * app/327-mod-marketplace.js — 零服务器模组市场与运行时挂载中心
 *
 * 2026-12 改版（借鉴 Folium 模组市场与 Aria 视觉工坊）：
 *  1. 轻盈编辑风页头（精简副标题 + 分类统计胶囊 + 快速导入/安全恢复默认）
 *  2. 全宽搜索栏 + 上标计数分类页签 + 自定义排序下拉（mountDropdown）
 *  3. 16:9 实景/拟真预览卡片（内置外观使用纯 CSS 微缩界面图，Folia 移植使用实景预览图）
 *     · 精简等高卡片：Monogram 头像 / 2 行摘要 / 3 个短标签 / 可信标识 + 详情 + 主按钮
 *     · 详情弹窗（#mmDetailOverlay）：完整说明、参数实时调节、权限与安全清单、概览规格、导出/卸载
 *  4. 零额外后端改动，兼容全部现有 /api/mods/* 接口与 L2 / L3-A / L3-N / L1 模组。
 * ============================================================ */
import Aria from './000-aria-ns.js';
import { translatePhrase } from '../core/i18n.js';
import { applyActiveAppearanceMods, clearAllAppearanceMods } from '../core/modRuntime.js';
import { createSandboxedVisualizerClass } from '../core/visualizers/SandboxedModVisualizer.js';
import {
    fetchActiveModBundle,
    fetchModCatalog,
    fetchModList,
    fetchModRegistries,
    installLocalModBytes,
    installRemoteModUrl,
    safeResetAllMods,
    saveModSettings,
    toggleModEnabled,
    uninstallModById,
    updateModRegistry,
} from '../services/modsApi.js';
import { logCatch } from '../services/log.js';
import { registerRoutePrewarmer } from '../services/hubPreloader.js';
import { mountDropdown } from '../ui/settingsPrimitives.js';
import { esc } from '../utils/formatters.js';

const TAG = 'modMarketplace';
const OVERLAY_ID = 'modMarketplaceOverlay';
const DETAIL_OVERLAY_ID = 'mmDetailOverlay';

const ICONS = Object.freeze({
    close: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    search: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.65" y2="16.65"/></svg>',
    shield: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>',
    box: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>',
    upload: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
    external: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>',
});

/** 内置模组直接复用同源 16:9 实拍预览图（Folia 视觉引擎复用视觉工坊截图，三大官方外观使用实机渲染截图） */
const BUILTIN_PREVIEW_IMAGES = Object.freeze({
    'google-material-ui': 'src/img/mods/google-material-ui.webp',
    'ios26-liquid-glass': 'src/img/mods/ios26-liquid-glass.webp',
    'aria-original-ui': 'src/img/mods/aria-original-ui.webp',
    'folia-tempera': 'src/img/modes/previews/tempera.webp',
    'folia-verse': 'src/img/modes/previews/pv.webp',
});

/** @param {string} zh */
function tx(zh) {
    try { return translatePhrase(zh); } catch (e) { logCatch(TAG, e); return zh; }
}

/** @param {string} id */
function byId(id) {
    return typeof document !== 'undefined' ? document.getElementById(id) : null;
}

const mmState = {
    tab: /** @type {'discover'|'installed'|'sources'|'dev'} */ ('discover'),
    category: /** @type {'all'|'appearance'|'visualizer'|'recipe'} */ ('all'),
    sort: /** @type {'featured'|'enabled'|'name'|'version'} */ ('featured'),
    query: '',
    loading: false,
    lastFetchedAt: 0,
    hasRendered: false,
    feedback: '',
    feedbackErr: false,
    catalogMods: /** @type {Array<any>} */ ([]),
    awesomeItems: /** @type {Array<any>} */ ([]),
    installedMods: /** @type {Array<any>} */ ([]),
    registries: /** @type {Array<any>} */ ([]),
    detailModId: '',
    detailFocusSettings: false,
    registeredVisModes: new Set(),
    activeAppearanceMod: /** @type {{ id: string, name: string, version?: string } | null} */ (null),
};
const MODS_FRESH_MS = 30000;

function setFeedback(msg, isErr = false) {
    mmState.feedback = msg || '';
    mmState.feedbackErr = Boolean(isErr);
}

/* ==================== 运行时水合（L2 外观/窗口 + L3-A 沙箱歌词） ==================== */
function applyActiveBundleToRuntime(bundle) {
    if (!bundle || !bundle.ok) return;
    if (bundle.safeMode) {
        clearAllAppearanceMods();
        mmState.activeAppearanceMod = null;
    } else {
        const appMods = Array.isArray(bundle.appearanceMods) ? bundle.appearanceMods : [];
        applyActiveAppearanceMods(appMods);
        const top = appMods.length ? appMods[appMods.length - 1] : null;
        mmState.activeAppearanceMod = top
            ? { id: String(top.id || ''), name: String(top.name || top.id || ''), version: String(top.version || '') }
            : null;
    }
    if (typeof window !== 'undefined') {
        try {
            window.dispatchEvent(new CustomEvent('aria:mods-changed', { detail: mmState.activeAppearanceMod }));
        } catch (e) { logCatch(TAG, e); }
    }

    const nextModes = new Set();
    const visList = Array.isArray(bundle.visualizers) ? bundle.visualizers : [];
    for (const v of visList) {
        if (!v || !v.modeId || !v.entryHtml) continue;
        nextModes.add(v.modeId);
        const VisCls = createSandboxedVisualizerClass(v);
        if (typeof Aria.registerModVisualizer === 'function') {
            Aria.registerModVisualizer(v, VisCls);
        }
        if (typeof Aria.updateModVisualizerSettings === 'function' && v.settings) {
            Aria.updateModVisualizerSettings(v.modeId, v.settings);
        }
    }

    for (const oldMode of Array.from(mmState.registeredVisModes)) {
        if (!nextModes.has(oldMode)) {
            if (typeof Aria.unregisterModVisualizer === 'function') {
                Aria.unregisterModVisualizer(oldMode);
            }
        }
    }
    mmState.registeredVisModes = nextModes;

    /* 同步社区移植内置歌词引擎（如 Folia 提取的 Tempera / Verse）启停态 */
    const builtinVisList = Array.isArray(bundle.builtinVisualizers) ? bundle.builtinVisualizers : [];
    if (typeof Aria.setBuiltinModeEnabled === 'function') {
        for (const bv of builtinVisList) {
            if (!bv || !bv.modeId) continue;
            Aria.setBuiltinModeEnabled(bv.modeId, Boolean(bv.enabled));
        }
    }

    /* 若用户上次停留在一个社区 L3-A 歌词模式，待注册完成后直接静默切回该模式（零闪回动画） */
    try {
        const savedMode = typeof localStorage !== 'undefined' ? localStorage.getItem('player_view_mode') : '';
        if (savedMode && nextModes.has(savedMode) && typeof Aria.getCurrentViewMode === 'function' && Aria.getCurrentViewMode() !== savedMode) {
            if (typeof Aria.switchViewMode === 'function') Aria.switchViewMode(savedMode, { immediate: true });
        }
    } catch (e) { logCatch(TAG, e); }
}

async function hydrateActiveMods() {
    try {
        const bundle = await fetchActiveModBundle();
        if (bundle && bundle.ok) {
            applyActiveBundleToRuntime(bundle);
        }
    } catch (e) {
        logCatch(TAG, e);
    } finally {
        /* 通知启动屏：外观模组与 L3-A 歌词模组已水合完成，再执行退场动画，彻底消除闪回默认样式 */
        if (typeof window !== 'undefined' && typeof window.__notifyAriaModReady === 'function') {
            try { window.__notifyAriaModReady(); } catch (e) { logCatch(TAG, e); }
        }
    }
}

/* ==================== 辅助函数 ==================== */
function tierBadgeClass(tier) {
    const t = String(tier || '').toUpperCase();
    if (t.includes('L3')) return 'is-l3';
    if (t.includes('L2')) return 'is-l2';
    return 'is-l1';
}

function kindLabel(kind) {
    if (kind === 'appearance') return tx('外观与窗口');
    if (kind === 'visualizer') return tx('歌词样式');
    if (kind === 'recipe') return tx('视觉配方');
    return tx('组合模组');
}

function sourceBadgeInfo(mod) {
    if (mod.nativeBaseline) return { label: tx('原生'), cls: 'is-native' };
    if (mod.sourceScope === 'bundled' || mod.bundled) {
        if (mod.kind === 'visualizer') return { label: tx('移植'), cls: 'is-community' };
        return { label: tx('官方'), cls: 'is-official' };
    }
    if (mod.installed || mod.sourceScope === 'installed') return { label: tx('已装'), cls: 'is-local' };
    return { label: tx('社区'), cls: 'is-community' };
}

function trustInfo(mod) {
    const tier = String(mod.tier || '').toUpperCase();
    if (mod.nativeBaseline) return { label: tx('官方原生基线'), icon: ICONS.shield, cls: 'is-native' };
    if (tier === 'L3-A') return { label: tx('隔离沙箱运行'), icon: ICONS.box, cls: 'is-sandbox' };
    if (tier === 'L3-N') return { label: tx('内置引擎托管'), icon: ICONS.shield, cls: 'is-verified' };
    if (tier === 'L1') return { label: tx('纯 JSON 配方'), icon: ICONS.shield, cls: 'is-verified' };
    return { label: tx('静态安全校验'), icon: ICONS.shield, cls: 'is-verified' };
}

function getModSettingsSchema(mod) {
    if (Array.isArray(mod.settingsSchema) && mod.settingsSchema.length) return mod.settingsSchema;
    if (mod.visualizer && Array.isArray(mod.visualizer.settingsSchema) && mod.visualizer.settingsSchema.length) {
        return mod.visualizer.settingsSchema;
    }
    return [];
}

function getMonogram(mod) {
    const raw = String(mod.name || mod.id || 'M').trim();
    const first = raw.replace(/^[\s·•]+/, '').charAt(0).toUpperCase() || 'M';
    return first;
}

function getMonogramHue(mod) {
    const id = String(mod.id || '');
    if (id === 'google-material-ui') return 336;
    if (id === 'ios26-liquid-glass') return 212;
    if (id === 'aria-original-ui') return 162;
    if (id === 'folia-tempera') return 18;
    if (id === 'folia-verse') return 256;
    let hash = 0;
    for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) % 360;
    return hash;
}

function resolvePreviewImage(mod) {
    const id = String(mod.id || '');
    /* 内置模组优先走本地同源实拍图，离线与首屏 0ms 秒开 */
    if ((mod.sourceScope === 'bundled' || mod.bundled) && BUILTIN_PREVIEW_IMAGES[id]) {
        return BUILTIN_PREVIEW_IMAGES[id];
    }
    if (mod.preview) return String(mod.preview);
    if (BUILTIN_PREVIEW_IMAGES[id]) return BUILTIN_PREVIEW_IMAGES[id];
    return '';
}

/** 为 3 套官方外观模组渲染精巧的纯 CSS 微缩桌面壳示意图（无外链、极轻量化） */
function renderBuiltinMiniMock(modId) {
    if (modId === 'google-material-ui') {
        return `
            <div class="mm-mock mm-mock-m3e" aria-hidden="true">
                <div class="mm-mock-rail"><span></span><span class="is-on"></span><span></span><span></span></div>
                <div class="mm-mock-stage">
                    <div class="mm-mock-m3-art"></div>
                    <div class="mm-mock-m3-lines">
                        <i class="w75 is-em"></i><i class="w50"></i><i class="w65"></i>
                    </div>
                </div>
                <div class="mm-mock-dock">
                    <span class="mm-mock-fab"></span>
                    <svg class="mm-mock-wave" viewBox="0 0 120 14" preserveAspectRatio="none">
                        <path d="M0,7 Q8,1 16,7 T32,7 T48,7 T64,7 T74,7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>
                        <line x1="78" y1="7" x2="120" y2="7" stroke="currentColor" stroke-opacity="0.28" stroke-width="2.4" stroke-linecap="round"/>
                    </svg>
                </div>
            </div>
        `;
    }
    if (modId === 'ios26-liquid-glass') {
        return `
            <div class="mm-mock mm-mock-ios" aria-hidden="true">
                <div class="mm-mock-orb o1"></div>
                <div class="mm-mock-orb o2"></div>
                <div class="mm-mock-glass-card">
                    <div class="mm-mock-ios-art"></div>
                    <div class="mm-mock-ios-lines">
                        <i class="w80 is-em"></i><i class="w55"></i><i class="w65"></i>
                    </div>
                </div>
                <div class="mm-mock-ios-dock">
                    <span></span><span class="is-play"></span><span></span>
                </div>
            </div>
        `;
    }
    if (modId === 'aria-original-ui') {
        return `
            <div class="mm-mock mm-mock-aria" aria-hidden="true">
                <div class="mm-mock-aria-glow"></div>
                <div class="mm-mock-aria-body">
                    <div class="mm-mock-aria-disc"></div>
                    <div class="mm-mock-aria-lines">
                        <i class="w60"></i><i class="w85 is-em"></i><i class="w70"></i><i class="w45"></i>
                    </div>
                </div>
                <div class="mm-mock-aria-bar"><span class="is-fill"></span></div>
            </div>
        `;
    }
    return '';
}

function renderPreviewMarkup(mod, imgClass = '') {
    const grad = mod.previewGradient || 'linear-gradient(135deg, rgba(104,199,159,0.28), rgba(15,20,30,0.92))';
    const imgUrl = resolvePreviewImage(mod);
    if (imgUrl) {
        return `<div class="mm-preview-bg" style="background:${esc(grad)}"><img class="${esc(imgClass)}" src="${esc(imgUrl)}" alt="" loading="lazy" decoding="async" onerror="this.remove()"></div>`;
    }
    const mock = renderBuiltinMiniMock(mod.id);
    if (mock) {
        return `<div class="mm-preview-bg mm-preview-mock">${mock}</div>`;
    }
    const glyph = esc(getMonogram(mod));
    return `<div class="mm-preview-bg" style="background:${esc(grad)}"><span class="mm-preview-watermark" aria-hidden="true">${glyph}</span></div>`;
}

function findModById(id) {
    if (!id) return null;
    if (mmState.tab === 'installed') {
        return mmState.installedMods.find((m) => m.id === id)
            || mmState.catalogMods.find((m) => m.id === id)
            || null;
    }
    return mmState.catalogMods.find((m) => m.id === id)
        || mmState.installedMods.find((m) => m.id === id)
        || null;
}

function buildPrimaryActionHtml(mod, mode, compact = true) {
    const isInstalled = mode === 'installed' || Boolean(mod.installed) || mod.sourceScope === 'bundled' || Boolean(mod.bundled);
    const isEnabled = Boolean(mod.enabled);
    if (!isInstalled && mod.downloadUrl) {
        return `<button type="button" class="mm-btn is-primary" data-mm-act="install-remote" data-mm-id="${esc(mod.id)}">${esc(compact ? tx('安装') : tx('一键安装'))}</button>`;
    }
    if (mod.nativeBaseline) {
        if (isEnabled) {
            return `<button type="button" class="mm-btn is-quiet" disabled>${esc(compact ? tx('使用中') : tx('当前正在使用'))}</button>`;
        }
        return `<button type="button" class="mm-btn is-primary" data-mm-act="toggle" data-mm-id="${esc(mod.id)}" data-mm-next="1" data-mm-baseline="1">${esc(compact ? tx('切回原生') : tx('切回原生外观'))}</button>`;
    }
    if (mod.kind === 'recipe') {
        return `<button type="button" class="mm-btn is-primary" data-mm-act="apply-recipe" data-mm-id="${esc(mod.id)}">${esc(compact ? tx('应用') : tx('应用配方'))}</button>`;
    }
    return `<button type="button" class="mm-btn ${isEnabled ? 'is-soft' : 'is-primary'}" data-mm-act="toggle" data-mm-id="${esc(mod.id)}" data-mm-next="${isEnabled ? '0' : '1'}">${esc(isEnabled ? tx('停用') : (compact ? tx('启用') : tx('立即启用')))}</button>`;
}

/* ==================== 浮层挂载 ==================== */
function ensureOverlayMounted() {
    if (typeof document === 'undefined' || !document.body) return null;
    let ov = byId(OVERLAY_ID);
    if (ov) return ov;

    ov = document.createElement('div');
    ov.className = 'search-overlay';
    ov.id = OVERLAY_ID;
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-label', tx('模组市场'));

    ov.innerHTML = `
        <div class="search-modal">
            <div class="search-modal-header">
                <span class="stats-title">${esc(tx('模组市场'))}</span>
                <div class="mm-head-actions">
                    <button type="button" class="mm-btn is-ghost" id="mmSafeResetBtn">${esc(tx('安全恢复默认'))}</button>
                </div>
                <div class="source-toggle mm-tab-toggle" id="mmTabToggle">
                    <button type="button" class="source-btn active" data-mmtab="discover">${esc(tx('发现模组'))}</button>
                    <button type="button" class="source-btn" data-mmtab="installed">${esc(tx('已安装'))}</button>
                    <button type="button" class="source-btn" data-mmtab="sources">${esc(tx('导入与社区源'))}</button>
                    <button type="button" class="source-btn" data-mmtab="dev">${esc(tx('零服务器指南'))}</button>
                </div>
                <button class="search-close" id="mmCloseBtn" type="button" aria-label="${esc(tx('关闭'))}">${ICONS.close}</button>
            </div>
            <div class="mm-body" id="mmBody"></div>
        </div>
    `;
    document.body.appendChild(ov);

    ov.addEventListener('click', (e) => {
        if (e.target === ov) closeHub();
    });
    byId('mmCloseBtn')?.addEventListener('click', closeHub);
    byId('mmSafeResetBtn')?.addEventListener('click', async () => {
        const r = await safeResetAllMods();
        if (r && r.ok) {
            applyActiveBundleToRuntime(r.bundle);
            setFeedback(tx('已停用全部模组并恢复原生界面'));
            await refreshAll(false);
            if (mmState.detailModId) renderDetailModal();
        }
    });
    byId('mmTabToggle')?.addEventListener('click', (e) => {
        const btn = e.target && /** @type {HTMLElement} */ (e.target).closest
            ? /** @type {HTMLElement} */ (e.target).closest('.source-btn[data-mmtab]')
            : null;
        if (!btn) return;
        const next = btn.getAttribute('data-mmtab');
        if (!next || next === mmState.tab) return;
        mmState.tab = /** @type {any} */ (next);
        setFeedback('');
        syncTabsUI();
        renderBody();
    });

    return ov;
}

function syncTabsUI() {
    const host = byId('mmTabToggle');
    if (!host) return;
    host.querySelectorAll('.source-btn[data-mmtab]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-mmtab') === mmState.tab);
    });
}

/* ==================== 卡片与列表渲染 ==================== */
function renderModCard(mod, mode) {
    const isEnabled = Boolean(mod.enabled);
    const srcBadge = sourceBadgeInfo(mod);
    const trust = trustInfo(mod);
    const hue = getMonogramHue(mod);
    const mono = getMonogram(mod);
    const tags = Array.isArray(mod.tags) ? mod.tags.slice(0, 3) : [];
    const tierShort = String(mod.tier || 'L2');

    return `
        <article class="mm-card${isEnabled ? ' is-enabled' : ''}" data-mm-card-id="${esc(mod.id)}">
            <button type="button" class="mm-card-cover" data-mm-act="open-detail" data-mm-id="${esc(mod.id)}" aria-label="${esc(mod.name)}">
                ${renderPreviewMarkup(mod)}
                <span class="mm-tier-badge ${tierBadgeClass(tierShort)}">${esc(tierShort)}</span>
                ${isEnabled ? `<span class="mm-status-pill"><i class="mm-live-dot" aria-hidden="true"></i>${esc(tx('生效中'))}</span>` : ''}
            </button>
            <div class="mm-card-body">
                <div class="mm-card-id-row">
                    <span class="mm-monogram" style="--mm-hue:${hue};" aria-hidden="true">${esc(mono)}</span>
                    <div class="mm-card-id-text">
                        <button type="button" class="mm-card-title" data-mm-act="open-detail" data-mm-id="${esc(mod.id)}" title="${esc(mod.name)}">${esc(mod.name)}</button>
                        <div class="mm-card-meta">
                            <span class="mm-meta-author">${esc(mod.author || 'Community')}</span>
                            <span class="mm-meta-dot" aria-hidden="true">·</span>
                            <span class="mm-mono mm-meta-ver">v${esc(mod.version || '1.0.0')}</span>
                        </div>
                    </div>
                    <span class="mm-src-pill ${srcBadge.cls}">${esc(srcBadge.label)}</span>
                </div>
                <p class="mm-card-desc">${esc(mod.description || '')}</p>
                ${tags.length ? `<div class="mm-tags">${tags.map((t) => `<span class="mm-tag">${esc(t)}</span>`).join('')}</div>` : ''}
                <div class="mm-card-footer">
                    <span class="mm-trust ${trust.cls}">${trust.icon}<span>${esc(trust.label)}</span></span>
                    <div class="mm-card-actions">
                        <button type="button" class="mm-btn is-link" data-mm-act="open-detail" data-mm-id="${esc(mod.id)}">${esc(tx('详情'))}</button>
                        ${buildPrimaryActionHtml(mod, mode, true)}
                    </div>
                </div>
            </div>
        </article>
    `;
}

function getCategoryCounts(list) {
    const counts = { all: 0, appearance: 0, visualizer: 0, recipe: 0 };
    for (const m of (list || [])) {
        counts.all += 1;
        if (m.kind === 'appearance' || m.kind === 'visualizer' || m.kind === 'recipe') {
            counts[m.kind] += 1;
        }
    }
    return counts;
}

function filterAndSortMods(list) {
    const q = mmState.query.trim().toLowerCase();
    const filtered = (list || []).filter((m) => {
        if (mmState.category !== 'all' && m.kind !== mmState.category) return false;
        if (!q) return true;
        const hay = `${m.name || ''} ${m.id || ''} ${m.author || ''} ${m.description || ''} ${(m.tags || []).join(' ')} ${(m.permissions || []).join(' ')}`.toLowerCase();
        return hay.includes(q);
    });
    const out = filtered.slice();
    if (mmState.sort === 'name') {
        out.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN'));
    } else if (mmState.sort === 'version') {
        out.sort((a, b) => String(b.version || '').localeCompare(String(a.version || ''), undefined, { numeric: true }));
    } else if (mmState.sort === 'enabled') {
        out.sort((a, b) => Number(Boolean(b.enabled)) - Number(Boolean(a.enabled)));
    }
    return out;
}

function filterAwesomeItems(list) {
    const q = mmState.query.trim().toLowerCase();
    return (list || []).filter((ext) => {
        if (!ext || !ext.url || !/^https?:\/\//i.test(String(ext.url))) return false;
        if (!q) return true;
        const hay = `${ext.name || ''} ${ext.id || ''} ${ext.author || ''} ${ext.description || ''} ${(ext.tags || []).join(' ')} ${ext.license || ''}`.toLowerCase();
        return hay.includes(q);
    });
}

function renderAwesomeCard(ext) {
    const hue = getMonogramHue(ext);
    const mono = esc(getMonogram(ext));
    const tags = Array.isArray(ext.tags) ? ext.tags.slice(0, 3) : [];
    const safeUrl = /^https?:\/\//i.test(String(ext.url || '')) ? String(ext.url) : '';
    const tierLbl = String(ext.kind || 'tool').toUpperCase();
    return `
        <article class="mm-card" data-mm-awesome-id="${esc(ext.id)}">
            <div class="mm-card-cover" style="background:linear-gradient(135deg, hsla(${hue}, 46%, 24%, 0.92), rgba(15,20,30,0.96));">
                <div class="mm-preview-bg"><span class="mm-preview-watermark" aria-hidden="true">${mono}</span></div>
                <span class="mm-tier-badge">${esc(tierLbl)}</span>
            </div>
            <div class="mm-card-body">
                <div class="mm-card-id-row">
                    <span class="mm-monogram" style="--mm-hue:${hue};" aria-hidden="true">${mono}</span>
                    <div class="mm-card-id-text">
                        <div class="mm-card-title" title="${esc(ext.name)}">${esc(ext.name)}</div>
                        <div class="mm-card-meta">
                            <span class="mm-meta-author">${esc(ext.author || 'Community')}</span>
                            ${ext.license ? `<span class="mm-meta-dot" aria-hidden="true">·</span><span class="mm-mono mm-meta-ver">${esc(ext.license)}</span>` : ''}
                        </div>
                    </div>
                    <span class="mm-src-pill">${esc(tx('外部链接'))}</span>
                </div>
                <p class="mm-card-desc">${esc(ext.description || '')}</p>
                ${tags.length ? `<div class="mm-tags">${tags.map((t) => `<span class="mm-tag">${esc(t)}</span>`).join('')}</div>` : ''}
                <div class="mm-card-footer">
                    <span class="mm-trust">${ICONS.external}<span>${esc(tx('未经签名'))}</span></span>
                    <div class="mm-card-actions">
                        ${safeUrl ? `<button type="button" class="mm-btn is-primary" data-mm-act="open-ext" data-mm-url="${esc(safeUrl)}">${esc(tx('前往仓库'))} ${ICONS.external}</button>` : ''}
                    </div>
                </div>
            </div>
        </article>
    `;
}

function renderGridSectionHtml(raw, isInst) {
    if (!isInst && mmState.category === 'awesome') {
        const extList = filterAwesomeItems(mmState.awesomeItems);
        if (!extList.length) {
            return `
                <div class="mm-empty-card">
                    <div class="mm-card-title">${esc(tx('没有匹配的外部链接'))}</div>
                    <div class="mm-card-desc">${esc(tx('试试更换关键词或刷新市场目录。'))}</div>
                </div>
            `;
        }
        return `<div class="mm-grid">${extList.map((ext) => renderAwesomeCard(ext)).join('')}</div>`;
    }
    const list = filterAndSortMods(raw);
    const extList = (!isInst && mmState.category === 'all') ? filterAwesomeItems(mmState.awesomeItems) : [];
    const isInitialLoading = (mmState.loading || !mmState.hasRendered) && !raw.length;
    if (isInitialLoading && Aria.__skeleton) {
        return Aria.__skeleton('mod-cards', 6);
    }
    if (!list.length && !extList.length) {
        return `
            <div class="mm-empty-card">
                <div class="mm-card-title">${esc(tx('没有匹配的模组'))}</div>
                <div class="mm-card-desc">${esc(tx('试试更换关键词，或在「导入与社区源」添加 GitHub 模组源或拖入本地包。'))}</div>
            </div>
        `;
    }
    const modGrid = list.length ? `<div class="mm-grid">${list.map((m) => renderModCard(m, isInst ? 'installed' : 'discover')).join('')}</div>` : '';
    const extGrid = extList.length ? `<div class="mm-grid" style="margin-top:14px;">${extList.map((ext) => renderAwesomeCard(ext)).join('')}</div>` : '';
    return modGrid + extGrid;
}

function renderDiscoverOrInstalled() {
    const isInst = mmState.tab === 'installed';
    const raw = isInst ? mmState.installedMods : mmState.catalogMods;
    const extTotal = isInst ? 0 : mmState.awesomeItems.length;
    const counts = getCategoryCounts(raw);
    const filteredCount = (!isInst && mmState.category === 'awesome')
        ? filterAwesomeItems(mmState.awesomeItems).length
        : filterAndSortMods(raw).length + (!isInst && mmState.category === 'all' ? filterAwesomeItems(mmState.awesomeItems).length : 0);
    const activeAppName = mmState.activeAppearanceMod ? mmState.activeAppearanceMod.name : tx('原生默认');

    const cats = [
        ['all', tx('全部'), counts.all + extTotal],
        ['appearance', tx('外观与窗口'), counts.appearance],
        ['visualizer', tx('歌词样式'), counts.visualizer],
        ['recipe', tx('视觉配方'), counts.recipe],
        ...(!isInst ? [['awesome', tx('外部链接'), extTotal]] : []),
    ];

    const hero = `
        <section class="mm-hero">
            <div class="mm-hero-main">
                <div class="mm-hero-kicker">${esc(isInst ? tx('ARIA · 已安装扩展') : tx('ARIA · 零服务器扩展'))}</div>
                <p class="mm-hero-sub">${esc(isInst
                    ? tx('已启用的外观/窗口模组即时热切换；社区歌词视觉器运行在隔离沙箱中。')
                    : tx('精选外观、窗口与隔离沙箱歌词模组，均经静态安全审查，无需中央服务器。'))}</p>
                <div class="mm-hero-stats">
                    <span class="mm-stat"><b>${counts.appearance}</b>${esc(tx('外观'))}</span>
                    <span class="mm-stat"><b>${counts.visualizer}</b>${esc(tx('歌词视觉'))}</span>
                    <span class="mm-stat"><b>${raw.filter((m) => m.enabled).length}</b>${esc(tx('生效中'))}</span>
                    <span class="mm-stat is-accent">${esc(tx('当前外观'))}：<b>${esc(activeAppName)}</b></span>
                </div>
            </div>
            <div class="mm-hero-actions">
                <button type="button" class="mm-btn is-soft" id="mmGoSourcesBtn">${ICONS.upload}<span>${esc(tx('导入模组'))}</span></button>
                <button type="button" class="mm-btn is-ghost" id="mmRefreshBtn">${ICONS.refresh}<span>${esc(isInst ? tx('刷新列表') : tx('刷新市场'))}</span></button>
            </div>
        </section>
    `;

    const searchBar = `
        <div class="mm-search-bar">
            <span class="mm-search-icon" aria-hidden="true">${ICONS.search}</span>
            <input type="text" class="mm-search-input" id="mmSearchInput" value="${esc(mmState.query)}" placeholder="${esc(tx('搜索模组名称、作者、标签或权限…'))}" />
            ${mmState.query ? `<button type="button" class="mm-search-clear" id="mmSearchClearBtn" aria-label="${esc(tx('清除搜索'))}">${ICONS.close}</button>` : ''}
        </div>
    `;

    const toolbar = `
        <div class="mm-toolbar">
            <div class="mm-chips" role="tablist">
                ${cats.map(([k, lbl, cnt]) => `
                    <button type="button" class="mm-chip${mmState.category === k ? ' active' : ''}" data-mmcat="${esc(k)}" role="tab" aria-selected="${mmState.category === k ? 'true' : 'false'}">
                        <span>${esc(lbl)}</span>
                        <sup class="mm-chip-count">${cnt}</sup>
                    </button>
                `).join('')}
            </div>
            <div class="mm-toolbar-right">
                <span class="mm-result-count" id="mmResultCount">${esc(filteredCount === raw.length ? `${tx('共')} ${raw.length} ${tx('项')}` : `${filteredCount} / ${raw.length} ${tx('项')}`)}</span>
                <div class="mm-sort-wrap">
                    <span class="mm-sort-lbl">${esc(tx('排序'))}</span>
                    <div class="setting-dropdown mm-sort-dd" id="mmSortDropdown"></div>
                </div>
            </div>
        </div>
    `;

    return hero + searchBar + toolbar + `<div id="mmGridWrap">${renderGridSectionHtml(raw, isInst)}</div>`;
}

function renderSourcesTab() {
    const regsHtml = (mmState.registries || []).map((r) => `
        <div class="mm-reg-row">
            <div class="mm-reg-info">
                <div class="mm-reg-name">${esc(r.name || r.id)}</div>
                <div class="mm-card-meta">${esc(r.url || '')}${r.err ? ` · ${esc(r.err)}` : ''}</div>
            </div>
            <div class="mm-card-actions">
                <button type="button" class="mm-btn is-soft" data-mm-reg-toggle="${esc(r.id)}" data-mm-reg-next="${r.enabled ? '0' : '1'}">${esc(r.enabled ? tx('停用源') : tx('启用源'))}</button>
                ${!r.builtin ? `<button type="button" class="mm-btn is-danger" data-mm-reg-del="${esc(r.id)}">${esc(tx('移除'))}</button>` : ''}
            </div>
        </div>
    `).join('');

    return `
        <div class="mm-panel-card">
            <div class="mm-panel-title">${esc(tx('本地拖入 / 选择模组包安装'))}</div>
            <div class="mm-card-desc is-full">${esc(tx('支持 .aria-mod.zip / .zip（含 manifest.json 的外观/窗口/沙箱歌词模组）以及 .aria-theme.json（L1 视觉配方）。'))}</div>
            <div class="mm-dropzone" id="mmDropZone" role="button" tabindex="0">
                <div class="mm-panel-title" style="font-size:13.5px;">${esc(tx('点击选择或将模组文件拖拽到此处安装'))}</div>
                <div class="mm-card-meta" style="justify-content:center;margin-top:6px;">.aria-mod.zip · .zip · .aria-theme.json</div>
            </div>
            <input type="file" id="mmFileInput" accept=".zip,.json" style="display:none;" />
        </div>
        <div class="mm-panel-card">
            <div class="mm-panel-title">${esc(tx('从 GitHub 仓库或 Release 链接直接安装'))}</div>
            <div class="mm-card-desc is-full">${esc(tx('无需中央服务器：粘贴任意公开 GitHub 仓库主页（自动拉取 main/master 打包）或 .aria-mod.zip 直链即可校验并安装。'))}</div>
            <div class="mm-input-row">
                <input type="text" class="mm-input" id="mmRemoteUrlInput" placeholder="https://github.com/user/my-aria-mod 或 https://.../mod.aria-mod.zip" />
                <input type="text" class="mm-input" id="mmRemoteShaInput" style="max-width:220px;" placeholder="${esc(tx('可选 SHA-256 校验值'))}" />
                <button type="button" class="mm-btn is-primary" id="mmInstallRemoteBtn">${esc(tx('下载并安装'))}</button>
            </div>
        </div>
        <div class="mm-panel-card">
            <div class="mm-panel-title">${esc(tx('零服务器社区注册表订阅源'))}</div>
            <div class="mm-card-desc is-full">${esc(tx('添加由 GitHub Pages / jsDelivr / Cloudflare Worker 托管的静态 catalog.json（兼容 registry.json），客户端自动合并进「发现模组」。'))}</div>
            ${regsHtml}
            <div class="mm-input-row">
                <input type="text" class="mm-input" id="mmRegNameInput" style="max-width:190px;" placeholder="${esc(tx('订阅源名称'))}" />
                <input type="text" class="mm-input" id="mmRegUrlInput" placeholder="https://zsjsll114.github.io/aria-compound/catalog.json" />
                <button type="button" class="mm-btn is-primary" id="mmAddRegBtn">${esc(tx('添加订阅源'))}</button>
            </div>
        </div>
    `;
}

function renderDevGuideTab() {
    const sampleManifest = `{
  "ariaMod": 1,
  "id": "my-awesome-mod",
  "name": "我的自定义外观与歌词",
  "version": "1.0.0",
  "author": "YourName",
  "kind": "bundle",
  "tokens": { "--aria-accent": "#f59e0b" },
  "window": { "titlebarHeight": 42, "windowRadius": 14, "titlebarStyle": "macos-dots", "controlsPosition": "left" },
  "styles": ["theme.css"],
  "visualizer": {
    "modeId": "mod_my_vis",
    "title": "我的歌词舞台",
    "entry": "visualizer.html",
    "settingsSchema": [
      { "key": "glow", "label": "辉光", "type": "range", "min": 0, "max": 30, "default": 12 }
    ]
  }
}`;
    return `
        <div class="mm-panel-card">
            <div class="mm-panel-title">${esc(tx('无需服务器：用 GitHub Pages 免费运行社区模组市场'))}</div>
            <div class="mm-card-desc is-full">${esc(tx('已随仓库附带完整建站模板（docs/mod-registry-template/）：在 GitHub 建一个公开仓库、推送模板并开启 GitHub Pages，社区作者提 PR 提交模组清单，GitHub Actions 自动做安全校验并生成 catalog.json，零服务器费用。'))}</div>
        </div>
        <div class="mm-panel-card">
            <div class="mm-panel-title">${esc(tx('模组包 manifest.json 规范（支持外观 / 窗口 / 歌词三合一）'))}</div>
            <div class="mm-code">${esc(sampleManifest)}</div>
            <div class="mm-card-desc is-full">${esc(tx('安全说明：L2 样式表会经过静态审查（禁止 @import 与外链 url）；L3-A 歌词入口运行在无同源权限、无外联能力的隔离 iframe 沙箱中，通过 window.addEventListener("message") 接收 aria:init / aria:lyrics / aria:frame / aria:settings 消息。'))}</div>
        </div>
    `;
}

/* ==================== Folium 风格模组详情弹窗 ==================== */
function ensureDetailOverlayMounted() {
    if (typeof document === 'undefined' || !document.body) return null;
    let ov = byId(DETAIL_OVERLAY_ID);
    if (ov) return ov;

    ov = document.createElement('div');
    ov.id = DETAIL_OVERLAY_ID;
    ov.className = 'mm-detail-overlay';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-label', tx('模组详情'));
    document.body.appendChild(ov);

    ov.addEventListener('click', (e) => {
        if (e.target === ov) closeDetailModal();
    });
    return ov;
}

function openDetailModal(modId, focusSettings = false) {
    if (!modId) return;
    mmState.detailModId = modId;
    mmState.detailFocusSettings = Boolean(focusSettings);
    renderDetailModal();
}

function closeDetailModal() {
    mmState.detailModId = '';
    mmState.detailFocusSettings = false;
    const ov = byId(DETAIL_OVERLAY_ID);
    if (ov) ov.classList.remove('visible');
}

function renderDetailSchemaControls(mod) {
    const schema = getModSettingsSchema(mod);
    if (!schema.length) return '';
    const vals = mod.settings || {};
    const rows = schema.map((f) => {
        const cur = vals[f.key] !== undefined ? vals[f.key] : f.default;
        if (f.type === 'toggle') {
            return `
                <div class="mm-schema-row">
                    <span class="mm-schema-label">${esc(f.label)}</span>
                    <button type="button" class="setting-toggle${cur ? ' on' : ''}" data-mm-cfg-mod="${esc(mod.id)}" data-mm-cfg-key="${esc(f.key)}" data-mm-cfg-type="toggle"></button>
                </div>
            `;
        }
        if (f.type === 'select') {
            return `
                <div class="mm-schema-row is-select">
                    <span class="mm-schema-label">${esc(f.label)}</span>
                    <div class="setting-dropdown mm-schema-dd" data-mm-cfg-mod="${esc(mod.id)}" data-mm-cfg-key="${esc(f.key)}" data-mm-cfg-type="select"></div>
                </div>
            `;
        }
        return `
            <div class="mm-schema-row">
                <span class="mm-schema-label">${esc(f.label)}</span>
                <div class="mm-range-wrap">
                    <span class="mm-range-val">${esc(String(cur))}${esc(f.unit || '')}</span>
                    <input type="range" min="${esc(String(f.min ?? 0))}" max="${esc(String(f.max ?? 100))}" step="${esc(String(f.step ?? 1))}" value="${esc(String(cur ?? 0))}" data-mm-cfg-mod="${esc(mod.id)}" data-mm-cfg-key="${esc(f.key)}" data-mm-cfg-type="range" />
                </div>
            </div>
        `;
    }).join('');
    return `
        <section class="mm-detail-section" id="mmDetailSettingsSection">
            <h3 class="mm-detail-h">${esc(tx('调节参数'))}</h3>
            <div class="mm-schema-box">${rows}</div>
        </section>
    `;
}

function renderDetailModal() {
    const mod = findModById(mmState.detailModId);
    if (!mod) {
        closeDetailModal();
        return;
    }
    const ov = ensureDetailOverlayMounted();
    if (!ov) return;

    const isInstalled = mmState.tab === 'installed' || Boolean(mod.installed) || mod.sourceScope === 'bundled' || Boolean(mod.bundled);
    const isEnabled = Boolean(mod.enabled);
    const hasVis = Boolean(mod.visualizer && mod.visualizer.modeId);
    const srcBadge = sourceBadgeInfo(mod);
    const trust = trustInfo(mod);
    const hue = getMonogramHue(mod);
    const mono = getMonogram(mod);
    const tags = Array.isArray(mod.tags) ? mod.tags : [];
    const perms = Array.isArray(mod.permissions) ? mod.permissions : [];
    const scopeLabel = mod.sourceScope === 'bundled' || mod.bundled
        ? tx('内置精选')
        : (mod.sourceScope === 'installed' || mod.installed ? tx('本地安装') : tx('社区目录'));
    const hpUrl = String(mod.homepage || '').trim();
    const safeHp = /^https?:\/\//i.test(hpUrl) ? hpUrl : '';

    const footerRight = [];
    if (isEnabled && hasVis) {
        footerRight.push(`<button type="button" class="mm-btn is-soft" data-mm-act="use-vis" data-mm-mode="${esc(mod.visualizer.modeId)}">${esc(tx('切到此歌词样式'))}</button>`);
    }
    if (isInstalled) {
        footerRight.push(`<a class="mm-btn is-ghost" href="/api/mods/export/${encodeURIComponent(mod.id)}" download style="text-decoration:none;">${esc(tx('导出'))}</a>`);
    }
    if (mod.removable) {
        footerRight.push(`<button type="button" class="mm-btn is-danger" data-mm-act="uninstall" data-mm-id="${esc(mod.id)}">${esc(tx('卸载'))}</button>`);
    }
    footerRight.push(buildPrimaryActionHtml(mod, isInstalled ? 'installed' : 'discover', false));

    ov.innerHTML = `
        <div class="mm-detail-dialog" role="document">
            <div class="mm-detail-hero">
                ${renderPreviewMarkup(mod)}
                <button type="button" class="mm-detail-close" id="mmDetailCloseBtn" aria-label="${esc(tx('关闭'))}">${ICONS.close}</button>
                <span class="mm-tier-badge ${tierBadgeClass(mod.tier)}">${esc(mod.tier || 'L2')} · ${esc(kindLabel(mod.kind))}</span>
                ${isEnabled ? `<span class="mm-status-pill"><i class="mm-live-dot" aria-hidden="true"></i>${esc(tx('生效中'))}</span>` : ''}
            </div>
            <div class="mm-detail-scroll">
                <div class="mm-detail-identity">
                    <span class="mm-monogram is-lg" style="--mm-hue:${hue};" aria-hidden="true">${esc(mono)}</span>
                    <div class="mm-detail-id-text">
                        <h2 class="mm-detail-title">${esc(mod.name)}</h2>
                        <div class="mm-card-meta">
                            <code class="mm-code-inline">${esc(mod.id)}</code>
                            <span class="mm-meta-dot" aria-hidden="true">·</span>
                            <span class="mm-mono">v${esc(mod.version || '1.0.0')}</span>
                            <span class="mm-meta-dot" aria-hidden="true">·</span>
                            <span>${esc(mod.author || 'Community')}</span>
                        </div>
                    </div>
                    <span class="mm-src-pill ${srcBadge.cls}">${esc(srcBadge.label)}</span>
                </div>

                ${safeHp ? `
                    <div class="mm-detail-links">
                        <a class="mm-detail-link-tile" href="${esc(safeHp)}" target="_blank" rel="noopener noreferrer">
                            <span class="mm-detail-link-k">${esc(tx('项目主页'))}</span>
                            <span class="mm-detail-link-v">${esc(safeHp.replace(/^https?:\/\//i, '').slice(0, 48))} ${ICONS.external}</span>
                        </a>
                    </div>
                ` : ''}

                <p class="mm-detail-desc">${esc(mod.description || '')}</p>

                ${renderDetailSchemaControls(mod)}

                <section class="mm-detail-section">
                    <h3 class="mm-detail-h">${esc(tx('概况'))}</h3>
                    <div class="mm-spec-panel">
                        <div class="mm-spec-row"><span>${esc(tx('分类'))}</span><strong>${esc(kindLabel(mod.kind))}</strong></div>
                        <div class="mm-spec-row"><span>${esc(tx('安全层级'))}</span><strong class="mm-mono">${esc(mod.tier || 'L2')}</strong></div>
                        <div class="mm-spec-row"><span>${esc(tx('来源'))}</span><strong>${esc(scopeLabel)}</strong></div>
                        <div class="mm-spec-row"><span>${esc(tx('版本'))}</span><strong class="mm-mono">v${esc(mod.version || '1.0.0')}</strong></div>
                        ${tags.length ? `<div class="mm-spec-row is-wrap"><span>${esc(tx('标签'))}</span><div class="mm-tags">${tags.map((t) => `<span class="mm-tag">${esc(t)}</span>`).join('')}</div></div>` : ''}
                    </div>
                </section>

                <section class="mm-detail-section">
                    <h3 class="mm-detail-h">${esc(tx('权限与安全审查'))}</h3>
                    <div class="mm-spec-panel">
                        ${perms.length
                            ? perms.map((p) => `<div class="mm-perm-item">${ICONS.shield}<span>${esc(p)}</span></div>`).join('')
                            : `<div class="mm-perm-item">${ICONS.shield}<span>${esc(tx('无额外权限声明'))}</span></div>`}
                    </div>
                </section>
            </div>
            <div class="mm-detail-footer">
                <span class="mm-trust ${trust.cls}">${trust.icon}<span>${esc(trust.label)}</span></span>
                <div class="mm-card-actions">${footerRight.join('')}</div>
            </div>
        </div>
    `;

    ov.classList.add('visible');
    byId('mmDetailCloseBtn')?.addEventListener('click', closeDetailModal);
    bindActionButtons(ov);
    bindSchemaControls(ov);

    if (mmState.detailFocusSettings) {
        mmState.detailFocusSettings = false;
        const sec = byId('mmDetailSettingsSection');
        if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
}

/* ==================== 事件绑定 ==================== */
function bindActionButtons(root) {
    root.querySelectorAll('[data-mm-act="open-detail"]').forEach((el) => {
        el.addEventListener('click', () => {
            const id = el.getAttribute('data-mm-id') || '';
            if (id) openDetailModal(id, false);
        });
    });

    root.querySelectorAll('[data-mm-act="toggle"]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-mm-id') || '';
            const next = btn.getAttribute('data-mm-next') === '1';
            const isBaseline = btn.getAttribute('data-mm-baseline') === '1';
            if (!id) return;
            const r = await toggleModEnabled(id, next);
            if (r && r.ok) {
                applyActiveBundleToRuntime(r.bundle);
                setFeedback(isBaseline ? tx('已切换回 Aria 原生默认外观') : (next ? tx('模组已启用并即时生效') : tx('模组已停用')));
                await refreshAll(false);
                if (mmState.detailModId === id) renderDetailModal();
            } else {
                setFeedback((r && r.err) || tx('操作失败'), true);
                renderBody();
            }
        });
    });

    root.querySelectorAll('[data-mm-act="apply-recipe"]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-mm-id') || '';
            if (!id) return;
            const r = await toggleModEnabled(id, true);
            if (r && r.ok && r.bundle && Array.isArray(r.bundle.recipes)) {
                const hit = r.bundle.recipes.find((x) => x.id === id);
                if (hit && hit.rawThemeMod && typeof Aria.__applyThemeModObject === 'function') {
                    const ar = Aria.__applyThemeModObject(hit.rawThemeMod);
                    setFeedback(ar && ar.ok ? tx('L1 视觉配方已应用') : tx('配方校验未通过'), !(ar && ar.ok));
                }
                await refreshAll(false);
                if (mmState.detailModId === id) renderDetailModal();
            }
        });
    });

    root.querySelectorAll('[data-mm-act="use-vis"]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const modeId = btn.getAttribute('data-mm-mode') || '';
            if (!modeId) return;
            closeDetailModal();
            if (typeof Aria.switchViewMode === 'function') {
                Aria.switchViewMode(modeId);
            }
            if (Aria.workspaceHub && typeof Aria.workspaceHub.toStage === 'function') {
                Aria.workspaceHub.toStage();
            } else {
                closeHub();
            }
        });
    });

    root.querySelectorAll('[data-mm-act="uninstall"]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-mm-id') || '';
            if (!id) return;
            const r = await uninstallModById(id);
            if (r && r.ok) {
                applyActiveBundleToRuntime(r.bundle);
                if (mmState.detailModId === id) closeDetailModal();
                setFeedback(tx('模组已卸载'));
                await refreshAll(false);
            } else {
                setFeedback((r && r.err) || tx('卸载失败'), true);
                renderBody();
            }
        });
    });

    root.querySelectorAll('[data-mm-act="open-ext"]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const url = btn.getAttribute('data-mm-url') || '';
            if (!/^https?:\/\//i.test(url)) return;
            if (typeof Aria.openExternalUrl === 'function') Aria.openExternalUrl(url);
            else window.open(url, '_blank', 'noopener,noreferrer');
        });
    });

    root.querySelectorAll('[data-mm-act="install-remote"]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-mm-id') || '';
            const hit = mmState.catalogMods.find((m) => m.id === id);
            if (!hit || !hit.downloadUrl) return;
            setFeedback(tx('正在下载并安全校验模组包…'));
            renderBody();
            const r = await installRemoteModUrl({
                url: hit.downloadUrl,
                mirrors: hit.mirrors || [],
                sha256: hit.sha256 || '',
            });
            if (r && r.ok) {
                setFeedback(tx('模组安装成功，可在列表中启用'));
                await refreshAll(true);
                if (mmState.detailModId === id) renderDetailModal();
            } else {
                setFeedback((r && r.err) || tx('模组安装失败'), true);
                renderBody();
            }
        });
    });
}

function bindSchemaControls(root) {
    root.querySelectorAll('[data-mm-cfg-mod]').forEach((ctrl) => {
        const modId = ctrl.getAttribute('data-mm-cfg-mod') || '';
        const key = ctrl.getAttribute('data-mm-cfg-key') || '';
        const type = ctrl.getAttribute('data-mm-cfg-type') || '';
        if (!modId || !key) return;
        const pushVal = async (val) => {
            const r = await saveModSettings(modId, { [key]: val });
            if (r && r.ok && r.bundle) {
                applyActiveBundleToRuntime(r.bundle);
                for (const list of [mmState.installedMods, mmState.catalogMods]) {
                    const m = list.find((x) => x.id === modId);
                    if (m) {
                        m.settings = Object.assign({}, m.settings || {}, { [key]: val });
                    }
                }
            }
        };
        if (type === 'toggle') {
            ctrl.addEventListener('click', async () => {
                const next = !ctrl.classList.contains('on');
                ctrl.classList.toggle('on', next);
                await pushVal(next);
            });
        } else if (type === 'select') {
            const modObj = findModById(modId);
            const schema = modObj ? getModSettingsSchema(modObj) : [];
            const field = schema.find((s) => s.key === key);
            const opts = (field && Array.isArray(field.options))
                ? field.options.map((o) => ({ value: String(o.value), label: String(o.label) }))
                : [];
            const vals = (modObj && modObj.settings) || {};
            const cur = vals[key] !== undefined ? vals[key] : (field ? field.default : '');
            mountDropdown(/** @type {HTMLElement} */ (ctrl), opts, cur, {
                onSelect: async (opt) => {
                    await pushVal(opt.value);
                },
            });
        } else {
            const row = ctrl.closest('.mm-schema-row');
            const valEl = row ? row.querySelector('.mm-range-val') : null;
            const modObj = findModById(modId);
            const field = modObj ? getModSettingsSchema(modObj).find((s) => s.key === key) : null;
            const unit = (field && field.unit) || '';
            ctrl.addEventListener('input', () => {
                if (valEl) valEl.textContent = `${/** @type {HTMLInputElement} */ (ctrl).value}${unit}`;
            });
            ctrl.addEventListener('change', async () => {
                const raw = /** @type {HTMLInputElement} */ (ctrl).value;
                const val = type === 'range' ? Number(raw) : raw;
                await pushVal(val);
            });
        }
    });
}

function updateGridOnly() {
    const isInst = mmState.tab === 'installed';
    const raw = isInst ? mmState.installedMods : mmState.catalogMods;
    const totalAll = raw.length + (isInst ? 0 : mmState.awesomeItems.length);
    const filteredCount = (!isInst && mmState.category === 'awesome')
        ? filterAwesomeItems(mmState.awesomeItems).length
        : filterAndSortMods(raw).length + (!isInst && mmState.category === 'all' ? filterAwesomeItems(mmState.awesomeItems).length : 0);
    const countEl = byId('mmResultCount');
    if (countEl) {
        countEl.textContent = filteredCount === totalAll
            ? `${tx('共')} ${totalAll} ${tx('项')}`
            : `${filteredCount} / ${totalAll} ${tx('项')}`;
    }
    const wrap = byId('mmGridWrap');
    if (!wrap) return;
    wrap.innerHTML = renderGridSectionHtml(raw, isInst);
    bindActionButtons(wrap);
}

function renderBody() {
    const body = byId('mmBody');
    if (!body) return;
    const fbHtml = mmState.feedback
        ? `<div class="mm-feedback${mmState.feedbackErr ? ' is-err' : ''}">${esc(mmState.feedback)}</div>`
        : '';

    let content;
    if (mmState.tab === 'discover' || mmState.tab === 'installed') {
        content = renderDiscoverOrInstalled();
    } else if (mmState.tab === 'sources') {
        content = renderSourcesTab();
    } else {
        content = renderDevGuideTab();
    }

    body.innerHTML = fbHtml + content;
    bindBodyEvents(body);
}

function bindBodyEvents(body) {
    byId('mmRefreshBtn')?.addEventListener('click', () => refreshAll(true));
    byId('mmGoSourcesBtn')?.addEventListener('click', () => {
        mmState.tab = 'sources';
        setFeedback('');
        syncTabsUI();
        renderBody();
    });

    body.querySelectorAll('.mm-chip[data-mmcat]').forEach((btn) => {
        btn.addEventListener('click', () => {
            mmState.category = /** @type {any} */ (btn.getAttribute('data-mmcat') || 'all');
            renderBody();
        });
    });

    const sortHost = byId('mmSortDropdown');
    if (sortHost) {
        mountDropdown(sortHost, [
            { value: 'featured', label: tx('推荐') },
            { value: 'enabled', label: tx('已启用优先') },
            { value: 'name', label: tx('名称') },
            { value: 'version', label: tx('版本') },
        ], mmState.sort, {
            onSelect: (opt) => {
                mmState.sort = /** @type {any} */ (opt.value || 'featured');
                updateGridOnly();
            },
        });
    }

    const searchEl = /** @type {HTMLInputElement|null} */ (byId('mmSearchInput'));
    if (searchEl) {
        searchEl.addEventListener('input', () => {
            mmState.query = searchEl.value;
            const clearBtn = byId('mmSearchClearBtn');
            if (mmState.query && !clearBtn) {
                const bar = searchEl.parentElement;
                if (bar) {
                    const b = document.createElement('button');
                    b.type = 'button';
                    b.className = 'mm-search-clear';
                    b.id = 'mmSearchClearBtn';
                    b.setAttribute('aria-label', tx('清除搜索'));
                    b.innerHTML = ICONS.close;
                    b.addEventListener('click', () => {
                        mmState.query = '';
                        renderBody();
                        byId('mmSearchInput')?.focus();
                    });
                    bar.appendChild(b);
                }
            } else if (!mmState.query && clearBtn) {
                clearBtn.remove();
            }
            updateGridOnly();
        });
    }
    byId('mmSearchClearBtn')?.addEventListener('click', () => {
        mmState.query = '';
        renderBody();
        byId('mmSearchInput')?.focus();
    });

    bindActionButtons(body);

    /* 本地拖入 / 选择导入 */
    const dz = byId('mmDropZone');
    const fi = /** @type {HTMLInputElement|null} */ (byId('mmFileInput'));
    const handleFile = async (file) => {
        if (!file) return;
        setFeedback(tx('正在校验并安装本地模组包…'));
        renderBody();
        try {
            const buf = await file.arrayBuffer();
            const r = await installLocalModBytes(file.name, buf);
            if (r && r.ok) {
                setFeedback(tx('本地模组安装成功'));
                mmState.tab = 'installed';
                syncTabsUI();
                await refreshAll(true);
            } else {
                setFeedback((r && r.err) || tx('本地模组校验失败'), true);
                renderBody();
            }
        } catch (e) {
            logCatch(TAG, e);
            setFeedback(tx('读取本地模组文件失败'), true);
            renderBody();
        }
    };
    if (dz && fi) {
        dz.addEventListener('click', () => fi.click());
        dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('is-dragover'); });
        dz.addEventListener('dragleave', () => dz.classList.remove('is-dragover'));
        dz.addEventListener('drop', (e) => {
            e.preventDefault();
            dz.classList.remove('is-dragover');
            const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
            if (f) handleFile(f);
        });
        fi.addEventListener('change', () => {
            const f = fi.files && fi.files[0];
            if (f) handleFile(f);
        });
    }

    byId('mmInstallRemoteBtn')?.addEventListener('click', async () => {
        const urlEl = /** @type {HTMLInputElement|null} */ (byId('mmRemoteUrlInput'));
        const shaEl = /** @type {HTMLInputElement|null} */ (byId('mmRemoteShaInput'));
        const url = String((urlEl && urlEl.value) || '').trim();
        const sha256 = String((shaEl && shaEl.value) || '').trim();
        if (!url) { setFeedback(tx('请输入 GitHub 仓库或模组包链接'), true); renderBody(); return; }
        setFeedback(tx('正在下载并安全校验模组包…'));
        renderBody();
        const r = await installRemoteModUrl({ url, sha256 });
        if (r && r.ok) {
            setFeedback(tx('远程模组安装成功'));
            mmState.tab = 'installed';
            syncTabsUI();
            await refreshAll(true);
        } else {
            setFeedback((r && r.err) || tx('远程安装失败'), true);
            renderBody();
        }
    });

    byId('mmAddRegBtn')?.addEventListener('click', async () => {
        const nameEl = /** @type {HTMLInputElement|null} */ (byId('mmRegNameInput'));
        const urlEl = /** @type {HTMLInputElement|null} */ (byId('mmRegUrlInput'));
        const name = String((nameEl && nameEl.value) || '').trim();
        const url = String((urlEl && urlEl.value) || '').trim();
        const r = await updateModRegistry('add', { name, url });
        if (r && r.ok) {
            setFeedback(tx('已添加社区订阅源'));
            await refreshAll(true);
        } else {
            setFeedback((r && r.err) || tx('订阅源地址无效'), true);
            renderBody();
        }
    });

    body.querySelectorAll('[data-mm-reg-toggle]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-mm-reg-toggle') || '';
            const enabled = btn.getAttribute('data-mm-reg-next') === '1';
            await updateModRegistry('toggle', { id, enabled });
            await refreshAll(true);
        });
    });

    body.querySelectorAll('[data-mm-reg-del]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-mm-reg-del') || '';
            await updateModRegistry('remove', { id });
            await refreshAll(true);
        });
    });
}

let _mmRefreshInFlight = null;

async function refreshAll(forceCatalog = false, opts = {}) {
    const silent = Boolean(opts && opts.silent);
    if (_mmRefreshInFlight && !forceCatalog) {
        await _mmRefreshInFlight;
        if (!silent && isOpen() && !mmState.hasRendered) {
            renderBody();
            mmState.hasRendered = true;
        }
        return;
    }
    mmState.loading = true;
    const job = (async () => {
        try {
            const [listRes, catRes, regRes] = await Promise.all([
                fetchModList(),
                fetchModCatalog(forceCatalog),
                fetchModRegistries(),
            ]);
            if (listRes.ok) mmState.installedMods = listRes.mods;
            if (catRes.ok) {
                mmState.catalogMods = catRes.mods;
                mmState.awesomeItems = Array.isArray(catRes.awesome) ? catRes.awesome : [];
                mmState.registries = catRes.registries;
            } else if (regRes.ok) {
                mmState.registries = regRes.registries;
            }
            mmState.lastFetchedAt = Date.now();
        } catch (e) {
            logCatch(TAG, e);
        } finally {
            mmState.loading = false;
            if (!silent || isOpen()) {
                renderBody();
                mmState.hasRendered = true;
            }
        }
    })();
    _mmRefreshInFlight = job;
    try {
        await job;
    } finally {
        if (_mmRefreshInFlight === job) _mmRefreshInFlight = null;
    }
}

function openHub() {
    const ov = ensureOverlayMounted();
    if (!ov) return;
    ov.classList.add('visible');
    syncTabsUI();
    const hasData = mmState.catalogMods.length > 0 || mmState.installedMods.length > 0;
    const isFresh = hasData && (Date.now() - mmState.lastFetchedAt) < MODS_FRESH_MS;
    if (hasData && !mmState.hasRendered) {
        renderBody();
        mmState.hasRendered = true;
    } else if (!hasData && !mmState.hasRendered) {
        renderBody();
    }
    if (!isFresh) {
        refreshAll(false, { silent: hasData });
    }
}

function closeHub() {
    closeDetailModal();
    const ov = byId(OVERLAY_ID);
    if (ov) ov.classList.remove('visible');
}

function isOpen() {
    const ov = byId(OVERLAY_ID);
    return Boolean(ov && ov.classList.contains('visible'));
}

registerRoutePrewarmer('mods', async () => {
    const hasData = mmState.catalogMods.length > 0 || mmState.installedMods.length > 0;
    const isFresh = hasData && (Date.now() - mmState.lastFetchedAt) < MODS_FRESH_MS;
    if (!isFresh) {
        await refreshAll(false, { silent: true });
    }
    if (!mmState.hasRendered && (mmState.catalogMods.length > 0 || mmState.installedMods.length > 0)) {
        const mountInIdle = () => {
            if (mmState.hasRendered) return;
            const ov = ensureOverlayMounted();
            if (!ov) return;
            syncTabsUI();
            renderBody();
            mmState.hasRendered = true;
        };
        if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
            window.requestIdleCallback(mountInIdle, { timeout: 600 });
        } else {
            setTimeout(mountInIdle, 60);
        }
    }
});

Aria.mods = {
    openHub,
    closeHub,
    isOpen,
    hydrateActiveMods,
    refresh: () => refreshAll(true),
    getActiveAppearanceMod: () => mmState.activeAppearanceMod ? { ...mmState.activeAppearanceMod } : null,
    resetToNative: async () => {
        try {
            const res = await safeResetAllMods();
            if (res && res.ok) {
                mmState.activeAppearanceMod = null;
                clearAllAppearanceMods();
                await hydrateActiveMods();
                return true;
            }
        } catch (e) { logCatch(TAG, e); }
        return false;
    },
};

if (typeof window !== 'undefined') {
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && mmState.detailModId) {
            e.stopPropagation();
            closeDetailModal();
        }
    }, true);
    /* 启动即刻水合已启用模组（在启动屏淡出前完成挂载，避免首屏闪烁原生皮肤） */
    hydrateActiveMods();
}
