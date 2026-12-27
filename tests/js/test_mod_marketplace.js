import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
    applyActiveAppearanceMods,
    clearAllAppearanceMods,
    getActiveModStyleIds,
    validateModCss,
} from '../../web/src/core/modRuntime.js';
import { buildSandboxedSrcdoc } from '../../web/src/core/visualizers/SandboxedModVisualizer.js';
import {
    STUDIO_TABS,
    HUB_OVERLAY_IDS,
    PERSISTABLE_ROUTES,
    ROUTE_META,
    routeForOverlay,
} from '../../web/src/core/workspaceRouter.js';

function createFakeDoc() {
    const props = new Map();
    const attrs = new Map();
    const styles = [];
    const extras = [];
    const listeners = [];

    const makeEl = (tag) => {
        const el = {
            tagName: tag.toUpperCase(),
            className: '',
            _attrs: {},
            children: [],
            textContent: '',
            innerHTML: '',
            style: {
                cssText: '',
                setProperty(k, v) { this[k] = String(v); },
                removeProperty(k) { delete this[k]; },
            },
            get firstChild() { return this.children[0] || null; },
            appendChild(child) {
                child.parentNode = this;
                this.children.push(child);
                return child;
            },
            removeChild(child) {
                const idx = this.children.indexOf(child);
                if (idx >= 0) this.children.splice(idx, 1);
                child.parentNode = null;
                return child;
            },
            querySelector(sel) {
                if (sel.startsWith('.')) {
                    const cls = sel.slice(1);
                    for (const c of this.children) {
                        if (String(c.className || '').split(/\s+/).includes(cls)) return c;
                        if (typeof c.querySelector === 'function') {
                            const nested = c.querySelector(sel);
                            if (nested) return nested;
                        }
                    }
                }
                return null;
            },
            setAttribute(k, v) { this._attrs[k] = String(v); },
            getAttribute(k) { return this._attrs[k] || null; },
            remove() {
                if (this.parentNode && typeof this.parentNode.removeChild === 'function') {
                    this.parentNode.removeChild(this);
                }
                const si = styles.indexOf(this);
                if (si >= 0) styles.splice(si, 1);
                const ei = extras.indexOf(this);
                if (ei >= 0) extras.splice(ei, 1);
            },
        };
        return el;
    };
    const styleObj = {
        setProperty(k, v) { props.set(k, String(v)); },
        removeProperty(k) { props.delete(k); },
        getPropertyValue(k) { return props.get(k) || ''; },
    };
    const bodyProps = new Map();
    const doc = {
        documentElement: {
            style: styleObj,
            setAttribute(k, v) { attrs.set(k, String(v)); },
            removeAttribute(k) { attrs.delete(k); },
            getAttribute(k) { return attrs.get(k) || null; },
        },
        body: {
            style: {
                setProperty(k, v) { bodyProps.set(k, String(v)); },
                removeProperty(k) { bodyProps.delete(k); },
                getPropertyValue(k) { return bodyProps.get(k) || ''; },
            },
            appendChild(el) { extras.push(el); return el; },
        },
        head: {
            appendChild(el) { styles.push(el); return el; },
        },
        createElement(tag) {
            return makeEl(tag);
        },
        getElementById() { return null; },
        querySelector() { return null; },
        querySelectorAll(sel) {
            if (sel === 'style[data-aria-mod]') return [...styles];
            if (sel.includes('data-aria-mod-svg')) return [...extras];
            return [];
        },
        addEventListener(type, fn, opts) {
            listeners.push({ type, fn, opts });
        },
        removeEventListener(type, fn) {
            const idx = listeners.findIndex((l) => l.type === type && l.fn === fn);
            if (idx >= 0) listeners.splice(idx, 1);
        },
    };
    return { doc, props, attrs, bodyProps, styles, extras, listeners };
}

test('validateModCss rejects remote URLs, @import, expression(), and scripts', () => {
    assert.equal(validateModCss('.mm-card { border-radius: 8px; }').ok, true);
    assert.equal(validateModCss('.x { background: url(/api/mods/asset/foo/bg.png); }').ok, true);
    assert.equal(validateModCss('@import "https://evil.example/a.css";').ok, false);
    assert.equal(validateModCss('.x { background: url(https://evil.example/p.png); }').ok, false);
    assert.equal(validateModCss('.x { width: expression(1+1); }').ok, false);
    assert.equal(validateModCss('.x { background: url(javascript:alert(1)); }').ok, false);
});

test('applyActiveAppearanceMods mounts L2+ styles/tokens/window/layout/script and cleanly rolls back', () => {
    const { doc, props, attrs, bodyProps, styles, extras, listeners } = createFakeDoc();
    let tornDown = false;
    globalThis.__testModTeardown = () => { tornDown = true; };
    try {
        const res = applyActiveAppearanceMods([
            {
                id: 'demo-layout-mod',
                tokens: { '--aria-accent': '#38bdf8', '--not-allowed': 'red' },
                window: {
                    titlebarHeight: 42,
                    windowRadius: 16,
                    titlebarStyle: 'macos-dots',
                    chromePreset: 'liquid-glass',
                    controlsPosition: 'left',
                },
                layout: {
                    railMode: 'm3-rail',
                    bottomBarStyle: 'floating-pill',
                    stageLayout: 'm3-split',
                    dynamicColor: true,
                },
                settings: { scheme: 'light', ripple: true },
                css: '.mm-card { border-radius: 12px; }',
                script: `
                    ctx.setVar('--demo-custom', '12px');
                    ctx.setAttr('data-aria-mod-custom', 'yes');
                    ctx.addSvgDefs('<svg><defs></defs></svg>');
                    ctx.on(ctx.doc, 'pointerdown', () => {});
                    ctx.onCleanup(() => { globalThis.__testModTeardown(); });
                `,
            },
            {
                id: 'evil-mod',
                css: '.x { background: url(https://evil.invalid/leak.png); }',
            },
        ], { doc });

        assert.deepEqual(res.mounted, ['demo-layout-mod']);
        assert.equal(res.rejected.length, 1);
        assert.equal(res.rejected[0].id, 'evil-mod');
        assert.equal(styles.length, 1);
        assert.equal(extras.length, 1);
        assert.equal(listeners.length, 1);
        assert.equal(props.get('--aria-accent'), '#38bdf8');
        assert.equal(props.get('--demo-custom'), '12px');
        assert.equal(props.has('--not-allowed'), false);
        assert.equal(props.get('--titlebar-height'), '42px');
        assert.equal(bodyProps.get('--titlebar-height'), '42px');
        assert.equal(attrs.get('data-aria-mod-titlebar'), 'macos-dots');
        assert.equal(attrs.get('data-aria-mod-controls'), 'left');
        assert.equal(attrs.get('data-aria-mod-rail'), 'm3-rail');
        assert.equal(attrs.get('data-aria-mod-bottombar'), 'floating-pill');
        assert.equal(attrs.get('data-aria-mod-cfg-scheme'), 'light');
        assert.equal(attrs.get('data-aria-mod-custom'), 'yes');
        assert.deepEqual(getActiveModStyleIds(), ['demo-layout-mod']);

        const clr = clearAllAppearanceMods({ doc });
        assert.equal(clr.clearedStyles, 1);
        assert.ok(clr.ranCleanups >= 3);
        assert.equal(tornDown, true);
        assert.equal(styles.length, 0);
        assert.equal(extras.length, 0);
        assert.equal(listeners.length, 0);
        assert.equal(props.size, 0);
        assert.equal(attrs.size, 0);
    } finally {
        delete globalThis.__testModTeardown;
    }
});

test('buildSandboxedSrcdoc injects strict network-blocking CSP into community lyric visualizers', () => {
    const html = '<!doctype html><html><head><title>Demo</title></head><body><canvas id="c"></canvas></body></html>';
    const wrapped = buildSandboxedSrcdoc(html);
    assert.match(wrapped, /Content-Security-Policy/);
    assert.match(wrapped, /default-src 'none'/);
    assert.match(wrapped, /connect-src 'none'/);
});

test('all flagship appearance CSS files pass static security validation', () => {
    for (const rel of [
        'mods/google-material-ui/theme.css',
        'mods/ios26-liquid-glass/theme.css',
    ]) {
        const css = readFileSync(resolve(process.cwd(), rel), 'utf8');
        const check = validateModCss(css);
        assert.equal(check.ok, true, `${rel} failed CSS check: ${check.errors.join(', ')}`);
    }
});

test('ios26-liquid-glass v4 mounts WebGL2 optics canvas, portal/liquid listeners and rolls back cleanly', () => {
    const { doc, props, attrs, styles, extras, listeners } = createFakeDoc();
    const manifest = JSON.parse(readFileSync(resolve(process.cwd(), 'mods/ios26-liquid-glass/manifest.json'), 'utf8'));
    const css = readFileSync(resolve(process.cwd(), 'mods/ios26-liquid-glass/theme.css'), 'utf8');
    const script = readFileSync(resolve(process.cwd(), 'mods/ios26-liquid-glass/mod.js'), 'utf8');
    assert.equal(manifest.tier, 'L2+');
    assert.equal(css.includes('var(--lg-filter)'), false, 'WebGL2 v4 must not use CPU-stalling SVG backdrop-filter url(#...)');

    const mounted = applyActiveAppearanceMods([{
        id: manifest.id,
        tokens: manifest.tokens,
        window: manifest.window,
        layout: manifest.layout,
        settings: {
            glassTone: 'apple-light',
            opticsLevel: 'prism',
            liquidFlow: 'vivid',
            railStyle: 'floating-rail',
            bottomDock: 'apple-pill',
            portalLens: true,
        },
        css,
        script,
    }], { doc });
    assert.deepEqual(mounted.mounted, ['ios26-liquid-glass']);
    assert.equal(mounted.rejected.length, 0);
    assert.equal(styles.length, 1);
    assert.equal(extras.length, 1);
    assert.equal(extras[0].id, 'ariaLgWebglCanvas');
    assert.ok(listeners.length >= 4);
    assert.equal(props.get('--lg-rail-w'), '84px');
    assert.equal(props.get('--lg-blur'), '6px');
    assert.equal(attrs.get('data-aria-mod-chrome'), 'liquid-glass');
    assert.equal(attrs.get('data-aria-mod-mode'), 'light');
    assert.equal(attrs.get('data-aria-mod-stage-luma'), 'light');
    assert.equal(attrs.get('data-aria-mod-optics'), 'prism');
    assert.equal(attrs.get('data-aria-mod-rail'), 'floating-rail');
    assert.equal(attrs.get('data-aria-mod-bottombar'), 'apple-pill');
    assert.equal(attrs.get('data-aria-mod-fx'), '1');

    const restored = applyActiveAppearanceMods([], { doc });
    assert.deepEqual(restored.mounted, []);
    assert.equal(styles.length, 0);
    assert.equal(extras.length, 0);
    assert.equal(listeners.length, 0);
    assert.equal(props.size, 0);
    assert.equal(attrs.size, 0);
});

test('google-material-ui v4.0 mounts Material 3 Expressive springs, wavy bars, shapes, vibrant toolbar and rolls back cleanly', () => {
    const { doc, props, attrs, styles, listeners } = createFakeDoc();
    const waveChildren = { ariaWsProgFill: [], progress: [], bottomProgressBar: [] };
    const makeFillHost = (id) => ({
        id,
        style: {
            _p: {},
            setProperty(k, v) { this._p[k] = String(v); },
            removeProperty(k) { delete this._p[k]; },
        },
        appendChild(el) {
            el.parentNode = this;
            waveChildren[id].push(el);
            return el;
        },
        removeChild(el) {
            const idx = waveChildren[id].indexOf(el);
            if (idx >= 0) waveChildren[id].splice(idx, 1);
            el.parentNode = null;
            return el;
        },
        querySelector(sel) {
            const cls = sel.startsWith('.') ? sel.slice(1) : sel;
            return waveChildren[id].find((c) => String(c.className || '').split(/\s+/).includes(cls)) || null;
        },
    });
    const fakeChorusMarker = {
        className: 'chorus-marker',
        dataset: {},
        style: {
            left: '25.00%',
            width: '30.00%',
            zIndex: '10',
            background: 'rgba(255, 204, 51, 0.88)',
            boxShadow: '0 0 10px rgba(255, 204, 51, 0.7)',
            setProperty(k, v) {
                const camel = k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
                this[camel] = String(v);
            },
        },
    };
    const fakeProgressTrack = {
        id: 'progressTrack',
        clientWidth: 260,
        querySelectorAll(sel) {
            return sel === '.chorus-marker' ? [fakeChorusMarker] : [];
        },
    };
    const fillHosts = {
        ariaWsProgFill: makeFillHost('ariaWsProgFill'),
        progress: makeFillHost('progress'),
        bottomProgressBar: makeFillHost('bottomProgressBar'),
        progressTrack: fakeProgressTrack,
    };
    doc.getElementById = (id) => fillHosts[id] || null;

    const manifest = JSON.parse(readFileSync(resolve(process.cwd(), 'mods/google-material-ui/manifest.json'), 'utf8'));
    const css = readFileSync(resolve(process.cwd(), 'mods/google-material-ui/theme.css'), 'utf8');
    const script = readFileSync(resolve(process.cwd(), 'mods/google-material-ui/mod.js'), 'utf8');
    const origManifest = JSON.parse(readFileSync(resolve(process.cwd(), 'mods/aria-original-ui/manifest.json'), 'utf8'));
    assert.equal(origManifest.nativeBaseline, true);
    assert.deepEqual(origManifest.styles, []);
    assert.equal(manifest.tier, 'L2+');
    assert.match(manifest.name, /Expressive/);
    assert.match(css, /--md-spring-spatial-default:\s*linear\(/);
    assert.match(css, /@keyframes m3eWaveSlide28/);
    assert.match(css, /@keyframes m3eChorusCounter28/);

    const mounted = applyActiveAppearanceMods([{
        id: manifest.id,
        tokens: manifest.tokens,
        window: manifest.window,
        layout: manifest.layout,
        settings: {
            scheme: 'expressive-berry-light',
            motionScheme: 'expressive',
            artworkShape: 'cookie-12',
            toolbarStyle: 'vibrant',
            railLayout: 'm3-rail',
            bottomDock: 'floating-pill',
            stageCard: 'm3-split',
            wavyProgress: true,
            ripple: true,
        },
        css,
        script,
    }], { doc });
    assert.deepEqual(mounted.mounted, ['google-material-ui']);
    assert.equal(mounted.rejected.length, 0);
    assert.equal(styles.length, 1);
    assert.equal(props.get('--aria-glass-blur'), '0px');
    assert.equal(props.get('--titlebar-height'), '54px');
    assert.equal(props.get('--md-rail-w'), '88px');
    assert.ok(props.get('--md-vibrant-dock-bg'));
    assert.ok(props.get('--md-vibrant-fab-bg'));
    assert.equal(attrs.get('data-aria-mod-chrome'), 'material3');
    assert.equal(attrs.get('data-aria-mod-mode'), 'light');
    assert.equal(attrs.get('data-aria-mod-motion'), 'expressive');
    assert.equal(attrs.get('data-aria-mod-shape'), 'cookie-12');
    assert.equal(attrs.get('data-aria-mod-toolbar'), 'vibrant');
    assert.equal(attrs.get('data-aria-mod-wavy'), '1');
    assert.equal(attrs.get('data-aria-mod-rail'), 'm3-rail');
    assert.equal(attrs.get('data-aria-mod-bottombar'), 'floating-pill');
    assert.equal(attrs.get('data-aria-mod-stage'), 'm3-split');
    assert.equal(waveChildren.ariaWsProgFill.length, 2);
    assert.equal(waveChildren.progress.length, 2);
    assert.equal(waveChildren.bottomProgressBar.length, 2);
    assert.equal(fillHosts.progress.style._p['--m3e-track-w'], '260px');
    const waveLayer = fillHosts.progress.querySelector('.m3e-wave-layer');
    const waveRail = waveLayer.querySelector('.m3e-chorus-rail');
    assert.equal(waveRail.children.length, 1);
    assert.equal(waveRail.children[0].style.left, '25.00%');
    assert.equal(waveRail.children[0].style.width, '30.00%');
    assert.equal(fakeChorusMarker.style.zIndex, '2');
    assert.ok(listeners.length >= 1);

    // Switching to aria-original-ui emits empty appearanceMods -> complete zero-leak rollback
    const restored = applyActiveAppearanceMods([], { doc });
    assert.deepEqual(restored.mounted, []);
    assert.equal(styles.length, 0);
    assert.equal(listeners.length, 0);
    assert.equal(props.size, 0);
    assert.equal(attrs.size, 0);
    assert.equal(waveChildren.ariaWsProgFill.length, 0);
    assert.equal(waveChildren.progress.length, 0);
    assert.equal(waveChildren.bottomProgressBar.length, 0);
    assert.equal(fakeChorusMarker.style.zIndex, '10');
});

test('workspaceRouter registers mods marketplace route cleanly', () => {
    assert.ok(HUB_OVERLAY_IDS.includes('modMarketplaceOverlay'));
    assert.equal(ROUTE_META.mods.workspace, 'studio');
    assert.ok(STUDIO_TABS.some((t) => t.id === 'mods' && t.overlayId === 'modMarketplaceOverlay'));
    assert.ok(PERSISTABLE_ROUTES.includes('mods'));
    assert.equal(ROUTE_META.mods.overlayId, 'modMarketplaceOverlay');
    assert.equal(routeForOverlay('modMarketplaceOverlay'), 'mods');
});
