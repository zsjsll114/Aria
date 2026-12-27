/* 浮墨·竖卷分栏、双语方向和切句运镜。真实浏览器首帧见 tests/test_sumi_stage.py。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSumiLineUnits, composeSumiColumns, SumiVisualizer } from '../../web/src/core/visualizers/SumiVisualizer.js';

function lines(original) {
    return buildSumiLineUnits({ original }, 250, 6800);
}

test('浮墨：长诗逐阙排版，保留标点、歌词槽位、顺序与时码', () => {
    const clauses = ['长风吹过山间小径，', '月光穿过檐下的枝叶，', '坠入江心化作一叶轻舟'];
    const units = lines(clauses.join(''));
    const columns = composeSumiColumns(units);
    assert.deepEqual(columns.map(c => c.map(u => u.text).join('')), clauses);
    columns.flat().forEach((u, i) => assert.equal(u, units[i]));
    assert.equal(columns.flat().length, units.length);
});

test('浮墨：无标点和混排长句均衡分栏，保留空格和完整英文词', () => {
    for (const n of [1, 7, 8, 9, 15, 16, 17, 37, 53, 131]) {
        const units = lines('松'.repeat(n));
        const columns = composeSumiColumns(units);
        const sizes = columns.map(c => c.length);
        assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1);
        assert.deepEqual(columns.flat(), units);
        assert.ok(columns.length <= 5);
    }
    const mixed = lines('雾里 Goodnight 湖山，随风飘散');
    const result = composeSumiColumns(mixed);
    assert.deepEqual(result.flat(), mixed);
    assert.equal(result.flat().filter(u => u.text === 'Goodnight').length, 1);
    assert.ok(result.every(c => !/^[，。\s]/.test(c[0].text)));
});

test('浮墨：长英文词自动横排，手动竖排保留中文立轴，英文独句不竖排', () => {
    const v = new SumiVisualizer(null);
    v.lines = [{ original: '风起时远山映着归帆' }];
    const vertical = text => {
        v._resolveLayoutMode(text);
        return v._isVertical;
    };
    assert.ok(vertical('远山'));
    assert.ok(!vertical('山间 Goodnight'));
    assert.ok(!vertical('I'));
    v.opts.sumiLayout = 'vertical';
    assert.ok(vertical('山间 Goodnight'));
    assert.ok(!vertical('Goodnight'));
    v.opts.sumiLayout = 'horizontal';
    assert.ok(!vertical('山间'));
});

test('浮墨：大幅拖动前后只缓移一次，海报抓帧期间禁止切句', () => {
    const v = new SumiVisualizer(null);
    v._activeRenderedIdx = 0;
    v.onLineChange(110);
    assert.ok(v._linePanOffset > 0 && v._linePanOffset <= 0.145);
    v._activeRenderedIdx = 110;
    v._posterLocked = true;
    v.onLineChange(0);
    assert.ok(v._linePanOffset > 0);
    v._posterLocked = false;
    v.onLineChange(0);
    assert.equal(v._linePanOffset, 0);
});
