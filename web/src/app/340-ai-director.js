/* ============================================================
 * app/340-ai-director.js — Aria AI 全域歌词导演运行时与控制面板卡片
 *
 * 衍生自 MIT 许可的 all-mode-director (Copyright (c) 2026 pomepii / wittyfunn)
 * 与 duoduo1232/lyric-ai-director；按 Aria 全部 23 种内置视觉模式与模组扩展
 * 完整适配，零循环依赖，通过 Aria.aiDirector 供右侧「样式」面板与命令调用。
 * ============================================================ */
import Aria from './000-aria-ns.js';
import { audio } from './20-lyrics-render.js';
import { aiThemeCache } from './40-playback-state.js';
import { setHint } from './120-search-results.js';
import { saveSettings } from './180-boot-config.js';
import { applyModeSettings } from './190-settings-fontsize.js';
import { APPEARANCE_MODES } from '../config/appearanceSchema.js';
import { getActiveAudio, registerAudioListener } from '../core/dualDeck.js';
import { createDirectorEngine } from '../core/director/directorEngine.js';
import {
    DIRECTOR_PROVIDERS,
    callDirectorJson,
    resolveEndpointConfig,
    testDirectorConnection,
} from '../core/director/llmClient.js';
import { songKeyOf } from '../core/director/songContext.js';
import { createDirectorStore } from '../core/director/store.js';
import { tasteSummary } from '../core/director/taste.js';
import { translatePhrase } from '../core/i18n.js';
import { commands } from '../core/playback/commands.js';
import { makeTrackScopeKey, studioPresetStore } from '../core/studio/presetStore.js';
import { state } from '../infrastructure/state.js';
import { logCatch } from '../services/log.js';
import { esc } from '../utils/formatters.js';

const TAG = 'aiDirector';

/** @param {string} zh */
function tx(zh) {
    try { return translatePhrase(zh); } catch (e) { logCatch(TAG, e); return zh; }
}

const PHASE_LABELS = Object.freeze({
    idle: '待命',
    profiling: '认识新模组…',
    briefing: '分析歌曲…',
    deciding: '导演选模…',
    waiting_gap: '等待歌词空隙',
    applied: '已应用',
    skipped: '已跳过',
    error: '调用失败',
});

const THINKING_OPTIONS = Object.freeze([
    { value: 'auto', label: '自动' },
    { value: 'thinking', label: 'thinking 禁用' },
    { value: 'enable_thinking', label: 'enable_thinking 关闭' },
    { value: 'reasoning_effort', label: 'reasoning_effort=low' },
    { value: 'none', label: '不发送' },
]);

const ICON_CHEVRON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 6 8 10 12 6"/></svg>';
const MODAL_ID = 'a4DirectorSettingsOverlay';

const store = createDirectorStore();
let lastDirectedKey = '';
let triggerTimer = 0;
let detailsOpen = false;
let testStatus = '';
let testOk = false;

function getAppSettings() {
    return /** @type {any} */ (globalThis).appSettings || null;
}

function getCurrentSong() {
    return state.currentSongData || /** @type {any} */ (globalThis).currentSongData || null;
}

function getAvailableModes() {
    const map = new Map();
    for (const m of APPEARANCE_MODES) map.set(m.id, { id: m.id, label: m.label });
    if (typeof document !== 'undefined') {
        document.querySelectorAll('#viewModeOverlay .view-mode-card[data-mode]').forEach((el) => {
            const id = el.getAttribute('data-mode') || '';
            if (!id || id === 'abyss' || id === 'exposure' || map.has(id)) return;
            const titleEl = el.querySelector('.view-mode-name, .view-mode-title, h4, span');
            map.set(id, { id, label: (titleEl?.textContent || id).trim() });
        });
    }
    return Array.from(map.values());
}

function getEndpoint() {
    return resolveEndpointConfig(store.getConfig(), getAppSettings()?.ai);
}

function hasTrackOverride(song) {
    try {
        const key = makeTrackScopeKey(song);
        if (!key || !studioPresetStore.listBindings) return false;
        const bindings = studioPresetStore.listBindings();
        return Array.isArray(bindings) && bindings.some((b) => b.scopeType === 'track' && b.scopeKey === key);
    } catch (e) {
        logCatch(TAG, e);
        return false;
    }
}

function notifyUi() {
    try {
        if (typeof Aria.stagePanel?.refresh === 'function') Aria.stagePanel.refresh();
    } catch (e) {
        logCatch(TAG, e);
    }
}

const engine = createDirectorEngine({
    store,
    getModes: getAvailableModes,
    getCurrentSong,
    getCurrentLyrics: () => state.lyrics || /** @type {any} */ (globalThis).lyrics || [],
    getChorusSegments: () => {
        const g = /** @type {any} */ (globalThis);
        if (Array.isArray(g.fullChorusSegments) && g.fullChorusSegments.length) return g.fullChorusSegments;
        return Array.isArray(g.currentChorusSegments) ? g.currentChorusSegments : [];
    },
    getDuration: () => {
        const el = getActiveAudio() || audio;
        const d = Number(el?.duration);
        if (Number.isFinite(d) && d > 0) return d;
        const s = getCurrentSong();
        return Number(s?.duration || s?.interval || 0);
    },
    getPosition: () => {
        const el = getActiveAudio() || audio;
        return Number(el?.currentTime) || 0;
    },
    getCurrentMode: () => String(/** @type {any} */ (globalThis).currentViewMode || 'cover'),
    getCurrentParams: (modeId) => {
        const ms = getAppSettings()?.modeSettings?.[modeId];
        return (ms && typeof ms === 'object') ? ms : {};
    },
    getCurrentPulse: () => {
        const bg = getAppSettings()?.background || {};
        return {
            bgAudioPulse: bg.bgAudioPulse !== false,
            bgAudioPulseStrength: Number.isFinite(Number(bg.bgAudioPulseStrength)) ? Number(bg.bgAudioPulseStrength) : 60,
        };
    },
    getThemeInfo: () => {
        try {
            const s = getCurrentSong();
            const k = songKeyOf(s) || '';
            const hit = (aiThemeCache && k && aiThemeCache[k]) || null;
            if (!hit) return null;
            return { name: hit.themeName || hit.mood || '', description: hit.description || hit.reason || '' };
        } catch (e) {
            logCatch(TAG, e);
            return null;
        }
    },
    hasTrackOverride,
    applyDecision: ({ mode, params, pulse }) => {
        const cfg = getAppSettings();
        if (cfg) {
            if (!cfg.modeSettings) cfg.modeSettings = {};
            if (params && Object.keys(params).length) {
                cfg.modeSettings[mode] = { ...(cfg.modeSettings[mode] || {}), ...params };
            }
            if (pulse) {
                if (!cfg.background) cfg.background = {};
                cfg.background.bgAudioPulse = Boolean(pulse.bgAudioPulse);
                if (Number.isFinite(Number(pulse.bgAudioPulseStrength))) {
                    cfg.background.bgAudioPulseStrength = Number(pulse.bgAudioPulseStrength);
                }
                try { Aria.energyMotion?.syncBgPulse?.(); } catch (e) { logCatch(TAG, e); }
            }
        }
        try { commands.playback.setMode(mode); } catch (e) { logCatch(TAG, e); }
        try { applyModeSettings(mode); } catch (e) { logCatch(TAG, e); }
        try { saveSettings(); } catch (e) { logCatch(TAG, e); }
    },
    callJson: async ({ system, user, temperature, compat, signal }) => {
        const endpoint = getEndpoint();
        return callDirectorJson({ endpoint, system, user, temperature, compat, signal });
    },
    compatKey: () => {
        const ep = getEndpoint();
        return `${ep.format}:${ep.baseUrl}:${ep.model}`;
    },
    onChange: () => notifyUi(),
});

function scheduleAutoDirect() {
    if (!store.getConfig().enabled) return;
    const song = getCurrentSong();
    const key = songKeyOf(song);
    if (!key || key === lastDirectedKey) return;
    if (triggerTimer) clearTimeout(triggerTimer);
    triggerTimer = window.setTimeout(() => {
        triggerTimer = 0;
        const liveSong = getCurrentSong();
        const liveKey = songKeyOf(liveSong);
        if (!liveKey || liveKey === lastDirectedKey) return;
        lastDirectedKey = liveKey;
        void engine.directCurrentSong({ manual: false });
        // 4s 后预热队列下一首
        window.setTimeout(() => {
            try {
                const tracks = commands.queue.getTracks();
                const idx = Number(state.currentTrackIndex);
                if (Array.isArray(tracks) && idx >= 0 && idx + 1 < tracks.length) {
                    void engine.prefetchSong(tracks[idx + 1]);
                }
            } catch (e) {
                logCatch(TAG, e);
            }
        }, 4000);
    }, 1200);
}

function renderAxesBars(visual) {
    if (!visual || typeof visual !== 'object') return '';
    const items = [
        ['motion', '运动'],
        ['density', '密度'],
        ['warmth', '温度'],
        ['space', '纵深'],
        ['story', '叙事'],
    ];
    return `<div class="a4-dir-axes">${items.map(([k, zh]) => {
        const pct = Math.round(Math.min(1, Math.max(0, Number(visual[k]) || 0)) * 100);
        return `<div class="a4-dir-axis"><span>${esc(tx(zh))}</span><div class="a4-dir-axis-track"><i style="width:${pct}%"></i></div><b>${pct}</b></div>`;
    }).join('')}</div>`;
}

function renderDirectorOptionsHtml(cfg) {
    return [
        ['autoTune', '自动微调模式参数'],
        ['controlPulse', '协同控制背景律动'],
        ['switchInGapOnly', '仅在歌词空隙切换'],
        ['prefetchNext', '提前准备下一首'],
        ['autoProfileMods', '自动认识新装模组'],
        ['respectManualOverride', '尊重本曲专属样式'],
    ].map(([k, zh]) => `
        <label class="a4-dir-check"><input type="checkbox" data-a4-dir-cfg="${esc(k)}"${cfg[k] ? ' checked' : ''} /><span class="a4-dir-check-box" aria-hidden="true"></span><span>${esc(tx(zh))}</span></label>
    `).join('');
}

function getEndpointSummary(ep) {
    const modeTag = ep.source === 'custom' ? tx('独立接口') : tx('跟随全局 AI 设置');
    return ep.model ? `${modeTag} · ${ep.model}` : `${modeTag} · ${tx('未配置模型')}`;
}

function renderCardHtml() {
    const s = engine.getState();
    const cfg = s.config;
    const ep = getEndpoint();
    const labelOf = s.labelOf;
    const phaseLabel = PHASE_LABELS[s.phase] || s.phase;
    const busy = s.phase === 'profiling' || s.phase === 'briefing' || s.phase === 'deciding';
    const hasPlan = Boolean(s.plan && s.plan.mode);
    const hasPending = Boolean(s.pendingPlan && s.pendingPlan.mode);
    const brief = s.brief;
    const ts = tasteSummary(s.taste);
    const epText = getEndpointSummary(ep);
    const totalTok = (s.usage.input || 0) + (s.usage.output || 0);

    const topCands = Array.isArray(s.ranked) && s.ranked.length
        ? `<div class="a4-dir-cands">${s.ranked.slice(0, 5).map((c) => `
            <button type="button" class="a4-pill${s.plan?.mode === c.id ? ' active' : ''}" data-a4-dir-pick="${esc(c.id)}" title="${esc(c.why || '')}">
                ${esc(labelOf(c.id))} <small>${esc(Number(c.score).toFixed(2))}</small>
            </button>`).join('')}</div>`
        : '';

    return `
        <div class="a4-card a4-director-card" id="a4DirectorCard">
            <div class="a4-card-head">
                <div>
                    <div class="a4-card-title">${esc(tx('AI 全域导演'))} <span class="a4-dir-badge is-${esc(s.phase)}">${esc(tx(phaseLabel))}</span></div>
                    <div class="a4-card-sub">${esc(epText)}</div>
                </div>
                <button type="button" class="a4-pill${cfg.enabled ? ' primary' : ''}" data-a4-dir-toggle="enabled">${esc(cfg.enabled ? tx('已开启') : tx('已关闭'))}</button>
            </div>

            <div class="a4-pill-row">
                <button type="button" class="a4-pill primary" data-a4-dir-act="direct"${busy ? ' disabled' : ''}>${esc(tx('导演本曲'))}</button>
                <button type="button" class="a4-pill" data-a4-dir-act="reroll"${busy ? ' disabled' : ''}>${esc(tx('重选'))}</button>
                <button type="button" class="a4-pill" data-a4-dir-act="retune"${busy ? ' disabled' : ''}>${esc(tx('调参'))}</button>
                ${hasPending ? `<button type="button" class="a4-pill primary" data-a4-dir-act="apply-now">${esc(tx('立即应用'))}</button>` : ''}
                ${s.originalSnapshot ? `<button type="button" class="a4-pill" data-a4-dir-act="restore">${esc(tx('还原'))}</button>` : ''}
                ${hasPlan ? `
                    <button type="button" class="a4-pill${s.feedback === 'up' ? ' active' : ''}" data-a4-dir-act="up" title="${esc(tx('认可这次选模'))}">👍</button>
                    <button type="button" class="a4-pill${s.feedback === 'down' ? ' active' : ''}" data-a4-dir-act="down" title="${esc(tx('不太适合'))}">👎</button>
                ` : ''}
            </div>

            ${s.error ? `<div class="a4-dir-error">${esc(s.error)}</div>` : ''}

            ${hasPlan || hasPending ? `
                <div class="a4-dir-plan">
                    <div class="a4-dir-plan-head">
                        <strong>${esc(labelOf((s.pendingPlan || s.plan).mode))}</strong>
                        ${(s.pendingPlan || s.plan).fromMemory ? `<span class="a4-dir-tag">${esc(tx('记忆复用'))}</span>` : ''}
                        ${hasPending ? `<span class="a4-dir-tag">${esc(tx('待空隙切换'))}</span>` : ''}
                    </div>
                    ${(s.pendingPlan || s.plan).reason ? `<div class="a4-dir-reason">${esc((s.pendingPlan || s.plan).reason)}</div>` : ''}
                </div>
            ` : ''}

            ${brief ? `
                <div class="a4-dir-brief">
                    ${brief.summary ? `<div class="a4-dir-summary">${esc(brief.summary)}</div>` : ''}
                    ${Array.isArray(brief.tags) && brief.tags.length ? `<div class="a4-dir-tags">${brief.tags.map((tg) => `<span>${esc(tg)}</span>`).join('')}</div>` : ''}
                    ${renderAxesBars(brief.visual)}
                </div>
            ` : ''}

            ${topCands}

            <div class="a4-accordion a4-dir-accordion${detailsOpen ? ' is-open' : ''}">
                <button type="button" class="a4-accordion-trigger" aria-expanded="${detailsOpen ? 'true' : 'false'}" aria-controls="a4DirSettingsBody">
                    <span>${esc(tx('导演设置与记忆'))}（${esc(String(s.songCount))} ${esc(tx('首'))} · ${esc(String(totalTok))} tok）</span>
                    <span class="a4-accordion-chev" aria-hidden="true">${ICON_CHEVRON}</span>
                </button>
                <div class="a4-accordion-body" id="a4DirSettingsBody">
                    <div class="a4-accordion-inner">
                        <div class="a4-dir-body-pad">
                            <div class="a4-dir-opts">${renderDirectorOptionsHtml(cfg)}</div>

                            <div class="a4-dir-ep-summary">
                                <span class="a4-dir-ep-summary-text">${esc(epText)}</span>
                                <button type="button" class="a4-pill" data-a4-dir-act="open-settings">${esc(tx('接口与高级设置'))}</button>
                            </div>

                            ${(ts.liked.length || ts.disliked.length) ? `
                                <div class="a4-dir-taste">
                                    ${ts.liked.length ? `<div>${esc(tx('偏好'))}：${esc(ts.liked.map((x) => `${labelOf(x.mode)}(+${x.value})`).join('、'))}</div>` : ''}
                                    ${ts.disliked.length ? `<div>${esc(tx('回避'))}：${esc(ts.disliked.map((x) => `${labelOf(x.mode)}(${x.value})`).join('、'))}</div>` : ''}
                                </div>
                            ` : ''}

                            <div class="a4-pill-row">
                                <button type="button" class="a4-pill" data-a4-dir-act="export">${esc(tx('导出记忆'))}</button>
                                <button type="button" class="a4-pill" data-a4-dir-act="import">${esc(tx('导入记忆'))}</button>
                                <button type="button" class="a4-pill" data-a4-dir-act="clear-song">${esc(tx('遗忘本曲'))}</button>
                                <button type="button" class="a4-pill" data-a4-dir-act="reset-usage">${esc(tx('重置用量'))}</button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;
}

function renderDirectorSettingsModalHtml() {
    const s = engine.getState();
    const cfg = s.config;
    const ep = getEndpoint();
    const globalEp = resolveEndpointConfig({ ...cfg, useCustomEndpoint: false }, getAppSettings()?.ai);
    const provOpts = Object.entries(DIRECTOR_PROVIDERS).map(([id, p]) => (
        `<option value="${esc(id)}"${cfg.customProvider === id ? ' selected' : ''}>${esc(p.label)}</option>`
    )).join('');
    const thinkOpts = THINKING_OPTIONS.map((o) => (
        `<option value="${esc(o.value)}"${cfg.thinkingMethod === o.value ? ' selected' : ''}>${esc(tx(o.label))}</option>`
    )).join('');
    const epText = getEndpointSummary(ep);
    const globalText = `${globalEp.provider || 'openai'} · ${globalEp.model || tx('未配置模型')}`;

    return `
        <div class="a4-dir-modal" role="dialog" aria-modal="true" aria-label="${esc(tx('AI 全域导演设置'))}">
            <div class="a4-dir-modal-head">
                <div>
                    <h3 class="a4-dir-modal-title">${esc(tx('AI 全域导演设置'))}</h3>
                    <p class="a4-dir-modal-sub">${esc(tx('默认复用全局 AI 设置中的接口与模型，也可在此单独覆盖。'))}</p>
                </div>
                <button type="button" class="a4-dir-modal-close" data-a4-dir-modal-close aria-label="${esc(tx('关闭'))}">
                    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><line x1="4" y1="4" x2="12" y2="12"/><line x1="12" y1="4" x2="4" y2="12"/></svg>
                </button>
            </div>

            <div class="a4-dir-modal-body">
                <div class="a4-dir-modal-sec">
                    <div class="a4-dir-modal-label-row">
                        <span class="a4-dir-modal-sec-title">${esc(tx('当前生效'))}</span>
                        <span class="a4-mini-tag${ep.source === 'custom' ? ' is-accent' : ''}">${esc(epText)}</span>
                    </div>
                    <div class="a4-pill-row a4-dir-source-switch">
                        <button type="button" class="a4-pill${!cfg.useCustomEndpoint ? ' active' : ''}" data-a4-dir-source="global">${esc(tx('跟随全局 AI 设置'))}</button>
                        <button type="button" class="a4-pill${cfg.useCustomEndpoint ? ' active' : ''}" data-a4-dir-source="custom">${esc(tx('使用独立 AI 接口'))}</button>
                    </div>
                    ${!cfg.useCustomEndpoint ? `
                        <div class="a4-dir-global-hint">
                            <span>${esc(globalText)}</span>
                            <button type="button" class="a4-pill" data-a4-dir-act="go-global-ai">${esc(tx('前往全局 AI 设置'))}</button>
                        </div>
                    ` : ''}
                    <div class="a4-accordion a4-dir-ep-accordion${cfg.useCustomEndpoint ? ' is-open' : ''}">
                        <div class="a4-accordion-body">
                            <div class="a4-accordion-inner">
                                <div class="a4-dir-ep">
                                    <div class="a4-dir-field">
                                        <label>${esc(tx('供应商'))}</label>
                                        <select class="a4-select" data-a4-dir-field="customProvider">${provOpts}</select>
                                    </div>
                                    <div class="a4-dir-field">
                                        <label>${esc(tx('接口地址'))}</label>
                                        <input type="text" class="a4-input" data-a4-dir-field="customBaseUrl" placeholder="${esc(tx('接口地址（可留空用预设）'))}" value="${esc(cfg.customBaseUrl)}" />
                                    </div>
                                    <div class="a4-dir-field">
                                        <label>${esc(tx('模型名'))}</label>
                                        <input type="text" class="a4-input" data-a4-dir-field="customModel" placeholder="${esc(tx('模型名（如 deepseek-chat）'))}" value="${esc(cfg.customModel)}" />
                                    </div>
                                    <div class="a4-dir-field">
                                        <label>API Key</label>
                                        <input type="password" class="a4-input" data-a4-dir-field="customApiKey" placeholder="${esc(tx('API Key（本机 Ollama 可留空）'))}" value="${esc(cfg.customApiKey)}" autocomplete="off" />
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="a4-dir-modal-sec">
                    <div class="a4-dir-think-row">
                        <span class="a4-ctrl-label">${esc(tx('思考控制'))}</span>
                        <select class="a4-select" data-a4-dir-field="thinkingMethod">${thinkOpts}</select>
                        <button type="button" class="a4-pill" data-a4-dir-act="test">${esc(tx('测试连接'))}</button>
                    </div>
                    ${testStatus ? `<div class="a4-dir-test${testOk ? ' ok' : ' err'}">${esc(testStatus)}</div>` : ''}
                </div>

                <div class="a4-dir-modal-sec">
                    <div class="a4-dir-opts">${renderDirectorOptionsHtml(cfg)}</div>
                </div>
            </div>

            <div class="a4-dir-modal-foot">
                <button type="button" class="a4-pill" data-a4-dir-act="go-global-ai">${esc(tx('前往全局 AI 设置'))}</button>
                <button type="button" class="a4-pill primary" data-a4-dir-modal-close>${esc(tx('完成'))}</button>
            </div>
        </div>
    `;
}

function closeDirectorSettings() {
    const ov = document.getElementById(MODAL_ID);
    if (!ov) return;
    ov.classList.remove('visible');
}

function renderDirectorSettingsModal(ov) {
    ov.innerHTML = renderDirectorSettingsModalHtml();
    try { Aria.stagePanel?.enhanceSelects?.(ov); } catch (e) { logCatch(TAG, e); }
    bindCommonDirectorEvents(ov);

    ov.querySelectorAll('[data-a4-dir-modal-close]').forEach((btn) => {
        btn.addEventListener('click', () => closeDirectorSettings());
    });
    ov.querySelectorAll('[data-a4-dir-source]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const nextCustom = btn.getAttribute('data-a4-dir-source') === 'custom';
            if (Boolean(store.getConfig().useCustomEndpoint) === nextCustom) return;
            store.setConfig({ useCustomEndpoint: nextCustom });
            testStatus = '';
            notifyUi();
            // 原地切换折叠态，让自定义表单平滑展开/收起
            const acc = ov.querySelector('.a4-dir-ep-accordion');
            ov.querySelectorAll('[data-a4-dir-source]').forEach((b) => {
                b.classList.toggle('active', (b.getAttribute('data-a4-dir-source') === 'custom') === nextCustom);
            });
            const ep = getEndpoint();
            const tag = ov.querySelector('.a4-dir-modal-label-row .a4-mini-tag');
            if (tag) {
                tag.textContent = getEndpointSummary(ep);
                tag.classList.toggle('is-accent', ep.source === 'custom');
            }
            if (acc) acc.classList.toggle('is-open', nextCustom);
            if (!nextCustom) {
                renderDirectorSettingsModal(ov);
            } else {
                const hint = ov.querySelector('.a4-dir-global-hint');
                if (hint) hint.remove();
            }
        });
    });
}

function openDirectorSettings() {
    if (typeof document === 'undefined' || !document.body) return;
    let ov = document.getElementById(MODAL_ID);
    if (!ov) {
        ov = document.createElement('div');
        ov.id = MODAL_ID;
        ov.className = 'search-overlay a4-dir-modal-overlay';
        ov.addEventListener('click', (e) => {
            if (e.target === ov) closeDirectorSettings();
        });
        window.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && ov.classList.contains('visible')) {
                if (document.querySelector('.a4-dd-menu.is-open')) return;
                e.preventDefault();
                e.stopImmediatePropagation();
                closeDirectorSettings();
            }
        }, true);
        document.body.appendChild(ov);
    }
    renderDirectorSettingsModal(ov);
    void ov.offsetWidth;
    ov.classList.add('visible');
}

function syncOpenModalIfVisible() {
    const ov = document.getElementById(MODAL_ID);
    if (ov && ov.classList.contains('visible')) {
        renderDirectorSettingsModal(ov);
    }
}

function bindCommonDirectorEvents(scope) {
    scope.querySelectorAll('[data-a4-dir-cfg]').forEach((chk) => {
        chk.addEventListener('change', () => {
            const key = chk.getAttribute('data-a4-dir-cfg');
            if (!key) return;
            store.setConfig({ [key]: Boolean(/** @type {HTMLInputElement} */ (chk).checked) });
            notifyUi();
            // 同步弹窗内与侧栏卡片的复选框状态，不触发整块重绘打断过渡
            const val = Boolean(/** @type {HTMLInputElement} */ (chk).checked);
            document.querySelectorAll(`[data-a4-dir-cfg="${key}"]`).forEach((el) => {
                if (el !== chk) /** @type {HTMLInputElement} */ (el).checked = val;
            });
        });
    });

    scope.querySelectorAll('[data-a4-dir-field]').forEach((el) => {
        const key = el.getAttribute('data-a4-dir-field');
        if (!key) return;
        const evt = el.tagName === 'SELECT' ? 'change' : 'input';
        el.addEventListener(evt, () => {
            const val = /** @type {HTMLInputElement|HTMLSelectElement} */ (el).value;
            store.setConfig({ [key]: val });
            if (key === 'customProvider') {
                syncOpenModalIfVisible();
                notifyUi();
            } else if (key === 'customModel') {
                const ep = getEndpoint();
                const tag = document.querySelector(`#${MODAL_ID} .a4-dir-modal-label-row .a4-mini-tag`);
                if (tag) tag.textContent = getEndpointSummary(ep);
                const sub = document.querySelector('#a4DirectorCard .a4-card-sub');
                if (sub) sub.textContent = getEndpointSummary(ep);
                const sumTxt = document.querySelector('#a4DirectorCard .a4-dir-ep-summary-text');
                if (sumTxt) sumTxt.textContent = getEndpointSummary(ep);
            }
        });
    });

    scope.querySelectorAll('[data-a4-dir-act]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const act = btn.getAttribute('data-a4-dir-act');
            if (act === 'open-settings') { openDirectorSettings(); return; }
            if (act === 'go-global-ai') {
                closeDirectorSettings();
                try { Aria.stagePanel?.close?.(); } catch (e) { logCatch(TAG, e); }
                commands.nav.go('settings');
                setTimeout(() => {
                    if (typeof /** @type {any} */ (window).switchSettingsTab === 'function') {
                        /** @type {any} */ (window).switchSettingsTab('ai');
                    }
                }, 80);
                return;
            }
            if (act === 'direct') { void engine.directCurrentSong({ manual: true, immediate: false }); return; }
            if (act === 'reroll') { engine.reroll(); return; }
            if (act === 'retune') { void engine.retuneCurrentMode(); return; }
            if (act === 'apply-now') { engine.applyNow(); return; }
            if (act === 'restore') { engine.restoreOriginal(); return; }
            if (act === 'up') { engine.rate('up'); setHint(tx('已记录偏好')); return; }
            if (act === 'down') { engine.rate('down'); setHint(tx('已记录回避偏好')); return; }
            if (act === 'clear-song') { engine.clearSongMemory(); setHint(tx('已清除本曲导演记忆')); return; }
            if (act === 'reset-usage') { store.resetUsage(); notifyUi(); return; }
            if (act === 'test') {
                testStatus = tx('测试中…');
                testOk = false;
                syncOpenModalIfVisible();
                notifyUi();
                try {
                    const ep = getEndpoint();
                    const res = await testDirectorConnection({ endpoint: ep, compat: store.getCompat(`${ep.format}:${ep.baseUrl}:${ep.model}`) });
                    testOk = true;
                    testStatus = `${tx('连接成功')}（${res.ms}ms${res.word ? ` · ${res.word}` : ''}）`;
                } catch (err) {
                    testOk = false;
                    testStatus = err?.message || tx('连接失败');
                }
                syncOpenModalIfVisible();
                notifyUi();
                return;
            }
            if (act === 'export') {
                try {
                    const blob = new Blob([JSON.stringify(store.exportData(), null, 2)], { type: 'application/json' });
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(blob);
                    a.download = `aria-ai-director-${new Date().toISOString().slice(0, 10)}.json`;
                    a.click();
                    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
                    setHint(tx('已导出导演记忆'));
                } catch (e) {
                    logCatch(TAG, e);
                }
                return;
            }
            if (act === 'import') {
                const inp = document.createElement('input');
                inp.type = 'file';
                inp.accept = '.json,application/json';
                inp.onchange = async () => {
                    const f = inp.files?.[0];
                    if (!f) return;
                    try {
                        const raw = JSON.parse(await f.text());
                        const r = store.importData(raw);
                        if (r.ok) setHint(`${tx('已导入记忆')}：${r.songs} ${tx('首')} / ${r.profiles} ${tx('画像')}`);
                        else setHint(r.error || tx('导入失败'));
                        notifyUi();
                    } catch (e) {
                        logCatch(TAG, e);
                        setHint(tx('记忆文件解析失败'));
                    }
                };
                inp.click();
            }
        });
    });
}

function bindCardEvents(root) {
    const card = root?.querySelector('#a4DirectorCard');
    if (!card) return;

    const acc = card.querySelector('.a4-dir-accordion');
    const trig = acc?.querySelector('.a4-accordion-trigger');
    trig?.addEventListener('click', () => {
        const next = !acc.classList.contains('is-open');
        detailsOpen = next;
        acc.classList.toggle('is-open', next);
        trig.setAttribute('aria-expanded', String(next));
    });

    card.querySelectorAll('[data-a4-dir-toggle]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const key = btn.getAttribute('data-a4-dir-toggle');
            if (!key) return;
            const cur = Boolean(store.getConfig()[key]);
            store.setConfig({ [key]: !cur });
            if (key === 'enabled' && !cur) {
                lastDirectedKey = '';
                scheduleAutoDirect();
            } else if (key === 'enabled' && cur) {
                engine.cancelPending();
            }
            notifyUi();
        });
    });

    card.querySelectorAll('[data-a4-dir-pick]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const mode = btn.getAttribute('data-a4-dir-pick') || '';
            if (!mode) return;
            try { commands.playback.setMode(mode); } catch (e) { logCatch(TAG, e); }
            engine.notifyManualModeChange(mode);
            notifyUi();
        });
    });

    bindCommonDirectorEvents(card);
}

function initAiDirector() {
    if (typeof document === 'undefined') return;
    registerAudioListener('play', () => scheduleAutoDirect());
    registerAudioListener('loadedmetadata', () => scheduleAutoDirect());
    document.addEventListener('click', (e) => {
        const card = /** @type {HTMLElement|null} */ (e.target)?.closest?.('#viewModeOverlay .view-mode-card[data-mode]');
        if (card) {
            const m = card.getAttribute('data-mode') || '';
            if (m) engine.notifyManualModeChange(m);
        }
    }, true);

    Aria.set('aiDirector', {
        engine,
        store,
        renderCardHtml,
        bindCardEvents,
        openSettings: openDirectorSettings,
        closeSettings: closeDirectorSettings,
        notifyManualMode: (mode) => engine.notifyManualModeChange(mode),
        directNow: (opts) => engine.directCurrentSong({ manual: true, ...(opts || {}) }),
        getState: () => engine.getState(),
    });
}

if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initAiDirector, { once: true });
    else initAiDirector();
}

export { initAiDirector };
