/* ============================================================
 * tests/js/test_shortcut_guide.js — 全局快捷键速查指南数据单测
 * ============================================================ */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildShortcutGuideGroups } from '../../web/src/ui/shortcutGuide.js';

test('buildShortcutGuideGroups: 读取自定义快捷键并格式化键帽', () => {
    const groups = buildShortcutGuideGroups({
        playPause: ' ',
        prev: 'ArrowLeft',
        next: 'ArrowRight',
        volumeUp: 'ArrowUp',
        volumeDown: 'ArrowDown',
        favorite: 'k',
        toggleLyrics: 't',
        more: 'm',
    });
    assert.equal(groups.length, 3);
    assert.deepEqual(groups[0].items[0].keys, ['Space']);
    assert.deepEqual(groups[0].items[1].keys, ['←', '→']);
    assert.deepEqual(groups[2].items[0].keys, ['K']);
    assert.deepEqual(groups[2].items[1].keys, ['T']);
});
