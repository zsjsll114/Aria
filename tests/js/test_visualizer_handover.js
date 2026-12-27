/* 切歌时钟、模式复用和歌词回写共用真实管理器。只替换画布，不访问本机音乐/设置。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { VisualizerManager } from '../../web/src/core/visualizers/VisualizerManager.js';
import { acceptsTrackLyrics, beginTrackPlayback, resetTrackLyrics } from '../../web/src/app/40-playback-state.js';

class Stage {
    init(container) {
        this.container = container;
        this.viewContainer = { style: { display: 'block' }, dataset: {}, isConnected: true };
        this.feeds = 0;
    }
    setLyrics(lines) { this.feeds++; this.lines = lines; }
    update(sec) { this.clock = sec; }
    applySettings() {}
    start() {}
    destroy() { this.viewContainer.isConnected = false; }
}

function managerFor(mode = 'weave', preview = false) {
    const manager = new VisualizerManager();
    manager.register(mode, Stage);
    manager.switchMode(mode, { classList: { contains: c => preview && c === 'preview-player', remove() {} } });
    return manager;
}

function setup() {
    const manager = managerFor();
    Object.assign(globalThis, {
        playbackGeneration: 0, isLoadingSong: false, lyrics: [], currentTime: 0,
        activeLineIndex: -1, aiEmotionWords: [], lyricSourceOverride: null,
        mainVisManager: manager, Aria: {},
    });
    return manager;
}

test('同模式重新选择后不能退回 CSS display:none；已预填新歌词也要下发并画第 0 帧', () => {
    for (const mode of ['weave', 'focalcut']) {
        const manager = managerFor(mode);
        const inst = manager.activeInstance;
        manager.setLyrics([{ original: '旧歌' }]);
        manager.update(173);
        // 与 220-shortcuts-viewmode 切入时一样，先预填最新引用和时间再切模式。
        manager.lines = [{ original: '新歌' }];
        manager._lastTimeSec = 0;
        manager.switchMode(mode, manager.container);
        assert.equal(manager.activeInstance, inst);
        assert.equal(inst.viewContainer.style.display, 'block');
        assert.equal(inst.lines, manager.lines);
        assert.equal(inst.clock, 0);
        manager.switchMode(mode, manager.container);
        assert.equal(inst.feeds, 2);
        manager.destroy();
    }
});

test('慢加载的模式在歌曲切换后挂载，只画最新一首；暂停在零秒也必须出首帧', async () => {
    const manager = setup();
    let resolve;
    manager.registerLazy('focalcut', () => new Promise(r => { resolve = r; }));
    manager.update(201);
    manager.switchMode('focalcut', manager.container);
    const ready = manager.preload('focalcut');
    beginTrackPlayback({ song: '刚点的歌', singer: '歌手' });
    resolve(Stage);
    await ready;
    const inst = manager.activeInstance;
    assert.equal(inst.clock, 0);
    assert.deepEqual(inst.viewContainer.dataset, { visTrackTitle: '刚点的歌', visTrackArtist: '歌手' });
    assert.equal(inst.lines, globalThis.lyrics);
    assert.equal(inst.lines, globalThis.Aria.__ariaLyrics);
    assert.deepEqual(inst.lines, []);
    manager.setLyrics([{ original: '真词到达' }]);
    assert.deepEqual(inst.viewContainer.dataset, {});
    manager.destroy();
});

test('Automix、本地和在线点击共用代际，即使歌名相同也拒绝上一次的成功和空结果', () => {
    const manager = setup();
    const old = beginTrackPlayback({ title: '同一首' }, { online: true });
    const swap = beginTrackPlayback({ title: '同一首' }, { timeMs: 2530 });
    assert.equal(globalThis.isLoadingSong, false);
    assert.equal(globalThis.currentTime, 2530);
    assert.equal(manager._lastTimeSec, 2.53);
    assert.equal(acceptsTrackLyrics(old), false);
    assert.equal(acceptsTrackLyrics(swap), true);
    const local = beginTrackPlayback({ title: '同一首' });
    const next = beginTrackPlayback({ title: '最后一首' }, { online: true });
    assert.equal(acceptsTrackLyrics(swap), false);
    assert.equal(acceptsTrackLyrics(local), false);
    assert.equal(acceptsTrackLyrics(next), true);
    assert.equal(manager.activeInstance.viewContainer.dataset.visTrackTitle, '最后一首');
    const initial = globalThis.lyrics;
    globalThis.lyrics = [{ original: '已重绘' }];
    assert.equal(acceptsTrackLyrics(next, initial), false);
    globalThis.lyricSourceOverride = 'custom_local';
    assert.equal(acceptsTrackLyrics(next), false);
    manager.destroy();
});

test('预取未提交时保留当前舞台；不接管原生纯音乐页或设置预览', () => {
    const manager = setup();
    const lines = [{ original: '原词' }];
    manager.setLyrics(lines);
    const track = { title: '下一首' };
    beginTrackPlayback(track, { online: true, preloadOnly: true });
    assert.equal(manager.activeInstance.lines, lines);
    resetTrackLyrics(track);
    assert.equal(manager.activeInstance.viewContainer.dataset.visTrackTitle, '下一首');
    manager.destroy();
    for (const vis of [managerFor('vitrail'), managerFor('letterpress'), managerFor('weave', true)]) {
        vis.beginTrack(track, []);
        assert.deepEqual(vis.activeInstance.viewContainer.dataset, {});
        vis.destroy();
    }
});

test('视觉模式异步挂载带切换代际守卫，迟到的 import 不得复活旧引擎', () => {
    const repo = path.resolve(import.meta.dirname, '../..');
    const source = fs.readFileSync(path.join(repo, 'web/src/app/220-shortcuts-viewmode.js'), 'utf8');
    assert.match(source, /_performSwitchView\(mode, gen\)/);
    assert.match(source, /const isCurrentMode = \(\) => _viewSwitchGen === switchGen && currentViewMode === mode/);
    assert.match(source, /if \(!isCurrentMode\(\)\) return;[\s\S]{0,180}await m\.ensureSonnetEngine/);
    assert.match(source, /await m\.ensureSonnetEngine\(pvContainer\);[\s\S]{0,180}destroySonnetEngine/);
    assert.match(source, /await m\.ensureTemperaRuntime\(temperaContainer\);[\s\S]{0,180}destroyTemperaRuntime/);
});
