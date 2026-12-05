/* ============================================================
 * ui/shortcutGuide.js — 全局快捷键速查指南（按 ? 呼出 / 更多菜单入口）
 *
 * 惰性挂载：首次打开时才创建 DOM，零启动成本；实时读取用户自定义快捷键配置
 * （infrastructure/state.js appSettings.shortcuts），并展示工作区与交互手势速查。
 * ============================================================ */
import { state } from '../infrastructure/state.js';
import { translatePhrase } from '../core/i18n.js';
import { esc } from '../utils/formatters.js';
import { logCatch } from '../services/log.js';

const TAG = 'shortcutGuide';
const OVERLAY_ID = 'ariaShortcutGuideOverlay';

/** @param {string} zh */
function tx(zh) {
    try { return translatePhrase(zh); } catch (e) { logCatch(TAG, e); return zh; }
}

/** @param {string} rawKey */
function formatKeycap(rawKey) {
    if (rawKey === ' ') return 'Space';
    const k = String(rawKey || '').trim();
    if (!k) return '—';
    /** @type {Record<string, string>} */
    const map = {
        ArrowLeft: '←',
        ArrowRight: '→',
        ArrowUp: '↑',
        ArrowDown: '↓',
        Escape: 'Esc',
    };
    return map[k] || (k.length === 1 ? k.toUpperCase() : k);
}

/**
 * 生成当前生效的快捷键分组数据（可单测）。
 * @param {Record<string, string>} [shortcuts]
 */
export function buildShortcutGuideGroups(shortcuts) {
    const sc = shortcuts || (state.appSettings && state.appSettings.shortcuts) || {};
    return [
        {
            title: '播放与音量',
            items: [
                { keys: [formatKeycap(sc.playPause || ' ')], desc: '播放 / 暂停' },
                { keys: [formatKeycap(sc.prev || 'ArrowLeft'), formatKeycap(sc.next || 'ArrowRight')], desc: '上一首 / 下一首' },
                { keys: ['Ctrl', '← / →'], desc: '快退 / 快进' },
                { keys: [formatKeycap(sc.volumeUp || 'ArrowUp'), formatKeycap(sc.volumeDown || 'ArrowDown')], desc: '音量增减（长按连续）' },
                { keys: ['Shift', '↑ / ↓'], desc: '精细调节音量（±1%）' },
                { keys: ['滚轮'], desc: '悬停底栏音量区单手微调（±5%）' },
            ],
        },
        {
            title: '工作区与导航',
            items: [
                { keys: ['Ctrl', 'K'], desc: '聚焦顶部全局搜索框' },
                { keys: ['Alt', '1 – 6'], desc: '舞台 / 日推 / 歌单 / 收藏 / 搜索 / 设置' },
                { keys: ['Alt', '← / →'], desc: '页面历史后退 / 前进（支持鼠标侧键）' },
                { keys: ['Esc'], desc: '逐层关闭弹窗或返回主舞台' },
                { keys: ['?'], desc: '打开 / 关闭本快捷键指南' },
            ],
        },
        {
            title: '歌词与收藏',
            items: [
                { keys: [formatKeycap(sc.favorite || 'f')], desc: '收藏 / 取消收藏当前歌曲' },
                { keys: [formatKeycap(sc.toggleLyrics || 'l')], desc: '显示 / 隐藏主界面歌词' },
                { keys: [formatKeycap(sc.more || 'm')], desc: '打开舞台「更多」功能菜单' },
                { keys: ['悬停进度条'], desc: '实时预览该时间点对应歌词句' },
                { keys: ['滚轮歌词'], desc: '自由浏览并一键「回到当前句」' },
            ],
        },
    ];
}

/** @type {HTMLElement | null} */
let _overlay = null;

function ensureOverlay() {
    if (typeof document === 'undefined' || !document.body) return null;
    if (_overlay && document.body.contains(_overlay)) return _overlay;
    const ov = document.createElement('div');
    ov.id = OVERLAY_ID;
    ov.className = 'aria-scguide-overlay';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-labelledby', 'ariaScGuideTitle');
    ov.addEventListener('click', (e) => {
        if (e.target === ov) closeShortcutGuide();
    });
    document.body.appendChild(ov);
    _overlay = ov;
    return ov;
}

/** @param {HTMLElement} ov */
function renderContent(ov) {
    const groups = buildShortcutGuideGroups();
    const groupsHtml = groups.map((g) => `
        <section class="aria-scguide-group">
            <h3 class="aria-scguide-group-title">${esc(tx(g.title))}</h3>
            <div class="aria-scguide-list">
                ${g.items.map((it) => `
                    <div class="aria-scguide-row">
                        <span class="aria-scguide-desc">${esc(tx(it.desc))}</span>
                        <span class="aria-scguide-keys">${it.keys.map((k) => `<kbd class="aria-scguide-kbd">${esc(tx(k))}</kbd>`).join('<span class="aria-scguide-plus">+</span>')}</span>
                    </div>
                `).join('')}
            </div>
        </section>
    `).join('');

    ov.innerHTML = `
        <div class="aria-scguide-modal">
            <div class="aria-scguide-header">
                <div class="aria-scguide-title-wrap">
                    <span class="aria-scguide-ico" aria-hidden="true">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="3"></rect><line x1="6" y1="9" x2="6.01" y2="9"></line><line x1="10" y1="9" x2="10.01" y2="9"></line><line x1="14" y1="9" x2="14.01" y2="9"></line><line x1="18" y1="9" x2="18.01" y2="9"></line><line x1="6" y1="13" x2="6.01" y2="13"></line><line x1="10" y1="13" x2="14" y2="13"></line><line x1="18" y1="13" x2="18.01" y2="13"></line><line x1="8" y1="16" x2="16" y2="16"></line></svg>
                    </span>
                    <h2 id="ariaScGuideTitle" class="aria-scguide-title">${esc(tx('快捷键指南'))}</h2>
                </div>
                <button type="button" class="aria-scguide-close" id="ariaScGuideCloseBtn" aria-label="${esc(tx('关闭'))}" title="${esc(tx('关闭'))}">&times;</button>
            </div>
            <div class="aria-scguide-grid">${groupsHtml}</div>
            <div class="aria-scguide-foot">${esc(tx('在「设置 → 快捷键」中可自定义播放相关按键'))}</div>
        </div>
    `;
    const closeBtn = ov.querySelector('#ariaScGuideCloseBtn');
    closeBtn?.addEventListener('click', closeShortcutGuide);
}

export function isShortcutGuideOpen() {
    return Boolean(_overlay && _overlay.classList.contains('visible'));
}

export function openShortcutGuide() {
    const ov = ensureOverlay();
    if (!ov) return;
    renderContent(ov);
    ov.classList.add('visible');
}

export function closeShortcutGuide() {
    if (_overlay) _overlay.classList.remove('visible');
}

export function toggleShortcutGuide() {
    if (isShortcutGuideOpen()) closeShortcutGuide();
    else openShortcutGuide();
}
