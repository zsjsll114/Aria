import test from 'node:test';
import assert from 'node:assert/strict';

import {
    TIER_HIDDEN,
    TIER_IDLE,
    TIER_NONE,
    backgroundThrottleSnapshot,
    installBackgroundThrottle,
    isBackgroundHidden,
    isFullscreenGameActive,
    isNativeWindowOccluded,
    isWindowHidden,
    registerThrottleTarget,
    setNativeWindowOccluded,
    setStageOccluded,
    syncBackgroundThrottle,
    unregisterThrottleTarget,
} from '../../web/src/core/backgroundThrottle.js';
import { PVBackground } from '../../web/src/core/pvEngine/PVBackground.js';

function createFakeEnv() {
    const classes = new Set();
    const attrs = new Map();
    const winListeners = new Map();
    const docListeners = new Map();
    const dispatched = [];
    let hidden = false;
    let focused = true;

    const add = (map, type, fn) => {
        if (!map.has(type)) map.set(type, new Set());
        map.get(type).add(fn);
    };
    const remove = (map, type, fn) => {
        const s = map.get(type);
        if (s) s.delete(fn);
    };
    const fire = (map, type, ev = {}) => {
        const s = map.get(type);
        if (!s) return;
        for (const fn of Array.from(s)) fn(ev);
    };

    const doc = {
        get hidden() { return hidden; },
        set hidden(v) { hidden = !!v; },
        hasFocus: () => focused,
        setFocused: (v) => { focused = !!v; },
        documentElement: {
            classList: {
                toggle: (cls, force) => {
                    if (force) classes.add(cls);
                    else classes.delete(cls);
                },
                contains: (cls) => classes.has(cls),
            },
            setAttribute: (k, v) => attrs.set(k, v),
            removeAttribute: (k) => attrs.delete(k),
        },
        addEventListener: (t, fn) => add(docListeners, t, fn),
        removeEventListener: (t, fn) => remove(docListeners, t, fn),
        fire: (t, ev) => fire(docListeners, t, ev),
    };

    const win = {
        addEventListener: (t, fn) => add(winListeners, t, fn),
        removeEventListener: (t, fn) => remove(winListeners, t, fn),
        dispatchEvent: (ev) => { dispatched.push(ev); return true; },
        fire: (t, ev) => fire(winListeners, t, ev),
    };

    return { env: { window: win, document: doc }, win, doc, classes, attrs, dispatched };
}

test('native window occlusion escalates to TIER_HIDDEN even when document.hidden is false (borderless game)', () => {
    const prevSettings = globalThis.appSettings;
    globalThis.appSettings = { interface: { bgHibernateOnBlur: false }, playback: { bgThrottle: { enabled: true, blurGraceMs: 0, reassertMs: 60000 } } };

    const { env, win, doc, classes } = createFakeEnv();
    const gpuEngine = { running: true, pauses: 0, resumes: 0 };
    const idleEngine = { running: true, pauses: 0, resumes: 0 };

    registerThrottleTarget({
        id: 'testGpu',
        tier: TIER_HIDDEN,
        get: () => gpuEngine,
        isBusy: e => e.running,
        pause: e => { e.running = false; e.pauses++; },
        resume: e => { e.running = true; e.resumes++; },
    });
    registerThrottleTarget({
        id: 'testIdle',
        tier: TIER_IDLE,
        get: () => idleEngine,
        isBusy: e => e.running,
        pause: e => { e.running = false; e.pauses++; },
        resume: e => { e.running = true; e.resumes++; },
    });

    const uninstall = installBackgroundThrottle({ env, silent: true });
    try {
        assert.equal(backgroundThrottleSnapshot().tier, TIER_NONE);
        assert.equal(gpuEngine.running, true);

        // Borderless fullscreen game covers Aria: document.hidden stays false!
        doc.hidden = false;
        doc.setFocused(false);
        const tier = setNativeWindowOccluded(true, true);

        assert.equal(tier, TIER_HIDDEN);
        assert.equal(isBackgroundHidden(), true);
        assert.equal(isNativeWindowOccluded(), true);
        assert.equal(isFullscreenGameActive(), true);
        assert.equal(gpuEngine.running, false);
        assert.equal(idleEngine.running, false);
        assert.equal(classes.has('is-bg-throttled'), true);
        assert.equal(classes.has('is-bg-hidden'), true);
        assert.equal(classes.has('is-window-hidden'), true);
        assert.equal(isWindowHidden(), true);

        // Returning focus wakes immediately (0ms) even before native poll
        doc.setFocused(true);
        win.fire('focus');
        assert.equal(backgroundThrottleSnapshot().tier, TIER_NONE);
        assert.equal(isNativeWindowOccluded(), false);
        assert.equal(isFullscreenGameActive(), false);
        assert.equal(isWindowHidden(), false);
        assert.equal(gpuEngine.running, true);
        assert.equal(idleEngine.running, true);
        assert.equal(classes.has('is-bg-hidden'), false);
        assert.equal(classes.has('is-window-hidden'), false);
    } finally {
        uninstall();
        unregisterThrottleTarget('testGpu');
        unregisterThrottleTarget('testIdle');
        globalThis.appSettings = prevSettings;
    }
});

test('bgHibernateOnBlur escalates normal unfocused blur to TIER_HIDDEN for windowed games', async () => {
    const prevSettings = globalThis.appSettings;
    globalThis.appSettings = { interface: { bgHibernateOnBlur: true }, playback: { bgThrottle: { enabled: true, blurGraceMs: 10, reassertMs: 60000 } } };

    const { env, win, doc } = createFakeEnv();
    const gpuEngine = { running: true };

    registerThrottleTarget({
        id: 'testGpuBlur',
        tier: TIER_HIDDEN,
        get: () => gpuEngine,
        isBusy: e => e.running,
        pause: e => { e.running = false; },
        resume: e => { e.running = true; },
    });

    const uninstall = installBackgroundThrottle({ env, silent: true });
    try {
        doc.hidden = false;
        doc.setFocused(false);
        win.fire('blur');
        await new Promise(r => setTimeout(r, 30));

        assert.equal(backgroundThrottleSnapshot().tier, TIER_HIDDEN);
        assert.equal(gpuEngine.running, false);

        // Switching off aggressive blur drops back to TIER_IDLE (resumes TIER_HIDDEN engine)
        globalThis.appSettings.interface.bgHibernateOnBlur = false;
        syncBackgroundThrottle('prefs-updated');
        assert.equal(backgroundThrottleSnapshot().tier, TIER_IDLE);
        assert.equal(gpuEngine.running, true);
    } finally {
        uninstall();
        unregisterThrottleTarget('testGpuBlur');
        globalThis.appSettings = prevSettings;
    }
});

test('stage occlusion (Hub/Discover/Library) pauses stage GPU without setting is-window-hidden', () => {
    const prevSettings = globalThis.appSettings;
    globalThis.appSettings = { interface: { bgHibernateOnBlur: false }, playback: { bgThrottle: { enabled: true, blurGraceMs: 0, reassertMs: 60000 } } };

    const { env, classes } = createFakeEnv();
    const stageEngine = { running: true };
    registerThrottleTarget({
        id: 'testStageOnly',
        tier: TIER_HIDDEN,
        get: () => stageEngine,
        isBusy: e => e.running,
        pause: e => { e.running = false; },
        resume: e => { e.running = true; },
    });

    const uninstall = installBackgroundThrottle({ env, silent: true });
    try {
        setStageOccluded(true);
        assert.equal(isBackgroundHidden(), true);
        assert.equal(stageEngine.running, false);
        assert.equal(classes.has('is-bg-hidden'), true);
        // CRITICAL: foreground Hub pages MUST NOT get is-window-hidden (which freezes CSS fade-in animations!)
        assert.equal(classes.has('is-window-hidden'), false);
        assert.equal(isWindowHidden(), false);

        setStageOccluded(false);
        assert.equal(isBackgroundHidden(), false);
        assert.equal(stageEngine.running, true);
    } finally {
        uninstall();
        unregisterThrottleTarget('testStageOnly');
        globalThis.appSettings = prevSettings;
    }
});

test('PVBackground pause() cancels silk rAF loop and resume() restarts it cleanly', () => {
    const prevRaf = globalThis.requestAnimationFrame;
    const prevCaf = globalThis.cancelAnimationFrame;
    let nextId = 1;
    const cancelled = [];
    globalThis.requestAnimationFrame = () => nextId++;
    globalThis.cancelAnimationFrame = (id) => { cancelled.push(id); };

    try {
        const bg = new PVBackground(null, null);
        bg.canvas = {};
        bg.ctx = {
            clearRect: () => {},
            createLinearGradient: () => ({ addColorStop: () => {} }),
            fillRect: () => {},
        };
        bg._startSilkLoop();
        assert.equal(bg.isSilkRunning(), true);
        const firstId = bg.animId;

        bg.pause();
        assert.equal(bg.isSilkRunning(), false);
        assert.equal(bg.animId, null);
        assert.deepEqual(cancelled, [firstId]);

        bg.resume();
        assert.equal(bg.isSilkRunning(), true);
        assert.ok(bg.animId > firstId);
    } finally {
        globalThis.requestAnimationFrame = prevRaf;
        globalThis.cancelAnimationFrame = prevCaf;
    }
});
