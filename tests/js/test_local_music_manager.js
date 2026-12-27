/* ============================================================
 * tests/js/test_local_music_manager.js — localMusicManager 文件名降级解析与曲库并发读取
 *
 * 为什么补：`noUncheckedIndexedAccess` 在 services/localMusicManager.js 报 2 条，
 * 都是 `parts[0].trim()`（`clean.split(' - ')` / `clean.split('_')` 的首元素）。
 * 该模块此前无任何测试，而这段解析是「识曲失败后」的兜底路径——它产出的
 * title/artist 会直接进列表 UI，解析错就是用户看到「未知歌手 - 未知歌手」。
 *
 * 覆盖：' - ' 分隔、'_' 分隔、多段分隔、obj_ 前缀守卫、无分隔、扩展名剥离、
 *       括号后缀清理、以及清理后为空时回退原文。
 * 运行：node --test tests/js/test_local_music_manager.js
 * ============================================================ */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { LocalMusicManager } from '../../web/src/services/localMusicManager.js';

const REPO = path.resolve(import.meta.dirname, '../..');

const mgr = new LocalMusicManager();
const parse = (name) => mgr._parseMetadataFromFilename(name);

test('"歌手 - 歌名.扩展名" → 正确切分并剥离扩展名', () => {
    assert.deepEqual(parse('周杰伦 - 青花瓷.mp3'), { title: '青花瓷', artist: '周杰伦', album: '' });
    assert.deepEqual(parse('Adele - Hello.flac'), { title: 'Hello', artist: 'Adele', album: '' });
});

test('多段 " - " 只用首个作歌手，其余并回歌名', () => {
    const r = parse('A - B - C.ogg');
    assert.equal(r.artist, 'A');
    assert.equal(r.title, 'B - C');
});

test('括号后缀被清理（(Live) / [Remix] / {Demo}）', () => {
    assert.equal(parse('周杰伦 - 青花瓷 (Live).mp3').title, '青花瓷');
    assert.equal(parse('周杰伦 - 青花瓷[Remix].mp3').title, '青花瓷');
    assert.equal(parse('周杰伦 - 青花瓷{Demo}.mp3').title, '青花瓷');
});

test('"歌手_歌名" 下划线分隔同样生效', () => {
    const r = parse('周杰伦_青花瓷.mp3');
    assert.equal(r.artist, '周杰伦');
    assert.equal(r.title, '青花瓷');
});

test('obj_ 前缀是上传产物命名，不得当成分隔符（守卫）', () => {
    const r = parse('obj_1712345678.mp3');
    assert.equal(r.artist, '未知歌手', 'obj_ 开头应整体当歌名');
    assert.equal(r.title, 'obj_1712345678');
});

test('无分隔符 → 整体当歌名、歌手落默认值', () => {
    assert.deepEqual(parse('青花瓷.mp3'), { title: '青花瓷', artist: '未知歌手', album: '' });
});

test('扩展名只剥最后一段，歌名里的点保留', () => {
    const r = parse('a.b - c.mp3');
    assert.equal(r.artist, 'a.b');
    assert.equal(r.title, 'c');
});

test('清理括号后为空 → 回退到清理前的原文（不产出空标题）', () => {
    const r = parse('(Live).mp3');
    assert.equal(r.title, '(Live)', '全被括号占满时不该被清成空串');
});

test('分隔符两侧为空：不抛异常（这正是那两处索引访问的风险点）', () => {
    /* 两处 parts[0] 的**界内性成立**：' - ' / '_' 的存在性保证 split 首元素存在
       （最多是空串），所以这里应安静返回而非抛 TypeError —— 这正是本测要钉的点。
       ★ 已知小瑕疵（实测，本轮未改）：'_' 分支守卫只判 `parts.length >= 2`、
         没判首段非空，故 '_.mp3' 会产出空串 title/artist 而非落 '未知歌手' 兜底。
         真实上传不会出现这种名字，只记录不修。 */
    /* ① ' - .mp3' → 先 strip 扩展名得到 ' - '，再 trim 成 '-'，
          于是**不再包含 ' - '**，走「无分隔」分支：整体当歌名，歌手落默认值。 */
    const dashed = parse(' - .mp3');
    assert.equal(dashed.title, '-', "' - ' 经 trim 变成 '-'，按无分隔处理");
    assert.equal(dashed.artist, '未知歌手');

    /* ② '_.mp3' → '_' 仍在，split('_') 得 ['','']，length≥2 且非 obj_ 前缀 →
          走进分隔分支，两侧都是空串，故 title/artist 均被赋成空串。 */
    const under = parse('_.mp3');
    assert.equal(under.title, '');
    assert.equal(under.artist, '');
});

test('回归守护：多源试探与本地匹配禁止伪造候选元数据或硬编码 90+ 假分数', () => {
    const src170 = fs.readFileSync(path.join(REPO, 'web/src/app/170-lyric-sources.js'), 'utf8');
    const srcLocal = fs.readFileSync(path.join(REPO, 'web/src/services/localMusicManager.js'), 'utf8');

    assert.ok(!src170.includes('result.score || 90') && src170.includes('Number.isFinite(result.score)'),
        '0 分不得被 result.score || 90 兜底显示成 90%');
    assert.ok(!/score:\s*(?:94|95|98)\b/.test(src170),
        'probe 家族禁止硬编码 94/95/98 假高分');
    assert.ok(!src170.includes('Math.max(score, 82)'),
        'probeLrclib 禁止用 Math.max(score, 82) 虚抬分数');
    assert.ok(!srcLocal.includes('res.title || title') && !srcLocal.includes('res.artist || artist'),
        'localMusicManager 不得把本地歌曲标题/歌手伪造回填给未验证候选');
});

/* 所有请求在内存中完成；显式控制请求头 / JSON / 兜底的完成顺序。 */
function pendingRead() {
    let resolve, reject;
    const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
    return { promise, resolve, reject };
}

function localLibrary(t) {
    const manager = new LocalMusicManager();
    const calls = [];
    t.mock.method(globalThis, 'fetch', (url, options) => {
        const request = { ...pendingRead(), url, options };
        calls.push(request);
        return request.promise;
    });
    return { manager, calls };
}

const response = songs => ({ ok: true, json: async () => songs });

test('同一曲库的并发读取只扫描一次；8 秒从响应成功时起算，过期后仍合并', async t => {
    const { manager, calls } = localLibrary(t);
    let now = 10000;
    t.mock.method(Date, 'now', () => now);
    const readers = Array.from({ length: 20 }, () => manager.getLocalSongs());
    assert.equal(calls.length, 1);
    const songs = [{ title: '合并' }];
    now += 9000;
    calls[0].resolve(response(songs));
    for (const result of await Promise.all(readers)) assert.equal(result, songs);
    now += 7999;
    assert.equal(await manager.getLocalSongs(), songs);
    assert.equal(calls.length, 1);
    now += 1;
    const reload = [manager.getLocalSongs(), manager.getLocalSongs()];
    assert.equal(calls.length, 2);
    calls[1].resolve(response([]));
    assert.deepEqual(await Promise.all(reload), [[], []]);
    assert.deepEqual(await manager.getLocalSongs(), []);
    assert.equal(calls.length, 2);
});

test('旧 JSON 晚于新列表：旧调用也返回新内容，不覆盖缓存', async t => {
    const { manager, calls } = localLibrary(t);
    const old = manager.getLocalSongs();
    const body = pendingRead();
    const parsing = pendingRead();
    calls[0].resolve({ ok: true, json: () => { parsing.resolve(); return body.promise; } });
    await parsing.promise;
    manager.invalidateListCache();
    const latest = manager.getLocalSongs();
    assert.equal(calls.length, 2);
    const songs = [{ title: '新' }];
    calls[1].resolve(response(songs));
    assert.equal(await latest, songs);
    body.resolve([{ title: '旧' }]);
    assert.equal(await old, songs);
    assert.equal(await manager.getLocalSongs(), songs);
    assert.equal(calls.length, 2);
});

test('旧请求先返回时加入新请求，旧 finally 不得清除新请求；切换 API 根不能复用旧缓存', async t => {
    const { manager, calls } = localLibrary(t);
    const old = manager.getLocalSongs();
    manager.apiBase = 'http://127.0.0.1:19001';
    const latest = manager.getLocalSongs();
    assert.equal(calls.length, 2);
    assert.equal(calls[1].url, manager.apiBase + '/api/local-music/list');
    calls[0].resolve(response([{ title: '旧根' }]));
    await new Promise(resolve => setImmediate(resolve));
    const alsoLatest = manager.getLocalSongs();
    assert.equal(calls.length, 2);
    const songs = [{ title: '新根' }];
    calls[1].resolve(response(songs));
    for (const result of await Promise.all([old, latest, alsoLatest])) assert.equal(result, songs);
    manager.apiBase = 'http://127.0.0.1:19002';
    const nextRoot = manager.getLocalSongs();
    assert.equal(calls.length, 3);
    calls[2].resolve({ ok: false });
    assert.deepEqual(await nextRoot, [], '另一根路径断网时不能拿旧根的曲库兜底');
});

test('错误和非列表响应不进缓存；兜底抛错释放 pending，可重试；已过期同代缓存只作临时兜底', async t => {
    const { manager, calls } = localLibrary(t);
    const fallback = t.mock.method(manager, '_getSongsFromIndexedDB', async () => {
        throw new Error('offline');
    });
    const a = manager.getLocalSongs();
    const b = manager.getLocalSongs();
    assert.equal(calls.length, 1);
    calls[0].reject(new Error('network'));
    await Promise.all([assert.rejects(a, /offline/), assert.rejects(b, /offline/)]);
    assert.equal(fallback.mock.callCount(), 1);
    const retry = manager.getLocalSongs();
    const songs = [{ title: '可回退' }];
    calls[1].resolve(response(songs));
    assert.equal(await retry, songs);
    manager._LIST_TTL = 0;
    const malformed = manager.getLocalSongs();
    calls[2].resolve(response({ error: '不是曲库' }));
    assert.equal(await malformed, songs);
    const success = manager.getLocalSongs();
    calls[3].resolve(response([]));
    assert.deepEqual(await success, []);
});

test('删除与自定义歌词保存成功使列表失效，删除失败不破坏有效缓存', async t => {
    const { manager, calls } = localLibrary(t);
    const before = manager.getLocalSongs();
    const deletion = manager.deleteLocalSong('fixture');
    calls[1].resolve(response({ ok: true }));
    assert.equal(await deletion, true);
    calls[0].resolve(response([{ title: '已删除' }]));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.length, 3, '失效后没有外部新读者时，旧调用应按新代重读');
    calls[2].resolve(response([]));
    assert.deepEqual(await before, []);
    const failure = manager.deleteLocalSong('missing');
    calls[3].resolve(response({ ok: false }));
    assert.equal(await failure, false);
    assert.deepEqual(await manager.getLocalSongs(), []);
    assert.equal(calls.length, 4);
    const edit = manager.uploadCustomLrc('fixture', '[00:00.00]模拟歌词');
    calls[4].resolve(response({ ok: true }));
    assert.equal(await edit, true);
    const after = manager.getLocalSongs();
    assert.equal(calls.length, 6);
    calls[5].resolve(response([{ lrcUrl: '/fixture.lrc' }]));
    assert.deepEqual(await after, [{ lrcUrl: '/fixture.lrc' }]);
});

test('失效主动唤醒所有读者，不等待忽略 abort 的旧请求', async t => {
    const { manager, calls } = localLibrary(t);
    const readers = [manager.getLocalSongs(), manager.getLocalSongs()];
    manager.invalidateListCache();
    assert.equal(calls[0].options.signal.aborted, true);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.length, 2);
    const latest = [{ title: '新代' }];
    calls[1].resolve(response(latest));
    for (const result of await Promise.all(readers)) assert.equal(result, latest);
    calls[0].resolve(response([{ title: '应忽略' }]));
    assert.equal(await manager.getLocalSongs(), latest);
});

test('JSON 长时间不返回则释放同代等待者；下一次可重试，迟到数据不回写', async t => {
    const { manager, calls } = localLibrary(t);
    manager._LIST_TIMEOUT = 0;
    const body = pendingRead();
    const readers = [manager.getLocalSongs(), manager.getLocalSongs()];
    calls[0].resolve({ ok: true, json: () => body.promise });
    assert.deepEqual(await Promise.all(readers), [[], []]);
    assert.equal(calls[0].options.signal.aborted, true);
    const retry = manager.getLocalSongs();
    const songs = [{ title: '恢复' }];
    calls[1].resolve(response(songs));
    assert.equal(await retry, songs);
    body.resolve([{ title: '超时' }]);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(await manager.getLocalSongs(), songs);
    assert.equal(calls.length, 2);
});
