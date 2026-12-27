import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const REPO = path.resolve(import.meta.dirname, '../..');
const SKELETON_SRC = fs.readFileSync(path.join(REPO, 'web/src/app/005-skeleton.js'), 'utf8');
const INK_SRC = fs.readFileSync(path.join(REPO, 'web/src/app/005b-ink-image.js'), 'utf8');
const RANKINGS_CSS = fs.readFileSync(path.join(REPO, 'web/src/styles/rankings.css'), 'utf8');

function createHarness(storageData = {}) {
    const store = new Map(Object.entries(storageData));
    const timers = [];
    const Aria = {};
    const sandbox = {
        Aria,
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
        },
        setTimeout: (fn, ms) => {
            const id = timers.length + 1;
            timers.push({ id, fn, ms, cleared: false });
            return id;
        },
        clearTimeout: (id) => {
            const t = timers.find((x) => x.id === id);
            if (t) t.cleared = true;
        },
        Date,
    };
    vm.runInNewContext(SKELETON_SRC, sandbox, { filename: '005-skeleton.js' });
    return { Aria, timers };
}

function makeFakeEl() {
    const attrs = new Map();
    const markedHidden = [];
    return {
        innerHTML: '',
        attrs,
        markedHidden,
        setAttribute(k, v) { attrs.set(k, String(v)); },
        getAttribute(k) { return attrs.get(k) ?? null; },
        removeAttribute(k) { attrs.delete(k); },
        querySelectorAll(sel) {
            const hits = [];
            for (const part of sel.split(',').map((s) => s.trim().replace(/^\./, ''))) {
                if (this.innerHTML.includes(part)) {
                    hits.push({ setAttribute: (k, v) => markedHidden.push([part, k, v]) });
                }
            }
            return hits;
        },
    };
}

test('sleeve-cards and cards alias sync viewStyle and density from gallery prefs', () => {
    const { Aria } = createHarness({
        aria_pl_gallery_prefs_v1: JSON.stringify({ viewStyle: 'classic', density: 'compact' }),
    });
    const html = Aria.__skeleton('sleeve-cards', 4);
    assert.match(html, /class="sk-grid sk-sleeve-grid is-sleeve-grid"/);
    assert.match(html, /data-view-mode="classic"/);
    assert.match(html, /data-density="compact"/);
    assert.equal((html.match(/class="sk-sleeve-card"/g) || []).length, 4);

    const aliasHtml = Aria.__skeleton('cards', 3, { viewStyle: 'lattice', density: 'poster' });
    assert.match(aliasHtml, /data-view-mode="lattice"/);
    assert.match(aliasHtml, /data-density="poster"/);
    assert.equal((aliasHtml.match(/class="sk-sleeve-card"/g) || []).length, 3);
});

test('list and song-grid skeletons respect showIndex, showHead, showMeta, and showOps', () => {
    const { Aria } = createHarness();
    const noIdx = Aria.__skeleton('list', 3, { showIndex: false, showHead: false });
    assert.equal(noIdx.includes('sk-index'), false);
    assert.equal(noIdx.includes('sk-list-head'), false);
    assert.equal((noIdx.match(/class="sk-row"/g) || []).length, 3);

    const withAll = Aria.__skeleton('list', 2, { showIndex: true, showHead: true, showMeta: true });
    assert.equal(withAll.includes('sk-index'), true);
    assert.equal(withAll.includes('sk-list-head'), true);
    assert.equal(withAll.includes('sk-meta'), true);

    const grid = Aria.__skeleton('song-grid', 6, { showHead: true });
    assert.equal(grid.includes('sk-list-head'), true);
    assert.equal(grid.includes('sk-song-grid'), true);
    assert.equal((grid.match(/class="sk-song-card"/g) || []).length, 6);
});

test('all specialized page skeleton kinds emit aria-hidden decorative containers', () => {
    const { Aria } = createHarness();
    const cases = [
        ['chips', 6, 'sk-chips'],
        ['lyrics', 7, 'skeleton-lyrics'],
        ['album-tracks', 5, 'sk-album-tracks'],
        ['mod-cards', 4, 'sk-mm-grid'],
        ['a4-list', 5, 'sk-a4-table'],
        ['a4-folders', 3, 'sk-a4-table'],
        ['a4-albums', 4, 'sk-a4-shelf'],
        ['a4-artists', 4, 'sk-a4-artists'],
        ['diag', 3, 'sk-diag'],
        ['ai-models', 6, 'sk-ai-models'],
        ['match-list', 4, 'sk-match-list'],
        ['record-stage', 3, 'sk-record-stage'],
    ];
    for (const [kind, n, expectedClass] of cases) {
        const html = Aria.__skeleton(kind, n);
        assert.ok(html.includes(expectedClass), `${kind} should include .${expectedClass}`);
        assert.ok(html.includes('aria-hidden="true"'), `${kind} should mark decorative root aria-hidden`);
    }
});

test('skeleton controller supports immediate paint, onShow, settle, and cancel', () => {
    const { Aria, timers } = createHarness();
    const el = makeFakeEl();
    let shown = false;
    Aria.skeleton.load(el, 'song-grid', 6, {
        immediate: true,
        showHead: true,
        onShow: () => { shown = true; },
    });
    assert.equal(shown, true);
    assert.equal(el.getAttribute('aria-busy'), 'true');
    assert.ok(el.innerHTML.includes('sk-song-grid'));
    assert.ok(el.markedHidden.some(([cls, k, v]) => cls === 'sk-song-grid' && k === 'aria-hidden' && v === 'true'));

    let after = false;
    Aria.skeleton.settle(el, '<div class="done">ok</div>', () => { after = true; });
    const pendingWrite = timers.find((t) => !t.cleared && t.ms > 0);
    if (pendingWrite) {
        pendingWrite.fn();
    }
    assert.equal(el.innerHTML, '<div class="done">ok</div>');
    assert.equal(el.getAttribute('aria-busy'), null);
    assert.equal(after, true);

    const el2 = makeFakeEl();
    Aria.skeleton.load(el2, 'list', 4);
    assert.equal(el2.getAttribute('aria-busy'), 'true');
    Aria.skeleton.cancel(el2);
    assert.equal(el2.getAttribute('aria-busy'), null);
    assert.ok(timers.every((t) => t.cleared || t === pendingWrite));
});

test('rankings.css anchors skeleton light-mode and reduced-motion rules on html#ariaRoot', () => {
    assert.match(RANKINGS_CSS, /html#ariaRoot\[data-aria-mod-mode="light"\]\s+\.sk\s*\{/);
    assert.match(RANKINGS_CSS, /html#ariaRoot\s+body\.perf-minimal\s+\.sk::after/);
    assert.match(RANKINGS_CSS, /html#ariaRoot\.is-software-renderer\s+\.sk::after/);
    assert.match(RANKINGS_CSS, /html#ariaRoot\.aria-reduced-motion\s+\.sk::after/);
    assert.match(RANKINGS_CSS, /\.song-grid-view\s+\.sk-song-grid\s*\{\s*display:\s*contents;\s*\}/);
});

test('ink-image engine rotates through 6 distinct non-repeating ink-drop variants', () => {
    const Aria = {};
    const sandbox = {
        Aria,
        globalThis: { Aria },
        setTimeout,
        clearTimeout,
        Math,
        Date,
    };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(INK_SRC, sandbox, { filename: '005b-ink-image.js' });
    assert.ok(Aria.inkImage);
    assert.equal(Aria.inkImage.VARIANT_COUNT, 6);

    const picks = [];
    for (let i = 0; i < 24; i++) {
        picks.push(Aria.inkImage.pickVariant(`https://example.com/cover-${i}.jpg`, i));
    }
    assert.equal(new Set(picks).size, 6, 'all 6 ink-drop variants should be used');
    for (let i = 1; i < picks.length; i++) {
        assert.notEqual(picks[i], picks[i - 1], 'consecutive images must not repeat the same variant');
    }
    for (let i = 2; i < picks.length; i++) {
        assert.notEqual(picks[i], picks[i - 2], 'should not repeat within a 3-image window');
    }

    const sm = Aria.inkImage.pickParams(0, 'https://example.com/a.jpg', true);
    const lg = Aria.inkImage.pickParams(4, 'https://example.com/b.jpg', false, 120);
    assert.ok(parseInt(sm.dur, 10) <= 300);
    assert.ok(parseInt(lg.dur, 10) >= 270 && parseInt(lg.dur, 10) <= 350);
    assert.equal(sm.delay, '0ms');
    assert.equal(lg.delay, '120ms');
    assert.match(lg.ox, /%$/);
    assert.match(lg.oy, /%$/);

    const d00 = Aria.inkImage.computeWaveDelay(0, 4);
    const d01 = Aria.inkImage.computeWaveDelay(1, 4);
    const d11 = Aria.inkImage.computeWaveDelay(5, 4);
    const dFar = Aria.inkImage.computeWaveDelay(40, 4);
    assert.equal(d00, 0);
    assert.ok(d01 > d00 && d11 > d01, 'dot-matrix wave should ripple diagonally');
    assert.ok(dFar <= 240, 'wave delay must stay bounded <= 240ms');
    assert.ok(Aria.inkImage.computeWaveDelay(3, 1) > Aria.inkImage.computeWaveDelay(1, 1));
    const w0 = Aria.inkImage.computeWaveWindow(60, 1, 0, 24);
    assert.equal(w0.start, 0);
    assert.equal(w0.end, 24);
    const midWin = Aria.inkImage.computeWaveWindow(60, 1, 900, 24);
    assert.ok(midWin.start > 0 && midWin.end === midWin.start + 24, 'wave window must shift to scrolled viewport');
    const tailWin = Aria.inkImage.computeWaveWindow(60, 4, 9999, 24);
    assert.equal(tailWin.end, 60, 'wave window must clamp cleanly at end');
    assert.match(RANKINGS_CSS, /\.aria-ink-underlay\s*\{/);

    const testUrl = 'https://example.com/seen-once.jpg';
    assert.equal(Aria.inkImage.hasSeen(testUrl), false);
    Aria.inkImage.markSeen(testUrl);
    assert.equal(Aria.inkImage.hasSeen(testUrl), true);
});

test('rankings.css uses GPU-composited ink blooms (no @property mask repaints) and html#ariaRoot fallbacks', () => {
    assert.equal(/^@property\s+--ink-/m.test(RANKINGS_CSS), false, 'must not animate @property mask-image on main thread');
    const inkBlock = RANKINGS_CSS.slice(RANKINGS_CSS.indexOf('img[data-aria-ink="reveal"]'), RANKINGS_CSS.indexOf('@keyframes ink-fade-simple'));
    assert.ok(inkBlock.length > 0 && !inkBlock.includes('mask-image'), 'reveal variants must stay 100% GPU transform/opacity');
    assert.match(RANKINGS_CSS, /@keyframes\s+ink-drop-ripple\s*\{/);
    for (const kf of ['ink-bloom-center', 'ink-bloom-tl', 'ink-bloom-tr', 'ink-bloom-rise', 'ink-bloom-dual', 'ink-bloom-wash']) {
        assert.match(RANKINGS_CSS, new RegExp(`@keyframes\\s+${kf}\\s*\\{`));
    }
    assert.match(RANKINGS_CSS, /html#ariaRoot\s+body\.perf-low\s+img\[data-aria-ink="reveal"\]/);
    assert.match(RANKINGS_CSS, /html#ariaRoot\s+body\.perf-minimal\s+img\[data-aria-ink="reveal"\]/);
    assert.match(RANKINGS_CSS, /html#ariaRoot\.is-software-renderer\s+img\[data-aria-ink="reveal"\]/);
    assert.match(RANKINGS_CSS, /html#ariaRoot\.aria-reduced-motion\s+img\[data-aria-ink="reveal"\]/);
});

test('ink bloom keyframes avoid filter repaints, hub suppresses blank source fade, and aura targets leaf node', () => {
    for (const kf of ['ink-bloom-center', 'ink-bloom-tl', 'ink-bloom-tr', 'ink-bloom-rise', 'ink-bloom-dual', 'ink-bloom-wash']) {
        const match = new RegExp(`@keyframes\\s+${kf}\\s*\\{([\\s\\S]*?)\\n\\}`).exec(RANKINGS_CSS);
        assert.ok(match, `missing @keyframes ${kf}`);
        assert.equal(match[1].includes('filter:'), false, `${kf} must not animate filter for smooth 60fps`);
        assert.match(match[1], /0%\s*\{[^}]*opacity:\s*0\s*;/, `${kf} must start at opacity: 0 to avoid frame-0 flash`);
    }
    const hubCss = fs.readFileSync(path.join(REPO, 'web/src/styles/workspace-hub.css'), 'utf8');
    assert.match(hubCss, /\[data-ws-out-dir="fwd"\]:not\(\.visible\)/);
    assert.match(hubCss, /\[data-ws-out-dir="back"\]:not\(\.visible\)/);
    assert.match(hubCss, /#ariaHomeOverlay\.visible\s*>\s*\.search-modal\.aria-ws-page-enter/);
    assert.match(hubCss, /scrollbar-gutter:\s*stable;/);
    assert.match(hubCss, /html#ariaRoot body\.aria-ws-ready #artistOverlay\s*\{\s*top:\s*calc\(var\(--titlebar-height,\s*48px\)\s*\+\s*58px\);/);
    assert.match(hubCss, /transition:\s*none;\s*animation:\s*none;/);
    const paneIn = /@keyframes\s+ariaWsPaneIn\s*\{([\s\S]*?)\n\}/.exec(hubCss);
    assert.ok(paneIn && !/opacity:\s*0\s*;/.test(paneIn[1]), 'pane enter must not flash whole page to opacity: 0');
    const pageInDown = /@keyframes\s+ariaWsPageInDown\s*\{([\s\S]*?)\n\}/.exec(hubCss);
    assert.ok(pageInDown && !pageInDown[1].includes('scale('), 'page enter must not scale to prevent subpixel drift');
    assert.ok(pageInDown && !pageInDown[1].includes('filter:'), 'major sidebar switch must stay 100% GPU compositor opacity (no 3M-pixel filter blur)');
    assert.equal(hubCss.includes('blur(52px)'), false, 'hub must not keep 52px backdrop blur');
    assert.equal(hubCss.includes('blur(48px)'), false, 'hub must not keep 48px backdrop blur');
    const modalsCss = fs.readFileSync(path.join(REPO, 'web/src/styles/modals.css'), 'utf8');
    assert.equal(modalsCss.includes('blur(56px)'), false, 'settings overlay must not keep 56px fullscreen backdrop blur');
    assert.match(hubCss, /\[data-ws-out-dir="instant"\]:not\(\.visible\)/);
    assert.match(hubCss, /@keyframes\s+ariaWsPageInQuick\s*\{/);
    assert.match(hubCss, /html#ariaRoot\.is-software-renderer body\.aria-ws-ready \.aria-ws-page-enter/);
    assert.equal(hubCss.includes('animation: none;'), true);

    const detailSrc = fs.readFileSync(path.join(REPO, 'web/src/ui/playlistDetailShell.js'), 'utf8');
    assert.equal(detailSrc.includes("transitionAuraRgb(container, '--detail-aura-rgb'"), false, 'must target zero-child auraEl leaf');
    assert.match(detailSrc, /:scope > \.pl-uni-aura, :scope > \.pl-detail-aura/);
    assert.match(detailSrc, /let activeCardRect = null;/);
    const baseCss = fs.readFileSync(path.join(REPO, 'web/src/styles/base.css'), 'utf8');
    assert.equal(baseCss.includes('blur(56px)'), false, 'base.css must not keep 56px backdrop blur');
    assert.equal(baseCss.includes('blur(40px)'), false, 'base.css must not keep 40px backdrop blur');
});

test('sharedTransition computes bounded smooth durations and safely skips without DOM', async () => {
    const mod = await import('../../web/src/ui/sharedTransition.js');
    assert.equal(mod.shouldSkipSharedTransition(), true);
    assert.equal(mod.computeSharedDuration(0), 210);
    assert.equal(mod.computeSharedDuration(2000), 270);
    assert.equal(mod.captureShared('pl-hero', null), false);
    assert.equal(mod.playShared('pl-hero', null), false);
    const rankSrc = fs.readFileSync(path.join(REPO, 'web/src/app/258-rankings.js'), 'utf8');
    assert.match(rankSrc, /preferSingleCover:\s*!isDaily && Boolean\(curBoard\.cover\)/);
    assert.match(rankSrc, /_cachedBoardsView/);
    assert.match(rankSrc, /pl-hero-back/);
});

test('detail-songs and sleeve-cards sync hero, uni-bar, and aria_song_gallery_prefs_v1 views', () => {
    const { Aria: ariaList } = createHarness({
        aria_song_gallery_prefs_v1: JSON.stringify({ viewStyle: 'list', density: 'cozy' }),
    });
    const listDetail = ariaList.__skeleton('detail-songs', 5, { showIndex: true, showMeta: true });
    assert.ok(listDetail.includes('sk-detail-hero-wrap'));
    assert.ok(listDetail.includes('sk-detail-hero-art'));
    assert.ok(listDetail.includes('sk-detail-filter-bar'));
    assert.ok(listDetail.includes('sk-detail-list'));
    assert.equal((listDetail.match(/class="sk-row"/g) || []).length, 5);

    const { Aria: ariaLattice } = createHarness({
        aria_song_gallery_prefs_v1: JSON.stringify({ viewStyle: 'lattice', density: 'poster' }),
        aria_pl_gallery_prefs_v1: JSON.stringify({ viewStyle: 'stage', density: 'cozy' }),
    });
    const latticeDetail = ariaLattice.__skeleton('detail-songs', 6, { skipHero: true, skipFilterBar: true });
    assert.equal(latticeDetail.includes('sk-detail-hero-wrap'), false);
    assert.equal(latticeDetail.includes('sk-detail-filter-bar'), false);
    assert.match(latticeDetail, /class="sk-song-lattice-grid is-sleeve-grid" data-view-mode="lattice" data-density="poster"/);

    const stageCards = ariaLattice.__skeleton('sleeve-cards', 8, { showUniBar: true });
    assert.ok(stageCards.includes('sk-uni-bar'));
    assert.ok(stageCards.includes('sk-uni-stage'));

    assert.match(RANKINGS_CSS, /\.sk-detail-hero-art\s*\{\s*width:\s*136px;\s*height:\s*136px;/);
    assert.match(RANKINGS_CSS, /\.sk-song-lattice-grid\[data-density="poster"\]/);
});

test('ink-image exports replayContainer, scrollToMatch, and cancelScroll with nonlinear easing', () => {
    const rafs = [];
    const canceled = [];
    let fakeNow = 0;
    const Aria = {};
    const sandbox = {
        Aria,
        globalThis: null,
        window: {
            matchMedia: () => ({ matches: false }),
        },
        performance: { now: () => fakeNow },
        requestAnimationFrame: (fn) => {
            const id = rafs.length + 1;
            rafs.push({ id, fn });
            return id;
        },
        cancelAnimationFrame: (id) => canceled.push(id),
        setTimeout,
        clearTimeout,
        Math,
        Date,
    };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(INK_SRC, sandbox, { filename: '005b-ink-image.js' });
    assert.equal(typeof Aria.inkImage.replayContainer, 'function');
    assert.equal(typeof Aria.inkImage.scrollToMatch, 'function');
    assert.equal(typeof Aria.inkImage.cancelScroll, 'function');
    assert.equal(Aria.inkImage.replayContainer(null), 0);

    const scroller = {
        isConnected: true,
        scrollHeight: 1200,
        clientHeight: 500,
        scrollTop: 0,
        classList: { contains: () => false },
        querySelectorAll: () => [],
    };
    const atTop = { get scrollTop() { throw new Error('切源写入后不应强制同步回流'); } };
    Aria.inkImage.scrollToMatch(atTop, { savedTop: 0, hasSaved: true, fromTop: 0 });
    assert.equal(rafs.length, 0, '同在顶部时无需滚动');
    Aria.inkImage.scrollToMatch(scroller, { savedTop: 950, hasSaved: true, preferPlaying: true });
    assert.equal(rafs.length, 1);
    rafs[0].fn();
    assert.equal(scroller.scrollTop, 0, 'scroll must ease nonlinearly instead of snapping immediately');
    fakeNow = 170;
    rafs[1].fn();
    assert.ok(scroller.scrollTop > 350 && scroller.scrollTop < 700, 'easeOutQuart midpoint must exceed linear halfway');
    fakeNow = 600;
    rafs[2].fn();
    assert.equal(scroller.scrollTop, 700, 'savedTop must clamp to scrollHeight - clientHeight');

    Aria.inkImage.scrollToMatch(scroller, { savedTop: 120, hasSaved: true });
    const pendingId = rafs[rafs.length - 1].id;
    Aria.inkImage.cancelScroll(scroller);
    assert.ok(canceled.includes(pendingId), 'cancelScroll must cancel pending rAF');

    assert.match(RANKINGS_CSS, /@keyframes\s+ink-text-reveal\s*\{/);
    assert.match(RANKINGS_CSS, /\.aria-ink-underlay\.is-mosaic-underlay\s*\{/);
    assert.match(RANKINGS_CSS, /\.pl-art-mosaic\[data-aria-ink-group="reveal"\]\s*\{/);
    const hpSrc = fs.readFileSync(path.join(REPO, 'web/src/app/325-hot-playlists.js'), 'utf8');
    assert.match(hpSrc, /if\s*\(hpPendingSourceFx\s*&&\s*!hpState\.loading\)/);

    const homeSrc = fs.readFileSync(path.join(REPO, 'web/src/app/337-home-workspace.js'), 'utf8');
    const a4Css = fs.readFileSync(path.join(REPO, 'web/src/styles/aria4-shell.css'), 'utf8');
    assert.match(homeSrc, /a4-record-underlay/);
    assert.match(homeSrc, /is-shelf-swap/);
    assert.match(homeSrc, /a4-record-tab-ink/);
    assert.match(homeSrc, /computeHomeRenderSig/);
    assert.match(a4Css, /@property --a4-wash\s*\{\s*syntax:\s*'<color>';\s*inherits:\s*false;/);
    assert.match(a4Css, /@property --a4-light\s*\{\s*syntax:\s*'<color>';\s*inherits:\s*false;/);
    assert.match(a4Css, /@keyframes\s+a4SleeveInkIn\s*\{/);
    assert.match(a4Css, /@keyframes\s+a4MetaSwapIn\s*\{/);
    const pgCss = fs.readFileSync(path.join(REPO, 'web/src/styles/playlist-gallery.css'), 'utf8');
    const badgeBlock = /\.pl-sleeve-badge\s*\{([^}]*)\}/.exec(pgCss);
    assert.ok(badgeBlock && !badgeBlock[1].includes('backdrop-filter'), 'per-card badge must not run live backdrop-filter');
    const stageBlock = /\.a4-record-stage\s*\{([^}]*)\}/.exec(a4Css);
    assert.ok(stageBlock && !/^\s*mask-image\s*:/m.test(stageBlock[1]), '3D record stage must not allocate full-viewport mask-image');
    const roomBlock = /\.a4-record-room\s*\{([^}]*)\}/.exec(a4Css);
    assert.ok(roomBlock && !roomBlock[1].includes('--a4-wash 560ms'), 'record room must not repaint full-screen radial gradient every frame');
    const hubCss = fs.readFileSync(path.join(REPO, 'web/src/styles/workspace-hub.css'), 'utf8');
    assert.match(hubCss, /#rankingsOverlay \.rank-board-grid:not\(\.is-sleeve-grid\)/);
    assert.match(RANKINGS_CSS, /\.sk-song-lattice-grid\[data-view-mode="classic"\]\[data-density="poster"\]/);
    assert.match(INK_SRC, /const isBurst = prevWaveTs > 0 && \(nowTs - prevWaveTs\) < 180;/);
    const { Aria: ariaLegacy } = createHarness({ aria_song_view: '1' });
    assert.match(ariaLegacy.__skeleton('detail-songs', 6), /data-view-mode="classic"/);
});

test('mode, song, and page switches avoid redundant reflow, double blur, and repeated parses', () => {
    const visSrc = fs.readFileSync(path.join(REPO, 'web/src/core/visualizers/VisualizerManager.js'), 'utf8');
    const parkIdx = visSrc.indexOf('const parkWidth =');
    const removeIdx = visSrc.indexOf('this.container.classList.remove(cls);');
    assert.ok(parkIdx > 0 && removeIdx > parkIdx, 'VisualizerManager must read clientWidth/Height before removing helper classes');

    const vmSrc = fs.readFileSync(path.join(REPO, 'web/src/app/220-shortcuts-viewmode.js'), 'utf8');
    const toggleIdx = vmSrc.indexOf("document.body.classList.toggle('vis-opaque-bg'");
    const switchIdx = vmSrc.indexOf('mainVisManager.switchMode(mode, playerContainer);');
    assert.ok(toggleIdx > 0 && switchIdx > toggleIdx, 'vis-opaque-bg must toggle before switchMode');
    assert.match(vmSrc, /if \(!didRenderWordcloud\)/);

    const txSrc = fs.readFileSync(path.join(REPO, 'web/src/ui/modeTransition.js'), 'utf8');
    assert.match(txSrc, /if \(toMode === 'tempera'\)/);

    const bgSrc = fs.readFileSync(path.join(REPO, 'web/src/app/100-cover-background.js'), 'utf8');
    assert.match(bgSrc, /const MAX_PREBAKE_CACHE = 48;/);
    assert.equal(bgSrc.includes("const tmp = document.createElement('canvas')"), false, 'generatePrebakedBlurBackground must bake in a single canvas pass');
    assert.match(bgSrc, /activeLayer\.dataset\.bgSig === bgSig/);

    const psSrc = fs.readFileSync(path.join(REPO, 'web/src/app/40-playback-state.js'), 'utf8');
    assert.match(psSrc, /let _lyricOffsetsCache = null;/);
    assert.match(psSrc, /_loadLyricOffsetsCache\(\)/);

    const lrSrc = fs.readFileSync(path.join(REPO, 'web/src/app/20-lyrics-render.js'), 'utf8');
    assert.match(lrSrc, /if \(scrollEl && scrollEl\.firstChild\) scrollEl\.replaceChildren\(\);/);
    assert.match(lrSrc, /const wasThrottled =/);

    const hubSrc = fs.readFileSync(path.join(REPO, 'web/src/app/315-workspace-hub.js'), 'utf8');
    assert.match(hubSrc, /if \(left\.firstChild\) left\.replaceChildren\(\);/);
});

test('300fps global stability invariants across stage, hub, visualizers, and CSS compositor', () => {
    const visSrc = fs.readFileSync(path.join(REPO, 'web/src/core/visualizers/VisualizerManager.js'), 'utf8');
    assert.match(visSrc, /this\._pendingDestroys\s*=\s*new Set\(\)/, 'WebGL teardown should be deferred off switch frame 0');

    const lpSrc = fs.readFileSync(path.join(REPO, 'web/src/core/visualizers/LetterpressVisualizer.js'), 'utf8');
    assert.match(lpSrc, /document\.fonts\.status !== 'loaded'/, 'Letterpress must not re-run fitBody when fonts are already loaded');
    assert.match(lpSrc, /Math\.abs\(w - this\._caseW\) <= 6 && Math\.abs\(h - this\._caseH\) <= 6/, 'Letterpress onResize must skip no-op ResizeObserver ticks');

    const prismSrc = fs.readFileSync(path.join(REPO, 'web/src/core/visualizers/PrismVisualizer.js'), 'utf8');
    assert.match(prismSrc, /this\._canvas\.width === cw && this\._canvas\.height === ch && this\._dpr === nextDpr/, 'Prism onResize must skip identical canvas size');
    assert.match(prismSrc, /this\._hasRenderedOnce/, 'Prism must avoid 3x synchronous renders before start() rAF');

    const fsSrc = fs.readFileSync(path.join(REPO, 'web/src/app/190-settings-fontsize.js'), 'utf8');
    assert.match(fsSrc, /_writeStyleIfChanged\('lyric-font-style'/);
    assert.match(fsSrc, /_writeStyleIfChanged\('lyric-highlight-style'/);
    assert.match(fsSrc, /const bakeSize = usePrebaked \? 96 : 128;/);

    const bootSrc = fs.readFileSync(path.join(REPO, 'web/src/app/180-boot-config.js'), 'utf8');
    assert.match(bootSrc, /let _perfSettingsCache = null;/, 'getPerformanceSettings must be memory-cached');
    assert.match(bootSrc, /_debugHudRows/, 'Debug HUD must diff-update cached text nodes');

    const setSrc = fs.readFileSync(path.join(REPO, 'web/src/app/200-settings-panel.js'), 'utf8');
    assert.match(setSrc, /flushDeferredSettingsRefresh/, 'Settings open must defer full 9-tab DOM sweep off frame 1');

    const hubSrc = fs.readFileSync(path.join(REPO, 'web/src/app/315-workspace-hub.js'), 'utf8');
    assert.equal(hubSrc.includes('void document.body.offsetWidth'), false, 'bar morph finish must not force whole-body reflow');
    assert.equal(hubSrc.includes('void lyricEl.offsetWidth'), false, 'bottom bar lyric swap must not force sync reflow');
    assert.match(hubSrc, /railItemMetrics/, 'rail indicator must batch-cache geometry');
    assert.match(hubSrc, /mountSegmentedTabController\(meta\.overlayId\)/, 'route switch must scope segmented mount to target overlay');

    const energySrc = fs.readFileSync(path.join(REPO, 'web/src/app/306-energy-motion.js'), 'utf8');
    assert.match(energySrc, /if \(isHubOpen === lastHubOpen\) return;/, 'energyMotion body observer must ignore non-hub class toggles');

    const wcSrc = fs.readFileSync(path.join(REPO, 'web/src/app/57-wordcloud-camera.js'), 'utf8');
    assert.equal(wcSrc.includes("const LYRICS_LINE_TRANS_PROP = 'filter,"), false, 'lyric lines must not transition filter on every line switch');

    const galSrc = fs.readFileSync(path.join(REPO, 'web/src/ui/playlistGalleryView.js'), 'utf8');
    assert.match(galSrc, /let activeTiltRect = null;/, 'gallery tilt must cache bounding rect instead of reading per rAF');

    const hubCss = fs.readFileSync(path.join(REPO, 'web/src/styles/workspace-hub.css'), 'utf8');
    assert.match(hubCss, /content-visibility:\s*hidden;/, 'cold Hub overlays must skip offscreen layout/paint');
    const a4Css = fs.readFileSync(path.join(REPO, 'web/src/styles/aria4-shell.css'), 'utf8');
    assert.match(a4Css, /body\.aria-ws-playing #ariaHomeOverlay\.visible \.a4-record-dot:not\(\[hidden\]\)/, 'pulse dot must only animate while playing on visible Home');
    const viewCss = fs.readFileSync(path.join(REPO, 'web/src/styles/viewmode.css'), 'utf8');
    assert.match(viewCss, /\.view-flyin \.blur-background:not\(\.is-prebaked\)/, 'prebaked blur backgrounds must not run live CSS blur');
    const baseCss = fs.readFileSync(path.join(REPO, 'web/src/styles/base.css'), 'utf8');
    assert.equal(baseCss.includes('filter 0.35s ease'), false, 'lyric lines must not animate Gaussian blur filter');
});

test('daily recommend lattice rapid-switch invariants: in-place pooling, zero leak, slot alignment, zero width layout transition', () => {
    const detailSrc = fs.readFileSync(path.join(REPO, 'web/src/ui/playlistDetailShell.js'), 'utf8');
    assert.match(detailSrc, /export function patchDetailContainerSongs\(/, 'detail shell must support in-place song/card pool patching');
    assert.match(detailSrc, /cleanupSleeveEffects\(\);/, 'detail shell must tear down window.resize / scroll listeners to prevent detached DOM leaks');
    assert.match(detailSrc, /skipInitialAura:\s*true/, 'song gallery must not duplicate Hero aura sampling on mount');

    const rankSrc = fs.readFileSync(path.join(REPO, 'web/src/app/258-rankings.js'), 'utf8');
    assert.match(rankSrc, /if \(opts\.sourceSwitch && patchDetailContainerSongs\(listEl, detailOpts\)\)/, 'source switch must hit in-place card pool fast path');
    assert.match(rankSrc, /ensureRankListDelegation\(listEl\)/, 'song rows must use single delegated click listener');

    const pgCoreSrc = fs.readFileSync(path.join(REPO, 'web/src/core/playlistGallery.js'), 'utf8');
    assert.match(pgCoreSrc, /export function cancelAuraRgb\(/, 'playlistGallery must export cancelAuraRgb');
    assert.match(pgCoreSrc, /\(ts - lastPaintAt\) < 36/, 'transitionAuraRgb must throttle gradient style writes (~28Hz)');
    assert.equal(pgCoreSrc.includes('void thumb.offsetWidth'), false, 'syncSegmentedThumb must not force synchronous reflow');

    assert.match(INK_SRC, /function collectSlotNodes\(root\)/, 'ink-image must index prevCovers by card slot to prevent 1-slot shift on missing covers');
    assert.match(INK_SRC, /function flushWaveBatch\(root\)/, 'ink-image must batch-clean waves instead of 40 staggered DOM mutations');
    assert.match(INK_SRC, /const _lastRootWidthMap = new WeakMap\(\)/, 'ink-image must cache root width before DOM writes');

    const pgCss = fs.readFileSync(path.join(REPO, 'web/src/styles/playlist-gallery.css'), 'utf8');
    const cardBlock = /html#ariaRoot \.pl-sleeve-card\s*\{([^}]*)\}/.exec(pgCss);
    assert.ok(cardBlock && !cardBlock[1].includes('content-visibility: visible !important'), 'base .pl-sleeve-card must not override content-visibility: auto');
    assert.match(pgCss, /html#ariaRoot \.pl-song-sleeve-card\[hidden\]\s*\{\s*display:\s*none !important;\s*\}/);
    const plThumb = /\.pl-seg-thumb\s*\{([^}]*)\}/.exec(pgCss);
    assert.ok(plThumb && !plThumb[1].includes('width 280ms'), '.pl-seg-thumb must not transition layout property width');

    const hubCss = fs.readFileSync(path.join(REPO, 'web/src/styles/workspace-hub.css'), 'utf8');
    const segThumb = /\.aria-seg-thumb\s*\{([^}]*)\}/.exec(hubCss);
    assert.ok(segThumb && !segThumb[1].includes('width var(--d-slow)'), '.aria-seg-thumb must not transition layout property width');

    const aiCss = fs.readFileSync(path.join(REPO, 'web/src/styles/ai.css'), 'utf8');
    const srcBtn = /\.source-btn\s*\{([^}]*)\}/.exec(aiCss);
    assert.ok(srcBtn && !srcBtn[1].includes('backdrop-filter var(--d-slow)'), '.source-btn must not animate backdrop-filter');
});

test('cloud playlist detail back navigation, sibling overlay instant exit, Kugou dedup, and meta separator', () => {
    const plSrc = fs.readFileSync(path.join(REPO, 'web/src/app/130-playlists.js'), 'utf8');
    const fnStart = plSrc.indexOf('async function renderSelfPlatSongs(');
    const fnBody = plSrc.slice(fnStart, fnStart + 800);
    assert.match(fnBody, /playlistBackBtn\?\.classList\.add\('visible'\);/, 'renderSelfPlatSongs must show #playlistBackBtn so top-bar back leaves detail instead of skipping hub');
    assert.match(plSrc, /let selfPlatReturnTarget = 'list';/, 'cloud playlist back target must be tracked without clobbering __playlistBackHook');
    assert.match(plSrc, /function handlePlaylistBack\(\)/);
    assert.match(plSrc, /useDefaultPlaceholder\s*=\s*Boolean\(selfPlatState\.card && selfPlatState\.card\.isDefaultFav && hasSongCovers\)/);

    const hubSrc = fs.readFileSync(path.join(REPO, 'web/src/app/315-workspace-hub.js'), 'utf8');
    assert.match(hubSrc, /const isSubpageSwap = Boolean\(meta\.isSubpage \|\| prevMeta\?\.isSubpage\);/);
    assert.match(hubSrc, /closeOtherHubOverlays\(meta\.overlayId, dir, !isSubpageSwap\);/);

    const shSrc = fs.readFileSync(path.join(REPO, 'web/src/app/selfhost-runtime.js'), 'utf8');
    // 直接执行当前筛选逻辑，避免把已移除的局部变量名当作去重行为。
    assert.match(shSrc, /selectKugouPlaylistItems\(kugouListItems\(pl\.data\)\)/);
    const helpers = shSrc.slice(shSrc.indexOf('function kugouSongCount('), shSrc.indexOf('async function kugouSongs('));
    const select = vm.runInNewContext(helpers + '\nselectKugouPlaylistItems');
    const empty = { is_def: 1, id: 'a', count: 0 };
    const liked = { is_def: 2, id: 'b', count: 8 };
    const custom = { id: 'c', count: 2 };
    assert.deepEqual(Array.from(select([empty, liked, custom, { ...custom }])), [liked, custom]);
    assert.equal(select([empty, { ...liked, count: 0 }]).length, 1);
    assert.deepEqual(Array.from(select([{ ...empty, count: 5 }, liked])), [{ ...empty, count: 5 }, liked]);

    const rankSrc = fs.readFileSync(path.join(REPO, 'web/src/app/258-rankings.js'), 'utf8');
    assert.match(rankSrc, /return d \? `\$\{b\} · \$\{d\}` : b;/);

    const detailSrc = fs.readFileSync(path.join(REPO, 'web/src/ui/playlistDetailShell.js'), 'utf8');
    assert.match(detailSrc, /\.join\(' · '\)/);
});
