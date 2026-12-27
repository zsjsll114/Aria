/* 本地曲库性能回归。测试源代码层面的批量/委托不变量，不需要启动浏览器。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const REPO = path.resolve(import.meta.dirname, '../..');
const SOURCE = fs.readFileSync(path.join(REPO, 'web/src/app/338-local-library.js'), 'utf8');

test('本地曲库用小批量首屏与逐帧追加，避免大曲库同步建树', () => {
    assert.match(SOURCE, /const LIBRARY_FIRST_BATCH = 64;/);
    assert.match(SOURCE, /const LIBRARY_BATCH_SIZE = 96;/);
    assert.match(SOURCE, /streamSongRows\(host, streamedRows, LIBRARY_FIRST_BATCH/);
    assert.match(SOURCE, /requestAnimationFrame/);
    assert.match(SOURCE, /data-lib-stream=\\?"rows/);
});

test('本地曲库操作使用容器事件委托，不为每一行创建监听器', () => {
    assert.match(SOURCE, /host\.addEventListener\('click'/g);
    assert.match(SOURCE, /host\.addEventListener\('dragstart'/);
    assert.doesNotMatch(SOURCE, /querySelectorAll\('\[data-lib-(?:play|next|addpl|match|drill)'\]\)\.forEach/);
    assert.doesNotMatch(SOURCE, /querySelectorAll\('\[data-lib-tab\]'\)\.forEach/);
});

test('相同本地曲库视图可以直接复用，异步批次有代际守卫', () => {
    assert.match(SOURCE, /renderKey/);
    assert.match(SOURCE, /if \(libState\.renderKey === renderKey && host\.firstElementChild\) return;/);
    assert.match(SOURCE, /renderToken !== libState\.renderToken/);
    assert.match(SOURCE, /libState\.songsVersion\+\+/);
});
