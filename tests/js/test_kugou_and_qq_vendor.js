/* ============================================================
 * tests/js/test_kugou_and_qq_vendor.js
 * 覆盖：
 *   1. cleanKugouSongMeta & fetchKugouVendorSearch：剥除酷狗「歌手 - 歌名」前缀并保留后缀
 *   2. normQQTracks / selfhostQQPlayUrl：保留 mediaMid（strMediaMid）透传 & m4a 阶梯兜底
 * ============================================================ */
import test from 'node:test';
import assert from 'node:assert/strict';

import { cleanKugouSongMeta } from '../../web/src/utils/formatters.js';
import { fetchKugouVendorSearch } from '../../web/src/services/musicApi.js';
import { invalidateSelfhostCaches, normQQTracks, selfhostPlaylists, selfhostQQPlayUrl } from '../../web/src/app/selfhost-runtime.js';

test('cleanKugouSongMeta：各种酷狗返回结构均输出纯歌名', () => {
    assert.deepEqual(
        cleanKugouSongMeta({
            song: undefined,
            oriSongName: '晴天',
            suffix: '(超盛大弦乐)',
            fileName: 'Jerry音乐站 - 晴天 (超盛大弦乐)',
            singer: 'Jerry音乐站',
        }),
        { song: '晴天 (超盛大弦乐)', singer: 'Jerry音乐站' }
    );

    assert.deepEqual(
        cleanKugouSongMeta({
            song: '<em>周杰伦</em> - <em>晴天</em>',
            fileName: '周杰伦 - 晴天',
            singer: '周杰伦',
        }),
        { song: '晴天', singer: '周杰伦' }
    );

    assert.deepEqual(
        cleanKugouSongMeta({
            song: '赵本山 - 慌啥子嘛',
            singer: '',
        }),
        { song: '慌啥子嘛', singer: '赵本山' }
    );

    // 歌名自身含连字符但前缀并非歌手名时，不得误切歌名
    assert.deepEqual(
        cleanKugouSongMeta({
            song: 'Part I - Prelude',
            singer: 'Hans Zimmer',
        }),
        { song: 'Part I - Prelude', singer: 'Hans Zimmer' }
    );
});

test('fetchKugouVendorSearch：SongName 缺失时不展示 FileName 里的歌手前缀', async (t) => {
    const prevFetch = globalThis.fetch;
    t.after(() => { globalThis.fetch = prevFetch; });

    globalThis.fetch = async (url) => {
        if (String(url).includes('/api/selfhost/kugou/proxy')) {
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    data: {
                        lists: [
                            {
                                OriSongName: '<em>晴天</em>',
                                Suffix: '',
                                FileName: '<em>周杰伦</em> - <em>晴天</em>',
                                SingerName: '<em>周杰伦</em>',
                                FileHash: 'H1',
                                Duration: 269,
                            },
                            {
                                OriSongName: '晴天',
                                Suffix: '(超盛大弦乐)',
                                FileName: 'Jerry音乐站 - 晴天 (超盛大弦乐)',
                                SingerName: 'Jerry音乐站',
                                FileHash: 'H2',
                                Duration: 240,
                            },
                        ],
                    },
                }),
            };
        }
        return { ok: false, status: 404, json: async () => ({}) };
    };

    const list = await fetchKugouVendorSearch('晴天', 1, 10);
    assert.equal(list.length, 2);
    assert.equal(list[0].song, '晴天');
    assert.equal(list[0].singer, '周杰伦');
    assert.equal(list[1].song, '晴天 (超盛大弦乐)');
    assert.equal(list[1].singer, 'Jerry音乐站');
});

test('normQQTracks & selfhostQQPlayUrl：透传 mediaId 并包含 m4a 兜底阶梯', async (t) => {
    const prevFetch = globalThis.fetch;
    t.after(() => { globalThis.fetch = prevFetch; });

    const normed = normQQTracks({
        response: {
            cdlist: [{
                songlist: [{
                    mid: '0039MnYb0qxYhV',
                    strMediaMid: '003Qui1q2u1Zho',
                    name: '晴天',
                    singer: [{ name: '周杰伦' }],
                    album: { pmid: '000MkMni19ClKG', name: '叶惠美' },
                }],
            }],
        },
    });
    assert.equal(normed.length, 1);
    assert.equal(normed[0].mid, '0039MnYb0qxYhV');
    assert.equal(normed[0].mediaMid, '003Qui1q2u1Zho');

    const requestedPaths = [];
    globalThis.fetch = async (url) => {
        const s = String(url);
        if (s === '/api/selfhost/status') {
            return { ok: true, json: async () => ({ qq: { alive: true, loggedIn: true } }) };
        }
        if (s.includes('/api/selfhost/qq/proxy')) {
            const p = decodeURIComponent(s.split('path=')[1]);
            requestedPaths.push(p);
            if (p.includes('quality=m4a')) {
                return { ok: true, json: async () => ({ data: { playUrl: { other: { url: 'https://example.test/wrong.mp3' }, '0039MnYb0qxYhV': { url: 'https://isure.stream.qqmusic.qq.com/C400.m4a' } } } }) };
            }
            return { ok: true, json: async () => ({ data: { playUrl: { other: { url: 'https://example.test/wrong.mp3' }, '0039MnYb0qxYhV': { url: '' } } } }) };
        }
        throw new Error(`Unexpected fetch: ${s}`);
    };

    const hit = await selfhostQQPlayUrl('0039MnYb0qxYhV', '320', '003Qui1q2u1Zho');
    assert.equal(hit, 'https://isure.stream.qqmusic.qq.com/C400.m4a');
    assert.deepEqual(
        requestedPaths,
        [
            '/getMusicPlay?songmid=0039MnYb0qxYhV&quality=320&mediaId=003Qui1q2u1Zho',
            '/getMusicPlay?songmid=0039MnYb0qxYhV&quality=128&mediaId=003Qui1q2u1Zho',
            '/getMusicPlay?songmid=0039MnYb0qxYhV&quality=m4a&mediaId=003Qui1q2u1Zho',
        ]
    );
});

test('selfhostPlaylists(kugou)：过滤空重复内置收藏、替换 {size} 占位符并保留非空真实歌单名', async (t) => {
    const prevFetch = globalThis.fetch;
    const prevStorage = globalThis.localStorage;
    t.after(() => {
        globalThis.fetch = prevFetch;
        globalThis.localStorage = prevStorage;
    });

    invalidateSelfhostCaches();
    globalThis.localStorage = {
        getItem: (k) => (k === 'selfhost_prefs' ? JSON.stringify({ enabled: { kugou: true } }) : null),
        setItem: () => {},
        removeItem: () => {},
    };

    const makeFetch = (info) => async (url) => {
        const s = String(url);
        if (s === '/api/selfhost/status') {
            return { ok: true, json: async () => ({ kugou: { alive: true, loggedIn: true, uid: '2256708976' } }) };
        }
        if (s.includes('/api/selfhost/kugou/proxy')) {
            return { ok: true, json: async () => ({ status: 1, error_code: 0, data: { info } }) };
        }
        throw new Error(`Unexpected fetch: ${s}`);
    };

    // 场景 1：is_def=1「默认收藏」(28首) + is_def=2「我喜欢」(0首) -> 只保留前者并替换 {size}
    globalThis.fetch = makeFetch([
        {
            listid: 1,
            is_def: 1,
            name: '默认收藏',
            count: 28,
            m_count: 28,
            pic: 'http://c1.kgimg.com/stdmusic/{size}/20210429/20210429175429237155.jpg',
            global_collection_id: 'collection_3_2256708976_1_0',
        },
        {
            listid: 2,
            is_def: 2,
            name: '我喜欢',
            count: 0,
            m_count: 0,
            pic: '',
            global_collection_id: 'collection_3_2256708976_2_0',
        },
    ]);
    const r1 = await selfhostPlaylists('kugou');
    assert.equal(r1.ok, true);
    assert.equal(r1.cards.length, 1);
    assert.equal(r1.cards[0].name, '默认收藏');
    assert.equal(r1.cards[0].count, 28);
    assert.equal(r1.cards[0].cover, 'http://c1.kgimg.com/stdmusic/300/20210429/20210429175429237155.jpg');
    assert.equal(r1.cards[0].isDefaultFav, true);

    // 场景 2：两个内置列表都有歌时均保留且各自维持真实名字
    globalThis.fetch = makeFetch([
        { listid: 1, is_def: 1, name: '默认收藏', count: 10, global_collection_id: 'g1', pic: '' },
        { listid: 2, is_def: 2, name: '我喜欢', count: 5, global_collection_id: 'g2', pic: '' },
        { listid: 9, is_def: 0, name: '我喜欢的摇滚', count: 3, global_collection_id: 'g3', pic: '' },
    ]);
    const r2 = await selfhostPlaylists('kugou');
    assert.equal(r2.ok, true);
    assert.deepEqual(r2.cards.map(c => c.name), ['默认收藏', '我喜欢', '我喜欢的摇滚']);

    // 场景 3：两个内置列表都为空时只保留一条「默认收藏」
    globalThis.fetch = makeFetch([
        { listid: 1, is_def: 1, name: '默认收藏', count: 0, global_collection_id: 'g1', pic: '' },
        { listid: 2, is_def: 2, name: '我喜欢', count: 0, global_collection_id: 'g2', pic: '' },
    ]);
    const r3 = await selfhostPlaylists('kugou');
    assert.equal(r3.ok, true);
    assert.equal(r3.cards.length, 1);
    assert.equal(r3.cards[0].name, '默认收藏');
});
