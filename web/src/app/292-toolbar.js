/* ============================================================
 * 292-toolbar.js — 可自定义界面控件（右上角工具栏）
 *
 * 需求：设置里能增删/排序右上角按钮；**被移除的按钮不许真的消失**，
 * 全部收进既有的「更多」菜单，点菜单条目 = 点那颗按钮本身。
 *
 * 三条硬规矩（都是这个功能容易做错就静默坏掉的地方）：
 *  1. 只 reorder 不重建。所有按钮都是**别的分片**绑好监听器的现有节点，
 *     一律 insertBefore 挪位置；cloneNode / 重写 innerHTML 会把监听器丢掉
 *     ——没有报错，只是按钮按下去没反应。（克隆图标画进菜单条目是另一回事，
 *     那颗按钮本体永远留在工具条里，见 buildOverflowNode。）
 *  2. 隐藏的写法是 class + display:none，按钮**留在原父节点**。
 *     为什么不用「搬去另一个容器」：搬走的按钮仍在 Tab 序列里（键盘导航
 *     110 的簇选择器就是 .top-action-buttons），藏起来的按钮不该被选中；
 *     display:none 同时把它移出焦点序列和布局，且 insertBefore 的
 *     「目标位置已正确就不写」判定仍然成立。
 *  3. 幂等 apply：分片用 MutationObserver 盯着工具条（283/285/288 会在
 *     boot 之后挂按钮进来），所以 apply 自己触发的写入必须能在下一轮
 *     判定为「已经是对的」，否则观察器↔apply 自激。位置比较逐格做，
 *     完全一致时零 DOM 写入。刻意不用定时器轮询。
 *
 * 「更多」菜单有两面，**必须都挂**（2026-09-26 实测，AGENTS 约束 14/21）：
 *   · #moreBtn（播控列那颗）→ 80 分片的 showCtxMenu 动态菜单：cover 模式下
 *     唯一够得着的一面（此时 .bottom-control-bar 整条 display:none）。
 *   · #bottomMoreBtn → index.html 里那串静态 .more-item：歌词/PV/隧道等
 *     模式下 .player-controls-wrapper 整列隐藏，#moreBtn 够不着，只剩这面。
 * 两面各按自己的形状生成条目，数据源同一个 overflowControls()，
 * 不复制第二份清单。菜单条目里的按钮如果此刻不在 DOM 上，这条**不显示**
 * （显示一条点了没反应的死项比少一项更糟）。
 *
 * 状态：appSettings.interface.toolbar（AGENTS 约束 11——刻意不新增顶层键，
 * 180 的 loadSettings() 按固定键白名单重建 appSettings，只有 interface /
 * shortcuts 全量展开）。纯逻辑（registry / 净化 / 排序）在 core/toolbarLayout.js，
 * 由 tests/js/test_toolbar.js 覆盖。
 *
 * TODO（底栏，需求里明确低优先）：registry 已经带 bar 字段、apply/sanitize
 *   全是按 bar 参数化的，加底栏只差两件事：① 往 TOOLBAR_CONTROLS 里添
 *   { bar: 'bottom' } 的行并把 BARS 补上 '#bottomControlBar .bottom-controls-row'；
 *   ② 想清楚底栏自身的隐藏项该落在哪——cover 模式下整条底栏不可见，
 *   把按钮藏进「底栏的更多菜单」等于在默认模式下彻底没有入口，
 *   需要一条跨条目的兜底（例如底栏隐藏项一律并进 #ctxMenu 那面）。
 *   没做完不是因为接口不通，是这个兜底策略要先定。
 * ============================================================ */
import { logCatch, logWarn } from '../services/log.js';
import { registerSettingsHook } from '../core/settingsRegistry.js';
import { hideCtxMenu } from './80-context-menu.js';
import {
    TOOLBAR_BARS, controlsOfBar, controlGroupOf, defaultLayout,
    resolveChildIds,
} from '../core/toolbarLayout.js';

const TAG = 'toolbar';
const HIDDEN_CLASS = 'tb-ctl-hidden';
const ITEM_CLASS = 'tb-overflow-item';
/* 选中态的勾：内联 SVG（和 283/285 自己的 ICON 常量同一写法）。
   ★ 不要用 ✓ 这类 unicode 字符当图标：字体里没有就掉成豆腐块，且它跟着
     text 排版走、没法与图标线宽对齐，颜色也只能靠 color 猜。 */
const CHECK_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" '
    + 'stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M20 6 9 17l-5-5"></path></svg>';
const SUBMENU_FLAG = 'has-toolbar-items';
/* 工具条宿主：key 必须与 core/toolbarLayout.js 的 bar 名一致 */
const BARS = { top: '.top-action-buttons' };
/* 舞台右上角固定仅保留「桌面歌词」与「切换样式」，不再暴露「自定义工具栏」设置卡片
   （其余操作均由常驻左导轨与右下角舞台控制面板承载；专注模式下 #zenModeBtn 由 CSS 恢复）。 */
const SLIM_DEFAULT_VISIBLE = new Set(['desktopLyricsBtn', 'openViewModeBtn']);

function doc() { return typeof document !== 'undefined' ? document : null; }
function q(sel) { const d = doc(); return d && d.querySelector ? d.querySelector(sel) : null; }
function byId(id) { const d = doc(); return d && d.getElementById ? d.getElementById(id) : null; }

/* ==================== 固定精简布局（忽略历史 slimStageToolbar/stageToolbar/toolbar 覆写） ==================== */

function defaultSlimTopLayout() {
    const order = defaultLayout('top').order;
    return {
        order,
        hidden: order.filter(id => !SLIM_DEFAULT_VISIBLE.has(id)),
    };
}

function layoutFor(_bar) {
    return defaultSlimTopLayout();
}

function activeDefaultLayout(_bar) {
    return defaultSlimTopLayout();
}

function activeSanitizeLayout(_bar, _raw) {
    return defaultSlimTopLayout();
}

/* ==================== 工具条与按钮 ==================== */

function hostOf(bar) {
    const sel = BARS[bar];
    return sel ? q(sel) : null;
}

/** 当前真正在这条工具条里的子元素，键 = id（没有 id 的用哨兵键，只在本次 apply 内有意义）。
 *  ★ 必须按「是不是这个工具条的孩子」取，不能 getElementById：285 的双语按钮优先落底栏，
 *    getElementById 会把它从底栏拽到顶栏来。 */
function childrenOf(bar) {
    const host = hostOf(bar);
    const map = new Map();
    if (!host) return { host: null, map };
    Array.prototype.forEach.call(host.children, (el, i) => {
        map.set(el.id || '@' + i, el);
    });
    return { host, map };
}

/** 菜单/设置行里显示的名字：★ 必须取 aria-label，不要退回 data-tooltip。
 *  这两个字段在本仓有明确分工——data-tooltip 是「给人看的长说明」（会带
 *  「（跟播其它播放器）」「· 已开启（点击关闭）」这类从句），aria-label 是控件的短名。
 *  菜单条目按 tooltip 取名就会撑出一整行（2026-09-26 用户圈出的就是这条）。
 *  开关类按钮的「开没开」由 isOnOf() 画成选中态，不靠文案，所以短名不丢信息；
 *  长说明改成悬停时显示（见 buildOverflowNode 里那份 data-tooltip）。 */
function labelOf(el) {
    if (!el) return '';
    const short = (el.getAttribute('aria-label') || '').trim();
    if (short) return short;
    const tip = (el.getAttribute('data-tooltip') || el.getAttribute('title') || '').trim();
    return tip || el.id;
}

/** 这颗按钮此刻是不是「开着」。全仓没有统一的开关类，四颗各用一个（别再新增第五个）：
 *  npQuickToggle / sleepTimerBtn / readabilityBtn → `.on`（base.css:701 那颗高亮态）
 *  bilingualCycleBtn → `.is-active`（非默认排版）
 *  desktopLyricsBtn  → `.active-dl`
 *  readabilityBtn 另带 aria-pressed，作为程序化读法的第二判据。 */
function isOnOf(el) {
    if (!el || !el.classList) return false;
    return el.classList.contains('on') || el.classList.contains('is-active')
        || el.classList.contains('active-dl') || el.getAttribute('aria-pressed') === 'true';
}

/** 该出现的溢出条目：登记过 + 此刻在这条工具条里 + 已被隐藏。
 *  未登记的节点完全不在 registry 里 → 永远不会被隐藏 → 不会进这里。 */
function overflowControls(bar) {
    const { map } = childrenOf(bar);
    const layout = activeSanitizeLayout(bar, layoutFor(bar));
    const out = [];
    for (const id of layout.order) {
        if (!layout.hidden.includes(id)) continue;
        const el = map.get(id);
        if (!el) continue;
        out.push({ id, el, label: labelOf(el) });
    }
    return out;
}

/* ==================== 落地（apply） ==================== */

let _applying = false;

function applyBar(bar) {
    const { host, map } = childrenOf(bar);
    if (!host) return;                       /* lyrics.html / remote.html：整块缺席就静默不做 */
    const d = doc();
    if (bar === 'top' && d && d.body) d.body.classList.add('tb-managed');
    const layout = activeSanitizeLayout(bar, layoutFor(bar));
    const wanted = resolveChildIds(bar, layout, Array.from(map.keys())).map(k => map.get(k));

    /* 逐格比对：已经在位的一律不写，DOM 已符合期望时整趟零 mutation，
       观察器不会被自己的写入唤醒（约束 3 的幂等前提） */
    for (let i = 0; i < wanted.length; i++) {
        const el = wanted[i];
        if (!el || host.children[i] === el) continue;
        host.insertBefore(el, host.children[i] || null);
    }
    for (const [key, el] of map) {
        if (key.charAt(0) === '@') continue;             /* 哨兵键 = 未登记节点，不代理显隐 */
        if (!controlsOfBar(bar).some(c => c.id === key)) continue;
        el.classList.toggle(HIDDEN_CLASS, layout.hidden.includes(key));
        const grp = controlGroupOf(key);
        if (grp && el.dataset.tbGroup !== grp) el.dataset.tbGroup = grp;
    }
    /* 按真实可见子元素序打组间分隔线：第一个可见项及同组不画，跨组首位才标 .tb-group-start */
    let prevGrp = '';
    for (let i = 0; i < host.children.length; i++) {
        const el = host.children[i];
        const visible = !el.classList.contains(HIDDEN_CLASS);
        const grp = el.dataset?.tbGroup || controlGroupOf(el.id) || '';
        const isGroupStart = Boolean(visible && grp && prevGrp && grp !== prevGrp);
        el.classList.toggle('tb-group-start', isGroupStart);
        if (visible && grp) prevGrp = grp;
    }
}

function applyAll() {
    if (_applying) return;
    _applying = true;
    try {
        TOOLBAR_BARS.forEach(bar => {
            try {
                applyBar(bar);
            } catch (e) { logCatch(TAG, e); }
        });
    } finally {
        _applying = false;
    }
}

/* 菜单条目的点击只有一行：走按钮自己的处理函数。
   realBtn.click() 而不是复制一份逻辑——两条代码路径迟早分叉。 */
function onOverflowActivate(el) {
    if (!el || typeof el.click !== 'function') return;
    try {
        el.click();
    } catch (e) { logCatch(TAG, e); }
}

function buildOverflowNode(cls, ctrl) {
    const d = doc();
    const node = d.createElement('div');
    const label = ctrl.label || ctrl.id;
    const on = isOnOf(ctrl.el);
    node.className = cls + ' ' + ITEM_CLASS + (on ? ' is-on' : '');
    node.dataset.toolbarId = ctrl.id;
    node.dataset.on = on ? '1' : '0';
    const svg = ctrl.el.querySelector('svg');
    if (svg) {
        /* 只克隆**图标**给菜单用；按钮本体一个字节都没被复制/搬走 */
        const icon = svg.cloneNode(true);
        icon.removeAttribute('id');
        icon.querySelectorAll?.('[id]').forEach(n => n.removeAttribute('id'));
        node.appendChild(icon);
    }
    const span = d.createElement('span');
    span.className = 'tb-overflow-label';
    span.textContent = label;
    node.appendChild(span);
    if (on) {
        const check = d.createElement('span');
        check.className = 'tb-overflow-check';
        check.innerHTML = CHECK_ICON;      /* 常量字符串，不含外部数据 */
        node.appendChild(check);
    }
    /* 条目名字被压短了，原来那句长说明改挂到悬停提示上，信息一条不丢 */
    const tip = (ctrl.el.getAttribute('data-tooltip') || '').trim();
    if (tip && tip !== label) node.setAttribute('data-tooltip', tip);
    node.addEventListener('click', (e) => {
        e.stopPropagation();
        onOverflowNodeClick(node, ctrl.id);
    });
    return node;
}

function onOverflowNodeClick(node, id) {
    const submenu = node.closest ? node.closest('.more-submenu') : null;
    if (submenu) submenu.classList.remove('open');
    else hideCtxMenu();
    /* 按 bar 找那颗按钮（底栏接进来时这里不用改） */
    let el = null;
    for (const bar of TOOLBAR_BARS) {
        el = childrenOf(bar).map.get(id);
        if (el) break;
    }
    onOverflowActivate(el);
}

/* ---------- 面一：底栏静态 .more-submenu（歌词/PV/隧道模式下唯一够得着的「更多」） ---------- */

function syncStaticSubmenu() {
    const d = doc();
    const sub = byId('moreSubmenu');
    if (!d || !sub) return;
    try {
        sub.querySelectorAll(':scope > .' + ITEM_CLASS).forEach(n => n.remove());
        const items = TOOLBAR_BARS.reduce((acc, bar) => acc.concat(overflowControls(bar)), []);
        if (!items.length) {
            sub.classList.remove(SUBMENU_FLAG);
            return;
        }
        items.forEach((ctrl, i) => {
            const node = buildOverflowNode('more-item', ctrl);
            /* 第一条画一条分隔线：CSS 里没法用 :first-of-type 判（菜单里全是 div） */
            if (i === 0) node.classList.add('tb-overflow-first');
            sub.appendChild(node);
        });
        /* 条目是我加上去的，向上弹出的菜单可能顶出屏幕：给它一个可滚的上限 */
        sub.classList.add(SUBMENU_FLAG);
    } catch (e) { logCatch(TAG, e); }
}

/* ---------- 面二：#moreBtn → showCtxMenu 那张动态菜单（cover 模式下唯一入口） ---------- */

function syncCtxMenuOverflow() {
    const d = doc();
    const menu = byId('ctxMenu');
    if (!d || !menu || !menu.classList.contains('visible')) return;
    try {
        /* 幂等：showCtxMenu 每次 open 都会 innerHTML 重建（我这批节点随之消失），
           但同一个开着的菜单被再同步一次（例如语言切换）不该出现重复条目 */
        menu.querySelectorAll('.' + ITEM_CLASS).forEach(n => n.remove());
        const items = TOOLBAR_BARS.reduce((acc, bar) => acc.concat(overflowControls(bar)), []);
        if (!items.length) return;
        const sep = d.createElement('div');
        sep.className = 'ctx-separator ' + ITEM_CLASS;
        sep.dataset.toolbarId = '@separator';
        menu.appendChild(sep);
        items.forEach(ctrl => menu.appendChild(buildOverflowNode('ctx-item', ctrl)));
        clampCtxMenu(menu);
    } catch (e) { logCatch(TAG, e); }
}

/** 追加完必须重新夹一次位置：80 的夹取发生在 showCtxMenu 里、我追加之前，
 *  多出来的高度不会自己回到视口内（AGENTS 约束 21）。
 *  ★ 尺寸读 offsetWidth/offsetHeight、位置读 style.left/top——元素正跑着
 *    scale(0.95)→1 的进场，getBoundingClientRect() 量到的是缩放中的盒子。 */
function clampCtxMenu(menu) {
    try {
        const winW = window.innerWidth;
        const winH = window.innerHeight;
        const w = menu.offsetWidth;
        const h = menu.offsetHeight;
        let left = parseFloat(menu.style.left) || 0;
        let top = parseFloat(menu.style.top) || 0;
        if (left + w > winW - 8) left = winW - w - 8;
        if (top + h > winH - 8) top = winH - h - 8;
        menu.style.left = Math.max(8, left) + 'px';
        menu.style.top = Math.max(8, top) + 'px';
    } catch (e) { logCatch(TAG, e); }
}

function wireMoreButton() {
    const d = doc();
    const btn = byId('moreBtn');
    if (!d || !btn || btn.dataset.tbCtxWired === '1') return;
    btn.dataset.tbCtxWired = '1';
    /* 90 分片比本分片先注册监听，所以这一跳跑在 openMoreMenu() 之后，
       菜单已经建好并 visible —— 正是追加的时机。菜单每次 open 都重建，
       条目按当时的隐藏集合现算，天然跟着配置走。 */
    btn.addEventListener('click', () => {
        try {
            syncCtxMenuOverflow();
        } catch (e) { logCatch(TAG, e); }
    });
}

/* ==================== 设置页 UI ==================== */

function ensureStyles() {
    /* 样式正常由 index.html 里 link 的 toolbar.css 提供；这一层是「链接被人漏掉」
       时的兜底（本仓库有过 feature CSS 忘了 link、浮层完全裸奔的先例）。
       只兜必须成立的一条：隐藏那颗按钮得真的不占位。 */
    const d = doc();
    if (!d || byId('toolbarStyleGuard')) return;
    const style = d.createElement('style');
    style.id = 'toolbarStyleGuard';
    style.textContent = '.' + HIDDEN_CLASS + '{display:none!important;}';
    d.head.appendChild(style);
}

function listedControls(bar) {
    const { map } = childrenOf(bar);
    const layout = activeSanitizeLayout(bar, layoutFor(bar));
    const out = [];
    layout.order.forEach((id, index) => {
        const el = map.get(id);
        if (!el) return;
        out.push({
            id,
            index,
            el,
            label: labelOf(el),
            hidden: layout.hidden.includes(id),
            removable: !SLIM_DEFAULT_VISIBLE.has(id),
        });
    });
    return out;
}

registerSettingsHook('interface', {
    id: 'toolbar-sync',
    onShow: () => { applyAll(); syncStaticSubmenu(); },
});

function commit() {
    try {
        applyAll();
        syncStaticSubmenu();
    } catch (e) { logCatch(TAG, e); }
}

function openToolbarSettings() {
    /* 自定义工具栏入口已移除；保留空函数避免旧调用报错 */
}

/* ==================== 变更来源（全部事件驱动，没有轮询定时器） ==================== */

/** 别的分片会在 boot 之后往工具条里挂按钮（283/285/288），挂完得重新落一次布局 */
function watchBars() {
    const d = doc();
    if (!d || typeof MutationObserver === 'undefined') return;
    for (const bar of TOOLBAR_BARS) {
        const host = hostOf(bar);
        if (!host || host.dataset.tbObserved === '1') continue;
        host.dataset.tbObserved = '1';
        try {
            new MutationObserver(() => {
                if (_applying) return;         /* 自己那一趟写入不算外来变更 */
                try {
                    applyBar(bar);
                    syncStaticSubmenu();
                } catch (e) { logCatch(TAG, e); }
            }).observe(host, { childList: true });
        } catch (e) { logCatch(TAG, e); }
    }
}

/** bootApp() 里 loadSettings() 排在一次 await 之后（读 /api/config/load），
 *  本分片的 boot 跑在它前面 —— 直接照首屏配置渲染会用错默认值。
 *  loadSettings 之后必然紧跟 applyAllSettings()，它写 documentElement.style
 *  （--theme-color 等），这就是「配置落地了」的信号（283 用的是同一个信号）。
 *  顺带覆盖设置面板重新打开的情形。 */
function watchConfigLanded() {
    const d = doc();
    if (!d) return;
    const onConfig = () => {
        try {
            applyAll();
            syncStaticSubmenu();
        } catch (e) { logCatch(TAG, e); }
    };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('load', onConfig);
        /* 按钮的 data-tooltip 会被 i18n 就地翻成英文，菜单条目文案得跟着重取 */
        window.addEventListener('aria:languagechange', () => {
            try {
                syncStaticSubmenu();
            } catch (e) { logCatch(TAG, e); }
        });
    }
}

function boot() {
    try {
        ensureStyles();
        if (!q(BARS.top)) {
            /* 桌面歌词窗口 / 手机远端页没有右上角工具条：整套功能静默缺席，不报错 */
            return;
        }
        if (doc()?.body) doc().body.classList.add('aria-ws-slim-tb');
        applyAll();
        syncStaticSubmenu();
        watchBars();
        wireMoreButton();
        watchConfigLanded();
        if (typeof window !== 'undefined' && typeof Aria !== 'undefined') {
            Aria.__toolbar = {
                apply: applyAll,
                layout: () => layoutFor('top'),
                defaults: () => activeDefaultLayout('top'),
                reset: () => commit(),
                openSettings: openToolbarSettings,
                hide: () => commit(),
                show: () => commit(),
                controls: () => listedControls('top'),
                overflow: () => TOOLBAR_BARS.reduce((acc, bar) => acc.concat(overflowControls(bar)), []).map((ctrl) => ({
                    id: ctrl.id,
                    el: ctrl.el,
                    label: labelOf(ctrl.el),
                    tip: (ctrl.el.getAttribute('data-tooltip') || '').trim(),
                    on: isOnOf(ctrl.el),
                    activate: () => onOverflowActivate(ctrl.el),
                })),
            };
        }
    } catch (e) {
        logCatch(TAG, e);
        logWarn(TAG, '工具栏同步未启用');
    }
}

if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
}

export { applyAll, layoutFor, overflowControls, syncStaticSubmenu };
