/* ============================================================
 * tests/js/test_hub_preloader.js — Hub 资源与封面预加载协调器单元测试
 * ============================================================ */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    collectCoverUrls,
    isPriorityWarmReason,
    normalizePreloadImageUrl,
    preloadImages,
    prewarmRoute,
    registerRoutePrewarmer,
} from '../../web/src/services/hubPreloader.js';

test('normalizePreloadImageUrl 过滤无效/模板/内联协议并标准化协议相对 URL', () => {
    assert.equal(normalizePreloadImageUrl(''), '');
    assert.equal(normalizePreloadImageUrl(null), '');
    assert.equal(normalizePreloadImageUrl('data:image/png;base64,AAA'), '');
    assert.equal(normalizePreloadImageUrl('blob:http://localhost/123'), '');
    assert.equal(normalizePreloadImageUrl('https://p1.music.126.net/{size}/a.jpg'), '');
    assert.equal(normalizePreloadImageUrl('//p1.music.126.net/a.jpg'), 'https://p1.music.126.net/a.jpg');
    assert.equal(normalizePreloadImageUrl(' https://example.com/cover.jpg '), 'https://example.com/cover.jpg');
});

test('collectCoverUrls 支持多种歌曲/榜单/歌单对象形态并去重限流', () => {
    const urls = collectCoverUrls([
        { cover: 'https://cdn.a.com/1.jpg' },
        { picUrl: 'https://cdn.a.com/2.jpg' },
        { al: { picUrl: 'https://cdn.a.com/1.jpg' } },
        { songs: [{ cover: '//cdn.a.com/3.jpg' }] },
        { cover: 'https://cdn.a.com/{size}/skip.jpg' },
        { cover: 'https://cdn.a.com/4.jpg' },
    ], 3);
    assert.deepEqual(urls, [
        'https://cdn.a.com/1.jpg',
        'https://cdn.a.com/2.jpg',
        'https://cdn.a.com/3.jpg',
    ]);
});

test('registerRoutePrewarmer / prewarmRoute 支持在飞去重与冷却时间控制', async () => {
    let calls = 0;
    let release;
    const blocker = new Promise((r) => { release = r; });

    registerRoutePrewarmer('__test_route__', async () => {
        calls++;
        await blocker;
    });

    const p1 = prewarmRoute('__test_route__', { force: true });
    const p2 = prewarmRoute('__test_route__', { force: true });
    assert.equal(calls, 1, '并发触发同一路由预热应当复用在飞 Promise');
    release();
    await Promise.all([p1, p2]);

    await prewarmRoute('__test_route__', { minIntervalMs: 60000 });
    assert.equal(calls, 1, '冷却期内非强制触发不应重复执行');

    await prewarmRoute('__test_route__', { force: true });
    assert.equal(calls, 2, 'force=true 应允许立即刷新预热');
});

test('preloadImages 在无 DOM 环境中可安全短路返回', async () => {
    await preloadImages(['https://example.com/1.jpg', 'https://example.com/2.jpg']);
});

test('isPriorityWarmReason 与 prewarmRoute 优先级透传', async () => {
    assert.equal(isPriorityWarmReason('hover'), true);
    assert.equal(isPriorityWarmReason('pointerdown'), true);
    assert.equal(isPriorityWarmReason('open'), true);
    assert.equal(isPriorityWarmReason('adjacent'), true);
    assert.equal(isPriorityWarmReason('idle'), false);

    const seen = [];
    registerRoutePrewarmer('__test_prio__', async (opts) => {
        seen.push(opts);
    });
    await prewarmRoute('__test_prio__', { force: true, reason: 'hover' });
    await prewarmRoute('__test_prio__', { force: true, reason: 'idle' });
    await prewarmRoute('__test_prio__', { force: true, reason: 'adjacent', priority: false });
    assert.deepEqual(seen, [
        { reason: 'hover', priority: true },
        { reason: 'idle', priority: false },
        { reason: 'adjacent', priority: false },
    ]);
});
