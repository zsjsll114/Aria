/* ============================================================
 * app/336-visual-studio.js — Aria 4.0 唯一统一「视觉工坊」一级工作区 (#ariaStudioOverlay)
 *
 * 彻底消除「设置里的视觉工坊」与「侧栏视觉工坊」两套分裂实现：
 *  1. 始终保留完整工作区壳层（左侧导航栏、顶部标题栏与底部播控条绝不隐藏、不变黑），
 *     全量复用原版毛玻璃与 M3E Material 3 Expressive 令牌；
 *  2. 「工坊调校」（默认页）直接挂载并驱动唯一成熟的 #appearancePanel
 *     （实时 PreviewEngine + 4 家族×23 模式 + 核心/进阶/覆写三层参数 + 色板 + 字体 + 视觉配方），
 *     并在底部附带轻量的 4 级作用域预设条（单曲 / 歌单 / 歌手 / 全局）；
 *  3. 「全部样式」与「我的预设」采用统一 M3E/毛玻璃卡片体系，点击任意卡片即回「工坊调校」实时编辑。
 * ============================================================ */
import Aria from './000-aria-ns.js';
import { setHint } from './120-search-results.js';
import { applyVisualPreset, captureCurrentVisualSnapshot, enhancePanelSelects } from './335-stage-control-panel.js';
import { APPEARANCE_FAMILIES, APPEARANCE_MODES } from '../config/appearanceSchema.js';
import { translatePhrase } from '../core/i18n.js';
import { commands } from '../core/playback/commands.js';
import { getModePerfTier, getModeThumbnail } from '../core/studio/modeThumbnails.js';
import {
    makeArtistScopeKey,
    makeGlobalScopeKey,
    makePlaylistScopeKey,
    makeTrackScopeKey,
    studioPresetStore,
} from '../core/studio/presetStore.js';
import { getPlaylists } from '../services/playlistService.js';
import { logCatch } from '../services/log.js';
import { esc } from '../utils/formatters.js';

const TAG = 'visualStudio';
const OVERLAY_ID = 'ariaStudioOverlay';
const FAV_MODES_KEY = 'aria_studio_fav_modes_v1';

const SCOPE_LABELS = {
    track: '单曲',
    playlist: '歌单',
    artist: '歌手',
    global: '全局',
};

/** @param {string} zh */
function tx(zh) {
    try { return translatePhrase(zh); } catch (e) { logCatch(TAG, e); return zh; }
}

const studioState = {
    tab: 'workshop',     /* 'workshop' | 'gallery' | 'presets' */
    family: 'all',
    search: '',
    pendingMode: '',
    selectedPlaylistId: '',
    presetNotice: '',
    galleryScroll: 0,
    returnTab: '',
};

function readFavModes() {
    try {
        const raw = JSON.parse(localStorage.getItem(FAV_MODES_KEY) || '[]');
        return new Set(Array.isArray(raw) ? raw.map(String) : []);
    } catch (e) {
        logCatch(TAG, e);
        return new Set();
    }
}

function toggleFavMode(modeId) {
    const set = readFavModes();
    if (set.has(modeId)) set.delete(modeId);
    else set.add(modeId);
    try { localStorage.setItem(FAV_MODES_KEY, JSON.stringify(Array.from(set))); } catch (e) { logCatch(TAG, e); }
    return set.has(modeId);
}

function getCurrentMode() {
    return String(/** @type {any} */ (globalThis).currentViewMode || 'cover');
}

function getActiveWorkshopMode() {
    if (Aria.workshopHost && typeof Aria.workshopHost.currentMode === 'function') {
        return Aria.workshopHost.currentMode() || getCurrentMode();
    }
    return studioState.pendingMode || getCurrentMode();
}

function getCurrentSong() {
    const g = /** @type {any} */ (globalThis);
    return (g.currentSongData && typeof g.currentSongData === 'object') ? g.currentSongData : {};
}

function getModeMeta(modeId) {
    return APPEARANCE_MODES.find((m) => m.id === modeId) || APPEARANCE_MODES[0];
}

function ensureOverlay() {
    if (typeof document === 'undefined' || !document.body) return null;
    let ov = document.getElementById(OVERLAY_ID);
    if (!ov) {
        ov = document.createElement('div');
        ov.id = OVERLAY_ID;
        ov.className = 'search-overlay a4-studio-overlay';
        ov.innerHTML = '<div class="search-modal a4-hub-page" id="ariaStudioContent"></div>';
        document.body.appendChild(ov);
    }
    return ov;
}

/** 把 #appearancePanel 归还给隐藏休眠容器，防止切换页签重绘把成熟 DOM 销毁 */
function parkAppearancePanel() {
    if (typeof document === 'undefined') return;
    const panel = Aria.workshopHost?.getPanel?.() || document.getElementById('appearancePanel');
    const dormant = document.querySelector('#settingsBody .settings-section[data-section="appearance"]');
    if (panel && dormant && panel.parentElement !== dormant) {
        dormant.appendChild(panel);
    }
}

function pauseWorkshopIfInactive() {
    const ov = document.getElementById(OVERLAY_ID);
    const active = Boolean(ov && ov.classList.contains('visible') && studioState.tab === 'workshop');
    if (!active) {
        try { Aria.workshopHost?.pause?.(); } catch (e) { logCatch(TAG, e); }
    }
}

/* ==================== 1. 工坊调校（复用成熟 #appearancePanel + 作用域条） ==================== */

function renderWorkshopTabShellHtml() {
    const song = getCurrentSong();
    const hasSong = Boolean(song && (song.title || song.song));
    const hasArtist = Boolean(song && (song.artist || song.singer));
    const userPlaylists = (() => {
        try { return getPlaylists() || []; } catch (e) { logCatch(TAG, e); return []; }
    })();
    if (!studioState.selectedPlaylistId && userPlaylists.length) {
        studioState.selectedPlaylistId = String(userPlaylists[0].id || '');
    }
    const plOpts = userPlaylists.map((pl) => (
        `<option value="${esc(pl.id)}"${String(pl.id) === studioState.selectedPlaylistId ? ' selected' : ''}>${esc(pl.name || pl.id)}</option>`
    )).join('');

    return `
        <div class="a4-studio-workshop-wrap">
            <div class="a4-studio-workshop-mount" id="ariaStudioWorkshopMount"></div>
            <div class="a4-studio-scope-bar">
                <div class="a4-studio-scope-left">
                    <span class="a4-studio-scope-label">${esc(tx('作用域预设'))}</span>
                    <button type="button" class="setting-btn primary" data-st-save-preset="1">${esc(tx('保存为预设'))}</button>
                    <button type="button" class="setting-btn" data-st-bind="track"${hasSong ? '' : ' disabled'}>${esc(tx('绑定本曲'))}</button>
                    <button type="button" class="setting-btn" data-st-bind="artist"${hasArtist ? '' : ' disabled'}>${esc(tx('绑定歌手'))}</button>
                    ${userPlaylists.length ? `
                        <select class="a4-select a4-studio-pl-sel" id="a4StudioBindPlSelect">${plOpts}</select>
                        <button type="button" class="setting-btn" data-st-bind="playlist">${esc(tx('绑定歌单'))}</button>
                    ` : ''}
                    <button type="button" class="setting-btn" data-st-bind="global">${esc(tx('设为全局'))}</button>
                </div>
                <button type="button" class="setting-btn primary" data-st-apply-active="1">${esc(tx('应用到舞台'))}</button>
            </div>
        </div>
    `;
}

function mountRealAppearancePanel(targetMode) {
    const mount = document.getElementById('ariaStudioWorkshopMount');
    if (!mount) return;
    const panel = Aria.workshopHost?.getPanel?.() || document.getElementById('appearancePanel');
    if (panel) {
        panel.classList.add('active');
        mount.appendChild(panel);
    }
    const m = targetMode || studioState.pendingMode || getCurrentMode();
    studioState.pendingMode = '';
    if (Aria.workshopHost && typeof Aria.workshopHost.activate === 'function') {
        Aria.workshopHost.activate(m);
    }
}

/* ==================== 2. 样式画廊（23 模式全覆盖） ==================== */

function renderGalleryHtml() {
    const activeMode = getCurrentMode();
    const recent = studioPresetStore.getRecentModes();
    const favs = readFavModes();
    const q = studioState.search.trim().toLowerCase();

    const famPills = [
        { id: 'all', label: `${tx('全部')} (${APPEARANCE_MODES.length})` },
        { id: 'fav', label: `★ ${tx('我的收藏')} (${favs.size})` },
        ...APPEARANCE_FAMILIES.map((f) => ({ id: f.id, label: `${tx(f.label)} (${f.modes.length})` })),
    ].map((f) => (
        `<button type="button" class="a4-pill${studioState.family === f.id ? ' active' : ''}" data-st-fam="${esc(f.id)}">${esc(f.label)}</button>`
    )).join('');

    const recentHtml = recent.length ? `
        <section>
            <div class="a4-section-head">
                <h3 class="a4-section-title">${esc(tx('最近使用的样式'))}</h3>
            </div>
            <div class="a4-pill-row">
                ${recent.map((id) => {
                    const m = getModeMeta(id);
                    return `<button type="button" class="a4-pill${id === activeMode ? ' primary' : ''}" data-st-apply="${esc(id)}">${esc(tx(m.label))}</button>`;
                }).join('')}
            </div>
        </section>
    ` : '';

    let list = APPEARANCE_MODES;
    if (studioState.family === 'fav') {
        list = list.filter((m) => favs.has(m.id));
    } else if (studioState.family !== 'all') {
        list = list.filter((m) => m.family === studioState.family);
    }
    if (q) {
        list = list.filter((m) => {
            const hay = `${m.id} ${m.label} ${m.labelEn || ''} ${m.desc || ''} ${m.descEn || ''}`.toLowerCase();
            return hay.includes(q);
        });
    }

    const cards = list.length ? list.map((m) => {
        const img = getModeThumbnail(m.id);
        const perf = getModePerfTier(m.id);
        const isAct = m.id === activeMode;
        const isFav = favs.has(m.id);
        const name = tx(m.label);
        return `
            <article class="a4-studio-card${isAct ? ' is-active' : ''}">
                <div class="a4-studio-thumb">
                    <button class="a4-preview-open" type="button" data-st-edit="${esc(m.id)}" aria-label="${esc(tx('编辑样式') + ' ' + name)}">
                        <img src="${esc(img)}" alt="" loading="lazy" />
                    </button>
                    <button type="button" class="a4-studio-star${isFav ? ' is-fav' : ''}" data-st-star="${esc(m.id)}" title="${esc(tx('收藏样式'))}" aria-label="${esc(tx('收藏样式'))}"><svg viewBox="0 0 24 24" width="15" height="15" fill="${isFav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.2l2.68 5.43 6 .87-4.34 4.23 1.02 5.97L12 16.88l-5.36 2.82 1.02-5.97L3.32 9.5l6-.87L12 3.2z"/></svg></button>
                    ${isAct ? '<span class="a4-studio-thumb-badge is-live">' + esc(tx('当前使用中')) + '</span>' : ''}
                </div>
                <div class="a4-studio-card-body">
                    <div class="a4-studio-card-title">${esc(name)}</div>
                    <button type="button" class="a4-pill" data-st-apply="${esc(m.id)}">${esc(tx('应用'))}</button>
                    <div class="a4-studio-card-desc">${esc(tx(m.desc || ''))} · ${esc(tx(perf.label))}</div>
                </div>
            </article>
        `;
    }).join('') : `<div class="a4-card"><div class="a4-card-sub">${esc(tx('没有匹配的视觉样式，请切换分组或清空搜索词'))}</div></div>`;

    return `
        <div class="a4-hub-scroll">
            ${recentHtml}
            <div class="a4-studio-toolbar">
                <div class="a4-pill-row">${famPills}</div>
                <input type="text" class="a4-input a4-studio-search" id="a4StudioSearchInput" value="${esc(studioState.search)}" placeholder="${esc(tx('筛选 23 种视觉样式…'))}" />
            </div>
            <div class="a4-studio-grid">${cards}</div>
        </div>
    `;
}

/* ==================== 3. 我的预设与 4 级作用域管理 ==================== */

function renderPresetsHtml() {
    const presets = studioPresetStore.listPresets();
    const bindings = studioPresetStore.listBindings();
    const presetMap = new Map(presets.map((p) => [p.id, p]));
    const userPlaylists = (() => {
        try { return getPlaylists() || []; } catch (e) { logCatch(TAG, e); return []; }
    })();

    const bindingsHtml = bindings.length
        ? bindings.map((b) => {
            const p = presetMap.get(b.presetId);
            return `
                <div class="a4-preset-row">
                    <div>
                        <div class="a4-card-title">[${esc(tx(SCOPE_LABELS[b.scopeType] || b.scopeType))}] ${esc(b.scopeLabel)}</div>
                        <div class="a4-card-sub">${esc(p ? `${p.name} (${tx(getModeMeta(p.mode).label)})` : b.presetId)}</div>
                    </div>
                    <div class="a4-pill-row">
                        ${p ? `<button type="button" class="a4-pill primary" data-st-run-preset="${esc(p.id)}">${esc(tx('应用'))}</button>` : ''}
                        <button type="button" class="a4-pill" data-st-unbind="${esc(b.scopeKey)}">${esc(tx('解除绑定'))}</button>
                    </div>
                </div>
            `;
        }).join('')
        : `<div class="a4-card-sub">${esc(tx('尚未绑定任何作用域。可在工坊调校底部或舞台右侧面板中一键存为单曲 / 歌单 / 歌手 / 全局专属样式。'))}</div>`;

    const plOpts = userPlaylists.map((pl) => `<option value="${esc(pl.id)}">${esc(pl.name || pl.id)}</option>`).join('');

    const presetsHtml = presets.length
        ? presets.map((p) => `
            <div class="a4-preset-row">
                <div>
                    <div class="a4-card-title">${esc(p.name)}</div>
                    <div class="a4-card-sub">${esc(tx(getModeMeta(p.mode).label))}${p.fontWeight ? ` · ${tx('字重')} ${p.fontWeight}` : ''}</div>
                </div>
                <div class="a4-pill-row">
                    <button type="button" class="a4-pill primary" data-st-run-preset="${esc(p.id)}">${esc(tx('应用到舞台'))}</button>
                    <button type="button" class="a4-pill" data-st-edit-preset="${esc(p.id)}">${esc(tx('工坊微调'))}</button>
                    <button type="button" class="a4-pill" data-st-rename-preset="${esc(p.id)}">${esc(tx('重命名'))}</button>
                    ${userPlaylists.length ? `<button type="button" class="a4-pill" data-st-bind-preset-pl="${esc(p.id)}">${esc(tx('绑到歌单'))}</button>` : ''}
                    <button type="button" class="a4-pill" data-st-export-preset="${esc(p.id)}">${esc(tx('复制配置'))}</button>
                    <button type="button" class="a4-pill" data-st-del-preset="${esc(p.id)}">${esc(tx('删除'))}</button>
                </div>
            </div>
        `).join('')
        : `<div class="a4-card-sub">${esc(tx('还没有保存的视觉预设，在「工坊调校」中调整好参数后点击「保存为预设」即可沉淀方案。'))}</div>`;

    return `
        <div class="a4-hub-scroll">
            <div class="a4-card">
                <div class="a4-card-head">
                    <div>
                        <div class="a4-card-title">${esc(tx('作用域自动切换规则'))}</div>
                        <div class="a4-card-sub">${esc(tx('播放歌曲时自动按 临时切换 → 单曲 → 歌单 → 歌手 → 全局 优先级激活对应视觉样式'))}</div>
                    </div>
                    ${userPlaylists.length ? `<select class="a4-select" id="a4PresetTargetPl">${plOpts}</select>` : ''}
                </div>
                ${bindingsHtml}
            </div>
            <div class="a4-card">
                <div class="a4-card-head">
                    <div class="a4-card-title">${esc(tx('我保存的视觉预设'))} (${presets.length})</div>
                    <button type="button" class="a4-pill" data-st-import-preset="1">${esc(tx('导入预设 JSON'))}</button>
                </div>
                ${studioState.presetNotice ? `<div class="a4-card-sub" style="color:var(--md-sys-color-primary,var(--aria-accent,#68c79f))">${esc(studioState.presetNotice)}</div>` : ''}
                ${presetsHtml}
            </div>
        </div>
    `;
}

function renderStudio(targetMode = '') {
    const ov = ensureOverlay();
    if (!ov) return;
    const host = document.getElementById('ariaStudioContent');
    if (!host) return;

    /* 重绘前先把共享 #appearancePanel 安全归位，避免 innerHTML 销毁事件监听与 PreviewEngine */
    parkAppearancePanel();

    const prevScroll = host.querySelector('.a4-hub-scroll');
    const prevTab = host.dataset.view || '';
    if (prevScroll && prevTab === 'gallery') studioState.galleryScroll = prevScroll.scrollTop;
    const tabChanged = Boolean(prevTab && prevTab !== studioState.tab);
    host.dataset.view = studioState.tab;

    let bodyHtml;
    if (studioState.tab === 'gallery') bodyHtml = renderGalleryHtml();
    else if (studioState.tab === 'presets') bodyHtml = renderPresetsHtml();
    else bodyHtml = renderWorkshopTabShellHtml();

    let bodyEl = /** @type {HTMLElement|null} */ (host.querySelector('#a4StudioBody'));
    const topbarEl = host.querySelector('.a4-studio-topbar');
    if (!topbarEl || !bodyEl) {
        host.innerHTML = `
            <div class="a4-studio-topbar">
                <div class="a4-studio-topbar-left">
                    <h1 class="a4-studio-topbar-title">${esc(tx('视觉工坊'))}</h1>
                    <div class="a4-studio-seg source-toggle" role="tablist">
                        <button type="button" role="tab" class="a4-studio-seg-btn source-btn${studioState.tab === 'workshop' ? ' active' : ''}" data-st-tab="workshop">${esc(tx('工坊调校'))}</button>
                        <button type="button" role="tab" class="a4-studio-seg-btn source-btn${studioState.tab === 'gallery' ? ' active' : ''}" data-st-tab="gallery">${esc(tx('全部样式'))}</button>
                        <button type="button" role="tab" class="a4-studio-seg-btn source-btn${studioState.tab === 'presets' ? ' active' : ''}" data-st-tab="presets">${esc(tx('我的预设'))}</button>
                    </div>
                </div>
                <div class="a4-studio-topbar-right">
                    <button type="button" class="a4-pill" data-st-open-mods="1">${esc(tx('模组市场'))}</button>
                </div>
            </div>
            <div class="a4-studio-body" id="a4StudioBody">${bodyHtml}</div>
        `;
        bodyEl = /** @type {HTMLElement|null} */ (host.querySelector('#a4StudioBody'));
        const newTopbar = host.querySelector('.a4-studio-topbar');
        newTopbar?.querySelectorAll('[data-st-tab]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const next = btn.getAttribute('data-st-tab') || 'workshop';
                if (next === studioState.tab) return;
                studioState.returnTab = '';
                studioState.tab = next;
                if (Aria.workspaceHub?.router?.snapshot?.().current?.detailKey) {
                    Aria.workspaceHub.pushDetail('studio', { detailKey: '', detailData: { tab: next }, subTitle: '' });
                } else {
                    Aria.workspaceHub?.setDetailData?.('studio', { tab: next });
                }
                renderStudio();
            });
        });
        newTopbar?.querySelectorAll('[data-st-open-mods]').forEach((btn) => {
            btn.addEventListener('click', () => {
                pauseWorkshopIfInactive();
                commands.nav.go('mods');
            });
        });
    } else {
        /* 复用顶栏分段胶囊：保持 .aria-seg-thumb DOM 常驻以触发弹性滑块过渡动画 */
        const titleEl = topbarEl.querySelector('.a4-studio-topbar-title');
        if (titleEl) titleEl.textContent = tx('视觉工坊');
        const modsBtn = topbarEl.querySelector('[data-st-open-mods]');
        if (modsBtn) modsBtn.textContent = tx('模组市场');
        const tabLabels = { workshop: '工坊调校', gallery: '全部样式', presets: '我的预设' };
        topbarEl.querySelectorAll('[data-st-tab]').forEach((btn) => {
            const key = btn.getAttribute('data-st-tab') || '';
            btn.textContent = tx(tabLabels[key] || key);
            btn.classList.toggle('active', key === studioState.tab);
        });
        bodyEl.innerHTML = bodyHtml;
        if (tabChanged) {
            bodyEl.classList.remove('aria-ws-pane-enter');
            void bodyEl.offsetWidth;
            bodyEl.classList.add('aria-ws-pane-enter');
        }
    }

    if (bodyEl) bindStudioEvents(bodyEl);
    for (const btn of host.querySelectorAll('[data-st-tab]')) {
        btn.setAttribute('aria-selected', String(btn.dataset.stTab === studioState.tab));
    }

    if (studioState.tab === 'workshop') {
        mountRealAppearancePanel(targetMode);
    } else {
        pauseWorkshopIfInactive();
        if (studioState.tab === 'gallery') {
            const sc = host.querySelector('.a4-hub-scroll');
            if (sc) sc.scrollTop = studioState.galleryScroll;
        }
    }
}

function openWorkshopForMode(modeId) {
    if (studioState.tab !== 'workshop') {
        studioState.returnTab = studioState.tab;
        Aria.workspaceHub?.setDetailData?.('studio', { tab: studioState.tab });
        Aria.workspaceHub?.pushDetail?.('studio', {
            detailKey: `workshop:${modeId || ''}`,
            detailData: { tab: 'workshop', returnTab: studioState.tab, mode: modeId || '' },
            subTitle: modeId || '',
        });
    }
    studioState.tab = 'workshop';
    studioState.pendingMode = modeId || '';
    renderStudio(modeId || '');
}

function bindStudioEvents(host) {
    enhancePanelSelects(host);
    host.querySelectorAll('[data-st-apply-active]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const m = getActiveWorkshopMode();
            studioPresetStore.markTemporaryOverride(getCurrentSong());
            studioPresetStore.recordRecentMode(m);
            commands.playback.setMode(m);
            commands.nav.go('stage');
        });
    });

    host.querySelectorAll('[data-st-fam]').forEach((btn) => {
        btn.addEventListener('click', () => {
            studioState.family = btn.getAttribute('data-st-fam') || 'all';
            renderStudio();
        });
    });

    const searchEl = /** @type {HTMLInputElement|null} */ (host.querySelector('#a4StudioSearchInput'));
    searchEl?.addEventListener('input', (event) => {
        if (event.isComposing) return;
        studioState.search = searchEl.value || '';
        const pos = searchEl.selectionStart ?? studioState.search.length;
        renderStudio();
        const nextInp = /** @type {HTMLInputElement|null} */ (document.getElementById('a4StudioSearchInput'));
        if (nextInp) {
            nextInp.focus();
            nextInp.setSelectionRange(pos, pos);
        }
    });

    host.querySelectorAll('[data-st-star]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const id = btn.getAttribute('data-st-star') || '';
            if (id) {
                toggleFavMode(id);
                renderStudio();
            }
        });
    });

    host.querySelectorAll('[data-st-apply]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const m = btn.getAttribute('data-st-apply') || 'cover';
            studioPresetStore.markTemporaryOverride(getCurrentSong());
            studioPresetStore.recordRecentMode(m);
            commands.playback.setMode(m);
            commands.nav.go('stage');
        });
    });

    host.querySelectorAll('[data-st-edit]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const m = btn.getAttribute('data-st-edit') || 'cover';
            openWorkshopForMode(m);
        });
    });

    const plSel = /** @type {HTMLSelectElement|null} */ (host.querySelector('#a4StudioBindPlSelect'));
    plSel?.addEventListener('change', () => {
        studioState.selectedPlaylistId = plSel.value || '';
    });

    host.querySelectorAll('[data-st-save-preset]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const m = getActiveWorkshopMode();
            const snap = captureCurrentVisualSnapshot(m);
            const defName = `${tx(getModeMeta(m).label)} · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
            let chosen = defName;
            if (typeof /** @type {any} */ (window).showGlassPrompt === 'function') {
                const res = await /** @type {any} */ (window).showGlassPrompt({
                    title: tx('保存视觉预设'),
                    placeholder: defName,
                    defaultValue: defName,
                    okText: tx('保存'),
                }).catch(() => null);
                if (res === null) return;
                if (typeof res === 'string' && res.trim()) chosen = res.trim();
            }
            studioPresetStore.savePreset({ ...snap, name: chosen });
            if (typeof setHint === 'function') setHint(`${tx('已保存预设')}：${chosen}`);
        });
    });

    host.querySelectorAll('[data-st-bind]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const scopeType = /** @type {'track'|'playlist'|'artist'|'global'} */ (btn.getAttribute('data-st-bind') || 'global');
            const song = getCurrentSong();
            const m = getActiveWorkshopMode();
            const snap = captureCurrentVisualSnapshot(m);
            let scopeKey = makeGlobalScopeKey();
            let scopeLabel = tx('全局默认');
            if (scopeType === 'track') {
                scopeKey = makeTrackScopeKey(song);
                scopeLabel = String(song.title || song.song || '');
            } else if (scopeType === 'playlist') {
                const pls = getPlaylists() || [];
                const pid = studioState.selectedPlaylistId || String((pls[0] && pls[0].id) || '');
                const pl = pls.find((x) => String(x.id) === pid);
                scopeKey = makePlaylistScopeKey(pid);
                scopeLabel = pl ? String(pl.name || pid) : pid;
            } else if (scopeType === 'artist') {
                const ar = String(song.artist || song.singer || '').split(/\s*[/、,&]\s*/)[0].trim();
                scopeKey = makeArtistScopeKey(ar);
                scopeLabel = ar;
            }
            if (!scopeKey) return;
            const saved = studioPresetStore.savePreset({ ...snap, name: `${scopeLabel} · ${tx(getModeMeta(m).label)}` });
            studioPresetStore.bindPreset({ scopeKey, scopeType, scopeLabel, presetId: saved.id });
            if (typeof setHint === 'function') setHint(`${tx('已绑定视觉预设')}：${scopeLabel}`);
        });
    });

    host.querySelectorAll('[data-st-run-preset]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-st-run-preset') || '';
            const p = studioPresetStore.getPreset(id);
            if (p) {
                applyVisualPreset(p, { persist: true });
                commands.nav.go('stage');
            }
        });
    });

    host.querySelectorAll('[data-st-edit-preset]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-st-edit-preset') || '';
            const p = studioPresetStore.getPreset(id);
            if (p) {
                applyVisualPreset(p, { persist: false });
                openWorkshopForMode(p.mode);
            }
        });
    });

    host.querySelectorAll('[data-st-rename-preset]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-st-rename-preset') || '';
            const p = studioPresetStore.getPreset(id);
            if (!p) return;
            if (typeof /** @type {any} */ (window).showGlassPrompt === 'function') {
                const name = await /** @type {any} */ (window).showGlassPrompt({
                    title: tx('重命名预设'),
                    defaultValue: p.name,
                    okText: tx('保存'),
                }).catch(() => null);
                if (typeof name === 'string' && name.trim()) {
                    studioPresetStore.savePreset({ ...p, name: name.trim() });
                    renderStudio();
                }
            }
        });
    });

    host.querySelectorAll('[data-st-bind-preset-pl]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-st-bind-preset-pl') || '';
            const sel = /** @type {HTMLSelectElement|null} */ (host.querySelector('#a4PresetTargetPl'));
            const pid = sel ? sel.value : '';
            const pls = getPlaylists() || [];
            const pl = pls.find((x) => String(x.id) === pid);
            if (!id || !pid) return;
            studioPresetStore.bindPreset({
                scopeKey: makePlaylistScopeKey(pid),
                scopeType: 'playlist',
                scopeLabel: pl ? String(pl.name || pid) : pid,
                presetId: id,
            });
            studioState.presetNotice = `${tx('已绑定到歌单')}：${pl ? pl.name : pid}`;
            renderStudio();
        });
    });

    host.querySelectorAll('[data-st-export-preset]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-st-export-preset') || '';
            const p = studioPresetStore.getPreset(id);
            if (!p) return;
            const json = JSON.stringify(p, null, 2);
            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                navigator.clipboard.writeText(json).then(() => {
                    studioState.presetNotice = `${tx('已复制预设 JSON')}：${p.name}`;
                    renderStudio();
                }).catch((e) => logCatch(TAG, e));
            }
        });
    });

    host.querySelectorAll('[data-st-import-preset]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            if (typeof /** @type {any} */ (window).showGlassPrompt !== 'function') return;
            const raw = await /** @type {any} */ (window).showGlassPrompt({
                title: tx('导入视觉预设 JSON'),
                placeholder: '{"name":"...","mode":"voxelium",...}',
                okText: tx('导入'),
            }).catch(() => null);
            if (typeof raw !== 'string' || !raw.trim()) return;
            try {
                const parsed = JSON.parse(raw.trim());
                if (!parsed || !parsed.mode) throw new Error('missing mode');
                studioPresetStore.savePreset({
                    name: String(parsed.name || tx('导入预设')),
                    mode: String(parsed.mode),
                    modeParams: parsed.modeParams || {},
                    fontWeight: Number(parsed.fontWeight) || 0,
                    bgAudioPulse: parsed.bgAudioPulse !== false,
                    bgAudioPulseStrength: Number(parsed.bgAudioPulseStrength) || 60,
                });
                studioState.presetNotice = tx('已成功导入视觉预设');
                renderStudio();
            } catch (e) {
                logCatch(TAG, e);
                studioState.presetNotice = tx('JSON 格式无效，请检查后重试');
                renderStudio();
            }
        });
    });

    host.querySelectorAll('[data-st-unbind]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const k = btn.getAttribute('data-st-unbind') || '';
            if (k) {
                studioPresetStore.unbindScope(k);
                renderStudio();
            }
        });
    });

    host.querySelectorAll('[data-st-del-preset]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-st-del-preset') || '';
            if (id) {
                studioPresetStore.deletePreset(id);
                renderStudio();
            }
        });
    });
}

export function openVisualStudio(modeToEdit) {
    const ov = ensureOverlay();
    if (!ov) return;
    const w = document.getElementById('welcomeOverlay');
    if (w) w.classList.add('hidden');
    document.body.classList.remove('a4-studio-live');
    ov.classList.add('visible');
    studioState.returnTab = '';
    studioState.tab = 'workshop';
    renderStudio(typeof modeToEdit === 'string' && modeToEdit ? modeToEdit : '');
}

if (typeof document !== 'undefined') {
    const ov = ensureOverlay();
    if (ov && typeof MutationObserver !== 'undefined') {
        const obs = new MutationObserver(() => pauseWorkshopIfInactive());
        obs.observe(ov, { attributes: true, attributeFilter: ['class'] });
    }
    Aria.visualStudio = {
        open: openVisualStudio,
        backToList() {
            if (studioState.tab !== 'workshop' || !studioState.returnTab) return false;
            studioState.tab = studioState.returnTab;
            studioState.returnTab = '';
            renderStudio();
            return true;
        },
        enterLiveEditor: openWorkshopForMode,
        refresh: () => renderStudio(),
    };
    (Aria.__wsDetailRestorers ||= new Map()).set('studio', ({ detailKey, detailData, subTitle }) => {
        const d = detailData || {};
        if (detailKey && detailKey.startsWith('workshop:')) {
            studioState.tab = 'workshop';
            studioState.returnTab = d.returnTab || '';
            studioState.pendingMode = d.mode || subTitle || '';
            renderStudio(studioState.pendingMode);
            return;
        }
        const nextTab = (d.tab === 'gallery' || d.tab === 'presets' || d.tab === 'workshop') ? d.tab : 'workshop';
        studioState.returnTab = '';
        studioState.tab = nextTab;
        renderStudio(subTitle || '');
    });
}
