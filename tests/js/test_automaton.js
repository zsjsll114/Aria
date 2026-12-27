import test from 'node:test';
import assert from 'node:assert/strict';
import {
    AutomatonVisualizer, buildEditorialUnits, chooseMovement,
    editorialRows, pickMonographComposition,
} from '../../web/src/core/visualizers/AutomatonVisualizer.js';
import { plateBounds } from '../../web/src/core/visualizers/automaton/horologyCanvas.js';

test('机械诗 · 逐词时间投回原文，保留空格和标点，不用词表替换正文', () => {
    const line = {
        original: "Turn, don't wait.",
        words: [{ text: 'Turn', start: 200, end: 480 }, { text: "don't ", start: 500, duration: 800 },
            { word: 'wait', startTime: 1450, endTime: 2200 }],
    };
    const units = buildEditorialUnits(line, 200, 2500);
    assert.equal(units.map((u) => u.text).join(''), line.original);
    assert.deepEqual(units.filter((u) => !u.isSpace).map((u) => [u.text, u.start, u.end]),
        [['Turn,', 200, 480], ["don't", 500, 1300], ['wait.', 1450, 2200]]);
});

test('机械诗 · 混排、组合字素、阿拉伯文及连续印章', () => {
    const original = '听见 Nightfall 的回响 👩🏽‍🔧 أحب الصباح';
    const units = buildEditorialUnits({ original }, 0, 3000, new Set(['回响', 'fall']));
    assert.deepEqual(units.filter((u) => !u.isSpace).map((u) => u.text),
        ['听', '见', 'Nightfall', '的', '回响', '👩🏽‍🔧', 'أحب', 'الصباح']);
    assert.deepEqual(units.filter((u) => u.isEmotion).map((u) => u.text), ['回响']);
    assert.ok(units.every((u) => Number.isFinite(u.start) && u.end > u.start));
});

test('机械诗 · 畸形逐词时间不会生成 NaN 或丢掉原文', () => {
    const original = '有风吹过';
    const words = [{ text: '有', start: NaN }, { text: '风', start: 50, duration: -1 }, null];
    const units = buildEditorialUnits({ original, words }, 0, 1800);
    assert.equal(units.map((u) => u.text).join(''), original);
    assert.ok(units.every((u) => Number.isFinite(u.end - u.start) && u.end > u.start));
});

test('机械诗 · 分句基于实测字宽，阶梯版心平衡两端且不拆单词', () => {
    const units = buildEditorialUnits({ original: 'Carry the light through the silent city' }, 0, 3000);
    const widths = units.map((u) => u.text.length * 10);
    const ranges = editorialRows(units, widths, 230, false);
    assert.equal(ranges.length, 2);
    const lines = ranges.map(([a, b]) => units.slice(a, b).map((u) => u.text).join(''));
    assert.equal(lines.join(''), 'Carry the light through the silent city');
    assert.ok(lines.every((s) => s.trim().split(' ').length >= 3));
    assert.deepEqual(editorialRows(units, widths, 460, true), ranges);
    assert.deepEqual(editorialRows(units, widths, 460, false), [[0, units.length]]);
});

test('机械诗 · 主歌稳定、对仗镜像、桥段摆钟与副歌双开表盘分别演出', () => {
    const cue = { sectionRole: 'verse', sectionId: 0 };
    const comp = (c, i) => pickMonographComposition(c, i, 7);
    assert.equal(comp(cue, 0), comp(cue, 5));
    assert.equal(chooseMovement(cue, comp(cue, 0)), 'dial');
    const echo = { ...cue, phraseRelation: 'echo', pairGroupId: 1, pairSlot: 0 };
    assert.equal(comp(echo, 4).side, -comp({ ...echo, pairSlot: 1 }, 5).side);
    assert.equal(chooseMovement(echo, comp(echo, 4)), 'escapement');
    const bridge = { ...cue, sectionRole: 'bridge' };
    const chorus = { ...cue, sectionRole: 'chorus', isSectionEntry: true };
    assert.equal(chooseMovement(bridge, comp(bridge, 6)), 'pendulum');
    assert.equal(chooseMovement(chorus, comp(chorus, 7)), 'duet');
});

test('机械诗 · 零值、关游标和隐藏遥测不能被默认设置覆盖', () => {
    const vis = new AutomatonVisualizer(null);
    vis.applySettings({ automatonGears: 0, emotionGlow: 0, automatonLens: false, automatonTelemetry: false });
    assert.equal(vis.opts.automatonGears, 0);
    assert.equal(vis.opts.emotionGlow, 0);
    assert.equal(vis.opts.automatonLens, false);
    assert.equal(vis.opts.automatonTelemetry, false);
});

test('机械诗 · 真机和缩略预览版心分别留白，窄屏将机芯移至歌词上方', () => {
    const desktop = plateBounds(1366, 768);
    assert.ok(desktop.top >= 104 && desktop.bottom >= 112);
    assert.equal(desktop.watchHeight, 0);
    const portrait = plateBounds(525, 700);
    assert.ok(portrait.stacked && portrait.watchHeight > 0 && portrait.watchHeight < portrait.fieldHeight / 2);
    const preview = plateBounds(360, 195, true);
    assert.ok(preview.compact && !preview.stacked && preview.fieldHeight >= 170);
});
