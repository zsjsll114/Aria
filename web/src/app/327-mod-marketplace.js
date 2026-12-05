/* ============================================================
 * app/327-mod-marketplace.js — 零服务器模组市场与运行时挂载中心
 *
 * 核心能力：
 *  1. 启动自动水合已启用模组：
 *       · L2 外观与窗口样式模组 -> core/modRuntime.js（静态 CSS 校验 + 令牌 + 窗口外观）
 *       · L3-A 社区歌词样式 -> SandboxedModVisualizer（iframe sandbox="allow-scripts" 隔离注册）
 *       · L1 视觉配方 -> vfxRecipe 白名单导入管线
 *  2. 零服务器市场 UI（Workspace Hub「发现 → 模组市场」）：
 *       · 发现模组（多源静态 GitHub Pages / jsDelivr 目录 + 内置精选目录）
 *       · 已安装模组（一键启停、L3-A 实时参数滑杆/开关、一键导出 .aria-mod.zip、卸载）
 *       · 安装与社区源（本地拖入 .aria-mod.zip / .aria-theme.json、粘贴 GitHub URL 直装、订阅源管理）
 *       · 零服务器建站指南（\$0 GitHub Pages + Actions 模板说明）
 *  3. 顶部常驻「安全恢复默认」按钮：一键停用全部模组恢复原生界面。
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

const ICONS = Object.freeze({
    close: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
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
    query: '',
    loading: false,
    lastFetchedAt: 0,
    hasRendered: false,
    feedback: '',
    feedbackErr: false,
    catalogMods: /** @type {Array<any>} */ ([]),
    installedMods: /** @type {Array<any>} */ ([]),
    registries: /** @type {Array<any>} */ ([]),
    expandedSettingsId: '',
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

    /* 若用户上次停留在一个社区 L3-A 歌词模式，待注册完成后自动切回该模式 */
    try {
        const savedMode = typeof localStorage !== 'undefined' ? localStorage.getItem('player_view_mode') : '';
        if (savedMode && nextModes.has(savedMode) && typeof Aria.getCurrentViewMode === 'function' && Aria.getCurrentViewMode() !== savedMode) {
            if (typeof Aria.switchViewMode === 'function') Aria.switchViewMode(savedMode);
        }
    } catch (e) { logCatch(TAG, e); }
}

async function hydrateActiveMods() {
    try {
        const bundle = await fetchActiveModBundle();
        if (bundle && bundle.ok) {
            applyActiveBundleToRuntime(bundle);
        }
    } catch (e) { logCatch(TAG, e); }
}

/* ==================== 浮层挂载与渲染 ==================== */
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
                    <button type="button" class="mm-btn" id="mmSafeResetBtn">${esc(tx('安全恢复默认'))}</button>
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

function getModSettingsSchema(mod) {
    if (Array.isArray(mod.settingsSchema) && mod.settingsSchema.length) return mod.settingsSchema;
    if (mod.visualizer && Array.isArray(mod.visualizer.settingsSchema) && mod.visualizer.settingsSchema.length) {
        return mod.visualizer.settingsSchema;
    }
    return [];
}

function renderModSchemaControls(mod) {
    const schema = getModSettingsSchema(mod);
    if (!schema.length) return '';
    const vals = mod.settings || {};
    const rows = schema.map((f) => {
        const cur = vals[f.key] !== undefined ? vals[f.key] : f.default;
        if (f.type === 'toggle') {
            return `
                <div class="mm-schema-row">
                    <span>${esc(f.label)}</span>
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
                <span>${esc(f.label)} · ${esc(String(cur))}${esc(f.unit || '')}</span>
                <input type="range" min="${esc(String(f.min ?? 0))}" max="${esc(String(f.max ?? 100))}" step="${esc(String(f.step ?? 1))}" value="${esc(String(cur ?? 0))}" data-mm-cfg-mod="${esc(mod.id)}" data-mm-cfg-key="${esc(f.key)}" data-mm-cfg-type="range" />
            </div>
        `;
    }).join('');
    return `<div class="mm-schema-box">${rows}</div>`;
}

function renderModCard(mod, mode) {
    const isInstalled = mode === 'installed' || Boolean(mod.installed);
    const isEnabled = Boolean(mod.enabled);
    const hasVis = Boolean(mod.visualizer && mod.visualizer.modeId);
    const hasSchema = getModSettingsSchema(mod).length > 0;
    const grad = mod.previewGradient || 'linear-gradient(135deg, rgba(104,199,159,0.28), rgba(15,20,30,0.92))';
    const coverHtml = mod.preview
        ? `<img src="${esc(mod.preview)}" alt="" loading="lazy" onerror="this.remove()">`
        : '';

    const actions = [];
    if (!isInstalled && mod.downloadUrl) {
        actions.push(`<button type="button" class="mm-btn is-primary" data-mm-act="install-remote" data-mm-id="${esc(mod.id)}">${esc(tx('一键安装'))}</button>`);
    } else if (mod.nativeBaseline) {
        if (isEnabled) {
            actions.push(`<button type="button" class="mm-btn" disabled>${esc(tx('当前正在使用'))}</button>`);
        } else {
            actions.push(`<button type="button" class="mm-btn is-primary" data-mm-act="toggle" data-mm-id="${esc(mod.id)}" data-mm-next="1" data-mm-baseline="1">${esc(tx('切回原生外观'))}</button>`);
        }
    } else if (mod.kind === 'recipe') {
        actions.push(`<button type="button" class="mm-btn is-primary" data-mm-act="apply-recipe" data-mm-id="${esc(mod.id)}">${esc(tx('应用配方'))}</button>`);
    } else {
        actions.push(`<button type="button" class="mm-btn ${isEnabled ? '' : 'is-primary'}" data-mm-act="toggle" data-mm-id="${esc(mod.id)}" data-mm-next="${isEnabled ? '0' : '1'}">${esc(isEnabled ? tx('停用') : tx('立即启用'))}</button>`);
    }

    if (isEnabled && hasVis) {
        actions.push(`<button type="button" class="mm-btn" data-mm-act="use-vis" data-mm-mode="${esc(mod.visualizer.modeId)}">${esc(tx('切到此歌词样式'))}</button>`);
    }
    if (isInstalled && hasSchema) {
        const open = mmState.expandedSettingsId === mod.id;
        actions.push(`<button type="button" class="mm-btn" data-mm-act="toggle-schema" data-mm-id="${esc(mod.id)}">${esc(open ? tx('收起参数') : tx('调节参数'))}</button>`);
    }
    if (isInstalled) {
        actions.push(`<a class="mm-btn" href="/api/mods/export/${encodeURIComponent(mod.id)}" download style="text-decoration:none;">${esc(tx('导出'))}</a>`);
    }
    if (mod.removable) {
        actions.push(`<button type="button" class="mm-btn is-danger" data-mm-act="uninstall" data-mm-id="${esc(mod.id)}">${esc(tx('卸载'))}</button>`);
    }

    return `
        <div class="mm-card${isEnabled ? ' is-enabled' : ''}">
            <div class="mm-card-cover" style="background:${esc(grad)}">
                ${coverHtml}
                <span class="mm-tier-badge ${tierBadgeClass(mod.tier)}">${esc(mod.tier || 'L2')} · ${esc(kindLabel(mod.kind))}</span>
                ${isEnabled ? `<span class="mm-status-pill">${esc(tx('生效中'))}</span>` : ''}
            </div>
            <div class="mm-card-body">
                <div class="mm-card-title">${esc(mod.name)}</div>
                <div class="mm-card-meta">
                    <span>${esc(mod.author || 'Community')}</span>
                    <span>v${esc(mod.version || '1.0.0')}</span>
                    ${mod.stars ? `<span>★ ${Number(mod.stars)}</span>` : ''}
                    ${mod.sourceScope === 'bundled' || mod.bundled ? `<span>${esc(tx('内置精选'))}</span>` : ''}
                </div>
                <div class="mm-card-desc">${esc(mod.description || '')}</div>
                ${Array.isArray(mod.tags) && mod.tags.length ? `<div class="mm-tags">${mod.tags.map((t) => `<span class="mm-tag">${esc(t)}</span>`).join('')}</div>` : ''}
                ${Array.isArray(mod.permissions) && mod.permissions.length ? `<div class="mm-perms">${mod.permissions.map((p) => `<div>· ${esc(p)}</div>`).join('')}</div>` : ''}
                <div class="mm-card-actions">${actions.join('')}</div>
                ${mmState.expandedSettingsId === mod.id ? renderModSchemaControls(mod) : ''}
            </div>
        </div>
    `;
}

function filterMods(list) {
    const q = mmState.query.trim().toLowerCase();
    return (list || []).filter((m) => {
        if (mmState.category !== 'all' && m.kind !== mmState.category) return false;
        if (!q) return true;
        const hay = `${m.name || ''} ${m.author || ''} ${m.description || ''} ${(m.tags || []).join(' ')}`.toLowerCase();
        return hay.includes(q);
    });
}

function renderDiscoverOrInstalled() {
    const isInst = mmState.tab === 'installed';
    const raw = isInst ? mmState.installedMods : mmState.catalogMods;
    const list = filterMods(raw);
    const cats = [
        ['all', tx('全部')],
        ['appearance', tx('外观与窗口')],
        ['visualizer', tx('歌词样式')],
        ['recipe', tx('视觉配方')],
    ];
    const banner = isInst
        ? `<div class="mm-banner"><span>${esc(tx('外观/窗口模组（L2）支持一键热切换；社区歌词样式（L3-A）运行在无网络无同源权限的隔离沙箱中，启用后自动出现在「切换样式」列表。'))}</span><button type="button" class="mm-btn" id="mmRefreshBtn">${esc(tx('刷新列表'))}</button></div>`
        : `<div class="mm-banner"><span>${esc(tx('零服务器社区市场：直接从静态 GitHub Pages / jsDelivr 索引拉取模组，所有 CSS 均过静态安全审查，歌词视觉器运行在独立沙箱内。'))}</span><button type="button" class="mm-btn" id="mmRefreshBtn">${esc(tx('刷新市场'))}</button></div>`;

    const toolbar = `
        <div class="mm-toolbar">
            <div class="mm-chips">
                ${cats.map(([k, lbl]) => `<button type="button" class="mm-chip${mmState.category === k ? ' active' : ''}" data-mmcat="${esc(k)}">${esc(lbl)}</button>`).join('')}
            </div>
            <input type="text" class="mm-search-input" id="mmSearchInput" value="${esc(mmState.query)}" placeholder="${esc(tx('搜索模组名、作者或标签…'))}" />
        </div>
    `;

    const cards = list.length
        ? `<div class="mm-grid">${list.map((m) => renderModCard(m, isInst ? 'installed' : 'discover')).join('')}</div>`
        : `<div class="mm-panel-card"><div class="mm-card-desc">${esc(tx('没有匹配的模组，可在「导入与社区源」添加 GitHub 模组源或拖入本地包。'))}</div></div>`;

    return banner + toolbar + cards;
}

function renderSourcesTab() {
    const regsHtml = (mmState.registries || []).map((r) => `
        <div class="mm-reg-row">
            <div>
                <div class="mm-card-title" style="font-size:13px;">${esc(r.name || r.id)}</div>
                <div class="mm-card-meta">${esc(r.url || '')}${r.err ? ` · ${esc(r.err)}` : ''}</div>
            </div>
            <div class="mm-card-actions" style="margin:0;">
                <button type="button" class="mm-btn" data-mm-reg-toggle="${esc(r.id)}" data-mm-reg-next="${r.enabled ? '0' : '1'}">${esc(r.enabled ? tx('停用源') : tx('启用源'))}</button>
                ${!r.builtin ? `<button type="button" class="mm-btn is-danger" data-mm-reg-del="${esc(r.id)}">${esc(tx('移除'))}</button>` : ''}
            </div>
        </div>
    `).join('');

    return `
        <div class="mm-panel-card">
            <div class="mm-card-title">${esc(tx('本地拖入 / 选择模组包安装'))}</div>
            <div class="mm-card-desc">${esc(tx('支持 .aria-mod.zip / .zip（含 manifest.json 的外观/窗口/沙箱歌词模组）以及 .aria-theme.json（L1 视觉配方）。'))}</div>
            <div class="mm-dropzone" id="mmDropZone" role="button" tabindex="0">
                <div class="mm-card-title" style="font-size:13.5px;">${esc(tx('点击选择或将模组文件拖拽到此处安装'))}</div>
                <div class="mm-card-meta" style="justify-content:center;margin-top:6px;">.aria-mod.zip · .zip · .aria-theme.json</div>
            </div>
            <input type="file" id="mmFileInput" accept=".zip,.json" style="display:none;" />
        </div>
        <div class="mm-panel-card">
            <div class="mm-card-title">${esc(tx('从 GitHub 仓库或 Release 链接直接安装'))}</div>
            <div class="mm-card-desc">${esc(tx('无需中央服务器：粘贴任意公开 GitHub 仓库主页（自动拉取 main/master 打包）或 .aria-mod.zip 直链即可校验并安装。'))}</div>
            <div class="mm-input-row">
                <input type="text" class="mm-input" id="mmRemoteUrlInput" placeholder="https://github.com/user/my-aria-mod 或 https://.../mod.aria-mod.zip" />
                <input type="text" class="mm-input" id="mmRemoteShaInput" style="max-width:220px;" placeholder="${esc(tx('可选 SHA-256 校验值'))}" />
                <button type="button" class="mm-btn is-primary" id="mmInstallRemoteBtn">${esc(tx('下载并安装'))}</button>
            </div>
        </div>
        <div class="mm-panel-card">
            <div class="mm-card-title">${esc(tx('零服务器社区注册表订阅源'))}</div>
            <div class="mm-card-desc">${esc(tx('添加由 GitHub Pages / jsDelivr / Cloudflare Worker 托管的静态 registry.json，客户端自动合并进「发现模组」。'))}</div>
            ${regsHtml}
            <div class="mm-input-row">
                <input type="text" class="mm-input" id="mmRegNameInput" style="max-width:190px;" placeholder="${esc(tx('订阅源名称'))}" />
                <input type="text" class="mm-input" id="mmRegUrlInput" placeholder="https://fastly.jsdelivr.net/gh/owner/aria-mods-registry@main/registry.json" />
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
            <div class="mm-card-title">${esc(tx('无需服务器：用 GitHub Pages 免费运行社区模组市场'))}</div>
            <div class="mm-card-desc">${esc(tx('已随仓库附带完整建站模板（docs/mod-registry-template/）：在 GitHub 建一个公开仓库、推送模板并开启 GitHub Pages，社区作者提 PR 提交模组清单，GitHub Actions 自动做安全校验并生成 registry.json，零服务器费用。'))}</div>
        </div>
        <div class="mm-panel-card">
            <div class="mm-card-title">${esc(tx('模组包 manifest.json 规范（支持外观 / 窗口 / 歌词三合一）'))}</div>
            <div class="mm-code">${esc(sampleManifest)}</div>
            <div class="mm-card-desc">${esc(tx('安全说明：L2 样式表会经过静态审查（禁止 @import 与外链 url）；L3-A 歌词入口运行在无同源权限、无外联能力的隔离 iframe 沙箱中，通过 window.addEventListener("message") 接收 aria:init / aria:lyrics / aria:frame / aria:settings 消息。'))}</div>
        </div>
    `;
}

function renderBody() {
    const body = byId('mmBody');
    if (!body) return;
    const fbHtml = mmState.feedback
        ? `<div class="mm-feedback${mmState.feedbackErr ? ' is-err' : ''}">${esc(mmState.feedback)}</div>`
        : '';

    let content = '';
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

    body.querySelectorAll('.mm-chip[data-mmcat]').forEach((btn) => {
        btn.addEventListener('click', () => {
            mmState.category = /** @type {any} */ (btn.getAttribute('data-mmcat') || 'all');
            renderBody();
        });
    });

    const searchEl = /** @type {HTMLInputElement|null} */ (byId('mmSearchInput'));
    if (searchEl) {
        searchEl.addEventListener('input', () => {
            mmState.query = searchEl.value;
            renderBody();
            const again = /** @type {HTMLInputElement|null} */ (byId('mmSearchInput'));
            if (again) {
                again.focus();
                again.setSelectionRange(again.value.length, again.value.length);
            }
        });
    }

    body.querySelectorAll('[data-mm-act="toggle"]').forEach((btn) => {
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
            } else {
                setFeedback((r && r.err) || tx('操作失败'), true);
                renderBody();
            }
        });
    });

    body.querySelectorAll('[data-mm-act="apply-recipe"]').forEach((btn) => {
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
            }
        });
    });

    body.querySelectorAll('[data-mm-act="use-vis"]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const modeId = btn.getAttribute('data-mm-mode') || '';
            if (!modeId) return;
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

    body.querySelectorAll('[data-mm-act="toggle-schema"]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-mm-id') || '';
            mmState.expandedSettingsId = mmState.expandedSettingsId === id ? '' : id;
            renderBody();
        });
    });

    body.querySelectorAll('[data-mm-act="uninstall"]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-mm-id') || '';
            if (!id) return;
            const r = await uninstallModById(id);
            if (r && r.ok) {
                applyActiveBundleToRuntime(r.bundle);
                setFeedback(tx('模组已卸载'));
                await refreshAll(false);
            } else {
                setFeedback((r && r.err) || tx('卸载失败'), true);
                renderBody();
            }
        });
    });

    body.querySelectorAll('[data-mm-act="install-remote"]').forEach((btn) => {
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
            } else {
                setFeedback((r && r.err) || tx('模组安装失败'), true);
                renderBody();
            }
        });
    });

    /* L3-A 声明式参数实时调节 */
    body.querySelectorAll('[data-mm-cfg-mod]').forEach((ctrl) => {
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
            const modObj = mmState.installedMods.find((x) => x.id === modId)
                || mmState.catalogMods.find((x) => x.id === modId);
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
            ctrl.addEventListener('change', async () => {
                const raw = /** @type {HTMLInputElement} */ (ctrl).value;
                const val = type === 'range' ? Number(raw) : raw;
                await pushVal(val);
                renderBody();
            });
        }
    });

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
    }
    if (!isFresh) {
        refreshAll(false, { silent: hasData });
    }
}

function closeHub() {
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
    /* 空闲预挂载隐藏浮层并首渲染卡片（contain: layout style paint 零绘制开销），
       用户首次点击「模组市场」时无需同步建树布局，切换耗时从 ~90ms 压降至 ~2ms */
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
    /* 启动即刻水合已启用模组（在启动屏淡出前完成挂载，避免首屏闪烁原生皮肤） */
    hydrateActiveMods();
}
