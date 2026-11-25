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
import { normQQTracks, selfhostQQPlayUrl } from '../../web/src/app/selfhost-runtime.js';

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
                return { ok: true, json: async () => ({ data: { playUrl: { '0039MnYb0qxYhV': { url: 'https://isure.stream.qqmusic.qq.com/C400.m4a' } } } }) };
            }
            return { ok: true, json: async () => ({ data: { playUrl: { '0039MnYb0qxYhV': { url: '' } } } }) };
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
