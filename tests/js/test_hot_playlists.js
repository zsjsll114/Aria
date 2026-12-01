/* ============================================================
 * tests/js/test_hot_playlists.js — 热门歌单数据归一化与工作区路由契约单测
 * ============================================================ */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    DEFAULT_HOT_CATEGORIES,
    formatPlayCount,
    HOT_PLAYLIST_SOURCES,
    normalizeCoverUrl,
    normalizeKugouCategories,
    normalizeKugouPlaylists,
    normalizeKugouTracks,
    normalizeNeteaseCategories,
    normalizeNeteasePlaylists,
    normalizeNeteaseTracks,
    normalizeQQCategories,
    normalizeQQPlaylistDetail,
    normalizeQQPlaylists,
} from '../../web/src/services/hotPlaylistsApi.js';
import {
    createWorkspaceRouter,
    DISCOVER_TABS,
    HUB_OVERLAY_IDS,
    PERSISTABLE_ROUTES,
    ROUTE_META,
    routeForOverlay,
} from '../../web/src/core/workspaceRouter.js';

test('formatPlayCount 格式化万/亿/千级播放量并过滤非法值', () => {
    assert.equal(formatPlayCount(0), '');
    assert.equal(formatPlayCount(-5), '');
    assert.equal(formatPlayCount('abc'), '');
    assert.equal(formatPlayCount(8420), '8420');
    assert.equal(formatPlayCount(10000), '1万');
    assert.equal(formatPlayCount(126500), '12.7万');
    assert.equal(formatPlayCount(234000000), '2.3亿');
});

test('normalizeCoverUrl 升级 https 并替换酷狗 {size} 占位符', () => {
    assert.equal(normalizeCoverUrl('http://p1.music.126.net/a.jpg'), 'https://p1.music.126.net/a.jpg');
    assert.equal(normalizeCoverUrl('//cdn.example.com/x.png'), 'https://cdn.example.com/x.png');
    assert.equal(
        normalizeCoverUrl('http://imge.kugou.com/soft/collection/{size}/cover.jpg', 400),
        'https://imge.kugou.com/soft/collection/400/cover.jpg',
    );
    assert.equal(normalizeCoverUrl(''), '');
});

test('网易云热门分类、歌单列表与曲目归一化', () => {
    const cats = normalizeNeteaseCategories({ tags: [{ name: '华语' }, { name: '全部' }, { name: '流行' }] });
    assert.deepEqual(cats.map((c) => c.id), ['全部', '华语', '流行']);
    assert.deepEqual(normalizeNeteaseCategories({}).length, DEFAULT_HOT_CATEGORIES.netease.length);

    const { list, hasMore } = normalizeNeteasePlaylists({
        more: true,
        playlists: [
            {
                id: 1001,
                name: '深夜循环 &amp; 独处',
                coverImgUrl: 'http://p2.music.126.net/c1.jpg',
                creator: { nickname: '夜猫子' },
                playCount: 540000,
                trackCount: 42,
                description: '晚风轻拂',
                tags: ['治愈', '夜晚'],
            },
            { id: 1001, name: '重复去重' },
        ],
    });
    assert.equal(hasMore, true);
    assert.equal(list.length, 1);
    assert.equal(list[0].title, '深夜循环 & 独处');
    assert.equal(list[0].cover, 'https://p2.music.126.net/c1.jpg');
    assert.equal(list[0].creator, '夜猫子');

    const tracks = normalizeNeteaseTracks({
        songs: [
            {
                id: 99,
                name: '晴天',
                ar: [{ id: 6452, name: '周杰伦' }],
                al: { name: '叶惠美', picUrl: 'http://p1.music.126.net/al.jpg' },
                dt: 269000,
            },
        ],
    });
    assert.equal(tracks.length, 1);
    assert.equal(tracks[0].source, 'netease');
    assert.equal(tracks[0].song, '晴天');
    assert.equal(tracks[0].singer, '周杰伦');
    assert.equal(tracks[0].interval, 269);
    assert.equal(tracks[0].cover, 'https://p1.music.126.net/al.jpg');
});

test('QQ 音乐热门分类、歌单列表与详情归一化（含 response 解包）', () => {
    const cats = normalizeQQCategories({
        response: {
            data: {
                categories: [
                    { items: [{ categoryId: 10000000, categoryName: '全部' }, { categoryId: 165, categoryName: '华语' }] },
                ],
            },
        },
    });
    assert.deepEqual(cats.map((c) => c.id), ['10000000', '165']);

    const { list, hasMore } = normalizeQQPlaylists({
        response: {
            data: {
                sum: 100,
                ein: 19,
                list: [
                    {
                        dissid: '8888',
                        dissname: '复古港风',
                        imgurl: 'http://qpic.y.qq.com/a.jpg',
                        creator: { name: '港乐馆' },
                        listennum: 98000,
                    },
                ],
            },
        },
    });
    assert.equal(hasMore, true);
    assert.equal(list.length, 1);
    assert.equal(list[0].id, '8888');
    assert.equal(list[0].cover, 'https://qpic.y.qq.com/a.jpg');

    const detail = normalizeQQPlaylistDetail({
        response: {
            cdlist: [
                {
                    dissname: '复古港风',
                    logo: 'http://qpic.y.qq.com/logo.jpg',
                    desc: '<b>经典</b>金曲',
                    nickname: '港乐馆',
                    songlist: [
                        {
                            songid: 123,
                            songmid: '001abc',
                            songname: '海阔天空',
                            singer: [{ id: 1, mid: 'm1', name: 'Beyond' }],
                            albummid: '002alb',
                            albumname: '乐与怒',
                            interval: 326,
                        },
                    ],
                },
            ],
        },
    });
    assert.equal(detail.meta.description, '经典 金曲');
    assert.equal(detail.tracks.length, 1);
    assert.equal(detail.tracks[0].source, 'tencent');
    assert.equal(detail.tracks[0].mid, '001abc');
    assert.match(detail.tracks[0].cover, /002alb\.jpg$/);
});

test('酷狗热门分类、歌单列表与曲目归一化', () => {
    const cats = normalizeKugouCategories({ data: [{ son: [{ id: '12', name: '国风' }] }] });
    assert.deepEqual(cats.map((c) => c.id), ['0', '11292', '12']);

    const { list } = normalizeKugouPlaylists({
        data: {
            special_list: [
                {
                    global_collection_id: 'collection_1_2_3',
                    specialname: '开车提神歌单',
                    img: 'http://imge.kugou.com/{size}/car.jpg',
                    nickname: 'DJ小王',
                    play_count: 32000,
                    song_count: 50,
                },
            ],
        },
    });
    assert.equal(list.length, 1);
    assert.equal(list[0].id, 'collection_1_2_3');
    assert.equal(list[0].cover, 'https://imge.kugou.com/400/car.jpg');

    const tracks = normalizeKugouTracks({
        data: {
            songs: [
                {
                    hash: 'ABCDEF1234',
                    name: '林俊杰 - 江南',
                    cover: 'http://imge.kugou.com/{size}/jj.jpg',
                    timelen: 267000,
                },
            ],
        },
    });
    assert.equal(tracks.length, 1);
    assert.equal(tracks[0].source, 'kugou');
    assert.equal(tracks[0].hash, 'ABCDEF1234');
    assert.equal(tracks[0].song, '江南');
    assert.equal(tracks[0].singer, '林俊杰');
    assert.equal(tracks[0].interval, 267);
});

test('workspaceRouter 已完整登记 hotPlaylists 发现路由与历史栈', () => {
    assert.deepEqual(HOT_PLAYLIST_SOURCES, ['netease', 'qq', 'kugou']);
    assert.ok(HUB_OVERLAY_IDS.includes('hotPlaylistsOverlay'));
    assert.ok(DISCOVER_TABS.some((t) => t.id === 'hotPlaylists' && t.overlayId === 'hotPlaylistsOverlay'));
    assert.ok(PERSISTABLE_ROUTES.includes('hotPlaylists'));
    assert.equal(ROUTE_META.hotPlaylists.overlayId, 'hotPlaylistsOverlay');
    assert.equal(routeForOverlay('hotPlaylistsOverlay'), 'hotPlaylists');

    const router = createWorkspaceRouter();
    const s1 = router.navigate('hotPlaylists');
    assert.equal(s1.route, 'hotPlaylists');
    assert.equal(s1.workspace, 'discover');
    assert.equal(s1.canGoBack, true);
});
