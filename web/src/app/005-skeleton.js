/* ============================================================
 * 005-skeleton.js — 全局骨架屏（统一规范）
 * ------------------------------------------------------------
 * 所有「列表/宫格/歌词/工作台加载占位」统一走 Aria.__skeleton(kind, n, opts)：
 *   'list'         → 歌曲列表行骨架（对齐 .result-item：44px 封面 / 标题 / 歌手 / 可选序号与头栏）
 *   'song-grid'    → 歌曲宫格卡骨架（对齐 .song-grid-view > .result-item：1:1 封面 + 标题/歌手）
 *   'sleeve-cards' → 唱片画廊宫格卡骨架（对齐 .is-sleeve-grid > .pl-sleeve-card，自动同步视图与密度）
 *   'cards'        → sleeve-cards 的向后兼容别名
 *   'chips'        → 分类胶囊条骨架（对齐 .hp-chips）
 *   'lyrics'       → 歌词区骨架（读取 --aria-lyric-origin 对齐方向）
 *   'album-tracks' → 歌手页专辑详情曲目骨架（含播放整张按钮位 + 曲序 + 44px 封面）
 *   'mod-cards'    → 模组市场卡片骨架（对齐 .mm-grid > .mm-card）
 *   'a4-list'      → 本地曲库/统一搜索列表骨架（对齐 .a4-lib-table > .a4-lib-row）
 *   'a4-albums'    → 本地曲库专辑宫格骨架（对齐 .a4-shelf > .a4-media-card）
 *   'a4-artists'   → 本地曲库歌手墙骨架（对齐 .a4-artist-wall > .a4-artist-card）
 *   'a4-folders'   → 本地曲库文件夹列表骨架（对齐无封面 .a4-lib-row）
 *   'diag'         → 诊断页分段骨架（对齐 .diag-section + 2 列 .diag-rows）
 *   'ai-models'    → AI 模型列表骨架（对齐 .ai-model-item）
 *   'match-list'   → 跨源匹配候选骨架（对齐 .a4-match-list > .a4-match-item）
 *   'record-stage' → 首页唱片展台骨架（对齐 .a4-record-stage 三张错层唱片）
 * 样式：src/styles/rankings.css 的 .sk 系列（index.html 全站加载）。
 * shimmer 自动随 body.perf-minimal / .is-software-renderer / .aria-reduced-motion 与
 * prefers-reduced-motion 关闭。
 * 本模块须最早加载（index.js 第二个 import），任何分片运行期可安全调用。
 *
 * ★ 时序规范（推荐用下面这组，而不是直接写 innerHTML）：
 *     Aria.skeleton.load(el, 'list', 8, opts); // 安排骨架（默认 150ms 后写入；快响应不闪）
 *     Aria.skeleton.settle(el, html);          // 满足最短展示时长后写入真实内容
 *   可传入 { immediate: true } 跳过 DELAY（适合明确打开空白弹窗/切换页签）。
 * ============================================================ */

const _SK_GALLERY_KEY = 'aria_pl_gallery_prefs_v1';
const _SK_SONG_GALLERY_KEY = 'aria_song_gallery_prefs_v1';
const _SK_ROOT_SEL = [
    '.sk-grid',
    '.sk-sleeve-grid',
    '.sk-song-grid',
    '.sk-song-lattice-grid',
    '.sk-uni-bar',
    '.sk-detail-hero-wrap',
    '.sk-detail-filter-bar',
    '.sk-list',
    '.sk-list-head',
    '.sk-chips',
    '.sk-search-count',
    '.sk-play-all',
    '.skeleton-lyrics',
    '.sk-mm-grid',
    '.sk-mm-banner',
    '.sk-mm-toolbar',
    '.sk-a4-table',
    '.sk-a4-shelf',
    '.sk-a4-artists',
    '.sk-diag',
    '.sk-ai-models',
    '.sk-match-list',
    '.sk-record-stage',
].join(', ');

function _readSkGalleryPrefs(opts) {
    let viewStyle = opts && opts.viewStyle;
    let density = opts && opts.density;
    let raw = null;
    if (!viewStyle || !density) {
        try {
            const text = localStorage.getItem(_SK_GALLERY_KEY);
            if (text) raw = JSON.parse(text);
        } catch { /* 隐私模式或测试环境无 localStorage 时回退默认值 */ }
    }
    const iface = (typeof globalThis !== 'undefined' && globalThis.appSettings && globalThis.appSettings.interface) || null;
    if (!viewStyle) viewStyle = (raw && raw.viewStyle) || (iface && iface.playlistViewStyle) || 'lattice';
    if (!density) density = (raw && raw.density) || (iface && iface.playlistDensity) || 'cozy';
    const mode = viewStyle === 'classic' ? 'classic' : (viewStyle === 'stage' ? 'stage' : 'lattice');
    const dens = (density === 'compact' || density === 'poster') ? density : 'cozy';
    return { viewStyle: mode, density: dens };
}

function _readSkSongPrefs(opts) {
    let viewStyle = opts && opts.songViewStyle;
    let density = opts && opts.density;
    let raw = null;
    let legacyGrid = false;
    if (!viewStyle || !density) {
        try {
            const text = localStorage.getItem(_SK_SONG_GALLERY_KEY);
            if (text) raw = JSON.parse(text);
            else legacyGrid = localStorage.getItem('aria_song_view') === '1';
        } catch { /* 隐私模式或测试环境无 localStorage 时回退默认值 */ }
    }
    const iface = (typeof globalThis !== 'undefined' && globalThis.appSettings && globalThis.appSettings.interface) || null;
    if (!viewStyle) {
        const fb = legacyGrid ? 'classic' : 'list';
        viewStyle = (raw && raw.viewStyle) || (iface && iface.songViewStyle) || fb;
        if (viewStyle === 'grid') viewStyle = 'classic';
    }
    if (!density) density = (raw && raw.density) || (iface && iface.songViewDensity) || 'cozy';
    const mode = (viewStyle === 'lattice' || viewStyle === 'classic' || viewStyle === 'stage') ? viewStyle : 'list';
    const dens = (density === 'compact' || density === 'poster') ? density : 'cozy';
    return { viewStyle: mode, density: dens };
}

function _skUniBarHtml() {
    return '<div class="sk-uni-bar" aria-hidden="true">'
        + '<div class="sk sk-uni-count"></div>'
        + '<div class="sk-uni-controls">'
        + '<div class="sk sk-seg-bar is-3"></div>'
        + '</div>'
        + '</div>';
}

function _skDetailHeroHtml() {
    return '<div class="sk-detail-hero-wrap" aria-hidden="true">'
        + '<div class="sk-detail-hero">'
        + '<div class="sk sk-detail-hero-art"></div>'
        + '<div class="sk-detail-hero-info">'
        + '<div class="sk-detail-hero-kicker"><span class="sk sk-hero-badge"></span><span class="sk sk-hero-count"></span></div>'
        + '<div class="sk sk-hero-title"></div>'
        + '<div class="sk sk-hero-artists"></div>'
        + '<div class="sk-hero-actions"><span class="sk sk-hero-playall"></span><span class="sk sk-hero-icon-btn"></span></div>'
        + '</div>'
        + '</div>'
        + '</div>';
}

function _skDetailFilterBarHtml() {
    return '<div class="sk-detail-filter-bar" aria-hidden="true">'
        + '<div class="sk sk-filter-input"></div>'
        + '<div class="sk sk-seg-bar is-4"></div>'
        + '</div>';
}

function _skHeadBarHtml() {
    return '<div class="sk-list-head" aria-hidden="true">'
        + '<div class="sk sk-head-btn"></div>'
        + '<div class="sk sk-head-meta"></div>'
        + '</div>';
}

function _skRowHtml(opts, i) {
    const titleWidths = ['52%', '68%', '44%', '74%', '58%', '64%', '48%', '70%'];
    const subWidths = ['30%', '42%', '26%', '38%', '34%', '46%', '28%', '36%'];
    const tw = titleWidths[i % titleWidths.length];
    const sw = subWidths[i % subWidths.length];
    const idxHtml = opts.showIndex ? '<div class="sk sk-index"></div>' : '';
    const metaHtml = opts.showMeta ? '<div class="sk sk-meta"></div>' : '';
    const opsHtml = opts.showOps === false ? '' : '<div class="sk sk-ops"></div>';
    return `<div class="sk-row">${idxHtml}<div class="sk sk-cover"></div><div class="sk-col"><div class="sk sk-line sk-title" style="width:${tw}"></div><div class="sk sk-line sk-sub" style="width:${sw}"></div></div>${metaHtml}${opsHtml}</div>`;
}

Aria.__skeleton = function (kind, n = 6, opts = {}) {
    const count = Math.max(1, Number(n) || 6);
    const o = opts || {};

    if (kind === 'chips') {
        const widths = [52, 64, 58, 72, 60, 66, 54, 68];
        const pills = Array.from({ length: count }, (_, i) =>
            `<span class="sk sk-chip" style="width:${widths[i % widths.length]}px"></span>`).join('');
        return `<div class="sk-chips" aria-hidden="true">${pills}</div>`;
    }

    if (kind === 'cards' || kind === 'sleeve-cards') {
        const { viewStyle, density } = _readSkGalleryPrefs(o);
        const uniBar = o.showUniBar ? _skUniBarHtml() : '';
        if (viewStyle === 'stage') {
            return uniBar
                + '<div class="sk-record-stage sk-uni-stage" aria-hidden="true">'
                + '<div class="sk sk-record-card is-side is-left"></div>'
                + '<div class="sk sk-record-card is-center"></div>'
                + '<div class="sk sk-record-card is-side is-right"></div>'
                + '</div>';
        }
        const titleWidths = ['72%', '86%', '64%', '78%', '68%', '82%'];
        const metaWidths = ['42%', '54%', '36%', '48%', '40%', '50%'];
        const cards = Array.from({ length: count }, (_, i) =>
            '<div class="sk-sleeve-card">'
            + '<div class="sk-sleeve-inner">'
            + '<div class="sk sk-sleeve-art"></div>'
            + '<div class="sk-sleeve-body">'
            + `<div class="sk sk-line sk-title" style="width:${titleWidths[i % titleWidths.length]}"></div>`
            + `<div class="sk sk-line sk-sub" style="width:${metaWidths[i % metaWidths.length]}"></div>`
            + '</div>'
            + '</div>'
            + '</div>').join('');
        const cls = o.gridClass ? ` ${o.gridClass}` : '';
        return `${uniBar}<div class="sk-grid sk-sleeve-grid is-sleeve-grid${cls}" data-view-mode="${viewStyle}" data-density="${density}" aria-hidden="true">${cards}</div>`;
    }

    if (kind === 'detail-songs') {
        const { viewStyle, density } = _readSkSongPrefs(o);
        const hero = o.skipHero ? '' : _skDetailHeroHtml();
        const filterBar = o.skipFilterBar ? '' : _skDetailFilterBarHtml();
        let body;
        if (viewStyle === 'stage') {
            body = '<div class="sk-record-stage sk-detail-stage" aria-hidden="true">'
                + '<div class="sk sk-record-card is-side is-left"></div>'
                + '<div class="sk sk-record-card is-center"></div>'
                + '<div class="sk sk-record-card is-side is-right"></div>'
                + '</div>';
        } else if (viewStyle === 'lattice' || viewStyle === 'classic') {
            const titleWidths = ['74%', '62%', '82%', '68%', '76%', '58%'];
            const metaWidths = ['46%', '54%', '38%', '48%', '42%', '52%'];
            const cardCount = Math.max(6, Number(n) || 8);
            const cards = Array.from({ length: cardCount }, (_, i) =>
                '<div class="sk-sleeve-card">'
                + '<div class="sk-sleeve-inner">'
                + '<div class="sk sk-sleeve-art"></div>'
                + '<div class="sk-sleeve-body">'
                + `<div class="sk sk-line sk-title" style="width:${titleWidths[i % titleWidths.length]}"></div>`
                + `<div class="sk sk-line sk-sub" style="width:${metaWidths[i % metaWidths.length]}"></div>`
                + '</div>'
                + '</div>'
                + '</div>').join('');
            body = `<div class="sk-song-lattice-grid is-sleeve-grid" data-view-mode="${viewStyle}" data-density="${density}" aria-hidden="true">${cards}</div>`;
        } else {
            const rowOpts = {
                showIndex: o.showIndex !== undefined ? Boolean(o.showIndex) : true,
                showMeta: Boolean(o.showMeta),
                showOps: o.showOps !== undefined ? Boolean(o.showOps) : true,
            };
            const rows = Array.from({ length: count }, (_, i) => _skRowHtml(rowOpts, i)).join('');
            body = `<div class="sk-list sk-detail-list" aria-hidden="true">${rows}</div>`;
        }
        return `${hero}${filterBar}${body}`;
    }

    if (kind === 'song-grid') {
        const titleWidths = ['74%', '62%', '82%', '68%', '76%', '58%'];
        const subWidths = ['44%', '52%', '38%', '48%', '40%', '56%'];
        const head = o.showHead ? _skHeadBarHtml() : '';
        const cards = Array.from({ length: count }, (_, i) =>
            '<div class="sk-song-card">'
            + '<div class="sk sk-song-cover"></div>'
            + '<div class="sk-song-info">'
            + `<div class="sk sk-line sk-title" style="width:${titleWidths[i % titleWidths.length]}"></div>`
            + `<div class="sk sk-line sk-sub" style="width:${subWidths[i % subWidths.length]}"></div>`
            + '</div>'
            + '</div>').join('');
        return `${head}<div class="sk-grid sk-song-grid" aria-hidden="true">${cards}</div>`;
    }

    if (kind === 'lyrics') {
        /* 歌词骨架：宽度错落 + 跟随当前歌词对齐方向（--aria-lyric-origin） */
        const widths = ['62%', '84%', '96%', '72%', '88%', '56%', '76%', '64%'];
        const lines = Array.from({ length: count }, (_, i) =>
            `<div class="sk sk-line${i === 2 ? ' is-focus' : ''}" style="width:${widths[i % widths.length]}"></div>`).join('');
        return `<div class="skeleton-lyrics" aria-hidden="true">${lines}</div>`;
    }

    if (kind === 'album-tracks') {
        const head = '<div class="sk sk-play-all" aria-hidden="true"></div>';
        const rows = Array.from({ length: count }, (_, i) =>
            _skRowHtml({ showIndex: true, showMeta: false, showOps: true }, i)).join('');
        return `${head}<div class="sk-list sk-album-tracks" aria-hidden="true">${rows}</div>`;
    }

    if (kind === 'mod-cards') {
        const cards = Array.from({ length: count }, (_, i) => {
            const tw = ['58%', '72%', '64%', '52%', '76%', '66%'][i % 6];
            return '<div class="sk-mm-card">'
                + '<div class="sk sk-mm-cover"></div>'
                + '<div class="sk-mm-body">'
                + '<div class="sk-mm-id-row">'
                + '<div class="sk sk-mm-mono"></div>'
                + '<div class="sk-mm-id-lines">'
                + `<div class="sk sk-line sk-title" style="width:${tw}"></div>`
                + '<div class="sk sk-line sk-sub" style="width:46%"></div>'
                + '</div>'
                + '</div>'
                + '<div class="sk sk-line sk-desc" style="width:94%"></div>'
                + '<div class="sk sk-line sk-desc" style="width:72%"></div>'
                + '<div class="sk-mm-tags"><span class="sk sk-mm-tag"></span><span class="sk sk-mm-tag wide"></span></div>'
                + '<div class="sk-mm-footer">'
                + '<span class="sk sk-mm-trust"></span>'
                + '<div class="sk-mm-actions"><span class="sk sk-mm-btn"></span><span class="sk sk-mm-btn primary"></span></div>'
                + '</div>'
                + '</div>'
                + '</div>';
        }).join('');
        return `<div class="sk-mm-grid" aria-hidden="true">${cards}</div>`;
    }

    if (kind === 'a4-list') {
        const titleWidths = ['42%', '56%', '36%', '62%', '48%', '52%', '40%', '58%'];
        const subWidths = ['28%', '38%', '24%', '42%', '32%', '36%', '26%', '40%'];
        const rows = Array.from({ length: count }, (_, i) =>
            '<div class="sk-a4-row">'
            + (o.showIndex === false ? '' : '<div class="sk sk-a4-idx"></div>')
            + '<div class="sk sk-a4-cover"></div>'
            + '<div class="sk-col">'
            + `<div class="sk sk-line sk-title" style="width:${titleWidths[i % titleWidths.length]}"></div>`
            + `<div class="sk sk-line sk-sub" style="width:${subWidths[i % subWidths.length]}"></div>`
            + '</div>'
            + (o.showDur === false ? '' : '<div class="sk sk-a4-dur"></div>')
            + '</div>').join('');
        return `<div class="sk-a4-table" aria-hidden="true">${rows}</div>`;
    }

    if (kind === 'a4-folders') {
        const rows = Array.from({ length: count }, (_, i) => {
            const tw = ['48%', '60%', '42%', '56%', '52%', '46%'][i % 6];
            return '<div class="sk-a4-row">'
                + '<div class="sk-col">'
                + `<div class="sk sk-line sk-title" style="width:${tw}"></div>`
                + '<div class="sk sk-line sk-sub" style="width:36%"></div>'
                + '</div>'
                + '</div>';
        }).join('');
        return `<div class="sk-a4-table" aria-hidden="true">${rows}</div>`;
    }

    if (kind === 'a4-albums') {
        const cards = Array.from({ length: count }, (_, i) => {
            const tw = ['74%', '62%', '84%', '68%', '78%', '58%'][i % 6];
            return '<div class="sk-a4-media">'
                + '<div class="sk sk-a4-media-cover"></div>'
                + `<div class="sk sk-line sk-title" style="width:${tw}"></div>`
                + '<div class="sk sk-line sk-sub" style="width:52%"></div>'
                + '</div>';
        }).join('');
        return `<div class="sk-a4-shelf" aria-hidden="true">${cards}</div>`;
    }

    if (kind === 'a4-artists') {
        const cards = Array.from({ length: count }, (_, i) => {
            const tw = ['66%', '52%', '74%', '60%', '58%', '70%'][i % 6];
            return '<div class="sk-a4-artist">'
                + '<div class="sk sk-a4-avatar"></div>'
                + `<div class="sk sk-line sk-title" style="width:${tw}"></div>`
                + '<div class="sk sk-line sk-sub" style="width:48%"></div>'
                + '</div>';
        }).join('');
        return `<div class="sk-a4-artists" aria-hidden="true">${cards}</div>`;
    }

    if (kind === 'diag') {
        const sections = Array.from({ length: count }, (_, s) => {
            const rowCount = s === 0 ? 4 : 3;
            const rows = Array.from({ length: rowCount }, (__, r) =>
                '<div class="sk-diag-row">'
                + `<div class="sk sk-line sk-diag-k" style="width:${[62, 74, 54, 68][r % 4]}%"></div>`
                + `<div class="sk sk-line sk-diag-v" style="width:${[78, 56, 86, 64][(r + s) % 4]}%"></div>`
                + '</div>').join('');
            return '<div class="sk-diag-section">'
                + '<div class="sk-diag-head">'
                + `<div class="sk sk-line sk-diag-title" style="width:${[120, 148, 108][s % 3]}px"></div>`
                + '<div class="sk sk-diag-scope"></div>'
                + '</div>'
                + `<div class="sk-diag-rows">${rows}</div>`
                + '</div>';
        }).join('');
        return `<div class="sk-diag" aria-hidden="true">${sections}</div>`;
    }

    if (kind === 'ai-models') {
        const rows = Array.from({ length: count }, (_, i) =>
            '<div class="sk-ai-row">'
            + `<div class="sk sk-line sk-title" style="width:${[46, 62, 54, 38, 58, 50, 44, 64][i % 8]}%"></div>`
            + (i % 2 === 0 ? '<div class="sk sk-ai-tag"></div>' : '')
            + '</div>').join('');
        return `<div class="sk-ai-models" aria-hidden="true">${rows}</div>`;
    }

    if (kind === 'match-list') {
        const rows = Array.from({ length: count }, (_, i) =>
            '<div class="sk-match-item">'
            + '<div class="sk sk-cover"></div>'
            + '<div class="sk-col">'
            + `<div class="sk sk-line sk-title" style="width:${[56, 68, 48, 62][i % 4]}%"></div>`
            + `<div class="sk sk-line sk-sub" style="width:${[38, 46, 32, 42][i % 4]}%"></div>`
            + '<div class="sk-match-pills"><span class="sk sk-match-pill"></span><span class="sk sk-match-pill"></span><span class="sk sk-match-pill primary"></span></div>'
            + '</div>'
            + '</div>').join('');
        return `<div class="sk-match-list" aria-hidden="true">${rows}</div>`;
    }

    if (kind === 'record-stage') {
        return '<div class="sk-record-stage" aria-hidden="true">'
            + '<div class="sk sk-record-card is-side is-left"></div>'
            + '<div class="sk sk-record-card is-center"></div>'
            + '<div class="sk sk-record-card is-side is-right"></div>'
            + '</div>';
    }

    /* 默认歌曲列表（兼容旧调用：默认带序号与操作位；search / hotPlaylists / artistSongs 可传 showIndex: false） */
    const listOpts = {
        showIndex: o.showIndex !== undefined ? Boolean(o.showIndex) : true,
        showMeta: Boolean(o.showMeta),
        showOps: o.showOps !== undefined ? Boolean(o.showOps) : true,
    };
    const head = o.showHead ? _skHeadBarHtml() : '';
    const rows = Array.from({ length: count }, (_, i) => _skRowHtml(listOpts, i)).join('');
    return `${head}<div class="sk-list" aria-hidden="true">${rows}</div>`;
};

/* ---------------- 骨架屏时序控制器 ---------------- */
/* 两个阈值按「本机自建/缓存 <150ms、第三方接口 300ms+」的实测分布定：
   · DELAY      150ms —— 这之内返回的请求根本不显示骨架（消除快响应的闪烁）
   · MIN_VISIBLE 280ms —— 骨架一旦真的出现，至少停留这么久再换成内容
                           （避免出现 20ms 就消失的「抖一下」）
   ★ 关键设计：load() 会挂一个 MutationObserver。只要**别的代码**往这个容器写了内容
     （成功/失败/空态等散落各处的 innerHTML 写入），骨架自动让位、绝不覆盖。
     所以接入成本只有「把 `el.innerHTML = Aria.__skeleton(...)` 换成 `Aria.skeleton.load(el, ...)`
     **一行**」，调用方原有的成功/失败渲染路径一个字都不用改。
   纯装饰：骨架块对读屏隐藏，容器用 aria-busy 表达「加载中」。 */
const SK_DELAY = 150;
const SK_MIN_VISIBLE = 280;
const _skState = new WeakMap();

function _skDisarm(st) {
    if (st.showT) { clearTimeout(st.showT); st.showT = 0; }
    if (st.writeT) { clearTimeout(st.writeT); st.writeT = 0; }
    if (st.obs) { try { st.obs.disconnect(); } catch { /* ignore */ } st.obs = null; }
    st.visible = false;
    st.suppress = false;
}

function _skPaint(el, st, kind, n, opts) {
    st.visible = true;
    st.shownAt = Date.now();
    st.suppress = true;   /* 这一次 mutation 是我们自己造成的，不算外部接管 */
    el.innerHTML = (opts.prefix || '') + Aria.__skeleton(kind, n, opts) + (opts.suffix || '');
    el.querySelectorAll(_SK_ROOT_SEL).forEach((box) => box.setAttribute('aria-hidden', 'true'));
    if (typeof opts.onShow === 'function') {
        try { opts.onShow(el); } catch { /* ignore */ }
    }
}

Aria.skeleton = {
    DELAY: SK_DELAY,
    MIN_VISIBLE: SK_MIN_VISIBLE,

    /** 安排骨架：DELAY 后才写入（opts.immediate 为 true 时立即写入）；期间若被外部写入或 settle 抢到，就静默让位。 */
    load(el, kind, n = 6, opts = {}) {
        if (!el) return;
        let st = _skState.get(el);
        if (!st) {
            st = { showT: 0, writeT: 0, shownAt: 0, visible: false, obs: null, suppress: false };
            _skState.set(el, st);
        }
        _skDisarm(st);
        el.setAttribute('aria-busy', 'true');
        /* 外部写入检测：childList 变化即认为有人接管了这个容器 */
        try {
            st.obs = new MutationObserver(() => {
                if (st.suppress) { st.suppress = false; return; }
                _skDisarm(st);
                el.removeAttribute('aria-busy');
            });
            st.obs.observe(el, { childList: true });
        } catch { st.obs = null; }
        if (opts && opts.immediate) {
            _skPaint(el, st, kind, n, opts);
            return;
        }
        st.showT = setTimeout(() => {
            st.showT = 0;
            _skPaint(el, st, kind, n, opts || {});
        }, SK_DELAY);
    },

    /** 写入真实内容并补足最短展示时长。骨架没出现过则同步写入（等同旧行为）。 */
    settle(el, html, afterWrite) {
        if (!el) return;
        const st = _skState.get(el);
        const done = () => {
            el.innerHTML = html;
            el.removeAttribute('aria-busy');
            if (typeof afterWrite === 'function') {
                try { afterWrite(el); } catch { /* ignore */ }
            }
        };
        if (!st) {
            done();
            return;
        }
        const wasVisible = st.visible;
        const shownAt = st.shownAt;
        _skDisarm(st);
        const wait = wasVisible ? Math.max(0, SK_MIN_VISIBLE - (Date.now() - shownAt)) : 0;
        if (!wait) {
            done();
            return;
        }
        st.writeT = setTimeout(() => {
            st.writeT = 0;
            done();
        }, wait);
    },

    /** 兜底：清掉骨架状态与忙碌标记（视图切换/容器被移除时用）。 */
    cancel(el) {
        if (!el) return;
        const st = _skState.get(el);
        if (st) _skDisarm(st);
        el.removeAttribute('aria-busy');
    }
};
