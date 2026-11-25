/* ============================================================
 * tests/js/test_vitrail_wiring.js — 「琉璃龛 · Vitrail」（mode: vitrail）全链路接线完整性单测
 * ============================================================ */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { APPEARANCE_MODE_MAP, collectSchemaModeVars } from '../../web/src/config/appearanceSchema.js';
import { DEFAULT_SETTINGS } from '../../web/src/config/defaults.js';
import { MODE_FIELDS_BY_MODE, VIEW_MODES } from '../../web/src/core/vfxRecipe.js';

const REPO = path.resolve(import.meta.dirname, '../..');
const HTML = fs.readFileSync(path.join(REPO, 'web/index.html'), 'utf8');
const RENDERER = fs.readFileSync(path.join(REPO, 'web/src/ui/settingsRenderer.js'), 'utf8');
const CSS = fs.readFileSync(path.join(REPO, 'web/src/styles/vitrail.css'), 'utf8');
const JS = fs.readFileSync(path.join(REPO, 'web/src/core/visualizers/VitrailVisualizer.js'), 'utf8');
const MGR = fs.readFileSync(path.join(REPO, 'web/src/core/visualizers/VisualizerManager.js'), 'utf8');
const PREVIEW = fs.readFileSync(path.join(REPO, 'web/src/core/previewEngine.js'), 'utf8');
const READABILITY = fs.readFileSync(path.join(REPO, 'web/src/app/283-readability.js'), 'utf8');

test('VW1 卡片 / 分段按钮 / 设置段 / 样式表四件套齐全', () => {
    assert.ok(HTML.includes('class="view-mode-card" data-mode="vitrail"'), '缺样式卡片');
    assert.ok(APPEARANCE_MODE_MAP.vitrail, '缺 APPEARANCE_MODE_MAP.vitrail');
    assert.ok(APPEARANCE_MODE_MAP.vitrail.label.includes('琉璃龛 · Vitrail'), '缺「琉璃龛 · Vitrail」显示名称');
    assert.ok(RENDERER.includes('appearance-mode-btn'), '渲染器缺分段按钮类名');
    assert.ok(RENDERER.includes('data-mode-section'), '渲染器缺设置段属性');
    assert.ok(HTML.includes('src/styles/vitrail.css'), '缺样式表链接');
});

test('VW2 设置段每个 data-var 都进 MODE_FIELDS_BY_MODE.vitrail', () => {
    const vars = collectSchemaModeVars('vitrail');
    assert.ok(vars.length >= 12, '控件过少: ' + vars.join(', '));
    const missing = vars.filter((v) => !MODE_FIELDS_BY_MODE.vitrail.includes(v));
    assert.deepEqual(missing, [], '没进配方字段表: ' + missing.join(', '));
});

test('VW3 默认键与字段表一一对应，模式进 VIEW_MODES / VisualizerManager / previewEngine', () => {
    const keys = Object.keys(DEFAULT_SETTINGS.modeSettings.vitrail);
    const missing = keys.filter((k) => !MODE_FIELDS_BY_MODE.vitrail.includes(k));
    assert.deepEqual(missing, [], '默认键没进字段表: ' + missing.join(', '));
    assert.ok(VIEW_MODES.includes('vitrail'));
    assert.ok(MGR.includes("import('./VitrailVisualizer.js')") && MGR.includes("this.registerLazy('vitrail'"), 'VisualizerManager 未注册 vitrail 懒加载');
    assert.ok(PREVIEW.includes('vitrail:') && PREVIEW.includes("'view-vitrail'"), 'previewEngine 未接线 vitrail');
    assert.ok(READABILITY.includes("'view-vitrail'"), '283-readability 未收录 view-vitrail');
});

test('VW4 舞台不变量、#ariaRoot 性能降级与 WebGL2 核心渲染管线就绪', () => {
    assert.match(CSS, /\.view-vitrail[\s\S]{0,120}\.player-controls-wrapper[\s\S]{0,80}display:\s*none/);
    assert.match(CSS, /\.view-vitrail[\s\S]{0,120}\.lyrics-area-wrapper[\s\S]{0,80}display:\s*none/);
    assert.match(CSS, /\.view-vitrail\s+\.bottom-control-bar[\s\S]{0,120}display:\s*flex/);
    assert.match(CSS, /\.view-vitrail\s+\.top-action-buttons[\s\S]{0,120}display:\s*flex/);
    assert.match(CSS, /html#ariaRoot\.is-software-renderer[\s\S]{0,280}backdrop-filter:\s*none/);
    assert.ok(JS.includes('VitrailWebGLRenderer'), '未接入 WebGL2 渲染器');
    assert.ok(JS.includes('VitrailSdfAtlas'), '未接入线性时间 SDF 图集');
    assert.ok(JS.includes('composeVitrailArchitecture'), '未接入建筑参数化生成器');
    assert.ok(JS.includes('_renderFallback2d'), '未提供 WebGL2 不可用 2D 兜底渲染');
});

test('VW5 VisualizerManager 懒加载：状态重放 + 并发切走丢弃 + stop 态不自启', async () => {
    const { VisualizerManager } = await import('../../web/src/core/visualizers/VisualizerManager.js');
    const mgr = new VisualizerManager();
    for (const id of ['dimension', 'letterpress', 'jizura', 'prism', 'astrolabe', 'vitrail', 'focalcut']) {
        assert.equal(mgr.has(id), true, `内置模式 ${id} 必须已登记`);
    }

    let resolveA;
    let mounts = 0;
    const events = [];
    class FakeVis {
        init() { mounts++; events.push('init'); }
        setPerfConfig() { events.push('perf'); }
        setLyrics(l) { events.push(`lyrics:${l.length}`); }
        applySettings(s) { events.push(`settings:${s.k}`); }
        update(t) { events.push(`update:${t}`); }
        start() { events.push('start'); }
        stop() { events.push('stop'); }
        destroy() { events.push('destroy'); }
    }
    mgr.registerLazy('fakeA', () => new Promise((r) => { resolveA = () => r(FakeVis); }));

    mgr.switchMode('fakeA', { id: 'stage' });
    mgr.applyPerformanceProfile({ vfx: { glow: true } });
    mgr.setLyrics([{ text: 'hi' }], {});
    mgr.applySettings({ k: 42 });
    mgr.update(12.5);
    assert.equal(mgr.activeInstance, null, '加载未完成前不应存在实例');

    resolveA();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(mounts, 1, '模块落地后应挂载一次');
    assert.deepEqual(events, ['init', 'perf', 'lyrics:1', 'settings:42', 'update:12.5', 'start']);

    /* 加载途中 destroy 必须丢弃过期回调 */
    let resolveB;
    let mountsB = 0;
    class FakeVisB {
        init() { mountsB++; }
        setLyrics() {}
        applySettings() {}
        update() {}
        start() {}
        destroy() {}
    }
    mgr.registerLazy('fakeB', () => new Promise((r) => { resolveB = () => r(FakeVisB); }));
    mgr.switchMode('fakeB', { id: 'stage' });
    mgr.destroy();
    resolveB();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(mountsB, 0, 'destroy 后过期动态 import 不得复活实例');

    /* 加载途中 stop() 落地后不得自启 */
    let resolveC;
    let startedC = false;
    class FakeVisC {
        init() {}
        setLyrics() {}
        applySettings() {}
        update() {}
        start() { startedC = true; }
        stop() {}
        destroy() {}
    }
    mgr.registerLazy('fakeC', () => new Promise((r) => { resolveC = () => r(FakeVisC); }));
    mgr.switchMode('fakeC', { id: 'stage' });
    mgr.stop();
    resolveC();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(startedC, false, '加载期间已 stop()，落地后不得调用 start()');
});

test('VW6 琉璃龛 t=0 / 短前奏等待可见性 + 图集上下文重建 + 宿主 currentMode/渲染器深度护栏', async () => {
    const { VitrailVisualizer } = await import('../../web/src/core/visualizers/VitrailVisualizer.js');
    const { compileVitrailProgram, findActiveVitrailShot } = await import('../../web/src/core/visualizers/vitrail/vitrailProgram.js');
    const { VITRAIL_PALETTES, resolveVitrailSongProfile } = await import('../../web/src/core/visualizers/vitrail/vitrailProfiles.js');
    const { VitrailSdfAtlas } = await import('../../web/src/core/visualizers/vitrail/vitrailAtlas.js');
    const RENDERER_JS = fs.readFileSync(path.join(REPO, 'web/src/core/visualizers/vitrail/vitrailRenderer.js'), 'utf8');
    const LRC_RENDER_JS = fs.readFileSync(path.join(REPO, 'web/src/app/20-lyrics-render.js'), 'utf8');

    const vis = new VitrailVisualizer();
    vis._atlas = {
        getOrBake: (ch) => ({
            slot: 0,
            uvRect: [0, 0, 0.1, 0.1],
            advanceRatio: 0.6,
            scaleRatio: 1,
            centerYOffsetRatio: 0.2,
            isSpace: ch === ' ',
        }),
        setFontStack: () => {},
        warmCharacters: () => {},
    };

    // 1. startSec = 0 在 t = 0 时所有字形 enter 必须接近 1.0（绝不为 0 隐形）
    const pZero = compileVitrailProgram({
        lines: [{ start: 0, end: 5000, original: '星光落入长廊' }],
        songProfile: resolveVitrailSongProfile({ presetOverride: 'amber' }),
    });
    vis._program = pZero;
    const hit0 = findActiveVitrailShot(pZero, 0);
    const out0 = vis._build3dTypography(hit0.shot, null, hit0.nextShot, 0, VITRAIL_PALETTES.amber, 16 / 9);
    assert.equal(out0.quads.length, 6);
    assert.ok(out0.quads.every((q) => q.enter >= 0.99), 't=0 首句字形必须立即可见');

    // 2. 短前奏 (2s <= 4.5s) 在 t = 0.4s 等待时仍保持清晰可见（不留孤立译文与空白舞台）
    const pShortIntro = compileVitrailProgram({
        lines: [{ start: 2000, end: 6000, original: '等待开唱首句' }],
        songProfile: resolveVitrailSongProfile({ presetOverride: 'amber' }),
    });
    vis._program = pShortIntro;
    const hitWait = findActiveVitrailShot(pShortIntro, 0.4);
    const outWait = vis._build3dTypography(hitWait.shot, null, hitWait.nextShot, 0.4, VITRAIL_PALETTES.amber, 16 / 9);
    assert.ok(outWait.quads.length === 6 && outWait.quads.every((q) => q.enter >= 0.9), '短前奏等待首句应可见');

    // 3. VitrailSdfAtlas 在上下文丢失或切换后必须失效旧纹理并重建
    const atlas = new VitrailSdfAtlas({ cellSize: 32, cols: 4, spread: 4 });
    atlas.gl = { id: 1 };
    atlas.texture = { id: 'deadTex' };
    atlas.entries.set('星', { slot: 0 });
    atlas.ensureContext({ id: 2, isTexture: () => false });
    assert.equal(atlas.texture, null);
    assert.equal(atlas.entries.size, 0);

    // 4. 关键宿主与 WebGL 状态防线
    assert.ok(!LRC_RENDER_JS.includes('mainVisManager.activeMode'), '20-lyrics-render 不得误读不存在的 activeMode');
    assert.ok(LRC_RENDER_JS.includes('mainVisManager.currentMode !== currentViewMode'));
    assert.ok(RENDERER_JS.includes('unbindTexUnits'), '渲染器必须解绑 FBO 纹理防反馈环');
    assert.match(RENDERER_JS, /gl\.disable\(gl\.DEPTH_TEST\);\s*gl\.blendFuncSeparate/, '前景 3D 歌词必须在柱廊之后关闭深度测试防遮挡');
});
