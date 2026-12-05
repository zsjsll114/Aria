/* ============================================================
 * tests/js/test_progress_preview.js — 进度条坐标映射与悬停实时歌词预览单测
 * ============================================================ */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    calcPreviewTimestampMs,
    calcProgressPercent,
    calcTooltipLeft,
    findLyricSnippetAtMs,
} from '../../web/src/core/progressPreview.js';

test('calcProgressPercent & calcPreviewTimestampMs: 边界夹紧与非法值安全回退', () => {
    const rect = { left: 100, width: 200 };
    assert.equal(calcProgressPercent(100, rect), 0);
    assert.equal(calcProgressPercent(200, rect), 0.5);
    assert.equal(calcProgressPercent(350, rect), 1);
    assert.equal(calcProgressPercent(50, rect), 0);
    assert.equal(calcProgressPercent(150, null), 0);
    assert.equal(calcPreviewTimestampMs(200, rect, 240000), 120000);
    assert.equal(calcPreviewTimestampMs(200, rect, 0), 0);
});

test('calcTooltipLeft: 视口左右边界保护', () => {
    assert.equal(calcTooltipLeft(10, 1000, 40), 40);
    assert.equal(calcTooltipLeft(990, 1000, 40), 960);
    assert.equal(calcTooltipLeft(500, 1000, 40), 500);
});

test('findLyricSnippetAtMs: 二分精准定位、空行邻近回溯与超长截断', () => {
    const lyrics = [
        { time: 12000, text: '第一句歌词' },
        { time: 18500, text: '   ' },
        { time: 26000, text: '这是一句非常非常长用来测试自动省略截断效果的示例歌词文本' },
        { time: 40000, text: '   ' },
    ];

    /* 前奏期间尚未到首句，不误贴歌词 */
    assert.equal(findLyricSnippetAtMs(lyrics, 5000), '');
    /* 命中首句 */
    assert.equal(findLyricSnippetAtMs(lyrics, 12000), '第一句歌词');
    assert.equal(findLyricSnippetAtMs(lyrics, 15000), '第一句歌词');
    /* 命中空白行且距离前一句 <= 6s 时回溯前一句；距离过远不误贴 */
    assert.equal(findLyricSnippetAtMs(lyrics, 18000), '第一句歌词');
    assert.equal(findLyricSnippetAtMs(lyrics, 21000), '');
    /* 超长句自动截断并附省略号 */
    const clipped = findLyricSnippetAtMs(lyrics, 30000, 12);
    assert.equal(clipped.length, 12);
    assert.equal(clipped.endsWith('…'), true);
    /* 空数组与非法输入安全返回空串 */
    assert.equal(findLyricSnippetAtMs([], 1000), '');
    assert.equal(findLyricSnippetAtMs(null, NaN), '');
});
